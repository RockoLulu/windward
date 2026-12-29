import * as THREE from 'three';
import type { Env } from '../sim/weather.ts';
import type { RegionId } from '../sim/world.ts';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { WAVES } from '../sim/waves.ts';
import { SkyPanorama } from './clouds.ts';
import { FOG_GLSL, HAZE_GLSL, PANO_GLSL } from './glsl.ts';
import { AURORA_GLSL, Aurora } from './aurora.ts';
import { LOOKS, type Look } from './realm.ts';

type RGB = [number, number, number];
const C = (r: number, g: number, b: number) => new THREE.Color(r, g, b);

// The same air as ATMO_GLSL, for the light that reaches the boats.
const RE = 6360, RA = 6420, BR: RGB = [5.8e-3, 13.5e-3, 33.1e-3], BO: RGB = [0.65e-3, 1.88e-3, 0.085e-3], SUN = 5.6;
const dens = (h: number): RGB => [Math.exp(-h / 8), Math.exp(-h / 1.2), Math.max(0, 1 - Math.abs(h - 25) / 15)];
function through(px: number, py: number, pz: number, d: THREE.Vector3, haze: number): RGB {
  const b = px * d.x + py * d.y + pz * d.z, r2 = px * px + py * py + pz * pz, c = Math.sqrt(Math.max(0, r2 - b * b)), vis = b > 0 ? 1 : smooth(RE - 6, RE + 14, c);
  const t = (-b + Math.sqrt(Math.max(0, b * b - r2 + RA * RA))) / 6, o = [0, 0, 0];
  for (let i = 0; i < 6; i++) { const s = t * (i + 0.5), k = dens(Math.max(0, Math.hypot(px + d.x * s, py + d.y * s, pz + d.z * s) - RE)); for (let a = 0; a < 3; a++) o[a] += k[a] * t; }
  return [0, 1, 2].map((a) => vis * Math.exp(-(BR[a] * o[0] + 0.0044 * haze * o[1] + BO[a] * o[2]))) as RGB;
}
function air(d: THREE.Vector3, sun: THREE.Vector3, haze: number): RGB {
  const y0 = RE + 0.02, b = y0 * d.y, T = -b + Math.sqrt(Math.max(0, b * b - y0 * y0 + RA * RA)), mu = d.dot(sun), g = 0.77, up = smooth(-0.12, 0.25, sun.y) * 0.32, tint = [0.9, 1, 1.12];
  const pr = 0.0596831 * (1 + mu * mu), pm = (0.0795775 * (1 - g * g)) / (1 + g * g - 2 * g * mu) ** 1.5, L: RGB = [0, 0, 0], o = [0, 0, 0]; let last = 0;
  for (let i = 1; i <= 12; i++) {
    const t = T * (i / 12) ** 2, ds = t - last, s = last + ds / 2; last = t;
    const x = d.x * s, y = y0 + d.y * s, z = d.z * s, k = dens(Math.hypot(x, y, z) - RE).map((q) => q * ds), S = through(x, y, z, sun, haze);
    for (let a = 0; a < 3; a++) {
      const ext = Math.exp(-(BR[a] * (o[0] + k[0] / 2) + 0.0044 * haze * (o[1] + k[1] / 2) + BO[a] * (o[2] + k[2] / 2))), m = (0.055 + 0.25 * S[a]) * tint[a] * up;
      L[a] += ext * (BR[a] * k[0] * (pr * S[a] + m * 0.35) + 0.004 * haze * k[1] * (pm * S[a] + m * 0.12));
    }
    for (let a = 0; a < 3; a++) o[a] += k[a];
  }
  return L.map((v) => v * SUN) as RGB;
}

/** How far the air of a region carries the eye, and how much of the fair-weather cloud it gets. Thick weather is the same everywhere. */
const STARS = (r: RegionId) => (LOOKS as Partial<Record<RegionId, Look>>)[r]?.stars ?? 0, clarity = (r: RegionId) => (LOOKS as Partial<Record<RegionId, Look>>)[r]?.air ?? AIR[r]!;
const AIR: Partial<Record<RegionId, [clear: number, cloud: number]>> = { sweden: [1, 1], norway: [1.7, 1.05], denmark: [1.15, 1.1], schlei: [1.1, 1.1], caribbean: [1.5, 0.95], mediterranean: [1.45, 0.4] };

/** Uniforms shared by sky and water, plus the matching three.js lights and fog. */
export class Atmosphere {
  readonly u = {
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: C(1, 1, 1) }, uSkyLight: { value: C(0.3, 0.4, 0.5) }, uNight: { value: C(0, 0, 0) },
    uCloudSun: { value: C(1, 1, 1) }, uAmbTop: { value: C(1, 1, 1) }, uAmbLow: { value: C(1, 1, 1) },
    uCover: { value: 0 }, uStorm: { value: 0 }, uHaze: { value: 1 }, uVisKm: { value: 40 }, uDay: { value: 1 }, uFlash: { value: 0 },
    uNoise: { value: null as THREE.Texture | null }, uPano: { value: null as THREE.Texture | null }, uRing: { value: null as THREE.Texture | null },
    uCloudOff: { value: new THREE.Vector2() }, /** Height of the eye of somebody who flies, kilometres. */ uEyeKm: { value: 0 }, /** How far below the level the horizon lies, as a slope. */ uDip: { value: 0 }, /** 1 for a glider: overhead there are only the clouds that have a place, because she looks for the lift under them. */ uSoar: { value: 0 }, /** In the middle of a closed deck: 1, and there is nothing but grey. */ uMurk: { value: 0 },
    /** Light of the sand in the air, and how much of it there is. */ uSand: { value: new THREE.Vector4() }, /** How many more stars the dry air lets through. */ uStars: { value: 0 }, /** Polar lights as a panorama; how bright, and 1 in the south. */ uAurora: { value: null as THREE.Texture | null }, uAurK: { value: new THREE.Vector2() },
    uFogDensity: { value: 0.0001 }, uVeil: { value: 0 }, uFogCol: { value: C(0.5, 0.6, 0.7) },
    uWave: { value: Array.from({ length: WAVES }, () => new THREE.Vector4()) },
    uAmp: { value: new Array(WAVES).fill(0) as number[] },
    uTime: { value: 0 }, uHsea: { value: 0.5 },
    /** Where mountains keep the sun out, over the whole land grid, and 1 / its side, share of sun where the boats are. */
    uShade: { value: null as THREE.Texture | null }, uShadeK: { value: new THREE.Vector3(1, 1, 1) },
  };
  readonly noShade = (() => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.needsUpdate = true; return t; })();
  /** Mountains for the water to mirror, and how much sun they leave the boats. */
  farLand: THREE.Scene | null = null; landSun = 1; readonly focus = new THREE.Vector3();
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0x223344, 0);
  readonly fog = new THREE.FogExp2(0xffffff, 0.0001);
  readonly dome: THREE.Mesh;
  private readonly pmrem: THREE.PMREMGenerator; private readonly pano: SkyPanorama; private readonly renderer: THREE.WebGLRenderer;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private readonly envScene = new THREE.Scene();
  private stale = true; private turns = 0; private lightKey = ''; private readonly skyMean = C(0, 0, 0); private readonly rim = C(0, 0, 0);
  private nextBolt = 6; private flash = 0;
  /** Called with distance (m) when lightning strikes. */
  onThunder: (dist: number) => void = () => {};
  day = 1; exposure = 0; get billows() { return this.pano.billows; }

  private lights: Aurora | null = null; private readonly high0: boolean;
  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, shadowSize: number, high: boolean) {
    this.high0 = high;
    this.renderer = renderer; this.u.uShade.value = this.noShade; this.pmrem = new THREE.PMREMGenerator(renderer); this.pano = new SkyPanorama(renderer, high, this.u); this.u.uPano.value = this.pano.mix.texture; this.u.uRing.value = this.pano.ring.texture;
    const vertexShader = 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }';
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...this.u, ...this.pano.u }, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false, vertexShader,
      fragmentShader: `varying vec3 vD; uniform sampler2D uA, uB; uniform sampler2D uAurora, uNoise; uniform vec2 uAurK; uniform float uDip, uTime, uMix, uStars, uDay, uFlash, uCover, uVisKm, uMurk; uniform vec4 uSand; uniform vec3 uSunDir, uSunCol; ${PANO_GLSL} ${FOG_GLSL} ${HAZE_GLSL}
        ${high ? AURORA_GLSL : ''}
        float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        void main(){
          vec3 d = normalize(vD), b = d;
          // The low sky comes down with the horizon, the high one stays.
          if (uDip > 0.0) { float l = max(length(d.xz), 1e-4); b = normalize(vec3(d.x, d.y + l * uDip * exp(-3.0 * max(0.0, d.y / l + uDip)), d.z)); }
          vec2 q = panoUv(b); q.y = clamp(q.y, 0.002, 0.998);
          vec2 px = 0.8 / vec2(textureSize(uA, 0)); vec4 s = vec4(0.0);
          for (int i = 0; i < 4; i++) { vec2 o = vec2(0.92, 0.38); if (i == 1) o = vec2(0.38, -0.92); if (i == 2) o = vec2(-0.92, -0.38); if (i == 3) o = vec2(-0.38, 0.92); vec2 r = vec2(q.x, clamp(q.y + o.y * px.y, 0.002, 0.998)) + vec2(o.x * px.x, 0.0); s += 0.25 * mix(textureLod(uA, r, 0.0), textureLod(uB, r, 0.0), uMix); }
          vec3 c = s.rgb;
          float mu = dot(d, uSunDir), r = acos(clamp(mu, -1.0, 1.0)) / 0.0062;
          // Disc with limb darkening, dimmed by whatever cloud is in front.
          c += uSunCol * 90.0 * smoothstep(1.05, 0.95, r) * (0.45 + 0.55 * sqrt(max(0.0, 1.0 - r * r))) * pow(s.a, 3.0) * step(0.0, d.y);
          if (uAurK.x > 0.0 && d.y > 0.0) c += ${high ? 'aurora(d, uTime, uAurK.y, 34.0)' : 'textureLod(uAurora, q, 0.0).rgb'} * uAurK.x * s.a;
          float night = 1.0 - smoothstep(0.0, 0.5, uDay);
          if (night > 0.0 && d.y > 0.0) {
            vec3 g = floor(d * 210.0); float st = h31(g), rr = length(fract(d * 210.0) - 0.5);
            c += vec3(0.8, 0.86, 1.0) * step(0.995, st) * smoothstep(0.42, 0.0, rr) * night * s.a * smoothstep(0.02, 0.3, d.y) * 0.22 * pow(fract(st * 913.0), 3.0);
            // Away from towns and damp air: many more faint ones, and the Milky Way.
            if (uStars > 0.0) { vec3 g2 = floor(d * 430.0); float s2 = h31(g2 + 5.0), r2 = length(fract(d * 430.0) - 0.5), b = dot(d, vec3(0.62, 0.36, -0.697)), al = atan(dot(d, vec3(0.747, 0.0, 0.6648)), dot(d, vec3(-0.2393, 0.9329, 0.2689))) / 6.2831853;
              // Clouds of stars along the band, with ragged dust down its middle.
              vec2 w = vec2(al, b / 6.2831853); float n1 = textureLod(uNoise, w * 3.0, 0.0).r, n2 = textureLod(uNoise, w * 8.0 + 0.3, 0.0).r, n3 = textureLod(uNoise, w * 21.0 + 0.7, 0.0).r, cl = 0.5 * n1 + 0.3 * n2 + 0.2 * n3, bb = b + 0.12 * (n1 - 0.5), band = exp(-bb * bb * 26.0), rift = smoothstep(0.42, 0.62, 0.45 * n2 + 0.35 * n1 + 0.2 * n3) * exp(-bb * bb * 150.0), low = smoothstep(0.02, 0.35, d.y) * night * s.a * uStars;
              c += vec3(0.86, 0.9, 1.0) * step(0.985 - 0.02 * band, s2) * smoothstep(0.45, 0.0, r2) * 0.075 * pow(fract(s2 * 713.0), 2.0) * low + vec3(0.8, 0.82, 0.95) * band * smoothstep(0.2, 0.8, cl) * (1.0 - 0.75 * rift) * 0.013 * low; }
            vec3 md = normalize(vec3(-uSunDir.x, 0.55, -uSunDir.z)); float mm = acos(clamp(dot(d, md), -1.0, 1.0)) / 0.0085;
            float seas = 0.75 + 0.25 * smoothstep(0.3, 0.6, h31(floor(d * 900.0)) * 0.15 + 0.5 + 0.35 * sin(d.x * 700.0) * sin(d.y * 520.0 + 1.0));
            c += vec3(1.0, 0.97, 0.9) * (smoothstep(1.03, 0.97, mm) * 0.32 * seas + 0.006 * exp(-mm * 0.12)) * night * s.a;
          }
          c += vec3(0.55, 0.62, 0.9) * uFlash * (1.0 - s.a * 0.8) * 0.5;
          float up = smoothstep(60.0, 400.0, cameraPosition.y), thick = 1.0 - smoothstep(6.0, 16.0, uVisKm);
          // Rain hangs from the deck to the sea: whoever flies in it sees no clear strip above the haze.
          c = mix(c, hazeAt(d), max(uMurk, exp(-max(b.y, 0.0) * mix(mix(mix(26.0, 90.0, smoothstep(3.0, 14.0, uVisKm)), 5.0, uSand.a), 1.6, up * thick)) * mix(0.9, 1.0, up * thick)));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat);
    this.dome.frustumCulled = false; this.dome.renderOrder = -10;
    scene.add(this.dome, this.sun, this.sun.target, this.hemi);
    scene.fog = this.fog;
    // What lights the boats: soft sky above, dark water with a little sky in it below.
    this.envScene.add(new THREE.Mesh(this.dome.geometry, new THREE.ShaderMaterial({ uniforms: this.u, side: THREE.BackSide, depthWrite: false, vertexShader, fragmentShader: `varying vec3 vD; uniform vec3 uSunCol, uSunDir, uSkyLight; ${PANO_GLSL}
      void main(){ vec3 d = normalize(vD), up = vec3(d.x, abs(d.y), d.z), c = min(skyAt(up, 2.0), vec3(6.0)); if (d.y < 0.0) { float f = 0.03 + 0.97 * pow(1.0 + d.y, 5.0); c = c * f + vec3(0.012, 0.04, 0.05) * (uSunCol * max(uSunDir.y, 0.0) * 0.32 + uSkyLight); } gl_FragColor = vec4(c, 1.0); }` })));
    if (shadowSize) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(shadowSize, shadowSize);
      this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.04;
    }
  }

  setNoise(env: Env) {
    const n = env.gusts, d = new Uint8Array(n.size * n.size);
    for (let i = 0; i < d.length; i++) d[i] = Math.round((n.data[i] * 0.5 + 0.5) * 255);
    this.u.uNoise.value?.dispose();
    const t = new THREE.DataTexture(d, n.size, n.size, THREE.RedFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true; t.unpackAlignment = 1; t.needsUpdate = true;
    this.u.uNoise.value = t; this.stale = true;
  }

  /** Kilometres flown under the clouds, and thinner air as seen from above. */
  private readonly flown = new THREE.Vector2(); private thin = 1; private high = 0; /** Cloud cover as this region has it. */ cover = 0;
  /** For aircraft: how high the eye is, and how far it has come since the last picture. */
  aloft(h: number, dx: number, dz: number) { this.high = h; this.u.uEyeKm.value = h / 1000; this.thin = h > 30 ? (1 - Math.exp(-(h - 30) / 1200)) / ((h - 30) / 1200) : 1; if (h > 0 && Math.hypot(dx, dz) < 60) { this.flown.x += dx / 1000; this.flown.y += dz / 1000; } }

  update(env: Env, dt: number, scene: THREE.Scene, focus: THREE.Vector3, span: number) {
    this.focus.copy(focus); const s = env.sun(), R = env.map.region, to = env.next, mix = (f: (r: RegionId) => number) => (to ? lerp(f(R), f(to.region), to.k) : f(R)), clear = mix((r) => clarity(r)[0]), few = mix((r) => clarity(r)[1]), w = { ...env.now, vis: env.now.vis * lerp(1, clear, smooth(4000, 11000, env.now.vis)), cloud: env.now.cloud * lerp(few, 1, smooth(0.55, 0.9, env.now.cloud)) }, u = this.u, alt = s.y; this.day = s.day;
    const S = u.uSunDir.value.set(s.x, s.y, s.z).normalize(), haze = clamp(16000 / w.vis, 0.8, 7), night = 1 - smooth(-0.14, 0.0, alt), cov = smooth(0.55, 1, w.cloud), sunVis = 1 - 0.965 * cov;
    const sand = env.now.sand ?? 0, white = smooth(1500, 350, w.vis) * smooth(0.1, 0.5, w.snow ?? 0); u.uStars.value = mix(STARS); u.uHaze.value = haze; u.uCover.value = w.cloud; u.uStorm.value = w.storm; u.uDay.value = s.day; u.uVisKm.value = (w.vis / 1000) * 2.6;
    // They flare up and die down over minutes, and are at their best in the dark season.
    const polar = (r: RegionId) => (LOOKS as Partial<Record<RegionId, Look>>)[r]?.aurora, au = polar(R) ?? (to ? polar(to.region) : undefined), K = au ? mix((r) => polar(r)?.[0] ?? 0) * night * (env.cfg.dark ? 1 : 0.4) * (0.62 + 0.38 * Math.sin(env.t / 97 + env.cfg.seed) * Math.sin(env.t / 41)) : 0; u.uAurK.value.set(K * 0.05, au?.[1] ?? 0); if (K > 0 || (au && !this.lights)) (this.lights ??= new Aurora(this.renderer, u, this.high0)).render();
    const key = `${K.toFixed(1)}|${alt.toFixed(3)}|${w.cloud.toFixed(2)}|${haze.toFixed(2)}|${w.storm.toFixed(2)}|${sand.toFixed(2)}|${white.toFixed(2)}`;
    if (key !== this.lightKey) {
      this.lightKey = key; const d = new THREE.Vector3(), sum = [0, 0, 0], rim = [0, 0, 0];
      // Cosine-weighted mean of the clear sky, and the mean along the horizon.
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, e = Math.asin(Math.sqrt((i % 4 + 0.5) / 4)); const c = air(d.set(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)), S, haze); const h = i % 2 ? null : air(d.set(Math.cos(a), 0.05, Math.sin(a)).normalize(), S, haze); for (let k = 0; k < 3; k++) { sum[k] += c[k] / 8; if (h) rim[k] += h[k] / 4; } }
      const T = through(0, RE + 0.02, 0, S, haze), T2 = through(0, RE + 2.2, 0, S, haze), n = u.uNight.value.setRGB(0.0016, 0.0024, 0.005).multiplyScalar(night), glow = C(0.0008, 0.0036, 0.0018).multiplyScalar(K * (1 - cov));
      u.uSunCol.value.setRGB(T[0], T[1], T[2]).multiplyScalar(SUN * smooth(-0.03, 0.02, alt));
      u.uCloudSun.value.setRGB(T2[0], T2[1], T2[2]).multiplyScalar(SUN).add(C(0.022, 0.028, 0.042).multiplyScalar(night));
      const clear = C(sum[0], sum[1], sum[2]).add(n).add(glow), sunE = Math.max(0, alt), down = u.uCloudSun.value.clone().multiplyScalar((sunE * 0.95 + 0.03) / Math.PI);
      u.uAmbTop.value.copy(clear).multiplyScalar(0.85).add(down.clone().multiplyScalar(0.25));
      // Under a full deck the light that seeps through is grey.
      const grey = down.clone().multiplyScalar(lerp(0.34, 0.17, w.storm)).add(clear.clone().multiplyScalar(0.18)); const l = grey.r * 0.3 + grey.g * 0.6 + grey.b * 0.1; grey.lerp(C(l * 0.95, l, l * 1.06), 0.7);
      u.uAmbLow.value.copy(clear).multiplyScalar(0.5).add(down.clone().multiplyScalar(0.12)).lerp(grey, cov);
      this.skyMean.copy(clear).add(down.multiplyScalar(0.16 * w.cloud)).lerp(grey, cov); u.uSkyLight.value.copy(this.skyMean); this.rim.setRGB(rim[0], rim[1], rim[2]).add(n).lerp(grey, cov * 0.9);
      // Behind a wall of sand the sun is a pale disc or nothing at all, and all light is brown.
      const l0 = (clear.r * 0.3 + clear.g * 0.6 + clear.b * 0.1) * 0.55 + (down.r * 0.3 + down.g * 0.6 + down.b * 0.1) * 1.6; u.uSand.value.set(l0 * 1.02, l0 * 0.57, l0 * 0.25, smooth(0, 0.8, sand));
      // In thick driving snow sky and ground are one white, with no shadows.
      if (white > 0) { const D = C(l0 * 0.66, l0 * 0.7, l0 * 0.75); u.uSand.value.set(D.r, D.g, D.b, white); this.rim.lerp(D, white); this.skyMean.lerp(D, white); u.uSkyLight.value.copy(this.skyMean); u.uAmbTop.value.lerp(D, white); u.uAmbLow.value.lerp(D, white); u.uSunCol.value.multiplyScalar(1 - 0.9 * white); }
      if (sand > 0) { const k = smooth(0, 0.8, sand), D = C(l0 * 1.02, l0 * 0.57, l0 * 0.25); this.rim.lerp(D, k); this.skyMean.lerp(D, k); u.uSkyLight.value.copy(this.skyMean); u.uAmbTop.value.lerp(D, k); u.uAmbLow.value.lerp(D, k); u.uSunCol.value.multiply(C(1 - 0.93 * k, 1 - 0.965 * k, 1 - 0.99 * k)); }
    }
    u.uCloudOff.value.set(this.flown.x - (env.driftX + env.rushX) * 0.0013, this.flown.y - (env.driftZ + env.rushZ) * 0.0013);
    this.cover = w.cloud; const murk = u.uMurk.value = smooth(820, 1080, this.high + 60 * Math.sin(this.flown.x * 5.1 + env.t * 0.06) + 40 * Math.sin(this.flown.y * 8.3)) * smooth(0.78, 0.92, w.cloud); u.uFogDensity.value = lerp((1.5 / w.vis) * this.thin, 0.006, murk * murk); u.uFogCol.value.copy(this.rim);
    this.fog.color.copy(this.rim); this.fog.density = u.uFogDensity.value;
    u.uTime.value = env.t;
    // Lightning.
    if (w.storm > 0.3) {
      this.nextBolt -= dt * w.storm;
      if (this.nextBolt <= 0) { this.nextBolt = 5 + Math.random() * 14; this.flash = 1; this.onThunder(600 + Math.random() * 3500); }
    }
    this.flash = Math.max(0, this.flash - dt * 3.2);
    u.uFlash.value = this.flash * (Math.random() * 0.6 + 0.4) * 1.6;

    const wv = env.waves; u.uHsea.value = wv.hs;
    for (let i = 0; i < WAVES; i++) {
      u.uAmp.value[i] = wv.amp[i];
      const ph = (wv.phase[i] + wv.kx[i] * focus.x + wv.kz[i] * focus.z) % (Math.PI * 2);
      u.uWave.value[i].set(wv.kx[i], wv.kz[i], wv.k[i], ph);
    }

    const L = this.sun, moon = night > 0.5; u.uSunCol.value.multiplyScalar(1);
    L.color.copy(u.uSunCol.value).multiplyScalar(sunVis); const peak = Math.max(L.color.r, L.color.g, 1e-4); L.color.multiplyScalar(1 / peak); L.intensity = peak * this.landSun; u.uShadeK.value.y = moon ? 0 : this.landSun;
    if (moon) { L.color.setRGB(0.75, 0.86, 1); L.intensity = 0.085 * night * (1 - 0.85 * cov); }
    L.intensity += this.flash * 1.2;
    const dx = moon ? -s.x : s.x, dy = moon ? 0.6 : Math.max(0.05, s.y), dz = moon ? -s.z : s.z;
    L.target.position.copy(focus);
    L.position.set(focus.x + dx * span * 3, focus.y + dy * span * 3, focus.z + dz * span * 3);
    const cam = L.shadow.camera;
    if (L.castShadow && cam.right !== span) { cam.left = cam.bottom = -span; cam.right = cam.top = span; cam.near = 1; cam.far = span * 7; const px = (span * 2) / L.shadow.mapSize.x; L.shadow.normalBias = px * 2.4; L.shadow.bias = -0.0011; cam.updateProjectionMatrix(); }
    this.hemi.intensity = this.flash * 0.8;

    // The eye adapts: exposure follows a white card lying on deck.
    const lum = (c: THREE.Color) => c.r * 0.27 + c.g * 0.67 + c.b * 0.06, card = (lum(u.uSunCol.value) * sunVis * Math.max(0, alt) * (0.35 + 0.65 * this.landSun)) / Math.PI * 0.9 + lum(this.skyMean) * 0.9 + 0.012 * night, want = (0.98 - 0.2 * w.storm) / Math.pow(card + 0.012, 0.74);
    this.exposure = this.stale || !this.exposure ? want : lerp(this.exposure, want, 1 - Math.exp(-dt * 0.8)); this.renderer.toneMappingExposure = this.exposure;

    this.pano.render(this.renderer, this.stale);
    if (this.stale || (this.pano.turned && ++this.turns % 6 === 0)) { const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 10); this.envRT?.dispose(); this.envRT = rt; scene.environment = rt.texture; scene.environmentIntensity = 1; }
    this.stale = false;
  }
  /** Radiance scale of unlit helpers such as lamps, so they keep their look at any exposure. */
  get glow() { return 1 / this.exposure; }
}

/** Makes a built-in material fade into the sky behind it instead of one flat fog colour. */
export function hazed<M extends THREE.Material>(m: M, atm: Atmosphere): M {
  const old = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => {
    old(s, r); s.uniforms.uPano = atm.u.uPano; s.uniforms.uRing = atm.u.uRing; s.uniforms.uFogCol = atm.u.uFogCol; s.uniforms.uFogDensity = atm.u.uFogDensity; s.uniforms.uVeil = atm.u.uVeil; s.uniforms.uShade = atm.u.uShade; s.uniforms.uShadeK = atm.u.uShadeK;
    s.fragmentShader = s.fragmentShader.replace('#include <fog_pars_fragment>', `${PANO_GLSL} ${FOG_GLSL} ${HAZE_GLSL} uniform sampler2D uShade; uniform vec3 uShadeK;
      // The lamp is dimmed for the boats' place already; this trades their shade for the mountain shade right here.
      float landSun() { if (uShadeK.y <= 0.0) return 1.0; vec2 p = cameraPosition.xz + (vec4(-vViewPosition, 0.0) * viewMatrix).xz; return shadeAt(uShade, p * uShadeK.xz) / uShadeK.y; }`)
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= landSun();'))
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeAt(inverseTransformDirection(-normalize(vViewPosition), viewMatrix)), fogAmount(length(vViewPosition)));')
      // Fog belongs before the tone curve.
      .replace('#include <tonemapping_fragment>', '').replace('#include <colorspace_fragment>', '').replace('hazeAt(inverse', 'hazeAt(inverse').replace('fogAmount(length(vViewPosition)));', 'fogAmount(length(vViewPosition)));\n#include <tonemapping_fragment>\n#include <colorspace_fragment>');
  };
  m.customProgramCacheKey = () => `${key}|haze`; return m;
}
