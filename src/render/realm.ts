import type { Steps } from './steps.ts';
import type { RealmId } from '../sim/realms.ts';
import type * as THREE from 'three';
import type { Env } from '../sim/weather.ts';
import type { Atmosphere } from './sky.ts';
import type { DepthMap } from '../sim/world.ts';
import type { BirdKind } from './birds.ts';
import type { Habit } from './birdlife.ts';
import type { Plants } from './flora.ts';
import type { Water } from './ocean.ts';
import type { WhaleKind } from './whales.ts';
import type { SwimmerKind } from './swimmers.ts';
import type { Recipe } from './woods.ts';
import type { Country, Site } from './villages.ts';

/** What a scene is made with and lives by. */
export interface Stage { atm: Atmosphere; /** Houses' paint; the ground's own rock. */ paint: THREE.Material; rock: THREE.Material; high: boolean; /** Takes up what a flyer can hit. */ tops: (g: THREE.BufferGeometry) => void }
export interface Scene { root: THREE.Object3D; /** Makes what is in it; until then there is nothing. */ raise(): Steps; update(env: Env, t: number, cam: THREE.Vector3, day: number, glow: number): void; dispose(): void; /** What stands in the water close by and is mirrored in it, and how far off that is. */ close?(): { root: THREE.Object3D; nearest: number } | null }
export type RGB = [number, number, number];
/** Slots: 0 bare rock, 1 broken rock, 2 beach, 3 turf, 4 soil or woodland floor, 5 canopy, 6 snow or whatever else lies on top. */
export interface GroundLook { layers: string[]; tint: RGB[]; /** Average colours until the pictures are there, 0-255. */ flat: RGB[]; /** Metres one picture covers. */ size: number[] }
const FLAT: Record<string, RGB> = { granite: [150, 144, 138], crag: [90, 88, 72], sand: [205, 188, 155], turf: [100, 112, 62], floor: [78, 78, 50], face: [118, 116, 114], strata: [118, 114, 110], lime: [170, 162, 150], coral: [125, 118, 106], dry: [160, 136, 96], stones: [140, 122, 96], moss: [74, 80, 42], snow: [226, 228, 230], canopy: [52, 66, 34] };
export const look = (o: [string, RGB, number][]): GroundLook => ({ layers: o.map((k) => k[0]), tint: o.map((k) => k[1]), size: o.map((k) => k[2]), flat: o.map((k) => FLAT[k[0]]) });

/** How a region with a file of its own looks and what lives there: one column of every table that has an entry for each region. */
export interface Look {
  ground: GroundLook; /** GLSL for COVER in ground.ts; `cover` in the region's sim file says the same in words. */ cover: string; /** What that needs beside the usual: functions, varyings of the land mesh. */ head?: string;
  /** Colour of bare rock on small islands (changes c). */ isle?: string; /** After the light, before the haze (changes gl_FragColor). */ after?: string;
  /** Rough colours for the picture in the water, see FAR in land.ts. */ far: [number, number, number, number, number, number];
  water: Water; /** Reefs, weed and rock on the bed, 0..1 for a cell of the depth map. */ growth?: (m: DepthMap, i: number, j: number) => number;
  /** How clear the air is and how much the clouds dim, see AIR in sky.ts. */ air: [clear: number, cloud: number];
  /** Stars beyond the usual, 0..1. */ stars?: number; /** Polar lights: how strong, and 1 where they stand in the south. */ aurora?: [strength: number, south: number]; /** Turtles in the shallows. */ turtles?: true; rays?: true;
  /** What only this region has: a group of its own among the land. */ scene?: (s: Stage) => Scene;
  /** Foliage sheet and what of it grows here, null where nothing grows. */ plants: Plants | null; woods: Recipe | null;
  /** Layer that is the surface of the airfields, and its colour cut short and long; where it is not grass, the colour of the marks as well. */ grass: [layer: number, short: string, long: string, marks?: string]; roof: number; wall: number;
  /** Boulders along the shore. */ boulders: number;
  pods: [SwimmerKind, number, number, boolean][]; whales: WhaleKind[]; seals?: true; birds: [BirdKind, number, Habit][]; /** Bird that shows thermals. */ soarer: BirdKind;
  /** Chart: three depth contours with a blue of their own, one that is a mere line, metres between height contours. */ bands: [number, number, number, number, number];
  /** Houses and boats of one harbour, and whatever is built out in the country. */ settle?: (s: Site) => void | Steps; wild?: (c: Country) => void | Steps;
  /** Crews in summer clothes, and with sun hats aboard keelboats and motor boats. */ warm?: true; hats?: true | 'wool';
}
/** Filled by realms.ts, and empty here so that the files the regions build on (the sky, houses, ships) can ask without importing them. */
export const LOOKS = {} as Record<RealmId, Look>;
