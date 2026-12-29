import * as THREE from 'three';
import type { Env } from '../sim/weather.ts';
import { CELL, SKY, coverOf, cumulus, stage, type Cumulus, type Stage } from '../sim/cumuli.ts';
import { clamp, hash2, lerp, smooth } from '../sim/math.ts';
import { BEND_GLSL } from './bend.ts';
import { FOG_GLSL, HAZE_GLSL, PANO_GLSL } from './glsl.ts';
import type { Atmosphere } from './sky.ts';

/** A cloud with rising air under it, without the drift. */
export interface Young { x: number; z: number; base: number; seed: number; lift: number }
const NOW: Stage = { grown: 1, fading: 0, lift: 1 };
/**
 * Clouds that have a place in the world, for those who fly among them. Each is a heap of soft puffs that always face the eye
 * and are cut out of one noise that stands still in the air, so that a cloud keeps its shape while one flies round it.
 * They come up as the eye climbs; from a boat there is only the painted sky.
 */
export class Cumuli {
  readonly mesh: THREE.Mesh; private readonly far: number; private readonly per: number; private readonly max: number; private readonly a: THREE.InstancedBufferAttribute; private readonly b: THREE.InstancedBufferAttribute; private readonly c: THREE.InstancedBufferAttribute; private readonly g: THREE.InstancedBufferGeometry;
  /** Those round the eye that have lift under them. */ readonly young: Young[] = []; private readonly at = new THREE.Vector3(1e9, 0, 0); private wait = 0; private readonly known = new Map<number, { c: Cumulus | null; p: number[]; /** How well the ground feeds it, and when that was looked up. */ fed: number; when: number }>(); private key = ''; private readonly u;
  constructor(atm: Atmosphere, high: boolean) {
    this.far = high ? 8200 : 6200; this.per = high ? 26 : 14; this.max = high ? 1400 : 480; const q = new THREE.PlaneGeometry(2, 2), g = this.g = new THREE.InstancedBufferGeometry(); g.setIndex(q.index); g.setAttribute('position', q.attributes.position);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4).setUsage(THREE.DynamicDrawUsage); this.b = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('aA', this.a); this.c = new THREE.InstancedBufferAttribute(new Float32Array(this.max), 1).setUsage(THREE.DynamicDrawUsage); g.setAttribute('aB', this.b); g.setAttribute('aC', this.c); g.instanceCount = 0;
    this.u = { ...atm.u, uVol: { value: atm.billows }, uShow: { value: 0 }, uFar: { value: this.far }, uMove: { value: new THREE.Vector2() } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.u,
      // aA: middle and half width of a puff. aB: how far out it is in the cloud, how tall that is, and how high above the base the puff has its middle. aC: how far it has fallen apart.
      vertexShader: `attribute vec4 aA, aB; attribute float aC; varying vec3 vW, vR, vC; varying vec2 vP; varying float vH, vK, vT, vF; uniform float uFar; ${BEND_GLSL} void main(){ vF = aC; vP = position.xy; vR = vec3(aB.x, aB.w / aB.y * 1.7 - 0.35, aB.z); vT = aB.y; vec3 to = cameraPosition - aA.xyz; float d = length(to); vC = to / d; vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), vC)), u = cross(vC, r); vW = aA.xyz + (r * vP.x + u * vP.y) * aA.w; vH = aB.w + vW.y - aA.y;
        vK = smoothstep(uFar, uFar * 0.8, d); gl_Position = projectionMatrix * viewMatrix * vec4(vW.x, vW.y - sunk(vW), vW.z, 1.0); }`,
      fragmentShader: `precision highp sampler3D; varying vec3 vW, vR, vC; varying vec2 vP; varying float vH, vK, vT, vF; uniform sampler3D uVol; uniform float uShow, uDay; uniform vec2 uMove; uniform vec3 uCloudSun, uAmbTop, uAmbLow, uSunDir; ${PANO_GLSL} ${FOG_GLSL} ${HAZE_GLSL}
        void main(){ float r2 = dot(vP, vP); if (r2 > 1.0) discard; vec3 to = vW - cameraPosition; float dist = length(to); vec3 V = to / dist, q = vec3(vW.x - uMove.x, vW.y, vW.z - uMove.y);
          float n = textureLod(uVol, q / 620.0, 0.0).r, e = textureLod(uVol, q.zxy / 230.0 + 0.3, 0.0).g, e2 = textureLod(uVol, q.yzx / 88.0 + 0.7, 0.0).g, round = sqrt(1.0 - r2);
          float a = round * 1.55 - 0.42 + (n - 0.5) * 1.5 - (1.0 - e) * 0.7 - (1.0 - e2) * 0.3 + 0.1 - vF * (0.75 + 0.5 * (1.0 - e2)); a = smoothstep(0.0, 0.5 + 0.4 * vF, a) * (1.0 - 0.45 * vF) * vK * uShow * smoothstep(15.0, 130.0, dist); if (a < 0.004) discard;
          // The flat base: nothing hangs below it.
          a *= smoothstep(-8.0, 26.0 + 60.0 * vF, vH + (e - 0.5) * (34.0 + 90.0 * vF));
          vec3 N = normalize(vR * vec3(1.0, 0.8, 1.0) * 1.15 + vC * round * 0.7 + vec3(vP.x * vC.z, vP.y, -vP.x * vC.x) * 0.85 + (e - 0.5) * 0.7 + (e2 - 0.5) * 0.4); float h = clamp(vH / vT, 0.0, 1.0), lit = clamp(dot(N, uSunDir) * 0.62 + 0.38, 0.0, 1.0); lit *= mix(0.3, 1.0, smoothstep(0.02, 0.45, h)) * (0.72 + 0.28 * smoothstep(0.3, 0.7, e)); float mu = max(dot(V, uSunDir), 0.0);
          // From below one looks into its own shade, from edge to edge.
          float under = smoothstep(0.05, 0.6, V.y) * smoothstep(1.05, 0.55, length(vR.xz + vC.xz * 0.2)) * (1.0 - vF); lit *= 1.0 - 0.75 * under;
          vec3 c = uCloudSun * (0.035 + 0.34 * lit * lit + 0.34 * pow(mu, 9.0) * (1.0 - 0.75 * a)) + mix(uAmbLow, uAmbTop, h) * (0.55 + 0.4 * h) * (0.8 + 0.35 * e) * (1.0 - 0.38 * under);
          gl_FragColor = vec4(mix(c, hazeAt(V), fogAmount(dist)), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 15; this.mesh.visible = false;
  }
  private heap(c: Cumulus): number[] {
    const o: number[] = [], R = (k: number) => hash2(Math.floor(c.seed * 97), k, 301); for (let i = 0; i < this.per; i++) {
      const t = i / this.per, a = i * 2.39996 + R(1) * 6, wide = Math.sqrt((i * 0.618) % 1), up = Math.pow(R(i + 7), 1.3) * (1 - 0.75 * wide * wide) * (i % 3 ? 1 : 0.12), s = c.r * lerp(0.46, 0.22, t) * lerp(1.1, 0.8, up) * (this.per < 15 ? 1.2 : 1), x = Math.cos(a) * wide, z = Math.sin(a) * wide * lerp(0.55, 1, R(3)), over = s * 0.2 + up * c.tall * 0.85;
      o.push(c.x + x * c.r * 0.85, c.base + over, c.z + z * c.r * 0.85, s, x, c.tall * 1.15, z, over); } return o;
  }
  /** `up` 0..1: how much of them is to be seen. */
  update(env: Env, cam: THREE.Vector3, cover: number, up: number) {
    this.mesh.visible = up > 0.01; if (!this.mesh.visible) { this.at.x = 1e9; return; } this.u.uShow.value = up;
    const dx = env.driftX * SKY, dz = env.driftZ * SKY, C = CELL, key = String(coverOf(cover)); this.u.uMove.value.set(dx, dz); if (key !== this.key || this.known.size > 1500) { this.known.clear(); this.key = key; this.at.x = 1e9; }
    if (--this.wait > 0 && this.at.distanceToSquared(cam) < 400) return; this.wait = 40; this.at.copy(cam);
    const list: { d: number; p: number[]; i: number; c: Cumulus; k: number; f: number }[] = [], n = Math.ceil(this.far / C), ci = Math.floor((cam.x - dx) / C), cj = Math.floor((cam.z - dz) / C);
    this.young.length = 0;
    // Kept as they are without drift, moved when they are written.
    for (let i = ci - n; i <= ci + n; i++) for (let j = cj - n; j <= cj + n; j++) {
      const id = (i + 5000) * 10000 + j + 5000; let e = this.known.get(id); if (!e) { const c = cumulus(i, j, dx, dz, Number(key)); if (c) { c.x -= dx; c.z -= dz; } this.known.set(id, e = { c, p: c ? this.heap(c) : [], fed: 1, when: -1e9 }); } const c = e.c; if (!c || Math.hypot(c.x + dx - cam.x, c.z + dz - cam.z) > this.far) continue;
      // A young cloud is small, and so is one over cold water; an old one keeps its size and falls apart.
      const s = stage(i, j, env.t, NOW); if (s.grown < 0.02) continue; if (Math.abs(env.t - e.when) > 25) { e.when = env.t; e.fed = env.feeds({ ...c, x: c.x + dx, z: c.z + dz }); } const k = lerp(0.3, 1, s.grown) * lerp(0.5, 1, e.fed), lift = s.lift * e.fed, f = Math.max(s.fading, 1 - smooth(0.02, 0.3, s.grown));
      if (lift > 0.3) this.young.push({ x: c.x, z: c.z, base: c.base, seed: c.seed, lift });
      for (let q = 0; q < e.p.length; q += 8) list.push({ d: Math.hypot(c.x + (e.p[q] - c.x) * k + dx - cam.x, c.base + (e.p[q + 1] - c.base) * k - cam.y, c.z + (e.p[q + 2] - c.z) * k + dz - cam.z), p: e.p, i: q, c, k, f });
    }
    list.sort((a, b) => a.d - b.d); const m = Math.min(this.max, list.length); for (let q = 0; q < m; q++) { const { p, i, c, k, f } = list[m - 1 - q]; this.a.setXYZW(q, c.x + (p[i] - c.x) * k + dx, c.base + (p[i + 1] - c.base) * k, c.z + (p[i + 2] - c.z) * k + dz, p[i + 3] * k); this.b.setXYZW(q, p[i + 4], p[i + 5] * k, p[i + 6], p[i + 7] * k); this.c.setX(q, f); } this.g.instanceCount = m; this.a.needsUpdate = this.b.needsUpdate = this.c.needsUpdate = true;
  }
  /** How deep in a cloud a point is, 0..1, for those who want to know. */
  static depth(c: Cumulus, x: number, y: number, z: number) { const q = Math.hypot((x - c.x) / c.r, (z - c.z) / c.r, Math.max(0, y - c.base - c.tall * 0.35) / (c.tall * 0.7)); return y < c.base ? 0 : clamp(1.2 - q, 0, 1) * smooth(0, 40, y - c.base); }
}
