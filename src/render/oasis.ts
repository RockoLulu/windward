import { bendView } from './bend.ts';
import * as THREE from 'three';
import { OASIS } from '../sim/desertLand.ts';
import { hash2, lerp, smooth, vnoise } from '../sim/math.ts';
import { terrainHeight } from '../sim/world.ts';
import { FOG_GLSL, HAZE_GLSL, PANO_GLSL } from './glsl.ts';
import { hazed, type Atmosphere } from './sky.ts';

/**
 * Fields on the ground of the oasis. Families hold land side by side, each patch of it lying as its own ditch runs to the pool;
 * within it plots of uneven width and length. Returns what grows (0..1, below 0 on the banks), a number of the plot, metres to
 * the next ditch, and the furrows.
 */
export const FIELDS_GLSL = /* glsl */ `
    float hash1(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    vec4 fields(vec2 q, float px) {
      q += vec2(dots(q / 23.0, 21.0), dots(q / 23.0, 22.0)) * 5.0; vec2 g = q / 58.0, i = floor(g), f = g - i, best = vec2(0.0), at = vec2(0.0); float a = 9.0, b = 9.0;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(x, y), k = i + o; o += vec2(hash1(k), hash1(k + 41.3)) * 0.86 + 0.07 - f; float d = dot(o, o); if (d < a) { b = a; a = d; best = k; at = o; } else b = min(b, d); }
      vec2 c = q + at * 58.0; float ditch = (sqrt(b) - sqrt(a)) * 32.0, h = hash1(best + 7.7), t = atan(c.y, c.x) + (h - 0.5) * 1.1; vec2 e = vec2(cos(t), sin(t)), r = vec2(dot(q, e), dot(q, vec2(-e.y, e.x)));
      float w = mix(6.0, 13.0, hash1(best + 1.9)), l = mix(14.0, 34.0, hash1(best + 5.1)), row = floor(r.y / w), L = l * mix(0.6, 1.5, hash1(best + row * 3.17)), s = r.x + hash1(best - row * 1.7) * L, col = floor(s / L), id = hash1(best * 1.31 + vec2(row, col * 1.7));
      vec2 m = vec2(s - col * L, r.y - row * w); m = min(m, vec2(L, w) - m); if (id > 0.62) { float hx = fract(id * 37.0) * 0.4 + 0.3, d = s - (col + hx) * L; m.x = min(m.x, abs(d)); id = fract(id * 57.0 + step(0.0, d) * 0.37); }
      float bank = smoothstep(0.55, 0.2, min(m.x, m.y)) * smoothstep(1.4, 0.5, px); return vec4(id * (1.0 - bank) - bank, hash1(best + vec2(col, row) * 2.3), ditch, r.y);
    }`;
/** Colours and bumps of it: `green` 0..1 how much water the ground gets. Wants p, y, dd, far, pa..pd. */
export const FIELDS = /* glsl */ `if (green > 0.0) {
      vec3 c2, T2; float r2; flat2(3.0, far, c2, T2, r2); vec2 q = p - vec2(${OASIS.x.toFixed(1)}, ${OASIS.z.toFixed(1)}); float px = max(fwidth(q.x), fwidth(q.y)); vec4 F = fields(q, px); float id = max(F.x, 0.0), lum = 0.55 + 1.7 * dot(c2, vec3(0.33)), n6 = dots(p / 5.0, 23.0), n1 = px < 1.2 ? dots(p / 1.1, 24.0) * smoothstep(1.2, 0.3, px) : 0.0, n0 = px < 0.25 ? dots(p / 0.23, 27.0) * smoothstep(0.25, 0.06, px) : 0.0;
      // Lucerne, barley in the ear, stubble, onions in rows, earth just turned, land that lies idle.
      vec3 crop = id < 0.26 ? vec3(0.085, 0.118, 0.04) : id < 0.44 ? vec3(0.17, 0.18, 0.065) : id < 0.56 ? vec3(0.36, 0.27, 0.12) : id < 0.76 ? vec3(0.11, 0.142, 0.056) : id < 0.88 ? vec3(0.2, 0.125, 0.07) : vec3(0.34, 0.245, 0.14);
      float rows = sin((F.w + 0.03 * n1) * (id < 0.56 ? 17.0 : 9.0)) * smoothstep(0.3, 0.08, px) * (1.0 + 0.5 * n1) * (id < 0.88 ? 1.0 : 0.0), lush = id < 0.88 ? 1.0 : 0.3; crop *= (0.86 + 0.3 * F.y) * (1.0 + 0.28 * n6 + 0.3 * n1 + 0.45 * n0 + 0.3 * pc) * lum * (1.0 + 0.17 * rows);
      vec3 earth = vec3(0.32, 0.225, 0.13) * lum * (1.0 + 0.15 * n6); crop = mix(crop, earth, step(F.x, -0.001) * clamp(-F.x, 0.0, 1.0) * 0.8);
      // Ditches, grass along them, and the tracks that follow some.
      float wide = 0.16 + 0.35 * px, ditch = F.z < wide + 0.3 && px < 1.6 ? smoothstep(wide + 0.3, wide - 0.05, F.z) * smoothstep(1.6, 0.3, px) * smoothstep(-0.5, 0.0, dots(p / 17.0, 28.0)) : 0.0, verge = smoothstep(2.6 + n6, 1.0, F.z); crop = mix(crop, mix(vec3(0.09, 0.13, 0.04), earth * 1.12, step(0.62, F.y)) * lum * (1.0 + 0.3 * n1), 0.85 * verge); crop = mix(crop, vec3(0.05, 0.062, 0.036), 0.8 * ditch);
      // At the edge one plot after another has been given up to the sand, which blows in over the rest.
      float th = 0.12 + 0.62 * F.y, on = smoothstep(th - 0.05, th + 0.12, green + 0.12 * n6), blown = smoothstep(-0.15, 0.5, n6 + 0.7 * pc + 1.1 * (0.75 - green)) * smoothstep(0.95, 0.4, green); float k = on * (1.0 - 0.85 * blown);
      c = mix(c, c * vec3(0.9, 0.93, 0.8), 0.6 * green * (1.0 - k)); c = mix(c, crop, k); T = mix(T, T2 * 0.8 + vec3(0.0, 0.0, 0.25 * rows), k); rough = mix(rough, 0.95, k);
      // Shade and litter under the palms, and thickets where nobody clears them.
      float grove = smoothstep(0.02, 0.4, pd + 0.8 * dots(p / 31.0, 25.0)); c *= 1.0 - 0.25 * grove * green * (0.6 + 0.4 * n6); woods(green * smoothstep(0.42, 0.8, dots(p / 19.0, 26.0) + 0.5 * pd + 0.25 * n6 + 0.3 * green) * 0.8, vec3(0.86, 0.78, 0.8), c, T, rough, ao); }`;

/** Metres of water in the pool, by the land under it. */
const deep = (x: number, z: number) => -terrainHeight(x, z);
/** The pool lies still and dark, in the lee of its palms and mirroring them; nothing of the sea's waves is in it. */
function pool(atm: Atmosphere): THREE.Mesh {
  const R = 118, N = 59, pos: number[] = [], d: number[] = [], idx: number[] = []; for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const x = OASIS.x + ((i / N) * 2 - 1) * R, z = OASIS.z + ((j / N) * 2 - 1) * R; pos.push(x, 0.12, z); d.push(deep(x, z)); }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + N + 1; if (Math.max(d[a], d[a + 1], d[b], d[b + 1]) > -0.4) idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aD', new THREE.Float32BufferAttribute(d, 1)); g.setIndex(idx); g.computeBoundingSphere();
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: atm.u, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8, vertexShader: 'attribute float aD; varying float vDeep; varying vec3 vW; void main() { vDeep = aD; vW = position; vec4 e = viewMatrix * vec4(position, 1.0); ' + bendView('e') + ' gl_Position = projectionMatrix * e; }',
    fragmentShader: `uniform vec3 uSunCol, uSunDir, uSkyLight, uShadeK; uniform sampler2D uShade; uniform float uTime; varying float vDeep; varying vec3 vW; ${PANO_GLSL} ${FOG_GLSL} ${HAZE_GLSL}
      float h(vec2 p) { p = fract(p * vec2(0.1031, 0.113)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y * 3.7); } float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      float ripple(vec2 q, float px) { mat2 r = mat2(0.8, 0.6, -0.6, 0.8); float a = 0.0; if (px < 1.6) a += n(q * 0.55 + uTime * 0.17) * 0.09 * smoothstep(1.6, 0.5, px); if (px < 0.5) a += n(r * q * 1.9 - uTime * 0.31) * 0.03 * smoothstep(0.5, 0.15, px); if (px < 0.18) a += n(r * r * q * 5.3 + uTime * 0.6) * 0.009 * smoothstep(0.18, 0.05, px); return a; }
      void main() {
        vec2 q = vW.xz - vec2(${OASIS.x.toFixed(1)}, ${OASIS.z.toFixed(1)}); vec3 E = cameraPosition - vW; float dist = length(E), px = max(fwidth(q.x), fwidth(q.y)), D = vDeep + 0.16 * (n(q * 0.35) - 0.5) + 0.1 * (n(q * 1.3) - 0.5); if (D < 0.0) discard; vec3 V = E / dist;
        // Breaths of wind roughen it here and there.
        float puff = smoothstep(0.45, 0.75, n(q / 26.0 + uTime * 0.05)), a = ripple(q, px), s = 0.35 + 1.1 * puff; vec3 N = normalize(vec3((a - ripple(q + vec2(0.12, 0.0), px)) * 8.0 * s, 1.0, (a - ripple(q + vec2(0.0, 0.12), px)) * 8.0 * s)), R = reflect(-V, N); R.y = abs(R.y);
        float lit = uShadeK.y > 0.0 ? textureLod(uShade, vW.xz * uShadeK.xz + 0.5, 0.0).r : 1.0; vec3 L = uSkyLight * 0.9 + uSunCol * lit * max(uSunDir.y, 0.0) * 0.8;
        float az = atan(R.z, R.x), tops = 0.17 + 0.1 * n(vec2(az * 9.0, 1.0)) + 0.07 * n(vec2(az * 41.0, 4.0)), sky = smoothstep(tops - 0.05 - 0.1 * puff, tops + 0.05 + 0.1 * puff, R.y); vec3 up = mix(vec3(0.04, 0.055, 0.022) * L, skyAt(R, 2.5), sky);
        vec2 w = mat2(0.86, 0.51, -0.51, 0.86) * q; w += 5.0 * vec2(n(w * 0.16), n(w * 0.16 + 31.0)); float weed = smoothstep(0.4, 0.68, n(w * 0.11 + 7.0) * 0.5 + n(mat2(0.6, 0.8, -0.8, 0.6) * w * 0.31) * 0.3 + n(w.yx * 1.1) * 0.2); vec3 bed = mix(vec3(0.2, 0.15, 0.085), vec3(0.055, 0.075, 0.025), max(weed, smoothstep(0.3, 1.4, D))), body = mix(bed, vec3(0.016, 0.04, 0.03), 1.0 - exp(-D * vec3(1.5, 0.9, 1.1))) * L;
        float F = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0); vec3 c = mix(body, up, F) + uSunCol * lit * pow(max(dot(R, uSunDir), 0.0), 420.0) * 1.6 * F * 8.0;
        gl_FragColor = vec4(mix(c, hazeAt(-V), fogAmount(dist)), smoothstep(0.0, 0.3, D)); 
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` })); m.renderOrder = 2; return m;
}
/** A clump of reeds: blades that lean out, a few with plumes. */
function clump(high: boolean): THREE.BufferGeometry {
  const P: number[] = [], C: number[] = [], I: number[] = [], k = new THREE.Color(), put = (x: number, y: number, z: number, c: number, s: number) => { P.push(x, y, z); k.setHex(c); C.push(k.r * s, k.g * s, k.b * s); return P.length / 3 - 1; };
  for (let i = 0; i < (high ? 15 : 9); i++) {
    const a = i * 2.4, r = 0.42 * Math.sqrt((i + 0.4) / 15), t = 1.3 + 1.1 * hash2(i, 1, 61), lean = 0.1 + 0.28 * hash2(i, 2, 61), w = 0.022, x = Math.cos(a) * r, z = Math.sin(a) * r, sx = -Math.sin(a + 0.7) * w, sz = Math.cos(a + 0.7) * w, col = [0x5f6e30, 0x72763a, 0x8f8048, 0x4c5f2c][i % 4], o = P.length / 3;
    for (const [v, q] of [[0, 1], [0.55, 0.9]]) for (const s of [-1, 1]) put(x + Math.cos(a) * lean * v * v * t + sx * s * q, t * v, z + Math.sin(a) * lean * v * v * t + sz * s * q, col, 0.35 + 0.6 * v); put(x + Math.cos(a) * lean * t, t, z + Math.sin(a) * lean * t, col, 1.1); I.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4);
    if (i % 4 === 1) { const h = P.length / 3, u = x + Math.cos(a) * lean * t, v = z + Math.sin(a) * lean * t; put(u - sx * 2, t - 0.1, v - sz * 2, 0xb39a72, 0.9); put(u + sx * 2, t - 0.1, v + sz * 2, 0xb39a72, 0.9); put(u + Math.cos(a) * 0.06, t + 0.28, v + Math.sin(a) * 0.06, 0xc9b48e, 1); I.push(h, h + 1, h + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(I); return g;
}
function reeds(atm: Atmosphere, high: boolean): THREE.InstancedMesh {
  const at: [number, number, number, number][] = [], n = high ? 1500 : 650, r = (i: number, s: number) => hash2(i, s, 63);
  for (let i = 0; i < n; i++) {
    const a = r(i, 1) * 6.2832, c = Math.cos(a), s = Math.sin(a); if (vnoise(c * 2.6 + 9, s * 2.6, 64) + 0.5 * vnoise(c * 9, s * 9, 65) < -0.06) continue; let R = 20; while (R < 116 && deep(OASIS.x + c * R, OASIS.z + s * R) > 0) R += 1.5; R += lerp(-5, 1.6, r(i, 2) ** 0.7);
    const x = OASIS.x + c * R, z = OASIS.z + s * R, y = terrainHeight(x, z); if (y > -0.75 && y < 0.5) at.push([x, y, z, 0.7 + 0.65 * r(i, 3)]);
  }
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }); m.onBeforeCompile = (q) => { q.uniforms.uTime = atm.u.uTime; q.vertexShader = 'uniform float uTime;\n' + q.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position; { vec2 o = instanceMatrix[3].xz; float w = position.y * position.y * (0.035 * sin(uTime * 1.7 + o.x * 0.21 + o.y * 0.13) + 0.012 * sin(uTime * 4.1 + o.x)); transformed.xz += vec2(w, 0.5 * w); }').replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);'); q.fragmentShader = q.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);'); }; m.customProgramCacheKey = () => 'reeds';
  const M = new THREE.InstancedMesh(clump(high), hazed(m, atm), at.length), q = new THREE.Matrix4(), e = new THREE.Euler(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), V = new THREE.Vector3(); at.forEach(([x, y, z, s], i) => { M.setMatrixAt(i, q.compose(V.set(x, y - 0.05, z), Q.setFromEuler(e.set(0, i * 2.4, 0)), S.set(s, s * (0.85 + 0.3 * r(i, 4)), s))); }); M.computeBoundingSphere(); M.receiveShadow = high; return M;
}
/** What stands and lies in the middle of the oasis. */
export class Oasis {
  readonly root = new THREE.Group(); private readonly reeds: THREE.InstancedMesh; private readonly pool: THREE.Mesh; private readonly far: number;
  constructor(atm: Atmosphere, high: boolean) { this.far = high ? 900 : 500; this.pool = pool(atm); this.reeds = reeds(atm, high); this.root.add(this.pool, this.reeds); }
  update(cam: THREE.Vector3) { const d = Math.hypot(cam.x - OASIS.x, cam.y, cam.z - OASIS.z); this.reeds.visible = d < this.far; this.pool.visible = d < 9000; }
  dispose() { this.reeds.dispose(); }
}
/** How thick the palms stand: groves with fields between them, and more of them by the water. */
export const grove = (x: number, z: number, o: number) => smooth(-0.35, 0.3, vnoise(x / 31, z / 31, 66) + 0.4 * vnoise(x / 12, z / 12, 67) + 0.5 * smooth(130, 70, o));
