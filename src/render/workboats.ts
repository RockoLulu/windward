import * as THREE from 'three';
import { AFLOAT, WORKBOATS, type Workboat, type WorkboatKind } from '../sim/workboats.ts';
import type { Env } from '../sim/weather.ts';
import { BOARDS, Builder, GLASS, skin, type P3, type Skin } from './build.ts';

const WHITE = skin(0xe9e8e2), BLUE = skin(0x23415f), GREEN = skin(0x2c5a45), RUST = skin(0x7a3227), DECK = skin(0x8d8270, BOARDS), DARK = skin(0x2a2d2f), GREY = skin(0x9ba2a3);
/** A round-bowed hull with sheer, bow at +x: `w` gives the half breadth along the length, 0 at the stern to 1. */
export function hull(b: Builder, L: number, B: number, side: (t: number) => number, k: Skin, trim: Skin, full = 0.62) {
  const n = 12, X = (t: number) => (t - 0.5) * L, W = (t: number) => (B / 2) * (t < full ? 0.88 + 0.12 * Math.min(1, t / 0.25) : Math.sqrt(Math.max(0, 1 - ((t - full) / (1 - full)) ** 2.3)));
  for (const s of [-1, 1]) { const rows: P3[][] = Array.from({ length: n + 1 }, (_, i) => { const t = i / n, h = side(t); return [[X(t) - (t > 0.9 ? 0.5 * (t - 0.9) * L * 0.4 : 0), -0.6, s * W(t) * 0.72], [X(t), 0.12, s * W(t) * 0.94], [X(t) + (t > 0.95 ? 0.25 : 0), h, s * W(t)]] as P3[]; }); b.patch(rows, k, s < 0); for (let i = 0; i < n; i++) b.beam([rows[i][2][0], rows[i][2][1], rows[i][2][2]], [rows[i + 1][2][0], rows[i + 1][2][1], rows[i + 1][2][2]], 0.14, trim, 0.2); }
  b.quad([X(0), -0.6, -W(0) * 0.72], [X(0), -0.6, W(0) * 0.72], [X(0), side(0), W(0)], [X(0), side(0), -W(0)], k); b.quad([X(0), -0.6, W(0) * 0.72], [X(0), -0.6, -W(0) * 0.72], [X(0), side(0), -W(0)], [X(0), side(0), W(0)], k);
  for (let i = 0; i < n; i++) { const t = i / n, u = (i + 1) / n, y = (q: number) => side(q) - 0.45; b.quad([X(t), y(t), W(t) * 0.97], [X(u), y(u), W(u) * 0.97], [X(u), y(u), -W(u) * 0.97], [X(t), y(t), -W(t) * 0.97], DECK); }
}
function rails(b: Builder, x0: number, x1: number, y: number, z: number) { const n = Math.round((x1 - x0) / 1.6); for (let i = 0; i <= n; i++) b.box(x0 + ((x1 - x0) * i) / n, y, z, 0.05, 1, 0.05, WHITE); for (const o of [0.5, 0.98]) b.box((x0 + x1) / 2, y + o, z, x1 - x0, 0.05, 0.05, WHITE); }
/** White boat for day trips: a glazed saloon, benches under the open sky, the wheelhouse in front. */
export function excursion(b: Builder) {
  const { loa: L, beam: B } = WORKBOATS.excursion; hull(b, L, B, (t) => 1.5 + 1 * t ** 4, WHITE, BLUE); b.box(-1.5, 1, 0, 17, 2.5, B - 1.1, WHITE, DECK);
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) b.window([-9 + i * 1.88, 1.9, s * (B / 2 - 0.55)], [s, 0, 0], 1.5, 1.15, 0x3a4144, 1, 1); for (const s of [-1, 1]) rails(b, -10, 3.6, 3.5, s * (B / 2 - 0.62)); for (let i = 0; i < 6; i++) for (const s of [-1, 1]) { b.box(-8.6 + i * 1.75, 3.5, s * 1.2, 0.45, 0.45, 1.5, skin(0xa87b45, BOARDS)); b.box(-8.85 + i * 1.75, 3.9, s * 1.2, 0.06, 0.5, 1.5, skin(0xa87b45, BOARDS)); }
  b.box(5, 3.3, 0, 2.8, 2.3, 3, WHITE); for (const s of [-1, 1]) b.window([5, 4.2, s * 1.5], [s, 0, 0], 2.2, 1, 0x3a4144, 2, 1); b.window([6.4, 4.2, 0], [0, 0, -1], 2.6, 1, 0x3a4144, 3, 1); b.window([3.6, 4.2, 0], [0, 0, 1], 2.6, 1, 0x3a4144, 3, 1); b.box(5, 5.6, 0, 3.3, 0.12, 3.4, BLUE); b.post(4.4, 5.7, 0, 2.6, 0.05, WHITE); b.box(-9.8, 1, 0, 0.1, 3.4, 0.1, WHITE); for (const s of [-1, 1]) for (const x of [-6, 0]) b.lathe(x, 3.6, s * (B / 2 - 0.55), [[0.36, 0], [0.36, 0.12]], skin(0xd8541e), 10);
}
/** Baltic cutter: high bow, wheelhouse aft, a mast with a boom, nets and fish boxes. */
function cutter(b: Builder) {
  const { loa: L, beam: B } = WORKBOATS.cutter; hull(b, L, B, (t) => 1.05 + 0.25 * (1 - t) ** 2 + 1.05 * t ** 2.6, GREEN, WHITE, 0.55); b.box(-2.7, 0.7, 0, 2.5, 2.5, 2.1, WHITE); for (const s of [-1, 1]) b.window([-2.7, 2.1, s * 1.05], [s, 0, 0], 1.9, 0.8, 0x4a3a2a, 2, 1); b.window([-1.45, 2.1, 0], [0, 0, -1], 1.8, 0.8, 0x4a3a2a, 3, 1); b.box(-2.7, 3.2, 0, 2.8, 0.1, 2.4, RUST);
  b.lathe(0.4, 0.7, 0, [[0.09, 0], [0.06, 7], [0, 7.05]], DECK, 8); b.beam([0.5, 1.6, 0], [4.1, 4.3, 0], 0.1, DECK); for (const p of [[5.4, 2.1, 0], [-1.2, 1.4, 1.6], [-1.2, 1.4, -1.6]] as P3[]) b.beam([0.4, 7.4, 0], p, 0.025, DARK); b.beam([-4.4, 1, 0], [-4.4, 3.6, 0], 0.09, GREY); b.beam([-4.4, 3.5, -1.3], [-4.4, 3.5, 1.3], 0.09, GREY); b.lathe(-4.4, 1.3, 0, [[0.45, -0.3], [0.5, 0.3]], skin(0x3d6a55), 8);
  for (let i = 0; i < 5; i++) b.box(1.6 + (i % 3) * 0.75, 0.95 + Math.floor(i / 3) * 0.28, 0.75 - (i > 2 ? 0.2 : 0), 0.7, 0.26, 0.45, skin(i % 2 ? 0x2f6fa8 : 0xc9502c)); for (let i = 0; i < 7; i++) { const z = 1.15 + (i % 2) * 0.25; b.beam([-0.6 + i * 0.12, 1.2, -z], [-0.5 + i * 0.13, 3.1, -z + 0.2], 0.025, DECK); b.box(-0.5 + i * 0.13, 3, -z + 0.2, 0.3, 0.4, 0.02, skin(i % 2 ? 0x17191b : 0xb3322a)); }
}
/** Flat work boat of the harbour people: a deck with a small crane, piles and buoys. */
function workboat(b: Builder) {
  const { loa: L, beam: B } = WORKBOATS.workboat; b.box(-0.4, -0.6, 0, L - 1.4, 1.5, B, BLUE, DECK); b.quad([L / 2 - 1.1, -0.4, B / 2], [L / 2 - 1.1, -0.4, -B / 2], [L / 2, 0.9, -B / 2], [L / 2, 0.9, B / 2], BLUE); b.quad([L / 2 - 1.1, 0.9, B / 2], [L / 2, 0.9, B / 2], [L / 2, 0.9, -B / 2], [L / 2 - 1.1, 0.9, -B / 2], DECK); for (const s of [-1, 1]) b.tri([L / 2 - 1.1, -0.4, s * B / 2], s > 0 ? [L / 2, 0.9, B / 2] : [L / 2 - 1.1, 0.9, -B / 2], s > 0 ? [L / 2 - 1.1, 0.9, B / 2] : [L / 2, 0.9, -B / 2], BLUE);
  b.box(-3.1, 0.9, 0.5, 1.9, 2.2, 1.9, skin(0xd98a1e)); for (const s of [-1, 1]) b.window([-3.1, 2, 0.5 + s * 0.95], [s, 0, 0], 1.4, 0.8, 0x2f3334, 1, 1); b.window([-2.15, 2, 0.5], [0, 0, -1], 1.5, 0.8, 0x2f3334, 2, 1); b.box(-3.1, 3.1, 0.5, 2.1, 0.08, 2.1, WHITE); b.post(-3.1, 3.2, 0.5, 1.4, 0.03, GREY);
  b.lathe(-0.9, 0.9, -1.1, [[0.22, 0], [0.18, 1.9], [0, 1.95]], skin(0xd9a31c), 8); b.beam([-0.9, 2.7, -1.1], [1.6, 4.2, -0.7], 0.2, skin(0xd9a31c)); b.beam([1.6, 4.2, -0.7], [3.1, 3.2, -0.4], 0.13, skin(0xd9a31c)); for (let i = 0; i < 4; i++) b.beam([-0.6, 1.1 + (i > 2 ? 0.3 : 0), 0.4 + (i % 3) * 0.32], [3.4, 1.1 + (i > 2 ? 0.3 : 0), 0.4 + (i % 3) * 0.32], 0.28, skin(0x5c4a38)); b.lathe(1.2, 1, -1.2, [[0.4, 0], [0.4, 0.5], [0.14, 1.6], [0, 1.65]], skin(0x0b6b3a), 10); b.box(3.4, 0.9, -1.2, 0.5, 0.5, 0.5, skin(0x35505c, GLASS));
}
const SKINS = [0xd9a184, 0xc98d6e, 0xe0b096], SHIRT = 0x1f3f77;
/** Someone sitting in a narrow boat, hands forward. */
export function rower(b: Builder, x: number, y: number, dir: 1 | -1, shirt: number, k: number, lean = 0.12) {
  const s = skin(SKINS[k % 3]), t = skin(shirt), hx = x + dir * lean; b.beam([x, y, 0], [hx, y + 0.52, 0], 0.4, t, 0.24); b.lathe(hx + dir * 0.03, y + 0.6, 0, [[0.05, -0.08], [0.1, 0.03], [0.11, 0.12], [0.07, 0.21], [0, 0.24]], (i) => (i > 1 ? skin([0x3b2a1e, 0x8a6a42, 0x5a3d28][k % 3]) : s), 7); for (const q of [-1, 1]) { b.beam([x, y + 0.06, q * 0.1], [x + dir * 0.75, y + 0.02, q * 0.13], 0.14, skin(0x23262b)); b.beam([hx, y + 0.42, q * 0.21], [x + dir * 0.62, y + 0.3, q * 0.12], 0.08, s); }
}
/** Narrow pointed hull with a flat deck line, bow at +x. */
export function shell(b: Builder, L: number, B: number, y0: number, h: number, k: Skin, deck: Skin, open = 0) {
  const n = 10, W = (t: number) => (B / 2) * Math.pow(Math.sin(Math.PI * (0.02 + 0.96 * t)), 0.72), X = (t: number) => (t - 0.5) * L; for (const s of [-1, 1]) b.patch(Array.from({ length: n + 1 }, (_, i) => { const t = i / n, w = W(t); return [[X(t), y0, 0], [X(t), y0 + h * 0.3, s * w * 0.75], [X(t), y0 + h, s * w]] as P3[]; }), k, s < 0);
  for (let i = 0; i < n; i++) { const t = i / n, u = (i + 1) / n, in_ = open && t > 0.5 - open && u < 0.5 + open, y = y0 + h * (in_ ? 0.55 : 1); b.quad([X(t), y, W(t)], [X(u), y, W(u)], [X(u), y, -W(u)], [X(t), y, -W(t)], in_ ? skin(0x6d4a2a, BOARDS) : deck); }
}
/** Coxed four with outriggers, blades just clear of the water. */
function four(b: Builder) { shell(b, WORKBOATS.four.loa, 0.6, -0.1, 0.32, skin(0xf0efe8), WHITE, 0.32); for (let i = 0; i < 4; i++) { const x = 2.6 - i * 1.5, s = i % 2 ? 1 : -1; rower(b, x, 0.16, -1, SHIRT, i); b.beam([x - 0.6, 0.22, 0], [x - 0.6, 0.36, s * 0.8], 0.04, GREY); b.beam([x - 0.5, 0.46, -s * 0.15], [x - 1.1, 0.1, s * 3], 0.05, WHITE); b.box(x - 1.15, 0.02, s * 3.15, 0.26, 0.05, 0.6, skin(0xb3272d)); } rower(b, -3.5, 0.12, 1, 0xd8541e, 1, -0.05); b.box(6.6, 0.22, 0, 0.1, 0.08, 0.08, WHITE); }
/** Danish inrigger for two with a cox: broad and clinker-built of wood. */
function inrigger(b: Builder) { shell(b, WORKBOATS.inrigger.loa, 1, -0.12, 0.44, skin(0x9a5f30, BOARDS), skin(0x7d4a26, BOARDS), 0.36); for (let i = 0; i < 2; i++) { const x = 1.2 - i * 1.4, s = i % 2 ? 1 : -1; rower(b, x, 0.2, -1, 0xc23a34, i + 1); b.beam([x - 0.5, 0.5, -s * 0.2], [x - 1, 0.12, s * 2.7], 0.05, skin(0xc9a469)); b.box(x - 1.05, 0.04, s * 2.85, 0.24, 0.05, 0.6, WHITE); b.box(x - 1.05, 0.045, s * 2.85, 0.25, 0.06, 0.14, skin(0xc23a34)); } rower(b, -1.9, 0.2, 1, 0xf0efe8, 0, -0.05); b.post(-3.9, 0.3, 0, 0.9, 0.02, GREY); b.box(-4.1, 0.9, 0, 0.42, 0.28, 0.02, skin(0xb3272d)); }
function kayak(b: Builder) { shell(b, WORKBOATS.kayak.loa, 0.58, -0.08, 0.3, skin(0xe2a21d), skin(0xe2a21d), 0); b.box(0, 0.2, 0, 0.9, 0.05, 0.46, DARK); rower(b, -0.1, 0.12, 1, 0xd8541e, 0, 0.02); b.beam([0.35, 0.95, 1], [0.35, 0.28, -1], 0.035, DARK); b.box(0.35, 0.86, 1.05, 0.06, 0.18, 0.36, WHITE); b.box(0.35, 0.12, -1.05, 0.06, 0.18, 0.36, WHITE); }
const SHAPES: Record<WorkboatKind, (b: Builder) => void> = { excursion, cutter, workboat, four, inrigger, kayak };

/** Small commercial craft, one mesh each, made when the first of its kind turns up. */
export class WorkboatModels {
  readonly root = new THREE.Group(); private readonly made = new Map<Workboat, THREE.Mesh>(); private readonly geo = new Map<WorkboatKind, THREE.BufferGeometry>(); private readonly material: THREE.Material; private readonly high: boolean;
  constructor(material: THREE.Material, high: boolean) { this.material = material; this.high = high; }
  update(env: Env, t: number) {
    for (const [w, m] of this.made) if (!AFLOAT.includes(w)) { m.removeFromParent(); this.made.delete(w); }
    for (const w of AFLOAT) {
      let m = this.made.get(w); if (!m) { let g = this.geo.get(w.kind); if (!g) { const b = new Builder(); b.at(0, 0, 0); SHAPES[w.kind](b); g = b.mesh(this.material)!.geometry; this.geo.set(w.kind, g); } m = new THREE.Mesh(g, this.material); m.castShadow = m.receiveShadow = this.high; m.rotation.order = 'YXZ'; this.root.add(m); this.made.set(w, m); }
      const a = env.map.shelterAt(w.x, w.z), L = w.spec.hull.loa * 0.35, fx = Math.sin(w.heading) * L, fz = -Math.cos(w.heading) * L, f = env.waves.height(w.x + fx, w.z + fz, a, 6), q = env.waves.height(w.x - fx, w.z - fz, a, 6); m.position.set(w.x, (f + q) / 2, w.z); m.rotation.set(Math.sin(t * 1.1 + w.off) * 0.02 * (1 + env.waves.hs * a * 4), Math.PI / 2 - w.heading, Math.atan2(f - q, 2 * L));
    }
  }
  dispose() { this.root.removeFromParent(); for (const g of this.geo.values()) g.dispose(); }
}
