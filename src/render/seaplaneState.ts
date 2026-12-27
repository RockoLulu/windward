import type { BoatSim } from '../sim/boat.ts';
import { DEG, clamp } from '../sim/math.ts';
import type { Plane } from '../sim/seaplane.ts';

/** What the pictures need to know of the seaplane. Signs: `pull` + nose up, `roll` + right wing down, `yaw` + nose to starboard; angles in radians. */
export interface Flying {
  rpm: number; throttle: number; pull: number; roll: number; yaw: number;
  /** Surfaces: elevator + trailing edge up, ailerons + trailing edge up, rudder + trailing edge to starboard, flaps down, water rudders 0 down .. 1 up. */
  elevator: number; port: number; starboard: number; rudder: number; flaps: number; water: number;
  /** Metres per second, metres above water or land, metres per second upwards, 0..1. */
  speed: number; height: number; climb: number; stall: number;
  air: boolean; bank: number; pitch: number;
}
const S: Flying = { rpm: 0, throttle: 0, pull: 0, roll: 0, yaw: 0, elevator: 0, port: 0, starboard: 0, rudder: 0, flaps: 0, water: 0, speed: 0, height: 0, climb: 0, stall: 0, air: false, bank: 0, pitch: 0 };
/** One object for everybody: read it at once, do not keep it. */
export function flying(b: BoatSim): Flying {
  const E = b.engine as Plane, R = b.R, a = E.ailerons, droop = 17 * DEG * E.flaps; S.rpm = E.rpm; S.throttle = E.lever; S.pull = E.elevator; S.roll = a; S.yaw = E.rudder;
  S.elevator = E.elevator * (E.elevator > 0 ? 28 : 20) * DEG; S.starboard = a * (a > 0 ? 25 : 15) * DEG - droop; S.port = -a * (a < 0 ? 25 : 15) * DEG - droop; S.rudder = E.rudder * 25 * DEG; S.flaps = E.flaps * 50 * DEG; S.water = E.lifted;
  // Bank from the attitude itself: + right wing down.
  S.speed = E.airspeed; S.height = Math.max(0, E.agl); S.climb = E.climbing; S.stall = E.stall; S.air = E.airborne; S.bank = Math.atan2(-R[5], R[4]); S.pitch = Math.asin(clamp(R[3], -1, 1)); return S;
}
