import { TAU, clamp, hash2, smooth } from './math.ts';
import { HARBOURS, REGION, terrainHeight } from './world.ts';

/** Animals that live on the shores of the ice: where they are follows from place and clock alone. */
export interface Colony { kind: 'penguin' | 'king' | 'walrus'; x: number; z: number; /** Metres round the middle, how many, bearing of the water. */ r: number; n: number; h: number; /** Metres to the water. */ way: number }
/** A bear and the ground it walks over: a closed way of so many metres. */
export interface Round { x: Float32Array; z: Float32Array; n: number; L: number; seed: number }
export interface Stand { x: number; z: number; h: number; walked: number; moving: number }

const WISH: Record<string, [Colony['kind'], number, number, number, number][]> = {
  antarctic: [['penguin', -3700, -2350, 24, 170], ['penguin', 1800, -2550, 26, 200], ['penguin', -2700, -2700, 24, 150], ['king', 500, 2750, 13, 46], ['penguin', 4000, 550, 20, 110], ['penguin', -4300, -1300, 24, 130], ['penguin', 2550, 1450, 14, 70]],
  arctic: [['walrus', -2700, -800, 11, 26], ['walrus', -3150, 2000, 12, 30], ['walrus', 3000, 100, 9, 18]],
};
const BEARS: Record<string, [number, number][]> = { arctic: [[-2550, -1700], [-3300, 3000], [2500, -2000], [900, -2900], [-3000, 1700], [3100, 900], [-900, 2100], [2050, 2500]] };
/** Slope and height tell a beach where something heavy can lie. */
const lies = (x: number, z: number, lo: number, hi: number, s: number) => { const h = terrainHeight(x, z); return h > lo && h < hi && Math.abs(terrainHeight(x + 9, z) - h) < 9 * s && Math.abs(terrainHeight(x, z + 9) - h) < 9 * s && Math.abs(terrainHeight(x - 9, z) - h) < 9 * s && Math.abs(terrainHeight(x, z - 9) - h) < 9 * s; };
/** Bearing and distance of the nearest water. */
function shore(x: number, z: number, R: number): [number, number] | null { for (let d = 6; d < R; d += 6) for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU; if (terrainHeight(x + Math.sin(a) * d, z - Math.cos(a) * d) < -0.2) return [a, d]; } return null; }
let known = '', herds: Colony[] = [], rounds: Round[] = [];
function settle() {
  if (known === REGION.id) return; known = REGION.id; herds = []; rounds = [];
  for (const [kind, X, Z, r, n] of WISH[known] ?? []) {
    let best: Colony | null = null, least = 1e9; const heavy = kind === 'walrus', near = heavy ? 34 : 75;
    for (let d = 0; d < 1500 && d < least + 200; d += 25) for (let i = 0, m = Math.max(1, Math.round((d * TAU) / 30)); i < m; i++) {
      const a = (i / m) * TAU, x = X + Math.sin(a) * d, z = Z - Math.cos(a) * d; if (!lies(x, z, heavy ? 0.7 : 1.4, heavy ? 3 : 9, heavy ? 0.13 : 0.2) || herds.some((c) => Math.hypot(c.x - x, c.z - z) < 500) || HARBOURS.some((h) => Math.hypot(h.x - x, h.z - z) < 95)) continue; const s = shore(x, z, near); if (!s) continue;
      let ok = 0; for (let q = 0; q < 8; q++) { const e = q * 0.785, h = terrainHeight(x + Math.cos(e) * r * 0.8, z + Math.sin(e) * r * 0.8); if (h > 0.4 && h < 14) ok++; } const c = d + (8 - ok) * 90 + s[1] * 3; if (c < least) { least = c; best = { kind, x, z, r, n, h: s[0], way: s[1] }; }
    }
    if (best) herds.push(best);
  }
  // Bears: along the beach for a few hundred metres, then back a little higher up.
  (BEARS[known] ?? []).forEach(([X, Z], seed) => {
    for (let d = 0; d < 1000; d += 40) for (let i = 0, m = Math.max(1, Math.round((d * TAU) / 60)); i < m; i++) {
      const a = (i / m) * TAU, x = X + Math.sin(a) * d, z = Z - Math.cos(a) * d; if (!lies(x, z, 1, 12, 0.25) || !shore(x, z, 60) || HARBOURS.some((h) => Math.hypot(h.x - x, h.z - z) < 350)) continue; const w = walk(x, z, seed); if (w) { rounds.push(w); return; }
    }
  });
}
/** Follows the contour one way, turns, and comes back. */
function walk(x0: number, z0: number, seed: number): Round | null {
  const p: [number, number][] = [[x0, z0]]; let x = x0, z = z0, a = hash2(seed, 3, 941) * TAU;
  for (let k = 0; k < 40; k++) { let best = 1e9, to = a; for (let o = -1.2; o <= 1.21; o += 0.2) { const u = x + Math.sin(a + o) * 9, v = z - Math.cos(a + o) * 9, h = terrainHeight(u, v), s = Math.abs(h - terrainHeight(x, z)) / 9, c = Math.abs(h - (2.4 + 2 * hash2(seed, k >> 3, 943))) + 12 * Math.max(0, s - 0.22) + Math.abs(o) * 0.7 + (h < 0.6 ? 90 : 0) + (s > 0.5 ? 60 : 0); if (c < best) { best = c; to = a + o; } } if (best > 30) break; a = to; x += Math.sin(a) * 9; z -= Math.cos(a) * 9; p.push([x, z]); }
  if (p.length < 12) return null; const all = [...p, ...p.slice(1, -1).reverse()], n = all.length; return { x: Float32Array.from(all, (q) => q[0]), z: Float32Array.from(all, (q) => q[1]), n, L: n * 9, seed };
}
export const colonies = () => { settle(); return herds; };
export const bears = () => { settle(); return rounds; };

/** Where a bear is: it ambles for a while, stops, looks about, goes on. */
export function bearAt(r: Round, t: number, out: Stand): Stand {
  const T = 95 + 9 * r.seed, q = t / T + hash2(r.seed, 1, 947) * 9, k = Math.floor(q), f = q - k, go = 0.62, STEP = 74, u = clamp(f / go, 0, 1), s = (k + (u - 0.055 * Math.sin(u * TAU) * 0)) * STEP, at = (d: number): [number, number] => { const e = (((d / 9) % r.n) + r.n) % r.n, i = Math.floor(e), g = e - i, j = (i + 1) % r.n; return [r.x[i] + (r.x[j] - r.x[i]) * g, r.z[i] + (r.z[j] - r.z[i]) * g]; };
  const [x, z] = at(s), [a, b] = at(s + 5), [c, d] = at(s - 5); out.x = x; out.z = z; out.h = Math.atan2(a - c, d - b); out.walked = s; out.moving = smooth(0, 0.02, f) * smooth(go, go - 0.02, f); return out;
}
/** One of a colony. Penguins stand about; some are on their way down to the water or back, in single file. */
export function member(c: Colony, i: number, t: number, out: Stand): Stand {
  const u = hash2(i, c.n, 951), a = i * 2.39996 + u, d = c.r * Math.sqrt((i + 0.5) / c.n) * (0.88 + 0.24 * hash2(i, c.n, 953)), goes = c.kind !== 'walrus' && u > 0.8, sx = Math.sin(c.h), sz = -Math.cos(c.h); out.walked = out.moving = 0;
  if (!goes) { const turn = Math.floor(t / 23 + u * 40), k = smooth(0, 0.05, (t / 23 + u * 40) % 1), h = (n: number) => hash2(i, n, 957) * TAU; let e = h(turn) - h(turn - 1); e = Math.atan2(Math.sin(e), Math.cos(e)); out.x = c.x + Math.cos(a) * d; out.z = c.z + Math.sin(a) * d; out.h = c.kind === 'walrus' ? c.h + (hash2(i, 5, 959) - 0.5) * 2.2 + (u > 0.55 ? Math.PI : 0) : h(turn - 1) + e * k; return out; }
  // Down one track and up the other; half a minute at the edge before they dare.
  const L = c.way + c.r * 0.7, lap = (2 * L) / 0.55 + 70, q = (((t + u * 7919) % lap) + lap) % lap, down = L / 0.55, s = q < down ? q * 0.55 : q < down + 70 ? L : L - (q - down - 70) * 0.55, side = (q < down + 35 ? 1.6 : -1.6) + 0.5 * Math.sin(s * 0.3 + u * 30) + (q >= down && q < down + 70 ? (hash2(i, 7, 961) - 0.5) * 7 : 0), e = s - c.r * 0.7;
  out.x = c.x + sx * e - sz * side; out.z = c.z + sz * e + sx * side; out.h = c.h + (q < down + 35 ? 0 : Math.PI) + 0.25 * Math.sin(s * 0.4 + u * 9); out.moving = q < down || q > down + 70 ? 1 : 0; out.walked = s; return out;
}
/** What sits on a piece of drift ice, by its number: 0 nothing, 1 seals, 2 walrus or penguins, 3 a bear. */
export function guests(key: number, r: number): 0 | 1 | 2 | 3 { const u = hash2(key & 0xffff, key >> 16, 963), cold = REGION.id === 'arctic'; if (r > 17 && u > 0.94 && cold) return 3; return r > 7 ? (u < 0.1 ? 1 : u < (cold ? 0.15 : 0.24) ? 2 : 0) : r > 3.2 && u < 0.05 ? 1 : 0; }
