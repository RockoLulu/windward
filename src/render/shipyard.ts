import { clamp, lerp, mulberry, smooth } from '../sim/math.ts';
import { SHIPS, type ShipKind } from '../sim/ships.ts';
import { Builder, skin, type P3, type Skin } from './build.ts';

/** What a face of a ship is made of; drawn in the shader of ships.ts. */
export const PAINT = 0, STEEL = 1, GEL = 2, BOX = 3, DOOR = 4, GLASS = 5, PORT = 6, DECK = 7, TEAK = 8, RAIL = 9, HATCH = 10;
/** Where the lights are, metres: masthead lights forward and aft, side lights, stern light, and what glows over the decks. */
export interface Lamps { fore: P3; aft: P3 | null; side: P3; stern: P3; deck: P3[] }
export interface Built { b: Builder; lamps: Lamps }

const WHITE = skin(0xdfe1df), GREY = skin(0x8b9194), DARK = skin(0x23282c), BLACK = skin(0x121416), ORANGE = skin(0xd9500f);
type XZ = [number, number];
/** The hull as a few numbers. Rows run from below the water to the rail, stations from stern to bow. */
interface Lines { L: number; B: number; /** Rail amidships, and how much it rises at the ends. */ D: number; bow: number; stern: number; /** Overhang of the stem and of the counter. */ rake: number; counter: number; /** Share of the length over which the waterline and the deck close to the stem. */ enter: number; deck: number; /** Width of the transom at the deck. */ transom: number; /** Rail raised over the forecastle from this share of the length on. */ castle?: [from: number, up: number]; /** Both ends the same. */ twin?: true; /** Small craft: a V-shaped bottom this deep instead of walls going down. */ vee?: number }

export class Hull {
  readonly l: Lines; constructor(l: Lines) { this.l = l; }
  top(u: number) { const l = this.l; return l.D + l.bow * smooth(0.62, 1, u) ** 1.4 + l.stern * smooth(0.25, 0, u) + (l.castle ? l.castle[1] * smooth(l.castle[0] - 0.012, l.castle[0] + 0.012, u) : 0); }
  x(u: number, y: number) { const l = this.l, h = clamp(y / this.top(1), 0, 1), xf = l.L / 2 - l.rake * (1 - h ** 0.85), xa = l.twin ? -xf : -l.L / 2 + l.counter * (1 - clamp(y / this.top(0), 0, 1)); return lerp(xa, xf, u); }
  half(u: number, y: number): number {
    const l = this.l; if (l.twin && u < 0.5) u = 1 - u; const h = clamp(y / this.top(u), 0, 1), e = lerp(l.enter, l.deck, h ** 0.7), t = clamp((1 - u) / e, 0, 1), f = 1 - (1 - t) ** lerp(1.7, 2.5, h);
    const a = l.twin ? 1 : lerp(l.transom * smooth(-1.4, this.top(0) * 0.45, y), 1, Math.sin(clamp(u / 0.24, 0, 1) * Math.PI / 2)); return (l.B / 2) * f * a * (l.vee && y < 0 ? clamp(1 + y / l.vee, 0, 1) ** 0.75 : 1);
  }
  /** Half breadth at a place along the ship. */
  at(x: number, y: number) { let u = clamp(x / this.l.L + 0.5, 0, 1); for (let i = 0; i < 4; i++) u = clamp(u + (x - this.x(u, y)) / this.l.L, 0, 1); return this.half(u, y); }
  railAt(x: number) { return this.top(clamp(x / this.l.L + 0.5, 0, 1)); }
}

/** Tools of the yard: everything is measured with x ahead, y above the water, z to starboard. */
export class Yard {
  readonly b = new Builder(); readonly d: number; readonly rnd: () => number;
  constructor(detail: number, seed: number) { this.d = detail; this.rnd = mulberry(seed + 11); this.b.at(0, 0, 0); }
  hull(h: Hull, boot: number, under: number, side: Skin, band?: [y: number, h: number, c: Skin]) {
    const n = [14, 22, 34][this.d], us = Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return h.l.twin ? 0.5 - 0.5 * Math.cos(t * Math.PI) : lerp(t, Math.sin((t * Math.PI) / 2), 0.62); });
    const sheet = (y0: (u: number) => number, y1: (u: number) => number, rows: number, k: Skin) => { for (const s of [-1, 1]) this.b.patch(us.map((u) => Array.from({ length: rows + 1 }, (_, j): P3 => { const y = lerp(y0(u), y1(u), j / rows); return [h.x(u, y), y, s * h.half(u, y)]; })), k, s > 0);
      if (!h.l.twin) for (let j = 0; j < rows; j++) { const a = lerp(y0(0), y1(0), j / rows), b = lerp(y0(0), y1(0), (j + 1) / rows); this.b.quad([h.x(0, a), a, -h.half(0, a)], [h.x(0, a), a, h.half(0, a)], [h.x(0, b), b, h.half(0, b)], [h.x(0, b), b, -h.half(0, b)], k); } };
    sheet(() => -(h.l.vee ?? 1.7), () => boot, 3, skin(under, STEEL)); if (band) { sheet(() => boot, () => band[0], this.d ? 3 : 1, side); sheet(() => band[0], () => band[0] + band[1], 1, band[2]); sheet(() => band[0] + band[1], (u) => h.top(u), this.d ? 4 : 2, side); } else sheet(() => boot, (u) => h.top(u), this.d ? 7 : 3, side);
  }
  /** Deck between two places, at a height or so far below the rail. */
  deck(h: Hull, x0: number, x1: number, y: number | ((x: number) => number), k: Skin) { const n = Math.max(2, Math.round((x1 - x0) / (this.d ? 5 : 12))), Y = typeof y === 'number' ? () => y : y; for (let i = 0; i < n; i++) { const a = lerp(x0, x1, i / n), b = lerp(x0, x1, (i + 1) / n), p = h.at(a, Y(a)) - 0.05, q = h.at(b, Y(b)) - 0.05; this.b.quad([a, Y(a), -p], [b, Y(b), -q], [b, Y(b), q], [a, Y(a), p], k); } }
  /** Plan of a deckhouse: up the port side, round the front, down the starboard side. */
  plan(x0: number, x1: number, hw: number, nose: number): XZ[] { if (!nose) return [[x0, -hw], [x1, -hw], [x1, hw], [x0, hw]]; const n = this.d > 1 ? 10 : 6, o: XZ[] = [[x0, -hw]]; for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + (i / n) * Math.PI; o.push([x1 - nose + nose * Math.cos(a) ** 0.75, hw * Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.85]); } o.push([x0, hw]); return o; }
  /** One storey: walls that lean in at the front by `rake` and at the back by `back`, a roof that stands out, and a row of windows. */
  tier(o: { x0: number; x1: number; hw: number; y: number; h: number; nose?: number; rake?: number; back?: number; tuck?: number; k?: Skin; roof?: [out: number, thick: number, k: Skin, aft?: number]; glass?: [sill: number, high: number, pane: number, gap: number, c?: number, front?: boolean, sides?: [number, number]] }) {
    const { x0, x1, hw, y, h, nose = 0, rake = 0, back = 0, tuck = 0, k = WHITE } = o, P = this.plan(x0, x1, hw, nose), mid = nose ? x1 - nose : (x0 + x1) / 2, up = (p: XZ, t: number): P3 => { const f = p[0] > mid ? (nose ? (p[0] - mid) / nose : 1) : 0, a = p[0] <= x0 + 1e-6 ? 1 : 0; return [p[0] - f * rake * t + a * back * t, y + h * t, p[1] * (1 - (tuck * t) / hw)]; };
    const N = P.length, side = (i: number) => { const a = P[i], b = P[(i + 1) % N]; this.b.quad(up(a, 0), up(b, 0), up(b, 1), up(a, 1), k, [[h, 9], [h, 9], [0.12, 9], [0.12, 9]]); };
    if (nose) { side(0); side(N - 2); side(N - 1); this.b.patch(P.slice(1, N - 1).map((p) => [up(p, 0), up(p, 1)]), k); } else for (let i = 0; i < N; i++) side(i);
    if (o.roof) { const [out, th, c, aft = out] = o.roof, R = this.plan(x0 + back - aft, x1 - rake + out, hw - tuck + out, nose ? nose + out : 0), t = y + h, C: P3 = [(x0 + x1) / 2, t + th, 0]; for (let i = 0; i < R.length; i++) { const a = R[i], b = R[(i + 1) % R.length]; this.b.quad([a[0], t, a[1]], [b[0], t, b[1]], [b[0], t + th, b[1]], [a[0], t + th, a[1]], skin(WHITE.c, k.m)); this.b.tri([a[0], t + th, a[1]], [b[0], t + th, b[1]], C, c); if (this.d) this.b.tri([a[0], t, a[1]], [b[0], t, b[1]], [C[0], t, 0], WHITE, [[0.2, 9], [0.2, 9], [0.2, 9]]); } }
    if (o.glass) { const [sill, high, pane, gap, c = WHITE.c, front = true, only] = o.glass; for (let i = 0; i < N - 1; i++) { const nosey = i > 0 && i < N - 2 || (!nose && i === 1); if (nosey && !front) continue; let a = P[i], b = P[i + 1]; if (only && !nosey) { const s = Math.sign(a[1]); a = [s < 0 ? only[0] : only[1], a[1]]; b = [s < 0 ? only[1] : only[0], b[1]]; } this.pane(up(a, sill / h), up(b, sill / h), up(b, (sill + high) / h), up(a, (sill + high) / h), pane, gap, c); } }
  }
  /** Windows in a row over a wall. */
  pane(a: P3, b: P3, c: P3, e: P3, w: number, gap: number, frame: number, kind = GLASS) {
    const L = Math.hypot(b[0] - a[0], b[2] - a[2]), n = Math.max(1, Math.round(L / w)), nx = (b[2] - a[2]) / L, nz = -(b[0] - a[0]) / L, s = (nx * (a[0] + b[0]) * 0.02 + nz * (a[2] + b[2]) >= 0 ? 1 : -1) * 0.05, q = (p: P3): P3 => [p[0] + nx * s, p[1], p[2] + nz * s], r: [number, number] = [this.rnd(), gap];
    this.b.quad(q(a), q(b), q(c), q(e), skin(frame, kind), [r, r, r, r], [[0, 0], [n, 0], [n, 1], [0, 1]]);
  }
  ports(h: Hull, x0: number, x1: number, y: number, step: number, r: number) { if (!this.d) return; const n = Math.max(1, Math.round((x1 - x0) / 9)); for (const s of [-1, 1]) for (let i = 0; i < n; i++) { const a = lerp(x0, x1, i / n), b = lerp(x0, x1, (i + 1) / n), p = (x: number, v: number): P3 => [x, v, s * h.at(x, v)]; this.pane(p(a, y - r), p(b, y - r), p(b, y + r), p(a, y + r), step, (2 * r) / step, 0, PORT); } }
  /** Guard rails along points; the wires are drawn in the shader. */
  rail(p: P3[], h = 1.05, k = WHITE.c) { if (this.d < 1) return; let u = 0; for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], L = Math.hypot(b[0] - a[0], b[2] - a[2]); this.b.quad(a, b, [b[0], b[1] + h, b[2]], [a[0], a[1] + h, a[2]], skin(k, RAIL), null, [[u, 0], [u + L, 0], [u + L, 1], [u, 1]]); u += L; } }
  /** Rail along the edge of the deck. */
  edge(h: Hull, x0: number, x1: number, y: (x: number) => number, inset = 0.15, high = 1.05) { for (const s of [-1, 1]) { const n = Math.max(2, Math.round((x1 - x0) / 6)); this.rail(Array.from({ length: n + 1 }, (_, i): P3 => { const x = lerp(x0, x1, i / n); return [x, y(x), s * Math.max(0.02, h.at(x, y(x)) - inset)]; }), high); } }
  /** Rail round a roof. */
  round(x0: number, x1: number, hw: number, y: number, nose = 0, aft = true) { const p = this.plan(x0, x1, hw, nose).map(([x, z]): P3 => [x, y, z]); this.rail(aft ? [...p, p[0]] : p); }
  beam(a: P3, b: P3, w: number, k: Skin, h = w) { this.b.beam(a, b, w, k, h); }
  /** Box from corner to corner, seen from the middle of its foot. */
  box(x: number, y: number, z: number, l: number, h: number, w: number, k: Skin, top = k) { this.b.box(x, y, z, l, h, w, k, top); }
  pole(x: number, y: number, z: number, h: number, r: number, k: Skin, seg = this.d > 1 ? 8 : 5) { this.b.post(x, y, z, h, r, k, seg); }
  /** A covered lifeboat hanging in its davits. */
  lifeboat(x: number, y: number, z: number, l: number, c = ORANGE) {
    const s = Math.sign(z), w = l * 0.17, n = this.d > 1 ? 9 : 5, m = this.d > 1 ? 9 : 6; this.b.patch(Array.from({ length: n + 1 }, (_, i) => { const t = (i / n) * 2 - 1, f = Math.sqrt(Math.max(0, 1 - Math.abs(t) ** 2.6)); return Array.from({ length: m + 1 }, (_, j): P3 => { const a = (j / m) * Math.PI * 2; return [x + (t * l) / 2, y + w * 1.05 + Math.sin(a) * w * f * (Math.sin(a) > 0 ? 1.05 : 0.95), z + Math.cos(a) * w * f]; }); }), (_, j) => (j / m > 0.5 ? WHITE : c));
    if (this.d) for (const q of [-0.34, 0.34]) { this.beam([x + q * l, y - 0.4, z - s * w * 1.5], [x + q * l, y + w * 2.5, z - s * w * 1.2], 0.24, WHITE); this.beam([x + q * l, y + w * 2.5, z - s * w * 1.2], [x + q * l, y + w * 2.7, z + s * w * 0.2], 0.2, WHITE); if (this.d > 1) this.beam([x + q * l, y + w * 2.7, z], [x + q * l, y + w * 1.9, z], 0.05, DARK); }
  }
  funnel(x: number, y: number, l: number, w: number, h: number, k: Skin, band: Skin, rake = 0.12) {
    const n = this.d ? 14 : 8, ring = (t: number): P3[] => Array.from({ length: n + 1 }, (_, i) => { const a = (i / n) * Math.PI * 2; return [x - rake * h * t + Math.cos(a) * (l / 2) * (1 - 0.12 * t), y + h * t, Math.sin(a) * (w / 2) * (1 - 0.1 * t)]; });
    this.b.patch([ring(0), ring(0.45)], k); this.b.patch([ring(0.45), ring(0.8)], band); this.b.patch([ring(0.8), ring(1)], BLACK); const top = ring(0.97), c: P3 = [x - rake * h, y + h * 0.96, 0]; for (let i = 0; i < n; i++) this.b.tri(top[i], top[i + 1], c, BLACK);
    if (this.d) for (const z of [-0.2, 0.15]) this.pole(x - rake * h + 0.4, y + h * 0.96, z * w, h * 0.16, Math.min(0.32, w * 0.09), DARK);
  }
  /** Mast with yards, radar and aerials. */
  mast(x: number, y: number, h: number, w = 1, k = WHITE) {
    this.beam([x, y, 0], [x - h * 0.06, y + h, 0], 0.16 * w + 0.1, k); if (!this.d) return; const t = (f: number): P3 => [x - h * 0.06 * f, y + h * f, 0];
    for (const [f, s] of [[0.42, 1.5], [0.68, 1.1]] as const) { const p = t(f); this.beam([p[0], p[1], -s * w], [p[0], p[1], s * w], 0.09, k); } const r = t(0.42); this.beam([r[0], r[1], 0], [r[0] + 0.9 * w, r[1], 0], 0.12, k); this.box(r[0] + 0.9 * w, r[1] + 0.12, 0, 0.24 * w, 0.2, 2.3 * w, WHITE); const q = t(0.68); this.box(q[0] + 0.35, q[1] + 0.1, 0, 0.2, 0.16, 1.4 * w, WHITE);
    if (this.d > 1) { for (const s of [-1, 1]) { this.pole(q[0], q[1], s * w, h * 0.42, 0.025, k, 4); this.pole(r[0], r[1], s * 1.4 * w, h * 0.3, 0.02, k, 4); } }
  }
  dome(x: number, y: number, z: number, r: number) { this.pole(x, y, z, r * 0.7, r * 0.35, WHITE); this.b.lathe(x, y + r * 0.6, z, Array.from({ length: 6 }, (_, i): [number, number] => { const a = (i / 5) * Math.PI * 0.5; return [r * Math.cos(a), (i ? r * 0.35 : 0) + r * Math.sin(a) * 0.9]; }), WHITE, this.d > 1 ? 14 : 8); }
/** Flat ring facing abeam: lifebuoys and tyres. */
  ring(x: number, y: number, z: number, r: number, hole: number, k: Skin, other = k) { const n = 10, p = (a: number, R: number): P3 => [x + Math.cos(a) * R, y + Math.sin(a) * R, z]; for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832; this.b.quad(p(a, r), p(b, r), p(b, hole), p(a, hole), i % 5 === 0 ? other : k); } }
  buoy(x: number, y: number, z: number) { if (this.d > 1) this.ring(x, y, z, 0.36, 0.21, ORANGE, WHITE); }
  anchor(h: Hull, x: number, y: number) { if (!this.d) return; const k = clamp(h.l.L / 110, 0.32, 1); for (const s of [-1, 1]) { const z = s * (h.at(x, y) + 0.1 * k); this.box(x, y - 0.7 * k, z, 0.35 * k, 1.7 * k, 0.3 * k, DARK); this.box(x, y - k, z, 1.7 * k, 0.45 * k, 0.35 * k, DARK); } }
  /** Fenders, bollards and winches: the clutter of a working foredeck. */
  gear(h: Hull, x: number, y: number, k = GREY) { if (this.d < 2) return; const w = h.at(x, y); for (const s of [-1, 1]) { this.box(x, y, s * w * 0.42, 1.8, 1.1, 1.2, k); this.b.lathe(x - 0.2, y + 0.5, s * w * 0.42 - 1.1, [[0.5, 0], [0.5, 0.9]], DARK, 9); for (const q of [-3, 2.4]) for (const e of [0, 0.7]) this.pole(x + q + e, y, s * Math.max(0.6, h.at(x + q, y) - 0.8), 0.65, 0.16, DARK); } }
}

const lamps = (fore: P3, aft: P3 | null, side: P3, stern: P3, deck: P3[] = []): Lamps => ({ fore, aft, side, stern, deck });
/** Dull, sun-bleached container paint. No shipping line's colours in any order. */
const CARGO = [0x6d2f22, 0x7c3b2a, 0x274a66, 0x1d3550, 0x7d8286, 0xa3a59f, 0x2f5a46, 0x8a5a2b, 0xb8b6aa, 0x54302a, 0x3b4d5c, 0x9a4a22, 0x44616b];

function feeder(y: Yard, look: number): Lamps {
  const h = new Hull({ L: 148, B: 23, D: 6.6, bow: 3.2, stern: 0.6, rake: 7.5, counter: 4.5, enter: 0.34, deck: 0.17, transom: 0.86, castle: [0.875, 2.4] }), c = [0x1b3145, 0x16181b, 0x23402f][look], B = y.b, main = 5.5;
  y.hull(h, 1.1, [0x6b2219, 0x6b2219, 0x5d2420][look], skin(c, STEEL)); y.deck(h, -73, 55, main, skin(0x6a3a2c, DECK)); y.deck(h, 55, 73, (x) => h.railAt(x) - 1.15, skin(0x6a3a2c, DECK));
  // The bulb just breaks the surface when she is not fully laden.
  B.patch(Array.from({ length: 8 }, (_, i) => { const t = i / 7, r = Math.sqrt(Math.max(0, 1 - t ** 2.4)); return Array.from({ length: 11 }, (_, j): P3 => { const a = (j / 10) * Math.PI * 2; return [64.5 + t * 7.4, -1.75 + Math.sin(a) * 2.1 * r, Math.cos(a) * 1.7 * r]; }); }), skin(0x6b2219, STEEL));
  // Containers: bays of forty feet, two hatches each with a gap for the lashing gangs.
  const bay = 12.19, tall = 2.6, wide = 2.5, tiers = new Map<string, number>(), bays = [-66.5, ...Array.from({ length: 8 }, (_, i) => -36.5 + i * 12.95)], base = main + 1.9;
  bays.forEach((x, i) => { const most = i === 0 ? 3 : i > 6 ? 3 : 5, side = h.at(x + (x > 0 ? bay / 2 : -bay / 2), h.railAt(x)); y.box(x, main, 0, bay + 0.3, 1.8, Math.min(20.8, side * 2 - 1.6), skin(0x6a3a2c, HATCH)); const full = clamp(most - 1 + Math.round(y.rnd() * 1.4), 1, 5); for (let r = 0; r < 9; r++) if (Math.abs(r - 4) * wide + wide / 2 < side + 0.2) tiers.set(`${i},${r}`, Math.max(0, full - (y.rnd() < 0.2 ? 1 : 0) - (y.rnd() < 0.05 ? 1 : 0))); });
  bays.forEach((x, i) => { for (let r = 0; r < 9; r++) { const n = tiers.get(`${i},${r}`) ?? 0, z = (r - 4) * wide, wL = tiers.get(`${i},${r - 1}`) ?? 0, wR = tiers.get(`${i},${r + 1}`) ?? 0, run = Math.floor(y.rnd() * CARGO.length); for (let q = 0; q < n; q++) {
    const k = CARGO[y.rnd() < 0.35 ? run : Math.floor(y.rnd() * CARGO.length)], a = x - bay / 2, b = x + bay / 2, y0 = base + q * tall, y1 = y0 + tall - 0.05, z0 = z - 1.22, z1 = z + 1.22, s = skin(k, BOX), dim: [number, number][] = [[2.4, 9], [2.4, 9], [2.4, 9], [2.4, 9]], twenty = y.rnd() < 0.3 && y.d > 0;
    for (const [e, f, kk] of twenty ? [[a, x - 0.04, s], [x + 0.04, b, skin(CARGO[Math.floor(y.rnd() * CARGO.length)], BOX)]] as [number, number, Skin][] : [[a, b, s]] as [number, number, Skin][]) { if (q >= wR) B.quad([e, y0, z1], [f, y0, z1], [f, y1, z1], [e, y1, z1], kk); if (q >= wL) B.quad([f, y0, z0], [e, y0, z0], [e, y1, z0], [f, y1, z0], kk); if (q === n - 1) B.quad([e, y1, z1], [f, y1, z1], [f, y1, z0], [e, y1, z0], kk); }
    if (y.d || i === 0 || i === 1 || i === bays.length - 1 || q > 2) { B.quad([b, y0, z1], [b, y0, z0], [b, y1, z0], [b, y1, z1], skin(k, DOOR), y.d ? dim : null); B.quad([a, y0, z0], [a, y0, z1], [a, y1, z1], [a, y1, z0], skin(k, BOX), y.d ? dim : null); }
  } }
    // Lashing bridge behind each bay.
    const X = x + bay / 2 + 0.38, hw = Math.min(11, h.at(X, h.railAt(X)) - 0.5); if (y.d && i && hw > 8) { const m = y.d > 1 ? 6 : 3; for (let r = 0; r <= m; r++) y.beam([X, main, (r / m - 0.5) * 2 * hw], [X, base + tall * 1.9, (r / m - 0.5) * 2 * hw], 0.22, skin(0x7a4a38)); for (const v of [0, tall, tall * 1.9]) y.beam([X, base + v, -hw], [X, base + v, hw], 0.3, skin(0x7a4a38), 0.18); } });
  // House aft of the holds: seven storeys, bridge wings out to the ship's side.
  const X0 = -58, X1 = -45.5; for (let i = 0; i < 6; i++) y.tier({ x0: X0 + (i ? 1 : 0), x1: X1, hw: i ? 8.6 : 10.6, y: main + i * 2.75, h: 2.75, roof: [0.25, 0.12, skin(0x6f7a70, DECK), 1.6], glass: [1.1, 0.85, 2.3, 0.3] });
  const br = main + 6 * 2.75; y.tier({ x0: X0 + 4, x1: X1 + 0.5, hw: 9.2, y: br, h: 2.9, rake: -0.5, roof: [0.5, 0.2, skin(0x9aa09c, DECK)], glass: [1, 1.35, 1.35, 0.1] }); y.box(X1 - 2.5, br - 0.1, 0, 3, 0.25, 23.2, WHITE); for (const s of [-1, 1]) { y.box(X1 - 2.5, br + 0.1, s * 10.4, 3, 1.15, 2.4, WHITE); } y.round(X0 + 4, X1 + 0.6, 9.4, br + 3.1); y.mast(X1 - 4.5, br + 3.1, 8.5, 1.5); y.dome(X1 - 8, br + 3.1, 5, 0.9);
  y.funnel(X0 - 2.6, main, 5, 6.2, 19.5, WHITE, skin([0xa89a78, 0x7b2a25, 0xc5a13e][look]), 0.02); y.lifeboat(X0 + 4, main + 5.6, 10.4, 7); y.lifeboat(X0 + 4, main + 5.6, -10.4, 7);
  y.edge(h, -73, 54, () => main, 0.2); y.mast(67, h.railAt(67) - 1.15, 11, 0.8); y.gear(h, 63, h.railAt(63) - 1.15); y.anchor(h, 66.5, 6.6); y.box(-71.6, main, 0, 2, 1.1, 5, GREY);
  return lamps([66.4, 18.5, 0], [X1 - 5, br + 11.2, 0], [X1 - 2.5, br + 0.6, 11.7], [-73.6, main + 1.2, 0], [[X0 + 6, main + 3.6, 11], [X0 + 6, main + 3.6, -11], [40, 16, 0]]);
}

function coaster(y: Yard, look: number): Lamps {
  const h = new Hull({ L: 88, B: 13, D: 3.9, bow: 1.8, stern: 0.5, rake: 3.6, counter: 2.6, enter: 0.26, deck: 0.14, transom: 0.9, castle: [0.88, 2] }), main = 2.9;
  y.hull(h, 0.8, [0x6a2119, 0x233a2c, 0x6a2119][look], skin([0x24405e, 0x3d4447, 0x274b37][look], STEEL)); y.deck(h, -43.5, 33.5, main, skin(0x4d5a50, DECK)); y.deck(h, 33.5, 43.2, (x) => h.railAt(x) - 1.05, skin(0x4d5a50, DECK));
  // One long hold under pontoon hatches, with the gantry that lifts them.
  const n = 9, X = (i: number) => -24.5 + i * 6.1; for (let i = 0; i < n; i++) y.box(X(i) + 3, main, 0, 5.96, 2.1 + (i % 2) * 0.05, 10.2, skin(0x7b3527, HATCH)); if (y.d) for (const s of [-1, 1]) { y.beam([-24, main + 1.55, s * 5.35], [30.5, main + 1.55, s * 5.35], 0.35, skin(0x7b3527), 0.16); y.beam([X(6), main, s * 5.7], [X(6), main + 4.1, s * 5.7], 0.4, skin(0xc09a2a)); y.beam([X(6) + 2.2, main, s * 5.7], [X(6) + 2.2, main + 4.1, s * 5.7], 0.4, skin(0xc09a2a)); } if (y.d) y.box(X(6) + 1.1, main + 4, 0, 2.8, 0.7, 12, skin(0xc09a2a));
  for (let i = 0; i < 3; i++) y.tier({ x0: -41 + i * 0.7, x1: -29.5 - i * 0.4, hw: i ? 4.7 : 5.7, y: main + i * 2.55, h: 2.55, roof: [0.3, 0.1, skin(0x5f6b62, DECK), 1.2], glass: [1.05, 0.75, 2, 0.3] }); const b = main + 7.65; y.tier({ x0: -36.5, x1: -30, hw: 4.3, y: b, h: 2.6, rake: -0.4, roof: [0.4, 0.15, skin(0x9aa09c, DECK)], glass: [0.95, 1.2, 1.15, 0.1] }); y.box(-32, b - 0.05, 0, 2.2, 0.2, 12.6, WHITE); y.rail([[-33, b, -6.2], [-31, b, -6.2], [-31, b, -4.5]]); y.rail([[-33, b, 6.2], [-31, b, 6.2], [-31, b, 4.5]]);
  y.round(-36.4, -30, 4.4, b + 2.75); y.mast(-33, b + 2.75, 6, 0.9); y.funnel(-39, main + 5.1, 2.9, 2.6, 5.6, WHITE, skin([0x2b5a7d, 0xb06a28, 0xd2c9a8][look])); y.lifeboat(-37.5, main + 3, 5.6, 5.2); y.mast(37.5, h.railAt(37.5) - 1.05, 8, 0.6); y.gear(h, 36.5, h.railAt(36.5) - 1.05); y.anchor(h, 39.2, 3.8); y.edge(h, -43.4, 33, () => main, 0.12);
  return lamps([37, 12.3, 0], [-33.4, b + 8.2, 0], [-32, b + 0.6, 6.3], [-43.6, main + 1.1, 0], [[-28.8, main + 5, 0], [-40, main + 4, 0]]);
}

/** Long white ship full of cabins: the big car ferry and the coastal liner share the plan. */
function liner(y: Yard, look: number, big: boolean): Lamps {
  const L = big ? 172 : 122, B = big ? 27 : 19, D = big ? 9.6 : 6.6, h = new Hull({ L, B, D, bow: big ? 3.6 : 3, stern: 0, rake: big ? 11 : 7, counter: big ? 3 : 3.5, enter: 0.36, deck: 0.2, transom: 0.95 }), S = B / 2, hullC = big ? [0xd9dcdc, 0x1d3a55][look] : [0x1f2a33, 0x5b1f22][look], stripe = big ? [0x2b6a86, 0xc9c4b4][look] : [0xc8a24a, 0xd8d8d2][look];
  y.hull(h, 0.9, big ? 0x3a2320 : 0x5e211a, skin(hullC, STEEL), [D - 2.4, 0.55, skin(stripe, STEEL)]); y.deck(h, -L / 2 + 0.3, L / 2 - 2, (x) => h.railAt(x) - 1.1, skin(0x47594e, DECK));
  const floors = big ? 4 : 3, fh = 2.8, x0 = -L * (big ? 0.45 : 0.36), x1 = L * (big ? 0.33 : 0.27); y.ports(h, -L * 0.36, L * 0.3, D - 3.3 - (big ? 0.6 : 0), 2.6, 0.3); if (big) y.ports(h, -L * 0.36, L * 0.33, D - 6.1, 2.6, 0.28);
  for (let i = 0; i < floors; i++) { const top = i === floors - 1, a = x0 + i * (big ? 3.4 : 4.2), b = x1 - i * 2.6, boats = i === 1; y.tier({ x0: a, x1: b, hw: S - (boats ? 2.6 : top ? 2.2 : 0.35), y: D - 0.6 + i * fh, h: fh, nose: S * 0.75, rake: 1.6, back: 0.2, roof: [top ? 0.3 : boats ? 2.3 : 0.2, 0.16, skin(0x5d6f66, DECK), big ? 2 : 3], glass: [0.95, i ? 1.2 : 1, i ? 1.9 : 2.4, i ? 0.13 : 0.32] }); if (top || boats) y.round(a - 1.6, b - 1.2, S - 0.4, D - 0.6 + (i + 1) * fh + 0.16, S * 0.75); }
  const deck2 = D - 0.6 + fh, nb = big ? 5 : 3; for (let i = 0; i < nb; i++) for (const s of [-1, 1]) y.lifeboat(lerp(x0 + 24, x1 - (big ? 34 : 24), i / (nb - 1)), deck2 + 0.35, s * (S - 1.3), big ? 9.5 : 8, skin(0xd05a16)); // stowed under the boat deck
  const T = D - 0.6 + floors * fh + 0.16, bx = x1 - floors * 2.6 - (big ? 1 : 0); y.tier({ x0: bx - 13, x1: bx + 1.5, hw: S - 1.2, y: T, h: 2.9, nose: S * 0.55, rake: -0.4, roof: [0.4, 0.2, skin(0x9aa39e, DECK)], glass: [1, 1.35, 1.5, 0.09] }); y.box(bx - 5.5, T - 0.05, 0, 3.2, 0.25, B + 1.4, WHITE); for (const s of [-1, 1]) y.box(bx - 5.5, T + 0.1, s * (S - 0.2), 3.2, 1.25, 1.9, WHITE);
  y.round(bx - 13, bx + 1, S - 1.3, T + 3.1, S * 0.5); y.mast(bx - 8, T + 3.1, big ? 11 : 9.5, 1.6); y.dome(bx - 11.5, T + 3.1, 4, 1.1); y.dome(bx - 11.5, T + 3.1, -4, 1.1);
  y.tier({ x0: x0 + 18, x1: bx - 24, hw: S * 0.55, y: T, h: 2.7, roof: [0.4, 0.14, skin(0x6a7a72, DECK)], glass: [0.9, 1.2, 1.8, 0.15] }); y.funnel(x0 + (big ? 30 : 20), T, big ? 11 : 8, big ? 7.5 : 5, big ? 13 : 9.5, WHITE, skin(stripe), 0.22);
  if (big) { y.box(-L / 2 - 0.05, 1.4, -5.4, 0.5, 5.4, 6.2, skin(0x9aa0a2), DARK); y.box(-L / 2 - 0.05, 1.4, 5.4, 0.5, 5.4, 6.2, skin(0x9aa0a2), DARK); } const fd = h.railAt(L / 2 - 13) - 1.1, tall = T + (big ? 2 : 3) - fd; y.mast(L / 2 - 13, fd, tall, 0.7); y.gear(h, L / 2 - 15, h.railAt(L / 2 - 15) - 1.1); y.anchor(h, L / 2 - 12, D - 2.6); y.edge(h, -L / 2 + 0.4, x0, (x) => h.railAt(x) - 0.1);
  return lamps([L / 2 - 13 - 0.055 * tall, fd + tall * 0.93, 0], [bx - 8.6, T + (big ? 13 : 11.6), 0], [bx - 5.5, T + 0.7, S + 0.9], [-L / 2, D - 1, 0], [[x0 - 1, D + 4, 0], [bx - 24, T + 5, 0]]);
}

function island(y: Yard, look: number): Lamps {
  const h = new Hull({ L: 38, B: 8.4, D: 2.15, bow: 1.5, stern: 0.25, rake: 3.4, counter: 1.8, enter: 0.42, deck: 0.27, transom: 0.8 }), w = skin(0xe6e6e0, GEL);
  y.hull(h, 0.35, [0x2c3b31, 0x6a261c][look], w, [1.55, 0.28, skin(0x4a2f1d)]); y.deck(h, -18.6, 17.4, (x) => h.railAt(x) - 0.85, skin(0x7c6a52, TEAK)); y.ports(h, -12, 9, 0.98, 1.9, 0.2);
  y.tier({ x0: -14.5, x1: 9.5, hw: 3.35, y: 1.3, h: 2.35, nose: 2.6, rake: 0.3, roof: [0.55, 0.1, skin(0x8a8d86, DECK), 2.6], glass: [0.85, 1.05, 1.45, 0.14, 0x5a3a22] }); y.round(-16.6, 9.4, 3.8, 3.78, 2.9);
  y.tier({ x0: -8.5, x1: 5.6, hw: 2.6, y: 3.75, h: 2.2, nose: 1.4, roof: [0.5, 0.1, skin(0xa7aaa4, DECK), 3.4], glass: [0.8, 1, 1.4, 0.14, 0x5a3a22] }); y.tier({ x0: 1.4, x1: 5.2, hw: 1.9, y: 6.05, h: 2.15, nose: 0.9, rake: -0.12, roof: [0.3, 0.1, skin(0xc8cac4, DECK)], glass: [0.9, 0.9, 0.85, 0.1, 0x5a3a22] });
  for (const s of [-1, 1]) { y.box(3.4, 5.95, s * 3, 1.3, 0.1, 1.9, WHITE); y.buoy(-3, 6.55, s * 2.35); y.buoy(-9, 4.35, s * 3.86); y.buoy(4, 4.35, s * 3.86); } y.funnel(-3.6, 6.05, 2.1, 1.7, 3.5, skin([0x1c1f21, 0xe0ddd0][look]), skin([0xd9d4c2, 0x1c1f21][look]), 0.08); y.mast(1.3, 8.3, 4.2, 0.5); if (y.d > 1) { y.pole(-18.4, 1.5, 0, 2.4, 0.03, skin(0x7c5a36)); for (let i = 0; i < 6; i++) for (const s of [-1, 1]) { y.box(-9.7 - i * 1.05, 3.85, s * 1.5, 0.45, 0.45, 2, skin(0x7a5535)); y.box(-9.9 - i * 1.05, 4.2, s * 1.5, 0.08, 0.5, 2, skin(0x7a5535)); } }
  y.edge(h, -18.4, -14.5, (x) => h.railAt(x) - 0.05, 0.1); y.gear(h, 13, h.railAt(13) - 0.85, WHITE); y.anchor(h, 15.2, 2.1);
  return lamps([1, 11.6, 0], null, [3.4, 6.5, 3.9], [-18.9, 2.3, 0], [[-12, 3.5, 0], [11, 3.6, 0]]);
}

function carferry(y: Yard, look: number): Lamps {
  const h = new Hull({ L: 66, B: 14, D: 3.3, bow: 0.5, stern: 0, rake: 3.8, counter: 0, enter: 0.24, deck: 0.1, transom: 1, twin: true }), c = skin([0xdfe2e0, 0x1f4b63][look], STEEL), W = skin(0xe2e4e1), car = 2.45;
  y.hull(h, 0.55, 0x23292d, c, [2.1, 0.4, skin([0x2a5f86, 0xd8b23a][look], STEEL)]); y.deck(h, -30.5, 30.5, car, skin(0x3e4643, DECK));
  // Open car deck between two casings, the saloon across the top, and a bridge that looks both ways.
  for (const s of [-1, 1]) { y.box(0, car, s * 5.95, 43, 2.7, 1.5, W); y.pane([-20, car + 0.9, s * 6.71], [20, car + 0.9, s * 6.71], [20, car + 1.75, s * 6.71], [-20, car + 1.75, s * 6.71], 2.9, 0.33, W.c); }
  y.box(0, car + 2.65, 0, 45, 0.3, 14, W, skin(0x66736c, DECK)); y.tier({ x0: -13, x1: 13, hw: 5.2, y: car + 2.95, h: 2.6, tuck: 0.2, roof: [0.4, 0.14, skin(0x7c8781, DECK)], glass: [0.8, 1.2, 1.5, 0.12] }); y.round(-22.3, 22.3, 6.9, car + 2.95); y.round(-13.2, 13.2, 5.3, car + 5.7);
  y.box(0, car + 5.6, 0, 5, 1.6, 4, W); y.tier({ x0: -3.6, x1: 3.6, hw: 3.3, y: car + 7.1, h: 2.6, rake: -0.45, back: -0.45, roof: [0.35, 0.16, skin(0xa7aea9, DECK)], glass: [0.95, 1.25, 1.1, 0.09] }); const R = car + 7.1; y.pane([-3.75, R + 0.95, -3], [-3.75, R + 0.95, 3], [-3.95, R + 2.2, 3], [-3.95, R + 2.2, -3], 1.1, 0.09, W.c); y.mast(0, R + 2.8, 5.4, 0.9); for (const s of [-1, 1]) y.funnel(s * 9.5, car + 5.6, 1.7, 1.5, 3.2, W, skin([0x2a5f86, 0xd8b23a][look]), 0);
  // Ramps folded up at either end.
  for (const s of [-1, 1]) { y.b.quad([s * 30.6, car - 0.3, -4.1], [s * 30.6, car - 0.3, 4.1], [s * 33.4, car + 3.2, 4.1], [s * 33.4, car + 3.2, -4.1], skin(0xc09a2a, HATCH)); if (y.d) for (const z of [-4.2, 4.2]) { y.beam([s * 28.5, car, z], [s * 28.5, car + 4, z], 0.35, W); y.beam([s * 28.5, car + 4, z], [s * 33.2, car + 3.1, z], 0.08, DARK); } y.lifeboat(s * 16.5, car + 3.3, s * 5.9, 5); for (const q of [-1, 1]) y.rail([[s * 22.5, car, q * 6.6], [s * 30, car, q * (h.at(30, car) - 0.15)]]); }
  if (y.d) { const cars = [0x8e9498, 0x1d2126, 0xb9bcbd, 0x5c1a1c, 0x23405f, 0xdcdcd8]; for (let r = 0; r < 4; r++) for (let i = 0; i < 9; i++) { if (y.rnd() < 0.35) continue; const x = -23.6 + i * 5.7, z = -3.9 + r * 2.6, k = skin(cars[Math.floor(y.rnd() * 6)], GEL); y.box(x, car + 0.25, z, 4.3, 0.62, 1.75, k); y.b.sub(0, 0, 0, () => y.tier({ x0: x - 1.6, x1: x + 0.9, hw: 0.8, y: car + 0.87, h: 0.58, rake: 0.6, back: 0.35, tuck: 0.12, k: skin(0x14181b, GEL), roof: [0, 0.02, k] })); } }
  return lamps([0.4, R + 8, 0], null, [0, R + 0.4, 3.6], [-31, car + 1.4, 0], [[24, car + 3, 0], [-24, car + 3, 0]]);
}

function yacht(y: Yard, look: number): Lamps {
  const h = new Hull({ L: 62, B: 11, D: 4.1, bow: 1.7, stern: -1.1, rake: 5.2, counter: 0.6, enter: 0.46, deck: 0.33, transom: 0.92 }), c = skin([0xe9ebea, 0x14233a, 0xc9ccca][look], GEL), W = skin(0xeceeed, GEL), T = skin(0x9a7550, TEAK), G = 0x0c1013;
  y.hull(h, 0.32, [0x15181b, 0x5a1c1a, 0x15181b][look], c); y.deck(h, -30.6, 29.4, (x) => h.railAt(x) - (x < -20 ? 0.25 : 0.95), T); y.box(-31.7, 0.5, 0, 2.6, 0.22, 9.4, W, T);
  // Long hull windows forward of the garage, portholes for the crew.
  for (const s of [-1, 1]) for (const [a, b] of [[-14, -4.5], [-3, 6.5]]) y.pane([a, 1.75, s * h.at(a, 1.75)], [b, 1.75, s * h.at(b, 1.75)], [b, 2.65, s * h.at(b, 2.65)], [a, 2.65, s * h.at(a, 2.65)], 3.1, 0.05, c.c); y.ports(h, 9, 20, 2.45, 1.5, 0.24);
  // Three decks, each shorter than the one below, all glass, with deep overhangs aft.
  const M = 3.15; y.tier({ x0: -17, x1: 13.5, hw: 4.75, y: M, h: 2.55, nose: 6.5, rake: 1.7, tuck: 0.25, k: W, roof: [0.45, 0.32, T, 8.5], glass: [0.55, 1.5, 3.4, 0.03, G] }); y.tier({ x0: -12.5, x1: 9, hw: 4.3, y: M + 2.87, h: 2.45, nose: 5.6, rake: 2, tuck: 0.35, k: W, roof: [0.5, 0.3, T, 7.5], glass: [0.5, 1.5, 3, 0.03, G] }); y.tier({ x0: -6, x1: 3.6, hw: 3.4, y: M + 5.62, h: 2.2, nose: 3.8, rake: 1.7, tuck: 0.4, k: W, roof: [0.7, 0.28, W, 5.5], glass: [0.55, 1.2, 2.4, 0.03, G] });
  for (const [a, b, w, v] of [[-25.2, -17, 5, M + 2.87], [-19.4, -12.5, 4.5, M + 5.62]]) y.rail([[b, v, -w], [a, v, -w], [a, v, w], [b, v, w]], 0.95); for (const s of [-1, 1]) { for (const [x, v, H] of [[-24.4, M - 0.7, 3.3], [-18.7, M + 2.87, 2.45], [-10.3, M + 5.62, 2.2]]) y.beam([x, v, s * 3.9], [x + 0.5, v + H, s * 3.7], 0.5, W, 0.22); }
  // Radar arch, domes, sun beds, the tender under its crane, and a jacuzzi nobody uses under way.
  const R = M + 8.1; y.b.patch([0, 1, 2, 3, 4].map((i): P3[] => { const z = (i - 2) * 1.5, v = 1.6 - 0.5 * Math.abs(i - 2); return [[-5.2 - 0.5 * v, R + v, z], [-3.4 - 0.5 * v, R + v, z]]; }), W); for (const s of [-1, 1]) y.beam([-3.2, R, s * 3], [-5, R + 0.75, s * 2.9], 0.3, W, 1.5); y.mast(-4.6, R + 1.5, 3.6, 0.7); y.dome(-4.6, R + 1, 2.1, 0.75); y.dome(-4.6, R + 1, -2.1, 0.75);
  if (y.d) { for (const s of [-1, 1]) { y.box(-26, h.railAt(-26) - 0.2, s * 2, 3.4, 0.45, 2.2, skin(0xd9d5c9)); y.box(-22, M + 2.9, s * 2.3, 2.2, 0.4, 1.9, skin(0xd9d5c9)); y.box(-16, M + 5.65, s * 1.8, 2.4, 0.4, 1.6, skin(0xd9d5c9)); } y.tier({ x0: 16.5, x1: 23, hw: 1.15, y: h.railAt(20) - 0.6, h: 0.75, nose: 2.6, k: skin(0x3a4046, GEL), roof: [0, 0.1, skin(0xd9d5c9)] }); y.beam([15.4, h.railAt(15) - 0.9, 0], [15.4, h.railAt(15) + 1.5, 0], 0.4, W); y.beam([15.4, h.railAt(15) + 1.4, 0], [20.5, h.railAt(15) + 1.9, 0], 0.3, W); }
  y.edge(h, -30.4, 28.5, (x) => h.railAt(x), 0.12); if (y.d > 1) y.pole(-30.4, h.railAt(-30), 0, 2.6, 0.035, skin(0x7c5a36)); y.anchor(h, 25.5, 3.6);
  return lamps([-4.8, R + 4.9, 0], null, [3, M + 6.1, 4.3], [-31, 3.1, 0], [[-22, M + 2.4, 0], [-16, M + 5.2, 0], [-29, 3.4, 0]]);
}

function work(y: Yard, look: number): Lamps {
  const h = new Hull({ L: 13.5, B: 4.5, D: 1.15, bow: 1, stern: 0.12, rake: 1.3, counter: 0.35, enter: 0.52, deck: 0.36, transom: 0.86 }), c = [0x24506e, 0xd8d8d0, 0x7c2f20][look], fish = look !== 1, wx = fish ? 0.6 : 1.4, D = 0.5;
  y.hull(h, 0.18, [0x5c211a, 0x21302a, 0x1d2326][look], skin(c, STEEL), [0.86, 0.16, WHITE]); y.deck(h, -6.4, 6.2, (x) => Math.max(D, h.railAt(x) - 0.6), skin(0x7a7468, DECK));
  y.tier({ x0: wx - 1.6, x1: wx + 1.5, hw: 1.25, y: D, h: 2.35, rake: fish ? -0.1 : 0.3, roof: [0.28, 0.09, skin(0xb9bcb4, DECK)], glass: [1.25, 0.75, 0.75, 0.12] }); y.mast(wx - 0.9, D + 2.4, 2.6, 0.32); y.buoy(wx - 0.2, D + 1, 1.33); y.buoy(wx - 0.2, D + 1, -1.33); y.pole(wx - 1.3, D + 2.3, 0.8, 0.9, 0.09, DARK);
  if (fish) { for (const s of [-1, 1]) y.beam([-4.6, D, s * 1.5], [-4.2, D + 2.7, s * 1.2], 0.12, skin(0xc09a2a)); y.beam([-4.2, D + 2.7, -1.2], [-4.2, D + 2.7, 1.2], 0.12, skin(0xc09a2a)); y.b.lathe(-2.7, D + 0.2, -0.75, [[0.5, 0], [0.62, 0.15], [0.62, 1.1], [0.5, 1.25]], skin(0x2f5c4a), 10); if (y.d) { for (let i = 0; i < 5; i++) y.box(-3.6 - (i % 3) * 0.75, D + Math.floor(i / 3) * 0.32, 0.95, 0.68, 0.3, 0.45, skin([0x2a5d8c, 0xb9582a, 0x9aa0a0][i % 3])); for (let i = 0; i < 4; i++) y.b.lathe(-5.4 + i * 0.3, D + 0.18, -1.1 + (i % 2) * 0.4, [[0, -0.18], [0.18, 0], [0, 0.18]], skin(0xd07020), 7); } }
  else { y.tier({ x0: -4.6, x1: -0.4, hw: 1.2, y: D, h: 1.05, roof: [0.1, 0.06, skin(0xb9bcb4, DECK)], glass: [0.35, 0.4, 1.1, 0.25] }); y.rail([[-0.3, D + 1.1, -1.2], [-4.5, D + 1.1, -1.2], [-4.5, D + 1.1, 1.2], [-0.3, D + 1.1, 1.2]], 0.8); }
  // Old tyres as fenders.
  if (y.d) for (const s of [-1, 1]) for (const x of fish ? [-4.4, -1.6, 1.2] : [-3, 0.5]) { y.ring(x, 0.72, s * (h.at(x, 0.8) + 0.07), 0.33, 0.16, BLACK); } y.edge(h, 2.2, 6.5, (x) => h.railAt(x), 0.08, 0.5);
  return lamps([wx - 1, D + 5, 0], null, [wx + 0.2, D + 2.6, 1.4], [-6.6, 1.3, 0], [[-3.4, D + 2.6, 0]]);
}

/** How a lateen sail is set for wind from `rel` radians off the bow, positive from starboard: 0 furled, 1 and 2 sheeted in, 3 and 4 eased. */
export const trimmed = (rel: number) => (Math.abs(rel) < 0.75 ? 0 : (Math.abs(rel) < 1.9 ? 1 : 3) + (rel > 0 ? 0 : 1));
/** Wooden cargo and fishing boats: a long raking stem, a high stern, one mast that leans forward and one great sail on a slanting yard. */
function lateen(y: Yard, look: number, trim: number, L: number): Lamps {
  const big = L > 15, k = L / 25, D = big ? 1.9 : 0.85, h = new Hull({ L, B: big ? 6.8 : 3.1, D, bow: big ? 1.7 : 0.75, stern: big ? 1.5 : 0.35, rake: L * 0.24, counter: L * 0.05, enter: 0.62, deck: 0.46, transom: 0.72 }), wood = skin([0x6b4526, 0x7d5733, 0x54371f][look]), pale = skin(0x9c7a50), band = skin([0x2f6d78, 0xd8cfb8, 0x8c2f22][look]), canvas = skin([0xd9cdb0, 0xcfc0a0, 0xe0d8c4][look]), spar = skin(0x7a5a38);
  y.hull(h, 0.12, 0x2a1f16, wood, [D * 0.72, big ? 0.24 : 0.14, band]); y.deck(h, -L * 0.47, L * 0.36, (x) => Math.max(D * 0.5, h.railAt(x) - (big ? 0.9 : 0.42)), skin(0x8a6a44, TEAK));
  for (const s of [-1, 1]) { const n = y.d ? 12 : 5; for (let i = 0; i < n; i++) { const a = -L * 0.485 + (i / n) * L * 0.95, b = a + (L * 0.95) / n; y.beam([a, h.railAt(a) + 0.03, s * h.at(a, h.railAt(a))], [b, h.railAt(b) + 0.03, s * h.at(b, h.railAt(b))], big ? 0.2 : 0.1, pale); } }
  y.beam([L * 0.43, h.top(1) - 0.3 * k, 0], [L * 0.545, h.top(1) + 1.5 * k, 0], 0.34 * k, wood);
  const X = L * 0.1, H = L * 0.5, lean = 0.1, F = h.railAt(X), at = (v: number): P3 => [X + lean * v, v, 0]; y.beam(at(D * 0.4), at(H), 0.36 * k, spar);
  if (big) {
    // Poop with its awning, bales and casks amidships.
    const q = -L * 0.33, t = h.railAt(q) + 0.05; y.deck(h, -L * 0.47, -L * 0.22, () => t, skin(0x8a6a44, TEAK)); y.box(-L * 0.22, D * 0.5, 0, 0.16, t - D * 0.5, 5.4, wood); for (const s of [-1, 1]) for (const x of [-L * 0.42, -L * 0.24]) y.pole(x, t, s * 1.9, 2.1, 0.05, spar);
    y.b.patch([-1, -0.5, 0, 0.5, 1].map((z): P3[] => [[-L * 0.435, t + 2.3 - 0.35 * z * z, z * 2.2], [-L * 0.33, t + 2.2 - 0.35 * z * z, z * 2.2], [-L * 0.225, t + 2.3 - 0.35 * z * z, z * 2.2]]), skin([0xb9a888, 0x9a4a35, 0x7f8f8a][look]));
    if (y.d) { for (let i = 0; i < 9; i++) { const x = -4.4 + (i % 5) * 1.05, z = i < 5 ? -0.75 : 0.65, w = 0.8 + y.rnd() * 0.2; y.box(x, D * 0.52, z, w, 0.6 + y.rnd() * 0.5, 1.1, skin([0xb89d70, 0x8d6b45, 0xa3472f, 0xc7b68e][Math.floor(y.rnd() * 4)])); } for (const [x, z] of [[1.4, 1.3], [1.5, -1.5], [-L * 0.27, -1.6]]) y.b.lathe(x, x < 0 ? t : D * 0.52, z, [[0.24, 0], [0.33, 0.35], [0.33, 0.55], [0.24, 0.9], [0, 0.9]], skin(0x7b4b30), 9); }
  } else if (y.d) { for (const x of [-2.6, -0.6, 2.6]) y.box(x, D * 0.5 + 0.28, 0, 0.26, 0.06, h.at(x, 0.7) * 1.85, pale); y.b.lathe(-1.6, D * 0.5, 0.3, [[0.3, 0], [0.42, 0.12], [0.42, 0.3], [0.3, 0.42]], skin(0x3f6f62), 9); y.box(1.2, D * 0.5, -0.3, 1, 0.34, 0.6, skin(0xc9b68c)); }
  const Y = L * 0.86, set = trim > 0, lee = trim % 2 ? -1 : 1, yaw = !set ? 0 : trim > 2 ? 1.0 : 0.33, up = set ? 0.82 : 0.12, hang = set ? H * 0.94 : F + 2.4 * k, m = at(hang), aft = [-Math.cos(yaw), lee * Math.sin(yaw)], out = [Math.sin(yaw), lee * Math.cos(yaw)], P = (a: number, v: number, o: number): P3 => [m[0] + aft[0] * a + out[0] * (o + 0.25 * k), m[1] + v, aft[1] * a + out[1] * (o + 0.25 * k)];
  // The yard slants up and aft and bends a little under its sail.
  const f = 0.4, spine = (s: number): [number, number] => [(s - f) * Y * Math.cos(up), (s - f) * Y * Math.sin(up) - (set ? 0.9 : 0.3) * k * (2 * s - 0.8) ** 2], N = y.d ? 7 : 3; for (let i = 0; i < N; i++) { const [a, b] = [spine(i / N), spine((i + 1) / N)]; y.beam(P(a[0], a[1], 0), P(b[0], b[1], 0), (0.26 - 0.12 * Math.abs(i / N - f)) * k, spar); }
  if (set) {
    const T = spine(0.015), C: [number, number] = [L * 0.36, F + 1.3 * k - hang], n = [5, 10, 16][y.d], w = [4, 7, 11][y.d], rows: P3[][] = [];
    for (let i = 0; i <= n; i++) { const s = 0.03 + 0.97 * (i / n), e = spine(0.015 + 0.965 * s); rows.push(Array.from({ length: w + 1 }, (_, j): P3 => { const v = j / w, belly = 0.2 * L * s * (1.25 - 0.85 * s) * (1 - (1 - v) ** 2.2) * (1 - 0.6 * v), sag = 0.05 * L * Math.sin(Math.PI * v) * s * s; return P(lerp(e[0], T[0] + (C[0] - T[0]) * s, v) - sag, lerp(e[1], T[1] + (C[1] - T[1]) * s, v) + 0.4 * sag, belly); })); }
    y.b.patch(rows, canvas); const c = P(C[0], C[1], 0.06 * L); y.beam(c, [-L * 0.36, h.railAt(-L * 0.36), lee * h.at(-L * 0.36, D) * 0.9], 0.05 * k + 0.02, pale);
  } else for (let i = 0; i < 6; i++) { const [a, b] = [spine(0.12 + i * 0.13), spine(0.25 + i * 0.13)]; y.beam(P(a[0], a[1] - 0.26 * k, 0.05), P(b[0], b[1] - 0.26 * k, 0.05), (0.62 + 0.12 * Math.sin(i * 2.3)) * k, canvas); }
  if (y.d) for (const s of [-1, 1]) for (const x of [-0.05, -0.12]) y.beam(at(H * 0.93), [X + x * L, h.railAt(X + x * L), s * h.at(X + x * L, D)], 0.03, pale);
  return lamps([X + lean * H, H + 0.4 * k, 0], null, [-L * 0.2, F + (big ? 2 : 0.8), h.at(-L * 0.2, D)], [-L * 0.48, h.top(0) + 0.6, 0], [[-L * 0.33, F + 2.2 * k, 0]]);
}
/** Build a ship. `detail` 2 is for close by, 0 for the horizon. */
export function build(kind: ShipKind, look: number, detail: number, trim = 0): Built {
  const y = new Yard(detail, look * 31 + kind.length * 7), l = look % SHIPS[kind].looks;
  const lamps = kind === 'feeder' ? feeder(y, l) : kind === 'coaster' ? coaster(y, l) : kind === 'ropax' ? liner(y, l, true) : kind === 'express' ? liner(y, l, false) : kind === 'island' ? island(y, l) : kind === 'carferry' ? carferry(y, l) : kind === 'yacht' ? yacht(y, l) : kind === 'dhow' ? lateen(y, l, trim, 25) : kind === 'fisher' ? lateen(y, l, trim, 11.5) : work(y, l);
  return { b: y.b, lamps };
}
/** Pier, fenders and ramp of a ferry landing; x points out to sea, the origin is where the bow comes to rest. */
export function pier(len: number, beam: number): Builder {
  const y = new Yard(2, 5), top = 1.9, L = len + 9, w = beam * 0.34, C = skin(0x8d8a82), D = skin(0x3b3a36, DECK);
  y.box(-L / 2 - 9, -3, 0, L, 3 + top, w * 2, C, D); y.b.quad([-9.2, top, -w * 0.9], [-9.2, top, w * 0.9], [-0.8, 1.75, w * 0.9], [-0.8, 1.75, -w * 0.9], skin(0x6f7477, HATCH));
  for (const s of [-1, 1]) { y.beam([-7, -3, s * (w + 0.8)], [-7, top + 6, s * (w + 0.8)], 0.6, GREY); for (const x of [-4, 3, 10]) { const z = s * (beam / 2 + 1.4 + (x > 5 ? 1.2 : 0)); for (const q of [-0.35, 0.35]) y.pole(x + q, -4, z + s * 0.4, 7.6, 0.28, skin(0x4a3d30)); y.box(x, 0.4, z, 1.6, 2.6, 0.3, BLACK); } y.rail([[-9.2, top, s * w], [-L - 8, top, s * w]]); y.pole(-10.5, top, s * (w - 0.4), 6, 0.08, GREY); y.box(-10.1, top + 5.9, s * (w - 0.4), 0.9, 0.14, 0.3, DARK); }
  y.beam([-7, top + 5.8, -w - 0.8], [-7, top + 5.8, w + 0.8], 0.6, GREY); return y.b;
}
