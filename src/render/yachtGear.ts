import * as THREE from 'three';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { YACHT as Y, type ChinedShape } from '../sim/motorHulls.ts';
import { quality } from './assets.ts';
import { V } from './boatParts.ts';
import { Hardware, rope } from './hardware.ts';
import { COURTESY, DECKING, GEL, GELS, INK, INOX, INOXS, MATT, OWN, edgeAt, railAt } from './yachtHull.ts';
import { LEATHER, PAD, PIPING, SMOKED } from './yachtHouse.ts';
import { Kit, M, WOODEN, fin, plate, rounded, slab, type Fin } from './motorKit.ts';

const F = Y.fly.y, WALNUT = fin(0x6b4427, 0.28, 0, WOODEN), GLASSY = fin(0xcfdde0, 0.05, 0.2);

/** Furniture on flybridge and aft deck. */
export function furniture(k: Kit) {
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, f: Fin, r = 0.05) => k.soft(x1 - x0, y1 - y0, z1 - z0, r, f, M((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
  // Two bucket seats at the helm on steel columns, with a footrest.
  for (const z of [Y.seats[0].z, 1.33]) { const x = Y.seats[0].x, y = Y.seats[0].y; k.cyl(0.13, 0.11, 0.02, INOX, M(x, F + 0.01, z)); k.cyl(0.055, 0.055, 0.5, INOX, M(x, F + 0.26, z)); box(x - 0.24, x + 0.27, y - 0.17, y, z - 0.26, z + 0.26, LEATHER, 0.06); k.soft(0.13, 0.72, 0.5, 0.055, LEATHER, M(x - 0.27, y + 0.3, z, 0, 0, 0.13)); k.soft(0.1, 0.18, 0.3, 0.045, SMOKED, M(x - 0.31, y + 0.62, z, 0, 0, 0.13)); for (const g of [-1, 1]) { k.soft(0.3, 0.055, 0.06, 0.025, SMOKED, M(x + 0.03, y + 0.2, z + g * 0.27)); k.rod(V(x - 0.2, y + 0.02, z + g * 0.265), V(x - 0.14, y + 0.19, z + g * 0.27), 0.013, INOX); } k.pipe([V(x + 0.05, F + 0.26, z - 0.02), V(x + 0.36, F + 0.24, z - 0.18), V(x + 0.38, F + 0.24, z + 0.18), V(x + 0.05, F + 0.26, z + 0.02)], 0.013, INOX); }
  // Lounge beside the helm: a day bed with its back aft.
  { const x0 = -0.08, x1 = 1.55, z0 = -1.92, z1 = -0.36, y = Y.seats[1].y; box(x0 - 0.12, x1, F, y - 0.12, z0, z1, GEL, 0.04); for (const [a, b] of [[z0 + 0.02, -1.15], [-1.13, z1 - 0.02]]) { box(x0 + 0.06, x1 - 0.02, y - 0.13, y, a, b, LEATHER); k.soft(0.13, 0.5, b - a, 0.055, LEATHER, M(x0 - 0.02, y + 0.2, (a + b) / 2, 0, 0, 0.2)); } box(x1 - 0.18, x1 + 0.3, F, y + 0.12, z0 + 0.1, z1, GEL, 0.06); k.box(0.012, 0.03, 0.4, COURTESY, M(x0 - 0.13, F + 0.1, -1.1)); }
  // Dinette: a horseshoe along the port coaming with a table on steel legs.
  { const { x0, x1, z0, z1, y } = Y.dinette, seat = (a: number, b: number, c: number, d: number) => { box(a, b, F, y - 0.14, c, d, GEL, 0.03); box(a + 0.01, b - 0.01, y - 0.13, y, c + 0.01, d - 0.01, LEATHER); }; seat(x0, x1, z0, z0 + 0.6); seat(x0, x0 + 0.6, z0 + 0.6, z1); for (let i = 0; i < 3; i++) { const a = lerp(x0, x1, i / 3), b = lerp(x0, x1, (i + 1) / 3); k.soft(b - a - 0.02, 0.4, 0.13, 0.055, LEATHER, M((a + b) / 2, y + 0.18, z0 + 0.03, 0.14)); } k.soft(0.13, 0.4, z1 - z0 - 0.15, 0.055, LEATHER, M(x0 + 0.03, y + 0.18, (z0 + z1) / 2 + 0.06, 0, 0, 0.14));
    for (const [x, c] of [[-1.35, PIPING], [-2.9, SMOKED]] as const) k.soft(0.4, 0.34, 0.13, 0.06, c, M(x, y + 0.19, z0 + 0.17, 0.35, 0.2)); k.put(plate(rounded(-3.02, -1.28, -1.28, -0.62, 0.18), F + 0.68, F + 0.72, 0.012), WALNUT); k.put(plate(rounded(-3.03, -1.27, -1.29, -0.61, 0.185), F + 0.665, F + 0.69, 0.008), INOX); for (const x of [-2.6, -1.7]) { k.cyl(0.05, 0.05, 0.67, INOX, M(x, F + 0.335, -0.95)); k.cyl(0.16, 0.13, 0.02, INOX, M(x, F + 0.01, -0.95)); } service(k, -2.15, F + 0.72, -0.95); }
  // Wet bar: sink, grill, fridge, a row of bottles.
  { const b = Y.bar; box(b.x0, b.x1, F, b.y - 0.05, b.z0, b.z1, GEL, 0.05); k.put(plate(rounded(b.x0 - 0.02, b.x1 + 0.02, b.z0 - 0.03, b.z1 + 0.01, 0.06), b.y - 0.05, b.y, 0.012), fin(0x2b2d30, 0.16)); k.box(0.4, 0.012, 0.36, INOXS, M(-2.55, b.y + 0.004, 1.76)); for (let i = 0; i < 9; i++) k.box(0.012, 0.012, 0.34, INOX, M(-2.72 + i * 0.043, b.y + 0.014, 1.76)); k.cyl(0.15, 0.15, 0.01, INOX, M(-3.2, b.y + 0.001, 1.8)); k.cyl(0.13, 0.13, 0.004, MATT, M(-3.2, b.y + 0.006, 1.8)); k.pipe([V(-3.4, b.y, 1.95), V(-3.4, b.y + 0.2, 1.95), V(-3.32, b.y + 0.24, 1.88), V(-3.24, b.y + 0.18, 1.82)], 0.011, INOX);
    k.box(0.5, 0.62, 0.012, INOXS, M(-2.5, F + 0.42, b.z0 - 0.004)); k.rod(V(-2.7, F + 0.2, b.z0 - 0.03), V(-2.7, F + 0.62, b.z0 - 0.03), 0.009, INOX); k.box(0.55, 0.62, 0.008, SEAMLINE, M(-3.18, F + 0.42, b.z0 - 0.001)); k.box(1.2, 0.02, 0.012, COURTESY, M(-2.9, b.y - 0.09, b.z0 - 0.006)); [0x2c4a2a, 0x7a3b16, 0xd9d2a4].forEach((c, i) => { k.cyl(0.036, 0.036, 0.2, fin(c, 0.08), M(-2.98 + i * 0.09, b.y + 0.1, 2.02), 10); k.cyl(0.036, 0.013, 0.08, fin(c, 0.08), M(-2.98 + i * 0.09, b.y + 0.24, 2.02), 10); }); }
  // Sun pad aft, headrests forward, towels rolled up.
  { const p = Y.pad; box(p.x0, p.x1, F, p.y - 0.14, p.z0, p.z1, GEL, 0.06); const n = 3, w = (p.z1 - p.z0) / n; for (let i = 0; i < n; i++) { const z = p.z0 + (i + 0.5) * w; k.soft(p.x1 - p.x0 - 0.62, 0.14, w - 0.03, 0.055, PAD, M((p.x0 + p.x1) / 2 - 0.29, p.y - 0.07, z)); k.soft(0.66, 0.13, w - 0.03, 0.055, PAD, M(p.x1 - 0.3, p.y + 0.06, z, 0, 0, 0.42)); k.soft(0.17, 0.1, 0.46, 0.05, SMOKED, M(p.x1 - 0.2, p.y + 0.2, z, 0, 0, 0.42)); } for (const q of [0, 1]) k.put(new THREE.CapsuleGeometry(0.07, 0.36, 4, 12).rotateX(Math.PI / 2), q ? OWN : fin(0xf3f1ea, 0.95), M(p.x0 + 0.2 + q * 0.16, p.y + 0.07, -0.42 - q * 0.02, 0, 0.06 * q)); }
  // Aft deck: sofa across the stern, table for six, two chairs.
  { const s = Y.sofa, t = Y.table, a = Y.aft.y; box(s.x0, s.x1, a, s.y - 0.13, s.z0, s.z1, GEL, 0.04); for (let i = 0; i < 3; i++) { const w = (s.z1 - s.z0) / 3, z = s.z0 + (i + 0.5) * w; k.soft(s.x1 - s.x0 - 0.1, 0.14, w - 0.02, 0.055, LEATHER, M((s.x0 + s.x1) / 2 + 0.06, s.y - 0.07, z)); k.soft(0.15, 0.46, w - 0.02, 0.06, LEATHER, M(s.x0 + 0.1, s.y + 0.2, z, 0, 0, 0.17)); } k.soft(0.13, 0.36, 0.4, 0.06, PIPING, M(s.x0 + 0.26, s.y + 0.19, s.z0 + 0.3, 0, 0.2, 0.4)); k.soft(0.13, 0.36, 0.4, 0.06, SMOKED, M(s.x0 + 0.26, s.y + 0.19, s.z1 - 0.3, 0, -0.2, 0.4));
    k.put(plate(rounded(t.x - t.a, t.x + t.a, t.z - t.b, t.z + t.b, 0.16), t.y - 0.05, t.y, 0.014), WALNUT); k.cyl(0.07, 0.07, t.y - a - 0.05, INOX, M(t.x, (t.y + a) / 2 - 0.02, t.z)); k.cyl(0.3, 0.27, 0.025, INOX, M(t.x, a + 0.012, t.z)); service(k, t.x, t.y, t.z, true);
    for (const z of [-0.12, 0.72]) { const x = t.x + 0.78; k.soft(0.48, 0.07, 0.5, 0.03, SMOKED, M(x, a + 0.45, z)); k.soft(0.06, 0.4, 0.5, 0.03, SMOKED, M(x + 0.26, a + 0.68, z, 0, 0, -0.16)); for (const g of [-1, 1]) k.pipe([V(x + 0.22, a + 0.01, z + g * 0.24), V(x - 0.2, a + 0.02, z + g * 0.25), V(x - 0.22, a + 0.62, z + g * 0.26), V(x + 0.26, a + 0.64, z + g * 0.26)], 0.012, INOX); }
    // Cupboard with the shore gear to starboard under the overhang.
    box(-7.0, -6.45, a, a + 0.95, 1.35, 2.0, GEL, 0.04); k.put(plate(rounded(-7.02, -6.43, 1.33, 2.02, 0.05), a + 0.95, a + 0.98, 0.01), fin(0x2b2d30, 0.16)); }
  stairs(k);
}
const SEAMLINE = fin(0xbfc2c0, 0.35);
/** Glasses, a bowl of fruit, a bottle in its cooler. */
function service(k: Kit, x: number, y: number, z: number, across = false) {
  const at = (a: number, b: number): [number, number] => (across ? [x + b, z + a] : [x + a, z + b]); for (const [a, b] of [[-0.55, 0.16], [-0.3, -0.18], [0.28, 0.17], [0.6, -0.14]]) { const [p, q] = at(a, b); k.cyl(0.03, 0.026, 0.002, GLASSY, M(p, y + 0.002, q), 10); k.cyl(0.004, 0.004, 0.07, GLASSY, M(p, y + 0.036, q), 5); k.cyl(0.02, 0.034, 0.08, GLASSY, M(p, y + 0.11, q), 10); }
  const [p, q] = at(0.02, 0.02); k.put(new THREE.SphereGeometry(0.14, 16, 6, 0, Math.PI * 2, Math.PI * 0.62, Math.PI * 0.38), GELS, M(p, y + 0.14, q)); [0xd9821f, 0xb5281e, 0xd9b52a, 0xd9821f, 0x6f8f2a].forEach((c, i) => k.ball(0.042, fin(c, 0.45), M(p + 0.06 * Math.cos(i * 1.3), y + 0.085 + 0.02 * (i % 2), q + 0.06 * Math.sin(i * 1.3)))); const [r, s] = at(-0.05, -0.2); k.cyl(0.07, 0.085, 0.17, INOX, M(r, y + 0.085, s)); k.cyl(0.036, 0.013, 0.2, fin(0x26402a, 0.1), M(r + 0.02, y + 0.2, s, 0.1, 0, 0.15), 10);
}
/** Open stairs from the aft deck to the flybridge: teak treads on a steel spine, a rail on the inside and round the well. */
function stairs(k: Kit) {
  const s = Y.stairs, a = Y.aft.y, n = s.n, rise = (F - a) / n, run = (s.x1 - s.x0) / n, zm = (s.z0 + s.z1) / 2; for (let i = 0; i < n - 1; i++) { const x = s.x0 + (i + 0.5) * run, y = a + (i + 1) * rise; k.put(plate(rounded(x - run * 0.56, x + run * 0.5, s.z0 + 0.03, s.z1 - 0.03, 0.04, 2), y - 0.045, y - 0.006, 0.01), GEL); k.box(run * 0.98, 0.012, s.z1 - s.z0 - 0.12, DECKING, M(x - 0.01, y - 0.004, zm)); k.box(0.01, 0.018, 0.3, COURTESY, M(x - run * 0.55, y - 0.03, zm)); }
  for (const z of [zm - 0.16, zm + 0.16]) k.rod(V(s.x0 + 0.05, a, z), V(s.x1, F - 0.16, z), 0.035, INOXS); const r: THREE.Vector3[] = []; for (let i = 0; i <= 6; i++) { const u = i / 6; r.push(V(lerp(s.x0 + 0.1, s.x1 - 0.4, u), lerp(a + rise, F - rise * 1.2, u) + 0.88, s.z1)); } k.pipe([V(s.x0 + 0.1, a, s.z1), ...r], 0.018, INOX); for (const u of [0.35, 0.7]) k.rod(V(lerp(s.x0 + 0.1, s.x1 - 0.4, u), lerp(a, F, u), s.z1), V(lerp(s.x0 + 0.1, s.x1 - 0.4, u), lerp(a + rise, F - rise * 1.2, u) + 0.88, s.z1), 0.012, INOX);
}

/** Rails, cleats, anchor gear, flagstaff. */
export function rails(k: Kit, h: ChinedShape) {
  const hi = quality.high, z = (x: number) => Math.max(0.02, edgeAt(h, x) + 0.085), top = (x: number) => railAt(h, x) + lerp(0.36, 0.72, smooth(-6, 4, x)) + 0.05 * smooth(8, 11.6, x), end = 11.55;
  // Bow rail: one bent pipe from side deck to side deck round the pulpit, a thinner one half way up, stanchions leaning out a little.
  const run = (f: (x: number) => number, x0: number, nose: number) => { const p: THREE.Vector3[] = [], n = hi ? 26 : 16; for (let i = 0; i <= n; i++) { const x = lerp(x0, end, (i / n) ** 0.85); p.push(V(x, f(x), -z(x))); } p.push(V(nose, f(end), -0.2), V(nose + 0.05, f(end), 0)); const q = p.slice(0, -1).reverse().map((v) => V(v.x, v.y, -v.z)); return [...p, ...q]; };
  const line = (p: THREE.Vector3[], r: number, seg: number) => k.put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p, false, 'centripetal'), hi ? 150 : 74, r, seg), INOX); { const p = run(top, -5.9, end + 0.22); p.unshift(V(-6.15, railAt(h, -6.15) + 0.03, -z(-6.15))); p.push(V(-6.15, railAt(h, -6.15) + 0.03, z(-6.15))); line(p, 0.019, hi ? 8 : 5); } line(run((x) => lerp(railAt(h, x), top(x), 0.52), 0.4, end + 0.16), 0.009, 4);
  k.both((g) => { for (let x = -5.0, i = 0; x < 11.6; x += 1.16, i++) { k.rod(V(x, railAt(h, x) + 0.02, g * z(x)), V(x + 0.05, top(x + 0.05), g * z(x + 0.05)), 0.0135, INOX, 0.012, hi ? 8 : 5); k.cyl(0.032, 0.026, 0.02, INOX, M(x, railAt(h, x) + 0.045, g * z(x)), 10); }
    // Rail of the flybridge, and the one that closes it aft.
    const c = (x: number) => 4.74 - 0.34 * smooth(-4.6, -8.9, x), y = (x: number) => Y.fly.rail + 0.02 - 0.0 * x, w = 2.24; k.pipe([V(-1.75, c(-1.75) + 0.02, g * w), V(-1.95, y(0) - 0.03, g * w), V(-2.3, y(0), g * w), V(-3.4, y(0), g * w), V(-4.35, y(0) - 0.02, g * w), V(-4.55, c(-4.5) + 0.02, g * w)], 0.017, INOX); for (const x of [-2.6, -3.4, -4.0]) k.rod(V(x, c(x), g * w), V(x, y(x), g * w), 0.011, INOX); k.pipe([V(-6.3, c(-6.3) + 0.02, g * w), V(-6.5, y(0) - 0.03, g * w), V(-7.2, y(0), g * w), V(-8.5, y(0), g * w), V(-8.72, y(0), g * (w - 0.12)), V(-8.74, y(0), g > 0 ? 0.6 : -1.42)], 0.017, INOX); for (const x of [-7.0, -7.75, -8.5]) k.rod(V(x, c(x), g * w), V(x, y(x), g * w), 0.011, INOX); });
  for (const [z0, z1] of [[-1.42, 0.62]] as const) { k.rod(V(-8.74, 5.04, z0), V(-8.74, 5.04, z1), 0.017, INOX); k.rod(V(-8.74, 4.55, z0), V(-8.74, 4.55, 2.2), 0.009, INOX, 0.009, 5); for (const q of [z0, -0.7, 0.05, 0.8, 1.5, 2.12]) k.rod(V(-8.74, F, q), V(-8.74, 5.04, q), 0.013, INOX); }
  { const zi = Y.stairs.z1 + 0.07; k.pipe([V(-8.74, 5.04, zi), V(-8.0, 5.04, zi), V(-6.5, 5.04, zi), V(-6.42, 5.0, zi), V(-6.42, F, zi)], 0.017, INOX); for (const x of [-8.0, -7.2]) k.rod(V(x, F, zi), V(x, 5.04, zi), 0.012, INOX); k.rod(V(-8.74, 4.55, zi), V(-6.42, 4.55, zi), 0.009, INOX, 0.009, 5); }
  bow(k, h);
  // Ensign staff on the port quarter of the platform bulwark.
  k.rod(V(...STAFF.foot), V(...STAFF.head), 0.02, WALNUT, 0.013); k.ball(0.026, INOX, M(...STAFF.head));
}
export const STAFF = { foot: [-9.75, 2.1, 0] as [number, number, number], head: [-10.3, 3.62, 0] as [number, number, number] };

function bow(k: Kit, h: ChinedShape) {
  const hw = new Hardware((x) => Y.deck(x)), d = Y.deck, w = Y.windlass, white = rope(0xe9e4d4, 1);
  // Anchor in its roller at the stem, chain back to the windlass, locker hatches either side.
  k.put(slab([[10.9, d(10.9) + 0.03], [12.32, d(12) + 0.1], [12.5, d(12) + 0.02], [12.46, d(12) + 0.13], [12.3, d(12) + 0.17], [10.9, d(10.9) + 0.07]], 0.1, 0.012), INOX); for (const g of [-1, 1]) k.put(slab([[11.9, d(12) + 0.06], [12.5, d(12) - 0.02], [12.52, d(12) + 0.16], [12.36, d(12) + 0.25], [12.0, d(12) + 0.17]], 0.009, 0.004), INOX, M(0, 0, g * 0.1)); k.cyl(0.06, 0.06, 0.18, MATT, M(12.42, d(12) + 0.11, 0, Math.PI / 2));
  k.put(slab([[11.75, d(12) + 0.2], [12.4, d(12) + 0.2], [12.78, d(12) - 0.24], [12.72, d(12) - 0.3], [12.34, d(12) + 0.14], [11.75, d(12) + 0.15]], 0.028, 0.01), INOX); k.put(new THREE.ConeGeometry(0.17, 0.5, 4, 1).rotateY(Math.PI / 4).scale(0.62, 1, 1.15), INOX, M(12.6, d(12) - 0.42, 0, 0, 0, 2.62)); k.rod(V(12.7, d(12) - 0.3, -0.27), V(12.7, d(12) - 0.3, 0.27), 0.014, INOX);
  const chain: THREE.Vector3[] = []; for (let i = 0; i <= 26; i++) chain.push(V(lerp(w + 0.12, 11.8, i / 26), lerp(d(w) + 0.14, d(12) + 0.19, i / 26) - 0.03 * Math.sin((i / 26) * Math.PI), 0.0)); chain.forEach((p, i) => k.put(new THREE.TorusGeometry(0.024, 0.0075, 4, 7).scale(1.45, 1, 1), INOXS, M(p.x, p.y, p.z, i % 2 ? Math.PI / 2 : 0, 0, 0.05)));
  k.cyl(0.15, 0.13, 0.05, INOX, M(w, d(w) + 0.05, 0)); hw.winch(V(w, d(w) + 0.07, 0), 0.085); k.box(0.22, 0.06, 0.18, INOX, M(w - 0.02, d(w) + 0.05, 0.16)); k.both((g) => { k.put(plate(rounded(w - 0.05, w + 0.75, g > 0 ? 0.2 : -0.62, g > 0 ? 0.62 : -0.2, 0.08), d(w) + 0.0, d(w) + 0.045, 0.01), GELS); k.box(0.1, 0.012, 0.04, INOX, M(w + 0.66, d(w) + 0.05, g * 0.42)); hw.cleat(V(10.55, d(10.55) + 0.03, g * (edgeAt(h, 10.55) - 0.12)), 0.34, g * 0.35); });
  // Cleats in the bulwark amidships and aft, with fairleads; lines made up on the aft pair.
  k.both((g) => { for (const x of [1.6, -5.2]) hw.cleat(V(x, d(x) + 0.04, g * (edgeAt(h, x) - 0.1)), 0.32); hw.cleat(V(-9.35, railAt(h, -9.35) + 0.045, g * (edgeAt(h, -9.35) + 0.08)), 0.36, 0.1 * g); hw.coil(V(-6.75, Y.aft.y + 0.01, g * 2.35), 0.2, 0.013, white, 6); k.put(new THREE.TorusGeometry(0.11, 0.022, 6, 16).scale(1.5, 1, 1), INOX, M(-9.35, railAt(h, -9.35) - 0.16, g * (h.side(0.117, 1.7) - 0.02))); });
  // Life ring on the rail, boathook along the coachroof.
  k.put(new THREE.TorusGeometry(0.27, 0.06, 10, 26), fin(0xf1efe8, 0.5), M(-8.79, 4.6, 1.3, 0, Math.PI / 2)); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.785; k.box(0.13, 0.12, 0.14, OWN, M(-8.79, 4.6 + Math.sin(a) * 0.27, 1.3 + Math.cos(a) * 0.27, a)); } k.rod(V(4.9, 3.1, 1.7), V(7.3, 3.12, 1.7), 0.014, INOXS); k.take(hw); void clamp; void INK;
}

/** Wheel about its own axis, and a pair of throttle levers. */
export function wheel(): THREE.BufferGeometry { const k = new Kit(), r = Y.wheel.r; k.put(new THREE.TorusGeometry(r, 0.0155, quality.high ? 10 : 6, quality.high ? 40 : 24), SMOKED, M(0, 0, 0, 0, Math.PI / 2)); for (const a of [Math.PI / 2, Math.PI * 1.17, Math.PI * 1.83]) k.put(slab([[0, 0.02], [0.012, 0.02], [0.012, r], [0, r]], 0.017, 0.004), INOX, M(0, 0, 0, a - Math.PI / 2)); k.cyl(0.045, 0.05, 0.06, MATT, M(0.02, 0, 0, 0, 0, Math.PI / 2)); k.cyl(0.03, 0.03, 0.008, OWN, M(-0.012, 0, 0, 0, 0, Math.PI / 2)); return k.build(); }
export function lever(): THREE.BufferGeometry { const k = new Kit(); k.rod(V(0, 0, 0), V(0, 0.1, 0), 0.009, INOX); k.put(new THREE.CapsuleGeometry(0.015, 0.035, 4, 10).rotateX(Math.PI / 2), MATT, M(0, 0.112, 0)); return k.build(); }
