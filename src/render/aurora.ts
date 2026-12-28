import * as THREE from 'three';

/**
 * Northern and southern lights: curtains hanging from a hundred kilometres up, green below, red on top. The view ray is followed
 * through the layers; every curtain is a wandering line on the map, drawn out along the ray by its height. Needs uNoise (tileable).
 */
export const AURORA_GLSL = /* glsl */ `
float auN(vec2 p) { return texture(uNoise, p / 16.0).r; }
vec3 aurora(vec3 d, float t, float south, float steps) {
  if (d.y < 0.012) return vec3(0.0); vec3 L = vec3(0.0); float k = 1.0 / (d.y + 0.09), way = 1.0 - 2.0 * south;
  for (float i = 0.5; i < steps; i += 1.0) {
    float h = i / steps; vec2 p = vec2(d.x, -d.z * way) * k * (0.62 + 0.75 * h);
    // Folds run along the curtain, slowly; the whole band sways.
    float a = auN(vec2(p.x * 1.1 + t * 0.011, p.y * 0.5 + 3.1)) - 0.5, b = auN(vec2(p.x * 3.1 - t * 0.024, 7.7 + p.y * 1.2)) - 0.5, y = p.y - 1.05 + 2.1 * a + 0.75 * b, far = exp(-0.02 * dot(p, p));
    float c1 = exp(-pow(max(y, 0.0) * 6.5 + max(-y, 0.0) * 16.0, 1.3)), y2 = y - 0.95 - 0.6 * a, c2 = 0.55 * exp(-pow(max(y2, 0.0) * 8.0 + max(-y2, 0.0) * 18.0, 1.3)), y3 = y + 1.15 + 0.9 * b, c3 = 0.4 * exp(-pow(max(y3, 0.0) * 9.0 + max(-y3, 0.0) * 20.0, 1.3));
    float along = p.x + 1.4 * b + 0.35 * a, ray = 0.35 + 1.25 * smoothstep(0.32, 0.72, auN(vec2(along * 9.0 + t * 0.05, 1.3 + t * 0.013))) * (0.5 + auN(vec2(along * 31.0 - t * 0.12, 5.2))), glow = smoothstep(0.3, 0.68, auN(vec2(p.x * 0.8 - t * 0.03, 11.0 + t * 0.007)));
    float up = exp(-h * 2.6) * smoothstep(0.0, 0.07, h); vec3 col = mix(vec3(0.16, 1.0, 0.42), vec3(0.42, 0.3, 0.95), smoothstep(0.25, 0.8, h)); col = mix(vec3(0.95, 0.28, 0.6), col, smoothstep(0.0, 0.1, h + 0.05 * ray)); col = mix(col, vec3(0.8, 0.12, 0.25), 0.55 * smoothstep(0.7, 1.0, h));
    L += col * (c1 + c2 + c3) * ray * mix(0.22, 1.0, glow) * up * far;
  }
  // A faint veil behind it all.
  L = L * 9.0 / steps + vec3(0.02, 0.085, 0.04) * exp(-pow((-d.z * way * k - 1.0) * 0.55, 2.0)); return L * smoothstep(0.012, 0.13, d.y); }`;

/** The same as a panorama, for the water to mirror and for small devices. */
export class Aurora {
  readonly rt: THREE.WebGLRenderTarget; private readonly m: THREE.ShaderMaterial; private readonly s = new THREE.Scene(); private readonly c = new THREE.Camera(); private readonly q: THREE.Mesh; private n = 0;
  private readonly r: THREE.WebGLRenderer;
  constructor(r: THREE.WebGLRenderer, u: { uNoise: THREE.IUniform; uTime: THREE.IUniform; uAurora: THREE.IUniform; uAurK: THREE.IUniform }, high: boolean) {
    this.r = r; this.rt = new THREE.WebGLRenderTarget(1024, 256, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, minFilter: THREE.LinearFilter }); u.uAurora.value = this.rt.texture;
    this.m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { uNoise: u.uNoise, uTime: u.uTime, uAurK: u.uAurK }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: `precision highp float; varying vec2 vUv; uniform sampler2D uNoise; uniform float uTime; uniform vec2 uAurK; ${AURORA_GLSL} void main() { float a = (vUv.x - 0.5) * 6.2831853, el = vUv.y * vUv.y * 1.5707963, c = cos(el); gl_FragColor = vec4(aurora(vec3(cos(a) * c, sin(el), sin(a) * c), uTime, uAurK.y, ${high ? '20.0' : '16.0'}), 1.0); }` });
    this.q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.m); this.q.frustumCulled = false; this.s.add(this.q);
  }
  render() { if (this.n++ % 2) return; const r = this.r; const old = r.getRenderTarget(); r.setRenderTarget(this.rt); r.render(this.s, this.c); r.setRenderTarget(old); }
}
