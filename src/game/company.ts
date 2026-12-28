import type { CrewInput, DeckState, Place, Ship } from '../net/crewlink.ts';
import type { BoatSim, Hand } from '../sim/boat.ts';
import { Follower } from '../sim/follow.ts';
import { DEG, clamp, wrap } from '../sim/math.ts';
import { steerTo } from '../sim/pilot.ts';
import type { Env } from '../sim/weather.ts';
import { headroom } from './deck.ts';
import { TOUCH, Watch, apply, encode, levers, ownWeight, wings, type Ctl, type Station } from './stations.ts';
import { FLIES } from '../sim/boats.ts';
import { Walker } from './walk.ts';
import { low, t } from '../ui/lang.ts';

/** Seconds without a word before somebody's controls fall to the others. */
const SILENCE = 2.5;

/** Somebody on deck, as drawn and as weighed. */
export class Mate {
  readonly id: string; x = 0; z = 0; yaw = 0; /** Speed over the deck, m/s. */ v = 0; /** 0 standing, 1 walking, 2 at the station. */ gait = 0; /** Hand on the wheel. */ u = 0;
  at: Station | null = null; me = false;
  /** On light boats: how far out they hang, -1..1 to starboard. */
  hike = 0;
  readonly hand: Hand = { x: 0, y: 0, z: 0 };
  /** Last word from their device, and the requests from it already dealt with. */
  heard = 0; n = -1; w = 0; y: number | null = 0; h: number | null = 0; o: number | null = 0; c: number[] | null = null; /** Lever moves of theirs already dealt with. */ touch = -1; auto = true; out = 0;
  private tx = 0; private tz = 0; private tyaw = 0; private fresh = true;
  constructor(id: string) { this.id = id; }
  aim(p: Place | [number, number, number, number, number]) { this.tx = p[0]; this.tz = p[1]; this.tyaw = p[2]; this.gait = Math.round(clamp(p[3], 0, 2)); this.u = clamp(p[4], -1, 1); }
  /** Moves towards the place last heard of, no faster than anybody walks. */
  ease(dt: number) {
    if (this.fresh) { this.fresh = false; this.x = this.tx; this.z = this.tz; this.yaw = this.tyaw; return; }
    const dx = this.tx - this.x, dz = this.tz - this.z, d = Math.hypot(dx, dz), l = Math.min(d * (1 - Math.exp(-dt * 7)), 3 * dt), v = l / dt;
    if (d > 1e-4) { this.x += (dx / d) * l; this.z += (dz / d) * l; } this.v += (v - this.v) * Math.min(1, dt * 10); this.yaw = wrap(this.yaw + wrap(this.tyaw - this.yaw) * (1 - Math.exp(-dt * 9)));
  }
}

/** What the company shares with the session: the wheel and the autopilot. */
export interface Helm { steer: number; hold: number | null; /** On an aircraft: height and rudder. */ stick: number; pedals: number }

/** Everybody on board of the boat this device is on. Exists only while somebody shares her or walks about. */
export class Company {
  readonly b: BoatSim; readonly watch: Watch; readonly mates: Mate[] = []; readonly me: Mate; owner: boolean;
  /** Way the player wants to walk, body axes, up to length 1. */
  push: [number, number] = [0, 0];
  /** This player's own weight on light boats, worked by the same slider as the crew's. */
  readonly body = { autoHike: true, hike: 0 };
  say: (text: string) => void = () => {}; onOrder: (o: number) => void = () => {};
  readonly walker: Walker; readonly follow = new Follower();
  private readonly helm: Helm; private wind = 1; private turned = 0; private t = 0; private near = 0; private shun = ''; private strolled = false; private lastHold: number | null; private quiet = 0; private had = false; private manual: boolean; private asked = ''; private deck: DeckState | null = null; private count = 0; private readonly flies: boolean; /** Levers as they were, so that a move made here can be told from one made by the other pilot. */ private seen = [0, 0, 0]; private touch = 0; private shifted = -9; /** How this player steers an aircraft: with help, or by hand. */ own: boolean;
  private readonly out: { w: [number, string]; y: [number, string, number]; h: [number, number | null]; m: [number, number] } = { w: [0, ''], y: [0, '', 0], h: [0, null], m: [0, 0] };

  constructor(b: BoatSim, helm: Helm, me: string, ship: Pick<Ship, 'owner' | 'crew'>, t: number) {
    this.b = b; this.flies = FLIES(b.spec.id); this.own = b.c.assist; this.helm = helm; this.watch = new Watch(b.spec); this.owner = ship.owner === me; this.t = t; this.lastHold = helm.hold; this.manual = !b.c.autoTrim; this.wind = b.twa < 0 ? -1 : 1;
    this.watch.deal(ship.crew); for (const id of ship.crew) this.board(id);
    this.me = this.mates.find((m) => m.id === me)!; this.me.me = true; this.out.w[1] = this.watch.post(me)?.at ?? '';
    this.walker = new Walker(b, this.me.x, this.me.z); this.walker.yaw = this.me.yaw; this.body.autoHike = b.c.autoHike; if (ownWeight(b.spec)) b.c.autoHike = true;
  }
  private board(id: string) { const m = new Mate(id), at = this.watch.post(id)?.at, s = at ? this.watch.station(at)! : null; if (s) { const p = this.spot(s); m.aim([p[0], p[1], p[2], 2, 0]); } else m.aim([this.b.spec.crew.x, 0, 0, 0, 0]); m.at = s; m.ease(1); m.heard = this.t; this.mates.push(m); }
  mate(id: string) { return this.mates.find((m) => m.id === id); }
  /** Where a station is just now: some change sides with the wind. */
  spot(s: Station): [x: number, z: number, face: number] { const k = s.lee ? -s.lee * this.wind : 1, z = s.z * k; return [s.x, z, s.stance === 'rail' ? k * 1.4 : s.stance === 'sit' && s.lee ? -k * 1.45 : s.stance === 'sheet' ? -k * 1.1 : (s.face ?? 0) * (s.lee ? k : 1)]; }
  /** z of a winch or whatever else the hands are on at a station. */
  side(s: Station) { return s.lee ? -s.lee * this.wind : 1; }

  // ------------------------------------------------------------ what the player asks for
  get station() { return this.me.at; }
  get alone() { return this.mates.length === 1; }
  may(ctl: Ctl) { return ctl === 'hike' && ownWeight(this.b.spec) ? true : this.watch.may(this.me.id, ctl); }
  /** Stations this player was asked to give up. */
  get requests() { return this.watch.asks.filter((a) => a.to === this.me.id); }
  /** Station this player is waiting for. */
  get waiting() { return this.watch.asks.find((a) => a.from === this.me.id) ?? null; }
  take(station: string) {
    this.out.w = [this.out.w[0] + 1, station]; this.asked = station; if (station) this.shun = '';
    if (this.owner) this.watch.want(this.me.id, station, this.t);
  }
  leave() { this.shun = this.me.at?.id ?? ''; this.strolled = false; this.walker.stop(); this.take(''); }
  /** Make fast, cast off, sails: done here by the owner, asked of the owner by whoever steers. */
  order(o: number) { this.out.m = [this.out.m[0] + 1, o]; }
  answer(from: string, yes: boolean) { this.out.y = [this.out.y[0] + 1, from, yes ? 1 : 0]; if (this.owner) this.watch.answer(this.me.id, from, yes); else this.watch.asks = this.watch.asks.filter((a) => a.from !== from || a.to !== this.me.id); }

  // ------------------------------------------------------------ network
  /** For the owner's device, some twenty times a second. */
  input(): CrewInput {
    const m = this.me, r = (v: number) => Math.round(v * 100) / 100, c = this.flies ? wings({ ...this.b.c, assist: this.own }, this.helm.steer, this.helm.stick, this.helm.pedals, this.touch) : encode(this.b.c, this.helm.steer); if (ownWeight(this.b.spec)) { c[5] = +this.body.autoHike; c[6] = r(this.body.hike); }
    return { n: ++this.count, s: m.at?.id ?? '', w: this.out.w, y: this.out.y, h: this.out.h, m: this.out.m, c, p: [r(m.x), r(m.z), r(m.yaw), m.gait, r(this.watch.may(m.id, 'steer') ? clamp(this.helm.steer, -1, 1) : 0)] };
  }
  /** For everybody else, with every report of the boat. */
  report(): DeckState {
    const r = (v: number) => Math.round(v * 100) / 100, own = ownWeight(this.b.spec);
    return { c: this.flies ? wings(this.b.c, this.b.c.steer, this.b.c.stick, this.b.c.pedals, 0) : encode(this.b.c, this.b.c.steer), h: this.helm.hold, a: this.watch.asks.map((a) => [a.from, a.to, a.station]),
      p: this.mates.map((m) => [m.id, m.at?.id ?? '', m.w, this.watch.post(m.id)?.on ? 1 : 0, r(m.x), own && m.at ? r(m.hike) : r(m.z), r(m.yaw), m.gait, r(m === this.me ? (this.watch.may(m.id, 'steer') ? this.helm.steer : 0) : m.u)]) };
  }
  /** Owner: one of the crew has sent something. It has been checked for form, not for sense. */
  heard(from: string, i: CrewInput) {
    const m = this.mate(from), p = this.watch.post(from); if (!this.owner || !m || !p || m === this.me || i.n <= m.n) return;
    m.n = i.n; m.heard = this.t; p.on = true;
    if (m.y === null) m.y = i.y[0]; if (m.h === null) m.h = i.h[0];
    if (i.y[0] > m.y) { m.y = i.y[0]; this.watch.answer(from, i.y[1], i.y[2] > 0); }
    if (i.w[0] > m.w) { m.w = i.w[0]; this.watch.want(from, i.w[1], this.t); }
    if (i.h[0] > m.h) { m.h = i.h[0]; if (this.watch.may(from, 'steer') && i.s === p.at) this.helm.hold = this.lastHold = i.h[1] === null ? null : wrap(i.h[1]); }
    if (i.m) { if (m.o === null) m.o = i.m[0]; else if (i.m[0] > m.o) { m.o = i.m[0]; if (this.watch.may(from, 'steer')) this.onOrder(i.m[1]); } }
    // What somebody did at the last station says nothing about the new one.
    m.c = i.s === p.at && p.at ? i.c : null; const H = this.b.spec.hull; m.auto = i.c[5] > 0; m.out = clamp(i.c[6], -1, 1);
    m.aim([clamp(i.p[0], -H.loa / 2, H.loa / 2), clamp(i.p[1], -H.beam, H.beam), wrap(i.p[2]), i.p[3], m.c && this.watch.job(from) === 'helm' ? i.p[4] : 0]);
  }
  /** Crew: how things stand on board, from the owner. */
  told(d: DeckState, s: number[], t: number, now: number, env: Env) {
    if (this.owner) return; this.follow.correct(this.b, s, t, now, env); this.deck = d;
    for (const r of d.p) {
      const p = this.watch.post(r[0]), m = this.mate(r[0]); if (!p || !m) continue;
      p.at = r[1] && this.watch.station(r[1]) ? r[1] : ''; p.on = r[3] > 0; m.w = Math.max(m.w, r[2]);
      if (m !== this.me) { m.aim([r[4], ownWeight(this.b.spec) && r[1] ? m.z : r[5], r[6], r[7], r[8]]); if (ownWeight(this.b.spec) && r[1]) { m.auto = false; m.out = clamp(r[5], -1, 1); } }
    }
    this.watch.asks = d.a.filter((a) => this.mate(a[0]) && this.mate(a[1]) && this.watch.station(a[2])).map((a) => ({ from: a[0], to: a[1], station: a[2], t: this.watch.asks.find((q) => q.from === a[0] && q.station === a[2])?.t ?? this.t }));
    if (this.t > this.quiet) this.helm.hold = this.lastHold = d.h;
    if (this.flies) { apply(this.b.c, d.c, (k) => k === 'steer' ? !this.may('steer') : !this.may(k) || this.t - this.shifted > 0.8, this.b.spec); this.note(); return; }
    apply(this.b.c, d.c, (k) => !this.may(k), this.b.spec); if (d.c[11] > 0) this.b.c.righting = true;
  }
  /** Somebody came, left or took over the boat. */
  crew(ship: Pick<Ship, 'owner' | 'crew'>) {
    for (const m of this.mates.slice()) if (!ship.crew.includes(m.id)) { this.watch.leave(m.id); this.mates.splice(this.mates.indexOf(m), 1); }
    for (const id of ship.crew) if (!this.mate(id)) { this.watch.join(id); this.board(id); }
    const was = this.owner; this.owner = ship.owner === this.me.id;
    if (this.owner && !was) { this.deck = null; this.me.w = this.out.w[0]; for (const m of this.mates) { m.heard = this.t; m.y = m.h = m.o = null; m.n = -1; } this.say(t('You are the skipper now')); }
    if (!this.owner && was) this.follow.forget();
  }

  // ------------------------------------------------------------ sixty times a second
  tick(dt: number, t: number) {
    this.t = t; const b = this.b, W = this.watch;
    { const a = Math.abs(b.twa), to = b.twa < 0 ? -1 : 1; this.turned = to !== this.wind && a > 8 * DEG && a < 172 * DEG ? this.turned + dt : 0; if (this.turned > 0.5) { this.wind = to; this.turned = 0; } }
    if (this.owner) {
      W.expire(t); for (const m of this.mates) { const p = W.post(m.id); if (p) p.on = m === this.me || t - m.heard < SILENCE; }
    }
    for (const m of this.mates) { const s = W.post(m.id)?.at, was = m.at; m.at = s ? W.station(s)! : null; if (m === this.me && m.at !== was) this.moved(was); }
    this.feet(dt); for (const m of this.mates) if (m !== this.me) m.ease(dt);
    this.controls(); this.weights(dt);
  }
  private moved(was: Station | null) {
    const s = this.me.at; if (s) { const p = this.spot(s); this.walker.go(p[0], p[1], p[2]); this.near = 0; if (s.job !== 'rail' && s.job !== 'free') this.say(t('You have the {place}', { place: title(s) })); }
    else if (was?.job === 'helm' && !this.watch.who('steer').length) this.say(t('The autopilot holds the course'));
    if (this.watch.job(this.me.id) !== 'helm') this.helm.steer = this.helm.stick = this.helm.pedals = 0; if (s) this.asked = '';
  }
  private feet(dt: number) {
    const m = this.me, w = this.walker, s = m.at, pushing = Math.hypot(...this.push) > 0.3, light = w.deck.dinghy;
    if (light && s) { // Nowhere to walk on a skiff: the stick shifts the weight.
      m.x = clamp(m.x + this.push[0] * dt * 0.8, s.x - 0.45, s.x + 0.45); if (this.push[1]) { if (this.body.autoHike) { this.body.autoHike = false; this.body.hike = m.hike; } this.body.hike = clamp(this.body.hike + this.push[1] * dt * 1.6, -1, 1); }
      m.gait = 2; return;
    }
    if (s && pushing && s.job !== 'helm' && !this.waiting) this.leave(); if (pushing) this.strolled = true;
    if (s && !pushing) { const p = this.spot(s); if (Math.hypot(p[0] - w.x, p[1] - w.z) > 0.05 && !w.busy) w.go(p[0], p[1], p[2]); }
    w.step(dt, this.push[0], this.push[1]); m.x = w.x; m.z = w.z; m.yaw = w.yaw; m.v = w.v; m.gait = w.v > 0.05 || w.busy ? 1 : s ? 2 : 0;
    // Stopping at a free station is taking it.
    if (!s) { const q = this.close(); if (q?.id !== this.shun && !this.closeTo(this.shun)) this.shun = ''; this.near = q && this.strolled && q.id !== this.shun && !w.busy && w.v < 0.1 && !pushing && !this.watch.holder(q.id) && this.asked !== q.id ? this.near + dt : 0; if (q && this.near > 0.45) { this.near = 0; this.take(q.id); } }
    // With nobody else steering, the helmsman goes to the windward wheel after a tack.
    if (s?.job === 'helm' && !w.busy && Math.sign(s.z) === -this.wind && this.watch.who('steer').length === 1 && !this.waiting) { const o = this.watch.stations.find((q) => q.job === 'helm' && Math.sign(q.z) === this.wind); if (o && !this.watch.holder(o.id) && this.asked !== o.id) this.take(o.id); }
  }
  private closeTo(id: string) { const s = id && this.watch.station(id); if (!s) return false; const p = this.spot(s); return Math.hypot(p[0] - this.walker.x, p[1] - this.walker.z) < 0.9; }
  /** Nearest station within reach. */
  close(): Station | null { let best = 0.6, r: Station | null = null; for (const s of this.watch.stations) { const p = this.spot(s), d = Math.hypot(p[0] - this.walker.x, p[1] - this.walker.z); if (d < best) { best = d; r = s; } } return r; }

  private note() { const c = this.b.c; this.seen[0] = c.motor; this.seen[1] = c.flaps; this.seen[2] = +c.skegs; this.seen[3] = c.engine; }
  /** Two pilots: both sticks add up, and a lever stays where it was put last. */
  private fly(mine: boolean, hands: string[]) {
    const c = this.b.c, h = this.helm, near = (a: number, b: number) => Math.abs(a - b) < 1e-3; if (!near(c.motor, this.seen[0]) || !near(c.flaps, this.seen[1]) || +c.skegs !== this.seen[2] || c.engine !== this.seen[3]) { this.touch++; this.shifted = this.t; }
    let v = mine ? h.stick : 0, r = mine ? h.pedals : 0, flown = mine && Math.abs(h.steer) + Math.abs(h.stick) + Math.abs(h.pedals) > 0.06 ? this.own : null;
    for (const m of this.mates) { if (m === this.me || !m.c || !hands.includes(m.id)) continue; if (this.owner) { if (m.touch >= 0 && m.touch !== m.c[TOUCH]) levers(c, m.c); m.touch = m.c[TOUCH]; } v += m.c[2]; r += m.c[3]; if (flown === null && Math.abs(m.c[0]) + Math.abs(m.c[2]) + Math.abs(m.c[3]) > 0.06) flown = m.c[1] > 0; }
    if (this.owner && h.hold !== null && Math.abs(v) > 0.1) h.hold = this.lastHold = null; if (flown !== null) c.assist = flown; c.stick = clamp(v, -1, 1); c.pedals = clamp(r, -1, 1); this.note();
  }

  private controls() {
    const b = this.b, c = b.c, h = this.helm, W = this.watch, hands = W.who('steer'), mine = W.may(this.me.id, 'steer');
    // A hold switched on or off here since the last tick is this player's doing, and theirs to do only at the helm.
    if (h.hold !== this.lastHold) { if (mine) { this.out.h = [this.out.h[0] + 1, h.hold]; this.quiet = this.t + 0.7; } else h.hold = this.lastHold; }
    if (!mine) h.steer = h.stick = h.pedals = 0;
    if (this.owner) {
      if (!this.flies) for (const m of this.mates) if (m !== this.me && m.c && W.post(m.id)?.on) apply(c, m.c, (k) => k !== 'steer' && !(k === 'hike' && ownWeight(b.spec)) && W.may(m.id, k), b.spec);
      if (!hands.length) h.hold ??= b.heading; else if (h.hold !== null && this.mates.some((m) => m !== this.me && Math.abs(m.u) > 0.06 && hands.includes(m.id))) h.hold = null;
      if (!W.who('sheet').length) c.autoTrim = true;
      if (!W.split) c.head = null; else if (c.head === null) c.head = c.autoTrim ? 'auto' : c.sheet;
    } else if (this.deck && !this.flies) apply(c, this.deck.c, (k) => !this.may(k) && !(k === 'hike' && ownWeight(b.spec)), b.spec);
    // Back at the sheets, the player finds automatic trim the way they left it.
    const sheet = W.may(this.me.id, 'sheet'); if (sheet && !this.had && this.manual && c.autoTrim) { c.autoTrim = false; c.sheet = b.sails[0]?.pos ?? 0; } if (sheet) this.manual = !c.autoTrim; this.had = sheet;
    if (!W.who('righting').length) c.righting = false;
    if (this.flies) this.fly(mine, hands);
    this.lastHold = h.hold;
    if (h.hold !== null) { steerTo(b, h.hold); if (mine) h.steer = c.steer; return; }
    let u = mine ? h.steer : 0; for (const m of this.mates) if (m !== this.me && hands.includes(m.id)) u += m.u; c.steer = clamp(u, -1, 1);
  }
  private weights(dt: number) {
    const b = this.b, s = b.spec, own = ownWeight(s), list = b.hands; list.length = 0; if (own) b.c.autoHike = true;
    for (const m of this.mates) {
      const h = m.hand; list.push(h);
      if (own) { const me = m === this.me, to = b.crewWet ? 0 : (me ? this.body.autoHike : m.auto) ? b.hike : me ? this.body.hike : m.out; if (me && this.body.autoHike) this.body.hike = b.hike; m.hike += clamp(to - m.hike, -1.7 * dt, 1.7 * dt); h.x = b.crewX + (m.at ? m.x - m.at.x + (s.crew.n > 1 ? (m.at.n ? 0.4 : -0.4) : 0) : 0); h.y = s.crew.y; h.z = m.hike * s.crew.arm; }
      // Both riders of a jetski lean into the turn.
      else { h.x = m.x; h.z = m.z + (s.engine?.drive === 'jet' ? b.hike * s.crew.arm : 0); h.y = this.walker.deck.floor(m.x, m.z) + (m.gait === 2 && m.at && m.at.stance !== 'wheel' && m.at.stance !== 'winch' ? 0.4 : 0.95); }
    }
  }
  /** Everybody ashore: the boat has her own crew back. */
  end() { this.b.hands.length = 0; this.b.c.head = null; }
  /** Clear height above somebody's feet. */
  room(m: Mate) { return headroom(this.b, m.x, m.z, this.walker.deck.floor(m.x, m.z)); }
}
/** Station name, for sentences. */
export const title = (s: Station) => low(t(s.name));
