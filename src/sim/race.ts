import type { BoatSim } from './boat.ts';
import type { BoatSpec } from './boats.ts';
import { DEG, KN, bearingVec, clamp, wrap } from './math.ts';
import { fixed, low, t as tr, txt } from '../ui/lang.ts';

export type CourseKind = 'wl' | 'tri';
export interface RaceConfig {
  course: CourseKind;
  laps: number;
  /** 1 short, 2 long. */
  length: number;
  countdown: number;
  /** Match races round to starboard, fleet races to port. */
  match: boolean;
  entries: number;
}
export interface Mark {
  name: string; x: number; z: number;
  /** Unit vector away from the course; crossing this ray completes the rounding. */
  ox: number; oz: number;
}
export interface Course {
  windFrom: number;
  /** Upwind and rightward (looking upwind) unit vectors. */
  ux: number; uz: number; rx: number; rz: number;
  pin: { x: number; z: number }; boat: { x: number; z: number };
  marks: Mark[];
  /** Mark index per leg; the final leg is the finish line. */
  legs: number[];
  /** +1 leave marks to port, -1 to starboard. */
  side: 1 | -1;
  leg: number;
  zone: number;
  /** Room foilers get below the line to take off in. */
  runup: number;
  /** Bearing of the first leg. Straight to windward, except for ships that cannot beat. */
  axis: number;
}

export function buildCourse(spec: BoatSpec, cfg: RaceConfig, windFrom: number, cx = 0, cz = 0): Course {
  const side = cfg.match ? -1 : 1, ship = !!spec.square;
  // A square-rigger reaches out and home, and rounds the far mark by wearing.
  const axis = ship ? windFrom - side * 90 * DEG : windFrom;
  const [ux, uz] = bearingVec(axis), rx = -uz, rz = ux;
  const loa = spec.hull.loa;
  const vmg = (0.36 * Math.sqrt(9.81 * spec.hull.lwl) * (spec.pace ?? 1)) * 0.72;
  // Foilers cover the longest course that still fits the clear water in the middle of the archipelago.
  const D = ship ? Math.min(1800, 900 * cfg.length) : clamp(vmg * 125 * cfg.length, 200, spec.flight ? 2050 : 1500);
  const L = spec.flight ? Math.max(70, loa * 1.8 * (cfg.entries + 2)) : Math.max(40, loa * (ship ? 0.85 : 1.35) * (cfg.entries + 2));
  const at = (up: number, right: number) => ({ x: cx + ux * up + rx * right, z: cz + uz * up + rz * right });
  const s = -D * 0.45;
  // The gate mark sits just above the line so finishing boats stay clear of it.
  const marks: Mark[] = [
    { name: ship ? txt('Far mark') : txt('Windward mark'), ...at(s + D, ship && cfg.course === 'tri' ? side * D * 0.09 : 0), ox: ux, oz: uz },
    { name: ship ? txt('Near mark') : txt('Leeward mark'), ...at(s + Math.max(5 * loa, D * 0.14), ship ? side * loa * 1.5 : 0), ox: -ux, oz: -uz },
  ];
  // It would only stand in their way when nobody has to go round it.
  if (ship && cfg.laps < 2) marks.pop();
  if (cfg.course === 'tri') {
    const g = ship ? at(s + D * 0.72, -side * D * 0.15) : at(s + D * 0.56, -side * D * 0.45);
    marks.push({ name: txt('Wing mark'), ...g, ox: -side * rx, oz: -side * rz });
  }
  const legs: number[] = [];
  for (let i = 0; i < cfg.laps; i++) {
    if (i) legs.push(1);
    legs.push(0);
    if (cfg.course === 'tri' && i === 0) legs.push(marks.length - 1);
  }
  return { windFrom, axis, ux, uz, rx, rz, pin: at(s, -L / 2), boat: at(s, L / 2), marks, legs, side, leg: D, zone: loa * 3, runup: spec.flight ? loa * (spec.flight.arm ? 13 : 30) : 0 };
}

export interface Racer {
  id: string; name: string; boat: BoatSim;
  /** Simulated on this device (as opposed to mirrored from the network). */
  local: boolean;
  ai: boolean;
  started: boolean; ocs: boolean;
  /** Index into course.legs; equal to its length on the finishing leg. */
  leg: number;
  penalty: number;
  spin: number; spinPeak: number;
  finish: number | null;
  /** Seconds of penalty, for ships that cannot spin. */
  added: number;
  px: number; pz: number; lastHeading: number;
  /** Distance left to sail, for ranking. */
  togo: number;
}
export const newRacer = (id: string, name: string, boat: BoatSim, local: boolean, ai: boolean): Racer => ({
  id, name, boat, local, ai, started: false, ocs: false, leg: 0, penalty: 0, spin: 0, spinPeak: 0, finish: null, added: 0, px: boat.x, pz: boat.z, lastHeading: boat.heading, togo: 1e9,
});

export type RaceMsg = { to: string; text: string; kind: 'info' | 'bad' | 'good' };

/** Who must keep clear under RRS Part 2 (simplified), and the rule. */
export function giveWay(a: BoatSim, b: BoatSim): { boat: BoatSim; rule: string } {
  const tacking = (q: BoatSim) => Math.abs(q.twa) < q.spec.upTwa * 0.6 * DEG && q.stw > 0.4;
  const ta = tacking(a), tb = tacking(b);
  if (ta !== tb) return { boat: ta ? a : b, rule: txt('Rule 13: tacking too close') };
  const sa = Math.sign(a.twa) || 1, sb = Math.sign(b.twa) || 1;
  // twa > 0: wind over the starboard side = starboard tack.
  if (sa !== sb) return { boat: sa < 0 ? a : b, rule: txt('Rule 10: port gives way to starboard') };
  const fx = a.R[0], fz = a.R[6];
  const along = (b.x - a.x) * fx + (b.z - a.z) * fz, reach = (a.spec.hull.loa + b.spec.hull.loa) / 2;
  if (along > reach * 0.92) return { boat: a, rule: txt('Rule 12: clear astern keeps clear') };
  if (along < -reach * 0.92) return { boat: b, rule: txt('Rule 12: clear astern keeps clear') };
  const [ux, uz] = bearingVec(a.wind.from);
  const up = (a.x - b.x) * ux + (a.z - b.z) * uz;
  return { boat: up > 0 ? a : b, rule: txt('Rule 11: windward keeps clear') };
}

const SHORT = [-0.38, -0.13, 0.13, 0.38], LONG = Array.from({ length: 14 }, (_, i) => (i / 13 - 0.5) * 0.94);
/** Hull-to-hull contact: a few circles per boat. Returns true on touch. */
export function collide(a: BoatSim, b: BoatSim, moveA: boolean, moveB: boolean): boolean {
  const la = a.spec.hull.loa, lb = b.spec.hull.loa;
  if (Math.hypot(a.x - b.x, a.z - b.z) > (la + lb) * 0.6) return false;
  const ra = (a.spec.wingBeam ?? a.spec.hull.beam) * 0.46, rb = (b.spec.wingBeam ?? b.spec.hull.beam) * 0.46;
  let pen = 0, nx = 0, nz = 0, ax = 0, az = 0, bx = 0, bz = 0;
  for (const i of a.spec.square ? LONG : SHORT) for (const j of b.spec.square ? LONG : SHORT) {
    const X = a.x + a.R[0] * la * i, Z = a.z + a.R[6] * la * i, U = b.x + b.R[0] * lb * j, V = b.z + b.R[6] * lb * j;
    const s = (q: number) => (q > 0.3 ? 0.55 : 1);
    const d = Math.hypot(X - U, Z - V) || 1e-3, p = ra * s(i) + rb * s(j) - d;
    if (p > pen) { pen = p; nx = (X - U) / d; nz = (Z - V) / d; ax = X - a.x; az = Z - a.z; bx = U - b.x; bz = V - b.z; }
  }
  if (pen <= 0) return false;
  const ma = moveA ? 1 / a.mass : 0, mb = moveB ? 1 / b.mass : 0, inv = ma + mb;
  if (!inv) return true;
  a.x += nx * pen * (ma / inv) * 0.5; a.z += nz * pen * (ma / inv) * 0.5;
  b.x -= nx * pen * (mb / inv) * 0.5; b.z -= nz * pen * (mb / inv) * 0.5;
  const vn = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
  if (vn < 0) {
    const J = (-1.15 * vn) / inv;
    a.vx += nx * J * ma; a.vz += nz * J * ma; b.vx -= nx * J * mb; b.vz -= nz * J * mb;
    // Off-centre hits twist the hull.
    if (moveA) a.wy = clamp(a.wy + ((az * nx - ax * nz) * J) / (a.mass * la * la * 0.1), -1.2, 1.2);
    if (moveB) b.wy = clamp(b.wy - ((bz * nx - bx * nz) * J) / (b.mass * lb * lb * 0.1), -1.2, 1.2);
  }
  return true;
}

export class Race {
  readonly cfg: RaceConfig;
  readonly course: Course;
  readonly racers: Racer[] = [];
  /** Seconds since the gun (negative before). */
  t: number;
  readonly msgs: RaceMsg[] = [];
  private readonly touch = new Map<string, number>();
  gunFired = false;

  constructor(cfg: RaceConfig, course: Course) { this.cfg = cfg; this.course = course; this.t = -cfg.countdown; }

  /** Starting slots below the line, reaching parallel to it. */
  slot(i: number, loa: number) {
    const c = this.course, n = this.cfg.entries;
    const right = (i - (n - 1) / 2) * Math.max(loa * (c.runup ? 3 : 2.4), 14), down = Math.max(loa * 5, 45) + (i % 2) * loa * 2;
    // Ships are lined up on their way to the line already, two minutes out.
    if (c.axis !== c.windFrom) return { ...this.at(loa * (4 + (i % 2)), (i - (n - 1) / 2) * loa * 0.95), heading: c.axis };
    // Foilers all set off the same way, to turn and come back at the line at speed.
    if (c.runup) return { ...this.at(c.runup + (i % 2) * loa * 3, right - c.runup * 0.5), heading: c.windFrom + Math.PI / 2 };
    const mx = (c.pin.x + c.boat.x) / 2, mz = (c.pin.z + c.boat.z) / 2;
    return { x: mx + c.rx * right - c.ux * down, z: mz + c.rz * right - c.uz * down, heading: c.windFrom - Math.PI / 2 * (i % 2 ? -1 : 1) };
  }

  private at(down: number, right: number) {
    const c = this.course;
    return { x: (c.pin.x + c.boat.x) / 2 + c.rx * right - c.ux * down, z: (c.pin.z + c.boat.z) / 2 + c.rz * right - c.uz * down };
  }

  private say(to: string, text: string, kind: RaceMsg['kind'] = 'info') { this.msgs.push({ to, text, kind }); }

  /** Signed distance above the start line; also the fraction along it (0 pin, 1 committee boat). */
  line(x: number, z: number): { up: number; f: number } {
    const c = this.course, L = Math.hypot(c.boat.x - c.pin.x, c.boat.z - c.pin.z);
    const dx = x - c.pin.x, dz = z - c.pin.z;
    return { up: dx * c.ux + dz * c.uz, f: (dx * c.rx + dz * c.rz) / L };
  }

  penalise(r: Racer, why: string) {
    if (r.finish !== null || r.penalty >= 2) return;
    if (r.boat.spec.square) { r.added += 60; this.say(r.id, tr('Penalty. {why}. One minute is added to your time.', { why: tr(why) }), 'bad'); return; }
    r.penalty++; r.spin = 0; r.spinPeak = 0;
    this.say(r.id, tr('Penalty. {why}. Sail a full 360° turn.', { why: tr(why) }), 'bad');
  }

  update(t: number) {
    this.t = t;
    const gun = !this.gunFired && t >= 0;
    if (gun) this.gunFired = true;
    const c = this.course;
    for (const r of this.racers) {
      const b = r.boat, bowX = b.x + b.R[0] * b.spec.hull.loa * 0.5, bowZ = b.z + b.R[6] * b.spec.hull.loa * 0.5;
      const now = this.line(bowX, bowZ), was = this.line(r.px, r.pz);
      if (r.local && r.finish === null) {
        // A ship cannot be brought back against the wind in any useful time: she pays and sails on.
        if (gun && now.up > 0 && b.spec.square) { r.added += 60; r.started = true; this.say(r.id, tr('Over early. One minute is added to your time.'), 'bad'); }
        else if (gun && now.up > 0) { r.ocs = true; this.say(r.id, tr('Over early. Go back below the line and restart.'), 'bad'); }
        if (r.ocs && now.up < -0.3) { r.ocs = false; this.say(r.id, tr('Clear. Now start again.'), 'good'); }
        if (!r.started && t >= 0 && !r.ocs && was.up <= 0 && now.up > 0 && now.f > 0 && now.f < 1) {
          r.started = true;
          this.say(r.id, tr('Started, {n} s after the gun', { n: fixed(t, 1) }), 'good');
        }
        if (r.started && r.leg < c.legs.length) {
          const m = c.marks[c.legs[r.leg]];
          if (this.rounded(m, r.px, r.pz, bowX, bowZ)) {
            r.leg++;
            this.say(r.id, r.leg < c.legs.length ? tr('Next: {mark}', { mark: low(tr(c.marks[c.legs[r.leg]].name)) }) : tr('Last leg. Head for the finish line.'), 'good');
          }
        } else if (r.started && was.up * now.up <= 0 && was.up !== now.up && now.f > 0 && now.f < 1) {
          if (r.penalty > 0) this.say(r.id, tr('You still owe a penalty turn. Take it, then finish.'), 'bad');
          else { r.finish = t + r.added; this.say(r.id, tr('Finished!'), 'good'); }
        }
        this.spinCheck(r);
        this.markTouch(r);
      }
      r.px = bowX; r.pz = bowZ; r.lastHeading = b.heading;
      r.togo = this.togo(r);
    }
  }

  private rounded(m: Mark, x0: number, z0: number, x1: number, z1: number) {
    // Component along the ray, and to its left (counter-clockwise from above).
    const a0 = (x0 - m.x) * m.ox + (z0 - m.z) * m.oz, a1 = (x1 - m.x) * m.ox + (z1 - m.z) * m.oz;
    const l0 = (x0 - m.x) * m.oz - (z0 - m.z) * m.ox, l1 = (x1 - m.x) * m.oz - (z1 - m.z) * m.ox;
    if (a0 < 0 || a1 < 0 || a1 > 600) return false;
    return this.course.side > 0 ? l0 <= 0 && l1 > 0 : l0 >= 0 && l1 < 0;
  }

  private spinCheck(r: Racer) {
    if (!r.penalty) return;
    r.spin += wrap(r.boat.heading - r.lastHeading);
    if (Math.abs(r.spin) > Math.abs(r.spinPeak)) r.spinPeak = r.spin;
    if (Math.abs(r.spinPeak) - Math.abs(r.spin) > 50 * DEG || r.spin * r.spinPeak < 0) { r.spin = 0; r.spinPeak = 0; }
    if (Math.abs(r.spin) > 350 * DEG) {
      r.penalty--; r.spin = 0; r.spinPeak = 0;
      this.say(r.id, r.penalty ? tr('One turn done, one to go') : tr('Penalty cleared'), 'good');
    }
  }

  private markTouch(r: Racer) {
    const b = r.boat, h = b.spec.hull;
    const pts = [...this.course.marks.map((m) => ({ x: m.x, z: m.z, r: 0.9, k: m.name })), { ...this.course.pin, r: 0.9, k: txt('Pin') }, { ...this.course.boat, r: 3.2, k: txt('Committee boat') }];
    for (const m of pts) {
      const dx = b.x - m.x, dz = b.z - m.z;
      const al = clamp(-(dx * b.R[0] + dz * b.R[6]), -h.loa * 0.48, h.loa * 0.48);
      const X = dx + b.R[0] * al, Z = dz + b.R[6] * al, d = Math.hypot(X, Z), R = m.r + h.beam * 0.42;
      if (d > R) continue;
      const nx = X / (d || 1), nz = Z / (d || 1), vn = b.vx * nx + b.vz * nz;
      b.x += nx * (R - d) * 0.6; b.z += nz * (R - d) * 0.6;
      if (vn < 0) { const f = m.r > 2 ? 1.1 : 0.5; b.vx -= nx * vn * f; b.vz -= nz * vn * f; }
      if (this.cool(`${r.id}|${m.k}`, 20) && this.t > -this.cfg.countdown * 0.5) this.penalise(r, tr('Rule 31: touched the {mark}', { mark: low(tr(m.k)) }));
    }
  }
  private cool(key: string, secs: number) {
    const last = this.touch.get(key) ?? -1e9;
    // Continuous contact counts once.
    this.touch.set(key, this.t);
    return this.t - last >= secs;
  }

  /** Resolve boat-to-boat contact and assign blame. */
  contacts() {
    const rs = this.racers;
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
      const a = rs[i], b = rs[j];
      if ((!a.local && !b.local) || a.finish !== null || b.finish !== null) continue;
      if (!collide(a.boat, b.boat, a.local, b.local)) continue;
      if (!this.cool([a.id, b.id].sort().join('|'), 15)) continue;
      const g = giveWay(a.boat, b.boat), off = g.boat === a.boat ? a : b;
      // Each device only judges its own boats, from the same data.
      if (off.local) this.penalise(off, g.rule);
      const other = off === a ? b : a;
      if (other.local) this.say(other.id, tr('Contact: {name} is at fault', { name: off.name }), 'info');
    }
  }

  target(r: Racer): { x: number; z: number; name: string } {
    const c = this.course;
    if (r.started && r.leg < c.legs.length) return c.marks[c.legs[r.leg]];
    return { x: (c.pin.x + c.boat.x) / 2, z: (c.pin.z + c.boat.z) / 2, name: r.started ? txt('Finish line') : txt('Start line') };
  }

  private togo(r: Racer) {
    const c = this.course, t = this.target(r);
    let d = Math.hypot(t.x - r.boat.x, t.z - r.boat.z);
    if (!r.started) d += 1e4;
    let p: { x: number; z: number } = t;
    for (let i = r.leg + 1; i <= c.legs.length; i++) {
      const n = i < c.legs.length ? c.marks[c.legs[i]] : { x: (c.pin.x + c.boat.x) / 2, z: (c.pin.z + c.boat.z) / 2 };
      d += Math.hypot(n.x - p.x, n.z - p.z); p = n;
    }
    return d;
  }
  ranking() {
    return [...this.racers].sort((a, b) => (a.finish !== null || b.finish !== null ? (a.finish ?? 1e9) - (b.finish ?? 1e9) : a.togo - b.togo));
  }
}

export const fmtTime = (t: number) => {
  const s = Math.max(0, Math.abs(t)), m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
};
export const kn = (v: number) => (v * KN).toFixed(1);
