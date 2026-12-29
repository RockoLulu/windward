import { USUAL } from '../sim/coastguard.ts';
import { low, t as tr } from '../ui/lang.ts';
import { Skipper, AI_NAMES, SKILLS, type Skill } from '../sim/ai.ts';
import { BoatSim } from '../sim/boat.ts';
import { Coxswain } from '../sim/coxswain.ts';
import { kindOf } from '../sim/motors.ts';
import type { Motor } from '../sim/planing.ts';
import type { Aircraft } from '../sim/wings.ts';
import { anchorage, roads } from '../sim/barque.ts';
import { FLIES, WHEELS, airDraft, noUpgrades, type BoatId, type Upgrades } from '../sim/boats.ts';
import { DEG, KN, TAU, clamp, mulberry, vecBearing, wrap } from '../sim/math.ts';
import { CROSSINGS, openCrossings, type Mover } from '../sim/crossings.ts';
import { DEEPEST } from '../sim/schlei.ts';
import { Passage, Track } from '../sim/passage.ts';
import { OUTINGS } from '../sim/schleswig.ts';
import { LOCAL, WORKBOATS, Workboat, setAfloat } from '../sim/workboats.ts';
import { steerTo } from '../sim/pilot.ts';
import { Outing, Roads, crewNames, jog } from '../sim/voyage.ts';
import { Race, collide, layCourse, newRacer, type RaceConfig, type Racer } from '../sim/race.ts';
import type { Parcel } from '../sim/ahead.worker.ts';
import { toEarth, type Point } from '../sim/earth.ts';
import { FLOE, GROWLER, ICE, layIce, openIce, type Ice } from '../sim/ice.ts';
import { colonies } from '../sim/polarLife.ts';
import { reserved, solidsNear } from '../sim/ports.ts';
import { buoyAhead, bump, settle, type Seamark } from '../sim/seamarks.ts';
import { plan, type Guide } from '../sim/route.ts';
import { Ship, Traffic } from '../sim/traffic.ts';
import { Watersports } from '../sim/watersports.ts';
import { Env, settled, type EnvConfig } from '../sim/weather.ts';
import { OutboardSound } from './outboardSound.ts';
import { TrafficSound } from './trafficSound.ts';
import { AIRFIELDS, DepthMap, HARBOURS, HALF_X, HALF_Z, LIGHTHOUSES, ROUTES, SEAMARKS, TREASURES, WORLD_HALF, REGION, adopt, arena, berth, edge, setRegion, terrainHeight, type RegionId } from '../sim/world.ts';
import { inRace, type BoatState, type Member, type Room, type StartInfo } from '../net/room.ts';
import { shipOf, type Row } from '../net/crewlink.ts';
import { finish, type Steps } from '../render/steps.ts';
import type { View } from '../render/view.ts';
import type { Livery } from '../render/boatParts.ts';
import type { Sound } from './audio.ts';
import { Company, Mate } from './company.ts';
import { Dock, type Order } from './dock.ts';
import { ENGINE, type Glider } from '../sim/glider.ts';
import { Dash } from './dash.ts';
import { plot } from '../ui/chart.ts';
import { show, unit } from '../ui/units.ts';
import { Trial } from './trial.ts';
import { LONG_RUN, beside, type Runway } from '../sim/airfield.ts';
import { Soaring, fieldName, lineUp, nearest } from './soaring.ts';
import { Flight, MISHAPS, flying, moor, type Flying } from './flight.ts';
import { Meet } from './meet.ts';
import { FAR, afloat, ashore } from '../net/seaway.ts';
import { cleanPack, type OpenWater } from '../net/openwater.ts';
import { COLORS, type Profile } from './profile.ts';
import { Offing } from './offing.ts';
import { Smuggling } from './smuggling.ts';
import { voyager } from './voyager.ts';
import { Sounder } from './sounder.ts';
import { stationsOf, type Ctl } from './stations.ts';
import { Tutor } from './tutor.ts';

const DT = 1 / 120;
let mapWind = 200 * DEG;
let map = new DepthMap(mapWind);
export type Toast = (text: string, kind?: 'info' | 'good' | 'bad' | 'radio') => void;

export interface SessionConfig {
  mode: 'cruise' | 'race' | 'show';
  env: EnvConfig; boat: BoatId; upgrades: Upgrades;
  race?: RaceConfig; ai?: number; skill?: Skill;
  /** Show the fastest way through the real wind; only when sailing without friends. */
  trainer?: boolean;
  room?: Room; info?: StartInfo;
  /** Exploring among other players: brings the common clock. */
  open?: OpenWater;
  /** Harbour to start from when cruising. */
  from?: string;
  /** Berth to lie in at the start, instead of being under way off the harbour. */
  berth?: number;
}
/** Each colour in an AC75 fleet races as a crew of its own: hull and sail letters that go with it. */
const CREWS: Record<string, [hull: string, country: string]> = { '#c8202c': ['#e9ebec', 'SUI'], '#138a4b': ['#10251c', 'ITA'], '#e39a12': ['#1d2a44', 'FRA'], '#7a3fa8': ['#e4e1ea', 'USA'], '#0f8f9c': ['#0d1013', 'NZL'], '#1f5fbf': ['#f1f2f0', 'SWE'], '#e0567a': ['#23262c', 'GBR'], '#2b2f36': ['#c9ced2', 'DEN'] };
/** Dragons are varnished mahogany; some of the fleet is painted. */
const DRAGONS: Record<string, string> = { '#138a4b': '#12362a', '#7a3fa8': '#16233f', '#0f8f9c': '#f1efe6' };
export const livery = (color: string, id: BoatId, no: string, country = 'SWE'): Livery => id === 'ac75' ? { hull: CREWS[color]?.[0] ?? '#14181d', accent: color, kite: color, sailNo: no, country: CREWS[color]?.[1] ?? country } : ({ hull: id === 'swan60' ? '#10243f' : { laser: '#f4f6f5', skiff49: '#f7f7f4', j70: '#e9eef2', comfortina39: '#f3f1ea', moth: '#1c1f23', ac75: '#14181d', barque: '#f1f2ee', dragon: DRAGONS[color] ?? '#7a3517', rib: '#e8eaea', yacht80: '#f1f3f3', jetski: '#f2f3f2', seaplane: '#eef0ee', glider: '#f6f7f7', racer: '#8d1512' }[id], accent: color, kite: color, sailNo: no, country });

/** Classes that computer sailors take out for a cruise. */
const TAME: BoatId[] = ['comfortina39', 'j70', 'dragon', 'swan60', 'laser', 'comfortina39', 'skiff49'];
/** Traffic in the archipelago: sails between waypoints with simple seamanship, or on an outing of its own. */
export class Cruiser {
  readonly b: BoatSim; readonly trip: Outing | null; /** Whoever others like to be near. */ by: { x: number; z: number } | null = null; private calm = 0; private tx = 0; private tz = 0; private tack = 1; private clock = 0; private readonly rnd: () => number; private want = 0;
  constructor(b: BoatSim, seed: number, roads: Roads | null = null) { this.b = b; this.rnd = mulberry(seed); this.trip = roads && new Outing(roads, b, this.rnd); Object.assign(b.c, { autoTrim: true }); if (this.trip) this.trip.choose(b, null); else this.next(); }
  /** Somewhere it can sail straight to: out in the open, or on along a waterway. */
  private next() {
    const b = this.b; for (let i = 0; i < 60; i++) {
      const l = ROUTES.length && this.rnd() < 0.5 ? ROUTES[Math.floor(this.rnd() * ROUTES.length)] : null, p = l?.[Math.floor(this.rnd() * l.length)], a = this.rnd() * TAU, d = 500 + this.rnd() * 1800, x = p ? p[0] : Math.cos(a) * d, z = p ? p[1] : Math.sin(a) * d, D = Math.hypot(x - b.x, z - b.z);
      if (terrainHeight(x, z) > -7 || D < 200 || Math.hypot(x, z) > 4300) continue; this.tx = x; this.tz = z;
      if (this.room(vecBearing(x - b.x, z - b.z), D) >= D) return;
    }
  }
  /** Metres of deep water ahead on this heading, up to `reach`. */
  private room(h: number, reach: number) { const b = this.b, x = Math.sin(h), z = -Math.cos(h); for (let d = 25; d < reach; d += 35) if (terrainHeight(b.x + x * d, b.z + z * d) > -(b.draft + 1.3) || solidsNear(b.x + x * d, b.z + z * d, 18).length) return d - 25; return reach; }
  update(dt: number, others: BoatSim[], ships: Traffic | null = null) {
    const b = this.b; this.clock -= dt;
    if (b.capsized) { Object.assign(b.c, { righting: true, heave: 1, autoTrim: false, sheet: 1, board: 0 }); return; }
    const T = this.trip; if (T) { T.update(b, dt, this.by); if (T.leg) { this.tx = T.leg.x; this.tz = T.leg.z; } }
    const idle = !!T && T.rest > 0; b.c.autoTrim = !idle && !(T && T.amble > 0); if (!b.c.autoTrim) b.c.sheet = idle ? 1 : jog(b.sails[0].auto); b.c.righting = false;
    if (this.clock <= 0) {
      this.clock = 0.4;
      if (!T && Math.hypot(this.tx - b.x, this.tz - b.z) < 80) this.next();
      const brg = vecBearing(this.tx - b.x, this.tz - b.z), rel = wrap(b.wind.from - brg), up = (b.spec.upTwa + 6) * DEG;
      let h = brg, engine = false, flee = false;
      if (T) { // Becalmed, or a channel to windward: the engine helps, as on any yacht.
        this.calm = clamp(this.calm + (!idle && b.stw < 0.6 ? 0.4 : -0.1), 0, 30); engine = !idle && (this.calm > 18 || !!T.leg?.narrow && Math.abs(rel) < up); b.c.motor = engine ? 1 : 0; b.c.reef = b.spec.reefs && !b.spec.square ? (b.tws > 14 ? Math.min(2, b.spec.reefs) : b.tws > 10 ? 1 : 0) : b.c.reef;
        if (idle) { h = b.wind.from - this.tack * 58 * DEG; if (this.room(b.wind.from + Math.PI, 90) < 60 || reserved(b.x, b.z)) T.rest = 0; }
        // A ship on collision course: straight out of its way, with the engine.
        const q = ships?.threat(b); if (q) { flee = engine = true; b.c.motor = 1; T.rest = T.amble = 0; const s = (b.z - q.z) * q.hx - (b.x - q.x) * q.hz >= 0 ? 1 : -1; h = vecBearing(-q.hz * s, q.hx * s); }
      }
      if (idle || flee || engine && T?.leg?.narrow) this.tack = Math.sign(rel) || this.tack; else if (Math.abs(rel) < up) { if (rel * this.tack < -(up - 0.05)) this.tack = -this.tack; h = b.wind.from - this.tack * up; } else this.tack = Math.sign(rel);
      // Look ahead for shallows, buoys and other boats. Beating up a channel, the shoal ahead is the signal to tack.
      const reach = 60 + b.spec.hull.loa * 8, close = (b.spec.upTwa + 2) * DEG; let most = -1; if (!idle && !engine && Math.abs(rel) < up && this.room(h, reach) < reach * 0.6 && this.room(b.wind.from + this.tack * up, reach) > this.room(h, reach)) { this.tack = -this.tack; h = b.wind.from - this.tack * up; }
      for (const off of [0, 0.25, -0.25, 0.5, -0.5, 1, -1, 1.7, -1.7, 2.6]) {
        const g = h + off, x = Math.sin(g), z = -Math.cos(g); if (off && !engine && Math.abs(wrap(b.wind.from - g)) < close) continue;
        const free = buoyAhead(SEAMARKS, b.x, b.z, x, z, b.spec.hull.loa * 4 + 15, b.spec.hull.beam + 3) ? 20 : this.room(g, reach), land = free < reach;
        const boat = others.some((o) => o !== b && Math.hypot(o.x - b.x - x * 25, o.z - b.z - z * 25) < 22 + b.spec.hull.loa) || !!ships && [30, 80, 140].some((d) => ships.taken(b.x + x * d, b.z + z * d, b.spec.hull.loa + 12));
        if (!land && !boat) { this.want = g; break; }
        if (!boat && free > most) { most = free; this.want = g; }
      }
    }
    // A ship does not tack for a whim: she goes round by the stern.
    const turn = wrap(this.want - b.heading), eye = wrap(b.wind.from - b.heading);
    steerTo(b, b.spec.square && turn * eye > 0 && Math.abs(turn) > Math.abs(eye) ? b.heading - Math.sign(turn) : this.want);
  }
}

export class Session {
  readonly cfg: SessionConfig; readonly env: Env; readonly view: View;
  readonly boats: BoatSim[] = []; readonly player: BoatSim;
  readonly race: Race | null = null; me: Racer | null = null;
  readonly names = new Map<string, string>();
  paused = false; over = false;
  /** Heading held by the autopilot, or null. */
  hold: number | null = null;
  steer = 0; /** Of an aircraft: + lifts the nose, and the feet on the rudder. */ stick = 0; pedals = 0;
  /** Time multiplier for solo cruising. */
  speed = 1;
  waypoint: { x: number; z: number } | null = null;
  coach = '';
  /** The way round the race course from here, for the chart and the race guide. */
  guide: Guide | null = null; private planClock = 0; private windFrom = NaN; private board = 1;
  readonly tutor: Tutor | null = null;
  private readonly skippers: (Skipper | Coxswain)[] = []; readonly cruisers: (Cruiser | Passage)[] = []; private hail = 0; private readonly afloat: Workboat[] = []; private readonly movers: Mover[] = []; private readonly waiting: Mover[] = []; private readonly mid: { x: number; z: number };
  readonly remote = new Map<string, { s: number[]; t: number; race?: BoatState['race']; m?: number }>();
  private acc = 0; private sendClock = 0; private tick = 0; private lastCount = 99; private coachClock = 0; private seen = 0;
  readonly toast: Toast; private readonly sound: Sound; private readonly profile: Profile;
  onFinish: () => void = () => {};
  onReward: (credits: number, why: string) => void = () => {};
  onHarbour: (name: string) => void = () => {};
  private atHarbour = ''; private landed = false; private roads: { x: number; z: number }[] | null = null;
  /** Buoys on station; those in the racing area are taken in for a race. */
  private buoys: Seamark[]; private knocked = -9;
  readonly sounder = new Sounder();
  /** Set while this boat is shared, or while the player walks about on her. */
  company: Company | null = null;
  /** People seen on the decks of other shared boats. */
  private readonly others = new Map<string, Mate[]>();
  /** Other real players, while exploring in open water. */
  meet: Meet | null = null;
  /** Berths, lines and fenders while exploring. */
  readonly dock: Dock | null = null;
  /** Everything that comes with wings, when the player flies. */
  readonly flight: Flying | null = null;
  /** Packages and the coastguard, while somebody is after them. */
  readonly deals: Smuggling | null = null;
  /** The 3 km speed course, for whoever flies. */
  trial: Trial | null = null; onBest: () => void = () => {};
  traffic: Traffic | null = null; sports: Watersports | null = null; /** The sea between the regions, while exploring. */ readonly offing: Offing | null = null; onArrive: (id: RegionId, from: RegionId) => void = () => {}; private readonly heard: TrafficSound; private readonly motors: OutboardSound; private struck = -9;

  /** `t`: seconds already sailed, when a boat is put back where she was. */
  constructor(cfg: SessionConfig, view: View, sound: Sound, profile: Profile, toast: Toast, t = 0) {
    settled(cfg.env); this.cfg = cfg; this.view = view; this.sound = sound; this.profile = profile; this.toast = toast;
    this.motors = new OutboardSound(sound); const region = cfg.env.region ?? 'sweden'; setRegion(region); openCrossings(region); setAfloat(this.afloat); openIce(cfg.env.seed, cfg.env.windFrom);
    if (map.region !== region) map = new DepthMap(mapWind = cfg.env.windFrom);
    else if (mapWind !== cfg.env.windFrom) map.computeShelter(mapWind = cfg.env.windFrom);
    this.env = new Env(cfg.env, map); if (cfg.open) this.env.setTime(cfg.open.time); else if (t) this.env.setTime(t); this.buoys = cfg.mode === 'race' ? SEAMARKS.filter((m) => !m.roads) : SEAMARKS;
    view.setEnv(this.env); view.clearBoats(); view.yaw = view.tilt = 0; view.zoom = 1; view.self = null; view.showroom = cfg.mode === 'show';
    const net = cfg.info, my = cfg.room?.me.id ?? 'me', ship = net?.ships ? shipOf(net.ships, my) : undefined, myId = ship?.id ?? my, mine = net?.entries.find((m) => m.id === myId);
    this.player = new BoatSim(myId, cfg.boat, cfg.upgrades);
    this.mid = arena(this.player.draft, !!this.player.spec.flight);
    const st = profile.settings; Object.assign(this.player.c, { autoTrim: st.autoTrim, autoHike: st.autoHike, assist: st.steering !== 'real' });

    if (cfg.mode === 'race' && cfg.race) {
      const members: { id: string; name: string; boat: BoatId; up: Upgrades; color: string; ai: boolean; races: boolean }[] = net
        ? net.entries.map((m) => ({ ...this.entry(m, net), ai: false, races: inRace(m, net.boat) }))
        : [{ id: 'me', name: profile.name || tr('You'), boat: cfg.boat, up: cfg.upgrades, color: profile.color, ai: false, races: true }, ...Array.from({ length: cfg.ai ?? 1 }, (_, i) => ({ id: `ai${i}`, name: AI_NAMES[(i + cfg.env.seed) % AI_NAMES.length], boat: cfg.boat, up: this.aiUpgrades(cfg), color: ['#c8202c', '#138a4b', '#e39a12', '#7a3fa8', '#0f8f9c'][i % 5], ai: true, races: true }))];
      const race = this.race = new Race(cfg.race, layCourse(members.filter((m) => m.races).map((m) => m.boat), cfg.race, cfg.env.windFrom)); let place = 0;
      members.forEach((m, i) => {
        const b = m.id === myId ? this.player : new BoatSim(m.id, m.boat, m.up);
        this.enter(b, m.up, m.color, m.name, i);
        // A coach comes along in the RIB: on the water with the others, but not in the race.
        if (!m.races) { const c = race.course, k = 25 + 12 * i, L = Math.hypot(c.boat.x - c.pin.x, c.boat.z - c.pin.z) || 1; this.spawn(b, c.boat.x + ((c.boat.x - c.pin.x) / L) * k, c.boat.z + ((c.boat.z - c.pin.z) / L) * k, cfg.env.windFrom); return; }
        const s = race.slot(place++, b.spec); this.spawn(b, s.x, s.z, s.heading);
        const r = newRacer(m.id, m.name, b, m.id === myId || m.ai, m.ai); race.racers.push(r);
        if (b === this.player) this.me = r;
        if (m.ai) this.skippers.push(new (b.engine ? Coxswain : Skipper)(r, race, cfg.skill ?? 'national', cfg.env.seed + i * 17));
      });
      view.setCourse(race.course);
      if (cfg.trainer && !net && this.me && !this.player.engine) this.tutor = new Tutor(race, this.me, cfg.env, map, cfg.boat, cfg.upgrades, this.buoys.filter((m) => Math.hypot(m.x - race.course.pin.x, m.z - race.course.pin.z) < 3000));
    } else {
      view.setCourse(null);
      const h = HARBOURS.find((q) => q.name === cfg.from) ?? HARBOURS[0]; if (!WHEELS(this.player.spec.id)) this.atHarbour = h.name; const i = net ? net.entries.findIndex((m) => m.id === myId) : 0;
      const flies = WHEELS(this.player.spec.id) ? lineUp(this.env, cfg.mode === 'show' ? AIRFIELDS[0] : AIRFIELDS.find((q) => q.name === cfg.from) ?? nearest(h.x, h.z)[0], Math.max(0, i)) : FLIES(cfg.boat) && cfg.mode === 'cruise' ? moor(this.env, h, Math.max(0, i), cfg.boat === 'racer' ? LONG_RUN : undefined) : null; if (flies && cfg.boat === 'racer') this.lane = flies; const { x, z, dir } = flies ? { ...flies, dir: flies.h } : this.player.spec.square ? { ...anchorage(h, i), dir: h.dir } : berth(h, i, this.player.draft);
      this.enter(this.player, cfg.upgrades, ship && mine ? mine.color : profile.color, profile.name || tr('You'), i);
      if (WHEELS(this.player.spec.id)) this.mid = { x, z }; const start = cfg.mode === 'show' ? this.mid : { x, z };
      this.env.wind(start.x, start.z, this.player.wind);
      this.spawn(this.player, start.x, start.z, cfg.mode === 'show' ? cfg.env.windFrom - 100 * DEG : this.reach(dir));
      if (net) for (const m of net.entries) if (m.id !== myId) { const e = this.entry(m, net), b = new BoatSim(m.id, e.boat, e.up); b.place(x, z, 0); this.enter(b, e.up, m.color, m.name, 0); }
      if (net?.ships) this.nameShips(); if (ship && ship.crew.length > 1) this.muster(ship);
      if (cfg.mode === 'cruise' && !net) finish(this.fleet(start));
      this.barrels();
    }
    if (region === 'schlei' && cfg.mode === 'cruise' && this.player.draft > DEEPEST) toast(tr('She draws too much for the Schlei and starts off its mouth'));
    if (cfg.mode === 'show') { this.player.c.autoTrim = this.player.c.autoHike = true; if (this.player.spec.engine) this.player.c.motor = 0.12; this.hold = this.player.heading; }
    if (cfg.room) { cfg.room.onShips = () => this.ships(); cfg.room.onCrew = (from, i) => this.company?.heard(from, i); }
    // An aircraft is far off within seconds, so nonsense about one shows: her reports are held to what she can do.
    const sane = (b: BoatState) => { const q = this.boats.find((x) => x.id === b.id); if (!q || !FLIES(q.spec.id)) return true; const s = cleanPack(q.spec.id, b.s, edge.open || this.env.ox || this.env.oz ? [FAR, FAR] : [HALF_X, HALF_Z]); if (s) b.s = s; return !!s; };
    if (cfg.room) cfg.room.onStates = (all) => { const l = all.filter(sane); for (const b of l) if (b.id === myId) { if (this.company && b.d && b.s.length === this.player.packLength) { this.company.told(b.d, ashore(b.s, this.env), b.t, this.env.t, this.env); if (!this.company.owner) this.dock?.heard(this.player, b.m); } } else this.onDeck(b); for (const b of l) if (b.id !== myId && this.boats.some((q) => q.id === b.id)) { const old = this.remote.get(b.id); if (!old || b.t >= old.t) this.remote.set(b.id, { s: b.s, t: b.t, race: b.race, m: b.m }); } };
    if (cfg.mode === 'cruise') { this.traffic = new Traffic(cfg.env.seed); this.sports = new Watersports(cfg.env.seed); this.env.wash = this.traffic.wash; } this.heard = new TrafficSound(sound); view.setTraffic(this.traffic, this.sports);
    if (cfg.mode === 'cruise') { this.dock = new Dock({ boats: this.boats, player: this.player, env: this.env, toast, cut: () => view.cut(), 
      // Among strangers whoever was there first stays; only somebody who has just appeared in a berth looks for another.
      stays: (b, ago) => (this.meet ? ago < 20 : b.id < myId), local: (b) => !this.remote.has(b.id) && (b === this.player || !net), knock: (v) => { sound.thump(clamp(0.3 + v * 0.18, 0.4, 1)); view.jolt(clamp(v * 0.14, 0.15, 0.8)); } }); if (cfg.berth !== undefined) { this.dock.update(0); this.dock.easy(cfg.berth, true); } }
    const me = this; if (FLIES(this.player.spec.id) && cfg.mode === 'cruise') this.flight = new (WHEELS(this.player.spec.id) ? Soaring : cfg.boat === 'racer' ? Dash : Flight)({ player: this.player, boats: this.boats, env: this.env, get ships() { return me.traffic?.ships ?? []; }, craft: this.afloat, toast, cut: () => view.cut(), mine: () => !this.company || this.company.owner, found: (id) => profile.found.includes(id), helm: this });
    if (cfg.mode === 'cruise') this.deals = new Smuggling({ level: () => (cfg.room ? cfg.room.rules.guard ?? USUAL : profile.settings.guard), player: this.player, boats: this.boats, env: this.env, sound, room: cfg.room, get buoys() { return me.buoys; }, toast, ships: () => this.afloat, busy: (x, z) => !!this.traffic?.lane(x, z, 90),
      aside: (id) => this.cruisers.some((c) => c.b.id === id) || !!this.meet && this.remote.has(id), name: (id) => this.names.get(id) ?? tr('Somebody'), mine: () => !this.company || this.company.owner, enter: (b, up, color, name) => this.enter(b, up, color, name, 0), leave: (id) => { this.drop(id); this.names.delete(id); },
      reward: (n, why) => this.onReward(Math.max(n, -profile.credits), why), berth: () => { const b = this.dock?.tie?.berth; return b ? { x: b.nx, z: b.nz } : null; }, burst: (x, y, z, n) => view.spray.burst(x, y, z, n, 2) });
    this.course(); view.setDeals(this.deals); view.setDock(this.dock); view.cut(); if (cfg.open) this.meet = new Meet(this, cfg.open);
    if (cfg.mode === 'cruise') { this.offing = new Offing(voyager(this)); if (cfg.room) cfg.room.onLeg = (q) => { this.offing!.leg = q; }; } edge.open = !!this.offing && !this.stays();
  }
  /** The speed course of these waters. */
  private course() { this.trial = null; if (this.flight) { const me = this, { cfg, profile, toast } = this, st = profile.settings, room = cfg.room, my = room?.me.id ?? 'me'; this.trial = new Trial({ player: this.player, region: REGION.id, profile, up: cfg.upgrades, get waypoint() { return me.waypoint; }, set waypoint(q) { me.waypoint = q; }, boast: (q) => room?.boast({ id: my, ...q }), toast, save: () => this.onBest(), mine: () => !this.company || this.company.owner, speed: (v) => `${show(st.units, 'speed', v)} ${unit(st.units, 'speed')}` }); } this.view.setTrial(this.trial); }
  /** Whoever else is out sailing here, one after another. `start`: where the player is or comes in. */
  private *fleet(start: Point): Steps {
    const { cfg } = this; 
    const rnd = mulberry(cfg.env.seed + 5), n = this.view.high ? 6 : 4, names = crewNames(n, cfg.env.seed, this.profile.name), paint = COLORS.filter((c) => c !== this.profile.color).sort(() => rnd() - 0.5);
    if (HALF_X > WORLD_HALF) { yield* this.locals(rnd, n, names, paint); return; }
    for (let k = 0; k < n; k++) {
      yield;
      // One is in sight of the harbour when the player casts off, the others are somewhere on their way.
      const ship = k === n - 1 && cfg.env.seed % 4 === 0, id = ship ? 'barque' : TAME[(k + Math.floor(rnd() * 2) + cfg.env.seed) % TAME.length], b = new BoatSim(`c${k}`, id), roads = new Roads(this.env.map, b.draft, rnd), near = k < 2 && !ship, small = b.spec.hull.loa < 6, port = HARBOURS[(k + cfg.env.seed) % HARBOURS.length], c = near ? start : small ? port : { x: 0, z: 0 }, taken = [start, ...this.boats];
      const find = () => (ship ? null : roads.spot(c.x, c.z, near ? 230 : 300, near ? 1100 : small ? 1300 : 4000, rnd, taken)) ?? roads.spot(0, 0, 300, 3000, rnd, taken); let at = find(); const close = (room: number) => !!at && !!this.lane && !beside(this.lane, LONG_RUN, at.x, at.z, room); for (let i = 0; i < 28 && close(340 - 10 * i); i++) at = find(); if (close(60)) continue; if (!at) continue;
      this.enter(b, noUpgrades(), paint[k % paint.length], names[k], k + 4); this.env.wind(at.x, at.z, b.wind); this.spawn(b, at.x, at.z, b.wind.from + (rnd() < 0.5 ? 1.6 : -1.6));
      this.cruisers.push(new Cruiser(b, cfg.env.seed + k, roads)); (this.cruisers[this.cruisers.length - 1] as Cruiser).by = this.player; if (this.settling) yield* this.view.ready(b.id);
    }
  }
  private barrels() { for (const t of TREASURES) { const m = this.view.world.treasures.get(t.id); if (m) m.visible = !this.profile.found.includes(t.id); } }
  /** Yachts on passage up and down the channel, some way off to either side of the player. */
  private *locals(rnd: () => number, n: number, names: string[], paint: string[]): Steps {
    const track = new Track(ROUTES[0]), ids = (['comfortina39', 'j70', 'dragon', 'comfortina39', 'j70', 'dragon'] as BoatId[]).slice(0, n), [at] = track.find(this.player.x, this.player.z), taken: number[] = [];
    for (const [k, id] of ids.entries()) {
      const b = new BoatSim(`c${k}`, id), ahead = k % 2 ? 1 : -1, s = clamp(at + ahead * (330 + k * 260 + rnd() * 220), 80, track.length - 80), dir = (rnd() < 0.75 ? -ahead : ahead) as 1 | -1, [x, z, hx, hz] = track.point(this.aside(track, s, dir, 10, 3.5, ahead, taken), dir, 10); this.enter(b, noUpgrades(), paint[k % paint.length], names[k], k + 4); this.spawn(b, x, z, vecBearing(hx, hz)); this.cruisers.push(new Passage(b, track, dir, CROSSINGS, rnd)); if (this.settling) yield* this.view.ready(b.id);
    }
    for (const [k, kind] of (LOCAL[this.env.map.region] ?? []).entries()) { const ahead = k % 2 ? -1 : 1; const s = at + ahead * (240 + k * 330 + rnd() * 200), dir = (rnd() < 0.7 ? -ahead : ahead) as 1 | -1; this.afloat.push(new Workboat(kind, track, this.aside(track, s, dir, 13, WORKBOATS[kind].speed, ahead, taken), dir, CROSSINGS, k + this.cfg.env.seed)); }
    // Rowers and paddlers go out by day while the wind is light.
    if (this.env.map.region === 'schlei' && this.env.now.wind < 7 && this.env.hour > 8 && this.env.hour < 20) for (const [k, o] of OUTINGS.entries()) { const t = new Track(o.l.map(([x, z]) => [x, z, 20, 3])); const s = 80 + rnd() * (t.length - 160), dir = rnd() < 0.5 ? 1 : -1; this.afloat.push(new Workboat(o.kind, t, this.aside(t, s, dir, 4, WORKBOATS[o.kind].speed, 1), dir, null, k, true)); }
  }
  private entry(m: Member, i: StartInfo) { return { id: m.id, name: m.name, boat: i.boat ?? m.boat, up: i.oneDesign ? noUpgrades() : m.up, color: m.color }; }
  private aiUpgrades(c: SessionConfig): Upgrades { const u = noUpgrades(); if (c.skill === 'club') return u; for (const k of Object.keys(u) as (keyof Upgrades)[]) u[k] = Math.max(0, Math.round(c.upgrades[k] * (c.skill === 'olympic' ? 1 : 0.6))); return u; }
  enter(b: BoatSim, up: Upgrades, color: string, name: string, i: number) {
    this.boats.push(b); this.names.set(b.id, name);
    let n = 0; for (const c of name) n = (n * 31 + c.charCodeAt(0)) % 900;
    this.view.addBoat(b, up, livery(color, b.spec.id, String(100 + n + i)));
  }
  /** Water the racing seaplane starts over: whoever else is put on the water does not begin there. */
  private lane: Runway | null = null;
  /** Metres along a line where somebody can begin and go on for a minute without getting into the lane, as near to `s` as possible; `ahead`: where to look first. */
  private aside(l: Track, s: number, dir: number, off: number, v: number, ahead: number, taken: number[] = []): number {
    const R = this.lane; if (!R) return s; const free = (q: number) => q >= 80 && q <= l.length - 80 && !taken.some((u) => Math.abs(u - q) < 160) && [0, 20, 40, 60].every((t) => { const [x, z] = l.point(q + dir * v * t, dir as 1 | -1, off); return beside(R, LONG_RUN, x, z, 45); });
    for (let i = 0; i < 120; i++) for (const w of [ahead, -ahead]) if (free(s + w * i * 50)) { taken.push(s + w * i * 50); return s + w * i * 50; } return s;
  }
  private spawn(b: BoatSim, x: number, z: number, h: number) { if (WHEELS(b.spec.id)) b.c.engine = this.cfg.mode === 'show' ? ENGINE.stopped : ENGINE.runs; this.env.wind(x, z, b.wind); b.place(x, z, h, b.spec.engine ? 0 : b.spec.square ? 3 : Math.sqrt(b.spec.hull.lwl) * 0.7); if (!WHEELS(b.spec.id)) b.y += this.env.waves.height(x, z, map.shelterAt(x, z), 1); }
  /** Heading closest to `h` that the boat can actually sail. */
  private reach(h: number) { if (this.player.spec.engine) return h; const w = this.env.meanFrom, r = wrap(w - h); return Math.abs(r) < 70 * DEG ? w - (Math.sign(r) || 1) * 70 * DEG : h; }

  get t() { return this.env.t; }
  /** Where the arrow points: the player's own waypoint, or else what a mission asks for. */
  get target() { return this.waypoint ?? this.deals?.next.at ?? this.offing?.mark ?? null; }
  get raceT() { return this.race ? this.env.t - this.race.cfg.countdown : 0; }

  // ------------------------------------------------------------ from one region to the next
  get bound() { return this.offing?.bound ?? null; }
  /** Choose a coast to sail for, or none; the reason when that cannot be. */
  sailFor(id: RegionId | null): string | null { return this.offing ? this.offing.sailFor(id) : id ? tr('A race stays in its own waters') : null; }
  position() { return toEarth(REGION.id, this.player.x, this.player.z); }
  /** Why nobody here may leave these waters. Whoever only waits in the lobby holds nobody back. */
  stays(): string { const at = this.cfg.info, old = this.cfg.room?.members.find((m) => !m.sea && (!at || at.entries.some((e) => e.id === m.id) || at.ships?.some((s) => s.crew.includes(m.id)))); return old ? tr('{name} has an older version without the open sea, so this room stays in these waters', { name: old.name }) : ''; }
  /** The sea with everything on it slides over the ground. */
  slide(dx: number, dz: number) { this.env.slide(dx, dz); for (const b of this.boats) if (b === this.player || this.remote.has(b.id) || this.cfg.info) b.shift(dx, dz); this.company?.follow.shift(dx, dz); this.view.shift(dx, dz); }
  /** Another region takes the place of this one, out in the haze between them; without a parcel the same one, seen from beyond a pole. */
  passOver(p: Parcel | null, mid: Point, turned: boolean) {
    const { env, view } = this, going = this.boats.filter((b) => b === this.player || !!this.cfg.info); this.todo = null; this.waypoint = null; if (p) view.hoard();
    for (const b of this.boats.slice()) if (!going.includes(b)) this.drop(b.id); this.cruisers.length = this.afloat.length = this.movers.length = 0; this.dock?.ties.clear();
    if (p) { map = adopt(p.plan); mapWind = p.windFrom; setRegion(p.id); if (p.ice) layIce(p.id, p.ice); } env.enter(map, mid, turned);
    for (const b of going) if (turned) b.about(mid.x, mid.z); else b.shift(-mid.x, -mid.z); if (turned) { this.company?.follow.forget(); view.wake.clear(); view.wildlife.reset(); view.cut(); } else { this.company?.follow.shift(-mid.x, -mid.z); view.shift(-mid.x, -mid.z); } if (!p) return;
    openCrossings(p.id); setAfloat(this.afloat); openIce(env.cfg.seed, env.cfg.windFrom); this.buoys = SEAMARKS; this.roads = null; this.atHarbour = ''; this.warned = false; this.fallen.length = 0;
    this.traffic = new Traffic(env.cfg.seed, undefined, p.ships); this.passer = this.cfg.room ? null : new Ship('sea', (['feeder', 'coaster', 'feeder', 'yacht'] as const)[Math.floor(Math.random() * 4)], Math.floor(Math.random() * 3)); if (this.passer) this.traffic.ships.push(this.passer); env.wash = this.traffic.wash; this.sports = null; view.setTraffic(this.traffic, null); view.passOver(env); this.todo = this.settleIn();
  }
  /** The one ship that keeps no timetable: she passes out at sea, for whoever is alone. */
  passer: Ship | null = null;
  get units() { return this.profile.settings.units; }
  arrive(id: RegionId, from: RegionId) { this.sound.good(); this.toast(tr('{place}: you are in its waters now', { place: tr(REGION.name) }), 'good'); this.onArrive(id, from); }
  /** Under way at sea: whatever is new comes piece by piece. */
  get settling() { return !!this.todo; }
  /** What comes into the new region while the player is still far off, a piece for every picture. */
  private todo: Steps | null = null;
  private *settleIn(): Steps {
    const chart = plot(this.env.map); chart.next(); while (!this.view.built) yield; this.barrels(); yield* chart; yield; this.sports = new Watersports(this.env.cfg.seed); this.view.setBeach(this.sports); yield; this.course(); yield;
    if (!this.cfg.info) yield* this.fleet({ x: this.player.x, z: this.player.z });
    // Time for the photos of people and decks that are still on their way.
    for (let i = 0; i < 240; i++) yield; this.view.spill();
  }

  frame(dt: number) {
    const net = this.cfg.room && this.cfg.info;
    let step = this.paused && !net ? 0 : Math.min(dt, 0.1) * this.speed;
    if (net) {
      // Everyone runs on the host's clock; slew small errors, jump large ones.
      const target = (this.cfg.room!.now() - this.cfg.info!.at) / 1000, err = target - (this.env.t + this.acc);
      if (Math.abs(err) > 0.6) { this.env.setTime(Math.max(0, target)); this.acc = 0; step = 0; } else step = clamp(dt + err * 0.1, 0, 0.12);
    } else if (this.meet && !this.paused) {
      const target = this.meet.net.time, err = target - (this.env.t + this.acc); if (Math.abs(err) > 0.6) { this.meet.leap(target); this.acc = 0; step = 0; } else step = clamp(dt + err * 0.1, 0, 0.12);
    }
    this.acc += step; if (this.offing) { edge.open = !this.stays(); if (step > 0 || this.cfg.room) this.offing.update(step); if (this.offing.brought()) this.gather(); if (this.todo?.next().done) this.todo = null; }
    while (this.acc >= DT) { this.acc -= DT; this.fixed(); }
    if (net) this.network(step); this.deals?.frame(dt); this.meet?.frame(dt);
    for (const b of this.boats) this.effects(b);
    this.messages(); this.advise(dt); if (!flying(this.player) && !WHEELS(this.player.spec.id) && this.sounder.update(this.player, step) && this.cfg.mode !== 'show') this.sound.shoal(); if (this.company || this.others.size) this.cast(dt);
    const tgt = this.race && this.me && this.me.finish === null ? this.race.target(this.me) : this.target;
    this.navigate(dt);
    this.view.draw(this.env, this.boats, this.player, dt, this.env.t + this.acc, tgt, !!this.me && (!this.me.started || this.me.leg >= this.race!.course.legs.length) && this.me.finish === null, this.tutor || this.profile.settings.guide ? this.guide : null, !!this.tutor?.lesson);
    const cam = this.view.camera, e = cam.matrixWorld.elements; Object.assign(this.sound.ear, { x: cam.position.x, z: cam.position.z, az: Math.atan2(-e[8], e[10]) });
    this.sound.update(this.player, this.env, this.env.t); if (this.cfg.mode !== 'show') this.motors.update(this.paused && !net ? [] : this.boats, (b) => !!this.dock?.ties.has(b.id)); this.nature(); if (this.traffic && this.sports) this.heard.update(this.traffic, this.sports);
  }

  /** Taken along by the host from far astern: alongside again. */
  private gather() {
    const p = this.player, R = this.cfg.room!, lead = this.boats.find((b) => b.id === (shipOf(R.ships, R.members[0]?.id ?? '')?.id ?? R.members[0]?.id)); if (this.company && !this.company.owner) return; if (!lead || lead === p || Math.hypot(lead.x - p.x, lead.z - p.z) < 2500) return;
    const h = lead.heading, i = Math.max(1, R.members.findIndex((m) => m.id === R.me.id)), side = i % 2 ? 1 : -1, d = 60 + 30 * i, x = lead.x + Math.cos(h) * d * side, z = lead.z + Math.sin(h) * d * side, up = flying(p) ? p.y : 0;
    if (up) p.shift(x - p.x, z - p.z); else this.spawn(p, x, z, this.reach(h)); this.hold = null; this.view.cut(); this.toast(tr('The room has sailed on to {place}: you were brought alongside', { place: tr(REGION.name) }));
  }
  private navigate(dt: number) {
    if (!this.race || !this.me || this.me.finish !== null) { this.guide = null; this.tutor?.update(this.env.t, 0, 1); return; }
    const p = this.player, from = Number.isNaN(this.windFrom) ? p.wind.from : this.windFrom;
    // Plan on the wind of the last quarter minute: a way that jumps with every gust cannot be followed.
    this.windFrom = from + wrap(p.wind.from - from) * Math.min(1, dt / 12);
    if (Math.abs(p.twa) > p.spec.upTwa * 0.6 * DEG && Math.abs(p.twa) < 170 * DEG) this.board = Math.sign(p.twa);
    if (this.tutor) { this.tutor.update(this.env.t, this.windFrom, this.board); if (this.tutor.lesson) { this.guide = this.tutor.lesson.guide; return; } }
    if ((this.planClock -= dt) > 0 && this.guide) return;
    this.planClock = 0.2; this.guide = plan(this.race, this.me, this.windFrom, this.board);
  }

  private fixed() {
    const env = this.env, two = this.tick++ % 2 === 0, p = this.player;
    // Hand the boat over with the sails already set.
    if (this.tick === 30 && !p.c.autoTrim && p.sails.length) p.c.sheet = p.sails[0].pos = p.sails[0].auto ?? p.c.sheet;
    if (two) {
      env.setTime(env.t + DT * 2);
      env.shadowers = this.boats.filter((b) => !b.capsized && !b.spec.engine && !(this.meet && this.remote.has(b.id))).map((b) => { const v = Math.max(0.5, b.aws); return { id: b.id, x: b.x, z: b.z, h: b.spec.mast.height, wx: (b.wind.x - b.vx) / v, wz: (b.wind.z - b.vz) / v, power: 1 - 0.7 * b.sails[0].luff }; });
      if (this.traffic) this.commerce(this.traffic);
      if (this.company) this.company.tick(DT * 2, env.t); else if (this.hold !== null) { steerTo(p, this.hold); this.steer = p.c.steer; } else { p.c.steer = this.steer; if (this.flight) { p.c.stick = this.stick; p.c.pedals = this.pedals; } }
      if (this.race) {
        this.race.update(env.t - this.race.cfg.countdown); this.race.contacts();
        // Racers have met in there already; whoever watches is as solid, but nobody's fault.
        const all = this.boats, out = all.map((b) => !this.race!.racers.some((r) => r.boat === b)); for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (out[i] || out[j]) collide(all[i], all[j], !this.remote.has(all[i].id), !this.remote.has(all[j].id));
        for (const s of this.skippers) s.update(DT * 2);
      } else {
        // Whoever is out of sight comes back.
        const all = this.movers, down = this.boats.filter((b) => !flying(b)), gone = (q: Mover) => Math.hypot(q.x - p.x, q.z - p.z) > 2600 && (q.x - p.x) * q.vx + (q.z - p.z) * q.vz > 0; all.length = 0; all.push(...down, ...this.afloat);
        for (const c of this.cruisers) if (c instanceof Passage) { c.update(DT * 2, all); if (gone(c.b)) c.turn(); } else c.update(DT * 2, down, this.traffic);
        for (const w of this.afloat) if (!w.outing) { w.update(DT * 2, all); if (gone(w)) w.turn(); } else if (Math.abs(w.x - p.x) < 3000) w.update(DT * 2, all);
        for (let i = 0; i < down.length; i++) for (let j = i + 1; j < down.length; j++) if (!this.meet || !this.remote.has(down[i].id) && !this.remote.has(down[j].id)) collide(down[i], down[j], this.moves(down[i]), this.moves(down[j]));
        if (!flying(p)) this.meet?.fend(DT * 2); this.flight?.fixed(DT * 2); this.deals?.fixed(DT * 2); this.trial?.fixed(DT * 2);
      }
      this.dock?.update(DT * 2); if (CROSSINGS) this.cross(DT * 2);
      for (const b of this.boats) if (!this.remote.has(b.id) && (b === p || !this.cfg.info) && !flying(b) && bump(b, this.buoys)) b.events.push('knock');
      settle(this.buoys, DT * 2); if (ICE) this.floes(ICE);
      if (this.cfg.mode === 'show' && Math.hypot(p.x - this.mid.x, p.z - this.mid.z) > 700) { const w = this.cfg.env.windFrom, a = w - 100 * DEG, b = w + 100 * DEG, home = vecBearing(this.mid.x - p.x, this.mid.z - p.z); this.hold = Math.cos(a - home) > Math.cos(b - home) ? a : b; }
    }
    for (const b of this.boats) {
      const r = this.remote.get(b.id);
      if (this.deals?.moves(b, DT, two)) continue;
      if (r) { if (two) { this.dock?.heard(b, r.m); b.mirror(this.meet ? r.s : ashore(r.s, env), env.t - r.t, DT * 2, env); } }
      else if (b === p || !this.cfg.info) b.step(DT, env);
    }
    if (two && this.company && !this.company.owner) this.company.follow.record(p, env.t);
  }

  private crunch = 0;
  /** Ice stops whoever runs into it: a nudge at a walking pace, trouble at speed. */
  private floes(I: Ice) {
    I.setTime(this.env.t); I.settle(DT * 2); this.still -= DT * 2;
    if (this.still <= 0) { const q = this.player, k = I.thick(q.x, q.z); this.still = 0.35 + Math.random() * (k > 0.05 ? 0.9 : 0.6); if (k > 0.05) this.sound.floes(clamp(k * 1.3, 0.15, 1)); for (const c of colonies()) if (Math.hypot(c.x - q.x, c.z - q.z) < 420 && Math.random() < (c.kind === 'walrus' ? 0.2 : 0.35)) this.sound.animal(c.kind === 'walrus' ? 'walrus' : 'penguin', c.x + (Math.random() - 0.5) * 2 * c.r, c.z + (Math.random() - 0.5) * 2 * c.r); I.drift.fronts.forEach((f, i) => { const c = I.calved(i); if (c.age < 1.6 && this.fallen[i] !== c.q) { this.fallen[i] = c.q; const d = Math.hypot(f.x - q.x, f.z - q.z); if (d < 7000) this.sound.calving(d, c.size); } }); }
    this.crunch -= DT * 2; const p = this.player;
    if (!this.warned && !this.cfg.info && this.cfg.mode !== 'show' && !flying(p) && this.env.falling(p.x, p.z)[2] > 0.35) { this.warned = true; this.toast(tr('Cold air falls off the glacier: gusts ahead')); }
    for (const b of this.boats) {
      if (this.remote.has(b.id) || b !== p && this.cfg.info || flying(b) || b.capsized && b !== p) continue; const k = I.meet(b, DT * 2); if (!k || k.v < 0.25) continue; const air = FLIES(b.spec.id) && !WHEELS(b.spec.id) ? (b.engine as Aircraft) : null; if (air && k.v > 7 && !air.mishap) { air.crash('ice'); continue; }
      if (b !== p || this.crunch > 0) continue; this.crunch = k.v > 1 ? 1.2 : 0.7; this.sound.ice(clamp(k.v / 7, 0.06, 1), k.kind === FLOE || k.kind === GROWLER ? 0 : 1); if (k.v < 0.8) continue; this.view.jolt(clamp(k.v * 0.13, 0.1, 1)); if (k.v > 3) this.view.spray.burst(b.x + b.R[0] * b.spec.hull.loa * 0.4, b.waterY + 0.3, b.z + b.R[6] * b.spec.hull.loa * 0.4, 30, 2.5);
      if (this.t - this.iced > 9) { this.iced = this.t; this.toast(k.v > 4 ? tr('You hit the ice hard. Slow down among the floes.') : tr('You touched the ice'), 'bad'); }
    }
  }
  private iced = -99; private warned = false; private still = 0; private readonly fallen: number[] = [];

  /** Harbour whose waters the boat is in. */
  get harbour() { return this.atHarbour; }
  /** Knocked aside by other boats? Not those sailed elsewhere, nor one on her lines. */
  private moves(b: BoatSim) { return !this.remote.has(b.id) && !this.deals?.follows(b) && !this.dock?.ties.has(b.id); }
  /** Orders of the helmsman at a berth; on somebody else's boat the owner's device carries them out. */
  order(o: Order) { if (!this.dock || !this.may('steer')) return; this.hold = null; if (this.company && !this.company.owner) this.company.order(o); else this.dock.order(o); }

  /** Bridges and ferries: they work for whoever comes along, and are solid. */
  private cross(dt: number) {
    const X = CROSSINGS!, p = this.player, ties = this.dock?.ties; let all: Mover[] = this.race ? this.boats : this.movers; if (ties?.size) { const w = this.waiting; w.length = 0; for (const b of all) if (!(b instanceof BoatSim && ties.has(b.id))) w.push(b); all = w; } // No bridge opens for a boat on her lines.
    X.update(dt, all); this.hail -= dt;
    for (const b of this.boats) if (!this.remote.has(b.id) && (b === p || !this.cfg.info) && !flying(b)) {
      let hit: string = X.block(b); for (const w of this.afloat) if (w.block(b)) hit = WORKBOATS[w.kind].name; if (!hit || b !== p || this.t - this.knocked < 2.5) continue; this.knocked = this.t; this.sound.thump(0.7); this.view.jolt(0.3);
      this.toast(hit === 'ferry' ? tr('You ran into the ferry') : hit === 'pier' ? tr('You hit a bridge pier') : hit !== 'mast' ? tr('You ran into {boat}', { boat: tr(hit) }) : tr('Your mast is against the bridge. Back off and wait for green.'), 'bad');
    }
    if (this.hail > 0 || this.cfg.mode !== 'cruise' || this.dock?.tie || flying(p)) return; const q = X.ahead(p.x, p.z, p.vx, p.vz, 420); if (!q || airDraft(p.spec) < q.b.low) return;
    if (q.b.state === 'warn' || q.b.state === 'rise') { this.hail = 30; this.toast(tr('{name} opens for you: wait for green, then keep to the middle', { name: tr(q.b.name) })); } else if (q.b.state === 'open' && q.d < 200) { this.hail = 30; this.toast(tr('{name} is open: go through', { name: tr(q.b.name) }), 'good'); }
  }
  /** Ships move on, warn whoever is in their way, take his wind and run him down. */
  private commerce(T: Traffic) {
    const env = this.env, p = this.player, down = this.boats.filter((b) => !flying(b)); T.update(env.t, env.meanFrom, p.x, p.z, down); T.shadows(env, p.x, p.z); this.sports?.update(env, 2 * DT, down); this.sports?.wakes(T.wash, p.x, p.z);
    // Her own waves start behind her, so that they rock everybody but herself.
    for (const b of down) if (b.engine && b.stw > 2) { const v = b.stw, d = 2.2 * b.spec.hull.loa; const big = b.spec.hull.loa / 6.3; T.wash.add(b.x - b.R[0] * d, b.z - b.R[6] * d, b.R[0], b.R[6], v, (0.16 - 0.07 * b.engine.plane) * (big > 1 ? 1 + (big - 1) * 0.9 : big), 2.6 * big ** 0.8, -b.wy / v, b.spec.hull.loa * 2, 0.5); }
    for (const b of down) { if (this.remote.has(b.id) || b !== p && this.cfg.info) continue; const hit = T.strike(b); if (hit > 0.5 && b === p && this.t - this.struck > 4) { this.struck = this.t; this.sound.thump(Math.min(1, 0.4 + hit * 0.15)); this.view.jolt(Math.min(1, 0.2 + hit * 0.12)); this.toast(tr('You were hit by a ship'), 'bad'); } }
  }

  private legClock = 0; private said = '';
  private network(dt: number) {
    if (this.race) for (const r of this.race.racers) { const q = this.remote.get(r.id)?.race; if (q) { r.leg = q[0]; r.finish = q[1]; r.penalty = q[2]; r.started = !!q[3]; } }
    this.sendClock -= dt;
    if (this.sendClock > 0) return;
    const co = this.company, crowd = co && !co.alone; this.sendClock = crowd ? 1 / 20 : 1 / 12; if (co && !co.owner) { this.cfg.room!.crew(this.player.id, co.input()); return; }
    const m = this.me; if (this.offing && this.cfg.room!.host && !this.stays() && (this.legClock -= 1) <= 0) { const q = this.offing.report(), say = JSON.stringify([q.r, q.to, q.o, q.v, q.n]); this.legClock = q.n > 1 ? 4 : 12; if (say !== this.said || q.n > 1) { this.said = say; this.cfg.room!.tellLeg(q); } }
    this.cfg.room!.send([{ id: this.player.id, t: Math.round(this.env.t * 1000) / 1000, s: afloat(this.player.pack(), this.env), ...(this.dock?.code !== undefined ? { m: this.dock.code } : {}), ...(co ? { d: co.report() } : {}), ...(m ? { race: [m.leg, m.finish, m.penalty, m.started ? 1 : 0] as BoatState['race'] } : {}) }]);
  }
  drop(id: string) {
    // The boat of somebody who has left sails on with whoever is still on board.
    if (this.cfg.room?.ships.some((s) => s.id === id)) return;
    this.others.delete(id); this.dock?.drop(id); this.deals?.gone(id); const i = this.boats.findIndex((b) => b.id === id); if (i < 0) return;
    this.boats.splice(i, 1); this.view.removeBoat(id); this.remote.delete(id);
    if (this.race) { const k = this.race.racers.findIndex((r) => r.id === id); if (k >= 0) this.race.racers.splice(k, 1); }
  }

  // ------------------------------------------------------------ company on board
  /** May this player work a control just now? Alone at the helm, everything. */
  may(c: Ctl) { return !this.company || this.company.may(c); }
  /** Can people get up and walk about here? */
  get walkable() { return this.cfg.mode === 'cruise' && stationsOf(this.player.spec.id).length > 1 && this.player.spec.hull.loa > 6 && !this.flight; }
  get stations() { return stationsOf(this.player.spec.id); }
  /** Leaves the wheel of a boat sailed alone. */
  roam() { if (this.company || !this.walkable) return; const id = this.cfg.room?.me.id ?? 'me'; this.muster({ owner: id, crew: [id] }); this.company!.leave(); }
  private muster(ship: { owner: string; crew: string[] }) {
    const c = this.company = new Company(this.player, this, this.cfg.room?.me.id ?? 'me', ship, this.env.t); c.say = (s) => this.toast(s); c.onOrder = (o) => this.dock?.order(o as Order);
    if (!c.alone) { const at = c.station; if (at) this.toast(c.watch.job(c.me.id) === 'helm' ? tr('You steer. {crew}.', { crew: c.mates.filter((m) => m !== c.me && m.at?.job !== 'free').map((m) => tr('{who}: {place}', { who: this.person(m.id), place: m.at ? low(tr(m.at.name)) : tr('on deck') })).join(', ') }) : tr('You have the {place}. {who} steers.', { place: low(tr(at.name)), who: this.person(c.watch.who('steer')[0] ?? ship.owner) })); }
  }
  /** Best speeds of everybody in the room, by name; null without a room. */
  get friends() { const R = this.cfg.room; return R ? R.best.map((q) => ({ ...q, name: this.person(q.id) })) : null; }
  person(id: string) { return this.cfg.room?.members.find((m) => m.id === id)?.name ?? tr('Somebody'); }
  /** Back at the helm and alone: nothing of all this is needed any more. */
  private settle() { const c = this.company; if (c?.alone && c.owner && c.station?.job === 'helm' && c.me.gait === 2 && !this.cfg.room?.ships.some((s) => s.id === this.player.id && s.crew.length > 1)) { c.end(); this.company = null; } }
  private nameShips() { for (const s of this.cfg.room?.ships ?? []) if (this.names.has(s.id)) this.names.set(s.id, s.crew.map((c) => this.person(c)).join(', ')); }
  /** Boats have changed hands, or lost their last sailor. */
  private ships() {
    const list = this.cfg.room!.ships; this.nameShips();
    for (const b of this.boats.slice()) if (this.cfg.info?.ships && !list.some((s) => s.id === b.id) && b !== this.player) this.drop(b.id);
    const s = list.find((q) => q.id === this.player.id); if (s && this.company) { this.company.crew(s); }
  }
  private onDeck(b: BoatState) {
    const boat = this.boats.find((q) => q.id === b.id); if (!boat) return; if (!b.d) { if (this.others.delete(b.id)) this.view.cast(boat, null); return; }
    let l = this.others.get(b.id); if (!l) this.others.set(b.id, l = []); const st = stationsOf(boat.spec.id), rows = b.d.p as Row[];
    for (const r of rows) { let m = l.find((q) => q.id === r[0]); if (!m) l.push(m = new Mate(r[0])); m.at = st.find((q) => q.id === r[1]) ?? null; const H = boat.spec.hull; m.aim([clamp(r[4], -H.loa / 2, H.loa / 2), clamp(r[5], -H.beam, H.beam), r[6], r[7], r[8]]); if (H.loa < 6) m.hike = clamp(r[5], -1, 1); }
    for (let i = l.length; i--;) if (!rows.some((r) => r[0] === l![i].id)) l.splice(i, 1);
  }
  private cast(dt: number) { this.settle(); const c = this.company; this.view.cast(this.player, c?.mates ?? null, c?.me, c?.walker.deck.floor(c.me.x, c.me.z)); for (const b of this.boats) { const l = this.others.get(b.id); if (!l) continue; for (const m of l) m.ease(dt); this.view.cast(b, l); } }

  private effects(b: BoatSim) {
    const mine = b === this.player, near = Math.hypot(b.x - this.player.x, b.z - this.player.z) < 60;
    for (const e of b.events.splice(0)) {
      if (!near) continue;
      if (e === 'gybe') { this.sound.whoosh(); if (mine) this.view.jolt(Math.min(0.8, b.aws * 0.05)); }
      if (e === 'crash') { const E = b.engine as Aircraft; this.sound.thump(1); if (b.waterY > b.y - 6) { this.sound.splash(1.6); this.view.spray.burst(b.x, b.waterY + 0.3, b.z, 80, 4.5); } if (mine) { this.view.jolt(1); if (E.mishap) this.toast(tr(MISHAPS[E.mishap]), 'bad'); if (this.may('steer')) this.hold = null; } continue; }
      if (e === 'capsize') { this.sound.splash(1.4); this.view.spray.burst(b.x, b.waterY + 0.3, b.z, 60, 3.2); this.view.wake.splash(b.x, b.z, 3); if (mine) { this.toast(tr('Capsized'), 'bad'); if (this.may('steer')) this.hold = null; } }
      if (e === 'righted' && mine) { this.toast(b.spec.engine ? tr('Back up') : tr('Back up. Take the helm and sheet in gently.'), 'good'); this.sound.splash(0.6); }
      if (e === 'knock' && this.t - this.knocked > 1.5) { this.knocked = this.t; this.sound.thump(mine ? 0.7 : 0.3); if (mine) { this.view.jolt(0.3); this.toast(tr('You hit a buoy'), 'bad'); } }
      if (e === 'ground' && mine) { this.sound.thump(1); this.view.jolt(0.7); this.toast(b.spec.engine ? tr('You hit the bottom. Use the engine astern.') : b.spec.board.type === 'fixed' ? tr('Aground. Ease sheets and use the engine astern.') : b.spec.board.travel ? tr('Touching bottom. Raise the board.') : tr('Touching bottom. Turn for deep water.'), 'bad'); }
    }
  }

  /** Calls and blows go to the ears. */
  private nature() { for (const e of this.view.wildlife.events.splice(0)) this.sound.animal(e.kind, e.x, e.z, e.size); }
  private messages() {
    const r = this.race;
    if (r && this.me) {
      for (const m of r.msgs.splice(0)) if (m.to === this.me.id) { this.toast(m.text, m.kind); if (m.kind === 'bad') this.sound.bad(); else if (m.kind === 'good') this.sound.good(); }
      const t = this.raceT, s = Math.ceil(-t);
      if (s !== this.lastCount) { if (s === 0 && this.lastCount === 1) this.sound.horn(); else if (s > 0 && (s <= 5 || s === 10 || s === 30)) this.sound.beep(s === 1); this.lastCount = s; }
      if (this.me.finish !== null && !this.over) { this.over = true; this.sound.horn(); this.onFinish(); }
      return;
    }
    if (this.cfg.mode !== 'cruise') return;
    this.seen += 1; if (this.seen % 12) return;
    const p = this.player, P = this.profile, up = flying(p); this.flight?.look(); this.deals?.look();
    if (this.waypoint && Math.hypot(this.waypoint.x - p.x, this.waypoint.z - p.z) < (up ? 150 : p.spec.hull.loa + 30)) { const own = this.trial?.leads(this.waypoint); this.waypoint = null; if (!own) { this.toast(tr('Waypoint reached'), 'good'); this.sound.good(); } }
    if (!up) for (const q of TREASURES) if (!P.found.includes(q.id) && Math.hypot(q.x - p.x, q.z - p.z) < p.spec.hull.loa * 0.55 + 4) { P.found.push(q.id); this.barrels(); this.sound.good(); this.view.spray.burst(q.x, 0.6, q.z, 24, 2); this.onReward(q.value, tr('Barrel recovered')); }
    for (const l of LIGHTHOUSES) if (!P.visited.includes(l.name) && Math.hypot(l.x - p.x, l.z - p.z) < (p.spec.square ? 450 : up ? 320 : 170) && (!up || p.y < 260)) { P.visited.push(l.name); this.sound.good(); this.onReward(250, l.name); }
    if (WHEELS(p.spec.id)) { const [f] = nearest(p.x, p.z), at = !up && p.sog < 1 && (p.engine as Glider).ready ? fieldName(f, this.env.map.region) : '', key = `${f.name} airfield`; if (at !== this.atHarbour) { this.atHarbour = at; if (at && !P.visited.includes(key)) { P.visited.push(key); if (this.landed) { this.sound.good(); this.onReward(200, at); } } } this.landed ||= up; return; }
    let at = '';
    // A ship calls by lying in the roads; the boats do the rest.
    if (p.spec.square) this.roads ??= HARBOURS.map(roads);
    if (!up) HARBOURS.forEach((h, i) => { const q = this.roads?.[i], wide = HALF_X > WORLD_HALF; if (q && wide && Math.hypot(q.x - h.x, q.z - h.z) > 3000) return; const x = q?.x ?? h.x + Math.sin(h.dir) * 42, z = q?.z ?? h.z - Math.cos(h.dir) * 42; if (Math.hypot(x - p.x, z - p.z) < (q || this.flight ? 180 : 75)) at = h.name; else if (wide && !q) { const b = berth(h, 0, p.draft); if (Math.hypot(b.x - p.x, b.z - p.z) < (this.flight ? 180 : 75)) at = h.name; } });
    at = this.dock?.harbour || at; if (at !== this.atHarbour) { this.atHarbour = at; this.onHarbour(at); if (at && !P.visited.includes(at)) { P.visited.push(at); this.sound.good(); this.onReward(200, at); } }
  }

  /** One line of advice for whatever is going wrong right now. */
  private advise(dt: number) {
    this.coachClock -= dt; if (this.coachClock > 0) return; this.coachClock = 0.7;
    const b = this.player, twa = Math.abs(b.twa) / DEG, heel = Math.abs(b.heel) / DEG, main = b.sails[0], dinghy = b.spec.board.type === 'daggerboard', lifts = b.spec.board.travel > 0, al = Math.abs(main?.alpha ?? 0) / DEG, off = main ? main.pos - (main.auto ?? main.pos) : 0;
    if (this.flight && WHEELS(b.spec.id)) { this.coach = this.flight.advise(false); return; }
    if (this.flight) { this.coach = this.dock?.tie || (this.dock && this.dock.offer >= 0 && b.c.motor < 0.05) ? '' : this.dock?.hint && !flying(b) && b.sog < 4 ? (this.dock.hint === 'fast' ? tr('Slow down to make fast') : tr('Lie parallel to the quay to make fast')) : this.flight.advise(!flying(b) && !!this.traffic?.threat(b)); return; }
    if (b.engine) { this.coach = this.drive(b, b.engine); return; }
    let s = '';
    const fl = b.spec.flight;
    if (b.capsized) s = '';
    else if (this.dock?.tie) s = '';
    else if (b.aground) s = fl ? tr('Aground: turn for deep water') : b.spec.board.type === 'fixed' ? tr('Aground: engine astern, or heel her to lift the keel') : tr('Aground: raise the board and turn for deep water');
    else if (this.dock?.hint) s = b.spec.square ? tr('Take the way off her to drop anchor') : this.dock.hint === 'fast' ? tr('Slow down to make fast') : tr('Lie parallel to the quay to make fast');
    else if (b.stow) s = '';
    else if (this.traffic?.threat(b)) s = tr('A ship is coming straight at you: get out of the fairway');
    else if (b.spec.square && twa < 45 && b.stw < 1) s = b.stw < -0.15 ? tr('In irons and going astern: put the helm over the other way') : tr('In irons: hold the helm over, the fore yards push her head off');
    else if (b.spec.square && twa < 58 && b.stw < 2.5) s = tr('Too close to the wind for a square rig: bear away');
    else if (twa < 36 && b.stw < 0.7) s = tr('In irons: ease the sheet and hold the helm over until she falls off');
    else if (fl && b.foiling < 0.5 && b.tws * KN < 7) s = tr('Not enough wind to fly here: look for a darker patch of water');
    else if (fl && b.foiling < 0.5 && twa < 65) s = tr('Bear away across the wind to build speed for take-off');
    else if (fl && b.foiling < 0.5 && twa > 125) s = tr('Head up across the wind to build speed for take-off');
    else if (b.kiteUp > 0.5 && b.rudderStall > 0.5 && heel > b.spec.heelTarget) s = tr('Rounding up: ease everything and bear away');
    else if (heel > b.spec.heelTarget + (fl ? 24 : dinghy ? 14 : 9)) s = b.spec.square && b.spec.reefs > b.c.reef ? tr('Overpowered: take in sail') : dinghy ? tr('Too much heel: ease the sheet, hike, or head up') : b.spec.reefs > b.c.reef ? tr('Overpowered: ease, flatten, or take in a reef') : tr('Overpowered: ease the sheets');
    else if (lifts && Math.abs(b.leeway) > 14 * DEG && b.board > 0.4 && twa < 100) s = tr('Sliding sideways: put the board down');
    else if (!b.c.autoTrim && main.luff > 0.6 && twa > 32 && off > 0.06) s = tr('Sail is luffing: sheet in');
    else if (!b.c.autoTrim && al > 32 && off < -0.12 && twa < 150) s = tr('Sail is stalled: ease the sheet');
    else if (twa > 135 && dinghy && lifts && b.board < 0.2 && b.stw > 1) s = tr('Running: raise the board to cut drag');
    else if (b.spec.kite && b.kiteUp < 0.05 && !b.c.kite && twa > 110 && twa < (b.spec.kite.pole ? 176 : 165) && b.tws < 10 && b.stw > 1) s = b.spec.kite.pole ? tr('Good angle for the spinnaker') : tr('Good angle for the gennaker');
    this.coach = s;
  }

  /** The same for motor boats, where everything hangs on the lever. */
  private drive(b: BoatSim, E: Motor): string {
    const kn = b.stw * KN, kind = b.spec.engine!.drive, plane = kindOf(b.spec).planes;
    if (b.capsized) return '';
    if (this.dock?.tie) return '';
    if (b.aground) return tr('Aground: pull the lever back and go off the way you came');
    if (this.traffic?.threat(b)) return tr('A ship is coming straight at you: get out of the fairway');
    if (this.dock?.hint) return this.dock.hint === 'fast' ? tr('Slow down to make fast') : tr('Lie parallel to the quay to make fast');
    if (this.me?.penalty) return kn > 16 && kind !== 'shafts' ? tr('Slow down for the penalty turn: she turns tighter') : '';
    if ((this.dock ? this.dock.offer < 0 : !!this.me && !this.me.started && this.raceT > -10) && b.c.motor === 0 && Math.abs(kn) < 1) return tr('Push the throttle forward to move off');
    if (E.slam > (kind === 'jet' ? 7 : 5) && kn > (kind === 'jet' ? 34 : 22)) return tr('She slams hard: slow down for these waves');
    if (kind === 'jet') return kn > 9 && Math.abs(b.c.steer) > 0.5 && b.c.motor < 0.15 ? tr('No throttle, no steering: give her some to turn') : '';
    if (E.vent > 0.6 && kn > 5) return tr('The propeller is drawing air: straighten up or ease the throttle');
    if (kn > plane - 5 && kn < plane && b.pitch > 4 * DEG && b.c.motor > 0.3) return tr('More throttle brings the bow down and gets her planing');
    return '';
  }

  results(): { name: string; time: number | null; me: boolean; id: string }[] {
    return this.race ? this.race.ranking().map((r) => ({ name: r.name, time: r.finish, me: r === this.me, id: r.id })) : [];
  }
  /** Metres to another player's boat. */
  apart(id: string) { id = this.cfg.room?.ships.length ? shipOf(this.cfg.room.ships, id)?.id ?? id : id; const b = this.boats.find((q) => q.id === id); return b && this.cfg.room ? Math.hypot(b.x - this.player.x, b.z - this.player.z) : null; }
  /** AI boats keep racing after the player finishes; estimate nothing, just stop caring. */
  get place() { return this.race && this.me ? this.race.ranking().indexOf(this.me) + 1 : 0; }
  /** Races with the trainer are practice: they pay nothing. */
  reward() { if (!this.race || !this.me || this.tutor) return 0; const n = this.race.racers.length, p = this.place; const k = this.cfg.info ? 1.5 : { club: 0.7, national: 1, olympic: 1.7 }[this.cfg.skill ?? 'national']; return Math.round(((n - p + 1) * 90 + (p === 1 ? 160 : 0)) * k * this.race.cfg.laps / 10) * 10; }
  dispose() { this.offing?.dispose(); edge.open = false; this.deals?.dispose(); this.motors.dispose(); this.tutor?.dispose(); this.meet?.dispose(); if (this.cfg.room) this.cfg.room.onStates = this.cfg.room.onShips = this.cfg.room.onCrew = this.cfg.room.onLeg = () => {}; this.view.setCourse(null); this.view.setTraffic(null, null); this.view.setDock(null); this.view.setDeals(null); this.heard.dispose(); }
}
export { SKILLS };
