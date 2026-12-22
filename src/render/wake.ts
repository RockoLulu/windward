import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import { clamp, smooth } from '../sim/math.ts';

const MAX = 900, LIFE = 22;
/**
 * Foam and disturbed water, splatted into a small top-down texture around the player
 * that the ocean shader reads. R = foam, G = calm/churn.
 */
export class Wake {
  readonly rt: THREE.WebGLRenderTarget;
  /** Window size in metres. */
  readonly size = 180;
  readonly origin = new THREE.Vector2();
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(-90, 90, 90, -90, 0, 10);
  private readonly mesh: THREE.InstancedMesh;
  private readonly attr: THREE.InstancedBufferAttribute;
  private readonly p = Array.from({ length: MAX }, () => ({ x: 0, z: 0, vx: 0, vz: 0, age: 99, life: 1, r: 1, a: 0, grow: 1 }));
  private next = 0;
  private readonly acc = new Map<string, number>();
  private readonly m = new THREE.Matrix4();

  constructor(px: number) {
    this.rt = new THREE.WebGLRenderTarget(px, px, { depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
    const g = new THREE.PlaneGeometry(2, 2);
    this.attr = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2);
    g.setAttribute('aA', this.attr);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: `attribute vec2 aA; varying vec2 vP; varying vec2 vA; void main(){ vP = position.xy; vA = aA; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec2 vP; varying vec2 vA; void main(){ float d = 1.0 - dot(vP, vP); if (d <= 0.0) discard; gl_FragColor = vec4(d * vA.x, d * vA.y, 0.0, 1.0); }`,
    });
    this.mesh = new THREE.InstancedMesh(g, mat, MAX);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    // Texture u = +x, v = +z.
    this.cam.up.set(0, 0, 1);
  }

  private emit(x: number, z: number, vx: number, vz: number, r: number, a: number, life: number, grow: number) {
    const q = this.p[this.next]; this.next = (this.next + 1) % MAX;
    q.x = x; q.z = z; q.vx = vx; q.vz = vz; q.r = r; q.a = a; q.age = 0; q.life = life; q.grow = grow;
  }

  track(b: BoatSim, dt: number) {
    const v = Math.abs(b.stw), L = b.spec.hull.loa, B = b.spec.hull.beam;
    if (v < 0.35 || Math.hypot(b.x - this.origin.x, b.z - this.origin.y) > this.size) return;
    const step = Math.max(0.35, L * 0.075);
    let a = (this.acc.get(b.id) ?? 0) + v * dt;
    const fx = b.R[0], fz = b.R[6], fr = v / Math.sqrt(9.81 * b.spec.hull.lwl);
    const e = smooth(0.12, 0.7, fr);
    while (a > step) {
      a -= step;
      const j = () => (Math.random() - 0.5) * B * 0.3;
      // Turbulent track from the transom.
      this.emit(b.x - fx * L * 0.5 + j(), b.z - fz * L * 0.5 + j(), 0, 0, B * (0.3 + 0.2 * e), 0.22 + 0.5 * e, LIFE * (0.28 + 0.4 * e), 0.05 * B + 0.04);
      // Diverging bow wave on each side.
      for (const s of [-1, 1]) {
        const lee = s === Math.sign(b.heel) ? 1 + Math.min(0.5, Math.abs(b.heel)) : 0.85;
        const w = 0.24 * v * (1 - 0.35 * smooth(0.5, 1.2, fr));
        this.emit(b.x + fx * L * 0.3 - fz * s * B * 0.3, b.z + fz * L * 0.3 + fx * s * B * 0.3, -fz * s * w, fx * s * w, 0.1 * B + 0.12, clamp(0.08 + 0.52 * e, 0, 0.7) * lee, 1.4 + 2.2 * e, 0.16);
      }
    }
    this.acc.set(b.id, a);
  }
  splash(x: number, z: number, r: number) { for (let i = 0; i < 10; i++) { const a = Math.random() * 6.28; this.emit(x + Math.cos(a) * r * 0.4, z + Math.sin(a) * r * 0.4, Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, r * 0.35, 0.95, 4, r * 0.15); } }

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
      this.m.makeScale(r, r, 1).setPosition(q.x - this.origin.x, q.z - this.origin.y, 0);
      this.mesh.setMatrixAt(n, this.m);
      this.attr.setXY(n, q.a * f * f, f * 0.6);
      n++;
    }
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
