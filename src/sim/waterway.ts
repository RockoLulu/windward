import { iceAt } from './ice.ts';
import { clamp } from './math.ts';
import type { DepthMap } from './world.ts';

export interface Point { x: number; z: number }
/** Water of at least `need` metres and no ice all along a straight line, with `room` metres to either side? */
export function open(map: DepthMap, ax: number, az: number, bx: number, bz: number, need: number, room = 0) {
  const L = Math.hypot(bx - ax, bz - az), hx = (bx - ax) / (L || 1), hz = (bz - az) / (L || 1), n = Math.ceil(L / 9);
  for (let i = 0; i <= n; i++) { const d = (L * i) / (n || 1), x = ax + hx * d, z = az + hz * d; if (map.heightAt(x, z) > -need || iceAt(x, z) > 0.02 || (room && (map.heightAt(x - hz * room, z + hx * room) > -need || map.heightAt(x + hz * room, z - hx * room) > -need))) return false; }
  return true;
}
/** Metres of such water ahead, up to `reach`. */
export function ahead(map: DepthMap, x: number, z: number, h: number, reach: number, need: number, step = 6) { const sx = Math.sin(h), sz = -Math.cos(h); for (let d = step; d < reach; d += step) if (map.heightAt(x + sx * d, z + sz * d) > -need) return d - step; return reach; }

const LIMIT = 14000;
/** A way through water deep enough for a vessel, as few corners as it takes. Ends as near to the goal as she can get. */
export function lane(map: DepthMap, from: Point, to: Point, need: number, limit = LIMIT): Point[] {
  if (open(map, from.x, from.z, to.x, to.z, need, 6)) return [to];
  const S = map.texel, N = map.nx, cell = (p: Point) => clamp(Math.floor((p.z + map.halfZ) / S), 0, map.nz - 1) * N + clamp(Math.floor((p.x + map.halfX) / S), 0, N - 1), D = map.depth, a = cell(from), b = cell(to), bi = b % N, bj = (b / N) | 0;
  const far = new Map<number, number>([[a, 0]]), back = new Map<number, number>(), done = new Set<number>(), heap: number[] = [], key: number[] = []; let best = a, least = Infinity;
  const push = (c: number, k: number) => { let i = heap.length; heap.push(c); key.push(k); while (i) { const p = (i - 1) >> 1; if (key[p] <= k) break; heap[i] = heap[p]; key[i] = key[p]; i = p; } heap[i] = c; key[i] = k; };
  const pop = () => { const top = heap[0], c = heap.pop()!, k = key.pop()!, n = heap.length; if (n) { let i = 0; for (;;) { let q = i * 2 + 1; if (q >= n) break; if (q + 1 < n && key[q + 1] < key[q]) q++; if (key[q] >= k) break; heap[i] = heap[q]; key[i] = key[q]; i = q; } heap[i] = c; key[i] = k; } return top; };
  push(a, 0);
  while (heap.length && done.size < limit) {
    const c = pop(); if (done.has(c)) continue; done.add(c); const i = c % N, j = (c / N) | 0, h = Math.hypot(i - bi, j - bj); if (h < least) { least = h; best = c; } if (c === b) break; const g = far.get(c)!;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue; const x = i + di, y = j + dj; if (x < 1 || y < 1 || x >= N - 1 || y >= map.nz - 1) continue; const q = y * N + x; if (done.has(q) || D[q] > -need || (di && dj && (D[j * N + x] > -need || D[y * N + i] > -need))) continue;
      // Narrow water costs a little more, so that she keeps off the banks.
      const tight = D[q + 1] > -need || D[q - 1] > -need || D[q + N] > -need || D[q - N] > -need ? 1.6 : iceAt((x + 0.5) * S - map.halfX, (y + 0.5) * S - map.halfZ) > 0.02 ? 5 : 1, w = g + (di && dj ? 1.414 : 1) * tight, was = far.get(q); if (was !== undefined && was <= w) continue; far.set(q, w); back.set(q, c); push(q, w + 1.3 * Math.hypot(x - bi, y - bj));
    }
  }
  const at = (c: number): Point => ({ x: ((c % N) + 0.5) * S - map.halfX, z: (((c / N) | 0) + 0.5) * S - map.halfZ }), raw: Point[] = []; for (let c: number | undefined = best; c !== undefined && c !== a; c = back.get(c)) raw.unshift(at(c));
  if (best === b && open(map, raw[raw.length - 1]?.x ?? from.x, raw[raw.length - 1]?.z ?? from.z, to.x, to.z, need)) raw.push(to);
  const out: Point[] = []; let p = from; for (let i = 0; i < raw.length; ) { let k = i; for (let j = Math.min(raw.length - 1, i + 40); j > i; j--) if (open(map, p.x, p.z, raw[j].x, raw[j].z, need, 5)) { k = j; break; } out.push(raw[k]); p = raw[k]; i = k + 1; }
  return out;
}
