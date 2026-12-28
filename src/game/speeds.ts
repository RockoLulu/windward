import { BOAT_IDS, FLIES, type BoatId, type Upgrades } from '../sim/boats.ts';
import { REGION_IDS, type RegionId } from '../sim/world.ts';

/** A result on the three kilometres, metres a second: mean and both passes, when, where, and whether anything better than standard was fitted. */
export interface Best { v: number; a: number; b: number; t: number; r: RegionId; up: boolean }
/** The best few of each aircraft, fastest first. */
export type Speeds = Partial<Record<BoatId, Best[]>>;
export const KEEP = 5;
/** Faster than anything here can fly is no result. */
const fit = (v: unknown): v is number => typeof v === 'number' && v > 5 && v < 260;
export function cleanBest(q: unknown): Best | null {
  const r = q as Partial<Best> | null; if (!r || typeof r !== 'object' || !fit(r.a) || !fit(r.b) || !REGION_IDS.includes(r.r as RegionId)) return null;
  return { v: (r.a + r.b) / 2, a: r.a, b: r.b, t: typeof r.t === 'number' && r.t > 0 && r.t < 8e15 ? r.t : 0, r: r.r!, up: r.up !== false };
}
/** Whatever was stored becomes a valid list; what makes no sense is left out. */
export function cleanSpeeds(v: unknown): Speeds {
  const o: Speeds = {}, r = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  for (const id of BOAT_IDS) if (FLIES(id) && Array.isArray(r[id])) { const l = (r[id] as unknown[]).map(cleanBest).filter((q): q is Best => !!q).sort((a, b) => b.v - a.v).slice(0, KEEP); if (l.length) o[id] = l; } return o;
}
/** Enters a result; tells its place, 0 for the first, or -1 when it is not among the best. */
export function enter(s: Speeds, id: BoatId, q: Best): number { const l = (s[id] ??= []); l.push(q); l.sort((a, b) => b.v - a.v); if (l.length > KEEP) l.length = KEEP; return l.indexOf(q); }
/** Does anything fitted make her other than she was built? */
export const tuned = (u: Upgrades) => Object.values(u).some((n) => n > 0);

/** What friends in a room see of each other: the best mean of this session. */
export interface Shared { id: string; boat: BoatId; v: number; a: number; b: number; up: boolean }
export function cleanShared(q: unknown, id?: string): Shared | null {
  const r = q as Partial<Shared> | null; if (!r || typeof r !== 'object' || !fit(r.a) || !fit(r.b) || !BOAT_IDS.includes(r.boat as BoatId) || !FLIES(r.boat as BoatId)) return null; const who = id ?? r.id; if (typeof who !== 'string' || !who || who.length > 64) return null;
  return { id: who, boat: r.boat!, v: (r.a + r.b) / 2, a: r.a, b: r.b, up: r.up !== false };
}
/** One line for each player and aircraft, the best of it, fastest first. */
export function share(l: readonly Shared[], q: Shared): Shared[] { const o = l.find((x) => x.id === q.id && x.boat === q.boat); return o && o.v >= q.v ? l.slice() : [...l.filter((x) => x !== o), q].sort((a, b) => b.v - a.v).slice(0, 24); }
