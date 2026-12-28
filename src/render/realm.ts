import type { DepthMap } from '../sim/world.ts';
import type { BirdKind } from './birds.ts';
import type { Habit } from './birdlife.ts';
import type { Plants } from './flora.ts';
import type { Water } from './ocean.ts';
import type { WhaleKind } from './sealife.ts';
import type { SwimmerKind } from './swimmers.ts';
import type { Recipe } from './woods.ts';
import type { Country, Site } from './villages.ts';

export type RGB = [number, number, number];
/** Slots: 0 bare rock, 1 broken rock, 2 beach, 3 turf, 4 soil or woodland floor, 5 canopy, 6 snow or whatever else lies on top. */
export interface GroundLook { layers: string[]; tint: RGB[]; /** Average colours until the pictures are there, 0-255. */ flat: RGB[]; /** Metres one picture covers. */ size: number[] }
const FLAT: Record<string, RGB> = { granite: [150, 144, 138], crag: [90, 88, 72], sand: [205, 188, 155], turf: [100, 112, 62], floor: [78, 78, 50], face: [118, 116, 114], strata: [118, 114, 110], lime: [170, 162, 150], coral: [125, 118, 106], dry: [160, 136, 96], stones: [140, 122, 96], moss: [74, 80, 42], snow: [226, 228, 230], canopy: [52, 66, 34] };
export const look = (o: [string, RGB, number][]): GroundLook => ({ layers: o.map((k) => k[0]), tint: o.map((k) => k[1]), size: o.map((k) => k[2]), flat: o.map((k) => FLAT[k[0]]) });

/** How a region with a file of its own looks and what lives there: one column of every table that has an entry for each region. */
export interface Look {
  ground: GroundLook; /** GLSL for COVER in ground.ts; `cover` in the region's sim file says the same in words. */ cover: string; /** What that needs beside the usual: functions, varyings of the land mesh. */ head?: string;
  /** Rough colours for the picture in the water, see FAR in land.ts. */ far: [number, number, number, number, number, number];
  water: Water; /** Reefs, weed and rock on the bed, 0..1 for a cell of the depth map. */ growth?: (m: DepthMap, i: number, j: number) => number;
  /** How clear the air is and how much the clouds dim, see AIR in sky.ts. */ air: [clear: number, cloud: number];
  /** Foliage sheet and what of it grows here, null where nothing grows. */ plants: Plants | null; woods: Recipe | null;
  /** Layer that is the surface of the airfields, and its colour cut short and long. */ grass: [layer: number, short: string, long: string]; roof: number; wall: number;
  /** Boulders along the shore. */ boulders: number;
  pods: [SwimmerKind, number, number, boolean][]; whales: WhaleKind[]; seals?: true; birds: [BirdKind, number, Habit][]; /** Bird that shows thermals. */ soarer: BirdKind;
  /** Chart: three depth contours with a blue of their own, one that is a mere line, metres between height contours. */ bands: [number, number, number, number, number];
  /** Houses and boats of one harbour, and whatever is built out in the country. */ settle?: (s: Site) => void; wild?: (c: Country) => void;
  /** Crews in summer clothes. */ warm?: true;
}
