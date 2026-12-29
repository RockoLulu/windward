import type { BoatSim } from './boat.ts';
import { clamp, lerp, mulberry, smooth } from './math.ts';
import { WATERWAYS } from './seafloor.ts';
import { SHIPS, TRAFFIC, swing, type Plan, type ShipKind, type ShipSpec, type Way } from './ships.ts';
import { HARBOURS, REGION, terrainHeight, type Harbour } from './world.ts';
import { WASHES, Wash } from './wash.ts';
import type { Env } from './weather.ts';

/** The timetable starts again after this many seconds. */
export const CYCLE = 7200;
const TICK = 4, STEP = 10, KNOT = 0.5144;

/** A track sampled every STEP metres, and where a ship on it is at every tick after leaving. */
interface Leg { x: Float32Array; z: Float32Array; s: Float32Array; start: number; dur: number; gear: 1 | -1 }
/** Place, heading as a unit vector, and speed ahead; negative when a double-ended ferry goes the other way. */
export interface Spot { x: number; z: number; hx: number; hz: number; v: number }
export interface Landing { x: number; z: number; /** Out to sea. */ ux: number; uz: number; /** Length of the pier from the beach. */ len: number; beam: number }

const P0 = new Float32Array(2), P1 = new Float32Array(2);
function along(l: Leg, s: number, o: Float32Array) { const q = clamp(s / STEP, 0, l.x.length - 1.001), i = q | 0, f = q - i; o[0] = l.x[i] + (l.x[i + 1] - l.x[i]) * f; o[1] = l.z[i] + (l.z[i + 1] - l.z[i]) * f; return o; }

/** Any vessel that follows a timetable: where it is depends on nothing but the clock. */
export class Ship implements Spot {
  readonly id: string; readonly kind: ShipKind; readonly spec: ShipSpec; readonly look: number;
  readonly legs: Leg[] = []; readonly anchor: { x: number; z: number } | null;
  x = 0; z = 0; hx = 1; hz = 0; v = 0;
  /** Under way or at rest within the picture right now. */
  here = false;
  /** 0 in full view, 1 below the horizon: ships come and go far out. */
  under = 0;
  /** Bend of the track behind it, 1/m, positive to starboard. */
  bend = 0;
  blown = -99;
  constructor(id: string, kind: ShipKind, look: number, anchor: Ship['anchor'] = null) { this.id = id; this.kind = kind; this.spec = SHIPS[kind]; this.look = look; this.anchor = anchor; }
  /** The leg at a time, or null when it is out of sight. A ferry between two trips lies at the end of the last one. */
  private leg(t: number): Leg | null {
    let best: Leg | null = null, wait = 1e9; for (const l of this.legs) { const d = (((t - l.start) % CYCLE) + CYCLE) % CYCLE; if (d < l.dur) return l; if (this.legs.length > 1 && d < wait) { wait = d; best = l; } } return best;
  }
  /** Fill `o` with place, heading and speed; false when it is nowhere to be seen. */
  at(t: number, o: Spot, windFrom = 0): boolean {
    if (this.anchor) { const r = swing(this.spec.loa); o.hx = Math.sin(windFrom); o.hz = -Math.cos(windFrom); o.x = this.anchor.x - o.hx * r; o.z = this.anchor.z - o.hz * r; o.v = 0; return true; }
    const l = this.leg(t); if (!l) return false; const d = Math.min((((t - l.start) % CYCLE) + CYCLE) % CYCLE, l.dur) / TICK, i = Math.min(d | 0, l.s.length - 2), f = d - i, L = this.spec.loa * 0.25;
    // Between two ticks the speed changes evenly.
    const s0 = l.s[i], s1 = l.s[i + 1], a = i ? (s1 - l.s[i - 1]) / 2 : s1 - s0, b = i < l.s.length - 2 ? (l.s[i + 2] - s0) / 2 : s1 - s0, g = f * f * (3 - 2 * f), s = s0 + (s1 - s0) * g + a * f * (1 - f) * (1 - f) - b * f * f * (1 - f);
    along(l, s, P0); o.x = P0[0]; o.z = P0[1]; o.v = d * TICK >= l.dur ? 0 : (lerp(a, b, f) / TICK) * l.gear;
    const end = (l.x.length - 1) * STEP; along(l, Math.min(end, s + L), P0); along(l, Math.max(0, s - L), P1); const hx = (P0[0] - P1[0]) * l.gear, hz = (P0[1] - P1[1]) * l.gear, n = Math.sqrt(hx * hx + hz * hz) || 1; o.hx = hx / n; o.hz = hz / n; return true;
  }
  update(t: number, windFrom: number) {
    this.here = this.at(t, this, windFrom); if (!this.here) return;
    const l = this.leg(t); this.under = 0; this.bend = 0; if (!l || Math.abs(this.v) < 0.5) return;
    const d = (((t - l.start) % CYCLE) + CYCLE) % CYCLE, i = Math.min((d / TICK) | 0, l.s.length - 2), s = lerp(l.s[i], l.s[i + 1], d / TICK - i), end = (l.x.length - 1) * STEP;
    if (this.legs.length === 1) this.under = 1 - smooth(0, 1500, Math.min(s, end - s));
    along(l, Math.max(0, s - 300), P0); const dx = this.x - P0[0], dz = this.z - P0[1], mx = this.hx * l.gear, mz = this.hz * l.gear, X = dx * mx + dz * mz; if (X > 80) this.bend = clamp((2 * (dx * mz - dz * mx)) / (X * X), -0.004, 0.004);
  }
}

/** Puts a ship that keeps no timetable on a straight course: at (x, z) at time `t`, heading `h`, and in sight for another `len` metres. */
export function cross(s: Ship, t: number, x: number, z: number, h: number, len: number) {
  const back = 1600, all = back + len, v = s.spec.kn * KNOT, n = Math.ceil(all / STEP) + 1, sx = Math.sin(h), sz = -Math.cos(h), line = (at: number, u: number) => Float32Array.from({ length: n }, (_, i) => at + (i * STEP - back) * u);
  s.legs.length = 0; s.legs.push({ x: line(x, sx), z: line(z, sz), s: Float32Array.from({ length: Math.ceil(all / v / TICK) + 2 }, (_, i) => Math.min(all, i * TICK * v)), start: t - back / v, dur: all / v, gear: 1 });
}

/** Sharp corners cut, sampled evenly and moved over to starboard: what a ship of this size steers. `half` 0 brings it to the middle, as at a landing. */
function track(pts: [number, number, number][], loa: number): { x: Float32Array; z: Float32Array; half: Float32Array } {
  const R = Math.max(90, loa * 5), raw: [number, number, number][] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]], l1 = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2), l2 = Math.sqrt((c[0] - b[0]) ** 2 + (c[1] - b[1]) ** 2), co = clamp(((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / (l1 * l2), -1, 1), d = Math.min(0.48 * Math.min(l1, l2), R * Math.sqrt((1 - co) / (1 + co + 1e-6))), n = Math.max(1, Math.ceil(d / 12));
    for (let k = 0; k <= n; k++) { const t = k / n, q = (j: number) => { const p = b[j] + ((a[j] - b[j]) * d) / l1, r = b[j] + ((c[j] - b[j]) * d) / l2; return (1 - t) * (1 - t) * p + 2 * t * (1 - t) * b[j] + t * t * r; }; raw.push([q(0), q(1), q(2)]); }
  }
  raw.push(pts[pts.length - 1]);
  const even = (p: [number, number, number][]) => { const o: [number, number, number][] = [p[0]]; let left = STEP; for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], l = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2); let at = left; while (at <= l) { const t = at / l; o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); at += STEP; } left = at - l; } return o; };
  const mid = even(raw), off = mid.map((p) => Math.min(clamp(0.4 - loa / 900, 0.2, 0.34) * p[2], 60)), W = 12, soft = off.map((_, i) => { let s = 0, n = 0; for (let k = -W; k <= W; k++) if (off[i + k] !== undefined) { s += off[i + k]; n++; } return s / n; });
  const side = even(mid.map((p, i): [number, number, number] => { const a = mid[Math.max(0, i - 1)], b = mid[Math.min(mid.length - 1, i + 1)], l = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2), o = Math.min(soft[i], off[i] + 3); return [p[0] - ((b[1] - a[1]) / l) * o, p[1] + ((b[0] - a[0]) / l) * o, p[2]]; }));
  return { x: Float32Array.from(side, (p) => p[0]), z: Float32Array.from(side, (p) => p[1]), half: Float32Array.from(side, (p) => p[2]) };
}
/** How far along the track the ship is at every tick. */
function pace(t: ReturnType<typeof track>, spec: ShipSpec, stop: boolean): Float32Array {
  const n = t.x.length, v = new Float32Array(n), acc = 0.03 + 0.9 / spec.loa, top = spec.kn * KNOT;
  for (let i = 0; i < n; i++) { let near = 1e9; for (const h of HARBOURS) near = Math.min(near, Math.sqrt((t.x[i] - h.x) ** 2 + (t.z[i] - h.z) ** 2)); v[i] = top * clamp(0.42 + t.half[i] / 230, 0.5, 1) * lerp(0.5, 1, smooth(250, 900, near - spec.loa * 0.5)); }
  if (stop) v[0] = v[n - 1] = 0.15; for (let i = 1; i < n; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * acc * STEP)); for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * acc * STEP));
  const s: number[] = [0]; let time = 0, next = TICK; for (let i = 1; i < n; i++) { const dt = (2 * STEP) / (v[i - 1] + v[i]); while (time + dt >= next) { const f = (next - time) / dt, u = lerp(v[i - 1], v[i], f); s.push((i - 1) * STEP + clamp(((v[i - 1] + u) / 2) * (next - time), 0, STEP)); next += TICK; } time += dt; } s.push((n - 1) * STEP); return Float32Array.from(s);
}

const A: Spot = { x: 0, z: 0, hx: 0, hz: 0, v: 0 }, B: Spot = { x: 0, z: 0, hx: 0, hz: 0, v: 0 };
/** Metres of water between two hulls, seen as lines with round ends; never less than zero. */
export function between(a: Spot, sa: ShipSpec, b: Spot, sb: ShipSpec): number {
  let m = 1e9; for (let k = 0; k < 2; k++) { const [p, sp, q, sq] = k ? [b, sb, a, sa] : [a, sa, b, sb]; for (let i = -1; i <= 1; i += 0.5) { const x = p.x + p.hx * i * (sp.loa - sp.beam) * 0.5 - q.x, z = p.z + p.hz * i * (sp.loa - sp.beam) * 0.5 - q.z, h = (sq.loa - sq.beam) * 0.5, u = clamp(x * q.hx + z * q.hz, -h, h), ex = x - q.hx * u, ez = z - q.hz * u; m = Math.min(m, ex * ex + ez * ez); } } return Math.max(0, Math.sqrt(m) - (sa.beam + sb.beam) / 2);
}
/** Do two ships ever get in each other's way? Meeting port to port needs little room, crossing and following much more. */
function clash(a: Ship, b: Ship): boolean {
  const sum = (a.spec.loa + b.spec.loa) / 2, fast = (a.spec.kn + b.spec.kn) * KNOT;
  for (let t = 0; t < CYCLE;) {
    if (!a.at(t, A) || !b.at(t, B)) { t += 12; continue; } const d = Math.sqrt((A.x - B.x) ** 2 + (A.z - B.z) ** 2) - sum - 160; if (d > 0) { t += Math.max(2, d / fast); continue; }
    if (a.anchor || b.anchor) return true;
    const dot = (A.hx * B.hx + A.hz * B.hz) * Math.sign(A.v * B.v || 1), rest = Math.abs(A.v) < 1 || Math.abs(B.v) < 1; if (between(A, a.spec, B, b.spec) < (rest || dot < -0.8 ? 14 : dot > 0.8 ? 110 : 80)) return true; t += 2;
  } return false;
}

/** Where a ferry can land beside a harbour: straight out from the shore to the first water deep enough. */
export function landing(h: Harbour, across: number, spec: ShipSpec): Landing {
  const ux = Math.sin(h.dir), uz = -Math.cos(h.dir), px = h.x - uz * across, pz = h.z + ux * across, deep = (o: number) => [-0.5, 0, 0.5].every((k) => terrainHeight(px + ux * o - uz * k * spec.beam, pz + uz * o + ux * k * spec.beam) < -spec.draft - 0.7);
  let o = -80; while (o < 260 && terrainHeight(px + ux * o, pz + uz * o) > 0.4) o += 2; const shore = o; while (o < 260 && ![0, 0.15, 0.4, 0.7, 1, 1.5].every((k) => deep(o + k * spec.loa))) o += 2;
  return { x: px + ux * o, z: pz + uz * o, ux, uz, len: o - shore, beam: spec.beam };
}

export interface Horn { x: number; z: number; notes: number[]; blasts: number }

/** Everything commercial that moves in a region while exploring. Same region, seed and clock: same ships, on every device. */
export class Traffic {
  readonly ships: Ship[] = []; readonly landings: Landing[] = []; readonly wash = new Wash(); readonly horns: Horn[] = [];
  private readonly near: { s: Ship | null; d: number }[] = Array.from({ length: WASHES }, () => ({ s: null, d: 0 }));
  /** `made`: the same ships, worked out elsewhere. */
  constructor(seed: number, plan: Plan | undefined = TRAFFIC[REGION.id], made: Pick<Traffic, 'ships' | 'landings'> | null = null) {
    if (made) { this.landings.push(...made.landings); for (const q of made.ships) { const s = new Ship(q.id, q.kind, q.look, q.anchor); s.legs.push(...q.legs); this.ships.push(s); } return; }
    if (!plan) return; const rnd = mulberry(seed + 401), ways = WATERWAYS[REGION.id].fairways, cache = new Map<string, { t: ReturnType<typeof track>; s: Float32Array }>();
    const lay = (w: Way) => w.flatMap((p): [number, number, number][] => { if (typeof p !== 'string') return [[p[0], p[1], p[2] ?? 260]]; const back = p[0] === '-', f = ways.find((q) => q.name === (back ? p.slice(1) : p)); if (!f) throw new Error(`No waterway ${p}`); const l = f.pts.map((q): [number, number, number] => [q[0], q[1], q[2]]); return back ? l.reverse() : l; });
    const leg = (key: string, pts: () => [number, number, number][], spec: ShipSpec, start: number, gear: 1 | -1, stop: boolean): Leg => { let c = cache.get(key); if (!c) { const t = track(pts(), spec.loa); cache.set(key, c = { t, s: pace(t, spec, stop) }); } return { x: c.t.x, z: c.t.z, s: c.s, start, dur: (c.s.length - 1) * TICK, gear }; };
    (plan.anchored ?? []).forEach(([kind, x, z], i) => this.ships.push(new Ship(`a${i}`, kind, (i + seed) % SHIPS[kind].looks, { x, z })));
    (plan.shuttles ?? []).forEach((q, i) => {
      const spec = SHIPS[q.kind], s = new Ship(`f${i}`, q.kind, (i + seed) % spec.looks), [a, b] = [q.from, q.to].map(([n, m]) => landing(HARBOURS.find((h) => h.name === n)!, m, spec)); this.landings.push(a, b);
      const off = (l: Landing, o: number, w: number): [number, number, number] => [l.x + l.ux * (o + spec.loa / 2), l.z + l.uz * (o + spec.loa / 2), w], pts = (): [number, number, number][] => [off(a, 0, 0), off(a, 130, 20), ...lay(q.via), off(b, 130, 20), off(b, 0, 0)];
      const out = leg(`f${i}`, pts, spec, 0, 1, true), home = leg(`g${i}`, () => pts().reverse(), spec, 0, -1, true), trips = Math.max(1, Math.floor(CYCLE / (out.dur + home.dur + 240))), slot = CYCLE / trips, first = Math.floor(rnd() * slot);
      for (let k = 0; k < trips; k++) s.legs.push({ ...out, start: first + k * slot }, { ...home, start: first + (k + 0.5) * slot }); this.ships.push(s);
    });
    // Big ships first: the small ones fit in around them.
    for (const [kind, rate, names] of plan.ships) {
      const spec = SHIPS[kind], n = Math.max(1, Math.round((rate * CYCLE) / 3600)), shift = rnd(), reach = 6400 + 36 * spec.loa;
      for (let k = 0; k < n; k++) {
        const name = names[(k + seed) % names.length], back = rnd() < 0.5, s = new Ship(`${kind}${k}`, kind, Math.floor(rnd() * spec.looks)), l = leg(`${name}${back ? '<' : '>'}${kind}`, () => { const p = clip(lay(plan.lanes[name]), reach); return back ? p.reverse() : p; }, spec, ((k + shift + (rnd() - 0.5) * 0.6) * CYCLE) / n, 1, false); s.legs.push(l);
        for (let i = 0; i < 40; i++) { if (!this.ships.some((o) => clash(s, o))) { this.ships.push(s); break; } l.start += 60; }
      }
    }
  }
  /** Where they are now; which waves reach a boat at (x, z); who has to be warned. */
  update(t: number, windFrom: number, x: number, z: number, boats: readonly BoatSim[]) {
    const N = this.near; for (const q of N) { q.s = null; q.d = 1500; }
    for (const s of this.ships) {
      s.update(t, windFrom); if (!s.here || s.under > 0.5) continue; const d = Math.sqrt((s.x - x) ** 2 + (s.z - z) ** 2) - s.spec.loa * 0.5;
      const v = Math.abs(s.v); if (d < 1500 && v > 1) for (let i = 0; i < WASHES; i++) if (!N[i].s || d < N[i].d) { for (let j = WASHES - 1; j > i; j--) { N[j].s = N[j - 1].s; N[j].d = N[j - 1].d; } N[i].s = s; N[i].d = d; break; }
      if (d < 1300 && v > 1 && t - s.blown > 45 || t < s.blown) for (const b of boats) if (this.closing(s, b, 38)) { s.blown = t; if (this.horns.length < 4) this.horns.push({ x: s.x + s.hx * s.spec.loa * 0.3, z: s.z + s.hz * s.spec.loa * 0.3, notes: s.spec.horn, blasts: this.closing(s, b, 20) ? 5 : 1 }); break; }
    }
    this.wash.clear(); for (const { s, d } of N) if (s) { const e = s.spec, g = Math.sign(s.v), k = clamp((s.v * g) / (e.kn * KNOT), 0, 1.1) ** 2; this.wash.add(s.x, s.z, s.hx * g, s.hz * g, s.v * g, e.wash * k * smooth(1500, 1200, d), e.beam, s.bend, e.loa, smooth(0.15, 0.8, k) * smooth(1500, 1200, d)); }
  }
  /** Will the ship be over this boat within so many seconds? */
  private closing(s: Ship, b: BoatSim, secs: number) {
    const g = Math.sign(s.v), mx = s.hx * g, mz = s.hz * g, v = s.v * g, dx = b.x - s.x, dz = b.z - s.z, a = dx * mx + dz * mz - s.spec.loa * 0.5, q = dz * mx - dx * mz; if (a < -s.spec.loa * 0.5 || a > v * secs) return false;
    const meet = clamp(a / Math.max(1, v - b.vx * mx - b.vz * mz), 0, secs); return Math.abs(q + (b.vz * mx - b.vx * mz) * meet) < s.spec.beam * 0.5 + 18;
  }
  /** A ship bearing down on this boat, if any. */
  threat(b: BoatSim): Ship | null { for (const s of this.ships) if (s.here && Math.abs(s.v) > 1 && this.closing(s, b, 30)) return s; return null; }
  /** Does a ship pass or lie within so many metres of here at any time of the day? */
  lane(x: number, z: number, room: number): boolean { const near = (X: number, Z: number) => (X - x) ** 2 + (Z - z) ** 2 < room * room; return this.ships.some((s) => s.anchor && near(s.anchor.x, s.anchor.z) || s.legs.some((l, k) => { if (s.legs.slice(0, k).some((o) => o.x === l.x)) return false; for (let i = 0; i < l.x.length; i += 3) if (near(l.x[i], l.z[i])) return true; return false; })); }
  /** Is there a ship at this place, with some room around it? */
  taken(x: number, z: number, room: number): boolean { for (const s of this.ships) { if (!s.here) continue; const dx = x - s.x, dz = z - s.z, a = dx * s.hx + dz * s.hz - s.v * 7.5, q = dz * s.hx - dx * s.hz; if (Math.abs(q) < s.spec.beam / 2 + room && Math.abs(a) < s.spec.loa / 2 + room + Math.abs(s.v) * 7.5) return true; } return false; }
  /** A boat against steel: it is thrown aside and carried along, the ship does not notice. Speed of the blow in m/s, 0 for none. */
  strike(b: BoatSim): number {
    const L = b.spec.hull.loa, W = b.spec.hull.beam; let hit = 0;
    for (const s of this.ships) {
      if (!s.here) continue; const l = s.spec.loa / 2, w = s.spec.beam / 2, heavy = s.spec.loa ** 3 / (s.spec.loa ** 3 + L ** 3), dx = b.x - s.x, dz = b.z - s.z; if (dx * dx + dz * dz > (l + L) ** 2) continue;
      for (let i = -0.45; i < 0.5; i += 0.225) {
        const ox = b.R[0] * L * i, oz = b.R[6] * L * i, X = dx + ox, Z = dz + oz, a = X * s.hx + Z * s.hz, q = Z * s.hx - X * s.hz; if (a > l + W || a < -l - W) continue;
        // The bow narrows to a point over the first fifth of the length.
        const bow = clamp((l - a) / (l * 0.45), 0, 1), half = w * Math.sqrt(bow * (2 - bow)), out = Math.abs(q), pen = half + W * 0.4 - out; if (pen <= 0 || a > l) continue;
        const sg = q >= 0 ? 1 : -1, slant = bow < 1 ? 0.55 : 0, nl = 1 / Math.sqrt(1 + slant * slant), nx = (-s.hz * sg + s.hx * slant) * nl, nz = (s.hx * sg + s.hz * slant) * nl, vn = (b.vx - s.hx * s.v) * nx + (b.vz - s.hz * s.v) * nz;
        const push = Math.min(pen, 0.25); b.x += nx * push; b.z += nz * push;
        if (vn < 0) { const J = -1.2 * vn * 0.6 * heavy; b.vx += nx * J; b.vz += nz * J; b.wy = clamp(b.wy + ((oz * nx - ox * nz) * J) / (L * L * 0.12), -1.2, 1.2); b.wx += clamp((nx * b.R[2] + nz * b.R[8]) * J * 0.35, -1.5, 1.5); hit = Math.max(hit, -vn); }
      }
    }
    return hit;
  }
  /** Wind shadows of the ships around (x, z), added to those of the sails. */
  shadows(env: Env, x: number, z: number) {
    const wx = -Math.sin(env.meanFrom), wz = Math.cos(env.meanFrom);
    for (const s of this.ships) { if (!s.here || (s.x - x) ** 2 + (s.z - z) ** 2 > (s.spec.air * 14 + s.spec.loa) ** 2) continue; const n = Math.max(1, Math.round(s.spec.loa / 50)); for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n - 0.5) * s.spec.loa * 0.8; env.shadowers.push({ id: s.id, x: s.x + s.hx * a, z: s.z + s.hz * a, h: s.spec.air, wx, wz, power: 1.1 }); } }
  }
}
/** Leave out what lies further than `r` from the middle, so that small craft do not sail for hours unseen. */
function clip(p: [number, number, number][], r: number): [number, number, number][] {
  const out = (q: [number, number, number]) => Math.sqrt(q[0] ** 2 + q[1] ** 2) > r, cut = (a: [number, number, number], b: [number, number, number]): [number, number, number] => { let lo = 0, hi = 1; const at = (t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (out(at(m))) lo = m; else hi = m; } return at(hi); };
  let i = 0; while (i < p.length - 2 && out(p[i]) && out(p[i + 1])) i++; let j = p.length - 1; while (j > i + 1 && out(p[j]) && out(p[j - 1])) j--; const q = p.slice(i, j + 1); if (out(q[0])) q[0] = cut(q[0], q[1]); if (out(q[q.length - 1])) q[q.length - 1] = cut(q[q.length - 1], q[q.length - 2]); return q;
}
