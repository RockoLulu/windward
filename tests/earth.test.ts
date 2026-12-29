import { describe, expect, it } from 'vitest';
import { CROSSINGS_FROM, EARTH, POLE_N, POLE_S, ROUND, crossing, fromChart, fromEarth, nearest, offset, onChart, outside, passage, toEarth } from '../src/sim/earth.ts';
import { DEG } from '../src/sim/math.ts';
import { REGION_IDS, type RegionId } from '../src/sim/world.ts';

const near = (a: number, b: number, by: number) => expect(Math.abs(a - b)).toBeLessThan(by);
describe('the small earth', () => {
  it('has every region, each the way it lies on the real one', () => {
    expect(Object.keys(EARTH).sort()).toEqual([...REGION_IDS].sort()); const E = EARTH;
    expect(E.arctic.lat).toBeGreaterThan(E.norway.lat); expect(E.norway.lat).toBeGreaterThan(E.sweden.lat); expect(E.mediterranean.lat).toBeLessThan(E.schlei.lat); expect(E.desert.lat).toBeLessThan(E.mediterranean.lat); expect(E.antarctic.lat).toBeLessThan(-60); expect(E.caribbean.lon).toBeLessThan(-50);
    for (const id of REGION_IDS) { const l = toEarth(id, 0, 0); near(l.lat, E[id].lat, 1e-6); near(l.lon, E[id].lon, 1e-6); }
  });
  it('keeps ten to twenty kilometres of open water between neighbours, the same both ways', () => {
    for (const id of REGION_IDS) { expect(CROSSINGS_FROM[id].length).toBeGreaterThan(0); for (const c of CROSSINGS_FROM[id]) {
      expect(c.water).toBeGreaterThan(10000); expect(c.water).toBeLessThan(20000); const back = crossing(c.to, id)!; near(back.water, c.water, 1); near(Math.cos(back.course - c.course), -1, 1e-9); near(back.mid.x, -c.mid.x, 1e-6);
      // Out on the one side, in on the other, and no third country in between.
      expect(outside(id, c.out.x, c.out.z)).toBeGreaterThan(0); for (const o of REGION_IDS) if (o !== id && o !== c.to) for (let t = 0; t <= 1; t += 0.05) { const p = fromChart(o, onChart(id, c.out.x + (c.into.x - c.out.x) * t, c.out.z + (c.into.z - c.out.z) * t)); expect(outside(o, p.x, p.z), `${id} to ${c.to} past ${o}`).toBeGreaterThan(4000); }
    } }
  });
  it('lies far enough apart that at most two coasts are near', () => {
    const land = (id: RegionId, x: number, z: number) => { const [w, e, n, s] = EARTH[id].land; return Math.hypot(Math.max(0, x - e, -w - x), Math.max(0, z - s, -n - z)); };
    for (let x = -ROUND / 2; x < ROUND / 2; x += 1000) for (let z = POLE_N; z < POLE_S; z += 1000) expect(REGION_IDS.filter((id) => { const p = fromChart(id, { x, z }); return land(id, p.x, p.z) < 3500; }).length).toBeLessThan(3);
  });
  it('goes round: west from the Caribbean to Sweden, and on until one is back', () => {
    const c = crossing('caribbean', 'sweden')!; expect(c.mid.x).toBeLessThan(0); let x = 0; const way: [RegionId, RegionId][] = [['sweden', 'denmark'], ['denmark', 'norway'], ['norway', 'caribbean'], ['caribbean', 'sweden']]; for (const [a, b] of way) x += offset(a, b).x; near(x, -ROUND, 1e-6);
    let lon = 0, was = toEarth('sweden', 0, 0).lon; for (let q = 0; q <= ROUND; q += 500) { const l = toEarth('sweden', -q, 0).lon; let d = l - was; d -= Math.round(d / 360) * 360; expect(Math.abs(d)).toBeLessThan(25); lon += d; was = l; } near(lon, -360, 1);
  });
  it('turns places into latitude and longitude and back', () => {
    for (const id of REGION_IDS) for (const [x, z] of [[0, 0], [3000, -2000], [-4900, 4900]]) { const p = fromEarth(id, toEarth(id, x, z)); near(p.x, x, 0.01); near(p.z, z, 0.01); }
    const p = fromEarth('norway', toEarth('denmark', 100, 200)), o = offset('norway', 'denmark'); near(p.x, o.x + 100, 0.01); near(p.z, o.z + 200, 0.01);
    for (const id of REGION_IDS) for (const c of CROSSINGS_FROM[id]) { const x = (c.out.x + c.into.x) / 2, z = (c.out.z + c.into.z) / 2, a = toEarth(id, x, z), b = toEarth(id, fromEarth(id, a).x, fromEarth(id, a).z); near(a.lat, b.lat, 3); }
    expect(toEarth('arctic', 0, POLE_N - EARTH.arctic.z).lat).toBeCloseTo(90, 5); expect(toEarth('antarctic', 0, POLE_S - EARTH.antarctic.z).lat).toBeCloseTo(-90, 5);
  });
  it('finds the way through several seas and the coast ahead', () => {
    expect(passage('arctic', 'antarctic').map((c) => c.to)).toEqual(['norway', 'denmark', 'schlei', 'mediterranean', 'antarctic']); expect(passage('sweden', 'sweden')).toEqual([]); for (const a of REGION_IDS) for (const b of REGION_IDS) if (a !== b) expect(passage(a, b).at(-1)!.to).toBe(b);
    expect(nearest('norway', -16000, 0, 270 * DEG).id).toBe('caribbean'); expect(nearest('norway', -9000, 0, 270 * DEG, 'norway').id).toBe('caribbean'); expect(nearest('norway', 100, 0).id).toBe('norway');
    for (let x = -ROUND / 2; x < ROUND / 2; x += 2000) for (let z = POLE_N; z <= POLE_S; z += 2000) expect(nearest('norway', x, z).d).toBeLessThan(37000);
    let long = 0, all = 0;
    // Straight on from anywhere, over the poles too, there is a coast, and nearly always within a day's run.
    for (let x = -ROUND / 2; x < ROUND / 2; x += 2000) for (let z = POLE_N + 500; z < POLE_S; z += 2000) for (let a = 0; a < 8; a++) { let u = Math.sin((a * Math.PI) / 4), v = -Math.cos((a * Math.PI) / 4), px = x, pz = z, d = 0; const seen = () => REGION_IDS.some((id) => { const p = fromChart(id, { x: px, z: pz }); return outside(id, p.x, p.z) < 8000; }); while (!seen() && d < 150000) { px += u * 500; pz += v * 500; d += 500; if (pz < POLE_N) { pz = 2 * POLE_N - pz; px += ROUND / 2; u = -u; v = -v; } if (pz > POLE_S) { pz = 2 * POLE_S - pz; px += ROUND / 2; u = -u; v = -v; } } if (d > 60000) long++; all++; } expect(long / all).toBeLessThan(0.05);
  });
});
