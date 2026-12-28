import type { Drop } from '../sim/parcels.ts';
import { ATS, CARGO, FATES, WORDS, type Call, type Courier, type Log, type Parcel } from '../sim/run.ts';
import { levelOf } from '../sim/coastguard.ts';
import { HALF_X, HALF_Z } from '../sim/world.ts';

/** What a player wants done. The number tells a repeated wish from a new one. */
export interface Ask { n: number; a: 'start' | 'drop' | 'toss' | 'dark' | 'light' | 'end'; /** The package meant. */ p?: number; d?: Drop }
/** The state of the run, the host's answer to everything: null when there is none. `done`: number of the last wish carried out, for each member. */
export interface News { log: Log | null; done: Record<string, number>; /** Pose of the computer's boat, as boats report it. */ r?: number[] }

const WISHES: Ask['a'][] = ['start', 'drop', 'toss', 'dark', 'light', 'end'];
const num = (v: unknown, a: number, b: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b ? v : null), name = (v: unknown) => (typeof v === 'string' ? v.slice(0, 64) : ''), obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : null);
function point(v: unknown) { const o = obj(v), x = num(o?.x, -HALF_X, HALF_X), z = num(o?.z, -HALF_Z, HALF_Z); return x === null || z === null ? null : { x, z }; }
export function cleanDrop(v: unknown): Drop | null {
  const o = obj(v); if (!o) return null; const d = {} as Drop, lim: [keyof Drop, number, number][] = [['t', 0, 1e7], ['x', -HALF_X, HALF_X], ['y', -1, 2000], ['z', -HALF_Z, HALF_Z], ['vx', -110, 110], ['vy', -110, 110], ['vz', -110, 110], ['wx', -45, 45], ['wz', -45, 45]];
  for (const [k, a, b] of lim) { const n = num(o[k], a, b); if (n === null) return null; d[k] = n; } return d;
}
export function cleanAsk(v: unknown): Ask | null {
  const o = obj(v), n = num(o?.n, 1, 1e9); if (!o || n === null || !WISHES.includes(o.a as Ask['a'])) return null; const a: Ask = { n: Math.floor(n), a: o.a as Ask['a'] }, p = num(o.p, 0, 20); if (p !== null) a.p = Math.floor(p);
  if (a.a === 'drop') { const d = cleanDrop(o.d); if (!d) return null; a.d = d; } return a;
}
/** Nothing from another device is taken at its word: whatever does not look like a run is no run. */
export function cleanNews(v: unknown): News | null {
  const o = obj(v); if (!o) return null; const done: Record<string, number> = {}; for (const [k, q] of Object.entries(obj(o.done) ?? {}).slice(0, 12)) { const n = num(q, 0, 1e9); if (n !== null) done[k.slice(0, 64)] = n; }
  if (o.log === null) return { log: null, done }; const l = obj(o.log); if (!l) return null;
  const n = num(l.n, 1, 1e9), t0 = num(l.t0, 0, 1e7), mark = point(l.mark), cove = point(l.cove), pot = num(l.pot, 0, 3000); if (n === null || t0 === null || !mark || !cove || pot === null || !Array.isArray(l.parcels) || !Array.isArray(l.patrols)) return null;
  const parcels: Parcel[] = []; for (const q of l.parcels.slice(0, 6)) {
    const p = obj(q), id = num(p?.id, 0, 20), kind = num(p?.kind, 0, CARGO.length - 1), high = num(p?.high, -1, 2000); if (!p || id === null || kind === null || high === null || !ATS.includes(p.at as Parcel['at']) || !FATES.includes(p.fate as Parcel['fate'])) return null;
    const drop = p.drop === null ? null : cleanDrop(p.drop); if (p.at === 'free' && !drop) return null; parcels.push({ id, kind: Math.floor(kind), at: p.at as Parcel['at'], by: name(p.by), drop, off: num(p.off, 0, 1e5), high, fate: p.fate as Parcel['fate'] });
  }
  const patrols: number[][] = []; for (const q of l.patrols.slice(0, 4)) { if (!Array.isArray(q) || q.length !== 6 || !q.every((k) => Number.isFinite(k)) || Math.abs(q[0]) > HALF_X * 1.2 || Math.abs(q[1]) > HALF_Z * 1.2 || Math.abs(q[3]) > 25) return null; patrols.push([q[0], q[1], q[2], q[3], Math.floor(q[4]), Math.min(1, Math.max(0, q[5]))]); }
  const c = obj(l.courier), at = point(c), ct = num(c?.t, 0, 1e7), ch = num(c?.h, -10, 10), courier: Courier | null = c && at && ct !== null && ch !== null ? { t: ct, ...at, h: ch } : null;
  const calls: Call[] = []; if (Array.isArray(l.calls)) for (const q of l.calls.slice(-6)) { const w = obj(q), m = num(w?.n, 1, 1e6), b = num(w?.patrol, 0, 9); if (w && m !== null && b !== null && WORDS.includes(w.word as Call['word'])) calls.push({ n: m, word: w.word as Call['word'], patrol: b, who: name(w.who) }); }
  const map = (v: unknown, top: number) => { const r: Record<string, number> = {}; for (const [k, q] of Object.entries(obj(v) ?? {}).slice(0, 12)) { const n = num(q, 0, top); if (n !== null) r[k.slice(0, 64)] = n; } return r; };
  const r = Array.isArray(o.r) && o.r.length <= 40 && o.r.every((k) => Number.isFinite(k)) ? (o.r as number[]) : undefined;
  return { log: { n, t0, mark, cove, parcels, patrols, courier, eyes: map(l.eyes, 1), calls, pot, fines: map(l.fines, 2000), dark: Array.isArray(l.dark) ? l.dark.slice(0, 8).map(name) : [], over: l.over === true, level: levelOf(l.level) }, done, ...(r ? { r } : {}) };
}
