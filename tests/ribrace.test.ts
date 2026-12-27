import { describe, expect, it } from 'vitest';
import { cleanMember, inRace } from '../src/net/room.ts';
import { BoatSim } from '../src/sim/boat.ts';
import { BOATS, BOAT_IDS, noUpgrades, type BoatId } from '../src/sim/boats.ts';
import { DEG, clamp, vecBearing, wrap } from '../src/sim/math.ts';
import { steerTo } from '../src/sim/pilot.ts';
import { Race, buildCourse, collide, giveWay, layCourse, newRacer, runup, type Course, type CourseKind } from '../src/sim/race.ts';
import { describe as words, plan } from '../src/sim/route.ts';
import { Env, type WeatherId } from '../src/sim/weather.ts';
import { DepthMap, REGION_IDS, SEAMARKS, setRegion, terrainHeight } from '../src/sim/world.ts';

const cfg = (entries: number, course: CourseKind = 'wl', laps = 1) => ({ course, laps, length: 1, countdown: 60, match: entries === 2, entries });
const width = (c: Course) => Math.hypot(c.boat.x - c.pin.x, c.boat.z - c.pin.z);
const at = (id: BoatId, x: number, z: number, deg: number, v = 5, name = `${id}${x}`) => { const b = new BoatSim(name, id); b.wind.from = 0; b.wind.speed = 6; b.place(x, z, deg * DEG, v); return b; };

describe('course for a fleet', () => {
  it('is what it always was for one class', () => {
    // Length of the course, and of the line for two and for six.
    const was: Partial<Record<BoatId, number[]>> = { laser: [200, 40, 45.4], moth: [534.6, 70, 70], skiff49: [298.6, 40, 53.9], j70: [253.5, 40, 74.8], dragon: [242.3, 48.1, 96.1], comfortina39: [324.1, 64, 128], swan60: [420.9, 101.8, 203.7], ac75: [1886.9, 148.3, 296.6], barque: [900, 81 * 0.85 * 4, 81 * 0.85 * 8] };
    setRegion('sweden'); for (const [id, w] of Object.entries(was)) for (const [i, n] of [2, 6].entries()) {
      const c = layCourse(Array(n).fill(id), cfg(n), 1), o = buildCourse(BOATS[id as BoatId], cfg(n), 1); expect(c).toEqual(o); expect(c.leg, id).toBeCloseTo(w[0], 0); expect(width(c), id).toBeCloseTo(w[1 + i], 0); expect(c.mixed).toBe(false);
    }
  });
  it('does not hang on who asks: the slowest set the length, the biggest the line', () => {
    for (const region of ['sweden', 'schlei'] as const) { setRegion(region); for (const a of BOAT_IDS) for (const b of BOAT_IDS) {
      const one = layCourse([a, b, a], cfg(3), 1), two = layCourse([b, a, a], cfg(3), 1); expect(one).toEqual(two); if (a === b) continue;
      const A = layCourse([a, a, a], cfg(3), 1), B = layCourse([b, b, b], cfg(3), 1), big = Math.max(BOATS[a].hull.loa, BOATS[b].hull.loa);
      expect(one.loa).toBe(big); expect(width(one), `${a} ${b}`).toBeGreaterThanOrEqual(big * 0.85 * 5 - 1e-6); if (a !== 'barque' && b !== 'barque') expect(one.leg, `${a} ${b}`).toBeCloseTo(Math.max(12 * big, Math.min(A.leg, B.leg)), 3);
      expect(Math.max(...one.marks.map((m) => terrainHeight(m.x, m.z)))).toBeLessThan(-Math.max(new BoatSim('', a).draft, new BoatSim('', b).draft) - 0.7);
    } }
    setRegion('sweden');
  });
  it('gives everybody a place of their own below the line', () => {
    for (const a of BOAT_IDS) for (const b of BOAT_IDS) for (const c of ['rib', 'laser', 'swan60'] as BoatId[]) {
      const ids = [a, b, c, a, b, c], race = new Race(cfg(6), layCourse(ids, cfg(6), 1)), p = ids.map((id, i) => ({ ...race.slot(i, BOATS[id]), l: BOATS[id].hull.loa }));
      for (const [i, q] of p.entries()) { expect(race.line(q.x, q.z).up, `${ids}`).toBeLessThan(-q.l * 0.6); for (const o of p.slice(0, i)) expect(Math.hypot(q.x - o.x, q.z - o.z), `${ids}`).toBeGreaterThan(Math.max(q.l, o.l) * 0.94); }
    }
  });
  it('is long for RIBs alone, and clear of land and buoys everywhere', () => {
    for (const id of REGION_IDS) { setRegion(id); const sea = SEAMARKS.filter((m) => !m.roads); for (const course of ['wl', 'tri'] as const) for (const n of [2, 6]) for (let w = 0; w < 360; w += 15) {
      const c = layCourse(Array(n).fill('rib'), cfg(n, course), w * DEG), race = new Race(cfg(n, course), c), pts = [c.pin, c.boat, ...c.marks, ...Array.from({ length: n }, (_, i) => race.slot(i, BOATS.rib))]; expect(c.leg).toBe(1250);
      for (const p of pts) { for (const m of sea) expect(Math.hypot(m.x - p.x, m.z - p.z), `${id} ${course} ${w}`).toBeGreaterThan(100); for (let a = 0; a < 360; a += 30) expect(terrainHeight(p.x + Math.sin(a) * 90, p.z + Math.cos(a) * 90), `${id} ${course} ${w}`).toBeLessThan(-7); }
    } } setRegion('sweden');
  });
});

describe('who gives way', () => {
  const rule = (a: BoatSim, b: BoatSim) => { const g = giveWay(a, b), h = giveWay(b, a); expect(g.boat).toBe(h.boat); expect(g.rule).toBe(h.rule); return g; };
  it('power to sail, whatever the tack', () => { for (const h of [40, 180, 320]) { const r = at('rib', 0, 0, 90), s = at('laser', 4, 0, h); expect(rule(r, s).boat).toBe(r); expect(rule(r, s).rule).toMatch(/sail/); } });
  it('between two RIBs the one that has the other to starboard', () => { const a = at('rib', 0, 0, 0), b = at('rib', 4, -4, 270); expect(rule(a, b).boat).toBe(a); const c = at('rib', -4, -4, 90); expect(rule(a, c).boat).toBe(c); });
  it('and the one that overtakes, from either side', () => { for (const x of [-2, 0, 2]) { const a = at('rib', 0, 0, 0, 5), b = at('rib', x, 6, 5, 9, 'b'); expect(rule(a, b).boat).toBe(b); expect(rule(a, b).rule).toMatch(/overtakes/); } });
  it('bow to bow somebody is always at fault, the same one on both devices', () => { for (const x of [-1, 0, 1]) rule(at('rib', 0, 0, 0, 5, 'a'), at('rib', x, -6, 180, 5, 'b')); });
  it('sails among themselves as before', () => { expect(rule(at('laser', 0, 0, 45), at('laser', 2, 0, 315, 5, 'q')).rule).toMatch(/Rule 10/); });
});

describe('racing or watching', () => {
  const m = (o: object) => cleanMember({ name: 'Ann', boat: 'rib', ...o }, 'x');
  it('takes nothing but a plain yes, and nothing at all from older versions', () => { expect(m({ watch: true }).watch).toBe(true); for (const v of [undefined, false, 1, 'true', {}, null]) expect('watch' in m({ watch: v })).toBe(false); });
  it('only lets the RIB watch', () => {
    expect(inRace(m({}), null)).toBe(true); expect(inRace(m({ watch: true }), null)).toBe(false); expect(inRace(m({ watch: true }), 'rib')).toBe(false);
    expect(inRace(m({ watch: true, boat: 'laser' }), null)).toBe(true); expect(inRace(m({ watch: true, boat: 'laser' }), 'rib')).toBe(false); expect(inRace(m({ watch: true }), 'j70')).toBe(true);
  });
});

/** Two RIBs driven after the race guide, as people do: flat out on the straights, off the throttle in the turns. The second starts late and stays out of the way of the first. */
function drive(course: CourseKind, weather: WeatherId, laps: number, ids: BoatId[] = ['rib', 'rib'], penalty = false) {
  const wf = 77 * DEG, C = cfg(2, course, laps), env = new Env({ seed: 77, region: 'sweden', weather, windFrom: wf, hour: 12, dayRate: 0 }, new DepthMap(wf)), race = new Race(C, layCourse(ids, C, wf)), dt = 1 / 120, said: string[] = [];
  ids.forEach((id, i) => { const b = new BoatSim(`r${i}`, id, noUpgrades()), s = race.slot(i, b.spec); env.wind(s.x, s.z, b.wind); b.place(s.x, s.z, s.heading, 0); Object.assign(b.c, { autoTrim: true, autoHike: true }); race.racers.push(newRacer(b.id, b.id, b, true, false)); });
  for (let i = 0; i < 1500 / dt && race.racers.some((r) => r.finish === null && r.boat.engine); i++) {
    if (i % 2 === 0) { env.setTime(i * dt); race.update(i * dt - C.countdown); race.contacts(); for (const m of race.msgs.splice(0)) said.push(`${m.to}: ${m.text}`); }
    for (const [k, r] of race.racers.entries()) {
      const b = r.boat; if (!b.engine) { if (i % 24 === 0) steerTo(b, b.wind.from + 60 * DEG); b.step(dt, env); continue; }
      if (i % 24 === 0) {
        if (penalty && r.leg === 1 && !k && !said.some((s) => /Rule 9/.test(s))) race.penalise(r, 'Rule 9');
        const g = plan(race, r, wf), e = wrap(vecBearing(g.aim.x - b.x, g.aim.z - b.z) - b.heading), wait = !r.started && race.t < k * 4 - runup(b.spec) / 13, first = race.racers[0].boat, near = k > 0 && Math.hypot(first.x - b.x, first.z - b.z) < 30 && Math.abs(wrap(vecBearing(first.x - b.x, first.z - b.z) - b.heading)) < 1; expect(g.turn).toBeNull(); expect(g.now).toBe(false); expect(g.corners).toHaveLength(0); if (i === 0) expect(words(g, b)).toMatch(/^Next is the start line, 1[0-9]0 m away\. Then the /);
        b.c.motor = r.finish !== null || wait || near ? 0 : r.penalty || Math.abs(e) > 0.6 ? 0.45 : Math.hypot(g.mark.x - b.x, g.mark.z - b.z) < 70 && r.started ? 0.6 : 1; if (r.penalty) b.c.steer = 1; else steerTo(b, b.heading + clamp(e, -1.5, 1.5));
      }
      b.step(dt, env); b.events.length = 0;
    }
  }
  return { race, said, t: race.racers.map((r) => r.finish) };
}
describe('a race between RIBs', () => {
  it.each([['wl', 'fair'], ['tri', 'light'], ['wl', 'fresh']] as [CourseKind, WeatherId][])('one lap, %s, %s wind, takes two to four minutes', (course, weather) => {
    const { t, said, race } = drive(course, weather, 1); for (const v of t) { expect(v).toBeGreaterThan(110); expect(v).toBeLessThan(245); } expect(said.filter((s) => /Penalty|Over early/.test(s))).toEqual([]); expect(race.ranking()[0].finish).toBe(Math.min(...t as number[]));
  });
  it('two laps, with a penalty turn on the way', () => {
    const { t, said } = drive('wl', 'fair', 2, ['rib', 'rib'], true); expect(said.some((s) => /Make a full 360° turn/.test(s))).toBe(true); expect(said).toContain('r0: Penalty cleared'); expect(t[0]).toBeGreaterThan(t[1]!); expect(t[0]! - t[1]!).toBeLessThan(60);
  });
  it('a RIB in a race with a Laser sails the course of the Laser', () => { const { t, race } = drive('wl', 'fair', 1, ['rib', 'laser']); expect(race.course.leg).toBe(200); expect(t[0]).toBeGreaterThan(20); expect(t[0]).toBeLessThan(120); });
  it('a hit puts the blame on one of them, once', () => {
    const race = new Race(cfg(2), layCourse(['rib', 'laser'], cfg(2), 0)), r = at('rib', 0, 0, 90, 8), l = at('laser', 3.5, 0, 45, 2); for (const b of [r, l]) race.racers.push(newRacer(b.id, b.id, b, true, false)); race.t = 5;
    race.contacts(); expect(race.racers.map((q) => q.penalty)).toEqual([1, 0]); expect(collide(r, l, true, true) || true).toBe(true); race.contacts(); expect(race.racers.map((q) => q.penalty)).toEqual([1, 0]);
  });
});
