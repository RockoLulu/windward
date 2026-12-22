import { clamp, lerp, mulberry, smooth, vnoise } from './math.ts';

/** Cruising grounds. Fixed seeds, so every player and every session shares the same charts. */
export interface Island {
  name: string;
  x: number; z: number; r: number; h: number;
  /** Aspect ratio and orientation of the ellipse. */
  asp: number; rot: number;
  seed: number;
  trees: number;
  kind: 'island' | 'skerry';
}
export interface Harbour { name: string; x: number; z: number; /** Bearing the jetty points, from shore out to sea. */ dir: number }
export interface Lighthouse { name: string; x: number; z: number }
export interface Treasure { id: number; x: number; z: number; value: number }

const I = (name: string, x: number, z: number, r: number, h: number, asp = 1, rot = 0, trees = 1): Island => ({
  name, x, z, r, h, asp, rot, trees, seed: Math.abs(Math.round(x * 7 + z * 13)), kind: r < 90 ? 'skerry' : 'island',
});

export const WORLD_HALF = 5120;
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

/** Terrain elevation in metres relative to mean sea level (negative = depth). */
export function terrainHeight(x: number, z: number): number {
  let h = REGION.land ? Math.max(SEABED, REGION.land(x, z)) : SEABED;
  for (const i of ISLANDS) {
    const v = islandHeight(i, x, z);
    if (v > h) h = v;
  }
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

export type RegionId = 'sweden' | 'norway' | 'denmark' | 'caribbean' | 'mediterranean';
export interface Region {
  id: RegionId; name: string; blurb: string;
  /** Usual depth of open water, metres, negative. */
  seabed: number;
  /** Open water within ~1.3 km of the origin is kept clear for racing, in every region. */
  islands: Island[];
  /** Land that is no ellipse: mainland, fjord walls, spits. Elevation in metres, negative = depth. */
  land?: (x: number, z: number) => number;
  /** Name, island, bearing from its middle; the first harbour is where newcomers start. */
  harbours: [name: string, island: string, bearing: number][];
  lights: [name: string, island: string, bearing: number, elev?: number][];
}
export const REGIONS: Record<RegionId, Region> = {
  sweden: {
    id: 'sweden', name: 'Swedish skärgård', blurb: 'Smooth granite, pines and red cottages.', seabed: -32,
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
    id: 'norway', name: 'Norwegian fjords', blurb: 'Sheer walls, waterfalls and snow above deep, dark water.', seabed: -90,
    islands: [I('Storøya', -2300, 200, 620, 420, 1.4, 0.3), I('Høgfjellet', 2300, -1500, 700, 620, 1.3, 0.8), I('Litleholmen', 1500, 1500, 60, 9, 1.4, 0.4, 0)],
    harbours: [['Storøya', 'Storøya', 1.4], ['Høgfjord', 'Høgfjellet', 4]],
    lights: [['Litleholmen Fyr', 'Litleholmen', 1, 4]],
  },
  denmark: {
    id: 'denmark', name: 'Danish coast', blurb: 'Low green fields, dunes, chalk cliffs and thatched roofs.', seabed: -16,
    islands: [I('Birkø', -2200, 200, 640, 14, 1.6, 0.4, 0.4), I('Lyngø', 2100, -1500, 560, 22, 1.8, 0.9, 0.3), I('Sandholm', 1500, 1500, 70, 3, 2, 0.4, 0)],
    harbours: [['Birkø Havn', 'Birkø', 1.4], ['Lyngø', 'Lyngø', 4]],
    lights: [['Sandholm Fyr', 'Sandholm', 1, 1.5]],
  },
  caribbean: {
    id: 'caribbean', name: 'Caribbean', blurb: 'Palms, white sand and turquoise water over coral.', seabed: -26,
    islands: [I('Saint Elmo', -2200, 200, 620, 190, 1.4, 0.4), I('Frigate Island', 2200, -1500, 480, 90, 1.5, 0.9), I('Sandy Cay', 1500, 1500, 60, 2.5, 1.5, 0.4, 0.3)],
    harbours: [['Elmo Town', 'Saint Elmo', 1.4], ['Frigate Bay', 'Frigate Island', 4]],
    lights: [['Sandy Cay Light', 'Sandy Cay', 1, 1.5]],
  },
  mediterranean: {
    id: 'mediterranean', name: 'Mediterranean', blurb: 'White villages, olive terraces and pale cliffs in deep blue.', seabed: -60,
    islands: [I('Aspros', -2200, 200, 640, 230, 1.5, 0.4, 0.4), I('Kalamos', 2200, -1500, 560, 310, 1.4, 0.9, 0.5), I('Glaros', 1500, 1500, 70, 16, 1.4, 0.4, 0)],
    harbours: [['Aspros', 'Aspros', 1.4], ['Kalamos', 'Kalamos', 4]],
    lights: [['Glaros Light', 'Glaros', 1, 6]],
  },
};
export const REGION_IDS = Object.keys(REGIONS) as RegionId[];

/** The region being sailed. These bindings change with `setRegion`; do not keep copies across a session. */
export let REGION: Region = REGIONS.sweden;
export let ISLANDS: Island[] = [], HARBOURS: Harbour[] = [], LIGHTHOUSES: Lighthouse[] = [], TREASURES: Treasure[] = [];

const built = new Map<RegionId, [Harbour[], Lighthouse[], Treasure[]]>();
export function setRegion(id: RegionId) {
  REGION = REGIONS[id] ?? REGIONS.sweden; SEABED = REGION.seabed; ISLANDS = REGION.islands;
  let b = built.get(REGION.id);
  if (!b) {
    b = [REGION.harbours.map(([name, i, dir]) => ({ name, ...shorePoint(i, dir, 0.4), dir })), REGION.lights.map(([name, i, dir, elev = 5]) => ({ name, ...shorePoint(i, dir, elev) })), scatter(REGION_IDS.indexOf(REGION.id))];
    built.set(REGION.id, b);
  }
  [HARBOURS, LIGHTHOUSES, TREASURES] = b;
}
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

/**
 * Coarse depth + wave-shelter map. The same arrays feed the physics and (as a texture)
 * the water shader, so what you see is what the hull feels.
 */
export class DepthMap {
  static readonly N = 512;
  readonly region = REGION.id;
  readonly texel = (WORLD_HALF * 2) / DepthMap.N;
  readonly depth = new Float32Array(DepthMap.N * DepthMap.N);
  readonly shelter = new Float32Array(DepthMap.N * DepthMap.N);
  constructor(windFrom: number) {
    const N = DepthMap.N;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) this.depth[j * N + i] = terrainHeight((i + 0.5) * this.texel - WORLD_HALF, (j + 0.5) * this.texel - WORLD_HALF);
    this.computeShelter(windFrom);
  }
  /** Waves need fetch: water in the lee of an island is flatter. */
  computeShelter(windFrom: number) {
    const N = DepthMap.N, steps = 14, reach = 1700;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const k = j * N + i;
        const shoal = 0.12 + 0.88 * smooth(0, 7, -this.depth[k]);
        let open = 0;
        for (let a = -1; a <= 1; a++) {
          const ux = Math.sin(windFrom + a * 0.45) / this.texel, uz = -Math.cos(windFrom + a * 0.45) / this.texel;
          let f = 1;
          for (let s = 1; s <= steps; s++) {
            const d = (s / steps) * reach;
            const x = Math.round(i + ux * d), z = Math.round(j + uz * d);
            if (x < 0 || z < 0 || x >= N || z >= N) break;
            if (this.depth[z * N + x] > 0) { f = lerp(0.22, 1, d / reach); break; }
          }
          open += f / 3;
        }
        this.shelter[k] = this.depth[k] > 0 ? 0.1 : shoal * open;
      }
  }
  private bilinear(a: Float32Array, x: number, z: number, outside: number) {
    const N = DepthMap.N;
    const u = (x + WORLD_HALF) / this.texel - 0.5, v = (z + WORLD_HALF) / this.texel - 0.5;
    if (u < 0 || v < 0 || u >= N - 1 || v >= N - 1) return outside;
    const i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * N + i;
    return lerp(lerp(a[k], a[k + 1], fu), lerp(a[k + N], a[k + N + 1], fu), fv);
  }
  shelterAt(x: number, z: number) { return this.bilinear(this.shelter, x, z, 1); }
  heightAt(x: number, z: number) { return this.bilinear(this.depth, x, z, SEABED); }

  /** Wind lost behind land, 0..0.75, from the skyline upwind. */
  windShadow(x: number, z: number, windFrom: number) {
    const ux = Math.sin(windFrom), uz = -Math.cos(windFrom);
    let s = 0;
    for (const d of [25, 60, 110, 180, 280, 420, 620]) {
      const h = this.heightAt(x + ux * d, z + uz * d);
      if (h > 0) s = Math.max(s, clamp((h * 7) / d, 0, 1));
    }
    return s * 0.72;
  }
}
