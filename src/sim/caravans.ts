import { ASHARA, OASIS } from './desertLand.ts';
import { hash2, smooth } from './math.ts';
import { terrainHeight } from './world.ts';

/** Where a train of camels goes to and fro: a point every STEP metres. */
export interface Trail { x: Float32Array; z: Float32Array; n: number; camels: number; walkers: number; seed: number }
const STEP = 6, CELL = 45, PACE = 1.25, REST = 420;

/** The way a leader would take: round the steep faces and past soft ground, or along the beach. */
function route(ax: number, az: number, bx: number, bz: number, beach: boolean): [number, number][] {
  const M = beach ? 700 : 900, x0 = Math.min(ax, bx) - M, z0 = Math.min(az, bz) - M, W = Math.ceil((Math.abs(ax - bx) + 2 * M) / CELL), H = Math.ceil((Math.abs(az - bz) + 2 * M) / CELL), h = new Float32Array(W * H), g = new Float32Array(W * H).fill(1e9), from = new Int32Array(W * H).fill(-1), done = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) h[j * W + i] = terrainHeight(x0 + i * CELL, z0 + j * CELL);
  const at = (x: number, z: number) => Math.round((z - z0) / CELL) * W + Math.round((x - x0) / CELL), a = at(ax, az), b = at(bx, bz), heap: number[] = [a]; g[a] = 0;
  while (heap.length) {
    let q = heap[0]; const last = heap.pop()!; if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && g[heap[c + 1]] < g[heap[c]]) c++; if (g[heap[c]] >= g[last]) break; heap[i] = heap[c]; i = c; } heap[i] = last; } else q = last;
    if (done[q]) continue; done[q] = 1; if (q === b) break; const i = q % W, j = (q / W) | 0;
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
      const I = i + u, J = j + v, k = J * W + I; if ((!u && !v) || I < 0 || J < 0 || I >= W || J >= H || done[k] || h[k] < 1.5) continue; const d = u && v ? 1.414 : 1, more = beach ? Math.max(0, h[k] - 5) * 0.5 : 0.01 * h[k]; if (g[q] + d * (1 + more) >= g[k]) continue;
      // The steepest piece counts: between two corners there may be a crest.
      let s = 0, was = h[q]; for (let e = 1; e <= 5; e++) { const y = e < 5 ? terrainHeight(x0 + (i + u * e * 0.2) * CELL, z0 + (j + v * e * 0.2) * CELL) : h[k]; s = Math.max(s, (Math.abs(y - was) * 5) / (d * CELL)); was = y; }
      const c = g[q] + d * (1 + 60 * s * s + 2500 * Math.max(0, s - 0.3) ** 2 + more); if (c >= g[k]) continue;
      g[k] = c; from[k] = q; heap.push(k); for (let e = heap.length - 1; e > 0;) { const p = (e - 1) >> 1; if (g[heap[p]] <= g[heap[e]]) break; [heap[p], heap[e]] = [heap[e], heap[p]]; e = p; }
    }
  }
  const out: [number, number][] = []; if (from[b] < 0) return out; for (let q = b; q >= 0; q = from[q]) out.push([x0 + (q % W) * CELL, z0 + ((q / W) | 0) * CELL]); return out.reverse();
}
/** Steepest piece between two points. */
function steep(a: [number, number], b: [number, number]) { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = Math.ceil(l / 9); let m = 0, was = terrainHeight(a[0], a[1]); for (let i = 1; i <= n; i++) { const y = terrainHeight(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n); m = Math.max(m, (Math.abs(y - was) * n) / l); was = y; } return m; }
function trail(p: [number, number][], camels: number, walkers: number, seed: number): Trail | null {
  if (p.length < 6) return null; for (let k = 0; k < 6; k++) for (let i = 1; i < p.length - 1; i++) { const o = p[i], q: [number, number] = [(p[i - 1][0] + 2 * o[0] + p[i + 1][0]) / 4, (p[i - 1][1] + 2 * o[1] + p[i + 1][1]) / 4], of = (c: [number, number]) => Math.max(steep(p[i - 1], c), steep(c, p[i + 1])), s = of(q); if (s < 0.32 || s < of(o)) p[i] = q; }
  const x: number[] = [], z: number[] = []; let left = 0; for (let i = 1; i < p.length; i++) { const [ax, az] = p[i - 1], dx = p[i][0] - ax, dz = p[i][1] - az, l = Math.hypot(dx, dz) || 1; for (; left < l; left += STEP) { x.push(ax + (dx * left) / l); z.push(az + (dz * left) / l); } left -= l; }
  return { x: Float32Array.from(x), z: Float32Array.from(z), n: x.length, camels, walkers, seed };
}
let made: Trail[] | null = null;
/** Worked out once: the land does not change. */
export function trails(): Trail[] {
  for (const _ of lay()); return made!;
}
/** The same, one after another. */
export function* lay(): Generator<void> {
  if (made) return; const l = [];
  for (const f of [() => trail(route(900, -2830, OASIS.x + 330, OASIS.z + 60, false), 8, 2, 1), () => trail(route(-3150, -2830, ASHARA.x + 160, ASHARA.z + 420, false), 6, 2, 2), () => trail(route(-3050, -2680, 850, -2700, true), 7, 2, 3)]) { l.push(f()); yield; } made = l.filter((t): t is Trail => !!t);
}
export interface Step { x: number; z: number; h: number; /** Metres walked, for the legs. */ walked: number; moving: number }
/** Member `i` of the train at a time: there, a rest, back, a rest. The same for everybody. */
export function member(r: Trail, i: number, t: number, o: Step): Step {
  const L = (r.n - 1) * STEP, train = r.camels * 4.6, run = L - train, T = run / PACE, cycle = 2 * (T + REST), q = (((t + r.seed * 1310) % cycle) + cycle) % cycle, back = q >= T + REST, e = back ? q - T - REST : q, f = Math.min(e, T), s = f * PACE;
  // The leader comes first both ways; on the way back the train has turned round.
  const gap = i * 4.6 + 0.8 * hash2(i, r.seed, 77), pos = back ? L - train - s + gap : train + s - gap, k = Math.max(0, Math.min(r.n - 1.001, pos / STEP)), n = k | 0, g = k - n, m = Math.min(r.n - 1, n + 2), l = Math.max(0, n - 1), side = 0.7 * Math.sin(k * 0.21 + i) * 0.6;
  let dx = r.x[m] - r.x[l], dz = r.z[m] - r.z[l]; const d = (Math.hypot(dx, dz) || 1) * (back ? -1 : 1); dx /= d; dz /= d;
  o.x = r.x[n] + (r.x[n + 1] - r.x[n]) * g - dz * side; o.z = r.z[n] + (r.z[n + 1] - r.z[n]) * g + dx * side; o.h = Math.atan2(dx, -dz); o.walked = s; o.moving = e < T ? smooth(0, 3, e) * smooth(T, T - 3, e) : 0; return o;
}
