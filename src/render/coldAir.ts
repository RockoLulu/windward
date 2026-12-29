import * as THREE from 'three';
import { FACE, type Ice } from '../sim/ice.ts';
import { onWall } from '../sim/glacier.ts';
import { clamp, hash2, smooth } from '../sim/math.ts';
import type { Env } from '../sim/weather.ts';
import { terrainHeight } from '../sim/world.ts';
import { FOG_GLSL } from './glsl.ts';
import type { Atmosphere } from './sky.ts';

const OUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>', NOISE = /* glsl */ `float h(vec2 p) { p = fract(p * vec2(0.1031, 0.113)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y * 3.7); }
  float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }`;
/** Squares that face the eye, each with four random numbers. */
function cards(n: number) { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const a = new Float32Array(n * 4); for (let i = 0; i < a.length; i++) a[i] = Math.random(); g.setAttribute('aR', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = n; return g; }

/** Snow in the air: flakes near the eye, and in a storm veils that hide them. */
class Snow {
  readonly mesh: THREE.Mesh; private readonly off = new THREE.Vector3(); private last = 0; private warm = 4; private readonly u;
  constructor(atm: Atmosphere, high: boolean) {
    const g = cards(high ? 9000 : 3600); this.u = { ...atm.u, uOff: { value: this.off }, uK: { value: 0 }, uGo: { value: new THREE.Vector3() } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false,
      vertexShader: `attribute vec4 aR; uniform vec3 uOff, uGo; uniform float uK, uTime; varying vec2 vQ; varying float vA; void main() { vec3 B = vec3(36.0, 22.0, 36.0), p = aR.xyz * B + uOff * (0.8 + 0.4 * aR.w); p.xz += 0.35 * vec2(sin(uTime * (1.1 + aR.w) + aR.x * 40.0), cos(uTime * (0.9 + aR.z) + aR.y * 40.0)); p = mod(p - cameraPosition + B * 0.5, B) - B * 0.5 + cameraPosition; vec4 q = viewMatrix * vec4(p, 1.0); float d = length(q.xyz); vQ = position.xy;
        // Fast flakes are drawn out a little by the eye.
        vec3 go = mat3(viewMatrix) * uGo; float s = 0.0045 + 0.007 * aR.w * aR.w + d * 0.0009; vec2 e = normalize(go.xy + 1e-4); q.xy += e * position.x * s * (1.0 + 0.15 * length(go.xy)) + vec2(-e.y, e.x) * position.y * s; vA = smoothstep(0.6, 2.0, d) * smoothstep(18.0, 11.0, d) * (0.6 + 0.4 * aR.w); gl_Position = fract(aR.w * 7.3 + aR.x) < uK ? projectionMatrix * q : vec4(2.0); }`,
      fragmentShader: `uniform vec3 uFogCol, uSkyLight; varying vec2 vQ; varying float vA; void main() { float d = 1.0 - dot(vQ, vQ); if (d <= 0.0) discard; gl_FragColor = vec4(mix(uFogCol, uSkyLight, 0.4) * 1.7, vA * smoothstep(0.0, 1.0, d)); ${OUT} }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 30;
  }
  update(env: Env, t: number) { const dt = clamp(t - this.last, 0, 0.2), k = env.now.snow ?? 0, w = env.now.wind * 0.8, o = this.off; this.last = t; this.mesh.visible = k > 0.02 || this.warm-- > 0; const x = -Math.sin(env.meanFrom) * w, z = Math.cos(env.meanFrom) * w; o.x = (o.x + x * dt) % 7200; o.y = (o.y - 1.3 * dt) % 4400; o.z = (o.z + z * dt) % 7200; this.u.uGo.value.set(x, -1.3, z); this.u.uK.value = smooth(0, 1, k); }
}
/** Water warmer than the air over it: it smokes. And snow that the wind drags along over the ice. */
class Smoke {
  readonly mesh: THREE.Mesh; private readonly off = new THREE.Vector2(); private last = 0; private warm = 4; private readonly u;
  constructor(atm: Atmosphere, high: boolean) {
    this.u = { ...atm.u, uOff: { value: this.off }, uGo: { value: new THREE.Vector2(1, 0) }, uK: { value: new THREE.Vector2() }, uY: { value: 0 } };
    this.mesh = new THREE.Mesh(cards(high ? 340 : 150), new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false,
      vertexShader: `attribute vec4 aR; uniform vec2 uOff, uGo, uK; uniform float uY, uTime; varying vec2 vQ; varying float vA, vS, vD; void main() { vec2 B = vec2(230.0), p = aR.xy * B + uOff * (0.7 + 0.5 * aR.w); p = mod(p - cameraPosition.xz + B * 0.5, B) - B * 0.5 + cameraPosition.xz; float up = fract(aR.z + uTime * 0.03 * (0.6 + aR.w)), low = step(0.5, uK.y);
        vec4 q = viewMatrix * vec4(p.x, uY + mix(0.5 + 3.4 * up * up, 0.35, low), p.y, 1.0); vD = length(q.xyz); vec3 go = mat3(viewMatrix) * vec3(uGo.x, 0.0, uGo.y); vec2 e = normalize(go.xy + vec2(1e-3, 0.0)); float s = mix(1.3 + 2.8 * up, 0.8, low); vQ = position.xy; vS = aR.x * 31.0 + aR.w * 9.0; q.xy += e * position.x * s * mix(2.4, 7.0, low) + vec2(-e.y, e.x) * position.y * s * mix(0.8, 0.45, low);
        vA = uK.x * smoothstep(0.0, 0.2, up) * smoothstep(1.0, 0.4, up) * smoothstep(7.0, 30.0, vD) * smoothstep(112.0, 70.0, vD) * smoothstep(0.42, 0.12, (cameraPosition.y - uY) / vD) * step(aR.w, 0.35 + uK.x); gl_Position = vA > 0.002 ? projectionMatrix * q : vec4(2.0); }`,
      fragmentShader: `uniform vec3 uSunCol, uSkyLight, uFogCol; uniform float uTime; ${FOG_GLSL.replace('uniform vec3 uFogCol;', '')} ${NOISE} varying vec2 vQ; varying float vA, vS, vD; void main() { float d = 1.0 - dot(vQ, vQ); if (d <= 0.0) discard; float k = n(vec2(vQ.x * 2.2 - uTime * 0.1, vQ.y * 2.6 - uTime * 0.25) + vS); vec3 c = uSkyLight * 0.95 + uSunCol * 0.13; gl_FragColor = vec4(mix(c, uFogCol, fogAmount(vD)), vA * 0.3 * smoothstep(0.0, 0.9, d) * smoothstep(0.2, 0.8, k)); ${OUT} }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 27;
  }
  update(env: Env, t: number, cam: THREE.Vector3) {
    const dt = clamp(t - this.last, 0, 0.2), y = terrainHeight(cam.x, cam.z), w = env.now.wind, sea = y < 0; this.last = t; const from = env.meanFrom, v = w * (sea ? 0.45 : 1.05), x = -Math.sin(from), z = Math.cos(from); this.off.x = (this.off.x + x * v * dt) % 9200; this.off.y = (this.off.y + z * v * dt) % 9200;
    // Summer air is mild; only the breath of the glaciers makes the water smoke then.
    const k = sea ? (env.cfg.dark ? 0.85 * smooth(11, 4, w) : 0.45 * env.falling(cam.x, cam.z)[2] * smooth(12, 6, w)) * smooth(40, 12, cam.y) : smooth(6.5, 12, w) * smooth(16, 6, cam.y - y) * 1.5; this.u.uK.value.set(k, sea ? 0 : 1); this.u.uY.value = Math.max(0, y); this.u.uGo.value.set(x, z); this.mesh.visible = k > 0.02 || this.warm-- > 0;
  }
}
/** What goes up where a tower of ice comes down. */
const PUFFS = 90;
class Plume {
  readonly mesh: THREE.Mesh; private readonly u; private warm = 4;
  constructor(atm: Atmosphere) {
    this.u = { ...atm.u, uAt: { value: new THREE.Vector4() }, uDirn: { value: new THREE.Vector3() }, uAge: { value: 99 } };
    this.mesh = new THREE.Mesh(cards(PUFFS), new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false,
      vertexShader: `attribute vec4 aR; uniform vec4 uAt; uniform vec3 uDirn; uniform float uAge; varying vec2 vQ; varying float vA, vS, vD; void main() { float t = uAge - 1.6 - 2.6 * aR.x, side = (aR.y - 0.5) * 2.0, life = mix(5.0, 14.0, aR.w * aR.w); vec3 v = vec3(uDirn.x, 0.0, uDirn.y) * (3.0 + 13.0 * aR.z) + vec3(-uDirn.y, 0.0, uDirn.x) * side * 9.0; float drag = (1.0 - exp(-0.55 * t)) / 0.55, vy = (9.0 + 17.0 * aR.w) * uAt.w; vec3 p = uAt.xyz + vec3(-uDirn.y, 0.0, uDirn.x) * side * uDirn.z + v * drag; p.y = max(0.3, vy * drag - mix(4.0, 1.4, aR.w) * t * t * exp(-0.16 * t)) ;
        vec4 q = viewMatrix * vec4(p, 1.0); vD = length(q.xyz); float s = (2.0 + 2.6 * max(0.0, t)) * (0.6 + 0.7 * aR.z) * uAt.w; q.xy += position.xy * s; vQ = position.xy; vS = aR.x * 19.0 + aR.w * 7.0; vA = smoothstep(0.0, 0.3, t) * smoothstep(life, life * 0.25, t) * 0.75; gl_Position = t > 0.0 && t < life ? projectionMatrix * q : vec4(2.0); }`,
      fragmentShader: `uniform vec3 uSunCol, uSkyLight, uFogCol; ${FOG_GLSL.replace('uniform vec3 uFogCol;', '')} ${NOISE} varying vec2 vQ; varying float vA, vS, vD; void main() { float d = 1.0 - dot(vQ, vQ); if (d <= 0.0) discard; float k = n(vQ * 1.8 + vS) * 0.6 + n(vQ * 5.0 + vS) * 0.4; vec3 c = uSkyLight * 0.8 + uSunCol * 0.22 * (0.7 + 0.5 * vQ.y); gl_FragColor = vec4(mix(c, uFogCol, fogAmount(vD)), vA * smoothstep(0.0, 0.7, d) * smoothstep(0.25, 0.65, k)); ${OUT} }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 26; this.mesh.visible = false;
  }
  update(I: Ice | null, cam: THREE.Vector3) {
    this.mesh.visible = this.warm-- > 0; if (!I) return; let best = 7000; I.drift.fronts.forEach((f, i) => { const c = I.calved(i); if (c.age > 18) return; const [x, z] = onWall(f, c.q, FACE + 5), d = Math.hypot(x - cam.x, z - cam.z); if (d > best) return; best = d; this.mesh.visible = true; this.u.uAt.value.set(x, 0, z, 0.55 + 0.7 * c.size); this.u.uDirn.value.set(f.ux, f.uz, 8 + 26 * c.size); this.u.uAge.value = c.age; });
  }
}
/** Pieces of a tower that has come loose, t seconds after it broke: [x, y, z, size, form, turn], y the height of the water line in it. */
export function falling(I: Ice, i: number, out: (x: number, y: number, z: number, r: number, form: number, turn: number) => void) {
  const f = I.drift.fronts[i], c = I.calved(i), n = 7 + Math.round(9 * c.size); if (c.age > 75) return;
  for (let k = 0; k < n; k++) {
    const h = (j: number) => hash2(k * 7 + j, Math.floor(c.q * 10) + i, 61), t = c.age - 2.2 * h(0) ** 1.5, r = (1.6 + 5.5 * h(1) ** 2) * (0.6 + 0.8 * c.size), y0 = f.h * (0.25 + 0.65 * h(2)), land = Math.sqrt(y0 / 4.9), side = (h(3) - 0.5) * (14 + 50 * c.size); if (t < 0) continue;
    const s = Math.max(0, t - land), off = FACE + 1 + r * 0.7 + Math.min(t, land) * 2.2 + 26 * h(4) * (1 - Math.exp(-s / 9)), [x, z] = onWall(f, c.q + side * (1 + 0.5 * (1 - Math.exp(-s / 7))), off); if (s > 72) continue;
    // Down it goes, under, up again, and rocks until it lies still; at last it is one lump of many.
    out(x, s > 0 ? -r * 1.3 * Math.exp(-s / 3.2) * Math.cos(s * 1.15) : y0 - 4.9 * t * t, z, r * smooth(72, 50, s), Math.floor(h(5) * 10), h(6) * 6.28 + Math.min(t, land) * (h(7) - 0.5) * 2 + 0.4 * (1 - Math.exp(-s / 5)));
  }
}
export class ColdAir {
  readonly root = new THREE.Group(); private readonly snow: Snow; private readonly smoke: Smoke; private readonly plume: Plume;
  constructor(atm: Atmosphere, high: boolean) { this.snow = new Snow(atm, high); this.smoke = new Smoke(atm, high); this.plume = new Plume(atm); this.root.add(this.snow.mesh, this.smoke.mesh, this.plume.mesh); }
  update(env: Env, t: number, cam: THREE.Vector3, ice: Ice | null) { this.snow.update(env, t); this.smoke.update(env, t, cam); this.plume.update(ice, cam); }
}
