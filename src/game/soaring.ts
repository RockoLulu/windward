import { t as tr } from '../ui/lang.ts';
import { onStrip, spot, type Airstrip } from '../sim/airstrips.ts';
import type { BoatSim } from '../sim/boat.ts';
import type { Runway } from '../sim/airfield.ts';
import { ENGINE, SPEEDS, type Glider } from '../sim/glider.ts';
import { DEG, KN } from '../sim/math.ts';
import type { Env, WindSample } from '../sim/weather.ts';
import { AIRFIELDS, HALF_X, HALF_Z, edge } from '../sim/world.ts';
import { Flying } from './flight.ts';

/** What an airfield is called on the chart and in words. On the real Schlei there are none in these places, and it says so. */
export const fieldName = (s: Airstrip, region: string) => (region === 'schlei' ? tr('{place} airfield (made up)', { place: s.name }) : tr('{place} airfield', { place: s.name }));
export function nearest(x: number, z: number): [field: Airstrip, away: number] { let best = AIRFIELDS[0], d = 1e9; for (const s of AIRFIELDS) { const q = Math.hypot(s.x - x, s.z - z); if (q < d) { d = q; best = s; } } return [best, d]; }
/** The place to start from on a field: into the wind, several gliders one behind the other. */
export function lineUp(env: Env, s: Airstrip, i: number): Runway {
  const w = env.wind(s.x, s.z, { x: 0, z: 0, speed: 0, from: 0 }), down = Math.cos(w.from - s.h) < 0, dir = down ? -1 : 1, p = spot(s, dir * (-s.length / 2 + 135 - 32 * (i % 5)), i > 4 ? 30 : 0); return { ...p, h: down ? s.h + Math.PI : s.h, run: s.length - 135 };
}

/** Metres ahead for one down on an ordinary day: between the clouds the air sinks a little too. */
export const STILL = 34;
const SINK = SPEEDS.glide / STILL, ring: [number, number][] = []; let at = -1e9, whose: BoatSim | null = null;
/** How far she gets without her engine each way round, with the wind and over the land as it is. Worked out once a second. */
export function reach(s: { player: BoatSim; env: Env; t?: number }): readonly [number, number][] {
  const b = s.player, E = b.engine as Glider, env = s.env; if (whose === b && Math.abs(env.t - at) < 1 && ring.length) return ring; at = env.t; whose = b; ring.length = 0;
  const w: WindSample = b.wind, down = SINK + (E.out > 0.1 ? 0.6 * E.out : 0) + 0.08 * E.gear, V = SPEEDS.glide, y0 = b.y - b.cg0y;
  for (let k = 0; k < 40; k++) {
    const a = (k / 40) * Math.PI * 2, ux = Math.sin(a), uz = -Math.cos(a), along = w.x * ux + w.z * uz, off = w.x * uz - w.z * ux, v = Math.max(4, Math.sqrt(Math.max(0, V * V - off * off)) + along), fall = down / v; let d = 0;
    for (; d < 30000; d += 90) { const x = b.x + ux * d, z = b.z + uz * d; if (!edge.open && (Math.abs(x) > HALF_X || Math.abs(z) > HALF_Z) || y0 - d * fall < Math.max(0, env.map.heightAt(x, z))) break; } ring.push([b.x + ux * d, b.z + uz * d]);
  } return ring;
}

/** From an airfield, up with the engine or with the air, and back to one. */
export class Soaring extends Flying<Glider> {
  private out = false;
  /** On the grass of an airfield she can start again by herself; from a field or the water somebody has to fetch her. */
  protected get stuck() { const E = this.plane, off = E.wet > 0.02 && !E.ready; if (off && this.s.player.sog < 0.8 && !this.out && !E.mishap) { this.out = true; this.s.toast(E.afloat ? tr('Down on the water, and she floats: nobody is hurt') : tr('Landed out: well done, all in one piece'), E.afloat ? 'info' : 'good'); } if (E.airborne) this.out = false; return off; }
  override rescue() { const { s } = this, b = s.player, [f] = nearest(b.x, b.z); this.out = false; Object.assign(b.c, { engine: ENGINE.runs, skegs: true, flaps: 0 }); this.settle(lineUp(s.env, f, 0)); s.cut(); s.toast(tr('Back on the airfield, ready to go again'), 'good'); }

  override advise(_threat: boolean): string {
    const { s, plane: E } = this, b = s.player, c = b.c, V = E.airspeed; if (E.mishap || this.stranded) return '';
    if (!E.airborne) {
      if (!E.ready) return '';
      if (this.flew && b.sog > 2 && c.engine !== ENGINE.runs) return c.flaps < 0.7 ? tr('Down: airbrakes right out, they work the wheel brake too') : '';
      if (c.engine === ENGINE.in || c.engine === ENGINE.stopped) return b.sog < 2 ? tr('Extend and start the engine to take off') : '';
      if (c.engine === ENGINE.out) return tr('Start the engine');
      if (!E.runs) return tr('The engine is coming up and will start');
      if ((c.motor > 0.6 || b.sog < 1) && this.blocked) return tr('Somebody is in the way of your take-off: wait a moment');
      if (c.motor > 0.6) { const [d] = onStrip(nearest(b.x, b.z)[0], b.x, b.z); return !c.assist && V > E.slowest * 1.04 ? tr('Fast enough: ease the stick back') : Math.abs(d) > 330 && V < E.slowest && V > 8 ? tr('Not enough strip left: close the throttle') : ''; }
      return b.sog > 1.5 ? '' : b.wind.speed > 2.5 && Math.cos(b.twa) < -0.3 ? tr('The wind comes from behind: turn her round at the end of the strip') : tr('Full throttle to take off');
    }
    const w = this.warn([tr('Close to the stall: ease the stick forward'), tr('Stalled: stick forward')]); if (w) return w;
    if (V > SPEEDS.never * 0.93) return tr('Too fast for her: ease the stick back');
    const [f, away] = nearest(b.x, b.z), over = b.y - b.cg0y - f.y, pull = c.engine === ENGINE.runs, high = E.agl > 150;
    if (pull) return !E.runs ? '' : E.agl > 300 && c.motor > 0.3 ? tr('High enough: stop the engine, fold it in and look for rising air') : high && E.gear > 0.5 ? tr('Wheel in: she flies better') : '';
    if (c.engine !== ENGINE.in && E.agl > 60) return tr('Fold the engine in: standing out it costs half her glide');
    if (E.agl < 130 && b.vy < 0.3 && E.gear < 0.5) return tr('Wheel out before you land');
    // Coming home: an airfield close enough to see, and the height over it against the way still to go.
    if (away < 2200 && over < 260 && E.gear > 0.5) {
      const go = Math.max(1, away - 250); if (E.agl < 4) return tr('Hold her off just above the grass and let her sit down');
      if (over > go / 9 + 25) return c.flaps < 0.6 ? tr('Too high: airbrakes out') : ''; if (over < go / 22 && c.flaps > 0.2) return tr('Too low: airbrakes in');
      if (over < go / 34 + 5 && go > 300) return tr('Too low for the airfield: start the engine or choose a meadow'); return '';
    }
    if (E.agl < 130) return tr('Low: extend and start the engine, or choose a meadow into the wind');
    if (c.flaps > 0.15) return tr('Airbrakes in: they cost a lot of height');
    if (E.gear > 0.5 && high) return tr('Wheel in: she flies better');
    const lift = E.lifted; if (lift > 1.2 && Math.abs(b.heel) < 14 * DEG) return s.env.thermal(b.x, b.y, b.z, E.agl).up > 0.8 ? tr('Rising air: bank and circle in it') : tr('The slope lifts you: stay along it on the windward side');
    if (lift < -1.3 && V * KN < 62) return tr('Sinking air: stick forward, through it quickly');
    if (over < away / STILL + 40 && E.agl < 450) return tr('The nearest airfield is almost out of reach');
    return '';
  }
}
