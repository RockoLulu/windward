import { describe, expect, it } from 'vitest';
import { deckOf, route } from '../src/game/deck.ts';
import { places, stationsOf } from '../src/game/stations.ts';
import { BoatSim } from '../src/sim/boat.ts';
import { BOATS, BOAT_IDS, SAILING, noUpgrades, type Upgrades } from '../src/sim/boats.ts';
import { DEG, KN, clamp } from '../src/sim/math.ts';
import { steerTo } from '../src/sim/pilot.ts';
import { DETENT, REST, RIB_UPGRADES, TOP_SPEED, leverAt, leverPos } from '../src/sim/rib.ts';
import { DepthMap, terrainHeight } from '../src/sim/world.ts';
import { Wash } from '../src/sim/wash.ts';
import { Env } from '../src/sim/weather.ts';

const map = new DepthMap(0), DT = 1 / 120;
/** Steady wind; without waves unless asked for. */
function sea(knots: number, waves = false) {
  const e = new Env({ seed: 3, weather: 'fair', windFrom: 0, hour: 12, dayRate: 0 }, map); e.weatherAt = () => ({ wind: knots / KN, gust: 0, cloud: 0, rain: 0, vis: 1e4, storm: 0, swell: 0 }); e.gustAt = () => 0;
  const set = e.setTime.bind(e); e.setTime = (t) => { set(t); if (!waves) e.waves.amp.fill(0); }; return e;
}
function rib(motor: number, up: Partial<Upgrades> = {}) { const b = new BoatSim('r', 'rib', { ...noUpgrades(), ...up }); b.place(0, 0, 90 * DEG, 0); b.c.motor = motor; return b; }
function run(b: BoatSim, env: Env, secs: number, each?: (t: number) => void) { for (let i = 0; i < secs / DT; i++) { if (i % 2 === 0) { env.setTime(env.t + 2 * DT); env.meanFrom = 0; } each?.(i * DT); b.step(DT, env); b.x = b.z = 0; } }
const kn = (b: BoatSim) => b.stw * KN, fine = (b: BoatSim) => [b.x, b.y, b.z, b.vx, b.vy, b.vz, b.wx, b.wy, b.wz, b.qx, b.qw, b.engine!.w, b.engine!.tilt, b.engine!.lift].every(Number.isFinite);

describe('coach RIB', () => {
  it('has an engine and no sails', () => { const b = rib(0); expect(b.sails).toHaveLength(0); expect(b.engine).not.toBeNull(); expect(BOATS.rib.engine).toBeDefined(); });
  it('goes faster with every notch of the lever, in step with what the garage says', () => {
    const v = [0.15, 0.3, 0.45, 0.6, 0.8, 1].map((m) => { const b = rib(m); run(b, sea(0.01), 32); return kn(b); });
    v.forEach((q, i) => i && expect(q).toBeGreaterThan(v[i - 1] + 1)); expect(v[0]).toBeLessThan(5.5); expect(Math.abs(v[5] - TOP_SPEED[0])).toBeLessThan(1.5);
  });
  it('climbs over her bow wave with the bow up, then levels out and planes', () => {
    const b = rib(1), env = sea(0.01); let hump = 0, on = 0; run(b, env, 25, (t) => { if (kn(b) < 14) hump = Math.max(hump, b.pitch); if (!on && kn(b) > 15) on = t; });
    expect(hump / DEG).toBeGreaterThan(5); expect(b.pitch / DEG).toBeLessThan(3.5); expect(b.engine!.plane).toBeGreaterThan(0.95); expect(on).toBeGreaterThan(2.5); expect(on).toBeLessThan(8); expect(b.y - b.cg0y).toBeGreaterThan(0.15);
    // Lever shut: she squats, and her own wave catches up.
    b.c.motor = 0; let surge = 0; run(b, env, 12, () => { surge = Math.max(surge, b.engine!.surge); }); expect(kn(b)).toBeLessThan(7); expect(surge).toBeGreaterThan(0.02);
  });
  it('turns in a few lengths at any speed, leaning in, and loses her grip in a hard turn at full speed', () => {
    const turn = (m: number) => { const b = rib(m), env = sea(0.01); run(b, env, 25); const v = kn(b); b.c.steer = 1; let lean = 0, air = 0, r = 0; run(b, env, 8, (t) => { if (t > 1) lean = Math.max(lean, b.heel); air = Math.max(air, b.engine!.vent); if (t > 5) r = b.sog / Math.abs(b.wy); }); expect(b.wy).toBeLessThan(-0.2); return { v, lean: lean / DEG, air, r }; };
    const [slow, mid, fast] = [0.2, 0.55, 1].map(turn);
    expect(slow.r).toBeLessThan(12); expect(mid.r).toBeLessThan(18); expect(fast.r).toBeGreaterThan(9); expect(fast.r).toBeLessThan(32);
    expect(mid.lean).toBeGreaterThan(6); expect(fast.lean).toBeGreaterThan(12); expect(fast.lean).toBeLessThan(40); expect(fast.air).toBeGreaterThan(0.5); expect(slow.air).toBeLessThan(0.2);
  });
  it('goes astern, and steers there by her propeller', () => {
    const b = rib(-1), env = sea(0.01); run(b, env, 15); expect(kn(b)).toBeLessThan(-3); expect(kn(b)).toBeGreaterThan(-8); const h = b.heading; b.c.steer = 1; run(b, env, 3); expect(Math.sin(b.heading - h)).toBeLessThan(-0.2);
  });
  it('hardly answers the wheel out of gear without way on, and at once with thrust', () => {
    const spin = (m: number) => { const b = rib(m); b.c.steer = 1; run(b, sea(0.01), 3); return Math.abs(b.wy); }; expect(spin(0)).toBeLessThan(0.02); expect(spin(0.35)).toBeGreaterThan(0.12);
  });
  it('drifts with the wind when stopped', () => { const b = rib(0); run(b, sea(20), 30); expect(b.sog * KN).toBeGreaterThan(0.6); expect(b.sog * KN).toBeLessThan(4); });
  it.each([[14, 1], [28, 1], [45, 0.6], [45, 0]])('stays the right way up in %s knots of wind and its sea, lever at %s', (w, m) => {
    for (const h of [0, 90, 180]) { const b = rib(m), env = sea(w, true); b.place(0, 0, h * DEG, 0); let bad = 0; run(b, env, 40, () => { steerTo(b, h * DEG); if (!fine(b)) bad++; }); expect(bad).toBe(0); expect(b.capsized).toBe(false); if (m === 1) { expect(kn(b)).toBeGreaterThan(18); expect(kn(b)).toBeLessThan(TOP_SPEED[0]); } }
  });
  it('takes the wash of a ship at speed, some of it in the air', () => {
    const env = sea(2), wash = new Wash(); env.wash = wash; const b = rib(1); run(b, env, 15); let high = -9; const y = b.y; b.place(0, 0, 90 * DEG, 18);
    for (let i = 0; i < 12 / DT; i++) { if (i % 2 === 0) { env.setTime(env.t + 2 * DT); wash.clear(); wash.add(150, -160 - env.t * 6, 0, -1, 9, 0.9, 25, 0, 170, 1); } b.step(DT, env); high = Math.max(high, b.y - y); expect(fine(b)).toBe(true); }
    expect(b.capsized).toBe(false); expect(high).toBeGreaterThan(0.1);
  });
  it('turned over she comes back by herself, with the engine stopped', () => {
    const b = rib(0), env = sea(2); run(b, env, 1); Object.assign(b, { qx: 1, qy: 0, qz: 0, qw: 0 }); b.y -= 0.2; let over = false; run(b, env, 25, () => { over ||= b.capsized; }); expect(over).toBe(true); expect(b.capsized).toBe(false); expect(Math.abs(b.heel) / DEG).toBeLessThan(15); expect(b.c.motor).toBe(0);
  });
  it('stops hard on a shoal', () => {
    let x = 0, z = 0; for (let d = 0; d < 6000 && terrainHeight(d, 0) < -0.45; d += 5) x = d; const b = rib(1), env = sea(2); b.place(x - 120, z, 90 * DEG, 0); let top = 0, aground = false; for (let i = 0; i < 40 / DT; i++) { if (i % 2 === 0) env.setTime(env.t + 2 * DT); steerTo(b, 90 * DEG); b.step(DT, env); top = Math.max(top, b.sog); aground ||= b.aground; }
    expect(aground).toBe(true); expect(b.events).toContain('ground'); expect(b.sog).toBeLessThan(top * 0.3); expect(fine(b)).toBe(true);
  });
  it('gains from every upgrade', () => {
    const v = (u: Partial<Upgrades>) => { const b = rib(1, u); run(b, sea(0.01), 7); const early = kn(b); run(b, sea(0.01), 25); return early + kn(b); }, stock = v({});
    for (const u of ['sails', 'rig', 'hull', 'bottom', 'foils'] as const) expect(v({ [u]: 3 }), u).toBeGreaterThan(stock + 0.2); expect(Object.keys(RIB_UPGRADES).sort()).toEqual(Object.keys(noUpgrades()).sort());
  });
  it('sends her whole state over the network', () => {
    const b = rib(0.7), env = sea(10, true); run(b, env, 12); const p = b.pack(), o = rib(0); expect(p).toHaveLength(b.packLength); expect(p.length).toBeLessThanOrEqual(40); o.place(0, 0, 90 * DEG, 0); for (let i = 0; i < 60; i++) o.mirror(p, 0, 1 / 60, env); expect(Math.abs(o.engine!.rpm - b.engine!.rpm)).toBeLessThan(200); expect(o.engine!.lever).toBeCloseTo(b.engine!.lever, 1);
  });
});

describe('coach RIB in the game', () => {
  it('is no sailing boat', () => { expect(BOAT_IDS).toContain('rib'); expect(SAILING).not.toContain('rib'); expect(SAILING).toEqual(BOAT_IDS.filter((id) => !BOATS[id].engine)); });
  it('has a lever with a neutral that is easy to find', () => {
    expect(leverAt(REST)).toBe(0); expect(leverAt(REST + 0.03)).toBe(0); expect(leverAt(1)).toBeCloseTo(1); expect(leverAt(0)).toBeCloseTo(-1); expect(leverAt(REST + 0.04)).toBeGreaterThan(DETENT - 1e-9); expect(leverAt(REST - 0.04)).toBeLessThan(-DETENT + 1e-9);
    for (const m of [-1, -0.5, 0, 0.2, 0.7, 1]) expect(leverAt(leverPos(m))).toBeCloseTo(m); for (let v = 0; v < 1; v += 0.01) expect(leverAt(clamp(v + 0.01, 0, 1))).toBeGreaterThanOrEqual(leverAt(v));
  });
  it('seats five, and all of them can get to each other', () => {
    const s = BOATS.rib, d = deckOf(s), l = stationsOf('rib'); expect(places(s)).toBe(5); for (const a of l) for (const b of l) if (a !== b) expect(route(d, s, a.x, a.z, b.x, b.z).length, `${a.id} to ${b.id}`).toBeGreaterThan(0);
  });
});
