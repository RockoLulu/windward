import * as THREE from 'three';
import { patches } from '../sim/cover.ts';
import { AIRFIELDS, type RegionId } from '../sim/world.ts';
import { asset, quality } from './assets.ts';
import { FIELD_GLSL, fieldUniforms } from './airfields.ts';
import { FLY_GLSL, flyUniforms } from './landShade.ts';
import { hazed, type Atmosphere } from './sky.ts';

type RGB = [number, number, number];
/** Slots: 0 bare rock, 1 broken rock, 2 beach, 3 turf, 4 soil or woodland floor, 5 canopy, 6 snow or whatever else lies on top. */
export interface GroundLook { layers: string[]; tint: RGB[]; /** Average colours until the pictures are there, 0-255. */ flat: RGB[]; /** Metres one picture covers. */ size: number[] }
const FLAT: Record<string, RGB> = { granite: [150, 144, 138], crag: [90, 88, 72], sand: [205, 188, 155], turf: [100, 112, 62], floor: [78, 78, 50], face: [118, 116, 114], strata: [118, 114, 110], lime: [170, 162, 150], coral: [125, 118, 106], dry: [160, 136, 96], stones: [140, 122, 96], moss: [74, 80, 42], snow: [226, 228, 230], canopy: [52, 66, 34] };
const look = (o: [string, RGB, number][]): GroundLook => ({ layers: o.map((k) => k[0]), tint: o.map((k) => k[1]), size: o.map((k) => k[2]), flat: o.map((k) => FLAT[k[0]]) });
const W: RGB = [1, 1, 1];
export const LOOK: Record<RegionId, GroundLook> = {
  sweden: look([['granite', W, 7], ['crag', W, 21], ['sand', W, 3.4], ['turf', W, 4.5], ['floor', W, 5.5]]),
  norway: look([['face', [0.72, 0.75, 0.8], 15], ['strata', [0.7, 0.72, 0.76], 34], ['sand', [0.55, 0.57, 0.6], 3.4], ['moss', [1.0, 0.92, 0.8], 19], ['turf', [0.85, 0.95, 0.75], 4.5], ['canopy', [0.42, 0.51, 0.47], 105], ['snow', [1.02, 1.03, 1.06], 30]]),
  denmark: look([['stones', [1.0, 0.86, 0.7], 6], ['lime', [1.5, 1.56, 1.66], 24], ['sand', [1.18, 1.14, 1.05], 3.4], ['turf', [0.95, 1.05, 0.85], 4.5], ['dry', [1.15, 1.08, 0.72], 4], ['canopy', [0.8, 0.95, 0.75], 90]]),
  schlei: look([['stones', [1.0, 0.86, 0.7], 6], ['stones', [1.0, 0.86, 0.7], 9], ['sand', [1.1, 1.06, 0.97], 3.4], ['turf', [0.95, 1.05, 0.85], 4.5], ['dry', [1.15, 1.08, 0.72], 4], ['canopy', [0.8, 0.95, 0.75], 90]]),
  caribbean: look([['face', [0.55, 0.47, 0.4], 13], ['coral', [0.62, 0.58, 0.52], 9], ['sand', [1.5, 1.52, 1.62], 3.4], ['turf', [0.95, 1.2, 0.75], 5], ['floor', [1, 1, 0.9], 5.5], ['canopy', [0.52, 0.74, 0.42], 100]]),
  mediterranean: look([['lime', [1.12, 1.1, 1.06], 17], ['lime', [1.0, 0.95, 0.88], 41], ['sand', [1.3, 1.24, 1.12], 3.4], ['dry', [0.7, 0.72, 0.62], 5], ['stones', [0.92, 0.86, 0.76], 5], ['canopy', [0.5, 0.56, 0.46], 58]]),
};

/** One picture per layer, colour above, normal and roughness below, gathered into two texture arrays. */
async function load(l: GroundLook): Promise<[THREE.DataArrayTexture, THREE.DataArrayTexture]> {
  const S = quality.high ? 1024 : 512, n = l.layers.length, col = new Uint8Array(S * S * 4 * n), nr = new Uint8Array(S * S * 4 * n), c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!; c.width = S; c.height = S * 2; g.imageSmoothingQuality = 'high';
  const imgs = new Map(await Promise.all([...new Set(l.layers)].map(async (k) => { const r = await fetch(asset(`nature/ground/${k}${quality.high ? '' : '-s'}.webp`)); if (!r.ok) throw new Error(`${k}: ${r.status}`); return [k, await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })] as const; })));
  // Read back a layer at a time, so a phone does not hold them all twice.
  for (const [i, k] of l.layers.entries()) { const o = l.layers.indexOf(k); if (o < i) { col.copyWithin(i * S * S * 4, o * S * S * 4, (o + 1) * S * S * 4); nr.copyWithin(i * S * S * 4, o * S * S * 4, (o + 1) * S * S * 4); continue; } const img = imgs.get(k)!; g.drawImage(img, 0, 0, S, S * 2); img.close(); col.set(g.getImageData(0, 0, S, S).data, i * S * S * 4); nr.set(g.getImageData(0, S, S, S).data, i * S * S * 4); }
  const mk = (d: Uint8Array, srgb: boolean) => { const t = new THREE.DataArrayTexture(d as Uint8Array<ArrayBuffer>, S, S, n); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = quality.aniso; t.needsUpdate = true; return t; };
  return [mk(col, true), mk(nr, false)];
}
/** Pictures of the region sailed last stay on the graphics card, so that another start there has them at once. */
interface Kept { key: string; tex: Promise<[THREE.DataArrayTexture, THREE.DataArrayTexture]>; users: number }
let kept: Kept | null = null;
/** Fetch and unpack a region's ground; called early (from the menu) it hides the wait. */
export function warmGround(region: RegionId): Kept {
  const key = `${region}|${quality.high}`; if (kept?.key === key) return kept;
  const k: Kept = { key, tex: load(LOOK[region]), users: 0 }, old = kept; kept = k; if (old && !old.users) free(old); k.tex.catch(() => { if (kept === k) kept = null; }); return k;
}
const free = (k: Kept) => void k.tex.then((t) => { for (const q of t) q.dispose(); }, () => {});
const flatLayers = (rgb: number[][], srgb: boolean) => { const d = new Uint8Array(rgb.length * 4); rgb.forEach((c, i) => d.set([...c, 255], i * 4)); const t = new THREE.DataArrayTexture(d, 1, 1, rgb.length); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true; return t; };

let patchTex: THREE.DataTexture | null = null;
export function patchTexture() {
  if (patchTex) return patchTex; const n = patches(), d = new Uint8Array(n.size * n.size); for (let i = 0; i < d.length; i++) d[i] = Math.round((n.data[i] * 0.5 + 0.5) * 255);
  const t = patchTex = new THREE.DataTexture(d, n.size, n.size, THREE.RedFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}

const vec = (c: RGB) => `vec3(${c.map((v) => v.toFixed(3)).join(', ')})`;
/** Fields: warped blocks cut in strips, each with its own crop. fr, fs: random numbers of the block and the strip; edge: metres to its border. */
const FIELDS = `vec2 fp = vWp.xz + 190.0 * vec2(pa, texture(uPatch, vWp.zx / 3100.0).r * 2.0 - 1.0), fq = vec2(fp.x * 0.94 + fp.y * 0.34, fp.y * 0.94 - fp.x * 0.34) / vec2(215.0, 330.0); fq.x += 0.5 * mod(floor(fq.y), 2.0); vec2 fi = floor(fq), ff = fract(fq); float fr = fract(sin(dot(fi, vec2(12.7, 78.2))) * 4371.5), fs = fract(fr * 17.3); if (fr > 0.5) { float s2 = step(0.5, ff.x); fs = fract(fs + s2 * 0.37); ff.x = fract(ff.x * 2.0); fq.x = ff.x; }
    vec2 ed = min(ff, 1.0 - ff) * vec2(fr > 0.5 ? 107.0 : 215.0, 330.0); float edge = min(ed.x, ed.y);`;
/** What the land grid's ground looks like, region by region. Fills c, T, rough and `soft` (1 where no rock shows) from slope, height and patches. Mirrored in cover.ts. */
const COVER: Record<RegionId, string> = {
  sweden: '',
  norway: `
    float wood = smoothstep(470.0, 260.0, y + 150.0 * pa) * smoothstep(1.7, 1.05, sl + 0.4 * pb + 0.25 * pc) * smoothstep(3.0, 9.0, y) * smoothstep(-0.55, -0.1, pb + 0.3 * pc);
    float snow = smoothstep(610.0, 790.0, y + 170.0 * pa + 60.0 * pc - 70.0 * G.z + 130.0 * wet) * smoothstep(1.35, 0.75, sl + 0.25 * pc), moss = smoothstep(1.3, 0.72, sl + 0.35 * pc + 0.2 * pb) * smoothstep(1.2, 3.5, y);
    float beach = smoothstep(2.4, 1.4, y) * smoothstep(0.3, 0.18, sl), farm = smoothstep(0.24, 0.12, sl) * smoothstep(2.0, 3.0, y) * smoothstep(70.0, 45.0, y);
    if (snow < 1.0) { rock(c, T, rough, hgt);
      // Water stains run down the walls; drier ledges are paler.
      float st = texture(uPatch, vec2((abs(G.x) > abs(G.z) ? vWp.z : vWp.x) / 170.0, y / 2600.0)).r; c *= mix(0.62, 1.16, smoothstep(0.3, 0.68, st)) * mix(vec3(1.0), vec3(0.86, 0.92, 0.8), smoothstep(500.0, 150.0, y)); c *= 1.0 - 0.35 * wet; }
    if (moss > 0.0) { cover(3.0, moss, 0.6, c, T, rough); }
    if (farm > 0.0) cover(4.0, farm, 0.4, c, T, rough);
    if (wood * (1.0 - farm) > 0.0) { float w0 = wood * (1.0 - farm); woods(smoothstep(0.32, 0.55, w0 + 0.25 * pc), mix(vec3(0.6, 0.7, 0.72), vec3(1.35, 1.3, 0.85), smoothstep(-0.05, 0.45, pd + 0.4 * pa + y * 0.0008) * 0.8), c, T, rough, ao); }
    if (beach > 0.0) cover(2.0, beach, 0.5, c, T, rough);
    if (snow > 0.0) { cover(6.0, smoothstep(0.35, 0.6, snow + 0.2 * (0.5 - hgt)), 0.35, c, T, rough); }
    soft = max(beach, max(moss, wood)) * (1.0 - smoothstep(0.7, 1.0, sl));`,
  denmark: `
    float shore = wet * 620.0, cliff = smoothstep(0.5, 0.72, sl + 0.1 * pc), chalk = smoothstep(2150.0, 2450.0, vWp.x) * smoothstep(300.0, 0.0, vWp.z);
    float beach = smoothstep(75.0, 45.0, shore + 14.0 * pc) * smoothstep(3.4, 2.2, y + 0.8 * pc) * (1.0 - cliff), dune = (1.0 - beach) * smoothstep(210.0, 150.0, shore + 60.0 * pb) * (1.0 - cliff);
    // Fields: warped blocks cut in strips, each with its own crop, tramlines and hedges between them.
    ${FIELDS}
    float hedge = smoothstep(4.5, 2.5, edge + 1.5 * pc) * step(0.28, fract(fr * 7.7)) * smoothstep(150.0, 230.0, shore);
    vec3 crop = fs < 0.3 ? vec3(0.86, 1.0, 0.62) : fs < 0.52 ? vec3(1.5, 1.28, 0.7) : fs < 0.66 ? vec3(1.3, 1.25, 0.6) : fs < 0.76 ? vec3(1.05, 0.7, 0.46) : fs < 0.9 ? vec3(0.62, 0.85, 0.5) : vec3(2.2, 1.95, 0.3);
    float tram = smoothstep(0.7, 0.2, abs(mod(ff.x * (fr > 0.5 ? 107.0 : 215.0), 21.0) - 10.5)) * smoothstep(900.0, 150.0, dd);
    if (cliff > 0.0) { if (chalk > 0.0) { rockLayer(1.0, 24.0, c, T, rough, hgt); float band = texture(uPatch, vec2((vWp.x + vWp.z) / 2400.0, (y + (vWp.x + vWp.z) * 0.03) / 34.0)).r; c = mix(vec3(dot(c, vec3(0.33))), c, 0.35) * vec3(1.0, 0.99, 0.94); c *= mix(0.74, 1.0, smoothstep(0.34, 0.42, band)); c *= 0.76; c = mix(c, c * vec3(0.62, 0.62, 0.42), smoothstep(0.1, 0.5, pb + 0.6 * pc) * 0.55); T *= 0.6; }
      vec3 c1 = c, T1 = T; float r1 = rough; if (chalk < 1.0) { rockLayer(0.0, 9.0, c, T, rough, hgt); c = mix(c, c1, chalk); T = mix(T, T1, chalk); rough = mix(rough, r1, chalk); } }
    if (cliff < 1.0) { float k = 1.0 - cliff, fld = (1.0 - dune) * (1.0 - beach); vec3 c1 = c, T1 = T; float r1 = rough;
      if (fld > 0.0) { flat2(fs < 0.52 && fs >= 0.3 || fs > 0.66 && fs < 0.76 ? 4.0 : 3.0, far, c, T, rough); c *= crop * (1.0 - 0.28 * tram); T *= 0.7; }
      if (dune > 0.0) { vec3 c2, T2; float r2; flat2(4.0, far, c2, T2, r2); vec3 g2, t2; flat2(3.0, far, g2, t2, r2); c2 = mix(c2 * vec3(0.95, 1.05, 0.85), g2 * vec3(1.15, 1.1, 0.8), smoothstep(-0.15, 0.35, pb + 0.5 * pc + 0.004 * (shore - 100.0))); vec3 sd; flat2(2.0, far, sd, t2, r2); c2 = mix(c2, sd, smoothstep(0.12, 0.42, pd + 0.25 * sl) * smoothstep(170.0, 60.0, shore)); c = mix(c, c2, dune / max(1e-3, dune + fld)); T = mix(T, T2, dune); }
      if (beach > 0.0) cover(2.0, beach, 0.5, c, T, rough);
      c = mix(c1, c, k); T = mix(T1, T, k); rough = mix(r1, rough, k); }
    float copse = smoothstep(0.42, 0.55, pb + 0.1 * pc) * smoothstep(3.0, 7.0, y) * smoothstep(160.0, 240.0, shore) * smoothstep(0.6, 0.4, sl); woods(max(copse, hedge * (1.0 - cliff)), vec3(0.95, 1.05, 0.85), c, T, rough, ao);
    soft = 1.0 - cliff;`,
  schlei: `
    // What grows where is read from the map: woods, streets and gardens, marsh, sand.
    vec2 mk = vWp.xz + 9.0 * vec2(pc, texture(uPatch, vWp.zx / 150.0).r * 2.0 - 1.0); mk = (mk + uLandH.xy) / (2.0 * uLandH.xy); mk.x = min(mk.x, 0.9999); vec4 K = texture2D(uMask, mk); float shore = wet * 620.0, cliff = smoothstep(0.5, 0.75, sl + 0.1 * pc);
    float rim = smoothstep(13.0, 6.0, shore + 6.0 * pb + 3.0 * pc), beach = max(smoothstep(0.4, 0.6, K.a) , rim * step(0.55, fract(sin(floor(vWp.x / 190.0) * 7.1 + floor(vWp.z / 170.0) * 3.3) * 51.7)) * (1.0 - K.b) * (1.0 - K.g)) * smoothstep(3.2, 1.6, y) * (1.0 - cliff), marsh = smoothstep(0.35, 0.65, K.b + 0.15 * pc) * (1.0 - beach);
    ${FIELDS}
    float hedge = smoothstep(4.2, 2.2, edge + 1.3 * pc) * step(0.22, fract(fr * 7.7)) * smoothstep(25.0, 45.0, shore) * (1.0 - marsh) * (1.0 - smoothstep(0.2, 0.5, K.r + K.g));
    vec3 crop = fs < 0.34 ? vec3(0.82, 1.0, 0.6) : fs < 0.52 ? vec3(1.75, 1.32, 0.62) : fs < 0.62 ? vec3(1.3, 1.25, 0.6) : fs < 0.68 ? vec3(1.05, 0.7, 0.46) : fs < 0.82 ? vec3(0.62, 0.85, 0.5) : vec3(2.35, 2.05, 0.24);
    float tram = smoothstep(0.7, 0.2, abs(mod(ff.x * (fr > 0.5 ? 107.0 : 215.0), 21.0) - 10.5)) * smoothstep(900.0, 150.0, dd), town = smoothstep(0.3, 0.6, K.g), mead = max(max(town, marsh), smoothstep(45.0, 25.0, shore + 12.0 * pb));
    flat2((1.0 - mead) * step(0.34, fs) * step(fs, 0.52) > 0.5 || (1.0 - mead) * step(0.62, fs) * step(fs, 0.68) > 0.5 ? 4.0 : 3.0, far, c, T, rough); c *= mix(crop * (1.0 - 0.28 * tram), mix(mix(vec3(0.95, 1.05, 0.72), vec3(0.86, 0.94, 0.68), town), vec3(1.02, 1.0, 0.6) * (0.9 + 0.2 * pd), marsh), mead); T *= 0.7;
    if (cliff > 0.0) { vec3 c2, T2; float r2, h2; rockLayer(0.0, 9.0, c2, T2, r2, h2); c = mix(c, c2 * vec3(1.12, 1.0, 0.8), cliff); T = mix(T, T2, cliff); rough = mix(rough, r2, cliff); }
    if (beach > 0.0) cover(2.0, beach, 0.5, c, T, rough);
    woods(max(smoothstep(0.35, 0.6, K.r) * (1.0 - beach), hedge * (1.0 - cliff)), vec3(0.95, 1.05, 0.85), c, T, rough, ao);
    soft = 1.0 - cliff;`,
  caribbean: `
    float wood = smoothstep(2.6, 4.5, y + pc) * smoothstep(2.2, 1.6, sl + 0.3 * pc) * (1.0 - smoothstep(0.3, 0.5, pb + 0.15 * pc) * smoothstep(90.0, 40.0, y) * smoothstep(0.5, 0.3, sl)), beach = smoothstep(3.3, 2.3, y + 0.6 * pc) * smoothstep(0.42, 0.22, sl + 0.12 * pc);
    float bare = smoothstep(1.35, 1.9, sl + 0.35 * pc) , coral = smoothstep(7.0, 3.0, y + 2.0 * pc) * (1.0 - beach);
    if (bare > 0.0 || coral > 0.0) { rock(c, T, rough, hgt); if (coral > 0.0) { vec3 c2, T2; float r2, h2; rockLayer(1.0, 9.0, c2, T2, r2, h2); c = mix(c, c2, coral); T = mix(T, T2, coral); } }
    float gr = (1.0 - bare) * (1.0 - coral * smoothstep(3.6, 2.6, y)); if (gr > 0.0) { cover(3.0, gr, 0.6, c, T, rough); }
    if (wood > 0.0) woods(smoothstep(0.25, 0.5, wood), mix(vec3(0.72, 0.82, 0.78), vec3(1.15, 1.08, 0.86), smoothstep(-0.35, 0.45, pd * 0.7 + pa * 0.5 + pc * 0.5)) * mix(1.05, 0.62, wet), c, T, rough, ao);
    if (beach > 0.0) cover(2.0, beach, 0.6, c, T, rough);
    soft = max(beach, wood);`,
  mediterranean: `
    float maq = smoothstep(0.0, 0.4, pb + 0.35 * pc) * smoothstep(1.05, 0.7, sl + 0.2 * pc) * smoothstep(4.0, 12.0, y) * 0.8, beach = smoothstep(2.8, 1.8, y + 0.6 * pc) * smoothstep(0.34, 0.2, sl), soil = smoothstep(0.86, 0.36, sl + 0.4 * pc + 0.25 * pd);
    float ter = smoothstep(-0.02, 0.16, pa + 0.12 * pb) * smoothstep(0.08, 0.16, sl) * smoothstep(0.75, 0.55, sl) * smoothstep(5.0, 9.0, y) * smoothstep(210.0, 170.0, y);
    if (soil < 1.0 || ter > 0.0) { rock(c, T, rough, hgt); // Rust and grey streaks in the limestone.
      float st = texture(uPatch, vec2((abs(G.x) > abs(G.z) ? vWp.z : vWp.x) / 210.0, y / 1500.0)).r; c *= mix(vec3(0.78, 0.7, 0.62), vec3(1.05), smoothstep(0.32, 0.6, st)) * mix(0.86, 1.08, smoothstep(0.35, 0.65, texture(uPatch, vec2((vWp.x - vWp.z) / 5200.0, y / 190.0)).r)); }
    vec3 rc = c;
    if (soil > 0.0) { vec3 c2, T2, c3, T3; float r2; flat2(3.0, far, c2, T2, r2); flat2(4.0, far, c3, T3, r2); c2 = mix(c2, c3, smoothstep(-0.2, 0.3, pd)); float k = smoothstep(0.35, 0.62, soil + (0.5 - hgt) * 0.4); c = mix(c, c2, k); T = mix(T, T2, k); rough = mix(rough, r2, k); }
    // Low scrub speckles everything that is not bare.
    woods((0.3 + 0.13 * pd + 0.12 * pc) * smoothstep(0.1, 0.5, soil) * smoothstep(2.0, 6.0, y), vec3(1.15, 1.05, 0.95), c, T, rough, ao);
    // Dry stone walls follow the contours.
    if (ter > 0.0) { float q = (y + 0.6 * pc) / 3.6, w = fwidth(q), l = smoothstep(0.24 + w, 0.1, abs(fract(q) - 0.5) * 1.0) * smoothstep(1.1, 0.3, w); c = mix(c, c * vec3(0.95, 0.98, 0.72), ter * 0.7); c = mix(c, rc * 0.82, l * ter); T = mix(T, normalize(vec3(G.x, 0.05, G.z)) * 1.4, l * ter * 0.7); maq *= 1.0 - 0.85 * ter; woods(ter * smoothstep(0.3, 0.45, pd + 0.2) * 0.9 * (1.0 - l), vec3(1.25, 1.2, 1.1), c, T, rough, ao); }
    if (maq > 0.0) woods(smoothstep(0.28, 0.55, maq + 0.12 * pd), mix(vec3(0.8, 0.85, 0.75), vec3(1.25, 1.1, 0.85), smoothstep(-0.2, 0.3, pd)), c, T, rough, ao);
    if (beach > 0.0) cover(2.0, beach, 0.5, c, T, rough);
    soft = max(beach, soil);`,
};

/** Shared by every piece of ground: layers of the region, and the masks for woods and fields. */
const HEAD = (l: GroundLook) => /* glsl */ `precision highp sampler2DArray; uniform sampler2DArray uGc, uGn; uniform sampler2D uPatch; uniform float uHs; varying vec3 vWp, vWn; vec3 gN; float gR, gAO = 1.0, gSoft = 0.0; vec3 dPx, dPy;
  const vec3 TINT[7] = vec3[7](${Array.from({ length: 7 }, (_, i) => vec(l.tint[i] ?? W)).join(', ')}); const float SIZE[7] = float[7](${Array.from({ length: 7 }, (_, i) => (l.size[i] ?? 5).toFixed(1)).join(', ')});
  // Two scales of each photo hide the repeat; the fine one fades with distance.
  void ground(vec2 p, float l, float size, float far, out vec3 c, out vec4 n) {
    vec2 a = p / size, b = vec2(p.y, -p.x) / (size * 6.7) + 0.31; vec3 ca = texture(uGc, vec3(a, l)).rgb, cb = texture(uGc, vec3(b, l)).rgb; vec4 na = texture(uGn, vec3(a, l)), nb = texture(uGn, vec3(b, l));
    c = mix(ca, cb, 0.35 + 0.4 * far); n = vec4(mix(na.xy, nb.xy, 0.3 + 0.4 * far) * 2.0 - 1.0, mix(na.z, nb.z, 0.4), dot(c, vec3(0.33))); c *= TINT[int(l)];
  }`;
const LAND_FNS = /* glsl */ `
  // Rock looks much the same at every scale, so the picture grows with the distance: cracks close by, buttresses a mile off.
  void ladder(vec2 p, vec2 px, vec2 py, float l, float size, float dd, out vec3 c, out vec4 n) {
    float e = max(0.0, log2(dd / 70.0) * 0.5), i = min(floor(e), 2.0), f = smoothstep(0.15, 0.85, min(e - i, 1.0)), s0 = size * exp2(i * 2.0), s1 = s0 * 4.0; vec2 a = p / s0 + i * 0.37, b = p / s1 + (i + 1.0) * 0.37;
    c = mix(textureGrad(uGc, vec3(a, l), px / s0, py / s0).rgb, textureGrad(uGc, vec3(b, l), px / s1, py / s1).rgb, 0.25 + 0.6 * f); n = mix(textureGrad(uGn, vec3(a, l), px / s0, py / s0), textureGrad(uGn, vec3(b, l), px / s1, py / s1), 0.3 + 0.5 * f); n = vec4(n.xy * 2.0 - 1.0, n.z, dot(c, vec3(0.33))); c *= TINT[int(l)];
  }
  void rockLayer(float l, float size, out vec3 c, out vec3 T, out float rough, out float hgt) {
    vec3 G = normalize(vWn), aw = pow(abs(G), vec3(5.0)), c0; aw /= aw.x + aw.y + aw.z; vec4 n0; float dd = length(cameraPosition - vWp); c = T = vec3(0.0); rough = hgt = 0.0; vec3 q = vWp; q.xz += (texture(uPatch, vec2(vWp.y / 900.0, 0.3)).r - 0.5) * 40.0;
    if (aw.y > 0.04) { ladder(q.xz, dPx.xz, dPy.xz, l, size, dd, c0, n0); c += c0 * aw.y; T += vec3(n0.x, 0.0, -n0.y) * aw.y; rough += n0.z * aw.y; hgt += n0.w * aw.y; }
    if (aw.x > 0.04) { ladder(q.zy, dPx.zy, dPy.zy, l, size, dd, c0, n0); c += c0 * aw.x; T += vec3(0.0, n0.y, n0.x) * aw.x; rough += n0.z * aw.x; hgt += n0.w * aw.x; }
    if (aw.z > 0.04) { ladder(q.xy, dPx.xy, dPy.xy, l, size, dd, c0, n0); c += c0 * aw.z; T += vec3(n0.x, n0.y, 0.0) * aw.z; rough += n0.z * aw.z; hgt += n0.w * aw.z; }
    float k = dot(step(0.04, aw), aw); c /= k; rough /= k; hgt /= k; T *= 2.1; c *= 0.55 + 1.1 * smoothstep(0.02, 0.34, hgt);
  }
  // Two kinds of rock in broad belts.
  void rock(out vec3 c, out vec3 T, out float rough, out float hgt) {
    float m = smoothstep(0.38, 0.62, texture(uPatch, vWp.xz / 5200.0 + vWp.y / 2100.0).r); rockLayer(0.0, SIZE[0], c, T, rough, hgt);
    if (m > 0.0) { vec3 c2, T2; float r2, h2; rockLayer(1.0, SIZE[1], c2, T2, r2, h2); c = mix(c, c2, m); T = mix(T, T2, m); rough = mix(rough, r2, m); hgt = mix(hgt, h2, m); }
  }
  void flat2(float l, float far, out vec3 c, out vec3 T, out float rough) { vec4 n; ground(vWp.xz, l, SIZE[int(l)], far, c, n); T = vec3(n.x, 0.0, -n.y); rough = n.z; }
  void cover(float l, float k, float bump, inout vec3 c, inout vec3 T, inout float rough) { float dd = length(cameraPosition - vWp); vec3 c0, T0; float r0; flat2(l, smoothstep(40.0, 500.0, dd), c0, T0, r0); c = mix(c, c0, k); T = mix(T, T0 * bump, k); rough = mix(rough, max(r0, 0.8), k); }
  // Woodland too far away for single trees: crowns lit by their own bumps, dark between them.
  void woods(float k, vec3 tint, inout vec3 c, inout vec3 T, inout float rough, inout float ao) {
    if (k <= 0.0) return; float s = SIZE[5]; vec3 G = normalize(vWn);
    // On steep ground the picture is laid along the slope, or crowns would be drawn out into streaks.
    float ks = smoothstep(0.80, 0.68, G.y), ax = step(abs(G.z), abs(G.x)); vec2 p0 = vWp.xz / s, p1 = (ax > 0.5 ? vec2(vWp.y * 1.25, vWp.z) : vec2(vWp.x, vWp.y * 1.25)) / s; vec2 px = dPx.xz / s, py = dPy.xz / s, qx = (ax > 0.5 ? vec2(dPx.y, dPx.z) : dPx.xy) / s, qy = (ax > 0.5 ? vec2(dPy.y, dPy.z) : dPy.xy) / s;
    vec3 c0 = mix(textureGrad(uGc, vec3(p0, 5.0), px, py).rgb, textureGrad(uGc, vec3(p1, 5.0), qx, qy).rgb, ks), raw = c0, c1 = texture(uGc, vec3(vWp.zx / (s * 5.3) + 0.4, 5.0)).rgb; vec4 n0 = mix(textureGrad(uGn, vec3(p0, 5.0), px, py), textureGrad(uGn, vec3(p1, 5.0), qx, qy), ks), n1 = texture(uGn, vec3(vWp.zx / (s * 5.3) + 0.4, 5.0));
    float l1 = dot(c1, vec3(0.33)) * 6.0; c0 = c0 * TINT[5] * tint * (0.55 + 0.45 * l1) * 1.35; vec2 nn = (n0.xy * 2.0 - 1.0) * 1.15 + (n1.xy * 2.0 - 1.0).yx * vec2(1.0, -1.0) * 0.4;
    // The edge of a wood is made of whole crowns.
    float e = smoothstep(0.0, 0.35, k - 0.55 + clamp(dot(raw, vec3(0.33)) * 7.0, 0.0, 0.6)); c = mix(c, c0, e); T = mix(T, vec3(nn.x, 0.0, -nn.y), e); rough = mix(rough, 0.9, e); }`;

/**
 * Photo-textured ground. `isles` is for small islands and boulders that carry their own masks (beach, turf, woodland floor)
 * in aMix; `land` for the land grid, where masks follow from slope, height and patches.
 */
export class GroundMaterials {
  readonly isles: THREE.MeshStandardMaterial;
  private readonly look: GroundLook; private readonly u; private dead = false; private readonly pics: Kept; private readonly region: RegionId; private readonly atm: Atmosphere;
  constructor(region: RegionId, atm: Atmosphere) {
    this.region = region; this.atm = atm; this.look = LOOK[region]; this.u = { uGc: { value: flatLayers(this.look.flat, true) }, uGn: { value: flatLayers(this.look.flat.map(() => [128, 128, 220]), false) }, uPatch: { value: patchTexture() } };
    this.pics = warmGround(region); this.pics.users++;
    void this.pics.tex.then(([a, b]) => { if (this.dead) return; this.u.uGc.value.dispose(); this.u.uGn.value.dispose(); this.u.uGc.value = a; this.u.uGn.value = b; }).catch((e: unknown) => console.warn('Ground textures could not be loaded', e));
    this.isles = this.make('isles');
  }
  dispose() { if (this.dead) return; this.dead = true; if (this.u.uGc.value.image.width === 1) { this.u.uGc.value.dispose(); this.u.uGn.value.dispose(); } if (!--this.pics.users && this.pics !== kept) free(this.pics); }

  private make(kind: string): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ roughness: 1 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u, fieldUniforms(AIRFIELDS), flyUniforms, { uHs: this.atm.u.uHsea });
      s.vertexShader = 'attribute vec3 aMix; varying vec3 vMx, vWp, vWn;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vMx = aMix; vec4 wq = vec4(transformed, 1.0); vec3 wn = objectNormal;
        #ifdef USE_INSTANCING
        wq = instanceMatrix * wq; wn = mat3(instanceMatrix) * (wn / vec3(dot(instanceMatrix[0], instanceMatrix[0]), dot(instanceMatrix[1], instanceMatrix[1]), dot(instanceMatrix[2], instanceMatrix[2])));
        #endif
        vWp = (modelMatrix * wq).xyz; vWn = normalize(mat3(modelMatrix) * wn);`);
      s.fragmentShader = `${HEAD(this.look)}\n${FIELD_GLSL(this.region)}\n${FLY_GLSL}\nvarying vec3 vMx;\n` + s.fragmentShader.replace('#include <map_fragment>', ISLES).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gR, 0.15, 1.0);')
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);').replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= flyShade();');
    };
    m.customProgramCacheKey = () => `ground|${kind}|${this.region}`;
    return hazed(m, this.atm);
  }
  /** `vertex` turns a tile corner into a world position (GLSL that sets vWp), `uniforms` are the land grid's. */
  land(uniforms: Record<string, THREE.IUniform>, head: string, vertex: string): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ roughness: 1 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u, fieldUniforms(AIRFIELDS), flyUniforms, uniforms, { uHs: this.atm.u.uHsea, uDay: this.atm.u.uDay });
      s.vertexShader = `varying vec3 vWp;\n${head}\n` + s.vertexShader.replace('#include <begin_vertex>', `${vertex}\nvec3 transformed = vWp;`);
      s.fragmentShader = `${HEAD(this.look).replace('varying vec3 vWp, vWn;', 'varying vec3 vWp; vec3 vWn;')}\nuniform sampler2D uMacro; uniform vec4 uLand; uniform vec3 uLandH; uniform sampler2D uMask; uniform float uDay;\n${LAND_FNS}\n${FIELD_GLSL(this.region)}\n${FLY_GLSL}\n` + s.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
        { vec2 mu = (vWp.xz + uLandH.xy) / (2.0 * uLandH.xy); if (uLandH.z < 0.5) mu.x = min(mu.x, 0.9999); vec4 M = texture2D(uMacro, mu); vec2 fl = 1.0 - 2.0 * mod(floor(mu), 2.0), g = (M.xy * 2.0 - 1.0) * fl; vec3 G = normalize(vec3(g.x, sqrt(max(0.02, 1.0 - dot(g, g))), g.y)); vWn = G;
          float ao = M.z, wet = M.w, sl = length(G.xz) / max(G.y, 0.05), y = vWp.y, dd = length(cameraPosition - vWp), far = smoothstep(40.0, 500.0, dd); dPx = dFdx(vWp); dPy = dFdy(vWp);
          float pa = texture(uPatch, vWp.xz / 3600.0).r * 2.0 - 1.0, pb = texture(uPatch, vWp.xz / 1040.0 + vec2(0.37, 0.11)).r * 2.0 - 1.0, pc = texture(uPatch, vWp.xz / 210.0).r * 2.0 - 1.0, pd = texture(uPatch, vWp.zx / 610.0 + 0.6).r * 2.0 - 1.0; pc += (texture(uPatch, vWp.xz / 53.0 + 0.2).r - 0.5) * 0.9;
          vec3 c = vec3(0.3), T = vec3(0.0); float rough = 0.95, hgt = 0.4, soft = 1.0;
          ${COVER[this.region]}
          { float fl0 = airfield(c, T, rough, far); soft = max(soft, fl0); ao = mix(ao, 1.0, fl0 * 0.6); }
          float wear = 0.5 + 0.4 * pc, wl = 0.25 + uHs * 0.55 + (wear - 0.5) * 0.7, dk = smoothstep(wl + 0.35, wl - 0.1, y), lich = (1.0 - soft) * smoothstep(wl + 1.9, wl + 0.3, y) * (1.0 - dk * 0.4);
          c *= mix(1.0, 0.45, dk * (0.6 + 0.4 * soft)) * mix(1.0, 0.45, lich * 0.8); rough = mix(rough, 0.28, dk * 0.8);
          // The eye sees hardly any colour by night.
          c = mix(c, dot(c, vec3(0.3, 0.6, 0.1)) * vec3(0.8, 0.92, 1.1), 0.8 * smoothstep(0.35, 0.0, uDay));
          diffuseColor.rgb = c; gR = rough; gAO = ao; gSoft = 1.0 - dk; gN = normalize(G + (T - G * dot(T, G))); }`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gR, 0.15, 1.0);').replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n// Bright walls, snow and water throw light back into the shade.\nreflectedLight.directDiffuse *= flyShade(); reflectedLight.indirectDiffuse *= 0.3 + 1.15 * gAO; reflectedLight.indirectSpecular *= gAO * 0.6; reflectedLight.directSpecular *= 1.0 - 0.85 * gSoft;');
    };
    m.customProgramCacheKey = () => `ground|land|${this.region}`;
    return hazed(m, this.atm);
  }
}

const ISLES = /* glsl */ `
      { vec3 G = normalize(vWn); float dd = length(cameraPosition - vWp), far = smoothstep(40.0, 500.0, dd), y = vWp.y;
        vec3 aw = pow(abs(G), vec3(5.0)); aw /= aw.x + aw.y + aw.z; vec3 c0, c; vec4 n0, n; float wear = texture(uGc, vec3(vWp.xz / 83.0, 0.0)).g;
        // Bare rock, projected from the side on steep faces.
        vec3 T = vec3(0.0); float rough = 0.0, hgt = 0.0; c = vec3(0.0);
        if (aw.y > 0.02) { ground(vWp.xz, 0.0, 7.0, far, c0, n0); c += c0 * aw.y; T += vec3(n0.x, 0.0, -n0.y) * aw.y; rough += n0.z * aw.y; hgt += n0.w * aw.y; }
        if (aw.x > 0.02) { ground(vWp.zy, 0.0, 7.0, far, c0, n0); c += c0 * aw.x; T += vec3(0.0, n0.y, n0.x) * aw.x; rough += n0.z * aw.x; hgt += n0.w * aw.x; }
        if (aw.z > 0.02) { ground(vWp.xy, 0.0, 7.0, far, c0, n0); c += c0 * aw.z; T += vec3(n0.x, n0.y, 0.0) * aw.z; rough += n0.z * aw.z; hgt += n0.w * aw.z; }
        // Inland faces carry moss and cracks.
        float crag = smoothstep(4.0, 11.0, y + wear * 6.0) * (1.0 - vMx.x);
        if (crag > 0.0) { vec2 cp = abs(G.x) > abs(G.z) ? vWp.zy : vWp.xy; cp = mix(cp, vWp.xz, step(0.75, G.y)); ground(cp, 1.0, 21.0, far * 0.4, c0, n0); c = mix(c, c0 * 1.45, crag * 0.72); T = mix(T, vec3(n0.x, 0.3 * n0.y, -n0.y) * 1.3, crag * 0.6); rough = mix(rough, n0.z, crag * 0.6); }
        // Softer covers win where the rock lies low.
        float brk = (wear - 0.45) * 0.9 + (0.45 - hgt) * 0.5;
        float gr = smoothstep(0.32, 0.62, vMx.y + brk * 0.7 * step(0.01, vMx.y)), wd = smoothstep(0.3, 0.7, vMx.z + brk * 0.3) * gr, sd = smoothstep(0.35, 0.6, vMx.x + brk * 0.45 * step(0.01, vMx.x));
        if (gr > 0.0) { ground(vWp.xz, 3.0, 4.5, far, c0, n0); c0 *= mix(vec3(1.08, 0.98, 0.72), vec3(0.8, 0.95, 0.8), smoothstep(0.3, 0.6, wear)); vec3 g2; vec4 m2; if (wd > 0.0) { ground(vWp.xz, 4.0, 5.5, far, g2, m2); c0 = mix(c0, g2 * 0.8, wd); n0 = mix(n0, m2, wd); } c = mix(c, c0, gr); T = mix(T, vec3(n0.x, 0.0, -n0.y), gr); rough = mix(rough, 0.95, gr); }
        if (sd > 0.0) { ground(vWp.xz, 2.0, 3.4, far, c0, n0); c = mix(c, c0, sd); T = mix(T, vec3(n0.x, 0.0, -n0.y) * 0.6, sd); rough = mix(rough, 0.95, sd); }
        sd = max(sd, airfield(c, T, rough, far));
        // Waterline: soaked by the swash, black lichen on rock just above, weed below.
        float wl = 0.25 + uHs * 0.55 + (wear - 0.5) * 0.7, wet = smoothstep(wl + 0.35, wl - 0.1, y), lich = (1.0 - sd) * smoothstep(wl + 1.7, wl + 0.3, y) * (1.0 - wet * 0.4);
        c *= mix(1.0, 0.42, wet * (0.6 + 0.4 * sd)) * mix(1.0, 0.45, lich * 0.8); c = mix(c, c * vec3(0.55, 0.6, 0.32), (1.0 - sd) * smoothstep(0.05, -0.5, y)); rough = mix(rough, 0.28, wet * 0.8);
        diffuseColor.rgb = c; gR = rough; gN = normalize(G + (T - G * dot(T, G)) * mix(1.15, 0.7, far)); }`;
