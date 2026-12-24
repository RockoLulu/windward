import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BoatSim, SailState } from '../sim/boat.ts';
import type { FlightSpec } from '../sim/boats.ts';
import { DEG, clamp, lerp, mulberry, smooth } from '../sim/math.ts';
import { clothMaterial, patch } from './boatModel.ts';
import { quality } from './assets.ts';
import { stowed } from './stow.ts';

/** Parts shared by the boats that fly: carbon, wings, foil arms, deck-sweeping sails and what is seen of a foil under water. */

export interface Part { g: THREE.BufferGeometry; c: number }
/** One geometry with a colour per part, so a whole assembly is a single draw call. Keeps colours a part brought along. */
export function bake(parts: Part[]): THREE.BufferGeometry {
  const c = new THREE.Color();
  return mergeGeometries(parts.map(({ g, c: hex }) => {
    const h = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(h.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') h.deleteAttribute(k);
    if (!h.attributes.color) { c.setHex(hex); const n = h.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); h.setAttribute('color', new THREE.BufferAttribute(a, 3)); }
    return h;
  }))!;
}

let carbonMat: THREE.MeshStandardMaterial | null = null;
/** Lacquered carbon twill; the weave shows on dark parts close up. One material for every boat. */
export function carbon(): THREE.MeshStandardMaterial {
  if (carbonMat) return carbonMat;
  const m = quality.high ? new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, clearcoat: 0.55, clearcoatRoughness: 0.1, side: THREE.DoubleSide }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = 'varying vec3 vBp, vBn;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBp = position; vBn = objectNormal;');
    s.fragmentShader = 'varying vec3 vBp, vBn;\n' + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      { vec3 an = abs(vBn); vec2 p = (an.y > max(an.x, an.z) ? vBp.xz : an.z > an.x ? vBp.xy : vBp.zy) * 120.0; float k = smoothstep(0.9, 0.25, max(fwidth(p.x), fwidth(p.y))) * smoothstep(0.05, 0.02, max(vColor.r, vColor.b));
        vec2 c = floor(p), f = fract(p) - 0.5; bool warp = mod(c.x + c.y, 4.0) < 2.0; vec3 v = normalize(vViewPosition), n = normalize(vNormal); float tow = warp ? 1.0 - 2.0 * f.x * f.x : 1.0 - 2.0 * f.y * f.y, sheen = 0.5 + 0.5 * sin(dot(v, n) * 9.0 + (warp ? 0.0 : 2.2));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (0.55 + 0.6 * tow) + vec3(0.030, 0.032, 0.036) * tow * sheen, k); }`);
  };
  m.customProgramCacheKey = () => 'carbon'; return carbonMat = m;
}

const ghostU = { uY: { value: 0 }, uT: { value: 0 }, uLight: { value: new THREE.Color(1, 1, 1) } };
let ghostMat: THREE.MeshBasicMaterial | null = null;
/**
 * A foil seen through the surface. The sea is opaque and marks its pixels in the stencil; this draws the part of the
 * foil behind those pixels, fading into the water with depth. Lives on layer 1 so the mirror does not see it.
 */
export function ghost(g: THREE.BufferGeometry, parent: THREE.Object3D): THREE.Mesh {
  if (!ghostMat) {
    const m = ghostMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, depthFunc: THREE.GreaterDepth, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc, fog: false, side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, ghostU);
      s.vertexShader = 'uniform float uY, uT; varying vec3 vWp, vWn;\n' + s.vertexShader.replace('#include <project_vertex>', `vec4 wp = modelMatrix * vec4(transformed, 1.0); float dw = max(0.0, uY - wp.y); vWn = mat3(modelMatrix) * normal;
        // Refraction lifts the picture towards the surface and the ripples shake it.
        vWp = wp.xyz; wp.y += dw * 0.25; wp.xz += dw * 0.035 * vec2(sin(uT * 3.1 + wp.z * 2.3), cos(uT * 2.7 + wp.x * 1.9)); vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;`);
      s.fragmentShader = 'uniform float uY; uniform vec3 uLight; varying vec3 vWp, vWn;\n' + s.fragmentShader.replace('#include <map_fragment>', `float dw = uY - vWp.y; vec3 V = normalize(cameraPosition - vWp); float vy = max(V.y, 0.05), F = 0.02 + 0.98 * pow(1.0 - vy, 5.0), path = max(dw, 0.0) * 1.35 / sqrt(1.0 - 0.56 * (1.0 - vy * vy));
        vec3 att = exp(-vec3(0.95, 0.20, 0.24) * path); float up = 0.5 + 0.5 * normalize(vWn).y; diffuseColor = vec4((vec3(0.012) + vec3(0.035, 0.050, 0.052) * smoothstep(0.4, 1.0, abs(up * 2.0 - 1.0))) * att * uLight + vec3(0.003, 0.021, 0.024) * (1.0 - att) * uLight, 0.7 * exp(-0.55 * path) * (1.0 - F) * smoothstep(-0.25, 0.05, dw));`);
    };
    m.customProgramCacheKey = () => 'ghost';
  }
  const q = new THREE.Mesh(g, ghostMat); q.layers.set(1); q.renderOrder = 11; q.userData.shared = true; parent.add(q); return q;
}
export function ghosts(waterY: number, t: number, light: THREE.Color) { ghostU.uY.value = waterY; ghostU.uT.value = t; ghostU.uLight.value.copy(light); }

const PROF = [0, 0.012, 0.05, 0.12, 0.24, 0.4, 0.56, 0.7, 0.714, 0.73, 0.86, 1];
const naca = (x: number, t: number) => 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
/** Loft an aerofoil through stations; `dir` is the thickness direction of each, `lead` its leading edge. The flap hinge is drawn in. */
export function loft(st: { lead: THREE.Vector3; dir: THREE.Vector3; chord: number; thick: number }[], flap = true, col = 0x121417): THREE.BufferGeometry {
  const ring = [...PROF.map((x) => [x, 1]).reverse(), ...PROF.slice(1).map((x) => [x, -1])], n = ring.length, pos: number[] = [], cl: number[] = [], idx: number[] = [], base = new THREE.Color(col), lite = new THREE.Color(0x23272c), c = new THREE.Color();
  for (const s of st) for (const [x, sg] of ring) {
    const h = sg * naca(x, s.thick) * s.chord; pos.push(s.lead.x - x * s.chord, s.lead.y + s.dir.y * h, s.lead.z + s.dir.z * h);
    if (!flap || x < 0.7) c.copy(base); else if (x === 0.714) c.setHex(0); else c.copy(x === 0.7 ? base : lite); cl.push(c.r, c.g, c.b);
  }
  for (let k = 0; k < st.length - 1; k++) for (let j = 0; j < n - 1; j++) { const a = k * n + j, b = a + n; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  for (const k of [0, st.length - 1]) { const o = k * n; for (let j = 1; j < n - 1; j++) idx.push(o, k ? o + j + 1 : o + j, k ? o + j : o + j + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
/** Horizontal wing, tip to tip across z, with drooping ends. */
export function wing(o: { span: number; chord: number; tip: number; sweep: number; droop: number; thick: number }, col?: number): THREE.BufferGeometry {
  const st = [], M = quality.high ? 12 : 8;
  for (let i = -M; i <= M; i++) {
    const a = 1 - Math.pow(1 - Math.abs(i) / M, 1.5), s = Math.sign(i), round = a > 0.88 ? Math.sqrt(Math.max(0.06, 1 - ((a - 0.88) / 0.12) ** 2)) : 1, ch = lerp(o.chord, o.tip, Math.pow(a, 1.15)) * round, dy = -o.droop * Math.pow(a, 1.35), sl = (o.droop * 1.35 * Math.pow(a, 0.35)) / (o.span / 2), L = Math.hypot(1, sl);
    st.push({ lead: new THREE.Vector3(0.3 * o.chord - o.sweep * Math.pow(a, 1.4) - (1 - round) * 0.35 * o.tip, dy, s * a * (o.span / 2)), dir: new THREE.Vector3(0, 1 / L, (s * sl) / L), chord: ch, thick: o.thick });
  }
  return loft(st, true, col);
}
export function torpedo(len: number, r: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const p = [[0, 0], [0.03, 0.35], [0.1, 0.68], [0.22, 0.93], [0.38, 1], [0.6, 0.86], [0.8, 0.52], [0.93, 0.2], [1, 0]].map(([a, b]) => new THREE.Vector2(b * r, a * len));
  return new THREE.LatheGeometry(p, quality.high ? 18 : 12).rotateZ(Math.PI / 2).translate(x + len * 0.4, y, z);
}

type Arm = NonNullable<FlightSpec['arm']>;
/** Point on a starboard arm in its lowered position, relative to the hinge: it leaves the hull sideways and bends down. */
export function armPoint(a: Arm, t: number, out = new THREE.Vector3()) {
  const d = a.down * DEG, ey = -a.length * Math.cos(d), ez = a.length * Math.sin(d), cy = -0.2 * a.length, cz = Math.min(ez * 0.82, 0.42 * a.length), u = 1 - t;
  return out.set(0, 2 * u * t * cy + t * t * ey, 2 * u * t * cz + t * t * ez);
}
export const armAngle = (a: Arm, k: number) => (a.up - a.down) * k * DEG;

const _p = new THREE.Vector3();
/** Body point to the world. */
export function toWorld(b: BoatSim, x: number, y: number, z: number, out: THREE.Vector3) { const R = b.R, h = y - b.cg0y; return out.set(b.x + R[0] * x + R[1] * h + R[2] * z, b.y + R[3] * x + R[4] * h + R[5] * z, b.z + R[6] * x + R[7] * h + R[8] * z); }
/** Where struts cut the surface, and how deep the foil below still is. Calls back with world x, z. */
export function piercings(b: BoatSim, hit: (x: number, z: number, depth: number, size: number) => void) {
  const s = b.spec, F = s.flight; if (!F) return;
  const along = (at: (t: number) => THREE.Vector3, size: number) => { const deep = b.waterY - at(1).y; if (deep <= 0.02) return; let lo = 0, hi = 1; if (at(0).y <= b.waterY) hi = 0; else for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (at(m).y > b.waterY) lo = m; else hi = m; } const q = at(hi); hit(q.x, q.z, deep, size); };
  if (F.arm) for (const i of [0, 1]) { const A = F.arm, sg = i ? 1 : -1, th = armAngle(A, b.arms[i]), c = Math.cos(th), n = Math.sin(th); along((t) => { armPoint(A, t, _p); return toWorld(b, A.x, A.y + _p.y * c + _p.z * n, sg * (A.z + _p.z * c - _p.y * n), _p); }, A.length * 0.16); }
  else along((t) => toWorld(b, s.board.x, s.board.yTop - t * s.board.span, 0, _p), s.board.chord);
  along((t) => toWorld(b, s.rudder.x, s.rudder.yTop - t * s.rudder.span, 0, _p), s.rudder.chord);
}

let bump: THREE.Texture | null = null;
/** Moulded membrane: full-length battens and faint panel seams instead of the creases of folded cloth. */
function membrane(): THREE.Texture {
  if (bump) return bump;
  const W = quality.high ? 512 : 256, c = document.createElement('canvas'); c.width = W; c.height = W * 2; const g = c.getContext('2d')!, rnd = mulberry(5); g.scale(W / 512, W / 512); g.fillStyle = '#808080'; g.fillRect(0, 0, 512, 1024);
  for (let i = 0; i < 70; i++) { const x = rnd() * 512, y = rnd() * 1024, l = 60 + rnd() * 200, a = (rnd() - 0.5) * 0.5 + (rnd() > 0.7 ? 1.4 : 0), w = 10 + rnd() * 26, s = rnd() > 0.5 ? 255 : 0; for (let k = 3; k > 0; k--) { g.strokeStyle = `rgba(${s},${s},${s},0.035)`; g.lineWidth = (w * k) / 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); } }
  for (const v of BATTENS) for (let k = 4; k > 0; k--) { g.strokeStyle = `rgba(255,255,255,0.16)`; g.lineWidth = k * 2.6; g.beginPath(); g.moveTo(0, 1024 * (1 - v)); g.lineTo(512, 1024 * (1 - v)); g.stroke(); }
  bump = new THREE.CanvasTexture(c); bump.anisotropy = 4; bump.userData.shared = true; return bump;
}
export const BATTENS = [0.09, 0.21, 0.33, 0.45, 0.57, 0.69, 0.81, 0.92];

/** Shape of one class of sail: height of the foot a distance aft along it, half thickness of the spar inside at a height fraction, and how soon the skins close behind it. */
export interface Cut { foot: (d: number) => number; half: (v: number) => number; close: number; draft: number; twist: number; roach: number; flutter: number; peak: number }
/** Deck-sweeping sail of two skins around the spar, one per side, each with its own half of the texture so that letters always read. */
export class FoilSail {
  readonly mesh: THREE.Mesh; private readonly geo = new THREE.BufferGeometry(); private readonly pos: Float32Array; private readonly nor: Float32Array;
  private readonly nu = quality.high ? 21 : 13; private readonly nv = quality.high ? 33 : 21; private readonly cut: Cut; private readonly u: number[];
  constructor(kind: SailState['kind'], tex: THREE.Texture, dark: boolean, cut: Cut) {
    this.cut = cut; const NU = this.nu, NV = this.nv, uv: number[] = [], idx: number[] = [], N = NU * NV; this.u = Array.from({ length: NU }, (_, i) => (i / (NU - 1)) ** 1.4);
    this.pos = new Float32Array(N * 6); this.nor = new Float32Array(N * 6);
    for (const s of [0, 1]) {
      for (let j = 0; j < NV; j++) for (const u of this.u) uv.push(s ? 1 - u * 0.5 : u * 0.5, j / (NV - 1));
      for (let j = 0; j < NV - 1; j++) for (let i = 0; i < NU - 1; i++) { const a = s * N + j * NU + i, b = a + NU; if (s) idx.push(a, b, a + 1, b, b + 1, a + 1); else idx.push(a, a + 1, b, b, a + 1, b + 1); }
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); this.geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage)); this.geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, clothMaterial(kind, tex, dark, membrane()));
    this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
  }
  update(S: SailState, b: BoatSim, t: number) {
    const p = S.spec, C = this.cut, main = S.kind === 'main', side = Math.sign(S.beta) || 1, NU = this.nu, NV = this.nv, U = this.u;
    const twist = (C.twist + 7 * b.flat + 6 * S.pos) * DEG, fl = S.luff * clamp(b.aws / 9, 0.1, 1) * C.flutter, draft = (C.draft - 0.045 * b.flat) * (1 - 0.6 * S.luff), top = p.y + p.luff;
    let k = 0; const P = this.pos;
    for (const s of [-1, 1]) for (let j = 0; j < NV; j++) {
      const v = j / (NV - 1), ang = S.beta + side * twist * Math.max(0, v - 0.06), cb = Math.cos(ang), sb = Math.sin(ang), w = C.half(v) * s;
      const ch = main ? p.foot * (1 - p.taper * v + C.roach * Math.sin(Math.PI * Math.pow(v, 0.8))) : p.foot * (Math.max(0.03, 1 - v * 0.97) - C.roach * Math.sin(Math.PI * v)), x0 = lerp(p.x, p.xHead, v), full = main ? smooth(-0.15, 0.3, v) * (1 - 0.35 * v * v) : 0.75 + 0.5 * v;
      for (let i = 0; i < NU; i++) {
        const u = U[i], d = u * ch, cam = Math.pow(u, 0.72) * (1 - u) * 3.05 * draft * ch * full, fw = fl * ch * (0.03 + 0.09 * u) * (0.35 + 0.65 * v);
        const off = cam * side + fw * (Math.sin(t * 17 - u * 7 + v * 5) + 0.6 * Math.sin(t * 27 + u * 5 - v * 9)) + w * Math.pow(1 - u, C.close), y0 = C.foot(d);
        P[k++] = x0 - d * cb + off * sb; P[k++] = y0 + (top - C.peak * ch * u * u - y0) * v; P[k++] = d * sb + off * cb;
      }
    }
    if (b.furl > 0) for (const s of [0, 1]) stowed(P, NU, NV, b.furl, b.spec.jib ? 'drop' : 'roll', s * NU * NV * 3);
    this.geo.attributes.position.needsUpdate = true;
    const N = this.nor, W = NU * 3;
    for (let s = 0, q = 0; s < 2; s++) for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++, q += 3) {
      const l = i ? q - 3 : q, r = i < NU - 1 ? q + 3 : q, d = j ? q - W : q, u = j < NV - 1 ? q + W : q, ax = P[r] - P[l], ay = P[r + 1] - P[l + 1], az = P[r + 2] - P[l + 2], bx = P[u] - P[d], by = P[u + 1] - P[d + 1], bz = P[u + 2] - P[d + 2];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, L = (Math.sqrt(x * x + y * y + z * z) || 1) * (s ? -1 : 1); N[q] = x / L; N[q + 1] = y / L; N[q + 2] = z / L;
    }
    this.geo.attributes.normal.needsUpdate = true;
  }
  /** Point on one of the skins and the way out from it; the grid is denser at the luff. */
  at(u: number, v: number, side: number, p: THREE.Vector3, n: THREE.Vector3) { patch(this.pos, this.nor, side < 0 ? 0 : this.nu * this.nv, this.nu, this.nv, Math.pow(u, 1 / 1.4), v, p, n); }
}

/** Free only what belongs to one boat; shared geometry and materials are marked. */
export function release(root: THREE.Object3D) {
  root.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || m.userData.shared) return; m.geometry.dispose(); if (m.userData.common) return; const k = m.material as THREE.MeshStandardMaterial; k.map?.dispose(); k.dispose(); });
  root.removeFromParent();
}
