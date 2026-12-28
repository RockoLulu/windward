import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, mulberry, smooth, vnoise } from '../sim/math.ts';
import { AIRFIELDS, ISLANDS, REGION, terrainHeight } from '../sim/world.ts';
import { spot } from '../sim/airstrips.ts';
import type { Standing } from '../sim/standing.ts';
import { V } from './boatParts.ts';
import { Builder, buildingMaterial } from './build.ts';
import { Flora, Planting } from './flora.ts';
import { craft, millSails } from './houses.ts';
import { sails } from './landmarks.ts';
import { Relief } from './relief.ts';
import { type Atmosphere } from './sky.ts';
import { Tops } from './tops.ts';
import { Settlement } from './villages.ts';
import { grow, growInland } from './woods.ts';
import { seen } from './realms.ts';

/** Ice-worn boulder: a few flat facets, rounded edges, small chips. */
function boulder(detail: number): THREE.BufferGeometry {
  const rk = mergeVertices(new THREE.IcosahedronGeometry(1, detail).deleteAttribute('normal').deleteAttribute('uv')), rp = rk.attributes.position;
  const cuts = Array.from({ length: 11 }, (_, i) => { const a = i * 2.4, y = 1 - (2 * (i + 0.5)) / 11, c = Math.sqrt(1 - y * y); return [Math.cos(a) * c, y, Math.sin(a) * c, 0.72 + 0.2 * Math.abs(Math.sin(i * 7.3))]; });
  for (let i = 0; i < rp.count; i++) { const x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i); let f = 1.05; for (const [a, b, c, d] of cuts) { const k = a * x + b * y + c * z; if (k > 0.05) { const t = d / k, e = clamp(0.5 + (f - t) / 0.16, 0, 1); f = f * (1 - e) + t * e - 0.04 * e * (1 - e); } } f *= 1 + 0.07 * vnoise(x * 2.3 + 5, y * 2.3 + z * 3.1, 4) + 0.03 * vnoise(x * 6 + z * 4, y * 7 - z * 3, 6); rp.setXYZ(i, x * f, y * f, z * f); }
  rk.computeVertexNormals(); rk.setAttribute('aMix', new THREE.BufferAttribute(new Float32Array(rp.count * 3), 3)); return rk;
}

/** Nothing is built or grows on an airfield, nor right in front of it. */
function keepClear(land: Relief) { for (const s of AIRFIELDS) for (let d = -650; d <= 650; d += 36) for (let w = -48; w <= 96; w += 36) if (Math.abs(d) < 440 || w < 60) { const p = spot(s, d, w); land.take(p.x, p.z, 28); } }

/** Everything that stands on the land of the current region: trees, boulders, houses, harbours, lighthouses. */
export class Props {
  readonly root = new THREE.Group(); /** What houses are made of, for others that build. */ readonly paint: THREE.Material;
  private readonly beams: { beam: THREE.Mesh; lamp: THREE.Mesh; ph: number }[] = [];
  /** The lights of the Schlei shine in fixed sectors, without a turning beam. */
  private readonly sweep = REGION.id !== 'schlei';
  private readonly spin: { mesh: THREE.Object3D; speed: number; ph: number }[] = [];
  private readonly flora: Flora; readonly tops = new Tops(); private readonly glow: { value: number };
  /** Moored boats, drawn within a mile and a half. */
  private readonly moored: THREE.InstancedMesh[] = [];
  private readonly rocks: THREE.Matrix4[] = []; private readonly fine: THREE.InstancedMesh; private readonly plain: THREE.InstancedMesh; private readonly at = new THREE.Vector3(1e9, 0, 0);

  /** `land` is the ground material, for boulders. */
  constructor(high: boolean, renderer: THREE.WebGLRenderer, atm: Atmosphere, land: THREE.Material) {
    const t0 = performance.now(), id = REGION.id, relief = new Relief(), plants = new Planting(id), t1 = performance.now(); keepClear(relief); const built = new Settlement(id, relief, plants, high), t2 = performance.now();
    grow(id, plants, relief, high); growInland(id, plants, relief, high); const t3 = performance.now();
    this.flora = new Flora(plants, id, renderer, atm); this.root.add(this.flora.root);

    const paint = buildingMaterial(atm, id !== 'sweden' && id !== 'norway'); this.glow = paint.glow; this.paint = paint.material; let quads = 0;
    for (const b of built.parts) { quads += b.quads; const m = b.mesh(paint.material); if (m) { m.receiveShadow = high; this.root.add(m); this.tops.add(m.geometry); } }
    for (const kind of ['turbine', 'mill', 'sails'] as const) { const list = built.spinners.filter((s) => s.kind === kind); if (!list.length) continue; const b = new Builder(); if (kind === 'mill') millSails(b); else if (kind === 'sails') sails(b); else Settlement.rotor(b); const proto = b.mesh(paint.material)!; list.forEach((s, i) => { const g = new THREE.Group(), m = new THREE.Mesh(proto.geometry, paint.material); g.position.set(s.x, s.y, s.z); g.rotation.y = s.ry; g.add(m); this.root.add(g); this.spin.push({ mesh: m, speed: kind !== 'turbine' ? 0.32 : 0.85 + (i % 3) * 0.06, ph: i * 1.7 }); }); }
    // Yachts in their berths: five of them, over and over, a mesh for each stretch of shore.
    if (built.berths.length) {
      const by = new Map<string, number[][]>(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0), kinds = Array.from({ length: 5 }, (_, i) => { const b = new Builder(); craft(b, i === 4 ? 'snekke' : 'yacht', mulberry(60 + i * 7)); const g = b.mesh(paint.material)!.geometry; g.computeBoundingBox(); return { g, L: g.boundingBox!.max.x - g.boundingBox!.min.x }; });
      built.berths.forEach((b, i) => { const k = `${i % 5}|${Math.floor(b[0] / 1600)}|${Math.floor(b[1] / 1600)}`; by.get(k)?.push(b) ?? by.set(k, [b]); });
      for (const [k, list] of by) { const { g, L } = kinds[Number(k[0])], I = new THREE.InstancedMesh(g, paint.material, list.length); list.forEach(([x, z, a, l], i) => I.setMatrixAt(i, m.compose(V(x, 0.03, z), q.setFromAxisAngle(up, a), V(l / L, (l / L + 1) / 2, l / L)))); I.computeBoundingSphere(); I.receiveShadow = high; this.root.add(I); this.moored.push(I); }
    }
    for (const l of built.lamps) {
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(l.r, l.r, l.h, 12), new THREE.MeshBasicMaterial({ color: 0xfff2c8 })); lamp.position.set(l.x, l.y, l.z);
      const bg = new THREE.ConeGeometry(30, 520, 20, 1, true).translate(0, -260, 0).rotateZ(Math.PI / 2);
      const beam = new THREE.Mesh(bg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uK: { value: 0 } }, vertexShader: 'varying float vX; void main(){ vX = length(position) / 520.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying float vX; uniform float uK; void main(){ gl_FragColor = vec4(vec3(1.0, 0.93, 0.72) * uK * 0.16 * pow(1.0 - vX, 2.2), 1.0); }' }));
      beam.position.copy(lamp.position); beam.renderOrder = 21; this.root.add(lamp, beam); this.beams.push({ beam, lamp, ph: l.x });
    }

    this.strew(relief, high); const n = Math.max(1, this.rocks.length), mk = (d: number, c: number) => { const I = new THREE.InstancedMesh(boulder(d), land, c); I.count = 0; I.frustumCulled = false; this.root.add(I); return I; };
    this.fine = mk(high ? 9 : 4, Math.min(n, 90)); this.plain = mk(high ? 3 : 2, n);
    // World.dispose() frees geometries and materials; the rest goes with the first of them.
    this.plain.geometry.addEventListener('dispose', () => { this.flora.dispose(); paint.dispose(); this.fine.dispose(); this.plain.dispose(); for (const I of this.moored) I.dispose(); });
    if (import.meta.env.DEV) { const now = performance.now(), info = { region: id, plants: plants.n, hidden: plants.n - plants.hidden, quads, rocks: this.rocks.length, relief: Math.round(t1 - t0), villages: Math.round(t2 - t1), grow: Math.round(t3 - t2), rest: Math.round(now - t3), total: Math.round(now - t0) }; Object.assign(window, { __props: info }); console.debug('props', JSON.stringify(info)); }
  }

  /** Highest thing built or grown over a point. */
  look(x: number, z: number): Standing | null { const h = terrainHeight(x, z), a = this.tops.at(x, z), b = this.flora.top(x, z); return a > h + 2 && a >= b ? { top: a, kind: 'house' } : b > h + 2 ? { top: b, kind: 'tree' } : null; }

  /** Boulders along the waterline. */
  private strew(land: Relief, high: boolean) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), put = (x: number, z: number, s: number, rnd: () => number) => { m.compose(V(x, terrainHeight(x, z) + s * 0.05, z), q.setFromEuler(new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3)), V(s * 1.3, s * 0.7, s)); this.rocks.push(m.clone()); };
    if (REGION.id === 'sweden') for (const i of ISLANDS) { const rnd = mulberry(i.seed); for (let t = 0; t < (i.r < 90 ? 26 : 60); t++) { const a = rnd() * 6.283; let d = i.r * i.asp * 1.4; for (; d > 0; d -= 4) if (terrainHeight(i.x + Math.cos(a) * d, i.z + Math.sin(a) * d) > -0.7) break; put(i.x + Math.cos(a) * d, i.z + Math.sin(a) * d, 0.7 + rnd() ** 2 * 3.4, rnd); } }
    else { const rnd = mulberry(23), per = { norway: 2.2, denmark: 0.5, caribbean: 0.5, mediterranean: 1.7, schlei: 0.12, ...seen('boulders') }[REGION.id] * (high ? 1 : 0.5); for (const c of land.coast) { const steep = clamp(c.back / 12, 0.25, 1.6); for (let k = per * steep * (vnoise(c.x * 0.006, c.z * 0.006, 29) + 1); k > rnd(); k--) { const a = rnd() * 9 - 5, b = (rnd() - 0.5) * 40, x = c.x - c.ux * a - c.uz * b, z = c.z - c.uz * a + c.ux * b, h = terrainHeight(x, z); if (h > -1.6 && h < 2.5 && land.free(x, z, 3)) put(x, z, 0.5 + rnd() ** 2.4 * (REGION.id === 'denmark' ? 1.3 : 3.2), rnd); } } }
  }
  /** Fine boulders near the camera, plain ones beyond. */
  private sortRocks(cam: THREE.Vector3) {
    if (Math.hypot(cam.x - this.at.x, cam.z - this.at.z) < 12) return; this.at.copy(cam); let f = 0, p = 0; const cap = this.fine.instanceMatrix.count;
    for (const m of this.rocks) if (f < cap && Math.hypot(m.elements[12] - cam.x, m.elements[14] - cam.z) < 130) this.fine.setMatrixAt(f++, m); else this.plain.setMatrixAt(p++, m);
    this.fine.count = f; this.plain.count = p; this.fine.visible = f > 0; this.plain.visible = p > 0; this.fine.instanceMatrix.needsUpdate = this.plain.instanceMatrix.needsUpdate = true;
  }

  update(t: number, day: number, vis: number, cam: THREE.Vector3, wind: number, glow: number) {
    this.flora.update(t, cam, wind); this.sortRocks(cam); for (const I of this.moored) { const s = I.boundingSphere!; I.visible = Math.hypot(s.center.x - cam.x, s.center.z - cam.z) < s.radius + 2600; }
    const n = clamp(1 - day * 1.6, 0, 1) + smooth(5000, 2500, vis) * 0.4;
    this.glow.value = n * 0.75 * glow;
    for (const s of this.spin) s.mesh.rotation.z = -(t * s.speed + s.ph);
    for (const b of this.beams) { b.beam.rotation.y = t * 0.62 + b.ph; b.beam.visible = n > 0.05 && this.sweep; (b.beam.material as THREE.ShaderMaterial).uniforms.uK.value = n * glow; (b.lamp.material as THREE.MeshBasicMaterial).color.setRGB(lerp(0.5, 2.4, n), lerp(0.5, 2.2, n), lerp(0.45, 1.5, n)).multiplyScalar(glow); }
  }
}
