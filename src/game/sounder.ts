import type { BoatSim } from '../sim/boat.ts';
import { terrainHeight } from '../sim/world.ts';

/** Echo sounder: water depth under the boat, and how close its lowest part is to the bottom. */
export class Sounder {
  /** Metres from the surface to the bottom. */
  depth = 99;
  /** 0 room enough, 1 take care, 2 nearly touching. */
  level: 0 | 1 | 2 = 0;
  private armed = false; private rest = 0;
  /** True once on running into danger; it stays silent until the boat has been in safe water again. */
  update(b: BoatSim, dt: number): boolean {
    this.depth = Math.max(0, -terrainHeight(b.x, b.z)); this.rest -= dt;
    // A deep keel needs more warning than a dinghy's board.
    const under = this.depth - b.draft, near = 0.25 + 0.2 * b.draft; this.level = under < near ? 2 : under < near * 2.5 ? 1 : 0;
    if (!this.level) this.armed = true;
    if (this.level < 2 || !this.armed || this.rest > 0 || b.capsized) return false;
    this.armed = false; this.rest = 15; return true;
  }
}
