import type { BoatSim } from './boat.ts';
import type { HullShape as Shape } from './boats.ts';
import { DEG, G, RHO_W, clamp, lerp, smooth } from './math.ts';
import { floats } from './seaplaneShape.ts';
import type { FLOAT } from './seaplaneShape.ts';
import { WAVES, type WaveSample } from './waves.ts';
import type { Env } from './weather.ts';
import { Aircraft } from './wings.ts';
import { terrainHeight } from './world.ts';

/** What the aircraft on two floats have in common: how the floats carry them, plane, slam and drag, what happens when something else touches, and who sits where. */

/** The lines of one float; both are alike, `z` to either side of the middle. */
export type FloatLines = Pick<typeof FLOAT, 'bow' | 'step' | 'stern' | 'half' | 'z' | 'draft' | 'halfAt' | 'keel' | 'rise' | 'chine' | 'deck' | 'rudder' | 'cleats' | 'walk'>;
/** The two floats as one shape, for mooring lines and whoever asks how deep she lies. */
export const floatsOf = (Base: typeof Shape, FLOAT: FloatLines) => class extends Base {
  private at(s: number) { return clamp(this.x(s), FLOAT.stern, FLOAT.bow); }
  /** Ahead of the floats and behind them only the body is left. */ override half(s: number) { const x = this.x(s); return x > FLOAT.bow + 0.05 || x < FLOAT.stern - 0.05 ? 0.6 : FLOAT.z + FLOAT.halfAt(this.at(s)); }
  override sheer(s: number) { return FLOAT.deck(this.at(s)); }
  override keel(s: number) { return FLOAT.keel(this.at(s)); }
  chine(s: number) { return FLOAT.halfAt(this.at(s)); }
  chineY(s: number) { return FLOAT.chine(this.at(s)); }
  override width(s: number, y: number) { const x = this.x(s); return x < FLOAT.stern || x > FLOAT.bow || y < this.keel(s) || y > this.sheer(s) ? -1 : this.half(s); }
  override section(s: number, th: number): [number, number] { return [lerp(this.keel(s), this.sheer(s), (2 * th) / Math.PI), this.half(s) * Math.min(1, th)]; }
  override displacement() { return 2 * floats(this.tc - FLOAT.draft, 240, FLOAT).volume; }
};

const N = 12, LAG = 0.03;
/** What else can touch the ground or the water: body axes from the centre of gravity, hollow volume, size as a brake, and whether it is meant to. */
export interface Knock { x: number; y: number; z: number; vol: number; area: number; soft: boolean }
export interface Design {
  float: FloatLines; cg: number; pilot: { x: number; z: number };
  /** Half the span; length of the waterline, and of what is wet at speed; moments of inertia about the axes along, up and across, and the mass that goes with them. */
  half: number; line: number; wetted: number; inertia: [number, number, number, number];
  points: Knock[];
  /** Push of the water that breaks her, g. */ strong?: number;
  /** Places along the floats where the sea is looked at, `gap` apart, and the slices the floats are cut into. */
  SEE: number[]; gap: number; DS: number; i0: number; FX: Float64Array; FK: Float64Array; FC: Float64Array; FT: Float64Array; FD: Float64Array; FS: Float64Array;
}
export function design(F: FloatLines, SEE: number[], gap: number, o: Omit<Design, 'float' | 'SEE' | 'gap' | 'DS' | 'i0' | 'FX' | 'FK' | 'FC' | 'FT' | 'FD' | 'FS'>): Design {
  const DS = (F.bow - F.stern) / N, STEP = F.step, FX = Float64Array.from({ length: N }, (_, i) => F.stern + (i + 0.5) * DS);
  return { ...o, float: F, gap, SEE, DS, i0: FX.findIndex((x) => x >= STEP), FX, FK: FX.map((x) => F.keel(x)), FC: FX.map((x) => F.halfAt(x)), FT: FX.map((x) => F.rise(x)), FD: FX.map((x) => F.deck(x)), FS: FX.map((x) => (F.keel(x + 0.02, x >= STEP) - F.keel(x - 0.02, x >= STEP)) / 0.04) };
}

export abstract class Floatplane extends Aircraft {
  /** Water rudders 0 down .. 1 lifted. */
  lifted = 0;
  /** How deep each float goes at the step, port and starboard, metres. */
  readonly sunk: [number, number] = [0, 0];
  /** Pull of the propeller, N, and the speed it adds to the air behind it. */
  pull = 0; washed = 0;
  /** Her measurements. */
  readonly D: Design;
  protected clock = 0; private fresh = true; /** Push of the bottom this moment, and over the twentieth of a second that breaks things, g. */ private now = 0; private blow = 0; /** Course kept on the water while nobody steers. */ protected keep: number | null = null;
  private readonly added = new Float64Array(4 * N); private readonly h = new Float64Array(10); private readonly hr = new Float64Array(10);
  private readonly wave: WaveSample = { h: 0, sx: 0, sz: 0, vx: 0, vy: 0, vz: 0, dx: 0, dz: 0 }; private readonly amp = new Float64Array(WAVES);
  constructor(b: BoatSim, D: Design) { super(b, D.cg); this.D = D; }
  override reset() { super.reset(); this.lifted = this.pull = this.washed = this.now = this.blow = 0; this.keep = null; this.fresh = true; this.added.fill(0); }
  protected drive() {}
  /** Hands and feet; engine and propeller; wings, tail and all that is only in the way. */
  protected abstract pilot(dt: number, V: number): void;
  protected abstract engine(dt: number, u: number, V: number, k: BoatSim['mods']): void;
  protected abstract aero(dt: number, u: number, n: number, v: number, V: number, h: number, k: BoatSim['mods']): void;

  override whole(dt: number, env: Env) {
    const b = this.b, { R } = b, k = b.mods, CG = this.D.cg;
    this.FX = this.FY = this.FZ = this.TX = this.TY = this.TZ = 0;
    const h = b.y - CG - Math.max(b.waterY, terrainHeight(b.x, b.z)); this.agl = h;
    if (this.fresh || (this.clock++ & 1) === 0) env.air(b.x, Math.max(0.5, b.y - CG), b.z, this.air, b.wind, R[2], R[8], 0.5);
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
    const b = this.b, CG = this.D.cg, PILOT = this.D.pilot, { R, spec: s } = b, m = this.bare, p = s.crew.mass, put = (x: number, y: number, z: number, w: number) => this.add(x, y - CG, z, -G * R[3] * w, -G * R[4] * w, -G * R[5] * w);
    put(-p * PILOT.x / s.hullMass, s.hullCg, 0, m); if (b.hands.length) for (const o of b.hands) put(o.x, o.y, o.z, p); else put(PILOT.x, s.crew.y, PILOT.z, p);
  }
  /** Without people. For every passenger some of the freight stays on the quay, half of what he weighs. */
  protected get bare() { const s = this.b.spec; return s.hullMass * this.b.mods.hullMass - Math.max(0, this.b.hands.length - 1) * s.crew.mass * 0.5 + this.b.cargo; }
  /** With everybody on board. */
  override get mass() { return this.bare + Math.max(1, this.b.hands.length) * this.b.spec.crew.mass; }

  // ---------------------------------------------------------------- water
  protected water(dt: number, env: Env, h: number) {
    const b = this.b, D = this.D, F = D.float, { FX, FK, FC, FT, FD, FS, DS, SEE, i0 } = D, STEP = F.step, CG = D.cg, { R, wx, wy, wz } = b, k = b.mods, W = env.waves;
    this.slam *= 1 - dt * 5; this.front = F.stern;
    if (h > 14) { if ((this.clock & 15) === 0) b.waterY = 0; b.sub = this.wet = this.plane = this.now = 0; this.sunk[0] = this.sunk[1] = 0; this.added.fill(0); this.fresh = true; return; }
    const cutK = 3.2 / 1.6, att = env.map.shelterAt(b.x, b.z), wv = W.sample(b.x, b.z, att, cutK, this.wave), first = this.fresh;
    b.shX = wv.dx; b.shZ = wv.dz; b.waterY = wv.h + (env.wash?.height(b.x, b.z) ?? 0);
    if (first || (this.clock & 1) === 0) {
      for (let i = 0; i < WAVES; i++) this.amp[i] = (W.amp[i] / (1 + (W.k[i] / cutK) ** 4)) * att;
      const nr = Math.hypot(R[0], R[6]) || 1, fx = R[0] / nr, fz = R[6] / nr, side = R[4] < 0 ? -1 : 1;
      for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) { const lx = SEE[i] * nr, lz = (j ? 1 : -1) * F.z * side, x = b.x + fx * lx - fz * lz, z = b.z + fz * lx + fx * lz, id = i * 2 + j; let H = env.wash?.n ? env.wash.height(x, z) : 0; for (let q = 0; q < WAVES; q++) if (this.amp[q] > 1e-4) H += this.amp[q] * Math.cos(W.kx[q] * (x + wv.dx) + W.kz[q] * (z + wv.dz) + W.phase[q]); this.hr[id] = first ? 0 : clamp((H - this.h[id]) / (2 * dt), -8, 8); this.h[id] = H; }
    }
    // Speed through the water, which itself moves with the waves.
    const ax = b.vx - 0.75 * wv.vx, az = b.vz - 0.75 * wv.vz, u = R[0] * ax + R[3] * b.vy + R[6] * az, n = R[1] * ax + R[4] * b.vy + R[7] * az, v = R[2] * ax + R[5] * b.vy + R[8] * az, au = Math.abs(u), m = b.mass, up = Math.max(0.25, Math.abs(R[4])), flat = smooth(0.35, 0.65, R[4]);
    const nx = R[3] - (R[0] * wv.sx + R[6] * wv.sz), ny = R[4] - (R[1] * wv.sx + R[7] * wv.sz), nz = R[5] - (R[2] * wv.sx + R[8] * wv.sz);
    // Past a few knots the water leaves the bottom at the step and runs on straight, so that the after part hangs clear of it.
    // On glassy water no air gets under the floats, and she sticks to it.
    const apart = smooth(3.5, 8, u) * flat, Cf = (0.075 / (Math.log10(Math.max(3e5, (au * D.wetted) / 1.19e-6)) - 2) ** 2) * k.friction * (1.12 - 0.12 * smooth(0.02, 0.12, W.hs * att)); let vol = 0, hit = 0, push = 0;
    for (let j = 0; j < 2; j++) {
      const sd = j ? 1 : -1, zf = sd * F.z; let line = 1e9; this.sunk[j] = 0;
      const sea = (x: number, a: Float64Array) => { const t = clamp((x - SEE[0]) / D.gap, 0, 3.999), i = t | 0; return lerp(a[i * 2 + j], a[i * 2 + 2 + j], t - i); };
      { const X = STEP, Y = -F.draft - CG, yk = b.y + R[3] * X + R[4] * Y + R[5] * zf; this.sunk[j] = Math.max(0, sea(X, this.h) - yk); line = Math.min(sea(X, this.h), yk); }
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
      const fn = au / Math.sqrt(G * D.line), hump = 0.13 * smooth(0.3, 0.62, fn) * (1 - 0.75 * smooth(0.8, 1.5, fn)) * Math.min(1, share); this.add(-0.6, -0.2 - CG, 0, -Math.sign(u) * m * G * (hump + 0.004 * Math.min(1, au)), 0, 0);
      const held = Math.min(1, share); this.TX -= wx * m * 1.5 * held; this.TZ -= wz * m * 2.2 * held; this.TY -= wy * m * (0.7 + 0.12 * au) * held;
      // Water rudders.
      const Q = F.rudder, on = 1 - this.lifted; if (on > 0.05) for (let j = -1; j < 2; j += 2) { const Y = Q.y - Q.deep * 0.7 - CG, zf = j * F.z, yr = b.y + R[3] * Q.x + R[4] * Y + R[5] * zf; if (this.h[j > 0 ? 1 : 0] - yr < 0) continue; const ux = u - wz * Y, uz = v + wx * Y - wy * Q.x, V2 = ux * ux + uz * uz; if (V2 < 1e-4) continue; const a = Math.atan2(uz, ux) + this.rudder * 30 * DEG * (ux < 0 ? 1 : 1), cl = clamp(3 * Math.sin(a) * Math.cos(a), -1.1, 1.1); this.add(Q.x, Y, zf, -0.5 * RHO_W * V2 * 0.11 * on * (0.02 + 0.5 * Math.sin(a) ** 2), 0, -0.5 * RHO_W * V2 * 0.11 * on * cl); }
    }
  }

  // ---------------------------------------------------------------- land, and whatever is not a float in the water
  protected touch(dt: number, h: number) {
    const b = this.b, D = this.D, { R, wx, wy, wz } = b, m = b.mass; b.aground = false; const roll = Math.max(0, D.half * Math.abs(R[5]) + 6 * Math.abs(R[3]));
    if (h > 6 + roll) { b.sub = Math.min(b.sub, 1); return; }
    for (const p of D.points) {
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
      const q = Math.min(1, under / 0.4), drag = Math.min(0.5 * RHO_W * p.area * 0.7 * fast * q + 90 * q, (0.12 * m) / dt / 8); this.world(p, -vx * drag, RHO_W * G * p.vol * q * (1 - 0.3 * b.soak) - vy * drag * 1.4, -vz * drag);
    }
  }

  protected move(dt: number) {
    const b = this.b, { R, wx, wz } = b, m = this.mass, I = this.D.inertia, s = m / I[3], w = Math.min(1, b.sub), Ix = I[0] * s * (1 + 0.15 * w), Iy = I[1] * s * (1 + 0.25 * w), Iz = I[2] * s * (1 + 0.35 * w);
    // Capsized: others come and pull her over, as they do for every boat that is too big for her crew.
    if (b.capsized) { b.down += dt; b.soak = Math.min(1, b.soak + dt / 20); const pull = smooth(8, 11, b.down) * (1 - smooth(0.75, 0.97, R[4])); if (pull > 0) this.TX -= (Math.sign(b.heel) * m * 34 * pull + wx * Ix * 0.9); this.TX -= wx * Ix * 0.4; this.TZ -= wz * Iz * 0.5; } else b.down = 0;
    this.spin(dt, m, Ix, Iy, Iz);
    this.blow += (this.now - this.blow) * Math.min(1, dt * 18); if (!this.mishap && this.blow > (this.D.strong ?? 5.5)) this.crash('hard');
    b.travel(dt);
  }
  /** Turned over in the water, and up again. */
  override upset() { const b = this.b; if (!b.capsized && this.wet + b.sub > 0.02 && b.sog < 9 && b.R[4] < 0.1 && this.agl < 3) { b.capsized = true; b.c.motor = 0; b.events.push('capsize'); } else if (b.capsized && b.R[4] > 0.9) { b.capsized = false; b.soak = 0; b.c.motor = 0; b.events.push('righted'); } }
  override mirror(p: number[], o: number, k: number) { super.mirror(p, o, k); if (p.length < o + 14) return; const d = Math.max(0, this.D.float.draft - this.agl); this.sunk[0] = this.sunk[1] = this.wet > 0 ? d : 0; }
  protected override reach() { return this.wet > 0.02 ? lerp(3.1, 0.2, this.plane) : this.D.float.stern; }
}
