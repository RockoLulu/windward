import { txt } from '../ui/lang.ts';
import type { BoatSim } from './boat.ts';
import type { BoatSpec, HullShape as Shape, UpgradeId, UPGRADES } from './boats.ts';
import { DEG, G, RHO_A, RHO_W, approach, clamp, lerp, smooth, wrap } from './math.ts';
import { Motor, type Bottom } from './planing.ts';
import { FLOAT, PLANE, floats } from './seaplaneShape.ts';
import type { Air, Env } from './weather.ts';
import { WAVES, type WaveSample } from './waves.ts';
import { HALF_X, HALF_Z, terrainHeight } from './world.ts';

const PILOT = PLANE.seats[0], SIT = 0.28;
/** A bush plane on two floats. `hull` is what lies in the water, `board` stands for the water rudders, `mast` for the fin, which is the highest thing on her. */
export const SEAPLANE: Omit<BoatSpec, 'main'> = {
  id: 'seaplane', name: txt('Seaplane'), kind: txt('High-wing bush plane on floats, 450 hp'),
  blurb: txt('A radial engine, a wing with struts and two floats: she is a clumsy boat up to twenty knots and a patient aircraft from fifty. Every bay is an airfield, and the wind decides which way it runs.'),
  hull: { loa: PLANE.nose - PLANE.tail, lwl: 6.9, beam: 2 * (FLOAT.z + FLOAT.half), fBow: 0.42, fStern: 0.3, transom: 1, maxAt: 0.5, full: 2, kStern: 0, kBow: 0, bowPow: 2, chined: 'floats' },
  hullMass: 2220, hullCg: 1.5338,
  crew: { n: 1, mass: 80, arm: 0, y: PILOT.y + SIT, x: PILOT.x, trapeze: false },
  board: { type: 'fixed', x: FLOAT.rudder.x, yTop: -0.28, span: 0.2, chord: FLOAT.rudder.chord, tipChord: FLOAT.rudder.chord, sweep: 0, cd0: 0.02, ballast: 0, travel: 0, bulb: 0 },
  rudder: { x: FLOAT.rudder.x, yTop: 0.14, span: 0.62, chord: 0.26, tipChord: 0.26, sweep: 0, cd0: 0.02, max: 25, rate: 70 },
  mast: { x: -5.4, height: 1.5, mass: 0, deckY: 2.55, seal: 0 },
  reefs: 0, planing: true, resid: 1, trimRate: 1, heelTarget: 45, upTwa: 0, downTwa: 180,
  hullColor: '#eef0ee', motorKn: 125, cda: 1.5, engine: { drive: 'air', cg: 0, prop: 2 * PLANE.prop.r, gear: 1, torque: 1393, rpm: 2300, idle: 560 },
};
export const SEAPLANE_UPGRADES: Record<UpgradeId, Pick<(typeof UPGRADES)[UpgradeId], 'name' | 'effect' | 'levels'>> = {
  sails: { name: txt('Engine'), effect: txt('More power: a shorter run on the water and a better climb'), levels: [txt('450 hp'), txt('480 hp'), txt('510 hp'), txt('540 hp')] },
  rig: { name: txt('Propeller'), effect: txt('Makes more pull out of the same power'), levels: [txt('Aluminium, two blades'), txt('Aluminium, three blades'), txt('Composite, three blades'), txt('Composite, four blades')] },
  hull: { name: txt('Airframe'), effect: txt('Lighter: comes off the water sooner and climbs better'), levels: [txt('As built'), txt('Light seats and cabin'), txt('Composite doors and floors'), txt('Composite floats')] },
  bottom: { name: txt('Float bottoms'), effect: txt('Less friction on the water: on the step sooner'), levels: [txt('Dented and patched'), txt('New rivets and paint'), txt('Faired and burnished'), txt('Race-prepped')] },
  foils: { name: txt('Wing'), effect: txt('Less drag and a later stall'), levels: [txt('Stock wing'), txt('Sealed gaps'), txt('Drooped leading edge'), txt('Leading edge and wing fences')] },
  gear: { name: txt('Controls'), effect: txt('Flaps, rudders and stick answer faster'), levels: [txt('Worn cables'), txt('New cables and pulleys'), txt('Ball bearings throughout'), txt('Push rods and electric flaps')] },
};
/** The two floats as one shape, for mooring lines and whoever asks how deep she lies. */
export const floatsOf = (Base: typeof Shape) => class extends Base {
  private at(s: number) { return clamp(this.x(s), FLOAT.stern, FLOAT.bow); }
  /** Ahead of the floats and behind them only the body is left. */ override half(s: number) { const x = this.x(s); return x > FLOAT.bow + 0.05 || x < FLOAT.stern - 0.05 ? 0.6 : FLOAT.z + FLOAT.halfAt(this.at(s)); }
  override sheer(s: number) { return FLOAT.deck(this.at(s)); }
  override keel(s: number) { return FLOAT.keel(this.at(s)); }
  chine(s: number) { return FLOAT.halfAt(this.at(s)); }
  chineY(s: number) { return FLOAT.chine(this.at(s)); }
  override width(s: number, y: number) { const x = this.x(s); return x < FLOAT.stern || x > FLOAT.bow || y < this.keel(s) || y > this.sheer(s) ? -1 : this.half(s); }
  override section(s: number, th: number): [number, number] { return [lerp(this.keel(s), this.sheer(s), (2 * th) / Math.PI), this.half(s) * Math.min(1, th)]; }
  override displacement() { return 2 * floats(this.tc - FLOAT.draft).volume; }
};

// ---------------------------------------------------------------- wing sections

const cut = { cl: 0, cd: 0, cm: 0, sep: 0 };
/** A wing section at any angle: `a` angle of attack, `lift` turned up by flap or rudder (radians of angle), `top` where it stalls, `sep` how much of it has let go. */
function section(a: number, zero: number, lift: number, top: number, cd0: number, cm0: number, sep: number) {
  const s = Math.sin(a), c = Math.cos(a), back = c < 0 ? 0.7 : 1, on = (5.9 * Math.sin(a - zero + lift)) * (c < 0 ? 0.6 : 1), off = 2.1 * s * c + 0.9 * lift * Math.abs(c), want = c < 0 ? smooth(10 * DEG, 18 * DEG, Math.PI - Math.abs(a)) : a > 0 ? smooth(top - 1 * DEG, top + 7 * DEG, a) : smooth(top - 1 * DEG, top + 7 * DEG, -a + 2 * zero - 0.5 * Math.max(0, lift));
  cut.sep = want; cut.cl = (on * (1 - sep) + off * sep) * back; cut.cd = cd0 + (1 - sep) * 0.0075 * cut.cl * cut.cl + sep * (0.05 + 1.85 * s * s); cut.cm = cm0 * (1 - sep) - sep * 0.2 * (cut.cl * c + cut.cd * s);
}
interface Strip { x: number; y: number; z: number; /** Lies along the span at `cy`, `cz` of its upward normal. */ cy: number; cz: number; area: number; chord: number; kind: 0 | 1 | 2; sep: number; /** Share of it in the wash of the propeller. */ wash: number }
const W = PLANE.wing, CG = PLANE.cg, HALF = PLANE.span / 2, AREA = W.chord * PLANE.span, AR = PLANE.span / W.chord;
/** Root, three pieces of flap and three of aileron on each side. */
const wing = (): Strip[] => { const o: Strip[] = [], cuts = [0, PLANE.flap.z0, 1.87, 2.96, PLANE.flap.z1, 5.13, 6.22, HALF]; for (const s of [-1, 1]) for (let i = 0; i < 7; i++) { const a = cuts[i], b = cuts[i + 1], z = (a + b) / 2; o.push({ x: W.le - W.chord / 4, y: W.y + z * W.dihedral - CG, z: s * z, cy: Math.cos(W.dihedral), cz: -s * Math.sin(W.dihedral), area: (b - a) * W.chord, chord: W.chord, kind: i === 0 ? 0 : i < 4 ? 1 : 2, sep: 0, wash: i === 0 ? 1 : i === 1 ? 0.5 : 0 }); } return o; };
const T = PLANE.tailplane, tailX = T.le - T.chord / 4;
const tail = (): Strip[] => [-1.75, -0.65, 0.65, 1.75].map((z) => ({ x: tailX, y: T.y - CG, z, cy: 1, cz: 0, area: T.chord * 1.21, chord: T.chord, kind: 1, sep: 0, wash: Math.abs(z) < 1 ? 1 : 0.1 }));
/** Fin above and the smaller one under the tail that floats make necessary. */
const fin = (): Strip[] => [{ x: -4.7, y: 3.6 - CG, z: 0, cy: 0, cz: 1, area: 0.95, chord: 1.3, kind: 1, sep: 0, wash: 0.5 }, { x: -4.55, y: 2.9 - CG, z: 0, cy: 0, cz: 1, area: 1.35, chord: 1.8, kind: 1, sep: 0, wash: 1 }, { x: -4.2, y: 2.0 - CG, z: 0, cy: 0, cz: 1, area: 0.55, chord: 1.2, kind: 0, sep: 0, wash: 0.6 }];
/** Where the air pushes on what is not wing: along, up, area from the side and from below, and flat plate from ahead. */
const BULK: [x: number, y: number, z: number, side: number, under: number, front: number][] = [[2.4, 2.0, 0, 1.0, 0.9, 0.21], [0.8, 2.0, 0, 1.9, 1.7, 0.1], [-0.8, 2.0, 0, 1.8, 1.6, 0.08], [-2.4, 2.1, 0, 1.1, 0.9, 0], [-3.7, 2.2, 0, 0.7, 0.5, 0], [1.6, 0.05, FLOAT.z, 1.7, 2, 0.1], [-2.2, 0.05, FLOAT.z, 1.5, 2, 0.09], [1.6, 0.05, -FLOAT.z, 1.7, 2, 0.1], [-2.2, 0.05, -FLOAT.z, 1.5, 2, 0.09], [0.1, 2.2, 2.3, 0.1, 0.3, 0.1], [0.1, 2.2, -2.3, 0.1, 0.3, 0.1], [0, 0.9, 0, 0.5, 0.2, 0.1]];

// ---------------------------------------------------------------- floats

const N = 12, DS = (FLOAT.bow - FLOAT.stern) / N, STEP = FLOAT.step;
/** Places along the floats where the sea is looked at. */
const SEE = [-4.3, -2.4, -0.5, 1.4, 3.2];
const FX = Float64Array.from({ length: N }, (_, i) => FLOAT.stern + (i + 0.5) * DS), FK = FX.map((x) => FLOAT.keel(x)), FC = FX.map((x) => FLOAT.halfAt(x)), FT = FX.map((x) => FLOAT.rise(x)), FD = FX.map((x) => FLOAT.deck(x)), FS = FX.map((x) => (FLOAT.keel(x + 0.02, x >= STEP) - FLOAT.keel(x - 0.02, x >= STEP)) / 0.04);
const LAG = 0.03;
/** What else can touch the ground or the water: body axes from the centre of gravity, hollow volume, size as a brake, and whether it is meant to. */
interface Knock { x: number; y: number; z: number; vol: number; area: number; soft: boolean }
const at = (x: number, y: number, z: number, vol: number, area: number, soft = false): Knock => ({ x, y: y - CG, z, vol, area, soft });
const POINTS: Knock[] = [at(3.2, 0.1, FLOAT.z, 0, 0, true), at(3.2, 0.1, -FLOAT.z, 0, 0, true), at(STEP, -FLOAT.draft, FLOAT.z, 0, 0, true), at(STEP, -FLOAT.draft, -FLOAT.z, 0, 0, true), at(-4.4, 0, FLOAT.z, 0, 0, true), at(-4.4, 0, -FLOAT.z, 0, 0, true),
  at(-0.2, 3.1, HALF, 0.12, 0.35), at(-0.2, 3.1, -HALF, 0.12, 0.35), at(-0.2, 3.02, 3.6, 0.34, 0.5), at(-0.2, 3.02, -3.6, 0.34, 0.5), at(2.9, 2.0, 0, 0.25, 0.9), at(1, 1.9, 0, 0.7, 0.8), at(-1, 1.9, 0, 0.7, 0.8), at(-3.6, 2.1, 0, 0.25, 0.4), at(-5.6, 2.5, 0, 0.1, 0.4), at(-5.6, 4.0, 0, 0.03, 0.2)];

export type Mishap = '' | 'hard' | 'land' | 'water' | 'tree' | 'house' | 'bridge' | 'mast' | 'ship';
/** Angle of the flaps for each notch: up, take-off, landing. */
export const NOTCHES = [0, 0.5, 1];
const FLAP = 50 * DEG;
/** Above this she thins out, and this far inside the edge of the world the pilot turns back, metres. */
export const CEILING = 1500, TURN_BACK = 600;

/** Everything that makes her float, plane, fly and fall, in full attitude. She does not use the step of the other motor boats at all. */
export class Plane extends Motor {
  /** Surfaces, -1..1: elevator + lifts the nose, ailerons + roll to starboard, rudder + turns the nose to starboard. */
  elevator = 0; ailerons = 0; rudder = 0;
  /** 0 up .. 1 fifty degrees. Water rudders 0 down .. 1 lifted. */
  flaps = NOTCHES[1]; lifted = 0;
  /** Speed through the air and climb, m/s; metres from the keels to whatever is below, sea or land; angle of attack and side slip, radians. */
  airspeed = 0; climbing = 0; agl = 0; alpha = 0; slip = 0;
  /** Share of the wing that has let go, and is the horn sounding? */
  stall = 0; horn = false;
  /** Share of the weight the floats carry by floating, and how deep each goes at the step, port and starboard, metres. */
  wet = 1; readonly sunk: [number, number] = [0, 0];
  /** 0 on the water .. 1 flying, a moment late. */
  aloft = 0;
  /** What put an end to the flight. */
  mishap: Mishap = '';
  /** Load factor felt on board, g. */
  g = 1;
  /** Beyond the edge: the pilot is turning back. */
  astray = false;
  /** Height the autopilot keeps, metres above the sea; null while it does not fly. */
  level: number | null = null; private auto = 0;
  /** Pull of the propeller, N, and the speed it adds to the air behind it. */
  pull = 0; washed = 0;
  private readonly wing = wing(); private readonly tail = tail(); private readonly fin = fin(); private readonly air: Air = { x: 0, y: 0, z: 0, roll: 0 };
  private down = 0; private twist = 0; private trimmed = 0; private leaned = 0; private braced = 0; private lean = 0; private clock = 0; private fresh = true; /** Push of the bottom this moment, and over the twentieth of a second that breaks things, g. */ private now = 0; private blow = 0; /** Course kept on the water while nobody steers. */ private keep: number | null = null;
  private readonly added = new Float64Array(4 * N); private readonly h = new Float64Array(10); private readonly hr = new Float64Array(10);
  private readonly wave: WaveSample = { h: 0, sx: 0, sz: 0, vx: 0, vy: 0, vz: 0, dx: 0, dz: 0 }; private readonly amp = new Float64Array(WAVES);
  // Her floats are worked out here, not by the parent.
  constructor(b: BoatSim) { super(b, {} as Bottom, { transom: 0 }); b.c.flaps = this.flaps; }
  override get px() { return PLANE.prop.x; }
  override get py() { return PLANE.prop.y; }
  /** Moving through the air with nothing of her in the water. */
  override get airborne() { return this.wet < 0.001 && this.agl > 0.15; }
  /** Stalling speed as she is now, straight and level without power, m/s. */
  get slowest() { return lerp(29.8, 24.4, 1 - (1 - this.flaps) ** 2) * Math.sqrt(this.b.mass / 2300) / Math.sqrt(this.b.mods.foilMax); }
  override reset() { super.reset(); this.elevator = this.ailerons = this.rudder = this.lifted = this.airspeed = this.climbing = this.alpha = this.slip = this.stall = this.aloft = this.down = this.twist = this.trimmed = this.leaned = this.braced = this.lean = this.pull = this.washed = this.now = this.blow = 0; this.keep = this.level = null; this.auto = 0; this.mishap = ''; this.horn = this.astray = false; this.wet = this.g = 1; this.fresh = true; this.added.fill(0); for (const l of [this.wing, this.tail, this.fin]) for (const s of l) s.sep = 0; }
  protected drive() {}

  override whole(dt: number, env: Env) {
    const b = this.b, { R } = b, k = b.mods;
    this.FX = this.FY = this.FZ = this.TX = this.TY = this.TZ = 0;
    const h = b.y - CG - Math.max(b.waterY, terrainHeight(b.x, b.z)); this.agl = h;
    if (this.fresh || (this.clock++ & 1) === 0) env.air(b.x, Math.max(0.5, b.y - CG), b.z, this.air, b.wind, R[2], R[8]);
    // --- through the air, body axes
    const A = this.air, wx = b.vx - A.x, wy = b.vy - A.y, wz = b.vz - A.z, u = R[0] * wx + R[3] * wy + R[6] * wz, n = R[1] * wx + R[4] * wy + R[7] * wz, v = R[2] * wx + R[5] * wy + R[8] * wz, V = Math.sqrt(u * u + n * n + v * v);
    this.airspeed = V; this.climbing = b.vy; this.alpha = V > 2 ? Math.atan2(-n, u) : 0; this.slip = V > 2 ? Math.asin(clamp(v / V, -1, 1)) : 0;
    this.pilot(dt, V);
    this.weigh();
    this.engine(dt, u, V, k);
    this.aero(dt, u, n, v, V, h, k);
    this.water(dt, env, h);
    this.touch(dt, h);
    this.move(dt);
    this.fresh = false;
  }
  private weigh() {
    const b = this.b, { R, spec: s } = b, m = this.bare, p = s.crew.mass, put = (x: number, y: number, z: number, w: number) => this.add(x, y - CG, z, -G * R[3] * w, -G * R[4] * w, -G * R[5] * w);
    put(-p * PILOT.x / s.hullMass, s.hullCg, 0, m); if (b.hands.length) for (const o of b.hands) put(o.x, o.y, o.z, p); else put(PILOT.x, s.crew.y, PILOT.z, p);
  }
  /** Without people. For every passenger some of the freight stays on the quay, half of what he weighs. */
  private get bare() { const s = this.b.spec; return s.hullMass * this.b.mods.hullMass - Math.max(0, this.b.hands.length - 1) * s.crew.mass * 0.5; }
  /** With everybody on board. */
  override get mass() { return this.bare + Math.max(1, this.b.hands.length) * this.b.spec.crew.mass; }

  private engine(dt: number, u: number, V: number, k: BoatSim['mods']) {
    const b = this.b, e = this.e, off = !!this.mishap || b.capsized || this.b.c.motor < -0.02, want = off ? 0 : clamp(b.c.motor, 0, 1);
    this.lever = approach(this.lever, want, dt * 0.9 * k.rate);
    const L = this.lever, full = e.rpm / 9.55, idle = e.idle / 9.55, thin = 1 - 0.6 * smooth(CEILING - 250, CEILING + 60, b.y), hp = 1 + (k.lift - 1) * 2, r = L * L * (3 - 2 * L) * 0.35 + L * 0.65, P = e.torque * full * hp * (off ? 0 : r) * thin;
    // The governor turns the blades so that she keeps her revs; with the throttle closed the wind turns them.
    const goal = off ? Math.min(idle, Math.max(0, V - 18) * 2) : Math.max(idle + (full - idle) * Math.min(1, L * 1.9), Math.min(full * 0.8, idle * 0.7 + V * 2.1)); this.w += clamp(goal - this.w, -60 * dt, 75 * dt);
    const A = Math.PI * PLANE.prop.r ** 2, q = 0.5 * RHO_A * u * Math.abs(u), good = (0.68 + 0.15 * smooth(4, 48, u)) * (1 + (1 - k.mast) * 0.09), un = Math.max(0, u);
    // Power into the air: thrust times the speed of the air through the disc.
    let vi = Math.max(1, this.washed / 1.7); for (let i = 0; i < 3; i++) { const t = (good * P) / (un + vi + 0.5); vi += (-un / 2 + Math.sqrt((un * un) / 4 + t / (2 * RHO_A * A)) - vi) * 0.6; }
    this.pull = (good * P) / (un + vi + 0.5) - 0.045 * A * q * (1 - Math.min(1, L * 5)) + (off || L > 0.02 ? 0 : 60 - 12 * Math.max(0, Math.min(5, V)));
    this.washed = P > 100 ? vi * 1.7 : 0; const Q = P / Math.max(60, this.w); this.twist = V + this.washed > 3 ? clamp((Q / (RHO_A * A * (V + vi + 2) * 0.9 * PLANE.prop.r)) * 0.55, -8, 8) : 0;
    const X = PLANE.prop.x, Y = PLANE.prop.y - CG;
    // At an angle the blade going down bites harder than the one going up. She turns clockwise seen from the seat, and pushes back the other way.
    this.add(X, Y, 0.22 * clamp(this.alpha, -0.4, 0.4) * PLANE.prop.r, this.pull, 0, 0); this.TX -= Q * 0.75;
    // Nobody can reverse the propeller: with the engine stopped somebody stands on a float with a paddle.
    if (this.wet > 0.3 && b.c.motor < -0.02) this.add(-1, -CG, 0, -170 * -b.c.motor * clamp(1 + u / 0.9, 0, 1), 0, 0);
  }

  private strip(s: Strip, dt: number, u: number, n: number, zero: number, lift: number, top: number, cd0: number, cm0: number, seat: number) {
    const V2 = u * u + n * n; if (V2 < 0.5) return 0; const V = Math.sqrt(V2), cx = u / V, cn = n / V; section(Math.atan2(-n, u) + seat, zero, lift, top, cd0, cm0, s.sep);
    // The flow lets go and comes back within a few chords.
    s.sep += (cut.sep - s.sep) * Math.min(1, (dt * V) / (s.chord * (cut.sep > s.sep ? 4 : 7)));
    const q = 0.5 * RHO_A * V2 * s.area, Fn = q * (cut.cl * cx - cut.cd * cn); this.add(s.x, s.y, s.z, q * (-cut.cl * cn - cut.cd * cx), Fn * s.cy, Fn * s.cz);
    const m = q * s.chord * cut.cm; this.TZ += m * s.cy; if (s.cz) this.TY -= m * s.cz; return cut.cl;
  }
  private aero(dt: number, u: number, n: number, v: number, V: number, h: number, k: BoatSim['mods']) {
    const { wx, wy, wz } = this.b, air = this.air, best = k.foilMax, slick = 0.6 + k.foilDrag / 3, near = Math.max(1, h + W.y), g = ((16 * near) / PLANE.span) ** 2, free = g / (1 + g);
    const f = this.flaps * FLAP, bite = f * lerp(0.44, 0.385, this.flaps), droop = this.flaps * 20 * DEG, a = this.ailerons;
    let mean = 0, turn = 0, gone = 0, edge = -1;
    for (const s of this.wing) {
      const w = s.wash * this.washed, uu = u - wz * s.y + wy * s.z + w, z = s.z / HALF, vv = v + wx * s.y - wy * s.x, nn = (n + wz * s.x - wx * s.z - air.roll * z) * s.cy + vv * s.cz;
      // The wing meets air that it has pushed down itself: less so close to the surface, more so where the lift is lopsided.
      const own = (this.down * (0.86 + 0.34 * z * z) * free + this.lean * z) * Math.abs(uu);
      const ail = s.kind === 2 ? (s.z > 0 ? -a : a) * (((s.z > 0 ? -a : a) > 0 ? 15 : 25) * DEG) : 0, lift = s.kind === 1 ? bite : s.kind === 2 ? 0.42 * (ail + droop) : 0, top = (12.6 - (s.kind === 1 ? 1.7 * this.flaps : 0.8 * this.flaps) - (ail > 0 ? 6 * ail : 0) + (Math.abs(z) > 0.55 ? 1.4 : 0)) * DEG * best;
      const cl = this.strip(s, dt, uu, nn + own, -2.6 * DEG, lift, top, (0.0105 + (s.kind === 1 ? 0.13 * this.flaps ** 1.8 : 0.012 * this.flaps) + 0.03 * ail * ail) * slick, -0.045 - 1.1 * lift, W.incidence) * (s.kind ? 1 : 0.85);
      mean += (cl * s.area) / AREA; turn += (cl * z * s.area) / AREA; gone += (s.sep * s.area) / AREA; edge = Math.max(edge, Math.atan2(-(nn + own), uu) + W.incidence - top + 1.2 * DEG);
    }
    const quick = Math.min(1, dt * Math.max(6, V * 0.5)); this.down += ((mean / (Math.PI * AR * 0.82)) - this.down) * quick; this.lean += (((turn * 6) / (Math.PI * AR * 0.82)) - this.lean) * quick;
    this.stall = gone; this.horn = V > 12 && edge > 0 && !this.mishap && this.wet < 0.4;
    // --- tail, in the downwash of the wing and the wash of the propeller
    const e = this.elevator * (this.elevator > 0 ? 28 : 20) * DEG;
    for (const s of this.tail) { const w = s.wash * this.washed, uu = u - wz * s.y + wy * s.z + w, nn = n + wz * s.x - wx * s.z + Math.abs(u) * this.down * 1.55 * lerp(0.75, 1, free); this.strip(s, dt, uu, nn, 0, -0.55 * e, 15 * DEG, 0.011 + 0.05 * e * e, 0, -2.2 * DEG); }
    const r = this.rudder * 25 * DEG;
    for (const s of this.fin) { const uu = u - wz * s.y + s.wash * this.washed, nn = v + wx * s.y - wy * s.x - s.wash * this.twist * (s.y > 0.5 ? 1 : -0.4); this.strip(s, dt, uu, nn, 0, s.kind ? -0.52 * r : 0, 17 * DEG, 0.012 + 0.05 * r * r, 0, -0.55 * DEG); }
    // Rigged so that she flies straight at cruising speed against the turning of the propeller.
    this.TX += 0.24 * RHO_A * u * Math.abs(u);
    // --- everything that is only in the way
    for (const [x, Y, z, side, under, front] of BULK) { const y = Y - CG, ux = u - wz * y + wy * z, uy = n + wz * x - wx * z, uz = v + wx * y - wy * x, q = 0.5 * RHO_A * Math.sqrt(ux * ux + uy * uy + uz * uz); this.add(x, y, z, -q * front * slick * ux, -q * under * 0.95 * uy, -q * side * 0.85 * uz); }
  }

  // ---------------------------------------------------------------- water
  private water(dt: number, env: Env, h: number) {
    const b = this.b, { R, wx, wy, wz } = b, k = b.mods, W = env.waves;
    this.slam *= 1 - dt * 5; this.front = FLOAT.stern;
    if (h > 14) { if ((this.clock & 15) === 0) b.waterY = 0; b.sub = this.wet = this.plane = this.now = 0; this.sunk[0] = this.sunk[1] = 0; this.added.fill(0); this.fresh = true; return; }
    const cutK = 3.2 / 1.6, att = env.map.shelterAt(b.x, b.z), wv = W.sample(b.x, b.z, att, cutK, this.wave), first = this.fresh;
    b.shX = wv.dx; b.shZ = wv.dz; b.waterY = wv.h + (env.wash?.height(b.x, b.z) ?? 0);
    if (first || (this.clock & 1) === 0) {
      for (let i = 0; i < WAVES; i++) this.amp[i] = (W.amp[i] / (1 + (W.k[i] / cutK) ** 4)) * att;
      const nr = Math.hypot(R[0], R[6]) || 1, fx = R[0] / nr, fz = R[6] / nr, side = R[4] < 0 ? -1 : 1;
      for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) { const lx = SEE[i] * nr, lz = (j ? 1 : -1) * FLOAT.z * side, x = b.x + fx * lx - fz * lz, z = b.z + fz * lx + fx * lz, id = i * 2 + j; let H = env.wash?.n ? env.wash.height(x, z) : 0; for (let q = 0; q < WAVES; q++) if (this.amp[q] > 1e-4) H += this.amp[q] * Math.cos(W.kx[q] * (x + wv.dx) + W.kz[q] * (z + wv.dz) + W.phase[q]); this.hr[id] = first ? 0 : clamp((H - this.h[id]) / (2 * dt), -8, 8); this.h[id] = H; }
    }
    // Speed through the water, which itself moves with the waves.
    const ax = b.vx - 0.75 * wv.vx, az = b.vz - 0.75 * wv.vz, u = R[0] * ax + R[3] * b.vy + R[6] * az, n = R[1] * ax + R[4] * b.vy + R[7] * az, v = R[2] * ax + R[5] * b.vy + R[8] * az, au = Math.abs(u), m = b.mass, up = Math.max(0.25, Math.abs(R[4])), flat = smooth(0.35, 0.65, R[4]);
    const nx = R[3] - (R[0] * wv.sx + R[6] * wv.sz), ny = R[4] - (R[1] * wv.sx + R[7] * wv.sz), nz = R[5] - (R[2] * wv.sx + R[8] * wv.sz);
    // Past a few knots the water leaves the bottom at the step and runs on straight, so that the after part hangs clear of it.
    // On glassy water no air gets under the floats, and she sticks to it.
    const apart = smooth(3.5, 8, u) * flat, Cf = (0.075 / (Math.log10(Math.max(3e5, (au * 4) / 1.19e-6)) - 2) ** 2) * k.friction * (1.12 - 0.12 * smooth(0.02, 0.12, W.hs * att)), i0 = FX.findIndex((x) => x >= STEP); let vol = 0, hit = 0, push = 0;
    for (let j = 0; j < 2; j++) {
      const sd = j ? 1 : -1, zf = sd * FLOAT.z; let line = 1e9; this.sunk[j] = 0;
      const sea = (x: number, a: Float64Array) => { const t = clamp((x - SEE[0]) / 1.88, 0, 3.999), i = t | 0; return lerp(a[i * 2 + j], a[i * 2 + 2 + j], t - i); };
      { const X = STEP, Y = -FLOAT.draft - CG, yk = b.y + R[3] * X + R[4] * Y + R[5] * zf; this.sunk[j] = Math.max(0, sea(X, this.h) - yk); line = Math.min(sea(X, this.h), yk); }
      for (let i = N - 1; i >= 0; i--) {
        const X = FX[i], Y = FK[i] - CG, yk = b.y + R[3] * X + R[4] * Y + R[5] * zf, rate = sea(X, this.hr); let H = sea(X, this.h);
        if (i < i0) { const back = STEP - X, trail = line + back * (R[3] * -0.0 + 0.035) + 0.012 * back * back; if (trail < H) H = lerp(H, trail, apart); }
        const full = FD[i] - FK[i], d = clamp((H - yk) / up, 0, 1.2), id = (j * N + i) * 2, c = FC[i], t = FT[i];
        // Floating: the V, then the straight sides, then a sealed box however she lies.
        const deep = Math.min(d, full), box = clamp(0.5 + (H - (yk + R[4] * full * 0.5)) / (0.9 * (Math.abs(R[4]) * full + (1 - Math.abs(R[4])) * c)), 0, 1) * c * 2 * (full - c * t * 0.5), area = lerp(box, deep < c * t ? (deep * deep) / t : c * c * t + 2 * c * (deep - c * t), flat);
        if (area <= 1e-5) { this.added[id] = this.added[id + 1] = 0; continue; }
        const lost = 1 - 0.35 * this.plane, B = RHO_W * G * area * DS * lost, vyw = b.vy + R[3] * (wy * zf - wz * Y) + R[4] * (wz * X - wx * zf) + R[5] * (wx * Y - wy * X) - rate, damp = -RHO_W * DS * c * 1.7 * vyw * (0.9 + 0.7 * Math.abs(vyw)) * Math.min(1, area / (c * c));
        const mid = Y + Math.min(d, full) * 0.6; vol += area * DS; this.add(X, mid, zf, nx * B + R[3] * damp, ny * B + R[4] * damp, nz * B + R[5] * damp);
        const uy = n + wz * X - wx * zf - rate * R[4], uz = v + wx * Y - wy * X, ux = u - wz * Y + wy * zf;
        if (flat > 0) for (let s = -1; s < 2; s += 2) {
          // Throwing the water aside: half a V at a time, so that a bank or a slide loads one side more.
          const ty = clamp(t + (R[5] / up) * s, 0.12, 2), w = Math.min(c, (d * 1.5) / ty), q = id + (s > 0 ? 1 : 0), len = Math.sqrt(1 + t * t + FS[i] * FS[i]), Vn = (ux * FS[i] - uy + uz * s * t) / len, M = 0.71 * RHO_W * w * w, ahead = i < N - 1 && i !== i0 - 1 ? this.added[q + 2] : 0, rise = (M - this.added[q]) / LAG; this.added[q] += rise * dt;
          if (Vn > 0) { let p = Vn * (Math.max(0, M - ahead) * Math.max(0, ux) + Math.max(0, rise) * DS + RHO_W * DS * 0.7 * w * Vn) * flat; p /= 1 + p / (m * G * 0.9); this.add(X, Y + w * t * 0.5, zf + s * w * 0.55, (-p * FS[i]) / len, p / len, (-p * s * t) / len); push += p / len; hit += p / len; }
          const wet = DS * w * Math.sqrt(1 + t * t); this.add(X, Y, zf, -0.5 * RHO_W * wet * Cf * ux * Math.abs(ux), 0, 0);
        }
        // Keel and chine hold her sideways; a float pushed under takes the water on its deck and is dragged down.
        const dk = Math.min(d, 0.4); this.add(X, Y + dk * 0.5, zf, 0, 0, -RHO_W * DS * dk * (0.75 * Math.abs(uz) + 0.42 * au) * uz);
        if (d >= full - 0.02 && flat > 0) { const over = clamp((d - full) / 0.15, 0, 1) * flat, face = 0.5 * RHO_W * 2 * c * full * 0.22 * ux * Math.abs(ux) * over * (X > 0.5 ? 1 : 0.25); this.add(X, Y + full * 0.5, zf, -face, -0.35 * Math.abs(face) * (X > 0.5 ? 1 : 0), 0); }
        if (d > 0.03) this.front = Math.max(this.front, X);
      }
    }
    const share = vol * RHO_W / m; this.wet = Math.min(1.5, share + push / (m * G) * 0.5); b.sub = Math.min(1.5, share); this.lift += (hit / (m * G) - this.lift) * Math.min(1, dt * 6); this.slam = Math.max(this.slam, hit / (m * G)); this.now = hit / (m * G);
    this.plane += ((share < 0.02 && push < 1 ? 0 : smooth(0.35, 0.8, push / Math.max(1, (push + share * m * G)))) - this.plane) * Math.min(1, dt * 4);
    if (share > 0.002) {
      // Waves of her own making: the hump she has to climb before she planes.
      const fn = au / Math.sqrt(G * 6.9), hump = 0.13 * smooth(0.3, 0.62, fn) * (1 - 0.75 * smooth(0.8, 1.5, fn)) * Math.min(1, share); this.add(-0.6, -0.2 - CG, 0, -Math.sign(u) * m * G * (hump + 0.004 * Math.min(1, au)), 0, 0);
      const held = Math.min(1, share); this.TX -= wx * m * 1.5 * held; this.TZ -= wz * m * 2.2 * held; this.TY -= wy * m * (0.7 + 0.12 * au) * held;
      // Water rudders.
      const Q = FLOAT.rudder, on = 1 - this.lifted; if (on > 0.05) for (let j = -1; j < 2; j += 2) { const Y = Q.y - Q.deep * 0.7 - CG, zf = j * FLOAT.z, yr = b.y + R[3] * Q.x + R[4] * Y + R[5] * zf; if (this.h[j > 0 ? 1 : 0] - yr < 0) continue; const ux = u - wz * Y, uz = v + wx * Y - wy * Q.x, V2 = ux * ux + uz * uz; if (V2 < 1e-4) continue; const a = Math.atan2(uz, ux) + this.rudder * 30 * DEG * (ux < 0 ? 1 : 1), cl = clamp(3 * Math.sin(a) * Math.cos(a), -1.1, 1.1); this.add(Q.x, Y, zf, -0.5 * RHO_W * V2 * 0.11 * on * (0.02 + 0.5 * Math.sin(a) ** 2), 0, -0.5 * RHO_W * V2 * 0.11 * on * cl); }
    }
  }

  // ---------------------------------------------------------------- land, and whatever is not a float in the water
  private touch(dt: number, h: number) {
    const b = this.b, { R, wx, wy, wz } = b, m = b.mass; b.aground = false; const roll = Math.max(0, HALF * Math.abs(R[5]) + 6 * Math.abs(R[3]));
    if (h > 6 + roll) { b.sub = Math.min(b.sub, 1); return; }
    for (const p of POINTS) {
      const px = b.x + R[0] * p.x + R[1] * p.y + R[2] * p.z, py = b.y + R[3] * p.x + R[4] * p.y + R[5] * p.z, pz = b.z + R[6] * p.x + R[7] * p.y + R[8] * p.z;
      const lx = wy * p.z - wz * p.y, ly = wz * p.x - wx * p.z, lz = wx * p.y - wy * p.x, vx = b.vx + R[0] * lx + R[1] * ly + R[2] * lz, vy = b.vy + R[3] * lx + R[4] * ly + R[5] * lz, vz = b.vz + R[6] * lx + R[7] * ly + R[8] * lz, fast = Math.hypot(vx, vy, vz);
      const ground = terrainHeight(px, pz), pen = ground - py;
      if (pen > 0) {
        const e = 2, gx = (terrainHeight(px + e, pz) - terrainHeight(px - e, pz)) / (2 * e), gz = (terrainHeight(px, pz + e) - terrainHeight(px, pz - e)) / (2 * e), l = 1 / Math.sqrt(1 + gx * gx + gz * gz), into = (vx * gx - vy + vz * gz) * l;
        if (ground > -0.5 && !this.mishap && (p.soft ? into > 3.4 : fast > 5)) this.crash(p.soft && l > 0.93 ? 'hard' : 'land');
        const up = Math.max(0, Math.min(pen, 0.7) * m * 34 + Math.max(-1, into) * m * 3), rub = ((p.soft ? 0.42 : 0.7) * up) / Math.max(0.5, fast), Fx = -gx * l * up - vx * rub, Fy = l * up - vy * rub * 0.2, Fz = -gz * l * up - vz * rub;
        this.world(p, Fx, Fy, Fz); b.aground = true; continue;
      }
      if (p.soft) continue; const under = b.waterY - py; if (under <= 0) continue;
      if (!this.mishap && fast > 22) this.crash('water');
      const q = Math.min(1, under / 0.4), D = Math.min(0.5 * RHO_W * p.area * 0.7 * fast * q + 90 * q, (0.12 * m) / dt / 8); this.world(p, -vx * D, RHO_W * G * p.vol * q * (1 - 0.3 * b.soak) - vy * D * 1.4, -vz * D);
    }
  }
  private world(p: Knock, Fx: number, Fy: number, Fz: number) { const R = this.b.R; this.add(p.x, p.y, p.z, R[0] * Fx + R[3] * Fy + R[6] * Fz, R[1] * Fx + R[4] * Fy + R[7] * Fz, R[2] * Fx + R[5] * Fy + R[8] * Fz); }
  /** The end of this flight, and why. */
  crash(why: Mishap) { if (this.mishap) return; this.mishap = why; this.b.events.push('crash'); }

  // ---------------------------------------------------------------- pilot
  /** Hands and feet. With simple steering the stick asks for a bank and a climb, and the pilot does the rest with the same rudders anybody has. */
  private pilot(dt: number, V: number) {
    const b = this.b, { c, wx, wy, wz } = b, k = b.mods, dead = !!this.mishap || b.capsized, water = b.sub > 0.02 || this.wet > 0.02;
    this.aloft = approach(this.aloft, water ? 0 : 1, dt * (water ? 2.5 : 1.2));
    // At speed the air pushes the flaps back up: nobody can lower them all the way.
    this.flaps = approach(this.flaps, dead ? this.flaps : Math.min(clamp(c.flaps, 0, 1), lerp(1, 0.3, smooth(40, 54, V))), dt * 0.22 * k.rate);
    const slow = V < 11 && water; this.lifted = approach(this.lifted, dead || (c.assist ? slow : c.skegs) ? 0 : 1, dt * 0.8);
    let e = clamp(c.stick, -1, 1), a = clamp(c.steer, -1, 1), r = clamp(c.pedals, -1, 1);
    if (this.auto > 0) this.auto--; else this.level = null;
    { const over = Math.max(Math.abs(b.x) - HALF_X, Math.abs(b.z) - HALF_Z) + TURN_BACK, home = wrap(Math.atan2(-b.x, b.z) - b.heading);
      if (water || dead) this.astray = false; else if (!this.astray) this.astray = over > 0 && Math.abs(home) > 1.3; else if (over < -40 && Math.abs(home) < 0.5) this.astray = false;
      if (this.astray) { a = clamp(home * 1.5, -0.7, 0.7); e = Math.max(e, 0.05); } }
    if (dead) e = a = r = 0;
    else if (c.assist || this.astray || this.auto > 0) {
      const heel = b.heel, q = Math.max(120, 0.5 * RHO_A * V * V), soft = Math.min(3, 1100 / q), vs = this.slowest, path = V > 5 ? Math.asin(clamp(b.vy / V, -1, 1)) : 0;
      const bank = a * lerp(24, 50, smooth(vs * 1.1, vs * 1.9, V)) * DEG, wantRoll = clamp((bank - heel) * 2.6 + this.leaned, -1, 1), airA = clamp((wantRoll - wx) * 0.75 * soft, -1, 1);
      // Climb asked for, less whatever the speed does not allow. Without power, whoever pulls gets what he pulls for.
      let g = e > 0 ? e * 12 * DEG : e * 16 * DEG; g -= clamp((vs * (e < 0.12 ? 1.3 : 1.18) - V) * 0.035, 0, 0.3) * (e < 0.12 ? 1 : smooth(0.1, 0.5, this.lever)); g = Math.min(g, ((CEILING - b.y) * 0.12) / Math.max(20, V));
      const lift = G / Math.max(18, V), wantPitch = (g - path) * 1.5 * (1 + 0.6 * Math.abs(e)) + lift * Math.sin(heel) * Math.tan(clamp(heel, -1.1, 1.1)), most = lerp(0.45, V > 8 ? clamp((12 * DEG - this.alpha) * 3.5, -0.5, 0.45) : 0.45, e < 0.12 ? 1 : smooth(0.1, 0.5, this.lever)), err = clamp(wantPitch, -0.35, most) - wz;
      this.trimmed = clamp(this.trimmed + err * soft * 1.5 * dt * this.aloft, -0.8, 1); // The propeller turns her to port; he holds against it until the wings are level and the ball is in the middle.
      const calm = this.aloft * (Math.abs(bank - heel) < 0.12 ? 1 : 0); this.leaned = clamp(this.leaned + (bank - heel) * calm * dt * 1.2, -0.3, 0.3); this.braced = clamp(this.braced + this.slip * calm * dt * 0.9, -0.4, 0.4);
      const airE = this.trimmed + err * 1.1 * soft, airR = clamp(this.braced + (this.slip * 2.2 + (wy + lift * Math.sin(heel)) * 0.8) * Math.min(1.6, soft), -1, 1);
      // On the water the same thumb turns her with the rudders, and the stick finds the angle at which the floats run best.
      const goal = (V < 9 ? 4 : lerp(7, 5.2, smooth(12, 20, V)) + 4 * smooth(vs * 0.92, vs * 1.03, V)) * DEG + (e > 0 ? e * 5 * smooth(vs * 0.98, vs * 1.08, V) : e * 7) * DEG, wetE = clamp((goal - b.pitch) * 5.5 - wz * 1.6 + (V < 11 ? 0.5 : 0.12), -1, 1), wetA = clamp((-heel * 3 - wx) * Math.min(3, soft), -1, 1), going = this.lever > 0.03 || b.sog > 2; if (Math.abs(a) > 0.05 || !going || this.aloft > 0.5) this.keep = null; else this.keep ??= b.heading;
      const off = this.keep === null ? 0 : wrap(this.keep - b.heading), wetR = clamp(this.keep === null ? a : this.braced + off * 5 + wy * 2.4, -1, 1), f = this.aloft;
      if (f < 0.05) { this.leaned = 0; this.braced = this.keep === null || V < 6 ? 0 : clamp(this.braced + off * dt * 2.5, -0.5, 0.5); } if (f < 0.05) this.trimmed = clamp(wetE * 0.4, -0.2, 0.3);
      e = lerp(wetE, airE, f); a = lerp(wetA, airA, f); r = lerp(wetR, airR, f);
    } else {
      // Whoever flies by hand trims all the time, so that the stick comes to rest in the middle.
      this.trimmed = clamp(this.trimmed + e * dt * 0.12 * this.aloft, -0.5, 0.6); e = e * lerp(1, 0.55, smooth(28, 60, V)) + this.trimmed; if (!water || b.c.pedals) r = c.pedals;
    }
    const rate = dt * 3.4 * k.rate; this.elevator = approach(this.elevator, clamp(e, -1, 1), rate); this.ailerons = approach(this.ailerons, clamp(a, -1, 1), rate); this.rudder = approach(this.rudder, clamp(r, -1, 1), rate * 0.8);
    b.rudder = this.rudder * b.spec.rudder.max * DEG;
  }

  /** Autopilot: course, and in the air the height as well. Called again and again for as long as it is on. */
  override hold(heading: number) {
    const b = this.b, c = b.c, e = wrap(heading - b.heading); this.auto = 4;
    if (this.aloft < 0.5) { this.level = null; c.stick = 0; c.steer = Math.abs(e) < 0.04 && b.sog > 6 ? 0 : clamp(e * 2.2 + b.wy * 1.4, -1, 1); return; }
    // Switched on in a take-off, it climbs clear of the masts first.
    this.level ??= this.agl < 40 ? b.y + 80 : b.y; const want = clamp((this.level - b.y) * 0.22, -4, 5), V = Math.max(25, this.airspeed);
    c.steer = clamp(e * 1.5, -0.6, 0.6); c.stick = clamp(want > 0 ? want / (V * 0.21) : want / (V * 0.28), -0.7, 0.8);
  }

  private move(dt: number) {
    const b = this.b, { R, wx, wy, wz } = b, m = this.mass, s = m / 2300, w = Math.min(1, b.sub), Ix = 4700 * s * (1 + 0.15 * w), Iy = 8800 * s * (1 + 0.25 * w), Iz = 5700 * s * (1 + 0.35 * w);
    // Capsized: others come and pull her over, as they do for every boat that is too big for her crew.
    if (b.capsized) { b.down += dt; b.soak = Math.min(1, b.soak + dt / 20); const pull = smooth(8, 11, b.down) * (1 - smooth(0.75, 0.97, R[4])); if (pull > 0) this.TX -= (Math.sign(b.heel) * m * 34 * pull + wx * Ix * 0.9); this.TX -= wx * Ix * 0.4; this.TZ -= wz * Iz * 0.5; } else b.down = 0;
    this.g += (this.FY / (m * G) + R[4] - this.g) * Math.min(1, dt * 12);
    const ax = this.FX / m, ay = this.FY / m, az = this.FZ / m; b.vx += (R[0] * ax + R[1] * ay + R[2] * az) * dt; b.vy += (R[3] * ax + R[4] * ay + R[5] * az) * dt; b.vz += (R[6] * ax + R[7] * ay + R[8] * az) * dt;
    b.wx = clamp(wx + ((this.TX - (Iz - Iy) * wy * wz) / Ix) * dt, -6, 6); b.wy = clamp(wy + ((this.TY - (Ix - Iz) * wz * wx) / Iy) * dt, -4, 4); b.wz = clamp(wz + ((this.TZ - (Iy - Ix) * wx * wy) / Iz) * dt, -4, 4);
    this.blow += (this.now - this.blow) * Math.min(1, dt * 18); if (!this.mishap && this.blow > 5.5) this.crash('hard');
    b.travel(dt);
  }
  /** Turned over in the water, and up again. */
  override upset() { const b = this.b; if (!b.capsized && this.wet + b.sub > 0.02 && b.sog < 9 && b.R[4] < 0.1 && this.agl < 3) { b.capsized = true; b.c.motor = 0; b.events.push('capsize'); } else if (b.capsized && b.R[4] > 0.9) { b.capsized = false; b.soak = 0; b.c.motor = 0; b.events.push('righted'); } }

  /** Somebody else's plane: she goes on along her curve until the next report, and is eased onto it. */
  override follow(p: number[], age: number, dt: number, env: Env) {
    const b = this.b, a = clamp(age, 0, 1.6), k = 1 - Math.exp(-dt * 7), w = Math.hypot(p[10], p[11], p[12]), wet = (p[22 + 11] ?? 1) > 0.02, sp = Math.hypot(p[7], p[9]);
    // Turn of her path over the ground, from her bank: nearly all the way she goes between two reports.
    const q = this.qa; q[0] = p[3]; q[1] = p[4]; q[2] = p[5]; q[3] = p[6]; const heel = Math.atan2(-2 * (q[1] * q[2] - q[3] * q[0]), 1 - 2 * (q[0] * q[0] + q[2] * q[2])), rate = wet || sp < 12 ? 0 : clamp((G / sp) * Math.tan(clamp(heel, -1.2, 1.2)), -0.9, 0.9), th = rate * a, sn = Math.abs(th) > 1e-3 ? Math.sin(th) / rate : a, cs = Math.abs(th) > 1e-3 ? (1 - Math.cos(th)) / rate : 0;
    const tx = p[0] + p[7] * sn - p[9] * cs, tz = p[2] + p[9] * sn + p[7] * cs, ty = Math.max(p[1] + p[8] * a * (wet ? 0.3 : 1), wet ? -9 : terrainHeight(tx, tz) + 0.5), c = Math.cos(th), s = Math.sin(th);
    b.vx = p[7] * c - p[9] * s; b.vz = p[9] * c + p[7] * s; b.vy = p[8]; b.wx = p[10]; b.wy = p[11]; b.wz = p[12];
    // Attitude: turned on by the rates she had, for as long as such rates last.
    const f = Math.min(a, 0.35), l = w > 1e-3 ? Math.sin((w * f) / 2) / w : 0, x = p[10] * l, y = p[11] * l, z = p[12] * l, o = Math.cos((w * f) / 2), e0 = q[0] * o + q[3] * x + q[1] * z - q[2] * y, e1 = q[1] * o + q[3] * y + q[2] * x - q[0] * z, e2 = q[2] * o + q[3] * z + q[0] * y - q[1] * x, e3 = q[3] * o - q[0] * x - q[1] * y - q[2] * z;
    const j = Math.hypot(tx - b.x, ty - b.y, tz - b.z) > 25 + sp ? 1 : k; b.x += b.vx * dt * (1 - j) + (tx - b.x) * j; b.y += (wet ? 0 : b.vy * dt * (1 - j)) + (ty - b.y) * j; b.z += b.vz * dt * (1 - j) + (tz - b.z) * j;
    const sg = b.qx * e0 + b.qy * e1 + b.qz * e2 + b.qw * e3 < 0 ? -1 : 1; b.qx += (e0 * sg - b.qx) * j; b.qy += (e1 * sg - b.qy) * j; b.qz += (e2 * sg - b.qz) * j; b.qw += (e3 * sg - b.qw) * j; const il = 1 / (Math.hypot(b.qx, b.qy, b.qz, b.qw) || 1); b.qx *= il; b.qy *= il; b.qz *= il; b.qw *= il;
    b.rudder += (p[13] - b.rudder) * k; b.crewWet = p[19] > 0; b.climb = p[20]; b.capsized = p[21] > 0;
    env.air(b.x, Math.max(0.5, b.y - CG), b.z, this.air, b.wind); if (b.y < 40) b.waterY = env.waves.height(b.x, b.z, env.map.shelterAt(b.x, b.z), 2) + (env.wash?.height(b.x, b.z) ?? 0); this.mirror(p, 22, k); b.updateRot(); b.telemetry();
  }
  private readonly qa = [0, 0, 0, 1];

  override get packed() { return 14; }
  override pack() { const r = (v: number) => Math.round(v * 100) / 100; return [...super.pack(), r(this.elevator), r(this.ailerons), r(this.flaps), r(this.lifted), r(this.stall), Math.min(1, r(this.wet)), this.horn ? 1 : 0, this.mishap ? 1 : 0]; }
  override mirror(p: number[], o: number, k: number) {
    super.mirror(p, o, k); const b = this.b; if (p.length < o + 14) return; this.elevator += (p[o + 6] - this.elevator) * k; this.ailerons += (p[o + 7] - this.ailerons) * k; this.flaps += (p[o + 8] - this.flaps) * k; this.lifted += (p[o + 9] - this.lifted) * k; this.stall = p[o + 10]; this.wet = b.sub = p[o + 11]; this.horn = p[o + 12] > 0; this.mishap = p[o + 13] > 0 ? this.mishap || 'land' : '';
    this.rudder = b.rudder / (b.spec.rudder.max * DEG); this.climbing = b.vy; this.airspeed = Math.hypot(b.vx - b.wind.x, b.vy, b.vz - b.wind.z); this.aloft = this.wet > 0.01 ? 0 : 1; this.agl = b.y - CG - Math.max(b.waterY, terrainHeight(b.x, b.z)); this.washed = this.lever > 0.02 ? 14 * Math.sqrt(this.lever) : 0; const d = Math.max(0, FLOAT.draft - this.agl); this.sunk[0] = this.sunk[1] = this.wet > 0 ? d : 0;
  }
  override agree(p: number[], o: number, k: number) { if (p.length < o + 14) return; this.flaps += (p[o + 8] - this.flaps) * k; this.lifted += (p[o + 9] - this.lifted) * k; if (p[o + 13] > 0) this.mishap ||= 'land'; else this.mishap = ''; }
  protected override reach() { return this.wet > 0.02 ? lerp(3.1, 0.2, this.plane) : FLOAT.stern; }
}
