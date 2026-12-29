import { describe, expect, it } from 'vitest';
import { BoatSim } from '../src/sim/boat.ts';
import { noUpgrades, type BoatId } from '../src/sim/boats.ts';
import { CUTTER, LEVELS, Patrol, USUAL, hidden, range, view, type Craft, type Watch } from '../src/sim/coastguard.ts';
import { LINE, touchdown, whereabouts, worth, type Drop } from '../src/sim/parcels.ts';
import { CARGO, COURIER, Run, courierAt, reachOf, type Setting } from '../src/sim/run.ts';
import { lane, open } from '../src/sim/waterway.ts';
import { Env } from '../src/sim/weather.ts';
import { DepthMap, HARBOURS, berth, setRegion, terrainHeight, type RegionId } from '../src/sim/world.ts';

setRegion('sweden'); const map = new DepthMap(3.6), sea = { heightAt: () => -40 } as unknown as DepthMap;
const env = (hour = 14, seed = 4) => new Env({ seed, weather: 'fair', windFrom: 3.6, hour, dayRate: 0 }, map), thrown = (o: Partial<Drop> = {}): Drop => ({ t: 0, x: 0, y: 80, z: 0, vx: 0, vy: 0, vz: -40, wx: 6, wz: 0, ...o });
const craft = (o: Partial<Craft> = {}): Craft => ({ id: 'me', x: 0, y: 0, z: 0, vx: 0, vz: 0, heading: 0, sog: 0, spec: { hull: { loa: 4.2, beam: 1.4 } }, tall: 3, up: false, draft: 0.9, dark: false, ...o });
const setting = (e: Env, c: Craft[], o: Partial<Setting> = {}): Setting => ({ n: 1, seed: 7, env: e, craft: c, ships: () => [], buoys: [], busy: () => false, ...o });
const off = () => { const q = berth(HARBOURS[0], 0, 1); return { x: q.x, z: q.z }; };
/** Lets time pass; `at` moves people about by hand. */
const pass = (r: Run, e: Env, l: Craft[], s: number, at: (t: number) => void = () => {}) => { for (let i = 0; i < s * 20 && !r.over; i++) { e.setTime(e.t + 0.05); at(e.t); r.update(0.05, l); } };

describe('a package in the air', () => {
  it('keeps the speed of the plane until the canopy opens, then comes down slowly with the wind', () => {
    const d = thrown(), a = whereabouts(d, LINE, sea); expect(-a.z).toBeGreaterThan(30); expect(a.chute).toBe(0); expect(a.state).toBe('fall');
    const e = touchdown(d, sea); expect(e.t).toBeGreaterThan(9); expect(e.t).toBeLessThan(18); expect(-e.z).toBeGreaterThan(50); expect(-e.z).toBeLessThan(90); expect(e.x).toBeGreaterThan(50); expect(e.x).toBeLessThan(110);
    const p = whereabouts(d, e.t - 2, sea).y, q = whereabouts(d, e.t - 1, sea).y; expect(p - q).toBeGreaterThan(5); expect(p - q).toBeLessThan(7.5);
  });
  it('flies further when thrown from higher or faster', () => { expect(touchdown(thrown({ y: 200 }), sea).x).toBeGreaterThan(touchdown(thrown(), sea).x * 1.8); expect(-touchdown(thrown({ vz: -55 }), sea).z).toBeGreaterThan(-touchdown(thrown(), sea).z + 8); });
  it('drifts slowly downwind and stops where the bottom comes up', () => {
    const d = thrown(), e = touchdown(d, sea), a = whereabouts(d, e.t + 600, sea); expect(a.state).toBe('float'); expect(a.x - e.x).toBeGreaterThan(30); expect(a.x - e.x).toBeLessThan(80);
    const beach = { heightAt: (x: number) => (x > e.x + 20 ? -1 : -20) } as unknown as DepthMap, b = whereabouts({ ...d }, e.t + 3000, beach); expect(b.x).toBeLessThan(e.x + 21); expect(b.x).toBeGreaterThan(e.x + 10);
  });
  it('is in the same place on every device, whenever each of them asks', () => { const d = thrown(), far = JSON.parse(JSON.stringify(d)) as Drop; for (const t of [900, 3, 11.37, 44, 0.2]) whereabouts(far, t, sea); for (const t of [0.5, 2.2, 9, 60, 700]) expect({ ...whereabouts(far, t, sea) }).toEqual({ ...whereabouts(d, t, sea) }); });
  it('may come down on land', () => { const isle = { heightAt: (x: number, z: number) => (z < -40 ? 12 : -9) } as unknown as DepthMap, e = touchdown(thrown(), isle); expect(e.land).toBe(true); expect(whereabouts(thrown(), 100, isle).state).toBe('land'); });
  it('pays more near the mark, from high up and early', () => { const c = CARGO[0]; expect(worth(c, 20, 80, 300)).toBeGreaterThan(worth(c, 90, 80, 300)); expect(worth(c, 20, 200, 300)).toBeGreaterThan(worth(c, 20, 80, 300)); expect(worth(c, 20, 80, 300)).toBeGreaterThan(worth(c, 20, 80, 2000)); expect(worth(c, null, 0, 2000)).toBe(c.pay); });
});

describe('freight on board', () => {
  const sail = (id: BoatId, kg: number) => { const b = new BoatSim('b', id, noUpgrades()), e = new Env({ seed: 2, weather: 'fair', windFrom: 0, hour: 12, dayRate: 0 }, map); map.computeShelter(0); const p = off(); b.place(p.x, p.z, 1.7, 1); b.stowed(kg); Object.assign(b.c, { autoTrim: true, autoHike: true }); let low = 0, n = 0; const x = p.x, z = p.z; for (let i = 0; i < 120 * 14; i++) { if (i % 12 === 0) b.x = x, b.z = z; b.step(1 / 120, e); if (i > 1200) { low += b.waterY - b.y; n++; } } return { b, low: low / n }; };
  it('lies in the hull and presses it down', () => { for (const id of ['laser', 'rib', 'moth', 'jetski', 'ac75'] as BoatId[]) { const a = sail(id, 0), c = sail(id, 87); expect(c.b.mass, id).toBeCloseTo(a.b.mass + 87, 3); expect(Number.isFinite(c.b.x + c.b.y + c.b.heel), id).toBe(true); if (id === 'laser' || id === 'rib') expect(c.low, id).toBeGreaterThan(a.low + 0.004); } }, 30_000);
  it('counts in an aircraft', () => { for (const id of ['seaplane', 'glider'] as BoatId[]) { const b = new BoatSim('b', id), m = b.mass; b.stowed(90); expect(b.mass, id).toBeCloseTo(m + 90, 3); b.stowed(0); expect(b.mass, id).toBeCloseTo(m, 3); } });
});

describe('ways through the islands', () => {
  it('keep to deep water', () => { let n = 0; for (const a of HARBOURS) for (const b of HARBOURS) { if (a === b) continue; const p = berth(a, 0, 1), q = berth(b, 0, 1), l = lane(map, p, q, 2, 60000); let from = p as { x: number; z: number }; for (const w of l) { expect(open(map, from.x, from.z, w.x, w.z, 1.4), `${a.name} ${b.name}`).toBe(true); from = w; } if (Math.hypot(from.x - q.x, from.z - q.z) < 30) n++; } expect(n).toBeGreaterThan(HARBOURS.length); });
});

describe('what the coastguard can see', () => {
  it('is less at night, in rain, of small boats and without lights', () => {
    const noon = view(env()), night = view(env(1)), rain = view(new Env({ seed: 1, weather: 'squall', windFrom: 3, hour: 14, dayRate: 0 }, map)), c = craft(), big = craft({ spec: { hull: { loa: 12, beam: 4 } } });
    expect(range(c, night)).toBeLessThan(range(c, noon)); expect(range({ ...c, dark: true }, night)).toBeLessThan(range(c, night) * 0.45); expect(range(c, rain)).toBeLessThan(range(c, noon) * 0.6); expect(range(big, noon)).toBeGreaterThan(range(c, noon));
  });
  it('ends at an island', () => { const h = env(); let island = 0, water = 0; for (let x = -3000; x < 3000; x += 97) for (let z = -3000; z < 3000; z += 97) if (map.heightAt(x, z) < -5) { for (const d of [300, 600, 900]) if (map.heightAt(x + d / 2, z) > 5 && map.heightAt(x + d, z) < -3) { island++; expect(hidden(h, x, z, x + d, z, 3)).toBe(true); } if ([1, 2, 3, 4, 5, 6, 7].every((k) => map.heightAt(x + k * 40, z) < -2)) { water++; expect(hidden(h, x, z, x + 280, z, 3)).toBe(false); } } expect(island).toBeGreaterThan(2); expect(water).toBeGreaterThan(50); });
});

describe('a chase', () => {
  const flat = Object.assign(Object.create(map) as DepthMap, { heightAt: (x: number) => (x > 300 ? -0.8 : -20), depth: map.depth });
  const hunt = (c: Craft, held: number, move: (t: number, c: Craft) => void, secs = 120, level = USUAL) => {
    const e = Object.assign(Object.create(env()) as Env, { map: flat }), p = new Patrol(0, [{ x: 0, z: 0 }, { x: 0, z: -900 }]), said: string[] = []; let got = false; p.eyes.set('me', { k: 1, now: true, x: c.x, z: c.z, vx: 0, vz: 0, at: 0, peace: -1 }); if (!held) { p.mode = 'chase'; p.target = 'me'; } let deepest = -99;
    const w: Watch = { t: 0, env: e, level: LEVELS[level], light: view(env()), craft: [c], flotsam: [], held: () => held, threw: () => 999, buoys: [], others: [], say: (q) => said.push(q), seize: () => {}, caught: () => { got = true; } };
    for (let i = 0; i < secs * 60 && said.length < (held ? 2 : 1); i++) { w.t = i / 60; move(w.t, c); p.update(w, 1 / 60); deepest = Math.max(deepest, flat.heightAt(p.x, p.z)); } return { p, said, got, deepest, t: w.t };
  };
  it('ends alongside a boat that lies still, without touching her', () => { let near = 1e9; const c = craft({ x: 80, z: -120 }), r = hunt(c, 2, () => {}); expect(r.said).toEqual(['halt', 'caught']); expect(r.got).toBe(true); near = Math.hypot(r.p.x - c.x, r.p.z - c.z); expect(near).toBeGreaterThan(3); expect(near).toBeLessThan(12); expect(r.t).toBeLessThan(60); });
  it('ends with good wishes when there is nothing on board', () => { const r = hunt(craft({ x: 80, z: -120 }), 0, () => {}); expect(r.said).toEqual(['clean']); expect(r.got).toBe(false); });
  it('ends at the edge of the shallows, and she stays afloat', () => { const r = hunt(craft({ x: 340, z: -120, sog: 2.5, vx: 0, vz: -2.5 }), 2, (_, c) => { c.x = 340; }, 200); expect(r.said).toEqual(['halt', 'shoal']); expect(r.got).toBe(false); expect(r.deepest).toBeLessThan(-CUTTER.needs + 0.2); });
  it('cannot catch an aircraft', () => { const r = hunt(craft({ up: true, y: 60, x: 200, sog: 45, vz: -45 }), 2, (t, c) => { c.z = -45 * t; }); expect(r.said).toEqual(['low', 'lost']); });
  it('takes longer with a boat that keeps turning', () => { const go = (w: number) => hunt(craft({ x: -200, z: 0 }), 2, (t, c) => { const h = w * Math.sin(t * 0.5); c.heading = h; c.sog = 2.5; c.vx = 2.5 * Math.sin(h); c.vz = -2.5 * Math.cos(h); c.x += c.vx / 60; c.z += c.vz / 60; }, 300).t; expect(go(1.3)).toBeGreaterThan(go(0) + 8); });
});

describe('three levels', () => {
  const wide = Object.assign(Object.create(map) as DepthMap, { heightAt: () => -20, depth: map.depth }), day = env();
  /** Several patrol boats after one boat that moves by hand. The first has her in sight. */
  const party = (level: number, at: [number, number][], c: Craft, secs: number, move: (t: number, c: Craft) => void, o: { map?: DepthMap; each?: (l: Patrol[], t: number) => void } = {}) => {
    const e = Object.assign(Object.create(day) as Env, { map: o.map ?? wide }), l = at.map(([x, z], i) => new Patrol(i, [{ x, z }, { x: x + 400, z }])), said: string[] = []; l[0].eyes.set('me', { k: 1, now: true, x: c.x, z: c.z, vx: c.vx, vz: c.vz, at: 0, peace: -1, fast: c.sog }); l[0].mode = 'chase'; l[0].target = 'me'; let got = false, end = secs;
    const w: Watch = { t: 0, env: e, level: LEVELS[level], light: view(day), craft: [c], flotsam: [], held: () => 2, threw: () => 999, buoys: [], others: l, say: (q) => said.push(q), seize: () => {}, caught: () => { got = true; } };
    for (let i = 0; i < secs * 30; i++) { w.t = i / 30; move(w.t, c); for (const p of l) p.update(w, 1 / 30); o.each?.(l, w.t); if (said.length) { end = w.t; break; } } return { l, said, got, end };
  };
  const go = (v: number, swing: number) => (t: number, c: Craft) => { c.heading = swing * Math.sin(t * 0.9); c.sog = v; c.vx = v * Math.sin(c.heading); c.vz = -v * Math.cos(c.heading); c.x += c.vx / 30; c.z += c.vz / 30; };
  it('grow keener, and pay more', () => { for (const k of ['see', 'mind', 'top', 'bold', 'search', 'wait', 'tire', 'team', 'fine', 'pay'] as const) expect(LEVELS[0][k] <= LEVELS[1][k] && LEVELS[1][k] <= LEVELS[2][k] && LEVELS[0][k] < LEVELS[2][k], k).toBe(true); for (const i of [0, 1]) { expect(LEVELS[0].boats[i]).toBeLessThan(LEVELS[1].boats[i]); expect(LEVELS[1].boats[i]).toBeLessThan(LEVELS[2].boats[i]); expect(LEVELS[2].boats[i]).toBeLessThanOrEqual(4); } expect(LEVELS[USUAL].pay).toBe(1); });
  it('sleepy: let a slow boat go in open water when she turns sharply, but not when she waits', () => { const c = () => craft({ x: 0, z: -110 }); const a = party(0, [[0, 0]], c(), 200, go(3, 0.9)); expect(a.said).toEqual(['tired']); expect(party(0, [[0, 0]], c(), 200, () => {}).got).toBe(true); });
  it('keener ones get hold of a boat that sails straight on, and sooner', () => { const c = () => craft({ x: 0, z: -110 }), t = [1, 2].map((n) => { const a = party(n, [[0, 0]], c(), 200, go(3, 0)); expect(a.got).toBe(true); return a.end; }); expect(t[1]).toBeLessThan(t[0]); });
  it('call each other: never, for whoever is too fast for one, always', () => { const calls = (n: number, v: number) => { let on = false; party(n, [[0, 0], [900, -300]], craft({ x: 0, z: -110, sog: v, vz: -v }), 12, go(v, 0), { each: (l) => { on ||= l[1].helps; } }); return on; }; expect([0, 1, 2].map((n) => calls(n, 3))).toEqual([false, false, true]); expect([0, 1, 2].map((n) => calls(n, 16))).toEqual([false, true, true]); });
  it('the second one stands between her and the shallows', () => {
    const shoal = Object.assign(Object.create(map) as DepthMap, { heightAt: (x: number) => (x > 260 ? -1.2 : -20), depth: map.depth }), c = craft({ x: 0, z: 0 }); let near = 1e9; const a = party(2, [[-110, 0], [230, -420]], c, 60, (t, q) => { q.heading = Math.PI / 2; q.sog = q.vx = 3; q.x = 3 * t; }, { map: shoal, each: (l, t) => { if (t > 25 && l[1].helps) near = Math.min(near, Math.abs(l[1].x - 245) + Math.abs(l[1].z)); } }); expect(near).toBeLessThan(90); expect(a.got).toBe(true); for (const p of a.l) expect(p.x).toBeLessThan(262);
  });
  it('know no more than one of them has seen', () => { // Behind a wall of land from the third second on.
    const c = craft({ x: 0, z: -110, sog: 3, vz: -3 }); let hid = false, off = 0; const isle = Object.assign(Object.create(map) as DepthMap, { heightAt: () => (hid ? 20 : -20), depth: map.depth }); party(2, [[0, 0], [700, 0]], c, 30, (t, q) => { hid = t > 3 && t < 3.2; if (t > 3) { q.x = 4000; q.z = 4000; } }, { map: isle, each: (l, t) => { if (t > 4) for (const p of l) off = Math.max(off, Math.hypot(p.eyes.get('me')!.x, p.eyes.get('me')!.z + 110)); } }); expect(off).toBeLessThan(20);
  });
  it('count in number, fine and pay of a run', () => {
    const at = [0, 1, 2].map((level) => { const e = env(), c = craft(off()), r = Run.plan(setting(e, [c], { level }))!, n = r.patrols.length; expect(r.level).toBe(level); expect(n).toBeLessThanOrEqual(LEVELS[level].boats[0]); r.patrols = []; for (const p of r.parcels) p.by = 'me'; c.x = r.cove.x; c.z = r.cove.z; pass(r, e, [c], 10); const q = Run.plan(setting(e, [c], { level }))!, P = q.patrols[0]; for (const p of q.parcels) p.by = 'me'; q.patrols = [P]; P.x = c.x = q.mark.x; c.z = q.mark.z; P.z = c.z + 40; pass(q, e, [c], 90); return [n, r.pot, q.fines.me]; }); for (const i of [0, 1, 2]) { expect(at[0][i]).toBeLessThan(at[1][i]); expect(at[1][i]).toBeLessThan(at[2][i]); } expect(Run.plan(setting(env(), [craft(off())]))!.level).toBe(USUAL);
  });
});

describe('a run', () => {
  it('finds a mark in deep water and a quiet cove everywhere, for deep boats too', () => {
    for (const region of ['sweden', 'norway', 'denmark', 'caribbean', 'mediterranean', 'schlei', 'arctic', 'antarctic', 'desert'] as RegionId[]) {
      setRegion(region); const m = region === 'sweden' ? map : new DepthMap(3.6), e = new Env({ seed: 3, region, weather: 'fair', windFrom: 3.6, hour: 14, dayRate: 0 }, m);
      for (const draft of region === 'schlei' ? [0.9, 1.6] : [0.9, 2.4]) for (const [i, h] of HARBOURS.entries()) { const q = berth(h, 0, draft), r = Run.plan(setting(e, [craft({ x: q.x, z: q.z, draft })], { seed: i + 3 })); expect(r, `${region} ${h.name} ${draft}`).not.toBeNull(); expect(m.heightAt(r!.mark.x, r!.mark.z)).toBeLessThan(-draft - 1); expect(m.heightAt(r!.cove.x, r!.cove.z)).toBeLessThan(-draft - 0.9); expect(r!.patrols.length, `${region} ${h.name}`).toBeGreaterThan(0); for (const p of r!.patrols) expect(terrainHeight(p.x, p.z)).toBeLessThan(-CUTTER.needs); }
    } setRegion('sweden');
  }, 120_000);
  it('alone in a boat: a plane comes over, three packages near the mark, all of them brought home', () => {
    const e = env(), c = craft(off()), r = Run.plan(setting(e, [c]))!; r.patrols = []; expect(r.parcels.every((p) => p.by === COURIER)).toBe(true);
    c.x = r.mark.x + 300; c.z = r.mark.z; pass(r, e, [c], 1); expect(r.courier).not.toBeNull(); expect(courierAt(r.courier!, e.t, map).y).toBeGreaterThan(80);
    pass(r, e, [c], 100); for (const p of r.parcels) { expect(p.at).toBe('free'); const s = r.where(p)!; expect(s.state).toBe('float'); expect(Math.hypot(s.x - r.mark.x, s.z - r.mark.z)).toBeLessThan(140); }
    for (const p of r.parcels) { const s = { ...r.where(p)! }; c.x = s.x + reachOf(c) - 1; c.z = s.z; c.sog = 5; pass(r, e, [c], 4); expect(p.at, 'too fast').toBe('free'); c.sog = 1; pass(r, e, [c], 4); expect(p.at).toBe('aboard'); } expect(r.load('me')).toBeGreaterThan(60); expect(r.pot).toBe(0);
    c.x = r.cove.x + 20; c.z = r.cove.z; pass(r, e, [c], 10); expect(r.over).toBe(true); expect(r.parcels.every((p) => p.at === 'home')).toBe(true); expect(r.pot).toBeGreaterThanOrEqual(270);
  });
  it('alone in a plane: loads at the quay, drops, and somebody else fetches', () => {
    const e = env(), h = HARBOURS[1], c = craft({ x: h.x, z: h.z, flies: true, loads: 'water', spec: { hull: { loa: 11, beam: 13 } } }), r = Run.plan(setting(e, [c]))!, m = craft({ id: 'runner', x: 9999, z: 9999 }); r.patrols = []; expect(r.parcels[0].at).toBe('quay'); c.sog = 5; pass(r, e, [c, m], 10); expect(r.held('me')).toBe(0); c.sog = 0; pass(r, e, [c, m], 10); expect(r.held('me')).toBe(3);
    Object.assign(c, { up: true, x: r.mark.x, z: r.mark.z + 70, y: 100, vz: -40, sog: 40 }); const d = (): Drop => ({ ...thrown(), t: e.t, x: c.x, z: c.z, y: 100 }); expect(r.drop('me', { ...d(), x: c.x + 900 }), 'from somewhere else').toBe(false); expect(r.drop('nobody', d())).toBe(false); for (let i = 0; i < 3; i++) expect(r.drop('me', d())).toBe(true); expect(r.drop('me', d()), 'nothing left').toBe(false);
    pass(r, e, [c, m], 30); for (const p of r.parcels) { expect(p.off).toBeLessThan(180); const s = { ...r.where(p)! }; m.x = s.x; m.z = s.z; pass(r, e, [c, m], 3); } expect(r.held('runner')).toBe(3); m.x = r.cove.x; m.z = r.cove.z; pass(r, e, [c, m], 10); expect(r.over).toBe(true); expect(r.pot).toBeGreaterThan(300);
  });
  it('gives the cargo back to the sea when she capsizes, and lets it sink when thrown over', () => {
    const e = env(), c = craft(off()), r = Run.plan(setting(e, [c]))!; r.patrols = []; for (const p of r.parcels) { p.by = 'me'; } r.update(0.05, [c]); expect(r.held('me')).toBe(3); c.over = true; c.x = r.mark.x; c.z = r.mark.z; pass(r, e, [c], 1); expect(r.held('me')).toBe(0); expect(r.where(r.parcels[0])!.state).toBe('float'); c.over = false; pass(r, e, [c], 6); expect(r.held('me')).toBe(3);
    expect(r.toss('me')).toBe(true); expect(r.held('me')).toBe(2); expect(r.parcels.filter((p) => p.fate === 'over').length).toBe(1);
  });
  it('costs cargo and a small fine to be caught, only once', () => {
    const e = env(), c = craft(off()), r = Run.plan(setting(e, [c]))!; c.x = r.mark.x; c.z = r.mark.z; for (const p of r.parcels) p.by = 'me'; const P = r.patrols[0]; r.patrols = [P]; P.x = c.x + 60; P.z = c.z; pass(r, e, [c], 90); expect(r.fines.me).toBe(130); expect(r.over).toBe(true); expect(r.parcels.every((p) => p.fate === 'seized')).toBe(true); expect(r.calls.map((q) => q.word)).toEqual(['halt', 'caught']);
  });
  it('ends when the last package has sunk', () => { const e = env(), c = craft({ ...off(), up: true, y: 400 }), r = Run.plan(setting(e, [c]))!; r.patrols = []; pass(r, e, [c], 2400); expect(r.over).toBe(true); expect(r.parcels.every((p) => p.fate === 'sunk')).toBe(true); }, 30_000);
});
