export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;
export const KN = 1.943844; // m/s -> knots
export const G = 9.81;
export const RHO_W = 1025;
export const RHO_A = 1.225;

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Wrap to (-PI, PI]. */
export const wrap = (a: number) => {
  a %= TAU;
  return a > Math.PI ? a - TAU : a <= -Math.PI ? a + TAU : a;
};
export const wrapPos = (a: number) => ((a % TAU) + TAU) % TAU;
export const approach = (v: number, target: number, step: number) =>
  v < target ? Math.min(v + step, target) : Math.max(v - step, target);

/** Piecewise-linear table lookup; xs ascending. */
export function table(xs: readonly number[], ys: readonly number[], x: number): number {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) {
    if (x <= xs[i]) return ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1]);
  }
  return ys[ys.length - 1];
}

/** Compass bearing (0 = north = -z, clockwise) to a unit vector on the water plane. */
export const bearingVec = (b: number): [number, number] => [Math.sin(b), -Math.cos(b)];
export const vecBearing = (x: number, z: number) => wrapPos(Math.atan2(x, -z));

export function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(x: number, y: number, seed: number) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Value noise in [-1, 1]; `period` > 0 makes it tile. */
export function vnoise(x: number, y: number, seed: number, period = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const p = (i: number) => (period ? ((i % period) + period) % period : i);
  const x0 = p(xi), x1 = p(xi + 1), y0 = p(yi), y1 = p(yi + 1);
  const a = hash2(x0, y0, seed), b = hash2(x1, y0, seed), c = hash2(x0, y1, seed), d = hash2(x1, y1, seed);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}

/** Seamlessly tiling noise field, shared by the physics and the water shader. */
export class NoiseTile {
  readonly size = 256;
  readonly data = new Float32Array(256 * 256);
  constructor(seed: number) {
    for (let y = 0; y < 256; y++)
      for (let x = 0; x < 256; x++) {
        let v = 0, amp = 0.6;
        for (let o = 0, f = 4; o < 4; o++, f *= 2, amp *= 0.5) v += amp * vnoise((x / 256) * f, (y / 256) * f, seed + o, f);
        this.data[y * 256 + x] = clamp(v * 1.35, -1, 1);
      }
  }
  /** u, v in tile units. */
  sample(u: number, v: number) {
    const x = (u - Math.floor(u)) * 256, y = (v - Math.floor(v)) * 256;
    const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi;
    const x1 = (xi + 1) & 255, y1 = (yi + 1) & 255, d = this.data;
    const a = d[yi * 256 + xi], b = d[yi * 256 + x1], c = d[y1 * 256 + xi], e = d[y1 * 256 + x1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + e) * fx * fy;
  }
}
