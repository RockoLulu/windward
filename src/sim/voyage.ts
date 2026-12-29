import type { BoatSim } from './boat.ts';
import { iceAt } from './ice.ts';
import { TAU, clamp, mulberry } from './math.ts';
import { reserved } from './ports.ts';
import { HARBOURS, LIGHTHOUSES, ROUTES, berth, type DepthMap } from './world.ts';

/** Where people sail to on a day out, and how to get there with water under the keel. */
export interface Stop { x: number; z: number; kind: 'harbour' | 'sight' | 'open' | 'way' }
/** Next point of a trip. In a buoyed channel there is no room to tack at leisure. */
export interface Leg { x: number; z: number; narrow: boolean }

/** First names and boats' owners from the coasts around the game's waters. Nobody in particular. */
const NAMES = ['Freja', 'Anders', 'Signe', 'Mikkel', 'Astrid', 'Jonas', 'Liv', 'Oskar', 'Elin', 'Henrik', 'Maren', 'Lars', 'Ingrid', 'Emil', 'Karla', 'Torben', 'Hanne', 'Nils', 'Greta', 'Paul', 'Marta', 'Luca', 'Elena', 'Nikos', 'Claire', 'Hugo', 'Rosa', 'Tom', 'Alice', 'Sam', 'Nora', 'Finn', 'Britta', 'Jan', 'Sofie', 'Marco'];
/** `n` different names. */
export function crewNames(n: number, seed: number, not = ''): string[] { const r = mulberry(seed + 77), l = NAMES.filter((q) => q !== not); return Array.from({ length: n }, () => l.splice(Math.floor(r() * l.length), 1)[0]); }

/** Points worth sailing to or past, joined wherever a straight line between two of them stays deep. */
export class Roads {
  readonly stops: Stop[] = []; private readonly to: { i: number; d: number; narrow: boolean }[][]; private readonly map: DepthMap; private readonly need: number;
  constructor(map: DepthMap, draught: number, rnd: () => number) {
    this.map = map; this.need = draught + 2.2; const S = this.stops, ways: [number, number][] = [];
    for (const h of HARBOURS) { const p = berth(h, 0, draught); for (let u = 60; u < 300; u += 40) { const x = p.x + Math.sin(h.dir) * u, z = p.z - Math.cos(h.dir) * u; if (!this.deep(x, z) || reserved(x, z)) continue; S.push({ x, z, kind: 'harbour' }); break; } }
    for (const l of LIGHTHOUSES) { // Rounded at a respectful distance, on the side with the most water.
      let best = -this.need - 1, at: Stop | null = null; for (let a = 0; a < TAU; a += TAU / 12) for (const r of [190, 280]) { const x = l.x + Math.sin(a) * r, z = l.z + Math.cos(a) * r, h = Math.max(map.heightAt(x, z), map.heightAt(x + 40, z), map.heightAt(x - 40, z), map.heightAt(x, z + 40), map.heightAt(x, z - 40)); if (h < best) { best = h; at = { x, z, kind: 'sight' }; } }
      if (at) S.push(at);
    }
    for (const l of ROUTES) l.forEach(([x, z], i) => { if (this.deep(x, z)) { S.push({ x, z, kind: 'way' }); if (i && S[S.length - 2]?.x === l[i - 1][0]) ways.push([S.length - 2, S.length - 1]); } });
    for (let i = 0; i < 90 && S.length < 70; i++) { const x = (rnd() * 2 - 1) * 4300, z = (rnd() * 2 - 1) * 4300; if (Math.hypot(x, z) < 4400 && !S.some((q) => Math.hypot(q.x - x, q.z - z) < 650) && [[0, 0], [90, 0], [-90, 0], [0, 90], [0, -90]].every(([a, b]) => this.deep(x + a, z + b))) S.push({ x, z, kind: 'open' }); }
    this.to = S.map(() => []);
    const join = (i: number, j: number, narrow: boolean) => { const d = Math.hypot(S[i].x - S[j].x, S[i].z - S[j].z) * (narrow ? 1.15 : 1); this.to[i].push({ i: j, d, narrow }); this.to[j].push({ i, d, narrow }); };
    for (const [i, j] of ways) join(i, j, true);
    for (let i = 0; i < S.length; i++) for (let j = 0; j < i; j++) if (Math.hypot(S[i].x - S[j].x, S[i].z - S[j].z) < 3800 && this.clear(S[i], S[j], 45)) join(i, j, false);
  }
  private deep(x: number, z: number) { return this.map.heightAt(x, z) < -this.need && !iceAt(x, z); }
  /** Deep all the way, with so much room to either side? */
  clear(a: { x: number; z: number }, b: { x: number; z: number }, room: number) {
    const L = Math.hypot(b.x - a.x, b.z - a.z), hx = (b.x - a.x) / (L || 1), hz = (b.z - a.z) / (L || 1);
    for (let d = 0; d <= L; d += 28) for (const o of [0, room, -room]) if (!this.deep(a.x + hx * d - hz * o, a.z + hz * d + hx * o)) return false; return true;
  }
  /** Shortest way from a place to one of the stops, or null when there is none. */
  way(x: number, z: number, goal: number): Leg[] | null {
    const S = this.stops, n = S.length, at = { x, z }, far = new Float64Array(n).fill(Infinity), back = new Int16Array(n).fill(-1), done = new Uint8Array(n), narrow = new Uint8Array(n);
    // Starting off a net of points: join it at those in plain reach.
    const near = S.map((q, i) => ({ i, d: Math.hypot(q.x - x, q.z - z) })).sort((a, b) => a.d - b.d); let found = 0;
    for (const { i, d } of near) { if (found > 5 || d > 3800) break; if (this.clear(at, S[i], d < 250 ? 12 : 35)) { far[i] = d; found++; } }
    if (!found && near[0]) far[near[0].i] = near[0].d;
    for (;;) {
      let u = -1; for (let i = 0; i < n; i++) if (!done[i] && far[i] < Infinity && (u < 0 || far[i] < far[u])) u = i; if (u < 0) return null; if (u === goal) break; done[u] = 1;
      for (const e of this.to[u]) if (far[u] + e.d < far[e.i]) { far[e.i] = far[u] + e.d; back[e.i] = u; narrow[e.i] = e.narrow ? 1 : 0; }
    }
    const out: Leg[] = []; for (let u = goal; u >= 0; u = back[u]) out.unshift({ x: S[u].x, z: S[u].z, narrow: back[u] >= 0 && !!narrow[u] }); return out;
  }
  /** Somewhere to start within these distances of a place, clear of others. */
  spot(x: number, z: number, from: number, to: number, rnd: () => number, taken: { x: number; z: number }[]): { x: number; z: number } | null {
    for (let i = 0; i < 80; i++) { const a = rnd() * TAU, r = from + rnd() * (to - from), q = { x: x + Math.sin(a) * r, z: z + Math.cos(a) * r }; if (Math.hypot(q.x, q.z) < 4500 && this.clear(q, { x: q.x + 1, z: q.z }, 60) && this.clear({ x: q.x, z: q.z - 60 }, { x: q.x, z: q.z + 60 }, 60) && taken.every((o) => Math.hypot(o.x - q.x, o.z - q.z) > 220)) return q; } return null;
  }
}

/** What somebody has in mind for the afternoon: a harbour, a lighthouse, a turn in open water; a rest now and then. */
export class Outing {
  private readonly roads: Roads; private readonly rnd: () => number; private readonly home: { x: number; z: number }; private legs: Leg[] = []; private goal = -1; private kind: Stop['kind'] = 'open';
  /** Seconds left of lying hove to, or of ambling along with the sheets eased. */
  rest = 0; amble = 0; private mood: number; private since = 0;
  /** Trips finished. */
  calls = 0;
  /** Small boats stay within a mile or so of where they were launched. */
  private readonly range: number;
  constructor(roads: Roads, b: BoatSim, rnd: () => number) { this.roads = roads; this.rnd = rnd; this.home = { x: b.x, z: b.z }; this.range = b.spec.hull.loa < 6 ? 1700 : 1e9; this.mood = 60 + rnd() * 400; }
  get leg(): Leg | null { return this.legs[0] ?? null; }
  /** Pick a new goal. People turn up where people are: a place near `by` is a little more likely. */
  choose(b: BoatSim, by: { x: number; z: number } | null) {
    const S = this.roads.stops, r = this.rnd, kind = r() < 0.45 ? 'harbour' : r() < 0.55 ? 'sight' : 'open'; this.since = 0;
    const fit = (k: string | null) => S.map((q, i) => ({ q, i })).filter(({ q, i }) => i !== this.goal && (k ? q.kind === k : q.kind !== 'way') && Math.hypot(q.x - b.x, q.z - b.z) > 350 && Math.hypot(q.x - this.home.x, q.z - this.home.z) < this.range);
    let l = fit(kind); if (!l.length) l = fit(null);
    for (let k = 0; k < 6 && l.length; k++) {
      let c = l[Math.floor(r() * l.length)]; if (by && r() < 0.6) for (let j = 0; j < 2; j++) { const o = l[Math.floor(r() * l.length)]; if (Math.hypot(o.q.x - by.x, o.q.z - by.z) < Math.hypot(c.q.x - by.x, c.q.z - by.z)) c = o; }
      const w = this.roads.way(b.x, b.z, c.i); if (w) { this.legs = w; this.goal = c.i; this.kind = c.q.kind; return; }
    }
    this.legs = []; this.rest = 30;
  }
  update(b: BoatSim, dt: number, by: { x: number; z: number } | null) {
    if (this.rest > 0) { this.rest -= dt; return; } this.amble = Math.max(0, this.amble - dt); this.since += dt;
    const p = this.legs[0]; if (!p) { this.choose(b, by); return; }
    if (Math.hypot(p.x - b.x, p.z - b.z) < (p.narrow ? 45 : 85) + b.spec.hull.loa) {
      this.legs.shift(); this.since = 0;
      if (!this.legs.length) { this.calls++; if (this.rnd() < (this.kind === 'harbour' ? 0.7 : 0.4) && !b.spec.square) this.rest = 35 + this.rnd() * 110; else this.choose(b, by); }
    } else if (this.since > 900) this.choose(b, by); // Not getting there: think again.
    // Lunch, a look round, a change of plan.
    if ((this.mood -= dt) < 0) { this.mood = 240 + this.rnd() * 500; const q = this.rnd(); if (p.narrow || b.spec.square) return; if (q < 0.45) this.amble = 50 + this.rnd() * 100; else if (q < 0.65) this.rest = 40 + this.rnd() * 60; else if (q < 0.85) this.choose(b, by); }
  }
}
/** Eased a little, so that she jogs along. */
export const jog = (auto: number | undefined) => clamp((auto ?? 0.4) + 0.28, 0, 1);
