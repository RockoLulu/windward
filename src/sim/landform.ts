import { clamp, hash2, lerp, smooth } from './math.ts';

/** Random numbers in a square that repeats; the graphics card reads the same table, so both see the same bumps. */
export const DOTS = new Float32Array(256 * 256); for (let i = 0; i < DOTS.length; i++) DOTS[i] = hash2(i & 255, i >> 8, 77) * 2 - 1;
/** Value noise in [-1, 1] out of the table, several times faster than hashing. */
export function vnoise(x: number, z: number, seed: number) {
  x += seed * 37.4; z += seed * 91.7; const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), a = i & 255, b = (i + 1) & 255, c = (j & 255) << 8, d = ((j + 1) & 255) << 8;
  const p = DOTS[c + a], q = DOTS[c + b], r = DOTS[d + a], s = DOTS[d + b]; return p + (q - p) * u + (r - p) * v + (p - q - r + s) * u * v;
}

/**
 * Height grid of a region's mainland and larger islands, made once when the region is entered:
 * outline -> distance to the shore -> relief -> rivers wear it down -> beaches, shelves and reefs.
 * Only + - * / and square roots go into it, so every device grows the same mountains.
 */
export class Grid {
  /** Columns, metres per cell, half the width; rows and half the height where the land is no square. */
  readonly n: number; readonly cell: number; readonly half: number; readonly rows: number; readonly halfZ: number;
  /** Past the edge: go on as it ends there (true), or as a mirror image. */
  readonly open: boolean;
  /** Elevation, metres. */
  readonly h: Float32Array;
  /** Square root of the area that drains through the cell, metres. */
  flow: Float32Array | Uint16Array;
  /** `flow` says instead what the ground is made of, and dunes and rock beds grow out of it (dunes.ts). */
  made = false;
  constructor(n: number, half: number, rows = n, open = false) { this.n = n; this.half = half; this.cell = (half * 2) / n; this.rows = rows; this.halfZ = (rows * this.cell) / 2; this.open = open; this.h = new Float32Array(n * rows); this.flow = new Float32Array(0); }
  fill(v: number) { this.h.fill(v); return this; }
  pos(i: number) { return (i + 0.5) * this.cell - this.half; }
  posZ(j: number) { return (j + 0.5) * this.cell - this.halfZ; }
  each(f: (x: number, z: number, i: number) => number) { const { n, h, rows } = this; for (let j = 0, i = 0; j < rows; j++) { const z = this.posZ(j); for (let k = 0; k < n; k++, i++) h[i] = f(this.pos(k), z, i); } return this; }
  /** Same land with twice the detail. */
  up(): Grid {
    const g = new Grid(this.n * 2, this.half), n = this.n, a = this.h, b = g.h;
    for (let j = 0; j < g.n; j++) { const j0 = j >> 1, j1 = clamp(j & 1 ? j0 + 1 : j0 - 1, 0, n - 1) * n, J = j0 * n; for (let i = 0; i < g.n; i++) { const i0 = i >> 1, i1 = clamp(i & 1 ? i0 + 1 : i0 - 1, 0, n - 1); b[j * g.n + i] = 0.5625 * a[J + i0] + 0.1875 * (a[J + i1] + a[j1 + i0]) + 0.0625 * a[j1 + i1]; } }
    return g;
  }
  /** The same, drawn a little out of true by up to `amp` metres: coves, points and crooked gullies where the raster left straight edges. */
  bent(amp: number): Grid {
    const g = new Grid(this.n * 2, this.half), n = this.n, a = this.h, q = amp / this.cell;
    return g.each((x, z) => {
      const u = clamp((x + this.half) / this.cell - 0.5 + q * (0.6 * vnoise(x / 170, z / 170, 401) + 0.4 * vnoise(x / 71, z / 71, 403)), 0, n - 1.001), v = clamp((z + this.half) / this.cell - 0.5 + q * (0.6 * vnoise(x / 170, z / 170, 405) + 0.4 * vnoise(x / 71, z / 71, 407)), 0, n - 1.001);
      const i = u | 0, k = (v | 0) * n + i, f = u - i, w = v - (v | 0); return (a[k] * (1 - f) + a[k + 1] * f) * (1 - w) + (a[k + n] * (1 - f) + a[k + n + 1] * f) * w;
    });
  }
  /** Smooth height and slope at a point; past its edge the land goes on as its own mirror image, so the horizon is never empty. The same sum is in land.ts. */
  at(x: number, z: number, out: Sample): Sample {
    const n = this.n, m = this.rows, h = this.h; let u = (x + this.half) / this.cell, v = (z + this.halfZ) / this.cell, su = 1, sv = 1;
    if (this.open) { u = clamp(u, 0, n); v = clamp(v, 0, m); }
    else if (u < 0 || u >= n) { u -= Math.floor(u / (2 * n)) * 2 * n; if (u >= n) { u = 2 * n - u; su = -1; } }
    if (v < 0 || v >= m) { v -= Math.floor(v / (2 * m)) * 2 * m; if (v >= m) { v = 2 * m - v; sv = -1; } }
    const i = Math.min(n - 1, Math.floor(u)), j = Math.min(m - 1, Math.floor(v)), f = u - i - 0.5, g = v - j - 0.5;
    const i0 = i > 0 ? i - 1 : 0, i2 = i < n - 1 ? i + 1 : i, J = j * n, J0 = j > 0 ? J - n : J, J2 = j < m - 1 ? J + n : J;
    const a0 = 0.5 * (0.5 - f) * (0.5 - f), a1 = 0.75 - f * f, a2 = 0.5 * (0.5 + f) * (0.5 + f), b0 = 0.5 * (0.5 - g) * (0.5 - g), b1 = 0.75 - g * g, b2 = 0.5 * (0.5 + g) * (0.5 + g);
    const r0 = h[J0 + i0] * a0 + h[J0 + i] * a1 + h[J0 + i2] * a2, r1 = h[J + i0] * a0 + h[J + i] * a1 + h[J + i2] * a2, r2 = h[J2 + i0] * a0 + h[J2 + i] * a1 + h[J2 + i2] * a2;
    const c0 = f - 0.5, c1 = -2 * f, c2 = f + 0.5;
    out.h = r0 * b0 + r1 * b1 + r2 * b2;
    out.gx = (su / this.cell) * ((h[J0 + i0] * c0 + h[J0 + i] * c1 + h[J0 + i2] * c2) * b0 + (h[J + i0] * c0 + h[J + i] * c1 + h[J + i2] * c2) * b1 + (h[J2 + i0] * c0 + h[J2 + i] * c1 + h[J2 + i2] * c2) * b2);
    out.gz = (sv / this.cell) * (r0 * (g - 0.5) - r1 * 2 * g + r2 * (g + 0.5));
    return out;
  }
}
export interface Sample { h: number; gx: number; gz: number }

/** Raise hollows until every drop of rain finds a way to the sea. */
export function drain(g: Grid) {
  const { n, h } = g, w = new Float32Array(n * n).fill(1e9), eps = 0.02;
  for (let i = 0; i < n * n; i++) { const x = i % n, y = (i / n) | 0; if (h[i] <= 0 || x === 0 || y === 0 || x === n - 1 || y === n - 1) w[i] = h[i]; }
  for (let pass = 0, moved = true; moved && pass < 16; pass++) {
    moved = false; const dx = pass & 1 ? -1 : 1, dy = pass & 2 ? -1 : 1;
    for (let y = dy > 0 ? 1 : n - 2; y > 0 && y < n - 1; y += dy) for (let x = dx > 0 ? 1 : n - 2; x > 0 && x < n - 1; x += dx) {
      const i = y * n + x, a = h[i]; if (w[i] <= a) continue;
      let m = w[i - 1], q = w[i + 1]; if (q < m) m = q; q = w[i - n]; if (q < m) m = q; q = w[i + n]; if (q < m) m = q; q = w[i - n - 1]; if (q < m) m = q; q = w[i - n + 1]; if (q < m) m = q; q = w[i + n - 1]; if (q < m) m = q; q = w[i + n + 1]; if (q < m) m = q;
      m += eps; if (m < a) m = a; if (m < w[i]) { w[i] = m; moved = true; }
    }
  }
  for (let i = 0; i < n * n; i++) if (w[i] < 1e8) h[i] = w[i];
}

const DICE = new Float32Array(4096 + 8); for (let i = 0; i < DICE.length; i++) DICE[i] = 0.8 + 0.4 * hash2(i, 3, 5);
/**
 * Rivers cut in proportion to slope and the root of what they drain, solved from the sea upwards
 * (Braun and Willett 2013). `steep` caps the slope: what is steeper falls down. `lift` pulls the ground
 * back towards the shape it had, so crests stay high while the valleys deepen.
 * Rivers keep their beds for `keep` steps, which is much cheaper than looking for new ones each time.
 */
export function erode(g: Grid, k: number, steps: number, keep: number, lift: number, steep: (i: number) => number) {
  const { n, h, cell } = g, N = n * n, rec = new Int32Array(N), diag = new Uint8Array(N), nd = new Int32Array(N + 1), order = new Int32Array(N), area = new Float32Array(N), cap = new Float32Array(N), was = h.slice();
  let L = 0; const land = new Int32Array(N); for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) { const i = y * n + x; if (h[i] > 0) { land[L++] = i; cap[i] = steep(i) * cell; } }
  const don = new Int32Array(L), put = new Int32Array(N), root = Math.sqrt(0.5), F = new Float32Array(N); let tail = 0;
  for (let s = 0; s < steps; s++) {
    if (s % keep === 0) {
      nd.fill(0); rec.fill(-1);
      for (let q = 0; q < L; q++) {
        // A little chance in the choice keeps streams from running in straight ranks.
        const i = land[q], v = h[i], c = (i * 7919) & 4095; let best = 0, r = -1, dg = 0;
        let d = (v - h[i - 1]) * DICE[c]; if (d > best) { best = d; r = i - 1; } d = (v - h[i + 1]) * DICE[c + 1]; if (d > best) { best = d; r = i + 1; } d = (v - h[i - n]) * DICE[c + 2]; if (d > best) { best = d; r = i - n; } d = (v - h[i + n]) * DICE[c + 3]; if (d > best) { best = d; r = i + n; }
        best *= Math.SQRT2; d = (v - h[i - n - 1]) * DICE[c + 4]; if (d > best) { best = d; r = i - n - 1; dg = 1; } d = (v - h[i - n + 1]) * DICE[c + 5]; if (d > best) { best = d; r = i - n + 1; dg = 1; } d = (v - h[i + n - 1]) * DICE[c + 6]; if (d > best) { best = d; r = i + n - 1; dg = 1; } d = (v - h[i + n + 1]) * DICE[c + 7]; if (d > best) { best = d; r = i + n + 1; dg = 1; }
        rec[i] = r; diag[i] = dg; if (r >= 0) nd[r]++;
      }
      // Everyone after whatever lies downstream of them.
      let a = 0; for (let i = 0; i < N; i++) { const c = nd[i]; nd[i] = put[i] = a; a += c; } nd[N] = a;
      for (let q = 0; q < L; q++) { const i = land[q], r = rec[i]; if (r >= 0) don[put[r]++] = i; }
      tail = 0; for (let i = 0; i < N; i++) if (rec[i] < 0 && nd[i + 1] > nd[i]) order[tail++] = i;
      for (let head = 0; head < tail; head++) { const i = order[head]; for (let q = nd[i]; q < nd[i + 1]; q++) order[tail++] = don[q]; }
      area.fill(cell * cell); for (let q = tail - 1; q >= 0; q--) { const i = order[q], r = rec[i]; if (r >= 0) area[r] += area[i]; F[i] = (k * Math.sqrt(area[i]) * (diag[i] ? root : 1)) / cell; }
    }
    for (let q = 0; q < tail; q++) { const i = order[q], r = rec[i]; if (r < 0) continue; const b = h[r] > 0 ? h[r] : 0, f = F[i], v = (h[i] + lift * (was[i] - h[i]) + f * b) / (1 + f), top = b + cap[i] * (diag[i] ? 1.4142 : 1); h[i] = v < top ? v : top; }
  }
  // Hollows had no way out and kept their height while all around them sank.
  for (let q = 0; q < L; q++) { const i = land[q]; if (rec[i] < 0) h[i] = 0.25 * (h[i - 1] + h[i + 1] + h[i - n] + h[i + n]); }
  for (let i = 0; i < N; i++) area[i] = h[i] > 0 ? Math.sqrt(area[i]) : 0; g.flow = area;
}

/** Signed distance to the shoreline h = 0, metres, positive inland. */
export function shoreDistance(g: Pick<Grid, 'n' | 'h' | 'cell'>): Float32Array {
  const { n, h, cell } = g, d = new Float32Array(n * n).fill(1e9);
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) { const i = y * n + x; for (const r of [i + 1, i + n]) if (h[i] > 0 !== h[r] > 0) { const t = h[i] / (h[i] - h[r]); d[i] = Math.min(d[i], t * cell); d[r] = Math.min(d[r], (1 - t) * cell); } }
  const a = cell * 0.96, b = cell * 1.36;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x; let v = d[i]; if (x) v = Math.min(v, d[i - 1] + a); if (y) { v = Math.min(v, d[i - n] + a); if (x) v = Math.min(v, d[i - n - 1] + b); if (x < n - 1) v = Math.min(v, d[i - n + 1] + b); } d[i] = v; }
  for (let y = n - 1; y >= 0; y--) for (let x = n - 1; x >= 0; x--) { const i = y * n + x; let v = d[i]; if (x < n - 1) v = Math.min(v, d[i + 1] + a); if (y < n - 1) { v = Math.min(v, d[i + n] + a); if (x) v = Math.min(v, d[i + n - 1] + b); if (x < n - 1) v = Math.min(v, d[i + n + 1] + b); } d[i] = v; }
  for (let i = 0; i < n * n; i++) if (h[i] <= 0) d[i] = -d[i];
  return d;
}

/** Points of a line as [x, z, half width, value]. */
export type Line = [x: number, z: number, w: number, v?: number][];
/** Distance to a line less its half width (negative inside), and its value there. */
export function toLine(l: Line, x: number, z: number, out: { d: number; v: number }) {
  out.d = 1e9; out.v = 0;
  for (let i = 1; i < l.length; i++) {
    const a = l[i - 1], b = l[i], ex = b[0] - a[0], ez = b[1] - a[1], t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez), 0, 1), px = x - a[0] - ex * t, pz = z - a[1] - ez * t, w = a[2] + (b[2] - a[2]) * t;
    const d = Math.sqrt(px * px + pz * pz) - w; if (d < out.d) { out.d = d; out.v = (a[3] ?? 0) + ((b[3] ?? 0) - (a[3] ?? 0)) * t; }
  }
  return out;
}
export const fbm = (x: number, z: number, size: number, seed: number, oct = 3) => { let v = 0, a = 0.57, s = size; for (let i = 0; i < oct; i++, a *= 0.5, s *= 0.47) v += a * vnoise(x / s, z / s, seed + i); return v; };
/** Sharp crests, 0..1. */
export const ridged = (x: number, z: number, size: number, seed: number, oct = 3) => { let v = 0, a = 0.57, s = size; for (let i = 0; i < oct; i++, a *= 0.5, s *= 0.47) v += a * (1 - Math.abs(vnoise(x / s, z / s, seed + i))); return v; };

/** Room for a quay: deep water off it, a level apron behind it. `x, z` is the shore, `dir` points out to sea. */
export interface Quay { x: number; z: number; ux: number; uz: number }
export function digHarbour(g: Grid, q: Quay, depth: number, reach: number) {
  const R = Math.max(420, reach + 130), { n, cell, half, h } = g, i0 = Math.max(0, Math.floor((q.x - R + half) / cell)), i1 = Math.min(n - 1, Math.ceil((q.x + R + half) / cell)), j0 = Math.max(0, Math.floor((q.z - R + half) / cell)), j1 = Math.min(n - 1, Math.ceil((q.z + R + half) / cell));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const dx = g.pos(i) - q.x, dz = g.pos(j) - q.z, out = dx * q.ux + dz * q.uz, side = Math.abs(dx * q.uz - dz * q.ux), k = j * n + i;
    if (out > -30 && out < reach + 120) { const lane = smooth(130, 55, side) * smooth(reach + 120, reach, out); if (lane > 0) { const want = lerp(0.6, -depth, smooth(-14, 62, out)); if (h[k] > want) h[k] = lerp(h[k], want, lane); } }
    if (out < 12 && out > -300) { const pad = smooth(210, 90, side) * smooth(-300, -120, out); if (pad > 0) { const want = clamp(-out * 0.035 + 0.25, -1, 9); h[k] = lerp(h[k], want, pad); } }
  }
}
export { clamp, lerp, smooth };
