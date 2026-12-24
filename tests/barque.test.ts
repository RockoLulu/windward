import { describe, expect, it } from 'vitest';
import { roads, openWater } from '../src/sim/barque.ts';
import { BoatSim } from '../src/sim/boat.ts';
import { BOATS, derive } from '../src/sim/boats.ts';
import { DEG, KN, wrap } from '../src/sim/math.ts';
import { steerTo } from '../src/sim/pilot.ts';
import { Race, buildCourse, collide, newRacer } from '../src/sim/race.ts';
import { plan } from '../src/sim/route.ts';
import { Env } from '../src/sim/weather.ts';
import { DepthMap, HARBOURS, REGION_IDS, arena, setRegion, terrainHeight } from '../src/sim/world.ts';

const map = new DepthMap(0), DT = 1 / 120, S = BOATS.barque;
function sea(knots: number) {
  const env = new Env({ seed: 3, weather: 'fair', windFrom: 0, hour: 12, dayRate: 0 }, map);
  env.weatherAt = () => ({ wind: knots / KN, gust: 0, cloud: 0, rain: 0, vis: 1e4, storm: 0, swell: 0 }); env.gustAt = () => 0; return env;
}
const ship = (twa: number, v: number, reef = 0) => { const b = new BoatSim('t', 'barque'); Object.assign(b.c, { autoTrim: true, reef }); b.place(0, 0, -twa * DEG, v); return b; };
/** Sails until `each` returns true and gives the time, or -1. */
function sail(b: BoatSim, env: Env, secs: number, each: (t: number) => boolean | void) {
  for (let i = 0; i < secs / DT; i++) { if (i % 4 === 0) { env.setTime(env.t + 4 * DT); env.meanFrom = 0; } if (each(i * DT)) return i * DT; b.step(DT, env); b.x = b.z = 0; }
  return -1;
}
const steady = (kn: number, twa: number, reef = 0) => { const env = sea(kn), b = ship(twa, kn * 0.25, reef); let yaw = 0; sail(b, env, 170, (t) => { steerTo(b, wrap(b.wind.from - twa * DEG)); if (t > 130) yaw = Math.max(yaw, Math.abs(wrap(b.twa - twa * DEG))); }); return { b, env, kn: b.stw * KN, vmg: b.vmg * KN, heel: Math.abs(b.heel) / DEG, yaw: yaw / DEG }; };

describe('tall ship', () => {
  it('has the size of the real ones', () => {
    const d = derive('barque'); expect(d.mass).toBeGreaterThan(1.6e6); expect(d.mass).toBeLessThan(1.9e6);
    expect(-(S.board.yTop - S.board.span)).toBeCloseTo(5.2, 1); expect(S.hull.loa).toBe(81);
  });
  it('sails as fast as she should in 8, 16 and 25 knots, heels moderately and steers herself', () => {
    for (const [kn, twa, reef, lo, hi] of [[8, 90, 0, 4.5, 7], [16, 90, 0, 10, 14], [16, 178, 0, 6, 9], [25, 110, 0, 14, 17]]) {
      const r = steady(kn, twa, reef); expect(r.kn).toBeGreaterThan(lo); expect(r.kn).toBeLessThan(hi); expect(r.heel).toBeLessThan(23); expect(r.yaw).toBeLessThan(10); expect(Math.abs(r.b.rudder) / DEG).toBeLessThan(15);
    }
  });
  it('cannot point: best to windward around 60 degrees', () => { const a = steady(14, 62).vmg; expect(a).toBeGreaterThan(2.4); expect(steady(14, 44).vmg).toBeLessThan(a * 0.85); expect(steady(14, 34).vmg).toBeLessThan(1); });
  it('loses speed but stands up as sail is taken in', () => { const a = steady(25, 80), b = steady(25, 80, 3); expect(b.kn).toBeLessThan(a.kn); expect(b.heel).toBeLessThan(a.heel * 0.75); });
  it('tacks slowly in a breeze, misses stays in light air, and can always wear', () => {
    const go = (kn: number, steer: number) => { const { b, env } = steady(kn, 68); return sail(b, env, steer > 0 ? 240 : 420, () => { b.c.steer = steer; return b.twa < -40 * DEG && b.twa > -75 * DEG; }); };
    const t = go(14, 1); expect(t).toBeGreaterThan(50); expect(t).toBeLessThan(200);
    expect(go(4.5, 1)).toBe(-1); expect(go(12, -1)).toBeGreaterThan(60);
  });
  it('keeps her way and needs room to turn', () => {
    const env = sea(0.5), b = ship(90, 5); b.c.autoTrim = false; b.c.sheet = 1; expect(sail(b, env, 400, () => b.stw < 2.5)).toBeGreaterThan(100);
  });
  it('hardly moves in a chop that throws a small boat about', () => {
    const env = sea(14), a = ship(90, 5), b = new BoatSim('s', 'j70'); Object.assign(b.c, { autoTrim: true, autoHike: true }); b.place(0, 0, -90 * DEG, 3); let pa = 0, pb = 0;
    for (const [q, f] of [[a, (v: number) => { pa = Math.max(pa, v); }], [b, (v: number) => { pb = Math.max(pb, v); }]] as const) sail(q, env, 60, (t) => { steerTo(q, wrap(q.wind.from - 90 * DEG)); if (t > 20) f(Math.abs(q.wz)); });
    expect(pa).toBeLessThan(pb * 0.2);
  });
  it('pushes a small boat aside without noticing', () => {
    const a = ship(90, 4), b = new BoatSim('s', 'laser'); a.x = a.z = 0; b.place(38, 0, 0, 0); a.R[0] = 1; const vx = a.vx, vz = a.vz; let hit = false; for (let i = 0; i < 5; i++) hit = collide(a, b, true, true) || hit;
    expect(hit).toBe(true); expect(Math.hypot(a.x, a.z)).toBeLessThan(0.05); expect(Math.hypot(a.vx - vx, a.vz - vz)).toBeLessThan(0.05); expect(Math.hypot(b.x - 38, b.z)).toBeGreaterThan(0.2);
  });
  it('fits the network message, and her yards come across in it', () => {
    const { b, env } = steady(12, 80), p = b.pack(), q = ship(80, 3); expect(p.length).toBeLessThanOrEqual(40); expect(p.every(Number.isFinite)).toBe(true);
    for (let i = 0; i < 200; i++) q.mirror(p, 0, DT * 2, env); q.sails.forEach((s, i) => expect(s.beta).toBeCloseTo(b.sails[i].beta, 1));
  });
  it('gets a sensible way round the course from the race guide', () => {
    for (const course of ['wl', 'tri'] as const) for (const w of [0, 100, 230]) {
      const cfg = { course, laps: 1, length: 1, countdown: 120, match: course === 'wl', entries: 4 }, race = new Race(cfg, buildCourse(S, cfg, w * DEG)), c = race.course, b = ship(90, 4), me = newRacer('t', 't', b, true, false); race.racers.push(me);
      let from = race.slot(1, S.hull.loa) as { x: number; z: number };
      for (let leg = -1; leg <= c.legs.length; leg++) {
        me.started = leg >= 0; me.leg = Math.max(0, leg); const to = race.target(me); b.place(from.x, from.z, Math.atan2(to.x - from.x, -(to.z - from.z)), 4);
        const g = plan(race, me, w * DEG); let L = 0; for (let i = 1; i <= g.bend; i++) L += Math.hypot(g.path[i].x - g.path[i - 1].x, g.path[i].z - g.path[i - 1].z);
        expect(L, `${course} ${w} leg ${leg}`).toBeLessThan(Math.hypot(to.x - from.x, to.z - from.z) * 1.7 + 500); expect(g.corners.length, `${course} ${w} leg ${leg}`).toBeLessThanOrEqual(1); expect(g.path.every((o) => terrainHeight(o.x, o.z) < -7)).toBe(true); from = to;
      }
    }
  });
  it('races and lies at anchor in deep water in every region', () => {
    for (const id of REGION_IDS) {
      setRegion(id); const mid = arena(5.2, false);
      for (const h of HARBOURS) { const q = roads(h); expect(openWater(q.x, q.z, 7, 200), `${id} ${h.name}`).toBe(true); }
      for (let w = 0; w < 360; w += 30) { const c = buildCourse(S, { course: 'tri', laps: 1, length: 1, countdown: 120, match: false, entries: 6 }, w * DEG, mid.x, mid.z); for (const m of [c.pin, c.boat, ...c.marks]) expect(terrainHeight(m.x, m.z), `${id} ${w}`).toBeLessThan(-7); }
    }
    setRegion(REGION_IDS[0]);
  });
});
