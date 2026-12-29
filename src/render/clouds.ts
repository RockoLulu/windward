import * as THREE from 'three';
import { ATMO_GLSL, PANO_GLSL } from './glsl.ts';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const NOISE = /* glsl */ `
vec3 hash(vec3 p, float n) { p = mod(p, n); p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6))); return fract(sin(p) * 43758.5453); }
float worley(vec3 x, float n) { x *= n; vec3 i = floor(x), f = fract(x); float m = 1.0; for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) for (int c = -1; c <= 1; c++) { vec3 g = vec3(a, b, c), r = g + hash(i + g, n) - f; m = min(m, dot(r, r)); } return 1.0 - sqrt(m); }
float perlin(vec3 x, float n) { x *= n; vec3 i = floor(x), f = fract(x), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  #define G(o) dot(hash(i + o, n) * 2.0 - 1.0, f - o)
  return mix(mix(mix(G(vec3(0,0,0)), G(vec3(1,0,0)), u.x), mix(G(vec3(0,1,0)), G(vec3(1,1,0)), u.x), u.y), mix(mix(G(vec3(0,0,1)), G(vec3(1,0,1)), u.x), mix(G(vec3(0,1,1)), G(vec3(1,1,1)), u.x), u.y), u.z); }`;

/** Tileable billow noise in a 3D texture, made once on the GPU. R = billows, G = fine erosion. */
function noiseVolume(r: THREE.WebGLRenderer, N: number): THREE.WebGL3DRenderTarget {
  const rt = new THREE.WebGL3DRenderTarget(N, N, N, { depthBuffer: false, format: THREE.RGBAFormat, type: THREE.UnsignedByteType });
  const t = rt.texture; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false;
  const mat = new THREE.ShaderMaterial({ uniforms: { z: { value: 0 } }, vertexShader: VERT, fragmentShader: `precision highp float; varying vec2 vUv; uniform float z; ${NOISE}
    void main(){ vec3 p = vec3(vUv, z); float pf = 0.0, a = 1.0, s = 0.0; for (int i = 0; i < 4; i++) { float n = 4.0 * exp2(float(i)); pf += a * perlin(p, n); s += a; a *= 0.5; } pf = clamp(pf / s * 1.15 + 0.5, 0.0, 1.0);
      float w = worley(p, 4.0) * 0.625 + worley(p, 8.0) * 0.25 + worley(p, 16.0) * 0.125, hf = worley(p, 8.0) * 0.625 + worley(p, 16.0) * 0.25 + worley(p, 32.0) * 0.125;
      gl_FragColor = vec4(clamp(mix(w, 1.0, pf) * pf * 0.6 + pf * 0.4, 0.0, 1.0), hf, w, 1.0); }` });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat), s = new THREE.Scene(), c = new THREE.Camera(), old = r.getRenderTarget(); q.frustumCulled = false; s.add(q);
  for (let i = 0; i < N; i++) { mat.uniforms.z.value = (i + 0.5) / N; r.setRenderTarget(rt, i); r.render(s, c); }
  r.setRenderTarget(old); mat.dispose(); q.geometry.dispose(); return rt;
}

/**
 * Air and ray-marched clouds drawn into a panorama, a few columns per frame. Two finished panoramas are
 * cross-faded into a small mip-mapped copy that everything else reads for reflections and haze.
 */
export class SkyPanorama {
  readonly u: Record<string, THREE.IUniform>; /** Tileable noise the clouds are made of. */ readonly billows: THREE.Texture;
  private readonly rts: THREE.WebGLRenderTarget[]; readonly mix: THREE.WebGLRenderTarget; /** The colour of the haze all round, smoothed: in fair weather below, in rain above. */ readonly ring: THREE.WebGLRenderTarget; private readonly round: THREE.ShaderMaterial;
  private readonly mat: THREE.ShaderMaterial; private readonly blend: THREE.ShaderMaterial; private readonly mesh: THREE.Mesh; private readonly scene = new THREE.Scene(); private readonly cam = new THREE.Camera();
  private strip = 0; private readonly strips: number; private readonly w: number; private readonly h: number; private frame = 0;
  /** True on the frame a new panorama became complete. */
  turned = false;
  constructor(renderer: THREE.WebGLRenderer, high: boolean, shared: Record<string, THREE.IUniform>) {
    this.w = high ? 3072 : 1792; this.h = high ? 768 : 448; this.strips = high ? 64 : 56;
    const o: THREE.RenderTargetOptions = { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping };
    this.rts = [0, 1, 2].map(() => new THREE.WebGLRenderTarget(this.w, this.h, o));
    this.mix = new THREE.WebGLRenderTarget(high ? 1024 : 512, high ? 256 : 128, { ...o, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const vol = noiseVolume(renderer, high ? 96 : 64); this.billows = vol.texture;
    this.u = { uA: { value: this.rts[0].texture }, uB: { value: this.rts[1].texture }, uMix: { value: 0 } };
    this.mat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, defines: { STEPS: high ? 110 : 60, LIGHT: high ? 6 : 4 }, uniforms: { ...shared, uVol: { value: vol.texture }, uFrame: { value: 0 } }, vertexShader: VERT, fragmentShader: /* glsl */ `
      precision highp float; precision highp sampler3D; varying vec2 vUv; uniform sampler3D uVol; uniform float uCover, uStorm, uFrame, uVisKm, uEyeKm, uSoar; uniform vec3 uCloudSun, uAmbTop, uAmbLow, uNight; uniform vec2 uCloudOff; uniform vec4 uSand; float gKeep = 1.0;
      ${ATMO_GLSL}
      float shell(vec3 d, float h) { float b = RE * d.y; return -b + sqrt(b * b + 2.0 * RE * h + h * h); }
      float cloud(vec3 p, float h, bool fine) {
        vec2 q = p.xz + uCloudOff;
        float m = textureLod(uVol, vec3(q / 17.0, 0.37), 0.0).r, m2 = textureLod(uVol, vec3(q.yx / 41.0, 0.71), 0.0).r;
        float cov = clamp(uCover * 1.12 - 0.02 + ((m - 0.46) * 2.3 + (m2 - 0.46) * 1.2) * (1.0 - uCover * 0.6), 0.0, 1.0) * gKeep;
        float top = mix(0.45, 1.0, clamp(cov * 1.3 - 0.1, 0.0, 1.0));
        float prof = smoothstep(0.0, 0.09, h) * smoothstep(top, top * 0.35, h);
        float b = textureLod(uVol, vec3(q.x, p.y * 1.25, q.y) / 4.6, 0.0).r; b = mix(b, textureLod(uVol, vec3(q.y, p.y * 1.4, q.x) / 1.7 + 0.4, 0.0).r, 0.26);
        float d = clamp((b - (1.0 - cov * 0.86) + 0.13) / 0.34, 0.0, 1.0) * prof;
        if (d <= 0.0) return 0.0;
        if (fine) { float e = textureLod(uVol, vec3(q.x, p.y, q.y) / 0.62 + 0.2, 0.0).g; d = clamp(d - (1.0 - d) * (1.0 - e) * 0.85, 0.0, 1.0); }
        return d;
      }
      float hg(float mu, float g) { return 0.0795775 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5); }
      float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      void main() {
        float a = (vUv.x - 0.5) * 6.2831853, el = vUv.y * vUv.y * 1.5707963, y = sin(el), c = cos(el); vec3 d = vec3(cos(a) * c, y, sin(a) * c); gKeep = 1.0 - uSoar * smoothstep(0.07, 0.16, d.y);
        vec3 air = atmosphere(d) + uNight * (1.6 - y);
        // Thick weather flattens the sky towards the light under the cloud.
        vec3 L = vec3(0.0); float T = 1.0, reach = 0.0, wt = 0.0;
        // The deck comes nearer as the eye climbs, but stays above it.
        float h0 = mix(1.15, 0.75, uStorm) - 0.35 * uEyeKm, h1 = h0 + mix(1.25, 2.1, uCover), t0 = shell(d, h0), t1 = min(shell(d, h1), t0 + 9.0), mu = dot(d, uSunDir);
        // Thin high ice cloud.
        vec2 ci = (d.xz * shell(d, 8.0) + uCloudOff * 1.7) / 58.0; float cw = textureLod(uVol, vec3(ci.x * 0.5, ci.y * 1.7, 0.15), 0.0).r, cs = textureLod(uVol, vec3(ci.x * 2.2 + cw * 0.35, ci.y * 9.0, 0.6), 0.0).b;
        float ice = smoothstep(0.42, 0.75, cw) * smoothstep(0.25, 0.85, cs) * 0.42 * smoothstep(0.02, 0.2, d.y);
        air = mix(air, air * 0.8 + uCloudSun * (0.055 + 0.5 * hg(mu, 0.6)), ice);
        if (d.y > 0.006 && t0 < 60.0) {
          // Long strides through clear air, short ones inside cloud.
          float dt = (t1 - t0) / float(STEPS) * 2.6, fineDt = dt / 5.0, t = t0 + fineDt * ign(gl_FragCoord.xy + 5.588 * mod(uFrame, 8.0)); int clear = 9;
          float ph = mix(hg(mu, 0.72), hg(mu, -0.18), 0.45), ph2 = mix(hg(mu, 0.36), 0.08, 0.5);
          for (int i = 0; i < STEPS; i++) {
            if (t > t1) break;
            vec3 p = d * t; float alt = length(p + vec3(0.0, RE, 0.0)) - RE, h = (alt - h0) / (h1 - h0); p.y = alt;
            if (clear > 4) { if (cloud(p, h, false) > 0.0) { clear = 0; t = max(t0, t - dt + fineDt); } else t += dt; continue; }
            float k = cloud(p, h, true); clear = k > 0.0 ? 0 : clear + 1;
            if (k > 0.001) {
              float od = 0.0, s = 0.05; vec3 q = p; for (int j = 0; j < LIGHT; j++) { q += uSunDir * s; float hq = (q.y - h0) / (h1 - h0); if (hq > 1.0 || hq < 0.0) break; od += cloud(q, hq, j < 2) * s; s *= 1.75; }
              float sig = 20.0; od *= sig;
              vec3 sun = uCloudSun * (exp(-od) * ph + 0.5 * exp(-od * 0.32) * ph2 + 0.26 * exp(-od * 0.09) * 0.08) * (1.0 - 0.55 * exp(-k * 5.0) * (0.5 - 0.5 * mu));
              vec3 amb = mix(uAmbLow, uAmbTop, clamp(h * 1.15, 0.0, 1.0)) * (0.4 + 0.6 * sqrt(clamp(h, 0.0, 1.0))) * mix(1.0, 0.75, uStorm) * mix(1.12, 0.78, k) * (0.72 + 0.6 * smoothstep(0.3, 0.7, textureLod(uVol, vec3((p.xz + uCloudOff) / 6.5, 0.9), 0.0).r));
              vec3 S = sun * 3.1 + amb; float e = exp(-k * sig * fineDt); L += T * (1.0 - e) * S; wt += T * (1.0 - e); reach += T * (1.0 - e) * t; T *= e; if (T < 0.012) { T = 0.0; break; }
            }
            t += fineDt;
          }
          if (wt > 0.0) { float far = 1.0 - exp(-pow(reach / wt / (uVisKm * 1.8), 1.3)); L = mix(L, air * wt, far); }
          float edge = smoothstep(0.006, 0.05, d.y); L *= edge; T = mix(1.0, T, edge);
        }
        vec3 col = air * T + L; T *= 1.0 - ice * 0.6;
        // Sand in the air: brown all round, brighter towards the sun and where it thins out overhead.
        if (uSand.a > 0.0) { float n = textureLod(uVol, vec3(d.x * 0.7 + uCloudOff.x * 0.25, d.y * 1.6, d.z * 0.7 + uCloudOff.y * 0.25), 0.0).r, k = uSand.a * mix(1.0, 0.86, smoothstep(0.35, 1.0, y)); col = mix(col, uSand.rgb * (0.8 + 0.5 * y + 0.5 * (n - 0.5) * smoothstep(0.05, 0.4, y) + 2.6 * hg(mu, 0.55)), k); T *= 1.0 - k; }
        gl_FragColor = vec4(col, T);
      }` });
    this.blend = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { ...this.u, uAurora: shared.uAurora, uAurK: shared.uAurK }, vertexShader: VERT, fragmentShader: 'varying vec2 vUv; uniform sampler2D uA, uB, uAurora; uniform float uMix; uniform vec2 uAurK; void main(){ vec4 c = mix(texture2D(uA, vUv), texture2D(uB, vUv), uMix); if (uAurK.x > 0.0) c.rgb += texture2D(uAurora, vUv).rgb * uAurK.x * c.a; gl_FragColor = c; }' });
    this.ring = new THREE.WebGLRenderTarget(256, 2, o); this.round = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { uPano: { value: this.mix.texture }, uRing: { value: null } }, vertexShader: VERT, fragmentShader: `varying vec2 vUv; ${PANO_GLSL}
      void main(){ float wet = step(0.5, vUv.y), a = (vUv.x - 0.5) * 6.2831853; vec3 m = vec3(0.0); for (int i = -6; i <= 6; i++) { float b = a + float(i) * 0.05; m += skyAt(normalize(vec3(cos(b), mix(0.035, 0.3, wet), sin(b))), 4.0 + wet) * (7.0 - abs(float(i))); } gl_FragColor = vec4(m / 49.0, 1.0); }` });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); this.mesh.frustumCulled = false; this.scene.add(this.mesh);
  }
  /** `all` finishes a whole new sky at once, for cuts in time or weather. */
  render(r: THREE.WebGLRenderer, all: boolean) {
    const old = r.getRenderTarget(), auto = r.autoClear; r.autoClear = false; this.turned = false;
    const draw = (n: number) => { const x0 = Math.floor((n / this.strips) * this.w), x1 = Math.floor(((n + 1) / this.strips) * this.w), t = this.rts[2]; t.scissorTest = true; t.scissor.set(x0, 0, x1 - x0, this.h); r.setRenderTarget(t); r.render(this.scene, this.cam); };
    this.mesh.material = this.mat;
    const turn = () => { this.rts.push(this.rts.shift()!); this.u.uA.value = this.rts[0].texture; this.u.uB.value = this.rts[1].texture; this.strip = 0; this.mat.uniforms.uFrame.value++; this.turned = true; };
    if (all) { for (let i = 0; i < this.strips; i++) draw(i); turn(); this.u.uA.value = this.rts[1].texture; }
    draw(this.strip); this.u.uMix.value = (this.strip + 1) / this.strips;
    // Swap once the fade has reached the newer of the two.
    if (++this.strip >= this.strips) turn(), this.u.uMix.value = 0;
    if (all || this.frame++ % 4 === 0) { this.mesh.material = this.blend; r.setRenderTarget(this.mix); r.render(this.scene, this.cam); this.mesh.material = this.round; r.setRenderTarget(this.ring); r.render(this.scene, this.cam); }
    r.setRenderTarget(old); r.autoClear = auto;
  }
}
