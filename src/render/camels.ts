import * as THREE from 'three';
import { clamp, hash2, lerp, smooth, vnoise } from '../sim/math.ts';
import { Shape, blend, hex, spline, type Node, type Pin, type RGB } from './animalShapes.ts';

type P3 = [number, number, number];
const HIDE = hex(0xa67c50), PALE = hex(0xc9a97c), DARK = hex(0x5c3f25), HORN = hex(0x3a2c20), SKIN = hex(0x7d6350);
/** Things that `Shape` does not make: ropes, cloth, locks of hair. */
export class Extra {
  private readonly P: number[] = []; private readonly C: number[] = []; private readonly W: number[] = []; private readonly I: number[] = []; private readonly k = new THREE.Color();
  private readonly seg: number; constructor(seg = 5) { this.seg = seg; }
  private vert(p: P3, c: RGB, w: Pin) { this.P.push(...p); this.k.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace); this.C.push(this.k.r, this.k.g, this.k.b); this.W.push(...w); return this.P.length / 3 - 1; }
  /** A cord through these points; closed if the last is the first. */
  cord(pts: P3[], r: number, c: RGB, seg = this.seg, pin: Pin = [0, 0, 0, 0]) {
    const n = pts.length, base = this.P.length / 3, ring = Math.hypot(pts[0][0] - pts[n - 1][0], pts[0][1] - pts[n - 1][1], pts[0][2] - pts[n - 1][2]) < 1e-4, a = new THREE.Vector3(), t = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
    for (let i = 0; i < n; i++) { const p = pts[i ? i - 1 : ring ? n - 2 : 0], q = pts[i < n - 1 ? i + 1 : ring ? 1 : i]; t.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]).normalize(); a.set(Math.abs(t.x) > 0.8 ? 0 : 1, Math.abs(t.x) > 0.8 ? 1 : 0, 0); u.crossVectors(t, a).normalize(); v.crossVectors(t, u); for (let k = 0; k < seg; k++) { const w = (k / seg) * 6.2832, x = Math.cos(w) * r, y = Math.sin(w) * r; this.vert([pts[i][0] + u.x * x + v.x * y, pts[i][1] + u.y * x + v.y * y, pts[i][2] + u.z * x + v.z * y], c, pin); } }
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < seg; k++) { const p = base + i * seg + k, q = base + i * seg + ((k + 1) % seg); this.I.push(p, q, p + seg, q, q + seg, p + seg); } return this;
  }
  grid(n: number, m: number, f: (u: number, v: number) => P3, c: (u: number, v: number) => RGB, pin: (u: number, v: number) => Pin = () => [0, 0, 0, 0]) {
    const base = this.P.length / 3; for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) this.vert(f(i / n, j / m), c(i / n, j / m), pin(i / n, j / m));
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = base + i * (m + 1) + j, b = a + m + 1; this.I.push(a, a + 1, b, a + 1, b + 1, b); } return this;
  }
  /** One lock: root across `w`, falling by `d` and narrowing to nothing. */
  lock(p: P3, w: P3, d: P3, c: RGB, tip: RGB, pin: Pin) { const a = this.vert([p[0] - w[0], p[1] - w[1], p[2] - w[2]], c, pin), b = this.vert([p[0] + w[0], p[1] + w[1], p[2] + w[2]], c, pin), m = (s: number): P3 => [p[0] + d[0] * 0.45 + s * w[0] * 0.8, p[1] + d[1] * 0.6 + s * w[1] * 0.8, p[2] + d[2] * 0.3 + s * w[2] * 0.8], q = this.vert(m(-1), blend(c, tip, 0.5), pin), r = this.vert(m(1), blend(c, tip, 0.5), pin), e = this.vert([p[0] + d[0], p[1] + d[1], p[2] + d[2]], tip, pin); this.I.push(a, b, q, b, r, q, q, r, e); return this; }
  build() { const g = new THREE.BufferGeometry(); for (const [k, a, n] of [['position', this.P, 3], ['color', this.C, 3], ['aW', this.W, 4]] as const) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((this.P.length / 3) * 2), 2)); g.setIndex(this.I); g.computeVertexNormals(); return g; }
}
export function join(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), idx: number[] = []; let o = 0; for (const q of gs) { for (const i of q.index!.array) idx.push(i + o); o += q.attributes.position.count; }
  for (const k of ['position', 'normal', 'color', 'uv', 'aW']) { const n = gs[0].attributes[k].itemSize, a = new Float32Array(o * n); let at = 0; for (const q of gs) { a.set(q.attributes[k].array as Float32Array, at); at += q.attributes[k].array.length; } g.setAttribute(k, new THREE.Float32BufferAttribute(a, n)); } g.setIndex(idx); return g;
}

/** Trunk and neck from the tail forward. The belly climbs to the loins, the neck leaves the chest low, sags and rises again. */
const TRUNK: Node[] = [[-1.0, 1.4, 0.04, 0.04], [-0.95, 1.42, 0.17, 0.12], [-0.8, 1.46, 0.27, 0.19], [-0.52, 1.51, 0.28, 0.205], [-0.2, 1.48, 0.32, 0.235], [0.14, 1.43, 0.365, 0.25], [0.48, 1.42, 0.385, 0.235], [0.76, 1.42, 0.33, 0.18], [0.97, 1.37, 0.245, 0.135], [1.16, 1.27, 0.185, 0.1], [1.38, 1.2, 0.15, 0.082], [1.58, 1.26, 0.128, 0.072], [1.72, 1.43, 0.115, 0.066], [1.8, 1.66, 0.102, 0.061], [1.84, 1.88, 0.092, 0.058], [1.88, 2.06, 0.085, 0.056], [1.93, 2.13, 0.06, 0.045]];
const HEAD: Node[] = [[1.77, 2.12, 0.035, 0.03], [1.81, 2.135, 0.085, 0.065], [1.92, 2.15, 0.107, 0.084], [2.04, 2.135, 0.1, 0.086], [2.14, 2.1, 0.078, 0.067], [2.25, 2.055, 0.063, 0.053], [2.35, 2.015, 0.061, 0.054], [2.42, 1.985, 0.05, 0.046], [2.455, 1.965, 0.012, 0.012]];
const HUMP: Node[] = [[-0.08, 1.6, 0.52, 0.215], [-0.09, 1.78, 0.4, 0.165], [-0.11, 1.94, 0.265, 0.115], [-0.13, 2.06, 0.135, 0.07], [-0.14, 2.12, 0.025, 0.02]];
/** Legs from the top down, and where hip and knee are. */
const LEGS: { x: number; h: number; z: [number, number]; n: Node[] }[] = [
  { x: 0.66, h: 1.34, z: [0.15, 0.135], n: [[0.62, 1.44, 0.14, 0.03], [0.65, 1.2, 0.13, 0.076], [0.67, 1.0, 0.088, 0.064], [0.675, 0.8, 0.058, 0.05], [0.685, 0.7, 0.058, 0.055], [0.69, 0.62, 0.066, 0.06], [0.68, 0.53, 0.046, 0.044], [0.67, 0.36, 0.033, 0.031], [0.67, 0.15, 0.036, 0.034], [0.68, 0.08, 0.05, 0.045], [0.715, 0.035, 0.098, 0.074], [0.72, 0, 0.092, 0.07]] },
  { x: -0.76, h: 1.42, z: [0.14, 0.13], n: [[-0.72, 1.54, 0.15, 0.03], [-0.72, 1.3, 0.18, 0.082], [-0.7, 1.05, 0.125, 0.082], [-0.76, 0.88, 0.082, 0.056], [-0.825, 0.74, 0.066, 0.046], [-0.835, 0.66, 0.056, 0.046], [-0.81, 0.54, 0.041, 0.037], [-0.77, 0.34, 0.033, 0.031], [-0.75, 0.14, 0.037, 0.034], [-0.74, 0.08, 0.048, 0.043], [-0.705, 0.035, 0.094, 0.07], [-0.7, 0, 0.088, 0.066]] },
];
const KNEE = 0.68;
/** How long the wool is at a place, 0..1: hump, throat, shoulders and the upper forelegs carry most of it. */
function wool(x: number, y: number, leg: number): number {
  if (leg) return leg % 2 ? 0.1 + smooth(0.78, 1.1, y) * 0.8 : 0.1 + smooth(0.9, 1.35, y) * 0.35; if (x > 1.76 && y > 2.0) return 0.12 * smooth(2.0, 1.8, x);
  return Math.max(0.16, smooth(1.72, 1.9, y) * smooth(0.55, 0.3, x), 0.75 * smooth(0.6, 0.95, x), 0.6 * smooth(0.25, 0.6, x) * smooth(1.2, 1.45, y));
}
/** Dromedary, 2.1 m to the hump. Pins of the legs: which leg, hip x and y, knee y. `fine` is for those one stands beside. */
export function camel(fine: number): THREE.BufferGeometry {
  const g = new Shape(), R = (...a: [far: number, near: number, best: number]) => a[fine];
  const coat = (x: number, y: number, c: number, leg = 0): RGB => { const w = wool(x, y, leg), m = vnoise(x * 3.1, y * 3.7, 7) + 0.6 * vnoise(x * 9, y * 8 + c, 8); let q = blend(HIDE, PALE, 0.75 * smooth(0.1, -0.9, c) * (leg ? 0 : 1) + 0.3 * smooth(0, 0.8, m) + (leg ? 0.2 * smooth(1.2, 0.5, y) : 0)); q = blend(q, DARK, (leg ? 0.16 * smooth(0.5, 0.1, y) : 0) + 0.42 * smooth(0.4, 1, w) + 0.22 * smooth(0, -0.9, m)); return q; };
  g.loft(TRUNK, R(18, 40, 64), R(8, 14, 20), (_s, c, x, y) => (x > 0.5 && x < 0.86 && c < -0.86 ? blend(HORN, SKIN, 0.4) : coat(x, y, x > 1 ? 0 : c)));
  // Skull, long nose, a split upper lip and one below that hangs a little.
  g.loft(HEAD, R(5, 14, 24), R(6, 12, 18), (_s, c, x, y) => { const q = blend(coat(x, y, 0), PALE, 0.3 * smooth(1.9, 2.2, x)); return blend(q, SKIN, 0.75 * smooth(2.3, 2.42, x) + 0.35 * smooth(0, -1, c) * smooth(2.0, 2.2, x)); });
  g.loft(HUMP, R(4, 10, 16), R(7, 16, 22), (_s, c, x, y) => blend(coat(x, y, c), DARK, 0.3 * smooth(1.95, 2.1, y)));
  if (fine) g.loft([[2.14, 2.02, 0.03, 0.035], [2.28, 1.965, 0.034, 0.04], [2.37, 1.93, 0.03, 0.035], [2.405, 1.925, 0.008, 0.01]], 7, 9, () => blend(blend(HIDE, PALE, 0.4), SKIN, 0.55));
  for (const q of [-1, 1]) {
    LEGS.forEach((L, i) => {
      const leg = 1 + i + (q > 0 ? 2 : 0), pin = (): Pin => [leg, L.x, L.h, KNEE], z = L.n.map((n) => q * lerp(L.z[1], L.z[0], smooth(0.4, 1.3, n[1])));
      g.loft(L.n, R(10, 24, 36), R(5, 9, 13), (_s, _c, x, y) => blend(coat(x, y, 0, leg), HORN, y < 0.045 ? 0.75 : i ? 0.35 * smooth(0.06, 0, Math.abs(y - 0.72)) * smooth(-0.84, -0.88, x) : 0.62 * smooth(0.09, 0.02, Math.abs(y - 0.62)) * smooth(0.69, 0.73, x)), { z, pin });
    });
    // Small round ears, heavy lids with lashes, slits for nostrils that close against the sand.
    g.loft([[1.85, 2.205, 0.02, 0.015], [1.832, 2.24, 0.031, 0.017], [1.815, 2.28, 0.01, 0.007]], R(2, 5, 7), R(4, 6, 8), (s) => blend(HIDE, DARK, 0.4 + 0.4 * s), { z: [q * 0.06, q * 0.09, q * 0.108] });
    g.loft([[2.005, 2.165, 0.02, 0.012], [2.03, 2.165, 0.026, 0.016], [2.055, 2.16, 0.018, 0.012]], R(2, 4, 6), R(3, 6, 9), () => hex(0x120c08), { z: [q * 0.076, q * 0.077, q * 0.07] });
    if (fine) { g.loft([[1.985, 2.18, 0.012, 0.014], [2.025, 2.194, 0.017, 0.022], [2.07, 2.178, 0.01, 0.013]], 6, 8, () => blend(DARK, HORN, 0.55), { z: [q * 0.074, q * 0.079, q * 0.068] }); g.loft([[2.36, 2.035, 0.006, 0.006], [2.385, 2.028, 0.011, 0.008], [2.405, 2.012, 0.005, 0.005]], 4, 6, () => HORN, { z: [q * 0.036, q * 0.035, q * 0.03] }); }
  }
  g.loft([[-0.98, 1.5, 0.035, 0.03], [-1.07, 1.3, 0.024, 0.022], [-1.09, 1.08, 0.02, 0.018], [-1.08, 0.94, 0.036, 0.03], [-1.06, 0.8, 0.006, 0.006]], R(4, 9, 14), R(4, 6, 8), (s) => blend(HIDE, HORN, smooth(0.55, 0.9, s)));
  const body = g.build(); if (!fine) return body;
  // Wool makes no smooth outline.
  const p = body.attributes.position, n = body.attributes.normal, w = body.attributes.aW, uv = body.attributes.uv; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = wool(x, y, w.getX(i)), d = k * (0.024 * vnoise(x * 7 + z * 3, y * 7, 21) + 0.02 * vnoise(x * 17, y * 15 + z * 9, 22)); p.setXYZ(i, x + n.getX(i) * d, y + n.getY(i) * d, z + n.getZ(i) * d); uv.setXY(i, k, 0); }
  body.computeVertexNormals();
  const e = new Extra(), r = (i: number, s: number) => hash2(i, s, 77), line = spline(TRUNK.map((q) => [...q])), N = fine > 1 ? 1 : 0.55, put = (at: P3, d: P3, wide: number, i: number, pin: Pin = [0, 0, 0, 0]) => { const c = blend(blend(HIDE, DARK, 0.35 + 0.4 * r(i, 1)), PALE, 0.25 * r(i, 2)), a = r(i, 3) * 1.2 - 0.6; e.lock(at, [Math.cos(a) * wide, 0, Math.sin(a) * wide], d, c, blend(c, PALE, 0.35), pin); };
  // The beard below the throat; the mop on the hump; fringes behind the elbows.
  for (let i = 0; i < 150 * N; i++) { const x = 1.0 + 0.62 * r(i, 4), q = line(x), side = (r(i, 5) - 0.5) * 1.5, y = q[1] - q[2] * Math.cos(side) * 0.93; put([x, y, q[3] * Math.sin(side)], [-0.02 + 0.05 * (r(i, 6) - 0.5), -(0.02 + 0.15 * r(i, 7) ** 2.2), 0.015 * side], 0.009 + 0.012 * r(i, 8), i); }
  for (let i = 0; i < 60 * N; i++) { const y = lerp(1.74, 1.95, r(i, 14) ** 1.4), q = spline(HUMP.map((v) => [v[1], v[0], v[2], v[3]]))(y), a = r(i, 15) * 6.2832, x = q[1] + Math.cos(a) * q[2] * 0.97, z = Math.sin(a) * q[3] * 0.97; put([x, y, z], [Math.cos(a) * 0.05, -(0.05 + 0.07 * r(i, 17)), Math.sin(a) * 0.035], 0.012 + 0.012 * r(i, 18), i + 200); }
  for (const q of [-1, 1]) for (let i = 0; i < 26 * N; i++) { const y = 0.98 + 0.3 * r(i, 24 + q), a = (r(i, 25 + q) - 0.3) * 1.6, k = smooth(0.9, 1.25, y), x = 0.66 - Math.cos(a) * lerp(0.075, 0.135, k), z = q * 0.147 + q * Math.sin(a) * 0.07; put([x, y, z], [-0.03, -(0.05 + 0.06 * r(i, 27)), q * 0.008], 0.011, i + 300, [q > 0 ? 3 : 1, LEGS[0].x, LEGS[0].h, KNEE]); }
  const hair = e.build(), h = hair.attributes.uv; for (let i = 0; i < h.count; i++) h.setXY(i, 1, 0); return join([body, hair]);
}
/** Blanket, pack saddle and what is tied to it. */
export function load(fine: number): THREE.BufferGeometry {
  const g = new Shape(), e = new Extra(fine > 1 ? 5 : 3), R = (...a: [far: number, near: number, best: number]) => a[fine], line = spline(TRUNK.map((q) => [...q])), hump = spline(HUMP.map((v) => [v[1], v[0], v[2], v[3]])), JUTE = hex(0xa58d62), ROPE = hex(0xb79a68), WOOD = hex(0x6d4e30);
  const red = hex(0x7e2c22), ochre = hex(0xb58a42), blue = hex(0x2c4453), cream = hex(0xcdbb95);
  /** Half width of beast and hump at a height, so that cloth lies on both. */
  const over = (x: number, a: number): P3 => { const q = line(x), c = Math.cos(a), s = Math.sin(a), z = q[3] * s; let y = q[1] + q[2] * c, w = 0; for (let k = 1.62; k < 2.1; k += 0.03) { const h = hump(k), u = (x - h[1]) / h[2]; if (u * u < 1 && h[3] * Math.sqrt(1 - u * u) >= Math.abs(z)) w = k; } y = Math.max(y, w); return [x, y, z]; };
  // It hangs in folds that deepen towards the hem, and the hem is not straight.
  const cloth = (x: number, v: number): P3 => { const a = (v - 0.5) * 2, k = Math.abs(a), p = over(x, a * 1.75), f = smooth(0.35, 1, k), wave = Math.sin(x * 23 + 2.2 * Math.sin(x * 7 + a) + a * 2) * 0.022 + 0.018 * vnoise(x * 6, a * 3, 31); return [x + 0.01 * Math.sin(a * 9), p[1] + 0.018 - 0.03 * f * vnoise(x * 4, a, 32), p[2] + Math.sign(a) * (0.022 + f * (0.018 + wave))]; };
  e.grid(R(8, 30, 48), R(8, 24, 36), (u, v) => cloth(lerp(0.5, -0.66, u), v), (u, v) => { const k = Math.abs(v - 0.5) * 2, b = Math.floor(u * 17), w = Math.floor(k * 46); let c = b % 6 === 1 ? ochre : b % 6 === 3 ? blue : b % 6 === 4 ? cream : red; if (k > 0.9) c = blend(c, blue, 0.7); if (b % 6 === 4 && (w + Math.floor(u * 90)) % 3 === 0) c = red; return blend(c, DARK, 0.15 + 0.2 * clamp(vnoise(u * 9, v * 11, 33) + 0.3, 0, 1)); });
  for (const q of [-1, 1]) {
    // Sacks: filled unevenly, drawn in where the cord goes round.
    const sag = q > 0 ? 0 : 0.03, X = [-0.68, -0.62, -0.42, -0.14, 0.12, 0.3, 0.36], sack = X.map((x, i): Node => [x, 1.4 - sag - 0.03 * Math.sin(i * 1.7 + q), [0.05, 0.17, 0.235, 0.25, 0.235, 0.16, 0.05][i], [0.04, 0.1, 0.145, 0.16, 0.15, 0.1, 0.04][i]]), out = (x: number) => q * (0.385 + 0.02 * smooth(0.6, 0, Math.abs(x + 0.15)));
    g.loft(sack, R(6, 18, 36), R(6, 12, 22), (s, c, x, y) => blend(blend(JUTE, cream, 0.3 + 0.4 * vnoise(x * 7, y * 9 + q, 34)), DARK, 0.18 + 0.3 * smooth(0.2, -1, c) + 0.3 * smooth(0.06, 0, Math.min(Math.abs(s - 0.32), Math.abs(s - 0.68)))), { z: X.map(out), box: () => 0.82 });
    // A rolled rug and a blue bundle ride above.
    g.loft([[-0.62, 1.71, 0.02, 0.02], [-0.6, 1.71, 0.085, 0.08], [-0.2, 1.7, 0.095, 0.085], [0.16, 1.71, 0.088, 0.08], [0.2, 1.71, 0.02, 0.02]], R(4, 10, 20), R(5, 8, 14), (s, _c, x, y) => (q > 0 ? blend(hex(0x36566a), DARK, 0.3 * clamp(vnoise(x * 11, y * 13, 35) + 0.4, 0, 1)) : blend(Math.floor(s * 22) % 4 ? hex(0x8b6236) : red, DARK, 0.2)), { z: [0, 1, 2, 3, 4].map(() => q * 0.245) });
    if (fine) {
      const ring = (x: number, k: number, ph: number): P3[] => Array.from({ length: 21 }, (_, i) => { const a = (i / 20) * 6.2832 + ph, s = Math.sin(a), c = Math.cos(a), n = spline(sack.map((v) => [...v]))(x); return [x + 0.02 * Math.sin(a * 2 + x * 9), n[1] + Math.sign(c) * Math.abs(c) ** 0.82 * (n[2] * k + 0.004), out(x) + Math.sign(s) * Math.abs(s) ** 0.82 * (n[3] * k + 0.004)] as P3; }); for (const x of [-0.36, 0.05]) { const p = ring(x, 0.99, q); p[20] = [...p[0]]; e.cord(p, 0.011, ROPE); }
      // From the saddle down round the sack, crossed over its face.
      for (const [a, b] of [[-0.42, 0.1], [0.12, -0.42]]) e.cord(Array.from({ length: 13 }, (_, i) => { const t = i / 12, x = lerp(a, b, t), n = spline(sack.map((v) => [...v]))(x), c = lerp(0.98, -0.94, t), s = Math.sqrt(1 - c * c); return [x, n[1] + Math.abs(c) ** 0.82 * Math.sign(c) * n[2] * 1.01, out(x) + q * s ** 0.82 * (n[3] + 0.012)] as P3; }), 0.009, ROPE);
      // Two pairs of sticks, tied where they cross.
      for (const x of [-0.5, 0.34]) { e.cord([[x, 1.62, q * 0.3], [x, 1.8, q * 0.14], [x + 0.01, 2.04, -q * 0.07]], 0.02, WOOD); }
      e.cord([[-0.52, 1.8, q * 0.15], [-0.08, 1.805, q * 0.2], [0.36, 1.8, q * 0.15]], 0.017, WOOD); for (const x of [-0.45, 0.02]) { const p = Array.from({ length: 13 }, (_, i): P3 => { const a = (i / 12) * 6.2832; return [x, 1.71 + Math.cos(a) * 0.098, q * 0.245 + Math.sin(a) * 0.092]; }); p[12] = [...p[0]]; e.cord(p, 0.008, ROPE); }
      // Halter and the rope to the one ahead.
      e.cord([[2.24, 2.12, 0], [2.24, 2.07, q * 0.056], [2.22, 1.99, q * 0.05], [2.2, 1.965, 0]], 0.008, red); e.cord([[2.24, 2.07, q * 0.057], [2.08, 2.09, q * 0.086], [1.9, 2.1, q * 0.09], [1.84, 2.2, q * 0.05], [1.83, 2.225, 0]], 0.008, red);
    }
  }
  if (fine) {
    // Girth below the chest, tassels along the hem.
    const p = Array.from({ length: 21 }, (_, i): P3 => { const a = (i / 20) * 6.2832, n = line(0.36); return [0.36, n[1] + Math.cos(a) * (n[2] + 0.012) + (Math.cos(a) > 0 ? 0.03 : 0), Math.sin(a) * (n[3] + 0.012)]; }); p[20] = [...p[0]]; e.cord(p, 0.011, DARK);
    for (const v of [0.002, 0.998]) for (let i = 0; i < 34; i++) { const x = lerp(0.48, -0.64, i / 33), q = cloth(x, v); e.lock(q, [0.009, 0, 0], [0.006 * Math.sin(i * 3), -0.07 - 0.02 * hash2(i, 5, 78), Math.sign(v - 0.5) * 0.004], i % 3 ? red : ochre, i % 3 ? red : ochre, [0, 0, 0, 0]); }
  }
  return join([g.build(), e.build()]);
}
