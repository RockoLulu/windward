import { clamp, mulberry, vnoise } from '../sim/math.ts';
import { moleOf, moles, ports, wallOf, walled } from '../sim/ports.ts';
import { fairwayGap } from '../sim/seafloor.ts';
import { HALF_X, HALF_Z, HARBOURS, LIGHTHOUSES, WORLD_HALF, terrainHeight, type Harbour, type RegionId } from '../sim/world.ts';
import { BOARDS, BRICK, Builder, PAINT, PLASTER, SLATE, STONE, TILES, TURF, skin, type P3, type Skin } from './build.ts';
import { drawPort } from './docks.ts';
import type { Planting } from './flora.ts';
import * as H from './houses.ts';
import type { Relief } from './relief.ts';
import type { Steps } from './steps.ts';
import { furnishSchlei } from './schlei.ts';
import { schleiLight } from './landmarks.ts';
import { seen } from './realms.ts';

type Rnd = () => number;
/** What a region with a file of its own gets to build one of its harbours with: t runs along the shore, d out to sea. */
export interface Site {
  b: Builder; h: Harbour; index: number; r: Rnd; land: Relief; high: boolean; face: number; ux: number; uz: number; tx: number; tz: number; alongside: [number, number, boolean][];
  line: (t: number, level?: number) => number; spot: (t: number, d: number) => { x: number; z: number }; turn: (t: number) => number; ground: (x: number, z: number) => number; craft: (k: H.Craft) => void;
  lots: (o: { rows: number; gap: number; first: number; deep: number; reach: number; thin: number }) => Lot[]; front: (from: number, to: number, step: number, f: (t: number, s: number) => void) => void; moor: (kinds: H.Craft[], list: [d: number, t: number, along: boolean][]) => void;
  build: (l: { x: number; z: number; ry: number }, w: number, d: number, drop: number, f: (foot: number) => void, low?: number) => boolean; site: (l: Lot[], w: number, d: number, drop: number, high?: boolean) => Lot | null; quay: (from: number, to: number, y: number, wall: Skin, top: Skin) => void; bush: (kind: Parameters<Planting['add']>[0], x: number, z: number, s: number, r: Rnd, turn?: number) => void;
}
/** The same for the open country. */
export interface Country {
  r: Rnd; land: Relief; high: boolean; ground: (x: number, z: number) => number; square: (x: number, z: number) => Builder; bush: Site['bush']; shoreline: (r: Rnd, n: number, f: (x: number, z: number, ry: number) => void) => void;
  tries: (n: number, max: number, ok: (x: number, z: number, h: number, s: number, d: number) => boolean, f: (x: number, z: number, uphill: number) => boolean) => number; place: (x: number, z: number, ry: number, w: number, d: number, drop: number, f: (b: Builder, foot: number) => void, low?: number) => boolean;
}
const SETTLE: Partial<Record<RegionId, (s: Site) => void | Steps>> = seen('settle'), WILD: Partial<Record<RegionId, (c: Country) => void | Steps>> = seen('wild');
/** A plot: middle of the building, bearing of its front, floor height and how far the footing goes down. */
interface Lot { x: number; z: number; ry: number; y: number; foot: number; row: number; k: number }
export interface Lamp { x: number; y: number; z: number; r: number; h: number }
export interface Spinner { kind: 'turbine' | 'mill' | 'sails'; x: number; y: number; z: number; ry: number }
/** Wind turbines standing in the sea, for charts and anyone who wants to steer clear. */
export let OFFSHORE: { x: number; z: number }[] = [];

const WOOD = 0x8a7c69, PILE = 0x5f574c;
export class Settlement {
  /** One builder per harbour or square of countryside, so each can be skipped when out of view. */
  readonly parts: Builder[] = []; /** Yachts in their berths: x, z, turn, length. */ readonly berths: number[][] = []; readonly lamps: Lamp[] = []; readonly spinners: Spinner[] = [];
  private readonly squares = new Map<number, Builder>(); private readonly land: Relief; private readonly plants: Planting; private readonly high: boolean; private readonly region: RegionId;
  constructor(region: RegionId, land: Relief, plants: Planting, high: boolean) {
    this.region = region; this.land = land; this.plants = plants; this.high = high; OFFSHORE = [];
  }
  *raise(): Steps {
    const { region, land, plants, high } = this; if (region === 'schlei') { for (const l of LIGHTHOUSES) this.beacon(l); yield* furnishSchlei({ square: (x, z) => this.square(x, z), build: (...a) => this.build(...a), land, plants, high, lamps: this.lamps, spinners: this.spinners, berths: this.berths }); return; }
    for (const [i, h] of HARBOURS.entries()) { yield; const b = new Builder(); this.parts.push(b); yield* this.harbour(b, h, i, mulberry(1000 + i * 17 + region.length)); }
    yield; for (const l of LIGHTHOUSES) this.lighthouse(l.x, l.z);
    yield; yield* this.countryside(mulberry(77 + region.length));
    // No trees in front of a light; tall forest keeps further off.
    for (const l of LIGHTHOUSES) { land.take(l.x, l.z, 30); if (region === 'norway' || region === 'mediterranean') for (let i = 0; i < 8; i++) land.take(l.x + Math.cos(i * 0.785) * 52, l.z + Math.sin(i * 0.785) * 52, 28); }
  }
  private square(x: number, z: number) { const k = Math.floor(x / 1280) * 64 + Math.floor(z / 1280); let b = this.squares.get(k); if (!b) { b = new Builder(); this.squares.set(k, b); this.parts.push(b); } return b; }
  /** Level a floor on the ground under a footprint; null if too steep, wet or taken. */
  private seat(x: number, z: number, ry: number, w: number, d: number, drop: number, r = Math.hypot(w, d) * 0.45, low = 0.9): { y: number; foot: number } | null {
    if (Math.abs(x) > HALF_X - 40 || Math.abs(z) > HALF_Z - 40 || !this.land.free(x, z, r)) return null; const c = Math.cos(ry), s = Math.sin(ry); let lo = 1e9, hi = -1e9, sum = 0;
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) { const h = terrainHeight(x + (c * i * w + s * j * d) / 2, z + (-s * i * w + c * j * d) / 2); lo = Math.min(lo, h); hi = Math.max(hi, h); sum += h / 5; }
    if (hi - lo > drop || lo < low) return null; const y = Math.max(sum, hi - 1.2) + 0.25; return { y, foot: y - lo + 0.7 };
  }
  private build(b: Builder, l: { x: number; z: number; ry: number }, w: number, d: number, drop: number, f: (foot: number) => void, low?: number) { const s = this.seat(l.x, l.z, l.ry, w, d, drop, undefined, low); if (!s) return false; this.land.take(l.x, l.z, Math.hypot(w, d) * 0.45); b.at(l.x, s.y, l.z, l.ry); f(s.foot); return true; }
  private bush(kind: Parameters<Planting['add']>[0], x: number, z: number, s: number, r: Rnd, turn?: number) { const h = terrainHeight(x, z); if (h > 0.7 && this.land.free(x, z, 0.6)) this.plants.add(kind, x, h - 0.15, z, s, 0.9 + r() * 0.3, turn ?? r() * 6.28, r()); }

  private *harbour(b: Builder, h: Harbour, index: number, r: Rnd): Steps {
    const ux = Math.sin(h.dir), uz = -Math.cos(h.dir), face = Math.atan2(ux, uz), tx = -uz, tz = ux, { land, region } = this; // t runs along the shore, to the right when looking out to sea... from land
    // Waterline beside the jetty: how far out from the shore point the land reaches at each step along the shore.
    const line = (t: number, level = 0.7) => { for (let d = 46; d > -170; d -= 3) if (terrainHeight(h.x + tx * t + ux * d, h.z + tz * t + uz * d) > level) return d; return -1e3; };
    const spot = (t: number, d: number) => ({ x: h.x + tx * t + ux * d, z: h.z + tz * t + uz * d }), turn = (t: number) => { const a = line(t - 9), c = line(t + 9); return a < -500 || c < -500 ? 0 : clamp(Math.atan2(c - a, 18), -0.9, 0.9); };
    const lots = (o: { rows: number; gap: number; first: number; deep: number; reach: number; thin: number }): Lot[] => { const out: Lot[] = [], K = Math.floor(o.reach / o.gap); for (let row = 0; row < o.rows; row++) for (let k = -K; k <= K; k++) { const t = (k + (row % 2) * 0.5) * o.gap + (r() - 0.5) * o.gap * 0.25, s = line(t); if (s < -140 || r() < o.thin * ((Math.abs(k) / K) ** 1.6 * 0.8 + (row / o.rows) * 0.35)) continue; const p = spot(t, s - o.first - row * o.deep - r() * 3); out.push({ ...p, ry: face + turn(t) * 0.8 + (r() - 0.5) * 0.14, y: 0, foot: 0, row, k }); } return out; };
    land.take(h.x - ux * 6, h.z - uz * 6, 5);
    const stone = region === 'mediterranean' || region === 'denmark'; this.jetty(b, h, stone, r); drawPort(() => b, ports()[index], stone ? 1.4 : 1.15);
    // Boats alongside: bow to the jetty head, clear of the way in.
    const moor = (kinds: H.Craft[], list: [d: number, t: number, along: boolean][]) => { for (const [d, t, along] of list) { const p = spot(t, d); if (terrainHeight(p.x, p.z) > -0.7) continue; b.at(p.x, 0.02, p.z, face + (along ? -Math.PI / 2 : 0) + (r() > 0.5 ? Math.PI : 0) + (r() - 0.5) * 0.06); H.craft(b, kinds[Math.floor(r() * kinds.length)], r); } };
    const alongside: [number, number, boolean][] = [[17, stone ? 5.2 : 3.6, true], [29, stone ? 5.2 : 3.6, true], [15, stone ? -5.2 : -3.6, true], [28, stone ? -5.2 : -3.6, true], [36.5, 12.5, false]];
    const front = (from: number, to: number, step: number, f: (t: number, s: number) => void) => { for (let t = from; t <= to; t += step) { const s = line(t, 0.35); if (s > -120) f(t, s); } };

    yield; const own = SETTLE[region]?.({ b, h, index, r, land, high: this.high, face, ux, uz, tx, tz, alongside, line, spot, turn, ground: terrainHeight, craft: (k) => H.craft(b, k, r), lots, front, moor, build: (l, w, d, drop, f, low) => this.build(b, l, w, d, drop, f, low), site: (l, w, d, drop, top) => this.pickSite(l, w, d, drop, top), quay: (from, to, y, wall, top) => this.quay(b, h, spot, turn, face, from, to, y, wall, top), bush: (...a) => this.bush(...a) }); if (own) yield* own;
    if (region === 'sweden') {
      const back: Lot[] = lots({ rows: 3, gap: 19, first: 17, deep: 22, reach: 95, thin: 0.75 }); for (const l of back) this.build(b, l, 12, 7, 2.6, (f) => H.cottage(b, r, f));
      front(-70, 70, 13, (t, s) => { if (Math.abs(t) < 16 || r() < 0.35) return; const p = spot(t, s - 1); if (terrainHeight(p.x, p.z) > 1.6 || !land.free(p.x, p.z, 4)) return; land.take(p.x, p.z, 5); b.at(p.x, 1.15, p.z, face + turn(t)); H.boathouse(b, r, skin(r() > 0.25 ? 0x7c2a1e : 0x6d675d, BOARDS), skin(0x55504a, SLATE), 0xe6e3da, 2.4); });
      // Floating fingers off the jetty.
      for (const d of [14, 25]) for (const s of [-1, 1]) this.pontoon(b, spot(s * 9.5, d), face + (Math.PI / 2), 15); moor(['yacht', 'yacht', 'snekke', 'skiff'], [[19.5, 8, true], [19.5, 15, true], [19.5, -9, true], [30, -9, true], [30, 9, true], [9.5, 10, true], [9.5, -11, true], [36.5, 11, false]]);
      b.beam([h.x - ux * 9 + tx * 3, 0, h.z - uz * 9 + tz * 3], [h.x - ux * 9 + tx * 3, 11, h.z - uz * 9 + tz * 3], 0.13, skin(0xe6e3da)); this.flag(b, h.x - ux * 9 + tx * 3, 10, h.z - uz * 9 + tz * 3, 0x24548f, 0xe5b832);
    }
    if (region === 'norway') {
      const church = this.pickSite(lots({ rows: 5, gap: 20, first: 34, deep: 13, reach: 100, thin: 0 }).filter((l) => Math.abs(l.k) > 0), 24, 15, 6.5); if (church) { land.take(church.x, church.z, 15); b.at(church.x, church.y, church.z, church.ry + (index % 2 ? 0.3 : 0.15)); if (index % 2) H.whiteChurch(b, church.foot); else H.staveChurch(b, church.foot); }
      // Cabins on stilts to one side, boathouses to the other.
      front(18, 92, 12.5, (t, s) => { const p = spot(t, s + 4.5); if (r() < 0.14 || !land.free(p.x, p.z, 4)) return; land.take(p.x, p.z, 6); b.at(p.x, 1.7, p.z, face + turn(t)); H.rorbu(b, r, 3.4); if (r() > 0.5) { const q = spot(t + 5.8, s + 9); b.at(q.x, 0, q.z, face + turn(t)); H.craft(b, r() > 0.5 ? 'snekke' : 'skiff', r); } });
      front(-88, -18, 10, (t, s) => { const p = spot(t, s + 0.5); if (r() < 0.25 || !land.free(p.x, p.z, 4)) return; land.take(p.x, p.z, 5); b.at(p.x, 1.2, p.z, face + turn(t)); H.boathouse(b, r, skin([0x8a2f22, 0x7a6d5c, 0x5c4a38, 0x7c2a1e][Math.floor(r() * 4)], BOARDS), r() > 0.5 ? skin(0x65733b, TURF) : skin(0x55524e, SLATE), 0xe6e3da, 2.6); });
      for (const l of lots({ rows: 5, gap: 20, first: 21, deep: 21, reach: 130, thin: 0.95 })) this.build(b, l, 12, 8.5, 3.6, (f) => H.norseHouse(b, r, f)); front(104, 128, 24, (t, s) => { const p = spot(t, s - 9); this.build(b, { ...p, ry: face + Math.PI / 2 }, 15, 7, 3, () => { H.fishRack(b, r); }); });
      moor(['cutter', 'snekke', 'snekke', 'skiff', 'cutter'], alongside);
    }
    if (region === 'denmark') {
      const church = this.pickSite(lots({ rows: 4, gap: 30, first: 70, deep: 22, reach: 120, thin: 0 }), 46, 32, 5); if (church) { land.take(church.x, church.z, 23); b.at(church.x, church.y, church.z, church.ry + 0.4); H.daneChurch(b, church.foot); }
      this.quay(b, h, spot, turn, face, -walled(), walled(), 1.35, skin(0x9b8f80, BOARDS), skin(0xb9b0a0, STONE)); for (const m of moles()) this.mole(b, h, ...m);
      for (const l of lots({ rows: 1, gap: 9.5, first: 11, deep: 0, reach: 48, thin: 0.3 })) if (Math.abs(l.k) > 0) this.build(b, l, 5.4, 6, 2.6, (f) => H.tarShed(b, r, f));
      for (const l of lots({ rows: 4, gap: 15.5, first: 25, deep: 19, reach: 135, thin: 0.9 })) this.build(b, l, 12.5, 7, 3, (f) => H.daneHouse(b, r, f, { w: 9 + r() * 4 }));
      moor(['cutter', 'cutter', 'snekke', 'yacht'], [...alongside, [22, 34, true], [22, -34, true], [12, 26, true]]); for (let i = 0; i < 14; i++) { const p = spot((r() - 0.5) * 70, line(0) - 5 - r() * 3); if (land.free(p.x, p.z, 1)) { b.at(p.x, terrainHeight(p.x, p.z), p.z, r() * 3); b.box(0, -0.2, 0, 0.8, 0.75, 0.5, skin([0xc25a2c, 0x2f6d8c, 0xb8b2a2][i % 3])); } }
    }
    if (region === 'caribbean') {
      const town = index % 2 === 0; if (town) {
        this.quay(b, h, spot, turn, face, -62, 62, 1.4, skin(0xd9cdb4, STONE), skin(0xd9cdb4, STONE)); let t = -60; while (t < 58) { const w = 8 + r() * 5; const s = line(t + w / 2); if (Math.abs(t + w / 2) > 7 && s > -100) { const l = { ...spot(t + w / 2, s - 14), ry: face + turn(t + w / 2) }; this.build(b, l, w - 1.5, 8, 4, (f) => H.colonial(b, r, f, w)); } t += w + (r() > 0.75 ? 4 : 0.4); }
        const c = this.pickSite(lots({ rows: 4, gap: 24, first: 42, deep: 14, reach: 80, thin: 0 }), 20, 10, 5.5); if (c) { land.take(c.x, c.z, 13); b.at(c.x, c.y, c.z, c.ry + 0.5); H.islandChurch(b, c.foot); } for (let i = 0; i < 9; i++) { const p = spot(-56 + i * 14, line(-56 + i * 14) - 5.5); this.bush('palm', p.x, p.z, 8 + r() * 3, r, Math.atan2(-uz, ux) + r() - 0.5); }
      } else for (let i = 0; i < 26; i++) { const t = (r() - 0.5) * 170, s = line(t); if (s < -100) continue; const p = spot(t, s - 7 - r() * 8), y = terrainHeight(p.x, p.z); if (y < 0.7 || y > 4 || !land.free(p.x, p.z, 2.4)) continue; b.at(p.x, y, p.z, face + turn(t)); if (i < 2) { land.take(p.x, p.z, 6); H.beachBar(b, r); } else { land.take(p.x, p.z, 1.8); H.parasol(b, r); } }
      for (const l of lots({ rows: town ? 6 : 3, gap: 16.5, first: town ? 33 : 26, deep: 17, reach: town ? 135 : 100, thin: town ? 0.9 : 0.8 })) this.build(b, l, 8.6, 8.5, 4.4, (f) => H.chattel(b, r, f)) && r() > 0.3 && this.bush(r() > 0.5 ? 'bougain' : 'palm', l.x + ux * 7 + tx * 5, l.z + uz * 7 + tz * 5, r() > 0.5 ? 2 : 2.6, r);
      moor(['yacht', 'yacht', 'pointu', 'skiff', 'pointu'], [...alongside, [46, 60, false], [62, -66, false], [38, 84, false]]); if (town) { const p = spot(-78, line(-78) - 13); this.build(b, { ...p, ry: face }, 5, 5, 3, () => { H.beachBar(b, r); }); }
    }
    if (region === 'mediterranean') {
      const white = index % 2 === 0; this.quay(b, h, spot, turn, face, -walled(), walled(), 1.5, skin(0xe6dcc4, STONE), skin(0xd9ccb0, STONE)); for (const m of moles()) this.mole(b, h, ...m);
      const c = this.pickSite(lots({ rows: 5, gap: 18, first: 34, deep: 13, reach: 60, thin: 0 }).filter((l) => Math.abs(l.k) > 0), white ? 14 : 23, white ? 8 : 14, 6.5); if (c) { land.take(c.x, c.z, white ? 8.5 : 13.5); b.at(c.x, c.y, c.z, c.ry + 0.2); if (white) H.domeChurch(b, c.foot, 1.25); else H.campanile(b, c.foot); }
      if (white) { for (const l of lots({ rows: 9, gap: 10.4, first: 12, deep: 10.5, reach: 105, thin: 1.05 })) if (r() < 0.04 && l.row > 1) this.build(b, l, 7, 5, 5, (f) => H.domeChurch(b, f, 0.62)); else this.build(b, l, 7.4, 6, 5.5, (f) => H.cube(b, r, f)) && r() > 0.62 && this.bush(r() > 0.35 ? 'oleander' : 'cypress', l.x + ux * 5 + tx * 4, l.z + uz * 5 + tz * 4, r() > 0.35 ? 1.8 : 6, r); }
      else { for (const l of lots({ rows: 7, gap: 9.4, first: 14, deep: 13.5, reach: 100, thin: 1 })) this.build(b, l, 7.4, 8, 6, (f) => H.terra(b, r, f)) && r() > 0.8 && this.bush('cypress', l.x + ux * 7 + tx * 5, l.z + uz * 7 + tz * 5, 8 + r() * 5, r); }
      const m = this.pickSite(lots({ rows: 8, gap: 26, first: 60, deep: 18, reach: 150, thin: 0 }).filter((l) => Math.abs(l.k) > 2), 8, 8, 4, true); if (m && white) for (const q of [0, 1, 2]) { const p = { x: m.x + tx * q * 17, z: m.z + tz * q * 17 }, s = this.seat(p.x, p.z, face, 6, 6, 4.5); if (s) { land.take(p.x, p.z, 5); b.at(p.x, s.y, p.z, face); H.millTower(b, s.foot); this.spinners.push({ kind: 'mill', x: p.x + ux * 3.4, y: s.y + 7, z: p.z + uz * 3.4, ry: face }); } }
      moor(['pointu', 'pointu', 'yacht', 'pointu', 'cutter'], alongside); front(-58, 58, 6.5, (t, s) => { if (Math.abs(t) < 12 || r() < 0.3) return; const p = spot(t, s + 7.4); if (terrainHeight(p.x, p.z) > -0.5) return; b.at(p.x, 0.02, p.z, face - Math.PI / 2 + turn(t)); H.craft(b, r() > 0.2 ? 'pointu' : 'yacht', r); });
    }
  }
  /** Best site for a landmark: the nearest that is level enough, or the highest when `high`. */
  private pickSite(l: Lot[], w: number, d: number, drop: number, high = false): Lot | null {
    let best: Lot | null = null; if (!high) l.sort((a, b) => a.row + Math.abs(a.k) * 0.8 - b.row - Math.abs(b.k) * 0.8);
    for (const slack of high ? [0] : [0, 3]) for (const p of l) { const s = this.seat(p.x, p.z, p.ry, w, d, drop + slack); if (!s) continue; const q = { ...p, ...s }; if (!high) return q; if (!best || q.y > best.y) best = q; }
    return best;
  }

  private flag(b: Builder, x: number, y: number, z: number, c: number, cross: number) { const p = (u: number, v: number, o = 0): P3 => [x + u * 0.82, y + v, z + u * 0.57 + Math.sin(u * 2.4) * 0.16 + o]; for (const o of [-0.01, 0.01]) for (let i = 0; i < 4; i++) { const a = 0.1 + i * 0.45, e = a + 0.45, q = (v0: number, v1: number, k: Skin) => (o < 0 ? b.at(0, 0, 0).quad(p(e, v0, o), p(a, v0, o), p(a, v1, o), p(e, v1, o), k) : b.at(0, 0, 0).quad(p(a, v0, o), p(e, v0, o), p(e, v1, o), p(a, v1, o), k)); q(-0.2, 0.33, skin(c)); q(0.33, 0.55, skin(cross)); q(0.55, 1, skin(c)); if (i === 1) q(-0.2, 1, skin(cross)); } b.at(0, 0, 0); }
  /** 46 m out from the shore point with a head at 40 m: planks on piles, or a stone pier. */
  private jetty(b: Builder, h: Harbour, stone: boolean, r: Rnd) {
    const ry = Math.atan2(Math.sin(h.dir), -Math.cos(h.dir)); b.at(h.x, 0, h.z, ry); const y = 1.15; // local z runs out to sea
    if (stone) { const s = skin(0xd9ccb0, STONE), top = skin(0xe2d8c0, STONE); b.box(0, -7, 18, 6.6, 7 + y + 0.25, 50, s, top); b.box(0, -7, 40, 28, 7 + y + 0.25, 6.6, s, top); b.box(0, y + 0.25, 40.8, 27, 0.85, 0.7, s, top); for (const q of [[-2.8, 8], [2.8, 8], [-2.8, 20], [2.8, 20], [-2.8, 32], [2.8, 32], [-11, 37.4], [11, 37.4]]) b.lathe(q[0], y + 0.25, q[1], [[0.17, 0], [0.14, 0.4], [0.24, 0.42], [0.24, 0.52], [0, 0.56]], skin(0x2e2f31), 8); for (const z of [2, 14, 26, 38]) H.lampPost(b, -2.7, y + 0.25, z, 3.4, 0x2f3331); H.lampPost(b, 13, y + 0.25, 42, 3.4, 0x2f3331); }
    else { const deck = skin(WOOD, BOARDS), pile = skin(PILE); // planks lie across: u runs along
      const slab = (x: number, z: number, w: number, d: number, across: boolean) => { const X = w / 2, Z = d / 2; if (across) b.quad([x + X, y, z + Z], [x + X, y, z - Z], [x - X, y, z - Z], [x - X, y, z + Z], deck); else b.quad([x - X, y, z + Z], [x + X, y, z + Z], [x + X, y, z - Z], [x - X, y, z - Z], deck); for (const [p, q] of [[[-X, Z], [X, Z]], [[X, Z], [X, -Z]], [[X, -Z], [-X, -Z]], [[-X, -Z], [-X, Z]]]) b.quad([x + p[0], y - 0.24, z + p[1]], [x + q[0], y - 0.24, z + q[1]], [x + q[0], y, z + q[1]], [x + p[0], y, z + p[1]], skin(0x6d6253)); b.quad([x - X, y - 0.24, z - Z], [x + X, y - 0.24, z - Z], [x + X, y - 0.24, z + Z], [x - X, y - 0.24, z + Z], pile); };
      slab(0, 20, 2.7, 53, true); slab(0, 40.02, 27, 2.7, false); for (let z = -2; z < 46; z += 6) { for (const x of [-1.25, 1.25]) b.lathe(x, -7, z, [[0.16, 0], [0.15, 7 + y + 0.55], [0, 7 + y + 0.62]], pile, 7); b.beam([-1.3, y - 0.4, z], [1.3, y - 0.4, z], 0.16, pile, 0.22); } for (let x = -13; x < 14; x += 5.2) for (const z of [38.8, 41.2]) b.lathe(x, -7, z, [[0.16, 0], [0.15, 7 + y + 0.55], [0, 7 + y + 0.62]], pile, 7);
      for (const z of [6, 24, 41]) H.lampPost(b, -1.15, y, z, 2.7, this.region === 'caribbean' ? 0xe6e3da : 0x3a3f3e); b.beam([1.42, -1.2, 30], [1.42, y + 0.8, 30], 0.06, skin(0xaab0b0)); b.beam([1.42, -1.2, 30.45], [1.42, y + 0.8, 30.45], 0.06, skin(0xaab0b0)); for (let i = 0; i < 6; i++) b.beam([1.42, -0.6 + i * 0.32, 30], [1.42, -0.6 + i * 0.32, 30.45], 0.04, skin(0xaab0b0)); for (let i = 0; i < 4; i++) b.box(-0.8 + r() * 1.6, y, 5 + i * 9 + r() * 4, 0.6, 0.35, 0.45, skin([0xc25a2c, 0x6d675d, 0x2f6d8c][i % 3], i % 2 ? PAINT : BOARDS)); }
  }
  private pontoon(b: Builder, p: { x: number; z: number }, ry: number, L: number) { if (terrainHeight(p.x, p.z) > -1) return; b.at(p.x, 0, p.z, ry); b.box(0, 0.12, 0, 2, 0.34, L, skin(0x9a9486), skin(0xa39a88, BOARDS)); for (const z of [-L / 2 + 1, L / 2 - 1]) { b.box(0, -0.4, z, 1.8, 0.55, 1.6, skin(0x3c4348)); b.lathe(1.15, -7, z, [[0.13, 0], [0.13, 9.2], [0, 9.3]], skin(0x77736a), 7); } for (const z of [-L / 4, L / 4]) { b.box(-0.8, 0.46, z, 0.24, 0.95, 0.24, skin(0xd9dbd8)); H.lamp(b, -0.8, 1.41, z, 0.2); } }
  /** Harbour front that follows the shore: a wall into the water and paving behind it. */
  private quay(b: Builder, h: Harbour, spot: (t: number, d: number) => { x: number; z: number }, turn: (t: number) => number, face: number, from: number, to: number, y: number, wall: Skin, top: Skin) {
    const pts: { a: P3; c: P3 }[] = []; for (const e of wallOf(h, from, to)) { if (!e) { pts.length = 0; continue; } const a = spot(e.t, e.w) /* far enough out to stand in water on flat beaches */, c = spot(e.t, e.s - 7); pts.push({ a: [a.x, y, a.z], c: [c.x, Math.max(y, Math.min(y + 0.6, terrainHeight(c.x, c.z) + 0.05)), c.z] }); } b.at(0, 0, 0);
    const n = pts.length; for (let i = 0; i < n - 1; i++) { const p = pts[i + 1], q = pts[i], low = (v: P3): P3 => [v[0], -3.5, v[2]], kerb = (v: P3): P3 => [v[0], v[1] + 0.12, v[2]]; b.quad(low(p.a), low(q.a), kerb(q.a), kerb(p.a), wall, null, [[i * 6, -3.5], [i * 6 + 6, -3.5], [i * 6 + 6, y], [i * 6, y]]); b.quad(p.a, q.a, q.c, p.c, top); } for (const [e, f] of [[pts[0], 1], [pts[n - 1], -1]] as const) if (e) { const low = (v: P3): P3 => [v[0], -3.5, v[2]]; if (f < 0) b.quad(low(e.c), low(e.a), e.a, e.c, wall); else b.quad(low(e.a), low(e.c), e.c, e.a, wall); }
    for (let i = 1; i < n - 1; i += 2) { const [x, , z] = pts[i].a; b.at(x, y, z, face + turn(from + i * 6)); b.lathe(0, 0, -0.7, [[0.17, 0], [0.14, 0.4], [0.24, 0.42], [0.24, 0.52], [0, 0.56]], skin(0x2e2f31), 8); if (i % 4 === 1) H.lampPost(b, 0, 0, -1.6, 3.5, 0x2f3331); }
  }
  /** Curved breakwater of tumbled stone with a light on its end. */
  private mole(b: Builder, h: Harbour, t0: number, inward: number) {
    const C = moleOf(h, t0, inward), N = C.length - 1, k = skin(this.region === 'denmark' ? 0xaaa8a0 : 0xe2d6ba, STONE); if (N < 1) return; const rows: P3[][] = C.map((c, i) => { const a = C[Math.max(0, i - 1)], e = C[Math.min(N, i + 1)], l = Math.hypot(e.x - a.x, e.z - a.z), nx = (e.z - a.z) / l, nz = -(e.x - a.x) / l, j = (o: number) => vnoise(c.x * 0.4 + o * 9, c.z * 0.4, 3) * 0.55; return [[-7.5, -5], [-4, 0.2], [-1.9, 1.9], [1.9, 1.95], [4, 0.2], [7.5, -5]].map(([o, y]) => [c.x + nx * (o + j(o)), y + j(o + 3) * 0.7, c.z + nz * (o + j(o))] as P3); }); b.at(0, 0, 0); for (let i = 0; i < N; i++) for (let q = 0; q < 5; q++) { const u = i * 5, v = q * 4; b.quad(rows[i][q + 1], rows[i][q], rows[i + 1][q], rows[i + 1][q + 1], k, null, [[u, v + 4], [u, v], [u + 5, v], [u + 5, v + 4]]); }
    const e = C[N]; b.at(e.x, 0, e.z, 0); b.lathe(0, -5, 0, [[7, 0], [4.4, 5.4], [2.6, 6.9], [0, 7]], k, 12); const c = skin(inward * (this.region === 'denmark' ? 1 : -1) > 0 ? 0x2e7a4c : 0xb0342a); b.lathe(0, 1.9, 0, [[0.75, 0], [0.55, 3.6], [0.8, 3.7], [0.8, 3.85], [0.42, 3.86], [0.42, 4.6], [0.6, 4.6], [0.05, 5.1]], c, 12); H.lamp(b, 0, 5.8, 0, 0.62);
  }

  /** On the Schlei: the green and white tower at the mouth, small harbour lights elsewhere. */
  private beacon(l: { name: string; x: number; z: number }) {
    const { x, z } = l, y = Math.max(0.9, terrainHeight(x, z)), b = this.square(x, z); this.land.take(x, z, 5); b.at(x, y, z, 0.6); if (l.name.startsWith('Schlei')) { this.lamps.push({ x, y: y + schleiLight(b), z, r: 0.75, h: 1.3 }); return; }
    const c = skin(l.name.includes('south') ? 0xb0342a : 0x1f7a4c); b.lathe(0, -2, 0, [[0.9, 0], [0.7, 2.4], [0.5, 2.4], [0.42, 6.6], [0.8, 6.7], [0.8, 6.85], [0.4, 6.85], [0.4, 7.7], [0.55, 7.7], [0.05, 8.2]], c, 12); this.lamps.push({ x, y: y + 5.3, z, r: 0.42, h: 0.8 });
  }
  private lighthouse(x: number, z: number) {
    const y = terrainHeight(x, z), b = this.square(x, z), white = skin(0xe8e5dc, PLASTER), red = skin(0xa3271f), { region } = this; this.land.take(x, z, 7); b.at(x, y, z, 0.6);
    const lantern = (T: number, R: number, k: Skin) => { b.lathe(0, T, 0, [[R * 0.7, 0], [R * 1.5, 0.35], [R * 1.5, 0.5], [R * 0.75, 0.5], [R * 0.75, 0.95]], k, 18); for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283; b.beam([Math.cos(a) * R * 0.78, T + 0.9, Math.sin(a) * R * 0.78], [Math.cos(a) * R * 0.78, T + 2.7, Math.sin(a) * R * 0.78], 0.07, k); b.beam([Math.cos(a) * R * 1.45, T + 0.5, Math.sin(a) * R * 1.45], [Math.cos(a) * R * 1.45, T + 1.5, Math.sin(a) * R * 1.45], 0.05, k); const e = a + 0.785; b.beam([Math.cos(a) * R * 1.45, T + 1.5, Math.sin(a) * R * 1.45], [Math.cos(e) * R * 1.45, T + 1.5, Math.sin(e) * R * 1.45], 0.05, k); } b.lathe(0, T + 2.7, 0, [[R * 0.98, 0], [R * 0.9, 0.25], [R * 0.35, 1.15], [0.12, 1.4], [0.1, 1.9], [0, 2]], k, 18); this.lamps.push({ x, y: y + T + 1.8, z, r: R * 0.6, h: 1.7 }); };
    const slits = (T: number, r0: number, r1: number) => { for (let i = 1; i < 5; i++) { const f = i / 5, a = 1.57, q = r0 + (r1 - r0) * f; b.window([Math.cos(a) * q, f * T, Math.sin(a) * (q + 0.02)], [1, 0, 0], 0.6, 1, 0xd8d4c8, 1, 2); } };
    if (region === 'norway') { const T = 18, r = (h: number) => 2.7 - 1.15 * Math.sqrt(h / T); b.lathe(0, -2, 0, [[3.6, 0], [3.4, 2.6], [2.9, 2.6]], skin(0x9a958a, STONE), 20); b.lathe(0, 0, 0, Array.from({ length: 13 }, (_, i) => [r((i / 12) * T), (i / 12) * T] as [number, number]), (i) => (i >= 5 && i < 8 ? skin(0xe8e5dc) : red), 20); lantern(T, 1.55, red); slits(T, 2.45, 1.6); this.keeper(b, x, z, 9, 0x8a2f22, false); }
    else if (region === 'denmark') { const square = LIGHTHOUSES.findIndex((l) => l.x === x && l.z === z) % 2 === 1; if (square) { const T = 21, k = skin(0xe3c98f, BRICK), t = 3.1; for (let i = 0; i < 5; i++) { const a = t - i * 0.12, h0 = (i / 5) * T; b.box(0, i ? h0 : -2, 0, a * 2, T / 5 + (i ? 0 : 2), a * 2, k); if (i) b.box(0, h0 - 0.15, 0, a * 2 + 0.3, 0.3, a * 2 + 0.3, skin(0xefe6cf)); b.window([0, h0 + 1.4, a], [1, 0, 0], 0.8, 1.4, 0xefe9da, 2, 3); } b.box(0, T, 0, 5.9, 0.5, 5.9, skin(0xefe6cf)); lantern(T + 0.4, 1.75, skin(0xe8e5dc)); } else { const T = 25; b.lathe(0, -2, 0, [[3.7, 0], [3.4, 3], [3.0, 3]], skin(0xe8e5dc, STONE), 22); b.lathe(0, 0, 0, [[2.95, 0], [2.55, T * 0.3], [2.2, T * 0.62], [1.95, T]], white, 24); lantern(T, 1.7, skin(0xb23a2a)); slits(T, 2.95, 1.95); } this.keeper(b, x, z, 11, 0xf0ece0, true); }
    else if (region === 'caribbean') { const T = 18, ring = 7; b.lathe(0, -2, 0, [[3.3, 0], [3.1, 2.7], [2.6, 2.7]], skin(0xe0d8c4, STONE), 20); b.lathe(0, 0, 0, Array.from({ length: ring + 1 }, (_, i) => [2.45 - 0.95 * (i / ring), (i / ring) * T] as [number, number]), (i) => (i % 2 ? red : white), 22); lantern(T, 1.5, red); this.keeper(b, x, z, 9, 0xf0e6c8, false); }
    else if (region === 'mediterranean') { const T = 16, k = skin(0xeadfc4, STONE); b.box(0, -2, 0, 9, 6.2, 8, skin(0xefe4ca, PLASTER), skin(0xd9ccb0, STONE)); b.box(0, 4.2, 0, 9.4, 0.3, 8.4, k); for (const f of [1, -1]) { for (const u of f > 0 ? [-2.4, 2.4] : [-2.6, 0, 2.6]) b.window([u, 1.2, 4 * f], [f, 0, 0], 0.9, 1.5, 0x4d7c6a, 2, 3); b.window([4.5 * f, 1.2, 0], [0, 0, -f], 0.9, 1.5, 0x4d7c6a, 2, 3); } b.quad([-0.6, 0, 4.04], [0.6, 0, 4.04], [0.6, 2.3, 4.04], [-0.6, 2.3, 4.04], skin(0x4d7c6a, BOARDS)); b.lathe(0, 4.2, 0, [[2.2, 0], [1.75, T - 5], [2.0, T - 4.7], [2.0, T - 4.3]], k, 18); lantern(T, 1.45, skin(0xe8e5dc)); }
    else { const T = 17; b.lathe(0, 0, 0, [[2.35, -2], [2.13, 5], [1.95, 9], [1.45, T]], (i) => (i === 1 ? red : white), 20); lantern(T, 1.4, red); slits(T, 2.3, 1.5); this.keeper(b, x, z, 9, 0x7c2a1e, false); }
  }
  /** Keeper's dwelling beside a light. */
  private keeper(b: Builder, x: number, z: number, w: number, c: number, tiles: boolean) { for (let i = 0; i < 12; i++) { const a = i * 0.52 + 0.4, px = x + Math.cos(a) * 15, pz = z + Math.sin(a) * 15, s = this.seat(px, pz, a, w, 6, 2.6, 4); if (!s) continue; this.land.take(px, pz, 7); b.at(px, s.y, pz, a); H.gabled(b, { w, d: 5.8, h: 2.9, rise: 2.5, wall: skin(c, this.region === 'caribbean' ? PLASTER : tiles ? PLASTER : BOARDS), roof: tiles ? skin(0xf4b49a, TILES) : skin(0x55504a, SLATE), trim: 0xe6e3da, foot: s.foot }); for (const u of [-w * 0.3, 0, w * 0.3]) b.window([u, 0.95, 2.9], [1, 0, 0], 1, 1.2, 0xe6e3da); return; } }

  /** Farms, cottages, ruins, walls and turbines away from the harbours. */
  private *countryside(r: Rnd): Steps {
    const { land, region, high } = this, W = WORLD_HALF - 60, tries = (n: number, max: number, ok: (x: number, z: number, h: number, s: number, d: number) => boolean, f: (x: number, z: number, uphill: number) => boolean) => { let c = 0; for (let i = 0; i < n && c < max; i++) { const x = (r() * 2 - 1) * W, z = (r() * 2 - 1) * W; if (!land.visible(x, z)) continue; const [gx, gz] = land.grad(x, z), h = land.height(x, z); if (h > 1 && ok(x, z, h, Math.hypot(gx, gz), land.inland(x, z)) && f(x, z, Math.atan2(-gx, -gz))) c++; } return c; };
    const place = (x: number, z: number, ry: number, w: number, d: number, drop: number, f: (b: Builder, foot: number) => void, low = 1.6) => { const b = this.square(x, z); return this.build(b, { x, z, ry }, w, d, drop, (foot) => f(b, foot), low); };
    const own = WILD[region]?.({ r, land, high, ground: terrainHeight, square: (x, z) => this.square(x, z), bush: (...a) => this.bush(...a), shoreline: (...a) => this.shoreline(...a), tries, place }); if (own) yield* own; yield;
    if (region === 'sweden') tries(2600, 58, (_x, _z, h, s, d) => h < 13 && s < 0.16 && d > 20, (x, z, up) => { if (!place(x, z, up + (r() - 0.5) * 0.6, 12, 7, 2.2, (b, f) => H.cottage(b, r, f), 2.2)) return false; if (r() > 0.6) place(x + 13, z + 6, up + 1.2, 7, 5, 2, (b, f) => { H.gabled(b, { w: 6, d: 4.4, h: 2.4, rise: 1.8, wall: skin(0x7c2a1e, BOARDS), roof: skin(0x55504a, SLATE), trim: 0xe6e3da, foot: f }); }); return true; });
    if (region === 'norway') { // farms on the green shelves
      tries(9000, 44, (_x, _z, h, s, d) => h < 150 && s < 0.24 && d > 45, (x, z, up) => { const ry = up + (r() - 0.5) * 0.5, c = Math.cos(ry), s = Math.sin(ry); if (!place(x, z, ry, 11, 8, 3.6, (b, f) => H.norseHouse(b, r, f), 2)) return false; place(x + c * 24, z - s * 24, ry + (r() > 0.5 ? 1.57 : 0.1), 20, 9, 5, (b, f) => H.barn(b, r, f)); if (r() > 0.35) place(x - c * 15, z + s * 15, ry, 5, 5, 2.6, (b, f) => H.stabbur(b, f)); if (r() > 0.6) place(x - s * 20, z - c * 20, ry + 0.3, 11, 8, 3.6, (b, f) => H.norseHouse(b, r, f)); return true; });
      yield; this.shoreline(r, 60, (x, z, ry) => { const b = this.square(x, z); b.at(x, 1.2, z, ry); H.boathouse(b, r, skin(r() > 0.5 ? 0x8a2f22 : 0x6d5f4e, BOARDS), r() > 0.4 ? skin(0x65733b, TURF) : skin(0x55524e, SLATE), 0xe6e3da, 2.6); });
    }
    if (region === 'denmark') { tries(6000, 34, (_x, _z, h, s, d) => h > 3 && s < 0.1 && d > 110, (x, z) => place(x, z, r() * 6.28, 34, 34, 5, (b, f) => H.daneFarm(b, r, f), 3)); yield; tries(3000, 30, (_x, _z, h, s, d) => h > 3 && s < 0.12 && d > 60, (x, z, up) => place(x, z, up, 12, 7, 2.6, (b, f) => H.daneHouse(b, r, f, { farm: true }), 3)); yield; tries(2500, 3, (_x, _z, h, s, d) => h > 6 && s < 0.09 && d > 350, (x, z) => place(x, z, r() * 0.6 - 0.3, 46, 32, 5, (b, f) => H.daneChurch(b, f), 4)); yield; this.turbines(r); }
    if (region === 'caribbean') { tries(5000, 60, (_x, _z, h, s, d) => h < 90 && s < 0.4 && d > 40, (x, z, up) => place(x, z, up + (r() - 0.5) * 0.5, 9, 9, 4.6, (b, f) => H.chattel(b, r, f), 2) && (this.bush('palm', x + 8, z + 3, 9 + r() * 3, r), true)); yield; this.shoreline(r, 10, (x, z, ry) => { const p = { x: x - Math.sin(ry) * 14, z: z - Math.cos(ry) * 14 }; if (terrainHeight(p.x, p.z) > 0.9 && terrainHeight(p.x, p.z) < 4) { const b = this.square(p.x, p.z); b.at(p.x, terrainHeight(p.x, p.z), p.z, ry); H.beachBar(b, r); } }); }
    if (region === 'mediterranean') {
      tries(6000, 55, (_x, _z, h, s, d) => h < 220 && s < 0.4 && d > 40, (x, z, up) => { const white = r() > 0.5; if (!place(x, z, up + (r() - 0.5) * 0.4, 9, 8, 5, (b, f) => (white ? H.cube(b, r, f) : H.terra(b, r, f, 9)), 2)) return false; for (let i = 0; i < 4; i++) this.bush('cypress', x + 9 + i * 3.4 * Math.cos(up), z - i * 3.4 * Math.sin(up) + 4, 8 + r() * 4, r); return true; }); yield; tries(6000, 5, (_x, _z, h, s, d) => h > 14 && s < 0.45 && d < 130, (x, z) => place(x, z, r() * 6, 9, 9, 6, (b, f) => H.watchtower(b, r, f), 6)); yield; tries(3000, 6, (_x, _z, h, s) => h > 60 && s < 0.4, (x, z, up) => place(x, z, up, 9, 6, 5, (b, f) => H.domeChurch(b, f, 0.7)));
      yield; this.terraces(r, high ? 190 : 90);
    }
  }
  /** Points at the water's edge where a small building can stand half afloat. */
  private shoreline(r: Rnd, n: number, f: (x: number, z: number, ry: number) => void) { const c = this.land.coast; for (let i = 0, k = 0; i < n * 5 && k < n && c.length; i++) { const p = c[Math.floor(r() * c.length)]; if (p.back > 7 || p.back < 1 || !this.land.free(p.x, p.z, 8)) continue; this.land.take(p.x, p.z, 7); f(p.x - p.ux, p.z - p.uz, Math.atan2(p.ux, p.uz)); k++; } }
  /** Dry stone walls that follow the contours of the olive slopes. */
  private terraces(r: Rnd, n: number) {
    const { land } = this, k = skin(0xeadfc6, STONE); for (let i = 0, c = 0; i < n * 40 && c < n; i++) {
      let x = (r() * 2 - 1) * (WORLD_HALF - 100), z = (r() * 2 - 1) * (WORLD_HALF - 100); const h = land.height(x, z); if (h < 6 || h > 190 || !land.visible(x, z) || vnoise(x * 0.0032, z * 0.0032, 81) < 0.05) continue; const [gx, gz] = land.grad(x, z), s0 = Math.hypot(gx, gz); if (s0 < 0.1 || s0 > 0.55) continue; c++;
      const b = this.square(x, z); b.at(0, 0, 0); const pts: [number, number, number, number, number][] = []; for (let q = 0; q < 12; q++) { const y = terrainHeight(x, z), ax = terrainHeight(x + 3, z) - y, az = terrainHeight(x, z + 3) - y, l = Math.hypot(ax, az); if (l < 0.2 || (q && Math.abs(y - pts[q - 1][1]) > 1.1)) break; pts.push([x, y, z, ax / l, az / l]); x += (-az / l) * 6; z += (ax / l) * 6; if (!land.free(x, z, 3)) break; }
      if (pts.length < 4) continue;
      for (let q = 0; q < pts.length - 1; q++) { const p = pts[q], e = pts[q + 1], T = 0.55, lo = (a: typeof p): P3 => [a[0], a[1] - 1, a[2]], hi = (a: typeof p, u = 0): P3 => [a[0] + a[3] * u, a[1] + 0.95, a[2] + a[4] * u], uv: [number, number][] = [[q * 6, 0], [q * 6 + 6, 0], [q * 6 + 6, 1.95], [q * 6, 1.95]]; b.quad(lo(e), lo(p), hi(p), hi(e), k, null, uv); b.quad(hi(e), hi(p), hi(p, T), hi(e, T), k); }
    }
  }
  private turbines(r: Rnd) {
    const { land } = this, put = (x: number, z: number, y: number, sea: boolean) => { const b = this.square(x, z), w = skin(0xe9ebea); b.at(x, y, z, 0); if (sea) b.lathe(0, -18, 0, [[2.6, 0], [2.6, 23], [3.4, 23], [3.4, 23.4], [0, 23.4]], (i) => (i === 0 ? skin(0xe0b02c) : skin(0x8c9296)), 14); b.lathe(0, sea ? 5 : -2, 0, [[2.1, 0], [1.6, 32], [1.15, sea ? 64 : 62]], w, 16); const T = sea ? 69.6 : 60; b.at2(-0.5 * Math.PI, () => { b.box(0, T, 0, 8.6, 2.9, 2.7, w, w, { bottom: true }); }); this.spinners.push({ kind: 'turbine', x: x - 5, y: y + T + 1.45, z, ry: -Math.PI / 2 }); };
    // On land: a short row on open fields, well behind the shore.
    for (let i = 0, rows = 0; i < 500 && rows < 2; i++) { const x = (r() * 2 - 1) * 4600, z = (r() * 2 - 1) * 4600, a = r() * 3.14, p = [0, 1, 2, 3].map((k) => [x + Math.cos(a) * k * 170, z + Math.sin(a) * k * 170]); if (!p.every(([u, v]) => Math.abs(u) < 4900 && Math.abs(v) < 4900 && land.inland(u, v) > 230 && land.free(u, v, 45) && land.grad(u, v).every((g) => Math.abs(g) < 0.15) && HARBOURS.every((h) => Math.hypot(h.x - u, h.z - v) > 420))) continue; for (const [u, v] of p) { land.take(u, v, 14); put(u, v, terrainHeight(u, v), false); } rows++; }
    // At sea: one straight row, away from land, harbours and the racing area.
    for (let i = 0; i < 700; i++) { const a = r() * 6.283, d = 2300 + r() * 1900, x = Math.cos(a) * d, z = Math.sin(a) * d, e = a + 1.57 + (r() - 0.5) * 0.6, p = [-2, -1, 0, 1, 2].map((k) => [x + Math.cos(e) * k * 330, z + Math.sin(e) * k * 330]); if (!p.every(([u, v]) => Math.hypot(u, v) > 2000 && Math.abs(u) < 4800 && Math.abs(v) < 4800 && fairwayGap(this.region, u, v) > 90 && terrainHeight(u, v) < -4.5 && [0, 1, 2, 3, 4, 5].every((q) => terrainHeight(u + Math.cos(q) * 260, v + Math.sin(q) * 260) < -1) && HARBOURS.every((h) => Math.hypot(h.x - u, h.z - v) > 800))) continue; for (const [u, v] of p) { put(u, v, 0, true); OFFSHORE.push({ x: u, z: v }); } break; }
  }
  /** Blades of a turbine, pointing along +z. */
  static rotor(b: Builder) { const w = skin(0xeceeed); b.at(0, 0, 0); b.lathe(0, 0, 0, [[0.001, -1.2], [1, -0.7], [1.3, 0.3], [1.3, 1.4]], w, 12); const R = 33, sec = (t: number): P3[] => { const c = t < 0.08 ? 0.8 : 2.5 * (1 - t) + 0.45, th = t < 0.08 ? 0.8 : 0.36 * (1 - t) + 0.05, tw = 0.35 * (1 - t); return [[-c * 0.32, th * 0.4], [0, th * 0.55], [c * 0.68, 0.02], [0, -th * 0.4], [-c * 0.32, th * 0.4]].map(([x, z]) => [x * Math.cos(tw) - z * Math.sin(tw), t * R + 0.8, x * Math.sin(tw) + z * Math.cos(tw)] as P3); }; for (let i = 0; i < 3; i++) { const a = (i / 3) * 6.283, turn = (p: P3): P3 => [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a), p[2]], ts = [0, 0.07, 0.16, 0.3, 0.5, 0.72, 0.9, 1]; b.patch(ts.map((t) => sec(t).map(turn)), w, true); } }
}
