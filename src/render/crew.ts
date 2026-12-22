import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import { clamp, lerp } from '../sim/math.ts';

const LIMBS = 12;
const SKIN = 0xc98f6b, up = new THREE.Vector3(0, 1, 0);
type P = [number, number, number];

/** Jointed sailors drawn as instanced capsules, posed from hull geometry each frame. */
export class Crew {
  readonly limbs: THREE.InstancedMesh;
  readonly heads: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4(); private readonly q = new THREE.Quaternion();
  private readonly a = new THREE.Vector3(); private readonly b = new THREE.Vector3(); private readonly s = new THREE.Vector3();
  private readonly n: number;
  private readonly side: Float32Array;

  constructor(n: number, accent: number, dinghy: boolean) {
    this.n = n; this.side = new Float32Array(n);
    const g = new THREE.CapsuleGeometry(1, 1, 3, 8); // unit radius; scaled per limb
    this.limbs = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.85 }), n * LIMBS);
    this.heads = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 10), new THREE.MeshStandardMaterial({ roughness: 0.7 }), n * 2);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const legs = dinghy ? 0x1b1e24 : [0x24303f, 0x8c2f28, 0x2b2f36][i % 3];
      const cols = [accent, accent, dinghy ? 0x1b1e24 : 0xe9e6dc, legs, legs, legs, legs, dinghy ? 0x22262e : 0x2a3b52, SKIN, dinghy ? 0x22262e : 0x2a3b52, SKIN, SKIN];
      cols.forEach((k, j) => this.limbs.setColorAt(i * LIMBS + j, c.setHex(k)));
      this.heads.setColorAt(i * 2, c.setHex(SKIN));
      this.heads.setColorAt(i * 2 + 1, c.setHex([0xf2f2ee, 0x1d3557, accent][i % 3]));
    }
    for (const k of [this.limbs, this.heads]) { k.castShadow = true; k.frustumCulled = false; }
  }
  private limb(i: number, A: P, B: P, r: number, r2 = r) {
    this.a.set(...A); this.b.set(...B);
    const d = this.b.clone().sub(this.a), L = Math.max(0.02, d.length());
    this.q.setFromUnitVectors(up, d.multiplyScalar(1 / L));
    this.m.compose(this.a.add(this.b).multiplyScalar(0.5), this.q, this.s.set(r, L / 2.2, r2));
    this.limbs.setMatrixAt(i, this.m);
  }
  /** Build a body from joints; `lean` tilts the torso outboard. */
  private body(i: number, hip: P, chest: P, head: P, knee: P, foot: P, hand: P, fx: number, fz: number) {
    const o = i * LIMBS, w = 0.13, sx = fz * w, sz = -fx * w; // across the shoulders
    const S = (p: P, k: number): P => [p[0] + sx * k, p[1], p[2] + sz * k];
    this.limb(o, hip, chest, 0.155, 0.125);
    this.limb(o + 1, S(chest, 1.1), S(chest, -1.1), 0.095);
    this.limb(o + 2, S(hip, 0.6), S(hip, -0.6), 0.115);
    for (const [k, j] of [[1, 0], [-1, 1]] as const) {
      this.limb(o + 3 + j, S(hip, 0.75 * k), S(knee, 0.8 * k), 0.078);
      this.limb(o + 5 + j, S(knee, 0.8 * k), S(foot, 0.7 * k), 0.058);
      const sh = S(chest, 1.45 * k), el: P = [lerp(sh[0], hand[0], 0.5) + sx * 0.6 * k, lerp(sh[1], hand[1], 0.5) - 0.12, lerp(sh[2], hand[2], 0.5) + sz * 0.6 * k];
      this.limb(o + 7 + j * 2, sh, el, 0.05);
      this.limb(o + 8 + j * 2, el, S(hand, 0.3 * k), 0.042);
    }
    this.limb(o + 11, chest, head, 0.06);
    this.m.compose(this.a.set(...head), this.q.identity(), this.s.set(0.105, 0.125, 0.105)); this.heads.setMatrixAt(i * 2, this.m);
    this.m.compose(this.a.set(head[0], head[1] + 0.045, head[2]), this.q, this.s.set(0.118, 0.1, 0.118)); this.heads.setMatrixAt(i * 2 + 1, this.m);
  }

  pose(b: BoatSim, t: number, dt: number) {
    const s = b.spec, sh = b.d.shape, L = s.hull.loa, small = s.board.type === 'daggerboard';
    for (let i = 0; i < this.n; i++) {
      const x = (small ? b.crewX + (s.crew.n > 1 ? (i ? 0.45 : -0.35) : 0) : s.crew.x + (i - (this.n - 1) / 2) * 0.62), st = clamp(x / L + 0.5, 0.05, 0.9);
      const deck = sh.sheer(st), half = s.wingBeam ? s.wingBeam / 2 : sh.half(st);
      if (b.crewWet) {
        const bd = s.board, prone = 1 - b.climb, side = b.heel >= 0 ? 1 : -1, y = bd.yTop - bd.span * 0.6 * (1 - b.board);
        const bob = Math.sin(t * 2 + i) * 0.05;
        // Swim to the board, then stand on it holding the gunwale.
        const px = bd.x + (i ? 0.5 : 0) + prone * 0.3, foot: P = [px, y - prone * 0.8, side * (-0.05 + prone * 0.8)];
        const out: P = [px, y, side * (-0.9 + prone * 1.5) + bob];
        this.body(i, [px, y - 0.05, side * -0.75 * (1 - prone) + side * prone * 0.7], out, [px, y - 0.12, out[2] - side * 0.35], [px, y - 0.2, side * -0.4], foot, [px, 0.05, side * -0.45 * (1 - prone) + side * prone * 0.3], 0, side);
        continue;
      }
      const helm = !small && i === 0;
      let h = b.hike;
      if (!small) h = Math.abs(h) < 0.3 ? Math.sign(h || 1) * 0.3 : h;
      const tgt = helm ? Math.sign(h) * 0.35 : h;
      this.side[i] += (tgt - this.side[i]) * Math.min(1, dt * 5);
      const v = this.side[i], sg = v >= 0 ? 1 : -1, a = Math.abs(v);
      if (helm) {
        const hx = s.rudder.x + (s.hull.loa > 9 ? 1.9 : 1.1), y = sh.sheer(clamp(hx / L + 0.5, 0, 1)) + (L > 9 ? -0.42 : -0.3), z = L > 15 ? sg * 1.15 : sg * 0.25 * L * 0.12;
        this.body(i, [hx, y + 0.86, z], [hx + 0.05, y + 1.36, z], [hx + 0.07, y + 1.63, z], [hx + 0.08, y + 0.45, z], [hx, y + 0.04, z], [hx + 0.42, y + 1.02, z], 1, 0);
      } else if (s.crew.trapeze && a > 0.62) {
        // On the wire: feet on the rack, body near horizontal.
        const k = clamp((a - 0.62) / 0.38, 0, 1), an = lerp(0.9, 0.16, k), c = Math.cos(an), sn = Math.sin(an), y = deck + 0.12, z = half * sg;
        const at = (r: number, dy = 0): P => [x, y + r * sn + dy, z + r * c * sg];
        this.body(i, at(0.92), at(1.42, 0.04), at(1.7, 0.09), at(0.47, 0.05), at(0.03), [x + 0.05, y + 0.95 * sn + 0.35, z + 0.75 * sg], 0, -sg);
      } else {
        // Seated on the side deck; hikes out flat as load comes on.
        const reach = small ? clamp((a - 0.45) / 0.55, 0, 1) : clamp((a - 0.5) * 1.1, 0, 0.45);
        const z = sg * half * lerp(0.15, small ? 1.04 : 0.93, clamp(a * 1.6, 0, 1)), an = lerp(1.45, 0.42, reach), y = deck + 0.12;
        const c = Math.cos(an) * sg, sn = Math.sin(an);
        const hip: P = [x, y, z + sg * 0.1 * reach], chest: P = [x + 0.02, y + 0.5 * sn, hip[2] + 0.5 * c], head: P = [x + 0.03, y + 0.78 * sn + 0.03, hip[2] + 0.74 * c];
        const dir = small ? -1 : L > 6 ? (i % 2 ? 1 : 1) : -1;
        const knee: P = [x, y + 0.02 + (1 - reach) * 0.1, hip[2] + sg * 0.42 * dir], foot: P = [x, small ? deck - 0.18 : deck - 0.35, hip[2] + sg * (small ? -0.72 : 0.44)];
        this.body(i, hip, chest, head, knee, foot, [x + (small ? -0.1 : 0.12), y + 0.25, hip[2] - sg * 0.18], 0, -sg);
      }
    }
    this.limbs.instanceMatrix.needsUpdate = true; this.heads.instanceMatrix.needsUpdate = true;
  }
}
