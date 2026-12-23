import { describe, expect, it } from 'vitest';
import { BoatSim } from '../src/sim/boat.ts';
import { BOATS, BOAT_IDS, type BoatId } from '../src/sim/boats.ts';
import { DEG, mulberry, vecBearing, wrap } from '../src/sim/math.ts';
import { steerTo } from '../src/sim/pilot.ts';
import { Race, buildCourse, newRacer, type CourseKind, type Mark } from '../src/sim/race.ts';
import { describe as words, plan, type Pt } from '../src/sim/route.ts';
import { Env } from '../src/sim/weather.ts';
import { DepthMap, setRegion } from '../src/sim/world.ts';

function setup(id: BoatId, course: CourseKind, match: boolean, windFrom: number, laps = 2) {
  const cfg = { course, laps, length: 1, countdown: 0, match, entries: 2 }, b = new BoatSim('x', id), race = new Race(cfg, buildCourse(b.spec, cfg, windFrom)), r = newRacer('x', 'X', b, true, false);
  race.racers.push(r); race.gunFired = true; return { race, r, b, c: race.course };
}
const gap = (p: Pt, q: Pt, m: Pt) => { const dx = q.x - p.x, dz = q.z - p.z, f = Math.max(0, Math.min(1, ((m.x - p.x) * dx + (m.z - p.z) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(p.x + dx * f - m.x, p.z + dz * f - m.z); };
/** Does this step complete the rounding, leaving the mark on the side `side` asks for? */
const rounds = (m: Mark, side: number, p: Pt, q: Pt) => { const a = (o: Pt) => (o.x - m.x) * m.ox + (o.z - m.z) * m.oz, l = (o: Pt) => ((o.x - m.x) * m.oz - (o.z - m.z) * m.ox) * side; return a(p) > 0 && a(q) > 0 && l(p) <= 0 && l(q) > 0; };

describe('race route', () => {
  it.each(BOAT_IDS)('leads a %s round every mark on the proper side and over the line between its ends', (id) => {
    const rnd = mulberry(4);
    for (const course of ['wl', 'tri'] as const) for (const match of [true, false]) for (let k = 0; k < 120; k++) {
      const { race, r, b, c } = setup(id, course, match, 1), up = (rnd() * 1.7 - 0.75) * c.leg, right = (rnd() - 0.5) * 1.4 * c.leg, beam = b.spec.hull.beam / 2;
      b.x = c.ux * up + c.rx * right; b.z = c.uz * up + c.rz * right; r.started = k % 5 > 0; if (r.started) r.leg = k % (c.legs.length + 1);
      const solid = [...c.marks.map((m) => ({ ...m, r: 1 + beam })), { ...c.pin, r: 1 + beam }, { ...c.boat, r: 3.3 + beam }]; if (solid.some((m) => Math.hypot(m.x - b.x, m.z - b.z) < 20 + m.r)) continue;
      const g = plan(race, r, 1 + (rnd() - 0.5) * 0.4, k % 2 ? 1 : -1), steps = g.path.slice(1).map((q, i) => [g.path[i], q] as const), at = `${course} ${match} ${k}`;
      for (const m of solid) for (const [p, q] of steps) if (q !== g.next) expect(gap(p, q, m), at).toBeGreaterThan(m.r);
      if (r.started && r.leg < c.legs.length) expect(steps.some(([p, q]) => rounds(c.marks[c.legs[r.leg]], c.side, p, q)), at).toBe(true);
      else expect(steps.some(([p, q]) => { const a = race.line(p.x, p.z), e = race.line(q.x, q.z), f = a.f + ((e.f - a.f) * a.up) / (a.up - e.up || 1); return a.up * e.up <= 0 && f > 0.05 && f < 0.95; }), at).toBe(true);
    }
  });

  it('tacks upwind and says so', () => {
    const { race, r, b, c } = setup('laser', 'wl', true, 0); r.started = true; b.x = 0; b.z = 0; const g = plan(race, r, 0, 1);
    expect(g.corners.length).toBeGreaterThan(0); expect(g.corners[0].kind).toBe('tack');
    for (const [i, q] of g.path.slice(1, 2 + g.corners.length).entries()) expect(Math.abs(wrap(vecBearing(q.x - g.path[i].x, q.z - g.path[i].z)))).toBeGreaterThan((BOATS.laser.upTwa - 1) * DEG);
    expect(words(g, b)).toMatch(/^Next is the windward mark, \d+ m away\. Leave it to starboard\. Tack in \d+ m\. Then the leeward mark\.$/);
    expect(words(g, b, true)).toMatch(/^You owe a penalty/); expect(c.legs.length).toBe(3);
  });

  it.each([['laser', 'wl', true], ['laser', 'tri', false], ['moth', 'wl', false]] as [BoatId, CourseKind, boolean][])('a %s that follows it finishes (%s, match %s)', (id, course, match) => {
    setRegion('sweden'); const map = new DepthMap(0), wf = 77 * DEG, env = new Env({ seed: 77, region: 'sweden', weather: 'fair', windFrom: wf, hour: 12, dayRate: 0 }, map), { race, r, b } = setup(id, course, match, wf, 1), s = race.slot(0, b.spec.hull.loa), dt = 1 / 120;
    env.wind(s.x, s.z, b.wind); b.place(s.x, s.z, s.heading, 2); Object.assign(b.c, { autoTrim: true, autoHike: true });
    let wind = b.wind.from, board = 1, want = s.heading;
    for (let i = 0; i < 700 / dt && r.finish === null; i++) {
      if (i % 2 === 0) { env.setTime(i * dt); race.update(i * dt); }
      wind += (wrap(b.wind.from - wind) * dt) / 12; const a = Math.abs(b.twa); if (a > b.spec.upTwa * 0.6 * DEG && a < 170 * DEG) board = Math.sign(b.twa);
      if (i % 24 === 0) { const g = plan(race, r, wind, board), rel = wrap(b.wind.from - vecBearing(g.aim.x - b.x, g.aim.z - b.z)), k = Math.abs(rel), lo = b.spec.upTwa * DEG, hi = b.spec.flight ? b.spec.downTwa * DEG : Math.PI; want = b.wind.from - (Math.sign(rel) || 1) * Math.min(hi, Math.max(lo, k)); }
      steerTo(b, want); b.step(dt, env); b.events.length = 0;
    }
    expect(race.msgs.some((m) => /Rule 31/.test(m.text))).toBe(false); expect(r.finish).not.toBeNull();
  });
});
