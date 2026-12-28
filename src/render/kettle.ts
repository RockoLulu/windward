import * as THREE from 'three';
import { clamp, hash2, smooth } from '../sim/math.ts';
import type { RegionId } from '../sim/world.ts';
import { Flock, birdMaterial, type BirdKind } from './birds.ts';
import { pose } from './animalShapes.ts';
import type { Young } from './cumulus.ts';
import type { Atmosphere } from './sky.ts';
import { seen } from './realms.ts';

const KIND: Record<RegionId, BirdKind> = { sweden: 'eagle', norway: 'eagle', denmark: 'eagle', schlei: 'eagle', caribbean: 'frigate', mediterranean: 'eagle', ...seen('soarer') }, MAX = 24, CLIMB = 420;
/** Large birds that circle in some of the rising air and so show a pilot where it is. Where each of them is follows from the cloud and the time alone. */
export class Kettle {
  readonly root = new THREE.Group(); private readonly mat: THREE.Material; private flock: Flock | null = null; private kind: BirdKind | '' = '';
  constructor(atm: Atmosphere) { this.mat = birdMaterial(atm); }
  update(on: boolean, region: RegionId, clouds: readonly Young[], cam: THREE.Vector3, t: number, dx: number, dz: number, ground: (x: number, z: number) => number) {
    this.root.visible = on; if (!on) return; if (this.kind !== KIND[region]) { this.kind = KIND[region]; if (this.flock) { this.flock.mesh.removeFromParent(); this.flock.mesh.dispose(); } this.flock = new Flock(this.kind, false, this.mat, MAX); this.root.add(this.flock.mesh); } const f = this.flock!, arm = this.kind !== 'frigate' ? 0.05 : 0.13, hand = this.kind !== 'frigate' ? 0.08 : -0.2;
    for (const c of clouds) {
      const h = c.seed % 1; if (h > 0.45 || c.lift < 0.3) continue; const X = c.x + dx, Z = c.z + dz, away = Math.hypot(X - cam.x, Z - cam.z); if (away > 1900) continue; const n = 3 + Math.floor(h * 9), low = Math.max(0, ground(X, Z)) + 130, all = c.base - 60 - low; if (all < 150) continue;
      for (let i = 0; i < n && f.n < MAX; i++) {
        // Up in circles; those that have reached the cloud glide off, and others begin below.
        const a = hash2(Math.floor(c.seed * 97), i, 401), b = hash2(Math.floor(c.seed * 97), i, 402), q = t / CLIMB + a * 0.45 + i * 0.07, u = q - Math.floor(q), r = 38 + 34 * b, v = 10.5, turn = h > 0.22 ? 1 : -1, w = (v / r) * turn, p = t * w + a * 6.28, ox = 26 * Math.sin(t * 0.011 + a * 9), oz = 26 * Math.cos(t * 0.013 + b * 9), y = low + u * all;
        const x = X + ox + r * Math.sin(p), z = Z + oz - r * Math.cos(p), d = Math.hypot(x - cam.x, y - cam.y, z - cam.z), k = f.n++, o = k * 4;
        // Larger than life far away, or nobody would find them on a small screen.
        pose(f.m, k, x, y, z, p + (turn * Math.PI) / 2, 0.05, turn * Math.atan((v * v) / (9.81 * r)), smooth(0, 0.04, u) * smooth(1, 0.95, u) * c.lift * clamp((d / 100) ** 0.85, 1, 4.5));
        const beat = smooth(0.985, 1, Math.sin(t * 0.21 + a * 40)) * Math.sin(t * 9 + b * 6); f.a[o] = arm + 0.4 * beat + 0.02 * Math.sin(t * 1.7 + a * 50); f.a[o + 1] = hand + 0.25 * beat; f.a[o + 2] = 0.02; f.a[o + 3] = 0; f.b[o] = 0; f.b[o + 1] = 0; f.b[o + 2] = 0; f.b[o + 3] = clamp(0.35 + 0.3 * b, 0, 0.7);
      }
    }
    f.flush();
  }
}
