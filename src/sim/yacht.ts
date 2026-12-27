import { txt } from '../ui/lang.ts';
import type { BoatSim } from './boat.ts';
import type { BoatSpec, UpgradeId, UPGRADES } from './boats.ts';
import { foil, type FoilOut } from './aero.ts';
import { G, KN, RHO_W, approach, clamp, lerp, smooth, wrap } from './math.ts';
import { DETENT, KQ, KQ0, KT, KT0, Motor, type Bottom } from './planing.ts';

/** Sixty-two tonnes on two shafts. `board` stands for the propellers and brackets under the hull, `mast` for the arch with radar and aerials. */
export const YACHT80: Omit<BoatSpec, 'main'> = {
  id: 'yacht80', name: txt('Motor Yacht 80'), kind: txt('Sports yacht, two diesels'),
  blurb: txt('Sixty-two tonnes, 3,800 hp and a flybridge with a view. She climbs over her own bow wave, runs at thirty knots and needs a long time to stop again.'),
  hull: { loa: 24.4, lwl: 20.4, beam: 6.1, fBow: 3.25, fStern: 2.2, transom: 1, maxAt: 0.42, full: 2, kStern: -1.1, kBow: 1.4, bowPow: 2.7, chined: 'yacht' },
  hullMass: 61200, hullCg: 0.95,
  crew: { n: 4, mass: 80, arm: 0, y: 4.6, x: 0.2, trapeze: false },
  board: { type: 'fixed', x: -8.7, yTop: -0.9, span: 0.9, chord: 0.5, tipChord: 0.4, sweep: 0, cd0: 0.02, ballast: 0, travel: 0, bulb: 0 },
  rudder: { x: -9.95, yTop: -0.7, span: 0.95, chord: 0.62, tipChord: 0.5, sweep: 0, cd0: 0.012, max: 26, rate: 13 },
  mast: { x: -5.6, height: 3.4, mass: 480, deckY: 4.05, seal: 0 },
  reefs: 0, planing: true, resid: 1, trimRate: 1, heelTarget: 25, upTwa: 0, downTwa: 180,
  hullColor: '#f1f3f3', motorKn: 33, cda: 17, engine: { drive: 'shafts', cg: -1.75, prop: 0.92, gear: 1.95, torque: 5950, rpm: 2300, idle: 620 },
};
export const YACHT_UPGRADES: Record<UpgradeId, Pick<(typeof UPGRADES)[UpgradeId], 'name' | 'effect' | 'levels'>> = {
  sails: { name: txt('Engines'), effect: txt('More power: sooner over the bow wave and faster beyond it'), levels: [txt('2 × 1,900 hp'), txt('2 × 2,030 hp'), txt('2 × 2,170 hp'), txt('2 × 2,280 hp')] },
  rig: { name: txt('Propellers'), effect: txt('Slip less, so more of the power arrives'), levels: [txt('Bronze, four blades'), txt('Bronze, five blades'), txt('Nibral, five blades'), txt('Nibral, cupped')] },
  hull: { name: txt('Hull laminate'), effect: txt('Lighter: accelerates and planes sooner'), levels: [txt('Polyester glass'), txt('Vinylester sandwich'), txt('Epoxy infusion'), txt('Carbon and epoxy')] },
  bottom: { name: txt('Bottom finish'), effect: txt('Less skin friction, which is most of the drag at speed'), levels: [txt('Old antifouling'), txt('Fresh hard paint'), txt('Faired and burnished'), txt('Race-prepped')] },
  foils: { name: txt('Shafts and rudders'), effect: txt('Less drag under the hull and a better grip in turns'), levels: [txt('Stock brackets'), txt('Faired brackets'), txt('Wedge rudders'), txt('Polished race gear')] },
  gear: { name: txt('Helm and throttle'), effect: txt('Wheel and lever answer faster'), levels: [txt('Hydraulic steering'), txt('Power steering'), txt('Electronic levers'), txt('Steering and throttle by wire')] },
};

const BOTTOM: Bottom = {
  on: [0.45, 0.95], hump: [0.2, 0.46, 0.5, 1.05], slope: [0.085, -0.02], surge: [0.6, 0.12, 0.35], bite: [1.0, -1.02, 0.45],
  roll: [2.2, 0.35], yaw: [6, 2.4], nod: 0.9, brace: 0, flat: 9, chop: 0.03, windage: [0.6, 2.5, 15, 62], lag: 0.08,
};
/** Propellers either side of the middle, and where the bow thruster sits. */
const OFF = 1.15, TUNNEL = 8.4;
const f: FoilOut = { cl: 0, cd: 0, stall: 0 };

/** Two diesels, two shafts, two rudders in their wash, and a bow thruster that helps at walking pace. */
export class Twin extends Motor {
  /** Levers port and starboard as they stand: they part when the wheel is used at a crawl. */
  readonly levers: [number, number] = [0, 0];
  /** Speed of the shafts, radians per second, negative going astern. */
  readonly turns: [number, number] = [0, 0];
  /** Bow thruster, + pushes the bow to starboard. */
  thruster = 0;
  /** Trim tabs, 0 up .. 1 down. */
  tabs = 0;
  /** The port engine; `w` is the starboard one. */
  private w0: number;
  /** Its revs per minute. */
  get port() { return this.w0 * 9.55; }
  constructor(b: BoatSim) { super(b, BOTTOM, { transom: 0.0594 }); this.w0 = this.w; }
  override reset() { super.reset(); this.w0 = this.w; this.thruster = this.tabs = 0; this.levers.fill(0); this.turns.fill(0); }
  protected drive(dt: number, u: number, v: number, hNow: Float64Array) {
    const b = this.b, e = this.e, c = b.c, { R, wx, wy, wz } = b, k = b.mods, cg = b.cg0y, X = this.px, Y = this.py - cg, D = e.prop, off = b.capsized;
    this.lever = approach(this.lever, off || Math.abs(c.motor) < DETENT ? 0 : clamp(c.motor, -1, 1), dt * 0.7 * k.rate);
    // At a crawl the wheel is a joystick: one engine ahead, one astern, and the thruster pushes the bow round.
    const slow = off ? 0 : smooth(5.5 / KN, 2.5 / KN, Math.abs(u)) * smooth(0.6, 0.3, Math.abs(this.lever)), want = Math.abs(c.steer) > 0.1 ? clamp(c.steer, -1, 1) * slow : 0;
    this.thruster = approach(this.thruster, want, dt * 2.5); const deep = smooth(-0.4, 0.2, this.over(TUNNEL, hNow) - (b.y + R[3] * TUNNEL + R[4] * (-0.5 - cg)));
    this.add(TUNNEL, -0.5 - cg, 0, 0, 0, 5200 * this.thruster * deep);
    const wet = smooth(-0.3, 0.45, this.over(X, hNow) - (b.y + R[3] * X + R[4] * Y)); this.vent += clamp(1 - wet - this.vent, -dt * 1.5, dt * 6); const solid = 1 - 0.9 * this.vent;
    const hp = 1 + (k.lift - 1) * 2, slip = 1 + (1 - k.mast) * 0.09; let push = 0;
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, L = this.levers[i] = approach(this.levers[i], clamp(this.lever - s * want * (s * want > 0 ? 0.3 : 0.21), -1, 1), dt * 1.4 * k.rate), dir = Math.abs(L) < DETENT * 0.9 ? 0 : Math.sign(L), open = clamp((Math.abs(L) - DETENT) / (1 - DETENT), 0, 1);
      // Just out of neutral the clutch slips, as with a trolling valve, or she would never go slowly enough for a berth.
      const troll = lerp(0.18, 1, smooth(0, 0.22, open)), w = i ? this.w : this.w0, r = (w * 9.55) / e.rpm;
      const most = e.torque * hp * lerp(0.55, 1, smooth(0.25, 0.55, r)) * (1 - 0.55 * (r - 0.68) ** 2) * (r > 1.05 ? 0 : 1), goal = (e.idle + (dir < 0 ? 0.75 : 1.02) * (e.rpm - e.idle) * open * (dir ? 1 : 0)) / 9.55;
      const nD = (w / e.gear / 6.2832) * D * Math.sqrt(troll), un = u + wy * s * OFF, ua = dir < 0 ? -un : un, back = dir < 0 ? 0.62 : 1;
      const T = dir ? RHO_W * D * D * KT * back * Math.max(-0.25 * nD * nD, nD * nD - (nD * ua) / (KT0 * slip)) * solid : 0, Q = dir ? RHO_W * D ** 3 * KQ * Math.max(0.05 * nD * nD, nD * nD - (nD * ua) / (KQ0 * slip)) * (0.12 + 0.88 * solid) : 0;
      const n = Math.max(30, w + ((clamp((goal - w) * 1400, -900, most) - Q / (e.gear * 0.96)) / 55) * dt); if (i) this.w = n; else this.w0 = n;
      this.turns[i] = (dir * n * Math.sqrt(troll)) / e.gear;
      // Out of gear the propellers are dragged round by the water. The shafts slope down a little.
      const F = T * dir - (dir ? 0 : 0.5 * RHO_W * 0.035 * u * Math.abs(u)); this.add(X, Y, s * OFF, F, F * 0.05, 0); if (dir > 0) push += T;
    }
    // --- tabs go down to climb over the bow wave and come up once she runs
    this.trim += (b.pitch - this.trim) * Math.min(1, dt); const fn = u / Math.sqrt(G * b.spec.hull.lwl);
    this.tabs = approach(this.tabs, this.lever > 0.3 ? clamp(smooth(0.3, 0.5, fn) * smooth(0.95, 0.7, fn) * 0.8 + (this.trim - 0.075) * 12, 0, 1) : 0, dt * 0.4);
    if (u > 1) { const q = 0.5 * RHO_W * u * u * 1.1 * this.tabs * Math.min(1, b.sub + this.lift); this.add(this.X[0], -0.7 - cg, 0, -q * 0.035, q * 0.16, 0); }
    // --- rudders, in the wash of the propellers
    const rx = b.spec.rudder.x, ry = b.spec.rudder.yTop - 0.5 * b.spec.rudder.span - cg, vz = v + wx * ry - wy * rx, un = u - wz * ry, A = 2 * b.spec.rudder.span * b.spec.rudder.chord;
    const wash = un >= 0 ? Math.sqrt(un * un + (0.75 * push) / (RHO_W * 0.785 * D * D)) : un, V2 = wash * wash + vz * vz; if (V2 > 1e-4) {
      const V = Math.sqrt(V2), cx = wash / V, cz = vz / V, q = 0.5 * RHO_W * V2 * wet; foil(wrap(Math.atan2(vz, wash) + b.rudder), 1.9, 0.014 * k.foilDrag, k.foilMax, f);
      this.add(rx, ry, 0, q * A * (-f.cd * cx + f.cl * cz), 0, q * A * (-f.cd * cz - f.cl * cx));
    }
    // Brackets, shafts and bossings.
    this.add(X, Y + 0.3, 0, -0.5 * RHO_W * 0.135 * k.foilDrag * u * Math.abs(u) * wet, 0, -0.5 * RHO_W * 1.1 * v * Math.abs(v) * wet - RHO_W * 0.25 * Math.abs(u) * v * wet);
  }
  override get packed() { return 11; }
  override pack() { const r = (v: number) => Math.round(v * 100) / 100; return [...super.pack(), r(this.levers[0]), r(this.levers[1]), r(this.w0 / 1000), r(this.thruster), r(this.tabs)]; }
  override mirror(p: number[], o: number, k: number) {
    super.mirror(p, o, k); this.levers[0] = p[o + 6]; this.levers[1] = p[o + 7]; this.w0 += (p[o + 8] * 1000 - this.w0) * k; this.thruster = p[o + 9]; this.tabs = p[o + 10];
    for (let i = 0; i < 2; i++) { const L = this.levers[i]; this.turns[i] = Math.abs(L) < DETENT * 0.9 ? 0 : (Math.sign(L) * (i ? this.w : this.w0)) / this.e.gear; }
  }
}
