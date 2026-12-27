import type { Skill } from './ai.ts';

import { DEG, bearingVec, clamp, mulberry, vecBearing, wrap } from './math.ts';
import { steerTo } from './pilot.ts';
import { giveWay, type Mark, type Race, type Racer } from './race.ts';
import { buoyAhead } from './seamarks.ts';
import { SEAMARKS, terrainHeight } from './world.ts';

/** How well a motor boat is driven. */
interface Hand {
  /** Seconds behind the gun they aim for, and how far off their guess at the run to the line may be. */
  late: number; guess: number;
  /** Lever on the straight, and share of the tightest circle's room they take beyond it round a mark. */
  push: number; wide: number;
  /** Wander of the course, radians, and seconds until they open up again after a turn. */
  weave: number; slow: number;
  /** Seconds between lapses, when the throttle comes back for no good reason. */
  lapse: number;
  /** Power and skin friction of the boat they were given. */
  lift: number; drag: number;
}
export const HANDS: Record<Skill, Hand> = {
  club: { late: 3.2, guess: 0.14, push: 0.86, wide: 0.7, weave: 4.5 * DEG, slow: 1.3, lapse: 16, lift: 0.95, drag: 1.12 },
  national: { late: 1.6, guess: 0.07, push: 0.95, wide: 0.3, weave: 2 * DEG, slow: 0.6, lapse: 40, lift: 0.99, drag: 1.03 },
  olympic: { late: 0.7, guess: 0.025, push: 1, wide: 0.06, weave: 0.7 * DEG, slow: 0.15, lapse: 1e9, lift: 1.02, drag: 0.98 },
};
/**
 * What each boat can do: seconds lost climbing over the bow wave, seconds to pick up speed, its top, m/s, and what each m/s of wind takes off that by way of the waves; circle she runs round a mark on, metres, with the lever for it;
 * lever and seconds for a penalty turn; metres she needs to come down to the speed of the turn;
 * and how many seconds ahead they have to look for others.
 */
interface Habit { hump: number; tau: number; top: number; sea: number; circle: number; bend: number; spin: number; shed: number; look: number }
const HABITS: Record<'outboard' | 'shafts' | 'jet', Habit> = {
  outboard: { hump: 1.4, tau: 4.2, top: 19.8, sea: 0.62, circle: 21, bend: 0.72, spin: 0.6, shed: 45, look: 7 },
  shafts: { hump: 2.8, tau: 13, top: 17.2, sea: 0.3, circle: 95, bend: 1, spin: 1, shed: 0, look: 14 },
  jet: { hump: 0.2, tau: 3.5, top: 29.5, sea: 1.35, circle: 22, bend: 0.62, spin: 0.5, shed: 60, look: 7 },
};

/** Computer driver of a motor boat in a race. It has the wheel and the throttle of the player and nothing else. */
export class Coxswain {
  readonly r: Racer; readonly race: Race;
  private readonly k: Hand; private readonly q: Habit; private readonly rnd: () => number; private readonly buoys = SEAMARKS.filter((m) => !m.roads);
  private readonly slot: number; private readonly late: number; private readonly guess: number;
  private t = 0; private phase: number; private leg = -1; private around: { m: Mark; R: number } | null = null; private room = 0;
  private redo = false; private spinning = 0; private hold = 0; private lapse: number; private going = false; private stuck = 0; private aside = 0; private done = 0;
  constructor(r: Racer, race: Race, skill: Skill, seed: number) {
    this.r = r; this.race = race; this.k = HANDS[skill]; this.q = HABITS[r.boat.spec.engine!.drive as 'jet']; this.rnd = mulberry(seed); const c = race.course, L = Math.hypot(c.boat.x - c.pin.x, c.boat.z - c.pin.z), b = r.boat;
    // They start where they wait: straight ahead, nobody in the way.
    this.slot = clamp(race.line(b.x, b.z).f, 0.08 + b.spec.hull.beam / L, 0.92 - b.spec.hull.beam / L);
    this.late = this.k.late * (0.4 + 1.1 * this.rnd()); this.guess = 1 + this.k.guess * (this.rnd() * 2 - 1); this.phase = this.rnd() * 60; this.lapse = this.k.lapse * (0.4 + this.rnd()); this.room = this.k.wide * this.rnd();
    Object.assign(b.c, { autoTrim: true, autoHike: true }); b.mods = { ...b.mods, lift: b.mods.lift * this.k.lift, friction: b.mods.friction * this.k.drag };
  }

  /** Seconds to run so far from here, flat out. */
  private run(d: number) {
    const { tau } = this.q, top = Math.max(6, this.q.top - this.q.sea * this.r.boat.tws), v = Math.max(0, this.r.boat.stw); let t = d / top;
    for (let i = 0; i < 6; i++) t -= (top * t - (top - v) * tau * (1 - Math.exp(-t / tau)) - d) / Math.max(1, top - (top - v) * Math.exp(-t / tau)); return Math.max(0, t) + (v < 6 ? this.q.hump * (1 + this.r.boat.tws * 0.25) : 0);
  }
  /** Circle to run round a mark on: it touches the far side of the mark with room for the boat, and lies on the side of the course. */
  private ring(m: Mark, R: number) { const b = this.r.boat, off = b.spec.hull.beam * 0.9 + 3 + b.spec.hull.loa * (b.spec.hull.loa > 15 ? 0.25 : 0.5) + this.room * R * 0.5; return { x: m.x - m.ox * (R - off), z: m.z - m.oz * (R - off) }; }
  /** Heading for a point by way of the outside of a circle: straight for its edge from afar, along the edge when near. */
  private along(c: { x: number; z: number }, R: number, side: 1 | -1) {
    const b = this.r.boat, d = Math.hypot(c.x - b.x, c.z - b.z) || 1, brg = vecBearing(c.x - b.x, c.z - b.z);
    // Marks to port are gone round with the middle of the circle to port.
    if (d > R * 1.02) return brg + side * Math.asin(clamp(R / d, 0, 1));
    return brg + side * (90 * DEG + clamp((R - d) / R, 0, 1) * 50 * DEG);
  }
  private shoal(h: number, d: number) { const b = this.r.boat, [x, z] = bearingVec(h), deep = -(b.draft + 1.2); return terrainHeight(b.x + x * d, b.z + z * d) > deep || terrainHeight(b.x + x * d * 0.5, b.z + z * d * 0.5) > deep; }

  update(dt: number) {
    const { r, race, k, q } = this, b = r.boat, c = b.c, co = race.course, L = b.spec.hull.loa, v = Math.max(1, b.stw); this.t += dt; this.hold -= dt;
    if (b.capsized) { c.motor = 0; c.steer = 0; c.righting = true; if (b.climb === 1) c.heave = 1; this.hold = k.slow; return; } c.righting = false;
    if (r.finish !== null) { this.home(dt); return; }
    if (!r.penalty) this.spinning = this.aside = 0; else if (race.t > 0 && this.spin(dt)) return;
    let h: number, lever = k.push, ff = 0;
    if (!r.started) {
      const at = race.line(b.x + b.R[0] * L * 0.5, b.z + b.R[6] * L * 0.5), under = -at.up, T = this.late - race.t, W = Math.hypot(co.boat.x - co.pin.x, co.boat.z - co.pin.z);
      if (race.t > 0 && at.up > 0) this.redo = true; if (this.redo && under > Math.max(L, 12)) this.redo = false;
      const x = co.pin.x + co.rx * W * this.slot, z = co.pin.z + co.rz * W * this.slot;
      if (this.redo) { h = vecBearing(x - co.ux * L * 5 - b.x, z - co.uz * L * 5 - b.z); lever = 0.5; }
      else {
        h = vecBearing(x + co.ux * Math.max(60, L * 3) - b.x, z + co.uz * Math.max(60, L * 3) - b.z);
        // Off when the run to the line takes as long as there is time left; then ease rather than be over early.
        const need = this.run(Math.max(0, under)) * this.guess; if (T <= need) this.going = true;
        lever = !this.going ? 0 : T > need + 0.5 && T > 0 ? clamp(0.75 - (T - need) * 0.18, 0, 0.75) : 1;
        if (race.t < 0 && under < Math.max(2, b.stw * (0.4 + -race.t))) lever = under < b.stw * 1.2 + 1 ? -0.7 : 0;
        if (!this.going && b.stw < 0.3) h = b.heading;
      }
    } else {
      if (r.leg !== this.leg) {
        // Round one mark: keep to its circle until the next course opens up.
        if (this.leg >= 0 && r.leg > this.leg) { this.around = { m: co.marks[co.legs[this.leg]], R: q.circle * (1 + this.room) }; } this.leg = r.leg; this.room = k.wide * this.rnd();
      }
      const R = q.circle * (1 + this.room), m = r.leg < co.legs.length ? co.marks[co.legs[r.leg]] : null; let near = false;
      if (m) { const g = this.ring(m, R), d = Math.hypot(g.x - b.x, g.z - b.z); h = this.along(g, R, co.side); near = d < R + q.shed; if (d < R * 1.35) ff = -co.side; if (d < R + q.shed * 0.35) this.hold = k.slow; }
      else {
        // Straight through a point on the line, so that they pass well clear of its ends however they come in.
        const W = Math.hypot(co.boat.x - co.pin.x, co.boat.z - co.pin.z), e = race.line(b.x, b.z), f = clamp(e.f, 0.32, 0.68), x = co.pin.x + co.rx * W * f - b.x, z = co.pin.z + co.rz * W * f - b.z;
        h = Math.abs(e.up) > L ? vecBearing(x, z) : vecBearing(-co.ux * Math.sign(e.up), -co.uz * Math.sign(e.up));
      }
      if (this.around) {
        const g = this.ring(this.around.m, this.around.R), t = this.along(g, this.around.R, co.side), left = wrap(h - t) * -co.side, d = Math.hypot(this.around.m.x - b.x, this.around.m.z - b.z);
        if (left > 3 * DEG && left < 200 * DEG && d < this.around.R * 2.6) { h = t; ff = -co.side; if (left > 40 * DEG) near = true; } else this.around = null;
      }
      if (near) lever = Math.min(lever, q.bend); else if (this.hold > 0) lever = Math.min(lever, Math.max(q.bend, 0.75));
      // People look at the view, or at the others, and the throttle comes back a little.
      this.lapse -= dt; if (this.lapse < 0) { lever = Math.min(lever, 0.72); if (this.lapse < -1.2) this.lapse = k.lapse * (0.5 + this.rnd()); }
    }
    if (race.t > 0) h += k.weave * (Math.sin((this.t + this.phase) * 0.55) + 0.6 * Math.sin((this.t + this.phase) * 1.31));
    [h, lever] = this.clear(h, lever, dt);
    const e = wrap(h - b.heading); if (Math.abs(e) > 50 * DEG && r.started) lever = Math.min(lever, q.bend); if (Math.abs(e) > 100 * DEG) lever = Math.min(lever, 0.6);
    this.steer(h, ff && Math.abs(e) < 40 * DEG ? ff : 0, v); c.motor = lever;
  }
  /** Hold a course; in a bend the wheel is already over before the course is off. */
  private steer(h: number, ff: number, v: number) { const b = this.r.boat; steerTo(b, h, b.spec.engine!.drive === 'shafts' ? 1.6 : 1); if (ff && v > 3) b.c.steer = clamp(b.c.steer * 0.8 + ff * 0.42, -1, 1); }

  /** A full circle for a penalty, to whichever side there is room for it; away from the marks first when there is none. */
  private spin(dt: number): boolean {
    const { r, race, q } = this, b = r.boat, co = race.course, R = q.circle * 0.6, [hx, hz] = bearingVec(b.heading), all = [co.pin, co.boat, ...co.marks]; if (!r.started && !this.spinning) return false;
    if (!this.spinning) {
      const free = (s: number) => { const x = b.x - hz * s * R, z = b.z + hx * s * R; return all.every((m) => Math.hypot(m.x - x, m.z - z) > R + b.spec.hull.beam + 8) && race.racers.every((o) => o === r || o.finish !== null || o.boat.stw < 2 || Math.hypot(o.boat.x - x, o.boat.z - z) > R + b.spec.hull.loa); };
      this.aside += dt; const first = this.rnd() < 0.5 ? -1 : 1, side = free(first) ? first : free(-first) ? -first : 0;
      if (side && b.stw > 1.5) this.spinning = side;
      else if (this.aside > 8 || r.leg >= co.legs.length) { const m = all.reduce((p, m) => (Math.hypot(m.x - b.x, m.z - b.z) < Math.hypot(p.x - b.x, p.z - b.z) ? m : p)); this.steer(vecBearing(b.x - m.x, b.z - m.z), 0, b.stw); b.c.motor = q.bend; return true; }
      else return false;
    }
    b.c.steer = this.spinning; b.c.motor = q.spin; this.hold = this.k.slow; return true;
  }
  /** Finished: away from the line and the marks, then stop. */
  private home(dt: number) {
    const b = this.r.boat, co = this.race.course; this.done += dt; const away = Math.sign(b.stw > 0 ? b.R[0] * co.ux + b.R[6] * co.uz : 1) || 1, side = Math.sign((b.x - (co.pin.x + co.boat.x) / 2) * co.rx + (b.z - (co.pin.z + co.boat.z) / 2) * co.rz) || 1;
    const h0 = vecBearing(co.ux * away + co.rx * side * 0.7, co.uz * away + co.rz * side * 0.7), [h] = this.clear(h0, 1, dt); this.steer(h, 0, b.stw); b.c.motor = this.done < 14 ? 0.35 : 0; if (this.done > 14 && b.stw < 1.5) b.c.steer = 0;
  }

  /** Others, marks, buoys and the ground, in that order of rank from last to first. */
  private clear(h: number, lever: number, dt: number): [number, number] {
    const { r, race } = this, b = r.boat, co = race.course, L = b.spec.hull.loa, B = b.spec.hull.beam, v = Math.max(1, b.stw), { look } = this.q;
    for (const o of race.racers) {
      if (o === r) continue; const p = o.boat, dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz), room = ((L + p.spec.hull.loa) * 0.42 + B + 2) * (o.penalty > 0 && race.t > 0 ? 1.5 : 1), vx = p.vx - b.vx, vz = p.vz - b.vz, w = Math.hypot(vx, vz); if (d > room * 2 + w * (look - 1) || d > 420) continue;
      const tc = clamp(-(dx * vx + dz * vz) / (w * w + 0.01), 0, look), miss = Math.hypot(dx + vx * tc, dz + vz * tc); if (miss > room) continue;
      const mine = giveWay(b, p).boat === b; if (!mine && d > room * 1.3 + w * look * 0.2) continue;
      const brg = wrap(vecBearing(dx, dz) - b.heading), [hx, hz] = bearingVec(b.heading), cross = hx * p.vz - hz * p.vx, astern = Math.abs(brg) > 100 * DEG; if (astern) continue;
      if (p.stw > 2 && Math.cos(p.heading - b.heading) > 0.6) {
        // Side by side or one behind the other: lean away a little, both of them, and let the one ahead go first when it gets narrow.
        const beam = Math.abs(brg) > 45 * DEG, near = d < room * 1.7; h = b.heading - (Math.sign(brg) || 1) * (near ? 20 : beam ? 7 : 12) * DEG; if (mine && near) lever = Math.min(lever, 0.62); break;
      }
      // Behind whoever crosses, past the free side of whoever is slower, to starboard of whoever comes the other way.
      const meet = p.stw > 1 && Math.cos(p.heading - b.heading) < -0.7, side = meet ? 1 : Math.abs(cross) > 2 ? -Math.sign(cross) : -(Math.sign(brg) || 1), hard = d < room * 1.4 + w * look * 0.17;
      h = b.heading + side * (hard ? 42 : 20) * DEG; if (hard && w > 3 && Math.abs(brg) < 0.6) lever = Math.min(lever, 0.35); break;
    }
    const now = r.started && r.leg < co.legs.length ? co.marks[co.legs[r.leg]] : null, was = this.around?.m;
    for (const m of [co.pin, co.boat, ...co.marks]) {
      const mine = m === now || m === was, dx = m.x - b.x, dz = m.z - b.z, [hx, hz] = bearingVec(h), on = dx * hx + dz * hz, lat = -dx * hz + dz * hx, room = B * 0.5 + (m === co.boat ? 7 : 4) + L * (mine ? 0.05 : 0.17); if (on < -L * 0.4 || on > (mine ? L + v * 2 : L * 1.5 + v * look * 0.5) || Math.abs(lat) > room) continue;
      h -= (lat > 0 ? 1 : -1) * Math.min(35 * DEG, Math.asin(clamp((room - Math.abs(lat) + 1.5) / Math.max(room, on), 0, 1)) + 4 * DEG); break;
    }
    const [hx, hz] = bearingVec(h); h -= buoyAhead(this.buoys, b.x, b.z, hx, hz, v * 6 + L, B + 4) * 18 * DEG;
    if (this.shoal(h, v * 5 + L * 2)) for (const a of [25, -25, 55, -55, 90, -90, 130, -130]) if (!this.shoal(h + a * DEG, v * 5 + L * 2)) { h += a * DEG; lever = Math.min(lever, 0.6); break; }
    // Aground or against something: back off.
    this.stuck = b.aground || (lever > 0.4 && Math.abs(b.stw) < 0.4 && race.t > 8) ? this.stuck + dt : Math.max(0, this.stuck - dt * 0.5); if (this.stuck > 3) { lever = -0.6; if (this.stuck > 9) this.stuck = 0; }
    return [h, lever];
  }
}
