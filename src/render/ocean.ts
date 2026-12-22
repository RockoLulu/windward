import * as THREE from 'three';
import { DepthMap, WORLD_HALF } from '../sim/world.ts';
import type { Env } from '../sim/weather.ts';
import { TAU, mulberry } from '../sim/math.ts';
import { FOG_GLSL, HAZE_GLSL, PANO_GLSL, WAVE_GLSL } from './glsl.ts';
import type { Atmosphere } from './sky.ts';
import type { Wake } from './wake.ts';

const QUAD = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** Tile sizes of the two bands of small waves the mesh cannot carry, metres. */
const TILE = [4.3, 27];

/**
 * Small wind waves as animated, tileable slope maps. Every component fits the tile a whole number of
 * times and runs at its real speed. RG = slope, BA = slope squared, so mip levels keep the lost roughness.
 */
class Ripples {
  readonly rt: THREE.WebGLRenderTarget[]; private readonly mats: THREE.ShaderMaterial[]; private readonly scene = new THREE.Scene(); private readonly cam = new THREE.Camera(); private readonly quad: THREE.Mesh;
  private readonly w: { k: number[]; w: number[]; p: number[] }[]; private readonly N: number;
  constructor(high: boolean) {
    this.N = high ? 44 : 26; const px = high ? 256 : 128;
    this.rt = TILE.map(() => new THREE.WebGLRenderTarget(px, px, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: high ? 8 : 4 }));
    this.w = TILE.map((size, t) => {
      const rnd = mulberry(91 + t), [lo, hi] = t ? [0.42, 3.4] : [px > 128 ? 0.055 : 0.1, 0.5], k: number[] = [], w: number[] = [], p: number[] = [];
      for (let i = 0; i < this.N; i++) {
        // Waves run mostly along +x; the shader turns the tile with the wind.
        const L = hi * Math.pow(lo / hi, (i + rnd()) / this.N), spread = 0.5 + 0.9 * (i / this.N), a = (rnd() + rnd() - 1) * 1.35 * spread, n = size / L, nx = Math.round(Math.cos(a) * n), ny = Math.round(Math.sin(a) * n), kk = (TAU / size) * Math.hypot(nx, ny);
        k.push(nx, ny); w.push(Math.sqrt(9.81 * kk + 7.3e-5 * kk ** 3)); p.push(rnd() * TAU);
      }
      return { k, w, p };
    });
    this.mats = TILE.map((_, t) => new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { uK: { value: Array.from({ length: this.N }, (_q, i) => new THREE.Vector2(this.w[t].k[i * 2], this.w[t].k[i * 2 + 1])) }, uP: { value: new Array(this.N).fill(0) } }, vertexShader: QUAD, fragmentShader: `precision highp float; varying vec2 vUv; uniform vec2 uK[${this.N}]; uniform float uP[${this.N}];
      void main(){ vec2 s = vec2(0.0); for (int i = 0; i < ${this.N}; i++) { float a = 6.2831853 * dot(uK[i], vUv) + uP[i]; float c = cos(a); s += normalize(uK[i]) * (c + 0.35 * sin(2.0 * a)); } s *= ${Math.sqrt(1.75 / this.N).toFixed(4)}; gl_FragColor = vec4(s, s * s); }` }));
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mats[0]); this.quad.frustumCulled = false; this.scene.add(this.quad);
  }
  render(r: THREE.WebGLRenderer, t: number) {
    const old = r.getRenderTarget();
    this.rt.forEach((rt, i) => { const q = this.w[i], P = this.mats[i].uniforms.uP.value as number[]; for (let j = 0; j < this.N; j++) P[j] = (q.p[j] - q.w[j] * t) % TAU; this.quad.material = this.mats[i]; r.setRenderTarget(rt); r.render(this.scene, this.cam); });
    r.setRenderTarget(old);
  }
}

/** Foam lace: R = order in which the pattern fills in as foam gets denser, G = fine bubbles. Tileable, made once. */
function foamTexture(r: THREE.WebGLRenderer, px: number): THREE.Texture {
  const rt = new THREE.WebGLRenderTarget(px, px, { depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 });
  const m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, vertexShader: QUAD, fragmentShader: `precision highp float; varying vec2 vUv;
    vec2 h2(vec2 p, float n){ p = mod(p, n); return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
    float vn(vec2 x, float n){ x *= n; vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i, n).x, h2(i + vec2(1, 0), n).x, f.x), mix(h2(i + vec2(0, 1), n).x, h2(i + vec2(1, 1), n).x, f.x), f.y); }
    float edge(vec2 x, float n){ x *= n; vec2 i = floor(x), f = fract(x); float a = 9.0, b = 9.0; for (int u = -1; u <= 1; u++) for (int v = -1; v <= 1; v++) { vec2 g = vec2(u, v); float d = length(g + h2(i + g, n) - f); if (d < a) { b = a; a = d; } else b = min(b, d); } return b - a; }
    void main(){ vec2 w = vec2(vn(vUv, 6.0) + 0.5 * vn(vUv, 13.0), vn(vUv + 0.37, 6.0) + 0.5 * vn(vUv + 0.61, 13.0)) * 0.075; vec2 p = vUv + w;
      float l = 1.0 - smoothstep(0.0, 0.42, edge(p, 7.0)), l2 = 1.0 - smoothstep(0.0, 0.5, edge(p + 0.31, 17.0)), l3 = 1.0 - smoothstep(0.0, 0.6, edge(vUv + w * 0.4, 41.0));
      float big = vn(vUv, 4.0) * 0.6 + vn(vUv, 9.0) * 0.4;
      gl_FragColor = vec4(clamp(l * 0.42 + l2 * 0.26 + l3 * 0.14 + big * 0.34 - 0.06, 0.0, 1.0), vn(vUv, 150.0) * 0.5 + (1.0 - edge(vUv, 95.0)) * 0.5, big, 1.0); }` });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m), s = new THREE.Scene(), old = r.getRenderTarget(); q.frustumCulled = false; s.add(q); r.setRenderTarget(rt); r.render(s, new THREE.Camera()); r.setRenderTarget(old); m.dispose(); q.geometry.dispose();
  return rt.texture;
}

/** Boats mirrored in the water: a second, small view from below the surface. */
class Mirror {
  readonly rt: THREE.WebGLRenderTarget; readonly m = new THREE.Matrix4(); private readonly cam = new THREE.PerspectiveCamera(); private readonly w: number;
  constructor(high: boolean) { this.w = high ? 960 : 384; this.rt = new THREE.WebGLRenderTarget(this.w, this.w, { type: THREE.HalfFloatType, samples: high ? 4 : 0, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); }
  render(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, y: number, keep: Set<THREE.Object3D>) {
    const v = this.cam, h = Math.round(this.w / Math.max(0.5, cam.aspect)); if (this.rt.height !== h) this.rt.setSize(this.w, h);
    cam.updateMatrixWorld(); const e = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld), f = new THREE.Vector3(0, 0, -1).transformDirection(cam.matrixWorld), up = new THREE.Vector3(0, 1, 0).transformDirection(cam.matrixWorld);
    v.position.set(e.x, 2 * y - e.y, e.z); v.up.set(up.x, -up.y, up.z); v.lookAt(e.x + f.x, 2 * y - e.y - f.y, e.z + f.z); v.updateMatrixWorld(); v.projectionMatrix.copy(cam.projectionMatrix);
    this.m.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
    // Oblique near plane keeps everything under water out of the picture.
    const p = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(y - 0.03)).applyMatrix4(v.matrixWorldInverse), c = new THREE.Vector4(p.normal.x, p.normal.y, p.normal.z, p.constant), P = v.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(c.x) + P[8]) / P[0], (Math.sign(c.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]); c.multiplyScalar(2 / c.dot(q)); P[2] = c.x; P[6] = c.y; P[10] = c.z + 1; P[14] = c.w; v.projectionMatrixInverse.copy(v.projectionMatrix).invert();
    const vis = scene.children.map((o) => o.visible); for (const o of scene.children) if (!keep.has(o) && !(o as THREE.Light).isLight) o.visible = false;
    const old = r.getRenderTarget(), auto = r.shadowMap.autoUpdate, ca = r.getClearAlpha(); r.shadowMap.autoUpdate = false; r.setRenderTarget(this.rt); r.setClearAlpha(0); r.clear(); r.render(scene, v);
    r.setRenderTarget(old); r.setClearAlpha(ca); r.shadowMap.autoUpdate = auto; scene.children.forEach((o, i) => { o.visible = vis[i]; });
  }
}

export class Ocean {
  readonly mesh: THREE.Mesh;
  private readonly u; private readonly ripples: Ripples; private readonly mirror: Mirror;
  constructor(renderer: THREE.WebGLRenderer, atm: Atmosphere, wake: Wake, high: boolean) {
    this.ripples = new Ripples(high); this.mirror = new Mirror(high);
    const rings = high ? 230 : 150, seg = high ? 256 : 168, R0 = 0.35, R1 = 15000;
    const pos = new Float32Array((rings * seg + 1) * 3), cell = new Float32Array(rings * seg + 1), idx: number[] = [];
    // Even spacing near the boat, then geometric growth to the horizon.
    let r = R0; const grow = (rr: number) => Math.max(high ? 0.28 : 0.42, rr * ((Math.PI * 2) / seg) * (rr > 900 ? 3.2 : 1.1));
    cell[0] = R0;
    for (let i = 0; i < rings; i++) {
      const step = grow(r);
      if (i === rings - 1) r = R1;
      for (let j = 0; j < seg; j++) {
        const a = ((j + (i % 2) * 0.5) / seg) * Math.PI * 2, k = 1 + i * seg + j;
        pos[k * 3] = Math.cos(a) * r; pos[k * 3 + 2] = Math.sin(a) * r;
        cell[k] = Math.max(step, (r * Math.PI * 2) / seg);
        const j1 = (j + 1) % seg;
        if (i === 0) idx.push(0, 1 + j1, 1 + j);
        else {
          const a0 = 1 + (i - 1) * seg + j, a1 = 1 + (i - 1) * seg + j1, b0 = k, b1 = 1 + i * seg + j1;
          if (i % 2) idx.push(a0, a1, b0, a1, b1, b0); else idx.push(a0, b1, b0, a0, a1, b1);
        }
      }
      r += step;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('cell', new THREE.BufferAttribute(cell, 1));
    g.setIndex(idx);
    this.u = {
      ...atm.u,
      uOrigin: { value: new THREE.Vector2() },
      uRipA: { value: this.ripples.rt[0].texture }, uRipB: { value: this.ripples.rt[1].texture }, uFoam: { value: foamTexture(renderer, high ? 1024 : 512) },
      uRefl: { value: this.mirror.rt.texture }, uReflM: { value: this.mirror.m }, uReflOn: { value: 0 }, uReflY: { value: 0 },
      uDepth: { value: null as THREE.DataTexture | null },
      uWake: { value: wake.rt.texture }, uWakeO: { value: wake.origin }, uWakeS: { value: wake.size },
      uDrift: { value: new THREE.Vector2() }, uDrift2: { value: new THREE.Vector2() },
      uWind: { value: 6 }, uGust: { value: 0.2 }, uRain: { value: 0 }, uWindDir: { value: new THREE.Vector2(0, 1) }, uHs: { value: 0.5 },
    };
    // Pixels where the sea is in front are marked, so that foils below can be drawn through it.
    const mat = new THREE.ShaderMaterial({
      stencilWrite: true, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp, uniforms: this.u, defines: high ? { HIGH: 1, FINE: '280.0' } : { FINE: '0.0' },
      vertexShader: /* glsl */ `
        attribute float cell;
        uniform vec2 uOrigin; uniform sampler2D uDepth;
        varying vec3 vW; varying vec2 vP; varying vec2 vS; varying vec2 vMap; varying float vFold; varying float vAtt; varying float vY; varying float vVar;
        ${WAVE_GLSL}
        void main(){
          vec2 p = position.xz;
          vMap = (p + uOrigin) / ${(WORLD_HALF * 2).toFixed(1)} + 0.5;
          vec2 dm = texture2D(uDepth, vMap).rg;
          vec2 inb = step(vec2(0.0), vMap) * step(vMap, vec2(1.0));
          vAtt = mix(1.0, dm.g, inb.x * inb.y);
          vec3 d; gerstner(p, cell, vAtt, d, vS, vFold);
          vP = p; vY = d.y; float far = distance(cameraPosition, vec3(p.x + uOrigin.x, 0.0, p.y + uOrigin.y)); vVar = 0.0;
          for (int i = 2; i < NW; i++) { float a = uAmp[i] * uWave[i].z * vAtt; vVar += 0.5 * a * a * smoothstep(0.9, 2.1, uWave[i].z * max(cell * step(FINE, far), far * 0.003)); }
          vec3 w = vec3(p.x + d.x + uOrigin.x, d.y, p.y + d.z + uOrigin.y);
          vW = w;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec2 uOrigin, uDrift, uDrift2, uWakeO, uWindDir; uniform float uTime, uWakeS, uWind, uGust, uRain, uHs, uReflOn, uCover, uDay; uniform vec3 uSunDir, uSunCol, uSkyLight; uniform mat4 uReflM; uniform float uReflY;
        uniform sampler2D uRipA, uRipB, uFoam, uDepth, uWake, uNoise, uRefl;
        varying vec3 vW; varying vec2 vP; varying vec2 vS; varying vec2 vMap; varying float vFold; varying float vAtt; varying float vY; varying float vVar;
        ${WAVE_GLSL}
        ${PANO_GLSL}
        ${FOG_GLSL}
        ${HAZE_GLSL}
        // Slope map turned by an angle; the variance is close enough to even in all directions.
        void band(sampler2D t, vec2 p, vec2 dir, float size, float amp, inout vec2 s, inout float var) {
          vec4 q = texture2D(t, vec2(dot(p, dir), dot(p, vec2(-dir.y, dir.x))) / size);
          s += (dir * q.x + vec2(-dir.y, dir.x) * q.y) * amp; var += max(0.0, q.z + q.w - dot(q.xy, q.xy)) * amp * amp;
        }
        vec2 turn(vec2 d, float a) { float c = cos(a), s = sin(a); return vec2(c * d.x - s * d.y, s * d.x + c * d.y); }
        void main(){
          vec3 toCam = cameraPosition - vW; float dist = length(toCam); vec3 V = toCam / dist;
          vec2 slope = vS; float fold = vFold, var = 0.0;
          float foot = dist * 0.0016 / max(0.06, V.y);
          #ifdef HIGH
          if (dist < 280.0) { vec3 dd; vec2 s2; float f2; gerstner(vP, max(0.05, dist * 0.003), vAtt, dd, s2, f2); float k = smoothstep(280.0, 160.0, dist); slope = mix(slope, s2, k); fold = mix(fold, f2, k); }
          #endif
          // Big waves too fine for this distance become roughness.
          var += max(vVar, 0.0); // multisampling can extrapolate below zero at the rim
          // Gusts: the same field the sails feel, drawn as cat's paws.
          vec2 X = vW.xz - uDrift, X2 = vW.xz - uDrift2;
          float gust = 0.62 * (texture2D(uNoise, X / 1100.0).r * 2.0 - 1.0) + 0.38 * (texture2D(uNoise, X2 / 370.0 + vec2(0.37, 0.11)).r * 2.0 - 1.0);
          float local = uWind * max(0.25, 1.0 + uGust * gust * 1.7) * mix(0.45, 1.0, smoothstep(0.1, 0.6, vAtt));
          // Cox and Munk: mean square slope grows with the wind.
          float mss = 0.0012 + 0.0030 * local;
          float shade = 0.0; vec2 wk = vec2(0.0); vec2 wuv = (vW.xz - uWakeO) / uWakeS + 0.5; vec2 wg = vec2(0.0);
          if (wuv.x > 0.0 && wuv.x < 1.0 && wuv.y > 0.0 && wuv.y < 1.0) {
            float edge = smoothstep(0.5, 0.42, max(abs(wuv.x - 0.5), abs(wuv.y - 0.5))); vec3 wt = texture2D(uWake, wuv).rgb * edge; wk = wt.rg; shade = wt.b;
            float e = 1.5 / 512.0; wg = vec2(texture2D(uWake, wuv + vec2(e, 0.0)).r - texture2D(uWake, wuv - vec2(e, 0.0)).r, texture2D(uWake, wuv + vec2(0.0, e)).r - texture2D(uWake, wuv - vec2(0.0, e)).r) * edge;
          }
          // Churned water behind a boat lies flatter to the wind but rougher up close.
          float calm = 1.0 - 0.45 * wk.g;
          float aA = sqrt(mss * 0.46) * calm, aB = sqrt(mss * 0.34) * calm;
          band(uRipA, vW.xz, uWindDir, ${TILE[0].toFixed(1)}, aA * 0.8, slope, var); band(uRipA, vW.xz + 7.7, turn(uWindDir, 0.55), ${(TILE[0] * 2.37).toFixed(2)}, aA * 0.6, slope, var);
          band(uRipB, vW.xz, turn(uWindDir, -0.18), ${TILE[1].toFixed(1)}, aB * 0.8, slope, var); band(uRipB, vW.xz + 31.0, turn(uWindDir, 0.42), ${(TILE[1] * 2.73).toFixed(2)}, aB * 0.6, slope, var);
          slope -= wg * 0.55; { vec2 s0 = vec2(0.0); float v0 = 0.0; band(uRipA, vW.zx * 1.3, vec2(0.8, 0.6), ${TILE[0].toFixed(1)}, 0.16 * wk.g, s0, v0); slope += s0; var += v0; }
          if (uRain > 0.01) {
            // Rings from single drops close by, plain roughness further out.
            float near = exp(-dist / 22.0); for (int i = 0; i < 2; i++) { vec2 q = vW.xz * (3.1 + float(i) * 1.7) + float(i) * 9.3, c = floor(q), f = fract(q) - 0.5; float h = fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5), tt = uTime * 1.7 + h * 9.0, a = fract(tt), h2 = fract(h * 91.7 + floor(tt) * 0.618); f -= (vec2(h2, fract(h2 * 57.3)) - 0.5) * 0.5; float d = length(f), w = sin((d - a * 0.42) * 62.0) * exp(-pow((d - a * 0.42) * 16.0, 2.0)) * (1.0 - a) * step(h2, uRain); slope += f / max(d, 0.02) * w * 0.5 * near; }
            var += 0.012 * uRain;
          }
          vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
          // Facets turned away are hidden by the ones in front.
          float ndv = dot(N, V); if (ndv < 0.03) { N = normalize(N + V * (0.03 - ndv)); ndv = 0.03; }
          float sg = sqrt(var), sun = max(uSunDir.y, 0.0);
          vec3 Rf = reflect(-V, N); Rf.y = abs(Rf.y); Rf = normalize(Rf + vec3(0.0, sg * 0.75 * (1.0 - Rf.y) + 0.004, 0.0));
          float F = 0.02 + 0.98 * pow(1.0 - ndv, 5.0 * exp(-2.69 * sg)) / (1.0 + 22.7 * pow(sg, 1.5));
          vec3 sky = min(skyAt(Rf, clamp(1.6 + log2(1.0 + sg * 42.0), 0.0, 5.5)), vec3(9.0));
          if (uReflOn > 0.0) {
            // The picture stretches down the wave faces the way real reflections do.
            float amp = min(2.6, 0.35 + dist * 0.09); vec4 acc = vec4(0.0);
            for (int i = 0; i < 3; i++) { float o = (float(i) - 1.0) * sg * 0.8; vec4 q = uReflM * vec4(vW.x + N.x * amp + V.x * o * amp, uReflY, vW.z + N.z * amp + V.z * o * amp, 1.0); vec2 r = q.xy / q.w; vec2 in2 = smoothstep(vec2(0.0), vec2(0.03), r) * smoothstep(vec2(0.0), vec2(0.03), 1.0 - r); acc += textureLod(uRefl, r, clamp(sg * 14.0, 0.0, 3.0)) * in2.x * in2.y; }
            acc /= 3.0; sky = sky * (1.0 - acc.a * uReflOn) + acc.rgb * uReflOn;
          }
          // Light that went in and came back out.
          vec2 dm = texture2D(uDepth, vMap).rg; vec2 inb = step(vec2(0.002), vMap) * step(vMap, vec2(0.998));
          float depth = mix(32.0, max(-dm.r + vY * 0.5, 0.0), inb.x * inb.y);
          vec3 down = uSunCol * sun * 0.318 * (1.0 - 0.93 * smoothstep(0.55, 1.0, uCover)) * (1.0 - 0.85 * shade) + uSkyLight * (1.0 - 0.45 * shade);
          vec3 deep = vec3(0.0035, 0.0165, 0.0215), refr = refract(-V, N, 0.75);
          vec3 sand = vec3(0.42, 0.36, 0.25), att = exp(-vec3(0.62, 0.16, 0.19) * depth * (1.0 + 1.0 / max(0.35, -refr.y)));
          float ca = texture2D(uRipB, vW.xz / 9.0 + slope * 0.08).x; sand *= 1.0 + 0.55 * ca * exp(-depth * 0.5) * (1.0 - uCover);
          vec3 murk = mix(deep, vec3(0.012, 0.068, 0.062), exp(-depth * 0.14));
          vec3 body = mix(murk, sand, att) * down;
          float lift = clamp(vY / max(uHs, 0.15) + 0.25, 0.0, 1.5), away = pow(max(0.0, dot(normalize(-V.xz + 1e-4), normalize(uSunDir.xz + 1e-4))), 3.0) * (1.0 - V.y);
          body += vec3(0.004, 0.036, 0.030) * down * lift * (0.35 + smoothstep(0.02, 0.3, length(slope)) * 0.9) * vAtt;
          body += vec3(0.006, 0.062, 0.050) * uSunCol * away * lift * max(0.0, 0.25 + 2.0 * dot(slope, normalize(uSunDir.xz + 1e-4))) * (1.0 - uCover * 0.85) * 0.55 * vAtt;
          vec3 c = body * (1.0 - F) + sky * F;
          // Sun glitter from the slopes that are too small to see.
          vec3 H = normalize(V + uSunDir); float hy = max(H.y, 0.05); vec2 hs = -H.xz / hy + vec2(0.0); vec2 ds = hs - (-N.xz / max(N.y, 0.05)); float s2 = 2.0 * max(var * 0.5, 0.00035);
          float pdf = exp(-dot(ds, ds) / s2) / (3.14159 * s2), Fh = 0.02 + 0.98 * pow(1.0 - max(dot(H, V), 0.0), 5.0);
          vec3 glint = uSunCol * min(pdf * Fh / (4.0 * hy * hy * hy * hy * max(ndv, 0.08)), 55.0) * smoothstep(-0.01, 0.05, uSunDir.y) * (1.0 - 0.985 * smoothstep(0.45, 0.95, uCover)) * (1.0 - 0.9 * shade);
          c += glint;
          // Foam: breaking crests, the lace they leave, wakes and surf.
          vec2 fp = vW.xz - uWindDir * uTime * 0.25; vec4 f1 = texture2D(uFoam, fp / 5.3), f2 = texture2D(uFoam, fp.yx / 17.0 + 0.3), f3 = texture2D(uFoam, fp / 71.0);
          float order = f1.r * 0.62 + f2.r * 0.38, caps = smoothstep(5.0, 16.0, local);
          float crest = smoothstep(0.62 - 0.30 * caps, 1.0 - 0.26 * caps, fold + (f3.b - 0.5) * 0.9) * caps;
          float trail = smoothstep(0.05, 0.75, fold + (f3.r - 0.42) * 1.8) * caps * caps * 0.42;
          vec2 al = vec2(dot(vW.xz, uWindDir) / 60.0, dot(vW.xz, vec2(-uWindDir.y, uWindDir.x)) / 9.0);
          float streak = caps * caps * caps * smoothstep(0.45, 0.8, texture2D(uFoam, al).b) * 0.38;
          float surf = smoothstep(1.5, 0.05, depth + sin(uTime * 0.8 + depth * 3.0 + f3.b * 6.0) * 0.3);
          float want = max(max(crest, trail), max(streak, max(surf * 0.95, wk.r * 1.15)));
          float foam = smoothstep(1.0 - want, 1.0 - want + 0.24, order * 0.92 + 0.04) * smoothstep(0.02, 0.16, want);
          foam = mix(foam, want * want * 0.85, smoothstep(0.6, 2.4, foot));
          vec3 fN = normalize(N + vec3(f1.g - 0.5, 0.0, f2.g - 0.5) * 0.5);
          vec3 fc = 0.78 * (uSunCol * 0.318 * max(0.0, dot(fN, uSunDir)) * (1.0 - 0.95 * smoothstep(0.55, 1.0, uCover)) + uSkyLight) * (0.78 + 0.3 * f1.g);
          // Bubbles below the surface tint the water around the foam.
          c += vec3(0.02, 0.10, 0.09) * down * smoothstep(0.05, 0.9, want) * (1.0 - F);
          c = mix(c, fc, clamp(foam, 0.0, 1.0) * 0.94);
          c = mix(c, hazeAt(-V), fogAmount(dist));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 10;
  }

  setMap(map: DepthMap) {
    const N = DepthMap.N, d = new Float32Array(N * N * 4);
    for (let i = 0; i < N * N; i++) { d[i * 4] = map.depth[i]; d[i * 4 + 1] = map.shelter[i]; }
    // Half floats filter linearly on every WebGL2 device.
    const h = new Uint16Array(d.length); for (let i = 0; i < d.length; i++) h[i] = THREE.DataUtils.toHalfFloat(d[i]);
    const t = new THREE.DataTexture(h, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
    t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
    this.u.uDepth.value?.dispose(); this.u.uDepth.value = t;
  }

  /** Mirror the given boats in a surface at height y. */
  reflect(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, y: number, keep: Set<THREE.Object3D>) {
    const on = keep.size > 0 && cam.position.y > y + 0.2; this.u.uReflOn.value = on ? 1 : 0; this.u.uReflY.value = y; if (on) this.mirror.render(r, scene, cam, y, keep);
  }

  update(r: THREE.WebGLRenderer, env: Env, focus: THREE.Vector3) {
    this.ripples.render(r, env.t);
    const u = this.u, w = env.now;
    u.uOrigin.value.set(focus.x, focus.z);
    // Same wrap for every scale so the pattern never jumps.
    u.uDrift.value.set(env.driftX, env.driftZ); u.uDrift2.value.set(env.driftX * 1.25, env.driftZ * 1.25);
    u.uWind.value = w.wind; u.uGust.value = w.gust; u.uRain.value = w.rain; u.uHs.value = env.waves.hs;
    u.uWindDir.value.set(Math.sin(env.meanFrom), -Math.cos(env.meanFrom)).multiplyScalar(-1);
  }
}
