import { BOATS, FLIES, WHEELS, type BoatId } from '../sim/boats.ts';
import { CONTROLS, places } from '../game/stations.ts';

/**
 * Sharing a boat. A boat belongs to a ship: an owner, whose device simulates her, and everybody on board. Crew send what
 * they do with their hands and feet; the owner sends back the boat and who is where. Both say how things are and not what
 * has changed, so a lost message does no harm. Nothing here assumes that a player has a boat of their own.
 */
export interface Ship { /** Boat id: the member id of her first skipper. */ id: string; owner: string; /** Everybody on board, the owner included. */ crew: string[] }
/** What one of the crew does. `w` and `y` are requests with a running number, so each is acted on once however often it arrives. */
export interface CrewInput {
  n: number; /** Station this device believes it holds; controls only count if that is so. */ s: string;
  /** Station wanted, empty to walk about. */ w: [no: number, station: string];
  /** Answer to somebody who asked for this one's station. */ y: [no: number, from: string, yes: number];
  /** Heading for the autopilot to hold, null for none. */ h: [no: number, hold: number | null];
  /** Order to make fast, cast off or work the sails, see game/dock.ts; older versions leave it out. */ m?: [no: number, order: number];
  c: number[]; p: Place;
}
/** Where somebody is on deck and what the body does: 0 standing, 1 walking, 2 at the station. `u` is the hand on the wheel. */
export type Place = [x: number, z: number, yaw: number, gait: number, u: number];
export type Row = [id: string, station: string, asked: number, on: number, ...Place];
export interface DeckState { c: number[]; h: number | null; p: Row[]; /** Open requests: from, to, station. */ a: [from: string, to: string, station: string][] }

interface Sailor { id: string; boat: BoatId; with?: string; share?: number; fly?: number; soar?: number; swift?: number }
/** Does the version somebody has know this boat? */
export const knows = (m: { fly?: number; soar?: number; swift?: number }, boat: BoatId) => (WHEELS(boat) ? !!m.soar : boat === 'racer' ? !!m.swift : !!m.fly || !FLIES(boat));
const ID = 64, num = (v: unknown, lim: number): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= lim, text = (v: unknown, n = ID): v is string => typeof v === 'string' && v.length <= n;
const place = (p: unknown[]): p is Place => num(p[0], 200) && num(p[1], 60) && num(p[2], 1e4) && num(p[3], 2) && num(p[4], 1), hold = (h: unknown): h is number | null => h === null || num(h, 1e4), controls = (c: unknown): c is number[] => Array.isArray(c) && c.length === CONTROLS && c.every((v) => num(v, 10));

/** Lets go of every wish to sail with somebody that cannot be met: they left, have no boat of their own, or have a full crew. */
export function settle<T extends Sailor>(list: T[], one: BoatId | null): T[] {
  const n = new Map<string, number>();
  return list.map((m) => {
    if (!m.with) return m; const h = list.find((q) => q.id === m.with), k = (n.get(m.with) ?? 1) + 1;
    if (!m.share || !h || h === m || h.with || !h.share || !knows(m, one ?? h.boat) || k > places(BOATS[one ?? h.boat])) return { ...m, with: undefined };
    n.set(h.id, k); return m;
  });
}
export const shipsOf = (list: Sailor[]): Ship[] => list.filter((m) => !m.with).map((m) => ({ id: m.id, owner: m.id, crew: [m.id, ...list.filter((q) => q.with === m.id).map((q) => q.id)] }));
export const shipOf = (ships: Ship[], member: string) => ships.find((s) => s.crew.includes(member));
/** May this member report the state of that boat? Without a list of ships everybody has the boat with their own id. */
export const owns = (ships: Ship[], member: string, boat: string) => { const s = ships.find((q) => q.id === boat); return s ? s.owner === member : boat === member && !shipOf(ships, member); };
/** Somebody left the room. A boat whose skipper went goes to the first of the crew in `heirs`; an empty one is taken off the water. */
export function without(ships: Ship[], gone: string, heirs: string[]): Ship[] {
  return ships.flatMap((s) => { if (!s.crew.includes(gone)) return [s]; const crew = s.crew.filter((c) => c !== gone); return crew.length ? [{ ...s, crew, owner: s.owner === gone ? heirs.find((h) => crew.includes(h)) ?? crew[0] : s.owner }] : []; });
}

// ---------------------------------------------------------------- nothing from the network is taken at its word

export function cleanShips(v: unknown): Ship[] {
  const out: Ship[] = [], seen = new Set<string>(); if (!Array.isArray(v)) return out;
  for (const s of v.slice(0, 6) as Ship[]) {
    if (!s || !text(s.id) || !text(s.owner) || !Array.isArray(s.crew) || s.crew.length > 6 || !s.crew.every((c) => text(c) && !seen.has(c)) || new Set(s.crew).size !== s.crew.length || !s.crew.includes(s.owner) || out.some((o) => o.id === s.id)) continue;
    s.crew.forEach((c) => seen.add(c)); out.push({ id: s.id, owner: s.owner, crew: [...s.crew] });
  }
  return out;
}
export function cleanInput(v: unknown): CrewInput | null {
  const i = v as CrewInput; if (!i || typeof i !== 'object') return null; const pair = (a: unknown, n: number): a is unknown[] => Array.isArray(a) && a.length === n && num(a[0], 1e9);
  if (!num(i.n, 1e9) || !text(i.s, 12) || !pair(i.w, 2) || !text(i.w[1], 12) || !pair(i.y, 3) || !text(i.y[1]) || !num(i.y[2], 1) || !pair(i.h, 2) || !hold(i.h[1]) || !controls(i.c) || !Array.isArray(i.p) || i.p.length !== 5 || !place(i.p)) return null;
  const m = pair(i.m, 2) && Number.isInteger(i.m[1]) && num(i.m[1], 3) ? { m: [i.m[0], i.m[1]] as [number, number] } : {};
  return { ...m, n: i.n, s: i.s, w: [i.w[0], i.w[1]], y: [i.y[0], i.y[1], i.y[2]], h: [i.h[0], i.h[1]], c: i.c, p: i.p };
}
export function cleanDeck(v: unknown): DeckState | undefined {
  const d = v as DeckState; if (!d || typeof d !== 'object' || !controls(d.c) || !hold(d.h) || !Array.isArray(d.p) || !Array.isArray(d.a) || d.p.length > 6 || d.a.length > 12) return;
  if (!d.p.every((r) => Array.isArray(r) && r.length === 9 && text(r[0]) && text(r[1], 12) && num(r[2], 1e9) && num(r[3], 1) && place(r.slice(4))) || !d.a.every((a) => Array.isArray(a) && a.length === 3 && a.every((s) => text(s)))) return;
  return { c: d.c, h: d.h, p: d.p, a: d.a };
}
