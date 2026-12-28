import type { Ground } from './cover.ts';
import type { Airstrip } from './airstrips.ts';
import { type Grid, Grid as G, type Line, fbm, smooth, toLine } from './landform.ts';
import type { Drift } from './ice.ts';
import type { Bed } from './seafloor.ts';
import type { Waterways } from './seamarks.ts';
import type { Plan } from './ships.ts';
import type { Strip3 } from './trial.ts';
import type { Water } from './watersports.ts';
import type { WeatherId } from './weather.ts';
import type { WorkboatKind } from './workboats.ts';
import type { Island, Region, RegionId } from './world.ts';

/** All that a region with a file of its own says about itself. The shared tables (WATERWAYS, AIRSTRIPS, TRAFFIC and so on) take it from there. */
export interface Realm {
  region: Region;
  /** Where a room sails instead while somebody in it has a version without this region. */
  stead: RegionId;
  ways: Waterways; /** Width of the banks of dredged waterways, metres. */ bank: number;
  bed?: Bed; /** Noise so wide that an 80 m raster holds it, given to `bed`. */ broad?: (x: number, z: number) => number;
  strips: Airstrip[]; course: Strip3; /** The course lies too close to the mountains for the racer. */ tight?: true;
  traffic?: Plan; waters?: Water[]; local?: WorkboatKind[];
  /** Yellow mooring buoys of each harbour, found by tools/buoys.ts. */
  yellow: Record<string, [number, number][]>;
  /** What the ground is at a point; `a` and `b` are the patches at 3600 m and 1040 m. Mirrors the ground shader. */
  cover: (p: { x: number; z: number; h: number; slope: number; a: number; b: number }) => { kind: Ground; wood: number };
  /** What floats there. */ ice?: Drift;
  /** Weather that is offered only here, and what changing weather goes through instead of the usual. */ weathers?: WeatherId[]; cycle?: WeatherId[];
  /** Share of the wind there is at an hour of the day, in fair weather: a sea breeze. */ breeze?: (hour: number) => number;
  /** Air rises over the hot ground without any cloud, and this much more strongly. */ dry?: number;
  /** Height of the sun over the equator in the dark half of the year, degrees; the other half is in `region.sun`. */ dark?: number;
  /** What falls is snow, and cold air pours down the glaciers in gusts. */ cold?: true;
  /** Air dammed up in the valleys turns with them, as in Norway. */ valleys?: true;
}

/** An ellipse of rock or sand of its own. */
export const isle = (name: string, x: number, z: number, r: number, h: number, asp = 1, rot = 0, trees = 1): Island => ({ name, x, z, r, h, asp, rot, trees, seed: Math.abs(Math.round(x * 7 + z * 13)), kind: r < 90 ? 'skerry' : 'island' });
/** A place on the mainland or a large island whose shape comes from the land grid. */
export const land = (name: string, x: number, z: number, r: number, h: number, trees = 1): Island => ({ ...isle(name, x, z, r, h, 1, 0, trees), kind: 'island', land: true });
export const strip = (name: string, x: number, z: number, deg: number, y: number, slope: number, side: 1 | -1): Airstrip => ({ name, x, z, h: (deg * Math.PI) / 180, y, slope, side, length: 700, width: 36 });
export const course = (x: number, z: number, deg: number): Strip3 => ({ x, z, h: deg * (Math.PI / 180) });

/** Stand-in until a region has its own shape: plain coasts to the west and north and three islands, open to the south-east. */
const PLAIN: Line[] = [[[-5600, -7000, 1500], [-4600, -2500, 1500], [-4500, 900, 1450], [-5600, 7000, 1500]], [[-6000, -5000, 900], [-200, -5300, 900], [3000, -6600, 700]], [[3000, -1400, 600], [3700, -500, 560]], [[2500, 2700, 560], [3400, 3100, 560]], [[-900, 3600, 480], [100, 3900, 420]]];
export const plain = (seabed: number, seed: number) => (): Grid => { const o = { d: 0, v: 0 }; return new G(640, 6400).each((x, z) => { let d = 1e9; for (const l of PLAIN) d = Math.min(d, toLine(l, x, z, o).d); d += 90 * fbm(x, z, 900, seed, 3); return d > 0 ? Math.max(seabed, -d * 0.11) : 0.045 * Math.min(-d, 60) + 22 * smooth(40, 520, -d) * (1 + 0.5 * fbm(x, z, 700, seed + 9, 2)); }); };
export const plainPlaces = (w: string, n: string, a: string, b: string, c: string) => {
  const rocks: [string, number, number, number, number][] = [['Outer', 4300, 1100, 60, 9], ['Middle', 1900, -2700, 70, 12], ['South', 1100, 4300, 60, 8], ['Little', -2000, 2100, 55, 8], ['Far', -1900, 4500, 60, 9], ['Long', 2100, 800, 48, 7], ['Black', -1500, -2600, 60, 11]], to = (q: string) => `${q} Harbour`;
  return {
    islands: [land(w, -4300, -700, 1200, 40), land(n, 300, -4900, 560, 30), land(a, 3350, -950, 650, 30), land(b, 2950, 2900, 700, 30), land(c, -400, 3750, 550, 30)], skerries: () => rocks.map(([q, x, z, r, h]) => isle(`${w} ${q} Rock`, x, z, r, h, 1.3, 0.5, 0)),
    harbours: [[to(w), w, 1.57], [to(n), n, 3.1], [to(a), a, 4.3], [to(b), b, 5.5], [to(c), c, 0.1]] as Region['harbours'], lights: rocks.slice(0, 5).map(([q]) => [`${w} ${q} Light`, `${w} ${q} Rock`, 1, 5]) as Region['lights'],
    ways: { iala: 'A', fairways: ([[w, -1500, -500], [n, 100, -2900], [a, 1500, -300], [b, 1300, 1400], [c, 0, 2000]] as const).map(([q, x, z]) => ({ name: to(q), to: to(q), pts: [[x, z, 90, 13]] })) } as Waterways,
    strips: [strip(w, -4500, 1300, 10, 22, 0, 1), strip(b, 2950, 2900, 66, 22, 0, 1)], course: course(0, -200, 60),
  };
};
