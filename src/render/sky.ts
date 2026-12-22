import * as THREE from 'three';
import type { Env } from '../sim/weather.ts';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { WAVES } from '../sim/waves.ts';
import { SKY_GLSL } from './glsl.ts';

const C = (r: number, g: number, b: number) => new THREE.Color(r, g, b);
// Linear-light palette by sun altitude.
const NIGHT = { z: C(0.010, 0.018, 0.05), h: C(0.035, 0.052, 0.095), s: C(0.16, 0.2, 0.32) };
const DUSK = { z: C(0.06, 0.1, 0.24), h: C(0.85, 0.36, 0.14), s: C(3.2, 1.25, 0.42) };
const GOLD = { z: C(0.1, 0.21, 0.47), h: C(0.78, 0.6, 0.42), s: C(3.6, 2.35, 1.35) };
const DAY = { z: C(0.03, 0.15, 0.52), h: C(0.42, 0.64, 0.88), s: C(3.6, 3.3, 2.85) };

/** Uniforms shared by sky and water, plus the matching three.js lights and fog. */
export class Atmosphere {
  readonly u = {
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunCol: { value: C(1, 1, 1) },
    uZenith: { value: C(0, 0, 0) },
    uHorizon: { value: C(0, 0, 0) },
    uCloudLit: { value: C(1, 1, 1) },
    uCloudDark: { value: C(0.3, 0.3, 0.3) },
    uCover: { value: 0 }, uDay: { value: 1 }, uFlash: { value: 0 },
    uNoise: { value: null as THREE.Texture | null },
    uCloudOff: { value: new THREE.Vector2() },
    uFogDensity: { value: 0.0001 },
    uFogCol: { value: C(0.5, 0.6, 0.7) },
    uWave: { value: Array.from({ length: WAVES }, () => new THREE.Vector4()) },
    uAmp: { value: new Array(WAVES).fill(0) as number[] },
    uTime: { value: 0 },
  };
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0x223344, 1);
  readonly fog = new THREE.FogExp2(0xffffff, 0.0001);
  readonly dome: THREE.Mesh;
  private readonly pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private readonly envScene = new THREE.Scene();
  private envKey = '';
  private nextBolt = 6; private flash = 0;
  /** Called with distance (m) when lightning strikes. */
  onThunder: (dist: number) => void = () => {};
  day = 1;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, shadowSize: number) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
      vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: `varying vec3 vD; ${SKY_GLSL}
        float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        void main(){
          vec3 d = normalize(vD);
          vec3 c = skyBase(d);
          float mu = dot(d, uSunDir);
          vec4 cl = clouds(d);
          c += uSunCol * 14.0 * smoothstep(0.99985, 0.99994, mu) * (1.0 - cl.a) * (1.0 - uCover * 0.95);
          if (uDay < 0.5 && d.y > 0.0) {
            vec3 g = floor(d * 190.0); float s = h31(g);
            float r = length(fract(d * 190.0) - 0.5);
            c += vec3(0.8, 0.85, 1.0) * step(0.9965, s) * smoothstep(0.45, 0.0, r) * (1.0 - uDay * 2.0) * (0.4 + 0.6 * fract(s * 913.0));
            // Moon, opposite the sun.
            float mm = dot(d, normalize(vec3(-uSunDir.x, 0.55, -uSunDir.z)));
            c += vec3(0.9, 0.92, 1.0) * (smoothstep(0.99975, 0.99985, mm) * 1.3 + 0.03 * pow(max(mm, 0.0), 90.0)) * (1.0 - uDay * 2.0);
          }
          c = mix(c, cl.rgb, cl.a);
          c = mix(c, uHorizon, smoothstep(0.06, -0.01, d.y));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat);
    this.dome.frustumCulled = false; this.dome.renderOrder = -10;
    scene.add(this.dome, this.sun, this.sun.target, this.hemi);
    scene.fog = this.fog;
    this.envScene.add(new THREE.Mesh(this.dome.geometry, mat));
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
    this.u.uNoise.value = t;
    this.envKey = '';
  }

  update(env: Env, dt: number, scene: THREE.Scene, focus: THREE.Vector3, span: number) {
    const s = env.sun(), w = env.now, u = this.u;
    this.day = s.day;
    const alt = s.y;
    const mix = (k: 'z' | 'h' | 's', o: THREE.Color) => {
      if (alt < 0.02) o.copy(NIGHT[k]).lerp(DUSK[k], smooth(-0.16, 0.02, alt));
      else if (alt < 0.2) o.copy(DUSK[k]).lerp(GOLD[k], smooth(0.02, 0.2, alt));
      else o.copy(GOLD[k]).lerp(DAY[k], smooth(0.2, 0.5, alt));
    };
    mix('z', u.uZenith.value); mix('h', u.uHorizon.value); mix('s', u.uSunCol.value);
    // Overcast pulls everything towards a flat grey.
    const g = lerp(0.012, 0.42, s.day) * lerp(1, 0.62, w.storm), cov = smooth(0.45, 1, w.cloud);
    const grey = C(g * 0.93, g * 0.99, g * 1.07);
    u.uZenith.value.lerp(grey.clone().multiplyScalar(0.8), cov * 0.92);
    u.uHorizon.value.lerp(grey, cov * 0.9);
    const sunVis = 1 - 0.93 * smooth(0.5, 1, w.cloud);
    u.uSunDir.value.set(s.x, s.y, s.z).normalize();
    u.uCover.value = w.cloud; u.uDay.value = s.day;
    u.uCloudLit.value.copy(u.uSunCol.value).multiplyScalar(0.27).lerp(grey.clone().multiplyScalar(1.5), 0.25 + 0.6 * cov);
    u.uCloudDark.value.copy(u.uHorizon.value).multiplyScalar(lerp(0.62, 0.42, w.storm));
    u.uCloudOff.value.set(-env.driftX * 0.00016, -env.driftZ * 0.00016);
    u.uFogDensity.value = 1.5 / w.vis;
    u.uFogCol.value.copy(u.uHorizon.value);
    this.fog.color.copy(u.uFogCol.value); this.fog.density = u.uFogDensity.value;
    u.uTime.value = env.t;
    // Lightning.
    if (w.storm > 0.3) {
      this.nextBolt -= dt * w.storm;
      if (this.nextBolt <= 0) { this.nextBolt = 5 + Math.random() * 14; this.flash = 1; this.onThunder(600 + Math.random() * 3500); }
    }
    this.flash = Math.max(0, this.flash - dt * 3.2);
    u.uFlash.value = this.flash * (Math.random() * 0.6 + 0.4) * 1.6;

    const wv = env.waves;
    for (let i = 0; i < WAVES; i++) {
      u.uAmp.value[i] = wv.amp[i];
      const ph = (wv.phase[i] + wv.kx[i] * focus.x + wv.kz[i] * focus.z) % (Math.PI * 2);
      u.uWave.value[i].set(wv.kx[i], wv.kz[i], wv.k[i], ph);
    }

    const night = 1 - smooth(-0.08, 0.05, alt);
    const L = this.sun;
    L.color.copy(u.uSunCol.value); const peak = Math.max(L.color.r, 1e-3);
    L.color.multiplyScalar(1 / peak);
    L.intensity = peak * sunVis * smooth(-0.05, 0.1, alt) * 1.05 + night * 0.75 + this.flash * 2;
    const dx = night > 0.5 ? -s.x : s.x, dy = night > 0.5 ? 0.6 : Math.max(0.08, s.y), dz = night > 0.5 ? -s.z : s.z;
    L.target.position.copy(focus);
    L.position.set(focus.x + dx * span * 3, focus.y + dy * span * 3, focus.z + dz * span * 3);
    const cam = L.shadow.camera;
    if (L.castShadow && cam.right !== span) { cam.left = cam.bottom = -span; cam.right = cam.top = span; cam.near = 1; cam.far = span * 7; cam.updateProjectionMatrix(); }
    this.hemi.color.copy(u.uZenith.value).lerp(u.uHorizon.value, 0.5); this.hemi.groundColor.copy(u.uHorizon.value).multiplyScalar(0.25);
    this.hemi.intensity = 0.9 + night * 1.6 + this.flash * 3;

    const key = `${Math.round(alt * 14)}|${Math.round(w.cloud * 8)}|${Math.round(w.storm * 4)}`;
    if (key !== this.envKey) {
      this.envKey = key;
      const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 10);
      this.envRT?.dispose(); this.envRT = rt;
      scene.environment = rt.texture; scene.environmentIntensity = clamp(0.75, 0, 1);
    }
  }
}
