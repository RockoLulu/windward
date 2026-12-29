import { bendOf } from './bend.ts';
import * as THREE from 'three';
import { DOTS, type Grid, type Sample } from '../sim/landform.ts';
import { DOTS_GLSL, DUNE, DUNES_GLSL } from '../sim/dunes.ts';
import { clamp, smooth } from '../sim/math.ts';
import { ground } from '../sim/schlei.ts';
import { STRIP_GLSL, stripUniforms } from '../sim/airstrips.ts';
import { AIRFIELDS, RIM, RIM_GLSL, terrainHeight, type RegionId } from '../sim/world.ts';
import { FOG_GLSL, HAZE_GLSL, PANO_GLSL } from './glsl.ts';
import type { GroundMaterials } from './ground.ts';
import { seen } from './realms.ts';
import type { Atmosphere } from './sky.ts';
import { calm, compiled, type Steps } from './steps.ts';

const QUAD = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** The same sum as gridHeight in world.ts. uLand: cells across, metres per cell, half the width, roughness; uLandH: half the width and height, 1 where land goes on mirrored past every edge, 0 where the east is open sea. */
export const landGlsl = (made: boolean) => /* glsl */ `
precision highp sampler2D; uniform sampler2D uGrid, uDots; uniform vec4 uLand; uniform vec3 uLandH; ${STRIP_GLSL}
${DOTS_GLSL}
${made ? DUNES_GLSL + '\n/** Slope and make-up of the ground under the sand, and how far it is left to itself. */ vec4 gLand = vec4(0.0);' : ''}
float gridHeight(vec2 p) {
  vec2 n = vec2(uLand.x, uLandH.y * 2.0 / uLand.y), u = (p + uLandH.xy) / uLand.y; if (uLandH.z < 0.5) u.x = min(u.x, n.x); u -= floor(u / (2.0 * n)) * 2.0 * n; u = n - abs(n - u);
  ivec2 N = ivec2(n + 0.5) - 1, i = clamp(ivec2(floor(u)), ivec2(0), N); vec2 f = u - vec2(i) - 0.5, q0 = 0.5 * (0.5 - f) * (0.5 - f), q1 = 0.75 - f * f, q2 = 0.5 * (0.5 + f) * (0.5 + f), d0 = f - 0.5, d1 = -2.0 * f, d2 = f + 0.5;
  float h = 0.0${made ? ', m = 0.0' : ''}; vec2 g = vec2(0.0); for (int b = -1; b <= 1; b++) { float wy = b < 0 ? q0.y : b == 0 ? q1.y : q2.y, dy = b < 0 ? d0.y : b == 0 ? d1.y : d2.y; for (int a = -1; a <= 1; a++) { float wx = a < 0 ? q0.x : a == 0 ? q1.x : q2.x, dx = a < 0 ? d0.x : a == 0 ? d1.x : d2.x, v = texelFetch(uGrid, clamp(i + ivec2(a, b), ivec2(0), N), 0).r; ${made ? 'm += texelFetch(uGrid, clamp(i + ivec2(a, b), ivec2(0), N), 0).g * wx * wy; ' : ''}h += v * wx * wy; g += v * vec2(dx * wy, wx * dy); } }
  if (h < -3.0) return h; float s = length(g) / uLand.y;
  ${made ? `float calm = broken(p), l = laid(p, h, m, s, calm); gLand = vec4(g / uLand.y, m, calm); h += l; if (m >= 0.0) return h; h -= l; return h + l + uLand.w * -m * calm * (0.12 + min(1.4, s)) * smoothstep(-3.0, 3.0, h) * (5.0 * dots(p / 43.0, 1.0) + 2.3 * dots(p / 17.0, 2.0) + 0.9 * dots(p / 6.7, 3.0));` : ''}
  return h + uLand.w * broken(p) * (0.12 + min(1.4, s)) * smoothstep(-3.0, 3.0, h) * (5.0 * dots(p / 43.0, 1.0) + 2.3 * dots(p / 17.0, 2.0) + 0.9 * dots(p / 6.7, 3.0));
}
${RIM_GLSL}
float landHeight(vec2 p) { float h = gridHeight(p), k = ending(p); return k < 1.0 ? mix(uRimY, h, k) : h; }`;
/** A square tile from the shared patch, sliding onto the next coarser raster before it is swapped for it. */
const tileGlsl = (made: boolean) => /* glsl */ `attribute vec4 aTile; uniform float uM; uniform vec3 uEye; ${made ? 'varying vec4 vLand;' : ''} ${landGlsl(made)}`;
const tileVert = (made: boolean) => /* glsl */ `
  vec2 gp = position.xz, wp = aTile.xy + gp * aTile.z; float td = length(vec3(wp - uEye.xz, uEye.y)), mk = clamp((td / aTile.w - 0.7) / 0.28, 0.0, 1.0);
  wp -= fract(gp * uM * 0.5) * 2.0 / uM * aTile.z * mk; float ty = landHeight(wp);
  // Shallows sink out of sight with distance, where depth values are too coarse to tell them from the water.
  if (ty < 0.0) ty -= min(6.0, td * 0.002) * min(1.0, -ty); vWp = vec3(wp.x, ty, wp.y); ${made ? 'vLand = gLand;' : ''}`;

/** Rough colours for the picture in the water: rock, low cover, woods, top; metres where woods end and the top begins. */
const FAR: Record<RegionId, [number, number, number, number, number, number]> = { sweden: [0x555555, 0x555555, 0x555555, 0x555555, 9e3, 9e3], norway: [0x5d6064, 0x55603a, 0x26331f, 0xdfe4ea, 360, 700], denmark: [0xb9ad92, 0x6f7a3c, 0x6f7a3c, 0x6f7a3c, 9e3, 9e3], schlei: [0x6f7a3c, 0x6c7a3a, 0x6c7a3a, 0x6c7a3a, 9e3, 9e3], caribbean: [0x4c443b, 0x3c5a20, 0x2c4a18, 0x2c4a18, 9e3, 9e3], mediterranean: [0xa39a8a, 0x84784f, 0x55573a, 0x84784f, 400, 9e3], ...seen('far') };

let dotsTex: THREE.DataTexture | null = null;
const LEVELS = 8, LEAF = 128;

/** Mainland, mountains and large islands: one draw call of tiles whose size grows with the distance, heights read from a texture. */
export class Land {
  mesh!: THREE.Mesh;
  /** The same tiles in plain colours, drawn upside down into the water. */
  readonly mirror = new THREE.Scene();
  private readonly geo = new THREE.InstancedBufferGeometry(); private tiles!: THREE.InstancedBufferAttribute; private readonly max: Float32Array[] = []; private readonly min: Float32Array[] = []; private cols = 1; private rows = 1;
  private range: number[] = []; private u!: { uEye: { value: THREE.Vector3 } } & Record<string, THREE.IUniform>; private macro!: THREE.WebGLRenderTarget; private soft!: THREE.WebGLRenderTarget; private shade!: THREE.WebGLRenderTarget; private shadeMat!: THREE.ShaderMaterial; private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); private readonly scene = new THREE.Scene(); private readonly cam = new THREE.Camera();
  private mask: THREE.DataTexture | null = null; private readonly lit = new THREE.Vector3(9, 9, 9); private tex!: THREE.DataTexture; private readonly frustum = new THREE.Frustum(); private readonly box = new THREE.Box3(); private readonly m4 = new THREE.Matrix4(); private count = 0; private focusSun = 1; private clock = 0; private readonly grid: Grid; private readonly ends: readonly number[]; private readonly atm: Atmosphere;

  constructor(grid: Grid, atm: Atmosphere) { this.grid = grid; this.atm = atm; this.ends = RIM!.to; }
  *raise(rough: number, region: RegionId, high: boolean, r: THREE.WebGLRenderer, mats: GroundMaterials): Steps {
    const { grid, atm } = this, rim = RIM!; const made = grid.made, LAND_GLSL = landGlsl(made), TILE_GLSL = tileGlsl(made), TILE_VERT = tileVert(made), n = grid.n, m = grid.rows, M = high ? 32 : 18, wide = n > m; this.cols = wide ? 3 : 1; this.rows = wide ? 2 : 1;
    dotsTex ??= (() => { const t = new THREE.DataTexture(DOTS, 256, 256, THREE.RedFormat, THREE.FloatType); t.needsUpdate = true; return t; })();
    // Half the bytes will do for a wide, low country.
    const half = THREE.DataUtils.toHalfFloat, d = wide ? new Uint16Array(n * m * 2) : new Float32Array(n * m * 2); for (let i = 0; i < n * m; i++) { if (!(i & 65535)) yield; const f = made ? grid.flow[i] : clamp(grid.flow[i] / 620, 0, 1); d[i * 2] = wide ? half(grid.h[i]) : grid.h[i]; d[i * 2 + 1] = wide ? half(f) : f; }
    this.tex = new THREE.DataTexture(d, n, m, THREE.RGFormat, wide ? THREE.HalfFloatType : THREE.FloatType); this.tex.needsUpdate = true;
    this.quad.frustumCulled = false; this.scene.add(this.quad);
    const S = (high ? 2048 : 1024) * (wide ? (high ? 2 : 2.25) : 1), T = Math.round((S * m) / n), edge = THREE.MirroredRepeatWrapping, tile = { wrapS: edge, wrapT: edge, depthBuffer: false } as const;
    this.soft = new THREE.WebGLRenderTarget(n, m, { ...tile, type: THREE.HalfFloatType, format: THREE.RGFormat, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.macro = new THREE.WebGLRenderTarget(S, T, { ...tile, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: high ? 8 : 4 });
    this.shade = new THREE.WebGLRenderTarget(S >> 1, T >> 1, { ...tile, format: THREE.RedFormat, minFilter: THREE.LinearFilter });
    const base = { ...stripUniforms(AIRFIELDS), uGrid: { value: this.tex }, uDots: { value: dotsTex }, uLand: { value: new THREE.Vector4(n, grid.cell, grid.half, rough) }, uLandH: { value: new THREE.Vector3(grid.half, grid.halfZ, grid.open ? 0 : 1) }, uRimA: { value: new THREE.Vector4(...rim.from) }, uRimB: { value: new THREE.Vector4(...rim.to) }, uRimY: { value: rim.bed } }, mk = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string) => new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms, vertexShader: QUAD, fragmentShader: `precision highp float; varying vec2 vUv; ${fragmentShader}` });
    const copy = mk(base, made ? `${LAND_GLSL} void main(){ vec2 p = (vUv * 2.0 - 1.0) * uLandH.xy; gl_FragColor = vec4(landHeight(p), texelFetch(uGrid, ivec2(gl_FragCoord.xy), 0).g, 0.0, 1.0); }` : 'precision highp sampler2D; uniform sampler2D uGrid; void main(){ gl_FragColor = vec4(texelFetch(uGrid, ivec2(gl_FragCoord.xy), 0).rg, 0.0, 1.0); }'); yield* this.bake(r, copy, this.soft); copy.dispose();
    // Once: slope, how much of the sky each spot sees, and where water gathers.
    const bake = mk({ ...base, uSoft: { value: this.soft.texture } }, `${LAND_GLSL} uniform sampler2D uSoft; void main(){ vec2 p = (vUv * 2.0 - 1.0) * uLandH.xy; float e = ${((grid.half * 2) / S).toFixed(3)}, h = landHeight(p); vec2 g = vec2(landHeight(p + vec2(e, 0.0)) - landHeight(p - vec2(e, 0.0)), landHeight(p + vec2(0.0, e)) - landHeight(p - vec2(0.0, e))) / (2.0 * e); vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
      float sky = 0.0; h = max(h, 0.0); for (int i = 0; i < 12; i++) { float a = float(i) * 0.5236 + 0.13, top = 0.0; vec2 d = vec2(cos(a), sin(a)); float r = 22.0; for (int j = 0; j < 7; j++) { float t = textureLod(uSoft, vUv + d * r / (2.0 * uLandH.xy), max(0.0, log2(r / 90.0))).r; top = max(top, (t - h - 2.0) / r); r *= 2.0; } float s = top * top / (1.0 + top * top); sky += 1.0 - s; }
      gl_FragColor = vec4(N.xz * 0.5 + 0.5, sky / 12.0, textureLod(uSoft, vUv, 0.0).g${made ? ' * 0.5 + 0.5' : ''}); }`); yield* this.bake(r, bake, this.macro, high && wide ? 24 : 8); bake.dispose();
    // Now and then: which slopes the sun reaches, with the soft edge that distance gives a shadow.
    this.shadeMat = mk({ uSoft: { value: this.soft.texture }, uHalf: { value: new THREE.Vector2(grid.half, grid.halfZ) }, uSun: { value: new THREE.Vector3() } }, `uniform sampler2D uSoft; uniform vec2 uHalf; uniform vec3 uSun; void main(){ float h = max(textureLod(uSoft, vUv, 0.0).r, 0.0) + 2.5, l = max(length(uSun.xz), 1e-3), up = uSun.y / l, clear = 1.0, d = 18.0; vec2 dir = uSun.xz / l / (2.0 * uHalf);
      for (int i = 0; i < ${high ? 90 : 60}; i++) { float y = h + d * up; if (y > 1300.0 || d > 7000.0) break; float t = textureLod(uSoft, vUv + dir * d, clamp(log2(d / 700.0), 0.0, 2.0)).r; clear = min(clear, (y - t) / (3.0 + d * 0.022)); d += max(${high ? '16.0' : '22.0'}, d * ${high ? '0.055' : '0.085'}); }
      gl_FragColor = vec4(smoothstep(-0.6, 0.9, clear) * smoothstep(-0.03, 0.02, uSun.y)); }`);

    if (calm.on) { this.shadeMat.uniforms.uSun.value.copy(atm.u.uSunDir.value); yield* this.bake(r, this.shadeMat, this.shade); }
    // Highest and lowest ground under every tile, level by level.
    let c = LEAF * this.cols, e = LEAF * this.rows; const step = n / c, lo = new Float32Array(c * e).fill(1e9), hi = new Float32Array(c * e).fill(-1e9);
    for (let j = 0; j < m; j++) { if (!(j & 31)) yield; for (let i = 0; i < n; i++) { const q = j * n + i, v = grid.h[q] + (made ? Math.max(0, grid.flow[q]) * (DUNE.high + 4) : 0); for (const b of [Math.max(0, Math.floor((j - 1) / step)), Math.min(e - 1, Math.floor((j + 1) / step))]) for (const a of [Math.max(0, Math.floor((i - 1) / step)), Math.min(c - 1, Math.floor((i + 1) / step))]) { const k = b * c + a; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; } } }
    this.min.push(lo); this.max.push(hi);
    for (let l = 1; l < LEVELS; l++) { yield; const p = c; c >>= 1; e >>= 1; const A = new Float32Array(c * e), B = new Float32Array(c * e), a = this.min[l - 1], b = this.max[l - 1]; for (let j = 0; j < e; j++) for (let i = 0; i < c; i++) { const q = [j * 2 * p + i * 2, j * 2 * p + i * 2 + 1, (j * 2 + 1) * p + i * 2, (j * 2 + 1) * p + i * 2 + 1]; A[j * c + i] = Math.min(...q.map((k) => a[k])); B[j * c + i] = Math.max(...q.map((k) => b[k])); } this.min.push(A); this.max.push(B); }
    this.range = Array.from({ length: LEVELS + 1 }, (_, l) => (high ? 460 : 330) * 2 ** l);

    yield; const pos: number[] = [], idx: number[] = []; for (let j = 0; j <= M; j++) for (let i = 0; i <= M; i++) pos.push(i / M, 0, j / M);
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { const a = j * (M + 1) + i, b = a + 1, e = a + M + 1, f = e + 1; if ((i + j) % 2) idx.push(a, e, b, b, e, f); else idx.push(a, f, b, a, e, f); }
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); this.geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); this.geo.setIndex(idx);
    this.tiles = new THREE.InstancedBufferAttribute(new Float32Array(1400 * 4), 4); this.tiles.setUsage(THREE.DynamicDrawUsage); this.geo.setAttribute('aTile', this.tiles); this.geo.instanceCount = 0;
    // Which cells are wood, town, marsh and sand, where a map says so.
    if (ground.length === n * m && region === 'schlei') { const k = new Uint8Array(n * m * 4); for (let i = 0; i < n * m; i++) { if (!(i & 131071)) yield; if (ground[i]) k[i * 4 + ground[i] - 1] = 255; } this.mask = new THREE.DataTexture(k, n, m); this.mask.wrapS = this.mask.wrapT = THREE.MirroredRepeatWrapping; this.mask.magFilter = THREE.LinearFilter; this.mask.minFilter = THREE.LinearMipmapLinearFilter; this.mask.generateMipmaps = true; this.mask.needsUpdate = true; }
    this.u = { ...base, uMask: { value: this.mask }, uM: { value: M }, uEye: { value: new THREE.Vector3() }, uMacro: { value: this.macro.texture } };
    this.mesh = new THREE.Mesh(this.geo, mats.land(this.u, TILE_GLSL, TILE_VERT)); this.mesh.frustumCulled = false; this.mesh.receiveShadow = high; this.mesh.matrixAutoUpdate = false;
    const F = FAR[region], col = (k: number) => { const q = new THREE.Color(F[k]); return `vec3(${q.r.toFixed(4)}, ${q.g.toFixed(4)}, ${q.b.toFixed(4)})`; };
    const far = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({ uniforms: { ...this.u, ...atm.u }, vertexShader: `varying vec3 vWp; ${TILE_GLSL} void main(){ ${TILE_VERT} gl_Position = projectionMatrix * viewMatrix * vec4(vWp, 1.0); }`, fragmentShader: `varying vec3 vWp; uniform sampler2D uMacro, uShade; uniform vec3 uShadeK, uLandH, uSunCol, uSunDir, uSkyLight; uniform float uCover; ${PANO_GLSL} ${FOG_GLSL} ${HAZE_GLSL}
      void main(){ if (vWp.y < 0.0) discard; vec2 mu = (vWp.xz + uLandH.xy) / (2.0 * uLandH.xy); if (uLandH.z < 0.5) mu.x = min(mu.x, 0.9999); vec4 M = texture2D(uMacro, mu); vec2 g = (M.xy * 2.0 - 1.0) * (1.0 - 2.0 * mod(floor(mu), 2.0)); vec3 N = vec3(g.x, sqrt(max(0.02, 1.0 - dot(g, g))), g.y); float sl = length(g) / N.y;
        vec3 c = mix(${col(0)}, ${col(1)}, smoothstep(1.3, 0.8, sl)); c = mix(c, ${col(2)}, smoothstep(1.8, 1.2, sl) * smoothstep(${(F[4] + 80).toFixed(1)}, ${(F[4] - 80).toFixed(1)}, vWp.y)); c = mix(c, ${col(3)}, smoothstep(${(F[5] - 60).toFixed(1)}, ${(F[5] + 100).toFixed(1)}, vWp.y) * smoothstep(1.4, 0.8, sl));
        c *= uSunCol * 0.318 * max(0.0, dot(N, uSunDir)) * shadeAt(uShade, vWp.xz * uShadeK.xz) * (1.0 - 0.95 * smoothstep(0.55, 1.0, uCover)) + uSkyLight * M.z; vec3 V = vWp - cameraPosition; gl_FragColor = vec4(mix(c, hazeAt(normalize(V)), fogAmount(length(V))), 1.0); }` })); far.frustumCulled = false; this.mirror.add(far);
  }
  /** From now on the water and the air know of it. */
  show() { const { atm, grid } = this; atm.u.uShade.value = this.shade.texture; atm.u.uShadeK.value.set(1 / (2 * grid.half), 1, 1 / (2 * grid.halfZ)); atm.farLand = this.mirror; }
  /** Paint a picture of the land once; at sea in strips, a strip for every picture on the screen. */
  private *bake(r: THREE.WebGLRenderer, m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget, strips = 1): Steps {
    if (!calm.on) { this.pass(r, m, to); return; } this.quad.material = m; yield* compiled(r, this.scene, this.cam, to); const mips = to.texture.generateMipmaps, h = Math.ceil(to.height / strips); to.texture.generateMipmaps = false; to.scissorTest = true;
    for (let i = 0; i < strips; i++) { if (i === strips - 1) to.texture.generateMipmaps = mips; to.scissor.set(0, i * h, to.width, h); this.pass(r, m, to); yield true; } to.scissorTest = false; to.scissor.set(0, 0, to.width, to.height);
  }
  private pass(r: THREE.WebGLRenderer, m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget) { const old = r.getRenderTarget(); this.quad.material = m; r.setRenderTarget(to); r.render(this.scene, this.cam); r.setRenderTarget(old); }

  private bend = 0;
  private pick(level: number, i: number, j: number) {
    // Tiles past the edge are mirror images of those inside.
    const c = (LEAF >> level) * this.cols, e0 = (LEAF >> level) * this.rows, { grid } = this, wrap = (k: number, c: number) => { const q = ((k % (2 * c)) + 2 * c) % (2 * c); return q < c ? q : 2 * c - 1 - q; }, k = wrap(j, e0) * c + wrap(grid.open ? Math.min(i, c - 1) : i, c), hi = this.max[level][k] + 12; if (hi < 8.5) return;
    const s = (grid.half * 2) / c, x = i * s - grid.half, z = j * s - grid.halfZ, [W, E, N, S] = this.ends; if (x + s < -W - 350 || x > E + 350 || z + s < -N - 350 || z > S + 350) return; const e = this.u.uEye.value, dx = Math.max(x - e.x, 0, e.x - x - s), dz = Math.max(z - e.z, 0, e.z - z - s), d = Math.sqrt(dx * dx + dz * dz + e.y * e.y);
    { const f = dx + dz + s * 1.5; this.box.min.set(x, -hi - this.bend * f * f, z); } this.box.max.set(x + s, hi, z + s); if (!this.frustum.intersectsBox(this.box)) return;
    if (level > 0 && d < this.range[level - 1]) { for (let q = 0; q < 4; q++) this.pick(level - 1, i * 2 + (q & 1), j * 2 + (q >> 1)); return; }
    if (this.count < 1400) (this.tiles.array as Float32Array).set([x, z, s, this.range[level]], this.count++ * 4);
  }
  /** Choose the tiles for this view and follow the sun. */
  update(cam: THREE.PerspectiveCamera, r: THREE.WebGLRenderer) {
    cam.updateMatrixWorld(); this.u.uEye.value.setFromMatrixPosition(cam.matrixWorld); this.frustum.setFromProjectionMatrix(this.m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    this.bend = bendOf(cam); this.count = 0; for (let j = -1; j <= this.rows; j++) for (let i = -1; i <= this.cols; i++) this.pick(LEVELS - 1, i, j);
    this.geo.instanceCount = this.count; this.tiles.clearUpdateRanges(); this.tiles.addUpdateRange(0, this.count * 4); this.tiles.needsUpdate = true; this.mesh.visible = this.count > 0;
    const s = this.atm.u.uSunDir.value; if (this.lit.distanceToSquared(s) > 3e-5) { this.lit.copy(s); this.shadeMat.uniforms.uSun.value.copy(s); this.pass(r, this.shadeMat, this.shade); this.clock = 0; }
    // The boats' own light: is the sun behind a mountain where they are?
    const f = this.atm.focus; if (this.clock-- <= 0) { this.clock = 20; this.focusSun = this.sunAt(f.x, f.z); }
  }
  get sunHere() { return this.focusSun; }
  /** Share of the sun that gets past the mountains at a point on the water. */
  sunAt(x: number, z: number): number {
    const s = this.atm.u.uSunDir.value, l = Math.max(1e-3, Math.hypot(s.x, s.z)), o: Sample = { h: 0, gx: 0, gz: 0 }; let clear = 1;
    for (let d = 25; d < 7000; d *= 1.09) { const y = 3 + (d * s.y) / l; if (y > 1300 || Math.abs(x + (s.x / l) * d) > this.grid.half || Math.abs(z + (s.z / l) * d) > this.grid.halfZ) break; clear = Math.min(clear, (y - (this.grid.made ? terrainHeight(x + (s.x / l) * d, z + (s.z / l) * d) : this.grid.at(x + (s.x / l) * d, z + (s.z / l) * d, o).h)) / (3 + d * 0.022)); }
    return smooth(-0.6, 0.9, clear);
  }
  get triangles() { return (this.count * this.geo.index!.count) / 3; }
  dispose() {
    if (this.atm.farLand === this.mirror || !this.shade) { this.atm.u.uShade.value = this.atm.noShade; this.atm.farLand = null; this.atm.landSun = 1; } this.geo.dispose(); for (const t of [this.tex, this.mask, this.macro, this.soft, this.shade, this.shadeMat, this.quad.geometry, this.mesh?.material as THREE.Material | undefined]) t?.dispose(); this.mirror.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) (m.material as THREE.Material).dispose(); });
  }
}
