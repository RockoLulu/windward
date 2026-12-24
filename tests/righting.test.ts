import { describe, expect, it } from 'vitest';
import { Company } from '../src/game/company.ts';
import { apply, encode } from '../src/game/stations.ts';
import { BoatSim, newControls } from '../src/sim/boat.ts';
import { BOATS, type BoatId } from '../src/sim/boats.ts';
import { DEG } from '../src/sim/math.ts';
import { STEP, STEP_IN, over } from '../src/sim/righting.ts';
import { Env } from '../src/sim/weather.ts';
import { DepthMap } from '../src/sim/world.ts';

const DT = 1 / 120, map = new DepthMap(0);
const sea = (ms: number, seed = 3) => { const env = new Env({ seed, weather: 'fair', windFrom: 0, hour: 12, dayRate: 0 }, map); env.weatherAt = () => ({ wind: ms, gust: 0, cloud: 0, rain: 0, vis: 1e4, storm: 0, swell: 0 }); env.gustAt = () => 0; return env; };
/** A boat thrown over to this heel, beam on to the wind and drifting. */
function thrown(id: BoatId, heel: number, twa = 90) {
  const b = new BoatSim('t', id); b.place(0, 0, -twa * DEG, 0); const h = (heel * DEG) / 2, y = b.qy, w = b.qw;
  b.qx = Math.sin(h) * w; b.qz = -Math.sin(h) * y; b.qy = Math.cos(h) * y; b.qw = Math.cos(h) * w; return b;
}
function run(b: BoatSim, env: Env, secs: number, each: (t: number) => void) { for (let i = 0; i < secs / DT; i++) { if (i % 2 === 0) { env.setTime(env.t + 2 * DT); env.meanFrom = 0; } each(i * DT); b.step(DT, env); b.x = b.z = 0; } }
/** What the large button does, tapped twice a second by somebody who does not think about it. Gives the seconds until everybody is back aboard, and until she goes over again. */
function tap(b: BoatSim, env: Env, secs = 70) {
  let up = Infinity, again = Infinity, was = false;
  run(b, env, secs, (t) => {
    if (t - up > 20) return; if (was && !b.capsized) up = Math.min(up, t); if (up < t && b.capsized) again = Math.min(again, t - up); was = b.capsized;
    if (!b.capsized || Math.round(t / DT) % 60) return; const c = b.c;
    if (!c.autoTrim && c.sheet < 0.8) c.sheet = 1; else if (c.board > 0.1) c.board = 0; else if (!c.righting) c.righting = true; else if (b.climb === 1) c.heave = over(b) < STEP ? STEP_IN : 1;
  });
  return { up, again };
}

describe('righting a dinghy', () => {
  const cases = (['laser', 'moth', 'skiff49'] as BoatId[]).flatMap((id) => [5, 10, 16].map((w) => [id, w] as const));
  it.each(cases)('%s comes up in %i m/s by tapping alone, from either side and from upside down, and stays up', (id, wind) => {
    for (const heel of [93, -93, 177, -177]) {
      const b = thrown(id, heel); Object.assign(b.c, { sheet: 0.2, board: BOATS[id].board.travel ? 1 : 0 }); b.board = b.c.board;
      const r = tap(b, sea(wind)), side = Math.abs(heel) < 100;
      expect(r.up, `${heel}`).toBeGreaterThan(8); expect(r.up, `${heel}`).toBeLessThan(side ? 25 : 45); expect(r.again, `${heel}`).toBeGreaterThan(10);
    }
  });
  it('automatic trim lets the sheets run and takes them in again only later', () => {
    const b = thrown('laser', 93); Object.assign(b.c, { autoTrim: true }); let least = 1; const env = sea(8); let up = -1;
    run(b, env, 40, (t) => { if (t > 2) b.c.righting = true; if (b.capsized && t > 2) least = Math.min(least, b.sails[0].pos); if (up < 0 && t > 2 && !b.capsized) up = t; });
    expect(up).toBeGreaterThan(8); expect(least).toBeGreaterThan(0.9); expect(b.c.autoTrim).toBe(true); expect(b.sails[0].pos).toBeLessThan(0.9); expect(b.capsized).toBe(false);
  });
  it('leaning out is faster than just standing there', () => {
    const time = (heave: number) => { const b = thrown('skiff49', 93), env = sea(8); let up = 0; b.c.sheet = 1; run(b, env, 40, (t) => { if (t > 1 && !up) { if (!b.capsized) up = t; b.c.righting = true; b.c.heave = heave; } }); return up; };
    const pulled = time(1), stood = time(0); expect(pulled).toBeGreaterThan(5); expect(pulled).toBeLessThan(stood);
  });
  it('left alone she turns upside down', () => {
    const b = thrown('laser', 93), env = sea(8); let at40 = 0; run(b, env, 110, (t) => { if (t < 30) at40 = Math.abs(b.heel); });
    expect(at40).toBeLessThan(120 * DEG); expect(Math.abs(b.heel)).toBeGreaterThan(160 * DEG); expect(b.capsized).toBe(true);
  });
  it.each(['j70', 'dragon', 'comfortina39', 'swan60', 'ac75', 'barque'] as BoatId[])('%s comes back from upside down without her crew', (id) => { const b = thrown(id, 175), env = sea(8); run(b, env, 60, () => {}); expect(Math.abs(b.heel)).toBeLessThan(40 * DEG); });
});

describe('righting a shared 49er', () => {
  it('climbing and leaning out go over the wire, and older messages still mean climbing', () => {
    const c = newControls(), s = BOATS.skiff49; Object.assign(c, { righting: true, heave: 1 }); const v = encode(c, 0); expect(v).toHaveLength(12); expect(v[11]).toBe(2);
    const d = newControls(); apply(d, v, () => true, s); expect(d).toMatchObject({ righting: true, heave: 1 }); v[11] = 1; const e = newControls(); apply(e, v, () => true, s); expect(e).toMatchObject({ righting: true, heave: 0 });
    v[11] = 9; const f = newControls(); apply(f, v, () => true, s); expect(f.heave).toBe(STEP_IN); v[11] = 2; const g = newControls(); apply(g, v, (k) => k !== 'righting', s); expect(g.righting).toBe(false);
  });
  it('the one at the sheets can right her for the helm', () => {
    const b = thrown('skiff49', 93), ship = { id: 'a', owner: 'a', crew: ['a', 'b'] }, env = sea(8), co = new Company(b, { hold: null, steer: 0 } as never, 'a', ship, 0); let n = 0, up = 0; expect(co.may('righting')).toBe(true); expect(co.watch.may('b', 'righting')).toBe(true);
    const c = newControls(); c.sheet = 1; c.righting = true; c.heave = 1;
    run(b, env, 40, (t) => { if (n++ % 6 === 0 && !up) co.heard('b', { n, s: co.watch.post('b')!.at, w: [0, ''], y: [0, '', 0], h: [0, null], c: encode(c, 0), p: [0, 0, 0, 2, 0] }); if (n % 2) co.tick(2 * DT, env.t); if (!up && t > 2 && !b.capsized) up = t; });
    expect(up).toBeGreaterThan(5); expect(up).toBeLessThan(25);
  });
});
