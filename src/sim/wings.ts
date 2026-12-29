import type { BoatSim } from './boat.ts';
import { DEG, G, RHO_A, clamp, smooth, wrap } from './math.ts';
import { Motor, type Bottom } from './planing.ts';
import type { Air, Env } from './weather.ts';
import { HALF_X, HALF_Z, terrainHeight, edge } from './world.ts';

/** What everything with wings has in common: how a wing meets the air, the state that others look at, and how somebody else's aircraft is shown. */

const cut = { cl: 0, cd: 0, cm: 0, sep: 0 };
/** A wing section at any angle: `a` angle of attack, `lift` turned up by flap or rudder (radians of angle), `top` where it stalls, `sep` how much of it has let go, `wide` how much the drag grows with the lift. */
function section(a: number, zero: number, lift: number, top: number, cd0: number, cm0: number, sep: number, wide = 0.0075) {
  const s = Math.sin(a), c = Math.cos(a), back = c < 0 ? 0.7 : 1, on = (5.9 * Math.sin(a - zero + lift)) * (c < 0 ? 0.6 : 1), off = 2.1 * s * c + 0.9 * lift * Math.abs(c), want = c < 0 ? smooth(10 * DEG, 18 * DEG, Math.PI - Math.abs(a)) : a > 0 ? smooth(top - 1 * DEG, top + 7 * DEG, a) : smooth(top - 1 * DEG, top + 7 * DEG, -a + 2 * zero - 0.5 * Math.max(0, lift));
  cut.sep = want; cut.cl = (on * (1 - sep) + off * sep) * back; cut.cd = cd0 + (1 - sep) * wide * cut.cl * cut.cl + sep * (0.05 + 1.85 * s * s); cut.cm = cm0 * (1 - sep) - sep * 0.2 * (cut.cl * c + cut.cd * s);
}
export interface Strip { x: number; y: number; z: number; /** Lies along the span at `cy`, `cz` of its upward normal. */ cy: number; cz: number; area: number; chord: number; kind: 0 | 1 | 2; sep: number; /** Share of it in the wash of the propeller. */ wash: number }

export type Mishap = '' | 'hard' | 'land' | 'water' | 'tree' | 'house' | 'bridge' | 'mast' | 'ship' | 'fast' | 'ice';
/** Above this the air thins out, and this far inside the edge of the world the pilot turns back, metres. */
export const CEILING = 1500, TURN_BACK = 600;

export abstract class Aircraft extends Motor {
  /** Surfaces, -1..1: elevator + lifts the nose, ailerons + roll to starboard, rudder + turns the nose to starboard. */
  elevator = 0; ailerons = 0; rudder = 0;
  /** Speed through the air and climb, m/s; metres from the lowest part of her to whatever is below, sea or land; angle of attack and side slip, radians. */
  airspeed = 0; climbing = 0; agl = 0; alpha = 0; slip = 0;
  /** Share of the wing that has let go, and is the horn sounding? */
  stall = 0; horn = false;
  /** Share of the weight that something else than the air carries: the water, or the ground. */
  wet = 1;
  /** 0 standing or afloat .. 1 flying, a moment late. */
  aloft = 0;
  /** What put an end to the flight. */
  mishap: Mishap = '';
  /** Load factor felt on board, g. */
  g = 1;
  /** Beyond the edge: the pilot is turning back. */
  astray = false;
  /** How far from the edge of the chart she is turned round, metres: room for a turn at the speed she flies. */
  get margin() { return TURN_BACK; }
  /** Where she is told that the edge is close, metres. */
  get brink() { return this.margin * 1.7; }
  /** Steepest bank that others believe her, as the angle whose tangent turns her. */
  protected get steepest() { return 1.2; }
  /** Height the autopilot keeps, metres above the sea; null while it does not fly. */
  level: number | null = null; protected auto = 0;
  /** Places that meet trees, houses and masts, body axes from the centre of gravity. */
  abstract readonly feel: readonly [number, number, number][];
  protected readonly air: Air = { x: 0, y: 0, z: 0, roll: 0 }; private readonly cg: number;
  // What carries her is worked out by herself, not by the parent.
  constructor(b: BoatSim, cg: number) { super(b, {} as Bottom, { transom: 0 }); this.cg = cg; }
  /** Moving through the air with nothing under her. */
  override get airborne() { return this.wet < 0.001 && this.agl > 0.15; }
  /** Stalling speed as she is now, straight and level without power, m/s. */
  abstract get slowest(): number;
  override reset() { super.reset(); this.elevator = this.ailerons = this.rudder = this.airspeed = this.climbing = this.alpha = this.slip = this.stall = this.aloft = 0; this.level = null; this.auto = 0; this.mishap = ''; this.horn = this.astray = false; this.wet = this.g = 1; }
  /** The end of this flight, and why. */
  crash(why: Mishap) { if (this.mishap) return; this.mishap = why; this.b.events.push('crash'); }

  /** One piece of wing in the air it meets; gives its lift coefficient. */
  protected strip(s: Strip, dt: number, u: number, n: number, zero: number, lift: number, top: number, cd0: number, cm0: number, seat: number, wide?: number) {
    const V2 = u * u + n * n; if (V2 < 0.5) return 0; const V = Math.sqrt(V2), cx = u / V, cn = n / V; section(Math.atan2(-n, u) + seat, zero, lift, top, cd0, cm0, s.sep, wide);
    // The flow lets go and comes back within a few chords.
    s.sep += (cut.sep - s.sep) * Math.min(1, (dt * V) / (s.chord * (cut.sep > s.sep ? 4 : 7)));
    const q = 0.5 * RHO_A * V2 * s.area, Fn = q * (cut.cl * cx - cut.cd * cn); this.add(s.x, s.y, s.z, q * (-cut.cl * cn - cut.cd * cx), Fn * s.cy, Fn * s.cz);
    const m = q * s.chord * cut.cm; this.TZ += m * s.cy; if (s.cz) this.TY -= m * s.cz; return cut.cl;
  }
  /** A force given in world axes, at a place on her. */
  protected world(p: { x: number; y: number; z: number }, Fx: number, Fy: number, Fz: number) { const R = this.b.R; this.add(p.x, p.y, p.z, R[0] * Fx + R[3] * Fy + R[6] * Fz, R[1] * Fx + R[4] * Fy + R[7] * Fz, R[2] * Fx + R[5] * Fy + R[8] * Fz); }
  /** Way home as an angle to steer, and whether she has gone too far out: from there the pilot turns her round. */
  protected stray(still: boolean) {
    if (edge.open) { this.astray = false; return 0; }
    const b = this.b, over = Math.max(Math.abs(b.x) - HALF_X, Math.abs(b.z) - HALF_Z) + this.margin, home = wrap(Math.atan2(-b.x, b.z) - b.heading);
    if (still) this.astray = false; else if (!this.astray) this.astray = over > 0 && Math.abs(home) > 1.3; else if (over < -40 && Math.abs(home) < 0.5) this.astray = false; return home;
  }
  protected spin(dt: number, m: number, Ix: number, Iy: number, Iz: number) {
    const b = this.b, { R, wx, wy, wz } = b; this.g += (this.FY / (m * G) + R[4] - this.g) * Math.min(1, dt * 12);
    const ax = this.FX / m, ay = this.FY / m, az = this.FZ / m; b.vx += (R[0] * ax + R[1] * ay + R[2] * az) * dt; b.vy += (R[3] * ax + R[4] * ay + R[5] * az) * dt; b.vz += (R[6] * ax + R[7] * ay + R[8] * az) * dt;
    b.wx = clamp(wx + ((this.TX - (Iz - Iy) * wy * wz) / Ix) * dt, -6, 6); b.wy = clamp(wy + ((this.TY - (Ix - Iz) * wz * wx) / Iy) * dt, -4, 4); b.wz = clamp(wz + ((this.TZ - (Iy - Ix) * wx * wy) / Iz) * dt, -4, 4);
  }

  /** Somebody else's aircraft: she goes on along her curve until the next report, and is eased onto it. */
  override follow(p: number[], age: number, dt: number, env: Env) {
    const b = this.b, a = clamp(age, 0, 1.6), k = 1 - Math.exp(-dt * 7), w = Math.hypot(p[10], p[11], p[12]), wet = (p[22 + 11] ?? 1) > 0.02, sp = Math.hypot(p[7], p[9]);
    // Turn of her path over the ground, from her bank: nearly all the way she goes between two reports.
    const q = this.qa; q[0] = p[3]; q[1] = p[4]; q[2] = p[5]; q[3] = p[6]; const heel = Math.atan2(-2 * (q[1] * q[2] - q[3] * q[0]), 1 - 2 * (q[0] * q[0] + q[2] * q[2])), rate = wet || sp < 12 ? 0 : clamp((G / sp) * Math.tan(clamp(heel, -this.steepest, this.steepest)), -0.9, 0.9), th = rate * a, sn = Math.abs(th) > 1e-3 ? Math.sin(th) / rate : a, cs = Math.abs(th) > 1e-3 ? (1 - Math.cos(th)) / rate : 0;
    const tx = p[0] + p[7] * sn - p[9] * cs, tz = p[2] + p[9] * sn + p[7] * cs, ty = Math.max(p[1] + p[8] * a * (wet ? 0.3 : 1), wet ? -9 : terrainHeight(tx, tz) + 0.5), c = Math.cos(th), s = Math.sin(th);
    b.vx = p[7] * c - p[9] * s; b.vz = p[9] * c + p[7] * s; b.vy = p[8]; b.wx = p[10]; b.wy = p[11]; b.wz = p[12];
    // Attitude: turned on by the rates she had, for as long as such rates last.
    const f = Math.min(a, 0.35), l = w > 1e-3 ? Math.sin((w * f) / 2) / w : 0, x = p[10] * l, y = p[11] * l, z = p[12] * l, o = Math.cos((w * f) / 2), e0 = q[0] * o + q[3] * x + q[1] * z - q[2] * y, e1 = q[1] * o + q[3] * y + q[2] * x - q[0] * z, e2 = q[2] * o + q[3] * z + q[0] * y - q[1] * x, e3 = q[3] * o - q[0] * x - q[1] * y - q[2] * z;
    const j = Math.hypot(tx - b.x, ty - b.y, tz - b.z) > 25 + sp ? 1 : k; b.x += b.vx * dt * (1 - j) + (tx - b.x) * j; b.y += (wet ? 0 : b.vy * dt * (1 - j)) + (ty - b.y) * j; b.z += b.vz * dt * (1 - j) + (tz - b.z) * j;
    const sg = b.qx * e0 + b.qy * e1 + b.qz * e2 + b.qw * e3 < 0 ? -1 : 1; b.qx += (e0 * sg - b.qx) * j; b.qy += (e1 * sg - b.qy) * j; b.qz += (e2 * sg - b.qz) * j; b.qw += (e3 * sg - b.qw) * j; const il = 1 / (Math.hypot(b.qx, b.qy, b.qz, b.qw) || 1); b.qx *= il; b.qy *= il; b.qz *= il; b.qw *= il;
    b.rudder += (p[13] - b.rudder) * k; b.crewWet = p[19] > 0; b.climb = p[20]; b.capsized = p[21] > 0;
    env.air(b.x, Math.max(0.5, b.y - this.cg), b.z, this.air, b.wind); if (b.y < 40) b.waterY = env.waves.height(b.x, b.z, env.map.shelterAt(b.x, b.z), 2) + (env.wash?.height(b.x, b.z) ?? 0); this.mirror(p, 22, k); b.updateRot(); b.telemetry();
  }
  private readonly qa = [0, 0, 0, 1];
  // The first fourteen numbers mean the same on every aircraft; the ninth and tenth are the two levers she has.
  override get packed() { return 14; }
  protected abstract levers: [number, number];
  override pack() { const r = (v: number) => Math.round(v * 100) / 100, l = this.levers; return [...super.pack(), r(this.elevator), r(this.ailerons), r(l[0]), r(l[1]), r(this.stall), Math.min(1, r(this.wet)), this.horn ? 1 : 0, this.mishap ? 1 : 0]; }
  override mirror(p: number[], o: number, k: number) {
    super.mirror(p, o, k); const b = this.b; if (p.length < o + 14) return; const l = this.levers; this.elevator += (p[o + 6] - this.elevator) * k; this.ailerons += (p[o + 7] - this.ailerons) * k; this.levers = [l[0] + (p[o + 8] - l[0]) * k, l[1] + (p[o + 9] - l[1]) * k]; this.stall = p[o + 10]; this.wet = b.sub = p[o + 11]; this.horn = p[o + 12] > 0; this.mishap = p[o + 13] > 0 ? this.mishap || 'land' : '';
    this.rudder = b.rudder / (b.spec.rudder.max * DEG); this.climbing = b.vy; this.airspeed = Math.hypot(b.vx - b.wind.x, b.vy, b.vz - b.wind.z); this.aloft = this.wet > 0.01 ? 0 : 1; this.agl = b.y - this.cg - Math.max(b.waterY, terrainHeight(b.x, b.z));
  }
  override agree(p: number[], o: number, k: number) { if (p.length < o + 14) return; const l = this.levers; this.levers = [l[0] + (p[o + 8] - l[0]) * k, l[1] + (p[o + 9] - l[1]) * k]; if (p[o + 13] > 0) this.mishap ||= 'land'; else this.mishap = ''; }
}
