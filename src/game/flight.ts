import { FLOATS } from '../sim/boats.ts';
import { t as tr, txt } from '../ui/lang.ts';
import type { BoatSim } from '../sim/boat.ts';
import { RUN, ahead, runway, struck, type Runway } from '../sim/airfield.ts';
import { DEG, KN, clamp } from '../sim/math.ts';
import type { Plane } from '../sim/seaplane.ts';
import type { Floatplane } from '../sim/floatplane.ts';
import { type Aircraft, type Mishap } from '../sim/wings.ts';
import type { Ship } from '../sim/traffic.ts';
import type { Workboat } from '../sim/workboats.ts';
import type { Env } from '../sim/weather.ts';
import { HALF_X, HALF_Z, HARBOURS, TREASURES, berth, edge, type Harbour } from '../sim/world.ts';

export interface FlightHost { readonly player: BoatSim; readonly boats: readonly BoatSim[]; readonly env: Env; readonly ships: readonly Ship[]; readonly craft: readonly Workboat[]; /** Wheel and autopilot. */ readonly helm: { hold: number | null; steer: number; stick: number }; toast(s: string, k?: 'info' | 'good' | 'bad'): void; cut(): void; /** Does this device work the aircraft's physics? */ mine(): boolean; found(id: number): boolean }

/** Seconds between a crash and being back on the water. */
const PAUSE = 5;
export const MISHAPS: Record<Exclude<Mishap, ''>, string> = {
  hard: txt('That was a hard landing: something broke'), land: txt('You came down on land'), water: txt('She dug in and went over'), tree: txt('You flew into the trees'),
  house: txt('You flew into a building'), bridge: txt('You flew into a bridge'), mast: txt('You caught a mast'), ship: txt('You flew into a boat'), fast: txt('Too fast: she did not stand that'), ice: txt('You ran into the ice'),
};
/** Where to begin near a harbour: the nearest water long enough to take off from. Without any, where a boat would. */
export function moor(env: Env, h: Harbour, i: number, run = RUN): Runway { const a = berth(h, 0, 0.7); return park(env, runway(env.map, a.x, a.z, env.meanFrom, env.now.wind, undefined, run) ?? { x: a.x, z: a.z, h: h.dir, run: 0 }, i); }
/** Several planes at the same start lie side by side, wing tips well apart. */
function park(env: Env, r: Runway, i: number): Runway {
  if (!i) return r; const fx = Math.sin(r.h), fz = -Math.cos(r.h); let n = 0;
  for (let k = 1; k < 40; k++) { const row = k / 5 | 0, s = [0, 1, -1, 2, -2][k % 5] * 26, x = r.x - fx * row * 30 - fz * s, z = r.z - fz * row * 30 + fx * s; if (env.map.heightAt(x, z) < -1.4 && ++n === i) return { ...r, x, z }; } return r;
}

/** What flying adds to a session: crashes and how they end, the edge of the world, and a word of advice in time. */
export abstract class Flying<T extends Aircraft = Aircraft> {
  readonly plane: T; protected readonly s: FlightHost; private over = 0; private still = 0; private warned = false; private readonly spied = new Set<number>(); protected flew = false; protected went = 0;
  constructor(s: FlightHost) { this.s = s; this.plane = s.player.engine as T; }
  /** Stopped where she cannot go on by herself: somebody has to fetch her. */
  get stranded() { return this.still > 1.2 && !this.plane.mishap; }
  protected abstract get stuck(): boolean;
  /** Puts her back where she can take off again. */
  abstract rescue(): void;
  /** One line for whatever matters most just now. */
  abstract advise(threat: boolean): string;

  /** Sixty times a second. */
  fixed(dt: number) {
    const { s, plane: E } = this, b = s.player; if (!s.mine()) return;
    if (!E.mishap && !b.capsized && b.sog > 8) { const why = struck(b, s.boats, s.ships, dt) || (b.y < 9 && s.craft.some((w) => Math.hypot(w.x - b.x, w.z - b.z) < w.spec.hull.loa * 0.45 + 1.5) ? 'ship' : ''); if (why) E.crash(why); }
    this.over = E.mishap ? this.over + dt : 0; if (this.over > PAUSE) this.rescue();
    this.still = this.stuck && b.sog < 0.8 && !b.capsized ? this.still + dt : 0;
    if (E.airborne && E.agl > 3) { this.flew = true; this.went = s.env.t; }
  }
  protected settle(r: Runway) { const { s } = this, b = s.player; s.env.wind(r.x, r.z, b.wind); b.place(r.x, r.z, r.h); Object.assign(b.c, { motor: 0, stick: 0, steer: 0, pedals: 0 }); s.helm.hold = null; s.helm.steer = s.helm.stick = 0; this.over = this.still = 0; this.flew = false; }

  /** Now and then: barrels seen from above, and the edge of the world. */
  look() {
    const { s, plane: E } = this, b = s.player; if (E.astray && !this.warned) s.toast(tr('Edge of the chart: she is turned back')); this.warned = E.astray;
    if (!E.airborne || E.agl > 90 || !FLOATS(b.spec.id)) return;
    for (const q of TREASURES) if (!s.found(q.id) && !this.spied.has(q.id) && Math.hypot(q.x - b.x, q.z - b.z) < 220) { this.spied.add(q.id); s.toast(tr('A barrel is floating down there: land and taxi up to it')); }
  }

  /** Water she uses up in a take-off, metres. */
  protected get way() { return 560; }
  /** Is land in the way she flies? */
  protected get land() { return ahead(this.s.player, 9) < 9; }
  /** Bank from which she is told to level the wings, degrees. */
  protected get steep() { return 62; }
  /** Seconds until she has run so many metres from here. */
  protected when(a: number) { return clamp(Math.sqrt(a / 1.1), 0, 30) * (1 - Math.min(0.7, this.s.player.stw / 40)); }
  /** Somebody lies in the way of the take-off, or will soon. */
  protected get blocked() {
    const { s } = this, b = s.player, fx = Math.sin(b.heading), fz = -Math.cos(b.heading), hits = (x: number, z: number, vx: number, vz: number, w: number) => { const dx = x - b.x, dz = z - b.z, a = dx * fx + dz * fz, t = this.when(Math.max(0, a)), X = dx + vx * t, Z = dz + vz * t; return a > 6 && a < this.way && Math.abs(X * fz - Z * fx) < 9 + w; };
    return s.boats.some((o) => o !== b && !flying(o) && hits(o.x, o.z, o.vx, o.vz, o.spec.hull.beam)) || s.ships.some((o) => o.here && hits(o.x, o.z, o.hx * o.v, o.hz * o.v, (Math.abs(o.hx * fz - o.hz * fx) * o.spec.loa + o.spec.beam) / 2)) || s.craft.some((o) => hits(o.x, o.z, 0, 0, 4));
  }
  /** What goes for everything with wings, most urgent first; `way` says how to get out of a stall, near one and in it. */
  protected warn(way: [near: string, gone: string]): string {
    const { s, plane: E } = this, b = s.player;
    if (E.stall > 0.3 && E.alpha > 9 * DEG) return way[1];
    if (E.horn) return way[0];
    if (E.astray) return tr('Edge of the chart: she is turned back');
    if (!edge.open && Math.max(Math.abs(b.x) - HALF_X, Math.abs(b.z) - HALF_Z) > -E.brink) return tr('The edge of the chart is close: turn round');
    if (E.agl > 12 && this.land) return tr('Land ahead: climb or turn away');
    if (Math.abs(b.heel) > this.steep * DEG && E.agl < 250) return tr('Level the wings');
    if (b.y > 1420) return tr('This is as high as she goes');
    return '';
  }
}

/** From the water and back to it. */
export class Flight<T extends Floatplane = Plane> extends Flying<T> {
  /** Free water she needs to get off, metres. */
  protected get run() { return RUN; }
  protected get stuck() { return this.s.player.aground && this.plane.wet < 0.5; }
  /** Back on water nearby where she can take off again. */
  override rescue() {
    const { s } = this, b = s.player, env = s.env, near = (x: number, z: number) => runway(env.map, x, z, env.meanFrom, env.now.wind, undefined, this.run); let r = edge.open ? near(b.x, b.z) : near(clamp(b.x, -HALF_X + 700, HALF_X - 700), clamp(b.z, -HALF_Z + 700, HALF_Z - 700));
    if (!r) { let best = 1e9, at = HARBOURS[0]; for (const h of HARBOURS) { const d = Math.hypot(h.x - b.x, h.z - b.z); if (d < best) { best = d; at = h; } } r = moor(env, at, 0, this.run); }
    this.settle(r); b.y += env.waves.height(r.x, r.z, env.map.shelterAt(r.x, r.z), 1); s.cut(); s.toast(tr('Back on the water, ready to go again'), 'good');
  }

  override advise(threat: boolean): string {
    const { s } = this, E = this.plane as Floatplane as Plane, b = s.player, V = E.airspeed, kn = V * KN, vs = E.slowest, sit = !E.airborne;
    if (E.mishap || b.capsized) return ''; if (this.stranded) return '';
    if (sit) {
      if (b.aground) return tr('Aground: pull the lever right back and paddle off');
      if (threat) return tr('A ship is coming straight at you: get out of the fairway');
      if ((b.c.motor > 0.6 || (b.c.motor < 0.05 && b.stw < 1.5 && !this.flew)) && this.blocked) return tr('A boat is in the way of your take-off: turn a little or wait');
      const up = b.wind.speed > 3.5 && Math.cos(b.twa) < 0.35;
      if (!b.c.assist && b.c.motor > 0.6 && b.stw > 4 && Math.abs(b.wy) > 0.1) return tr('She swings: hold her straight with the pedals');
      if (b.c.motor > 0.6) return b.stw > 5 && up && V < vs * 0.7 ? tr('Take off into the wind: it saves half the run') : E.flaps < 0.2 && V < vs ? tr('Flaps to take-off: she lifts off sooner') : V > vs * 0.98 && E.plane > 0.5 ? tr('Fast enough: ease the stick back') : '';
      if (this.flew && s.env.t - this.went < 14 && b.stw > 6) return tr('Close the throttle and let her settle');
      return b.c.motor < 0.05 && b.stw < 1.5 ? (up ? tr('Turn into the wind, then full throttle to take off') : tr('Full throttle to take off')) : '';
    }
    const w = this.warn([b.c.motor > 0.6 ? tr('Close to the stall: ease the stick forward') : tr('Close to the stall: stick forward or more power'), tr('Stalled: stick forward, then power')]); if (w) return w;
    if (E.level !== null && E.climbing < -0.8 && b.y < E.level - 12) return tr('Not enough power to hold this height');
    if (E.agl < 90 && E.climbing < -0.4 && b.c.motor < 0.55) {
      if (E.climbing < -3.2 && E.agl < 22) return tr('Too steep: stick back a little');
      if (E.agl < 7) return kn < vs * KN * 1.5 ? tr('Hold her off, nose a little up, throttle closed') : '';
      return E.flaps < 0.9 && kn < 85 ? tr('Landing: full flaps') : kn > 75 ? tr('Landing: slower, about {speed} kn', { speed: 60 }) : Math.cos(b.twa) < 0.2 && b.wind.speed > 4 ? tr('You are landing with the wind: she needs far more water') : '';
    }
    if (E.agl > 60 && E.flaps > 0.1 && V > vs * 1.35 && b.c.motor > 0.5) return tr('Flaps up: she flies faster');
    return '';
  }
}
/** Is she in the air? Whatever happens on the water does not touch her then. */
export const flying = (b: BoatSim) => !!b.engine?.airborne;
