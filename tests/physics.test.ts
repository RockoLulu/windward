import { describe, expect, it } from 'vitest';
import { BoatSim } from '../src/sim/boat.ts';
import { tales } from '../src/sim/aero.ts';
import { BOATS, BOAT_IDS, SAILING, WHEELS, noUpgrades, type BoatId } from '../src/sim/boats.ts';
import { GLIDER } from '../src/sim/gliderShape.ts';
import { DEG, KN, wrap } from '../src/sim/math.ts';
import { steerTo } from '../src/sim/pilot.ts';
import { AIRFIELDS, DepthMap, terrainHeight } from '../src/sim/world.ts';
import { Env, type EnvConfig } from '../src/sim/weather.ts';
import { buildCourse } from '../src/sim/race.ts';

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
  it.each(BOAT_IDS.filter((id) => id !== 'moth' && !WHEELS(id)))('%s floats upright on its lines', (id) => {
    const env = steady(0.5), b = boat(id, 90, 0);
    b.c.autoHike = false; b.c.sheet = 1; b.c.autoTrim = false;
    sail(b, env, 25, null);
    expect(Math.abs(b.heel)).toBeLessThan(4 * DEG);
    expect(Math.abs(b.y - b.cg0y)).toBeLessThan(0.12 * b.spec.hull.fBow + 0.05);
  });
  // Nobody holds her wing: she stands on one wheel and leans until a tip lies in the grass, and no further.
  it('glider stands on her wheel with one wing tip on the grass', () => {
    const s = AIRFIELDS[0], env = steady(0.5), b = new BoatSim('g', 'glider'), W = GLIDER.wing, half = GLIDER.span / 2; b.place(s.x, s.z, s.h, 0); b.c.motor = 0; for (let i = 0; i < 25 / DT; i++) b.step(DT, env); const at = (x: number, y: number, z: number) => b.y + b.R[3] * x + b.R[4] * (y - b.cg0y) + b.R[5] * z - terrainHeight(b.x + b.R[0] * x + b.R[2] * z, b.z + b.R[6] * x + b.R[8] * z), tips = [-1, 1].map((q) => at(-0.35, W.y + half * W.dihedral, q * half)).sort((p, q) => p - q);
    expect(Math.abs(at(GLIDER.wheel.x, 0, 0))).toBeLessThan(0.06); expect(tips[0]).toBeGreaterThan(-0.1); expect(tips[0]).toBeLessThan(0.3); expect(Math.abs(b.heel)).toBeLessThan(Math.asin((W.y + half * W.dihedral) / half)); expect(b.sog).toBeLessThan(0.1);
  });
  it('a Moth stays upright at rest only because its sailor balances it', () => {
    const settle = (autoHike: boolean) => {
      const env = steady(4), b = boat('moth', 90, 0);
      Object.assign(b.c, { autoHike, autoTrim: false, sheet: 1 });
      let worst = 0;
      sail(b, env, 25, null, (t) => { if (t > 5) worst = Math.max(worst, Math.abs(b.heel)); });
      return { b, worst };
    };
    const on = settle(true);
    expect(on.worst).toBeLessThan(12 * DEG);
    expect(Math.abs(on.b.y - on.b.cg0y)).toBeLessThan(0.15);
    expect(settle(false).worst).toBeGreaterThan(45 * DEG);
  });
  it.each(['j70', 'dragon', 'comfortina39', 'swan60'] as BoatId[])('%s rights itself from a knockdown', (id) => {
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
  expect(Math.max(...eased)).toBeLessThan(25);
  expect(sum(cleated)).toBeGreaterThan(sum(eased) * 1.5);
});

describe('hydrofoils', () => {
  /** Takes off on a reach, then averages speed and ride height on the course. */
  const fly = (id: BoatId, tws: number, twa: number, secs = 45) => {
    const env = steady(tws), b = boat(id, 95);
    let v = 0, h = 0, up = 0, heel = 0, n = 0;
    sail(b, env, 35, 95);
    sail(b, env, secs, twa, (t) => { if (t > secs - 15) { v += b.stw * KN; h += b.y - b.cg0y - b.waterY; up += b.foiling; heel += b.heel * Math.sign(b.twa) / DEG; n++; } });
    return { b, env, v: v / n, h: h / n, up: up / n, heel: heel / n };
  };
  it.each([['moth', 48, 15, 18.5], ['moth', 135, 19, 28], ['ac75', 46, 32, 40], ['ac75', 140, 36, 48]] as [BoatId, number, number, number][])('%s flies at %i degrees in 12 kn of wind', (id, twa, lo, hi) => {
    const r = fly(id, 12, twa), ride = BOATS[id].flight!.ride;
    expect(r.up).toBeGreaterThan(0.95);
    expect(Math.abs(r.h - ride)).toBeLessThan(ride * 0.25);
    expect(r.v).toBeGreaterThan(lo); expect(r.v).toBeLessThan(hi);
    // Both lean to windward on the wind, the Moth a lot.
    if (twa < 90) { expect(r.heel).toBeGreaterThan(id === 'moth' ? 8 : -2); expect(r.heel).toBeLessThan(id === 'moth' ? 20 : 5); }
  });
  it.each(['moth', 'ac75'] as BoatId[])('%s stays on the water in 4 kn of wind', (id) => {
    const r = fly(id, 4, 90, 40);
    expect(r.up).toBeLessThan(0.5);
    expect(r.v).toBeLessThan(BOATS[id].flight!.takeoff);
  });
  it('an AC75 swaps its arms in a tack and flies on', () => {
    const { b, env } = fly('ac75', 14, 48, 40);
    // Starboard tack: port is to leeward.
    expect(b.arms[0]).toBeLessThan(0.05); expect(b.arms[1]).toBeGreaterThan(0.95);
    let both = false;
    sail(b, env, 25, -48, () => { both ||= b.arms[0] < 0.05 && b.arms[1] < 0.05; });
    expect(both).toBe(true);
    expect(b.arms[0]).toBeGreaterThan(0.95); expect(b.arms[1]).toBeLessThan(0.05);
    expect(b.foiling).toBeGreaterThan(0.9);
  });
  it('an AC75 on its side is pulled up again', () => {
    const env = steady(12), b = boat('ac75', 90, 0), h = 95 * DEG / 2, y = b.qy, w = b.qw;
    b.qx = Math.sin(h) * w; b.qz = -Math.sin(h) * y; b.qy = Math.cos(h) * y; b.qw = Math.cos(h) * w;
    sail(b, env, 25, null);
    expect(Math.abs(b.heel)).toBeLessThan(15 * DEG);
  });
  it('a Moth goes over when nobody hikes, and rights with weight on its foil', () => {
    const { b, env } = fly('moth', 14, 70, 5);
    Object.assign(b.c, { autoHike: false, hike: 0, autoTrim: false, sheet: 0.1 });
    sail(b, env, 12, 70);
    expect(b.capsized).toBe(true);
    Object.assign(b.c, { autoTrim: false, sheet: 1, righting: true, autoHike: true });
    let up = false;
    sail(b, env, 30, null, () => { up ||= !b.capsized; });
    expect(up).toBe(true);
  });
  it.each(['moth', 'ac75'] as BoatId[])('%s keeps flying through a fresh sea', (id) => {
    const env = new Env({ ...cfg, weather: 'fresh' }, map), b = boat(id, 95);
    let up = 0, n = 0, ok = true;
    sail(b, env, 90, 95, (t) => { ok &&= Number.isFinite(b.y + b.stw + b.heel) && Math.abs(b.heel) < 60 * DEG; if (t > 30) { up += b.foiling; n++; } });
    expect(ok).toBe(true);
    expect(up / n).toBeGreaterThan(0.9);
  });
  it('travels over the network with its arms and ride', () => {
    const { b, env } = fly('ac75', 12, 60, 10), p = b.pack(), q = boat('ac75', 60);
    expect(p.length).toBe(b.packLength);
    for (let i = 0; i < 200; i++) q.mirror(p, 0, DT * 2, env);
    expect(q.arms[1]).toBeCloseTo(b.arms[1], 1); expect(q.foiling).toBeCloseTo(b.foiling, 1);
  });
  it('courses for foilers are long, and fit the deep water in any wind', () => {
    for (const id of ['moth', 'ac75'] as BoatId[]) for (let w = 0; w < 360; w += 15) {
      const c = buildCourse(BOATS[id], { course: 'tri', laps: 1, length: 2, countdown: 60, match: false, entries: 6 }, w * DEG);
      for (const m of [c.pin, c.boat, ...c.marks]) expect(terrainHeight(m.x, m.z)).toBeLessThan(-8);
      expect(c.leg).toBeGreaterThan(id === 'moth' ? 500 : 1800);
    }
  });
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
  it.each([['laser', 5], ['skiff49', 4], ['j70', 7], ['dragon', 7], ['comfortina39', 7], ['swan60', 8]] as [BoatId, number][])('a hard helm tacks a %s within %d s, a slow boat takes longer', (id, most) => {
    const tack = (from: number) => {
      const env = steady(12), b = boat(id, 48, 3); b.c.autoTrim = b.c.autoHike = true; sail(b, env, 30, b.spec.upTwa + 2);
      b.vx *= from; b.vz *= from; let done = 99; sail(b, env, 15, null, (t) => { b.c.steer = 1; if (done === 99 && b.twa < -30 * DEG) done = t; }); return done;
    };
    const fast = tack(1); expect(fast).toBeLessThan(most); expect(tack(0.4)).toBeGreaterThan(fast * 1.2);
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

describe('Dragon', () => {
  const pace = (twa: number, kite: boolean) => { const env = steady(12), b = boat('dragon', twa); b.c.kite = kite; let v = 0; sail(b, env, 50, twa, (t) => { if (t > 30) v += b.stw * DT / 20; }); return { b, env, v: v * KN }; };
  it('points high and keeps to her hull speed', () => {
    const up = pace(42, false), across = pace(90, false);
    expect(up.v).toBeGreaterThan(4.6); expect(up.v).toBeLessThan(6); expect(across.v).toBeLessThan(7); expect(Math.abs(up.b.leeway)).toBeLessThan(6 * DEG);
  });
  it('carries her spinnaker deep, pole to windward', () => {
    const bare = pace(165, false), { b, v } = pace(165, true);
    expect(v).toBeGreaterThan(bare.v * 1.12); expect(Math.sign(b.pole)).toBe(-Math.sign(b.sails[2].beta)); expect(Math.abs(b.pole)).toBeGreaterThan(50 * DEG);
  });
  it('shows the same pole to the others in a room', () => {
    const { b, env } = pace(165, true), far = new BoatSim('far', 'dragon'); for (let i = 0; i < 400; i++) far.mirror(b.pack(), 0, 1 / 60, env);
    expect(Math.abs(far.pole - b.pole)).toBeLessThan(6 * DEG);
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

describe('wool on the sails', () => {
  const upwind = (id: BoatId, d: number) => {
    const env = steady(11), twa = BOATS[id].upTwa + 2, b = boat(id, twa, 4); sail(b, env, 30, twa);
    if (d) { b.c.autoTrim = false; b.c.sheet = Math.min(1, Math.max(0, b.sails[0].auto! + d)); sail(b, env, 6, twa); }
    const S = b.sails[0]; return { ...tales((S.alpha / DEG) * Math.sign(S.beta), !!S.spec.stiff) };
  };
  it.each(SAILING.filter((id) => !BOATS[id].square))('%s: all of it streams when the trim is right', (id) => { const o = upwind(id, 0); expect(Math.max(o.windward, o.leeward, o.leech)).toBeLessThan(0.25); });
  it.each(SAILING.filter((id) => id !== 'moth' && !BOATS[id].square))('%s: the windward side lifts when the sheet is out too far', (id) => { const o = upwind(id, 0.25); expect(o.windward).toBeGreaterThan(0.4); expect(o.leeward).toBeLessThan(0.2); });
  it('the leeward side lets go when the sheet is in too far', () => { const o = upwind('laser', -0.18); expect(o.leeward).toBeGreaterThan(0.8); expect(o.windward).toBeLessThan(0.2); });
});
