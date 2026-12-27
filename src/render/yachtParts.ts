import type * as THREE from 'three';
import type { ChinedShape } from '../sim/motorHulls.ts';
import { quality } from './assets.ts';
import { Kit } from './motorKit.ts';
import { hull, propeller, rudder } from './yachtHull.ts';
import { flybridge, house, interior, radar } from './yachtHouse.ts';
import { furniture, lever, rails, wheel } from './yachtGear.ts';

export interface YachtParts { body: THREE.BufferGeometry; fine: THREE.BufferGeometry; glass: THREE.BufferGeometry; wheel: THREE.BufferGeometry; lever: THREE.BufferGeometry; prop: THREE.BufferGeometry; rudder: THREE.BufferGeometry; radar: THREE.BufferGeometry }
let done: YachtParts | null = null;
/** Built once, shared by every yacht. `body` is there at any distance, `fine` only near by. */
export function yachtParts(shape: ChinedShape): YachtParts {
  if (done) return done; const body = new Kit(), fine = new Kit(), glass = new Kit(); hull(body, shape); house(body, glass); flybridge(body, glass); furniture(fine); interior(fine); rails(fine, shape);
  const cell = quality.high ? 0.2 : 0.28; done = { body: body.build(cell, undefined, [fine]), fine: fine.build(cell, undefined, [body]), glass: glass.build(), wheel: wheel(), lever: lever(), prop: propeller(), rudder: rudder(), radar: radar() };
  for (const g of Object.values(done)) g.userData.shared = true; return done;
}
