import { clamp, lerp } from './math.ts';

/** The motor glider's lines and layout. Body axes: x = 0 under the centre of gravity, y = 0 at the foot of the main wheel when it is down. Physics and model read the same figures. Metres and radians. */
export const GLIDER = {
  /** Tip of the nose, trailing edge of the rudder, upper side of the tailplane, tip to tip, height of the centre of gravity. */
  nose: 2.75, tail: -5.75, top: 1.98, span: 18, cg: 0.78,
  /** Stations out along the wing: distance from the middle, leading edge, chord. Area 16.5 m². `y` is the height of the chord at the middle, on a straight unloaded wing. */
  wing: { y: 1.04, dihedral: 0.052, incidence: 0.03, at: [[0, 0.33, 1.12], [5, 0.29, 0.98], [7.6, 0.17, 0.74], [8.7, 0.0, 0.5], [9, -0.1, 0.38]] as [z: number, le: number, chord: number][], /** Height of the winglet above the tip. */ winglet: 0.46 },
  /** Along the span; `chord` is the share behind the hinge. */
  aileron: { z0: 5.1, z1: 8.55, chord: 0.17 },
  /** Plates that rise out of the upper side: span, place along the chord, height when out. */
  brake: { z0: 2.75, z1: 4.2, at: 0.52, high: 0.17 },
  tailplane: { le: -4.93, chord: 0.52, tip: 0.3, y: 1.95, half: 1.6, elevator: 0.3 }, fin: { y0: 0.9, y1: 1.93, root: -4.55, le: -4.88, hinge: -5.38, tail: -5.75 },
  /** Main wheel: axle when down, radius; it goes up by `lift` into the body behind doors. Tail wheel: foot. Nose and wing tips have rubbing strips. */
  wheel: { x: 0.12, r: 0.19, lift: 0.34 }, tailwheel: { x: -5.12, y: 0.5 }, skid: { x: 2.05, y: 0.37 },
  /** The engine sits in the body, the propeller on a pylon that swings up out of a hatch about its foot, from lying aft (0) to upright (1). */
  pylon: { x: -0.82, y: 0.84, long: 1.42, r: 0.78 }, hatch: { x0: -2.95, x1: -0.66, half: 0.15 },
  /** One behind the other, on their backs. The first is the pilot's. `y` is under the seat. */
  seats: [{ x: 1.62, y: 0.42, z: 0, back: 0.62 }, { x: 0.52, y: 0.47, z: 0, back: 0.5 }], canopy: { x0: -0.42, x1: 2.12 }, eye: { x: 1.13, y: 1.13, z: 0 },
  /** Leading edge and chord at a distance from the middle. */
  plan(z: number): [le: number, chord: number] { const W = this.wing.at, a = Math.min(Math.abs(z), 9); let i = 1; while (i < W.length - 1 && a > W[i][0]) i++; const p = W[i - 1], q = W[i], t = clamp((a - p[0]) / (q[0] - p[0]), 0, 1); return [lerp(p[1], q[1], t), lerp(p[2], q[2], t)]; },
  /** How far a wing under load has come up at a distance from the middle; `tip` is that at the very end. */
  bent(z: number, tip: number) { const a = Math.max(0, Math.abs(z) - 0.4) / 8.6; return tip * a * a * (1.5 - 0.5 * a); },
};
