import * as THREE from 'three';
import type { BoatSim, SailState } from '../sim/boat.ts';
import { derive, type BoatSpec, type Upgrades } from '../sim/boats.ts';
import { DEG, clamp, lerp, mulberry, smooth } from '../sim/math.ts';
import { V, box, deckGeometry, foilGeometry, hullGeometry, hullTexture, lidGeometry, merge, sailTexture, tube, wheelAt, type Livery, type Zone } from './boatParts.ts';
import { Crew } from './crew.ts';
import { glowMaterial, loadTexture, quality } from './assets.ts';

export const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);

/** Sailcloth that lets the light through. Skins that show one side only bring their own graphics; a single cloth turns its numbers round on the back. */
export function clothMaterial(kind: SailState['kind'], tex: THREE.Texture, dark: boolean, skin?: THREE.Texture): THREE.MeshStandardMaterial {
  const m = std({ map: tex, bumpMap: skin ?? creases(kind), bumpScale: skin ? 1.4 : kind === 'kite' ? 1.6 : 2.6, side: skin ? THREE.FrontSide : THREE.DoubleSide, roughness: kind === 'kite' ? 0.5 : dark ? 0.42 : 0.62 });
  const flip = kind === 'main' && !skin ? 'if (!gl_FrontFacing && suv.y > 0.465 && suv.y < 0.86 && abs(suv.x - 0.47) < 0.36) suv.x = 0.94 - suv.x;' : '', thru = kind === 'kite' ? 0.62 : dark ? 0.16 : 0.42;
  m.onBeforeCompile = (sh) => {
    // Numbers read the right way round on both sides of the cloth.
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `vec2 suv = vMapUv; ${flip} diffuseColor *= texture2D(map, suv);`)
      // Sun and sky on the far side shine through the cloth.
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
      { float bk = max(0.0, -dot(geometryNormal, directionalLights[0].direction)); vec3 tc = diffuseColor.rgb * mix(vec3(1.0), diffuseColor.rgb, 0.6); reflectedLight.directDiffuse += tc * directionalLights[0].color * bk * ${thru.toFixed(2)} * RECIPROCAL_PI * mix(1.0, sailShade, 0.75); reflectedLight.indirectDiffuse += tc * getIBLIrradiance(-geometryNormal) * ${(thru * 0.5).toFixed(2)} * RECIPROCAL_PI; }
      #endif`)
      .replace('#include <lights_fragment_begin>', `${THREE.ShaderChunk.lights_fragment_begin.replace('vDirectionalShadowCoord[ i ]', '(vDirectionalShadowCoord[ i ] + vec4(0.0, 0.0, -0.004 / max(0.12, abs(dot(normalize(vNormal), directionalLights[0].direction))), 0.0))')}
      float sailShade = 1.0;
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      sailShade = getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, directionalLightShadows[0].shadowIntensity, directionalLightShadows[0].shadowBias, directionalLightShadows[0].shadowRadius, vDirectionalShadowCoord[0] + vec4(0.0, 0.0, -0.004 / max(0.12, abs(dot(normalize(vNormal), directionalLights[0].direction))), 0.0));
      #endif`);
  };
  m.customProgramCacheKey = () => `sail${!!flip}${thru}`;
  return m;
}

export class SailMesh {
  readonly mesh: THREE.Mesh;
  readonly geo = new THREE.BufferGeometry();
  private readonly nu = quality.high ? 23 : 15; private readonly nv = quality.high ? 31 : 21; private readonly pos = new Float32Array(this.nu * this.nv * 3); private readonly nor = new Float32Array(this.nu * this.nv * 3);
  readonly mat: THREE.MeshStandardMaterial;
  private readonly kind: SailState['kind'];
  constructor(kind: SailState['kind'], tex: THREE.Texture, dark: boolean) {
    this.kind = kind; const NU = this.nu, NV = this.nv;
    const uv: number[] = [], idx: number[] = [];
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) uv.push(i / (NU - 1), j / (NV - 1));
    for (let j = 0; j < NV - 1; j++) for (let i = 0; i < NU - 1; i++) { const a = j * NU + i, b = a + NU; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.geo.setIndex(idx);
    this.mat = clothMaterial(kind, tex, dark);
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
  }
  /** Shape the cloth from trim, load and luffing; the foot follows the physics' boom angle. */
  update(S: SailState, b: BoatSim, t: number, hoist: number, wind: number) {
    const p = S.spec, kite = this.kind === 'kite', main = this.kind === 'main';
    this.mesh.visible = hoist > 0.03;
    if (!this.mesh.visible) return;
    const rl = main ? 1 - 0.17 * b.reef : this.kind === 'jib' && b.spec.reefs ? 1 - 0.13 * b.reef : 1;
    const luffL = p.luff * rl * (kite ? lerp(0.35, 1, hoist) : 1), side = Math.sign(S.beta) || 1;
    const twist = (kite ? 10 : 7 + 9 * b.flat + 6 * S.pos) * DEG;
    const fl = S.luff * clamp(wind / 5, 0.15, 1), draft = kite ? 0.3 * lerp(0.4, 1, hoist) : (0.115 - 0.05 * b.flat) * (1 - 0.55 * S.luff);
    let k = 0; const NU = this.nu, NV = this.nv;
    for (let j = 0; j < NV; j++) {
      const v = j / (NV - 1);
      const ang = S.beta + side * twist * (v - 0.12) * (kite ? 0.5 : 1);
      // Roach on the main, hollow leech on the jib, round shoulders on the kite.
      let ch = p.foot * (kite ? 1 : lerp(1, rl, 0.6)) * (1 - p.taper * v);
      if (main) ch += p.foot * 0.13 * Math.sin(Math.PI * Math.pow(v, 0.85)) * (1.25 - p.taper) * 1.3;
      if (kite) ch = p.foot * hoist * Math.pow(Math.max(0, 1 - Math.pow(v, 2.6)), 0.6) * (0.86 + 0.28 * Math.sin(v * 2.4));
      if (this.kind === 'jib') ch = p.foot * rl * Math.max(0.03, 1 - v * 0.97) - 0.05 * p.foot * Math.sin(Math.PI * v);
      const x0 = lerp(p.x, p.xHead, v * rl), y0 = p.y + luffL * v;
      const cb = Math.cos(ang), sb = Math.sin(ang);
      const luffBow = kite ? Math.sin(Math.PI * Math.min(1, v * 1.02)) * p.foot * 0.2 * hoist : 0;
      for (let i = 0; i < NU; i++) {
        const u = i / (NU - 1);
        // Camber with maximum draft 40% aft.
        const cam = Math.pow(u, 0.72) * (1 - u) * 3.05 * draft * ch * (0.75 + 0.5 * v) * (main ? Math.sin(Math.min(1, v * 6 + 0.25) * 1.57) : 1);
        const w = fl * ch * (0.035 + 0.1 * u) * (0.35 + 0.65 * v);
        const flut = w * (Math.sin(t * 17 - u * 7 + v * 5) + 0.6 * Math.sin(t * 27 + u * 5 - v * 9));
        const d = u * ch, off = cam * side + flut + luffBow * side * (1 - u);
        this.pos[k++] = x0 - d * cb + off * sb + luffBow * 0.8 * (1 - u);
        this.pos[k++] = y0 + (main ? 0.015 * p.foot * u : kite ? -0.06 * p.foot * Math.sin(Math.PI * u) * (1 - v) + 0.05 * p.foot * u * (1 - v) : (1 - v) * 0.13 * p.foot * u);
        this.pos[k++] = d * sb + off * cb;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    // Normals straight from the grid; the general routine is several times slower.
    const P = this.pos, N = this.nor, W = NU * 3;
    for (let j = 0, q = 0; j < NV; j++) for (let i = 0; i < NU; i++, q += 3) {
      const l = i ? q - 3 : q, r = i < NU - 1 ? q + 3 : q, d = j ? q - W : q, u = j < NV - 1 ? q + W : q, ax = P[r] - P[l], ay = P[r + 1] - P[l + 1], az = P[r + 2] - P[l + 2], bx = P[u] - P[d], by = P[u + 1] - P[d + 1], bz = P[u + 2] - P[d + 2];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, L = Math.sqrt(x * x + y * y + z * z);
      // Where the cloth runs to a point, borrow the normal next door: a zero normal turns into NaN in the shader.
      if (L > 1e-9) { N[q] = x / L; N[q + 1] = y / L; N[q + 2] = z / L; } else if (q >= W) { N[q] = N[q - W]; N[q + 1] = N[q - W + 1]; N[q + 2] = N[q - W + 2]; } else { N[q] = 0; N[q + 1] = 0; N[q + 2] = 1; }
    }
    this.geo.attributes.normal.needsUpdate = true;
  }
  point(u: number, v: number, out: THREE.Vector3) {
    const i = (Math.round(v * (this.nv - 1)) * this.nu + Math.round(u * (this.nu - 1))) * 3;
    return out.set(this.pos[i], this.pos[i + 1], this.pos[i + 2]);
  }
}

const creaseMaps = new Map<string, THREE.Texture>();
/** Height map of stitching, batten pockets, tension lines from the corners and fold marks left from the bag. */
function creases(kind: SailState['kind']): THREE.Texture {
  let t = creaseMaps.get(kind); if (t) return t;
  const W = quality.high ? 512 : 256, H = W * 2, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!, rnd = mulberry(kind.length * 31); g.scale(W / 512, W / 512); g.fillStyle = '#808080'; g.fillRect(0, 0, 512, 1024);
  const soft = (x0: number, y0: number, x1: number, y1: number, w: number, a: number) => { const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L; for (let k = -6; k <= 6; k++) { const f = Math.cos((k / 6) * Math.PI / 2) ** 2; g.strokeStyle = `rgba(${a > 0 ? '255,255,255' : '0,0,0'},${(Math.abs(a) * f / 4).toFixed(3)})`; g.lineWidth = w / 5; g.beginPath(); g.moveTo(x0 + nx * k * w / 12, y0 + ny * k * w / 12); g.quadraticCurveTo((x0 + x1) / 2 + nx * (k * w / 7 + L * 0.03), (y0 + y1) / 2 + ny * (k * w / 7 + L * 0.03), x1 + nx * k * w / 12, y1 + ny * k * w / 12); g.stroke(); } };
  const corners = kind === 'kite' ? [[256, 0], [0, 1024], [512, 1024]] : [[0, 1024], [512, 1024], [0, 0], [512, 0]];
  for (const [x, y] of corners) for (let i = 0; i < 13; i++) { const a = rnd() * Math.PI / 2, l = 120 + rnd() * 330, sx = x > 300 ? -1 : 1, sy = y > 500 ? -1 : 1; soft(x + sx * Math.cos(a) * 30, y + sy * Math.sin(a) * 30, x + sx * Math.cos(a) * l * (x === 256 ? rnd() * 2 - 1 : 1), y + sy * Math.sin(a) * l * 1.3, 8 + rnd() * 22, rnd() > 0.5 ? 0.3 : -0.3); }
  for (let i = 0; i < 46; i++) { const x = rnd() * 512, y = rnd() * 1024, a = (rnd() - 0.5) * 1.2 + (rnd() > 0.6 ? 1.5 : 0), l = 50 + rnd() * 190; soft(x, y, x + Math.cos(a) * l, y + Math.sin(a) * l, 8 + rnd() * 34, (rnd() - 0.5) * 0.34); }
  if (kind !== 'kite') { for (let y = 60; y < 1024; y += 86) soft(0, y, 512, y + 26, 5, 0.35); if (kind === 'main') for (const y of [0.16, 0.34, 0.54, 0.74]) soft(0, 1024 * y, 512, 1024 * y + 12, 26, 0.5); }
  t = new THREE.CanvasTexture(c); t.anisotropy = 4; creaseMaps.set(kind, t); return t;
}

const deckMaps = { teak: { value: null as THREE.Texture | null }, on: { value: 0 } };
/** Deck: laid teak with black caulking where the colour says teak, moulded non-skid elsewhere. */
function deckMaterial(): THREE.MeshStandardMaterial {
  if (!deckMaps.teak.value) void loadTexture(`nature/teak${quality.high ? '' : '-s'}.webp`, { srgb: true, repeat: true }).then((t) => { deckMaps.teak.value = t; deckMaps.on.value = 1; }).catch((e: unknown) => console.warn('Teak could not be loaded', e));
  const m = std({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTeak = deckMaps.teak; s.uniforms.uTeakOn = deckMaps.on;
    s.vertexShader = 'varying vec3 vBp, vBn;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBp = position; vBn = objectNormal;');
    s.fragmentShader = `varying vec3 vBp, vBn; uniform sampler2D uTeak; uniform float uTeakOn; float dkR; vec2 dkB; float dh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
` + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      { float rb = vColor.r / max(vColor.b, 0.01), tk = smoothstep(2.0, 2.0 + max(0.02, fwidth(rb)), rb); if (rb > 1.2) diffuseColor.rgb = mix(vec3(0.74, 0.74, 0.70), diffuseColor.rgb, tk);
        float fl = smoothstep(0.7, 0.95, abs(normalize(vBn).y)); dkB = vec2(0.0); dkR = 0.42;
        float w = 0.052, a = vBp.z / w, i = floor(a), f = fract(a), fw = fwidth(a), e = min(f, 1.0 - f); vec2 tu = vec2(vBp.x * 0.42 + dh(vec2(i, 1.0)), (f + i * 7.31) * 0.055);
        vec3 wood = mix(vec3(0.42, 0.27, 0.15), textureGrad(uTeak, tu, vec2(dFdx(vBp.x), dFdy(vBp.x)) * 0.42, vec2(fw) * 0.055).rgb, uTeakOn); float butt = floor(vBp.x * 0.45 + dh(vec2(i, 5.0)) * 3.0); wood *= 0.82 + 0.36 * dh(vec2(i, butt)); wood = mix(wood, vec3(dot(wood, vec3(0.33))) * vec3(1.12, 1.03, 0.92), 0.38);
        float cl = smoothstep(0.055 + fw * 0.7, 0.055 - fw * 0.3, e) * smoothstep(0.9, 0.3, fw) + 0.11 * smoothstep(0.3, 0.9, fw); vec3 laid = mix(wood, vec3(0.012), cl * fl);
        vec2 q = vBp.xz * 190.0; float px = max(fwidth(q.x), fwidth(q.y)), g = smoothstep(1.4, 0.3, px); vec2 c = floor(q); float ns = fl * (1.0 - tk); dkB = (vec2(dh(c), dh(c + 17.0)) - 0.5) * g * 0.5 * ns;
        diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.05 * ns * dh(floor(q * 0.5)) * g), laid, tk); dkR = mix(mix(0.34, 0.72, fl), 0.78 - 0.3 * cl, tk); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = dkR;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + (viewMatrix * vec4(dkB.x, 0.0, dkB.y, 0.0)).xyz);');
  };
  m.customProgramCacheKey = () => 'deck'; return m;
}

/** Braided cover drawn along any stretched line. */
export function braid(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  m.onBeforeCompile = (s) => {
    s.vertexShader = 'varying vec2 vRp;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRp = vec2(uv.x * 6.0, uv.y * length(modelMatrix[1].xyz) * 55.0);');
    s.fragmentShader = 'varying vec2 vRp;\n' + s.fragmentShader.replace('#include <map_fragment>', '{ float k = smoothstep(1.2, 0.4, fwidth(vRp.y)); vec2 q = vec2(vRp.x + vRp.y, vRp.x - vRp.y); float b = abs(fract(q.x) - 0.5) * abs(fract(q.y) - 0.5) * 4.0; diffuseColor.rgb *= 1.0 - k * 0.55 * smoothstep(0.55, 0.05, b); float fl = step(0.86, fract(q.x * 0.1666)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.12, 0.4), fl * 0.8 * k); }');
  };
  m.customProgramCacheKey = () => 'braid'; return m;
}

/** Stretchable line between two points. */
export class Line {
  readonly mesh: THREE.Mesh;
  private readonly d = new THREE.Vector3(); private static readonly up = new THREE.Vector3(0, 1, 0);
  constructor(r: number, mat: THREE.Material) { this.mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 7, 1, true), mat); this.mesh.frustumCulled = false; }
  set(a: THREE.Vector3, b: THREE.Vector3) {
    this.d.copy(b).sub(a); const L = this.d.length() || 1e-3;
    this.mesh.position.copy(a).addScaledVector(this.d, 0.5); this.mesh.scale.set(1, L, 1);
    this.mesh.quaternion.setFromUnitVectors(Line.up, this.d.multiplyScalar(1 / L));
  }
}

/** What the scene needs from a boat, whatever it is made of. */
export interface BoatView { readonly root: THREE.Group; readonly livery: Livery; update(b: BoatSim, t: number, dt: number, dist: number, rain: number, detail: boolean): void; dispose(): void }

export class BoatModel implements BoatView {
  readonly root = new THREE.Group();
  readonly spec: BoatSpec;
  readonly sails: SailMesh[] = [];
  private readonly boom = new THREE.Group();
  private readonly rudder = new THREE.Group();
  private readonly board = new THREE.Group();
  private readonly wheels: THREE.Object3D[] = [];
  private readonly crew: Crew;
  private readonly lines: Record<string, Line> = {};
  private readonly tales: { mesh: THREE.Mesh; sail: number; side: number }[] = [];
  private readonly a = new THREE.Vector3(); private readonly b = new THREE.Vector3();
  readonly livery: Livery; private tick = Math.floor(Math.random() * 3);

  constructor(sim: BoatSim, up: Upgrades, l: Livery) {
    const s = this.spec = sim.spec, d = derive(s.id), sh = d.shape, h = s.hull, L = h.loa;
    this.livery = l;
    const root = this.root, carbon = up.rig >= 2;
    const spar = std({ color: carbon ? 0x17191c : 0xb9bec2, roughness: carbon ? 0.35 : 0.42, metalness: carbon ? 0.2 : 0.75 });
    const wire = std({ color: 0x8f969c, roughness: 0.4, metalness: 0.8 }), rope = braid(std({ color: 0xd9d4c4, roughness: 0.92 })), dark = std({ color: 0x1a1d21, roughness: 0.6 });
    const steel = std({ color: 0xd7dbde, roughness: 0.25, metalness: 0.9 }), white = std({ color: 0xf1f0ea, roughness: 0.4 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D = root, shadow = true) => { const q = new THREE.Mesh(g, m); q.castShadow = shadow; q.receiveShadow = true; p.add(q); return q; };

    const hullMat = new THREE.MeshPhysicalMaterial({ map: hullTexture(s, sh.tc, l), roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.05, shadowSide: THREE.BackSide, side: THREE.DoubleSide });
    // Where the sun only grazes the topsides, the shadow map is too coarse to compare against: lift it off the surface.
    hullMat.onBeforeCompile = (q) => { q.fragmentShader = q.fragmentShader.replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('vDirectionalShadowCoord[ i ]', '(vDirectionalShadowCoord[ i ] + vec4(0.0, 0.0, -0.0006 / max(0.06, abs(dot(normalize(vNormal), directionalLight.direction))), 0.0))')); };
    add(hullGeometry(sh), hullMat);
    const zones: Zone[] = [], teak = 0xb08a5a, nonskid = s.id === 'laser' ? 0xe4e8e8 : s.id === 'swan60' ? teak : 0xdedfd9;
    const S = (x: number) => x / L + 0.5;
    if (s.id === 'laser') zones.push({ s0: 0.24, s1: 0.58, w0: 0, w1: 0.5, h: -0.17, color: 0xcfd6d6 });
    if (s.id === 'skiff49') zones.push({ s0: 0.0, s1: 0.6, w0: 0, w1: 0.72, h: -0.12, color: 0xc4c9cb });
    if (s.id === 'j70') zones.push({ s0: 0.0, s1: 0.45, w0: 0, w1: 0.56, h: -0.36, color: 0xc9cfd1 }, { s0: 0.45, s1: 0.76, w0: 0, w1: 0.58, h: 0.24, color: 0xf0f1ee, slope: 0.2 });
    if (s.id === 'comfortina39') zones.push({ s0: 0.07, s1: 0.33, w0: 0, w1: 0.36, h: -0.52, color: teak }, { s0: 0.07, s1: 0.33, w0: 0.36, w1: 0.6, h: -0.14, color: teak }, { s0: 0.33, s1: 0.75, w0: 0, w1: 0.58, h: 0.42, color: 0xf4f2ea, slope: 0.26 });
    if (s.id === 'swan60') zones.push({ s0: 0.03, s1: 0.36, w0: 0, w1: 0.44, h: -0.5, color: teak }, { s0: 0.12, s1: 0.36, w0: 0.44, w1: 0.62, h: -0.1, color: teak }, { s0: 0.36, s1: 0.66, w0: 0, w1: 0.5, h: 0.32, color: 0xf2f2ee, slope: 0.3 });
    add(deckGeometry(sh, zones, nonskid), deckMaterial());
    const lid = new THREE.Mesh(lidGeometry(sh), new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }));
    lid.renderOrder = 5; root.add(lid);
    // Toe rail / gunwale.
    const rail: THREE.BufferGeometry[] = [];
    for (const z of [-1, 1]) for (let i = 0; i < 26; i++) { const a = i / 26, b = (i + 1) / 26, r = 0.008 + L * 0.0011; rail.push(tube(V(sh.x(a), sh.sheer(a) + r * 0.6, z * sh.half(a)), V(sh.x(b), sh.sheer(b) + r * 0.6, z * sh.half(b)), r, r, 5)); }
    add(merge(rail), s.id === 'comfortina39' ? std({ color: teak, roughness: 0.6 }) : s.id === 'laser' ? white : dark);

    // --- foils
    const foilMat = std({ color: up.foils >= 3 ? 0x1b1d20 : L > 6 ? (s.id === 'swan60' ? 0x5b1f1f : 0x1c2f4a) : 0xf0f0ea, roughness: 0.35 });
    const bd = s.board, slides = bd.type !== 'fixed';
    // A daggerboard stands proud of the deck as it comes up.
    add(foilGeometry(bd, slides ? sh.sheer(S(bd.x)) - bd.yTop + (bd.type === 'daggerboard' ? 0.06 : 0.02) : 0.1, bd.type === 'daggerboard' ? 0.09 : 0.13), foilMat, this.board);
    if (bd.bulb) { const g = new THREE.SphereGeometry(1, 20, 14); g.scale(bd.bulb * 3.6, bd.bulb, bd.bulb * 1.15); g.translate(-bd.sweep - bd.bulb * 0.4, -bd.span, 0); add(g, foilMat, this.board); }
    this.board.position.set(bd.x, bd.yTop, 0); root.add(this.board);
    const rd = s.rudder;
    add(foilGeometry(rd, 0.05, 0.11), foilMat, this.rudder);
    const tiller = L < 9;
    if (tiller) {
      const y = sh.sheer(0) - rd.yTop + 0.06, len = L * 0.2;
      add(merge([box(0.12, y + 0.05, 0.05, 0, y / 2, 0), tube(V(0, y, 0), V(len, y + 0.07, 0), 0.02, 0.014)]), dark, this.rudder);
    }
    this.rudder.position.set(rd.x, rd.yTop, 0); root.add(this.rudder);

    // --- rig
    const m = s.mast, top = m.deckY + m.height, mr = 0.02 + L * 0.0055;
    const mast = [tube(V(m.x, m.deckY - 0.25, 0), V(s.main.xHead, top, 0), mr, mr * 0.55, 10)];
    const chain = V(m.x - 0.12 - L * 0.012, sh.sheer(S(m.x)), sh.half(S(m.x)) * 0.93), stays: THREE.BufferGeometry[] = [], w = 0.004 + L * 0.0004;
    if (s.id !== 'laser') {
      const nS = L > 15 ? 3 : L > 9 ? 2 : 1, hx = s.jib!.xHead, hy = s.jib!.y + s.jib!.luff + 0.15;
      const at = (f: number) => V(lerp(m.x, s.main.xHead, f), lerp(m.deckY, top, f), 0);
      for (const z of [-1, 1]) {
        let p = V(chain.x, chain.y, chain.z * z);
        for (let i = 1; i <= nS; i++) {
          const c = at((i / (nS + 1)) * 0.92), tip = V(c.x - 0.09 * L * 0.1, c.y + 0.05, z * chain.z * (0.86 - 0.17 * (i - 1)) * (L > 9 ? 0.72 : 0.9));
          mast.push(tube(c, tip, mr * 0.45, mr * 0.28, 6)); stays.push(tube(p, tip, w, w, 4)); if (i === 1) stays.push(tube(V(chain.x, chain.y, chain.z * z), c, w, w, 4)); p = tip;
        }
        stays.push(tube(p, V(hx, hy, 0), w, w, 4));
      }
      stays.push(tube(V(s.jib!.x + 0.03, sh.sheer(S(s.jib!.x)), 0), V(hx, hy, 0), w * 1.4, w * 1.4, 5));
      if (L > 9) stays.push(tube(V(-L * 0.485, sh.sheer(0.02), 0), V(s.main.xHead, top, 0), w, w, 4));
    }
    add(merge(mast), spar); if (stays.length) add(merge(stays), wire, root, false);
    // Boom.
    const bm = s.main, by = bm.y - 0.05;
    add(merge([tube(V(0, 0, 0), V(-bm.foot * 1.06, 0.02, 0), mr * 0.95, mr * 0.75, 8)]), spar, this.boom);
    if (L > 9) { const pack = new THREE.CapsuleGeometry(1, 1, 4, 8); pack.rotateZ(Math.PI / 2); pack.scale(bm.foot * 0.31, 0.11 + L * 0.004, 0.13 + L * 0.004); pack.translate(-bm.foot * 0.5, 0.06, 0); add(pack, std({ color: s.id === 'swan60' ? 0x20262e : 0x24476b, roughness: 0.9 }), this.boom); }
    this.boom.position.set(bm.x - mr, by, 0); root.add(this.boom);
    if (s.kite) {
      const y = sh.sheer(1) - 0.06, x1 = s.kite.x;
      add(merge([tube(V(L * 0.4, y - 0.02, 0.0), V(x1 + 0.08, y + 0.05, 0), 0.02 + L * 0.0025, 0.015 + L * 0.0016)]), carbon || L < 9 || s.id === 'swan60' ? dark : steel);
    }

    const kinds = sim.sails.map((q) => q.kind);
    kinds.forEach((k, i) => {
      const lv = k === 'kite' ? 0 : up.sails, sm = new SailMesh(k, sailTexture(k, lv, s, l), lv > 1);
      this.sails.push(sm); root.add(sm.mesh);
      if (k !== 'kite') for (const side of [-1, 1]) for (const v of k === 'jib' || !s.jib ? [0.25, 0.5] : []) {
        const g = new THREE.PlaneGeometry(0.09 + L * 0.02, 0.018 + L * 0.0014, 4, 1); g.translate((0.09 + L * 0.02) / 2, 0, 0);
        const q = new THREE.Mesh(g, std({ color: side < 0 ? 0xd2262e : 0x138a4b, side: THREE.DoubleSide, roughness: 0.9 }));
        q.userData.v = v; root.add(q); this.tales.push({ mesh: q, sail: i, side });
      }
    });

    // --- running rigging and deck gear
    for (const n of ['sheet', 'vang', ...(s.jib ? ['jibP', 'jibS'] : []), ...(s.kite ? ['tackLine', 'kiteSheet'] : []), ...(s.crew.trapeze ? ['trap0', 'trap1'] : []), ...(L < 9 ? ['ext'] : []), ...(bd.type === 'daggerboard' ? ['tail'] : [])]) {
      const q = new Line(n === 'ext' ? 0.012 : n.startsWith('trap') ? 0.004 : 0.005 + L * 0.0007, n === 'ext' ? dark : n === 'vang' || n.startsWith('trap') ? wire : rope); this.lines[n] = q; root.add(q.mesh);
    }
    this.fittings(sh, add, { steel, dark, white, spar }, S);

    this.crew = new Crew(sim, new THREE.Color(l.accent).getHex());
    root.add(this.crew.root);

    if (L > 6) {
      const lamp = (c: number, x: number, y: number, z: number) => { const mt = glowMaterial({ color: c }, 1.4); const q = new THREE.Mesh(new THREE.SphereGeometry(0.03 + L * 0.002, 8, 6), mt); q.position.set(x, y, z); root.add(q); };
      lamp(0xff2020, L * 0.44, sh.sheer(0.94) + 0.25, -0.1); lamp(0x20ff50, L * 0.44, sh.sheer(0.94) + 0.25, 0.1); lamp(0xffffff, s.main.xHead, top + 0.05, 0);
    }
  }

  private fittings(sh: ReturnType<typeof derive>['shape'], add: (g: THREE.BufferGeometry, m: THREE.Material, p?: THREE.Object3D, shadow?: boolean) => THREE.Mesh, M: Record<'steel' | 'dark' | 'white' | 'spar', THREE.Material>, S: (x: number) => number) {
    const s = this.spec, L = s.hull.loa, y = (st: number) => sh.sheer(st);
    if (s.wingBeam) {
      const w = s.wingBeam / 2, tubes: THREE.BufferGeometry[] = [], net: THREE.BufferGeometry[] = [];
      for (const z of [-1, 1]) {
        const a = -L * 0.42, b = L * 0.14, yy = y(0.35) + 0.1, inn = (x: number) => sh.half(S(x)) * z * 0.96;
        tubes.push(tube(V(a, yy, w * z), V(b, yy, w * z), 0.028), tube(V(a, y(0.1), inn(a)), V(a, yy, w * z), 0.026), tube(V(b, y(0.64), inn(b)), V(b, yy, w * z), 0.026), tube(V((a + b) / 2, y(0.36), inn((a + b) / 2)), V((a + b) / 2, yy, w * z), 0.022));
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([a, y(0.1), inn(a), b, y(0.64), inn(b), a, yy, w * z, b, y(0.64), inn(b), b, yy, w * z, a, yy, w * z], 3)); g.computeVertexNormals(); net.push(g);
      }
      add(merge(tubes), M.spar); add(merge(net), new THREE.MeshStandardMaterial({ color: 0x23272c, roughness: 0.95, side: THREE.DoubleSide }));
    }
    if (L < 9) return;
    const st: THREE.BufferGeometry[] = [], wires: THREE.BufferGeometry[] = [], hgt = 0.62, n = L > 15 ? 9 : 6;
    for (const z of [-1, 1]) {
      let p: THREE.Vector3 | null = null;
      for (let i = 0; i <= n; i++) {
        const q = lerp(0.03, 0.93, i / n), a = V(sh.x(q), y(q), z * sh.half(q) * 0.96), t = V(a.x, a.y + hgt, a.z);
        st.push(tube(a, t, 0.013)); if (p) for (const k of [0, hgt * 0.48]) wires.push(tube(V(p.x, p.y - k, p.z), V(t.x, t.y - k, t.z), 0.005, 0.005, 4)); p = t;
      }
    }
    // Pulpit and pushpit.
    const bow = V(L * 0.49, y(0.99) + hgt, 0);
    for (const z of [-1, 1]) { const q = 0.93; st.push(tube(V(sh.x(q), y(q) + hgt, z * sh.half(q) * 0.96), bow, 0.014), tube(V(sh.x(0.965), y(0.965), z * sh.half(0.965) * 0.9), V(sh.x(0.965), y(0.965) + hgt, z * 0.2), 0.014)); }
    st.push(tube(V(-L * 0.47, y(0.03) + hgt, sh.half(0.03) * 0.96), V(-L * 0.47, y(0.03) + hgt, sh.half(0.03) * 0.35), 0.014), tube(V(-L * 0.47, y(0.03) + hgt, -sh.half(0.03) * 0.96), V(-L * 0.47, y(0.03) + hgt, -sh.half(0.03) * 0.35), 0.014));
    add(merge(st), M.steel); add(merge(wires), M.steel, undefined, false);
    // Winches, hatches, windows.
    const win: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [];
    const wx = L > 15 ? [-0.2, -0.13, -0.27] : [-0.22, -0.3];
    for (const z of [-1, 1]) for (const q of wx) { const g = new THREE.CylinderGeometry(0.06 + L * 0.003, 0.08 + L * 0.004, 0.14 + L * 0.004, 14); g.translate(q * L, y(q + 0.5) + 0.1, z * sh.half(q + 0.5) * 0.72); win.push(g); }
    const r0 = L > 15 ? 0.4 : 0.38, r1 = L > 15 ? 0.58 : 0.64, rw = L > 15 ? 0.5 : 0.58, rh = L > 15 ? 0.32 : 0.42, nw = L > 15 ? 3 : 4;
    for (const z of [-1, 1]) for (let i = 0; i < nw; i++) {
      const a = lerp(r0, r1, (i + 0.12) / nw), b = lerp(r0, r1, (i + 0.88) / nw), za = sh.half(a) * rw + 0.012, zb = sh.half(b) * rw + 0.012;
      const c = V(sh.x((a + b) / 2), y((a + b) / 2) + rh * 0.42, z * (za + zb) / 2);
      glass.push(box(sh.x(b) - sh.x(a), rh * 0.36, 0.02, 0, 0, 0, z * Math.atan2(za - zb, sh.x(b) - sh.x(a)) * 1).translate(c.x, c.y, c.z));
    }
    for (const q of L > 15 ? [0.72, 0.52] : [0.8, 0.6]) glass.push(box(0.5 + L * 0.008, 0.05, 0.5 + L * 0.008, sh.x(q), y(q) + (q < 0.7 ? rh * 0.98 : 0.07) + 0.03, 0));
    add(merge(win), M.steel); add(merge(glass), new THREE.MeshPhysicalMaterial({ color: 0x0c1116, roughness: 0.08, clearcoat: 1 }));
    if (s.id === 'comfortina39') {
      // Sprayhood: canvas over hoops, open towards the cockpit, clear window in front.
      const xa = sh.x(0.33) - 0.3, len = 1.45, y0 = y(0.34) + 0.36, w = sh.half(0.36) * 0.62, surf = (v0: number, v1: number, u0: number, u1: number, off: number) => {
        const nu = 26, nv = 10, p: number[] = [], ix: number[] = [];
        for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const v = lerp(v0, v1, j / nv), a = lerp(u0, u1, i / nu) * Math.PI, up = Math.pow(Math.sin((v * Math.PI) / 2), 0.62), sag = 1 - 0.05 * Math.sin(Math.min(1, Math.max(0, (v - 0.45) / 0.55)) * Math.PI); p.push(xa + len * (1 - v) + 0.05 * Math.sin(a) * v, y0 + (0.74 * up * sag + off) * Math.pow(Math.max(0, Math.sin(a)), 0.42), -Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), 0.62) * (w + off) * lerp(0.86, 1, v)); }
        for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const q = j * (nu + 1) + i; ix.push(q, q + 1, q + nu + 1, q + 1, q + nu + 2, q + nu + 1); }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
      };
      add(surf(0, 1, 0, 1, 0), new THREE.MeshStandardMaterial({ color: 0x1b3552, roughness: 0.95, side: THREE.DoubleSide }));
      add(merge([surf(0.1, 0.42, 0.3, 0.7, 0.006), surf(0.1, 0.42, 0.12, 0.27, 0.006), surf(0.1, 0.42, 0.73, 0.88, 0.006)]), new THREE.MeshPhysicalMaterial({ color: 0x5b6a72, roughness: 0.12, clearcoat: 1, transparent: true, opacity: 0.75, side: THREE.DoubleSide }));
      add(merge([tube(V(xa, y0 + 0.1, -w), V(xa, y0 + 0.1, -w + 0.01), 0.012)]), M.steel);
    }
    const wh = wheelAt(s, y), wz = wh.z ? [-wh.z, wh.z] : [0], wx0 = wh.x, wr = wh.r, wy = wh.y;
    for (const z of wz) {
      const w = new THREE.Group(), ring = new THREE.TorusGeometry(wr, 0.016, 6, 32), sp: THREE.BufferGeometry[] = [ring];
      for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; sp.push(tube(V(0, 0, 0), V(Math.cos(a) * wr, Math.sin(a) * wr, 0), 0.01, 0.01, 5)); }
      const g = merge(sp); g.rotateY(Math.PI / 2); add(g, M.steel, w);
      w.position.set(wx0, wy, z); this.root.add(w); this.wheels.push(w);
      add(box(0.16, wy - (y(S(wx0)) - 0.5), 0.2, wx0 + 0.12, (wy + y(S(wx0)) - 0.5) / 2, z), M.white);
    }
  }

  update(b: BoatSim, t: number, dt: number, dist: number, rain: number, detail: boolean) {
    const R = b.R, cg = b.cg0y, L = this.spec.hull.loa, s = this.spec;
    this.root.position.set(b.x - R[1] * cg, b.y - R[4] * cg, b.z - R[7] * cg);
    this.root.quaternion.set(b.qx, b.qy, b.qz, b.qw);
    const main = b.sails[0], bd = s.board;
    this.boom.rotation.y = main.beta;
    this.rudder.rotation.y = -b.rudder;
    this.board.position.y = bd.yTop + b.board * bd.travel * bd.span;
    for (const w of this.wheels) w.rotation.x = b.rudder * 3.2;
    // Cloth far away moves in slower steps.
    if (dist < 70 || this.tick++ % 3 === 0) b.sails.forEach((S, i) => this.sails[i].update(S, b, t, S.kind === 'kite' ? b.kiteUp : 1, b.aws));
    this.crew.pose(b, t, dt, dist, rain);
    if (!detail) return;

    const A = this.a, B = this.b, bm = s.main, cb = Math.cos(main.beta), sb = Math.sin(main.beta), sh = b.d.shape;
    const boomAt = (f: number, out: THREE.Vector3) => out.set(bm.x - bm.foot * f * cb, bm.y - 0.06, bm.foot * f * sb);
    const mid = L > 9 ? 0.62 : 0.97, tx = L > 9 ? bm.x - bm.foot * 0.66 : Math.max(-L * 0.47, bm.x - bm.foot * 0.98);
    this.lines.sheet.set(boomAt(mid, A), B.set(tx, sh.sheer(clamp(tx / L + 0.5, 0, 1)) + (L > 9 ? 0.4 : 0.05), clamp(A.z, -0.25, 0.25) * sh.half(0.1)));
    this.lines.vang.set(boomAt(0.24, A), B.set(bm.x - 0.05, s.mast.deckY + 0.08, 0));
    const jib = b.sails.findIndex((q) => q.kind === 'jib');
    if (jib >= 0) {
      this.sails[jib].point(1, 0, A);
      const lead = lerp(s.jib!.x, s.mast.x, 1.05) - 0.4, st = clamp(lead / L + 0.5, 0, 1);
      for (const [n, z] of [['jibP', -1], ['jibS', 1]] as const) { this.lines[n].mesh.visible = Math.sign(b.sails[jib].beta || 1) === z; this.lines[n].set(A, B.set(lead - 0.5, sh.sheer(st) + 0.06, z * sh.half(st) * 0.62)); }
    }
    const kt = b.sails.findIndex((q) => q.kind === 'kite');
    if (kt >= 0) {
      const v = b.kiteUp > 0.05; this.lines.tackLine.mesh.visible = this.lines.kiteSheet.mesh.visible = v;
      if (v) {
        this.sails[kt].point(0, 0, A); this.lines.tackLine.set(A, B.set(s.kite!.x + 0.05, sh.sheer(1), 0));
        this.sails[kt].point(1, 0, A); this.lines.kiteSheet.set(A, B.set(-L * 0.38, sh.sheer(0.12) + 0.05, Math.sign(b.sails[kt].beta || 1) * (s.wingBeam ? s.wingBeam / 2 : sh.half(0.12) * 0.9)));
      }
    }
    if (s.crew.trapeze) for (const i of [0, 1]) {
      const q = this.lines[`trap${i}`], on = Math.abs(b.hike) > 0.62 && !b.crewWet; q.mesh.visible = on;
      if (on) q.set(A.set(s.main.xHead + 0.05, s.jib!.y + s.jib!.luff, 0), B.copy(this.crew.sailors[i]?.belt ?? A));
    }
    const hs = this.crew.sailors[0], held = !!hs && !b.crewWet, tail = this.crew.sailors.at(-1);
    if (this.lines.ext) { this.lines.ext.mesh.visible = held; if (held) { const y = sh.sheer(0) + 0.13, len = L * 0.2; this.lines.ext.set(A.set(s.rudder.x + Math.cos(b.rudder) * len, y, Math.sin(b.rudder) * len), hs.grip[b.hike >= 0 ? 0 : 1]); } }
    if (this.lines.tail) { this.lines.tail.mesh.visible = held; if (held && tail) this.lines.tail.set(A.set(bm.x - bm.foot * 0.42, sh.sheer(0.45) + 0.02, 0), tail.grip[b.hike >= 0 ? 1 : 0]); }
    // Telltales: stream aft when flow is attached, lift and spin when it is not.
    for (const q of this.tales) {
      const S = b.sails[q.sail], sm = this.sails[q.sail], v = q.mesh.userData.v as number;
      sm.point(0.33, v, A); sm.point(0.58, v, B);
      const lee = q.side === Math.sign(S.beta || 1), al = Math.abs(S.alpha) / DEG;
      const bad = lee ? smooth(24, 32, al) : 1 - smooth(8, 13, al);
      const w = Math.sin(t * 21 + q.side) * (0.12 + bad * 0.9), ang = S.beta;
      q.mesh.position.set(A.x + Math.sin(ang) * 0.03 * q.side, A.y, A.z + Math.cos(ang) * 0.03 * q.side);
      q.mesh.rotation.set(0, Math.PI + Math.atan2(B.z - A.z, -(B.x - A.x)), bad * 1.25 * Math.sin(t * 9 + v * 9) + w * 0.4);
    }
  }
  dispose() {
    this.crew.dispose();
    this.root.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || m.userData.shared) return; m.geometry.dispose(); for (const k of Array.isArray(m.material) ? m.material : [m.material]) { (k as THREE.MeshStandardMaterial).map?.dispose(); k.dispose(); } });
    this.root.removeFromParent();
  }
}
