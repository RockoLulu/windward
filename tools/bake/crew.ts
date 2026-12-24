/**
 * Builds the sailors in public/crew from CC0 MakeHuman assets (https://static.makehumancommunity.org).
 * node tools/bake/crew.ts <assets dir> [name ...]
 * <assets dir> holds mh/ (base.obj, default.mhskel, default_weights.mhw, *.target) and sys/ (the unpacked makehuman_system_assets pack).
 */
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
// @ts-expect-error three ships this module without types
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { BONES, Body, NB, add, cross, dot, fit, norm, sub, type V3 } from './mh.ts';
import { Bvh, neighbours, normals, pack, smooth, type Rect } from './geom.ts';

const [assets, ...only] = process.argv.slice(2), OUT = new URL('../../public/crew/', import.meta.url).pathname, SYS = `${assets}/sys`;
mkdirSync(OUT, { recursive: true });
const hex = (h: number): V3 => [16, 8, 0].map((s) => { const c = ((h >> s) & 255) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as V3;

interface Part { name: string; kind: number; v: Float64Array; w: Float32Array; uv: Float64Array; tri: number[]; a?: Float32Array; /** per triangle material class */ cls?: Uint8Array; albedo?: string; normal?: string; col: V3[]; tint: number[]; clamp?: [number, number]; r?: number[]; p?: number[]; q?: number[]; density: number; hair?: boolean }

interface Look {
  shape: Record<string, number>; skin: string; tone: number; eyes: string; hair?: [string, number, number]; cap?: { col: number; tint: number }; shades?: boolean;
  /** Dinghies: a full wetsuit or a long john over a rash top, with neoprene boots. Keelboats: salopettes under a waterproof jacket or over a fleece, with deck boots. */
  kit: 'steamer' | 'longjohn' | 'jacket' | 'fleece';
  /** Warm waters: a shorty or short john with short sleeves, or a polo (jacket) or T-shirt (fleece) over shorts, and low shoes. */
  warm?: boolean;
  /** Wetsuit: suit, panels, rash top. Otherwise: top, its shoulders, salopettes, their reinforcements. `tints` says which take the boat's accent. */
  cols: number[]; tints: number[]; /** upper, sole; none: barefoot (warm kits) */ boots?: [number, number]; vest?: 'foam' | 'inflatable'; vestCol?: number; glove?: boolean;
}
const M = (race: string, sex: string, o: { muscle?: number; tall?: number; old?: number; mix?: [string, number]; ideal?: number }) => {
  const m = o.muscle ?? 0.3, old = o.old ?? 0, r: Record<string, number> = {}, put = (k: string, v: number) => { if (v) r[k] = (r[k] ?? 0) + v; };
  const [r2, k2] = o.mix ?? [race, 0];
  put(`${race}-${sex}-young`, (1 - old) * (1 - k2)); put(`${r2}-${sex}-young`, (1 - old) * k2); if (old) put(`${race}-${sex}-old`, old);
  put(`universal-${sex}-young-averagemuscle-averageweight`, (1 - m) * (1 - old)); put(`universal-${sex}-young-maxmuscle-averageweight`, m * (1 - old)); if (old) put(`universal-${sex}-old-averagemuscle-averageweight`, old);
  put(`${sex}-young-averagemuscle-averageweight-maxheight`, o.tall ?? 0.2); put(`${sex}-young-averagemuscle-averageweight-idealproportions`, o.ideal ?? 0.5);
  return r;
};
const LOOKS: Record<string, Look> = {
  // Dinghy sailors.
  d1: { shape: M('caucasian', 'male', { muscle: 0.5, tall: 0 }), skin: 'young_caucasian_male/young_lightskinned_male_diffuse', tone: 0xf6e8de, eyes: 'blue', hair: ['short02', 0x4a3424, 0.6], cap: { col: 0xe6e4dc, tint: 0 }, shades: true, kit: 'steamer', cols: [0x15171b, 0xc4c4c4, 0x15171b], tints: [0, 1, 0], boots: [0x16181b, 0x3a3d42], vest: 'foam' },
  d2: { shape: M('caucasian', 'female', { muscle: 0.5, tall: 0 }), skin: 'young_caucasian_female/young_lightskinned_female_diffuse', tone: 0xf8eae0, eyes: 'green', hair: ['ponytail01', 0x7a5a38, 0.45], cap: { col: 0xd8d8d8, tint: 1 }, shades: true, kit: 'longjohn', cols: [0x15171b, 0x3b4149, 0xdfe2e4], tints: [0, 0, 0], boots: [0x16181b, 0x3a3d42], vest: 'foam' },
  d3: { shape: M('african', 'male', { muscle: 0.6, tall: 0, mix: ['caucasian', 0.2] }), skin: 'young_african_male/young_darkskinned_male_diffuse', tone: 0xffffff, eyes: 'brown', kit: 'steamer', cols: [0x17191e, 0x2b6a9c, 0x17191e], tints: [0, 0, 0], boots: [0x16181b, 0x3a3d42], vest: 'foam', shades: true },
  // Keelboat crews.
  k1: { shape: M('caucasian', 'male', { muscle: 0.2, tall: 0, old: 0.45 }), skin: 'middleage_caucasian_male/middleage_lightskinned_male_diffuse', tone: 0xf4eae8, eyes: 'grey', hair: ['short02', 0x8f8a83, 0.95], cap: { col: 0x1b2a44, tint: 0 }, shades: true, kit: 'jacket', cols: [0xd0d0d0, 0x1d2430, 0x24272c, 0x121417], tints: [1, 0, 0, 0], boots: [0x23262b, 0xd8d8d4], vest: 'inflatable', vestCol: 0x23262b },
  k2: { shape: M('caucasian', 'female', { muscle: 0.4, tall: 0, mix: ['asian', 0.25] }), skin: 'young_caucasian_female2/young_lightskinned_female_diffuse2', tone: 0xf6e6da, eyes: 'brownlight', hair: ['ponytail01', 0x3a2a20, 0.6], cap: { col: 0xeeece4, tint: 0 }, shades: true, kit: 'fleece', cols: [0xb9bec4, 0x27344c, 0x22252a, 0x101215], tints: [0, 0, 0, 0], boots: [0x2a3140, 0xd8d8d4], vest: 'inflatable', vestCol: 0xa3202a, glove: true },
  k3: { shape: M('african', 'male', { muscle: 0.45, tall: 0 }), skin: 'young_african_male/young_darkskinned_male_diffuse', tone: 0xffffff, eyes: 'brown', kit: 'jacket', cols: [0xdfe1e1, 0xd0d0d0, 0x1c2638, 0x10151f], tints: [0, 1, 0, 0], boots: [0x23262b, 0xd8d8d4], vest: 'inflatable', vestCol: 0x23262b, shades: true, glove: true },
  k4: { shape: M('asian', 'male', { muscle: 0.35, tall: 0, mix: ['caucasian', 0.2] }), skin: 'young_asian_male/young_lightskinned_male_diffuse3', tone: 0xf2eae4, eyes: 'brown', hair: ['short01', 0x1a1614, 0.5], kit: 'fleece', cols: [0x22304a, 0x161f30, 0x8f959b, 0x34383e], tints: [0, 0, 0, 0], boots: [0x23262b, 0xd8d8d4], vest: 'inflatable', vestCol: 0x1f3f7a, cap: { col: 0xd8d8d8, tint: 1 }, glove: true },
};

/** The same people in warm waters (name + 'w'). Keelboats: shirt, its collar, shorts. */
const WARM: Record<string, Partial<Look>> = {
  d1: { boots: [0xc9c4b6, 0xe8e6e0] },
  d2: { boots: [0xe6e2d8, 0xeceae4] },
  d3: { boots: [0xd5d0c2, 0xe8e6e0] },
  k1: { cols: [0xd0d0d0, 0xf1f1ee, 0xb7a784, 0x8a7d60], tints: [1, 0, 0, 0], boots: [0xc7bda6, 0xe9e6de] },
  k2: { cols: [0xf0eee8, 0xf0eee8, 0x27344c, 0x161c28], boots: [0xe3dfd4, 0xeceae4] },
  k3: { cols: [0x1f7f86, 0xf1f1ee, 0xc9bda0, 0x8a7d60], boots: undefined },
  k4: { cols: [0x2a3b5c, 0x2a3b5c, 0xaeb4b8, 0x5b6066], tints: [0, 0, 0, 0], boots: [0x2a3140, 0xe6e4de] },
};
for (const [k, o] of Object.entries(WARM)) LOOKS[k + 'w'] = { ...LOOKS[k], ...o, warm: true };

const bary = (p: Part, tri: number, u: number, v: number): Float32Array => { const o = new Float32Array(NB), t = [p.tri[tri * 6], p.tri[tri * 6 + 2], p.tri[tri * 6 + 4]], k = [1 - u - v, u, v]; for (let i = 0; i < 3; i++) for (let q = 0; q < NB; q++) o[q] += p.w[t[i] * NB + q] * k[i]; return o; };
const vtri = (p: Part) => { const t = new Int32Array(p.tri.length / 2); for (let i = 0; i < t.length; i++) t[i] = p.tri[i * 2]; return t; };

/** Several parts as one ray target. */
class Target {
  private readonly src: { p: Part; tri: number }[] = []; readonly bvh: Bvh;
  constructor(parts: Part[], keep: (p: Part, tri: number) => boolean) {
    const pos: number[] = [], tri: number[] = [];
    for (const p of parts) { const o = pos.length / 3; for (const x of p.v) pos.push(x); for (let i = 0; i < p.tri.length / 6; i++) if (keep(p, i)) { tri.push(o + p.tri[i * 6], o + p.tri[i * 6 + 2], o + p.tri[i * 6 + 4]); this.src.push({ p, tri: i }); } }
    this.bvh = new Bvh(Float64Array.from(pos), tri);
  }
  hit(o: V3, d: V3, far = true, tmax = 0.45) { /* the mesh is mirrored about x = 0: stay off that edge */ const h = this.bvh.cast([o[0] + 0.0007, o[1] + 0.0003, o[2] + 0.0002], d, tmax, far); if (!h) return null; const s = this.src[h.tri]; return { t: h.t, p: add(o, d, h.t), w: bary(s.p, s.tri, h.u, h.v) }; }
}
/** Rows × columns of points as a part. */
function sheet(name: string, kind: number, rows: number, cols: number, at: (r: number, c: number) => { p: V3; w: Float32Array; uv: [number, number]; a: number[] }, o: Partial<Part>): Part {
  const v = new Float64Array(rows * cols * 3), w = new Float32Array(rows * cols * NB), uv = new Float64Array(rows * cols * 2), a = new Float32Array(rows * cols * 4), tri: number[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const i = r * cols + c, q = at(r, c); v.set(q.p, i * 3); w.set(q.w, i * NB); uv.set(q.uv, i * 2); a.set(q.a, i * 4); }
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) { const i = r * cols + c, j = i + cols; tri.push(i, i, i + 1, i + 1, j, j, i + 1, i + 1, j + 1, j + 1, j, j); }
  return { name, kind, v, w, uv, tri, a, col: [[1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1]], tint: [0, 0, 0, 0], density: 1, ...o };
}
const flip = (p: Part) => { for (let i = 0; i < p.tri.length; i += 6) { [p.tri[i + 2], p.tri[i + 4]] = [p.tri[i + 4], p.tri[i + 2]]; [p.tri[i + 3], p.tri[i + 5]] = [p.tri[i + 5], p.tri[i + 3]]; } return p; };
/** Make the winding face away from a point inside the shape. */
const outward = (p: Part, c: (q: V3) => V3) => { let s = 0; for (let i = 0; i < p.tri.length; i += 6) { const P = [0, 2, 4].map((k) => { const j = p.tri[i + k] * 3; return [p.v[j], p.v[j + 1], p.v[j + 2]] as V3; }), n = cross(sub(P[1], P[0]), sub(P[2], P[0])); s += dot(n, sub(P[0], c(P[0]))); } return s < 0 ? flip(p) : p; };
const one = (b: string) => { const w = new Float32Array(NB); w[BONES.indexOf(b)] = 1; return w; };
const lerp = (a: number, b: number, k: number) => a + (b - a) * k, sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function build(L: Look) {
  const b = new Body(`${assets}/mh`); b.morph(L.shape); b.grip(0.92);
  const J = b.pivots(), parts: Part[] = [], n0 = 13380, col0: V3[] = [[1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1]];
  const W = (i: number, ...n: string[]) => n.reduce((s, k) => s + b.w[i * NB + BONES.indexOf(k)], 0);
  const wet = L.kit === 'steamer' || L.kit === 'longjohn', warm = !!L.warm, cutA = 0.29, cutY = J.shinL[1] + 0.08, armW = (w: ArrayLike<number>, i: number) => { let q = 0; for (const s of ['L', 'R']) for (const k of ['arm', 'fore', 'twist', 'hand']) q += w[i * NB + BONES.indexOf(k + s)]; return q; };
  /** 0 at the shoulder, 0.5 at the elbow, 1 at the wrist. */
  const along = (p: V3) => { const s = p[0] > 0 ? 'L' : 'R', q = (a: V3, b: V3) => dot(sub(p, a), sub(b, a)) / dot(sub(b, a), sub(b, a)), u = q(J['arm' + s], J['fore' + s]); return u < 1 ? Math.max(0, u) * 0.5 : 0.5 + 0.5 * Math.min(1.2, Math.max(0, q(J['fore' + s], J['hand' + s]))); };
  const at = (p: Part, i: number): V3 => [p.v[i * 3], p.v[i * 3 + 1], p.v[i * 3 + 2]];

  // --- body
  const hide = new Set<number>(), body: Part = { name: 'body', kind: 0, v: b.v.slice(0, n0 * 3), w: b.w.slice(0, n0 * NB), uv: b.base.vt, tri: Array.from(b.base.tri), a: new Float32Array(n0 * 4), albedo: `${SYS}/skins/${L.skin}.png`, col: [hex(L.tone), ...(wet ? L.cols.map(hex) : col0.slice(1))], tint: wet ? [0, ...L.tints] : [0, 0, 0, 0], q: [L.kit === 'longjohn' ? 1 : 0, J.shinL[1], J.hips[1], 0], r: warm ? [cutA, cutY, 0, 0] : undefined, density: 1.15 };
  const cover = new Float32Array(n0);
  for (let i = 0; i < n0; i++) {
    const y = b.v[i * 3 + 1], hd = W(i, 'head'), hn = W(i, 'handL', 'handR'), s = b.v[i * 3] > 0 ? 'L' : 'R';
    const cut = J.neck[1] + 0.042 + 0.22 * (J.neck[2] - b.v[i * 3 + 2]);
    const arms = armW(b.w, i) > 0.5, sal = arms ? along([b.v[i * 3], y, b.v[i * 3 + 2]]) : 0;
    // A shorty ends above the elbow and the knee, with its edge standing proud of the skin.
    cover[i] = wet ? sm(cut + 0.012, cut - 0.004, y) * (warm ? (arms ? sm(cutA + 0.012, cutA, sal) : 1) * sm(cutY - 0.008, cutY + 0.002, y) : 1) : 0;
    // Half-finger gloves: covered to the second knuckle.
    const kn = J['knuckle' + s], wr = J['hand' + s], ax = norm(sub(kn, wr)), al = dot(sub([b.v[i * 3], y, b.v[i * 3 + 2]], wr), ax) / Math.hypot(...sub(kn, wr));
    body.a![i * 4] = wet ? 1 + Math.min(1, armW(b.w, i)) : 0; body.a![i * 4 + 1] = wet || L.glove ? sm(0.3, 0.55, hn) * sm(1.32, 1.22, al) : 0; body.a![i * 4 + 2] = hd;
    let c = 0; for (const k of ['fore', 'shin', 'arm', 'thigh']) { const d = Math.hypot(...sub([b.v[i * 3], y, b.v[i * 3 + 2]], J[k + s])); c = Math.max(c, sm(0.15, 0.05, d)); } body.a![i * 4 + 3] = warm && arms ? Math.min(1, sal) : c;
  }
  const bt = vtri(body), N = neighbours(n0, bt);
  if (wet) {
    smooth(body.v, N, cover, 14); const nn = normals(body.v, bt);
    for (let i = 0; i < n0; i++) for (let a = 0; a < 3; a++) body.v[i * 3 + a] += nn[i * 3 + a] * (0.0045 * cover[i] + 0.0015 * body.a![i * 4 + 1]);
  }
  body.p = [0.105 * (J.armL[0] / 0.17), J.armL[1] - 0.1, J.hips[1] - 0.05, J.neck[1] + 0.042 + 0.22 * J.neck[2]];
  parts.push(body);

  // --- clothes and shoes
  const garment = (dir: string, name: string, o: Partial<Part>, keep?: (lo: V3, hi: V3, n: number) => boolean): Part => {
    const f = name ? fit(b, `${SYS}/${dir}/${name}`, name) : fit(b, `${SYS}/${dir}`, dir.split('/')[1]); f.hide.forEach((i) => hide.add(i));
    const p: Part = { name, kind: 1, v: f.v, w: f.w, uv: f.obj.vt, tri: Array.from(f.obj.tri), col: col0, tint: [0, 0, 0, 0], density: 1, albedo: `${SYS}/${dir}/${name}/${name}_diffuse.png`, ...o };
    if (keep) { const t: number[] = []; for (const isl of islands(p)) { const lo: V3 = [9, 9, 9], hi: V3 = [-9, -9, -9]; for (const q of isl) for (let k = 0; k < 3; k++) at(p, p.tri[q * 6 + k * 2]).forEach((x, a) => { lo[a] = Math.min(lo[a], x); hi[a] = Math.max(hi[a], x); }); if (keep(lo, hi, isl.length)) for (const q of isl) t.push(...p.tri.slice(q * 6, q * 6 + 6)); } p.tri = t; }
    parts.push(p); return p;
  };
  /** Open edges, each as an ordered ring of vertices. */
  const loops = (p: Part) => {
    const next = new Map<number, number>(), e = new Set<string>(), t = vtri(p); for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) e.add(`${t[i + k]},${t[i + ((k + 1) % 3)]}`);
    for (const x of e) { const [a, c] = x.split(',').map(Number); if (!e.has(`${c},${a}`)) next.set(a, c); }
    const out: number[][] = []; while (next.size) { const l: number[] = []; let i = next.keys().next().value as number; while (next.has(i)) { l.push(i); const n = next.get(i)!; next.delete(i); i = n; } out.push(l); } return out.filter((l) => l.length > 9);
  };
  const mid = (p: Part, l: number[]) => l.reduce<V3>((m, i) => add(m, at(p, i), 1 / l.length), [0, 0, 0]);
  /** Turn an open edge inwards, so cloth has thickness and nobody looks through it. */
  const hem = (p: Part, l: number[], inn: number, dir: V3, deep: number) => {
    const c = mid(p, l), n = l.length; let arc = 0;
    const g = sheet('hem', p.kind, 4, n + 1, (r, k) => { const i = l[k % n], q = at(p, i), d = norm(sub(c, q)), f = [0, 0.35, 1, 1][r]; if (r === 0 && k) arc += Math.hypot(...sub(q, at(p, l[k - 1]))); return { p: add(add(q, d, inn * f), dir, [0, -0.002, 0, deep][r]), w: p.w.slice(i * NB, i * NB + NB), uv: [r ? k * 0.012 : arc, r * 0.008], a: p.a ? [...p.a.slice(i * 4, i * 4 + 4)] : [0, 0, 0, 0] }; }, { col: p.col, tint: p.tint, p: p.p, q: p.q, density: 0.6 });
    for (let r = 1; r < 4; r++) for (let k = 0; k <= n; k++) g.uv[(r * (n + 1) + k) * 2] = g.uv[k * 2];
    // The strip continues the cloth, so it winds against the edge it starts from.
    parts.push(flip(g));
  };
  /** Push cloth out to lie over what is beneath it. */
  const over = (p: Part, under: Target, gap: number, from: (q: V3) => V3 | null, reach = 0.35) => { for (const i of new Set(vtri(p))) { const q = at(p, i), o = from(q); if (!o) continue; const d = norm(sub(q, o)), h = under.hit(o, d, true, reach); if (h && h.t + gap > Math.hypot(...sub(q, o))) p.v.set(add(o, d, h.t + gap), i * 3); } };
  const puff = (p: Part, k: (q: V3, i: number) => number, it = 0) => { const t = vtri(p), n = p.v.length / 3; if (it) { const open = new Set(loops(p).flat()); smooth(p.v, neighbours(n, t), Float32Array.from({ length: n }, (_, i) => (open.has(i) ? 0 : 1)), it); } const N = normals(p.v, t); for (const i of new Set(t)) { const g = k(at(p, i), i); for (let a = 0; a < 3; a++) p.v[i * 3 + a] += N[i * 3 + a] * g; } };
  const noArms = (p: Part, t: number) => armW(p.w, p.tri[t * 6]) + armW(p.w, p.tri[t * 6 + 2]) + armW(p.w, p.tri[t * 6 + 4]) < 1.2;
  let collar: (() => void) | null = null;
  if (!wet) {
    const C = L.cols.map(hex), jacket = L.kit === 'jacket', tuck = jacket || warm, axis = (y: number): V3 => [0, y, J.chest[2] + 0.02], T = 'male_casualsuit02', B = 'male_worksuit01';
    const top = garment('clothes', T, { kind: warm ? 11 : 9, col: [C[0], C[1], ...col0.slice(2)], tint: [L.tints[0], L.tints[1], 0, 0], normal: `${SYS}/clothes/${T}/${T}_normal.png`, p: [J.armL[1] - 0.035, 0, 0, warm ? 0.18 : jacket ? 0.7 : 0.45], density: 1.05 }, (lo) => lo[1] > J.hips[1] * 0.8);
    const wrist = (q: V3) => sm(0.8, 0.97, along(q)), base = Math.min(...[...new Set(vtri(top))].map((i) => at(top, i)[1]));
    // A waterproof is cut loose and longer than a fleece.
    // A T-shirt hangs a little loose from the body and stands off the arm; a waterproof is cut much looser.
    puff(top, (q, i) => (warm ? 0.002 + 0.004 * Math.min(1, armW(top.w, i)) : (jacket ? 0.009 : 0.001) * (1 - 0.6 * wrist(q) * Math.min(1, armW(top.w, i)))), warm ? 2 : jacket ? 3 : 0);
    const drop = warm ? 0.025 : jacket ? 0.045 : 0;
    if (tuck) for (const i of new Set(vtri(top))) { const y = top.v[i * 3 + 1]; if (armW(top.w, i) < 0.3) top.v[i * 3 + 1] -= drop * sm(base + 0.16, base, y); }
    const hemY = base - drop; top.q = [warm ? +jacket : jacket ? 0 : 1, hemY, J.armL[1], warm ? cutA : 0];
    if (warm) {
      // Short sleeves: cut the sleeve across the arm, and bring what is left of the cut triangles onto that plane.
      const gone = new Set<number>();
      for (const i of new Set(vtri(top))) if (armW(top.w, i) > 0.5) {
        const q = at(top, i), s = q[0] > 0 ? 'L' : 'R', A = norm(sub(J['fore' + s], J['arm' + s])), P0 = add(J['arm' + s], sub(J['fore' + s], J['arm' + s]), cutA / 0.5), d = dot(sub(q, P0), A);
        if (d > 0) { gone.add(i); top.v.set(add(q, A, -d), i * 3); }
      }
      const t: number[] = []; for (let i = 0; i < top.tri.length; i += 6) if (![0, 2, 4].every((k) => gone.has(top.tri[i + k]))) t.push(...top.tri.slice(i, i + 6)); top.tri = t;
    }
    top.a = new Float32Array((top.v.length / 3) * 4); for (let i = 0; i < top.v.length / 3; i++) { top.a[i * 4] = Math.min(1, armW(top.w, i)); top.a[i * 4 + 1] = along(at(top, i)); }
    const openTop = loops(top).map((l) => ({ l, get c() { return mid(top, l); } }));
    const legs = garment('clothes', B, { kind: warm ? 12 : 10, col: [C[2], C[3], hex(0x15171a), [1, 1, 1]], tint: [L.tints[2], L.tints[3], 0, 0], normal: `${SYS}/clothes/${B}/${B}_normal.png`, p: warm ? [cutY, J.hips[1], J.thighL[2], 0.5] : [J.shinL[1], J.hips[1], J.hips[2] - 0.03, 0.55], q: [J.shinL[2] + 0.012, 0, 0, 0], density: 0.95 }, (lo, _hi, n) => lo[1] < 0.2 || (!tuck && lo[1] > J.chest[1] + 0.1 && n < 700));
    legs.cls = Uint8Array.from({ length: legs.tri.length / 6 }, () => 0);
    if (tuck) {
      const t: number[] = []; for (let i = 0; i < legs.tri.length; i += 6) if ((warm || [0, 2, 4].every((k) => legs.v[legs.tri[i + k] * 3 + 1] < hemY + 0.09)) && (!warm || ([0, 2, 4].some((k) => legs.v[legs.tri[i + k] * 3 + 1] >= cutY) && [0, 2, 4].some((k) => legs.v[legs.tri[i + k] * 3 + 1] < hemY + 0.03)))) t.push(...legs.tri.slice(i, i + 6)); legs.tri = t; legs.cls = undefined;
      // Shorts end above the knee, loose round the leg.
      // The waist ends just under the shirt's hem, whatever the level of detail: anything higher is folded down onto that plane.
      if (warm) { for (let i = 0; i < legs.v.length / 3; i++) legs.v[i * 3 + 1] = Math.min(hemY + 0.03, Math.max(cutY, legs.v[i * 3 + 1])); puff(legs, (q) => 0.002 + 0.007 * sm(J.hips[1] - 0.12, cutY, q[1]), 2); }
      over(top, new Target([legs], () => true), 0.012, (q) => (q[1] < hemY + 0.11 ? axis(q[1]) : null));
    } else {
      const u = new Target([top], noArms); over(legs, u, 0.005, (q) => (q[1] < base - 0.03 ? null : q[1] < J.armL[1] - 0.09 ? axis(q[1]) : [q[0], J.armL[1] - 0.1, J.chest[2]]));
      for (const isl of islands(legs)) if (Math.min(...isl.map((q) => legs.v[legs.tri[q * 6] * 3 + 1])) > J.chest[1] + 0.05) for (const q of isl) legs.cls![q] = 1;
      // What the bib covers is never seen.
      const bib = new Target([legs], () => true), t: number[] = []; for (let i = 0; i < top.tri.length; i += 6) { const q = [0, 2, 4].map((k) => at(top, top.tri[i + k])); if (q.some((r) => r[1] < base + 0.07)) continue; if (!(noArms(top, i / 6) && q.every((r) => r[1] < J.armL[1] - 0.14 && bib.hit(r, norm([r[0], 0, r[2] - J.chest[2] - 0.02]), false, 0.05)))) t.push(...top.tri.slice(i, i + 6)); } top.tri = t;
    }
    for (const { l, c } of openTop) if (warm ? Math.abs(c[0]) > 0.1 && c[1] > J.hips[1] + 0.2 : Math.abs(c[0]) > 0.3) hem(top, l, 0.012, norm(sub(J[(warm ? 'arm' : 'fore') + (c[0] > 0 ? 'L' : 'R')], c)), 0.03); else if (tuck && c[1] < 1.1) hem(top, l, 0.014, [0, 1, 0], 0.03);
    for (const l of loops(legs)) if (mid(legs, l)[1] < (warm ? J.hips[1] - 0.2 : 0.2)) hem(legs, l, 0.012, [0, 1, 0], 0.03);
    // Stand-up collar, grown from the neckline.
    const ring = openTop.filter((q) => Math.abs(q.c[0]) < 0.05).sort((x, y) => y.c[1] - x.c[1])[0];
    if (warm) top.p![1] = ring.c[1];
    collar = () => {
      const c = ring.c, up = norm(sub(J.head, J.neck)), nT = 49, rows = jacket && !warm ? [[-0.012, 0], [0.012, 0], [0.4, 0], [0.8, 0], [0.97, 0.001], [1, 0.005], [0.95, 0.009], [0.5, 0.009], [0.05, 0.009]] : [[-0.01, 0], [0.02, 0], [0.5, 0], [0.94, 0.0005], [1, 0.0025], [0.94, 0.005], [0.4, 0.005]];
      const pts = ring.l.map((i) => { const q = sub(at(top, i), c); return { th: Math.atan2(q[0], q[2]), q, i }; }).sort((x, y) => x.th - y.th), neck = new Target([body], (p, t) => armW(p.w, p.tri[t * 6]) < 0.2);
      const pick = (th: number) => { let k = pts.findIndex((x) => x.th > th); if (k < 0) k = 0; const y = pts[k], x = pts[(k + pts.length - 1) % pts.length], span = (y.th - x.th + Math.PI * 4) % (Math.PI * 2) || 1, f = ((th - x.th + Math.PI * 4) % (Math.PI * 2)) / span; return { q: add(x.q, sub(y.q, x.q), f), i: f < 0.5 ? x.i : y.i }; };
      const g = sheet('collar', warm ? 11 : 9, rows.length, nT, (r, k) => {
        const th = -Math.PI + (k / (nT - 1)) * Math.PI * 2, s = pick(Math.min(th, Math.PI - 1e-6)), [v, inn] = rows[r], front = sm(0.5, 0, Math.abs(th)), H = warm ? lerp(jacket ? 0.034 : 0.02, jacket ? 0.022 : 0.012, sm(-1, 1, Math.cos(th))) - (jacket ? 0.008 : 0.004) * front : lerp(jacket ? 0.078 : 0.05, jacket ? 0.05 : 0.03, sm(-1, 1, Math.cos(th))) - 0.012 * front;
        const e = add(c, s.q), rad = norm([s.q[0], 0, s.q[2]]), o = add(add(c, up, H * 0.8), [0, 0, 1], -0.004), hit = neck.hit(o, rad, true, 0.14), topP = add(add(o, rad, (hit?.t ?? 0.06) + (jacket ? 0.016 : 0.009)), up, H * 0.2);
        const q = v < 0 ? add(add(e, up, v), rad, 0.002) : add(add(e, sub(topP, e), v), rad, 0.004 + 0.006 * Math.sin(Math.PI * Math.min(1, v)) - inn), w = new Float32Array(NB), sk = top.w.subarray(s.i * NB, s.i * NB + NB), kN = 0.55 * Math.max(0, v); for (let a = 0; a < NB; a++) w[a] = sk[a] * (1 - kN); w[BONES.indexOf('neck')] += kN;
        return { p: q, w, uv: [th * 0.075, r * 0.014], a: [0, 0, inn > 0.003 ? 2 : 1, v] };
      }, { col: [jacket ? C[1] : C[0], C[1], hex(0x2a2d32), [1, 1, 1]], tint: [jacket && !warm ? L.tints[1] : warm ? L.tints[1] : L.tints[0], 0, 0, 0], p: [9, 0, 0, 0], q: top.q, density: 1.1 });
      parts.push(outward(g, (q) => add(c, up, dot(sub(q, c), up))));
    };
  }
  {
    if (L.boots) {
    const boot = garment('clothes', 'shoes05', { kind: 2, col: [hex(L.boots[0]), hex(L.boots[1]), hex(0x4a4f56), [1, 1, 1]], p: [wet && !warm ? 1 : 0, J.footL[1], 0, 0], density: 0.85 }, (_lo, _hi, n) => n > 20);
    boot.a = new Float32Array((boot.v.length / 3) * 4); for (const isl of islands(boot)) if (isl.length === 252) for (const q of isl) for (const k of [0, 2, 4]) boot.a[boot.tri[q * 6 + k] * 4] = 1; // the shaft
    if (wet && !warm) {
      // Neoprene boots pull on over the suit.
      const suit = new Target([body], (p, t) => p.v[p.tri[t * 6] * 3 + 1] < 0.4), ax = (q: V3): V3 => { const s = q[0] > 0 ? 'L' : 'R', k = (q[1] - J['foot' + s][1]) / (J['shin' + s][1] - J['foot' + s][1]), o = add(J['foot' + s], sub(J['shin' + s], J['foot' + s]), k); return [o[0], q[1], o[2]]; };
      over(boot, suit, 0.0045, (q) => (q[1] > J.footL[1] + 0.05 ? ax(q) : null), 0.09); puff(boot, () => 0.0005, 2);
      for (const l of loops(boot)) if (mid(boot, l)[1] > 0.15) hem(boot, l, 0.007, [0, -1, 0], 0.02);
    } else { const t: number[] = []; for (let i = 0; i < boot.tri.length; i += 6) if ([0, 2, 4].some((k) => boot.v[boot.tri[i + k] * 3 + 1] < J.footL[1] + 0.045)) t.push(...boot.tri.slice(i, i + 6)); boot.tri = t; puff(boot, () => 0.0005, 2); }
    }
  }

  // --- things worn on top, wrapped by casting rays at the clothes
  const torso = new Target(parts, (p, t) => { let s = 0; for (const k of [0, 2, 4]) { const i = p.tri[t * 6 + k]; for (const q of ['armL', 'armR', 'foreL', 'foreR', 'handL', 'handR', 'twistL', 'twistR', 'head', 'shinL', 'shinR']) s += p.w[i * NB + BONES.indexOf(q)]; } return s < 1.1; });
  const cz = (y: number) => { const f = torso.hit([0, y, J.chest[2]], [0, 0, 1]), k = torso.hit([0, y, J.chest[2]], [0, 0, -1]); return f && k ? (f.p[2] + k.p[2]) / 2 : J.chest[2]; };
  const shY = J.armL[1];
  const ribbon = (name: string, key: { o: V3; d: V3 }[], width: (s: number) => number, thick: (s: number) => number, belt: boolean, o: Partial<Part>, closed = false) => {
    const nS = belt ? 56 : 48, cols = [-1, -0.94, -0.7, -0.35, 0, 0.35, 0.7, 0.94, 1], rows: { o: V3; d: V3; p: V3; w: Float32Array }[] = [];
    for (let i = 0; i <= nS; i++) { const s = (i / nS) * (key.length - 1), k = Math.min(key.length - 2, Math.floor(s)), f = s - k, g = belt ? f : f, O = add(key[k].o, sub(key[k + 1].o, key[k].o), g), D = norm(add(key[k].d, sub(key[k + 1].d, key[k].d), g)), h = torso.hit(O, D); rows.push({ o: O, d: D, p: h?.p ?? add(O, D, 0.12), w: h?.w ?? one('chest') }); }
    const wrap = (i: number) => (closed ? (i + nS) % nS : Math.min(nS, Math.max(0, i)));
    let len0 = 0; const arc = [0]; for (let i = 1; i <= nS; i++) arc.push(len0 += Math.hypot(...sub(rows[i].p, rows[i - 1].p)));
    const pts = rows.map((r, i) => { const T = norm(sub(rows[wrap(i + 1)].p, rows[wrap(i - 1)].p)), S = norm(cross(T, r.d)), wd = width(i / nS) / 2; return cols.map((c) => { const h = torso.hit(add(r.o, S, c * wd), r.d); return { h: h ? h.t : null, S, wd, o: add(r.o, S, c * wd), d: r.d, w: h?.w ?? r.w, t0: Math.hypot(...sub(r.p, r.o)) }; }); });
    // Bridge hollows: a stuffed tube does not follow every crease beneath it.
    const H = pts.map((q) => q.map((c) => c.h ?? c.t0));
    for (let it = 0; it < 6; it++) { const o = H.map((r) => r.slice()); for (let i = 0; i <= nS; i++) for (let j = 0; j < cols.length; j++) { const l = [o[wrap(i - 1)][j], o[wrap(i + 1)][j], o[i][Math.max(0, j - 1)], o[i][Math.min(8, j + 1)]]; H[i][j] = Math.max(o[i][j] * 0.4 + 0.15 * (l[0] + l[1] + l[2] + l[3]), belt ? 0 : o[i][j] - 0.004); } }
    const part = sheet(name, 4, nS + 1, cols.length, (i, j) => { const q = pts[i][j], c = cols[j], e = closed ? 1 : Math.min(1, sm(0, 0.03, i / nS) * 1.2, sm(1, 0.97, i / nS) * 1.2), pr = Math.abs(c) === 1 ? -0.25 : Math.pow(Math.max(0, 1 - Math.pow(Math.abs(c), 3.2)), 0.5) * 0.92 + 0.08; return { p: add(q.o, q.d, H[i][j] + 0.003 + thick(i / nS) * pr * e), w: q.w, uv: [c * q.wd, arc[i]], a: [c, arc[i] / (belt ? 1 : len0), belt ? 1 : 0, 0] }; }, o);
    parts.push(outward(part, (q) => [0, q[1] - 0.02, J.chest[2]]));
  };
  const acc: V3 = [0.62, 0.62, 0.62];
  if (L.vest === 'foam') {
    const y0 = J.hips[1] + 0.135, yF = shY + 0.005, yS = shY - 0.17, nT = 97, nV = 22, R: number[][] = [], WW: Float32Array[][] = [], Y: number[][] = [];
    for (let r = 0; r < nV; r++) { R.push([]); WW.push([]); Y.push([]); for (let c = 0; c < nT; c++) {
      const th = (c / (nT - 1)) * Math.PI * 2, sd = Math.abs(Math.sin(th)), y1 = lerp(yF, yS, sm(0.55, 0.86, sd)) - (Math.cos(th) > 0 ? 0.035 * sm(0.28, 0, sd) : -0.01), y = lerp(y0 + 0.012 * Math.cos(th * 2), y1, r / (nV - 1)); Y[r].push(y);
      const h = torso.hit([0, y, cz(Math.min(y, shY - 0.09))], [Math.sin(th), 0, Math.cos(th)], true, 0.3); R[r].push(h?.t ?? 0.13); WW[r].push(h?.w ?? one('chest'));
    } }
    for (let it = 0; it < 10; it++) { const o = R.map((r) => r.slice()); for (let r = 0; r < nV; r++) for (let c = 0; c < nT; c++) { const C = (k: number) => (k + nT - 1) % (nT - 1), a = (o[r][C(c - 1)] + o[r][C(c + 1)] + o[Math.max(0, r - 1)][c] + o[Math.min(nV - 1, r + 1)][c]) / 4; R[r][c] = Math.max(lerp(o[r][c], a, 0.8), o[r][c] - 0.002); } for (let r = 0; r < nV; r++) R[r][nT - 1] = R[r][0]; }
    const rows = nV + 2;
    const p = sheet('vest', 3, rows, nT, (r0, c) => {
      const r = Math.min(nV - 1, Math.max(0, r0 - 1)), th = (c / (nT - 1)) * Math.PI * 2, y = Y[r][c], h = Y[nV - 1][c] - Y[0][c], v = r / (nV - 1), e = Math.min(v, 1 - v) * h, sd = Math.abs(Math.sin(th));
      const foam = lerp(0.036, 0.011, sm(0.62, 0.9, sd)) * (Math.cos(th) > 0 ? 1 : 0.85), round = Math.sqrt(Math.max(0, 1 - (1 - Math.min(1, e / 0.028)) ** 2)), seg = 1 - 0.18 * Math.exp(-(((v - 0.36) * h) ** 2) / 0.00012), inside = r0 === 0 || r0 === rows - 1;
      const rr = R[r][c] + (inside ? -0.012 : 0.004 + foam * (0.12 + 0.88 * round) * seg), z0 = cz(Math.min(y, shY - 0.09));
      const ph = th > Math.PI ? th - Math.PI * 2 : th; return { p: [Math.sin(th) * rr, y, z0 + Math.cos(th) * rr], w: WW[r][c], uv: [c / (nT - 1) * 1.0, y], a: [ph, v, inside ? 0 : e, 0] };
    }, { col: [acc, hex(0x1b1e23), [1, 1, 1], [1, 1, 1]], tint: [1, 0, 0, 0], density: 0.95 });
    // The seam at the back needs a continuous angle.
    for (let r = 0; r < rows; r++) p.a![(r * nT + nT - 1) * 4] = 0, p.a![(r * nT) * 4] = 0;
    for (let i = 0; i < p.a!.length / 4; i++) { const c = i % nT, th = (c / (nT - 1)) * Math.PI * 2; p.a![i * 4] = th > Math.PI ? th - Math.PI * 2 : th; }
    parts.push(outward(p, (q) => [0, q[1], J.chest[2]]));
    for (const s of [-1, 1]) { const x = s * J.armL[0] * 0.56, key = Array.from({ length: 9 }, (_, i) => { const a = lerp(-0.25, Math.PI + 0.15, i / 8); return { o: [x, shY - 0.08, cz(shY - 0.1)] as V3, d: [0, Math.sin(a), Math.cos(a)] as V3 }; }); ribbon('strap' + s, key, () => 0.062, () => 0.013, false, { col: [hex(0x1b1e23), ...col0.slice(1)], p: [9, 0, 0, 0] }); }
  } else if (L.vest === 'inflatable') {
    const c1 = cz(shY - 0.1), k = J.armL[0] / 0.17, wy = lerp(J.hips[1], J.chest[1], 0.5), half: { o: V3; d: V3 }[] = [
      { o: [0.066 * k, wy + 0.045, cz(wy)], d: [0, 0, 1] }, { o: [0.072 * k, lerp(wy, shY, 0.5), c1], d: [0, 0, 1] }, { o: [0.078 * k, shY - 0.07, c1], d: [0, 0.2, 1] }, { o: [0.078 * k, shY - 0.06, c1], d: [0.05, 0.9, 0.55] }, { o: [0.072 * k, shY - 0.06, c1], d: [0.12, 1, -0.35] }, { o: [0.03 * k, shY - 0.05, c1], d: [0.1, 0.62, -0.9] }, { o: [0, shY - 0.06, c1], d: [0, 0.5, -1] }];
    const key = [...half, ...half.slice(0, -1).reverse().map((q) => ({ o: [-q.o[0], q.o[1], q.o[2]] as V3, d: [-q.d[0], q.d[1], q.d[2]] as V3 }))];
    const w = (s: number) => { const e = Math.min(s, 1 - s) * 2; return lerp(0.094, 0.05, sm(0.3, 0.8, e)); };
    ribbon('jacket', key, w, (s) => { const e = Math.min(s, 1 - s) * 2; return lerp(0.03, 0.018, sm(0.3, 0.8, e)); }, false, { col: [hex(L.vestCol!), ...col0.slice(1)], p: [0.13, 0, 0, 0] });
    ribbon('belt', Array.from({ length: 17 }, (_, i) => { const a = (i / 16) * Math.PI * 2; return { o: [0, wy + 0.02, cz(wy)] as V3, d: [Math.sin(a), 0, Math.cos(a)] as V3 }; }), () => 0.042, () => 0.005, true, { density: 0.7 }, true);
    ribbon('back', [{ o: [0, wy + 0.02, cz(wy)], d: [0, 0, -1] }, { o: [0, lerp(wy, shY, 0.5), c1], d: [0, 0, -1] }, { o: [0, shY - 0.05, c1], d: [0, 0.3, -1] }], () => 0.04, () => 0.004, true, { density: 0.7 });
  }

  collar?.();

  // --- head
  const skull = new Target([body], (p, t) => p.w[p.tri[t * 6] * NB + BONES.indexOf('head')] > 0.5);
  const eye = J.eyeL[1], F0 = skull.hit([0, eye + 0.05, J.head[2]], [0, 0, 1])!, B0 = skull.hit([0, eye + 0.05, J.head[2]], [0, 0, -1])!, C: V3 = [0, eye + 0.045, (F0.p[2] + B0.p[2]) / 2];
  const eyes = garment('eyes/low-poly', '', { kind: 8, density: 2.6 } as Partial<Part>); void eyes;
  let hair: Part | null = null;
  if (L.hair) hair = garment('hair', L.hair[0], { kind: 7, hair: true, col: [hex(L.hair[1]), ...col0.slice(1)], p: [L.hair[2], 0, 0, 0], density: 1.25 });
  if (L.cap) {
    const nT = 57, nR = 14, rim = (th: number) => { const f = Math.cos(th); return eye + (f > 0 ? lerp(0.03, 0.056, f) : lerp(0.03, 0.0, -f)); }, RR: number[][] = [], D: V3[][] = [];
    for (let r = 0; r < nR; r++) { RR.push([]); D.push([]); for (let c = 0; c < nT; c++) { const th = (c / (nT - 1)) * Math.PI * 2, e0 = Math.atan2(rim(th) - C[1], 0.095), e = lerp(e0, Math.PI / 2, r / (nR - 1)), d: V3 = [Math.sin(th) * Math.cos(e), Math.sin(e), Math.cos(th) * Math.cos(e)]; D[r].push(d); RR[r].push((skull.hit(C, d)?.t ?? 0.1) + 0.0085 + 0.007 * sm(0.1, 0.5, r / nR) * sm(1, 0.6, r / nR) * Math.max(0, Math.cos(th))); } }
    for (let r = nR - 5; r < nR; r++) { const m = RR[r].slice().sort((a, b) => a - b)[nT >> 1]; for (let c = 0; c < nT; c++) RR[r][c] = Math.min(RR[r][c], m + 0.006 * (nR - 1 - r)); }
    for (let it = 0; it < 5; it++) { const o = RR.map((r) => r.slice()); for (let r = 0; r < nR; r++) for (let c = 0; c < nT; c++) { const K = (k: number) => (k + nT - 1) % (nT - 1); RR[r][c] = Math.max(o[r][c] * 0.4 + 0.15 * (o[r][K(c - 1)] + o[r][K(c + 1)] + o[Math.max(0, r - 1)][c] + o[Math.min(nR - 1, r + 1)][c]), o[r][c] - 0.001); } for (let r = 0; r < nR; r++) RR[r][nT - 1] = RR[r][0]; }
    const H = one('head'), ca: Partial<Part> = { p: [eye + 0.083, 0, 0, 0], col: [hex(L.cap.col), hex(L.cap.tint ? 0xf4f4f0 : 0x23344f), ...col0.slice(2)], tint: [L.cap.tint, 0, 0, 0], density: 1.5 };
    const wrapTh = (c: number) => { const th = (c / (nT - 1)) * Math.PI * 2; return th > Math.PI ? th - Math.PI * 2 : th; };
    parts.push(outward(sheet('cap', 5, nR + 1, nT, (r0, c) => { const r = Math.max(0, r0 - 1), k = RR[r][c] - (r0 === 0 ? 0.004 : 0), th = (c / (nT - 1)) * Math.PI * 2; return { p: add(C, D[r][c], k), w: H, uv: [(c / (nT - 1) - 0.5) * 0.6, r0 * 0.012], a: [c === nT - 1 ? wrapTh(c) + Math.PI * 2 * (wrapTh(c) < 0 ? 0 : 0) : th > Math.PI ? th - Math.PI * 2 : th, r / (nR - 1), 0, 0] }; }, ca), () => C));
    const nb = 25, rimAt = (th: number): V3 => { const c = ((th < 0 ? th + Math.PI * 2 : th) / (Math.PI * 2)) * (nT - 1), i = Math.floor(c), f = c - i, k = lerp(RR[0][i], RR[0][(i + 1) % nT], f), d = norm(add(D[0][i], sub(D[0][(i + 1) % nT], D[0][i]), f)); return add(C, d, k - 0.002); };
    const brim = (dy: number) => sheet('brim' + dy, 5, 7, nb, (r, c) => { const q = (c / (nb - 1)) * 2 - 1, th = q * 0.98, p = rimAt(th), out = (r / 6) * 0.072 * Math.pow(Math.max(0, 1 - q ** 4), 0.55); return { p: [p[0] * (1 + out * 0.6), p[1] - out * 0.24 - 0.016 * q * q * (r / 6) + dy * (r === 6 ? 0.2 : 1), p[2] + out], w: H, uv: [q * 0.09, r * 0.012], a: [th, r / 6, 1, 0] }; }, ca);
    parts.push(outward(brim(0.0014), (q) => [q[0], q[1] - 1, q[2]]), outward(brim(-0.0014), (q) => [q[0], q[1] + 1, q[2]]));
    // Hair goes under the cap.
    if (hair) for (let i = 0; i < hair.v.length / 3; i++) {
      const q = sub([hair.v[i * 3], hair.v[i * 3 + 1], hair.v[i * 3 + 2]], C), r = Math.hypot(...q), th = Math.atan2(q[0], q[2]), t2 = th < 0 ? th + Math.PI * 2 : th, el = Math.asin(q[1] / r), e0 = Math.atan2(rim(th) - C[1], 0.095), c = Math.round((t2 / (Math.PI * 2)) * (nT - 1));
      const ri = Math.min(nR - 1, Math.max(0, Math.round(((el - e0) / (Math.PI / 2 - e0)) * (nR - 1)))), lim = RR[ri][c] - 0.004;
      const k = sm(e0 - 0.12, e0 + 0.03, el); if (r > lim && k > 0 && r < lim + 0.06) for (let a = 0; a < 3; a++) hair.v[i * 3 + a] = C[a] + q[a] * lerp(1, lim / r, k);
    }
  }
  if (L.shades) {
    const nc = 49, cc: V3 = [0, eye, C[2]], rr: number[] = []; for (let c = 0; c < nc; c++) { const ph = ((c / (nc - 1)) * 2 - 1) * 1.72, d: V3 = [Math.sin(ph), 0, Math.cos(ph)]; rr.push(Math.max(...[0.014, 0.004, -0.008].map((dy) => skull.hit([cc[0], eye + dy, cc[2]], d)?.t ?? 0.08)) + 0.004); }
    for (let it = 0; it < 12; it++) { const o = rr.slice(); for (let c = 0; c < nc; c++) rr[c] = Math.max((o[Math.max(0, c - 1)] + o[c] + o[Math.min(nc - 1, c + 1)]) / 3, o[c] - 0.0008); }
    const H = one('head');
    for (const s of [0, 1]) { const g = sheet('shades' + s, 6, 6, nc, (r, c) => { const ph = ((c / (nc - 1)) * 2 - 1) * 1.72, a = Math.abs(ph), lens = sm(1.12, 0.78, a), up = lerp(0.0035, 0.0165, lens), dn = lerp(0.0015, 0.021, lens) * lerp(0.12, 1, sm(0.03, 0.24, a)), y = lerp(-dn, up, r / 5), R = rr[c] - s * 0.0015 - 0.0035 * ((r / 5 - 0.6) ** 2) * lens; return { p: [Math.sin(ph) * R, eye + 0.002 + y, cc[2] + Math.cos(ph) * R], w: H, uv: [ph * 0.09, y], a: [ph, r / 5, 0, 0] }; }, { density: 1.2, col: [hex(0x30363c), ...col0.slice(1)], p: [s, 0, 0, 0] }); parts.push(s ? flip(outward(g, () => cc)) : outward(g, () => cc)); }
  }

  // --- drop skin nobody can see
  // Bare arms and legs are in view again where the cloth was cut short.
  if (warm) for (const i of [...hide]) { const q: V3 = [b.v[i * 3], b.v[i * 3 + 1], b.v[i * 3 + 2]]; if (armW(b.w, i) > 0.5 ? along(q) > cutA - 0.04 : q[1] < cutY + 0.05 && q[1] > (L.boots ? J.footL[1] + 0.03 : -1)) hide.delete(i); }
  const vis: number[] = []; for (let i = 0; i < body.tri.length; i += 6) if (!(hide.has(body.tri[i]) && hide.has(body.tri[i + 2]) && hide.has(body.tri[i + 4]))) vis.push(...body.tri.slice(i, i + 6)); body.tri = vis;
  for (const s of ['L', 'R']) J['palm' + s] = b.palm[s];
  return { parts, J, C };
}

function islands(p: Part): number[][] {
  const par = Int32Array.from({ length: p.uv.length / 2 }, (_, i) => i), find = (i: number): number => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  for (let i = 0; i < p.tri.length; i += 6) { const a = find(p.tri[i + 1]); par[find(p.tri[i + 3])] = a; par[find(p.tri[i + 5])] = a; }
  const m = new Map<number, number[]>(); for (let i = 0; i < p.tri.length / 6; i++) { const r = find(p.tri[i * 6 + 1]); (m.get(r) ?? m.set(r, []).get(r)!).push(i); }
  return [...m.values()];
}

function occlusion(parts: Part[], N: Float64Array[]): Float32Array[] {
  const all = new Target(parts.filter((p) => !p.hair && p.kind !== 6), () => true), dirs: V3[] = []; const K = 56;
  for (let i = 0; i < K; i++) { const z = Math.sqrt((i + 0.5) / K), a = i * 2.39996, r = Math.sqrt(1 - z * z); dirs.push([r * Math.cos(a), r * Math.sin(a), z]); }
  return parts.map((p, q) => { const o = new Float32Array(p.v.length / 3), used = new Set(p.tri.filter((_, i) => i % 2 === 0)); for (const i of used) {
    const n: V3 = [N[q][i * 3], N[q][i * 3 + 1], N[q][i * 3 + 2]], t = norm(cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n)), b = cross(n, t), P = add([p.v[i * 3], p.v[i * 3 + 1], p.v[i * 3 + 2]], n, 0.0015);
    let s = 0; for (const d of dirs) { const h = all.bvh.cast(P, [t[0] * d[0] + b[0] * d[1] + n[0] * d[2], t[1] * d[0] + b[1] * d[1] + n[1] * d[2], t[2] * d[0] + b[2] * d[1] + n[2] * d[2]], 0.4, false); if (h) s += 1 - h.t / 0.4; } o[i] = Math.max(0, 1 - s / K) ** 1.1;
  } return o; });
}

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage(); const files = new Map<string, Buffer>();
await page.route('http://bake.local/**', (r) => { const u = decodeURIComponent(new URL(r.request().url()).pathname); const b = u === '/' ? Buffer.from('<!doctype html>') : files.get(u) ?? readFileSync(u); return r.fulfill({ body: b, contentType: u === '/' ? 'text/html' : 'application/octet-stream' }); });
page.on('console', (m) => console.log('page:', m.text().slice(0, 300)));
await page.goto('http://bake.local/'); await page.addScriptTag({ content: readFileSync(new URL('./atlas.js', import.meta.url), 'utf8') });
await MeshoptSimplifier.ready;

for (const [name, L] of Object.entries(LOOKS)) {
  if (only.length && !only.includes(name)) continue;
  const { parts, J } = build(L), N = parts.map((p) => normals(p.v, vtri(p))), AO = occlusion(parts, N), body = parts[0];
  // Skin buried under foam is never seen.
  { const t: number[] = []; for (let i = 0; i < body.tri.length; i += 6) if (Math.max(AO[0][body.tri[i]], AO[0][body.tri[i + 2]], AO[0][body.tri[i + 4]]) > 0.04) t.push(...body.tri.slice(i, i + 6)); body.tri = t; }

  // --- atlas layout
  // Wide gutters, so that the small mip levels of the phone tier do not mix neighbours.
  const PAD = L.warm ? 12 : 5;
  const S = 2048, isl: { part: number; tris: number[]; u0: number; v0: number; du: number; dv: number; k: number; r: Rect }[] = [];
  parts.forEach((p, q) => { for (const t of islands(p)) {
    let u0 = 1e9, v0 = 1e9, u1 = -1e9, v1 = -1e9, a3 = 0, a2 = 0, hd = 0;
    for (const i of t) { const c = [0, 1, 2].map((k) => [p.tri[i * 6 + k * 2] * 3, p.tri[i * 6 + k * 2 + 1] * 2]); const P = c.map(([v]) => [p.v[v], p.v[v + 1], p.v[v + 2]] as V3), U = c.map(([, w]) => [p.uv[w], p.uv[w + 1]]); for (const [u, v] of U) { u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); } a3 += Math.hypot(...cross(sub(P[1], P[0]), sub(P[2], P[0]))); a2 += Math.abs((U[1][0] - U[0][0]) * (U[2][1] - U[0][1]) - (U[1][1] - U[0][1]) * (U[2][0] - U[0][0])); if (q === 0) hd += p.w[p.tri[i * 6] * NB + BONES.indexOf('head')]; }
    const head = q === 0 && hd / t.length > 0.4, k = Math.sqrt(a3 / Math.max(a2, 1e-9)) * p.density * (head ? 2.3 : 1); isl.push({ part: q, tris: t, u0, v0, du: u1 - u0, dv: v1 - v0, k, r: { w: 0, h: 0, x: 0, y: 0 } });
  } });
  let lo = 50, hi = 4000; for (let it = 0; it < 24; it++) { const f = Math.sqrt(lo * hi); for (const i of isl) { i.r.w = Math.max(3, Math.ceil(i.du * i.k * f)); i.r.h = Math.max(3, Math.ceil(i.dv * i.k * f)); } if (isl.every((i) => i.r.w < S - 12) && pack(isl.map((i) => i.r), S, PAD) <= S) lo = f; else hi = f; }
  for (const i of isl) { i.r.w = Math.max(3, Math.ceil(i.du * i.k * lo)); i.r.h = Math.max(3, Math.ceil(i.dv * i.k * lo)); } pack(isl.map((i) => i.r), S, PAD);

  // --- final vertices
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], wt: Float32Array[] = [], idx: [number[], number[]] = [[], []]; const seen = new Map<string, number>();
  const raster = parts.map(() => [] as number[]);
  for (const g of isl) { const p = parts[g.part]; for (const t of g.tris) for (let c = 0; c < 3; c++) {
    const v = p.tri[t * 6 + c * 2], w = p.tri[t * 6 + c * 2 + 1], tu = (g.r.x + ((p.uv[w * 2] - g.u0) / (g.du || 1)) * g.r.w) / S, tv = (g.r.y + ((p.uv[w * 2 + 1] - g.v0) / (g.dv || 1)) * g.r.h) / S, key = `${g.part}|${v}|${w}`;
    raster[g.part].push(tu, tv, p.v[v * 3], p.v[v * 3 + 1], p.v[v * 3 + 2], N[g.part][v * 3], N[g.part][v * 3 + 1], N[g.part][v * 3 + 2], p.uv[w * 2], p.uv[w * 2 + 1], ...(p.a ? p.a.subarray(v * 4, v * 4 + 4) : [0, 0, 0, 0]), AO[g.part][v], p.cls?.[t] ?? 0);
    let id = seen.get(key); if (id === undefined) { id = pos.length / 3; seen.set(key, id); pos.push(p.v[v * 3], p.v[v * 3 + 1], p.v[v * 3 + 2]); nor.push(N[g.part][v * 3], N[g.part][v * 3 + 1], N[g.part][v * 3 + 2]); uv.push(tu, tv); wt.push(p.w.slice(v * NB, v * NB + NB)); }
    idx[p.hair ? 1 : 0].push(id);
  } }

  files.clear();
  const spec = parts.map((p, i) => { files.set(`/part${i}`, Buffer.from(new Float32Array(raster[i]).buffer)); return { kind: p.kind, data: `/part${i}`, albedo: p.kind === 8 ? `${SYS}/eyes/materials/${L.eyes}_eye.png` : p.albedo, normal: p.normal, col: p.col, tint: p.tint, clamp: p.clamp ?? [0, 4], p: p.p ?? [0, 0, 0, 1], q: p.q ?? [0, 0, 0, 0], r: p.r ?? [0, 0, 0, 0] }; });
  const img = await page.evaluate(([s, q]) => (window as any).bake(s, q, [0.9, 0.88, 0.82]), [S, spec] as const);
  let bytes = 0; for (const [k, v] of Object.entries(img as Record<string, string>)) { const b = Buffer.from(v, 'base64'); bytes += b.length; writeFileSync(`${OUT}${name}-${k}.webp`, b); }

  // --- levels of detail over one vertex buffer
  const P32 = new Float32Array(pos), nv = pos.length / 3, att = new Float32Array(nv * 5); for (let i = 0; i < nv; i++) att.set([nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2], uv[i * 2], uv[i * 2 + 1]], i * 5);
  const lod = (ix: number[], n: number, err: number) => { const src = new Uint32Array(ix); if (ix.length <= n * 3) return src; const o: Uint32Array = (MeshoptSimplifier as any).simplifyWithAttributes(src, P32, 3, att, 5, [0.35, 0.35, 0.35, 0.6, 0.6], null, n * 3, err, [])[0]; return o; };
  const sets = [lod(idx[0], 15000, 0.01), lod(idx[1], 3200, 0.02), lod(idx[0], 4200, 0.05), lod(idx[1], 900, 0.08), lod(idx[0], 1300, 0.2), lod(idx[1], 260, 0.3)];
  // Keep only vertices some level uses, in order of first use.
  const map = new Int32Array(nv).fill(-1), order: number[] = []; for (const s of sets) for (const i of s) if (map[i] < 0) { map[i] = order.length; order.push(i); }
  if (order.length > 65535) throw new Error('too many vertices');
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (const i of order) for (let a = 0; a < 3; a++) { box[a] = Math.min(box[a], pos[i * 3 + a]); box[a + 3] = Math.max(box[a + 3], pos[i * 3 + a]); }
  const n = order.length, qp = new Uint16Array(n * 4), qn = new Int8Array(n * 4), qt = new Uint16Array(n * 2), si = new Uint8Array(n * 4), sw = new Uint8Array(n * 4);
  order.forEach((i, k) => {
    for (let a = 0; a < 3; a++) { qp[k * 4 + a] = Math.round(((pos[i * 3 + a] - box[a]) / (box[a + 3] - box[a])) * 65535); qn[k * 4 + a] = Math.round(nor[i * 3 + a] * 127); }
    qt[k * 2] = Math.round(uv[i * 2] * 65535); qt[k * 2 + 1] = Math.round(uv[i * 2 + 1] * 65535);
    const o = [...wt[i]].map((w, b) => [w, b]).sort((a, b) => b[0] - a[0]).slice(0, 4), s = o.reduce((q, w) => q + w[0], 0) || 1; let left = 255;
    o.forEach(([w, b], j) => { const v = j === 3 ? 0 : Math.round((w / s) * 255); si[k * 4 + j] = b; sw[k * 4 + j] = v; }); left -= sw[k * 4] + sw[k * 4 + 1] + sw[k * 4 + 2]; if (left >= 0) sw[k * 4 + 3] = left; else sw[k * 4] += left;
  });
  const ib = new Uint16Array(sets.reduce((s, q) => s + q.length, 0)), groups: number[][] = []; let o = 0; for (const s of sets) { groups.push([o, s.length]); for (const i of s) ib[o++] = map[i]; }
  const head = Buffer.from(JSON.stringify({ n, box: box.map((x) => +x.toFixed(5)), groups, bones: BONES, J: Object.fromEntries(Object.entries(J).map(([k, v]) => [k, v.map((x) => +x.toFixed(4))])) }));
  const padTo = (b: Buffer) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, 32)]), h2 = padTo(head), hl = Buffer.alloc(4); hl.writeUInt32LE(h2.length);
  const bin = gzipSync(Buffer.concat([hl, h2, ...[qp, qn, qt, si, sw, ib].map((q) => Buffer.from(q.buffer))]), { level: 9 }); writeFileSync(`${OUT}${name}.bin`, bin);
  console.log(name, `height ${(box[4] - box[1]).toFixed(2)}`, `verts ${n}`, `tris ${groups.map((g) => g[1] / 3).join('/')}`, `bin ${(bin.length / 1024) | 0} kB`, `tex ${(bytes / 1024) | 0} kB`, `texels/m ${lo | 0}`);
}
await browser.close();
