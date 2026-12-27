import type { BoatSim } from './boat.ts';
import { DEG, KN, bearingVec, clamp, mulberry, vecBearing, wrap } from './math.ts';
import { steerTo } from './pilot.ts';
import { giveWay, runup, type Race, type Racer } from './race.ts';
import { buoyAhead } from './seamarks.ts';
import { SEAMARKS, terrainHeight } from './world.ts';

export type Skill = 'club' | 'national' | 'olympic';
export const SKILLS: Record<Skill, { name: string; lift: number; drag: number; shifts: number; start: number }> = {
  club: { name: 'Club', lift: 0.86, drag: 1.25, shifts: 99, start: 5 },
  national: { name: 'National', lift: 0.95, drag: 1.08, shifts: 8, start: 2 },
  olympic: { name: 'Olympic', lift: 1.02, drag: 0.98, shifts: 5, start: 0.6 },
};
export const AI_NAMES = ['Freja', 'Anders', 'Signe', 'Mikkel', 'Astrid', 'Jonas', 'Liv', 'Oskar'];

/** Wind in which a square-rigger can be tacked; in less she misses stays, in more the masts would suffer. */
const STAYS = (b: BoatSim) => b.tws > 5.5 && b.tws < 13;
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
  private stall = 0; private spun = 0; private rest = 0; private luffFirst = false;
  private prev = '';
  /** Missed or jumped the start: go back below the line. */
  private redo = false;
  constructor(r: Racer, race: Race, skill: Skill, seed: number) {
    this.r = r; this.race = race; this.k = SKILLS[skill];
    this.rnd = mulberry(seed);
    this.slotF = 0.2 + 0.6 * this.rnd();
    this.late = this.k.start * (0.4 + this.rnd()) + (r.boat.spec.flight ? 1 : 0);
    if (r.boat.spec.flight) this.tack = -1;
    Object.assign(r.boat.c, { autoTrim: true, autoHike: true });
    r.boat.mods = { ...r.boat.mods, lift: r.boat.mods.lift * this.k.lift, friction: r.boat.mods.friction * this.k.drag };
  }

  /** Course to steer for a point, beating or gybing when it cannot be laid directly. */
  private route(x: number, z: number): number {
    const b = this.r.boat, wf = b.wind.from;
    const brg = vecBearing(x - b.x, z - b.z), rel = wrap(wf - brg), a = Math.abs(rel);
    const up = (b.spec.upTwa + (b.tws < 3 ? 3 : 0) + clamp((b.tws - 9) * 0.8, 0, b.spec.square ? 2 : 6)) * DEG, dn = b.spec.downTwa * DEG;
    const co = this.race.course, mean = co.windFrom, fl = b.spec.flight;
    if (fl && this.sinceTack > 8 && (a < up || a > dn) && b.twa * this.tack > 0) {
      // At these speeds the edge of the race area, or a skerry, arrives quickly.
      const side = (b.x - co.marks[0].x) * co.rx + (b.z - co.marks[0].z) * co.rz;
      if ((Math.abs(side) > co.leg * 0.36 && side * this.tack < 0) || this.shoal(b.heading, 9)) this.flip();
    }
    if (b.spec.square && rel * this.tack > 0 && a < 105 * DEG) {
      // Ground to windward is hard to win back: keep some in hand while the mark is far, and pinch a little rather than miss it.
      if (a > up - 5 * DEG) return wf - this.tack * Math.max(Math.min(a, up), a - clamp((Math.hypot(x - b.x, z - b.z) - 300) / 600, 0, 1) * 7 * DEG);
    } else if (b.spec.square && b.twa * this.tack > 0 && a < 105 * DEG && !STAYS(b)) {
      // She will have to wear, which costs three to four lengths to leeward: stand on until the mark can be fetched from down there.
      const w = b.spec.hull.loa * 3.5, r = wrap(wf - vecBearing(x - b.x + Math.sin(wf) * w, z - b.z - Math.cos(wf) * w));
      if (r * this.tack > -(up + 2 * DEG)) return wf - this.tack * up;
    }
    if (a < up) {
      // Tack on the layline, or on a header worth taking.
      const lay = rel * this.tack < -(up - 1.5 * DEG);
      const header = wrap(wf - mean) * -this.tack * -1;
      const shift = header * 1 < -this.k.shifts * DEG && rel * this.tack < up * 0.5;
      if (this.sinceTack > (fl ? 20 : b.spec.square ? 90 : 14) && (lay || (shift && !b.spec.square && this.sinceTack > 30))) this.flip();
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
  /** Foilers start with a run: out on port until it is time to turn, then back at the line at full speed. */
  private stuck = 0; private brake = false; private wide = false; private near = 0;
  private runUp(T: number, px: number, pz: number): number {
    const b = this.r.boat, co = this.race.course, wf = b.wind.from, dx = px - b.x, dz = pz - b.z, d = Math.hypot(dx, dz);
    // Count on flying home when there is wind enough for it.
    const v = Math.max(2, b.stw, b.tws * KN > 8.5 && this.tack < 0 ? (b.spec.flight!.takeoff / KN) * 1.35 : 0), under = -this.race.line(b.x, b.z).up - b.spec.hull.loa * 0.5, low = under / runup(b.spec), far = (this.race.line(b.x, b.z).f - 0.5) * Math.hypot(co.boat.x - co.pin.x, co.boat.z - co.pin.z);
    if (this.tack < 0) {
      // The fleet turns together, outermost first, so nobody meets a boat still outward bound.
      const n = this.race.racers.length, turn = (b.spec.flight!.arm ? 34 : 27) + (this.race.racers.indexOf(this.r) - (n - 1) / 2) * 1.2;
      if (T < turn || d / v + 12 > T || far > co.leg * 0.35) this.flip();
      if (this.tack < 0) return wf + (low < 0.8 ? 105 : low > 1.2 ? 78 : 92) * DEG;
    }
    const rel = Math.max(b.spec.upTwa * DEG, wrap(wf - vecBearing(dx, dz)));
    const eta = rel < 1.3 ? under / (v * Math.cos(rel)) : d / v;
    const early = T - eta;
    // With time to spare, sail high of the slot and then along the line: that keeps the slot within reach.
    if (under < b.stw * 3 && early > 0.5) return wf - 92 * DEG;
    this.brake = early > 2.5 && !!b.spec.flight!.arm;
    return wf - Math.max(b.spec.upTwa * DEG, rel - clamp(early, 0, 6) * 6 * DEG);
  }
  /** A foiler off its foils gets nowhere: reach for speed until it flies, unless the wind is too light for it. */
  private takeOff(h: number, dt: number) {
    const b = this.r.boat, fl = b.spec.flight!, up = b.foiling > 0.9 && b.stw * KN > fl.takeoff * 1.1;
    this.boost = up ? 0 : this.boost + dt;
    if (up || b.tws * KN < 7 || this.boost > 35) { if (this.boost > 80) this.boost = 0; return h; }
    const a = wrap(b.wind.from - h), lo = (fl.arm ? 82 : 66) * DEG;
    return b.wind.from - (Math.sign(a) || 1) * clamp(Math.abs(a), lo, 108 * DEG);
  }
  private boost = 0;
  private readonly buoys = SEAMARKS.filter((m) => !m.roads);
  /** Too shallow for the keel or the foils within so many seconds on this heading? */
  private shoal(h: number, secs: number) {
    const b = this.r.boat, [x, z] = bearingVec(h), d = Math.max(6, b.stw) * secs + 20;
    return terrainHeight(b.x + x * d, b.z + z * d) > -b.spec.board.span - 4 || terrainHeight(b.x + x * d * 0.5, b.z + z * d * 0.5) > -b.spec.board.span - 4;
  }
  private flip() { this.tack = -this.tack; this.sinceTack = 0; }

  /** Tacking takes momentum: foot off for speed first, and give up on a tack that stalls. */
  private throughWind(h: number, dt: number) {
    const b = this.r.boat, cur = Math.sign(b.twa) || 1, d = wrap(b.wind.from - h);
    this.tackTimer -= dt;
    if (Math.sign(d) === cur || Math.abs(b.twa) + Math.abs(d) > Math.PI) {
      // Boats abreast that broke off for each other must not try again in step.
      if (this.tacking && b.spec.flight && Math.abs(b.twa) < 1) this.tackTimer = 2 + this.rnd() * 7;
      this.tacking = false; return h;
    }
    const foot = b.wind.from - cur * (b.spec.upTwa + 13) * DEG;
    if (!this.tacking) {
      if (b.stw > 0.84 * Math.sqrt(b.spec.hull.lwl) * Math.min(1, b.tws / 5) && this.tackTimer <= 0) { this.tacking = true; this.tackTimer = 8 + (b.spec.flight ? 6 : b.spec.hull.loa * 0.7); }
      else return foot;
    } else if (this.tackTimer <= 0) { this.tacking = false; this.tackTimer = 6; return foot; }
    return h;
  }
  private tacking = false; private tackTimer = 0;

  /** A square-rigger goes about only with good way on in a fair breeze. Otherwise she wears: round before the wind, the long way. */
  private stays(h: number, dt: number) {
    const b = this.r.boat, cur = Math.sign(b.twa) || 1, a = Math.abs(b.twa), d = wrap(b.wind.from - h);
    this.tackTimer -= dt;
    if (Math.sign(d) === cur || a + Math.abs(d) > Math.PI) { this.tacking = false; return h; }
    if (!this.tacking && b.stw > 3.4 && STAYS(b) && a < 90 * DEG && this.tackTimer <= 0) { this.tacking = true; this.tackTimer = 170; }
    if (this.tacking && this.tackTimer > 0) return h;
    if (this.tacking) { this.tacking = false; this.tackTimer = 240; }
    return b.wind.from - cur * (a + 70 * DEG);
  }
  /** Down to the line on the gun: yards aback to lose way, braced round again to gather it. */
  private shipStart(T: number) {
    const b = this.r.boat, under = -this.race.line(b.x, b.z).up - b.spec.hull.loa * 0.5, v = under / Math.max(1, T);
    return T > 3 && b.stw > Math.max(1.2, v * 1.06);
  }

  update(dt: number) {
    const b = this.r.boat, c = b.c, race = this.race, co = race.course, size = b.spec.hull.loa;
    this.sinceTack += dt; this.think -= dt;
    this.heelAvg += (Math.abs(b.heel) - this.heelAvg) * dt * 0.2;
    if (b.capsized) {
      c.autoTrim = false; c.sheet = 1; c.board = 0; c.kite = false; c.righting = true; c.heave = 1; c.steer = 0;
      return;
    }
    c.autoTrim = true; c.righting = false;
    const spd = Math.max(1, b.stw);

    if (this.r.finish !== null) {
      c.kite = false;
      if (this.sinceTack > 8 && this.shoal(b.heading, b.spec.flight ? 9 : 22)) this.flip();
      const h = b.wind.from - this.tack * 70 * DEG, [hx, hz] = bearingVec(h);
      steerTo(b, h - buoyAhead(this.buoys, b.x, b.z, hx, hz, spd * 8 + size, b.spec.hull.beam + 4) * 25 * DEG);
      // Left alone, a big foiler would be over the horizon in minutes.
      if (b.spec.flight?.arm) { c.autoTrim = false; c.sheet = clamp((b.stw - 1) * 0.2, 0.6, 1); }
      return;
    }
    if (this.r.penalty > 0 && race.t > 0) {
      c.kite = false;
      // Spin in clear water: bear away first, gybe, then carry the speed through the tack.
      const clear = [co.pin, co.boat, ...co.marks].every((m) => Math.hypot(m.x - b.x, m.z - b.z) > size * 2.5 + 6);
      this.rest -= dt;
      if (b.kiteUp < 0.1 && this.rest <= 0 && (clear || this.spinDir) && (this.spinDir || b.stw > 1)) {
        if (!this.spinDir) { this.spinDir = (this.luffFirst ? 1 : -1) * (Math.sign(b.twa) || -1); this.stall = this.spun = 0; }
        const s = Math.abs(this.r.spin); if (s > this.spun + 4 * DEG || s < this.spun - 60 * DEG) { this.spun = s; this.stall = 0; } else this.stall += dt;
        // Out of speed head to wind: sail on for a while, then begin with the tack instead.
        if (this.stall > 6) { this.spinDir = 0; this.rest = 12; this.luffFirst = !this.luffFirst; }
        else { c.steer = this.spinDir * (b.stw < -0.15 ? -0.7 : 0.7); return; }
      }
    } else { this.spinDir = 0; this.rest = 0; this.luffFirst = false; }

    // A Moth is tiny but fast, so it needs the turning room its speed asks for.
    const fl = b.spec.flight, loa = fl ? Math.max(size, spd * 0.8) : size;
    let tx: number, tz: number, run: number | null = null, ease = false, rounding = false;
    if (!this.r.started) {
      // Follow a "rabbit" that hits the line at full speed on the gun.
      const T = -race.t + this.late, lead = clamp(T, 0, 26);
      // Foilers keep their order from the first reach, so nobody has to cross at speed.
      const i = race.racers.indexOf(this.r), f = fl ? (i + 0.3 + this.slotF * 0.4) / race.racers.length : this.slotF, L = Math.hypot(co.boat.x - co.pin.x, co.boat.z - co.pin.z);
      const px = co.pin.x + co.rx * L * f, pz = co.pin.z + co.rz * L * f;
      const h = co.windFrom - b.spec.upTwa * DEG, [hx, hz] = bearingVec(h), v = Math.max(1.4, b.spec.hull.loa ** 0.5 * 0.85);
      const over = race.line(b.x, b.z).up;
      if (race.t > 0 && over > 0) this.redo = true;
      if (over < -loa * (fl ? 5 : 2)) this.redo = false;
      if (this.redo) { tx = px - co.ux * loa * (fl ? 9 : 4); tz = pz - co.uz * loa * (fl ? 9 : 4); }
      else if (T <= 0) {
        // Get under the line before heading up through it.
        const at = race.line(b.x, b.z).f, under = at < 0.04 || at > 0.96 ? -loa * 2 : loa;
        tx = px + co.ux * under; tz = pz + co.uz * under;
      }
      else if (b.spec.square) { tx = px + co.ux * loa * 3; tz = pz + co.uz * loa * 3; ease = this.shipStart(T); }
      else if (fl) { tx = px; tz = pz; this.brake = this.tack < 0 && T > (fl.arm ? 64 : 52); run = this.runUp(T, px, pz); ease = this.brake; }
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
      // Circling a mark it cannot turn inside of, a foiler sails off to try again with room.
      this.near = rounding || this.wide ? this.near + dt : 0;
      if (fl && this.near > 24) this.wide = true;
      if (this.wide && (!rounding && this.near > 36 || this.near > 60)) { this.wide = false; this.near = 0; }
      if (this.wide) { tx = m.x + px * loa * 9 - m.ox * loa * 7; tz = m.z + pz * loa * 9 - m.oz * loa * 7; rounding = false; }
      else if (along < loa * 0.5 || lat < 0 && along < loa * 3) { tx = m.x + px * off + m.ox * loa * 0.9; tz = m.z + pz * off + m.oz * loa * 0.9; }
      else { tx = m.x - px * loa * 5 + m.ox * loa * 1.2; tz = m.z - pz * loa * 5 + m.oz * loa * 1.2; }
    } else {
      const { up, f } = race.line(b.x, b.z), g = clamp(f, 0.25, 0.75);
      const L = Math.hypot(co.boat.x - co.pin.x, co.boat.z - co.pin.z);
      const past = up > 0 ? -loa : loa;
      tx = co.pin.x + co.rx * L * g + co.ux * past; tz = co.pin.z + co.rz * L * g + co.uz * past;
    }

    if (this.r.penalty > 0 && this.rest < -10) {
      // Still no room for the penalty turn: leave the marks behind first.
      const n = [co.pin, co.boat, ...co.marks].reduce((p, m) => (Math.hypot(m.x - b.x, m.z - b.z) < Math.hypot(p.x - b.x, p.z - b.z) ? m : p)), d = Math.hypot(b.x - n.x, b.z - n.z) || 1;
      tx = b.x + ((b.x - n.x) / d) * loa * 12; tz = b.z + ((b.z - n.z) / d) * loa * 12; rounding = false;
    }
    const legId = `${this.r.started}${this.r.leg}`;
    if (legId !== this.prev) { this.prev = legId; this.think = this.near = 0; this.wide = false; if (this.r.started && this.r.leg === 0) this.sinceTack = 5 + this.rnd() * 9; }
    if (this.think <= 0) { this.think = 0.25; if (run === null) this.heading = this.route(tx, tz); }
    let h = run ?? this.heading;
    if (fl && !rounding) h = this.takeOff(h, dt);

    // Keep clear when we are the give-way boat and a collision is on.
    for (const o of race.racers) {
      if (o === this.r) continue;
      const q = o.boat, dx = q.x - b.x, dz = q.z - b.z, dist = Math.hypot(dx, dz);
      const R = (size + q.spec.hull.loa) * 0.5;
      const vx = q.vx - b.vx, vz = q.vz - b.vz, fast = fl ? Math.hypot(vx, vz) : 0;
      if (dist > R * 7 + fast * 7) continue;
      const v2 = vx * vx + vz * vz + 0.01;
      const tc = clamp(-(dx * vx + dz * vz) / v2, 0, b.spec.square ? 50 : 12), miss = Math.hypot(dx + vx * tc, dz + vz * tc);
      if (miss > R * (fl ? 1.6 : 1.25)) continue;
      // Halfway through the fleet's turn a straight-line forecast means nothing.
      if (run !== null && b.twa * this.tack < 0 && dist > R * 1.5) continue;
      // Of two boats abreast the windward one tacks away first.
      if (fl && this.tacking && dx * co.ux + dz * co.uz < 0 && dist > R * 1.2) continue;
      const mine = giveWay(b, q).boat === b;
      if (!mine && dist > R * 1.6 + fast * 1.5) continue;
      const brg = wrap(vecBearing(dx, dz) - b.heading);
      const same = Math.sign(b.twa) === Math.sign(q.twa);
      if (fl && same && b.foiling < 0.5 && dist < R * 2.2) {
        // Two foilers wallowing side by side would stay there for good: the windward one stops, the other bears off and leaves.
        const sd = Math.sign(b.twa), lee = (dx * Math.cos(b.heading) + dz * Math.sin(b.heading)) * sd > 0;
        h = b.wind.from - sd * (lee ? 115 : 42) * DEG; ease = !lee;
        break;
      }
      // Duck behind crossing boats, otherwise turn away from them.
      const turn = !same && mine ? -Math.sign(wrap(b.wind.from - b.heading)) : -(Math.sign(brg) || 1);
      h = b.heading + turn * (dist < R * 2.5 + fast * 2 ? 45 : 25) * DEG;
      break;
    }
    // Give the line's ends and other marks room.
    if (!rounding) for (const m of [co.pin, co.boat, ...co.marks]) {
      const dx = m.x - b.x, dz = m.z - b.z, [hx, hz] = bearingVec(h);
      const along = dx * hx + dz * hz, lat = -dx * hz + dz * hx, room = size * 0.6 + b.spec.hull.beam + (m === co.boat ? 5 : 2);
      if (along < -loa * 0.5 || along > loa * 2.5 + 12 + (fl ? spd * 3 : 0) || Math.abs(lat) > room) continue;
      h += (lat > 0 ? -1 : 1) * (Math.abs(lat) < room * 0.5 ? 40 : 25) * DEG;
      break;
    }
    if (fl && this.shoal(h, 6)) for (const a of [30, -30, 65, -65, 110, -110]) if (!this.shoal(h + a * DEG, 6)) { h += a * DEG; break; }
    // Aground: turn for the nearest deep water, and take whatever tack gets there.
    this.stuck = fl && b.aground ? this.stuck + dt : Math.max(0, this.stuck - dt * 0.3);
    if (this.stuck > 3) {
      const e = 12, a = Math.PI / 3, down = vecBearing(terrainHeight(b.x - e, b.z) - terrainHeight(b.x + e, b.z), terrainHeight(b.x, b.z - e) - terrainHeight(b.x, b.z + e)), t = wrap(b.wind.from - down);
      this.tack = Math.sign(t) || 1;
      h = b.wind.from - this.tack * Math.max(a, Math.abs(t));
    } else h = b.spec.square ? this.stays(h, dt) : this.throughWind(h, dt);
    steerTo(b, h);
    if (ease) { c.autoTrim = false; c.sheet = 1; }

    // Sail plan.
    const twa = Math.abs(b.twa) / DEG, m = race.target(this.r), dm = Math.hypot(m.x - b.x, m.z - b.z);
    if (b.spec.kite) {
      const drop = spd * (b.spec.kite.hoist + 4) + loa;
      const want = this.r.started && !rounding && twa > 105 && b.tws < (b.spec.board.type === 'daggerboard' ? 9.5 : 12.5);
      if (!c.kite && want && !(this.r.penalty > 0 && race.t > 0) && dm > drop * 2.2) c.kite = true;
      if (c.kite && (twa < 82 || (dm < drop && this.r.leg < co.legs.length))) c.kite = false;
    }
    c.board = b.spec.board.type === 'daggerboard' && twa > 120 && !rounding ? 0.55 : 0;
    this.reefClock -= dt;
    if (b.spec.reefs && this.reefClock <= 0) {
      const over = this.heelAvg / DEG - b.spec.heelTarget;
      if (over > 1.5 && c.reef < b.spec.reefs) { c.reef++; this.reefClock = 25; }
      else if (over < -9 && twa < 100 && c.reef > 0 && !(b.spec.square && (twa < 50 || b.tws > 14))) { c.reef--; this.reefClock = 25; }
    }
    // Head-to-wind and stopped: ease, let her fall off on the favoured side.
    if (!b.spec.square && Math.abs(b.twa) < 32 * DEG && Math.abs(b.stw) < 0.5) { c.autoTrim = false; c.sheet = 0.55; }
  }
}
