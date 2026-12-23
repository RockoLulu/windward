import { DEG, bearingVec, clamp, mulberry, vecBearing, wrap } from './math.ts';
import { steerTo } from './pilot.ts';
import { giveWay, type Race, type Racer } from './race.ts';

export type Skill = 'club' | 'national' | 'olympic';
export const SKILLS: Record<Skill, { name: string; lift: number; drag: number; shifts: number; start: number }> = {
  club: { name: 'Club', lift: 0.86, drag: 1.25, shifts: 99, start: 5 },
  national: { name: 'National', lift: 0.95, drag: 1.08, shifts: 8, start: 2 },
  olympic: { name: 'Olympic', lift: 1.02, drag: 0.98, shifts: 5, start: 0.6 },
};
export const AI_NAMES = ['Freja', 'Anders', 'Signe', 'Mikkel', 'Astrid', 'Jonas', 'Liv', 'Oskar'];

/** AI skipper. It sails the same physics through the same controls as the player. */
export class Skipper {
  readonly r: Racer; readonly race: Race;
  private readonly k: (typeof SKILLS)[Skill];
  private readonly rnd: () => number;
  /** +1 starboard tack, -1 port. */
  private tack = 1;
  private sinceTack = 99;
  private think = 0;
  private heading = 0;
  private readonly slotF: number;
  private readonly late: number;
  private heelAvg = 0;
  private reefClock = 0;
  private spinDir = 0;
  /** Penalty turn: seconds without progress, furthest it got, wait before the next try, and which way to begin. */
  private stuck = 0; private spun = 0; private rest = 0; private luffFirst = false;
  private prev = '';
  /** Missed or jumped the start: go back below the line. */
  private redo = false;
  constructor(r: Racer, race: Race, skill: Skill, seed: number) {
    this.r = r; this.race = race; this.k = SKILLS[skill];
    this.rnd = mulberry(seed);
    this.slotF = 0.2 + 0.6 * this.rnd();
    this.late = this.k.start * (0.4 + this.rnd());
    Object.assign(r.boat.c, { autoTrim: true, autoHike: true });
    r.boat.mods = { ...r.boat.mods, lift: r.boat.mods.lift * this.k.lift, friction: r.boat.mods.friction * this.k.drag };
  }

  /** Course to steer for a point, beating or gybing when it cannot be laid directly. */
  private route(x: number, z: number): number {
    const b = this.r.boat, wf = b.wind.from;
    const brg = vecBearing(x - b.x, z - b.z), rel = wrap(wf - brg), a = Math.abs(rel);
    const up = (b.spec.upTwa + (b.tws < 3 ? 3 : 0) + clamp((b.tws - 9) * 0.8, 0, 6)) * DEG, dn = b.spec.downTwa * DEG;
    const mean = this.race.course.windFrom;
    if (a < up) {
      // Tack on the layline, or on a header worth taking.
      const lay = rel * this.tack < -(up - 1.5 * DEG);
      const header = wrap(wf - mean) * -this.tack * -1;
      const shift = header * 1 < -this.k.shifts * DEG && rel * this.tack < up * 0.5;
      if (this.sinceTack > 14 && (lay || (shift && this.sinceTack > 30))) this.flip();
      return wf - this.tack * up;
    }
    if (a > dn) {
      const g = Math.PI - dn, off = wrap(brg - (wf + Math.PI));
      // Gybe once the mark can be laid on the other board.
      if (this.sinceTack > 12 && off * this.tack > g - 2 * DEG) this.flip();
      return wf - this.tack * dn;
    }
    const want = rel > 0 ? 1 : -1;
    if (want !== this.tack && this.sinceTack > 5) this.flip();
    return brg;
  }
  private flip() { this.tack = -this.tack; this.sinceTack = 0; }

  /** Tacking takes momentum: foot off for speed first, and give up on a tack that stalls. */
  private throughWind(h: number, dt: number) {
    const b = this.r.boat, cur = Math.sign(b.twa) || 1, d = wrap(b.wind.from - h);
    this.tackTimer -= dt;
    if (Math.sign(d) === cur || Math.abs(b.twa) + Math.abs(d) > Math.PI) { this.tacking = false; return h; }
    const foot = b.wind.from - cur * (b.spec.upTwa + 13) * DEG;
    if (!this.tacking) {
      if (b.stw > 0.84 * Math.sqrt(b.spec.hull.lwl) * Math.min(1, b.tws / 5) && this.tackTimer <= 0) { this.tacking = true; this.tackTimer = 8 + b.spec.hull.loa * 0.7; }
      else return foot;
    } else if (this.tackTimer <= 0) { this.tacking = false; this.tackTimer = 6; return foot; }
    return h;
  }
  private tacking = false; private tackTimer = 0;

  update(dt: number) {
    const b = this.r.boat, c = b.c, race = this.race, co = race.course, loa = b.spec.hull.loa;
    this.sinceTack += dt; this.think -= dt;
    this.heelAvg += (Math.abs(b.heel) - this.heelAvg) * dt * 0.2;
    if (b.capsized) {
      c.autoTrim = false; c.sheet = 1; c.board = 0; c.kite = false; c.righting = true; c.steer = 0;
      return;
    }
    c.autoTrim = true; c.righting = false;
    const spd = Math.max(1, b.stw);

    if (this.r.finish !== null) {
      c.kite = false;
      steerTo(b, b.wind.from - this.tack * 70 * DEG);
      return;
    }
    if (this.r.penalty > 0 && race.t > 0) {
      c.kite = false;
      // Spin in clear water: bear away first, gybe, then carry the speed through the tack.
      const clear = [co.pin, co.boat, ...co.marks].every((m) => Math.hypot(m.x - b.x, m.z - b.z) > loa * 2.5 + 6);
      this.rest -= dt;
      if (b.kiteUp < 0.1 && this.rest <= 0 && (clear || this.spinDir) && (this.spinDir || b.stw > 1)) {
        if (!this.spinDir) { this.spinDir = (this.luffFirst ? 1 : -1) * (Math.sign(b.twa) || -1); this.stuck = this.spun = 0; }
        const s = Math.abs(this.r.spin); if (s > this.spun + 4 * DEG || s < this.spun - 60 * DEG) { this.spun = s; this.stuck = 0; } else this.stuck += dt;
        // Out of speed head to wind: sail on for a while, then begin with the tack instead.
        if (this.stuck > 6) { this.spinDir = 0; this.rest = 12; this.luffFirst = !this.luffFirst; }
        else { c.steer = this.spinDir * (b.stw < -0.15 ? -0.7 : 0.7); return; }
      }
    } else { this.spinDir = 0; this.rest = 0; this.luffFirst = false; }

    let tx: number, tz: number, ease = false, rounding = false;
    if (!this.r.started) {
      // Follow a "rabbit" that hits the line at full speed on the gun.
      const T = -race.t + this.late, lead = clamp(T, 0, 26);
      const f = this.slotF, L = Math.hypot(co.boat.x - co.pin.x, co.boat.z - co.pin.z);
      const px = co.pin.x + co.rx * L * f, pz = co.pin.z + co.rz * L * f;
      const h = co.windFrom - b.spec.upTwa * DEG, [hx, hz] = bearingVec(h), v = Math.max(1.4, b.spec.hull.loa ** 0.5 * 0.85);
      const over = race.line(b.x, b.z).up;
      if (race.t > 0 && over > 0) this.redo = true;
      if (over < -loa * 2) this.redo = false;
      if (this.redo) { tx = px - co.ux * loa * 4; tz = pz - co.uz * loa * 4; }
      else if (T <= 0) {
        // Get under the line before heading up through it.
        const at = race.line(b.x, b.z).f, under = at < 0.04 || at > 0.96 ? -loa * 2 : loa;
        tx = px + co.ux * under; tz = pz + co.uz * under;
      }
      else {
        tx = px - hx * (lead * v + loa * 0.6); tz = pz - hz * (lead * v + loa * 0.6);
        const ahead = (b.x - tx) * hx + (b.z - tz) * hz, d = Math.hypot(b.x - tx, b.z - tz);
        const lat = Math.abs((b.x - tx) * hz - (b.z - tz) * hx);
        if (d < loa * 2.2 || (ahead > 0 && lat < loa * 2.5 && T < 26)) { ease = ahead > -loa * 0.4 || T > 26; tx = b.x + hx * 30; tz = b.z + hz * 30; this.tack = 1; }
        if (over > -loa * 0.8 && T > 1) { tx = b.x - co.ux * 40 + hx * 5; tz = b.z - co.uz * 40 + hz * 5; ease = false; }
      }
    } else if (this.r.leg < co.legs.length) {
      const m = co.marks[co.legs[this.r.leg]];
      // Keep the mark on the required side: aim beside it, then beyond it.
      const s = co.side, px = -m.oz * s, pz = m.ox * s, off = b.spec.hull.beam + loa * 0.75 + 2;
      const along = (b.x - m.x) * m.ox + (b.z - m.z) * m.oz;
      const lat = (b.x - m.x) * px + (b.z - m.z) * pz;
      rounding = Math.hypot(b.x - m.x, b.z - m.z) < loa * 5;
      if (along < loa * 0.5 || lat < 0 && along < loa * 3) { tx = m.x + px * off + m.ox * loa * 0.9; tz = m.z + pz * off + m.oz * loa * 0.9; }
      else { tx = m.x - px * loa * 5 + m.ox * loa * 1.2; tz = m.z - pz * loa * 5 + m.oz * loa * 1.2; }
    } else {
      const { up, f } = race.line(b.x, b.z), g = clamp(f, 0.25, 0.75);
      const L = Math.hypot(co.boat.x - co.pin.x, co.boat.z - co.pin.z);
      const past = up > 0 ? -loa : loa;
      tx = co.pin.x + co.rx * L * g + co.ux * past; tz = co.pin.z + co.rz * L * g + co.uz * past;
    }

    const legId = `${this.r.started}${this.r.leg}`;
    if (legId !== this.prev) { this.prev = legId; this.think = 0; if (this.r.started && this.r.leg === 0) this.sinceTack = 5 + this.rnd() * 9; }
    if (this.think <= 0) { this.think = 0.25; this.heading = this.route(tx, tz); }
    let h = this.heading;

    // Keep clear when we are the give-way boat and a collision is on.
    for (const o of race.racers) {
      if (o === this.r) continue;
      const q = o.boat, dx = q.x - b.x, dz = q.z - b.z, dist = Math.hypot(dx, dz);
      const R = (loa + q.spec.hull.loa) * 0.5;
      if (dist > R * 7) continue;
      const vx = q.vx - b.vx, vz = q.vz - b.vz, v2 = vx * vx + vz * vz + 0.01;
      const tc = clamp(-(dx * vx + dz * vz) / v2, 0, 12), miss = Math.hypot(dx + vx * tc, dz + vz * tc);
      if (miss > R * 1.25) continue;
      const mine = giveWay(b, q).boat === b;
      if (!mine && dist > R * 1.6) continue;
      const brg = wrap(vecBearing(dx, dz) - b.heading);
      const same = Math.sign(b.twa) === Math.sign(q.twa);
      // Duck behind crossing boats, otherwise turn away from them.
      const turn = !same && mine ? -Math.sign(wrap(b.wind.from - b.heading)) : -(Math.sign(brg) || 1);
      h = b.heading + turn * (dist < R * 2.5 ? 45 : 25) * DEG;
      break;
    }
    // Give the line's ends and other marks room.
    if (!rounding) for (const m of [co.pin, co.boat, ...co.marks]) {
      const dx = m.x - b.x, dz = m.z - b.z, [hx, hz] = bearingVec(h);
      const along = dx * hx + dz * hz, lat = -dx * hz + dz * hx, room = loa * 0.6 + b.spec.hull.beam + (m === co.boat ? 5 : 2);
      if (along < -loa * 0.5 || along > loa * 2.5 + 12 || Math.abs(lat) > room) continue;
      h += (lat > 0 ? -1 : 1) * (Math.abs(lat) < room * 0.5 ? 40 : 25) * DEG;
      break;
    }
    h = this.throughWind(h, dt);
    steerTo(b, h);
    if (ease) { c.autoTrim = false; c.sheet = 1; }

    // Sail plan.
    const twa = Math.abs(b.twa) / DEG, m = race.target(this.r), dm = Math.hypot(m.x - b.x, m.z - b.z);
    if (b.spec.kite) {
      const drop = spd * (b.spec.kite.hoist + 4) + loa;
      const want = this.r.started && !rounding && twa > 105 && b.tws < (b.spec.board.type === 'daggerboard' ? 9.5 : 12.5);
      if (!c.kite && want && dm > drop * 2.2) c.kite = true;
      if (c.kite && (twa < 82 || (dm < drop && this.r.leg < co.legs.length))) c.kite = false;
    }
    c.board = b.spec.board.type === 'daggerboard' && twa > 120 && !rounding ? 0.55 : 0;
    this.reefClock -= dt;
    if (b.spec.reefs && this.reefClock <= 0) {
      const over = this.heelAvg / DEG - b.spec.heelTarget;
      if (over > 1.5 && c.reef < b.spec.reefs) { c.reef++; this.reefClock = 25; }
      else if (over < -9 && twa < 100 && c.reef > 0) { c.reef--; this.reefClock = 25; }
    }
    // Head-to-wind and stopped: ease, let her fall off on the favoured side.
    if (Math.abs(b.twa) < 32 * DEG && Math.abs(b.stw) < 0.5) { c.autoTrim = false; c.sheet = 0.55; }
  }
}
