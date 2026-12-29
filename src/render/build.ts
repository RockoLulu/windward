import * as THREE from 'three';
import { calm, turn, upload } from './steps.ts';
import { asset, quality } from './assets.ts';
import { hazed, type Atmosphere } from './sky.ts';

/** What a face is made of. The first two and the last ones are drawn in the shader, the middle five come from the wall sheet. */
export const PAINT = 0, BOARDS = 1, CLAP = 2, PLASTER = 3, TILES = 4, THATCH = 5, STONE = 6, BRICK = 7, METAL = 8, SLATE = 9, TURF = 10, FRAME = 11, GLASS = 12, ROPE = 13;
export type P3 = [number, number, number];
export interface Skin { c: number; m: number }
export const skin = (c: number, m = PAINT): Skin => ({ c, m });

const tints = new Map<number, [number, number, number]>(), dye = new THREE.Color();
const tintOf = (c: number) => { let t = tints.get(c); if (!t) { dye.setHex(c); tints.set(c, t = [dye.r * 255, dye.g * 255, dye.b * 255]); } return t; };

/**
 * Collects walls, roofs and planks as quads with their own metric texture coordinates and writes them into one mesh.
 * Each corner also knows how far it is below the eaves and above the ground, for the shade and dirt that make a house sit in its place.
 */
/** List of numbers in the form the graphics card takes them. */
class Bin<T extends Float32Array | Int8Array | Uint8Array | Uint32Array> {
  a: T; length = 0; constructor(a: T) { this.a = a; }
  private room(k: number) { const n = this.length + k, l = this.a.length; if (n > l) { const b = new (this.a.constructor as new (n: number) => T)(Math.max(n, l * 2)); b.set(this.a); this.a = b; } }
  push(x: number, y: number, z?: number, w?: number) { const k = w !== undefined ? 4 : z !== undefined ? 3 : 2; this.room(k); const { a } = this; let n = this.length; a[n++] = x; a[n++] = y; if (k > 2) a[n++] = z!; if (k > 3) a[n++] = w!; this.length = n; }
  /** What is in it, as a list of its own. */
  take() { const b = this.a.slice(0, this.length) as T; this.a = this.a.slice(0, 0) as T; this.length = 0; return b; }
}
export class Builder {
  private readonly pos = new Bin(new Float32Array(192)); private readonly nor = new Bin(new Int8Array(256)); private readonly col = new Bin(new Uint8Array(256)); private readonly uv = new Bin(new Float32Array(128)); private readonly sh = new Bin(new Float32Array(128)); private readonly idx = new Bin(new Uint32Array(96));
  private ox = 0; private oy = 0; private oz = 0; private c = 1; private s = 0; private readonly tint = new THREE.Color(); seed = 0;
  get quads() { return this.idx.length / 6; }
  /** Local frame: x along the front, z out of the front, turned by `ry`. */
  at(x: number, y: number, z: number, ry = 0) { this.ox = x; this.oy = y; this.oz = z; this.c = Math.cos(ry); this.s = Math.sin(ry); this.seed = Math.abs(Math.sin(x * 12.9 + z * 78.2) * 437) % 1; return this; }
  /** Same frame, turned, moved or lifted for the length of `f`. */
  sub(x: number, z: number, ry: number, f: () => void, y = 0) { const { ox, oy, oz, c, s } = this, a = Math.atan2(s, c) + ry; [this.ox, this.oy, this.oz] = this.world([x, y, z]); this.c = Math.cos(a); this.s = Math.sin(a); f(); Object.assign(this, { ox, oy, oz, c, s }); }
  at2(ry: number, f: () => void) { this.sub(0, 0, ry, f); }
  lift(y: number, f: () => void) { this.sub(0, 0, 0, f, y); }
  world(p: P3): P3 { return [this.ox + this.c * p[0] + this.s * p[2], this.oy + p[1], this.oz - this.s * p[0] + this.c * p[2]]; }
  /** Corners counter-clockwise seen from outside; texture u runs a to b, v runs a to d. */
  quad(a: P3, b: P3, c: P3, d: P3, k: Skin, shade: [number, number][] | null = null, uv: [number, number][] | null = null) {
    // Without a single list of its own: a town has a hundred thousand of these.
    const { pos, nor, col, sh, idx, seed } = this, ax = a[0], ay = a[1], az = a[2], n = pos.length / 3, x1 = b[0] - ax, y1 = b[1] - ay, z1 = b[2] - az, x2 = d[0] - ax, y2 = d[1] - ay, z2 = d[2] - az, x3 = c[0] - ax, y3 = c[1] - ay, z3 = c[2] - az;
    let nx = y1 * z3 - z1 * y3, ny = z1 * x3 - x1 * z3, nz = x1 * y3 - y1 * x3; const l = Math.hypot(nx, ny, nz); if (l < 1e-7) { nx = y3 * z2 - z3 * y2; ny = z3 * x2 - x3 * z2; nz = x3 * y2 - y3 * x2; } const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L;
    const lu = Math.hypot(x1, y1, z1) || 1, ux = x1 / lu, uy = y1 / lu, uz = z1 / lu, vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux, wx = (this.c * nx + this.s * nz) * 127, wy = ny * 127, wz = (-this.s * nx + this.c * nz) * 127, T = tintOf(k.c), u0 = (ax - az) * 0.37;
    for (let i = 0; i < 4; i++) {
      const p = i === 0 ? a : i === 1 ? b : i === 2 ? c : d, px = p[0], py = p[1], pz = p[2], qx = px - ax, qy = py - ay, qz = pz - az;
      pos.push(this.ox + this.c * px + this.s * pz, this.oy + py, this.oz - this.s * px + this.c * pz); nor.push(wx, wy, wz, 0); col.push(T[0], T[1], T[2], k.m);
      if (uv) this.uv.push(uv[i][0], uv[i][1]); else this.uv.push(qx * ux + qy * uy + qz * uz + seed * 7 + u0, qx * vx + qy * vy + qz * vz + ay);
      if (shade) sh.push(shade[i][0], shade[i][1]); else sh.push(9, 9);
    }
    idx.push(n, n + 1, n + 2); idx.push(n, n + 2, n + 3);
  }
  tri(a: P3, b: P3, c: P3, k: Skin, shade: [number, number][] | null = null) { this.quad(a, b, c, c, k, shade ? [...shade, shade[2]] : null); }
  /** Upright wall from a to b (seen from outside, left to right) with height h. `eave` metres of roof shade start at the top. */
  wall(a: P3, b: P3, h: number, k: Skin, eave = true) { const e = eave ? 0 : 9; this.quad(a, b, [b[0], b[1] + h, b[2]], [a[0], a[1] + h, a[2]], k, [[e + h, 0], [e + h, 0], [e, h], [e, h]]); }
  box(x: number, y: number, z: number, w: number, h: number, d: number, k: Skin, top: Skin = k, o: { eave?: boolean; bottom?: boolean; ry?: number } = {}) {
    const X = w / 2, Z = d / 2, c = Math.cos(o.ry ?? 0), s = Math.sin(o.ry ?? 0), p = (i: number, j: number, u: number): P3 => [x + c * i * X + s * u * Z, y + j * h, z - s * i * X + c * u * Z];
    this.wall(p(-1, 0, 1), p(1, 0, 1), h, k, !!o.eave); this.wall(p(1, 0, 1), p(1, 0, -1), h, k, !!o.eave); this.wall(p(1, 0, -1), p(-1, 0, -1), h, k, !!o.eave); this.wall(p(-1, 0, -1), p(-1, 0, 1), h, k, !!o.eave);
    this.quad(p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1), top); if (o.bottom) this.quad(p(-1, 0, -1), p(1, 0, -1), p(1, 0, 1), p(-1, 0, 1), k);
  }
  /** Beam between two points. */
  beam(a: P3, b: P3, w: number, k: Skin, h = w) {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = d.length() || 1; d.divideScalar(L); const s = new THREE.Vector3(-d.z, 0, d.x); if (s.lengthSq() < 0.001) s.set(1, 0, 0); s.normalize(); const u = s.clone().cross(d); if (u.y < 0) u.negate(), s.negate();
    const p = (e: P3, i: number, j: number): P3 => [e[0] + (s.x * i * w + u.x * j * h) / 2, e[1] + (s.y * i * w + u.y * j * h) / 2, e[2] + (s.z * i * w + u.z * j * h) / 2], R: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const flip = new THREE.Vector3().crossVectors(s, u).dot(d) > 0; for (let i = 0; i < 4; i++) { const [q, r] = [R[i], R[(i + 1) % 4]]; if (flip) this.quad(p(a, ...q), p(a, ...r), p(b, ...r), p(b, ...q), k); else this.quad(p(a, ...r), p(a, ...q), p(b, ...q), p(b, ...r), k); }
    if (flip) { this.quad(p(b, -1, -1), p(b, 1, -1), p(b, 1, 1), p(b, -1, 1), k); this.quad(p(a, 1, -1), p(a, -1, -1), p(a, -1, 1), p(a, 1, 1), k); } else { this.quad(p(b, 1, -1), p(b, -1, -1), p(b, -1, 1), p(b, 1, 1), k); this.quad(p(a, -1, -1), p(a, 1, -1), p(a, 1, 1), p(a, -1, 1), k); }
  }
  /** Turned shape: rings of [radius, height], smooth across the sides. */
  lathe(x: number, y: number, z: number, rings: [number, number][], k: Skin | ((i: number) => Skin), seg = 16, half = false) {
    const N = half ? Math.PI : Math.PI * 2, m = this.pos.length / 3; let row = 0;
    for (let i = 0; i < rings.length - 1; i++) {
      const [r0, y0] = rings[i], [r1, y1] = rings[i + 1], q = typeof k === 'function' ? k(i) : k, sl = Math.hypot(r1 - r0, y1 - y0) || 1, ny = (r0 - r1) / sl, nh = (y1 - y0) / sl; this.tint.setHex(q.c);
      for (let j = 0; j <= seg; j++) { const a = (j / seg) * N, c = Math.cos(a), s = Math.sin(a), wx = this.c * c + this.s * s, wz = -this.s * c + this.c * s; for (const [r, h] of [[r0, y0], [r1, y1]]) { this.pos.push(...this.world([x + c * r, y + h, z + s * r])); this.nor.push(wx * nh * 127, ny * 127, wz * nh * 127, 0); this.col.push(this.tint.r * 255, this.tint.g * 255, this.tint.b * 255, q.m); this.uv.push(-a * Math.max(r0, r1), h); this.sh.push(9, y + h < 0 ? 0 : y + h); } }
      for (let j = 0; j < seg; j++) { const a = m + row + j * 2; this.idx.push(a, a + 1, a + 2); this.idx.push(a + 1, a + 3, a + 2); } row += (seg + 1) * 2;
    }
  }
  /** Smooth skin over a grid of points; `flip` when the outside is on the other hand. */
  patch(rows: P3[][], k: Skin | ((i: number, j: number) => Skin), flip = false) {
    const m = this.pos.length / 3, R = rows.length, C = rows[0].length;
    for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) { const p = rows[i][j], a = rows[Math.min(R - 1, i + 1)][j], b = rows[Math.max(0, i - 1)][j], c = rows[i][Math.min(C - 1, j + 1)], d = rows[i][Math.max(0, j - 1)], ux = a[0] - b[0], uy = a[1] - b[1], uz = a[2] - b[2], vx = c[0] - d[0], vy = c[1] - d[1], vz = c[2] - d[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = (Math.hypot(nx, ny, nz) || 1) * (flip ? -1 : 1); nx /= l; ny /= l; nz /= l; const q = typeof k === 'function' ? k(i, j) : k; this.tint.setHex(q.c); this.pos.push(...this.world(p)); this.nor.push((this.c * nx + this.s * nz) * 127, ny * 127, (-this.s * nx + this.c * nz) * 127, 0); this.col.push(this.tint.r * 255, this.tint.g * 255, this.tint.b * 255, q.m); this.uv.push(p[0] + p[2], p[1]); this.sh.push(9, 9); }
    for (let i = 0; i < R - 1; i++) for (let j = 0; j < C - 1; j++) { const a = m + i * C + j, b = a + C; if (flip) { this.idx.push(a, a + 1, b); this.idx.push(b, a + 1, b + 1); } else { this.idx.push(a, b, a + 1); this.idx.push(b, b + 1, a + 1); } }
  }
  post(x: number, y: number, z: number, h: number, r: number, k: Skin, seg = 6) { this.lathe(x, y, z, [[r, 0], [r, h], [0, h + 0.001]], k, seg); }
  /** One pane-divided window, all in the shader: `nu` by `nv` panes in a frame of the given colour. */
  window(a: P3, dir: P3, w: number, h: number, frame: number, nu = 2, nv = 3) {
    const n: P3 = [-dir[2] * 0.035, 0, dir[0] * 0.035], x: P3 = [a[0] - dir[0] * w / 2 + n[0], a[1], a[2] - dir[2] * w / 2 + n[2]], y: P3 = [x[0] + dir[0] * w, a[1], x[2] + dir[2] * w], r = Math.abs(Math.sin((a[0] * 3.1 + a[1] * 7.7 + a[2] * 5.3 + this.seed * 90) * 43.7)), e: [number, number] = [r, w / h];
    this.quad(x, y, [y[0], y[1] + h, y[2]], [x[0], x[1] + h, x[2]], skin(frame, GLASS), [e, e, e, e], [[0, 0], [nu, 0], [nu, nv], [0, nv]]);
  }
  mesh(m: THREE.Material): THREE.Mesh | null {
    if (!this.idx.length) return null; const g = new THREE.BufferGeometry();
    const far = this.pos.length / 3 > 65535, idx = this.idx.take();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.take(), 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.nor.take(), 4, true)); g.setAttribute('aCol', new THREE.BufferAttribute(this.col.take(), 4)); g.setAttribute('uv', new THREE.BufferAttribute(this.uv.take(), 2)); g.setAttribute('aSh', new THREE.BufferAttribute(this.sh.take(), 2));
    g.setIndex(new THREE.BufferAttribute(far ? idx : new Uint16Array(idx), 1)); return new THREE.Mesh(g, m);
  }
}

const LAYERS = 5, plain = (c: number[][]) => { const d = new Uint8Array(c.length * 4); c.forEach((q, i) => d.set([...q, 255], i * 4)); const t = new THREE.DataArrayTexture(d, 1, 1, c.length); t.needsUpdate = true; return t; };
async function sheet(name: string, srgb: boolean): Promise<THREE.DataArrayTexture> {
  const r = await fetch(asset(`nature/${name}${quality.high ? '' : '-s'}.webp`)); if (!r.ok) throw new Error(`${name}: ${r.status}`);
  const img = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), c = document.createElement('canvas'), W = img.width, H = calm.on ? 256 : img.height, d = new Uint8Array(W * img.height * 4); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true })!; for (let y = 0; y < img.height; y += H) { if (calm.on) await turn(); const h = Math.min(H, img.height - y); g.drawImage(img, 0, y, W, h, 0, 0, W, h); d.set(g.getImageData(0, 0, W, h).data, y * W * 4); } const t = new THREE.DataArrayTexture(d, W, W, LAYERS); img.close();
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = quality.aniso; t.needsUpdate = true; await upload(t, LAYERS); return t;
}

/** One material for everything that people built. `glow` lights the windows at night. */
export function buildingMaterial(atm: Atmosphere, photos: boolean): { material: THREE.MeshStandardMaterial; glow: { value: number }; dispose(): void } {
  const glow = { value: 0 }, u = { uWc: { value: plain([[226, 222, 212], [150, 78, 48], [120, 112, 100], [180, 172, 156], [150, 142, 134]]) as THREE.DataArrayTexture }, uWn: { value: plain(Array.from({ length: LAYERS }, () => [128, 128, 225])) as THREE.DataArrayTexture }, uGlow: glow }; let gone = false;
  if (photos) void Promise.all([sheet('walls', true), sheet('walls-nr', false)]).then(([a, b]) => { if (gone) { a.dispose(); b.dispose(); return; } u.uWc.value.dispose(); u.uWn.value.dispose(); u.uWc.value = a; u.uWn.value = b; }).catch((e: unknown) => console.warn('Wall textures could not be loaded', e));
  const m = new THREE.MeshStandardMaterial({ roughness: 1 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = 'attribute vec4 aCol; attribute vec2 aSh; varying vec4 vCl; varying vec2 vSh, vT; varying vec3 vWn, vWq;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCl = vec4(aCol.rgb / 255.0, aCol.a); vSh = aSh; vT = uv; vWn = mat3(modelMatrix) * normal; vec4 wq = vec4(position, 1.0);\n#ifdef USE_INSTANCING\nvWn = mat3(instanceMatrix) * vWn; wq = instanceMatrix * wq;\n#endif\nvWq = (modelMatrix * wq).xyz;');
    s.fragmentShader = /* glsl */ `precision highp sampler2DArray; uniform sampler2DArray uWc, uWn; uniform float uGlow; varying vec4 vCl; varying vec2 vSh, vT; varying vec3 vWn, vWq; vec3 gN, gE; float gR;
      float hb(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y * 3.7); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hb(i), hb(i + vec2(1, 0)), f.x), mix(hb(i + vec2(0, 1)), hb(i + vec2(1, 1)), f.x), f.y); }
      /** Row of planks or tiles: x is the seam, y a tone per plank, z the slope towards the seam. */
      vec3 rows(float a, float along, float w, float lap) { a /= w; float i = floor(a), f = fract(a), fw = fwidth(a), near = smoothstep(0.7, 0.15, fw); float seam = smoothstep(0.09 + fw, 0.015, lap > 0.0 ? f : min(f, 1.0 - f)) * near; float g = hb(vec2(i, floor(along * 0.23 + hb(vec2(i, 3.0)) * 9.0))), st = vn(vec2(a * 8.0, along * 1.1 + i * 7.0)); return vec3(seam, (g - 0.5) * 0.5 + (st - 0.5) * 0.3 * smoothstep(0.25, 0.05, fw), near); }
` + s.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
      { vec3 G = normalize(vWn), c = vCl.rgb; int k = int(vCl.a + 0.5); float R = 0.85, weather = vn(vWq.xz * 0.35 + vWq.y * 0.21) * 0.6 + vn(vT * 1.7) * 0.4; gE = vec3(0.0); vec3 B = vec3(0.0); // B: tangent-space tilt
        float hz = length(G.xz); vec3 T = hz > 0.05 ? vec3(G.z, 0.0, -G.x) / hz : vec3(1.0, 0.0, 0.0), U = cross(G, T);
        // Photo layers: metres per repeat.
        float L = clamp(float(k) - 3.0, 0.0, 4.0), size = k == ${TILES} ? 3.6 : k == ${THATCH} ? 2.6 : k == ${STONE} ? 3.2 : k == ${BRICK} ? 1.95 : 2.8; vec2 q = vT / size;
        vec3 t0 = texture(uWc, vec3(q, L)).rgb, t1 = texture(uWn, vec3(q, L)).rgb;
        if (k == ${FRAME}) { vec2 g = vec2(fract(vT.x / 1.18 + 0.5) - 0.5, 0.0) * 1.18; float fw = fwidth(vT.x) + 0.004, d = min(abs(g.x) - 0.085, min(min(abs(vSh.y - 0.12) - 0.1, abs(vSh.y - 1.25) - 0.07), abs(vSh.x - 0.1) - 0.1)); float i = floor(vT.x / 1.18 + 0.5), brace = hb(vec2(i, 5.0)) > 0.7 ? abs(fract(vT.x / 1.18) - clamp(vSh.y / 2.4, 0.0, 1.0)) * 1.0 - 0.06 : 1.0; float w = smoothstep(fw, -fw, min(d, brace)); c = mix(c * t0 * 1.25, vec3(0.045, 0.034, 0.028) * (0.8 + 0.5 * vn(vT * vec2(9.0, 3.0))), w); B.xy = (t1.xy * 2.0 - 1.0) * (1.0 - w); }
        else if (k >= ${PLASTER} && k <= ${BRICK}) { c *= t0 * (k == ${PLASTER} ? 1.25 : 1.35); B.xy = (t1.xy * 2.0 - 1.0) * (k == ${PLASTER} ? 0.7 : 1.1); R = mix(0.7, 1.0, t1.z); c *= 0.86 + 0.28 * weather; }
        else if (k == ${BOARDS}) { vec3 r = rows(vT.x, vT.y, 0.17, 0.0); c *= (1.0 + r.y) * (1.0 - 0.6 * r.x) * (0.84 + 0.3 * weather); }
        else if (k == ${CLAP}) { vec3 r = rows(vT.y, vT.x, 0.16, 1.0); float f = fract(vT.y / 0.16); c *= (1.0 + r.y * 0.45) * (1.0 - 0.6 * r.x) * (0.9 + 0.2 * weather); B.y = -0.22 * r.z * step(0.1, f); R = 0.7; }
        else if (k == ${SLATE}) { float row = floor(vT.y / 0.26); vec3 r = rows(vT.y, vT.x, 0.26, 1.0); float a = vT.x / 0.3 + 0.5 * mod(row, 2.0), fw = fwidth(a), j = smoothstep(0.06 + fw, 0.01, min(fract(a), 1.0 - fract(a))) * smoothstep(0.7, 0.2, fw), tone = hb(vec2(floor(a), row)); c *= (0.82 + 0.4 * tone * smoothstep(0.9, 0.2, fw) + 0.1 * (weather - 0.5)) * (1.0 - 0.5 * max(r.x, j)); B.xy = vec2(0.0, -0.15) * r.z; R = 0.62; }
        else if (k == ${METAL}) { float a = vT.x / 0.15, fw = fwidth(a), w = smoothstep(0.6, 0.15, fw); B.x = cos(a * 6.2831853) * 0.6 * w; c *= 0.9 + 0.12 * sin(a * 6.2831853) * w; float rust = smoothstep(0.6, 0.85, vn(vT * vec2(0.9, 0.45)) * 0.7 + 0.4 * vn(vT * vec2(6.0, 1.5))); c = mix(c, vec3(0.19, 0.075, 0.03), rust * 0.65); R = mix(0.42, 0.9, rust); }
        else if (k == ${TURF}) { float a = vn(vT * 1.3), b = vn(vT * vec2(26.0, 9.0)); c *= mix(vec3(0.75, 0.9, 0.6), vec3(1.25, 1.12, 0.8), a) * (0.55 + 0.8 * b); B.xy = vec2(b - 0.5, a - 0.5) * 0.9; R = 1.0; }
        else if (k == ${GLASS}) { // uv counts panes; vSh = random number, width over height
          vec2 n = vec2(max(1.0, floor(length(vec2(dFdx(vT.x), dFdy(vT.x))) * 0.0 + 1.0)), 1.0), f = fract(vT), fw = fwidth(vT) + 1e-4; vec2 e = min(f, 1.0 - f); float bar = max(smoothstep(0.055 + fw.x, 0.035, e.x), smoothstep(0.05 + fw.y, 0.03, e.y)) * smoothstep(0.9, 0.3, max(fw.x, fw.y)); bar = mix(0.3, bar, smoothstep(0.9, 0.3, max(fw.x, fw.y)));
          float lit = step(0.42, vSh.x) * (0.55 + 0.9 * fract(vSh.x * 17.3)), drape = smoothstep(0.35, 0.0, abs(f.x - 0.5)) ; gE = mix(vec3(1.0, 0.56, 0.22), vec3(1.0, 0.72, 0.42), fract(vSh.x * 31.7)) * lit * uGlow * (1.0 - bar) * (0.75 + 0.25 * drape);
          c = mix(vec3(0.018, 0.024, 0.030) + vec3(0.05, 0.045, 0.04) * step(0.7, fract(vSh.x * 9.1)), vCl.rgb * 0.9, bar); R = mix(0.05, 0.75, bar); }
        else if (k == ${ROPE}) { c *= 0.75 + 0.5 * vn(vT * 14.0); R = 1.0; }
        else c *= 0.92 + 0.16 * weather;
        if (k != ${GLASS}) { // eaves shade the top of the wall; splash and moss darken its foot
          c *= 1.0 - 0.5 * smoothstep(0.75, 0.0, vSh.x) ; float foot = smoothstep(0.9, 0.0, vSh.y + (weather - 0.5) * 0.7); c *= mix(vec3(1.0), vec3(0.62, 0.62, 0.54), foot * 0.75);
          // Timber and stone in the tide: weed, then a pale splash zone.
          if (vWq.y < 1.4) { float y = vWq.y + (weather - 0.5) * 0.5; c = mix(c, vec3(0.035, 0.045, 0.02), 0.85 * smoothstep(0.55, 0.05, y)); R = mix(R, 0.35, 0.7 * smoothstep(0.7, 0.2, y)); } }
        diffuseColor.rgb = c; gR = R; gN = normalize(G + T * B.x + U * B.y); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gR, 0.05, 1.0);').replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gE;');
  };
  hazed(m, atm); return { material: m, glow, dispose() { gone = true; u.uWc.value.dispose(); u.uWn.value.dispose(); } };
}
