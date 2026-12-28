import * as THREE from 'three';
import { GLIDER as G } from '../sim/gliderShape.ts';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { cross, fuselage, made, polish, sub, type Moving } from './aircraft.ts';
import { quality } from './assets.ts';
import { V } from './boatParts.ts';
import { ACCENT, GRIP, Kit, M, fin, patch, slab, type Fin, type P3 } from './motorKit.ts';

/** Outside of the motor glider: body, wing, tail, the pylon with its propeller, wheel and airbrakes. Everything is one smooth skin of white resin, so its normals come from the shapes themselves. */
export const GEL = fin(0xf4f5f3, 0.16), OWN = fin(0xffffff, 0.16, 0, ACCENT), GAP = fin(0x54585a, 0.7), INK = fin(0x101214, 0.5), TYRE = fin(0x141517, 0.85, 0, GRIP), HOLE = fin(0x1a1c1e, 0.9, 0, 0, 0.35), METAL = fin(0xb9bfc3, 0.35, 0.85), PLATE = fin(0xd9dcdc, 0.4, 0.2);
const hi = () => quality.high, HALF = G.span / 2, W = G.wing, C = G.canopy, H = G.hatch;

// ------------------------------------------------------------ body
export const BODY = fuselage([ // x, bottom, top, half width, squareness
  [-5.4, 0.795, 1.0, 0.055, 2], [-5, 0.775, 1.035, 0.085, 2], [-4, 0.735, 1.065, 0.12, 2.05], [-3, 0.665, 1.115, 0.165, 2.1], [-2.2, 0.575, 1.175, 0.215, 2.2], [-1.5, 0.475, 1.23, 0.265, 2.25], [-0.9, 0.39, 1.29, 0.305, 2.3], [-0.4, 0.33, 1.35, 0.335, 2.3], [0, 0.3, 1.388, 0.352, 2.3],
  [0.4, 0.287, 1.402, 0.36, 2.25], [0.9, 0.285, 1.378, 0.355, 2.2], [1.4, 0.3, 1.29, 0.338, 2.15], [1.9, 0.348, 1.128, 0.298, 2.1], [2.3, 0.427, 0.962, 0.23, 2.05], [2.55, 0.508, 0.83, 0.155, 2], [2.68, 0.575, 0.746, 0.09, 2], [2.735, 0.622, 0.7, 0.04, 2], [2.75, 0.655, 0.667, 0.006, 2],
], 9);
const { sect, side, over, wide } = BODY, top = (x: number) => sect(x).t, bot = (x: number) => sect(x).b;
/** Edge of the canopy: level beside the pilots, up over the wing behind them, closing in an arc at both ends. */
export function sill(x: number) {
  const base = 0.955 - 0.03 * smooth(1.2, 2, x) - 0.06 * smooth(1.7, 2.3, x) + 0.215 * smooth(0.62, 0.12, x), q = Math.max(0, (x - 1.7) / (C.x1 - 1.7), (0.02 - x) / (0.02 - C.x0)); return q > 0 ? over(x, wide(x, base) * Math.sqrt(Math.max(0, 1 - q * q))) : base;
}
/** Half width of the engine hatch, which narrows with the body. */
const hatch = (x: number) => Math.min(H.half, sect(x).w * 0.7), BAY = { x0: G.wheel.x - 0.24, x1: G.wheel.x + 0.25, half: 0.115 };

/** Pieces along the body from a to b, shorter and shorter where the canopy's edge turns in. */
const pieces = (a: number, b: number, n: number): [number, number, number][] => {
  const m = hi() ? 9 : 6, S = (i: number) => Math.sin((i / m) * Math.PI / 2), front = Array.from({ length: m + 1 }, (_, i) => 1.7 + (C.x1 - 1.7) * S(i)), back = Array.from({ length: m + 1 }, (_, i) => 0.02 + (C.x0 - 0.02) * S(m - i)), at = [...back, ...front].filter((x) => x > a + 1e-4 && x < b - 1e-4), o: [number, number, number][] = [];
  [a, ...at].forEach((x, i) => { const y = at[i] ?? b; o.push([x, y, y - x > 0.15 ? Math.max(1, Math.round((y - x) * n)) : 1]); }); return o;
};
/** A band along the edge of the canopy from x = a to b, `d0` to `d1` metres outside it on the skin, lifted by `out`. */
function rim(k: Kit, f: Fin, g: number, a: number, b: number, d0: number, d1: number, out: number) {
  const xs = pieces(a, b, hi() ? 14 : 8).flatMap(([p, q, m]) => Array.from({ length: m }, (_, i) => lerp(p, q, i / m))).concat(b), P = (x: number, w: number): P3 => { const [y, z] = BODY.ring(sect(x), Math.min(Math.PI, w)); return [x, y, z]; }, add = (p: P3, q: P3, s: number): P3 => [p[0] + q[0] * s, p[1] + q[1] * s, p[2] + q[2] * s], dot = (p: P3, q: P3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], unit = (p: P3) => { const l = Math.hypot(...p) || 1; return [p[0] / l, p[1] / l, p[2] / l] as P3; };
  const w = xs.map((x) => BODY.angle(sect(x), sill(x))), E = xs.map((x, i) => P(x, w[i])), rows = xs.map((x, i) => {
    // At either end the edge crosses the middle of the body squarely.
    const flip = ([x, y, z]: P3): P3 => [x, y, -z], n = xs.length - 1, t = unit(sub(i < n ? E[i + 1] : b === C.x1 ? flip(E[n - 1]) : E[n], i ? E[i - 1] : a === C.x0 ? flip(E[1]) : E[0])), h = 0.004, A = Math.min(w[i], Math.PI - h), tx = sub(P(x + h, A), P(x - h, A)).map((v) => v / (2 * h)) as P3, ta = sub(P(x, A + h), P(x, A - h)).map((v) => v / (2 * h)) as P3; let N = unit(cross(tx, ta)); if (N[1] * (E[i][1] - 0.7) + N[2] * E[i][2] < 0) N = [-N[0], -N[1], -N[2]];
    let D = cross(N, t); if (dot(D, sub(E[i], [x > 0.8 ? 1.4 : 0.3, 2, 0])) < 0) D = [-D[0], -D[1], -D[2]]; const xx = dot(tx, tx), aa = dot(ta, ta), xa = dot(tx, ta), u = dot(D, tx), v = dot(D, ta), q = xx * aa - xa * xa || 1, dx = (u * aa - v * xa) / q, da = (v * xx - u * xa) / q; return { N, at: (d: number) => add(P(x + dx * d, w[i] + da * d), N, out) }; });
  const m = xs.length - 1, q = patch((u, v) => { const [x, y, z] = rows[Math.round(u * m)].at(lerp(d0, d1, g > 0 ? v : 1 - v)); return [x, y, g * z]; }, m, 1, 0); k.put(polish(q, m, 1, (u) => { const n = rows[Math.round(u * m)].N; return [n[0], n[1], g * n[2]]; }), f);
}

export function body(k: Kit, fine: Kit, glass: Kit) {
  const n = hi() ? 14 : 8, skin = (g: number, x0: number, x1: number, lo: (x: number) => number, up: (x: number) => number, nx: number, ny = n, f = GEL) => side(k, f, g, x0, x1, lo, up, nx, ny, 0, 0, true), seam = (g: number, x0: number, x1: number, y: (x: number) => number, nx = 12, w = 0.0035) => side(fine, GAP, g, x0, x1, (x) => y(x) - w, (x) => y(x) + w, nx, 1, 0.0016, 0);
  // A rib round the body at one place, between two heights.
  const rib = (g: number, x: number, lo: number, up: number, w = 0.0035, f = GAP, to = fine, out = 0.0016) => side(to, f, g, x - w, x + w, () => lo, () => up, 1, 10, out, 0);
  for (const g of [-1, 1]) {
    skin(g, -5.4, H.x0, bot, top, hi() ? 14 : 8); skin(g, H.x0, H.x1, bot, (x) => over(x, hatch(x)), hi() ? 12 : 7); skin(g, H.x1, C.x0, bot, top, 2);
    for (const [a, b, m] of pieces(C.x0, BAY.x0, 10)) skin(g, a, b, bot, sill, m); skin(g, BAY.x0, BAY.x1, (x) => over(x, BAY.half, -1), sill, 4); for (const [a, b, m] of pieces(BAY.x1, C.x1, hi() ? 12 : 7)) skin(g, a, b, bot, sill, m);
    skin(g, C.x1, 2.5, bot, top, hi() ? 8 : 5); side(k, OWN, g, 2.5, 2.75, bot, top, hi() ? 9 : 5, n, 0, 0, true);
    // Canopy in two parts with a bow between them; its frame is white outside.
    for (const [a0, b0] of [[C.x0, 0.79], [0.83, C.x1]]) { for (const [a, b, m] of pieces(a0, b0, hi() ? 14 : 8)) side(glass, GLAZE, g, a, b, sill, top, m, hi() ? 10 : 6, -0.002, 0, true); rim(k, GEL, g, a0, b0, 0.002, -0.028, 0.003); rim(k, INK, g, a0, b0, -0.028, -0.035, 0.0025); rim(fine, GAP, g, a0, b0, 0.0045, 0.0085, 0.0016); }
    side(k, GEL, g, 0.79, 0.83, sill, top, 1, n, 0.003, 0, true); rib(g, 0.81, sill(0.81), top(0.81), 0.002, GAP, fine, 0.0045);
    // Little window to talk through and to let air in, on the port side.
    if (g < 0) { for (const y of [1.0, 1.12]) side(fine, GAP, g, 1.42, 1.66, () => y - 0.002, () => y + 0.002, 4, 1, 0.002, 0); for (const x of [1.42, 1.54, 1.66]) rib(g, x, 1.0, 1.12, 0.002, GAP, fine, 0.002); fine.ball(0.011, INK, M(1.52, 1.06, g * (wide(1.52, 1.06) + 0.004))); }
    // Joint of the wing, outlet of the cooling air, the seams of doors and nose.
    seam(g, H.x0, H.x1, (x) => over(x, hatch(x)) - 0.002, 14); rib(g, H.x0, over(H.x0, hatch(H.x0)), top(H.x0)); rib(g, H.x1, over(H.x1, H.half), top(H.x1)); seam(g, BAY.x0 - 0.02, BAY.x1 + 0.02, (x) => over(x, BAY.half + 0.006, -1), 5); rib(g, -4.35, bot(-4.35), top(-4.35), 0.0025);
    for (let i = 0; i < 4; i++) side(fine, INK, g, -0.98 - i * 0.07, -0.95 - i * 0.07, (x) => 0.62 + 0.03 * (x + 1), () => 0.74, 1, 4, 0.002, 0);
    side(fine, INK, g, 2.06, 2.12, () => 0.7, () => 0.725, 2, 1, 0.002, 0);
    // Cover strips where patches of unlike mesh meet.
    for (const [x, u] of [[H.x0, over(H.x0, hatch(H.x0))], [H.x1, over(H.x1, H.half)], [C.x0, top(C.x0)], [BAY.x0, sill(BAY.x0)], [BAY.x1, sill(BAY.x1)], [C.x1, top(C.x1)]]) side(k, GEL, g, x - 0.007, x + 0.007, bot, () => u, 1, n * 2, 0.0016, 0, true);
  }
  // Bulkhead in front of the pilot's feet.
  for (const g of [-1, 1]) k.put(patch((u, v) => { const [y, z] = BODY.ring(sect(2.38), Math.PI * (g > 0 ? u : 1 - u)), s = sect(2.38), c = (s.b + s.t) / 2; return [2.38, lerp(c, y, v * 0.985), g * z * v * 0.985]; }, 12, 1), HOLE);
  // Dark rooms behind the openings: engine bay and wheel box.
  k.put(patch((u, v) => { const x = lerp(H.x0 + 0.005, H.x1 - 0.005, u), a = lerp(-Math.PI / 2, Math.PI / 2, v), h = hatch(x) + 0.012, y0 = Math.max(bot(x) + 0.05, 0.62), y1 = over(x, hatch(x)) - 0.004; return [x, y1 - (y1 - y0) * Math.cos(a) ** 0.4, h * Math.sin(a)]; }, 10, 10, 0.6), HOLE); for (const x of [H.x0 + 0.005, H.x1 - 0.005]) k.put(patch((u, v) => [x, lerp(Math.max(bot(x) + 0.05, 0.62), over(x, hatch(x)) - 0.004, v), lerp(-1, 1, u) * hatch(x)], 1, 1), HOLE);
  k.put(patch((u, v) => { const x = lerp(BAY.x0, BAY.x1, u), a = lerp(-Math.PI / 2, Math.PI / 2, v), y0 = over(x, BAY.half, -1) + 0.003; return [x, y0 + (0.76 - 0.2 * smooth(0.3, 0.45, x) - y0) * Math.cos(a) ** 0.3, (BAY.half + 0.01) * Math.sin(a)]; }, 4, 10, 0.6), HOLE); for (const x of [BAY.x0, BAY.x1]) k.put(patch((u, v) => [x, lerp(bot(x) + 0.02, x > 0.3 ? 0.56 : 0.76, v), lerp(-1, 1, u) * BAY.half], 1, 1), HOLE);
  // Engine: two cylinders lying in the bay, seen when the hatch is open.
  fine.soft(0.26, 0.16, 0.2, 0.03, fin(0x3c4043, 0.5, 0.5), M(-0.98, 0.72, 0)); fine.both((g) => { for (let i = 0; i < 5; i++) fine.box(0.19, 0.006, 0.075, METAL, M(-0.98, 0.79 + i * 0.016, g * 0.055)); }); fine.pipe([V(-1.08, 0.78, 0.05), V(-1.3, 0.82, 0.07), V(-1.55, 0.8, 0.02)], 0.03, fin(0x6e5a4a, 0.5, 0.7));
  // Rubbing strip under the nose, tow hook, pitot, tail wheel in its fairing, aerial.
  k.put(patch((u, v) => { const x = lerp(1.75, 2.35, u), z = lerp(-0.035, 0.035, v); return [x, over(x, z, -1) - 0.012 * Math.sin(Math.PI * Math.min(1, 1.1 * u + 0.02)) - 0.001, z]; }, 8, 2, 0.5), INK); fine.box(0.05, 0.03, 0.03, METAL, M(1.5, bot(1.5) - 0.008, 0)); fine.rod(V(2.745, 0.66, 0), V(2.79, 0.66, 0), 0.007, METAL);
  { const T = G.tailwheel, r = 0.1; k.cyl(r, r, 0.055, TYRE, M(T.x, T.y + r, 0, Math.PI / 2), hi() ? 24 : 12); k.cyl(0.05, 0.05, 0.06, METAL, M(T.x, T.y + r, 0, Math.PI / 2), 12); const b = 0.8, s = (y: number) => clamp((b - y) / (b - 0.6), 0, 1); for (const g of [-1, 1]) k.put(patch((u, v) => { const y = lerp(b, 0.6, g > 0 ? v : 1 - v), a = u * Math.PI, half = lerp(0.075, 0.04, s(y)); return [T.x + 0.05 - lerp(0.36, 0.17, s(y)) * (0.5 - 0.5 * Math.cos(a)) + lerp(0.13, 0.08, s(y)), y, g * half * Math.sin(a) ** 0.7]; }, 12, 4, 0.8), GEL); }
  fine.put(slab([[0, 0], [0.09, 0], [0.05, 0.12], [0.015, 0.12]], 0.006, 0.002), GEL, M(-3.6, 1.075, 0));
}
const GLAZE = fin(0xffffff, 0.04);
/** Doors over the engine and under the wheel, about their outer edges. */
export function doors(): Record<'hatchL' | 'hatchR' | 'bayL' | 'bayR', Moving> {
  const lid = (g: number): Moving => { const e = (x: number): P3 => [x, over(x, hatch(x)), g * hatch(x)], a = e(H.x0 + 0.02), b = e(H.x1 - 0.02); return made((k) => { for (const [f, o] of [[GEL, 0], [PLATE, -0.008]] as const) { const at = (x: number, t: number): P3 => { const z = hatch(x) * t; return [x, over(x, z) + o, g * z]; }, nx = hi() ? 14 : 8, q = patch((u, v) => at(lerp(H.x0 + 0.004, H.x1 - 0.004, u), lerp(0.003, 1, g > 0 ? 1 - v : v)), nx, 4, 0); if (!o) polish(q, nx, 4, (u, v) => { const x = lerp(H.x0 + 0.004, H.x1 - 0.004, u), t = lerp(0.003, 0.97, g > 0 ? 1 - v : v), n = cross(sub(at(x + 0.01, t), at(x - 0.01, t)), sub(at(x, t + 0.02), at(x, t - 0.02))); return n[1] < 0 ? [-n[0], -n[1], -n[2]] : n; }); k.put(q, f); } }, a, b); };
  const flap = (g: number): Moving => { const e = (x: number): P3 => [x, over(x, BAY.half, -1), g * BAY.half]; return made((k) => { for (const [f, o] of [[GEL, 0], [PLATE, 0.008]] as const) k.put(patch((u, v) => { const x = lerp(BAY.x0 + 0.003, BAY.x1 - 0.003, u), z = lerp(0.002, BAY.half, g > 0 ? v : 1 - v); return [x, over(x, z, -1) + o, g * z]; }, 5, 3, 0.4), f); }, e(BAY.x0), e(BAY.x1)); };
  return { hatchL: lid(-1), hatchR: lid(1), bayL: flap(-1), bayR: flap(1) };
}

// ------------------------------------------------------------ wing
/** Laminar aerofoil: full to the middle, hollow towards the edge. `s` 1 upper, -1 lower side; as a share of the chord. */
const foil = (c: number, s: number, t: number, camber: number) => { const m = 0.43, q = clamp((c - m) / (1 - m), 0, 1), y = c < m ? Math.sqrt(Math.max(0, 1 - ((m - c) / m) ** 2.3)) : (1 - q ** 1.6) ** 1.25, k = 0.42; return s * y * t * 0.5 + camber * (c < k ? (2 * k * c - c * c) / (k * k) : (1 - 2 * k + 2 * k * c - c * c) / (1 - k) ** 2); };
/** Height of the chord line of the straight wing. */
export const chordline = (z: number) => W.y + Math.abs(z) * W.dihedral;
/** On the wing: share of the chord, side, distance out; `lift` stands off the skin. */
export function onWing(c: number, s: number, z: number, lift = 0): P3 {
  const a = Math.abs(z), [le, ch0] = G.plan(a), root = clamp((0.62 - a) / 0.3, 0, 1) ** 2, ch = ch0 + 0.1 * root, t = lerp(0.15, 0.125, a / HALF) * (1 + 0.35 * root), i = W.incidence - 0.022 * (a / HALF), h = foil(c, s, t, 0.032) * ch + s * lift, d = (0.3 - c) * ch; return [le - 0.3 * ch + d * Math.cos(i) - h * Math.sin(i), chordline(a) + d * Math.sin(i) + h * Math.cos(i), z];
}
/** Once round the leading edge: t from -1 (lower, at `cut`) by 0 to 1 (upper). */
const round = (t: number, cut: number): [c: number, s: number] => [cut * t * t, t < 0 ? -1 : 1];
function panel(k: Kit, f: Fin, g: number, z0: number, z1: number, cut: number, nz: number) {
  const n = hi() ? 28 : 14, at = (t: number, z: number) => { const [c, s] = round(t, cut); return onWing(c, s, g * z); }, uv = (u: number, v: number): [number, number] => [lerp(-1, 1, u), lerp(z0, z1, g > 0 ? 1 - v : v)];
  k.put(polish(patch((u, v) => at(...uv(u, v)), n, nz, 0), n, nz, (u, v) => { const [t, z] = uv(u, v), e = 0.02, tt = clamp(t, -1 + e, 1 - e), N = cross(sub(at(tt + e, z), at(tt - e, z)), sub(at(tt, Math.min(HALF, z + 0.02)), at(tt, Math.max(0, z - 0.02)))), m = at(t, z), mid = onWing(0.4, 0, g * z); return N[0] * (m[0] - mid[0]) + N[1] * (m[1] - mid[1]) < 0 ? [-N[0], -N[1], -N[2]] : N; }), f);
  if (cut < 1) k.put(patch((u, v) => { const z = g * lerp(z0, z1, u), a = onWing(cut, -1, z), b = onWing(cut, 1, z); return [a[0], lerp(a[1], b[1], v), z]; }, 1, 1), GAP);
}
/** Thin strip on the skin of the wing. */
const strip = (k: Kit, f: Fin, s: number, g: number, c0: number, c1: number, z0: number, z1: number, lift = 0.0012, nz = 6) => k.put(patch((u, v) => onWing(lerp(c0, c1, u), s, g * lerp(z0, z1, v), lift), Math.max(1, Math.round(Math.abs(c1 - c0) * 14)), nz, 0.8), f);
const OWNED = 8.2, TIP = 8.84;
export function wing(k: Kit, fine: Kit) {
  const A = G.aileron, cut = 1 - A.chord, B = G.brake, n = hi() ? 1 : 0.6, N = (q: number) => Math.max(1, Math.round(q * n)); for (const g of [-1, 1]) {
    panel(k, GEL, g, 0.24, 0.62, 1, N(4)); panel(k, GEL, g, 0.62, A.z0, 1, N(12)); panel(k, GEL, g, A.z0, OWNED, cut, N(9)); panel(k, OWN, g, OWNED, A.z1, cut, N(2)); panel(k, OWN, g, A.z1, TIP, 1, N(2));
    for (const [z, f] of [[A.z0, GEL], [A.z1, OWN]] as const) k.put(patch((u, v) => { const c = lerp(cut, 1, u), a = onWing(c, -1, g * z), b = onWing(c, 1, g * z); return [a[0], lerp(a[1], b[1], v), g * z]; }, 3, 1), f);
    winglet(k, g);
    // Lines: hinge, brake box, joint of the outer panel, tape at the root.
    strip(fine, GAP, 1, g, B.at - 0.02, B.at - 0.016, B.z0, B.z1); strip(fine, GAP, 1, g, B.at + 0.016, B.at + 0.02, B.z0, B.z1); for (const z of [B.z0, B.z1]) strip(fine, GAP, 1, g, B.at - 0.02, B.at + 0.02, z - 0.002, z + 0.002, 0.0012, 1);
    for (const s of [1, -1]) { strip(fine, GAP, s, g, cut - 0.004, cut + 0.004, A.z0, A.z1, 0.0012, 8); for (const z of [A.z0, 7.9]) strip(fine, GAP, s, g, z === A.z0 ? cut : 0.02, z === A.z0 ? 0.995 : cut, z - 0.0018, z + 0.0018, 0.0012, 1); }
    // The slot itself, dark, right under the cap of the brake; little horns that drive the ailerons; rubbing strip under the tip.
    strip(k, HOLE, 1, g, B.at - 0.016, B.at + 0.016, B.z0, B.z1, -0.0005); for (const z of [5.9, 7.5]) { const q = onWing(cut - 0.02, -1, g * z); fine.put(slab([[0.05, 0.01], [-0.09, 0.012], [-0.06, -0.022], [-0.01, -0.026]], 0.008, 0.003), GEL, M(q[0], q[1], q[2])); }
    { const q = onWing(0.4, -1, g * 8.7); k.soft(0.16, 0.03, 0.03, 0.012, INK, M(q[0], q[1] - 0.008, q[2])); }
  }
}
/** The tip bends up into a blade of its own. */
function winglet(k: Kit, g: number) {
  const R = 0.17, lean = 1.36, arc = R * lean, tall = W.winglet - R * (1 - Math.cos(lean)), len = arc + tall / Math.sin(lean), y0 = chordline(TIP), n = hi() ? 16 : 9, m = hi() ? 24 : 12;
  const at = (t: number, q: number): P3 => { const s = q * len, a = Math.min(s, arc) / R, over = Math.max(0, s - arc), z = R * Math.sin(a) + over * Math.cos(lean), y = R * (1 - Math.cos(a)) + over * Math.sin(lean), [le0, ch0] = G.plan(TIP), b = s / len, ch = ch0 * lerp(1, 0.4, b ** 0.8), le = le0 - 0.3 * b ** 1.15, end = Math.sqrt(Math.max(0, 1 - clamp((b - 0.95) / 0.05, 0, 1) ** 2)), c = t * t, h = foil(c, t < 0 ? -1 : 1, lerp(0.125, 0.09, b), lerp(0.032, 0.015, b)) * ch * Math.max(0.05, end), w = W.incidence - 0.022 - 0.0 * b, d = (0.3 - c) * ch; return [le - 0.3 * ch + d * Math.cos(w) - h * Math.sin(w) * Math.cos(a), y0 + y + (d * Math.sin(w) + h * Math.cos(w)) * Math.cos(a), g * (TIP + z - (d * Math.sin(w) + h) * Math.sin(a))]; };
  const uv = (u: number, v: number): [number, number] => [lerp(-1, 1, u), g > 0 ? 1 - v : v];
  k.put(polish(patch((u, v) => at(...uv(u, v)), m, n, 0), m, n, (u, v) => { const [t, q] = uv(u, v), e = 0.02, tt = clamp(t, -1 + e, 1 - e), Q = clamp(q, 0.01, 0.94), N = cross(sub(at(tt + e, Q), at(tt - e, Q)), sub(at(tt, Q + 0.01), at(tt, Q - 0.01))); return g > 0 ? [-N[0], -N[1], -N[2]] : N; }), OWN);
}
/** Ailerons in the axes of the body, because the wing they hang on bends; hinge line of each with it. */
export function ailerons(): { g: THREE.BufferGeometry; at: THREE.Vector3; axis: THREE.Vector3 }[] {
  const A = G.aileron, c0 = 1 - A.chord, line = (z: number): P3 => { const u = onWing(c0, 1, z), l = onWing(c0, -1, z); return [u[0] - 0.004, lerp(l[1], u[1], 0.75), z]; };
  return [-1, 1].map((g) => { const k = new Kit(), nose = 0.014; for (const [z0, z1, f] of [[A.z0 + 0.006, OWNED, GEL], [OWNED, A.z1 - 0.006, OWN]] as const) {
    const nz = Math.max(2, Math.round((z1 - z0) * (hi() ? 3 : 1.6))), z = (v: number) => lerp(z0, z1, v); for (const s of [1, -1]) k.put(patch((u, v) => onWing(lerp(c0 + nose, 1, u), s, g * z((s > 0) === (g > 0) ? v : 1 - v)), 5, nz, 0.5), f);
    k.put(patch((u, v) => { const q = g * z(g > 0 ? 1 - u : u), a = onWing(c0 + nose, -1, q), b = onWing(c0 + nose, 1, q); return [lerp(a[0], b[0], v) + 0.012 * Math.sin(v * Math.PI), lerp(a[1], b[1], v), q]; }, nz, 4, 0.7), f); }
    for (const z of [A.z0 + 0.006, A.z1 - 0.006]) k.put(patch((u, v) => { const c = lerp(c0 + nose, 1, u), a = onWing(c, -1, g * z), b = onWing(c, 1, g * z); return [a[0], lerp(a[1], b[1], v), g * z]; }, 3, 1), z > 7 ? OWN : GEL);
    const a = line(-A.z0 * -g), b = line(A.z1 * g); return { g: k.build(), at: V(...a), axis: (g > 0 ? V(...b).sub(V(...a)) : V(...a).sub(V(...b))).normalize() }; });
}
/** The two plates of the airbrakes on both wings, one over the other; pushed down they lie in the wing. The upper carries the cap that closes the slot. */
export function brakes(): THREE.BufferGeometry[] {
  const B = G.brake, h = B.high / 2; return [1, 0].map((upper) => { const k = new Kit(); k.both((g) => { const x = upper ? 0.004 : -0.004, foot = (z: number) => onWing(B.at, 1, g * z), w = upper ? 0 : -0.02;
    for (const e of [-0.0025, 0.0025]) k.put(patch((u, v) => { const z = lerp(B.z0 + 0.01, B.z1 - 0.01, u), p = foot(z); return [p[0] + x + e, p[1] - h * v + w, p[2]]; }, 10, 1), upper ? PLATE : METAL); if (!upper) return;
    // Holes let the air through and keep her quiet.
    for (let i = 0; i < (hi() ? 18 : 9); i++) { const z = lerp(B.z0 + 0.08, B.z1 - 0.08, i / (hi() ? 17 : 8)), p = foot(z); for (const e of [-0.0035, 0.0035]) k.put(new THREE.CircleGeometry(0.018, hi() ? 14 : 8).rotateY((Math.sign(e) * Math.PI) / 2), HOLE, M(p[0] + x + e, p[1] - h * 0.5, p[2])); }
    strip(k, GEL, 1, g, B.at - 0.0155, B.at + 0.0155, B.z0 + 0.003, B.z1 - 0.003, 0.0006, 8); }); return k.build(); });
}

// ------------------------------------------------------------ tail
const T = G.tailplane, F = G.fin;
/** Tailplane: a slight sweep, thin round tips. */
export function onTail(c: number, s: number, z: number): P3 { const a = Math.min(1, Math.abs(z) / T.half), e = Math.sqrt(Math.max(0, 1 - clamp((a - 0.94) / 0.06, 0, 1) ** 2)), ch = lerp(T.chord, T.tip, a), te = T.le - T.chord + 0.05 * a, c2 = lerp(0.5, c, Math.max(0.2, e)); return [te + (1 - c2) * ch, T.y + foil(c2, s, 0.11, 0) * ch * Math.max(0.05, e), z]; }
const finLE = (y: number) => { const v = clamp((y - F.y0) / (F.y1 - F.y0), 0, 1); return lerp(F.root, F.le, v ** 0.85) + 0.3 * clamp(0.32 - v, 0, 1) ** 2 * 3; };
function onFin(c: number, s: number, y: number): P3 { const le = finLE(y), ch = le - F.tail + 0.06 * (1 - (y - F.y0) / (F.y1 - F.y0)); return [le - c * ch, y, s * Math.abs(foil(c, 1, 0.125, 0)) * ch]; }
const rudderTE = (y: number) => F.tail + 0.05 * clamp((y - F.y0) / (F.y1 - F.y0), 0, 1) - 0.0 * y + 0.16 * clamp((0.93 - y) / 0.13, 0, 1) ** 2;
export function tail(k: Kit, fine: Kit) {
  const n = hi() ? 26 : 14, tc = 1 - T.elevator, nz = hi() ? 26 : 14, tilt = (f: (t: number, q: number) => P3, t: number, q: number, up: (N: P3, m: P3) => boolean, e = 0.02): P3 => { const tt = clamp(t, -1 + e, 1 - e), N = cross(sub(f(tt + e, q), f(tt - e, q)), sub(f(tt, q + 0.01), f(tt, q - 0.01))); return up(N, f(t, q)) ? N : [-N[0], -N[1], -N[2]]; };
  const tp = (t: number, z: number) => onTail(tc * t * t, t < 0 ? -1 : 1, z), span = (v: number) => T.half * Math.sin((2 * v - 1) * Math.PI / 2);
  k.put(polish(patch((u, v) => tp(lerp(-1, 1, u), span(1 - v)), n, nz, 0), n, nz, (u, v) => { const z = clamp(span(1 - v), -T.half + 0.1, T.half - 0.1), t = lerp(-1, 1, u); return tilt(tp, t, z, (N) => (t === 0 ? N[0] > 0 : N[1] * t > 0)); }), GEL); k.put(patch((u, v) => { const z = lerp(-T.half + 0.02, T.half - 0.02, u), a = onTail(tc, -1, z), b = onTail(tc, 1, z); return [a[0], lerp(a[1], b[1], v), z]; }, 8, 1), GAP);
  // Fin up to the hinge of the rudder, a fairing under the tailplane.
  const cut = (y: number) => clamp((finLE(y) - F.hinge) / (finLE(y) - onFin(1, 1, y)[0]), 0.1, 1), fp = (t: number, y: number) => onFin(cut(y) * t * t, t < 0 ? -1 : 1, y), Y0 = F.y0 + 0.04, ys = (v: number) => lerp(Y0, F.y1 + 0.005, v);
  k.put(polish(patch((u, v) => fp(lerp(-1, 1, u), ys(v)), n, 12, 0), n, 12, (u, v) => { const t = lerp(-1, 1, u); return tilt(fp, t, ys(v), (N) => (t === 0 ? N[0] > 0 : N[2] * t > 0)); }), GEL); k.put(patch((u, v) => { const y = ys(u), a = onFin(cut(y), -1, y), b = onFin(cut(y), 1, y); return [a[0], y, lerp(a[2], b[2], v)]; }, 6, 1), GAP);
  k.put(new THREE.SphereGeometry(1, hi() ? 24 : 12, hi() ? 14 : 8).scale(0.36, 0.05, 0.06), GEL, M(-5.12, F.y1 - 0.004, 0)); fine.rod(V(-4.82, 1.55, 0), V(-4.7, 1.55, 0), 0.006, METAL);
}
export function controls(): Record<'elevator' | 'rudder', Moving> {
  const tc = 1 - T.elevator, hx = onTail(tc, 1, 0)[0], n = hi() ? 6 : 4, nz = hi() ? 20 : 10;
  return {
    elevator: made((k) => { for (const s of [1, -1]) k.put(patch((u, v) => onTail(lerp(tc + 0.02, 1, u), s, T.half * 0.995 * Math.sin((2 * (s > 0 ? v : 1 - v) - 1) * Math.PI / 2)), n, nz, 0.6), GEL); k.put(patch((u, v) => { const z = lerp(T.half * 0.97, -T.half * 0.97, u), a = onTail(tc + 0.02, -1, z), b = onTail(tc + 0.02, 1, z); return [a[0] + 0.008 * Math.sin(v * Math.PI), lerp(a[1], b[1], v), z]; }, 8, 4, 0.8), GEL); }, [hx, T.y, 0], [hx, T.y, 1]),
    rudder: made((k) => { const y0 = 0.8, y1 = F.y1 - 0.02, R = F.hinge - 0.008, half = (y: number) => Math.min(0.062, Math.max(onFin(clamp((finLE(y) - R) / (finLE(y) - F.tail), 0, 1), 1, Math.max(y, F.y0))[2], 0.03)); const split = 1.5, piece = (a: number, b: number, f: Fin) => { for (const s of [1, -1]) k.put(patch((u, v) => { const y = lerp(a, b, s > 0 ? 1 - v : v), te = rudderTE(y), q = 0.5 * u; return [lerp(R, te, u), y, s * half(y) * ((1 - u) * (1 + 0.35 * u)) * (1 - 0.0 * q)]; }, n, 8, 0.6), f); k.put(patch((u, v) => { const y = lerp(a, b, u), e = lerp(-Math.PI / 2, Math.PI / 2, v); return [R + 0.02 * Math.cos(e), y, half(y) * Math.sin(e)]; }, 6, 6, 0.8), f); }; piece(y0, split, GEL); piece(split, y1, OWN); for (const y of [y0, y1]) k.put(patch((u, v) => [lerp(R, rudderTE(y), u), y, lerp(-1, 1, v) * half(y) * (1 - u) * (1 + 0.35 * u)], 4, 1), GEL); }, [F.hinge, 0.8, 0], [F.hinge, 1.9, 0]),
  };
}

// ------------------------------------------------------------ engine and wheel
/** The pylon as it stands upright, about its foot. */
export function pylon(): THREE.BufferGeometry {
  const k = new Kit(), L = G.pylon.long, mast: [number, number][] = Array.from({ length: 15 }, (_, i) => { const e = (i / 14) * Math.PI * 2, c = Math.cos(e); return [0.055 * c - (c < 0 ? 0.03 * c * c : 0), 0.024 * Math.sin(e)]; }), DARK = fin(0x2a2d30, 0.55, 0.2);
  // Mast with the belt inside, front struts, head with the bearing, radiator halfway up behind, hoses.
  k.put(patch((u, v) => { const [x, z] = mast[Math.round((1 - v) * 14)], y = lerp(-0.02, L - 0.03, u), s = lerp(1.25, 1, u); return [x * s, y, z * s]; }, 4, 14, 0.7), GEL); k.rod(V(0.16, -0.06, 0), V(0.035, L * 0.58, 0), 0.013, METAL); k.cyl(0.05, 0.05, 0.075, DARK, M(0, 0, 0, Math.PI / 2), 18);
  k.cyl(0.062, 0.062, 0.15, DARK, M(0.01, L, 0, 0, 0, Math.PI / 2), hi() ? 24 : 12); k.put(new THREE.SphereGeometry(0.062, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.7, 1), GEL, M(-0.065, L, 0, 0, 0, Math.PI / 2));
  k.soft(0.05, 0.3, 0.17, 0.012, INK, M(-0.105, L * 0.46, 0)); for (let i = 0; i < 9; i++) k.box(0.004, 0.27, 0.004, METAL, M(-0.131, L * 0.46, -0.068 + i * 0.017)); k.both((g) => k.pipe([V(-0.1, L * 0.34, g * 0.05), V(-0.06, L * 0.2, g * 0.045), V(-0.02, 0.05, g * 0.03)], 0.012, INK)); return k.build();
}
/** Two blades about their own axis, upright; the hub bolts to the front of the pylon. */
export const HUB = 0.115;
export function propeller(): THREE.BufferGeometry {
  const k = new Kit(), R = G.pylon.r, n = hi() ? 16 : 9; for (const b of [1, -1]) for (const [r0, r1, tip] of [[0.05, R - 0.08, 0], [R - 0.08, R, 1]] as const) for (const s of [1, -1]) k.put(patch((u, v) => {
    const r = lerp(r0, r1, u), c = s > 0 ? v : 1 - v, tw = lerp(0.95, 0.24, clamp((r - 0.08) / (R - 0.1), 0, 1) ** 0.65), ch = lerp(0.06, 0.125, smooth(0.05, 0.3, r)) * lerp(1, 0.55, clamp((r - 0.3) / (R - 0.3), 0, 1)) * Math.sqrt(Math.max(0.03, 1 - clamp((r - R + 0.05) / 0.05, 0, 1) ** 2)), th = lerp(0.05, 0.006, clamp((r - 0.05) / 0.5, 0, 1) ** 0.6), e = (c - 0.45) * ch, w = s * th * 0.5 * Math.sqrt(Math.max(0, 1 - (2 * c - 1) ** 2)); return [e * Math.sin(tw) + w * Math.cos(tw), b * r, -b * (e * Math.cos(tw) - w * Math.sin(tw))]; }, Math.max(3, Math.round(n * (tip ? 0.3 : 1))), 8, 0.8), tip ? fin(0xe8e9e6, 0.4) : fin(0x1c1e21, 0.45));
  k.cyl(0.062, 0.062, 0.06, METAL, M(0, 0, 0, 0, 0, Math.PI / 2), 16); for (let i = 0; i < 6; i++) k.cyl(0.007, 0.007, 0.012, INK, M(0.034, 0.04 * Math.cos(i * 1.047), 0.04 * Math.sin(i * 1.047), 0, 0, Math.PI / 2), 6); return k.build();
}
/** Legs and brake of the main wheel, and the wheel about its axle. */
export function gear(): { legs: THREE.BufferGeometry; wheel: THREE.BufferGeometry } {
  const a = new Kit(), w = new Kit(), r = G.wheel.r, x = G.wheel.x, prof: [number, number][] = []; for (let i = 0; i <= 12; i++) { const e = lerp(-1.25, 1.25, i / 12) * 1.2; prof.push([r - 0.062 + 0.062 * Math.cos(e), 0.068 * Math.sin(e) / Math.sin(1.5)]); } const m = hi() ? 40 : 20;
  w.put(patch((u, v) => { const [q, z] = prof[Math.round(v * 12)], e = u * Math.PI * 2; return [q * Math.cos(e), q * Math.sin(e), z]; }, m, 12, 0.9), TYRE); w.both((g) => { w.cyl(0.105, 0.1, 0.012, fin(0xe4e6e6, 0.35, 0.3), M(0, 0, g * 0.045, Math.PI / 2), m >> 1); for (let i = 0; i < 5; i++) w.cyl(0.018, 0.018, 0.014, HOLE, M(0.06 * Math.cos(i * 1.257), 0.06 * Math.sin(i * 1.257), g * 0.0455, Math.PI / 2), 8); w.cyl(0.02, 0.02, 0.16, METAL, M(0, 0, 0, Math.PI / 2), 10); });
  a.both((g) => { a.rod(V(x, r, g * 0.085), V(x - 0.02, r + 0.42, g * 0.095), 0.014, METAL); a.rod(V(x, r, g * 0.085), V(x + 0.2, r + 0.36, g * 0.095), 0.012, METAL); }); a.rod(V(x + 0.09, r + 0.2, -0.09), V(x + 0.09, r + 0.2, 0.09), 0.011, METAL); return { legs: a.build(), wheel: w.build() };
}
/** Lamps, for those who fly late: wing tips, tail, a flashing one on the fin. */
export const LAMPS = { tip: onWing(0.02, 1, TIP - 0.02), tail: [rudderTE(1.4) - 0.01, 1.4, 0] as P3, strobe: [-5.05, T.y + 0.05, 0] as P3 };
