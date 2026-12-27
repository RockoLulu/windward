import { t as tr } from '../ui/lang.ts';
import { onStrip, spot, type Airstrip } from '../sim/airstrips.ts';
import type { Runway } from '../sim/airfield.ts';
import { ENGINE, SPEEDS, type Glider } from '../sim/glider.ts';
import { KN } from '../sim/math.ts';
import type { Env } from '../sim/weather.ts';
import { AIRFIELDS } from '../sim/world.ts';
import { Flying } from './flight.ts';

/** What an airfield is called on the chart and in words. */
export const fieldName = (s: Airstrip, region: string) => (region === 'schlei' ? tr('{place} airfield (made up)', { place: s.name }) : tr('{place} airfield', { place: s.name }));
export function nearest(x: number, z: number): [field: Airstrip, away: number] { let best = AIRFIELDS[0], d = 1e9; for (const s of AIRFIELDS) { const q = Math.hypot(s.x - x, s.z - z); if (q < d) { d = q; best = s; } } return [best, d]; }
/** The place to start from on a field: into the wind, several gliders one behind the other. */
export function lineUp(env: Env, s: Airstrip, i: number): Runway {
  const w = env.wind(s.x, s.z, { x: 0, z: 0, speed: 0, from: 0 }), down = Math.cos(w.from - s.h) < 0, dir = down ? -1 : 1, p = spot(s, dir * (-s.length / 2 + 135 - 32 * (i % 5)), i > 4 ? 30 : 0); return { ...p, h: down ? s.h + Math.PI : s.h, run: s.length - 135 };
}

/** From an airfield, up with the engine or with the air, and back to one. */
export class Soaring extends Flying<Glider> {
  private landed = 0;
  /** On the grass of an airfield she can start again by herself; from a field or the water somebody has to fetch her. */
  protected get stuck() { const E = this.plane; return E.wet > 0.02 && this.flew && !E.ready; }
  override rescue() {
    const { s } = this, b = s.player, [f] = nearest(b.x, b.z); Object.assign(b.c, { engine: ENGINE.runs, skegs: true, flaps: 0 }); this.settle(lineUp(s.env, f, 0)); s.cut(); s.toast(tr('Back on the airfield, ready to go again'), 'good');
  }
  override advise(_threat: boolean): string {
    const { s, plane: E } = this, b = s.player, V = E.airspeed, c = b.c, vs = E.slowest; if (E.mishap || this.stranded) return '';
    void onStrip; void SPEEDS; void KN; void V; void vs; void c; void this.landed;
    return this.warn([tr('Close to the stall: stick forward'), tr('Stalled: stick forward')]);
  }
}
