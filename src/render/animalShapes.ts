import * as THREE from 'three';
import { clamp } from '../sim/math.ts';

/** A cross-section of a body: centre in the plane of symmetry, half height, half width. Listed from tail to head. */
export type Node = [x: number, y: number, rh: number, rw: number];
export type RGB = [number, number, number];
export type Pin = [number, number, number, number];
export const hex = (c: number): RGB => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
export const blend = (a: RGB, b: RGB, k: number): RGB => { k = clamp(k, 0, 1); return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; };

/** Smooth interpolation through rows whose first column ascends; never overshoots, so bodies stay free of bulges. */
export function spline(rows: number[][]): (x: number) => number[] {
  const n = rows.length, w = rows[0].length, m = rows.map(() => new Array<number>(w).fill(0));
  for (let c = 1; c < w; c++) for (let i = 1; i < n - 1; i++) {
    const h0 = rows[i][0] - rows[i - 1][0], h1 = rows[i + 1][0] - rows[i][0], a = (rows[i][c] - rows[i - 1][c]) / h0, b = (rows[i + 1][c] - rows[i][c]) / h1;
    m[i][c] = a * b <= 0 ? 0 : (3 * (h0 + h1)) / ((2 * h1 + h0) / a + (h1 + 2 * h0) / b);
  }
  if (n > 1) for (let c = 1; c < w; c++) for (const [i, j] of [[0, 1], [n - 1, n - 2]]) { const s = (rows[j][c] - rows[i][c]) / (rows[j][0] - rows[i][0]); m[i][c] = 1.5 * s - 0.5 * m[j][c]; if (m[i][c] * s < 0) m[i][c] = 0; }
  return (x) => {
    let i = 0; while (i < n - 2 && x > rows[i + 1][0]) i++;
    const p = rows[i], q = rows[i + 1], h = q[0] - p[0], t = clamp((x - p[0]) / h, 0, 1), t2 = t * t, t3 = t2 * t;
    return p.map((v, c) => c ? v * (2 * t3 - 3 * t2 + 1) + m[i][c] * h * (t3 - 2 * t2 + t) + q[c] * (3 * t2 - 2 * t3) + m[i + 1][c] * h * (t3 - t2) : x);
  };
}

/** Collects lofted bodies and thin fins, feathers and wings into one geometry. x forward, y up, z to starboard. */
export class Shape {
  private readonly P: number[] = []; private readonly C: number[] = []; private readonly U: number[] = []; private readonly W: number[] = []; private readonly I: number[] = [];
  private readonly k = new THREE.Color();
  private vert(x: number, y: number, z: number, c: RGB, u: number, v: number, w: Pin) { this.P.push(x, y, z); this.k.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace); this.C.push(this.k.r, this.k.g, this.k.b); this.U.push(u, v); this.W.push(...w); return this.P.length / 3 - 1; }
  /** Faces must look outwards; parts are mirrored freely, so settle it by the sign of the volume. */
  private close(from: number, idx: number[]) {
    const P = this.P, o = from * 3; let v = 0;
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3], ax = P[a] - P[o], ay = P[a + 1] - P[o + 1], az = P[a + 2] - P[o + 2], bx = P[b] - P[o], by = P[b + 1] - P[o + 1], bz = P[b + 2] - P[o + 2], cx = P[c] - P[o], cy = P[c + 1] - P[o + 1], cz = P[c + 2] - P[o + 2];
      v += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    }
    if (v < 0) for (let i = 0; i < idx.length; i += 3) this.I.push(idx[i], idx[i + 2], idx[i + 1]); else for (const i of idx) this.I.push(i);
  }
  /** Tube along the nodes. `paint` gets the way along (0 tail .. 1 head), up-ness (1 back .. -1 belly) and the point; uv runs along and from back to belly. */
  loft(nodes: Node[], rings: number, seg: number, paint: (s: number, c: number, x: number, y: number) => RGB, o: { z?: number[]; pin?: (s: number, x: number, y: number) => Pin; box?: (s: number) => number } = {}) {
    const d: number[] = [0]; for (let i = 1; i < nodes.length; i++) d.push(d[i - 1] + Math.max(1e-5, Math.hypot(nodes[i][0] - nodes[i - 1][0], nodes[i][1] - nodes[i - 1][1])));
    const f = spline(nodes.map((n, i) => [d[i], ...n, o.z?.[i] ?? 0])), N = nodes.length - 1, base = this.P.length / 3, idx: number[] = [], zero: Pin = [0, 0, 0, 0];
    for (let i = 0; i <= rings; i++) {
      const s = i / rings, q = s * N, j = Math.min(N - 1, Math.floor(q)), l = d[j] + (d[j + 1] - d[j]) * (q - j), e = d[N] * 0.004, a0 = f(Math.max(0, l - e)), a1 = f(Math.min(d[N], l + e)), [, x, y, rh, rw, z] = f(l), tx = a1[1] - a0[1], ty = a1[2] - a0[2], tl = Math.hypot(tx, ty) || 1, nx = -ty / tl, ny = tx / tl, pw = o.box?.(s) ?? 1;
      for (let k = 0; k < seg; k++) {
        const a = (k / seg) * Math.PI * 2, c0 = Math.cos(a), s0 = Math.sin(a), c = Math.sign(c0) * Math.abs(c0) ** pw, sn = Math.sign(s0) * Math.abs(s0) ** pw, px = x + nx * rh * c, py = y + ny * rh * c;
        this.vert(px, py, z + rw * sn, paint(s, c0, px, py), l / d[N], 1 - Math.acos(clamp(c0, -1, 1)) / Math.PI, o.pin ? o.pin(s, px, py) : zero);
      }
    }
    for (let i = 0; i < rings; i++) for (let k = 0; k < seg; k++) { const a = base + i * seg + k, b = base + i * seg + ((k + 1) % seg), c = a + seg, e = b + seg; idx.push(a, b, c, b, e, c); }
    for (const e of [0, 1]) { const j = e ? N : 0, n = nodes[j], r = base + e * rings * seg, p = this.vert(n[0], n[1], o.z?.[j] ?? 0, paint(e, 0, n[0], n[1]), e, 0.5, o.pin ? o.pin(e, n[0], n[1]) : zero); for (let k = 0; k < seg; k++) { const a = r + k, b = r + ((k + 1) % seg); if (e) idx.push(p, a, b); else idx.push(p, b, a); } }
    this.close(base, idx); return this;
  }
  /** Thin wing-like part. Rows: t, leading edge xyz, trailing edge xyz, thickness, camber. `paint` gets t, chord fraction and whether it is the upper side. */
  sheet(rows: number[][], n: number, m: number, up: [number, number, number], paint: (t: number, c: number, top: boolean) => RGB, pin: Pin = [0, 0, 0, 0], mirror = false) {
    const f = spline(rows), base = this.P.length / 3, row = m * 2 + 1, idx: number[] = [], t0 = rows[0][0], t1 = rows[rows.length - 1][0], q = mirror ? -1 : 1;
    for (let i = 0; i <= n; i++) {
      const t = t0 + (t1 - t0) * (i / n), [, ax, ay, az, bx, by, bz, th, cam = 0] = f(t);
      for (let j = -m; j <= m; j++) {
        const c = (Math.abs(j) / m) ** 1.4, y = Math.sign(j) * th * 2.6 * (Math.sqrt(c) - c) * (1 - 0.35 * c) + cam * 4 * c * (1 - c);
        this.vert(ax + (bx - ax) * c + up[0] * y, ay + (by - ay) * c + up[1] * y, q * (az + (bz - az) * c + up[2] * y), paint(t, c, j > 0), t + 2, c, pin);
      }
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < row - 1; j++) { const a = base + i * row + j, b = a + row; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    this.close(base, idx); return this;
  }
  /** Both sides of the same part. */
  pair(rows: number[][], n: number, m: number, up: [number, number, number], paint: (t: number, c: number, top: boolean) => RGB, pin: Pin = [0, 0, 0, 0]) {
    this.sheet(rows, n, m, up, paint, pin); return this.sheet(rows, n, m, up, paint, [pin[0] === 0 ? 0 : -pin[0], pin[1], pin[2], pin[3]], true);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2)); g.setAttribute('aW', new THREE.Float32BufferAttribute(this.W, 4));
    g.setIndex(this.I); g.computeVertexNormals(); return g;
  }
}

/** Writes a pose into an instance matrix array: heading as on the compass, nose up and right wing down positive. */
export function pose(a: Float32Array, i: number, x: number, y: number, z: number, h: number, pitch: number, roll: number, s: number) {
  const sh = Math.sin(h), ch = Math.cos(h), sp = Math.sin(pitch), cp = Math.cos(pitch), sr = Math.sin(roll), cr = Math.cos(roll), o = i * 16;
  // Forward, level right, and the up that goes with them.
  const fx = cp * sh, fy = sp, fz = -cp * ch, ux = -sp * sh, uy = cp, uz = sp * ch;
  a[o] = fx * s; a[o + 1] = fy * s; a[o + 2] = fz * s; a[o + 3] = 0;
  a[o + 4] = (ux * cr + ch * sr) * s; a[o + 5] = uy * cr * s; a[o + 6] = (uz * cr + sh * sr) * s; a[o + 7] = 0;
  a[o + 8] = (ch * cr - ux * sr) * s; a[o + 9] = -uy * sr * s; a[o + 10] = (sh * cr - uz * sr) * s; a[o + 11] = 0;
  a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
}
