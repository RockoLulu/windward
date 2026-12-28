import type { BoatSim } from './boat.ts';
import type { HullShape } from './boats.ts';
import type { Env } from './weather.ts';
import { G, RHO_A, RHO_W, clamp, lerp, smooth } from './math.ts';

/**
 * What every motor boat is made of. There are no sails here. What holds her up at speed is water being thrown
 * aside by the bottom, worked out in slices along the hull; what drives her is up to the boat: see rib.ts, yacht.ts, jetski.ts.
 */
export interface EngineSpec {
  /** Leg on the transom, two shafts with rudders behind them, a pump that throws a jet, or a propeller in the air. */
  drive: 'outboard' | 'shafts' | 'jet' | 'air' | 'soar' | 'race';
  /** Centre of gravity along the hull; the engine keeps it well aft. */
  cg: number;
  /** Propeller or nozzle diameter, metres, and turns of the engine for one of the propeller. */
  prop: number; gear: number;
  /** Most torque of the engine, Nm, full revs and idle, per minute. */
  torque: number; rpm: number; idle: number;
}
/** Lever travel either side of neutral that does nothing: the detent. */
export const DETENT = 0.08;
/** Lever position on a scale of 0..1 with neutral at `REST`, and back; near neutral it falls into the detent. */
export const REST = 0.28;
export const leverAt = (v: number) => (Math.abs(v - REST) < 0.035 ? 0 : v > REST ? lerp(DETENT, 1, (v - REST - 0.035) / (1 - REST - 0.035)) : -lerp(DETENT, 1, (REST - 0.035 - v) / (REST - 0.035)));
export const leverPos = (m: number) => (Math.abs(m) < DETENT ? REST : m > 0 ? lerp(REST + 0.035, 1, (m - DETENT) / (1 - DETENT)) : lerp(REST - 0.035, 0, (-m - DETENT) / (1 - DETENT)));

const N = 10;
/** Seconds over which a blow is spread: hull and water both give a little. */
const LAG = 0.035;
/** Thrust and torque of a propeller: value standing still, and the advance at which it fades out. */
export const KT = 0.52, KT0 = 1.68, KQ = 0.14, KQ0 = 1.76;

/** How one bottom differs from the next. Speeds are Froude numbers on the waterline. */
export interface Bottom {
  /** Where she starts to lift and where she is carried; half way up the hump, on it, where it lets go and where it has gone; steepest slope ahead and astern. */
  on: [number, number]; hump: [number, number, number, number]; slope: [number, number];
  /** Stern wave that catches up: deceleration it takes, m/s2, metres for each m/s2 beyond, and the most. */
  surge: [number, number, number];
  /** Deepest the keel line counts sideways, height the side force passes at on the plane, and how hard it holds. */
  bite: [number, number, number];
  /** Damping by the water, per kilo: standing still and per m/s, about the axes along, up and across. */
  roll: [number, number]; yaw: [number, number]; nod: number;
  /** How hard the people on board stand against the lean, N m per kilo, and the area of a transom going first. */
  brace: number; flat: number;
  /** Share of the weight that a chop costs on the plane, and where that pulls. */
  chop: number;
  /** Wind on the topsides: where along and up, and areas from ahead and from abeam, m2 with their drag coefficient. */
  windage: [number, number, number, number];
  /** Seconds over which a blow is spread, when the boat is not a small one. */
  lag?: number;
}
/** What the shapes of planing hulls have in common. */
export interface Chined extends HullShape { chine(s: number): number; chineY(s: number): number }

/** Bottom, engine and wind of a motor boat, summed into one force and one moment in body axes about the reference point. */
export abstract class Motor {
  FX = 0; FY = 0; FZ = 0; TX = 0; TY = 0; TZ = 0;
  /** Engine speed, radians per second. */
  w: number;
  /** Lever as it is set, after the cable: -1 astern .. 1 ahead, 0 out of gear. */
  lever = 0;
  /** Share of air in the propeller. */
  vent = 0;
  /** Tilt of the leg, radians, positive out from the transom. */
  tilt = 0;
  /** Slope of the water she makes herself and climbs: bow wave under the stem, hollow under the stern. */
  climb = 0;
  /** Height of her own stern wave when it catches up with her. */
  surge = 0;
  /** 0 floating .. 1 carried by speed. Upward push of the bottom as a share of the weight, and the hardest blow of late, in g. */
  plane = 0; lift = 0; slam = 0;
  /** Foremost place where the bottom is in the water, for the spray. */
  front = 0;
  protected trim = 0; private was = 0;
  protected readonly b: BoatSim; protected readonly e: EngineSpec; protected readonly P: Bottom; private readonly lag: number;
  protected readonly X = new Float64Array(N); private readonly K = new Float64Array(N); private readonly C = new Float64Array(N); private readonly T = new Float64Array(N); private readonly S = new Float64Array(N); protected readonly ds: number;
  /** Water each slice carries along, kg per metre, a moment late. */
  private readonly M = new Float64Array(2 * N);
  constructor(b: BoatSim, P: Bottom, v: { transom: number }) {
    this.b = b; this.P = P; this.lag = P.lag ?? LAG; const e = this.e = b.spec.engine!, h = b.spec.hull, sh = b.d.shape as Chined; this.w = e.idle / 9.55; this.ds = ((0.97 - v.transom) * h.loa) / N;
    for (let i = 0; i < N; i++) { const s = v.transom + ((i + 0.5) / N) * (0.97 - v.transom), k = sh.keel(s), c = Math.max(0.04, sh.chine(s)); this.X[i] = sh.x(s); this.K[i] = k; this.C[i] = c; this.T[i] = Math.max(0.2, (sh.chineY(s) - k) / c); this.S[i] = (sh.keel(s + 0.01) - sh.keel(s - 0.01)) / (0.02 * h.loa); }
  }
  get rpm() { return this.w * 9.55; }
  /** Revs as a share of full. */
  get revs() { return this.w * 9.55 / this.e.rpm; }
  /** Propeller or nozzle, in body axes. */
  get px() { return this.b.spec.board.x; }
  get py() { return this.b.spec.board.yTop - this.b.spec.board.span * 0.62; }
  /** What her own waves add to the surface at a place along the hull. */
  own(x: number) { return this.climb * x + this.surge * clamp(0.5 - x / this.b.spec.hull.loa, 0, 1); }
  reset() { this.w = this.e.idle / 9.55; this.lever = this.vent = this.tilt = this.climb = this.surge = this.plane = this.slam = this.lift = this.trim = 0; this.M.fill(0); this.was = this.b.stw; }
  protected add(x: number, y: number, z: number, fx: number, fy: number, fz: number) { this.FX += fx; this.FY += fy; this.FZ += fz; this.TX += y * fz - z * fy; this.TY += z * fx - x * fz; this.TZ += x * fy - y * fx; }

  /** u, v, w: speed through the water ahead, down through the hull's own up axis, and to starboard. */
  step(dt: number, u: number, vY: number, v: number, hNow: Float64Array, hRate: Float64Array, chop: number) {
    this.FX = this.FY = this.FZ = this.TX = this.TY = this.TZ = 0;
    const b = this.b, P = this.P, { R, wx, wy, wz } = b, h = b.spec.hull, k = b.mods, cg = b.cg0y, m = b.mass, au = Math.abs(u), up = Math.max(0.2, R[4]);
    // --- the hole she makes: at hump speed the stern sits in it and the bow points at the sky
    const fn = au / Math.sqrt(G * h.lwl), acc = (this.was - u) / dt; this.was = u;
    this.plane += (smooth(P.on[0], P.on[1], u / Math.sqrt(G * h.lwl)) - this.plane) * Math.min(1, dt * 3);
    this.climb += ((u > 0 ? P.slope[0] : P.slope[1]) * smooth(P.hump[0], P.hump[1], fn) * (1 - 0.92 * smooth(P.hump[2], P.hump[3], fn)) * Math.min(1, b.sub) - this.climb) * Math.min(1, dt * 1.8);
    this.surge += (clamp((acc - P.surge[0]) * P.surge[1], 0, P.surge[2]) * smooth(0.6, 1.3, fn + this.surge * 5) - this.surge) * Math.min(1, dt * (acc > P.surge[0] ? 2.5 : 0.8));

    // --- bottom, slice by slice and side by side
    const L = Math.max(1.2, h.lwl * (1 - 0.45 * this.plane)), Cf = (0.075 / (Math.log10(Math.max(2e5, (au * L) / 1.19e-6)) - 2) ** 2) * k.friction * (1 - 0.24 * this.plane); let hit = 0, front = -h.loa / 2;
    for (let i = 0; i < N; i++) {
      const X = this.X[i], Y = this.K[i] - cg, gi = clamp((X / h.loa + 0.46) / 0.23, 0, 3.999), i0 = gi | 0, fi = gi - i0, c = this.C[i], own = this.own(X), yk = b.y + R[3] * X + R[4] * Y;
      for (let s = -1; s < 2; s += 2) {
        const j = i0 * 3 + 1 + s, z = s * c * 0.5, q = Math.abs(z) / (0.42 * h.beam), sea = (a: Float64Array) => lerp(a[j], a[j + 3], fi), at = (a: Float64Array) => lerp(lerp(a[i0 * 3 + 1], a[i0 * 3 + 4], fi), sea(a), q);
        hit += this.beside(i, s, yk, Y, sea(hNow) + own, sea(hRate), vY, u);
        const d = (at(hNow) + own - yk) / up; if (d <= 0) { this.M[i * 2 + (s > 0 ? 1 : 0)] = 0; continue; }
        // A bank to one side lays that half of the bottom flatter on the water and lifts the other clear.
        const t = clamp(this.T[i] + (R[5] / up) * s, 0.12, 2.5), wetB = d * 1.5 / t, w = Math.min(c, wetB), tn = this.T[i], len = Math.sqrt(1 + tn * tn + this.S[i] * this.S[i]);
        const zz = s * w * 0.6, vy = vY + wz * X - wx * zz - at(hRate) * up, vz = v + wx * Y - wy * X, un = u - wz * Y + wy * zz;
        const Vn = (un * this.S[i] - vy + vz * s * tn) / len, id = i * 2 + (s > 0 ? 1 : 0), M = 0.71 * RHO_W * w * w, ahead = i < N - 1 ? this.M[id + 2] : 0, rise = (M - this.M[id]) / this.lag;
        this.M[id] += rise * dt;
        if (Vn > 0) {
          // Throwing the water aside takes force while the wetted width grows, along the hull and in time; past that only the plain push is left.
          let p = Vn * (Math.max(0, M - ahead) * Math.max(0, un) + Math.max(0, rise) * this.ds + RHO_W * this.ds * 0.8 * w * Vn);
          p /= 1 + p / (m * G * 0.7);
          this.add(X, Y + w * tn * 0.5, zz, (-p * this.S[i]) / len, p / len, (-p * s * tn) / len); hit += p / len;
        }
        const wet = this.ds * w * Math.sqrt(1 + tn * tn) * 0.92, Rf = 0.5 * RHO_W * wet * Cf * un * Math.abs(un); this.add(X, Y, zz, -Rf, 0, 0);
        // Keel, strakes and chines hold her sideways, the deeper the better. At speed they push up as much as across, so the force passes close under the centre of gravity.
        const dk = Math.min(d, P.bite[0]); this.add(X, lerp(Y + dk * 0.45, P.bite[1], this.plane), 0, 0, 0, -P.bite[2] * RHO_W * this.ds * dk * (1.15 * Math.abs(vz) + 0.62 * au) * vz);
        if (w > 0.12) front = Math.max(front, X);
      }
    }
    this.front = front; this.lift += (hit / (m * G) - this.lift) * Math.min(1, dt * 6); this.slam = Math.max(this.slam * (1 - dt * 5), hit / (m * G));
    // A flat transom going first digs a hole of its own.
    if (u < 0) this.add(this.X[0], -0.1 - cg, 0, 0.5 * RHO_W * P.flat * u * u * Math.min(1, b.sub), 0, 0);
    const held = Math.min(1, b.sub + this.lift * 0.6); this.TY -= wy * m * (P.yaw[0] + P.yaw[1] * au) * held; this.TX -= wx * m * (P.roll[0] + P.roll[1] * au) * held; this.TZ -= wz * m * P.nod * au * this.plane * held;
    // Those on board stand against the lean, as far as they can.
    this.TX -= m * clamp(b.heel * 1.6 + wx * 0.5, -P.brace, P.brace) * (b.capsized ? 0 : 1);
    // In a chop more of the bottom is wet more of the time.
    this.add(-0.5, -0.2 - cg, 0, -Math.sign(u) * m * G * P.chop * this.plane * Math.min(1.4, chop), 0, 0);

    this.drive(dt, u, v, hNow, chop);

    // --- wind on the topsides, which are most of what she has
    const W = b.wind, ax = R[0] * W.x + R[6] * W.z - (R[0] * b.vx + R[3] * b.vy + R[6] * b.vz), az = R[2] * W.x + R[8] * W.z - (R[2] * b.vx + R[5] * b.vy + R[8] * b.vz), qa = 0.5 * RHO_A * Math.hypot(ax, az);
    this.add(P.windage[0], P.windage[1] - cg, 0, qa * P.windage[2] * ax, 0, qa * P.windage[3] * az);
  }
  /** Boats that are something else altogether: the whole step in place of the usual one, being watched from afar, what counts as turned over, and their weight. */
  whole?(dt: number, env: Env): void; hold?(heading: number): void; /** Settles small differences with the device that owns her. */ agree?(p: number[], o: number, k: number): void; follow?(p: number[], age: number, dt: number, env: Env): void; upset?(): void; get mass(): number | undefined { return undefined; }
  /** Off the water altogether. */
  get airborne() { return false; }
  /** Whatever else at the side of a slice touches the water: returns how hard it pushes up. */
  protected beside(_i: number, _s: number, _yk: number, _Y: number, _sea: number, _rate: number, _vY: number, _u: number) { return 0; }
  /** Engine, propeller and rudder: adds its forces. */
  protected abstract drive(dt: number, u: number, v: number, hNow: Float64Array, chop: number): void;
  /** Height of the water over a place on the centre line, her own waves and all. */
  protected over(X: number, hNow: Float64Array) { return lerp(hNow[1], hNow[4], clamp((X / this.b.spec.hull.loa + 0.46) / 0.23, 0, 1)) + this.own(X); }
  /** Where the people on board put their weight, as `Controls.hike`. */
  weight() { return 0; }
  /** Numbers in `pack()`. The first six are the same on every boat. */
  get packed() { return 6; }
  /** Compact state for the network, and back. */
  pack() { const r = (v: number) => Math.round(v * 100) / 100; return [Math.round(this.w), r(this.lever), r(this.vent), r(this.tilt), r(this.plane), r(this.slam)]; }
  mirror(p: number[], o: number, k: number) { this.w += (p[o] - this.w) * k; this.lever = p[o + 1]; this.vent += (p[o + 2] - this.vent) * k; this.tilt += (p[o + 3] - this.tilt) * k; this.plane += (p[o + 4] - this.plane) * k; this.slam = p[o + 5]; this.front = this.reach(); }
  /** Where the bottom meets the water, for boats that are only watched. */
  protected reach() { const L = this.b.spec.hull.loa; return lerp(0.3 * L, -0.06 * L, this.plane); }
}
