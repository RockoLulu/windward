import type { Controls } from '../sim/boat.ts';
import { txt } from '../ui/lang.ts';
import { FLIES, type BoatId, type BoatSpec } from '../sim/boats.ts';
import { clamp } from '../sim/math.ts';
import { SKI, YACHT } from '../sim/motorHulls.ts';
import { GLIDER } from '../sim/gliderShape.ts';
import { PLANE } from '../sim/seaplaneShape.ts';
import { RACER } from '../sim/racerShape.ts';
import { STEP_IN } from '../sim/righting.ts';

/** Who does what on board. Pure rules, no rendering and no network: the owner's device keeps the only copy that counts. */
export type Job = 'helm' | 'main' | 'head' | 'pit' | 'rail' | 'free';
/** How the body is placed. `role` leaves it to the crew's own poses, `n` says as which of them. */
export type Stance = 'role' | 'wheel' | 'trench' | 'winch' | 'grind' | 'haul' | 'sheet' | 'sit' | 'rail' | 'stand';
export interface Station {
  id: string; job: Job; name: string; stance: Stance; x: number; z: number;
  /** Changes sides with the wind: 1 to leeward, -1 to windward. `z` is then the distance from the middle. */
  lee?: 1 | -1;
  /** What the hands work on, for a winch; z on the same terms. */
  at?: [x: number, z: number];
  /** Height of that above the deck. */
  up?: number;
  /** Way the body faces, radians from the bow, positive to starboard. */
  face?: number; n?: number;
}
const HEAD = txt('Headsail and gennaker'), rail = (id: string, name: string, x: number, z: number): Station => ({ id, job: 'rail', name, stance: 'rail', x, z, lee: -1 }), free = (id: string, name: string, stance: Stance, x: number, z: number, o: Partial<Station> = {}): Station => ({ id, job: 'free', name, stance, x, z, ...o });

const STATIONS: Record<BoatId, Station[]> = {
  laser: [{ id: 'helm', job: 'helm', name: txt('Helm'), stance: 'role', n: 0, x: -0.35, z: 0.5, lee: -1 }],
  moth: [{ id: 'helm', job: 'helm', name: txt('Helm'), stance: 'role', n: 0, x: -0.45, z: 0.8, lee: -1 }],
  skiff49: [{ id: 'helm', job: 'helm', name: txt('Helm'), stance: 'role', n: 0, x: -0.85, z: 1.2, lee: -1 }, { id: 'main', job: 'main', name: txt('Sheets'), stance: 'role', n: 1, x: -0.05, z: 1.2, lee: -1 }],
  j70: [
    { id: 'helm', job: 'helm', name: txt('Helm'), stance: 'role', n: 0, x: -1.8, z: 0.94, lee: -1 }, { id: 'main', job: 'main', name: txt('Mainsheet'), stance: 'sheet', x: -1.12, z: 0.86, lee: -1 }, { id: 'head', job: 'head', name: HEAD, stance: 'sheet', x: -0.45, z: 0.88, lee: -1 },
    { id: 'pit', job: 'pit', name: txt('Keel and reef'), stance: 'winch', x: -0.72, z: 0, at: [-0.2, 0.18] }, rail('rail', txt('Rail'), 0.25, 0.98), free('bow', txt('Bow'), 'stand', 2.55, 0.12, { lee: -1 }), free('mast', txt('Mast'), 'stand', 0.72, 0.34, { lee: -1 }), free('cockpit', txt('Cockpit'), 'sit', -1.5, 0.78, { lee: 1 })],
  comfortina39: [
    { id: 'helm', job: 'helm', name: txt('Helm'), stance: 'wheel', x: -4.22, z: 0 }, { id: 'main', job: 'main', name: txt('Mainsheet'), stance: 'winch', x: -2.42, z: -0.43, at: [-1.72, -0.62] }, { id: 'head', job: 'head', name: HEAD, stance: 'winch', x: -2.98, z: 0.42, lee: 1, at: [-2.65, 1.37], face: 1.2 },
    { id: 'pit', job: 'pit', name: txt('Reefs and halyards'), stance: 'winch', x: -2.42, z: 0.43, at: [-1.72, 0.62] }, rail('rail1', txt('Rail, forward'), 0.5, 1.5), rail('rail2', txt('Rail, aft'), -0.45, 1.5),
    free('cockpit', txt('Cockpit seat'), 'sit', -3.35, 0.86, { lee: -1 }), free('hatch', txt('Companionway'), 'stand', -2.52, 0, { at: [-1.6, 0], up: 0.6 }), free('mast', txt('Mast'), 'stand', 1.45, 0.42, { lee: -1 }), free('bow', txt('Bow'), 'stand', 4.75, 0.2, { lee: -1 })],
  swan60: [
    { id: 'helmP', job: 'helm', name: txt('Port wheel'), stance: 'wheel', x: -6.12, z: -1.15 }, { id: 'helmS', job: 'helm', name: txt('Starboard wheel'), stance: 'wheel', x: -6.12, z: 1.15 }, { id: 'main', job: 'main', name: txt('Mainsheet'), stance: 'winch', x: -4.95, z: 0.92, lee: -1, at: [-5.15, 1.83], face: 1.75 },
    { id: 'head', job: 'head', name: HEAD, stance: 'winch', x: -2.95, z: 0.95, lee: 1, at: [-2.6, 1.88], face: 1.25 }, { id: 'pit', job: 'pit', name: txt('Grinder and reefs'), stance: 'grind', x: -3.88, z: 0, at: [-3.35, 0] },
    rail('rail1', txt('Rail, forward'), 0.4, 2.2), rail('rail2', txt('Rail, middle'), -0.6, 2.2), rail('rail3', txt('Rail, aft'), -1.6, 2.2), free('cockpit', txt('Cockpit seat'), 'sit', -4.05, 1.32, { lee: 1 }), free('hatch', txt('Companionway'), 'stand', -2.92, 0, { at: [-2.58, 0], up: 0.05 }), free('mast', txt('Mast'), 'stand', 1.95, 0.62, { lee: -1 }), free('bow', txt('Bow'), 'stand', 7.7, 0.25, { lee: -1 })],
  dragon: [
    { id: 'helm', job: 'helm', name: txt('Helm'), stance: 'role', n: 0, x: -1.93, z: 0.75, lee: -1 }, { id: 'main', job: 'main', name: txt('Mainsheet'), stance: 'role', n: 1, x: -0.98, z: 0.8, lee: -1 }, { id: 'head', job: 'head', name: txt('Genoa and spinnaker'), stance: 'role', n: 2, x: -0.4, z: 0.8, lee: -1 },
    free('mast', txt('Mast'), 'stand', 1.25, 0.42, { lee: -1 }), free('bow', txt('Bow'), 'stand', 2.5, 0.2, { lee: -1 })],
  ac75: [
    { id: 'helmS', job: 'helm', name: txt('Starboard helm'), stance: 'trench', n: 0, x: -5.33, z: 1.6 }, { id: 'helmP', job: 'helm', name: txt('Port helm'), stance: 'trench', n: 4, x: -5.33, z: -1.6 }, { id: 'main', job: 'main', name: txt('Mainsail'), stance: 'trench', n: 1, x: -3.91, z: 1.64 }, { id: 'head', job: 'head', name: txt('Jib'), stance: 'trench', n: 5, x: -3.91, z: -1.64 },
    free('grindS', txt('Grinder, starboard'), 'trench', -2.49, 1.63, { n: 2 }), free('grindP', txt('Grinder, port'), 'trench', -2.49, -1.63, { n: 6 })],
  barque: [
    { id: 'helmS', job: 'helm', name: txt('Starboard wheel'), stance: 'wheel', x: -30.9, z: 0.72 }, { id: 'helmP', job: 'helm', name: txt('Port wheel'), stance: 'wheel', x: -30.9, z: -0.72 }, { id: 'main', job: 'main', name: txt('Yards'), stance: 'haul', x: -3.7, z: 3.5, face: Math.PI }, { id: 'pit', job: 'pit', name: txt('Sails'), stance: 'stand', x: -2.3, z: 5.05, at: [-2.3, 5.5], up: 1.0, face: Math.PI / 2 },
    free('poop', txt('Poop, weather side'), 'stand', -24, 3.6, { lee: -1 }), free('break', txt('Break of the poop'), 'stand', -13.0, 0, { at: [-12.52, 0], up: 1.15 }), free('waist', txt('Lee rail'), 'stand', 6, 5.1, { lee: 1, face: 1.2 }), free('bell', txt('Bell'), 'stand', 26.3, 0.5, { face: 0.3 }), free('bow', txt('Lookout'), 'stand', 37.2, 0.85, { lee: -1 })],
  rib: [{ id: 'helm', job: 'helm', name: txt('Wheel and throttle'), stance: 'role', n: 0, x: -0.78, z: 0 }, free('coach', txt('Seat behind the driver'), 'role', -1.5, 0, { n: 1 }), free('port', txt('Port tube'), 'role', -1.12, -0.98, { n: 2, face: 1.3 }), free('starboard', txt('Starboard tube'), 'role', -1.12, 0.98, { n: 3, face: -1.3 }), free('bow', txt('Seat before the console'), 'role', 0.66, 0, { n: 4 })],
  // Where one steps up to a seat; the seats themselves are in the plan of the yacht, by role.
  yacht80: ([['helm', txt('Helm on the flybridge'), 0.4, 0.12], ['mate', txt('Seat beside the helm'), 0.2, -0.12], ['sofa', txt('Sofa on the flybridge'), -2.4, -0.45], ['pad', txt('Sun pad'), -6.1, 0.6], ['aft', txt('Aft deck'), -9.3, 1.75], ['fore', txt('Lounge on the foredeck'), 5.75, 1.8]] as const).map(([id, name, x, z], n) => ({ id, name, job: n ? 'free' : 'helm', stance: 'role', n, x, z, face: YACHT.seats[n].face })),
  jetski: [{ id: 'helm', job: 'helm', name: txt('Handlebar and throttle'), stance: 'role', n: 0, x: SKI.seats[0].x, z: 0 }, free('pillion', txt('Seat behind the rider'), 'role', SKI.seats[1].x, 0, { n: 1 })],
  // Two yokes in front: whoever sits beside the pilot can fly her too.
  seaplane: ([['helm', 'helm', txt('Pilot')], ['mate', 'helm', txt('Seat beside the pilot')], ['midP', 'free', txt('Middle row, port')], ['midS', 'free', txt('Middle row, starboard')], ['aftP', 'free', txt('Back row, port')], ['aftS', 'free', txt('Back row, starboard')]] as const).map(([id, job, name], n) => ({ id, name, job, stance: 'role', n, x: PLANE.seats[n].x, z: PLANE.seats[n].z })),
  // One behind the other, a stick each.
  glider: ([['helm', txt('Front seat')], ['mate', txt('Rear seat')]] as const).map(([id, name], n) => ({ id, name, job: 'helm', stance: 'role', n, x: GLIDER.seats[n].x, z: 0 })),
  racer: [{ id: 'helm', job: 'helm', name: txt('Pilot'), stance: 'role', n: 0, x: RACER.seats[0].x, z: 0 }],
};
export const stationsOf = (id: BoatId) => STATIONS[id];
/** How many players find room on a boat: her real crew on the small ones, one to a seat on the coach's boat, the whole room on the big ones. */
export const places = (s: BoatSpec) => s.engine ? STATIONS[s.id].length : Math.min(6, s.hull.loa > 9 ? 6 : s.crew.n);
/** On light boats a person's place is where the weight counts, so everybody moves their own. */
export const ownWeight = (s: BoatSpec) => s.board.type === 'daggerboard';

// ---------------------------------------------------------------- controls

export type Ctl = 'steer' | 'sheet' | 'head' | 'board' | 'hike' | 'kite' | 'reef' | 'flat' | 'motor' | 'righting';
/** Whose hands a control falls to: the first job in the list that somebody holds. With nobody there the crew sees to it. */
const ORDER: Record<Ctl, Job[]> = {
  steer: ['helm'], sheet: ['main', 'head', 'helm'], flat: ['main', 'head', 'helm'], head: ['head', 'main', 'helm'], kite: ['head', 'main', 'helm'],
  board: ['pit', 'main', 'helm'], reef: ['pit', 'main', 'helm'], hike: ['helm'], motor: ['helm', 'pit', 'main'], righting: ['helm', 'main'],
};
/** Controls on the wire: steer, auto trim, sheet, head (-1 with the main, -2 automatic), board, auto hike, hike, kite, reef, flat, motor, righting: 0 no, 1 on the board, up to 2 leaning out, 3 stepping in. */
export const CONTROLS = 12;
/** An aircraft uses the same twelve places for other things: steer, assist, stick, pedals, flaps or airbrakes, water rudders or wheel, engine button and, in the eighth, how often this hand has moved a lever. */
export const TOUCH = 7;
const rd = (v: number) => Math.round(v * 1000) / 1000;
export const wings = (c: Controls, steer: number, stick: number, pedals: number, touch: number): number[] => [rd(steer), +c.assist, rd(stick), rd(pedals), rd(c.flaps), +c.skegs, c.engine, touch % 10, 0, 0, rd(c.motor), 0];
export const encode = (c: Controls, steer: number): number[] => [rd(steer), +c.autoTrim, rd(c.sheet), c.head === null ? -1 : c.head === 'auto' ? -2 : rd(c.head), rd(c.board), +c.autoHike, rd(c.hike), +c.kite, c.reef, rd(c.flat), c.motor, c.righting ? 1 + rd(c.heave) : 0];
/** Takes over the controls named in `ctl` from a message. Values are held to what the boat can do, whatever was sent. */
export function apply(c: Controls, v: number[], ctl: (k: Ctl) => boolean, s: BoatSpec) {
  if (FLIES(s.id)) { if (ctl('steer')) { c.assist = v[1] > 0; c.stick = clamp(v[2], -1, 1); c.pedals = clamp(v[3], -1, 1); } if (ctl('motor')) levers(c, v); return; }
  if (ctl('sheet')) { c.autoTrim = v[1] > 0; c.sheet = clamp(v[2], 0, 1); }
  if (ctl('head')) c.head = v[3] < -1.5 ? 'auto' : v[3] < 0 ? null : clamp(v[3], 0, 1);
  if (ctl('board') && s.board.type !== 'fixed') c.board = clamp(v[4], 0, 1);
  if (ctl('hike')) { c.autoHike = v[5] > 0; c.hike = clamp(v[6], -1, 1); }
  if (ctl('kite')) c.kite = v[7] > 0 && !!s.kite;
  if (ctl('reef')) c.reef = clamp(Math.round(v[8]), 0, s.reefs);
  if (ctl('flat')) c.flat = clamp(v[9], 0, 1);
  if (ctl('motor')) c.motor = clamp(v[10], -1, 1);
  // Whoever starts it, starts it for everybody; it ends when she is up.
  if (ctl('righting') && v[11] > 0) { c.righting = true; c.heave = Math.max(c.heave, clamp(v[11] - 1, 0, STEP_IN)); }
}

/** Throttle, flaps, water rudders and engine of an aircraft. */
export const levers = (c: Controls, v: number[]) => { c.flaps = clamp(v[4], 0, 1); c.skegs = v[5] > 0; c.motor = clamp(v[10], -1, 1); c.engine = clamp(Math.round(v[6]), 0, 3); };

// ---------------------------------------------------------------- the watch

export interface Post { id: string; /** Station, empty while walking about. */ at: string; /** Heard from lately; the controls of somebody who is not fall to the others. */ on: boolean }
export interface Ask { from: string; to: string; station: string; t: number }
/** Seconds a request stays open. */
export const PATIENCE = 12;

/** Who holds which station. One person each; a taken one changes hands only when its holder agrees. */
export class Watch {
  readonly spec: BoatSpec; readonly posts: Post[] = []; asks: Ask[] = [];
  constructor(spec: BoatSpec) { this.spec = spec; }
  get stations() { return stationsOf(this.spec.id); }
  station(id: string) { return this.stations.find((s) => s.id === id); }
  post(id: string) { return this.posts.find((p) => p.id === id); }
  job(id: string): Job | null { const p = this.post(id); return p?.at ? this.station(p.at)?.job ?? null : null; }
  holder(station: string) { return this.posts.find((p) => p.at === station); }
  /** Everybody who works a control: one person, or both at two wheels. */
  who(ctl: Ctl): string[] {
    // Everybody in the water can lend a hand.
    if (ctl === 'righting') return this.posts.filter((p) => p.on && p.at && ORDER.righting.includes(this.station(p.at)!.job)).map((p) => p.id);
    for (const j of ORDER[ctl]) { const l = this.posts.filter((p) => p.on && p.at && this.station(p.at)?.job === j); if (l.length) return j === 'helm' ? l.map((p) => p.id) : [l[0].id]; } return []; }
  may(id: string, ctl: Ctl) { return this.who(ctl).includes(id); }
  /** Headsail and mainsail are in different hands. */
  get split() { const a = this.who('sheet')[0], b = this.who('head')[0]; return !!a && !!b && a !== b; }

  join(id: string, at = '') { if (this.post(id) || this.posts.length >= places(this.spec)) return; this.posts.push({ id, at: at && !this.holder(at) && this.station(at) ? at : '', on: true }); }
  leave(id: string) { const i = this.posts.findIndex((p) => p.id === id); if (i >= 0) this.posts.splice(i, 1); this.asks = this.asks.filter((a) => a.from !== id); this.pass(); }
  /** A station its holder has left goes to whoever asked for it first. */
  private pass() { for (const a of this.asks.slice()) { if (this.post(a.to)?.at === a.station) continue; this.asks = this.asks.filter((q) => q !== a); const p = this.post(a.from); if (p && !this.holder(a.station)) p.at = a.station; } }
  /** Goes to a station, or walks about with an empty name. Asks the holder if somebody is there already. */
  want(id: string, station: string, t: number): 'ok' | 'asked' | 'no' {
    const p = this.post(id); if (!p || (station && !this.station(station))) return 'no';
    this.asks = this.asks.filter((a) => a.from !== id);
    if (p.at === station) return 'ok';
    const h = station ? this.holder(station) : undefined;
    // Somebody out of contact cannot answer, and cannot work the station either.
    if (h?.on) { this.asks.push({ from: id, to: h.id, station, t }); return 'asked'; }
    if (h) h.at = '';
    p.at = station; this.pass(); return 'ok';
  }
  /** The holder says yes, and the two change places, or no. */
  answer(id: string, from: string, yes: boolean) {
    const a = this.asks.find((q) => q.to === id && q.from === from); if (!a) return false;
    this.asks = this.asks.filter((q) => q !== a); const me = this.post(id)!, you = this.post(from)!;
    if (!yes || me.at !== a.station) return false;
    me.at = you.at; you.at = a.station; this.asks = this.asks.filter((q) => q.from !== id && q.from !== from); this.pass(); return true;
  }
  expire(t: number) { if (this.asks.some((a) => t - a.t > PATIENCE)) this.asks = this.asks.filter((a) => t - a.t <= PATIENCE); }

  /** Shares out the work when a crew comes on board: helm, sheets, then the rest. */
  deal(ids: string[]) {
    const list = this.stations, order = [...list.filter((s) => s.job === 'helm').slice(0, 1), ...list.filter((s) => s.job === 'main' || s.job === 'head' || s.job === 'pit'), ...list.filter((s) => s.job === 'helm').slice(1), ...list.filter((s) => s.job === 'rail' || s.job === 'free')];
    for (const id of ids) if (!this.post(id)) this.join(id, order.find((s) => !this.holder(s.id))?.id ?? '');
  }
}
