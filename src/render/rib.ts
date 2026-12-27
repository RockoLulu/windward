import * as THREE from 'three';
import type { Mate } from '../game/company.ts';
import type { BoatSim } from '../sim/boat.ts';
import { derive } from '../sim/boats.ts';
import { COCKPIT as C } from '../sim/rib.ts';
import { glowMaterial, quality } from './assets.ts';
import type { BoatView } from './boatModel.ts';
import type { Livery } from './boatParts.ts';
import { Crew } from './crew.ts';
import { hardwareMaterial } from './hardware.ts';
import { leverLean, wheelTurn } from './ribCrew.ts';
import { MAST, NAV, PROP, SWIVEL, ribParts, screenTexture, tubeTexture } from './ribParts.ts';

let glass: THREE.Material | null = null, lid: THREE.Material | null = null;
/** The coach's boat. Tubes in the colour of the player, everything else as it comes out of the yard. */
export class RibModel implements BoatView {
  readonly root = new THREE.Group(); readonly livery: Livery;
  private readonly crew: Crew; private readonly own: (THREE.Material | THREE.BufferGeometry | THREE.Texture)[] = []; private readonly fine: THREE.Object3D[] = [];
  private readonly steer = new THREE.Group(); private readonly tilt = new THREE.Group(); private readonly prop: THREE.Mesh; private readonly wheel: THREE.Mesh; private readonly lever: THREE.Mesh; private readonly screen: THREE.MeshStandardMaterial;

  constructor(sim: BoatSim, l: Livery) {
    this.livery = l; const k = ribParts(derive('rib').shape), root = this.root, hw = hardwareMaterial(), mine = <T extends THREE.Material | THREE.BufferGeometry | THREE.Texture>(o: T) => { this.own.push(o); return o; };
    const add = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D = root, shadow = true) => { const q = new THREE.Mesh(g, m); q.castShadow = shadow; q.receiveShadow = true; q.userData.shared = true; p.add(q); return q; };
    const skin = mine(tubeTexture(l)); add(k.tubes, mine(new THREE.MeshStandardMaterial({ map: skin, roughness: 0.62 }))); add(k.body, hw); add(k.paint, mine(new THREE.MeshStandardMaterial({ color: l.accent, roughness: 0.4 }))); this.fine.push(add(k.fine, hw, root, quality.high));
    const pane = add(k.glass, glass ??= new THREE.MeshStandardMaterial({ color: 0x1a2328, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false }), root, false); pane.renderOrder = 6;
    add(k.lid, lid ??= new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }), root, false).renderOrder = 5;
    // The engine steers about its swivel and tilts on the tube through the clamp.
    this.steer.position.set(SWIVEL.x, SWIVEL.y, 0); root.add(this.steer); this.steer.add(this.tilt); add(k.engine, hw, this.tilt); add(k.cowl, hw, this.tilt); add(k.engine.userData.stripe as THREE.BufferGeometry, mine(new THREE.MeshStandardMaterial({ color: l.accent, roughness: 0.3 })), this.tilt, false);
    this.prop = add(k.prop, hw, this.tilt, false); this.prop.position.set(PROP.x - SWIVEL.x, PROP.y - SWIVEL.y, 0);
    this.wheel = add(k.wheel, hw); this.wheel.position.set(C.wheel.x, C.wheel.y, C.wheel.z); this.wheel.rotation.order = 'ZXY'; this.wheel.rotation.z = C.wheel.rake; this.lever = add(k.lever, hw); this.lever.position.set(C.throttle.x, C.throttle.y, C.throttle.z);
    this.screen = mine(new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.25, emissive: 0xffffff, emissiveMap: screenTexture(), emissiveIntensity: 0.5 })); this.fine.push(add(k.screen, this.screen, root, false));
    const ball = mine(new THREE.SphereGeometry(0.022, 8, 6)), lamp = (c: number, x: number, y: number, z: number) => add(ball, mine(glowMaterial({ color: c }, 1.4)), root, false).position.set(x, y, z);
    lamp(0xff2020, NAV.x, NAV.y, -NAV.z); lamp(0x20ff50, NAV.x, NAV.y, NAV.z); lamp(0xffffff, MAST.x, MAST.y, -0.36);
    this.crew = new Crew(sim, new THREE.Color(l.accent).getHex()); root.add(this.crew.root);
  }
  update(b: BoatSim, t: number, dt: number, dist: number, rain: number, detail: boolean) {
    const R = b.R, cg = b.cg0y, E = b.engine!; this.root.position.set(b.x - R[1] * cg, b.y - R[4] * cg, b.z - R[7] * cg); this.root.quaternion.set(b.qx, b.qy, b.qz, b.qw);
    this.steer.rotation.y = b.rudder; this.tilt.rotation.z = E.tilt; this.wheel.rotation.x = wheelTurn(b); this.lever.rotation.z = -leverLean(b);
    if (Math.abs(E.lever) > 0.05) this.prop.rotation.x += Math.sign(E.lever) * Math.min(E.w / 2.15, 28) * dt;
    const near = detail && dist < (quality.high ? 80 : 30); for (const q of this.fine) q.visible = near; this.crew.pose(b, t, dt, dist, rain);
  }
  get people() { return this.crew; }
  play(b: BoatSim, l: Mate[] | null) { this.crew.play(b, l); }
  dispose() { this.crew.dispose(); for (const o of this.own) o.dispose(); this.root.removeFromParent(); }
}
