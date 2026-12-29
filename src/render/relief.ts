import type { Steps } from './steps.ts';
import { HALF_X, HALF_Z, LAND, WORLD_HALF, terrainHeight } from '../sim/world.ts';

const T = 40, DIRS = Array.from({ length: 16 }, (_, a) => [Math.cos((a * Math.PI) / 8), Math.sin((a * Math.PI) / 8)]);
export interface Coast { x: number; z: number; /** Unit vector out to sea. */ ux: number; uz: number; /** Height 30 m inland. */ back: number }

/** Coarse picture of the land for deciding what grows and stands where: height, distance to the water, and what a sailor can see. */
export class Relief {
  private readonly nx = Math.round((HALF_X * 2) / T); private readonly nz = Math.round((HALF_Z * 2) / T);
  private readonly h = new Float32Array(this.nx * this.nz); private readonly d = new Float32Array(this.nx * this.nz).fill(1e6); private readonly seen = new Uint8Array(this.nx * this.nz); readonly coast: Coast[] = [];
  private readonly taken = new Map<number, number[]>();
  *raise(): Steps {
    const { h, d, nx: N, nz: M } = this, at = { h: 0, gx: 0, gz: 0 }, wide = HALF_X > WORLD_HALF;
    for (let j = 0, k = 0; j < M; j++) { yield; for (let i = 0; i < N; i++, k++) { const x = (i + 0.5) * T - HALF_X, z = (j + 0.5) * T - HALF_Z; h[k] = wide ? LAND!.at(x, z, at).h : terrainHeight(x, z); if (h[k] < 0.2) d[k] = 0; } }
    yield; // Distance to the water in two sweeps.
    const pull = (k: number, o: number, w: number) => { if (d[o] + w < d[k]) d[k] = d[o] + w; }, D = T * Math.SQRT2;
    for (let j = 1; j < M; j++) for (let i = 1; i < N - 1; i++) { const k = j * N + i; pull(k, k - 1, T); pull(k, k - N, T); pull(k, k - N - 1, D); pull(k, k - N + 1, D); }
    for (let j = M - 2; j >= 0; j--) for (let i = N - 2; i > 0; i--) { const k = j * N + i; pull(k, k + 1, T); pull(k, k + N, T); pull(k, k + N + 1, D); pull(k, k + N - 1, D); }
    // Points along the waterline, one per coastal cell.
    for (let j = 2; j < M - 2; j++, yield) for (let i = 2; i < N - 2; i++) {
      const k = j * N + i; if (d[k] !== T) continue; let gx = h[k - 1] - h[k + 1], gz = h[k - N] - h[k + N]; const l = Math.hypot(gx, gz); if (l < 1e-3) continue; gx /= l; gz /= l;
      let x = (i + 0.5) * T - HALF_X, z = (j + 0.5) * T - HALF_Z, n = 0; for (; n < 18 && terrainHeight(x, z) > 0.3; n++) { x += gx * 5; z += gz * 5; } if (n < 18) this.coast.push({ x, z, ux: gx, uz: gz, back: terrainHeight(x - gx * 30, z - gz * 30) });
    }
  }
  private bi(a: Float32Array, x: number, z: number) { const N = this.nx, u = Math.min(N - 1.001, Math.max(0, (x + HALF_X) / T - 0.5)), v = Math.min(this.nz - 1.001, Math.max(0, (z + HALF_Z) / T - 0.5)), i = u | 0, j = v | 0, f = u - i, g = v - j, k = j * N + i; return (a[k] * (1 - f) + a[k + 1] * f) * (1 - g) + (a[k + N] * (1 - f) + a[k + N + 1] * f) * g; }
  height(x: number, z: number) { return this.bi(this.h, x, z); }
  /** Rough distance to the water, metres. */
  inland(x: number, z: number) { return this.bi(this.d, x, z); }
  /** Uphill direction times steepness. */
  grad(x: number, z: number): [number, number] { return [(this.height(x + 20, z) - this.height(x - 20, z)) / 40, (this.height(x, z + 20) - this.height(x, z - 20)) / 40]; }
/** A cell is worth furnishing if a treetop on it shows above the land in front, from some water within 3 km. Worked out for those that are asked for. */
  visible(x: number, z: number): boolean {
    const { h, d, seen, nx: N, nz: M } = this, i = Math.floor((x + HALF_X) / T), j = Math.floor((z + HALF_Z) / T); if (i < 0 || j < 0 || i >= N || j >= M) return false; const k = j * N + i; if (seen[k]) return seen[k] === 1; seen[k] = 2;
    if (h[k] < 0.2 || (HALF_X > WORLD_HALF && d[k] > 1500)) return false; if (d[k] < T * 3.5) { seen[k] = 1; return true; } const top = h[k] + 12;
    for (const [u, v] of DIRS) { let up = -1e9; for (let s = 1; s < 76; s += s < 12 ? 1 : 3) { const x = Math.round(i + u * s), z = Math.round(j + v * s); if (x < 0 || z < 0 || x >= N || z >= M) break; const o = h[z * N + x]; if (o < -1) { if (up <= (2 - top) / s) { seen[k] = 1; return true; } } else up = Math.max(up, (o - top) / s); } }
    return false;
  }
  // Ground already built on: circles in 32 m squares.
  private key(x: number, z: number) { return Math.floor(x / 32) * 4096 + Math.floor(z / 32); }
  take(x: number, z: number, r: number) { const k = this.key(x, z), t = this.taken.get(k); if (t) t.push(x, z, r); else this.taken.set(k, [x, z, r]); }
  free(x: number, z: number, r: number) { if (!this.taken.size) return true; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const t = this.taken.get(this.key(x + i * 32, z + j * 32)); if (t) for (let q = 0; q < t.length; q += 3) if (Math.hypot(t[q] - x, t[q + 1] - z) < t[q + 2] + r) return false; } return true; }
}
