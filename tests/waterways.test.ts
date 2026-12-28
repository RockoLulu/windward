import { describe, expect, it } from 'vitest';
import { Cruiser } from '../src/game/session.ts';
import { BoatSim } from '../src/sim/boat.ts';
import { BOATS, SAILING } from '../src/sim/boats.ts';
import { DEG } from '../src/sim/math.ts';
import { buildCourse } from '../src/sim/race.ts';
import { WATERWAYS } from '../src/sim/seafloor.ts';
import { bump, buoyAhead, settle, type Seamark } from '../src/sim/seamarks.ts';
import { Env } from '../src/sim/weather.ts';
import { DepthMap, HARBOURS, REGIONS, REGION_IDS, ROUTES, SEAMARKS, TREASURES, WORLD_HALF, berth, setRegion, terrainHeight } from '../src/sim/world.ts';

/** Every place a boat drawing `d` metres can get to from the middle, on a 20 m grid. */
function reachable(d: number) {
  const S = 20, n = Math.floor(WORLD_HALF / S), w = 2 * n + 1, seen = new Uint8Array(w * w), todo = [n * w + n];
  while (todo.length) { const k = todo.pop()!, i = k % w, j = (k / w) | 0; if (seen[k]) continue; if (terrainHeight((i - n) * S, (j - n) * S) > -d) { seen[k] = 2; continue; } seen[k] = 1; if (i > 0) todo.push(k - 1); if (i < n * 2) todo.push(k + 1); if (j > 0) todo.push(k - w); if (j < n * 2) todo.push(k + w); }
  return (x: number, z: number) => [0, 1].some((a) => [0, 1].some((b) => seen[(Math.floor(z / S) + a + n) * w + Math.floor(x / S) + b + n] === 1));
}
const along = (l: (typeof ROUTES)[0], step: number, f: (x: number, z: number, half: number, hx: number, hz: number) => void) => { for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]), hx = (b[0] - a[0]) / d, hz = (b[1] - a[1]) / d; for (let q = 0; q <= d; q += step) f(a[0] + hx * q, a[1] + hz * q, a[2] + (b[2] - a[2]) * (q / d), hx, hz); } };

// The Schlei is real, 38 km wide and shallow: schlei.test.ts has limits of its own for it.
describe.each(REGION_IDS.filter((r) => r !== 'schlei'))('waterways of %s', (id) => {
  it('lead every harbour to open water for a ship drawing 5.2 metres', () => {
    setRegion(id); const at = reachable(5.7);
    for (const h of HARBOURS) for (let i = 0; i < 6; i++) { const { x, z } = berth(h, i); expect(terrainHeight(x, z), `${h.name}, boat ${i}`).toBeLessThan(-5.7); expect(at(x, z), h.name).toBe(true); }
    expect(at(0, 0)).toBe(true); for (const l of ROUTES) expect(at(l[0][0], l[0][1])).toBe(true);
  });
  it('are deep down the middle and nearly to the buoys', () => {
    setRegion(id); ROUTES.forEach((l, i) => along(l, 10, (x, z, half, hx, hz) => {
      const name = `${WATERWAYS[id].fairways[i].name} ${x.toFixed(0)}, ${z.toFixed(0)}`; expect(terrainHeight(x, z), name).toBeLessThan(HARBOURS.some((h) => Math.hypot(h.x - x, h.z - z) < 130) ? -6 : -7.5);
      if (HARBOURS.every((h) => Math.hypot(h.x - x, h.z - z) > 150)) for (const s of [-0.75, 0.75]) expect(terrainHeight(x + hz * half * s, z - hx * half * s), name).toBeLessThan(-6);
    }));
  });
  it('have buoys afloat at their edges, with red on the correct hand', () => {
    setRegion(id); expect(SEAMARKS.length).toBeGreaterThan(5);
    for (const m of SEAMARKS) {
      expect(terrainHeight(m.x, m.z), `${m.kind} ${m.no}`).toBeLessThan(-2.5); expect(m.roads).toBe(Math.hypot(m.x, m.z) < 1500);
      for (const o of SEAMARKS) if (o !== m) expect(Math.hypot(o.x - m.x, o.z - m.z)).toBeGreaterThan(70);
      if (m.kind !== 'red' && m.kind !== 'green') continue;
      // Even red and odd green; cans to port in either system.
      expect(m.no % 2).toBe(m.kind === 'red' ? 0 : 1); expect(m.can).toBe((m.kind === 'red') === (id !== 'caribbean'));
      // Where two waterways meet it has to fit one of them.
      const fits = ROUTES.some((l, i) => { if (WATERWAYS[id].fairways[i].quiet) return false; let best = 1e9, lat = 0, half = 0; along(l, 5, (x, z, w, hx, hz) => { const d = Math.hypot(m.x - x, m.z - z); if (d < best) { best = d; lat = (m.z - z) * hx - (m.x - x) * hz; half = w; } }); return best < half + 5 && lat > 0 === !m.can; });
      expect(fits, `${m.kind} ${m.no} at ${m.x.toFixed(0)}, ${m.z.toFixed(0)}`).toBe(true);
    }
  });
  it('leave the race courses deep and free of buoys', () => {
    setRegion(id); const sea = SEAMARKS.filter((m) => !m.roads);
    for (const b of SAILING) for (const course of ['wl', 'tri'] as const) for (let w = 0; w < 360; w += 15) {
      const c = buildCourse(BOATS[b], { course, laps: 1, length: 2, countdown: 60, match: false, entries: 6 }, w * DEG), pts = [c.pin, c.boat, ...c.marks];
      const L = Math.max(...pts.map((p) => Math.hypot(p.x, p.z))); expect(L).toBeLessThan(1300); let top = -99, gap = 1e9; for (const p of pts) { for (const m of sea) gap = Math.min(gap, Math.hypot(m.x - p.x, m.z - p.z)); for (let a = 0; a < 360; a += 30) top = Math.max(top, terrainHeight(p.x + Math.sin(a) * 90, p.z + Math.cos(a) * 90)); }
      expect(top, `${b} ${course} ${w}`).toBeLessThan(-7); expect(gap).toBeGreaterThan(140);
    }
  });
  it('leave no barrel behind a bar', () => { setRegion(id); const at = reachable(1.6); for (const t of TREASURES) expect(at(t.x, t.z), `${t.x.toFixed(0)}, ${t.z.toFixed(0)}`).toBe(true); });
  it('shelve towards the shore', () => {
    setRegion(id); const m = new DepthMap(4), N = m.nx, near: number[] = [], shoals: number[] = [];
    for (let j = 2; j < N - 2; j++) for (let i = 2; i < N - 2; i++) { const h = m.depth[j * N + i]; if (h < 0 && [1, -1, N, -N].some((o) => m.depth[j * N + i + o] > 0)) near.push(h); }
    near.sort((a, b) => a - b); expect(near[Math.floor(near.length / 2)]).toBeGreaterThan(id === 'norway' || id === 'sweden' ? -6 : -3.5);
    if (REGIONS[id].seabed <= -60) return; // Deep right up to the rocks.
    // Much of what lies within 300 m of the edge of a waterway is too shallow for a keel.
    ROUTES.forEach((l) => along(l, 60, (x, z, half, hx, hz) => { if (Math.hypot(x, z) > 1700) for (const s of [-1, 1]) for (const o of [100, 200]) { const h = terrainHeight(x + hz * s * (half + o), z - hx * s * (half + o)); if (h < 0) shoals.push(h > -4 ? 1 : 0); } }));
    expect(shoals.reduce((a, b) => a + b, 0) / shoals.length).toBeGreaterThan(0.25);
  });
  it('are safe for the cruisers', () => {
    setRegion(id); const env = new Env({ seed: 5, region: id, weather: 'fair', windFrom: 200 * DEG, hour: 12, dayRate: 0 }, new DepthMap(200 * DEG)), l = ROUTES[0], boats = (['swan60', 'j70'] as const).map((b, i) => { const s = new BoatSim(b, b), p = l[Math.min(l.length - 2, 3)]; env.wind(p[0], p[1], s.wind); s.place(p[0] + i * 40, p[1], s.wind.from + 1.6, 2); return s; }), cs = boats.map((b, i) => new Cruiser(b, 11 + i)); let ground = 0;
    for (let i = 0; i < 120 * 240; i++) { if (i % 2) { env.setTime(env.t + 1 / 60); for (const c of cs) c.update(1 / 60, boats); } for (const b of boats) { b.step(1 / 120, env); for (const e of b.events.splice(0)) if (e === 'ground') ground++; } }
    expect(ground).toBe(0);
  }, 60000);
});

describe('buoys', () => {
  const mark = (x: number, z: number): Seamark => ({ x, z, kind: 'red', can: true, no: 2, pillar: false, roads: false, phase: 0, dx: 0, dz: 0 });
  it('are pushed aside by a hull, slow it a little and swing back', () => {
    const b = new BoatSim('a', 'j70'); b.place(0, 0, 0, 3); const v = -b.vz, m = [mark(0.4, -3.6)]; let hits = 0;
    for (let i = 0; i < 60; i++) { b.z += b.vz / 60; if (bump(b, m)) hits++; }
    expect(hits).toBeGreaterThan(0); expect(-b.vz).toBeLessThan(v); expect(-b.vz).toBeGreaterThan(v * 0.4); expect(Math.hypot(m[0].dx, m[0].dz)).toBeGreaterThan(0.1);
    settle(m, 20); expect(m[0].dx).toBe(0);
  });
  it('are seen ahead on the correct side', () => { expect(buoyAhead([mark(2, -40)], 0, 0, 0, -1, 60, 5)).toBe(1); expect(buoyAhead([mark(-2, -40)], 0, 0, 0, -1, 60, 5)).toBe(-1); expect(buoyAhead([mark(9, -40)], 0, 0, 0, -1, 60, 5)).toBe(0); expect(buoyAhead([mark(0, 40)], 0, 0, 0, -1, 60, 5)).toBe(0); });
});
