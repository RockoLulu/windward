import { txt } from '../ui/lang.ts';
import { AIRSTRIPS, broken, level, levelled, type Airstrip } from './airstrips.ts';
import { layDesert } from './desertLand.ts';
import { laid, madeOf } from './dunes.ts';
import { EARTH } from './earth.ts';
import { digHarbour, Grid, type Sample, vnoise as dots } from './landform.ts';
import { clamp, lerp, mulberry, smooth, vnoise } from './math.ts';
import { WATERWAYS, basins, dredge, routes, shapeBed } from './seafloor.ts';
import { isle as I, land as L, type Realm } from './realm.ts';
import { REALMS, each, type RealmId } from './realms.ts';
import { layBuoys, type Fairway, type Seamark } from './seamarks.ts';
import { HALF_X as SCHLEI_X, HALF_Z as SCHLEI_Z, NAMES, QUAYS, arenaOf, ground as coverMap, layCover, moleHeight, places, schleiBerth, schleiGrid } from './schlei.ts';
import { townHeight } from './schleswig.ts';
import { SHORES } from './shores.ts';

/** Cruising grounds. Fixed seeds, so every player and every session shares the same charts. */
export interface Island {
  name: string;
  x: number; z: number; r: number; h: number;
  /** Aspect ratio and orientation of the ellipse. */
  asp: number; rot: number;
  seed: number;
  trees: number;
  kind: 'island' | 'skerry';
  /** Part of the region's land grid: the circle only says where the name belongs. */
  land?: true;
}
export interface Harbour { name: string; x: number; z: number; /** Bearing the jetty points, from shore out to sea. */ dir: number }
/** Where the i-th boat of a cruise starts: 110 m off the quay, side by side with the others, to either hand in turn. */
export function berth(h: Harbour, i: number, draught = 0): { x: number; z: number; dir: number } { if (REGION.id === 'schlei') return schleiBerth(h, i, draught, terrainHeight); const s = (i % 2 ? 22 : -22) * Math.ceil(i / 2), out = REGION.id === 'denmark' || REGION.id === 'mediterranean' ? 150 : 110 /* outside the breakwaters */; return { x: h.x + Math.sin(h.dir) * out - Math.cos(h.dir) * s, z: h.z - Math.cos(h.dir) * out - Math.sin(h.dir) * s, dir: h.dir }; }
export interface Lighthouse { name: string; x: number; z: number }
export interface Treasure { id: number; x: number; z: number; value: number }

export const WORLD_HALF = 5120;
/** Half the width and height of the region being sailed; all but the Schlei are squares. */
export let HALF_X = WORLD_HALF, HALF_Z = WORLD_HALF;
/** Middle of the water for racing and showing boats, which can depend on the boat. */
export const arena = (draught: number, flies: boolean): { x: number; z: number } => (REGION.id === 'schlei' ? arenaOf(draught, flies) : { x: 0, z: 0 });
/** Depth where nothing else says otherwise. */
let SEABED = -32;

function islandHeight(i: Island, x: number, z: number): number {
  const dx = x - i.x, dz = z - i.z;
  const reach = i.r * i.asp * 1.5 + 260;
  if (dx > reach || dx < -reach || dz > reach || dz < -reach) return SEABED;
  const c = Math.cos(i.rot), s = Math.sin(i.rot);
  const u = (dx * c + dz * s) / i.asp, v = -dx * s + dz * c;
  const f = 2.2 / i.r;
  const n = vnoise(dx * f, dz * f, i.seed) * 0.24 + vnoise(dx * f * 2.7, dz * f * 2.7, i.seed + 1) * 0.1 + vnoise(dx * f * 7, dz * f * 7, i.seed + 2) * 0.03;
  const d = Math.hypot(u, v) / i.r + n;
  if (d >= 1) return Math.max(SEABED, -(d - 1) * i.r * (i.r < 90 ? 0.35 : 0.14));
  const t = 1 - d;
  const ridge = 0.72 + 0.42 * vnoise(dx * f * 3.3, dz * f * 3.3, i.seed + 3) + 0.16 * vnoise(dx * f * 9, dz * f * 9, i.seed + 4);
  // A short beach/rock shelf, then the hill.
  return Math.min(t * i.r * 0.12, 1.6) + i.h * Math.pow(smooth(0.02, 1.0, t), 1.05) * ridge * 1.5;
}

const at: Sample = { h: 0, gx: 0, gz: 0 };
/** Height of the land grid with the ledges and knolls its raster is too coarse for. Same sum as LAND_GLSL. */
function gridHeight(g: Grid, x: number, z: number): number {
  const { h, gx, gz } = g.at(x, z, at); if (h < -3) return h;
  if (g.made) { const m = madeOf(g, x, z), s = Math.sqrt(gx * gx + gz * gz), calm = broken(AIRFIELDS, x, z); return h + laid(x, z, h, m, s, calm) + (m < 0 ? REGION.rough * -m * calm * (0.12 + Math.min(1.4, s)) * smooth(-3, 3, h) * (5 * dots(x / 43, z / 43, 1) + 2.3 * dots(x / 17, z / 17, 2) + 0.9 * dots(x / 6.7, z / 6.7, 3)) : 0); }
  return h + REGION.rough * broken(AIRFIELDS, x, z) * (0.12 + Math.min(1.4, Math.sqrt(gx * gx + gz * gz))) * smooth(-3, 3, h) * (5 * dots(x / 43, z / 43, 1) + 2.3 * dots(x / 17, z / 17, 2) + 0.9 * dots(x / 6.7, z / 6.7, 3));
}

/** Land past the region's edge ends in the sea: from where on, and where it is over, towards west, east, north and south. */
export interface Rim { from: [number, number, number, number]; to: [number, number, number, number]; /** Height of the sea bed out there. */ bed: number }
export let RIM: Rim | null = null;
function rimOf(g: Grid, id: RegionId, bed: number): Rim { const p = EARTH[id], half = [p.half[0], p.half[0], p.half[1], p.half[1]], far = [g.half, g.half, g.halfZ, g.halfZ]; return { from: [...'wens'].map((s, i) => (p.open.includes(s) ? Math.min(half[i] + 260, far[i]) : far[i])) as Rim['from'], to: p.land, bed }; }
/** Share of the land's height that is left at a place, 1 in the region itself. The same sum is in RIM_GLSL. */
function ending(r: Rim, x: number, z: number): number {
  const [w, e, n, s] = r.from; if (x > -w && x < e && z > -n && z < s) return 1; const o = 240 * dots(x / 1700, z / 1700, 21) + 110 * dots(x / 410, z / 410, 22), t = r.to;
  return smooth(t[0] + o, w, -x) * smooth(t[1] + o, e, x) * smooth(t[2] + o, n, -z) * smooth(t[3] + o, s, z);
}
export const RIM_GLSL = /* glsl */ `uniform vec4 uRimA, uRimB; uniform float uRimY;
float ending(vec2 p) {
  vec4 q = vec4(-p.x, p.x, -p.y, p.y); if (all(lessThan(q, uRimA))) return 1.0; float o = 240.0 * dots(p / 1700.0, 21.0) + 110.0 * dots(p / 410.0, 22.0);
  vec4 k = clamp((q - uRimB - o) / (uRimA - uRimB - o), 0.0, 1.0); k = k * k * (3.0 - 2.0 * k); return k.x * k.y * k.z * k.w;
}`;

/** Terrain elevation in metres relative to mean sea level (negative = depth). */
export function terrainHeight(x: number, z: number): number {
  let h = LAND ? gridHeight(LAND, x, z) : SEABED;
  if (RIM) { const k = ending(RIM, x, z); if (k < 1) h = lerp(RIM.bed, h, k); }
  for (const i of HUMPS) {
    const v = islandHeight(i, x, z);
    if (v > h) h = v;
  }
  if (!LAND) h = levelled(AIRFIELDS, x, z, h);
  // Rock runs on below the water for a few metres, then the bed takes over.
  if (BED && h < 0) h = lerp(h, BED.at(x, z, at).h, smooth(0, -2.6, h) * smooth(WORLD_HALF, WORLD_HALF - 60, Math.max(Math.abs(x), Math.abs(z))));
  if (REGION.id === 'schlei') { const m = moleHeight(x, z); if (m > h) h = m; h = townHeight(x, z, h); }
  return h;
}

function shorePoint(name: string, bearing: number, elev: number): { x: number; z: number } {
  const i = ISLANDS.find((k) => k.name === name)!;
  const ux = Math.sin(bearing), uz = -Math.cos(bearing);
  for (let d = i.r * i.asp * 1.6; d > 0; d -= 2) {
    const x = i.x + ux * d, z = i.z + uz * d;
    if (terrainHeight(x, z) >= elev) return { x, z };
  }
  return { x: i.x, z: i.z };
}

export type RegionId = 'sweden' | 'norway' | 'denmark' | 'caribbean' | 'mediterranean' | 'schlei' | RealmId;
export interface Region {
  id: RegionId; name: string; blurb: string;
  /** Usual depth of open water, metres, negative. */
  seabed: number;
  /** Open water within ~1.3 km of the origin is kept clear for racing, in every region. */
  islands: Island[];
  /** Mainland and everything else that is no ellipse. */
  shape?: () => Grid;
  /** How broken the ground of the land grid is between its points. */
  rough: number;
  /** Depth dug off the quays, and how far out it takes to reach water that deep anyway. */
  quay?: [depth: number, reach: number];
  /** Latitude, declination of the sun and time of local noon, degrees and hours. */
  sun?: [lat: number, dec: number, noon: number];
  /** Name, island, bearing from its middle; the first harbour is where newcomers start. */
  harbours: [name: string, island: string, bearing: number][];
  lights: [name: string, island: string, bearing: number, elev?: number][];
}
export const REGIONS: Record<RegionId, Region> = {
  sweden: {
    id: 'sweden', name: txt('Swedish skärgård'), blurb: txt('Smooth granite, pines and red cottages.'), seabed: -32, rough: 0,
    islands: [
      I('Hemön', -2050, 300, 520, 62, 1.5, 0.4),
      I('Björkö', -1500, -2050, 430, 48, 1.3, -0.5),
      I('Storholmen', 1750, -1650, 560, 95, 1.2, 0.9),
      I('Ljungskär', 2450, 350, 330, 34, 1.8, 1.2, 0.5),
      I('Kråkan', 1300, 1950, 380, 55, 1.4, -0.9),
      I('Norrö', 250, -3050, 470, 70, 1.7, 0.1),
      I('Svartö', -900, 2450, 500, 78, 1.3, 0.7),
      I('Vindö', -3600, -1300, 600, 110, 1.4, -0.2),
      I('Yttre Vindö', -3650, 2050, 360, 40, 1.6, 0.9, 0.4),
      I('Fårholmen', 3500, -2900, 450, 58, 1.2, 0.3),
      I('Långö', 3350, 2350, 520, 64, 2.1, -0.6),
      I('Utö', 450, 4050, 420, 46, 1.8, 0.2, 0.6),
      I('Gråskär', 1650, -350, 48, 7, 1.5, 0.3, 0),
      I('Tärnan', -700, -1550, 42, 5, 1.2, 1.0, 0),
      I('Måsen', 700, 1450, 50, 6, 1.6, 0.6, 0),
      I('Alkobben', -1500, 1500, 60, 9, 1.3, 0.2, 0),
      I('Fyrskär', 4350, -400, 75, 14, 1.2, 0.5, 0),
      I('Svarta Högar', -200, -4250, 65, 11, 1.4, 1.1, 0),
      I('Sista Skär', -4500, 350, 70, 12, 1.3, 0, 0),
      I('Rödkobb', 2500, 3600, 55, 8, 1.1, 0, 0),
    ],
    harbours: [['Hemön Marina', 'Hemön', 1.45], ['Storholmen', 'Storholmen', 3.9], ['Svartö Brygga', 'Svartö', 0.5], ['Långö Hamn', 'Långö', 5.2], ['Vindö', 'Vindö', 1.7]],
    lights: [['Fyrskär Light', 'Fyrskär', 1.2, 8], ['Svarta Högar Light', 'Svarta Högar', 0, 6], ['Sista Skär Light', 'Sista Skär', 4.7, 7], ['Rödkobb Light', 'Rödkobb', 2.4, 4.5], ['Gråskär Light', 'Gråskär', 1.0, 4]],
  },
  norway: {
    id: 'norway', name: txt('Norwegian fjords'), blurb: txt('Sheer walls, waterfalls and snow above deep, dark water.'), seabed: -90, rough: 1.5, shape: SHORES.norway, quay: [9, 150], sun: [62, 17, 13.4],
    islands: [
      L('Storøya', -2900, -1250, 1150, 640), L('Langøya', -2700, 1950, 1150, 520), L('Nesdalen', 2450, 480, 700, 60), L('Kvithornet', 2650, -2700, 900, 1100, 0.5), L('Høgenibba', -1600, -4300, 900, 760), L('Skardnuten', 700, 2900, 900, 900, 0.6), L('Blåtinden', 4300, 2900, 800, 1050, 0.4), L('Fjordbotn', 380, -5050, 500, 30), L('Øyrdal', 3900, 4850, 560, 20), L('Raudberget', 3900, -2700, 800, 980, 0.4), L('Ytterlia', -2700, 4300, 900, 480),
      I('Gåsøya', -2550, 420, 135, 24, 1.5, 1.2, 0.7), I('Litleholmen', -1750, 640, 60, 9, 1.4, 0.4, 0), I('Skarvholmen', -4050, 900, 75, 14, 1.3, 0.9, 0), I('Ytreskjeret', -4750, -500, 60, 8, 1.6, 0.3, 0), I('Kobbeskjer', -4600, 1550, 55, 6, 1.4, 1.1, 0), I('Terneholmen', 1950, -820, 52, 7, 1.3, 0.2, 0), I('Notholmen', -1300, 2150, 50, 8, 1.2, 0.8, 0),
    ],
    harbours: [['Nesvik', 'Nesdalen', 5.2], ['Storøy Brygge', 'Storøya', 1.75], ['Langøyvåg', 'Langøya', 0.25], ['Fjordbotn', 'Fjordbotn', 3.3], ['Øyrdal', 'Øyrdal', 5.25]],
    lights: [['Skarvholmen Fyr', 'Skarvholmen', 4.9, 8], ['Ytreskjeret Fyr', 'Ytreskjeret', 4.4, 5], ['Litleholmen Fyr', 'Litleholmen', 1, 5], ['Terneholmen Fyr', 'Terneholmen', 5.4, 4], ['Ytterlia Fyr', 'Ytterlia', 5.9, 9]],
  },
  denmark: {
    id: 'denmark', name: txt('Danish coast'), blurb: txt('Low green fields, dunes, chalk cliffs and thatched roofs.'), seabed: -16, rough: 0.14, shape: SHORES.denmark, quay: [5.5, 420], sun: [56, 19, 13.2],
    islands: [
      L('Vesterland', -3700, -1100, 1100, 26, 0.4), L('Klintø', 3500, -1300, 1000, 95, 0.5), L('Lærkeholm', 200, 3650, 900, 24, 0.4), L('Sandodden', -1500, -3000, 500, 7, 0), L('Fjordland', -3900, 2300, 1000, 24, 0.4), L('Østerland', 5100, 3200, 900, 24, 0.4), L('Nørreø', 2300, -5950, 900, 20, 0.4), L('Hedenæs', -4100, -4500, 700, 24, 0.4), L('Søndermark', 4600, 5900, 900, 24, 0.4),
      I('Sælsand', 1650, -2250, 48, 1.6, 1.8, 0.9, 0), I('Rågeø', -1750, 2650, 150, 7, 1.7, 0.5, 0.3), I('Tangholm', 2350, 2850, 85, 3, 1.9, 2.4, 0), I('Mågeflak', 1500, -3900, 60, 2, 2, 0.3, 0), I('Halmø', -900, -4300, 190, 9, 1.6, 1.9, 0.4), I('Stenrev', 2900, 4300, 45, 2.2, 1.5, 0.2, 0),
    ],
    harbours: [['Møllehavn', 'Vesterland', 1.72], ['Klintehavn', 'Klintø', 3.6], ['Lærkevig', 'Lærkeholm', 0.1], ['Fjordby', 'Fjordland', 1.35], ['Østerhavn', 'Østerland', 5.1]],
    lights: [['Klintø Fyr', 'Klintø', 5.35, 74], ['Sandodden Fyr', 'Sandodden', 1.3, 1.8], ['Rågeø Fyr', 'Rågeø', 2.2, 3], ['Tangholm Fyr', 'Tangholm', 0.6, 1.5], ['Hedenæs Fyr', 'Hedenæs', 1.7, 5]],
  },
  caribbean: {
    id: 'caribbean', name: txt('Caribbean'), blurb: txt('Palms, white sand and turquoise water over coral.'), seabed: -45, rough: 0.8, shape: SHORES.caribbean, quay: [6.5, 640], sun: [15, -6, 12.2],
    islands: [
      L('Saint Elmo', -3700, -100, 1500, 700), L('Morne Vauclair', -2950, 1150, 800, 420), L('Frigate Island', 3300, -2600, 1200, 420), L('Isla Candela', 3400, 2800, 1300, 610), L('Grand Palmiste', 0, -5600, 1100, 480), L('Anse Marron', -4600, 1500, 800, 300),
      L('Sandy Cay', -250, 2520, 260, 3, 0.4), L('Pelican Cay', 1120, 2650, 240, 3, 0.4), L('Turtle Cay', -700, -2600, 260, 3, 0.4), L('Conch Cay', 60, 3560, 200, 3, 0.4), L('Little Palmiste', 1100, -3530, 200, 3, 0.4),
      I('Booby Rock', 1850, -350, 46, 17, 1.3, 0.6, 0), I('The Sisters', -1750, 2150, 52, 24, 1.2, 1.7, 0.2), I('Iguana Rock', 2200, 1500, 70, 19, 1.5, 2.3, 0.4), I('Sugar Loaf', -1900, -2900, 90, 48, 1.2, 0.4, 0.6), I('Wreck Shoal', 250, -3650, 40, 1.4, 1.7, 0.4, 0),
    ],
    harbours: [['Elmo Town', 'Saint Elmo', 1.45], ['Frigate Bay', 'Frigate Island', 3.95], ['Port Candela', 'Isla Candela', 5.3], ['Vauclair', 'Morne Vauclair', 2.5], ['Conch Cay', 'Conch Cay', 3.2]],
    lights: [['Booby Rock Light', 'Booby Rock', 1, 9], ['Sandy Cay Light', 'Sandy Cay', 4.6, 1.4], ['Turtle Cay Light', 'Turtle Cay', 1.5, 1.4], ['Pointe Vauclair Light', 'Morne Vauclair', 1.7, 9], ['Iguana Rock Light', 'Iguana Rock', 5, 8]],
  },
  mediterranean: {
    id: 'mediterranean', name: txt('Mediterranean'), blurb: txt('White villages, olive terraces and pale cliffs in deep blue.'), seabed: -60, rough: 1.2, shape: SHORES.mediterranean, quay: [8, 260], sun: [38, 18, 13.3],
    islands: [
      L('Aspros', -3050, 3400, 700, 240, 0.4), L('Nea Fotia', -3170, 2440, 260, 34, 0), L('Thirasos', -3300, 1330, 460, 150, 0.2), L('Karavos', 3150, 700, 1000, 330, 0.5), L('Lykanthos', 1250, 3750, 600, 190, 0.5), L('Cap Valère', 150, -3000, 900, 430, 0.6), L('Cala Serrana', -1500, -2900, 700, 420, 0.6), L('Monte Averno', -3600, -3500, 1000, 520, 0.4), L('Pinedda', 2650, -3400, 800, 480, 0.6), L('Sant Orso', 5300, 3300, 800, 420, 0.4), L('Isola Grana', -5700, 100, 600, 260, 0.3),
      I('Glaros', 1750, 1900, 70, 22, 1.4, 0.4, 0), I('Mikros Glaros', 2050, 2150, 45, 12, 1.2, 1.4, 0), I('Les Aiguilles', -350, -1780, 40, 26, 1.2, 0.7, 0), I('Scoglio Nero', -1500, 2500, 50, 13, 1.5, 2.1, 0), I('Formica', 4300, -1100, 60, 14, 1.3, 0.9, 0),
    ],
    harbours: [['Port Valère', 'Cap Valère', 2.75], ['Aspros', 'Aspros', 0.55], ['Karavos', 'Karavos', 4.5], ['Lykanthos', 'Lykanthos', 0.2], ['Porto Pinedda', 'Pinedda', 2.7]],
    lights: [['Glaros Light', 'Glaros', 1, 10], ['Scoglio Nero Light', 'Scoglio Nero', 1.2, 6], ['Cap Valère Light', 'Cap Valère', 3.6, 22], ['Karavos Light', 'Karavos', 3.2, 12], ['Formica Light', 'Formica', 4, 7]],
  },
  // A real place at its true size; schlei.ts has its shape and says where things are.
  schlei: {
    id: 'schlei', name: txt('Schlei'), blurb: txt('The real one, from Schleswig to the Baltic: 42 km of narrows, broads and bridges.'), seabed: -14, rough: 0.12, shape: schleiGrid, sun: [54.6, 19, 13.4],
    islands: NAMES.map(([n, x, z, r]) => L(n, x, z, r, 20, 0.4)), harbours: QUAYS.map(([n, , , dir]) => [n, n, (dir * Math.PI) / 180]), lights: [],
  },
  // These have a file each.
  ...each('region'),
};
export const REGION_IDS = Object.keys(REGIONS) as RegionId[];

/** The region being sailed. These bindings change with `setRegion`; do not keep copies across a session. */
export let REGION: Region = REGIONS.sweden;
export let ISLANDS: Island[] = [], HARBOURS: Harbour[] = [], LIGHTHOUSES: Lighthouse[] = [], TREASURES: Treasure[] = [], SEAMARKS: Seamark[] = [], AIRFIELDS: Airstrip[] = [];
/** Centrelines of the waterways, sea to harbour. */
export let ROUTES: Fairway['pts'][] = [];
/** Height grid of the mainland and large islands, null where every island is an ellipse. */
export let LAND: Grid | null = null;
/** Sea bed where there is no land grid to hold it. */
let BED: Grid | null = null;
let HUMPS: Island[] = [];

const built = new Map<RegionId, { land: Grid | null; bed: Grid | null; places: [Harbour[], Lighthouse[], Treasure[], Seamark[], Fairway['pts'][]] }>();
export function setRegion(id: RegionId) {
  REGION = REGIONS[id] ?? REGIONS.sweden; const real = REGION.id === 'schlei'; HALF_X = real ? SCHLEI_X : WORLD_HALF; HALF_Z = real ? SCHLEI_Z : WORLD_HALF; SEABED = REGION.seabed; RIM = null; ISLANDS = REGION.islands; HUMPS = ISLANDS.filter((i) => !i.land); AIRFIELDS = AIRSTRIPS[REGION.id];
  let b = built.get(REGION.id);
  if (!b && real) { BED = null; LAND = REGION.shape!(); b = { land: LAND, bed: null, places: places(terrainHeight, REGION_IDS.indexOf(REGION.id) * 100) }; level(LAND, AIRFIELDS); makeRoom(); built.set(REGION.id, b); }
  if (!b) {
    LAND = REGION.shape?.() ?? null; BED = null; const g = LAND ?? new Grid(400, WORLD_HALF).fill(SEABED);
    // Only the rim of an ellipse needs its true height here; the noise on it moves the shore by 0.37 radii at most.
    const humps = (h: Float32Array) => { for (const i of HUMPS) { const c = Math.cos(i.rot), s = Math.sin(i.rot), R = i.r * i.asp * 1.4, a = (v: number) => clamp(Math.floor((v + g.half) / g.cell), 0, g.n - 1); for (let j = a(i.z - R); j <= a(i.z + R); j++) for (let k = a(i.x - R); k <= a(i.x + R); k++) { const x = g.pos(k), z = g.pos(j), u = ((x - i.x) * c + (z - i.z) * s) / (i.asp * i.r), w = ((z - i.z) * c - (x - i.x) * s) / i.r, e = u * u + w * w; if (e > 1.88) continue; const v = e < 0.39 ? 9 : islandHeight(i, x, z), q = j * g.n + k; if (v > h[q]) h[q] = v; } } };
    const shore = shapeBed(REGION.id, g, humps), { n, h } = g;
    if (LAND) for (const [, i, dir] of REGION.harbours) digHarbour(LAND, { ...shorePoint(i, dir, 1), ux: Math.sin(dir), uz: -Math.cos(dir) }, ...REGION.quay!);
    // Racing needs room for five metres of foil, whatever the wind.
    for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) if (h[j * n + k] > -12) { const x = g.pos(k), z = g.pos(j), r = Math.sqrt(x * x + z * z); if (r < 1640) h[j * n + k] = Math.min(h[j * n + k], lerp(-12, -3, smooth(1480, 1640, r))); }
    const harbours = () => REGION.harbours.map(([name, i, dir]) => ({ name, ...shorePoint(i, dir, 0.4), dir })), quays = harbours();
    const ways = routes(REGION.id, quays); dredge(g, [...ways, ...basins(quays)], { sweden: 40, norway: 60, denmark: 55, caribbean: 38, mediterranean: 60, schlei: 0, ...each('bank') }[REGION.id], shore); if (!LAND) BED = g;
    b = { land: LAND, bed: BED, places: [harbours(), REGION.lights.map(([name, i, dir, elev = 5]) => ({ name, ...shorePoint(i, dir, elev) })), scatter(REGION_IDS.indexOf(REGION.id)), layBuoys(WATERWAYS[REGION.id], ways, terrainHeight), ways] };
    if (LAND) { level(LAND, AIRFIELDS); makeRoom(); }
    built.set(REGION.id, b);
  }
  LAND = b.land; BED = b.bed; RIM = LAND && rimOf(LAND, REGION.id, SEABED); [HARBOURS, LIGHTHOUSES, TREASURES, SEAMARKS, ROUTES] = b.places;
}
/** A region worked out by a worker (ahead.worker.ts), as bare data: its ground and places, what else its shape left behind, and the depth map. */
export interface Blueprint { id: RegionId; made: NonNullable<ReturnType<typeof built.get>>; cover: Uint8Array | null; map: DepthMap }
/** The present region as such data. */
export const blueprint = (map: DepthMap): Blueprint => ({ id: REGION.id, made: built.get(REGION.id)!, cover: REGION.id === 'schlei' ? coverMap : null, map });
/** From now on `setRegion` finds the region ready. */
export function adopt(b: Blueprint): DepthMap {
  for (const g of [b.made.land, b.made.bed]) if (g) Object.setPrototypeOf(g, Grid.prototype); if (b.cover) layCover(b.cover); if (b.id === 'desert') layDesert(b.made.land!);
  for (const [k, v] of built) if (v.land && k !== REGION.id && k !== b.id) built.delete(k); built.set(b.id, b.made); return Object.setPrototypeOf(b.map, DepthMap.prototype) as DepthMap;
}
/** Is it there without a wait? */
export const ready = (id: RegionId) => built.has(id);
/** Two grids are plenty to keep on a phone. */
function makeRoom() { for (const [k, v] of built) if (v.land && [...built.values()].filter((q) => q.land).length > 1) { built.delete(k); break; } }
/** Drifting barrels; ids are unique across regions because the profile remembers them. */
function scatter(region: number): Treasure[] {
  const rnd = mulberry(4711 + region), out: Treasure[] = [];
  while (out.length < 24) {
    const x = (rnd() * 2 - 1) * 4600, z = (rnd() * 2 - 1) * 4600;
    const h = terrainHeight(x, z);
    if (h > -5 || Math.hypot(x, z) < 500) continue;
    out.push({ id: region * 100 + out.length, x, z, value: 100 + Math.round((Math.hypot(x, z) / 4600) * 8) * 25 });
  }
  return out;
}
setRegion('sweden');
/** While exploring one may sail and fly on past the edge of a region, to the next. */
export const edge = { open: false };

/** Flat ice lies on the waves like a lid: how much of a place it covers, set by ice.ts. */
export const sea: { lid: ((x: number, z: number) => number) | null } = { lid: null };

/**
 * Coarse depth + wave-shelter map. The same arrays feed the physics and (as a texture)
 * the water shader, so what you see is what the hull feels.
 */
export class DepthMap {
  readonly region = REGION.id;
  /** Cells across and down, metres per cell. */
  readonly nx = HALF_X > WORLD_HALF ? 1536 : 512; readonly texel = (HALF_X * 2) / this.nx; readonly nz = Math.round((HALF_Z * 2) / this.texel);
  readonly halfX = HALF_X; readonly halfZ = HALF_Z;
  readonly depth = new Float32Array(this.nx * this.nz);
  readonly shelter = new Float32Array(this.nx * this.nz);
  /** Double-angle direction of the valleys times how much they steer the wind, null in open country. */
  private axis: Float32Array[] | null = null;
  constructor(windFrom: number) {
    const N = this.nx, wide = N > this.nz;
    for (let j = 0; j < this.nz; j++)
      for (let i = 0; i < N; i++) { const x = (i + 0.5) * this.texel - HALF_X, z = (j + 0.5) * this.texel - HALF_Z; this.depth[j * N + i] = wide ? Math.max(LAND!.at(x, z, at).h, moleHeight(x, z)) : terrainHeight(x, z); }
    this.computeShelter(windFrom);
    if (REGION.id === 'norway' || (REALMS as Partial<Record<RegionId, Realm>>)[REGION.id]?.valleys) this.axis = this.valleys();
  }
  /** Which way the fjords run: main direction of the slopes in the neighbourhood, turned a quarter. */
  private valleys() {
    const N = this.nx, n = 64, q = N / n, land = new Float32Array(n * n), f = [0, 1, 2, 3].map(() => new Float32Array(n * n));
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) land[((j / q) | 0) * n + ((i / q) | 0)] += smooth(0, 160, this.depth[j * N + i]) / (q * q);
    const at = (i: number, j: number) => land[clamp(j, 0, n - 1) * n + clamp(i, 0, n - 1)];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = at(i + 1, j) - at(i - 1, j), z = at(i, j + 1) - at(i, j - 1), k = j * n + i; f[0][k] = x * x - z * z; f[1][k] = 2 * x * z; f[2][k] = x * x + z * z; f[3][k] = land[k]; }
    const [a, b, c, d] = f.map((v) => { const o = new Float32Array(n * n), R = 4; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let t = 0, w = 0; for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) { const g = Math.exp(-(x * x + y * y) / 6); w += g; t += g * v[clamp(j + y, 0, n - 1) * n + clamp(i + x, 0, n - 1)]; } o[j * n + i] = t / w; } return o; });
    // The open basin keeps the wind it is given.
    for (let k = 0; k < n * n; k++) { const r = Math.hypot((k % n) + 0.5 - n / 2, ((k / n) | 0) + 0.5 - n / 2) * 2 * WORLD_HALF / n, w = smooth(0.18, 0.5, d[k]) * smooth(1500, 2300, r) / (c[k] + 1e-4); a[k] *= w; b[k] *= w; }
    return [a, b];
  }
  /** How far the wind turns (radians) to follow a fjord. */
  windTurn(x: number, z: number, windFrom: number) {
    if (!this.axis) return 0;
    // Slope direction (gx, gz) has compass angle t with cos 2t = gz²-gx², sin 2t = -2gx·gz; the valley is square to it, which flips both signs.
    const n = 64, u = clamp(((x + WORLD_HALF) * n) / (2 * WORLD_HALF) - 0.5, 0, n - 1.001), v = clamp(((z + WORLD_HALF) * n) / (2 * WORLD_HALF) - 0.5, 0, n - 1.001), i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * n + i;
    const [c, s] = this.axis.map((a) => lerp(lerp(a[k], a[k + 1], fu), lerp(a[k + n], a[k + n + 1], fu), fv));
    return 0.6 * (s * Math.cos(2 * windFrom) - c * Math.sin(2 * windFrom));
  }
  /** Waves need fetch: water in the lee of an island is flatter. */
  computeShelter(windFrom: number) {
    const N = this.nx, M = this.nz, wide = N > M, steps = 14, reach = wide ? 5200 : 1700, ox: number[] = [], oz: number[] = [], left: number[] = [], land = new Uint8Array(N * M), depth = this.depth; for (let k = 0; k < N * M; k++) land[k] = depth[k] > 0 ? 1 : 0;
    for (let a = -1; a <= 1; a++) for (let s = 1; s <= steps; s++) { const d = (wide ? (s / steps) ** 2 : s / steps) * reach; ox.push((Math.sin(windFrom + a * 0.45) / this.texel) * d); oz.push((-Math.cos(windFrom + a * 0.45) / this.texel) * d); left.push(lerp(0.22, 1, d / reach)); }
    // Real water has its fetch: waves grow with the root of it.
    if (wide) for (let k = 0; k < left.length; k++) left[k] = 0.1 + 0.9 * Math.sqrt(((k % steps) + 1) ** 2 / steps ** 2);
    for (let j = 0; j < M; j++)
      for (let i = 0; i < N; i++) {
        const k = j * N + i; if (land[k]) { this.shelter[k] = 0.1; continue; }
        let open = 0;
        for (let a = 0; a < 3 * steps; a += steps) {
          let f = 1;
          for (let s = a; s < a + steps; s++) {
            const x = Math.floor(i + ox[s] + 0.5), z = Math.floor(j + oz[s] + 0.5);
            if (x < 0 || z < 0 || x >= N || z >= M) break;
            if (land[z * N + x]) { f = left[s]; break; }
          }
          open += f / 3;
        }
        this.shelter[k] = (0.12 + 0.88 * smooth(0, 7, -depth[k])) * open; if (sea.lid && !wide) this.shelter[k] *= 1 - 0.8 * sea.lid((i + 0.5) * this.texel - HALF_X, (j + 0.5) * this.texel - HALF_Z);
      }
    // Harbours are built where the sea does not reach, and their moles and pontoons take the edge off what does.
    if (!wide) for (const h of HARBOURS) { const ux = Math.sin(h.dir), uz = -Math.cos(h.dir), R = Math.ceil(130 / this.texel), I = Math.floor((h.x + this.halfX) / this.texel), J = Math.floor((h.z + this.halfZ) / this.texel); for (let j = Math.max(0, J - R); j <= Math.min(M - 1, J + R); j++) for (let i = Math.max(0, I - R); i <= Math.min(N - 1, I + R); i++) { const dx = (i + 0.5) * this.texel - this.halfX - h.x, dz = (j + 0.5) * this.texel - this.halfZ - h.z; this.shelter[j * N + i] *= 1 - 0.7 * smooth(120, 88, dx * ux + dz * uz) * smooth(80, 52, Math.abs(dz * ux - dx * uz)); } }
  }
  private bilinear(a: Float32Array, x: number, z: number, outside: number) {
    const N = this.nx;
    const u = (x + this.halfX) / this.texel - 0.5, v = (z + this.halfZ) / this.texel - 0.5;
    if (u < 0 || v < 0 || u >= N - 1 || v >= this.nz - 1) return outside;
    const i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * N + i;
    return lerp(lerp(a[k], a[k + 1], fu), lerp(a[k + N], a[k + N + 1], fu), fv);
  }
  shelterAt(x: number, z: number) { return this.bilinear(this.shelter, x, z, 1); }
  /** Height as charted; deep water off the chart. */
  known(x: number, z: number) { return this.bilinear(this.depth, x, z, SEABED); }
  /** The same, and off the chart what is really there. */
  heightAt(x: number, z: number) { return Math.abs(x) < this.halfX - this.texel && Math.abs(z) < this.halfZ - this.texel ? this.bilinear(this.depth, x, z, SEABED) : RIM ? terrainHeight(x, z) : SEABED; }

  /** Wind lost behind land, 0..0.75, from the skyline upwind. */
  windShadow(x: number, z: number, windFrom: number) {
    const ux = Math.sin(windFrom), uz = -Math.cos(windFrom);
    // Over a mountain the wind drops down again and curls: behind 800 m of rock it is gusty, not dead.
    const tall = this.region !== 'sweden'; let s = 0;
    for (const d of [25, 60, 110, 180, 280, 420, 620]) {
      const h = this.known(x + ux * d, z + uz * d);
      if (h > 0) s = Math.max(s, clamp(((tall ? 26 * (1 - Math.exp(-h / 26)) : h) * 7) / d, 0, 1));
    }
    return s * (tall ? 0.5 : 0.72);
  }
}
