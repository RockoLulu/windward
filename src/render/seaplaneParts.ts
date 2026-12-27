import type * as THREE from 'three';
import { quality } from './assets.ts';
import { Kit } from './motorKit.ts';
import { cabin, levers, yoke } from './seaplaneCabin.ts';
import { body, engine, floats, propeller, surfaces, wing } from './seaplaneHull.ts';

export interface PlaneParts { body: THREE.BufferGeometry; fine: THREE.BufferGeometry; cabin: THREE.BufferGeometry; glass: THREE.BufferGeometry; prop: THREE.BufferGeometry; yoke: THREE.BufferGeometry; levers: THREE.BufferGeometry[]; moving: ReturnType<typeof surfaces> }
let done: PlaneParts | null = null;
/** Built once, shared by every seaplane. `body` is there at any distance, the rest only near by. */
export function planeParts(): PlaneParts {
  if (done) return done; const b = new Kit(), f = new Kit(), g = new Kit(), c = new Kit(); body(b, f, g); engine(b, f); wing(b, f); floats(b, f); cabin(c); const cell = quality.high ? 0.11 : 0.16;
  done = { body: b.build(cell, undefined, [c]), fine: f.build(cell, undefined, [b]), cabin: c.build(cell, undefined, [b]), glass: g.build(), prop: propeller(), yoke: yoke(), levers: levers(), moving: surfaces() };
  // Light comes in through windows on all sides and is thrown about between bright walls: the cabin is dim, not dark.
  { const w = done.cabin.attributes.aFin; for (let i = 0; i < w.count; i++) w.setW(i, 0.45 + 0.55 * w.getW(i)); }
  for (const q of [done.body, done.fine, done.cabin, done.glass, done.prop, done.yoke, ...done.levers, ...Object.values(done.moving).map((m) => m.g)]) q.userData.shared = true; return done;
}
