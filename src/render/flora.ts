import * as THREE from 'three';
import { mulberry, smooth } from '../sim/math.ts';
import { loadTexture, quality } from './assets.ts';
import { hazed, type Atmosphere } from './sky.ts';
import { merge, tube } from './boatParts.ts';

export type Kind = 'pine' | 'spruce' | 'birch' | 'juniper';
export const KINDS: Kind[] = ['pine', 'spruce', 'birch', 'juniper'];
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** Column and row of each species on the foliage sheet. */
const CELL: Record<Kind, [number, number]> = { pine: [0, 0], spruce: [1, 0], birch: [0, 1], juniper: [1, 1] };

/** One tree, one unit tall: wood plus branch cards whose normals follow the crown so light wraps around it. */
function grow(kind: Kind, seed: number): { wood: THREE.BufferGeometry | null; leaf: THREE.BufferGeometry } {
  const r = mulberry(seed), P: number[] = [], N: number[] = [], U: number[] = [], C: number[] = [], I: number[] = [], wood: THREE.BufferGeometry[] = [], [cx, cy] = CELL[kind];
  const mid = kind === 'pine' ? 0.72 : kind === 'birch' ? 0.62 : kind === 'spruce' ? 0.3 : 0.2, flat = kind === 'spruce' ? 0.35 : 1;
  const card = (o: THREE.Vector3, d: THREE.Vector3, size: number, roll: number, w = 1) => {
    const f = d.clone().normalize(), s = V(-f.z, 0, f.x); if (s.lengthSq() < 0.01) s.set(1, 0, 0); s.normalize().applyAxisAngle(f, roll); const k = P.length / 3;
    for (const [a, b] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]) {
      const p = o.clone().addScaledVector(s, a * size * w).addScaledVector(f, b * size); P.push(p.x, p.y, p.z);
      const n = V(p.x, (p.y - mid) * flat + 0.12, p.z).normalize(); N.push(n.x, n.y, n.z); U.push((cx + 0.5 + a * 0.985) / 2, 1 - (cy + 1 - b * 0.985 - 0.007) / 2);
      // Inner foliage sees less sky.
      const e = Math.hypot(p.x, p.z) / (kind === 'pine' ? 0.26 : 0.2), q = 0.42 + 0.58 * Math.min(1, e) * (0.75 + 0.25 * smooth(0.2, 0.9, p.y)); C.push(q, q, q);
    }
    I.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  const trunk = (pts: THREE.Vector3[], r0: number, r1: number) => { for (let i = 1; i < pts.length; i++) wood.push(tube(pts[i - 1], pts[i], r0 + ((r1 - r0) * (i - 1)) / (pts.length - 1), r0 + ((r1 - r0) * i) / (pts.length - 1), 6)); };
  if (kind === 'pine') {
    // Scots pine: bare orange stem, open crown in tiers, flattened by the wind.
    const lean = (r() - 0.5) * 0.12, at = (t: number) => V(lean * t * t + Math.sin(t * 5 + seed) * 0.012, t * 0.95, Math.cos(t * 4 + seed) * 0.012); trunk([0, 0.25, 0.5, 0.75, 1].map(at), 0.018, 0.005);
    for (let i = 0; i < 17; i++) { const t = 0.42 + 0.56 * (i / 16), a = i * 2.4 + r() * 0.8, len = (0.27 - 0.17 * smooth(0.6, 1, t)) * (0.7 + r() * 0.5) * (t < 0.55 ? 0.8 : 1), o = at(t), d = V(Math.cos(a), 0.18 + 0.5 * t * r(), Math.sin(a)).normalize(), e = o.clone().addScaledVector(d, len); wood.push(tube(o, e, 0.0045, 0.002, 4)); for (let k = 0; k < 4; k++) card(o.clone().lerp(e, 0.35 + 0.2 * k), V(d.x + (r() - 0.5) * 1.3, 0.25 + r() * 0.55, d.z + (r() - 0.5) * 1.3), 0.15 + r() * 0.06, r() * 3.1); }
    for (let k = 0; k < 4; k++) card(at(0.93), V(r() - 0.5, 0.9, r() - 0.5), 0.15, r() * 3);
  } else if (kind === 'spruce') {
    trunk([V(0, 0, 0), V(0, 0.98, 0)], 0.016, 0.003);
    for (let i = 0; i < 74; i++) { const t = 0.05 + 0.93 * (i / 73), a = i * 2.39996 + r() * 0.5, len = (0.235 * Math.pow(1 - t, 0.8) + 0.035) * (0.78 + r() * 0.4), droop = 0.45 * (1 - t) - 0.35 * t; card(V(Math.cos(a) * 0.006, t, Math.sin(a) * 0.006), V(Math.cos(a), -droop, Math.sin(a)), len, (r() - 0.5) * 0.9, 0.85); }
    for (let k = 0; k < 3; k++) card(V(0, 0.9, 0), V(0, 1, 0.01), 0.11, k * 1.05, 0.5);
  } else if (kind === 'birch') {
    const lean = (r() - 0.5) * 0.14, at = (t: number) => V(lean * t * t + Math.sin(t * 6 + seed) * 0.014, t * 0.9, Math.sin(t * 4.6) * 0.012); trunk([0, 0.3, 0.6, 1].map(at), 0.013, 0.003);
    for (let i = 0; i < 26; i++) { const t = 0.28 + 0.68 * (i / 25), a = i * 2.4 + r(), len = (0.06 + 0.17 * Math.sin(Math.min(1, (t - 0.2) * 1.35) * 2.7)) * (0.7 + r() * 0.6), o = at(t), d = V(Math.cos(a), 0.75, Math.sin(a)).normalize(), e = o.clone().addScaledVector(d, len); wood.push(tube(o, e, 0.0035, 0.0015, 4)); card(e.clone().addScaledVector(d, -0.05), V(d.x + (r() - 0.5), 0.2 - r() * 0.7, d.z + (r() - 0.5)), 0.2 + r() * 0.06, r() * 3); card(o.clone().lerp(e, 0.5), V(d.x + (r() - 0.5), 0.3, d.z + (r() - 0.5)), 0.17, r() * 3); }
  } else for (let i = 0; i < 13; i++) { const a = i * 2.4, q = r() * 0.45; card(V(Math.cos(a) * q, -0.08, Math.sin(a) * q), V(Math.cos(a) * 0.5, 0.8, Math.sin(a) * 0.5), 0.75 + r() * 0.4, r() * 3); }
  const g = new THREE.BufferGeometry(); for (const [n, d, s] of [['position', P, 3], ['normal', N, 3], ['uv', U, 2], ['color', C, 3]] as const) g.setAttribute(n, new THREE.Float32BufferAttribute(d, s)); g.setIndex(I);
  return { wood: wood.length ? merge(wood) : null, leaf: g };
}

const VIEWS = 8, PX = 128;
/** All woodland: real branches close by, pictures of the same trees beyond. */
export class Flora {
  readonly root = new THREE.Group();
  private readonly all: { kind: Kind; v: number; x: number; y: number; z: number; s: number; w: number; r: number }[];
  private readonly near: { kind: Kind; v: number; wood: THREE.InstancedMesh | null; leaf: THREE.InstancedMesh }[] = []; private far: THREE.Mesh | null = null; private readonly farGeo = new THREE.InstancedBufferGeometry();
  private readonly u = { uTime: { value: 0 }, uWind: { value: 0.2 }, uNear: { value: quality.high ? 150 : 60 } }; private readonly at = new THREE.Vector3(1e9, 0, 0); private ready = false; private readonly atm: Atmosphere; private readonly cell = 160; private readonly grid = new Map<string, number[]>();
  constructor(list: Flora['all'], renderer: THREE.WebGLRenderer, atm: Atmosphere) {
    this.all = list; this.atm = atm; list.forEach((t, i) => { const k = `${Math.floor(t.x / this.cell)},${Math.floor(t.z / this.cell)}`; const g = this.grid.get(k); if (g) g.push(i); else this.grid.set(k, [i]); });
    void loadTexture(`nature/foliage${quality.high ? '' : '-s'}.webp`, { srgb: true }).then((t) => this.build(t, renderer)).catch((e: unknown) => console.warn('Trees could not be loaded', e));
  }
  private build(map: THREE.Texture, renderer: THREE.WebGLRenderer) {
    const max = quality.high ? 420 : 70, leaf = new THREE.MeshStandardMaterial({ map, vertexColors: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.78 }), barks: Record<Kind, THREE.MeshStandardMaterial> = { pine: new THREE.MeshStandardMaterial({ color: 0x8a5a3c, roughness: 0.95 }), spruce: new THREE.MeshStandardMaterial({ color: 0x54463b, roughness: 0.95 }), birch: new THREE.MeshStandardMaterial({ color: 0xcfcbc2, roughness: 0.8 }), juniper: new THREE.MeshStandardMaterial({ color: 0x54463b }) };
    leaf.onBeforeCompile = (s) => {
      s.uniforms.uTime = this.u.uTime; s.uniforms.uWind = this.u.uWind; s.uniforms.uSunDir = this.atm.u.uSunDir;
      s.vertexShader = 'uniform float uTime, uWind;\n' + s.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = position;
        #ifdef USE_INSTANCING
        float ph = instanceMatrix[3][0] * 0.13 + instanceMatrix[3][2] * 0.17; float bend = position.y * position.y * uWind; transformed.x += bend * 0.045 * (0.7 + sin(uTime * 1.3 + ph)); transformed.xz += uWind * 0.012 * vec2(sin(uTime * 4.1 + ph + position.y * 21.0), cos(uTime * 3.7 + position.x * 25.0));
        #endif`);
      // Crown normals are the same on both faces; let some sun through the needles; keep far cards from thinning out.
      s.fragmentShader = 'uniform vec3 uSunDir;\n' + s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
        .replace('#include <alphatest_fragment>', '{ vec2 tx = vMapUv * vec2(textureSize(map, 0)); vec2 fx = fwidth(tx); diffuseColor.a *= 1.0 + 0.2 * max(0.0, log2(max(fx.x, fx.y))); }\n#include <alphatest_fragment>')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n{ vec3 sd = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz); float b = pow(max(0.0, dot(-normalize(vViewPosition), sd) * 0.5 + 0.5), 3.0); reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.05, 1.1, 0.5) * b * 0.10 * directLightColorSum(); reflectedLight.indirectSpecular *= 0.25; }')
        .replace('void main() {', 'vec3 directLightColorSum() {\n#if NUM_DIR_LIGHTS > 0\nreturn directionalLights[0].color;\n#else\nreturn vec3(0.0);\n#endif\n}\nvoid main() {');
    };
    hazed(leaf, this.atm); for (const b of Object.values(barks)) hazed(b, this.atm);
    const variants: { kind: Kind; v: number; g: ReturnType<typeof grow> }[] = KINDS.flatMap((kind, k) => (kind === 'juniper' ? [0] : [0, 1]).map((v) => ({ kind, v, g: grow(kind, 11 + k * 7 + v * 3) })));
    for (const { kind, v, g } of variants) {
      const mk = (q: THREE.BufferGeometry, m: THREE.Material) => { const I = new THREE.InstancedMesh(q, m, max); I.count = 0; I.frustumCulled = false; I.castShadow = I.receiveShadow = false; this.root.add(I); return I; };
      this.near.push({ kind, v, leaf: mk(g.leaf, leaf), wood: g.wood ? mk(g.wood, barks[kind]) : null });
    }
    // Photograph every variant from eight sides: colour with coverage, and crown normals.
    const W = VIEWS * PX, H = variants.length * PX * 2, mkRt = (srgb: boolean) => { const t = new THREE.WebGLRenderTarget(W, H, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 }); t.texture.colorSpace = srgb ? THREE.LinearSRGBColorSpace : THREE.NoColorSpace; return t; }, col = mkRt(true), nor = mkRt(false);
    const cam = new THREE.OrthographicCamera(-0.5, 0.5, 1.02, 0, 0.1, 10), sc = new THREE.Scene(), old = renderer.getRenderTarget(), cc = new THREE.Color(), ca = renderer.getClearAlpha(), auto = renderer.autoClear; renderer.getClearColor(cc); renderer.autoClear = false;
    const shot = (normals: boolean, tint: THREE.Color | null) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { map: { value: map }, tint: { value: tint ?? new THREE.Color(1, 1, 1) } }, vertexShader: 'attribute vec3 color; varying vec2 vU; varying vec3 vN, vC; void main(){ vU = uv; vN = normal; vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: `uniform sampler2D map; uniform vec3 tint; varying vec2 vU; varying vec3 vN, vC; void main(){ ${tint ? 'vec4 c = vec4(tint * 0.75, 1.0);' : 'vec4 c = texture2D(map, vU); if (c.a < 0.3) discard; c.rgb *= vC;'} gl_FragColor = ${normals ? 'vec4(normalize(vN) * 0.5 + 0.5, 1.0)' : 'vec4(sqrt(c.rgb), 1.0)'}; }` });
    for (const [rt, n] of [[col, false], [nor, true]] as const) {
      renderer.setRenderTarget(rt); renderer.setClearColor(n ? 0x80ff80 : 0x2c3a1c, 0); renderer.clear(); rt.scissorTest = true;
      const lm = shot(n, null); variants.forEach(({ kind, g }, i) => {
        sc.clear(); const a = new THREE.Mesh(g.leaf, lm); sc.add(a); if (g.wood) sc.add(new THREE.Mesh(g.wood, shot(n, barks[kind].color)));
        const half = kind === 'juniper' ? 0.9 : 0.5; cam.left = -half; cam.right = half; cam.top = 1.02; cam.updateProjectionMatrix();
        for (let k = 0; k < VIEWS; k++) { const t = (k / VIEWS) * Math.PI * 2; cam.position.set(Math.sin(t) * 5, 0, Math.cos(t) * 5); cam.lookAt(0, 0, 0); rt.viewport.set(k * PX, i * PX * 2, PX, PX * 2); rt.scissor.copy(rt.viewport); renderer.setRenderTarget(rt); renderer.render(sc, cam); }
      });
      rt.viewport.set(0, 0, W, H); rt.scissorTest = false; renderer.setRenderTarget(rt); renderer.render(new THREE.Scene(), cam);
    }
    renderer.setRenderTarget(old); renderer.setClearColor(cc, ca); renderer.autoClear = auto;
    const f = this.farGeo, q = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), n = this.all.length, A = new Float32Array(n * 4), B = new Float32Array(n * 4);
    this.all.forEach((t, i) => { A.set([t.x, t.y, t.z, t.s], i * 4); B.set([t.w * (t.kind === 'juniper' ? 1.8 : 1), t.r, variants.findIndex((e) => e.kind === t.kind && e.v === t.v), 0.8 + ((i * 0.618) % 1) * 0.4], i * 4); });
    f.setIndex(q.index); f.setAttribute('position', q.attributes.position); f.setAttribute('normal', q.attributes.normal); f.setAttribute('uv', q.attributes.uv); f.setAttribute('aA', new THREE.InstancedBufferAttribute(A, 4)); f.setAttribute('aB', new THREE.InstancedBufferAttribute(B, 4)); f.instanceCount = n;
    const m = new THREE.MeshStandardMaterial({ roughness: 0.85, alphaTest: 0.5 });
    m.onBeforeCompile = (s) => {
      s.uniforms.uCol = { value: col.texture }; s.uniforms.uNor = { value: nor.texture }; s.uniforms.uNear = this.u.uNear;
      s.vertexShader = 'attribute vec4 aA, aB; uniform float uNear; varying vec3 vA; varying vec4 vB;\n' + s.vertexShader.replace('#include <begin_vertex>', `vec3 to = cameraPosition - aA.xyz; float dd = length(to); vec2 fw = normalize(to.xz); vec3 transformed = aA.xyz + vec3(fw.y * position.x * aB.x, position.y * 1.02, -fw.x * position.x * aB.x) * aA.w;
        transformed.xz += fw * aA.w * 0.12; if (dd < uNear) transformed = vec3(0.0, -500.0, 0.0);
        vA = vec3(uv, aB.z); vB = vec4(atan(fw.x, fw.y) - aB.y, aB.y, aB.w, 0.0);`).replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);');
      s.fragmentShader = 'uniform sampler2D uCol, uNor; varying vec3 vA; varying vec4 vB; vec3 iN;\n' + s.fragmentShader.replace('#include <map_fragment>', `
        float vw = mod(floor(vB.x / ${(Math.PI * 2 / VIEWS).toFixed(6)} + 0.5), ${VIEWS}.0); vec2 iu = vec2((vw + clamp(vA.x, 0.02, 0.98)) / ${VIEWS}.0, (vA.z + clamp(vA.y, 0.004, 0.99)) / ${variants.length}.0);
        vec4 ic = texture2D(uCol, iu); float raw = max(ic.a, 0.04); ic.rgb /= raw; vec2 fx = fwidth(vA.xy * vec2(${PX}.0, ${PX * 2}.0)); ic.a *= 1.0 + 0.35 * max(0.0, log2(max(fx.x, fx.y))); diffuseColor.rgb = min(ic.rgb * ic.rgb, 1.0) * vB.z; diffuseColor.a = ic.a;
        vec3 q = texture2D(uNor, iu).xyz / raw * 2.0 - 1.0; float cr = cos(vB.y), sr = sin(vB.y); iN = vec3(cr * q.x + sr * q.z, q.y, -sr * q.x + cr * q.z);`)
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(iN, 0.0)).xyz); vec3 nonPerturbedNormal = normal;').replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectSpecular *= 0.25;');
    };
    hazed(m, this.atm); this.far = new THREE.Mesh(f, m); this.far.frustumCulled = false; this.root.add(this.far); this.ready = true; this.at.x = 1e9;
  }
  update(t: number, cam: THREE.Vector3, wind: number) {
    this.u.uTime.value = t; this.u.uWind.value = Math.min(1.4, wind / 11); if (!this.ready || Math.hypot(cam.x - this.at.x, cam.z - this.at.z) < 3) return; this.at.copy(cam);
    const R = this.u.uNear.value, C = this.cell, m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0), hits: number[] = [];
    for (let gx = Math.floor((cam.x - R) / C); gx <= Math.floor((cam.x + R) / C); gx++) for (let gz = Math.floor((cam.z - R) / C); gz <= Math.floor((cam.z + R) / C); gz++) hits.push(...(this.grid.get(`${gx},${gz}`) ?? []));
    for (const n of this.near) {
      let c = 0; const cap = n.leaf.instanceMatrix.count;
      for (const i of hits) { const e = this.all[i]; if (e.kind !== n.kind || e.v !== n.v || c >= cap || Math.hypot(e.x - cam.x, e.y - cam.y, e.z - cam.z) >= R + 3) continue; m.compose(V(e.x, e.y, e.z), q.setFromAxisAngle(up, e.r), V(e.s * e.w, e.s, e.s * e.w)); n.leaf.setMatrixAt(c, m); n.wood?.setMatrixAt(c, m); c++; }
      for (const I of [n.leaf, n.wood]) if (I) { I.count = c; I.visible = c > 0; I.instanceMatrix.needsUpdate = true; }
    }
  }
}
