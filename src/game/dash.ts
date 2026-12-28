import { LONG_RUN, coming } from '../sim/airfield.ts';
import { KN } from '../sim/math.ts';
import { LIMITS, WATER, type Racer } from '../sim/racer.ts';
import { t as tr } from '../ui/lang.ts';
import { Flight } from './flight.ts';

/** The racing seaplane: a long run, a hot engine, and everything comes up three times as fast. */
export class Dash extends Flight<Racer> {
  protected override get run() { return LONG_RUN; }
  protected override get way() { return 1100; }
  protected override when(a: number) { const V = Math.max(0, this.s.player.stw), g = 1.6; return (Math.sqrt(V * V + 2 * g * a) - V) / g; }
  protected override get steep() { return 82; }
  // Low over the sea is where she is meant to be: only what is really in the way counts, and that along her curve.
  protected override get land() { return coming(this.s.player, 5.5) < 5.5; }
  /** What her engine and her pilot stand, most urgent first. */
  private strain(): string {
    const E = this.plane, V = E.airspeed; if (V > LIMITS.warn) return tr('Too fast: ease the stick back or close the throttle');
    if (E.grey > 0.22) return tr('Your sight goes grey: ease the turn'); if (E.coolant > WATER.boil) return tr('The engine boils and loses power: throttle back'); if (E.coolant > WATER.warn) return E.airborne ? tr('The engine runs hot: less power, or more speed') : tr('The engine runs hot: throttle back, or get going'); return '';
  }
  override advise(threat: boolean): string {
    const { s, plane: E } = this, b = s.player, V = E.airspeed, kn = V * KN, vs = E.slowest; if (E.mishap || b.capsized || this.stranded) return '';
    if (!E.airborne) {
      if (b.aground) return tr('Aground: pull the lever right back and paddle off');
      if (threat) return tr('A ship is coming straight at you: get out of the fairway');
      if ((b.c.motor > 0.6 || (b.c.motor < 0.05 && b.stw < 1.5 && !this.flew)) && this.blocked) return tr('A boat is in the way of your take-off: turn a little or wait');
      const up = b.wind.speed > 3.5 && Math.cos(b.twa) < 0.35, rough = s.env.waves.hs > 0.62;
      if (b.c.motor > 0.6) return V > vs * 1.03 && E.plane > 0.5 ? tr('Fast enough: ease the stick back') : b.stw > 5 && up && V < vs * 0.6 ? tr('Take off into the wind: it saves half the run') : V > vs * 0.25 && V < vs * 0.95 ? tr('Hold her straight: she needs {speed} kn, and a good kilometre to get there', { speed: 105 }) : '';
      const hot = this.strain(); if (hot) return hot; if (this.flew && s.env.t - this.went < 20 && b.stw > 6) return tr('Close the throttle and let her settle');
      return b.c.motor < 0.05 && b.stw < 1.5 ? (rough ? tr('Rough water breaks her floats: start in the lee of the land') : up ? tr('Turn into the wind, then full throttle to take off') : tr('Full throttle to take off')) : '';
    }
    const w = this.warn([b.c.motor > 0.6 ? tr('Close to the stall: ease the stick forward') : tr('Close to the stall: stick forward or more power'), tr('Stalled: stick forward, then power')]) || this.strain(); if (w) return w;
    if (E.level !== null && E.climbing < -0.8 && b.y < E.level - 12) return tr('Not enough power to hold this height');
    if (E.agl < 90 && E.climbing < -0.4 && b.c.motor < 0.45) {
      if (E.climbing < -5 && E.agl < 25) return tr('Too steep: stick back a little');
      if (E.agl < 7) return kn < 150 ? tr('Hold her off, nose a little up, throttle closed') : '';
      return kn > 140 ? tr('Landing: slower, about {speed} kn', { speed: 120 }) : Math.cos(b.twa) < 0.2 && b.wind.speed > 4 ? tr('You are landing with the wind: she needs far more water') : '';
    }
    return '';
  }
}
