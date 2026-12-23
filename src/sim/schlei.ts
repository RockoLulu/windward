import { Grid, clamp, fbm, lerp, smooth, vnoise } from './landform.ts';
import { PACKED } from './schlei-data.ts';

/**
 * The Schlei from Schleswig to the Baltic at its true size, 1 m to 1 m. Outline, fairway, woods, places and piers come from map data
 * (schlei-data.ts, © OpenStreetMap contributors). Hills and depths are not in it: they are modelled on published figures.
 */
export const HALF_X = 19200, HALF_Z = 12800;
const CELL = 20, NX = 1920, NZ = 1280;
type P = [x: number, z: number];
export interface SchleiMap { sea: P[][]; water: P[][]; islands: P[][]; /** Middle of the marked channel, from the sea to Schleswig. */ way: P[]; woods: P[][]; towns: P[][]; marsh: P[][]; sand: P[][]; cliffs: P[][]; farms: P[]; /** 0 pier, 1 breakwater, 2 groyne; 4 more: outlined as an area. */ piers: { l: P[]; kind: number }[]; /** Plots along the streets, with the bearing of the street. */ houses: { x: number; z: number; a: number }[] }

let map: SchleiMap | null = null;
export function schleiMap(): SchleiMap {
  if (map) return map; const s = atob(PACKED); let i = 0;
  const num = () => { let v = 0, m = 1, b = 0; do { b = s.charCodeAt(i++); v += (b & 127) * m; m *= 128; } while (b > 127); return v % 2 ? -(v + 1) / 2 : v / 2; };
  const lines = (q = 1) => { let x = 0, z = 0; return Array.from({ length: num() }, () => Array.from({ length: num() }, (): P => { x += num(); z += num(); return [x * q, z * q]; })); };
  const sea = lines(), water = lines(), islands = lines(), way = lines()[0], woods = lines(2), towns = lines(2), marsh = lines(2), sand = lines(2), cliffs = lines(2), farms = lines(2)[0], pl = lines(), piers = pl.map((l) => ({ l, kind: num() })), plots = lines()[0], houses = plots.map(([x, z]) => ({ x, z, a: (s.charCodeAt(i++) / 64) * Math.PI }));
  return map = { sea, water, islands, way, woods, towns, marsh, sand, cliffs, farms, piers, houses };
}

/** Mark every cell whose middle lies inside a ring. */
function fill(ring: P[], n: number, m: number, cell: number, put: (k: number) => void) {
  let z0 = 1e9, z1 = -1e9; for (const [, z] of ring) { if (z < z0) z0 = z; if (z > z1) z1 = z; }
  const rows: number[][] = [], j0 = Math.max(0, Math.ceil((z0 + HALF_Z) / cell - 0.5)), j1 = Math.min(m - 1, Math.floor((z1 + HALF_Z) / cell - 0.5)); if (j1 < j0) return; for (let j = j0; j <= j1; j++) rows.push([]);
  for (let i = 0; i < ring.length; i++) { let a = ring[i], b = ring[(i + 1) % ring.length]; if (a[1] === b[1]) continue; if (a[1] > b[1]) [a, b] = [b, a]; const k = (b[0] - a[0]) / (b[1] - a[1]); for (let j = Math.max(j0, Math.ceil((a[1] + HALF_Z) / cell - 0.5)); j <= j1; j++) { const z = (j + 0.5) * cell - HALF_Z; if (z >= b[1]) break; rows[j - j0].push(a[0] + (z - a[1]) * k); } }
  rows.forEach((r, q) => { r.sort((a, b) => a - b); for (let i = 0; i + 1 < r.length; i += 2) { const a = Math.max(0, Math.ceil((r[i] + HALF_X) / cell - 0.5)), b = Math.min(n - 1, Math.floor((r[i + 1] + HALF_X) / cell - 0.5)); for (let k = a; k <= b; k++) put((q + j0) * n + k); } });
}
/** Lower `d` to the distance from a line, within `R` metres of it. */
function near(l: P[], shut: boolean, d: Float32Array, R: number) {
  for (let i = shut ? 0 : 1; i < l.length; i++) {
    const a = l[(i + l.length - 1) % l.length], b = l[i], x0 = Math.min(a[0], b[0]) - R, x1 = Math.max(a[0], b[0]) + R, z0 = Math.min(a[1], b[1]) - R, z1 = Math.max(a[1], b[1]) + R; if (x1 < -HALF_X || x0 > HALF_X || z1 < -HALF_Z || z0 > HALF_Z) continue;
    const ex = b[0] - a[0], ez = b[1] - a[1], q = 1 / (ex * ex + ez * ez || 1), i0 = Math.max(0, Math.floor((x0 + HALF_X) / CELL)), i1 = Math.min(NX - 1, Math.floor((x1 + HALF_X) / CELL)), j0 = Math.max(0, Math.floor((z0 + HALF_Z) / CELL)), j1 = Math.min(NZ - 1, Math.floor((z1 + HALF_Z) / CELL));
    for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) { const x = (k + 0.5) * CELL - HALF_X - a[0], z = (j + 0.5) * CELL - HALF_Z - a[1], t = clamp((x * ex + z * ez) * q, 0, 1), px = x - ex * t, pz = z - ez * t, v = Math.sqrt(px * px + pz * pz), c = j * NX + k; if (v < d[c]) d[c] = v; }
  }
}
/** Carry distances on over the whole raster. */
function spread(d: Float32Array) {
  const n = NX, m = NZ, a = CELL * 0.96, b = CELL * 1.36;
  for (let y = 0, i = 0; y < m; y++) for (let x = 0; x < n; x++, i++) { let v = d[i], q; if (x && (q = d[i - 1] + a) < v) v = q; if (y) { if ((q = d[i - n] + a) < v) v = q; if (x && (q = d[i - n - 1] + b) < v) v = q; if (x < n - 1 && (q = d[i - n + 1] + b) < v) v = q; } d[i] = v; }
  for (let y = m - 1, i = n * m - 1; y >= 0; y--) for (let x = n - 1; x >= 0; x--, i--) { let v = d[i], q; if (x < n - 1 && (q = d[i + 1] + a) < v) v = q; if (y < m - 1) { if ((q = d[i + n] + a) < v) v = q; if (x && (q = d[i + n - 1] + b) < v) v = q; if (x < n - 1 && (q = d[i + n + 1] + b) < v) v = q; } d[i] = v; }
  return d;
}

/** Height where people know it, metres: place, reach, height. From published heights of places, or estimated from what stands there. */
const SPOTS: [x: number, z: number, r: number, h: number][] = [
  [6795, -5000, 420, 2.6], [6560, -4800, 70, 5.5], [10583, -11055, 520, 2.6], [13260, -8570, 900, 2.2], [-16301, 8060, 230, 2.6], [-16673, 7938, 190, 7], [-18470, 8142, 170, 3.6], [-17900, 8590, 260, 2], [-17800, 6970, 700, 34], [6839, -8529, 110, 14], [6364, -8453, 230, 22], [6600, -8900, 330, 19], [7700, -8950, 500, 14],
  [-16990, 10230, 230, 4], [-16955, 10112, 100, 24], [-16612, 9416, 110, 8], [2138, -1063, 150, 7], [-6900, 6980, 260, 7], [-460, -300, 260, 9], [-9080, 10180, 200, 7], [8286, 6424, 1700, 47], [-3704, -12347, 1500, 70], [-18313, 5500, 1300, 43], [12580, -5190, 500, 14], [-5160, 1250, 260, 22], [-7709, 5606, 260, 18], [-530, -3128, 400, 30], [9580, -4246, 500, 18],
];
/** Depths read off a list of charted stones in the open sea off the mouth, metres. */
const DEEP: [x: number, z: number, d: number][] = [[13577, -5321, 3.6], [14713, -5377, 9.6], [13880, -5633, 7.2], [14894, -5689, 10.7], [14196, -5700, 8.2], [14693, -6045, 9.7], [15151, -6112, 10.9], [13603, -6246, 5.4], [13532, -6513, 3.6], [14920, -6724, 10.4], [14371, -7025, 8.2], [15288, -7049, 10.8], [13719, -7170, 4.9], [13887, -7638, 6], [14409, -7893, 7.2], [14468, -8016, 8], [14842, -8105, 6.4], [14404, -8283, 7.3], [16739, -8862, 9.8], [16784, -9241, 10], [16662, -9508, 9.4], [16875, -9831, 9.7], [16720, -10276, 9.3], [16326, -10432, 7.2], [16668, -10777, 8.3], [16681, -3318, 15], [16487, -2984, 13.3], [14829, -2271, 9.8], [15152, -4108, 4.8], [14190, 145, 9.8], [14119, -846, 9.9], [12551, 4309, 1.7], [13300, 3429, 4.9], [14255, 2394, 10], [17049, 8918, 20], [14035, 10911, 19.2], [14377, 10766, 19.7], [12248, 5455, 5], [12171, 4598, 2], [12842, 4119, 1.6], [14326, 4988, 15], [12118, 5689, 5]];

/** What covers each cell: 0 open country, 1 wood, 2 built on, 3 marsh and reed, 4 beach. */
export let ground = new Uint8Array(0);
export const groundAt = (x: number, z: number) => { const i = Math.floor((x + HALF_X) / CELL), j = Math.floor((z + HALF_Z) / CELL); return i >= 0 && j >= 0 && i < NX && j < NZ ? ground[j * NX + i] : 0; };

export function schleiGrid(): Grid {
  const m = schleiMap(), n = NX * NZ, wet = new Uint8Array(n), g = new Grid(NX, HALF_X, NZ, true), h = g.h, s = new Float32Array(n).fill(1e9);
  for (const r of m.sea) fill(r, NX, NZ, CELL, (k) => { wet[k] = 2; }); for (const r of m.water) fill(r, NX, NZ, CELL, (k) => { if (!wet[k]) wet[k] = 1; }); for (const r of m.islands) fill(r, NX, NZ, CELL, (k) => { wet[k] = 0; });
  for (const r of [...m.sea, ...m.water, ...m.islands]) near(r, true, s, 1.5 * CELL);
  // The Schlei and the sea meet along a line that is no shore.
  const [mx, mz] = [13490, -9592]; for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) { const k = (Math.floor((mz + HALF_Z) / CELL) + j) * NX + Math.floor((mx + HALF_X) / CELL) + i; if (wet[k] && s[k] < 30 && Math.abs(i) < 3 && Math.abs(j) < 2) s[k] = 24; }
  spread(s); ground = new Uint8Array(n); [[m.woods, 1], [m.towns, 2], [m.marsh, 3], [m.sand, 4]].forEach(([l, v]) => { for (const r of l as P[][]) fill(r, NX, NZ, CELL, (k) => { ground[k] = v as number; }); });
  const cliff = new Float32Array(n).fill(1e9), chan = new Float32Array(n).fill(1e9); for (const l of m.cliffs) near(l, false, cliff, 130); near(m.way, false, chan, 420);
  // Broad shapes on an 80 m raster.
  const Q = 4, W = NX / Q, V = NZ / Q, coarse = (f: (x: number, z: number) => number) => new Grid(W, HALF_X, V, true).each(f).h, up = (a: Float32Array, i: number, j: number) => { const u = Math.min(W - 1.001, Math.max(0, (i + 0.5) / Q - 0.5)), v = Math.min(V - 1.001, Math.max(0, (j + 0.5) / Q - 0.5)), a0 = u | 0, b0 = v | 0, f = u - a0, e = v - b0, k = b0 * W + a0; return (a[k] * (1 - f) + a[k + 1] * f) * (1 - e) + (a[k + W] * (1 - f) + a[k + W + 1] * f) * e; };
  const hills = coarse((x, z) => 17 + 15 * fbm(x, z, 2100, 301, 2) + 8 * vnoise(x / 620, z / 620, 303) + 4 * vnoise(x / 260, z / 260, 305)), bold = coarse((x, z) => fbm(x, z, 1300, 307, 2)), flat = coarse((x, z) => fbm(x, z, 700, 309, 2));
  const deep = coarse((x, z) => { if (x < 11500) return 0; let a = 0, w = 0.12; for (const [px, pz, d] of DEEP) { const q = ((x - px) * (x - px) + (z - pz) * (z - pz)) / 810000; if (q > 9) continue; const e = 1 / (1 + q * q * 9); w += e; const b = 1.12 * d; a += e * (b - sea(seaDist(px, pz), pz)); } return a / w; });
  function seaDist(x: number, z: number) { const k = Math.floor((z + HALF_Z) / CELL) * NX + Math.min(NX - 1, Math.floor((x + HALF_X) / CELL)); return s[k]; }
  function sea(d: number, z: number) { return 0.5 + 4.6 * smooth(0, 700, d) + 6.2 * smooth(500, 2700, d) + 5 * smooth(2300, 5600, d) + 6.5 * smooth(600, 2600, d) * smooth(1500, 7500, z); }
  // How narrow it is along the channel decides how deep the current keeps it.
  const pinch = m.way.map(([x, z]) => (x > 13200 ? 400 : seaDist(clamp(x, -19100, 19100), z))), narrow = new Float32Array(W * V).fill(5.2); { const soft = pinch.map((_, i) => { let a = 0, w = 0; for (let k = Math.max(0, i - 2); k <= Math.min(pinch.length - 1, i + 2); k++) { const e = Math.sqrt((m.way[k][0] - m.way[i][0]) ** 2 + (m.way[k][1] - m.way[i][1]) ** 2), q = 1 / (1 + (e * e) / 40000); a += q * pinch[k]; w += q; } return a / w; });
    for (let j = 0; j < V; j++) for (let i = 0; i < W; i++) { const x = (i + 0.5) * CELL * Q - HALF_X, z = (j + 0.5) * CELL * Q - HALF_Z; if (chan[(j * Q + 2) * NX + i * Q + 2] > 400) continue; let a = 0, w = 0; for (let k = 0; k < m.way.length; k++) { const e = (x - m.way[k][0]) ** 2 + (z - m.way[k][1]) ** 2; if (e > 640000) continue; const q = 1 / (1 + (e / 30000) * (e / 30000)); a += q * soft[k]; w += q; } if (w > 0) { const p = a / w; narrow[j * W + i] = 5.1 + 2.4 * smooth(260, 150, p) + 7.5 * smooth(150, 70, p); } } }
  const flow = new Float32Array(n), hill = SPOTS.map((q) => [...q, q[2] * q[2]]);
  for (let j = 0, k = 0; j < NZ; j++) { const z = g.posZ(j), here = hill.filter((q) => Math.abs(q[1] - z) < q[2] * 1.7); for (let i = 0; i < NX; i++, k++) {
    const x = g.pos(i), d = s[k]; if (wet[k]) {
      if (wet[k] === 2) { h[k] = -Math.max(0.15 + 0.022 * Math.min(d, 60), sea(d, z) + up(deep, i, j) + 0.5 * vnoise(x / 210, z / 210, 311) * smooth(100, 700, d)); if (chan[k] < 420) { const c = chan[k]; h[k] = Math.min(h[k], lerp(-6.4, h[k], smooth(45, 130, c))); } }
      else {
        // A shelf of sand and stones, then soft mud at two to four metres, and the channel through it.
        const c = Math.min(chan[k], 500), wide = up(flat, i, j), edge = 34 + 60 * smooth(-0.3, 0.5, wide) * smooth(90, 260, c), basin = 1.3 * smooth(0, edge, d) + 1.75 * smooth(edge * 0.7, edge * 2.2 + 30, d) + 0.45 * wide * smooth(80, 300, d) + 0.35;
        const v = up(narrow, i, j), half = 27, run = 24 + 5 * (v - 5), cut = v * (1 - smooth(half, half + run + 30, c)) * smooth(0, 26, d + 8); h[k] = -Math.max(0.12 + 0.02 * Math.min(d, 30), Math.min(basin, 4.2), Math.min(cut, 0.4 + 0.3 * d + (c < 30 ? 2 : 0)));
      }
      continue;
    }
    flow[k] = d; const o = ground[k], b = up(bold, i, j), step = smooth(150, 40, cliff[k]), rise = lerp(620, 210, smooth(-0.25, 0.45, b)); let t = up(hills, i, j) * smooth(20, rise, d) + 14 * smooth(500, 2200, d) + 0.03 * Math.min(d, 70) + 0.35;
    for (const q of here) { const e = ((x - q[0]) * (x - q[0]) + (z - q[1]) * (z - q[1])) / q[4]; if (e < 2.6) t = lerp(t, Math.min(q[3], 0.5 + 0.13 * d), smooth(2.6, 0, e)); }
    // A bluff keeps its height almost to the edge.
    if (step > 0) t = Math.max(t, step * (7 + 4 * b) * smooth(8, 34, d)); if (o === 3) t = Math.min(t, 0.45 + 0.006 * d + 0.25 * vnoise(x / 60, z / 60, 313)); else if (o === 4) t = Math.min(t, 0.3 + 0.035 * d);
    h[k] = Math.max(0.12 + 0.012 * Math.min(d, 60), t);
  } }
  rampart(g); g.flow = flow; return g;
}
/** The half circle around Haithabu, open to the noor, eight metres high in places; the gate is in the south-west. */
export const HAITHABU = { x: -16880, z: 10460, r: 262 };
function rampart(g: Grid) { const { x: cx, z: cz, r } = HAITHABU; g.each((x, z, i) => { const dx = x - cx, dz = z - cz, d = Math.sqrt(dx * dx + dz * dz); if (d > r + 90 || dx > 60 || g.h[i] < 0.3) return g.h[i]; const e = Math.abs(d - r); return Math.max(g.h[i], (4 + 7.5 * smooth(60, -80, dx)) * smooth(34, 5, e)); }); }
