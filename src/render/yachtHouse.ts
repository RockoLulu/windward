import * as THREE from 'three';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { YACHT as Y } from '../sim/motorHulls.ts';
import { quality } from './assets.ts';
import { V } from './boatParts.ts';
import { COURTESY, DARKGLASS, DECKING, GEL, GELS, INK, INOX, INOXS, MATT, NONSKID, OWN } from './yachtHull.ts';
import { Kit, LAMP, M, SCREEN, SEWN, WOODEN, fin, patch, plate, rounded, skin, slab, type Fin, type P3 } from './motorKit.ts';

/** Saloon, flybridge and arch: walls are rings round the front of the house, port aft over the nose to starboard aft. */
export const LEATHER = fin(0xe9e3d6, 0.62, 0, SEWN), PIPING = fin(0x5b4a3c, 0.6, 0, SEWN), SMOKED = fin(0x24282c, 0.55, 0, SEWN), PAD = fin(0xd8d2c5, 0.8, 0, SEWN);
interface Ring { /** Half width of the straight sides, where they start to curve in, how far the nose comes, roundness, aft end. */ w: number; k: number; f: number; p: number; a: number; /** Height along the boat. */ y: number | ((x: number) => number); /** Narrower towards the aft end. */ t?: number }
const point = (r: Ring, t: number): P3 => { const u = Math.abs(t), g = Math.sign(t) || 1; let x: number, z: number; if (u > 0.5) { const q = (u - 0.5) / 0.5; x = lerp(r.k, r.a, q); z = r.w - (r.t ?? 0) * q; } else { const a = u * Math.PI, e = 2 / r.p; x = r.k + (r.f - r.k) * Math.cos(a) ** e; z = r.w * Math.sin(a) ** e; } return [x, typeof r.y === 'number' ? r.y : r.y(x), g * z]; };
const between = (a: Ring, b: Ring, v: number): Ring => ({ w: lerp(a.w, b.w, v), k: lerp(a.k, b.k, v), f: lerp(a.f, b.f, v), p: lerp(a.p, b.p, v), a: lerp(a.a, b.a, v), t: lerp(a.t ?? 0, b.t ?? 0, v), y: (x) => { const h = (r: Ring) => (typeof r.y === 'number' ? r.y : r.y(x)); return lerp(h(a), h(b), v); } });
/** Points round the nose, closer together where it bends. */
const steps = () => { const n = quality.high ? 44 : 26, o: number[] = []; for (let i = -n; i <= n; i++) { const u = Math.abs(i) / n; o.push(Math.sign(i) * (u < 0.7 ? (u / 0.7) * 0.5 : lerp(0.5, 1, (u - 0.7) / 0.3))); } return o; };
const wall = (rings: Ring[], ts = steps()) => skin(rings.map((r) => ts.map((t) => point(r, t))), 0.55);

const H = Y.saloon, F = Y.fly, belt = (x: number) => 2.44 + 0.55 * smooth(-7, 5.2, x) ** 1.25;
const BASE: Ring = { w: H.half, k: 2.2, f: 5.35, p: 2.3, a: H.x0, y: (x) => Y.deck(x) - 0.06 }, BELT: Ring = { w: H.half - 0.03, k: 2.3, f: 4.85, p: 2.35, a: H.x0, y: belt }, EAVE: Ring = { w: H.half - 0.15, k: 0.3, f: 2.25, p: 2.5, a: H.x0, y: 3.84 };

export function house(k: Kit, glass: Kit) {
  const hi = quality.high, ts = steps();
  k.put(wall([BASE, { ...between(BASE, BELT, 0.9), w: H.half + 0.005 }, BELT, { ...BELT, w: BELT.w - 0.05, f: BELT.f - 0.07, y: (x) => belt(x) + 0.012 }]), GEL);
  // One band of glass from the aft end right round the front; black where it is glued to the frame.
  const inset = (v: number): Ring => { const r = between(BELT, EAVE, v); return { ...r, w: r.w - 0.045, f: r.f - 0.05 }; }; glass.put(wall([inset(0), inset(0.5), inset(1)]), GLAZE);
  const frit = (t0: number, t1: number, lean = 0, v0 = 0, v1 = 1, f: Fin = INK, out = 0.006) => k.put(patch((u, v) => { const r = inset(lerp(v0, v1, v)); return point({ ...r, w: r.w + out, f: r.f + out }, lerp(t0, t1, u) + lean * v); }, 3, 4, 0), f);
  k.put(wall([{ ...inset(0), w: inset(0).w + 0.005, f: inset(0).f + 0.005 }, { ...inset(0.07), w: inset(0.07).w + 0.005, f: inset(0.07).f + 0.005 }], ts), INK); k.put(wall([{ ...inset(0.9), w: inset(0.9).w + 0.005, f: inset(0.9).f + 0.005 }, { ...inset(1), w: inset(1).w + 0.005, f: inset(1).f + 0.005 }], ts), INK);
  for (const g of [-1, 1]) { for (const t of [0.17, 0.47]) frit(g * (t - 0.006), g * (t + 0.006)); for (const t of [0.62, 0.8]) frit(g * (t - 0.0035), g * (t + 0.0035), g * 0.012); frit(g * 0.965, g, 0, 0, 1);
    // Slanted white pillar that seems to carry the flybridge.
    k.put(patch((u, v) => { const x = lerp(-2.75, -3.75, v) + lerp(-0.42, 0.42, u) * (1 + 0.35 * (2 * v - 1) ** 2), r = between(BELT, EAVE, v); return [x, lerp(belt(x) - 0.04, 3.9, v), g * (r.w + 0.03 + 0.03 * Math.sin(Math.PI * u))]; }, hi ? 8 : 4, hi ? 10 : 5, 0), GEL); }
  // Wipers, parked.
  for (const z of [-0.75, 0.75]) { const a = point(BELT, 0.12 * Math.sign(z)); k.rod(V(a[0] + 0.03, a[1] + 0.05, z), V(a[0] - 0.62, a[1] + 0.31, z * 0.5), 0.011, MATT); k.rod(V(a[0] - 0.35, a[1] + 0.2, z * 0.06), V(a[0] - 0.85, a[1] + 0.42, z * 0.94), 0.008, MATT); k.cyl(0.03, 0.03, 0.05, MATT, M(a[0] + 0.02, a[1] + 0.03, z)); }
  aftWall(k, glass); trunk(k);
}
/** Glass itself takes its colour from its own material. */
const GLAZE = fin(0xffffff, 0.05);

/** Sliding doors onto the aft deck, framed in steel. */
function aftWall(k: Kit, glass: Kit) {
  const x = H.x0, y0 = Y.aft.y, y1 = 3.84, w = H.half - 0.12; for (const g of [-1, 1]) k.box(0.1, y1 - y0, 0.42, GEL, M(x, (y0 + y1) / 2, g * (w - 0.12))); k.box(0.1, 0.16, 2 * w, GEL, M(x, y1 - 0.08, 0)); glass.box(0.012, y1 - y0 - 0.16, 2 * w - 0.7, GLAZE, M(x, (y0 + y1) / 2 - 0.08, 0));
  for (const z of [-w + 0.36, -0.62, 0.62, w - 0.36]) k.box(0.05, y1 - y0 - 0.16, 0.045, INOX, M(x - 0.01, (y0 + y1) / 2 - 0.08, z)); for (const y of [y0 + 0.02, y1 - 0.18]) k.box(0.05, 0.04, 2 * w - 0.7, INOX, M(x - 0.01, y, 0)); k.rod(V(x - 0.06, 2.45, 0.52), V(x - 0.06, 2.85, 0.52), 0.012, INOX);
}
/** Coachroof ahead of the windscreen, with the lounge on it. */
function trunk(k: Kit) {
  const hi = quality.high, U = Y.lounge, top = (x: number) => 3.06 + 0.02 * Math.sin((x - 5) * 0.8), ring = (w: number, f: number, y: Ring['y']): Ring => ({ w, k: 7.3, f, p: 2.6, a: 4.1, y });
  k.put(wall([ring(1.98, 9.35, (x) => Y.deck(x) - 0.05), ring(1.93, 9.25, (x) => lerp(Y.deck(x), top(x), 0.82)), ring(1.87, 9.16, (x) => top(x)), ring(1.5, 8.8, (x) => top(x) + 0.025), ring(0.02, 8.0, (x) => top(x) + 0.03)]), GEL);
  // Sun bed for three with raised head ends, a low table let into the middle.
  k.put(plate(rounded(U.x0 - 0.12, U.x1 + 0.1, -U.half - 0.1, U.half + 0.1, 0.3), 3.05, 3.1, 0.02), GELS); for (const z of [-0.9, 0, 0.9]) { k.soft(2.1, 0.11, 0.86, 0.05, PAD, M(7.25, U.y - 0.045, z)); k.soft(0.86, 0.11, 0.86, 0.05, PAD, M(5.8, U.y + 0.0, z, 0, 0, -0.16)); k.soft(0.5, 0.12, 0.8, 0.06, PAD, M(5.42, U.y + 0.2, z, 0, 0, -0.95)); k.soft(0.16, 0.1, 0.5, 0.05, SMOKED, M(5.5, U.y + 0.3, z, 0, 0, -0.95)); }
  for (const g of [-1, 1]) { k.pipe([V(5.2, 3.1, g * 1.5), V(5.25, 3.32, g * 1.52), V(6.6, 3.34, g * 1.52), V(7.9, 3.3, g * 1.5), V(8.0, 3.08, g * 1.48)], 0.013, INOX); k.cyl(0.05, 0.045, 0.02, INOX, M(6.95, 3.11, g * 0.45)); k.cyl(0.036, 0.036, 0.004, MATT, M(6.95, 3.121, g * 0.45), 12); }
  // Skylights of the cabins below.
  for (const [x, z, a] of [[8.55, 0, 0.34], [4.75, 0.95, 0.24], [4.75, -0.95, 0.24]] as const) { const m = M(x, top(x) + 0.035, z, 0, 0, x > 8 ? -0.05 : 0); k.put(plate(rounded(-a, a, -a, a, 0.07), 0, 0.03, 0.01), INOXS, m); k.put(plate(rounded(-a + 0.03, a - 0.03, -a + 0.03, a - 0.03, 0.05), 0.01, 0.038, 0.004), DARKGLASS, m); } void hi;
}

/** Everything one sees through the glass: a floor, sofas, a table laid for six, the galley and the inside helm. */
export function interior(k: Kit) {
  const y = H.floor, dim = 0.62, W = (f: Fin): Fin => ({ ...f, a: dim }), WALNUT = W(fin(0x5a3a24, 0.3, 0, WOODEN)), OAK = W(fin(0x9c7a55, 0.35, 0, WOODEN)), CREAM = W(LEATHER), STONE = W(fin(0xd9d5cc, 0.15)), CEIL = W(fin(0xe8e4da, 0.7)), WARM: Fin = fin(0xffc98a, 0.5, 0, LAMP), rug = W(fin(0xbdb3a2, 0.95));
  { const lin = (w: number, f: number, y: Ring['y']): Ring => ({ w, k: 2.2, f, p: 2.3, a: H.x0 + 0.06, y }); k.put(wall([lin(2.17, 4.55, y), lin(2.17, 4.62, (x) => belt(x) - 0.03)]), CREAM); }
  k.put(patch((u, v) => { const x = lerp(H.x0, 4.3, u); return [x, y, lerp(-1, 1, v) * (x > 2.2 ? 2.15 * Math.sqrt(1 - ((x - 2.2) / 2.4) ** 2) : 2.15)]; }, 14, 4), OAK); k.put(patch((u, v) => { const x = lerp(H.x0, 2.1, u); return [x, 3.8, lerp(1, -1, v) * (x > 0.4 ? 2.0 * Math.sqrt(Math.max(0, 1 - ((x - 0.4) / 1.85) ** 2.4)) : 2.05)]; }, 12, 2), CEIL);
  for (const z of [-1.1, 1.1]) k.box(5.6, 0.02, 0.05, WARM, M(-3.2, 3.785, z)); k.box(2.6, 0.012, 1.9, rug, M(-4.55, y + 0.006, 0.75));
  // Sofa to starboard, armchairs, low table, lamps.
  const seat = (x: number, z: number, w: number, d: number, back: [number, number, number, number]) => { k.soft(w, 0.24, d, 0.06, CREAM, M(x, y + 0.31, z)); k.box(w - 0.06, 0.18, d - 0.06, WALNUT, M(x, y + 0.1, z)); k.soft(back[2], 0.42, back[3], 0.07, CREAM, M(x + back[0], y + 0.55, z + back[1])); };
  seat(-4.6, 1.66, 2.5, 0.78, [0, 0.3, 2.5, 0.2]); seat(-5.6, 0.9, 0.75, 0.8, [-0.3, 0, 0.18, 0.8]); for (const [x, z] of [[-4.2, 1.8], [-5.1, 1.78], [-3.6, 1.78]]) k.soft(0.4, 0.36, 0.14, 0.06, W(PIPING), M(x, y + 0.62, z, -0.25)); k.put(plate(rounded(-4.95, -3.95, 0.5, 1.02, 0.12), y + 0.36, y + 0.41, 0.01), WALNUT); k.cyl(0.05, 0.05, 0.36, W(INOX), M(-4.45, y + 0.18, 0.76));
  // Table for six to port.
  k.put(plate(rounded(-4.9, -3.1, -1.6, -0.75, 0.16), y + 0.7, y + 0.75, 0.015), WALNUT); for (const x of [-4.4, -3.6]) k.cyl(0.07, 0.1, 0.7, W(INOX), M(x, y + 0.35, -1.17)); for (const x of [-4.55, -4, -3.45]) for (const g of [-1, 1]) { const z = -1.17 + g * 0.62; k.soft(0.42, 0.08, 0.42, 0.03, CREAM, M(x, y + 0.46, z)); k.soft(0.42, 0.46, 0.06, 0.03, CREAM, M(x, y + 0.72, z + g * 0.2)); for (const a of [-0.17, 0.17]) k.rod(V(x + a, y, z - 0.17), V(x + a, y + 0.44, z - 0.17), 0.012, W(INOX), 0.012, 4); k.cyl(0.13, 0.13, 0.008, W(GEL), M(x, y + 0.756, -1.17 + g * 0.26), 12); k.cyl(0.028, 0.02, 0.1, W(INOX), M(x + 0.17, y + 0.8, -1.17 + g * 0.2), 8); }
  for (const x of [-4.4, -4, -3.6]) { k.rod(V(x, 3.8, -1.17), V(x, 3.2, -1.17), 0.004, W(MATT), 0.004, 4); k.ball(0.07, WARM, M(x, 3.14, -1.17)); }
  // Galley across the boat, tall unit, inside helm with two chairs.
  k.box(1.8, 0.9, 0.62, WALNUT, M(-1.15, y + 0.45, -1.72)); k.box(1.84, 0.04, 0.66, STONE, M(-1.15, y + 0.92, -1.72)); k.box(1.5, 0.9, 0.55, WALNUT, M(-1.3, y + 0.45, -0.55)); k.box(1.56, 0.05, 0.62, STONE, M(-1.3, y + 0.93, -0.55)); k.pipe([V(-1.5, y + 0.95, -1.9), V(-1.5, y + 1.25, -1.9), V(-1.5, y + 1.27, -1.72), V(-1.5, y + 1.18, -1.68)], 0.012, W(INOX)); k.box(0.7, 1.75, 0.6, WALNUT, M(-2.42, y + 0.87, 1.72)); k.box(0.5, 1.0, 0.012, WARM, M(-1.6, y + 1.2, 1.98));
  k.put(slab([[2.0, y], [2.9, y], [3.4, 2.55], [3.6, 2.9], [2.5, 2.86], [2.05, 2.62]], 1.9, 0.05), W(fin(0x24211f, 0.6, 0, SEWN))); k.box(0.5, 0.3, 1.5, { ...MATT, a: dim }, M(2.42, 2.85, 0.85, 0, 0, 0.5)); for (const z of [0.5, 1.2]) k.put(plane(0.46, 0.27), SCREENS, M(2.3, 2.93, z, 0, 0, 0.5)); k.put(new THREE.TorusGeometry(0.19, 0.016, 6, 20), W(MATT), M(1.98, 2.62, 0.85, 0, Math.PI / 2, 0.5));
  for (const z of [0.5, 1.2]) { k.cyl(0.05, 0.05, 0.5, W(INOX), M(1.2, y + 0.25, z)); k.soft(0.5, 0.14, 0.52, 0.05, CREAM, M(1.2, y + 0.58, z)); k.soft(0.14, 0.66, 0.5, 0.05, CREAM, M(0.95, y + 0.95, z, 0, 0, 0.12)); }
  // Curtains gathered at the pillars.
  for (const g of [-1, 1]) for (const x of [-5.95, -2.2, 0.2]) for (let i = 0; i < 5; i++) k.cyl(0.035, 0.03, 1.25, W(fin(0xe6dfd0, 0.9)), M(x + i * 0.055, 3.18, g * (1.98 - 0.02 * (i % 2))), 6);
}
export const SCREENS = fin(0xffffff, 0.14, 0, SCREEN);
/** Screen lying on its back, bottom edge aft; its picture is upright for whoever stands abaft it. */
export function plane(w: number, h: number) { const g = new THREE.PlaneGeometry(w, h).rotateZ(-Math.PI / 2).rotateX(-Math.PI / 2); g.userData.metric = true; return g; }

/** Flybridge: the moulding with its eyebrow over the windscreen, coaming, floor with the stair well, low screen, console. */
export function flybridge(k: Kit, glass: Kit) {
  const hi = quality.high, a = F.x0, fall = (x: number) => smooth(-4.6, -8.9, x), cope = (x: number) => F.coaming - 0.34 * fall(x) - 0.2 * smooth(-1.5, 2.4, x), R = (w: number, f: number, y: Ring['y'], t = 0): Ring => ({ w, k: 0.5, f, p: 2.55, a, y, t });
  const under = 3.86, lip = (x: number) => 3.96 + 0.08 * smooth(-2, 3.4, x); k.put(wall([R(2.06, 2.16, under - 0.01), R(2.36, 3.3, (x) => under + 0.09 * smooth(-2, 3.4, x)), R(2.44, 3.52, lip), R(2.45, 3.5, (x) => lip(x) + 0.05), R(2.41, 3.1, (x) => lerp(lip(x), cope(x), 0.36)), R(2.35, 2.68, (x) => lerp(lip(x), cope(x), 0.8)), R(2.31, 2.54, cope), R(2.27, 2.47, (x) => cope(x) + 0.03), R(2.2, 2.38, (x) => cope(x) + 0.02), R(2.17, 2.33, (x) => cope(x) - 0.04), R(2.15, 2.28, F.y)]), GEL);
  // Shadow gap and a line of colour along the moulding.
  { const lo = R(2.45, 3.5, (x) => lip(x) + 0.05), up = R(2.41, 3.1, (x) => lerp(lip(x), cope(x), 0.36)), on = (v: number) => { const r = between(lo, up, v); return { ...r, w: r.w + 0.006, f: r.f + 0.012 }; }; k.put(wall([on(0.42), on(0.82)]), OWN); }
  // Ceiling over the aft deck, with lamps; edge at the aft end.
  const st = Y.stairs, hole = st.z1 + 0.06; k.put(patch((u, v) => [lerp(a, H.x0 + 0.06, u), under, lerp(2.36, hole, v)], 5, 5), GELS); k.put(patch((u, v) => [lerp(st.x1 + 0.1, H.x0 + 0.06, u), under, lerp(hole, -2.36, v)], 1, 3), GELS); k.box(0.05, F.y - under, 2.3 - hole, GEL, M(a, (F.y + under) / 2, (2.3 + hole) / 2)); k.box(st.x1 - a + 0.1, F.y - under, 0.04, GEL, M((st.x1 + a) / 2 + 0.05, (F.y + under) / 2, hole)); k.box(0.04, F.y - under, 0.8, GEL, M(st.x1 + 0.1, (F.y + under) / 2, -1.86));
  for (const x of [-6.95, -7.75, -8.5]) for (const z of [-0.6, 0.6, 1.75]) k.cyl(0.05, 0.05, 0.012, COURTESY, M(x, under - 0.006, z), 10);
  // Floor: planked, but for the well of the stairs.
  const floor = (x0: number, x1: number, z0: number, z1: number, n: number) => k.put(patch((u, v) => { const x = lerp(x0, x1, u), lim = x > 0.5 ? 2.15 * Math.max(0, 1 - ((x - 0.5) / 1.78) ** 2.55) ** (1 / 2.55) : 2.15; return [x, F.y, clamp(lerp(z0, z1, v), -lim, lim)]; }, n, 6), DECKING); floor(st.x1 + 0.1, 2.27, -2.15, 2.15, hi ? 24 : 14); floor(a, st.x1 + 0.1, hole, 2.15, 4);
  // Low smoked screen round the front.
  const G0: Ring = { w: 2.225, k: 0.5, f: 2.42, p: 2.55, a: -1.6, y: (x) => cope(x) + 0.02 }, G1: Ring = { w: 2.1, k: 0.05, f: 1.82, p: 2.55, a: -1.45, y: (x) => lerp(cope(x) + 0.12, F.screen, smooth(-1.7, 0.6, x)) }; glass.put(wall([G0, G1]), GLAZE); { const ts = steps(), p = ts.map((t) => V(...point(G1, t))); k.put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), hi ? 90 : 44, 0.011, 5), INOX); for (const t of [0.12, 0.36, 0.62, 0.86]) for (const g of [-1, 1]) k.rod(V(...point(G0, g * t)), V(...point(G1, g * t)), 0.009, INOX); }
  // Side wings that sweep from the flybridge down to the bulwark.
  for (const g of [-1, 1]) k.put(slab([[-6.75, 3.98], [-9.0, 4.02], [-8.95, 3.86], [-8.35, 3.3], [-8.05, 2.7], [-8.25, 2.18], [-7.35, 2.2], [-7.3, 2.75], [-7.0, 3.4], [-6.5, 3.8]], 0.055, 0.045), GEL, M(0, 0, g * 2.42, g * -0.05));
  console_(k); arch(k);
}
function console_(k: Kit) {
  const C = Y.console, W = Y.wheel, zc = (C.z0 + C.z1) / 2, half = (C.z1 - C.z0) / 2; k.put(slab([[C.x0 + 0.12, F.y], [2.05, F.y], [2.02, 4.82], [1.85, 5.0], [1.62, 5.1], [1.42, 5.08], [C.x0 - 0.02, 4.86], [C.x0, 4.7], [C.x0 + 0.1, 4.55]], half, 0.05), GEL, M(0, 0, zc));
  // Black dash, two plotters, compass, switches, throttles in their box.
  const d = M(1.24, 4.98, zc, 0, 0, 0.62); k.put(slab([[-0.21, -0.02], [0.22, -0.02], [0.22, 0.018], [-0.21, 0.018]], half - 0.07, 0.012), fin(0x17191c, 0.5, 0, SEWN), d); for (const z of [-0.52, -0.02]) { k.put(plate(rounded(-0.155, 0.155, -0.235, 0.235, 0.02), 0.012, 0.03, 0.005), MATT, d.clone().multiply(M(0.045, 0, z))); k.put(plane(0.43, 0.27), SCREENS, d.clone().multiply(M(0.045, 0.0312, z))); }
  for (let i = 0; i < 8; i++) k.box(0.022, 0.012, 0.03, i % 3 ? INOXS : OWN, d.clone().multiply(M(-0.16, 0.022, -0.66 + i * 0.05))); k.ball(0.06, MATT, M(1.6, 5.1, W.z), true); k.put(new THREE.TorusGeometry(0.061, 0.006, 6, 20), INOX, M(1.6, 5.105, W.z, Math.PI / 2)); k.box(0.16, 0.05, 0.13, MATT, M(Y.throttle.x + 0.02, Y.throttle.y - 0.05, Y.throttle.z, 0, 0, 0.62)); k.cyl(0.022, 0.022, 0.05, MATT, d.clone().multiply(M(-0.12, 0.03, 0.72))); k.ball(0.028, MATT, d.clone().multiply(M(-0.12, 0.075, 0.72)));
  k.pipe([V(1.12, 4.86, C.z0 + 0.04), V(1.02, 4.86, C.z0 + 0.04), V(1.02, 4.86, C.z0 + 0.42), V(1.12, 4.86, C.z0 + 0.42)], 0.012, INOX); k.box(0.02, 0.5, 0.62, GELS, M(C.x0 + 0.095, 4.32, zc)); k.box(0.012, 0.03, 0.16, COURTESY, M(C.x0 + 0.08, 4.12, zc));
}
/** Swept arch with domes, radar and lights. */
export const RADAR: P3 = [-6.5, 6.86, 0], MASTHEAD: P3 = [-6.62, 7.62, 0], SIDELIGHT: P3 = [1.15, 4.3, 2.36];
function arch(k: Kit) {
  const hi = quality.high, top = Y.arch.top, way = new THREE.CatmullRomCurve3([V(-5.05, 4.45, -2.3), V(-5.3, 5.0, -2.27), V(-5.8, 5.8, -2.12), V(-6.22, 6.32, -1.78), V(-6.42, 6.52, -1.1), V(-6.46, 6.56, 0), V(-6.42, 6.52, 1.1), V(-6.22, 6.32, 1.78), V(-5.8, 5.8, 2.12), V(-5.3, 5.0, 2.27), V(-5.05, 4.45, 2.3)], false, 'centripetal'), n = hi ? 44 : 24, m = hi ? 16 : 10, rows: P3[][] = [];
  for (let i = 0; i <= n; i++) { const u = i / n, c = way.getPointAt(u), T = way.getTangentAt(u), e = Math.abs(2 * u - 1), ch = lerp(0.42, 0.72, e ** 2.2), th = lerp(0.075, 0.09, e), A = V(1, 0, 0).addScaledVector(T, -T.x).normalize(), B = V(0, 0, 0).crossVectors(T, A); rows.push(Array.from({ length: m + 1 }, (_, j) => { const a = (j / m) * Math.PI * 2, x = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.85 * ch, y = Math.sin(a) * th * (1 - 0.35 * Math.cos(a)); return [c.x + A.x * x + B.x * y, c.y + A.y * x + B.y * y, c.z + A.z * x + B.z * y] as P3; })); }
  k.put(skin(rows, 0.9), GEL); k.box(0.62, 0.02, 1.9, NONSKID, M(-6.45, top + 0.03, 0));
  for (const g of [-1, 1]) { k.cyl(0.2, 0.23, 0.08, GEL, M(-6.5, top + 0.06, g * 0.98)); k.cyl(0.285, 0.285, 0.2, GEL, M(-6.5, top + 0.2, g * 0.98)); k.put(new THREE.SphereGeometry(0.285, hi ? 24 : 14, hi ? 12 : 7, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.95, 1), GEL, M(-6.5, top + 0.3, g * 0.98)); k.put(new THREE.TorusGeometry(0.287, 0.006, 5, 28), fin(0x9aa0a3, 0.5), M(-6.5, top + 0.24, g * 0.98, Math.PI / 2));
    k.rod(V(-6.75, 6.35, g * 1.55), V(-7.15, 8.55, g * 1.62), 0.013, GEL, 0.005); k.rod(V(-6.75, 6.35, g * 1.55), V(-6.8, 6.62, g * 1.56), 0.024, INOXS); k.box(0.1, 0.09, 0.16, MATT, M(-6.0, top - 0.14, g * 0.55)); k.box(0.012, 0.07, 0.13, COURTESY, M(-5.945, top - 0.14, g * 0.55)); }
  k.cyl(0.13, 0.1, 0.24, GEL, M(RADAR[0], RADAR[1] - 0.17, 0)); k.rod(V(-6.82, top, 0), V(-6.7, 7.62, 0), 0.03, GEL, 0.018); k.rod(V(-6.76, 7.15, -0.26), V(-6.76, 7.15, 0.26), 0.014, GEL); for (const g of [-1, 1]) k.cyl(0.045, 0.045, 0.035, GEL, M(-6.76, 7.18, g * 0.25), 12); for (const z of [-0.06, 0.06]) k.put(new THREE.CylinderGeometry(0.05, 0.018, 0.34 - Math.abs(z), 12, 1, true).rotateZ(-Math.PI / 2), INOX, M(-5.95, top + 0.06, 1.45 + z * 1.6));
}
/** Open array that turns on its pedestal. */
export function radar(): THREE.BufferGeometry { const k = new Kit(); k.put(slab([[-0.07, -0.05], [0.06, -0.05], [0.075, 0], [0.05, 0.055], [-0.05, 0.055], [-0.08, 0]], 0.72, 0.012), GEL); k.box(0.004, 0.05, 1.3, OWN, M(0.074, 0.005, 0)); k.cyl(0.06, 0.05, 0.08, MATT, M(0, -0.06, 0)); return k.build(); }
