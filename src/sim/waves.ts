import { G, TAU, bearingVec, mulberry, wrap } from './math.ts';

/**
 * Directional sea state built from trochoidal (Gerstner) components. Wavelengths and
 * directions are fixed per session; amplitudes follow a fetch-limited JONSWAP-style
 * spectrum for the current wind. The water shader evaluates the same sum.
 */
export const WAVES = 20;
const SWELLS = 2;
/** Horizontal/vertical orbit ratio; 1 is a pure trochoid, a little less avoids looping crests. */
export const CHOP = 0.85;
const FETCH = 16000;

export interface WaveSample { h: number; sx: number; sz: number; vx: number; vy: number; vz: number; /** Trochoid shift back to the rest position. */ dx: number; dz: number }

export class WaveField {
  readonly kx = new Float64Array(WAVES);
  readonly kz = new Float64Array(WAVES);
  readonly k = new Float64Array(WAVES);
  readonly w = new Float64Array(WAVES);
  readonly phase = new Float64Array(WAVES);
  readonly amp = new Float64Array(WAVES);
  readonly bearing = new Float64Array(WAVES);
  private readonly ph0 = new Float64Array(WAVES);
  /** Significant wave height of the wind sea, metres. */
  hs = 0;
  private t = 0;
  /** Where the origin of the region's coordinates lies on the water the waves were laid out for, and -1 after a pole, where all directions are reversed. */
  private ox = 0; private oz = 0; private s = 1;

  constructor(seed: number, windFrom: number) {
    const rnd = mulberry(seed + 7);
    for (let i = 0; i < WAVES; i++) {
      const swell = i < SWELLS;
      const u = (i - SWELLS) / (WAVES - SWELLS - 1);
      const L = swell ? 95 - i * 27 : 52 * Math.pow(1.9 / 52, u) * (0.93 + rnd() * 0.14);
      const spread = swell ? 0.25 : 0.35 + 0.6 * u;
      const side = (i % 2 ? 1 : -1) * (0.15 + 0.85 * rnd());
      const b = windFrom + Math.PI + side * spread;
      const [ux, uz] = bearingVec(b);
      const k = TAU / L;
      this.k[i] = k; this.kx[i] = ux * k; this.kz[i] = uz * k;
      this.w[i] = Math.sqrt(G * k);
      this.bearing[i] = b;
      this.ph0[i] = rnd() * TAU;
    }
  }

  update(t: number, wind: number, windFrom: number, swell: number) {
    this.t = t;
    const U = Math.max(wind, 0.5), X = (G * FETCH) / (U * U);
    this.hs = ((0.283 * U * U) / G) * Math.tanh(0.0125 * Math.pow(X, 0.42));
    const Tp = ((7.54 * U) / G) * Math.tanh(0.077 * Math.pow(X, 0.25));
    const wp = TAU / Tp;
    let sum = 0;
    for (let i = SWELLS; i < WAVES; i++) {
      const r = wp / this.w[i];
      const S = Math.pow(this.w[i], -5) * Math.exp(-1.25 * r ** 4);
      const c = Math.max(0, Math.cos(wrap(this.bearing[i] - windFrom - Math.PI)));
      const v = S * this.w[i] * c * c;
      this.amp[i] = v; sum += v;
    }
    for (let i = SWELLS; i < WAVES; i++) this.amp[i] = Math.sqrt((2 * this.amp[i]) / (sum || 1)) * (this.hs / 4);
    for (let i = 0; i < SWELLS; i++) this.amp[i] = (swell / 4) * (i ? 0.8 : 1.1);
    for (let i = 0; i < WAVES; i++) this.phase[i] = this.ox || this.oz ? (this.ph0[i] - this.w[i] * t + this.s * (this.kx[i] * this.ox + this.kz[i] * this.oz)) % TAU : (this.ph0[i] - this.w[i] * t) % TAU;
  }
  /** New coordinates for the same water. */
  moor(ox: number, oz: number, s: number) { if (s !== this.s) for (let i = 0; i < WAVES; i++) { this.kx[i] = -this.kx[i]; this.kz[i] = -this.kz[i]; this.bearing[i] += Math.PI; } this.ox = ox; this.oz = oz; this.s = s; for (let i = 0; i < WAVES; i++) this.phase[i] = (this.ph0[i] - this.w[i] * this.t + s * (this.kx[i] * ox + this.kz[i] * oz)) % TAU; }

  /** Surface height at a fixed world point. `cut` (rad/m) filters waves too short for the hull to feel. */
  height(x: number, z: number, atten = 1, cut = 1e9) {
    let x0 = x, z0 = z, h = 0;
    for (let it = 0; it < 3; it++) {
      let dx = 0, dz = 0; h = 0;
      for (let i = 0; i < WAVES; i++) {
        const a = this.amp[i] / (1 + (this.k[i] / cut) ** 4);
        const th = this.kx[i] * x0 + this.kz[i] * z0 + this.phase[i];
        const s = (Math.sin(th) * a * CHOP) / this.k[i];
        dx += this.kx[i] * s; dz += this.kz[i] * s;
        h += a * Math.cos(th);
      }
      x0 = x + dx * atten; z0 = z + dz * atten;
    }
    return h * atten;
  }

  /** Height, slope and orbital velocity at the surface. */
  sample(x: number, z: number, atten: number, cut: number, o: WaveSample) {
    let dx = 0, dz = 0;
    for (let i = 0; i < WAVES; i++) {
      const a = this.amp[i] / (1 + (this.k[i] / cut) ** 4);
      const s = (Math.sin(this.kx[i] * x + this.kz[i] * z + this.phase[i]) * a * CHOP * atten) / this.k[i];
      dx += this.kx[i] * s; dz += this.kz[i] * s;
    }
    const x0 = x + dx, z0 = z + dz;
    o.dx = dx; o.dz = dz;
    o.h = o.sx = o.sz = o.vx = o.vy = o.vz = 0;
    for (let i = 0; i < WAVES; i++) {
      const a = (this.amp[i] * atten) / (1 + (this.k[i] / cut) ** 4);
      const th = this.kx[i] * x0 + this.kz[i] * z0 + this.phase[i];
      const c = Math.cos(th) * a, s = Math.sin(th) * a, v = (this.w[i] * c) / this.k[i];
      o.h += c;
      o.sx -= this.kx[i] * s; o.sz -= this.kz[i] * s;
      o.vx += this.kx[i] * v; o.vz += this.kz[i] * v;
      o.vy += this.w[i] * s;
    }
    return o;
  }
  /** Orbital velocity at a depth, for foils. Short waves die out quickly, so most terms are skipped. x, z: rest position. */
  orbit(x: number, z: number, depth: number, atten: number, o: Float64Array, at: number) {
    let h = 0, vx = 0, vy = 0, vz = 0;
    const d = depth > 0 ? depth : 0;
    for (let i = 0; i < WAVES; i++) {
      if (this.amp[i] < 1e-4) continue;
      const th = this.kx[i] * x + this.kz[i] * z + this.phase[i], a = this.amp[i] * atten, c = Math.cos(th) * a;
      h += c;
      const kd = this.k[i] * d;
      if (kd > 4) continue;
      const e = this.w[i] * Math.exp(-kd), v = (e * c) / this.k[i];
      vx += this.kx[i] * v; vz += this.kz[i] * v; vy += e * a * Math.sin(th);
    }
    o[at] = h; o[at + 1] = vx; o[at + 2] = vy; o[at + 3] = vz;
  }
  get time() { return this.t; }
}
