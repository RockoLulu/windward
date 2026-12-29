import { bendView } from './bend.ts';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, smooth } from '../sim/math.ts';
import type { Seamark } from '../sim/seamarks.ts';
import type { Env } from '../sim/weather.ts';
import { terrainHeight } from '../sim/world.ts';
import { hazed, type Atmosphere } from './sky.ts';

const RED = 0xb3161b, GREEN = 0x0b6b3a, YELLOW = 0xe3a90c, BLACK = 0x17191b, WHITE = 0xe6e4dc, STEEL = 0x8f9698, WEED = 0x2a2f17;
type Ring = [r: number, y: number];
/** Turned part in one colour; rings from the bottom up, repeated radii give a hard edge. */
const turned = (rings: Ring[], c: number, seg: number) => {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [], k = new THREE.Color(c);
  for (let i = 0; i < rings.length - 1; i++) {
    const [r0, y0] = rings[i], [r1, y1] = rings[i + 1], l = Math.hypot(r1 - r0, y1 - y0) || 1, nr = (y1 - y0) / l, ny = (r0 - r1) / l, b = pos.length / 3;
    for (let j = 0; j <= seg; j++) { const a = (j / seg) * Math.PI * 2, x = Math.cos(a), z = Math.sin(a); pos.push(x * r0, y0, z * r0, x * r1, y1, z * r1); for (let q = 0; q < 2; q++) { nor.push(x * nr, ny, z * nr); col.push(k.r, k.g, k.b); } }
    for (let j = 0; j < seg; j++) { const a = b + j * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); return g;
};
const can = (r: number, y: number, h: number, c: number, seg: number) => turned([[0, y], [r, y], [r, y + h], [0, y + h]], c, seg);
const cone = (r: number, y: number, h: number, c: number, seg: number, down = false) => turned(down ? [[0, y], [r, y + h], [0, y + h]] : [[0, y], [r, y], [0, y + h]], c, seg);
const rod = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r: number, c: number) => { const d = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0), L = d.length(), g = turned([[r, 0], [r, L]], c, 5); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); return g.translate(x0, y0, z0); };

type Look = `${Seamark['kind']}${'P' | 'S'}${'C' | 'N'}`;
const lookOf = (m: Seamark) => `${m.kind}${m.pillar ? 'P' : 'S'}${m.can ? 'C' : 'N'}` as Look;
/** Height of the light above the water, and where the number goes: [height, radius, size]. */
const LAMP = { P: 4.55, S: 4.0 }, PLATE = { P: [1.9, 0.82, 0.95], S: [1.75, 0.237, 0.3] } as const;

function shape(m: Seamark, high: boolean): THREE.BufferGeometry {
  const s = high ? 18 : 10, c = m.kind === 'green' ? GREEN : m.kind === 'red' || m.kind === 'safe' ? RED : YELLOW, g: THREE.BufferGeometry[] = [], side = m.kind === 'red' || m.kind === 'green';
  if (m.pillar) {
    // A float with a skirt, the can or cone that makes its shape tell from afar, lantern and topmark.
    g.push(turned([[0.5, -1.4], [1.1, -0.7], [1.2, 0.16]], WEED, s), turned([[1.2, 0.16], [1.2, 0.62], [1.08, 0.74], [0.8, 0.78]], c, s));
    if (m.kind === 'safe') { const n = 8, q = turned([[0.62, 0.78], [0.52, 3.3], [0, 3.3]], WHITE, 32), col = q.attributes.color as THREE.BufferAttribute, a = new THREE.Color(RED); for (let i = 0; i < col.count; i++) { const j = Math.floor((i % 66) / 2); if (Math.floor((j / 32) * n) % 2) col.setXYZ(i, a.r, a.g, a.b); } g.push(q); }
    else if (m.can) g.push(turned([[0.8, 0.78], [0.8, 2.75], [0.72, 2.85], [0, 2.85]], c, s)); else g.push(turned([[0.92, 0.78], [0.3, 3.05], [0, 3.05]], c, s));
    const y = m.kind === 'safe' ? 3.3 : m.can ? 2.85 : 3.05; for (let i = 0; i < 3; i++) { const a = i * 2.094; g.push(rod(Math.cos(a) * 0.26, y, Math.sin(a) * 0.26, Math.cos(a) * 0.2, 4.35, Math.sin(a) * 0.2, 0.03, STEEL)); }
    g.push(turned([[0.27, 4.3], [0.27, 4.38], [0, 4.38]], STEEL, 10), turned([[0.13, 4.38], [0.13, 4.7], [0, 4.76]], 0x30363a, 8), rod(0, 4.7, 0, 0, 5.1, 0, 0.03, STEEL));
    if (m.kind === 'safe') { const b = new THREE.SphereGeometry(0.36, 12, 8).translate(0, 5.35, 0), n = b.attributes.position.count, k = new THREE.Color(RED), cc = new Float32Array(n * 3); for (let i = 0; i < n; i++) cc.set([k.r, k.g, k.b], i * 3); b.deleteAttribute('uv'); b.setAttribute('color', new THREE.BufferAttribute(cc, 3)); g.push(b); }
    else g.push(m.can ? can(0.34, 5.05, 0.62, c, 12) : cone(0.4, 5.05, 0.68, c, 12));
    // Eyes for lifting it aboard.
    for (const a of [0.6, 3.74]) g.push(rod(Math.cos(a) * 1, 0.72, Math.sin(a) * 1, Math.cos(a) * 1, 0.98, Math.sin(a) * 1, 0.05, STEEL));
  } else {
    // Spar: a thicker foot that floats it, a long pole, a light and the topmark.
    const at = (y: number) => 0.27 - 0.11 * smooth(0.5, 3.7, y), pole = (y0: number, y1: number, k: number) => turned([[at(y0), y0], [at(y1), y1]], k, s), N = m.kind;
    g.push(turned([[0.12, -2.6], [0.27, -1.6], [0.27, 0.18]], WEED, s));
    if (N === 'special') g.push(pole(0.18, 3.7, YELLOW)); else if (N === 'danger') g.push(pole(0.18, 1.4, BLACK), pole(1.4, 2.6, RED), pole(2.6, 3.7, BLACK)); else if (side) g.push(pole(0.18, 2.5, c), pole(2.5, 2.72, m.kind === 'red' ? 0xe0524c : 0x4fae78), pole(2.72, 3.7, c));
    else { const [a, b, d] = N === 'north' ? [YELLOW, YELLOW, BLACK] : N === 'south' ? [BLACK, BLACK, YELLOW] : N === 'east' ? [BLACK, YELLOW, BLACK] : [YELLOW, BLACK, YELLOW]; g.push(pole(0.18, 1.4, a), pole(1.4, 2.5, b), pole(2.5, 3.7, d)); }
    g.push(turned([[0.16, 3.7], [0.16, 3.78], [0, 3.78]], c === YELLOW ? BLACK : c, 10), turned([[0.085, 3.78], [0.085, 4.1], [0, 4.16]], 0x30363a, 8), rod(0, 4.1, 0, 0, side || N === 'special' ? 4.35 : 5.6, 0, 0.022, STEEL));
    if (side) g.push(m.can ? can(0.27, 4.34, 0.5, c, 12) : cone(0.31, 4.34, 0.56, c, 12));
    else if (N === 'special') g.push(rod(-0.24, 4.3, 0, 0.24, 4.78, 0, 0.045, YELLOW), rod(0.24, 4.3, 0, -0.24, 4.78, 0, 0.045, YELLOW));
    else if (N === 'danger') g.push(...[4.6, 5.15].map((y) => turned(Array.from({ length: 7 }, (_, i): Ring => [0.24 * Math.sin((i * Math.PI) / 6), y - 0.24 * Math.cos((i * Math.PI) / 6)]), BLACK, 12)));
    else { g.push(cone(0.31, 4.36, 0.52, BLACK, 12, N === 'south' || N === 'east'), cone(0.31, 4.98, 0.52, BLACK, 12, N === 'south' || N === 'west')); }
  }
  const out = mergeGeometries(g)!; for (const q of g) q.dispose(); return out;
}
/** White numbers, 10 by 10 in a sheet. */
function digits(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 640; const g = c.getContext('2d')!; g.fillStyle = '#f2f1ea'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 54px "Barlow Condensed", "Arial Narrow", sans-serif';
  for (let i = 0; i < 100; i++) g.fillText(String(i), (i % 10) * 64 + 32, Math.floor(i / 10) * 64 + 35); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
/** Three curved number plates around the buoy. */
function plates(p: readonly [number, number, number]): THREE.BufferGeometry {
  const [y, r, s] = p, half = Math.min(0.95, (s * 0.5) / r), pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], n = 4;
  for (let k = 0; k < 3; k++) { const b = pos.length / 3, a0 = k * 2.094; for (let i = 0; i <= n; i++) { const f = i / n, a = a0 + half * (1 - 2 * f), x = Math.cos(a), z = Math.sin(a); for (const v of [0, 1]) { pos.push(x * r, y + (v - 0.5) * s, z * r); nor.push(x, 0, z); uv.push(f, v); } } for (let i = 0; i < n; i++) { const a = b + i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
}

/** Brightness of a mark's light at a time: red and green flash every three seconds, cardinals count the hours of the clock. */
export function flash(m: Seamark, t: number): number {
  const on = (a: number, d: number) => (a >= 0 && a < d ? smooth(0, 0.06, a) * smooth(d, d - 0.12, a) : 0);
  if (m.light !== undefined) { // As charted: fixed, isophase, occulting, quick or a flash every so many seconds.
    const [k, p] = m.light.split(' '), T = Number(p) || 1, q = (t + m.phase) % T; return !k ? 0 : k === 'F' ? 1 : k === 'Iso' ? on(q, T / 2) : k === 'Oc' ? 1 - on(q, T * 0.25) : on(q, Math.min(0.75, T * 0.5));
  }
  if (m.kind === 'red' || m.kind === 'green') return on((t + m.phase) % 3, 0.75);
  if (m.kind === 'safe') return on((t + m.phase) % 4, 2);
  const n = m.kind === 'north' ? 99 : m.kind === 'east' ? 3 : m.kind === 'south' ? 6 : 9, T = m.kind === 'east' ? 10 : 15, q = (t + m.phase) % T;
  return m.kind === 'south' && q > 6.2 && q < 8.4 ? on(q - 6.3, 2) : Math.floor(q) < n ? on(q % 1, 0.45) : 0;
}

/** The region's buoys: one draw call for each kind, afloat on the same waves as the boats, with their lights at night. */
export class Buoys {
  readonly root = new THREE.Group();
  private readonly marks: Seamark[]; private readonly sets: { mesh: THREE.InstancedMesh; marks: Seamark[] }[] = []; private readonly plate: { mesh: THREE.InstancedMesh; marks: Seamark[] }[] = [];
  private readonly lights: THREE.Points; private readonly at: Float32Array; private readonly lit: Float32Array; private readonly uK = { value: 0 }; private readonly uH = { value: 800 };
  private readonly m4 = new THREE.Matrix4(); private readonly q = new THREE.Quaternion(); private readonly e = new THREE.Euler(); private readonly p = new THREE.Vector3(); private readonly s = new THREE.Vector3(); private readonly top = new THREE.Vector3();
  /** Distance from the camera to the nearest one, for the picture in the water. */
  nearest = 1e9;
  constructor(marks: Seamark[], high: boolean, atm: Atmosphere) {
    this.marks = marks; for (const m of marks) this.pose.set(m, new THREE.Matrix4()); const paint = hazed(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0 }), atm), by = new Map<Look, Seamark[]>(); for (const m of marks) { const k = lookOf(m); by.get(k)?.push(m) ?? by.set(k, [m]); }
    // Seasons at sea: faded and streaked paint, a green foot, and what the gulls leave on top.
    const own = paint.onBeforeCompile.bind(paint);
    paint.onBeforeCompile = (s, r) => {
      own(s, r); s.vertexShader = 'varying vec3 vOwn; varying float vAge;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvOwn = position; vAge = fract(instanceMatrix[3].x * 0.0137 + instanceMatrix[3].z * 0.0291);');
      s.fragmentShader = `varying vec3 vOwn; varying float vAge; float worn(vec2 p){ vec2 i = floor(p), f = fract(p); f *= f * (3.0 - 2.0 * f); vec4 h = fract(sin(vec4(dot(i, vec2(12.99, 78.23)), dot(i + vec2(1.0, 0.0), vec2(12.99, 78.23)), dot(i + vec2(0.0, 1.0), vec2(12.99, 78.23)), dot(i + 1.0, vec2(12.99, 78.23)))) * 4375.5); return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }\n` + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        float wa = atan(vOwn.z, vOwn.x) * 6.0 + vAge * 40.0, run = worn(vec2(wa, vOwn.y * 0.6)) * 0.65 + worn(vec2(wa * 2.7, vOwn.y * 1.7)) * 0.35, blot = worn(vec2(wa * 0.6, vOwn.y * 3.0 + vAge * 9.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.8 + 0.035, blot * (0.35 + 0.65 * vAge));
        diffuseColor.rgb *= 1.0 - 0.3 * smoothstep(0.5, 0.85, run) * smoothstep(3.6, 0.6, vOwn.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.04, 0.012), smoothstep(0.75, 0.1, vOwn.y + (run - 0.5) * 0.5) * 0.8);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6, 0.58, 0.52), smoothstep(0.62, 0.72, run + 0.12 * vAge) * smoothstep(3.0, 5.4, vOwn.y) * 0.55);`);
    };
    const inst = (g: THREE.BufferGeometry, m: THREE.Material, n: number) => { const I = new THREE.InstancedMesh(g, m, n); I.frustumCulled = false; I.instanceMatrix.setUsage(THREE.DynamicDrawUsage); I.castShadow = high; this.root.add(I); return I; };
    for (const list of by.values()) this.sets.push({ mesh: inst(shape(list[0], high), paint, list.length), marks: list });
    const num = hazed(new THREE.MeshStandardMaterial({ map: digits(), transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), atm), was = num.onBeforeCompile.bind(num);
    num.onBeforeCompile = (s, r) => { was(s, r); s.vertexShader = 'attribute float aNo;\n' + s.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = (vec2(mod(aNo, 10.0), 9.0 - floor(aNo / 10.0 + 0.001)) + uv) / 10.0;'); };
    for (const big of [true, false]) { const list = marks.filter((m) => m.no > 0 && m.no < 100 && !(m.label && /\D/.test(m.label)) && m.pillar === big); if (!list.length) continue; const g = plates(PLATE[big ? 'P' : 'S']); g.setAttribute('aNo', new THREE.InstancedBufferAttribute(Float32Array.from(list, (m) => m.no), 1)); const I = inst(g, num, list.length); I.castShadow = false; I.renderOrder = 11; this.plate.push({ mesh: I, marks: list }); }
    // Lamps, and their long reflections on the water, are sprites: they must show from miles off.
    const n = marks.length, col = new Float32Array(n * 6), c = new THREE.Color(); this.at = new Float32Array(n * 6); this.lit = new Float32Array(n * 4);
    marks.forEach((m, i) => { c.set(m.kind === 'red' ? 0xff1a10 : m.kind === 'green' ? 0x10ff58 : m.kind === 'special' ? 0xffc020 : 0xfff0c8); for (const o of [i, n + i]) c.toArray(col, o * 3); });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.at, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aL', new THREE.BufferAttribute(this.lit, 2).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aC', new THREE.BufferAttribute(col, 3));
    this.lights = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uK: this.uK, uH: this.uH, uFogDensity: atm.u.uFogDensity, uVeil: atm.u.uVeil },
      vertexShader: `attribute vec2 aL; attribute vec3 aC; uniform float uK, uH, uFogDensity, uVeil; varying vec3 vC; varying float vR; void main(){ vec4 q = modelViewMatrix * vec4(position, 1.0); float d = length(q.xyz), f = d * uFogDensity * 0.45; vR = aL.y; vC = aC * aL.x * uK * exp(-f * f - f * 0.18) * (1.0 - uVeil * smoothstep(1600.0, 3300.0, d)); q.xyz *= 1.0 - 0.6 / max(1.2, d);
        ${bendView('q')} gl_Position = projectionMatrix * q; gl_PointSize = clamp((vR > 0.5 ? 2.6 : 2.2) * projectionMatrix[1][1] * uH * 0.5 / d, uH * (vR > 0.5 ? 0.019 : 0.016), uH * 0.12); if (aL.x < 0.004) gl_Position = vec4(2.0); }`,
      fragmentShader: `varying vec3 vC; varying float vR; void main(){ vec2 c = gl_PointCoord * 2.0 - 1.0; if (vR > 0.5) c.x *= 4.5; float d = dot(c, c); if (d > 1.0) discard; float h = 1.0 - d; vec3 k = vC * (h * h * h * 0.55) + (vR > 0.5 ? vec3(0.0) : (vC * 1.6 + vec3(0.5) * max(vC.r, vC.g)) * smoothstep(0.09, 0.02, d)); gl_FragColor = vec4(k, 1.0); }` }));
    this.lights.frustumCulled = false; this.lights.renderOrder = 23; this.lights.visible = false; this.lights.onBeforeRender = (r) => { this.uH.value = r.getDrawingBufferSize(size).y; }; this.root.add(this.lights);
  }
  update(env: Env, t: number, cam: THREE.Vector3, day: number, glow: number, race: boolean) {
    const n = this.marks.length; if (!n) return; const night = clamp(1 - day * 1.6, 0, 1) + smooth(4000, 1500, env.now.vis) * 0.5; this.uK.value = night * 2.1 * glow; this.lights.visible = night > 0.03; this.nearest = 1e9;
    const lean = Math.min(0.12, env.now.wind * 0.007), wx = -Math.sin(env.meanFrom) * lean, wz = Math.cos(env.meanFrom) * lean;
    for (let i = 0; i < n; i++) {
      const m = this.marks[i], d = Math.hypot(m.x - cam.x, m.z - cam.z), off = m.roads && race; let y = 0, tx = wx * 0.6, tz = wz * 0.6;
      if (m.post) { y = Math.max(0.5, terrainHeight(m.x, m.z) + 0.4); tx = tz = 0; } else if (d < 900 && !off) {
        this.nearest = Math.min(this.nearest, d); const a = env.map.shelterAt(m.x, m.z), cut = m.pillar ? 1.2 : 0.7, h = env.waves.height(m.x, m.z, a, cut); y = h * (m.pillar ? 1 : 0.85);
        if (d < 350) { const k = m.pillar ? 0.75 : 0.5; tx += (env.waves.height(m.x + 1.5, m.z, a, cut) - h) * -k / 1.5; tz += (env.waves.height(m.x, m.z + 1.5, a, cut) - h) * -k / 1.5; const r = 0.035 * Math.min(1, env.waves.hs * a * 2.5); tx += Math.sin(t * 1.9 + m.phase * 5) * r; tz += Math.cos(t * 1.55 + m.phase * 3) * r; }
        const pull = Math.hypot(m.dx, m.dz); if (pull > 0.01) { const k = Math.min(0.5, pull * 0.3) / pull; tx += m.dx * k; tz += m.dz * k; }
      }
      // Far away a pole would be thinner than a pixel; it is drawn stouter there, as the eye would still find it.
      const fat = off ? 0 : clamp(d / (m.pillar ? 330 : 135), 1, m.pillar ? 1.9 : 2.5), tall = off ? 0 : 1 + (fat - 1) * 0.35;
      this.p.set(m.x + m.dx, y, m.z + m.dz); this.e.set(tz, m.phase * 2.1, -tx); this.q.setFromEuler(this.e); this.s.set(fat, tall, fat); this.pose.get(m)!.copy(this.m4.compose(this.p, this.q, this.s));
      const H = LAMP[m.pillar ? 'P' : 'S'], o = n + i, L = this.lights.visible && !off ? flash(m, t) : 0; this.top.set(0, H, 0).applyMatrix4(this.m4).toArray(this.at, i * 3); this.lit[i * 2] = L;
      const f = cam.y / (cam.y + this.top.y); this.at[o * 3] = cam.x + (this.top.x - cam.x) * f; this.at[o * 3 + 1] = 0.35; this.at[o * 3 + 2] = cam.z + (this.top.z - cam.z) * f; this.lit[o * 2] = L * 0.3; this.lit[o * 2 + 1] = 1;
    }
    for (const s of this.sets) { s.marks.forEach((m, i) => s.mesh.setMatrixAt(i, this.pose.get(m)!)); s.mesh.instanceMatrix.needsUpdate = true; }
    // Numbers are read close up only.
    for (const s of this.plate) { let k = 0; const no = s.mesh.geometry.attributes.aNo as THREE.InstancedBufferAttribute; for (const m of s.marks) if (!(m.roads && race) && Math.hypot(m.x - cam.x, m.z - cam.z) < 260) { no.setX(k, m.no); s.mesh.setMatrixAt(k++, this.pose.get(m)!); } s.mesh.count = k; s.mesh.visible = k > 0; s.mesh.instanceMatrix.needsUpdate = no.needsUpdate = true; }
    this.lights.geometry.attributes.position.needsUpdate = this.lights.geometry.attributes.aL.needsUpdate = true;
  }
  private readonly pose = new Map<Seamark, THREE.Matrix4>();
  dispose() { this.root.removeFromParent(); for (const s of [...this.sets, ...this.plate]) { s.mesh.geometry.dispose(); const m = s.mesh.material as THREE.MeshStandardMaterial; m.map?.dispose(); m.dispose(); s.mesh.dispose(); } this.lights.geometry.dispose(); (this.lights.material as THREE.Material).dispose(); }
}
const size = new THREE.Vector2();
