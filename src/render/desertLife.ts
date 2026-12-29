import { bendView } from './bend.ts';
import * as THREE from 'three';
import { member, lay, trails, type Step, type Trail } from '../sim/caravans.ts';
import { OASIS } from '../sim/desertLand.ts';
import { clamp, hash2, smooth } from '../sim/math.ts';
import { HARBOURS, terrainHeight } from '../sim/world.ts';
import { Shape, blend, hex, pose, type RGB } from './animalShapes.ts';
import { Flock, birdMaterial } from './birds.ts';
import { camel, load } from './camels.ts';
import { LEAD, drover, rope } from './drover.ts';
import { hazed, type Atmosphere } from './sky.ts';
import type { Steps } from './steps.ts';

/** Somebody on foot in loose light clothes, a straw hat and with a stick. */
function walker(high: boolean): THREE.BufferGeometry {
  const g = new Shape(), R = (a: number, b: number) => (high ? a : b), skin = hex(0x8a5a3c), robe = (s: number, c: number): RGB => blend(hex(0xe9e2d0), hex(0xb9ab90), 0.4 * Math.max(0, Math.sin(c * 9 + s * 3)) + 0.2 * (1 - s));
  g.loft([[0, 0.16, 0.19, 0.17], [0, 0.5, 0.17, 0.17], [0, 0.95, 0.14, 0.17], [0, 1.25, 0.13, 0.2], [0, 1.42, 0.1, 0.19], [0, 1.49, 0.06, 0.07]], R(12, 6), R(12, 7), robe); g.loft([[0.01, 1.47, 0.05, 0.05], [0.02, 1.58, 0.095, 0.075], [0.02, 1.68, 0.09, 0.075], [0.01, 1.75, 0.03, 0.03]], 6, 9, () => skin); g.loft([[0.02, 1.68, 0.25, 0.25], [0.02, 1.7, 0.24, 0.24], [0.02, 1.71, 0.11, 0.11], [0.02, 1.8, 0.09, 0.09], [0.02, 1.83, 0.02, 0.02]], R(8, 5), R(14, 8), (_s, _c, _x, y) => (y > 1.705 && y < 1.74 ? hex(0x7a3b2a) : hex(0xd9bf86)));
  for (const q of [-1, 1]) { g.loft([[0, 1.4, 0.07, 0.07], [0.02, 1.1, 0.055, 0.055], [0.1, 0.92, 0.05, 0.05], [0.16, 0.88, 0.03, 0.03]], 6, 7, (s) => (s > 0.86 ? skin : robe(s, 0)), { z: [q * 0.2, q * 0.25, q * 0.24, q * 0.23], pin: () => [q > 0 ? 5 : 6, 0, 1.4, 0] }); g.loft([[0, 0.7, 0.07, 0.07], [0, 0.06, 0.045, 0.045], [0.06, 0.02, 0.09, 0.045], [0.08, 0, 0.08, 0.04]], 6, 7, (s) => (s > 0.8 ? hex(0x5a4028) : skin), { z: [q * 0.08, q * 0.08, q * 0.08, q * 0.08], pin: () => [q > 0 ? 7 : 8, 0, 0.85, 0.42] }); }
  g.loft([[0.2, 0.02, 0.012, 0.012], [0.22, 1.35, 0.014, 0.014]], 2, 5, () => hex(0x6a4a2c), { z: [0.26, 0.24] }); return g.build();
}
const STRIDE = /* glsl */ `attribute vec4 aW; attribute vec3 aI; varying float vTone; vec2 rot(vec2 v, float a) { float c = cos(a), q = sin(a); return vec2(c * v.x - q * v.y, q * v.x + c * v.y); }
      void stride(inout vec3 p, inout vec3 n) { float leg = floor(aW.x + 0.005), hold = clamp(aW.x - leg, 0.0, 1.0), man = step(4.5, leg), f = aI.x * mix(2.75, 4.2, man); if (leg > 8.5) { // The front of a robe goes with the leg ahead, the back with the one behind and with the heel that lifts.
          float A = 0.42 * aI.y * sin(f), e = clamp(p.x * 12.0, -1.0, 1.0), l = -A * aW.y * e, a = e * mix(abs(A) * 1.15, max(l, 0.3 * l), abs(aW.y)) * smoothstep(0.95, 0.5, p.y); p.x -= 0.17 * aI.y * max(0.0, -aW.y * cos(f)) * max(0.0, -e) * smoothstep(0.6, 0.15, p.y); p.xy = rot(p.xy - vec2(0.0, aW.z), a) + vec2(0.0, aW.z); n.xy = rot(n.xy, a); }
        else if (leg > 0.5) { float o = man > 0.5 ? (leg == 5.0 || leg == 8.0 ? 0.0 : 3.1416) : (leg > 2.5 ? 3.1416 : 0.0) + (mod(leg, 2.0) < 0.5 ? 0.55 : 0.0), a = sin(f + o) * mix(0.4, 0.42, man) * aI.y, w = (1.0 - hold) * smoothstep(0.12, -0.12, p.y - aW.z), k = (1.0 - hold) * max(0.0, cos(f + o)) * 0.75 * aI.y * smoothstep(0.08, -0.08, p.y - aW.w) * step(0.1, aW.w);
          vec2 q = p.xy - vec2(aW.y, aW.w); q = rot(q, -k); n.xy = rot(n.xy, -k); q += vec2(0.0, aW.w - aW.z); q = mix(q, rot(q, a), w); n.xy = rot(n.xy, a * w); p.xy = q + aW.yz; }
        else if (man < 0.5) { p.y += (0.025 * sin(f * 2.0) - 0.03 * smoothstep(1.2, 2.2, p.x) * sin(f * 2.0 + 0.8)) * aI.y; p.z += 0.03 * sin(f) * aI.y * smoothstep(0.9, 1.8, p.y); } }
`;
const COAT = /* glsl */ `varying vec3 vB; float tuftH(vec3 p) { p = fract(p * vec3(0.1031, 0.1173, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z * 7.7); }
  float tuft(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); vec2 e = vec2(0.0, 1.0); return mix(mix(mix(tuftH(i), tuftH(i + e.yxx), f.x), mix(tuftH(i + e.xyx), tuftH(i + e.yyx), f.x), f.y), mix(mix(tuftH(i + e.xxy), tuftH(i + e.yxy), f.x), mix(tuftH(i + e.xyy), tuftH(i + e.yyy), f.x), f.y), f.z); }
`;
/** Every camel has her own colour, from cream to dark brown. */
const OWN = 'float own = sin(vTone * 211.0); diffuseColor.rgb *= own > 0.0 ? mix(vec3(1.0), vec3(1.42, 1.52, 1.72), own * own) : mix(vec3(1.0), vec3(0.5, 0.4, 0.33), own * own);';
/** Close by: locks that hang where the wool is long (uv.x), short hair elsewhere. For cloth: weave, creases and dust. */
const CLOSE = {
  hair: `float hw = vH, ck = 1.0 - smoothstep(0.004, 0.03, fwidth(vB.y) + fwidth(vB.x)), c0 = tuft(vB * vec3(11.0, 8.0, 11.0)), c1 = tuft(vec3(vB.x * 42.0 + 5.0 * c0, vB.y * 9.0 - vB.x * 4.0, vB.z * 42.0 + 4.0 * c0)), c2 = tuft(vec3(vB.x * 130.0 + 9.0 * c0, vB.y * 24.0, vB.z * 130.0)); ${OWN}
      diffuseColor.rgb *= 1.0 + mix(0.24, 0.5, hw) * (c1 - 0.5) + mix(0.26, 0.36, hw) * (c2 - 0.5) * ck + 0.26 * (c0 - 0.5); float bh = (mix(0.003, 0.013, hw) * c1 + mix(0.0014, 0.004, hw) * c2 * ck + 0.006 * c0);`,
  fur: `float hw = vH, ck = 1.0 - smoothstep(0.003, 0.02, fwidth(vB.x) + fwidth(vB.y)), al = vB.x * 0.72 + vB.y * 0.7, ac = vB.x * 0.7 - vB.y * 0.72, c0 = tuft(vB * vec3(6.0, 8.0, 8.0)), c1 = tuft(vec3(al * 9.0, ac * 34.0 + 5.0 * c0, vB.z * 34.0 + 4.0 * c0)), c2 = tuft(vec3(al * 26.0, ac * 120.0 + 9.0 * c0, vB.z * 120.0));
      diffuseColor.rgb *= 1.0 + mix(0.1, 0.2, hw) * (c0 - 0.5) + mix(0.14, 0.26, hw) * (c1 - 0.5) + 0.2 * (c2 - 0.5) * ck; float bh = mix(0.002, 0.009, hw) * c1 + mix(0.001, 0.003, hw) * c2 * ck + 0.008 * hw * c0;`,
  cloth: `float bare = step(1.5, vH), ck = (1.0 - smoothstep(0.0007, 0.0018, fwidth(vB.y) + fwidth(vB.x))) * (1.0 - bare), c0 = tuft(vB * vec3(7.0, 9.0, 9.0)), c1 = tuft(vec3(vB.x * 15.0 + vB.y * 11.0, vB.y * 6.0 - vB.x * 5.0, vB.z * 12.0)), wv = sin(vB.x * 900.0) * sin((vB.y + vB.z) * 900.0);
      diffuseColor.rgb *= 1.0 + (0.3 * (c0 - 0.5) + 0.5 * (c1 - 0.5)) * (1.0 - 0.8 * bare) + 0.09 * wv * ck; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.29, 0.17), 0.16 * c0 * (1.0 - bare)); float bh = (0.028 * c1 + 0.01 * c0) * (1.0 - bare) + 0.00022 * wv * ck;`,
};
const BUMP = '{ vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), a = cross(sy, normal), b = cross(normal, sx); float det = dot(sx, a); normal = normalize(abs(det) * normal - sign(det) * smoothstep(0.02, 0.3, abs(dot(normal, normalize(vViewPosition)))) * (dFdx(bh) * a + dFdy(bh) * b)); }';
/** Legs swing from the hip and fold at the knee. A camel moves both legs of one side together. aI: metres walked, how much it moves, tone. */
export function walking(atm: Atmosphere, bounce = 'vec3(0.5, 0.33, 0.19)', coat: boolean | 'own' | 'hair' | 'fur' | 'cloth' = false) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = STRIDE + s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normal, bp = position; stride(bp, objectNormal); vTone = aI.z;').replace('#include <begin_vertex>', 'vec3 transformed = bp;');
    s.fragmentShader = 'varying float vTone;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vTone;');
  };
  // Sand throws the sun back up at their bellies.
  const old = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { old(s, r); s.uniforms.uSunCol = atm.u.uSunCol; s.uniforms.uSunDir = atm.u.uSunDir; s.fragmentShader = 'uniform vec3 uSunCol, uSunDir;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += diffuseColor.rgb * uSunCol * ${bounce} * max(0.0, uSunDir.y) * (0.6 - 0.4 * inverseTransformDirection(vNormal, viewMatrix).y) * 0.55 * (uShadeK.y > 0.0 ? landSun() * uShadeK.y : 1.0);`); };
  // Folds of skin and tufts of fur, where one is close enough to see them.
  if (coat === 'own') { const bare = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { bare(s, r); s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n${OWN}`); }; }
  else if (coat === 'hair' || coat === 'fur' || coat === 'cloth') { m.side = THREE.DoubleSide; const bare = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { bare(s, r); s.vertexShader = 'varying vec3 vB; varying float vH;\n' + s.vertexShader.replace('vec3 transformed = bp;', `vec3 transformed = bp; vB = position; vH = uv.x;${coat === 'fur' ? ' /* A foot that swings back stays flat instead of dipping into the ground. */ if (aW.x > 0.5) transformed.y = max(transformed.y, 0.045 + 0.3 * position.y);' : ''}`); s.fragmentShader = 'varying float vH;\n' + COAT + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n${CLOSE[coat]}`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${BUMP}`); }; }
  else if (coat) { const bare = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { bare(s, r); s.vertexShader = 'varying vec3 vB;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = position;').replace('vec3 transformed = bp;', 'vec3 transformed = bp; vB = position;'); s.fragmentShader = COAT + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nfloat ck = 1.0 - smoothstep(0.01, 0.045, fwidth(vB.x) + fwidth(vB.y) + fwidth(vB.z)), cn = tuft(vB * vec3(9.0, 13.0, 13.0)), cf = tuft(vB * vec3(26.0, 48.0, 48.0)); diffuseColor.rgb *= 1.0 + (0.34 * (cn - 0.5) + 0.3 * (cf - 0.5) * ck);').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n{ float bh = 0.007 * cn + 0.0035 * cf * ck; vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), a = cross(sy, normal), b = cross(normal, sx); float det = dot(sx, a); normal = normalize(abs(det) * normal - sign(det) * (dFdx(bh) * a + dFdy(bh) * b)); }'); }; }
  m.customProgramCacheKey = () => `walking${bounce}${coat}`; return hazed(m, atm);
}
/** Their shadows: the same shapes laid down on the ground along the sun. */
export function shade(atm: Atmosphere) {
  return new THREE.ShaderMaterial({ uniforms: atm.u, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, vertexShader: `uniform sampler2D uShade; uniform vec3 uShadeK; varying float vLit; uniform vec3 uSunDir; ${STRIDE} varying float vD; void main() { vec3 p = position, n = normal; stride(p, n); vTone = 1.0; mat3 M = mat3(instanceMatrix); vec3 s = uSunDir * M; p.y = max(p.y, 0.0); p = p - s * (p.y / max(0.12, s.y)) + vec3(0.0, 0.05, 0.0); vec4 q = viewMatrix * instanceMatrix * vec4(p, 1.0); vD = length(q.xyz); vec2 g = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz; vLit = uShadeK.y > 0.0 ? textureLod(uShade, g * uShadeK.xz + 0.5, 0.0).r : 1.0; ${bendView('q')} gl_Position = projectionMatrix * q; }`,
    fragmentShader: `uniform float uCover; uniform vec3 uSunDir; uniform vec4 uSand; uniform float uFogDensity; varying float vD, vLit; void main() { gl_FragColor = vec4(0.05, 0.035, 0.03, 0.5 * vLit * smoothstep(0.03, 0.14, uSunDir.y) * (1.0 - smoothstep(0.5, 0.95, uCover)) * (1.0 - uSand.a) * exp(-vD * uFogDensity)); }` });
}
export class Herd {
  readonly mesh: THREE.InstancedMesh; readonly shade: THREE.InstancedMesh; private readonly a: THREE.InstancedBufferAttribute; n = 0;
  /** Those close by, in more detail; their shadows are laid by the plain ones. */
  readonly fine: THREE.InstancedMesh | null = null; private readonly fa: THREE.InstancedBufferAttribute | null = null; private f = 0; /** Drawn empty at first, so that the shaders are ready before the first beast comes into sight. */ private warm = 4;
  constructor(g: THREE.BufferGeometry, m: THREE.Material, dark: THREE.Material, max: number, close?: { g: THREE.BufferGeometry; m: THREE.Material }) {
    const own = (q: THREE.BufferGeometry) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage); q.setAttribute('aI', a); return a; };
    this.a = own(g); this.mesh = new THREE.InstancedMesh(g, m, max); this.shade = new THREE.InstancedMesh(g, dark, max); this.shade.instanceMatrix = this.mesh.instanceMatrix; if (close) { this.fa = own(close.g); this.fine = new THREE.InstancedMesh(close.g, close.m, max); } for (const q of [this.mesh, this.shade, this.fine]) if (q) { q.frustumCulled = false; q.count = 0; } this.shade.renderOrder = 3;
  }
  add(x: number, y: number, z: number, h: number, pitch: number, scale: number, walked: number, moving: number, tone: number, close = false) { if (this.n + this.f >= this.mesh.instanceMatrix.count) return false; const near = close && this.fine && this.fa, i = near ? this.f++ : this.n++; pose((near ? this.fine! : this.mesh).instanceMatrix.array as Float32Array, i, x, y, z, h, pitch, 0, scale); (near ? this.fa! : this.a).setXYZ(i, walked, moving, tone); return !!near; }
  /** Where a point of the one just added is, if she is close by. */
  at(x: number, y: number, z: number, o: THREE.Vector3) { return o.set(x, y, z).applyMatrix4(M.fromArray(this.fine!.instanceMatrix.array, (this.f - 1) * 16)); }
  /** A better shape for those close by, once there was time to make it. */
  refine(g: THREE.BufferGeometry) { if (!this.fine || !this.fa) return; g.setAttribute('aI', this.fa); this.fine.geometry.dispose(); this.fine.geometry = g; }
  flush() {
    const { n, f, fine, fa } = this; if (fine && fa) { (this.mesh.instanceMatrix.array as Float32Array).set((fine.instanceMatrix.array as Float32Array).subarray(0, f * 16), n * 16); (this.a.array as Float32Array).set((fa.array as Float32Array).subarray(0, f * 3), n * 3); fine.count = f; fine.visible = f > 0 || this.warm > 0; fine.instanceMatrix.needsUpdate = fa.needsUpdate = true; }
    this.mesh.count = n; this.shade.count = n + f; this.mesh.visible = n > 0 || this.warm > 0; this.shade.visible = n + f > 0 || this.warm > 0; this.warm--; this.n = this.f = 0; this.mesh.instanceMatrix.needsUpdate = this.a.needsUpdate = true;
  }
}
const M = new THREE.Matrix4(), HAND = new THREE.Vector3(), JAW = new THREE.Vector3(), O: Step = { x: 0, z: 0, h: 0, walked: 0, moving: 0 };
/** Caravans on their way, camels at rest, and the flamingos of the lagoon. */
export class DesertLife {
  readonly root = new THREE.Group(); private trails: Trail[] = []; private camels!: Herd; private loads!: Herd; private people!: Herd; private leads!: Herd; private readonly mats: THREE.Material[] = []; private readonly high: boolean; private readonly still: { x: number; z: number; h: number; k: number }[] = []; private readonly far: number; private readonly near: number; private readonly eye = new THREE.Vector3();
  private flocks: Flamingos | null = null;
  constructor(high: boolean) { this.high = high; this.near = high ? 55 : 28; this.far = high ? 1700 : 1100; }
  *raise(atm: Atmosphere): Steps {
    const { high } = this, m = walking(atm), k = shade(atm), hide = walking(atm, undefined, 'own'), hair = walking(atm, undefined, 'hair'), cloth = walking(atm, undefined, 'cloth'), F = high ? 2 : 1; this.mats.push(m, k, hide, hair, cloth); yield* lay(); this.trails = trails(); yield; const n = this.trails.reduce((a, q) => a + q.camels, 0);
    // Some stand about by the oasis and behind the town.
    for (const [x, z, r] of [[OASIS.x + 210, OASIS.z + 190, 60], [HARBOURS[0].x - 190, HARBOURS[0].z - 330, 50]]) for (let i = 0; i < 7; i++) { const a = i * 2.4 + 1, d = r * Math.sqrt((i + 0.5) / 7), X = x + Math.cos(a) * d, Z = z + Math.sin(a) * d; if (terrainHeight(X, Z) > 1.2) this.still.push({ x: X, z: Z, h: hash2(i, Math.round(x), 5) * 6.28, k: 0.8 + 0.25 * hash2(i, 3, 9) }); }
    this.camels = new Herd(camel(0), hide, k, n + this.still.length, { g: camel(F), m: hair }); yield; this.loads = new Herd(load(0), m, k, n, { g: load(F), m: cloth }); yield; this.people = new Herd(walker(high), m, k, this.trails.reduce((a, q) => a + q.walkers, 0), { g: drover(F), m: cloth }); this.leads = new Herd(rope(), m, k, this.trails.length); this.root.add(this.leads.mesh); for (const h of [this.camels, this.loads, this.people]) { h.mesh.receiveShadow = high; this.root.add(h.mesh, h.shade); if (h.fine) { h.fine.receiveShadow = high; this.root.add(h.fine); } }
    yield; this.flocks = new Flamingos(atm, high); this.root.add(this.flocks.root); this.mats.push(this.flocks.mat);
  }
  private put(h: Herd, x: number, z: number, head: number, scale: number, walked: number, moving: number, tone: number): boolean { const sx = Math.sin(head), sz = -Math.cos(head), a = terrainHeight(x + sx, z + sz), b = terrainHeight(x - sx, z - sz); return h.add(x, (a + b) / 2 - 0.03, z, head, Math.atan2(a - b, 2) * 0.9, scale, walked, moving, tone, Math.hypot(x - this.eye.x, (a + b) / 2 + 1.5 - this.eye.y, z - this.eye.z) < this.near); }
  /** The rope from his hand to her halter, which nods as she goes. */
  private lead(f: number, k: number) { const d = this.camels.at(2.21, 1.965 + 0.025 * k * (Math.sin(2 * f) - 1.2 * Math.sin(2 * f + 0.8)), 0.03 * k * Math.sin(f), JAW).sub(HAND), l = d.length(); this.leads.add(HAND.x, HAND.y, HAND.z, Math.atan2(d.x, -d.z), Math.asin(d.y / l), l, 0, 0, 1); }
  update(t: number, cam: THREE.Vector3) {
    const { far } = this; this.eye.copy(cam); let led = false; for (const r of this.trails) for (let i = 0; i < r.camels + r.walkers; i++) {
      const c = i - r.walkers, foot = c < 0; member(r, foot ? 0 : c, t, O); if (Math.abs(O.x - cam.x) > far || Math.abs(O.z - cam.z) > far) continue; if (foot) { const side = i ? -1.6 : 1.3, on = i ? -9 : 3.4, sx = Math.sin(O.h), sz = -Math.cos(O.h); const near = this.put(this.people, O.x + sx * on - sz * side, O.z + sz * on + sx * side, O.h, 0.98 + 0.05 * i, O.walked, O.moving, 0.92 + 0.12 * i); if (!i && (led = near)) this.people.at(LEAD[0], LEAD[1], LEAD[2], HAND); continue; }
      const k = hash2(c, r.seed, 31), s = 0.94 + 0.14 * k, w = O.walked + k * 2.2, near = this.put(this.camels, O.x, O.z, O.h, s, w, O.moving, 0.82 + 0.34 * k); if (!c && near && led) this.lead(w * 2.75, O.moving); if (c % 4 !== 3) this.put(this.loads, O.x, O.z, O.h, s, O.walked + k * 2.2, O.moving, 0.8 + 0.35 * hash2(c, r.seed, 33));
    }
    for (const q of this.still) if (Math.hypot(q.x - cam.x, q.z - cam.z) < far) this.put(this.camels, q.x, q.z, q.h, q.k, 0, 0, 0.85 + 0.3 * (q.k - 0.8) * 4);
    this.camels.flush(); this.loads.flush(); this.people.flush(); this.leads.flush(); this.flocks!.update(t, cam);
  }
  dispose() { for (const h of [this.camels, this.loads, this.people, this.leads] as (Herd | undefined)[]) { h?.mesh.dispose(); h?.fine?.dispose(); } this.flocks?.dispose(); }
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
