import * as THREE from 'three';
import { FACE, FLOE, GROWLER, ICE, SHAPES, TABLE, type Floe, type Ice, type Layer } from '../sim/ice.ts';
import { brink, edge, onWall, type Front } from '../sim/glacier.ts';
import { TAU, clamp, hash2, lerp, smooth, vnoise } from '../sim/math.ts';
import type { Env } from '../sim/weather.ts';
import { terrainHeight } from '../sim/world.ts';
import { guests } from '../sim/polarLife.ts';
import { falling } from './coldAir.ts';
import { patchTexture } from './patches.ts';
import { hazed, type Atmosphere } from './sky.ts';
import { calm, type Steps } from './steps.ts';

type P3 = [number, number, number];
/** Outline of a form at any share of the way round, corners kept: point `i` of `n`. */
const around = SHAPES.map((P) => { const L = P.map((p, i) => { const q = P[(i + 1) % P.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]); }), all = L.reduce((a, b) => a + b, 0); return (n: number): [number, number][] => { const o: [number, number][] = []; let left = n - P.length, rest = all; P.forEach((p, i) => { const k = i === P.length - 1 ? left : Math.round((left * L[i]) / rest), q = P[(i + 1) % P.length]; left -= k; rest -= L[i]; for (let j = 0; j <= k; j++) o.push([lerp(p[0], q[0], j / (k + 1)), lerp(p[1], q[1], j / (k + 1))]); }); return o; }; });
/** A model for every form: rings of `n` points from below the water to the middle. Lengths are shares of half length and half width; height counts from the water, up in shares of the top, down in shares of the keel. `v` says what it is made of there. */
interface Model { n: number; rings: number; at: (form: number, i: number, ring: number, p: [number, number]) => [number, number, number, number] }

/** Flat ice: a wet foot, a broken edge, snow on top with a low rim where pieces have rubbed. */
const floeModel = (n: number, R: [k: number, y: number, v: number][]): Model => {
  // Corners ground round, the edge bitten by its neighbours: never further out than the outline that is solid.
  const W = n > 20 ? 1 : 0, lines = SHAPES.map((_, f) => { const o = around[f](n); return o.map((_p, i) => { let x = 0, z = 0; for (let j = -W; j <= W; j++) { const q = o[(i + j + n) % n]; x += q[0]; z += q[1]; } x /= 2 * W + 1; z /= 2 * W + 1; const a = Math.atan2(z, x), e = 0.985 - 0.07 * smooth(0.25, 0.6, vnoise(Math.cos(a) * 4, Math.sin(a) * 4, f + 31)) - 0.05 * smooth(0.1, 0.4, vnoise(Math.cos(a) * 11, Math.sin(a) * 11, f + 33)) - 0.025 * hash2(i, f, 35); return [x * e, z * e]; }); });
  return { n, rings: R.length, at: (f, i, r) => {
    const [k, y, v] = R[r], p = lines[f][i], j = v > 0 && k > 0.5 ? 0.02 * (hash2(i, f, 41 + r) - 0.6) : 0, x = p[0] * (k + j), z = p[1] * (k + j), rim = k > 0.88 && k < 0.95 ? 0.45 * Math.max(0, vnoise(p[0] * 7, p[1] * 7, f + 47)) * hash2(i, f, 49) : 0;
    return [x, y + rim + (v > 1 ? 0.22 * vnoise(x * 2.6, z * 2.6, f + 51) * smooth(1, 0.8, k) : 0), z, v]; } }; };
const FLAT_RINGS: [number, number, number][] = [[0.9, -0.7, 0], [1.03, -0.16, 0], [1.0, 0.05, 0], [0.985, 0.55, 0.5], [0.965, 0.95, 1], [0.925, 1.08, 2], [0.84, 0.97, 2], [0.62, 0.98, 2], [0.34, 1.0, 2], [0, 1.0, 2]], FLAT = floeModel(60, FLAT_RINGS), FLAT_LOW = floeModel(32, FLAT_RINGS), AFAR: [number, number, number][] = [[1.0, -0.2, 0], [0.98, 0.95, 1], [0, 1, 2]], FLAT_FAR = floeModel(26, AFAR), FLAT_FAR_LOW = floeModel(14, AFAR);
/** Peaks of an iceberg, each cut by a few planes, over a sloping back. */
function crag(f: number): (x: number, z: number) => number {
  const r = (i: number) => hash2(i, f, 61), peaks = Array.from({ length: 2 + (f % 3) }, (_, j) => { const a = r(j) * TAU, d = j ? 0.25 + 0.3 * r(j + 9) : 0.12 * r(19), h = j ? 0.45 + 0.4 * r(j + 14) : 1; return { x: Math.cos(a) * d, z: Math.sin(a) * d, h, planes: Array.from({ length: 6 }, (_q, k) => { const b = ((k + 0.7 * r(j * 7 + k + 20)) / 6) * TAU, s = 0.35 + 2.1 * r(j * 7 + k + 50) ** 1.6; return [Math.cos(b) * s, Math.sin(b) * s]; }) }; }), t = r(80) * TAU, tilt = [Math.cos(t) * 0.16, Math.sin(t) * 0.16];
  return (x, z) => { let h = 0.2 + tilt[0] * x + tilt[1] * z; for (const p of peaks) { let m = 0; for (const [a, b] of p.planes) m = Math.max(m, a * (x - p.x) + b * (z - p.z)); h = Math.max(h, p.h - m); } return Math.min(1, Math.max(0.05, h + 0.05 * vnoise(x * 5, z * 5, f + 71) + 0.03 * vnoise(x * 13, z * 13, f + 73))); };
}
const CRAGS = SHAPES.map((_, f) => crag(f));
const bergModel = (n: number, inner: number): Model => ({ n, rings: inner + 5, at: (f, i, r, p) => {
  const H = CRAGS[f], w = 0.03 * vnoise(i * 0.9, f * 3.1, 81), rim = H(p[0] * 0.97, p[1] * 0.97);
  if (r === 0) return [p[0] * 0.96, -0.4, p[1] * 0.96, 0]; if (r === 1) return [p[0] * (1.0 + w * 0.4), -0.03, p[1] * (1.0 + w * 0.4), 0]; if (r === 2) return [p[0] * (0.955 + w), 0.035, p[1] * (0.955 + w), 0];
  if (r === 3) return [p[0] * (0.985 + w), 0.09, p[1] * (0.985 + w), 1]; const k = (0.965 + w) * (1 - (r - 4) / inner); return [p[0] * k, r === 4 ? Math.max(0.1, rim) : H(p[0] * k, p[1] * k), p[1] * k, 1];
} });
const tableModel = (n: number, fine: boolean): Model => { const R: [number, number, number][] = fine ? [[1, -0.3, 0], [1, -0.02, 0], [0.994, 0.02, 0], [0.997, 0.07, 1], [0.994, 0.35, 1], [0.995, 0.7, 1], [0.992, 0.965, 1], [0.988, 1, 2], [0.96, 1.01, 2], [0.8, 1.02, 2], [0.45, 1.05, 2], [0, 1.06, 2]] : [[1, -0.3, 0], [0.996, 0.02, 0], [0.993, 0.97, 1], [0.97, 1.01, 2], [0, 1.05, 2]]; return { n, rings: R.length, at: (f, i, r, p) => {
  // Where a slab has gone the edge stands back a little, in straight steps.
  const [k, y, v] = R[r], step = 0.016 * hash2(Math.floor(i / 5 + 0.7 * hash2(Math.floor(i / 11), f, 91)), f, 93) + 0.004 * hash2(i, f, 95), s = r < R.length - 1 ? k - step * (v ? 1 : 0.8) : 0; return [p[0] * s, y + (v === 1 && y > 0.9 ? 0.02 * vnoise(i * 0.4, 2.2, f) : 0) + (v > 1 ? 0.03 * vnoise(p[0] * s * 3, p[1] * s * 3, f + 97) : 0), p[1] * s, v]; } }; };

const HEAD = /* glsl */ `precision highp sampler2D; uniform sampler2D uPos, uNor; uniform vec3 uEye; uniform vec4 uShift; attribute vec4 iP, iQ, iR; varying vec3 vO, vN; varying vec4 vI;`;
/** Turns a corner of the shared grid into a point of one piece. uShift: drift since the list was made, and the ring of distances it is drawn in. */
const VERT = /* glsl */ `
  ivec2 at = ivec2(int(position.x + 0.5), int(iP.w + 0.5)); vec4 q = texelFetch(uPos, at, 0), qn = texelFetch(uNor, at, 0); vec3 at0 = iP.xyz + vec3(uShift.x, 0.0, uShift.y); float dd = distance(at0.xz, uEye.xz); bool hide = dd < uShift.z || dd >= uShift.w;
  vec3 sc = vec3(iQ.z, q.y > 0.0 ? iR.x : iR.x * 4.0, iQ.w); vO = q.xyz * sc; vec3 n0 = normalize(qn.xyz / vec3(sc.x, iR.x, sc.z)); vN = n0; vI = vec4(q.w, q.y, iR.y, iR.x);
  vec3 o = vec3(vO.x * iQ.x - vO.z * iQ.y, vO.y, vO.x * iQ.y + vO.z * iQ.x); o.y += dot(o.xz, iR.zw); vec3 transformed = hide ? vec3(0.0, -99.0, 0.0) : o + at0; gN = vec3(n0.x * iQ.x - n0.z * iQ.y, n0.y, n0.x * iQ.y + n0.z * iQ.x);`;
/** Colours of ice. p: metres in the piece's own frame, N its normal there, v: 0 wet foot, 1 broken ice, 2 snow. */
export const ICE_GLSL = /* glsl */ `uniform sampler2D uPatch; uniform float uDay;
  float pt(vec2 p) { return texture(uPatch, p).r; }
  // A face of old ice: columns that have come loose, blue where it is fresh and dense, layers of the years, black cracks.
  void cliff(vec3 p, vec3 N, float up, float top, float seed, float shelf, out vec3 c, out vec3 T, out float rough) {
    float ax = step(abs(N.z), abs(N.x)), u = (ax > 0.5 ? p.z : p.x) + seed * 37.0, y = p.y, w = 9.0 * (pt(vec2(u / 160.0, y / 210.0)) - 0.5);
    float far = smoothstep(150.0, 1200.0, length(vViewPosition)), n0 = pt(vec2((u + w) / 330.0, y / 900.0 + 0.2)), n1 = pt(vec2((u + w) / 62.0, y / 330.0)), n2 = pt(vec2((u + 0.5 * w) / 17.0, y / 75.0 + 0.4)), n3 = pt(vec2(u / 4.7, y / 9.0)), e = 0.06, e1 = pt(vec2((u + w) / 62.0 + e * 0.12, y / 330.0)) - n1, e2 = pt(vec2((u + 0.5 * w) / 17.0 + e * 0.25, y / 75.0 + 0.4)) - n2, ey = pt(vec2(u / 4.7, y / 9.0 + 0.07)) - n3;
    float blue = clamp(0.25 + 3.4 * (n0 - 0.5) + 2.0 * (n1 - 0.5), 0.0, 1.0) * mix(1.0, 0.55, shelf) * smoothstep(1.02, 0.55, up + 0.6 * (n1 - 0.5));
    c = mix(vec3(0.76, 0.84, 0.885), vec3(0.36, 0.64, 0.79), blue); c = mix(c, vec3(0.88, 0.91, 0.935), smoothstep(0.62, 0.98, up + 0.35 * (n2 - 0.5)) * 0.85); c *= 0.86 + 0.32 * n3 * (1.0 - far) + 0.16 * far;
    float lay = pt(vec2(0.31 + u / 9000.0, (y + 0.05 * w) / 21.0 + seed)); c *= 1.0 - (0.1 + 0.14 * shelf) * smoothstep(0.53, 0.6, lay);
    float c1 = pt(vec2((u + 0.6 * w) / 71.0, y / 1300.0 + 0.6)), c2 = pt(vec2((u + 0.3 * w) / 23.0, y / 420.0 + 0.1)), cr = smoothstep(0.03, 0.0, abs(c1 - 0.47)) * mix(0.9, 0.4, shelf) + 0.55 * smoothstep(0.035, 0.0, abs(c2 - 0.46)) * (1.0 - 0.5 * far) * mix(1.0, 0.5, shelf) + 0.3 * smoothstep(0.03, 0.0, abs(n1 - 0.47)) * (1.0 - shelf); c = mix(c, vec3(0.05, 0.2, 0.31), min(0.85, cr) * smoothstep(-0.05, 0.12, up));
    // Swell has polished the foot.
    float foot = smoothstep(2.6, 0.7, y + 1.4 * (n2 - 0.5)); c = mix(c, vec3(0.26, 0.55, 0.64), foot * 0.75); rough = mix(mix(0.62, 0.42, blue), 0.16, foot); c *= mix(vec3(0.76, 0.85, 0.91), vec3(0.88, 0.9, 0.92), shelf);
    vec3 al = ax > 0.5 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0); T = -al * (e1 * 3.6 * mix(1.0, 0.5, shelf) + e2 * 2.6) - vec3(0.0, 1.0, 0.0) * ey * 0.8 * (1.0 - far);
  }
  void snowTop(vec2 p, out vec3 c, out vec3 T, out float rough) {
    float far = smoothstep(60.0, 500.0, length(vViewPosition)), a = pt(p / 83.0), b = pt(vec2(p.x / 21.0 + 0.3, p.y / 34.0)), k = 0.05, q = smoothstep(0.3, 0.7, 0.65 * a + 0.35 * b), bx = pt(vec2(p.x / 21.0 + 0.3 + k * 0.5, p.y / 34.0)) - b, bz = pt(vec2(p.x / 21.0 + 0.3, p.y / 34.0 + k * 0.5)) - b, d = pt(p / 3.1);
    c = mix(vec3(0.63, 0.71, 0.78), vec3(0.82, 0.845, 0.87), q) * (1.0 + 0.16 * (b - 0.5) + 0.1 * (d - 0.5) * (1.0 - far)); T = vec3(-bx, 0.0, -bz) * 2.8 * (1.0 - 0.6 * far); rough = 0.8; }`;
const FRAG = (flat: boolean) => /* glsl */ `{ vec3 N = normalize(vN), c, T; float rough, v = vI.x, seed = vI.z; vec2 p = vO.xz + seed * 91.0;
  ${flat ? `snowTop(p, c, T, rough); float snow = smoothstep(1.0, 1.35, v); vec3 S = normalize(cross(dFdx(vO), dFdy(vO))); if (dot(S, N) < 0.0) S = -S;
  // Old floes carry pools of melt; grey where the snow has blown off.
  float pool = smoothstep(0.6, 0.66, pt(p / 47.0 + 0.2)) * snow * step(0.45, seed); c = mix(c, vec3(0.3, 0.6, 0.66), pool * 0.75); rough = mix(rough, 0.12, pool); T *= 1.0 - pool; c = mix(c, c * vec3(0.8, 0.89, 0.94), smoothstep(0.55, 0.72, pt(p / 29.0)) * 0.7);
  float hh = clamp(vI.y, 0.0, 1.0), n = pt(vec2(p.x + p.y, vO.y * 3.0) / 3.7); vec3 side = mix(vec3(0.27, 0.56, 0.62), vec3(0.66, 0.8, 0.85), smoothstep(0.05, 0.6, hh + 0.4 * (n - 0.5))); side = mix(side, vec3(0.84, 0.88, 0.91), smoothstep(0.55, 0.8, hh)); side = mix(vec3(0.1, 0.37, 0.42), side, smoothstep(-0.1, 0.12, vI.y));
  c = mix(side * (0.85 + 0.3 * n), c, snow); rough = mix(mix(0.2, 0.6, hh), rough, snow); N = normalize(mix(S, N, snow));`
  : `cliff(vO + vec3(seed * 91.0, 0.0, seed * 53.0), N, vI.y, vI.w, seed, step(1.5, vK), c, T, rough); vec3 c2, T2; float r2; snowTop(p, c2, T2, r2); float snow = max(smoothstep(0.62, 0.86, N.y + 0.25 * (pt(p / 17.0) - 0.5)), smoothstep(1.2, 1.7, v)) * smoothstep(0.02, 0.12, vI.y); c = mix(c, c2, snow); T = mix(T, T2, snow); rough = mix(rough, r2, snow); if (v < 0.5) c = mix(vec3(0.12, 0.42, 0.5), c, smoothstep(-0.02, 0.05, vI.y));`}
  c = mix(c, dot(c, vec3(0.3, 0.6, 0.1)) * vec3(0.8, 0.92, 1.1), 0.7 * smoothstep(0.35, 0.0, uDay)); diffuseColor.rgb = c; gR = rough; gT = normalize(N + (T - N * dot(T, N))); }`;
/** Ice lets light in: its shaded side is never grey. */
const LIT = '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= vec3(0.94, 1.05, 1.13);';

function material(atm: Atmosphere, flat: boolean, u: Record<string, THREE.IUniform>, key: string): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 1 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { uPatch: { value: patchTexture() }, uDay: atm.u.uDay });
    s.vertexShader = `${HEAD}\nvarying float vK; vec3 gN;\n` + s.vertexShader.replace('#include <beginnormal_vertex>', `${VERT} vK = iR.y < 0.0 ? 2.0 : 1.0; vI.z = abs(vI.z); vec3 objectNormal = gN;`).replace('#include <begin_vertex>', '');
    s.fragmentShader = `varying vec3 vO, vN; varying vec4 vI; varying float vK; float gR; vec3 gT;\n` + s.fragmentShader.replace('#include <common>', `#include <common>\n#define PIECE`).replace('void main() {', `${ICE_GLSL}\nvarying vec4 vTurn;\nvoid main() {`)
      .replace('#include <map_fragment>', FRAG(flat)).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gR, 0.08, 1.0);').replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gT.x * vTurn.x - gT.z * vTurn.y, gT.y, gT.x * vTurn.y + gT.z * vTurn.x, 0.0)).xyz);').replace('#include <lights_fragment_end>', LIT);
    s.vertexShader = s.vertexShader.replace('void main() {', 'varying vec4 vTurn;\nvoid main() {').replace('vK = iR.y', 'vTurn = vec4(iQ.xy, 0.0, 0.0); vK = iR.y');
  };
  m.customProgramCacheKey = () => `ice|${key}`; return hazed(m, atm);
}

/** Any number of pieces in one draw: a grid of rings whose shape is read from a picture, one line per form. */
class Pieces {
  readonly mesh: THREE.Mesh; readonly shift = new THREE.Vector4(0, 0, 0, 1e9); n = 0; private warm = 4; private readonly max: number; private readonly a: THREE.InstancedBufferAttribute[]; private readonly g = new THREE.InstancedBufferGeometry(); private readonly tex: THREE.DataTexture[] = [];
  constructor(model: Model, max: number, atm: Atmosphere, flat: boolean, eye: THREE.IUniform, key: string, shadow = false) {
    this.max = max; const { n, rings } = model, V = n * rings, F = SHAPES.length, pos = new Float32Array(V * F * 4), nor = new Float32Array(V * F * 4), idx: number[] = [];
    for (let f = 0; f < F; f++) {
      const out = around[f](n); for (let r = 0; r < rings; r++) for (let i = 0; i < n; i++) pos.set(model.at(f, i, r, out[i]), (f * V + r * n + i) * 4);
      const at = (r: number, i: number): P3 => { const k = (f * V + clamp(r, 0, rings - 1) * n + ((i + n) % n)) * 4; return [pos[k], pos[k + 1] * (pos[k + 1] < 0 ? 0.5 : 0.6), pos[k + 2]]; };
      for (let r = 0; r < rings; r++) for (let i = 0; i < n; i++) {
        let x: number, y: number, z: number; if (r === rings - 1) { x = z = 0; y = 1; } else { const a = at(r - (r > 0 ? 1 : 0), i), b = at(r + 1, i), c = at(r, i - 1), d = at(r, i + 1), u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - c[0], d[1] - c[1], d[2] - c[2]]; x = u[1] * v[2] - u[2] * v[1]; y = u[2] * v[0] - u[0] * v[2]; z = u[0] * v[1] - u[1] * v[0]; if (x * at(r, i)[0] + z * at(r, i)[2] + y * 2 < 0) { x = -x; y = -y; z = -z; } }
        const l = Math.hypot(x, y, z) || 1; nor.set([x / l, y / l, z / l, 0], (f * V + r * n + i) * 4);
      }
    }
    for (let r = 0; r < rings - 1; r++) for (let i = 0; i < n; i++) { const a = r * n + i, b = r * n + ((i + 1) % n), c = a + n, d = b + n; if (r === rings - 2) idx.push(a, d, b); else if ((r + i) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, d, b, a, c, d); }
    const p = new Float32Array(V * 3); for (let i = 0; i < V; i++) p[i * 3] = i; this.g.setAttribute('position', new THREE.BufferAttribute(p, 3)); this.g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(V * 3), 3)); this.g.setIndex(idx);
    this.a = ['iP', 'iQ', 'iR'].map((k) => { const q = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); q.setUsage(THREE.DynamicDrawUsage); this.g.setAttribute(k, q); return q; }); this.g.instanceCount = 0;
    for (const d of [pos, nor]) { const t = new THREE.DataTexture(d, V, F, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; this.tex.push(t); }
    this.mesh = new THREE.Mesh(this.g, material(atm, flat, { uPos: { value: this.tex[0] }, uNor: { value: this.tex[1] }, uEye: eye, uShift: { value: this.shift } }, key)); this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.receiveShadow = shadow; this.mesh.visible = false;
  }
  clear() { this.n = 0; }
  add(x: number, y: number, z: number, form: number, c: number, s: number, a: number, b: number, top: number, seed: number, tx = 0, tz = 0) { if (this.n >= this.max) return; const i = this.n++ * 4, [P, Q, R] = this.a.map((q) => q.array as Float32Array); P[i] = x; P[i + 1] = y; P[i + 2] = z; P[i + 3] = form; Q[i] = c; Q[i + 1] = s; Q[i + 2] = a; Q[i + 3] = b; R[i] = top; R[i + 1] = seed; R[i + 2] = tx; R[i + 3] = tz; }
  piece(f: Floe, x = 0, z = 0, y = 0, tx = 0, tz = 0) { const s = 0.001 + 0.998 * hash2(f.key, 7, 97); this.add(f.x + x, y, f.z + z, f.form, f.c, f.s, f.a, f.b, f.top, f.kind === TABLE ? -s : s, tx, tz); }
  send() { this.g.instanceCount = this.n; this.mesh.visible = this.n > 0 || this.warm-- > 0; if (this.n) for (const q of this.a) { q.clearUpdateRanges(); q.addUpdateRange(0, this.n * 4); q.needsUpdate = true; } }
  dispose() { for (const t of this.tex) t.dispose(); }
}

/** Where a glacier ends: a ragged wall, broken on top, from below the water back onto the ice. */
function wall(f: Front, high: boolean): THREE.BufferGeometry {
  const step = (f.shelf ? 9 : 4.5) * (high ? 1 : 2), n = Math.ceil((f.half * 2) / step), pos: number[] = [], loc: number[] = [], idx: number[] = [], R = 11, S = f.seed + 301, d = f.shelf ? 5 : 9;
  const tower = (q: number, k: number) => { const w = f.shelf ? 46 : 15, i = Math.floor((q + 5 * vnoise(q / 31, 5, S)) / w); return hash2(i, k, S); };
  for (let i = 0; i <= n; i++) {
    const q = -f.half + (i / n) * f.half * 2, t = Math.abs(q) / f.half, H = brink(f, q), end = smooth(1, 0.94, t), jut = 1.5 + d * tower(q, 1) ** 1.5 + 1.5 * vnoise(q / 7, 1, S), tall = H * (f.shelf ? 0.985 + 0.03 * tower(q, 2) : 0.8 + 0.3 * tower(q, 2)) * (0.4 + 0.6 * end) + (f.shelf ? 0.4 : 1.8) * vnoise(q / 5, 2, S), lean = f.shelf ? 0 : 3.5 * (tower(q, 3) - 0.3);
    const back = (a: number) => Math.max(terrainHeight(...onWall(f, q, a)), H * (0.4 + 0.6 * end) * smooth(-60, -20, a)), rag = (k: number, a: number) => (f.shelf ? 0.4 : 5.5 * smooth(-60, -12, a)) * (hash2(Math.floor(q / (f.shelf ? 60 : 9) + k * 0.37), k, S) - 0.55);
    const rows: [number, number][] = [[FACE + 0.5, -9], [FACE, -0.4], [FACE - 1.2, 1.6], [FACE - jut * 0.6, H * 0.3], [FACE - jut * 0.85 + 0.9 * vnoise(q / 6, 9, S), H * 0.62], [FACE - jut - lean, tall], [FACE - jut - lean - 3.5, tall + (f.shelf ? 0.2 : -1.5 + 2 * vnoise(q / 4, 4, S))], [-6 - 3 * tower(q, 4), back(-6) + rag(1, -6)], [-22, back(-22) + rag(2, -22)], [-42, back(-42) + rag(3, -42)], [-74, terrainHeight(...onWall(f, q, -74)) - 2.5]];
    for (const [a, y] of rows) { const [x, z] = onWall(f, q, a); pos.push(x, y, z); loc.push(q, a + edge(f, q) * 0.6, y / H); }
    if (i < n) for (let r = 0; r < R - 1; r++) { const a = i * R + r, b = a + R; if ((i + r) & 1) idx.push(a, a + 1, b, b, a + 1, b + 1); else idx.push(a, a + 1, b + 1, a, b + 1, b); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aL', new THREE.Float32BufferAttribute(loc, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function wallMaterial(atm: Atmosphere, f: Front): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uPatch: { value: patchTexture() }, uDay: atm.u.uDay });
    s.vertexShader = `attribute vec3 aL; varying vec3 vL, vW, vN;\n` + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = aL; vW = position; vN = normal;');
    const ux = f.ux.toFixed(5), uz = f.uz.toFixed(5);
    s.fragmentShader = `varying vec3 vL, vW, vN; float gR; vec3 gT;\n` + s.fragmentShader.replace('void main() {', `${ICE_GLSL}\nvoid main() {`)
      .replace('#include <map_fragment>', `{ vec3 G = normalize(vN), F = normalize(cross(dFdx(vW), dFdy(vW))); if (dot(F, G) < 0.0) F = -F; G = normalize(mix(G, F, ${f.shelf ? '0.35' : '0.6'})); vec3 N = vec3(dot(G.xz, vec2(-(${uz}), ${ux})), G.y, dot(G.xz, vec2(${ux}, ${uz}))), c, T, c2, T2; float rough, r2; cliff(vec3(vL.x, vW.y, vL.y), N, vL.z, ${f.h.toFixed(1)}, ${(f.seed * 0.137).toFixed(3)}, ${f.shelf ? '1.0' : '0.0'}, c, T, rough); snowTop(vW.xz, c2, T2, r2);
        float snow = smoothstep(${f.shelf ? '0.5, 0.8' : '0.6, 0.93'}, N.y + 0.3 * (pt(vW.xz / 13.0) - 0.5)) * smoothstep(0.3, 0.6, vL.z); c = mix(c, c2 * ${f.shelf ? '1.0' : 'vec3(0.93, 0.96, 0.98)'}, snow); T = mix(T, T2, snow); rough = mix(rough, r2, snow); c = mix(c, dot(c, vec3(0.3, 0.6, 0.1)) * vec3(0.8, 0.92, 1.1), 0.7 * smoothstep(0.35, 0.0, uDay)); N = normalize(N + (T - N * dot(T, N))); gT = vec3(N.z * ${ux} - N.x * ${uz}, N.y, N.z * ${uz} + N.x * ${ux}); diffuseColor.rgb = c; gR = rough; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gR, 0.1, 1.0);').replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gT, 0.0)).xyz);').replace('#include <lights_fragment_end>', LIT);
  };
  m.customProgramCacheKey = () => `ice|wall|${f.name}`; return hazed(m, atm);
}

/** Within this the pieces rock on the waves one by one; further off they only drift. */
const NEAR = 260;
/** All the ice there is to see. */
/** A floe that carries somebody. */
export interface Raft { who: 1 | 2 | 3; key: number; x: number; y: number; z: number; r: number; c: number; s: number }
export class IceModels {
  readonly root = new THREE.Group(); /** What is close enough to be mirrored. */ readonly close = new THREE.Group(); nearest = 1e9;
  private readonly eye = { value: new THREE.Vector3() }; private flat!: Pieces; private flatFar!: Pieces; private rough!: Pieces; private roughFar!: Pieces; private table!: Pieces; private readonly walls: THREE.Mesh[] = []; private readonly high: boolean;
  private ice: Ice | null = null; private readonly list: Floe[] = []; private readonly mid: Floe[] = []; private midAt = [0, 0, -9]; private work: Generator<void> | null = null; private readonly at = new THREE.Vector3(1e9, 0, 0); private made = -1e9; private readonly brash: number[] = []; private brashAt = [1e9, 0, 0, 0, -9];
  private readonly w = { h: 0, x: 0, z: 0 }; /** Floes close by with an animal on them. */ readonly aboard: Raft[] = [];
  constructor(high: boolean) { this.high = high; }
  *raise(atm: Atmosphere, fronts: Front[]): Steps {
    const { high } = this, E = this.eye;
    this.flat = new Pieces(high ? FLAT : FLAT_LOW, high ? 1400 : 620, atm, true, E, 'flat', high); yield; this.flatFar = new Pieces(high ? FLAT_FAR : FLAT_FAR_LOW, high ? 6000 : 2200, atm, true, E, 'flat', false); yield; this.rough = new Pieces(bergModel(high ? 56 : 32, high ? 16 : 9), high ? 160 : 90, atm, false, E, 'rough', high); yield; this.roughFar = new Pieces(bergModel(16, 4), high ? 1800 : 700, atm, false, E, 'rough', false); yield; this.table = new Pieces(tableModel(high ? 220 : 110, true), 12, atm, false, E, 'rough', high);
    this.flat.shift.w = this.rough.shift.w = this.table.shift.w = 1e9; this.root.add(this.flatFar.mesh, this.roughFar.mesh); this.close.add(this.flat.mesh, this.rough.mesh, this.table.mesh); this.root.add(this.close);
    for (const f of fronts) { yield; const m = new THREE.Mesh(wall(f, high), wallMaterial(atm, f)); m.receiveShadow = high; this.walls.push(m); this.root.add(m); }
  }
  /** Height and slope of the sea for a piece this large: it rides the long waves and irons out the short ones. */
  private ride(env: Env, x: number, z: number, r: number, att: number) {
    const W = env.waves, o = this.w; o.h = o.x = o.z = 0; if (att < 0.01) return o;
    for (let i = 0; i < W.k.length; i++) { const kr = W.k[i] * r; if (kr > 3) continue; const a = W.amp[i] * att * Math.exp(-0.45 * kr * kr); if (a < 0.002) continue; const th = W.kx[i] * x + W.kz[i] * z + W.phase[i], s = Math.sin(th) * a; o.h += Math.cos(th) * a; o.x -= W.kx[i] * s; o.z -= W.kz[i] * s; } return o;
  }
  /** Lists what is far off, a little in every frame. */
  private *gather(I: Ice): Generator<void> {
    const { flatFar: F, roughFar: R } = this, x = this.at.x, z = this.at.z, up = this.at.y, k = this.high ? 1 : 0.5, dx = I.dx, dz = I.dz, l: Floe[] = [], reach: [Layer, number][] = [[2, 9000], [0, 9000 * k], [3, (1500 + up * 6) * k], [1, (900 + up * 3) * k]]; let f = 0; const out: Floe[][] = [];
    for (const [L, far] of reach) { const S = 900, n = Math.ceil(Math.min(far, 7000) / S), i0 = Math.max(-7, Math.floor(x / S) - n), i1 = Math.min(6, Math.floor(x / S) + n), j0 = Math.max(-7, Math.floor(z / S) - n), j1 = Math.min(6, Math.floor(z / S) + n); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const cx = (i + 0.5) * S, cz = (j + 0.5) * S; if (Math.hypot(cx - x, cz - z) > far + S * 0.7) continue; const got = I.all(L, cx, cz, S * 0.71, l).filter((q) => q.x - I.dx + dx >= i * S && q.x - I.dx + dx < (i + 1) * S && q.z - I.dz + dz >= j * S && q.z - I.dz + dz < (j + 1) * S).map((q) => ((q.x += dx - I.dx), (q.z += dz - I.dz), q)); out.push(got); if (++f % (this.high ? 3 : 1) === 0) yield; } }
    F.clear(); R.clear(); for (const q of [...out, I.fixed.filter((b) => b.kind !== TABLE)]) for (const p of q) if (p.kind === FLOE) F.piece(p); else R.piece(p);
    F.shift.set(0, 0, NEAR, 1e9); R.shift.set(0, 0, NEAR, 1e9); this.base = [dx, dz]; F.send(); R.send();
  }
  private base = [0, 0];
  update(env: Env, t: number, cam: THREE.Vector3) {
    const I = ICE; if (!I) { this.root.visible = false; return; } this.root.visible = true; if (I !== this.ice) { this.ice = I; this.made = -1e9; this.work = null; this.brashAt[4] = this.midAt[2] = -99; this.table.clear(); for (const f of I.fixed) if (f.kind === TABLE) this.table.piece(f); this.table.send(); }
    if (Math.abs(I.t - env.t) > 0.5) I.setTime(env.t); this.eye.value.copy(cam);
    // Far ones.
    if (!this.work && (t - this.made > 25 || t < this.made || Math.hypot(cam.x - this.at.x, cam.z - this.at.z) > 220 + this.at.y || Math.abs(cam.y - this.at.y) > 90)) { const first = this.made < -1e8; this.at.copy(cam); this.made = t; this.work = this.gather(I); if (first && !calm.on) while (!this.work.next().done); }
    if (this.work?.next().done) this.work = null; for (const p of [this.flatFar, this.roughFar]) { p.shift.x = I.dx - this.base[0]; p.shift.y = I.dz - this.base[1]; }
    // Close ones: those next to the boat as they are this very moment, the rest looked up now and then.
    const { flat, rough, list } = this; flat.clear(); rough.clear(); this.aboard.length = 0; this.nearest = 1e9; const show = (f: Floe, x: number, z: number) => {
      const d = Math.hypot(f.x + x - cam.x, f.z + z - cam.z); if (d >= NEAR || f.kind === TABLE) return; if (d - f.r < this.nearest) this.nearest = d - f.r; const g = f.key < 0 ? 0 : 1, w = this.ride(env, f.x + x, f.z + z, f.r * 0.8, g * env.map.shelterAt(f.x + x, f.z + z)); (f.kind === FLOE ? flat : rough).piece(f, x, z, w.h, w.x * 0.8, w.z * 0.8); const g2 = f.kind === FLOE ? guests(f.key, f.r) : 0; if (g2) this.aboard.push({ who: g2, key: f.key, x: f.x + x, z: f.z + z, y: w.h + f.top, r: Math.min(f.a, f.b), c: f.c, s: f.s }); };
    if (cam.y < 260) {
      if (t - this.midAt[2] > 0.6 || t < this.midAt[2]) { I.near(cam.x, cam.z, NEAR, this.mid); this.midAt = [I.dx, I.dz, t]; }
      const c = 60, x = I.dx - this.midAt[0], z = I.dz - this.midAt[1]; for (const f of I.near(cam.x, cam.z, c, list)) if (Math.hypot(f.x - cam.x, f.z - cam.z) < c) show(f, 0, 0); for (const f of this.mid) { const a = f.key < 0 ? 0 : 1; if (Math.hypot(f.x + x * a - cam.x, f.z + z * a - cam.z) >= c) show(f, x * a, z * a); }
      this.crumbs(I, env, t, cam);
    } else { this.flatFar.shift.z = this.roughFar.shift.z = 0; }
    if (cam.y < 260) this.flatFar.shift.z = this.roughFar.shift.z = NEAR; for (let i = 0; i < I.drift.fronts.length; i++) falling(I, i, (x, y, z, r, form, turn) => { if (r > 0.1 && (x - cam.x) ** 2 + (z - cam.z) ** 2 < 6e6) rough.add(x, y, z, form, Math.cos(turn), Math.sin(turn), r, r * 0.8, r * 0.75, 0.3 + form * 0.05); }); flat.send(); rough.send();
  }
  /** Bits too small to matter to a hull lie between the floes and make way for it. */
  private crumbs(I: Ice, env: Env, t: number, cam: THREE.Vector3) {
    if (cam.y > 60) return; const C = 4.6, B = this.brash, A = this.brashAt, far = this.high ? 85 : 48; if (Math.hypot(cam.x - A[0], cam.z - A[1]) > 9 || t - A[4] > 12 || t < A[4]) {
      B.length = 0; this.brashAt = [cam.x, cam.z, I.dx, I.dz, t]; const u = cam.x - I.dx, v = cam.z - I.dz; for (let j = Math.floor((v - far) / C); j <= (v + far) / C; j++) for (let i = Math.floor((u - far) / C); i <= (u + far) / C; i++) { const h = hash2(i, j, 71), x = (i + hash2(i, j, 72)) * C + I.dx, z = (j + hash2(i, j, 73)) * C + I.dz, m = I.thick(x, z); if (h > m * 0.9 - 0.04 || (x - cam.x) ** 2 + (z - cam.z) ** 2 > far * far) continue; B.push(x, z, (0.16 + 0.75 * hash2(i, j, 74) ** 2.5) * (0.5 + 0.5 * smooth(0, 0.3, m * 0.9 - h)), h, hash2(i, j, 75)); }
    }
    const sx = I.dx - this.brashAt[2], sz = I.dz - this.brashAt[3], near = I.hulls; for (let k = 0; k < B.length; k += 5) {
      let x = B[k] + sx, z = B[k + 1] + sz; const r = B[k + 2]; for (const q of near.values()) { const dx = x - q.x, dz = z - q.z, u = dx * q.ux + dz * q.uz, v = dz * q.ux - dx * q.uz, w = q.w * 0.5 * Math.sqrt(Math.max(0, 1 - (u / (q.l * 0.55)) ** 2)) + r + 0.25; if (Math.abs(u) < q.l * 0.55 + r && Math.abs(v) < w) { const s = (v < 0 ? -w : w) - v; x -= q.uz * s; z += q.ux * s; } }
      const w = this.ride(env, x, z, r, env.map.shelterAt(x, z)), a = B[k + 4] * TAU; this.flat.add(x, w.h - 0.02, z, Math.floor(B[k + 3] * 997) % 10, Math.cos(a), Math.sin(a), r, r * (0.6 + 0.4 * B[k + 4]), 0.07 + 0.09 * r, B[k + 4] * 0.4 + 0.01, w.x * 0.8, w.z * 0.8);
    }
  }
  dispose() { for (const p of [this.flat, this.flatFar, this.rough, this.roughFar, this.table]) p?.dispose(); }
}
export { GROWLER };
