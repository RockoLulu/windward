import * as THREE from 'three';
import type { Mate } from '../game/company.ts';
import type { BoatSim } from '../sim/boat.ts';
import { TAU, clamp, smooth } from '../sim/math.ts';
import { PLANE as P } from '../sim/seaplaneShape.ts';
import { glowMaterial, quality } from './assets.ts';
import type { BoatView } from './boatModel.ts';
import type { Livery } from './boatParts.ts';
import { Crew } from './crew.ts';
import { dark, motorMaterial, type Paint } from './motorKit.ts';
import { QUADRANT } from './seaplaneCabin.ts';
import { lever, yokeAt } from './seaplaneCrew.ts';
import { LAMPS } from './seaplaneHull.ts';
import { planeParts } from './seaplaneParts.ts';
import { flying } from './seaplaneState.ts';

let pane: THREE.MeshStandardMaterial | null = null;
/** Clear glass: a faint grey, and the sky where it mirrors. */
function clearGlass() {
  if (pane) return pane; const m = pane = new THREE.MeshStandardMaterial({ color: 0x1a2226, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false });
  // Seen from inside, close to the eye, the mirror image would only be a veil.
  m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `{ vec3 sp = (reflectedLight.directSpecular + reflectedLight.indirectSpecular) * smoothstep(0.8, 3.5, length(vViewPosition)); float a = clamp(opacity + max(sp.r, max(sp.g, sp.b)), opacity, 1.0); gl_FragColor = vec4((totalDiffuse * opacity + sp) / a, a); }`); };
  m.customProgramCacheKey = () => 'clearpane'; return m;
}
/** What the eye sees of a turning propeller: a faint disc, denser where the blades are broad, with their yellow tips drawn out into a ring and a shimmer that drifts round. */
const discMaterial = () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uOn: { value: 0 }, uTurn: { value: 0 }, uSun: { value: new THREE.Color() }, uGlow: { value: 1 } }, vertexShader: 'varying vec2 vP; void main(){ vP = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `varying vec2 vP; uniform float uOn, uTurn, uGlow; uniform vec3 uSun; void main(){ float r = length(vP); if (r > 1.0 || r < 0.08) discard; float a = atan(vP.y, vP.x), w = 0.5 + 0.5 * cos(a * 3.0 - uTurn); w = 0.55 + 0.45 * w * w; float solid = smoothstep(0.08, 0.3, r) * mix(0.21, 0.07, smoothstep(0.25, 0.95, r)), tip = smoothstep(0.905, 0.92, r) * smoothstep(1.0, 0.985, r);
    vec3 c = mix(vec3(0.16), vec3(0.75, 0.5, 0.05), tip) * uSun; float al = (solid * 0.8 + 0.025 * tip) * w * uOn; gl_FragColor = vec4(c, al);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }` });
/** A lamp one sees from far off: a soft point that keeps its size on the screen. */
const starMaterial = (c: number) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uC: { value: new THREE.Color(c) }, uK: { value: 0 } }, vertexShader: 'uniform float uK; varying vec2 vP; void main(){ vP = position.xy; vec4 p = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); float d = -p.z; p.xy += position.xy * (0.07 + 0.0075 * d) * (0.6 + 0.4 * uK); p.z += min(0.3, d * 0.3); gl_Position = projectionMatrix * p; }',
  fragmentShader: 'uniform vec3 uC; uniform float uK; varying vec2 vP; void main(){ float r = length(vP); if (r > 1.0) discard; float a = exp(-r * r * 9.0) + 0.6 * exp(-r * r * 70.0); gl_FragColor = vec4((uC + 0.5 * exp(-r * r * 70.0)) * a * uK * (1.0 - r), 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });

/** The classic bush plane on floats. */
export class SeaplaneModel implements BoatView {
  readonly root = new THREE.Group(); readonly livery: Livery;
  private readonly crew: Crew; private readonly own: { dispose(): void }[] = []; private readonly paint: Paint; private readonly fine: THREE.Object3D[] = []; private readonly inside: THREE.Object3D[] = [];
  private readonly prop: THREE.Mesh; private readonly disc: THREE.Mesh; private readonly yokes: THREE.Mesh[] = []; private readonly levers: THREE.Mesh[] = []; private readonly parts: Record<string, { m: THREE.Mesh; axis: THREE.Vector3 }> = {}; private readonly stars: { m: THREE.Mesh; kind: 'steady' | 'beacon' | 'strobe' | 'landing' }[] = []; private readonly q = new THREE.Quaternion(); private turn = 0;

  constructor(sim: BoatSim, l: Livery) {
    this.livery = l; const k = planeParts(), root = this.root, Q = this.paint = motorMaterial(l.accent, l.accent), m = Q.material; Q.room.value = [new THREE.Vector3(-2.9, 1.35, -0.66), new THREE.Vector3(1.12, 2.93, 0.66)];
    const add = (g: THREE.BufferGeometry, q: THREE.Material = m, shadow = true, p: THREE.Object3D = root) => { const e = new THREE.Mesh(g, q); e.castShadow = shadow; e.receiveShadow = true; e.userData.shared = true; p.add(e); return e; };
    add(k.body); this.fine.push(add(k.fine)); this.inside.push(add(k.cabin, m, false)); add(k.glass, clearGlass(), false).renderOrder = 6;
    for (const [n, v] of Object.entries(k.moving)) { const e = add(v.g); e.position.copy(v.at); this.parts[n] = { m: e, axis: v.axis }; }
    this.prop = add(k.prop); this.prop.position.set(P.prop.x, P.prop.y, 0); const mine = <T extends { dispose(): void }>(o: T) => { this.own.push(o); return o; };
    this.disc = add(mine(new THREE.PlaneGeometry(2 * P.prop.r, 2 * P.prop.r).rotateY(Math.PI / 2)), mine(discMaterial()), false); this.disc.position.set(P.prop.x + 0.01, P.prop.y, 0); this.disc.renderOrder = 24; this.disc.receiveShadow = false;
    for (const z of [-P.yoke.z, P.yoke.z]) { const e = add(k.yoke, m, false); e.position.set(P.yoke.x, P.yoke.y, z); this.yokes.push(e); this.inside.push(e); } for (const g of k.levers) { const e = add(g, m, false); e.position.copy(QUADRANT); this.levers.push(e); this.inside.push(e); }
    const ball = mine(new THREE.SphereGeometry(0.035, 10, 8)), quad = mine(new THREE.PlaneGeometry(2, 2)), lamp = (c: number, p: readonly number[], kind: SeaplaneModel['stars'][number]['kind'], bulb = true) => { if (bulb) add(ball, mine(glowMaterial({ color: c }, 1.2)), false).position.set(p[0], p[1], p[2]); const s = add(quad, mine(starMaterial(c)), false); s.receiveShadow = false; s.position.set(p[0], p[1], p[2]); s.renderOrder = 25; s.frustumCulled = false; this.stars.push({ m: s, kind }); };
    lamp(0xff1a14, LAMPS.port, 'steady'); lamp(0x14ff46, LAMPS.starboard, 'steady'); lamp(0xffffff, LAMPS.tail, 'steady'); lamp(0xff2412, LAMPS.beacon, 'beacon'); for (const p of [LAMPS.port, LAMPS.starboard]) lamp(0xf2f6ff, [p[0] - 0.12, p[1], p[2]], 'strobe', false); for (const p of LAMPS.landing) lamp(0xfff0d0, [p[0] + 0.02, p[1], p[2]], 'landing', false);
    this.crew = new Crew(sim, new THREE.Color(l.accent).getHex()); root.add(this.crew.root);
  }
  update(b: BoatSim, t: number, dt: number, dist: number, rain: number, detail: boolean) {
    const R = b.R, cg = b.cg0y, s = flying(b), night = dark(); this.root.position.set(b.x - R[1] * cg, b.y - R[4] * cg, b.z - R[7] * cg); this.root.quaternion.set(b.qx, b.qy, b.qz, b.qw);
    this.paint.time.value = t; this.paint.wet.value = Math.max(rain * 0.7, 0); const hi = quality.high, near = detail && dist < (hi ? 130 : 60); for (const q of this.fine) q.visible = near; for (const q of this.inside) q.visible = dist < (hi ? 90 : 45); this.crew.root.visible = dist < (hi ? 260 : 130);
    const set = (n: string, a: number) => { const p = this.parts[n]; p.m.quaternion.setFromAxisAngle(p.axis, a); };
    // Axes point to starboard and up: a positive turn lowers the trailing edge, and swings a rudder's to starboard.
    set('flapL', s.flaps); set('flapR', s.flaps); set('aileronR', -s.starboard); set('aileronL', -s.port); set('elevator', -s.elevator); set('rudder', s.rudder);
    for (const n of ['waterL', 'waterR']) { const p = this.parts[n].m; p.quaternion.setFromAxisAngle(p.up, s.rudder * 0.9 * (1 - s.water)).multiply(this.q.setFromAxisAngle(this.parts[n].axis, -1.75 * s.water)); }
    // Slow enough to follow, the blades themselves; faster, the disc they smear into.
    const w = (s.rpm / 60) * TAU, blur = smooth(260, 620, Math.abs(s.rpm)); this.turn = (this.turn + w * dt) % TAU; this.prop.rotation.x = this.turn; this.prop.visible = blur < 1; this.disc.visible = blur > 0; const D = (this.disc.material as THREE.ShaderMaterial).uniforms; D.uOn.value = blur; D.uTurn.value = t * (5 + s.rpm * 0.004); 
    const Y = yokeAt(b); for (const y of this.yokes) { y.position.x = P.yoke.x - Y.back; y.rotation.x = Y.turn; } this.levers[0].rotation.z = -lever(s.throttle); this.levers[1].rotation.z = -0.4; this.levers[2].rotation.z = -0.4;
    // Needles.
    const d = this.paint.dial.value, kn = s.speed * 1.944, ft = s.height * 3.281, h = Math.atan2(R[6], R[0]) + Math.PI / 2; d[0].set(clamp(kn / 160, 0, 1.05) * 5.4, ((ft / 1000) % 1) * TAU, -Math.PI / 2 + clamp(s.climb / 10, -1, 1) * 2.8, 0.7 + clamp(s.rpm / 2600, 0, 1) * 4.4); d[1].set(s.bank, s.pitch, -h, clamp(b.wy * 9 * -1, -0.6, 0.6)); d[2].set(0.8 + clamp(s.throttle, 0, 1) * 4, (ft / 10000) * TAU, clamp(-b.wy * b.sog * 0.02 + Math.sin(s.bank) * 0.6, -1, 1), 0);
    D.uSun.value.copy(this.sun);
    for (const e of this.stars) { const u = (e.m.material as THREE.ShaderMaterial).uniforms, dim = Math.max(0.12, night), k = e.kind === 'steady' ? dim : e.kind === 'beacon' ? smooth(0.55, 0.95, Math.sin(t * 5.2)) * Math.max(0.35, night) * (s.rpm > 100 ? 1 : 0) : e.kind === 'strobe' ? (s.air ? ((t * 0.9) % 1 < 0.05 || ((t * 0.9) % 1 > 0.12 && (t * 0.9) % 1 < 0.16) ? 1.6 : 0) * Math.max(0.5, night) : 0) : (night > 0.05 && s.rpm > 100 ? facing(this.root, e.m, this.eye) * 1.6 * night : 0); u.uK.value = k * this.glow; e.m.visible = k > 0.01 && dist < 9000; }
    this.crew.pose(b, t, dt, dist, rain);
  }
  /** Light on the propeller disc, brightness of lamps, and where the picture is taken from; the view sets them. */
  private readonly sun = new THREE.Color(1, 1, 1); private glow = 1; private readonly eye = new THREE.Vector3();
  lit(sun: THREE.Color, sky: THREE.Color, glow: number, eye: THREE.Vector3) { this.sun.copy(sun).multiplyScalar(0.22).add(_c.copy(sky).multiplyScalar(0.9)); this.glow = glow; this.eye.copy(eye); }
  get people() { return this.crew; }
  play(b: BoatSim, l: Mate[] | null) { this.crew.play(b, l); }
  dispose() { this.crew.dispose(); for (const o of this.own) o.dispose(); this.paint.material.dispose(); this.root.removeFromParent(); }
}
const _c = new THREE.Color(), _f = new THREE.Vector3(), _d = new THREE.Vector3();
/** How far into the beam of a lamp that shines forward the eye stands. */
function facing(root: THREE.Object3D, lamp: THREE.Object3D, eye: THREE.Vector3) { _f.set(1, -0.08, 0).applyQuaternion(root.quaternion); _d.copy(lamp.position).applyQuaternion(root.quaternion).add(root.position).sub(eye).negate().normalize(); return smooth(0.35, 0.97, _f.dot(_d)); }
