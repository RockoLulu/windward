/** Geometry helpers for the bake: ray casting, smoothing, normals, UV islands and packing. */
import type { V3 } from './mh.ts';

export class Bvh {
  private readonly P: Float64Array; private readonly T: ArrayLike<number>; private readonly order: Int32Array; private readonly box: number[] = []; private readonly kid: number[] = [];
  constructor(pos: Float64Array, tri: ArrayLike<number>) {
    this.P = pos; this.T = tri; const n = tri.length / 3; this.order = Int32Array.from({ length: n }, (_, i) => i);
    const c = new Float64Array(n * 3); for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) c[i * 3 + a] = (pos[tri[i * 3] * 3 + a] + pos[tri[i * 3 + 1] * 3 + a] + pos[tri[i * 3 + 2] * 3 + a]) / 3;
    const build = (s: number, e: number): number => {
      const id = this.kid.length / 2; this.kid.push(0, 0); const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
      for (let i = s; i < e; i++) for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) { const x = pos[tri[this.order[i] * 3 + k] * 3 + a]; b[a] = Math.min(b[a], x); b[a + 3] = Math.max(b[a + 3], x); }
      this.box.push(...b);
      if (e - s <= 4) { this.kid[id * 2] = -1 - s; this.kid[id * 2 + 1] = e; return id; }
      const d = [b[3] - b[0], b[4] - b[1], b[5] - b[2]], ax = d.indexOf(Math.max(...d)), part = this.order.slice(s, e).sort((p, q) => c[p * 3 + ax] - c[q * 3 + ax]); this.order.set(part, s);
      const m = (s + e) >> 1; this.kid[id * 2] = build(s, m); this.kid[id * 2 + 1] = build(m, e); return id;
    };
    if (n) build(0, n);
  }
  /** Nearest or farthest hit along a ray. */
  cast(o: V3, d: V3, tmax = 1e9, far = false, any = false): { t: number; tri: number; u: number; v: number } | null {
    let best: { t: number; tri: number; u: number; v: number } | null = null; const st = [0], { P, T } = this;
    while (st.length) {
      const id = st.pop()!, b = id * 6; let t0 = 1e-5, t1 = far || !best ? tmax : best.t, ok = true;
      for (let a = 0; a < 3; a++) { const i = 1 / (d[a] || 1e-12); let p = (this.box[b + a] - o[a]) * i, q = (this.box[b + 3 + a] - o[a]) * i; if (p > q) [p, q] = [q, p]; t0 = Math.max(t0, p); t1 = Math.min(t1, q); if (t0 > t1) { ok = false; break; } }
      if (!ok) continue;
      if (this.kid[id * 2] >= 0) { st.push(this.kid[id * 2], this.kid[id * 2 + 1]); continue; }
      for (let i = -1 - this.kid[id * 2]; i < this.kid[id * 2 + 1]; i++) {
        const f = this.order[i], A = T[f * 3] * 3, B = T[f * 3 + 1] * 3, C = T[f * 3 + 2] * 3;
        const e1x = P[B] - P[A], e1y = P[B + 1] - P[A + 1], e1z = P[B + 2] - P[A + 2], e2x = P[C] - P[A], e2y = P[C + 1] - P[A + 1], e2z = P[C + 2] - P[A + 2];
        const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x, det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-14) continue;
        const inv = 1 / det, sx = o[0] - P[A], sy = o[1] - P[A + 1], sz = o[2] - P[A + 2], u = (sx * px + sy * py + sz * pz) * inv; if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv; if (v < 0 || u + v > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * inv; if (t < 1e-5 || t > tmax) continue;
        if (any) return { t, tri: f, u, v };
        if (!best || (far ? t > best.t : t < best.t)) best = { t, tri: f, u, v };
      }
    }
    return best;
  }
}

export function normals(pos: Float64Array, tri: ArrayLike<number>): Float64Array {
  const n = new Float64Array(pos.length);
  for (let i = 0; i < tri.length; i += 3) {
    const a = tri[i] * 3, b = tri[i + 1] * 3, c = tri[i + 2] * 3, ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const k of [a, b, c]) { n[k] += x; n[k + 1] += y; n[k + 2] += z; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}
export function neighbours(count: number, tri: ArrayLike<number>): Set<number>[] {
  const N = Array.from({ length: count }, () => new Set<number>());
  for (let i = 0; i < tri.length; i += 3) for (let k = 0; k < 3; k++) { N[tri[i + k]].add(tri[i + (k + 1) % 3]); N[tri[i + (k + 1) % 3]].add(tri[i + k]); }
  return N;
}
/** Shrink-free smoothing, weighted per vertex. */
export function smooth(pos: Float64Array, N: Set<number>[], k: Float32Array, it: number) {
  for (let s = 0; s < it * 2; s++) {
    const f = s % 2 ? -0.52 : 0.5, o = pos.slice();
    for (let i = 0; i < N.length; i++) if (k[i] > 0 && N[i].size) { let x = 0, y = 0, z = 0; for (const j of N[i]) { x += o[j * 3]; y += o[j * 3 + 1]; z += o[j * 3 + 2]; } const m = N[i].size; pos[i * 3] += (x / m - o[i * 3]) * f * k[i]; pos[i * 3 + 1] += (y / m - o[i * 3 + 1]) * f * k[i]; pos[i * 3 + 2] += (z / m - o[i * 3 + 2]) * f * k[i]; }
  }
}

export interface Rect { w: number; h: number; x: number; y: number }
/** Shelf packing; returns used height. */
export function pack(r: Rect[], W: number, pad: number): number {
  let x = 0, y = 0, h = 0;
  for (const q of [...r].sort((a, b) => b.h - a.h)) {
    if (x + q.w + pad * 2 > W) { x = 0; y += h; h = 0; }
    q.x = x + pad; q.y = y + pad; x += q.w + pad * 2; h = Math.max(h, q.h + pad * 2);
  }
  return y + h;
}
