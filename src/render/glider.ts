import * as THREE from 'three';
import type { Mate } from '../game/company.ts';
import type { BoatSim } from '../sim/boat.ts';
import { GLIDER as G } from '../sim/gliderShape.ts';
import { TAU, clamp, smooth } from '../sim/math.ts';
import { clearGlass, discMaterial, starMaterial, type Moving } from './aircraft.ts';
import { quality } from './assets.ts';
import type { BoatView } from './boatModel.ts';
import type { Livery } from './boatParts.ts';
import { Crew } from './crew.ts';
import { Board, HANDLE, STICK, cabin, handle, stick, stickLean, tape, yarn } from './gliderCabin.ts';
import { BODY, HUB, LAMPS, ailerons, body, brakes, controls, doors, gear, propeller, pylon, tail, wing } from './gliderHull.ts';
import { gliding } from './gliderState.ts';
import { Kit, dark, flexDepth, motorMaterial, type Flex, type Paint } from './motorKit.ts';

interface Parts { body: THREE.BufferGeometry; fine: THREE.BufferGeometry; cabin: THREE.BufferGeometry; glass: THREE.BufferGeometry; moving: Record<keyof ReturnType<typeof doors> | keyof ReturnType<typeof controls>, Moving>; ailerons: ReturnType<typeof ailerons>; brakes: THREE.BufferGeometry[]; pylon: THREE.BufferGeometry; prop: THREE.BufferGeometry; legs: THREE.BufferGeometry; wheel: THREE.BufferGeometry; stick: THREE.BufferGeometry; handle: THREE.BufferGeometry; yarn: THREE.BufferGeometry; tape: THREE.BufferGeometry }
let done: Parts | null = null;
/** Built once, shared by every glider. `body` is there at any distance, the rest only near by. */
export function gliderParts(): Parts {
  if (done) return done; const b = new Kit(), f = new Kit(), g = new Kit(), c = new Kit(); body(b, f, g); wing(b, f); tail(b, f); cabin(c); const w = gear(), cell = quality.high ? 0.09 : 0.14;
  done = { body: b.build(), fine: f.build(), cabin: c.build(cell, undefined, []), glass: g.build(), moving: { ...doors(), ...controls() }, ailerons: ailerons(), brakes: brakes(), pylon: pylon(), prop: propeller(), legs: w.legs, wheel: w.wheel, stick: stick(), handle: handle(), yarn: yarn(), tape: tape() };
  { const w = done.cabin.attributes.aFin; for (let i = 0; i < w.count; i++) w.setW(i, 0.4 + 0.6 * w.getW(i)); } for (const q of [done.body, done.fine, done.cabin, done.glass, ...done.brakes, done.pylon, done.prop, done.legs, done.wheel, done.stick, done.handle, done.yarn, done.tape, ...done.ailerons.map((a) => a.g), ...Object.values(done.moving).map((m) => m.g)]) q.userData.shared = true; return done;
}
/** How far the wing tips stand up in level flight, and how they hang on the ground. */
const LIFTED = 0.62, HUNG = -0.07;

/** A slender two-seater with an engine she can put away. */
export class GliderModel implements BoatView {
  readonly root = new THREE.Group(); readonly livery: Livery;
  private readonly crew: Crew; private readonly own: { dispose(): void }[] = []; private readonly paints: Paint[]; private readonly flex: Flex = { tip: { value: HUNG }, hinge: { value: [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)] } }; private readonly hinges: THREE.Vector4[][];
  private readonly fine: THREE.Object3D[] = []; private readonly inside: THREE.Object3D[] = []; private readonly parts: Record<string, { m: THREE.Mesh; axis: THREE.Vector3 }> = {}; private readonly plates: THREE.Mesh[]; private readonly mast = new THREE.Group(); private readonly prop: THREE.Mesh; private readonly disc: THREE.Mesh; private readonly legs = new THREE.Group(); private readonly wheel: THREE.Mesh; private readonly sticks: THREE.Mesh[] = []; private readonly lever: THREE.Mesh; private readonly wool: THREE.Mesh; private readonly board: Board | null = null;
  private readonly stars: { m: THREE.Mesh; flash: boolean; side: number }[] = []; private turn = 0; private roll = 0; private rise = 0; private sway = 0;

  constructor(sim: BoatSim, l: Livery) {
    this.livery = l; const k = gliderParts(), root = this.root, mine = <T extends { dispose(): void }>(o: T) => { this.own.push(o); return o; }, flex = this.flex;
    const Q = motorMaterial(l.accent, l.accent, flex), m = Q.material, depth = mine(flexDepth(flex)); Q.room.value = [new THREE.Vector3(-0.4, 0.3, -0.33), new THREE.Vector3(2.6, 1.02, 0.33)];
    // Ailerons turn on a wing that bends: they share its shape and each have a hinge of their own.
    const turning = k.ailerons.map((a) => { const f: Flex = { tip: flex.tip, hinge: { value: [new THREE.Vector4(a.at.x, a.at.y, a.at.z, 0), new THREE.Vector4(a.axis.x, a.axis.y, a.axis.z, 0)] } }; return { f, p: motorMaterial(l.accent, l.accent, f), d: mine(flexDepth(f)) }; }); this.paints = [Q, ...turning.map((a) => a.p)]; this.hinges = turning.map((a) => a.f.hinge.value);
    const add = (g: THREE.BufferGeometry, q: THREE.Material = m, shadow = true, p: THREE.Object3D = root) => { const e = new THREE.Mesh(g, q); e.castShadow = shadow; e.receiveShadow = true; e.userData.shared = true; p.add(e); return e; }, bends = (e: THREE.Mesh, d: THREE.Material = depth) => { e.customDepthMaterial = d; return e; };
    bends(add(k.body)); this.fine.push(add(k.fine, m, false)); this.inside.push(add(k.cabin, m, false)); add(k.glass, clearGlass(), false).renderOrder = 6; k.ailerons.forEach((a, i) => bends(add(a.g, turning[i].p.material), turning[i].d)); this.plates = k.brakes.map((g) => bends(add(g)));
    for (const [n, v] of Object.entries(k.moving)) { const e = add(v.g); e.position.copy(v.at); this.parts[n] = { m: e, axis: v.axis }; }
    const P = G.pylon; this.mast.position.set(P.x, P.y, 0); root.add(this.mast); add(k.pylon, m, true, this.mast); this.prop = add(k.prop, m, true, this.mast); this.prop.position.set(HUB, P.long, 0);
    this.disc = add(mine(new THREE.PlaneGeometry(2 * P.r, 2 * P.r).rotateY(Math.PI / 2)), mine(discMaterial(2, 2.6)), false, this.mast); this.disc.position.set(HUB + 0.01, P.long, 0); this.disc.renderOrder = 24; this.disc.receiveShadow = false;
    root.add(this.legs); add(k.legs, m, true, this.legs); this.wheel = add(k.wheel, m, true, this.legs); this.wheel.position.set(G.wheel.x, G.wheel.r, 0);
    for (const s of STICK) { const e = add(k.stick, m, false); e.position.set(s.x, s.y, 0); this.sticks.push(e); this.inside.push(e); } this.lever = add(k.handle, m, false); this.inside.push(this.lever); const wx = 1.8, wy = BODY.over(wx, 0) + 0.004, lean = Math.atan2(BODY.over(wx + 0.05, 0) - BODY.over(wx - 0.05, 0), 0.1), t = add(k.tape, m, false); t.position.set(wx, wy, 0); t.rotation.z = lean; this.wool = add(k.yarn, m, false); this.wool.position.set(wx, wy + 0.003, 0); this.wool.rotation.order = 'ZYX'; this.wool.rotation.z = lean; this.fine.push(t, this.wool);
    if (typeof document !== 'undefined') { this.board = new Board(); root.add(this.board.root); this.inside.push(this.board.root); }
    const quad = mine(new THREE.PlaneGeometry(2, 2)), lamp = (c: number, p: readonly number[], flash: boolean, side = 0) => { const s = add(quad, mine(starMaterial(c)), false); s.receiveShadow = false; s.position.set(p[0], p[1], p[2]); s.renderOrder = 25; s.frustumCulled = false; this.stars.push({ m: s, flash, side }); }, T = LAMPS.tip;
    lamp(0xff1a14, [T[0], T[1], -T[2]], false, -1); lamp(0x14ff46, T, false, 1); lamp(0xffffff, LAMPS.tail, false); lamp(0xf4f7ff, LAMPS.strobe, true);
    this.crew = new Crew(sim, new THREE.Color(l.accent).getHex()); root.add(this.crew.root);
  }
  update(b: BoatSim, t: number, dt: number, dist: number, rain: number, detail: boolean) {
    const R = b.R, cg = b.cg0y, s = gliding(b), night = dark(), hi = quality.high; this.root.position.set(b.x - R[1] * cg, b.y - R[4] * cg, b.z - R[7] * cg); this.root.quaternion.set(b.qx, b.qy, b.qz, b.qw);
    for (const p of this.paints) { p.time.value = t; p.wet.value = Math.max(rain * 0.7, 0); } const near = detail && dist < (hi ? 110 : 50); for (const q of this.fine) q.visible = near; for (const q of this.inside) q.visible = dist < (hi ? 70 : 35); this.crew.root.visible = dist < (hi ? 260 : 130);
    // The wing is a long spring: it comes up with the lift, swings a little in a gust, and hangs on the ground.
    const to = HUNG + (LIFTED - HUNG) * clamp(s.load, -1.2, 3.2); let h = Math.min(0.1, dt); while (h > 1e-4) { const d = Math.min(h, 1 / 90); this.sway += ((to - this.rise) * 150 - this.sway * 9) * d; this.rise += this.sway * d; h -= d; } if (dt > 0.15 || Math.abs(this.rise) > 3) { this.rise = to; this.sway = 0; } this.flex.tip.value = this.rise;
    const set = (n: string, a: number) => { const p = this.parts[n]; p.m.quaternion.setFromAxisAngle(p.axis, a); };
    this.hinges[0][0].w = -s.port; this.hinges[1][0].w = -s.starboard; set('elevator', -s.elevator); set('rudder', s.rudder);
    const B = G.brake.high; this.plates[0].position.y = B * s.brakes; this.plates[1].position.y = 0.5 * B * s.brakes; for (const p of this.plates) p.visible = s.brakes > 0.01 || p === this.plates[0];
    // Hatch first, then the pylon out of it. Its lids stay open, a little less far once it stands.
    const lid = 1.9 * smooth(0, 0.18, s.out) - 0.35 * smooth(0.85, 1, s.out), sw = smooth(0.1, 0.98, s.out); set('hatchL', -lid); set('hatchR', lid); this.mast.visible = s.out > 0.005; this.mast.rotation.z = (1 - sw) * 1.545;
    const w = (s.rpm / 60) * TAU, blur = smooth(260, 620, Math.abs(s.rpm)); this.turn = (this.turn + w * dt) % TAU; if (Math.abs(s.rpm) < 40) { const n = Math.PI * Math.round(this.turn / Math.PI); this.turn += (n - this.turn) * (s.out < 0.97 ? 1 : 1 - Math.exp(-dt * 3)); } this.prop.rotation.x = this.turn; this.prop.visible = blur < 1; this.disc.visible = blur > 0; const D = (this.disc.material as THREE.ShaderMaterial).uniforms; D.uOn.value = blur; D.uTurn.value = t * (5 + s.rpm * 0.004); D.uSun.value.copy(this.sun);
    // The wheel comes out between its doors.
    const down = smooth(0.25, 1, s.wheel); this.legs.visible = s.wheel > 0.02; this.legs.position.y = G.wheel.lift * (1 - down); this.roll = s.air ? this.roll * Math.exp(-dt * 0.5) : (b.stw || 0) / G.wheel.r; this.wheel.rotation.z = (this.wheel.rotation.z - this.roll * dt) % TAU; const door = 1.75 * smooth(0, 0.4, s.wheel); set('bayL', door); set('bayR', -door);
    if (this.inside[0].visible) { const a = stickLean(s); for (const e of this.sticks) e.rotation.set(a.side, 0, a.aft); this.lever.position.set(HANDLE.x - HANDLE.pull * s.brakes, HANDLE.y, HANDLE.z); if (dist < 6) this.board?.update(s, b.y - cg, Math.atan2(R[6], R[0]) + Math.PI / 2, dt, this.glow); }
    // Wool in the wind: it points where the air goes, and shivers.
    if (near) { const v = smooth(3, 14, s.speed); this.wool.rotation.y = clamp(s.slip * 1.6, -1.2, 1.2) * v + (0.03 + 0.05 * v) * Math.sin(t * 17 + Math.sin(t * 5.3) * 2) * v + (1 - v) * 0.5; }
    for (const e of this.stars) { const u = (e.m.material as THREE.ShaderMaterial).uniforms, f = (t * 0.8) % 1, k = e.flash ? (s.air ? (f < 0.05 || (f > 0.13 && f < 0.17) ? 1.6 : 0) * Math.max(0.45, night) : 0) : night > 0.04 ? night : 0; if (e.side) { e.m.position.y = LAMPS.tip[1] + this.rise * 0.97; } u.uK.value = k * this.glow; e.m.visible = k > 0.01 && dist < 9000; }
    this.crew.pose(b, t, dt, dist, rain);
  }
  private readonly sun = new THREE.Color(1, 1, 1); private glow = 1;
  lit(sun: THREE.Color, sky: THREE.Color, glow: number) { this.sun.copy(sun).multiplyScalar(0.22).add(_c.copy(sky).multiplyScalar(0.9)); this.glow = glow; }
  get people() { return this.crew; }
  play(b: BoatSim, l: Mate[] | null) { this.crew.play(b, l); }
  dispose() { this.crew.dispose(); this.board?.dispose(); for (const o of this.own) o.dispose(); for (const p of this.paints) p.material.dispose(); this.root.removeFromParent(); }
}
const _c = new THREE.Color();
