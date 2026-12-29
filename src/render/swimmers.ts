import * as THREE from 'three';
import { smooth, vnoise } from '../sim/math.ts';
import { quality } from './assets.ts';
import { Shape, blend, hex, type Node, type RGB } from './animalShapes.ts';
import { FOG_GLSL, HAZE_GLSL, PANO_GLSL } from './glsl.ts';
import { hazed, type Atmosphere } from './sky.ts';

export type SwimmerKind = 'porpoise' | 'whitebeak' | 'orca' | 'orcaCow' | 'bottlenose' | 'spotted' | 'striped' | 'common' | 'humpback' | 'fin' | 'sperm' | 'minke' | 'seal' | 'turtle' | 'ray';
/** Skin colour by distance from the nose (0..1) and how far down the side (0 back .. 1 belly). */
type Skin = (n: number, v: number) => RGB;
interface Plan {
  L: number;
  /** From the nose, in body lengths: distance, back, belly, half width. */
  body: [number, number, number, number][];
  /** Squareness of the sections, 1 = ellipse. */
  box?: (s: number) => number;
  skin: Skin; fin: RGB;
  /** Distance from the nose at the front of the base, height, base length, backward sweep of the tip; all in body lengths. */
  dorsal: [number, number, number, number] | null; dorsalPaint?: (t: number, c: number) => RGB; blunt?: number;
  /** Root distance from the nose, height of the root, length, width, angle down, angle back. */
  flipper: [number, number, number, number, number, number]; flipperPaint?: (t: number, c: number, top: boolean) => RGB; knobs?: number;
  /** Half span, root chord, notch depth, sweep. */
  fluke: [number, number, number, number]; flukePaint?: (t: number, c: number, top: boolean) => RGB;
  /** Eye: distance from the nose, down the side; radius in metres. */
  eye: [number, number, number]; gloss?: number;
  extra?: (g: Shape, L: number) => void;
}
const F = (c: RGB) => () => c;
const n2 = (a: number, b: number, k: number) => vnoise(a * k, b * k * 0.5, 7);
/** Soft edge: 0 above, 1 below. */
const under = (v: number, at: number, w: number) => smooth(at - w, at + w, v);
const mouth = (n: number, v: number, end: number, a: number, rise: number) => n < end && Math.abs(v - (a - rise * smooth(end * 0.55, end, n))) < 0.012 ? 1 : 0;

const dolphin = (beak: number, deep = 1): Plan['body'] => {
  const b = beak, k = (n: number) => b + (n - 0.055) * (1 - b) / 0.945;
  return [[0, -0.004, -0.012, 0.004], [b * 0.14, 0.006, -0.02, 0.014], [b * 0.55, 0.01, -0.026, 0.019], [b * 0.95, 0.014, -0.034, 0.025], [k(0.062), 0.026, -0.04, 0.033], [k(0.078), 0.052, -0.048, 0.047], [k(0.11), 0.07, -0.063 * deep, 0.062], [k(0.18), 0.083 * deep, -0.082 * deep, 0.077], [k(0.28), 0.094 * deep, -0.096 * deep, 0.088], [k(0.4), 0.097 * deep, -0.1 * deep, 0.088], [k(0.52), 0.088 * deep, -0.088 * deep, 0.076], [k(0.65), 0.068, -0.063, 0.053], [k(0.78), 0.044, -0.038, 0.029], [k(0.88), 0.028, -0.022, 0.0145], [k(0.95), 0.016, -0.013, 0.0095], [1, 0.005, -0.005, 0.006]];
};
const PLANS: Record<SwimmerKind, () => Plan> = {
  bottlenose: () => {
    const back = hex(0x4b545c), side = hex(0x7e888e), belly = hex(0xd3cec6);
    return { L: 2.8, body: dolphin(0.058, 1.04), fin: hex(0x434c54), dorsal: [0.42, 0.092, 0.125, 0.105], flipper: [0.215, -0.5, 0.15, 0.062, 0.75, 0.75], fluke: [0.115, 0.075, 0.018, 0.075], eye: [0.118, 0.56, 0.021],
      skin: (n, v) => { const w = n2(n, v, 30) * 0.03, cape = blend(back, side, under(v + w, 0.3 + 0.16 * smooth(0.3, 0.6, n), 0.12)); return blend(blend(cape, belly, under(v + w, 0.74 - 0.12 * smooth(0.1, 0.4, n) + 0.3 * smooth(0.6, 0.85, n), 0.09)), hex(0x2c3236), mouth(n, v, 0.1, 0.56, 0.05) * 0.8); } };
  },
  spotted: () => {
    const back = hex(0x3d454d), side = hex(0x89908f), belly = hex(0xcfcac0);
    return { L: 2.2, body: dolphin(0.075, 0.96), fin: hex(0x363d44), dorsal: [0.43, 0.095, 0.115, 0.11], flipper: [0.225, -0.5, 0.15, 0.056, 0.75, 0.75], fluke: [0.115, 0.07, 0.018, 0.075], eye: [0.135, 0.55, 0.018],
      skin: (n, v) => {
        const base = blend(blend(back, side, under(v, 0.34 + 0.1 * smooth(0.35, 0.6, n) - 0.16 * smooth(0.45, 0.62, n) * smooth(0.8, 0.6, n), 0.07)), belly, under(v, 0.68 + 0.2 * smooth(0.6, 0.85, n), 0.08));
        const sp = smooth(0.42, 0.56, vnoise(n * 150, v * 40, 13)) * smooth(0.12, 0.35, n); return n < 0.012 ? belly : blend(blend(base, v < 0.5 ? hex(0xb4b8b5) : hex(0x5d656a), sp * 0.5), hex(0x2a2f33), mouth(n, v, 0.115, 0.56, 0.05) * 0.8);
      } };
  },
  common: () => {
    const back = hex(0x2f353b), buff = hex(0xc4ab78), grey = hex(0x959da0), belly = hex(0xe9e7e0);
    return { L: 2.2, body: dolphin(0.075, 0.95), fin: hex(0x2b3036), dorsal: [0.43, 0.095, 0.115, 0.1], flipper: [0.225, -0.5, 0.145, 0.052, 0.75, 0.75], fluke: [0.115, 0.07, 0.018, 0.075], eye: [0.135, 0.55, 0.018],
      // The crossing cape makes an hourglass: tawny in front, grey behind, a dark V below the fin.
      skin: (n, v) => {
        const V = 0.3 + 0.26 * (1 - Math.min(1, Math.abs(n - 0.49) / 0.27)), panel = blend(buff, grey, smooth(0.46, 0.52, n));
        let c = blend(back, panel, under(v, V, 0.022)); c = blend(c, belly, under(v, 0.62 + 0.24 * smooth(0.55, 0.85, n) - 0.04 * smooth(0.2, 0.45, n), 0.03));
        if (n > 0.06 && n < 0.22) c = blend(c, back, smooth(0.02, 0.008, Math.abs(v - (0.56 + (n - 0.13) * 1.1))) * 0.7); if (n < 0.075) c = blend(c, back, under(-v, -0.5, 0.05) * 0.9);
        const e = Math.hypot((n - 0.135) * 2.2, (v - 0.55) * 0.5); return blend(c, back, smooth(0.032, 0.02, e));
      } };
  },
  striped: () => {
    const back = hex(0x37424e), grey = hex(0x8e979c), belly = hex(0xeceae6), dark = hex(0x20262d);
    return { L: 2.3, body: dolphin(0.066, 1), fin: hex(0x2c343d), dorsal: [0.43, 0.092, 0.115, 0.1], flipper: [0.22, -0.5, 0.145, 0.054, 0.75, 0.75], fluke: [0.115, 0.07, 0.018, 0.075], eye: [0.128, 0.54, 0.018],
      // Dark line from the eye to the vent, pale blaze sweeping up towards the fin.
      skin: (n, v) => {
        const blaze = 0.4 - 0.24 * smooth(0.24, 0.46, n), low = 0.42 + 0.1 * smooth(0.5, 0.8, n); let c = blend(back, grey, under(v, n < 0.46 ? blaze : 0.36, 0.03)); if (n > 0.25 && n < 0.8) c = blend(c, back, smooth(0, 0.05, v - (blaze + 0.09)) * smooth(0.02, -0.03, v - low) * smooth(0.25, 0.34, n) * smooth(0.8, 0.6, n) * 0.8);
        c = blend(c, belly, under(v, 0.63 + 0.05 * smooth(0.6, 0.85, n), 0.03)); const line = 0.55 + 0.2 * smooth(0.13, 0.62, n); if (n > 0.12 && n < 0.66) c = blend(c, dark, smooth(0.028, 0.014, Math.abs(v - line))); if (n > 0.13 && n < 0.25) c = blend(c, dark, smooth(0.02, 0.01, Math.abs(v - (0.56 + (n - 0.13) * 1.5)))); if (n < 0.066) c = back;
        return blend(c, dark, smooth(0.03, 0.02, Math.hypot((n - 0.128) * 2.2, (v - 0.54) * 0.5)));
      } };
  },
  whitebeak: () => {
    const back = hex(0x23282d), pale = hex(0xb3b7b6), belly = hex(0xe6e5e0);
    return { L: 2.9, body: dolphin(0.034, 1.12), fin: hex(0x1f2428), dorsal: [0.41, 0.125, 0.125, 0.135], flipper: [0.2, -0.48, 0.17, 0.06, 0.75, 0.7], fluke: [0.125, 0.08, 0.018, 0.08], eye: [0.1, 0.54, 0.02],
      skin: (n, v) => { const w = n2(n, v, 22) * 0.05; let c = back; const saddle = smooth(0.56, 0.68, n) * smooth(0.98, 0.86, n) * smooth(0.42, 0.28, v + w), streak = smooth(0.05, 0.025, Math.abs(v + w - (0.44 - 0.16 * smooth(0.18, 0.34, n) + 0.14 * smooth(0.4, 0.66, n)))) * smooth(0.12, 0.2, n) * smooth(0.82, 0.68, n); c = blend(c, pale, Math.max(saddle * 0.85, streak * 0.8)); c = blend(c, belly, under(v + w, 0.72 + 0.2 * smooth(0.5, 0.8, n), 0.04)); return n < 0.04 ? blend(belly, back, smooth(0.028, 0.04, n) * under(-v, -0.5, 0.1)) : c; } };
  },
  porpoise: () => {
    const back = hex(0x3a3f45), side = hex(0x7c8184), belly = hex(0xd4d3ce);
    return { L: 1.55, body: [[0, 0.004, -0.02, 0.006], [0.02, 0.03, -0.042, 0.03], [0.06, 0.06, -0.066, 0.054], [0.13, 0.086, -0.09, 0.08], [0.25, 0.106, -0.11, 0.1], [0.38, 0.11, -0.114, 0.1], [0.52, 0.098, -0.1, 0.085], [0.66, 0.074, -0.072, 0.058], [0.8, 0.044, -0.04, 0.03], [0.9, 0.026, -0.022, 0.015], [1, 0.006, -0.006, 0.006]], fin: hex(0x33383d),
      dorsal: [0.47, 0.066, 0.15, 0.115], flipper: [0.2, -0.5, 0.13, 0.055, 0.8, 0.8], fluke: [0.12, 0.075, 0.018, 0.07], eye: [0.075, 0.48, 0.013], skin: (n, v) => { const w = n2(n, v, 26) * 0.1; return blend(blend(back, side, under(v + w, 0.42, 0.14)), belly, under(v + w, 0.66 + 0.14 * smooth(0.55, 0.85, n), 0.09)); } };
  },
  orca: () => orca(true), orcaCow: () => orca(false),
  humpback: () => {
    const K = hex(0x22272b), G = hex(0x3a4146), W = hex(0xdcdcd6);
    return { L: 14, body: [[0, 0.012, -0.01, 0.012], [0.02, 0.026, -0.028, 0.034], [0.07, 0.038, -0.055, 0.056], [0.15, 0.054, -0.085, 0.08], [0.24, 0.074, -0.11, 0.1], [0.34, 0.09, -0.122, 0.11], [0.45, 0.092, -0.115, 0.106], [0.57, 0.08, -0.092, 0.086], [0.7, 0.06, -0.062, 0.055], [0.82, 0.042, -0.038, 0.028], [0.92, 0.026, -0.022, 0.0145], [1, 0.006, -0.006, 0.01]], fin: K, dorsal: [0.6, 0.026, 0.085, 0.07], blunt: 0.35,
      flipper: [0.27, -0.45, 0.31, 0.075, 0.6, 0.65], knobs: 0.16, flipperPaint: (t, c, top) => blend(top ? K : W, top ? W : K, Math.max(0, n2(t, c, 14)) * 0.8 + (top && t > 0.65 ? 0.4 : 0)), fluke: [0.155, 0.105, 0.03, 0.075], flukePaint: (t, c, top) => top ? K : blend(W, K, (c > 0.84 ? 1 : 0) + smooth(0.85, 1, t) + (t < 0.12 ? 1 : 0) + Math.max(0, n2(t + 3, c, 13)) * 0.9), eye: [0.215, 0.58, 0.07], gloss: 0.3,
      skin: (n, v) => { const w = n2(n, v, 24); let c = blend(K, G, 0.4 + w * 0.8); if (n < 0.56 && v > 0.62 + 0.1 * smooth(0.4, 0.56, n)) c = blend(blend(c, W, 0.18 + 0.5 * smooth(0.1, 0.5, n2(n, v, 9))), hex(0x0c0e10), smooth(0.2, 0.75, Math.abs(Math.sin(v * 92)) ) * 0.7); return blend(c, W, smooth(0.62, 0.8, vnoise(n * 160, v * 40, 3)) * 0.5); },
      // Knobbly head: rows of tubercles along the jaws and the top of the snout.
      extra: (g, L) => { for (let i = 0; i < 26; i++) { const row = i % 3, n = 0.012 + (Math.floor(i / 3) / 9) * 0.16, y = (row ? -0.006 - n * 0.05 : 0.022 + n * 0.19), z = row ? (row === 1 ? 1 : -1) * (0.026 + n * 0.3) : 0, r = 0.0042 * L; const x = (0.5 - n) * L; g.loft([[x - r, y * L, r * 0.15, r * 0.15], [x - r * 0.6, y * L, r * 0.8, r * 0.8], [x, y * L, r, r], [x + r * 0.6, y * L, r * 0.8, r * 0.8], [x + r, y * L, r * 0.15, r * 0.15]], 4, 6, F(blend(K, G, 0.8)), { z: [z * L, z * L, z * L, z * L, z * L] }); } } };
  },
  fin: () => {
    const back = hex(0x3b444b), side = hex(0x565f65), belly = hex(0xd6d5cf);
    return { L: 19, body: [[0, 0.004, -0.008, 0.005], [0.03, 0.014, -0.022, 0.022], [0.1, 0.027, -0.044, 0.042], [0.2, 0.044, -0.064, 0.058], [0.32, 0.056, -0.072, 0.065], [0.45, 0.058, -0.07, 0.064], [0.58, 0.053, -0.06, 0.055], [0.7, 0.044, -0.045, 0.039], [0.82, 0.032, -0.03, 0.02], [0.92, 0.019, -0.017, 0.01], [1, 0.005, -0.005, 0.007]], fin: hex(0x333b41), dorsal: [0.71, 0.027, 0.055, 0.07], flipper: [0.29, -0.5, 0.115, 0.03, 0.6, 0.85], fluke: [0.105, 0.065, 0.02, 0.06], eye: [0.185, 0.52, 0.07], gloss: 0.3,
      skin: (n, v) => { const w = n2(n, v, 18) * 0.04; let c = blend(back, side, under(v + w, 0.36, 0.15) * 0.8 + 0.2 * n2(n, v, 40)); const chev = Math.max(smooth(0.016, 0.004, Math.abs(n - (0.23 + v * 0.35))), smooth(0.016, 0.004, Math.abs(n - (0.28 + v * 0.4)))) * smooth(0.5, 0.35, v); c = blend(c, belly, chev * 0.22); c = blend(c, belly, under(v + w, 0.66, 0.06) * (n < 0.93 ? 1 : 0.3)); if (n < 0.55 && v > 0.66) c = blend(c, hex(0x6f7577), smooth(0.4, 0.9, Math.abs(Math.sin(v * 110))) * 0.6); return c; } };
  },
  minke: () => {
    const back = hex(0x2f363b), side = hex(0x5c646a), belly = hex(0xdddcd6), W = hex(0xe4e4de);
    return { L: 8, body: [[0, 0.003, -0.008, 0.004], [0.03, 0.014, -0.024, 0.022], [0.1, 0.033, -0.056, 0.048], [0.2, 0.06, -0.084, 0.075], [0.32, 0.08, -0.098, 0.088], [0.44, 0.084, -0.096, 0.088], [0.57, 0.075, -0.08, 0.073], [0.7, 0.056, -0.055, 0.048], [0.82, 0.037, -0.034, 0.025], [0.92, 0.021, -0.018, 0.012], [1, 0.005, -0.005, 0.007]], fin: back, dorsal: [0.63, 0.046, 0.075, 0.075], flipper: [0.27, -0.5, 0.125, 0.036, 0.6, 0.85], flipperPaint: (t) => t > 0.32 && t < 0.62 ? W : back, fluke: [0.125, 0.075, 0.02, 0.07], eye: [0.165, 0.53, 0.04],
      skin: (n, v) => { const w = n2(n, v, 20) * 0.05; let c = blend(back, side, under(v + w, 0.42, 0.13) * (0.5 + 0.5 * smooth(0.2, 0.4, n))); c = blend(c, belly, under(v + w, 0.68, 0.06)); if (n < 0.46 && v > 0.68) c = blend(c, hex(0x8a8f90), smooth(0.5, 0.9, Math.abs(Math.sin(v * 90))) * 0.5); return c; } };
  },
  sperm: () => {
    const S = hex(0x4a4744), D = hex(0x2f2e2d);
    return { L: 15, body: [[0, 0.045, -0.03, 0.022], [0.008, 0.066, -0.046, 0.044], [0.04, 0.076, -0.056, 0.058], [0.12, 0.08, -0.064, 0.066], [0.24, 0.082, -0.078, 0.075], [0.32, 0.084, -0.1, 0.088], [0.42, 0.088, -0.108, 0.096], [0.54, 0.08, -0.095, 0.084], [0.66, 0.064, -0.07, 0.058], [0.78, 0.047, -0.045, 0.034], [0.9, 0.029, -0.026, 0.016], [1, 0.007, -0.007, 0.011]], box: (s) => 1 - 0.35 * smooth(0.6, 0.85, s), fin: D, dorsal: [0.6, 0.022, 0.1, 0.055], blunt: 0.5, flipper: [0.34, -0.5, 0.1, 0.055, 0.6, 0.6], fluke: [0.14, 0.12, 0.02, 0.06], eye: [0.27, 0.66, 0.05], gloss: 0.42,
      // Skin like a dried plum behind the head.
      skin: (n, v) => { const wr = vnoise(n * 26 + v * 3, v * 60, 5) * smooth(0.28, 0.36, n), c = blend(S, D, 0.35 + 0.55 * wr + 0.25 * n2(n, v, 12)); return n < 0.24 && Math.abs(v - 0.83) < 0.012 ? hex(0xb9b4ac) : n < 0.24 && v > 0.84 ? blend(c, D, 0.6) : blend(c, hex(0x9a958c), smooth(0.45, 0.7, vnoise(n * 70, v * 9, 9)) * smooth(0.35, 0.1, n) * 0.35); },
      extra: (g, L) => { for (const [n, h] of [[0.7, 0.012], [0.745, 0.01], [0.79, 0.009], [0.835, 0.007]]) { const x = (0.5 - n) * L, top = (0.057 - (n - 0.7) * 0.15) * L; g.loft([[x - 0.02 * L, top, 0.002 * L, 0.002 * L], [x, top, h * L, 0.007 * L], [x + 0.02 * L, top, 0.002 * L, 0.002 * L]], 6, 6, F(D)); } g.loft([[(0.5 - 0.02) * L - 0.4, 0.074 * L, 0.02, 0.03], [(0.5 - 0.02) * L - 0.1, 0.07 * L, 0.12, 0.2], [(0.5 - 0.02) * L + 0.05, 0.065 * L, 0.02, 0.04]], 5, 6, F(hex(0x1c1b1a)), { z: [-0.25, -0.25, -0.25] }); } };
  },
  seal: () => {
    const back = hex(0x5d5a52), belly = hex(0xa69f8e), spot = hex(0x2f2d29);
    return { L: 2.1, body: [[0, 0.002, -0.018, 0.012], [0.025, 0.026, -0.036, 0.034], [0.065, 0.046, -0.05, 0.048], [0.12, 0.058, -0.058, 0.056], [0.19, 0.068, -0.076, 0.07], [0.3, 0.1, -0.11, 0.11], [0.43, 0.118, -0.12, 0.132], [0.57, 0.108, -0.108, 0.12], [0.7, 0.082, -0.08, 0.09], [0.82, 0.052, -0.05, 0.056], [0.91, 0.028, -0.028, 0.034], [0.95, 0.012, -0.012, 0.02]], fin: hex(0x4c4942), dorsal: null, flipper: [0.27, -0.45, 0.13, 0.06, 0.9, 0.9], fluke: [0.07, 0.07, 0.05, 0.13], eye: [0.052, 0.36, 0.017], gloss: 0.5,
      skin: (n, v) => { if (n < 0.012) return hex(0x1a1816); const c = blend(back, belly, under(v + n2(n, v, 14) * 0.15, 0.62, 0.2)); return blend(c, spot, smooth(0.18, 0.42, vnoise(n * 46, v * 13, 21) + 0.5 * vnoise(n * 90, v * 27, 22)) * 0.7); } };
  },
  // Spotted eagle ray: a pair of wings with a duck's bill in front and a whip behind.
  ray: () => {
    const back = hex(0x2c2a31), pale = hex(0xd9d6cc), spots = (u: number, v: number) => smooth(0.3, 0.42, vnoise(u, v, 23)), wing = (t: number, c: number, top: boolean): RGB => top ? blend(back, pale, spots(t * 13, c * 11) * 0.75) : blend(pale, back, smooth(0.8, 1, t) * 0.6);
    return { L: 1.2, body: [[0, 0.012, -0.03, 0.05], [0.05, 0.035, -0.045, 0.085], [0.14, 0.085, -0.055, 0.12], [0.3, 0.115, -0.06, 0.2], [0.55, 0.095, -0.05, 0.2], [0.8, 0.045, -0.03, 0.1], [0.96, 0.014, -0.014, 0.025]], fin: back, dorsal: [0.88, 0.05, 0.07, 0.05], flipper: [0.42, 0, 0.92, 0.7, 0.02, 0.28], flipperPaint: wing, fluke: [0.07, 0.09, 0.01, 0.03], eye: [0.12, 0.42, 0.018], gloss: 0.3,
      extra: (g, L) => { g.loft([[-2.4 * L, 0, 0.002 * L, 0.002 * L], [-1.4 * L, -0.01, 0.005 * L, 0.005 * L], [-0.44 * L, 0, 0.012 * L, 0.012 * L]], 12, 5, () => back); },
      skin: (n, v) => v > 0.55 ? pale : blend(back, pale, spots(n * 17, v * 6) * 0.75) };
  },
  turtle: () => {
    const shell = hex(0x5b4a2c), dark = hex(0x2f2718), skin = hex(0x7d7550), pale = hex(0xc8bd8c);
    return { L: 1.15, body: [[0.02, 0.01, -0.03, 0.02], [0.05, 0.045, -0.05, 0.055], [0.12, 0.055, -0.055, 0.065], [0.19, 0.04, -0.05, 0.06], [0.23, 0.05, -0.06, 0.13], [0.3, 0.11, -0.075, 0.27], [0.44, 0.15, -0.085, 0.36], [0.6, 0.145, -0.085, 0.35], [0.76, 0.1, -0.07, 0.25], [0.88, 0.045, -0.05, 0.12], [0.96, 0.005, -0.02, 0.03]], fin: skin, dorsal: null, flipper: [0.27, -0.2, 0.5, 0.15, 0.15, 0.7], flipperPaint: (t, c) => blend(skin, dark, smooth(0.1, 0.35, vnoise(t * 14, c * 5, 3)) * 0.9), fluke: [0.15, 0.09, 0.07, 0.07], eye: [0.09, 0.36, 0.018], gloss: 0.4,
      skin: (n, v) => n < 0.2 ? blend(skin, dark, smooth(0, 0.3, vnoise(n * 50, v * 9, 4)) * 0.8) : v > 0.55 ? pale : blend(shell, dark, Math.max(smooth(0.35, 0.5, Math.abs(((n * 6.5) % 1) - 0.5)), smooth(0.4, 0.5, Math.abs(((v * 5.4) % 1) - 0.5)), smooth(0, 0.6, n2(n, v, 30)) * 0.5) * 0.85) };
  },
};
function orca(bull: boolean): Plan {
  const K = hex(0x101214), W = hex(0xf0efeb), G = hex(0x7f8588);
  return { L: bull ? 7.2 : 5.9, body: [[0, -0.004, -0.022, 0.012], [0.012, 0.022, -0.042, 0.035], [0.05, 0.05, -0.066, 0.06], [0.1, 0.074, -0.082, 0.078], [0.19, 0.098, -0.104, 0.098], [0.3, 0.112, -0.118, 0.11], [0.42, 0.114, -0.12, 0.108], [0.55, 0.1, -0.102, 0.09], [0.68, 0.075, -0.07, 0.06], [0.8, 0.05, -0.042, 0.034], [0.9, 0.03, -0.024, 0.0165], [1, 0.006, -0.006, 0.01]], fin: K,
    dorsal: bull ? [0.36, 0.235, 0.135, 0.105] : [0.38, 0.125, 0.125, 0.125], dorsalPaint: F(K), flipper: [0.215, -0.5, bull ? 0.19 : 0.15, bull ? 0.115 : 0.09, 0.75, 0.6], fluke: [bull ? 0.16 : 0.145, 0.095, 0.02, 0.08], flukePaint: (t, c, top) => top || c > 0.88 || t > 0.93 ? K : W, eye: [0.088, 0.55, 0.03], gloss: 0.24,
    skin: (n, v) => {
      // Eye patch, white chin and belly with the flank lobe running back, grey saddle behind the fin.
      const e = Math.hypot((n - 0.135) / 0.05, (v - (0.43 - (n - 0.135) * 0.7)) / 0.075), belly = 0.7 + 0.1 * smooth(0.06, 0.2, n) - 0.02 * smooth(0.3, 0.42, n), lobe = Math.hypot((n - 0.67) / 0.115, (v - (0.68 - (n - 0.6) * 1.6)) / 0.085);
      let c = K; const sad = Math.hypot((n - 0.56) / 0.075, (v - 0.14) / 0.17); c = blend(c, G, smooth(1.05, 0.75, sad) * smooth(0.02, 0.1, v + 0.06) * 0.9);
      return blend(c, W, Math.max(smooth(1.06, 0.94, e), n < 0.68 ? under(v, belly, 0.012) : 0, smooth(1.05, 0.95, lobe)));
    } };
}

export interface Built { geo: THREE.BufferGeometry; map: THREE.Texture; L: number; gloss: number; /** Half height of the back at mid-body. */ back: number }
const built = new Map<SwimmerKind, Built>();
function build(kind: SwimmerKind): Built {
  const old = built.get(kind); if (old) return old;
  const p = PLANS[kind](), L = p.L, g = new Shape(), X = (n: number) => (0.5 - n) * L, big = L > 5, W: RGB = [1, 1, 1];
  const nodes = p.body.map(([n, t, b, w]) => [X(n), ((t + b) / 2) * L, ((t - b) / 2) * L, w * L] as Node).reverse(), tailEnd = nodes[0][0], len = nodes[nodes.length - 1][0] - tailEnd;
  g.loft(nodes, quality.high ? 76 : 42, quality.high ? 24 : 14, () => W, { box: p.box });
  const at = (n: number) => { const x = X(n), i = Math.min(nodes.length - 1, Math.max(1, nodes.findIndex((q) => q[0] > x))), a = nodes[i - 1], b = nodes[i], f = Math.min(1, Math.max(0, (x - a[0]) / (b[0] - a[0]))); return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f]; };
  if (p.dorsal) {
    // Swept leading edge, hollow trailing edge, rooted a little inside the back.
    const [n0, h, base, rake] = p.dorsal, y0 = Math.min(...[n0, n0 + base].map((n) => { const [c, r] = at(n); return c + r; })) - 0.012 * L, rows: number[][] = [], blunt = p.blunt ?? 0, tall = h > 0.2;
    for (const t of [0, 0.15, 0.35, 0.55, 0.75, 0.9, 0.97, 1]) { const y = y0 + (h + 0.012) * L * t, lead = rake * (tall ? t : t ** 1.35 * 0.86 + 0.14 * t), chord = base * (tall ? 1 - 0.82 * t ** 1.5 : (1 - t) ** (1.05 - blunt * 0.5) * (1 - 0.35 * t) + 0.1 * t * (1 - t)) * (t > 0.96 ? 0.4 : 1) + 0.004; rows.push([t, X(n0 + lead), y, 0, X(n0 + lead + chord), y - (tall ? 0 : 0.02 * L * t * h * 8), 0, 0.09 * base * L * (1 - 0.75 * t), 0]); }
    g.sheet(rows, big ? 16 : 10, 5, [0, 0, 1], p.dorsalPaint ?? F(p.fin));
  }
  {
    const [n, yk, l, w, down, back] = p.flipper, [cy, rh, rw] = at(n), x0 = X(n), y0 = cy + rh * yk, z0 = rw * Math.sqrt(1 - yk * yk) * 0.82, ca = Math.cos(back), sa = Math.sin(back), cd = Math.cos(down), sd = Math.sin(down), rows: number[][] = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14, c = w * L * (0.72 + 0.6 * t - 0.4 * t * t - 0.92 * smooth(0.45, 1.06, t)) + 0.002, knob = p.knobs ? Math.abs(Math.sin(t * 17)) * p.knobs * w * L * (1 - t * 0.6) : 0, q = l * L * t, curve = 0.22 * l * L * t * t;
      // Along the flipper, then out and down from the flank.
      const lead = c * 0.45 + knob - curve, trail = -c * 0.55 - curve, pt = (e: number): [number, number, number] => { const fx = e * ca - q * sa, out = q * ca + e * sa; return [x0 + fx, y0 - out * sd, z0 + out * cd]; }; rows.push([t, ...pt(lead), ...pt(trail), 0.1 * w * L * (1 - 0.7 * t), 0]);
    }
    g.pair(rows, p.knobs ? 34 : 14, 5, [0, cd, sd], p.flipperPaint ?? F(p.fin), [1, x0, y0, z0]);
  }
  {
    const [half, chord, notch, sweep] = p.fluke, x0 = X(1) + (chord - 0.012) * L * 0.8, rows: number[][] = [], y0 = nodes[0][1];
    // Leading edge swept back to a point, trailing edge nearly straight with a notch in the middle.
    const tip = -chord * 0.86 - sweep * 0.45;
    for (const t of [0, 0.06, 0.15, 0.28, 0.42, 0.56, 0.7, 0.82, 0.92, 1]) { const lead = tip * (0.3 * t + 0.7 * t ** 2.1), trail = -chord + notch * smooth(0.14, 0, t) + (tip + chord) * t ** 2.2 - chord * 0.13 * Math.sin(t * 3.14) * (1 - t); rows.push([t, x0 + lead * L, y0, half * L * t, x0 + Math.min(trail, lead - 0.002) * L, y0, half * L * t, 0.11 * chord * L * (1 - 0.8 * t), 0]); }
    g.pair(rows, 18, 6, [0, 1, 0], p.flukePaint ?? F(p.fin), [2, x0 - chord * 0.2 * L, y0, 0]);
  }
  { const [n, v, r] = p.eye, [cy, rh, rw] = at(n), a = v * Math.PI; for (const q of [-1, 1]) { const x = X(n), y = cy + rh * Math.cos(a), z = q * (rw * Math.sin(a) - r * 0.45); g.loft([[x - r, y, r * 0.1, r * 0.1], [x - r * 0.6, y, r * 0.8, r * 0.8], [x, y, r, r], [x + r * 0.6, y, r * 0.8, r * 0.8], [x + r, y, r * 0.1, r * 0.1]], 5, 8, F(hex(0x050505)), { z: [z, z, z, z, z] }); } }
  p.extra?.(g, L);
  const w = quality.high ? 768 : 384, h = quality.high ? 160 : 96, d = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const x = tailEnd + (i / (w - 1)) * len, c = p.skin(0.5 - x / L, 1 - j / (h - 1)), o = (j * w + i) * 4; for (let k = 0; k < 3; k++) d[o + k] = Math.round(Math.min(1, Math.max(0, c[k])) * 255); d[o + 3] = 255; }
  const map = new THREE.DataTexture(d, w, h); map.colorSpace = THREE.SRGBColorSpace; map.minFilter = THREE.LinearMipmapLinearFilter; map.magFilter = THREE.LinearFilter; map.generateMipmaps = true; map.anisotropy = quality.aniso; map.needsUpdate = true;
  // Fins and eyes carry their own colour; their uv marks them.
  const geo = g.build(), uv = geo.attributes.uv, n0 = (quality.high ? 77 * 24 : 43 * 14) + 2, fins = new Float32Array(uv.count); for (let i = n0; i < uv.count; i++) fins[i] = 1; geo.setAttribute('aFin', new THREE.BufferAttribute(fins, 1));
  const mid = at(0.42), b: Built = { geo, map, L, gloss: p.gloss ?? 0.22, back: mid[0] + mid[1] }; built.set(kind, b); return b;
}

/**
 * The spine bends in the shader. aK: bend per metre, its change along the body, swimming stroke, its phase.
 * aM: sideways bend, flipper angle, fluke angle, body length. aW: 0 body, 1 flipper, 2 fluke; hinge xyz.
 */
const SPINE = /* glsl */ `
attribute vec4 aW, aK, aM; attribute float aFin; varying float vFin;
vec2 turn2(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
float spine(float x) { float e = 0.5 - x / aM.w; return aK.x * x + aK.y * x * x + aK.z * (0.1 + e * e) * sin(aK.w + x * 4.4 / aM.w); }
void swim(inout vec3 p, inout vec3 n) {
  float w = abs(aW.x), s = sign(aW.x);
  if (w == 1.0) { vec2 q = vec2(s * p.z - aW.w, p.y - aW.z), m = vec2(s * n.z, n.y); q = turn2(q, aM.y); m = turn2(m, aM.y); p.yz = vec2(q.y + aW.z, s * (q.x + aW.w)); n.yz = vec2(m.y, s * m.x); }
  if (w == 2.0) { float a = aM.z * smoothstep(0.0, 0.02, abs(p.z) / aM.w + 0.004); p.xy = turn2(p.xy - aW.yz, a) + aW.yz; n.xy = turn2(n.xy, a); }
  float x = p.x, X = 0.0, Y = 0.0; for (int i = 0; i < 5; i++) { float a = spine(x * (float(i) + 0.5) / 5.0); X += cos(a) * x / 5.0; Y += sin(a) * x / 5.0; }
  float a = spine(x), c = cos(a), d = sin(a); float side = aM.x * x * x * 0.5;
  p = vec3(X - d * p.y, Y + c * p.y, p.z + side); n = vec3(c * n.x - d * n.y, d * n.x + c * n.y, n.z);
}
`;
const wet = (atm: Atmosphere, b: Built) => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, map: b.map, roughness: b.gloss });
  m.onBeforeCompile = (s) => {
    s.vertexShader = SPINE + s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normal, bp = position; swim(bp, objectNormal); vFin = aFin;').replace('#include <begin_vertex>', 'vec3 transformed = bp;');
    s.fragmentShader = 'varying float vFin;\n' + s.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.rgb *= mix(texture2D(map, vMapUv).rgb, vec3(1.0), step(0.5, vFin));');
  };
  m.customProgramCacheKey = () => 'swimmer'; return hazed(m, atm);
};
/**
 * What shows through the surface. Everything below water is slid along the line of sight up to the surface, so that
 * ordinary depth testing hides it behind hulls and land. aG: water height here, its slope along x and z, strength.
 */
const ghost = (atm: Atmosphere, b: Built) => new THREE.ShaderMaterial({
  uniforms: { ...atm.u, map: { value: b.map } }, transparent: true, depthWrite: false,
  vertexShader: `${SPINE} attribute vec4 aG; attribute vec3 color; varying vec2 vU; varying vec3 vC, vV; varying float vD, vA;
    void main(){ vec3 p = position, n = normal; swim(p, n); vec4 w = instanceMatrix * vec4(p, 1.0); vec3 o = instanceMatrix[3].xyz; float h = aG.x + aG.y * (w.x - o.x) + aG.z * (w.z - o.z), d = h - w.y; vD = d; vFin = aFin; vU = uv; vC = color; vA = aG.w;
      vec3 e = w.xyz; e.y = h - max(d, 0.0) * 0.8; vec3 r = e - cameraPosition; float D = length(r); float k = clamp((cameraPosition.y - h) / max(0.05, cameraPosition.y - e.y), 0.0, 1.0); k = min(k, 1.0 - 0.3 / max(1.0, D)) * 0.996 - 0.35 / max(2.0, D); vV = -r / D;
      gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + r * k, 1.0); }`,
  fragmentShader: `uniform sampler2D map; uniform vec3 uSunDir, uSunCol, uSkyLight; uniform float uCover; varying vec2 vU; varying vec3 vC, vV; varying float vD, vA, vFin; ${PANO_GLSL} ${FOG_GLSL} ${HAZE_GLSL}
    void main(){ if (vD < 0.0) discard; float down = max(0.12, vV.y), F = 0.02 + 0.98 * pow(1.0 - down, 5.0), path = vD * (1.0 + 0.7 / max(0.35, down));
      vec3 light = uSunCol * max(uSunDir.y, 0.0) * 0.318 * (1.0 - 0.93 * smoothstep(0.55, 1.0, uCover)) + uSkyLight, alb = vC * mix(texture2D(map, vU).rgb, vec3(1.0), step(0.5, vFin));
      vec3 water = vec3(0.007, 0.05, 0.05), c = mix(water, alb * 0.75 + vec3(0.01, 0.05, 0.05), exp(-vec3(0.62, 0.2, 0.22) * path)) * light;
      float a = vA * exp(-path * 0.34) * (1.0 - F) * smoothstep(0.0, 0.08, vD); gl_FragColor = vec4(c, a * 0.9);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
/** All animals of one kind in the water: the wet body, and its pale shape below the surface. */
export class School {
  readonly body: THREE.InstancedMesh; readonly under: THREE.InstancedMesh; readonly k: Float32Array; readonly s: Float32Array; readonly g: Float32Array; readonly L: number; readonly back: number; readonly max: number; n = 0; private warm = 4;
  constructor(kind: SwimmerKind, atm: Atmosphere, max: number) {
    const b = build(kind), q = new THREE.BufferGeometry(); q.index = b.geo.index; for (const k of Object.keys(b.geo.attributes)) q.setAttribute(k, b.geo.attributes[k]);
    this.max = max; this.L = b.L; this.back = b.back; const mk = (name: string) => { const a = new Float32Array(max * 4); q.setAttribute(name, new THREE.InstancedBufferAttribute(a, 4).setUsage(THREE.DynamicDrawUsage)); return a; }; this.k = mk('aK'); this.s = mk('aM'); this.g = mk('aG');
    this.body = new THREE.InstancedMesh(q, wet(atm, b), max); this.under = new THREE.InstancedMesh(q, ghost(atm, b), max); this.under.instanceMatrix = this.body.instanceMatrix; this.body.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.body.frustumCulled = this.under.frustumCulled = false; this.body.count = this.under.count = 0; this.under.renderOrder = 12;
  }
  get m() { return this.body.instanceMatrix.array as Float32Array; }
  flush() {
    this.body.count = this.under.count = this.n; this.body.visible = this.under.visible = this.n > 0 || this.warm-- > 0; if (!this.n) return;
    const a = this.body.geometry.attributes; this.body.instanceMatrix.needsUpdate = a.aK.needsUpdate = a.aM.needsUpdate = a.aG.needsUpdate = true; this.n = 0;
  }
  dispose() { this.body.removeFromParent(); this.under.removeFromParent(); this.body.geometry.dispose(); this.body.dispose(); this.under.dispose(); (this.body.material as THREE.Material).dispose(); (this.under.material as THREE.Material).dispose(); }
}
