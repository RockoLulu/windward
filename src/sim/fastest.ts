import type { BoatSpec } from './boats.ts';
import { DEG, clamp, vecBearing, wrap } from './math.ts';
import type { Course, Mark } from './race.ts';
import { turnRoom, type Pt } from './route.ts';
import { bestAngle, lossAt, slowness, speedAt, type Polar } from './tank.ts';
import type { Env, WindSample } from './weather.ts';

/** A point of the way with the time (of the game's clock) at which a perfect boat gets there. `gate` counts the lines and marks passed before. */
export interface Stop {
  x: number; z: number; t: number; gate: number;
  /** Angle off the wind leaving this point, over starboard when positive. */
  a: number;
  /** A tack or gybe begins here. `why` also stands at the first point and after each mark: what speaks for the board that begins. */
  turn?: 'tack' | 'gybe'; why?: Why;
}
/** The wind shifts to the right or left, blows harder on one side of the way, the mark can be reached without another turn, or the board simply leads closer to it. */
export type Why = 'shift right' | 'shift left' | 'wind right' | 'wind left' | 'reach' | 'closer';
export interface Run { way: Stop[]; /** Time at which each gate is passed: start line, marks, finish. */ gates: number[]; end: number }
export interface From { x: number; z: number; t: number; heading: number; /** +1 wind over starboard. */ tack: number; gate: number; /** Share of her full speed the boat has. */ way?: number }

/** Polar on a fine grid, with the best angles ready: looked up a million times for one route. */
class Speeds {
  private readonly v = new Float32Array(121 * 91); private readonly up = new Float32Array(121); private readonly dn = new Float32Array(121); private readonly lu = new Float32Array(121); private readonly ld = new Float32Array(121);
  constructor(p: Polar) { for (let i = 0; i <= 120; i++) { const w = i * 0.25; for (let j = 0; j <= 90; j++) this.v[i * 91 + j] = Math.max(0.08, speedAt(p, j * 2 * DEG, w)); this.up[i] = bestAngle(p, true, w); this.dn[i] = bestAngle(p, false, w); this.lu[i] = lossAt(p, true, w); this.ld[i] = lossAt(p, false, w); } }
  at(twa: number, w: number) { const a = clamp(Math.abs(twa) / DEG / 2, 0, 89.99), b = clamp(w * 4, 0, 119.99), j = a | 0, i = b | 0, f = a - j, g = b - i, k = i * 91 + j, v = this.v; return (v[k] * (1 - f) + v[k + 1] * f) * (1 - g) + (v[k + 91] * (1 - f) + v[k + 92] * f) * g; }
  private col(w: number) { return clamp(Math.round(w * 4), 0, 120); }
  best(up: boolean, w: number) { return (up ? this.up : this.dn)[this.col(w)] || (up ? 45 : 150) * DEG; }
  loss(up: boolean, w: number) { return (up ? this.lu : this.ld)[this.col(w)]; }
  /** Speed made good towards every direction off the wind when tacking and gybing are free: the hull around the polar. */
  good(w: number) { const S = Array.from({ length: 72 }, (_, i) => { let m = 0; for (let j = 0; j <= 90; j++) for (const s of [1, -1]) m = Math.max(m, this.at(j * 2 * DEG, w) * Math.cos(s * j * 2 * DEG - i * 5 * DEG)); return m; }); return S.map((_, i) => { let r = Infinity; for (let k = -17; k <= 17; k++) r = Math.min(r, S[(i + k + 72) % 72] / Math.cos(k * 5 * DEG)); return r; }); }
}

type Disc = Pt & { r: number };
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * Finds the fastest way round the course through the wind as it will really blow. A search in the manner of weather routing
 * looks at every part of the water for each leg, then the way is pulled tight point by point.
 * Other boats are left out: neither their wind shadow nor right of way counts.
 */
export class Router {
  private readonly env: Env; private readonly c: Course; private readonly s: Speeds; private readonly discs: Disc[]; private readonly room: number; private readonly step: number; private readonly deep: number; private readonly rest: number; private readonly spin: number; private readonly good: number[]; private readonly gap: [number, number]; private readonly w: WindSample = { x: 0, z: 0, speed: 0, from: 0 };
  /** `env` is used up: it is wound forwards and backwards in time. */
  constructor(env: Env, course: Course, spec: BoatSpec, polar: Polar, discs: Disc[] = []) {
    this.env = env; this.c = course; this.s = new Speeds(polar); env.shadowers = []; env.waves.update = () => {};
    const berth = spec.hull.loa * 0.6 + (spec.flight ? 5 + spec.hull.loa * 0.4 : 0), L = dist(course.pin, course.boat); this.room = turnRoom(spec); this.step = course.leg / 36; this.rest = spec.flight ? 20 : 12 + spec.hull.loa * 0.4; this.spin = (0.8 + spec.hull.loa * 0.1) * slowness(spec.hull.loa) ** 1.5; this.deep = spec.board.span - spec.board.yTop + 1.5;
    this.discs = [...course.marks.map((m) => ({ x: m.x, z: m.z, r: this.room })), { ...course.pin, r: 3 + berth }, { ...course.boat, r: 6 + berth }, ...discs]; this.gap = [Math.min(0.35, (4 + berth) / L), 1 - Math.min(0.35, (7 + berth) / L)];
    this.good = this.s.good(env.weatherAt(env.t).wind);
  }
  get last() { return this.c.legs.length + 1; }
  private mark(gate: number): Mark | null { return gate > 0 && gate < this.last ? this.c.marks[this.c.legs[gate - 1]] : null; }
  private up(p: Pt) { return (p.x - this.c.pin.x) * this.c.ux + (p.z - this.c.pin.z) * this.c.uz; }
  private along(p: Pt) { return ((p.x - this.c.pin.x) * this.c.rx + (p.z - this.c.pin.z) * this.c.rz) / dist(this.c.pin, this.c.boat); }
  private wind(x: number, z: number, t: number) { if (this.env.t !== t) this.env.setTime(t); return this.env.wind(x, z, this.w); }

  /** Is `gate` passed the right way between two points? */
  private passes(gate: number, p: Pt, q: Pt): boolean {
    const m = this.mark(gate);
    if (!m) { const a = this.up(p), b = this.up(q); if (gate === 0 ? a > 0 || b <= 0 : a * b > 0 || a === b) return false; const f = this.along(p) + (this.along(q) - this.along(p)) * (a / (a - b)); return f > this.gap[0] && f < this.gap[1]; }
    const l = (o: Pt) => ((o.x - m.x) * m.oz - (o.z - m.z) * m.ox) * this.c.side, a = l(p), b = l(q); if (a > 0 || b <= 0) return false;
    const u = (o: Pt) => (o.x - m.x) * m.ox + (o.z - m.z) * m.oz; return u(p) + (u(q) - u(p)) * (a / (a - b)) > 0 && u(p) > -this.room * 0.3 && u(q) > -this.room * 0.3 && u(q) < 560;
  }
  /** Clear of marks, line ends and shallows? Something the boat already lies too close to does not count. */
  private clear(p: Pt, q: Pt): boolean {
    const dx = q.x - p.x, dz = q.z - p.z, L2 = dx * dx + dz * dz || 1e-9;
    for (const d of this.discs) { const f = clamp(((d.x - p.x) * dx + (d.z - p.z) * dz) / L2, 0, 1), e = Math.hypot(p.x + dx * f - d.x, p.z + dz * f - d.z); if (e < d.r * 0.97 && e < Math.hypot(p.x - d.x, p.z - d.z) - 1e-6) return false; }
    const n = Math.max(1, Math.ceil(Math.sqrt(L2) / 30)); for (let i = 1; i <= n; i++) if (this.env.map.heightAt(p.x + (dx * i) / n, p.z + (dz * i) / n) > -this.deep) return false;
    return true;
  }
  /** A second turn before the boat has her speed back costs extra, and one without speed may end in irons. */
  private again(a: number, b: number, since: number) { return a * b < 0 ? Math.max(0, 1 - since / this.rest) * this.rest * 0.6 : 0; }
  /** Turning right beside a mark or an end of the line, or in the crowded water before the start, is asking for trouble. */
  private tight(p: Pt & { gate: number }) { return p.gate === 0 || this.discs.some((o) => dist(o, p) < Math.max(this.room * 2.2, o.r + this.room)) ? 6 : 0; }
  /** Time lost in the turn between two angles off the wind. */
  private turn(a: number, b: number, w: number) {
    if (a * b > 0) return Math.abs(a - b) * this.spin * 0.25;
    // The usual turn has its measured price; every bit of turning beyond that comes on top.
    const sum = Math.abs(a) + Math.abs(b), up = sum < Math.PI; return this.s.loss(up, w) + Math.max(0, up ? sum - 2 * this.s.best(true, w) : 2 * this.s.best(false, w) - sum) * this.spin;
  }
  private sailed = { t: 0, a: 0, b: 0, w: 0 };
  /** Sail straight from `p` to `q`, leaving at `t`. */
  private sail(p: Pt, q: Pt, t: number) {
    const L = dist(p, q), h = vecBearing(q.x - p.x, q.z - p.z), n = Math.max(1, Math.ceil(L / (this.step * 1.5))), o = this.sailed;
    for (let i = 0; i < n; i++) { const f = (i + 0.5) / n, w = this.wind(p.x + (q.x - p.x) * f, p.z + (q.z - p.z) * f, t), a = wrap(w.from - h); if (!i) o.a = a; o.b = a; o.w = w.speed; t += L / n / this.s.at(a, w.speed); }
    o.t = t; return o;
  }
  /** Sailing time between two points in the average wind: what the search counts on for the part still to come. */
  private guess(p: Pt, q: Pt) { const a = wrap(this.c.windFrom - vecBearing(q.x - p.x, q.z - p.z)) / DEG / 5 + 72, i = a | 0, f = a - i; return dist(p, q) / (this.good[i % 72] * (1 - f) + this.good[(i + 1) % 72] * f) * 0.97; }
  private aim(gate: number, p: Pt): Pt {
    const m = this.mark(gate), c = this.c; if (!m) { const L = dist(c.pin, c.boat), f = clamp(this.along(p), this.gap[0] + 0.02, this.gap[1] - 0.02) * L; return { x: c.pin.x + c.rx * f, z: c.pin.z + c.rz * f }; }
    // Beside the mark first, on the side it is passed, then beyond it.
    return { x: m.x + m.ox * this.room * 1.1, z: m.z + m.oz * this.room * 1.1 };
  }

  /** Search one leg from any of the given states; returns some of the first ways to get through the gate. */
  private leg(from: Node[], gate: number): Node[] {
    const c = this.c, D = this.step, cell = D * 0.62, m = this.mark(gate), pts: Pt[] = [...c.marks, c.pin, c.boat, ...from], pad = c.leg * 0.55, x0 = Math.min(...pts.map((p) => p.x)) - pad, z0 = Math.min(...pts.map((p) => p.z)) - pad, nx = Math.ceil((Math.max(...pts.map((p) => p.x)) + pad - x0) / cell), nz = Math.ceil((Math.max(...pts.map((p) => p.z)) + pad - z0) / cell);
    const best = new Float32Array(nx * nz * 2).fill(Infinity), heap = new Heap(), out: Node[] = [], hs: number[] = []; for (const n of from) { n.f = n.t + this.guess(n, this.aim(gate, n)); heap.push(n); }
    for (let n = heap.pop(), count = 0; n && count < 60000; n = heap.pop(), count++) {
      if (n.gate > gate) { if (out.length && n.t > out[0].t + 6) break; if (!out.some((o) => o.tack === n!.tack && dist(o, n!) < D)) out.push(n); if (out.length >= 5) break; continue; }
      if (n.key >= 0) { if (n.f > best[n.key] + 1e-4) continue; best[n.key] = -1; }
      const w = this.wind(n.x, n.z, n.t), wf = w.from, ws = w.speed, U = this.s.best(true, ws), W = this.s.best(false, ws), a = this.aim(gate, n), near = m ? dist(m, n) : Infinity; hs.length = 0;
      for (const s of [1, -1]) for (const q of [U, U + 5 * DEG, U + 12 * DEG, 1.05, 1.31, 1.57, 1.83, 2.09, 2.36, W - 9 * DEG, W, W + 9 * DEG]) hs.push(wf - s * q);
      hs.push(vecBearing(a.x - n.x, a.z - n.z)); if (!m) hs.push(c.axis + (this.up(n) > 0 ? Math.PI : 0));
      if (m && near < this.room * 5) { const b = vecBearing(m.x - n.x, m.z - n.z), k = Math.asin(clamp((this.room * 1.03) / near, 0, 1)); for (const e of [0, 0.25, 0.5]) hs.push(b + c.side * (k + e)); }
      const tight = this.tight(n), d = Math.min(D, near < this.room * 3 ? Math.max(this.room * 0.7, 3) : D);
      for (const h of hs) {
        const twa = wrap(wf - h), v = this.s.at(twa, ws); if (v < 0.25) continue; const tack = Math.sign(twa) || 1, x = n.x + Math.sin(h) * d, z = n.z - Math.cos(h) * d, ix = ((x - x0) / cell) | 0, iz = ((z - z0) / cell) | 0; if (ix < 0 || iz < 0 || ix >= nx || iz >= nz) continue;
        const t = n.t + d / v + (n.h === null ? 0 : this.turn(n.a, twa, ws) + this.again(n.a, twa, n.t - n.since) + (n.a * twa < 0 ? tight : 0)), q: Node = { x, z, t, gate, h, a: twa, tack, by: n, f: 0, since: n.h !== null && n.a * twa < 0 ? t : n.since, key: (iz * nx + ix) * 2 + (tack > 0 ? 1 : 0) };
        if (this.passes(gate, n, q)) { q.gate = gate + 1; q.key = -1; q.f = t; if (this.clear(n, q)) heap.push(q); continue; }
        q.f = t + this.guess(q, this.aim(gate, q)); if (q.f >= best[q.key] - 1e-3 || !this.clear(n, q)) continue; best[q.key] = q.f; heap.push(q);
      }
    }
    return out;
  }

  /** The fastest run from one or, before the start, any of several states; null when there is no way. */
  search(from: From[]): Run | null {
    let l: Node[] = from.map((f) => { const w = this.wind(f.x, f.z, f.t); const a = wrap(w.from - f.heading); return { ...f, h: from.length > 1 ? null : f.heading, a: Math.abs(a) < 0.5 ? f.tack * 0.8 : a, by: null, f: 0, key: -1, since: f.t - this.rest * (f.way ?? 1) }; }); const g0 = from[0].gate;
    for (let g = g0; g <= this.last; g++) { l = this.leg(l, g); if (!l.length) return null; for (const n of l) n.key = -1; }
    const way: Stop[] = []; for (let n: Node | null = l.reduce((a, b) => (a.t < b.t ? a : b)); n; n = n.by) way.unshift({ x: n.x, z: n.z, t: n.t, gate: n.gate, a: 0 });
    return this.tighten(way, from.length > 1 ? null : from[0]);
  }
  /** The same way again from where the boat is now; null if it cannot be joined. */
  resume(run: Run, from: From): Run | null {
    const w = run.way; let k = 0, d = Infinity; for (let i = 0; i < w.length - 1; i++) { if (w[i + 1].gate < from.gate || w[i].gate > from.gate) continue; const dx = w[i + 1].x - w[i].x, dz = w[i + 1].z - w[i].z, f = clamp(((from.x - w[i].x) * dx + (from.z - w[i].z) * dz) / (dx * dx + dz * dz || 1), 0, 1), e = Math.hypot(w[i].x + dx * f - from.x, w[i].z + dz * f - from.z); if (e < d) { d = e; k = i + 1; } }
    if (d > 1e8) return null; const here: Stop = { x: from.x, z: from.z, t: from.t, gate: from.gate, a: 0 };
    for (let i = k; i < Math.min(k + 3, w.length); i++) { if (dist(here, w[i]) < this.step * 0.5 && i < w.length - 1 && w[i].gate === from.gate) continue; if (this.fits(here, w[i])) return this.tighten([here, ...w.slice(i).map((q) => ({ x: q.x, z: q.z, t: q.t, gate: q.gate, a: 0 }))], from); } return null;
  }

  /** The way from here on: the old one as long as nothing clearly faster turns up, so that it does not jump about. */
  renew(from: From, old: Run | null, full: boolean): Run | null {
    const same = old && this.resume(old, from); if (same && !full) return same; const fresh = this.search([from]); return same && (!fresh || fresh.end > same.end - Math.max(1.5, (same.end - from.t) * 0.01)) ? same : fresh;
  }

  private fits(p: Stop, q: Stop) { return (q.gate === p.gate || (q.gate === p.gate + 1 && this.passes(p.gate, p, q))) && this.clear(p, q); }
  /** Fill in the times along a way and return the last one. */
  private time(way: Stop[], start: From | null) { let a = this.before(way[0], start); for (let i = 1; i < way.length; i++) { const p = way[i - 1], q = way[i], s = this.sail(p, q, p.t); q.t = s.t + (a === null ? 0 : this.turn(a, s.a, s.w)); a = s.b; } return way[way.length - 1].t; }
  private before(p: Stop, start: From | null) { if (!start) return null; const a = wrap(this.wind(p.x, p.z, p.t).from - start.heading); return Math.abs(a) < 0.5 ? start.tack * 0.8 : a; }
  /** Time at the end of the piece b-c(-d) when coming from a at `t`, with the turns at its ends. */
  private piece(prev: number | null, pts: Stop[], t: number, next: Stop | undefined) { let a = prev; for (let i = 1; i < pts.length; i++) { const s = this.sail(pts[i - 1], pts[i], t); t = s.t + (a === null ? 0 : this.turn(a, s.a, s.w) + (a * s.a < 0 ? this.tight(pts[i - 1]) : 0)); a = s.b; } if (next) { const e = pts[pts.length - 1], w = this.wind(e.x, e.z, t); t += this.turn(a!, wrap(w.from - vecBearing(next.x - e.x, next.z - e.z)), w.speed); } return t; }
  private tighten(way: Stop[], start: From | null): Run {
    this.time(way, start); const first = this.before(way[0], start), angle = (i: number) => { if (!i) return first; const p = way[i - 1], q = way[i]; return wrap(this.wind(q.x, q.z, q.t).from - vecBearing(q.x - p.x, q.z - p.z)); };
    for (const k of [0.6, 0.35, 0.2, 0.1, 0.05]) {
      for (let i = 1; i < way.length - 1; i++) { const p = way[i - 1], o = way[i], q = way[i + 1]; if (q.gate - p.gate > 1 || !this.fits(p, q) || dist(p, q) > this.step * 9) continue; const a = angle(i - 1); if (this.piece(a, [p, q], p.t, way[i + 2]) < this.piece(a, [p, o, q], p.t, way[i + 2]) + 0.04) { way.splice(i, 1); i--; } }
      this.time(way, start); const d = this.step * k * 1.6;
      for (let r = 0; r < 3; r++) { let moved = false;
        for (let i = start ? 1 : 0; i < way.length; i++) { const p = way[i - 1], o = way[i], q = way[i + 1];
          if (!p || !q) { // The ends slide along their line.
            const e = p ?? q; for (const s of [d, -d]) { const n = { ...o, x: o.x + this.c.rx * s, z: o.z + this.c.rz * s }, f = this.along(n); if (f < this.gap[0] || f > this.gap[1] || !(p ? this.fits(p, n) : this.fits(n, e))) continue; const b = p ? this.piece(angle(i - 1), [p, n], p.t, undefined) : this.piece(null, [n, q!], o.t, way[2]), was = p ? this.piece(angle(i - 1), [p, o], p.t, undefined) : this.piece(null, [o, q!], o.t, way[2]); if (b < was - 0.01) { way[i] = n; moved = true; break; } } continue; }
          const a = angle(i - 1); let top = this.piece(a, [p, o, q], p.t, way[i + 2]) - 0.01, to: Stop | null = null; const L = dist(p, q) || 1, ux = (q.x - p.x) / L, uz = (q.z - p.z) / L;
          for (const [u, v] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { const n = { ...o, x: o.x + (ux * u - uz * v) * d, z: o.z + (uz * u + ux * v) * d }; if (!this.fits(p, n) || !this.fits(n, q)) continue; const e = this.piece(a, [p, n, q], p.t, way[i + 2]); if (e < top) { top = e; to = n; } }
          if (to) { way[i] = to; moved = true; } }
        this.time(way, start); if (!moved) break; }
    }
    const gates: number[] = way[0].gate ? [way[0].t] : []; for (let i = 1; i < way.length; i++) if (way[i].gate > way[i - 1].gate) gates[way[i - 1].gate] = way[i].t; this.explain(way, start); return { way, gates, end: way[way.length - 1].t };
  }
  /** Mark the turns and say what they are for: compare the wind on the board to come with the wind the boat would have met by sailing on. */
  private explain(way: Stop[], start: From | null) {
    for (let i = 0; i < way.length - 1; i++) { const s = this.sail(way[i], way[i + 1], way[i].t); way[i].a = s.a; } way[way.length - 1].a = way[way.length - 2].a;
    for (let i = 0; i < way.length - 1; i++) {
      const o = way[i], was = i ? way[i - 1].a : start ? start.tack : 0, flips = i > 0 && was * o.a < 0, mark = i > 0 && way[i - 1].gate !== o.gate; if (flips) o.turn = Math.abs(was) + Math.abs(o.a) < Math.PI ? 'tack' : 'gybe'; if (!flips && !mark && i) continue;
      let j = i + 1; while (j < way.length - 1 && way[j].gate === o.gate && way[j].a * o.a > 0) j++;
      const T = Math.min(60, way[j].t - o.t), w0 = this.wind(o.x, o.z, o.t), h = w0.from + Math.sign(o.a) * Math.abs(o.a), v = this.s.at(o.a, w0.speed), from = w0.from; let f = 0, here = 0, there = 0, n = 0, k = i;
      for (let t = 5; t < Math.max(6, T); t += 10) {
        while (k < j - 1 && way[k + 1].t < o.t + t) k++; const p = way[k], q = way[k + 1], g = clamp((o.t + t - p.t) / (q.t - p.t || 1), 0, 1), a = this.wind(p.x + (q.x - p.x) * g, p.z + (q.z - p.z) * g, o.t + t); f += wrap(a.from - this.c.windFrom); here += a.speed;
        there += this.wind(o.x + Math.sin(h) * v * t, o.z - Math.cos(h) * v * t, o.t + t).speed; n++;
      }
      const up = Math.abs(o.a) < Math.PI / 2, shift = f / n + 0.4 * wrap(from - this.c.windFrom), good = shift * Math.sign(o.a) * (up ? 1 : -1) / DEG, m = this.mark(o.gate), to = m ?? { x: (this.c.pin.x + this.c.boat.x) / 2, z: (this.c.pin.z + this.c.boat.z) / 2 }, q = way[j], side = (to.x - o.x) * (q.z - o.z) - (to.z - o.z) * (q.x - o.x) > 0 ? 'right' : 'left', reaches = way[j].gate > o.gate;
      o.why = good > 7 ? (shift > 0 ? 'shift right' : 'shift left') : here > there * 1.07 ? (`wind ${side}` as Why) : reaches ? 'reach' : good > 3 ? (shift > 0 ? 'shift right' : 'shift left') : 'closer';
    }
  }
  /** Where along the line, and on which tack, to start when the gun goes at `t`. */
  line(t: number): From[] { const c = this.c, L = dist(c.pin, c.boat); return Array.from({ length: 7 }, (_, i) => { const f = this.gap[0] + (this.gap[1] - this.gap[0]) * (0.03 + 0.94 * i / 6); return { x: c.pin.x + c.rx * L * f, z: c.pin.z + c.rz * L * f, t, heading: 0, tack: 1, gate: 1 }; }); }
}

interface Node { x: number; z: number; t: number; gate: number; h: number | null; a: number; tack: number; by: Node | null; f: number; key: number; since: number }
class Heap {
  private readonly a: Node[] = [];
  push(n: Node) { const a = this.a; let i = a.length; a.push(n); while (i) { const p = (i - 1) >> 1; if (a[p].f <= n.f) break; a[i] = a[p]; i = p; } a[i] = n; }
  pop(): Node | undefined { const a = this.a, top = a[0], n = a.pop(); if (!a.length || !n) return top; let i = 0; for (;;) { let k = 2 * i + 1; if (k >= a.length) break; if (k + 1 < a.length && a[k + 1].f < a[k].f) k++; if (a[k].f >= n.f) break; a[i] = a[k]; i = k; } a[i] = n; return top; }
}
