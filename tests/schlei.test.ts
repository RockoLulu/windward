import { describe, expect, it } from 'vitest';
import { BoatSim } from '../src/sim/boat.ts';
import { BOATS, BOAT_IDS, SAILING, type BoatId } from '../src/sim/boats.ts';
import { Crossings, local } from '../src/sim/crossings.ts';
import { DEG } from '../src/sim/math.ts';
import { LOCAL, WORKBOATS, Workboat } from '../src/sim/workboats.ts';
import { TRAFFIC } from '../src/sim/ships.ts';
import { WATERS as SPORTS } from '../src/sim/watersports.ts';
import { Passage, Track } from '../src/sim/passage.ts';
import { buildCourse } from '../src/sim/race.ts';
import { PLACES } from '../src/sim/schlei-data.ts';
import { HAITHABU, WATERS } from '../src/sim/schlei.ts';
import { Env } from '../src/sim/weather.ts';
import { DepthMap, HALF_X, HALF_Z, HARBOURS, ISLANDS, LIGHTHOUSES, REGIONS, ROUTES, SEAMARKS, TREASURES, WORLD_HALF, arena, berth, setRegion, terrainHeight } from '../src/sim/world.ts';

setRegion('schlei'); const way = ROUTES[0];
const along = (step: number, f: (x: number, z: number, hx: number, hz: number, s: number) => void) => { let s = 0; for (let i = 1; i < way.length; i++) { const [a, b] = [way[i - 1], way[i]], d = Math.hypot(b[0] - a[0], b[1] - a[1]), hx = (b[0] - a[0]) / d, hz = (b[1] - a[1]) / d; for (let q = 0; q < d; q += step) f(a[0] + hx * q, a[1] + hz * q, hx, hz, s + q); s += d; } return s; };
/** Every place a boat drawing `d` metres can get to from the open Baltic, on a 20 m grid. */
const reach = new Map<number, (x: number, z: number) => boolean>(), reachable = (d: number) => {
  const S = 20, nx = (HALF_X * 2) / S, nz = (HALF_Z * 2) / S, seen = new Uint8Array(nx * nz), key = (x: number, z: number) => Math.floor((z + HALF_Z) / S) * nx + Math.floor((x + HALF_X) / S), todo = [key(way[0][0], way[0][1])]; if (reach.has(d)) return reach.get(d)!;
  while (todo.length) { const k = todo.pop()!, i = k % nx, j = (k / nx) | 0; if (seen[k]) continue; if (terrainHeight((i + 0.5) * S - HALF_X, (j + 0.5) * S - HALF_Z) > -d) { seen[k] = 2; continue; } seen[k] = 1; if (i) todo.push(k - 1); if (i < nx - 1) todo.push(k + 1); if (j) todo.push(k - nx); if (j < nz - 1) todo.push(k + nx); }
  const f = (x: number, z: number) => [-10, 10].some((a) => [-10, 10].some((b) => seen[key(x + a, z + b)] === 1)); reach.set(d, f); return f;
};
const X = new Crossings(), draught = (id: BoatId) => new BoatSim('a', id).draft;

describe('the Schlei', () => {
  it('has its landmarks where they stand', () => {
    const at = (lat: number, lon: number): [number, number] => [(lon - 9.8275) * 64533, -(lat - 54.585) * 111330], P = (n: string): [number, number] => [PLACES[n][0], PLACES[n][1]];
    // Published positions, degrees and minutes rounded, so within a street or two.
    for (const [n, p, lat, lon] of [['cathedral', P('dom'), 54.5136, 9.5692], ['Gottorf', P('gottorf'), 54.5117, 9.5411], ['Haithabu', [HAITHABU.x, HAITHABU.z], 54.4911, 9.5653], ['Schleimünde light', [LIGHTHOUSES[0].x, LIGHTHOUSES[0].z], 54.6717, 10.0361], ['Lindaunis bridge', P('lindaunisSued'), 54.5836, 9.8197], ['Kappeln bridge', P('kappelnBruecke1'), 54.6594, 9.9361]] as [string, [number, number], number, number][]) expect(Math.hypot(p[0] - at(lat, lon)[0], p[1] - at(lat, lon)[1]), n).toBeLessThan(260);
  });
  it('can be sailed from the Baltic to Schleswig', () => {
    const len = along(10, (x, z, hx, hz) => { expect(terrainHeight(x, z), `${x.toFixed(0)}, ${z.toFixed(0)}`).toBeLessThan(-5); const w = X.bridges.some((q) => Math.abs(local(q, x, z)[1]) < 45 && Math.abs(local(q, x, z)[0]) < 40) ? 9 : 18; for (const s of [-w, w]) expect(terrainHeight(x + hz * s, z - hx * s), `${x.toFixed(0)}, ${z.toFixed(0)}, ${s}`).toBeLessThan(-4); });
    expect(len).toBeGreaterThan(40000); expect(len).toBeLessThan(46000); const at = reachable(4.4); for (const p of way) expect(at(p[0], p[1])).toBe(true);
  });
  it('is shallow beside the channel', () => {
    let shoal = 0, n = 0; along(60, (x, z, hx, hz, s) => { if (s < 3500) return; for (const o of [-250, -150, 150, 250]) { const h = terrainHeight(x + hz * o, z - hx * o); if (h < 0) { n++; if (h > -4.4) shoal++; } } }); expect(shoal / n).toBeGreaterThan(0.6);
  });
  it('gives every class a start at every quay, with a way out to sea', () => {
    expect(HARBOURS.length).toBe(10); expect(REGIONS.schlei.harbours[0][0]).toBe(HARBOURS[0].name);
    for (const h of HARBOURS) { const e = terrainHeight(h.x, h.z); expect(e, h.name).toBeGreaterThan(0.2); expect(e, h.name).toBeLessThan(2.5); for (const id of BOAT_IDS) { const d = draught(id), at = reachable(d + 0.4); for (let i = 0; i < 6; i++) { const p = berth(h, i, d); expect(terrainHeight(p.x, p.z), `${id} at ${h.name}, boat ${i}`).toBeLessThan(-d - 0.6); expect(at(p.x, p.z), `${id} out of ${h.name}`).toBe(true); } } }
  }, 60000);
  it('starts a ship drawing 5.2 metres off the mouth, in deep water', () => { for (const h of HARBOURS) for (let i = 0; i < 4; i++) { const p = berth(h, i, 5.2); expect(p.x).toBeGreaterThan(14500); expect(terrainHeight(p.x, p.z)).toBeLessThan(-7); } });
  it('has its buoys afloat and on the correct hand', () => {
    let good = 0, n = 0; expect(SEAMARKS.length).toBeGreaterThan(200);
    for (const m of SEAMARKS) { if (m.post) continue; expect(terrainHeight(m.x, m.z), `${m.kind} ${m.label}`).toBeLessThan(-0.4); if (m.kind !== 'red' && m.kind !== 'green') continue; expect(m.can).toBe(m.kind === 'red'); let best = 1e9, lat = 0; along(10, (x, z, hx, hz) => { const d = Math.hypot(m.x - x, m.z - z); if (d < best) { best = d; lat = (m.z - z) * hx - (m.x - x) * hz; } }); if (best < 60 && best > 6) { n++; if (lat > 0 === (m.kind === 'green')) good++; } }
    expect(n).toBeGreaterThan(60); expect(good / n).toBeGreaterThan(0.94);
  });
  it('has room for every race', () => {
    for (const id of SAILING) { const d = draught(id), c0 = arena(d, !!BOATS[id].flight); for (const course of ['wl', 'tri'] as const) for (let w = 0; w < 360; w += 15) { const c = buildCourse(BOATS[id], { course, laps: 1, length: 2, countdown: 60, match: false, entries: 6 }, w * DEG, c0.x, c0.z); for (const p of [c.pin, c.boat, ...c.marks]) for (let a = 0; a < 360; a += 30) { const x = p.x + Math.sin(a) * 90, z = p.z + Math.cos(a) * 90; expect(Math.max(Math.abs(x) - HALF_X, Math.abs(z) - HALF_Z)).toBeLessThan(-300); expect(terrainHeight(x, z), `${id} ${course} ${w}`).toBeLessThan(-d - 0.7); } } }
  });
  it('puts lights and names on land, barrels within reach', () => {
    for (const l of LIGHTHOUSES) expect(terrainHeight(l.x, l.z), l.name).toBeGreaterThan(1); for (const i of ISLANDS) expect(terrainHeight(i.x, i.z), i.name).toBeGreaterThan(0); for (const [n, x, z] of WATERS) expect(terrainHeight(x, z), n).toBeLessThan(0);
    const at = reachable(1.4); expect(TREASURES.length).toBe(24); for (const t of TREASURES) expect(at(t.x, t.z), `${t.x.toFixed(0)}, ${t.z.toFixed(0)}`).toBe(true);
  });
  it('gives way to the other regions and comes back the same', () => { const h = way.map((p) => terrainHeight(p[0], p[1])); setRegion('sweden'); expect(HALF_X).toBe(WORLD_HALF); expect(new DepthMap(1).nx).toBe(new DepthMap(1).nz); setRegion('denmark'); setRegion('norway'); setRegion('schlei'); expect(HALF_X).toBe(19200); expect(way.map((p) => terrainHeight(p[0], p[1]))).toEqual(h); });
});

describe('bridges and ferries', () => {
  const [lind, fresh, kap] = X.bridges, towards = (id: BoatId, q: typeof kap, d: number, v: number) => { const b = new BoatSim(id, id), h = Math.atan2(q.uz, q.ux) + Math.PI; b.place(q.x - q.uz * d, q.z + q.ux * d, h, v); if ((b.vx * -q.uz + b.vz * q.ux) > 0) b.place(b.x, b.z, h + Math.PI, v); return b; };
  it('stand across the channel', () => { for (const q of [lind, fresh, kap]) { let best = 1e9; along(2, (x, z) => { const [u, v] = local(q, x, z); if (Math.abs(v) < 3) best = Math.min(best, Math.abs(u)); }); expect(best, q.name).toBeLessThan(q.clear * 0.45); } });
  it('hold a mast back while shut and open for whoever comes', () => {
    for (const q of [lind, kap]) for (const id of ['laser', 'comfortina39', 'swan60'] as const) {
      const b = towards(id, q, 60, 3); let t = 0, held = false; q.open = 0; q.state = 'shut'; const v0 = [b.vx, b.vz];
      for (; t < 90 && local(q, b.x, b.z)[1] > -q.deck - 15; t += 1 / 60) { b.vx = v0[0]; b.vz = v0[1]; b.x += b.vx / 60; b.z += b.vz / 60; X.update(1 / 60, [b]); if (X.block(b)) { held = true; expect(q.open).toBeLessThan(0.94); expect(Math.abs(local(q, b.x, b.z)[1])).toBeGreaterThan(q.deck * 0.8); } }
      expect(held, id).toBe(true); expect(local(q, b.x, b.z)[1], `${id} through the ${q.name}`).toBeLessThan(-q.deck); expect(t).toBeLessThan(60);
      for (let i = 0; i < 60 * 90; i++) X.update(1 / 60, []); expect(q.open).toBe(0);
    }
  });
  it('stop a ferry short of a boat in its way', () => { for (const f of new Crossings().ferries) { const Y = new Crossings(), g = Y.ferries.find((o) => o.name === f.name)!, b = new BoatSim('a', 'j70'); b.place(f.ax + f.ux * f.run * 0.6, f.az + f.uz * f.run * 0.6, 0, 0); for (let i = 0; i < 60 * 60; i++) { Y.update(1 / 60, [b]); expect(Y.block(b)).toBe(''); } expect(g.s).toBeGreaterThanOrEqual(g.half); for (let i = 0; i < 60 * 400; i++) Y.update(1 / 60, []); expect(g.s).toBeGreaterThanOrEqual(g.half - 1); expect(g.s).toBeLessThanOrEqual(g.run - g.half + 1); } });
  it('let the small commercial craft through, in the channel all the way', () => {
    const t = new Track(way); expect(LOCAL.schlei!.every((k) => WORKBOATS[k].loa < 30)).toBe(true); expect(TRAFFIC.schlei).toBeUndefined(); expect(SPORTS.schlei).toBeUndefined();
    for (const [i, kind] of LOCAL.schlei!.entries()) for (const [q, dir] of [[kap, 1], [lind, -1]] as const) {
      const X2 = new Crossings(), [at] = t.find(q.x, q.z), w = new Workboat(kind, t, at - dir * 800, dir, X2, i); let off = 0;
      for (let k = 0; k < 900 * 60 && (w.s - at) * dir < 700; k++) { X2.update(1 / 60, [w]); w.update(1 / 60, [w]); if (k % 30 === 0) { off = Math.max(off, t.find(w.x, w.z, w.s)[1]); const b = X2.bridges.find((o) => o.name === q.name)!, d = Math.hypot(w.x - b.x, w.z - b.z); if (d < 4) { expect(b.open, `${kind} under ${b.name}`).toBeGreaterThan(0.9); expect(t.find(w.x, w.z, w.s)[1]).toBeLessThan(b.clear - w.spec.hull.beam / 2); } } }
      expect((w.s - at) * dir, `${kind} at ${q.name}`).toBeGreaterThan(699); expect(off, kind).toBeLessThan(22);
    }
  }, 30000);
  it('make them stop for a boat that lies in their way', () => {
    const t = new Track(way), w = new Workboat('excursion', t, 9000, 1, null, 1), b = new BoatSim('a', 'laser'), [x, z] = t.point(9300, 1, w.off); b.place(x, z, 0, 0);
    for (let k = 0; k < 200 * 60; k++) { w.update(1 / 60, [w, b]); expect(w.block(b)).toBe(false); } expect(w.sog).toBeLessThan(0.1); expect(Math.hypot(w.x - x, w.z - z)).toBeLessThan(60);
  });
  it('let a yacht on passage through, wind or no wind', () => {
    for (const [id, q, from] of [['comfortina39', kap, 200], ['j70', lind, 240]] as const) {
      const X2 = new Crossings(), env = new Env({ seed: 5, region: 'schlei', weather: 'fair', windFrom: from * DEG, hour: 12, dayRate: 0 }, new DepthMap(from * DEG)), b = new BoatSim(id, id); b.x = q.x; b.z = q.z; const p = new Passage(b, new Track(way), 1, X2), s0 = p.s; const [x, z, hx, hz] = p.track.point(s0 - 700, 1, 8); env.wind(x, z, b.wind); b.place(x, z, Math.atan2(hx, -hz), 2); p.find(); let ground = 0, hit = 0, t = 0;
      for (; t < 1200 && p.s < s0 + 500; t += 1 / 60) { env.setTime(t); X2.update(1 / 60, [b]); p.update(1 / 60, [b]); b.step(1 / 120, env); b.step(1 / 120, env); if (X2.block(b)) hit++; for (const e of b.events.splice(0)) if (e === 'ground') ground++; }
      expect(p.s, `${id} at the ${q.name}`).toBeGreaterThan(s0 + 499); expect(ground).toBe(0); expect(hit).toBe(0);
    }
  }, 60000);
});
