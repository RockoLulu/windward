import { t as tr } from '../ui/lang.ts';
import type { Ask, News } from '../net/runlink.ts';
import { shipOf } from '../net/crewlink.ts';
import type { Room } from '../net/room.ts';
import { BoatSim } from '../sim/boat.ts';
import { FLIES, noUpgrades, type BoatId, type Upgrades } from '../sim/boats.ts';
import { hidden, type Craft, type Patrol, type Word } from '../sim/coastguard.ts';
import type { Mover } from '../sim/crossings.ts';
import { Fetcher } from '../sim/fetcher.ts';
import { clamp, mulberry } from '../sim/math.ts';
import { touchdown, whereabouts } from '../sim/parcels.ts';
import { CARGO, COURIER, CRUISE, PASS, RUNNER, Run, SLOW, atQuay, courierAt, quayFor, reachOf, type Call } from '../sim/run.ts';
import type { Seamark } from '../sim/seamarks.ts';
import type { Plane } from '../sim/seaplane.ts';
import type { Env, WindSample } from '../sim/weather.ts';
import type { Sound } from './audio.ts';
import { PatrolSound } from './patrolSound.ts';
import { flying } from './flight.ts';

/** What the game lends to the smugglers. */
export interface Den {
  player: BoatSim; boats: BoatSim[]; env: Env; sound: Sound; room?: Room; ships: () => Mover[]; buoys: Seamark[]; busy(x: number, z: number): boolean;
  /** Computer yachts and strangers: they take no part. */ aside(id: string): boolean; name(id: string): string; mine(): boolean; /** How keen a coastguard is wanted: by the player, in a room by its host. */ level?(): number;
  /** Way from the player's berth to the quay, when she is moored. */ berth?(): { x: number; z: number } | null;
  enter(b: BoatSim, up: Upgrades, color: string, name: string): void; leave(id: string): void; toast(s: string, k?: 'info' | 'good' | 'bad' | 'radio'): void; reward(n: number, why: string): void; burst(x: number, y: number, z: number, n: number): void;
}
/** Which aircraft have room for freight, and where they take it on board. A racer has room for her pilot. */
export const loadsOf = (id: BoatId): 'water' | 'grass' | undefined => (id === 'seaplane' ? 'water' : id === 'glider' ? 'grass' : undefined);
/** Seconds between two reports of the host, and between two times a guest asks for the same thing. */
const TELL = 0.2, AGAIN = 0.4;

/** Missions as this device sees them: alone or as the host it runs them, as a guest it follows the host and asks. */
export class Smuggling {
  run: Run | null = null; readonly den: Den; courier: BoatSim | null = null; runner: BoatSim | null = null; private fetcher: Fetcher | null = null; private pose: { s: number[]; t: number } | null = null;
  /** Lamps out. */ dark = false; private serial = 0; private paid = 0; private fined = 0; private heard = 0; private over = 0; private told = false; private readonly done: Record<string, number> = {}; private readonly wishes: { q: Ask; at: number }[] = []; private n = 0; private tell = 0; private quiet = 0; private state = '';
  private readonly wind: WindSample = { x: 0, z: 0, speed: 0, from: 0 }; private readonly crafts = new Map<string, Craft>();
  private readonly noise: PatrolSound;
  constructor(den: Den) {
    this.den = den; this.noise = new PatrolSound(den.sound); const R = den.room; if (!R) return; R.onRun = (q) => this.news(q);
    R.onAsk = (from, q) => { if (!R.host || (this.done[from] ?? 0) >= q.n) return; this.done[from] = q.n; this.quiet = 3; this.carry(shipOf(R.ships, from)?.id ?? from, q); };
  }
  get host() { return !this.den.room || this.den.room.host; }
  /** Can there be missions here? In a room the host's device runs them. */
  get known() { const R = this.den.room; return !R || R.host || !!R.members[0]?.run; }
  get on() { return !!this.run && !this.run.over; }
  private get me() { return this.den.player.id; }
  get cargo() { return this.run?.parcels.filter((p) => p.at === 'aboard' && p.by === this.me) ?? []; }
  get carries() { return !!loadsOf(this.den.player.spec.id); }
  /** How much the coastguard suspects this boat, and whether they are after her. */
  get eye() { return this.on ? this.run!.eyes[this.me] ?? 0 : 0; }
  get night() { return !!this.run && this.run.light.day < 0.5; }

  // ------------------------------------------------------------ wishes
  start() { this.wish({ a: 'start' }); }
  end() { this.wish({ a: 'end' }); }
  toss() { if (this.cargo.length && !flying(this.den.player)) this.wish({ a: 'toss' }); }
  lamps() { this.dark = !this.dark; this.wish({ a: this.dark ? 'dark' : 'light' }); }
  /** Out of the door with one: from here on wind and water decide. */
  throw() {
    const p = this.den.player, l = this.cargo; if (!l.length || !flying(p)) return; const w = this.den.env.wind(p.x, p.z, this.wind), r = (v: number) => Math.round(v * 100) / 100, x = p.x - p.R[0] * 0.8, z = p.z - p.R[6] * 0.8;
    this.wish({ a: 'drop', p: l[0].id, d: { t: Math.round(this.den.env.t * 1000) / 1000, x: r(x), y: r(p.y - 1.4), z: r(z), vx: r(p.vx), vy: r(p.vy), vz: r(p.vz), wx: r(w.x), wz: r(w.z) } }); this.den.sound.whoosh();
  }
  private wish(o: Omit<Ask, 'n'>) { const q: Ask = { n: ++this.n, ...o }; if (this.host) { this.carry(this.me, q); return; } this.wishes.push({ q, at: 0 }); this.expect(q); }
  /** Shows at once what the host will confirm in a moment. */
  private expect(q: Ask) { const p = q.a === 'drop' && this.run?.parcels.find((o) => o.id === q.p); if (p && q.d) { if (p.at !== 'aboard') return; p.at = 'free'; p.by = ''; p.drop = q.d; } else if (q.a === 'toss') { const o = this.cargo[0]; if (o) { o.at = 'lost'; o.fate = 'over'; } } }

  // ------------------------------------------------------------ on the device that runs it
  private carry(id: string, q: Ask) {
    const r = this.run; if (q.a === 'start') { if (!this.on) this.begin(id); return; } if (!r || r.over) return;
    if (q.a === 'drop') r.drop(id, q.d!, q.p); else if (q.a === 'toss') r.toss(id); else if (q.a === 'dark' || q.a === 'light') r.lamps(id, q.a === 'dark'); else if (q.a === 'end') r.end();
  }
  private craft(): Craft[] {
    const R = this.den.room, out: Craft[] = []; for (const b of this.den.boats) {
      if (this.den.aside(b.id)) continue; if (R && b.id !== RUNNER && b.id !== COURIER && b.id !== this.me) { const own = R.ships.find((s) => s.id === b.id)?.owner ?? b.id; if (!R.members.find((m) => m.id === own)?.run) continue; }
      let c = this.crafts.get(b.id); if (!c || c.spec !== b.spec) this.crafts.set(b.id, c = { id: b.id, x: 0, y: 0, z: 0, vx: 0, vz: 0, heading: 0, sog: 0, spec: b.spec, tall: b.spec.engine ? 2.2 : b.spec.mast.height * 0.6, up: false, draft: b.draft, dark: false, flies: FLIES(b.spec.id), loads: b.id === COURIER ? undefined : loadsOf(b.spec.id) });
      c.x = b.x; c.z = b.z; c.vx = b.vx; c.vz = b.vz; c.heading = b.heading; c.sog = b.sog; c.up = flying(b); c.y = c.up ? Math.max(0, b.y) : 0; c.draft = b.draft; c.over = b.capsized; out.push(c);
    } return out;
  }
  private begin(by: string) {
    const d = this.den, l = this.craft(); if (l.length && l.every((c) => c.flies && !c.loads)) { if (by === this.me) d.toast(tr('She has no room for packages. Take the seaplane, the motor glider or a boat.'), 'bad'); return; }
    const seed = Math.floor(d.env.t * 997 + d.env.cfg.seed) % 1e6, near = l.sort((a, b) => +(b.id === by) - +(a.id === by)), r = Run.plan({ n: ++this.serial, seed, env: d.env, craft: near, ships: d.ships, buoys: d.buoys, busy: d.busy, level: d.level?.() });
    if (!r) { if (by === this.me) d.toast(tr('Too narrow here for a mission. Try it from somewhere else.'), 'bad'); return; } this.adopted(r); this.quiet = 3;
    if (l.every((c) => c.flies)) { const b = this.friend(), rnd = mulberry(seed), a = rnd() * 6.28; d.env.wind(r.mark.x, r.mark.z, b.wind); b.place(r.mark.x + Math.sin(a) * 40, r.mark.z + Math.cos(a) * 40, a, 0); this.fetcher = new Fetcher(b); }
  }
  private friend() { const b = this.runner = new BoatSim(RUNNER, 'rib', noUpgrades()); this.den.enter(b, noUpgrades(), '#2b2f36', tr('Your friend')); return b; }
  /** A new run on this device, begun here or heard of. */
  private adopted(r: Run, late = false) {
    this.clear(); this.run = r; this.paid = late ? r.pot : 0; this.fined = late ? r.fines[this.me] ?? 0 : 0; this.heard = late ? r.calls.at(-1)?.n ?? 0 : 0; this.dark = false; this.over = 0; this.told = false; this.state = ''; this.den.sound.good();
    this.den.toast(this.carries ? tr('A job: take on three packages and throw them at the mark') : FLIES(this.den.player.spec.id) ? tr('A job: draw off the coastguard while the others fetch three packages') : r.parcels.some((p) => p.by === COURIER) ? tr('A job: a plane throws three packages at the mark. Fetch them and take them to the cove.') : tr('A job: three packages come down at the mark. Fetch them and take them to the cove.'));
  }
  private clear() { this.fetcher = null; this.pose = null; for (const b of [this.courier, this.runner]) if (b) { b.stowed(0); this.den.leave(b.id); } this.courier = this.runner = null; this.den.player.stowed(0); this.run = null; this.crafts.clear(); }

  // ------------------------------------------------------------ news from the host
  private news(q: News) {
    if (this.host) return; const id = this.den.room!.me.id, done = q.done[id] ?? 0; for (let i = this.wishes.length; i--;) if (this.wishes[i].q.n <= done) this.wishes.splice(i, 1);
    // Whoever comes back into the room must not count from one again: the host would think it had heard all that.
    this.n = Math.max(this.n, done); if (!q.log) { if (this.run) this.clear(); return; } const at = this.den.env.t;
    if (!this.run || this.run.n !== q.log.n) { if (q.log.over) return; this.adopted(Run.from(this.den.env, q.log, at), at - q.log.t0 > 12); } else this.run.adopt(q.log, at);
    for (const w of this.wishes) this.expect(w.q); if (q.r) { this.pose = { s: q.r, t: at }; if (!this.runner) { const b = this.friend(); if (b.packLength === q.r.length) { b.place(q.r[0], q.r[2], 0, 0); } } }
  }

  // ------------------------------------------------------------ time passes
  /** Every second tick of the simulation. */
  fixed(dt: number) {
    const r = this.run; if (!r) return; const p = this.den.player, t = this.den.env.t;
    if (this.host) { r.update(dt, this.craft()); if (this.fetcher) this.fetcher.update(r, r.patrols, dt); } else r.update(dt, []);
    p.stowed(r.over ? 0 : r.load(p.id)); this.runner?.stowed(r.load(RUNNER));
    for (const q of r.patrols) for (const b of this.den.boats) if (!flying(b) && (b === p ? this.den.mine() : b === this.runner && this.host)) q.block(b);
    const c = r.courier, near = c && Math.abs(t - c.t) < PASS; if (near && !this.courier) { const b = this.courier = new BoatSim(COURIER, 'seaplane', noUpgrades()); this.pilot(b); this.den.enter(b, noUpgrades(), '#7a3fa8', tr('The pilot')); } else if (!near && this.courier) { this.den.leave(COURIER); this.courier = null; }
    if (r.over && !this.over) this.over = t; if (this.over && t - this.over > 14 && this.host) { this.clear(); this.quiet = 3; this.over = 0; }
  }
  /** The computer's boat, sailed on another device. */
  follows(b: BoatSim) { return b === this.runner && !this.host; }
  /** Boats this class moves itself; true when it has. */
  moves(b: BoatSim, dt: number, two: boolean): boolean {
    if (b === this.courier) { if (two) this.pilot(b); return true; } if (b !== this.runner) return false;
    if (this.host) b.step(dt, this.den.env); else if (two && this.pose && this.pose.s.length === b.packLength) b.mirror(this.pose.s, this.den.env.t - this.pose.t, dt * 2, this.den.env); return true;
  }
  /** The computer's plane flies along its line; the parcels leave her on the way. */
  private pilot(b: BoatSim) {
    const c = this.run?.courier; if (!c) return; const e = this.den.env, t = e.t, a = courierAt(c, t, e.map), q = courierAt(c, t + 0.6, e.map), pitch = clamp((q.y - a.y) / (0.6 * CRUISE), -0.2, 0.2), E = b.engine as Plane, yaw = Math.PI / 2 - c.h, roll = 0.05 * Math.sin(t * 0.7), s = Math.sin, k = Math.cos;
    b.x = a.x; b.y = a.y; b.z = a.z; b.vx = Math.sin(c.h) * CRUISE; b.vz = -Math.cos(c.h) * CRUISE; b.vy = (q.y - a.y) / 0.6; b.wx = b.wy = b.wz = 0; const cy = k(yaw / 2), sy = s(yaw / 2), cz = k(pitch / 2), sz = s(pitch / 2), cx = k(roll / 2), sx = s(roll / 2);
    b.qw = cy * cz * cx - sy * sz * sx; b.qx = cy * cz * sx + sy * sz * cx; b.qy = sy * cz * cx + cy * sz * sx; b.qz = cy * sz * cx - sy * cz * sx; (E as unknown as { w: number }).w = 205; E.lever = 0.62; E.wet = 0; E.aloft = 1; E.agl = a.y - Math.max(0, e.map.heightAt(a.x, a.z)); E.airspeed = CRUISE; E.elevator = 0.05; E.ailerons = -roll * 2; e.wind(b.x, b.z, b.wind); b.waterY = e.waves.height(b.x, b.z, 1, 1); b.updateRot(); b.telemetry();
  }
  /** Once a frame: the post. */
  frame(dt: number) {
    this.noise.update(this.run?.over === false ? this.run.patrols : [], this.me); const R = this.den.room; if (!R) return; // One after the other: a wish that overtook another would pass for the later one.
    if (!R.host) { const w = this.wishes[0]; if (w && (w.at -= dt) <= 0) { w.at = AGAIN; R.ask(w.q); } return; }
    if ((this.tell -= dt) > 0 || !this.run && (this.quiet -= TELL) < 0) return; this.tell = TELL; const id = this.runner; R.tellRun({ log: this.run?.log() ?? null, done: this.done, ...(id && this.fetcher ? { r: id.pack() } : {}) });
  }
  gone(id: string) { if (this.host) this.run?.gone(id); this.crafts.delete(id); delete this.done[id]; }

  /** A few times a second: pay, fines, the radio, and what has changed since. */
  look() {
    const r = this.run; if (!r) return; const d = this.den;
    if (r.pot > this.paid) { const n = r.pot - this.paid; this.paid = r.pot; d.sound.good(); d.reward(n, tr('Delivered')); } const f = r.fines[this.me] ?? 0; if (f > this.fined) { const n = f - this.fined; this.fined = f; d.sound.bad(); d.reward(-n, tr('Fine')); }
    for (const c of r.calls) if (c.n > this.heard) { this.heard = c.n; this.say(c); }
    const now = r.parcels.map((q) => `${q.at}${q.by === this.me ? '!' : ''}${q.fate}`).join(), was = this.state.split(','); if (now !== this.state) { const l = now.split(','); this.state = now; if (was.length === l.length) l.forEach((s, i) => { if (s !== was[i]) this.changed(s, was[i], i); }); }
    if (r.over && !this.told) { this.told = true; const home = r.parcels.filter((q) => q.at === 'home').length; d.toast(home ? tr('Mission over: {n} of {all} packages delivered', { n: home, all: r.parcels.length }) : tr('Mission over. Nothing was delivered.'), home ? 'good' : 'bad'); }
  }
  private changed(s: string, was: string, i: number) {
    const d = this.den, q = this.run!.parcels[i], what = tr(CARGO[q.kind].name); if (s === 'aboard!') { d.sound.thump(0.5); d.toast(this.carries ? tr('On board: {what}', { what }) : tr('Fished out: {what}', { what }), 'good'); if (!this.carries) d.burst(d.player.x, 0.4, d.player.z, 14); }
    else if (s === 'free' && q.off !== null) { const e = q.drop && touchdown(q.drop, d.env.map); if (e && !e.land) this.splash.push({ t: e.t, off: q.off }); }
    else if (s === 'lostland') d.toast(tr('A package came down on land and is lost'), 'bad'); else if (s === 'lostsunk') d.toast(tr('A package has sunk'), 'bad'); else if (s === 'lostover' && was === 'aboard!') { d.sound.splash(0.8); d.toast(tr('Overboard, and down it goes')); }
  }
  /** Packages on their way down, to say how near they came. */
  readonly splash: { t: number; off: number }[] = [];
  private say(c: Call) {
    const mine = c.who === this.me, who = c.who === RUNNER ? tr('the RIB') : c.who === COURIER ? tr('the plane') : this.den.name(c.who); const S: Record<Word, string> = {
      halt: mine ? tr('Boat ahead, this is the coastguard. Heave to, we are coming alongside.') : tr('{who}, this is the coastguard. Heave to, we are coming alongside.', { who }), low: mine ? tr('Aircraft over us, you are flying rather low. Lost something?') : tr('There is an aircraft flying rather low. We are having a look.'),
      caught: mine ? tr('Well, well. That will stay with us. There is a small fine, and a good evening to you.') : tr('We have stopped {who} and taken the cargo.', { who }), clean: mine ? tr('Nothing on board? Then sorry to trouble you. Have a pleasant trip.') : tr('Nothing found on board of {who}.', { who }),
      lost: tr('We have lost sight of them. Back to our round.'), shoal: tr('Too shallow for us there. Let them go.'), found: tr('Something is drifting there. We are having a look.'), seized: tr('One package fished out. It smells of cheese.'), tired: tr('Enough of this. Let them go, our coffee is getting cold.') };
    this.den.toast(tr('Coastguard: {text}', { text: S[c.word] }), 'radio'); this.noise.call(S[c.word].split(' ').length);
  }

  // ------------------------------------------------------------ what to do next
  /** Where this player should go now, and what for. */
  get next(): { at: { x: number; z: number } | null; text: string } {
    const r = this.run, p = this.den.player, t = this.den.env.t; if (!r || r.over) return { at: null, text: '' }; const mine = this.cargo.length, left = r.parcels.filter((q) => q.at === 'quay').length, wait = r.parcels.some((q) => q.at === 'quay' || q.at === 'aboard' && q.by !== this.me && (q.by === COURIER || !!loadsOf(this.den.boats.find((b) => b.id === q.by)?.spec.id ?? 'laser')));
    if (this.carries) {
      if (left && !flying(p)) { const c = { x: p.x, z: p.z, up: false, loads: loadsOf(p.spec.id) } as Craft, q = quayFor(c); if (atQuay(c)) return { at: null, text: p.sog < 1 ? tr('Loading: {n} of {all}', { n: mine, all: mine + left }) : tr('Stop to load') }; return { at: q, text: tr('Load at {place}', { place: q.name }) }; }
      if (mine) return { at: r.mark, text: flying(p) ? tr('Throw at the mark') : tr('Take off and fly to the mark') }; if (left) { const q = quayFor({ x: p.x, z: p.z, loads: loadsOf(p.spec.id) }); return { at: q, text: tr('Load at {place}', { place: q.name }) }; }
      return { at: r.parcels.some((q) => q.at === 'free' || q.at === 'aboard') ? r.mark : null, text: r.parcels.some((q) => q.at === 'free') ? tr('Keep the coastguard busy while they are fished out') : tr('The cargo is on its way to the cove') };
    }
    if (FLIES(p.spec.id)) return { at: r.mark, text: tr('No room for packages here: draw off the coastguard') };
    let best: { x: number; z: number } | null = null, d = 1e9, air = false; for (const q of r.parcels) if (q.at === 'free' && q.drop) { const s = whereabouts(q.drop, t, r.env.map), e = s.state === 'fall' ? touchdown(q.drop, r.env.map) : s, k = Math.hypot(e.x - p.x, e.z - p.z); if (k < d && s.state !== 'land') { d = k; best = { x: e.x, z: e.z }; air = s.state === 'fall'; } }
    if (best) return { at: best, text: air ? tr('Coming down') : d < reachOf(p) + 6 && p.sog > SLOW ? tr('Slower, to lift it on board') : tr('Fetch the package') }; if (mine && !wait) return { at: r.cove, text: Math.hypot(r.cove.x - p.x, r.cove.z - p.z) < 60 && p.sog > SLOW ? tr('Slower, to hand over') : tr('Take it to the cove') };
    if (wait) return { at: r.mark, text: r.courier && t > r.courier.t - PASS ? tr('Here comes the plane') : tr('Wait at the mark') }; return { at: null, text: tr('The others have the cargo') };
  }
  /** Is this patrol boat to be seen from where the player is? Her chart shows no more than her eyes do. */
  sees(q: Patrol) { const r = this.run!, p = this.den.player, d = Math.hypot(q.x - p.x, q.z - p.z), up = flying(p), far = (q.blue ? 1800 : 300 + 1100 * r.light.day) * (0.35 + 0.65 * r.light.clear) * (up ? 1.5 : 1); return d < far && !hidden(r.env, q.x, q.z, p.x, p.z, up ? p.y : 3); }
  /** The nearest patrol boat after this player, for the horn and the lights. */
  get hunter() { const r = this.run; return r?.patrols.find((p) => p.blue && (p.target === this.me || Math.hypot(p.x - this.den.player.x, p.z - this.den.player.z) < 300)) ?? null; }
  dispose() { this.clear(); this.noise.dispose(); const R = this.den.room; if (R) { R.onRun = () => {}; R.onAsk = () => {}; } }
}
