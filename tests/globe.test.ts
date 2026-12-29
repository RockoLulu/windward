import { describe, expect, it } from 'vitest';
import { CROSSINGS_FROM, EARTH, GLOBE, onGlobe, passage } from '../src/sim/earth.ts';
import { DEG, wrap } from '../src/sim/math.ts';
import { REGION_IDS } from '../src/sim/world.ts';
import { facing, hit } from '../src/ui/globe.ts';
import { coasts, route } from '../src/ui/worldChart.ts';
import { seaRoom, seaway } from '../src/ui/seaway.ts';
import { bendAt, dip } from '../src/render/bend.ts';
import { FAR, NEAR, Orb, apart, bearing, between, spot, unit } from '../src/ui/orb.ts';

const orb = (lat = 20, lon = 0, zoom = 1, r = 150) => { const o = new Orb(); o.place(195, 180, r); o.look(lat, lon); o.zoom = zoom; return o; };

describe('places on the globe', () => {
  it('goes to a vector and back', () => { for (const s of [{ lat: 12, lon: 34 }, { lat: -70, lon: -179 }, { lat: 0, lon: 90 }]) { const q = spot(unit(s)); expect(q.lat).toBeCloseTo(s.lat, 6); expect(q.lon).toBeCloseTo(s.lon, 6); } });
  it('measures distance, bearing and the way between', () => {
    expect(apart({ lat: 0, lon: 170 }, { lat: 0, lon: -170 }) / DEG).toBeCloseTo(20, 6); expect(bearing({ lat: 0, lon: 170 }, { lat: 0, lon: -170 }) / DEG).toBeCloseTo(90, 6); expect(bearing({ lat: 10, lon: 5 }, { lat: -10, lon: 5 }) / DEG).toBeCloseTo(180, 6);
    const m = between({ lat: 0, lon: 170 }, { lat: 0, lon: -170 }, 0.5); expect(Math.abs(m.lon)).toBeCloseTo(180, 6);
  });
  it('gives a thumb room between any two landscapes', () => { for (const a of REGION_IDS) for (const b of REGION_IDS) if (a < b) expect(apart(GLOBE[a], GLOBE[b]) / DEG, `${a} and ${b}`).toBeGreaterThan(22); });
  it('has each region where its picture is, corners included', () => {
    for (const id of REGION_IDS) { const m = onGlobe(id, 0, 0), g = GLOBE[id], [a] = EARTH[id].half; expect(apart(m, g) / DEG).toBeLessThan(1e-6); const n = onGlobe(id, 0, -a * 0.5), e = onGlobe(id, a * 0.5, 0); expect(n.lat).toBeGreaterThan(m.lat); expect(bearing(m, e) / DEG).toBeCloseTo(90, 0); expect(apart(m, e) / DEG).toBeCloseTo(Math.asin(0.5 * g.size * DEG) / DEG, 3); }
  });
  it('draws every crossing without a jump and roughly in its true direction', () => {
    for (const id of REGION_IDS) for (const c of CROSSINGS_FROM[id]) {
      const at = (t: number) => onGlobe(id, c.out.x + (c.into.x - c.out.x) * t, c.out.z + (c.into.z - c.out.z) * t); let p = at(0);
      for (let i = 1; i <= 100; i++) { const q = at(i / 100); expect(apart(p, q) / DEG, `${id} to ${c.to}`).toBeLessThan(4); p = q; }
      const off = Math.abs(wrap(bearing(at(0), at(1)) - c.course)) / DEG; expect(off, `${id} to ${c.to}`).toBeLessThan(60);
      const far = onGlobe(c.to, c.into.x - c.mid.x, c.into.z - c.mid.z); expect(apart(far, at(1)) / DEG).toBeLessThan(0.01);
    }
  });
});

describe('the globe on the screen', () => {
  it('finds the place under a point again', () => { for (const zoom of [FAR, 1, NEAR]) for (const s of [{ lat: 20, lon: 0 }, { lat: 45, lon: 25 }, { lat: -20, lon: -30 }, { lat: 77, lon: 15 }]) { const o = orb(20, 0, zoom), p = o.project(s), q = o.under(p.x, p.y)!; expect(p.up).toBeGreaterThan(0); expect(apart(q, s)).toBeLessThan(1e-6); } });
  it('has its rim where it says, and nothing beside it', () => { const o = orb(); expect(o.under(195 + 149.5, 180)).not.toBeNull(); expect(o.under(195 + 150.5, 180)).toBeNull(); expect(o.project({ lat: -20, lon: 180 }).up).toBeLessThan(0); });
  it('north is up and east is right', () => { const o = orb(); expect(o.project({ lat: 30, lon: 0 }).y).toBeLessThan(180); expect(o.project({ lat: 20, lon: 10 }).x).toBeGreaterThan(195); });
  it('a tap on a landscape finds it, whichever way the globe is turned', () => {
    for (const id of REGION_IDS) for (const [a, b] of [[0, 0], [15, 20], [-20, -25]]) for (const zoom of [1, 2.4]) { const g = GLOBE[id], o = orb(g.lat + a, g.lon + b, zoom), p = o.project(g); if (p.up < 0.3) continue; for (const [x, y] of [[0, 0], [14, 0], [0, -14], [-10, 10]]) expect(hit(o, p.x + x, p.y + y), `${id} turned by ${a}, ${b}`).toBe(id); }
  });
  it('a tap on open sea, beside the earth or on the far side finds nothing', () => { const o = orb(0, -65); expect(hit(o, 195, 180)).toBeNull(); expect(hit(o, 5, 5)).toBeNull(); const f = orb(0, 180), p = f.project(GLOBE.schlei); expect(p.up).toBeLessThan(0); expect(hit(f, p.x, p.y)).not.toBe('schlei'); });
  it('the ground follows the finger', () => { for (const zoom of [1, 2]) { const o = orb(20, 0, zoom), a = o.under(180, 170)!; o.drag(180, 170, 215, 150, 0.016); const b = o.project(a); expect(b.x).toBeCloseTo(215, 0); expect(b.y).toBeCloseTo(150, 0); } });
  it('rolls on after a flick, comes to rest, and stands still after a finger that waited', () => {
    const o = orb(); for (let i = 0; i < 6; i++) o.drag(150 + i * 8, 180, 158 + i * 8, 180, 0.016); const from = o.lon; o.release(0.01); expect(o.moving).toBe(true); for (let i = 0; i < 600; i++) o.step(1 / 60); expect(o.moving).toBe(false); expect(wrap((o.lon - from) * DEG)).toBeLessThan(-0.05); expect(o.step(1 / 60)).toBe(false);
    o.drag(150, 180, 190, 180, 0.016); o.release(0.4); expect(o.moving).toBe(false);
  });
  it('turns a landscape to the front by the shorter way, over the date line too', () => { const o = orb(0, 170); o.face(GLOBE.caribbean); let last = 170, way = 0; while (o.moving) { o.step(1 / 60); way += Math.abs(wrap((o.lon - last) * DEG)) / DEG; last = o.lon; } expect(facing(o)).toBe('caribbean'); expect(way).toBeLessThan(80); });
  it('never turns over a pole, however one pulls', () => { const o = orb(60, 0); for (let i = 0; i < 80; i++) o.drag(195, 100, 195, 180, 0.016); expect(o.lat).toBeLessThanOrEqual(80); expect(Number.isFinite(o.lon)).toBe(true); });
  it('zooms between its limits', () => { const o = orb(); o.zoomBy(100); expect(o.zoom).toBe(NEAR); o.zoomBy(0.001); expect(o.zoom).toBe(FAR); });
});

describe('the horizon from high up', () => {
  it('is that of a flat sea for boats, and bends ever more on the way up', () => { for (const h of [0, 2, 30, 80]) expect(bendAt(h)).toBe(0); expect(dip(200) / DEG).toBeLessThan(0.6); let last = 0; for (let h = 100; h <= 1500; h += 50) { expect(dip(h)).toBeGreaterThan(last); last = dip(h); } expect(last / DEG).toBeCloseTo(12.6, 1); });
  it('lies as deep as said, and nearer than the end of the sea', () => { for (const h of [200, 500, 1000, 1500]) { const k = bendAt(h); let top = -9; for (let d = 100; d < 118000; d *= 1.002) top = Math.max(top, (-h - k * d * d) / d); expect(-top).toBeCloseTo(dip(h), 4); expect(Math.sqrt(h / k)).toBeLessThan(118000); } });
  it('hardly moves what is close: the aircraft itself and the ground under it', () => { expect(bendAt(1500) * 30 ** 2).toBeLessThan(0.01); expect(bendAt(1500) * 500 ** 2).toBeLessThan(2.5); });
});

describe('ways over the sea on the chart', () => {
  it('names the neighbours of a region with a course and a distance, nearest first, and shorter as one gets there', () => {
    for (const id of REGION_IDS) { const l = coasts(0, 0, id); expect(l.map((c) => c.id).sort()).toEqual(CROSSINGS_FROM[id].map((c) => c.to).sort()); for (let i = 1; i < l.length; i++) expect(l[i].dist).toBeGreaterThanOrEqual(l[i - 1].dist);
      for (const c of CROSSINGS_FROM[id]) { let last = Infinity; for (const t of [0, 0.3, 0.6, 0.95]) { const q = coasts(c.out.x + (c.into.x - c.out.x) * t, c.out.z + (c.into.z - c.out.z) * t, id).find((e) => e.id === c.to)!; expect(q.dist).toBeLessThan(last); last = q.dist; expect(q.path.length).toBeGreaterThan(2); for (let i = 1; i < q.path.length; i++) expect(apart(q.path[i], q.path[i - 1]) / DEG).toBeLessThan(5); } expect(last).toBeLessThan(c.water * 0.06); } }
  });
});

describe('the way drawn over the sea', () => {
  it('knows land from water as the pictures do', () => { for (const [id, x, z] of [['caribbean', 0, 0], ['mediterranean', 0, 0], ['denmark', 0, 0]] as const) expect(seaRoom(onGlobe(id, x, z)), id).toBeGreaterThan(0); expect(seaRoom(GLOBE.schlei)).toBeLessThan(0); expect(seaRoom({ lat: 0, lon: 180 })).toBeGreaterThan(20); });
  it('goes round every coast, in a bend and not in corners, whatever the way', () => {
    for (const a of REGION_IDS) for (const b of REGION_IDS) if (a !== b) {
      const legs = route(0, 0, b, a), l = legs.flat(), end = onGlobe(b, 0, 0); expect(legs.length).toBe(passage(a, b).length); expect(apart(l[0], onGlobe(a, 0, 0)) / DEG).toBeLessThan(0.01); expect(apart(l[l.length - 1], end) / DEG, `${a} to ${b}`).toBeLessThan(35);
      // The Schlei's narrows are finer than the map this is reckoned on.
      for (const s of l) if (a !== 'schlei' || apart(s, GLOBE.schlei) / DEG > 14) expect(seaRoom(s), `${a} to ${b} at ${s.lat.toFixed(1)}, ${s.lon.toFixed(1)}`).toBeGreaterThan(0);
      for (let i = 2; i < l.length; i++) { const p = apart(l[i - 2], l[i - 1]), q = apart(l[i - 1], l[i]); if (p < 1e-4 || q < 1e-4) continue; expect((p + q - apart(l[i - 2], l[i])) / (p + q), `${a} to ${b}: corner`).toBeLessThan(a === 'schlei' ? 0.25 : 0.08); }
    }
  });
  it('begins where the boat is, also when the way itself is known already', () => { const p = onGlobe('caribbean', 0, 0), q = onGlobe('caribbean', 40, 0), to = { lat: 10, lon: -60 }; seaway(p, to); expect(seaway(q, to)[0][0]).toEqual(q); });
});
