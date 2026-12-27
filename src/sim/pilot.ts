import type { BoatSim } from './boat.ts';
import { DEG, clamp, wrap } from './math.ts';

/** Heading-hold helmsman used by AI skippers, tests and the polar tool. */
export function steerTo(b: BoatSim, heading: number, gain = 1) {
  if (b.engine?.hold) { b.engine.hold(heading); return; }
  const e = wrap(heading - b.heading);
  // Yaw rate is + to port in body axes.
  const rate = -b.wy;
  const v = Math.max(0.8, Math.abs(b.stw));
  const s = Math.sqrt(b.spec.hull.loa / 4.2);
  // Foilers already have their helm geared down with speed.
  let out = ((e * 2.6 - rate * 0.9 * s) * gain * (b.spec.flight ? 2.4 : Math.min(1.6, 3.4 / v + 0.25))) / (30 * DEG) / 1.9;
  // Moving backwards, the rudder works the other way round.
  if (b.stw < -0.15) out = -out;
  // Full lock is for tacks, gybes and marks; it brakes the boat.
  const lim = v > 1.2 && Math.abs(e) < 35 * DEG && !(b.spec.flight && v > b.spec.flight.grip) ? 0.62 : 1;
  b.c.steer = clamp(out, -lim, lim);
}
