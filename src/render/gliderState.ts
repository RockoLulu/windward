import type { BoatSim } from '../sim/boat.ts';
import { DEG, clamp } from '../sim/math.ts';

/** What the pictures need to know of the motor glider. Signs: `pull` + nose up, `roll` + right wing down, `yaw` + nose to starboard; angles in radians. */
export interface Gliding {
  /** Engine: 0 in the body .. 1 upright; turns a minute; wheel 0 up .. 1 down; airbrakes 0..1. */
  out: number; rpm: number; wheel: number; brakes: number; pull: number; roll: number; yaw: number;
  /** Surfaces: elevator + trailing edge up, ailerons + trailing edge up, rudder + trailing edge to starboard. */
  elevator: number; port: number; starboard: number; rudder: number;
  /** Metres per second, metres above water or land, metres per second upwards; lift of the wing over the weight; angle of the air from the side, + from starboard. */
  speed: number; height: number; climb: number; load: number; slip: number; stall: number;
  air: boolean; bank: number; pitch: number;
}
const S: Gliding = { out: 0, rpm: 0, wheel: 1, brakes: 0, pull: 0, roll: 0, yaw: 0, elevator: 0, port: 0, starboard: 0, rudder: 0, speed: 0, height: 0, climb: 0, load: 0, slip: 0, stall: 0, air: false, bank: 0, pitch: 0 };
/** One object for everybody: read it at once, do not keep it. */
export function gliding(b: BoatSim): Gliding {
  const E = b.engine as any, R = b.R, a = E.ailerons ?? 0; S.out = E.out ?? 0; S.rpm = E.rpm ?? 0; S.wheel = E.gear ?? 1; S.brakes = E.brakes ?? 0; S.pull = E.elevator ?? 0; S.roll = a; S.yaw = E.rudder ?? 0;
  S.elevator = S.pull * (S.pull > 0 ? 25 : 18) * DEG; S.starboard = a * (a > 0 ? 24 : 14) * DEG; S.port = -a * (a < 0 ? 24 : 14) * DEG; S.rudder = S.yaw * 28 * DEG;
  S.speed = E.airspeed ?? 0; S.height = Math.max(0, E.agl ?? 0); S.climb = E.vario ?? E.climbing ?? 0; S.load = E.load ?? 0; S.slip = E.slip ?? 0; S.stall = E.stall ?? 0; S.air = E.airborne ?? (E.wet ?? 1) <= 0; S.bank = Math.atan2(-R[5], R[4]); S.pitch = Math.asin(clamp(R[3], -1, 1)); return S;
}
