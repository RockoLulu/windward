import { txt } from '../ui/lang.ts';
import { front, ice, moat, type Glacier } from './glacier.ts';
import { Grid, type Line, drain, erode, fbm, lerp, ridged, smooth, toLine, vnoise } from './landform.ts';
import { course, isle, land, strip, type Realm } from './realm.ts';

/** Where the ice meets the sea. */
export const ARCTIC_FRONTS = [front('Storbreen', 4080, -1330, 283, 860, 42, 62, 150, 21), front('Tvillingbreen', 3260, 4020, 322, 430, 33, 50, 90, 22)];
const GLACIERS: Glacier[] = [
  { front: ARCTIC_FRONTS[0], line: [[4080, -1330, 860, 42], [5000, -1560, 800, 130], [6000, -1900, 850, 260], [8000, -2500, 1300, 470]] }, { line: [[5000, -1700, 230, 140], [5300, -2900, 260, 330], [5000, -4300, 420, 560]] }, { line: [[5300, -1500, 200, 170], [5900, -300, 260, 360], [6400, 900, 400, 540]] },
  { front: ARCTIC_FRONTS[1], line: [[3260, 4020, 430, 33], [3800, 4720, 380, 150], [4600, 5500, 420, 330], [5600, 6600, 800, 540]] },
  { line: [[-1950, -3350, 210, 60], [-2150, -4000, 240, 170], [-1800, -4900, 300, 330], [-1300, -6000, 600, 520]] },
];
/** 1 at the foot of the ice walls, 0 so many metres off. */
const near = (x: number, z: number, far: number) => { let k = 0; for (const f of ARCTIC_FRONTS) k = Math.max(k, smooth(far, 200, Math.sqrt((x - f.x) * (x - f.x) + (z - f.z) * (z - f.z)) - f.half * 0.5)); return k; };
const N = 320, M = 640, HALF = 6400, out = { d: 0, v: 0 };
const broad = (f: (x: number, z: number) => number) => new Grid(160, HALF).each(f).up().h;

/** A sound open to the west, with arms that end at the ice, between bare mountains; along the outer coast the sea has planed a low shelf of tundra. */
function shape(): Grid {
  const water: Line[] = [
    [[-9500, 300, 4300], [-6000, 250, 3000], [-3600, 150, 1900], [-1500, 0, 1650], [400, -150, 1650]],
    [[600, -450, 1200], [2300, -850, 850], [3400, -1120, 760], [4600, -1450, 760]],
    [[700, 900, 900], [1750, 2050, 460], [2450, 2950, 360], [3300, 4060, 330], [3700, 4600, 300]],
    [[-500, -1200, 800], [-350, -2500, 430], [150, -3500, 330], [250, -4250, 230]],
    [[-9000, 6400, 3000], [-6400, 5300, 1500], [-4700, 4500, 520], [-3500, 4250, 330]],
    [[-7000, 1800, 1700], [-5900, 3200, 1150], [-4800, 4400, 420]],
  ], valleys: Line[] = [
    [[250, -4150, 170, -2], [500, -4900, 170, 14], [1100, -5700, 150, 60], [1500, -7000, 120, 190]],
    [[-700, 1750, 240, 4], [-500, 2600, 200, 38], [250, 3500, 150, 130], [300, 4700, 130, 300]],
    [[1500, -1900, 170, 3], [1900, -2700, 130, 90], [2700, -3500, 110, 250]],
    [[3000, 700, 200, 4], [3900, 1100, 150, 70], [4900, 1700, 120, 230]],
    [[-3300, 4150, 180, -1], [-2500, 4500, 160, 26], [-1700, 5300, 130, 130]],
  ];
  const floor = new Float32Array(160 * 160), g = new Grid(N, HALF); let c = 0;
  const D = broad((x, z) => { const wx = x + 300 * fbm(x, z, 1500, 711, 2) + 100 * fbm(x, z, 430, 713, 2), wz = z + 300 * fbm(x, z, 1500, 721, 2) + 100 * fbm(x, z, 430, 723, 2); let d = 1e9; for (const l of water) d = Math.min(d, toLine(l, wx, wz, out).d); return Math.min(d, Math.sqrt(x * x + z * z) - 1720 - 150 * fbm(x, z, 900, 731, 2)); });
  const V = broad((x, z) => { const wx = x + 230 * fbm(x, z, 1100, 715, 2), wz = z + 230 * fbm(x, z, 1100, 725, 2); let v = 1e9; for (const l of valleys) { toLine(l, wx, wz, out); if (out.d < v) { v = out.d; floor[c] = out.v; } } c++; return v; });
  c = 0; const B = broad(() => floor[c++]);
  const H = broad((x, z) => lerp(0.72, 1.1, smooth(-4800, 3600, x)) * (470 + 230 * fbm(x, z, 2300, 741, 2) + 980 * (ridged(x, z, 1750, 751, 3) - 0.6)));
  // The strandflat: wide in the west and round the settlement, a mere ledge under the walls further in.
  const F = broad((x, z) => 60 + 620 * smooth(1200, -3400, x) * smooth(-0.5, 0.4, fbm(x, z, 1500, 761, 2) + 0.35 * smooth(600, 1700, z)) + 260 * smooth(-0.1, 0.5, fbm(x, z, 1200, 763, 2)));
  g.each((x, z, i) => {
    const d = D[i], v = V[i], f = F[i]; if (d <= 0) return Math.max(-80, d * 1.5); const flat = 1.5 + 0.034 * Math.min(d, f) + 5 * smooth(20, 200, d) * vnoise(x / 230, z / 230, 771), t = Math.min(1, Math.max(0, d - f) / 620);
    let h = flat + Math.max(60, H[i]) * (1 - (1 - t) * (1 - t) * (1 - 0.45 * t)) + 130 * smooth(f + 600, f + 1700, d);
    if (v < 460) { const q = Math.min(1, Math.max(0, v) / 460), b = B[i], side = b + Math.max(0, v + 60) * 0.03 + (Math.max(h, b) - b) * (1 - (1 - q) * (1 - q)); if (side < h) h = side; }
    return h + smooth(20, 140, h) * 60 * fbm(x, z, 520, 773, 3);
  });
  drain(g); erode(g, 0.013, 14, 4, 0.12, (i) => 0.8 + 1.1 * smooth(-0.3, 0.3, vnoise(g.pos(i % N) / 640, g.pos((i / N) | 0) / 640, 781)));
  const f = g.bent(58);
  f.each((x, z, i) => { const h = f.h[i]; return h > 0 ? Math.max(0.3, h + smooth(12, 110, h) * (19 * vnoise(x / 130, z / 130, 791) + 11 * vnoise(x / 57, z / 57, 793)) + 0.7 * vnoise(x / 45, z / 45, 795) * smooth(1.5, 5, h)) : h; });
  erode(f, 0.009, 4, 4, 0.1, (i) => 0.85 + 1.5 * smooth(-0.25, 0.4, vnoise(f.pos(i % M) / 330, f.pos((i / M) | 0) / 330, 783)));
  ice(f, GLACIERS); return f;
}

export const arctic: Realm = {
  region: { id: 'arctic', name: txt('Arctic'), blurb: txt('Glaciers that end in the sea, drift ice, bare mountains and a few coloured houses.'), seabed: -70, rough: 0.55, shape, quay: [8, 260], sun: [78, 14, 12.6],
    islands: [
      land('Kolnes', -2150, 2550, 700, 60), land('Tørrdal', 250, -4800, 420, 40), land('Breidvik', 2900, 350, 480, 60), land('Selbukta', -3000, 4350, 500, 40),
      isle('Rennholm', -2750, -650, 330, 26, 1.7, 0.5, 0), isle('Kvitvær', 2420, -960, 190, 32, 1.4, 1.1, 0), isle('Lomholmen', -950, -1980, 95, 12, 1.4, 0.2, 0), isle('Terneskjer', 2150, 1700, 50, 8, 1.3, 0.9, 0), isle('Teisten', -4100, 1050, 80, 11, 1.5, 0.3, 0), isle('Brattskjer', 1350, 1580, 60, 9, 1.2, 0.4, 0), isle('Hvalryggen', -3500, 620, 60, 7, 1.8, 0.6, 0), isle('Havskjer', -4400, -1450, 70, 10, 1.5, 0.8, 0),
    ],
    harbours: [['Kolnes Harbour', 'Kolnes', 0.35], ['Tørrdal', 'Tørrdal', 3.1], ['Breidvik', 'Breidvik', 6.2], ['Selbukta', 'Selbukta', 4.6], ['Rennholm', 'Rennholm', 2.7]],
    lights: [['Teisten', 'Teisten', 4.7], ['Havskjer', 'Havskjer', 5], ['Lomholmen', 'Lomholmen', 3.1], ['Brattskjer', 'Brattskjer', 5.5], ['Kvitvær', 'Kvitvær', 4.2, 9]] },
  stead: 'norway', bank: 60, valleys: true, yellow: { 'Kolnes Harbour': [[-1803, 1628], [-1756, 1645], [-1817, 1580]], 'Tørrdal': [[260, -4329], [310, -4326], [188, -4376]], 'Breidvik': [[2855, -306], [2805, -306], [2905, -310]], 'Selbukta': [[-3328, 4377], [-3327, 4427], [-3286, 4302]], 'Rennholm': [[-2505, -108], [-2458, -125], [-2590, -123]] },
  ways: { iala: 'A', fairways: [{ name: 'Kolnes Harbour', pts: [[-1850, 900, 90, 14]], to: 'Kolnes Harbour' }, { name: 'Tørrdal', pts: [[120, -3400, 80, 14]], to: 'Tørrdal' }, { name: 'Breidvik', pts: [[2450, -420, 80, 14]], to: 'Breidvik', quiet: true }, { name: 'Selbukta', pts: [[-4300, 4400, 80, 14]], to: 'Selbukta', quiet: true }, { name: 'Rennholm', pts: [[-2300, -150, 80, 12]], to: 'Rennholm', quiet: true }] },
  ice: { fronts: ARCTIC_FRONTS,
    floes: (x, z) => 0.85 * smooth(-1750, -2700, x) * smooth(1500, 500, z) * smooth(-5600, -4900, x) + 0.4 * near(x, z, 1900) + 0.35 * smooth(-1500, -2600, z) * smooth(1000, 300, Math.abs(x)),
    growlers: (x, z) => 0.6 * near(x, z, 1700) + 0.12 * smooth(-1750, -2700, x) * smooth(1500, 500, z), bergs: (x, z) => 0.75 * near(x, z, 2300),
    aground: [[3180, -1820, 46, 21, 31, 20, 0], [3650, -560, 33, 15, 24, 75, 0], [2050, -1760, 27, 13, 20, 130, 0], [2480, 2560, 26, 12, 21, 40, 0], [2830, 3560, 34, 16, 25, 100, 0], [-3900, -2150, 30, 11, 22, 10, 0]] },
  // Few ships: one with travellers who want to see the ice, the one that brings everything to the settlement, small boats in summer. They keep a lead open.
  traffic: { lanes: {
    sound: [[-13500, 1500], [-6400, 1750], [-5000, 1680], [-3700, 1450, 110], [-2900, 1180, 100], [-1850, 560, 110], [-600, 250], [900, -350], [1300, -800], [700, -1200], [-300, -800], [-900, 100], [-1850, 560, 110], [-2900, 1180, 100], [-3700, 1450, 110], [-5000, 1680], [-6400, 1750], [-13500, 1500]],
    outer: [[-13500, -1200], [-7800, -900], [-6500, 700], [-6700, 3200], [-8600, 6200], [-13500, 9500]],
  }, ships: [['yacht', 0.5, ['sound']], ['coaster', 0.5, ['outer', 'sound']], ['island', 1, ['sound']], ['work', 2.5, ['sound']], ['feeder', 0.5, ['outer']]] },
  // Walls from the glaciers' time go straight down; off the low coast the bottom slopes away slowly.
  bed: (x, z, s, h) => { const w = 14 + 40 * smooth(-0.2, 0.6, vnoise(x / 420, z / 420, 861)) * smooth(1500, -2500, x); return moat(ARCTIC_FRONTS, x, z, h, Math.max(h, -(0.35 + 0.1 * Math.min(s, w) + 1.1 * Math.max(0, s - w)), -58 - 12 * vnoise(x / 520, z / 520, 863))); },
  strips: [strip('Kolnes', -2650, 2600, 70, 26.1, 0.0012, 1), strip('Nordsletta', -2300, -1850, 90, 6.4, 0.0035, -1)], course: course(-300, 100, 95), tight: true, cold: true, dark: -13, weathers: ['whiteout'], cycle: ['fair', 'light', 'fresh', 'fair', 'squall', 'light', 'fair', 'fresh', 'light', 'gale', 'fair', 'whiteout'],
  cover: ({ h, slope, a, b }) => { const snow = smooth(150, 330, h + 90 * a + 60 * b) * smooth(1.15, 0.7, slope); return { kind: snow > 0.5 ? 'snow' : slope > 0.55 || h > 130 ? 'rock' : 'grass', wood: 0 }; },
};
