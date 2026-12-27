import * as THREE from 'three';
import type { Mate } from '../game/company.ts';
import type { BoatSim } from '../sim/boat.ts';
import { YACHT as Y, type ChinedShape } from '../sim/motorHulls.ts';
import { quality } from './assets.ts';
import type { BoatView } from './boatModel.ts';
import type { Livery } from './boatParts.ts';
import { Crew } from './crew.ts';
import { glassMaterial, motorMaterial, type Paint } from './motorKit.ts';
import { PROP, RUDDER } from './yachtHull.ts';
import { RADAR } from './yachtHouse.ts';
import { yachtParts } from './yachtParts.ts';

/** The 80 foot motor yacht. White above, her owner's colour along the topsides. */
export class YachtModel implements BoatView {
  readonly root = new THREE.Group(); readonly livery: Livery;
  private readonly crew: Crew | null = null; private readonly paint: Paint; private readonly fine: THREE.Object3D[] = [];
  private readonly wheel: THREE.Mesh; private readonly levers: THREE.Mesh[] = []; private readonly props: THREE.Mesh[] = []; private readonly rudders: THREE.Mesh[] = []; private readonly radar: THREE.Mesh;

  constructor(sim: BoatSim, l: Livery) {
    this.livery = l; const k = yachtParts(sim.d.shape as ChinedShape), root = this.root, P = this.paint = motorMaterial(l.accent, l.hull), m = P.material;
    const add = (g: THREE.BufferGeometry, q: THREE.Material = m, shadow = true, p: THREE.Object3D = root) => { const e = new THREE.Mesh(g, q); e.castShadow = shadow; e.receiveShadow = true; e.userData.shared = true; p.add(e); return e; };
    add(k.body); this.fine.push(add(k.fine)); add(k.glass, glassMaterial(), false).renderOrder = 6;
    this.wheel = add(k.wheel); this.wheel.position.set(Y.wheel.x, Y.wheel.y, Y.wheel.z); this.wheel.rotation.order = 'ZXY'; this.wheel.rotation.z = Y.wheel.rake; this.fine.push(this.wheel);
    for (const z of [-1, 1]) { const e = add(k.lever, m, false); e.position.set(Y.throttle.x, Y.throttle.y - 0.02, Y.throttle.z + z * 0.03); this.levers.push(e); this.fine.push(e); const p = add(k.prop, m, false); p.position.set(PROP.x, PROP.y, z * PROP.z); this.props.push(p); const r = add(k.rudder, m, false); r.position.set(RUDDER.x, RUDDER.y, z * RUDDER.z); this.rudders.push(r); }
    this.radar = add(k.radar); this.radar.position.set(...RADAR);
  }
  update(b: BoatSim, t: number, dt: number, dist: number, rain: number, detail: boolean) {
    const R = b.R, cg = b.cg0y; this.root.position.set(b.x - R[1] * cg, b.y - R[4] * cg, b.z - R[7] * cg); this.root.quaternion.set(b.qx, b.qy, b.qz, b.qw);
    this.radar.rotation.y = -t * 2.5; this.paint.time.value = t; this.paint.wet.value = rain; const near = detail && dist < (quality.high ? 220 : 110); for (const q of this.fine) q.visible = near; void dt;
  }
  get people() { return this.crew ?? undefined; }
  play(b: BoatSim, l: Mate[] | null) { this.crew?.play(b, l); }
  dispose() { this.crew?.dispose(); this.paint.material.dispose(); this.root.removeFromParent(); }
}
