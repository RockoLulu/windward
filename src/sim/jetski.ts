import { txt } from '../ui/lang.ts';
import type { BoatSim } from './boat.ts';
import type { BoatSpec, UpgradeId, UPGRADES } from './boats.ts';
import { DEG, RHO_W, approach, clamp, lerp, smooth } from './math.ts';
import { SKI } from './motorHulls.ts';
import { DETENT, Motor, type Bottom } from './planing.ts';

/** Three metres forty with a pump in the stern. `board` stands for the nozzle; there is nothing below the hull. */
export const JETSKI: Omit<BoatSpec, 'main'> = {
  id: 'jetski', name: 'Jetski', kind: txt('Two-seater with a water jet, 230 hp'),
  blurb: txt('A saddle, a handlebar and 230 hp in a boat of 380 kilos. She steers with the jet alone: close the throttle and she runs straight on, whatever you do with the bar.'),
  hull: { loa: 3.4, lwl: 3.0, beam: 1.25, fBow: 0.55, fStern: 0.3, transom: 1, maxAt: 0.4, full: 2, kStern: -0.25, kBow: 0.45, bowPow: 2.5, chined: 'jetski' },
  hullMass: 380, hullCg: 0.16,
  crew: { n: 1, mass: 80, arm: 0.34, y: 0.95, x: -0.3, trapeze: false },
  board: { type: 'fixed', x: SKI.nozzle.x, yTop: -0.03, span: 0.11, chord: 0.1, tipChord: 0.1, sweep: 0, cd0: 0.02, ballast: 0, travel: 0, bulb: 0 },
  rudder: { x: SKI.nozzle.x, yTop: -0.03, span: 0.11, chord: 0.1, tipChord: 0.1, sweep: 0, cd0: 0.02, max: 20, rate: 95 },
  mast: { x: 0.3, height: 0.8, mass: 2, deckY: 0.4, seal: 0 },
  reefs: 0, planing: true, resid: 1, trimRate: 1, heelTarget: 40, upTwa: 0, downTwa: 180,
  hullColor: '#e23b2e', motorKn: 55, cda: 0.5, engine: { drive: 'jet', cg: -0.3, prop: 0.085, gear: 1, torque: 210, rpm: 8000, idle: 1300 },
};
export const JETSKI_UPGRADES: Record<UpgradeId, Pick<(typeof UPGRADES)[UpgradeId], 'name' | 'effect' | 'levels'>> = {
  sails: { name: txt('Engine'), effect: txt('More power: harder out of the corners and faster between them'), levels: [txt('230 hp'), txt('246 hp'), txt('262 hp'), txt('276 hp')] },
  rig: { name: txt('Impeller'), effect: txt('Makes more jet out of the same power'), levels: [txt('Aluminium, three blades'), txt('Stainless steel, three blades'), txt('Stainless steel, four blades'), txt('Milled race impeller')] },
  hull: { name: txt('Hull laminate'), effect: txt('Lighter: accelerates harder and jumps higher'), levels: [txt('Polyester glass'), txt('Vinylester sandwich'), txt('Epoxy infusion'), txt('Carbon and epoxy')] },
  bottom: { name: txt('Bottom finish'), effect: txt('Less skin friction, which is most of the drag at speed'), levels: [txt('Scratched from the beach'), txt('Fresh hard paint'), txt('Faired and burnished'), txt('Race-prepped')] },
  foils: { name: txt('Ride plate and intake'), effect: txt('Holds on in turns and swallows less air'), levels: [txt('Stock plate'), txt('Long plate'), txt('Top-loading grate'), txt('Race plate and sponsons')] },
  gear: { name: txt('Handlebar and throttle'), effect: txt('Bar and throttle answer faster'), levels: [txt('Cable steering'), txt('Low-friction cables'), txt('Quick-turn bar'), txt('Steering and throttle by wire')] },
};

const BOTTOM: Bottom = {
  on: [0.8, 1.6], hump: [0.25, 0.55, 0.8, 1.5], slope: [0.13, -0.05], surge: [2.5, 0.02, 0.08], bite: [0.2, -0.03, 0.13],
  roll: [0.22, 0.03], yaw: [0.4, 0.08], nod: 0.28, brace: 0.5, flat: 0.12, chop: 0.09, windage: [0, 0.7, 0.8, 1.2],
};
/** Share of the jet that the bucket sends forward, and how far it hangs down when that is just nothing. */
const BACK = 0.42, REST_BUCKET = 1 / (1 + BACK);
/** How hard two riders hang back against too much lean, N m per kilo. */
const TWO = 2.5;
/** Where the pump drinks. */
const INTAKE = { x: -0.72, y: -0.24 };

/** A pump that throws water out of a nozzle, which is also the rudder, and a bucket that drops over it to brake and go astern. */
export class Jet extends Motor {
  /** Water leaving the nozzle, 0..1; none with the intake in the air. */
  flow = 0;
  /** 0 clear of the jet .. 1 right over it. */
  bucket = REST_BUCKET;
  /** Is the intake out of the water? */
  dry = false;
  constructor(b: BoatSim) { super(b, BOTTOM, { transom: 0.02 }); }
  /** Nozzle, radians, + steers to starboard; handlebar; and the rider's lean, + to starboard. */
  get nozzle() { return this.b.rudder; }
  get bar() { return (this.b.rudder / (this.b.spec.rudder.max * DEG)) * SKI.bar.turn; }
  get lean() { return this.b.hike; }
  override get py() { return SKI.nozzle.y; }
  override reset() { super.reset(); this.flow = 0; this.bucket = REST_BUCKET; this.dry = false; }
  protected drive(dt: number, u: number, v: number, hNow: Float64Array) {
    const b = this.b, e = this.e, { R, wx, wy, wz } = b, k = b.mods, cg = b.cg0y, X = this.px, Y = this.py - cg, off = b.capsized || b.crewWet, au = Math.abs(u);
    this.lever = approach(this.lever, off || Math.abs(b.c.motor) < DETENT ? 0 : clamp(b.c.motor, -1, 1), dt * 3 * k.rate);
    const L = this.lever, dir = Math.abs(L) < DETENT * 0.9 ? 0 : Math.sign(L), open = clamp((Math.abs(L) - DETENT) / (1 - DETENT), 0, 1);
    this.bucket = approach(this.bucket, dir > 0 ? 0 : dir < 0 ? 1 : REST_BUCKET, dt * 2.6 * k.rate);
    // --- pump: it takes a moment to fill again after a jump
    const iy = INTAKE.y - cg, deep = R[4] < 0.2 ? -1 : this.over(INTAKE.x, hNow) - (b.y + R[3] * INTAKE.x + R[4] * iy), laid = smooth(52 * DEG, 32 * DEG, Math.abs(b.heel)), gulp = smooth(-0.09, 0, deep) * lerp(0.12, 1, laid), held = smooth(-0.05, 0.05, deep);
    this.dry = gulp < 0.3; this.flow += clamp(gulp - this.flow, -dt * 8, dt * 6 * k.foilMax); this.vent = 1 - this.flow;
    const hp = 1 + (k.lift - 1) * 2, eff = 0.67 * (1 + (1 - k.mast) * 0.11), A = 0.785 * e.prop ** 2, full = e.rpm / 9.55, r = this.w / full;
    // Speed of the jet with the pump at full revs and the boat standing still, from the power the engine has.
    const j0 = 1.14 * Math.cbrt((2 * eff * e.torque * full) / (RHO_W * A)), jet = Math.sqrt(0.62 * u * Math.max(0, u) + (j0 * r) ** 2), mdot = RHO_W * A * jet * this.flow;
    const load = (0.5 * mdot * (j0 * r) ** 2) / eff / Math.max(60, this.w), most = e.torque * hp * (1 - 0.7 * (r - 0.82) ** 2) * (r > 1.03 ? 0 : 1), goal = off ? 0 : (e.idle + (dir < 0 ? 0.7 : 1.03) * (e.rpm - e.idle) * open * (dir ? 1 : 0)) / 9.55;
    // Whoever falls off pulls the lanyard out, and the engine stops.
    this.w = Math.max(off ? 0 : 60, this.w + ((clamp((goal - this.w) * 9, -30, most) - load) / 0.075) * dt);
    // --- thrust goes where the nozzle points; whoever closes the throttle has no rudder
    const a = b.rudder, way = lerp(1, -BACK, this.bucket), F = mdot * jet * way, un = Math.max(0, u - wz * Y);
    this.trim += (b.pitch - this.trim) * Math.min(1, dt * 3);
    this.tilt = dir > 0 ? clamp((3.5 * DEG - this.trim) * 0.8, -4 * DEG, 3 * DEG) : 0;
    this.add(X, Y, 0, F * Math.cos(a) - mdot * un * 0.9, -F * Math.sin(this.tilt), -F * Math.sin(a));
    // --- ride plate and sponsons give the stern its grip, so that she carves instead of spinning round
    // Laid right over, the chine lifts and she lets go sideways before she can trip.
    const wet = Math.min(1, b.sub + this.lift * 0.5) * held * lerp(0.25, 1, smooth(58 * DEG, 38 * DEG, Math.abs(b.heel))), vz = v + wx * -0.25 + wy * 0.2; this.add(-0.2, lerp(-0.05, 0.1, this.plane), 0, -0.5 * RHO_W * 0.0042 * k.foilDrag * u * Math.abs(u) * wet, 0, -0.5 * RHO_W * 0.35 * k.foilMax * (Math.abs(u) + 0.6 * Math.abs(vz)) * vz * wet);
    // With two up the weight sits high: they hang back out of the turn before she goes over.
    if (b.hands.length > 1 && !b.capsized) this.TX -= b.mass * TWO * Math.sign(b.heel) * smooth(26 * DEG, 48 * DEG, Math.abs(b.heel)) * smooth(75 * DEG, 60 * DEG, Math.abs(b.heel));
    // Laid over, she runs on the curve of her chine, and that turns her as an edge turns a ski.
    this.TY += b.mass * (0.033 * Math.min(au, 18) ** 2 * R[5] * this.plane * wet - 4 * wy * Math.abs(wy) * held);
  }
  /** Where the rider puts the weight: into the turn at speed, against the lean at a crawl. */
  override weight() { const b = this.b, fast = smooth(2.5, 9, b.stw), turn = (b.rudder / (b.spec.rudder.max * DEG)) * smooth(0, 0.25, Math.max(0, this.lever)); return clamp(turn * fast - (b.heel * 3 + b.wx * 0.8) * (1 - 0.75 * fast * Math.abs(turn)), -1, 1); }
  override get packed() { return 9; }
  override pack() { const r = (v: number) => Math.round(v * 100) / 100; return [...super.pack(), r(this.flow), r(this.bucket), this.dry ? 1 : 0]; }
  override mirror(p: number[], o: number, k: number) { super.mirror(p, o, k); this.flow += (p[o + 6] - this.flow) * k; this.bucket += (p[o + 7] - this.bucket) * k; this.dry = p[o + 8] > 0; }
}
