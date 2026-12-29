import { bendView } from './bend.ts';
import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import type { Env } from '../sim/weather.ts';
import { clamp, smooth, wrap } from '../sim/math.ts';
import { HALF_X, HALF_Z } from '../sim/world.ts';
import { CHOP, WAVES } from '../sim/waves.ts';
import type { Spray } from './fx.ts';
import { FOG_GLSL, HAZE_GLSL, PANO_GLSL } from './glsl.ts';
import type { Atmosphere } from './sky.ts';
import type { Wake } from './wake.ts';

export type LifeEvent = { kind: 'gull' | 'tern' | 'eider' | 'eagle' | 'pelican' | 'shearwater' | 'splash' | 'blow' | 'breach'; x: number; y: number; z: number; size: number };
export const rnd = (a = 1, b?: number) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);

const LIGHT = 'uniform vec3 uSunCol, uSunDir, uSkyLight; uniform float uCover;';
/** Fine water hanging in the air: the breath of whales and the smoke of a heavy splash. */
class Mist {
  readonly mesh: THREE.Points; private readonly N = 220; private i = 0; private live = 0;
  private readonly p = new Float32Array(this.N * 3); private readonly a = new Float32Array(this.N * 3); private readonly v = new Float32Array(this.N * 3); private readonly q = new Float32Array(this.N * 4);
  constructor(atm: Atmosphere) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aA', new THREE.BufferAttribute(this.a, 3).setUsage(THREE.DynamicDrawUsage));
    const h = { value: 800 }, size = new THREE.Vector2();
    this.mesh = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { ...atm.u, uH: h }, transparent: true, depthWrite: false,
      vertexShader: 'attribute vec3 aA; uniform float uH; varying vec3 vA, vV; varying float vD; void main(){ vA = aA; vec4 q = modelViewMatrix * vec4(position, 1.0); vD = -q.z; vV = normalize(position - cameraPosition); gl_PointSize = clamp(aA.y * projectionMatrix[1][1] * uH / max(0.5, vD), 0.0, 400.0); ' + bendView('q') + ' gl_Position = projectionMatrix * q; }',
      fragmentShader: `${LIGHT} varying vec3 vA, vV; varying float vD; ${PANO_GLSL} ${FOG_GLSL} ${HAZE_GLSL}
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + vA.z * 40.0) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main(){ vec2 c = gl_PointCoord * 2.0 - 1.0; float d = 1.0 - dot(c, c); if (d <= 0.0 || vA.x <= 0.0) discard; float s = n(c * 1.9 + vA.z * 7.0) * 0.5 + n(c * 4.3) * 0.3 + n(c * 10.0 + 3.0) * 0.2, a = vA.x * smoothstep(0.0, 0.75, d * 1.15 - 1.5 * (1.0 - s) + 0.25);
          float f = pow(max(dot(vV, uSunDir), 0.0), 6.0); vec3 col = 0.85 * uSkyLight + uSunCol * (0.17 + 0.5 * f) * (1.0 - 0.95 * smoothstep(0.55, 1.0, uCover)); gl_FragColor = vec4(mix(col, hazeAt(vV), fogAmount(vD)), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` }));
    this.mesh.onBeforeRender = (r) => { h.value = r.getDrawingBufferSize(size).y; }; this.mesh.frustumCulled = false; this.mesh.renderOrder = 21;
  }
  shift(dx: number, dz: number) { for (let j = 0; j < this.p.length; j += 3) { this.p[j] += dx; this.p[j + 2] += dz; } }
  puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, alpha: number) {
    const i = this.i, j = i * 3; this.i = (i + 1) % this.N; this.p[j] = x; this.p[j + 1] = y; this.p[j + 2] = z; this.v[j] = vx; this.v[j + 1] = vy; this.v[j + 2] = vz;
    this.q[i * 4] = life; this.q[i * 4 + 1] = life; this.q[i * 4 + 2] = alpha; this.q[i * 4 + 3] = size; this.a[j + 2] = Math.random(); this.live = Math.max(this.live, life);
  }
  /** Drops slow down quickly, spread, hang and drift off with the wind. */
  update(dt: number, wx: number, wz: number) {
    this.mesh.visible = this.live > 0; if (this.live <= 0) return; this.live -= dt;
    for (let i = 0; i < this.N; i++) {
      const j = i * 3, k = i * 4; if (this.q[k] <= 0) { this.a[j] = 0; continue; }
      this.q[k] -= dt; const f = Math.max(0, this.q[k] / this.q[k + 1]), d = 1 - Math.exp(-dt * 1.9);
      this.v[j] += (wx * 0.8 - this.v[j]) * d * 0.6; this.v[j + 2] += (wz * 0.8 - this.v[j + 2]) * d * 0.6; this.v[j + 1] += (-0.55 - this.v[j + 1]) * d;
      for (let c = 0; c < 3; c++) this.p[j + c] += this.v[j + c] * dt;
      this.a[j] = this.q[k + 2] * Math.min(1, (1 - f) * 12) * f ** 1.3; this.a[j + 1] = this.q[k + 3] * (1 + (1 - f) * 2.6);
    }
    this.mesh.geometry.attributes.position.needsUpdate = this.mesh.geometry.attributes.aA.needsUpdate = true;
  }
}
/** White water further off than the wake texture reaches. */
class Patches {
  readonly mesh: THREE.InstancedMesh; private readonly N = 28; private i = 0; private live = 0; private readonly q = new Float32Array(this.N * 6); private readonly a = new Float32Array(this.N * 2);
  constructor(atm: Atmosphere) {
    const g = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2); g.setAttribute('aA', new THREE.InstancedBufferAttribute(this.a, 2).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({ uniforms: atm.u, transparent: true, depthWrite: false,
      // Pulled towards the eye along the line of sight, so small waves do not cut through.
      vertexShader: 'attribute vec2 aA; varying vec2 vP, vA; varying vec3 vV; varying float vD; void main(){ vP = position.xz; vA = aA; vec3 w = (instanceMatrix * vec4(position, 1.0)).xyz, r = w - cameraPosition; vD = length(r); vV = r / vD; gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + r * 0.985, 1.0); }',
      fragmentShader: `${LIGHT} varying vec2 vP, vA; varying vec3 vV; varying float vD; ${PANO_GLSL} ${FOG_GLSL} ${HAZE_GLSL}
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + vA.y * 40.0) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main(){ float d = 1.0 - dot(vP, vP); if (d <= 0.0) discard; float s = n(vP * 4.0 + 9.0) * 0.6 + n(vP * 11.0) * 0.4, l = abs(n(vP * 7.0 + 3.0) - 0.5) + abs(n(vP * 15.0) - 0.5), a = smoothstep(1.12 - 0.75 * vA.x, 1.5 - 0.75 * vA.x, s * 0.55 + d * 0.5 + 0.35 * (1.0 - l)) * min(1.0, vA.x * 1.6);
          vec3 col = 0.78 * (uSunCol * 0.318 * max(uSunDir.y, 0.0) * (1.0 - 0.95 * smoothstep(0.55, 1.0, uCover)) + uSkyLight); gl_FragColor = vec4(mix(col, hazeAt(vV), fogAmount(vD)), a * 0.85);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` }), this.N); this.mesh.frustumCulled = false; this.mesh.renderOrder = 13; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
  shift(dx: number, dz: number) { for (let o = 0; o < this.q.length; o += 6) { this.q[o] += dx; this.q[o + 1] += dz; } }
  add(x: number, z: number, r: number, life: number) { const o = this.i * 6; this.a[this.i * 2 + 1] = Math.random(); this.i = (this.i + 1) % this.N; this.q[o] = x; this.q[o + 1] = z; this.q[o + 2] = r; this.q[o + 3] = life; this.q[o + 4] = life; this.live = Math.max(this.live, life); }
  update(dt: number, surf: (x: number, z: number) => number) {
    this.mesh.visible = this.live > 0; if (this.live <= 0) return; this.live -= dt; const m = this.mesh.instanceMatrix.array as Float32Array;
    for (let i = 0; i < this.N; i++) { const o = i * 6, k = i * 16; this.q[o + 3] -= dt; const f = this.q[o + 4] ? Math.max(0, this.q[o + 3] / this.q[o + 4]) : 0, r = f > 0 ? this.q[o + 2] * (1.7 - 0.7 * f * f) : 0; this.a[i * 2] = f * 0.95; m[k] = m[k + 10] = r; m[k + 5] = m[k + 15] = 1; m[k + 12] = this.q[o]; m[k + 13] = f > 0 ? surf(this.q[o], this.q[o + 1]) + 0.05 : -99; m[k + 14] = this.q[o + 1]; }
    this.mesh.instanceMatrix.needsUpdate = this.mesh.geometry.attributes.aA.needsUpdate = true;
  }
}

/** What an animal needs to know about the world this frame, and the marks it can leave in it. */
export class Habitat {
  env!: Env; p!: BoatSim; spray!: Spray; wake!: Wake; readonly boats: BoatSim[] = []; readonly cam = new THREE.Vector3();
  t = 0; dt = 0; day = 1; showroom = false; race = false; /** Out of sight of land: other animals, and no edge. */ sea = false; /** South of the line. */ south = false;
  /** Unit vector the player looks along, on the water plane, its bearing, and half the width of the picture. */
  vx = 0; vz = -1; view = 0; half = 0.4; private chase = false;
  /** Wind, m/s. */
  wx = 0; wz = 0; speed = 0;
  /** 1 in fair daylight, falling towards 0 at night and in a gale. */
  lively = 1;
  readonly events: LifeEvent[] = [];
  readonly mist: Mist; readonly patches: Patches; private readonly cell: number;
  constructor(atm: Atmosphere, high: boolean) { this.mist = new Mist(atm); this.patches = new Patches(atm); this.cell = high ? 0.027 : 0.0411; }
  begin(env: Env, p: BoatSim, t: number, dt: number, cam: THREE.Vector3) {
    this.env = env; this.p = p; this.t = t; this.dt = dt; this.cam.copy(cam);
    const dx = p.x - cam.x, dz = p.z - cam.z, d = Math.hypot(dx, dz);
    this.chase = d > 3 && d > Math.abs(cam.y) * 0.25; if (this.chase) { this.vx = dx / d; this.vz = dz / d; } else { this.vx = Math.sin(p.heading); this.vz = -Math.cos(p.heading); }
    this.view = Math.atan2(this.vx, -this.vz); const w = innerWidth / innerHeight; this.half = Math.atan(Math.tan((w > 1 ? 26 : 34) / 57.3) * w);
    const s = env.now.wind; this.wx = -Math.sin(env.meanFrom) * s; this.wz = Math.cos(env.meanFrom) * s; this.speed = Math.hypot(p.vx, p.vz);
    this.lively = smooth(0.12, 0.45, this.day) * (1 - 0.75 * smooth(0.45, 0.95, env.now.storm)) * (1 - 0.3 * env.now.rain);
  }
  /** Water surface as drawn: the mesh drops short waves further out. */
  readonly surf = (x: number, z: number, cut = 9) => {
    // The sum of WaveField.height without the waves that would be filtered out anyway, longest first; most of the time goes here.
    const w = this.env.waves, d = Math.hypot(x - this.p.x, z - this.p.z), c = Math.min(cut, 1.5 / (this.cell * Math.max(8, d))), atten = this.env.map.shelterAt(x, z), end = c * 1.7; let x0 = x, z0 = z, h = 0;
    for (let it = d < 40 ? 0 : 1; it < 3; it++) { let dx = 0, dz = 0; h = 0; for (let i = 0; i < WAVES; i++) { const k = w.k[i]; if (k > end) break; const q = k / c, a = w.amp[i] / (1 + q * q * q * q), th = w.kx[i] * x0 + w.kz[i] * z0 + w.phase[i], s = (Math.sin(th) * a * CHOP) / k; dx += w.kx[i] * s; dz += w.kz[i] * s; h += a * Math.cos(th); } x0 = x + dx * atten; z0 = z + dz * atten; }
    return h * atten;
  };
  /** Height of the ground, negative under water. */
  ground(x: number, z: number) { return this.env.map.heightAt(x, z); }
  /** True when the whole stretch is at least `d` metres deep. */
  deep(x: number, z: number, d: number, tx = x, tz = z) { const n = 1 + Math.ceil(Math.hypot(tx - x, tz - z) / 25); for (let i = 0; i <= n; i++) if (this.ground(x + ((tx - x) * i) / n, z + ((tz - z) * i) / n) > -d) return false; return this.sea || Math.abs(x) < HALF_X - 120 && Math.abs(z) < HALF_Z - 120; }
  range(x: number, z: number) { return Math.hypot(x - this.p.x, z - this.p.z); }
  inView(x: number, z: number, margin = 0.9) { const dx = x - this.cam.x, dz = z - this.cam.z; return Math.abs(wrap(Math.atan2(dx, -dz) - this.view)) < this.half * margin; }
  /** Worth drawing: false for what is well outside the picture, as far as the chase camera tells. */
  shown(x: number, z: number, r = 0) { return !this.chase || Math.hypot(x - this.cam.x, z - this.cam.z) < 14 + r || this.inView(x, z, 1 + 0.45 / this.half); }
  /** Distance to the nearest boat's side. */
  boatGap(x: number, z: number) { let m = 1e9; for (const b of this.boats) m = Math.min(m, Math.hypot(x - b.x, z - b.z) - b.spec.hull.loa * 0.5); return m; }
  event(kind: LifeEvent['kind'], x: number, y: number, z: number, size: number) { if (this.events.length < 32) this.events.push({ kind, x, y, z, size }); }
  /** Something of about `size` metres breaks the surface. */
  splash(x: number, z: number, size: number, loud = true) {
    const d = this.range(x, z), y = this.surf(x, z);
    if (d < 84) this.wake.splash(x, z, 0.35 + size * 0.7); else if (size > 0.5) { this.patches.add(x, z, size * 0.9, 3 + size); }
    if (d < 110) this.spray.burst(x, y + 0.1, z, 5 + size * 14, 1 + Math.sqrt(size) * 1.8);
    if (size > 2) for (let i = 0; i < 4 + size * 4; i++) { const a = rnd(6.28), q = rnd(0.3, 1) * Math.sqrt(size); this.mist.puff(x + Math.cos(a) * size * 0.4, y + 0.3, z + Math.sin(a) * size * 0.4, Math.cos(a) * q * 1.6, rnd(1.4, 3.6) * Math.sqrt(size), Math.sin(a) * q * 1.6, rnd(0.2, 0.4) * size ** 0.8, rnd(1.2, 2.4), 0.4); }
    if (loud) this.event('splash', x, y, z, clamp(size, 0.1, 6));
  }
  end() { this.mist.update(this.dt, this.wx, this.wz); this.patches.update(this.dt, this.surf); }
}
