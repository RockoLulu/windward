import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { terrainHeight } from '../sim/world.ts';
import { rnd, type Habitat } from './habitat.ts';
import { hazed, type Atmosphere } from './sky.ts';

const N = 6, G = 9.81;
/** In brown water a fish is only seen when it jumps, or by the ring it leaves when it comes up for a fly. */
export class Fish {
  readonly mesh: THREE.InstancedMesh; private readonly c: Habitat; private at = 4;
  private readonly f = Array.from({ length: N }, () => ({ x: 0, z: 0, h: 0, v: 0, up: 0, t: 9, size: 1 })); private readonly m = new THREE.Matrix4(); private readonly q = new THREE.Quaternion(); private readonly e = new THREE.Euler(0, 0, 0, 'YXZ'); private readonly p = new THREE.Vector3(); private readonly s = new THREE.Vector3();
  constructor(atm: Atmosphere, c: Habitat) {
    this.c = c; const body = new THREE.SphereGeometry(0.5, 10, 6).scale(0.13, 0.27, 1), tail = new THREE.ConeGeometry(0.14, 0.24, 4).rotateX(-Math.PI / 2).scale(0.16, 1, 1).translate(0, 0, 0.56), fin = new THREE.ConeGeometry(0.1, 0.16, 3).scale(0.15, 1, 1).translate(0, 0.16, 0.05);
    const g = mergeGeometries([body.toNonIndexed(), tail.toNonIndexed(), fin.toNonIndexed()])!, y = g.attributes.position, col = new Float32Array(y.count * 3), back = new THREE.Color(0x4d5239), belly = new THREE.Color(0xc4c6b4), k = new THREE.Color(); for (let i = 0; i < y.count; i++) k.lerpColors(belly, back, Math.min(1, Math.max(0, y.getY(i) / 0.12 + 0.5))).toArray(col, i * 3); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.mesh = new THREE.InstancedMesh(g, hazed(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.25 }), atm), N); this.mesh.frustumCulled = false; this.mesh.visible = false;
  }
  shift(dx: number, dz: number) { for (const f of this.f) { f.x += dx; f.z += dz; } }
  /** Call with every step; `on` for waters where this is the life there is. */
  update(on: boolean) {
    const c = this.c, dt = c.dt; if (!on) { this.mesh.visible = false; return; } this.at -= dt; let any = false;
    if (this.at < 0 && c.lively > 0.2) {
      this.at = rnd(5, 16); const r = rnd(9, 34), a = c.view + rnd(-0.9, 0.9) * c.half, x = c.p.x + c.p.vx * 2 + Math.sin(a) * r, z = c.p.z + c.p.vz * 2 - Math.cos(a) * r; if (terrainHeight(x, z) < -0.9 && c.boatGap(x, z) > 4) {
        if (Math.random() < 0.35) c.wake.splash(x, z, 0.22); else { const h = rnd(6.28), n = Math.random() < 0.3 ? 3 : 1; for (let i = 0; i < n; i++) { const f = this.f.find((q) => q.t > 2); if (f) Object.assign(f, { x: x + rnd(-1.5, 1.5), z: z + rnd(-1.5, 1.5), h: h + rnd(-0.5, 0.5), v: rnd(1.1, 2), up: rnd(2.2, 3.3), t: -i * rnd(0.2, 0.5), size: rnd(0.26, 0.5) }); } }
      }
    }
    this.f.forEach((f, i) => {
      const was = f.t; f.t += dt; const T = (2 * f.up) / G; if (f.t < 0 || f.t > T) { if (was < T && f.t > T) c.splash(f.x + Math.sin(f.h) * f.v * T, f.z - Math.cos(f.h) * f.v * T, 0.16); this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0)); return; }
      any = true; const x = f.x + Math.sin(f.h) * f.v * f.t, z = f.z - Math.cos(f.h) * f.v * f.t; if (was <= 0) c.splash(x, z, 0.08, false); this.p.set(x, c.surf(x, z, 1) + f.up * f.t - 0.5 * G * f.t * f.t, z); this.e.set(Math.atan2(f.up - G * f.t, f.v), -f.h + Math.sin(f.t * 34) * 0.16, 0); this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q.setFromEuler(this.e), this.s.setScalar(f.size)));
    });
    this.mesh.visible = any; if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }
}
