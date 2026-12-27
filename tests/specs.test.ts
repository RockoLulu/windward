import { describe, expect, it } from 'vitest';
import { BOATS, BOAT_IDS, TOP_KN } from '../src/sim/boats.ts';
import { KINDS } from '../src/sim/motors.ts';
import { POLARS } from '../src/sim/polars.ts';
import { WINDS } from '../src/sim/tank.ts';

describe('boat data in the menus', () => {
  it('gives every boat a top speed: measured under sail, from the engine under power', () => {
    for (const id of BOAT_IDS) {
      const e = BOATS[id].engine; if (e) { expect(TOP_KN[id]).toBeUndefined(); expect(KINDS[e.drive].top[0]).toBeGreaterThan(20); continue; }
      // The strongest wind of the table is beyond what blows here for long.
      const best = Math.max(...POLARS[id]!.v.filter((_, i) => WINDS[i] <= 17).flat()) * 0.01944; expect(Math.abs(TOP_KN[id]! - best), `${id} ${best.toFixed(2)}`).toBeLessThanOrEqual(0.5);
    }
  });
});
