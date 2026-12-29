import { REGION_IDS, type RegionId } from '../sim/world.ts';

/**
 * A room crosses the sea together, and its host leads. Boats report their place on the water, not in their region: the origin of the water is that
 * of the region the room set out from, and stays with it whatever land lies behind the horizon. As long as nobody leaves, both are the same,
 * and reports read as they always did. So one that comes late, or from somebody who is still in the last region, is right all the same.
 */
export interface Origin { ox: number; oz: number; sx: number }
/** What a time-lapse does at most: so many times as fast as real, and so many metres a second over the ground. The host keeps to it, and the guests believe nothing beyond. */
export const MOST = 120, SWEEP = 170;
/** The longest a room is open, seconds, and how far from where it began that takes the fastest of all. */
const LONG = 1e7; export const FAR = LONG * 110;
/** The host's word on where the room is: the region, where its middle lies on the water at time `t`, how fast that moves in a time-lapse, and how many times as fast as real it runs. */
export interface Leg { r: RegionId; /** Being sailed for: get it ready. */ to: RegionId | null; o: [x: number, z: number, side: number]; v: [number, number]; n: number; /** Hours it has added to the clock. */ h: number; t: number }

/** The way the numbers of a report turn with the frame: place, attitude, speed. */
function turn(s: number[]) { [s[3], s[4], s[5], s[6]] = [s[5], s[6], -s[3], -s[4]]; s[7] = -s[7]; s[9] = -s[9]; }
/** A report of a boat in the coordinates of the region, on the water; and back. */
export function afloat(s: number[], w: Origin): number[] { if (!w.ox && !w.oz && w.sx > 0) return s; const o = s.slice(); if (w.sx < 0) turn(o); o[0] = Math.round((w.ox + w.sx * s[0]) * 100) / 100; o[2] = Math.round((w.oz + w.sx * s[2]) * 100) / 100; return o; }
export function ashore(s: number[], w: Origin): number[] { if (!w.ox && !w.oz && w.sx > 0) return s; const o = s.slice(); if (w.sx < 0) turn(o); o[0] = w.sx * (s[0] - w.ox); o[2] = w.sx * (s[2] - w.oz); return o; }

const known = (v: unknown): v is RegionId => REGION_IDS.includes(v as RegionId), num = (v: unknown, top: number) => typeof v === 'number' && Math.abs(v) <= top;
export function cleanLeg(v: unknown): Leg | null {
  const q = v as Leg; if (!q || !known(q.r) || !Array.isArray(q.o) || !Array.isArray(q.v) || !num(q.o[0], FAR) || !num(q.o[1], FAR) || Math.abs(q.o[2]) !== 1 || !num(q.v[0], SWEEP) || !num(q.v[1], SWEEP) || !num(q.n, MOST) || !num(q.h, (LONG * MOST) / 3600) || !num(q.t, LONG)) return null;
  return { r: q.r, to: known(q.to) ? q.to : null, o: [q.o[0], q.o[1], q.o[2]], v: [q.v[0], q.v[1]], n: q.n, h: q.h, t: q.t };
}
