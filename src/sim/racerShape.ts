import { clamp, lerp, smooth } from './math.ts';
import type { FloatLines } from './floatplane.ts';

/** Lines and layout of the racing seaplane of 1934, body axes with the centre of gravity at x = 0 and the water at y = 0 when she lies still. Length 8.32 m, span 9.48 m and wing area 15 m² are as published; the rest is read off photographs and estimated. Physics and model read the same figures. Metres. */

/** One of the two long floats: slender, pointed at both ends, a low step and little to spare above the water. */
export const SKATE: FloatLines = {
  bow: 3.55, step: -0.5, stern: -3.8, half: 0.42, z: 1.2, draft: 0.56,
  halfAt(x: number): number { return this.half * (x >= this.step ? Math.sqrt(Math.max(0, 1 - clamp((x - 0.2) / (this.bow - 0.2), 0, 1) ** 2.1)) : lerp(0.98, 0.2, clamp((this.step - x) / (this.step - this.stern), 0, 1) ** 1.7)); },
  keel(x: number, before?: boolean): number { return before ?? x >= this.step ? -this.draft + (0.05 + this.draft) * clamp((x - 0.3) / (this.bow - 0.3), 0, 1) ** 2.5 : -this.draft + 0.06 + 0.13 * (this.step - x); },
  rise(x: number): number { return x >= this.step ? lerp(0.56, 1.05, clamp((x - 0.6) / (this.bow - 0.6), 0, 1)) : 0.58; },
  chine(x: number, before?: boolean): number { return this.keel(x, before) + this.halfAt(x) * this.rise(x); },
  deck(x: number): number { return lerp(0.12, 0.2, clamp((x - this.stern) / 3.5, 0, 1)) - 0.06 * clamp((x - 1.2) / (this.bow - 1.2), 0, 1) ** 2; }, walk: [-2.6, 1.6],
  /** Small water rudders. Whether the real one had any is not known; she would not find a buoy without. */
  rudder: { x: -3.81, y: 0.1, deep: 0.5, chord: 0.2 },
  cleats: [2.6, -0.3, -2.7],
};

/** Everything above the floats. */
export const RACER = {
  nose: 4.05, tail: -4.27, top: 2.8, span: 9.48, cg: 1.22,
  /** Height of the chord at the root, dihedral and angle to the body (radians); see `plan` for the outline. */
  wing: { y: 1.2, dihedral: 0.04, incidence: 0.035 },
  aileron: { z0: 2.55, z1: 4.4, chord: 0.24 },
  /** Leading edge and chord at a distance from the middle: little taper, round tips; 15 m² with the part inside the body. */
  plan(z: number): [le: number, chord: number] { const a = Math.min(4.74, Math.abs(z)), r = Math.sqrt(Math.max(0, 1 - clamp((a - 3.55) / 1.19, 0, 1) ** 2.4)), c = lerp(1.9, 1.39, a / 4.74), le = 0.62 - 0.045 * a; return [le - 0.42 * c * (1 - r), c * (0.04 + 0.96 * r)]; },
  /** The coolers lie flush in the skin of the wing from the body to here. */
  coolers: 4.0,
  tailplane: { le: -3.02, chord: 1.0, tip: 0.6, y: 1.62, half: 1.42, elevator: 0.42 }, fin: { le: -2.75, y0: 1.75, y1: 2.8, y2: 0.98, rudder: -3.72, tail: -4.27 },
  /** Two discs, one close behind the other, turning against each other. */
  prop: { x: 3.7, x2: 3.46, y: 1.55, r: 1.29, blades: 2 },
  cockpit: { x0: -1.72, x1: -0.82, half: 0.29, floor: 1.2, sill: 1.86 },
  seats: [{ x: -1.42, y: 1.3, z: 0 }], stick: { x: -1.02, y: 1.28 }, panel: { x: -0.86, y: 1.72, top: 1.9 }, eye: { x: -1.36, y: 2.08, z: 0 },
};
/** Half width of the wing's shadow and other rough uses. */
export const MEAN = 15 / RACER.span;
export const inWing = (x: number, z: number) => { const [le, c] = RACER.plan(z); return smooth(0, 0.05, le - x) * smooth(0, 0.05, x - le + c); };
