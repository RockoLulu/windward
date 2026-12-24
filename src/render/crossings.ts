import * as THREE from 'three';
import { CROSSINGS, Crossings, type Bridge, type Ferry } from '../sim/crossings.ts';
import { mulberry } from '../sim/math.ts';
import { terrainHeight } from '../sim/world.ts';
import { BOARDS, BRICK, Builder, GLASS, METAL, SLATE, STONE, skin, type P3, type Skin } from './build.ts';
import { lampPost } from './houses.ts';

const CONCRETE = skin(0xb7b2a6, STONE), PALE = skin(0xc9c6bc), ROAD = skin(0x4a4b4c), RUST = skin(0x76503a, METAL), OLD = skin(0x7f8a84, METAL), STEEL = skin(0xaeb6b8, METAL), RAIL = skin(0x59615f), WHITE = skin(0xe8e8e2), PLANK = skin(0x7d7263, BOARDS);
/** The herring weir below the Kappeln bridge: hazel woven between stakes, in lines that lead the fish into its chambers. As surveyed. */
const WEIR: [number, number][][] = [[[7058, -8481], [7061, -8473], [7061, -8468], [7059, -8459], [7056, -8451], [7049, -8444], [7041, -8431], [7039, -8422], [7037, -8416], [7030, -8405], [7025, -8397]], [[7047, -8517], [7042, -8496], [7040, -8486], [7039, -8472], [7038, -8458], [7034, -8448], [7029, -8435], [7027, -8431], [7024, -8424], [7024, -8404], [7022, -8398]], [[7185, -8523], [7178, -8515], [7166, -8505], [7159, -8495], [7142, -8481], [7124, -8465], [7106, -8454], [7090, -8444], [7069, -8429], [7057, -8418], [7051, -8411], [7042, -8400], [7037, -8390]], [[7069, -8429], [7056, -8430]], [[7039, -8422], [7041, -8411], [7037, -8400], [7035, -8392]], [[7032, -8430], [7039, -8434], [7049, -8444], [7051, -8432]]];

/** Through truss from x0 to x1, `w` between the two sides, with a plank floor on it. `h` gives the height of the top chord along the span. */
function truss(b: Builder, x0: number, x1: number, y: number, w: number, n: number, h: (t: number) => number, k: Skin) {
  const at = (i: number, s: number, up: boolean): P3 => [x0 + ((x1 - x0) * i) / n, y + (up ? h(i / n) : 0), (s * w) / 2];
  for (const s of [-1, 1]) for (let i = 0; i <= n; i++) {
    if (i) { b.beam(at(i - 1, s, false), at(i, s, false), 0.34, k, 0.5); if (h((i - 1) / n) + h(i / n) > 0) b.beam(at(i - 1, s, true), at(i, s, true), 0.34, k, 0.42); }
    if (h(i / n) > 0.3) b.beam(at(i, s, false), at(i, s, true), 0.24, k); if (i && h((i - 1) / n) > 0 && h(i / n) > 0) b.beam(at(i - 1, s, i * 2 > n), at(i, s, i * 2 <= n), 0.2, k);
  }
  for (let i = 0; i <= n; i++) { b.beam(at(i, -1, false), at(i, 1, false), 0.3, k, 0.55); if (h(i / n) > 4) b.beam(at(i, -1, true), at(i, 1, true), 0.22, k); if (i && h((i - 1) / n) > 4 && h(i / n) > 4) b.beam(at(i - 1, i % 2 ? 1 : -1, true), at(i, i % 2 ? -1 : 1, true), 0.14, k); }
  b.box((x0 + x1) / 2, y + 0.28, 0, Math.abs(x1 - x0), 0.16, w - 0.5, PLANK, PLANK, { bottom: true }); for (const s of [-1, 1]) b.box((x0 + x1) / 2, y + 0.44, s * 0.72, Math.abs(x1 - x0), 0.12, 0.08, RUST);
}
/** Railing along x. */
function rail(b: Builder, x0: number, x1: number, y: number, z: number, k = RAIL) { const n = Math.max(1, Math.round((x1 - x0) / 2.5)); for (let i = 0; i <= n; i++) b.box(x0 + ((x1 - x0) * i) / n, y, z, 0.07, 1.1, 0.07, k); for (const o of [0.35, 0.7, 1.06]) b.box((x0 + x1) / 2, y + o, z, x1 - x0, 0.05, 0.05, k); }
/** Pier with rounded noses across the stream. */
function pier(b: Builder, x: number, w: number, d: number, top: number, k = CONCRETE) { b.box(x, -5, 0, w, top + 5, d, k); for (const s of [-1, 1]) b.lathe(x, -5, (s * d) / 2, [[w / 2, 0], [w / 2, top + 5], [0, top + 5]], k, 12); }

/** 1927, road and railway in one lane: two trusses from the south, and a leaf that rolls back on its heel under a counterweight. */
function lindaunis(b: Builder, q: Bridge) {
  const y = q.low + 0.3, [S, N] = q.reach, flat = (h: number) => (t: number) => (t < 0.01 || t > 0.99 ? 0 : h), m = (q.clear + 4.4 + S) / 2;
  truss(b, q.clear + 2.6, m, y, 5.6, 8, flat(5.4), OLD); truss(b, m, S, y, 5.6, 8, flat(5.4), OLD); pier(b, q.clear + 2.2, 4.2, 7.4, q.low - 0.1); pier(b, m, 2.6, 7, q.low - 0.1); pier(b, -q.clear - 3.2, 6.4, 8, q.low + 0.2);
  b.box(S + 2, -3, 0, 5, y + 3.2, 7.2, CONCRETE); b.box((-N - q.clear - 6) / 2 - 1, y - 0.6, 0, N - q.clear, 1, 6, OLD, PLANK, { bottom: true }); b.box(-N - 2, -3, 0, 6, y + 3.2, 7.6, CONCRETE);
  // Track and lane on the dams.
  for (const [a, e] of [[S + 4, S + 120], [-N - 100, -N - 4]]) { const n = 8; for (let i = 0; i < n; i++) { const x0 = a + ((e - a) * i) / n, x1 = a + ((e - a) * (i + 1)) / n; b.box((x0 + x1) / 2, y - 2, 0, x1 - x0, 2.4, 5.4, skin(0x8d8576, STONE), ROAD); for (const s of [-1, 1]) b.box((x0 + x1) / 2, y + 0.4, s * 0.72, x1 - x0, 0.06, 0.08, RUST); } }
  // Dolphins that lead into the opening, and the bridge keeper's cabin on its pier.
  for (const s of [-1, 1]) for (const o of [1, -1]) for (let i = 0; i < 4; i++) { const x = s * (q.clear + 0.4 + i * 1.3), z = o * (8 + i * 6); for (const e of [0, 1, 2]) b.lathe(x + Math.cos(e * 2.1) * 0.4, -5, z + Math.sin(e * 2.1) * 0.4, [[0.2, 0], [0.17, 7.4], [0, 7.5]], skin(0x4b4238), 6); if (i < 3) b.beam([x, 1.3, z], [x + s * 1.3, 1.3, z + o * 6], 0.25, skin(0x6a5c4a, BOARDS), 0.4); }
  b.box(-q.clear - 4.4, q.low + 0.1, -5.6, 3, 5.6, 3, skin(0xa4553d, BRICK), skin(0x55524e, SLATE)); for (const s of [-1, 1]) b.window([-q.clear - 4.4 + s * 1.5, q.low + 3.2, -5.6], [0, 0, -s], 2, 1.4, 0xe6e3da, 3, 1); b.window([-q.clear - 4.4, q.low + 3.2, -7.1], [-1, 0, 0], 2, 1.4, 0xe6e3da, 3, 1);
}
function lindaunisLeaf(b: Builder, q: Bridge) {
  const L = q.clear * 2 + 2.4; truss(b, 0, L, 0, 5.6, 6, (t) => 5.6 - 3.2 * t, OLD);
  // The quadrant it rolls on and the weight over the road.
  for (const s of [-1, 1]) { let p: P3 | null = null; for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 - (i / 8) * 1.75, c: P3 = [Math.cos(a) * 5.4, 5.4 + Math.sin(a) * 5.4, s * 2.8]; if (p) b.beam(p, c, 0.45, OLD, 0.5); if (i % 2 === 0) b.beam([0, 5.4, s * 2.8], c, 0.28, OLD); p = c; } } b.box(-4.6, 5.6, 0, 3.4, 3.6, 7, skin(0x9a978c, STONE), undefined, { bottom: true });
}
/** The new one next door: piers up, spans set from both banks, nothing yet over the channel. */
function lindaunisNew(b: Builder, q: Bridge) {
  const y = q.low, [S, N] = q.reach; for (const [a, e, d] of [[q.clear + 1, S, 1], [-N, -q.clear - 1, -1]] as const) { const w = e - a, n = Math.max(1, Math.round(w / 30)); for (let i = 0; i <= n; i++) pier(b, a + (w * i) / n, i === (d > 0 ? 0 : n) ? 4.4 : 2, i === (d > 0 ? 0 : n) ? 16 : 11, y - 0.2, PALE); const gap = d > 0 ? 3 : 0; for (const s of [-4.4, -1.5, 1.5, 4.4]) b.box((a + e) / 2 + gap, y, s, w - gap * 2, 1.5, 0.5, RUST, RUST, { bottom: true }); b.box((a + e) / 2 + d * 14, y + 1.5, 0, w - 28, 0.4, 13.4, PALE, PALE, { bottom: true }); for (const s of [-1, 1]) rail(b, d > 0 ? a + 28 : a, d > 0 ? e : e - 28, y + 1.9, s * 6.5, skin(0xc8952c)); }
  // A pontoon with a crawler crane.
  const X = q.clear + 30, Z = 24; b.box(X, -0.6, Z, 26, 1.9, 11, skin(0x5b4238, METAL), PLANK); b.box(X - 4, 1.3, Z, 6, 1.1, 4.6, skin(0x2b2d2e)); b.box(X - 5, 2.4, Z, 5.4, 2.6, 3.2, skin(0xd9a31c)); for (const s of [-0.6, 0.6]) b.beam([X - 3, 3, Z + s], [X + 13, 31, Z + s * 0.4], 0.16, skin(0xd9a31c)); for (let i = 0; i < 14; i++) { const p = (t: number, s: number): P3 => [X - 3 + 16 * t, 3 + 28 * t, Z + s * (0.6 - 0.2 * t)]; b.beam(p(i / 14, i % 2 ? 1 : -1), p((i + 1) / 14, i % 2 ? -1 : 1), 0.09, skin(0xd9a31c)); } b.beam([X + 13, 31, Z], [X + 13, 9, Z], 0.05, RAIL); b.beam([X - 6.5, 5, Z], [X + 13, 31, Z], 0.06, RAIL);
}

/** 2002: a broad concrete road bridge with two pairs of steel leaves side by side. */
function kappeln(b: Builder, q: Bridge) {
  const top = q.low + 1.5, [E, W] = q.reach, H = q.clear + 2.2;
  for (const [a, e] of [[H + 2.2, E], [-W, -H - 2.2]]) { const n = Math.round((e - a) / 31); b.box((a + e) / 2, q.low + 0.7, 0, e - a, 0.8, 24, PALE, ROAD, { bottom: true }); for (const s of [-8.6, -3.2, 3.2, 8.6]) b.box((a + e) / 2, q.low - 0.3, s, e - a, 1, 1.5, PALE, PALE, { bottom: true }); for (let i = 1; i < n; i++) pier(b, a + ((e - a) * i) / n, 1.6, 19, q.low - 0.3); for (const s of [-1, 1]) { rail(b, a, e, top, s * 11.7); b.box((a + e) / 2, top, s * 10.2, e - a, 0.18, 2.6, skin(0xa8a49a)); for (let x = a + 8; x < e; x += 31) lampPost(b, x, top, s * 11.2, 6, 0x6a7072); } b.box((a + e) / 2, top, 0, e - a, 0.25, 0.8, skin(0xa8a49a)); }
  for (const s of [-1, 1]) { pier(b, s * H, 4.4, 26, q.low + 0.4); b.box(s * H, q.low + 0.4, 0, 4.4, 1.1, 24, PALE, ROAD); for (const e of [-1, 1]) rail(b, s * H - 2.2, s * H + 2.2, top, e * 11.9); }
  // Down to the streets.
  for (const [s, r] of [[1, E], [-1, W]]) { b.quad([s * r, top, s * 12], [s * (r + 45), top - 0.5, s * 12], [s * (r + 45), top - 0.5, -s * 12], [s * r, top, -s * 12], ROAD); for (const e of [-1, 1]) { const [u, v] = s * e > 0 ? [r, r + 45] : [r + 45, r]; b.wall([s * u, -2, e * 12], [s * v, -2, e * 12], top + 1.8, PALE, false); } }
  // The keeper's house stands on the eastern pier, glass all round on top.
  const x = H, z = 15.2; b.box(x, -5, z, 5, 9.6, 5, CONCRETE); b.box(x, 4.6, z, 5.4, 4.4, 5.4, WHITE); prismGlass(b, x, 9, z, 6.2, 2.7); b.box(x, 11.7, z, 7.2, 0.35, 7.2, skin(0x4c5356, METAL)); b.post(x, 12, z, 4.5, 0.05, RAIL);
  for (const s of [-1, 1]) for (const o of [1, -1]) for (let i = 0; i < 4; i++) { const p = s * (q.clear + 0.5 + i * 1.1), u = o * (17 + i * 7); for (const e of [0, 1, 2]) b.lathe(p + Math.cos(e * 2.1) * 0.45, -5, u + Math.sin(e * 2.1) * 0.45, [[0.25, 0], [0.25, 7.2], [0, 7.3]], skin(0x55595a, METAL), 6); if (i < 3) b.beam([p, 1.4, u], [p + s * 1.1, 1.4, u + o * 7], 0.3, skin(0x6a5c4a, BOARDS), 0.5); }
}
function prismGlass(b: Builder, x: number, y: number, z: number, w: number, h: number) { b.box(x, y, z, w, h, w, skin(0x35505c, GLASS)); for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) if (i || j) b.box(x + (i * w) / 2, y, z + (j * w) / 2, 0.16, h, 0.16, WHITE); }
/** One leaf, 11.4 m wide, from its hinge out to the middle. */
function kappelnLeaf(b: Builder, q: Bridge) { const L = q.clear + 1; b.box(L / 2, -0.2, 0, L, 0.25, 11.4, STEEL, ROAD, { bottom: true }); for (const s of [-4.6, -1.6, 1.6, 4.6]) { const u = (o: number): P3[] => [[0, -1.7, s + o], [L, -0.7, s + o], [L, -0.2, s + o], [0, -0.2, s + o]], [a, c, d, e] = u(0.18), [f, g, h, i] = u(-0.18); b.quad(a, c, d, e, STEEL); b.quad(g, f, i, h, STEEL); b.quad(f, g, c, a, STEEL); } for (let x = 2; x < L; x += 2.6) b.box(x, -0.8, 0, 0.2, 0.6, 11, STEEL, STEEL, { bottom: true }); for (const s of [-1, 1]) rail(b, 0, L, 0.05, s * 5.6, STEEL); }

function ferry(b: Builder, f: Ferry) {
  const L = f.half * 2 - 5, W = f.beam * 2, big = f.half > 12, hull = skin(big ? 0x2f4a63 : 0x3f6a4d, METAL), r = mulberry(f.half * 7); b.box(0, -0.7, 0, L, 1.5, W, hull, ROAD); b.box(0, 0.45, 0, L + 0.1, 0.2, W + 0.16, WHITE);
  for (const s of [-1, 1]) { const x = (s * L) / 2, p = (u: number, v: number, z: number): P3 => [x + s * u, v, z * (W / 2 - 0.6) * s]; b.quad(p(0, 0.85, 1), p(4.4, 1.5, 1), p(4.4, 1.5, -1), p(0, 0.85, -1), skin(0x7a7f80, METAL)); b.quad(p(0, 0.6, -1), p(4.4, 1.3, -1), p(4.4, 1.3, 1), p(0, 0.6, 1), hull); rail(b, -L / 2, L / 2, 0.8, s * (W / 2 - 0.12), WHITE); b.beam([x, 0.8, -W / 2 + 0.3], [x, 4.4, -W / 2 + 0.3], 0.14, WHITE); }
  // Wheelhouse up on one side, clear of the lane.
  const z = W / 2 + 0.3; b.box(0, 0.8, z, big ? 7 : 4, 2.3, 1.7, WHITE); b.box(0, 3.1, z - 0.2, 2.8, 2.1, 2.2, WHITE); for (const s of [-1, 1]) b.window([s * 1.4, 3.6, z - 0.2], [0, 0, -s], 1.8, 1.2, 0x3a4144, 2, 1); b.window([0, 3.6, z + 0.9], [1, 0, 0], 2.4, 1.2, 0x3a4144, 3, 1); b.window([0, 3.6, z - 1.3], [-1, 0, 0], 2.4, 1.2, 0x3a4144, 3, 1); b.box(0, 5.2, z - 0.2, 3.3, 0.14, 2.7, skin(0xc8cbc9, METAL)); b.post(0, 5.3, z - 0.2, 2.4, 0.04, WHITE); for (const s of [-1, 1]) b.box(s * 2.5, 1.2, -W / 2 - 0.05, 0.7, 0.7, 0.1, skin(0xd8541e));
  const cars = [0x8a1f1c, 0xd9dad6, 0x26394f, 0x4d5450, 0x9aa3a8]; for (let i = 0; i < (big ? 6 : 2); i++) { const x = big ? (Math.floor(i / 2) - 1) * 5.4 + (r() - 0.5) * 0.4 : (i - 0.5) * 5.6, o = big ? (i % 2 ? 1.7 : -1.7) : -0.3, k = skin(cars[Math.floor(r() * 5)], METAL); b.box(x, 1.1, o, 4.2, 0.65, 1.7, k); b.box(x - 0.2, 1.75, o, 2.4, 0.55, 1.5, skin(0x2a363c, GLASS), k); for (const u of [-1.35, 1.35]) for (const v of [-0.75, 0.75]) b.box(x + u, 0.82, o + v, 0.6, 0.5, 0.24, skin(0x1c1c1d)); }
}
function weir(b: Builder) {
  const r = mulberry(1492), stake = skin(0x6d6152), brush = skin(0x4d4335, BOARDS); b.at(0, 0, 0);
  for (const l of WEIR) for (let i = 1; i < l.length; i++) { const [a, c] = [l[i - 1], l[i]], S = Math.hypot(c[0] - a[0], c[1] - a[1]), n = Math.ceil(S / 0.45); for (let k = 0; k < n; k++) { const t = k / n, x = a[0] + (c[0] - a[0]) * t + (r() - 0.5) * 0.12, z = a[1] + (c[1] - a[1]) * t + (r() - 0.5) * 0.12; b.lathe(x, -1, z, [[0.055, 0], [0.04, 2 + r() * 0.55]], stake, 4); } for (const s of [0, 1]) { const [p, q] = s ? [a, c] : [c, a]; b.wall([p[0], -0.6, p[1]], [q[0], -0.6, q[1]], 1.15, brush, false); } }
}

type Lamp = { s: THREE.Sprite; b: number; green: boolean };
/** Bridges with their moving leaves and signals, the cable ferries and the herring weir. */
export class CrossingModels {
  readonly root = new THREE.Group(); private readonly leaves: { g: THREE.Object3D; b: number; dir: number; max: number; roll: number; x: number }[] = []; private readonly ferries: THREE.Object3D[] = []; private readonly lamps: Lamp[] = []; private readonly glow: THREE.CanvasTexture;
  constructor(material: THREE.Material, high: boolean) {
    const X = CROSSINGS ?? new Crossings(), add = (f: (b: Builder) => void, to: THREE.Object3D = this.root) => { const b = new Builder(); b.at(0, 0, 0); f(b); const m = b.mesh(material); if (m) { m.castShadow = m.receiveShadow = high; to.add(m); } return m; };
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!, q = g.createRadialGradient(32, 32, 0, 32, 32, 32); for (const [t, a] of [[0, 1], [0.16, 0.95], [0.26, 0.34], [0.6, 0.08], [1, 0]]) q.addColorStop(t, `rgba(255,255,255,${a})`); g.fillStyle = q; g.fillRect(0, 0, 64, 64); this.glow = new THREE.CanvasTexture(c);
    X.bridges.forEach((b, i) => {
      const at = new THREE.Group(); at.position.set(b.x, 0, b.z); at.rotation.y = Math.atan2(-b.uz, b.ux); this.root.add(at); const old = i === 0; add((q) => (old ? lindaunis(q, b) : b.gap ? lindaunisNew(q, b) : kappeln(q, b)), at); if (b.gap) return;
      const leaf = (f: (q: Builder) => void, x: number, z: number, y: number, dir: number, max: number, roll: number) => { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.order = 'YZX'; if (dir < 0) g.rotation.y = Math.PI; at.add(g); add(f, g); this.leaves.push({ g, b: i, dir, max, roll, x }); };
      if (old) leaf((q) => lindaunisLeaf(q, b), -b.clear - 1.2, 0, b.low + 0.3, 1, 1.4, 5.4); else for (const z of [-6, 6]) { leaf((q) => kappelnLeaf(q, b), -b.clear - 1, z, b.low + 1.5, 1, 1.32, 0); leaf((q) => kappelnLeaf(q, b), b.clear + 1, z, b.low + 1.5, -1, 1.32, 0); }
      // Two reds: wait. Two greens: go.
      for (const s of [-1, 1]) for (const v of [-1, 1]) { const x = s * (b.clear + 2.2), z = v * (b.deck + (old ? 4.2 : 3.6)), y = old ? 4.6 : 5.6; add((q) => { q.post(x, 0, z, y + 0.4, 0.09, RAIL); q.box(x, y - 0.55, z, 2.2, 2, 0.1, skin(0x1d2021)); }, at); for (const o of [-0.5, 0.5]) for (const green of [false, true]) { const p = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: green ? 0x18ff6a : 0xff2a18, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); p.position.set(x + o, y + (green ? 0 : 0.85), z + v * 0.25); p.renderOrder = 23; at.add(p); this.lamps.push({ s: p, b: i, green }); } }
    });
    for (const f of X.ferries) { const g = new THREE.Group(); g.rotation.y = Math.atan2(-f.uz, f.ux); this.root.add(g); add((b) => ferry(b, f), g); this.ferries.push(g); add((b) => { for (const s of [0, 1]) { const o = s ? f.run : 0, d = s ? 1 : -1, x = f.ax + f.ux * o, z = f.az + f.uz * o; b.at(x, 0, z, Math.atan2(-f.uz * d, f.ux * d)); const h = Math.max(1.4, terrainHeight(x + f.ux * d * 26, z + f.uz * d * 26) + 0.12); b.quad([-6, -0.9, 3.6], [8, 1.15, 3.6], [8, 1.15, -3.6], [-6, -0.9, -3.6], CONCRETE); b.quad([8, 1.15, 3.6], [28, h, 3], [28, h, -3], [8, 1.15, -3.6], ROAD); for (const e of [-1, 1]) { const [u, v] = e > 0 ? [-6, 8] : [8, -6]; b.wall([u, -3, e * 3.6], [v, -3, e * 3.6], 4.1, CONCRETE, false); b.box(10, 0.4, e * 4.4, 0.14, 2.6, 0.14, WHITE); } } }); }
    add(weir); this.update(1, 1, 1);
  }
  update(t: number, day: number, glow: number) {
    const X = CROSSINGS; if (!X) return;
    for (const l of this.leaves) { const o = X.bridges[l.b].open, a = l.max * o * o * (3 - 2 * o); l.g.rotation.z = a; if (l.roll) l.g.position.x = l.x - a * l.roll * 0.6; }
    X.ferries.forEach((f, i) => { this.ferries[i].position.set(f.ax + f.ux * f.s, Math.sin(t * 0.9 + i) * 0.03, f.az + f.uz * f.s); });
    for (const l of this.lamps) { const b = X.bridges[l.b], go = b.state === 'open', on = l.green ? go : !go; l.s.visible = on; if (on) l.s.scale.setScalar(1.5 + 2.4 * (1 - day)); (l.s.material as THREE.SpriteMaterial).opacity = Math.min(1, glow); }
  }
  dispose() { this.root.removeFromParent(); this.glow.dispose(); for (const l of this.lamps) (l.s.material as THREE.Material).dispose(); }
}
