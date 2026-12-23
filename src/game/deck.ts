import type { BoatSim } from '../sim/boat.ts';
import { derive, type BoatId, type BoatSpec } from '../sim/boats.ts';
import { clamp } from '../sim/math.ts';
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
}
type Box = [x0: number, x1: number, z0: number, z1: number];
const BODY = 0.2;
const decks = new Map<BoatId, Deck>();

export function deckOf(s: BoatSpec): Deck {
  const old = decks.get(s.id); if (old) return old;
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
  const j = b.spec.jib, S = b.sails.find((q) => q.kind === 'jib'); if (!j || !S || b.spec.flight || b.spec.hull.loa < 6) return null;
  return [j.x, 0, j.x - Math.cos(S.beta) * j.foot, -Math.sin(S.beta) * j.foot];
}
/** Clear height under the boom and the foot of the main, or 9 away from them. */
export function headroom(b: BoatSim, x: number, z: number, floor: number) {
  const m = b.spec.main, beta = b.sails[0].beta, dx = x - m.x, dz = z, along = -dx * Math.cos(beta) - dz * Math.sin(beta), off = Math.abs(-dx * Math.sin(beta) + dz * Math.cos(beta));
  return along < 0.15 || along > m.foot * 1.08 || off > 0.55 ? 9 : m.y - 0.16 - floor + Math.max(0, off - 0.3) * 1.2;
}

const G = 0.2;
/** Way across the deck around whatever stands on it, as a list of points without the start. Empty if there is none. */
export function route(d: Deck, s: BoatSpec, x0: number, z0: number, x1: number, z1: number, wall?: Wall | null): [number, number][] {
  const L = s.hull.loa, nx = Math.ceil(L / G) + 1, nz = Math.ceil(s.hull.beam / G) + 3, X = (i: number) => i * G - L / 2, Z = (j: number) => (j - (nz - 1) / 2) * G, N = nx * nz;
  const near = (x: number, z: number) => { let k = -1, best = 1e9; for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const e = Math.hypot(X(i) - x, Z(j) - z) + Math.abs(d.floor(X(i), Z(j)) - d.floor(x, z)) * 0.8; if (e < best && d.free(X(i), Z(j))) { best = e; k = i * nz + j; } } return k; };
  const a = near(x0, z0), b = near(x1, z1); if (a < 0 || b < 0) return [];
  const cost = new Float32Array(N).fill(1e9), from = new Int32Array(N).fill(-1), shut = new Uint8Array(N), open = [a]; cost[a] = 0; const bi = Math.floor(b / nz), bj = b % nz, h = (k: number) => Math.hypot(Math.floor(k / nz) - bi, (k % nz) - bj) * G;
  while (open.length) {
    let m = 0; for (let i = 1; i < open.length; i++) if (cost[open[i]] + h(open[i]) < cost[open[m]] + h(open[m])) m = i;
    const k = open.splice(m, 1)[0]; if (k === b) break; if (shut[k]) continue; shut[k] = 1; const i = Math.floor(k / nz), j = k % nz;
    for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) {
      const u = i + p, v = j + q, n = u * nz + v; if ((!p && !q) || u < 0 || v < 0 || u >= nx || v >= nz || shut[n] || !passable(d, X(i), Z(j), X(u), Z(v), wall)) continue;
      const c = cost[k] + Math.hypot(p, q) * G + Math.abs(d.floor(X(u), Z(v)) - d.floor(X(i), Z(j))) * 0.9; if (c < cost[n]) { cost[n] = c; from[n] = k; open.push(n); }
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
