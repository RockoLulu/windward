import { txt } from '../ui/lang.ts';
import { LEVELS, Patrol, USUAL, levelOf, view, type Craft, type Flotsam, type Light, type Watch, type Word } from './coastguard.ts';
import type { Mover } from './crossings.ts';
import { iceAt } from './ice.ts';
import { TAU, clamp, mulberry, vecBearing } from './math.ts';
import { reserved } from './ports.ts';
import type { Seamark } from './seamarks.ts';
import { touchdown, whereabouts, worth, type Cargo, type Drop, type Spot } from './parcels.ts';
import { ahead, lane, type Point } from './waterway.ts';
import type { Env, WindSample } from './weather.ts';
import { AIRFIELDS, HARBOURS, LIGHTHOUSES, ROUTES, type DepthMap } from './world.ts';

export const CARGO: Cargo[] = [{ name: txt('Rum'), mass: 34, pay: 110 }, { name: txt('Cigars'), mass: 22, pay: 130 }, { name: txt('Raw-milk cheese'), mass: 28, pay: 90 }, { name: txt('Not what you think'), mass: 31, pay: 160 }];
export type At = 'quay' | 'aboard' | 'free' | 'home' | 'lost';
export type Fate = '' | 'land' | 'sunk' | 'seized' | 'over';
export const ATS: At[] = ['quay', 'aboard', 'free', 'home', 'lost'], FATES: Fate[] = ['', 'land', 'sunk', 'seized', 'over'], WORDS: Word[] = ['halt', 'low', 'caught', 'clean', 'lost', 'shoal', 'found', 'seized', 'tired'];
export interface Parcel { id: number; kind: number; at: At; /** Boat or aircraft that has it. */ by: string; drop: Drop | null; /** Metres between mark and splash, height it was thrown from; null when the computer's pilot threw it. */ off: number | null; high: number; fate: Fate }
/** A plane of the computer: over the mark at `t`, on heading `h`. */
export interface Courier { t: number; x: number; z: number; h: number }
export interface Call { n: number; word: Word; patrol: number; who: string }
/** Everything there is to know about a run, as it travels. */
export interface Log { n: number; t0: number; mark: Point; cove: Point; parcels: Parcel[]; courier: Courier | null; patrols: number[][]; eyes: Record<string, number>; calls: Call[]; pot: number; fines: Record<string, number>; dark: string[]; over: boolean; /** How keen the coastguard is; versions before the levels leave it out. */ level?: number }
export const COURIER = 'courier', RUNNER = 'runner';
/** Seconds: to load one package, to lift one out of the water, to hand one over; until smoke and lamp are out, and until the last of them has sunk. */
export const LOAD = 3, LIFT = 1.4, HAND = 2, SMOKE = 720, LAMP = 1800, SINK = 1800;
/** Way a boat may have on while lifting or handing over, m/s, and how near the cove she has to be. */
export const SLOW = 2.1, COVE = 45;
/** Speed of the computer's plane, and how long before and after the mark it can be seen. */
export const CRUISE = 47, PASS = 66;
const FINE = [40, 30];

export const reachOf = (c: { spec: { hull: { loa: number } } }) => c.spec.hull.loa * 0.55 + 4;
/** Seaplanes lie well off where a harbour is narrow or shallow; the tender comes out to them, m. */
const ROADS = 750;
/** Where an aircraft of this kind takes freight on board: the nearest harbour or airfield. */
export const quayFor = (c: Pick<Craft, 'x' | 'z' | 'loads'>) => { const l: { name: string; x: number; z: number }[] = c.loads === 'grass' ? AIRFIELDS : HARBOURS; let b = l[0]; for (const q of l) if (Math.hypot(q.x - c.x, q.z - c.z) < Math.hypot(b.x - c.x, b.z - c.z)) b = q; return b; };
export const atQuay = (c: Craft) => { const q = quayFor(c); return !c.up && !!q && Math.hypot(q.x - c.x, q.z - c.z) < (c.loads === 'grass' ? 420 : ROADS); };
/** Height of the computer's plane along its line: low, but over the hills. */
export function courierAt(c: Courier, t: number, map: DepthMap) {
  const s = (t - c.t) * CRUISE, sx = Math.sin(c.h), sz = -Math.cos(c.h); let y = 0, w = 0; for (let d = -900; d <= 900; d += 150) { let top = 0; for (const e of [-250, 0, 250]) top = Math.max(top, map.heightAt(c.x + sx * (s + d + e), c.z + sz * (s + d + e))); const k = 1 - Math.abs(d) / 1050; y += k * top; w += k; }
  return { x: c.x + sx * s, z: c.z + sz * s, y: 85 + 1.5 * (y / w), h: c.h };
}

/** Finds places for a run: open deep water for the mark, a quiet shallow corner for the cove. */
export function sites(map: DepthMap, rnd: () => number, at: Point, near: number, far: number, draft: number, busy: (x: number, z: number) => boolean): { mark: Point; cove: Point } | null {
  const X = map.halfX - 500, Z = map.halfZ - 500, ring = (p: Point, a: number, b: number) => { const h = rnd() * TAU, r = a + rnd() * (b - a); return { x: p.x + Math.sin(h) * r, z: p.z + Math.cos(h) * r }; }, off = (p: Point, d: number) => HARBOURS.every((h) => Math.hypot(h.x - p.x, h.z - p.z) > d), inside = (p: Point) => Math.abs(p.x) < X && Math.abs(p.z) < Z;
  const land = (p: Point, d: number) => { let n = 0; for (let a = 0; a < TAU; a += TAU / 12) for (let r = 30; r <= d; r += 25) if (map.heightAt(p.x + Math.sin(a) * r, p.z + Math.cos(a) * r) > 0.3) { n++; break; } return n; };
  for (let pass = 0; pass < 4; pass++) {
    const need = draft + 1, wide = [90, 60, 35, 20][pass];
    for (let i = 0; i < 40; i++) {
      const mark = ring(at, near, far * (1 + pass * 0.4)); if (!inside(mark) || !off(mark, pass < 2 ? 380 : 200) || busy(mark.x, mark.z) || iceAt(mark.x, mark.z) > 0 || map.heightAt(mark.x, mark.z) > -(need + (pass < 2 ? 3 : 1)) || land(mark, wide)) continue;
      if (draft > 0) { const w = lane(map, at, mark, need); const e = w[w.length - 1]; if (!e || Math.hypot(e.x - mark.x, e.z - mark.z) > 30) continue; }
      let cove: Point | null = null, best = 2 - pass; for (let j = 0; j < 220; j++) {
        const c = ring(mark, 420, 1300 + pass * 500), h = map.heightAt(c.x, c.z); if (h > -need || h < -(need + 7 + pass * 4) || !inside(c) || !off(c, 420) || reserved(c.x, c.z) || busy(c.x, c.z) || iceAt(c.x, c.z) > 0) continue;
        const s = land(c, 110) + 2 * (1 - map.shelterAt(c.x, c.z)); if (s > best) { best = s; cove = c; }
      }
      if (!cove) continue; const w = lane(map, mark, cove, need), e = w[w.length - 1]; if (e && Math.hypot(e.x - cove.x, e.z - cove.z) < 30) return { mark, cove };
    }
  }
  return null;
}
/** Rounds of the patrol boats: past harbours, lighthouses and along the fairways of the neighbourhood, in deep water all the way. */
export function beats(map: DepthMap, rnd: () => number, mid: Point, n: number, mark: Point = mid): Point[][] {
  const deep = (x: number, z: number) => Math.abs(x) < map.halfX - 60 && Math.abs(z) < map.halfZ - 60 && map.heightAt(x, z) < -4 && iceAt(x, z) === 0 && ahead(map, x, z, 0, 40, 3) >= 40 && ahead(map, x, z, Math.PI, 40, 3) >= 40, near = (p: Point) => Math.hypot(p.x - mid.x, p.z - mid.z), off = (p: Point) => Math.hypot(p.x - mark.x, p.z - mark.z), known: Point[] = [];
  for (const h of HARBOURS) for (let u = 90; u < 400; u += 30) { const p = { x: h.x + Math.sin(h.dir) * u, z: h.z - Math.cos(h.dir) * u }; if (deep(p.x, p.z) && !reserved(p.x, p.z)) { known.push(p); break; } }
  for (const l of LIGHTHOUSES) for (let a = rnd() * TAU, i = 0; i < 12; i++, a += TAU / 12) { const p = { x: l.x + Math.sin(a) * 220, z: l.z + Math.cos(a) * 220 }; if (deep(p.x, p.z)) { known.push(p); break; } }
  for (const r of ROUTES) for (const [x, z] of r) if (deep(x, z)) known.push({ x, z });
  const out: Point[][] = []; for (let k = 0; k < n; k++) {
    const l: Point[] = [], add = (p: Point) => { if (l.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > 350)) l.push(p); };
    known.filter((p) => near(p) < 2800 && off(p) > 700).sort((a, b) => near(a) * (0.6 + rnd()) - near(b) * (0.6 + rnd())).slice(0, 3).forEach(add);
    for (let i = 0; i < 200 && l.length < 5; i++) { const a = rnd() * TAU, r = 800 + rnd() * 1000, p = { x: mid.x + Math.sin(a) * r, z: mid.z + Math.cos(a) * r }; if (deep(p.x, p.z) && off(p) > 700) add(p); }
    // Only what one can get to from the first of them.
    const w = l.filter((p, i) => { if (!i) return true; const q = lane(map, l[0], p, 2.4), e = q[q.length - 1]; return !!e && Math.hypot(e.x - p.x, e.z - p.z) < 30; }); w.sort((a, b) => vecBearing(a.x - mark.x, a.z - mark.z) - vecBearing(b.x - mark.x, b.z - mark.z));
    // They pass the mark at some distance, or nobody would choose it: a leg that cuts across is sailed back the way she came.
    const cuts = (a: Point, b: Point) => { const dx = b.x - a.x, dz = b.z - a.z, f = clamp(((mark.x - a.x) * dx + (mark.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1); return Math.hypot(a.x + dx * f - mark.x, a.z + dz * f - mark.z) < 430; };
    let best: Point[] = []; for (let i = 0; i < w.length; i++) { const c = [w[i]]; while (c.length < w.length && !cuts(c[c.length - 1], w[(i + c.length) % w.length])) c.push(w[(i + c.length) % w.length]); if (c.length > best.length) best = c; }
    if (best.length < 2) best = w; if (best.length > 2 && cuts(best[best.length - 1], best[0])) best = [...best, ...best.slice(1, -1).reverse()]; if (best.length > 1) { if (k % 2) best.reverse(); out.push(best); }
  }
  return out;
}

export interface Setting { n: number; seed: number; env: Env; /** Boats and aircraft of the players. */ craft: Craft[]; ships: () => Mover[]; buoys: Seamark[]; busy(x: number, z: number): boolean; /** How keen the coastguard is, the usual when left out. */ level?: number }

/** A run in progress. The device that owns it calls `update`; all others lay the log they are sent over their own with `adopt`. */
export class Run {
  readonly env: Env; readonly n: number; t0: number; mark: Point = { x: 0, z: 0 }; cove: Point = { x: 0, z: 0 }; parcels: Parcel[] = []; courier: Courier | null = null; patrols: Patrol[] = []; eyes: Record<string, number> = {}; calls: Call[] = []; pot = 0; fines: Record<string, number> = {}; dark: string[] = []; over = false; level = USUAL;
  light: Light; private craft: Craft[] = []; private readonly o: Setting | null; private readonly rnd: () => number; private readonly threw = new Map<string, number>(); private readonly work = new Map<string, number>(); private said = 0; private reports: number[][] = []; private heard = 0; private dawn = -9; private readonly spot: Spot = { x: 0, y: 0, z: 0, chute: 0, state: 'fall' };
  private constructor(env: Env, n: number, o: Setting | null) { this.env = env; this.n = n; this.o = o; this.t0 = env.t; this.level = levelOf(o?.level); this.rnd = mulberry(o?.seed ?? 1); this.light = view(env); }

  /** Lays out a new run, or null where no place for one is found. */
  static plan(o: Setting): Run | null {
    const r = new Run(o.env, o.n, o), { rnd } = r, map = o.env.map, boats = o.craft.filter((c) => !c.loads && !c.flies), air = o.craft.find((c) => c.loads); if (!o.craft.length) return null;
    const at = boats.length ? { x: boats[0].x, z: boats[0].z } : quayFor(air ?? o.craft[0]), draft = boats.length ? Math.max(...boats.map((b) => b.draft)) : 0.6;
    const s = boats.length ? sites(map, rnd, at, 480, 1050, draft, o.busy) : sites(map, rnd, at, 1700, 3200, 0, o.busy); if (!s) return null; r.mark = s.mark; r.cove = s.cove;
    r.parcels = Array.from({ length: 3 }, (_, i): Parcel => ({ id: i, kind: Math.floor(rnd() * CARGO.length), at: air ? 'quay' : 'aboard', by: air ? '' : COURIER, drop: null, off: null, high: 0, fate: '' }));
    const mid = { x: (s.mark.x + s.cove.x) / 2, z: (s.mark.z + s.cove.z) / 2 };
    beats(map, rnd, mid, LEVELS[r.level].boats[o.craft.length > 2 ? 1 : 0], s.mark).forEach((b, i) => { // They begin where nobody has them in sight.
      const far = (p: Point) => Math.min(...o.craft.map((c) => Math.hypot(c.x - p.x, c.z - p.z)), Math.hypot(s.mark.x - p.x, s.mark.z - p.z), ...r.patrols.map((q) => Math.hypot(q.x - p.x, q.z - p.z))); let k = 0; b.forEach((p, j) => { if (far(p) > far(b[k])) k = j; }); r.patrols.push(new Patrol(i, [...b.slice(k), ...b.slice(0, k)])); });
    return r;
  }
  get mine() { return !!this.o; }
  held(id: string) { let n = 0; for (const p of this.parcels) if (p.at === 'aboard' && p.by === id) n++; return n; }
  /** Kilograms on board of somebody. */
  load(id: string) { let m = 0; for (const p of this.parcels) if (p.at === 'aboard' && p.by === id) m += CARGO[p.kind].mass; return m; }
  where(p: Parcel, t = this.env.t, out: Spot = this.spot) { return p.drop ? whereabouts(p.drop, t, this.env.map, out) : null; }
  /** Its smoke or its lamp still burns. */
  lit(p: Parcel) { const s = this.env.t - (p.drop?.t ?? 0); return this.light.day > 0.4 ? s < SMOKE : s < LAMP; }
  private call(word: Word, p: Patrol, who: string) { this.calls.push({ n: ++this.said, word, patrol: p.id, who }); if (this.calls.length > 5) this.calls.shift(); }
  private lose(p: Parcel, fate: Fate) { p.at = 'lost'; p.fate = fate; p.by = ''; p.drop = null; }

  // ------------------------------------------------------------ what players do; the owner checks it
  /** Thrown from an aircraft. The record must fit where she is and what she can do. */
  drop(id: string, d: Drop, parcel?: number): boolean {
    const p = this.parcels.find((q) => q.at === 'aboard' && q.by === id && (parcel === undefined || q.id === parcel)), c = this.craft.find((q) => q.id === id); if (!p || !c || this.over) return false;
    const late = clamp(this.env.t - d.t, -2, 12); if (this.env.t - d.t > 12 || d.t - this.env.t > 2 || Math.hypot(d.x - (c.x - c.vx * late), d.z - (c.z - c.vz * late)) > 160 + 25 * Math.abs(late) || Math.hypot(d.vx, d.vy, d.vz) > 110 || Math.hypot(d.wx, d.wz) > 45 || d.y > 1500) return false;
    this.free(p, d); p.high = d.y; const e = touchdown(d, this.env.map); p.off = Math.hypot(e.x - this.mark.x, e.z - this.mark.z); this.threw.set(id, this.env.t); return true;
  }
  /** Over the side with it, and it sinks: there is a sack of salt in every package for that. */
  toss(id: string): boolean { const p = this.parcels.find((q) => q.at === 'aboard' && q.by === id), c = this.craft.find((q) => q.id === id); if (!p || !c || c.up || id === COURIER) return false; this.lose(p, 'over'); this.threw.set(id, this.env.t); return true; }
  lamps(id: string, dark: boolean) { this.dark = this.dark.filter((q) => q !== id); if (dark) this.dark.push(id); }
  end() { this.over = true; }
  private free(p: Parcel, d: Drop) { p.at = 'free'; p.by = ''; p.drop = d; }

  /** `craft`: everybody who can be seen, players and helpers of the computer. */
  update(dt: number, craft: Craft[]) {
    const env = this.env, t = env.t, o = this.o; if (t - this.dawn > 1) { this.dawn = t; this.light = view(env); } this.craft = craft; for (const c of craft) c.dark = this.dark.includes(c.id);
    if (!o) { for (const [i, p] of this.patrols.entries()) if (this.reports[i]) p.follow(this.reports[i], t - this.heard, dt); return; } if (this.over) return;
    this.fly(t, craft); this.handle(dt, t, craft);
    for (const c of craft) c.dark = this.dark.includes(c.id);
    const flotsam: Flotsam[] = []; for (const p of this.parcels) { const s = p.at === 'free' ? this.where(p) : null; if (!s) continue; if (s.state === 'land') { this.lose(p, 'land'); continue; } if (t - p.drop!.t > SINK) { this.lose(p, 'sunk'); continue; } flotsam.push({ id: p.id, x: s.x, y: s.y, z: s.z, falling: s.state === 'fall', lit: this.lit(p) }); }
    const L = LEVELS[this.level], w: Watch = { t, env, level: L, light: this.light, craft, flotsam, held: (id) => this.held(id), threw: (id) => t - (this.threw.get(id) ?? -999), buoys: o.buoys, others: [...o.ships(), ...this.patrols], say: (word, p, who) => this.call(word, p, who),
      seize: (_, id) => { const p = this.parcels.find((q) => q.id === id); if (p?.at === 'free') this.lose(p, 'seized'); }, caught: (_, id) => { const l = this.parcels.filter((p) => p.at === 'aboard' && p.by === id); this.fines[id] = (this.fines[id] ?? 0) + (FINE[0] + FINE[1] * l.length) * L.fine; for (const p of l) this.lose(p, 'seized'); } };
    this.eyes = {}; for (const p of this.patrols) { p.update(w, dt); for (const [id, e] of p.eyes) if (e.k > (this.eyes[id] ?? 0.04)) this.eyes[id] = Math.round(e.k * 100) / 100; }
    if (this.parcels.every((p) => p.at === 'home' || p.at === 'lost')) this.over = true;
  }
  /** The computer's plane comes when somebody is there to see it, or when the time is up. */
  private fly(t: number, craft: Craft[]) {
    const left = this.parcels.filter((p) => p.at === 'aboard' && p.by === COURIER); if (!left.length) return; const map = this.env.map;
    if (!this.courier) {
      if (t - this.t0 < 240 && !craft.some((c) => !c.up && Math.hypot(c.x - this.mark.x, c.z - this.mark.z) < 450)) return;
      let h = 0, low = 1e9; for (let i = 0; i < 24; i++) { const a = this.rnd() * TAU; let top = 0; for (let s = -2800; s < 2800; s += 140) top = Math.max(top, map.heightAt(this.mark.x + Math.sin(a) * s, this.mark.z - Math.cos(a) * s)); if (top + i < low) { low = top + i; h = a; } }
      // He knows his trade: he allows for the wind and is some twenty metres out.
      const w = this.wind(this.mark), at = { t: 0, ...this.mark, h }, e = touchdown({ t: 0, x: 0, y: courierAt(at, 0, map).y, z: 0, vx: Math.sin(h) * CRUISE, vy: 0, vz: -Math.cos(h) * CRUISE, ...w }, SEA), err = () => (this.rnd() + this.rnd() - 1) * 45; this.courier = { t: t + PASS - 4, x: this.mark.x - e.x + err(), z: this.mark.z - e.z + err(), h };
    }
    const c = this.courier; for (const p of left) { const at = c.t + (p.id - 1) * 1.1; if (t < at) continue; const { x, y, z } = courierAt(c, at, map); this.free(p, { t: at, x, y, z, vx: Math.sin(c.h) * CRUISE, vy: 0, vz: -Math.cos(c.h) * CRUISE, ...this.wind({ x, z }) }); this.threw.set(COURIER, t); }
  }
  private readonly air: WindSample = { x: 0, z: 0, speed: 0, from: 0 };
  private wind(p: Point) { const w = this.env.wind(p.x, p.z, this.air); return { wx: w.x, wz: w.z }; }
  /** Loading, lifting out of the water and handing over go by themselves once a boat lies still in the right place. */
  private handle(dt: number, t: number, craft: Craft[]) {
    const busy = (id: string, need: number) => { const k = (this.work.get(id) ?? 0) + dt; this.work.set(id, k >= need ? 0 : k); return k >= need; };
    for (const c of craft) {
      if (c.up || c.id === COURIER) { this.work.delete(c.id); continue; } let on = false;
      if (c.flies || c.loads) { const p = c.loads && this.parcels.find((s) => s.at === 'quay'); if (p && c.sog < 1 && atQuay(c)) { on = true; if (busy(c.id, LOAD)) { p.at = 'aboard'; p.by = c.id; } } }
      else {
        if (c.over) { for (const p of this.parcels) if (p.at === 'aboard' && p.by === c.id) { this.free(p, { t: t - 1, x: c.x + (p.id - 1) * 1.6, y: 0, z: c.z + 1.2, vx: 0, vy: 0, vz: 0, ...this.wind(c) }); } this.work.delete(c.id); continue; }
        if (this.held(c.id) && c.sog < SLOW && Math.hypot(this.cove.x - c.x, this.cove.z - c.z) < COVE + c.spec.hull.loa / 2) { on = true; if (busy(c.id, HAND)) { const p = this.parcels.find((s) => s.at === 'aboard' && s.by === c.id)!; p.at = 'home'; this.pot += Math.round((worth(CARGO[p.kind], p.off, p.high, t - this.t0) * LEVELS[this.level].pay) / 5) * 5; } }
        else if (c.sog < SLOW) for (const p of this.parcels) { const s = p.at === 'free' ? this.where(p) : null; if (!s || s.state !== 'float' || Math.hypot(s.x - c.x, s.z - c.z) > reachOf(c)) continue; on = true; if (busy(c.id, LIFT)) { p.at = 'aboard'; p.by = c.id; p.drop = null; } break; }
      }
      if (!on) this.work.delete(c.id);
    }
  }
  /** Somebody has gone. What was on board drifts where the boat last was. */
  gone(id: string) { const c = this.craft.find((q) => q.id === id); for (const p of this.parcels) if (p.at === 'aboard' && p.by === id) { if (!c || c.flies) { this.lose(p, 'sunk'); continue; } this.free(p, { t: this.env.t - 1, x: c.x, y: 0, z: c.z, vx: 0, vy: 0, vz: 0, ...this.wind(c) }); } }

  log(): Log { return { n: this.n, t0: this.t0, mark: this.mark, cove: this.cove, parcels: this.parcels, courier: this.courier, patrols: this.patrols.map((p) => p.report()), eyes: this.eyes, calls: this.calls, pot: this.pot, fines: this.fines, dark: this.dark, over: this.over, level: this.level }; }
  static from(env: Env, l: Log, at: number) { const r = new Run(env, l.n, null); r.patrols = l.patrols.map((p, i) => { const q = new Patrol(i, [{ x: p[0], z: p[1] }]); q.heading = p[2]; return q; }); r.adopt(l, at); return r; }
  /** Takes over the newer log; drop records that have not changed stay the same objects, because their path hangs on them. */
  adopt(l: Log, at: number) {
    for (const p of l.parcels) { const was = this.parcels.find((q) => q.id === p.id); if (was?.drop && p.drop && Math.abs(was.drop.t - p.drop.t) < 1e-3) p.drop = was.drop; }
    const { t0, mark, cove, parcels, courier, eyes, calls, pot, fines, dark, over } = l; Object.assign(this, { t0, mark, cove, parcels, courier, eyes, calls, pot, fines, dark, over, level: levelOf(l.level) }); this.reports = l.patrols; this.heard = at;
  }
}
/** Open sea, to aim over. */
const SEA = { heightAt: () => -50 } as unknown as DepthMap;
