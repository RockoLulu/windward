import { describe, expect, it } from 'vitest';
import { BoatSim } from '../src/sim/boat.ts';
import { BOATS, BOAT_IDS } from '../src/sim/boats.ts';
import { halfOf } from '../src/sim/mooring.ts';
import { ANCHORED, berthOf, ports, solidsNear, suits, type Solid } from '../src/sim/ports.ts';
import { HARBOURS, REGION_IDS, SEAMARKS, berth, setRegion, terrainHeight } from '../src/sim/world.ts';

const gap = (k: Solid, x: number, z: number) => { const dx = x - k.x, dz = z - k.z; return Math.hypot(Math.max(0, Math.abs(dx * k.ux + dz * k.uz) - k.half), Math.max(0, Math.abs(dz * k.ux - dx * k.uz) - k.w)); };
const draughts = Object.fromEntries(BOAT_IDS.map((id) => { const b = new BoatSim('', id); b.place(0, 0, 0); return [id, b.draft]; }));

describe.each(REGION_IDS)('berths of %s', (region) => {
  it('are numbered, apart from each other, deep enough and free of piers', () => {
    setRegion(region); expect(ports().map((p) => p.harbour.name)).toEqual(HARBOURS.map((h) => h.name));
    for (const p of ports()) {
      const quays = p.berths.filter((b) => b.kind === 'quay'); expect(quays.length, p.harbour.name).toBeGreaterThanOrEqual(4);
      for (const b of p.berths) {
        expect(berthOf(b.id)).toBe(b); expect(b.id).toBeLessThan(ANCHORED);
        if (b.kind === 'buoy') { for (let a = 0; a < 6.28; a += 0.3) expect(terrainHeight(b.x + Math.cos(a) * 25, b.z + Math.sin(a) * 25), `${p.harbour.name} buoy`).toBeLessThan(region === 'schlei' ? -3.9 : -5); expect(solidsNear(b.x, b.z, 26).length).toBe(0); for (const m of SEAMARKS) expect(Math.hypot(m.x - b.x, m.z - b.z)).toBeGreaterThan(28); continue; }
        const at = (a: number, o: number) => [b.x + Math.sin(b.h) * a * b.len + b.nx * o, b.z - Math.cos(b.h) * a * b.len + b.nz * o] as const, wide = b.len > 20 ? 5.4 : b.len > 12 ? 4.3 : 3;
        for (const a of [-0.5, -0.25, 0, 0.25, 0.5]) { for (const o of [0.8, wide * 0.6, wide]) { const [x, z] = at(a, o); expect(-terrainHeight(x, z), `${p.harbour.name} ${b.id}`).toBeGreaterThan(b.depth); for (const k of solidsNear(x, z, 0.4).slice()) expect(gap(k, x, z), `${p.harbour.name} ${b.id}`).toBeGreaterThan(0.35); } const [x, z] = at(a * 0.9, -0.2); expect(solidsNear(x, z, 0).some((k) => gap(k, x, z) < 0.01), `something to lie against at ${p.harbour.name} ${b.id}`).toBe(true); }
      }
      for (let i = 0; i < quays.length; i++) for (let j = 0; j < i; j++) { const a = quays[i], b = quays[j]; if (a.long && !b.long) continue; /* the same quay, for a big one instead of two */ const o = Math.min(3, a.len / 4), d = Math.hypot(a.x + a.nx * o - b.x - b.nx * o, a.z + a.nz * o - b.z - b.nz * o); const dx = a.x - b.x, dz = a.z - b.z, along = Math.abs(dx * Math.sin(a.h) - dz * Math.cos(a.h)); expect(d > 5 || along > (a.len + b.len) / 2 - 0.1, `${p.harbour.name} ${a.id} and ${b.id}`).toBe(true); }
    }
  });
  it('take every class that can come in', () => {
    setRegion(region);
    for (const p of ports()) for (const id of BOAT_IDS) {
      const s = BOATS[id], fits = p.berths.filter((b) => suits(b, s, draughts[id])).length, name = `${id} at ${p.harbour.name}`; if (s.square) expect(fits).toBe(0); else if (id === 'racer') /* She lies at buoys and nowhere else, and not every harbour on the Schlei has one. */ expect(fits, name).toBe(p.berths.filter((b) => b.kind === 'buoy').length);
      else if (region !== 'schlei') expect(fits, name).toBeGreaterThanOrEqual(s.flight?.arm ? 3 : s.hull.loa > 12 ? 4 : 5); else if (s.hull.loa < 15) expect(fits, name).toBeGreaterThanOrEqual(2);
    }
  });
  it('can be reached from where boats start, with room to spare', () => {
    setRegion(region);
    for (const p of ports()) for (const [id, spare] of [['comfortina39', 0.5], ['swan60', 0.4], ['j70', 0.6]] as const) {
      const s = BOATS[id], need = draughts[id] + 0.25, clear = halfOf(s) + spare, h = p.harbour, C = 2, R = 420, N = R, ok = new Int8Array(N * N).fill(-1), seen = new Uint8Array(N * N), todo: number[] = [], cell = (v: number, o: number) => Math.round((v - o + R) / C);
      const free = (i: number, j: number) => { const k = j * N + i; if (ok[k] < 0) { const x = h.x - R + i * C, z = h.z - R + j * C; ok[k] = terrainHeight(x, z) < -need && !solidsNear(x, z, clear).some((q) => gap(q, x, z) < clear) ? 1 : 0; } return ok[k] === 1; };
      const b = berth(h, 0, draughts[id]); todo.push(cell(b.x, h.x), cell(b.z, h.z)); while (todo.length) { const j = todo.pop()!, i = todo.pop()!; if (i < 0 || j < 0 || i >= N || j >= N || seen[j * N + i] || !free(i, j)) continue; seen[j * N + i] = 1; todo.push(i + 1, j, i - 1, j, i, j + 1, i, j - 1); }
      const list = p.berths.filter((q) => q.kind === 'quay' && suits(q, s, draughts[id])); for (const q of list) { const o = clear + 1.6; expect(seen[cell(q.z + q.nz * o, h.z) * N + cell(q.x + q.nx * o, h.x)], `${id} to ${h.name} ${q.id}`).toBe(1); }
    }
  });
});
