import * as THREE from 'three';
import type { BoatSim, SailState } from '../sim/boat.ts';
import { tales, type Tales } from '../sim/aero.ts';
import { DEG, clamp, lerp, wrap } from '../sim/math.ts';
import { V, tube } from './boatParts.ts';
import { quality } from './assets.ts';
import { bake, type Part } from './foilers.ts';

/** What tells a sailor where the wind is: wool on the sails, ribbons on the leech and a vane at the masthead. */

/** A sail the wool can be stuck to. `side` is -1 for the port face, 1 for starboard; `n` points away from that face. */
export interface Cloth { at(u: number, v: number, side: number, p: THREE.Vector3, n: THREE.Vector3): void }
export interface Dressed { sail: number; cloth: Cloth; /** heights of the pairs behind the luff */ luff: number[]; /** heights of the ribbons on the leech */ leech: number[]; /** where the pairs sit along the chord */ u?: number; /** light cloth lets the wool on the far side show through */ thin?: boolean; /** dark cloth takes paler wool */ dark?: boolean }

let woolMat: THREE.MeshStandardMaterial | null = null, vaneMat: THREE.MeshStandardMaterial | null = null;
const wool = () => woolMat ??= new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.9, side: THREE.DoubleSide });
const vane = () => vaneMat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide });
const PORT = new THREE.Color(0xe8202a), STARBOARD = new THREE.Color(0x0a9a4a), LEECH = new THREE.Color(0xff5a14), LIGHT = [new THREE.Color(0xff7a6a), new THREE.Color(0x6af09a)];

interface Strip { d: Dressed; v: number; /** face of the sail, 0 on the leech */ side: number; ph: number; thru: boolean }
const N = 7;

export class WindSigns {
  readonly mesh: THREE.Mesh; readonly vane = new THREE.Group();
  private readonly arrow = new THREE.Group(); private readonly strips: Strip[] = []; private readonly pos: Float32Array; private readonly nor: Float32Array; private readonly geo = new THREE.BufferGeometry();
  private readonly len: number; private readonly wid: number; private readonly size: number; private angle = 0; private spin = 0; private fresh = true;
  private readonly p = V(0, 0, 0); private readonly q = V(0, 0, 0); private readonly n = V(0, 0, 0); private readonly m = V(0, 0, 0); private readonly d = V(0, 0, 0); private readonly w = V(0, 0, 0); private readonly flow = V(0, 0, 0); private readonly down = V(0, 0, 0); private readonly o: Tales = { windward: 0, leeward: 0, leech: 0 };

  /** `top` is the masthead, where the vane stands. */
  constructor(root: THREE.Object3D, loa: number, top: THREE.Vector3, sails: Dressed[]) {
    this.len = 0.24 + 0.026 * loa; this.wid = 0.02 + 0.0017 * loa; this.size = 0.4 + 0.02 * loa;
    for (const d of sails) {
      for (const v of d.luff) for (const side of [-1, 1]) for (const thru of d.thin ? [false, true] : [false]) this.strips.push({ d, v, side, ph: v * 17 + side, thru });
      for (const v of d.leech) this.strips.push({ d, v, side: 0, ph: v * 23, thru: false });
    }
    const n = this.strips.length * N * 2, col = new Float32Array(n * 4), idx: number[] = []; this.pos = new Float32Array(n * 3); this.nor = new Float32Array(n * 3);
    this.strips.forEach((s, i) => {
      const c = s.side ? (s.d.dark ? LIGHT[s.side < 0 ? 0 : 1] : s.side < 0 ? PORT : STARBOARD) : LEECH, k = s.thru ? 0.35 : 1;
      for (let j = 0; j < N * 2; j++) col.set([c.r * k, c.g * k, c.b * k, s.thru ? 0.42 : 1], (i * N * 2 + j) * 4);
      for (let j = 0; j < N - 1; j++) { const a = (i * N + j) * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    });
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); this.geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage)); this.geo.setAttribute('color', new THREE.BufferAttribute(col, 4)); this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, wool()); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.userData.common = true; root.add(this.mesh);

    // Vane, one unit long: the arrow points into the wind; the two fixed tabs mark where its tail sits when close-hauled.
    const add = (parts: Part[], to: THREE.Object3D) => { const m = new THREE.Mesh(bake(parts), vane()); m.castShadow = quality.high; m.userData.common = true; to.add(m); };
    const black = 0x14171a, red = 0xf0281e, flat = (pts: number[][]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3)); g.computeVertexNormals(); return g; }, fixed: Part[] = [{ g: tube(V(0, -0.05, 0), V(0, 0.34, 0), 0.016, 0.01, 6), c: black }];
    for (const z of [-1, 1]) { const x = -0.46 * Math.cos(32 * DEG), e = z * 0.46 * Math.sin(32 * DEG); fixed.push({ g: tube(V(0, 0.2, 0), V(x, 0.2, e), 0.009, 0.007, 5), c: black }, { g: new THREE.BoxGeometry(0.1, 0.075, 0.075).translate(x, 0.2, e), c: z < 0 ? 0xe8202a : 0x0a9a4a }); }
    add(fixed, this.vane);
    add([{ g: tube(V(-0.42, 0, 0), V(0.42, 0, 0), 0.014, 0.012, 6), c: black }, { g: new THREE.ConeGeometry(0.062, 0.2, 8).rotateZ(-Math.PI / 2).translate(0.5, 0, 0), c: red },
      { g: flat([[-0.2, 0, 0], [-0.34, 0.13, 0], [-0.56, 0.13, 0], [-0.2, 0, 0], [-0.56, 0.13, 0], [-0.46, 0, 0], [-0.2, 0, 0], [-0.46, 0, 0], [-0.56, -0.1, 0], [-0.2, 0, 0], [-0.56, -0.1, 0], [-0.34, -0.1, 0]]), c: red },
      { g: flat([[-0.24, 0, 0], [-0.56, 0, 0.075], [-0.48, 0, 0], [-0.24, 0, 0], [-0.48, 0, 0], [-0.56, 0, -0.075]]), c: red }], this.arrow);
    this.arrow.position.y = 0.34; this.vane.add(this.arrow); this.vane.position.copy(top); root.add(this.vane);
  }

  /** `dist` to the camera: both grow a little with it, or a phone would show nothing of them. */
  update(b: BoatSim, t: number, dt: number, dist: number, near: boolean) {
    const R = b.R, ax = b.wind.x - b.vx, az = b.wind.z - b.vz, top = this.vane.position;
    this.vane.scale.setScalar(clamp(dist * 0.044, this.size, this.size * 2.8)); this.mesh.visible = near;
    // Air past the masthead, in boat axes; up there the roll of the boat counts too.
    const fx = R[0] * ax + R[6] * az, fz = R[2] * ax + R[8] * az, mz = fz - b.wx * (top.y - b.cg0y), sp = Math.hypot(fx, mz);
    if (sp > 0.3 || this.fresh) {
      const to = Math.atan2(mz, -fx), h = Math.min(dt, 0.05) / 4, w = clamp(2 + sp * 0.9, 2, 11);
      if (this.fresh) { this.angle = to; this.fresh = false; }
      for (let i = 0; i < 4; i++) { this.spin += (wrap(to - this.angle) * w * w - this.spin * 0.9 * w) * h; this.angle += this.spin * h; }
      this.angle = wrap(this.angle);
    }
    this.arrow.rotation.y = this.angle;
    if (!near) return;

    const { p, q, n, m, d, w, flow, down, o, pos, nor } = this, V2 = fx * fx + fz * fz, sag = Math.min(4, 1.6 / (V2 + 0.05)), wd = clamp(dist * 0.0032, this.wid, this.wid * 2.6), ln = this.len * Math.sqrt(wd / this.wid), pace = clamp(Math.sqrt(V2) / 7, 0.35, 1.5);
    flow.set(fx, 0, fz).normalize(); down.set(-R[3], -R[4], -R[5]);
    let i = 0;
    const put = (at: THREE.Vector3, across: THREE.Vector3, face: THREE.Vector3, half: number) => { for (const s of [-1, 1]) { pos[i] = at.x + across.x * half * s; pos[i + 1] = at.y + across.y * half * s; pos[i + 2] = at.z + across.z * half * s; nor[i] = face.x; nor[i + 1] = face.y; nor[i + 2] = face.z; i += 3; } };
    for (const s of this.strips) {
      const S = b.sails[s.d.sail], c = s.d.cloth, lee = Math.sign(S.beta) || 1; this.state(b, S, s.v);
      const tt = t * pace + s.ph;
      if (s.side) {
        // Stuck to the cloth: walk over its surface, turning off course once the flow has gone.
        const u0 = s.d.u ?? 0.16, face = s.thru ? -s.side : s.side, isLee = s.side === lee, bad = isLee ? o.leeward : o.windward;
        c.at(1, s.v, face, p, n); c.at(0, s.v, face, q, m); const ch = Math.max(0.05, p.distanceTo(q)); c.at(u0, Math.min(1, s.v + 0.1), face, p, n); c.at(u0, s.v, face, q, m); const up = Math.max(0.05, p.distanceTo(q) / 0.1), L = Math.min(ln, ch * 0.5), ds = L / (N - 1);
        let u = u0, v = s.v, off = 0.012 + dist * 0.0006;
        for (let k = 0; k < N; k++) {
          const turn = 0.1 * Math.sin(tt * 13 - k * 1.1) + bad * ((isLee ? -0.75 : 0.65) + 0.95 * Math.sin(tt * 5.1 - k * 0.45) + 0.6 * Math.sin(tt * 12.3 - k * 1.1)) - Math.atan(sag) * (1 - 0.4 * bad), cu = Math.cos(turn), cv = Math.sin(turn);
          c.at(clamp(u, 0, 1), clamp(v, 0, 1), face, p, n); p.addScaledVector(n, off);
          // Across the strip, in the plane of the sail.
          c.at(clamp(u + 0.03, 0, 1), clamp(v, 0, 1), face, q, m); c.at(clamp(u - 0.03, 0, 1), clamp(v, 0, 1), face, d, m); d.subVectors(q, d).normalize(); w.crossVectors(n, d).normalize(); if (w.y < 0) w.negate();
          w.multiplyScalar(cu).addScaledVector(d, -cv); put(p, w, n, wd / 2);
          u += (cu * ds) / ch; v += (cv * ds) / up; if (!s.thru) off += ds * (0.05 + bad * 0.3 * (1 + Math.sin(tt * 9 - k)));
        }
      } else {
        // Flies free from the leech: leaves along the cloth, bends into the wind, curls in behind the sail when the flow has let go.
        c.at(1, s.v, lee, p, n); c.at(0.9, s.v, lee, q, m); d.subVectors(p, q).normalize().lerp(flow, 0.35 + 0.5 * S.luff).normalize(); const bad = o.leech, ds = (ln * 1.25) / (N - 1);
        d.addScaledVector(n, bad * 0.9).addScaledVector(down, Math.min(3, sag * 0.8 + bad * 0.35)).normalize(); q.copy(d);
        for (let k = 0; k < N; k++) {
          const wave = (0.22 + 0.55 * bad) * Math.sin(tt * 14 - k * 1.05) * (0.3 + k / N), tw = 0.7 * Math.sin(tt * 4.3 - k * 0.5);
          w.crossVectors(down, q).normalize(); m.copy(down).multiplyScalar(-Math.cos(tw)).addScaledVector(w, Math.sin(tw)); n.crossVectors(q, m).normalize(); m.crossVectors(n, q).normalize(); put(p, m, n, (wd / 2) * lerp(1, 0.8, k / N));
          d.copy(q).addScaledVector(w, wave).addScaledVector(down, 0.35 * wave * Math.sin(tt * 3.1)).normalize(); p.addScaledVector(d, ds);
        }
      }
    }
    this.geo.attributes.position.needsUpdate = this.geo.attributes.normal.needsUpdate = true;
  }
  /** Its shapes; what they are made of is shared by all boats. */
  dispose() { this.geo.dispose(); this.vane.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); }); }
  /** The head twists open, so the wool up there lifts first. */
  private state(b: BoatSim, S: SailState, v: number) {
    const stiff = !!S.spec.stiff, twist = stiff ? 3 + 13 * b.flat + 6 * S.pos : 7 + 9 * b.flat + 6 * S.pos;
    tales((S.alpha / DEG) * (Math.sign(S.beta) || 1) - twist * (v - 0.5) * (stiff ? 0.3 : 0.7), stiff, this.o);
  }
}
