import { G } from './math.ts';

/** Ships whose waves are felt and drawn at the same time. */
export const WASHES = 4;
/** How far behind a ship its waves reach, metres. */
const FAR = 900;

/**
 * The waves ships leave behind: the two trains of steep crests along the arms of the V, and lower ones straight across it.
 * They stand still relative to the ship, so place and speed are all it takes. The water shader evaluates the same sum (render/wash.ts).
 * The trail bends with the ship's track, taken as one arc.
 */
export class Wash {
  n = 0;
  /** Bow x, z and heading as a unit vector. */
  readonly a = new Float32Array(WASHES * 4);
  /** g / v², strength, beam, bend of the track (1/m, positive to starboard). */
  readonly b = new Float32Array(WASHES * 4);
  /** Length, foam, speed. */
  readonly c = new Float32Array(WASHES * 4);
  clear() { this.n = 0; }
  add(x: number, z: number, hx: number, hz: number, v: number, amp: number, beam: number, bend: number, loa: number, foam: number) {
    if (this.n >= WASHES) return; const i = this.n++ * 4, A = this.a, B = this.b, C = this.c;
    A[i] = x + hx * loa * 0.5; A[i + 1] = z + hz * loa * 0.5; A[i + 2] = hx; A[i + 3] = hz; B[i] = G / Math.max(1, v * v); // the highest crest, near the hull, then stands `amp` high
    B[i + 1] = amp * 1.6; B[i + 2] = beam; B[i + 3] = bend; C[i] = loa; C[i + 1] = foam; C[i + 2] = v;
  }
  /** Height the ships add to the sea at a place. */
  height(x: number, z: number): number {
    let h = 0; const { a, b } = this;
    for (let q = 0; q < this.n; q++) {
      const i = q * 4, dx = x - a[i], dz = z - a[i + 1], X = -(dx * a[i + 2] + dz * a[i + 3]); if (X < 0 || X > FAR) continue;
      const Y = Math.abs(dz * a[i + 2] - dx * a[i + 3] - 0.5 * b[i + 3] * X * X), k = b[i], w = b[i + 2]; if (Y > 0.36 * X + w * 2 + 12) continue;
      const sd = w * 0.45 + 0.055 * X, e = (Y - w * 0.5 - 0.325 * X) / sd, on = Math.min(1, X / (w * 0.8)) * Math.min(1, (FAR - X) / 300), fall = 1 / Math.cbrt(1 + X * k * 0.6);
      h += b[i + 1] * on * fall * (Math.exp(-e * e) * Math.cos(k * (0.866 * Y - 1.2247 * X)) + 0.3 * Math.exp(-((Y / (0.2 * X + w)) ** 2)) * Math.cos(k * X));
    }
    return h;
  }
}
