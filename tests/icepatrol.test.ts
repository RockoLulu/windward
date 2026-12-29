import { expect, it } from 'vitest';
import { CUTTER, Patrol, view, type Watch } from '../src/sim/coastguard.ts';
import { ICE, iceAt, openIce } from '../src/sim/ice.ts';
import { DepthMap, setRegion } from '../src/sim/world.ts';
import { Env } from '../src/sim/weather.ts';
import { LEVELS } from '../src/sim/coastguard.ts';

/** Straight across the drift ice of both regions, as in a chase that leads through it. */
it.each([['arctic', [-3600, -350], [-2300, 700]], ['arctic', [-4700, 900], [-3000, 100]], ['antarctic', [-3300, 900], [-1700, 2100]], ['antarctic', [2300, 100], [2900, -2600]]] as const)('patrol boats pick their way through the ice of %s from %s to %s', (id, a, b) => {
  setRegion(id); openIce(7, 4); const map = new DepthMap(3.6), env = new Env({ seed: 7, region: id, weather: 'fair', windFrom: 3.6, hour: 13, dayRate: 0 }, map), from = { x: a[0], z: a[1] }, to = { x: b[0], z: b[1] }, p = new Patrol(0, [from, to]); let hits = 0, worst = 0, crossed = 0, t = 0;
  const w: Watch = { t: 0, env, level: LEVELS[1], light: view(env), craft: [], flotsam: [], held: () => 0, threw: () => 999, buoys: [], others: [], say: () => {}, seize: () => {}, caught: () => {} };
  for (; t < 900 && Math.hypot(p.x - to.x, p.z - to.z) > 90; t += 1 / 30) { env.setTime(t); ICE!.setTime(t); w.t = t; p.update(w, 1 / 30); if (iceAt(p.x, p.z) > 0.1) crossed++; const s = Math.sin(p.heading), c = -Math.cos(p.heading); let hit = false; for (const u of [-0.35, 0, 0.35]) for (const f of ICE!.near(p.x + s * u * CUTTER.loa, p.z + c * u * CUTTER.loa, 0.1)) if (f.r > 2.5 && Math.hypot(f.x - p.x - s * u * CUTTER.loa, f.z - p.z - c * u * CUTTER.loa) < f.r * 0.7) hit = true; if (hit) { hits++; worst = Math.max(worst, p.sog); } }
  expect(t).toBeLessThan(900); expect(crossed / 30).toBeGreaterThan(5); expect(hits / 30).toBeLessThan(1);
});
