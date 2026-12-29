import { type Mover, shove } from './crossings.ts';
import type { BoatSim } from './boat.ts';
import { ICE } from './ice.ts';
import { TAU, clamp, lerp, smooth, vecBearing, wrap } from './math.ts';
import { buoyAhead, type Seamark } from './seamarks.ts';
import type { Env } from './weather.ts';
import { ahead, lane, open, type Point } from './waterway.ts';

/** Somebody on the water or above it, as far as others can tell. */
export interface Craft extends Mover { id: string; heading: number; sog: number; y: number; /** How much of her shows above the water, m. */ tall: number; up: boolean; draft: number; /** Sails without lights. */ dark: boolean; /** Capsized. */ over?: boolean; /** An aircraft, wherever she is just now; and where she takes freight on board, when she has room for it. */ flies?: boolean; loads?: 'water' | 'grass' }
/** A package as the watch sees it. */
export interface Flotsam { id: number; x: number; y: number; z: number; falling: boolean; /** Smoke by day or lamp by night still burning. */ lit: boolean }
export type Mode = 'round' | 'look' | 'chase' | 'search' | 'seize';
export const MODES: Mode[] = ['round', 'look', 'chase', 'search', 'seize'];
export type Word = 'halt' | 'low' | 'caught' | 'clean' | 'lost' | 'shoal' | 'found' | 'seized' | 'tired';

/** A patrol boat: metres, water she needs under her, m/s on her rounds and going to have a look. */
export const CUTTER = { loa: 13.5, beam: 3.9, needs: 1.6, round: 5, look: 8.5 };
/** Seconds alongside that end a chase: of a boat lying still. Nobody steps across to one under way as easily, and least of all while she turns sharply. */
export const BOARD = 5;
/** How keen the coastguard is. Whatever the level, they know only what one of them has seen. */
export interface Level {
  /** Patrol boats, and with more than two players. */ boats: [number, number]; /** How far they see by day and how fast they grow suspicious, times the usual. In the dark all eyes are alike. */ see: number; mind: number; /** m/s flat out. */ top: number;
  /** Seconds they give somebody to heave to before they come at full speed, seconds they wait where they cannot follow, seconds they search, and seconds they leave somebody in peace afterwards. */ hail: number; wait: number; search: number; peace: number;
  /** Seconds after which they let somebody go whom they cannot get hold of. */ tire: number; /** How well they step across to a boat under way, of one lying still, and to one that keeps turning sharply. */ bold: number; swift: number; /** Do they call the others: never, for whoever is too fast for one of them, always. */ team: 0 | 1 | 2; /** Fine and pay, times the usual. */ fine: number; pay: number;
}
export const LEVELS: readonly Level[] = [
  { boats: [1, 2], see: 0.7, mind: 0.6, top: 12, hail: 14, wait: 20, search: 20, peace: 300, tire: 65, bold: 0.13, swift: 0, team: 0, fine: 0.5, pay: 0.8 },
  { boats: [2, 3], see: 1, mind: 1, top: 14, hail: 9, wait: 40, search: 45, peace: 170, tire: 150, bold: 0.13, swift: 0.045, team: 1, fine: 1, pay: 1 },
  { boats: [3, 4], see: 1.2, mind: 1.4, top: 19, hail: 6, wait: 75, search: 110, peace: 90, tire: 300, bold: 0.2, swift: 0.1, team: 2, fine: 2, pay: 1.5 },
];
export const USUAL = 1;
export const levelOf = (v: unknown) => (v === 0 || v === 1 || v === 2 ? v : USUAL);
/** m/s from which a boat is too fast for one of them. */
const QUICK = 9;

/** What the light and the weather leave of a clear day's view: 1 at noon in fair weather. */
export function view(env: Env) { const w = env.now; return { day: smooth(0.04, 0.34, env.sun().day), clear: clamp(w.vis / 9000, 0.3, 1) * (1 - 0.35 * w.rain) }; }
export type Light = ReturnType<typeof view>;
/** How far off a boat can be made out, m. Her lamps give her away at night; without them she is a shadow. */
export function range(c: Pick<Craft, 'spec' | 'dark' | 'up'>, l: Light) {
  const L = c.spec.hull.loa, day = c.up ? 1700 : 330 + 34 * L, night = c.up ? (c.dark ? 260 : 1500) : c.dark ? 95 + 7 * L : Math.min(day, 380 + 22 * L); return lerp(night, day, l.day) * l.clear;
}
/** Land and its trees between two points? Eyes at five metres, `top` metres of the other one showing. */
export function hidden(env: Env, ax: number, az: number, bx: number, bz: number, top: number) {
  const L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 22); for (let i = 1; i < n; i++) { const f = i / n, h = env.map.heightAt(ax + (bx - ax) * f, az + (bz - az) * f); if (h > 0.4 && h + (h > 2.5 ? 7 : 0) > 5 + (top - 5) * f) return true; } return false;
}

interface Eye { /** Suspicion 0..1. */ k: number; /** Seen at this moment. */ now: boolean; x: number; z: number; vx: number; vz: number; at: number; peace: number; /** The fastest she was seen to go. */ fast?: number }
export interface Watch { t: number; env: Env; level: Level; light: Light; craft: Craft[]; flotsam: Flotsam[]; /** Packages on board of a boat. */ held(id: string): number; /** Seconds since somebody threw something out of this aircraft or over this side, large when never. */ threw(id: string): number; buoys: Seamark[]; others: Mover[]; say(w: Word, p: Patrol, who: string): void; seize(p: Patrol, parcel: number): void; caught(p: Patrol, id: string): void }

/** One patrol boat. She goes by what she sees, keeps to deep water, and is quick. */
export class Patrol implements Mover {
  readonly id: number; readonly spec = { hull: { loa: CUTTER.loa, beam: CUTTER.beam } }; x: number; z: number; vx = 0; vz = 0; heading: number; sog = CUTTER.round;
  mode: Mode = 'round'; /** Called by another of them, to cut somebody off. */ helps = false; /** Boat or package she is after. */ target = ''; /** Boarding, 0..1. */ grip = 0;
  readonly eyes = new Map<string, Eye>(); private readonly tips = new Map<number, number>(); private readonly drift = new Map<number, Point>(); private readonly beat: Point[]; private leg = 0; private way: Point[] = []; private goal: Point | null = null; private planned = -99; private clock = 0; private since = 0; private waited = 0; private want = 0; private turnTo: number; private held = 0; private seeing = 0; private kept = 0; private dodge = 0; /** Stands in somebody's way rather than beside her. */ private post = false; private readonly spots: Point[] = []; private bar: { p: Point | null; t: number } = { p: null, t: -9 };
  constructor(id: number, beat: Point[], h = 0) { this.id = id; this.beat = beat; this.x = beat[0].x; this.z = beat[0].z; this.leg = 1 % beat.length; this.heading = this.turnTo = beat.length > 1 ? vecBearing(beat[1].x - this.x, beat[1].z - this.z) : h; }
  get blue() { return this.mode === 'chase' || this.mode === 'search'; }
  /** The most she suspects somebody of. */
  mind(id: string) { return this.eyes.get(id)?.k ?? 0; }
  sees(w: Watch, x: number, z: number, top: number, reach: number) { const d = Math.hypot(x - this.x, z - this.z); return d < reach && !hidden(w.env, this.x, this.z, x, z, top); }
  /** The lamp on her roof finds what lies ahead in the dark. */
  private beam(x: number, z: number) { return this.blue && Math.hypot(x - this.x, z - this.z) < 125 && Math.abs(wrap(vecBearing(x - this.x, z - this.z) - this.heading)) < 0.7; }

  private look(w: Watch, dt: number) {
    const keen = lerp(1, w.level.see, w.light.day); for (const c of w.craft) {
      let e = this.eyes.get(c.id); const reach = range(c, w.light) * keen, d = Math.hypot(c.x - this.x, c.z - this.z), now = (d < reach || (!c.up && this.beam(c.x, c.z))) && !hidden(w.env, this.x, this.z, c.x, c.z, c.y + c.tall); if (!e) { if (!now) continue; this.eyes.set(c.id, e = { k: 0, now, x: c.x, z: c.z, vx: c.vx, vz: c.vz, at: w.t, peace: -1 }); }
      e.now = now; const chasing = this.mode === 'chase' && this.target === c.id; if (now) { e.x = c.x; e.z = c.z; e.vx = c.vx; e.vz = c.vz; e.at = w.t; e.fast = Math.max(e.fast ?? 0, c.up ? 0 : c.sog); }
      if (chasing) { e.k = 1; continue; } if (w.t < e.peace) { e.k = 0; continue; }
      let more = 0; if (now) {
        const near = Math.sqrt(clamp(1.15 - d / reach, 0, 1)), held = w.held(c.id), close = lerp(45, 95, w.light.day);
        if (c.up) { if (c.y < 100 && d < 800) more += 0.05; if (w.threw(c.id) < 4) more += 0.3; }
        else {
          if (c.sog < 1.8 && w.flotsam.some((f) => !f.falling && Math.hypot(f.x - c.x, f.z - c.z) < 12 + c.spec.hull.loa)) more += (e.fast ?? 0) > QUICK ? 0.15 : 0.05;
          if (w.threw(c.id) < 4 && d < 260) more += 0.12; if (c.dark && w.light.day < 0.5) more += 0.09; if (held && d < close) more += 0.11 + 0.03 * held;
        }
        more *= near * w.level.mind;
      }
      e.k = clamp(e.k + (more || (now ? -1 / 110 : -1 / 70)) * dt, 0, 1);
    }
    for (const id of this.eyes.keys()) if (!w.craft.some((c) => c.id === id)) this.eyes.delete(id);
    for (const f of w.flotsam) {
      const l = w.light, reach = (f.falling ? lerp(120, 620, l.day) : f.lit ? lerp(230, 400, l.day) : lerp(35, 130, l.day)) * l.clear * keen; if (this.sees(w, f.x, f.z, f.falling ? f.y : f.lit ? 6 : 1.5, reach)) { this.tips.set(f.id, Math.min(1, (this.tips.get(f.id) ?? 0) + (f.falling ? 0.06 : 0.035) * w.level.mind * dt)); if (!f.falling) this.drift.set(f.id, { x: f.x, z: f.z }); } else this.drift.delete(f.id);
    }
    // What they had in view and is gone was lifted out by whoever is there.
    for (const [id, p] of this.drift) if (!w.flotsam.some((f) => f.id === id)) { this.drift.delete(id); for (const c of w.craft) { const e = this.eyes.get(c.id); if (e?.now && !c.up && w.held(c.id) && w.t > e.peace && Math.hypot(p.x - c.x, p.z - c.z) < 14 + c.spec.hull.loa) e.k = Math.min(1, e.k + 0.45 * w.level.mind); } }
    for (const id of this.tips.keys()) if (!w.flotsam.some((f) => f.id === id)) this.tips.delete(id);
  }
  /** `alone`: only this boat gives up, the others go on. */
  private turnAway(w: Watch, why: Word, who: string, alone = false) {
    if (!alone) w.say(why, this, who); for (const p of alone ? [this] : [this, ...this.mates(w).filter((q) => q.blue && q.target === who && (this.helps || q.helps))]) { p.mode = 'round'; p.target = ''; p.helps = false; p.grip = p.waited = 0; p.goal = null; const e = p.eyes.get(who); if (e) { e.k = 0; e.peace = w.t + w.level.peace; } }
  }
  private mates(w: Watch) { return w.others.filter((o): o is Patrol => o instanceof Patrol && o !== this); }
  /** Over the radio: where the one they are after was last seen, and who is needed. */
  private radio(w: Watch) {
    if (!w.level.team) return; const l = this.mates(w); if (this.blue) { const e = this.eyes.get(this.target); for (const m of l) { const q = m.blue && m.target === this.target ? m.eyes.get(m.target) : undefined; if (e && q && q.at > e.at) { e.x = q.x; e.z = q.z; e.vx = q.vx; e.vz = q.vz; e.at = q.at; } } if (this.helps && !l.some((m) => m.blue && !m.helps && m.target === this.target)) { if (e?.now) this.helps = false; else this.turnAway(w, 'lost', this.target, true); } return; }
    if (this.mode === 'seize') return; for (const m of l) { const q = m.mode === 'chase' && !m.helps && w.t - m.held > w.level.hail / 2 ? m.eyes.get(m.target) : undefined, c = q && w.craft.find((k) => k.id === m.target); if (!q || !c || c.up || w.level.team < 2 && (q.fast ?? 0) < QUICK || w.t < (this.eyes.get(c.id)?.peace ?? 0)) continue; this.set('chase', c.id, w.t); this.helps = true; this.grip = this.waited = 0; this.eyes.set(c.id, { ...q, now: false }); return; }
  }
  /** Where to stand in somebody's way: before the nearest water ahead of her that is too shallow to follow, or on her course. They know the chart and how deep such a boat goes. */
  private cut(w: Watch, c: Craft, e: Eye): Point {
    const map = w.env.map, v = Math.hypot(e.vx, e.vz), top = w.level.top * 0.85; if (w.t - this.bar.t > 3) {
      this.bar = { p: null, t: w.t }; let best = 1e9; for (let a = 0; a < TAU; a += TAU / 16) { const s = Math.sin(a), k = -Math.cos(a), along = v > 0.5 ? (s * e.vx + k * e.vz) / v : 0; let edge = 0; for (let r = 20; r <= 520; r += 20) { const h = map.heightAt(e.x + s * r, e.z + k * r); if (h > -c.draft - 0.1) break; if (h < -CUTTER.needs - 0.5) { edge = r; continue; } if (h < -CUTTER.needs) continue; const p = { x: e.x + s * edge, z: e.z + k * edge }, cost = r * (1.7 - along); if (cost < best && Math.hypot(p.x - this.x, p.z - this.z) / top < r / Math.max(v, 1.5) + 5) { best = cost; this.bar.p = p; } break; } }
    }
    if (this.bar.p) return this.bar.p; let p: Point = e, T = 0; for (let i = 0; i < 4; i++) { T = Math.min(60, Math.hypot(e.x + e.vx * T - this.x, e.z + e.vz * T - this.z) / top); } for (; T > 0; T -= 5) { p = { x: e.x + e.vx * T, z: e.z + e.vz * T }; if (map.heightAt(p.x, p.z) < -CUTTER.needs) return p; } return e;
  }

  private decide(w: Watch) {
    this.radio(w); this.post = false; const L = w.level, c = w.craft.find((q) => q.id === this.target), e = c && this.eyes.get(c.id); this.since = w.t - this.held;
    if (this.mode === 'chase') {
      if (!c || !e) { this.set('round', '', w.t); return; }
      if (c.up) { // Nobody catches an aircraft with a boat: they shout, and follow for a while.
        this.goal = { x: e.x + e.vx * 6, z: e.z + e.vz * 6 }; if (w.level.team && [...this.tips.values()].some((k) => k >= 1) || this.since > 35 || !e.now && this.since > 12) this.turnAway(w, 'lost', c.id); return; }
      const lag = w.t - e.at; if (!e.now && lag > 4 && (Math.hypot(e.x - this.x, e.z - this.z) < 45 || lag > 40)) { this.set('search', c.id, w.t); this.spots.length = 0; const h = vecBearing(e.vx, e.vz); for (const [a, r] of [[0, 130], [1.1, 200], [-1.1, 200], ...(L.search > 60 ? [[0.5, 330], [-0.5, 330], [2, 260], [-2, 260]] : [])]) this.spots.push({ x: e.x + Math.sin(h + a) * r, z: e.z - Math.cos(h + a) * r }); if (this.helps) this.spots.reverse(); return; }
      if (this.since > L.tire && this.grip < 0.6 && c.sog > 1 && !this.helps) { this.turnAway(w, 'tired', c.id); return; } if (this.helps && (Math.hypot(e.x - this.x, e.z - this.z) > 150 || this.mates(w).some((m) => m.target === c.id && m.grip > 0.1))) { this.post = true; this.goal = this.cut(w, c, e); return; } // Not in the way of the one alongside.
      const k = Math.min(lag, 8); this.goal = { x: e.x + e.vx * k, z: e.z + e.vz * k };
    } else if (this.mode === 'search') {
      if (e?.now) { this.set('chase', this.target, w.t); return; } if (this.since > L.search || !this.spots.length) { this.turnAway(w, 'lost', this.target, this.helps); return; }
      this.goal = this.spots[0]; if (Math.hypot(this.goal.x - this.x, this.goal.z - this.z) < 30 || w.env.map.heightAt(this.goal.x, this.goal.z) > -CUTTER.needs) this.spots.shift();
    } else {
      // The most suspicious first; then what drifts about; then a closer look at somebody odd.
      let top: Craft | null = null, k = 0; for (const q of w.craft) { const m = this.eyes.get(q.id); if (m && m.k > k) { k = m.k; top = q; } }
      if (top && k >= 1) { this.set('chase', top.id, w.t); this.grip = this.waited = 0; w.say(top.up ? 'low' : 'halt', this, top.id); return; }
      if (this.mode === 'seize') { const f = w.flotsam.find((q) => `${q.id}` === this.target); if (!f || this.since > 200) { if (f) this.tips.set(f.id, -9); this.set('round', '', w.t); return; } this.goal = f; return; }
      let f: Flotsam | null = null; for (const q of w.flotsam) if ((this.tips.get(q.id) ?? 0) >= 1 && !w.others.some((o) => o !== this && o instanceof Patrol && o.mode === 'seize' && o.target === `${q.id}`) && (!f || Math.hypot(q.x - this.x, q.z - this.z) < Math.hypot(f.x - this.x, f.z - this.z))) f = q;
      if (f) { this.set('seize', `${f.id}`, w.t); this.grip = 0; w.say('found', this, ''); this.goal = f; return; }
      if (top && k > 0.5 && !top.up) { if (this.mode !== 'look') this.set('look', top.id, w.t); const m = this.eyes.get(top.id)!; this.goal = { x: m.x, z: m.z }; return; }
      if (this.mode === 'look') { const m = this.eyes.get(this.target); if (!m || m.k < 0.25 || this.since > 90) { if (m) { m.k = 0; m.peace = w.t + 60; } this.set('round', '', w.t); } else this.goal = { x: m.x, z: m.z }; return; }
      const p = this.beat[this.leg]; this.goal = p; if (Math.hypot(p.x - this.x, p.z - this.z) < 60) this.leg = (this.leg + 1) % this.beat.length;
    }
  }
  private set(m: Mode, who: string, t: number) { if (m !== 'search' && m !== 'chase' || who !== this.target) this.helps = false; this.mode = m; this.target = who; this.held = t; this.since = 0; this.planned = -99; this.goal = null; }

  update(w: Watch, dt: number) {
    if ((this.seeing -= dt) <= 0) { this.seeing = 0.5; this.look(w, 0.5); this.decide(w); }
    const map = w.env.map, need = CUTTER.needs, c = this.mode === 'chase' || this.mode === 'look' ? w.craft.find((q) => q.id === this.target && !q.up) : undefined, e = c && this.eyes.get(c.id), f = this.mode === 'seize' ? w.flotsam.find((q) => `${q.id}` === this.target) : undefined;
    let top = this.mode === 'round' ? CUTTER.round : this.mode === 'look' || this.mode === 'seize' ? CUTTER.look : w.level.top - 0.22 * w.env.now.wind; if (this.mode === 'search' || this.mode === 'chase' && !this.helps && w.t - this.held < w.level.hail) top *= 0.6;
    if ((this.clock -= dt) <= 0) {
      this.clock = 0.2; const g = this.goal ?? this; let x = g.x, z = g.z, d = Math.hypot(x - this.x, z - this.z), vx = 0, vz = 0; const beside = c && e?.now && d < 130 && !this.post;
      if (beside) { // Up on her quarter and along with her, at a boat's width.
        const s = Math.sign((this.z - c.z) * Math.sin(c.heading) + (this.x - c.x) * Math.cos(c.heading)) || 1, off = (c.spec.hull.beam + CUTTER.beam) / 2 + (this.mode === 'look' ? 45 : 2.6), hx = Math.cos(c.heading) * s, hz = Math.sin(c.heading) * s; x = c.x + hx * off; z = c.z + hz * off; vx = c.vx; vz = c.vz; d = Math.hypot(x - this.x, z - this.z);
      }
      // Straight there while the water is deep, by the channel otherwise.
      let ax = x, az = z; if (d > 14 && !open(map, this.x, this.z, x, z, need)) {
        if (w.t - this.planned > (this.blue ? 2.5 : 12) || !this.way.length) { this.planned = w.t; this.way = lane(map, this, { x, z }, need, this.blue ? 5000 : undefined); }
        while (this.way.length > 1 && Math.hypot(this.way[0].x - this.x, this.way[0].z - this.z) < 10 + this.sog * 1.6) this.way.shift(); const p = this.way[0]; if (p) { ax = p.x; az = p.z; if (this.way.length > 1) vx = vz = 0; }
      } else this.way.length = 0;
      const rx = ax - this.x, rz = az - this.z, far = Math.hypot(rx, rz), last = this.way.length < 2, pace = last ? clamp(far * 0.28, 0, top) : top, wx = vx + (rx / (far || 1)) * pace, wz = vz + (rz / (far || 1)) * pace; this.want = Math.min(top, Math.hypot(wx, wz));
      if (f && d < 9) this.want = 0; this.turnTo = this.want > 0.7 ? vecBearing(wx, wz) : c && beside ? c.heading : this.heading;
      this.turnTo = this.clear(w, this.turnTo, c?.id ?? '');
      const turn = Math.abs(wrap(this.turnTo - this.heading)); if (turn > 0.5) this.want = Math.min(this.want, Math.max(3, top * (1 - turn / 2.4)));
      // Never faster than she can stop in the water she has.
      const free = ahead(map, this.x, this.z, this.heading, 90, need, 5), room = Math.sqrt(2 * 2.2 * Math.max(0, free - 9)); this.want = Math.min(this.want, turn > 0.6 && free < 30 ? Math.min(room, 1.6) : room);
    }
    const v = this.sog, rate = Math.min(0.75, 3.4 / Math.max(2, v)) * smooth(-0.6, 2.5, v), e2 = wrap(this.turnTo - this.heading); this.heading = wrap(this.heading + clamp(e2 * 1.8, -rate, rate) * dt);
    this.sog = Math.max(0, v + clamp(this.want - v, -2.4 * dt, 1.9 * dt)); let hx = Math.sin(this.heading), hz = -Math.cos(this.heading);
    if (map.heightAt(this.x + hx * (this.sog * dt + 6), this.z + hz * (this.sog * dt + 6)) > -need * 0.85) { this.sog = 0; this.heading = wrap(this.heading + 0.5 * dt * (Math.sign(e2) || 1)); hx = Math.sin(this.heading); hz = -Math.cos(this.heading); if (map.heightAt(this.x - hx * 8, this.z - hz * 8) < -need) { this.x -= hx * 0.8 * dt; this.z -= hz * 0.8 * dt; } }
    this.vx = hx * this.sog; this.vz = hz * this.sog; this.x += this.vx * dt; this.z += this.vz * dt;
    this.alongside(w, dt, this.mode === 'chase' ? c : undefined, f);
  }
  private alongside(w: Watch, dt: number, c: Craft | undefined, f: Flotsam | undefined) {
    if (f) { if (!f.falling && Math.hypot(f.x - this.x, f.z - this.z) < 13 && this.sog < 2) { this.grip += dt / 7; if (this.grip >= 1) { w.seize(this, f.id); w.say('seized', this, ''); this.set('round', '', w.t); this.grip = 0; } } return; }
    if (!c) { this.grip = 0; return; }
    const near = Math.hypot(c.x - this.x, c.z - this.z) < (c.spec.hull.beam + CUTTER.beam) / 2 + 6, same = Math.hypot(c.vx - this.vx, c.vz - this.vz) < 2.2;
    const spin = Math.abs(wrap(c.heading - this.kept)) / dt; this.kept = c.heading; this.dodge = Math.max(0, this.dodge - dt); if (spin > 0.35 && c.sog > 1) this.dodge = 1.2;
    this.grip = clamp(this.grip + (near && (same || this.dodge) ? (dt / BOARD) * (this.dodge ? w.level.swift * (c.dark ? lerp(0.4, 1, w.light.day) : 1) : c.sog < 1.2 ? 1 : w.level.bold) : near ? 0 : -dt / 8), 0, 1);
    if (this.grip >= 1) { if (w.held(c.id)) { w.caught(this, c.id); this.turnAway(w, 'caught', c.id); } else this.turnAway(w, 'clean', c.id); return; }
    // She is where they cannot go: they lie off and wait, but not all day.
    if (!near && this.sog < 2.5 && !open(w.env.map, this.x, this.z, c.x, c.z, CUTTER.needs)) { this.waited += dt; if (this.waited > w.level.wait) this.turnAway(w, 'shoal', c.id); }
  }
  /** Round buoys and other people. */
  private clear(w: Watch, h: number, after: string) {
    const reach = 14 + this.sog * 4.5, sx = Math.sin(h), sz = -Math.cos(h), b = buoyAhead(w.buoys, this.x, this.z, sx, sz, reach, CUTTER.beam / 2 + 3); if (b) h -= b * 0.32;
    for (const o of [...w.others, ...w.craft]) { if (o === this || (o as Craft).id === after || (o as Craft).up) continue; const dx = o.x + o.vx * 2 - this.x, dz = o.z + o.vz * 2 - this.z, a = dx * sx + dz * sz, q = dz * sx - dx * sz, room = 6 + o.spec.hull.loa * 0.6; if (a > 0 && a < reach + o.spec.hull.loa && Math.abs(q) < room) { h += q > 0 ? -0.45 : 0.45; if (a < 16 + o.spec.hull.loa / 2) this.want = Math.min(this.want, 2); break; } }
    // Ice: round it on the side that is open, slowly where there is no such side.
    if (ICE) { const far = Math.min(90, reach + 12), free = (o: number) => Math.min(ICE!.ahead(this.x, this.z, h + o, far, CUTTER.beam / 2 + 2), ahead(w.env.map, this.x, this.z, h + o, far, CUTTER.needs, 6)), f = ICE.ahead(this.x, this.z, h, far, CUTTER.beam / 2 + 2); if (f < far) { let best = f, to = 0; for (const o of [0.25, -0.25, 0.5, -0.5, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7, 2.4, -2.4]) { const q = free(o); if (q > best + 8) { best = q; to = o; } if (best >= far) break; } h += to; this.want = Math.min(this.want, Math.max(1.2, best * 0.16)); } }
    if (ahead(w.env.map, this.x, this.z, h, 26, CUTTER.needs, 6) < 20) for (const o of [0.4, -0.4, 0.8, -0.8, 1.3, -1.3, 2, -2, 2.7]) if (ahead(w.env.map, this.x, this.z, h + o, 30, CUTTER.needs, 6) >= 30) return h + o; return h;
  }
  block(b: BoatSim) { return shove(b, this.x, this.z, Math.sin(this.heading), -Math.cos(this.heading), CUTTER.loa / 2, CUTTER.beam / 2); }
  /** On devices that only watch: along the last report, eased. */
  follow(p: number[], age: number, dt: number) {
    const a = clamp(age, 0, 1.5), tx = p[0] + Math.sin(p[2]) * p[3] * a, tz = p[1] - Math.cos(p[2]) * p[3] * a, k = Math.hypot(tx - this.x, tz - this.z) > 40 ? 1 : 1 - Math.exp(-dt * 5); this.sog = p[3]; this.heading = wrap(this.heading + wrap(p[2] - this.heading) * k); this.vx = Math.sin(this.heading) * p[3]; this.vz = -Math.cos(this.heading) * p[3]; this.x += this.vx * dt * (1 - k) + (tx - this.x) * k; this.z += this.vz * dt * (1 - k) + (tz - this.z) * k; this.mode = MODES[p[4]] ?? 'round'; this.grip = p[5];
  }
  report() { const r = (v: number, k: number) => Math.round(v * k) / k; return [r(this.x, 10), r(this.z, 10), r(((this.heading % TAU) + TAU) % TAU, 1000), r(this.sog, 100), MODES.indexOf(this.mode), r(this.grip, 100)]; }
}
