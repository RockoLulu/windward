import { BoatSim } from './boat.ts';
import { BOATS, type BoatId, type UpgradeId, type Upgrades } from './boats.ts';
import { DEG, clamp, table, wrap } from './math.ts';
import { steerTo } from './pilot.ts';
import { Env, WEATHER } from './weather.ts';
import type { DepthMap } from './world.ts';

const STEP = 5, ROWS = 180 / STEP + 1, DT = 1 / 120;
/** A gybe starts with the wind nearly dead aft; heading up straight away would throw the boat on her side. */
export const GYBE = 162 * DEG;
/** Speeds a boat reaches in the wind and waves of one race, and the time she loses in a turn through the wind. */
export interface Polar {
  /** Wind strengths of the columns, m/s. */
  tws: number[];
  /** Boat speed (m/s) for every wind, in steps of five degrees between her track and the wind: leeway is already in it. */
  v: number[][];
  /** The extra sail pays, for the same grid. */
  kite: boolean[][];
  /** Seconds lost by a tack and a gybe in each wind. */
  tack: number[]; gybe: number[];
}
/** A ship takes minutes where a boat takes seconds. */
export const slowness = (loa: number) => Math.max(1, loa / 25);
/** Upwind, reaching or running. */
export const sector = (j: number) => (j * STEP < 65 ? 0 : j * STEP < 125 ? 1 : 2);
/** Column and share of the next one for a wind. */
const place = (a: number[], w: number): [number, number] => { let i = 0; while (i < a.length - 2 && w > a[i + 1]) i++; return [i, clamp((w - a[i]) / (a[i + 1] - a[i]), 0, 1)]; };
export function speedAt(p: Polar, twa: number, tws: number): number {
  const [i, f] = place(p.tws, tws), r = clamp(Math.abs(twa) / DEG / STEP, 0, ROWS - 1), j = Math.min(ROWS - 2, r | 0), g = r - j, a = p.v[i], b = p.v[i + 1];
  // Below the slowest wind measured, speed falls off with the wind.
  return ((a[j] * (1 - g) + a[j + 1] * g) * (1 - f) + (b[j] * (1 - g) + b[j + 1] * g) * f) * Math.min(1, tws / p.tws[0]);
}
export const kiteAt = (p: Polar, twa: number, tws: number) => { const [i, f] = place(p.tws, tws); return p.kite[i + (f > 0.5 ? 1 : 0)][Math.min(ROWS - 1, Math.round(Math.abs(twa) / DEG / STEP))]; };
export function lossAt(p: Polar, up: boolean, tws: number) { const [i, f] = place(p.tws, tws), a = up ? p.tack : p.gybe; return a[i] * (1 - f) + a[i + 1] * f; }
/** Angle off the wind that gains most to windward (`up`) or to leeward. */
export function bestAngle(p: Polar, up: boolean, tws: number): number {
  let best = 0, top = 0; for (let a = up ? 30 : 95; a <= (up ? 85 : 180); a += 1) { const g = speedAt(p, a * DEG, tws) * Math.cos(a * DEG) * (up ? 1 : -1); if (g > top) { top = g; best = a; } } return best * DEG;
}

/** Sail plan for a steady course: board half up when running, reefs taken when the boat lies over too far. */
export function crew(b: BoatSim, s: { heel: number; clock: number }, dt: number, kite: boolean) {
  const c = b.c, a = Math.abs(b.twa) / DEG; c.autoTrim = c.autoHike = true; c.kite = kite; c.board = b.spec.board.type === 'daggerboard' && a > 120 ? 0.55 : 0;
  s.heel += (Math.abs(b.heel) / DEG - s.heel) * Math.min(1, dt * 0.25); s.clock -= dt; if (!b.spec.reefs || s.clock > 0) return; const over = s.heel - b.spec.heelTarget;
  if (over > 1.5 && c.reef < b.spec.reefs) { c.reef++; s.clock = 12; } else if (over < -9 && a < 100 && c.reef > 0) { c.reef--; s.clock = 12; }
}

/** Waves that go with a steady wind: the swell of the weather it belongs to. */
const swell = (w: number) => { const l = Object.values(WEATHER).filter((q) => !q.rare).sort((a, b) => a.wind - b.wind); return table(l.map((q) => q.wind), l.map((q) => q.swell), w); };

/**
 * Sails the simulated boat through every angle in steady winds: `hold` seconds on each, then a series of tacks and gybes.
 * Yields now and then so that the caller can do something else.
 */
export function* measure(id: BoatId, up: Upgrades, tws: number[], hold = 40, turns = 6, map?: DepthMap): Generator<number, Polar> {
  const slow = slowness(BOATS[id].hull.loa); hold *= slow;
  const env = new Env({ seed: 1, weather: 'fair', windFrom: 0, hour: 12, dayRate: 0 }, map), out: Polar = { tws, v: [], kite: [], tack: [], gybe: [] }; let t = 0, n = 0;
  for (const w of tws) {
    const sea = { ...WEATHER.fair, wind: w, swell: swell(w) }; env.weatherAt = () => sea; env.wind = (_x, _z, o) => { o.x = 0; o.z = w; o.speed = w; o.from = 0; return o; };
    const col = new Array<number>(ROWS).fill(0), kit = new Array<boolean>(ROWS).fill(false), b = new BoatSim('tank', id, up), fly = !!b.spec.flight, s = { heel: 0, clock: 6 };
    const run = function* (secs: number, twa: number, kite: boolean): Generator<number, { v: number; a: number; up: number; ok: boolean; held: number }> {
      const m = secs / DT; let x = 0, z = 0, g = 0, c = 0;
      for (let i = 0; i < m; i++) {
        if (i % 4 === 0) { env.setTime((t += DT * 4)); crew(b, s, DT * 4, kite); steerTo(b, wrap(-twa)); }
        b.step(DT, env); b.events.length = 0; if (b.capsized) return { v: 0, a: 0, up: 0, ok: false, held: 0 }; if (Math.abs(b.x) > 800 || Math.abs(b.z) > 800) b.x = b.z = 0; g -= b.vz; if (Math.abs(wrap(b.twa - twa)) < 14 * DEG) { x += b.vx; z -= b.vz; c++; }
        if (++n % 1200 === 0) yield n;
      }
      return { v: Math.hypot(x, z) / Math.max(1, c), a: Math.atan2(Math.abs(x), z) / DEG, up: g / m, ok: true, held: c / m };
    };
    const reach = function* () { b.place(0, 0, -95 * DEG, 2); b.c.reef = 0; s.heel = 0; yield* run((fly ? 40 : 15) * slow ** 2, 95 * DEG, false); };
    const got: [number, number, number][] = [], held: [number, number][] = [], sweep = function* (to: number, kite: boolean) {
      yield* reach(); got.length = 0; const d = Math.sign(to - 95) * STEP;
      for (let a = 95; a !== to + d; a += d) {
        // Knocked off her course by a wave or stopped in the wind, she gets a second try after a fresh start.
        for (let k = 0; k < 2; k++) { yield* run(hold * 0.3, a * DEG, kite); const r = yield* run(hold, a * DEG, kite); if (r.held > 0.5) { got.push([r.a, r.v, a]); held.push([r.a, a]); break; } yield* reach(); }
      }
      got.sort((p, q) => p[0] - q[0]);
      for (let j = 0; j < ROWS; j++) for (let i = 1; i < got.length; i++) { const [p, q] = [got[i - 1], got[i]], f = (j * STEP - p[0]) / (q[0] - p[0] || 1); if (f < 0 || f > 1) continue; const v = p[1] + (q[1] - p[1]) * f; if (v > col[j]) { col[j] = v; kit[j] = kite; } }
      if (to > 95 && got.length) { const e = got[got.length - 1]; for (let j = Math.ceil(e[0] / STEP); j < ROWS; j++) if (e[1] > col[j]) { col[j] = e[1]; kit[j] = kite; } }
      // Closer to the wind than she can sail she only pinches.
      if (to < 95 && got.length) for (let j = 0; j * STEP < got[0][0]; j++) col[j] = got[0][1] * ((j * STEP) / got[0][0]) ** 4;
    };
    yield* sweep(30, false); yield* sweep(180, false); if (b.spec.kite) yield* sweep(180, true);
    // An angle she would not hold lies between its neighbours.
    for (let j = 1, i = 0; j < ROWS; j++) if (col[j]) { for (let k = i + 1; i && k < j; k++) col[k] = col[i] + ((col[j] - col[i]) * (k - i)) / (j - i); i = j; }
    // Waves and gusts of luck: even out neighbouring angles. An angle that cannot be held is worth little.
    for (let j = 19; j < ROWS; j++) if (!col[j]) { col[j] = col[j - 1] * 0.7; kit[j] = kit[j - 1]; }
    out.v.push(col.map((v, j) => (j > 9 && j < ROWS - 1 ? (col[j - 1] + 2 * v + col[j + 1]) / 4 : v))); out.kite.push(kit);
    if (turns) for (const windward of [true, false]) {
      const one: Polar = { ...out, tws: [w, w + 1], v: [out.v[out.v.length - 1], col], kite: [kit, kit] }, best = bestAngle(one, windward, w), a = held.reduce((p, q) => (Math.abs(q[0] - best / DEG) < Math.abs(p[0] - best / DEG) ? q : p), [0, best / DEG])[1] * DEG, k = !windward && kiteAt(one, best, w), T = (fly ? 45 : 30) * slow ** 2, side = windward ? 1 : -1; yield* reach(); yield* run(15 * slow ** 2, a, k);
      const steady = (yield* run(T * 2, a, k)).up * side; let g = 0, d = 1, m = 0; for (let i = 0; i < turns; i++) { d = -d; let r = null; if (!windward) { r = yield* run(5, d * Math.max(a, GYBE), k); g += r.up * side * 5; } const L = windward ? T : T - 5; if (!r || r.ok) r = yield* run(L, d * a, k); if (!r.ok) { yield* reach(); yield* run(15, d * a, k); } g += r.up * side * L; m++; }
      (windward ? out.tack : out.gybe).push(steady > 0.05 ? clamp(T - g / m / steady, 1, T) : T);
    }
  }
  // In gusts and shifts no boat keeps up the speeds of a steady wind: see how much is left of them, and take that off.
  // The better of two tries counts: a knock-down or a fall off the foils is bad luck, not her speed.
  const real = [0.8, 0.8, 0.8];
  for (const [seed, k] of [[5, 0.4], [77, 0.6]]) {
    const w = tws[Math.round((tws.length - 1) * k)], sea = { ...WEATHER.fair, wind: w, swell: swell(w) }, air = new Env({ seed, weather: 'fair', windFrom: 0, hour: 12, dayRate: 0 }, env.map); air.weatherAt = () => sea;
    for (const twa of [bestAngle(out, true, w), 95 * DEG, bestAngle(out, false, w)]) {
      const b = new BoatSim('tank', id, up), s = { heel: 0, clock: 6 }, kite = kiteAt(out, twa, w), q = [0, 0], z = sector(Math.round(twa / DEG / STEP)), lee = twa < 1.2 ? 4 * DEG : 0; b.place(0, 0, -95 * DEG, 2); b.wind.from = 0;
      for (let i = 0, m = (hold * 3 + 30 * slow ** 2) / DT; i < m; i++) {
        if (i % 4 === 0) { air.setTime(i * DT); crew(b, s, DT * 4, kite && i * DT > 20); steerTo(b, b.wind.from - (i * DT < 20 ? 95 * DEG : twa - lee)); }
        b.step(DT, air); b.events.length = 0; if (b.capsized) break; if (Math.abs(b.x) > 1200 || Math.abs(b.z) > 1200) b.x = b.z = 0;
        if (i * DT > 30 * slow ** 2 && i % 12 === 0) { q[0] += b.sog; q[1] += speedAt(out, wrap(b.wind.from - b.course), b.tws); } if (++n % 1200 === 0) yield n;
      }
      if (q[1]) real[z] = clamp(q[0] / q[1], real[z], 1);
    }
  }
  out.v = out.v.map((c) => c.map((v, j) => v * real[sector(j)]));
  return out;
}

/** Winds that the tables in polars.ts are made for. */
export const WINDS = [1.5, 2.5, 3.5, 4.2, 5, 6.5, 8, 10, 13, 17, 23];
/** A boat's table as it is kept: speeds in cm/s, a mark for each angle that wants the extra sail, and what each upgrade at its best does to the speed upwind, reaching and running. */
export interface Table { v: number[][]; kite: string[]; tack: number[]; gybe: number[]; ups: Record<UpgradeId, [number, number, number]> }
export const pack = (p: Polar): Omit<Table, 'ups'> => ({ v: p.v.map((c) => c.map((v) => Math.round(v * 100))), kite: p.kite.map((c) => c.map((k) => (k ? 'k' : '.')).join('')), tack: p.tack.map((t) => Math.round(t * 10) / 10), gybe: p.gybe.map((t) => Math.round(t * 10) / 10) });
/** Table of a boat with the given upgrades. */
export function unpack(t: Table, up: Upgrades): Polar {
  // Surfing makes the running figures too uneven to read a few per cent from: what an upgrade does on a reach has to serve there.
  const k = [0, 1, 1].map((q) => (Object.keys(up) as UpgradeId[]).reduce((f, u) => f * (1 + Math.max(0, (t.ups[u]?.[q] ?? 1) - 1) * (up[u] / 3)), 1));
  return { tws: WINDS, v: t.v.map((c) => c.map((v, j) => (v / 100) * k[sector(j)])), kite: t.kite.map((c) => [...c].map((q) => q === 'k')), tack: t.tack, gybe: t.gybe };
}
