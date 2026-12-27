import { txt } from '../ui/lang.ts';
import type { BoatSim } from './boat.ts';
import type { HullShape as Shape, UpgradeId, UPGRADES } from './boats.ts';
import { foil, type FoilOut } from './aero.ts';
import { DEG, G, RHO_W, approach, clamp, lerp, smooth, wrap } from './math.ts';
import { DETENT, KQ, KQ0, KT, KT0, Motor, type Bottom } from './planing.ts';
export { DETENT, REST, leverAt, leverPos } from './planing.ts';

/**
 * The coach's boat: a deep-V hull between two air tubes with one outboard on the transom.
 * The bottom is worked out in planing.ts; what drives her is a propeller that has to stay in solid water to push.
 */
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
/** Knots in flat water with that engine and the boat as she comes, measured with this model. */
export const TOP_SPEED = [37, 40, 41, 41];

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

const f: FoilOut = { cl: 0, cd: 0, stall: 0 };
const BOTTOM: Bottom = {
  on: [0.75, 1.45], hump: [0.22, 0.5, 0.75, 1.5], slope: [0.1, -0.05], surge: [1.2, 0.05, 0.2], bite: [0.45, -0.12, 0.25],
  roll: [0.3, 0.13], yaw: [0.35, 0.045], nod: 0.13, brace: 0.7, flat: 0.42, chop: 0.05, windage: [0.25, 0.75, 1.35, 4.6],
};

/** The RIB: air tubes along the sides and one outboard on the transom. */
export class Outboard extends Motor {
  /** Inner edge and underside of the tubes at each slice. */
  private readonly Z: number[]; private readonly B: number[];
  constructor(b: BoatSim) {
    const v = b.spec.hull.vee!, sh = b.d.shape as VeeShape; super(b, BOTTOM, v);
    const at = Array.from(this.X, (_, i) => v.transom + ((i + 0.5) / this.X.length) * (0.97 - v.transom)); this.Z = at.map((s) => sh.half(s) - v.tube); this.B = at.map((s) => sh.tubeY(s) - v.tube);
  }
  // Leaned over or buried in a wave, an air tube skims along and pushes her back up.
  protected override beside(i: number, s: number, yk: number, Y: number, sea: number, rate: number, vY: number, u: number) {
    const { R, wx, wz, cg0y: cg, mass: m } = this.b, up = Math.max(0.2, R[4]), X = this.X[i], zt = this.Z[i] * s, yt = this.B[i] - cg, dT = (sea - (yk + R[4] * (yt - Y) + R[5] * zt)) / up; if (dT <= 0) return 0;
    const vt = clamp(-(vY + wz * X - wx * zt - rate * up), -1, 6); if (vt <= -1) return 0;
    let p = RHO_W * this.ds * Math.min(0.22, Math.sqrt(0.5 * dT)) * (vt + 1) * (vt + 0.09 * Math.abs(u)); p = Math.max(0, p) / (1 + p / (m * G * 0.6)); this.add(X, yt, zt, -p * 0.06 * Math.sign(u), p, 0); return p;
  }
  protected drive(dt: number, u: number, v: number, hNow: Float64Array, chop: number) {
    const b = this.b, e = this.e, { R, wx, wy, wz } = b, k = b.mods, cg = b.cg0y, X = this.px, Y = this.py - cg, D = e.prop, au = Math.abs(u);
    // The kill cord stops the engine when the driver goes over the side.
    this.lever = approach(this.lever, b.capsized || Math.abs(b.c.motor) < DETENT ? 0 : clamp(b.c.motor, -1, 1), dt * 1.6 * k.rate);
    const L = this.lever, dir = Math.abs(L) < DETENT * 0.9 ? 0 : Math.sign(L), open = clamp((Math.abs(L) - DETENT) / (1 - DETENT), 0, 1);
    // --- water at the leg
    const sea = this.over(X, hNow), deep = sea - (b.y + R[3] * X + R[4] * Y);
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
  protected override reach() { return lerp(1.6, -0.8, this.plane) * (1 - 0.35 * this.revs); }
}
