import { describe, expect, it } from 'vitest';
import { BARE, CAST, Dock, MOOR, SAILS } from '../src/game/dock.ts';
import { cleanInput } from '../src/net/crewlink.ts';
import { cleanStates, type BoatState } from '../src/net/room.ts';
import { BoatSim } from '../src/sim/boat.ts';
import { halfOf } from '../src/sim/mooring.ts';
import { ANCHORED, ports, suits } from '../src/sim/ports.ts';
import { Env } from '../src/sim/weather.ts';
import { DepthMap, setRegion } from '../src/sim/world.ts';

setRegion('denmark'); const map = new DepthMap(2); map.computeShelter(2); const DT = 1 / 120;
function harbour(id: ConstructorParameters<typeof BoatSim>[1] = 'j70') {
  const env = new Env({ seed: 3, weather: 'fair', windFrom: 2, hour: 12, dayRate: 0, region: map.region }, map), me = new BoatSim('m', id), other = new BoatSim('b', 'j70'), said: string[] = [], hard: number[] = [], boats = [me, other];
  const dock = new Dock({ boats, player: me, env, toast: (s) => said.push(s), knock: (v) => hard.push(v), cut: () => {}, local: (b) => b === me }); other.place(5000, 5000, 0);
  let i = 0; const run = (secs: number) => { for (const end = i + Math.round(secs * 120); i < end; i++) { if (i % 2 === 0) { env.setTime(i * DT); dock.update(DT * 2); } env.wind(me.x, me.z, me.wind); me.step(DT, env); } };
  const q = ports()[1].berths.find((b) => suits(b, me.spec, me.draft))!; return { me, other, dock, env, said, hard, run, q };
}

describe('docking', () => {
  it('offers a berth to a slow boat beside it, moors, stows and casts off', () => {
    const { me, dock, run, q } = harbour(), o = halfOf(me.spec) + 1.2; me.place(q.x + q.nx * o, q.z + q.nz * o, q.h); me.stow = true; me.furl = 1; run(0.5);
    expect(dock.offer).toBe(q.id); expect(dock.code).toBe(BARE); dock.order(MOOR); expect(dock.tie?.id).toBe(q.id); expect(dock.code).toBe(q.id); expect(dock.harbour).toBe(q.harbour); run(20); expect(me.furl).toBe(1);
    dock.order(SAILS); expect(me.stow).toBe(true); const lay = (me.x - q.x) * q.nx + (me.z - q.z) * q.nz; dock.order(CAST); expect(dock.tie).toBe(null); expect(dock.code).toBeUndefined(); run(6); expect((me.x - q.x) * q.nx + (me.z - q.z) * q.nz, 'pushed off').toBeGreaterThan(lay + 1); run(4); expect(me.furl).toBeLessThan(0.05);
  });
  it('knocks and says so when she comes in too fast', () => {
    const { me, said, hard, run, q } = harbour(); me.place(q.x + q.nx * 9, q.z + q.nz * 9, Math.atan2(-q.nx, q.nz), 2.6); me.stow = true; me.furl = 1; run(6);
    expect(hard.length).toBe(1); expect(said[0]).toMatch(/^You hit the quay at \d\.\d kn\. Come in slower\.$/); expect((me.x - q.x) * q.nx + (me.z - q.z) * q.nz, 'outside the quay').toBeGreaterThan(0.5);
  });
  it('takes the easy way to a free berth, never one that is taken', () => {
    const { me, other, dock, run, q } = harbour(), o = halfOf(other.spec) + 0.3; me.place(q.x + q.nx * 60, q.z + q.nz * 60, q.h); other.place(q.x + q.nx * o, q.z + q.nz * o, q.h); dock.heard(other, q.id); run(0.5);
    expect(dock.ties.get('b')?.id).toBe(q.id); expect(other.stow).toBe(true); expect(dock.free.some((b) => b.id === q.id)).toBe(false); dock.order(MOOR); expect(dock.tie).not.toBe(null); expect(dock.tie!.id).not.toBe(q.id);
    dock.heard(other, undefined); expect(dock.ties.has('b')).toBe(false); expect(other.stow).toBe(false);
  });
  it('gives way when two boats take one berth at the same moment', () => {
    const { me, other, dock, run, q } = harbour(), o = halfOf(me.spec) + 0.3; me.place(q.x + q.nx * o, q.z + q.nz * o, q.h); run(0.5); dock.order(MOOR); expect(dock.tie!.id).toBe(q.id);
    other.place(me.x, me.z, q.h); dock.heard(other, q.id); expect(dock.tie!.id).not.toBe(q.id); expect(dock.tie!.id).toBeLessThan(ANCHORED);
  });
  it('moors the RIB, which has no sails to lower', () => {
    const { me, dock, run, q } = harbour('rib'), o = halfOf(me.spec) + 1; me.place(q.x + q.nx * o, q.z + q.nz * o, q.h); run(0.5); expect(dock.offer).toBe(q.id); dock.order(SAILS); expect(me.stow).toBe(false);
    dock.order(MOOR); expect(dock.tie?.id).toBe(q.id); expect(me.c.motor).toBe(0); run(30); expect(me.stow).toBe(false); expect(dock.tie!.lines.length).toBeGreaterThan(1); expect(Math.hypot(me.vx, me.vz)).toBeLessThan(0.3);
    const lay = (me.x - q.x) * q.nx + (me.z - q.z) * q.nz; expect(lay).toBeGreaterThan(1); expect(lay).toBeLessThan(3); dock.order(CAST); expect(dock.code).toBeUndefined(); run(5); expect((me.x - q.x) * q.nx + (me.z - q.z) * q.nz).toBeGreaterThan(lay + 1);
    dock.easy(); expect(dock.tie).not.toBe(null); expect(me.stow).toBe(false);
  });
  it('sends an AC75 to a buoy and lets the tall ship anchor', () => {
    const a = harbour('ac75'); a.me.place(a.q.x + 80, a.q.z, 0); a.run(0.3); a.dock.easy(); expect(a.dock.tie!.berth!.kind).toBe('buoy');
    const b = harbour('barque'); b.dock.easy(); expect(b.dock.tie!.id).toBe(ANCHORED); expect(map.heightAt(b.me.x, b.me.z)).toBeLessThan(-b.me.draft - 1);
  });
});
describe('docking on the network', () => {
  const s = (m: unknown) => ({ id: 'a', t: 1, s: [0, 1], ...(m === undefined ? {} : { m }) }) as BoatState;
  it('passes berths, the anchor and lowered sails, and nothing else', () => {
    for (const m of [0, 37, ANCHORED, BARE]) expect(cleanStates([s(m)])[0].m).toBe(m); for (const m of [-1, BARE + 1, 1.5, NaN, '3', null, [1], {}]) { const r = cleanStates([s(m)]); expect(r.length).toBe(1); expect(r[0].m).toBeUndefined(); } expect(cleanStates([s(undefined)])[0]).toEqual({ id: 'a', t: 1, s: [0, 1] });
  });
  it('passes orders of the crew and ignores broken ones', () => {
    const good = { n: 1, s: 'helm', w: [0, ''], y: [0, '', 0], h: [0, null], c: new Array(12).fill(0), p: [0, 0, 0, 0, 0] }; expect(cleanInput(good)!.m).toBeUndefined(); expect(cleanInput({ ...good, m: [4, MOOR] })!.m).toEqual([4, MOOR]);
    for (const m of [[1], 'x', [NaN, 1], [1, 9], [1, 1.5], { 0: 1 }]) expect(cleanInput({ ...good, m })!.m).toBeUndefined();
  });
});
