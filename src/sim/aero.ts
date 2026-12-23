import { DEG, clamp, smooth, table } from './math.ts';

const A = [0, 4, 8, 12, 18, 25, 32, 45, 60, 75, 90].map((d) => d * DEG);
/** Soft sail: nothing until it fills, peaks near 22 deg, then separates. */
const CL = [0, 0.12, 0.72, 1.14, 1.45, 1.5, 1.35, 1.08, 0.74, 0.38, 0];
const CD = [0.07, 0.07, 0.05, 0.055, 0.09, 0.2, 0.4, 0.74, 1.02, 1.2, 1.27];
/** Double-skinned or fully battened sail: works from zero incidence, clean until it stalls. */
const WCL = [0, 0.4, 0.8, 1.17, 1.62, 1.75, 1.5, 1.1, 0.74, 0.38, 0];
const WCD = [0.01, 0.011, 0.016, 0.028, 0.07, 0.2, 0.4, 0.74, 1.02, 1.2, 1.27];
const KA = [0, 8, 15, 22, 30, 38, 48, 62, 78, 90].map((d) => d * DEG);
const KCL = [0, 0.08, 0.6, 1.15, 1.5, 1.58, 1.42, 1.1, 0.55, 0.1];
const KCD = [0.09, 0.09, 0.12, 0.2, 0.32, 0.5, 0.78, 1.08, 1.28, 1.34];

/** Lift and drag for |angle of attack| 0..PI/2. */
export const sailCl = (a: number, kite: boolean, stiff = false) => (kite ? table(KA, KCL, a) : table(A, stiff ? WCL : CL, a));
export const sailCd = (a: number, kite: boolean, stiff = false) => (kite ? table(KA, KCD, a) : table(A, stiff ? WCD : CD, a));

/** Square sail on its yard: baggy, leaky at the edges and working in the lee of its own mast, so it fills late and drags more, but pushes well before the wind. */
const SCL = [0, 0.05, 0.34, 0.7, 1.0, 1.18, 1.18, 1.0, 0.7, 0.36, 0];
const SCD = [0.11, 0.11, 0.1, 0.11, 0.17, 0.3, 0.48, 0.8, 1.08, 1.24, 1.3];
export const squareCl = (a: number) => table(A, SCL, a);
export const squareCd = (a: number) => table(A, SCD, a);

export interface FoilOut { cl: number; cd: number; stall: number }
/** Finite-span symmetric section with stall. `ar` is effective aspect ratio. */
export function foil(alpha: number, ar: number, cd0: number, clMul: number, o: FoilOut): FoilOut {
  let a = alpha, rev = 1;
  if (a > Math.PI / 2) { a -= Math.PI; rev = 0.75; } else if (a < -Math.PI / 2) { a += Math.PI; rev = 0.75; }
  const slope = (2 * Math.PI * ar * 1.1) / (ar + 2);
  const abs = Math.abs(a);
  // Low aspect ratio stalls later but more gently.
  const as = (13.5 + 9 / (ar + 0.6)) * DEG * clMul;
  const st = smooth(as, as + 9 * DEG, abs);
  const att = slope * Math.sin(abs), sep = 1.05 * Math.sin(2 * abs);
  const cl = (att * (1 - st) + sep * st) * rev;
  o.cl = a < 0 ? -cl : cl;
  o.cd = cd0 + (1 - st) * ((att * att) / (Math.PI * ar * 0.88) + 0.012 * (abs / as) ** 2) + st * 1.9 * Math.sin(abs) ** 2;
  o.stall = st;
  return o;
}

const FN = [0, 0.15, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.6, 0.7, 0.8, 1.0, 1.3, 1.7, 2.2, 3];
/** Residuary resistance / displacement weight against Froude number. */
const R_DISP = [0, 0.0002, 0.0012, 0.0028, 0.0064, 0.0155, 0.038, 0.075, 0.115, 0.145, 0.17, 0.21, 0.27, 0.35, 0.45, 0.6];
const R_PLANE = [0, 0.0002, 0.0014, 0.0034, 0.0078, 0.0155, 0.026, 0.036, 0.048, 0.054, 0.057, 0.06, 0.066, 0.08, 0.105, 0.16];
export const residuary = (fn: number, planing: boolean) => table(FN, planing ? R_PLANE : R_DISP, fn);

/** ITTC-57 friction line with a form factor. */
export const friction = (v: number, len: number) => {
  const re = Math.max(2e4, (v * len) / 1.1e-6);
  return (0.075 / (Math.log10(re) - 2) ** 2) * 1.12;
};

/** Angle of attack giving the most drive for a given apparent wind angle, less a cost for heeling force. */
export function bestAlpha(awa: number, kite: boolean, sideCost: number, stiff = false, square = false) {
  let best = 14 * DEG, bv = -1e9;
  const s = Math.sin(awa), c = Math.cos(awa);
  for (let d = 5; d <= 90; d += d < 34 ? 1.5 : 6) {
    const a = d * DEG, L = square ? squareCl(a) : sailCl(a, kite, stiff), D = (square ? squareCd(a) : sailCd(a, kite, stiff)) + (L * L) / 16;
    const v = L * s - D * c - sideCost * Math.abs(L * c + D * s);
    if (v > bv) { bv = v; best = a; }
  }
  return clamp(best, 5 * DEG, Math.PI / 2);
}

export interface Tales { windward: number; leeward: number; leech: number }
/**
 * What the wool on a sail shows: 0 streams aft, 1 has lost the flow. `alpha` is the angle of attack in degrees, positive when
 * the sail is filled from its proper side. Wool on the windward side lifts first when the sheet is out too far, on the leeward side when it is in too far.
 */
export function tales(alpha: number, stiff = false, o: Tales = { windward: 0, leeward: 0, leech: 0 }): Tales {
  const lost = smooth(24, 31, alpha), aback = 1 - smooth(-14, -6, alpha);
  o.windward = stiff ? 1 - smooth(1, 5, alpha) : 1 - smooth(5.5, 11, alpha);
  o.leeward = Math.max(lost, aback); o.leech = Math.max(lost, 1 - smooth(1, 6, stiff ? alpha + 3 : alpha));
  return o;
}
