import * as THREE from 'three';
import { lerp, mulberry, smooth } from '../sim/math.ts';
import { terrainHeight, type RegionId } from '../sim/world.ts';
import { loadTexture, quality } from './assets.ts';
import { calm, compiled, finish, touch, type Steps } from './steps.ts';
import { hazed, type Atmosphere } from './sky.ts';
import { merge, tube } from './boatParts.ts';
import { seen } from './realms.ts';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
type R = () => number;
interface Shape { wood: THREE.BufferGeometry[]; P: number[]; N: number[]; U: number[]; C: number[]; I: number[] }
/** Builds one plant, one unit tall, from branch cards whose normals follow the crown so light wraps around it. */
class Grower {
  readonly s: Shape = { wood: [], P: [], N: [], U: [], C: [], I: [] }; readonly r: R; private readonly cx: number; private readonly cy: number; private readonly rows: number;
  constructor(seed: number, cell: [number, number], rows: number) { this.r = mulberry(seed); [this.cx, this.cy] = cell; this.rows = rows; }
  private vert(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, q: number) { const s = this.s; s.P.push(p.x, p.y, p.z); s.N.push(n.x, n.y, n.z); s.U.push((this.cx + 0.5 + u * 0.985) / 2, 1 - (this.cy + 1 - v * 0.985 - 0.007) / this.rows); s.C.push(q, q, q); }
  /** One branch: from `o` along `d`. `lit` gives normal and brightness at a point. */
  card(o: THREE.Vector3, d: THREE.Vector3, size: number, roll: number, w: number, lit: (p: THREE.Vector3) => [THREE.Vector3, number]) {
    const f = d.clone().normalize(), s = V(-f.z, 0, f.x); if (s.lengthSq() < 0.01) s.set(1, 0, 0); s.normalize().applyAxisAngle(f, roll); const k = this.s.P.length / 3;
    for (const [a, b] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]) { const p = o.clone().addScaledVector(s, a * size * w).addScaledVector(f, b * size), [n, q] = lit(p); this.vert(p, n, a, b, q); }
    this.s.I.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  /** Long leaf along a curve, folded at the midrib: `fold` > 0 lets the halves hang. */
  blade(pts: THREE.Vector3[], half: number, fold: number, up: THREE.Vector3, lit: (p: THREE.Vector3) => [THREE.Vector3, number], v0 = 0) {
    const k = this.s.P.length / 3, n = pts.length;
    pts.forEach((p, i) => { const f = pts[Math.min(n - 1, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize(), s = f.clone().cross(up).normalize(), u = s.clone().cross(f), v = lerp(v0, 1, i / (n - 1)); for (const a of [-0.5, 0, 0.5]) { const q = p.clone().addScaledVector(s, a * 2 * half * Math.cos(fold)).addScaledVector(u, -Math.abs(a) * 2 * half * Math.sin(fold)), [m, l] = lit(q); this.vert(q, m, a, v, l); } });
    for (let i = 0; i < n - 1; i++) for (const j of [0, 1]) { const a = k + i * 3 + j; this.s.I.push(a, a + 1, a + 4, a, a + 4, a + 3); }
  }
  trunk(pts: THREE.Vector3[], r0: number, r1: number, seg = 6) { for (let i = 1; i < pts.length; i++) this.s.wood.push(tube(pts[i - 1], pts[i], lerp(r0, r1, (i - 1) / (pts.length - 1)), lerp(r0, r1, i / (pts.length - 1)), seg)); }
  /** Broad-leaved crown: lobes on an ellipsoid, each a bunch of cards, dark where the lobes meet. */
  crown(o: { cy: number; rx: number; ry: number; lobes: number; per: number; size: number; fork: number; stem: number; lean?: number; low?: number; wide?: number }) {
    const { r } = this, L = o.lean ?? 0, base = V(L * o.fork * 0.5, o.fork, 0), mid = V(L, o.cy, 0), lr = 0.62 * Math.min(o.rx, o.ry * 1.3);
    this.trunk([V(0, 0, 0), V(base.x * 0.4 + (r() - 0.5) * 0.02, o.fork * 0.55, (r() - 0.5) * 0.03), base], o.stem, o.stem * 0.7);
    for (let i = 0; i < o.lobes; i++) {
      const a = i * 2.39996 + r() * 0.6, y = i === 0 ? 0.75 : lerp(o.low ?? -0.45, 0.7, (i * 0.618) % 1), c = Math.sqrt(Math.max(0.05, 1 - y * y)) * 0.72, at = V(mid.x + Math.cos(a) * c * o.rx + L * y * 0.5, o.cy + y * o.ry * 0.72, Math.sin(a) * c * o.rx), k = lr * (0.8 + r() * 0.45);
      this.s.wood.push(tube(base, at, o.stem * 0.45, o.stem * 0.14, 4));
      for (let j = 0; j < o.per; j++) {
        const u = (j + 0.5) / o.per * 1.7 - 0.7, b = j * 2.4 + r(), h = Math.sqrt(Math.max(0, 1 - u * u)), d = V(Math.cos(b) * h, u, Math.sin(b) * h);
        this.card(at.clone().addScaledVector(d, k * 0.25), V(d.x + (r() - 0.5) * 0.7, d.y * 0.8 + 0.12, d.z + (r() - 0.5) * 0.7), o.size * (0.8 + r() * 0.4), r() * 3.1, o.wide ?? 1.15, (p) => { const n = p.clone().sub(at).multiplyScalar(1 / k).add(p.clone().sub(mid).multiply(V(1 / o.rx, 1 / o.ry, 1 / o.rx)).multiplyScalar(0.7)); n.y += 0.25; const e = p.distanceTo(at) / k, t = smooth(o.cy - o.ry, o.cy + o.ry * 0.7, p.y); return [n.normalize(), (0.36 + 0.64 * Math.min(1, e * 0.8)) * (0.58 + 0.42 * t)]; });
      }
    }
  }
  /** Low bush straight from the ground. */
  bush(n: number, spread: number, size: number, wide = 1.1) { const { r } = this; for (let i = 0; i < n; i++) { const a = i * 2.4, q = Math.sqrt(r()) * spread; this.card(V(Math.cos(a) * q, -0.06, Math.sin(a) * q), V(Math.cos(a) * (0.25 + q), 0.8, Math.sin(a) * (0.25 + q)), size * (0.75 + r() * 0.4) * (1 - 0.3 * q / Math.max(spread, 0.01)), r() * 3, wide, (p) => { const m = V(p.x, p.y * 0.9 + 0.1, p.z).normalize(); return [m, 0.4 + 0.6 * smooth(0, 0.85, Math.hypot(p.x * 0.8, p.y))]; }); } }
  done() { const g = new THREE.BufferGeometry(), s = this.s; for (const [n, d, k] of [['position', s.P, 3], ['normal', s.N, 3], ['uv', s.U, 2], ['color', s.C, 3]] as const) g.setAttribute(n, new THREE.Float32BufferAttribute(d, k)); g.setIndex(s.I); return { wood: s.wood.length ? merge(s.wood) : null, leaf: g }; }
}

/** `half`: half the picture width relative to the height. */
interface Species { cell: [number, number]; bark: number; half: number; variants: number; /** Correction of the photographed leaf colour. */ hue?: [number, number, number]; grow: (g: Grower, v: number, seed: number) => void }
const conifer = (mid: number, flat: number, wide: number) => (p: THREE.Vector3): [THREE.Vector3, number] => [V(p.x, (p.y - mid) * flat + 0.12, p.z).normalize(), 0.42 + 0.58 * Math.min(1, Math.hypot(p.x, p.z) / wide) * (0.75 + 0.25 * smooth(0.2, 0.9, p.y))]; // inner foliage sees less sky
const SPECIES = {
  // Scots pine: bare orange stem, open crown in tiers, flattened by the wind.
  pine: { cell: [0, 0], bark: 0x8a5a3c, half: 0.5, variants: 2, grow(g, _v, seed) {
    const { r } = g, lit = conifer(0.72, 1, 0.26), lean = (r() - 0.5) * 0.12, at = (t: number) => V(lean * t * t + Math.sin(t * 5 + seed) * 0.012, t * 0.95, Math.cos(t * 4 + seed) * 0.012); g.trunk([0, 0.25, 0.5, 0.75, 1].map(at), 0.018, 0.005);
    for (let i = 0; i < 17; i++) { const t = 0.42 + 0.56 * (i / 16), a = i * 2.4 + r() * 0.8, len = (0.27 - 0.17 * smooth(0.6, 1, t)) * (0.7 + r() * 0.5) * (t < 0.55 ? 0.8 : 1), o = at(t), d = V(Math.cos(a), 0.18 + 0.5 * t * r(), Math.sin(a)).normalize(), e = o.clone().addScaledVector(d, len); g.s.wood.push(tube(o, e, 0.0045, 0.002, 4)); for (let k = 0; k < 4; k++) g.card(o.clone().lerp(e, 0.35 + 0.2 * k), V(d.x + (r() - 0.5) * 1.3, 0.25 + r() * 0.55, d.z + (r() - 0.5) * 1.3), 0.15 + r() * 0.06, r() * 3.1, 1, lit); }
    for (let k = 0; k < 4; k++) g.card(at(0.93), V(r() - 0.5, 0.9, r() - 0.5), 0.15, r() * 3, 1, lit);
  } },
  spruce: { cell: [1, 0], bark: 0x54463b, half: 0.5, variants: 2, hue: [0.95, 1.3, 1.2], grow(g) {
    const { r } = g, lit = conifer(0.3, 0.35, 0.2); g.trunk([V(0, 0, 0), V(0, 0.98, 0)], 0.016, 0.003);
    for (let i = 0; i < 74; i++) { const t = 0.05 + 0.93 * (i / 73), a = i * 2.39996 + r() * 0.5, len = (0.235 * Math.pow(1 - t, 0.8) + 0.035) * (0.78 + r() * 0.4), droop = 0.45 * (1 - t) - 0.35 * t; g.card(V(Math.cos(a) * 0.006, t, Math.sin(a) * 0.006), V(Math.cos(a), -droop, Math.sin(a)), len, (r() - 0.5) * 0.9, 0.85, lit); }
    for (let k = 0; k < 3; k++) g.card(V(0, 0.9, 0), V(0, 1, 0.01), 0.11, k * 1.05, 0.5, lit);
  } },
  birch: { cell: [0, 1], bark: 0xcfcbc2, half: 0.5, variants: 2, grow(g, _v, seed) {
    const { r } = g, lit = conifer(0.62, 1, 0.2), lean = (r() - 0.5) * 0.14, at = (t: number) => V(lean * t * t + Math.sin(t * 6 + seed) * 0.014, t * 0.9, Math.sin(t * 4.6) * 0.012); g.trunk([0, 0.3, 0.6, 1].map(at), 0.013, 0.003);
    for (let i = 0; i < 26; i++) { const t = 0.28 + 0.68 * (i / 25), a = i * 2.4 + r(), len = (0.06 + 0.17 * Math.sin(Math.min(1, (t - 0.2) * 1.35) * 2.7)) * (0.7 + r() * 0.6), o = at(t), d = V(Math.cos(a), 0.75, Math.sin(a)).normalize(), e = o.clone().addScaledVector(d, len); g.s.wood.push(tube(o, e, 0.0035, 0.0015, 4)); g.card(e.clone().addScaledVector(d, -0.05), V(d.x + (r() - 0.5), 0.2 - r() * 0.7, d.z + (r() - 0.5)), 0.2 + r() * 0.06, r() * 3, 1, lit); g.card(o.clone().lerp(e, 0.5), V(d.x + (r() - 0.5), 0.3, d.z + (r() - 0.5)), 0.17, r() * 3, 1, lit); }
  } },
  juniper: { cell: [1, 1], bark: 0x54463b, half: 0.9, variants: 1, grow(g) { const { r } = g, lit = conifer(0.2, 1, 0.2); for (let i = 0; i < 13; i++) { const a = i * 2.4, q = r() * 0.45; g.card(V(Math.cos(a) * q, -0.08, Math.sin(a) * q), V(Math.cos(a) * 0.5, 0.8, Math.sin(a) * 0.5), 0.75 + r() * 0.4, r() * 3, 1, lit); } } },

  beech: { cell: [0, 0], bark: 0x7f7c74, half: 0.5, variants: 2, grow: (g, v) => g.crown({ cy: 0.6, rx: 0.36, ry: 0.39, lobes: 13 + v * 2, per: 8, size: 0.21, fork: 0.3, stem: 0.022, low: -0.8 }) },
  // Hawthorn and oak on the coast, shorn and pushed over by the west wind.
  thorn: { cell: [1, 0], bark: 0x5a4f45, half: 0.75, variants: 2, grow: (g, v) => g.crown({ cy: 0.6, rx: 0.42 + v * 0.05, ry: 0.32, lobes: 9, per: 8, size: 0.24, fork: 0.26, stem: 0.028, lean: 0.16 + v * 0.14, low: -0.5 }) },
  dunepine: { cell: [0, 1], bark: 0x5e4a3a, half: 0.6, variants: 1, grow: (g) => g.crown({ cy: 0.58, rx: 0.42, ry: 0.36, lobes: 9, per: 8, size: 0.27, fork: 0.24, stem: 0.022, lean: 0.08, low: -0.7 }) },
  marram: { cell: [1, 1], bark: 0, half: 0.8, variants: 1, grow: (g) => { for (let i = 0; i < 4; i++) g.card(V(Math.cos(i * 2.4) * 0.1, -0.04, Math.sin(i * 2.4) * 0.1), V((g.r() - 0.5) * 0.3, 1, (g.r() - 0.5) * 0.3), 0.95 + g.r() * 0.15, i * 0.8 + 0.3, 1.15, (p) => [V(p.x * 0.4, 1, p.z * 0.4).normalize(), 0.5 + 0.5 * smooth(0, 0.6, p.y)]); } },
  rose: { cell: [0, 2], bark: 0, half: 1, variants: 1, grow: (g) => g.bush(12, 0.6, 0.95) },
  reed: { cell: [1, 2], bark: 0, half: 0.6, variants: 1, grow: (g) => { for (let i = 0; i < 5; i++) g.card(V(Math.cos(i * 2.4) * 0.2, -0.04, Math.sin(i * 2.4) * 0.2), V((g.r() - 0.5) * 0.2, 1, (g.r() - 0.5) * 0.2), 0.9 + g.r() * 0.15, i * 0.7, 0.8, (p) => [V(p.x * 0.5, 0.9, p.z * 0.5).normalize(), 0.45 + 0.55 * smooth(0, 0.7, p.y)]); } },

  // Coconut palm: leans out, then turns up to the light; old fronds hang, young ones stand.
  palm: { cell: [0, 0], bark: 0x8f8575, half: 0.7, variants: 3, grow(g, v) {
    const { r } = g, L = [0.1, 0.3, 0.2][v], H = [0.84, 0.72, 0.8][v], at = (t: number) => V(L * (1.7 * t - 0.7 * t * t), H * (t - 0.06 * Math.sin(t * 3.14) * (L * 4)), Math.sin(t * 3 + v) * 0.012); g.trunk([0, 0.04, 0.15, 0.35, 0.55, 0.78, 1].map(at), 0.021, 0.0105, 7); g.s.wood.push(tube(at(0), at(0.05), 0.033, 0.02, 7));
    const top = at(1), n = 21; for (let i = 0; i < n; i++) {
      const f = i / (n - 1), a = i * 2.39996 + r() * 0.4, el = lerp(1.25, -0.75, Math.pow(f, 0.8)) + (r() - 0.5) * 0.2, len = (0.36 + 0.08 * Math.sin(f * 3)) * (0.9 + r() * 0.2), pts = [top.clone()]; let e = el; const step = len / 5;
      for (let k = 0; k < 5; k++) { const p = pts[k]; pts.push(V(p.x + Math.cos(a) * Math.cos(e) * step, p.y + Math.sin(e) * step, p.z + Math.sin(a) * Math.cos(e) * step)); e -= (0.2 + 0.14 * k) * Math.max(0.25, Math.cos(e)); }
      const old = 1 - 0.42 * smooth(0.55, 1, f); g.blade(pts, len * 0.25, 0.35 + r() * 0.35, V(Math.cos(a) * -0.1, 1, Math.sin(a) * -0.1), (p) => { const d = p.clone().sub(top); return [d.multiplyScalar(2.2).add(V(0, 0.75, 0)).normalize(), old * (0.62 + 0.38 * smooth(0, 0.25, p.distanceTo(top)))]; });
    }
    for (let i = 0; i < 6; i++) { const a = i * 1.05, c = new THREE.IcosahedronGeometry(0.013, 0).translate(top.x + Math.cos(a) * 0.022, top.y - 0.022 - (i % 2) * 0.012, top.z + Math.sin(a) * 0.022); g.s.wood.push(c); }
  } },
  broadleaf: { cell: [1, 0], bark: 0x8a8172, half: 0.55, variants: 2, grow: (g, v) => g.crown(v ? { cy: 0.74, rx: 0.42, ry: 0.24, lobes: 11, per: 7, size: 0.24, fork: 0.46, stem: 0.019, low: -0.2 } : { cy: 0.62, rx: 0.38, ry: 0.36, lobes: 13, per: 7, size: 0.24, fork: 0.3, stem: 0.022, low: -0.6 }) },
  seagrape: { cell: [0, 1], bark: 0x8a7a68, half: 0.95, variants: 1, grow: (g) => { g.crown({ cy: 0.52, rx: 0.68, ry: 0.42, lobes: 9, per: 7, size: 0.4, fork: 0.12, stem: 0.03, low: -0.7 }); } },
  under: { cell: [1, 1], bark: 0, half: 0.9, variants: 1, grow: (g) => g.bush(9, 0.35, 1.0, 1.0) },
  bougain: { cell: [0, 2], bark: 0, half: 0.95, variants: 1, grow: (g) => g.bush(13, 0.5, 0.95) },
  flame: { cell: [1, 2], bark: 0x7c7062, half: 0.8, variants: 1, grow: (g) => g.crown({ cy: 0.72, rx: 0.66, ry: 0.22, lobes: 12, per: 7, size: 0.26, fork: 0.34, stem: 0.03, low: -0.25 }) },

  olive: { cell: [0, 0], bark: 0x77705f, half: 0.7, variants: 2, grow: (g, v) => g.crown({ cy: 0.62, rx: 0.48, ry: 0.36, lobes: 9 + v * 2, per: 9, size: 0.28, fork: 0.24, stem: 0.05, lean: v * 0.05, low: -0.5 }) },
  cypress: { cell: [1, 0], bark: 0x5c5040, half: 0.25, variants: 2, grow(g, v) { const { r } = g, w = v ? 0.085 : 0.066; g.trunk([V(0, 0, 0), V(0, 0.9, 0)], 0.012, 0.003); for (let i = 0; i < 46; i++) { const t = 0.015 + 0.84 * (i / 45), a = i * 2.39996, q = w * Math.pow(Math.sin(Math.PI * Math.min(0.94, 0.2 + t * 0.85)), 0.8) * 0.62; g.card(V(Math.cos(a) * q, t, Math.sin(a) * q), V(Math.cos(a) * 0.16, 1, Math.sin(a) * 0.16), 0.17 * (1 - 0.25 * t), r() * 3.1, 0.62, (p) => [V(p.x, 0.02, p.z).normalize().add(V(0, 0.28, 0)).normalize(), 0.45 + 0.55 * Math.min(1, Math.hypot(p.x, p.z) / w)]); } } },
  // Umbrella pine: a parasol on a bare stem.
  stonepine: { cell: [0, 1], bark: 0x86603f, half: 0.55, variants: 2, grow: (g, v) => g.crown(v ? { cy: 0.66, rx: 0.36, ry: 0.3, lobes: 12, per: 8, size: 0.21, fork: 0.36, stem: 0.02, lean: 0.06, low: -0.5 } : { cy: 0.84, rx: 0.46, ry: 0.13, lobes: 13, per: 8, size: 0.2, fork: 0.58, stem: 0.022, lean: 0.03, low: -0.1 }) },
  macchia: { cell: [1, 1], bark: 0, half: 1, variants: 1, grow: (g) => g.bush(12, 0.55, 0.95) },
  agave: { cell: [0, 2], bark: 0, half: 1, variants: 1, grow(g) { const { r } = g; for (let i = 0; i < 17; i++) { const a = i * 2.4, el = lerp(1.45, 0.2, i / 16), l = 1.0 * (0.8 + r() * 0.3), pts: THREE.Vector3[] = []; for (let k = 0; k <= 3; k++) { const t = k / 3, e = el - t * 0.35; pts.push(V(Math.cos(a) * Math.cos(e) * l * t, Math.sin(e) * l * t + 0.02, Math.sin(a) * Math.cos(e) * l * t)); } g.blade(pts, l * 0.27, -0.45, V(Math.cos(a) * -0.6, 1, Math.sin(a) * -0.6), (p) => [V(p.x * 0.7, 0.75, p.z * 0.7).normalize(), 0.4 + 0.6 * smooth(0.05, 0.6, p.length())], 0.02); } } },
  oleander: { cell: [1, 2], bark: 0, half: 0.9, variants: 1, grow: (g) => g.bush(13, 0.4, 1) },
} satisfies Record<string, Species>;
export type Kind = keyof typeof SPECIES;
const spec = (k: Kind) => SPECIES[k] as Species;

/** Several plants on one card, for woodland by the square kilometre. Radius and heights in metres. */
interface Grove { r: number; mix: [Kind, number, number][] }
const GROVES = {
  sprucewood: { r: 11, mix: [['spruce', 5, 17], ['spruce', 4, 12], ['birch', 1, 10]] }, birchwood: { r: 11, mix: [['birch', 6, 10], ['birch', 3, 7], ['spruce', 1, 13]] }, pinewood: { r: 11, mix: [['pine', 5, 13], ['spruce', 2, 12], ['birch', 1, 9]] },
  beechwood: { r: 13, mix: [['beech', 4, 20], ['beech', 3, 15], ['thorn', 2, 6]] }, dunes: { r: 3.6, mix: [['marram', 13, 1.05]] }, roses: { r: 3.4, mix: [['rose', 5, 1.4], ['marram', 5, 1]] }, reeds: { r: 4, mix: [['reed', 13, 2.3]] },
  jungle: { r: 13, mix: [['broadleaf', 5, 17], ['broadleaf', 3, 12], ['palm', 2, 14], ['under', 4, 4]] }, canopy: { r: 13, mix: [['broadleaf', 6, 19], ['flame', 1, 12], ['broadleaf', 3, 12], ['under', 3, 4]] }, thicket: { r: 6, mix: [['under', 6, 1.5], ['broadleaf', 1, 3.6]] }, scrub: { r: 6, mix: [['seagrape', 3, 3], ['under', 3, 2.2], ['bougain', 1, 1.8]] },
  maquis: { r: 6.5, mix: [['macchia', 7, 2.9], ['macchia', 6, 1.7]] }, garrigue: { r: 6.5, mix: [['macchia', 9, 1.4], ['agave', 1, 1]] }, pineta: { r: 12, mix: [['stonepine', 5, 11], ['macchia', 6, 2]] },
} satisfies Record<string, Grove>;
export type Plant = Kind | keyof typeof GROVES;
export interface Plants { sheet: string; rows: number; hue?: Partial<Record<Kind, [number, number, number]>>; list: Plant[] }
/** Null where nothing grows. */
const PLANTS: Record<RegionId, Plants | null> = {
  sweden: { sheet: 'foliage', rows: 2, list: ['pine', 'spruce', 'birch', 'juniper'] },
  norway: { sheet: 'foliage', rows: 2, list: ['pine', 'spruce', 'birch', 'juniper', 'sprucewood', 'birchwood', 'pinewood'] },
  denmark: { sheet: 'foliage-denmark', rows: 3, list: ['beech', 'thorn', 'dunepine', 'marram', 'rose', 'reed', 'beechwood', 'dunes', 'roses', 'reeds'] },
  schlei: { sheet: 'foliage-denmark', rows: 3, hue: { reed: [0.36, 0.42, 0.34] }, list: ['beech', 'thorn', 'marram', 'rose', 'reed', 'beechwood', 'dunes', 'roses', 'reeds'] },
  caribbean: { sheet: 'foliage-caribbean', rows: 3, list: ['palm', 'broadleaf', 'seagrape', 'under', 'bougain', 'flame', 'jungle', 'canopy', 'scrub'] },
  mediterranean: { sheet: 'foliage-mediterranean', rows: 3, list: ['olive', 'cypress', 'stonepine', 'macchia', 'agave', 'oleander', 'maquis', 'garrigue', 'pineta'] },
  ...seen('plants'),
};

interface Member { sp: number; x: number; z: number; s: number; w: number; r: number }
/** One row of the picture sheet: a single plant, or a grove and its members. */
interface Type { plant: Plant; half: number; views: number; h: number; sp: number; members: Member[] | null }

const F = 10;
/** Collects plants while the land is being furnished: x, y, z, height, width, turn, type, tone, ground normal x and z. */
export class Planting {
  data = new Float32Array(F * 4096); n = 0; /** From here on they stand where only a flyer sees them. */ hidden = Infinity; readonly types: Type[] = []; readonly singles: { kind: Kind; v: number }[] = []; private readonly first = new Map<Plant, [number, number]>();
  constructor(region: RegionId) {
    const list = PLANTS[region]?.list ?? []; for (const p of list) if (p in SPECIES) { const s = spec(p as Kind); this.first.set(p, [this.types.length, s.variants]); for (let v = 0; v < s.variants; v++) { this.types.push({ plant: p, half: s.half, views: 8, h: 1, sp: this.singles.length, members: null }); this.singles.push({ kind: p as Kind, v }); } }
    for (const p of list) if (p in GROVES) {
      const g = (GROVES as unknown as Record<string, Grove>)[p], r = mulberry(p.length * 77 + p.charCodeAt(1)), n = g.mix.reduce((a, m) => a + m[1], 0), members: Member[] = []; let h = 0, i = 0;
      for (const [kind, count, tall] of g.mix) for (let k = 0; k < count; k++, i++) { const a = i * 2.39996 + r() * 0.7, d = g.r * 0.86 * Math.sqrt((((i * 0.618) % 1) * 0.6 + (i + 0.5) / n * 0.4)), s = tall * (0.8 + r() * 0.4), [f, vs] = this.first.get(kind)!; h = Math.max(h, s); members.push({ sp: f + Math.floor(r() * vs), x: Math.cos(a) * d, z: Math.sin(a) * d, s, w: 0.9 + r() * 0.3, r: r() * 6.28 }); }
      for (const m of members) { m.x /= h; m.z /= h; m.s /= h; }
      const widest = Math.max(...members.map((m) => Math.hypot(m.x, m.z) + m.s * m.w * this.types[m.sp].half * 0.8));
      this.first.set(p, [this.types.length, 1]); this.types.push({ plant: p, half: widest, views: 4, h, sp: -1, members });
    }
  }
  /** `s` is the height in metres; for a grove a factor on its natural size. */
  add(p: Plant, x: number, y: number, z: number, s: number, w: number, turn: number, rnd: number, nx = 0, nz = 0) {
    if ((this.n + 1) * F > this.data.length) { const d = new Float32Array(this.data.length * 2); d.set(this.data); this.data = d; }
    const [f, v] = this.first.get(p)!, t = f + Math.min(v - 1, Math.floor(rnd * v)), T = this.types[t], k = this.n++ * F, d = this.data;
    d[k] = x; d[k + 1] = y; d[k + 2] = z; d[k + 3] = s * T.h; d[k + 4] = w; d[k + 5] = turn; d[k + 6] = t; d[k + 7] = 0.8 + ((this.n * 0.618) % 1) * 0.4; d[k + 8] = nx; d[k + 9] = nz;
  }
}

/** Bark with streaks along the stem; birch gets its dark bands. */
function barkMaterial(c: number, atm: Atmosphere) {
  const birch = c === 0xcfcbc2, m = new THREE.MeshStandardMaterial({ color: c, roughness: birch ? 0.8 : 0.95 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = 'varying vec3 vO;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = position;');
    s.fragmentShader = 'varying vec3 vO; float hb(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); } float nb(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(hb(i), hb(i + vec3(1,0,0)), f.x), mix(hb(i + vec3(0,1,0)), hb(i + vec3(1,1,0)), f.x), f.y), mix(mix(hb(i + vec3(0,0,1)), hb(i + vec3(1,0,1)), f.x), mix(hb(i + vec3(0,1,1)), hb(i + vec3(1,1,1)), f.x), f.y), f.z); }\n' + s.fragmentShader.replace('#include <map_fragment>', birch ? '{ float b = nb(vO * vec3(60.0, 210.0, 60.0)); diffuseColor.rgb *= 0.9 - 0.75 * smoothstep(0.66, 0.78, b) - 0.35 * smoothstep(0.12, 0.0, vO.y); }' : '{ float b = nb(vO * vec3(420.0, 46.0, 420.0)), a = nb(vO * vec3(90.0, 14.0, 90.0)); diffuseColor.rgb *= (0.5 + 0.75 * b) * (0.75 + 0.5 * a); }');
  };
  m.customProgramCacheKey = () => `bark${birch}`; return hazed(m, atm);
}

const TILE = 2560;
/** All plants: real branches close by, pictures of the same plants beyond. */
export class Flora {
  /** The rest of the work, once the leaves have come. */ job: Steps | null = null; /** Nothing more to come. */ done = false;
  readonly root = new THREE.Group();
  private readonly p: Planting; private readonly d: Float32Array; private readonly near: { wood: THREE.InstancedMesh | null; leaf: THREE.InstancedMesh }[] = [];
  private readonly u = { uTime: { value: 0 }, uWind: { value: 0.2 }, uNear: { value: 0 } }; private readonly reach = quality.high ? 150 : 60;
  private readonly at = new THREE.Vector3(1e9, 0, 0); private readonly inland: THREE.Mesh[] = []; private ready = false; private gone = false; private readonly atm: Atmosphere;
  private readonly cell = 80; private readonly grid = new Map<number, number[]>(); private readonly standing = new Map<number, Float32Array>(); private readonly trash: { dispose(): void }[] = [];
  constructor(p: Planting, atm: Atmosphere) { this.p = p; this.d = p.data; this.atm = atm; }
  /** `gently`: whoever asked goes on with `job` himself. */
  *raise(region: RegionId, renderer: THREE.WebGLRenderer, gently: boolean): Steps {
    const { p } = this; for (let i = 0; i < p.n; i++) { if (i % 2048 === 2047) yield; const k = this.key(this.d[i * F], this.d[i * F + 2]), g = this.grid.get(k); if (g) g.push(i); else this.grid.set(k, [i]); }
    const S = PLANTS[region]; if (!S) this.done = true; else void loadTexture(`nature/${S.sheet}${quality.high ? '' : '-s'}.webp`, { srgb: true }).then((t) => { if (this.gone) return; const job = this.build(t, renderer, S.rows, S.hue); if (gently) this.job = job; else finish(job); }).catch((e: unknown) => { this.done = true; console.warn('Trees could not be loaded', e); });
  }
  private key(x: number, z: number) { return Math.floor(x / this.cell) * 4096 + Math.floor(z / this.cell); }
  /** Top of the highest plant whose crown reaches over a point. Crowns count as round and somewhat smaller than they are, for branches give way. */
  top(x: number, z: number): number {
    const D = this.d, C = this.cell; let top = -1e9;
    for (let i = Math.floor((x - 15) / C); i <= Math.floor((x + 15) / C); i++) for (let j = Math.floor((z - 15) / C); j <= Math.floor((z + 15) / C); j++) for (const n of this.grid.get(i * 4096 + j) ?? []) { const k = n * F, y = D[k + 1] + D[k + 3]; if (y <= top || D[k + 3] < 3) continue; const r = D[k + 3] * D[k + 4] * this.p.types[D[k + 6]].half * 0.8, q = Math.hypot(D[k] - x, D[k + 2] - z) / Math.max(1, r); if (q < 1) top = Math.max(top, D[k + 1] + D[k + 3] * (1 - 0.6 * q * q)); }
    return top;
  }
  /** Frees what is not reachable through geometries and materials: pictures, instance buffers, the leaf sheet. */
  dispose() { this.gone = true; for (const t of this.trash) t.dispose(); this.trash.length = 0; this.grid.clear(); this.standing.clear(); }

  private *build(map: THREE.Texture, renderer: THREE.WebGLRenderer, rows: number, hues?: Plants['hue']): Steps {
    const high = quality.high, max = high ? 420 : 70, { types, singles } = this.p, vary = rows > 2, leaf = new THREE.MeshStandardMaterial({ map, vertexColors: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.78 }), barks = new Map<number, THREE.MeshStandardMaterial>();
    this.trash.push(map);
    leaf.onBeforeCompile = (s) => {
      s.uniforms.uTime = this.u.uTime; s.uniforms.uWind = this.u.uWind; s.uniforms.uSunDir = this.atm.u.uSunDir;
      s.vertexShader = 'uniform float uTime, uWind;\n' + s.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = position;
        #ifdef USE_INSTANCING
        float ph = instanceMatrix[3][0] * 0.13 + instanceMatrix[3][2] * 0.17; float bend = position.y * position.y * uWind; transformed.x += bend * 0.045 * (0.7 + sin(uTime * 1.3 + ph)); transformed.xz += uWind * 0.012 * vec2(sin(uTime * 4.1 + ph + position.y * 21.0), cos(uTime * 3.7 + position.x * 25.0));
        #endif`);
      // Crown normals are the same on both faces; let some sun through the needles; keep far cards from thinning out.
      s.fragmentShader = 'uniform vec3 uSunDir;\n' + s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
        .replace('#include <alphatest_fragment>', '{ vec2 tx = vMapUv * vec2(textureSize(map, 0)); vec2 fx = fwidth(tx); diffuseColor.a *= 1.0 + 0.2 * max(0.0, log2(max(fx.x, fx.y))); }\n#include <alphatest_fragment>')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n{ vec3 sd = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz); float b = pow(max(0.0, dot(-normalize(vViewPosition), sd) * 0.5 + 0.5), 3.0); reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.05, 1.1, 0.5) * b * 0.10 * directLightColorSum(); reflectedLight.indirectSpecular *= 0.25; reflectedLight.directSpecular *= 0.2; }')
        .replace('void main() {', 'vec3 directLightColorSum() {\n#if NUM_DIR_LIGHTS > 0\nreturn directionalLights[0].color;\n#else\nreturn vec3(0.0);\n#endif\n}\nvoid main() {');
    };
    hazed(leaf, this.atm);
    const kinds = Object.keys(SPECIES) as Kind[], shapes: ReturnType<Grower['done']>[] = []; for (const { kind, v } of singles) { yield; const s = spec(kind), k = kinds.indexOf(kind), seed = 11 + k * 7 + v * 3, g = new Grower(seed, s.cell, rows); s.grow(g, v, seed); const hue = hues?.[kind] ?? s.hue; if (hue) g.s.C.forEach((c, q) => { g.s.C[q] = c * hue[q % 3]; }); shapes.push(g.done()); }
    yield; singles.forEach(({ kind }, i) => {
      const g = shapes[i], c = spec(kind).bark; let bark = barks.get(c); if (!bark) barks.set(c, bark = barkMaterial(c, this.atm));
      const mk = (q: THREE.BufferGeometry, m: THREE.Material) => { const I = new THREE.InstancedMesh(q, m, max); I.count = 0; I.visible = false; I.frustumCulled = false; I.castShadow = I.receiveShadow = false; this.root.add(I); this.trash.push(I); return I; };
      this.near.push({ leaf: mk(g.leaf, leaf), wood: g.wood ? mk(g.wood, bark) : null });
    });
    // Photograph every type from all sides: colour with coverage, and crown normals.
    const PX = high || types.length <= 7 ? 128 : 96, W = 8 * PX, H = types.length * PX * 2, mkRt = (srgb: boolean) => { const t = new THREE.WebGLRenderTarget(W, H, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4, depthBuffer: true }); t.texture.colorSpace = srgb ? THREE.LinearSRGBColorSpace : THREE.NoColorSpace; this.trash.push(t); return t; }, col = mkRt(true), nor = mkRt(false);
    const cam = new THREE.OrthographicCamera(-0.5, 0.5, 1.02, 0, 0.1, 10), sc = new THREE.Scene(), cc = new THREE.Color(); let old: THREE.WebGLRenderTarget | null = null, ca = 0, auto = true;
    // Whoever draws in between finds the renderer as it was.
    const take = () => { old = renderer.getRenderTarget(); ca = renderer.getClearAlpha(); auto = renderer.autoClear; renderer.getClearColor(cc); renderer.autoClear = false; }, back = () => { renderer.setRenderTarget(old); renderer.setClearColor(cc, ca); renderer.autoClear = auto; };
    const shot = (normals: boolean, tint: THREE.Color | null) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { map: { value: map }, tint: { value: tint ?? new THREE.Color(1, 1, 1) }, uDeep: { value: 0 } }, vertexShader: 'attribute vec3 color; varying vec2 vU; varying vec3 vN, vC; varying float vY; void main(){ vU = uv; vN = mat3(modelMatrix) * normal; vC = color; vec4 w = modelMatrix * vec4(position, 1.0); vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: `uniform sampler2D map; uniform vec3 tint; uniform float uDeep; varying vec2 vU; varying vec3 vN, vC; varying float vY; void main(){ ${tint ? 'vec4 c = vec4(tint * 0.75, 1.0);' : 'vec4 c = texture2D(map, vU); if (c.a < 0.3) discard; c.rgb *= vC;'} c.rgb *= mix(1.0, 0.3 + 0.7 * smoothstep(0.0, 0.62, vY), uDeep); gl_FragColor = ${normals ? 'vec4(normalize(vN) * 0.5 + 0.5, 1.0)' : 'vec4(sqrt(c.rgb), 1.0)'}; }` });
    if (calm.on) yield* touch(renderer, shapes.flatMap((g) => [g.leaf, g.wood]).filter((g): g is THREE.BufferGeometry => !!g).map((g) => new THREE.Mesh(g)));
    for (const [rt, n] of [[col, false], [nor, true]] as const) {
      yield true; const ground = () => { take(); renderer.setClearColor(n ? 0x80ff80 : 0x2c3a1c, 0); }; ground(); renderer.setRenderTarget(rt); renderer.clear(); back(); rt.scissorTest = true; yield true;
      const lm = shot(n, null), wm = new Map([...barks].map(([c, b]) => [c, shot(n, b.color)])); for (const [i, T] of types.entries()) {
        yield true; ground(); sc.clear(); for (const m of T.members ?? [{ sp: T.sp, x: 0, z: 0, s: 1, w: 1, r: 0 }]) { const g = shapes[m.sp]; for (const o of [new THREE.Mesh(g.leaf, lm), g.wood && new THREE.Mesh(g.wood, wm.get(spec(singles[m.sp].kind).bark)!)]) if (o) { o.position.set(m.x, 0, m.z); o.rotation.y = m.r; o.scale.set(m.s * m.w, m.s, m.s * m.w); sc.add(o); } }
        if (calm.on && !i) { back(); yield* compiled(renderer, sc, cam, rt); ground(); }
        for (const m of [lm, ...wm.values()]) { m.uniforms.uDeep.value = T.members && T.h > 5 ? 1 : 0; m.uniformsNeedUpdate = true; }
        cam.left = -T.half; cam.right = T.half; cam.top = 1.02; cam.updateProjectionMatrix(); const w = W / T.views;
        for (let k = 0; k < T.views; k++) { if (calm.on && k && !(k & 1)) { back(); yield true; ground(); } const t = (k / T.views) * Math.PI * 2; cam.position.set(Math.sin(t) * 5, 0, Math.cos(t) * 5); cam.lookAt(0, 0, 0); rt.viewport.set(k * w, i * PX * 2, w, PX * 2); rt.scissor.copy(rt.viewport); renderer.setRenderTarget(rt); renderer.render(sc, cam); }
        back();
      }
      yield true; ground(); rt.viewport.set(0, 0, W, H); rt.scissorTest = false; renderer.setRenderTarget(rt); renderer.render(new THREE.Scene(), cam); back(); for (const m of [lm, ...wm.values()]) m.dispose();
    }

    const m = new THREE.MeshStandardMaterial({ roughness: 0.85, alphaTest: 0.5 }), firstGrove = types.some((t) => t.members) ? types.findIndex((t) => t.members) : 999;
    m.onBeforeCompile = (s) => {
      s.uniforms.uCol = { value: col.texture }; s.uniforms.uNor = { value: nor.texture }; s.uniforms.uNear = this.u.uNear;
      // aB: width, turn, row, tone. Rows from the first grove on hold four wide pictures instead of eight.
      s.vertexShader = 'attribute vec4 aA, aB; attribute vec2 aC; uniform float uNear; varying vec3 vA; varying vec4 vB; varying vec3 vG;\n' + s.vertexShader.replace('#include <begin_vertex>', `vec3 to = cameraPosition - aA.xyz; float dd = length(to); vec2 fw = normalize(to.xz); bool grove = aB.z > ${firstGrove}.0 - 0.5;
        // On a slope a grove climbs the hill behind itself, so its picture grows taller than on the flat.
        float climb = grove ? min(2.0, length(aC) / max(0.3, 1.0 - dot(aC, aC) * 0.6)) * aB.x * 0.42 * abs(dot(normalize(aC + 1e-4), fw)) : 0.0; vec3 transformed = aA.xyz + vec3(fw.y * position.x * aB.x, position.y * (1.02 + climb) - climb * 0.45, -fw.x * position.x * aB.x) * aA.w;
        // Seen from above a crown is as deep as it is wide: the picture leans back by that much.
        transformed.xz -= fw * (position.y - 0.4) * aA.w * aB.x * (grove ? 0.5 : 0.85) * max(0.0, to.y / dd - 0.12);
        transformed.xz += fw * aA.w * 0.12; if (dd < uNear || (aA.w < 4.5 && dd > aA.w * max(aB.x, 1.4) * ${high ? '190.0' : '120.0'})) transformed = vec3(0.0, -500.0, 0.0);
        vA = vec3(uv, aB.z); vB = vec4(atan(fw.x, fw.y) - aB.y, aB.y, aB.w, grove ? 4.0 : 8.0); vG = vec3(aC.x, 1.0, aC.y);`).replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);');
      s.fragmentShader = 'uniform sampler2D uCol, uNor; varying vec3 vA; varying vec4 vB; varying vec3 vG; vec3 iN;\n' + s.fragmentShader.replace('#include <map_fragment>', `
        float vw = mod(floor(vB.x / 6.2831853 * vB.w + 0.5), vB.w); vec2 iu = vec2((vw + clamp(vA.x, 0.02, 0.98)) / vB.w, (vA.z + clamp(vA.y, 0.004, 0.99)) / ${types.length}.0);
        vec4 ic = texture2D(uCol, iu); float raw = max(ic.a, 0.04); ic.rgb /= raw; vec2 fx = fwidth(vA.xy * vec2(${W}.0 / vB.w, ${PX * 2}.0)); ic.a *= 1.0 + 0.35 * max(0.0, log2(max(fx.x, fx.y))); diffuseColor.rgb = min(ic.rgb * ic.rgb, 1.0) * vB.z; diffuseColor.a = ic.a * step(vA.y, 1.0 - 1.3 * fwidth(vA.y)); // no bleeding from the row above
        ${vary ? 'diffuseColor.rgb *= mix(vec3(0.9, 1.0, 0.92), vec3(1.14, 1.02, 0.8), fract(vB.y * 7.3));' : ''}
        vec3 q = texture2D(uNor, iu).xyz / raw * 2.0 - 1.0; float cr = cos(vB.y), sr = sin(vB.y); iN = normalize(vec3(cr * q.x + sr * q.z, q.y, -sr * q.x + cr * q.z)); iN = normalize(iN + vec3(vG.x, 0.0, vG.z) * 1.3);`)
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(iN, 0.0)).xyz); vec3 nonPerturbedNormal = normal;').replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectSpecular *= 0.25; reflectedLight.directSpecular *= 0.12;');
    };
    hazed(m, this.atm);
    // Far plants in square tiles, so those behind the camera cost nothing.
    const q = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), D = this.d, tiles = new Map<number, number[]>();
    for (let i = 0; i < this.p.n; i++) { const k = Math.floor(D[i * F] / TILE) * 64 + Math.floor(D[i * F + 2] / TILE) + (i >= this.p.hidden ? 1e6 : 0), t = tiles.get(k); if (t) t.push(i); else tiles.set(k, [i]); }
    for (const list of tiles.values()) {
      yield;       const n = list.length, A = new Float32Array(n * 4), B = new Float32Array(n * 4), C = new Int8Array(n * 2), bb = new THREE.Box3(), v = new THREE.Vector3();
      list.forEach((i, j) => { const k = i * F, T = types[D[k + 6]]; A[j * 4] = D[k]; A[j * 4 + 1] = D[k + 1]; A[j * 4 + 2] = D[k + 2]; A[j * 4 + 3] = D[k + 3]; B[j * 4] = D[k + 4] * T.half * 2; B[j * 4 + 1] = D[k + 5]; B[j * 4 + 2] = D[k + 6]; B[j * 4 + 3] = D[k + 7]; C[j * 2] = D[k + 8] * 127; C[j * 2 + 1] = D[k + 9] * 127; bb.expandByPoint(v.set(D[k], D[k + 1], D[k + 2])); });
      const f = new THREE.InstancedBufferGeometry(); f.setIndex(q.index); for (const a of ['position', 'normal', 'uv']) f.setAttribute(a, q.attributes[a]);
      f.setAttribute('aA', new THREE.InstancedBufferAttribute(A, 4)); f.setAttribute('aB', new THREE.InstancedBufferAttribute(B, 4)); f.setAttribute('aC', new THREE.InstancedBufferAttribute(C, 2, true)); f.instanceCount = n; f.boundingSphere = bb.expandByScalar(24).getBoundingSphere(new THREE.Sphere());
      const M = new THREE.Mesh(f, m); this.root.add(M); if (list[0] >= this.p.hidden) { M.visible = false; this.inland.push(M); }
    }
    this.ready = this.done = true; this.job = null; this.at.x = 1e9;
  }

  /** Where the plants of a grove stand on the real ground: x, y, z each. */
  private stand(i: number, T: Type): Float32Array {
    let a = this.standing.get(i); if (a) return a; if (this.standing.size > 3000) this.standing.clear();
    const D = this.d, k = i * F, s = D[k + 3], w = D[k + 4], c = Math.cos(D[k + 5]), n = Math.sin(D[k + 5]); const tilt = Math.hypot(D[k + 8], D[k + 9]); a = new Float32Array(T.members!.length * 3);
    T.members!.forEach((m, j) => { const x = D[k] + (c * m.x + n * m.z) * s * w, z = D[k + 2] + (c * m.z - n * m.x) * s * w; a![j * 3] = x; a![j * 3 + 1] = terrainHeight(x, z) - (0.03 + (m.s * s < 4 ? 0.45 : 0.06) * tilt) * m.s * s; a![j * 3 + 2] = z; });
    this.standing.set(i, a); return a;
  }
  update(t: number, cam: THREE.Vector3, wind: number) {
    this.u.uTime.value = t; this.u.uWind.value = Math.min(1.4, wind / 11); for (const M of this.inland) M.visible = cam.y > 30 && M.geometry.boundingSphere!.distanceToPoint(cam) < (quality.high ? 9000 : 5000); if (!this.ready || Math.hypot(cam.x - this.at.x, cam.z - this.at.z) < 3) return; this.at.copy(cam);
    const D = this.d, R = this.reach, C = this.cell, hits: [number, number][] = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0), pos = V(0, 0, 0), sc = V(0, 0, 0), max = quality.high ? 420 : 70, { types } = this.p;
    for (let gx = Math.floor((cam.x - R) / C); gx <= Math.floor((cam.x + R) / C); gx++) for (let gz = Math.floor((cam.z - R) / C); gz <= Math.floor((cam.z + R) / C); gz++) for (const i of this.grid.get(gx * 4096 + gz) ?? []) { const k = i * F, d = Math.hypot(D[k] - cam.x, D[k + 1] - cam.y, D[k + 2] - cam.z); if (d < R) hits.push([d, i]); }
    // Nearest first; where a stand is too dense for the budget, pictures take over sooner.
    hits.sort((a, b) => a[0] - b[0]); const n = new Uint16Array(this.near.length), put = (sp: number) => { const e = this.near[sp], c = n[sp]++; e.leaf.setMatrixAt(c, m); e.wood?.setMatrixAt(c, m); }; let edge = R, sum = 0; const total = quality.high ? 1100 : 150;
    for (const [d, i] of hits) {
      const k = i * F, T = types[D[k + 6]], s = D[k + 3], w = D[k + 4], full = T.members ? T.members.some((e) => n[e.sp] + T.members!.length > max) : n[T.sp] >= max; if (full || sum > total) { edge = d; break; }
      if (!T.members) { m.compose(pos.set(D[k], D[k + 1], D[k + 2]), q.setFromAxisAngle(up, D[k + 5]), sc.set(s * w, s, s * w)); put(T.sp); sum++; continue; }
      const a = this.stand(i, T); T.members.forEach((e, j) => { m.compose(pos.set(a[j * 3], a[j * 3 + 1], a[j * 3 + 2]), q.setFromAxisAngle(up, e.r + D[k + 5]), sc.set(e.s * s * e.w * w, e.s * s, e.s * s * e.w * w)); put(e.sp); }); sum += T.members.length;
    }
    this.u.uNear.value = edge;
    this.near.forEach((e, j) => { for (const I of [e.leaf, e.wood]) if (I) { I.count = n[j]; I.visible = n[j] > 0; if (n[j]) { I.instanceMatrix.clearUpdateRanges(); I.instanceMatrix.addUpdateRange(0, n[j] * 16); I.instanceMatrix.needsUpdate = true; } } });
  }
}
