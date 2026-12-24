import type { BoatSim } from './boat.ts';
import { clamp } from './math.ts';

/**
 * A waterway, from sea to harbour: centreline points with half width and depth in metres. The direction decides which side is red.
 * `to` leads it on to that harbour's quay; `quiet` is dredged but has no buoys.
 */
export interface Fairway { name: string; pts: [x: number, z: number, half: number, depth: number][]; to?: string; quiet?: true }
/** All of a region's waterways and buoys. Region A of the buoyage system has red to port when coming in from sea, region B (the Americas) green. */
export interface Waterways { iala: 'A' | 'B'; fairways: Fairway[]; /** Buoys on their own: which side of the danger they lie on, and where. */ cardinals?: [kind: Cardinal, x: number, z: number][] }
export type Cardinal = 'north' | 'east' | 'south' | 'west';
export interface Seamark {
  x: number; z: number; kind: 'red' | 'green' | 'safe' | 'danger' | 'special' | Cardinal;
  /** Cylinder rather than cone: the shape tells the side even when the colour does not. */
  can: boolean;
  /** Number painted on it, from sea to harbour; even is red. */
  no: number;
  /** What is really painted on it, where that is more than a number; its light's rhythm and period; standing on a post in the bed rather than afloat. */
  label?: string; light?: string; post?: boolean;
  /** Broad buoy at the ends of a waterway rather than a slim spar. */
  pillar: boolean;
  /** Lies where races are sailed, so it is taken in for them. */
  roads: boolean;
  /** Seconds into its light's rhythm. */
  phase: number;
  /** Pushed aside by a hull, metres; it swings back on its mooring. */
  dx: number; dz: number;
}

/** Metres between pairs, and the depth beside the waterway that makes them necessary. */
const SPACING = 225, SHOAL = -5.5;
/** Radius kept free for racing around the origin. */
const ROADS = 1500;

/**
 * Lay the buoys. Everything comes from the waterways and the finished bed: pairs along both edges wherever it is shallow beside one of them,
 * always a pair at either end, and a red and white buoy to seaward of waterways that begin in open water.
 */
export function layBuoys(w: Waterways, lines: Fairway['pts'][], height: (x: number, z: number) => number): Seamark[] {
  const out: Seamark[] = [], near = (x: number, z: number, d: number) => out.some((m) => (m.x - x) * (m.x - x) + (m.z - z) * (m.z - z) < d * d);
  const add = (x: number, z: number, kind: Seamark['kind'], no: number, pillar: boolean) => { const r = Math.sqrt(x * x + z * z); out.push({ x, z, kind, no, pillar, can: (kind === 'red') === (w.iala === 'A'), roads: r < ROADS, phase: (out.length * 0.73) % 3, dx: 0, dz: 0 }); };
  w.fairways.forEach((f, q) => {
    if (f.quiet) return; const l = lines[q], stops: [x: number, z: number, half: number, hx: number, hz: number][] = [], dir = (i: number) => { const a = l[i], b = l[i + 1], d = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2); return [(b[0] - a[0]) / d, (b[1] - a[1]) / d, d]; };
    for (let i = 0; i < l.length - 1; i++) {
      const [hx, hz, len] = dir(i), n = Math.max(1, Math.round(len / SPACING)), [px, pz] = i ? dir(i - 1) : [hx, hz], b = Math.sqrt((px + hx) ** 2 + (pz + hz) ** 2);
      for (let k = 0; k < n; k++) { const t = k / n, at = (j: number) => l[i][j] + (l[i + 1][j] - l[i][j]) * t; stops.push([at(0), at(1), at(2), k ? hx : (px + hx) / b, k ? hz : (pz + hz) / b]); }
    }
    let no = 0; stops.forEach(([x, z, half, hx, hz], i) => {
      const end = i === 0 || i === stops.length - 1, port: [number, number] = [hz, -hx], side = (s: number, o: number) => height(x + port[0] * s * o, z + port[1] * s * o);
      const shoal = (s: number) => [25, 55, 90].some((o) => side(s, half + o) > SHOAL); if (!end && !shoal(1) && !shoal(-1)) return;
      no++; for (const s of [1, -1]) {
        // The buoy stands on the deep side of the edge.
        let o = half - 3; while (o > half * 0.55 && side(s, o) > -4) o -= 4; const bx = x + port[0] * s * o, bz = z + port[1] * s * o;
        if (side(s, o) > -2.5 || near(bx, bz, 95) || lines.some((m, j) => j !== q && !w.fairways[j].quiet && inside(m, bx, bz, 0.75))) continue;
        const red = (s > 0) === (w.iala === 'A'); add(bx, bz, red ? 'red' : 'green', red ? no * 2 : no * 2 - 1, end);
      }
    });
    const [x, z, , hx, hz] = stops[0], sx = x - hx * 190, sz = z - hz * 190; if (x * x + z * z > 3e3 * 3e3 && height(sx, sz) < -7) add(sx, sz, 'safe', 0, true);
  });
  for (const [k, x, z] of w.cardinals ?? []) add(x, z, k, 0, false);
  return out;
}
/** Within a share `k` of the half width of a waterway? */
function inside(l: Fairway['pts'], x: number, z: number, k: number) {
  for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i], ex = b[0] - a[0], ez = b[1] - a[1], t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez), 0, 1), px = x - a[0] - ex * t, pz = z - a[1] - ez * t, w = (a[2] + (b[2] - a[2]) * t) * k; if (px * px + pz * pz < w * w) return true; }
  return false;
}

/** A hull against the buoys: the boat is shouldered aside a little, the buoy much more. True on a fresh knock. */
export function bump(b: BoatSim, marks: Seamark[]): boolean {
  const L = b.spec.hull.loa, B = b.spec.hull.beam; let hit = false;
  for (const m of marks) {
    const dx = b.x - m.x - m.dx, dz = b.z - m.z - m.dz; if (dx > L || dx < -L || dz > L || dz < -L) continue;
    const al = clamp(-(dx * b.R[0] + dz * b.R[6]), -L * 0.48, L * 0.48), X = dx + b.R[0] * al, Z = dz + b.R[6] * al, d = Math.sqrt(X * X + Z * Z), R = (m.pillar ? 1.15 : 0.35) + B * 0.42; if (d > R) continue;
    const nx = X / (d || 1), nz = Z / (d || 1), vn = b.vx * nx + b.vz * nz, heavy = clamp(m.pillar ? 900 / b.mass : 160 / b.mass, 0, 0.6);
    b.x += nx * (R - d) * heavy; b.z += nz * (R - d) * heavy; m.dx -= nx * (R - d) * (1 - heavy); m.dz -= nz * (R - d) * (1 - heavy);
    if (vn < -0.05) { b.vx -= nx * vn * heavy; b.vz -= nz * vn * heavy; b.wy = clamp(b.wy + ((al / L) * (b.R[6] * nx - b.R[0] * nz) * -vn * heavy) / L * 4, -1, 1); if (vn < -0.25) hit = true; }
  }
  return hit;
}
/** Buoys swing back over their sinkers. */
export function settle(marks: Seamark[], dt: number) { const k = Math.exp(-dt * 0.8); for (const m of marks) if (m.dx || m.dz) { m.dx *= k; m.dz *= k; if (m.dx * m.dx + m.dz * m.dz < 1e-4) m.dx = m.dz = 0; } }
/** Is a buoy in the way within `reach` metres on this heading (unit vector)? Positive when it lies to starboard of the course, 0 when clear. */
export function buoyAhead(marks: Seamark[], x: number, z: number, hx: number, hz: number, reach: number, room: number): number {
  let near = reach, side = 0;
  for (const m of marks) { const dx = m.x - x, dz = m.z - z, along = dx * hx + dz * hz; if (along < 0 || along > near) continue; const lat = dz * hx - dx * hz; if (lat < room && lat > -room) { near = along; side = lat >= 0 ? 1 : -1; } }
  return side;
}
