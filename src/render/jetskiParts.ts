import * as THREE from 'three';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { SKI as K, type ChinedShape } from '../sim/motorHulls.ts';
import { quality } from './assets.ts';
import { V } from './boatParts.ts';
import { ACCENT, GRAPHIC, GRIP, Kit, LAMP, M, SCREEN, SEWN, fin, patch, plate, rounded, skin, slab, type Fin, type P3 } from './motorKit.ts';

/** Sit-down runabout, built once and shared. Body axes: x forward, y up from the waterline, z to starboard. */
const L = 3.4, SHELL = fin(0x15181b, 0.12), SIDE = fin(0xf1f2f0, 0.1, 0, GRAPHIC), OWN = fin(0xffffff, 0.1, 0, ACCENT), RUBBER = fin(0x101214, 0.78), MATT = fin(0x1a1d20, 0.55), GLOSS = fin(0x08090b, 0.06), MAT = fin(0x26292c, 0.9, 0, GRIP), SEAT = fin(0x1d2023, 0.55, 0, SEWN), SEATTOP = fin(0x55595c, 0.6, 0, SEWN), STEEL = fin(0xb9bfc4, 0.3, 0.95), ALLOY = fin(0x7f868b, 0.42, 0.9), RED = fin(0xc2201c, 0.4);
export interface SkiParts { body: THREE.BufferGeometry; fine: THREE.BufferGeometry; glass: THREE.BufferGeometry; bar: THREE.BufferGeometry; nozzle: THREE.BufferGeometry; bucket: THREE.BufferGeometry; lid: THREE.BufferGeometry }
let done: SkiParts | null = null;

/** Height of the deck: spine under the saddle, footwells beside it, gunwales outside, all running together into the hood. */
const spine = (x: number) => x < 0.1 ? lerp(0.3, 0.6, smooth(-1.42, -1.12, x)) : x < 0.5 ? lerp(0.6, 0.86, smooth(0.1, 0.5, x)) : lerp(0.88, 0.5, clamp((x - 0.5) / 1.18, 0, 1) ** 1.75);
const open = (x: number) => smooth(-1.42, -1.3, x) * smooth(0.62, 0.16, x);
function deckY(h: ChinedShape, x: number, u: number): [y: number, z: number] {
  const s = clamp(x / L + 0.5, 0, 1), half = Math.max(0.03, h.half(s) - 0.012), ys = h.sheer(s) + 0.035, z = u * half, c = Math.max(ys + 0.02, spine(x)), w = open(x), aft = smooth(-1.18, -1.46, x);
  // Hood: a rounded back with a hip line along it.
  const hood = lerp(ys, c, (1 - u ** 2.1) ** 0.75) + 0.035 * smooth(0.16, 0.0, Math.abs(u - 0.62)) * smooth(0.55, 0.95, x) * smooth(1.6, 1.1, x);
  const wall = smooth(0.225, 0.19, z), rim = smooth(0.44, 0.475, z), gun = lerp(0.5, 0.56, smooth(-0.9, 0.4, x)) - 0.12 * smooth(-0.6, -1.4, x), side = lerp(gun, ys, smooth(half - 0.1, half, z) ** 1.5), well = z < 0.33 ? lerp(K.floor, c - 0.04 * (z / 0.2) ** 2, wall) : lerp(K.floor, side, rim);
  return [lerp(lerp(hood, well, w), z > half - 0.09 ? lerp(K.platform.y, ys, smooth(half - 0.09, half - 0.02, z)) : K.platform.y, aft), z];
}

export function skiParts(shape: ChinedShape): SkiParts {
  if (done) return done; const hi = quality.high, h = shape, B = new Kit(), F = new Kit(), G = new Kit(), N = hi ? 60 : 34, S = (x: number) => x / L + 0.5;
  // --- hull: steps in the bottom, sharp chine, sponsons, bumper round the deck line
  const rows: P3[][] = [], bot: P3[][] = [], T = h.transom; for (let i = 0; i <= N; i++) {
    const s = lerp(T, 0.998, 1 - (1 - i / N) ** 1.25), x = h.x(s), ke = h.keel(s), c = h.chine(s), yc = h.chineY(s), top = h.sheer(s), f = smooth(0.97, 0.85, s), side = (y: number) => h.side(s, y), b: P3[] = [[x, ke, 0]];
    for (const q of [0.34, 0.66]) { const y = (u: number) => lerp(ke, yc, u); b.push([x, y(q), c * q], [x, y(q + 0.05) - 0.012 * f, c * (q + 0.06)], [x, y(q + 0.07), c * (q + 0.07)]); } b.push([x, yc, c], [x, yc - 0.012 * f, c + 0.022 * f]); bot.push(b);
    const r: P3[] = [[x, yc - 0.012 * f, c + 0.022 * f]], [yk] = h.knuckle(s); for (const u of [0.12, 0.45, 0.8, 1]) { const y = lerp(yc, yk, u); r.push([x, y, side(y) + 0.02 * f * (1 - u)]); } r.push([x, yk + 0.012, side(yk) + 0.014 * f], [x, lerp(yk, top, 0.6), side(lerp(yk, top, 0.6)) + 0.006 * f], [x, top, side(top)]); rows.push(r);
  }
  const both = (q: P3[][], f: Fin, crease: number) => { for (const g of [1, -1]) B.put(skin(q.map((r) => (g > 0 ? r.slice().reverse() : r.map(([x, y, z]): P3 => [x, y, -z]))), crease), f); }; both(bot, SHELL, 0.3); both(rows.map((q) => q.slice(0, 5)), SHELL, 0.4); both(rows.map((q) => q.slice(4)), OWN, 0.4);
  { const x = h.x(T); B.put(patch((u, v) => { const y = lerp(h.keel(T), h.sheer(T), v), w = Math.max(0.01, h.width(T, Math.min(y, h.sheer(T) - 0.001))) + 0.016 * v; return [x, y, lerp(-w, w, u)]; }, 6, 5), SHELL);
    // Quarters in the owner's colour, wrapped round from the topsides, a light panel either side of the pump.
    const [yk] = h.knuckle(T), top = h.sheer(T); B.both((g) => { const panel = (y0: number, y1: number, a: (v: number) => number, b: (y: number) => number, out: number, f: Fin) => B.put(patch((u, v) => { const y = lerp(y0, y1, v), z0 = a(v), z1 = b(y), q = g > 0 ? 1 - u : u, bulge = 0.02 * Math.sin(Math.PI * clamp(v, 0, 1)) * Math.sin(Math.PI * clamp(u, 0, 1)) ** 0.5; return [x - out - bulge, y, g * lerp(z0, z1, q)]; }, 8, 6, 0.8), f);
      panel(yk, top + 0.012, (v) => 0.24 - 0.07 * v, (y) => h.width(T, Math.min(y, top - 0.001)) + 0.017, 0.004, OWN); panel(lerp(yk, top, 0.52), lerp(yk, top, 0.82), (v) => 0.27 - 0.03 * v, () => 0.47, 0.012, RED); });
    B.soft(0.07, 0.05, 2 * h.half(T) - 0.03, 0.02, RUBBER, M(x - 0.005, K.platform.y + 0.005, 0)); }
  for (const g of [-1, 1]) { const p: THREE.Vector3[] = []; for (let i = 0; i <= 30; i++) { const s = lerp(0.03, 0.992, i / 30); p.push(V(h.x(s), h.sheer(s) + 0.018, g * (h.half(s) + 0.004))); } B.put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), hi ? 60 : 30, 0.026, hi ? 8 : 5), RUBBER); B.put(slab([[-1.55, 0.0], [-0.62, 0.02], [-0.5, 0.06], [-0.66, 0.1], [-1.55, 0.09]], 0.028, 0.012), MATT, M(0, 0, g * 0.605)); }
  B.put(new THREE.SphereGeometry(0.05, 12, 8).scale(1.1, 0.8, 1), RUBBER, M(1.68, 0.57, 0));

  // --- deck, as one skin; the mats are laid into it
  const xs = Array.from({ length: (hi ? 74 : 42) + 1 }, (_, i) => lerp(-1.62, 1.67, i / (hi ? 74 : 42))), us = hi ? [0, 0.1, 0.2, 0.27, 0.31, 0.34, 0.375, 0.42, 0.55, 0.68, 0.71, 0.745, 0.775, 0.81, 0.86, 0.92, 0.96, 1] : [0, 0.14, 0.27, 0.315, 0.37, 0.42, 0.68, 0.72, 0.775, 0.86, 0.94, 1];
  // Aft of the hood everything outside the wells is pearl, the hood itself wears the owner's colour.
  const cut = 0.36, deck = (x0: number, x1: number, u0: number, u1: number, f: Fin, up = 0) => { const X = [x0, ...xs.filter((x) => x > x0 + 0.01 && x < x1 - 0.01), x1], U = [u0, ...us.filter((u) => u > u0 + 0.01 && u < u1 - 0.01), u1]; B.both((g) => B.put(skin(X.map((x) => (g > 0 ? U : U.slice().reverse()).map((u): P3 => { const [y, z] = deckY(h, x, u); return [x, y + up, g * z]; })), 0.62), f)); };
  const end = h.x(T) + 0.004; deck(end, cut, 0, 0.7, MATT); deck(end, cut, 0.7, 1, SIDE); B.put(patch((u, v) => { const w = h.half(T) - 0.012, z = lerp(-w, w, u); return [end, lerp(h.sheer(T) - 0.01, deckY(h, end, Math.abs(z) / w)[0], v), z]; }, 24, 1, 0), MATT); deck(cut, 1.67, 0, 0.62, OWN); deck(cut, 1.67, 0.62, 1, SIDE);
  F.both((g) => F.put(patch((u, v) => { const x = lerp(-1.24, 0.24, u), z = lerp(0.245, 0.43, g > 0 ? v : 1 - v); return [x, K.floor + 0.012, g * z]; }, 8, 2), MAT)); F.put(plate(rounded(-1.64, -1.4, -0.44, 0.44, 0.06), K.platform.y + 0.002, K.platform.y + 0.014, 0.004), MAT); F.both((g) => { for (let i = 0; i < 3; i++) F.soft(0.05, 0.02, 0.17, 0.008, RUBBER, M(0.2 + i * 0.065, K.floor + 0.03 + i * 0.035, g * 0.335, 0, 0, 0.6)); });

  // --- hood: black inserts, vents, seam of the locker, lamps
  const on = (x: number, u: number, up = 0): P3 => { const [y, z] = deckY(h, x, u); return [x, y + up, z]; }, inlay = (x0: number, x1: number, lo: (t: number) => number, up: (t: number) => number, f: Fin, lift = 0.006, K2 = F) => K2.both((g) => K2.put(patch((a, b) => { const x = lerp(x0, x1, a), p = on(x, lerp(lo(a), up(a), g > 0 ? b : 1 - b), lift); return [p[0], p[1], g * (p[2] + lift * 0.4)]; }, hi ? 18 : 9, 3, 0.6), f));
  inlay(0.62, 1.5, (t) => 0.66 + 0.06 * t, (t) => 0.68 + 0.06 * t + 0.17 * Math.sin(Math.PI * t ** 0.8), GLOSS); inlay(1.16, 1.44, (t) => 0.745 + 0.02 * t, (t) => 0.75 + 0.1 * Math.sin(Math.PI * t), fin(0xe9f4ff, 0.12, 0, LAMP), 0.011); inlay(0.7, 1.05, (t) => 0.3 + 0.02 * t, (t) => 0.31 + 0.13 * Math.sin(Math.PI * t), MATT, 0.007);
  for (let i = 0; i < 4; i++) F.both((g) => { const p = on(0.76 + i * 0.075, 0.37); F.box(0.012, 0.014, 0.1, GLOSS, M(p[0], p[1] + 0.013, g * p[2], g * -0.35)); }); inlay(0.52, 1.585, () => 0.575, () => 0.59, GLOSS, 0.004);
  // Dash behind the hood with its display, under a smoked deflector.
  B.put(slab([[0.3, 0.62], [0.74, 0.7], [0.72, 0.9], [0.62, 0.95], [0.5, 0.93], [0.4, 0.8]], 0.2, 0.04), MATT); { const d = M(0.51, 0.905, 0, 0, 0, 0.95); F.put(plate(rounded(-0.07, 0.07, -0.13, 0.13, 0.025), 0, 0.022, 0.006), GLOSS, d); const g = new THREE.PlaneGeometry(0.225, 0.115).rotateZ(-Math.PI / 2).rotateX(-Math.PI / 2); g.userData.metric = true; F.put(g, fin(0xffffff, 0.12, 0, SCREEN), d.clone().multiply(M(0, 0.0235, 0))); }
  G.put(patch((u, v) => { const a = lerp(-1, 1, u), e = 1 - 0.35 * a * a; return [0.8 - 0.17 * v - 0.13 * a * a, 0.86 + 0.13 * v * e - 0.03 * a * a, 0.25 * a * (1 - 0.1 * v)]; }, 14, 3, 0), fin(0xffffff, 0.05));
  // Mirrors on their arms.
  F.both((g) => { // Wings that grow out of the hood and carry the glass at their ends.
    const n = hi ? 16 : 8, m = hi ? 14 : 8, rows: P3[][] = []; for (let i = 0; i <= n; i++) { const t = i / n, z = lerp(0.2, 0.53, t), X = lerp(0.76, 0.68, t ** 1.5), Y = lerp(0.79, 0.9, smooth(0, 0.75, t)), round = Math.sqrt(Math.max(0.01, 1 - clamp((t - 0.72) / 0.28, 0, 1) ** 2.4)), a = (lerp(0.12, 0.05, smooth(0, 0.45, t)) + 0.02 * smooth(0.45, 0.7, t)) * lerp(0.6, 1, round), c = (lerp(0.035, 0.02, smooth(0, 0.4, t)) + 0.024 * smooth(0.42, 0.65, t)) * round; rows.push(Array.from({ length: m + 1 }, (_, j): P3 => { const e = (g * j * Math.PI * 2) / m, q = Math.cos(e); return [X + a * (q > 0 ? q * 1.25 : Math.max(q * 0.8, -0.62 * (t > 0.5 ? 1 : 2))), Y + c * Math.sin(e), g * z]; })); }
    F.put(skin(rows, 0.8), OWN); F.put(new THREE.CircleGeometry(1, 20).scale(0.078, 0.034, 1).rotateY(-Math.PI / 2), fin(0xf2f6f8, 0.03, 1), M(0.638, 0.9, g * 0.442, 0, g * -0.1)); });

  // --- saddle: two places, the hinder one higher, with a waist for the knees
  const top = (x: number) => lerp(0.725, 0.785, smooth(-0.5, -0.66, x)) - 0.035 * Math.exp(-(((x + 0.26) / 0.16) ** 2)) + 0.05 * smooth(0.0, 0.2, x) - 0.05 * smooth(-1.05, -1.2, x), wide = (x: number) => lerp(0.115, 0.175, smooth(0.2, -0.35, x)) - 0.02 * smooth(-0.95, -1.2, x), n = hi ? 26 : 14, prof = (u: number): [number, number] => { const a = Math.abs(u); return a < 0.55 ? [a / 0.55 * 0.92, -0.012 * (a / 0.55) ** 2] : a < 0.72 ? [lerp(0.92, 1.08, (a - 0.55) / 0.17), -0.012 - 0.035 * ((a - 0.55) / 0.17) ** 1.5] : [lerp(1.08, 1.18, (a - 0.72) / 0.28), lerp(-0.047, -0.2, (a - 0.72) / 0.28)]; };
  const saddle = (u0: number, u1: number, f: Fin, lift = 0, x0 = -1.19, x1 = 0.2) => { const m = hi ? 16 : 10; B.put(skin(Array.from({ length: n + 1 }, (_, i) => { const x = lerp(x0, x1, i / n), e = 1 - 0.5 * smooth(-1.14, -1.19, x) - 0.35 * smooth(0.14, 0.2, x); return Array.from({ length: m + 1 }, (_q, j): P3 => { const u = lerp(u0, u1, j / m), [a, b] = prof(u); return [x, top(x) + b * 1 - (1 - e) * 0.05 + lift, Math.sign(u) * a * wide(x) * (0.75 + 0.25 * e)]; }); }), 0.7), f); };
  saddle(-1, 1, SEAT); saddle(-0.53, 0.53, SEATTOP, 0.004, -1.1, -0.68); saddle(-0.53, 0.53, SEATTOP, 0.004, -0.5, 0.05); for (const g of [-1, 1]) saddle(g > 0 ? 0.575 : -0.625, g > 0 ? 0.625 : -0.575, OWN, 0.004, -1.12, 0.12);
  B.put(patch((u, v) => [lerp(-1.2, -1.24, v), lerp(0.72, 0.42, v), lerp(-0.17, 0.17, u) * lerp(0.9, 1.15, v)], 4, 3, 0), SEAT); F.pipe([V(-1.16, 0.66, -0.15), V(-1.3, 0.72, -0.14), V(-1.36, 0.735, 0), V(-1.3, 0.72, 0.14), V(-1.16, 0.66, 0.15)], 0.017, MATT); F.put(patch((u, v) => { const [q, d] = prof(lerp(-0.8, 0.8, u)), x = -0.6 + 0.05 * v; return [x, top(x) + d + 0.006, Math.sign(u - 0.5) * q * wide(x) * 1.015]; }, 12, 1, 0), RUBBER);

  // --- stern: pump in its tunnel, ride plate, tow eye, step, exhaust, lanyard
  B.cyl(0.13, 0.13, 0.12, MATT, M(-1.63, K.nozzle.y, 0, 0, 0, Math.PI / 2)); B.box(0.36, 0.012, 0.34, ALLOY, M(-1.55, -0.255, 0)); F.put(new THREE.TorusGeometry(0.03, 0.009, 6, 14), STEEL, M(-1.665, 0.18, 0, 0, Math.PI / 2)); F.pipe([V(-1.62, 0.09, -0.34), V(-1.7, 0.07, -0.33), V(-1.71, -0.06, -0.3), V(-1.71, -0.07, -0.14), V(-1.7, 0.07, -0.1), V(-1.62, 0.09, -0.09)], 0.012, STEEL); F.cyl(0.028, 0.028, 0.04, STEEL, M(-1.64, 0.1, 0.32, 0, 0, Math.PI / 2));

  // --- handlebar about its own axis: post, pad, grips, levers, cords
  const H = new Kit(), g0 = K.bar; H.cyl(0.05, 0.04, 0.16, MATT, M(0.0, -0.08, 0)); H.soft(0.13, 0.07, 0.22, 0.03, MATT, M(0.0, 0.015, 0)); H.soft(0.07, 0.02, 0.12, 0.008, OWN, M(-0.005, 0.052, 0)); H.pipe([V(-g0.back, 0.0, -g0.grip - 0.07), V(-g0.back * 0.85, 0.0, -g0.grip + 0.1), V(0, 0.01, -0.1), V(0.0, 0.01, 0.1), V(-g0.back * 0.85, 0, g0.grip - 0.1), V(-g0.back, 0, g0.grip + 0.07)], 0.0125, MATT); H.both((g) => { H.rod(V(-g0.back * 0.93, 0, g * (g0.grip - 0.06)), V(-g0.back, 0, g * (g0.grip + 0.07)), 0.0185, RUBBER); H.cyl(0.026, 0.026, 0.014, RUBBER, M(-g0.back, 0, g * (g0.grip + 0.075), Math.PI / 2)); H.pipe([V(-0.055, 0.0, g * 0.22), V(-0.02, -0.005, g * 0.28), V(-0.03, -0.008, g * 0.4)], 0.008, g > 0 ? STEEL : ALLOY); H.soft(0.045, 0.05, 0.05, 0.012, MATT, M(-0.06, 0, g * 0.235)); }); H.box(0.012, 0.012, 0.016, RED, M(-0.075, 0.028, -0.235)); H.box(0.012, 0.012, 0.016, fin(0x2f9e4f, 0.4), M(-0.055, 0.028, -0.235));
  // Nozzle about its swivel, bucket about its hinge.
  const Z = new Kit(); Z.put(new THREE.CylinderGeometry(0.06, 0.088, 0.17, hi ? 18 : 10, 1, true).rotateZ(Math.PI / 2), ALLOY, M(-0.085)); Z.put(new THREE.TorusGeometry(0.061, 0.007, 6, 18).rotateY(Math.PI / 2), STEEL, M(-0.17)); Z.box(0.05, 0.02, 0.02, STEEL, M(-0.03, 0, 0.095));
  const R = new Kit(); R.put(patch((u, v) => { const a = lerp(-1.25, 1.25, u), b = lerp(-0.25, 1.15, v); return [-0.13 * Math.cos(a) * Math.cos(b) - 0.09, 0.13 * Math.sin(b) - 0.01, 0.125 * Math.sin(a)]; }, 10, 7, 0), MATT); R.both((g) => R.put(slab([[0.0, -0.018], [0.0, 0.018], [-0.16, 0.04], [-0.17, -0.02]], 0.006, 0.002), MATT, M(0, 0, g * 0.115)));
  // Keeps the sea out of the footwells.
  const lp: number[] = [], li: number[] = [], m = 20; for (let i = 0; i <= m; i++) { const s = lerp(0.03, 0.97, i / m), w = Math.max(0.02, h.half(s) - 0.03); for (const z of [-1, 1]) lp.push(h.x(s), h.sheer(s) + 0.01, z * w); if (i < m) li.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3); } const lid = new THREE.BufferGeometry(); lid.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); lid.setIndex(li); void S;
  done = { body: B.build(0.035, undefined, [F]), fine: F.build(0.035, undefined, [B]), glass: G.build(), bar: H.build(), nozzle: Z.build(), bucket: R.build(), lid }; for (const g of Object.values(done)) g.userData.shared = true; return done;
}
