import type { BoatSim } from '../sim/boat.ts';

/** What the pictures need to know of the seaplane, whatever the physics call it. Signs: `pull` + nose up, `roll` + right wing down, `yaw` + nose to starboard, angles in radians. */
export interface Flying {
  /** Revolutions per minute of the propeller, throttle 0..1, controls -1..1. */
  rpm: number; throttle: number; pull: number; roll: number; yaw: number;
  /** Surfaces: elevator + trailing edge up, aileron + right one up, rudder + trailing edge to starboard, flaps down, water rudders 0 down .. 1 up. */
  elevator: number; aileron: number; rudder: number; flaps: number; water: number;
  /** Metres per second, metres above water or land, metres per second upwards, 0..1. */
  speed: number; height: number; climb: number; stall: number;
  /** In the air; share of the floats in the water, port and starboard; on the step; how hard she has just hit; foremost wet part of the floats. */
  air: boolean; wet: [number, number]; plane: number; slam: number; front: number; bank: number; pitch: number;
}
const REST: Flying = { rpm: 700, throttle: 0.05, pull: 0, roll: 0, yaw: 0, elevator: 0, aileron: 0, rudder: 0, flaps: 0, water: 0, speed: 0, height: 0, climb: 0, stall: 0, air: false, wet: [1, 1], plane: 0, slam: 0, front: 2.2, bank: 0, pitch: 0 };
/** Until the physics are merged: everything at rest. */
export const flying = (b: BoatSim): Flying => { REST.bank = b.heel; REST.pitch = b.pitch; return (b as { look?: Flying }).look ?? REST; };
