import type { BoatSim } from '../sim/boat.ts';
import { landfall, outside } from '../sim/earth.ts';
import { smooth } from '../sim/math.ts';
import { REGION, terrainHeight } from '../sim/world.ts';

/** What the sea has more of beyond the edge of a region, whose own ground is flat there: some hundred metres in mid-ocean. */
export function abyss(x: number, z: number): number { const o = outside(REGION.id, x, z); return o > 0 ? smooth(0, 1500, o) * smooth(400, 5000, landfall(REGION.id, x, z).d) * 640 : 0; }

/** Echo sounder: water depth under the boat, and how close its lowest part is to the bottom. */
export class Sounder {
  /** Metres from the surface to the bottom. */
  depth = 99;
  /** 0 room enough, 1 take care, 2 nearly touching. */
  level: 0 | 1 | 2 = 0;
  private armed = false; private rest = 0;
  /** True once on running into danger; it stays silent until the boat has been in safe water again. */
  update(b: BoatSim, dt: number): boolean {
    this.depth = Math.max(0, -terrainHeight(b.x, b.z)) + abyss(b.x, b.z); this.rest -= dt;
    // A deep keel needs more warning than a dinghy's board.
    const under = this.depth - b.draft, near = 0.25 + 0.2 * b.draft; this.level = under < near ? 2 : under < near * 2.5 ? 1 : 0;
    if (!this.level) this.armed = true;
    if (this.level < 2 || !this.armed || this.rest > 0 || b.capsized) return false;
    this.armed = false; this.rest = 15; return true;
  }
}
