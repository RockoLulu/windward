import { describe, expect, it } from 'vitest';
import { BoatSim } from '../src/sim/boat.ts';
import { LAND_HALF } from '../src/sim/shores.ts';
import { SHIPS, TRAFFIC } from '../src/sim/ships.ts';
import { CYCLE, Traffic, between, type Spot } from '../src/sim/traffic.ts';
import { Wash } from '../src/sim/wash.ts';
import { SIZE, WATERS, Watersports } from '../src/sim/watersports.ts';
import { Env } from '../src/sim/weather.ts';
import { HARBOURS, REGION_IDS, SEAMARKS, berth, setRegion, terrainHeight } from '../src/sim/world.ts';

const spot = (): Spot => ({ x: 0, z: 0, hx: 0, hz: 0, v: 0 });

describe.each(REGION_IDS.filter((id) => TRAFFIC[id]))('ships of %s', (id) => {
  for (const seed of [1, 77, 4242]) it(`stay afloat, clear of buoys, of moored boats and of each other, seed ${seed}`, () => {
    setRegion(id); const t = new Traffic(seed); expect(t.ships.length).toBeGreaterThan(8);
    // The worst cases over a whole timetable, and where they were.
    const least = { depth: [9, ''], quay: [9, ''], buoy: [99, ''], berth: [99, ''], jump: [9, ''], gap: [99, ''] } as Record<string, [number, string]>, note = (k: string, v: number, s: string, o: Spot, q: number) => { if (v < least[k][0]) least[k] = [v, `${s} at ${o.x.toFixed(0)}, ${o.z.toFixed(0)}, ${q} s`]; };
    const berths = HARBOURS.flatMap((h) => Array.from({ length: 6 }, (_, i) => berth(h, i)));
    for (const s of t.ships) {
      const o = spot(), L = s.spec.loa, B = s.spec.beam, was = spot(); let had = false;
      const off = (x: number, z: number) => { const dx = x - o.x, dz = z - o.z; return dx * dx + dz * dz > (L + 40) ** 2 ? 99 : Math.hypot(Math.max(0, Math.abs(dx * o.hx + dz * o.hz) - L / 2), Math.max(0, Math.abs(dz * o.hx - dx * o.hz) - B / 2)); };
      for (let q = 0; q < CYCLE; q += 5) {
        if (!s.at(q, o)) { had = false; continue; }
        if (had) note('jump', s.spec.kn * 0.5144 * 5 * 1.12 + 0.5 - Math.hypot(o.x - was.x, o.z - was.z), s.id, o, q); had = true; Object.assign(was, o);
        if (Math.max(Math.abs(o.x), Math.abs(o.z)) > LAND_HALF - L) continue;
        const port = t.landings.some((l) => Math.hypot(l.x - o.x, l.z - o.z) < 300);
        for (const a of [-0.5, 0, 0.5]) for (const b of [-0.5, 0.5]) note(port ? 'quay' : 'depth', -terrainHeight(o.x + o.hx * a * L - o.hz * b * B, o.z + o.hz * a * L + o.hx * b * B) - s.spec.draft, s.id, o, q);
        for (const m of SEAMARKS) note('buoy', off(m.x, m.z), s.id, o, q); for (const p of berths) note('berth', off(p.x, p.z), s.id, o, q);
      }
    }
    const a = spot(), b = spot(); for (let q = 0; q < CYCLE; q += 5) for (let i = 0; i < t.ships.length; i++) if (t.ships[i].at(q, a)) for (let j = 0; j < i; j++) if (t.ships[j].at(q, b) && Math.hypot(a.x - b.x, a.z - b.z) < 250) note('gap', between(a, t.ships[i].spec, b, t.ships[j].spec), `${t.ships[i].id} and ${t.ships[j].id}`, a, q);
    for (const [k, min] of [['depth', 1.2], ['quay', 0.6], ['buoy', 8], ['berth', 25], ['jump', 0], ['gap', 9]] as const) expect(least[k][0], `${k}: ${least[k][1]}`).toBeGreaterThan(min);
  });
});

it('sails the same ships for the same seed, whenever a device joins', () => {
  setRegion('sweden'); const a = new Traffic(9), b = new Traffic(9), c = new Traffic(10); for (let t = 0; t < 900; t += 0.5) a.update(t, 1, 0, 0, []); b.update(900, 1, 0, 0, []); a.update(900, 1, 0, 0, []); c.update(900, 1, 0, 0, []);
  const list = (t: Traffic) => t.ships.map((s) => (s.here ? [s.id, s.look, s.x, s.z, s.v] : [s.id, s.look])); expect(list(a)).toEqual(list(b)); expect(list(a)).not.toEqual(list(c));
});

it('pushes a boat aside, warns it first, and rocks it with its waves', () => {
  setRegion('mediterranean'); const T = new Traffic(3), s = T.ships.find((q) => q.kind === 'feeder')!, l = s.legs[0], t0 = l.start + l.dur / 2; s.at(t0, s); const b = new BoatSim('b', 'laser'); b.place(s.x + s.hx * 200, s.z + s.hz * 200, 0); let hits = 0;
  for (let t = t0; t < t0 + 60; t += 1 / 60) { T.update(t, 0, b.x, b.z, [b]); if (T.strike(b) > 1) hits++; b.x += b.vx / 60; b.z += b.vz / 60; const dx = b.x - s.x, dz = b.z - s.z, a = dx * s.hx + dz * s.hz, q = Math.abs(dz * s.hx - dx * s.hz); if (Math.abs(a) < SHIPS.feeder.loa * 0.25) expect(q).toBeGreaterThan(SHIPS.feeder.beam / 2 - 0.5); }
  expect(hits).toBeGreaterThan(0); expect(T.horns.some((h) => h.blasts === 5 || h.blasts === 1)).toBe(true);
  const w = new Wash(); w.add(0, 0, 0, -1, 7, 0.4, 20, 0, 140, 1); let top = 0, ahead = 0; for (let z = 70; z < 400; z += 2) for (let x = -200; x < 200; x += 2) top = Math.max(top, Math.abs(w.height(x, z))); for (let z = -300; z < -71; z += 5) for (let x = -200; x < 200; x += 5) ahead = Math.max(ahead, Math.abs(w.height(x, z)));
  expect(top).toBeGreaterThan(0.15); expect(top).toBeLessThan(0.55); expect(ahead).toBe(0);
});

describe.each(REGION_IDS.filter((id) => WATERS[id]))('water sports of %s', (id) => {
  it('stay in water deep enough, off the lanes and buoys, and make room for a boat', () => {
    setRegion(id); const waters = WATERS[id]!.map((w) => ({ ...w, chance: 1 })), ships = new Traffic(77), boat = new BoatSim('b', 'laser'); let seen = 0, depth = 99, buoy = 99, ship = 999, near = 999, jump = 0; const o = spot();
    for (const weather of ['fair', 'fresh'] as const) {
      const env = new Env({ seed: 5, region: id, weather, windFrom: 3.7, hour: 12, dayRate: 0 }), S = new Watersports(5, waters), last = new Map<object, [number, number]>(); const dt = 1 / 10;
      for (let t = 0; t < 500; t += dt) {
        env.setTime(t); const w = waters[Math.floor(t / 125) % waters.length]; boat.x = w.x + 200 * Math.cos(t / 28); boat.z = w.z + 200 * Math.sin(t / 19); S.update(env, dt, [boat]);
        for (const p of S.parties) if (p.out) for (const r of p.riders) {
          seen++; depth = Math.min(depth, -terrainHeight(r.x, r.z)); for (const m of SEAMARKS) buoy = Math.min(buoy, Math.hypot(m.x - r.x, m.z - r.z)); if (t > 10) near = Math.min(near, Math.hypot(boat.x - r.x, boat.z - r.z));
          const q = last.get(r); if (q) jump = Math.max(jump, Math.hypot(r.x - q[0], r.z - q[1]) / dt); last.set(r, [r.x, r.z]); if (Math.round(t * 10) % 50 === 0) for (const s of ships.ships) if (s.at(t * 14, o)) ship = Math.min(ship, Math.hypot(o.x - r.x, o.z - r.z) - s.spec.loa / 2);
        }
      }
    }
    expect(seen).toBeGreaterThan(1000); expect(depth).toBeGreaterThan(1.2); expect(buoy).toBeGreaterThan(8); expect(ship).toBeGreaterThan(40); expect(near).toBeGreaterThan(9); expect(jump).toBeLessThan(26);
  });
});

it('sends out the same people everywhere, and nobody at night or in a gale', () => {
  setRegion('caribbean'); const run = (weather: 'fair' | 'gale', hour: number) => { const env = new Env({ seed: 8, region: 'caribbean', weather, windFrom: 1, hour, dayRate: 0 }), S = new Watersports(8); let n = 0; for (let t = 0; t < 5400; t += 2) { env.setTime(t); S.update(env, 2, []); for (const p of S.parties) if (p.out) n++; } return { n, at: S.parties.map((p) => p.riders.map((r) => [r.x, r.z, r.look])) }; };
  const a = run('fair', 12); expect(a.n).toBeGreaterThan(500); expect(run('fair', 12)).toEqual(a); expect(run('gale', 12).n).toBe(0); expect(run('fair', 23).n).toBe(0); expect(SIZE.ski[0]).toBeGreaterThan(SIZE.jet[0]);
});
