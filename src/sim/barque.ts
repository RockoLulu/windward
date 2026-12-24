import { txt } from '../ui/lang.ts';
import type { UpgradeId } from './boats.ts';
import { ROADS } from './schlei.ts';
import { REGION, terrainHeight } from './world.ts';
/** Sail plan of the three-masted barque. The physics takes its forces from these numbers and the renderer hangs cloth on the same ones. */

/** One square sail and the yard it hangs from. Heights above the waterline, metres. */
export interface Yard {
  name: string;
  /** Height of the yard with the sail set, and lowered on its lifts with the sail furled. */
  y: number; low: number;
  /** Half length of the yard, half width of the sail at the foot, and depth of the sail. */
  half: number; foot: number; drop: number;
  /** Taken in at this reef level. */
  reef: number;
}
export const YARDS: readonly Yard[] = [
  { name: 'course', y: 14.6, low: 14.6, half: 11.9, foot: 10.7, drop: 7.7, reef: 3 },
  { name: 'lower topsail', y: 19.9, low: 19.9, half: 10.9, foot: 11.2, drop: 4.9, reef: 9 },
  { name: 'upper topsail', y: 25.8, low: 21.5, half: 10.1, foot: 10.3, drop: 5.5, reef: 9 },
  { name: 'topgallant', y: 32.4, low: 27.5, half: 8.5, foot: 9.4, drop: 6.1, reef: 2 },
  { name: 'royal', y: 38.4, low: 34.0, half: 6.7, foot: 7.9, drop: 5.6, reef: 1 },
];
export const yardArea = (q: Yard) => (q.half * 0.95 + q.foot) * q.drop;
export const SQUARE_AREA = YARDS.reduce((a, q) => a + yardArea(q), 0);
/** Share of a sail that is still set at a reef level; in between, it is being clewed up. */
export const setAt = (reef: number, level: number) => { const v = level - reef; return v >= 1 ? 1 : v <= 0 ? 0 : v; };

/** Masts: heel on deck, truck, and how far the head stands abaft the heel. */
export const MASTS = { fore: { x: 19.6, top: 44.8, rake: 0.7 }, main: { x: -2.2, top: 45.3, rake: 1.4 }, mizzen: { x: -22.2, top: 39.5, rake: 1.9 } } as const;

/** Water at least `need` deep all the way round. */
export const openWater = (x: number, z: number, need: number, room: number) => {
  for (const r of [0, room / 2, room]) for (let i = 0; i < (r ? 12 : 1); i++) if (terrainHeight(x + Math.sin(i * 0.5236) * r, z + Math.cos(i * 0.5236) * r) > -need) return false;
  return true;
};
/** Where she lies off a harbour: the nearest water with depth and room to get under way, else out where the races are sailed. */
export function roads(h: { x: number; z: number; dir: number }): { x: number; z: number } {
  if (REGION.id === 'schlei') return ROADS; // Far too shallow inside.
  for (let d = 250; d < 4500; d += 60) for (const a of [0, 0.3, -0.3, 0.6, -0.6, 1, -1, 1.5, -1.5]) { const x = h.x + Math.sin(h.dir + a) * d, z = h.z - Math.cos(h.dir + a) * d; if (openWater(x, z, 8, 240)) return { x, z }; }
  return { x: 0, z: 0 };
}

/** Place number `i` in the roads: ships lie well clear of each other. */
export function anchorage(h: { x: number; z: number; dir: number }, i: number) { const q = roads(h), s = (i % 2 ? 130 : -130) * Math.ceil(i / 2); return { x: q.x - Math.cos(h.dir) * s, z: q.z - Math.sin(h.dir) * s }; }

/** What the upgrades mean on a ship. */
export const SHIP_UPGRADES: Record<UpgradeId, { name: string; effect: string; levels: [string, string, string, string] }> = {
  sails: { name: txt('Sails'), effect: txt('More drive, holds its shape in gusts'), levels: [txt('Worn canvas'), txt('New canvas'), txt('Close-woven canvas'), txt('Racing suit')] },
  rig: { name: txt('Spars'), effect: txt('Less weight and windage aloft, so less heel'), levels: [txt('Riveted steel'), txt('Welded steel'), txt('Slim upper yards'), txt('Aluminium upper yards')] },
  hull: { name: txt('Stores'), effect: txt('Lighter: gathers way sooner'), levels: [txt('Full stores'), txt('Stores for a month'), txt('Half stores'), txt('Light ship')] },
  bottom: { name: txt('Bottom finish'), effect: txt('Less skin friction, biggest gain in light air'), levels: [txt('Old antifouling'), txt('Fresh antifouling'), txt('Blasted and faired'), txt('Fresh from dry dock')] },
  foils: { name: txt('Keel and rudder'), effect: txt('Less drag, stalls later, points higher'), levels: [txt('Old plating'), txt('Faired rudder'), txt('Deeper bar keel'), txt('Balanced rudder')] },
  gear: { name: txt('Braces'), effect: txt('The yards come round faster'), levels: [txt('Hands on the braces'), txt('Greased sheaves'), txt('Brace winches'), txt('Geared brace winches')] },
};
