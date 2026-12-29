import { bendView } from './bend.ts';
import * as THREE from 'three';
import type { Mate } from '../game/company.ts';
import type { BoatSim } from '../sim/boat.ts';
import { clamp } from '../sim/math.ts';
import type { Twin } from '../sim/yacht.ts';
import { YACHT as Y, type ChinedShape } from '../sim/motorHulls.ts';
import { glowMaterial, quality } from './assets.ts';
import { ENSIGN, Flag } from './barque.ts';
import type { BoatView } from './boatModel.ts';
import type { Livery } from './boatParts.ts';
import { Crew } from './crew.ts';
import { helmTurn, leverTurn } from './motorCrew.ts';
import { dark, glassMaterial, motorMaterial, type Paint } from './motorKit.ts';
import { PROP, RUDDER } from './yachtHull.ts';
import { STAFF } from './yachtGear.ts';
import { MASTHEAD, RADAR, SIDELIGHT } from './yachtHouse.ts';
import { yachtParts } from './yachtParts.ts';

/** Light of the lamps under the platform, spreading through the water astern. */
let pool: { g: THREE.BufferGeometry; m: THREE.ShaderMaterial } | null = null;
const glowPool = () => pool ??= { g: new THREE.PlaneGeometry(16, 13).rotateX(-Math.PI / 2), m: new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -200, uniforms: { uK: { value: 0 }, uT: { value: 0 } },
  vertexShader: 'varying vec2 vP; void main(){ vP = position.xz; vec4 e = modelViewMatrix * vec4(position, 1.0); ' + bendView('e') + ' gl_Position = projectionMatrix * e; }',
  fragmentShader: `uniform float uK, uT; varying vec2 vP; void main(){ vec2 p = vP - vec2(4.6, 0.0); p += 0.3 * sin(p.yx * 1.7 + uT * vec2(0.9, 1.2)) + 0.14 * sin(p.yx * 4.3 - uT * vec2(1.6, 1.1)) + 0.05 * sin(p.yx * 11.0 + uT * 2.3); float a = 0.0; for (int i = 0; i < 4; i++) { vec2 d = p - vec2(0.0, -2.1 + 1.4 * float(i)); float r = length(d * vec2(d.x > 0.0 ? 1.6 : 0.55, 1.0)); a += exp(-r * 1.15) + 0.8 * exp(-r * 3.4); } a *= 0.75 + 0.35 * sin(p.x * 5.0 + 2.0 * sin(p.y * 3.0 + uT)) * sin(p.y * 6.0 - uT * 1.4);
    float e = smoothstep(8.0, 4.5, abs(vP.x)) * smoothstep(6.5, 4.0, abs(vP.y)); gl_FragColor = vec4(vec3(0.05, 0.55, 1.0) * a * e * uK, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }` }) };
/** Topsides in the owner's colour as a yard would mix it: dark and rich, so that the white above stands out. */
const deep = (c: string) => { const h = { h: 0, s: 0, l: 0 }; new THREE.Color(c).getHSL(h, THREE.SRGBColorSpace); return `#${new THREE.Color().setHSL(h.h, h.s * 0.82, clamp(h.l * 0.46, 0.11, 0.23), THREE.SRGBColorSpace).getHexString()}`; };
/** The 80 foot motor yacht. White above, her owner's colour along the topsides. */
export class YachtModel implements BoatView {
  readonly root = new THREE.Group(); readonly livery: Livery;
  private readonly crew: Crew; private readonly own: { dispose(): void }[] = []; private readonly flag: Flag; private readonly pool: THREE.Mesh; private readonly paint: Paint; private readonly fine: THREE.Object3D[] = [];
  private readonly wheel: THREE.Mesh; private readonly levers: THREE.Mesh[] = []; private readonly props: THREE.Mesh[] = []; private readonly rudders: THREE.Mesh[] = []; private readonly radar: THREE.Mesh;

  constructor(sim: BoatSim, l: Livery) {
    this.livery = l; const k = yachtParts(sim.d.shape as ChinedShape), root = this.root, P = this.paint = motorMaterial(l.accent, deep(l.accent)), m = P.material;
    const add = (g: THREE.BufferGeometry, q: THREE.Material = m, shadow = true, p: THREE.Object3D = root) => { const e = new THREE.Mesh(g, q); e.castShadow = shadow; e.receiveShadow = true; e.userData.shared = true; p.add(e); return e; };
    add(k.body); this.fine.push(add(k.fine)); add(k.glass, glassMaterial(), false).renderOrder = 6;
    this.wheel = add(k.wheel); this.wheel.position.set(Y.wheel.x, Y.wheel.y, Y.wheel.z); this.wheel.rotation.order = 'ZXY'; this.wheel.rotation.z = Y.wheel.rake; this.fine.push(this.wheel);
    for (const z of [-1, 1]) { const e = add(k.lever, m, false); e.position.set(Y.throttle.x, Y.throttle.y - 0.02, Y.throttle.z + z * 0.03); this.levers.push(e); this.fine.push(e); const p = add(k.prop, m, false); p.position.set(PROP.x, PROP.y, z * PROP.z); this.props.push(p); const r = add(k.rudder, m, false); r.position.set(RUDDER.x, RUDDER.y, z * RUDDER.z); this.rudders.push(r); }
    this.radar = add(k.radar); this.radar.position.set(...RADAR);
    const mine = <T extends { dispose(): void }>(o: T) => { this.own.push(o); return o; }, ball = mine(new THREE.SphereGeometry(0.045, 10, 8)), lamp = (c: number, x: number, y: number, z: number) => add(ball, mine(glowMaterial({ color: c }, 1.4)), false).position.set(x, y, z);
    lamp(0xff2020, SIDELIGHT[0], SIDELIGHT[1], -SIDELIGHT[2]); lamp(0x20ff50, ...SIDELIGHT); lamp(0xffffff, ...MASTHEAD); lamp(0xffffff, -10.72, 1.78, 0);
    this.flag = new Flag(new THREE.Vector3(STAFF.head[0], STAFF.head[1] - 0.42, 0), 1.25, 0.78, 0, ENSIGN[l.country] ?? [l.accent, '#f4f4f0', l.accent]); root.add(this.flag.mesh); mine(this.flag.mesh.geometry); const fm = mine(this.flag.mesh.material as THREE.MeshStandardMaterial); if (fm.map) mine(fm.map); this.fine.push(this.flag.mesh);
    const w = glowPool(); this.pool = add(w.g, w.m, false); this.pool.receiveShadow = false; this.pool.position.set(-15.6, 0.12, 0); this.pool.renderOrder = 12; this.pool.visible = false;
    this.crew = new Crew(sim, new THREE.Color(l.accent).getHex()); root.add(this.crew.root);
  }
  update(b: BoatSim, t: number, dt: number, dist: number, rain: number, detail: boolean) {
    const R = b.R, cg = b.cg0y; this.root.position.set(b.x - R[1] * cg, b.y - R[4] * cg, b.z - R[7] * cg); this.root.quaternion.set(b.qx, b.qy, b.qz, b.qw);
    this.radar.rotation.y = -t * 2.5; this.paint.time.value = t; this.paint.wet.value = rain; const near = detail && dist < (quality.high ? 220 : 110); for (const q of this.fine) q.visible = near;
    const E = b.engine as Twin; this.wheel.rotation.x = helmTurn(b); for (const i of [0, 1]) { this.levers[i].rotation.z = -leverTurn(E.levers[i]); this.props[i].rotation.x += clamp(E.turns[i], -26, 26) * dt * (i ? 1 : -1); this.rudders[i].rotation.y = b.rudder; }
    if (near) this.flag.update(b, t, dt); const w = pool!, lit = dark(); this.pool.visible = lit > 0.05 && dist < 400; w.m.uniforms.uK.value = lit * 0.075; w.m.uniforms.uT.value = t; this.crew.pose(b, t, dt, dist, rain);
  }
  get people() { return this.crew; }
  play(b: BoatSim, l: Mate[] | null) { this.crew.play(b, l); }
  dispose() { this.crew.dispose(); for (const o of this.own) o.dispose(); this.paint.material.dispose(); this.root.removeFromParent(); }
}
