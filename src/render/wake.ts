import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import type { Motor } from '../sim/planing.ts';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { piercings } from './foilers.ts';

const MAX = 900, LIFE = 22, SHADE = 8;
/** Planing hulls: where the churned water starts and how wide, how far out the chines are, from where to where they are wet, and how strong it all is. */
interface Track { aft: number; w: number; side: number; from: number; r: number; k: number }
const RIB: Track = { aft: -3.5, w: 1, side: 0.92, from: -2.6, r: 1, k: 1 }, SKI: Track = { aft: -1.75, w: 0.62, side: 0.52, from: -1.4, r: 0.62, k: 0.9 };
/**
 * Foam and disturbed water, splatted into a small top-down texture around the player
 * that the ocean shader reads. Kept by rest position: foam swings with the water it lies on. R = foam, G = calm/churn, B = shade under a hull in the air.
 */
export class Wake {
  readonly rt: THREE.WebGLRenderTarget;
  /** Window size in metres. */
  size = 180;
  readonly origin = new THREE.Vector2();
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(-90, 90, 90, -90, 0, 10);
  private readonly mesh: THREE.InstancedMesh;
  private readonly attr: THREE.InstancedBufferAttribute;
  private readonly p = Array.from({ length: MAX }, () => ({ x: 0, z: 0, vx: 0, vz: 0, age: 99, life: 1, r: 1, a: 0, grow: 1, len: 0, ang: 0 }));
  private next = 0;
  private readonly acc = new Map<string, number>();
  private readonly m = new THREE.Matrix4();

  constructor(px: number) {
    this.rt = new THREE.WebGLRenderTarget(px, px, { depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
    const g = new THREE.PlaneGeometry(2, 2);
    this.attr = new THREE.InstancedBufferAttribute(new Float32Array((MAX + SHADE) * 3), 3);
    g.setAttribute('aA', this.attr);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: `attribute vec3 aA; varying vec2 vP; varying vec3 vA; void main(){ vP = position.xy; vA = aA; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec2 vP; varying vec3 vA; void main(){ float d = 1.0 - dot(vP, vP); if (d <= 0.0) discard; gl_FragColor = vec4(d * vA.x, d * vA.y, smoothstep(0.0, 0.7, d) * vA.z, 1.0); }`,
    });
    this.mesh = new THREE.InstancedMesh(g, mat, MAX + SHADE);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    // Texture u = +x, v = +z.
    this.cam.up.set(0, 0, 1);
  }

  private emit(x: number, z: number, vx: number, vz: number, r: number, a: number, life: number, grow: number, len = 0, ang = 0) {
    const q = this.p[this.next]; this.next = (this.next + 1) % MAX;
    q.x = x; q.z = z; q.vx = vx; q.vz = vz; q.r = r; q.a = a; q.age = 0; q.life = life; q.grow = grow; q.len = len; q.ang = ang;
  }

  track(b: BoatSim, dt: number) {
    const v = Math.abs(b.stw), L = b.spec.hull.loa, B = b.spec.hull.beam;
    if (v < 0.35 || Math.hypot(b.x - this.origin.x, b.z - this.origin.y) > this.size) return;
    if (b.spec.square) { this.ship(b, v, dt); return; }
    if (b.engine) { if (b.spec.id === 'yacht80') this.yacht(b, b.engine, v, dt); else this.motor(b, b.engine, v, dt, b.spec.id === 'jetski' ? SKI : RIB); return; }
    const fly = b.spec.flight ? b.foiling : 0;
    if (b.spec.flight) this.foils(b, v, dt, fly);
    // A hull in the air leaves the water alone.
    if (fly > 0.85) return;
    const step = Math.max(0.35, L * 0.075) * (1 + fly);
    let a = (this.acc.get(b.id) ?? 0) + v * dt;
    const X = b.x + b.shX, Z = b.z + b.shZ, fx = b.R[0], fz = b.R[6], fr = v / Math.sqrt(9.81 * b.spec.hull.lwl);
    const e = smooth(0.12, 0.7, fr) * (1 - fly);
    while (a > step) {
      a -= step;
      const j = () => (Math.random() - 0.5) * B * 0.3;
      // Turbulent track from the transom, or from where a long counter leaves the water.
      const aft = b.spec.hull.grow ? b.spec.hull.lwl * 0.57 : L * 0.5;
      this.emit(X - fx * aft + j(), Z - fz * aft + j(), 0, 0, B * (0.3 + 0.2 * e), 0.22 + 0.5 * e, LIFE * (0.28 + 0.4 * e), 0.05 * B + 0.04);
      // Diverging bow wave on each side.
      for (const s of [-1, 1]) {
        const lee = s === Math.sign(b.heel) ? 1 + Math.min(0.5, Math.abs(b.heel)) : 0.85;
        const w = 0.24 * v * (1 - 0.35 * smooth(0.5, 1.2, fr));
        this.emit(X + fx * L * 0.3 - fz * s * B * 0.3, Z + fz * L * 0.3 + fx * s * B * 0.3, -fz * s * w, fx * s * w, 0.1 * B + 0.12, clamp(0.08 + 0.52 * e, 0, 0.7) * lee, 1.4 + 2.2 * e, 0.16);
      }
    }
    this.acc.set(b.id, a);
  }
  /** A heavy ship: she pushes a roll of foam along from the stem, drags a thin veil down her side and leaves a wide, slick road. */
  private ship(b: BoatSim, v: number, dt: number) {
    const L = b.spec.hull.loa, B = b.spec.hull.beam, fx = b.R[0], fz = b.R[6], ang = Math.atan2(fz, fx), e = smooth(1.2, 7.5, v), big = b.stw > 0, at = (x: number, z: number): [number, number] => [b.x + b.shX + fx * x - fz * z, b.z + b.shZ + fz * x + fx * z], rnd = Math.random;
    let a = (this.acc.get(b.id) ?? 0) + v * dt; const step = 2.2;
    while (a > step) {
      a -= step;
      for (let i = 0; i < 2; i++) this.emit(...at(-L * 0.455 - rnd() * 3, (rnd() - 0.5) * B * 0.55), 0, 0, B * (0.11 + 0.1 * rnd()), (0.3 + 0.5 * e) * (0.6 + 0.8 * rnd()), 16 + 20 * e, 0.17, 1.5 + rnd() * 3, ang);
      if (big) for (const s of [-1, 1]) {
        const lee = s === Math.sign(b.heel) ? 1.15 : 0.85, w = 0.2 * v, p = 0.35 + 0.65 * rnd();
        this.emit(...at(L * 0.425, s * 0.7), fx * v * 0.22 - fz * s * w, fz * v * 0.22 + fx * s * w, 0.9 + 0.7 * e, clamp(0.45 + 0.95 * e, 0, 1.2) * lee * p, 3 + 5 * e, 0.25, 1.6, ang + s * 0.35);
        this.emit(...at(L * (0.3 - 0.62 * rnd()), s * (B * 0.5 + 0.7 * rnd())), 0, 0, 0.8 + 0.5 * rnd(), (0.4 + 0.75 * e) * lee * rnd(), 3 + 4 * e, 0.07, 1.4 + 2 * rnd(), ang);
      }
    }
    this.acc.set(b.id, a);
  }
  /** Engine and planing hull: churned water down the middle, clean edges where the chines let go, and the flat waves that run off to both sides. */
  private motor(b: BoatSim, E: Motor, v: number, dt: number, T: Track) {
    const n = Math.hypot(b.vx, b.vz) || 1, dx = b.vx / n, dz = b.vz / n, ang = Math.atan2(dz, dx), step = Math.max(0.45, v * 0.075), p = E.plane, hump = smooth(1.6, 3.6, v) * (1 - 0.55 * p), push = Math.abs(E.lever) > 0.05 ? Math.min(1, 0.25 + E.revs) : 0, wet = Math.min(1, b.sub * 5);
    const at = (x: number, z: number): [number, number] => [b.x + b.shX + b.R[0] * x + b.R[2] * z, b.z + b.shZ + b.R[6] * x + b.R[8] * z], rnd = Math.random; let a = (this.acc.get(b.id) ?? 0) + v * dt;
    while (a > step) {
      a -= step; const len = step * 0.85 + 0.15;
      this.emit(...at(T.aft, (rnd() - 0.5) * 0.35 * T.w), 0, 0, (0.42 + 0.3 * hump + 0.12 * rnd()) * T.w, (0.2 + 0.75 * push) * wet * T.k, 5 + 9 * Math.max(hump, p), 0.1, len, ang);
      for (const s of [-1, 1]) {
        const lee = s === Math.sign(b.heel) ? 1 + Math.min(0.6, 1.6 * Math.abs(b.heel)) : 1 - 0.5 * Math.min(1, 1.6 * Math.abs(b.heel)), e = Math.max(0.25 * hump, p), w = 0.13 * v * (1 - 0.35 * p);
        this.emit(...at(lerp(T.from, E.front - 1.1 * T.r, 0.35 + 0.6 * rnd()), s * T.side), -dz * s * w * 0.35, dx * s * w * 0.35, (0.2 + 0.1 * rnd()) * T.r, (0.3 + 0.5 * e) * lee * wet * T.k, 2 + 3 * e, 0.14, len, ang + s * 0.06);
        this.emit(...at(E.front - 0.4 * T.r, s * (T.side + 0.03)), -dz * s * w, dx * s * w, (0.16 + 0.22 * hump) * T.r, (0.14 + 0.4 * hump + 0.2 * p) * lee * wet, 1.6 + 3.4 * Math.max(hump, p), 0.2, len, ang + s * 0.22);
      }
    }
    this.acc.set(b.id, a);
  }
  /** The motor yacht: a broad white road with two boiling lanes from the shafts, a hard edge along each chine, and a hollow bow wave that rolls out flat. */
  private yacht(b: BoatSim, E: Motor, v: number, dt: number) {
    const n = Math.hypot(b.vx, b.vz) || 1, dx = b.vx / n, dz = b.vz / n, ang = Math.atan2(dz, dx), step = Math.max(1.1, v * 0.11), p = E.plane, hump = smooth(3.2, 7.5, v) * (1 - 0.35 * p), push = Math.abs(E.lever) > 0.05 ? Math.min(1, 0.3 + E.revs) : 0, e = Math.max(hump, p), ahead = b.stw > 0, L = b.spec.hull.loa, rnd = Math.random;
    const at = (x: number, z: number): [number, number] => [b.x + b.shX + b.R[0] * x + b.R[2] * z, b.z + b.shZ + b.R[6] * x + b.R[8] * z], half = (x: number) => b.d.shape.half(clamp(x / L + 0.5, 0.05, 0.97)), front = clamp(E.front, 0, 9.5); let a = (this.acc.get(b.id) ?? 0) + v * dt;
    while (a > step) {
      a -= step; const len = step * 0.8 + 0.4;
      for (const s of [-1, 1]) this.emit(...at(-12.4 - rnd() * 1.5, s * (1.15 + 0.5 * (rnd() - 0.5))), 0, 0, 0.85 + 0.5 * hump + 0.4 * rnd(), (0.18 + 0.72 * push) * (0.7 + 0.5 * rnd()), 7 + 14 * e, 0.13, len, ang);
      this.emit(...at(-12.6, (rnd() - 0.5) * 3.4), 0, 0, 1.3 + 0.8 * rnd(), (0.12 + 0.42 * e) * (0.5 + 0.7 * rnd()), 9 + 13 * e, 0.12, len, ang); if (!ahead) continue;
      for (const s of [-1, 1]) {
        const lee = s === Math.sign(b.heel) ? 1 + Math.min(0.5, 2 * Math.abs(b.heel)) : 1 - 0.4 * Math.min(1, 2 * Math.abs(b.heel)), w = 0.12 * v * (1 - 0.3 * p), x = lerp(-11.5, front - 1, rnd());
        this.emit(...at(x, s * (half(x) + 0.25)), -dz * s * w * 0.3, dx * s * w * 0.3, 0.42 + 0.3 * rnd(), (0.22 + 0.55 * e) * lee, 2.5 + 3 * e, 0.2, len, ang + s * 0.05);
        this.emit(...at(front - 0.8, s * (half(front - 0.8) * 0.9 + 0.3)), -dz * s * w, dx * s * w, 0.45 + 0.55 * hump, (0.12 + 0.62 * e) * lee * (0.6 + 0.6 * rnd()), 2.5 + 5 * e, 0.27, len, ang + s * 0.2);
        this.emit(...at(-12, s * (2.7 + 0.3 * rnd())), -dz * s * w * 0.45, dx * s * w * 0.45, 0.5 + 0.35 * rnd(), (0.1 + 0.5 * e) * lee, 5 + 7 * e, 0.16, len, ang + s * 0.08);
      }
    }
    this.acc.set(b.id, a);
  }
  /** Thin lines where struts cut the surface, drawn as streaks along the track so that speed does not break them into dots. */
  private foils(b: BoatSim, v: number, dt: number, fly: number) {
    const key = `${b.id}f`, step = Math.max(0.8, v * 0.13); let a = (this.acc.get(key) ?? 0) + v * dt;
    if (a > step && fly > 0.15 && v > 2) {
      const n = Math.hypot(b.vx, b.vz) || 1, dx = b.vx / n, dz = b.vz / n, ang = Math.atan2(dz, dx), fast = smooth(3, 12, v);
      piercings(b, (px, pz, depth, size) => {
        const x = px + b.shX, z = pz + b.shZ;
        const len = a * 0.75, w = 0.2 + size * 0.42, shallow = 1 - smooth(0.4, 1.6, depth);
        this.emit(x - dx * len, z - dz * len, 0, 0, w, (0.2 + 0.4 * Math.min(1, size * 1.6) + 0.12 * fast + 0.1 * shallow) * fly, 2.4 + 2.4 * fast, 0.07 + size * 0.12, len, ang);
        // Two faint shoulders spread out behind.
        for (const s of [-1, 1]) this.emit(x - dx * len, z - dz * len, -dz * s * (0.35 + 0.05 * v), dx * s * (0.35 + 0.05 * v), w * 0.6, 0.2 * fly, 1.5, 0.1, len, ang);
      });
      a = 0;
    }
    this.acc.set(key, Math.min(a, step * 2));
  }
  private readonly shades: { x: number; z: number; l: number; w: number; ang: number; a: number }[] = [];
  /** Shadow of a flying hull on the water, thrown down-sun by its height. */
  shade(b: BoatSim, sun: THREE.Vector3, light: number) {
    if (!b.spec.flight || b.foiling < 0.05 || this.shades.length >= SHADE) return;
    const h = Math.max(0, b.y - b.cg0y - b.waterY), k = h / Math.max(0.25, sun.y), H = b.spec.hull;
    this.shades.push({ x: b.x + b.shX - sun.x * k, z: b.z + b.shZ - sun.z * k, l: H.loa * 0.52, w: H.beam * 0.5 + 0.12, ang: Math.atan2(b.R[6], b.R[0]), a: b.foiling * light });
  }
  /** Track of a motor vessel without a hull model. */
  stern(id: string, x: number, z: number, h: number, L: number, B: number, v: number, dt: number) {
    if (v < 0.4 || Math.hypot(x - this.origin.x, z - this.origin.y) > this.size) return; const step = Math.max(0.5, L * 0.06), fx = Math.sin(h), fz = -Math.cos(h), e = smooth(0.8, 4.5, v); let a = (this.acc.get(id) ?? 0) + v * dt;
    while (a > step) { a -= step; const j = (Math.random() - 0.5) * B * 0.3; this.emit(x - fx * L * 0.5 - fz * j, z - fz * L * 0.5 + fx * j, 0, 0, B * 0.36, 0.3 + 0.45 * e, LIFE * (0.3 + 0.35 * e), 0.05 * B + 0.04); for (const s of [-1, 1]) this.emit(x + fx * L * 0.4 - fz * s * B * 0.36, z + fz * L * 0.4 + fx * s * B * 0.36, -fz * s * 0.22 * v, fx * s * 0.22 * v, 0.1 * B + 0.12, 0.1 + 0.45 * e, 1.6 + 2 * e, 0.16); } this.acc.set(id, a);
  }
  splash(x: number, z: number, r: number) { for (let i = 0; i < 10; i++) { const a = Math.random() * 6.28; this.emit(x + Math.cos(a) * r * 0.4, z + Math.sin(a) * r * 0.4, Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, r * 0.35, 0.95, 4, r * 0.15); } }

  private streak(n: number, x: number, z: number, l: number, w: number, ang: number) {
    const c = Math.cos(ang), s = Math.sin(ang); this.m.set(c * l, -s * w, 0, x - this.origin.x, s * l, c * w, 0, z - this.origin.y, 0, 0, 1, 0, 0, 0, 0, 1); this.mesh.setMatrixAt(n, this.m);
  }
  render(renderer: THREE.WebGLRenderer, dt: number, x: number, z: number) {
    const tx = this.size / this.rt.width;
    this.origin.set(Math.round(x / tx) * tx, Math.round(z / tx) * tx);
    let n = 0;
    for (const q of this.p) {
      q.age += dt;
      if (q.age > q.life) continue;
      q.x += q.vx * dt; q.z += q.vz * dt;
      const drag = Math.exp(-dt * 0.35); q.vx *= drag; q.vz *= drag;
      const r = q.r + q.grow * q.age, f = 1 - q.age / q.life;
      if (q.len) this.streak(n, q.x, q.z, r + q.len, r, q.ang); else { this.m.makeScale(r, r, 1).setPosition(q.x - this.origin.x, q.z - this.origin.y, 0); this.mesh.setMatrixAt(n, this.m); }
      this.attr.setXYZ(n, q.a * f * f, f * 0.6, 0);
      n++;
    }
    for (const q of this.shades) { this.streak(n, q.x, q.z, q.l, q.w, q.ang); this.attr.setXYZ(n++, 0, 0, q.a); }
    this.shades.length = 0;
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true; this.attr.needsUpdate = true;
    const h = this.size / 2, c = this.cam;
    c.left = -h; c.right = h; c.top = h; c.bottom = -h; c.position.set(0, 0, 5); c.up.set(0, 1, 0); c.lookAt(0, 0, 0); c.updateProjectionMatrix();
    const old = renderer.getRenderTarget(), auto = renderer.autoClear;
    const cc = new THREE.Color(); renderer.getClearColor(cc); const ca = renderer.getClearAlpha();
    renderer.setRenderTarget(this.rt); renderer.autoClear = true; renderer.setClearColor(0, 1); renderer.clear();
    renderer.render(this.scene, c);
    renderer.setRenderTarget(old); renderer.autoClear = auto; renderer.setClearColor(cc, ca);
  }
  clear() { for (const q of this.p) q.age = 99; }
}
