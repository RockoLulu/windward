import { clamp, lerp } from './math.ts';

/** The seaplane's lines and layout, body axes with the centre of gravity at x = 0 and the water at y = 0 when she lies still. Physics and model read the same figures. Distances in metres. */

/** One of the two floats: a V with hard chines, a step under the centre of gravity, and a second run of keel that rises behind it. `z` is the middle of a float. */
export const FLOAT = {
  bow: 3.3, step: -0.45, stern: -4.45, half: 0.45, z: 1.45, draft: 0.445,
  halfAt(x: number): number { return this.half * (x >= this.step ? Math.sqrt(Math.max(0, 1 - clamp((x - 0.7) / (this.bow - 0.7), 0, 1) ** 2.6)) : lerp(0.97, 0.34, clamp((this.step - x) / (this.step - this.stern), 0, 1) ** 1.5)); },
  /** The step is 7 cm high; `before` picks its front side at the very step. */
  keel(x: number, before?: boolean): number { return before ?? x >= this.step ? -this.draft + (0.2 + this.draft) * clamp((x - 0.6) / (this.bow - 0.6), 0, 1) ** 2.2 : -this.draft + 0.07 + 0.09 * (this.step - x); },
  /** Slope of the bottom from keel to chine. */
  rise(x: number): number { return x >= this.step ? lerp(0.4, 0.8, clamp((x - 1) / (this.bow - 1), 0, 1)) : 0.42; },
  chine(x: number, before?: boolean): number { return this.keel(x, before) + this.halfAt(x) * this.rise(x); },
  /** Deck, at the sides; it is 4 cm higher in the middle. People walk on it from `walk[0]` to `walk[1]`. */
  deck(x: number): number { return lerp(0.3, 0.4, clamp((x - this.stern) / 4, 0, 1)) + 0.05 * clamp((x - 1.5) / 1.8, 0, 1) ** 2; }, walk: [-3.6, 2.6] as [number, number],
  /** Water rudder at each stern: hinge, depth below the hinge when down, chord. Lifted, it folds up aft about the hinge by 100 degrees. */
  rudder: { x: -4.47, y: 0.14, deep: 0.62, chord: 0.26 },
  /** Cleats for mooring lines, on the middle of each deck, bow, midships and stern. */
  cleats: [2.45, -0.75, -3.85],
};

/** Everything above the floats. */
export const PLANE = {
  /** Water to spinner tip, rudder edge, top of the fin, and tip to tip. */
  nose: 3.25, tail: -6.2, top: 4.05, span: 14.6, cg: 1.55,
  /** Wing without taper: leading edge, chord, height of the chord at the root, dihedral and angle to the body (radians). Area 23.2 m². */
  wing: { le: 0.5, chord: 1.59, y: 2.95, dihedral: 0.026, incidence: 0.035, root: 0.68 },
  /** Along the span, metres from the middle; `chord` is the share behind the hinge. Positive flap is down; an aileron goes from -25 to +15 degrees, flaps to 50. */
  flap: { z0: 0.78, z1: 4.05, chord: 0.27 }, aileron: { z0: 4.12, z1: 6.85, chord: 0.24 },
  strut: { x: 0.1, y0: 1.42, z0: 0.66, z1: 4.05 },
  tailplane: { le: -4.28, chord: 1.32, y: 2.46, half: 2.42, elevator: 0.42 }, fin: { le: -3.95, y0: 2.55, y1: 4.05, rudder: -5.42, tail: -6.2 },
  /** Disc of the propeller, and the engine's thrust line. */
  prop: { x: 2.95, y: 1.95, r: 1.3, blades: 3 },
  cabin: { x0: -2.1, x1: 1.45, half: 0.6, floor: 1.3, roof: 2.72 },
  /** Forward doors to both sides, aft doors behind the strut. Out of them one steps down over the strut onto the float. */
  doors: [{ x0: 0.42, x1: 1.12 }, { x0: -1.25, x1: -0.35 }],
  /** One per role: pilot front left, then beside, then two rows. `y` is the cushion; everybody looks forward. */
  seats: [{ x: 0.52, y: 1.8, z: -0.3 }, { x: 0.52, y: 1.8, z: 0.3 }, { x: -0.52, y: 1.76, z: -0.3 }, { x: -0.52, y: 1.76, z: 0.3 }, { x: -1.42, y: 1.76, z: -0.3 }, { x: -1.42, y: 1.76, z: 0.3 }],
  /** Yokes: middle of the wheel at rest; it moves 16 cm along x with the elevator and turns 70 degrees with the ailerons. */
  yoke: { x: 0.98, y: 2.1, z: 0.3, r: 0.16 }, panel: { x: 1.2, top: 2.4 }, eye: { x: 0.56, y: 2.62, z: -0.3 },
};

/** Water one float pushes aside and where, below a level surface at height `y`. */
export function floats(y = 0, n = 240, F: Pick<typeof FLOAT, 'bow' | 'stern' | 'keel' | 'halfAt' | 'rise'> = FLOAT): { volume: number; x: number } {
  const d = (F.bow - F.stern) / n; let V = 0, M = 0;
  for (let i = 0; i < n; i++) { const x = F.stern + (i + 0.5) * d, k = F.keel(x) - y, h = F.halfAt(x), c = k + h * F.rise(x); if (k >= 0) continue; const a = c < 0 ? h * (c - k) - 2 * h * c : (k * k) / F.rise(x); V += a * d; M += a * d * x; }
  return { volume: V, x: M / V };
}
