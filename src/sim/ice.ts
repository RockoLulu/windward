import type { BoatSim } from './boat.ts';
import { brink, edge, local, type Front } from './glacier.ts';
import { toLine, vnoise } from './landform.ts';
import { DEG, TAU, bearingVec, clamp, hash2, smooth } from './math.ts';
import { outline } from './mooring.ts';
import { REALMS, type RealmId } from './realms.ts';
import { TRAFFIC } from './ships.ts';
import { STRIPS } from './trial.ts';
import { HARBOURS, LAND, LIGHTHOUSES, REGION, ROUTES, TREASURES, sea, terrainHeight, type RegionId } from './world.ts';

/** What floats in a region, 0 to 1 by place; the ways of ships, harbours and races are kept open on top of that. */
export interface Drift {
  fronts: Front[]; /** Flat pieces of last winter's sea ice. */ floes: (x: number, z: number) => number; /** Lumps broken off bergs, awash. */ growlers: (x: number, z: number) => number; bergs: (x: number, z: number) => number;
  /** Bergs that sit on the bottom and stay: place, half length, height, half width, bearing in degrees, 1 for a table. */ aground: [x: number, z: number, r: number, h: number, w: number, deg: number, table: 0 | 1][];
}
/** A piece of ice as it lies now. Its outline is one of SHAPES, stretched by `a` along and `b` across; `c, s` is its turn. */
export interface Floe { key: number; kind: 0 | 1 | 2 | 3; /** Outline and model. */ form: number; x: number; z: number; c: number; s: number; a: number; b: number; /** Radius round all of it. */ r: number; /** Height above and depth below the water, metres. */ top: number; keel: number; mass: number }
export const FLOE = 0, GROWLER = 1, BERG = 2, TABLE = 3;
/** Convex outlines, counted round clockwise, no point further out than 1. */
export const SHAPES: [number, number][][] = Array.from({ length: 10 }, (_, k) => { const n = 7 + (k % 4), l: [number, number][] = []; for (let i = 0; i < n; i++) { const a = ((i + 0.62 * hash2(i, k, 901)) / n) * TAU, r = 0.8 + 0.2 * hash2(i, k, 903); l.push([Math.cos(a) * r, Math.sin(a) * r]); } return l.filter((p, i) => { const a = l[(i + n - 1) % n], b = l[(i + 1) % n]; return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) < 0; }); });

/** Everything in a layer lies on a net that drifts as a whole and closes on itself after so many metres, so pieces never run into each other. */
const PERIOD = 12288, HALF = PERIOD / 2, LAYERS = [{ kind: FLOE, cell: 96, lo: 11, hi: 41, bias: 1.4 }, { kind: GROWLER, cell: 48, lo: 0.9, hi: 3.2, bias: 2.2 }, { kind: BERG, cell: 384, lo: 13, hi: 46, bias: 2 }, { kind: FLOE, cell: 32, lo: 2.4, hi: 12.5, bias: 1.8 }] as const;
/** Large floes, growlers, bergs, small floes. */
export type Layer = 0 | 1 | 2 | 3; const ALL: readonly Layer[] = [0, 1, 2, 3], /** What a piece makes way for. */ OVER: readonly (readonly Layer[])[] = [[2], [2, 0, 3], [], [2, 0]];
const CELL = 80, W = 160, EDGE = (W * CELL) / 2;
export interface Zones { floes: Float32Array; growlers: Float32Array; bergs: Float32Array }
const maps = new Map<RegionId, Zones>();
export const driftOf = (id: RegionId): Drift | null => REALMS[id as RealmId]?.ice ?? null;

/** Metres from a point to the nearest water that is kept open, 0 inside it. */
function keptOpen(): (x: number, z: number) => number {
  const o = { d: 0, v: 0 }, s = STRIPS[REGION.id], lanes = Object.values(TRAFFIC[REGION.id]?.lanes ?? {}).map((l) => l.map(([a, b]) => [a, b, 90] as [number, number, number])), ends = [-1, 1].map((k) => [s.x + Math.sin(s.h) * 2700 * k, s.z - Math.cos(s.h) * 2700 * k, 170] as [number, number, number]);
  return (x, z) => {
    let d = Math.sqrt(x * x + z * z) - 1730; for (const l of ROUTES) d = Math.min(d, toLine(l, x, z, o).d - 25); d = Math.min(d, toLine(ends, x, z, o).d); for (const h of HARBOURS) d = Math.min(d, Math.hypot(x - h.x, z - h.z) - 380); for (const l of lanes) d = Math.min(d, toLine(l, x, z, o).d);
    for (const q of LIGHTHOUSES) d = Math.min(d, Math.hypot(x - q.x, z - q.z) - 280); for (const t of TREASURES) d = Math.min(d, Math.hypot(x - t.x, z - t.z) - 10); return Math.max(0, d);
  };
}
let seen: RegionId | '' = '', now: Zones | null = null;
function zones(): Zones | null {
  if (REGION.id === seen) return now; const D = driftOf(REGION.id); if (!D) { seen = REGION.id; return now = null; } const old = maps.get(REGION.id); if (old) { seen = REGION.id; return now = old; }
  const z: Zones = { floes: new Float32Array(W * W), growlers: new Float32Array(W * W), bergs: new Float32Array(W * W) }, gap = keptOpen();
  // Leads: the wind opens the ice along long crooked lines. Soft edges, or pieces that drift across them would shrink as one looks.
  const soft = (f: (x: number, z: number) => number) => { let a = new Float32Array(W * W); for (let k = 0; k < W * W; k++) a[k] = clamp(f(((k % W) + 0.5) * CELL - EDGE, (((k / W) | 0) + 0.5) * CELL - EDGE), 0, 1); for (let n = 0; n < 2; n++) for (const o of [1, W]) { const b = a.slice(); for (let k = o; k < W * W - o; k++) b[k] = a[k] * 0.5 + 0.25 * (a[k - o] + a[k + o]); a = b; } return a; };
  const floes = soft((x, y) => { const q = D.floes(x, y); return q <= 0 ? 0 : q * smooth(0.05, 0.16, Math.abs(vnoise(x / 900 + 0.25 * vnoise(x / 260, y / 260, 909), y / 620, 907))); }), growlers = soft(D.growlers), bergs = soft(D.bergs);
  for (let j = 0, k = 0; j < W; j++) for (let i = 0; i < W; i++, k++) {
    if (floes[k] + growlers[k] + bergs[k] <= 0) continue; const x = (i + 0.5) * CELL - EDGE, y = (j + 0.5) * CELL - EDGE; if (terrainHeight(x, y) > -2) continue; const g = gap(x, y) - 114; if (g <= 0) continue; const e = 60, deep = -Math.max(terrainHeight(x, y), terrainHeight(x + e, y), terrainHeight(x - e, y), terrainHeight(x, y + e), terrainHeight(x, y - e)); if (deep < 2) continue; let wall = 1e9; for (const f of D.fronts) { const [a, q] = local(f, x, y); if (Math.abs(q) < f.half) wall = Math.min(wall, a); }
    /* Past the edge of the region it thins out towards the open sea. */ const thin = smooth(EDGE - 40, 5400, Math.max(Math.abs(x), Math.abs(y))), near = smooth(0, 260, g) * thin; z.floes[k] = floes[k] * near * smooth(2, 9, deep) * smooth(40, 200, wall); z.growlers[k] = growlers[k] * near * smooth(2, 6, deep) * smooth(10, 60, wall); z.bergs[k] = bergs[k] * thin * smooth(40, 330, g) * smooth(24, 45, deep) * smooth(140, 320, wall);
  }
  maps.set(REGION.id, z); return z;
}
/** Where the ice of a region lies, worked out elsewhere. */
export const layIce = (id: RegionId, z: Zones) => { maps.set(id, z); seen = ''; };
export const iceHere = () => zones();
function read(a: Float32Array, x: number, z: number) { const u = (x + EDGE) / CELL - 0.5, v = (z + EDGE) / CELL - 0.5; if (u < 0 || v < 0 || u >= W - 1 || v >= W - 1) return 0; const i = u | 0, j = v | 0, f = u - i, g = v - j, k = j * W + i; return (a[k] * (1 - f) + a[k + 1] * f) * (1 - g) + (a[k + W] * (1 - f) + a[k + W + 1] * f) * g; }
/** How much ice there may be about a place in the region being sailed: 0 where it is always open water. The same whatever the wind and the hour. */
export function iceAt(x: number, z: number): number { const m = zones(); if (!m) return 0; for (const [a, b, r] of driftOf(REGION.id)!.aground) if ((x - a) ** 2 + (z - b) ** 2 < (r + 60) ** 2) return 1; return Math.max(read(m.floes, x, z), read(m.growlers, x, z), read(m.bergs, x, z)); }
/** Only the flat ice, which lies on the waves like a lid. */
export const lidAt = (x: number, z: number): number => { const m = zones(); return m ? read(m.floes, x, z) : 0; };

/** How far the face of the ice stands out from the step in the land grid, whose slope it hides. */
export const FACE = 14;
/** Speed of a blow, m/s, into the ice; what was hit. */
export interface Knock { v: number; kind: Floe['kind'] | 4 }

/** All the ice of a session: a pure function of seed, wind of the session and clock, so that everybody in a room has the same. Only what a boat has pushed aside is known to her own device, and it drifts back. */
export class Ice {
  readonly drift: Drift; /** Metres the nets have come since the beginning. */ dx = 0; dz = 0; t = 0; private readonly seed: number; private readonly way: [number, number]; private readonly tide: [number, number]; private readonly map: Zones; private readonly shoved = new Map<number, { x: number; z: number; vx: number; vz: number }>(); private readonly hits: Floe[] = []; readonly fixed: Floe[];
  constructor(seed: number, windFrom: number) {
    this.drift = driftOf(REGION.id)!; this.map = zones()!; this.seed = seed & 0xffff; const [x, z] = bearingVec(windFrom); this.way = [-x * 0.13, -z * 0.13]; const a = hash2(this.seed, 1, 921) * TAU; this.tide = [Math.cos(a) * 70, Math.sin(a) * 70];
    this.fixed = this.drift.aground.map(([x0, z0, r, h, w, deg, table], i) => ({ key: -1 - i, kind: table ? TABLE : BERG, form: Math.floor(hash2(i, 5, 923) * 10), x: x0, z: z0, c: Math.cos(deg * DEG), s: Math.sin(deg * DEG), a: r, b: w, r: Math.max(r, w), top: h, keel: h * 4, mass: 1e9 })); this.setTime(0);
  }
  setTime(t: number) { this.t = t; const q = t / 1100; this.dx = this.way[0] * t + this.tide[0] * Math.sin(q); this.dz = this.way[1] * t + this.tide[1] * Math.sin(q * 0.83); }
  /** Where a piece belongs on its net, and its largest radius; whether a larger one may lie there, which settles it for good. */
  private readonly free = LAYERS.map((L) => new Int8Array((PERIOD / L.cell) ** 2));
  private part(l: Layer) { return l === 1 ? this.map.growlers : l === 2 ? this.map.bergs : this.map.floes; }
  private home(l: Layer, a: number, b: number): [number, number, number] { const L = LAYERS[l], s = this.seed + l * 131, wide = L.lo + (L.hi - L.lo) * hash2(a, b, s + 2) ** L.bias, room = L.cell / 2 - wide; return [(a + 0.5 + (b & 1) * 0.5) * L.cell + (hash2(a, b, s + 3) * 2 - 1) * room, (b + 0.5) * L.cell + (hash2(a, b, s + 4) * 2 - 1) * room, wide]; }
  private clear(l: Layer, a: number, b: number, h: [number, number, number]): boolean {
    if (l === 2) return true; const F = this.free[l], k = b * (PERIOD / LAYERS[l].cell) + a; if (F[k]) return F[k] > 0; let ok = true;
    for (const o of OVER[l]) { const c = LAYERS[o].cell, n = PERIOD / c, i = Math.floor(h[0] / c), j = Math.floor(h[1] / c); for (let y = -1; y <= 1; y++) for (let w = -1; w <= 1; w++) { const q = this.home(o, (i + w + n) % n, (j + y + n) % n); if ((q[0] - h[0]) ** 2 + (q[1] - h[1]) ** 2 < (q[2] + h[2] + 2) ** 2) ok = false; } }
    F[k] = ok ? 1 : -1; return ok;
  }
  /** Piece of a layer that belongs to cell (i, j) of the net, or null where there is none just now. */
  piece(l: Layer, i: number, j: number): Floe | null {
    const L = LAYERS[l], n = PERIOD / L.cell, a = ((i % n) + n) % n, b = ((j % n) + n) % n, s = this.seed + l * 131, u = hash2(a, b, s + 1), H = this.home(l, a, b), wide = H[2];
    const px = H[0] + this.dx, pz = H[1] + this.dz, x = px - HALF - Math.floor(px / PERIOD) * PERIOD, z = pz - HALF - Math.floor(pz / PERIOD) * PERIOD;
    // Where the ice thins out pieces are smaller and fewer; one that drifts there melts away unseen.
    const m = read(this.part(l), x, z), k = smooth(0, 0.3, m - u * 0.88); if (k < 0.3 || !this.clear(l, a, b, H)) return null;
    for (const f of this.fixed) if ((f.x - x) ** 2 + (f.z - z) ** 2 < (f.r * 1.04 + wide + 4) ** 2) return null;
    const r = wide * k, asp = 0.66 + 0.34 * hash2(a, b, s + 5), turn = hash2(a, b, s + 6) * TAU + (hash2(a, b, s + 7) - 0.5) * 0.0024 * this.t, flat = L.kind === FLOE, key = (b * n + a) * 4 + l, o = this.shoved.get(key), h = hash2(a, b, s + 8);
    const top = flat ? 0.24 + 0.2 * h + 0.005 * r : l === 1 ? (0.35 + 0.3 * h) * r * 0.8 : (0.34 + 0.4 * h) * r, keel = flat ? top * 4 : top * 3.5;
    return { key, kind: L.kind, form: Math.floor(hash2(a, b, s + 9) * 10), x: x + (o?.x ?? 0), z: z + (o?.z ?? 0), c: Math.cos(turn), s: Math.sin(turn), a: r, b: r * asp, r, top, keel, mass: r * r * asp * 2.6 * (flat ? top * 5 : top * 2.4) * 900 };
  }
  /** Pieces that reach into the circle round a place. The array is used again by the next call. */
  near(x: number, z: number, R: number, out = this.hits): Floe[] {
    out.length = 0; for (const f of this.fixed) if ((f.x - x) ** 2 + (f.z - z) ** 2 < (f.r + R) ** 2) out.push(f); if (Math.abs(x) > HALF - 200 || Math.abs(z) > HALF - 200) return out;
    for (const l of ALL) { const c = LAYERS[l].cell, u = x + HALF - this.dx, v = z + HALF - this.dz, j1 = Math.floor((v + R) / c + 0.02); for (let j = Math.floor((v - R) / c - 0.02); j <= j1; j++) for (let o = (j & 1) * 0.5, i1 = Math.floor((u + R) / c - o + 0.02), i = Math.floor((u - R) / c - o - 0.02); i <= i1; i++) { const f = this.piece(l, i, j); if (f && (f.x - x) ** 2 + (f.z - z) ** 2 < (f.r + R) ** 2) out.push(f); } }
    return out;
  }
  /** How thick small ice lies, 0..1. */
  thick(x: number, z: number) { return Math.max(read(this.map.floes, x, z), read(this.map.growlers, x, z)); }
  /** The last piece to break off a wall: which wall, how far along, seconds ago, how large 0..1. The same for everybody, like all of it. */
  calved(i: number): { q: number; age: number; size: number } { const n = 190 + 47 * i, o = this.t + 1000 + n * hash2(this.seed, i, 931), k = Math.floor(o / n), f = this.drift.fronts[i]; return { q: (hash2(k, i, 933) * 1.5 - 0.75) * f.half, age: o - k * n, size: hash2(k, i, 935) }; }
  /** Every piece of a layer that is about, for the picture. */
  all(l: Layer, x: number, z: number, R: number, out: Floe[]): Floe[] { out.length = 0; const c = LAYERS[l].cell, u = x + HALF - this.dx, v = z + HALF - this.dz, m = this.part(l); for (let j = Math.floor((v - R) / c); j <= (v + R) / c; j++) for (let i = Math.floor((u - R) / c); i <= (u + R) / c; i++) { const X = (i + 0.5 + (j & 1) * 0.5) * c - HALF + this.dx, Z = (j + 0.5) * c - HALF + this.dz; if (Math.abs(X) > EDGE || Math.abs(Z) > EDGE || (X - x) ** 2 + (Z - z) ** 2 > (R + c) ** 2 || read(m, X, Z) + read(m, X + c / 2, Z) + read(m, X - c / 2, Z) + read(m, X, Z + c / 2) + read(m, X, Z - c / 2) <= 0) continue; const f = this.piece(l, i, j); if (f) out.push(f); } return out; }

  /** Hulls that met() was asked about, for small ice that only the picture has. */ readonly hulls = new Map<string, { x: number; z: number; ux: number; uz: number; l: number; w: number }>();
  /** Keeps a hull out of the ice, and shoves aside what is light enough. Returns the hardest blow, or null. */
  meet(b: BoatSim, dt: number): Knock | null {
    const L = b.spec.hull.loa, o = outline(b), R = b.R, up = R[4] > 0.6, m = b.mass; let own = this.hulls.get(b.id); if (!own) this.hulls.set(b.id, own = { x: 0, z: 0, ux: 0, uz: 0, l: L, w: b.spec.hull.beam }); own.x = b.x; own.z = b.z; own.ux = R[0]; own.uz = R[6]; let worst: Knock | null = null;
    const say = (v: number, kind: Knock['kind']) => { if (!worst || v > worst.v) worst = { v, kind }; };
    for (const f of this.near(b.x, b.z, L * 0.55 + 1)) {
      if (b.y - b.cg0y > f.top + 1.2) continue; const P = SHAPES[f.form], share = f.mass / (f.mass + m); let deep = 0, nx = 0, nz = 0, rx = 0, rz = 0;
      const touch = (pen: number, x: number, z: number, ax: number, az: number) => { if (pen > deep) { deep = pen; nx = x; nz = z; rx = up ? ax : 0; rz = up ? az : 0; } };
      if (f.r < 3.5) {
        // A lump against the flat of the side.
        const dx = f.x - b.x, dz = f.z - b.z, u = dx * R[0] + dz * R[6], v = dx * R[2] + dz * R[8], x = clamp(u, -L * 0.49, L * 0.49), w = b.spec.hull.chined === 'floats' || b.spec.hull.chined === 'skates' ? b.spec.hull.beam * 0.5 : b.d.shape.half(x / L + 0.5), y = clamp(v, -w, w), ex = x - u, ez = y - v, d = Math.sqrt(ex * ex + ez * ez), pen = (f.a + f.b) / 2 - d; if (pen <= 0) continue;
        const qx = d > 1e-3 ? ex / d : 0, qz = d > 1e-3 ? ez / d : v > 0 ? -1 : 1, l = Math.hypot(R[0], R[6]) || 1; touch(pen, (R[0] * qx + R[2] * qz) / l, (R[6] * qx + R[8] * qz) / l, R[0] * x + R[2] * y, R[6] * x + R[8] * y);
      } else {
        const inside = (px: number, pz: number, ax: number, az: number, flip: boolean) => {
          const X = px - f.x, Z = pz - f.z, u = X * f.c + Z * f.s, v = Z * f.c - X * f.s; let best = 1e9, ex = 0, ez = 0; if (u * u + v * v > f.r * f.r) return;
          for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], sx = (q[0] - p[0]) * f.a, sz = (q[1] - p[1]) * f.b, l = Math.sqrt(sx * sx + sz * sz), h = ((u - p[0] * f.a) * -sz + (v - p[1] * f.b) * sx) / l; if (h <= 0) return; if (h < best) { best = h; ex = sz / l; ez = -sx / l; } }
          touch(best, (ex * f.c - ez * f.s) * (flip ? -1 : 1), (ex * f.s + ez * f.c) * (flip ? -1 : 1), ax, az);
        };
        for (let i = 0; i < o.length; i += 2) { const ax = R[0] * o[i] + R[2] * o[i + 1], az = R[6] * o[i] + R[8] * o[i + 1]; inside(b.x + ax, b.z + az, ax, az, false); }
        // Corners of the floe against the flat of the side.
        if (up) for (const p of P) { const X = f.x + p[0] * f.a * f.c - p[1] * f.b * f.s - b.x, Z = f.z + p[0] * f.a * f.s + p[1] * f.b * f.c - b.z, u = X * R[0] + Z * R[6], v = X * R[2] + Z * R[8]; if (Math.abs(u) > L * 0.48) continue; const pen = b.d.shape.half(u / L + 0.5) - Math.abs(v); if (pen <= 0) continue; const l = Math.hypot(R[2], R[8]) || 1, k = v < 0 ? 1 : -1; touch(Math.min(pen, 0.6), (R[2] / l) * k, (R[8] / l) * k, X, Z); }
      }
      if (deep <= 0) continue; let was = this.shoved.get(f.key); const vx = was?.vx ?? 0, vz = was?.vz ?? 0, vn = (b.vx + b.wy * rz - vx) * nx + (b.vz - b.wy * rx - vz) * nz, push = Math.min(deep, 0.5);
      b.x += nx * push * share; b.z += nz * push * share; if (f.mass < 4e6) { if (!was) this.shoved.set(f.key, was = { x: 0, z: 0, vx: 0, vz: 0 }); was.x -= nx * push * (1 - share); was.z -= nz * push * (1 - share); }
      if (vn < 0) {
        say(-vn, f.kind); const J = -vn * 1.12 * share; b.strike(J, nx, nz, rx, rz); if (was) { const g = Math.min(-vn * 1.2, (J * m) / f.mass); was.vx -= nx * g; was.vz -= nz * g; }
        // She trips over it: the ice takes hold low down.
        if (vn < -2.5) b.wx += clamp((nx * R[2] + nz * R[8]) * -vn * share * 0.22, -1.6, 1.6); }
      // Along the edge it scrapes.
      const rub = Math.exp(-dt * 0.5 * share); b.vx *= rub; b.vz *= rub;
    }
    for (const f of this.drift.fronts) {
      const [a, q] = local(f, b.x, b.z); if (a > L * 0.5 + FACE + 60 || a < -80 || Math.abs(q) > f.half + 20) continue; let deep = 0, rx = 0, rz = 0; for (let i = 0; i < o.length; i += 2) { const ax = R[0] * o[i] + R[2] * o[i + 1], az = R[6] * o[i] + R[8] * o[i + 1], [out, side] = local(f, b.x + ax, b.z + az), pen = Math.abs(side) < f.half ? FACE + 0.4 - out : 0; if (pen > deep) { deep = pen; rx = up ? ax : 0; rz = up ? az : 0; } }
      if (deep <= 0) continue; const k = (edge(f, q + 4) - edge(f, q - 4)) / 8, l = Math.sqrt(1 + k * k), nx = (f.ux + f.uz * k) / l, nz = (f.uz - f.ux * k) / l, vn = (b.vx + b.wy * rz) * nx + (b.vz - b.wy * rx) * nz; b.x += nx * Math.min(deep, 0.6); b.z += nz * Math.min(deep, 0.6); if (vn < 0) { say(-vn, 4); b.strike(-vn * 1.15, nx, nz, rx, rz); }
    }
    return worst;
  }
  /** Water closes round what was pushed: it slows down and drifts back to where everybody else has it. */
  settle(dt: number) { for (const [k, q] of this.shoved) { const d = Math.exp(-dt * 0.5), b = Math.exp(-dt / 45); q.vx *= d; q.vz *= d; q.x = q.x * b + q.vx * dt; q.z = q.z * b + q.vz * dt; if (q.x * q.x + q.z * q.z < 0.01 && q.vx * q.vx + q.vz * q.vz < 1e-4) this.shoved.delete(k); } }
  /** Is it worth looking for ice here at all? */
  about(x: number, z: number) { return iceAt(x, z) > 0 || this.drift.fronts.some((f) => { const [a, q] = local(f, x, z); return a > -90 && a < 60 && Math.abs(q) < f.half + 30; }); }
  /** Metres without ice ahead on heading `h`, for whoever needs `room` metres to either side. */
  ahead(x: number, z: number, h: number, reach: number, room: number): number {
    if (!this.about(x, z) && !this.about(x + Math.sin(h) * reach, z - Math.cos(h) * reach)) return reach; const sx = Math.sin(h), sz = -Math.cos(h); let d = reach; for (const f of this.near(x + sx * reach / 2, z + sz * reach / 2, reach / 2 + room)) { const dx = f.x - x, dz = f.z - z, a = dx * sx + dz * sz, q = dx * sz - dz * sx, r = f.r * 0.92 + room, w = r * r - q * q; if (w > 0 && a > 0) d = Math.min(d, Math.max(0, a - Math.sqrt(w))); }
    for (const f of this.drift.fronts) for (let u = 20; u < d; u += 20) { const [a, q] = local(f, x + sx * u, z + sz * u); if (a < FACE + room && a > -90 && Math.abs(q) < f.half) d = u - 20; } return d;
  }
  /** Is there ice at this point and height? For wings and masts. */
  solid(x: number, y: number, z: number): boolean {
    if (y > 75) return false; for (const f of this.near(x, z, 0.5)) { if (y > f.top) continue; const X = x - f.x, Z = z - f.z, u = (X * f.c + Z * f.s) / f.a, v = (Z * f.c - X * f.s) / f.b, d = Math.sqrt(u * u + v * v); if (d < 0.9 && (f.kind !== BERG || y < f.top * (1.15 - 0.9 * d))) return true; }
    for (const f of this.drift.fronts) { const [a, q] = local(f, x, z); if (a < FACE && a > -60 && Math.abs(q) < f.half && y < brink(f, q)) return true; } return false;
  }
}
/** The ice about the boats of the session, null where the sea is free of it. */
export let ICE: Ice | null = null;
sea.lid = lidAt;
export const openIce = (seed: number, windFrom: number) => (ICE = driftOf(REGION.id) && LAND ? new Ice(seed, windFrom) : null);
