import * as THREE from 'three';
import { HullShape } from '../sim/boats.ts';
import { clamp, lerp, mulberry, smooth } from '../sim/math.ts';
import { V } from './boatParts.ts';
import { loadTexture, quality } from './assets.ts';
import { Hardware, type Finish } from './hardware.ts';

/** Hull, decks and deck gear of the barque. Lengths in metres, x forward from amidships, y up from the waterline. */

export const GILT: Finish = { c: 0xd9a326, r: 0.3, m: 0.75 }, WHITE: Finish = { c: 0xf0efe8, r: 0.42, m: 0 }, BUFF: Finish = { c: 0xc58a35, r: 0.5, m: 0 }, IRON: Finish = { c: 0x24272a, r: 0.55, m: 0.3 }, TEAKWOOD: Finish = { c: 0x7d4a22, r: 0.55, m: 0 }, BRASS: Finish = { c: 0xcda54b, r: 0.25, m: 1 }, PALE: Finish = { c: 0xb9bdb8, r: 0.7, m: 0 }, CANVAS: Finish = { c: 0xa7a89f, r: 0.95, m: 0 }, GLASS: Finish = { c: 0x0d1318, r: 0.08, m: 0 };

/** Breaks of the raised decks: poop aft of the first, forecastle forward of the second. */
export const BREAK = { poop: -12.5, fore: 25 };

export class BarqueShape extends HullShape {
  /** Top of the bulwark: a long spring from a high bow down to the waist and up again to the counter. */
  rail(x: number) { const t = x / 40.5; return 4.95 + (t > 0 ? 2.75 * Math.pow(t, 2.1) : 1.35 * Math.pow(-t, 2)); }
  override sheer(s: number) { return this.rail(this.x(s)); }
  /** Deck one stands on. */
  deck(x: number, z = 0) { return this.rail(x) - (x > BREAK.fore || x < BREAK.poop ? 0.06 : 1.16) + 0.1 * (1 - Math.min(1, Math.abs(z) / 6) ** 2); }
  /** Clipper stem: raked and hollow above the water, upright below. */
  stem(y: number) { return y > 0 ? 34.7 + 5.7 * Math.pow(Math.min(1.1, y / 7.7), 1.5) : 34.7 - 0.24 * Math.pow(-y, 1.6); }
  /** Counter: runs out over the rudder, then turns up into the rounded stern. */
  stern(y: number) { return y > 0.25 ? -35.6 - 4.9 * Math.pow(smooth(-1.9, 4.4, y) * 1.33 - 0.33, 0.8) : -35.6 + 1.7 * Math.sqrt(Math.min(1, (0.25 - y) / 5)); }
  /** Half breadth at a height, u = 0 stern .. 1 stem along that waterline. */
  breadth(u: number, y: number) {
    const a = clamp(y / 6.5, 0, 1), b = clamp(-y / 5, 0, 1), side = 6 * (y > -1.3 ? 1 : Math.pow(Math.max(0, 1 - Math.pow((-1.3 - y) / 3.72, 2.6)), 0.5));
    const u0 = lerp(0.6, 0.7, a) - 0.1 * b, u1 = lerp(0.42, 0.26, a) + 0.12 * b, f = Math.max(0, (u - u0) / (1 - u0)), r = Math.max(0, (u1 - u) / u1);
    return side * Math.pow(Math.max(0, 1 - Math.pow(f, lerp(1.7, 2.5, a) - 0.25 * b)), lerp(1.02, 0.74, a) + 0.4 * b) * Math.pow(Math.max(0, 1 - Math.pow(r, lerp(1.7, 2.5, a) - 0.4 * b)), lerp(1, 0.52, a) + 0.5 * b);
  }
  at(x: number, y: number) { const a = this.stern(y), b = this.stem(y); return x <= a || x >= b ? 0 : this.breadth((x - a) / (b - a), y); }
  override half(s: number) { const x = this.x(s); return Math.max(0.05, this.at(x, this.rail(x))); }
}

/** Skin from keel to rail: uv.x is the height above the main or raised deck edge line, measured down from the rail. */
export function skin(sh: BarqueShape): THREE.BufferGeometry {
  const NX = quality.high ? 96 : 60, ys = quality.high ? [-1, -0.8, -0.55, -0.3, -0.12, 0, 0.05, 0.1, 0.16, 0.23, 0.31, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1] : [-1, -0.6, -0.3, -0.1, 0, 0.1, 0.22, 0.36, 0.52, 0.68, 0.84, 1], pos: number[] = [], uv: number[] = [], idx: number[] = [], n = ys.length;
  for (const sd of [-1, 1]) for (let i = 0; i <= NX; i++) {
    const t = i / NX, u = 0.5 - 0.5 * Math.cos(Math.PI * lerp(t, 0.5 - 0.5 * Math.cos(Math.PI * t), 0.25));
    let x = lerp(-39, 40, u); for (const k of ys) { let y = 0; for (let q = 0; q < 4; q++) { y = k < 0 ? k * 5 : k * sh.rail(x); x = lerp(sh.stern(y), sh.stem(y), u); } pos.push(x, y, sd * sh.breadth(u, y)); uv.push(sh.rail(x) - y, u); }
  }
  for (let q = 0; q < 2; q++) for (let i = 0; i < NX; i++) for (let j = 0; j < n - 1; j++) { const a = (q * (NX + 1) + i) * n + j, b = a + n; idx.push(...(q ? [a, b, a + 1, b, b + 1, a + 1] : [a, a + 1, b, b, a + 1, b + 1])); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  // Both sides meet in a smooth curve at stem and stern.
  const N = g.attributes.normal; for (let i = 0; i < N.count; i++) if (Math.abs(pos[i * 3 + 2]) < 1e-4) { const l = Math.hypot(N.getX(i), N.getY(i)) || 1; N.setXYZ(i, N.getX(i) / l, N.getY(i) / l, 0); }
  return g;
}

/** White steel: lapped strakes and welded butts, a gilt moulding, a boot line, and red lead below. */
export function hullMaterial(hull: string, accent: string): THREE.MeshStandardMaterial {
  const m = quality.high ? new THREE.MeshPhysicalMaterial({ color: hull, roughness: 0.36, clearcoat: 0.45, clearcoatRoughness: 0.2, side: THREE.DoubleSide, shadowSide: THREE.BackSide }) : new THREE.MeshStandardMaterial({ color: hull, roughness: 0.4, side: THREE.DoubleSide, shadowSide: THREE.BackSide }), c = new THREE.Color(accent);
  m.onBeforeCompile = (s) => {
    s.uniforms.uLine = { value: c };
    s.vertexShader = 'varying vec3 vBp; varying vec2 vHu;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBp = position; vHu = uv;');
    s.fragmentShader = `varying vec3 vBp; varying vec2 vHu; uniform vec3 uLine; vec2 hN; float hR; float hh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      float hn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hh(i), hh(i + vec2(1, 0)), f.x), mix(hh(i + vec2(0, 1)), hh(i + vec2(1, 1)), f.x), f.y); }
      float band(float v, float a, float b){ float w = fwidth(v) + 1e-4; return smoothstep(a - w, a + w, v) * (1.0 - smoothstep(b - w, b + w, v)); }
` + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      { float y = vBp.y, x = vBp.x, d = vHu.x, px = fwidth(y) + fwidth(x); hN = vec2(0.0); hR = 1.0;
        float strake = (d - 1.36) / 1.18, row = floor(strake), f = fract(strake), but = x / 7.4 + 0.37 * mod(row, 3.0), g = fract(but), fine = 1.0 - smoothstep(0.03, 0.14, px);
        float lap = band(f, 0.0, 0.035) + band(g, 0.0, 0.006); diffuseColor.rgb *= 1.0 - 0.16 * lap * mix(0.3, 1.0, fine);
        // Plates are pulled in a little between the frames, and never quite even.
        hN.x = sin(x * 9.6) * 0.010 * smoothstep(0.05, 0.4, f) * smoothstep(1.0, 0.7, f) + (hn(vec2(x * 0.7, row * 3.1)) - 0.5) * 0.035; hN.y = (f - 0.5) * 0.018 + (hn(vec2(x * 0.45 + 9.0, d * 0.8)) - 0.5) * 0.03; hN *= 1.0 - smoothstep(0.2, 0.7, px);
        float run = hn(vec2(x * 5.0, 1.0)) * hn(vec2(x * 1.3, 4.0)); diffuseColor.rgb *= mix(vec3(1.0), vec3(0.87, 0.80, 0.68), smoothstep(0.34, 0.75, run) * smoothstep(1.3, 2.0, d) * smoothstep(0.2, 2.6, y) * 0.55); diffuseColor.rgb *= mix(vec3(0.80, 0.82, 0.76), vec3(1.0), smoothstep(0.45, 1.5, y + 0.4 * hn(vec2(x * 1.1, 2.0))));
        // Freeing ports in the bulwark of the waist.
        float in0 = step(${(BREAK.poop + 1.5).toFixed(1)}, x) * step(x, ${(BREAK.fore - 1.5).toFixed(1)}), fp = fract((x + 1.0) / 5.4); if (in0 * band(fp, 0.06, 0.25) * band(d, 0.80, 1.12) > 0.5) { diffuseColor.rgb *= 0.12; } else if (in0 * band(fp, 0.045, 0.265) * band(d, 0.74, 1.18) > 0.5) diffuseColor.rgb *= 0.82;
        float gilt = band(d, 1.20, 1.31) + band(d, 0.0, 0.07); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.36, 0.045), clamp(gilt, 0.0, 1.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, uLine, band(y, 0.42, 0.62)); float low = 1.0 - smoothstep(0.42 - px, 0.42 + px, y); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.035, 0.022) * (0.75 + 0.4 * hn(vec2(x * 2.0, y * 5.0))), low); hR = 1.0 + low * 0.6; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = min(1.0, roughnessFactor * hR);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + (viewMatrix * vec4(hN.x, hN.y, 0.0, 0.0)).xyz);')
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('vDirectionalShadowCoord[ i ]', '(vDirectionalShadowCoord[ i ] + vec4(0.0, 0.0, -0.0006 / max(0.06, abs(dot(normalize(vNormal), directionalLight.direction))), 0.0))'));
  };
  m.customProgramCacheKey = () => 'barquehull'; return m;
}

/** Laid decks, one level per stretch, with the bulkheads at the breaks. */
export function decks(sh: BarqueShape): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [], M = 8;
  for (const [x0, x1, n] of [[-40.35, BREAK.poop, 22], [BREAK.poop, BREAK.fore, 26], [BREAK.fore, 40.2, 20]] as const) {
    const base = pos.length / 3, e = 1e-3;
    for (let i = 0; i <= n; i++) { const x = lerp(x0 + e, x1 - e, i / n), b = Math.max(0.02, sh.at(x, sh.rail(x) - (x > BREAK.poop && x < BREAK.fore ? 1.16 : 0.06)) - 0.05); for (let j = 0; j <= M; j++) { const z = (j / M * 2 - 1) * b; pos.push(x, sh.deck(x, z), z); } }
    for (let i = 0; i < n; i++) for (let j = 0; j < M; j++) { const a = base + i * (M + 1) + j, b = a + M + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

const teak = { map: { value: null as THREE.Texture | null }, on: { value: 0 } };
let deckMat: THREE.MeshStandardMaterial | null = null;
/** Scrubbed teak planks with pitched seams. */
export function teakDeck(): THREE.MeshStandardMaterial {
  if (deckMat) return deckMat;
  void loadTexture(`nature/teak${quality.high ? '' : '-s'}.webp`, { srgb: true, repeat: true }).then((t) => { teak.map.value = t; teak.on.value = 1; }).catch((e: unknown) => console.warn('Teak could not be loaded', e));
  const m = deckMat = new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTeak = teak.map; s.uniforms.uTeakOn = teak.on; s.vertexShader = 'varying vec3 vBp;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBp = position;');
    s.fragmentShader = `varying vec3 vBp; uniform sampler2D uTeak; uniform float uTeakOn; float dh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
` + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      { float w = 0.13, a = vBp.z / w, i = floor(a), f = fract(a), fw = fwidth(a), e = min(f, 1.0 - f), but = vBp.x / 6.5 + dh(vec2(i, 5.0)); vec3 wood = mix(vec3(0.42, 0.29, 0.17), textureGrad(uTeak, vec2(vBp.x * 0.3 + dh(vec2(i, 1.0)), (f + i * 7.31) * 0.09), vec2(dFdx(vBp.x), dFdy(vBp.x)) * 0.3, vec2(fw) * 0.09).rgb, uTeakOn);
        wood *= 0.84 + 0.3 * dh(vec2(i, floor(but))); wood = mix(wood, vec3(dot(wood, vec3(0.33))) * vec3(1.25, 1.08, 0.86), 0.55) * 1.35; float cl = smoothstep(0.045 + fw * 0.7, 0.045 - fw * 0.3, e) * smoothstep(0.9, 0.3, fw) + 0.09 * smoothstep(0.3, 0.9, fw), en = fract(but), bw = fwidth(but); cl = max(cl, (1.0 - smoothstep(0.0, bw + 0.0015, en)) * smoothstep(0.9, 0.3, fw)); diffuseColor.rgb = mix(wood, vec3(0.03), cl * 0.85); }`);
  };
  m.customProgramCacheKey = () => 'barquedeck'; return m;
}

const Yv = V(0, 1, 0);
/** Box between two corners. */
const crate = (H: Hardware, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, f: Finish) => H.put(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), f);
/** Slab with rounded corners in plan. */
function slab(x0: number, x1: number, w: number, y0: number, y1: number, r: number) {
  const s = new THREE.Shape(), h = w / 2; s.moveTo(x0 + r, -h); s.lineTo(x1 - r, -h); s.quadraticCurveTo(x1, -h, x1, -h + r); s.lineTo(x1, h - r); s.quadraticCurveTo(x1, h, x1 - r, h); s.lineTo(x0 + r, h); s.quadraticCurveTo(x0, h, x0, h - r); s.lineTo(x0, -h + r); s.quadraticCurveTo(x0, -h, x0 + r, -h);
  return new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false, curveSegments: 5 }).rotateX(Math.PI / 2).translate(0, y1, 0);
}

export interface Fittings { gear: THREE.BufferGeometry; lights: THREE.BufferGeometry }
/** Everything bolted to the hull. `lights` are the port glasses that glow at night. */
export function fittings(sh: BarqueShape): Fittings {
  const H = new Hardware((x, z) => sh.deck(x, z)), hi = quality.high, seg = hi ? 12 : 7, lit: number[] = [], litN: number[] = [], rnd = mulberry(5);
  const pane = (c: THREE.Vector3, n: THREE.Vector3, r: number) => { const a = new THREE.Vector3().crossVectors(Yv, n).normalize(), b = new THREE.Vector3().crossVectors(n, a), k = hi ? 10 : 6; for (let i = 0; i < k; i++) for (const q of [-1, i, i + 1]) { const t = (q / k) * Math.PI * 2, o = q < 0 ? 0 : r; lit.push(c.x + (a.x * Math.cos(t) + b.x * Math.sin(t)) * o, c.y + (a.y * Math.cos(t) + b.y * Math.sin(t)) * o, c.z + (a.z * Math.cos(t) + b.z * Math.sin(t)) * o); litN.push(n.x, n.y, n.z); } };
  const port = (c: THREE.Vector3, n: THREE.Vector3, r: number, f: Finish) => { const M = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(Yv, n).normalize(), new THREE.Vector3().crossVectors(n, new THREE.Vector3().crossVectors(Yv, n)).normalize(), n).setPosition(c); H.put(new THREE.TorusGeometry(r * 1.08, r * 0.17, hi ? 6 : 4, hi ? 16 : 9), f, M); H.put(new THREE.CircleGeometry(r, hi ? 14 : 8).translate(0, 0, 0.004), GLASS, M); pane(c.clone().addScaledVector(n, 0.012), n, r * 0.94); };
  /** Point on the shell and the way out of it. */
  const shell = (x: number, y: number, sd: number): [THREE.Vector3, THREE.Vector3] => { const e = 0.15, z = sh.at(x, y), dx = (sh.at(x + e, y) - sh.at(x - e, y)) / (2 * e), dy = (sh.at(x, y + e) - sh.at(x, y - e)) / (2 * e), n = V(-dx, -dy, 1).normalize(); return [V(x, y, z * sd), V(n.x, n.y, n.z * sd)]; };

  for (const sd of [-1, 1]) {
    // --- two rows of ports, the upper one only under the raised decks
    for (let x = -31; x < 31; x += x > -11 && x < 23 ? 3.05 : 2.35) { const [c, n] = shell(x, 2.05 + 0.18 * (sh.rail(x) - 4.95), sd); port(c.addScaledVector(n, 0.02), n, 0.2, WHITE); }
    for (const [a, b] of [[-37, -13.5], [26.2, 34]]) for (let x = a; x < b; x += 2.1) { const [c, n] = shell(x, sh.rail(x) - 1.95, sd); port(c.addScaledVector(n, 0.02), n, 0.19, BRASS); }
    // --- inside of the bulwark with its stays, and the rail on top
    const N = hi ? 70 : 40; for (let i = 0; i < N; i++) {
      const x0 = lerp(-40.3, 40.2, i / N), x1 = lerp(-40.3, 40.2, (i + 1) / N), y0 = sh.rail(x0), y1 = sh.rail(x1), a = sh.at(x0, y0) * sd, b = sh.at(x1, y1) * sd;
      const q = (w: number, h0: number, h1: number, o: number, f: Finish) => { const g = new THREE.BufferGeometry(), P = [x0, y0 + h1, a + o * sd, x1, y1 + h1, b + o * sd, x0, y0 + h1, a + (o - w) * sd, x1, y1 + h1, b + (o - w) * sd, x0, y0 + h0, a + o * sd, x1, y1 + h0, b + o * sd, x0, y0 + h0, a + (o - w) * sd, x1, y1 + h0, b + (o - w) * sd]; g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(sd > 0 ? [0, 1, 2, 2, 1, 3, 0, 4, 1, 1, 4, 5, 2, 3, 6, 6, 3, 7] : [0, 2, 1, 2, 3, 1, 0, 1, 4, 1, 5, 4, 2, 6, 3, 6, 7, 3]); const flat = g.toNonIndexed(); flat.computeVertexNormals(); H.put(flat, f); };
      q(0.3, 0, 0.09, 0.08, TEAKWOOD); if (x0 > BREAK.poop - 1 && x1 < BREAK.fore + 1) q(0.02, -1.14, 0, -0.1, WHITE);
    }
    if (hi) for (let x = BREAK.poop + 1; x < BREAK.fore; x += 1.8) { const y = sh.rail(x), z = sh.at(x, y) - 0.12; H.rod(V(x, y - 0.1, z * sd), V(x, y - 1.12, (z - 0.42) * sd), 0.03, WHITE, 0.03, 5); }
    // --- open rails on poop and forecastle
    for (const [a, b] of [[-40, BREAK.poop - 0.1], [BREAK.fore + 0.1, 38.6]]) {
      const n = Math.round((b - a) / 1.75); let p: THREE.Vector3 | null = null; for (let i = 0; i <= n; i++) { const x = lerp(a, b, i / n), y = sh.rail(x) + 0.09, z = Math.max(0.05, sh.at(x, sh.rail(x)) - 0.1) * sd, t = V(x, y + 1, z); H.rod(V(x, y, z), t, 0.026, WHITE, 0.022, 5); if (p) { H.rod(p, t, 0.03, TEAKWOOD, 0.03, 5); for (const h of [0.35, 0.68]) H.rod(V(p.x, p.y - h, p.z), V(x, t.y - h, z), 0.012, WHITE, 0.012, 4); } p = t; }
    }
    // --- hawse, stockless anchor and cathead
    { const [c, n] = shell(34.4, 4.6, sd), M = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(Yv, n).normalize(), new THREE.Vector3().crossVectors(n, new THREE.Vector3().crossVectors(Yv, n)).normalize(), n).setPosition(c);
      H.put(new THREE.TorusGeometry(0.33, 0.07, 7, 16), IRON, M); H.put(new THREE.CircleGeometry(0.32, 12).translate(0, 0, 0.03), IRON, M); H.box(0.24, 1.25, 0.2, IRON, M, 0, -0.45, 0.14); H.box(1.15, 0.36, 0.34, IRON, M, 0, -1.1, 0.18); for (const q of [-1, 1]) H.put(new THREE.CylinderGeometry(0.05, 0.27, 1.05, 4).rotateY(Math.PI / 4).scale(1, 1, 0.5).rotateZ(q * 0.08).translate(q * 0.5, -0.5, 0.2), IRON, M); }
    { const y = sh.deck(33) + 0.35, z = sh.at(33, sh.rail(33)); H.rod(V(32.4, y, (z - 1.3) * sd), V(33.2, y + 0.15, (z + 0.75) * sd), 0.14, WHITE, 0.12, 6); }
    // --- gilded scrolls under the bowsprit and round the counter
    const curl = (path: [number, number][], r: number) => { const p = path.map(([x, y]) => { const [c, n] = shell(x, y, sd); return c.addScaledVector(n, 0.03); }), c = new THREE.CatmullRomCurve3(p); H.put(new THREE.TubeGeometry(c, p.length * (hi ? 3 : 1), r, hi ? 5 : 3), GILT); };
    const spiral = (cx: number, cy: number, R: number, dir: number, a0: number, turns = 1.6, k = 1.25): [number, number][] => Array.from({ length: hi ? 22 : 12 }, (_, i) => { const t = i / (hi ? 21 : 11), a = a0 + dir * t * turns * Math.PI * 2, q = R * (1 - 0.86 * t); return [cx + Math.cos(a) * q * k, cy + Math.sin(a) * q]; });
    { const by = (x: number) => sh.rail(x) - 0.75; for (let i = 0; i < 5; i++) { const x = 37.6 - i * 1.75, R = 0.46 - i * 0.055, d = i % 2 ? 1 : -1; curl(spiral(x, by(x) - 0.12 * d, R, d, d > 0 ? Math.PI : Math.PI * 0.9), 0.05 - i * 0.004); if (i < 4) curl([[x - 0.5, by(x) - 0.34 * d], [x - 1.0, by(x - 1) - 0.1 * d], [x - 1.45, by(x - 1.45) + 0.28 * d]], 0.04); }
      curl([[38.5, by(38.5) - 0.1], [36, by(36) - 0.56], [33, by(33) - 0.5], [29.4, by(29.4) - 0.02], [27.5, by(27.5) + 0.02]], 0.045); }
    { for (let i = 0; i < 4; i++) { const x = -38.2 + i * 1.5, d = i % 2 ? 1 : -1; curl(spiral(x, sh.rail(x) - 1.0, 0.36 - i * 0.05, d, d > 0 ? 0 : Math.PI, 1.5), 0.042); } }
  }
  // --- billet head: a gilt scroll that grows out of the stem, with a leaf on either side
  { const p = [3.6, 4.5, 5.4, 6.2].map((y) => V(sh.stem(y) + 0.05, y, 0)); for (let i = 0; i <= 22; i++) { const t = i / 22, a = -1.0 + t * 7, q = 0.46 * (1 - 0.85 * t); p.push(V(40.35 + Math.cos(a) * q, 6.95 + Math.sin(a) * q, 0)); } H.put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), hi ? 60 : 30, 0.13, hi ? 7 : 5), GILT);
    for (const z of [-1, 1]) { const q = [3.2, 4.2, 5.2, 6].map((y) => V(sh.stem(y) - 0.28, y, z * (sh.at(sh.stem(y) - 0.28, y) + 0.03))); q.push(V(39.7, 6.75, z * 0.17), V(40.3, 7.05, z * 0.1)); H.put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(q), 16, 0.06, 5), GILT); } }

  // --- bulkheads at the breaks, with doors and ladders
  for (const [x, up] of [[BREAK.poop, -1], [BREAK.fore, 1]] as const) {
    const y0 = sh.rail(x) - 1.14, y1 = sh.rail(x) + 0.02, w = sh.at(x, y1) - 0.05; crate(H, x - 0.04, x + 0.04, y0, y1, -w, w, WHITE); crate(H, x - 0.12, x + 0.12, y1, y1 + 0.1, -w, w, TEAKWOOD);
    for (const z of [-3.6, 3.6]) { for (let i = 0; i < 4; i++) crate(H, x - up * (1.15 - i * 0.27) - 0.14, x - up * (1.15 - i * 0.27) + 0.14, y0 + 0.2 + i * 0.27, y0 + 0.25 + i * 0.27, z - 0.45, z + 0.45, TEAKWOOD); for (const q of [-0.48, 0.48]) { H.rod(V(x - up * 1.3, y0 + 0.05, z + q), V(x, y1, z + q), 0.04, WHITE, 0.04, 5); H.rod(V(x - up * 1.35, y0 + 1, z + q), V(x, y1 + 1, z + q), 0.02, BRASS, 0.02, 5); } }
    const n = Math.round(w * 2 / 1.6); for (let i = 0; i <= n; i++) { const z = lerp(-w + 0.2, w - 0.2, i / n); if (Math.abs(Math.abs(z) - 3.6) < 0.4) continue; H.rod(V(x, y1 + 0.1, z), V(x, y1 + 1.05, z), 0.024, WHITE, 0.022, 5); }
    for (const [a, b] of [[-w + 0.2, -4.1], [-3.1, 3.1], [4.1, w - 0.2]]) for (const h of [1.05, 0.7, 0.38]) H.rod(V(x, y1 + h, a), V(x, y1 + h, b), h > 1 ? 0.03 : 0.012, h > 1 ? TEAKWOOD : WHITE, undefined, 4);
  }

  /** Steel deckhouse: teak doors and ports, flat roof that overhangs. */
  const house = (x0: number, x1: number, w: number, h: number, o: { roof?: Finish; wall?: Finish; doors?: number[]; ports?: number; rail?: boolean; windows?: boolean } = {}) => {
    const y = Math.min(sh.deck(x0), sh.deck(x1)) - 0.05, t = y + h; H.put(slab(x0, x1, w, y, t, 0.45), o.wall ?? WHITE); H.put(slab(x0 - 0.3, x1 + 0.3, w + 0.55, t, t + 0.12, 0.6), o.roof ?? PALE); H.put(slab(x0 - 0.02, x1 + 0.02, w + 0.04, y, y + 0.28, 0.45), TEAKWOOD);
    for (const sd of [-1, 1]) {
      for (const d of o.doors ?? []) { crate(H, d - 0.42, d + 0.42, y + 0.25, y + 2.05, sd > 0 ? w / 2 - 0.02 : -w / 2 - 0.05, sd > 0 ? w / 2 + 0.05 : -w / 2 + 0.02, TEAKWOOD); H.put(new THREE.SphereGeometry(0.04, 6, 5).translate(d + 0.32, y + 1.1, sd * (w / 2 + 0.08)), BRASS); }
      const n = o.ports ?? 0; for (let i = 0; i < n; i++) { const x = lerp(x0 + 0.9, x1 - 0.9, (i + 0.5) / n); if (o.doors?.some((d) => Math.abs(d - x) < 0.75)) continue; if (o.windows) { crate(H, x - 0.42, x + 0.42, y + 1.18, y + 1.98, sd * (w / 2 + 0.005) - 0.03, sd * (w / 2 + 0.005) + 0.03, TEAKWOOD); crate(H, x - 0.35, x + 0.35, y + 1.25, y + 1.91, sd * (w / 2 + 0.02) - 0.03, sd * (w / 2 + 0.02) + 0.03, GLASS); pane(V(x, y + 1.58, sd * (w / 2 + 0.056)), V(0, 0, sd), 0.32); } else port(V(x, y + 1.5, sd * (w / 2 + 0.01)), V(0, 0, sd), 0.19, BRASS); }
    }
    if (o.rail) for (const sd of [-1, 1]) { const n = Math.round((x1 - x0) / 1.6); for (let i = 0; i <= n; i++) H.rod(V(lerp(x0, x1, i / n), t + 0.12, sd * (w / 2 + 0.15)), V(lerp(x0, x1, i / n), t + 1.05, sd * (w / 2 + 0.15)), 0.022, WHITE, 0.022, 5); for (const q of [1.05, 0.6]) H.rod(V(x0, t + q, sd * (w / 2 + 0.15)), V(x1, t + q, sd * (w / 2 + 0.15)), 0.02, WHITE, undefined, 4); }
    return t + 0.12;
  };
  const vent = (x: number, z: number, y: number, k: number, yaw: number) => { H.rod(V(x, y, z), V(x, y + 1.25 * k, z), 0.17 * k, BUFF, 0.16 * k, seg); const d = V(Math.cos(yaw), 0, Math.sin(yaw)); H.put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(x, y + 1.2 * k, z), V(x, y + 1.5 * k, z), V(x + d.x * 0.18 * k, y + 1.68 * k, z + d.z * 0.18 * k), V(x + d.x * 0.42 * k, y + 1.7 * k, z + d.z * 0.42 * k)]), 6, 0.21 * k, seg), BUFF); H.put(new THREE.CircleGeometry(0.33 * k, seg).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), d)).translate(x + d.x * 0.46 * k, y + 1.7 * k, z + d.z * 0.46 * k), { c: 0x9c2f22, r: 0.7, m: 0 }); H.put(new THREE.TorusGeometry(0.31 * k, 0.05 * k, 5, seg + 4).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), d)).translate(x + d.x * 0.46 * k, y + 1.7 * k, z + d.z * 0.46 * k), BUFF); };
  const capstan = (x: number, z = 0) => { const y = sh.deck(x, z), n = hi ? 16 : 9; H.put(new THREE.LatheGeometry([[0.62, 0], [0.62, 0.12], [0.42, 0.2], [0.3, 0.5], [0.33, 0.8], [0.5, 0.95], [0.5, 1.12], [0.3, 1.2], [0, 1.22]].map(([a, b]) => new THREE.Vector2(a, b)), n).translate(x, y, z), WHITE); H.put(new THREE.CylinderGeometry(0.51, 0.51, 0.1, n).translate(x, y + 1.04, z), BRASS); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; H.box(0.09, 0.5, 0.09, WHITE, new THREE.Matrix4(), x + Math.cos(a) * 0.37, y + 0.5, z + Math.sin(a) * 0.37); } };
  const bitts = (x: number, z: number) => { const y = sh.deck(x, z); crate(H, x - 0.55, x + 0.55, y, y + 0.1, z - 0.25, z + 0.25, IRON); for (const q of [-0.3, 0.3]) { H.rod(V(x + q, y, z), V(x + q, y + 0.6, z), 0.14, IRON, 0.14, seg); H.rod(V(x + q, y + 0.6, z), V(x + q, y + 0.68, z), 0.18, IRON, 0.18, seg); } };
  const skylight = (x0: number, x1: number, w: number) => { const y = sh.deck((x0 + x1) / 2); crate(H, x0, x1, y, y + 0.55, -w / 2, w / 2, TEAKWOOD); for (const sd of [-1, 1]) { const M = new THREE.Matrix4().makeRotationX(sd * 0.62).setPosition((x0 + x1) / 2, y + 0.72, sd * w * 0.24); H.box(x1 - x0, 0.06, w * 0.62, TEAKWOOD, M); const n = Math.round((x1 - x0) / 0.8); for (let i = 0; i < n; i++) H.box((x1 - x0) / n - 0.16, 0.02, w * 0.48, GLASS, M, lerp(x0, x1, (i + 0.5) / n) - (x0 + x1) / 2, 0.036, 0); } };
  const hatch = (x0: number, x1: number, w: number) => { const y = sh.deck((x0 + x1) / 2) - 0.04; H.put(slab(x0, x1, w, y, y + 0.62, 0.2), WHITE); H.put(slab(x0 - 0.05, x1 + 0.05, w + 0.1, y + 0.62, y + 0.74, 0.22), CANVAS); };

  // --- forecastle
  { const y = sh.deck(33.2); crate(H, 32.2, 34.1, y, y + 0.25, -1.9, 1.9, IRON); for (const sd of [-1, 1]) { H.put(new THREE.CylinderGeometry(0.55, 0.55, 0.35, hi ? 18 : 10).rotateX(Math.PI / 2).translate(33.2, y + 0.75, sd * 0.75), IRON); H.put(new THREE.CylinderGeometry(0.32, 0.4, 0.7, 12).rotateX(Math.PI / 2).translate(33.2, y + 0.75, sd * 1.65), IRON); H.rod(V(33.6, y + 0.5, sd * 0.75), V(36.2, sh.deck(36.2) + 0.12, sd * 0.95), 0.08, IRON, 0.08, 6); } crate(H, 32.6, 33.8, y + 0.2, y + 1.25, -0.4, 0.4, WHITE); }
  capstan(29.6); for (const sd of [-1, 1]) { bitts(36.2, sd * 1.5); bitts(27.4, sd * 4.2); vent(27.0, sd * 1.9, sh.deck(27), 0.95, 0.2 * sd); }
  // Ship's bell under its little belfry.
  { const y = sh.deck(25.6); for (const z of [-0.35, 0.35]) H.rod(V(25.6, y, z), V(25.6, y + 1.7, z), 0.05, TEAKWOOD); H.rod(V(25.6, y + 1.72, -0.45), V(25.6, y + 1.72, 0.45), 0.06, TEAKWOOD); H.put(new THREE.LatheGeometry([[0.24, 0], [0.18, 0.1], [0.14, 0.3], [0.08, 0.4], [0, 0.42]].map(([a, b]) => new THREE.Vector2(a, b)), 12).translate(25.6, y + 1.22, 0), BRASS); }
  // --- waist
  hatch(20.9, 23.6, 2.6); const f = house(9.2, 17.2, 5, 2.15, { doors: [10.6, 15.8], ports: 7, rail: true }); hatch(4.2, 7.6, 3); const g = house(-10.8, -4.4, 5.2, 2.15, { doors: [-5.8, -9.4], ports: 5 }); skylight(0.2, 2.8, 1.8); capstan(23.9 - 5.6, 3.4); capstan(23.9 - 5.6, -3.4); capstan(2.9, 3.6); capstan(2.9, -3.6);
  for (const [x, z, y] of [[10, 1.6, f], [16.4, -1.6, f], [-5, 1.8, g], [-10.2, -1.8, g]] as const) vent(x, z, y, 0.8, z > 0 ? 0.6 : -0.6);
  crate(H, 11.5, 14.6, f, f + 0.7, -1.1, 1.1, TEAKWOOD); H.put(slab(11.3, 14.8, 2.4, f + 0.7, f + 0.78, 0.2), CANVAS);
  // --- poop: chart house, skylight, wheel box, compass, mooring gear
  const c = house(-27.6, -24.6, 3.6, 2.2, { doors: [-27], ports: 3, windows: true, wall: TEAKWOOD, roof: WHITE }); H.put(new THREE.SphereGeometry(0.34, 12, 8).translate(-26, c + 0.62, 0), WHITE); H.rod(V(-26, c, 0), V(-26, c + 0.4, 0), 0.1, WHITE);
  house(-20.6, -15.6, 4.4, 1.2, { ports: 0, roof: PALE }); skylight(-19.6, -16.6, 0.1);
  { const y = sh.deck(-29.4); H.rod(V(-29.4, y, 0), V(-29.4, y + 1.05, 0), 0.17, TEAKWOOD, 0.15, 10); H.put(new THREE.SphereGeometry(0.2, 12, 8).translate(-29.4, y + 1.15, 0), BRASS); for (const sd of [-1, 1]) H.put(new THREE.SphereGeometry(0.11, 10, 7).translate(-29.4, y + 0.95, sd * 0.32), sd < 0 ? { c: 0xa82020, r: 0.4, m: 0 } : { c: 0x1c7a3a, r: 0.4, m: 0 }); }
  { const y = sh.deck(-33); crate(H, -34.6, -32.6, y, y + 0.95, -0.7, 0.7, TEAKWOOD); H.put(slab(-34.7, -32.5, 1.5, y + 0.95, y + 1.02, 0.15), WHITE); } capstan(-36.6); for (const sd of [-1, 1]) { bitts(-37.6, sd * 2.6); bitts(-14.6, sd * 4.9); }
  { const y = sh.deck(-39.6); H.rod(V(-40.0, y, 0), V(-41.4, y + 5, 0), 0.06, WHITE, 0.035); H.put(new THREE.SphereGeometry(0.08, 8, 6).translate(-41.4, y + 5.05, 0), GILT); }
  // --- boats on their davits
  for (const sd of [-1, 1]) for (const x of [-17.2, -8.0]) {
    const y = sh.rail(x) + 1.75, z = sd * (sh.at(x, sh.rail(x)) - 0.1), L = 7.6, n = hi ? 14 : 8, k = hi ? 8 : 5, pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= n; i++) { const t = (i / n) * 2 - 1, w = 1.12 * Math.pow(Math.max(0, 1 - Math.abs(t) ** 2.4), 0.7), top = 0.35 * t * t, d = 0.95 * (1 - 0.25 * t ** 4); for (let j = 0; j <= k; j++) { const a = (j / k) * Math.PI; pos.push(x + (t * L) / 2, y + top - Math.sin(a) ** 0.8 * d, z - Math.cos(a) * w); } }
    for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) { const a = i * (k + 1) + j, b = a + k + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); H.put(g, WHITE);
    // Canvas cover over a ridge.
    const cp: number[] = [], ci: number[] = []; for (let i = 0; i <= n; i++) { const t = (i / n) * 2 - 1, w = 1.17 * Math.pow(Math.max(0, 1 - Math.abs(t) ** 2.4), 0.7), top = 0.35 * t * t; for (const [q, h] of [[-1, -0.1], [-0.98, 0.04], [0, 0.42], [0.98, 0.04], [1, -0.1]]) cp.push(x + (t * L) / 2, y + top + h * (Math.abs(q) < 0.5 ? 1 - 0.8 * t ** 4 : 1), z + q * w); } for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) { const a = i * 5 + j, b = a + 5; ci.push(a, a + 1, b, b, a + 1, b + 1); } const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3)); cg.setIndex(ci); cg.computeVertexNormals(); H.put(cg, CANVAS);
    for (const q of [-2.5, 2.5]) { const b = sh.rail(x + q), zz = z - sd * 0.75; H.put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(x + q, b - 0.4, zz), V(x + q, b + 2.2, zz), V(x + q, b + 3.05, zz + sd * 0.25), V(x + q, b + 3.2, z + sd * 0.1)]), hi ? 12 : 6, 0.1, 6), WHITE); H.rod(V(x + q, b + 3.15, z), V(x + q, y + 0.3, z), 0.03, CANVAS, 0.03, 4); }
  }
  // Life rafts in their drums, spare spar, pin rails with coils.
  for (const sd of [-1, 1]) { for (const x of [-37.4, 19.6, 21.2]) { const z = sd * (sh.at(x, sh.rail(x)) - 1.05), y = sh.deck(x) + 0.42; H.put(new THREE.CapsuleGeometry(0.34, 0.75, 4, seg).rotateZ(Math.PI / 2).translate(x, y, z), WHITE); crate(H, x - 0.5, x + 0.5, y - 0.45, y - 0.25, z - 0.3, z + 0.3, IRON); }
    for (const m of [19.6, -2.2, -22.2]) { const x0 = m - 5, x1 = m + 0.6, y = sh.rail((x0 + x1) / 2) - (m < -12 ? -0.75 : 0.22), z = (sh.at(m - 2, sh.rail(m)) - 0.32) * sd; crate(H, x0, x1, y - 0.04, y + 0.04, z - 0.09, z + 0.09, TEAKWOOD); for (let x = x0 + 0.25; x < x1; x += hi ? 0.38 : 0.76) { H.rod(V(x, y - 0.22, z), V(x, y + 0.2, z), 0.022, BRASS, 0.022, 4); const r = 0.11 + rnd() * 0.04; H.put(new THREE.TorusGeometry(r, 0.045, 4, hi ? 9 : 6).scale(0.8, 1.7, 1).translate(x, y - 0.2, z - sd * 0.1), { c: 0x8d6f42, r: 0.95, m: 0 }); } } }
  for (const m of [19.6, -2.2]) { const y = sh.deck(m), x = m - 1.6; for (const z of [-1.2, 1.2]) H.rod(V(x, y, z), V(x, y + 1.1, z), 0.09, TEAKWOOD, 0.09, 6); crate(H, x - 0.1, x + 0.1, y + 0.85, y + 0.97, -1.4, 1.4, TEAKWOOD); for (let z = -1.1; z <= 1.11; z += 0.36) H.put(new THREE.TorusGeometry(0.12, 0.045, 4, hi ? 9 : 6).rotateY(Math.PI / 2).scale(1, 1.7, 0.8).translate(x - 0.14, y + 0.7, z), { c: 0x8d6f42, r: 0.95, m: 0 }); }
  const lights = new THREE.BufferGeometry(); lights.setAttribute('position', new THREE.Float32BufferAttribute(lit, 3)); lights.setAttribute('normal', new THREE.Float32BufferAttribute(litN, 3));
  return { gear: H.build(), lights };
}

/** Three steering wheels on one shaft, turning about their own axis at the origin. */
export function wheels(): THREE.BufferGeometry {
  const H = new Hardware(), R = 1.02, n = quality.high ? 28 : 16; H.rod(V(-1.6, 0, 0), V(1.0, 0, 0), 0.09, BRASS);
  for (const x of [-1.25, -0.25, 0.75]) { H.put(new THREE.TorusGeometry(R * 0.78, 0.055, 6, n).rotateY(Math.PI / 2).translate(x, 0, 0), TEAKWOOD); H.put(new THREE.TorusGeometry(R * 0.78, 0.03, 4, n).rotateY(Math.PI / 2).translate(x + 0.05, 0, 0), BRASS); H.put(new THREE.CylinderGeometry(0.17, 0.17, 0.16, 12).rotateZ(Math.PI / 2).translate(x, 0, 0), BRASS); for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; H.rod(V(x, Math.cos(a) * 0.14, Math.sin(a) * 0.14), V(x, Math.cos(a) * R, Math.sin(a) * R), 0.028, TEAKWOOD, 0.022, 5); } }
  return H.build();
}
export const WHEEL = { x: -31.2, r: 1.02 };
