import { afterAll, describe, expect, it } from 'vitest';
import { CELL, cumulus, type Cumulus } from '../src/sim/cumuli.ts';
import { setRegion, terrainHeight } from '../src/sim/world.ts';

const sky = (dx: number, dz: number, cover: number) => { const l: Cumulus[] = []; for (let i = -6; i < 6; i++) for (let j = -6; j < 6; j++) { const c = cumulus(i, j, dx, dz, cover); if (c) l.push(c); } return l; };

describe('clouds with a place in the world', () => {
  afterAll(() => setRegion('sweden'));
  it('are the same for everybody and drift with the wind', () => {
    setRegion('sweden'); const a = sky(0, 0, 0.4), b = sky(0, 0, 0.4), c = sky(300, -200, 0.4); expect(a.length).toBeGreaterThan(8); expect(b).toEqual(a); expect(c[0].x - a[0].x).toBeCloseTo(300); expect(c[0].z - a[0].z).toBeCloseTo(-200);
  });
  it('are not there under a clear sky nor below a closed deck', () => { expect(sky(0, 0, 0.05)).toHaveLength(0); expect(sky(0, 0, 1)).toHaveLength(0); });
  it('keep to their own square and off the mountains', () => {
    setRegion('norway'); for (const c of sky(0, 0, 0.5)) { expect(terrainHeight(c.x, c.z)).toBeLessThan(c.base); expect(c.r).toBeLessThan(CELL / 2); }
  });
});
