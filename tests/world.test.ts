import { describe, expect, it } from 'vitest';
import { DepthMap, HARBOURS, ISLANDS, LAND, LIGHTHOUSES, REGIONS, REGION_IDS, TREASURES, WORLD_HALF, setRegion, terrainHeight } from '../src/sim/world.ts';

// Taken before the other regions were built.
const SWEDEN: [number, number, number][] = [[-2050, 300, 18.28291653], [-1950, 520, 42.60180643], [-1500, -2050, 54.38497067], [1750, -1650, 157.08457431], [1900, -1500, 32.18595050], [2450, 350, 43.11618034], [1300, 1950, 40.23161348], [250, -3050, 44.92723811], [-900, 2450, 110.14268234], [-3600, -1300, 79.64386740], [3350, 2350, 47.97009390], [1650, -350, 7.25239071], [700, 1450, 8.76070468], [4350, -400, 23.34171882], [-1300, 300, -7.50913199], [-1010, 90, -32.00000000], [1200, -1400, -13.92164235], [0, 0, -32.00000000], [3000, 2600, 49.24435673], [-3650, 2050, 36.17487599]];
const sum = () => { let a = 0, b = 0; for (let j = -60; j <= 60; j++) for (let i = -60; i <= 60; i++) { const h = terrainHeight(i * 85 + 3, j * 85 - 7); a += h; b += h * h; } return [a, b]; };

describe('sweden', () => {
  it('keeps the heights it always had', () => {
    setRegion('sweden'); expect(LAND).toBeNull();
    for (const [x, z, h] of SWEDEN) expect(terrainHeight(x, z)).toBeCloseTo(h, 6);
  });
});

describe.each(REGION_IDS)('%s', (id) => {
  it('leaves the racing area open and deep', () => {
    setRegion(id); const R = id === 'sweden' ? 0 : 1400;
    for (let r = 0; r <= R; r += 14) for (let a = 0; a < 360; a++) { const x = Math.sin(a / 57.2958) * r, z = Math.cos(a / 57.2958) * r, h = terrainHeight(x, z); if (h > -8) expect.fail(`${h.toFixed(1)} m at ${x.toFixed(0)}, ${z.toFixed(0)}`); }
  });
  it('lets a boat drawing four metres reach every quay', () => {
    setRegion(id); if (id === 'sweden') return; expect(HARBOURS.length).toBe(5);
    for (const h of HARBOURS) {
      const at = (d: number) => terrainHeight(h.x + Math.sin(h.dir) * d, h.z - Math.cos(h.dir) * d), e = terrainHeight(h.x, h.z);
      expect(e, h.name).toBeGreaterThan(0.2); expect(e, h.name).toBeLessThan(2.5); expect(Math.max(Math.abs(h.x), Math.abs(h.z)), h.name).toBeLessThan(WORLD_HALF - 200);
      for (let d = 85; d <= 160; d += 5) expect(at(d), `${h.name}, ${d} m out`).toBeLessThan(-4.4);
      // From the quay to the middle of the chart without ever finding less than 4.4 m.
      const S = 40, n = Math.ceil(WORLD_HALF / S), key = (i: number, j: number) => (j + n) * (2 * n + 1) + i + n, seen = new Set<number>(), x0 = Math.round((h.x + Math.sin(h.dir) * 110) / S), z0 = Math.round((h.z - Math.cos(h.dir) * 110) / S), todo: [number, number][] = [[x0, z0]]; let home = false;
      while (todo.length && !home) { const [i, j] = todo.pop()!; if (Math.abs(i) > n || Math.abs(j) > n || seen.has(key(i, j))) continue; seen.add(key(i, j)); if (terrainHeight(i * S, j * S) > -4.4) continue; if (Math.hypot(i, j) * S < 1200) home = true; todo.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]); todo.sort((a, b) => Math.hypot(...b) - Math.hypot(...a)); }
      expect(home, `${h.name} to open water`).toBe(true);
    }
  }, 60000);
  it('puts lights on land, barrels in the water and names on their islands', () => {
    setRegion(id); expect(LIGHTHOUSES.length).toBeGreaterThanOrEqual(4); expect(TREASURES.length).toBe(24);
    for (const l of LIGHTHOUSES) expect(terrainHeight(l.x, l.z), l.name).toBeGreaterThan(1);
    for (const t of TREASURES) expect(terrainHeight(t.x, t.z)).toBeLessThan(-3);
    for (const i of ISLANDS) expect(terrainHeight(i.x, i.z), i.name).toBeGreaterThan(0);
    expect(new Set(ISLANDS.map((i) => i.name)).size).toBe(ISLANDS.length); expect(ISLANDS.length).toBeGreaterThanOrEqual(12); expect(REGIONS[id].harbours[0][0]).toBe(HARBOURS[0].name);
  });
  it('never becalms the racing area or a harbour', () => {
    setRegion(id); if (id === 'sweden') return; const m = new DepthMap(4);
    for (let k = 0; k < 16; k++) { const f = (k * Math.PI) / 8;
      for (let x = -1200; x <= 1200; x += 200) for (let z = -1200; z <= 1200; z += 200) if (Math.hypot(x, z) < 1300) { expect(m.windShadow(x, z, f)).toBeLessThan(0.3); expect(m.windTurn(x, z, f)).toBeCloseTo(0, 1); }
      for (const h of HARBOURS) expect(m.windShadow(h.x + Math.sin(h.dir) * 90, h.z - Math.cos(h.dir) * 90, f), h.name).toBeLessThanOrEqual(0.5); }
  });
  it('comes out the same every time', () => {
    setRegion(id); const a = sum(), h = HARBOURS.map((q) => [q.x, q.z]);
    // Two other regions in between push this one out of the cache.
    for (const o of REGION_IDS) if (o !== id) setRegion(o); setRegion(id);
    expect(sum()).toEqual(a); expect(HARBOURS.map((q) => [q.x, q.z])).toEqual(h);
  }, 60000);
});
