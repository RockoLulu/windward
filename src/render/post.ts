import * as THREE from 'three';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** Linear light with multisampling, soft bloom around the sun and its glitter, then the tone curve. Desktop only. */
export class Post {
  private readonly rt: THREE.WebGLRenderTarget; private readonly mips: THREE.WebGLRenderTarget[]; private readonly scene = new THREE.Scene(); private readonly cam = new THREE.Camera(); private readonly quad: THREE.Mesh;
  private readonly down: THREE.ShaderMaterial; private readonly up: THREE.ShaderMaterial; private readonly out: THREE.ShaderMaterial; private readonly size = new THREE.Vector2();
  constructor() {
    const o: THREE.RenderTargetOptions = { type: THREE.HalfFloatType, depthBuffer: false };
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, stencilBuffer: true }); this.mips = Array.from({ length: 6 }, () => new THREE.WebGLRenderTarget(4, 4, o));
    const mk = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, extra: THREE.ShaderMaterialParameters = {}) => new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, vertexShader: VERT, fragmentShader, uniforms, ...extra });
    // Weighting by brightness keeps single hot pixels from flickering.
    this.down = mk(`varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float first; vec3 g(vec2 o){ vec3 c = texture2D(t, vUv + o * px).rgb; if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0); return first > 0.5 ? min(c, vec3(60.0)) / (1.0 + max(c.r, max(c.g, c.b)) * 0.25) : c; }
      void main(){ vec3 c = g(vec2(0.0)) * 0.25 + (g(vec2(-1.0)) + g(vec2(1.0)) + g(vec2(1.0, -1.0)) + g(vec2(-1.0, 1.0))) * 0.125 + (g(vec2(2.0, 0.0)) + g(vec2(-2.0, 0.0)) + g(vec2(0.0, 2.0)) + g(vec2(0.0, -2.0))) * 0.0625; gl_FragColor = vec4(c, 1.0); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } });
    this.up = mk(`varying vec2 vUv; uniform sampler2D t; uniform vec2 px; void main(){ vec3 c = texture2D(t, vUv).rgb * 0.25; for (int i = 0; i < 4; i++) { vec2 a = i < 2 ? vec2(float(i) * 2.0 - 1.0, 0.0) : vec2(0.0, float(i) * 2.0 - 5.0), b = vec2(i < 2 ? 1.0 : -1.0, mod(float(i), 2.0) * 2.0 - 1.0); c += texture2D(t, vUv + a * px).rgb * 0.125 + texture2D(t, vUv + b * px).rgb * 0.0625; } gl_FragColor = vec4(c, 1.0); }`, { t: { value: null }, px: { value: new THREE.Vector2() } }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    this.out = mk(`varying vec2 vUv; uniform sampler2D t, b; uniform float seed;
      void main(){ vec3 c = texture2D(t, vUv).rgb + texture2D(b, vUv).rgb * 0.028; vec2 q = vUv - 0.5; c *= 1.0 - 0.42 * dot(q, q); gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (fract(52.98 * fract(dot(gl_FragCoord.xy + seed, vec2(0.0671, 0.00584)))) - 0.5) / 160.0; }`, { t: { value: this.rt.texture }, b: { value: this.mips[0].texture }, seed: { value: 0 } });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.out); this.quad.frustumCulled = false; this.scene.add(this.quad);
  }
  /** `draw` renders the picture itself. */
  render(r: THREE.WebGLRenderer, draw: () => void) {
    r.getDrawingBufferSize(this.size); const { x: w, y: h } = this.size;
    if (this.rt.width !== w || this.rt.height !== h) { this.rt.setSize(w, h); this.mips.forEach((m, i) => m.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1)))); }
    r.setRenderTarget(this.rt); draw();
    const pass = (m: THREE.ShaderMaterial, src: THREE.WebGLRenderTarget | null, dst: THREE.WebGLRenderTarget | null) => { if (src) { m.uniforms.t.value = src.texture; m.uniforms.px.value.set(1 / src.width, 1 / src.height); } this.quad.material = m; r.setRenderTarget(dst); r.render(this.scene, this.cam); };
    this.mips.forEach((m, i) => { this.down.uniforms.first.value = i ? 0 : 1; pass(this.down, i ? this.mips[i - 1] : this.rt, m); });
    const auto = r.autoClear; r.autoClear = false; for (let i = this.mips.length - 1; i > 0; i--) pass(this.up, this.mips[i], this.mips[i - 1]); r.autoClear = auto;
    this.out.uniforms.seed.value = (this.out.uniforms.seed.value + 5.588) % 64; pass(this.out, null, null);
  }
}
