import { describe, expect, it } from 'vitest';
import { BoatSim } from '../src/sim/boat.ts';
import { runway } from '../src/sim/airfield.ts';
import { BERG, Ice, SHAPES, driftOf, iceAt, openIce, type Floe } from '../src/sim/ice.ts';
import { FACE } from '../src/sim/ice.ts';
import { edge, local, onWall } from '../src/sim/glacier.ts';
import { TRAFFIC } from '../src/sim/ships.ts';
import { STRIPS } from '../src/sim/trial.ts';
import { DepthMap, HARBOURS, LIGHTHOUSES, REGION_IDS, ROUTES, TREASURES, berth, setRegion, terrainHeight } from '../src/sim/world.ts';

const COLD = REGION_IDS.filter((r) => driftOf(r)), DT = 1 / 120;
/** The loose pieces within R of a place, as they lie at t. */
const lying = (I: Ice, t: number, x = 0, z = 0, R = 7000): Floe[] => { I.setTime(t); return ([0, 1, 2, 3] as const).flatMap((l) => I.all(l, x, z, R, []).slice()); };
describe('drift ice', () => {
  it('lies in the two polar regions and nowhere else', () => { expect(COLD).toEqual(['arctic', 'antarctic']); setRegion('norway'); expect(openIce(1, 1)).toBeNull(); expect(iceAt(-3300, 600)).toBe(0); });
  it('has convex outlines that turn the same way', () => { for (const P of SHAPES) { expect(P.length).toBeGreaterThan(5); P.forEach((b, i) => { const a = P[(i + P.length - 1) % P.length], c = P[(i + 1) % P.length]; expect((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])).toBeGreaterThan(0); expect(Math.hypot(...b)).toBeLessThanOrEqual(1.0001); }); } });
  for (const id of COLD) describe(id, () => {
    it('is the same for everybody, whoever comes when', () => {
      setRegion(id); const a = new Ice(41, 2), b = new Ice(41, 2); lying(a, 300); for (let t = 0; t < 5000; t += 700) lying(b, t); const p = lying(a, 5000), q = lying(b, 5000); expect(p.length).toBeGreaterThan(400); expect(q).toEqual(p); expect(lying(new Ice(42, 2), 5000)).not.toEqual(p);
    });
    it('drifts slowly, without a jump', () => {
      setRegion(id); const I = new Ice(5, 1), was = new Map(lying(I, 2000).map((f) => [f.key, { ...f }])); let n = 0; for (const f of lying(I, 2010)) { const o = was.get(f.key); if (!o) continue; n++; expect(Math.hypot(f.x - o.x, f.z - o.z)).toBeLessThan(3.5); expect(Math.abs(f.r - o.r)).toBeLessThan(0.08 * o.r + 0.4); } expect(n).toBeGreaterThan(400);
    });
    it('never overlaps', () => {
      setRegion(id); const l = lying(new Ice(9, 3), 9000), G = new Map<string, Floe[]>(); for (const f of l) { const k = `${Math.floor(f.x / 100)},${Math.floor(f.z / 100)}`; G.set(k, [...(G.get(k) ?? []), f]); }
      for (const f of l) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const o of G.get(`${Math.floor(f.x / 100) + a},${Math.floor(f.z / 100) + b}`) ?? []) if (o.key !== f.key) expect(Math.hypot(o.x - f.x, o.z - f.z), `${f.key} ${o.key}`).toBeGreaterThan((o.r + f.r) * 0.98);
    });
    it('keeps races, waterways, harbours, ships and the speed course open', () => {
      setRegion(id); const s = STRIPS[id], open: [number, number][] = []; for (let r = 0; r < 1700; r += 60) for (let a = 0; a < 6.28; a += 0.1) open.push([Math.cos(a) * r, Math.sin(a) * r]);
      for (const l of [...ROUTES, ...Object.values(TRAFFIC[id]?.lanes ?? {})] as [number, number][][]) for (let i = 1; i < l.length; i++) for (let t = 0; t <= 1; t += 0.02) open.push([l[i - 1][0] + (l[i][0] - l[i - 1][0]) * t, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * t]);
      for (const h of HARBOURS) for (let i = 0; i < 6; i++) { const b = berth(h, i); open.push([b.x, b.z]); } for (const q of [...LIGHTHOUSES, ...TREASURES]) open.push([q.x, q.z]); for (let d = -2600; d <= 2600; d += 50) open.push([s.x + Math.sin(s.h) * d, s.z - Math.cos(s.h) * d]);
      for (const [x, z] of open) expect(iceAt(x, z), `${x | 0}, ${z | 0}`).toBe(0);
      // What the map calls open is open, at any hour.
      const I = new Ice(3, 5); for (const t of [0, 4000, 90000]) for (const f of lying(I, t)) expect(iceAt(f.x, f.z)).toBeGreaterThan(0);
    });
    it('leaves water to take off from at every harbour', () => { setRegion(id); const m = new DepthMap(2); for (const h of HARBOURS) for (const run of [900, 1400]) { const r = runway(m, h.x, h.z, 2, 6, undefined, run)!; expect(r, h.name).toBeTruthy(); for (let d = 0; d < run; d += 20) expect(iceAt(r.x + Math.sin(r.h) * d, r.z - Math.cos(r.h) * d)).toBe(0); } });
    it('stops a hull: gently at walking pace, hard at speed', () => {
      setRegion(id); const I = openIce(7, 4)!, big = lying(I, 0).filter((f) => f.kind === 0 && f.r > 22 && Math.max(Math.abs(f.x), Math.abs(f.z)) < 5100).concat(I.fixed.filter((f) => f.kind === BERG).slice(0, 1)); expect(big.length).toBeGreaterThan(5);
      for (const f of big.slice(0, 12)) for (const [boat, v] of [['laser', 2], ['swan60', 1], ['swan60', 5], ['rib', 14]] as const) {
        const b = new BoatSim('t', boat), a = 1.3; b.place(f.x - Math.sin(a) * (f.r + b.spec.hull.loa * 0.6), f.z + Math.cos(a) * (f.r + b.spec.hull.loa * 0.6), a, v); let worst = 0;
        for (let i = 0; i < (6 + (f.r + b.spec.hull.loa * 0.3) / v) / DT; i++) { b.x += b.vx * DT; b.z += b.vz * DT; const k = I.meet(b, DT); if (k && k.v > worst) worst = k.v; const now = I.near(f.x, f.z, 1).find((q) => q.key === f.key); if (now) expect(Math.hypot(b.x - now.x, b.z - now.z)).toBeGreaterThan(Math.min(now.a, now.b) * 0.6); }
        expect(worst, `${boat} ${v}`).toBeGreaterThan(v * 0.3); expect(worst).toBeLessThan(v * 1.4 + 0.3); expect(Math.hypot(b.vx, b.vz)).toBeLessThan(v);
      }
    });
    it('stands up as a wall where the glaciers end, with deep water before it', () => {
      setRegion(id); const I = openIce(7, 4)!; for (const f of driftOf(id)!.fronts) for (let q = -f.half * 0.85; q <= f.half * 0.85; q += f.half * 0.17) {
        const [x, z] = onWall(f, q, 60), [u, w] = onWall(f, q, -60); expect(terrainHeight(x, z), `${f.name} ${q | 0}`).toBeLessThan(-15); expect(terrainHeight(u, w), `${f.name} ${q | 0}`).toBeGreaterThan(8); expect(edge(f, q)).toBeLessThan(400);
        const b = new BoatSim('t', 'j70'), a = Math.atan2(-f.ux, f.uz); b.place(x, z, a, 5); for (let i = 0; i < 20 / DT; i++) { b.vx -= f.ux * DT; b.vz -= f.uz * DT; b.x += b.vx * DT; b.z += b.vz * DT; I.meet(b, DT); } expect(local(f, b.x, b.z)[0], `${f.name} ${q | 0}`).toBeGreaterThan(FACE);
        expect(terrainHeight(b.x, b.z)).toBeLessThan(-3);
      }
    });
    it('gives way to small knocks and drifts back', () => { setRegion(id); const I = openIce(7, 4)!, f = lying(I, 0).find((q) => q.kind === 0 && q.r > 4 && q.r < 6 && Math.max(Math.abs(q.x), Math.abs(q.z)) < 5100)!; const b = new BoatSim('t', 'swan60'); b.place(f.x, f.z - f.r - 9, Math.PI, 3); for (let i = 0; i < 5 / DT; i++) { b.x += b.vx * DT; b.z += b.vz * DT; I.meet(b, DT); I.settle(DT); } const now = I.near(f.x, f.z, 60).find((q) => q.key === f.key)!; expect(Math.hypot(now.x - f.x, now.z - f.z)).toBeGreaterThan(0.5); for (let i = 0; i < 400 * 20; i++) I.settle(0.05); expect(Math.abs(I.near(f.x, f.z, 1).find((q) => q.key === f.key)!.x - f.x)).toBeLessThan(0.3); });
  });
});
