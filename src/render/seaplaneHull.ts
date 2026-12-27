import * as THREE from 'three';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { FLOAT as F, PLANE as P } from '../sim/seaplaneShape.ts';
import { quality } from './assets.ts';
import { V } from './boatParts.ts';
import { GRIP, Kit, LAMP, LIVERY, M, SHEET, ACCENT, fin, patch, skin, slab, type Fin, type P3 } from './motorKit.ts';

/** Outside of the seaplane: body, cowling and engine, wing, tail, floats and what holds them together. */
export const SKIN = fin(0xf3f2ec, 0.24, 0, LIVERY), SHEETS = fin(0xf3f2ec, 0.26, 0, SHEET), OWNS = fin(0xffffff, 0.2, 0, ACCENT), INKS = fin(0x101214, 0.4), RUBBER = fin(0x0f1012, 0.8), ALLOY = fin(0xa9afb3, 0.38, 0.85), STEELS = fin(0xc3c8cb, 0.22, 0.95), FLOATS = fin(0xc4c9cc, 0.34, 0.35, SHEET), WALKWAY = fin(0x2a2d30, 0.9, 0, GRIP), SOOT = fin(0x3b2f28, 0.6, 0.6), DARK = fin(0x17191b, 0.7), WIRE = fin(0x8d9296, 0.4, 0.8);
const hi = () => quality.high, sgn = Math.sign;

// ------------------------------------------------------------ body
/** Cross-section: bottom, top, half width, squareness. */
interface Sect { b: number; t: number; w: number; p: number }
const STA: [number, number, number, number, number][] = [ // x, bottom, top, half width, squareness
  [-5.44, 2.2, 2.62, 0.05, 2.2], [-5.0, 2.08, 2.67, 0.13, 2.3], [-4.0, 1.83, 2.73, 0.3, 2.7], [-3.0, 1.52, 2.8, 0.47, 3.2], [-2.2, 1.29, 2.87, 0.6, 4], [-1.3, 1.17, 2.92, 0.665, 4.8], [0, 1.15, 2.92, 0.68, 5], [0.62, 1.155, 2.92, 0.68, 5], [0.94, 1.17, 2.885, 0.675, 4.9], [1.42, 1.25, 2.44, 0.64, 3.8], [1.58, 1.3, 2.52, 0.6, 2.5],
];
export function sect(x: number): Sect {
  let i = 1; while (i < STA.length - 1 && x > STA[i][0]) i++; const a = STA[i - 1], b = STA[i], q = clamp((x - a[0]) / (b[0] - a[0]), 0, 1), c = STA[Math.max(0, i - 2)], d = STA[Math.min(STA.length - 1, i + 1)];
  // Smooth along the tail, straight along the windscreen.
  const at = (k: number) => { if (x > 0.5) return lerp(a[k], b[k], q); const h = b[0] - a[0], m0 = ((b[k] - c[k]) / Math.max(1e-6, b[0] - c[0])) * h, m1 = ((d[k] - a[k]) / Math.max(1e-6, d[0] - a[0])) * h, q2 = q * q, q3 = q2 * q; return a[k] * (2 * q3 - 3 * q2 + 1) + m0 * (q3 - 2 * q2 + q) + b[k] * (3 * q2 - 2 * q3) + m1 * (q3 - q2); };
  return { b: at(1), t: at(2), w: at(3), p: at(4) };
}
const angle = (s: Sect, y: number) => { const c = (s.b + s.t) / 2, h = (s.t - s.b) / 2, u = clamp((c - y) / h, -1, 1); return Math.acos(sgn(u) * Math.abs(u) ** (s.p / 2)); };
const ring = (s: Sect, a: number): [y: number, z: number] => { const c = Math.cos(a); return [(s.b + s.t) / 2 - ((s.t - s.b) / 2) * sgn(c) * Math.abs(c) ** (2 / s.p), s.w * Math.abs(Math.sin(a)) ** (2 / s.p)]; };
/** Half width of the body at a height. */
export const wide = (x: number, y: number) => { const s = sect(x); return ring(s, angle(s, y))[1]; };
/** Part of the skin between two heights, on one side; `out` lifts it off, for glass, seams and stripes. */
export function side(k: Kit, f: Fin, g: number, x0: number, x1: number, lo: (x: number) => number, up: (x: number) => number, nx: number, ny: number, out = 0, crease = 0.6) {
  k.put(patch((u, v) => { const x = lerp(x0, x1, u), s = sect(x), a = lerp(angle(s, lo(x)), angle(s, up(x)), g > 0 ? 1 - v : v), [y, z] = ring(s, a), q = Math.sin(a) ** 0.5; return [x, y - out * Math.cos(a), g * (z + out * q)]; }, nx, ny, crease), f);
}
const SILL = 2.06, HEAD = 2.68, top = (x: number) => sect(x).t, bot = (x: number) => sect(x).b;
/** Foot of the windscreen, level with the cowling at the front and climbing to the door posts. */
const foot = (x: number) => lerp(2.34, 2.2, clamp((1.44 - x) / 0.5, 0, 1));

export function body(k: Kit, fine: Kit, glass: Kit) {
  const n = hi() ? 12 : 7, q = hi() ? 26 : 13;
  for (const g of [-1, 1]) {
    // Below the windows, over them, behind them, and the nose under the windscreen.
    side(k, SKIN, g, -5.44, -2.1, bot, top, q, n * 2); side(k, SKIN, g, -2.1, 0.94, bot, () => SILL, q, n); side(k, SKIN, g, -2.1, 0.94, () => HEAD, top, q, n >> 1); side(k, SKIN, g, 0.94, 1.44, bot, foot, 5, n); side(k, SKIN, g, 1.44, 1.58, bot, top, 2, n * 2);
    // Posts between: tail end, behind the rear door, door post, front post.
    for (const [a, b] of [[-2.1, -1.98], [-1.36, -1.26], [-0.34, -0.2], [0.34, 0.42], [1.08, 1.13]] as const) if (b < 0.95) side(k, SKIN, g, a, b, () => SILL, () => HEAD, 2, 4); side(k, SKIN, g, 0.94, 0.99, foot, (x) => Math.min(HEAD, top(x)), 1, 4);
    const pane = (a: number, b: number, lo = (_: number) => SILL, up = (_: number) => HEAD) => { side(glass, GLAZE, g, a, b, lo, up, 4, 5, -0.006); };
    pane(-1.98, -1.36); pane(-1.26, -0.34); pane(-0.2, 0.34); pane(0.42, 0.94); pane(0.99, 1.44, foot, (x) => top(x));
    // Rubber round every pane.
    const seal = (a: number, b: number) => { const w = 0.014; side(k, RUBBER, g, a, b, () => SILL - 0.004, () => SILL + w, 4, 1, 0.003); side(k, RUBBER, g, a, b, () => HEAD - w, () => HEAD + 0.004, 4, 1, 0.003); for (const x of [a, b - w]) side(k, RUBBER, g, x, x + w, () => SILL, () => HEAD, 1, 4, 0.003); }; for (const [a, b] of [[-1.98, -1.36], [-1.26, -0.34], [-0.2, 0.34], [0.42, 0.94]]) seal(a, b); side(k, RUBBER, g, 0.94, 1.44, (x) => foot(x) - 0.012, (x) => foot(x) + 0.008, 5, 1, 0.003);
    // Doors: a dark seam, hinges ahead, a handle behind.
    for (const d of P.doors) { const y0 = 1.42, y1 = 2.76, w = 0.004, x1 = Math.min(d.x1, 1.0); for (const x of [d.x0, x1]) side(fine, INKS, g, x - w, x + w, () => y0, () => y1, 1, 10, 0.0025); for (const y of [y0, y1]) side(fine, INKS, g, d.x0, x1, () => y - w, () => y + w, 5, 1, 0.0025); const z = g * (wide(d.x0 + 0.1, 1.95) + 0.022); fine.soft(0.13, 0.022, 0.018, 0.008, STEELS, M(d.x0 + 0.12, 1.95, z)); fine.cyl(0.018, 0.018, 0.02, STEELS, M(d.x0 + 0.07, 1.95, z - g * 0.01, Math.PI / 2), 10); for (const y of [1.6, 2.55]) fine.soft(0.03, 0.09, 0.02, 0.006, ALLOY, M(x1 + 0.005, y, g * (wide(x1, y) + 0.006))); }
  }
  // Windscreen: two flat panes that meet at a post.
  glass.put(patch((u, v) => { const x = lerp(0.94, 1.44, u), z = lerp(0.62, -0.62, v) * sect(x).w / 0.66, s = sect(x), t = Math.min(1, Math.abs(z) / s.w), c = (s.b + s.t) / 2, h = (s.t - s.b) / 2; return [x, c + h * (1 - t ** s.p) ** (1 / s.p) - 0.004, z]; }, 6, 10), GLAZE);
  { const a = V(0.93, top(0.94), 0), b = V(1.45, top(1.44) - 0.01, 0); k.rod(a, b, 0.014, SKIN); for (const g of [-1, 1]) { k.rod(V(0.94, top(0.94) - 0.06, g * wide(0.94, top(0.94) - 0.06)), V(1.44, top(1.44) - 0.06, g * wide(1.44, top(1.44) - 0.06)), 0.013, SKIN); } k.pipe([V(1.435, top(1.44) - 0.1, -0.62), V(1.45, top(1.44) - 0.005, -0.35), V(1.455, top(1.44) + 0.006, 0), V(1.45, top(1.44) - 0.005, 0.35), V(1.435, top(1.44) - 0.1, 0.62)], 0.012, RUBBER); }
  // Cockpit is open to the sky lights over the front seats.
  fine.pipe([V(-0.2, 2.955, -0.12), V(-0.8, 2.99, -0.1), V(-2.4, 2.98, 0), V(-3.9, 2.86, 0)], 0.004, WIRE); fine.rod(V(-2.6, 2.84, 0), V(-2.68, 3.2, 0), 0.012, INKS, 0.005); fine.rod(V(-3.2, 2.79, 0.12), V(-3.42, 3.08, 0.12), 0.008, INKS, 0.004);
  k.put(slab([[0, 0], [0.16, 0], [0.1, 0.14], [0.02, 0.14]], 0.012, 0.004), SKIN, M(-1.7, 2.87, 0.25));
}
const GLAZE = fin(0xffffff, 0.04);

// ------------------------------------------------------------ engine
export const COWL = { x0: 1.66, x1: 2.74, r: 0.585 };
export function engine(k: Kit, fine: Kit) {
  const y = P.prop.y, seg = hi() ? 48 : 24, C = COWL, at = (r: number, x: number, a: number): P3 => [x, y + r * Math.cos(a), r * Math.sin(a)];
  const turned = (prof: [number, number][], f: Fin, kit = k, crease = 0.5, a0 = 0, a1 = Math.PI * 2, n = seg) => kit.put(skin(prof.map(([x, r]) => Array.from({ length: n + 1 }, (_, j) => at(r, x, lerp(a1, a0, j / n)))), crease), f);
  // Cowling: a long drum with a round lip, open in front, and a gap behind where the warm air leaves.
  const lip: [number, number][] = []; for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI; lip.push([C.x1 - 0.085 + 0.085 * Math.sin(a), 0.49 + 0.075 * Math.cos(a)]); }
  turned([[C.x0, C.r + 0.012], [1.72, C.r + 0.004], [1.9, C.r], [2.2, C.r - 0.001], [2.45, C.r - 0.008], ...lip, [2.5, 0.43], [2.42, 0.45]], OWNS); turned([[1.75, C.r - 0.02], [C.x0, C.r - 0.006], [C.x0, C.r + 0.012]], DARK);
  for (let i = 0; i < 10; i++) { const a = 0.55 + (i / 9) * (Math.PI * 2 - 1.1); fine.put(patch((u, v) => at(C.r + 0.006, lerp(1.67, 1.86, u), a + lerp(-0.004, 0.004, v)), 1, 1), INKS); }
  turned([[1.9, C.r + 0.0025], [1.915, C.r + 0.0025]], INKS, fine);
  // Fairing from the fire wall into the gap.
  k.put(patch((u, v) => { const a = v * Math.PI * 2, s = sect(1.58), [yy, z] = ring(s, a < Math.PI ? Math.PI - a : a - Math.PI), q = u; return [lerp(1.58, 1.72, q), lerp(yy, y + 0.52 * Math.cos(a), q), lerp(z * (a < Math.PI ? 1 : -1), 0.52 * Math.sin(a), q)]; }, 3, seg, 0.4), DARK);
  // Baffles, crankcase, nine cylinders with their fins, push rods and leads.
  k.put(new THREE.CircleGeometry(0.47, seg).rotateY(Math.PI / 2), fin(0x0b0c0d, 0.9), M(2.13, y, 0)); turned([[2.15, 0.2], [2.36, 0.2], [2.42, 0.17], [2.56, 0.15], [2.62, 0.08], [2.8, 0.07]], fin(0x7b8083, 0.45, 0.4), k, 0.5, 0, Math.PI * 2, hi() ? 24 : 14);
  for (let i = 0; i < 9; i++) { const m = M(2.27, y, 0, (i / 9) * Math.PI * 2), fins = hi() ? 9 : 4; k.cyl(0.066, 0.066, 0.17, fin(0x4a4e51, 0.55, 0.4), m.clone().multiply(M(0, 0.275, 0)), 12); for (let j = 0; j < fins; j++) k.cyl(0.092, 0.092, 0.006, fin(0x9a9ea0, 0.5, 0.5), m.clone().multiply(M(0, 0.21 + j * (0.15 / fins), 0)), 14); k.soft(0.17, 0.09, 0.15, 0.03, fin(0xa4a9ac, 0.42, 0.5), m.clone().multiply(M(0, 0.395, 0))); fine.both((g) => { const c = (q: THREE.Vector3) => q.applyMatrix4(m); fine.rod(c(V(0.13, 0.17, g * 0.05)), c(V(0.09, 0.4, g * 0.075)), 0.009, STEELS); fine.pipe([c(V(0.12, 0.17, g * 0.02)), c(V(0.15, 0.3, g * 0.035)), c(V(0.1, 0.38, g * 0.02))], 0.004, fin(0xc98a2c, 0.6)); }); }
  // Intake above, oil cooler below, exhaust out of the lower right.
  k.put(skin(Array.from({ length: 9 }, (_, i) => { const u = i / 8, x = lerp(1.75, 2.42, u), w = 0.13 * Math.sin(Math.PI * Math.min(0.5, u * 0.7 + 0.1)), h = 0.1 * Math.min(1, u * 2.2); return Array.from({ length: 11 }, (_q, j): P3 => { const a = lerp(Math.PI / 2, -Math.PI / 2, j / 10); return [x, y - C.r + 0.02 - h * Math.cos(a) ** 0.6, w * Math.sin(a)]; }); }), 0.7), OWNS); k.put(new THREE.CircleGeometry(1, 16).scale(0.115, 0.045, 1).rotateY(Math.PI / 2), INKS, M(2.421, y - C.r - 0.035, 0));
  k.pipe([V(1.95, 1.52, 0.36), V(1.72, 1.36, 0.4), V(1.5, 1.2, 0.41), V(1.18, 1.1, 0.4), V(0.98, 1.06, 0.4)], 0.052, SOOT, 5, 12); k.put(new THREE.CircleGeometry(0.047, 14).rotateY(-Math.PI / 2), INKS, M(0.985, 1.06, 0.4, 0, 0, -0.16)); fine.rod(V(1.3, 1.13, 0.4), V(1.28, 1.24, 0.42), 0.012, STEELS);
}
/** Propeller about its own axis: three blades that twist from hub to tip, yellow at the ends, black towards the pilot. */
export function propeller(): THREE.BufferGeometry {
  const k = new Kit(), R = P.prop.r, n = hi() ? 18 : 10, m = 8, BLADE = fin(0xb4b9bc, 0.28, 0.7), BACK = fin(0x15171a, 0.55), TIP = fin(0xe6b31a, 0.4);
  for (let b = 0; b < P.prop.blades; b++) {
    const at = (r: number, c: number, s: number): P3 => { const tw = lerp(1.05, 0.28, clamp((r - 0.2) / (R - 0.2), 0, 1) ** 0.7), ch = r < 0.3 ? lerp(0.07, 0.17, smooth(0.13, 0.42, r)) : lerp(0.17, 0.115, clamp((r - 0.45) / (R - 0.45), 0, 1)) * Math.sqrt(Math.max(0.02, 1 - clamp((r - R + 0.09) / 0.09, 0, 1) ** 2)), th = lerp(0.055, 0.007, clamp((r - 0.12) / 0.7, 0, 1) ** 0.6), u = (c - 0.42) * ch, w = s * th * Math.sqrt(Math.max(0, 1 - (2 * c - 1) ** 2)), X = u * Math.sin(tw) + w * Math.cos(tw), T = u * Math.cos(tw) + w * Math.sin(tw), a = (b / P.prop.blades) * Math.PI * 2; return [X, r * Math.cos(a) - T * Math.sin(a), r * Math.sin(a) + T * Math.cos(a)]; };
    for (const [r0, r1, q] of [[0.12, R - 0.11, 1], [R - 0.11, R, 0.3]] as const) for (const s of [1, -1]) k.put(patch((u, v) => at(lerp(r0, r1, u), s > 0 ? v : 1 - v, s), Math.max(3, Math.round(n * q)), m, 0.8), q < 1 ? TIP : s > 0 ? BLADE : BACK);
    const a = (b / 3) * Math.PI * 2; k.rod(V(0, 0.05 * Math.cos(a), 0.05 * Math.sin(a)), V(0, 0.19 * Math.cos(a), 0.19 * Math.sin(a)), 0.05, STEELS, 0.042, 12); k.box(0.05, 0.07, 0.03, ALLOY, M(0.03, 0.11 * Math.cos(a + 0.6), 0.11 * Math.sin(a + 0.6), a + 0.6));
  }
  k.cyl(0.085, 0.085, 0.14, ALLOY, M(0, 0, 0, 0, 0, Math.PI / 2)); k.cyl(0.072, 0.06, 0.2, STEELS, M(0.15, 0, 0, 0, 0, -Math.PI / 2)); k.ball(0.06, STEELS, M(0.25, 0, 0, 0, 0, -Math.PI / 2), true); return k.build();
}

// ------------------------------------------------------------ wing and tail
/** Aerofoil: 0..1 along the chord from the leading edge, upper (1) or lower (-1) side; height as a share of the chord. */
const foil = (x: number, s: number, t = 0.14, camber = 0.03) => { const c = clamp(x, 0, 1), y = 5 * t * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4), m = 0.4; return s * y + (c < m ? (camber / (m * m)) * (2 * m * c - c * c) : (camber / (1 - m) ** 2) * (1 - 2 * m + 2 * m * c - c * c)); };
const W = P.wing, HALF = P.span / 2;
/** Point on the wing: share of the chord, side, distance out. The tips are rounded in plan and thickness. */
export function onWing(c: number, s: number, z: number, lift = 0): P3 {
  const a = Math.abs(z), tip = clamp((a - (HALF - 0.45)) / 0.45, 0, 1), e = Math.sqrt(Math.max(0, 1 - tip ** 2.2)), c2 = lerp(0.42, c, Math.max(0.02, e)), y0 = W.y + Math.max(0, a - W.root) * Math.tan(W.dihedral), h = (foil(c2, s) * Math.max(0.03, e) + foil(c2, 0) * 0) * W.chord + s * lift, d = (0.25 - c2) * W.chord; return [W.le - 0.25 * W.chord + d * Math.cos(W.incidence) - h * Math.sin(W.incidence), y0 + d * Math.sin(W.incidence) + h * Math.cos(W.incidence), z];
}
/** 0..1 with its steps crowded towards the ends, for round tips. */
const ends = (v: number) => 0.5 - 0.5 * Math.cos(Math.PI * v);
const chordwise = (c0: number, c1: number, n: number) => Array.from({ length: n + 1 }, (_, i) => { const u = i / n; return lerp(c0, c1, c0 === 0 ? u ** 1.8 : u); });
/** Hinge line of flap or aileron, body axes. */
export const hinge = (c: number, z: number): P3 => { const u = onWing(c, 1, z), l = onWing(c, -1, z); return [(u[0] + l[0]) / 2, l[1] * 0.72 + u[1] * 0.28, z]; };
export function wing(k: Kit, fine: Kit) {
  const n = hi() ? 12 : 7, fl = 1 - P.flap.chord, ai = 1 - P.aileron.chord;
  const panel = (z0: number, z1: number, cut: number, nz: number, f: Fin) => { for (const s of [1, -1]) k.put(patch((u, v) => onWing(chordwise(0, cut, n)[Math.round(u * n)], s, lerp(z0, z1, s > 0 ? v : 1 - v)), n, nz, 0.5), f); if (cut < 1) k.put(patch((u, v) => { const a = onWing(cut, -1, lerp(z0, z1, u)), b = onWing(cut, 1, lerp(z0, z1, u)); return [a[0], lerp(a[1], b[1], v), a[2]]; }, 1, 1), DARK); };
  const cap = (z: number, cut: number) => k.put(patch((u, v) => { const a = onWing(lerp(cut, 1, u), -1, z), b = onWing(lerp(cut, 1, u), 1, z); return [a[0], lerp(a[1], b[1], v), z]; }, 4, 1), SHEETS);
  panel(-P.flap.z0, P.flap.z0, 1, 2, SHEETS); for (const g of [-1, 1]) { const p = (a: number, b: number, c: number, nz: number, f: Fin) => panel(g > 0 ? a : -b, g > 0 ? b : -a, c, nz, f); p(P.flap.z0, P.flap.z1, fl, 4, SHEETS); p(P.flap.z1, P.aileron.z0, 1, 1, SHEETS); p(P.aileron.z0, 5.75, ai, 3, SHEETS); p(5.75, P.aileron.z1, ai, 2, OWNS); p(P.aileron.z1, HALF, 1, hi() ? 9 : 5, OWNS); for (const [z, c] of [[P.flap.z0, fl], [P.flap.z1, fl], [P.aileron.z0, ai], [P.aileron.z1, ai]]) cap(g * z, c);
    // Strut from the floor of the cabin to the middle of the wing, with its fairings.
    const S = P.strut, a = V(S.x, S.y0, g * S.z0), b = V(S.x - 0.05, onWing(0.33, -1, S.z1)[1] + 0.01, g * S.z1), sec: [number, number][] = Array.from({ length: 13 }, (_, i) => { const e = (i / 12) * Math.PI * 2; return [0.075 * Math.cos(e) - (Math.cos(e) < 0 ? 0.045 * Math.cos(e) ** 2 : 0), 0.024 * Math.sin(e)]; }), d = b.clone().sub(a).normalize(), up = V(0, d.z, -d.y).normalize();
    k.put(skin([0, 0.03, 0.97, 1].map((t, i) => (g > 0 ? sec : sec.slice().reverse()).map(([x, h]): P3 => { const s = i % 3 ? 1 : 1.35, q = a.clone().lerp(b, t); return [q.x + x * s, q.y + up.y * h * s, q.z + up.z * h * s]; })), 0.7), OWNS); k.soft(0.2, 0.1, 0.08, 0.03, ALLOY, M(S.x - 0.01, S.y0 - 0.01, g * (S.z0 + 0.005))); k.soft(0.2, 0.05, 0.12, 0.02, ALLOY, M(S.x - 0.06, b.y, g * S.z1));
    // Fuel caps, tie-down ring, flap and aileron hinges, pitot on the port side.
    { const q = onWing(0.3, 1, g * 1.6, 0.003); fine.cyl(0.05, 0.05, 0.008, STEELS, M(q[0], q[1], q[2])); } for (const [c, zs] of [[fl, [1.2, 2.4, 3.6]], [ai, [4.5, 5.5, 6.5]]] as const) for (const z of zs) { const q = onWing(c - 0.03, -1, g * z); fine.put(slab([[0.1, 0.02], [-0.02, 0.02], [-0.12, -0.05], [-0.09, -0.075], [0.0, -0.045]], 0.012, 0.003), ALLOY, M(q[0], q[1], q[2])); }
    if (g < 0) { const q = onWing(0.12, -1, -5.1); fine.pipe([V(q[0], q[1] + 0.02, q[2]), V(q[0] + 0.02, q[1] - 0.12, q[2]), V(q[0] + 0.12, q[1] - 0.14, q[2]), V(q[0] + 0.32, q[1] - 0.14, q[2])], 0.011, STEELS); }
    fine.put(new THREE.TorusGeometry(0.03, 0.007, 6, 12), STEELS, M(S.x - 0.02, b.y - 0.06, g * (S.z1 + 0.12)));
    // Landing light behind glass in the leading edge.
    k.put(patch((u, v) => { const q = onWing(lerp(0.0, 0.045, Math.abs(2 * u - 1)), u > 0.5 ? 1 : -1, g * lerp(3.0, 3.34, g > 0 ? 1 - v : v), 0.003); return q; }, 6, 4), fin(0xfff4dc, 0.06, 0, LAMP)); }
  // Tailplane, fin, the little fin below, fillets.
  const T = P.tailplane, tc = 1 - T.elevator; for (const s of [1, -1]) k.put(patch((u, v) => onTail(lerp(0, tc, u ** 1.5), s, lerp(-T.half, T.half, ends(s > 0 ? v : 1 - v))), n - 2, hi() ? 24 : 14, 0.5), SHEETS);
  k.put(patch((u, v) => { const z = lerp(-T.half + 0.02, T.half - 0.02, u), a = onTail(tc, -1, z), b = onTail(tc, 1, z); return [a[0], lerp(a[1], b[1], v), z]; }, 8, 1), DARK);
  for (const s of [1, -1]) k.put(patch((u, v) => onFin(u, ends(s > 0 ? 1 - v : v), s), n - 2, hi() ? 16 : 9, 0.5), OWNS);
  k.put(slab([[-4.1, 1.86], [-5.35, 2.2], [-5.36, 1.86], [-5.1, 1.62], [-4.75, 1.66]], 0.018, 0.008), OWNS); fine.both((g) => fine.rod(V(-4.75, 2.05, g * 0.17), V(-4.7, T.y - 0.05, g * 1.35), 0.018, SHEETS));
}
/** Tailplane; elevator from `c` = 1 - T.elevator on. */
export function onTail(c: number, s: number, z: number): P3 { const T = P.tailplane, a = Math.abs(z) / T.half, e = Math.sqrt(Math.max(0, 1 - clamp((a - 0.86) / 0.14, 0, 1) ** 2.4)), le = T.le - 0.22 * a, te = T.le - T.chord + 0.05 * a, m = 0.55, c2 = lerp(m, c, Math.max(0.03, e)); return [lerp(le, te, c2), T.y + s * foil(c2, 1, 0.1, 0) * T.chord * Math.max(0.05, e), z]; }
const finLE = (v: number) => { const y = lerp(P.fin.y0, P.fin.y1, v); return v < 0.28 ? lerp(-3.25, -4.32, (v / 0.28) ** 0.72) : lerp(-4.32, -4.82, (v - 0.28) / 0.72) - 0.3 * (1 - Math.sqrt(1 - clamp((v - 0.78) / 0.22, 0, 1) ** 2)) * (y > 0 ? 1 : 0); }, finTE = P.fin.rudder;
function onFin(u: number, v: number, s: number): P3 { const y = lerp(P.fin.y0 - 0.02, P.fin.y1 - 0.02 * 0, v), x = lerp(finLE(v), finTE, u ** 1.4), c = finTE - finLE(v); return [x, y, s * 0.052 * Math.sin(Math.PI * clamp(0.5 * u ** 1.4 + (u > 0 ? 0.12 : 0), 0, 0.62)) * Math.min(1, -c + 0.1) * Math.sqrt(Math.max(0, 1 - clamp((v - 0.93) / 0.07, 0, 1) ** 2)) * (u > 0 ? 1 : 0)]; }

/** Moving surfaces, each about its own hinge: built where it stands, moved so that the hinge is the origin. `m` is the matrix that puts it back. */
export interface Moving { g: THREE.BufferGeometry; at: THREE.Vector3; axis: THREE.Vector3 }
export function surfaces(): Record<'flapL' | 'flapR' | 'aileronL' | 'aileronR' | 'elevator' | 'rudder' | 'waterL' | 'waterR', Moving> {
  const n = hi() ? 8 : 5, made = (f: (k: Kit) => void, a: P3, b: P3): Moving => { const k = new Kit(); f(k); const g = k.build(); g.translate(-a[0], -a[1], -a[2]); return { g, at: V(...a), axis: V(...b).sub(V(...a)).normalize() }; };
  const wingPart = (z0: number, z1: number, c0: number, g: number, f: (z: number) => Fin): Moving => { const a = hinge(c0, g * z0), b = hinge(c0, g * z1); return made((k) => { const nose = 0.012, at = (c: number, s: number, z: number) => onWing(c, s, g * z); for (const s of [1, -1]) k.put(patch((u, v) => at(lerp(c0 + nose, 1, u), s, lerp(z0 + 0.012, z1 - 0.012, (s > 0) === (g > 0) ? v : 1 - v)), n, 4, 0.5), f(z0)); k.put(patch((u, v) => { const z = lerp(z0 + 0.012, z1 - 0.012, g > 0 ? 1 - u : u), p = at(c0 + nose, -1, z), q = at(c0 + nose, 1, z), e = Math.sin(v * Math.PI); return [lerp(p[0], q[0], v) + 0.03 * e, lerp(p[1], q[1], v), p[2]]; }, 4, 5, 0.6), f(z0)); for (const z of [z0 + 0.012, z1 - 0.012]) k.put(patch((u, v) => { const c = lerp(c0 + nose, 1, u), p = at(c, -1, z), q = at(c, 1, z); return [p[0], lerp(p[1], q[1], v), p[2]]; }, 4, 1), f(z0)); }, g > 0 ? a : b, g > 0 ? b : a); };
  const T = P.tailplane, tc = 1 - T.elevator, hx = onTail(tc, 1, 0.3)[0];
  const elevator = made((k) => { k.both((g) => { for (const s of [1, -1]) k.put(patch((u, v) => { const z = g * lerp(0.17, T.half, Math.sin(((s > 0) === (g > 0) ? v : 1 - v) * Math.PI / 2)), e = lerp(tc + 0.012, 1, u), p = onTail(e, s, z); if (Math.abs(z) < 0.5) p[0] += (e - tc) * 0.5 * (0.5 - Math.abs(z)); return p; }, n, hi() ? 14 : 8, 0.5), SHEETS); k.put(patch((u, v) => { const z = g * lerp(0.17, T.half - 0.03, g > 0 ? 1 - u : u), p = onTail(tc + 0.012, -1, z), q = onTail(tc + 0.012, 1, z); return [p[0] + 0.02 * Math.sin(v * Math.PI), lerp(p[1], q[1], v), z]; }, 6, 4), SHEETS); }); k.rod(V(hx, T.y, -0.18), V(hx, T.y, 0.18), 0.016, ALLOY); }, [hx, T.y, 0], [hx, T.y, 1]);
  const rx = P.fin.rudder - 0.015, y0 = 1.98, y1 = P.fin.y1 - 0.015, rudder = made((k) => { const te = (v: number) => P.fin.tail + 0.1 * (1 - v) + 0.42 * (1 - Math.sqrt(1 - clamp((v - 0.72) / 0.28, 0, 1) ** 2)) + 0.4 * clamp((0.14 - v) / 0.14, 0, 1) ** 1.5; for (const s of [1, -1]) k.put(patch((u, v) => { const q = ends(s > 0 ? 1 - v : v), y = lerp(y0, y1, q); return [lerp(rx, te(q), u), y, s * 0.045 * (1 - u) ** 0.8 * Math.sqrt(Math.max(0, 1 - clamp((q - 0.95) / 0.05, 0, 1) ** 2))]; }, n, hi() ? 24 : 12, 0.5), OWNS); k.put(patch((u, v) => { const y = lerp(y0, y1, u), a = lerp(-Math.PI / 2, Math.PI / 2, v); return [rx + 0.035 * Math.cos(a), y, 0.045 * Math.sin(a)]; }, 4, 6), OWNS); for (const v of [0.22, 0.5, 0.78]) { const y = lerp(y0, y1, v); k.put(patch((a, b) => [lerp(rx - 0.02, te(v) + 0.03, a), y + 0.012 * (b - 0.5), 0.047 * (1 - a) ** 0.8 + 0.001], 3, 1), INKS); k.put(patch((a, b) => [lerp(rx - 0.02, te(v) + 0.03, a), y - 0.012 * (b - 0.5), -0.047 * (1 - a) ** 0.8 - 0.001], 3, 1), INKS); } }, [rx, y0, 0], [rx, y1, 0]);
  const water = (g: number) => made((k) => { const R = F.rudder; k.put(slab([[0.03, 0.05], [-0.1, 0.05], [-0.16, -0.12], [-R.chord, -R.deep + 0.12], [-R.chord + 0.03, -R.deep], [-0.09, -R.deep], [-0.02, -0.25]], 0.01, 0.004), ALLOY, M(R.x, R.y, g * F.z)); k.cyl(0.02, 0.02, 0.09, STEELS, M(R.x, R.y, g * F.z, Math.PI / 2)); k.rod(V(R.x - 0.02, R.y + 0.05, g * F.z - 0.12), V(R.x - 0.02, R.y + 0.05, g * F.z + 0.12), 0.01, STEELS); }, [F.rudder.x, F.rudder.y, g * F.z], [F.rudder.x, F.rudder.y, g * F.z + 1]);
  return { flapL: wingPart(P.flap.z0, P.flap.z1, 1 - P.flap.chord, -1, () => SHEETS), flapR: wingPart(P.flap.z0, P.flap.z1, 1 - P.flap.chord, 1, () => SHEETS), aileronL: wingPart(P.aileron.z0, P.aileron.z1, 1 - P.aileron.chord, -1, () => OWNS), aileronR: wingPart(P.aileron.z0, P.aileron.z1, 1 - P.aileron.chord, 1, () => OWNS), elevator, rudder, waterL: water(-1), waterR: water(1) };
}

// ------------------------------------------------------------ floats
export function floats(k: Kit, fine: Kit) {
  const n = hi() ? 34 : 18;
  for (const g of [-1, 1]) {
    const z = g * F.z, run = (x0: number, x1: number, before: boolean, m: number) => {
      const X = Array.from({ length: m + 1 }, (_, i) => { const u = i / m; return lerp(x0, x1, before ? 1 - (1 - u) ** 1.7 : u); });
      for (const s of [-1, 1]) {
        // Bottom slightly hollow towards the chine, sides, rounded deck edge, crowned deck.
        const bottom = X.map((x) => { const h = F.halfAt(x), a = F.keel(x, before), b = F.chine(x, before); return [0, 0.25, 0.55, 0.85, 1].map((t): P3 => [x, lerp(a, b, t) - 0.025 * Math.sin(Math.PI * t) * (1 - t * 0.4), z + s * h * t]); }), flank = X.map((x) => { const h = Math.max(0.005, F.halfAt(x)), a = F.chine(x, before), d = Math.max(a + 0.02, F.deck(x)); return [0, 0.4, 0.8, 0.94, 1].map((t): P3 => [x, lerp(a, d, t), z + s * h * (t < 0.8 ? 1 - 0.02 * t : t < 0.97 ? 0.97 : 0.9)]); }), deck = X.map((x) => { const h = Math.max(0.005, F.halfAt(x)) * 0.9, d = Math.max(F.chine(x, before) + 0.02, F.deck(x)); return [0, 0.35, 0.7, 1].map((t): P3 => [x, d + 0.04 * (1 - (1 - t) ** 2), z + s * h * (1 - t)]); });
        for (const [rows, f] of [[bottom, FLOATS], [flank, FLOATS], [deck, FLOATS]] as const) k.put(skin(rows.map((r) => (s > 0 ? r.slice().reverse() : r)), 0.5), f);
        // A line in the owner's colour along the side.
        k.put(skin(X.filter((x) => x < 2.95).map((x) => { const h = F.halfAt(x), r = [0.7, 0.84].map((t): P3 => { const a = F.chine(x, before), d = F.deck(x); return [x, lerp(a, d, t), z + s * (h * 0.975 + 0.004)]; }); return s > 0 ? r.reverse() : r; }), 0), OWNS);
      } };
    run(F.step, F.bow, true, n); run(F.stern, F.step, false, n >> 1);
    // Step and stern.
    const wall = (x: number, y0: (t: number) => number, y1: (t: number) => number, h: number) => k.put(patch((u, v) => { const t = lerp(-1, 1, u); return [x, lerp(y0(Math.abs(t)), y1(Math.abs(t)), v), z + t * h]; }, 8, 1), FLOATS);
    wall(F.step, (t) => lerp(F.keel(F.step, true), F.chine(F.step, true), t), (t) => lerp(F.keel(F.step, false), F.chine(F.step, false), t), F.half); wall(F.stern, (t) => lerp(F.keel(F.stern), F.chine(F.stern), t), (t) => F.deck(F.stern) + 0.04 * (1 - t * t), F.halfAt(F.stern));
    k.put(new THREE.SphereGeometry(0.09, 14, 10).scale(0.75, 1.15, 1.25), RUBBER, M(F.bow - 0.03, 0.35, z)); k.pipe([V(F.step + 0.02, F.keel(F.step, true) - 0.008, z), V(0.8, F.keel(0.8) - 0.008, z), V(2, F.keel(2) - 0.008, z), V(2.9, F.keel(2.9) - 0.006, z)], 0.013, ALLOY); k.rod(V(F.step - 0.02, F.keel(F.step, false) - 0.006, z), V(F.stern, F.keel(F.stern) - 0.006, z), 0.011, ALLOY);
    // Walkways, hatches, cleats, pump plugs.
    for (const [a, b] of [[-3.6, -2.3], [-1.9, -0.3], [0.05, 1.3], [1.7, 2.55]]) for (const s of [-1, 1]) fine.put(patch((u, v) => { const x = lerp(a, b, u), t = lerp(0, 0.62, s > 0 ? 1 - v : v), h = Math.max(0.005, F.halfAt(x)) * 0.9; return [x, F.deck(x) + 0.047 - 0.04 * t * t, z + s * h * t]; }, 6, 3), WALKWAY); for (const x of F.cleats) { const y = F.deck(x) + 0.045; fine.soft(0.17, 0.02, 0.025, 0.008, STEELS, M(x, y + 0.045, z + g * 0.0)); for (const e of [-0.035, 0.035]) fine.cyl(0.011, 0.011, 0.045, STEELS, M(x + e, y + 0.022, z), 8); }
    for (const x of [2.85, 1.5, -0.1, -2.1, -3.95]) fine.cyl(0.022, 0.022, 0.01, fin(0xc83a2a, 0.5), M(x, F.deck(x) + 0.043, z + g * 0.22), 10);
    // Two pairs of legs to the body, wires across them, a step for the pilot.
    const up = (x: number, y: number) => V(x, y, g * (wide(x, y) - 0.02)), dk = (x: number, dz = 0) => V(x, F.deck(x) + 0.03, z + g * dz), leg = (a: THREE.Vector3, b: THREE.Vector3, r = 0.03) => { k.rod(a, b, r, SHEETS, r, hi() ? 10 : 6); for (const p of [a, b]) k.ball(r * 1.35, ALLOY, M(p.x, p.y, p.z)); };
    leg(up(1.38, 1.36), dk(1.6, -0.12)); leg(up(-1.0, 1.28), dk(-1.35, -0.12)); leg(up(1.3, 1.36), dk(0.28, -0.12), 0.024); fine.rod(up(-0.95, 1.28), dk(1.55, -0.1), 0.006, WIRE); fine.rod(up(1.3, 1.36), dk(-1.3, -0.1), 0.006, WIRE);
    for (const [x, y] of [[0.75, 0.86], [-0.8, 0.86]]) { fine.rod(up(x - 0.13, 1.24), V(x - 0.13, y, g * 0.86), 0.013, ALLOY); fine.rod(up(x + 0.13, 1.24), V(x + 0.13, y, g * 0.86), 0.013, ALLOY); fine.soft(0.3, 0.025, 0.1, 0.008, WALKWAY, M(x, y, g * 0.86)); }
    // Cables that lift and turn the water rudders.
    for (const e of [-0.1, 0.1]) fine.pipe([V(F.rudder.x, F.rudder.y + 0.07, z + e), V(-3.4, F.deck(-3.4) + 0.075, z + e * 0.8), V(-1.4, F.deck(-1.4) + 0.08, z - g * 0.1), V(-1.02, 1.3, g * 0.6)], 0.004, WIRE);
    fine.soft(0.09, 0.05, 0.16, 0.01, ALLOY, M(F.stern - 0.02, F.rudder.y + 0.02, z));
  }
  for (const x of [1.6, -1.35]) k.rod(V(x, F.deck(x) - 0.09, -F.z + F.half * 0.9), V(x, F.deck(x) - 0.09, F.z - F.half * 0.9), 0.036, SHEETS, 0.036, hi() ? 12 : 6);
  for (const g of [-1, 1]) fine.rod(V(1.6, F.deck(1.6) - 0.09, g * 0.98), V(-1.35, F.deck(-1.35) - 0.09, g * -0.98), 0.006, WIRE);
}
/** Places of the lamps: port and starboard wing tip, tail, beacon on the fin, strobes, landing lights. */
export const LAMPS = { port: onWing(0.3, 1, -(HALF - 0.02)), starboard: onWing(0.3, 1, HALF - 0.02), tail: [P.fin.tail + 0.01, 3.1, 0] as P3, beacon: [-5.2, P.fin.y1 + 0.02, 0] as P3, landing: [onWing(0, 1, -3.17), onWing(0, 1, 3.17)] };
