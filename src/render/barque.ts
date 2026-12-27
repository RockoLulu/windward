import * as THREE from 'three';
import { MASTS } from '../sim/barque.ts';
import type { Mate } from '../game/company.ts';
import type { BoatSim } from '../sim/boat.ts';
import { derive } from '../sim/boats.ts';
import { clamp, smooth, wrap } from '../sim/math.ts';
import { quality } from './assets.ts';
import type { BoatView } from './boatModel.ts';
import { lidGeometry, type Livery } from './boatParts.ts';
import { BarqueCrew } from './barqueCrew.ts';
import { Crew } from './crew.ts';
import { BarqueShape, WHEEL, decks, fittings, hullMaterial, skin, teakDeck, wheels, type Fittings } from './barqueHull.ts';
import { Canvas, LINE_PX, lineMaterial, lines, mastX, masts, setSlots, slotUniform, yardMaterials, yards } from './barqueRig.ts';
import { release } from './foilers.ts';
import { hardwareMaterial } from './hardware.ts';

interface Geo extends Fittings { shape: BarqueShape; hull: THREE.BufferGeometry; deck: THREE.BufferGeometry; lid: THREE.BufferGeometry; masts: THREE.BufferGeometry; yards: THREE.BufferGeometry; lines: THREE.BufferGeometry; wheels: THREE.BufferGeometry }
let shared: Geo | null = null;
function geometry(b: BoatSim): Geo {
  if (shared) return shared; const shape = new BarqueShape(b.spec.hull, derive('barque').shape.tc);
  return shared = { shape, hull: skin(shape), deck: decks(shape), lid: lidGeometry(shape), masts: masts(shape), yards: yards(), lines: lines(shape), wheels: wheels(), ...fittings(shape) };
}
const lidMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }), lamps = new THREE.MeshBasicMaterial({ color: 0xffc070 });
/** Light the ports after dark. `glow` keeps them the same at any exposure. */
export function lanterns(day: number, glow: number, height: number) { const k = 1 - smooth(0.02, 0.35, day); lamps.visible = k > 0.01; lamps.color.setRGB(1, 0.62, 0.27).multiplyScalar(k * glow * 0.9); LINE_PX.value = 1.15 / height; }

/** Cloth flag that streams from its hoist: a long pennant at the main truck, an ensign on the staff. */
export class Flag {
  readonly mesh: THREE.Mesh; private a = 0; private fresh = true; private readonly u = { uT: { value: 0 }, uW: { value: 1 } }; private readonly top: THREE.Vector3;
  constructor(top: THREE.Vector3, len: number, h: number, taper: number, colors: string[]) {
    this.top = top; const g = new THREE.PlaneGeometry(len, h, 26, 4).translate(-len / 2, 0, 0), p = g.attributes.position, c = document.createElement('canvas'); c.width = 8; c.height = 64; const x = c.getContext('2d')!; colors.forEach((q, i) => { x.fillStyle = q; x.fillRect(0, (i * 64) / colors.length, 8, 64 / colors.length + 1); });
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) * (1 - taper * (-p.getX(i) / len))); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.MeshStandardMaterial({ map: t, side: THREE.DoubleSide, roughness: 0.9 });
    m.onBeforeCompile = (s) => { Object.assign(s.uniforms, this.u); s.vertexShader = 'uniform float uT, uW;\n' + s.vertexShader.replace('#include <beginnormal_vertex>', `float fl = -position.x, ph = fl * ${(9 / Math.sqrt(len * h + 1)).toFixed(2)} - uT * (3.0 + 5.0 * uW) + position.y * 0.7; vec3 objectNormal = normalize(vec3(cos(ph) * 0.7 * uW, 0.0, 1.0));`).replace('#include <begin_vertex>', `vec3 transformed = position; { float k = fl / ${len.toFixed(2)}; transformed.z += sin(ph) * ${(0.2 * h + 0.05 * Math.sqrt(len)).toFixed(3)} * (0.25 + k); transformed.y -= fl * fl * ${(0.55 / len).toFixed(3)} * (1.0 - uW) + fl * 0.6 * (1.0 - uW); transformed.x *= 0.45 + 0.55 * uW; }`); };
    m.customProgramCacheKey = () => `flag${len}${h}`; this.mesh = new THREE.Mesh(g, m); this.mesh.position.copy(top); this.mesh.frustumCulled = false; this.mesh.castShadow = quality.high;
  }
  update(b: BoatSim, t: number, dt: number) {
    const R = b.R, ax = b.wind.x - b.vx, az = b.wind.z - b.vz, fx = R[0] * ax + R[6] * az, fz = R[2] * ax + R[8] * az - b.wx * (this.top.y - b.cg0y), sp = Math.hypot(fx, fz);
    if (sp > 0.2) { const to = Math.atan2(fz, -fx); this.a = this.fresh ? to : this.a + wrap(to - this.a) * Math.min(1, dt * (0.6 + sp * 0.25)); this.fresh = false; } this.mesh.rotation.y = this.a; this.u.uT.value = t; this.u.uW.value += (clamp(sp / 7, 0.08, 1) - this.u.uW.value) * Math.min(1, dt * 2);
  }
}
/** Merchant and yacht ensigns that can be told by stripes; anything else flies the house colours. */
export const ENSIGN: Record<string, string[]> = { NED: ['#ae1c28', '#ffffff', '#21468b'], FRA: ['#22408c', '#ffffff', '#d8343f'] };

export class BarqueModel implements BoatView {
  readonly root = new THREE.Group(); readonly livery: Livery; /** Players on board, with bodies of their own. */ people?: Crew;
  private readonly slots = slotUniform(); private readonly canvas = new Canvas(); private readonly crew: BarqueCrew; private readonly wheel: THREE.Mesh; private readonly gear: THREE.Mesh; private readonly flags: Flag[]; private readonly own: THREE.Material[] = []; private tick = Math.floor(Math.random() * 3); private lag = 0;
  constructor(sim: BoatSim, l: Livery) {
    this.livery = l; const g = geometry(sim), sh = g.shape, add = (q: THREE.BufferGeometry, m: THREE.Material, shadow = true) => { const e = new THREE.Mesh(q, m); e.castShadow = shadow; e.receiveShadow = true; e.frustumCulled = false; e.userData.shared = true; this.root.add(e); return e; };
    const paint = hullMaterial(l.hull, l.accent), [spar, depth] = yardMaterials(this.slots), wire = lineMaterial(this.slots); this.own.push(paint, spar, depth, wire);
    add(g.hull, paint); add(g.deck, teakDeck()); this.gear = add(g.gear, hardwareMaterial()); add(g.masts, hardwareMaterial()); add(g.yards, spar).customDepthMaterial = depth;
    const w = add(g.lines, wire, false); w.renderOrder = 3; w.receiveShadow = false; const lid = add(g.lid, lidMat, false); lid.receiveShadow = false; lid.renderOrder = 5; add(g.lights, lamps, false).receiveShadow = false;
    this.wheel = add(g.wheels, hardwareMaterial(), false); this.wheel.position.set(WHEEL.x, sh.deck(WHEEL.x) + 1.12, 0); this.root.add(this.canvas.mesh);
    const y = sh.deck(-39.6) + 5, top = MASTS.main.top; this.flags = [new Flag(new THREE.Vector3(mastX('main', top), top - 0.25, 0), 9, 0.55, 0.88, [l.accent]), new Flag(new THREE.Vector3(-41.1, y - 1, 0), 3, 1.8, 0, ENSIGN[l.country] ?? [l.accent, '#f4f4f0', l.accent])]; for (const f of this.flags) this.root.add(f.mesh);
    this.crew = new BarqueCrew(sh); this.root.add(this.crew.root);
  }
  update(b: BoatSim, t: number, dt: number, dist: number, rain: number) {
    const R = b.R, cg = b.cg0y; this.root.position.set(b.x - R[1] * cg, b.y - R[4] * cg, b.z - R[7] * cg); this.root.quaternion.set(b.qx, b.qy, b.qz, b.qw);
    setSlots(b, this.slots.value); this.lag += dt;
    // Two thousand points of cloth: every frame up close, less often far off.
    const every = dist < 260 ? (quality.high ? 1 : 2) : dist < 700 ? 4 : 12; if (this.tick++ % every === 0) { this.canvas.update(b, this.slots.value, t, this.lag); this.lag = 0; }
    this.wheel.visible = dist < 140; this.wheel.rotation.x = b.rudder * 9; this.gear.castShadow = dist < 260; for (const f of this.flags) { f.mesh.visible = dist < 900; f.update(b, t, dt); } this.crew.update(t, dist); this.people?.pose(b, t, dt, dist, rain);
  }
  play(b: BoatSim, l: Mate[] | null) { this.crew.relieve(!!l?.some((m) => m.at?.job === 'helm')); if (l && !this.people) { this.people = new Crew(b, new THREE.Color(this.livery.accent).getHex(), 0); this.root.add(this.people.root); } else if (!l && this.people) { this.people.dispose(); this.people.root.removeFromParent(); this.people = undefined; } this.people?.play(b, l); }
  dispose() { this.crew.dispose(); this.people?.dispose(); this.canvas.dispose(); this.canvas.mesh.userData.shared = true; for (const m of this.own) m.dispose(); release(this.root); }
}
