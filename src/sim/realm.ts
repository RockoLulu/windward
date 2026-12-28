import type { Ground } from './cover.ts';
import type { Airstrip } from './airstrips.ts';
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
