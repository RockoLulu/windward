import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { HullShape } from '../sim/boats.ts';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { COCKPIT as C, type VeeShape } from '../sim/rib.ts';
import { quality } from './assets.ts';
import { V, type Livery } from './boatParts.ts';
import { BLACK, CHROME, GREY, Hardware, RED, SATIN, SMOKE, WEB, rope, type Finish } from './hardware.ts';

/** Everything the coach's boat is made of, built once and shared by all of them. Body axes: x forward, y up from the waterline, z to starboard. */
const GELCOAT: Finish = { c: 0xe6e8e6, r: 0.24, m: 0 }, LINER: Finish = { c: 0xb9bebf, r: 0.6, m: 0 }, FOAM: Finish = { c: 0x4a4f53, r: 0.95, m: 0 }, VINYL: Finish = { c: 0x1d2023, r: 0.55, m: 0 }, RUBBER: Finish = { c: 0x141517, r: 0.8, m: 0 }, COWL: Finish = { c: 0x1b1f24, r: 0.2, m: 0.15 }, LEG: Finish = { c: 0x23282d, r: 0.36, m: 0.25 }, WHITE: Finish = { c: 0xf4f5f3, r: 0.3, m: 0 }, ORANGE: Finish = { c: 0xf05a12, r: 0.5, m: 0 }, YELLOW: Finish = { c: 0xf2c21a, r: 0.5, m: 0 }, BLUE: Finish = { c: 0x1d5fa8, r: 0.4, m: 0 };
const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z);

/** Skin over rings of rounded rectangles, one above the other: [height, middle, half length, half width, squareness]. */
type Ring = [y: number, x: number, a: number, b: number, p: number];
function loft(rings: Ring[], seg = quality.high ? 28 : 16): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  for (const [y, x, a, b, p] of rings) for (let j = 0; j <= seg; j++) { const t = (j / seg) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); pos.push(x + a * Math.sign(c) * Math.abs(c) ** (2 / p), y, b * Math.sign(s) * Math.abs(s) ** (2 / p)); }
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < seg; j++) { const q = i * (seg + 1) + j, r = q + seg + 1; idx.push(q, r, q + 1, q + 1, r, r + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return toCreasedNormals(g, 0.7);
}
/** Side view cut out of a block, with rounded edges. */
function slab(p: [number, number][], half: number, r = 0.02): THREE.BufferGeometry {
  const s = new THREE.Shape(p.map(([x, y]) => new THREE.Vector2(x, y))), g = new THREE.ExtrudeGeometry(s, { depth: 2 * (half - r), bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelOffset: -r, bevelSegments: quality.high ? 3 : 1, curveSegments: 4 });
  return toCreasedNormals(g.translate(0, 0, r - half), 0.6);
}

/** Bent pipe through these points. */
const pipe = (p: THREE.Vector3[], r: number) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p, false, 'centripetal'), quality.high ? p.length * 6 : p.length * 3, r, quality.high ? 10 : 6);

/** Middle of the air tube from the port cone round the stem to the starboard cone, with its radius. */
function spine(sh: VeeShape) {
  const p: THREE.Vector3[] = [], q: number[] = [], N = quality.high ? 34 : 22; for (let i = 0; i <= N; i++) { const s = lerp(-0.043, 0.925, (i / N) ** 0.92); p.push(V(sh.x(s), sh.tubeY(s), -(sh.half(clamp(s, 0, 1)) - 0.25))); q.push(sh.tubeR(s)); }
  p.push(V(2.86, sh.tubeY(0.965), -0.24)); q.push(0.25); const n = p.length; p.push(V(2.94, sh.tubeY(0.98), 0)); q.push(0.25);
  for (let i = n - 1; i >= 0; i--) { p.push(V(p[i].x, p[i].y, -p[i].z)); q.push(q[i]); } return { p, r: q };
}
type Spine = ReturnType<typeof spine>;
/** Sweep along the tube. `at` moves off its surface: angle from outboard over the top, and share of the radius. */
function sweep(S: Spine, r: (i: number) => number, seg: number, at: [angle: number, off: number] | null = null, i0 = 0, i1 = S.p.length - 1): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], T = V(0, 0, 0), O = V(0, 0, 0), U = V(0, 0, 0), c = V(0, 0, 0); const len = [0]; for (let i = 1; i < S.p.length; i++) len.push(len[i - 1] + S.p[i].distanceTo(S.p[i - 1])); const L = len[len.length - 1];
  for (let i = i0; i <= i1; i++) {
    T.copy(S.p[Math.min(S.p.length - 1, i + 1)]).sub(S.p[Math.max(0, i - 1)]).normalize(); O.crossVectors(T, V(0, 1, 0)).normalize().negate(); U.crossVectors(O, T).normalize(); if (U.y < 0) U.negate(); c.copy(S.p[i]);
    if (at) c.addScaledVector(O, Math.cos(at[0]) * (S.r[i] + at[1])).addScaledVector(U, Math.sin(at[0]) * (S.r[i] + at[1])); const R = Math.max(0.002, r(i));
    for (let j = 0; j <= seg; j++) { const a = (j / seg) * Math.PI * 2 - Math.PI / 2, x = Math.cos(a), y = Math.sin(a), nx = O.x * x + U.x * y, ny = O.y * x + U.y * y, nz = O.z * x + U.z * y; pos.push(c.x + nx * R, c.y + ny * R, c.z + nz * R); nor.push(nx, ny, nz); uv.push(len[i] / L, j / seg); }
  }
  for (let i = 0; i < i1 - i0; i++) for (let j = 0; j < seg; j++) { const a = i * (seg + 1) + j, b = a + seg + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
}

/** Deep V with two spray strakes a side, a chine that turns down, and the transom. */
function shell(sh: VeeShape): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [], N = quality.high ? 40 : 24, row = (s: number): [number, number][] => {
    const k = sh.keel(s), c = Math.max(0.03, sh.chine(s)), y = sh.chineY(s), at = (q: number): [number, number] => [c * q, lerp(k, y, q)], step = 0.022 * smooth(0.97, 0.8, s), e = Math.max(0.03, sh.half(s) - 0.3), out: [number, number][] = [[0, k]];
    for (const q of [0.36, 0.68]) { const [a, b] = at(q), [d, f] = at(q + 0.05); out.push([a, b], [d, b - step * 0.25], [d, f]); } const [a, b] = at(0.95); out.push([a, b], [c + 0.02, b - step * 0.6], [c + 0.02, y + 0.05], [Math.max(e, c * 0.9), sh.tubeY(s) - 0.12]); return out;
  };
  const m = row(0.5).length; for (const g of [-1, 1]) { const b0 = pos.length / 3; for (let i = 0; i <= N; i++) { const s = lerp(0.06, 0.972, i / N); for (const [z, y] of row(s)) pos.push(sh.x(s), y, g * z); } for (let i = 0; i < N; i++) for (let j = 0; j < m - 1; j++) { const a = b0 + i * m + j, b = a + m; if (g > 0) idx.push(a, b, a + 1, a + 1, b, b + 1); else idx.push(a, a + 1, b, b, a + 1, b + 1); } }
  // Transom, cut down in the middle for the engine.
  const t = row(0.06), x = sh.x(0.06), b = pos.length / 3; pos.push(x, 0.3, 0); const rim: [number, number][] = [...t, [t[m - 1][0], 0.5], [0.36, 0.5], [0.3, 0.38], [0, 0.38]]; for (const g of [-1, 1]) { const q = pos.length / 3; for (const [z, y] of rim) pos.push(x, y, g * z); for (let i = 0; i < rim.length - 1; i++) if (g > 0) idx.push(b, q + i, q + i + 1); else idx.push(b, q + i + 1, q + i); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return toCreasedNormals(g, 0.35);
}

export interface RibParts { tubes: THREE.BufferGeometry; body: THREE.BufferGeometry; fine: THREE.BufferGeometry; paint: THREE.BufferGeometry; glass: THREE.BufferGeometry; screen: THREE.BufferGeometry; wheel: THREE.BufferGeometry; lever: THREE.BufferGeometry; engine: THREE.BufferGeometry; cowl: THREE.BufferGeometry; prop: THREE.BufferGeometry; lid: THREE.BufferGeometry }
/** Swivel of the engine, and its propeller below. */
export const SWIVEL = { x: -2.9, y: 0.46 }, PROP = { x: -3.32, y: -0.57 }, NAV = { x: 0.3, y: 1.13, z: 0.27 }, MAST = { x: -2.27, y: 2.62 };
let done: RibParts | null = null;

export function ribParts(shape: HullShape): RibParts {
  if (done) return done; const sh = shape as VeeShape, S = spine(sh), hq = quality.high, B = new Hardware(), F = new Hardware(), P = new Hardware(), n = S.p.length;
  const tubes = sweep(S, (i) => S.r[i], hq ? 22 : 14); B.put(shell(sh), GELCOAT);
  // Rubbing strake: a fat black moulding low on the outside, with a thinner one above.
  for (const [a, r] of [[-0.12, 0.038], [0.2, 0.016]] as const) B.put(sweep(S, (i) => r * smooth(2, 5, Math.min(i, n - 1 - i)), hq ? 8 : 5, [a, -0.004], 3, n - 4), RUBBER);
  // --- floor, sides, transom knee
  const X = (x: number) => clamp(x / 6.3 + 0.5, 0, 1), inn = (x: number) => Math.max(0.05, sh.half(X(x)) - 0.42), y0 = C.floor, strip = (a: number, b: number, k: number, f: (x: number) => [number, number][], fin: Finish) => { const pos: number[] = [], idx: number[] = []; for (let i = 0; i <= k; i++) { const x = lerp(a, b, i / k); for (const [z, y] of f(x)) pos.push(x, y, z); } const m = pos.length / 3 / (k + 1); for (let i = 0; i < k; i++) for (let j = 0; j < m - 1; j++) { const p = i * m + j, q = p + m; idx.push(p, p + 1, q, q, p + 1, q + 1); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); B.put(toCreasedNormals(g, 0.5), fin); };
  // Down to the chine she is as wide as the tubes leave her, below it only as wide as the V.
  const vee = (x: number, y: number) => { const s = X(x), k = sh.keel(s), c = sh.chine(s), t = sh.chineY(s); return Math.min(inn(x), y < t ? (c * (y - k)) / (t - k) - 0.03 : 9); }, well = (x: number): [number, number][] => { const w = vee(x, y0), t = Math.max(y0 + 0.01, sh.chineY(X(x))), c = Math.min(inn(x), sh.chine(X(x))), h = sh.tubeY(X(x)) + 0.1; return [[-inn(x), h], [-c, t], [-w, y0], [w, y0], [c, t], [inn(x), h]]; };
  strip(-2.74, 1.76, 14, well, LINER);
  for (let i = 0; i < 9; i++) { const z = (i - 4) * 0.165; const w = Math.abs(z) + 0.09; let b = 1.68; while (b > 0 && vee(b, y0) < w) b -= 0.05; B.box(b + 1.92, 0.012, 0.155, FOAM, M((b - 1.92) / 2, y0 + 0.006, z)); }
  // --- anchor locker: a step up to the bow, with its lid
  const top = C.step.y; strip(C.step.x, 2.78, 8, (x) => [[-inn(x), top], [inn(x), top]], GELCOAT); strip(C.step.x - 0.0001, C.step.x, 1, (x) => (x < C.step.x ? well(x).slice(1, 5) : [[-inn(x), top], [-inn(x), top], [inn(x), top], [inn(x), top]]), GELCOAT);
  B.put(slab([[1.84, top], [2.42, top], [2.42, top + 0.03], [1.84, top + 0.03]], 0.24, 0.008), LINER); F.box(0.05, 0.012, 0.05, CHROME, M(1.88, top + 0.034, 0)); for (const z of [-0.16, 0.16]) F.box(0.07, 0.01, 0.03, CHROME, M(2.42, top + 0.032, z));
  // Bow: roller with the anchor drawn up to it, cleat, painter made up in a coil.
  B.put(slab([[2.74, 1.012], [3.17, 0.975], [3.24, 0.93], [3.25, 0.945], [3.19, 0.995], [2.74, 1.032]], 0.05, 0.004), SATIN); for (const z of [-1, 1]) F.put(slab([[3.1, 0.98], [3.25, 0.93], [3.25, 1.0], [3.2, 1.03], [3.12, 1.02]], 0.004, 0.001), SATIN, M(0, 0, z * 0.05)); F.put(new THREE.CylinderGeometry(0.022, 0.022, 0.09, 12).rotateX(Math.PI / 2), BLACK, M(3.2, 1.0, 0)); F.rope([V(3.2, 1.022, 0), V(2.9, 1.035, 0), V(2.7, 0.86, 0), V(2.6, top + 0.06, 0)], 0.008, rope(0xe4dfcf, 1)); F.cleat(V(2.6, top + 0.02, 0), 0.16); F.coil(V(2.1, top + 0.035, 0.02), 0.16, 0.009, rope(0xe4dfcf, 1), 5); F.rope([V(2.6, top + 0.05, 0), V(2.45, top + 0.04, 0.1), V(2.26, top + 0.045, 0.06)], 0.009, rope(0xe4dfcf, 1));

  // --- console: moulded box with sloping dash, screen, rail
  const c = C.console, T = c.top; B.put(slab([[c.x0 + 0.06, y0], [c.x1, y0], [c.x1 - 0.03, 0.62], [c.x1 - 0.13, T + 0.02], [0.12, T + 0.08], [-0.06, T + 0.05], [c.x0, T - 0.16], [c.x0 + 0.02, 0.62]], c.half, 0.045), GELCOAT);
  B.box(0.3, 0.012, 0.5, VINYL, M(-0.085, T - 0.035, 0, 0, 0, 0.9)); const dash = M(-0.12, T - 0.06, 0, 0, 0, 0.9);
  F.box(0.035, 0.03, 0.05, BLACK, M(0.02, T + 0.09, -0.2)); B.put(new THREE.SphereGeometry(0.055, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), BLACK, M(0.1, T + 0.085, 0)); F.put(new THREE.TorusGeometry(0.056, 0.006, 6, 20), CHROME, M(0.1, T + 0.088, 0, Math.PI / 2));
  for (const z of [-0.19]) { F.put(new THREE.CylinderGeometry(0.043, 0.043, 0.014, 20), BLACK, dash.clone().multiply(M(0.05, 0.012, z))); F.put(new THREE.TorusGeometry(0.043, 0.005, 6, 20), CHROME, dash.clone().multiply(M(0.05, 0.02, z, Math.PI / 2))); F.box(0.004, 0.003, 0.035, RED, dash.clone().multiply(M(0.055, 0.021, z, 0, 0.7))); }
  for (let i = 0; i < 6; i++) F.box(0.026, 0.016, 0.014, i === 2 ? RED : GREY, dash.clone().multiply(M(-0.07, 0.014, -0.23 + i * 0.022))); F.box(0.2, 0.02, 0.24, BLACK, dash.clone().multiply(M(0.03, 0.012, 0.0)));
  // Handset of the radio on its curly lead, kill cord to the driver's leg.
  F.box(0.05, 0.1, 0.035, BLACK, M(c.x0 - 0.005, 0.72, -0.24)); { const p: THREE.Vector3[] = []; for (let i = 0; i <= 40; i++) { const t = i / 40, a = i * 1.6; p.push(V(c.x0 - 0.02 - 0.05 * Math.sin(t * 3.14) + 0.008 * Math.cos(a), 0.68 - 0.18 * Math.sin(t * 3.14) - 0.03 * t, -0.24 + 0.1 * t + 0.008 * Math.sin(a))); } F.rope(p, 0.003, BLACK); } { const p: THREE.Vector3[] = []; for (let i = 0; i <= 60; i++) { const t = i / 60, a = i * 1.5; p.push(V(lerp(c.x0, C.jockeys[0] + 0.24, t) + 0.01 * Math.cos(a), lerp(0.86, 0.62, t) - 0.12 * Math.sin(t * 3.14), lerp(0.2, 0.17, t) + 0.01 * Math.sin(a))); } F.rope(p, 0.0032, RED); }
  // Windscreen, bent round the front, and the rail over it.
  const glass = new THREE.CylinderGeometry(0.42, 0.46, 0.34, hq ? 18 : 10, 1, true, Math.PI / 2 - 0.72, 1.44).applyMatrix4(M(-0.25, T + 0.08, 0, 0, 0, 0.32)); { const p = [V(0.05, T - 0.1, -0.33), V(0.06, T + 0.2, -0.31), V(0.1, T + 0.36, -0.27), V(0.16, T + 0.4, 0), V(0.1, T + 0.36, 0.27), V(0.06, T + 0.2, 0.31), V(0.05, T - 0.1, 0.33)]; B.put(pipe(p, 0.014), CHROME); }
  // Lamps on the shoulders, panel lines, a hatch in front.
  for (const z of [-1, 1]) F.box(0.07, 0.03, 0.045, BLACK, M(NAV.x, NAV.y - 0.02, z * (NAV.z - 0.005))); F.put(slab([[0.415, 0.55], [0.418, 0.55], [0.39, 0.86], [0.387, 0.86]], 0.2, 0.001), LINER); F.box(0.012, 0.03, 0.05, BLACK, M(0.4, 0.8, 0)); for (const z of [-1, 1]) F.box(0.5, 0.008, 0.004, LINER, M(0.12, 0.62, z * (c.half + 0.001)));
  // Side grab rails, fire extinguisher, whiteboard with the course of the day.
  for (const z of [-1, 1]) F.put(pipe([V(-0.02, 0.72, z * c.half), V(-0.02, 0.73, z * (c.half + 0.05)), V(0.26, 0.73, z * (c.half + 0.05)), V(0.26, 0.72, z * c.half)], 0.011), CHROME); F.put(new THREE.CapsuleGeometry(0.045, 0.2, 4, 12), RED, M(0.12, 0.3, c.half + 0.05)); F.rod(V(0.12, 0.42, c.half + 0.05), V(0.12, 0.47, c.half + 0.05), 0.014, BLACK);
  { const w = M(0.12, 0.41, -c.half - 0.018, 0.04), put = (x: number, y: number, a: number, b: number, f: Finish, rz = 0) => F.box(a, b, 0.002, f, w.clone().multiply(M(x, y, -0.011, 0, 0, rz))); B.box(0.44, 0.34, 0.012, GREY, w); B.box(0.415, 0.315, 0.014, WHITE, w.clone().multiply(M(0, 0, -0.002))); const ink: Finish = { c: 0x20356e, r: 0.5, m: 0 };
    for (const [x, y] of [[0, 0.11], [-0.05, -0.08], [0.05, -0.08]]) put(x, y, 0.022, 0.022, RED, 0.78); let a: [number, number] = [0.03, -0.1]; for (const q of [[0.09, -0.02], [-0.04, 0.05], [0.02, 0.11]] as [number, number][]) { const d = Math.hypot(q[0] - a[0], q[1] - a[1]); put((a[0] + q[0]) / 2, (a[1] + q[1]) / 2, d, 0.005, ink, Math.atan2(q[1] - a[1], q[0] - a[0])); a = q; } for (let i = 0; i < 4; i++) put(0.145, 0.1 - i * 0.03, 0.07 - 0.012 * (i % 3), 0.006, ink); put(-0.14, 0.09, 0.006, 0.07, ink); put(-0.13, 0.065, 0.03, 0.005, ink, 0.9); put(-0.15, 0.065, 0.03, 0.005, ink, -0.9); }
  // Cool box with a cushion strapped on: the seat before the console.
  const b = C.box, bx = (b.x0 + b.x1) / 2; B.put(slab([[b.x0, y0 + 0.01], [b.x1, y0 + 0.01], [b.x1 + 0.01, 0.38], [b.x0 - 0.01, 0.38]], b.half, 0.025), BLUE); B.put(slab([[b.x0 - 0.01, 0.38], [b.x1 + 0.01, 0.38], [b.x1, 0.44], [b.x0, 0.44]], b.half + 0.01, 0.018), WHITE); B.put(slab([[b.x0 + 0.02, 0.44], [b.x1 - 0.02, 0.44], [b.x1 - 0.03, b.top], [b.x0 + 0.03, b.top]], b.half - 0.02, 0.025), VINYL); for (const z of [-0.18, 0.18]) F.box(0.44, 0.004, 0.03, WEB, M(bx, b.top + 0.002, z)); for (const z of [-0.12, 0.12]) F.box(0.012, 0.06, 0.035, WHITE, M(b.x1 + 0.014, 0.37, z));

  // --- saddles one behind the other, each with a back to lean on and a hoop for whoever sits behind
  for (const x of C.jockeys) {
    B.put(slab([[x - 0.27, y0], [x + 0.2, y0], [x + 0.25, 0.52], [x + 0.27, 0.66], [x - 0.27, 0.66]], C.half - 0.02, 0.035), GELCOAT); B.put(slab([[x - 0.3, 0.65], [x + 0.28, 0.65], [x + 0.31, 0.72], [x + 0.2, 0.775], [x - 0.12, 0.77], [x - 0.3, 0.8]], C.half, 0.045), VINYL); P.put(slab([[x - 0.301, 0.652], [x + 0.285, 0.652], [x + 0.29, 0.672], [x - 0.303, 0.672]], C.half + 0.004, 0.008), WHITE);
    F.box(0.2, 0.28, 0.006, LINER, M(x, 0.38, C.half - 0.014)); F.box(0.03, 0.012, 0.01, CHROME, M(x + 0.07, 0.38, C.half - 0.008)); for (const z of [-1, 1]) F.box(0.3, 0.03, 0.07, SATIN, M(x + 0.02, y0 + 0.12, z * (C.half + 0.02)));
    const q = x - 0.31; B.put(pipe([V(q + 0.02, 0.62, -0.13), V(q, 0.95, -0.14), V(q - 0.03, 1.1, -0.12), V(q - 0.035, 1.13, 0), V(q - 0.03, 1.1, 0.12), V(q, 0.95, 0.14), V(q + 0.02, 0.62, 0.13)], 0.014), CHROME); B.put(slab([[q - 0.02, 0.82], [q + 0.05, 0.82], [q + 0.035, 1.02], [q - 0.03, 1.02]], 0.13, 0.022), VINYL);
  }

  // --- A-frame, with lights, aerial, horn and the rolled bag that turns her back over
  const leg = (a: THREE.Vector3, z: THREE.Vector3, r = 0.027) => B.rod(a, z, r, LEG, r, hq ? 12 : 8), tx = -2.25, ty = 1.98;
  for (const z of [-1, 1]) { leg(V(-2.62, 0.42, z * 0.72), V(tx - 0.04, ty, z * 0.42)); leg(V(-2.02, 0.42, z * 0.76), V(tx + 0.04, ty, z * 0.42)); leg(V(-2.42, 1.27, z * 0.56), V(-2.13, 1.27, z * 0.58), 0.018); for (const x of [-2.62, -2.02]) F.box(0.11, 0.02, 0.09, LEG, M(x, 0.43, z * 0.75)); }
  leg(V(tx - 0.04, ty, -0.43), V(tx - 0.04, ty, 0.43)); leg(V(tx + 0.04, ty, -0.43), V(tx + 0.04, ty, 0.43)); B.box(0.2, 0.014, 0.62, LEG, M(tx, ty + 0.03, 0)); leg(V(-2.42, 1.27, -0.56), V(-2.42, 1.27, 0.56), 0.018);
  B.put(new THREE.CapsuleGeometry(0.095, 0.46, 6, hq ? 16 : 10), { c: 0xd8dad4, r: 0.8, m: 0 }, M(tx, ty + 0.125, 0, Math.PI / 2)); for (const z of [-0.17, 0.17]) F.put(new THREE.CylinderGeometry(0.099, 0.099, 0.03, hq ? 16 : 10, 1, true), WEB, M(tx, ty + 0.125, z, Math.PI / 2));
  B.rod(V(tx, ty, -0.36), V(MAST.x, MAST.y - 0.03, -0.36), 0.011, WHITE); B.rod(V(tx + 0.02, ty, 0.37), V(tx - 0.12, ty + 0.35, 0.37), 0.012, BLACK); B.rod(V(tx - 0.12, ty + 0.35, 0.37), V(tx - 0.56, ty + 1.55, 0.37), 0.006, WHITE, 0.003);
  F.put(new THREE.SphereGeometry(0.05, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), WHITE, M(tx, ty + 0.04, 0.32)); F.put(new THREE.CylinderGeometry(0.055, 0.018, 0.13, 14, 1, true), WHITE, M(tx + 0.12, ty - 0.02, -0.22, 0, 0, -Math.PI / 2)); for (const z of [-0.1, 0.12]) { F.box(0.05, 0.07, 0.13, BLACK, M(tx + 0.08, ty - 0.05, z)); F.box(0.004, 0.05, 0.11, SMOKE, M(tx + 0.107, ty - 0.05, z)); }
  // Tow post in its knee, line coiled on it; two race marks blown up and lashed behind the seats.
  B.rod(V(-2.46, y0, 0), V(-2.46, 0.98, 0), 0.035, SATIN, 0.032, 14); B.rod(V(-2.46, 0.9, -0.1), V(-2.46, 0.9, 0.1), 0.012, CHROME); F.put(new THREE.SphereGeometry(0.045, 12, 8), SATIN, M(-2.46, 0.99, 0)); B.rod(V(-2.1, y0, 0), V(-2.44, 0.6, 0), 0.02, SATIN); for (let i = 0; i < 4; i++) F.coil(V(-2.46, 0.72 + i * 0.02, 0), 0.075 - 0.004 * i, 0.007, rope(0xd9c23a, 4), 1);
  for (const [z, f] of [[-0.43, ORANGE], [0.43, YELLOW]] as const) { const g = loft([[y0 + 0.02, 0, 0.01, 0.01, 2], [y0 + 0.02, 0, 0.13, 0.13, 2], [y0 + 0.06, 0, 0.18, 0.18, 2], [0.36, 0, 0.195, 0.195, 2], [0.68, 0, 0.18, 0.18, 2], [0.72, 0, 0.13, 0.13, 2], [0.73, 0, 0.01, 0.01, 2]], hq ? 18 : 12); B.put(g, f, M(-1.98, 0, z, 0, 0, 0)); F.put(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 18, 1, true), WEB, M(-1.98, 0.4, z)); F.put(new THREE.TorusGeometry(0.035, 0.008, 6, 12), WHITE, M(-1.98, 0.75, z)); }
  // Paddle and boathook strapped along the port side; fender aft.
  F.rod(V(-0.9, 0.2, -0.75), V(0.9, 0.24, -0.76), 0.014, ORANGE); F.box(0.34, 0.012, 0.15, ORANGE, M(1.05, 0.245, -0.755, 1.4)); F.rod(V(-0.95, 0.19, 0.76), V(1.1, 0.24, 0.76), 0.012, SATIN); F.put(new THREE.CapsuleGeometry(0.07, 0.3, 5, 12), WHITE, M(1.42, 0.17, 0.5, 0, 0.2, Math.PI / 2));

  // --- grab lines: patches along the shoulder of the tube, rope hanging between them; carrying handles inside
  const near = (a: number, i: number, off: number) => { const T1 = S.p[Math.min(n - 1, i + 1)].clone().sub(S.p[Math.max(0, i - 1)]).normalize(), O = V(0, 0, 0).crossVectors(T1, V(0, 1, 0)).normalize().negate(), U = V(0, 0, 0).crossVectors(O, T1).normalize(); if (U.y < 0) U.negate(); return S.p[i].clone().addScaledVector(O, Math.cos(a) * (S.r[i] + off)).addScaledVector(U, Math.sin(a) * (S.r[i] + off)); };
  const half = (n - 1) / 2, every = hq ? 4 : 3; for (const g of [0, 1]) { const l: THREE.Vector3[] = []; for (let i = hq ? 6 : 5; i < half - 1; i += every) { const k = g ? n - 1 - i : i, p = near(0.95, k, 0.004), q = near(0.95, k, 0.05).sub(p).normalize(); F.put(new THREE.CylinderGeometry(0.055, 0.058, 0.007, 16), RUBBER, new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), q), V(1, 1, 1))); l.push(near(0.95, k, 0.018)); if (i + every < half - 1) l.push(near(0.68, g ? n - 1 - (i + every / 2 | 0) : i + every / 2 | 0, 0.014)); } F.rope(l, 0.0085, rope(0x1b1d21, 1)); }
  for (const x of [-1.5, 0.35, 1.5]) for (const z of [-1, 1]) { const i = S.p.findIndex((q) => q.x > x), k = z < 0 ? i : n - 1 - i, d = (o: number, l: number) => { const v = near(1.9, k, o); v.x += l; return v; }; F.put(pipe([d(0, -0.13), d(0.045, -0.09), d(0.045, 0.09), d(0, 0.13)], 0.012), RUBBER); }

  // --- outboard, about its swivel
  const E = new Hardware(), K = new Hardware(), ex = (x: number) => x - SWIVEL.x, ey = (y: number) => y - SWIVEL.y;
  K.put(loft([[ey(0.66), ex(-3.1), 0.24, 0.15, 3], [ey(0.7), ex(-3.12), 0.32, 0.215, 3], [ey(0.8), ex(-3.13), 0.35, 0.235, 3.4], [ey(0.98), ex(-3.145), 0.345, 0.233, 3.6], [ey(1.12), ex(-3.175), 0.31, 0.218, 3.6], [ey(1.2), ex(-3.2), 0.265, 0.195, 3.4], [ey(1.245), ex(-3.205), 0.215, 0.15, 3], [ey(1.262), ex(-3.2), 0.08, 0.06, 2.2], [ey(1.265), ex(-3.19), 0.004, 0.004, 2]]), COWL);
  E.put(loft([[ey(0.7), ex(-3.12), 0.3, 0.19, 3], [ey(0.6), ex(-3.1), 0.26, 0.16, 3], [ey(0.5), ex(-3.08), 0.19, 0.125, 2.8], [ey(0.2), ex(-3.08), 0.15, 0.085, 2.4], [ey(-0.12), ex(-3.09), 0.145, 0.065, 2.2], [ey(-0.26), ex(-3.1), 0.17, 0.05, 2.2], [ey(-0.42), ex(-3.12), 0.15, 0.035, 2], [ey(-0.56), ex(-3.14), 0.13, 0.03, 2]].reverse() as Ring[]), LEG);
  E.put(slab([[ex(-2.88), ey(-0.265)], [ex(-2.96), ey(-0.255)], [ex(-3.44), ey(-0.255)], [ex(-3.44), ey(-0.27)], [ex(-2.96), ey(-0.275)]], 0.105, 0.005), LEG);
  E.put(new THREE.SphereGeometry(1, 16, 10).scale(0.26, 0.058, 0.058), LEG, M(ex(-3.1), ey(PROP.y))); E.put(new THREE.CylinderGeometry(0.056, 0.05, 0.16, 16).rotateZ(Math.PI / 2), LEG, M(ex(-3.18), ey(PROP.y))); E.put(slab([[ex(-2.98), ey(-0.6)], [ex(-3.2), ey(-0.6)], [ex(-3.25), ey(-0.8)], [ex(-3.12), ey(-0.8)]], 0.009, 0.004), LEG);
  // Clamp and tilt tube stay on the transom.
  for (const z of [-1, 1]) B.put(slab([[-2.76, 0.42], [-2.72, 0.42], [-2.72, 0.24], [-2.78, 0.05], [-2.84, 0.1], [-2.94, 0.42], [-2.9, 0.5], [-2.78, 0.48]], 0.02, 0.006), LEG, M(0, 0, z * 0.12)); B.rod(V(SWIVEL.x, SWIVEL.y, -0.17), V(SWIVEL.x, SWIVEL.y, 0.17), 0.026, SATIN); E.rod(V(0, -0.02, 0), V(ex(-3.0), ey(0.1), 0), 0.05, LEG); for (const z of [-0.07, 0.09]) F.put(pipe([V(-2.6, 0.2, z * 2.6), V(-2.74, 0.52, z * 2.2), V(-2.88, 0.72, z * 1.4), V(-2.95, 0.7, z)], 0.016), BLACK);
  // Stripe and power on the cowl, in the owner's colour.
  const trim = new Hardware(); trim.put(loft([[ey(0.84), ex(-3.13), 0.352, 0.237, 3.4], [ey(0.845), ex(-3.13), 0.354, 0.239, 3.4], [ey(0.9), ex(-3.137), 0.354, 0.239, 3.5], [ey(0.905), ex(-3.137), 0.35, 0.236, 3.5]]), WHITE); K.put(loft([[ey(0.722), ex(-3.12), 0.333, 0.224, 3], [ey(0.735), ex(-3.12), 0.336, 0.227, 3]]), BLACK); for (let i = 0; i < 4; i++) K.box(0.012, 0.014, 0.2, BLACK, M(ex(-3.478) + 0.018 * i, ey(1.08 + 0.024 * i), 0, 0, 0, -0.5)); K.box(0.02, 0.05, 0.07, SATIN, M(ex(-3.45), ey(0.76), 0));
  // --- wheel, throttle, propeller, each about its own axis
  const W = new Hardware(), w = C.wheel; W.put(new THREE.TorusGeometry(w.r, 0.014, 8, hq ? 32 : 20), VINYL, M(0, 0, 0, 0, Math.PI / 2)); for (const a of [0.52, 2.62, 4.71]) W.rod(V(0.02, 0, 0), V(0, Math.sin(a) * w.r, Math.cos(a) * w.r), 0.009, SATIN); W.put(new THREE.CylinderGeometry(0.032, 0.04, 0.06, 14).rotateZ(Math.PI / 2), BLACK, M(0.03));
  const Q = new Hardware(); Q.rod(V(0, 0, 0), V(0, 0.15, 0), 0.012, SATIN); Q.put(new THREE.CapsuleGeometry(0.02, 0.06, 4, 10).rotateX(Math.PI / 2), BLACK, M(0, 0.16, -0.015)); B.box(0.13, 0.12, 0.07, BLACK, M(C.throttle.x, C.throttle.y - 0.055, C.throttle.z));
  const R = new Hardware(); R.put(new THREE.CylinderGeometry(0.05, 0.042, 0.17, 14).rotateZ(Math.PI / 2), SATIN, M(-0.03)); for (let i = 0; i < 3; i++) { const g = new THREE.CircleGeometry(0.075, 14).scale(1, 1.05, 1).rotateY(Math.PI / 2 - 0.62), p = g.attributes.position; for (let j = 0; j < p.count; j++) p.setX(j, p.getX(j) - 0.2 * p.getY(j) ** 2); g.translate(-0.02, 0.105, 0); g.computeVertexNormals(); R.put(g, SATIN, M(0, 0, 0, (i * Math.PI * 2) / 3)); }
  const screen = new THREE.PlaneGeometry(0.21, 0.15).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2).applyMatrix4(dash.clone().multiply(M(0.03, 0.0235, 0)));

  // The sea stays out up to the middle of the tubes, but not behind the transom.
  const lp: number[] = [], li: number[] = [], ln = 24; for (let i = 0; i <= ln; i++) { const s = lerp(0.075, 0.965, i / ln); for (const z of [-1, 1]) lp.push(sh.x(s), sh.tubeY(s), z * Math.max(0.03, sh.half(s) - 0.25)); } for (let i = 0; i < ln; i++) li.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3); const lid = new THREE.BufferGeometry(); lid.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); lid.setIndex(li);
  const engine = E.build(), cowl = K.build(); const paint = P.build(), stripe = trim.build();
  done = { tubes, body: B.build(), fine: F.build(), paint, glass, screen, wheel: W.build(), lever: Q.build(), engine, cowl, prop: R.build(), lid }; done.engine.userData.stripe = stripe; for (const g of [...Object.values(done), stripe]) g.userData.shared = true; return done;
}

/** Hypalon: panels welded together with wide tapes, coloured at the bow and the cones, and what she is for along the side. */
export function tubeTexture(l: Livery): THREE.CanvasTexture {
  const W = quality.high ? 2048 : 1024, H = W / 8, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d')!, k = W / 2048; x.fillStyle = '#8e969b'; x.fillRect(0, 0, W, H);
  // v runs from the keel side over outboard (1/4) and top (1/2) to inboard; the canvas is upside down.
  const v = (q: number) => H * (1 - q), band = (a: number, b: number, col: string) => { x.fillStyle = col; x.fillRect(a * W, 0, (b - a) * W, H); };
  band(0, 0.075, l.accent); band(0.925, 1, l.accent); band(0.415, 0.585, l.accent); for (const [a, b] of [[0.075, 0.415], [0.585, 0.925]]) { x.fillStyle = l.accent; x.fillRect(a * W, v(0.425), (b - a) * W, H * 0.03); }
  for (const s of [0.075, 0.16, 0.245, 0.33, 0.415, 0.5, 0.585, 0.67, 0.755, 0.84, 0.925]) { x.fillStyle = 'rgba(20,24,28,.34)'; x.fillRect(s * W - 9 * k, 0, 18 * k, H); x.fillStyle = 'rgba(255,255,255,.1)'; x.fillRect(s * W - 9 * k, 0, 1.5 * k, H); x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(s * W + 8 * k, 0, 1.5 * k, H); }
  // Non-slip tread on top where people step and sit.
  for (const [a, b] of [[0.255, 0.32], [0.68, 0.745], [0.34, 0.4], [0.6, 0.66]]) { x.fillStyle = '#33383c'; x.fillRect(a * W, v(0.6), (b - a) * W, H * 0.16); x.fillStyle = 'rgba(255,255,255,.07)'; for (let i = 0; i < 26; i++) x.fillRect(a * W + ((b - a) * W * i) / 26, v(0.6), 1.5 * k, H * 0.16); }
  x.font = `800 ${36 * k}px system-ui, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#f4f6f6'; for (const s of [0.205, 0.795]) { x.save(); x.translate(s * W, v(0.347)); x.scale(-1, 1); x.fillText('COACH', 0, 0); x.restore(); }
  for (const s of [0.12, 0.37, 0.63, 0.88]) { x.fillStyle = '#23272a'; x.beginPath(); x.arc(s * W, v(0.63), 9 * k, 0, 7); x.fill(); x.fillStyle = '#595f64'; x.beginPath(); x.arc(s * W, v(0.63), 5 * k, 0, 7); x.fill(); }
  // Salt and scuffs.
  let r = 7; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647); for (let i = 0; i < 260; i++) { x.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,.035)' : 'rgba(20,20,20,.04)'; x.beginPath(); x.ellipse(rnd() * W, rnd() * H, (6 + rnd() * 60) * k, (2 + rnd() * 9) * k, 0, 0, 7); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = quality.aniso; return t;
}
let plot: THREE.CanvasTexture | null = null;
/** What the small screen shows: a chart, the way ahead, and figures too small to read. */
export function screenTexture(): THREE.CanvasTexture {
  if (plot) return plot; const c = document.createElement('canvas'); c.width = 224; c.height = 160; const x = c.getContext('2d')!; x.fillStyle = '#123247'; x.fillRect(0, 0, 224, 160); x.fillStyle = '#d9c67a'; x.beginPath(); x.moveTo(0, 30); x.bezierCurveTo(40, 20, 60, 70, 34, 100); x.lineTo(0, 120); x.fill(); x.beginPath(); x.moveTo(150, 0); x.bezierCurveTo(130, 30, 170, 40, 160, 0); x.fill();
  x.strokeStyle = 'rgba(140,200,220,.5)'; for (const q of [16, 34, 56]) { x.beginPath(); x.ellipse(20, 70, 50 + q, 50 + q * 0.8, 0.2, 0, 7); x.stroke(); } x.strokeStyle = '#ff5ac8'; x.lineWidth = 2; x.beginPath(); x.moveTo(96, 118); x.lineTo(128, 24); x.stroke(); x.fillStyle = '#ffffff'; x.beginPath(); x.moveTo(96, 106); x.lineTo(103, 126); x.lineTo(89, 126); x.fill();
  x.fillStyle = '#071018'; x.fillRect(164, 0, 60, 160); x.fillStyle = '#7ef0c0'; x.font = '700 24px system-ui, sans-serif'; for (const [i, t] of ['24.1', '068', '7.2', '13.4'].entries()) x.fillText(t, 169, 28 + i * 38); plot = new THREE.CanvasTexture(c); plot.colorSpace = THREE.SRGBColorSpace; return plot;
}
