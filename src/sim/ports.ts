import type { BoatSpec } from './boats.ts';
import { clamp } from './math.ts';
import { schleiMap } from './schlei.ts';
import { FLOAT, PLANE } from './seaplaneShape.ts';
import { townLamps, townPier, townSolids } from './schleswig.ts';
import { HARBOURS, REGION, terrainHeight, type Harbour } from './world.ts';
import { SCHLEI_BERTHS, SCHLEI_STAGES, YELLOW } from './portdata.ts';

/** Something a hull cannot go through: a box standing in the water, `half` long either way along (ux, uz) and `w` wide either way across it. */
export interface Solid { x: number; z: number; ux: number; uz: number; half: number; w: number }
/** A free length of quay. (x, z) is the middle of its edge, (nx, nz) points out over the water, `h` runs along it with the water to starboard. */
export interface Berth { id: number; harbour: string; kind: 'quay' | 'buoy'; x: number; z: number; h: number; nx: number; nz: number; len: number; depth: number; top: number; guest: boolean; /** Only for boats too long for the others. */ long?: boolean; /** What stands up into a wing over the quay: metres along `h`, and from the edge inland. */ posts?: [along: number, inland: number][] }
/** A floating stage for visitors: middle, bearing, length and width, and the gangways that lead to it. */
export interface Stage { x: number; z: number; h: number; len: number; w: number; walks: [number, number, number, number][] }
/** Piles of a pontoon: metres along it from the middle, how far inside the seaward edge, and their height. */
export const pilesOf = (s: Stage) => { const n = Math.max(2, Math.round(s.len / 12.5)); return Array.from({ length: n + 1 }, (_, i) => (i - n / 2) * (s.len / n) * 0.985); }, PILE = { in: 0.42, top: 2.95 };
export interface Port { harbour: Harbour; solids: Solid[]; berths: Berth[]; stages: Stage[] }

/** Height of a guest pontoon, a jetty, a pier and a town quay above the water. */
export const DECK = 0.72;
/** Berth numbers go over the network: 32 to a harbour, and this one for a boat at anchor. */
export const PER_PORT = 32, ANCHORED = 1000;
/** Guest pontoon off the head of the jetty: how far out its middle lies, length and width; how far the visitors' side is divided. */
const OUT = 68, LONG = 75, WIDE = 3;
const stone = () => REGION.id === 'mediterranean' || REGION.id === 'denmark';
/** Town walls of the open coast harbours, as reach along the shore. */
export const walled = () => (REGION.id === 'denmark' ? 46 : REGION.id === 'mediterranean' ? 64 : 0);
/** Where the breakwaters leave the shore, and which way they close in. */
export const moles = (): [t0: number, inward: number][] => (REGION.id === 'denmark' ? [[-58, 1], [58, -1]] : REGION.id === 'mediterranean' ? [[62, -1]] : []);

export const seg = (ax: number, az: number, bx: number, bz: number, w: number): Solid => { const L = Math.hypot(bx - ax, bz - az) || 1; return { x: (ax + bx) / 2, z: (az + bz) / 2, ux: (bx - ax) / L, uz: (bz - az) / L, half: L / 2, w }; };
/** Harbour axes: t along the shore, to the right when looking out to sea, d straight out. */
export const spotOf = (h: Harbour) => { const ux = Math.sin(h.dir), uz = -Math.cos(h.dir); return (t: number, d: number) => ({ x: h.x - uz * t + ux * d, z: h.z + ux * t + uz * d }); };
/** How far out from the shore point the land reaches at a step along the shore. */
export const lineOf = (h: Harbour) => { const spot = spotOf(h); return (t: number, level = 0.7) => { for (let d = 46; d > -170; d -= 3) { const p = spot(t, d); if (terrainHeight(p.x, p.z) > level) return d; } return -1e3; }; };
/** Edge of a harbour wall and the line of the land behind it, every six metres; null where there is no shore to build on. */
export function wallOf(h: Harbour, from: number, to: number): ({ t: number; w: number; s: number } | null)[] {
  const line = lineOf(h), out: ReturnType<typeof wallOf> = [];
  for (let t = from; t <= to; t += 6) { let s = 0, w = 0; for (const o of [-6, 0, 6]) { const q = clamp(t + o, from, to), e = line(q, 0.35); s += e / 3; w += clamp(line(q, -0.7), e + 3, e + 16) / 3; } out.push(s < -110 ? null : { t, w: w + 1, s }); }
  return out;
}
/** Middle line of a curved breakwater, round the guest pontoon to its light. */
export function moleOf(h: Harbour, t0: number, inward: number): { x: number; z: number }[] { const s = lineOf(h)(t0, 0.6), spot = spotOf(h), N = 18, L = 112 - s; return s < -60 ? [] : Array.from({ length: N + 1 }, (_, i) => { const f = i / N; return spot(t0 + inward * (26 * f ** 2.2 - 15 * Math.sin(Math.PI * f)), s - 6 + (L + 6) * f); }); }

function coast(h: Harbour, n: number): Port {
  const spot = spotOf(h), solids: Solid[] = [], berths: Berth[] = [], S = stone(), id = REGION.id, box = (t0: number, d0: number, t1: number, d1: number, w: number) => { const a = spot(t0, d0), b = spot(t1, d1); solids.push(seg(a.x, a.z, b.x, b.z, w)); };
  // The jetty with its head, floating fingers in Sweden.
  box(0, -7, 0, S ? 43 : 46.5, S ? 3.3 : 1.35); box(S ? -14 : -13.5, 40, S ? 14 : 13.5, 40, S ? 3.3 : 1.35);
  if (id === 'sweden') for (const d of [14, 25]) for (const s of [-1, 1]) { const p = spot(s * 9.5, d); if (terrainHeight(p.x, p.z) <= -1) box(s * 9.5 - 7.5, d, s * 9.5 + 7.5, d, 1); }
  const reach = walled(); if (reach) { const w = wallOf(h, -reach, reach); for (let i = 1; i < w.length; i++) { const a = w[i - 1], b = w[i]; if (a && b) box(a.t, a.w - 1.5, b.t, b.w - 1.5, 1.5); } }
  for (const [t0, inward] of moles()) { const c = moleOf(h, t0, inward); for (let i = 1; i < c.length; i++) solids.push(seg(c[i - 1].x, c[i - 1].z, c[i].x, c[i].z, i === c.length - 1 ? 4.2 : 3.4)); }
  // The guest pontoon.
  const mid = spot(0, OUT), a = spot(0, S ? 43.3 : 46.5), e = spot(0, OUT - WIDE / 2), stage: Stage = { x: mid.x, z: mid.z, h: h.dir + Math.PI / 2, len: LONG, w: WIDE, walks: [[a.x, a.z, mid.x, mid.z]] };
  box(-LONG / 2, OUT, LONG / 2, OUT, WIDE / 2); solids.push(seg(a.x, a.z, e.x, e.z, 0.9));
  const berth = (t: number, sea: 1 | -1, len: number, long?: boolean) => { if (h.name === 'Vindö' && sea < 0 && t < 0) return; /* rocks */ const d = OUT + (sea * WIDE) / 2, p = spot(t, d); let deep = 99; for (const o of [-0.5, -0.25, 0, 0.25, 0.5]) for (const q of [0.5, 3, 6]) { const r = spot(t + o * len, d + sea * q); deep = Math.min(deep, -terrainHeight(r.x, r.z)); } const f = Math.sin(h.dir) * sea, g = -Math.cos(h.dir) * sea; berths.push({ id: n * PER_PORT + berths.length, harbour: h.name, kind: 'quay', x: p.x, z: p.z, h: Math.atan2(g, f), nx: f, nz: g, len, depth: deep - 0.5, top: DECK, guest: true, ...(long ? { long } : {}) }); };
  for (const t of [0, -24.5, 24.5]) berth(t, 1, 23.5); for (const t of [-26.6, 26.6]) berth(t, -1, 21); for (const t of [-8.6, 8.6]) berth(t, -1, 13.5);
  buoys(h, n, berths);
  // Two big ones share the seaward side, one at either end. They come last, so that the numbers of the others stay.
  for (const t of [-24.4, 24.4]) berth(t, 1, 26.2, true); return { harbour: h, solids, berths, stages: [stage] };
}
/** Yellow mooring buoys, for boats that spread too wide for a quay or find none deep enough. */
function buoys(h: Harbour, n: number, berths: Berth[]) { for (const [x, z] of YELLOW[h.name] ?? []) berths.push({ id: n * PER_PORT + berths.length, harbour: h.name, kind: 'buoy', x, z, h: 0, nx: 0, nz: 0, len: 0, depth: -terrainHeight(x, z), top: 0.6, guest: true }); }

/** Piers and town quays of the Schlei as surveyed, with lengths kept free for visitors. */
function schlei(h: Harbour, n: number): Port {
  const berths: Berth[] = [], solids: Solid[] = [], stages: Stage[] = [];
  for (const [x, z, deg, len, w, ax, az] of SCHLEI_STAGES[h.name] ?? []) { const a = (deg * Math.PI) / 180, ux = Math.sin(a), uz = -Math.cos(a); solids.push({ x, z, ux, uz, half: len / 2, w: w / 2 }); solids.push(seg(ax, az, x, z, 0.9)); stages.push({ x, z, h: a, len, w, walks: [[ax, az, x, z]] }); }
  for (const [x, z, deg, len, depth, top] of SCHLEI_BERTHS[h.name] ?? []) { const a = (deg * Math.PI) / 180; berths.push({ id: n * PER_PORT + berths.length, harbour: h.name, kind: 'quay', x, z, h: a, nx: Math.cos(a), nz: Math.sin(a), len, depth, top, guest: top === DECK }); }
  const short = [...berths]; buoys(h, n, berths);
  // Two free lengths end to end on the same quay make one for the big boats.
  for (const [i, a] of short.entries()) for (const b of short.slice(i + 1)) { const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), len = d + (a.len + b.len) / 2; if (Math.cos(a.h - b.h) < 0.9998 || d > 24 || Math.min(a.len, b.len) < 14 || len < 26 || Math.abs(dx * a.nx + dz * a.nz) > 0.6) continue; berths.push({ ...a, id: n * PER_PORT + berths.length, x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, len: Math.min(len, 32), depth: Math.min(a.depth, b.depth), long: true }); }
  return { harbour: h, solids, berths, stages };
}
/** Town waterfronts: a wall of sheet piling along the surveyed shore, 6 m out. `east` keeps to the western bank at Kappeln. */
const FRONTS: [x0: number, x1: number, z0: number, z1: number, east: number][] = [[6870, 7110, -8900, -8095, -1], [10520, 10850, -10880, -10770, 0], [6955, 7060, -5330, -4960, 0]];
export const fronted = (mx: number, mz: number, S: number) => S >= 1 && S <= 400 && FRONTS.some((f) => mx > f[0] && mx < f[1] && mz > f[2] && mz < f[3] && (!f[4] || mx < 6985 + Math.max(0, -8550 - mz) * 0.42));
/** All landing stages, quay walls and outlined platforms of the Schlei, wherever they are. */
function shores(): Solid[] {
  const out: Solid[] = [...townSolids()], m = schleiMap();
  for (const p of m.piers) { const l = p.l; if (p.kind & 3 || townPier(l)) continue; let len = 0; for (let i = 1; i < l.length; i++) len += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); const area = p.kind > 3, w = area ? 0.4 : len > 45 ? 1.15 : 0.85; for (let i = area ? 0 : 1; i < l.length; i++) { const a = l[(i || l.length) - 1], b = l[i]; if (a[0] !== b[0] || a[1] !== b[1]) out.push(seg(a[0], a[1], b[0], b[1], w)); } }
  for (const ring of m.water) { let turn = 0; for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; turn += a[0] * b[1] - b[0] * a[1]; } const s = turn > 0 ? 1 : -1;
    for (let i = 0; i < ring.length; i++) { const a = ring[i], c = ring[(i + 1) % ring.length], S = Math.hypot(c[0] - a[0], c[1] - a[1]); if (!fronted((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, S)) continue; const ux = (c[0] - a[0]) / S, uz = (c[1] - a[1]) / S, nx = -uz * s, nz = ux * s; out.push(seg(a[0] - ux + nx * 3, a[1] - uz + nz * 3, c[0] + ux + nx * 3, c[1] + uz + nz * 3, 3)); } }
  return out;
}

/** Lamps on the town waterfronts, every other flag of the promenade, three metres behind the edge. */
export function quayLamps(): [number, number][] {
  const out: [number, number][] = []; for (const ring of schleiMap().water) { let turn = 0; for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; turn += a[0] * b[1] - b[0] * a[1]; } const s = turn > 0 ? 1 : -1;
    for (let i = 0; i < ring.length; i++) { const a = ring[i], c = ring[(i + 1) % ring.length], S = Math.hypot(c[0] - a[0], c[1] - a[1]); if (!fronted((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, S)) continue; const ux = (c[0] - a[0]) / S, uz = (c[1] - a[1]) / S, n = Math.max(1, Math.round(S / 12)); for (let k = 1; k < n; k += 2) { const t = (k * (S + 2)) / n - 1; out.push([a[0] + ux * t - uz * s * 3, a[1] + uz * t + ux * s * 3]); } } }
  return out;
}
/** Lamps on the long piers of the Schlei; a phone draws fewer. */
export function pierLamps(high: boolean): [number, number][] {
  const out: [number, number][] = []; for (const { l, kind } of schleiMap().piers) { if (kind || townPier(l) || !l.some(([x, z]) => terrainHeight(x, z) < 0.3)) continue; const S = l.map((p, i) => (i ? Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0)); if (S.reduce((u, v) => u + v, 0) <= 40) continue;
    for (let i = 1; i < l.length; i++) for (let t = 6; t < S[i]; t += high ? 26 : 65) { const x = l[i - 1][0] + ((l[i][0] - l[i - 1][0]) * t) / S[i], z = l[i - 1][1] + ((l[i][1] - l[i - 1][1]) * t) / S[i]; if (terrainHeight(x, z) < 0) out.push([x, z]); } }
  return out;
}
/** Everything by the quays that is taller than the underside of the seaplane's wing. */
export function tall(all: Port[]): [x: number, z: number][] {
  const out: [number, number][] = all.flatMap((p) => p.stages).flatMap((s) => pilesOf(s).map((d): [number, number] => { const o = s.w / 2 - PILE.in, u = Math.sin(s.h), v = -Math.cos(s.h); return [s.x + u * d + v * o, s.z + v * d - u * o]; }));
  if (REGION.id === 'schlei') out.push(...townLamps().map((l): [number, number] => [l.x, l.z]), ...quayLamps(), ...pierLamps(true), ...pierLamps(false)); return out;
}
/** Where along a quay, near to `want`, a wing passes between what stands there; null when it does not. `dir` is 1 when she points along `h`. */
export function between(b: Berth, want: number, dir: number, room: number): number | null {
  const w = PLANE.wing, t = PLANE.tailplane, clear = (a: number) => (b.posts ?? []).every(([along, inland]) => { const x = (along - a) * dir, off = inland + FLOAT.z + FLOAT.half + 0.2; return (off > PLANE.span / 2 + 0.6 || x > w.le + 0.6 || x < w.le - w.chord - 0.6) && (off > t.half + 0.4 || x > t.le + 0.4 || x < PLANE.tail - 0.4); });
  for (let k = 0; k <= room * 20 + 1; k++) for (const s of [1, -1]) { const a = clamp(want + s * k * 0.1, -room, room); if (clear(a)) return a; } return null;
}

let built = '', PORTS: Port[] = []; const CELL = 100, grid = new Map<number, Solid[]>(), key = (i: number, j: number) => i * 4096 + j;
function build() {
  if (built === REGION.id) return; built = REGION.id; grid.clear();
  PORTS = HARBOURS.map((h, i) => (REGION.id === 'schlei' ? schlei(h, i) : coast(h, i)));
  const up = tall(PORTS); for (const p of PORTS) for (const b of p.berths) { if (b.kind !== 'quay') continue; const l = up.map(([x, z]): [number, number] => { const dx = x - b.x, dz = z - b.z; return [dx * Math.sin(b.h) - dz * Math.cos(b.h), -dx * b.nx - dz * b.nz]; }).filter(([a, i]) => i > -3 && i < 9 && Math.abs(a) < b.len / 2 + 9); if (l.length) b.posts = l; }
  const all = PORTS.flatMap((p) => p.solids); if (REGION.id === 'schlei') all.push(...shores());
  for (const s of all) { const rx = Math.abs(s.ux) * s.half + Math.abs(s.uz) * s.w, rz = Math.abs(s.uz) * s.half + Math.abs(s.ux) * s.w; for (let i = Math.floor((s.x - rx) / CELL); i <= (s.x + rx) / CELL; i++) for (let j = Math.floor((s.z - rz) / CELL); j <= (s.z + rz) / CELL; j++) { const k = key(i, j), l = grid.get(k); if (l) l.push(s); else grid.set(k, [s]); } }
}
/** Harbours of the present region with their quays and berths. */
export const ports = () => { build(); return PORTS; };
const near: Solid[] = [];
/** Solids within reach of a point; the list is used again by the next call. */
export function solidsNear(x: number, z: number, r: number): Solid[] {
  build(); near.length = 0; if (!grid.size) return near;
  for (let i = Math.floor((x - r) / CELL); i <= (x + r) / CELL; i++) for (let j = Math.floor((z - r) / CELL); j <= (z + r) / CELL; j++) { const l = grid.get(key(i, j)); if (l) for (const s of l) if (!near.includes(s)) { const dx = x - s.x, dz = z - s.z; if (Math.abs(dx * s.ux + dz * s.uz) < s.half + r && Math.abs(dz * s.ux - dx * s.uz) < s.w + r) near.push(s); } }
  return near;
}
export const berthOf = (id: number): Berth | null => ports()[Math.floor(id / PER_PORT)]?.berths[id % PER_PORT] ?? null;
/** Water kept free for visitors: a lane along each berth, and the circle a boat swings in round a buoy. */
export function reserved(x: number, z: number): boolean { return ports().some((p) => p.berths.some((b) => { const dx = x - b.x, dz = z - b.z; if (b.kind === 'buoy') return dx * dx + dz * dz < 42 ** 2; const out = dx * b.nx + dz * b.nz; return out > -1 && out < 19 && Math.abs(dx * Math.sin(b.h) - dz * Math.cos(b.h)) < b.len / 2 + 4; })); }
/** Does a boat of this class belong there? Room to get in and out, water under the keel, and no wider than fits. */
export function suits(b: Berth, s: BoatSpec, draft: number): boolean { return !s.square && (!b.long || s.hull.loa > 22) && (b.kind === 'buoy' ? !!s.flight?.arm || s.hull.loa > 15 || s.hull.chined === 'floats' || s.hull.chined === 'skates' : /* Her wing passes over a bare pontoon, but not over the posts and lamps on it. */ s.hull.chined !== 'skates' && !s.flight?.arm && (s.hull.chined !== 'floats' || b.top < 2.2)) && b.depth >= draft + (b.kind === 'buoy' ? 1 : 0.4) && (b.kind === 'buoy' || b.len >= s.hull.loa + 1.5) && (s.hull.chined !== 'floats' || !b.posts || [1, -1].every((d) => between(b, 0, d, b.len / 2 - s.hull.loa / 2 - 0.3) !== null)); }
