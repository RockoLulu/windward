import { bestAlpha, foil, friction, residuary, sailCd, sailCl, squareCd, squareCl, type FoilOut } from './aero.ts';
import { YARDS, setAt, yardArea } from './barque.ts';
import { derive, modsFor, noUpgrades, type BoatId, type BoatSpec, type Derived, type Mods, type SailSpec, type Upgrades } from './boats.ts';
import { DRAIN, LOOSE, PULLED, aboard, balance, crewRight, newPerch, over, perch, remount } from './righting.ts';
import { DEG, G, KN, RHO_A, RHO_W, approach, clamp, lerp, smooth, vecBearing, wrap } from './math.ts';
import type { Env, WindSample } from './weather.ts';
import { kindOf } from './motors.ts';
import type { Motor } from './planing.ts';
import { WAVES, type WaveSample } from './waves.ts';
import { terrainHeight } from './world.ts';

export interface Controls {
  /** -1 (port) .. 1 (starboard). */
  steer: number;
  /** 0 sheeted hard in .. 1 fully eased. */
  sheet: number;
  /** 0 board/keel down .. 1 fully raised. */
  board: number;
  /** -1 port rail .. 1 starboard rail. */
  hike: number;
  kite: boolean;
  reef: number;
  /** 0 full draft .. 1 flat (vang, outhaul, backstay). */
  flat: number;
  /** The crew climb on the board to right a capsize, and stay there until she is up. */
  righting: boolean;
  /** How hard they lean out to pull her up, 0..1, wearing off by itself; `STEP_IN` to climb in. */
  heave: number;
  /** Paddle or engine, -1..1. */
  motor: number;
  autoTrim: boolean;
  autoHike: boolean;
  /** Headsail sheets on their own: 0 in .. 1 out, `auto`, or null when they go with the main. */
  head: number | 'auto' | null;
  /** Aircraft: stick fore and aft, + pulls the nose up; pedals, + to starboard; flaps 0..1; water rudders down; and whether the pilot turns `steer` and `stick` into bank and climb or the player has the bare controls. */
  stick: number; pedals: number; flaps: number; skegs: boolean; assist: boolean;
  /** Motor glider: `flaps` are her airbrakes and `skegs` her wheel; engine folded in 0, out 1, running 2, out after a run 3. */
  engine: number;
}
/** Somebody on board who is not part of the crew that moves as one: where their weight is, in body axes. */
export interface Hand { x: number; y: number; z: number }
export const newControls = (): Controls => ({
  steer: 0, sheet: 0.4, board: 0, hike: 0, kite: false, reef: 0, flat: 0, righting: false, heave: 0, motor: 0, autoTrim: false, autoHike: true, head: null, stick: 0, pedals: 0, flaps: 0, skegs: true, assist: true, engine: 0,
});

export interface SailState {
  spec: SailSpec; kind: 'main' | 'jib' | 'kite' | 'square';
  /** Angle of the foot from the centreline, + to starboard. On a square sail the yard, measured from the bow to its leeward end. */
  beta: number; rate: number;
  /** Sheet position 0..1. */
  pos: number;
  /** Signed angle of attack and load at mid height. */
  alpha: number; load: number;
  /** 0 full .. 1 flogging. */
  luff: number;
}
export type SimEvent = 'gybe' | 'tack' | 'capsize' | 'righted' | 'ground' | 'slam' | 'broach' | 'knock' | 'crash';

const NS = 4;
const GX = [-0.46, -0.24, 0, 0.24, 0.46];
/** Centre of mass of a foil arm, as a fraction of its length: the ballast is in the wing. */
const ARM_CG = 0.8;
/** Extra yaw moment of a hard-over helm, and what it costs in drag. */
const WHIP = 0.16; const WHIP_DRAG = 0.8;
/** Strips across each hydrofoil. */
const NW = 4;
/** Upward tilt of a lowered wing towards its outer tip, so its lift also pushes to windward. */
const DIHEDRAL = 12 * DEG;
const f: FoilOut = { cl: 0, cd: 0, stall: 0 };
/** Turn of a yard from square, + with its port end forward. Unlike `beta` it runs on smoothly when the ship wears round. */
export const braceOf = (beta: number) => (beta < 0 ? -1 : 1) * (Math.PI / 2 - Math.abs(beta));
export const betaOf = (brace: number) => (brace < 0 ? -1 : 1) * (Math.PI / 2 - Math.abs(brace));

export class BoatSim {
  readonly id: string;
  readonly spec: BoatSpec;
  readonly d: Derived;
  mods: Mods;
  readonly c: Controls = newControls();
  /** Players with a place of their own on board. Each takes the place of one of the crew, or comes on top once there are more of them. */
  hands: Hand[] = [];
  /** Kilograms of freight on board. */
  cargo = 0;
  // Pose of the reference point (centre of gravity at rest).
  x = 0; y = 0; z = 0;
  /** Body->world rotation, row-major. */
  readonly R = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  qx = 0; qy = 0; qz = 0; qw = 1;
  vx = 0; vy = 0; vz = 0;
  wx = 0; wy = 0; wz = 0;

  // Actuator positions lag the controls.
  rudder = 0; board = 0; hike = 0; crewX = 0; reef = 0; flat = 0; kiteUp = 0;
  /** Spinnaker pole: angle from the bow, + to starboard. */
  pole = 0;
  readonly sails: SailState[] = [];
  /** Engine and planing hull of a motor boat. */
  readonly engine: Motor | null = null;
  crewWet = false;
  /** Sails come down: wanted, and how far that has got, 0 set .. 1 stowed. */
  stow = false; furl = 0;
  /** 0 hull floating .. 1 hull clear of the water on the foils. */
  foiling = 0;
  /** Canting foil arms, port and starboard: 0 lowered .. 1 raised. */
  readonly arms: [number, number] = [0, 0];
  /** Progress swimming round and climbing onto the board, 0..1, then in over the side, 1..2. While the crew are in the water `hike` is how far they lean out. */
  climb = 0;
  /** Water that has got into the rig since the capsize, 0..1. It is what turns her upside down when nobody does anything. */
  soak = 0;
  /** Side that went down, + starboard, kept while the crew are at work. */
  low = 1; /** They got in at the right moment. */ hasty = false; /** Seconds the sheets stay loose after a capsize. */ loose = 0;
  private readonly perch = newPerch();
  events: SimEvent[] = [];

  // Telemetry.
  heading = 0; heel = 0; pitch = 0; stw = 0; sog = 0; leeway = 0; course = 0;
  aws = 0; awa = 0; tws = 0; twa = 0; vmg = 0;
  boardStall = 0; rudderStall = 0; rudderWet = 1; bowBury = 0; aground = false; capsized = false; sub = 1;
  waterY = 0;
  readonly wind: WindSample = { x: 0, z: 0, speed: 0, from: 0 };

  readonly cg0y: number;
  private m = 0; private mx = 0; private my = 0; private mz = 0;
  private ix = 0; private iy = 0; private iz = 0;
  private readonly hPrev = new Float64Array(15);
  private readonly hNow = new Float64Array(15);
  private readonly hRate = new Float64Array(15);
  private fresh = true;
  // Hydrofoils: water state at port wing, starboard wing and tail (height, then orbital velocity).
  private readonly sea = new Float64Array(12);
  private readonly depth = new Float64Array(3);
  private readonly flaps = new Float64Array(3);
  private readonly vent = new Float64Array(3);
  /** Cross-flow each blade has built its lift from; it takes a few chord lengths to adjust. */
  private readonly lag = new Float64Array(12);
  private seaRef = 0; private wand = 0; private pitchI = 0; private settled = 0; private power = 0; private rise = 0; private over = 0;
  private i0x = 0; private i0y = 0; private i0z = 0;
  private readonly wave: WaveSample = { h: 0, sx: 0, sz: 0, vx: 0, vy: 0, vz: 0, dx: 0, dz: 0 };
  private readonly cut: number;
  private trimClock = 0; private groundClock = 0; private lastSide = 0;
  private FX = 0; private FY = 0; private FZ = 0; private TX = 0; private TY = 0; private TZ = 0;

  constructor(id: string, boat: BoatId, up: Upgrades = noUpgrades()) {
    this.id = id;
    this.d = derive(boat);
    this.spec = this.d.spec;
    this.mods = modsFor(up);
    const s = this.spec;
    if (s.square) for (const x of s.square.masts) this.sails.push({ ...this.mkSail('square', { area: s.square.area, foot: 2 * YARDS[1].half, luff: 32, y: 7, x, xHead: x, taper: 0.4, min: s.square.min, max: 90 }), side: 1 });
    if (!s.engine) this.sails.push(this.mkSail('main', s.main));
    if (s.jib) this.sails.push(this.mkSail('jib', s.jib));
    if (s.kite) this.sails.push(this.mkSail('kite', s.kite));
    const b = s.board, bulbY = b.yTop - b.span * (b.type === 'fixed' ? 0.72 : 0.8);
    const mc = s.crew.n * s.crew.mass;
    const M = this.d.mass;
    const am = s.flight?.arm, armY = am ? 2 * am.mass * (am.y - ARM_CG * am.length * Math.cos(am.down * DEG)) : 0;
    this.cg0y = (s.hullMass * s.hullCg + mc * s.crew.y + s.mast.mass * (s.mast.deckY + s.mast.height * 0.45) + b.ballast * bulbY + armY) / M;
    this.cut = 3.2 / (s.hull.loa / 4);
    this.setMass(); if (s.engine) this.engine = new (kindOf(s).make)(this);
  }
  private mkSail(kind: SailState['kind'], spec: SailSpec): SailState {
    return { kind, spec, beta: 0, rate: 0, pos: 0.4, alpha: 0, load: 0, luff: 1 };
  }
  setUpgrades(u: Upgrades) { this.mods = modsFor(u); this.setMass(); }
  stowed(kg: number) { if (kg !== this.cargo) { this.cargo = kg; this.setMass(); } }

  private setMass() {
    const s = this.spec, h = s.hull, k = this.mods;
    const hm = s.hullMass * k.hullMass, mm = s.mast.mass * k.mast, cm = s.crew.n * s.crew.mass, bm = s.board.ballast;
    const am = s.flight?.arm;
    this.m = hm + mm + cm + bm + 2 * (am?.mass ?? 0) + this.cargo;
    const lat = 0.55 + (0.35 * s.board.span * s.board.chord) / (h.lwl * this.d.shape.tc + 0.1);
    this.mx = this.m * 1.06; this.mz = this.m * (1 + lat); this.my = this.m * 1.9;
    const mastArm = s.mast.deckY + s.mast.height * 0.5 - this.cg0y;
    const keelArm = s.board.yTop - s.board.span * 0.75 - this.cg0y;
    this.ix = (hm * (0.36 * h.beam) ** 2 + mm * (mastArm ** 2 + s.mast.height ** 2 / 12) + bm * keelArm ** 2 + cm * (0.3 * h.beam) ** 2) * 1.3;
    this.iy = (hm + cm * 0.5 + bm * 0.3) * (0.26 * h.loa) ** 2 * 1.5;
    this.iz = ((hm + cm * 0.4 + bm * 0.3) * (0.25 * h.loa) ** 2 + mm * mastArm ** 2) * 1.8;
    if (s.flight) {
      // A sailor out on the wing, or two loaded arms, are most of the roll inertia. Added mass is put on in step().
      const out = am ? 2 * am.mass * (am.z + 0.5 * am.length) ** 2 : cm * (0.6 * s.crew.arm) ** 2;
      this.i0x = this.ix / 1.3 + out; this.i0y = this.iy / 1.5 + out; this.i0z = this.iz / 1.8;
    }
  }
  get mass() { return this.engine?.mass ?? this.m; }

  /** Put the boat upright at a position, optionally moving. */
  place(x: number, z: number, heading: number, speed = 0) {
    this.x = x; this.z = z; this.y = this.cg0y;
    const a = Math.PI / 2 - heading;
    this.qx = this.qz = 0; this.qy = Math.sin(a / 2); this.qw = Math.cos(a / 2);
    this.vx = Math.sin(heading) * speed; this.vz = -Math.cos(heading) * speed; this.vy = 0;
    this.wx = this.wy = this.wz = 0;
    this.capsized = false; this.crewWet = false; this.climb = this.loose = this.soak = 0; this.fresh = true; this.aground = false;
    this.foiling = this.turn = this.down = 0; this.arms[0] = this.arms[1] = 0; this.settled = 0; this.pitchI = this.over = this.power = this.rise = 0; this.wand = 0; this.seaRef = 0;
    this.flaps.fill(0); this.vent.fill(0); this.lag.fill(0); this.dry = true;
    this.board = this.c.board; this.lastSide = 0; this.hikeI = 0; this.hike = 0;
    this.updateRot(); this.telemetry(); this.engine?.reset();
    for (const S of this.sails) if (S.kind === 'square') { S.side = this.twa > 0 ? -1 : 1; S.beta = S.side * clamp(Math.abs(this.twa) - 25 * DEG, S.spec.min * DEG, Math.PI / 2); }
  }

  updateRot() {
    const { qx: x, qy: y, qz: z, qw: w, R } = this;
    R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - w * z); R[2] = 2 * (x * z + w * y);
    R[3] = 2 * (x * y + w * z); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - w * x);
    R[6] = 2 * (x * z - w * y); R[7] = 2 * (y * z + w * x); R[8] = 1 - 2 * (x * x + y * y);
  }
  /** Accumulate a body-frame force at a body point (relative to the reference point). */
  private add(rx: number, ry: number, rz: number, fx: number, fy: number, fz: number) {
    this.FX += fx; this.FY += fy; this.FZ += fz;
    this.TX += ry * fz - rz * fy; this.TY += rz * fx - rx * fz; this.TZ += rx * fy - ry * fx;
  }

  /** A pull or push from outside, level, at a point given from the centre in world axes. */
  nudge(fx: number, fz: number, rx: number, rz: number, dt: number) {
    const R = this.R, a = ((R[0] * fx + R[6] * fz) / this.mx) * dt, b = ((R[1] * fx + R[7] * fz) / this.my) * dt, c = ((R[2] * fx + R[8] * fz) / this.mz) * dt;
    // On her side it is the bottom or the deck that is pushed.
    this.vx += R[0] * a + R[1] * b + R[2] * c; this.vz += R[6] * a + R[7] * b + R[8] * c; this.wy += ((rz * fx - rx * fz) / this.iy) * dt;
  }
  /** Changes the speed of a point on the hull by `v` along the level direction (nx, nz), as a blow would. */
  strike(v: number, nx: number, nz: number, rx: number, rz: number) { const l = rz * nx - rx * nz, m = this.mz; this.nudge((v * nx * m) / (1 + (l * l * m) / this.iy), (v * nz * m) / (1 + (l * l * m) / this.iy), rx, rz, 1); }
  /** Held upright by hand. */
  steady(dt: number) { this.wx += (this.R[5] * 14 - this.wx * 4) * dt; }

  step(dt: number, env: Env) {
    if (this.engine?.whole) { this.haul(dt); this.engine.whole(dt, env); return; }
    const { R, spec: s, d, mods: k, c, engine: E } = this;
    const h = s.hull;
    this.FX = this.FY = this.FZ = this.TX = this.TY = this.TZ = 0;
    env.wind(this.x, this.z, this.wind, this.id);
    this.actuate(dt);

    // --- frames
    const vX = R[0] * this.vx + R[3] * this.vy + R[6] * this.vz;
    const vY = R[1] * this.vx + R[4] * this.vy + R[7] * this.vz;
    const vZ = R[2] * this.vx + R[5] * this.vy + R[8] * this.vz;
    const { wx, wy, wz } = this;
    const cg = this.cg0y;
    const wld = env.waves, att = env.map.shelterAt(this.x, this.z);
    const wv = wld.sample(this.x, this.z, att, this.cut, this.wave);
    this.shX = wv.dx; this.shZ = wv.dz;
    for (let i = 0; i < WAVES; i++) this.ampCut[i] = wld.amp[i] / (1 + (wld.k[i] / this.cut) ** 4);

    // --- water surface under the hull
    const nrm = Math.hypot(R[0], R[6]) || 1, fx = R[0] / nrm, fz = R[6] / nrm;
    // The surface changes slowly next to the rigid-body step, so refresh it at half rate.
    if (this.fresh || (this.tick++ & 1) === 0) for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
      const lx = GX[i] * h.loa, lz = (j - 1) * 0.42 * h.beam, id = i * 3 + j;
      const H = this.fastHeight(env, this.x + fx * lx - fz * lz, this.z + fz * lx + fx * lz, att);
      this.hRate[id] = this.fresh ? 0 : clamp((H - this.hPrev[id]) / (2 * dt), -12, 12);
      this.hNow[id] = H; this.hPrev[id] = H;
    }
    this.fresh = false;
    this.waterY = wv.h + (env.wash?.height(this.x, this.z) ?? 0);

    // --- gravity, applied where each mass really is
    const gx = -G * R[3], gy = -G * R[4], gz = -G * R[5];
    const mc = s.crew.n * s.crew.mass, mh = s.hullMass * k.hullMass, mm = s.mast.mass * k.mast, b = s.board;
    this.add(s.engine?.cg ?? 0, s.hullCg - cg, 0, gx * mh, gy * mh, gz * mh);
    const my = s.mast.deckY + s.mast.height * 0.45 - cg;
    this.add(s.mast.x * 0.15, my, 0, gx * mm, gy * mm, gz * mm);
    if (this.cargo) this.add(0, s.hullCg - cg, 0, gx * this.cargo, gy * this.cargo, gz * this.cargo);
    const lift = this.board * b.travel * b.span;
    if (b.ballast) {
      const ky = b.yTop - b.span * (b.type === 'fixed' ? 0.72 : 0.8) + lift - cg;
      this.add(0, ky, 0, gx * b.ballast, gy * b.ballast, gz * b.ballast);
      const bv = d.boardVol * RHO_W;
      this.add(0, ky, 0, -gx * bv, -gy * bv, -gz * bv);
    }
    if (s.flight?.arm) {
      const a = s.flight.arm, w = a.mass;
      for (let i = 0; i < 2; i++) {
        const t = this.cant(i), sd = i ? 1 : -1, l = a.length * ARM_CG;
        this.add(a.x, a.y - l * Math.cos(t) - cg, sd * (a.z + l * Math.sin(t)), gx * w, gy * w, gz * w);
      }
    }
    if (s.board.type !== 'daggerboard' && !E) {
      // Nobody can right a boat this size from the water. Ballast does it by itself unless she lies upside down or her keel is up; then other boats come and pull.
      this.down = Math.abs(this.heel) > 70 * DEG ? this.down + dt : this.down && Math.abs(this.heel) > 25 * DEG ? this.down : 0; const t = s.flight ? 3 : PULLED;
      if (this.down > t) this.TX -= Math.sign(this.heel) * this.m * G * (s.flight ? 1.8 : 0.4 * h.beam) * smooth(t, t + 3, this.down) + this.wx * this.ix * 0.8;
    }
    if (E) {
      // A bag on the arch blows up and rolls her back over, as on any rescue boat. A ship of sixty tonnes waits for others to pull.
      this.down = this.capsized && !this.crewWet ? this.down + dt : 0; const bag = s.engine!.drive === 'outboard', t = bag ? 2 : PULLED;
      if (this.down > t) this.TX -= Math.sign(this.heel) * this.m * (bag ? 9 : 26) * smooth(t, t + 3, this.down) + this.wx * this.ix * 0.9;
    }
    if (this.crewWet && E) this.TX += remount(this, dt) * this.ix;
    else if (this.crewWet) { const a = crewRight(this, dt); this.TY += a * R[4] * this.iy; this.TZ += a * R[5] * this.iz; this.TX -= this.wx * mc * DRAIN; } else { c.righting = false; c.heave = 0; this.loose = Math.max(0, this.loose - (Math.abs(c.steer) > 0.25 && this.loose < LOOSE - 2 ? LOOSE : dt)); }
    // Back aboard they sit still and keep her flat until she is under way.
    if (this.loose > 0) this.TX += (R[5] * 9 - this.wx * 3) * this.ix * smooth(0, 2, this.loose);
    if (!this.crewWet) {
      const own = this.hands.length, rest = own ? Math.max(0, s.crew.n - own) * s.crew.mass : mc, p = s.crew.mass;
      if (rest) this.add(this.crewX, s.crew.y - cg, this.hike * s.crew.arm, gx * rest, gy * rest, gz * rest);
      for (const o of this.hands) this.add(o.x, o.y - cg, o.z, gx * p, gy * p, gz * p);
    }
    else if (E) { const w = mc * smooth(0.95, 1.4, this.climb); this.add(lerp(b.x, s.crew.x, smooth(1.3, 2, this.climb)), 0.5 - cg, 0, gx * w, gy * w, gz * w); }
    else if (this.climb > 0.6) {
      const P = perch(this, this.hike, this.perch), w = mc * aboard(this), k = this.climb > 1 ? smooth(46 * DEG, 24 * DEG, over(this)) : 0;
      this.add(b.x, lerp(P.hip[0], s.crew.y, k) - cg, lerp(P.hip[1], balance(this), k), gx * w, gy * w, gz * w);
    }

    // --- buoyancy and heave damping over the hull volume
    const V = d.vox;
    const ex = 0.5 * (Math.abs(R[3]) * V.dx + Math.abs(R[4]) * V.dy + Math.abs(R[5]) * V.dz);
    // Slopes from the long waves, as pressure gradient on the hull.
    const sx = wv.sx, sz = wv.sz;
    const nx = -(R[0] * sx + R[6] * sz) + R[3], ny = -(R[1] * sx + R[7] * sz) + R[4], nz = -(R[2] * sx + R[8] * sz) + R[5];
    const damp = 2.1 * Math.sqrt(G / Math.max(0.12, d.shape.tc)) * RHO_W * 0.62;
    let subV = 0, bow = 0;
    // Skimming, the water breaks away from chines and transom and presses less; climbing her own bow wave costs its slope.
    const light = E ? 1 - 0.45 * E.plane : 1, tow = E ? E.climb - E.surge / h.loa : 0;
    const hN = this.hNow, hR = this.hRate;
    for (let i = 0; i < V.n; i++) {
      const X = V.x[i], Y = V.y[i] - cg, Z = V.z[i];
      const wyw = this.y + R[3] * X + R[4] * Y + R[5] * Z;
      const gi = clamp((X / h.loa + 0.46) / 0.23, 0, 3.999), i0 = gi | 0, fi = gi - i0;
      const gj = clamp(Z / (0.42 * h.beam) + 1, 0, 1.999), j0 = gj | 0, fj = gj - j0, id = i0 * 3 + j0;
      const w00 = (1 - fi) * (1 - fj), w01 = (1 - fi) * fj, w10 = fi * (1 - fj), w11 = fi * fj;
      const wh = hN[id] * w00 + hN[id + 1] * w01 + hN[id + 3] * w10 + hN[id + 4] * w11 + (E ? E.own(X) : 0);
      const q = 0.5 + (wh - wyw) / (2 * ex);
      if (q <= 0) continue;
      const vol = V.v[i] * (q > 1 ? 1 : q);
      subV += vol;
      if (X > 0.3 * h.loa && V.y[i] > 0.35 * h.fBow) bow += vol;
      const vyw = this.vy + R[3] * (wy * Z - wz * Y) + R[4] * (wz * X - wx * Z) + R[5] * (wx * Y - wy * X);
      const rel = vyw - (hR[id] * w00 + hR[id + 1] * w01 + hR[id + 3] * w10 + hR[id + 4] * w11);
      const p = RHO_W * G * vol * light, dm = -damp * vol * rel * (1 + 0.5 * Math.abs(rel));
      this.add(X, Y, Z, (nx - tow) * p + R[3] * dm, ny * p + R[4] * dm, nz * p + R[5] * dm);
    }
    this.sub = subV / (this.m / RHO_W);
    const wet = clamp(this.sub, 0, 1.5);
    this.bowBury = bow;
    if (V.n && this.sub > 0.2) {
      // Sealed mast slows a turtle.
      const my2 = s.mast.deckY + s.mast.height * 0.7 - cg;
      const wyw = this.y + R[4] * my2;
      const q = clamp(0.5 + (wv.h - wyw) / 0.6, 0, 1);
      if (q > 0) { const p = RHO_W * G * s.mast.seal * q * (1 - this.soak); this.add(0, my2, 0, R[3] * p, R[4] * p, R[5] * p); }
    }

    // --- water flow past the hull
    const o = 0.75;
    const Wx = (R[0] * wv.vx + R[6] * wv.vz) * o, Wz = (R[2] * wv.vx + R[8] * wv.vz) * o;
    const u = vX - Wx, v = vZ - Wz, au = Math.abs(u);
    if (E) { E.step(dt, u, vY, v, hN, hR, wld.hs * att); this.FX += E.FX; this.FY += E.FY; this.FZ += E.FZ; this.TX += E.TX; this.TY += E.TY; this.TZ += E.TZ; this.rudderWet = 1 - E.vent; this.ground(dt); this.integrate(dt, wet); return; }
    // A hull with overhangs floats longer once heeled.
    const lwl = h.lwl * (1 + (h.grow ?? 0) * smooth(0, 24 * DEG, Math.abs(this.heel))), fn = au / Math.sqrt(G * lwl);
    const heelF = 1 + (s.planing ? 1.5 : 0.55) * (this.heel * this.heel);
    const plane = s.planing ? smooth(0.55, 1.15, fn) : 0;
    const wetA = d.wetted * (1 - 0.42 * plane) * Math.min(1.2, wet);
    const Rf = 0.5 * RHO_W * wetA * au * au * friction(au, h.lwl) * k.friction;
    const Rr = this.m * G * residuary(fn, s.planing) * s.resid * heelF * Math.min(1.2, wet) * (u < 0 ? 3 : 1);
    const chopDrag = 0.0035 * this.m * G * Math.min(2, (wld.hs * att) / (0.055 * lwl)) * smooth(0, 0.35, fn) * (s.flight ? Math.min(1, wet) : 1);
    this.add(0, -d.shape.tc * 0.5 - cg, 0, -Math.sign(u) * (Rf + Rr + chopDrag), 0, 0);
    if (plane > 0) {
      // Dynamic lift carries part of the weight and trims the bow up.
      const L = this.m * G * 0.42 * plane * Math.min(1, wet);
      // Centre of pressure runs forward as the bow drops, which is what keeps a planing hull level.
      this.add(clamp(-0.07 - this.pitch * 2.6, -0.3, 0.36) * h.loa, -cg, 0, 0, L, 0);
    }
    if (bow > 0) {
      const A = Math.pow(bow, 2 / 3);
      this.add(0.4 * h.loa, 0.5 * h.fBow - cg, 0, -Math.sign(u) * 0.5 * RHO_W * 0.55 * A * u * u, 0, 0);
    }
    // Cross-flow on the canoe body: a poor substitute for a keel. What lift a hull makes comes from
    // its forebody, which is why boats carry weather helm and turn willingly.
    const topsides = Math.abs(this.heel) > 1 ? 1.6 : 1;
    for (let i = 0; i < 5; i++) {
      const X = GX[i] * h.lwl, vv = v - wy * X;
      const A = (h.lwl / 5) * d.shape.tc * 0.8 * topsides * wet;
      this.add(X, -d.shape.tc * 0.5 - cg, 0, 0, 0, -0.5 * RHO_W * A * (1.1 * vv * Math.abs(vv) + (0.35 * au * (1 + 3 * GX[i]) + 0.1) * vv));
    }
    // A heeled hull is asymmetric and wants to turn away from the low side.
    this.TY += 0.5 * RHO_W * u * au * h.lwl * h.lwl * d.shape.tc * (s.helm ?? 0.06) * Math.sin(this.heel) * wet;
    this.TX -= wx * this.ix * 0.35 * wet;

    if (s.flight) { this.water = wld; this.fvX = vX; this.fvY = vY; this.fvZ = vZ; this.fly(dt, att, vX, vZ); }

    // --- keel or daggerboard
    const span = s.flight?.arm ? 0 : b.span - lift;
    this.boardStall = 0;
    if (span > 0.03) {
      const ar = (2 * span) / ((b.chord + b.tipChord) / 2) * 0.92, n = 3;
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n, ch = lerp(b.chord, b.tipChord, t);
        const Y = b.yTop - span * t - cg, X = b.x - b.sweep * t;
        this.foilStrip(X, Y, (ch * span) / n, ar, b.cd0 * k.foilDrag, k.foilMax, 0, vX, vZ, Wx, Wz, s.flight ? this.sea[4] : wv.h, i);
        this.boardStall = Math.max(this.boardStall, f.stall);
      }
      if (b.bulb) {
        const q = 0.5 * RHO_W * 0.12 * Math.PI * b.bulb * b.bulb * k.foilDrag;
        this.add(b.x, b.yTop - span - cg, 0, -q * u * au, 0, 0);
      }
    }
    // --- rudder
    {
      const r = s.rudder, ar = ((2 * r.span) / ((r.chord + r.tipChord) / 2)) * 0.85, n = 3;
      let wetN = 0;
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        wetN += this.foilStrip(r.x - r.sweep * t, r.yTop - r.span * t - cg, (lerp(r.chord, r.tipChord, t) * r.span) / n, ar, r.cd0 * k.foilDrag, k.foilMax, this.rudder, vX * 0.97, vZ, Wx, Wz, s.flight ? this.sea[8] : wv.h, 3 + i);
      }
      this.rudderStall = f.stall; this.rudderWet = wetN / n;
      // Livelier than life on purpose: past half helm a boat with way on whips round, the big ones above all.
      // It grows with speed squared up to hull speed, and costs some of that speed.
      const hard = smooth(0.5, 1, Math.abs(this.rudder) / (r.max * DEG)) * (s.flight ? 1 - this.foiling : 1);
      if (hard > 0 && u > 0) {
        const q = 0.5 * RHO_W * Math.min(u * u, 1.6 * h.lwl) * h.lwl * d.shape.tc * this.rudderWet * hard * (s.whip ?? WHIP) * lerp(0.55, 1, smooth(4, 12, h.loa));
        this.TY -= Math.sign(this.rudder) * q * h.lwl; this.FX -= q * WHIP_DRAG;
      }
    }

    // --- rig
    const tx0 = this.TX, fz0 = this.FZ;
    this.rig(dt, vX, vY, vZ);
    if (s.flight?.arm) {
      // Heeling moment about the lowered foil, as a share of what the weight of the boat can balance on that foil alone.
      const m = (this.TX - tx0 + (this.FZ - fz0) * 3.6) / (this.m * G * 4.6) * -Math.sign(this.twa);
      this.power += (m - this.power) * dt * 1.5;
    }

    // --- paddle / engine
    if (c.motor && this.sub > 0.3) {
      const vm = s.motorKn / 1.944, T = this.m * G * (s.thrust ?? 0.03) * Math.min(1, vm / 2.2);
      const F = T * c.motor * clamp(1 - (u * Math.sign(c.motor)) / vm, 0, 1.4);
      // The propeller throws water at the rudder, which turns the boat before she has way on. Going astern it throws it the other way.
      this.add(s.rudder.x * 0.7, -d.shape.tc - cg, 0, F, 0, 0); if (F > 0) this.add(s.rudder.x, -d.shape.tc - cg, 0, 0, 0, -0.55 * F * Math.sin(this.rudder));
    }
    this.ground(dt);

    this.integrate(dt, wet);
  }
  private integrate(dt: number, wet: number) {
    const { R, spec: s, wx, wy, wz } = this, xc = s.engine?.cg ?? 0;
    if (s.engine) {
      // Forces are summed about the reference point; she turns about her centre of gravity, which lies behind it.
      const w = Math.min(1, wet); this.my = this.m * (1.05 + 0.6 * w); this.mz = this.m * (1.03 + 0.3 * w); this.TY += xc * this.FZ; this.TZ -= xc * this.FY;
    }
    if (s.flight) {
      // Water stops riding along with the hull once it is airborne.
      const w = Math.min(1, wet);
      this.my = this.m * (1.08 + 0.82 * w); this.mz = this.m * (1.08 + 0.55 * w);
      this.ix = this.i0x * (1 + 0.3 * w); this.iy = this.i0y * (1.05 + 0.45 * w); this.iz = this.i0z * (1.05 + 0.75 * w);
    }
    let ax = this.FX / this.mx, ay = this.FY / this.my, az = this.FZ / this.mz;
    if (xc) { ax += xc * (wy * wy + wz * wz); ay -= xc * (this.TZ / this.iz + wx * wy); az += xc * (this.TY / this.iy - wx * wz); }
    this.vx += (R[0] * ax + R[1] * ay + R[2] * az) * dt;
    this.vy += (R[3] * ax + R[4] * ay + R[5] * az) * dt;
    this.vz += (R[6] * ax + R[7] * ay + R[8] * az) * dt;
    const { ix, iy, iz } = this;
    this.wx += ((this.TX - (iz - iy) * wy * wz) / ix) * dt;
    this.wy += ((this.TY - (ix - iz) * wz * wx) / iy) * dt;
    this.wz += ((this.TZ - (iy - ix) * wx * wy) / iz) * dt;
    this.wx = clamp(this.wx, -6, 6); this.wy = clamp(this.wy, -4, 4); this.wz = clamp(this.wz, -4, 4);
    this.travel(dt);
  }
  /** Move and turn with the speeds as they are. */
  travel(dt: number) {
    this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;
    const hx = this.wx * dt * 0.5, hy = this.wy * dt * 0.5, hz = this.wz * dt * 0.5;
    const { qx, qy, qz, qw } = this;
    this.qx = qx + qw * hx + qy * hz - qz * hy;
    this.qy = qy + qw * hy + qz * hx - qx * hz;
    this.qz = qz + qw * hz + qx * hy - qy * hx;
    this.qw = qw - qx * hx - qy * hy - qz * hz;
    const il = 1 / Math.hypot(this.qx, this.qy, this.qz, this.qw);
    this.qx *= il; this.qy *= il; this.qz *= il; this.qw *= il;
    if (!Number.isFinite(this.x + this.y + this.z + this.qw + this.vx)) {
      const hd = Number.isFinite(this.heading) ? this.heading : 0;
      this.place(this.lastX, this.lastZ, hd);
    } else { this.lastX = this.x; this.lastZ = this.z; }
    this.updateRot();
    this.telemetry();
    this.capsizeLogic();
  }
  /** The same place on the water, now with other coordinates. */
  shift(dx: number, dz: number) { this.x += dx; this.z += dz; this.lastX = this.x; this.lastZ = this.z; }
  /** The same boat in a frame that is turned round about half a circle, with its middle at (mx, mz) in this one: the other side of a pole. */
  about(mx: number, mz: number) {
    this.x = mx - this.x; this.z = mz - this.z; this.lastX = this.x; this.lastZ = this.z; this.vx = -this.vx; this.vz = -this.vz; const { qx, qy, qz, qw } = this; this.qx = qz; this.qy = qw; this.qz = -qx; this.qw = -qy;
    this.wind.x = -this.wind.x; this.wind.z = -this.wind.z; this.wind.from = wrap(this.wind.from + Math.PI); this.updateRot(); this.telemetry();
  }
  private lastX = 0; private lastZ = 0; private hikeI = 0; private tick = 0;

  /** Surface height, reusing the trochoid shift found at the hull centre (accurate at hull scale). */
  private fastHeight(env: Env, x: number, z: number, att: number) {
    const w = env.waves, A = this.ampCut;
    let h = 0;
    for (let i = 0; i < WAVES; i++) if (A[i] > 1e-4) h += A[i] * Math.cos(w.kx[i] * (x + this.shX) + w.kz[i] * (z + this.shZ) + w.phase[i]);
    return h * att + (env.wash?.n ? env.wash.height(x, z) : 0);
  }
  private readonly ampCut = new Float64Array(WAVES); /** Shift from here to the rest position of the water. */ shX = 0; shZ = 0;

  /** Lift/drag of one spanwise slice; returns immersed fraction. Flow includes wave orbital motion. */
  /** Blades as light as a Moth's answer faster than the time step can follow, so their lift is given its natural lag. */
  private settle(id: number, v: number) {
    if (id < 0 || this.spec.flight?.kind !== 't') return v;
    return this.lag[id] += (v - this.lag[id]) * 0.4;
  }
  private foilStrip(X: number, Y: number, area: number, ar: number, cd0: number, clMax: number, defl: number, vX: number, vZ: number, Wx: number, Wz: number, wh: number, id: number) {
    const { R } = this;
    const yw = this.y + R[3] * X + R[4] * Y;
    const im = clamp((wh - yw) / (0.12 * this.spec.hull.beam) + 0.5, 0, 1);
    if (im <= 0) { f.stall = 0; return 0; }
    const u = vX - this.wz * Y - Wx, v = this.settle(id, vZ + this.wx * Y - this.wy * X - Wz);
    const V2 = u * u + v * v;
    if (V2 < 1e-6) { f.stall = 0; return im; }
    const V = Math.sqrt(V2), cx = u / V, cz = v / V;
    foil(wrap(Math.atan2(v, u) + defl), ar, cd0, clMax, f);
    const q = 0.5 * RHO_W * V2 * area * im;
    const Fx = q * (-f.cd * cx + f.cl * cz), Fz = q * (-f.cd * cz - f.cl * cx);
    this.add(X, Y, 0, Fx, 0, Fz);
    return im;
  }

  // --- hydrofoils
  /** Cant of a foil arm from straight down, radians. */
  private cant(i: number) { const a = this.spec.flight!.arm!; return lerp(a.down, a.up, this.arms[i]) * DEG; }

  /** Hydrofoils: the wings that carry the boat, the arms they hang on, and whatever holds the ride height. */
  private fly(dt: number, att: number, vX: number, vZ: number) {
    const { R, spec: s, mods: k, sea } = this, fl = s.flight!, am = fl.arm, b = s.board, r = s.rudder, cg = this.cg0y;
    const tx = r.x - r.sweep, ty = r.yTop - r.span - cg, resample = this.dry || (this.tick & 1) === 1;
    if (resample) this.orbitAt(8, tx, ty, 0, att);
    const V = Math.hypot(vX, vZ), cd0 = fl.cd0 * k.foilDrag + 0.03 * smooth(23.5, 30, V);
    const ar = fl.span / ((fl.chord + fl.tipChord) / 2), dz = fl.span / NW;
    for (let j = am ? 0 : 1; j < 2; j++) {
      const sd = j ? 1 : -1;
      let X = b.x, Y = b.yTop - b.span - cg, Z = 0, cp = 1, sp = 0, ct = 1, st = 0;
      if (am) {
        const t = this.cant(j), p = t - am.down * DEG + DIHEDRAL;
        ct = Math.cos(t); st = Math.sin(t); cp = Math.cos(p); sp = Math.sin(p);
        X = am.x; Y = am.y - am.length * ct - cg; Z = sd * (am.z + am.length * st);
      }
      if (resample) this.orbitAt(j * 4, X, Y, Z, att);
      const h = sea[j * 4];
      this.depth[j] = h - (this.y + R[3] * X + R[4] * Y + R[5] * Z);
      if (this.depth[j] < -fl.span * 0.6) { this.vent[j] = 0; continue; }
      let top = 9, load = 0;
      for (let i = 0; i < NW; i++) {
        const t = ((i + 0.5) / NW) * 2 - 1, e = t * fl.span * 0.5, ch = lerp(fl.chord, fl.tipChord, Math.abs(t));
        const y = Y + e * sp, z = Z + e * cp * sd;
        this.wingStrip(X, y, z, cp, -sd * sp, ch * dz, ar, cd0, this.flaps[j], 1 - 0.55 * this.vent[j], ch, j * 4, 6 + i);
        load = Math.max(load, Math.abs(f.cl)); top = Math.min(top, h - (this.y + R[3] * X + R[4] * y + R[5] * z));
      }
      // Air finds its way down the wing once a loaded tip comes near the surface, and stays until it is well under again.
      const c = fl.chord, gasp = top < 0.3 * c && load > 0.3;
      if (gasp) this.vent[j] = Math.min(1, this.vent[j] + dt / 0.2); else if (top > 0.6 * c) this.vent[j] = Math.max(0, this.vent[j] - dt / 0.6);
      if (am) {
        const n = 3, l = am.length / n;
        for (let i = 0; i < n; i++) {
          const q = l * (i + 0.5), y = am.y - cg - q * ct, z = sd * (am.z + q * st);
          const im = clamp((h - (this.y + R[3] * X + R[4] * y + R[5] * z)) / (l * Math.max(0.3, ct)) + 0.5, 0, 1);
          if (im > 0) this.wingStrip(X, y, z, st, sd * ct, lerp(b.chord, b.tipChord, (i + 0.5) / n) * l * im, 6, b.cd0 * k.foilDrag, 0, 1, 0, j * 4, -1);
        }
      }
    }
    const at = fl.tailSpan / fl.tailChord * 0.9;
    for (let i = -1; i < 2; i += 2) this.wingStrip(tx, ty, i * fl.tailSpan * 0.25, 1, 0, fl.tailSpan * fl.tailChord * 0.45, at, cd0, this.flaps[2], 1, fl.tailChord, 8, i > 0 ? 10 : 11);
    this.depth[2] = sea[8] - (this.y + R[3] * tx + R[4] * ty);
    this.dry = false;

    // --- ride height
    this.foiling += ((R[4] > 0.5 ? 1 - Math.min(1, this.sub) : 0) - this.foiling) * Math.min(1, dt * 4);
    const u = Math.max(1, vX), ref = this.waterY;
    let main: number, diff = 0, tail = fl.tail * DEG;
    if (!am) {
      // A wand trailing from the bow works the flap: more lift when low, less when high.
      this.wand += (this.y + R[3] * 0.46 * s.hull.loa - cg - this.hNow[13] - this.wand) * Math.min(1, dt * 14);
      main = clamp(2.2 * DEG + 0.42 * (fl.ride - this.wand), -5 * DEG, 11 * DEG);
    } else {
      // The flight controller asks for the lift it needs and solves for the flap that gives it.
      this.seaRef += (ref - this.seaRef) * Math.min(1, dt * 1.2);
      const go = smooth(0.56, 0.9, (u * KN) / fl.takeoff), q = 0.5 * RHO_W * u * u, slope = 5;
      // Accelerometers let it answer most of the up- and downwash of the waves before they move the boat.
      const gam = (this.vy - 0.75 * sea[this.arms[0] < this.arms[1] ? 2 : 6]) / u, gamT = (this.vy + this.wz * tx - 0.75 * sea[10]) / u;
      const S0 = ar && (fl.span * (fl.chord + fl.tipChord)) / 2, n = (1 - smooth(0, 0.4, this.arms[0])) + (1 - smooth(0, 0.4, this.arms[1]));
      const ay = clamp(3 * (fl.ride * go - (this.y - cg - this.seaRef)) - 3 * this.vy, -5, 2);
      const err = fl.ride - (this.y - cg - this.seaRef);
      this.rise = clamp(this.rise + clamp(err, -0.6, 0.6) * dt * 1.5 * this.foiling - (1 - this.foiling) * this.rise * dt, -2, 2);
      const L = this.m * (G * (1 - Math.min(1, this.sub)) + ay + this.rise);
      const want = L / (q * S0 * Math.max(0.5, n) * slope) - (this.pitch - gam);
      main = clamp(lerp(0.02 - this.pitch, want, go), -7 * DEG, 11 * DEG);
      const e = 0.4 * DEG - this.pitch;
      this.pitchI = clamp(this.pitchI + e * dt * 9 * go, -1, 1);
      tail = go * clamp(((e * 9 + this.pitchI - this.wz * 6) * this.iz) / (tx * q * fl.tailSpan * fl.tailChord * 0.9 * 4.8) - (this.pitch - gamT), -9 * DEG, 9 * DEG);
      // Until it flies, the leeward foil pushes back against the heel, which lets the crew sheet on and accelerate.
      const roll = (this.heel - clamp(this.heel, -3 * DEG, 3 * DEG) * (1 - this.foiling)) * 1.6 + this.wx * 0.3;
      if (n > 1.5) diff = clamp(roll, -8 * DEG, 8 * DEG);
      else main = clamp(main + clamp(roll * -Math.sign(this.twa), 0, 9 * DEG) * (1 - this.foiling), -7 * DEG, 11 * DEG);
    }
    const rate = (am ? 45 : 140) * DEG * dt;
    this.flaps[0] = approach(this.flaps[0], main - diff, rate); this.flaps[1] = approach(this.flaps[1], main + diff, rate); this.flaps[2] = approach(this.flaps[2], tail, rate);
  }
  /** Surface height and orbital velocity at a body point, into `sea`. */
  private orbitAt(at: number, X: number, Y: number, Z: number, att: number) {
    const { R } = this, y = this.y + R[3] * X + R[4] * Y + R[5] * Z;
    this.water!.orbit(this.x + R[0] * X + R[1] * Y + R[2] * Z + this.shX, this.z + R[6] * X + R[7] * Y + R[8] * Z + this.shZ, this.waterY - y, att, this.sea, at);
  }
  /** Lift and drag of a slice of wing with body normal (0, ny, nz); `keep` is the lift left after ventilation, chord 0 skips surface effects. */
  private wingStrip(X: number, Y: number, Z: number, ny: number, nz: number, area: number, ar: number, cd0: number, flap: number, keep: number, chord: number, at: number, id: number) {
    const { R, sea } = this;
    let im = 1, near = 1;
    if (chord) {
      const d = (sea[at] - (this.y + R[3] * X + R[4] * Y + R[5] * Z)) / chord;
      im = smooth(-0.3, 0.3, d);
      if (im <= 0) { f.cl = 0; return; }
      // The surface gives way above a shallow wing, so it cannot build full suction.
      near = 1 - 0.45 * Math.exp(-1.3 * Math.max(0, d));
    }
    const wX = sea[at + 1], wY = sea[at + 2], wZ = sea[at + 3];
    const u = this.fvX + this.wy * Z - this.wz * Y - (R[0] * wX + R[3] * wY + R[6] * wZ);
    const n = this.settle(id, (this.fvY + this.wz * X - this.wx * Z - (R[1] * wX + R[4] * wY + R[7] * wZ)) * ny + (this.fvZ + this.wx * Y - this.wy * X - (R[2] * wX + R[5] * wY + R[8] * wZ)) * nz);
    const V2 = u * u + n * n;
    if (V2 < 1e-4) { f.cl = 0; return; }
    const V = Math.sqrt(V2), cx = u / V, cn = n / V;
    foil(wrap(Math.atan2(-n, u) + flap), ar, cd0, this.mods.foilMax, f);
    f.cl *= near * keep;
    const q = 0.5 * RHO_W * V2 * area * im, Fn = q * (f.cl * cx - f.cd * cn);
    this.add(X, Y, Z, q * (-f.cl * cn - f.cd * cx), Fn * ny, Fn * nz);
  }
  private dry = true; private fvX = 0; private fvY = 0; private fvZ = 0; private water: Env['waves'] | null = null;

  /** Swing the arms: leeward down and windward up in flight, both down when slow or turning through the wind. */
  private swing(dt: number) {
    const fl = this.spec.flight!, t = this.twa, ahead = t + clamp(this.wy, -0.5, 0.5) * 2.6;
    const clear = ahead * t > 0 && Math.abs(ahead) > 27 * DEG && Math.abs(ahead) < 162 * DEG, lee = -this.heel * Math.sign(t);
    const on = clear && this.stw * KN > fl.takeoff * (this.settled > 1 ? 0.42 : 0.52) && (this.settled > 1 ? lee > -5 * DEG : this.power > 0.85);
    this.settled = on ? this.settled + dt : 0;
    const up = this.settled > 1 ? (t > 0 ? 1 : 0) : -1;
    for (let i = 0; i < 2; i++) this.arms[i] = approach(this.arms[i], i === up ? 1 : 0, dt / (i === up ? 3.6 : 2.6));
  }

  private rig(dt: number, vX: number, vY: number, vZ: number) {
    const { R, spec: s, mods: k } = this, cg = this.cg0y;
    const W = this.wind;
    const windX = R[0] * W.x + R[6] * W.z, windZ = R[2] * W.x + R[8] * W.z;
    const awx = windX - vX, awz = windZ - vZ;
    // Direction the wind comes from, relative to the bow, + to starboard.
    const awaR = Math.atan2(-awz, -awx);
    const abAwa = Math.abs(awaR);
    const reefL = 1 - 0.17 * this.reef, pole = s.kite?.pole;
    if (pole) this.swingPole(dt);
    for (const S of this.sails) {
      if (S.kind === 'square') { this.yards(dt, S, windX, windZ, vX, vZ, abAwa); continue; }
      const p = S.spec, kite = S.kind === 'kite';
      let up = 1;
      if (kite) { up = this.kiteUp; if (up < 0.02) { S.load = 0; S.luff = 1; continue; } }
      let blanket = 1;
      if (S.kind === 'jib') blanket = (1 - 0.8 * smooth(125 * DEG, 165 * DEG, abAwa)) * (1 - (pole ? 1 : 0.55) * this.kiteUp);
      // A pole holds the spinnaker out in clean air on the side the main leaves open.
      if (kite) blanket = 1 - (pole ? 0.12 : 0.55) * smooth(150 * DEG, 178 * DEG, abAwa);
      const rl = S.kind === 'main' ? reefL : S.kind === 'jib' && s.reefs ? 1 - 0.13 * this.reef : 1;
      const luff = p.luff * rl, stiff = !!p.stiff;
      const aArea = p.area * rl * rl * up * (1 - this.furl);
      const lim = lerp(p.min, p.max, S.pos) * DEG;
      const twist = (kite ? 10 : stiff ? 3 + 13 * this.flat + 6 * S.pos : 7 + 9 * this.flat + 6 * S.pos) * DEG;
      let tq = 0, load = 0, alpha = 0;
      const norm = 1 / (NS * (1 - p.taper * 0.5));
      for (let i = 0; i < NS; i++) {
        const t = (i + 0.5) / NS;
        const A = aArea * (1 - p.taper * t) * norm;
        const ch = p.foot * (1 - p.taper * t) * (kite ? 1 : rl);
        const Y = p.y + luff * t - cg, X0 = lerp(p.x, p.xHead, t * rl);
        const be = S.beta + Math.sign(S.beta) * twist * (t - 0.25);
        const cb = Math.cos(be), sb = Math.sin(be);
        const out = kite && pole ? 1 - t : 0, X = X0 + out * (s.mast.x + (pole ?? 0) * Math.cos(this.pole) - p.x) - 0.4 * ch * cb, Z = out * (pole ?? 0) * Math.sin(this.pole) + 0.4 * ch * sb;
        const yw = this.y + R[3] * X + R[4] * Y + R[5] * Z;
        // Strip velocity from hull motion plus the boom's own swing.
        const vsx = vX + this.wy * Z - this.wz * Y + S.rate * 0.4 * ch * sb;
        const vsz = vZ + this.wx * Y - this.wy * X + S.rate * 0.4 * ch * cb;
        if (yw < this.waterY) {
          // Sail in the water: a sea anchor. Coefficient capped so the explicit step stays stable.
          const vy = vY + this.wz * X - this.wx * Z;
          const n = vsz, arm2 = Y * Y + 0.5;
          const cc = Math.min(0.5 * RHO_W * A * 1.1 * (Math.abs(n) + 0.3), (0.16 * this.ix) / (arm2 * dt * NS));
          this.add(X, Y, Z, -vsx * cc * 0.1, -vy * cc * 0.1, -n * cc);
          continue;
        }
        const shear = Math.pow(clamp((yw - this.waterY) / 10, 0.05, 4), 0.09);
        const ax = windX * shear - vsx, az = windZ * shear - vsz;
        const V2 = ax * ax + az * az + 1e-6, V = Math.sqrt(V2), fx = ax / V, fz = az / V;
        const nd = fx * sb + fz * cb, cd0 = -fx * cb + fz * sb;
        let a = Math.atan2(nd, cd0);
        const sg = a < 0 ? -1 : 1;
        a = Math.min(Math.abs(a), Math.PI / 2);
        // A solid sail foot sealed to the deck loses no air underneath.
        const ar = kite ? 1.7 : stiff ? 6.5 : 4.6;
        const q0 = 0.5 * RHO_A * V2;
        let cl = sailCl(a, kite, stiff) * k.lift, cd = sailCd(a, kite, stiff) * (a < 0.5 ? k.sailDrag : 1);
        cl *= (1 - 0.4 * this.flat) * blanket;
        cd = cd * (1 - 0.25 * this.flat) * Math.max(blanket, 0.35) + (cl * cl) / (Math.PI * ar);
        // Stretchy cloth goes full and draggy when loaded.
        if (!stiff) cd += 0.05 * k.stretch * clamp(q0 / 90, 0, 1.6) * (1 - 0.5 * this.flat);
        let px = -fz, pz = fx;
        if ((px * sb + pz * cb) * sg < 0) { px = -px; pz = -pz; }
        const q = q0 * A;
        const Fx = q * (cl * px + cd * fx), Fz = q * (cl * pz + cd * fz);
        const Fn = Math.hypot(Fx, Fz);
        const rise = kite ? 0.24 * Fn : 0;
        this.add(X, Y + (kite || stiff ? 0 : 0.03 * luff * k.stretch * clamp(q0 / 90, 0, 1)), Z, Fx, rise, Fz);
        tq += (Fx * sb + Fz * cb) * 0.4 * ch;
        load += Fn; alpha += (a * sg) / NS;
      }
      S.load = load; S.alpha = alpha;
      const la = Math.abs(alpha);
      S.luff = 1 - smooth(4 * DEG, 11 * DEG, la);
      if (S.kind === 'main') {
        // The boom is a real pendulum: wind and gravity swing it, the sheet stops it.
        const mb = p.boom ?? (2 + p.area * 0.55) * (0.5 + 0.5 * k.mast), I = (mb * p.foot * p.foot) / 3 + p.area * 0.6;
        tq += mb * 0.45 * p.foot * Math.cos(S.beta) * -G * R[5];
        S.rate += (tq / I) * dt;
        S.rate *= 1 - Math.min(0.5, 1.2 * dt);
        S.rate = clamp(S.rate, -7, 7);
        S.beta += S.rate * dt;
        if (Math.abs(S.beta) > lim) {
          S.beta = Math.sign(S.beta) * lim;
          if (Math.abs(S.rate) > 1.2 && Math.abs(S.beta) > 0.25 && Math.sign(S.rate) === Math.sign(S.beta)) {
            // The boom's momentum goes into the rig when the sheet snaps tight.
            if (Math.abs(this.wx) < 3) this.TX += (S.rate * I * 0.12) / dt;
          }
          S.rate = 0;
        }
      } else {
        const free = Math.atan2(awz, -awx);
        const lo = kite ? 0.3 : 0;
        const side = free >= 0 ? 1 : -1;
        const tgt = clamp(Math.abs(free), lo, Math.max(lim, lo)) * side;
        const rt = (kite ? 1.6 : 2.6) / Math.max(1, Math.sqrt(p.foot / 2));
        S.beta = approach(S.beta, tgt, rt * dt);
      }
    }
    const side = Math.sign(this.sails[0].beta);
    if (side !== this.lastSide && Math.abs(this.sails[0].beta) > 0.09) {
      if (this.lastSide) this.events.push(abAwa > Math.PI / 2 ? 'gybe' : 'tack');
      this.lastSide = side;
    }
    // Parasitic drag of hull, spars and crew.
    const Va = Math.hypot(awx, awz), h = s.hull;
    const cda = (s.flight ? s.flight.cda : s.cda ?? 0.35 * h.beam * h.fBow + 0.02 * s.mast.height * (0.35 + s.mast.height * 0.035) + 0.12 * Math.min(4, s.crew.n)) * k.windage;
    const cdz = cda + 0.5 * h.loa * h.fBow * (0.35 + 0.65 * Math.abs(R[4]));
    const q = 0.5 * RHO_A * Va;
    this.add(0.1 * h.loa, 0.4 * h.fBow + 0.14 * s.mast.height - cg, 0, q * cda * awx, 0, q * cdz * awz);
  }

  /** One mast of square sails, a strip per sail. Wind on the fore side presses them against the mast and pushes the ship astern. */
  private yards(dt: number, S: SailState, windX: number, windZ: number, vX: number, vZ: number, abAwa: number) {
    const { R, mods: k } = this, cg = this.cg0y, q = this.spec.square!, awa = Math.sign(this.awa) || 1, fore = S !== this.sails[0];
    // Hauled round to the other tack: the main yards just before the bow passes the wind, the fore yards once it has, so that until then they push the bow across.
    const past = Math.abs(this.awa), closing = -this.wy * awa;
    // Stuck near the wind with the helm up, the fore yards are backed to push the bow off.
    const box = fore && past < 45 * DEG && this.stw < 1.5 && this.c.steer * awa * (this.stw < -0.15 ? -1 : 1) < -0.5;
    if (box) S.side = awa; else if (S.side !== -awa) { if (past > (fore ? 26 : 20) * DEG) S.side = -awa; }
    else if (!fore && past < 11 * DEG && closing > 0.4 * DEG && this.c.steer * awa > 0.5) S.side = awa;
    const lim = lerp(q.min, 90, S.pos) * DEG, brace = approach(braceOf(S.beta), S.side! * (Math.PI / 2 - lim), q.rate * k.rate * DEG * dt);
    S.beta = betaOf(brace);
    const cb = Math.cos(S.beta), sb = Math.sin(S.beta), blanket = fore ? 1 - 0.45 * smooth(145 * DEG, 178 * DEG, abAwa) : 1;
    let load = 0, alpha = 0;
    for (let i = 0; i < YARDS.length; i++) {
      const Yd = YARDS[i], on = setAt(this.canvas, Yd.reef); if (on < 0.02) continue;
      const ch = 2 * Yd.half, A = yardArea(Yd) * on * on, Y = Yd.y - Yd.drop * (0.5 * on) - cg, X = S.spec.x + 0.08 * ch * cb, Z = -0.08 * ch * sb;
      const yw = this.y + R[3] * X + R[4] * Y + R[5] * Z; if (yw < this.waterY) continue;
      const shear = Math.pow(clamp((yw - this.waterY) / 10, 0.05, 4), 0.09);
      const ax = windX * shear - (vX + this.wy * Z - this.wz * Y), az = windZ * shear - (vZ + this.wx * Y - this.wy * X);
      const V2 = ax * ax + az * az + 1e-6, V = Math.sqrt(V2), fx = ax / V, fz = az / V, nd = fx * sb + fz * cb, sg = nd < 0 ? -1 : 1, a = Math.asin(Math.min(1, Math.abs(nd)));
      const cl = squareCl(a) * k.lift * blanket, cd = squareCd(a) * (a < 0.5 ? k.sailDrag : 1) * Math.max(blanket, 0.35) + (cl * cl) / (Math.PI * 3.4);
      let px = -fz, pz = fx; if ((px * sb + pz * cb) * sg < 0) { px = -px; pz = -pz; }
      const w = 0.5 * RHO_A * V2 * A, Fx = w * (cl * px + cd * fx), Fz = w * (cl * pz + cd * fz);
      this.add(X, Y, Z, Fx, 0, Fz);
      load += Math.hypot(Fx, Fz); alpha += (a * sg * A) / S.spec.area;
    }
    S.load = load; S.alpha = alpha;
    S.luff = 1 - smooth(5 * DEG, 12 * DEG, Math.abs(alpha));
  }
  /** The pole goes square to the apparent wind: against the forestay on a reach, almost athwartships on a run. */
  private swingPole(dt: number) {
    const lee = Math.sign(this.sails[2].beta) || -Math.sign(this.awa) || 1;
    this.pole = approach(this.pole, -lee * clamp(Math.abs(this.awa) - 88 * DEG, 4 * DEG, 74 * DEG), 0.9 * dt);
  }

  /** Reef level with the sails that are being stowed counted in. */
  get canvas() { return this.reef + (9 - this.reef) * this.furl; }
  private haul(dt: number) { this.furl = approach(this.furl, this.stow ? 1 : 0, dt / (3 + this.spec.hull.loa * 0.22)); }
  private actuate(dt: number) {
    const { c, spec: s, mods: k } = this; this.haul(dt); if (this.stow) c.kite = false;
    const r = s.rudder;
    let helm = clamp(c.steer, -1, 1) * r.max * DEG, quick = r.rate * DEG * dt;
    if (s.flight) {
      // A rudder half out of the water needs a bigger angle for the same bite.
      const gear = Math.min(1, ((s.flight.grip / Math.max(1, this.stw)) ** 2) * (s.flight.arm ? 1 : 1 + 2 * this.foiling * smooth(0.35, 0, this.depth[2])));
      helm *= gear; quick *= Math.max(0.15, gear);
      if (!s.flight.arm) {
        // A foiling dinghy balances like a bicycle: it has to lean into a turn first, and steers into a fall.
        this.turn += (clamp(c.steer, -1, 1) - this.turn) * Math.min(1, dt * 4);
        const fall = clamp((this.heel - this.lean * Math.sign(this.twa) - this.bank) * 2 + this.wx * 0.5, -1.2, 1.2) * this.foiling * gear * r.max * DEG;
        const least = 0.25 * gear * r.max * DEG;
        helm = Math.abs(c.steer) > 0.3 ? (c.steer > 0 ? Math.max(-least, helm + fall) : Math.min(least, helm + fall)) : helm + fall;
      }
    }
    this.rudder = approach(this.rudder, helm, quick);
    this.board = s.board.type === 'fixed' ? 0 : approach(this.board, clamp(c.board, 0, 1), (s.board.type === 'lifting' ? 0.14 : 0.8) * dt);
    this.reef = approach(this.reef, clamp(c.reef, 0, s.reefs), 0.14 * dt * k.rate);
    // Whoever trims for the player lets the sheets run in a capsize, and takes them in again when everybody has sat down.
    const slack = this.crewWet || this.loose > 0;
    // The kicker goes with them, so that the sail twists off and spills.
    this.flat = approach(this.flat, slack ? 1 : clamp(c.flat, 0, 1), 0.4 * dt * k.rate);
    if (s.kite) this.kiteUp = approach(this.kiteUp, c.kite && !this.capsized ? 1 : 0, (dt / s.kite.hoist) * k.rate);

    this.trimClock -= dt;
    if (this.trimClock <= 0) { this.trimClock = 0.1; this.autoTrim(); }
    for (const S of this.sails) {
      const own = S.kind === 'jib' || S.kind === 'kite' ? c.head : null, tgt = this.stow && !s.square ? 0 : own === null ? (c.autoTrim ? (slack ? 1 : S.auto ?? S.pos) : clamp(c.sheet, 0, 1)) : own === 'auto' ? (slack ? 1 : S.auto ?? S.pos) : clamp(own, 0, 1);
      // Easing runs freely; trimming in is work.
      const rate = s.trimRate * k.rate * (tgt > S.pos ? 2.2 : 1);
      S.pos = approach(S.pos, tgt, rate * dt);
    }

    if (s.flight?.arm) this.swing(dt);

    // In flight the sailor aims past the angle the sheet is trimmed for, so weight goes out before power comes off.
    const h = this.heel - (this.lean + 2.5 * DEG * this.foiling) * Math.sign(this.twa) - this.bank;
    if (this.stow) c.hike = 0;
    else if (c.autoHike && !s.engine) {
      const w = this.sails[0].beta;
      let t: number;
      if (s.flight?.arm) t = Math.sign(this.twa) * smooth(2, 5, this.stw);
      else if (s.board.type === 'daggerboard') {
        // Sailors keep moving out until the boat is flat.
        this.hikeI = clamp(this.hikeI - h * 2.2 * dt, -1, 1);
        t = clamp(this.hikeI - h * 4 - this.wx * 1.3, -1, 1);
      }
      else t = Math.abs(h) > 4 * DEG ? -Math.sign(h) * smooth(3 * DEG, 11 * DEG, Math.abs(h)) : -Math.sign(w) * 0.2;
      c.hike = t;
    }
    else if (this.engine) c.hike = this.engine.weight();
    if (!this.crewWet) this.hike = approach(this.hike, clamp(c.hike, -1, 1), (s.crew.n > 2 ? 0.55 : 1.7) * dt);
    // Weight moves aft as the boat planes.
    const fn = Math.abs(this.stw) / Math.sqrt(G * s.hull.lwl);
    const aft = s.planing ? lerp(0.03, -0.17 - 0.13 * this.kiteUp, smooth(0.35, 0.8, fn)) * s.hull.loa : 0;
    this.crewX = approach(this.crewX, s.engine ? s.crew.x : s.crew.x * 0.4 + aft, 1.2 * dt);
  }

  /** Windward heel aimed for in flight, radians: a Moth leans on its foil, an AC75 a touch. */
  private get lean() {
    if (!this.spec.flight) return 0;
    const a = Math.abs(this.twa);
    return this.foiling * (this.spec.flight.arm ? 1.5 : lerp(15, 8, smooth(60 * DEG, 130 * DEG, a)) * (1 - 0.8 * Math.abs(this.turn))) * DEG;
  }

  /** Heel into a turn, as on a bicycle. */
  private get bank() { return this.spec.flight && !this.spec.flight.arm ? this.turn * 14 * DEG * this.foiling * Math.min(1, (this.stw * this.stw) / 50) : 0; }
  private turn = 0;
  /** Seconds a boat too big for her crew to right has lain on her side. */
  down = 0;

  private autoTrim() {
    // Always worked out, so the HUD can show the target even when trimming by hand.
    const heel = Math.abs(this.heel) / DEG;
    let over = clamp((heel - this.spec.heelTarget - 3) / (this.spec.board.type === 'daggerboard' ? 9 : 12), 0, 1);
    if (this.spec.flight) {
      // Only heel to leeward of the wanted angle calls for easing, and the whole flight depends on getting it right.
      const e = (this.bank - this.heel) * Math.sign(this.awa) + this.lean - (this.spec.flight.arm ? 7 - 7 * this.foiling * Math.max(this.arms[0], this.arms[1]) : 2) * DEG;
      this.over = clamp(this.over + e * 0.3, 0, 1);
      over = clamp(this.over + e * 3.5, 0, 1);
    }
    // Bearing away needs the main eased, or it keeps pushing the bow up into the wind.
    const helm = this.spec.square && this.stw < -0.15 ? -this.c.steer : this.c.steer, away = clamp((-helm * Math.sign(this.awa) - 0.55) / 0.35, 0, 1) * (Math.abs(this.awa) < 105 * DEG ? 1 : 0);
    for (const S of this.sails) {
      const p = S.spec, kite = S.kind === 'kite';
      const awa = Math.abs(this.awa);
      if (S.kind === 'main' && away > 0.3 && !this.spec.flight) { S.auto = clamp((awa / DEG - 4 * (1 - away) - p.min) / (p.max - p.min), 0, 1); continue; }
      const a = bestAlpha(awa, kite, 0.1, p.stiff, S.kind === 'square') * (1 - (p.stiff ? 1 : 0.75) * over * (awa < 130 * DEG ? 1 : 0.25));
      const twist = S.kind === 'square' ? 0 : 2.5 * DEG;
      // Standard broach drill: blow the kite sheet until the rudder bites again.
      if (kite && this.rudderStall > 0.4 && heel > this.spec.heelTarget) { S.auto = 1; continue; }
      S.auto = clamp(((awa - a - twist) / DEG - p.min) / (p.max - p.min), 0, 1);
    }
    if (!this.c.autoTrim || !this.sails.length) return;
    this.c.sheet = this.crewWet || this.loose > 0 ? 1 : this.sails[0].auto ?? 0.4;
    this.c.flat = this.spec.flight ? clamp(over * 1.8, 0, 1) : clamp(this.c.flat + (heel > this.spec.heelTarget + 2 ? 0.05 : -0.03), 0, 1);
  }

  private ground(dt: number) {
    this.groundClock -= dt;
    if (this.groundClock <= 0) {
      this.groundClock = 0.15;
      const deep = -(this.draft + 2.5), f = this.R[0] * this.spec.hull.loa * 0.45, r = this.R[6] * this.spec.hull.loa * 0.45;
      this.shallow = terrainHeight(this.x, this.z) > deep || (!!this.spec.square && (terrainHeight(this.x + f, this.z + r) > deep || terrainHeight(this.x - f, this.z - r) > deep));
      if (!this.shallow) this.aground = false;
    }
    if (!this.shallow) return;
    const { R, spec: s, d } = this, b = s.board, cg = this.cg0y;
    const tip = b.yTop - (b.span - this.board * b.travel * b.span) - b.bulb * 0.5;
    let hit = false;
    const pts: [number, number][] = [[b.x, s.flight?.arm ? this.armTip : Math.min(tip, -d.shape.tc)], [s.hull.loa * 0.4, -d.shape.tc * 0.4], [-s.hull.loa * 0.42, -d.shape.tc * 0.6]];
    if (s.square) for (const k of [-0.26, 0.26]) pts.push([s.hull.loa * k, tip]);
    for (const [X, yb] of pts) {
      const Y = yb - cg;
      const wx = this.x + R[0] * X + R[1] * Y, wy = this.y + R[3] * X + R[4] * Y, wz = this.z + R[6] * X + R[7] * Y;
      const pen = terrainHeight(wx, wz) - wy;
      if (pen <= 0) continue;
      hit = true;
      const e = 3, gx = (terrainHeight(wx + e, wz) - terrainHeight(wx - e, wz)) / (2 * e), gz = (terrainHeight(wx, wz + e) - terrainHeight(wx, wz - e)) / (2 * e);
      const up = Math.min(pen, 0.5) * this.m * G * 2.2 - this.vy * this.m * 1.5;
      // Friction and the slope itself both push back out to sea.
      const fr = Math.min(this.m * 6, this.m * 14 * Math.min(pen, 0.6) + this.m * 0.8);
      const Fx = -this.vx * fr * 0.6 - gx * Math.max(0, up) * 1.2, Fz = -this.vz * fr * 0.6 - gz * Math.max(0, up) * 1.2;
      this.add(X, Y, 0, R[0] * Fx + R[3] * up + R[6] * Fz, R[1] * Fx + R[4] * up + R[7] * Fz, R[2] * Fx + R[5] * up + R[8] * Fz);
      this.wy *= 1 - Math.min(0.5, 2 * dt);
    }
    if (hit && !this.aground) this.events.push('ground');
    this.aground = hit;
  }
  private shallow = false;
  /** Current draft including foils, metres. */
  get draft() {
    const b = this.spec.board, up = this.spec.flight ? Math.max(0, this.y - this.cg0y - this.waterY) : 0;
    if (up || this.spec.flight?.arm) return Math.max(this.d.shape.tc, this.spec.flight?.arm ? -this.armTip : b.span - b.yTop) - up;
    return Math.max(this.d.shape.tc, -(b.yTop - b.span * (1 - this.board * b.travel)) + b.bulb * 0.5);
  }

  /** Lowest wing below the design waterline (negative), arms as they are. */
  private get armTip() { const a = this.spec.flight!.arm!; return a.y - a.length * Math.cos(Math.min(this.cant(0), this.cant(1))); }

  telemetry() {
    const { R } = this;
    this.heading = vecBearing(R[0], R[6]);
    this.heel = Math.atan2(-R[5], R[4]);
    if (!(this.climb > 0)) this.low = this.heel < 0 ? -1 : 1;
    this.pitch = Math.asin(clamp(R[3], -1, 1));
    const n = Math.hypot(R[0], R[6]) || 1, fx = R[0] / n, fz = R[6] / n;
    this.sog = Math.hypot(this.vx, this.vz);
    const u = this.vx * fx + this.vz * fz, v = -this.vx * fz + this.vz * fx;
    this.stw = u; this.leeway = Math.abs(u) > 0.2 ? Math.atan2(v, Math.abs(u)) : 0;
    this.course = this.sog > 0.2 ? vecBearing(this.vx, this.vz) : this.heading;
    const W = this.wind;
    this.tws = W.speed;
    this.twa = W.speed ? wrap(W.from - this.heading) : 0;
    const ax = W.x - this.vx, az = W.z - this.vz;
    this.aws = Math.hypot(ax, az);
    this.awa = this.aws > 0.05 ? wrap(vecBearing(-ax, -az) - this.heading) : 0;
    this.vmg = this.sog * Math.cos(wrap(this.course - W.from));
  }

  /** Compact state for the network. */
  pack(): number[] {
    const r = (v: number, k = 1000) => Math.round(v * k) / k;
    const o = [r(this.x, 100), r(this.y, 100), r(this.z, 100), r(this.qx, 1e4), r(this.qy, 1e4), r(this.qz, 1e4), r(this.qw, 1e4), r(this.vx, 100), r(this.vy, 100), r(this.vz, 100), r(this.wx, 100), r(this.wy, 100), r(this.wz, 100),
      r(this.rudder, 100), r(this.board, 100), r(this.hike, 100), r(this.kiteUp, 100), r(this.reef, 100), r(this.flat, 100), this.crewWet ? 1 : 0, r(this.climb, 100), this.capsized ? 1 : 0];
    for (const S of this.sails) o.push(r(S.beta, 100), r(S.pos, 100), r(S.luff, 100), r(S.alpha, 100));
    if (this.spec.flight) o.push(r(this.foiling, 100), r(this.arms[0], 100), r(this.arms[1], 100));
    if (this.engine) o.push(...this.engine.pack());
    return o;
  }
  get packLength() { return 22 + this.sails.length * 4 + (this.spec.flight ? 3 : 0) + (this.engine?.packed ?? 0); }
  /** Follow a remote boat: dead-reckon its last report and ease towards it. */
  mirror(p: number[], age: number, dt: number, env: Env) {
    if (this.engine?.follow) { this.haul(dt); this.engine.follow(p, age, dt, env); return; }
    const a = clamp(age, 0, 1.2), k = 1 - Math.exp(-dt * 9), tx = p[0] + p[7] * a, ty = p[1] + p[8] * a * 0.3, tz = p[2] + p[9] * a;
    const j = Math.hypot(tx - this.x, tz - this.z) > 25 ? 1 : k;
    this.vx = p[7]; this.vy = p[8]; this.vz = p[9]; this.wx = p[10]; this.wy = p[11]; this.wz = p[12];
    this.x += this.vx * dt * (1 - j) + (tx - this.x) * j; this.y += (ty - this.y) * j; this.z += this.vz * dt * (1 - j) + (tz - this.z) * j;
    const s = this.qx * p[3] + this.qy * p[4] + this.qz * p[5] + this.qw * p[6] < 0 ? -1 : 1;
    this.qx += (p[3] * s - this.qx) * j; this.qy += (p[4] * s - this.qy) * j; this.qz += (p[5] * s - this.qz) * j; this.qw += (p[6] * s - this.qw) * j;
    const il = 1 / (Math.hypot(this.qx, this.qy, this.qz, this.qw) || 1); this.qx *= il; this.qy *= il; this.qz *= il; this.qw *= il;
    this.rudder += (p[13] - this.rudder) * k; this.board += (p[14] - this.board) * k; this.hike += (p[15] - this.hike) * k; this.kiteUp += (p[16] - this.kiteUp) * k;
    this.reef = p[17]; this.flat = p[18]; this.crewWet = p[19] > 0; this.climb = p[20]; this.capsized = p[21] > 0;
    this.sails.forEach((S, i) => { const o = 22 + i * 4; if (S.kind === 'square') { const c = braceOf(S.beta); S.beta = betaOf(c + (braceOf(p[o]) - c) * k); } else S.beta += (p[o] - S.beta) * k; S.pos = p[o + 1]; S.luff += (p[o + 2] - S.luff) * k; S.alpha = p[o + 3]; });
    if (this.spec.flight) { const o = 22 + this.sails.length * 4; this.foiling += (p[o] - this.foiling) * k; for (let i = 0; i < 2; i++) this.arms[i] += (p[o + 1 + i] - this.arms[i]) * k; }
    this.engine?.mirror(p, 22, k);
    this.haul(dt); env.wind(this.x, this.z, this.wind, this.id);
    this.waterY = env.waves.height(this.x, this.z, env.map.shelterAt(this.x, this.z), this.cut) + (env.wash?.height(this.x, this.z) ?? 0);
    this.updateRot(); this.telemetry(); if (this.spec.kite?.pole) this.swingPole(dt);
  }

  private capsizeLogic() {
    if (this.engine?.upset) { this.engine.upset(); return; }
    const a = Math.abs(this.heel);
    if (this.spec.engine?.drive === 'jet') {
      if (!this.capsized && a > 72 * DEG) { this.capsized = this.crewWet = true; this.climb = this.hike = this.c.heave = this.c.motor = 0; this.c.righting = false; this.events.push('capsize'); }
      else if (this.capsized && this.climb >= 2) { this.capsized = this.crewWet = false; this.climb = this.c.heave = this.c.motor = this.hike = 0; this.c.righting = false; this.events.push('righted'); }
      return;
    }
    if (this.engine) { if (!this.capsized && a > 100 * DEG) { this.capsized = true; this.events.push('capsize'); } else if (this.capsized && a < 35 * DEG) { this.capsized = false; this.c.motor = 0; this.events.push('righted'); } return; }
    if (!this.capsized && a > 80 * DEG && this.spec.board.type === 'daggerboard') {
      this.capsized = true; this.crewWet = true; this.climb = this.hike = this.c.heave = 0; this.c.righting = false; this.events.push('capsize');
    } else if (this.capsized && this.climb >= 2) {
      this.capsized = false; this.crewWet = false; this.climb = this.c.heave = 0; this.c.righting = false; this.loose = LOOSE; this.hikeI = 0; this.events.push('righted');
    }
  }
}
export interface SailState { auto?: number; /** Tack a mast of yards is braced for, as the sign of `beta`. */ side?: number }
