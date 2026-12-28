import { txt } from '../ui/lang.ts';
import { onStrip } from './airstrips.ts';
import type { BoatSim } from './boat.ts';
import type { BoatSpec, HullShape as Shape, UpgradeId, UPGRADES } from './boats.ts';
import { GLIDER } from './gliderShape.ts';
import { DEG, G, KN, RHO_A, RHO_W, approach, clamp, lerp, smooth, wrap } from './math.ts';
import { Aircraft, CEILING, type Strip } from './wings.ts';
import type { Env } from './weather.ts';
import { AIRFIELDS, terrainHeight } from './world.ts';

const PILOT = GLIDER.seats[0], SIT = 0.28, LOA = GLIDER.nose - GLIDER.tail, CG = GLIDER.cg;
/** A two-seat motor glider. `hull` is the body, `board` a stand-in for whoever asks, `mast` the fin, which is the highest thing on her. */
export const MOTORGLIDER: Omit<BoatSpec, 'main'> = {
  id: 'glider', name: txt('Motor Glider'), kind: txt('Two-seat glider with a folding engine, 65 hp'),
  blurb: txt('Eighteen metres of slender wing. The engine takes her up from a grass strip and folds away; from there the air has to do it: under the clouds, along the slopes, one kilometre down for forty-five ahead.'),
  hull: { loa: LOA, lwl: 6, beam: 0.72, fBow: 1.3, fStern: 1.1, transom: 0.2, maxAt: 0.7, full: 2, kStern: 0, kBow: 0, bowPow: 2, chined: 'pod' },
  hullMass: 490, hullCg: (570 * CG - 80 * (PILOT.y + SIT)) / 490,
  crew: { n: 1, mass: 80, arm: 0, y: PILOT.y + SIT, x: PILOT.x, trapeze: false },
  board: { type: 'fixed', x: GLIDER.wheel.x, yTop: 0.3, span: 0.3, chord: 0.3, tipChord: 0.3, sweep: 0, cd0: 0.02, ballast: 0, travel: 0, bulb: 0 },
  rudder: { x: GLIDER.fin.hinge, yTop: GLIDER.fin.y1, span: 1, chord: 0.37, tipChord: 0.37, sweep: 0, cd0: 0.02, max: 28, rate: 70 },
  mast: { x: GLIDER.fin.hinge, height: 0.9, mass: 0, deckY: GLIDER.top - 0.9, seal: 0 },
  reefs: 0, planing: true, resid: 1, trimRate: 1, heelTarget: 45, upTwa: 0, downTwa: 180,
  hullColor: '#f6f7f7', motorKn: 85, cda: 0.13, engine: { drive: 'soar', cg: 0, prop: 2 * GLIDER.pylon.r, gear: 1, torque: 178, rpm: 2600, idle: 900 },
};
export const GLIDER_UPGRADES: Record<UpgradeId, Pick<(typeof UPGRADES)[UpgradeId], 'name' | 'effect' | 'levels'>> = {
  sails: { name: txt('Engine'), effect: txt('More power: a shorter run on the grass and a better climb'), levels: [txt('65 hp'), txt('69 hp'), txt('73 hp'), txt('78 hp')] },
  rig: { name: txt('Propeller'), effect: txt('Makes more pull out of the same power'), levels: [txt('Laminated wood'), txt('Composite'), txt('Composite, scimitar blades'), txt('Carbon, scimitar blades')] },
  hull: { name: txt('Airframe'), effect: txt('Lighter: climbs better and sinks a little slower'), levels: [txt('As built'), txt('Light seats and panel'), txt('Carbon spars'), txt('Carbon throughout')] },
  bottom: { name: txt('Surface'), effect: txt('Less drag: she glides further, above all when fast'), levels: [txt('Dusty gelcoat'), txt('Washed and waxed'), txt('Sanded and polished'), txt('Profiled to a tenth of a millimetre')] },
  foils: { name: txt('Wing'), effect: txt('Less drag and a later stall'), levels: [txt('Stock wing'), txt('Sealed gaps'), txt('Turbulator tape'), txt('Tape and new winglets')] },
  gear: { name: txt('Controls'), effect: txt('Rudders, airbrakes and stick answer faster'), levels: [txt('Worn hinges'), txt('New bearings'), txt('Ball bearings throughout'), txt('Push rods without play')] },
};
/** The body as a shape, for shadows, collisions and whoever asks. */
export const podOf = (Base: typeof Shape) => class extends Base {
  override x(s: number) { return lerp(GLIDER.tail, GLIDER.nose, s); }
  override half(s: number) { const x = this.x(s); return x > 1.6 ? 0.36 * Math.sqrt(Math.max(0.002, 1 - ((x - 1.6) / 1.16) ** 2)) : lerp(0.13, 0.36, smooth(-2.9, -0.2, x)); }
  override keel(s: number) { const x = this.x(s); return x > 1.2 ? 0.27 + 0.45 * ((x - 1.2) / 1.55) ** 2 : lerp(0.78, 0.27, smooth(-3.2, 0.2, x)); }
  override sheer(s: number) { const x = this.x(s); return x > 0.6 ? 1.36 - 0.62 * ((x - 0.6) / 2.15) ** 2 : lerp(1.04, 1.36, smooth(-2.6, 0.2, x)); }
  chine(s: number) { return this.half(s); }
  chineY(s: number) { return (this.keel(s) + this.sheer(s)) / 2; }
  override displacement() { return 4 * this.tc; }
};

const HALF = GLIDER.span / 2, W = GLIDER.wing;
const CUTS = [0, 1.4, 2.75, 4.2, 5.1, 6.7, 8.0, 9];
/** Root, airbrakes in the third piece, ailerons on the outer ones. */
const wing = (): Strip[] => { const o: Strip[] = []; for (const s of [-1, 1]) for (let i = 0; i < CUTS.length - 1; i++) { const a = CUTS[i], b = CUTS[i + 1], z = (a + b) / 2, [le, c] = GLIDER.plan(z), area = (b - a) * (GLIDER.plan(a)[1] + 4 * c + GLIDER.plan(b)[1]) / 6; o.push({ x: le - c / 4, y: W.y + z * W.dihedral - CG, z: s * z, cy: Math.cos(W.dihedral), cz: -s * Math.sin(W.dihedral), area, chord: c, kind: i === 2 ? 1 : i > 3 ? 2 : 0, sep: 0, wash: 0 }); } return o; };
const AREA = wing().reduce((a, s) => a + s.area, 0), AR = GLIDER.span ** 2 / AREA;
const T = GLIDER.tailplane, tailX = T.le - 0.11;
const tail = (): Strip[] => [-1.2, -0.4, 0.4, 1.2].map((z) => { const c = lerp(T.chord, T.tip, Math.abs(z) / T.half); return { x: tailX, y: T.y - CG, z, cy: 1, cz: 0, area: c * 0.8, chord: c, kind: 1, sep: 0, wash: Math.abs(z) < 1 ? 0.9 : 0.05 }; });
const fin = (): Strip[] => [{ x: -4.92, y: 1.65 - CG, z: 0, cy: 0, cz: 1, area: 0.55, chord: 0.98, kind: 1, sep: 0, wash: 0.8 }, { x: -4.78, y: 1.15 - CG, z: 0, cy: 0, cz: 1, area: 0.62, chord: 1.12, kind: 1, sep: 0, wash: 0.1 }];
/** Where the air pushes on what is not wing: along, up, area from the side and from below, and flat plate from ahead. */
const BULK: [x: number, y: number, side: number, under: number, front: number][] = [[1.9, 0.75, 0.9, 0.7, 0.009], [0.6, 0.8, 1.1, 0.9, 0.007], [-0.9, 0.9, 0.7, 0.6, 0.005], [-3.2, 0.95, 0.6, 0.5, 0.003]];

/** Whatever can touch the ground: how stiff and how damped, grip along and across, and how hard it may be hit, m/s. */
interface Foot { x: number; y: number; z: number; k: number; c: number; roll: number; side: number; bears: number; vol: number; area: number }
const foot = (x: number, y: number, z: number, k: number, c: number, roll: number, side: number, bears: number, vol = 0, area = 0): Foot => ({ x, y: y - CG, z, k, c, roll, side, bears, vol, area });
const WHEEL = foot(GLIDER.wheel.x, 0, 0, 95e3, 5200, 0.03, 0.75, 3.4), TAIL = foot(GLIDER.tailwheel.x, GLIDER.tailwheel.y, 0, 14e3, 700, 0.05, 0.8, 5);
const TIPS = [-1, 1].map((s) => foot(-0.35, W.y + 8.6 * W.dihedral - 0.12, s * 8.6, 3200, 380, 0.08, 0.3, 4.5, 0.05, 0.3));
const BODY = [foot(GLIDER.skid.x, GLIDER.skid.y, 0, 70e3, 5000, 0.35, 0.5, 2.6, 0.35, 0.3), foot(0.1, 0.27, 0, 95e3, 7000, 0.4, 0.5, 2.6, 0.7, 0.45), foot(-2.6, 0.7, 0, 30e3, 2200, 0.4, 0.5, 3, 0.25, 0.2), foot(-5.3, 0.62, 0, 14e3, 900, 0.4, 0.5, 4, 0.12, 0.15), foot(0, W.y - 0.05, 4, 30e3, 2200, 0.4, 0.4, 3, 0.32, 0.7), foot(0, W.y - 0.05, -4, 30e3, 2200, 0.4, 0.4, 3, 0.32, 0.7), foot(1.2, 1.3, 0, 40e3, 3000, 0.5, 0.5, 1, 0.1, 0.4), foot(-5.4, GLIDER.top, 0, 8e3, 600, 0.5, 0.5, 2, 0.02, 0.2)];
const FEEL: [number, number, number][] = [[2.6, 0.75 - CG, 0], [1.2, 1.35 - CG, 0], [0.4, 0.35 - CG, 0], [-2.6, 0.9 - CG, 0], [-5.5, 1 - CG, 0], [-5.4, GLIDER.top - CG, 0], [-5.1, T.y - CG, 1.5], [-5.1, T.y - CG, -1.5]];
for (const s of [-1, 1]) for (const z of [8.8, 7.2, 5.6, 4, 2.4]) FEEL.push([0, W.y + z * W.dihedral - CG, s * z]);

/** Speeds the pilot aims for with simple steering at 650 kg, m/s: stick back, in the middle, in the middle while circling, forward; with the engine pulling; and never faster. */
export const SPEEDS = { slow: 42.5 / KN, glide: 55 / KN, circle: 46 / KN, fast: 112 / KN, climb: 51 / KN, never: 145 / KN };
/** Steps of the engine button: folded in, standing out, running, standing out after a run. */
export const ENGINE = { in: 0, out: 1, runs: 2, stopped: 3 } as const;

/** A slender wing, a folding engine and one wheel, in full attitude. */
export class Glider extends Aircraft {
  readonly feel = FEEL;
  /** Engine 0 folded in .. 1 upright, wheel 0 up .. 1 down, airbrakes 0 .. 1. */
  out = 1; gear = 1; brakes = 0;
  /** Is the engine turning by its own power? */
  runs = false;
  /** Lift of the wing over the weight, and the climb the variometer shows: speed turned into height is left out, m/s. */
  load = 0; vario = 0;
  /** Pull of the propeller, N, and the speed it adds to the air behind it. */
  pull = 0; washed = 0;
  /** Rising air she is in, m/s. */
  get lifted() { return this.air.y; }
  /** The main wheel or the body is on the ground; on the water. */
  down = false; afloat = false;
  private readonly wing = wing(); private readonly tail = tail(); private readonly fin = fin();
  private wake = 0; private lean = 0; private trimmed = 0; private leaned = 0; private braced = 0; private excess = 0; private past = 0; private clock = 0; private keep: number | null = null; private gx = 0; private gz = 0; private base = 0; private cranks = 0;
  constructor(b: BoatSim) { super(b, CG); Object.assign(b.c, { flaps: 0, skegs: true, engine: ENGINE.runs }); }
  override get px() { return GLIDER.pylon.x; }
  override get py() { return GLIDER.pylon.y + GLIDER.pylon.long * this.out; }
  override get slowest() { return 19.55 * Math.sqrt(this.mass / 650) / Math.sqrt(this.b.mods.foilMax) * (1 + 0.06 * this.brakes); }
  /** Slow as she is, she needs little: some airfields lie not far from the edge. */
  override get margin() { return 90 + 0.16 * Math.max(26, this.airspeed) ** 2; }
  /** On the grass of an airfield, wheel down: from here she can start again. */
  get ready() { const b = this.b; return this.gear > 0.9 && AIRFIELDS.some((s) => { const [d, w] = onStrip(s, b.x, b.z); return Math.abs(d) < s.length / 2 + 40 && w > -26 && w < 60; }); }
  override reset() {
    super.reset(); this.wake = this.lean = this.trimmed = this.leaned = this.braced = this.excess = this.pull = this.washed = this.vario = this.load = this.past = this.brakes = 0; this.keep = null; this.down = true; this.afloat = false; this.lever = 0; for (const l of [this.wing, this.tail, this.fin]) for (const s of l) s.sep = 0;
    const b = this.b, g = terrainHeight(b.x, b.z); if (g > 0) { b.y += g - 0.03; this.gear = 1; } else this.wet = 0; this.out = b.c.engine ? 1 : 0; this.runs = b.c.engine === ENGINE.runs; if (!this.runs) this.w = 0;
  }
  protected drive() {}
  override upset() {}

  override whole(dt: number, env: Env) {
    const b = this.b, { R } = b;
    this.FX = this.FY = this.FZ = this.TX = this.TY = this.TZ = 0; this.clock++;
    if ((this.clock & 1) === 0 || this.past === 0) { this.base = terrainHeight(b.x, b.z); env.air(b.x, Math.max(0.5, b.y - CG), b.z, this.air, b.wind, R[2], R[8], 1); }
    if (b.y < 25 && this.base < 1) b.waterY = env.waves.height(b.x, b.z, env.map.shelterAt(b.x, b.z), 1.5) + (env.wash?.height(b.x, b.z) ?? 0); else b.waterY = 0;
    const h = b.y - CG - Math.max(b.waterY, this.base); this.agl = h;
    const A = this.air, wx = b.vx - A.x, wy = b.vy - A.y, wz = b.vz - A.z, u = R[0] * wx + R[3] * wy + R[6] * wz, n = R[1] * wx + R[4] * wy + R[7] * wz, v = R[2] * wx + R[5] * wy + R[8] * wz, V = Math.sqrt(u * u + n * n + v * v);
    const quick = V - this.past; this.past = V || 1e-6; this.airspeed = V; this.climbing = b.vy; this.alpha = V > 2 ? Math.atan2(-n, u) : 0; this.slip = V > 2 ? Math.asin(clamp(v / V, -1, 1)) : 0;
    this.vario += (b.vy + (V * clamp(quick / dt, -8, 8)) / G - this.vario) * Math.min(1, dt * 1.1);
    this.pilot(dt, V); this.engine(dt, u, V);
    // Along the way she goes through the air, everything but her weight: what is left over to climb with.
    this.aero(dt, u, n, v, V, h);
    if (V > 5) this.excess += ((this.FX * u + this.FY * n + this.FZ * v) / (V * this.mass * G) - this.excess) * Math.min(1, dt * 2.5);
    this.weigh(); this.touch(dt, h);
    const k = this.mass / 650; if (!this.mishap && (V > SPEEDS.never * 1.15 || Math.abs(this.g) > 7.5)) this.crash('fast');
    this.spin(dt, this.mass, 3900 * k, 4900 * k, 1150 * k); b.travel(dt);
  }
  private weigh() {
    const b = this.b, { R, spec: s } = b, m = this.bare, p = s.crew.mass, put = (x: number, y: number, z: number, w: number) => this.add(x, y - CG, z, -G * R[3] * w, -G * R[4] * w, -G * R[5] * w);
    put(-p * PILOT.x / s.hullMass, s.hullCg, 0, m); if (b.hands.length) for (const o of b.hands) put(o.x, o.y, o.z, p); else put(PILOT.x, s.crew.y, 0, p);
  }
  private get bare() { return this.b.spec.hullMass * this.b.mods.hullMass + this.b.cargo; }
  override get mass() { return this.bare + Math.max(1, this.b.hands.length) * this.b.spec.crew.mass; }

  private engine(dt: number, u: number, V: number) {
    const b = this.b, e = this.e, k = b.mods, dead = !!this.mishap || this.afloat, want = dead ? ENGINE.stopped : b.c.engine;
    // It goes in only once the propeller stands still, and starts only when it is all the way out.
    const stands = this.w < 3; this.out = approach(this.out, want === ENGINE.in ? (stands ? 0 : this.out) : 1, dt / 5); this.cranks = want === ENGINE.runs && this.out > 0.999 ? this.cranks + dt : 0;
    if (want !== ENGINE.runs) this.runs = false; else if (this.cranks > 1.2) this.runs = true;
    this.lever = approach(this.lever, this.runs ? clamp(b.c.motor, 0, 1) : 0, dt * 0.8 * k.rate);
    const L = this.lever, full = e.rpm / 9.55, idle = e.idle / 9.55, thin = 1 - 0.6 * smooth(CEILING - 200, CEILING + 60, b.y), P = this.runs ? e.torque * full * (1 + (k.lift - 1) * 2) * (L * L * (3 - 2 * L) * 0.35 + L * 0.65) * thin : 0;
    const goal = this.runs ? idle + (full - idle) * Math.min(1, L * 1.6) : want === ENGINE.runs && this.out > 0.999 ? 26 : 0; this.w += clamp(goal - this.w, -90 * dt, 110 * dt);
    const A = Math.PI * GLIDER.pylon.r ** 2, q = 0.5 * RHO_A * u * Math.abs(u), good = (0.6 + 0.08 * smooth(4, 30, u)) * (1 + (1 - k.mast) * 0.09), un = Math.max(0, u);
    let vi = Math.max(1, this.washed / 1.7); for (let i = 0; i < 3; i++) { const t = (good * P) / (un + vi + 0.5); vi += (-un / 2 + Math.sqrt((un * un) / 4 + t / (2 * RHO_A * A)) - vi) * 0.6; }
    this.pull = (good * P) / (un + vi + 0.5) + (this.runs ? 40 - 9 * Math.max(0, Math.min(10, V)) : 0); this.washed = P > 100 ? vi * 1.7 : 0;
    const a = this.out * 90 * DEG, y = GLIDER.pylon.y + GLIDER.pylon.long * Math.sin(a) - CG, x = GLIDER.pylon.x - GLIDER.pylon.long * Math.cos(a);
    this.add(x, y, 0, this.pull, 0, 0); this.TX -= (P / Math.max(80, this.w)) * 0.75;
    // Standing out it brakes, most of all with the propeller stopped.
    if (this.out > 0.02) this.add(x, y - 0.4, 0, -q * Math.sin(a) * (this.runs ? 0.13 : 0.27), 0, 0);
  }

  private aero(dt: number, u: number, n: number, v: number, V: number, h: number) {
    const { wx, wy, wz, mods: k } = this.b, air = this.air, best = k.foilMax, slick = 0.55 + k.foilDrag * 0.25 + k.friction * 0.2, near = Math.max(0.6, h + W.y), g = ((16 * near) / GLIDER.span) ** 2, free = g / (1 + g), a = this.ailerons, B = this.brakes, moving = V > 1;
    let mean = 0, turn = 0, gone = 0, edge = -1; const was = this.FY;
    if (moving) for (const s of this.wing) {
      const uu = u - wz * s.y + wy * s.z, z = s.z / HALF, vv = v + wx * s.y - wy * s.x, nn = (n + wz * s.x - wx * s.z - air.roll * z) * s.cy + vv * s.cz, own = (this.wake * (0.92 + 0.24 * z * z) * free + this.lean * z) * Math.abs(uu);
      const d = s.z > 0 ? -a : a, ail = s.kind === 2 ? d * (d > 0 ? 14 : 24) * DEG : 0, cut = s.kind === 1 ? B : 0, top = (11.6 - (ail > 0 ? 9 * ail : 0) - 2 * cut + (Math.abs(z) > 0.6 ? 1.2 : 0)) * DEG * best;
      const cl = this.strip(s, dt, uu, nn + own, -5 * DEG, 0.36 * ail - 0.075 * cut, top, (0.0046 + 0.02 * ail * ail) * slick, -0.085, W.incidence, 0.0016);
      mean += (cl * s.area) / AREA; turn += (cl * z * s.area) / AREA; gone += (s.sep * s.area) / AREA; edge = Math.max(edge, Math.atan2(-(nn + own), uu) + W.incidence - top + 1.4 * DEG);
      // Plates across the flow, well behind the thickest part.
      if (cut > 0.01) this.add(s.x - 0.25, s.y + 0.12, s.z, -0.5 * RHO_A * uu * Math.abs(uu) * 0.72 * cut, 0, 0);
    }
    this.load = (this.FY - was) / (this.mass * G);
    const quick = Math.min(1, dt * Math.max(6, V * 0.6)); this.wake += (mean / (Math.PI * AR * 1.12) - this.wake) * quick; this.lean += ((turn * 5) / (Math.PI * AR) - this.lean) * quick;
    this.stall = gone; this.horn = V > 9 && edge > 0 && !this.mishap && this.wet < 0.3;
    const e = this.elevator * (this.elevator > 0 ? 26 : 19) * DEG, r = this.rudder * 28 * DEG;
    if (moving || this.washed) {
      for (const s of this.tail) { const uu = u - wz * s.y + wy * s.z + s.wash * this.washed * 0.8, nn = n + wz * s.x - wx * s.z + Math.abs(u) * this.wake * 1.35 * lerp(0.75, 1, free); this.strip(s, dt, uu, nn, 0, -0.5 * e, 14 * DEG, (0.0068 + 0.05 * e * e) * slick, 0, -1.6 * DEG, 0.004); }
      for (const s of this.fin) { const uu = u - wz * s.y + s.wash * this.washed * 0.8, nn = v + wx * s.y - wy * s.x; this.strip(s, dt, uu, nn, 0, -0.5 * r, 16 * DEG, (0.0068 + 0.05 * r * r) * slick, 0, 0, 0.004); }
    }
    for (const [x, Y, side, under, front] of BULK) { const y = Y - CG, ux = u - wz * y, uy = n + wz * x, uz = v + wx * y - wy * x, q = 0.5 * RHO_A * Math.sqrt(ux * ux + uy * uy + uz * uz); this.add(x, y, 0, -q * front * slick * ux, -q * under * 0.5 * uy, -q * side * 0.6 * uz); }
    if (this.gear > 0.02) this.add(WHEEL.x, WHEEL.y + 0.2, 0, -0.5 * RHO_A * u * Math.abs(u) * 0.034 * this.gear, 0, 0);
  }

  // ---------------------------------------------------------------- grass, and what must not be: water
  private touch(dt: number, h: number) {
    const b = this.b, { R } = b, m = this.mass; b.aground = false; b.sub = 0; this.slam *= 1 - dt * 5; this.down = this.afloat = false; let borne = 0;
    if (h > 4 + HALF * Math.abs(R[5]) + 5 * Math.abs(R[3])) { this.wet = 0; return; }
    if (this.base > -1 && (this.clock & 1) === 0) { const e = 3; this.gx = (terrainHeight(b.x + e, b.z) - terrainHeight(b.x - e, b.z)) / (2 * e); this.gz = (terrainHeight(b.x, b.z + e) - terrainHeight(b.x, b.z - e)) / (2 * e); }
    // Whoever has nothing to do at the lever holds her on the wheel brake.
    const grass = this.ready, park = b.sog < 1.2 && this.lever < 0.02 ? 1 : 0, hold = 0.28 * Math.max(park, smooth(0.6, 1, this.brakes));
    if (this.gear > 0.9) borne += this.foot(dt, WHEEL, m, hold + (grass ? 0 : 0.07), 0);
    borne += this.foot(dt, TAIL, m, grass ? 0 : 0.05, -this.rudder * 32 * DEG * (b.stw < 0 ? 1 : 1)); for (const p of TIPS) borne += this.foot(dt, p, m, 0, 0); for (const p of BODY) borne += this.foot(dt, p, m, 0, 0);
    this.wet = Math.min(1.5, borne / (m * G)); b.sub = this.afloat ? Math.min(1, this.wet) : 0;
  }
  /** One place that touches; returns how hard it carries. `turned` is the angle a wheel is steered to. */
  private foot(dt: number, p: Foot, m: number, brake: number, turned: number): number {
    const b = this.b, { R, wx, wy, wz } = b, px = b.x + R[0] * p.x + R[1] * p.y + R[2] * p.z, py = b.y + R[3] * p.x + R[4] * p.y + R[5] * p.z, pz = b.z + R[6] * p.x + R[7] * p.y + R[8] * p.z, ground = terrainHeight(px, pz), pen = ground - py, under = ground < 0 ? b.waterY - py : 0; if (pen <= 0 && under <= 0) return 0;
    const lx = wy * p.z - wz * p.y, ly = wz * p.x - wx * p.z, lz = wx * p.y - wy * p.x, vx = b.vx + R[0] * lx + R[1] * ly + R[2] * lz, vy = b.vy + R[3] * lx + R[4] * ly + R[5] * lz, vz = b.vz + R[6] * lx + R[7] * ly + R[8] * lz;
    if (pen > 0) {
      const { gx, gz } = this, l = 1 / Math.sqrt(1 + gx * gx + gz * gz), nx = -gx * l, nz = -gz * l, into = -(vx * nx + vy * l + vz * nz); this.down = true; this.slam = Math.max(this.slam, into);
      if (!this.mishap && ground > -0.5 && (into > p.bears || pen > 0.6)) this.crash(l > 0.95 && pen < 0.6 ? 'hard' : 'land');
      const N = Math.max(0, Math.min(p.k * pen + p.c * into, 14 * m * G)); if (!N) return 0;
      // Ahead and across as the wheel stands, level with the grass.
      const c = Math.cos(turned), s = Math.sin(turned), ax = R[0] * c + R[2] * s, az = R[6] * c + R[8] * s, q = Math.hypot(ax, az) || 1, fx = ax / q, fz = az / q, along = vx * fx + vz * fz, across = -vx * fz + vz * fx, rough = ground > 0 && !this.ready ? 1.4 : 1;
      const Fa = -N * (p.roll * rough + brake) * clamp(along / 0.25, -1, 1), Fs = -N * p.side * clamp(across / 0.6, -1, 1); this.world(p, nx * N + fx * Fa - fz * Fs, l * N, nz * N + fz * Fa + fx * Fs); return N;
    }
    if (!p.vol) return 0; this.afloat = true; const fast = Math.hypot(vx, vy, vz), q = Math.min(1, under / 0.3); if (!this.mishap && (b.sog > 31 || b.vy < -3.2)) this.crash('water');
    const D = Math.min(0.5 * RHO_W * p.area * 0.35 * fast * q + 160 * q, (0.1 * m) / dt / 8), up = RHO_W * G * p.vol * q; this.world(p, -vx * D, up - vy * D * 1.5, -vz * D); this.TX -= wx * 500 * q; this.TY -= wy * 700 * q; this.TZ -= wz * 500 * q; return up;
  }

  // ---------------------------------------------------------------- pilot
  /** Hands and feet. With simple steering the stick asks for a bank and a speed, and the pilot does the rest with the same rudders anybody has. */
  private pilot(dt: number, V: number) {
    const b = this.b, { c, wx, wy, wz } = b, k = b.mods, dead = !!this.mishap, ground = this.wet > 0.02;
    this.aloft = approach(this.aloft, ground ? 0 : 1, dt * (ground ? 2.5 : 1.2));
    this.brakes = approach(this.brakes, dead ? this.brakes : clamp(c.flaps, 0, 1), dt * 1.4 * k.rate); this.gear = approach(this.gear, c.skegs || (this.down && this.gear > 0.9) ? 1 : 0, dt / 3);
    let e = clamp(c.stick, -1, 1), a = clamp(c.steer, -1, 1), r = clamp(c.pedals, -1, 1); const given = e;
    if (this.auto > 0) this.auto--; else this.level = null;
    { const home = this.stray(ground || dead); if (this.astray) a = clamp(home * 1.5, -0.8, 0.8); }
    if (dead) e = a = r = 0;
    else if (c.assist || this.astray || this.auto > 0) {
      const heel = b.heel, q = Math.max(110, 0.5 * RHO_A * V * V), soft = Math.min(2.6, 480 / q), vs = this.slowest, heavy = Math.sqrt(this.mass / 650), power = this.runs && this.lever > 0.25;
      const bank = a * lerp(18, 48, smooth(vs * 1.02, vs * 1.35, V)) * DEG, wantRoll = clamp((bank - heel) * 1.9, -0.5, 0.5), airA = clamp((wantRoll - wx) * 2.4 * soft + this.leaned, -1, 1);
      // The speed the stick asks for, more of it in a turn; from there the way up or down that gets her to it.
      const turnt = Math.sqrt(1 / Math.max(0.5, Math.cos(heel))), mid = power ? SPEEDS.climb : lerp(SPEEDS.glide, SPEEDS.circle, smooth(0.25, 0.6, Math.abs(heel))), aim = Math.max((e > 0 ? lerp(mid, SPEEDS.slow, e) : lerp(mid, SPEEDS.fast, -e)) * heavy * turnt, vs * 1.05 * turnt);
      const path = V > 8 ? Math.asin(clamp((b.vy - this.air.y) / V, -1, 1)) : 0, gain = clamp((aim - V) * 0.28, -1.8, 1.6); let g = clamp(this.excess - gain / G, -0.45, 0.32); g = Math.min(g, ((CEILING - b.y) * 0.15) / Math.max(20, V));
      // Close to the grass he rounds out: the lower, the flatter, until she sits down by herself.
      if (!power && e > -0.35 && this.agl < 14) { const flat = (-0.3 - 0.21 * Math.max(0, this.agl - 0.3) - this.air.y) / Math.max(15, V); g = Math.max(g, lerp(flat, Math.max(g, flat), smooth(8, 14, this.agl))); }
      const lift = G / Math.max(15, V), limit = clamp((10.4 * DEG - this.alpha) * 3, -0.5, 0.5), want = clamp((g - path) * 1.6 + lift * Math.sin(heel) * Math.tan(clamp(heel, -1.1, 1.1)), -0.35, limit), err = want - wz;
      this.trimmed = clamp(this.trimmed + err * soft * 1.6 * dt * this.aloft, -0.9, 0.9);
      const calm = this.aloft * (Math.abs(bank - heel) < 0.15 ? 1 : 0); this.leaned = clamp(this.leaned + (bank - heel) * calm * dt * 0.8, -0.3, 0.3); this.braced = clamp(this.braced + this.slip * calm * dt * 0.9, -0.4, 0.4);
      const airE = this.trimmed + err * 1.25 * soft, airR = clamp(this.braced + this.slip * 2.6 + wantRoll * 0.75 * Math.min(1, soft) + (wy + lift * Math.sin(heel)) * 0.7, -1, 1);
      // On the grass the same thumb steers with the feet, the ailerons keep the wings level and the stick is held back until she flies.
      const go = this.runs && this.lever > 0.05 || b.sog > 1.5; if (!go || this.aloft > 0.5) this.keep = null; else { this.keep ??= b.heading; this.keep = b.heading + clamp(wrap(this.keep + a * lerp(0.7, 0.16, smooth(3, 18, V)) * dt - b.heading), -0.3, 0.3); } const off = this.keep === null ? 0 : wrap(this.keep - b.heading);
      const wetR = clamp(this.keep === null ? a : off * 5 + wy * 2.6, -1, 1), wetA = clamp((-heel * 5 - wx * 1.5) * Math.min(2.6, soft), -1, 1), goal = (4.6 + 2 * smooth(vs * 1.02, vs * 1.12, V)) * DEG, hand = V < 9 ? 0.85 : clamp((Math.max(goal, given > 0 ? goal + given * 3 * DEG : 0) + given * (given < 0 ? 4 : 0) * DEG - b.pitch) * 4 - wz * 1.2 + 0.35, -1, 1), /* rolling out, the wheel brake takes the weight off the tail wheel that steers: stick back */ wetE = given < 0 || this.lever > 0.05 ? hand : lerp(hand, Math.max(hand, 0.95), 1 - smooth(vs * 0.82, vs * 0.95, V)), f = this.aloft;
      if (f < 0.05) { this.leaned = this.braced = 0; this.trimmed = clamp(this.elevator * 0.5, -0.3, 0.4); }
      e = lerp(wetE, airE, f); a = lerp(wetA, airA, f); r = lerp(wetR, airR, f);
    } else {
      // Whoever flies by hand trims all the time, so that the stick comes to rest in the middle.
      this.trimmed = clamp(this.trimmed + e * dt * 0.12 * this.aloft, -0.6, 0.6); e = e * lerp(1, 0.5, smooth(26, 55, V)) + this.trimmed;
    }
    const rate = dt * 3.6 * k.rate; this.elevator = approach(this.elevator, clamp(e, -1, 1), rate); this.ailerons = approach(this.ailerons, clamp(a, -1, 1), rate); this.rudder = approach(this.rudder, clamp(r, -1, 1), rate * 0.9);
    b.rudder = this.rudder * b.spec.rudder.max * DEG;
  }
  /** Autopilot: keeps the course; the speed is left where the stick is in the middle. */
  override hold(heading: number) { const b = this.b, c = b.c, e = wrap(heading - b.heading); this.auto = 4; c.stick = 0; c.steer = this.aloft < 0.5 ? clamp(e * 2 - b.wy, -1, 1) : clamp(e * 1.4, -0.7, 0.7); }

  override get packed() { return 17; }
  protected get levers(): [number, number] { return [this.brakes, this.gear]; }
  protected set levers(v) { [this.brakes, this.gear] = v; }
  override pack() { const r = (v: number) => Math.round(v * 100) / 100; return [...super.pack(), r(this.out), this.runs ? 1 : 0, r(clamp(this.load, -9, 9))]; }
  override mirror(p: number[], o: number, k: number) { super.mirror(p, o, k); if (p.length < o + 17) return; this.out += (p[o + 14] - this.out) * k; this.runs = p[o + 15] > 0; this.load += (p[o + 16] - this.load) * k; this.down = this.wet > 0.02; this.vario = this.climbing; this.washed = this.runs ? 16 * Math.sqrt(this.lever) : 0; }
  override agree(p: number[], o: number, k: number) { super.agree(p, o, k); if (p.length >= o + 17) this.out += (p[o + 14] - this.out) * k; }
  protected override reach() { return 0; }
}
