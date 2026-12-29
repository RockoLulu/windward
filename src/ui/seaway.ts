import { GLOBE } from '../sim/earth.ts';
import { DEG, clamp } from '../sim/math.ts';
import { REGION_IDS } from '../sim/world.ts';
import { LAND } from '../render/globeData.ts';
import { REACH } from '../render/globeMap.ts';
import { apart, between, spot, unit, type Spot } from './orb.ts';

/** Ways over the globe that keep to the water: searched on a grid, then drawn tight and round like a rope laid between the coasts. */
const M = 48, FREE = 3;
type V = [number, number, number]; const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
interface Tile { c: V; e: V; s: V; /** Half the width of the picture, degrees. */ half: number; /** Degrees to the nearest coast, below zero on land. */ d: Float32Array }
let tiles: Tile[] | null = null;
const load = () => (tiles ??= REGION_IDS.map((id, n) => {
  const g = GLOBE[id], half = g.size * REACH, bits = atob(LAND[n]), land = (k: number) => (bits.charCodeAt(k >> 3) >> (k & 7)) & 1, cell = (2 * half) / M, far = [new Float32Array(M * M), new Float32Array(M * M)];
  // Distance to land for the water and to water for the land: two sweeps each.
  far.forEach((f, w) => { for (let k = 0; k < M * M; k++) f[k] = land(k) === (w ? 0 : 1) ? 0 : 99; const near = (i: number, j: number, u: number, v: number) => { const x = i + u, y = j + v; if (x >= 0 && y >= 0 && x < M && y < M) f[j * M + i] = Math.min(f[j * M + i], f[y * M + x] + (u && v ? 1.414 : 1)); };
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) for (const [u, v] of [[-1, 0], [0, -1], [-1, -1], [1, -1]]) near(i, j, u, v); for (let j = M - 1; j >= 0; j--) for (let i = M - 1; i >= 0; i--) for (const [u, v] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) near(i, j, u, v); });
  const a = g.lat * DEG, o = g.lon * DEG; return { c: unit(g), e: [-Math.sin(o), 0, -Math.cos(o)], s: [Math.sin(a) * Math.cos(o), -Math.cos(a), -Math.sin(a) * Math.sin(o)], half, d: far[0].map((v, k) => (v ? v - 0.5 : 0.5 - far[1][k]) * cell) };
}));
const room = (p: V): number => {
  let least = 99; for (const t of load()) {
    if (dot(p, t.c) < 0.8) continue; const k = DEG * t.half, u = dot(p, t.e) / k, v = dot(p, t.s) / k, x = clamp(u, -1, 1), y = clamp(v, -1, 1), i = clamp(((x + 1) / 2) * M - 0.5, 0, M - 1.001), j = clamp(((y + 1) / 2) * M - 0.5, 0, M - 1.001), a = i | 0, b = j | 0, f = i - a, g = j - b, n = b * M + a;
    least = Math.min(least, (t.d[n] * (1 - f) + t.d[n + 1] * f) * (1 - g) + (t.d[n + M] * (1 - f) + t.d[n + M + 1] * f) * g + Math.hypot(u - x, v - y) * t.half);
  } return least;
};
/** Degrees from a place on the globe to the nearest coast on it, below zero on land. */
export const seaRoom = (s: Spot) => room(unit(s));

const STEP = 0.75, W = 360 / STEP, H = 236, TOP = (H / 2) * STEP, rooms = new Float32Array(W * H).fill(NaN);
const cellOf = (s: Spot) => clamp(Math.floor((s.lat + TOP) / STEP), 0, H - 1) * W + (Math.floor((s.lon + 180) / STEP) + W) % W, spotOf = (k: number): Spot => ({ lat: (((k / W) | 0) + 0.5) * STEP - TOP, lon: ((k % W) + 0.5) * STEP - 180 }), roomAt = (k: number) => (Number.isNaN(rooms[k]) ? (rooms[k] = room(unit(spotOf(k)))) : rooms[k]);
/** Close to a coast every mile counts for more, and over land one goes only when shut in. */
const toll = (r: number) => (r < 0 ? 45 : 1 + 2.5 * Math.max(0, 1 - r / FREE) ** 2);
function search(a: Spot, b: Spot): Spot[] {
  const from = cellOf(a), to = cellOf(b), cost = new Map([[from, 0]]), back = new Map<number, number>(), heap: [number, number][] = [[0, from]], shut = new Set<number>();
  const push = (e: [number, number]) => { let i = heap.push(e) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= e[0]) break; heap[i] = heap[p]; i = p; } heap[i] = e; };
  const pop = () => { const r = heap[0], e = heap.pop()!; let i = 0; if (heap.length) { for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= e[0]) break; heap[i] = heap[c]; i = c; } heap[i] = e; } return r[1]; };
  while (heap.length) {
    const k = pop(); if (k === to) break; if (shut.has(k)) continue; shut.add(k); const p = spotOf(k), y = (k / W) | 0, x = k % W, w = Math.cos(p.lat * DEG);
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { if (!(u || v) || y + v < 0 || y + v >= H) continue; const n = (y + v) * W + ((x + u + W) % W); if (shut.has(n)) continue; const c = cost.get(k)! + STEP * Math.hypot(u * w, v) * (toll(roomAt(k)) + toll(roomAt(n))) / 2; if (c < (cost.get(n) ?? Infinity)) { cost.set(n, c); back.set(n, k); push([c + apart(spotOf(n), b) / DEG, n]); } }
  }
  const way: Spot[] = [b]; for (let k = back.get(to); k !== undefined && k !== from; k = back.get(k)) way.push(spotOf(k)); way.push(a); return way.reverse();
}
/** Evenly spaced points along a line, degrees apart. */
function even(l: Spot[], gap: number): Spot[] {
  const far = [0]; for (let i = 1; i < l.length; i++) far.push(far[i - 1] + apart(l[i - 1], l[i]) / DEG); const n = Math.max(2, Math.ceil(far[far.length - 1] / gap)), out: Spot[] = []; let i = 0;
  for (let k = 0; k <= n; k++) { const d = (far[far.length - 1] * k) / n; while (i + 2 < l.length && far[i + 1] < d) i++; out.push(between(l[i], l[i + 1], clamp((d - far[i]) / Math.max(1e-9, far[i + 1] - far[i]), 0, 1))); } return out;
}
const known = new Map<string, Spot[][]>();
/** The way by water through the places given, one piece for each leg; the ends stay where they are, the places between are only passed near by. */
export function seaway(...via: Spot[]): Spot[][] {
  const key = via.map((s, i) => (i ? `${s.lat.toFixed(2)} ${s.lon.toFixed(2)}` : String(cellOf(s)))).join(), had = known.get(key); if (had) { const l = had.map((q) => [...q]); l[0][0] = via[0]; return l; }
  const ends = [0], all: V[] = []; for (let i = 1; i < via.length; i++) { const l = even(search(via[i - 1], via[i]), 0.7).map(unit); all.push(...(i > 1 ? l.slice(1) : l)); ends.push(all.length - 1); }
  const E = 0.25 * DEG, one = (v: V): V => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
  for (let n = 0; n < 160; n++) for (let q = 1; q < all.length - 1; q++) {
    const i = n % 2 ? all.length - 1 - q : q, a = all[i - 1], b = all[i + 1], o = all[i]; let p = one([o[0] * 0.3 + (a[0] + b[0]) * 0.35, o[1] * 0.3 + (a[1] + b[1]) * 0.35, o[2] * 0.3 + (a[2] + b[2]) * 0.35]);
    const r = room(p), want = 1.3; if (r < want) {
      // Uphill, away from the nearest coast; in a narrow place that is its middle.
      const g: V = [0, 0, 0]; for (let k = 0; k < 3; k++) { const h: V = [...p]; h[k] += E; g[k] = room(one(h)) - r; } const l = Math.hypot(...g); if (l > 1e-6) { const m = Math.min(0.35, want - r) * DEG / l, u = one([p[0] + g[0] * m, p[1] + g[1] * m, p[2] + g[2] * m]); if (room(u) > r) p = u; }
      if (room(p) < 0 && room(o) > room(p)) p = o;
    } all[i] = p;
  }
  const l = all.map(spot), out = ends.slice(1).map((e, i) => l.slice(ends[i], e + 1)); if (known.size > 60) known.clear(); known.set(key, out); return out.map((q) => [...q]);
}
