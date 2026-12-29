import { bendView } from './bend.ts';
import * as THREE from 'three';
import type { Mate } from '../game/company.ts';
import type { BoatSim } from '../sim/boat.ts';
import type { Racer } from '../sim/racer.ts';
import { TAU, smooth } from '../sim/math.ts';
import { RACER as P } from '../sim/racerShape.ts';
import { clearGlass, discMaterial } from './aircraft.ts';
import { quality } from './assets.ts';
import type { BoatView } from './boatModel.ts';
import type { Livery } from './boatParts.ts';
import { Crew } from './crew.ts';
import { Kit, dark, motorMaterial, type Paint } from './motorKit.ts';
import { Dash, LEVER, cabin, lever, leverAt, stick, stickLean } from './racerCabin.ts';
import { body, cone, flames, floats, propeller, surfaces, wing } from './racerHull.ts';
import { racing } from './racerState.ts';

interface Parts { body: THREE.BufferGeometry; fine: THREE.BufferGeometry; cabin: THREE.BufferGeometry; glass: THREE.BufferGeometry; props: THREE.BufferGeometry[]; cones: THREE.BufferGeometry[]; stick: THREE.BufferGeometry; lever: THREE.BufferGeometry; flames: THREE.BufferGeometry; moving: ReturnType<typeof surfaces> }
let done: Parts | null = null;
/** Built once, shared by every machine of this kind. */
function parts(): Parts {
  if (done) return done; const b = new Kit(), f = new Kit(), g = new Kit(), c = new Kit(); body(b, f, g); wing(b, f); floats(b, f); cabin(c); const cell = quality.high ? 0.1 : 0.15;
  done = { body: b.build(cell, undefined, [c]), fine: f.build(cell, undefined, [b]), cabin: c.build(cell, undefined, [b]), glass: g.build(), props: [propeller(1), propeller(-1)], cones: [cone(1), cone(-1)], stick: stick(), lever: lever(), flames: flames(), moving: surfaces() };
  { const w = done.cabin.attributes.aFin; for (let i = 0; i < w.count; i++) w.setW(i, 0.4 + 0.6 * w.getW(i)); }
  for (const q of [done.body, done.fine, done.cabin, done.glass, ...done.props, ...done.cones, done.stick, done.lever, done.flames, ...Object.values(done.moving).map((m) => m.g)]) q.userData.shared = true; return done;
}
/** Tongues of fire at the stubs, blue at the root; hardly to be seen by day. */
const fire = () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uOn: { value: 0 }, uT: { value: 0 } }, vertexShader: 'attribute vec2 aId; uniform float uT; varying vec2 vF; void main(){ float f = fract(sin(floor(uT * 31.0) * 12.9898 + aId.x * 78.233) * 43758.5453); vF = vec2(aId.y, f); vec3 p = position; p.x += aId.y * 0.2 * f; vec4 e = modelViewMatrix * vec4(p, 1.0); ' + bendView('e') + ' gl_Position = projectionMatrix * e; }',
  fragmentShader: 'uniform float uOn; varying vec2 vF; void main(){ float a = (1.0 - vF.x) * (0.4 + 0.6 * vF.y) * uOn; gl_FragColor = vec4(mix(vec3(0.25, 0.4, 1.0), vec3(1.0, 0.5, 0.16), smoothstep(0.05, 0.5, vF.x)) * a, 1.0);\n#include <colorspace_fragment>\n}' });

/** The Italian record machine of 1934. */
export class RacerModel implements BoatView {
  readonly root = new THREE.Group(); readonly livery: Livery; private readonly crew: Crew; private readonly own: { dispose(): void }[] = []; private readonly paint: Paint; private readonly fine: THREE.Object3D[] = []; private readonly inside: THREE.Object3D[] = []; private readonly dash = new Dash();
  private readonly props: THREE.Mesh[] = []; private readonly cones: THREE.Mesh[] = []; private readonly discs: THREE.Mesh[] = []; private readonly stick: THREE.Mesh; private readonly lever: THREE.Mesh; private readonly fire: THREE.Mesh; private readonly parts: Record<string, { m: THREE.Mesh; axis: THREE.Vector3 }> = {}; private readonly q = new THREE.Quaternion(); private turn = 0; private readonly sun = new THREE.Color(1, 1, 1); private glow = 1;
  constructor(sim: BoatSim, l: Livery) {
    this.livery = l; const k = parts(), root = this.root, Q = this.paint = motorMaterial(l.accent, l.accent), m = Q.material, C = P.cockpit; Q.room.value = [new THREE.Vector3(C.x0, 1, -0.4), new THREE.Vector3(-0.3, 1.92, 0.4)];
    const add = (g: THREE.BufferGeometry, q: THREE.Material = m, shadow = true, p: THREE.Object3D = root) => { const e = new THREE.Mesh(g, q); e.castShadow = shadow; e.receiveShadow = true; e.userData.shared = true; p.add(e); return e; }, mine = <T extends { dispose(): void }>(o: T) => { this.own.push(o); return o; };
    add(k.body); this.fine.push(add(k.fine)); this.inside.push(add(k.cabin, m, false)); add(k.glass, clearGlass(), false).renderOrder = 6; for (const [n, v] of Object.entries(k.moving)) { const e = add(v.g); e.position.copy(v.at); this.parts[n] = { m: e, axis: v.axis }; }
    const quad = mine(new THREE.PlaneGeometry(2 * P.prop.r, 2 * P.prop.r).rotateY(Math.PI / 2)); for (const [i, x] of [P.prop.x, P.prop.x2].entries()) { const e = add(k.props[i]); e.position.set(x, P.prop.y, 0); this.props.push(e); const o = add(k.cones[i]); o.position.copy(e.position); this.cones.push(o); const d = add(quad, mine(discMaterial(2, 0.75)), false); d.position.set(x, P.prop.y, 0); d.renderOrder = 24 + i; d.receiveShadow = false; this.discs.push(d); }
    this.stick = add(k.stick, m, false); this.stick.position.set(P.stick.x, P.stick.y, 0); this.lever = add(k.lever, m, false); this.lever.position.set(LEVER.x, LEVER.y, LEVER.z); this.inside.push(this.stick, this.lever, this.dash.root); root.add(this.dash.root); this.fire = add(k.flames, mine(fire()), false); this.fire.renderOrder = 25; this.fire.receiveShadow = false;
    this.crew = new Crew(sim, new THREE.Color(l.accent).getHex()); root.add(this.crew.root);
  }
  update(b: BoatSim, t: number, dt: number, dist: number, rain: number, detail: boolean) {
    const R = b.R, cg = b.cg0y, s = racing(b), hi = quality.high; this.root.position.set(b.x - R[1] * cg, b.y - R[4] * cg, b.z - R[7] * cg); this.root.quaternion.set(b.qx, b.qy, b.qz, b.qw); this.paint.time.value = t; this.paint.wet.value = Math.max(rain * 0.7, 0);
    const near = detail && dist < (hi ? 130 : 60); for (const q of this.fine) q.visible = near; for (const q of this.inside) q.visible = dist < (hi ? 70 : 35); this.crew.root.visible = dist < (hi ? 260 : 130);
    const set = (n: string, a: number) => { const p = this.parts[n]; p.m.quaternion.setFromAxisAngle(p.axis, a); }; set('aileronR', -s.aileron); set('aileronL', s.aileron); set('elevator', -s.elevator); set('rudder', s.rudder); for (const n of ['waterL', 'waterR']) { const p = this.parts[n].m; p.quaternion.setFromAxisAngle(p.up, s.rudder * (1 - s.water)).multiply(this.q.setFromAxisAngle(this.parts[n].axis, -1.7 * s.water)); }
    const w = (s.rpm * 0.6 / 60) * TAU, blur = smooth(260, 700, s.rpm); this.turn = (this.turn + w * dt) % TAU; for (const [i, p] of this.props.entries()) { p.rotation.x = this.cones[i].rotation.x = i ? 0.9 - this.turn : this.turn; p.visible = blur < 1; const D = (this.discs[i].material as THREE.ShaderMaterial).uniforms; this.discs[i].visible = blur > 0; D.uOn.value = blur; D.uTurn.value = (i ? -1 : 1) * t * (4 + s.rpm * 0.003); D.uSun.value.copy(this.sun); }
    const a = stickLean(s); this.stick.rotation.set(a.side, 0, a.aft); this.lever.rotation.z = -leverAt(s.throttle); this.dash.update(s, Math.max(0, b.y - cg), b.heading, (b.engine as Racer).slip, dt, this.glow);
    const f = (this.fire.material as THREE.ShaderMaterial).uniforms, on = smooth(0.35, 0.95, s.throttle) * smooth(1200, 2600, s.rpm); f.uOn.value = on * (0.25 + 1.1 * dark()) * this.glow; f.uT.value = t; this.fire.visible = on > 0.01 && dist < 400; this.crew.pose(b, t, dt, dist, rain);
  }
  lit(sun: THREE.Color, sky: THREE.Color, glow: number) { this.sun.copy(sun).multiplyScalar(0.22).add(_c.copy(sky).multiplyScalar(0.9)); this.glow = glow; }
  get people() { return this.crew; }
  play(b: BoatSim, l: Mate[] | null) { this.crew.play(b, l); }
  dispose() { this.crew.dispose(); this.dash.dispose(); for (const o of this.own) o.dispose(); this.paint.material.dispose(); this.root.removeFromParent(); }
}
const _c = new THREE.Color();
