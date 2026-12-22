import { bestAlpha, foil, friction, residuary, sailCd, sailCl, type FoilOut } from './aero.ts';
import { derive, modsFor, noUpgrades, type BoatId, type BoatSpec, type Derived, type Mods, type SailSpec, type Upgrades } from './boats.ts';
import { DEG, G, RHO_A, RHO_W, approach, clamp, lerp, smooth, vecBearing, wrap } from './math.ts';
import type { Env, WindSample } from './weather.ts';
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
  /** Sailor is climbing on the board to right a capsize. */
  righting: boolean;
  /** Paddle or engine, -1..1. */
  motor: number;
  autoTrim: boolean;
  autoHike: boolean;
}
export const newControls = (): Controls => ({
  steer: 0, sheet: 0.4, board: 0, hike: 0, kite: false, reef: 0, flat: 0, righting: false, motor: 0, autoTrim: false, autoHike: true,
});

export interface SailState {
  spec: SailSpec; kind: 'main' | 'jib' | 'kite';
  /** Angle of the foot from the centreline, + to starboard. */
  beta: number; rate: number;
  /** Sheet position 0..1. */
  pos: number;
  /** Signed angle of attack and load at mid height. */
  alpha: number; load: number;
  /** 0 full .. 1 flogging. */
  luff: number;
}
export type SimEvent = 'gybe' | 'tack' | 'capsize' | 'righted' | 'ground' | 'slam' | 'broach';

const NS = 4;
const GX = [-0.46, -0.24, 0, 0.24, 0.46];
const f: FoilOut = { cl: 0, cd: 0, stall: 0 };

export class BoatSim {
  readonly id: string;
  readonly spec: BoatSpec;
  readonly d: Derived;
  mods: Mods;
  readonly c: Controls = newControls();
  // Pose of the reference point (centre of gravity at rest).
  x = 0; y = 0; z = 0;
  /** Body->world rotation, row-major. */
  readonly R = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  qx = 0; qy = 0; qz = 0; qw = 1;
  vx = 0; vy = 0; vz = 0;
  wx = 0; wy = 0; wz = 0;

  // Actuator positions lag the controls.
  rudder = 0; board = 0; hike = 0; crewX = 0; reef = 0; flat = 0; kiteUp = 0;
  readonly sails: SailState[] = [];
  crewWet = false;
  /** 0 hull floating .. 1 hull clear of the water on the foils. */
  foiling = 0;
  /** Canting foil arms, port and starboard: 0 lowered .. 1 raised. */
  readonly arms: [number, number] = [0, 0];
  /** Progress swimming round and climbing onto the board, 0..1. */
  climb = 0;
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
    this.sails.push(this.mkSail('main', s.main));
    if (s.jib) this.sails.push(this.mkSail('jib', s.jib));
    if (s.kite) this.sails.push(this.mkSail('kite', s.kite));
    const b = s.board, bulbY = b.yTop - b.span * (b.type === 'fixed' ? 0.72 : 0.8);
    const mc = s.crew.n * s.crew.mass;
    const M = this.d.mass;
    this.cg0y = (s.hullMass * s.hullCg + mc * s.crew.y + s.mast.mass * (s.mast.deckY + s.mast.height * 0.45) + b.ballast * bulbY) / M;
    this.cut = 3.2 / (s.hull.loa / 4);
    this.setMass();
  }
  private mkSail(kind: SailState['kind'], spec: SailSpec): SailState {
    return { kind, spec, beta: 0, rate: 0, pos: 0.4, alpha: 0, load: 0, luff: 1 };
  }
  setUpgrades(u: Upgrades) { this.mods = modsFor(u); this.setMass(); }

  private setMass() {
    const s = this.spec, h = s.hull, k = this.mods;
    const hm = s.hullMass * k.hullMass, mm = s.mast.mass * k.mast, cm = s.crew.n * s.crew.mass, bm = s.board.ballast;
    this.m = hm + mm + cm + bm;
    const lat = 0.55 + (0.35 * s.board.span * s.board.chord) / (h.lwl * this.d.shape.tc + 0.1);
    this.mx = this.m * 1.06; this.mz = this.m * (1 + lat); this.my = this.m * 1.9;
    const mastArm = s.mast.deckY + s.mast.height * 0.5 - this.cg0y;
    const keelArm = s.board.yTop - s.board.span * 0.75 - this.cg0y;
    this.ix = (hm * (0.36 * h.beam) ** 2 + mm * (mastArm ** 2 + s.mast.height ** 2 / 12) + bm * keelArm ** 2 + cm * (0.3 * h.beam) ** 2) * 1.3;
    this.iy = (hm + cm * 0.5 + bm * 0.3) * (0.26 * h.loa) ** 2 * 1.5;
    this.iz = ((hm + cm * 0.4 + bm * 0.3) * (0.25 * h.loa) ** 2 + mm * mastArm ** 2) * 1.8;
  }
  get mass() { return this.m; }

  /** Put the boat upright at a position, optionally moving. */
  place(x: number, z: number, heading: number, speed = 0) {
    this.x = x; this.z = z; this.y = this.cg0y;
    const a = Math.PI / 2 - heading;
    this.qx = this.qz = 0; this.qy = Math.sin(a / 2); this.qw = Math.cos(a / 2);
    this.vx = Math.sin(heading) * speed; this.vz = -Math.cos(heading) * speed; this.vy = 0;
    this.wx = this.wy = this.wz = 0;
    this.capsized = false; this.crewWet = false; this.fresh = true; this.aground = false;
    this.board = this.c.board; this.lastSide = 0; this.hikeI = 0; this.hike = 0;
    this.updateRot(); this.telemetry();
  }

  private updateRot() {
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

  step(dt: number, env: Env) {
    const { R, spec: s, d, mods: k, c } = this;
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
    this.waterY = wv.h;

    // --- gravity, applied where each mass really is
    const gx = -G * R[3], gy = -G * R[4], gz = -G * R[5];
    const mc = s.crew.n * s.crew.mass, mh = s.hullMass * k.hullMass, mm = s.mast.mass * k.mast, b = s.board;
    this.add(0, s.hullCg - cg, 0, gx * mh, gy * mh, gz * mh);
    const my = s.mast.deckY + s.mast.height * 0.45 - cg;
    this.add(s.mast.x * 0.15, my, 0, gx * mm, gy * mm, gz * mm);
    const lift = this.board * b.travel * b.span;
    if (b.ballast) {
      const ky = b.yTop - b.span * (b.type === 'fixed' ? 0.72 : 0.8) + lift - cg;
      this.add(0, ky, 0, gx * b.ballast, gy * b.ballast, gz * b.ballast);
      const bv = d.boardVol * RHO_W;
      this.add(0, ky, 0, -gx * bv, -gy * bv, -gz * bv);
    }
    this.climb = approach(this.climb, this.crewWet && c.righting ? 1 : 0, dt / (this.crewWet ? 6 : 0.5));
    if (!this.crewWet) this.add(this.crewX, s.crew.y - cg, this.hike * s.crew.arm, gx * mc, gy * mc, gz * mc);
    else if (c.righting) {
      // Standing on the board: leverage is however much of it sticks out of the hull.
      // With the board up there is nothing to climb onto and most of the sailor stays in the water.
      const proud = b.span - lift, out = Math.max(0.05, proud) + d.shape.tc, mc = s.crew.n * s.crew.mass * smooth(0.12, 0.45, proud) * smooth(0.6, 1, this.climb);
      const side = this.heel >= 0 ? 1 : -1, away = Math.abs(this.heel) > 135 * DEG ? 0.95 : 0.25;
      this.add(b.x, -out - cg, side * away, gx * mc, gy * mc, gz * mc);
    }

    // --- buoyancy and heave damping over the hull volume
    const V = d.vox;
    const ex = 0.5 * (Math.abs(R[3]) * V.dx + Math.abs(R[4]) * V.dy + Math.abs(R[5]) * V.dz);
    // Slopes from the long waves, as pressure gradient on the hull.
    const sx = wv.sx, sz = wv.sz;
    const nx = -(R[0] * sx + R[6] * sz) + R[3], ny = -(R[1] * sx + R[7] * sz) + R[4], nz = -(R[2] * sx + R[8] * sz) + R[5];
    const damp = 2.1 * Math.sqrt(G / Math.max(0.12, d.shape.tc)) * RHO_W * 0.62;
    let subV = 0, bow = 0;
    const hN = this.hNow, hR = this.hRate;
    for (let i = 0; i < V.n; i++) {
      const X = V.x[i], Y = V.y[i] - cg, Z = V.z[i];
      const wyw = this.y + R[3] * X + R[4] * Y + R[5] * Z;
      const gi = clamp((X / h.loa + 0.46) / 0.23, 0, 3.999), i0 = gi | 0, fi = gi - i0;
      const gj = clamp(Z / (0.42 * h.beam) + 1, 0, 1.999), j0 = gj | 0, fj = gj - j0, id = i0 * 3 + j0;
      const w00 = (1 - fi) * (1 - fj), w01 = (1 - fi) * fj, w10 = fi * (1 - fj), w11 = fi * fj;
      const wh = hN[id] * w00 + hN[id + 1] * w01 + hN[id + 3] * w10 + hN[id + 4] * w11;
      const q = 0.5 + (wh - wyw) / (2 * ex);
      if (q <= 0) continue;
      const vol = V.v[i] * (q > 1 ? 1 : q);
      subV += vol;
      if (X > 0.3 * h.loa && V.y[i] > 0.35 * h.fBow) bow += vol;
      const vyw = this.vy + R[3] * (wy * Z - wz * Y) + R[4] * (wz * X - wx * Z) + R[5] * (wx * Y - wy * X);
      const rel = vyw - (hR[id] * w00 + hR[id + 1] * w01 + hR[id + 3] * w10 + hR[id + 4] * w11);
      const p = RHO_W * G * vol, dm = -damp * vol * rel * (1 + 0.5 * Math.abs(rel));
      this.add(X, Y, Z, nx * p + R[3] * dm, ny * p + R[4] * dm, nz * p + R[5] * dm);
    }
    this.sub = subV / (this.m / RHO_W);
    const wet = clamp(this.sub, 0, 1.5);
    this.bowBury = bow;
    if (V.n && this.sub > 0.2) {
      // Sealed mast slows a turtle.
      const my2 = s.mast.deckY + s.mast.height * 0.7 - cg;
      const wyw = this.y + R[4] * my2;
      const q = clamp(0.5 + (wv.h - wyw) / 0.6, 0, 1);
      if (q > 0) { const p = RHO_W * G * s.mast.seal * q; this.add(0, my2, 0, R[3] * p, R[4] * p, R[5] * p); }
    }

    // --- water flow past the hull
    const o = 0.75;
    const Wx = (R[0] * wv.vx + R[6] * wv.vz) * o, Wz = (R[2] * wv.vx + R[8] * wv.vz) * o;
    const u = vX - Wx, v = vZ - Wz, au = Math.abs(u);
    const fn = au / Math.sqrt(G * h.lwl);
    const heelF = 1 + (s.planing ? 1.5 : 0.55) * (this.heel * this.heel);
    const plane = s.planing ? smooth(0.55, 1.15, fn) : 0;
    const wetA = d.wetted * (1 - 0.42 * plane) * Math.min(1.2, wet);
    const Rf = 0.5 * RHO_W * wetA * au * au * friction(au, h.lwl) * k.friction;
    const Rr = this.m * G * residuary(fn, s.planing) * s.resid * heelF * Math.min(1.2, wet) * (u < 0 ? 3 : 1);
    const chopDrag = 0.0035 * this.m * G * Math.min(2, (wld.hs * att) / (0.055 * h.lwl)) * smooth(0, 0.35, fn);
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
    this.TY += 0.5 * RHO_W * u * au * h.lwl * h.lwl * d.shape.tc * 0.06 * Math.sin(this.heel) * wet;
    this.TX -= wx * this.ix * 0.35 * wet;

    // --- keel or daggerboard
    const span = b.span - lift;
    this.boardStall = 0;
    if (span > 0.03) {
      const ar = (2 * span) / ((b.chord + b.tipChord) / 2) * 0.92, n = 3;
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n, ch = lerp(b.chord, b.tipChord, t);
        const Y = b.yTop - span * t - cg, X = b.x - b.sweep * t;
        this.foilStrip(X, Y, (ch * span) / n, ar, b.cd0 * k.foilDrag, k.foilMax, 0, vX, vZ, Wx, Wz, wv.h);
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
        wetN += this.foilStrip(r.x - r.sweep * t, r.yTop - r.span * t - cg, (lerp(r.chord, r.tipChord, t) * r.span) / n, ar, r.cd0 * k.foilDrag, k.foilMax, this.rudder, vX * 0.97, vZ, Wx, Wz, wv.h);
      }
      this.rudderStall = f.stall; this.rudderWet = wetN / n;
    }

    // --- rig
    this.rig(dt, vX, vY, vZ);

    // --- paddle / engine
    if (c.motor && this.sub > 0.3) {
      const vm = s.motorKn / 1.944, T = this.m * G * 0.03 * Math.min(1, vm / 2.2);
      this.add(s.rudder.x * 0.7, -d.shape.tc - cg, 0, T * c.motor * clamp(1 - (u * Math.sign(c.motor)) / vm, 0, 1.4), 0, 0);
    }
    this.ground(dt);

    // --- integrate
    const ax = this.FX / this.mx, ay = this.FY / this.my, az = this.FZ / this.mz;
    this.vx += (R[0] * ax + R[1] * ay + R[2] * az) * dt;
    this.vy += (R[3] * ax + R[4] * ay + R[5] * az) * dt;
    this.vz += (R[6] * ax + R[7] * ay + R[8] * az) * dt;
    const { ix, iy, iz } = this;
    this.wx += ((this.TX - (iz - iy) * wy * wz) / ix) * dt;
    this.wy += ((this.TY - (ix - iz) * wz * wx) / iy) * dt;
    this.wz += ((this.TZ - (iy - ix) * wx * wy) / iz) * dt;
    this.wx = clamp(this.wx, -6, 6); this.wy = clamp(this.wy, -4, 4); this.wz = clamp(this.wz, -4, 4);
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
  private lastX = 0; private lastZ = 0; private hikeI = 0; private tick = 0;

  /** Surface height, reusing the trochoid shift found at the hull centre (accurate at hull scale). */
  private fastHeight(env: Env, x: number, z: number, att: number) {
    const w = env.waves, A = this.ampCut;
    let h = 0;
    for (let i = 0; i < WAVES; i++) if (A[i] > 1e-4) h += A[i] * Math.cos(w.kx[i] * (x + this.shX) + w.kz[i] * (z + this.shZ) + w.phase[i]);
    return h * att;
  }
  private readonly ampCut = new Float64Array(WAVES); private shX = 0; private shZ = 0;

  /** Lift/drag of one spanwise slice; returns immersed fraction. Flow includes wave orbital motion. */
  private foilStrip(X: number, Y: number, area: number, ar: number, cd0: number, clMax: number, defl: number, vX: number, vZ: number, Wx: number, Wz: number, wh: number) {
    const { R } = this;
    const yw = this.y + R[3] * X + R[4] * Y;
    const im = clamp((wh - yw) / (0.12 * this.spec.hull.beam) + 0.5, 0, 1);
    if (im <= 0) { f.stall = 0; return 0; }
    const u = vX - this.wz * Y - Wx, v = vZ + this.wx * Y - this.wy * X - Wz;
    const V2 = u * u + v * v;
    if (V2 < 1e-6) { f.stall = 0; return im; }
    const V = Math.sqrt(V2), cx = u / V, cz = v / V;
    foil(wrap(Math.atan2(v, u) + defl), ar, cd0, clMax, f);
    const q = 0.5 * RHO_W * V2 * area * im;
    const Fx = q * (-f.cd * cx + f.cl * cz), Fz = q * (-f.cd * cz - f.cl * cx);
    this.add(X, Y, 0, Fx, 0, Fz);
    return im;
  }

  private rig(dt: number, vX: number, vY: number, vZ: number) {
    const { R, spec: s, mods: k } = this, cg = this.cg0y;
    const W = this.wind;
    const windX = R[0] * W.x + R[6] * W.z, windZ = R[2] * W.x + R[8] * W.z;
    const awx = windX - vX, awz = windZ - vZ;
    // Direction the wind comes from, relative to the bow, + to starboard.
    const awaR = Math.atan2(-awz, -awx);
    const abAwa = Math.abs(awaR);
    const reefL = 1 - 0.17 * this.reef;
    for (const S of this.sails) {
      const p = S.spec, kite = S.kind === 'kite';
      let up = 1;
      if (kite) { up = this.kiteUp; if (up < 0.02) { S.load = 0; S.luff = 1; continue; } }
      let blanket = 1;
      if (S.kind === 'jib') blanket = (1 - 0.8 * smooth(125 * DEG, 165 * DEG, abAwa)) * (1 - 0.55 * this.kiteUp);
      if (kite) blanket = 1 - 0.55 * smooth(150 * DEG, 178 * DEG, abAwa);
      const rl = S.kind === 'main' ? reefL : S.kind === 'jib' && s.reefs ? 1 - 0.13 * this.reef : 1;
      const luff = p.luff * rl;
      const aArea = p.area * rl * rl * up;
      const lim = lerp(p.min, p.max, S.pos) * DEG;
      const twist = (kite ? 10 : 7 + 9 * this.flat + 6 * S.pos) * DEG;
      let tq = 0, load = 0, alpha = 0;
      const norm = 1 / (NS * (1 - p.taper * 0.5));
      for (let i = 0; i < NS; i++) {
        const t = (i + 0.5) / NS;
        const A = aArea * (1 - p.taper * t) * norm;
        const ch = p.foot * (1 - p.taper * t) * (kite ? 1 : rl);
        const Y = p.y + luff * t - cg, X0 = lerp(p.x, p.xHead, t * rl);
        const be = S.beta + Math.sign(S.beta) * twist * (t - 0.25);
        const cb = Math.cos(be), sb = Math.sin(be);
        const X = X0 - 0.4 * ch * cb, Z = 0.4 * ch * sb;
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
        const ar = kite ? 1.7 : 4.6;
        const q0 = 0.5 * RHO_A * V2;
        let cl = sailCl(a, kite) * k.lift, cd = sailCd(a, kite) * (a < 0.5 ? k.sailDrag : 1);
        cl *= (1 - 0.4 * this.flat) * blanket;
        cd = cd * (1 - 0.25 * this.flat) * Math.max(blanket, 0.35) + (cl * cl) / (Math.PI * ar);
        // Stretchy cloth goes full and draggy when loaded.
        cd += 0.05 * k.stretch * clamp(q0 / 90, 0, 1.6) * (1 - 0.5 * this.flat);
        let px = -fz, pz = fx;
        if ((px * sb + pz * cb) * sg < 0) { px = -px; pz = -pz; }
        const q = q0 * A;
        const Fx = q * (cl * px + cd * fx), Fz = q * (cl * pz + cd * fz);
        const Fn = Math.hypot(Fx, Fz);
        const rise = kite ? 0.24 * Fn : 0;
        this.add(X, Y + (kite ? 0 : 0.03 * luff * k.stretch * clamp(q0 / 90, 0, 1)), Z, Fx, rise, Fz);
        tq += (Fx * sb + Fz * cb) * 0.4 * ch;
        load += Fn; alpha += (a * sg) / NS;
      }
      S.load = load; S.alpha = alpha;
      const la = Math.abs(alpha);
      S.luff = 1 - smooth(4 * DEG, 11 * DEG, la);
      if (S.kind === 'main') {
        // The boom is a real pendulum: wind and gravity swing it, the sheet stops it.
        const mb = (2 + p.area * 0.55) * (0.5 + 0.5 * k.mast), I = (mb * p.foot * p.foot) / 3 + p.area * 0.6;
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
    const cda = (0.35 * h.beam * h.fBow + 0.02 * s.mast.height * (0.35 + s.mast.height * 0.035) + 0.12 * Math.min(4, s.crew.n)) * k.windage;
    const cdz = cda + 0.5 * h.loa * h.fBow * (0.35 + 0.65 * Math.abs(R[4]));
    const q = 0.5 * RHO_A * Va;
    this.add(0.1 * h.loa, 0.4 * h.fBow + 0.14 * s.mast.height - cg, 0, q * cda * awx, 0, q * cdz * awz);
  }

  private actuate(dt: number) {
    const { c, spec: s, mods: k } = this;
    const r = s.rudder;
    this.rudder = approach(this.rudder, clamp(c.steer, -1, 1) * r.max * DEG, r.rate * DEG * dt);
    this.board = s.board.type === 'fixed' ? 0 : approach(this.board, clamp(c.board, 0, 1), (s.board.type === 'lifting' ? 0.14 : 0.8) * dt);
    this.reef = approach(this.reef, clamp(c.reef, 0, s.reefs), 0.14 * dt * k.rate);
    this.flat = approach(this.flat, clamp(c.flat, 0, 1), 0.4 * dt * k.rate);
    if (s.kite) this.kiteUp = approach(this.kiteUp, c.kite && !this.capsized ? 1 : 0, (dt / s.kite.hoist) * k.rate);

    this.trimClock -= dt;
    if (this.trimClock <= 0) { this.trimClock = 0.1; this.autoTrim(); }
    for (const S of this.sails) {
      const tgt = c.autoTrim ? S.auto ?? S.pos : clamp(c.sheet, 0, 1);
      // Easing runs freely; trimming in is work.
      const rate = s.trimRate * k.rate * (tgt > S.pos ? 2.2 : 1);
      S.pos = approach(S.pos, tgt, rate * dt);
    }

    const h = this.heel;
    if (c.autoHike) {
      const w = this.sails[0].beta;
      let t: number;
      if (s.board.type === 'daggerboard') {
        // Sailors keep moving out until the boat is flat.
        this.hikeI = clamp(this.hikeI - h * 2.2 * dt, -1, 1);
        t = clamp(this.hikeI - h * 4 - this.wx * 1.3, -1, 1);
      }
      else t = Math.abs(h) > 4 * DEG ? -Math.sign(h) * smooth(3 * DEG, 11 * DEG, Math.abs(h)) : -Math.sign(w) * 0.2;
      c.hike = t;
    }
    this.hike = approach(this.hike, this.crewWet ? 0 : clamp(c.hike, -1, 1), (s.crew.n > 2 ? 0.55 : 1.7) * dt);
    // Weight moves aft as the boat planes.
    const fn = Math.abs(this.stw) / Math.sqrt(G * s.hull.lwl);
    const aft = s.planing ? lerp(0.03, -0.17 - 0.13 * this.kiteUp, smooth(0.35, 0.8, fn)) * s.hull.loa : 0;
    this.crewX = approach(this.crewX, s.crew.x * 0.4 + aft, 1.2 * dt);
  }

  private autoTrim() {
    // Always worked out, so the HUD can show the target even when trimming by hand.
    const heel = Math.abs(this.heel) / DEG;
    const over = clamp((heel - this.spec.heelTarget - 3) / (this.spec.board.type === 'daggerboard' ? 9 : 12), 0, 1);
    // Bearing away needs the main eased, or it keeps pushing the bow up into the wind.
    const away = clamp((-this.c.steer * Math.sign(this.awa) - 0.55) / 0.35, 0, 1) * (Math.abs(this.awa) < 105 * DEG ? 1 : 0);
    for (const S of this.sails) {
      const p = S.spec, kite = S.kind === 'kite';
      const awa = Math.abs(this.awa);
      if (S.kind === 'main' && away > 0.3) { S.auto = clamp((awa / DEG - 4 * (1 - away) - p.min) / (p.max - p.min), 0, 1); continue; }
      const a = bestAlpha(awa, kite, 0.1) * (1 - 0.75 * over * (awa < 130 * DEG ? 1 : 0.25));
      const twist = 2.5 * DEG;
      // Standard broach drill: blow the kite sheet until the rudder bites again.
      if (kite && this.rudderStall > 0.4 && heel > this.spec.heelTarget) { S.auto = 1; continue; }
      S.auto = clamp(((awa - a - twist) / DEG - p.min) / (p.max - p.min), 0, 1);
    }
    if (!this.c.autoTrim) return;
    this.c.sheet = this.sails[0].auto ?? 0.4;
    this.c.flat = clamp(this.c.flat + (heel > this.spec.heelTarget + 2 ? 0.05 : -0.03), 0, 1);
  }

  private ground(dt: number) {
    this.groundClock -= dt;
    if (this.groundClock <= 0) {
      this.groundClock = 0.15;
      this.shallow = terrainHeight(this.x, this.z) > -(this.draft + 2.5);
      if (!this.shallow) this.aground = false;
    }
    if (!this.shallow) return;
    const { R, spec: s, d } = this, b = s.board, cg = this.cg0y;
    const tip = b.yTop - (b.span - this.board * b.travel * b.span) - b.bulb * 0.5;
    let hit = false;
    const pts: [number, number][] = [[b.x, Math.min(tip, -d.shape.tc)], [s.hull.loa * 0.4, -d.shape.tc * 0.4], [-s.hull.loa * 0.42, -d.shape.tc * 0.6]];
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
    const b = this.spec.board;
    return Math.max(this.d.shape.tc, -(b.yTop - b.span * (1 - this.board * b.travel)) + b.bulb * 0.5);
  }

  private telemetry() {
    const { R } = this;
    this.heading = vecBearing(R[0], R[6]);
    this.heel = Math.atan2(-R[5], R[4]);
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
    return o;
  }
  get packLength() { return 22 + this.sails.length * 4; }
  /** Follow a remote boat: dead-reckon its last report and ease towards it. */
  mirror(p: number[], age: number, dt: number, env: Env) {
    const a = clamp(age, 0, 1.2), k = 1 - Math.exp(-dt * 9), tx = p[0] + p[7] * a, ty = p[1] + p[8] * a * 0.3, tz = p[2] + p[9] * a;
    const j = Math.hypot(tx - this.x, tz - this.z) > 25 ? 1 : k;
    this.vx = p[7]; this.vy = p[8]; this.vz = p[9]; this.wx = p[10]; this.wy = p[11]; this.wz = p[12];
    this.x += this.vx * dt * (1 - j) + (tx - this.x) * j; this.y += (ty - this.y) * j; this.z += this.vz * dt * (1 - j) + (tz - this.z) * j;
    const s = this.qx * p[3] + this.qy * p[4] + this.qz * p[5] + this.qw * p[6] < 0 ? -1 : 1;
    this.qx += (p[3] * s - this.qx) * j; this.qy += (p[4] * s - this.qy) * j; this.qz += (p[5] * s - this.qz) * j; this.qw += (p[6] * s - this.qw) * j;
    const il = 1 / (Math.hypot(this.qx, this.qy, this.qz, this.qw) || 1); this.qx *= il; this.qy *= il; this.qz *= il; this.qw *= il;
    this.rudder += (p[13] - this.rudder) * k; this.board += (p[14] - this.board) * k; this.hike += (p[15] - this.hike) * k; this.kiteUp += (p[16] - this.kiteUp) * k;
    this.reef = p[17]; this.flat = p[18]; this.crewWet = p[19] > 0; this.climb = p[20]; this.capsized = p[21] > 0;
    this.sails.forEach((S, i) => { const o = 22 + i * 4; S.beta += (p[o] - S.beta) * k; S.pos = p[o + 1]; S.luff += (p[o + 2] - S.luff) * k; S.alpha = p[o + 3]; });
    env.wind(this.x, this.z, this.wind, this.id);
    this.waterY = env.waves.height(this.x, this.z, env.map.shelterAt(this.x, this.z), this.cut);
    this.updateRot(); this.telemetry();
  }

  private capsizeLogic() {
    const a = Math.abs(this.heel);
    if (!this.capsized && a > 80 * DEG && this.spec.board.type === 'daggerboard') {
      this.capsized = true; this.crewWet = true; this.events.push('capsize');
    } else if (this.capsized && a < 35 * DEG) {
      this.capsized = false; this.crewWet = false; this.c.righting = false; this.events.push('righted');
    }
  }
}
export interface SailState { auto?: number }
