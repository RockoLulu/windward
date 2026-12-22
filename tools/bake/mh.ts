/** Reading and shaping the CC0 MakeHuman body: morph targets, clothes fitting, skin weights, finger grip. */
import { readFileSync } from 'node:fs';

/** Runtime skeleton. Every bone is posed directly in body space, so there is no hierarchy to export. */
export const BONES = ['hips', 'spine', 'chest', 'neck', 'head', ...['L', 'R'].flatMap((s) => ['clav', 'arm', 'fore', 'twist', 'hand', 'thigh', 'shin', 'foot'].map((b) => b + s))];
export const NB = BONES.length;
const BI = (n: string) => BONES.indexOf(n);

export type V3 = [number, number, number];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(...a);
export const norm = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export interface Obj { v: Float64Array; vt: Float64Array; /** triangles as [v,vt] ×3 */ tri: Int32Array; group: string[] }
export function readObj(file: string, keep?: (g: string) => boolean): Obj {
  const v: number[] = [], vt: number[] = [], tri: number[] = [], group: string[] = []; let g = '';
  for (const l of readFileSync(file, 'utf8').split('\n')) {
    const p = l.trim().split(/\s+/);
    if (p[0] === 'v') v.push(+p[1], +p[2], +p[3]); else if (p[0] === 'vt') vt.push(+p[1], +p[2]); else if (p[0] === 'g') g = p[1];
    else if (p[0] === 'f' && (!keep || keep(g))) {
      const c = p.slice(1).map((s) => s.split('/').map((n) => +n - 1));
      for (let i = 1; i < c.length - 1; i++) { for (const k of [c[0], c[i], c[i + 1]]) tri.push(k[0], k[1] ?? 0); group.push(g); }
    }
  }
  return { v: Float64Array.from(v), vt: Float64Array.from(vt), tri: Int32Array.from(tri), group };
}

export class Body {
  readonly base: Obj; v: Float64Array; readonly w: Float32Array; joints: Record<string, V3> = {}; readonly palm: Record<string, V3> = {};
  private readonly skel: { bones: Record<string, { head: string; tail: string; parent: string | null }>; joints: Record<string, number[]> };
  private readonly raw: Record<string, [number, number][]>;
  private readonly dir: string;
  constructor(dir: string) {
    this.dir = dir;
    this.base = readObj(`${dir}/base.obj`, (g) => g === 'body'); this.v = this.base.v.slice();
    this.skel = JSON.parse(readFileSync(`${dir}/default.mhskel`, 'utf8'));
    this.raw = JSON.parse(readFileSync(`${dir}/default_weights.mhw`, 'utf8')).weights;
    const n = this.v.length / 3; this.w = new Float32Array(n * NB);
    for (const [b, l] of Object.entries(this.raw)) { const k = this.runtime(b); for (const [i, x] of l) this.w[i * NB + k] += x; }
    for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < NB; k++) s += this.w[i * NB + k]; if (s < 1e-6) this.w[i * NB] = s = 1; for (let k = 0; k < NB; k++) this.w[i * NB + k] /= s; }
  }
  private runtime(b: string): number {
    const s = b.endsWith('.L') ? 'L' : b.endsWith('.R') ? 'R' : '', r = b.replace(/\..$/, '');
    if (/^(root|pelvis|spine05)/.test(r)) return BI('hips');
    if (/^spine0[34]/.test(r)) return BI('spine');
    if (/^(spine0[12]|breast)/.test(r)) return BI('chest');
    if (/^neck/.test(r)) return BI('neck');
    if (/^(clavicle|shoulder)/.test(r)) return BI('clav' + s);
    if (/^upperarm/.test(r)) return BI('arm' + s);
    if (r === 'lowerarm01') return BI('fore' + s);
    if (r === 'lowerarm02') return BI('twist' + s);
    if (/^(wrist|metacarpal|finger)/.test(r)) return BI('hand' + s);
    if (/^upperleg/.test(r)) return BI('thigh' + s);
    if (/^lowerleg/.test(r)) return BI('shin' + s);
    if (/^(foot|toe)/.test(r)) return BI('foot' + s);
    return BI('head');
  }
  morph(mix: Record<string, number>) {
    this.v = this.base.v.slice();
    for (const [f, k] of Object.entries(mix)) if (k) for (const l of readFileSync(`${this.dir}/${f}.target`, 'utf8').split('\n')) {
      if (!l || l[0] === '#') continue; const p = l.trim().split(/\s+/), i = +p[0] * 3;
      this.v[i] += +p[1] * k; this.v[i + 1] += +p[2] * k; this.v[i + 2] += +p[3] * k;
    }
    // Decimetres to metres, feet on the ground.
    let y0 = 1e9; for (let i = 0; i < 13380; i++) y0 = Math.min(y0, this.v[i * 3 + 1]);
    for (let i = 0; i < this.v.length; i += 3) { this.v[i] *= 0.1; this.v[i + 1] = (this.v[i + 1] - y0) * 0.1; this.v[i + 2] *= 0.1; }
    this.joints = {};
    for (const [k, l] of Object.entries(this.skel.joints)) { const s: V3 = [0, 0, 0]; for (const i of l) for (let a = 0; a < 3; a++) s[a] += this.v[i * 3 + a] / l.length; this.joints[k] = s; }
  }
  head(b: string) { return this.joints[this.skel.bones[b].head]; }
  tail(b: string) { return this.joints[this.skel.bones[b].tail]; }
  /** Curl the fingers round a rope or tiller, so hands need only one bone at run time. */
  grip(k: number) {
    const M = new Map<string, { r: number[]; t: V3 }>();
    const rot = (ax: V3, a: number) => { const [x, y, z] = ax, c = Math.cos(a), s = Math.sin(a), C = 1 - c; return [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C]; };
    const mul = (r: number[], p: V3): V3 => [r[0] * p[0] + r[1] * p[1] + r[2] * p[2], r[3] * p[0] + r[4] * p[1] + r[5] * p[2], r[6] * p[0] + r[7] * p[1] + r[8] * p[2]];
    const mm = (a: number[], b: number[]) => { const o: number[] = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]); return o; };
    for (const s of ['L', 'R']) {
      const wr = this.head(`wrist.${s}`), i1 = this.head(`finger2-1.${s}`), p1 = this.head(`finger5-1.${s}`);
      let palm = norm(cross(sub(i1, wr), sub(p1, wr))); if (s === 'L') palm = [-palm[0], -palm[1], -palm[2]]; this.palm[s] = palm;
      const center = add(add(wr, sub(i1, wr), 0.45), sub(p1, wr), 0.35);
      for (let f = 1; f <= 5; f++) {
        let R = [1, 0, 0, 0, 1, 0, 0, 0, 1], T: V3 = [0, 0, 0];
        const d0 = norm(sub(this.tail(`finger${f}-3.${s}`), this.head(`finger${f}-1.${s}`)));
        const aim = f === 1 ? norm(add(sub(add(center, palm, 0.03), this.head(`finger1-1.${s}`)), [0, 0, 0])) : palm;
        const ax = norm(cross(d0, aim));
        const ang = f === 1 ? [0.18, 0.5, 0.55] : [0.95, 1.25, 0.7];
        for (let j = 1; j <= 3; j++) {
          const b = `finger${f}-${j}.${s}`, h = this.head(b), r = rot(ax, ang[j - 1] * k);
          // p' = R (r (p - h) + h) + T
          const rh = mul(r, h), c = sub(h, rh); T = add(mul(R, c), T); R = mm(R, r);
          M.set(b, { r: R, t: T });
        }
      }
    }
    const out = this.v.slice(), acc = new Float64Array(this.v.length), sum = new Float64Array(this.v.length / 3);
    for (const [b, m] of M) for (const [i, w] of this.raw[b] ?? []) { const p = add(mul(m.r, [this.v[i * 3], this.v[i * 3 + 1], this.v[i * 3 + 2]]), m.t); for (let a = 0; a < 3; a++) acc[i * 3 + a] += p[a] * w; sum[i] += w; }
    for (let i = 0; i < sum.length; i++) if (sum[i] > 0) for (let a = 0; a < 3; a++) out[i * 3 + a] = acc[i * 3 + a] + this.v[i * 3 + a] * Math.max(0, 1 - sum[i]);
    this.v = out;
  }
  /** Rest pivots for the runtime skeleton plus landmarks the poser and the outfitting need. */
  pivots(): Record<string, V3> {
    const o: Record<string, V3> = { hips: this.head('root'), spine: this.head('spine04'), chest: this.head('spine02'), neck: this.head('neck01'), head: this.head('head') };
    const hipY = (this.head('upperleg01.L')[1] + this.head('upperleg01.R')[1]) / 2; o.hips = [0, hipY, this.head('upperleg01.L')[2]];
    for (const s of ['L', 'R']) {
      o['clav' + s] = this.head('clavicle.' + s); o['arm' + s] = this.head('upperarm01.' + s); o['fore' + s] = this.head('lowerarm01.' + s); o['twist' + s] = this.head('lowerarm01.' + s); o['hand' + s] = this.head('wrist.' + s);
      o['thigh' + s] = this.head('upperleg01.' + s); o['shin' + s] = this.head('lowerleg01.' + s); o['foot' + s] = this.head('foot.' + s);
      o['toe' + s] = this.head('toe2-1.' + s); o['knuckle' + s] = this.head('finger3-1.' + s); o['eye' + s] = this.head('eye.' + s);
    }
    return o;
  }
}

export interface Fitted { v: Float64Array; w: Float32Array; obj: Obj; hide: Set<number> }
/** Fit a .mhclo garment to the morphed body and give it the body's skin weights. */
export function fit(b: Body, dir: string, name: string, objName = name): Fitted {
  const L = readFileSync(`${dir}/${name}.mhclo`, 'utf8').split('\n'), obj = readObj(`${dir}/${objName}.obj`), n = obj.v.length / 3;
  const S: V3 = [1, 1, 1], hide = new Set<number>(), v = new Float64Array(n * 3), w = new Float32Array(n * NB);
  const P = (i: number): V3 => [b.v[i * 3], b.v[i * 3 + 1], b.v[i * 3 + 2]];
  let mode = '', k = 0;
  for (const l of L) {
    const p = l.trim().split(/\s+/); if (!p[0] || p[0][0] === '#') continue;
    const ax = ['x_scale', 'y_scale', 'z_scale'].indexOf(p[0]);
    if (ax >= 0) { S[ax] = Math.abs(P(+p[1])[ax] - P(+p[2])[ax]) / +p[3]; continue; }
    if (p[0] === 'verts') { mode = 'v'; continue; } if (p[0] === 'delete_verts') { mode = 'd'; continue; }
    if (mode === 'v' && /^\d/.test(p[0])) {
      const r = p.length >= 9 ? [+p[0], +p[1], +p[2]] : [+p[0], +p[0], +p[0]], c = p.length >= 9 ? [+p[3], +p[4], +p[5]] : [1, 0, 0], d = p.length >= 9 ? [+p[6], +p[7], +p[8]] : [0, 0, 0];
      for (let a = 0; a < 3; a++) v[k * 3 + a] = c[0] * b.v[r[0] * 3 + a] + c[1] * b.v[r[1] * 3 + a] + c[2] * b.v[r[2] * 3 + a] + d[a] * S[a];
      for (let j = 0; j < 3; j++) for (let q = 0; q < NB; q++) w[k * NB + q] += Math.max(0, c[j]) * b.w[r[j] * NB + q];
      k++;
    } else if (mode === 'd') {
      const t = l.match(/\d+( - \d+)?/g) ?? []; for (const s of t) { const [a, e] = s.split(' - ').map(Number); for (let i = a; i <= (e ?? a); i++) hide.add(i); }
    }
  }
  if (k !== n) throw new Error(`${name}: ${k} fitted, ${n} in obj`);
  for (let i = 0; i < n; i++) { let s = 0; for (let q = 0; q < NB; q++) s += w[i * NB + q]; for (let q = 0; q < NB; q++) w[i * NB + q] /= s || 1; }
  return { v, w, obj, hide };
}
