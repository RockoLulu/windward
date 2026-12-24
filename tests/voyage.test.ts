import { describe, expect, it } from 'vitest';
import { Cruiser } from '../src/game/session.ts';
import { BoatSim } from '../src/sim/boat.ts';
import { mulberry } from '../src/sim/math.ts';
import { Roads, crewNames } from '../src/sim/voyage.ts';
import { Env } from '../src/sim/weather.ts';
import { DepthMap, setRegion } from '../src/sim/world.ts';

describe('computer sailors', () => {
  it('have names of their own', () => { const l = crewNames(6, 3, 'Freja'); expect(new Set(l).size).toBe(6); for (let s = 0; s < 60; s++) expect(crewNames(6, s, 'Freja')).not.toContain('Freja'); });
  for (const region of ['sweden', 'norway', 'denmark', 'caribbean', 'mediterranean'] as const) it(`find a way to most harbours and sights: ${region}`, () => {
    setRegion(region); const map = new DepthMap(3), R = new Roads(map, 2, mulberry(1)), at = R.spot(0, 0, 200, 1500, mulberry(2), [])!; let there = 0, all = 0;
    R.stops.forEach((s, i) => { if (s.kind !== 'harbour' && s.kind !== 'sight') return; all++; const w = R.way(at.x, at.z, i); if (!w) return; there++; expect(w[w.length - 1]).toMatchObject({ x: s.x, z: s.z }); });
    expect(all).toBeGreaterThan(3); expect(there / all).toBeGreaterThan(0.6);
  });
  it('sail about without touching the ground', () => {
    setRegion('sweden'); const map = new DepthMap(3), env = new Env({ seed: 2, region: 'sweden', weather: 'fair', windFrom: 3, hour: 12, dayRate: 0 }, map), b = new BoatSim('a', 'j70'), R = new Roads(map, b.draft, mulberry(1)), at = R.spot(0, 0, 200, 1500, mulberry(2), [])!;
    env.wind(at.x, at.z, b.wind); b.place(at.x, at.z, b.wind.from + 1.6, 2); const c = new Cruiser(b, 4, R); let way = 0;
    for (let i = 0; i < 120 * 300; i++) { if (i % 2) { env.setTime(env.t + 1 / 60); c.update(1 / 60, [b]); way += b.sog / 60; } b.step(1 / 120, env); } expect(b.events).not.toContain('ground'); expect(way).toBeGreaterThan(400);
  });
});
