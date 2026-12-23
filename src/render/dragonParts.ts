import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BoatSpec, HullShape } from '../sim/boats.ts';
import { clamp, lerp, mulberry, smooth } from '../sim/math.ts';
import { V, tube, type Livery } from './boatParts.ts';
import { BLACK, CHROME, DYNEEMA, HAL, Hardware, JIBSHEET, LINE, SATIN, SHEET, SMOKE, WEB, rope } from './hardware.ts';
import { loadTexture, quality } from './assets.ts';

/** Joinery, paint and fittings of the Dragon. Lengths in metres, boat axes as everywhere. */

/** Opening in the deck: cockpit and, under the cuddy, its forward end. `edge` is where the cuddy ends. */
const OPEN = { aft: -2.2, fore: 0.8, edge: -0.12, sole: 0.12 };
/** Half width of the opening, rounded at both ends. */
export function opening(x: number) {
  if (x <= OPEN.aft || x >= OPEN.fore) return 0;
  const a = clamp((x - OPEN.aft) / 0.3, 0, 1), f = clamp((OPEN.fore - x) / 0.62, 0, 1);
  return lerp(0.4, 0.47, clamp((x + 2.2) / 2, 0, 1)) * Math.sqrt(1 - (1 - a) ** 2) * Math.sqrt(1 - (1 - f) ** 2);
}
/** Coaming above the deck: low round the cockpit, sweeping up into the sides of the cuddy. */
const coaming = (x: number) => x > OPEN.edge ? lerp(0.16, 0.06, smooth(OPEN.edge, OPEN.fore, x)) : lerp(0.16, 0.075, smooth(OPEN.edge, OPEN.edge - 0.75, x));
const roofAt = (x: number, t: number) => coaming(x) + 0.085 * (1 - 0.75 * smooth(OPEN.edge, OPEN.fore, x)) * (1 - t * t);

export interface Lines { sheer(x: number): number; half(x: number): number; deck(x: number, z: number): number }
export function linesOf(sh: HullShape): Lines {
  const st = (x: number) => clamp(x / sh.h.loa + 0.5, 0, 1), sheer = (x: number) => sh.sheer(st(x)), half = (x: number) => sh.half(st(x));
  return { sheer, half, deck: (x, z) => { const b = half(x); return sheer(x) + 0.055 * b * (1 - Math.min(1, Math.abs(z) / b) ** 2); } };
}

// ---------------------------------------------------------------- hull

/** Hull skin. `aSkin` holds the distance below the sheer along the skin and that distance as a share of the whole girth, which is how planks run. */
export function dragonHull(sh: HullShape): THREE.BufferGeometry {
  const ns = quality.high ? 72 : 44, nt = quality.high ? 24 : 16, pos: number[] = [], skin: number[] = [], idx: number[] = [], row = nt * 2 + 1;
  for (let i = 0; i <= ns; i++) {
    const s = 0.5 - 0.5 * Math.cos((i / ns) * Math.PI), p = Array.from({ length: nt + 1 }, (_, j) => sh.section(s, (j / nt) * (Math.PI / 2))), g = new Array<number>(nt + 1).fill(0);
    for (let j = nt - 1; j >= 0; j--) g[j] = g[j + 1] + Math.hypot(p[j][0] - p[j + 1][0], p[j][1] - p[j + 1][1]);
    // Spoon bow and raked counter: both ends lean outwards.
    const lean = 0.62 * smooth(0.9, 1, s) ** 2 - 0.75 * smooth(0.08, 0, s) ** 2;
    for (let j = -nt; j <= nt; j++) { const k = Math.abs(j), [y, z] = p[k]; pos.push(sh.x(s) - (sh.sheer(s) - y) * lean, y, Math.sign(j) * z); skin.push(g[k], g[k] / g[0]); }
  }
  for (let i = 0; i < ns; i++) for (let j = 0; j < row - 1; j++) { const a = i * row + j, b = a + row; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const c = pos.length / 3; let cx = 0, cy = 0; for (let j = 0; j < row; j++) { cx += pos[j * 3] / row; cy += pos[j * 3 + 1] / row; }
  pos.push(cx, cy, 0); skin.push(0.12, 0.3); for (let j = 0; j < row; j++) { pos.push(pos[j * 3], pos[j * 3 + 1], pos[j * 3 + 2]); skin.push(0.12, 0.3); }
  for (let j = 0; j < row - 1; j++) idx.push(c, c + 2 + j, c + 1 + j);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aSkin', new THREE.Float32BufferAttribute(skin, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

/** Rudder stock: where it comes through the deck, and its foot. The blade hangs on the after edge of the keel. */
export const STOCK = { x: -2.32, y: 0.56, fx: -1.55, fy: -1.13 };
const post = (y: number) => lerp(STOCK.x, STOCK.fx, (y - STOCK.y) / (STOCK.fy - STOCK.y));
/** Long keel, faired into the hull and thickest where the lead is. */
export function dragonKeel(): THREE.BufferGeometry {
  const M = 14, N = 14, pos: number[] = [], idx: number[] = [];
  for (let k = 0; k <= M; k++) {
    const t = k / M, y = lerp(-0.18, -1.2, t), le = lerp(1.75, 0.28, Math.pow(t, 0.72)) - 0.25 * smooth(0.86, 1, t), te = post(Math.max(y, STOCK.fy)) + 0.01, half = (0.045 + 0.2 * (1 - t) ** 3.2 + 0.05 * Math.exp(-(((t - 0.78) / 0.2) ** 2))) * (k === M ? 0.35 : t > 0.9 ? 0.82 : 1);
    for (let j = -N; j <= N; j++) { const u = (Math.abs(j) / N) ** 1.6, f = Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(1 - u, 1.55))), 0.62) * (1 - 0.25 * (1 - u)) + 0.16 * smooth(0.6, 1, u); pos.push(lerp(le, te, u), y, Math.sign(j) * half * (u === 0 ? 0 : f)); }
  }
  const n = 2 * N + 1; for (let k = 0; k < M; k++) for (let j = 0; j < n - 1; j++) { const a = k * n + j, b = a + n; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  for (let j = 0; j < N; j++) { const a = M * n + j, b = M * n + n - 1 - j; idx.push(a, b, a + 1, a + 1, b, b - 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aSkin', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2).fill(1), 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
/** Blade in the frame of its stock: y up along the stock from the deck, x forward. */
export function dragonBlade(): THREE.BufferGeometry {
  const y0 = -0.74, y1 = -1.82, M = 12, N = 8, pos: number[] = [], idx: number[] = [];
  for (let k = 0; k <= M; k++) { const t = k / M, ch = (0.3 + 0.2 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.5)) * Math.sqrt(1 - smooth(0.72, 1.02, t) ** 2 * 0.86); for (let j = -N; j <= N; j++) { const u = Math.abs(j) / N; pos.push(0.03 - u * ch, lerp(y0, y1, t), Math.sign(j) * 0.028 * Math.sqrt(Math.max(0, 1 - u * u)) * (k === M ? 0.4 : 1)); } }
  const n = 2 * N + 1; for (let k = 0; k < M; k++) for (let j = 0; j < n - 1; j++) { const a = k * n + j, b = a + n; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aSkin', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2).fill(1), 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

// ---------------------------------------------------------------- wood

const maps = { teak: { value: null as THREE.Texture | null }, on: { value: 0 } };
const WOOD = `float wh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  float wn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wh(i), wh(i + vec2(1.0, 0.0)), f.x), mix(wh(i + vec2(0.0, 1.0)), wh(i + vec2(1.0, 1.0)), f.x), f.y); }
  // Varnished mahogany: long streaks, pores up close, and the ribbon figure that runs across the grain.
  vec3 mahogany(vec2 p, float id, float px){
    float a = wn(vec2(p.x * 0.8 + id * 7.3, p.y * 34.0 + id * 3.0)), b = wn(vec2(p.x * 2.6 - id * 5.1, p.y * 120.0)), fine = wn(vec2(p.x * 14.0, p.y * 620.0)) - 0.5, rib = wn(vec2(p.x * 7.0 + p.y * 9.0 + id * 4.7, p.y * 5.0));
    float k = 0.18 + 0.42 * a + 0.24 * mix(0.5, b, smoothstep(0.012, 0.003, px)) + 0.16 * rib + 0.16 * fine * smoothstep(0.0022, 0.0006, px);
    return mix(vec3(0.13, 0.026, 0.008), vec3(0.52, 0.165, 0.042), clamp(k, 0.0, 1.0)) * (0.80 + 0.36 * wh(vec2(id, 3.7)));
  }
`;
const lift = (m: THREE.Material, extra: (s: THREE.WebGLProgramParametersWithUniforms) => void, key: string) => {
  m.onBeforeCompile = (s) => {
    // Where the sun only grazes a surface the shadow map is too coarse to compare against: lift it off.
    s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('vDirectionalShadowCoord[ i ]', '(vDirectionalShadowCoord[ i ] + vec4(0.0, 0.0, -0.0006 / max(0.06, abs(dot(normalize(vNormal), directionalLight.direction))), 0.0))'));
    extra(s);
  }; m.customProgramCacheKey = () => key;
};

/** Topsides varnished or painted, gold cove line, boot top in the colour of the crew, and bottom paint. */
export function hullMaterial(l: Livery): THREE.MeshPhysicalMaterial {
  const bright = l.hull === VARNISH, m = new THREE.MeshPhysicalMaterial({ color: l.hull, roughness: bright ? 0.42 : 0.3, clearcoat: 1, clearcoatRoughness: 0.03, shadowSide: THREE.BackSide, side: THREE.DoubleSide }), light = new THREE.Color(l.hull).getHSL({ h: 0, s: 0, l: 0 }).l > 0.6;
  const u = { uBottom: { value: new THREE.Color(bright ? 0x1d4034 : light ? 0x7c2f22 : 0x8a3a26) }, uBand: { value: new THREE.Color(light ? l.accent : 0xf3efe2) }, uLine: { value: new THREE.Color(light ? 0xf3efe2 : l.accent) } };
  lift(m, (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = 'attribute vec2 aSkin; varying vec2 vSkin; varying vec3 vBp;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkin = aSkin; vBp = position;');
    s.fragmentShader = `varying vec2 vSkin; varying vec3 vBp; uniform vec3 uBottom, uBand, uLine; float hCoat;\n${WOOD}` + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      { float px = max(fwidth(vSkin.x), fwidth(vBp.x)), y = vBp.y, fy = max(fwidth(y), 1e-4);
        ${bright ? `float q = vSkin.y * 22.0, i = floor(q), f = fract(q), fq = fwidth(q), side = step(0.0, vBp.z);
        // Each strake is two lengths of timber with a scarf between them.
        float butt = floor(vBp.x * 0.21 + wh(vec2(i, side)) * 2.0); vec3 wood = mahogany(vec2(vBp.x, vSkin.x), i + side * 31.0 + butt * 57.0, px);
        float e = min(f, 1.0 - f), seam = smoothstep(0.022 + fq * 0.8, 0.008, e) * smoothstep(0.4, 0.08, fq); diffuseColor.rgb = wood * (1.0 - 0.42 * seam);` : ''}
        float gold = smoothstep(fy, -fy, abs(vSkin.x - 0.085) - 0.0065) * step(-4.2, vBp.x) * step(vBp.x, 4.12); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.40, 0.10), gold);
        float edge = 0.055 + 0.0035 * vBp.x * vBp.x * 0.5; vec3 paint = y < edge - 0.03 ? uBottom : y < edge + 0.022 ? uBand : uLine; float on = smoothstep(edge + 0.045 + fy, edge + 0.045 - fy, y); diffuseColor.rgb = mix(diffuseColor.rgb, paint, on); hCoat = 1.0 - 0.75 * step(y, edge - 0.03); }`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= hCoat;');
  }, `dragonhull${bright}`);
  return m;
}
export const VARNISH = '#7a3517';

let deckMat: THREE.MeshPhysicalMaterial | null = null;
/** Deck, joinery and well in one material. `aWood`: 0 laid teak, 1 varnished mahogany, 2 paint; then the distance in from the covering board and from the king plank. */
export function deckMaterial(): THREE.MeshPhysicalMaterial {
  if (deckMat) return deckMat;
  void loadTexture(`nature/teak${quality.high ? '' : '-s'}.webp`, { srgb: true, repeat: true }).then((t) => { maps.teak.value = t; maps.on.value = 1; }).catch((e: unknown) => console.warn('Teak could not be loaded', e));
  const m = deckMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, clearcoat: 1, clearcoatRoughness: 0.05, side: THREE.DoubleSide });
  lift(m, (s) => {
    s.uniforms.uTeak = maps.teak; s.uniforms.uTeakOn = maps.on;
    s.vertexShader = 'attribute vec3 aWood; varying vec3 vWood, vBp;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWood = aWood; vBp = position;');
    s.fragmentShader = `varying vec3 vWood, vBp; uniform sampler2D uTeak; uniform float uTeakOn; float dGloss;\n${WOOD}` + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      { float px = max(fwidth(vWood.y), fwidth(vBp.x)); dGloss = 0.0;
        if (vWood.x < 0.5) {
          float w = 0.047, a = vWood.y / w, i = floor(a), f = fract(a), fw = fwidth(a), e = min(f, 1.0 - f), sd = step(0.0, vBp.z); vec2 tu = vec2(vBp.x * 0.42 + wh(vec2(i, 1.0 + sd)), (f + i * 7.31) * 0.055);
          vec3 teak = mix(vec3(0.42, 0.25, 0.12), textureGrad(uTeak, tu, vec2(dFdx(vBp.x), dFdy(vBp.x)) * 0.42, vec2(fw) * 0.055).rgb, uTeakOn); float butt = floor(vBp.x * 0.4 + wh(vec2(i, 5.0 + sd)) * 3.0); teak *= 0.86 + 0.28 * wh(vec2(i, butt)); teak *= vec3(1.06, 0.98, 0.84);
          float cl = smoothstep(0.06 + fw * 0.7, 0.06 - fw * 0.3, e) * smoothstep(0.9, 0.3, fw) + 0.12 * smoothstep(0.3, 0.9, fw); vec3 c = mix(teak, vec3(0.012), cl);
          float d = min(vWood.y, vWood.z), fd = max(fwidth(d), 1e-4), rim = smoothstep(fd, -fd, d); vec3 mh = mahogany(vec2(vBp.x, vWood.y < vWood.z ? vWood.y : vBp.z), vWood.y < vWood.z ? 3.0 + sd * 8.0 + floor(vBp.x * 0.45) : 21.0, px);
          c = mix(c, mh, rim); c = mix(c, vec3(0.012), 0.9 * smoothstep(0.004 + fd, 0.004 - fd, abs(d)) * smoothstep(0.03, 0.008, fd)); diffuseColor.rgb = c; dGloss = rim;
        } else if (vWood.x < 1.5) { diffuseColor.rgb = mahogany(vWood.zy, 11.0 + floor(vWood.y * 2.0), px); dGloss = 1.0; } }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vWood.x > 1.5 ? 0.45 : mix(0.72, 0.42, dGloss);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= dGloss;');
  }, 'dragondeck');
  return m;
}

/** Collects surfaces for the deck material. */
class Joiner {
  private readonly parts: THREE.BufferGeometry[] = [];
  /** Grid of points; `at` gives position, then the two wood coordinates. */
  grid(n: number, m: number, kind: number, at: (i: number, j: number) => [x: number, y: number, z: number, a?: number, b?: number], color = 0xffffff) {
    const pos: number[] = [], w: number[] = [], idx: number[] = [], c = new THREE.Color(color), col: number[] = [];
    for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const [x, y, z, a = z, b = x] = at(i, j); pos.push(x, y, z); w.push(kind, a, b); col.push(c.r, c.g, c.b); }
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const p = i * (m + 1) + j, q = p + m + 1; idx.push(p, p + 1, q, q, p + 1, q + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aWood', new THREE.Float32BufferAttribute(w, 3)); g.setIndex(idx); g.computeVertexNormals(); this.parts.push(g); return this;
  }
  /** Any solid, all mahogany with the grain along x or, for athwartships pieces, along z. */
  solid(g: THREE.BufferGeometry, across = false, kind = 1, color = 0xffffff) {
    const p = g.attributes.position, n = p.count, w = new Float32Array(n * 3), col = new Float32Array(n * 3), c = new THREE.Color(color); for (let i = 0; i < n; i++) { w.set([kind, p.getY(i) + (across ? p.getX(i) : p.getZ(i)), across ? p.getZ(i) : p.getX(i)], i * 3); col.set([c.r, c.g, c.b], i * 3); }
    g.deleteAttribute('uv'); g.setAttribute('aWood', new THREE.BufferAttribute(w, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); this.parts.push(g); return this;
  }
  build() { return mergeGeometries(this.parts)!; }
}

/** Everything of wood above the waterline that does not move. */
export function dragonDeck(sh: HullShape): THREE.BufferGeometry {
  const J = new Joiner(), { sheer, half, deck } = linesOf(sh), L = sh.h.loa, hi = quality.high, xs = new Set<number>(); for (let i = 0; i <= (hi ? 60 : 36); i++) xs.add(L * (0.4999 * Math.sin((i / (hi ? 60 : 36) - 0.5) * Math.PI)));
  // Extra stations where the opening curves.
  const ends: number[] = []; for (let i = 0; i <= 10; i++) { const k = 1 - Math.cos((i / 10) * Math.PI / 2); ends.push(OPEN.aft + 0.3 * k, OPEN.fore - 0.62 * k); } for (const x of ends) xs.add(x);
  const X = [...xs].sort((a, b) => a - b).filter((x, i, l) => !i || x - l[i - 1] > 1e-4), nt = hi ? 12 : 8;
  // Teak swept along the covering boards and let into a king plank fore and aft.
  for (const sg of [-1, 1]) J.grid(X.length - 1, nt, 0, (i, j) => { const x = X[i], b = half(x), z = lerp(opening(x), b, j / nt); return [x, deck(x, z), sg * z, b - z - 0.1, x > -2.6 && x < 1 ? 1 : z - 0.075]; });
  // Coaming: outline of the opening from aft round to the front of the cuddy, on both sides.
  const O = X.filter((x) => x >= OPEN.aft && x <= OPEN.fore), th = 0.022, out = (x: number, e: number) => { const d = 1e-3, k = (opening(x + d) - opening(x - d)) / (2 * d), l = Math.hypot(1, k); return [clamp(x - (e * k) / l, OPEN.aft - e, OPEN.fore + e), opening(x) + e / l] as const; };
  for (const sg of [-1, 1]) {
    J.grid(O.length - 1, 4, 1, (i, j) => { const x = O[i], e = [th, th, th * 0.5, 0, 0][j], [px, pz] = out(x, e), y0 = deck(x, opening(x)), h = coaming(x), y = [y0 - 0.02, y0 + h - 0.008, y0 + h, y0 + h - 0.008, y0 - 0.06][j]; return [px, y, sg * pz, y + pz, px]; });
    // Well: painted sides down to the floorboards.
    const W = O.filter((x) => x < 0.3); J.grid(W.length - 1, 3, 2, (i, j) => { const x = W[i], y0 = deck(x, opening(x)) - 0.03; return [x, lerp(y0, OPEN.sole, j / 3), sg * (opening(x) - 0.002 - 0.05 * (j / 3) ** 2 * smooth(OPEN.aft, OPEN.aft + 0.4, x))]; }, 0xd9d2bd);
    // Toe rail, low and bright, and a shelf under the side deck.
    const n = hi ? 40 : 24; J.grid(n, 3, 1, (i, j) => { const x = lerp(-L * 0.4985, L * 0.4985, i / n), b = half(x), y = sheer(x), p = [[0.002, -0.012], [0.0, 0.03], [-0.02, 0.031], [-0.022, 0]][j]; return [x, y + p[1] * lerp(0.7, 1, i / n), sg * Math.max(0, b + p[0]), p[1], x]; });
  }
  // Transverse finish of the counter.
  J.solid(new THREE.BoxGeometry(0.03, 0.03, half(-L / 2) * 2).translate(-L * 0.499, sheer(-L / 2) + 0.008, 0), true);
  // Cuddy roof with its beam, and the dark space below it.
  const R = X.filter((x) => x > OPEN.edge && x <= OPEN.fore); R.unshift(OPEN.edge);
  J.grid(R.length - 1, 16, 1, (i, j) => { const x = R[i], t = (j / 8) - 1, w = opening(x) + th * 0.4; return [x, deck(x, w) + roofAt(x, t) - 0.004, t * w]; });
  J.grid(1, 16, 1, (i, j) => { const t = (j / 8) - 1, w = opening(OPEN.edge); return [OPEN.edge - 0.012, deck(OPEN.edge, w) + roofAt(OPEN.edge, t) - (i ? 0.055 : 0.002), t * w, i * 0.05, t * w]; });
  J.grid(1, 8, 2, (i, j) => { const w = opening(0.28), z = ((j / 4) - 1) * w; return [0.28, i ? OPEN.sole : deck(0.28, w) + roofAt(0.28, j / 4 - 1) - 0.02, z]; }, 0x2a2622);
  // Floorboards.
  { const W = O.filter((x) => x < 0.3); J.grid(W.length - 1, 8, 0, (i, j) => { const x = W[i], z = ((j / 4) - 1) * (opening(x) + 0.01); return [x, OPEN.sole, z, z + 3, 1]; }); }
  // Beam across the cockpit under the mainsheet track, knees at its ends; a rail each side of the cuddy top.
  { const x = SHEET_X, w = opening(x) + 0.02, y = deck(x, w) + 0.075; J.solid(new THREE.BoxGeometry(0.075, 0.045, w * 2).translate(x, y - 0.0, 0), true); for (const z of [-1, 1]) J.solid(new THREE.BoxGeometry(0.05, 0.13, 0.06).translate(x, y - 0.07, z * (w - 0.05)), true); }
  for (const z of [-1, 1]) { const at = (x: number) => V(x, deck(x, opening(x)) + roofAt(x, 0.62) + 0.03, z * opening(x) * 0.62); for (const x of [0.02, 0.24, 0.46]) J.solid(tube(at(x).setY(at(x).y - 0.03), at(x), 0.012, 0.012, 6)); J.solid(tube(at(0), at(0.24), 0.012, 0.013, 8)).solid(tube(at(0.24), at(0.48), 0.013, 0.011, 8)); }
  return J.build();
}
export const SHEET_X = -1.36;
/** Tiller in the frame of the rudder stock, bent up a little and thinning towards the hand; returns its end. */
export function dragonTiller(tilt: number) {
  const J = new Joiner(), c = Math.cos(tilt), s = Math.sin(tilt), at = (d: number, y: number) => V(c * d + s * y, -s * d + c * y, 0), P = [at(-0.06, 0.13), at(0.22, 0.15), at(0.48, 0.19), at(0.72, 0.235), at(0.84, 0.25)], r = [0.027, 0.025, 0.021, 0.017, 0.019];
  for (let i = 0; i < 4; i++) J.solid(tube(P[i], P[i + 1], r[i], r[i + 1], 9)); J.solid(new THREE.SphereGeometry(0.021, 10, 8).translate(P[4].x, P[4].y, 0)); J.solid(tube(at(0, -0.02), at(0, 0.17), 0.03, 0.034, 10));
  return { geo: J.build(), end: P[4] };
}

// ---------------------------------------------------------------- fittings

export interface DragonGear { deck: THREE.BufferGeometry; boom: THREE.BufferGeometry; sheet: { d: number; hang: number; y: number }; jib: THREE.Vector3; kite: THREE.Vector3; runner: THREE.Vector3; vang: THREE.Vector3; hounds: THREE.Vector3; chain: THREE.Vector3; rr: number }
let gear: DragonGear | null = null;
/** Built once and shared by every Dragon. */
export function dragonGear(s: BoatSpec, sh: HullShape, mr: number): DragonGear {
  if (gear) return gear;
  const { sheer, half, deck } = linesOf(sh), D = (x: number, z: number) => { const w = opening(x), a = Math.abs(z); return a >= w ? deck(x, z) : x > OPEN.edge ? deck(x, w) + roofAt(x, a / w) : OPEN.sole; };
  const H = new Hardware(D), B = new Hardware(), m = s.mast, bm = s.main, rr = 0.0055, bh = 0.045, foot = bm.foot, L = s.hull.loa, md = D(m.x, 0), top = m.deckY + m.height, M = (x: number, y: number, z: number) => new THREE.Matrix4().setPosition(x, y, z), ivory = rope(0xe4dfcf, 3);
  const hounds = V(s.jib!.xHead, s.jib!.y + s.jib!.luff + 0.12, 0), chain = V(m.x - 0.16, sheer(m.x), half(m.x) * 0.95);
  // --- mast: collar, gooseneck, spinnaker ring on its track, masthead crane, halyards
  H.rod(V(m.x, md - 0.02, 0), V(m.x, md + 0.045, 0), mr * 1.5, BLACK, mr * 1.15, 16); H.box(mr * 3, 0.06, mr * 1.4, SATIN, M(m.x - mr * 0.7, bm.y - 0.05, 0)); H.track(V(m.x + mr * 0.9, md + 0.35, 0), V(m.x + mr * 0.9, md + 1.5, 0), 0.02);
  H.box(0.26, 0.04, mr * 1.1, SATIN, M(bm.xHead - 0.05, top + 0.015, 0));
  for (const z of [-1, 1]) for (const i of [0, 1]) { const y1 = md + 0.75 + i * 0.12, x = m.x - 0.02 - i * 0.05, f = V(x, md + 0.045, z * (mr + 0.03)); H.box(0.02, 0.08, 0.005, SATIN, M(x + 0.02, y1 + 0.02, z * mr * 0.86)); H.rope([V(x + 0.01, y1, z * mr * 0.85), V(x, y1 - 0.2, z * (mr + 0.008)), V(f.x, f.y + 0.03, f.z)], rr * 0.9, HAL[i + (z > 0 ? 2 : 0)]); H.block(f, 0.018, V(0, -1, 0), V(z * 0.4, 0, 1), { ring: false }); H.lay([[f.x - 0.02, f.z], [0.62, z * (0.2 + i * 0.07)], [-0.02, z * (0.2 + i * 0.07)]], rr * 0.9, HAL[i + (z > 0 ? 2 : 0)], 0.01); H.cam(H.on(0.05, z * (0.2 + i * 0.07)), 0.014, 0, i ? BLACK : undefined); }
  // Halyard tails tucked under the cuddy; compass on each side of its after face.
  for (const z of [-1, 1]) { H.hank(V(OPEN.edge - 0.03, D(0, 0.2) - 0.1, z * 0.27), 0.24, rr * 0.9, HAL[z > 0 ? 0 : 2], V(-1, 0, 0)); }
  { const x = -0.03, y = D(x, 0); H.put(new THREE.CylinderGeometry(0.07, 0.08, 0.03, 20), BLACK, M(x + 0.04, y + 0.012, 0)); H.put(new THREE.SphereGeometry(0.06, 18, 10, 0, 7, 0, Math.PI / 2), SMOKE, M(x + 0.04, y + 0.025, 0)); H.put(new THREE.TorusGeometry(0.066, 0.006, 6, 22).rotateX(Math.PI / 2), CHROME, M(x + 0.04, y + 0.026, 0)); }

  // --- mainsheet: blocks under the boom, track over the cockpit
  const d = m.x - SHEET_X, r = 0.03, hang = bh + r * 1.75, ty = deck(SHEET_X, opening(SHEET_X) + 0.02) + 0.1, zt = opening(SHEET_X) - 0.03;
  B.box(r * 1.6, r * 0.3, bh * 1.2, SATIN, M(-d, -bh * 0.93, 0)); B.block(V(-d, -hang, 0), r, V(0, 1, 0), undefined, { double: true }); B.block(V(-foot * 0.985, -bh - 0.04, 0), 0.022); B.block(V(-0.85, -bh - 0.035, 0), 0.02); B.rope([V(-d, -bh - 0.02, 0), V(-1.5, -bh - 0.02, 0), V(-0.87, -bh - 0.055, 0)], rr, SHEET); B.rope([V(-d - 0.02, -bh - 0.03, 0), V(-foot * 0.9, -bh - 0.012, 0), V(-foot * 0.985, -bh - 0.06, 0)], rr, SHEET);
  H.track(V(SHEET_X, ty - 0.004, -zt), V(SHEET_X, ty - 0.004, zt), 0.022); H.car(V(SHEET_X, ty, 0), V(0, 0, 1), 0.022, 0.026); for (const z of [-1, 1]) { H.cam(V(SHEET_X + 0.02, ty - 0.002, z * (zt - 0.03)), 0.013, Math.PI / 2, z > 0 ? undefined : BLACK); H.rope([V(SHEET_X, ty + 0.02, z * 0.06), V(SHEET_X, ty + 0.02, z * (zt - 0.05)), V(SHEET_X + 0.03, ty - 0.02, z * (zt + 0.0)), V(SHEET_X + 0.1, OPEN.sole + 0.16, z * (zt - 0.05))], rr * 0.8, LINE[z > 0 ? 0 : 1]); }
  H.standup(V(-0.74, OPEN.sole, 0), 0.034, undefined, false); H.cam(V(-0.86, OPEN.sole + 0.05, 0), 0.017); H.box(0.16, 0.05, 0.06, BLACK, M(-0.8, OPEN.sole + 0.025, 0)); H.coil(V(-0.72, OPEN.sole, 0.2), 0.12, rr, SHEET, 6, V(-0.9, OPEN.sole + 0.06, 0)); H.coil(V(-1.75, OPEN.sole, -0.16), 0.1, rr, LINE[0], 4);
  // Hiking straps along the floor, bailers.
  for (const z of [-1, 1]) { H.box(1.75, 0.006, 0.05, WEB, M(-1.1, OPEN.sole + 0.07, z * 0.17)); for (const x of [-1.97, -0.24]) H.box(0.03, 0.075, 0.055, SATIN, M(x, OPEN.sole + 0.035, z * 0.17)); H.box(0.2, 0.008, 0.06, SATIN, M(-1.62, OPEN.sole + 0.004, z * 0.05)); }

  // --- side decks
  const jx = -0.12, jz = 0.6, kx = -3.05, rx = -2.72;
  for (const z of [-1, 1]) {
    const side = (x: number, f: number) => z * half(x) * f; H.track(H.on(jx + 0.42, z * jz), H.on(jx - 0.3, z * jz), 0.02); H.car(H.on(jx, z * jz, 0.004), V(-1, 0, 0), 0.02, 0.024);
    // Genoa sheet: car, small winch on the coaming side of the deck, tail into the cockpit.
    const w = H.on(-0.72, z * 0.565), f = V(jx - 0.02, D(jx, z * jz) + 0.055, z * jz); H.winch(w, 0.042, { line: JIBSHEET, rr, from: V(w.x + 0.05, w.y + 0.03, w.z + z * 0.045), to: [V(w.x - 0.08, w.y + 0.05, w.z - z * 0.02), V(-0.84, deck(-0.84, 0.47) + 0.1, z * 0.46), V(-0.87, OPEN.sole + 0.2, z * 0.4), V(-0.9, OPEN.sole + 0.012, z * 0.32)] }); H.rope([f, V(w.x + 0.05, w.y + 0.03, w.z + z * 0.045)], rr, JIBSHEET);
    H.coil(V(-1.0, OPEN.sole, z * 0.3), 0.1, rr, JIBSHEET, 5);
    // Runner tackle and spinnaker block on the quarter; the spinnaker sheet comes forward along the covering board.
    H.padeye(H.on(rx, side(rx, 0.88)), 0.013, 0.3); H.lay([[rx + 0.03, side(rx, 0.86)], [-2.3, z * 0.56], [-2.02, z * 0.52]], rr * 0.8, LINE[2]); H.cam(H.on(-2.1, z * 0.53), 0.014, 0, BLACK);
    H.standup(H.on(kx, side(kx, 0.84)), 0.026); H.lay([[kx + 0.03, side(kx, 0.84)], [-2.2, side(-2.2, 0.8)], [-1.45, z * 0.62]], rr, ivory, 0.014); H.standup(H.on(-1.45, z * 0.62), 0.02);
    // Shroud plates and bottle screws.
    for (const [x, to] of [[chain.x, V(m.x - 0.18, m.deckY + (hounds.y - m.deckY) * 0.52, z * SPREAD)], [chain.x - 0.09, V(m.x - 0.02, m.deckY + (hounds.y - m.deckY) * 0.5, 0)]] as const) { const p = V(x, chain.y, z * chain.z); H.box(0.045, 0.05, 0.008, CHROME, M(p.x, p.y + 0.02, p.z)); H.turnbuckle(p.setY(p.y + 0.03), to, 0.75); }
    H.cleat(H.on(-L * 0.455, side(-L * 0.455, 0.62)), 0.11, 0); H.box(0.09, 0.02, 0.018, CHROME, M(L * 0.455, sheer(L * 0.455) + 0.035, z * half(L * 0.455) * 0.92));
  }
  H.cleat(H.on(L * 0.41, 0), 0.15);
  // --- stem: fitting, forestay on its furling drum; backstay tackle on the counter
  { const jx0 = s.jib!.x + 0.05, y = D(jx0, 0); H.box(0.12, 0.012, 0.05, CHROME, M(jx0, y + 0.006, 0)); H.rod(V(jx0, y, 0), V(jx0 - 0.01, y + 0.05, 0), 0.012, CHROME); H.put(new THREE.CylinderGeometry(0.036, 0.04, 0.045, 18), BLACK, M(jx0 - 0.015, y + 0.08, 0)); for (const o of [-1, 1]) H.put(new THREE.CylinderGeometry(0.046, 0.046, 0.007, 18), CHROME, M(jx0 - 0.015, y + 0.08 + o * 0.026, 0)); H.lay([[jx0 - 0.05, -0.03], [2.2, -0.16], [1.0, -0.4]], rr * 0.7, LINE[1], 0.012); H.box(0.14, 0.03, 0.035, CHROME, M(L * 0.492, sheer(L / 2) + 0.012, 0)); }
  { const x = -L * 0.47, a = V(x, D(x, 0), 0), h = V(bm.xHead - 0.14, top, 0), e = a.clone().lerp(h, 0.075); H.padeye(H.on(x, 0), 0.014); H.block(e, 0.02, h.clone().sub(a)); H.standup(H.on(x, 0.07), 0.018); H.rope([V(e.x, e.y - 0.02, 0.008), H.on(x, 0.07, 0.04), H.on(-3.3, 0.09, 0.012), H.on(-2.45, 0.12, 0.012)], rr * 0.7, LINE[3]); H.rope([V(e.x, e.y - 0.02, -0.008), H.on(x, -0.01, 0.02)], rr * 0.7, LINE[3]); H.cam(H.on(-2.5, 0.12), 0.013); }

  // --- boom: outhaul, end cap, kicker bail
  B.rod(V(-foot * 1.03, 0.018, 0), V(-foot * 1.04 - 0.012, 0.018, 0), bh * 0.86, BLACK, bh * 0.8, 14); B.rope([V(-foot * 0.99, bh + 0.05, 0), V(-foot * 1.02, bh + 0.02, 0)], rr * 0.9, DYNEEMA); B.box(0.05, 0.016, bh * 1.3, CHROME, M(-0.78, -bh * 0.95, 0)); B.block(V(-0.76, -bh - 0.03, 0), 0.016, V(0, 1, 0), undefined, { double: true, ring: false });
  const vang = V(m.x - mr - 0.02, md + 0.09, 0); H.block(V(vang.x + 0.005, vang.y - 0.015, 0), 0.016, V(1, 0, 0), undefined, { double: true, ring: false });
  return gear = { deck: H.build(), boom: B.build(), sheet: { d, hang, y: ty + 0.075 }, jib: H.on(jx, jz, 0.065), kite: H.on(kx, half(kx) * 0.84, 0.055), runner: H.on(rx, half(rx) * 0.88, 0.02), vang, hounds, chain, rr };
}
/** Length of a spreader. */
export const SPREAD = 0.5;

// ---------------------------------------------------------------- sails

const canvas = () => { const k = quality.high ? 2 : 1, c = document.createElement('canvas'); c.width = 512 * k; c.height = 1024 * k; const g = c.getContext('2d')!; g.scale(k, k); return { c, g }; };
const texture = (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = quality.aniso; return t; };
/** Cross-cut white cloth. The main carries the class mark, letters and number; short battens at the leech, a window near the foot. */
export function dragonCloth(kind: 'main' | 'jib', level: number, l: Livery): THREE.CanvasTexture {
  const { c, g } = canvas(), W = 512, H = 1024, dark = level > 1, rnd = mulberry(9), ink = dark ? '#f4f4f0' : '#14223c'; g.fillStyle = ['#f6f4ee', '#efece1', '#5b5f63', '#24272a'][level]; g.fillRect(0, 0, W, H);
  for (let y = -40, i = 0; y < H + 60; y += 74, i++) { g.fillStyle = `rgba(${dark ? '255,255,255' : '96,100,112'},${(0.015 + 0.03 * rnd()).toFixed(3)})`; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y + 30); g.lineTo(W, y + 104); g.lineTo(0, y + 74); g.fill(); g.strokeStyle = dark ? 'rgba(255,255,255,.14)' : 'rgba(92,98,114,.42)'; g.lineWidth = 1.6; for (const o of [0, 5]) { g.beginPath(); g.moveTo(0, y + o); g.lineTo(W, y + 30 + o); g.stroke(); } }
  g.fillStyle = dark ? '#e8582a' : '#2c4a7c'; for (const y of kind === 'main' ? [0.33, 0.6] : [0.35, 0.65]) g.fillRect(0, H * y, W, 3.5);
  for (const [x, y] of [[0, H], [W, H], [0, 0]]) for (const r of [95, 64, 36]) { g.fillStyle = dark ? 'rgba(0,0,0,.16)' : 'rgba(128,132,146,.13)'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.strokeStyle = 'rgba(90,96,112,.3)'; g.lineWidth = 1; g.stroke(); }
  g.strokeStyle = dark ? 'rgba(255,255,255,.2)' : 'rgba(80,86,104,.35)'; g.lineWidth = 7; g.beginPath(); g.moveTo(W - 3, 0); g.lineTo(W - 3, H); g.stroke();
  if (kind === 'main') {
    g.strokeStyle = dark ? 'rgba(255,255,255,.24)' : 'rgba(84,90,108,.38)'; g.lineWidth = 10; for (const [y, u] of [[0.17, 0.02], [0.37, 0.52], [0.57, 0.6], [0.77, 0.66]]) { g.beginPath(); g.moveTo(W * u, H * y); g.lineTo(W, H * y + 10); g.stroke(); }
    g.fillStyle = 'rgba(150,176,190,.5)'; g.fillRect(W * 0.3, H * 0.93, W * 0.2, H * 0.035); g.strokeStyle = 'rgba(90,96,112,.5)'; g.lineWidth = 2; g.strokeRect(W * 0.3, H * 0.93, W * 0.2, H * 0.035);
    // The sail narrows upwards, so what is higher up is drawn wider.
    const put = (s: string, y: number, px: number, wide: number, font: string) => { g.save(); g.translate(W * 0.47, H * y); g.scale(wide, 1); g.font = `${font} ${px}px Barlow, Arial, sans-serif`; g.fillText(s, 0, 0); g.restore(); };
    g.textAlign = 'center'; g.fillStyle = dark ? ink : '#b3202a'; put('D', 0.262, 118, 1.7, '800'); g.fillStyle = ink; put(l.country, 0.415, 74, 1.42, '700'); put(l.sailNo, 0.5, 78, 1.3, '700');
  }
  return texture(c);
}
/** Spinnaker of the old school: radial head, broad horizontal panels, radial clews. */
export function dragonKite(l: Livery): THREE.CanvasTexture {
  const { c, g } = canvas(), W = 512, H = 1024, a = l.kite, w = '#fbf9f2', d = `#${new THREE.Color(l.kite).multiplyScalar(0.55).getHexString()}`;
  g.fillStyle = w; g.fillRect(0, 0, W, H);
  // Gores fan out from the head; the outer ones reach the edges.
  const N = 10, y1 = H * 0.5; for (let i = 0; i < N; i++) { g.fillStyle = [a, w, a, w, d, d, w, a, w, a][i]; g.beginPath(); g.moveTo((i / N) * W, 0); g.lineTo(((i + 1) / N) * W, 0); g.lineTo(((i + 1) / N) * W, y1); g.lineTo((i / N) * W, y1); g.fill(); }
  g.fillStyle = a; g.fillRect(0, H * 0.5, W, H * 0.1); g.fillStyle = w; g.fillRect(0, H * 0.6, W, H * 0.055); g.fillStyle = d; g.fillRect(0, H * 0.655, W, H * 0.03);
  // Clews: a fan of narrow panels in each lower corner.
  for (const sd of [0, 1]) for (let i = 0; i < 5; i++) { const e = (q: number): [number, number] => [sd ? W - Math.sin(q) * 215 : Math.sin(q) * 215, H - Math.cos(q) * 270], q0 = (i / 5) * Math.PI / 2, q1 = ((i + 1) / 5) * Math.PI / 2; g.fillStyle = [a, w, d, w, a][i]; g.beginPath(); g.moveTo(sd ? W : 0, H); g.lineTo(...e(q0)); g.lineTo(...e(q1)); g.fill(); g.strokeStyle = 'rgba(30,34,48,.2)'; g.lineWidth = 1.4; g.stroke(); }
  g.strokeStyle = 'rgba(30,34,48,.2)'; g.lineWidth = 1.6; for (let i = 1; i < N; i++) { g.beginPath(); g.moveTo((i / N) * W, 0); g.lineTo((i / N) * W, y1); g.stroke(); } for (let y = H * 0.5; y < H; y += H * 0.05) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  g.strokeStyle = 'rgba(30,34,48,.35)'; g.lineWidth = 6; g.strokeRect(1, 1, W - 2, H - 2); return texture(c);
}
