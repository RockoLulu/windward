import type { BoatSim } from './boat.ts';
import type { BoatSpec } from './boats.ts';
import { DEG, clamp, wrap } from './math.ts';
import { FLOAT } from './seaplaneShape.ts';
import { SKATE } from './racerShape.ts';
import { ANCHORED, berthOf, between, solidsNear, type Berth, type Solid } from './ports.ts';

/** Fastest way onto the fenders without a knock, and to pass a line ashore, m/s. */
export const SOFT = 1.25, SLOW = 1.1;
/** How far the fenders hold a hull off the quay. */
export const fenderOf = (s: BoatSpec) => clamp(0.09 + s.hull.loa * 0.011, 0.14, 0.32);
/** Half the width a boat takes up at its widest, wings included. */
export const halfOf = (s: BoatSpec) => (s.wingBeam ?? s.hull.beam) / 2;

/** Points round the edge of a hull that can touch something, as x and z in body axes. */
const FEET = [3.3, 2.2, 1, -0.45, -2, -3.4, -4.45], outlines = new Map<string, Float64Array>();
export function outline(b: BoatSim): Float64Array {
  let o = outlines.get(b.spec.id); if (o) return o; const s = b.spec, sh = b.d.shape, L = s.hull.loa, n = clamp(Math.round(L / 1.1), 7, 22), p: number[] = [L * 0.5, 0];
  for (let i = 0; i <= n; i++) { const f = 0.97 * (1 - i / n), z = sh.half(f); p.push((f - 0.5) * L, z, (f - 0.5) * L, -z); }
  if (s.hull.chined === 'floats') { p.length = 0; for (const x of FEET) for (const z of [1, -1]) for (const o of [1, -1]) p.push(x, z * (FLOAT.z + o * FLOAT.halfAt(x))); }
  /* The propellers reach down to a hand above the water: no edge passes under her nose. */ if (s.hull.chined === 'skates') { p.length = 0; p.push(L * 0.48, 0.4, L * 0.48, -0.4, -L * 0.5, 0); for (const x of [3.4, 2.3, 1, -0.5, -2.1, -3.7]) for (const z of [1, -1]) for (const o of [1, -1]) p.push(x, z * (SKATE.z + o * SKATE.halfAt(x))); }
  if (s.wingBeam) for (const x of [-0.36, -0.14, 0.1]) for (const q of [1, -1]) p.push(x * L, (q * s.wingBeam) / 2);
  const a = s.flight?.arm; if (a) for (const q of [1, -1]) p.push(a.x, q * (a.z + a.length * Math.sin(a.up * DEG)));
  outlines.set(s.id, (o = new Float64Array(p))); return o;
}

/**
 * Keeps a hull out of quays, jetties and moles. The last bit of the way is taken up by the fenders, as springs; beyond that the wall is hard.
 * Returns how fast the part that touches moves against the wall, before the fenders slow it.
 */
export function fend(b: BoatSim, dt: number): number {
  const s = b.spec, L = s.hull.loa, near = solidsNear(b.x, b.z, L * 0.5 + 3); if (!near.length) return 0;
  const g = fenderOf(s), o = outline(b), R = b.R, m = b.mass, c = m * 5, up = R[4] > 0.6; let hard = 0; // On her side she is pushed as a whole: her yaw axis lies level then.
  for (const q of near) {
    const cu = (b.x - q.x) * q.ux + (b.z - q.z) * q.uz, cv = (b.z - q.z) * q.ux - (b.x - q.x) * q.uz, su = cu < 0 ? -1 : 1, sv = cv < 0 ? -1 : 1, past = Math.abs(cu) > q.half; let deep = 0, dx = 0, dz = 0, at = 0, az = 0;
    const touch = (rx: number, rz: number, pen: number, nx: number, nz: number) => {
      if (!up) rx = rz = 0;
      const vn = (b.vx + b.wy * rz) * nx + (b.vz - b.wy * rx) * nz, f = m * 26 * Math.min(pen, g * 1.5) - c * vn; hard = Math.max(hard, -vn); if (f > 0) b.nudge(nx * f, nz * f, rx, rz, dt);
      if (pen > deep) { deep = pen; dx = nx; dz = nz; at = rx; az = rz; }
    };
    for (let i = 0; i < o.length; i += 2) {
      const rx = R[0] * o[i] + R[2] * o[i + 1], rz = R[6] * o[i] + R[8] * o[i + 1], x = b.x + rx - q.x, z = b.z + rz - q.z, u = x * q.ux + z * q.uz, v = z * q.ux - x * q.uz;
      const pv = q.w + g - v * sv, pu = q.half + g - u * su; if (pv <= 0 || pu <= 0 || Math.abs(u) > q.half + g) continue;
      if (past && pu < pv) touch(rx, rz, pu, q.ux * su, q.uz * su); else touch(rx, rz, pv, -q.uz * sv, q.ux * sv);
    }
    // The corners of the quay against the flat of the side.
    for (let k = 0; up && k < 4; k++) { const e = k & 1 ? 1 : -1, f = k & 2 ? 1 : -1, rx = q.x + q.ux * q.half * e - q.uz * q.w * f - b.x, rz = q.z + q.uz * q.half * e + q.ux * q.w * f - b.z, x = rx * R[0] + rz * R[6], z = rx * R[2] + rz * R[8]; if (Math.abs(x) > L * 0.47) continue; const pen = b.d.shape.half(x / L + 0.5) + g - Math.abs(z); if (pen <= 0) continue; const w = z < 0 ? 1 : -1, l = Math.hypot(R[2], R[8]) || 1; touch(rx, rz, Math.min(pen, g * 2), (R[2] / l) * w, (R[8] / l) * w); }
    if (deep > g) {
      const vn = (b.vx + b.wy * az) * dx + (b.vz - b.wy * at) * dz, over = deep - g; b.x += dx * Math.min(over, 0.5); b.z += dz * Math.min(over, 0.5);
      if (vn < 0) b.strike(-vn * 1.1, dx, dz, at, az);
    }
  }
  return hard;
}

/** A line from the boat to the shore: where it leaves the deck in body axes, where it is made fast, and its length when all is still. */
export interface Line { x: number; z: number; qx: number; qz: number; rest: number; aim: number; bow: boolean; load: number }
/** A boat made fast at a berth, to a buoy or to her anchor. */
export class Tie {
  readonly id: number; readonly berth: Berth | null; readonly lines: Line[] = []; /** Side the fenders hang on: 1 starboard, -1 port, 0 none. */ readonly side: number;
  /** Where she lies when all is still, for quays; the anchor or buoy otherwise. */ readonly x: number; readonly z: number; readonly h: number;
  private constructor(id: number, berth: Berth | null, side: number, x: number, z: number, h: number) { this.id = id; this.berth = berth; this.side = side; this.x = x; this.z = z; this.h = h; }

  /** Alongside where she is now; lines go to the cleats that suit her length. */
  static at(b: BoatSim, id: number): Tie | null {
    if (id === ANCHORED) return Tie.swing(b, null, b.x + Math.sin(b.wind.from) * scope(b.spec) * 0.8, b.z - Math.cos(b.wind.from) * scope(b.spec) * 0.8); const q = berthOf(id); if (!q) return null; if (q.kind === 'buoy') return Tie.swing(b, q, q.x, q.z);
    const p = lie(q, b), t = new Tie(id, q, p.side, p.x, p.z, p.h), L = b.spec.hull.loa, sh = b.d.shape, fx = Math.sin(p.h), fz = -Math.cos(p.h), sx = -fz * p.side, sz = fx * p.side, cl = cleats(q);
    // The cleat nearest to the one wanted, on the way the line has to pull.
    const add = (x: number, want: number, lead = 0.6) => {
      const z = sh.half(clamp(x / L + 0.5, 0, 1)) * 0.93, px = p.x + fx * x + sx * z, pz = p.z + fz * x + sz * z; let best = 1e9, c = cl[0]; for (const k of cl) { const a = (k[0] - p.x) * fx + (k[1] - p.z) * fz, d = Math.abs(a - want) + ((a - x) * Math.sign(want - x) < lead ? 6 : 0); if (d < best) { best = d; c = k; } }
      const aim = Math.hypot(c[0] - px, c[1] - pz), l: Line = { x, z: z * p.side, qx: c[0], qz: c[1], aim, rest: aim, bow: x > 0, load: 0 }, w = ends(b, l); l.rest = Math.max(aim, Math.hypot(c[0] - w[0], c[1] - w[1])); t.lines.push(l);
    };
    if (b.spec.hull.chined === 'floats') { add(2.45, 4.3, 0.3); add(-3.85, -5.7, 0.3); add(2.2, -2); add(-3.4, 2); return t; }
    add(L * 0.4, L * 0.52 + 0.8); add(-L * 0.45, -L * 0.52 - 0.8); if (L > 6) { add(L * 0.3, -L * 0.02); add(-L * 0.3, L * 0.02); } return t;
  }
  private static swing(b: BoatSim, q: Berth | null, x: number, z: number): Tie { const t = new Tie(q?.id ?? ANCHORED, q, 0, x, z, 0), L = b.spec.hull.loa, l: Line = { x: L * 0.48, z: 0, qx: x, qz: z, rest: 0, aim: scope(b.spec) * (q ? 0.35 : 1), bow: true, load: 0 }, w = ends(b, l); l.rest = Math.max(l.aim, Math.hypot(x - w[0], z - w[1])); t.lines.push(l); return t; }

  /** Hauled in by hand after making fast. */
  haul(dt: number) { for (const l of this.lines) l.rest = Math.max(l.aim, l.rest - dt * 0.35); }
  /** Pull of the lines for one step. */
  pull(b: BoatSim, dt: number) {
    const m = b.mass, k = m * (this.side ? 3.2 : 0.35) + 2200, c = Math.sqrt(k * m) * 0.75;
    for (const l of this.lines) {
      const w = ends(b, l), dx = l.qx - w[0], dz = l.qz - w[1], d = Math.hypot(dx, dz) || 1, e = d - l.rest; l.load = 0; if (e <= 0) continue;
      const nx = dx / d, nz = dz / d, rx = w[0] - b.x, rz = w[1] - b.z, v = -((b.vx + b.wy * rz) * nx + (b.vz - b.wy * rx) * nz), f = k * Math.min(e, 2) + c * v * Math.min(1, e / 0.05); if (f <= 0) continue; l.load = f; b.nudge(nx * f, nz * f, rx, rz, dt);
    }
    b.wy *= 1 - Math.min(0.5, dt * (this.side ? 0.9 : 0.25));
    // Somebody holds on to the quay, so a dinghy does not tip over beside it; a boat on her foils' stubs lies on chocks of her crew's weight.
    if (b.spec.hull.loa < 6 || b.spec.flight) b.steady(dt);
  }
}
const at: [number, number] = [0, 0];
/** World position of the inboard end of a line. The pair is used again by the next call. */
export function ends(b: BoatSim, l: { x: number; z: number }): [number, number] { at[0] = b.x + b.R[0] * l.x + b.R[2] * l.z; at[1] = b.z + b.R[6] * l.x + b.R[8] * l.z; return at; }
/** Length of chain or warp a boat lies to at anchor. */
export const scope = (s: BoatSpec) => (s.square ? 60 : 14 + s.hull.loa);
/** Cleats or bollards along a berth, a hand's breadth behind the edge. */
export function cleats(q: Berth): [number, number][] { const n = Math.max(4, Math.round(q.len / 3.2)), fx = Math.sin(q.h), fz = -Math.cos(q.h); return Array.from({ length: n + 1 }, (_, i) => { const a = (i / n - 0.5) * (q.len - 0.5); return [q.x + fx * a - q.nx * 0.28, q.z + fz * a - q.nz * 0.28]; }); }
/** Where a boat lies at a quay when all is still: on her fenders, along the edge, as near as possible to where she is and the way she points; a wing over the quay between the piles and lamps. */
export function lie(q: Berth, b: BoatSim): { x: number; z: number; h: number; side: number } {
  const fwd = Math.cos(wrap(b.heading - q.h)) >= 0, L = b.spec.hull.loa, fx = Math.sin(q.h), fz = -Math.cos(q.h), room = Math.max(0, q.len / 2 - L / 2 - 0.3), near = clamp((b.x - q.x) * fx + (b.z - q.z) * fz, -room, room), a = b.spec.hull.chined === 'floats' && q.posts ? between(q, near, fwd ? 1 : -1, room) ?? near : near, o = halfOf(b.spec) + fenderOf(b.spec);
  return { x: q.x + fx * a + q.nx * o, z: q.z + fz * a + q.nz * o, h: fwd ? q.h : wrap(q.h + Math.PI), side: fwd ? -1 : 1 };
}
/** What still keeps a boat from making fast at a berth: '' when a line can go ashore. */
export function reach(q: Berth, b: BoatSim): '' | 'far' | 'fast' | 'angle' {
  const v = Math.hypot(b.vx, b.vz); if (q.kind === 'buoy') { const d = Math.hypot(b.x + b.R[0] * b.spec.hull.loa * 0.48 - q.x, b.z + b.R[6] * b.spec.hull.loa * 0.48 - q.z); return d > 11 ? 'far' : v > SLOW * 1.6 ? 'fast' : ''; }
  const dx = b.x - q.x, dz = b.z - q.z, out = dx * q.nx + dz * q.nz - halfOf(b.spec), along = Math.abs(dx * Math.sin(q.h) - dz * Math.cos(q.h)), a = Math.abs(wrap(2 * (b.heading - q.h))) / 2;
  if (out < -1 || out > 3.2 + b.spec.hull.loa * 0.06 || along > q.len / 2 + 1.5) return 'far'; return v > SLOW ? 'fast' : a > 28 * DEG ? 'angle' : '';
}
export type { Berth, Solid };
