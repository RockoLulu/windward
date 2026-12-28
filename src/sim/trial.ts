import { course as at } from './realm.ts';
import { REALMS, each, type RealmId } from './realms.ts';
import type { RegionId } from './world.ts';

/** The three kilometres against the clock: where they lie, and the rules after the record flight of 1934. No picture, no sound, no words. */
export interface Strip3 { x: number; z: number; /** Way of the first direction, radians from north. */ h: number }
/** Middle of the course in each region. Searched for so that it lies over deep water, clear of buoys, harbours and ships' routes, with a run-in at both ends and room to turn. */
export const STRIPS: Record<RegionId, Strip3> = { sweden: at(-220, -220, 30), norway: at(-720, -480, 70), denmark: at(-520, -320, 150), caribbean: at(-520, -320, 150), mediterranean: at(80, -320, 60), schlei: at(7800, 10800, 75), ...each('course') };
/** Between these mountains nothing as fast as the racer turns round low over the water, wherever one puts the line; slower aircraft do. */
export const TIGHT: readonly RegionId[] = ['norway', ...(Object.keys(REALMS) as RealmId[]).filter((id) => each('tight')[id])];
/** Metres: between the gates, from the middle of a gate to its pylons, and how high one may fly, which is as high as the pylons are. */
export const LENGTH = 3000, HALF = 75, TOP = 75;
/** Seconds before the gate for which she must already be that low, and the ten in which, as over the whole course, she may not sink by more than so many metres: whoever comes out of a dive would bring its speed along. */
export const LOW = 30, LEVEL = 10, SINK = 30;
/** Seconds within which the way back has to follow. */
export const PAIR = 600;
/** Mean speed of 23 October 1934, metres a second. */
export const RECORD = 709.2 / 3.6;

export type Fault = /** higher than the pylons */ 'high' | /** too high shortly before */ 'late' | /** sank too much */ 'dive' | /** left by another way than the gate */ 'wide' | /** turned round */ 'back' | /** touched the water */ 'wet';
export type News = { k: 'in'; dir: 1 | -1 } | { k: 'out'; dir: 1 | -1; v: number } | { k: 'void'; why: Fault } | { k: 'mean'; v: number; a: number; b: number };
/** Pylons, one pair at each end. */
export const pylons = (s: Strip3) => [-1, 1].flatMap((e) => [-1, 1].map((q) => ({ x: s.x + (Math.sin(s.h) * e * LENGTH) / 2 + Math.cos(s.h) * q * HALF, z: s.z - (Math.cos(s.h) * e * LENGTH) / 2 + Math.sin(s.h) * q * HALF })));
/** Middle of the gate at one end. */
export const gate = (s: Strip3, e: 1 | -1) => ({ x: s.x + (Math.sin(s.h) * e * LENGTH) / 2, z: s.z - (Math.cos(s.h) * e * LENGTH) / 2 });

/** The timekeepers. Told of every step she flies; a crossing between two steps is timed where it was. */
export class Timekeeper {
  readonly strip: Strip3; private readonly fx: number; private readonly fz: number;
  /** Own clock, in seconds flown: the clock of a room may jump. */
  private t = 0; private a = NaN; private c = 0; private y = 0; private low = 0; private readonly tops: number[] = []; private slot = -1;
  /** The pass she is on. */
  run: { dir: 1 | -1; t: number; top: number } | null = null;
  /** The last pass that counted, waiting for its counterpart. */
  last: { dir: 1 | -1; v: number; t: number } | null = null;
  /** Was the pass that has just ended the second of a pair? */
  paired = false;
  constructor(s: Strip3) { this.strip = s; this.fx = Math.sin(s.h); this.fz = -Math.cos(s.h); }
  /** Seconds she has been low enough for. */
  get calm() { return this.t - this.low; }
  /** Metres to the gate ahead of her, or null when she is not coming to one. */
  get ahead(): { dir: 1 | -1; d: number } | null { const h = LENGTH / 2; return this.run ? null : this.a < -h && this.v > 0 ? { dir: 1, d: -h - this.a } : this.a > h && this.v < 0 ? { dir: -1, d: this.a - h } : null; }
  /** Seconds and metres of the pass so far. */
  get so(): { t: number; d: number } | null { const r = this.run; return r ? { t: this.t - r.t, d: r.dir * this.a + LENGTH / 2 } : null; }
  private v = 0;
  forget() { this.run = this.last = null; this.a = NaN; this.low = this.t; this.tops.length = 0; this.slot = -1; }
  /** `y`: height above the sea; `air`: is she flying? */
  update(dt: number, x: number, z: number, y: number, air: boolean): News[] {
    const S = this.strip, h = LENGTH / 2, dx = x - S.x, dz = z - S.z, a = dx * this.fx + dz * this.fz, c = dx * -this.fz + dz * this.fx, a0 = this.a, c0 = this.c, y0 = this.y, t0 = this.t, news: News[] = []; this.t += dt; this.a = a; this.c = c; this.y = y;
    // Put somewhere else, by whatever: nothing was flown.
    if (!(Math.abs(a - a0) < 400 * dt + 5)) { this.forget(); this.a = a; this.c = c; return news; }
    this.v = (a - a0) / dt; if (y > TOP) this.low = this.t;
    const slot = Math.floor(this.t); if (slot !== this.slot) { this.slot = slot; this.tops.push(y); if (this.tops.length > LEVEL + 1) this.tops.shift(); } const n = this.tops.length - 1; this.tops[n] = Math.max(this.tops[n], y);
    const fail = (why: Fault) => { this.run = null; news.push({ k: 'void', why }); }, r = this.run; if (!air) { this.last = null; if (r) fail('wet'); return news; }
    if (r) {
      r.top = Math.max(r.top, y); const end = r.dir * h, f = (end - a0) / (a - a0);
      if (y > TOP) fail('high'); else if (r.top - y > SINK) fail('dive');
      else if (r.dir * a < -h) fail('back');
      else if (r.dir * a >= h) { if (Math.abs(c0 + (c - c0) * f) > HALF) fail('wide'); else {
        const v = LENGTH / (t0 + dt * f - r.t), l = this.last; this.run = null; news.push({ k: 'out', dir: r.dir, v }); this.last = { dir: r.dir, v, t: this.t };
        this.paired = !!l && l.dir !== r.dir && this.t - l.t < PAIR; if (l && this.paired) news.push({ k: 'mean', v: (l.v + v) / 2, a: l.v, b: v });
      } }
      return news;
    }
    for (const dir of [1, -1] as const) {
      const from = -dir * h; if (dir * a0 >= -h || dir * a < -h) continue; const f = (from - a0) / (a - a0), up = y0 + (y - y0) * f; if (Math.abs(c0 + (c - c0) * f) > HALF || up > 4 * TOP) continue;
      // Far above it she only flies past; a little too high she wanted to and has to know.
      if (up > TOP) { news.push({ k: 'void', why: 'high' }); continue; } if (this.calm < LOW) { news.push({ k: 'void', why: 'late' }); continue; } const top = Math.max(...this.tops); if (top - up > SINK) { news.push({ k: 'void', why: 'dive' }); continue; }
      this.run = { dir, t: t0 + dt * f, top }; news.push({ k: 'in', dir });
    }
    return news;
  }
}
