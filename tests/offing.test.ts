import { afterAll, describe, expect, it } from 'vitest';
import { Offing, type Shore } from '../src/game/offing.ts';
import { FAR, MOST, SWEEP, afloat, ashore, cleanLeg, type Leg } from '../src/net/seaway.ts';
import { prepare, type Order, type Parcel } from '../src/sim/ahead.worker.ts';
import { BoatSim } from '../src/sim/boat.ts';
import { EARTH, ROUND, crossing, landfall, onChart, type Point } from '../src/sim/earth.ts';
import { layIce, openIce } from '../src/sim/ice.ts';
import { wrap } from '../src/sim/math.ts';
import { Env } from '../src/sim/weather.ts';
import { DepthMap, REGION, REGION_IDS, adopt, setRegion, terrainHeight, type RegionId } from '../src/sim/world.ts';
import { steerTo } from '../src/sim/pilot.ts';
import { abyss } from '../src/game/sounder.ts';
import { noUnits } from '../src/ui/units.ts';

/** A boat that goes straight on, and a sea to do it on. */
class Trip implements Shore {
  readonly player = new BoatSim('me', 'laser'); readonly env: Env; readonly units = noUnits(); hold: number | null = null; ships: Shore['ships'] = []; mates: Point[] = []; leads = true; old = ''; busy = '';
  readonly view = { offing: { sunk: 0, veil: 0 }, built: true, camera: { position: { y: 3 } }, wildlife: { offshore() {} } };
  readonly calls: RegionId[] = []; readonly said: string[] = []; readonly turns: string[] = []; left = 0; readonly o: Offing; private readonly plain: boolean;
  /** `plain`: regions without their depth maps, for long ways. */
  constructor(r: RegionId, plain = false) { setRegion(r); this.plain = plain; this.env = new Env({ seed: 5, region: r, weather: 'fair', windFrom: 1, hour: 12, dayRate: 0 }, plain ? flat(r) : new DepthMap(1)); this.o = new Offing(this); }
  stays() { return this.old; } held() { return this.busy; }
  slide(dx: number, dz: number) { this.env.slide(dx, dz); this.player.shift(dx, dz); for (const q of this.mates) { q.x += dx; q.z += dz; } }
  order(o: Order, done: (p: Parcel) => void) { if (this.plain) { done({ ...o, plan: null as never, ice: null, ships: { ships: [], landings: [] } }); return () => {}; } const here = REGION.id, p = prepare(o); setRegion(here); done(p); return () => {}; }
  enter(p: Parcel | null, mid: Point, turned: boolean) {
    if (p) { this.turns.push(`${REGION.id}>${p.id}`); expect(this.view.offing.veil).toBeGreaterThan(0.99); const map = this.plain ? flat(p.id) : adopt(p.plan); setRegion(p.id); if (p.ice) layIce(p.id, p.ice); this.env.enter(map, mid, turned); openIce(5, 1); } else this.env.enter(this.env.map, mid, turned);
    if (turned) this.player.about(mid.x, mid.z); else { this.player.shift(-mid.x, -mid.z); for (const q of this.mates) { q.x -= mid.x; q.z -= mid.z; } }
  }
  leave() { this.left++; } arrived(id: RegionId) { this.calls.push(id); } toast(s: string) { this.said.push(s); }
  /** `dt` seconds at `v` m/s on a course, or towards the mark. */
  sail(dt: number, v: number, h?: number) { const p = this.player, m = this.o.mark; const a = h ?? this.hold ?? 0, c = h === undefined && m ? Math.atan2(m.x - p.x, p.z - m.z) : a; p.vx = Math.sin(c) * v; p.vz = -Math.cos(c) * v; p.x += p.vx * dt; p.z += p.vz * dt; for (const q of this.mates) { q.x += p.vx * dt; q.z += p.vz * dt; } this.o.update(dt); if (!cleanLeg(this.o.report())) throw new Error(`no guest believes ${JSON.stringify(this.o.report())}`); }
  get place() { return onChart(REGION.id, this.player.x, this.player.z); }
}
const flat = (r: RegionId) => ({ region: r, shelterAt: () => 1, heightAt: () => -50, windTurn: () => 0, windShadow: () => 0, known: () => -50, funnel: () => 1 }) as unknown as DepthMap;
const far = (a: Point, b: Point) => Math.hypot(a.x - b.x - Math.round((a.x - b.x) / ROUND) * ROUND, a.z - b.z);
afterAll(() => setRegion('sweden'));

describe('from one region to the next', () => {
  it('goes over in the haze, without a jump on the earth, on the water or in the weather', () => {
    const t = new Trip('denmark'), p = t.player, c = crossing('denmark', 'sweden')!; p.x = c.out.x; p.z = c.out.z; expect(t.o.sailFor('sweden')).toBeNull(); let was = t.place, k = 0, handed = 0;
    for (let i = 0; i < 40000 && !t.calls.length; i++) {
      const r = REGION.id, at = [t.env.ox + p.x, t.env.oz + p.z], h = t.env.waves.height(p.x, p.z, 1, 1); t.sail(0.5, 3); const moved = far(t.place, was); expect(moved).toBeLessThan(1.6); was = t.place; void h;
      if (REGION.id !== r) { handed++; expect(Math.hypot(t.env.ox + p.x - at[0], t.env.oz + p.z - at[1])).toBeLessThan(1.6); expect(Math.min(landfall('sweden', p.x, p.z).d)).toBeGreaterThan(3000); }
      const n = t.env.next, q = n ? (n.region === 'denmark' ? n.k : REGION.id === 'denmark' ? 1 - n.k : 1) : 0; if (n?.region === 'sweden' || n?.region === 'denmark') { const share = REGION.id === 'sweden' ? 1 - n.k : n.k; expect(share).toBeGreaterThanOrEqual(k - 0.1); k = share; } void q;
    }
    expect(handed).toBe(1); expect(t.calls).toEqual(['sweden']); expect(t.o.bound).toBeNull(); expect(t.left).toBe(1); expect(terrainHeight(p.x, p.z)).toBeLessThan(-1);
    for (let i = 0; i < 400; i++) t.sail(0.5, 3, 1.5); expect(t.view.offing.veil).toBe(0); expect(t.view.offing.sunk).toBe(0); expect(t.env.next).toBeNull();
  }, 60000);
  it('takes a dinghy across in a few minutes, and slows down by itself off the other coast', () => {
    const t = new Trip('norway', true), p = t.player, c = crossing('norway', 'denmark')!; p.x = c.out.x; p.z = c.out.z; t.o.sailFor('denmark'); let s = 0, top = 0, last = 0;
    for (; s < 3600 && !t.calls.length; s += 1 / 30) { t.sail(1 / 30, 2.6); if (t.o.offer) t.o.toggle(); if (t.o.fast) last = s; t.hold = p.heading; top = Math.max(top, t.o.n); if (t.o.n > 1.01) expect(landfall(REGION.id, p.x, p.z).d).toBeGreaterThan(380); }
    expect(top).toBeGreaterThan(20); expect(top).toBeLessThanOrEqual(120); expect(last).toBeLessThan(420); expect(s).toBeLessThan(900); for (let i = 0; i < 120; i++) t.sail(1 / 30, 2.6); expect(t.o.fast).toBe(false); expect(t.o.n).toBe(1); expect(t.o.offer).toBe(false);
  }, 60000);
  it('carries a friend who sails ahead no nearer to the land than the one who leads, nor into a ship', () => {
    // Straight at a coast, away from the gates that lie well off it.
    let fast = 0, dry = 0; for (const id of ['norway', 'sweden', 'denmark'] as RegionId[]) for (const z of [-2000, 0, 2000]) {
      const t = new Trip(id, true), p = t.player; p.x = -(EARTH[id].half[0] + 3000); p.z = z; t.mates = [{ x: p.x + 1800, z }]; t.hold = 1.57;
      for (let s = 0; s < 400; s += 1 / 30) { t.sail(1 / 30, 2.6, 1.57); if (t.o.offer) t.o.toggle(); const [m] = t.mates; if (t.o.n > 1.01) { fast++; for (let a = 0; a < 6.2; a += 0.8) if (terrainHeight(m.x + Math.sin(a) * 100, m.z + Math.cos(a) * 100) > -1.5) dry++; } }
    } expect(fast).toBeGreaterThan(600); expect(dry).toBe(0);
    const w = crossing('norway', 'caribbean')!, q = new Trip('norway', true); q.player.x = w.out.x - 2500; q.player.z = w.out.z; for (let i = 0; i < 300; i++) q.sail(1 / 30, 3, -1.6); q.mates = [{ x: q.player.x - 1500, z: q.player.z }]; q.o.toggle(); q.hold = -1.6; for (let i = 0; i < 60; i++) q.sail(1 / 30, 3, -1.6); expect(q.o.fast).toBe(true); q.ships = [{ x: q.mates[0].x - 700, z: q.mates[0].z, here: true, under: 0, spec: { loa: 100 } }]; for (let i = 0; i < 90; i++) q.sail(1 / 30, 3, -1.6); expect(q.o.fast).toBe(false); expect(q.o.n).toBe(1);
  }, 60000);
  it('beats up to a coast that lies dead to windward, in long boards and a few minutes', () => {
    const c = crossing('norway', 'denmark')!, t = new Trip('norway', true), p = t.player, w = c.course; t.env.wind = (_x, _z, o) => { o.x = -Math.sin(w) * 6; o.z = Math.cos(w) * 6; o.speed = 6; o.from = w; return o; };
    p.place(c.out.x, c.out.z, w - 0.9, 2); p.c.sheet = 0.3; t.hold = w - 0.9; t.o.sailFor('denmark'); let s = 0, sides = 0, side = 0, k = 0;
    for (; s < 600 && !t.calls.length; s += 1 / 60) { t.o.update(1 / 60); if (t.o.offer) t.o.toggle(); t.hold ??= p.heading; const now = Math.sign(p.twa); if (t.o.fast && Math.abs(p.twa) > 0.6 && now !== side) { side = now; sides++; } for (let i = 0; i < 2; i++) { if (k++ % 2 === 0) { t.env.setTime(t.env.t + 1 / 60); steerTo(p, t.hold); } t.env.wind(p.x, p.z, p.wind); p.step(1 / 120, t.env); } }
    expect(t.calls).toEqual(['denmark']); expect(s).toBeLessThan(330); expect(sides).toBeGreaterThan(2); expect(sides).toBeLessThan(14); for (let i = 0; i < 60; i++) t.o.update(1 / 60); expect(p.c.sheet).toBe(0.3); expect(p.c.motor).toBe(0);
  }, 60000);
  it('has deep water between the coasts and the old depths inside', () => {
    setRegion('denmark'); const c = crossing('denmark', 'schlei')!, [w, h] = EARTH.denmark.half; for (let i = 0; i < 60; i++) expect(abyss(((i * 0.37) % 2 - 1) * w, ((i * 0.61) % 2 - 1) * h)).toBe(0);
    const u = Math.sin(c.course), v = -Math.cos(c.course), at = (d: number) => abyss(c.out.x + u * d, c.out.z + v * d); expect(at(c.water / 2)).toBeGreaterThan(300); let was = at(0); expect(was).toBeLessThan(30); for (let d = 0; d < c.water; d += 20) { expect(Math.abs(at(d) - was)).toBeLessThan(12); was = at(d); }
  });
  it('ends the time-lapse for ships, squalls, a capsize and a friend left behind', () => {
    for (const [name, f] of [['ship', (t: Trip) => t.ships = [{ x: t.player.x + 700, z: t.player.z, here: true, under: 0, spec: { loa: 100 } }]], ['squall', (t: Trip) => { t.env.now = { ...t.env.now, storm: 0.8 }; }], ['capsize', (t: Trip) => { t.player.capsized = true; }], ['friend', (t: Trip) => { t.busy = 'Kim'; }]] as [string, (t: Trip) => void][]) {
      const t = new Trip('norway', true), c = crossing('norway', 'caribbean')!; t.player.x = c.out.x - 2500; t.player.z = c.out.z; for (let i = 0; i < 300; i++) t.sail(1 / 30, 3, -1.6); expect(t.o.offer, name).toBe(true); t.o.toggle(); t.hold = -1.6; for (let i = 0; i < 90; i++) t.sail(1 / 30, 3, -1.6); expect(t.o.n, name).toBeGreaterThan(5);
      f(t); for (let i = 0; i < 90; i++) t.sail(1 / 30, 3, -1.6); expect(t.o.fast, name).toBe(false); expect(t.o.n, name).toBe(1); expect(t.o.offer, name).toBe(false);
    }
  });
  it('stays quiet inside a region', () => { const t = new Trip('sweden', true); for (let i = 0; i < 100; i++) t.sail(1, 5, 0); expect(t.env.next).toBeNull(); expect(t.env.ox).toBe(0); expect(t.said).toEqual([]); expect(t.o.mark).toBeNull(); expect(t.view.offing.veil).toBe(0); });
});
describe('nobody gets lost', () => {
  it('reaches a coast from every region on every course, however far it is', () => {
    for (const id of REGION_IDS) for (let k = 0; k < 4; k++) {
      const t = new Trip(id, true), h = ((k + 0.3) / 4) * Math.PI * 2; t.player.x = Math.sin(h) * EARTH[id].land[1] * 1.6; t.player.z = -Math.cos(h) * EARTH[id].land[2] * 1.6; let course = h, sx = 1, n = 0, off = 0;
      for (; n < 2500 && !t.calls.length; n++) { if (sx !== t.env.sx) { sx = t.env.sx; course = wrap(course + Math.PI); } t.sail(1, 60, n < 200 ? course : undefined); if (off < 1e9) off = t.o.mark ? 0 : off + 1; expect(off, `${id} ${k} without a mark`).toBeLessThan(120); if (t.o.gap === 0 && n > 200) break; }
      expect(n, `${id} on ${Math.round((h * 180) / Math.PI)}`).toBeLessThan(2500);
    }
  }, 120000);
  it('goes round the world and over the poles', () => {
    const t = new Trip('norway', true); for (const id of ['caribbean', 'sweden', 'denmark', 'norway'] as RegionId[]) { t.o.sailFor(id); for (let i = 0; i < 4000 && REGION.id !== id || t.o.away; i++) t.sail(1, 40); expect(t.calls.at(-1)).toBe(id); } expect(Math.abs(t.o.east)).toBeGreaterThan(ROUND - 9000); expect(Math.abs(t.o.east)).toBeLessThan(ROUND + 9000);
    const n = new Trip('arctic', true); n.player.x = -9000; for (let i = 0; i < 1500 && n.env.sx > 0; i++) n.sail(0.5, 60, 0); expect(n.env.sx).toBe(-1); expect(n.said.join()).toContain('North Pole'); const z = n.place.z; for (let i = 0; i < 60; i++) n.sail(0.5, 60, Math.PI); expect(n.place.z).toBeGreaterThan(z);
  }, 60000);
});
describe('a room at sea', () => {
  it('reports as ever inside the region, and the place on the water beyond', () => {
    const b = new BoatSim('a', 'laser'); b.place(120, -340, 1); const s = b.pack(); expect(afloat(s, { ox: 0, oz: 0, sx: 1 })).toBe(s); expect(ashore(s, { ox: 0, oz: 0, sx: 1 })).toBe(s);
    for (const w of [{ ox: 4000, oz: -900, sx: 1 }, { ox: 100, oz: 70000, sx: -1 }]) { const q = ashore(afloat(s, w), w); const flip = q[4] * s[4] < 0 ? -1 : 1; q.map((v, i) => (i > 2 && i < 7 ? v * flip : v)).forEach((v, i) => expect(Math.abs(v - s[i]), String(i)).toBeLessThan(0.011)); }
    // Seen by somebody in the next region already, she is where she was.
    const from = { ox: 0, oz: 0, sx: 1 }, to = { ox: 9000, oz: 2000, sx: 1 }; expect(ashore(afloat(s, from), to)[0]).toBeCloseTo(s[0] - 9000, 1);
  });
  it('believes only what can be', () => { const l: Leg = { r: 'norway', to: 'denmark', o: [0, 5, 1], v: [1, 2], n: 3, h: 0.2, t: 8 }; expect(cleanLeg(l)).toEqual(l); for (const q of [null, 4, { ...l, r: 'mars' }, { ...l, o: [0, 0, 0] }, { ...l, v: [NaN, 0] }, { ...l, n: 1e9 }, { ...l, o: [1] }]) expect(cleanLeg(q)).toBeNull(); expect(cleanLeg({ ...l, to: 'moon' })!.to).toBeNull(); });
  it('has every word of the host believed, at top speed, in a sprint, either way round the world, beyond a pole and after days', () => {
    for (const side of [1, -1]) for (const [v, h] of [[0.6, 1.57], [0.6, -1.57], [30, 1.57], [48, -1.57]]) {
      const t = new Trip('norway', true); if (side < 0) t.enter(null, { x: 0, z: 0 }, true); t.env.ox = -side * 3e8; t.env.oz = 2e8; t.env.setTime(9e6); t.o.late = 9e4; t.player.x = -(EARTH.norway.half[0] + 4000); t.player.z = 0; t.o.away = true; let top = 0, fast = 0, low = 1e9;
      // First as slow as she may be, then all at once with the lever down.
      for (let i = 0; i < 900; i++) { t.o.fast = i > 30; t.hold = h; t.sail(1 / 30, i < 500 ? 0.6 : v, h); const q = t.o.report(), l = cleanLeg(JSON.parse(JSON.stringify(q))); expect(l).toEqual(JSON.parse(JSON.stringify(q))); expect(l!.o[2]).toBe(side); top = Math.max(top, q.n); fast = Math.max(fast, Math.hypot(...q.v)); low = Math.min(low, q.n); }
      expect(top).toBeGreaterThan(MOST - 2); expect(top).toBeLessThanOrEqual(MOST); expect(low).toBe(1); expect(fast).toBeLessThanOrEqual(SWEEP + 0.01); expect(fast).toBeGreaterThan(60);
    }
    const q = { r: 'norway', to: null, o: [0, 0, 1], v: [0, 0], n: 1, h: 0, t: 1 } as Leg; for (const w of [{ n: MOST + 1 }, { v: [SWEEP + 1, 0] }, { o: [FAR * 1.1, 0, 1] }, { t: 1e9 }, { h: 1e9 }]) expect(cleanLeg({ ...q, ...w })).toBeNull();
  });
  it('stays inside with an older version on board', () => { const t = new Trip('norway', true); t.old = 'Kim has an older version'; expect(t.o.sailFor('denmark')).toBe(t.old); t.player.x = -9000; for (let i = 0; i < 300; i++) t.sail(1, 30, -1.57); expect(REGION.id).toBe('norway'); expect(t.turns).toEqual([]); expect(t.said).toEqual([t.old]); expect(t.o.mark).not.toBeNull(); expect(t.o.coast).toBe('norway'); });
  it.each([4, 0.8])('has the guests where the host is, water and all, at %d m/s', (v) => {
    // The host's way first, then the guest's with everything that was heard of it: two devices in one memory would build their regions over and over.
    const c = crossing('denmark', 'schlei')!, a = new Trip('denmark', true), heard: { leg: Leg | null; v: number[]; at: number[]; on: number[]; r: RegionId }[] = []; a.player.x = c.out.x; a.player.z = c.out.z; a.o.sailFor('schlei'); let top = 0;
    for (let i = 0; i < 60000 && !a.calls.length; i++) { a.env.t = i / 20; top = Math.max(top, a.o.n); a.sail(1 / 20, v); if (a.o.offer) a.o.toggle(); a.hold = a.player.heading; heard.push({ leg: i % 5 ? null : cleanLeg(JSON.parse(JSON.stringify(a.o.report()))), v: [a.player.vx, a.player.vz], at: [a.env.ox + a.player.x, a.env.oz + a.player.z], on: [a.player.x, a.player.z], r: REGION.id }); }
    const b = new Trip('denmark', true); b.leads = false; b.player.x = c.out.x + 80; b.player.z = c.out.z; expect(b.o.sailFor('schlei')).toContain('host'); let worst = 0;
    heard.forEach((q, i) => { b.env.t = i / 20; if (q.leg) b.o.leg = q.leg; b.sail(1 / 20, v, Math.atan2(q.v[0], -q.v[1])); if (REGION.id === q.r) worst = Math.max(worst, Math.hypot(b.player.x - q.on[0], b.player.z - q.on[1]), Math.hypot(b.env.ox + b.player.x - q.at[0], b.env.oz + b.player.z - q.at[1])); }); for (let i = 0; i < 200 && !b.calls.length; i++) b.sail(1 / 20, v, a.player.heading);
    expect(worst).toBeLessThan(200); expect(top).toBeGreaterThan(v < 1 ? MOST - 5 : 20); expect(b.turns).toEqual(['denmark>schlei']); expect(b.said.filter((s) => /time fly\. Next land: /.test(s)).length).toBeGreaterThan(0); expect(Math.abs(b.env.cfg.hour - a.env.cfg.hour)).toBeLessThan(0.02); expect(REGION.id).toBe('schlei');
  }, 60000);
});
