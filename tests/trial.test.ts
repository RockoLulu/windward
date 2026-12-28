import { describe, expect, it } from 'vitest';
import { cleanProfile, freshProfile, Profiles } from '../src/game/profile.ts';
import { cleanShared, cleanSpeeds, enter, share, type Speeds } from '../src/game/speeds.ts';
import { cleanMember } from '../src/net/room.ts';
import { CROSSINGS, local, openCrossings } from '../src/sim/crossings.ts';
import { HALF, LENGTH, LOW, RECORD, STRIPS, TOP, Timekeeper, gate, pylons, type News } from '../src/sim/trial.ts';
import { AIRFIELDS, HALF_X, HALF_Z, HARBOURS, LIGHTHOUSES, REGION_IDS, SEAMARKS, setRegion, terrainHeight } from '../src/sim/world.ts';

/** Flies straight at the course along its line: `from` metres before the gate, `v` m/s, height as a function of the way left to the gate. */
const S = { x: 100, z: -200, h: 0.7 }, fx = Math.sin(S.h), fz = -Math.cos(S.h);
/** Between two flights she goes round the side of the course and is not put back to its beginning. */
const where = new WeakMap<Timekeeper, [number, number]>(), from0 = (v: number, o: { from?: number }) => o.from ?? v * (LOW + 5);
const fly = (k: Timekeeper, dir: 1 | -1, v: number, y: (d: number) => number = () => 30, o: { from?: number; side?: number; dt?: number; until?: number; air?: (d: number) => boolean } = {}) => {
  { const w = where.get(k), a = -dir * (from0(v, o) + LENGTH / 2), x = S.x + fx * a, z = S.z + fz * a; if (w) { const n = Math.ceil(Math.hypot(x - w[0], z - w[1]) / 3); for (let i = 1; i <= n; i++) k.update(1 / 60, w[0] + ((x - w[0]) * i) / n + fz * 900 * Math.sin((Math.PI * i) / n), w[1] + ((z - w[1]) * i) / n - fx * 900 * Math.sin((Math.PI * i) / n), 30, true); } }
  const out: News[] = [], dt = o.dt ?? 1 / 60, from = o.from ?? v * (LOW + 5), side = o.side ?? 0; for (let d = -from; d < (o.until ?? LENGTH + 200); d += v * dt) { const a = dir * (d - LENGTH / 2); where.set(k, [S.x + fx * a - fz * side, S.z + fz * a + fx * side]); out.push(...k.update(dt, ...where.get(k)!, y(d), o.air?.(d) ?? true)); } return out; };
const kinds = (l: News[]) => l.map((q) => (q.k === 'void' ? q.why : q.k)).join();

describe('Three kilometres against the clock', () => {
  it('times a pass between two steps, not by the step', () => {
    for (const dt of [1 / 60, 1 / 20, 1 / 7]) for (const v of [33.3, 55.17, 197.03]) { const l = fly(new Timekeeper(S), 1, v, undefined, { dt }); expect(kinds(l)).toBe('in,out'); expect((l[1] as { v: number }).v).toBeCloseTo(v, 6); }
  });
  it('takes the mean of both directions, so that wind cancels', () => {
    const k = new Timekeeper(S), a = fly(k, 1, 207), b = fly(k, -1, 187); expect(kinds(a)).toBe('in,out'); expect(kinds(b)).toBe('in,out,mean'); expect((b[2] as { v: number }).v).toBeCloseTo(197, 6); expect(kinds(fly(k, 1, 200))).toBe('in,out,mean');
    const same = new Timekeeper(S); fly(same, 1, 207); expect(kinds(fly(same, 1, 207))).toBe('in,out');
  });
  it('counts no dive, no height and no detour, and says why', () => {
    const f = (y?: (d: number) => number, o?: object) => kinds(fly(new Timekeeper(S), 1, 190, y, o));
    expect(f((d) => (d < -900 ? 400 : 30))).toBe('late'); expect(f(() => TOP + 10)).toBe('high'); expect(f((d) => (d > 1000 ? TOP + 5 : 40))).toBe('in,high'); expect(f((d) => (d < 100 ? 70 : 20))).toBe('in,dive'); expect(f((d) => (d < -500 ? 70 : 20))).toBe('dive');
    expect(f(() => 900)).toBe(''); expect(f(undefined, { side: HALF + 5 })).toBe(''); expect(f(undefined, { air: (d: number) => d < 1500 })).toBe('in,wet');
    const k = new Timekeeper(S); expect(kinds(fly(k, 1, 190, undefined, { until: 2000 }))).toBe('in'); expect(kinds(fly(k, -1, 190, undefined, { from: -1000 }))).toBe('back');
  });
  it('starts again after a landing and after being put somewhere else', () => {
    const k = new Timekeeper(S); fly(k, 1, 190); fly(k, 1, 10, () => 0, { from: 6000, until: -5800, air: () => false }); expect(k.last).toBeNull(); const q = new Timekeeper(S); fly(q, 1, 190, undefined, { until: 1500 }); expect(q.run).not.toBeNull(); expect(q.update(1 / 60, S.x + 3000, S.z, 30, true)).toEqual([]); expect(q.run).toBeNull();
  });
  it('lies over open water in every region, clear of everything, with room to turn', () => {
    for (const r of REGION_IDS) {
      setRegion(r); openCrossings(r); const s = STRIPS[r], sx = Math.sin(s.h), sz = -Math.cos(s.h), [p, q] = [gate(s, -1), gate(s, 1)]; expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeCloseTo(3000, 6);
      for (let d = -2000; d <= 2000; d += 20) for (const o of [-85, -40, 0, 40, 85]) expect(terrainHeight(s.x + sx * d - sz * o, s.z + sz * d + sx * o), `${r} ${d} ${o}`).toBeLessThan(Math.abs(d) <= 1600 ? -1.5 : 12);
      for (const m of pylons(s)) { expect(Math.min(...SEAMARKS.map((b) => Math.hypot(b.x - m.x, b.z - m.z))), r).toBeGreaterThan(40); expect(HALF_X - Math.abs(m.x), r).toBeGreaterThan(1700); expect(HALF_Z - Math.abs(m.z), r).toBeGreaterThan(1200); }
      for (const h of [...HARBOURS, ...LIGHTHOUSES, ...AIRFIELDS]) { const dx = h.x - s.x, dz = h.z - s.z; expect(Math.hypot(Math.max(0, Math.abs(dx * sx + dz * sz) - 1500), dx * sz - dz * sx), r).toBeGreaterThan(300); }
      for (const b of CROSSINGS?.bridges ?? []) for (let d = -2000; d <= 2000; d += 50) { const [u, v] = local(b, s.x + sx * d, s.z + sz * d); expect(Math.abs(v) < 60 && u < b.reach[0] && u > -b.reach[1]).toBe(false); }
    } setRegion('sweden'); openCrossings('sweden');
  });
});

describe('Best speeds on this device', () => {
  const q = (v: number, up = false) => ({ v, a: v + 5, b: v - 5, t: 1e12, r: 'sweden' as const, up });
  it('keeps the five fastest of each aircraft, fastest first', () => { const s: Speeds = {}; for (const v of [150, 180, 160, 170, 190]) enter(s, 'racer', q(v)); expect(enter(s, 'racer', q(200))).toBe(0); expect(enter(s, 'racer', q(100))).toBe(-1); expect(s.racer!.map((x) => x.v)).toEqual([200, 190, 180, 170, 160]); expect(enter(s, 'glider', q(40))).toBe(0); expect(s.glider).toHaveLength(1); expect(RECORD * 3.6).toBeCloseTo(709.2, 6); });
  it('reads old profiles and survives damaged ones', () => {
    const old = JSON.parse(JSON.stringify(freshProfile('a'))); delete old.speeds; expect(cleanProfile(old).speeds).toEqual({});
    for (const bad of [null, 7, 'x', [], { racer: 5 }, { racer: [null, 3, { v: 'a' }, { a: 1e9, b: 3, r: 'sweden' }, { a: 100, b: 100, r: 'atlantis' }] }, { laser: [q(100)] }]) expect(cleanSpeeds(bad)).toEqual({});
    expect(cleanSpeeds({ racer: [{ ...q(190), v: 999 }, { a: 100, b: 120, r: 'norway' }] })).toEqual({ racer: [q(190), { v: 110, a: 100, b: 120, t: 0, r: 'norway', up: true }] });
    const mem = new Map<string, string>(), disk = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) }, P = new Profiles(disk); enter(P.live.speeds, 'racer', q(195, true)); P.save(); expect(new Profiles(disk).live.speeds.racer).toEqual([q(195, true)]);
  });
  it('shows the best of everybody in a room, one line for each', () => {
    const m = (id: string, v: number) => ({ id, boat: 'racer' as const, v, a: v, b: v, up: false }); let l = share([], m('a', 150)); l = share(l, m('b', 170)); l = share(l, m('a', 140)); l = share(l, m('a', 180)); expect(l.map((x) => [x.id, x.v])).toEqual([['a', 180], ['b', 170]]);
    expect(cleanShared({ ...m('x', 150), v: 1e6 }, 'c')).toEqual(m('c', 150)); for (const bad of [null, {}, { ...m('a', 150), boat: 'laser' }, { ...m('a', 150), a: NaN }]) expect(cleanShared(bad, 'a')).toBeNull(); expect(cleanMember({ boat: 'racer', swift: 1 }, 'a').swift).toBe(1);
  });
});
