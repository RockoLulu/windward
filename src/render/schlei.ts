import * as THREE from 'three';
import { patches } from '../sim/cover.ts';
import { hash2, mulberry, vnoise } from '../sim/math.ts';
import { fronted, pierLamps, ports, quayLamps, reserved } from '../sim/ports.ts';
import { BLOCKS, PLACES, TURBINES } from '../sim/schlei-data.ts';
import { groundAt, HAITHABU, schleiMap } from '../sim/schlei.ts';
import { townPier } from '../sim/schleswig.ts';
import { terrainHeight } from '../sim/world.ts';
import { BOARDS, BRICK, PLASTER, STONE, THATCH, TILES, skin, type Builder, type P3 } from './build.ts';
import { drawPort } from './docks.ts';
import type { Plant, Planting } from './flora.ts';
import { daneFarm, daneHouse, gabled, lampPost } from './houses.ts';
import * as L from './landmarks.ts';
import type { Relief } from './relief.ts';
import type { Steps } from './steps.ts';
import { furnishTown } from './schleswig.ts';
import type { Lamp, Spinner } from './villages.ts';

type Rnd = () => number;
/** What the settlement lends for building: a mesh per square of country, level floors, and lists for things that move or shine. */
export interface Site {
  square(x: number, z: number): Builder; build(b: Builder, l: { x: number; z: number; ry: number }, w: number, d: number, drop: number, f: (foot: number) => void, low?: number): boolean;
  land: Relief; plants: Planting; high: boolean; lamps: Lamp[]; spinners: Spinner[]; /** Yachts in their berths: x, z, heading, length. */ berths: number[][];
}
/** Open sea rather than the Schlei. */
const seaside = (x: number, z: number) => x > 13430 || (x > 12300 && z > -8650) || (x > 1000 && z > 5300 + (12000 - x) * 0.72);
const near = (x: number, z: number, k: [number, number, number]) => (x - k[0]) ** 2 + (z - k[1]) ** 2 < k[2] ** 2;
/** Old parts with small, close houses; thatched villages. */
const OLD: [number, number, number][] = [[-16301, 8060, 210], [6780, -5010, 420], [6830, -8640, 330], [10560, -11030, 330], [-16650, 7950, 330]], REED: [number, number, number][] = [[2130, -1000, 420], [-7100, 7000, 260], [-5160, 1300, 420], [-12100, 8800, 300], [3890, -2030, 300]];
const WALLS = [0xf0ece0, 0xf0ece0, 0xe9dfc4, 0xe0c07a, 0xd9b0a0, 0xc9d2cc], ROOFS = [0xf0a88c, 0xf0a88c, 0xe09070, 0x8a8c90, 0x6f6a68];

/** A house for the middle distance: walls, roof, a few windows. */
function plain(b: Builder, r: Rnd, foot: number, w: number, d: number, old: boolean, thatch: boolean, detail: number) {
  const brick = r() < (old ? 0.4 : 0.66), wall = brick ? skin(r() < 0.82 ? 0xb4553c : 0xdcc394, BRICK) : skin(WALLS[Math.floor(r() * WALLS.length)], PLASTER), h = old ? 2.7 : 2.6 + (r() < 0.22 ? 2.6 : 0), rise = thatch ? 4.2 : d * (0.36 + r() * 0.16), roof = thatch ? skin(0xb5a68c, THATCH) : skin(ROOFS[Math.floor(r() * ROOFS.length)], TILES), X = w / 2, Z = d / 2, o = 0.4, e = (o * rise) / Z, H = h + rise;
  b.wall([-X, -foot, Z], [X, -foot, Z], h + foot, wall); b.wall([X, -foot, -Z], [-X, -foot, -Z], h + foot, wall);
  for (const s of [-1, 1]) { const x = s * X; b.wall([x, -foot, s * Z], [x, -foot, -s * Z], h + foot, wall, false); b.tri([x, h, s * Z], [x, h, -s * Z], [x, H, 0], wall); b.quad([-(X + o) * s, h - e, s * (Z + o)], [(X + o) * s, h - e, s * (Z + o)], [(X + o) * s, H, 0], [-(X + o) * s, H, 0], roof); }
  if (!detail) return; b.box(w * 0.12, H - 0.9, 0, 0.6, 1.7, 0.6, skin(0x9a4a34, BRICK)); if (detail < 2) return; for (const s of [-1, 1]) for (const u of [-w * 0.27, w * 0.24]) b.window([u, 0.9, s * Z], [s, 0, 0], 1.7, 1.25, 0xe6e3da, 3, 2); for (const s of [-1, 1]) b.window([s * X, h + 0.3, 0], [0, 0, -s], 1, 1.1, 0xe6e3da);
}

export function* furnishSchlei(q: Site): Steps {
  const { land, plants, high } = q, r = mulberry(8848), m = schleiMap(), tree = (k: Plant, x: number, z: number, s: number) => { const h = terrainHeight(x, z); if (h > 0.5) plants.add(k, x, h - 0.15, z, s, 0.9 + r() * 0.3, r() * 6.28, r()); };
  const put = (x: number, z: number, deg: number, w: number, d: number, f: (b: Builder, foot: number) => void, r0 = Math.hypot(w, d) * 0.45) => {
    const b = q.square(x, z), ry = Math.PI / 2 - (deg * Math.PI) / 180, c = Math.cos(ry), s = Math.sin(ry); let lo = 1e9, hi = -1e9; for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) { const h = Math.max(0.9, terrainHeight(x + (c * i * w + s * j * d) / 2, z + (-s * i * w + c * j * d) / 2)); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    const y = level(lo, hi) + 0.2; for (let t = -w / 2; t <= w / 2; t += Math.max(4, d * 0.7)) land.take(x + c * t, z - s * t, Math.min(r0, d * 0.65 + 2)); b.at(x, y, z, ry); f(b, y - lo + 1); return y;
  }, mark = (n: string, f: (b: Builder, foot: number, w: number, d: number) => void, flip = 0) => { const [x, z, a, w, d] = PLACES[n]; return put(x, z, a + flip, w, d, (b, foot) => f(b, foot, w, d)); };

  // Landmarks first, so that nothing else takes their place.
  yield; mark('dom', (b, f) => L.cathedral(b, f)); mark('gottorf', (b, f) => L.gottorf(b, f, r)); mark('globus', (b, f) => L.globeHouse(b, f, r)); mark('nydam', (b, f, w, d) => L.warehouse(b, w, d, 2, f, r)); mark('wikingturm', (b, f) => L.wikingturm(b, f)); mark('wasserturm', (b, f) => L.waterTower(b, f));
  const { FIELD, RED, WHITE, REDTILE, SLATES } = L.SKINS, tar = skin(0x5a5048, SLATES.m);
  yield; mark('haddeby', (b, f, w, d) => { L.village(b, w, d, { nave: FIELD, tower: FIELD, th: 0, sh: 0, tw: 0, roof: REDTILE, helm: tar }, f); b.box(-9, 9.5, 0, 3, 5, 3, skin(0x4a4038, BOARDS)); L.spire(b, -9, 14.5, 0, 2.5, 5.5, tar, 4); });
  yield; mark('michaelis', (b, f, w, d) => { L.village(b, w, d, { nave: RED, tower: RED, th: 0, sh: 0, tw: 0, roof: REDTILE, helm: SLATES }, f); L.spire(b, 0, 13, 0, 1.8, 7, SLATES, 8); }); mark('holmKapelle', (b, f, w, d) => { gabled(b, { w, d, h: 4, rise: 4.4, wall: WHITE, roof: REDTILE, trim: 0xe6e3da, foot: f }); b.box(-3, 7.6, 0, 1.6, 2.4, 1.6, WHITE); L.spire(b, -3, 10, 0, 1.4, 3, SLATES, 4); });
  yield; mark('sieseby', (b, f, w, d) => L.village(b, w, d, { nave: skin(0xece6da, STONE), tower: RED, th: 13, sh: 8, tw: 7.5, roof: REDTILE, helm: SLATES }, f)); mark('karby', (b, f, w, d) => L.village(b, w, d, { nave: FIELD, tower: RED, th: 20, sh: 22, tw: 8, roof: REDTILE, helm: SLATES, eight: true }, f));
  for (const [n, sh] of [['borenKirche', 0], ['ulsnis', 0], ['brodersby', 0]] as const) { mark(n, (b, f, w, d) => L.village(b, w, d, { nave: FIELD, tower: FIELD, th: 0, sh, tw: 0, roof: REDTILE, helm: tar }, f)); const [x, z] = PLACES[n]; put(x - 21, z + 14, 90, 9, 9, (b, f) => L.bellCage(b, f)); }
  yield; mark('maasholm', (b, f, w, d) => { gabled(b, { w, d, h: 4.2, rise: 4, wall: RED, roof: REDTILE, trim: 0xe6e3da, foot: f }); b.box(-w / 2, -f, 0, 3, 9.5 + f, 3, RED); L.spire(b, -w / 2, 9.5, 0, 2.4, 4.5, SLATES, 4); });
  yield; mark('nicolaiKappeln', (b, f) => L.nicolai(b, f)); mark('schifferkirche', (b, f) => L.schifferkirche(b, f));
  const mill = (n: string, big: boolean) => { const [x, z] = PLACES[n], deg = big ? 25 : 40; let hub: P3 = [0, 0, 0]; const y = put(x, z, deg, 11, 11, (b, f) => { hub = big ? L.amanda(b, f) : L.smock(b, f); }), ry = Math.PI / 2 - (deg * Math.PI) / 180; q.spinners.push({ kind: 'sails', x: x + Math.sin(ry) * hub[2], y: y + hub[1], z: z + Math.cos(ry) * hub[2], ry }); }; mill('amanda', true); for (const n of ['lindauMuehle', 'anna', 'nicola', 'grumby']) mill(n, false);
  yield; mark('silo', (b, f) => L.silo(b, f, 0.85)); put(7010, -8790, 98, 26, 14, (b, f) => L.silo(b, f, 1)); put(6934, -8662, 100, 30, 13, (b, f) => L.warehouse(b, 30, 13, 4, f, r));
  yield; mark('bienebek', (b, f, w, d) => L.manor(b, w, d, 2, WHITE, REDTILE, f, r), 180); mark('stubbe', (b, f, w, d) => L.manor(b, w, d, 2, RED, SLATES, f, r)); mark('karlsburg', (b, f, w, d) => L.manor(b, w, d + 3, 2, WHITE, SLATES, f, r)); mark('schoenhagen', (b, f, w, d) => L.manor(b, w, d, 3, WHITE, SLATES, f, r)); put(-9110, 10340, 98, 62, 14, (b, f) => L.manor(b, 62, 14, 2, WHITE, SLATES, f, r), 9);
  yield; mark('pamir', (b, f, w) => L.resort(b, w, 15, 4, f, r)); mark('passat', (b, f, w) => L.resort(b, w, 15, 4, f, r)); for (const [x, z, a, w, d, n] of BLOCKS) if (w < 90) put(x, z, a, Math.max(w, d), Math.min(w, d), (b, f) => L.flats(b, Math.max(w, d), Math.min(w, d), n, f, [0xc9c3b6, 0xb9a898, 0xd6d2c8][Math.floor(r() * 3)]));
  // Boat sheds of the yards at Arnis, below Kappeln, above it and at Maasholm.
  for (const [x, z, deg, w, d, c] of [[6735, -4990, 45, 34, 17, 0xb9c4c2], [6806, -5216, 45, 26, 15, 0x6d8597], [6882, -5188, 45, 28, 15, 0xc9c6bb], [6792, -7482, 40, 32, 17, 0x8fa39a], [7074, -9078, 5, 28, 14, 0xc2c7c6], [10402, -11188, 45, 30, 16, 0x7d8f9b]] as const) put(x, z, deg, w, d, (b, f) => L.boatHall(b, w, d, f, c));
  // Haithabu: seven houses down to the noor, and the landing stage.
  for (let i = 0; i < 7; i++) { const x = HAITHABU.x - 20 + (i % 3) * 20 - (i > 4 ? 14 : 0), z = HAITHABU.z - 22 + Math.floor(i / 3) * 20 + (i % 3) * 3; put(x, z, 78 + (i % 3) * 9, 13, 5, (b, f) => L.longhouse(b, f, 9 + (i % 4) * 2.4, 4.4 + (i % 3) * 0.5, i % 2 === 0)); }

  yield; yield* furnishTown(q); yield; yield* quays(q); yield; yield* piers(q, r); yield; for (const p of ports()) { drawPort((x, z) => q.square(x, z), p, 0.98); yield; } olpenitz(put, r); yield;
  // Pilot island: the pilots' house, a restaurant and sheds among a few wind-bent trees.
  put(13345, -9905, 20, 15, 7, (b, f) => L.pilotHouse(b, f, r)); put(13310, -9935, 100, 11, 7, (b, f) => daneHouse(b, r, f, { w: 11, thatch: false, frame: false })); for (let i = 0; i < 14; i++) tree('thorn', 13330 + (r() - 0.5) * 110, -9930 + (r() - 0.5) * 90, 3 + r() * 3);

  // Lime avenue of Arnis, from the church to the ferry end.
  { const P = m.houses.filter((h) => near(h.x, h.z, [6790, -5010, 330])); let x = 0, z = 0, a = 0, c = 0, e = 0; for (const h of P) { x += h.x / P.length; z += h.z / P.length; } for (const h of P) { a += (h.x - x) ** 2; c += (h.z - z) ** 2; e += (h.x - x) * (h.z - z); } const t = 0.5 * Math.atan2(2 * e, a - c), ux = Math.cos(t), uz = Math.sin(t); for (let s = -270; s <= 270; s += 11) for (const o of [-5.2, 5.2]) { const px = x + ux * s - uz * o, pz = z + uz * s + ux * o; if (terrainHeight(px, pz) > 1 && land.free(px, pz, 0.5)) { tree('beech', px, pz, 7 + r() * 2.5); land.take(px, pz, 1); } } }

  // Houses along the streets.
  for (const [i, h] of m.houses.entries()) {
    if (i % 6 === 5) yield;
    // Phones leave out the back rows of the towns, which stand behind others from the water.
    if (!land.visible(h.x, h.z)) continue; const d = land.inland(h.x, h.z); if (!high && (d > 1000 || (d > 260 && hash2(Math.floor(h.x), Math.floor(h.z), 3) < 0.55))) continue; const old = OLD.some((k) => near(h.x, h.z, k)), thatch = REED.some((k) => near(h.x, h.z, k)) ? r() < 0.8 : r() < 0.05, fine = d < (high ? 170 : 45), w = old ? 7.5 + r() * 2.5 : 9 + r() * 5, dp = old ? 6.6 : 7.6 + r() * 1.6, b = q.square(h.x, h.z);
    q.build(b, { x: h.x + (r() - 0.5) * 2, z: h.z + (r() - 0.5) * 2, ry: Math.PI / 2 - h.a + (r() < 0.5 ? Math.PI : 0) }, w, dp, 4, (f) => (fine ? daneHouse(b, r, f, { w, thatch, frame: thatch ? r() > 0.7 : r() > 0.94 }) : plain(b, r, f, w, dp, old, thatch, d < (high ? 1400 : 140) ? 2 : d < 260 ? 1 : 0)), 1.05);
    if (r() < (high ? 0.8 : 0.45) && d < 1100) { const a = r() * 6.28, x = h.x + Math.cos(a) * 11, z = h.z + Math.sin(a) * 11; if (land.free(x, z, 1.5)) { const big = r() < 0.62; tree(big ? 'beech' : 'thorn', x, z, big ? 7 + r() * 7 : 2.5 + r() * 2); } }
  }
  // Farmsteads of Angeln and Schwansen: four thatched or tiled wings, and the big barns.
  for (const [x, z] of m.farms) { yield; if (!land.visible(x, z) || land.inland(x, z) > 2400) continue; const a = r() * 6.28, b = q.square(x, z), d = land.inland(x, z); if (d < 700) { q.build(b, { x, z, ry: a }, 34, 34, 6, (f) => daneFarm(b, r, f), 1.4); for (let i = 0; i < 5; i++) { const t = r() * 6.28; tree('beech', x + Math.cos(t) * 28, z + Math.sin(t) * 28, 11 + r() * 7); } } else for (const [u, v, w, dp] of [[0, 13, 26, 11], [0, -14, 20, 9], [19, 0, 12, 22]]) { const c = Math.cos(a), s = Math.sin(a); q.build(b, { x: x + c * u + s * v, z: z - s * u + c * v, ry: a }, w, dp, 6, (f) => plain(b, r, f, w, dp, true, r() < 0.3, 0), 1.4); } }
  for (const [x, z] of TURBINES) if (land.inland(x, z) < 3500) { const b = q.square(x, z), y = terrainHeight(x, z), w = skin(0xe9ebea); b.at(x, y, z, 0); b.lathe(0, -2, 0, [[2.1, 0], [1.6, 32], [1.15, 62]], w, high ? 12 : 8); b.at2(-0.5 * Math.PI, () => b.box(0, 60, 0, 8.6, 2.9, 2.7, w, w, { bottom: true })); q.spinners.push({ kind: 'turbine', x: x - 5, y: y + 61.45, z, ry: -Math.PI / 2 }); }
}
const level = (lo: number, hi: number) => Math.max(lo + (hi - lo) * 0.6, hi - 1.6);

/** The naval base that became a resort: rows of flats and holiday houses round the basin. */
function olpenitz(put: (x: number, z: number, deg: number, w: number, d: number, f: (b: Builder, foot: number) => void) => number, r: Rnd) {
  for (const [x, z, a, w, n] of [[13180, -8620, 95, 46, 4], [13260, -8615, 95, 46, 4], [13340, -8600, 100, 42, 4], [13080, -8640, 92, 40, 3], [12960, -8650, 92, 40, 3], [12840, -8655, 92, 40, 3]] as const) if (terrainHeight(x, z) > 0.8) put(x, z, a, w, 13, (b, f) => L.resort(b, w, 13, n, f, r));
}

/** Landing stages, harbour moles and the yachts that lie at them. */
/** Town waterfronts: a wall of sheet piling with a paved promenade behind it, along the surveyed shore. */
function* quays(q: Site): Steps {
  const wall = skin(0x6f6a62, STONE), cap = skin(0xb9b4a8, STONE), pave = skin(0xa59a8c, STONE), post = skin(0x2f3334);
  for (const ring of schleiMap().water) { let turn = 0; for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; turn += a[0] * b[1] - b[0] * a[1]; } const s = turn > 0 ? 1 : -1;
    for (let i = 0; i < ring.length; i++) {
      if (i % 16 === 15) yield; const a = ring[i], c = ring[(i + 1) % ring.length], mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2, S = Math.hypot(c[0] - a[0], c[1] - a[1]); if (!fronted(mx, mz, S)) continue;
      // Unit vector along the shore and the one towards the water.
      const ux = (c[0] - a[0]) / S, uz = (c[1] - a[1]) / S, nx = -uz * s, nz = ux * s, Y = 1.55, n = Math.max(1, Math.round(S / 12)), b = q.square(mx, mz), p = (t: number, o: number, y: number): P3 => [a[0] + ux * t + nx * o, y, a[1] + uz * t + nz * o]; b.at(0, 0, 0);
      const quad = (u: P3, v: P3, w: P3, z: P3, k: typeof wall) => (s > 0 ? b.quad(u, v, w, z, k) : b.quad(v, u, z, w, k)), back = (t: number) => { const o = p(t, -13, 0); return Math.max(Y, terrainHeight(o[0], o[2]) + 0.12); };
      quad(p(-1, 6, -2.5), p(S + 1, 6, -2.5), p(S + 1, 6, Y), p(-1, 6, Y), wall); quad(p(-1, 6, Y), p(S + 1, 6, Y), p(S + 1, 5.3, Y + 0.02), p(-1, 5.3, Y + 0.02), cap);
      for (let k = 0; k < n; k++) { const t0 = (k * (S + 2)) / n - 1, t1 = ((k + 1) * (S + 2)) / n - 1; quad(p(t0, 5.3, Y + 0.02), p(t1, 5.3, Y + 0.02), p(t1, -4, Y + 0.02), p(t0, -4, Y + 0.02), pave); quad(p(t0, -4, Y + 0.02), p(t1, -4, Y + 0.02), p(t1, -13, back(t1)), p(t0, -13, back(t0)), pave); const o = p((t0 + t1) / 2, 4.9, Y); b.post(o[0], Y, o[2], 0.5, 0.17, post); }
      for (let t = 0; t < S; t += 5) { const o = p(t, 0, 0); q.land.take(o[0], o[2], 7); }
    }
  }
}
function* piers(q: Site, r: Rnd): Steps {
  const { high } = q; for (const [x, z] of quayLamps()) { const b = q.square(x, z); b.at(0, 0, 0); lampPost(b, x, 1.55, z, 3.6, 0x33393b); } for (const [x, z] of pierLamps(high)) { const b = q.square(x, z); b.at(0, 0, 0); lampPost(b, x, 0.95, z, 2.1, 0x4a4f4e); }
  const m = schleiMap(), taken = new Map<number, number[]>(), key = (x: number, z: number) => Math.floor(x / 8) * 8192 + Math.floor(z / 8), hit = (x: number, z: number, R: number) => { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const t = taken.get(key(x + i * 8, z + j * 8)); if (t) for (let k = 0; k < t.length; k += 2) if ((t[k] - x) ** 2 + (t[k + 1] - z) ** 2 < R * R) return true; } return false; }, add = (x: number, z: number) => { const k = key(x, z), t = taken.get(k); if (t) t.push(x, z); else taken.set(k, [x, z]); };
  const deck = skin(0x9a8f7d, BOARDS), pile = skin(0x5f574c), rim = skin(0x746b5c), way = m.way.filter(([x]) => x > -17000);
  const wayGap = (x: number, z: number) => { let d = 1e9; for (let i = 1; i < way.length; i++) { const [a, b] = [way[i - 1], way[i]], ex = b[0] - a[0], ez = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez))); d = Math.min(d, Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t)); } return d; };
  for (const p of m.piers) if (!(p.kind & 3)) for (let i = 1; i < p.l.length; i++) { const [a, b] = [p.l[i - 1], p.l[i]], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2.5); for (let k = 0; k <= n; k++) add(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n); }
  for (const p of m.piers) {
    yield; if (townPier(p.l)) continue;
    const l = p.l, kind = p.kind & 3; let wet = 0, len = 0; for (let i = 0; i < l.length; i++) { if (terrainHeight(l[i][0], l[i][1]) < 0.3 || kind) wet++; if (i) len += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); } if (!wet) continue; const b = q.square(l[0][0], l[0][1]); b.at(0, 0, 0);
    if (kind) { mole(b, l, kind === 1, p.kind > 3); continue; }
    if (p.kind > 3) { // A platform or broad quay, drawn from its outline.
      if (l.length < 3) continue; const Y = 1.15, ring = l.map(([x, z]) => new THREE.Vector2(x, z)); if (THREE.ShapeUtils.area(ring) < 0) { ring.reverse(); } for (const t of THREE.ShapeUtils.triangulateShape(ring, [])) { const [u, v, w] = t.map((k) => [ring[k].x, Y, ring[k].y] as P3); b.tri(w, v, u, skin(0xa49a89, BOARDS)); } for (let i = 0; i < ring.length; i++) { const u = ring[i], v = ring[(i + 1) % ring.length]; b.wall([v.x, -3, v.y], [u.x, -3, u.y], 3 + Y, skin(0x8c8577, STONE), false); } continue;
    }
    const W = len > 45 ? 1.15 : 0.85, y = 0.95; 
    for (let i = 1; i < l.length; i++) {
      yield; const [a, c] = [l[i - 1], l[i]], S = Math.hypot(c[0] - a[0], c[1] - a[1]); if (S < 0.5) continue; const ux = (c[0] - a[0]) / S, uz = (c[1] - a[1]) / S, nx = -uz * W, nz = ux * W, at = (t: number, s: number, h = y): P3 => [a[0] + ux * t + nx * s, h, a[1] + uz * t + nz * s], up = Math.max(0, terrainHeight(a[0], a[1]) - y + 0.1);
      b.quad(at(0, 1, y + up), at(S, 1), at(S, -1), at(0, -1, y + up), deck, null, [[0, 0], [0, S], [W * 2, S], [W * 2, 0]].map(([u, v]) => [v, u]) as [number, number][]); for (const s of [-1, 1]) { const [f, e] = s < 0 ? [0, S] : [S, 0]; b.quad(at(f, s, y - 0.26), at(e, s, y - 0.26), at(e, s), at(f, s), rim); }
      for (let t = 2; t < S; t += high ? 7 : 14) for (const s of [-1, 1]) { const o = at(t, s, 0), g = terrainHeight(o[0], o[2]); if (g < 0.4) b.lathe(o[0], Math.max(-3.5, g - 0.5), o[2], [[0.13, 0], [0.12, y + 0.35 - Math.max(-3.5, g - 0.5)], [0, y + 0.4 - Math.max(-3.5, g - 0.5)]], pile, high ? 5 : 4); }
      // Boxes between posts, a yacht in most of them.
      if (len > 28) for (let t = 5; t < S - 2; t += 3.9 + r() * 0.5) for (const s of [-1, 1]) { const L0 = 7.4 + r() * r() * 5.6, o = W + 0.9 + L0 / 2, x = a[0] + ux * t - uz * s * o, z = a[1] + uz * t + ux * s * o, ex = a[0] + ux * t - uz * s * (o + L0 / 2), ez = a[1] + uz * t + ux * s * (o + L0 / 2); if (terrainHeight(x, z) > -0.75 || terrainHeight(ex, ez) > -0.7 || hit(x, z, 3.6) || hit(ex, ez, 3.4) || wayGap(ex, ez) < 34 || reserved(x, z)) continue; if (r() < 0.24) continue; add(x, z); add(ex, ez); add((x + a[0] + ux * t) / 2, (z + a[1] + uz * t) / 2); q.berths.push([x, z, Math.atan2(-ux * s, -uz * s) + (r() < 0.8 ? Math.PI : 0), L0]); }
    }
  }
  // Boats at their moorings off the villages, all with their bows to the west wind.
  for (const [x, z, n, R] of [[6480, -4640, 16, 260], [2250, -1400, 14, 260], [-7050, 7200, 10, 160], [-5200, 2100, 8, 220], [-10250, 9150, 10, 260], [-650, 520, 9, 200], [7250, -5900, 14, 260], [-9050, 9950, 14, 170], [9900, -10350, 12, 300], [-16000, 8650, 12, 260]] as const) for (let i = 0, k = 0; k < n && i < 200; i++) { const px = x + (r() - 0.5) * 2 * R, pz = z + (r() - 0.5) * 2 * R; if (terrainHeight(px, pz) > -1.5 || hit(px, pz, 8) || q.berths.some((o) => Math.hypot(o[0] - px, o[1] - pz) < 24) || wayGap(px, pz) < 60 || reserved(px, pz)) continue; q.berths.push([px, pz, Math.PI + (r() - 0.5) * 0.3, 7.5 + r() * 4]); k++; }
}
/** Rubble mole or low groyne along a line. */
function mole(b: Builder, l: [number, number][], big: boolean, shut: boolean) {
  if (shut) { const ring = l.map(([x, z]) => new THREE.Vector2(x, z)); if (ring.length < 3) return; if (THREE.ShapeUtils.area(ring) < 0) ring.reverse(); const Y = big ? 1.9 : 0.7; for (const t of THREE.ShapeUtils.triangulateShape(ring, [])) { const [u, v, w] = t.map((k) => [ring[k].x, Y, ring[k].y] as P3); b.tri(w, v, u, skin(0xa8a49a, STONE)); } for (let i = 0; i < ring.length; i++) { const u = ring[i], v = ring[(i + 1) % ring.length]; b.wall([v.x, -4, v.y], [u.x, -4, u.y], 4 + Y, skin(0x8f8b82, STONE), false); } return; }
  const pts: [number, number][] = []; for (let i = 0; i < l.length; i++) { if (i) { const n = Math.ceil(Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]) / 6); for (let k = 1; k < n; k++) pts.push([l[i - 1][0] + ((l[i][0] - l[i - 1][0]) * k) / n, l[i - 1][1] + ((l[i][1] - l[i - 1][1]) * k) / n]); } pts.push(l[i]); } if (pts.length < 2) return;
  const prof = big ? [[-7.2, -4.5], [-3.6, 0.3], [-1.9, 1.85], [1.9, 1.9], [3.6, 0.3], [7.2, -4.5]] : [[-2.4, -2], [-1, 0.35], [-0.5, 0.7], [0.5, 0.7], [1, 0.35], [2.4, -2]], k = skin(0xa39f95, STONE), N = pts.length - 1;
  const rows = pts.map((c, i) => { const a = pts[Math.max(0, i - 1)], e = pts[Math.min(N, i + 1)], L0 = Math.hypot(e[0] - a[0], e[1] - a[1]) || 1, nx = (e[1] - a[1]) / L0, nz = -(e[0] - a[0]) / L0, j = (o: number) => vnoise(c[0] * 0.4 + o * 9, c[1] * 0.4, 3) * (big ? 0.55 : 0.2); return prof.map(([o, y]) => [c[0] + nx * (o + j(o)), y + j(o + 3) * 0.6, c[1] + nz * (o + j(o))] as P3); });
  for (let i = 0; i < N; i++) for (let v = 0; v < 5; v++) b.quad(rows[i][v + 1], rows[i][v], rows[i + 1][v], rows[i + 1][v + 1], v === 2 && big ? skin(0xb3aea2, STONE) : k, null, [[i * 5, v * 4 + 4], [i * 5, v * 4], [i * 5 + 5, v * 4], [i * 5 + 5, v * 4 + 4]]);
  for (const [i, s] of [[0, 1], [N, -1]] as const) { const R = rows[i]; for (let v = 1; v < 4; v++) { const t: [P3, P3, P3] = [R[0], R[v], R[v + 1]]; if (s > 0) b.tri(t[0], t[1], t[2], k); else b.tri(t[2], t[1], t[0], k); } b.tri(R[0], s > 0 ? R[4] : R[5], s > 0 ? R[5] : R[4], k); }
}

/** Hedgerows between the fields whose middle lies so far from the water. */
export function* hedgeSchlei(put: (p: Plant, x: number, z: number, s: number, o?: { turn?: number; w?: number; sink?: number }) => boolean, land: Relief, r: () => number, [from, to]: [number, number], gap: number, seen: boolean): Steps {
  // Field edges are worked out as the ground shader does it, so that hedges stand where they are painted.
  const p = patches(), warp = (x: number, z: number) => [190 * p.sample(x / 3600, z / 3600), 190 * p.sample(z / 3100, x / 3100)], fr = (v: number) => v - Math.floor(v);
  for (let fj = -80; fj < 80; fj++, yield) for (let fi = -190; fi < 190; fi++) {
    const odd = ((fj % 2) + 2) % 2, spot = (u: number, v: number): [number, number] => { const a = (fi + u - 0.5 * odd) * 215, c = (fj + v) * 330, fx = (0.94 * a - 0.34 * c) / 0.9992, fz = (0.34 * a + 0.94 * c) / 0.9992; let x = fx, z = fz; for (let i = 0; i < 4; i++) { const w = warp(x, z); x = fx - w[0]; z = fz - w[1]; } return [x, z]; };
    if (fr(fr(Math.sin(fi * 12.7 + fj * 78.2) * 4371.5) * 7.7) < 0.22) continue; const [cx, cz] = spot(0.5, 0.5); if (Math.abs(cx) > 19000 || Math.abs(cz) > 12600 || land.inland(cx, cz) <= from || land.inland(cx, cz) > to) continue;
    for (const [u0, v0, u1, v1, len] of [[0, 0, 1, 0, 215], [0, 0, 0, 1, 330]]) for (let t = r() * gap; t < len; t += gap * (0.8 + r() * 0.5)) { const [x, z] = spot(u0 + ((u1 - u0) * t) / len, v0 + ((v1 - v0) * t) / len); if (groundAt(x, z) || (seen && !land.visible(x, z))) continue; const d = land.inland(x, z); if (d < 32) continue; const k = r(); put(k < 0.84 ? 'thorn' : 'beech', x, z, k < 0.84 ? 3 + r() * 2.8 : 9 + r() * 7, { w: 1.15 + r() * 0.35 }); }
  }
}

/** Beech woods where the map has them, hedgerows (Knicks) along the painted fields, reed along the quiet shores. */
export function* growSchlei(put: (p: Plant, x: number, z: number, s: number, o?: { turn?: number; w?: number; sink?: number }) => boolean, land: Relief, high: boolean): Steps {
  const r = mulberry(91), step = high ? 21 : 27, m = schleiMap();
  for (const w of m.woods) { yield; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of w) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (let j = Math.floor(z0 / step); j <= z1 / step; j++, yield) for (let i = Math.floor(x0 / step); i <= x1 / step; i++) { const x = (i + hash2(i, j, 5)) * step, z = (j + hash2(i, j, 6)) * step; if (groundAt(x, z) !== 1 || !land.visible(x, z)) continue; const d = land.inland(x, z); if (d > 420 && (i + j) % 2) continue; if (d < 9) continue; land.take(x, z, 3); put(r() < 0.88 ? 'beechwood' : 'beech', x, z, (0.72 + r() * 0.3) * (d > 420 ? 1.3 : 1) * (high ? 1 : 1.15)); } }
  yield* hedgeSchlei(put, land, r, [-1, high ? 1100 : 620], high ? 8 : 14, true);
  for (const [i, c] of land.coast.entries()) {
    if (i % 32 === 31) yield; if (seaside(c.x, c.z)) { // Beach grass and wild roses on the open coast.
      for (let i = 0; i < (high ? 6 : 3); i++) { const a = 12 + r() * r() * 60, b = (r() - 0.5) * 44, x = c.x - c.ux * a - c.uz * b, z = c.z - c.uz * a + c.ux * b, h = terrainHeight(x, z); if (h > 0.9 && h < 12) put(r() < 0.8 ? 'dunes' : 'roses', x, z, 0.75 + r() * 0.5); } continue; }
    const g = groundAt(c.x - c.ux * 25, c.z - c.uz * 25), wet = g === 3 || (g !== 2 && vnoise(c.x * 0.0042, c.z * 0.0042, 67) > (g === 4 ? 0.3 : -0.25)); if (!land.free(c.x, c.z, 9)) continue;
    if (wet) for (let i = 0; i < (high ? 11 : 6); i++) { const a = r() * (g === 3 ? 30 : 13) - 4, b = (r() - 0.5) * 42, x = c.x - c.ux * a - c.uz * b, z = c.z - c.uz * a + c.ux * b, h = terrainHeight(x, z); if (h > -0.55 && h < 1.2) put('reeds', x, z, 0.8 + r() * 0.35); }
    else for (let i = 0; i < 2; i++) { const a = 14 + r() * 16, b = (r() - 0.5) * 42, x = c.x - c.ux * a - c.uz * b, z = c.z - c.uz * a + c.ux * b; if (terrainHeight(x, z) > 1 && r() < 0.6) { const k = r(); put(k < 0.7 ? 'thorn' : 'beech', x, z, k < 0.7 ? 2.4 + r() * 2.4 : 8 + r() * 6); } }
  }
}
