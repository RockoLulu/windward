import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ARCH, archOver } from '../src/sim/arch.ts';
import { SKY } from '../src/sim/cumuli.ts';
import { member, trails } from '../src/sim/caravans.ts';
import { columns, devils } from '../src/sim/devils.ts';
import { Env, SAND_FROM, offered, settled, type EnvConfig } from '../src/sim/weather.ts';
import { DepthMap, setRegion, terrainHeight } from '../src/sim/world.ts';

const cfg = (o: Partial<EnvConfig>): EnvConfig => ({ seed: 5, region: 'desert', weather: 'fair', windFrom: 4, hour: 14, dayRate: 1, ...o });
describe('the desert coast', () => {
  let map: DepthMap; beforeAll(() => { setRegion('desert'); map = new DepthMap(8); }); afterAll(() => setRegion('sweden'));
  it('has sandstorms of its own, and nowhere else', () => {
    expect(offered('desert', 'sandstorm')).toBe(true); expect(offered('norway', 'sandstorm')).toBe(false); expect(settled(cfg({ region: 'norway', weather: 'sandstorm' })).weather).toBe('fair');
    const e = new Env(settled(cfg({ weather: 'sandstorm' })), map); e.setTime(0); expect(e.now.vis).toBeLessThan(700); expect(Math.abs(Math.sin((e.meanFrom - SAND_FROM) / 2))).toBeLessThan(0.15);
  });
  it('brings one now and then when the weather changes', () => {
    const e = new Env(cfg({ weather: 'dynamic' }), map); let sand = 0, clear = 0; for (let t = 0; t < 40000; t += 20) { const s = e.weatherAt(t).sand ?? 0; if (s > 0.5) sand++; else if (!s) clear++; } expect(sand).toBeGreaterThan(0); expect(clear).toBeGreaterThan(sand * 4);
  });
  it('has a sea breeze that builds through the day', () => { const at = (hour: number) => { const e = new Env(cfg({ hour }), map); e.setTime(0); return e.now.wind; }; expect(at(15)).toBeGreaterThan(at(8) * 1.5); expect(at(23)).toBeLessThan(at(15) * 0.7); });
  it('shows everybody the same dust devils, each under rising air', () => {
    const a = new Env(cfg({}), map), b = new Env(cfg({}), map); a.setTime(500); b.setTime(100); b.setTime(500); const d = devils(a, -1000, -3500, 6000); expect(d.length).toBeGreaterThan(0); expect(devils(b, -1000, -3500, 6000)).toEqual(d);
    const c = columns(a, -1000, -3500, 7000); for (const q of d) { expect(terrainHeight(q.x, q.z)).toBeGreaterThan(0); expect(Math.min(...c.map((o) => Math.hypot(o.x + a.driftX * SKY - q.x, o.z + a.driftZ * SKY - q.z)))).toBeLessThan(400); }
  });
  it('lets a mast through under the arch but not through its feet', () => {
    const at = (u: number) => archOver('desert', ARCH.x + ARCH.ux * u, ARCH.z + ARCH.uz * u); expect(at(0)!.under).toBeGreaterThan(36); expect(at(20)!.under).toBeGreaterThan(30); expect(at(45)!.under).toBeLessThan(0); expect(at(60)).toBeNull(); expect(archOver('norway', ARCH.x, ARCH.z)).toBeNull(); expect(terrainHeight(ARCH.x, ARCH.z)).toBeLessThan(-4);
  });
  it('leads the caravans over dry, gentle ground', () => {
    const l = trails(); expect(l).toHaveLength(3); const o = { x: 0, z: 0, h: 0, walked: 0, moving: 0 };
    for (const r of l) for (let k = 2; k < r.n; k++) expect(Math.abs(terrainHeight(r.x[k], r.z[k]) - terrainHeight(r.x[k - 2], r.z[k - 2])) / 12).toBeLessThan(0.6);
    for (const r of l) for (let t = 0; t < 9000; t += 47) for (const i of [0, r.camels - 1]) { const { x, z } = member(r, i, t, o); expect(terrainHeight(x, z)).toBeGreaterThan(0.4); }
  });
});
