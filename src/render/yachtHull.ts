import * as THREE from 'three';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { YACHT as Y, type ChinedShape } from '../sim/motorHulls.ts';
import { quality } from './assets.ts';
import { V } from './boatParts.ts';
import { ACCENT, GRIP, HULL, Kit, LAMP, M, PANE, TEAK, fin, patch, plate, rounded, skin, slab, type Fin, type P3 } from './motorKit.ts';

/** Hull, decks and stern of the motor yacht. Body axes: x forward, y up from the waterline, z to starboard. */
export const GEL = fin(0xf2f3f1, 0.1), GELS = fin(0xe9eae7, 0.3), PAINT = fin(0xffffff, 0.09, 0.0, HULL), DECKING = fin(0xb98a5c, 0.7, 0, TEAK), NONSKID = fin(0xd9dbd8, 0.75, 0, GRIP), INOX = fin(0xdfe3e6, 0.14, 1), INOXS = fin(0xaeb5ba, 0.34, 0.95), INK = fin(0x0a0c0e, 0.07), MATT = fin(0x15181b, 0.6), DARKGLASS = fin(0x06090b, 0.035, 0, PANE), BRONZE = fin(0x9a7a45, 0.32, 0.9), FOUL = fin(0x0b0d10, 0.6), COURTESY = fin(0xffd7a0, 0.4, 0, LAMP), SEAM = fin(0x8d9291, 0.5), OWN: Fin = fin(0xffffff, 0.14, 0, ACCENT);
const L = 24.4, S = (x: number) => x / L + 0.5, X = (s: number) => (s - 0.5) * L;
/** Aft the topsides sweep down to the platform. */
export const railAt = (h: ChinedShape, x: number) => { const y = h.sheer(clamp(S(x), h.transom, 1)); return x > -8.6 ? y : lerp(y, 0.62, smooth(-8.6, -11.4, x) ** 0.9); };
/** Inner edge of the bulwark, from which the deck goes in. */
export const edgeAt = (h: ChinedShape, x: number) => Math.max(0.02, h.half(S(x)) - 0.17);

export function hull(k: Kit, h: ChinedShape) {
  const hi = quality.high, N = hi ? 84 : 46, T = h.transom, rows: P3[][] = [], bottom: P3[][] = [], cap: P3[][] = [], at = Array.from({ length: N + 1 }, (_, i) => lerp(T, 0.9985, 1 - (1 - i / N) ** 1.35));
  for (const s of at) {
    const x = X(s), ke = h.keel(s), c = h.chine(s), yc = h.chineY(s), top = railAt(h, x), f = smooth(0.985, 0.88, s), lip = 0.1 * f, [yk0] = h.knuckle(s), yk = Math.min(yk0, top - 0.3), side = (y: number) => h.side(s, y);
    // Two spray rails under the bottom, a flat lip at the chine that turns the water down.
    const b: P3[] = [[x, ke, 0]]; for (const q of [0.38, 0.7]) { const y = (u: number) => lerp(ke, yc, u); b.push([x, y(q), c * q], [x, y(q + 0.05) - 0.035 * f, c * (q + 0.05)], [x, y(q + 0.055), c * (q + 0.055)]); } b.push([x, yc, c], [x, yc - 0.035 * f, c + lip]); bottom.push(b);
    const r: P3[] = [[x, yc - 0.035 * f, c + lip], [x, yc + 0.03 * f, Math.max(c, side(yc + 0.03)) + lip * 0.92]], y0 = yc + 0.16 * f, n = hi ? 7 : 4; for (let j = 0; j <= n; j++) { const y = lerp(y0, yk, j / n); r.push([x, y, Math.max(side(y), c) + lip * 0.35 * (1 - j / n)]); }
    const kn = 0.028 * f; r.push([x, yk + 0.035, side(yk + 0.035) + kn]); for (const u of hi ? [0.4, 0.75, 1] : [0.5, 1]) { const y = lerp(yk + 0.035, top, u); r.push([x, y, side(y) + kn * (1 - u)]); } rows.push(r);
    const w = side(top), e = Math.max(0.012, w - 0.17), d = x > Y.aft.x1 ? Y.deck(x) - 0.03 : x > Y.aft.x0 ? Y.aft.y - 0.02 : 0.42, t = Math.min(0.045, w * 0.4); cap.push([[x, top - 0.012, w + 0.004], [x, top + t * 0.7, w - t * 0.35], [x, top + t, w - t * 1.4], [x, top + t * 0.85, e + t * 0.4], [x, top + t * 0.2, e], [x, Math.min(d, top), e]]);
  }
  const mir = (r: P3[][]) => r.map((q) => q.map(([x, y, z]): P3 => [x, y, -z])); for (const g of [1, -1]) { const m = (r: P3[][]) => (g > 0 ? r.map((q) => q.slice().reverse()) : mir(r)); k.put(skin(m(rows), 0.32), PAINT); k.put(skin(m(bottom), 0.3), PAINT); k.put(skin(m(cap), 0.9), GEL); }
  // Transom below the platform, and the skeg-like shadow under it.
  const s = T, x = X(s); k.put(patch((u, v) => { const y = lerp(h.keel(s), 0.42, v), w = y < h.chineY(s) ? (h.chine(s) * (y - h.keel(s))) / (h.chineY(s) - h.keel(s)) : h.side(s, y); return [x, y, lerp(-w, w, u)]; }, 8, 6), FOUL);
  windows(k, h); stern(k, h); decks(k, h); running(k);
}

/** Dark glass let into the topsides, following their curve; a long blade amidships and two small ones aft. */
function windows(k: Kit, h: ChinedShape) {
  const hi = quality.high, blade = (x0: number, x1: number, lo: (u: number) => number, up: (u: number) => number, out: number, f: Fin, n = hi ? 40 : 22) => k.both((g) => k.put(patch((u, v) => { const x = lerp(x0, x1, u), s = S(x), y = lerp(lo(u), up(u), v), e = 0.02, nz = 1, ny = -(h.side(s, y + e) - h.side(s, y - e)) / (2 * e), q = out / Math.hypot(nz, ny); return [x, y + ny * q, g * (h.side(s, y) + 0.012 + nz * q)]; }, n, hi ? 4 : 2, 0), f));
  // Pointed forward, cut off at a slant aft.
  const mid = (u: number) => 1.0 + 0.42 * u + 0.18 * u * u, tall = (u: number) => 0.27 * smooth(-0.015, 0.07, u) * (1 - 0.86 * smooth(0.5, 1, u) ** 1.5);
  blade(-4.9, 7.9, (u) => mid(u) - tall(u) - 0.035, (u) => mid(u) + tall(u) + 0.03, 0.004, INOXS); blade(-4.84, 7.78, (u) => mid(u) - tall(u), (u) => mid(u) + tall(u), 0.011, DARKGLASS);
  // Thin line of colour under the glass that runs out to the bow.
  { const low = (u: number) => mid((lerp(-9.4, 6.6, u) + 4.84) / 12.62) - 0.36 + 0.07 * u; blade(-9.4, 6.6, low, (u) => low(u) + 0.075 * smooth(0, 0.25, u) * smooth(1, 0.7, u), 0.016, OWN); }
  // Air intakes of the engine room: a slanted recess with fins.
  blade(-8.3, -5.95, (u) => 1.52 + 0.1 * u, (u) => 1.52 + 0.1 * u + 0.36 * smooth(0, 0.22, u) * smooth(1.02, 0.86, u), 0.006, MATT, 14);
  k.both((g) => { for (let i = 0; i < 11; i++) { const x = -7.95 + i * 0.175, s = S(x), y = 1.55 + 0.1 * ((x + 8.3) / 2.35); k.rod(V(x, y + 0.02, g * (h.side(s, y) + 0.028)), V(x + 0.1, y + 0.3, g * (h.side(s, y + 0.3) + 0.03)), 0.011, INOXS, 0.011, 4); } });
  // Rubbing strake along the sheer.
  for (const g of [-1, 1]) { const p: THREE.Vector3[] = []; for (let i = 0; i <= 40; i++) { const x = lerp(-8.6, 11.9, i / 40), y = railAt(h, x) - 0.1; p.push(V(x, y, g * (h.side(S(x), y) + 0.012))); } k.put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), hi ? 80 : 40, 0.022, hi ? 6 : 4), INOX); }
}

/** Platform, garage, steps on both sides of it, trim tabs and exhausts. */
function stern(k: Kit, h: ChinedShape) {
  const p = Y.platform, G = Y.garage, hi = quality.high; k.put(plate(rounded(p.x0, p.x1 + 0.25, -p.half, p.half, 0.55, hi ? 10 : 5), 0.19, p.y - 0.004, 0.045), GEL); k.put(plate(rounded(p.x0 + 0.1, p.x1 + 0.2, -p.half + 0.1, p.half - 0.1, 0.46, hi ? 10 : 5), p.y - 0.02, p.y + 0.006, 0.004), DECKING);
  k.put(plate(rounded(p.x0 - 0.02, p.x1 + 0.2, -p.half - 0.02, p.half + 0.02, 0.57, hi ? 10 : 5), 0.27, 0.35, 0.02), INOXS);
  // Garage door: raked, with a seam all round, handles and a stripe.
  const z1 = Y.steps.z0 - 0.04, face = (y: number) => lerp(G.x, -9.86, clamp((y - p.y) / (2.14 - p.y), 0, 1) ** 1.15), door = (z0: number, z2: number, y0: number, y1: number, out: number, f: Fin) => k.put(patch((u, v) => { const y = lerp(y0, y1, v); return [face(y) - out - 0.05 * (1 - (lerp(z0, z2, u) / z1) ** 2), y, lerp(z0, z2, u)]; }, 10, 6, 0), f);
  door(-z1, z1, p.y, 2.12, 0, GEL); door(-G.half - 0.02, G.half + 0.02, G.y0, G.y1 + 0.02, 0.004, SEAM); door(-G.half, G.half, G.y0 + 0.02, G.y1, 0.014, GEL); door(-G.half + 0.12, G.half - 0.12, 1.3, 1.5, 0.018, INK); door(-1.1, 1.1, G.y0 + 0.1, G.y0 + 0.13, 0.018, OWN);
  k.put(plate([[-9.95, -z1], [-9.6, -z1], [-9.6, z1], [-9.95, z1]], 2.08, 2.16, 0.03), GEL);
  // Steps, open on the inside, a lamp in every riser.
  const st = Y.steps, rise = (Y.aft.y - p.y) / st.n, run = (st.x1 - st.x0) / st.n; k.both((g) => {
    for (let i = 0; i < st.n; i++) { const x0 = st.x0 + i * run, y1 = p.y + (i + 1) * rise; if (i === st.n - 1) continue; const zo = st.z1 + [0.3, 0.35, 0.35, 0.45][i]; k.put(plate([[x0, g * st.z0], [st.x1 + 0.02, g * st.z0], [st.x1 + 0.02, g * zo], [x0, g * zo]].map((q) => q as [number, number]), y1 - rise, y1, 0.012), GEL); k.box(run - 0.03, 0.012, st.z1 - st.z0 - 0.06, DECKING, M(x0 + run / 2, y1 + 0.003, (g * (st.z0 + st.z1)) / 2)); k.box(0.012, 0.03, 0.12, COURTESY, M(x0 - 0.002, y1 - 0.1, (g * (st.z0 + st.z1)) / 2)); }
    k.box(0.02, rise, st.z1 - st.z0 + 0.45, GEL, M(st.x1 - run + 0.01, Y.aft.y - rise / 2, g * (st.z0 + st.z1 + 0.45) / 2)); k.box(run + 0.01, 0.02, st.z1 - st.z0 + 0.4, DECKING, M(st.x1 - run / 2 + 0.005, Y.aft.y - 0.0085, g * (st.z0 + st.z1 + 0.4) / 2));
    k.pipe([V(-10.9, 0.5, g * 1.72), V(-10.86, 1.35, g * 1.72), V(-10.4, 1.75, g * 1.72), V(-9.75, 2.5, g * 1.72), V(-9.66, 2.42, g * 1.72), V(-9.66, 2.1, g * 1.72)], 0.019, INOX);
    k.put(slab([...[0, 0.25, 0.5, 0.75, 1].map((u) => { const y = lerp(p.y, 2.12, u); return [face(y) + 0.01, y] as [number, number]; }), [-9.6, 2.12], [-9.6, p.y]], 0.05, 0.004), GEL, M(0, 0, g * (z1 - 0.02)));
    // Trim tab, exhaust, lights under water.
    k.put(slab([[-11.55, -0.62], [-10.76, -0.42], [-10.76, -0.45], [-11.55, -0.66]], 0.55, 0.008), INOXS, M(0, 0, g * 1.75)); k.rod(V(-10.8, -0.2, g * 1.4), V(-11.35, -0.56, g * 1.4), 0.022, INOX); k.put(new THREE.CylinderGeometry(0.17, 0.17, 0.12, hi ? 20 : 12, 1, true).rotateZ(Math.PI / 2), MATT, M(-10.8, 0.02, g * 1.9)); k.cyl(0.075, 0.075, 0.03, fin(0x7fd4ff, 0.2, 0, LAMP), M(-10.79, -0.28, g * 0.55, 0, 0, Math.PI / 2)); k.cyl(0.075, 0.075, 0.03, fin(0x7fd4ff, 0.2, 0, LAMP), M(-10.79, -0.24, g * 1.15, 0, 0, Math.PI / 2));
  });
  // Folding ladder, stowed; shower in its box.
  for (const z of [-0.22, 0.22]) k.rod(V(-12.08, p.y + 0.03, 0.9 + z), V(-11.35, p.y + 0.03, 0.9 + z), 0.014, INOX); for (let i = 0; i < 4; i++) k.box(0.05, 0.012, 0.44, INOX, M(-11.95 + i * 0.19, p.y + 0.032, 0.9)); void h;
}

/** Side decks, foredeck, aft deck. */
function decks(k: Kit, h: ChinedShape) {
  const hi = quality.high, a = Y.aft, house = Y.saloon, n = hi ? 34 : 20, inn = (x: number) => (house.half - 0.06) * Math.sqrt(Math.max(0, 1 - (clamp((x - 2.3) / 2.2, 0, 1)) ** 2.2)); const strip = (x0: number, x1: number, z0: (x: number) => number, z1: (x: number) => number, y: (x: number, z: number) => number, f: Fin, nx: number, nz: number) => k.both((g) => k.put(patch((u, v) => { const x = lerp(x0, x1, u), z = lerp(z0(x), z1(x), g > 0 ? v : 1 - v); return [x, y(x, z), g * z]; }, nx, nz), f));
  const camber = (x: number, z: number) => Y.deck(x) + 0.03 * (1 - (z / Math.max(0.3, edgeAt(h, x))) ** 2);
  // Planked, with a white waterway along the bulwark.
  strip(a.x1, house.x1 + 0.2, inn, (x) => Math.max(inn(x), edgeAt(h, x) - 0.09), camber, DECKING, n, 2); strip(a.x1, 11.85, (x) => Math.max(0, edgeAt(h, x) - 0.1), (x) => edgeAt(h, x) + 0.02, (x, z) => camber(x, z) - 0.002, GEL, n, 1); strip(house.x1 + 0.2, 11.7, () => 0, (x) => Math.max(0, edgeAt(h, x) - 0.09), camber, DECKING, hi ? 22 : 12, 4);
  // Step down to the aft deck, its floor, sides.
  strip(a.x0, a.x1, () => 0, (x) => Math.min(2.86, edgeAt(h, x) + 0.01), () => a.y, DECKING, 8, 4); k.both((g) => { k.box(0.03, Y.deck(a.x1) - a.y, 0.78, GEL, M(a.x1 + 0.005, (Y.deck(a.x1) + a.y) / 2, g * 2.55)); k.box(0.3, 0.12, 0.62, GEL, M(a.x1 - 0.15, a.y + 0.06, g * 2.52)); k.box(0.27, 0.012, 0.58, DECKING, M(a.x1 - 0.15, a.y + 0.125, g * 2.52)); k.box(0.012, 0.03, 0.12, COURTESY, M(a.x1 - 0.005, a.y + 0.2, g * 2.55)); });
}

/** Shafts on brackets. Propellers and rudders turn, and are made elsewhere. */
export const PROP = { x: -9.05, y: -1.36, z: 1.3, r: 0.44 }, RUDDER = { x: -9.85, y: -0.62, z: 1.3 };
function running(k: Kit) {
  k.both((g) => { const z = g * PROP.z; k.rod(V(-4.4, -0.62, z), V(PROP.x - 0.15, PROP.y, z), 0.05, INOXS); k.put(slab([[-8.55, -0.5], [-8.2, -0.5], [-8.45, -1.3], [-8.75, -1.3]], 0.03, 0.012), BRONZE, M(0, 0, z)); k.rod(V(-8.35, PROP.y + 0.045, z), V(-8.85, PROP.y + 0.005, z), 0.095, BRONZE); k.put(slab([[-10.2, -0.42], [-9.6, -0.42], [-9.6, -0.6], [-10.2, -0.6]], 0.08, 0.02), FOUL, M(0, 0, z)); });
}
export function propeller(): THREE.BufferGeometry {
  const k = new Kit(), n = 5, R = PROP.r, nu = quality.high ? 6 : 3; k.put(new THREE.CapsuleGeometry(0.085, 0.16, 4, 12).rotateZ(Math.PI / 2), BRONZE, M(-0.03)); for (let i = 0; i < n; i++) k.put(patch((u, v) => { const r = lerp(0.06, R, u), w = 0.2 * Math.sin(Math.PI * clamp(0.18 + 0.8 * u, 0, 1)) ** 0.8, a = (v - 0.5) * w * 2, p = Math.atan2(0.62, 6.2832 * r * 0.75), q = u * u * 0.5; const c = a * Math.cos(p) / Math.max(r, 0.05) + q; return [a * Math.sin(p) - 0.05 * u, r * Math.cos(c), r * Math.sin(c)]; }, nu, nu), BRONZE, M(0, 0, 0, (i * Math.PI * 2) / n)); return k.build();
}
export function rudder(): THREE.BufferGeometry { const k = new Kit(); k.put(patch((u, v) => { const a = u * Math.PI * 2, y = -0.02 - 0.86 * v, c = lerp(0.62, 0.46, v), t = (1 - Math.cos(a)) / 2; return [0.16 - c * t - 0.06 * v, y, 0.055 * Math.sin(a) * (1 - 0.45 * t) * lerp(1, 0.8, v)]; }, 16, 4, 0.8), BRONZE); return k.build(); }
