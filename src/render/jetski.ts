import * as THREE from 'three';
import type { Mate } from '../game/company.ts';
import type { BoatSim } from '../sim/boat.ts';
import type { Jet } from '../sim/jetski.ts';
import { SKI as K, type ChinedShape } from '../sim/motorHulls.ts';
import { quality } from './assets.ts';
import type { BoatView } from './boatModel.ts';
import type { Livery } from './boatParts.ts';
import { Crew } from './crew.ts';
import { skiParts } from './jetskiParts.ts';
import { glassMaterial, motorMaterial, type Paint } from './motorKit.ts';

let lid: THREE.Material | null = null;
export class JetskiModel implements BoatView {
  readonly root = new THREE.Group(); readonly livery: Livery;
  private readonly crew: Crew; private readonly paint: Paint; private readonly fine: THREE.Object3D[] = []; private readonly bar: THREE.Mesh; private readonly nozzle: THREE.Mesh; private readonly bucket: THREE.Mesh; private readonly post = new THREE.Group();
  constructor(sim: BoatSim, l: Livery) {
    this.livery = l; const k = skiParts(sim.d.shape as ChinedShape), root = this.root, P = this.paint = motorMaterial(l.accent, '#ffffff'), m = P.material;
    const add = (g: THREE.BufferGeometry, q: THREE.Material = m, shadow = true, p: THREE.Object3D = root) => { const e = new THREE.Mesh(g, q); e.castShadow = shadow; e.receiveShadow = true; e.userData.shared = true; p.add(e); return e; };
    add(k.body); this.fine.push(add(k.fine)); add(k.glass, glassMaterial(), false).renderOrder = 6; add(k.lid, lid ??= new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }), false).renderOrder = 5;
    this.post.position.set(K.bar.x, K.bar.y, 0); this.post.rotation.z = K.bar.rake; root.add(this.post); this.bar = add(k.bar, m, true, this.post); this.nozzle = add(k.nozzle, m, false); this.nozzle.position.set(K.nozzle.x - 0.06, K.nozzle.y, 0); this.bucket = add(k.bucket, m, false); this.bucket.position.set(K.nozzle.x - 0.08, K.nozzle.y + 0.02, 0); this.crew = new Crew(sim, new THREE.Color(l.accent).getHex()); root.add(this.crew.root);
  }
  update(b: BoatSim, t: number, dt: number, dist: number, rain: number, detail: boolean) {
    const R = b.R, cg = b.cg0y; this.root.position.set(b.x - R[1] * cg, b.y - R[4] * cg, b.z - R[7] * cg); this.root.quaternion.set(b.qx, b.qy, b.qz, b.qw);
    this.paint.time.value = t; this.paint.wet.value = 0.5; const near = detail && dist < (quality.high ? 90 : 40); for (const q of this.fine) q.visible = near; const E = b.engine as Jet; this.bar.rotation.y = -E.bar; this.nozzle.rotation.y = E.nozzle; this.nozzle.rotation.z = E.tilt; this.bucket.rotation.z = -1.35 * (1 - E.bucket); this.crew.pose(b, t, dt, dist, rain);
  }
  get people() { return this.crew; }
  play(b: BoatSim, l: Mate[] | null) { this.crew.play(b, l); }
  dispose() { this.crew.dispose(); this.paint.material.dispose(); this.root.removeFromParent(); }
}
