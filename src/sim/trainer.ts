import { txt } from '../ui/lang.ts';
import type { BoatSim } from './boat.ts';
import type { From, Run, Stop, Why } from './fastest.ts';
import { DEG, KN, bearingVec, clamp, vecBearing, wrap } from './math.ts';
import type { Race, Racer } from './race.ts';
import { plan, turnRoom, type Guide, type Pt } from './route.ts';
import { GYBE, bestAngle, slowness, speedAt, type Polar } from './tank.ts';

/** What the trainer has to say right now. The way itself has the form of the race guide, so chart and marks show it the same way. */
export interface Lesson {
  guide: Guide;
  /** Seconds lost against the perfect run so far; null before the start. */
  lost: number | null;
  /** Speed and angle off the wind the boat could have now. */
  speed: number; angle: number;
  /** What the next turn is for, or what speaks for staying on this board. */
  why: string;
}
/** One leg of the race: the perfect time for it and the time it took. */
export interface Split { name: string; best: number; took: number }

const TURN: Record<Why, string> = { 'shift right': txt('the wind shifts right'), 'shift left': txt('the wind shifts left'), 'wind right': txt('more wind on the right'), 'wind left': txt('more wind on the left'), reach: txt('then straight to it'), closer: txt('that way is shorter') };
const STAY: Partial<Record<Why, string>> = { 'shift right': txt('stay: the wind has shifted right'), 'shift left': txt('stay: the wind has shifted left'), 'wind right': txt('stay right: more wind there'), 'wind left': txt('stay left: more wind there') };

/** Holds the boat against the perfect run: where she is on it, what comes next, and how much time has gone. */
export class Trainer {
  readonly race: Race; readonly me: Racer; polar: Polar | null = null;
  /** The best anyone could have done from the gun, and the best that can still be done from here. */
  perfect: Run | null = null; run: Run | null = null;
  /** When the lines and marks were passed, on the game's clock. */
  readonly passed: number[] = [];
  private seg = 1; private lost: number | null = null; private off = 0;
  /** Side the boat is turning to, and for how long: until she is there nothing is worked out anew. */
  private to = 0; private since = 0; private slip = 0; private stuck = false; private held: Lesson | null = null;
  constructor(race: Race, me: Racer) { this.race = race; this.me = me; }
  /** Game time of the gun. */
  get gun() { return this.race.cfg.countdown; }
  get gate() { return this.me.started ? this.me.leg + 1 : 0; }
  /** Take over a new way. Reasons already given stay as they are, or the words would change with every look at the wind. */
  accept(run: Run) {
    const w = run.way, old = this.run?.way ?? []; if (this.said && this.said.gate === w[0].gate && this.said.a * w[0].a > 0) w[0].why = this.said.why;
    for (const o of w) if (o.turn) o.why = old.find((q) => q.turn === o.turn && q.gate === o.gate && Math.hypot(q.x - o.x, q.z - o.z) < this.race.course.leg * 0.12)?.why ?? o.why;
    this.run = run; this.seg = 1; this.off = 0; this.done = false;
  }
  private said: Stop | null = null;
  /** The boat as the search wants it. */
  from(t: number, tack: number): From { const b = this.me.boat; return { x: b.x, z: b.z, t, heading: b.heading, tack, gate: this.gate, way: clamp(b.stw / (this.polar ? speedAt(this.polar, 60 * DEG, b.wind.speed) * 0.7 : 1), 0, 1) }; }
  get turning() { return this.to !== 0; }
  /** A turn was made: until the way has been looked at again from here, the old one would call her straight back. */
  private done = false;
  /** Seconds the boat has been too far from the way to join it again just like that. */
  get astray() { return this.done ? 99 : this.off; }

  /** Point on the way closest to the boat. Only looks a little ahead, as the way may cross itself. */
  private find(way: Stop[], b: BoatSim) {
    let best = Infinity, k = -1, f = 0; const g = this.gate;
    for (let i = Math.max(1, this.seg - 1); i < way.length; i++) {
      const p = way[i - 1], q = way[i]; if (p.gate < g) continue; if (p.gate > g || (k >= 0 && i > this.seg + 6)) break;
      const dx = q.x - p.x, dz = q.z - p.z, u = clamp(((b.x - p.x) * dx + (b.z - p.z) * dz) / (dx * dx + dz * dz || 1), 0, 1), d = Math.hypot(p.x + dx * u - b.x, p.z + dz * u - b.z); if (d < best - 0.01) { best = d; k = i; f = u; }
    }
    return k < 0 ? null : { k, f, d: best };
  }

  update(t: number, dt: number, wind: number, tack: number): Lesson | null {
    const race = this.race, me = this.me, b = me.boat, s = b.spec, P = this.polar; if (me.finish !== null) { this.passed[this.gate] ??= this.gun + me.finish; return null; }
    if (this.gate > 0) this.passed[this.gate - 1] ??= t;
    if (this.to && this.held) {
      this.slip = 0; const slow = slowness(s.hull.loa) ** 2;
      this.since += dt; if (this.since > 14 * slow || (this.since > 4 * slow && b.stw < 0.5) || (tack === this.to && Math.abs(b.twa) > s.upTwa * 0.75 * DEG && (this.held.angle < GYBE || this.since > 5))) { this.to = 0; this.done = true; }
      else { const [x, z] = bearingVec(b.wind.from - this.to * this.held.angle), d = Math.max(10, s.hull.loa * 2); this.held.guide = { ...this.held.guide, aim: { x: b.x + x * d, z: b.z + z * d } }; return this.held; }
    }
    const start = this.gate === 0 && (t < this.gun || !this.run), run = start ? this.perfect : this.run ?? this.perfect; if (!run || !P) return null;
    // In open water look well ahead, so that the course stays steady; around a mark follow the bend.
    const way = run.way, tight = turnRoom(s) * 4, close = [me.leg - 1, me.leg].some((i) => { const m = me.started ? race.course.marks[race.course.legs[i]] : null; return !!m && Math.hypot(m.x - b.x, m.z - b.z) < tight; }), ahead = Math.max(s.hull.loa * 1.5, 8, Math.abs(b.stw) * 2.5) * (close ? 1 : 3); let g: Guide, here = 0, late = 0;
    if (start) {
      // To the best place on the line first, then off along the perfect way.
      g = plan(race, me, wind, tack, way[0]); const n = g.path.length - 1, cut = Math.min(g.bend, n); g.path = [...g.path.slice(0, cut), ...way]; g.bend = Math.min(cut, g.path.length - 1); g.corners = g.corners.filter((c) => g.path.indexOf(c) >= 0);
    } else {
      const at = this.find(way, b); if (!at) return null; const { k, f } = at, p = way[k - 1], q = way[k]; this.seg = k; here = k; late = t - (p.t + (q.t - p.t) * f);
      // Join the way a little further on. The point itself counts only while it lies within reach.
      const L = Math.hypot(q.x - p.x, q.z - p.z); let i = k, left = L * (1 - f), aim: Pt = q; const path: Pt[] = [{ x: b.x, z: b.z }], reach = ahead + at.d * 1.2;
      if (left > reach) aim = { x: q.x - ((q.x - p.x) / L) * (left - reach), z: q.z - ((q.z - p.z) / L) * (left - reach) };
      else while (i < way.length - 1 && !way[i].turn && way[i].gate === p.gate) { const o = way[i], e = way[i + 1], l = Math.hypot(e.x - o.x, e.z - o.z); if (left + l > reach) { const u = (reach - left) / l; aim = { x: o.x + (e.x - o.x) * u, z: o.z + (e.z - o.z) * u }; i++; break; } left += l; i++; aim = e; }
      if (aim !== way[i]) path.push(aim); const from = path.length; path.push(...way.slice(i));
      const c = race.course, side = c.side > 0 ? 'port' as const : 'starboard' as const, stop = (n: number) => (n < c.legs.length ? c.marks[c.legs[n]] : race.target({ ...me, started: true, leg: c.legs.length })), n = me.started ? me.leg : -1, bend = way.findIndex((o) => o.gate > this.gate), end = n >= c.legs.length;
      const turn = way.findIndex((o, j) => j >= k && !!o.turn), near = turn >= 0 && turn < bend ? way.slice(k, turn).reduce((a, o, j) => ({ d: a.d + Math.hypot(way[k + j + 1].x - o.x, way[k + j + 1].z - o.z), t: 0 }), { d: L * (1 - f), t: 0 }).d : -1;
      const want = Math.sign(way[i > k ? i - 1 : k - 1].a) || 1, wrong = want !== tack && Math.abs(way[k - 1].a) < 168 * DEG && !(near >= 0 && near > ahead / (close ? 1 : 3)), kind = near >= 0 ? way[turn].turn! : Math.abs(way[k - 1].a) + Math.abs(b.twa) < Math.PI ? 'tack' as const : 'gybe' as const, now = wrong || (near >= 0 && near < Math.abs(b.stw) * (1.6 + s.hull.loa * 0.03) + s.hull.loa * 0.3);
      g = { path, bend: Math.max(1, from + bend - i), aim, dist: near >= 0 ? near : Math.hypot(aim.x - b.x, aim.z - b.z), mark: n < 0 ? race.target(me) : stop(n), next: end ? null : stop(n + 1), leave: n < 0 || end ? null : side, then: n + 1 < c.legs.length ? side : null, turn: near >= 0 || wrong ? kind : null, now, corners: way.slice(k, bend < 0 ? undefined : bend).flatMap((o) => (o.turn ? [{ x: o.x, z: o.z, kind: o.turn }] : [])) };
      const far = at.d > Math.max(s.hull.loa * 2.5, race.course.leg * 0.035) || wrong; this.off = far ? this.off + dt : Math.max(0, this.off - dt * 2);
    }
    // All angles in here are those of the track. What the compass and the dial show differs by the leeway.
    const drift = b.sog > 1.5 && Math.abs(b.twa) > s.upTwa * 0.75 * DEG ? clamp(wrap(b.course - b.heading), -12 * DEG, 12 * DEG) : 0, slip = this.slip += (drift - this.slip) * Math.min(1, dt / 4);
    // A course that is too high or, for a boat that has to gybe her way down, too low is turned to the best angle.
    const w = b.wind.speed, U = bestAngle(P, true, w), D = bestAngle(P, false, w); let h = vecBearing(g.aim.x - b.x, g.aim.z - b.z); const rel = wrap(b.wind.from - h), a = Math.abs(rel), side = g.now && !start ? -tack : Math.abs(rel) < 25 * DEG || a > 155 * DEG ? tack : Math.sign(rel) || 1;
    let angle = a < U - 2 * DEG ? U : a > D + 6 * DEG && speedAt(P, a, w) * Math.cos(a) > speedAt(P, D, w) * Math.cos(D) * 0.97 ? D : a;
    // Stopped in the wind: first fall off on the side the bow is already on.
    const irons = this.stuck = Math.abs(b.twa) < 35 * DEG && b.stw < 0.8 || this.stuck && b.stw < speedAt(P, U, w) * 0.6 && Math.abs(b.twa) < 100 * DEG;
    // Off the foils nothing is fast: first across the wind until she lifts.
    const fl = s.flight, drop = !!fl && b.foiling < 0.5 && b.capsized === false && speedAt(P, 95 * DEG, w) > (fl.takeoff / KN) * 1.05; if (drop) angle = clamp(angle, (fl!.arm ? 82 : 66) * DEG, 108 * DEG);
    if (irons) angle = 70 * DEG; if (irons || this.done) g.now = false;
    // Out of a turn she first settles beside the wind, whatever bend the way takes then.
    if (g.now && !start && g.turn) { this.to = side; this.since = 0; angle = g.turn === 'tack' ? Math.max(U, Math.min(angle, 70 * DEG)) : Math.max(angle, GYBE); }
    if (irons || angle !== a || slip) { h = -slip + (angle === a ? h : b.wind.from - (irons ? Math.sign(b.twa) || 1 : side) * angle); const [x, z] = bearingVec(h), d = Math.max(ahead, 10); g.aim = { x: b.x + x * d, z: b.z + z * d }; }
    if (!start && this.perfect) { const now = run.end + late - this.perfect.end; this.lost = this.lost === null ? now : this.lost + (now - this.lost) * Math.min(1, dt / 1.5); }
    const next = start ? undefined : way.slice(here).find((o) => o.turn && o.gate === this.gate), board = start ? way[0] : [...way.slice(0, here)].reverse().find((o) => o.why), soon = g.turn && (g.now || g.dist < Math.max(1.5, Math.abs(b.stw)) * 14);
    this.said = board ?? null; return this.held = { guide: g, lost: start ? null : this.lost, speed: speedAt(P, angle, w), angle: Math.abs(wrap(b.wind.from - vecBearing(g.aim.x - b.x, g.aim.z - b.z))), why: irons ? txt('fall off to get going again') : drop ? txt('across the wind to lift off') : start ? '' : soon ? (next?.why ? TURN[next.why] : txt('back to the best way')) : board?.why && board.gate === this.gate ? STAY[board.why] ?? '' : '' };
  }

  /** Perfect and sailed time of every leg completed. */
  splits(): Split[] {
    const c = this.race.course, P = this.perfect; if (!P) return []; let a = this.gun, b = this.gun;
    return P.gates.flatMap((best, i) => { const took = this.passed[i]; if (took === undefined) return []; const s = { name: i === 0 ? txt('Start') : i <= c.legs.length ? c.marks[c.legs[i - 1]].name : txt('Finish'), best: best - a, took: took - b }; a = best; b = took; return [s]; });
  }
}
