import { madeOf } from './dunes.ts';
import { Grid, type Line, clamp, drain, erode, fbm, lerp, ridged, shoreDistance, smooth, toLine, vnoise } from './landform.ts';

/** Half the side of the square that carries land; the same as LAND_HALF in shores.ts. */
const HALF = 6400, M = 640, out = { d: 0, v: 0 };
const broad = (f: (x: number, z: number) => number) => new Grid(160, HALF).each(f).up().up().h;
const lineD = (l: Line, x: number, z: number) => toLine(l, x, z, out).d;
/** A smooth curve through points along one axis. */
const curve = (p: [number, number][], t: number) => { if (t <= p[0][0]) return p[0][1]; for (let i = 1; i < p.length; i++) if (t <= p[i][0]) return lerp(p[i - 1][1], p[i][1], smooth(p[i - 1][0], p[i][0], t)); return p[p.length - 1][1]; };

/** Hollow between the dunes with a spring in it: middle, water, green, and the level ground around. */
/** Middle of the airfield. */
export const ASHARA = { x: -1700, z: -4640 };
export const OASIS = { x: -1350, z: -4120, water: 62, green: 250, floor: 520 };
/** Middle and half axes of the salt flats. */
export const SALT = { x: 4650, z: 2150, rx: 1500, rz: 880 };
/** The gorge one can sail into, and dry ones that lead off it: wide enough to fly through. */
export const GORGE: Line = [[1750, -330, 330, 14], [2350, -420, 150, 12], [2800, -640, 98, 10], [3250, -560, 82, 9], [3650, -820, 84, 9], [3980, -1230, 105, 9], [4120, -1560, 215, 9]];
const DRY: Line[] = [[[4120, -1560, 90], [4250, -2150, 52], [3950, -2700, 48], [4150, -3300, 60], [4900, -3900, 160]], [[3650, -820, 60], [4350, -560, 48], [5000, -780, 52], [5700, -520, 130]]];
/** A spit that closes off the lagoon but for one pass. */
/** Bays of the pool: how far one is from the middle of each. */
const arm = (x: number, z: number, u: number, v: number) => { const a = x - OASIS.x - u, b = z - OASIS.z - v; return Math.sqrt(a * a + b * b); };
export const SPIT: Line = [[2950, 2550, 20], [2420, 2960, 75], [2180, 3500, 90], [2330, 3950, 70]], SPIT2: Line = [[2620, 4360, 60], [3150, 4780, 95], [3850, 5080, 80], [4700, 5150, 60]];
/** The water behind it. */
const POOL: Line = [[2900, 2900, 380], [2950, 3600, 640], [3600, 4300, 560], [4500, 4800, 330]];
const CAYS: Line[] = [[[-1250, 3260, 55], [-880, 3420, 90], [-560, 3380, 45]], [[250, 3980, 40], [620, 4080, 75], [900, 4010, 35]]];
const KESSIM: Line = [[-3480, 1830, 200], [-3300, 2300, 330], [-3560, 2760, 190]];
/** Ground kept free of tall sand: middle, radius that is quite flat, and where the dunes are back. */
const CALM: [number, number, number, number][] = [[OASIS.x, OASIS.z, OASIS.floor, 900], [-1700, -4640, 520, 1050], [-3330, -2560, 260, 620], [1130, -2560, 420, 900]];

/** Sand from the west against red rock in the east; a gorge the sea has filled, salt flats and a lagoon behind a spit. The west is open sea. */
export function desertLand(): Grid {
  const north: [number, number][] = [[-8000, -2250], [-5700, -2500], [-4300, -2080], [-3300, -2520], [-2250, -2140], [-1150, -2480], [150, -2130], [1050, -2420], [1750, -2130], [2600, -1850], [8000, -1850]];
  const east: [number, number][] = [[-8000, 1500], [-2400, 1650], [-1650, 2420], [-900, 2210], [0, 2430], [850, 2230], [1600, 2650], [2500, 3060], [3200, 3900], [3900, 4650], [4700, 5200], [8000, 5000]];
  const g = new Grid(M, HALF), wob = broad((x, z) => 460 * fbm(x, z, 1250, 611, 2) + 260 * fbm(x, z, 430, 613, 2));
  // Rock begins where the coast turns south; sand laps against it and has found ways between the hills.
  const rocky = broad((x, z) => smooth(-190, 190, x - curve([[-8000, 3300], [-5200, 2700], [-3600, 2050], [-2500, 1560], [8000, 1500]], z) + 330 * fbm(x, z, 1150, 617, 2)) * smooth(260, -160, z - 980 - 0.12 * (x - 2300) + 260 * fbm(x, z, 900, 619, 2)));
  const isle = broad((x, z) => -lineD(KESSIM, x, z) + 95 * fbm(x, z, 420, 621, 2));
  const gorge = broad((x, z) => lineD(GORGE, x + 95 * fbm(x, z, 520, 623, 2), z + 95 * fbm(x, z, 520, 625, 2))), dry = broad((x, z) => Math.min(...DRY.map((l) => lineD(l, x + 80 * fbm(x, z, 460, 627, 2), z + 80 * fbm(x, z, 460, 629, 2)))));
  const spit = broad((x, z) => -Math.min(lineD(SPIT, x, z), lineD(SPIT2, x, z)) + 38 * fbm(x, z, 330, 631, 2)), cays = broad((x, z) => -Math.min(...CAYS.map((l) => lineD(l, x, z))) + 34 * fbm(x, z, 260, 633, 2));
  // Outline: metres inland, negative at sea.
  g.each((x, z, i) => { let m = Math.max(curve(north, x) - z, x - curve(east, z)) + wob[i] * (0.7 + 0.3 * rocky[i]); m = Math.max(m, isle[i], spit[i], cays[i]); const o = Math.sqrt((x - OASIS.x) * (x - OASIS.x) + (z - OASIS.z) * (z - OASIS.z) * 1.7); m = Math.min(m, gorge[i] + 14 * vnoise(x / 60, z / 60, 635), Math.min(o - OASIS.water + 6, arm(x, z, -66, 34) - 27, arm(x, z, 60, -44) - 21) - 20 * vnoise(x / 52, z / 52, 637) - 11 * vnoise(x / 29, z / 29, 641), Math.sqrt(x * x + z * z) - 1650); return m + 14 * vnoise(x / 95, z / 95, 639) * smooth(140, 0, Math.abs(m)); });
  const s = shoreDistance(g), rock = new Float32Array(M * M), sand = new Float32Array(M * M);
  const swell = broad((x, z) => fbm(x, z, 1700, 641, 2)), table = broad((x, z) => fbm(x, z, 1150, 643, 2)), knobs = broad((x, z) => fbm(x, z, 430, 645, 3)), ragged = broad((x, z) => fbm(x, z, 390, 663, 2));
  g.each((x, z, i) => {
    const d = s[i]; if (d <= 0) { if (d > -60) { let k = 1; for (const [cx, cz, a, b] of CALM) k = Math.min(k, smooth(a, b, Math.sqrt((x - cx) * (x - cx) + (z - cz) * (z - cz)))); sand[i] = k * smooth(-50, 70, d) * (1 - rocky[i]) * (z < -1000 && isle[i] < -200 ? 1 : 0); } return Math.max(-45, d * 0.05); }
    const on = isle[i] > -60 ? 1 : rocky[i], low = Math.max(spit[i], cays[i]) > -90 && on < 0.5 && gorge[i] > 200, r = rock[i] = low ? 0 : on, flat = salt(x, z);
    // Tables of hard rock at two levels, towers left standing before them, and slopes of rubble at their feet.
    let H = 0; if (r > 0) {
      const inland = smooth(30, 420, Math.min(d, isle[i] > -60 ? 1e9 : d)), t = 0.75 * table[i] + 0.8 * knobs[i], up = isle[i] > -60 ? smooth(20, 90, isle[i]) * (64 + 58 * smooth(-0.1, 0.12, t)) : (14 + 34 * knobs[i]) * smooth(0, 260, d) + 92 * smooth(-0.06, 0.0, t) * inland + 78 * smooth(0.2, 0.26, t) * inland + 52 * smooth(0.42, 0.48, t) * inland;
      // The gorge is cut through a table that is always there.
      const e = Math.min(gorge[i], dry[i] + 60), deck = smooth(400, 250, e + 260 * ragged[i]) * smooth(2150, 2650, x) * (124 + 40 * swell[i]); H = Math.max(up, deck) + 16 * ridged(x, z, 420, 647, 2) - 8;
      const wall = (q: number, foot: number) => foot + Math.max(0, q - 6) * 4.2; H = Math.min(H, wall(gorge[i], 1.5)); if (dry[i] < 90) H = Math.min(H, wall(dry[i], 9 + 26 * smooth(0, 900, gorge[i]))); H = Math.max(H, 0.6 + 0.05 * d);
      H = Math.min(H, 3 + 1.1 * Math.max(0, d - 6) + 40 * smooth(-0.1, 0.25, vnoise(x / 330, z / 330, 649)) * smooth(4, 40, d));
    }
    const base = 0.8 + 0.035 * Math.min(d, 60) + 0.011 * Math.min(1600, d) * (0.8 + 0.6 * swell[i]); let calm = 1, floor = 0; for (const [cx, cz, a, b] of CALM) { const q = Math.sqrt((x - cx) * (x - cx) + (z - cz) * (z - cz)); const k = q + 420 * ragged[i] * smooth(0.5 * a, 1.2 * a, q); calm = Math.min(calm, smooth(a, b, k)); if (cz < -4000) floor = Math.max(floor, smooth(b, a, k)); }
    let h = lerp(base, 1.1 + 4.6 * smooth(0, 420, d), floor); h = lerp(h, 0.95 + 0.25 * swell[i], flat); if (low) h = Math.min(0.045 * d + 0.35, 2.6 + 1.2 * vnoise(x / 80, z / 80, 651));
    sand[i] = low ? 0.05 * smooth(20, 70, d) : (1 - smooth(0.02, 0.4, r)) * (1 - flat) * calm * (z > 0 ? smooth(6, 120, d) : smooth(-50, 70, d)) * (0.62 + 0.38 * smooth(-0.35, 0.2, swell[i])) * (z > 0 ? 0.24 : 1);
    return lerp(h, H, r);
  });
  const was = g.h.slice(); drain(g); erode(g, 0.011, 8, 4, 0.14, () => 3.8);
  for (let i = 0; i < M * M; i++) if (g.h[i] > 0) { const r = smooth(0.1, 0.7, rock[i]); g.h[i] = lerp(was[i], g.h[i], r); }
  // Shelf, reefs before the lagoon and the cays, and the lagoon itself.
  const reef = broad((x, z) => fbm(x, z, 330, 653, 2)), lagoon = broad((x, z) => smooth(40, -160, lineD(POOL, x, z)));
  g.each((x, z, i) => {
    const h = g.h[i], a = -s[i]; if (h > 0) return h; if (gorge[i] < 30 && x > 2300) return -Math.min(11, 0.6 + a * 0.45);
    const L = lagoon[i], R = 260 + 120 * reef[i], bank = smooth(-0.08, 0.2, reef[i]) * smooth(R + 60, R - 40, a) * smooth(90, 170, a) * smooth(-2200, -900, z) * smooth(300, 0, Math.min(a, 300) - 300);
    const slope = -0.35 - 0.03 * Math.min(a, 90) - 0.075 * Math.max(0, a - 90), shoal = lerp(slope, -1.1 - 1.2 * vnoise(x / 60, z / 60, 655), bank); return Math.max(-45, lerp(shoal, -0.35 - Math.min(2.3, a * 0.02) - 0.7 * vnoise(x / 170, z / 170, 657), L) - 1.6 * vnoise(x / 260, z / 260, 659) * smooth(150, 500, a) * (1 - L));
  });
  g.flow = new Float32Array(M * M); for (let i = 0; i < M * M; i++) g.flow[i] = s[i] <= 0 ? sand[i] : clamp(sand[i] - smooth(0.3, 0.75, rock[i]), -1, 1); g.made = true; return (last = g);
}
let last: Grid | null = null; export const layDesert = (g: Grid) => { last = g; };
/** 1 in tall dunes, 0 on flat ground, -1 on rock. */
export const making = (x: number, z: number) => (last ? madeOf(last, x, z) : 0);
/** 1 on the salt flats. The ground shader has the same sum without the noise at its rim. */
export function salt(x: number, z: number) { const u = (x - SALT.x) / SALT.rx, v = (z - SALT.z) / SALT.rz; return smooth(1.12, 0.94, Math.sqrt(u * u + v * v) + 0.16 * fbm(x, z, 700, 661, 2)); }
