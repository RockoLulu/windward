import { MOST, SWEEP, type Leg } from '../net/seaway.ts';
import type { Order, Parcel } from '../sim/ahead.worker.ts';
import type { BoatSim, Controls } from '../sim/boat.ts';
import { EARTH, ROUND, clear, crossing, gate, landfall, nearest, offset, outside, overPole, passage, type Point } from '../sim/earth.ts';
import { Boards } from '../sim/boards.ts';
import { iceAt } from '../sim/ice.ts';
import { clamp, smooth, wrap } from '../sim/math.ts';
import { crew as hands } from '../sim/tank.ts';
import type { Env } from '../sim/weather.ts';
import { REGION, REGIONS, terrainHeight, type RegionId } from '../sim/world.ts';
import { t as tr } from '../ui/lang.ts';
import { show, type Units } from '../ui/units.ts';

/** Radius of this earth for the eye, metres: a coast of a hundred metres is gone after six kilometres. */
const CURVE = 150000;
/** Metres a second over the ground in a time-lapse on the water; in the air it is the most there is. */
const DASH = 110;
/** So near to land the time-lapse ends. */
const NEAR = 450;
/** So far past the edge of a region one is out at sea. */
const OUT = 450;
/** The highest reward of all. */
export const ROUND_TRIP = 5000, FIRST_CALL = 300;

export interface Ship { x: number; z: number; here: boolean; under: number; spec: { loa: number } }
/** What the game lends to whoever leaves a region. */
export interface Shore {
  readonly player: BoatSim; readonly env: Env; readonly units: Units;
  readonly view: { offing: { sunk: number; veil: number }; readonly built: boolean; camera: { position: { y: number } }; wildlife: { offshore(sea: boolean, south: boolean): void } };
  hold: number | null; readonly ships: readonly Ship[]; /** Friends on the water who come along in a time-lapse. */ readonly mates?: readonly Point[];
  /** Why the room stays where it is; empty when it may go. */ stays(): string;
  /** Is this device the one that leads? */ readonly leads: boolean;
  /** Does somebody need the player, or is a friend too far behind for a time-lapse? In one line; empty when all is well. */ held(): string;
  /** Everything afloat moves over the ground. */ slide(dx: number, dz: number): void;
  /** From now on in another region, or with `parcel` null in the same one beyond a pole. `mid`: where its middle lies now. */ enter(parcel: Parcel | null, mid: Point, turned: boolean): void;
  /** Well clear of the region: whatever belongs to it ends. */ leave(): void; arrived(id: RegionId, from: RegionId): void; toast(s: string, k?: 'info' | 'good' | 'bad'): void;
  /** Lets a ship pass on the open sea: where she is now, her heading, and how far she goes on. */ meet?(x: number, z: number, h: number, len: number): void;
  /** Works out a region ahead of time. */ order(o: Order, done: (p: Parcel) => void): () => void;
}

/** The sea between the regions: leads out of one and into the next. The live region changes in the haze half way; whoever is on the water notices nothing of it. */
export class Offing {
  /** Coast the player sails for. */ bound: RegionId | null = null; /** The time-lapse: wanted, offered, and how many times as fast it runs. */ fast = false; offer = false; n = 1;
  /** Out at sea, clear of the region. */ away = false; /** Metres to the land of this region, and the coast on the other side. */ gap = 0; other: { id: RegionId; d: number; mid: Point } | null = null;
  /** Hours that the time-lapses have added to the clock. */ late = 0; /** The host's word, for a guest. */ leg: Leg | null = null;
  /** Metres made good to the east since the trip began, for whoever sails round the world. */ east = 0;
  private readonly s: Shore; private parcel: Parcel | null = null; private asked: { id: RegionId; wind: number } | null = null; private stop: (() => void) | null = null; private from: RegionId; private vx = 0; private vz = 0; private lastX = NaN; private stale = false; private settled = 0; private likely: RegionId | null = null; private told = false; private wide = false; private shy = OUT; private shore = 1e6; private lee = 1e6; private flies = false; private looked = 0; private met: RegionId | null = null; private wait = 6;
  constructor(s: Shore) { this.s = s; this.from = REGION.id; }
  dispose() { this.relieve(); this.stop?.(); this.stop = null; }

  /** Choose a coast, or none; the reason when that cannot be. */
  sailFor(id: RegionId | null): string | null {
    if (!id) { this.bound = null; return null; } const why = this.s.stays(); if (why) return why; if (!this.s.leads) return tr('The host leads the room: ask them to set the course');
    if (id === REGION.id && !this.away) return tr('You are here already.'); this.bound = id; return null;
  }
  /** Where the arrow points while no waypoint is set: out through the gate, over the sea, in through the other one. */
  get mark(): Point | null { return this.aim?.at ?? null; }
  /** Coast that the mark belongs to. */
  get coast(): RegionId { return this.aim?.id ?? REGION.id; }
  private get aim(): { id: RegionId; at: Point } | null {
    const { player: p } = this.s, R = REGION.id, out = outside(R, p.x, p.z), home = () => ({ id: R, at: this.entry(R, { x: 0, z: 0 }) });
    if (this.bound && this.bound !== R) {
      // Another coast on the way is called at first. The way out through the gate already counts as the way to it.
      const c = passage(R, this.bound)[0]; if (!c) return null; const dx = c.into.x - c.out.x, dz = c.into.z - c.out.z, on = ((p.x - c.out.x) * dx + (p.z - c.out.z) * dz) / (dx * dx + dz * dz); return { id: c.to, at: on > -0.02 && out > 0 || Math.hypot(p.x - c.out.x, p.z - c.out.z) < 500 ? c.into : c.out };
    }
    if (out < 600) return null; if (this.bound || this.s.stays()) return home();
    const q = this.other, h = this.heading; if (q && (this.stale || this.bearing(q.mid.x, q.mid.z, h) < this.bearing(0, 0, h) && q.d < this.gap * 3)) return { id: q.id, at: this.entry(q.id, q.mid) }; return this.stale ? null : home();
  }
  private entry(id: RegionId, mid: Point): Point { const { player: p } = this.s, was = id === REGION.id ? crossing(id, this.from) : crossing(id, REGION.id), g = was?.out ?? gate(id, p.x - mid.x, p.z - mid.z); return { x: g.x + mid.x, z: g.z + mid.z }; }
  /** Metres to dry land or shoals: the rectangle around a region's land is only a rough guess of it, so close up one looks. What lies astern counts as further off than what lies ahead. */
  private look(dt: number, gap: number) {
    const M = this.s.mates ?? []; if (this.stale || gap > (M.length ? 3600 : 1400)) { this.shore = this.stale ? 1e6 : gap; this.lee = 1e6; this.looked = 0; return; } if ((this.looked -= dt) > 0) return; this.looked = 0.2;
    // The time-lapse carries friends along who may be nearer to the land than whoever leads.
    this.shore = gap > 1400 ? gap : Math.max(gap, this.probe(this.s.player)); this.lee = 1e6; for (const q of M) { const c = clear(REGION.id, q.x, q.z); this.lee = Math.min(this.lee, c > 1400 ? c : Math.max(c, this.probe(q))); }
  }
  private probe({ x, z }: Point) {
    const { heading } = this.s.player; let d = 1400; for (let i = 0; i < 16; i++) { const a = heading + (i / 16) * Math.PI * 2, k = 2.2 - 1.2 * Math.cos(a - heading); for (let r = 100; r * k < d; r += 100) if (terrainHeight(x + Math.sin(a) * r, z - Math.cos(a) * r) > -1.5) d = r * k; } return d;
  }
  /** The gates lie well off the land: whoever is there has arrived, and has to go further out again to leave. */
  private atGate(r: RegionId) { const { x, z } = this.s.player, g = gate(r, x, z); return Math.hypot(g.x - x, g.z - z) < 900; }
  private bearing(x: number, z: number, h: number | null) { const { player: p } = this.s; return h === null ? 0 : Math.abs(wrap(Math.atan2(x - p.x, p.z - z) - h)); }
  private get heading() { const { player: p } = this.s; return Math.hypot(p.vx, p.vz) > 0.8 ? Math.atan2(p.vx, -p.vz) : null; }

  /** Once for every picture, `dt` seconds of sailing after the last. */
  update(dt: number) {
    const { s } = this, p = s.player, env = s.env; if (s.leads) this.over(); this.trip(); if (!s.leads) this.follow();
    const R = REGION.id, gap = this.gap = this.stale ? 1e6 : clear(R, p.x, p.z), out = outside(R, p.x, p.z), v = s.view.offing;
    if (out < 300) this.shy = OUT;
    if (!this.away && gap === 0 && out < 300 && !env.next && !v.veil && !v.sunk) { this.other = null; this.offer = this.fast = false; this.n = 1; return; }
    const other = this.other = this.ahead(gap), free = !s.stays();
    this.look(dt, gap); 
    if (!this.away && out > this.shy && this.shore > 700) { this.away = true; if (free && s.leads) { this.from = R; s.leave(); s.toast(this.bound && this.bound !== R ? tr('Open sea. Next land: {place}, {way}', { place: tr(REGIONS[passage(R, this.bound)[0].to].name), way: this.way(other.d) }) : tr('Open sea. {place} lies ahead, {way}', { place: tr(REGIONS[other.id].name), way: this.way(other.d) })); } else if (!this.told) { this.told = true; s.toast(free ? tr('Only sea out here until the host crosses it: the arrow leads back') : s.stays()); } }
    if (this.away && !this.stale && (out === 0 || this.shore < 300 || R !== this.from && this.atGate(R))) { this.away = this.told = false; this.shy = Math.max(OUT, out + 600); if (R !== this.from) s.arrived(R, this.from); this.from = R; this.met = null; if (this.bound === R) this.bound = null; }
    this.weather(dt, gap); this.haze(dt, gap, other.d); this.company(dt);
    s.view.wildlife.offshore(gap > 2200, EARTH[R].z + p.z > 62000);
    if (free && s.leads) {
      if (gap > 300) this.prepare(dt, other.id); if (other.d < gap && v.veil > 0.999 && s.view.built && this.parcel?.id === other.id && !this.beset(700)) this.pass(this.parcel, other.mid);
      this.rush(dt);
    } else { this.offer = this.fast = false; if (s.leads) this.n = 1; }
  }
  private way(m: number) { return show(this.s.units, 'dist', Math.max(0, m)); }
  /** The coast on the other side: where the player wants to go, or else would come to; but whatever is nearer than the land astern counts first. */
  private ahead(gap: number) {
    const { player: p } = this.s, R = REGION.id, near = landfall(R, p.x, p.z, this.stale ? null : R); if (near.d < gap && !this.stale) return near;
    const c = this.bound && this.bound !== R ? passage(R, this.bound)[0] : null, id = c ? c.to : nearest(R, p.x, p.z, this.heading, this.stale ? null : R).id; if (id === near.id) return near;
    const o = offset(R, id), dx = p.x - o.x - Math.round((p.x - o.x) / ROUND) * ROUND, dz = p.z - o.z; return { id, d: clear(id, dx, dz), mid: { x: p.x - dx, z: p.z - dz } };
  }
  /** Now and then another ship out here: she comes out of the haze ahead and passes well clear. */
  private company(dt: number) {
    const { s } = this, p = s.player, h = this.heading, v = s.view.offing; if (!s.meet || h === null || this.stale || !s.view.built || v.veil < 0.96 || this.met === REGION.id || REGION.id === this.from || (this.wait -= dt) > 0) return; this.met = REGION.id; this.wait = 6; if (Math.random() > 0.75) return;
    for (let i = 0; i < 12; i++) {
      // Beyond the haze, so that she is not seen to begin; either crossing ahead or the other way.
      const sd = Math.random() < 0.5 ? 1 : -1, off = sd * (1500 + 700 * Math.random()), c = Math.sin(h), k = -Math.cos(h), x = p.x + c * 3300 - k * off, z = p.z + k * 3300 + c * off, q = wrap(h + (Math.random() < 0.5 ? Math.PI : 0) + sd * (Math.random() - 0.2) * 0.7), len = 6000;
      let ok = true; for (let d = -1600; d <= len; d += 400) if (landfall(REGION.id, x + Math.sin(q) * d, z - Math.cos(q) * d).d < 700) ok = false; if (ok) { s.meet(x, z, q, len); return; }
    }
  }
  /** One climate gives way to the other. */
  private weather(dt: number, gap: number) {
    const { env, player: p } = this.s, o = this.other!, way = 0.03 * dt * Math.min(3, this.n); if (this.stale) return;
    const share = (id: RegionId) => { if (id === o.id) return 0.5 * smooth(0.2, 1, (2 * gap) / (gap + o.d + 1)); const q = offset(REGION.id, id), dx = p.x - q.x - Math.round((p.x - q.x) / ROUND) * ROUND; return 0.5 * smooth(0.2, 1, (2 * gap) / (gap + clear(id, dx, p.z - q.z) + 1)); };
    let N = env.next; if (!N) { if (gap <= 0 || share(o.id) < 0.002) return; N = env.next = { region: o.id, k: 0, turned: false }; }
    const want = N.region === o.id || share(N.region) > share(o.id) ? share(N.region) : 0; N.k += clamp(want - N.k, -way, way); if (N.k < 0.001 && want < 0.001) env.next = null;
  }
  /** The coast sinks behind the horizon and goes into the haze, both by itself and in time for the change. */
  private haze(dt: number, gap: number, far: number) {
    const v = this.s.view.offing, q = gap / (gap + far + 1), y = Math.max(2, this.s.view.camera.position.y), up = Math.sqrt(2 * CURVE * y), want = this.stale || !this.s.view.built || this.leg && this.leg.r !== REGION.id ? 1 : smooth(0.14, 0.42, q) * smooth(900, 2600, gap), d = Math.min(gap, 3e4);
    v.sunk = Math.max(0, d - up) ** 2 / (2 * CURVE); const way = dt * (this.leg && this.leg.r !== REGION.id ? 1.2 : this.n > 1.5 ? 0.35 : 0.12); v.veil += clamp(want - v.veil, -way, way); if (gap === 0 && v.veil < 0.002) v.veil = 0;
  }

  /** Have the next region worked out while there is time. */
  private prepare(dt: number, id: RegionId) {
    const wind = this.s.env.cfg.windFrom; if (id !== this.likely) { this.likely = id; this.settled = 0; } this.settled += dt; const on = (q: { id: RegionId; wind: number } | null) => !!q && q.id === id && Math.abs(wrap(q.wind - wind)) < 1e-6;
    if (on(this.asked) || this.settled < 1.5 && this.asked) return; this.stop?.(); this.parcel = null; this.asked = { id, wind }; this.stop = this.s.order({ id, seed: this.s.env.cfg.seed, windFrom: wind }, (p) => { this.parcel = p; this.stop = null; });
  }
  private pass(parcel: Parcel, mid: Point) { this.parcel = this.asked = null; this.stale = false; this.s.enter(parcel, mid, false); this.lastX = NaN; this.other = null; this.gap = clear(REGION.id, this.s.player.x, this.s.player.z); this.other = this.ahead(this.gap); }
  /** Past a pole the same sea goes on, seen from the other side. */
  private over() {
    const { s } = this, p = s.player, mid = overPole(REGION.id, p.x, p.z); if (!mid) return; const pole = EARTH[REGION.id].z + p.z < 0; s.enter(null, mid, true); this.vx = -this.vx; this.vz = -this.vz; this.stale = true; this.away = true; this.lastX = NaN; this.likely = null; this.stop?.(); this.asked = this.parcel = null; if (s.hold !== null) s.hold = wrap(s.hold + Math.PI); s.toast(pole ? tr('Over the North Pole: from here every course is south') : tr('Over the South Pole: from here every course is north'), 'good');
  }
  private trip() { const x = EARTH[REGION.id].x + this.s.player.x; if (!Number.isNaN(this.lastX)) { const d = x - this.lastX; this.east += d - Math.round(d / ROUND) * ROUND; } this.lastX = x; }

  private get all(): readonly Point[] { const { player: p, mates: m } = this.s; return m?.length ? [p, ...m] : [p]; }
  /** Metres to the next ship, its length left out. */
  private get ship() { let d = 1e9; for (const p of this.all) for (const q of this.s.ships) if (q.here && q.under < 0.6) d = Math.min(d, Math.hypot(q.x - p.x, q.z - p.z) - q.spec.loa); return d; }
  private beset(room: number) { return this.ship < room; }
  /** What keeps the clock at its real pace; empty when nothing does. */
  get why(): string {
    const { s } = this, p = s.player, w = s.env.now, h = this.heading ?? p.heading; if (p.capsized || p.aground || p.engine && 'mishap' in p.engine && p.engine.mishap) return ' ';
    if (!p.engine?.airborne && this.beset(900)) return tr('A ship is near'); if (w.storm > 0.3 || w.wind > 16) return tr('Heavy weather needs you'); if ((w.sand ?? 0) > 0.3) return tr('Heavy weather needs you');
    if (!p.engine?.airborne) for (const p of this.all) for (let d = 0; d <= 900; d += 300) if (iceAt(p.x + Math.sin(h) * d, p.z - Math.cos(h) * d) > 0.03) return tr('Ice ahead'); return s.held();
  }
  /** With a coast to sail for the crew takes the helm while time runs fast, and beats to windward if it must. How far she is from her course, 0..1, for time to run slower while she turns. */
  private crew(dt: number): number {
    const { s } = this, p = s.player, E = p.engine, to = this.bound && s.hold !== null ? this.mark : null; this.far = 1e6; if (!to) return 0;
    const far = this.far = Math.hypot(to.x - p.x, to.z - p.z), brg = Math.atan2(to.x - p.x, p.z - to.z); if (E) { if (far > 700) s.hold = brg; return 0; }
    // The helmsman goes by the mean of the last while, not by every gust.
    this.wind += wrap(p.wind.from - this.wind) * (this.manned ? Math.min(1, dt / 15) : 1); if (!this.manned) { const { autoTrim, autoHike, board, reef, kite, flat, sheet, motor } = p.c; this.manned = { autoTrim, autoHike, board, reef, kite, flat, sheet, motor }; this.boards = new Boards(); }
    // A square-rigger cannot beat fifteen kilometres to windward, and none does: sails in and on under engine.
    if (p.spec.square) {
      const off = Math.abs(wrap(brg - this.wind)), up = p.spec.upTwa * Math.PI / 180; if (this.steams ? off > up + 0.3 : off < up + 0.17) { this.steams = !this.steams; p.stow = this.steams; p.c.motor = 0; if (this.steams) s.toast(tr('The wind is ahead: sails in, and on under engine')); }
      if (this.steams) { p.c.motor = 1; s.hold = this.boards.straight(brg, (h) => this.room(h, far < 2500)); return smooth(0.12, 0.45, Math.abs(wrap(s.hold - p.heading))); }
    }
    hands(p, this.watch, dt, false); p.c.flat = Math.abs(p.twa) < 1.1 && p.tws > 7.5 ? 1 : 0;
    s.hold = this.boards.steer(p, brg, far, this.wind, Math.hypot(this.vx, this.vz) * dt * this.n, (h) => this.room(h, far < 2500)); 
    // Lying too close to the wind without way, she bears off with loose sheets and a push from the engine if she has one.
    const off = Math.abs(p.twa), up = p.spec.upTwa * Math.PI / 180; this.luffed = off < up - (this.luffed ? 0.02 : 0.2) && Math.abs(wrap(s.hold - this.wind)) > off + 0.1 && p.stw < 1.8 && !p.spec.square; p.c.motor = this.luffed && p.spec.hull.loa > 5 ? 1 : 0; if (this.luffed) { p.c.autoTrim = false; p.c.sheet = 1; }
    // What counts is where she goes, not where she points: after a tack a small boat slides along for a while before she has way again. A ship turns too slowly for that.
    return p.spec.square ? smooth(0.12, 0.45, Math.abs(wrap(s.hold - p.heading))) : smooth(0.6, 1.2, Math.abs(wrap(s.hold - Math.atan2(this.vx, -this.vz))));
  }
  /** Metres of clear water on a heading. Far from the mark one keeps out of a region's land altogether; `close` to it the real shore counts. */
  private room(h: number, close: boolean): number {
    const { x, z } = this.s.player, R = REGION.id, u = Math.sin(h), v = -Math.cos(h), own = clear(R, x, z), wet = (X: number, Z: number) => terrainHeight(X, Z) < -2.5;
    for (let d = 200; d < 2600; d += 200) {
      const X = x + u * d, Z = z + v * d; if (landfall(R, X, Z, R).d < 400) return d; if (this.stale) continue; const c = clear(R, X, Z);
      // Whoever is bound elsewhere does not go back in.
      if (this.bound !== R && outside(R, X, Z) < 400 || !close && c < 150 && c < own || iceAt(X + u * 500, Z + v * 500) > 0.02 || c < 1000 && !(wet(X + u * NEAR, Z + v * NEAR) && wet(X - v * 420, Z + u * 420) && wet(X + v * 420, Z - u * 420))) return d;
    } return 2600;
  }
  private wind = 0; private stuck = 0; private rest = 0; private far = 1e6; private luffed = false; private steams = false; private boards = new Boards(); private manned: Pick<Controls, 'autoTrim' | 'autoHike' | 'board' | 'reef' | 'kite' | 'flat' | 'sheet' | 'motor'> | null = null; private readonly watch = { heel: 0, clock: 0 };
  /** The player has the boat back as it was. */
  private relieve() { if (!this.manned) return; const p = this.s.player; Object.assign(p.c, this.manned); if (this.steams) p.stow = this.steams = false; this.manned = null; }
  /** The time-lapse: she sails on as always, through the same waves, and the sea she sails on slides over the ground. */
  private rush(dt: number) {
    const { s } = this, p = s.player, E = p.engine, air = !!E?.airborne, near = this.stale ? 1e5 : Math.min(this.shore, this.lee, ...this.all.map((q) => landfall(REGION.id, q.x, q.z, REGION.id).d)), f = Math.min(1, dt / 2); this.vx += (p.vx - this.vx) * f; this.vz += (p.vz - this.vz) * f;
    const v = Math.hypot(this.vx, this.vz), room = Math.min(near - NEAR, s.view.built ? 1e9 : near - 2600), top = Math.min(air ? SWEEP : this.manned ? DASH / this.boards.gain ** 1.6 : DASH, Math.max(0, room / 9), air ? 1e9 : Math.max(0, (this.ship - 800) / 6), this.fast && !air ? Math.max(25, (this.far - 300) / 10) : 1e9), goal = clamp(top / Math.max(v, 0.5), 1, air ? 4 : MOST), why = this.why;
    this.rest = this.fast ? 6 : this.rest - dt; this.offer = !this.fast && this.rest <= 0 && !why && this.away && near > NEAR * 1.7 && (v > 0.8 && goal > 1.6 || !!this.bound && !E);
    if (this.fast) {
      if (why || !this.away || near < NEAR * 1.15 || !air && s.hold === null) { this.fast = false; if (why.trim()) s.toast(tr('{why}: back to real time', { why })); else if (near < NEAR * 1.15) s.toast(tr('Land ahead: back to real time')); }
    }
    const turning = this.fast ? this.crew(dt) : 0; if (!this.fast) this.far = 1e6; if (!this.fast) this.relieve();
    this.stuck = this.fast && !this.bound && !E && v < 0.7 && Math.abs(p.twa) < 0.7 ? this.stuck + dt : 0; if (this.stuck > 6) { this.fast = false; s.toast(tr('Too close to the wind. Choose a coast on the chart, and in the time-lapse the crew beats up to it')); }
    this.n += ((this.fast ? goal + (Math.min(goal, 6) - goal) * turning : 1) - this.n) * Math.min(1, dt / (this.fast ? 1.4 : 0.35)); if (!this.fast && this.n < 1.02) this.n = 1; this.n = Math.min(this.n, 1 + SWEEP / Math.max(v, 0.5)); if (this.n > 1) this.drive(dt, this.n, this.vx, this.vz);
  }
  private drive(dt: number, n: number, vx: number, vz: number) { const k = (n - 1) * dt; this.s.slide(vx * k, vz * k); this.clock(k / 3600); this.sky(vx * k, vz * k, k); }
  private clock(h: number) { this.late += h; this.s.env.cfg.hour += h; }
  private sky(dx: number, dz: number, k: number) { const e = this.s.env, w = e.cfg.windFrom; e.rushX += -Math.sin(w) * 2 * k - dx; e.rushZ += Math.cos(w) * 2 * k - dz; }
  /** The button: on and off. */
  toggle() { const { s } = this; if (this.fast) { this.fast = false; return; } if (!this.offer) return; this.fast = true; if (s.hold === null && !s.player.engine?.airborne) s.hold = s.player.heading; if (this.bound && !s.player.engine) s.toast(tr('The crew sails her to {place}. Take the helm at any time', { place: tr(REGIONS[this.bound].name) })); }

  /** The word for the others in the room. */
  report(): Leg { const e = this.s.env, k = this.n - 1, r = (v: number) => Math.round(v * 100) / 100; return { r: REGION.id, to: this.away && this.other && !this.stale ? this.other.id : null, o: [r(e.ox), r(e.oz), e.sx], v: [r(-e.sx * this.vx * k), r(-e.sx * this.vz * k)], n: r(this.n), h: Math.round(this.late * 1e4) / 1e4, t: Math.round(e.t * 1000) / 1000 }; }
  /** A guest goes where the host is. */
  private follow() {
    const L = this.leg, { s } = this, e = s.env; if (!L) return; if (L.n < 1.01) this.flies = false; else if (!this.flies && L.n > 1.5) { this.flies = true; s.toast(L.to ? tr('The host lets time fly. Next land: {place}', { place: tr(REGIONS[L.to].name) }) : tr('The host lets time fly')); } if (L.to && L.to !== REGION.id && L.r === REGION.id) this.prepare(0.016, L.to); this.n = L.n; if (L.h !== this.late) this.clock(L.h - this.late);
    if (L.o[2] !== e.sx) { s.enter(null, { x: s.player.x * 2, z: s.player.z * 2 }, true); this.lastX = NaN; }
    if (L.r !== REGION.id) { this.prepare(9, L.r); if (this.parcel?.id === L.r && s.view.offing.veil > 0.999 && s.view.built) { this.pass(this.parcel, offset(REGION.id, L.r)); this.away = true; this.wide = true; } else return; }
    // The origin of the water where the host has it, now.
    const a = clamp(e.t - L.t, 0, 3), dx = -e.sx * (L.o[0] + L.v[0] * a - e.ox), dz = -e.sx * (L.o[1] + L.v[1] * a - e.oz); if (Math.abs(dx) + Math.abs(dz) > 0.02) s.slide(dx, dz);
  }
  /** Has this guest just been taken along to another region? Asked once. */
  brought() { const w = this.wide; this.wide = false; return w; }
}
