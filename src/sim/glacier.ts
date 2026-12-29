import { Grid, type Line, clamp, lerp, smooth, toLine, vnoise } from './landform.ts';

/** Where a glacier or an ice shelf ends in the sea: a wall of ice. `x, z` is its middle, `ux, uz` points out to sea, `half` half its width, `h` how high it stands, metres. */
export interface Front { name: string; x: number; z: number; ux: number; uz: number; half: number; h: number; /** Depth of the water before it. */ deep: number; /** How far the middle hangs back behind the ends, metres. */ bay: number; seed: number; /** A shelf breaks off in long straight steps, a glacier in towers. */ shelf?: true }
export const front = (name: string, x: number, z: number, deg: number, half: number, h: number, deep: number, bay: number, seed: number, shelf?: true): Front => ({ name, x, z, ux: Math.sin((deg * Math.PI) / 180), uz: -Math.cos((deg * Math.PI) / 180), half, h, deep, bay, seed, ...(shelf ? { shelf } : {}) });
/** How far out to sea the wall stands `q` metres to the side of its middle. */
export function edge(f: Front, q: number): number {
  const t = q / f.half, n = f.shelf ? 150 * vnoise(q / 900, 3.3, f.seed) + 70 * vnoise(q / 310, 7.7, f.seed) : 55 * vnoise(q / 260, 3.3, f.seed) + 22 * vnoise(q / 95, 7.7, f.seed);
  return f.bay * (t * t - 0.35) + n * smooth(1, 0.8, Math.abs(t));
}
/** Seaward of the wall (positive) or on the ice, and how far to the side. */
export function local(f: Front, x: number, z: number): [out: number, side: number] { const dx = x - f.x, dz = z - f.z, q = dz * f.ux - dx * f.uz; return [dx * f.ux + dz * f.uz - (Math.abs(q) < f.half ? edge(f, q) : f.bay * 0.65), q]; }
export const onWall = (f: Front, q: number, out = 0): [number, number] => { const a = edge(f, q) + out; return [f.x + f.ux * a - f.uz * q, f.z + f.uz * a + f.ux * q]; };
/** How high the wall stands there: lower towards its ends, uneven for a glacier. */
export const brink = (f: Front, q: number) => f.h * (0.55 + 0.45 * smooth(1, 0.72, Math.abs(q) / f.half)) * (1 + (f.shelf ? 0.07 : 0.2) * vnoise(q / (f.shelf ? 500 : 130), 1.7, f.seed + 5));

/** The bed keeps its depth right up to the walls, whatever else shelves towards the shore. */
export const moat = (l: Front[], x: number, z: number, h: number, bed: number): number => { for (const f of l) { const [a, q] = local(f, x, z); if (a > 0 && a < 260 && Math.abs(q) < f.half * 1.05) return Math.min(h, -f.deep * smooth(-6, 34, a)); } return bed; };

/** A river of ice: middle line with half widths and heights of its surface, from the wall inland. */
export interface Glacier { line: Line; front?: Front; /** Metres over which the ground beside it climbs back to its own height. */ side?: number }
const o = { d: 0, v: 0 };
/** Lays the ice into the finished land: a surface that arches a little, dark troughs along its sides, and a clean step at the wall. */
export function ice(g: Grid, all: Glacier[]) {
  const on = new Float32Array(g.h.length);
  const crown = (x: number, z: number, d: number, v: number, w: number, h: number) => (d >= w ? h : lerp(v + 14 * smooth(0, -260, d) + 5 * vnoise(x / 190, z / 190, 611) + 2.5 * vnoise(x / 60, z / 60, 613) - 9 * smooth(-60, 20, d) * smooth(130, 30, d), Math.max(h, v - 6), smooth(20, w, d)));
  for (const { line, front: f, side: w = 300 } of all) {
    // Nothing changes further away than this, so most of the map need not be asked.
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; const grow = (x: number, z: number, r: number) => { x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); z0 = Math.min(z0, z - r); z1 = Math.max(z1, z + r); }; for (const p of line) grow(p[0], p[1], p[2] + w + 112); if (f) grow(f.x, f.z, Math.hypot(1130 + Math.abs(f.bay), f.half * 1.26));
    g.each((x, z, i) => {
    let h = g.h[i]; if (x < x0 || x > x1 || z < z0 || z > z1) return h; toLine(line, x + 85 * vnoise(x / 330, z / 330, 617) + 25 * vnoise(x / 90, z / 90, 619), z + 85 * vnoise(x / 330, z / 330, 621) + 25 * vnoise(x / 90, z / 90, 623), o); const { d, v } = o; if (d > w && !f) return h;
    if (f) {
      const [a, q] = local(f, x, z), s = Math.abs(q) / f.half;
      // Deep water right up to the wall, and room for whatever breaks off it.
      if (a > 0) { const k = smooth(1.12, 0.96, s) * smooth(700, 420, a); return k > 0 ? Math.min(h, lerp(h, -f.deep, k)) : h; }
      // Behind the wall the surface climbs evenly into that of the river of ice.
      if (a > -900 && s < 1.25) { const k = smooth(1.2, 1, s); if (k > 0) { const top = brink(f, clamp(q, -f.half, f.half)) + Math.max(0, v - f.h) * smooth(0, 900, -a) + 0.05 * Math.min(200, -a); on[i] = Math.max(on[i], k * (a > -450 ? 1 : 0), smooth(55, -5, d)); return lerp(crown(x, z, d, v, w, h), lerp(top, crown(x, z, d, v, w, h), smooth(-420, -900, a)), k); } }
      if (d > w) return h;
    }
    if (d < w) { h = crown(x, z, d, v, w, h); on[i] = Math.max(on[i], smooth(55, -5, d)); }
    return h;
    });
  }
  // The ground shader reads there where water runs, and above that where the ice lies.
  for (let i = 0; i < on.length; i++) g.flow[i] = Math.max(620 * on[i], Math.min(g.flow[i], 280));
}
