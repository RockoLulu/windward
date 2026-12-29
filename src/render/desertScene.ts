import { bendView } from './bend.ts';
import * as THREE from 'three';
import { ARCH } from '../sim/arch.ts';
import { devils } from '../sim/devils.ts';
import { clamp, smooth, vnoise } from '../sim/math.ts';
import { terrainHeight } from '../sim/world.ts';
import { SAND_FROM, type Env } from '../sim/weather.ts';
import { DesertLife } from './desertLife.ts';
import { FOG_GLSL } from './glsl.ts';
import { Oasis } from './oasis.ts';
import type { Scene, Stage } from './realm.ts';
import { shipMaterial } from './ships.ts';
import { GLASS, PORT, STEEL, build } from './shipyard.ts';
import type { Atmosphere } from './sky.ts';
import type { Steps } from './steps.ts';

/** The rock arch as one tube over the water: `sim/arch.ts` says the same to whoever flies through. */
function* arch(high: boolean): Generator<void, THREE.BufferGeometry, void> {
  const n = high ? 210 : 90, m = high ? 72 : 34, pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    if (!(i & 7)) yield; // From below the water on one side to below it on the other; under the waterline both feet go straight down.
    const a = -0.32 + (i / n) * (Math.PI + 0.64), s = Math.sin(a), c = a < 0 ? 1 : a > Math.PI ? -1 : Math.cos(a), [xi, yi, xo, yo] = [ARCH.in * c, ARCH.high * s, ARCH.out * c, ARCH.top * s], ca = (xi + xo) / 2, cy = (yi + yo) / 2, ex = (xo - xi) / 2, ey = (yo - yi) / 2;
    for (let j = 0; j <= m; j++) {
      const q = (j / m) * Math.PI * 2, co = Math.cos(q), si = Math.sin(q), sq = (v: number) => Math.sign(v) * Math.abs(v) ** 0.62, u = ca + ex * sq(co), y = cy + ey * sq(co), v = ARCH.w * (0.8 + 0.6 * (u / ARCH.out) ** 2) * sq(si), x = ARCH.x + ARCH.ux * u - ARCH.uz * v, z = ARCH.z + ARCH.uz * u + ARCH.ux * v;
      // Beds stand out and fall back with height; the under side is worn smoother.
      const out = clamp(co, 0, 1), side = Math.abs(si), bed = vnoise(y * 0.42, 3.7, 41) * 1.1 + Math.abs(vnoise(y * 1.3, 9.1, 43)) * 0.7, w0 = side * (bed + 1.6 * vnoise((x + z) * 0.09, y * 0.07, 44)) + out * (2.2 * vnoise(x * 0.06, z * 0.06, 45) + 0.9 * vnoise(x * 0.21, z * 0.21, 46)) - (1 - out) * (1 - side) * 0.5 * Math.abs(vnoise(u * 0.13, v * 0.2, 47));
      const w = w0 + 0.35 * vnoise(x * 0.5 + z * 0.3, y * 0.55, 48) + 0.2 * Math.abs(vnoise(y * 2.6, u * 0.05, 49)) * side; const L = Math.hypot(ex, ey) || 1, nx = (ex / L) * co, ny = (ey / L) * co; pos.push(x + (ARCH.ux * nx - ARCH.uz * si) * w, y + ny * w, z + (ARCH.uz * nx + ARCH.ux * si) * w);
    }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + m + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aMix', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3)); g.setIndex(idx); g.computeVertexNormals();
  // The seam round the tube shares its normals.
  const N = g.attributes.normal; for (let i = 0; i <= n; i++) { const a = i * (m + 1), b = a + m, v = new THREE.Vector3(N.getX(a) + N.getX(b), N.getY(a) + N.getY(b), N.getZ(a) + N.getZ(b)).normalize(); N.setXYZ(a, v.x, v.y, v.z); N.setXYZ(b, v.x, v.y, v.z); }
  return g;
}

/** Where the old coaster ran ashore: stem in the dune, stern in the shallows. */
export const WRECK = { x: -3672, z: -2478, h: 0.42 };
function wreck(m: THREE.Material): THREE.Mesh {
  const mesh = build('coaster', 1, 2).b.mesh(m)!, c = mesh.geometry.attributes.aCol, p = mesh.geometry.attributes.position, up = terrainHeight(WRECK.x + Math.sin(WRECK.h) * 25, WRECK.z - Math.cos(WRECK.h) * 25);
  for (let i = 0; i < c.count; i++) {
    // Forty summers without paint. Most of it is rust, darker below.
    const x = p.getX(i), y = p.getY(i), k = clamp(0.92 + 0.2 * vnoise(x * 0.12, y * 0.3, 51), 0.78, 1), s = 0.75 + 0.35 * vnoise(x * 0.5, y * 0.6 + p.getZ(i) * 0.3, 52); if (c.getW(i) === PORT || (c.getW(i) === GLASS && vnoise(Math.floor(i / 4) * 0.77, 4.4, 53) > -0.25)) { c.setXYZW(i, 9, 7, 6, STEEL); continue; } c.setXYZW(i, clamp(c.getX(i) * (1 - k) * 0.8 + 80 * k * s, 0, 255), clamp(c.getY(i) * (1 - k) * 0.75 + 29 * k * s, 0, 255), clamp(c.getZ(i) * (1 - k) * 0.7 + 12 * k * s, 0, 255), c.getW(i) > 3.5 && c.getW(i) < 5.5 ? STEEL : c.getW(i));
  }
  mesh.rotation.order = 'YZX'; mesh.position.set(WRECK.x, Math.max(-2.6, up - 6.6), WRECK.z); mesh.rotation.set(0.24, Math.PI / 2 - WRECK.h, 0.045); mesh.updateMatrixWorld(true); return mesh;
}

const DUST = /* glsl */ `uniform vec3 uSunCol, uSunDir, uSkyLight; ${FOG_GLSL}
  float h(vec2 p) { p = fract(p * vec2(0.1031, 0.113)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y * 3.7); }
  float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
  vec3 dust(vec3 v, float thin) { return vec3(0.86, 0.62, 0.4) * (uSkyLight * 0.85 + uSunCol * (0.16 + 0.5 * pow(max(dot(v, uSunDir), 0.0), 6.0) * thin)); }`;
const OUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>';
/** One square per puff, turned to the eye. */
function puffs(n: number, max: number, seeds: (i: number) => [number, number, number, number]) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const a = new Float32Array(n * max * 4); for (let i = 0; i < n * max; i++) a.set(seeds(i), i * 4);
  g.setAttribute('aR', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = 0; return g;
}
/** Dust devils: each a leaning, winding column of puffs that climb and spread. */
class Whirls {
  readonly mesh: THREE.Mesh; private readonly g: THREE.InstancedBufferGeometry; private readonly u; private readonly n: number;
  constructor(atm: Atmosphere, high: boolean) {
    this.n = high ? 150 : 80; const MAX = 6; this.g = puffs(this.n, MAX, (i) => [Math.random(), Math.random(), Math.random(), Math.floor(i / this.n)]);
    this.u = { ...atm.u, uA: { value: Array.from({ length: MAX }, () => new THREE.Vector4()) }, uB: { value: Array.from({ length: MAX }, () => new THREE.Vector4()) }, uLean: { value: new THREE.Vector2() } };
    this.mesh = new THREE.Mesh(this.g, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false,
      vertexShader: `attribute vec4 aR; uniform vec4 uA[${MAX}], uB[${MAX}]; uniform vec2 uLean; uniform float uTime; varying vec2 vQ; varying float vA, vS, vD; varying vec3 vV;
        void main() { vec4 a = uA[int(aR.w)], b = uB[int(aR.w)]; float up = fract(aR.x + uTime * (0.035 + 0.02 * aR.y)), y = pow(up, 1.35), tall = a.w, foot = step(aR.z, 0.22); if (foot > 0.5) y *= 0.07;
          // Narrow above the skirt, open at the top; the middle line sways like a rope.
          float r = b.x * (0.16 + 0.95 * y * y + 0.5 * exp(-y * 24.0)) * (0.55 + 0.6 * aR.y) * (1.0 + 0.9 * foot), w = 6.2832 * aR.z * 7.0 - uTime * (2.6 / (0.35 + 1.5 * y)) * 0.55 - y * 9.0; vec3 p = a.xyz + vec3(r * cos(w), y * tall, r * sin(w));
          p.xz += uLean * tall * 0.32 * y * y + vec2(sin(y * 5.0 + b.z + uTime * 0.21), cos(y * 4.3 + b.z * 1.7 + uTime * 0.17)) * b.x * 0.9 * y;
          float s = b.x * (0.3 + 1.0 * y) * (0.7 + 0.8 * aR.y) + 0.8; vec4 q = viewMatrix * vec4(p, 1.0); vD = length(q.xyz); vV = normalize(p - cameraPosition); vQ = position.xy; vS = aR.x * 17.0 + aR.y * 5.0;
          vA = b.y * smoothstep(0.0, 0.04, up) * smoothstep(1.0, 0.45, up) * mix(0.24, 0.07, smoothstep(0.0, 0.75, y)) * smoothstep(2.0, 14.0, vD); q.xy += position.xy * s; gl_Position = b.y > 0.0 ? projectionMatrix * q : vec4(2.0); }`,
      fragmentShader: `${DUST} varying vec2 vQ; varying float vA, vS, vD; varying vec3 vV; void main() { float d = 1.0 - dot(vQ, vQ); if (d <= 0.0) discard; float k = n(vQ * 1.7 + vS) * 0.65 + n(vQ * 4.3 + vS * 2.0) * 0.35, a = vA * smoothstep(0.0, 0.7, d) * smoothstep(0.2, 0.75, k) * 1.5; vec3 c = dust(vV, 1.0) * (0.8 + 0.4 * k); float f = fogAmount(vD); gl_FragColor = vec4(c, a * (1.0 - f)); ${OUT} }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 26;
  }
  update(env: Env, cam: THREE.Vector3) {
    const all = devils(env, cam.x, cam.z, 3600).map((d) => ({ d, e: Math.hypot(d.x - cam.x, d.z - cam.z) })).sort((a, b) => a.e - b.e), { uA, uB, uLean } = this.u; uLean.value.set(-Math.sin(env.meanFrom), Math.cos(env.meanFrom)).multiplyScalar(clamp(env.now.wind / 9, 0, 1.4));
    uB.value.forEach((b, i) => { const q = all[i]; if (!q) { b.y = 0; return; } uA.value[i].set(q.d.x, q.d.y, q.d.z, q.d.tall); b.set(q.d.r, q.d.k * smooth(3600, 3000, q.e) * (1 - (env.now.sand ?? 0)), q.d.seed, 0); });
    this.g.instanceCount = this.n * Math.min(6, all.length); this.mesh.visible = all.length > 0;
  }
}
/** Sand on the wind: veils close over the ground when it blows, and all round in a storm. */
class Drift {
  readonly mesh: THREE.Mesh; private readonly g: THREE.InstancedBufferGeometry; private readonly u; private readonly off = new THREE.Vector3(); private last = 0; private readonly n: number;
  constructor(atm: Atmosphere, high: boolean) {
    this.n = high ? 420 : 200; this.g = puffs(this.n, 1, () => [Math.random(), Math.random(), Math.random(), Math.random()]); this.u = { ...atm.u, uOff: { value: this.off }, uGo: { value: new THREE.Vector2(1, 0) }, uK: { value: 0 }, uGround: { value: new THREE.Vector2() } };
    this.mesh = new THREE.Mesh(this.g, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false,
      vertexShader: `attribute vec4 aR; uniform vec3 uOff; uniform vec2 uGo; uniform float uK; uniform vec2 uGround; varying vec2 vQ; varying float vA, vS, vD, vUp; varying vec3 vV;
        void main() { vec3 B = vec3(90.0, 26.0, 90.0), p = vec3(aR.x, aR.y * aR.y, aR.z) * B + uOff; p = mod(p - cameraPosition + B * 0.5, B) - B * 0.5 + cameraPosition; float veil = step(aR.w, 0.45); if (veil < 0.5) p.y = uGround.x + 0.2 + 1.2 * aR.y;
          vec4 q = viewMatrix * vec4(p, 1.0); vec3 go = mat3(viewMatrix) * vec3(uGo.x, 0.0, uGo.y); vD = length(q.xyz); vec2 e = normalize(go.xy + 1e-4); float s = mix(mix(1.6, 2.4, aR.x), mix(4.0, 8.0, aR.y), veil), L = s * mix(1.0, 3.6, clamp(length(go.xy), 0.0, 1.0)); vQ = position.xy; vS = aR.x * 31.0 + aR.w * 7.0; vV = normalize(p - cameraPosition);
          q.xy += e * position.x * L + vec2(-e.y, e.x) * position.y * s * mix(0.35, 0.9, veil); vUp = mix(9.0, p.y - max(uGround.x, 0.0) + (e.y * position.x * L + e.x * position.y * s * 0.9), veil); vA = uK * mix(uGround.y * 0.5, 0.2, veil) * smoothstep(4.0, mix(9.0, 24.0, veil), vD) * smoothstep(46.0, 28.0, vD) * (veil > 0.5 ? smoothstep(0.4, 0.8, uK) : 1.0); gl_Position = vA > 0.003 ? projectionMatrix * q : vec4(2.0); }`,
      fragmentShader: `${DUST} uniform vec4 uSand; varying vec2 vQ; varying float vA, vS, vD, vUp; varying vec3 vV; void main() { float d = 1.0 - dot(vQ, vQ); if (d <= 0.0) discard; float k = 0.6 * n(vec2(vQ.x * 1.3, vQ.y * 3.0) + vS) + 0.4 * n(vec2(vQ.x * 3.1, vQ.y * 8.0) + vS * 1.7); vec3 c = mix(dust(vV, 1.0), uSand.rgb * (0.85 + 0.6 * k), uSand.a); gl_FragColor = vec4(c, vA * d * d * smoothstep(0.15, 0.85, k) * smoothstep(0.3, 5.0, vUp)); ${OUT} }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 27;
  }
  update(env: Env, t: number, cam: THREE.Vector3) {
    const dt = clamp(t - this.last, 0, 0.2), w = env.now.wind, s = env.now.sand ?? 0, gx = -Math.sin(env.meanFrom), gz = Math.cos(env.meanFrom), y = terrainHeight(cam.x, cam.z), over = smooth(1, 2.5, y) * smooth(24, 9, cam.y - y); this.last = t; this.off.x = (this.off.x + gx * w * dt) % 9000; this.off.z = (this.off.z + gz * w * dt) % 9000;
    const k = Math.max(s, smooth(7.5, 13, w) * 0.7 * over); this.u.uK.value = k; this.u.uGo.value.set(gx, gz); this.u.uGround.value.set(y, over); this.mesh.visible = k > 0.02; this.g.instanceCount = this.n;
  }
}
/** The front of a sandstorm that is on its way: a brown wall across the horizon, one end to the other. */
class Wall {
  readonly mesh: THREE.Mesh; private readonly u; private due = 1e9; private asked = -1e9;
  constructor(atm: Atmosphere, high: boolean) {
    const n = 48, m = high ? 14 : 8, pos: number[] = [], idx: number[] = []; for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) pos.push(i / n, j / m, 0); for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + m + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); this.u = { ...atm.u, uAt: { value: new THREE.Vector3() }, uDirn: { value: new THREE.Vector2() }, uIn: { value: 0 } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `uniform vec3 uAt; uniform vec2 uDirn; varying vec3 vP; varying float vD, vH; varying vec3 vV; void main() { float a = (position.x - 0.5), w = a * 15000.0; vec3 p = uAt; p.xz += vec2(-uDirn.y, uDirn.x) * w + uDirn * (w * w / 26000.0 + 240.0 * position.y * position.y + 160.0 * sin(w * 0.0021) + 70.0 * sin(w * 0.0053 + 1.0)); p.y = -20.0 + position.y * 780.0; vH = position.y; vP = vec3(w, p.y, 0.0); vec4 q = viewMatrix * vec4(p, 1.0); vD = length(q.xyz); vV = normalize(p - cameraPosition); ${bendView('q')} gl_Position = projectionMatrix * q; }`,
      fragmentShader: `${DUST} uniform float uTime, uIn; varying vec3 vP; varying float vD, vH; varying vec3 vV; void main() { vec2 p = vec2(vP.x, vP.y - uTime * 5.0) / 300.0; float a = n(p * 0.8 + uTime * 0.008), b = n(p * 2.1 + a * 1.4 - uTime * 0.012), c = n(p * 5.3 + b * 1.7), e = n(p * 12.0 + c * 1.5), k = a * 0.45 + b * 0.3 + c * 0.17 + e * 0.08, top = 0.5 + 0.42 * (n(vec2(vP.x / 1500.0, 3.0)) - 0.4) + 0.75 * (k - 0.5);
        // Billows: bright where they bulge towards the light, dark in the folds and at the foot.
        float fold = smoothstep(0.3, 0.68, k); vec3 col = dust(vV, 0.4) * vec3(0.9, 0.74, 0.55) * mix(0.32, 0.98, fold) * mix(0.62, 1.0, smoothstep(0.0, 0.5, vH)); float al = smoothstep(top, top - 0.14, vH) * uIn; gl_FragColor = vec4(mix(col, uFogCol2, fogAmount(vD) * 0.75), al); ${OUT} }`.replace('uniform float uTime, uIn;', 'uniform float uTime, uIn; uniform vec3 uFogCol2;') }));
    (this.u as Record<string, THREE.IUniform>).uFogCol2 = atm.u.uFogCol; this.mesh.frustumCulled = false; this.mesh.renderOrder = 8;
  }
  update(env: Env, t: number, cam: THREE.Vector3) {
    if (env.cfg.weather !== 'dynamic') { this.mesh.visible = false; return; }
    // When the sand will be here follows from the weather alone.
    if (t - this.asked > 2 || t < this.asked) { this.asked = t; this.due = 1e9; for (let d = 0; d < 260; d += 4) if ((env.weatherAt(t + d).sand ?? 0) >= 0.5) { this.due = d ? t + d : -1; break; } }
    const left = this.due - t; this.mesh.visible = left > 0 && left < 250; if (!this.mesh.visible) return; const x = Math.sin(SAND_FROM), z = -Math.cos(SAND_FROM), d = left * 19 + 60; this.u.uAt.value.set(cam.x + x * d, 0, cam.z + z * d); this.u.uDirn.value.set(x, z); this.u.uIn.value = smooth(250, 190, left);
  }
}
/** Everything that only the desert has. */
export class DesertScene implements Scene {
  readonly root = new THREE.Group(); private life!: DesertLife; private oasis!: Oasis; private whirls!: Whirls; private drift!: Drift; private wall!: Wall; private readonly s: Stage;
  constructor(s: Stage) { this.s = s; }
  *raise(): Steps {
    const { s } = this, a = new THREE.Mesh(yield* arch(s.high), s.rock); a.receiveShadow = s.high; this.root.add(a); yield;
    const w = wreck(shipMaterial(s.atm).material); w.receiveShadow = s.high; w.castShadow = s.high; this.root.add(w); s.tops(w.geometry.clone().applyMatrix4(w.matrixWorld));
    yield; this.life = new DesertLife(s.high); yield* this.life.raise(s.atm); yield; this.oasis = new Oasis(s.atm, s.high); yield; this.whirls = new Whirls(s.atm, s.high); this.drift = new Drift(s.atm, s.high); yield; this.wall = new Wall(s.atm, s.high); this.root.add(this.life.root, this.oasis.root, this.whirls.mesh, this.drift.mesh, this.wall.mesh);
  }
  update(env: Env, t: number, cam: THREE.Vector3) { this.life.update(t, cam); this.oasis.update(cam); this.whirls.update(env, cam); this.drift.update(env, t, cam); this.wall.update(env, t, cam); }
  dispose() { this.life?.dispose(); this.oasis?.dispose(); }
}
