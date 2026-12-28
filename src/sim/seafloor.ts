import { Grid, type Line, clamp, fbm, lerp, shoreDistance, smooth, toLine, vnoise } from './landform.ts';
import { each } from './realms.ts';
import { schleiWay } from './schlei.ts';
import type { Fairway, Waterways } from './seamarks.ts';
import type { RegionId } from './world.ts';

/** Adding a waterway to a region takes one entry here: it is dredged, marked, lit and drawn on the chart from these numbers. */
export const WATERWAYS: Record<RegionId, Waterways> = {
  // The real channel, with its own buoys (schlei.ts).
  schlei: { iala: 'A', get fairways() { return schleiWay(); } },
  sweden: { iala: 'A', fairways: [
    { name: 'Fyrskärsleden', pts: [[4850, -760, 130, 15], [4250, -740, 125, 14], [3300, -690, 115, 13], [2560, -640, 105, 13], [2000, -640, 105, 13], [1520, -560, 120, 14]] },
    { name: 'Norra leden', pts: [[-820, -4850, 130, 15], [-780, -4200, 120, 14], [-930, -3450, 105, 13], [-760, -2650, 100, 12], [-420, -2050, 100, 12], [-280, -1500, 120, 14]] },
    { name: 'Utöleden', pts: [[-1150, 4850, 130, 15], [-960, 4150, 115, 14], [-700, 3520, 100, 13], [-150, 3260, 95, 12], [330, 2750, 95, 12], [420, 2150, 95, 12], [260, 1520, 110, 13]] },
    { name: 'Sista Skärsleden', pts: [[-4850, 980, 130, 15], [-4200, 900, 110, 13], [-3350, 1060, 95, 12], [-2550, 1330, 90, 11], [-1850, 1180, 85, 11], [-1250, 1010, 100, 13]] },
    { name: 'Norrösundet', pts: [[2150, -4850, 120, 14], [2000, -4000, 100, 12], [1720, -3150, 80, 10], [1260, -2560, 62, 9], [960, -2150, 75, 10], [640, -1500, 100, 12]] },
    { name: 'Rödkobbsleden', pts: [[1650, 4850, 120, 14], [1760, 3950, 95, 12], [1960, 3150, 80, 10], [2080, 2500, 75, 10], [2020, 1800, 75, 10], [1560, 1280, 90, 11], [1330, 900, 100, 12]] },
    { name: 'Storholmen', pts: [[1010, -880, 80, 10]], to: 'Storholmen' },
    { name: 'Svartö', pts: [[-380, 1460, 80, 10]], to: 'Svartö Brygga' },
    { name: 'Långö', pts: [[2020, 1780, 75, 9]], to: 'Långö Hamn' },
    { name: 'Vindö', pts: [[-1330, -850, 90, 11], [-1900, -960, 80, 10], [-2350, -1080, 75, 9]], to: 'Vindö' },
    { name: 'Hemön', pts: [[-1230, 200, 75, 10]], to: 'Hemön Marina' },
  ] },
  denmark: { iala: 'A', fairways: [
    { name: 'Halmø Løb', pts: [[-2380, -4850, 120, 10], [-2060, -4300, 95, 9.5], [-1560, -3660, 80, 9], [-600, -3560, 80, 9], [260, -3480, 80, 9], [820, -3080, 75, 8.5], [930, -2600, 65, 8.5], [700, -2000, 80, 9], [470, -1520, 100, 11]] },
    { name: 'Klintø Rende', pts: [[2550, -4850, 120, 11], [2060, -4250, 95, 10], [1840, -3300, 85, 9], [2000, -2500, 80, 9], [1900, -1800, 85, 9.5], [1360, -1040, 100, 11]] },
    { name: 'Stenrev Dyb', pts: [[2150, 4850, 120, 11], [2380, 4150, 95, 10], [2840, 3500, 80, 9], [2990, 2700, 80, 9], [2720, 2050, 80, 9], [2050, 1500, 90, 10], [1330, 1000, 100, 11]] },
    { name: 'Rågeø Løb', pts: [[-2330, 4850, 120, 10], [-2450, 4100, 95, 9.5], [-2560, 3300, 80, 9], [-2430, 2750, 75, 8.5], [-2080, 2250, 80, 9], [-1650, 1650, 90, 10], [-1180, 1180, 100, 11]] },
    { name: 'Vesterfjord', pts: [[-1400, 620, 90, 10], [-1950, 880, 75, 8.5], [-2650, 1010, 65, 8], [-3300, 880, 60, 8], [-3900, 760, 70, 8], [-4600, 930, 80, 8]] },
    { name: 'Møllehavn', pts: [[-1450, -760, 85, 10], [-2000, -850, 70, 8.5]], to: 'Møllehavn' },
    { name: 'Klintehavn', pts: [[1490, 130, 85, 10], [2150, 160, 75, 9], [2800, -60, 65, 8.5]], to: 'Klintehavn' },
    { name: 'Lærkevig', pts: [[330, 1480, 85, 10], [400, 2100, 70, 8.5], [300, 2700, 65, 8.5]], to: 'Lærkevig' },
    { name: 'Fjordby', pts: [[-1960, 2080, 75, 8.5]], to: 'Fjordby' },
    { name: 'Østerhavn', pts: [[2990, 2560, 75, 9], [3550, 2580, 70, 8.5]], to: 'Østerhavn' },
  ] },
  caribbean: { iala: 'B', fairways: [
    { name: 'Sugar Loaf Channel', pts: [[-2650, -4850, 130, 18], [-1500, -3950, 110, 16], [-450, -3720, 90, 12], [150, -3150, 75, 10], [330, -2350, 85, 12], [310, -1510, 110, 16]] },
    { name: 'Palmiste Passage', pts: [[1780, -4850, 110, 14], [1700, -4200, 80, 10], [1620, -3560, 70, 9], [1460, -2950, 75, 9], [1130, -2300, 90, 12], [820, -1500, 110, 16]] },
    { name: 'Booby Passage', pts: [[4850, 260, 120, 14], [4150, 170, 85, 10], [3450, 40, 75, 9], [2750, 130, 80, 10], [2150, 160, 95, 12], [1520, 60, 110, 16]] },
    { name: 'Candela Passage', pts: [[1300, 4850, 110, 14], [1420, 4150, 80, 10], [1700, 3520, 65, 9], [1740, 2900, 62, 8.5], [1690, 2300, 65, 9], [1390, 1750, 80, 11], [1080, 1330, 100, 15]] },
    { name: 'The Cut', pts: [[530, 1500, 85, 12], [430, 2050, 65, 9], [440, 2650, 60, 8.5], [660, 3200, 62, 8.5], [700, 3750, 70, 9], [420, 4120, 80, 10]] },
    { name: 'Conch Cay', pts: [[-60, 4600, 100, 12]], to: 'Conch Cay' },
    { name: 'Elmo Town', pts: [[-1360, -400, 85, 12]], to: 'Elmo Town' },
    { name: 'Frigate Bay', pts: [[1480, -930, 90, 12]], to: 'Frigate Bay' },
    { name: 'Port Candela', pts: [[1320, 1450, 85, 12]], to: 'Port Candela' },
    { name: 'Vauclair', pts: [[-1420, 2900, 100, 14]], to: 'Vauclair' },
  ], cardinals: [['north', 1860, -480]] },
  norway: { iala: 'A', fairways: [
    { name: 'Gåsøysundet', pts: [[-3500, 1080, 110, 18], [-2500, 1020, 95, 16], [-1700, 1010, 110, 18]] },
    { name: 'Fjordbotn', pts: [[120, -4150, 70, 14]], to: 'Fjordbotn' },
    { name: 'Øyrdal', pts: [[3050, 4540, 70, 12]], to: 'Øyrdal' },
    { name: 'Nesvik', pts: [[1520, -20, 90, 14]], to: 'Nesvik', quiet: true },
    { name: 'Storøy Brygge', pts: [[-1200, -900, 80, 14]], to: 'Storøy Brygge', quiet: true },
    { name: 'Langøyvåg', pts: [[-2500, 1100, 80, 14]], to: 'Langøyvåg', quiet: true },
  ], cardinals: [['east', -1600, 640], ['north', -4600, 1410], ['south', 1950, -690]] },
  mediterranean: { iala: 'A', fairways: [
    { name: 'Port Valère', pts: [[560, -1950, 80, 12]], to: 'Port Valère' },
    { name: 'Porto Pinedda', pts: [[3230, -1950, 80, 12]], to: 'Porto Pinedda' },
    { name: 'Aspros', pts: [[-2350, 2150, 90, 14]], to: 'Aspros', quiet: true },
    { name: 'Karavos', pts: [[2350, 850, 80, 12]], to: 'Karavos', quiet: true },
    { name: 'Lykanthos', pts: [[1330, 3150, 80, 12]], to: 'Lykanthos', quiet: true },
  ], cardinals: [['south', -350, -1650], ['north', -2790, -170], ['east', 4560, 520], ['east', 2530, 3700], ['west', 4110, -1080]] },
  ...each('ways'),
};
interface Quay { name: string; x: number; z: number; dir: number }
/** Centrelines including their ends at the quays. */
export const routes = (id: RegionId, quays: Quay[]) => WATERWAYS[id].fairways.map((f) => { const h = quays.find((q) => q.name === f.to); return h ? [...f.pts, ...([[185, 62], [60, 42]] as const).map(([o, w]): Fairway['pts'][0] => [h.x + Math.sin(h.dir) * o, h.z - Math.cos(h.dir) * o, w, 8])] : f.pts; });
/** Room off each quay to turn and to moor in a row. */
export const basins = (quays: Quay[]) => quays.map((h) => { const ux = Math.sin(h.dir), uz = -Math.cos(h.dir), at = (o: number, t: number): Line[0] => [h.x + ux * o + uz * t, h.z + uz * o - ux * t, 62, 8]; return [at(120, -90), at(120, 90)]; });

const out = { d: 0, v: 0 };
/** Metres from a point to the edge of the nearest fairway; negative inside it. */
export function fairwayGap(id: RegionId, x: number, z: number): number { let d = 1e9; for (const f of WATERWAYS[id].fairways) d = Math.min(d, toLine(f.pts as Line, x, z, out).d); return d; }

/** What a cell of the bed knows: place, distance to the shore, height so far, distance to the nearest fairway, 0 in the racing area to 1 outside it, and the region's broad swell. */
export type Bed = (x: number, z: number, s: number, h: number, c: number, open: number, big: number) => number;
/** Noise so wide that an 80 m raster holds it. */
const BROAD: Partial<Record<RegionId, (x: number, z: number) => number>> = { sweden: (x, z) => fbm(x, z, 1500, 501, 2), denmark: (x, z) => fbm(x, z, 1100, 521, 2), mediterranean: (x, z) => fbm(x, z, 620, 583, 2), ...each('broad') };
const BEDS: Partial<Record<RegionId, Bed>> = {
  // Ice-worn rock: long backs that run north-west, flat on top, with sudden drops into clay-filled deeps between them.
  sweden: (x, z, s, _h, c, open, big) => {
    const u = x * 0.8 + z * 0.6, v = z * 0.8 - x * 0.6, far = Math.max(Math.abs(x), Math.abs(z)), sea = smooth(4100, 4950, far);
    const q = 0.95 * (0.62 * vnoise(u / 430, v / 170, 503) + 0.42 * vnoise(u / 165, v / 74, 505)) + 0.45 * big + 0.5 * smooth(420, 30, s) + 0.36 * smooth(520, 90, c) - 0.31 - 1.1 * sea - 1.6 * (1 - open);
    const top = clamp(3.4 - 3 * q + 1.3 * vnoise(x / 62, z / 62, 507), 1.15, 4.4), deep = 13 + 6.5 * big + 3 * vnoise(x / 210, z / 210, 509) + 15 * sea + 6 * (1 - open);
    return -Math.min(0.5 + 0.2 * s, lerp(deep, top, smooth(-0.07, 0.09, q)));
  },
  // Sand on the move: broad banks with gentle sides, ribbed by the waves, that end where the open sea begins to the north and south.
  denmark: (x, z, s, h, c, open, big) => {
    const q = 0.75 * big + 0.4 * vnoise(x / 330, z / 330, 523) + 0.36 * smooth(560, 60, c) + 0.32 * smooth(700, 120, s) - 0.22 - 1.5 * (1 - open) - 1.2 * smooth(4350, 4900, Math.abs(z)) * smooth(120, 500, s);
    const top = clamp(3.2 - 2.4 * q + 0.7 * vnoise(x / 230 + z / 400, z / 46 - x / 90, 525) + 0.6 * vnoise(x / 120, z / 120, 527), 0.8, 4.2), k = smooth(-0.24, 0.16, q);
    return Math.max(h, k > 0 ? lerp(Math.min(h, -9), -Math.min(top, 0.5 + 0.02 * s), k) : -1e9);
  },
  // The flats and reefs come with the islands (shores.ts); here only sand waves and heads on the banks.
  caribbean: (x, z, s, h) => (h > -6 && s > 60 ? clamp(h + 0.45 * vnoise(x / 95, z / 95, 541), -8, Math.max(h, -1.2)) : h),
  // Walls that go straight down from a ledge a few boat lengths wide; deltas stay as the rivers left them.
  norway: (x, z, s, h) => { const w = 9 + 24 * smooth(-0.3, 0.7, vnoise(x / 260, z / 260, 561)); return Math.max(h, -(0.35 + 0.11 * Math.min(s, w) + 1.55 * Math.max(0, s - w)), -76 - 14 * vnoise(x / 520, z / 520, 563)); },
  // A shelf of rock and seagrass, a step, then the blue; here and there a rocky bank off a headland.
  mediterranean: (x, z, s, h, _c, open, big) => {
    const w = 55 + 45 * vnoise(x / 420, z / 420, 581), bank = smooth(0.52, 0.72, big + 0.2 * smooth(700, 200, s)) * open;
    return Math.max(h, -(0.4 + 0.075 * Math.min(s, w) + 0.3 * Math.max(0, s - w)), lerp(-60, -4 - 3 * vnoise(x / 70, z / 70, 585), bank));
  },
  ...each('bed'),
};

/** Give the bed its shape and return the distance to the shore. `top` adds the land that the grid does not hold. */
export function shapeBed(id: RegionId, g: Grid, top: (h: Float32Array) => void): Float32Array {
  const { n, h, cell, half } = g, all = h.slice(); top(all); const s = shoreDistance({ n, h: all, cell }), bed = BEDS[id];
  // Distance to the fairways is smooth, an 80 m raster is enough.
  const wide = (f: (x: number, z: number) => number) => new Grid(n / 4, half).each(f).up().up().h, c = wide((x, z) => fairwayGap(id, x, z)), big = wide(BROAD[id] ?? (() => 0));
  g.each((x, z, i) => (h[i] > 0 ? h[i] : s[i] >= 0 || !bed ? Math.min(h[i], -0.6) : bed(x, z, -s[i], h[i], c[i], smooth(1500, 1760, Math.sqrt(x * x + z * z)), big[i]))); return s;
}

/** Cut the fairways into the bed, with banks `bank` metres wide. Land stays land, and beaches keep their slope. */
export function dredge(g: Grid, lines: Line[], bank: number, s: Float32Array) {
  const { n, h, cell, half } = g, at = (v: number) => clamp(Math.floor((v + half) / cell), 0, n - 1);
  for (const l of lines) for (let q = 1; q < l.length; q++) {
    const a = l[q - 1], b = l[q], seg: Line = [a, b], R = Math.max(a[2], b[2]) + bank, i0 = at(Math.min(a[0], b[0]) - R), i1 = at(Math.max(a[0], b[0]) + R), j0 = at(Math.min(a[1], b[1]) - R), j1 = at(Math.max(a[1], b[1]) + R);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * n + i; if (h[k] > 0) continue; const x = g.pos(i), z = g.pos(j); toLine(seg, x, z, out); if (out.d > bank) continue;
      const want = Math.max(-out.v - 0.5 - 0.5 * vnoise(x / 80, z / 80, 591), h[k] < -5 ? -99 : -0.4 + 0.45 * s[k]); if (h[k] > want) h[k] = lerp(h[k], want, smooth(bank, 4, out.d));
    }
  }
}
