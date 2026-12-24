import { txt } from '../ui/lang.ts';
import type { BoatSim } from './boat.ts';
import type { HullShape as Shape, UpgradeId, UPGRADES } from './boats.ts';
import { foil, type FoilOut } from './aero.ts';
import { DEG, G, RHO_A, RHO_W, approach, clamp, lerp, smooth, wrap } from './math.ts';

/**
 * The coach's boat: a deep-V hull between two air tubes with one outboard on the transom.
 * There are no sails here. What holds her up at speed is water being thrown aside by the bottom, worked out
 * in slices along the hull; what drives her is a propeller that has to stay in solid water to push.
 */
export interface EngineSpec {
  /** Centre of gravity along the hull; the engine keeps it well aft. */
  cg: number;
  /** Propeller diameter, metres, and turns of the engine for one of the propeller. */
  prop: number; gear: number;
  /** Most torque of the engine, Nm, full revs and idle, per minute. */
  torque: number; rpm: number; idle: number;
}
/** Bottom of the hull: transom, deadrise in degrees, half width at the chine, and the air tubes. */
export interface VeeSpec { transom: number; dead: number; chine: number; tube: number; yStern: number; yBow: number }

/** What the garage calls the same six steps on a boat without sails. */
export const RIB_UPGRADES: Record<UpgradeId, Pick<(typeof UPGRADES)[UpgradeId], 'name' | 'effect' | 'levels'>> = {
  sails: { name: txt('Engine'), effect: txt('More power: quicker onto the plane and faster on it'), levels: [txt('115 hp'), txt('125 hp'), txt('140 hp'), txt('150 hp')] },
  rig: { name: txt('Propeller'), effect: txt('Slips less and holds on longer in air'), levels: [txt('Aluminium, three blades'), txt('Aluminium, four blades'), txt('Stainless steel'), txt('Cupped stainless steel')] },
  hull: { name: txt('Hull laminate'), effect: txt('Lighter: accelerates and planes sooner'), levels: [txt('Polyester glass'), txt('Vinylester sandwich'), txt('Epoxy infusion'), txt('Carbon and epoxy')] },
  bottom: { name: txt('Bottom finish'), effect: txt('Less skin friction, which is most of the drag at speed'), levels: [txt('Old antifouling'), txt('Fresh hard paint'), txt('Faired and burnished'), txt('Race-prepped')] },
  foils: { name: txt('Engine leg'), effect: txt('Less drag and a better grip in turns'), levels: [txt('Stock leg'), txt('Faired leg'), txt('Low-water pickup'), txt('Polished race leg')] },
  gear: { name: txt('Helm and throttle'), effect: txt('Wheel and lever answer faster'), levels: [txt('Cable steering'), txt('Hydraulic steering'), txt('Power steering'), txt('Steering and throttle by wire')] },
};
/** What stands where on deck, in body axes: for feet, bodies and the model alike. Seats: hips over the saddle, or on a tube or the cool box. */
export const COCKPIT = {
  floor: 0.07, inner: 0.74, console: { x0: -0.2, x1: 0.42, half: 0.31, top: 1.06 }, wheel: { x: -0.31, y: 0.96, z: -0.03, r: 0.18, rake: 0.5 }, throttle: { x: -0.14, y: 1.06, z: 0.25 },
  jockeys: [-0.78, -1.5], saddle: 0.76, half: 0.17, box: { x0: 0.46, x1: 0.88, half: 0.3, top: 0.5 }, step: { x: 1.75, y: 0.5 }, aft: -1.95,
  seats: [{ x: -0.78, z: 0 }, { x: -1.5, z: 0 }, { x: -1.12, z: -0.98 }, { x: -1.12, z: 0.98 }, { x: 0.66, z: 0 }],
};
/** Lever travel either side of neutral that does nothing: the detent. */
export const DETENT = 0.08;
/** Lever position on a scale of 0..1 with neutral at `REST`, and back; near neutral it falls into the detent. */
export const REST = 0.28;
export const leverAt = (v: number) => (Math.abs(v - REST) < 0.035 ? 0 : v > REST ? lerp(DETENT, 1, (v - REST - 0.035) / (1 - REST - 0.035)) : -lerp(DETENT, 1, (REST - 0.035 - v) / (REST - 0.035)));
export const leverPos = (m: number) => (Math.abs(m) < DETENT ? REST : m > 0 ? lerp(REST + 0.035, 1, (m - DETENT) / (1 - DETENT)) : lerp(REST - 0.035, 0, (-m - DETENT) / (1 - DETENT)));
/** Knots in flat water with that engine and the boat as she comes, measured with this model. */
export const TOP_SPEED = [37, 40, 41, 41];
export const engineHp = (level: number) => parseInt(RIB_UPGRADES.sails.levels[level]);

/** Sections of a deep V with tubes. Replaces the round sections of a sailing hull. */
export const veeOf = (Base: typeof Shape) => class extends Base {
  private get v() { return this.h.vee!; }
  /** Where the bottom ends forward, and half its width at the chine. */
  chine(s: number) { const v = this.v; return s < v.transom ? 0 : v.chine * (s < 0.5 ? lerp(0.95, 1, smooth(0, 0.5, s)) : Math.max(0, 1 - ((s - 0.5) / 0.46) ** 2.6)); }
  override keel(s: number) { return s < this.v.transom ? this.tubeY(s) - this.v.tube : lerp(-this.tc, this.h.kBow, clamp((s - 0.52) / 0.45, 0, 1) ** 2.3); }
  /** Height of the chine: level aft, sweeping up to the stem. */
  chineY(s: number) { const v = this.v; return -this.tc + v.chine * Math.tan(v.dead * DEG) + (this.tubeY(1) - 0.3) * clamp((s - 0.45) / 0.52, 0, 1) ** 2.1; }
  tubeY(s: number) { const v = this.v; return lerp(v.yStern, v.yBow, clamp((s - 0.3) / 0.7, 0, 1) ** 1.8); }
  /** Radius of the tube: cones at the stern. */
  tubeR(s: number) { return this.v.tube * smooth(-0.045, 0.07, s) ** 0.7; }
  override half(s: number) { const b = this.h.beam / 2; return s < 0.5 ? b : Math.max(0.02, b * (1 - ((s - 0.5) / 0.5) ** 3.1) ** 0.6); }
  override sheer(s: number) { return this.tubeY(s) + this.tubeR(s); }
  override width(s: number, y: number) {
    const k = this.keel(s), top = this.sheer(s); if (y < k || y > top) return -1;
    const c = this.chine(s), yc = this.chineY(s), r = this.tubeR(s), d = y - this.tubeY(s), tube = Math.abs(d) < r ? this.half(s) - r + Math.sqrt(r * r - d * d) : 0;
    return Math.max(tube, c > 0 ? (y < yc ? (c * (y - k)) / Math.max(0.02, yc - k) : c) : 0);
  }
  override section(s: number, th: number): [number, number] { const y = lerp(this.keel(s), this.sheer(s), (2 * th) / Math.PI); return [y, Math.max(0, this.width(s, y))]; }
};
export type VeeShape = InstanceType<ReturnType<typeof veeOf>>;

const N = 10;
/** Seconds over which a blow is spread: hull and water both give a little. */
const LAG = 0.035;
/** Thrust and torque of the propeller: value standing still, and the advance at which it fades out. */
const KT = 0.52, KT0 = 1.68, KQ = 0.14, KQ0 = 1.76;
const f: FoilOut = { cl: 0, cd: 0, stall: 0 };

/** Bottom, engine and wind of the RIB, summed into one force and one moment in body axes about the reference point. */
export class Outboard {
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
  private trim = 0; private was = 0;
  private readonly b: BoatSim; private readonly e: EngineSpec;
  private readonly X = new Float64Array(N); private readonly K = new Float64Array(N); private readonly C = new Float64Array(N); private readonly T = new Float64Array(N); private readonly S = new Float64Array(N); private readonly Z = new Float64Array(N); private readonly B = new Float64Array(N); private readonly ds: number;
  /** Water each slice carries along, kg per metre, a moment late. */
  private readonly M = new Float64Array(2 * N);
  constructor(b: BoatSim) {
    this.b = b; const e = this.e = b.spec.engine!, h = b.spec.hull, sh = b.d.shape as VeeShape, v = h.vee!; this.w = e.idle / 9.55; this.ds = ((0.97 - v.transom) * h.loa) / N;
    for (let i = 0; i < N; i++) { const s = v.transom + ((i + 0.5) / N) * (0.97 - v.transom), k = sh.keel(s), c = Math.max(0.04, sh.chine(s)); this.X[i] = sh.x(s); this.K[i] = k; this.C[i] = c; this.T[i] = Math.max(0.2, (sh.chineY(s) - k) / c); this.S[i] = (sh.keel(s + 0.01) - sh.keel(s - 0.01)) / (0.02 * h.loa); this.Z[i] = sh.half(s) - v.tube; this.B[i] = sh.tubeY(s) - v.tube; }
  }
  get rpm() { return this.w * 9.55; }
  /** Revs as a share of full. */
  get revs() { return this.w * 9.55 / this.e.rpm; }
  /** Propeller, in body axes. */
  get px() { return this.b.spec.board.x; }
  get py() { return this.b.spec.board.yTop - this.b.spec.board.span * 0.62; }
  /** What her own waves add to the surface at a place along the hull. */
  own(x: number) { return this.climb * x + this.surge * clamp(0.5 - x / this.b.spec.hull.loa, 0, 1); }
  reset() { this.w = this.e.idle / 9.55; this.lever = this.vent = this.tilt = this.climb = this.surge = this.plane = this.slam = this.lift = this.trim = 0; this.M.fill(0); this.was = this.b.stw; }
  private add(x: number, y: number, z: number, fx: number, fy: number, fz: number) { this.FX += fx; this.FY += fy; this.FZ += fz; this.TX += y * fz - z * fy; this.TY += z * fx - x * fz; this.TZ += x * fy - y * fx; }

  /** u, v, w: speed through the water ahead, down through the hull's own up axis, and to starboard. */
  step(dt: number, u: number, vY: number, v: number, hNow: Float64Array, hRate: Float64Array, chop: number) {
    this.FX = this.FY = this.FZ = this.TX = this.TY = this.TZ = 0;
    const b = this.b, { R, wx, wy, wz } = b, h = b.spec.hull, k = b.mods, cg = b.cg0y, m = b.mass, au = Math.abs(u), up = Math.max(0.2, R[4]);
    // --- the hole she makes: at hump speed the stern sits in it and the bow points at the sky
    const fn = au / Math.sqrt(G * h.lwl), acc = (this.was - u) / dt; this.was = u;
    this.plane += (smooth(0.75, 1.45, u / Math.sqrt(G * h.lwl)) - this.plane) * Math.min(1, dt * 3);
    this.climb += ((u > 0 ? 0.1 : -0.05) * smooth(0.22, 0.5, fn) * (1 - 0.92 * smooth(0.75, 1.5, fn)) * Math.min(1, b.sub) - this.climb) * Math.min(1, dt * 1.8);
    this.surge += (clamp((acc - 1.2) * 0.05, 0, 0.2) * smooth(0.6, 1.3, fn + this.surge * 5) - this.surge) * Math.min(1, dt * (acc > 1.2 ? 2.5 : 0.8));

    // --- bottom, slice by slice and side by side
    const L = Math.max(1.2, h.lwl * (1 - 0.45 * this.plane)), Cf = (0.075 / (Math.log10(Math.max(2e5, (au * L) / 1.19e-6)) - 2) ** 2) * k.friction * (1 - 0.24 * this.plane); let hit = 0, front = -h.loa / 2;
    for (let i = 0; i < N; i++) {
      const X = this.X[i], Y = this.K[i] - cg, gi = clamp((X / h.loa + 0.46) / 0.23, 0, 3.999), i0 = gi | 0, fi = gi - i0, c = this.C[i], own = this.own(X), yk = b.y + R[3] * X + R[4] * Y;
      for (let s = -1; s < 2; s += 2) {
        const j = i0 * 3 + 1 + s, z = s * c * 0.5, q = Math.abs(z) / (0.42 * h.beam), sea = (a: Float64Array) => lerp(a[j], a[j + 3], fi), at = (a: Float64Array) => lerp(lerp(a[i0 * 3 + 1], a[i0 * 3 + 4], fi), sea(a), q);
        // Leaned over or buried in a wave, an air tube skims along and pushes her back up.
        const zt = this.Z[i] * s, yt = this.B[i] - cg, dT = (sea(hNow) + own - (yk + R[4] * (yt - Y) + R[5] * zt)) / up;
        if (dT > 0) { const vt = clamp(-(vY + wz * X - wx * zt - sea(hRate) * up), -1, 6); if (vt > -1) { let p = RHO_W * this.ds * Math.min(0.22, Math.sqrt(0.5 * dT)) * (vt + 1) * (vt + 0.09 * au); p = Math.max(0, p) / (1 + p / (m * G * 0.6)); this.add(X, yt, zt, -p * 0.06 * Math.sign(u), p, 0); hit += p; } }
        const d = (at(hNow) + own - yk) / up; if (d <= 0) { this.M[i * 2 + (s > 0 ? 1 : 0)] = 0; continue; }
        // A bank to one side lays that half of the bottom flatter on the water and lifts the other clear.
        const t = clamp(this.T[i] + (R[5] / up) * s, 0.12, 2.5), wetB = d * 1.5 / t, w = Math.min(c, wetB), tn = this.T[i], len = Math.sqrt(1 + tn * tn + this.S[i] * this.S[i]);
        const zz = s * w * 0.6, vy = vY + wz * X - wx * zz - at(hRate) * up, vz = v + wx * Y - wy * X, un = u - wz * Y + wy * zz;
        const Vn = (un * this.S[i] - vy + vz * s * tn) / len, id = i * 2 + (s > 0 ? 1 : 0), M = 0.71 * RHO_W * w * w, ahead = i < N - 1 ? this.M[id + 2] : 0, rise = (M - this.M[id]) / LAG;
        this.M[id] += rise * dt;
        if (Vn > 0) {
          // Throwing the water aside takes force while the wetted width grows, along the hull and in time; past that only the plain push is left.
          let p = Vn * (Math.max(0, M - ahead) * Math.max(0, un) + Math.max(0, rise) * this.ds + RHO_W * this.ds * 0.8 * w * Vn);
          p /= 1 + p / (m * G * 0.7);
          this.add(X, Y + w * tn * 0.5, zz, (-p * this.S[i]) / len, p / len, (-p * s * tn) / len); hit += p / len;
        }
        const wet = this.ds * w * Math.sqrt(1 + tn * tn) * 0.92, Rf = 0.5 * RHO_W * wet * Cf * un * Math.abs(un); this.add(X, Y, zz, -Rf, 0, 0);
        // Keel, strakes and chines hold her sideways, the deeper the better. At speed they push up as much as across, so the force passes close under the centre of gravity.
        const dk = Math.min(d, 0.45); this.add(X, lerp(Y + dk * 0.45, -0.12, this.plane), 0, 0, 0, -0.25 * RHO_W * this.ds * dk * (1.15 * Math.abs(vz) + 0.62 * au) * vz);
        if (w > 0.12) front = Math.max(front, X);
      }
    }
    this.front = front; this.lift += (hit / (m * G) - this.lift) * Math.min(1, dt * 6); this.slam = Math.max(this.slam * (1 - dt * 5), hit / (m * G));
    // A flat transom going first digs a hole of its own.
    if (u < 0) this.add(this.X[0], -0.1 - cg, 0, 0.5 * RHO_W * 0.42 * u * u * Math.min(1, b.sub), 0, 0);
    const held = Math.min(1, b.sub + this.lift * 0.6); this.TY -= wy * m * (0.35 + 0.045 * au) * held; this.TX -= wx * m * (0.3 + 0.13 * au) * held; this.TZ -= wz * m * 0.13 * au * this.plane * held;
    // Driver and coach stand against the lean, as far as two people can.
    this.TX -= m * clamp(b.heel * 1.6 + wx * 0.5, -0.7, 0.7) * (b.capsized ? 0 : 1);
    // In a chop more of the bottom is wet more of the time.
    this.add(-0.5, -0.2 - cg, 0, -Math.sign(u) * m * G * 0.05 * this.plane * Math.min(1.4, chop), 0, 0);

    this.engine(dt, u, v, hNow, chop);

    // --- wind on the topsides, which are most of what she has
    const W = b.wind, ax = R[0] * W.x + R[6] * W.z - (R[0] * b.vx + R[3] * b.vy + R[6] * b.vz), az = R[2] * W.x + R[8] * W.z - (R[2] * b.vx + R[5] * b.vy + R[8] * b.vz), qa = 0.5 * RHO_A * Math.hypot(ax, az);
    this.add(0.25, 0.75 - cg, 0, qa * 1.35 * ax, 0, qa * 4.6 * az);
  }

  private engine(dt: number, u: number, v: number, hNow: Float64Array, chop: number) {
    const b = this.b, e = this.e, { R, wx, wy, wz } = b, k = b.mods, cg = b.cg0y, X = this.px, Y = this.py - cg, D = e.prop, au = Math.abs(u);
    // The kill cord stops the engine when the driver goes over the side.
    this.lever = approach(this.lever, b.capsized || Math.abs(b.c.motor) < DETENT ? 0 : clamp(b.c.motor, -1, 1), dt * 1.6 * k.rate);
    const L = this.lever, dir = Math.abs(L) < DETENT * 0.9 ? 0 : Math.sign(L), open = clamp((Math.abs(L) - DETENT) / (1 - DETENT), 0, 1);
    // --- water at the leg
    const sea = lerp(hNow[1], hNow[4], clamp((X / b.spec.hull.loa + 0.46) / 0.23, 0, 1)) + this.own(X), deep = sea - (b.y + R[3] * X + R[4] * Y);
    const vz = v + wx * Y - wy * X, un = Math.max(0, u - wz * Y), del = b.rudder, a = wrap(Math.atan2(vz, Math.max(0.3, au)) * (u < 0 ? -1 : 1) + del);
    const grip = 1 + (k.foilMax - 1) * 1.2, gasp = Math.max(1 - smooth(-0.1, 0.13, deep), 0.9 * smooth(9 * DEG * grip, 17 * DEG * grip, Math.max(Math.abs(a) - 2 * DEG, Math.abs(Math.atan2(v, Math.max(1, au))))) * smooth(7, 14, u) * (0.3 + 0.7 * open));
    this.vent += clamp(gasp - this.vent, -dt * 2.2, dt * 9);
    // Sliding sideways pulls air down to the propeller as surely as jumping clear.
    const solid = 1 - 0.9 * this.vent, under = smooth(-0.35, 0.1, deep);
    // --- engine against propeller, both turning
    const hp = 1 + (k.lift - 1) * 3, r = this.rpm / e.rpm, most = e.torque * hp * (1 - (r - 0.7) ** 2) * (r > 1.07 ? 0 : 1), want = (e.idle + (dir < 0 ? 0.62 : 1.04) * (e.rpm - e.idle) * open * (dir ? 1 : 0)) / 9.55;
    const n = this.w / e.gear / 6.2832, nD = n * D, slip = 1 + (1 - k.mast) * 0.09, ua = dir < 0 ? -u : un * Math.cos(a), back = dir < 0 ? 0.62 : 1;
    const T = dir ? RHO_W * D * D * KT * back * Math.max(-0.25 * nD * nD, nD * nD - (nD * ua) / (KT0 * slip)) * solid : 0, Q = dir ? RHO_W * D ** 3 * KQ * Math.max(0.05 * nD * nD, nD * nD - (nD * ua) / (KQ0 * slip)) * (0.12 + 0.88 * solid) : 0;
    this.w = Math.max(20, this.w + ((clamp((want - this.w) * 5, -28, most) - Q / (e.gear * 0.96)) / 0.11) * dt);
    // --- trim: tucked in to climb over the bow wave, then out until the bow rides free, less so in a chop that would throw it up
    this.trim += (b.pitch - this.trim) * Math.min(1, dt * 1.5);
    const best = dir <= 0 || u < 2 ? 0 : lerp(-5 * DEG, clamp((3.6 * DEG - this.trim) * 6, -5 * DEG, 9 * DEG) - 7 * DEG * Math.min(1, chop * 1.2), smooth(0.8, 1.3, au / Math.sqrt(G * b.spec.hull.lwl))); this.tilt = approach(this.tilt, best, 5 * DEG * dt);
    // Out of gear the propeller is dragged round by the water.
    const c = Math.cos(del), s = Math.sin(del), F = T * dir, idle = dir ? 0 : 0.5 * RHO_W * 0.005 * u * au * under; this.add(X, Y, 0, F * c - idle, -F * Math.sin(this.tilt), -F * s);
    // --- the leg is all the rudder there is, and without way on or thrust it does nothing
    const V2 = u * u + vz * vz, q = 0.5 * RHO_W * V2 * under; if (V2 > 1e-4) {
      const V = Math.sqrt(V2), cx = u / V, cz = vz / V; foil(wrap(Math.atan2(vz, u) + del), 1.7, 0.02 * k.foilDrag, k.foilMax, f); const A = b.spec.board.span * b.spec.board.chord * 0.62, cl = f.cl * (1 - 0.7 * this.vent), cd = f.cd * (1 - 0.6 * this.vent);
      this.add(X, Y + 0.08, 0, q * A * (-cd * cx + cl * cz), 0, q * A * (-cd * cz - cl * cx));
    }
  }
  /** Compact state for the network, and back. */
  pack() { const r = (v: number) => Math.round(v * 100) / 100; return [Math.round(this.w), r(this.lever), r(this.vent), r(this.tilt), r(this.plane), r(this.slam)]; }
  mirror(p: number[], o: number, k: number) { this.w += (p[o] - this.w) * k; this.lever = p[o + 1]; this.vent += (p[o + 2] - this.vent) * k; this.tilt += (p[o + 3] - this.tilt) * k; this.plane += (p[o + 4] - this.plane) * k; this.slam = p[o + 5]; this.front = lerp(1.6, -0.8, this.plane) * (1 - 0.35 * this.revs); }
}
export const PACKED = 6;
