import { describe, expect, it } from 'vitest';
import { BoatSim } from '../src/sim/boat.ts';
import { BOAT_IDS, noUpgrades, type BoatId } from '../src/sim/boats.ts';
import { DEG, KN, wrap } from '../src/sim/math.ts';
import { steerTo } from '../src/sim/pilot.ts';
import { DepthMap } from '../src/sim/world.ts';
import { Env, type EnvConfig } from '../src/sim/weather.ts';

const map = new DepthMap(0);
const cfg: EnvConfig = { seed: 3, weather: 'fair', windFrom: 0, hour: 12, dayRate: 0 };
const DT = 1 / 120;

function steady(knots: number) {
  const env = new Env(cfg, map);
  env.weatherAt = () => ({ wind: knots / KN, gust: 0, cloud: 0, rain: 0, vis: 1e4, storm: 0, swell: 0 });
  env.gustAt = () => 0;
  return env;
}
function sail(b: BoatSim, env: Env, secs: number, twa: number | null, each?: (t: number) => void) {
  for (let i = 0; i < secs / DT; i++) {
    if (i % 4 === 0) { env.setTime(env.t + 4 * DT); env.meanFrom = 0; }
    if (twa !== null) steerTo(b, wrap(b.wind.from - twa * DEG));
    b.step(DT, env);
    b.x = b.z = 0;
    each?.(i * DT);
  }
}
function boat(id: BoatId, twa: number, v = 2) {
  const b = new BoatSim('t', id);
  Object.assign(b.c, { autoTrim: true, autoHike: true });
  b.place(0, 0, -twa * DEG, v);
  return b;
}

describe('hydrostatics', () => {
  it.each(BOAT_IDS)('%s floats upright on its lines', (id) => {
    const env = steady(0.5), b = boat(id, 90, 0);
    b.c.autoHike = false; b.c.sheet = 1; b.c.autoTrim = false;
    sail(b, env, 25, null);
    expect(Math.abs(b.heel)).toBeLessThan(4 * DEG);
    expect(Math.abs(b.y - b.cg0y)).toBeLessThan(0.12 * b.spec.hull.fBow + 0.05);
  });
  it.each(['j70', 'comfortina39', 'swan60'] as BoatId[])('%s rights itself from a knockdown', (id) => {
    const env = steady(3), b = boat(id, 90, 0);
    b.c.autoTrim = false; b.c.sheet = 1; b.c.autoHike = false;
    const a = Math.PI / 2, h = 95 * DEG / 2;
    b.qx = Math.sin(h) * Math.cos(a / 2); b.qw = Math.cos(h) * Math.cos(a / 2); b.qy = 0; b.qz = 0;
    sail(b, env, 25, null);
    expect(Math.abs(b.heel)).toBeLessThan(20 * DEG);
  });
});

describe('daggerboard', () => {
  it('stops leeway: raising it upwind sends a Laser sideways', () => {
    const env = steady(10), down = boat('laser', 50), up = boat('laser', 50);
    up.c.board = 1; up.board = 1;
    sail(down, env, 30, 50); sail(up, env, 30, 50);
    expect(Math.abs(down.leeway)).toBeLessThan(9 * DEG);
    expect(Math.abs(up.leeway)).toBeGreaterThan(Math.abs(down.leeway) * 2.2);
    expect(down.vmg).toBeGreaterThan(up.vmg);
  });
  it('is pure drag dead downwind', () => {
    const env = steady(8), down = boat('laser', 165), up = boat('laser', 165);
    up.c.board = 0.8; up.board = 0.8;
    sail(down, env, 40, 165); sail(up, env, 40, 165);
    expect(up.stw).toBeGreaterThan(down.stw);
  });
  it('raises the J/70 bulb, costing stability', () => {
    const env = steady(14), down = boat('j70', 60), up = boat('j70', 60);
    up.c.board = 1; up.board = 1;
    let hd = 0, hu = 0;
    for (const b of [down, up]) { b.c.autoTrim = false; b.c.sheet = 0.35; }
    sail(down, env, 20, 60, (t) => { if (t > 12) hd += Math.abs(down.heel); });
    sail(up, env, 20, 60, (t) => { if (t > 12) hu += Math.abs(up.heel); });
    expect(hu).toBeGreaterThan(hd);
    expect(up.draft).toBeLessThan(down.draft - 0.4);
  });
});

describe('capsize and recovery', () => {
  const flip = () => {
    const env = steady(18), b = boat('laser', 90);
    Object.assign(b.c, { autoHike: false, autoTrim: false, sheet: 0.1, hike: 0 });
    sail(b, env, 12, 90);
    env.weatherAt = steady(10).weatherAt;
    return { env, b };
  };
  it('a Laser goes over when nobody hikes', () => expect(flip().b.capsized).toBe(true));
  it('comes back up with weight on the board', () => {
    const { env, b } = flip();
    Object.assign(b.c, { sheet: 1, righting: true });
    let up = false;
    sail(b, env, 40, null, () => { up ||= !b.capsized; });
    expect(up).toBe(true);
  });
  it('does not come up with the board retracted', () => {
    const { env, b } = flip();
    Object.assign(b.c, { sheet: 1, righting: true, board: 1 }); b.board = 1;
    let up = false;
    sail(b, env, 25, null, () => { up ||= !b.capsized; });
    expect(up).toBe(false);
  });
});

it('rights reliably with the sheet eased, and struggles with it cleated and the mast to leeward', () => {
  const time = (sheet: number, seed: number) => {
    const env = new Env({ ...cfg, seed }, map);
    env.weatherAt = steady(18).weatherAt; env.gustAt = () => 0;
    const b = new BoatSim('t', 'laser');
    b.place(0, 0, -90 * DEG, 0);
    const h = (-88 * DEG) / 2, y = b.qy, w = b.qw;
    b.qx = Math.sin(h) * w; b.qz = -Math.sin(h) * y; b.qy = Math.cos(h) * y; b.qw = Math.cos(h) * w;
    b.capsized = b.crewWet = true;
    Object.assign(b.c, { autoHike: false, sheet, righting: true }); b.sails[0].pos = sheet;
    let up = 40;
    sail(b, env, 40, null, (t) => { if (!b.capsized) up = Math.min(up, t); });
    return up;
  };
  const eased = [3, 4, 5, 6, 7, 8].map((s) => time(1, s)), cleated = [3, 4, 5, 6, 7, 8].map((s) => time(0, s));
  const sum = (a: number[]) => a.reduce((p, q) => p + q, 0);
  expect(Math.max(...eased)).toBeLessThan(12);
  expect(sum(cleated)).toBeGreaterThan(sum(eased) * 1.5);
});

describe('sails', () => {
  it('stops in irons and cannot sail straight upwind', () => {
    const env = steady(12), b = boat('laser', 5, 2);
    sail(b, env, 25, 5);
    expect(b.vmg * KN).toBeLessThan(1);
  });
  it('luffs when eased, and hard sheeting off the wind stalls', () => {
    const env = steady(9), good = boat('laser', 90), eased = boat('laser', 90), tight = boat('laser', 90);
    for (const b of [eased, tight]) b.c.autoTrim = false;
    eased.c.sheet = 1; tight.c.sheet = 0;
    for (const b of [good, eased, tight]) sail(b, env, 30, 90);
    expect(eased.sails[0].luff).toBeGreaterThan(0.6);
    expect(good.stw).toBeGreaterThan(eased.stw * 1.2);
    expect(good.stw).toBeGreaterThan(tight.stw * 1.2);
  });
  it('gybes the boom across when the stern passes through the wind', () => {
    const env = steady(9), b = boat('laser', 160);
    sail(b, env, 10, 160);
    const side = Math.sign(b.sails[0].beta);
    b.events.length = 0;
    sail(b, env, 12, -110);
    expect(Math.sign(b.sails[0].beta)).toBe(-side);
    expect(b.events).toContain('gybe');
  });
  it('fully upgraded boats are faster upwind', () => {
    const env = steady(10), a = boat('comfortina39', 45, 3), c = boat('comfortina39', 45, 3);
    const u = noUpgrades(); for (const k of Object.keys(u) as (keyof typeof u)[]) u[k] = 3;
    c.setUpgrades(u);
    let va = 0, vc = 0;
    sail(a, env, 60, 45, (t) => { if (t > 25) va += a.vmg; });
    env.setTime(0);
    sail(c, env, 60, 45, (t) => { if (t > 25) vc += c.vmg; });
    expect(vc).toBeGreaterThan(va * 1.05);
  });
});

describe('environment', () => {
  it('is a pure function of seed and time', () => {
    const a = new Env({ ...cfg, weather: 'dynamic' }, map), b = new Env({ ...cfg, weather: 'dynamic' }, map);
    for (let t = 0; t < 900; t += 7) a.setTime(t);
    a.setTime(500); b.setTime(500);
    const o = { x: 0, z: 0, speed: 0, from: 0 }, p = { ...o };
    a.wind(120, -340, o); b.wind(120, -340, p);
    expect(o).toEqual(p);
    expect(a.waves.height(10, 20)).toBe(b.waves.height(10, 20));
  });
  it('builds a bigger sea in more wind', () => {
    const a = new Env({ ...cfg, weather: 'light' }, map), b = new Env({ ...cfg, weather: 'gale' }, map);
    expect(b.waves.hs).toBeGreaterThan(a.waves.hs * 5);
  });
});
