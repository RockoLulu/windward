import { BoatSim } from '../sim/boat.ts';
import { BOATS, BOAT_IDS, FLIES, type BoatId } from '../sim/boats.ts';
import { clamp } from '../sim/math.ts';
import { hasDark, type EnvConfig } from '../sim/weather.ts';
import type { RegionId } from '../sim/world.ts';
import { Bucket } from './air.ts';
import type { Broker, Door, Line } from './broker.ts';
import { cleanName } from './names.ts';
import { BARE } from '../game/dock.ts';

/**
 * Open water: strangers who explore the same waters at the same time. There is no server that knows them all. A few names on
 * the broker are agreed for every region and day, the slots; whoever finds one free becomes the host there, the next ones join.
 * The host passes positions on and keeps the clock. Nothing of this starts before the player has said yes.
 * Whatever arrives here comes from strangers: every message is checked for size, form and range before it is used.
 */
export const SLOTS = 6, CREW = 8;
const VERSION = 1, DAY = 86400e3, TURN = 4 * 3600e3;
/** Longest text taken from a guest, and from a host, who speaks for everyone. */
const SHORT = 1400, LONG = 8000;
/** Silence after which a host or a guest counts as gone, ms. */
const PATIENCE = 8000, GUEST_PATIENCE = 14000;
const PAUSES = [12, 25, 50, 100, 200, 300], ROUNDS = [22, 60, 150, 300, 600];

const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h ^ (h >>> 13)) >>> 0; };
/** Days begin at four in the morning, universal time, when few are out: then wind and ships change. */
export const dayOf = (ms: number) => Math.floor((ms - TURN) / DAY);
export const slotName = (region: RegionId, day: number, slot: number) => `windward-open${VERSION}-${region}-${day}-${hash(`${VERSION}/${region}/${day}/${slot}`).toString(36)}`;
/** Weather, light and ships of a region on a day: the same for everybody there. */
export function commonSea(region: RegionId, day: number): EnvConfig {
  const h = hash(`${region}/${day}`); return { seed: h % 1000000, region, weather: 'dynamic', windFrom: ((190 + (h % 90)) * Math.PI) / 180, hour: (h >>> 9) % 24, dayRate: 1 / 240, ...(hasDark(region) && (h >>> 14) % 3 === 0 ? { dark: true } : {}) };
}
/** Seconds into the day, which is the time in the game. */
export const commonTime = (ms: number, day: number) => Math.max(0, (ms - TURN - day * DAY) / 1000);
export const commonHour = (region: RegionId, ms: number) => { const d = dayOf(ms), e = commonSea(region, d); return (e.hour + commonTime(ms, d) * e.dayRate) % 24; };

export interface Sailor { id: string; name: string; boat: BoatId; color: string }
/** Another player, as last heard of. */
export interface Seen extends Sailor { /** Last report, or null before the first. */ s: number[] | null; /** Common clock when it was made, and when it came in here. */ t: number; at: number; /** Made fast or sails down, as in rooms. */ m?: number }

const ID = /^[a-z0-9]{10}$/, COLOR = /^#[0-9a-f]{6}$/i;
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (v) => 'abcdefghijklmnopqrstuvwxyz234567'[v % 32]).join('');
export function cleanSailor(v: unknown): Sailor | null {
  const r = v as Record<string, unknown> | null; if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !ID.test(r.id) || !BOAT_IDS.includes(r.boat as BoatId)) return null;
  return { id: r.id, name: cleanName(r.name), boat: r.boat as BoatId, color: typeof r.color === 'string' && COLOR.test(r.color) ? r.color.toLowerCase() : '#1f5fbf' };
}
const size = new Map<BoatId, number>(), sizeOf = (b: BoatId) => { let n = size.get(b); if (!n) size.set(b, n = new BoatSim('', b).packLength); return n; };
/** How high, how fast, up and down, and how quickly round: what a boat can do, and what an aircraft can. */
const AFLOAT = [12, 42, 8, 3], ALOFT = [1700, 110, 60, 5], /** The racing seaplane, also in a dive. */ SWIFT = [1700, 250, 200, 6];
/** A report of a boat, brought into the range of what a boat can do; null for nonsense. */
export function cleanPack(boat: BoatId, v: unknown, half: [number, number]): number[] | null {
  if (!Array.isArray(v) || v.length !== sizeOf(boat)) return null; for (const n of v) if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  const p = v.slice() as number[], q = Math.hypot(p[3], p[4], p[5], p[6]), k = (i: number, a: number, b: number) => { p[i] = clamp(p[i], a, b); }, air = FLIES(boat), [high, fast, rise, spin] = boat === 'racer' ? SWIFT : air ? ALOFT : AFLOAT;
  if (Math.abs(p[0]) > half[0] + 400 || Math.abs(p[2]) > half[1] + 400 || p[1] > high || p[1] < -12 || q < 0.9 || q > 1.1 || Math.hypot(p[7], p[9]) > fast) return null;
  for (let i = 3; i < 7; i++) p[i] /= q; k(8, -rise, rise); for (let i = 10; i < 13; i++) k(i, -spin, spin);
  k(13, -1.6, 1.6); k(14, 0, 1); k(15, -1.5, 1.5); k(16, 0, 1); k(17, 0, 4); k(18, 0, 1); k(19, 0, 1); k(20, 0, 1); k(21, 0, 1);
  if (BOATS[boat].engine) { k(22, 0, 1000); for (let i = 23; i < p.length; i++) { const w = i === 38 ? 9 : 1; k(i, -w, i === 27 ? 20 : w); } return p; }
  const f = p.length - ((p.length - 22) % 4 ? 3 : 0); for (let i = 22; i < f; i += 4) { k(i, -3.2, 3.2); k(i + 1, 0, 1); k(i + 2, 0, 1); k(i + 3, -3.2, 3.2); } for (let i = f; i < p.length; i++) k(i, 0, 1); return p;
}
/** Text from the line, or null when it is no short JSON object. */
export function read(t: unknown, max: number): Record<string, unknown> | null {
  if (typeof t !== 'string' || t.length > max) return null; try { const o = JSON.parse(t); return o && typeof o === 'object' && !Array.isArray(o) && typeof o.k === 'string' ? o : null; } catch { return null; }
}
/** Seconds between reports of a boat to somebody this far away; `v`: her speed, for whoever is very fast is close by soon. */
export const pace = (d: number, v = 0) => ((d -= Math.max(0, v - 90) * 6) < 400 ? 0.1 : d < 1200 ? 0.25 : 1);

/** This device's idea of the host's clock. Steady once it is set: a host cannot shake the sea by changing its mind. */
export class Clock {
  offset = 0; private best = 1e9; private n = 0; private set = -1e9;
  /** A host answered with its time `b` to what was asked `rtt` ms ago; `wall` and `now` are the clocks here. */
  hear(b: unknown, rtt: number, wall: number, now: number) {
    if (typeof b !== 'number' || !Number.isFinite(b) || rtt < 0 || rtt > 5000) return; const o = clamp(b + rtt / 2 - wall, -DAY / 2, DAY / 2), off = Math.abs(o - this.offset);
    if (off > 600 + rtt) { if (this.n && now - this.set < 60000) return; this.offset = o; this.best = rtt; this.set = now; this.n = 1; return; }
    this.n++; if (rtt < this.best * 1.15) { this.best = rtt; this.offset = o; } else this.best *= 1.02;
  }
  /** Another host: it may be asked afresh, but the time carries on from the last one. */
  fresh() { this.best = 1e9; this.n = 0; }
}

interface Guest { line: Line; who: Sailor | null; heard: number; strikes: number; next: Map<string, number>; had: Map<string, number>; jam: number }
export interface OpenSetup { broker: Broker; region: RegionId; day: number; half: [number, number]; me: Sailor; random?: () => number }

export class OpenWater {
  state: 'off' | 'looking' | 'waiting' | 'host' | 'guest' = 'off'; slot = -1;
  readonly seen = new Map<string, Seen>(); readonly clock = new Clock(); readonly me: Sailor;
  /** Somebody came, or went. */
  onChange: () => void = () => {};
  private readonly o: OpenSetup; private readonly rnd: () => number; private turn = 0; private tries = 0; private rounds = 0;
  private door: Door | null = null; private hub: Line | null = null; private heard = 0; private order: string[] = []; private list: unknown[] = []; private grace = 0;
  private readonly guests = new Set<Guest>(); private readonly pending = new Set<Line>(); private readonly bans = new Set<string>(); private refused: number[] = [];
  private readonly mute = new Map<number, number>(); private rate = new Bucket(40, 80);
  private mine: { s: number[]; t: number; at: number; m?: number } | null = null; private said = 0; private asked = 0; private beat = 0; private last = 0;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  constructor(o: OpenSetup) { this.o = o; this.me = { ...o.me, name: cleanName(o.me.name) }; this.rnd = o.random ?? Math.random; }

  /** Common clock, ms. */
  now() { return Date.now() + this.clock.offset; }
  get time() { return commonTime(this.now(), this.o.day); }
  private name(slot: number) { return slotName(this.o.region, this.o.day, slot); }
  private after(ms: number, f: () => void) { const t = setTimeout(() => { this.timers.delete(t); f(); }, ms); this.timers.add(t); }

  start(delay = 0) {
    if (this.state !== 'off') return; this.state = 'looking'; this.last = performance.now(); this.beat = setInterval(() => this.tick(), 100) as unknown as number; const turn = ++this.turn;
    this.after(delay, () => { if (turn === this.turn) void this.seek(0, false); });
  }
  /** Out of the open water: says goodbye, frees the name, keeps nothing. */
  stop() {
    if (this.state === 'off') return; this.state = 'off'; this.turn++; clearInterval(this.beat); for (const t of this.timers) clearTimeout(t); this.timers.clear();
    this.part(); for (const id of [...this.seen.keys()]) this.gone(id); this.mine = null; this.mute.clear(); this.tries = this.rounds = 0;
  }
  /** Lets go of everybody, politely. */
  private part() {
    const d = this.door, lines = [...this.guests].map((g) => g.line); if (this.hub) lines.push(this.hub); d?.shut(); for (const l of lines) l.send('{"k":"bye"}'); for (const l of this.pending) l.close();
    this.door = this.hub = null; this.guests.clear(); this.pending.clear(); this.slot = -1; setTimeout(() => { for (const l of lines) l.close(); d?.close(); }, 250);
  }

  // ------------------------------------------------------------ finding each other
  /** Goes through the slots: takes the first that is free, or joins who is there. `join`: somebody else is about to take it, so knock first. */
  private async seek(from: number, join: boolean) {
    const turn = ++this.turn, stale = () => turn !== this.turn; this.state = 'looking'; let mine: Door | null = null;
    for (let i = 0; i < SLOTS; i++) {
      const slot = (from + i) % SLOTS; if ((this.mute.get(slot) ?? 0) > performance.now()) continue;
      for (let knock = join ? 0 : 1; knock < 2; knock++) {
        if (knock) {
          const d = await this.o.broker.open(this.name(slot)); if (stale()) { if (typeof d !== 'string') d.close(); mine?.close(); return; }
          if (d === 'down') { mine?.close(); this.rest(); return; } if (d !== 'taken') { mine?.close(); this.host(slot, d); return; }
        }
        if (!mine) { const d = await this.o.broker.open(`windward-${newId()}`); if (stale()) { if (typeof d !== 'string') d.close(); return; } if (typeof d === 'string') { this.rest(); return; } mine = d; }
        const l = await mine.dial(this.name(slot), 9000); if (stale()) { if (typeof l !== 'string') l.close(); mine.close(); return; }
        if (l === 'lost') { mine.close(); this.rest(); return; }
        if (l === 'nobody' && !knock) continue; // Then it is free after all.
        if (typeof l === 'string') { if (l === 'mute') this.mute.set(slot, performance.now() + 60000); break; }
        const r = await this.hello(l, -1); if (stale()) { l.close(); mine.close(); return; }
        if (r) { this.board(slot, mine, l, r); return; } l.close(); break;
      }
      join = false;
    }
    mine?.close(); this.rest();
  }
  /** Nobody to be reached: sail on, and look again after growing pauses. */
  private rest() { this.state = 'waiting'; const turn = this.turn, p = PAUSES[Math.min(this.tries++, PAUSES.length - 1)]; this.after(p * 1000 * (1 + this.rnd() * 0.5), () => { if (turn === this.turn) void this.seek(0, false); }); }
  /** Introduces this player; gives the list of those already there, or null when they have no place. `alone`: slot this host would give up. */
  private hello(l: Line, alone: number): Promise<unknown[] | null> {
    return new Promise((ok) => {
      const t = setTimeout(() => ok(null), 7000), end = (r: unknown[] | null) => { clearTimeout(t); l.onText = () => {}; ok(r); };
      l.onClose = () => end(null); l.onText = (x) => { const m = read(x, LONG); if (m?.k === 'who' && Array.isArray(m.l)) end(m.l); else if (m?.k === 'full' || m?.k === 'no') end(null); };
      l.send(JSON.stringify({ k: 'hi', me: this.me, ...(alone >= 0 ? { alone } : {}) }));
    });
  }
  private host(slot: number, d: Door) {
    this.state = 'host'; this.slot = slot; this.door = d; this.tries = 0; this.order = []; d.onLine = (l) => this.accept(l); d.onLost = () => this.rehang(d, 0); this.trim(); this.lookout(this.rounds = 0);
  }
  private board(slot: number, d: Door, l: Line, list: unknown[]) {
    this.state = 'guest'; this.slot = slot; this.door = d; this.hub = l; this.heard = performance.now(); this.asked = 0; this.tries = 0; this.clock.fresh(); this.rate = new Bucket(40, 80); let bad = 0;
    l.onText = (x) => { if (this.hub !== l) return; if (this.fromHost(x)) bad = Math.max(0, bad - 0.05); else if (++bad > 40) { this.mute.set(slot, performance.now() + 600000); this.orphan(false); } }; l.onClose = () => { if (this.hub === l) this.orphan(false); };
    // The others may take a moment longer to come over from the last host; they are not taken off the water for that.
    this.grace = this.heard + 9000; this.after(9100, () => { if (this.hub === l) this.roster(this.list); }); this.roster(list); this.said = 0; this.quick(l, 5);
    // With the line up the broker is not needed any more.
    this.after(4000, () => { if (this.hub === l) d.shut(); });
  }
  private quick(l: Line, n: number) { if (this.hub !== l) return; this.ask(); if (n > 1) this.after(220, () => this.quick(l, n - 1)); }
  private ask() { this.asked = performance.now(); this.hub?.send(JSON.stringify({ k: 'p', a: Math.round(this.asked) })); }

  /** The host is gone. The one longest on board takes the slot, the others give it a moment. The boats around stay where they are meanwhile. */
  private orphan(silent: boolean) {
    const l = this.hub, d = this.door, slot = this.slot; this.hub = this.door = null; l?.close(); setTimeout(() => d?.close(), 0); this.state = 'looking'; const turn = ++this.turn;
    // A name whose owner vanished without a word stays taken for a minute or so. But it may have been the network here that changed, so look there again soon.
    if (silent) this.mute.set(slot, performance.now() + 20000);
    const rank = Math.max(0, this.order.filter((id) => this.seen.has(id) || id === this.me.id).indexOf(this.me.id)), wait = rank ? 1300 + rank * 250 + this.rnd() * 600 : 150 + this.rnd() * 350;
    this.after(wait, () => { if (turn === this.turn) void this.seek(slot, rank > 0); });
  }
  /** The broker lost this host. Those on board notice nothing; the name is taken up again. */
  private rehang(d: Door, n: number) {
    this.after(Math.min(120, 2 ** n * 2) * 1000 * (1 + this.rnd() * 0.5), () => { if (this.door !== d || this.state !== 'host') return; void d.again().then((r) => {
      if (this.door !== d || this.state !== 'host' || r === 'open') return; if (r === 'down') { this.rehang(d, n + 1); return; }
      // Somebody else has the name now. Alone, go and join them; with company, sail on as a closed group until it breaks up.
      if (!this.guests.size) this.again();
    }); });
  }
  /** The device has another network: the line to the broker may be dead without anybody having been told. */
  rewire() { const d = this.door; if (this.state !== 'host' || !d) return; if (!this.guests.size) { this.again(); return; } d.shut(); this.rehang(d, 0); }
  /** Start over from the first slot. */
  private again() { this.part(); void this.seek(0, false); }
  /** A host without guests looks round the other slots now and then, over the connection to the broker it has anyway. */
  private lookout(round: number, soon = 0) {
    const d = this.door, turn = this.turn; this.after(soon || ROUNDS[Math.min(round, ROUNDS.length - 1)] * 1000 * (1 + this.rnd() * 0.4), () => { if (this.door === d && this.turn === turn && this.state === 'host') void this.wander(d!, turn).then((left) => { if (!left && this.door === d && this.turn === turn && !soon) this.lookout(++this.rounds); }); });
  }
  private async wander(d: Door, turn: number): Promise<boolean> {
    const here = () => this.door === d && this.turn === turn && this.state === 'host' && !this.guests.size && !this.pending.size; let checked = false;
    for (let slot = 0; slot < SLOTS; slot++) {
      if (slot === this.slot || (this.mute.get(slot) ?? 0) > performance.now()) continue; if (!here()) return false;
      const l = await d.dial(this.name(slot), 7000); if (l === 'lost') { if (here()) this.again(); return true; } if (l === 'nobody') { if (slot > this.slot) return false; continue; } if (l === 'mute') {
        this.mute.set(slot, performance.now() + 60000); if (checked) continue; checked = true;
        // Two networks that keep the devices apart, or a dead line to the broker? A name that nobody has tells: the broker always answers to that.
        const r = await d.dial(`windward-${newId()}`, 7000); if (typeof r !== 'string') r.close(); if (r === 'mute' && here()) { this.again(); return true; } continue;
      }
      if (!here()) { l.close(); return false; } const r = await this.hello(l, this.slot); if (!r || !here()) { l.send('{"k":"bye"}'); setTimeout(() => l.close(), 100); continue; }
      d.onLine = (q) => q.close(); d.onLost = () => {}; this.turn++; this.board(slot, d, l, r); return true;
    } return false;
  }

  // ------------------------------------------------------------ host
  private accept(l: Line) {
    const n = performance.now(); if (this.bans.has(l.from) || this.pending.size >= 4 || this.state !== 'host') { this.refuse(l, n); return; } this.pending.add(l); const pace = new Bucket(30, 60);
    const g: Guest = { line: l, who: null, heard: n, strikes: 0, next: new Map(), had: new Map(), jam: 0 };
    this.after(6000, () => { if (this.pending.has(l)) { this.pending.delete(l); l.close(); } });
    l.onClose = () => { this.pending.delete(l); this.dismiss(g); };
    l.onText = (x) => { const t = performance.now(); if (pace.take('', t) && this.fromGuest(g, x)) g.strikes = Math.max(0, g.strikes - 0.05); else { if (++g.strikes > 40) { this.bans.add(l.from); if (this.bans.size > 200) this.bans.clear(); this.pending.delete(l); this.dismiss(g); l.close(); } } };
  }
  /** Too many callers: leave the broker for a while, so that those on board can sail in peace. */
  private refuse(l: Line, n: number) {
    l.close(); this.refused = this.refused.filter((t) => n - t < 60000); this.refused.push(n); if (this.refused.length < 30 || !this.door) return; this.refused = []; const d = this.door; d.shut(); this.after(300000, () => { if (this.door === d) this.rehang(d, 0); });
  }
  private fromGuest(g: Guest, x: unknown): boolean {
    const m = read(x, SHORT), n = performance.now(); if (!m) return false; g.heard = n;
    if (!g.who) {
      if (m.k !== 'hi') return m.k === 'bye'; const w = cleanSailor(m.me); this.pending.delete(g.line); const no = (k: string) => { g.line.send(JSON.stringify({ k })); setTimeout(() => g.line.close(), 400); return true; };
      if (!w || w.id === this.me.id) return no('no'); const same = [...this.guests].find((q) => q.who!.id === w.id); if (same) { if (n - same.heard < 3500) return no('no'); this.dismiss(same); same.line.close(); }
      if (this.guests.size >= CREW - 1) return no('full');
      // Two lonely hosts: the one in the higher slot moves, or they would swap places for ever.
      if (typeof m.alone === 'number' && !this.guests.size && this.slot > m.alone) { this.lookout(0, 600); return no('no'); }
      g.who = w; this.guests.add(g); this.enter(w); this.tellAll(); return true;
    }
    if (m.k === 'p') { if (typeof m.a !== 'number' || !Number.isFinite(m.a)) return false; g.line.send(JSON.stringify({ k: 'q', a: m.a, b: Math.round(this.now() * 10) / 10 })); return true; }
    if (m.k === 'at') return this.report(g.who.id, m.t, m.s, m.m); if (m.k === 'bye') { this.dismiss(g); g.line.close(); return true; } return false;
  }
  private dismiss(g: Guest) { if (!this.guests.delete(g)) return; if (g.who) { for (const q of this.guests) { q.next.delete(g.who.id); q.had.delete(g.who.id); } this.gone(g.who.id); } this.tellAll(); if (!this.guests.size && this.state === 'host') this.lookout(this.rounds = 0); }
  private tellAll() { const l = [this.me, ...[...this.guests].map((g) => g.who!)]; this.order = l.map((w) => w.id); const t = JSON.stringify({ k: 'who', l }); for (const g of this.guests) g.line.send(t); }
  private relay(n: number) {
    for (const g of this.guests) {
      if (n - g.heard > GUEST_PATIENCE) { this.dismiss(g); g.line.close(); continue; }
      // Somebody whose line is jammed gets nothing more until it is clear, and is let go if it stays so.
      if (g.line.backlog > 60000) { if (++g.jam > 100) { this.dismiss(g); g.line.close(); } continue; } g.jam = 0;
      const at = this.seen.get(g.who!.id)?.s, out: [string, number, number[], number?][] = [];
      for (const q of [{ id: this.me.id, m: this.mine?.m, s: this.mine?.s, t: this.mine?.t ?? 0, at: this.mine?.at ?? 0 }, ...this.seen.values()]) {
        if (!q.s || q.id === g.who!.id || (g.next.get(q.id) ?? 0) > n || g.had.get(q.id) === q.at) continue; g.had.set(q.id, q.at);
        g.next.set(q.id, n + pace(at ? Math.hypot(at[0] - q.s[0], at[2] - q.s[2]) : 0, at ? Math.max(Math.hypot(q.s[7], q.s[9]), Math.hypot(at[7], at[9])) : 0) * 1000 - 40); out.push(q.m === undefined ? [q.id, q.t, q.s] : [q.id, q.t, q.s, q.m]);
      }
      if (out.length) g.line.send(JSON.stringify({ k: 'all', b: out }));
    }
  }

  // ------------------------------------------------------------ guest
  private fromHost(x: unknown): boolean {
    const n = performance.now(); if (!this.rate.take('', n)) return false; const m = read(x, LONG); if (!m) return false; this.heard = n;
    if (m.k === 'q') { if (m.a !== Math.round(this.asked)) return typeof m.a === 'number'; this.clock.hear(m.b, n - this.asked, Date.now(), n); return true; }
    if (m.k === 'who') { if (!Array.isArray(m.l)) return false; this.roster(m.l); return true; }
    if (m.k === 'all') { if (!Array.isArray(m.b) || m.b.length > CREW) return false; let ok = true; for (const b of m.b) if (!Array.isArray(b) || !this.report(b[0], b[1], b[2], b[3])) ok = false; return ok; }
    if (m.k === 'bye') { this.orphan(false); return true; } return false;
  }
  private roster(l: unknown[]) {
    this.list = l; const here = l.slice(0, CREW).map(cleanSailor).filter((w): w is Sailor => !!w); this.order = here.slice(1).map((w) => w.id);
    for (const w of here) if (w.id !== this.me.id) this.enter(w); if (performance.now() > this.grace) for (const id of [...this.seen.keys()]) if (!here.some((w) => w.id === id)) this.gone(id);
  }

  // ------------------------------------------------------------ both
  private enter(w: Sailor) { const o = this.seen.get(w.id); if (o && o.boat === w.boat && o.name === w.name && o.color === w.color) return; if (!o && this.seen.size >= CREW - 1) { const old = [...this.seen.keys()].find((id) => !this.order.includes(id)); if (!old) return; this.seen.delete(old); } this.seen.set(w.id, { ...w, s: null, t: 0, at: performance.now() }); this.onChange(); }
  private gone(id: string) { if (this.seen.delete(id)) this.onChange(); }
  private report(id: unknown, t: unknown, s: unknown, m: unknown): boolean {
    const q = typeof id === 'string' ? this.seen.get(id) : undefined; if (!q) return typeof id === 'string' && ID.test(id); const p = cleanPack(q.boat, s, this.o.half); if (!p || typeof t !== 'number' || !Number.isFinite(t)) return false;
    // A time that cannot be right is replaced by now.
    const now = this.time; q.m = Number.isInteger(m) && (m as number) >= 0 && (m as number) <= BARE ? m as number : undefined; q.s = p; q.t = t > now + 0.5 || t < now - 4 ? now : t; q.at = performance.now(); return true;
  }
  /** Those left over from before a change of host who never turned up again. */
  private trim() { this.after(9000, () => { if (this.state !== 'host') return; const on = new Set([...this.guests].map((g) => g.who!.id)); for (const id of [...this.seen.keys()]) if (!on.has(id)) this.gone(id); }); }
  /** Where this player's boat is; called with every picture, sent as often as somebody near needs it. */
  tell(s: number[], t: number, m?: number) {
    const n = performance.now(); let near = 1e9, fast = Math.hypot(s[7], s[9]); for (const q of this.seen.values()) if (q.s) { near = Math.min(near, Math.hypot(q.s[0] - s[0], q.s[2] - s[2])); fast = Math.max(fast, Math.hypot(q.s[7], q.s[9])); }
    if (n - this.said < pace(near, fast) * 1000 - 8) return; this.said = n; t = Math.round(t * 1000) / 1000; this.mine = { s, t, at: n, m }; if (this.hub && this.hub.backlog < 60000) this.hub.send(JSON.stringify({ k: 'at', t, s, m }));
  }
  /** Is anybody listening? Spares the work of a report. */
  get company() { return this.seen.size > 0; }
  private tick() {
    const n = performance.now(), slept = n - this.last; this.last = n;
    // The device slept: whoever was there has long given up on it.
    if (slept > 9000) { if (this.state === 'host' || this.state === 'guest') { this.part(); this.state = 'looking'; const turn = ++this.turn; this.after(500, () => { if (turn === this.turn) void this.seek(0, false); }); } return; }
    if (this.state === 'host') this.relay(n);
    else if (this.state === 'guest') { if (n - this.heard > PATIENCE) this.orphan(true); else if (n - this.asked > 2500) this.ask(); }
  }
}
