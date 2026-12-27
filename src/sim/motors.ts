import type { BoatSim } from './boat.ts';
import type { BoatSpec, UpgradeId, UPGRADES } from './boats.ts';
import type { EngineSpec, Motor } from './planing.ts';
import { JETSKI_UPGRADES, Jet } from './jetski.ts';
import { Outboard, RIB_UPGRADES, TOP_SPEED } from './rib.ts';
import { Twin, YACHT_UPGRADES } from './yacht.ts';

/** What the garage and the engine room need to know about each kind of drive. */
interface Kind { make: new (b: BoatSim) => Motor; upgrades: Record<UpgradeId, Pick<(typeof UPGRADES)[UpgradeId], 'name' | 'effect' | 'levels'>>;
  /** Knots in flat water with each engine and the boat as she comes, and the speed at which she planes; measured with this model. */
  top: number[]; planes: number;
  /** Horsepower with each engine, all engines together. */
  hp: number[] }
export const KINDS: Record<EngineSpec['drive'], Kind> = {
  outboard: { make: Outboard, upgrades: RIB_UPGRADES, top: TOP_SPEED, planes: 13, hp: [115, 125, 140, 150] },
  shafts: { make: Twin, upgrades: YACHT_UPGRADES, top: [33, 35, 36, 37], planes: 17, hp: [3800, 4200, 4600, 4940] },
  jet: { make: Jet, upgrades: JETSKI_UPGRADES, top: [55, 57, 59, 61], planes: 14, hp: [230, 254, 278, 300] },
};
export const kindOf = (s: BoatSpec) => KINDS[s.engine!.drive];
