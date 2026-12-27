import { fixed, low, t } from '../ui/lang.ts';
import type { BoatSpec } from './boats.ts';
import { DEG, bearingVec, clamp, vecBearing, wrap } from './math.ts';
import { runup, type Course, type Mark, type Race, type Racer } from './race.ts';

export interface Pt { x: number; z: number }
export interface Guide {
  /** Way over the water: to the mark, round it on the proper side and on towards the next one. */
  path: Pt[];
  /** Index in `path` where the current mark lies behind and the way to the next one begins. */
  bend: number;
  /** Where to steer now: the next corner of the way. */
  aim: Pt; dist: number;
  mark: Pt & { name: string }; next: (Pt & { name: string }) | null;
  /** Side of the boat the current and the next mark are left on; null for a line. */
  leave: 'port' | 'starboard' | null; then: 'port' | 'starboard' | null;
  /** The aim is a turn onto the other tack or gybe; `now` when the boat is already on the wrong one. */
  turn: 'tack' | 'gybe' | null; now: boolean;
  /** Turns on the way to the mark. */
  corners: (Pt & { kind: 'tack' | 'gybe' })[];
}

/** Boards from `p` to `q` for a boat that cannot sail straight there, kept within `room` metres of the axis `axis` through `q`. */
export function boards(p: Pt, q: Pt, spec: BoatSpec, windFrom: number, tack: number, axis: number, room: number, least = 0): Pt[] {
  if (spec.engine) return [];
  const out: Pt[] = [], up = (spec.upTwa + 1) * DEG, down = spec.downTwa * DEG, side = bearingVec(axis + Math.PI / 2); let c = p, t = tack || 1;
  for (let i = 0; i < 8; i++) {
    const dx = q.x - c.x, dz = q.z - c.z, off = Math.abs(wrap(windFrom - vecBearing(dx, dz)));
    // Only boats that make their own wind have to gybe their way down; the others may run straight for it.
    const twa = off < up ? up : spec.flight && off > down ? down : 0; if (!twa) break;
    // Turn a little late: a board that is only just high enough is lost with the next shift.
    const a = bearingVec(windFrom - t * twa), b = bearingVec(windFrom + t * (twa === up ? twa + 3 * DEG : twa - 3 * DEG)), det = a[0] * b[1] - a[1] * b[0];
    let la = (dx * b[1] - dz * b[0]) / det; const lb = (a[0] * dz - a[1] * dx) / det, v = a[0] * side[0] + a[1] * side[1], lat = (c.x - q.x) * side[0] + (c.z - q.z) * side[1], cap = (Math.sign(v) * room - lat) / v;
    if (la > 0 && lb < least) {
      // A turn right beside the mark leaves no way on for rounding it. Gain the missing height on a short board before, or if it is too late for that, stand on and come back.
      if (la > least * 1.5) { const go = Math.max(0, la - 4 * least), hop = Math.max(lb, 0) + least * 0.4; if (go > spec.hull.loa) { c = { x: c.x + a[0] * go, z: c.z + a[1] * go }; out.push(c); } out.push({ x: c.x + b[0] * hop, z: c.z + b[1] * hop }); break; }
      la += Math.sqrt(least * least - Math.max(0, lb) ** 2);
    }
    if (la <= spec.hull.loa) { t = -t; if (i) break; continue; }
    const last = cap >= la; la = Math.min(la, Math.max(cap, 0));
    if (la > spec.hull.loa) { c = { x: c.x + a[0] * la, z: c.z + a[1] * la }; out.push(c); }
    t = -t; if (last) break;
  }
  return out;
}

/** Does the way from `p` to `q` cross the ray that completes the rounding, the right way round? */
const crosses = (m: Mark, p: Pt, q: Pt, turn: number) => {
  const l = (o: Pt) => ((o.x - m.x) * m.oz - (o.z - m.z) * m.ox) * -turn, a = l(p), b = l(q); if (a > 0 || b <= 0) return false;
  const f = a / (a - b); return (p.x + (q.x - p.x) * f - m.x) * m.ox + (p.z + (q.z - p.z) * f - m.z) * m.oz > 0;
};

/** Path from `p` round `m` to `q`, passing at `r` metres. `turn` is +1 clockwise seen from above (mark to starboard), -1 the other way.
 *  With `whole` the way counts as a rounding, going once more round if the boat comes from the wrong side. */
export function around(p: Pt, m: Mark, q: Pt, r: number, turn: number, whole = true): Pt[] {
  const from = Math.atan2(p.z - m.z, p.x - m.x), to = Math.atan2(q.z - m.z, q.x - m.x), touch = (o: Pt) => Math.acos(clamp(r / Math.max(1e-3, Math.hypot(o.x - m.x, o.z - m.z)), 0, 1));
  const a = from + turn * touch(p), b = to - turn * touch(q); let sweep = ((b - a) * turn) % (2 * Math.PI); if (sweep < 0) sweep += 2 * Math.PI;
  // A hair short of nothing comes out as a full circle.
  if (sweep > 1.8 * Math.PI) sweep = 0;
  const arc = (w: number) => { const n = Math.max(1, Math.ceil(w / 0.3)); return Array.from({ length: n + 1 }, (_, i) => { const k = a + (turn * w * i) / n; return { x: m.x + Math.cos(k) * r, z: m.z + Math.sin(k) * r }; }); };
  const way = arc(sweep), line = [p, ...way, q]; return !whole || line.some((o, i) => i > 0 && crosses(m, line[i - 1], o, turn)) ? way : arc(sweep + 2 * Math.PI);
}

/** Room a boat needs to turn round a mark without touching it. */
export const turnRoom = (s: BoatSpec) => Math.max(7, s.hull.loa * (s.engine ? (s.engine.drive === 'jet' ? 6 : 3) : s.flight ? 2.2 : 1.15));

/** How far the middle of the boat keeps from things she passes, on top of their own size. */
const berth = (s: BoatSpec) => s.hull.loa * 0.6 + (s.flight ? 5 + s.hull.loa * 0.4 : 0);
/** Stretch of the line that is clear of both ends, as fractions of its length from the pin. */
const gap = (c: Course, s: BoatSpec) => { const L = Math.hypot(c.boat.x - c.pin.x, c.boat.z - c.pin.z), w = berth(s); return [Math.min(0.35, (5 + w) / L), 1 - Math.min(0.35, (8 + w) / L)]; };
/** Point on the line for a boat at `p`: straight ahead where possible, clear of both ends. `over` metres beyond it, seen in the direction `up`. */
function crossing(c: Course, s: BoatSpec, p: Pt, over: number): Pt {
  const L = Math.hypot(c.boat.x - c.pin.x, c.boat.z - c.pin.z), f = clamp(((p.x - c.pin.x) * c.rx + (p.z - c.pin.z) * c.rz) / L, ...gap(c, s) as [number, number]) * L;
  return { x: c.pin.x + c.rx * f + c.ux * over, z: c.pin.z + c.rz * f + c.uz * over };
}

/** Move corners away from things they lie too close to, and bend straight stretches around things that lie on them. */
function dodge(path: Pt[], things: (Pt & { r: number })[]): Pt[] {
  const out = [path[0]];
  for (const o of path.slice(1, -1)) for (const m of things) { const d = Math.hypot(o.x - m.x, o.z - m.z), k = (m.r * 1.1) / (d || 1); if (d < m.r) { o.x = m.x + (o.x - m.x) * k; o.z = m.z + (o.z - m.z) * k; } }
  for (let i = 1; i < path.length; i++) {
    const p = path[i - 1], q = path[i], dx = q.x - p.x, dz = q.z - p.z, L = Math.hypot(dx, dz) || 1, on: { f: number; o: Pt }[] = [];
    for (const m of things) {
      const f = ((m.x - p.x) * dx + (m.z - p.z) * dz) / L, side = ((m.x - p.x) * dz - (m.z - p.z) * dx) / L;
      if (f <= 0 || f >= L || Math.abs(side) >= m.r || Math.hypot(m.x - p.x, m.z - p.z) < m.r * 0.9 || Math.hypot(m.x - q.x, m.z - q.z) < m.r * 0.9) continue;
      const k = side > 0 ? -1 : 1; on.push({ f, o: { x: m.x + (dz / L) * k * m.r * 1.1, z: m.z - (dx / L) * k * m.r * 1.1 } });
    }
    for (const q2 of on.sort((a, b) => a.f - b.f)) out.push(q2.o);
    out.push(q);
  }
  return out;
}

/** The way ahead for one racer. `wind` is the direction the wind comes from as the crew has seen it lately, `at` a place on the start line to make for. */
export function plan(race: Race, me: Racer, wind: number, tack = Math.sign(wrap(wind - me.boat.heading)) || 1, at?: Pt): Guide {
  const c = race.course, b = me.boat, s = b.spec, r = turnRoom(s), turn = -c.side, side = c.side > 0 ? 'port' : 'starboard', axis = c.axis, room = Math.max(60, c.leg * 0.32), low = Math.max(s.hull.loa * 2.5, 18) + runup(s) * 0.6;
  const home = { ...race.target({ ...me, started: true, leg: c.legs.length }) }, stop = (i: number): Pt & { name: string } => (i < c.legs.length ? c.marks[c.legs[i]] : home);
  const start: Pt = { x: b.x, z: b.z }; let path: Pt[] = [start], corners = new Set<Pt>();
  const beat = (p: Pt, q: Pt, t: number) => { const w = boards(p, q, s, wind, t, axis, room); for (const o of w) corners.add(o); return w; };
  const tackAt = (p: Pt, q: Pt) => Math.sign(wrap(wind - vecBearing(q.x - p.x, q.z - p.z))) || 1;
  /** Sail from the end of the path over the line. A way that would pass outside its ends or close to them goes to a point first from where one straight board leads through. */
  const across = (over: number, t: number) => {
    const p = path[path.length - 1], q = crossing(c, s, at ?? p, over), way = [p, ...beat(p, q, t), q], [lo, hi] = gap(c, s);
    const meets = way.some((o, i) => { if (!i) return false; const a = race.line(way[i - 1].x, way[i - 1].z), b = race.line(o.x, o.z); if (a.up * b.up > 0) return false; const f = a.f + (b.f - a.f) * (a.up / (a.up - b.up || 1)); return f > lo * 0.9 && f < 1 - (1 - hi) * 0.9; });
    if (meets) { path.push(...way.slice(1)); return; }
    const x = crossing(c, s, at ?? p, 0), up = over > 0, beam = axis !== c.windFrom, a = (s.engine ? 0 : beam ? 90 : up ? s.upTwa + 4 : s.flight ? s.downTwa - 4 : 180) * DEG; let best: Pt[] = [], least = Infinity;
    for (const k of [1, -1]) {
      // Where the line lies along the wind, as for ships, only one tack leads over it the right way.
      const [dx, dz] = bearingVec(s.engine ? (up ? axis : axis + Math.PI) : wind - k * a); if (beam && (dx * c.ux + dz * c.uz) * over < 0) continue;
      const n = Math.max(0.3, Math.abs(dx * c.ux + dz * c.uz)), w = { x: x.x - dx * low / n, z: x.z - dz * low / n }, side = race.line(w.x, w.z).f, len = Math.hypot(w.x - p.x, w.z - p.z) + low / n + (side < -0.5 || side > 1.5 ? low : 0);
      if (len < least) { least = len; best = [w, { x: x.x + dx * Math.abs(over) / n, z: x.z + dz * Math.abs(over) / n }]; }
    }
    path.push(...beat(p, best[0], t), ...best);
  };
  /** Sail from the end of the path to mark `i`, round it and point at the one after. */
  const leg = (i: number, t: number) => {
    const m = c.marks[c.legs[i]], p = path[path.length - 1];
    if (i >= c.legs.length) { const above = race.line(p.x, p.z).up > 0; across(above ? -s.hull.loa : s.hull.loa, t); return; }
    const n = stop(i + 1), exit = boards(m, n, s, wind, -t, axis, room)[0] ?? n;
    // Where the turn begins depends on the last board, and the boards on where the turn begins.
    let way: Pt[] = [], arc: Pt[] = []; for (let k = 0; k < 3; k++) { arc = around(way[way.length - 1] ?? p, m, exit, r, turn); way = boards(p, arc[0], s, wind, t, axis, room, r * 2.5); }
    arc = around(way[way.length - 1] ?? p, m, exit, r, turn);
    for (const o of way) corners.add(o); path.push(...way, ...arc);
  };
  let bend: number, mark: Guide['mark'], next: Guide['next'], leave: Guide['leave'], then: Guide['then'];
  if (!me.started) {
    const [hx, hz] = bearingVec(b.heading), up = race.line(b.x + hx * s.hull.loa * 0.5, b.z + hz * s.hull.loa * 0.5).up;
    // The bow is over the line without a start: first back below it.
    if (up > 0) { const q = crossing(c, s, start, -low); path.push(...beat(start, q, tack), q); }
    const p = path[path.length - 1]; across(s.hull.loa, path.length > 1 ? tackAt(p, crossing(c, s, p, s.hull.loa)) : tack);
    bend = path.length - 1; mark = { ...race.target(me) }; next = stop(0); leave = null; then = side;
    { const n = path.length, o = path[n - 2]; leg(0, tackAt(o, path[n - 1])); }
  } else {
    const i = Math.min(me.leg, c.legs.length), was = i ? c.marks[c.legs[i - 1]] : null;
    // Still beside the last mark: finish the turn around it instead of cutting across.
    if (was && Math.hypot(b.x - was.x, b.z - was.z) < 3 * r) {
      const to = stop(i), q = boards(was, to, s, wind, tack, axis, room)[0] ?? to, L = Math.hypot(q.x - b.x, q.z - b.z), f = clamp(((was.x - b.x) * (q.x - b.x) + (was.z - b.z) * (q.z - b.z)) / (L * L), 0, 1);
      if (f > 0 && Math.hypot(b.x + (q.x - b.x) * f - was.x, b.z + (q.z - b.z) * f - was.z) < 0.8 * r) path.push(...around(start, was, q, r, turn, false));
    }
    leg(i, tack); bend = path.length - 1; mark = stop(i); next = i < c.legs.length ? stop(i + 1) : null; leave = next && side; then = i + 1 < c.legs.length ? side : null;
    if (next) { const p = path[path.length - 1], q = i + 1 < c.legs.length ? next : crossing(c, s, p, 0); path.push(...beat(p, q, tackAt(p, q)), q); }
  }
  const end = path[bend], w = berth(s); path = dodge(path, [{ ...c.pin, r: 4 + w }, { ...c.boat, r: 7 + w }, ...c.marks.map((m) => ({ ...m, r: Math.min(r * 0.8, 3 + w) }))]); bend = path.indexOf(end);
  // Points on a curve come too quickly to steer by one at a time.
  const ahead = Math.max(s.hull.loa * 1.5, 8), aim = path.find((o, k) => k > 0 && (corners.has(o) || Math.hypot(o.x - b.x, o.z - b.z) > ahead)) ?? path[path.length - 1], dist = Math.hypot(aim.x - b.x, aim.z - b.z);
  const rel = wrap(wind - vecBearing(aim.x - b.x, aim.z - b.z)), up = Math.abs(rel) < Math.PI / 2, kind = up ? 'tack' : 'gybe', now = !s.engine && Math.abs(rel) < (s.upTwa + 5) * DEG && rel * tack < 0 || !!s.flight && Math.abs(rel) > (s.downTwa - 5) * DEG && rel * tack < 0;
  const turns = path.slice(1, bend).flatMap((o, i) => (corners.has(o) ? [{ ...o, kind: Math.abs(wrap(wind - vecBearing(o.x - path[i].x, o.z - path[i].z))) < Math.PI / 2 ? 'tack' as const : 'gybe' as const }] : []));
  return { corners: turns, path, bend, aim, dist, mark, next, leave, then, turn: now || corners.has(aim) ? kind : null, now };
}

const metric = (d: number) => (d < 1000 ? `${Math.round(d / 10) * 10} m` : t('{n} nautical miles', { n: fixed(d / 1852, 1) }));
/** The way ahead in words. */
export function describe(g: Guide, from: Pt, owes = false, far = metric): string {
  const turns = g.corners.length, tack = g.now ? g.turn === 'tack' : turns > 0 && g.corners[0].kind === 'tack';
  return [owes && t('You owe a penalty: make one full circle first.'), t('Next is the {mark}, {dist} away.', { mark: low(t(g.mark.name)), dist: far(Math.hypot(g.mark.x - from.x, g.mark.z - from.z)) }),
    g.leave && (g.leave === 'port' ? t('Leave it to port.') : t('Leave it to starboard.')), g.now ? (tack ? t('Tack now.') : t('Gybe now.')) : turns > 0 && (tack ? t('Tack in {dist}.', { dist: far(g.dist) }) : t('Gybe in {dist}.', { dist: far(g.dist) })),
    g.next && t('Then the {mark}.', { mark: low(t(g.next.name)) })].filter(Boolean).join(' ');
}
