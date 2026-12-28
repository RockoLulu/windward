import { describe, expect, it } from 'vitest';
import { BoatSim } from '../src/sim/boat.ts';
import { BOAT_IDS, type BoatId } from '../src/sim/boats.ts';
import { wrap } from '../src/sim/math.ts';
import { SOFT, Tie, cleats, ends, fend, halfOf, reach } from '../src/sim/mooring.ts';
import { ANCHORED, berthOf, ports, solidsNear, suits, type Berth } from '../src/sim/ports.ts';
import { Wash } from '../src/sim/wash.ts';
import { Env, type WeatherId } from '../src/sim/weather.ts';
import { DepthMap, HARBOURS, setRegion } from '../src/sim/world.ts';

const DT = 1 / 120, sea = (weather: WeatherId, windFrom: number, map: DepthMap) => new Env({ seed: 3, weather, windFrom, hour: 12, dayRate: 0, region: map.region }, map);
const boat = (id: BoatId) => { const b = new BoatSim('a', id); b.place(0, 0, 0); return b; };
const step = (b: BoatSim, env: Env, i: number, t: Tie | null) => { let hit = 0; if (i % 2 === 0) { env.setTime(i * DT); hit = fend(b, DT * 2); t?.haul(DT * 2); t?.pull(b, DT * 2); } b.step(DT, env); return hit; };
/** Put a boat off a berth, `out` metres between the hull and the edge. */
const off = (b: BoatSim, q: Berth, out: number, turn = 0) => { const o = halfOf(b.spec) + out; b.place(q.x + q.nx * o, q.z + q.nz * o, q.h + turn); };

describe('lines and fenders', () => {
  setRegion('denmark'); const map = new DepthMap(2);
  it.each(BOAT_IDS.filter((id) => id !== 'ac75' && id !== 'barque' && id !== 'racer'))('hold a %s at the pontoon in calm, storm and wash', (id) => {
    for (const [weather, from] of [['light', 2], ['gale', 0.4], ['gale', 3.5], ['gale', 5]] as const) {
      map.computeShelter(from); const env = sea(weather, from, map), b = boat(id), q = ports()[1].berths.find((o) => o.kind === 'quay' && suits(o, b.spec, b.draft))!, w = env.wash = new Wash(); off(b, q, 1.6, 0.2); env.wind(b.x, b.z, b.wind); const t = Tie.at(b, q.id)!; b.stow = true; let was = 0, slip = 0, jerk = 0, fast = 0, least = 9, most = 0, turn = 0, heel = 0; const x0 = t.x, z0 = t.z;
      for (let i = 0; i < 120 * 60; i++) {
        if (i === 120 * 35) w.add(b.x + q.nx * 60, b.z + q.nz * 60, Math.sin(q.h), -Math.cos(q.h), 7, 0.5, 20, i * DT - 12, 140, 1); step(b, env, i, t); if (i < 120 * 20) continue;
        const v = Math.hypot(b.vx, b.vz), gap = (b.x - q.x) * q.nx + (b.z - q.z) * q.nz - halfOf(b.spec); if (i > 120 * 20) jerk = Math.max(jerk, Math.abs(v - was) / DT); was = v; fast = Math.max(fast, v); slip = Math.max(slip, Math.hypot(b.x - x0, b.z - z0));
        least = Math.min(least, gap); most = Math.max(most, gap); turn = Math.max(turn, Math.abs(Math.sin(b.heading - q.h))); heel = Math.max(heel, Math.abs(b.heel));
      }
      const when = `${weather} from ${from}`; expect(jerk, `jerks, ${when}`).toBeLessThan(12); expect(fast, `speed, ${when}`).toBeLessThan(1.3); expect(least, `in the quay, ${when}`).toBeGreaterThan(-0.05); expect(most, `adrift, ${when}`).toBeLessThan(0.75); expect(turn, `angle, ${when}`).toBeLessThan(0.24); expect(heel, `heel, ${when}`).toBeLessThan(0.5);
      expect(slip, `${weather} from ${from}`).toBeLessThan(1.2); expect(b.furl).toBe(1); expect(t.lines.length).toBe(b.spec.hull.loa > 6 ? 4 : 2);
      // Every line ends on a cleat of the berth, and the bow line leads forward.
      for (const l of t.lines) expect(cleats(q).some((c) => c[0] === l.qx && c[1] === l.qz)).toBe(true); const lead = (l: (typeof t.lines)[number]) => { const e = ends(b, l); return (l.qx - e[0]) * Math.sin(b.heading) - (l.qz - e[1]) * Math.cos(b.heading); }; expect(lead(t.lines[0])).toBeGreaterThan(0); expect(lead(t.lines[1])).toBeLessThan(0);
    }
  }, 60_000);
  it('hold the big boats and the racing seaplane to a buoy and to an anchor, head to wind', () => {
    map.computeShelter(2); const env = sea('gale', 2, map);
    for (const [id, anchor] of [['ac75', false], ['racer', false], ['swan60', true], ['barque', true]] as const) {
      const b = boat(id), q = ports()[1].berths.find((o) => o.kind === 'buoy')!, h = HARBOURS[1]; if (anchor) b.place(h.x + Math.sin(h.dir) * 400, h.z - Math.cos(h.dir) * 400, 2.6); else b.place(q.x + 12, q.z, 1.6); env.wind(b.x, b.z, b.wind); const t = Tie.at(b, anchor ? ANCHORED : q.id)!; b.stow = true; let far = 0, was = 0, jerk = 0;
      for (let i = 0; i < 120 * 150; i++) { step(b, env, i, t); if (i < 120 * 60) continue; far = Math.max(far, Math.hypot(b.x - t.x, b.z - t.z)); const v = Math.hypot(b.vx, b.vz); if (i > 120 * 60) jerk = Math.max(jerk, Math.abs(v - was) / DT); was = v; }
      expect(jerk, id).toBeLessThan(6);
      expect(far, id).toBeLessThan(t.lines[0].aim + b.spec.hull.loa * 0.6 + 4); expect(Math.abs(wrap(b.heading - b.wind.from)), id).toBeLessThan(1.1);
    }
  }, 60_000);
});

describe('quays are solid', () => {
  const region = 'denmark'; setRegion(region); const map = new DepthMap(2);
  it.each(BOAT_IDS.filter((id) => id !== 'barque'))('for a %s, softly when slow and with a knock when fast', (id) => {
    setRegion(region); map.computeShelter(2); const env = sea('light', 2, map), q = ports()[1].berths[0], arm = id === 'ac75' ? 4.5 : 0;
    for (const v of [0.6, 0.9, 2.5, 6]) for (const turn of [0, 0.5, Math.PI / 2]) {
      const b = boat(id); b.stow = true; b.furl = 1; off(b, q, 6 + b.spec.hull.loa / 2, turn); b.vx = -q.nx * v; b.vz = -q.nz * v; let hit = 0, least = 9;
      for (let i = 0; i < 120 * 14; i++) { if (i < 120 * 8 && !hit) { b.vx = -q.nx * v; b.vz = -q.nz * v; } hit = Math.max(hit, step(b, env, i, null)); const s = b.d.shape; for (const x of [0.02, 0.3, 0.6, 0.9, 0.98]) for (const w of [1, -1]) { const e = ends(b, { x: (x - 0.5) * b.spec.hull.loa, z: s.half(x) * w }); least = Math.min(least, (e[0] - q.x) * q.nx + (e[1] - q.z) * q.nz); } }
      expect(least, `${v} m/s at ${turn}`).toBeGreaterThan(-0.3); if (v < 1) expect(hit).toBeLessThan(SOFT); if (v > 5) expect(hit).toBeGreaterThan(arm ? 1 : SOFT);
    }
  }, 60_000);
  it('and so are piers and the town quay on the Schlei', () => {
    setRegion('schlei'); for (const p of ports()) for (const q of p.berths) { if (q.kind !== 'quay') continue; const b = boat('j70'); off(b, q, 3, 0.1); let hit = 0; for (let i = 0; i < 600; i++) { b.vx = -q.nx * 1.8; b.vz = -q.nz * 1.8; b.x += b.vx / 60; b.z += b.vz / 60; hit = Math.max(hit, fend(b, 1 / 60)); if (hit) break; } expect(hit, `${p.harbour.name} ${q.id}`).toBeGreaterThan(SOFT); expect((b.x - q.x) * q.nx + (b.z - q.z) * q.nz).toBeGreaterThan(0.6); expect(solidsNear(b.x, b.z, 0).length).toBe(0); }
  });
});

it('lets a boat make fast only close, slow and parallel', () => {
  setRegion('sweden'); const q = ports()[0].berths[0], b = boat('comfortina39'); off(b, q, 1); expect(reach(q, b)).toBe(''); off(b, q, 1, Math.PI); expect(reach(q, b)).toBe(''); off(b, q, 1, 0.9); expect(reach(q, b)).toBe('angle'); off(b, q, 1); b.vx = 2; expect(reach(q, b)).toBe('fast'); off(b, q, 8); expect(reach(q, b)).toBe('far'); expect(berthOf(999)).toBeNull(); expect(Tie.at(b, 999)).toBeNull();
});

it('stops, backs and turns under engine', () => {
  setRegion('sweden'); const map = new DepthMap(2), env = sea('light', 2, map);
  for (const id of ['j70', 'dragon', 'comfortina39', 'swan60', 'ac75'] as const) {
    const go = (motor: number, steer: number, secs: number, v0 = 0) => { const b = boat(id); b.stow = true; b.furl = 1; b.place(0, -900, 1, v0); b.c.motor = motor; b.c.steer = steer; for (let i = 0; i < secs * 120; i++) { if (i % 2 === 0) env.setTime(i * DT); b.step(DT, env); } return b; };
    const slow = go(0.35, 0, 60).stw * 1.944; expect(slow, `${id} slow ahead`).toBeGreaterThan(0.9); expect(slow).toBeLessThan(4.5); expect(go(-0.6, 0, 40).stw * 1.944, `${id} astern`).toBeLessThan(-0.7);
    const t = go(0.35, 1, 12); expect(wrap(t.heading - 1), `${id} turns to starboard`).toBeGreaterThan(0.12);
  }
}, 60_000);
