import { txt } from '../ui/lang.ts';
/** Who may use which channel. The host keeps the only copy that counts, so two people never talk over each other. */

/** Marine channels used from ship to ship. */
export const CHANNELS = [6, 8, 72, 77];
export const HOME = 72;
/** Longest single transmission, ms: a jammed key must not block the channel. */
export const MAX_TALK = 60000;
/** Calls for those who cannot or do not want to speak. They travel as an index into this list. */
export const CALLS = [txt('Starboard!'), txt('Room at the mark!'), txt('Protest!'), txt('Good race!'), txt('Follow me'), txt('I need help')];
/** A station and the channel it is transmitting on. */
export type OnAir = [id: string, ch: number];

/** 0 is a radio that is switched off. */
export const cleanChannel = (v: unknown) => (CHANNELS.includes(v as number) ? (v as number) : 0);
export const cleanCall = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < CALLS.length ? (v as number) : -1);
export function cleanAir(v: unknown, known: (id: string) => boolean): OnAir[] {
  const out: OnAir[] = []; if (!Array.isArray(v)) return out;
  for (const a of v.slice(0, 8)) if (Array.isArray(a) && typeof a[0] === 'string' && known(a[0]) && cleanChannel(a[1]) && !out.some((o) => o[0] === a[0] || o[1] === a[1])) out.push([a[0], a[1]]);
  return out;
}

export class Air {
  private readonly on = new Map<string, { ch: number; t: number }>();
  /** First come, first served. Returns whether anything changed. */
  key(id: string, on: boolean, ch: number, now: number) {
    if (!on) return this.on.delete(id);
    if (!cleanChannel(ch) || this.on.has(id)) return false;
    for (const a of this.on.values()) if (a.ch === ch) return false;
    this.on.set(id, { ch, t: now }); return true;
  }
  expire(now: number) { let cut = false; for (const [id, a] of this.on) if (now - a.t > MAX_TALK) { this.on.delete(id); cut = true; } return cut; }
  get list(): OnAir[] { return [...this.on].map(([id, a]) => [id, a.ch]); }
}

/** Allows short bursts, then only so many a second. */
export class Bucket {
  private readonly rate: number; private readonly burst: number; private readonly left = new Map<string, { n: number; t: number }>();
  constructor(rate: number, burst: number) { this.rate = rate; this.burst = burst; }
  take(id: string, now: number) {
    const b = this.left.get(id) ?? { n: this.burst, t: now }; b.n = Math.min(this.burst, b.n + ((now - b.t) / 1000) * this.rate); b.t = now; this.left.set(id, b);
    if (b.n < 1) return false; b.n--; return true;
  }
}
