import * as THREE from 'three';
import { DepthMap, WORLD_HALF } from '../sim/world.ts';
import type { Env } from '../sim/weather.ts';
import { vnoise } from '../sim/math.ts';
import { FOG_GLSL, SKY_GLSL, WAVE_GLSL } from './glsl.ts';
import type { Atmosphere } from './sky.ts';
import type { Wake } from './wake.ts';

function rippleTexture(): THREE.DataTexture {
  const N = 256, h = new Float32Array(N * N), d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0;
    for (const [f, a] of [[8, 1], [17, 0.6], [34, 0.32], [64, 0.16]]) v += a * (1 - Math.abs(vnoise((x / N) * f, (y / N) * f, 31 + f, f)));
    h[y * N + x] = v;
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, dx = h[y * N + ((x + 1) % N)] - h[y * N + ((x + N - 1) % N)], dy = h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x];
    let foam = 0;
    for (const [f, a] of [[12, 0.5], [27, 0.3], [55, 0.2]]) foam += a * Math.abs(vnoise((x / N) * f, (y / N) * f, 91 + f, f));
    d[i * 4] = Math.max(0, Math.min(255, 128 - dx * 300)); d[i * 4 + 1] = Math.max(0, Math.min(255, 128 - dy * 300));
    d[i * 4 + 2] = Math.max(0, Math.min(255, h[i] * 120)); d[i * 4 + 3] = Math.min(255, foam * 620);
  }
  const t = new THREE.DataTexture(d, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

export class Ocean {
  readonly mesh: THREE.Mesh;
  private readonly u;
  constructor(atm: Atmosphere, wake: Wake, high: boolean) {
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
      uRipple: { value: rippleTexture() },
      uDepth: { value: null as THREE.DataTexture | null },
      uWake: { value: wake.rt.texture }, uWakeO: { value: wake.origin }, uWakeS: { value: wake.size },
      uDrift: { value: new THREE.Vector2() }, uDrift2: { value: new THREE.Vector2() },
      uWind: { value: 6 }, uGust: { value: 0.2 }, uRain: { value: 0 }, uWindDir: { value: new THREE.Vector2(0, 1) }, uHs: { value: 0.5 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, defines: high ? { HIGH: 1 } : {},
      vertexShader: /* glsl */ `
        attribute float cell;
        uniform vec2 uOrigin; uniform sampler2D uDepth;
        varying vec3 vW; varying vec2 vP; varying vec2 vS; varying vec2 vMap; varying float vFold; varying float vAtt; varying float vY; varying float vCell;
        ${WAVE_GLSL}
        void main(){
          vec2 p = position.xz;
          vMap = (p + uOrigin) / ${(WORLD_HALF * 2).toFixed(1)} + 0.5;
          vec2 dm = texture2D(uDepth, vMap).rg;
          vec2 inb = step(vec2(0.0), vMap) * step(vMap, vec2(1.0));
          vAtt = mix(1.0, dm.g, inb.x * inb.y);
          vec3 d; gerstner(p, cell, vAtt, d, vS, vFold);
          vP = p; vY = d.y; vCell = cell;
          vec3 w = vec3(p.x + d.x + uOrigin.x, d.y, p.y + d.z + uOrigin.y);
          vW = w;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec2 uOrigin, uDrift, uDrift2, uWakeO, uWindDir; uniform float uTime, uWakeS, uWind, uGust, uRain, uHs;
        uniform sampler2D uRipple, uDepth, uWake;
        varying vec3 vW; varying vec2 vP; varying vec2 vS; varying vec2 vMap; varying float vFold; varying float vAtt; varying float vY; varying float vCell;
        ${WAVE_GLSL}
        ${SKY_GLSL}
        ${FOG_GLSL}
        vec2 rip(vec2 uv){ return texture2D(uRipple, uv).rg * 2.0 - 1.0; }
        void main(){
          vec3 toCam = cameraPosition - vW; float dist = length(toCam); vec3 V = toCam / dist;
          vec2 slope = vS; float fold = vFold;
          #ifdef HIGH
          if (dist < 260.0) { vec3 dd; vec2 s2; float f2; gerstner(vP, max(0.05, dist * 0.004), vAtt, dd, s2, f2); float k = smoothstep(260.0, 160.0, dist); slope = mix(slope, s2, k); fold = mix(fold, f2, k); }
          #endif
          // Gusts: the same field the sails feel, drawn as cat's paws.
          vec2 X = vW.xz - uDrift, X2 = vW.xz - uDrift2;
          float gust = 0.62 * (texture2D(uNoise, X / 1100.0).r * 2.0 - 1.0) + 0.38 * (texture2D(uNoise, X2 / 370.0 + vec2(0.37, 0.11)).r * 2.0 - 1.0);
          float local = uWind * max(0.25, 1.0 + uGust * gust * 1.5) * mix(0.45, 1.0, smoothstep(0.1, 0.6, vAtt));
          float rough = clamp(local / 13.0, 0.06, 1.0);
          vec2 fl = uWindDir * uTime;
          float n1 = exp(-dist / 60.0), n2 = exp(-dist / 380.0);
          vec2 r = rip(vW.xz * 0.21 + fl * 0.10) * 0.5 * n1 + rip(vW.zx * 0.083 - fl.yx * 0.045) * 0.7 * n2 + rip(vW.xz * 0.019 + fl * 0.012) * 0.75;
          vec2 wk = vec2(0.0); vec2 wuv = (vW.xz - uWakeO) / uWakeS + 0.5;
          if (wuv.x > 0.0 && wuv.x < 1.0 && wuv.y > 0.0 && wuv.y < 1.0) {
            wk = texture2D(uWake, wuv).rg;
            float e = 1.0 / 512.0;
            vec2 gr = vec2(texture2D(uWake, wuv + vec2(e, 0.0)).r - texture2D(uWake, wuv - vec2(e, 0.0)).r, texture2D(uWake, wuv + vec2(0.0, e)).r - texture2D(uWake, wuv - vec2(0.0, e)).r);
            slope -= gr * 0.6;
          }
          slope += r * (0.05 + 0.24 * rough);
          if (uRain > 0.01) { vec2 q = vW.xz * 2.3; float tt = floor(uTime * 14.0); slope += (rip(q + tt * vec2(0.37, 0.71)) * uRain * 0.28) * n1; }
          vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
          float ndv = max(dot(N, V), 0.02);
          // Unresolved slopes lift the reflected ray at distance.
          float spread = rough * (0.10 + 0.22 * (1.0 - n2));
          vec3 Rf = reflect(-V, N); Rf.y = abs(Rf.y) + spread * 0.55; Rf = normalize(Rf);
          float F = 0.02 + 0.98 * pow(1.0 - ndv, 5.0) * mix(1.0, 0.62, rough);
          vec3 sky = skyBase(Rf);
          vec4 cl = clouds(Rf); sky = mix(sky, cl.rgb, cl.a * mix(0.45, 0.8, uCover));
          // Water body.
          float light = 0.10 + 0.90 * uDay; light *= mix(1.0, 0.55, uCover);
          vec2 dm = texture2D(uDepth, vMap).rg; vec2 inb = step(vec2(0.002), vMap) * step(vMap, vec2(0.998));
          float depth = mix(32.0, max(-dm.r + vY * 0.5, 0.0), inb.x * inb.y);
          vec3 deep = mix(vec3(0.004, 0.030, 0.052), vec3(0.010, 0.038, 0.046), uCover);
          vec3 body = deep * light * 1.25;
          float sun = max(uSunDir.y, 0.0);
          float back = pow(max(dot(-V, normalize(vec3(uSunDir.x, 0.15, uSunDir.z))), 0.0), 3.0);
          float crest = clamp(vY / max(uHs, 0.12) + 0.35, 0.0, 1.4);
          body += vec3(0.010, 0.105, 0.092) * light * crest * (0.22 + 1.4 * back * (1.0 - uCover * 0.8)) * mix(0.5, 1.0, vAtt);
          float shal = exp(-depth * 0.33);
          body = mix(body, vec3(0.055, 0.30, 0.27) * light * 0.85, shal * 0.85);
          body = mix(body, vec3(0.34, 0.31, 0.20) * light * 0.8, exp(-depth * 1.5) * 0.85);
          vec3 c = mix(body, sky, F);
          // Sun glitter.
          vec3 H = normalize(V + uSunDir); float nh = max(dot(N, H), 0.0);
          float m = mix(0.045, 0.17, rough) + 0.10 * (1.0 - n2); float m2 = m * m;
          float t2 = (1.0 - nh * nh) / max(nh * nh, 1e-4);
          float D = exp(-t2 / m2) / (3.1416 * m2 * nh * nh * nh * nh + 1e-5);
          float Fh = 0.02 + 0.98 * pow(1.0 - max(dot(H, V), 0.0), 5.0);
          float spark = smoothstep(0.30, 0.85, texture2D(uRipple, vW.xz * 0.55 + fl * 0.09).b) * n1 + 0.45 * (1.0 - n1);
          c += uSunCol * min(D * Fh * 0.25 / max(ndv, 0.12), 9.0) * spark * smoothstep(-0.02, 0.08, uSunDir.y) * (1.0 - 0.96 * smoothstep(0.45, 0.95, uCover));
          // Foam: breaking crests, wakes, surf.
          float ft = texture2D(uRipple, vW.xz * 0.17 + fl * 0.02).a, ft2 = texture2D(uRipple, vW.zx * 0.047 - fl.yx * 0.01).a;
          float caps = smoothstep(5.5, 15.0, local);
          float br = smoothstep(0.92 - 0.42 * caps, 1.15 - 0.30 * caps, fold + ft2 * 0.5) * caps * smoothstep(0.1, 0.65, ft * ft2 * 2.4) * mix(1.0, 0.55, smoothstep(100.0, 900.0, dist));
          float streak = caps * caps * smoothstep(0.52, 0.95, texture2D(uRipple, vec2(dot(vW.xz, uWindDir) * 0.012, dot(vW.xz, vec2(-uWindDir.y, uWindDir.x)) * 0.09)).a) * 0.32;
          float surf = smoothstep(1.7, 0.1, depth + sin(uTime * 0.8 + depth * 3.0 + ft2 * 6.0) * 0.35) * smoothstep(0.12, 0.5, ft + 0.15);
          float wf = smoothstep(0.10, 0.85, wk.r * (0.65 + 0.9 * ft)) ;
          float foam = clamp(br + streak + surf * 0.8 + wf, 0.0, 1.0);
          vec3 fc = (uSunCol * 0.17 * (0.35 + 0.65 * sun) * (1.0 - 0.8 * uCover) + uHorizon * 0.62 + uZenith * 0.5);
          c = mix(c, fc, foam * 0.92);
          c = mix(c, uFogCol, fogAmount(dist));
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

  update(env: Env, focus: THREE.Vector3) {
    const u = this.u, w = env.now;
    u.uOrigin.value.set(focus.x, focus.z);
    // Same wrap for every scale so the pattern never jumps.
    u.uDrift.value.set(env.driftX, env.driftZ); u.uDrift2.value.set(env.driftX * 1.25, env.driftZ * 1.25);
    u.uWind.value = w.wind; u.uGust.value = w.gust; u.uRain.value = w.rain; u.uHs.value = env.waves.hs;
    u.uWindDir.value.set(Math.sin(env.meanFrom), -Math.cos(env.meanFrom)).multiplyScalar(-1);
  }
}
