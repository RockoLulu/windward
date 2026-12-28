import * as THREE from 'three';
import { member, trails, type Step, type Trail } from '../sim/caravans.ts';
import { OASIS } from '../sim/desertLand.ts';
import { clamp, hash2, smooth, vnoise } from '../sim/math.ts';
import { HARBOURS, terrainHeight } from '../sim/world.ts';
import { Shape, blend, hex, pose, type Node, type Pin, type RGB } from './animalShapes.ts';
import { Flock, birdMaterial } from './birds.ts';
import { hazed, type Atmosphere } from './sky.ts';

const HIDE = hex(0xa97e50), PALE = hex(0xc6a272), DARK = hex(0x664527);
/** Dromedary, 2.1 m to the hump. Pins of the legs: which leg, hip x and y, knee y. */
function camel(high: boolean): THREE.BufferGeometry {
  const g = new Shape(), R = (a: number, b: number) => (high ? a : b), coat = (s: number, c: number, x: number, y: number): RGB => blend(blend(HIDE, PALE, clamp(-c, 0, 1) * 0.6), DARK, 0.35 * clamp(vnoise(x * 5, y * 6 + s, 7) + 0.35, 0, 1) + (y > 1.95 && x < 0.4 ? 0.35 : 0));
  g.loft([[-1.12, 1.36, 0.08, 0.09], [-1.0, 1.42, 0.24, 0.2], [-0.62, 1.46, 0.36, 0.29], [-0.1, 1.42, 0.42, 0.35], [0.45, 1.4, 0.43, 0.33], [0.85, 1.42, 0.33, 0.24], [1.12, 1.33, 0.19, 0.14], [1.42, 1.3, 0.145, 0.095], [1.68, 1.48, 0.115, 0.08], [1.8, 1.78, 0.105, 0.07], [1.86, 2.02, 0.11, 0.075], [2.0, 2.12, 0.115, 0.085], [2.2, 2.07, 0.085, 0.065], [2.34, 2.01, 0.065, 0.055], [2.4, 1.98, 0.03, 0.03]] as Node[], R(36, 18), R(14, 8), coat);
  g.loft([[-0.12, 1.6, 0.52, 0.25], [-0.1, 1.86, 0.36, 0.19], [-0.08, 2.05, 0.2, 0.11], [-0.07, 2.14, 0.06, 0.04]], R(9, 5), R(12, 8), (s, c, x, y) => blend(coat(s, c, x, y), DARK, 0.4 * smooth(0.4, 1, s)));
  for (const q of [-1, 1]) {
    for (const [i, x, h] of [[0, 0.72, 1.32], [1, -0.82, 1.38]] as const) { const pin = (): Pin => [1 + i + (q > 0 ? 2 : 0), x, h, 0.68], z = q * 0.19; g.loft(i ? [[x - 0.04, h + 0.05, 0.2, 0.13], [x - 0.02, 1.08, 0.15, 0.1], [x - 0.06, 0.7, 0.068, 0.058], [x + 0.02, 0.34, 0.042, 0.04], [x + 0.02, 0.09, 0.05, 0.05], [x + 0.05, 0.03, 0.1, 0.085], [x + 0.05, 0, 0.09, 0.075]] : [[x, h, 0.13, 0.1], [x, 1.05, 0.1, 0.08], [x + 0.01, 0.7, 0.07, 0.062], [x, 0.36, 0.042, 0.04], [x, 0.09, 0.05, 0.05], [x + 0.03, 0.03, 0.1, 0.085], [x + 0.03, 0, 0.09, 0.075]], R(16, 8), R(8, 5), (s, c, a, y) => (y < 0.06 ? DARK : coat(s, c, a, y)), { z: [z, z, z, z, z, z, z], pin }); }
    g.loft([[1.86, 2.16, 0.025, 0.02], [1.82, 2.24, 0.035, 0.018], [1.79, 2.3, 0.008, 0.006]], 4, 6, () => DARK, { z: [q * 0.06, q * 0.09, q * 0.11] }); g.loft([[2.1, 2.13, 0.02, 0.014], [2.125, 2.13, 0.02, 0.014]], 2, 6, () => hex(0x1c140e), { z: [q * 0.07, q * 0.065] });
  }
  g.loft([[-1.08, 1.45, 0.03, 0.03], [-1.2, 1.2, 0.022, 0.022], [-1.2, 0.95, 0.04, 0.035], [-1.19, 0.82, 0.008, 0.008]], R(8, 4), 6, (s) => blend(HIDE, DARK, s)); return g.build();
}
/** Blanket, saddle frame and the packs on either side. */
function load(high: boolean): THREE.BufferGeometry {
  const g = new Shape(), R = (a: number, b: number) => (high ? a : b), cloth = (s: number): RGB => [hex(0x8e2f26), hex(0xc99a45), hex(0x8e2f26), hex(0x2f4a5c), hex(0x8e2f26)][Math.floor(s * 14) % 5];
  g.loft([[-0.72, 1.47, 0.4, 0.31], [-0.68, 1.49, 0.44, 0.35], [-0.1, 1.5, 0.46, 0.385], [0.42, 1.48, 0.45, 0.37], [0.46, 1.46, 0.41, 0.33]], R(16, 8), R(14, 8), (s, c) => (c < -0.35 ? HIDE : cloth(s)));
  for (const q of [-1, 1]) { g.loft([[-0.62, 1.42, 0.1, 0.08], [-0.55, 1.42, 0.27, 0.17], [-0.1, 1.38, 0.31, 0.2], [0.3, 1.42, 0.26, 0.17], [0.38, 1.42, 0.1, 0.08]], R(10, 6), R(10, 6), (s) => (Math.abs(s - 0.3) < 0.05 || Math.abs(s - 0.7) < 0.05 ? hex(0x5b4128) : hex(0xcbb58c)), { z: [q * 0.5, q * 0.52, q * 0.53, q * 0.52, q * 0.5], box: () => 0.7 }); g.loft([[-0.5, 1.94, 0.09, 0.09], [0.1, 1.98, 0.1, 0.1], [0.28, 1.95, 0.05, 0.05]], R(6, 4), 7, () => hex(q > 0 ? 0x33586b : 0xb08a52), { z: [q * 0.2, q * 0.2, q * 0.2] }); } return g.build();
}
/** Somebody on foot in loose light clothes, a straw hat and with a stick. */
function walker(high: boolean): THREE.BufferGeometry {
  const g = new Shape(), R = (a: number, b: number) => (high ? a : b), skin = hex(0x8a5a3c), robe = (s: number, c: number): RGB => blend(hex(0xe9e2d0), hex(0xb9ab90), 0.4 * Math.max(0, Math.sin(c * 9 + s * 3)) + 0.2 * (1 - s));
  g.loft([[0, 0.16, 0.19, 0.17], [0, 0.5, 0.17, 0.17], [0, 0.95, 0.14, 0.17], [0, 1.25, 0.13, 0.2], [0, 1.42, 0.1, 0.19], [0, 1.49, 0.06, 0.07]], R(12, 6), R(12, 7), robe); g.loft([[0.01, 1.47, 0.05, 0.05], [0.02, 1.58, 0.095, 0.075], [0.02, 1.68, 0.09, 0.075], [0.01, 1.75, 0.03, 0.03]], 6, 9, () => skin); g.loft([[0.02, 1.68, 0.25, 0.25], [0.02, 1.7, 0.24, 0.24], [0.02, 1.71, 0.11, 0.11], [0.02, 1.8, 0.09, 0.09], [0.02, 1.83, 0.02, 0.02]], R(8, 5), R(14, 8), (_s, _c, _x, y) => (y > 1.705 && y < 1.74 ? hex(0x7a3b2a) : hex(0xd9bf86)));
  for (const q of [-1, 1]) { g.loft([[0, 1.4, 0.07, 0.07], [0.02, 1.1, 0.055, 0.055], [0.1, 0.92, 0.05, 0.05], [0.16, 0.88, 0.03, 0.03]], 6, 7, (s) => (s > 0.86 ? skin : robe(s, 0)), { z: [q * 0.2, q * 0.25, q * 0.24, q * 0.23], pin: () => [q > 0 ? 5 : 6, 0, 1.4, 0] }); g.loft([[0, 0.7, 0.07, 0.07], [0, 0.06, 0.045, 0.045], [0.06, 0.02, 0.09, 0.045], [0.08, 0, 0.08, 0.04]], 6, 7, (s) => (s > 0.8 ? hex(0x5a4028) : skin), { z: [q * 0.08, q * 0.08, q * 0.08, q * 0.08], pin: () => [q > 0 ? 7 : 8, 0, 0.85, 0.42] }); }
  g.loft([[0.2, 0.02, 0.012, 0.012], [0.22, 1.35, 0.014, 0.014]], 2, 5, () => hex(0x6a4a2c), { z: [0.26, 0.24] }); return g.build();
}
const STRIDE = /* glsl */ `attribute vec4 aW; attribute vec3 aI; varying float vTone; vec2 rot(vec2 v, float a) { float c = cos(a), q = sin(a); return vec2(c * v.x - q * v.y, q * v.x + c * v.y); }
      void stride(inout vec3 p, inout vec3 n) { float man = step(4.5, aW.x), f = aI.x * mix(2.75, 4.2, man); if (aW.x > 0.5) { float o = man > 0.5 ? (aW.x == 5.0 || aW.x == 8.0 ? 0.0 : 3.1416) : (aW.x > 2.5 ? 3.1416 : 0.0) + (mod(aW.x, 2.0) < 0.5 ? 0.55 : 0.0), a = sin(f + o) * mix(0.4, 0.42, man) * aI.y, w = smoothstep(0.12, -0.12, p.y - aW.z), k = max(0.0, cos(f + o)) * 0.75 * aI.y * smoothstep(0.08, -0.08, p.y - aW.w) * step(0.1, aW.w);
          vec2 q = p.xy - vec2(aW.y, aW.w); q = rot(q, -k); n.xy = rot(n.xy, -k); q += vec2(0.0, aW.w - aW.z); q = mix(q, rot(q, a), w); n.xy = rot(n.xy, a * w); p.xy = q + aW.yz; }
        else if (man < 0.5) { p.y += (0.025 * sin(f * 2.0) - 0.03 * smoothstep(1.2, 2.2, p.x) * sin(f * 2.0 + 0.8)) * aI.y; p.z += 0.03 * sin(f) * aI.y * smoothstep(0.9, 1.8, p.y); } }
`;
const COAT = /* glsl */ `varying vec3 vB; float tuftH(vec3 p) { p = fract(p * vec3(0.1031, 0.1173, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z * 7.7); }
  float tuft(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); vec2 e = vec2(0.0, 1.0); return mix(mix(mix(tuftH(i), tuftH(i + e.yxx), f.x), mix(tuftH(i + e.xyx), tuftH(i + e.yyx), f.x), f.y), mix(mix(tuftH(i + e.xxy), tuftH(i + e.yxy), f.x), mix(tuftH(i + e.xyy), tuftH(i + e.yyy), f.x), f.y), f.z); }
`;
/** Legs swing from the hip and fold at the knee. A camel moves both legs of one side together. aI: metres walked, how much it moves, tone. */
export function walking(atm: Atmosphere, bounce = 'vec3(0.5, 0.33, 0.19)', coat = false) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = STRIDE + s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normal, bp = position; stride(bp, objectNormal); vTone = aI.z;').replace('#include <begin_vertex>', 'vec3 transformed = bp;');
    s.fragmentShader = 'varying float vTone;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vTone;');
  };
  // Sand throws the sun back up at their bellies.
  const old = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { old(s, r); s.uniforms.uSunCol = atm.u.uSunCol; s.uniforms.uSunDir = atm.u.uSunDir; s.fragmentShader = 'uniform vec3 uSunCol, uSunDir;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += diffuseColor.rgb * uSunCol * ${bounce} * max(0.0, uSunDir.y) * (0.6 - 0.4 * inverseTransformDirection(vNormal, viewMatrix).y) * 0.55 * (uShadeK.y > 0.0 ? landSun() * uShadeK.y : 1.0);`); };
  // Folds of skin and tufts of fur, where one is close enough to see them.
  if (coat) { const bare = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { bare(s, r); s.vertexShader = 'varying vec3 vB;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = position;').replace('vec3 transformed = bp;', 'vec3 transformed = bp; vB = position;'); s.fragmentShader = COAT + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nfloat ck = 1.0 - smoothstep(0.01, 0.045, fwidth(vB.x) + fwidth(vB.y) + fwidth(vB.z)), cn = tuft(vB * vec3(9.0, 13.0, 13.0)), cf = tuft(vB * vec3(26.0, 48.0, 48.0)); diffuseColor.rgb *= 1.0 + (0.34 * (cn - 0.5) + 0.3 * (cf - 0.5) * ck);').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n{ float bh = 0.007 * cn + 0.0035 * cf * ck; vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), a = cross(sy, normal), b = cross(normal, sx); float det = dot(sx, a); normal = normalize(abs(det) * normal - sign(det) * (dFdx(bh) * a + dFdy(bh) * b)); }'); }; }
  m.customProgramCacheKey = () => `walking${bounce}${coat}`; return hazed(m, atm);
}
/** Their shadows: the same shapes laid down on the ground along the sun. */
export function shade(atm: Atmosphere) {
  return new THREE.ShaderMaterial({ uniforms: atm.u, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, vertexShader: `uniform sampler2D uShade; uniform vec3 uShadeK; varying float vLit; uniform vec3 uSunDir; ${STRIDE} varying float vD; void main() { vec3 p = position, n = normal; stride(p, n); vTone = 1.0; mat3 M = mat3(instanceMatrix); vec3 s = uSunDir * M; p.y = max(p.y, 0.0); p = p - s * (p.y / max(0.12, s.y)) + vec3(0.0, 0.05, 0.0); vec4 q = viewMatrix * instanceMatrix * vec4(p, 1.0); vD = length(q.xyz); vec2 g = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz; vLit = uShadeK.y > 0.0 ? textureLod(uShade, g * uShadeK.xz + 0.5, 0.0).r : 1.0; gl_Position = projectionMatrix * q; }`,
    fragmentShader: `uniform float uCover; uniform vec3 uSunDir; uniform vec4 uSand; uniform float uFogDensity; varying float vD, vLit; void main() { gl_FragColor = vec4(0.05, 0.035, 0.03, 0.5 * vLit * smoothstep(0.03, 0.14, uSunDir.y) * (1.0 - smoothstep(0.5, 0.95, uCover)) * (1.0 - uSand.a) * exp(-vD * uFogDensity)); }` });
}
export class Herd {
  readonly mesh: THREE.InstancedMesh; readonly shade: THREE.InstancedMesh; private readonly a: THREE.InstancedBufferAttribute; n = 0;
  constructor(g: THREE.BufferGeometry, m: THREE.Material, dark: THREE.Material, max: number) { this.a = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage); g.setAttribute('aI', this.a); this.mesh = new THREE.InstancedMesh(g, m, max); this.shade = new THREE.InstancedMesh(g, dark, max); this.shade.instanceMatrix = this.mesh.instanceMatrix; for (const q of [this.mesh, this.shade]) { q.frustumCulled = false; q.count = 0; } this.shade.renderOrder = 3; }
  add(x: number, y: number, z: number, h: number, pitch: number, scale: number, walked: number, moving: number, tone: number) { const i = this.n++; if (i >= this.mesh.instanceMatrix.count) { this.n--; return; } pose(this.mesh.instanceMatrix.array as Float32Array, i, x, y, z, h, pitch, 0, scale); this.a.setXYZ(i, walked, moving, tone); }
  flush() { this.mesh.count = this.shade.count = this.n; this.mesh.visible = this.shade.visible = this.n > 0; this.n = 0; this.mesh.instanceMatrix.needsUpdate = this.a.needsUpdate = true; }
}
const O: Step = { x: 0, z: 0, h: 0, walked: 0, moving: 0 };
/** Caravans on their way, camels at rest, and the flamingos of the lagoon. */
export class DesertLife {
  readonly root = new THREE.Group(); private readonly trails: Trail[]; private readonly camels: Herd; private readonly loads: Herd; private readonly people: Herd; private readonly mats: THREE.Material[]; private readonly still: { x: number; z: number; h: number; k: number }[] = []; private readonly far: number;
  private readonly flocks: Flamingos;
  constructor(atm: Atmosphere, high: boolean) {
    const m = walking(atm), k = shade(atm); this.mats = [m, k]; this.trails = trails(); this.far = high ? 1700 : 1100; const n = this.trails.reduce((a, q) => a + q.camels, 0);
    // Some stand about by the oasis and behind the town.
    for (const [x, z, r] of [[OASIS.x + 210, OASIS.z + 190, 60], [HARBOURS[0].x - 190, HARBOURS[0].z - 330, 50]]) for (let i = 0; i < 7; i++) { const a = i * 2.4 + 1, d = r * Math.sqrt((i + 0.5) / 7), X = x + Math.cos(a) * d, Z = z + Math.sin(a) * d; if (terrainHeight(X, Z) > 1.2) this.still.push({ x: X, z: Z, h: hash2(i, Math.round(x), 5) * 6.28, k: 0.8 + 0.25 * hash2(i, 3, 9) }); }
    this.camels = new Herd(camel(high), m, k, n + this.still.length); this.loads = new Herd(load(high), m, k, n); this.people = new Herd(walker(high), m, k, this.trails.reduce((a, q) => a + q.walkers, 0)); for (const h of [this.camels, this.loads, this.people]) { h.mesh.receiveShadow = high; this.root.add(h.mesh, h.shade); }
    this.flocks = new Flamingos(atm, high); this.root.add(this.flocks.root); this.mats.push(this.flocks.mat);
  }
  private put(h: Herd, x: number, z: number, head: number, scale: number, walked: number, moving: number, tone: number) { const sx = Math.sin(head), sz = -Math.cos(head), a = terrainHeight(x + sx, z + sz), b = terrainHeight(x - sx, z - sz); h.add(x, (a + b) / 2 - 0.03, z, head, Math.atan2(a - b, 2) * 0.9, scale, walked, moving, tone); }
  update(t: number, cam: THREE.Vector3) {
    const { far } = this; for (const r of this.trails) for (let i = 0; i < r.camels + r.walkers; i++) {
      const c = i - r.walkers, foot = c < 0; member(r, foot ? 0 : c, t, O); if (Math.abs(O.x - cam.x) > far || Math.abs(O.z - cam.z) > far) continue; if (foot) { const side = i ? -1.6 : 1.3, on = i ? -9 : 3.4, sx = Math.sin(O.h), sz = -Math.cos(O.h); this.put(this.people, O.x + sx * on - sz * side, O.z + sz * on + sx * side, O.h, 0.98 + 0.05 * i, O.walked, O.moving, 0.92 + 0.12 * i); continue; }
      const k = hash2(c, r.seed, 31), s = 0.94 + 0.14 * k; this.put(this.camels, O.x, O.z, O.h, s, O.walked + k * 2.2, O.moving, 0.82 + 0.34 * k); if (c % 4 !== 3) this.put(this.loads, O.x, O.z, O.h, s, O.walked + k * 2.2, O.moving, 0.8 + 0.35 * hash2(c, r.seed, 33));
    }
    for (const q of this.still) if (Math.hypot(q.x - cam.x, q.z - cam.z) < far) this.put(this.camels, q.x, q.z, q.h, q.k, 0, 0, 0.85 + 0.3 * (q.k - 0.8) * 4);
    this.camels.flush(); this.loads.flush(); this.people.flush(); this.flocks.update(t, cam);
  }
  dispose() { for (const h of [this.camels, this.loads, this.people]) h.mesh.dispose(); this.flocks.dispose(); }
}

interface Wader { ox: number; oz: number; h: number; feeds: number; s: number }
interface Site { x: number; z: number }
/** Pink flocks that wade in the shallows of the lagoon and move on when somebody comes too close. */
class Flamingos {
  readonly root = new THREE.Group(); readonly mat: THREE.Material; private readonly up: Flock; private readonly down: Flock; private readonly fly: Flock; private readonly sites: Site[] = []; private readonly flocks: { at: number; to: number; go: number; birds: Wader[] }[] = []; private last = 0;
  constructor(atm: Atmosphere, high: boolean) {
    this.mat = birdMaterial(atm); const each = high ? 46 : 26, n = 3; for (const [f, k, sit] of [['up', 'flamingo', true], ['down', 'feeding', true], ['fly', 'flamingo', false]] as const) { const F = new Flock(k, sit, this.mat, each * n); (this as unknown as Record<string, Flock>)[f] = F; this.root.add(F.mesh); }
    this.up = (this as unknown as { up: Flock }).up; this.down = (this as unknown as { down: Flock }).down; this.fly = (this as unknown as { fly: Flock }).fly;
    // Wide flats between a hand and a knee deep.
    const all: (Site & { q: number })[] = []; for (let x = 1500; x < 4700; x += 60) for (let z = 2500; z < 4850; z += 60) { let q = 0; for (let i = 0; i < 9; i++) { const h = terrainHeight(x + ((i % 3) - 1) * 26, z + (((i / 3) | 0) - 1) * 26); if (h > -0.5 && h < -0.06) q++; } if (q > 4) all.push({ x, z, q: q + hash2(x, z, 3) }); }
    all.sort((a, b) => b.q - a.q); for (const s of all) if (this.sites.length < 9 && this.sites.every((o) => Math.hypot(o.x - s.x, o.z - s.z) > 330)) this.sites.push({ x: s.x, z: s.z });
    for (let k = 0; k < Math.min(n, this.sites.length); k++) this.flocks.push({ at: k, to: k, go: -1, birds: Array.from({ length: each }, (_, i) => { const a = i * 2.4 + k, r = 3.1 * Math.sqrt(i + 0.6) * (0.75 + 0.5 * hash2(i, k, 7)); return { ox: Math.cos(a) * r * 1.35, oz: Math.sin(a) * r, h: hash2(i, k, 8) * 6.28, feeds: hash2(i, k, 9), s: 0.92 + 0.2 * hash2(i, k, 10) }; }) });
  }
  update(t: number, cam: THREE.Vector3) {
    this.last = t; for (const f of this.flocks) {
      const S = this.sites[f.at], d = Math.hypot(S.x - cam.x, S.z - cam.z); if (f.go < 0 && d > 2600) continue;
      if (f.go < 0 && d < 58 && cam.y < 90) { let far = -1; this.sites.forEach((q, i) => { const e = Math.hypot(q.x - S.x, q.z - S.z); if (this.flocks.every((o) => o.at !== i && o.to !== i) && Math.hypot(q.x - cam.x, q.z - cam.z) > 300 && (far < 0 || e < Math.hypot(this.sites[far].x - S.x, this.sites[far].z - S.z))) far = i; }); if (far >= 0) { f.to = far; f.go = t; } }
      const T = this.sites[f.to], L = Math.hypot(T.x - S.x, T.z - S.z), way = Math.atan2(T.x - S.x, -(T.z - S.z)); let left = f.birds.length;
      f.birds.forEach((b, i) => {
        const begin = f.go + (b.feeds * 0.6 + i * 0.012) * 3, e = f.go < 0 ? -1 : (t - begin) * 13, here = e <= 0, there = !here && e >= L + 25; if (there) left--;
        if (here || there) {
          const P = there ? T : S, feeds = Math.sin(t * 0.07 + b.feeds * 60) > -0.35 && !(f.go >= 0), F = feeds ? this.down : this.up, k = F.n++, h = b.h + 0.5 * Math.sin(t * 0.03 + b.feeds * 9), x = P.x + b.ox + 0.8 * Math.sin(t * 0.05 + b.feeds * 20), z = P.z + b.oz + 0.8 * Math.cos(t * 0.045 + b.h), y = Math.max(-0.52, terrainHeight(x, z));
          pose(F.m, k, x, y + 0.66 * b.s, z, h, 0, 0, b.s); F.a.fill(0, k * 4, k * 4 + 4); F.b[k * 4] = 0; F.b[k * 4 + 1] = 1; F.b[k * 4 + 2] = feeds ? 0.3 * Math.sin(t * 1.1 + b.h * 3) : 0.7 * Math.sin(t * 0.23 + b.h * 5); F.b[k * 4 + 3] = 0; return;
        }
        // Off the water at a run, in long wavering lines, and down again at the next flat.
        const u = clamp(e / (L + 25), 0, 1), y = 1 + 24 * smooth(0, 0.3, u) * smooth(1, 0.72, u) + Math.sin(t * 0.8 + i) * 0.7, sw = Math.sin(u * 3.14) * 50, x = S.x + b.ox + (T.x - S.x) * u - Math.cos(way) * sw, z = S.z + b.oz + (T.z - S.z) * u - Math.sin(way) * sw, k = this.fly.n++, beat = Math.sin(t * 17 + b.h * 4);
        pose(this.fly.m, k, x, y, z, way + Math.atan((-Math.cos(u * 3.14) * 3.14 * 50) / L), 0.06 * (1 - 2 * u), 0, b.s); const o = k * 4; this.fly.a[o] = 0.08 + 0.5 * beat; this.fly.a[o + 1] = -0.06 + 0.32 * Math.sin(t * 17 + b.h * 4 - 0.8); this.fly.a[o + 2] = 0.05; this.fly.a[o + 3] = -0.12 * Math.cos(t * 17 + b.h * 4); this.fly.b.fill(0, o, o + 4);
      });
      if (f.go >= 0 && !left) { f.at = f.to; f.go = -1; }
    }
    this.up.flush(); this.down.flush(); this.fly.flush();
  }
  /** For pictures and tests. */ get places() { return this.sites; }
  dispose() { this.up.mesh.dispose(); this.down.mesh.dispose(); this.fly.mesh.dispose(); void this.last; }
}
