import type { Steps } from './steps.ts';
import { HARBOURS } from '../sim/world.ts';
import { ASHARA, OASIS } from '../sim/desertLand.ts';
import { BOARDS, Builder, CLAP, PLASTER, ROPE, STONE, THATCH, skin, type P3, type Skin } from './build.ts';
import { side } from './houses.ts';
import type { Country, Site } from './villages.ts';

type Rnd = () => number;
const pick = <T>(r: Rnd, l: readonly T[]) => l[Math.floor(r() * l.length)];
const LIGHT = [0xf3eee2, 0xeee6d6, 0xf6f2ea, 0xe9dcc4], EARTH = [0xd0a678, 0xc3966a, 0xdab58a, 0xc9a078, 0xb98a60], RED = [0xc98a62, 0xbf7c55, 0xd49b70, 0xb87350];
const TEAK = 0x6b4a30, POLE = 0x8a6b48, DARK = 0x2b221b, DOORS = [0x5c7f7a, 0x6b4a30, 0x3f6f86, 0x7b5a3a, 0x8a6b48];

/** Block of mud brick: its walls lean in a little and the roof lies sunk behind a parapet. */
function block(b: Builder, x: number, z: number, w: number, d: number, h: number, foot: number, k: Skin, r: Rnd, beams = true, y = 0) {
  const t = 0.05 * h, X = w / 2, Z = d / 2, low = -foot * 0.05, c = (i: number, j: number, u: number): P3 => { const o = u ? t : low; return [x + i * (X - o), y + (u ? h : -foot), z + j * (Z - o)]; }, R: [number, number][] = [[-1, 1], [1, 1], [1, -1], [-1, -1]], roof = skin(0xcdb592, PLASTER), T = 0.24, p = 0.35 + r() * 0.35, u = (i: number, j: number, v: number, q = 0): P3 => [x + i * (X - t - q), y + v, z + j * (Z - t - q)];
  for (let i = 0; i < 4; i++) {
    const [a, e] = [R[i], R[(i + 1) % 4]]; b.quad(c(...a, 0), c(...e, 0), c(...e, 1), c(...a, 1), k, [[9, 0], [9, 0], [9, h], [9, h]]);
    b.quad(u(...a, h), u(...e, h), u(...e, h + p), u(...a, h + p), k); b.quad(u(...a, h + p), u(...e, h + p), u(...e, h + p, T), u(...a, h + p, T), k); b.quad(u(...e, h, T), u(...a, h, T), u(...a, h + p, T), u(...e, h + p, T), k, [[0.3, 0], [0.3, 0], [9, 9], [9, 9]]);
  }
  b.quad(u(-1, 1, h, T), u(1, 1, h, T), u(1, -1, h, T), u(-1, -1, h, T), roof);
  if (beams) for (let q = -X + 0.7; q < X - 0.5; q += 0.95) for (const s of [-1, 1]) b.box(x + q, y + h - 0.32, z + s * (Z - t + 0.14), 0.13, 0.13, 0.4, skin(POLE));
}
/** Small deep-set windows, some with a lattice, some with a shutter half open. */
function holes(b: Builder, w: number, d: number, floors: number, fh: number, r: Rnd, frame: number, door = true) {
  for (const i of [0, 1, 2, 3]) {
    const s = side(b, i, w, d), n = Math.max(1, Math.floor(s.L / 2.6)), at = i === 0 && door ? Math.floor(r() * n) : -1;
    for (let f = 0; f < floors; f++) for (let k = 0; k < n; k++) {
      const u = (k - (n - 1) / 2) * 2.5, lean = -0.05 * (f * fh + 1.4);
      if (!f && k === at) { s.plate(u, 0, 1.5, 2.35, skin(DARK), 0.02); s.plate(u, 0, 1.16, 2.15, skin(frame, BOARDS), 0.05); continue; }
      if (r() < (f ? 0.18 : 0.5)) continue; const y = f * fh + 1.25, q = r();
      if (q < 0.3) { s.plate(u, y, 0.72, 1.05, skin(DARK), lean + 0.02); for (const v of [-0.19, 0, 0.19]) s.plate(u + v, y, 0.05, 1.05, skin(frame), lean + 0.05); for (const v of [0.25, 0.5, 0.75]) s.plate(u, y + v, 0.72, 0.05, skin(frame), lean + 0.055); }
      else { b.window(s.at(u, y, lean), s.t, 0.66, 0.95, frame, 2, 2); if (q > 0.62) for (const v of [-1, 1]) s.plate(u + v * 0.52, y, 0.34, 0.95, skin(frame, CLAP), lean + 0.04); }
    }
  }
}
/** Canvas on four poles. */
function awning(b: Builder, x: number, y: number, z: number, w: number, d: number, c: number, r: Rnd) {
  const h = 2.35, sag = 0.25, k = skin(c, ROPE); for (const i of [-1, 1]) for (const j of [-1, 1]) b.post(x + i * w / 2, y - 1, z + j * d / 2, h + 1 + 0.1, 0.05, skin(POLE), 5);
  const n = 5, rows: P3[][] = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => { const u = i / n, v = j / n; return [x + (u - 0.5) * w, y + h - sag * 16 * u * (1 - u) * v * (1 - v) + 0.05 * Math.sin(u * 9 + r()), z + (v - 0.5) * d] as P3; })); b.patch(rows, k); b.patch(rows.map((q) => q.map(([a, e, f]) => [a, e - 0.03, f] as P3)), k, true);
}
/** Shaft that catches the breeze above the roofs and leads it down into the house. */
function windTower(b: Builder, x: number, y: number, z: number, k: Skin, h: number) {
  const w = 2.3; block(b, x, z, w, w, h, 0, k, () => 0.2, false, y); b.sub(x, z, 0, () => { for (let i = 0; i < 4; i++) { const s = side(b, i, w, w); for (const u of [-0.55, 0, 0.55]) s.plate(u, h * 0.5, 0.32, h * 0.42, skin(DARK), -0.04 * h * 0.9 + 0.03); } for (const q of [0.42, 0.95]) b.beam([-w * 0.6, h * q, 0], [w * 0.6, h * q, 0], 0.1, skin(POLE)); }, y);
}
/** Flat-roofed house of one or two storeys with an outside stair, a wall round the yard or a shelter on the roof. */
export function flat(b: Builder, r: Rnd, foot: number, tones: readonly number[], o: { w?: number; d?: number; two?: boolean; rich?: boolean } = {}) {
  const w = o.w ?? 7 + r() * 4, d = o.d ?? 6 + r() * 2.5, two = o.two ?? r() > 0.55, fh = 3.1, h = two ? 6.1 : 3.25, k = skin(pick(r, tones), PLASTER), door = pick(r, DOORS), s = r() > 0.5 ? 1 : -1;
  block(b, 0, 0, w, d, h, foot, k, r); holes(b, w, d, two ? 2 : 1, fh, r, door);
  if (r() > 0.35) { const bw = 3.2 + r() * 2; block(b, s * (w / 2 + bw / 2 - 0.25), -d * 0.1, bw, d * 0.75, two ? 3.2 : 2.6, foot, k, r, !two); }
  if (two && r() > 0.45) for (let i = 0; i < 9; i++) b.box(-s * (w / 2 + 0.5), -foot, d / 2 - 0.4 - i * 0.5, 1.05, foot + 0.35 * (i + 1), 0.52, k);
  if (r() > 0.55) awning(b, 0, h, 0, w * 0.55, d * 0.6, pick(r, [0xd9c9a4, 0xb5653f, 0xe8e0cc, 0x7f9a93]), r);
  else if (o.rich || r() > 0.86) windTower(b, -s * w * 0.24, h, -d * 0.18, k, 4 + r() * 1.6);
  if (r() > 0.6) { const L = 5 + r() * 3; for (const q of [-1, 1]) b.box(q * (w / 2 - 0.15), -foot, d / 2 + L / 2, 0.3, foot + 1.7, L, k); b.box(-w * 0.32, -foot, d / 2 + L, w * 0.36, foot + 1.7, 0.3, k); b.box(w * 0.32, -foot, d / 2 + L, w * 0.36, foot + 1.7, 0.3, k); }
  for (let i = 0; i < 3; i++) if (r() > 0.4) b.lathe(-w * 0.3 + i * 0.7, 0, d / 2 + 0.7, [[0.12, 0], [0.26, 0.22], [0.24, 0.42], [0.1, 0.56], [0.14, 0.64], [0, 0.64]], skin(pick(r, [0xa8623e, 0xb9764c, 0x8f5a3c])), 9);
}
/** Row of arches along the water front, stores behind. */
function arcade(b: Builder, r: Rnd, foot: number, w: number, k: Skin) {
  const d = 8, h = 4.3, n = Math.round(w / 3.4), s = w / n; block(b, 0, -1.4, w, d - 2.8, h, foot, k, r, false); b.box(0, h - 0.35, d / 2 - 1.5, w, 0.35, 3, k, skin(0xcdb592, PLASTER), { bottom: true }); b.box(0, h, d / 2 - 0.15, w, 0.5, 0.3, k);
  for (let i = 0; i <= n; i++) b.box(-w / 2 + i * s, -foot, d / 2 - 0.3, 0.55, foot + h - 0.3, 0.6, k);
  for (let i = 0; i < n; i++) { const x = -w / 2 + (i + 0.5) * s, R = s / 2 - 0.27, top = h - 0.35, y = top - R - 0.15; for (let q = 0; q < 8; q++) { const a = Math.PI * (q / 8), e = Math.PI * ((q + 1) / 8), A: P3 = [x + Math.cos(a) * R, y + Math.sin(a) * R, d / 2], E: P3 = [x + Math.cos(e) * R, y + Math.sin(e) * R, d / 2]; b.quad(A, [A[0], top, d / 2], [E[0], top, d / 2], E, k); b.quad(A, E, [E[0], E[1], d / 2 - 0.6], [A[0], A[1], d / 2 - 0.6], k); } b.quad([x - 1, 0, -1.4 + (d - 2.8) / 2 + 0.03], [x + 1, 0, -1.4 + (d - 2.8) / 2 + 0.03], [x + 1, 2.5, -1.4 + (d - 2.8) / 2 - 0.1], [x - 1, 2.5, -1.4 + (d - 2.8) / 2 - 0.1], skin(pick(r, DOORS), BOARDS)); }
}
/** Square look-out from the days when the harbour watched the sea. */
function lookout(b: Builder, foot: number, k: Skin, h = 15) { block(b, 0, 0, 6.4, 6.4, h, foot, k, () => 0.6); b.lift(h + 0.1, () => { block(b, 0, 0, 3.4, 3.4, 3, 0, k, () => 0.4); }); b.sub(0, 0, 0, () => { for (let i = 0; i < 4; i++) { const s = side(b, i, 6.4, 6.4); for (const y of [4.5, 8.4, 12]) s.plate(0, y, 0.42, 1.1, skin(DARK), -0.05 * y - 0.02); } side(b, 0, 6.4, 6.4).plate(0, 0, 1.5, 2.5, skin(TEAK, BOARDS), 0.04); }); }
/** Shade of palm fronds on poles, with nets and fish traps under it. */
function shade(b: Builder, r: Rnd, w = 5, d = 3.4) { for (const i of [-1, 0, 1]) for (const j of [-1, 1]) b.post(i * w / 2, -1, j * d / 2, 3.35, 0.07, skin(POLE), 5); b.box(0, 2.3, 0, w + 0.7, 0.18, d + 0.8, skin(0xb8a077, THATCH), skin(0xc4ad82, THATCH), { bottom: true }); for (let i = 0; i < 3; i++) if (r() > 0.3) b.lathe(-w * 0.3 + i * w * 0.3, 0, (r() - 0.5) * d * 0.5, [[0.55, 0], [0.55, 0.4], [0.35, 0.75], [0, 0.85]], skin(0x9b9384, ROPE), 9); }
/** Goats' hair tent, low at the back and open towards the lee. */
function tent(b: Builder, r: Rnd) {
  const w = 8 + r() * 3, d = 4.6, k = skin(pick(r, [0x3a2c22, 0x5a4330, 0xcbb791]), ROPE), n = 8, Y = (u: number, v: number) => (1.9 + 0.35 * Math.cos(u * Math.PI * 4)) * Math.sin(Math.PI * (0.12 + 0.76 * v)) ** 0.6 * (0.9 + 0.1 * Math.cos((u - 0.5) * 3)), rows: P3[][] = Array.from({ length: n * 2 + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => { const u = i / n / 2, v = j / n; return [(u - 0.5) * w, Y(u, v), (v - 0.5) * d] as P3; }));
  b.patch(rows, k); b.patch(rows, k, true); b.wall([w / 2, 0, -d / 2], [-w / 2, 0, -d / 2], 1.15, k); b.wall([-w / 2, 0, -d / 2], [w / 2, 0, -d / 2], 1.15, k); for (const q of [-0.25, 0, 0.25]) b.post(q * w, -0.5, d * 0.36, 2.4, 0.05, skin(POLE), 5); for (const q of [-1, -0.5, 0, 0.5, 1]) for (const s of [-1, 1]) b.beam([q * w / 2, 1.2, s * d / 2], [q * w * 0.56, -0.1, s * (d / 2 + 2.2)], 0.025, skin(0x8a7a5c)); b.box(0, 0.02, 0, w * 0.7, 0.05, d * 0.6, skin(pick(r, [0x8e2f26, 0x33586b, 0xa8623e]), ROPE));
}
const palms = (s: Site | Country, r: Rnd, x: number, z: number, n: number, spread: number) => { for (let i = 0; i < n; i++) s.bush('palm', x + (r() - 0.5) * spread, z + (r() - 0.5) * spread, 7 + r() * 5, r); };

export function* settle(s: Site): Steps {
  const { b, r, index, face, turn, spot, line, lots, front, moor, alongside, ux, uz, tx, tz } = s, town = index === 0 || index === 2, lagoon = index === 3, tones = index === 2 ? [...RED, ...EARTH] : index === 4 ? LIGHT : index === 1 ? [...EARTH, ...EARTH, ...LIGHT] : [...LIGHT, ...LIGHT, ...EARTH], wall = skin(index === 2 ? 0xd8b089 : 0xe4d6bb, STONE);
  if (town) {
    yield; s.quay(-62, 62, 1.4, wall, wall); const p = s.site(lots({ rows: 5, gap: 20, first: 30, deep: 15, reach: 80, thin: 0 }).filter((l) => Math.abs(l.k) > 0), 7, 7, 5, true); if (p) { s.land.take(p.x, p.z, 7); b.at(p.x, p.y, p.z, p.ry); lookout(b, p.foot, skin(tones[0], PLASTER), index ? 17 : 14); }
    yield; for (const [t, w] of [[-34, 26], [30, 21]]) { const q = line(t); if (q > -100) s.build({ ...spot(t, q - 13), ry: face + turn(t) }, w, 8, 4, (f) => arcade(b, r, f, w, skin(tones[1], PLASTER))); }
    yield; for (let i = 0; i < 8; i++) { const t = -56 + i * 16; if (Math.abs(t) > 9) palms(s, r, spot(t, line(t) - 5.5).x, spot(t, line(t) - 5.5).z, 1, 1); }
    yield; front(-58, 58, 9, (t, q) => { if (Math.abs(t) < 9 || r() < 0.45) return; const p = spot(t, q - 4.6), y = Math.max(1.4, s.ground(p.x, p.z)); if (!s.land.free(p.x, p.z, 2.4)) return; s.land.take(p.x, p.z, 2.4); b.at(p.x, y, p.z, face + turn(t)); if (r() > 0.4) { awning(b, 0, 0, 0, 3, 2.2, pick(r, [0xb5653f, 0xe8e0cc, 0x4f7f8a, 0xd8b25a, 0xd9c9a4]), r); b.box(0, 0, 0, 2.2, 0.8, 0.9, skin(TEAK, BOARDS), skin(pick(r, [0xc9803c, 0x9aa85a, 0xb0432f, 0xd9b45c]))); } else for (let i = 0; i < 4; i++) b.box((r() - 0.5) * 2, i > 2 ? 0.7 : 0, (r() - 0.5) * 1.6, 0.8, 0.7, 0.7, skin(pick(r, [0x9a7a52, 0x7f6644, 0xb0946a]), BOARDS), undefined, { ry: r() }); });
  } else front(-85, 85, 11, (t, q) => { if (Math.abs(t) < 8 || r() < 0.4) return; const p = spot(t, q - 6 - r() * 5), y = s.ground(p.x, p.z); if (y < 0.7 || y > 4.5 || !s.land.free(p.x, p.z, 3)) return; s.land.take(p.x, p.z, 3.4); b.at(p.x, y, p.z, face + turn(t)); if (r() > 0.45) shade(b, r); else b.at2(-Math.PI / 2 + r() * 0.5, () => { s.craft('pointu'); }); });
  // The lanes behind: house by house, close together because shade is worth more than a view.
  const rows = town ? 8 : lagoon ? 4 : 5; for (const l of lots({ rows, gap: town ? 12.2 : 14.5, first: town ? 24 : 21, deep: town ? 12.5 : 15, reach: town ? 128 : 90, thin: town ? 0.95 : 0.85 })) if (s.build(l, 8.5, 7.5, 4.8, (f) => flat(b, r, f, tones, { rich: town && l.row < 3 && r() > 0.7 })) && r() > 0.66) palms(s, r, l.x + ux * 7 + tx * 5, l.z + uz * 7 + tz * 5, 1, 3);
  yield; palms(s, r, spot(-60, line(-60) - 20).x, spot(-60, line(-60) - 20).z, town ? 9 : 14, 60); palms(s, r, spot(55, line(55) - 16).x, spot(55, line(55) - 16).z, town ? 6 : 12, 50);
  yield; moor(['pointu', 'pointu', 'pointu', 'skiff', 'pointu'], [...alongside, [44, 58, false], [60, -64, false], [36, 80, false], [52, -84, false]]);
}
/** The oasis and its houses, tents by the tracks, and a guard hut at each airfield. */
export function* wild(c: Country): Steps {
  const { r } = c, O = OASIS, to = Math.atan2(ASHARA.x - O.x, ASHARA.z - O.z), village = (n: number, a0: number, spread: number, r0: number, r1: number) => { for (let i = 0, k = 0; i < n * 9 && k < n; i++) { const a = a0 + (r() - 0.5) * spread, q = r0 + r() ** 1.3 * (r1 - r0), x = O.x + Math.sin(a) * q, z = O.z + Math.cos(a) * q; if (c.place(x, z, a + Math.PI + Math.round((r() - 0.5) * 2.4) * 1.57 + (r() - 0.5) * 0.2, 8.5, 7.5, 3.4, (b, f) => flat(b, r, f, [...EARTH, ...EARTH, ...EARTH, 0xeee6d6], { rich: r() > 0.9 }), 1)) { k++; if (r() > 0.6) palms(c, r, x + 6, z + 5, 2, 7); } } };
  yield; village(46, to, 1.5, 205, 330); village(14, to + 2.6, 0.9, 215, 300);
  yield; c.place(O.x + Math.sin(to - 0.5) * 235, O.z + Math.cos(to - 0.5) * 235, to, 7, 7, 4, (b, f) => lookout(b, f, skin(EARTH[2], PLASTER), 13), 1);
  yield; c.tries(5000, 22, (x, z, h, s, d) => h > 1.6 && h < 30 && s < 0.1 && d > 60 && d < 1500 && HARBOURS.every((q) => Math.hypot(q.x - x, q.z - z) > 260), (x, z) => { const a = r() * 6.28; let ok = false; for (let i = 0; i < 1 + r() * 3; i++) ok = c.place(x + i * 13 * Math.cos(a), z - i * 13 * Math.sin(a), a + (r() - 0.5) * 0.5, 10, 6, 2.2, (b) => tent(b, r), 1.2) || ok; if (ok && r() > 0.5) palms(c, r, x + 12, z + 12, 3, 16); return ok; });
  yield; c.shoreline(r, 16, (x, z, ry) => { const p = { x: x - Math.sin(ry) * 13, z: z - Math.cos(ry) * 13 }, y = c.ground(p.x, p.z); if (y < 0.9 || y > 4) return; const b = c.square(p.x, p.z); b.at(p.x, y, p.z, ry); shade(b, r); });
}

