import { describe, expect, it } from 'vitest';
import { BoatSim } from '../src/sim/boat.ts';
import { BOATS, BOAT_IDS, noUpgrades, type BoatId } from '../src/sim/boats.ts';
import { Router, type Run } from '../src/sim/fastest.ts';
import { DEG, vecBearing, wrap } from '../src/sim/math.ts';
import { steerTo } from '../src/sim/pilot.ts';
import { POLARS } from '../src/sim/polars.ts';
import { Race, buildCourse, newRacer, type Course, type CourseKind, type Mark } from '../src/sim/race.ts';
import { bestAngle, crew, kiteAt, measure, speedAt, unpack, type Polar } from '../src/sim/tank.ts';
import { Trainer } from '../src/sim/trainer.ts';
import { Env } from '../src/sim/weather.ts';
import { DepthMap, setRegion } from '../src/sim/world.ts';

setRegion('sweden'); const map = new DepthMap(0), GUN = 60;
const polar = (id: BoatId): Polar => { const t = POLARS[id]; if (t) return unpack(t, noUpgrades()); const g = measure(id, noUpgrades(), [3, 6.5, 10], 8, 2); let r = g.next(); while (!r.done) r = g.next(); return r.value; };
function setup(id: BoatId, course: CourseKind, match: boolean, seed: number) {
  const windFrom = (seed % 360) * DEG, cfg = { course, laps: 1, length: 1, countdown: GUN, match, entries: 2 }, c = buildCourse(BOATS[id], cfg, windFrom), env = () => new Env({ seed, region: 'sweden', weather: 'fair', windFrom, hour: 12, dayRate: 0 }, map), P = polar(id);
  return { cfg, c, env, P, router: new Router(env(), c, BOATS[id], P) };
}
const gap = (p: { x: number; z: number }, q: { x: number; z: number }, m: { x: number; z: number }) => { const dx = q.x - p.x, dz = q.z - p.z, f = Math.max(0, Math.min(1, ((m.x - p.x) * dx + (m.z - p.z) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(p.x + dx * f - m.x, p.z + dz * f - m.z); };
/** Every line and mark in order, marks on the proper side, nothing touched, no shallows. */
function check(id: BoatId, c: Course, run: Run, at: string) {
  const w = run.way, s = BOATS[id], up = (p: { x: number; z: number }) => (p.x - c.pin.x) * c.ux + (p.z - c.pin.z) * c.uz, beam = s.hull.beam / 2, last = c.legs.length + 1;
  expect(w[w.length - 1].gate, at).toBe(last + 1); expect(run.gates.length, at).toBe(last + 1);
  for (let i = 1; i < w.length; i++) {
    const p = w[i - 1], q = w[i]; expect(q.t, at).toBeGreaterThan(p.t); expect(q.gate - p.gate, at).toBeLessThanOrEqual(1); expect(q.gate, at).toBeGreaterThanOrEqual(p.gate);
    for (const m of [...c.marks.map((m) => ({ ...m, r: 1 })), { ...c.pin, r: 1 }, { ...c.boat, r: 3.3 }]) expect(gap(p, q, m), at).toBeGreaterThan(m.r + beam);
    for (let f = 0; f <= 1; f += 0.1) expect(map.heightAt(p.x + (q.x - p.x) * f, p.z + (q.z - p.z) * f), at).toBeLessThan(-(s.board.span - s.board.yTop));
    if (q.gate === p.gate) continue;
    if (p.gate > 0 && p.gate < last) { const m: Mark = c.marks[c.legs[p.gate - 1]], l = (o: { x: number; z: number }) => ((o.x - m.x) * m.oz - (o.z - m.z) * m.ox) * c.side; expect(l(p), at).toBeLessThanOrEqual(0); expect(l(q), at).toBeGreaterThan(0); }
    else expect(p.gate === last ? up(p) * up(q) : 0, at).toBeLessThanOrEqual(0.01);
  }
}

describe('trainer', () => {
  it.each(BOAT_IDS)('finds a way for a %s round every mark on the proper side, clear of marks and shallows, to the finish', (id) => {
    for (const [course, match, seed] of [['wl', false, 77], ['tri', true, 7996]] as const) { const { c, router } = setup(id, course, match, seed), run = router.search(router.line(GUN)); expect(run).not.toBeNull(); check(id, c, run!, `${course} ${seed}`); }
  }, 30000);

  it('keeps its way unless a clearly faster one turns up', () => {
    const { router } = setup('j70', 'wl', false, 77), run = router.search(router.line(GUN))!, i = run.way.findIndex((o) => o.gate === 1), p = run.way[i], q = run.way[i + 1], f = 0.5, from = { x: p.x + (q.x - p.x) * f, z: p.z + (q.z - p.z) * f, t: p.t + (q.t - p.t) * f, heading: vecBearing(q.x - p.x, q.z - p.z), tack: Math.sign(p.a), gate: 1 };
    const again = router.renew(from, run, true)!; expect(Math.abs(again.end - run.end)).toBeLessThan(run.end * 0.02);
    const turns = (r: Run) => r.way.filter((o) => o.turn && o.t > from.t + 1); expect(turns(again).length).toBeLessThanOrEqual(turns(run).length + 1);
  });

  it.each(BOAT_IDS)('has a sensible speed table for a %s', (id) => {
    const P = polar(id), near = BOATS[id].upTwa;
    for (const w of [4.2, 6.5, 9]) {
      const v = (a: number) => speedAt(P, a * DEG, w); for (let a = Math.max(45, near); a <= 175; a += 5) expect(v(a), `${w} m/s, ${a}°`).toBeGreaterThan(0.6);
      expect(bestAngle(P, true, w) / DEG).toBeGreaterThan(near - 12); expect(bestAngle(P, true, w) / DEG).toBeLessThan(near + 24); expect(Math.max(v(80), v(95), v(110)), `reach in ${w}`).toBeGreaterThan(v(45));
    }
  });

  it('measures a boat that has no table', () => {
    const g = measure('dragon', noUpgrades(), [5, 7], 6, 2); let r = g.next(); while (!r.done) r = g.next(); const P = r.value, T = polar('dragon');
    for (const a of [50, 90, 150]) expect(speedAt(P, a * DEG, 6) / speedAt(T, a * DEG, 6), `${a}°`).toBeGreaterThan(0.75);
  }, 20000);

  it('leads a boat round the course and tells where the time went', () => {
    const { cfg, c, env, P, router } = setup('laser', 'wl', false, 77), air = env(), b = new BoatSim('x', 'laser'), race = new Race(cfg, c), me = newRacer('x', 'X', b, true, false), T = new Trainer(race, me), dt = 1 / 120;
    race.racers.push(me); race.gunFired = true; T.polar = P; T.perfect = router.search(router.line(GUN)); air.setTime(GUN); const x = (c.pin.x + c.boat.x) / 2 - c.ux * 10, z = (c.pin.z + c.boat.z) / 2 - c.uz * 10;
    air.wind(x, z, b.wind); b.place(x, z, b.wind.from - 47 * DEG, 1.8); me.px = x; me.pz = z; let wind = b.wind.from, tack = 1, last = -99, want = b.heading, kite = false; const hand = { heel: 0, clock: 6 }, whys = new Set<string>();
    for (let i = 0; i < 700 / dt && me.finish === null; i++) {
      const t = GUN + i * dt; if (i % 2 === 0) { air.setTime(t); race.update(t - GUN); } wind += (wrap(b.wind.from - wind) * dt) / 12; const a = Math.abs(b.twa); if (a > 25 * DEG && a < 170 * DEG) tack = Math.sign(b.twa);
      if (i % 24 === 0) {
        if (!T.turning && (t - last > 6 || T.astray > 2)) { const r = router.renew(T.from(t, tack), T.run, true); last = t; if (r) T.accept(r); }
        const l = T.update(t, 0.2, wind, tack); if (l) { want = vecBearing(l.guide.aim.x - b.x, l.guide.aim.z - b.z); kite = kiteAt(P, l.angle, b.tws); if (l.why) whys.add(l.why); } crew(b, hand, 0.2, kite);
      }
      steerTo(b, want); b.step(dt, air); b.events.length = 0;
    }
    T.update(GUN + race.t, 0.2, wind, tack); expect(race.msgs.some((m) => /Rule 31/.test(m.text))).toBe(false); expect(me.finish).not.toBeNull();
    const l = T.splits(), sum = (k: 'took' | 'best') => l.reduce((n, q) => n + q[k], 0); expect(l.map((q) => q.name)).toEqual(['Start', ...c.legs.map((i) => c.marks[i].name), 'Finish']); expect(sum('took')).toBeCloseTo(me.finish!, 0); expect(sum('best')).toBeCloseTo(T.perfect!.end - GUN, 3);
    // A hand that follows the line is a little slower than perfect, but not by much.
    expect(sum('took') / sum('best')).toBeLessThan(1.2); expect(sum('took') / sum('best')).toBeGreaterThan(0.95); expect(whys.size).toBeGreaterThan(1);
  }, 30000);
});
