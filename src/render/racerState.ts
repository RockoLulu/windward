import type { BoatSim } from '../sim/boat.ts';
import { DEG, clamp } from '../sim/math.ts';
import type { Racer } from '../sim/racer.ts';

/** What the pictures need to know of the racing seaplane; signs as in seaplaneState.ts. Heat in degrees Celsius. */
const S = { rpm: 0, throttle: 0, pull: 0, roll: 0, yaw: 0, elevator: 0, aileron: 0, rudder: 0, water: 0, heat: 0, speed: 0, height: 0, climb: 0, stall: 0, g: 1, air: false, bank: 0, pitch: 0 };
export type Racing = typeof S;
/** One object for everybody: read it at once, do not keep it. */
export function racing(b: BoatSim): Racing {
  const E = b.engine as Racer, R = b.R; S.rpm = E.rpm; S.throttle = E.lever; S.pull = E.elevator; S.roll = E.ailerons; S.yaw = E.rudder; S.elevator = E.elevator * (E.elevator > 0 ? 26 : 20) * DEG; S.aileron = E.ailerons * 18 * DEG; S.rudder = E.rudder * 25 * DEG; S.water = E.lifted; S.heat = E.coolant;
  S.speed = E.airspeed; S.height = Math.max(0, E.agl); S.climb = E.climbing; S.stall = E.stall; S.g = E.g; S.air = E.airborne; S.bank = Math.atan2(-R[5], R[4]); S.pitch = Math.asin(clamp(R[3], -1, 1)); return S;
}
