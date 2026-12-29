import * as THREE from 'three';
import { DEG } from '../sim/math.ts';
import { EYE, unit, type Orb, type Spot } from '../ui/orb.ts';
import { asset } from './assets.ts';
import { TOWNS } from './globeData.ts';

const QUAD = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', TILE = 384;
/** Clouds, and the noise for ice edges and currents, once for the whole planet: longitude across, latitude up. */
const AIR = /* glsl */ `precision highp float; varying vec2 vUv;
  float h31(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y), mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
  float fbm(vec3 p, int n){ float v = 0.0, a = 0.5, s = 0.0; for (int i = 0; i < 8; i++) { if (i >= n) break; v += a * vn(p); s += a; a *= 0.54; p = p.yzx * 2.03 + vec3(17.1, 3.7, 9.2); } return v / s; }
  // Streets and bands lie along the winds: stretched east and west, and wound up round the lows.
  vec4 low(int i){ if (i == 0) return vec4(44.0, -46.0, 0.24, 2.3); if (i == 1) return vec4(50.0, 104.0, 0.27, 2.0); if (i == 2) return vec4(-50.0, -38.0, 0.25, -2.1); if (i == 3) return vec4(-46.0, 118.0, 0.28, -2.3); if (i == 4) return vec4(-52.0, -150.0, 0.26, -2.0); return vec4(16.0, -78.0, 0.085, 4.2); }
  void main(){
    float lon = (vUv.x - 0.5) * 6.2831853, lat = (vUv.y - 0.5) * 3.14159265; vec3 p = vec3(cos(lat) * cos(lon), sin(lat), -cos(lat) * sin(lon)), q = p; float eye = 0.0, arm = 0.0;
    for (int i = 0; i < 6; i++) { vec4 L = low(i); float a = L.x * 0.01745329, o = L.y * 0.01745329; vec3 c = vec3(cos(a) * cos(o), sin(a), -cos(a) * sin(o)); float d = acos(clamp(dot(p, c), -1.0, 1.0)) / L.z; if (d < 1.6) { float w = exp(-d * d * 2.2), t = L.w * w; q = q * cos(t) + cross(c, q) * sin(t) + c * dot(c, q) * (1.0 - cos(t)); arm += w * smoothstep(0.05, 0.3, d); eye = max(eye, smoothstep(0.07, 0.0, d)); } }
    float al = abs(lat); vec3 s = vec3(q.x, q.y * 1.9, q.z), w = vec3(fbm(s * 2.1, 5), fbm(s * 2.1 + 5.2, 5), fbm(s * 2.1 + 9.7, 5)) - 0.5;
    float big = fbm(s * 1.7 + w * 1.5, 8), fine = fbm(s * 7.0 + w * 3.2 + 3.0, 7), wisps = fbm(vec3(q.x * 5.0, q.y * 17.0, q.z * 5.0) + w * 5.0, 7);
    // Wet at the line and in the west winds, dry in the trades.
    float zone = 0.5 + 0.17 * exp(-pow((lat - 0.08) / 0.12, 2.0)) - 0.16 * exp(-pow((al - 0.42) / 0.2, 2.0)) + 0.13 * exp(-pow((al - 0.95) / 0.26, 2.0)) - 0.1 * smoothstep(1.2, 1.45, al);
    float m = big * 0.62 + fine * 0.38 + (zone - 0.5) * 0.95 + arm * 0.09, deck = smoothstep(0.52, 0.74, m), puffs = smoothstep(0.56, 0.75, fine * 0.8 + 0.2 * fbm(p * 46.0, 4)) * 0.55 * smoothstep(0.35, 0.52, m), high = smoothstep(0.5, 0.78, wisps + (zone - 0.5) * 0.5) * 0.4;
    float c = max(deck * (0.55 + 0.6 * fine), max(puffs, high)) * (1.0 - 0.8 * eye);
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), fbm(p * 6.0 + 21.0, 7), fbm(p * 2.2 + 2.6 * vec3(vn(p * 3.0), vn(p * 3.0 + 7.0), vn(p * 3.0 + 13.0)), 7), fbm(p * 40.0, 4)); }`;

/** How near a coast or a bank is, 0..255: the waters of a landscape fade into the open sea with it, so that no edge of a picture shows. */
function near(h: Uint8ClampedArray, S: number): Uint8Array {
  const q = 4, m = S / q, out = new Uint8Array(S * S); let a = new Float32Array(m * m), b = new Float32Array(m * m);
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { let s = 0; for (let y = 0; y < q; y++) for (let x = 0; x < q; x++) s = Math.max(s, h[((j * q + y) * S + i * q + x) * 4]); a[j * m + i] = Math.min(1, Math.max(0, (s - 34) / 22)); }
  // Three box blurs are as good as a round one.
  for (let n = 0; n < 6; n++) { const R = 5, dx = n % 2 ? m : 1, dy = n % 2 ? 1 : m; for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { let s = 0; for (let k = -R; k <= R; k++) if (i + k >= 0 && i + k < m) s += a[j * dy + (i + k) * dx]; b[j * dy + i * dx] = s / (2 * R + 1); } [a, b] = [b, a]; }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const u = Math.min(m - 1.001, Math.max(0, (x + 0.5) / q - 0.5)), v = Math.min(m - 1.001, Math.max(0, (y + 0.5) / q - 0.5)), i = u | 0, j = v | 0, f = u - i, g = v - j, o = j * m + i; out[y * S + x] = 255 * Math.min(1, 2.2 * ((a[o] * (1 - f) + a[o + 1] * f) * (1 - g) + (a[o + m] * (1 - f) + a[o + m + 1] * f) * g)); }
  return out;
}

let blobs: Promise<Blob[]> | null = null;
/** The pictures of the landscapes; asked for early they are there when the globe is. */
export function pictures(): Promise<Blob[]> { return (blobs ??= Promise.all(['color', 'height'].map(async (f) => { const r = await fetch(asset(`globe/${f}.webp`)); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.blob(); })).catch((e) => { blobs = null; throw e; })); }

/**
 * The earth from outside, drawn into the canvas of the game: one ray per pixel against a ball, so that its rim is smooth at any size
 * and nothing has to be kept in memory but the pictures of the landscapes. Nobody draws it unless something has changed.
 */
export class Planet {
  private readonly r: THREE.WebGLRenderer; private readonly scene = new THREE.Scene(); private readonly cam = new THREE.Camera(); private readonly quad: THREE.Mesh; private readonly mat: THREE.ShaderMaterial; private air: THREE.WebGLRenderTarget;
  private tex: THREE.DataArrayTexture[] = [];
  /** Settled once the landscapes are on it, or will never be. */
  readonly ready: Promise<boolean>;
  private readonly u;

  constructor(renderer: THREE.WebGLRenderer, high: boolean, /** In the order of the pictures. */ lands: { at: Spot; /** Half the width of its picture, as an angle, radians. */ size: number }[]) {
    this.r = renderer; const n = lands.length, frame = lands.map((l) => { const c = new THREE.Vector3(...unit(l.at)), e = new THREE.Vector3(-Math.sin(l.at.lon * DEG), 0, -Math.cos(l.at.lon * DEG)), s = new THREE.Vector3().crossVectors(e, c); return { c, e, s: s.multiplyScalar(s.y > 0 ? -1 : 1) }; });
    const blank = new THREE.DataArrayTexture(new Uint8Array(4 * n), 1, 1, n); blank.needsUpdate = true;
    this.u = {
      uMid: { value: new THREE.Vector2() }, uFocal: { value: 1 }, uAxes: { value: new THREE.Matrix3() }, uSun: { value: new THREE.Vector3() }, uPx: { value: 1 }, uDpr: { value: 1 }, uOn: { value: 0 }, uAir: { value: null as THREE.Texture | null }, uCol: { value: blank as THREE.Texture }, uHei: { value: blank as THREE.Texture },
      uC: { value: frame.map((f) => f.c) }, uE: { value: frame.map((f) => f.e) }, uS: { value: frame.map((f) => f.s) }, uK: { value: lands.map((l) => l.size) },
    };
    this.air = new THREE.WebGLRenderTarget(high ? 2048 : 1536, high ? 1024 : 768, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, anisotropy: 4 }); this.u.uAir.value = this.air.texture;
    this.mat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, uniforms: this.u, vertexShader: QUAD, fragmentShader: SHOW(n) });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, vertexShader: QUAD, fragmentShader: AIR })); this.quad.frustumCulled = false; this.scene.add(this.quad);
    this.ready = this.make(n).then(() => true, (e) => { console.warn('globe', e); return false; });
  }

  /** False while it is still being made; then there is nothing to draw yet. */ made = false;
  /** In small steps with a frame between them, so that whoever is in the menu meanwhile notices nothing. */
  private async make(n: number) {
    const r = this.r, rest = () => new Promise((f) => setTimeout(f, 24)), first = this.quad.material as THREE.Material, pics = pictures(), { width: W, height: H } = this.air, N = 16; pics.catch(() => {});
    // For the target it will be drawn into: the shader is another one for the screen.
    { const old = r.getRenderTarget(); r.setRenderTarget(this.air); const done = r.compileAsync(this.scene, this.cam); r.setRenderTarget(old); await done; }
    for (let i = 0; i < N; i++) { const old = r.getRenderTarget(), t = this.air; t.texture.generateMipmaps = i === N - 1; t.scissorTest = true; t.scissor.set(0, (H / N) * i, W, H / N); r.setRenderTarget(t); const auto = r.autoClear; r.autoClear = false; r.render(this.scene, this.cam); r.autoClear = auto; r.setRenderTarget(old); await rest(); }
    this.quad.material = this.mat; first.dispose(); await r.compileAsync(this.scene, this.cam); await this.load(n, await pics, rest); this.made = true;
  }

  private async load(n: number, pics: Blob[], rest: () => Promise<unknown>) {
    const [a, b] = await Promise.all(pics.map((q) => createImageBitmap(q, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))), S = TILE, cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true })!; cv.width = cv.height = S;
    const col = new Uint8Array(S * S * 4 * n), hei = new Uint8Array(S * S * n * 2), lamps = new Uint8Array(S * S);
    for (let k = 0; k < n; k++) {
      const x = (k % 3) * S, y = ((k / 3) | 0) * S; g.drawImage(a, x, y, S, S, 0, 0, S, S); const c = g.getImageData(0, 0, S, S).data; g.drawImage(b, x, y, S, S, 0, 0, S, S); const h = g.getImageData(0, 0, S, S).data;
      // The lights of the harbours, with those of the houses round them.
      lamps.fill(0); TOWNS[k].forEach(([u, v], j) => { for (let q = 0; q < 16; q++) { const s = (m: number) => { const f = Math.sin((k * 97 + j * 31 + q) * m) * 43758.5; return f - Math.floor(f) - 0.5; }, far = q ? 9 : 0, px = Math.round(((u + 1) / 2) * S + s(12.99) * far * 2.4), py = Math.round(((v + 1) / 2) * S + s(78.23) * far * 2.4), R = q ? 2 : 4; for (let j2 = -R; j2 <= R; j2++) for (let i2 = -R; i2 <= R; i2++) { const X = px + i2, Y = py + j2; if (X < 0 || Y < 0 || X >= S || Y >= S) continue; const o = Y * S + X; if (h[o * 4] < 65) continue; lamps[o] = Math.min(255, lamps[o] + (q ? 105 : 255) * Math.exp(-(i2 * i2 + j2 * j2) / (R * 0.9))); } } });
      for (let i = 0; i < S * S; i++) { const o = (k * S * S + i) * 4; col[o] = c[i * 4]; col[o + 1] = c[i * 4 + 1]; col[o + 2] = c[i * 4 + 2]; col[o + 3] = lamps[i]; hei[(k * S * S + i) * 2] = h[i * 4]; }
      near(h, S).forEach((v, i) => { hei[(k * S * S + i) * 2 + 1] = v; }); await rest();
    }
    a.close(); b.close();
    const set = (t: THREE.DataArrayTexture) => { t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; this.tex.push(t); return t; };
    const c = new THREE.DataArrayTexture(col, S, S, n); c.colorSpace = THREE.SRGBColorSpace; const h = new THREE.DataArrayTexture(hei, S, S, n); h.format = THREE.RGFormat; h.unpackAlignment = 1; this.u.uCol.value = set(c); this.u.uHei.value = set(h); this.u.uOn.value = 1;
  }

  /** `sun`: towards the sun as seen on the screen, right, up and towards the eye. */
  draw(orb: Orb, sun: THREE.Vector3Like = { x: -0.66, y: 0.42, z: 0.55 }) {
    if (!this.made) return false; const r = this.r, k = r.getPixelRatio(), h = r.domElement.height, [R, U, F] = orb.axes, u = this.u;
    u.uMid.value.set(orb.x * k, h - orb.y * k); u.uFocal.value = orb.focal * k; u.uDpr.value = k; u.uPx.value = orb.r * orb.zoom * k; u.uAxes.value.set(R[0], U[0], F[0], R[1], U[1], F[1], R[2], U[2], F[2]); u.uSun.value.copy(sun).normalize();
    const old = r.getRenderTarget(); r.setRenderTarget(null); r.render(this.scene, this.cam); r.setRenderTarget(old); return true;
  }
  dispose() { this.air.dispose(); this.mat.dispose(); this.quad.geometry.dispose(); for (const t of this.tex) t.dispose(); }
}

const SHOW = (n: number) => /* glsl */ `precision highp sampler2DArray; uniform vec2 uMid; uniform float uFocal, uPx, uOn, uDpr; uniform mat3 uAxes; uniform vec3 uSun; uniform sampler2D uAir; uniform sampler2DArray uCol, uHei; uniform vec3 uC[${n}], uE[${n}], uS[${n}]; uniform float uK[${n}];
  const float EYE = ${EYE.toFixed(2)};
  float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.103, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  uvec3 mixed(uvec3 v){ v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }
  vec3 dice(ivec2 c, int n){ return vec3(mixed(uvec3(uint(c.x + 4096), uint(c.y + 4096), uint(n))) >> 8u) / 16777216.0; }
  /** Many faint ones, some brighter, a few bright: each kind strewn on its own, anywhere in its square and not in every square. CSS pixels. */
  vec3 stars(vec2 p){
    vec3 c = vec3(0.0);
    for (int k = 0; k < 3; k++) { float cell = k == 0 ? 19.0 : k == 1 ? 53.0 : 167.0; ivec2 at = ivec2(floor(p / cell - 0.5));
      for (int i = 0; i < 4; i++) { ivec2 q = at + ivec2(i & 1, i >> 1); vec3 a = dice(q, k * 2), b = dice(q, k * 2 + 1); if (b.x > 0.62) continue;
        float R = max((k == 0 ? 0.42 : k == 1 ? 0.55 : 0.8) * (0.85 + 0.4 * b.y), 0.62 / uDpr), d = length(p - (vec2(q) + a.xy) * cell), L = (k == 0 ? 0.13 : k == 1 ? 0.42 : 1.1) * (0.25 + 1.1 * b.y * b.y);
        vec3 hue = a.z < 0.2 ? vec3(1.0, 0.74, 0.5) : a.z < 0.45 ? vec3(1.0, 0.93, 0.8) : a.z < 0.75 ? vec3(0.95, 0.97, 1.0) : vec3(0.66, 0.8, 1.0); c += hue * L * (exp(-d * d / (R * R)) + (k == 2 ? 0.05 * exp(-d / 1.6) : 0.0)); } }
    return c;
  }
  /** Clouds and noise over a place; the level by hand, because the map has a seam behind the date line. */
  vec4 airAt(vec3 p, float lod){ return textureLod(uAir, vec2(atan(-p.z, p.x) / 6.2831853 + 0.5, asin(clamp(p.y, -1.0, 1.0)) / 3.14159265 + 0.5), lod); }
  vec3 aces(vec3 x){ return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  void main(){
    vec2 a = (gl_FragCoord.xy - uMid) / uFocal; float q = 1.0 / sqrt(1.0 + dot(a, a)), b = EYE * length(a) * q; vec3 dir = vec3(a, -1.0) * q, c = vec3(0.0);
    float edge = clamp((1.0 - b) * uPx + 0.5, 0.0, 1.0);
    // How deep the ray dips into the air, and how much light there is where it comes closest.
    vec3 near = vec3(0.0, 0.0, EYE) + dir * EYE * q, up = normalize(near); float day = dot(up, uSun);
    if (edge < 1.0) {
      c += stars(gl_FragCoord.xy / uDpr);
      float h = max(b - 1.0, 0.0), lit = smoothstep(-0.32, 0.5, day), dusk = exp(-pow((day + 0.02) / 0.16, 2.0));
      vec3 blue = vec3(0.13, 0.34, 0.95) * exp(-h / 0.012) + vec3(0.34, 0.5, 0.72) * 0.75 * exp(-h / 0.005); c += blue * lit * 0.85 + vec3(0.9, 0.34, 0.1) * dusk * 0.35 * exp(-h / 0.008);
    }
    if (edge > 0.0) {
      float D = sqrt(max(0.0, 1.0 - b * b)); vec3 N = vec3(0.0, 0.0, EYE) + dir * (EYE * q - D), V = -dir, P = normalize(uAxes * N), S = uAxes * uSun; N = normalize(N); float nv = max(dot(N, V), 0.02), mu = dot(N, uSun);
      float px = 1.0 / (uPx * max(nv, 0.12)), lod = max(0.0, log2(px * float(textureSize(uAir, 0).x) / 6.2831853) - 0.4);
      vec4 A = airAt(P, lod); float lat = P.y;
      // Open sea: dark and blue, greener where it is cold, with currents and rises of the bed that just show.
      float cold = smoothstep(0.55, 0.92, abs(lat)); vec3 base = mix(vec3(0.0042, 0.024, 0.07), vec3(0.008, 0.034, 0.06), cold) * (0.62 + 0.8 * A.b); base += vec3(0.0, 0.012, 0.016) * smoothstep(0.52, 0.72, A.b) * (1.0 - cold);
      float land = 0.0, lamps = 0.0, calm = 0.0; vec3 n = N;
      // The landscapes. The nearest one, in the plane that touches the earth in its middle.
      float best = 1.0; int k = -1; vec2 uv = vec2(0.0); for (int i = 0; i < ${n}; i++) { if (dot(P, uC[i]) < 0.7) continue; vec2 w = vec2(dot(P, uE[i]), dot(P, uS[i])) / uK[i]; float m = pow(pow(abs(w.x), 5.0) + pow(abs(w.y), 5.0), 0.2); if (m < best) { best = m; k = i; uv = w; } }
      // Pack ice and the ice sheet, frayed at the edge. No sheet lies on open water in one piece: leads run through it.
      float rim = A.g * 0.6 + A.a * 0.4 - 0.5, pole = lat > 0.0 ? smoothstep(0.966, 0.984, lat + rim * 0.07) : smoothstep(0.93, 0.95, -lat + rim * 0.1), lead = smoothstep(0.0, 0.035, abs(A.b - 0.5)) ; float ice = pole * (lat > 0.0 ? 0.35 + 0.65 * lead : 1.0);
      vec3 snow = vec3(0.72, 0.78, 0.84) * (0.86 + 0.28 * A.g);
      if (k >= 0 && uOn > 0.0) {
        vec3 dx = dFdx(P), dy = dFdy(P); vec2 gx = vec2(dot(dx, uE[k]), dot(dx, uS[k])) / uK[k] * 0.5, gy = vec2(dot(dy, uE[k]), dot(dy, uS[k])) / uK[k] * 0.5; vec3 t = vec3(uv * 0.5 + 0.5, float(k)); vec2 e = vec2(1.0 / ${TILE}.0, 0.0); e.x = max(e.x, length(gx) * 0.7);
        vec4 pic = textureGrad(uCol, t, gx, gy); vec2 hw = textureGrad(uHei, t, gx, gy).rg; float h = hw.r, w = smoothstep(0.2, 0.95, hw.g + (A.a - 0.5) * 0.3) * (1.0 - smoothstep(0.66, 0.98, max(best, 0.92 * length(uv)) + (A.g - 0.5) * 0.8));
        float hx = textureGrad(uHei, t + e.xyy, gx, gy).r - textureGrad(uHei, t - e.xyy, gx, gy).r, hy = textureGrad(uHei, t + e.yxy, gx, gy).r - textureGrad(uHei, t - e.yxy, gx, gy).r;
        float aa = max(0.012, 0.6 * (abs(hx) + abs(hy))); land = smoothstep(0.25 - aa, 0.25 + aa, h + 0.004) * (1.0 - smoothstep(0.93, 0.99, best)); lamps = pic.a * land; float shelf = max(land, w);
        base = mix(base, pic.rgb * mix(0.5, mix(0.48, 0.85, smoothstep(0.3, 0.7, pic.g)), land), max(land, w * 0.85)); ice *= 1.0 - shelf; calm = w;
        // Height is stored as a root: its slope times the root itself is the true one.
        float s = (h - 0.25) * 2.0 * land / (e.x * 2.0) * 0.34; vec3 lean = uE[k] * hx * s + uS[k] * hy * s; n = normalize(N - lean * uAxes);
      }
      base = mix(base, snow, ice); float water = (1.0 - land) * (1.0 - ice);
      // Light of the low sun comes through a lot of air: orange, then nothing.
      float m0 = max(mu, 0.0); vec3 sun = 3.6 * exp(-vec3(0.035, 0.085, 0.2) / (m0 + 0.045)) * smoothstep(-0.03, 0.09, mu); float dusk = smoothstep(-0.2, 0.25, mu);
      // Clouds stand a little above the ground, and throw a shadow away from the sun.
      vec3 T = S - P * dot(P, S); vec3 Pc = normalize(P + (uAxes * (V - N * nv)) * 0.006 / max(nv, 0.25)); float cl = airAt(Pc, lod).r, sh = airAt(normalize(P + T * 0.013), lod + 0.5).r, thick = airAt(normalize(Pc + T * 0.011), lod).r; float clear = 1.0 - 0.94 * smoothstep(0.0, 0.6, calm); cl *= clear; sh *= clear;
      float dif = mix(max(dot(n, uSun), 0.0), m0, water); vec3 sky = vec3(0.045, 0.085, 0.16) * dusk; vec3 g = base * (sun * dif * (1.0 - 0.62 * sh) + sky * 1.4 + vec3(0.0035, 0.0055, 0.011));
      // The sun in the waves: a wide soft patch, streaked where the wind changes.
      vec3 H = normalize(uSun + V); float nh = max(dot(N, H), 0.0), ro = 0.19 + 0.12 * A.g, r2 = ro * ro, d2 = nh * nh * (r2 - 1.0) + 1.0, F = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
      g += water * (1.0 - 0.75 * sh) * sun * F * r2 / (3.14159 * d2 * d2) * 0.3 * smoothstep(0.0, 0.2, mu); g += water * vec3(0.05, 0.1, 0.19) * dusk * (0.02 + 0.5 * pow(1.0 - nv, 5.0));
      vec3 white = vec3(0.86, 0.88, 0.9) * (sun * (0.22 + 0.78 * m0) * mix(1.0, 0.62, clamp(thick * clear * 1.4 - cl * 0.5, 0.0, 1.0)) * 0.42 + sky * 1.6 + vec3(0.003, 0.0045, 0.009)); g = mix(g, white, clamp(cl * 1.15, 0.0, 0.96));
      g += vec3(1.0, 0.62, 0.26) * lamps * smoothstep(0.1, -0.12, mu) * (1.0 - 0.7 * cl) * 1.5;
      // Air between here and there: a blue veil that thickens towards the rim.
      float path = 1.0 - exp(-0.075 / (nv + 0.06)); vec3 veil = mix(vec3(0.16, 0.38, 0.92), vec3(0.42, 0.62, 0.95), path) * smoothstep(-0.14, 0.55, mu) * 0.86 + vec3(0.75, 0.26, 0.07) * exp(-pow((mu + 0.015) / 0.085, 2.0)) * 0.14; g = g * (1.0 - path * vec3(0.35, 0.55, 0.85)) + veil * path;
      c = mix(c, g, edge);
    }
    c = aces(c * 1.02); c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); gl_FragColor = vec4(c + (hash(gl_FragCoord.xy * 0.37) - 0.5) / 255.0, 1.0);
  }`;
