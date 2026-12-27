import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import type { Glider } from '../sim/glider.ts';
import { GLIDER as P } from '../sim/gliderShape.ts';
import type { Livery } from './boatParts.ts';

/** Boxes in the place of the motor glider until her model is there. */
export class GliderStandIn {
  readonly root = new THREE.Group(); readonly livery: Livery; private readonly pylon = new THREE.Group(); private readonly mat = new THREE.MeshStandardMaterial({ color: 0xf6f7f7, roughness: 0.3 }); private readonly geos: THREE.BufferGeometry[] = [];
  constructor(_: BoatSim, l: Livery) {
    this.livery = l; const box = (w: number, h: number, d: number, x: number, y: number, z: number, to: THREE.Object3D = this.root) => { const g = new THREE.BoxGeometry(w, h, d); this.geos.push(g); const m = new THREE.Mesh(g, this.mat); m.position.set(x, y, z); m.castShadow = true; to.add(m); return m; };
    box(4.2, 0.9, 0.66, 0.6, 0.78, 0); box(4.4, 0.25, 0.22, -3.4, 0.95, 0); box(0.4, 1, 0.08, -5.2, 1.45, 0); box(0.45, 0.05, 3.2, -5.15, 1.95, 0); for (const s of [-1, 1]) { const w = box(0.9, 0.1, 8.7, -0.15, P.wing.y + 0.22, s * 4.5); w.rotation.x = -s * P.wing.dihedral; } box(0.38, 0.38, 0.12, P.wheel.x, 0.19, 0);
    this.pylon.position.set(P.pylon.x, P.pylon.y, 0); box(P.pylon.long, 0.1, 0.1, -P.pylon.long / 2, 0, 0, this.pylon); box(0.12, 0.05, 1.5, -P.pylon.long, 0, 0, this.pylon); this.root.add(this.pylon);
  }
  update(b: BoatSim) { const R = b.R, cg = b.cg0y; this.root.position.set(b.x - R[1] * cg, b.y - R[4] * cg, b.z - R[7] * cg); this.root.quaternion.set(b.qx, b.qy, b.qz, b.qw); this.pylon.rotation.z = -(b.engine as Glider).out * Math.PI / 2; }
  dispose() { this.root.removeFromParent(); for (const g of this.geos) g.dispose(); this.mat.dispose(); }
}
