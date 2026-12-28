import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assign, cleanMember, earlier, type StartInfo } from '../src/net/room.ts';
import { cleanPack, pace } from '../src/net/openwater.ts';
import { moor } from '../src/game/flight.ts';
import { freshProfile } from '../src/game/profile.ts';
import { Session } from '../src/game/session.ts';
import { LONG_RUN, beside, struck } from '../src/sim/airfield.ts';
import { BoatSim } from '../src/sim/boat.ts';
import { BOATS, FLIES, RACING, noUpgrades, type Upgrades } from '../src/sim/boats.ts';
import { DEG, KN, clamp, wrap } from '../src/sim/math.ts';
import { kindOf } from '../src/sim/motors.ts';
import { LIMITS, WATER, type Racer } from '../src/sim/racer.ts';
import { RACER } from '../src/sim/racerShape.ts';
import { ports, suits } from '../src/sim/ports.ts';
import { fairwayGap } from '../src/sim/seafloor.ts';
import { standing } from '../src/sim/standing.ts';
import { Traffic } from '../src/sim/traffic.ts';
import { Env } from '../src/sim/weather.ts';
import { DepthMap, HALF_X, HALF_Z, HARBOURS, REGION_IDS, setRegion } from '../src/sim/world.ts';

const DT = 1 / 120, H: [number, number] = [HALF_X, HALF_Z], map = new DepthMap(0), figures = kindOf(BOATS.racer);
function sea(kn = 0.01) { const e = new Env({ seed: 3, weather: 'fair', windFrom: 0, hour: 12, dayRate: 0 }, map); e.weatherAt = () => ({ wind: kn / KN, gust: kn > 1 ? 0.2 : 0, cloud: 0, rain: 0, vis: 1e4, storm: 0, swell: kn > 1 ? kn / 25 : 0 }) as never; for (let i = 0; i < 3; i++) e.setTime(e.t + 100); return e; }
/** Straight flights of a minute are longer than the world: high up she is put back to its middle meanwhile. */
function run(b: BoatSim, e: Env, s: number, each?: (t: number) => void) { for (let i = 0; i < s / DT; i++) { if (i % 2 === 0) e.setTime(e.t + 2 * DT); if (b.y > 150) for (const k of ['x', 'z'] as const) if (Math.abs(b[k]) > 2000) b[k] -= Math.sign(b[k]) * 2000; b.step(DT, e); each?.(i * DT); } }
const make = (up: Upgrades = noUpgrades(), x = 0, z = 0) => { const b = new BoatSim('p', 'racer', up); b.place(x, z, 0, 0); return { b, E: b.engine as Racer }; };
const aloft = (h: number, v: number, up = noUpgrades()) => { const q = make(up); q.b.y = h; q.b.vz = -v; Object.assign(q.E, { wet: 0, aloft: 1, lifted: 1, lever: 0.9 }); q.b.sub = 0; q.b.c.assist = true; return q; };
/** Deep water without an end: her run is longer than most fjords. */
const open = (seed = 3) => { const m = new DepthMap(0); m.heightAt = () => -30; const e = new Env({ seed, weather: 'fair', windFrom: 0, hour: 12, dayRate: 0 }, m); e.weatherAt = sea().weatherAt; for (let i = 0; i < 3; i++) e.setTime(e.t + 100); return e; };

beforeEach(() => { setRegion('sweden'); standing.look = null; }); afterEach(() => { setRegion('sweden'); standing.look = null; });

describe('the racing seaplane in numbers', () => {
  it('has the size and the weight that were published', () => { const s = BOATS.racer; expect(Math.abs(s.hull.loa - 8.32)).toBeLessThan(0.12); expect(RACER.span).toBeCloseTo(9.48, 2); expect(make().b.mass).toBeGreaterThan(2850); expect(make().b.mass).toBeLessThan(3031); expect(RACING.includes('racer')).toBe(false); expect(FLIES('racer')).toBe(true); });
  it('flies as fast as in 1934 and as the garage says, with every engine', () => { for (const [i, said] of figures.top.entries()) { const { b, E } = aloft(400, (said - 3) / KN, { ...noUpgrades(), sails: i }); b.c.motor = 1; run(b, sea(), 90); expect(Math.abs(E.airspeed * KN - said), `${i}: ${(E.airspeed * KN).toFixed(1)}`).toBeLessThan(2.5); expect(Math.abs(b.vy)).toBeLessThan(0.8); if (!i) expect(Math.abs(E.airspeed * 3.6 - 709.2)).toBeLessThan(8); expect(E.mishap).toBe(''); } }, 60_000);
  it('stalls at about a hundred knots, and the horn sounds first', () => { const { b, E } = aloft(700, 70); b.c.motor = 0; b.c.stick = 0.12; let horn = 0, v = 0; run(b, sea(), 40, () => { if (E.horn && !horn) horn = E.airspeed * KN; if (!v && E.stall > 0.3) v = E.airspeed * KN; }); expect(horn).toBeGreaterThan(v || 90); if (v) { expect(v).toBeGreaterThan(90); expect(v).toBeLessThan(106); } });
  it('leaps off a wave without the pilot putting her nose into the next one', () => { for (const pull of [0, 0.25]) for (const kn of [6, 12, 17]) for (const seed of [3, 8, 21]) { const { b, E } = make(), e = open(seed); e.weatherAt = sea(kn).weatherAt; for (let i = 0; i < 3; i++) e.setTime(e.t + 100); b.c.motor = 1; let off = false, sink = 0; run(b, e, 38, () => { if (E.airspeed * KN > 104) b.c.stick = pull; if (E.agl > 1.5) off = true; if (off && E.airspeed * KN > 104) sink = Math.max(sink, -b.vy); }); const at = `${pull} ${kn} ${seed}`; expect(E.mishap, at).toBe(''); expect(off, at).toBe(true); expect(sink, at).toBeLessThan(4); } }, 60_000);
  it('needs a long run and gets off by herself', () => { const { b, E } = make(), e = open(); b.c.motor = 1; let t0 = 0, x = 0, v = 0; run(b, e, 50, (t) => { if (E.airspeed * KN > 104) b.c.stick = 0.25; if (!t0 && E.agl > 1.5) { t0 = t; x = Math.hypot(b.x, b.z); v = E.airspeed * KN; } }); expect(E.mishap).toBe(''); expect(t0).toBeGreaterThan(28); expect(x).toBeGreaterThan(850); expect(x).toBeLessThan(LONG_RUN); expect(v).toBeGreaterThan(105); expect(v).toBeLessThan(130); expect(Math.abs(wrap(b.heading))).toBeLessThan(4 * DEG); }, 30_000);
});

describe('at two hundred metres a second', () => {
  it('goes round steeply without losing her height, and takes the pilot a little of his sight at most', () => { const { b, E } = aloft(500, 194), e = sea(); b.c.motor = 1; run(b, e, 8); b.c.steer = 1; const y = b.y; let off = 0, g = 0; run(b, e, 20, () => { off = Math.max(off, Math.abs(b.y - y)); g = Math.max(g, E.g); }); expect(b.heel).toBeGreaterThan(70 * DEG); expect(off).toBeLessThan(20); expect(g).toBeGreaterThan(3.5); expect(g).toBeLessThan(6); expect(E.grey).toBeLessThan(0.5); b.c.steer = 0; const y1 = b.y; off = 0; run(b, e, 8, () => { off = Math.max(off, Math.abs(b.y - y1)); }); expect(off).toBeLessThan(15); expect(Math.abs(b.heel)).toBeLessThan(6 * DEG); }, 30_000);
  it('greys out and breaks when she is flown too hard by hand', () => { const { b, E } = aloft(500, 195); b.c.assist = false; b.c.motor = 1; b.c.stick = 1; let grey = 0; run(b, sea(), 4, () => { grey = Math.max(grey, E.grey); }); expect(grey).toBeGreaterThan(0.05); const d = aloft(1650, 180); d.b.c.assist = false; Object.assign(d.E, { trimmed: -0.18 }); d.b.c.motor = 1; let fast = 0; run(d.b, sea(), 22, () => { d.b.c.stick = d.b.pitch < -0.9 ? 0 : -1; if (!d.E.mishap) fast = Math.max(fast, d.E.airspeed); }); expect(d.E.mishap).toBe('fast'); expect(fast * KN).toBeGreaterThan(445); expect(LIMITS.never).toBeGreaterThan(LIMITS.warn); });
  it('never leaves the world, whichever way she is let go', () => { const e = sea(); for (let k = 0; k < 6; k++) { const { b, E } = aloft(900, 190), h = k * 1.05 + 0.3; b.place((k % 3 - 1) * 1400, (k % 2) * 900, h, 190); Object.assign(E, { wet: 0, aloft: 1, lifted: 1, lever: 1 }); b.y = 900; b.sub = 0; b.c.motor = 1; let far = -1e9; for (let i = 0; i < 60 / DT; i++) { b.step(DT, e); far = Math.max(far, Math.abs(b.x) - HALF_X, Math.abs(b.z) - HALF_Z); } expect(far, `${k}`).toBeLessThan(0); expect(E.mishap).toBe(''); } }, 60_000);
  it('holds the height she has when she flies fast, also low down, and climbs clear of the masts after the take-off', () => {
    for (const [h, v, want] of [[20, 190, 20], [35, 190, 35], [6, 190, 15], [60, 190, 60], [10, 60, 90]] as const) { const { b, E } = aloft(h, v), e = open(); Object.assign(E, { lever: 1, trimmed: v > 100 ? -0.18 : 0 }); b.c.motor = 1; b.y = h + b.cg0y; run(b, e, 0.1); let low = 1e9, top = 0; run(b, e, 25, (t) => { E.hold(0); b.z = 0; if (t > 15) { low = Math.min(low, E.agl); top = Math.max(top, E.agl); } }); expect(E.mishap, `${h}`).toBe(''); expect(low, `${h}`).toBeGreaterThan(want - 6); expect(top, `${h}`).toBeLessThan(want + 6); }
  }, 30_000);
  it('hits a mast that lies between two steps', () => { const y = new BoatSim('y', 'comfortina39', noUpgrades()); y.place(0, 0, 0, 0); let n = 0; for (let k = 0; k < 60; k++) { const { b } = aloft(9, 1); b.place(-60 - k * 0.055, 4.6, Math.PI / 2, 195); b.y = 9 + b.cg0y; let hit = false; for (let i = 0; i < 40; i++) { b.x += b.vx / 60; if (struck(b, [b, y], [], 1 / 60)) hit = true; } n += +hit; } expect(n).toBe(60); });
});

describe('her engine', () => {
  it('stays cool in flight and heats up on the spot', () => { const f = aloft(300, 190); f.b.c.motor = 1; run(f.b, sea(), 60); expect(f.E.coolant).toBeLessThan(WATER.warn); const s = make(); s.b.c.motor = 1; const e = open(); let hot = 0; for (let i = 0; i < 90 / DT; i++) { s.b.step(DT, e); s.b.vx *= 0.96; s.b.vz *= 0.96; hot = Math.max(hot, s.E.coolant); } expect(hot).toBeGreaterThan(WATER.warn); });
  it('pulls her to neither side: the propellers turn against each other', () => { const { b } = make(), e = open(); b.c.motor = 1; b.c.assist = false; run(b, e, 8); expect(Math.abs(wrap(b.heading))).toBeLessThan(2 * DEG); expect(Math.abs(b.heel)).toBeLessThan(2 * DEG); });
});

describe('among others', () => {
  it('finds water for her long run at every harbour', () => { for (const region of REGION_IDS) { setRegion(region); const m = new DepthMap(0), e = new Env({ seed: 3, region, weather: 'fair', windFrom: 4.4, hour: 12, dayRate: 0 }, m); for (const h of HARBOURS) expect(moor(e, h, 0, LONG_RUN).run, h.name).toBeGreaterThanOrEqual(LONG_RUN); } }, 60_000);
  it('starts with nobody in her way', () => {
    const none = (): any => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? undefined : k === 'high' ? true : none()), set: () => true, apply: () => none() });
    for (const [region, from] of [['sweden', 'Hemön Marina'], ['norway', 'Fjordbotn'], ['schlei', 'Kappeln'], ['schlei', 'Lindaunis'], ['schlei', 'Schlei-Segel-Club']] as const) for (const seed of [4, 17, 90, 133]) {
      const s = new Session({ mode: 'cruise', from, env: { seed, region, weather: 'fair', windFrom: (190 + (seed % 90)) * DEG, hour: 14, dayRate: 0 }, boat: 'racer', upgrades: noUpgrades() }, none(), none(), freshProfile(), () => {}), { x, z, heading: h } = s.player;
      for (const q of [...s.boats.filter((b) => b !== s.player), ...(s as unknown as { afloat: { x: number; z: number }[] }).afloat]) expect(beside({ x, z, h, run: 0 }, LONG_RUN, q.x, q.z, 40), `${from} ${seed}`).toBe(true); expect(s.boats.length).toBeGreaterThan(3);
    }
  }, 60_000);
  it('does not start across a fairway where there is other water, nor towards a yacht at anchor', () => {
    for (const [region, from] of [['sweden', 'Hemön Marina'], ['sweden', 'Långö Hamn'], ['norway', 'Langøyvåg'], ['mediterranean', 'Porto Pinedda'], ['schlei', 'Missunde']] as const) for (const wind of [190, 230, 270]) {
      setRegion(region); const r = moor(new Env({ seed: 3, region, weather: 'fair', windFrom: wind * DEG, hour: 12, dayRate: 0 }, new DepthMap(0)), HARBOURS.find((q) => q.name === from)!, 0, LONG_RUN); let gap = 1e9; for (let d = 0; d <= LONG_RUN; d += 20) gap = Math.min(gap, fairwayGap(region, r.x + Math.sin(r.h) * d, r.z - Math.cos(r.h) * d));
      expect(gap, `${from} ${wind}`).toBeGreaterThan(20); const T = new Traffic(3); T.update(0, wind * DEG, 0, 0, []); for (const q of T.ships) if (q.anchor) expect(beside(r, LONG_RUN, q.x, q.z, q.spec.loa / 2), `${from} ${wind} ${q.id}`).toBe(true);
    }
  }, 60_000);
  it('lies at buoys only: her wing is too low for what stands on a pontoon', () => { const b = make().b, l = ports().flatMap((p) => p.berths); expect(l.some((q) => suits(q, b.spec, b.draft))).toBe(true); expect(l.filter((q) => suits(q, b.spec, b.draft)).every((q) => q.kind === 'buoy')).toBe(true); });
  it('is believed at her speed, and nobody else is', () => { const { b } = aloft(300, 197), p = b.pack(); expect(p).toHaveLength(36); expect(cleanPack('racer', p, H)).not.toBeNull(); const v = (q: number[] | null) => q && Math.hypot(q[7], q[8], q[9]); expect(v(cleanPack('racer', p, H))).toBeCloseTo(197, 0); expect(v(cleanPack('seaplane', p, H)) ?? 0).toBeLessThan(120); expect(pace(1000, 200)).toBeLessThan(pace(1000, 60)); });
  it('looks like the seaplane to versions that do not know her', () => {
    const me = { ...cleanMember({ name: 'A', boat: 'racer', fly: 1, soar: 1, swift: 1 }, 'a') }, old = { ...cleanMember({ name: 'B', boat: 'laser', fly: 1, soar: 1 }, 'b') }, info = (o: Partial<StartInfo>) => ({ mode: 'cruise', boat: null, entries: [me, old], ...o }) as StartInfo;
    const heard = earlier({ k: 'start', info: info({}) }, old) as { info: StartInfo }; expect(heard.info.entries.map((q) => q.boat)).toEqual(['seaplane', 'laser']); expect(assign(info({ boat: 'racer' })).entries.map((q) => q.boat)).toEqual(['racer', 'laser']); expect(assign(info({ mode: 'race' })).entries[0].boat).toBe('laser');
    const { b, E } = aloft(300, 197); E.coolant = 80; const s = b.pack(), st = earlier({ k: 'st', b: [{ id: 'a', t: 1, s }] } as never, old) as unknown as { b: { s: number[] }[] }, q = cleanPack('seaplane', st.b[0].s, H); expect(q).not.toBeNull(); expect(q!.slice(0, 3)).toEqual(s.slice(0, 3)); expect(Math.hypot(q![7], q![8], q![9])).toBeLessThan(110.1); expect(st.b[0].s[30]).toBeGreaterThanOrEqual(0);
  });
  it('shows others how hot she is', () => { const { b, E } = aloft(300, 180), m = new BoatSim('m', 'racer', noUpgrades()); E.coolant = 88; { const e = sea(); for (let i = 0; i < 240; i++) m.mirror(b.pack(), 0, DT, e); } expect((m.engine as Racer).coolant).toBeCloseTo(88, 0); expect(clamp(m.pack()[30], -1, 0)).toBeCloseTo(-0.68, 1); });
});
