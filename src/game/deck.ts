import type { BoatSim } from '../sim/boat.ts';
import { derive, type BoatId, type BoatSpec } from '../sim/boats.ts';
import { clamp, smooth } from '../sim/math.ts';
import { SKI, YACHT } from '../sim/motorHulls.ts';
import { GLIDER } from '../sim/gliderShape.ts';
import { PLANE } from '../sim/seaplaneShape.ts';
import { RACER } from '../sim/racerShape.ts';
import { COCKPIT } from '../sim/rib.ts';
import { BREAK, BarqueShape, WHEEL } from '../render/barqueHull.ts';
import { hands } from '../render/barqueCrew.ts';
import { MASTS } from '../sim/barque.ts';
import { wheelAt } from '../render/boatParts.ts';
import { TRENCH, trench } from '../render/crew.ts';
import { linesOf, opening } from '../render/dragonParts.ts';
import { deckAt, mastRadius, zonesOf } from '../render/rigging.ts';

/** Where feet can go on each class. Everything in body axes: x forward, z to starboard. */
export interface Deck {
  /** Height of whatever is underfoot. */
  floor(x: number, z: number): number;
  /** Room for a person: inside the lifelines and clear of mast, wheels and hood. */
  free(x: number, z: number): boolean;
  /** Highest step up or down that a person takes, metres. */
  step: number;
  /** Too small to walk about: people shift their weight and change places. */
  dinghy: boolean;
  /** On the ship: the rail to hold on to at x, as half breadth and height, and the houses a camera must keep out of. */
  rail?(x: number): [half: number, y: number]; houses?: House[];
}
export type House = [x0: number, x1: number, half: number, top: number];
type Box = [x0: number, x1: number, z0: number, z1: number];
const BODY = 0.2;
const decks = new Map<BoatId, Deck>();

export function deckOf(s: BoatSpec): Deck {
  const old = decks.get(s.id); if (old) return old; if (s.square || s.engine) { const d = s.square ? ship(s) : s.id === 'yacht80' ? yacht() : s.id === 'jetski' ? ski() : s.id === 'seaplane' ? cabin() : s.id === 'glider' ? tandem() : s.id === 'racer' ? single() : rib(); decks.set(s.id, d); return d; }
  const sh = derive(s.id).shape, L = s.hull.loa, S = (x: number) => clamp(x / L + 0.5, 0, 1), top = deckAt(sh, zonesOf(s.id)), blocks: Box[] = [], cup = s.id === 'ac75';
  // Mast and the lines around its foot; wheels; hood; grinder.
  const mr = mastRadius(s) + 0.06; blocks.push([s.mast.x - mr, s.mast.x + mr, -mr, mr]);
  let floor = top;
  if (L > 9 && !cup) { const w = wheelAt(s, (q) => sh.sheer(q)); for (const z of w.z ? [-w.z, w.z] : [0]) blocks.push([w.x - 0.1, w.x + 0.22, z - w.r, z + w.r]); if (w.z) floor = (x, z) => (Math.abs(x - w.x) < 0.75 && Math.abs(Math.abs(z) - w.z) < 0.6 ? w.floor : top(x, z)); }
  if (s.id === 'comfortina39') blocks.push([-2.31, -0.86, -0.98, 0.98]);
  if (s.id === 'swan60') blocks.push([-3.5, -3.2, -0.3, 0.3]);
  // Floorboards in the well, the cuddy top forward of it.
  if (s.id === 'dragon') { const D = linesOf(sh); floor = (x, z) => (Math.abs(z) < opening(x) ? (x < -0.12 ? 0.12 : D.deck(x, 0) + 0.2) : D.deck(x, z)); }
  // On the racing foiler the foot of the main sweeps the deck: people cross behind it.
  const x0 = trench(s, 0).x - 0.75, x1 = trench(s, 3).x + 0.9;
  if (cup) floor = (x, z) => { const a = Math.abs(z) / sh.half(S(x)); return sh.sheer(S(x)) - (x > x0 && x < x1 && a > TRENCH.w0 && a < TRENCH.w1 ? TRENCH.floor : 0); };
  const edge = L > 9 ? 0.2 : 0.06, d: Deck = {
    floor, step: cup ? 1.05 : 0.56, dinghy: L < 6,
    free(x, z) {
      const a = Math.abs(z); if (x < -L / 2 + 0.3 || x > L / 2 - 0.45) return false;
      if (cup) { const h = sh.half(S(x)); return a < h * TRENCH.w1 - BODY && ((x > x0 + BODY && x < x1 - BODY && a > h * TRENCH.w0 + BODY) || (x > x0 - 0.9 && x < x0 + 0.6)); }
      if (a > Math.max(sh.half(S(x)) * 0.96 - BODY - edge, 0.12)) return false;
      for (const b of blocks) if (x > b[0] - BODY && x < b[1] + BODY && z > b[2] - BODY && z < b[3] + BODY) return false;
      return true;
    },
  };
  decks.set(s.id, d); return d;
}
/** The coach's boat: a flat floor between the tubes, with console, saddles and cool box down the middle. */
function rib(): Deck {
  const C = COCKPIT, top = derive('rib').shape, blocks: Box[] = [[C.console.x0 - 0.1, C.box.x1, -C.console.half, C.console.half], ...C.jockeys.map((x): Box => [x - 0.3, x + 0.24, -C.half, C.half]), [-3, C.aft + 0.2, -1, 1]];
  return {
    step: 0.56, dinghy: false, floor: (x, z) => (Math.abs(z) > C.inner ? top.sheer(x / 6.3 + 0.5) : x > C.step.x ? C.step.y : C.floor),
    free: (x, z) => Math.abs(z) < 0.62 - smooth(0.9, 2.3, x) * 0.35 && x < 2.2 && !blocks.some((b) => x > b[0] - BODY && x < b[1] + BODY && z > b[2] - BODY + 0.02 && z < b[3] + BODY - 0.02),
  };
}
/**
 * The motor yacht on three levels. Each place has one floor: the flybridge over the saloon, the aft deck behind it, side decks
 * leading forward, a platform at the stern. Stairs and steps are ramps between them.
 */
function yacht(): Deck {
  const Y = YACHT, { stairs: S, steps: T, fly: F, platform: P } = Y, sh = derive('yacht80').shape, half = (x: number) => sh.half(clamp(x / 24.4 + 0.5, 0, 1)), EDGE = -8.35, SIDE = 2.46;
  const box = (b: { x0: number; x1: number; z0: number; z1: number }): Box => [b.x0, b.x1, b.z0, b.z1], arch = (z: number): Box => [Y.arch.x - 0.5, Y.arch.x + 0.4, z - 0.12, z + 0.12];
  const up: Box[] = [box(Y.console), box(Y.dinette), box(Y.bar), box(Y.pad), arch(-Y.arch.half), arch(Y.arch.half), [0.18, 0.85, 0.38, 1.6], [-0.2, 1.85, -1.92, -0.36], [EDGE, S.x1 - 0.35, S.z0, S.z1 + 0.05]], low: Box[] = [box(Y.sofa), [Y.table.x - Y.table.a, Y.table.x + Y.table.a, Y.table.z - Y.table.b, Y.table.z + Y.table.b]], fore: Box[] = [[2, Y.lounge.x1, -Y.lounge.half, Y.lounge.half], [Y.windlass - 0.4, Y.windlass + 0.5, -0.3, 0.3]];
  const on = (x: number, z: number) => (z > S.z0 && z < S.z1 && x > S.x0 && x < S.x1 ? 'stairs' : Math.abs(z) > SIDE - 0.02 && x > T.x1 || x > F.x1 ? 'side' : x > EDGE ? 'fly' : x > T.x1 ? 'aft' : x > T.x0 ? 'steps' : 'platform');
  const clear = (l: Box[], x: number, z: number) => !l.some((b) => x > b[0] - BODY && x < b[1] + BODY && z > b[2] - BODY && z < b[3] + BODY);
  return {
    step: 0.56, dinghy: false, houses: [[Y.saloon.x0, Y.saloon.x1, Y.saloon.half, F.y - 0.1]],
    floor: (x, z) => { switch (on(x, z)) { case 'stairs': return Y.aft.y + ((x - S.x0) / (S.x1 - S.x0)) * (F.y - Y.aft.y); case 'side': return x < Y.aft.x1 ? Math.max(Y.aft.y, Y.deck(x) - 0.12 * (Y.aft.x1 - x)) : x > Y.lounge.x0 && x < Y.lounge.x1 && Math.abs(z) < Y.lounge.half ? Y.lounge.y : Y.deck(x); case 'fly': return F.y; case 'aft': return Y.aft.y; case 'steps': return P.y + ((x - T.x0) / (T.x1 - T.x0)) * (Y.aft.y - P.y); default: return P.y; } },
    free(x, z) {
      const a = Math.abs(z);
      switch (on(x, z)) {
        case 'stairs': return z > S.z0 + 0.1 && z < S.z1 - 0.1;
        case 'side': return x < 10.9 && a < half(x) - 0.13 && (x > F.x1 + 2.3 || a > SIDE) && (x < F.x1 || clear(fore, x, z));
        case 'fly': return a < F.half - BODY && x < F.x1 - 0.25 && clear(up, x, z);
        case 'aft': return a < Y.aft.half - 0.1 && clear(low, x, z);
        case 'steps': return a > T.z0 + 0.1 && a < T.z1 - 0.05;
        default: return x > P.x0 + 0.25 && a < P.half - BODY;
      }
    },
  };
}
/** The jetski: a saddle and two footwells. People change places, nobody walks. */
const ski = (): Deck => ({ step: 0.56, dinghy: true, floor: (_, z) => (Math.abs(z) < SKI.half ? SKI.saddle : SKI.floor), free: (x, z) => x > SKI.well.x0 && x < SKI.well.x1 && Math.abs(z) < SKI.well.z1 });
/** One seat, and a hole just wide enough for it. */
const single = (): Deck => ({ step: 0.56, dinghy: true, floor: () => RACER.seats[0].y, free: (x, z) => Math.abs(x - RACER.seats[0].x) < 0.1 && Math.abs(z) < 0.1 });
/** Two seats under one canopy, and nowhere to go. */
const tandem = (): Deck => ({ step: 0.56, dinghy: true, floor: () => GLIDER.seats[0].y, free: (x, z) => x > GLIDER.seats[1].x - 0.4 && x < GLIDER.seats[0].x + 0.4 && Math.abs(z) < 0.2 });
/** The seaplane: six seats, and nobody gets up in the air. */
const cabin = (): Deck => ({ step: 0.56, dinghy: true, floor: () => PLANE.seats[0].y, free: (x, z) => x > PLANE.cabin.x0 && x < PLANE.cabin.x1 && Math.abs(z) < PLANE.cabin.half - 0.1 });
/** The tall ship: a waist between two raised decks, with ladders on either side, and a great deal in the way. */
function ship(s: BoatSpec): Deck {
  // Half breadth and rail height every ten centimetres: finding a way asks for them a hundred thousand times.
  const sh = new BarqueShape(s.hull, derive(s.id).shape.tc), table = (f: (x: number) => number) => { const t = Float32Array.from({ length: 822 }, (_, i) => f(i / 10 - 41)); return (x: number) => { const q = clamp((x + 41) * 10, 0, 820), i = Math.floor(q); return t[i] + (t[i + 1] - t[i]) * (q - i); }; };
  const rail = table((x) => sh.rail(x)), half = table((x) => sh.at(x, sh.rail(x))), blocks: Box[] = [], both = (x: number, z: number, a: number, b = a) => { for (const q of [-z, z]) blocks.push([x - a, x + a, q - b, q + b]); };
  const houses: House[] = ([[-27.6, -24.6, 1.8, 2.2], [-20.6, -15.6, 2.2, 1.2], [-10.8, -4.4, 2.6, 2.15], [9.2, 17.2, 2.5, 2.15]] as const).map(([a, b, h, t]) => [a, b, h, sh.deck(a) + t + 0.1]);
  for (const [a, b, h] of [...houses, [20.9, 23.6, 1.3], [4.2, 7.6, 1.5], [0.2, 2.8, 0.9], [-34.7, -32.5, 0.75], [WHEEL.x - 1.35, WHEEL.x + 0.9, 0.98], [-29.7, -29.1, 0.4], [32.2, 34.1, 1.9], [34, 40, 0.42], [25.5, 25.7, 0.4]]) blocks.push([a, b, -h, h]);
  for (const m of Object.values(MASTS)) { blocks.push([m.x - 0.5, m.x + 0.5, -0.5, 0.5]); if (m !== MASTS.mizzen) blocks.push([m.x - 1.75, m.x - 1.45, -1.4, 1.4]); }
  both(29.6, 0, 0.62); both(-36.6, 0, 0.62); both(18.3, 3.4, 0.62); both(2.9, 3.6, 0.62); both(36.2, 1.5, 0.55, 0.25); both(34.6, 0.85, 0.5, 0.2); both(27.4, 4.2, 0.55, 0.25); both(-37.6, 2.6, 0.55, 0.25); both(-14.6, 4.9, 0.55, 0.25); both(27, 1.9, 0.35);
  // Life rafts, davits, and the boats, which hang low over the poop.
  for (const x of [-37.4, 19.6, 21.2]) both(x, half(x) - 1.05, 0.75, 0.38); for (const x of [-19.7, -14.7, -10.5, -5.5]) both(x, half(x) - 0.85, 0.12); both(-17.2, half(-17.2) - 0.1, 3.8, 1.15);
  // Her own hands stay where they work; only the two at the wheels make room.
  for (const h of hands(sh)) if (h.job !== 'helm') blocks.push([h.x - 0.2, h.x + 0.2, h.z - 0.2, h.z + 0.2]);
  return {
    step: 0.56, dinghy: false, houses, rail: (x) => [half(x) - 0.1, rail(x) + (x < BREAK.poop || x > BREAK.fore ? 1.09 : 0.05)],
    floor(x, z) {
      const y = rail(x) + sh.deck(0, z) - sh.rail(0) + (x > BREAK.fore || x < BREAK.poop ? 1.1 : 0), k = x < 0 ? x - BREAK.poop : BREAK.fore - x; if (k <= 0 || k > 1.3 || Math.abs(Math.abs(z) - 3.6) > 0.45) return y;
      return y + (1 - k / 1.3) * 1.1;
    },
    free(x, z) {
      if (x < -39 || x > 37.8 || Math.abs(z) > half(x) - 0.62) return false;
      for (const b of blocks) if (x > b[0] - BODY && x < b[1] + BODY && z > b[2] - BODY && z < b[3] + BODY) return false;
      return true;
    },
  };
}
/** How far back from a head at (x, y, z) a camera can go before it is inside a deckhouse. `up` is its climb per metre. */
export function clearance(d: Deck, x: number, y: number, z: number, dx: number, dz: number, up: number, r: number) {
  if (d.houses) for (let q = 0.2; q < r; q += 0.1) for (const h of d.houses) if (x + dx * q > h[0] - 0.4 && x + dx * q < h[1] + 0.4 && Math.abs(z + dz * q) < h[2] + 0.4 && y + up * q < h[3] + 0.3) return Math.max(0.35, q - 0.1);
  return r;
}
/** One stride from here to there: free, no wall to climb, and not through the headsail. */
export function passable(d: Deck, x0: number, z0: number, x1: number, z1: number, wall?: Wall | null) {
  return d.free(x1, z1) && Math.abs(d.floor(x1, z1) - d.floor(x0, z0)) <= d.step && !(wall && crosses(wall, x0, z0, x1, z1));
}
export type Wall = [x0: number, z0: number, x1: number, z1: number];
function crosses(w: Wall, a: number, b: number, c: number, d: number) {
  const s = (x: number, z: number) => (w[2] - w[0]) * (z - w[1]) - (w[3] - w[1]) * (x - w[0]), t = (x: number, z: number) => (c - a) * (z - b) - (d - b) * (x - a);
  return s(a, b) > 0 !== s(c, d) > 0 && t(w[0], w[1]) > 0 !== t(w[2], w[3]) > 0;
}
/** Foot of the headsail, as a line on deck nobody walks through. */
export function headsail(b: BoatSim): Wall | null {
  const j = b.spec.jib, S = b.sails.find((q) => q.kind === 'jib'); if (!j || !S || b.spec.flight || b.spec.square || b.spec.hull.loa < 6) return null;
  return [j.x, 0, j.x - Math.cos(S.beta) * j.foot, -Math.sin(S.beta) * j.foot];
}
/** Clear height under the boom and the foot of the main, or 9 away from them. */
export function headroom(b: BoatSim, x: number, z: number, floor: number) {
  if (b.spec.engine) return 9;
  const m = b.spec.main, beta = b.sails[0].beta, dx = x - m.x, dz = z, along = -dx * Math.cos(beta) - dz * Math.sin(beta), off = Math.abs(-dx * Math.sin(beta) + dz * Math.cos(beta));
  return along < 0.15 || along > m.foot * 1.08 || off > 0.55 ? 9 : m.y - 0.16 - floor + Math.max(0, off - 0.3) * 1.2;
}

/** Floor heights on the grid that ways are looked for on, NaN where nobody can stand. */
const grids = new WeakMap<Deck, Float32Array>();
/** Way across the deck around whatever stands on it, as a list of points without the start. Empty if there is none. */
export function route(d: Deck, s: BoatSpec, x0: number, z0: number, x1: number, z1: number, wall?: Wall | null): [number, number][] {
  const L = s.hull.loa, G = s.square ? 0.3 : 0.2, nx = Math.ceil(L / G) + 1, nz = Math.ceil(s.hull.beam / G) + 3, X = (i: number) => i * G - L / 2, Z = (j: number) => (j - (nz - 1) / 2) * G, N = nx * nz;
  let F = grids.get(d)!; if (!F) { F = new Float32Array(N); for (let k = 0; k < N; k++) { const x = X(Math.floor(k / nz)), z = Z(k % nz); F[k] = d.free(x, z) ? d.floor(x, z) : NaN; } grids.set(d, F); }
  const near = (x: number, z: number) => { let k = -1, best = 1e9; const y = d.floor(x, z); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const e = Math.hypot(X(i) - x, Z(j) - z) + Math.abs(F[i * nz + j] - y) * 0.8; if (e < best) { best = e; k = i * nz + j; } } return k; };
  const a = near(x0, z0), b = near(x1, z1); if (a < 0 || b < 0) return [];
  const cost = new Float32Array(N).fill(1e9), sum = new Float32Array(N), from = new Int32Array(N).fill(-1), shut = new Uint8Array(N), open = [a]; cost[a] = 0; let steps: number; const bi = Math.floor(b / nz), bj = b % nz, h = (k: number) => Math.hypot(Math.floor(k / nz) - bi, (k % nz) - bj) * G;
  while (open.length) {
    let m = 0; for (let i = 1; i < open.length; i++) if (sum[open[i]] < sum[open[m]]) m = i;
    const k = open.splice(m, 1)[0]; if (k === b) break; if (shut[k]) continue; shut[k] = 1; const i = Math.floor(k / nz), j = k % nz;
    for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) {
      const u = i + p, v = j + q, n = u * nz + v; if ((!p && !q) || u < 0 || v < 0 || u >= nx || v >= nz || shut[n] || !((steps = Math.abs(F[n] - F[k])) <= d.step) || (wall && crosses(wall, X(i), Z(j), X(u), Z(v)))) continue;
      const c = cost[k] + Math.hypot(p, q) * G + steps * 0.9; if (c < cost[n]) { if (cost[n] === 1e9) open.push(n); cost[n] = c; sum[n] = c + h(n); from[n] = k; }
    }
  }
  if (from[b] < 0 && a !== b) return [];
  const pts: [number, number][] = []; for (let k = b; k >= 0; k = from[k]) pts.unshift([X(Math.floor(k / nz)), Z(k % nz)]);
  // Pull the string tight where the straight line is clear.
  const out: [number, number][] = []; let i = 0;
  const clear = (p: [number, number], q: [number, number]) => { const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.1); for (let k = 0; k < n; k++) if (!passable(d, p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n, p[0] + ((q[0] - p[0]) * (k + 1)) / n, p[1] + ((q[1] - p[1]) * (k + 1)) / n, wall)) return false; return true; };
  while (i < pts.length - 1) { let j = pts.length - 1; while (j > i + 1 && !clear(pts[i], pts[j])) j--; out.push(pts[j]); i = j; }
  return out;
}
