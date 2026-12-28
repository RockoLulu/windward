import * as THREE from 'three';
import { smooth, vnoise } from '../sim/math.ts';
import { Shape, blend, hex, type Node, type RGB } from './animalShapes.ts';
import { hazed, type Atmosphere } from './sky.ts';
import { quality } from './assets.ts';

const fine = (high: number, low: number) => quality.high ? high : low;
export type BirdKind = 'herring' | 'yellowleg' | 'blackhead' | 'tern' | 'royaltern' | 'cormorant' | 'drake' | 'duck' | 'swan' | 'eagle' | 'puffin' | 'pelican' | 'frigate' | 'shearwater' | 'flyingfish' | 'flamingo' | 'feeding' | 'vulture' | 'petrel' | 'fulmar' | 'albatross' | 'skua';
type Paint = (s: number, c: number, x: number, y: number) => RGB;
type WingPaint = (t: number, c: number, top: boolean) => RGB;
interface Plan {
  /** Body in flight, tail to face, metres. */
  fly: Node[]; paint: Paint;
  /** Nodes relative to the end of the face. */
  bill: Node[]; billPaint: Paint; billPitch?: number;
  eye: [back: number, up: number, r: number]; eyeColor?: number;
  /** Shoulder, distance from there to the wrist, rows of distance / leading / trailing edge. */
  root: [number, number, number]; wrist: number; wing: [number, number, number][]; thick: number; camber: number; wingPaint: WingPaint;
  /** Separate outer primaries: count, length and width. */
  fingers?: [number, number, number];
  /** Root x, y, length, half width at root and end, how much longer the outer feathers are. */
  tail: [number, number, number, number, number, number]; tailPaint: (z: number, c: number, top: boolean) => RGB;
  sit?: { nodes: Node[]; paint: Paint; wing: Node[]; z: number[]; wingPaint: Paint; legs: number; legColor: number; bill?: number };
}
const F = (c: RGB) => () => c;
const WHITE = hex(0xf3f3ef), OFF = hex(0xe4e5e2), BLACK = hex(0x16171a), GREY = hex(0xa3acb4);
const speck = (s: number, c: number, k: number, f = 1) => vnoise(s * 31 * f, c * 5 * f, 3) * k;

/** Large white-headed gulls differ in mantle and legs. */
function gull(mantle: RGB, legs: number): Plan {
  const wingPaint: WingPaint = (t, c, top) => {
    const tip = t > 0.8 + 0.16 * c - 0.05 * (1 - c), mirror = t > 0.945 && t < 0.975 && c > 0.12 && c < 0.8;
    if (tip) return mirror || t > 0.992 ? WHITE : top ? BLACK : hex(0x34363a);
    if (c > 0.86 && t < 0.8) return WHITE;
    return top ? blend(mantle, WHITE, c < 0.05 ? 0.75 : 0) : blend(WHITE, GREY, smooth(0.45, 0.9, c) * 0.35 + (t > 0.5 ? 0.12 : 0));
  };
  return {
    fly: [[-0.23, 0.004, 0.012, 0.022], [-0.16, 0, 0.04, 0.047], [-0.05, -0.006, 0.064, 0.068], [0.05, -0.006, 0.068, 0.07], [0.13, 0.002, 0.055, 0.056], [0.18, 0.012, 0.042, 0.041], [0.225, 0.02, 0.041, 0.037], [0.262, 0.017, 0.029, 0.026], [0.278, 0.012, 0.014, 0.012]],
    paint: (s, c, x) => blend(WHITE, mantle, smooth(0.45, 0.75, c) * smooth(-0.17, -0.12, x) * smooth(0.14, 0.09, x)),
    bill: [[-0.012, 0, 0.014, 0.01], [0.012, 0, 0.0105, 0.0065], [0.032, 0, 0.0105, 0.0055], [0.047, -0.002, 0.008, 0.004], [0.055, -0.009, 0.002, 0.0015]], billPaint: (s, c) => s > 0.5 && s < 0.78 && c < -0.2 ? hex(0xc8381f) : hex(0xe8b428),
    eye: [0.03, 0.012, 0.0055], eyeColor: 0x2a2618,
    root: [0.06, 0.03, 0.045], wrist: 0.27, thick: 0.013, camber: 0.012, wingPaint,
    wing: [[0, 0.075, -0.13], [0.09, 0.08, -0.135], [0.19, 0.1, -0.125], [0.27, 0.115, -0.105], [0.36, 0.095, -0.1], [0.47, 0.04, -0.115], [0.56, -0.025, -0.14], [0.625, -0.09, -0.158], [0.655, -0.135, -0.16]],
    tail: [-0.19, 0.004, 0.15, 0.03, 0.085, -0.02], tailPaint: F(WHITE),
    sit: {
      nodes: [[-0.25, 0.1, 0.014, 0.022], [-0.17, 0.085, 0.045, 0.05], [-0.05, 0.062, 0.068, 0.076], [0.06, 0.066, 0.074, 0.076], [0.125, 0.105, 0.06, 0.056], [0.15, 0.155, 0.044, 0.041], [0.165, 0.2, 0.039, 0.036], [0.19, 0.22, 0.036, 0.034], [0.225, 0.216, 0.026, 0.024], [0.243, 0.21, 0.013, 0.011]], paint: (_s, c, x, y) => blend(WHITE, mantle, smooth(0.5, 0.8, c) * smooth(0.09, 0.04, x) * smooth(0.18, 0.16, y)),
      wing: [[-0.4, 0.112, 0.004, 0.003], [-0.3, 0.115, 0.014, 0.008], [-0.18, 0.108, 0.034, 0.015], [-0.02, 0.092, 0.05, 0.02], [0.08, 0.088, 0.044, 0.018], [0.13, 0.088, 0.012, 0.007]], z: [0.012, 0.022, 0.04, 0.064, 0.062, 0.05],
      wingPaint: (s, c) => s < 0.42 ? (Math.abs(s - 0.2) < 0.03 || Math.abs(s - 0.33) < 0.025 ? WHITE : BLACK) : s < 0.5 ? WHITE : blend(mantle, WHITE, c < -0.75 ? 0.6 : 0), legs: 0.12, legColor: legs,
    },
  };
}
const scaled = (p: Plan, k: number): Plan => {
  const n = (l: Node[]) => l.map((q) => q.map((v) => v * k) as Node);
  return { ...p, fly: n(p.fly), bill: n(p.bill), eye: p.eye.map((v) => v * k) as Plan['eye'], root: p.root.map((v) => v * k) as Plan['root'], wrist: p.wrist * k, wing: p.wing.map((r) => r.map((v) => v * k) as [number, number, number]), thick: p.thick * k, camber: p.camber * k, fingers: p.fingers && [p.fingers[0], p.fingers[1] * k, p.fingers[2] * k], tail: p.tail.map((v) => v * k) as Plan['tail'], sit: p.sit && { ...p.sit, nodes: n(p.sit.nodes), wing: n(p.sit.wing), z: p.sit.z.map((v) => v * k), legs: p.sit.legs * k } };
};
function blackhead(): Plan {
  const g = scaled(gull(hex(0xb4bcc3), 0x9c2a1e), 0.67), hood = hex(0x3a2620), k = 0.67;
  g.paint = (s, c, x) => x > 0.2 * k + c * 0.012 ? hood : blend(WHITE, hex(0xb4bcc3), smooth(0.45, 0.75, c) * smooth(-0.17 * k, -0.12 * k, x) * smooth(0.14 * k, 0.09 * k, x));
  // White blaze along the front of the outer wing, black only along the tips.
  g.wingPaint = (t, c, top) => t > 0.93 || (t > 0.6 && c > 0.8) ? BLACK : t > 0.5 && c < 0.42 ? WHITE : top ? hex(0xb4bcc3) : t > 0.5 ? hex(0x6d7277) : OFF;
  g.billPaint = F(hex(0x7a1d18)); g.bill = g.bill.map(([x, y, h, w]) => [x * 0.92, y * 0.5, h * 0.72, w * 0.8]);
  const s = g.sit!; s.paint = (_s, c, x, y) => y > 0.183 * k && x > 0.1 * k ? hood : blend(WHITE, hex(0xb4bcc3), smooth(0.5, 0.8, c) * smooth(0.09 * k, 0.04 * k, x) * smooth(0.18 * k, 0.16 * k, y));
  s.wingPaint = (q) => q < 0.4 ? BLACK : hex(0xb4bcc3); return g;
}
function tern(bill: number, k: number, crest = false): Plan {
  const m = hex(0xbfc7ce);
  return scaled({
    fly: [[-0.13, 0.002, 0.006, 0.01], [-0.09, 0, 0.018, 0.021], [-0.02, -0.002, 0.03, 0.032], [0.04, -0.002, 0.032, 0.033], [0.085, 0.003, 0.026, 0.026], [0.115, 0.008, 0.021, 0.02], [0.142, 0.011, 0.021, 0.019], [0.162, 0.009, 0.014, 0.012], [0.172, 0.006, 0.007, 0.006]],
    paint: (s, c, x) => x > 0.1 && c > (crest && x > 0.15 ? 0.75 : 0.12) ? BLACK : blend(WHITE, m, smooth(0.4, 0.7, c) * smooth(0.1, 0.08, x) * smooth(-0.1, -0.07, x)),
    bill: [[-0.006, 0, 0.0065, 0.005], [0.012, -0.001, 0.005, 0.0035], [0.03, -0.003, 0.0032, 0.0022], [0.044, -0.0055, 0.0008, 0.0008]], billPaint: (s) => s > 0.8 && !crest ? BLACK : hex(bill),
    eye: [0.024, 0.005, 0.003],
    root: [0.045, 0.014, 0.02], wrist: 0.135, thick: 0.007, camber: 0.007, wingPaint: (t, c, top) => t > 0.6 && c > 0.82 ? hex(0x4a4e55) : top ? blend(m, WHITE, c < 0.06 || (t < 0.55 && c > 0.88) ? 0.8 : 0) : blend(WHITE, m, 0.15),
    wing: [[0, 0.036, -0.058], [0.06, 0.042, -0.06], [0.135, 0.054, -0.048], [0.2, 0.042, -0.043], [0.28, 0, -0.058], [0.34, -0.052, -0.082], [0.375, -0.095, -0.106]],
    tail: [-0.095, 0.002, 0.06, 0.014, 0.034, 0.085], tailPaint: F(WHITE),
  }, k);
}
/** Flamingo: standing with its neck up, or with its head upside down in the shallows. */
function flamingo(feeds: boolean): Plan {
  const P = hex(0xf0bfb2), R = hex(0xdf6f60), L = hex(0xd58a7c), K = hex(0x1a1718), b = (s: number, c: number) => blend(P, R, speck(s, c, 0.35) + 0.12), bill: Paint = (s) => s > 0.6 ? K : hex(0xe9b6a4);
  return {
    // Neck and legs are stretched out in flight, the longest cross in the sky.
    fly: [[-0.82, -0.01, 0.01, 0.022], [-0.74, -0.005, 0.01, 0.018], [-0.36, 0, 0.012, 0.022], [-0.27, 0, 0.05, 0.05], [-0.1, -0.006, 0.105, 0.1], [0.08, 0, 0.09, 0.085], [0.18, 0.012, 0.045, 0.04], [0.34, 0.014, 0.026, 0.024], [0.56, 0.012, 0.024, 0.022], [0.68, 0.018, 0.036, 0.031], [0.74, 0.012, 0.026, 0.022]], paint: (s, c, x) => x < -0.33 ? L : b(s, c),
    bill: [[-0.01, 0, 0.022, 0.016], [0.035, -0.006, 0.022, 0.014], [0.07, -0.03, 0.018, 0.012], [0.095, -0.066, 0.006, 0.005]], billPaint: bill, eye: [0.05, 0.008, 0.005], eyeColor: 0xd8c25a,
    root: [0.07, 0.04, 0.06], wrist: 0.36, thick: 0.02, camber: 0.024, wingPaint: (t, c, top) => c > 0.5 || t > 0.7 ? K : blend(R, P, top ? 0.25 + 0.4 * c : 0.1),
    wing: [[0, 0.1, -0.18], [0.18, 0.11, -0.19], [0.36, 0.13, -0.16], [0.5, 0.11, -0.15], [0.62, 0.06, -0.15], [0.71, 0, -0.13], [0.75, -0.05, -0.11]], tail: [-0.26, 0, 0.08, 0.04, 0.05, 0], tailPaint: F(P),
    sit: { nodes: feeds
      ? [[-0.31, 0.04, 0.012, 0.03], [-0.22, 0.05, 0.075, 0.075], [-0.04, 0.03, 0.135, 0.12], [0.1, 0.045, 0.115, 0.1], [0.2, 0.09, 0.055, 0.05], [0.31, 0.06, 0.03, 0.027], [0.38, -0.08, 0.026, 0.024], [0.38, -0.27, 0.025, 0.023], [0.33, -0.4, 0.034, 0.03], [0.28, -0.44, 0.026, 0.022]]
      : [[-0.31, 0.03, 0.012, 0.03], [-0.22, 0.05, 0.075, 0.075], [-0.04, 0.05, 0.135, 0.12], [0.1, 0.08, 0.11, 0.1], [0.19, 0.17, 0.052, 0.047], [0.17, 0.32, 0.029, 0.026], [0.1, 0.45, 0.026, 0.024], [0.1, 0.6, 0.025, 0.023], [0.17, 0.68, 0.034, 0.03], [0.23, 0.665, 0.026, 0.022]],
      paint: (s, c) => b(s, c), wing: [[-0.4, 0.05, 0.006, 0.006], [-0.28, 0.07, 0.04, 0.02], [-0.1, 0.075, 0.09, 0.034], [0.04, 0.075, 0.085, 0.034], [0.12, 0.08, 0.02, 0.01]], z: [0.02, 0.05, 0.095, 0.095, 0.07], wingPaint: (s, c) => s < 0.2 ? K : blend(P, R, 0.45 + speck(s, c, 0.6)), legs: 0.66, legColor: 0xd58a7c, bill: feeds ? -2.2 : -0.35 },
  };
}
const PLANS: Record<BirdKind, () => Plan> = {
  flamingo: () => flamingo(false), feeding: () => flamingo(true),
  // Broad dark wings with spread fingers, a short square tail and a pale bare head.
  vulture: () => { const g = PLANS.eagle(), B = hex(0x6e5a40), D = hex(0x241d18), H = hex(0xcdbfa6), mot = (s: number, c: number) => vnoise(s * 40, c * 14, 5) * 0.5 + 0.5; return { ...scaled(g, 1.12), paint: (s, c, x) => x > 0.27 ? H : blend(B, D, 0.3 + 0.4 * mot(s, c)), billPaint: F(hex(0x5a5348)), wingPaint: (t, c, top) => c > 0.5 || t > 0.72 ? D : blend(top ? B : hex(0x8a7455), D, mot(t * 1.4, c * 2.4) * 0.35), tail: [-0.31, 0.005, 0.16, 0.08, 0.15, 0], tailPaint: F(D) }; },
  herring: () => gull(hex(0xa9b2ba), 0xd9a08e), yellowleg: () => gull(hex(0x8d97a1), 0xe0b030), blackhead,
  tern: () => tern(0xd23a22, 1.02), royaltern: () => tern(0xf07a1c, 1.38, true),
  cormorant: () => {
    const K = hex(0x14181b), B = hex(0x2b2a27), chin = hex(0xd9d3c0), body: Paint = (s, c, x) => blend(K, B, smooth(0.2, 0.6, c) * smooth(0.12, 0, x) * smooth(-0.25, -0.1, x) * 0.9 + speck(s, c, 0.15));
    return {
      fly: [[-0.3, 0, 0.014, 0.025], [-0.2, -0.004, 0.05, 0.052], [-0.06, -0.008, 0.078, 0.078], [0.07, -0.004, 0.072, 0.072], [0.16, 0.006, 0.048, 0.046], [0.22, 0.02, 0.032, 0.029], [0.31, 0.04, 0.027, 0.024], [0.4, 0.05, 0.027, 0.024], [0.445, 0.052, 0.028, 0.024], [0.48, 0.048, 0.02, 0.018], [0.495, 0.043, 0.01, 0.009]],
      paint: (s, c, x, y) => x > 0.44 && c < 0.1 ? chin : body(s, c, x, y),
      bill: [[-0.01, 0, 0.012, 0.009], [0.02, 0, 0.0085, 0.006], [0.052, 0, 0.007, 0.0045], [0.066, -0.003, 0.0065, 0.0035], [0.072, -0.011, 0.002, 0.0015]], billPaint: (s, c) => c < -0.1 && s < 0.5 ? hex(0xd8b85a) : hex(0x6c6a5e),
      eye: [0.034, 0.008, 0.005], eyeColor: 0x1f7a6a,
      root: [0.05, 0.03, 0.05], wrist: 0.27, thick: 0.015, camber: 0.016, fingers: undefined, wingPaint: (t, c, top) => top ? blend(B, K, smooth(0.45, 0.6, t) * 0.8 + (c > 0.8 ? 0.6 : 0)) : hex(0x1e2022),
      wing: [[0, 0.09, -0.15], [0.12, 0.1, -0.155], [0.27, 0.125, -0.125], [0.38, 0.11, -0.12], [0.5, 0.06, -0.14], [0.6, 0, -0.15], [0.655, -0.06, -0.145], [0.67, -0.105, -0.13]],
      tail: [-0.26, 0, 0.19, 0.03, 0.055, -0.045], tailPaint: F(K),
      sit: {
        nodes: [[-0.24, 0.05, 0.014, 0.022], [-0.17, 0.085, 0.052, 0.056], [-0.06, 0.16, 0.08, 0.082], [0.04, 0.25, 0.08, 0.08], [0.085, 0.34, 0.054, 0.052], [0.085, 0.41, 0.034, 0.031], [0.062, 0.48, 0.027, 0.024], [0.07, 0.55, 0.026, 0.023], [0.1, 0.59, 0.027, 0.024], [0.138, 0.592, 0.02, 0.017], [0.153, 0.588, 0.01, 0.009]], paint: (s, c, x, y) => y > 0.56 && c < 0.1 && x > 0.08 ? chin : body(s, c, x < 0.05 && y < 0.36 ? 0 : 0.2, y),
        wing: [[-0.33, 0.045, 0.005, 0.004], [-0.22, 0.1, 0.028, 0.012], [-0.1, 0.18, 0.056, 0.02], [0.01, 0.27, 0.062, 0.022], [0.05, 0.315, 0.03, 0.014], [0.065, 0.335, 0.008, 0.006]], z: [0.015, 0.045, 0.072, 0.072, 0.06, 0.05], wingPaint: (s, c) => blend(B, K, s < 0.35 ? 0.9 : c < -0.6 ? 0.7 : 0), legs: -0.04, legColor: 0x1a1a1a, bill: 0.12,
      },
    };
  },
  drake: () => eider(true), duck: () => eider(false),
  swan: () => {
    const w: Paint = (s, c) => blend(WHITE, hex(0xd8d6cc), smooth(0, -0.9, c) * 0.5 + speck(s, c, 0.1));
    return {
      fly: [[-0.52, 0.02, 0.02, 0.035], [-0.38, 0.01, 0.085, 0.095], [-0.12, -0.01, 0.145, 0.15], [0.12, -0.01, 0.14, 0.14], [0.28, 0, 0.09, 0.085], [0.38, 0.01, 0.052, 0.048], [0.6, 0.02, 0.036, 0.033], [0.85, 0.035, 0.032, 0.029], [0.93, 0.045, 0.043, 0.038], [0.985, 0.042, 0.038, 0.034], [1.02, 0.034, 0.02, 0.018]], paint: w,
      bill: [[-0.02, 0.01, 0.024, 0.018], [0.02, 0.002, 0.017, 0.016], [0.06, -0.008, 0.0105, 0.017], [0.085, -0.014, 0.006, 0.013], [0.092, -0.016, 0.001, 0.005]], billPaint: (s, c) => s < 0.2 && c > -0.5 ? BLACK : s > 0.93 ? BLACK : hex(0xe07a34), billPitch: -0.3,
      eye: [0.05, 0.01, 0.006],
      root: [0.14, 0.07, 0.1], wrist: 0.45, thick: 0.03, camber: 0.03, wingPaint: (t, c) => blend(WHITE, OFF, c > 0.7 ? 0.6 : 0),
      wing: [[0, 0.13, -0.24], [0.2, 0.15, -0.24], [0.45, 0.17, -0.18], [0.62, 0.14, -0.17], [0.8, 0.06, -0.17], [0.95, -0.03, -0.18], [1.03, -0.12, -0.17]],
      tail: [-0.46, 0.02, 0.16, 0.05, 0.075, -0.05], tailPaint: F(WHITE),
      sit: {
        nodes: [[-0.62, 0.23, 0.015, 0.03], [-0.5, 0.17, 0.07, 0.09], [-0.3, 0.09, 0.14, 0.17], [-0.05, 0.05, 0.17, 0.2], [0.16, 0.06, 0.15, 0.165], [0.27, 0.14, 0.09, 0.09], [0.285, 0.24, 0.052, 0.05], [0.25, 0.36, 0.038, 0.036], [0.215, 0.48, 0.034, 0.032], [0.22, 0.6, 0.032, 0.03], [0.26, 0.68, 0.036, 0.033], [0.315, 0.695, 0.042, 0.037], [0.36, 0.675, 0.032, 0.028], [0.385, 0.655, 0.017, 0.015]], paint: w,
        // Folded wings arched like sails over the back.
        wing: [[-0.6, 0.3, 0.01, 0.006], [-0.45, 0.28, 0.07, 0.03], [-0.25, 0.23, 0.13, 0.05], [0, 0.17, 0.135, 0.06], [0.14, 0.13, 0.09, 0.045], [0.2, 0.11, 0.03, 0.02]], z: [0.03, 0.08, 0.13, 0.155, 0.14, 0.11], wingPaint: (s, c) => blend(WHITE, OFF, c < -0.4 ? 0.8 : 0.1), legs: 0, legColor: 0x222222, bill: -0.45,
      },
    };
  },
  eagle: () => {
    const B = hex(0x5b4630), D = hex(0x33281d), H = hex(0xb39b74), mot = (s: number, c: number) => vnoise(s * 40, c * 14, 5) * 0.5 + 0.5;
    return {
      fly: [[-0.32, 0.005, 0.03, 0.05], [-0.22, 0, 0.075, 0.085], [-0.06, -0.01, 0.115, 0.115], [0.08, -0.008, 0.11, 0.11], [0.19, 0.004, 0.08, 0.078], [0.26, 0.012, 0.062, 0.058], [0.33, 0.018, 0.056, 0.051], [0.375, 0.014, 0.041, 0.037], [0.395, 0.008, 0.022, 0.019]], paint: (s, c, x) => blend(blend(B, D, mot(s, c) * 0.7), H, smooth(0.14, 0.3, x)),
      bill: [[-0.015, 0, 0.026, 0.016], [0.02, 0.002, 0.026, 0.013], [0.048, -0.004, 0.02, 0.009], [0.066, -0.018, 0.012, 0.005], [0.07, -0.036, 0.002, 0.002]], billPaint: F(hex(0xe0b542)),
      eye: [0.036, 0.012, 0.0075], eyeColor: 0x3a2c10,
      root: [0.09, 0.05, 0.08], wrist: 0.42, thick: 0.028, camber: 0.03, fingers: [7, 0.34, 0.062],
      wingPaint: (t, c, top) => { const m = mot(t * 1.4, c * 2.4); return c > 0.55 || t > 0.72 ? blend(D, BLACK, 0.25 + 0.2 * m) : top ? blend(blend(B, H, 0.35 * (1 - c)), D, m * 0.6) : blend(D, B, 0.25 + 0.5 * m); },
      wing: [[0, 0.13, -0.3], [0.2, 0.15, -0.34], [0.42, 0.175, -0.33], [0.6, 0.165, -0.32], [0.75, 0.13, -0.29], [0.85, 0.09, -0.22], [0.9, 0.05, -0.14]],
      tail: [-0.28, 0.005, 0.24, 0.07, 0.17, -0.07], tailPaint: (z, c) => blend(hex(0xefece2), H, c < 0.2 ? 0.5 : 0),
    };
  },
  puffin: () => {
    const face = hex(0xe9e8e4), body: Paint = (s, c, x) => x > 0.085 ? (c > 0.62 ? BLACK : x < 0.1 ? BLACK : face) : c > -0.05 || x > 0.055 ? BLACK : WHITE, bp: Paint = (s) => s < 0.32 ? hex(0x5a6b7c) : s < 0.42 ? hex(0xe9c850) : hex(0xe2502a);
    return {
      fly: [[-0.11, 0.004, 0.01, 0.015], [-0.075, 0.002, 0.032, 0.034], [-0.01, -0.003, 0.047, 0.047], [0.045, -0.001, 0.044, 0.043], [0.08, 0.006, 0.034, 0.033], [0.108, 0.011, 0.033, 0.029], [0.128, 0.01, 0.025, 0.02], [0.138, 0.007, 0.015, 0.011]], paint: body,
      bill: [[-0.01, 0, 0.021, 0.009], [0.006, 0, 0.0195, 0.0075], [0.02, -0.002, 0.014, 0.005], [0.031, -0.008, 0.003, 0.002]], billPaint: bp, eye: [0.026, 0.008, 0.0035],
      root: [0.03, 0.016, 0.03], wrist: 0.095, thick: 0.007, camber: 0.006, wingPaint: (t, c, top) => top ? BLACK : hex(0x55575a), wing: [[0, 0.032, -0.05], [0.05, 0.038, -0.05], [0.095, 0.045, -0.038], [0.16, 0.026, -0.042], [0.21, -0.012, -0.052], [0.24, -0.05, -0.056]],
      tail: [-0.09, 0.004, 0.045, 0.018, 0.026, -0.012], tailPaint: F(BLACK),
      sit: { nodes: [[-0.13, 0.05, 0.008, 0.014], [-0.09, 0.045, 0.032, 0.036], [-0.02, 0.035, 0.048, 0.052], [0.04, 0.045, 0.047, 0.047], [0.066, 0.08, 0.036, 0.035], [0.078, 0.108, 0.033, 0.03], [0.098, 0.12, 0.031, 0.027], [0.118, 0.116, 0.022, 0.018], [0.127, 0.112, 0.014, 0.01]], paint: (s, c, x, y) => y > 0.085 && x > 0.06 ? (c > 0.6 ? BLACK : face) : y > 0.07 || c > -0.1 ? BLACK : WHITE, wing: [[-0.15, 0.062, 0.003, 0.002], [-0.08, 0.06, 0.02, 0.008], [0, 0.056, 0.03, 0.012], [0.045, 0.056, 0.016, 0.008], [0.06, 0.056, 0.004, 0.003]], z: [0.008, 0.026, 0.044, 0.04, 0.032], wingPaint: F(BLACK), legs: 0.03, legColor: 0xe2602a },
    };
  },
  pelican: () => {
    const G = hex(0x7d746b), D = hex(0x39332e), Y = hex(0xe9dfb8), nape = hex(0x6a4630), streak = (s: number, c: number) => vnoise(s * 26, c * 9, 8) * 0.5 + 0.5;
    return {
      // The neck is tucked in flight, so the head rides on the shoulders.
      fly: [[-0.36, 0, 0.022, 0.04], [-0.26, -0.004, 0.08, 0.09], [-0.08, -0.012, 0.125, 0.13], [0.08, 0, 0.13, 0.12], [0.17, 0.04, 0.1, 0.085], [0.22, 0.075, 0.068, 0.056], [0.27, 0.095, 0.052, 0.043], [0.32, 0.088, 0.036, 0.031], [0.345, 0.078, 0.02, 0.018]], paint: (s, c, x, y) => x > 0.24 || (x > 0.18 && y > 0.12) ? Y : x > 0.13 && c > -0.3 ? blend(nape, WHITE, c < 0.2 ? 0.7 : 0) : blend(G, D, (c < 0 ? 0.7 : 0.1) + streak(s, c) * 0.3),
      bill: [[-0.02, -0.008, 0.02, 0.015], [0.04, -0.016, 0.026, 0.014], [0.12, -0.024, 0.026, 0.013], [0.22, -0.03, 0.014, 0.0115], [0.29, -0.034, 0.008, 0.009], [0.305, -0.041, 0.003, 0.003]], billPaint: (s, c) => c < -0.1 ? hex(0x4d443c) : blend(hex(0xa79a82), hex(0xc77f4a), s), billPitch: -0.22,
      eye: [0.045, 0.012, 0.0065],
      root: [0.09, 0.06, 0.08], wrist: 0.45, thick: 0.026, camber: 0.032, fingers: [5, 0.24, 0.05],
      wingPaint: (t, c, top) => c > 0.6 || t > 0.66 ? (top ? hex(0x2a2725) : hex(0x4b4643)) : top ? blend(G, OFF, streak(t * 1.6, c * 2) * 0.35) : blend(G, D, streak(t, c) * 0.4), wing: [[0, 0.11, -0.22], [0.2, 0.125, -0.24], [0.45, 0.15, -0.2], [0.62, 0.14, -0.19], [0.76, 0.1, -0.18], [0.86, 0.05, -0.15], [0.9, 0, -0.11]],
      tail: [-0.32, 0, 0.14, 0.05, 0.095, -0.03], tailPaint: F(D),
      sit: { nodes: [[-0.42, 0.16, 0.015, 0.03], [-0.32, 0.13, 0.07, 0.085], [-0.14, 0.09, 0.125, 0.145], [0.06, 0.09, 0.13, 0.14], [0.17, 0.15, 0.085, 0.08], [0.19, 0.25, 0.048, 0.043], [0.155, 0.35, 0.036, 0.032], [0.15, 0.44, 0.034, 0.031], [0.19, 0.5, 0.042, 0.037], [0.25, 0.495, 0.034, 0.03], [0.275, 0.482, 0.02, 0.018]], paint: (s, c, x, y) => y > 0.46 ? Y : y > 0.22 ? blend(nape, WHITE, c < 0 ? 0.8 : 0) : blend(G, D, (c < 0 ? 0.5 : 0.1) + streak(s, c) * 0.3), wing: [[-0.48, 0.17, 0.01, 0.006], [-0.34, 0.17, 0.05, 0.02], [-0.14, 0.16, 0.095, 0.035], [0.04, 0.15, 0.09, 0.035], [0.14, 0.14, 0.02, 0.012]], z: [0.02, 0.06, 0.115, 0.115, 0.09], wingPaint: (s, c) => blend(G, s < 0.35 ? D : OFF, s < 0.35 ? 0.9 : streak(s, c) * 0.3), legs: 0, legColor: 0x222222, bill: -0.75 },
    };
  },
  frigate: () => {
    const K = hex(0x121215), sheen = hex(0x23202c);
    return {
      fly: [[-0.3, 0.004, 0.018, 0.026], [-0.2, 0, 0.045, 0.048], [-0.05, -0.004, 0.068, 0.068], [0.08, 0, 0.062, 0.06], [0.17, 0.01, 0.045, 0.042], [0.23, 0.018, 0.04, 0.036], [0.265, 0.016, 0.03, 0.026], [0.285, 0.01, 0.014, 0.012]], paint: (s, c, x) => x > 0.08 && x < 0.21 && c < -0.55 ? hex(0x9e1f1a) : c > 0.4 ? sheen : K,
      bill: [[-0.012, 0, 0.014, 0.01], [0.03, -0.001, 0.009, 0.0065], [0.08, -0.003, 0.0075, 0.005], [0.105, -0.008, 0.007, 0.004], [0.11, -0.02, 0.0015, 0.0015]], billPaint: F(hex(0x8d8f92)), eye: [0.03, 0.01, 0.0055],
      // Longest wings for its weight of any bird: a deep crook at the wrist, then a blade.
      root: [0.05, 0.03, 0.045], wrist: 0.42, thick: 0.014, camber: 0.02, wingPaint: (t, c, top) => top ? blend(K, hex(0x3a332e), t < 0.4 && c > 0.15 && c < 0.45 ? 0.7 : 0) : K,
      wing: [[0, 0.07, -0.13], [0.15, 0.12, -0.11], [0.3, 0.19, -0.03], [0.42, 0.225, 0.035], [0.55, 0.19, 0.03], [0.72, 0.09, -0.045], [0.9, -0.06, -0.16], [1.03, -0.19, -0.25], [1.1, -0.275, -0.29]],
      tail: [-0.25, 0.004, 0.14, 0.022, 0.06, 0.3], tailPaint: F(K),
    };
  },
  petrel: () => ({ ...scaled(PLANS.shearwater(), 0.82), paint: F(WHITE), billPaint: F(BLACK), wingPaint: F(WHITE), tailPaint: F(WHITE) }),
  fulmar: () => { const G = hex(0xa3abb0), D = hex(0x6d757b); return { ...scaled(PLANS.shearwater(), 1.02), paint: (s, c, x) => blend(WHITE, G, x > 0.09 ? 0 : smooth(-0.05, 0.35, c)), wingPaint: (t, c, top) => top ? blend(G, D, smooth(0.6, 0.85, t) + (c > 0.8 ? 0.4 : 0)) : c > 0.85 || t > 0.92 ? D : WHITE, tailPaint: F(G) }; },
  albatross: () => { const D = hex(0x2a2827); return { ...scaled(PLANS.shearwater(), 1.9), paint: (_s, c, x) => c > 0.1 && x < 0.08 && x > -0.2 ? D : WHITE, billPaint: F(hex(0xd8a04a)), root: [0.09, 0.034, 0.065], wrist: 0.52, thick: 0.02, camber: 0.016, wing: [[0, 0.09, -0.13], [0.24, 0.12, -0.12], [0.52, 0.15, -0.07], [0.78, 0.11, -0.07], [1.0, 0.03, -0.09], [1.12, -0.05, -0.13], [1.18, -0.12, -0.15]], wingPaint: (t, c, top) => top || c > 0.78 || c < 0.12 || t > 0.93 ? D : WHITE, tailPaint: F(D) }; },
  skua: () => { const B = hex(0x5a4a3c), L = hex(0x8d7a62), D = hex(0x322a24); return { ...scaled(gull(D, 0x1d1a18), 0.95), paint: (s, c) => blend(L, B, smooth(-0.6, 0.2, c) + 0.3 * vnoise(s * 30, c * 9, 5)), billPaint: F(BLACK), wingPaint: (t, c, top) => t > 0.6 && t < 0.78 && c < 0.6 ? hex(0xd8d2c4) : top ? blend(B, D, t) : D, tailPaint: F(D), sit: undefined }; },
  shearwater: () => {
    const B = hex(0x6a5d50), D = hex(0x453c34);
    return {
      fly: [[-0.17, 0.003, 0.01, 0.018], [-0.12, 0, 0.034, 0.038], [-0.03, -0.004, 0.053, 0.055], [0.05, -0.003, 0.052, 0.052], [0.11, 0.004, 0.04, 0.039], [0.15, 0.009, 0.034, 0.032], [0.185, 0.009, 0.028, 0.025], [0.205, 0.004, 0.013, 0.011]], paint: (s, c, x) => blend(WHITE, x > 0.08 ? hex(0x877c70) : B, smooth(-0.15, 0.25, c)),
      bill: [[-0.01, 0, 0.011, 0.008], [0.015, 0, 0.0085, 0.006], [0.035, 0, 0.008, 0.005], [0.048, -0.008, 0.0015, 0.0015]], billPaint: F(hex(0xd8c06a)), eye: [0.028, 0.007, 0.0045],
      root: [0.045, 0.018, 0.035], wrist: 0.23, thick: 0.01, camber: 0.008, wingPaint: (t, c, top) => top ? blend(B, D, smooth(0.5, 0.75, t) + (c > 0.75 ? 0.5 : 0)) : c > 0.8 || t > 0.9 || c < 0.05 ? D : WHITE,
      wing: [[0, 0.05, -0.075], [0.1, 0.06, -0.075], [0.23, 0.08, -0.05], [0.35, 0.055, -0.05], [0.46, 0.005, -0.07], [0.53, -0.045, -0.09], [0.56, -0.08, -0.095]],
      tail: [-0.14, 0.003, 0.09, 0.025, 0.045, -0.035], tailPaint: F(D),
    };
  },
  flyingfish: () => {
    const top = hex(0x1c3f66), side = hex(0xc9d6dc), fin = hex(0x8aa3b4);
    return {
      fly: [[-0.15, 0, 0.007, 0.004], [-0.1, 0, 0.014, 0.011], [-0.02, 0, 0.024, 0.021], [0.06, 0, 0.026, 0.023], [0.11, 0.001, 0.022, 0.019], [0.145, 0.001, 0.012, 0.01], [0.155, 0.001, 0.003, 0.003]], paint: (s, c) => blend(side, top, smooth(-0.05, 0.3, c)),
      bill: [[-0.01, 0, 0.004, 0.004], [0.002, 0, 0.001, 0.001]], billPaint: F(top), eye: [0.02, 0.004, 0.0055],
      root: [0.07, 0.006, 0.018], wrist: 0.08, thick: 0.002, camber: 0.004, wingPaint: (t, c) => blend(fin, side, 0.5 + 0.5 * Math.sin(t * 60)), wing: [[0, 0.02, -0.02], [0.05, 0.02, -0.045], [0.12, -0.005, -0.075], [0.17, -0.055, -0.095], [0.185, -0.09, -0.1]],
      tail: [-0.14, 0, 0.03, 0.006, 0.02, 0.035], tailPaint: F(fin),
    };
  },
};
function eider(drake: boolean): Plan {
  const b = hex(0x7a5a3c), d = hex(0x3c2b1e), cream = hex(0xece2cc), bars = (s: number, c: number) => blend(b, d, 0.35 + 0.55 * vnoise(s * 24, c * 7, 4) + 0.35 * vnoise(s * 60, c * 18, 6));
  const body: Paint = drake ? (s, c, x) => x < -0.1 ? (c > 0.75 && x > -0.16 ? WHITE : BLACK) : x < 0.1 ? (c > 0.1 ? WHITE : BLACK) : x < 0.19 ? (c < 0.1 ? cream : WHITE) : c > 0.55 && x > 0.2 ? BLACK : WHITE : (s, c) => bars(s, c);
  return {
    fly: [[-0.23, 0.005, 0.012, 0.024], [-0.17, 0, 0.05, 0.06], [-0.04, -0.008, 0.083, 0.088], [0.08, -0.006, 0.08, 0.082], [0.15, 0.004, 0.056, 0.052], [0.2, 0.012, 0.043, 0.04], [0.25, 0.018, 0.045, 0.037], [0.285, 0.012, 0.034, 0.026], [0.3, 0.006, 0.02, 0.016]], paint: body,
    bill: [[-0.03, 0.01, 0.02, 0.016], [0.005, 0.001, 0.018, 0.014], [0.035, -0.006, 0.011, 0.012], [0.05, -0.01, 0.003, 0.006]], billPaint: F(hex(drake ? 0x9aa06e : 0x5a5a4e)), billPitch: -0.25, eye: [0.05, 0.014, 0.0055],
    root: [0.06, 0.035, 0.06], wrist: 0.2, thick: 0.014, camber: 0.014, wingPaint: drake ? (t, c, top) => t > 0.5 || c > 0.62 ? BLACK : top ? WHITE : OFF : (t, c, top) => top ? bars(t, c) : hex(0x8a7a68), wing: [[0, 0.07, -0.1], [0.1, 0.075, -0.1], [0.2, 0.09, -0.08], [0.3, 0.06, -0.075], [0.39, 0, -0.085], [0.44, -0.055, -0.09]],
    tail: [-0.2, 0.005, 0.08, 0.03, 0.05, -0.03], tailPaint: F(drake ? BLACK : d),
    sit: {
      nodes: [[-0.29, 0.085, 0.01, 0.02], [-0.22, 0.06, 0.045, 0.06], [-0.09, 0.03, 0.082, 0.1], [0.05, 0.03, 0.088, 0.098], [0.13, 0.07, 0.065, 0.062], [0.155, 0.13, 0.044, 0.04], [0.17, 0.175, 0.042, 0.038], [0.2, 0.195, 0.043, 0.037], [0.235, 0.185, 0.032, 0.026], [0.25, 0.176, 0.019, 0.016]],
      paint: drake ? (s, c, x, y) => y > 0.15 ? (c > 0.5 ? BLACK : c > 0.3 || x < 0.17 ? blend(WHITE, hex(0xa9c79a), y > 0.17 && x < 0.18 ? 0.5 : 0) : WHITE) : x > 0.08 ? (c < 0 ? cream : WHITE) : x < -0.2 ? BLACK : c > 0.25 ? WHITE : BLACK : (s, c) => bars(s, c),
      wing: [[-0.27, 0.095, 0.006, 0.004], [-0.17, 0.085, 0.024, 0.014], [-0.04, 0.075, 0.042, 0.02], [0.06, 0.07, 0.036, 0.018], [0.1, 0.07, 0.01, 0.007]], z: [0.02, 0.05, 0.082, 0.082, 0.07], wingPaint: drake ? (s, c) => s < 0.38 || c < -0.7 ? BLACK : WHITE : (s, c) => bars(s * 1.3, c), legs: 0, legColor: 0x333333, bill: -0.3,
    },
  };
}

function flyShape(p: Plan): THREE.BufferGeometry {
  const g = new Shape(), end = p.fly[p.fly.length - 1], semi = p.wing[p.wing.length - 1][0], [rx, ry, rz] = p.root;
  g.loft(p.fly, fine(30, 20), fine(14, 10), p.paint); face(g, p, p.fly, end[0], end[1], p.billPitch ?? 0, 0, 0);
  const wing = p.wing.map(([d, a, b], i) => { const f = d / semi, th = p.thick * (1 - 0.72 * f) * (i === p.wing.length - 1 ? 0.3 : 1); return [f, rx + a, ry, rz + d, rx + b, ry - 0.1 * p.thick, rz + d, th, p.camber * (1 - f * 0.7)]; });
  g.pair(wing, fine(22, 15), fine(5, 4), [0, 1, 0], p.wingPaint, [1, ry, rz, p.wrist]);
  if (p.fingers) {
    // Slotted primaries: spread like a hand, the front ones furthest out.
    const [n, len, w] = p.fingers, last = p.wing[p.wing.length - 3], col = p.wingPaint(0.95, 0.7, true);
    for (let i = 0; i < n; i++) {
      const q = i / (n - 1), a = 0.1 + 0.95 * q, x0 = rx + last[1] - 0.03 + (last[2] - last[1]) * q * 0.75, z0 = rz + last[0] - 0.04, l = len * (1 - 0.35 * q * q) * (i ? 1 : 0.86), dx = -Math.sin(a), dz = Math.cos(a), rows: number[][] = [];
      for (const [t, k] of [[0, 0.9], [0.4, 1], [0.7, 0.8], [0.92, 0.5], [1, 0.12]]) { const cx = x0 + dx * l * t, cz = z0 + dz * l * t, h = w * 0.5 * k; rows.push([t, cx + dz * h, ry + 0.004 + i * 0.001, cz - dx * h, cx - dz * h, ry - 0.002, cz + dx * h, 0.004, 0.004]); }
      g.pair(rows, 6, 2, [0, 1, 0], F(col), [1, ry, rz, p.wrist]);
    }
  }
  tail(g, p, p.tail[0], p.tail[1], 0); return g.build();
}
/** Bill and eyes on the end of the head loft, turned with it. */
function face(g: Shape, p: Plan, body: Node[], x: number, y: number, pitch: number, pivot: number, w: number) {
  const c = Math.cos(pitch), s = Math.sin(pitch), pin = (): [number, number, number, number] => [0, pivot, w, 3];
  g.loft(p.bill.map(([a, b, h, q]) => [x + a * c - b * s, y + a * s + b * c, h, q]), 10, 8, p.billPaint, { pin });
  const [b, u, r] = p.eye, e = hex(p.eyeColor ?? 0x0c0a08), i = body.findIndex((n, j) => j > body.length / 2 && n[0] > x - b) || 1, [n0, n1] = [body[i - 1], body[i]], f = (x - b - n0[0]) / (n1[0] - n0[0]), at = (k: number) => n0[k] + (n1[k] - n0[k]) * f, cy = at(1), z = at(3) * Math.sqrt(Math.max(0, 1 - ((y + u - cy) / at(2)) ** 2)) - r * 0.25;
  for (const q of [-1, 1]) g.loft([[x - b - r, y + u, r * 0.2, r * 0.2], [x - b - r * 0.6, y + u, r * 0.8, r * 0.6], [x - b, y + u, r, r * 0.8], [x - b + r * 0.6, y + u, r * 0.8, r * 0.6], [x - b + r, y + u, r * 0.2, r * 0.2]], 5, 7, (_s, k) => k > -0.5 ? hex(0x080706) : e, { z: [q * z, q * z, q * z, q * z, q * z], pin });
}
function tail(g: Shape, p: Plan, x: number, y: number, pitch: number) {
  const [, , len, w0, w1, fork] = p.tail, rows: number[][] = [], n = 8, s = Math.sin(pitch), c = Math.cos(pitch);
  for (let i = 0; i <= n; i++) { const q = (i / n) * 2 - 1, l = len + fork * q * q * Math.abs(q); rows.push([q, x + 0.02 * c, y, q * w0, x - l * c, y - l * s, q * w1, 0.004, 0]); }
  g.sheet(rows, fine(14, 9), fine(4, 3), [0, 1, 0], (z, k, top) => p.tailPaint(z, k, top), [0, x, 0, 1]);
}
function sitShape(p: Plan): THREE.BufferGeometry {
  const g = new Shape(), s = p.sit!, end = s.nodes[s.nodes.length - 1], up = s.nodes.findIndex((n) => n[2] < 0.7 * Math.max(...s.nodes.map((q) => q[2])) && n[0] > 0), pivot = s.nodes[Math.max(1, up)], L = s.nodes.length - 1, from = Math.max(1, up) / L;
  g.loft(s.nodes, fine(34, 24), fine(14, 10), s.paint, { pin: (q) => [0, pivot[0], smooth(from, 1 - 1.2 / L, q), 3] }); face(g, p, s.nodes, end[0], end[1], s.bill ?? 0, pivot[0], 1);
  for (const q of [-1, 1]) g.loft(s.wing.map(([x, y, h, w]) => [x, y + w * 0.4, h, w * 1.6]), fine(20, 13), fine(10, 8), s.wingPaint, { z: s.z.map((z) => z * q * 0.78) });
  const t = s.nodes[1], t0 = s.nodes[0]; tail(g, p, t[0], t[1], Math.atan2(t[1] - t0[1], t[0] - t0[0]) * 0.8);
  if (s.legs) {
    const r = Math.max(0.004, s.legs * 0.045), mid = s.nodes[Math.floor(L / 2) - 1], f = hex(s.legColor);
    for (const q of [-1, 1]) { const z = q * s.nodes[3][3] * 0.45, x = mid[0] + 0.02; g.loft([[x - 0.004, -s.legs, r, r], [x, mid[1] - mid[2] * 0.6, r * 1.4, r * 1.4]], 2, 6, F(f), { z: [z, z], pin: () => [0, 0, 0, 2] }); const k = Math.max(0.055, Math.abs(s.legs)) * 0.45; g.loft([[x - 0.01, -s.legs + r, r, r], [x + k, -s.legs + r * 0.4, r * 0.5, k * 0.5]], 3, 6, F(f), { z: [z, z], pin: () => [0, 0, 0, 2] }); }
  }
  return g.build();
}

/** Joints: aW = side, shoulder y, shoulder z, wrist for wings; 0, pivot, weight, code for tail (1), legs (2) and head (3). */
const POSE = /* glsl */ `
attribute vec4 aW, aA, aB; varying vec3 vFe;
vec2 rot(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
void birdPose(inout vec3 p, inout vec3 n) {
  if (aW.x != 0.0) {
    float s = aW.x, wr = aW.w, d = s * p.z - aW.z, y = p.y - aW.y; vec3 m = vec3(n.xy, s * n.z);
    // Wing tips twist with the beat, washing out on the way down.
    float tw = aA.w * clamp(d / wr, 0.0, 2.4); y += p.x * tw; m.x -= tw * m.y;
    float k = smoothstep(-0.2, 0.2, (d - wr) / wr);
    vec2 q = rot(vec2(p.x, d - wr), aA.z * k); m.xz = rot(m.xz, aA.z * k);
    q = rot(vec2(q.x, q.y + wr), -0.42 * aA.z * smoothstep(0.0, 0.3 * wr, d)); m.xz = rot(m.xz, -0.42 * aA.z);
    float h = aA.y * k; vec2 v = rot(vec2(q.y - wr, y), h); m.zy = rot(m.zy, h);
    float a = aA.x * smoothstep(-0.05 * wr, 0.2 * wr, d); v = rot(vec2(v.x + wr, v.y), a); m.zy = rot(m.zy, a);
    p = vec3(q.x, v.y + aW.y, s * (v.x + aW.z)); n = vec3(m.xy, s * m.z);
  } else if (aW.w == 1.0) { float x = p.x - aW.y; p.y -= x * aB.x; p.z *= 1.0 + (1.0 - exp(x * 20.0)) * aB.w; n.x += aB.x * n.y; }
  else if (aW.w == 2.0) { p *= aB.y; }
  else if (aW.w == 3.0 && aB.z != 0.0) { float a = aB.z * aW.z; p.xz = rot(vec2(p.x - aW.y, p.z), a) + vec2(aW.y, 0.0); n.xz = rot(n.xz, a); }
}
`;
/** One look for every bird: matte feathers with faint shafts and rows, lit through a little. */
export function birdMaterial(atm: Atmosphere) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uSunDir = atm.u.uSunDir; s.uniforms.uSunCol = atm.u.uSunCol; s.uniforms.uCover = atm.u.uCover;
    s.vertexShader = POSE + s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normal, bp = position; birdPose(bp, objectNormal); vFe = vec3(uv, step(1.5, uv.x));').replace('#include <begin_vertex>', 'vec3 transformed = bp;');
    s.fragmentShader = 'uniform vec3 uSunDir, uSunCol; uniform float uCover; varying vec3 vFe;\n' + s.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float l = vFe.x * 34.0 + vFe.y * 2.0, w = fwidth(l), r = vFe.y * 4.0; diffuseColor.rgb *= 1.0 - vFe.z * smoothstep(0.6, 0.1, w) * (0.16 * smoothstep(0.32, 0.5, abs(fract(l) - 0.5)) * smoothstep(0.25, 0.5, vFe.y) + 0.07 * smoothstep(0.7, 1.0, fract(r))); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float back = max(0.0, -dot(normalize(vNormal), normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz))); totalEmissiveRadiance += vFe.z * diffuseColor.rgb * uSunCol * back * 0.11 * (1.0 - 0.95 * smoothstep(0.55, 1.0, uCover)); }`);
  };
  return hazed(m, atm);
}

/** Every bird of one species, in one pose (wings out or folded), in one draw call. */
export class Flock {
  readonly mesh: THREE.InstancedMesh; readonly a: Float32Array; readonly b: Float32Array; readonly max: number; n = 0; private warm = 4;
  constructor(kind: BirdKind, sitting: boolean, mat: THREE.Material, max: number) {
    let g = shapes.get(`${kind}${sitting}`); if (!g) shapes.set(`${kind}${sitting}`, g = (sitting ? sitShape : flyShape)(PLANS[kind]()));
    const q = new THREE.BufferGeometry(); q.index = g.index; for (const k of Object.keys(g.attributes)) q.setAttribute(k, g.attributes[k]);
    this.max = max; this.a = new Float32Array(max * 4); this.b = new Float32Array(max * 4); q.setAttribute('aA', new THREE.InstancedBufferAttribute(this.a, 4).setUsage(THREE.DynamicDrawUsage)); q.setAttribute('aB', new THREE.InstancedBufferAttribute(this.b, 4).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.InstancedMesh(q, mat, max); this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.frustumCulled = false; this.mesh.count = 0;
  }
  get m() { return this.mesh.instanceMatrix.array as Float32Array; }
  /** Drawn empty for the first frames, so the shader is ready before the first bird turns up. */
  flush() {
    const g = this.mesh.geometry; this.mesh.count = this.n; this.mesh.visible = this.n > 0 || this.warm-- > 0; if (!this.n) return;
    this.mesh.instanceMatrix.needsUpdate = true; g.attributes.aA.needsUpdate = true; g.attributes.aB.needsUpdate = true; this.n = 0;
  }
}
const shapes = new Map<string, THREE.BufferGeometry>();
export const canSit = (k: BirdKind) => !!SITS[k];
const SITS: Partial<Record<BirdKind, true>> = { herring: true, yellowleg: true, blackhead: true, cormorant: true, drake: true, duck: true, swan: true, flamingo: true, feeding: true, puffin: true, pelican: true };
