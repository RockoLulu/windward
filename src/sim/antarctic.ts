import { txt } from '../ui/lang.ts';
import { front, ice, moat, type Glacier } from './glacier.ts';
import { Grid, type Line, drain, erode, fbm, lerp, ridged, smooth, toLine, vnoise } from './landform.ts';
import { course, isle, land, strip, type Realm } from './realm.ts';

/** The edge of the shelf, broken off in long straight steps, and three glaciers that come down to the water. */
export const ANTARCTIC_FRONTS = [front('Great Shelf', -3000, 2950, 4, 2550, 34, 85, 160, 31, true), front('Meridian Ice Tongue', 2250, 3650, 330, 560, 30, 60, 90, 32), front('Halfmoon Glacier', 4150, -500, 282, 480, 38, 60, 80, 33), front('Ridge Glacier', 3900, -3900, 250, 430, 33, 55, 70, 34)];
const GLACIERS: Glacier[] = [
  { side: 520, front: ANTARCTIC_FRONTS[0], line: [[-3000, 2950, 2550, 34], [-2900, 4200, 2700, 58], [-2800, 5600, 2900, 120], [-2700, 8000, 3000, 300]] },
  { front: ANTARCTIC_FRONTS[1], line: [[2250, 3650, 560, 30], [2700, 4500, 520, 110], [3300, 5500, 700, 260], [3600, 7000, 1200, 420]] },
  { front: ANTARCTIC_FRONTS[2], line: [[4150, -500, 480, 38], [4900, -650, 420, 170], [5700, -500, 520, 350], [7000, -400, 900, 560]] },
  { front: ANTARCTIC_FRONTS[3], line: [[3900, -3900, 430, 33], [4600, -4200, 380, 170], [5400, -4300, 480, 360], [7000, -4400, 900, 580]] },
];
/** 1 at the foot of the ice walls, 0 so many metres off. */
const near = (x: number, z: number, far: number) => { let k = 0; for (const f of ANTARCTIC_FRONTS) { const dx = x - f.x, dz = z - f.z, q = dz * f.ux - dx * f.uz; k = Math.max(k, smooth(far, 250, dx * f.ux + dz * f.uz) * smooth(f.half + 700, f.half, Math.abs(q))); } return k; };
const N = 320, M = 640, HALF = 6400, out = { d: 0, v: 0 };
const broad = (f: (x: number, z: number) => number) => new Grid(160, HALF).each(f).up().h;

/** Mountains buried in ice to the east, a shelf of floating ice to the south-west, bare rock between them where people live, and out in the sea a volcano that let the water in. */
function shape(): Grid {
  const coast: Line = [[4300, -9000, 0], [4050, -5200, 0], [3600, -4300, 0], [3750, -3300, 0], [3300, -2500, 0], [3650, -1500, 0], [4050, -600, 0], [3700, 500, 0], [3150, 1500, 0], [2800, 2500, 0], [2300, 3500, 0], [1200, 3150, 0], [500, 2650, 0], [-250, 2950, 0], [-700, 3500, 0], [-2900, 3600, 0], [-9000, 3700, 0]];
  const bays: Line[] = [[[2700, -1900, 700], [3900, -2050, 330], [4500, -1900, 240]], [[2700, 700, 500], [3900, 1050, 420], [4600, 1300, 260]], [[1700, 2600, 500], [1750, 3300, 240]]];
  // Land lies to the right of the coast line as one walks it from the north: the side of the nearest piece tells.
  const side = (x: number, z: number) => { let best = 1e18, s = 1; for (let i = 1; i < coast.length; i++) { const a = coast[i - 1], b = coast[i], ex = b[0] - a[0], ez = b[1] - a[1], l = ex * ex + ez * ez, t = Math.min(1, Math.max(0, ((x - a[0]) * ex + (z - a[1]) * ez) / l)), px = x - a[0] - ex * t, pz = z - a[1] - ez * t, d = px * px + pz * pz; if (d < best - 1e-6) { best = d; s = ex * (z - a[1]) - ez * (x - a[0]) < 0 ? 1 : -1; } } return s * Math.sqrt(best); };
  const g = new Grid(N, HALF);
  const D = broad((x, z) => { const wx = x + 260 * fbm(x, z, 1300, 811, 2) + 90 * fbm(x, z, 420, 813, 2), wz = z + 260 * fbm(x, z, 1300, 821, 2) + 90 * fbm(x, z, 420, 823, 2); let d = side(wx, wz); for (const l of bays) d = Math.min(d, toLine(l, wx, wz, out).d); return Math.min(d, Math.sqrt(x * x + z * z) - 1740); });
  // Heights fall from the ranges in the east to the low rock by the shelf.
  const H = broad((x, z) => lerp(1, 0.16, smooth(-600, 1500, z - 0.75 * (x - 2400))) * (640 + 260 * fbm(x, z, 2300, 841, 2) + 1150 * (ridged(x, z, 1800, 851, 3) - 0.6)) + 30);
  g.each((x, z, i) => {
    const d = D[i]; if (d <= 0) return Math.max(-95, d * 1.1); const t = Math.min(1, d / 720), h = 2 + d * 0.06 + Math.max(24, H[i]) * (1 - (1 - t) * (1 - t) * (1 - 0.3 * t)) + 160 * smooth(700, 2200, d) * smooth(0, 300, H[i]);
    return h + smooth(20, 140, h) * 65 * fbm(x, z, 520, 873, 3);
  });
  // Cinder: a ring of ash round a drowned crater, open to the south-east.
  const ring = (x: number, z: number) => { const dx = x + 3350, dz = z + 1950, r = Math.sqrt(dx * dx + dz * dz) + 150 * fbm(x, z, 800, 881, 2) + 45 * fbm(x, z, 260, 883, 2), a = (dx * 0.78 + dz * 0.62), b = Math.abs(dz * 0.78 - dx * 0.62), h = 190 + 95 * fbm(x, z, 900, 885, 2), gap = a > 0 ? smooth(330, 90, b + 30 * vnoise(x / 170, z / 170, 887)) : 0;
    const w = r < 860 ? (r - 520) / 340 : (1420 - r) / 560, top = w > 0 ? h * w * w * (3 - 2 * w) + 1.6 + 14 * w : r < 860 ? Math.max(-34, (r - 520) * 0.32) : (1420 - r) * 0.16; return gap > 0 ? lerp(top, Math.min(top, -22), gap) : top; };
  g.each((x, z, i) => { const h = g.h[i]; if (x < -1500 && z < 0) { const k = ring(x, z); return Math.max(h, k); } return h; });
  drain(g); erode(g, 0.01, 10, 4, 0.16, (i) => 0.85 + 1.2 * smooth(-0.3, 0.3, vnoise(g.pos(i % N) / 640, g.pos((i / N) | 0) / 640, 881)));
  const f = g.bent(56);
  f.each((x, z, i) => { const h = f.h[i]; return h > 0 ? Math.max(0.3, h + smooth(12, 110, h) * (17 * vnoise(x / 130, z / 130, 891) + 10 * vnoise(x / 57, z / 57, 893)) + 0.9 * vnoise(x / 45, z / 45, 895) * smooth(2, 7, h)) : h; });
  erode(f, 0.008, 4, 4, 0.1, (i) => 0.95 + 1.6 * smooth(-0.25, 0.4, vnoise(f.pos(i % M) / 330, f.pos((i / M) | 0) / 330, 883)));
  ice(f, GLACIERS); return f;
}

export const antarctic: Realm = {
  region: { id: 'antarctic', name: txt('Antarctic'), blurb: txt('A cliff of ice, table bergs, penguins on black sand and a research station.'), seabed: -90, rough: 0.55, shape, quay: [8, 260], sun: [-68, -14, 12.4],
    islands: [
      land('Meridian', 650, 3300, 700, 60), land('Halfmoon', 4300, 400, 650, 60), land('Ridge Cove', 4500, -2700, 700, 60), land('Cinder', -3850, -2450, 300, 60),
      isle('Tern Island', 1750, -2700, 250, 24, 1.6, 0.6, 0), isle('Pyramid Rock', -700, -3900, 80, 34, 1.2, 0.3, 0), isle('Cape Rocks', 2450, 1500, 70, 10, 1.4, 0.4, 0), isle('Skua Rock', -1950, 1250, 65, 11, 1.4, 1.1, 0), isle('The Anvil', 1900, -4500, 95, 28, 1.3, 0.2, 0), isle('Sealers Rock', 2500, -650, 60, 10, 1.3, 0.5, 0), isle('Floe Rock', -4500, 650, 70, 12, 1.3, 1.2, 0), isle('Petrel Rock', -1650, 1900, 50, 8, 1.3, 0.8, 0),
    ],
    harbours: [['Meridian Pier', 'Meridian', 0.1], ['Halfmoon Bay', 'Halfmoon', 4.4], ['Ridge Cove', 'Ridge Cove', 4.9], ['Cinder Lagoon', 'Cinder', 2.36], ['Tern Island', 'Tern Island', 2.9]],
    lights: [['Cape Rocks', 'Cape Rocks', 5.2], ['Skua Rock', 'Skua Rock', 0.4], ['Pyramid Rock', 'Pyramid Rock', 2.6], ['The Anvil', 'The Anvil', 4], ['Tern Point', 'Tern Island', 5.6]] },
  stead: 'norway', bank: 60, valleys: true, yellow: { 'Meridian Pier': [[723, 2671], [674, 2661], [788, 2728]], 'Halfmoon Bay': [[3773, 560], [3783, 609], [3757, 512]], 'Ridge Cove': [[3325, -2882], [3402, -2990], [3349, -2980]], 'Cinder Lagoon': [[-3682, -2266], [-3643, -2298], [-3717, -2231]], 'Tern Island': [[1849, -2256], [1899, -2263], [1769, -2288]] },
  ways: { iala: 'A', fairways: [{ name: 'Meridian Pier', pts: [[650, 1750, 90, 14]], to: 'Meridian Pier' }, { name: 'Halfmoon Bay', pts: [[2550, 450, 80, 14]], to: 'Halfmoon Bay', quiet: true }, { name: 'Ridge Cove', pts: [[2500, -2000, 80, 14]], to: 'Ridge Cove', quiet: true }, { name: 'Cinder Lagoon', pts: [[-1800, -850, 80, 12], [-2520, -1300, 60, 10], [-2980, -1660, 60, 9]], to: 'Cinder Lagoon' }, { name: 'Tern Island', pts: [[1350, -2000, 80, 12]], to: 'Tern Island', quiet: true }] },
  ice: { fronts: ANTARCTIC_FRONTS,
    floes: (x, z) => 0.85 * smooth(-1500, -2300, x) * smooth(100, 900, z) + 0.5 * smooth(2000, 2700, x) * smooth(1700, 900, z) * smooth(-5000, -4400, z) + 0.3 * smooth(-3300, -4200, z) * smooth(-200, 1200, x),
    growlers: (x, z) => 0.4 * near(x, z, 1500) + 0.1 * smooth(-1500, -2300, x) * smooth(100, 900, z) + 0.12 * smooth(-2500, -3300, z), bergs: (x, z) => 0.5 * near(x, z, 1900) + 0.4 * smooth(-2300, -3200, z) + 0.3 * smooth(-3900, -4500, x),
    aground: [[-4550, 1750, 330, 33, 170, 12, 1], [150, -3450, 270, 36, 150, 160, 1], [-2050, 2150, 120, 27, 78, 35, 1], [2950, -4550, 190, 31, 105, 70, 1], [-2500, -4300, 420, 38, 210, 25, 1], [2950, 1180, 38, 19, 27, 60, 0], [2350, 2900, 30, 14, 23, 120, 0], [3300, -1150, 42, 24, 28, 10, 0], [-1750, -3050, 48, 27, 33, 80, 0]] },
  traffic: { lanes: {
    north: [[1200, -13500], [950, -6000], [760, -4100], [640, -3000], [480, -2000], [200, -900], [350, 400], [-250, 1050], [-800, 200], [-1080, -1400], [-1250, -3000, 110], [-1300, -4300, 110], [-1300, -6000], [-1900, -13500]],
    west: [[-13500, 500], [-6300, 0], [-4500, 60, 110], [-3300, 160, 110], [-2100, 60], [-800, 250], [450, -100], [520, -1500], [640, -3000], [760, -4100], [950, -6000], [1200, -13500]],
  }, ships: [['yacht', 0.5, ['north', 'west']], ['coaster', 0.5, ['north']], ['island', 1, ['north', 'west']], ['work', 3, ['north', 'west']]] },
  bed: (x, z, s, h) => { const w = 16 + 50 * smooth(-0.2, 0.6, vnoise(x / 420, z / 420, 861)); return moat(ANTARCTIC_FRONTS, x, z, h, Math.max(h, -(0.35 + 0.1 * Math.min(s, w) + 0.95 * Math.max(0, s - w)), -78 - 14 * vnoise(x / 520, z / 520, 863))); },
  strips: [strip('Meridian', -1200, 4000, 90, 72.6, 0.0001, -1), strip('Shelf Camp', -4080, 4150, 110, 72.4, -0.0004, 1)], course: course(-200, -300, 60), cold: true, dark: 13, weathers: ['whiteout'], cycle: ['fair', 'fresh', 'light', 'fair', 'squall', 'fair', 'light', 'gale', 'fresh', 'fair', 'whiteout', 'light'],
  cover: ({ x, z, h, slope, a, b }) => { const black = x < -1700 && z < -200, snow = black ? smooth(60, 190, h + 80 * a + 40 * b) * smooth(0.95, 0.5, slope) : smooth(5, 26, h + 22 * a + 16 * b) * smooth(1.35, 0.85, slope); return { kind: snow > 0.5 ? 'snow' : 'rock', wood: 0 }; },
};
