import type { BoatSim } from './boat.ts';
import type { BoatSpec, UpgradeId, UPGRADES } from './boats.ts';
import type { EngineSpec, Motor } from './planing.ts';
import { JETSKI_UPGRADES, Jet } from './jetski.ts';
import { Outboard, RIB_UPGRADES, TOP_SPEED } from './rib.ts';
import { GLIDER_UPGRADES, Glider } from './glider.ts';
import { GLIDER } from './gliderShape.ts';
import { Plane, SEAPLANE_UPGRADES } from './seaplane.ts';
import { PLANE } from './seaplaneShape.ts';
import { RACER_UPGRADES, Racer } from './racer.ts';
import { RACER } from './racerShape.ts';
import { Twin, YACHT_UPGRADES } from './yacht.ts';

/** What the garage and the engine room need to know about each kind of drive. */
interface Kind { make: new (b: BoatSim) => Motor; upgrades: Record<UpgradeId, Pick<(typeof UPGRADES)[UpgradeId], 'name' | 'effect' | 'levels'>>;
  /** Knots in flat water with each engine and the boat as she comes, and the speed at which she planes; measured with this model. */
  top: number[]; planes: number;
  /** Horsepower with each engine, all engines together. */
  hp: number[];
  /** Aircraft: knots at three quarters of the power, coming off the water with half flaps, and stalling with all of them; metres of span. */
  air?: { cruise: number; off: number; stall: number; span: number; /** Without an engine: metres ahead for one down at `cruise`, and m/s down when slowest. */ glide?: number; sink?: number } }
export const KINDS: Record<EngineSpec['drive'], Kind> = {
  outboard: { make: Outboard, upgrades: RIB_UPGRADES, top: TOP_SPEED, planes: 13, hp: [115, 125, 140, 150] },
  shafts: { make: Twin, upgrades: YACHT_UPGRADES, top: [34, 35, 37, 38], planes: 17, hp: [3800, 4070, 4330, 4560] },
  air: { make: Plane, upgrades: SEAPLANE_UPGRADES, top: [122, 126, 129, 131], planes: 28, hp: [450, 480, 510, 540], air: { cruise: 112, off: 60, stall: 49, span: PLANE.span } },
  soar: { make: Glider, upgrades: GLIDER_UPGRADES, top: [88, 90, 92, 94], planes: 45, hp: [65, 69, 73, 78], air: { cruise: 55, off: 45, stall: 38, span: GLIDER.span, glide: 45, sink: 0.6 } },
  race: { make: Racer, upgrades: RACER_UPGRADES, top: [383, 392, 401, 409], planes: 40, hp: [3100, 3300, 3500, 3700], air: { cruise: 347, off: 115, stall: 100, span: RACER.span } },
  jet: { make: Jet, upgrades: JETSKI_UPGRADES, top: [53, 56, 58, 60], planes: 14, hp: [230, 246, 262, 276] },
};
export const kindOf = (s: BoatSpec) => KINDS[s.engine!.drive];
