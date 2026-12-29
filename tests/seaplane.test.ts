import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assign, cleanMember, earlier, type StartInfo } from '../src/net/room.ts';
import { cleanPack } from '../src/net/openwater.ts';
import { settle } from '../src/net/crewlink.ts';
import { Flight, moor } from '../src/game/flight.ts';
import { apply, encode, wings } from '../src/game/stations.ts';
import { RUN, ahead, struck } from '../src/sim/airfield.ts';
import { BoatSim } from '../src/sim/boat.ts';
import { BOATS, FLIES, RACING, noUpgrades, type Upgrades } from '../src/sim/boats.ts';
import { DEG, KN, clamp, wrap } from '../src/sim/math.ts';
import { kindOf } from '../src/sim/motors.ts';
import { CEILING, type Plane } from '../src/sim/seaplane.ts';
import { lie } from '../src/sim/mooring.ts';
import { pierLamps, pilesOf, ports, quayLamps, suits } from '../src/sim/ports.ts';
import { townLamps } from '../src/sim/schleswig.ts';
import { PLANE } from '../src/sim/seaplaneShape.ts';
import { standing } from '../src/sim/standing.ts';
import { Env } from '../src/sim/weather.ts';
import { DepthMap, HALF_X, HALF_Z, HARBOURS, REGION_IDS, setRegion, terrainHeight } from '../src/sim/world.ts';

const DT = 1 / 120, map = new DepthMap(0), figures = kindOf(BOATS.seaplane);
/** Calm, or a wind from the north of so many knots with its gusts and sea. */
function sea(kn = 0.01, gust = kn > 1 ? 0.2 : 0) { const e = new Env({ seed: 3, weather: 'fair', windFrom: 0, hour: 12, dayRate: 0 }, map); e.weatherAt = () => ({ wind: kn / KN, gust, cloud: 0, rain: 0, vis: 1e4, storm: 0, swell: kn > 1 ? kn / 25 : 0 }) as never; for (let i = 0; i < 3; i++) e.setTime(e.t + 100); return e; }
function run(b: BoatSim, e: Env, s: number, each?: (t: number) => void) { for (let i = 0; i < s / DT; i++) { if (i % 2 === 0) e.setTime(e.t + 2 * DT); b.step(DT, e); each?.(i * DT); } }
const make = (heading = 0, up: Upgrades = noUpgrades()) => { const b = new BoatSim('p', 'seaplane', up); b.place(0, 0, heading * DEG, 0); return { b, E: b.engine as Plane }; };
/** Already in the air at a height and a speed, m and m/s. */
const aloft = (h: number, v: number, flaps = 0, up = noUpgrades()) => { const q = make(0, up); q.b.y = h; q.b.vz = -v; q.b.c.flaps = q.E.flaps = flaps; q.E.wet = 0; q.b.sub = 0; q.E.aloft = 1; q.E.lifted = 1; return q; };
/** Full throttle and a little stick at sixty: seconds, metres and knots until a metre up. */
function start(kn: number, flaps = 0.5, up = noUpgrades()) { const { b, E } = make(0, up), e = sea(kn), r = { t: 0, x: 0, v: 0, b, E, e }; b.c.flaps = E.flaps = flaps; b.c.motor = 1; run(b, e, 45, (t) => { if (E.airspeed * KN > 46) b.c.stick = 0.4; if (!r.t && E.agl > 1) { r.t = t; r.x = Math.hypot(b.x, b.z); r.v = E.airspeed * KN; } }); return r; }
/** The nine numbers of the attitude are a rotation, and nothing has run away. */
const sound = (b: BoatSim) => { const R = b.R, dot = (i: number, j: number) => R[i] * R[j] + R[i + 3] * R[j + 3] + R[i + 6] * R[j + 6]; for (const i of [0, 1, 2]) { expect(dot(i, i)).toBeCloseTo(1, 6); expect(dot(i, (i + 1) % 3)).toBeCloseTo(0, 6); } expect(b.pack().every((v) => Number.isFinite(v))).toBe(true); };

beforeEach(() => { setRegion('sweden'); standing.look = null; }); afterEach(() => { standing.look = null; });

describe('the seaplane in numbers', () => {
  it('takes off in half a minute, sooner against the wind', () => {
    const calm = start(0.01), breeze = start(12); expect(calm.t).toBeGreaterThan(18); expect(calm.t).toBeLessThan(31); expect(calm.x).toBeLessThan(RUN * 0.65); expect(Math.abs(calm.v - figures.air!.off)).toBeLessThan(3); expect(breeze.t).toBeLessThan(calm.t * 0.75); expect(breeze.x).toBeLessThan(calm.x * 0.5); for (const r of [calm, breeze]) { expect(r.E.mishap).toBe(''); expect(r.E.agl).toBeGreaterThan(15); }
  }, 60_000);
  it('flies as fast as the garage says with every engine', () => { for (const [i, said] of figures.top.entries()) { const { b, E } = aloft(250, (said - 2) / KN, 0, { ...noUpgrades(), sails: i }); b.c.motor = 1; run(b, sea(), 90); expect(Math.abs(E.airspeed * KN - said), `${i}: ${(E.airspeed * KN).toFixed(1)}`).toBeLessThan(1.5); expect(Math.abs(b.vy)).toBeLessThan(0.8); } }, 60_000);
  it('cruises at three quarters of the power', () => { const { b, E } = aloft(100, 52); b.c.motor = 0.75; run(b, sea(), 90); expect(Math.abs(E.airspeed * KN - figures.air!.cruise)).toBeLessThan(2); });
  it('stalls where it should, later with flaps, and the horn sounds first', () => {
    const at = [0, 0.5, 1].map((f) => { const { b, E } = aloft(500, 45, f); b.c.stick = 0.12; let horn = 0, v = 0; run(b, sea(), 25, () => { if (E.horn && !horn) horn = E.airspeed * KN; if (!v && E.stall > 0.3) v = E.airspeed * KN; }); expect(horn, `horn ${f}`).toBeGreaterThan(v); return v; });
    expect(at[0]).toBeGreaterThan(54); expect(at[0]).toBeLessThan(64); expect(at[2]).toBeLessThan(at[1]); expect(at[1]).toBeLessThan(at[0]); expect(Math.abs(at[2] - figures.air!.stall), at.map((v) => v.toFixed(1)).join()).toBeLessThan(3);
  });
  it('glides about eight to one, and six to one with full flaps', () => { const ratio = (f: number) => { const { b } = aloft(900, 40, f); b.c.stick = -0.3; const e = sea(); run(b, e, 20); const y = b.y, z = b.z; run(b, e, 20); return Math.abs(b.z - z) / (y - b.y); }; const clean = ratio(0), full = ratio(1); expect(clean).toBeGreaterThan(7.2); expect(clean).toBeLessThan(9.5); expect(full).toBeGreaterThan(5); expect(full).toBeLessThan(7); });
  it('turns as fast as the bank and the speed say, without slipping', () => { for (const steer of [0.5, 1]) { const { b, E } = aloft(300, 50); b.c.motor = 0.85; b.c.steer = steer; const e = sea(); run(b, e, 10); let s = 0, h = b.heading; const y = b.y; run(b, e, 10, () => { s += wrap(b.heading - h); h = b.heading; }); const said = (9.81 / E.airspeed) * Math.tan(b.heel); expect(b.heel).toBeGreaterThan(20 * DEG); expect(Math.abs(s / 10 / said - 1)).toBeLessThan(0.08); expect(Math.abs(E.slip)).toBeLessThan(3 * DEG); expect(Math.abs(b.y - y)).toBeLessThan(25); } });
  it('keeps her course on take-off without a hand on the stick', () => { for (const [from, lim] of [[0, 3], [40, 22], [-40, 22]]) { const { b, E } = make(from), e = sea(from ? 10 : 0.01); b.c.flaps = E.flaps = 0.5; b.c.motor = 1; run(b, e, 40, () => { if (E.airspeed * KN > 57) b.c.stick = 0.4; }); expect(E.agl).toBeGreaterThan(20); expect(Math.abs(wrap(b.heading - from * DEG)), `${from}`).toBeLessThan(lim * DEG); expect(Math.abs(b.heel)).toBeLessThan(2 * DEG); } });
  it('levels out when the stick is let go', () => { const { b } = aloft(300, 50); b.c.motor = 0.75; b.c.steer = -1; b.c.stick = 0.4; const e = sea(); run(b, e, 6); expect(b.heel).toBeLessThan(-30 * DEG); b.c.steer = b.c.stick = 0; run(b, e, 6); expect(Math.abs(b.heel)).toBeLessThan(4 * DEG); expect(Math.abs(b.vy)).toBeLessThan(1); });
  it('comes off the water and climbs better with everything fitted', () => { const best = start(0.01, 0.5, { sails: 3, rig: 3, hull: 3, bottom: 3, foils: 3, gear: 3 }), stock = start(0.01); expect(best.t).toBeLessThan(stock.t * 0.6); expect(best.E.agl).toBeGreaterThan(stock.E.agl * 1.5); });
  it('carries six: a longer run, but she gets off', () => { const { b, E } = make(), e = sea(); b.hands = Array.from({ length: 6 }, () => ({ x: 0, y: 1.4, z: 0 })); expect(E.mass).toBe(make().E.mass + 200); b.c.flaps = E.flaps = 0.5; b.c.motor = 1; let off = 0; run(b, e, 60, (t) => { if (E.airspeed * KN > 50) b.c.stick = 0.4; if (!off && E.agl > 1) off = t; }); expect(off).toBeGreaterThan(28); expect(off).toBeLessThan(50); }, 30_000);
});

describe('flying by hand', () => {
  it('recovers from a stall with the stick forward and power', () => {
    const { b, E } = aloft(600, 45), e = sea(); b.c.stick = 0.5; let worst = 0; run(b, e, 14, () => { worst = Math.max(worst, E.stall); }); expect(worst).toBeGreaterThan(0.5); const y = b.y;
    b.c.stick = -0.3; b.c.motor = 1; run(b, e, 4); b.c.stick = 0; run(b, e, 8); expect(E.stall).toBeLessThan(0.05); expect(b.vy).toBeGreaterThan(-1.5); expect(y - b.y).toBeLessThan(180);
  });
  it('gets through a loop, a roll and a spin with a sound attitude', () => {
    for (const [name, fly] of [['loop', (b: BoatSim) => { b.c.stick = 1; }], ['roll', (b: BoatSim) => { b.c.steer = 1; }], ['spin', (b: BoatSim, t: number) => { b.c.motor = 0; b.c.stick = 1; b.c.pedals = t > 5 ? 1 : 0; }]] as const) { const { b } = aloft(900, 68), e = sea(); b.c.assist = false; b.c.motor = 1; let low = 1; run(b, e, 12, (t) => { fly(b, t); low = Math.min(low, b.R[4]); }); sound(b); expect(low, name).toBeLessThan(name === 'spin' ? 0.8 : -0.8); }
  });
  /** Somebody with ordinary hands: sees where she was a quarter of a second ago and moves the stick ten times a second. */
  it('can be flown with the real rudder: up, round and down again', () => {
    const { b, E } = make(), e = sea(8); b.c.assist = false; b.c.flaps = E.flaps = 0.5; b.c.motor = 1; const seen: number[][] = []; let n = 0, phase = 'run', bank = 0, vs = 0, worst = 0, t1 = 0;
    run(b, e, 240, (t) => {
      if (n++ % 12) return; seen.push([b.heel, b.vy, E.slip, wrap(b.heading), E.airspeed * KN, b.pitch, b.wz, E.agl]); if (seen.length < 4) return; const [heel, vy, slip, hdg, kn, pitch, turn, agl] = seen[seen.length - 3], wet = !E.airborne;
      if (phase === 'run' && agl > 60) { phase = 'round'; b.c.flaps = 0; } if (phase === 'round' && agl > 150) { b.c.motor = 0.6; phase = 'turn'; t1 = t; } if (phase === 'turn' && t > t1 + 40 && Math.abs(hdg) < 0.2) { phase = 'down'; b.c.motor = 0.15; b.c.flaps = 1; } if (phase === 'down' && agl < 6) { phase = 'flare'; b.c.motor = 0; }
      bank = phase === 'turn' ? 0.45 : clamp(-hdg, -0.3, 0.3) * (agl > 15 ? 1 : 0); vs = phase === 'run' ? 2 : phase === 'round' ? 2.5 : phase === 'turn' ? 0 : phase === 'down' ? (kn > 66 ? -2 : -3) : -0.6; if (E.airborne) worst = Math.max(worst, Math.abs(heel));
      b.c.steer = clamp(Math.round((bank - heel) * 1.6 * 20) / 20, -1, 1); b.c.pedals = wet ? clamp(-hdg * 1.5, -1, 1) : clamp(slip * 3, -1, 1);
      b.c.stick = wet ? (phase === 'run' ? (kn > 52 ? 0.35 : 0.1) : 0.3) : clamp(((vs - vy) * 1.6 * DEG + (phase === 'flare' ? 4 * DEG : 0) - (pitch - (phase === 'flare' ? 3 * DEG : 0)) * 0.05) * 5 - turn * 0.6, -0.8, 0.8);
    });
    expect(phase).toBe('flare'); expect(E.mishap).toBe(''); expect(b.capsized).toBe(false); expect(E.airborne).toBe(false); expect(worst).toBeLessThan(50 * DEG); expect(b.sog).toBeLessThan(6);
  }, 60_000);
});

describe('on the water', () => {
  it('lands in calm and in wind when she is held off', () => {
    for (const kn of [0.01, 12, 20]) { const { b, E } = aloft(60, 33, 1), e = sea(kn); b.c.motor = 0.25; let down = 0; run(b, e, 70, (t) => { b.c.stick = E.agl > 7 ? -0.2 : down || E.wet > 0.05 ? 0.1 : -0.04; if (E.agl < 2.5) b.c.motor = 0; if (!down && E.wet > 0.02) down = t; }); expect(down, `${kn}`).toBeGreaterThan(5); expect(E.mishap, `${kn} kn`).toBe(''); expect(b.capsized).toBe(false); expect(b.stw).toBeLessThan(3); }
  }, 30_000);
  it('ends a dive into the sea as a crash', () => { const { b, E } = aloft(30, 50); b.c.assist = false; b.c.stick = -1; run(b, sea(), 8); expect(['hard', 'water']).toContain(E.mishap); expect(b.events).toContain('crash'); sound(b); });
  it('turns into the wind by herself like a weathercock', () => { const { b } = make(90), e = sea(12); run(b, e, 60); expect(Math.abs(wrap(b.heading - b.wind.from))).toBeLessThan(25 * DEG); });
  it('taxies and turns on her water rudders', () => { const { b } = make(0), e = sea(); b.c.motor = 0.15; run(b, e, 25); expect(b.stw * KN).toBeGreaterThan(3); expect(b.stw * KN).toBeLessThan(12); b.c.steer = 1; run(b, e, 25); expect(Math.abs(wrap(b.heading))).toBeGreaterThan(1.5); });
  it('keeps her numbers in a gale, afloat and in the air', () => { for (const h of [0, 200]) { const { b } = h ? aloft(h, 50) : make(90), e = sea(45, 0.5); b.c.motor = h ? 0.8 : 0; run(b, e, 60, () => { if (Math.abs(b.wx) + Math.abs(b.wy) + Math.abs(b.wz) > 12) throw new Error('spinning'); }); sound(b); expect(Math.hypot(b.vx, b.vy, b.vz)).toBeLessThan(100); if (h) expect((b.engine as Plane).mishap).toBe(''); } }, 30_000);
});

describe('limits of the world', () => {
  it('holds heading and height for as long as it is asked to', () => { const { b, E } = aloft(200, 50), e = sea(18); b.c.motor = 0.75; run(b, e, 20, () => E.hold(0.8)); let off = 0, high = 0; const y = E.level!; run(b, e, 60, () => { E.hold(0.8); off = Math.max(off, Math.abs(wrap(b.heading - 0.8))); high = Math.max(high, Math.abs(b.y - y)); }); expect(off).toBeLessThan(6 * DEG); expect(high).toBeLessThan(15); });
  it('levels off below the ceiling', () => { const { b, E } = aloft(CEILING - 150, 45); b.c.motor = 1; b.c.stick = 1; let top = 0; run(b, sea(), 150, () => { top = Math.max(top, b.y); }); expect(top).toBeLessThan(CEILING + 40); expect(E.stall).toBeLessThan(0.3); }, 30_000);
  it('turns her round before the edge, with the stick let go or held the other way', () => { for (const steer of [0, 0.3]) { const { b } = aloft(400, 58), e = sea(); b.z = -HALF_Z + 900; b.c.motor = 0.9; b.c.steer = steer; let far = -1e9; run(b, e, 60, () => { far = Math.max(far, Math.abs(b.x) - HALF_X, Math.abs(b.z) - HALF_Z); }); expect(far).toBeLessThan(0); } });
  it('finds water to take off from at every harbour', () => {
    for (const region of REGION_IDS) { setRegion(region); const m = new DepthMap(0), e = new Env({ seed: 3, region, weather: 'fair', windFrom: 4.4, hour: 12, dayRate: 0 }, m); for (const h of HARBOURS) { const r = moor(e, h, 0), far = Math.hypot(r.x - h.x, r.z - h.z); expect(r.run, h.name).toBeGreaterThanOrEqual(RUN); expect(far, h.name).toBeLessThan(/* Redgate lies up a winding gorge. */ region === 'desert' ? 1900 : 1800); expect(m.heightAt(r.x, r.z)).toBeLessThan(-1.4); const l = [0, 1, 2, 3, 4, 5].map((i) => moor(e, h, i)); for (const a of l) for (const c of l) if (a !== c) expect(Math.hypot(a.x - c.x, a.z - c.z), h.name).toBeGreaterThan(16); } }
  }, 60_000);
});

describe('what stands in the way', () => {
  it('trees, houses, masts and hulls', () => {
    const { b } = aloft(20, 50); expect(struck(b, [b], [])).toBe(''); b.updateRot(); standing.look = (x) => (x > 5 ? { top: 25, kind: 'tree' } : null); expect(struck(b, [b], [])).toBe('tree'); standing.look = (_, z) => (z < -2 ? { top: 25, kind: 'house' } : null); expect(struck(b, [b], [])).toBe('house'); standing.look = null;
    const s = new BoatSim('s', 'swan60'); s.place(1, 0, 0, 0); expect(struck(b, [b, s], [])).toBe('mast'); s.place(60, 0, 0, 0); expect(struck(b, [b, s], [])).toBe('');
  });
  it('says so when a boat lies in the way of the take-off', () => {
    const { b } = make(), s = new BoatSim('s', 'swan60'), f = new Flight({ player: b, boats: [b, s], env: sea(), ships: [], craft: [], helm: { hold: null, steer: 0, stick: 0 }, toast: () => {}, cut: () => {}, mine: () => true, found: () => false });
    s.place(b.x + 3, b.z - 300, 0, 0); expect(f.advise(false)).toMatch(/in the way/); s.place(b.x + 60, b.z - 300, 0, 0); expect(f.advise(false)).toMatch(/^Full throttle/); s.place(b.x, b.z + 100, 0, 0); expect(f.advise(false)).toMatch(/^Full throttle/);
  });
  it('puts her back on open water after a crash, and warns before the hill', () => {
    const land = (() => { for (let x = -4000; x < 4000; x += 50) for (let z = -4000; z < 4000; z += 50) if (terrainHeight(x, z) > 40) return { x, z }; throw new Error('no hill'); })(), { b, E } = aloft(50, 50), e = sea(); b.x = land.x; b.z = land.z + 300; b.y = 30; expect(ahead(b)).toBeLessThan(12);
    const said: string[] = [], f = new Flight({ player: b, boats: [b], env: e, ships: [], craft: [], helm: { hold: 1, steer: 1, stick: 1 }, toast: (s) => said.push(s), cut: () => {}, mine: () => true, found: () => false }); E.crash('land'); for (let i = 0; i < 60 * 6; i++) f.fixed(1 / 60);
    expect(E.mishap).toBe(''); expect(map.heightAt(b.x, b.z)).toBeLessThan(-1.4); expect(b.sog).toBe(0); expect(said.length).toBe(1);
  });
});

describe('with friends', () => {
  it('comes over the network smoothly at full speed and in a turn', () => {
    const { b, E } = aloft(300, 60), e = sea(), far = new BoatSim('q', 'seaplane'); b.c.motor = 1; let p = b.pack(), t0 = 0, gap = 0, jump = 0; expect(p.length).toBe(b.packLength); far.mirror(p, 0, 2, e); let was = [far.x, far.y, far.z];
    run(b, e, 24, (t) => { b.c.steer = t > 8 ? 1 : 0; b.c.stick = t > 14 ? 0.4 : 0; if (t - t0 > 1 / 12) { p = cleanPack('seaplane', b.pack(), [HALF_X, HALF_Z])!; t0 = t; } far.mirror(p, t - t0, DT, e); if (t > 2) { gap = Math.max(gap, Math.hypot(far.x - b.x, far.y - b.y, far.z - b.z)); jump = Math.max(jump, Math.hypot(far.x - was[0] - b.vx * DT, far.y - was[1] - b.vy * DT, far.z - was[2] - b.vz * DT)); } was = [far.x, far.y, far.z]; });
    expect(E.airspeed * KN).toBeGreaterThan(80); expect(gap).toBeLessThan(3); expect(jump).toBeLessThan(0.12); expect(Math.abs(wrap(far.heading - b.heading))).toBeLessThan(6 * DEG); expect(Math.abs(wrap(far.heel - b.heel))).toBeLessThan(8 * DEG); sound(far);
  });
  it('lets the plane fly in open water and nobody else', () => {
    const half: [number, number] = [HALF_X, HALF_Z], { b } = aloft(1400, 62), p = b.pack(); expect(cleanPack('seaplane', p, half)).toEqual(p.map((v, i) => (i > 2 && i < 7 ? expect.closeTo(v, 3) : v))); const bad = (i: number, v: number) => { const q = p.slice(); q[i] = v; return cleanPack('seaplane', q, half); };
    expect(bad(1, 2500)).toBeNull(); expect(bad(1, -80)).toBeNull(); expect(bad(7, 200)).toBeNull(); expect(bad(8, 900)![8]).toBeLessThanOrEqual(60); expect(bad(0, NaN)).toBeNull(); expect(cleanPack('seaplane', p.slice(0, 30), half)).toBeNull(); const r = new BoatSim('r', 'rib'), s = r.pack(); s[1] = 300; expect(cleanPack('rib', s, half)).toBeNull();
  });
  it('gives older versions a boat they know', () => {
    const m = (id: string, boat: string, fly?: number) => cleanMember({ name: id, boat, fly, share: 1 }, id), l = [m('a', 'seaplane', 1), m('b', 'laser')]; expect(l[1].fly).toBeUndefined(); const env = {} as StartInfo['env'], info = (o: Partial<StartInfo>): StartInfo => ({ mode: 'cruise', env, race: null, oneDesign: true, boat: null, at: 0, entries: l, ...o });
    const heard = earlier({ k: 'start', info: info({}) }) as { info: StartInfo }; expect(heard.info.entries.map((q) => q.boat)).toEqual(['rib', 'laser']); expect(l[0].boat).toBe('seaplane'); const one = assign(info({ boat: 'seaplane' })); expect(one.boat).toBeNull(); expect(one.entries.map((q) => q.boat)).toEqual(['seaplane', 'laser']); expect(assign(info({ boat: 'seaplane', entries: [l[0]] })).boat).toBe('seaplane');
    const race = assign(info({ mode: 'race' })); expect(race.entries.some((q) => FLIES(q.boat))).toBe(false); expect(RACING).not.toContain('seaplane'); expect(settle([l[0], { ...l[1], with: 'a' }], null)[1].with).toBeUndefined(); expect(settle([l[0], { ...l[1], fly: 1, with: 'a' }], null)[1].with).toBe('a');
    // Her report starts like that of the RIB they draw in her place.
    expect(new BoatSim('x', 'rib').packLength).toBeLessThanOrEqual(new BoatSim('y', 'seaplane').packLength);
  });
  it('carries stick, pedals and flaps where others have sheets', () => { const { b } = make(), c = b.c, v = wings({ ...c, flaps: 0.5, motor: 0.7, assist: false, skegs: true }, 0.3, -0.4, 0.2, 13); expect(v.length).toBe(encode(c, 0).length); apply(c, v, () => true, b.spec); expect([c.stick, c.pedals, c.flaps, c.motor, c.assist, c.skegs]).toEqual([-0.4, 0.2, 0.5, 0.7, false, true]); });
});

describe('at the quay', () => {
  it('no pile and no lamp stands in her wing or tail, at any port and wherever she comes alongside', () => {
    const count: Record<string, number> = {};
    for (const region of REGION_IDS) { setRegion(region); const tops: [number, number, number][] = [];
      for (const s of ports().flatMap((p) => p.stages)) { const n = Math.max(2, Math.round(s.len / 12.5)), u = Math.sin(s.h), v = -Math.cos(s.h); for (const d of pilesOf(s)) tops.push([s.x + u * d + v * (s.w / 2 - 0.42), s.z + v * d - u * (s.w / 2 - 0.42), 2.95]); for (let i = 0; i < n; i++) { const d = ((i + 0.5 - n / 2) * s.len) / n + 1.4; tops.push([s.x + u * d, s.z + v * d, 1.9]); } }
      if (region === 'schlei') { for (const l of townLamps()) tops.push([l.x, l.z, l.y + l.h]); for (const [x, z] of quayLamps()) tops.push([x, z, 5.15]); for (const high of [true, false]) for (const [x, z] of pierLamps(high)) tops.push([x, z, 3.05]); }
      for (const p of ports()) { const b = make().b, quays = p.berths.filter((q) => q.kind === 'quay' && suits(q, b.spec, b.draft)); count[p.harbour.name] = quays.length;
        for (const q of quays) for (const turn of [0, Math.PI]) for (let off = -q.len / 2; off <= q.len / 2; off += 0.5) {
          b.place(q.x + Math.sin(q.h) * off + q.nx * 3, q.z - Math.cos(q.h) * off + q.nz * 3, q.h + turn, 0); const l = lie(q, b), f = Math.sin(l.h), g = -Math.cos(l.h), name = `${p.harbour.name} ${q.id} ${off}`; expect(Math.abs((l.x - q.x) * Math.sin(q.h) - (l.z - q.z) * Math.cos(q.h)), name).toBeLessThan(q.len / 2 - 4);
          for (const [x, z, top] of tops) { const dx = x - l.x, dz = z - l.z, along = dx * f + dz * g, out = Math.abs(dx * g - dz * f), W = PLANE.wing, T = PLANE.tailplane;
            if (out < PLANE.span / 2 + 0.5 && along < W.le + 0.5 && along > W.le - W.chord - 0.5) expect(top, `${name}: wing ${along.toFixed(2)} ${out.toFixed(2)}`).toBeLessThan(W.y - 0.15);
            if (out < T.half + 0.3 && along < T.le + 0.3 && along > PLANE.tail - 0.3) expect(top, `${name}: tail`).toBeLessThan(T.y - 0.1); if (out < 1.95 && along < PLANE.nose && along > PLANE.tail) expect(top, `${name}: floats`).toBeLessThan(0); }
        } } }
    console.log(JSON.stringify(count)); for (const [name, n] of Object.entries(count)) expect(n, name).toBeGreaterThan(0);
  });
});
