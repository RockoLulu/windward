import { beforeAll, describe, expect, it } from 'vitest';
import { BoatSim } from '../src/sim/boat.ts';
import { fend } from '../src/sim/mooring.ts';
import { SCHLEI_BERTHS } from '../src/sim/portdata.ts';
import { berthBoxes, boxPiles, OUTINGS, STAGES, townSolids, YARDS } from '../src/sim/schleswig.ts';
import { berth, HARBOURS, setRegion, terrainHeight } from '../src/sim/world.ts';

/** How far a solid reaches into a rectangle beside a quay: negative when clear. */
const gap = (s: { x: number; z: number; ux: number; uz: number; half: number; w: number }, x: number, z: number) => { const dx = x - s.x, dz = z - s.z; return Math.max(Math.abs(dx * s.ux + dz * s.uz) - s.half, Math.abs(dz * s.ux - dx * s.uz) - s.w); };

describe('inner Schlei at Schleswig', () => {
  beforeAll(() => setRegion('schlei'));

  it('has the four clubs in the order seen from the water', () => {
    const at = (n: string) => { const [x, z] = { danish: [-17465, 8027], ssc: [-17523, 8139], kayak: [-17434, 8250], school: [-17369, 8251] }[n]!; return Math.atan2(z - 8180, x + 17660); };
    const l = ['danish', 'ssc', 'kayak', 'school'].map(at); expect(l[0]).toBeLessThan(l[1]); expect(l[1]).toBeLessThan(l[2]); expect(at('kayak')).toBeGreaterThan(0);
    for (const [x, z] of [[-17465, 8027], [-17523, 8139], [-17434, 8250], [-17369, 8251]]) expect(STAGES.some((s) => s.l.some((p, i) => i > 0 && gap({ x: (p[0] + s.l[i - 1][0]) / 2, z: (p[1] + s.l[i - 1][1]) / 2, ux: 1, uz: 0, half: 60, w: 22 }, x, z) < 0))).toBe(true);
  });

  it('keeps the visitors places free, deep enough and clear of everything solid', () => {
    for (const [name, list] of ['Schleswig', 'Wikinghafen', 'Schlei-Segel-Club'].map((n) => [n, SCHLEI_BERTHS[n]] as const)) { expect(HARBOURS.some((h) => h.name === name), name).toBe(true); expect(list.length).toBeGreaterThan(2);
      for (const [x, z, deg, len, depth, top] of list) { const a = (deg * Math.PI) / 180, p = (s: number, o: number) => [x + Math.sin(a) * s + Math.cos(a) * o, z - Math.cos(a) * s + Math.sin(a) * o] as const;
        for (const s of [-0.48, -0.24, 0, 0.24, 0.48]) { for (const o of [1, 2.5, 4]) { const [px, pz] = p(s * len, o), t = `${name} ${x} ${z}`; expect(-terrainHeight(px, pz), t).toBeGreaterThanOrEqual(depth); for (const q of townSolids()) expect(gap(q, px, pz), t).toBeGreaterThan(0.2); } const [ex, ez] = p(s * len * 0.8, -0.3); expect(townSolids().some((q) => gap(q, ex, ez) < 0.35), `${name} edge at ${x} ${z}`).toBe(true); expect(top).toBeGreaterThan(0.5); } } }
  });

  it('has water under the moored boats and piles at their boxes', () => {
    const l = berthBoxes(); expect(l.length).toBeGreaterThan(350); expect(boxPiles().length).toBeGreaterThan(350); expect(l.filter((b) => b.free).length).toBeGreaterThan(20); for (const b of l) expect(-terrainHeight(b.x, b.z)).toBeGreaterThan(1.1);
    for (let i = 0; i < l.length; i++) for (let j = 0; j < i; j++) if (l[i].boat && l[j].boat && Math.hypot(l[i].x - l[j].x, l[i].z - l[j].z) < 12) { const a = l[i], b = l[j], half = 0.45; for (const t of [-half, 0, half]) { const x = a.x + a.ux * a.boat * t, z = a.z + a.uz * a.boat * t, dx = x - b.x, dz = z - b.z; expect(Math.abs(dx * b.ux + dz * b.uz) > b.boat * 0.47 || Math.abs(dz * b.ux - dx * b.uz) > b.boat * 0.14, `${a.x} ${a.z}`).toBe(true); } }
  });

  it('has dry, level yards', () => { for (const y of YARDS) { expect(y.edge.length).toBe(y.l.length); const [x, z] = [y.l.reduce((s, p) => s + p[0], 0) / y.l.length, y.l.reduce((s, p) => s + p[1], 0) / y.l.length]; expect(terrainHeight(x, z), y.name).toBeCloseTo(y.y, 1); } });

  it('stops a boat at pontoons, moles and quays, from either side', () => {
    // How far she gets in the direction of the obstacle, of the metres asked for.
    const run = (x: number, z: number, to: [number, number]) => { const b = new BoatSim('a', 'j70'), L = Math.hypot(to[0] - x, to[1] - z), ux = (to[0] - x) / L, uz = (to[1] - z) / L; b.place(x, z, Math.atan2(ux, -uz), 0); let far = 0; for (let i = 0; i < 60 * L; i++) { b.vx = ux * 1.5; b.vz = uz * 1.5; b.x += b.vx / 60; b.z += b.vz / 60; fend(b, 1 / 60); far = Math.max(far, (b.x - x) * ux + (b.z - z) * uz); } return far / L; };
    expect(run(-17840, 8700, [-17900, 8700])).toBeLessThan(0.6); expect(run(-17889, 8720, [-17850, 8715])).toBeLessThan(0.4); expect(run(-16600, 8225, [-16596, 8180])).toBeLessThan(0.75); expect(run(-16760, 8260, [-16715, 8255])).toBeLessThan(0.6); expect(run(-17700, 8200, [-17750, 8250])).toBeGreaterThan(0.95);
  });

  it('gives a yacht a way in to each harbour', () => { for (const n of ['Wikinghafen', 'Schlei-Segel-Club', 'Schleswig']) { const h = HARBOURS.find((q) => q.name === n)!, b = berth(h, 0, 1.5); expect(terrainHeight(b.x, b.z)).toBeLessThan(-1.7); expect(Math.hypot(b.x - h.x, b.z - h.z)).toBeLessThan(320); for (const s of townSolids()) expect(gap(s, b.x, b.z)).toBeGreaterThan(8); } });

  it('lets rowers and paddlers out only where there is water', () => { for (const o of OUTINGS) for (let i = 1; i < o.l.length; i++) for (let t = 0; t <= 1; t += 0.1) for (const off of [-6, 0, 6]) { const [a, b] = [o.l[i - 1], o.l[i]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), x = a[0] + (b[0] - a[0]) * t - ((b[1] - a[1]) / L) * off, z = a[1] + (b[1] - a[1]) * t + ((b[0] - a[0]) / L) * off; expect(terrainHeight(x, z), `${o.kind} ${x} ${z}`).toBeLessThan(-0.35); for (const s of townSolids()) expect(gap(s, x, z), `${o.kind} ${x} ${z}`).toBeGreaterThan(1); } });
});
