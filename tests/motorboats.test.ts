import { afterEach, describe, expect, it } from 'vitest';
import { cleanPack } from '../src/net/openwater.ts';
import { BoatSim } from '../src/sim/boat.ts';
import { BOATS, airDraft, noUpgrades, type BoatId } from '../src/sim/boats.ts';
import { Coxswain } from '../src/sim/coxswain.ts';
import type { Skill } from '../src/sim/ai.ts';
import type { Jet } from '../src/sim/jetski.ts';
import { DEG, KN } from '../src/sim/math.ts';
import { Tie, fend, lie } from '../src/sim/mooring.ts';
import { kindOf } from '../src/sim/motors.ts';
import { ports, suits } from '../src/sim/ports.ts';
import { Race, layCourse, newRacer, type CourseKind } from '../src/sim/race.ts';
import { Env, type WeatherId } from '../src/sim/weather.ts';
import { DepthMap, REGION_IDS, SEAMARKS, setRegion, terrainHeight, type RegionId } from '../src/sim/world.ts';
import type { Twin } from '../src/sim/yacht.ts';

const DT = 1 / 120, map = new DepthMap(0);
/** Flat water without wind, or a steady wind of so many knots with its sea. */
function sea(kn = 0.01) { const e = new Env({ seed: 3, weather: 'fair', windFrom: 0, hour: 12, dayRate: 0 }, map); e.weatherAt = () => ({ wind: kn / KN, gust: 0, cloud: 0, rain: 0, vis: 1e4, storm: 0, swell: kn > 1 ? kn / 25 : 0 }) as never; e.gustAt = () => 0; for (let i = 0; i < 3; i++) e.setTime(e.t + 100); return e; }
function run(b: BoatSim, e: Env, s: number, each?: (t: number) => void) { for (let i = 0; i < s / DT; i++) { if (i % 2 === 0) { e.setTime(e.t + 2 * DT); e.meanFrom = 0; } b.step(DT, e); each?.(i * DT); } }
const boat = (id: BoatId, up = noUpgrades()) => { const b = new BoatSim('b', id, up); b.place(0, 0, 90 * DEG, 0); return b; };
/** Seconds until she planes and her top speed, knots. */
function sprint(id: BoatId, up = noUpgrades(), secs = id === 'yacht80' ? 80 : 25) { const b = boat(id, up), at = kindOf(b.spec).planes / KN; let t0 = 0; b.c.motor = 1; run(b, sea(), secs, (t) => { if (!t0 && b.stw > at) t0 = t; }); return { b, planes: t0, top: b.stw * KN }; }

describe.each([['yacht80', 11, 18, 18, 110, 150, 25], ['jetski', 0.4, 2.5, 4.5, 28, 50, 3]] as [BoatId, number, number, number, number, number, number][])('%s in numbers', (id, p0, p1, stop, s0, s1, still) => {
  it('planes and reaches the speed in the garage', () => { const r = sprint(id), said = kindOf(BOATS[id]).top[0]; expect(r.planes).toBeGreaterThan(p0); expect(r.planes).toBeLessThan(p1); expect(Math.abs(r.top - said)).toBeLessThan(1.2); });
  it('gets faster with every engine, as the garage says', () => { let was = 0; for (const [i, said] of kindOf(BOATS[id]).top.entries()) { const v = sprint(id, { ...noUpgrades(), sails: i }).top; expect(Math.abs(v - said), `${i}: ${v}`).toBeLessThan(1.2); expect(v).toBeGreaterThan(was + 0.5); was = v; } });
  it('stops with the engine astern, and runs on without', () => {
    const { b } = sprint(id), e = sea(); let x = b.x, t0 = 0; b.c.motor = -1; run(b, e, stop + 4, (t) => { if (!t0 && b.stw < 0.2) { t0 = t; x = b.x - x; } }); expect(t0).toBeGreaterThan(1); expect(t0).toBeLessThan(stop); expect(x).toBeGreaterThan(s0); expect(x).toBeLessThan(s1);
    const c = sprint(id).b; c.c.motor = 0; run(c, sea(), still); expect(c.stw).toBeGreaterThan(1); expect(c.stw * KN).toBeLessThan(kindOf(c.spec).top[0] * 0.5);
  });
  it('lies still at the quay and level enough', () => { const b = boat(id); run(b, sea(), 30); expect(Math.abs(b.stw)).toBeLessThan(0.1); expect(Math.abs(b.heel)).toBeLessThan(1 * DEG); expect(Math.abs(b.pitch)).toBeLessThan(4 * DEG); });
  it('comes through any sea in one piece', () => { for (const kn of [15, 35]) { const b = boat(id), e = sea(kn); b.c.motor = 1; run(b, e, 40, (t) => { b.c.steer = Math.sin(t * 0.5) * 0.5; if (b.crewWet) { b.c.righting = true; b.c.heave = 1; } expect(Number.isFinite(b.x + b.y + b.stw)).toBe(true); expect(Math.abs(b.y)).toBeLessThan(6); expect(Math.hypot(b.vx, b.vy, b.vz)).toBeLessThan(40); b.events.length = 0; }); } });
  it('goes over the network and comes back the same', () => {
    const a = sprint(id).b, z = boat(id), p = a.pack(); expect(p.length).toBe(a.packLength); expect(p.length).toBeLessThanOrEqual(40); expect(cleanPack(id, p, [5000, 5000])).not.toBeNull(); cleanPack(id, p, [5000, 5000])!.forEach((v, i) => expect(v, `${i}`).toBeCloseTo(p[i], 1));
    for (let i = 0; i < 60; i++) z.mirror(p, 0, 1 / 60, sea()); expect(z.engine!.rpm).toBeCloseTo(a.engine!.rpm, -2); expect(z.engine!.lever).toBeCloseTo(a.engine!.lever, 1); expect(z.engine!.plane).toBeCloseTo(a.engine!.plane, 1);
  });
});

/** Metres across and seconds for half a turn with the wheel hard over, and the lean into it. */
function half(id: BoatId, lever: number, steer = 1) { const b = sprint(id).b, e = sea(); b.c.motor = lever; run(b, e, id === 'yacht80' ? 10 : 2); const h = b.heading; let was = h, turned = 0, x = 0, z = 0, t0 = 0, lean = 0, zMax = 0; x = b.x; z = b.z; b.c.steer = steer; run(b, e, 45, (t) => { let d = b.heading - was; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; turned += d; was = b.heading; if (!t0) { lean = Math.max(lean, b.heel * steer); zMax = Math.max(zMax, Math.abs(b.z - z)); if (Math.abs(turned) > Math.PI) t0 = t; } }); void x; return { t: t0, across: zMax, lean: lean / DEG, b }; }
describe('turning', () => {
  it('the yacht takes her time and banks inwards a little', () => { const r = half('yacht80', 1); expect(r.t).toBeGreaterThan(14); expect(r.t).toBeLessThan(30); expect(r.across).toBeGreaterThan(110); expect(r.across).toBeLessThan(200); expect(r.lean).toBeGreaterThan(5); expect(r.lean).toBeLessThan(20); });
  it('the jetski is round in a moment, leaning hard, to both sides alike', () => { const r = half('jetski', 1), l = half('jetski', 1, -1); for (const q of [r, l]) { expect(q.t).toBeGreaterThan(1.5); expect(q.t).toBeLessThan(5); expect(q.across).toBeLessThan(45); expect(q.lean).toBeGreaterThan(20); expect(q.b.capsized).toBe(false); } });
  it('with a friend behind the rider too, without falling over', () => { const b = boat('jetski'), e = sea(12), two = () => { b.hands = [{ x: -0.26, y: 1.1, z: b.hike * 0.34 }, { x: -0.84, y: 1.15, z: b.hike * 0.34 }] as never; }; for (const lever of [0.6, 1]) { b.c.motor = lever; b.c.steer = 0; run(b, e, 10, two); expect(b.stw * KN).toBeGreaterThan(28); b.c.steer = 1; run(b, e, 8, two); expect(b.capsized).toBe(false); } });
  it('no throttle, no steering', () => { const go = (motor: number) => { const b = sprint('jetski').b, e = sea(); b.c.motor = motor; run(b, e, 0.5); const h = b.heading; b.c.steer = 1; run(b, e, 1.5); return Math.abs(Math.atan2(Math.sin(b.heading - h), Math.cos(b.heading - h))) / DEG; }; expect(go(0)).toBeLessThan(go(0.6) * 0.35); });
  it('the yacht turns on the spot at a crawl, with engines and bow thruster', () => { const b = boat('yacht80'), e = sea(); b.c.steer = 1; let sum = 0, was = b.heading; run(b, e, 40, () => { sum += Math.atan2(Math.sin(b.heading - was), Math.cos(b.heading - was)); was = b.heading; }); const E = b.engine as Twin; expect(sum / DEG).toBeGreaterThan(120); expect(Math.hypot(b.x, b.z)).toBeLessThan(8); expect(E.thruster).toBeGreaterThan(0.5); expect(E.levers[0]).toBeGreaterThan(0.1); expect(E.levers[1]).toBeLessThan(-0.1); });
  it('and creeps slowly enough for a berth', () => { const b = boat('yacht80'); b.c.motor = 0.09; run(b, sea(), 60); expect(b.stw * KN).toBeGreaterThan(1); expect(b.stw * KN).toBeLessThan(5); });
});

/** Turned over by this many degrees. */
const tip = (b: BoatSim, deg: number) => { const a = (deg * DEG) / 2, h = Math.PI / 4 - b.heading / 2; b.qx = Math.sin(a) * Math.cos(h); b.qy = Math.cos(a) * Math.sin(h); b.qz = Math.sin(a) * Math.sin(h); b.qw = Math.cos(a) * Math.cos(h); };
describe('upside down', () => {
  it('the rider of a jetski swims, rolls her over and climbs back on, but not by doing nothing', () => {
    for (const deg of [95, 178]) { const b = boat('jetski'), e = sea(12), said: string[] = []; tip(b, deg); run(b, e, 12, () => said.push(...b.events.splice(0))); expect(said).toContain('capsize'); expect(b.crewWet && b.capsized).toBe(true); expect(b.climb).toBe(0); expect((b.engine as Jet).lever).toBe(0); expect(b.engine!.rpm).toBeLessThan(50);
      let t0 = 0; run(b, e, 30, (t) => { if (!t0) { b.c.righting = true; if (b.climb === 1) b.c.heave = 1; } if (b.events.splice(0).includes('righted')) t0 = t; }); expect(t0).toBeGreaterThan(5); expect(t0).toBeLessThan(25); expect(b.capsized || b.crewWet).toBe(false); expect(b.engine!.rpm).toBeGreaterThan(500); b.c.motor = 1; run(b, e, 5); expect(b.stw * KN).toBeGreaterThan(15); }
  });
  it('the yacht is pulled upright after a while', () => { const b = boat('yacht80'), e = sea(), said: string[] = []; tip(b, 178); run(b, e, 60, () => said.push(...b.events.splice(0))); expect(said).toEqual(['capsize', 'righted']); expect(Math.abs(b.heel)).toBeLessThan(5 * DEG); });
});

describe('harbours and bridges', () => {
  afterEach(() => setRegion('sweden'));
  it('has a place for the yacht in every harbour, where she lies free of the quay', () => {
    const draft = boat('yacht80').draft; expect(draft).toBeGreaterThan(1.5); expect(draft).toBeLessThan(2.1);
    for (const r of REGION_IDS) { setRegion(r); for (const p of ports()) {
      const l = p.berths.filter((b) => suits(b, BOATS.yacht80, draft)); expect(l.length, p.harbour.name).toBeGreaterThan(0); expect(p.berths.length).toBeLessThanOrEqual(32); if (r !== 'schlei') expect(l.filter((b) => b.kind === 'quay').length, p.harbour.name).toBe(2);
      for (const b of p.berths) if (b.long) { expect(suits(b, BOATS.swan60, 1)).toBe(false); const s = new BoatSim('y', 'yacht80'), q = lie(b, s); s.place(q.x, q.z, q.h); fend(s, 1 / 60); expect(Tie.at(s, b.id), p.harbour.name).not.toBeNull(); expect(Math.hypot(s.x - q.x, s.z - q.z), p.harbour.name).toBeLessThan(0.3); }
    } }
  });
  it('knows how high she stands', () => { expect(airDraft(BOATS.yacht80)).toBeGreaterThan(6); expect(airDraft(BOATS.jetski)).toBeLessThan(2); expect(airDraft(BOATS.rib)).toBeLessThan(3.5); expect(airDraft(BOATS.swan60)).toBe(BOATS.swan60.mast.height); });
});

describe('courses', () => {
  afterEach(() => setRegion('sweden'));
  it.each(['yacht80', 'jetski'] as BoatId[])('for %s are clear of land, shoals and buoys in every region', (id) => {
    const draft = boat(id).draft; for (const r of REGION_IDS) { setRegion(r); for (const course of ['wl', 'tri'] as CourseKind[]) for (const n of [2, 6]) for (let w = 0; w < 360; w += 15) {
      const cfg = { course, laps: 1, length: 1, countdown: 60, match: n === 2, entries: n }, c = layCourse(Array(n).fill(id), cfg, w * DEG), race = new Race(cfg, c), pts = [c.pin, c.boat, ...c.marks, ...Array.from({ length: n }, (_, i) => race.slot(i, BOATS[id]))];
      for (const p of pts) { for (const m of SEAMARKS) if (!m.roads) expect(Math.hypot(m.x - p.x, m.z - p.z), `${r} ${course} ${w}`).toBeGreaterThan(60); for (let a = 0; a < 360; a += 30) expect(terrainHeight(p.x + Math.sin(a) * 100, p.z + Math.cos(a) * 100), `${r} ${course} ${w} ${n}`).toBeLessThan(-draft - 1.5); }
    } }
  });
});

/** A race of computer drivers from the first signal to the last finisher. */
function contest(id: BoatId, skills: Skill[], course: CourseKind, weather: WeatherId, region: RegionId, seed: number, foul = false) {
  setRegion(region); const n = skills.length, wf = seed * 47 * DEG, C = { course, laps: 1, length: 1, countdown: 60, match: n === 2, entries: n }, env = new Env({ seed, region, weather, windFrom: wf, hour: 12, dayRate: 0 }, new DepthMap(wf)), race = new Race(C, layCourse(Array(n).fill(id), C, wf)), said: string[] = [];
  const cox = skills.map((k, i) => { const b = new BoatSim(`r${i}`, id, noUpgrades()), s = race.slot(i, b.spec); env.wind(s.x, s.z, b.wind); b.place(s.x, s.z, s.heading, 0); const r = newRacer(b.id, b.id, b, true, true); race.racers.push(r); return new Coxswain(r, race, k, seed * 31 + i * 17); });
  for (let i = 0; i < 480 / DT && race.racers.some((r) => r.finish === null); i++) { if (i % 2 === 0) { env.setTime(i * DT); race.update(i * DT - 60); race.contacts(); for (const m of race.msgs.splice(0)) said.push(`${m.to}: ${m.text}`); if (foul && race.t > 30) { foul = false; race.penalise(race.racers[0], 'Rule 9'); } for (const k of cox) k.update(2 * DT); } for (const r of race.racers) { r.boat.step(DT, env); r.boat.events.length = 0; } }
  setRegion('sweden'); return { t: race.racers.map((r) => r.finish), said, started: race.racers.map((r) => r.started) };
}
describe('computer drivers', () => {
  it.each([['yacht80', 'wl', 'fair', 'sweden'], ['jetski', 'tri', 'light', 'caribbean'], ['rib', 'wl', 'fresh', 'schlei']] as [BoatId, CourseKind, WeatherId, RegionId][])('%s: a race of two to four minutes, the better ones ahead, nobody over early', (id, course, weather, region) => {
    const { t, said } = contest(id, ['club', 'national', 'olympic'], course, weather, region, 5); for (const v of t) { expect(v).not.toBeNull(); expect(v).toBeGreaterThan(95); expect(v).toBeLessThan(290); } expect(t[2]!).toBeLessThan(t[1]! - 4); expect(t[1]!).toBeLessThan(t[0]! - 4); expect(said.filter((s) => /Over early/.test(s))).toEqual([]); expect(said.filter((s) => /Penalty\./.test(s)).length).toBeLessThan(2);
  });
  it.each(['yacht80', 'jetski'] as BoatId[])('%s takes its penalty turn and finishes', (id) => { const { t, said } = contest(id, ['olympic', 'olympic'], 'wl', 'fair', 'sweden', 3, true); expect(said).toContain('r0: Penalty cleared'); expect(t[0]).not.toBeNull(); expect(t[0]!).toBeGreaterThan(t[1]! + 3); });
});
