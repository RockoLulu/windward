import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TOP } from '../sim/trial.ts';
import type { Trial } from '../game/trial.ts';

/** The gates of the speed course: lattice masts on pontoons in broad bands, as tall as one may fly. One mesh for all four. */
export class Pylons {
  readonly root = new THREE.Group(); private mesh: THREE.InstancedMesh | null = null; private of: Trial | null = null;
  update(t: Trial | null, wave: (x: number, z: number) => number) {
    const on = t?.on ? t : null; if (on !== this.of) { this.clear(); this.of = on; if (on) this.build(on); } if (!on || !this.mesh) return;
    const m = _m, h = on.strip.h; for (const [i, p] of on.posts.entries()) { m.makeRotationY(-h).setPosition(p.x, wave(p.x, p.z) * 0.4, p.z); this.mesh.setMatrixAt(i, m); } this.mesh.instanceMatrix.needsUpdate = true;
  }
  private build(t: Trial) {
    const g: THREE.BufferGeometry[] = [], put = (q: THREE.BufferGeometry, c: number, m = new THREE.Matrix4()) => { const e = q.index ? q.toNonIndexed() : q; e.applyMatrix4(m); const n = e.attributes.position.count, a = new Float32Array(n * 3), k = new THREE.Color(c); for (let i = 0; i < n; i++) k.toArray(a, i * 3); e.setAttribute('color', new THREE.BufferAttribute(a, 3)); e.deleteAttribute('uv'); g.push(e); };
    const RED = 0xb5121b, WHITE = 0xe9e6da, IRON = 0x34383b, bands = 5, w = (y: number) => 2 - 1.15 * (y / TOP), at = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);
    const bar = (a: THREE.Vector3, b: THREE.Vector3, r: number, c: number) => put(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 5, 1, true), c, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()), new THREE.Vector3(1, 1, 1)));
    put(new THREE.CylinderGeometry(5.2, 4.8, 1.9, 24), IRON, at(0, 0.15, 0)); put(new THREE.CylinderGeometry(5.35, 5.35, 0.35, 24), RED, at(0, 0.95, 0));
    const N = 15; for (let i = 0; i < N; i++) { const y0 = 1 + ((TOP - 5) * i) / N, y1 = 1 + ((TOP - 5) * (i + 1)) / N, a = w(y0), b = w(y1), c = Math.floor((i / N) * bands) % 2 ? WHITE : RED; for (let k = 0; k < 4; k++) { const s = [[1, 1], [1, -1], [-1, -1], [-1, 1]][k], q = [[1, 1], [1, -1], [-1, -1], [-1, 1]][(k + 1) % 4], P = (d: number[], e: number, y: number) => new THREE.Vector3(d[0] * e, y, d[1] * e); bar(P(s, a, y0), P(s, b, y1), 0.17, c); bar(P(i % 2 ? s : q, a, y0), P(i % 2 ? q : s, b, y1), 0.08, c); bar(P(s, b, y1), P(q, b, y1), 0.08, c); } }
    // Cloth panels in every other band: seen from kilometres away, where a lattice is not.
    for (let i = 0; i < bands; i++) { const y0 = 1 + ((TOP - 5) * i) / bands, y1 = 1 + ((TOP - 5) * (i + 1)) / bands - 0.6, a = w(y0) * 0.9 * Math.SQRT2, b = w(y1) * 0.9 * Math.SQRT2; put(new THREE.CylinderGeometry(b, a, y1 - y0, 4, 1, true).rotateY(Math.PI / 4), i % 2 ? WHITE : RED, at(0, (y0 + y1) / 2, 0)); }
    put(new THREE.SphereGeometry(2, 16, 10), RED, at(0, TOP - 2, 0)); const geo = mergeGeometries(g)!; for (const q of g) q.dispose();
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }), t.posts.length); this.mesh.frustumCulled = false; this.root.add(this.mesh);
  }
  private clear() { const m = this.mesh; if (!m) return; m.removeFromParent(); m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); this.mesh = null; }
}
const _m = new THREE.Matrix4();
