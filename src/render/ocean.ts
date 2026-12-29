import * as THREE from 'three';
import { smooth } from '../sim/math.ts';
import { silt } from '../sim/schlei.ts';
import { HALF_X, HALF_Z, type DepthMap, type RegionId } from '../sim/world.ts';
import { vnoise } from '../sim/landform.ts';
import type { Env } from '../sim/weather.ts';
import { TAU, mulberry } from '../sim/math.ts';
import { FOG_GLSL, HAZE_GLSL, PANO_GLSL, WAVE_GLSL } from './glsl.ts';
import { BEND_GLSL, bendOf, setBend } from './bend.ts';
import { patchTexture } from './patches.ts';
import { SeaMap } from './seamap.ts';
import type { Atmosphere } from './sky.ts';
import { finish, type Steps } from './steps.ts';
import { WASH_GLSL, washUniforms } from './wash.ts';
import type { Wake } from './wake.ts';
import { LOOKS, seen } from './realms.ts';
import type { RealmId } from '../sim/realms.ts';

const QUAD = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** Ripples too short for the maps of the sea: tile size, longest and shortest wave in metres, spread about the wind, angle of the tile to the wind. The tiles lie crosswise so that their repeats never line up. */
const BANDS = [[3.7, 0.42, 0.1, 1.05, 0.35], [9.7, 1.45, 0.36, 0.85, -0.6], [27, 4.4, 1.25, 0.7, 1.1]] as const;

/**
 * Small wind waves as animated, tileable slope maps. Every component fits the tile a whole number of
 * times and runs at its real speed. RG = slope, BA = slope squared, so mip levels keep the lost roughness.
 */
class Ripples {
  readonly rt: THREE.WebGLRenderTarget[]; private readonly mats: THREE.ShaderMaterial[]; private readonly scene = new THREE.Scene(); private readonly cam = new THREE.Camera(); private readonly quad: THREE.Mesh;
  private readonly w: { k: number[]; w: number[]; p: number[] }[]; private readonly N: number;
  constructor(high: boolean) {
    this.N = high ? 34 : 20; const px = high ? 256 : 128;
    this.rt = BANDS.map(() => new THREE.WebGLRenderTarget(px, px, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: high ? 8 : 4 }));
    this.w = BANDS.map(([size, hi, lo, spread, turn], t) => {
      const rnd = mulberry(91 + t), end = t || !high ? lo : 0.055, k: number[] = [], w: number[] = [], p: number[] = [];
      for (let i = 0; i < this.N; i++) {
        // To both sides of the wind in turn: waves that cross make peaks that come and go, waves that all run one way make a current.
        const L = hi * Math.pow(end / hi, (i + rnd()) / this.N), a = (i % 2 ? 1 : -1) * spread * Math.sqrt(-1.4 * Math.log(1 - 0.94 * rnd())) - turn, n = size / L, nx = Math.round(Math.cos(a) * n), ny = Math.round(Math.sin(a) * n), kk = (TAU / size) * Math.hypot(nx, ny);
        k.push(nx, ny); w.push(Math.sqrt(9.81 * kk + 7.3e-5 * kk ** 3)); p.push(rnd() * TAU);
      }
      return { k, w, p };
    });
    this.mats = BANDS.map((_, t) => new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { uK: { value: Array.from({ length: this.N }, (_q, i) => new THREE.Vector2(this.w[t].k[i * 2], this.w[t].k[i * 2 + 1])) }, uP: { value: new Array(this.N).fill(0) } }, vertexShader: QUAD, fragmentShader: `precision highp float; varying vec2 vUv; uniform vec2 uK[${this.N}]; uniform float uP[${this.N}];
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

type RGB = [number, number, number];
/** What the water is made of: light lost per metre, colour of deep and of shoal water, the bed, what grows on it, light through the crests, usual depth. */
export interface Water { fade: RGB; deep: RGB; shoal: RGB; bed: RGB; weed: RGB; glow: RGB; depth: number; /** White water along the shore: strength, and depth where it starts. */ surf: [number, number] }
const WATER: Record<RegionId, Water> = {
  sweden: { fade: [0.62, 0.16, 0.19], deep: [0.0035, 0.0165, 0.0215], shoal: [0.012, 0.068, 0.062], bed: [0.42, 0.36, 0.25], weed: [0.1, 0.1, 0.05], glow: [0.004, 0.036, 0.03], depth: 32, surf: [1, 0.8] },
  norway: { fade: [0.66, 0.27, 0.28], deep: [0.0022, 0.0098, 0.0125], shoal: [0.0045, 0.028, 0.026], bed: [0.17, 0.16, 0.13], weed: [0.06, 0.055, 0.025], glow: [0.003, 0.026, 0.024], depth: 90, surf: [0.35, 0.8] },
  denmark: { fade: [0.44, 0.165, 0.175], deep: [0.005, 0.0195, 0.026], shoal: [0.02, 0.06, 0.063], bed: [0.46, 0.4, 0.29], weed: [0.055, 0.07, 0.03], glow: [0.006, 0.034, 0.031], depth: 16, surf: [0.62, 0.45] },
  // Brackish and full of plankton: a hand's depth of green, then brown.
  schlei: { fade: [1.15, 0.78, 1.1], deep: [0.0085, 0.0215, 0.0215], shoal: [0.032, 0.045, 0.029], bed: [0.3, 0.27, 0.18], weed: [0.055, 0.07, 0.03], glow: [0.01, 0.029, 0.02], depth: 14, surf: [0.5, 0.35] },
  caribbean: { fade: [0.36, 0.052, 0.034], deep: [0.0016, 0.0165, 0.0455], shoal: [0.008, 0.105, 0.135], bed: [0.74, 0.7, 0.58], weed: [0.17, 0.125, 0.06], glow: [0.003, 0.05, 0.062], depth: 45, surf: [1, 0.95] },
  mediterranean: { fade: [0.4, 0.075, 0.046], deep: [0.0016, 0.0105, 0.0365], shoal: [0.004, 0.05, 0.085], bed: [0.6, 0.55, 0.43], weed: [0.05, 0.062, 0.035], glow: [0.003, 0.034, 0.05], depth: 60, surf: [0.7, 0.9] },
  ...seen('water'),
};
/** Reefs, weed and rock on the bed, 0..1 for every cell of the depth map. */
function growth(m: DepthMap, i: number, j: number): number {
  const N = m.nx, k = j * N + i, h = m.depth[k]; if (h > 0.5 || h < -26) return 0; const x = i * m.texel, z = j * m.texel;
  if (m.region in LOOKS) { const g = LOOKS[m.region as RealmId].growth; return g ? g(m, i, j) : 0; }
  // Bare rock swept by the waves, bladderwrack below it, mud in the deeps.
  if (m.region === 'sweden') return h < -12 ? 0 : smooth(0.1, -0.45, vnoise(x / 95, z / 95, 46) + 0.5 * vnoise(x / 41, z / 41, 47)) * smooth(-0.9, -2, h) * 0.85;
  if (m.region === 'norway') return 1;
  if (m.region === 'schlei') return smooth(0, 0.6, 0.6 * vnoise(x / 130, z / 130, 41) + 0.5 * vnoise(x / 55, z / 55, 42)) * smooth(-0.5, -1.3, h) * 0.85;
  if (m.region === 'denmark') return smooth(-0.1, 0.7, 0.6 * vnoise(x / 190, z / 190, 41) + 0.5 * vnoise(x / 75, z / 75, 42)) * smooth(-1.6, -3, h) * 0.8;
  const at = (a: number, b: number) => m.depth[Math.min(m.nz - 1, Math.max(0, j + b)) * N + Math.min(N - 1, Math.max(0, i + a))], bump = h - 0.25 * (at(-3, 0) + at(3, 0) + at(0, -3) + at(0, 3));
  if (m.region === 'caribbean') return h > -13 ? Math.max(smooth(0.35, 1.2, bump) * smooth(-0.5, -1.0, h - 0.4), 0.75 * smooth(0.25, 0.6, vnoise(x / 260, z / 260, 43)) * smooth(-2.2, -3.6, h)) : 0.35;
  return Math.max(smooth(0.15, 0.6, vnoise(x / 230, z / 230, 44) + 0.3 * vnoise(x / 80, z / 80, 45)) * smooth(-3, -6, h), 0.55 * smooth(1.2, 3, Math.abs(at(-1, 0) - at(1, 0)) + Math.abs(at(0, -1) - at(0, 1))) * smooth(-14, -5, h));
}

/** Boats mirrored in the water: a second, small view from below the surface. */
class Mirror {
  readonly rt: THREE.WebGLRenderTarget; readonly m = new THREE.Matrix4(); private readonly cam = new THREE.PerspectiveCamera(); private readonly w: number;
  constructor(high: boolean, w = high ? 960 : 384) { this.w = w; this.rt = new THREE.WebGLRenderTarget(this.w, this.w, { type: THREE.HalfFloatType, samples: high ? 4 : 0, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); }
  /** Point the eye below the surface and note how its picture maps back onto the water. */
  private aim(cam: THREE.PerspectiveCamera, y: number) {
    const v = this.cam, h = Math.round(this.w / Math.max(0.5, cam.aspect)); if (this.rt.height !== h) this.rt.setSize(this.w, h);
    cam.updateMatrixWorld(); const e = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld), f = new THREE.Vector3(0, 0, -1).transformDirection(cam.matrixWorld), up = new THREE.Vector3(0, 1, 0).transformDirection(cam.matrixWorld);
    v.position.set(e.x, 2 * y - e.y, e.z); v.up.set(up.x, -up.y, up.z); v.lookAt(e.x + f.x, 2 * y - e.y - f.y, e.z + f.z); v.updateMatrixWorld(); v.projectionMatrix.copy(cam.projectionMatrix); v.projectionMatrix.elements[15] = 0; // the picture in the water is that of the flat world
    this.m.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
  }
  /** Mountains: far away, so the sharp horizon at sea level is all the clipping they need. */
  renderFar(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera) {
    const near = cam.near, k = bendOf(cam); cam.near = 4; cam.updateProjectionMatrix(); this.aim(cam, 0); cam.near = near; cam.updateProjectionMatrix(); setBend(cam, k);
    const old = r.getRenderTarget(), ca = r.getClearAlpha(); r.setRenderTarget(this.rt); r.setClearAlpha(0); r.clear(); r.render(scene, this.cam); r.setRenderTarget(old); r.setClearAlpha(ca);
  }
  render(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, y: number, keep: Set<THREE.Object3D>) {
    this.aim(cam, y); const v = this.cam;
    // Oblique near plane keeps everything under water out of the picture.
    const p = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(y - 0.03)).applyMatrix4(v.matrixWorldInverse), c = new THREE.Vector4(p.normal.x, p.normal.y, p.normal.z, p.constant), P = v.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(c.x) + P[8]) / P[0], (Math.sign(c.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]); c.multiplyScalar(2 / c.dot(q)); P[2] = c.x; P[6] = c.y; P[10] = c.z + 1; P[14] = c.w; v.projectionMatrixInverse.copy(v.projectionMatrix).invert();
    const vis = scene.children.map((o) => o.visible); for (const o of scene.children) if (!keep.has(o) && !(o as THREE.Light).isLight) o.visible = false;
    const old = r.getRenderTarget(), auto = r.shadowMap.autoUpdate, ca = r.getClearAlpha(); r.shadowMap.autoUpdate = false; r.setRenderTarget(this.rt); r.setClearAlpha(0); r.clear(); r.render(scene, v);
    r.setRenderTarget(old); r.setClearAlpha(ca); r.shadowMap.autoUpdate = auto; scene.children.forEach((o, i) => { o.visible = vis[i]; });
  }
}

export class Ocean {
  /** The mesh for a bent sea, or the usual one. */ bend: (on: boolean) => void = () => {};
  readonly mesh: THREE.Mesh;
  private readonly u; private readonly ripples: Ripples; private readonly sea: SeaMap; private readonly mirror: Mirror; private readonly far: Mirror; private readonly atm: Atmosphere;
  constructor(renderer: THREE.WebGLRenderer, atm: Atmosphere, wake: Wake, high: boolean) {
    this.ripples = new Ripples(high); this.mirror = new Mirror(high); this.far = new Mirror(high, high ? 768 : 320); this.atm = atm;
    const rings = high ? 230 : 150, seg = high ? 256 : 168, R0 = 0.35, R1 = 15000, OUT = [30000, 60000, 118000]; // the last few only show from the air
    // Where the sea bends the wide steps of the outer rings would cut through it like a chord: finer ones take their place there.
    const BENT = 36, all = rings + OUT.length, pos = new Float32Array(((all + BENT) * seg + 1) * 3), cell = new Float32Array((all + BENT) * seg + 1), idx: number[] = []; let inner = 0, flat = 0;
    // Even spacing near the boat, then geometric growth to the horizon.
    let r = R0; const grow = (rr: number) => Math.max(high ? 0.28 : 0.42, rr * ((Math.PI * 2) / seg) * (rr > 900 ? 3.2 : 1.1));
    cell[0] = R0;
    for (let i = 0; i < all; i++) {
      const step = grow(r); if (i === rings - 2) inner = r; if (i === rings - 1) flat = idx.length;
      if (i >= rings - 1) r = i < rings ? R1 : OUT[i - rings];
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
    const bent = idx.slice(0, flat);
    for (let i = 0; i < BENT; i++) {
      const t = (i + 1) / BENT, q = inner * (118000 / inner) ** (t ** 1.7), was = i ? 1 + (all + i - 1) * seg : 1 + (rings - 2) * seg, now = 1 + (all + i) * seg, odd = (rings - 1 + i) % 2;
      for (let j = 0; j < seg; j++) {
        const a = ((j + odd * 0.5) / seg) * Math.PI * 2, k = now + j, j1 = (j + 1) % seg; pos[k * 3] = Math.cos(a) * q; pos[k * 3 + 2] = Math.sin(a) * q; cell[k] = Math.max(q - inner, (q * Math.PI * 2) / seg);
        if (odd) bent.push(was + j, was + j1, k, was + j1, now + j1, k); else bent.push(was + j, now + j1, k, was + j, was + j1, now + j1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('cell', new THREE.BufferAttribute(cell, 1));
    g.setIndex(idx); const plain = g.index!, curved = new THREE.BufferAttribute(new Uint32Array(bent), 1); this.bend = (on) => { const want = on ? curved : plain; if (g.index !== want) g.setIndex(want); };
    this.u = {
      ...atm.u, ...washUniforms, /* A coast goes into the haze, not the water. */ uVeil: { value: 0 },
      uOrigin: { value: new THREE.Vector2() },
      uRipA: { value: this.ripples.rt[0].texture }, uRipB: { value: this.ripples.rt[1].texture }, uRipC: { value: this.ripples.rt[2].texture }, uFoam: { value: foamTexture(renderer, high ? 1024 : 512) },
      uRefl: { value: this.mirror.rt.texture }, uReflM: { value: this.mirror.m }, uReflOn: { value: 0 }, uReflY: { value: 0 }, uFar: { value: this.far.rt.texture }, uFarM: { value: this.far.m }, uFarOn: { value: 0 },
      uPatch: { value: patchTexture() }, uFade: { value: new THREE.Vector3() }, uDeep: { value: new THREE.Vector3() }, uShoal: { value: new THREE.Vector3() }, uBed: { value: new THREE.Vector3() }, uWeed: { value: new THREE.Vector3() }, uGlow: { value: new THREE.Vector3() }, uSeabed: { value: 32 }, uSurf: { value: new THREE.Vector3(1, 1.5) },
      uDepth: { value: null as THREE.DataTexture | null }, uMapK: { value: new THREE.Vector2(1, 1) },
      uWake: { value: wake.rt.texture }, uWakeO: { value: wake.origin }, uWakeS: { get value() { return wake.size; } },
      uSea: { value: new THREE.Vector3(0, 0, 1) }, uDrift: { value: new THREE.Vector2() }, uDrift2: { value: new THREE.Vector2() },
      uWind: { value: 6 }, uGust: { value: 0.2 }, uRain: { value: 0 }, uWindDir: { value: new THREE.Vector2(0, 1) }, uHs: { value: 0.5 }, uTurn: { value: BANDS.map(() => new THREE.Vector2(1, 0)) },
      uNear: { value: null as THREE.Texture | null }, uWide: { value: null as THREE.Texture | null }, uNearAt: { value: new THREE.Vector4() }, uWideAt: { value: new THREE.Vector4() },
    };
    this.sea = new SeaMap(high, this.u);
    // Pixels where the sea is in front are marked, so that foils below can be drawn through it.
    const mat = new THREE.ShaderMaterial({
      stencilWrite: true, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp, uniforms: this.u, 
      vertexShader: /* glsl */ `
        attribute float cell;
        uniform vec2 uOrigin, uMapK; uniform vec4 uNearAt, uWideAt; uniform sampler2D uDepth;
        varying vec3 vW; varying vec2 vQ; varying vec2 vS; varying vec2 vMap; varying vec2 vIn; varying float vAtt; varying float vY; varying float vVar;
        ${WAVE_GLSL}
        ${WASH_GLSL}
        ${BEND_GLSL}
        void main(){
          vec2 p = position.xz;
          vMap = (p + uOrigin) * uMapK + 0.5;
          vec2 dm = texture2D(uDepth, vMap).rg;
          vec2 inb = step(vec2(0.0), vMap) * step(vMap, vec2(1.0));
          // The lee of an island has a hard edge on the map, which only shows from the air.
          float up = smoothstep(60.0, 400.0, cameraPosition.y); if (up > 0.0) { float m = dm.g; for (int i = 0; i < 8; i++) { float a = float(i) * 2.4; m += texture2D(uDepth, vMap + vec2(cos(a), sin(a)) * uMapK * (120.0 + 70.0 * float(i))).g; } dm.g = mix(dm.g, mix(m / 9.0, 1.0, 0.5), up); }
          vAtt = mix(1.0, dm.g, inb.x * inb.y);
          vec3 d; float fold; gerstner(p, cell, vAtt, d, vS, fold);
          // Rest position: everything that lies on the water is drawn there and swings with it.
          vQ = p + uOrigin; vY = d.y; float far = distance(cameraPosition, vec3(vQ.x, 0.0, vQ.y)); vVar = 0.0;
          vec2 e = abs(vQ - uNearAt.xy) / uNearAt.z, g = abs(vQ - uWideAt.xy) / uWideAt.z; vIn = 1.0 - smoothstep(vec2(0.38), vec2(0.48), vec2(max(e.x, e.y), max(g.x, g.y))); vIn.x *= 1.0 - smoothstep(120.0, 300.0, cameraPosition.y); // from high up its edge would show
          // Big waves too fine for the map or for this distance become roughness.
          float fine = max(mix(mix(cell, uWideAt.w, vIn.y), uNearAt.w, vIn.x), far * 0.003);
          for (int i = 2; i < NW; i++) { float a = uAmp[i] * uWave[i].z * vAtt; vVar += 0.5 * a * a * smoothstep(0.9, 2.1, uWave[i].z * fine); }
          vec3 w = vec3(p.x + d.x + uOrigin.x, d.y, p.y + d.z + uOrigin.y); if (uWashN > 0) w.y += washAt(w.xz, cell).x;
          vW = w;
          w.y -= sunk(w); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSea; uniform vec2 uOrigin, uDrift, uDrift2, uWakeO, uWindDir; uniform float uTime, uWakeS, uWind, uGust, uRain, uHs, uReflOn, uCover, uDay; uniform vec3 uSunDir, uSunCol, uSkyLight; uniform mat4 uReflM, uFarM; uniform vec4 uNearAt, uWideAt; uniform float uReflY, uFarOn, uSeabed; uniform vec3 uSurf; uniform vec3 uFade, uDeep, uShoal, uBed, uWeed, uGlow; uniform vec2 uTurn[3]; uniform vec3 uShadeK;
        uniform sampler2D uRipA, uRipB, uRipC, uNear, uWide, uFoam, uDepth, uWake, uNoise, uRefl, uFar, uShade, uPatch;
        varying vec3 vW; varying vec2 vQ; varying vec2 vS; varying vec2 vMap; varying vec2 vIn; varying float vAtt; varying float vY; varying float vVar;
        ${WASH_GLSL}
        ${PANO_GLSL}
        ${FOG_GLSL}
        ${HAZE_GLSL}
        // Slope map turned by an angle; the variance is close enough to even in all directions.
        void band(sampler2D t, vec2 p, vec2 dir, float size, float amp, inout vec2 s, inout float var) {
          vec4 q = texture2D(t, vec2(dot(p, dir), dot(p, vec2(-dir.y, dir.x))) / size);
          s += (dir * q.x + vec2(-dir.y, dir.x) * q.y) * amp; var += max(0.0, q.z + q.w - dot(q.xy, q.xy)) * amp * amp;
        }
        void main(){
          // The same places on the water, whatever coordinates the land has.
          vec2 Q = vQ * uSea.z + uSea.xy, O = Q - vQ;
          vec3 toCam = cameraPosition - vW; float dist = length(toCam); vec3 V = toCam / dist;
          float foot = dist * 0.0016 / max(0.06, V.y);
          vec4 sn = texture2D(uNear, (vQ - uNearAt.xy) / uNearAt.z + 0.5), sw = texture2D(uWide, (vQ - uWideAt.xy) / uWideAt.z + 0.5);
          vec4 sea = mix(mix(vec4(vS, 0.0, 0.0), sw, vIn.y), sn, vIn.x); vec2 slope = sea.xy;
          float var = max(vVar, 0.0); // multisampling can extrapolate below zero at the rim
          // Gusts: the same field the sails feel, drawn as cat's paws.
          vec2 X = (uSea.z < 0.0 ? uSea.xy - vW.xz : vW.xz + O) - uDrift, X2 = X + uDrift - uDrift2, bent = vec2(0.0); float up = smoothstep(60.0, 400.0, cameraPosition.y);
          // One sees many tiles at once from the air: bend them out of their rows.
          if (up > 0.0) { bent = up * 900.0 * (vec2(texture2D(uNoise, Q / 6100.0).r, texture2D(uNoise, Q.yx / 5300.0 + 0.4).r) - 0.5); X += bent; X2 += bent * 0.7; }
          float gust = 0.62 * (texture2D(uNoise, X / 1100.0).r * 2.0 - 1.0) + 0.38 * (texture2D(uNoise, X2 / 370.0 + vec2(0.37, 0.11)).r * 2.0 - 1.0);
          float local = uWind * max(0.25, 1.0 + uGust * gust * 1.7) * mix(0.45, 1.0, smoothstep(0.1, 0.6, vAtt));
          // Within a gust the wind strikes in patches; in light air some water stays slick.
          float paw = texture2D(uNoise, vec2(dot(X2, uWindDir) / 210.0, dot(X2, vec2(-uWindDir.y, uWindDir.x)) / 120.0)).r, slick = texture2D(uNoise, (Q + bent * 1.6) / 340.0).r; slick = mix(slick, 0.5 * slick + 0.5 * texture2D(uNoise, (Q.yx - bent) / 1130.0).r, up);
          local *= 1.0 + (paw - 0.5) * 0.7 * min(1.0, uGust * 4.0);
          // Cox and Munk: mean square slope grows with the wind.
          float mss = 0.0012 + 0.0030 * local;
          float shade = 0.0; vec2 wk = vec2(0.0); vec2 wuv = (vQ - uWakeO) / uWakeS + 0.5; vec2 wg = vec2(0.0);
          if (wuv.x > 0.0 && wuv.x < 1.0 && wuv.y > 0.0 && wuv.y < 1.0) {
            float edge = smoothstep(0.5, 0.42, max(abs(wuv.x - 0.5), abs(wuv.y - 0.5))); vec3 wt = texture2D(uWake, wuv).rgb * edge; wk = wt.rg; shade = wt.b;
            float e = 1.5 / 512.0; wg = vec2(texture2D(uWake, wuv + vec2(e, 0.0)).r - texture2D(uWake, wuv - vec2(e, 0.0)).r, texture2D(uWake, wuv + vec2(0.0, e)).r - texture2D(uWake, wuv - vec2(0.0, e)).r) * edge;
          }
          if (uWashN > 0) { slope += washAt(vW.xz, foot).yz; wk = max(wk, washFoam(vW.xz)); }
          // Churned water behind a boat lies flatter to the wind but rougher up close.
          float calm = 1.0 - 0.45 * wk.g;
          // Ripples need a breath of wind to form, and they crowd on the crests of the bigger waves.
          float rough = sqrt(mss) * calm * mix(smoothstep(0.35, 0.62, slick) * 0.75 + 0.25, 1.0, smoothstep(2.5, 6.0, local)) * clamp(1.0 + 2.2 * sea.a, 0.45, 1.7);
          band(uRipA, Q, uTurn[0], ${BANDS[0][0].toFixed(1)}, rough * 0.55, slope, var); band(uRipA, Q * 3.3 + 1.7, uTurn[0], ${BANDS[0][0].toFixed(1)}, rough * 0.42, slope, var); band(uRipB, Q, uTurn[1], ${BANDS[1][0].toFixed(1)}, rough * 0.48, slope, var); band(uRipC, Q, uTurn[2], ${BANDS[2][0].toFixed(1)}, rough * 0.38, slope, var);
          var += mss * calm * 0.16; // what is finer still
          slope -= wg * 0.55; { vec2 s0 = vec2(0.0); float v0 = 0.0; band(uRipA, Q.yx * 1.3, vec2(0.8, 0.6), ${BANDS[0][0].toFixed(1)}, 0.16 * wk.g, s0, v0); slope += s0; var += v0; }
          if (uRain > 0.01) {
            // Rings from single drops close by, plain roughness further out.
            float near = exp(-dist / 22.0); for (int i = 0; i < 2; i++) { vec2 q = vQ * (3.1 + float(i) * 1.7) + float(i) * 9.3, c = floor(q), f = fract(q) - 0.5; float h = fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5), tt = uTime * 1.7 + h * 9.0, a = fract(tt), h2 = fract(h * 91.7 + floor(tt) * 0.618); f -= (vec2(h2, fract(h2 * 57.3)) - 0.5) * 0.5; float d = length(f), w = sin((d - a * 0.42) * 62.0) * exp(-pow((d - a * 0.42) * 16.0, 2.0)) * (1.0 - a) * step(h2, uRain); slope += f / max(d, 0.02) * w * 0.5 * near; }
            var += 0.012 * uRain;
          }
          vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
          // Facets turned away are hidden by the ones in front.
          float ndv = dot(N, V); if (ndv < 0.03) { N = normalize(N + V * (0.03 - ndv)); ndv = 0.03; }
          float sg = sqrt(var), sun = max(uSunDir.y, 0.0);
          vec3 Rf = reflect(-V, N); Rf.y = abs(Rf.y); Rf = normalize(Rf + vec3(0.0, sg * 0.75 * (1.0 - Rf.y) + 0.004, 0.0));
          float F = 0.02 + 0.98 * pow(1.0 - ndv, 5.0 * exp(-2.69 * sg)) / (1.0 + 22.7 * pow(sg, 1.5));
          float sl = clamp(1.6 + log2(1.0 + sg * 42.0), 0.0, 5.5); vec3 sky = skyAt(Rf, sl); if (${high} && up > 0.0) { vec3 sd = vec3(-Rf.z, 0.0, Rf.x) * 0.0046 * exp2(sl), m = sky * 0.4 + 0.3 * (skyAt(normalize(Rf + sd), sl) + skyAt(normalize(Rf - sd), sl)); sky = mix(sky, m, up); } sky = min(sky, vec3(9.0));
          // Shade of the mountains, and the mountains themselves: they fill the lower sky the way they do in a real fjord.
          float lit = uShadeK.y > 0.0 ? shadeAt(uShade, vW.xz * uShadeK.xz) : 1.0;
          if (uFarOn > 0.0) {
            vec4 acc = vec4(0.0); float lod = clamp(log2(1.0 + sg * 30.0), 0.0, 4.0); for (int i = 0; i < 3; i++) { vec3 q3 = normalize(Rf + vec3(0.0, (float(i) - 1.0) * sg * 0.5, 0.0)); vec4 q = uFarM * vec4(vW + q3 * 900.0, 1.0); vec2 r = q.xy / q.w, in2 = smoothstep(vec2(-0.12), vec2(0.0), r) * smoothstep(vec2(-0.12), vec2(0.0), 1.0 - r); acc += textureLod(uFar, clamp(r, 0.004, 0.996), lod) * (q.w > 0.0 ? in2.x * in2.y : 0.0); }
            acc /= 3.0; sky = sky * (1.0 - acc.a * uFarOn) + acc.rgb * uFarOn;
          }
          if (uReflOn > 0.0) {
            // The picture stretches down the wave faces the way real reflections do.
            float amp = min(2.6, 0.35 + dist * 0.09); vec4 acc = vec4(0.0);
            for (int i = 0; i < 3; i++) { float o = (float(i) - 1.0) * sg * 0.8; vec4 q = uReflM * vec4(vW.x + N.x * amp + V.x * o * amp, uReflY, vW.z + N.z * amp + V.z * o * amp, 1.0); vec2 r = q.xy / q.w; vec2 in2 = smoothstep(vec2(0.0), vec2(0.03), r) * smoothstep(vec2(0.0), vec2(0.03), 1.0 - r); acc += textureLod(uRefl, r, clamp(sg * 14.0, 0.0, 3.0)) * in2.x * in2.y; }
            acc /= 3.0; sky = sky * (1.0 - acc.a * uReflOn) + acc.rgb * uReflOn;
          }
          // Light that went in and came back out.
          vec4 dm = texture2D(uDepth, vMap); vec3 fade = mix(uFade, vec3(1.5, 1.95, 3.0), dm.a), glow = mix(uGlow, vec3(0.024, 0.02, 0.009), dm.a); /* Silt and algae: brown water. */ vec2 inb = step(vec2(0.002), vMap) * step(vMap, vec2(0.998));
          float depth = mix(uSeabed, max(-dm.r + vY * 0.5, 0.0), inb.x * inb.y);
          vec3 down = uSunCol * lit * sun * 0.318 * (1.0 - 0.93 * smoothstep(0.55, 1.0, uCover)) * (1.0 - 0.85 * shade) + uSkyLight * (1.0 - 0.45 * shade);
          vec3 deep = mix(uDeep, vec3(0.052, 0.037, 0.0165), dm.a), refr = refract(-V, N, 0.75);
          vec3 sand = uBed; if (dm.b > 0.004 && depth < 24.0) { float g1 = texture2D(uPatch, vW.xz / 330.0).r, g2 = texture2D(uPatch, vW.zx / 96.0).r; sand = mix(uBed, uWeed * (0.6 + 0.8 * g2), smoothstep(0.2, 0.8, dm.b + (g1 - 0.5) * 0.7 + (g2 - 0.5) * 0.6)); }
          vec3 att = exp(-fade * depth * (1.0 + 1.0 / max(0.35, -refr.y)));
          float ca = texture2D(uRipB, Q / 9.7 + slope * 0.08).x, film = uSurf.y < 0.3 ? smoothstep(0.0, 1.6, depth) : 1.0; /* A hand's breadth of water gathers none. */ sand *= mix(0.6, 1.0, film) + film * (0.55 * ca * exp(-depth * 0.5) + 3.0 * sea.a * exp(-depth * 0.2)) * (1.0 - uCover); // crests gather the light on the bed
          vec3 murk = mix(deep, mix(uShoal, vec3(0.082, 0.06, 0.028), dm.a), exp(-depth * 0.14));
          vec3 body = mix(murk, sand, att) * down;
          float lift = clamp(vY / max(uHs, 0.15) + 0.25, 0.0, 1.5), away = pow(max(0.0, dot(normalize(-V.xz + 1e-4), normalize(uSunDir.xz + 1e-4))), 3.0) * (1.0 - V.y);
          body += glow * down * lift * (0.3 + smoothstep(0.02, 0.4, length(slope)) * 0.8) * vAtt;
          body += glow * vec3(1.5, 1.72, 1.67) * uSunCol * lit * away * lift * max(0.0, 0.25 + 2.0 * dot(slope, normalize(uSunDir.xz + 1e-4))) * (1.0 - uCover * 0.85) * 0.55 * vAtt;
          vec3 c = body * (1.0 - F) + sky * F;
          // Sun glitter from the slopes that are too small to see.
          vec3 H = normalize(V + uSunDir); float hy = max(H.y, 0.05); vec2 hs = -H.xz / hy + vec2(0.0); vec2 ds = hs - (-N.xz / max(N.y, 0.05)); float s2 = 2.0 * max(var * 0.5, 0.00035);
          float pdf = exp(-dot(ds, ds) / s2) / (3.14159 * s2), Fh = 0.02 + 0.98 * pow(1.0 - max(dot(H, V), 0.0), 5.0);
          vec3 glint = uSunCol * lit * min(pdf * Fh / (4.0 * hy * hy * hy * hy * max(ndv, 0.08)), 55.0) * smoothstep(-0.01, 0.05, uSunDir.y) * (1.0 - 0.985 * smoothstep(0.45, 0.95, uCover)) * (1.0 - 0.9 * shade);
          c += glint;
          // Foam: breaking crests, the lace they leave, wakes and surf.
          vec2 fp = Q; vec4 f1 = texture2D(uFoam, fp / 5.3), f2 = texture2D(uFoam, fp.yx / 17.0 + 0.3), f3 = texture2D(uFoam, fp / 71.0);
          float order = f1.r * 0.62 + f2.r * 0.38, caps = smoothstep(5.0, 16.0, local);
          // White water where a crest broke; it stays behind and thins out to lace. Too far off to see single ones there is an even share of it.
          float broke = sea.b * 0.82 + (1.0 - vIn.y) * caps * caps * 0.1;
          // Streaks along the wind, only when it blows hard.
          vec2 al = vec2(dot(Q, uWindDir) / 60.0, dot(Q, vec2(-uWindDir.y, uWindDir.x)) / 9.0);
          float streak = 0.0; if (uWind > 7.0) streak = smoothstep(11.5, 19.0, local) * smoothstep(0.45, 0.8, texture2D(uFoam, al).b) * 0.4;
          float surf = smoothstep(uSurf.y, 0.05, depth + sin(uTime * 0.8 + depth * 3.0 + f3.b * 6.0) * (uSurf.y < 0.3 ? 0.1 : 0.3));
          float want = max(broke, max(streak, max(surf * 0.95 * uSurf.x * mix(1.0, smoothstep(0.3, 0.7, vAtt), uSurf.z), wk.r * 1.15)));
          float foam = smoothstep(1.0 - want, 1.0 - want + 0.24, order * 0.92 + 0.04) * smoothstep(0.02, 0.16, want);
          foam = mix(foam, want * want * 0.85, smoothstep(0.6, 2.4, foot));
          vec3 fN = normalize(N + vec3(f1.g - 0.5, 0.0, f2.g - 0.5) * 0.5);
          vec3 fc = 0.78 * (uSunCol * lit * 0.318 * max(0.0, dot(fN, uSunDir)) * (1.0 - 0.95 * smoothstep(0.55, 1.0, uCover)) + uSkyLight) * (0.62 + 0.4 * f1.g + 0.14 * f2.r);
          // Bubbles below the surface tint the water around the foam.
          c += vec3(0.018, 0.08, 0.074) * down * smoothstep(0.05, 0.9, want) * (1.0 - F);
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

  setMap(map: DepthMap) { finish(this.chart(map)); this.tint(map.region, null, 0); }
  /** Out at sea between two charts: deep water everywhere. */
  /** How much of the coast's mirror image is left. */ coast = 1;
  blank() { const t = new THREE.DataTexture(new Uint16Array([-60, 1, 0, 0].map((v) => THREE.DataUtils.toHalfFloat(v))), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType); t.needsUpdate = true; this.u.uDepth.value?.dispose(); this.u.uDepth.value = t; }
  /** Colours of the water, on the way to those of region `b`. */
  tint(a: RegionId, b: RegionId | null, k: number) {
    const A = WATER[a], B = b ? WATER[b] : A, u = this.u, v = this.other; if (!b) k = 0; for (const [c, p, q] of [[u.uFade, A.fade, B.fade], [u.uDeep, A.deep, B.deep], [u.uShoal, A.shoal, B.shoal], [u.uBed, A.bed, B.bed], [u.uWeed, A.weed, B.weed], [u.uGlow, A.glow, B.glow]] as const) c.value.set(...p).lerp(v.set(...q), k);
    u.uSeabed.value = A.depth + (B.depth - A.depth) * k; u.uSurf.value.set(...A.surf, a === 'schlei' || a === 'desert' ? 1 : 0);
  }
  private readonly other = new THREE.Vector3();
  *chart(map: DepthMap): Steps {
    const N = map.nx, n = N * map.nz, d = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { if (!(i & 8191)) yield; d[i * 4] = map.depth[i]; d[i * 4 + 1] = map.shelter[i]; d[i * 4 + 2] = growth(map, i % N, (i / N) | 0); d[i * 4 + 3] = map.region === 'schlei' ? silt(((i % N) + 0.5) * map.texel - HALF_X, (((i / N) | 0) + 0.5) * map.texel - HALF_Z) : 0; }
    // Half floats filter linearly on every WebGL2 device.
    const h = new Uint16Array(d.length); for (let i = 0; i < d.length; i++) { if (!(i & 131071)) yield; h[i] = THREE.DataUtils.toHalfFloat(d[i]); }
    const t = new THREE.DataTexture(h, N, map.nz, THREE.RGBAFormat, THREE.HalfFloatType);
    t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
    yield; this.u.uMapK.value.set(1 / (N * map.texel), 1 / (map.nz * map.texel)); this.u.uDepth.value?.dispose(); this.u.uDepth.value = t;
  }

  /** Mirror the given boats in a surface at height y. */
  reflect(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, y: number, keep: Set<THREE.Object3D>) {
    const on = keep.size > 0 && cam.position.y > y + 0.2; this.u.uReflOn.value = on ? 1 : 0; this.u.uReflY.value = y; if (on) this.mirror.render(r, scene, cam, y, keep);
    const land = this.atm.farLand; this.u.uFarOn.value = land && cam.position.y > 0 ? this.coast : 0; if (this.u.uFarOn.value > 0 && land) this.far.renderFar(r, land, cam);
  }

  update(r: THREE.WebGLRenderer, env: Env, focus: THREE.Vector3) {
    this.ripples.render(r, env.t);
    const u = this.u, w = env.now, sea = this.sea;
    u.uOrigin.value.set(focus.x, focus.z);
    // Same wrap for every scale so the pattern never jumps.
    u.uSea.value.set(env.ox, env.oz, env.sx); u.uDrift.value.set(env.driftX, env.driftZ); u.uDrift2.value.set(env.driftX * 1.25, env.driftZ * 1.25);
    u.uWind.value = w.wind; u.uGust.value = w.gust; u.uRain.value = w.rain; u.uHs.value = env.waves.hs;
    // The direction of the session, like the big waves: a pattern turned with every shift of the wind would sweep over the water at metres per second.
    const a = env.cfg.windFrom + Math.PI, x = Math.sin(a), z = -Math.cos(a); u.uWindDir.value.set(x, z);
    BANDS.forEach((b, i) => { const c = Math.cos(b[4]), s = Math.sin(b[4]); u.uTurn.value[i].set(c * x - s * z, s * x + c * z); });
    sea.update(r, env, focus); u.uNear.value = sea.near.rt[0].texture; u.uWide.value = sea.wide.rt[0].texture;
    u.uNearAt.value.set(sea.near.at.x, sea.near.at.y, sea.near.size, sea.near.size / sea.near.px); u.uWideAt.value.set(sea.wide.at.x, sea.wide.at.y, sea.wide.size, sea.wide.size / sea.wide.px);
  }
}
