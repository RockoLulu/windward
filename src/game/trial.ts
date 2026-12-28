import type { BoatSim } from '../sim/boat.ts';
import type { Aircraft } from '../sim/wings.ts';
import { TIGHT, TOP, LOW, STRIPS, Timekeeper, gate, pylons, type Fault, type News } from '../sim/trial.ts';
import type { RegionId } from '../sim/world.ts';
import { t as tr, txt } from '../ui/lang.ts';
import { enter, tuned, type Best, type Shared } from './speeds.ts';
import type { Profile } from './profile.ts';
import type { Upgrades } from '../sim/boats.ts';

export const FAULTS: Record<Fault, string> = {
  high: txt('Does not count: higher than the pylons'), late: txt('Does not count: not low for half a minute before the gate'), dive: txt('Does not count: you came down more than 30 m, and that is a dive'),
  wide: txt('Does not count: not out through the far gate'), back: txt('Does not count: you turned round'), wet: txt('Does not count: you touched the water'),
};
export interface TrialHost { readonly player: BoatSim; readonly region: RegionId; readonly profile: Profile; readonly up: Upgrades; waypoint: { x: number; z: number } | null; /** Hearing of a result: a room, if there is one. */ boast(q: Omit<Shared, 'id'>): void; toast(s: string, k?: 'info' | 'good' | 'bad'): void; save(): void; mine(): boolean; speed(v: number): string }

/** The speed course as the player meets it: there only once it is switched on. */
export class Trial {
  readonly strip; readonly keeper: Timekeeper; readonly posts; on = false; private readonly s: TrialHost; private mark: { x: number; z: number } | null = null;
  /** The pass last flown and the mean, for the display. */
  shown: { v: number; mean: boolean; at: number } | null = null; private t = 0;
  constructor(s: TrialHost) { this.s = s; this.strip = STRIPS[s.region]; this.keeper = new Timekeeper(this.strip); this.posts = pylons(this.strip); }
  switch(on: boolean) { this.on = on; this.keeper.forget(); this.shown = null; if (on) { const b = this.s.player, [p, q] = [gate(this.strip, -1), gate(this.strip, 1)]; this.lead(Math.hypot(p.x - b.x, p.z - b.z) < Math.hypot(q.x - b.x, q.z - b.z) ? p : q); } else if (this.mark && this.s.waypoint === this.mark) this.s.waypoint = null; }
  /** Is there too little room here for what the player flies? */
  get tight() { return TIGHT.includes(this.s.region) && this.s.player.spec.id === 'racer'; }
  /** Is this point a gate, and not the player's own? */
  leads(p: { x: number; z: number }) { return p === this.mark; }
  /** Points the way to a gate, unless the player has marked something else meanwhile. */
  private lead(p: { x: number; z: number }) { if (!this.s.waypoint || this.s.waypoint === this.mark) this.s.waypoint = p; this.mark = p; }
  /** Has she flown into a pylon? */
  hit(b: BoatSim) { return this.on && b.y < TOP + 2 && this.posts.some((p) => Math.abs(b.x - p.x) < 12 && Math.abs(b.z - p.z) < 12 && (b.engine as Aircraft).feel.some(([x, y, z]) => Math.hypot(b.x + b.R[0] * x + b.R[1] * y + b.R[2] * z - p.x, b.z + b.R[6] * x + b.R[7] * y + b.R[8] * z - p.z) < 2.2)); }
  /** With every step of her flight, `dt` seconds after the last. */
  fixed(dt: number) {
    if (!this.on || !this.s.mine()) return; const b = this.s.player, E = b.engine as Aircraft; this.t += dt; if (this.hit(b)) E.crash('mast'); if (E.mishap) { this.keeper.forget(); return; }
    for (const q of this.keeper.update(dt, b.x, b.z, Math.max(0, b.y - b.cg0y), E.airborne)) this.tell(q);
  }
  private tell(q: News) {
    const { s } = this, v = 'v' in q ? s.speed(q.v) : '';
    if (q.k === 'in') { this.shown = null; this.lead(gate(this.strip, q.dir)); } else if (q.k === 'void') s.toast(tr(FAULTS[q.why]), 'bad');
    else if (q.k === 'out') { this.shown = { v: q.v, mean: false, at: this.t }; if (!this.keeper.paired) s.toast(tr('{speed} this way. Now back through the same gate', { speed: v }), 'good'); }
    else {
      this.shown = { v: q.v, mean: true, at: this.t }; const id = s.player.spec.id, up = tuned(s.up), n = enter(s.profile.speeds, id, { v: q.v, a: q.a, b: q.b, t: Date.now(), r: s.region, up } satisfies Best); s.save();
      s.toast(n === 0 ? tr('Mean of both ways {speed}: your best', { speed: v }) : tr('Mean of both ways: {speed}', { speed: v }), 'good'); s.boast({ boat: id, v: q.v, a: q.a, b: q.b, up });
    }
  }
  /** What to say while she flies it: seconds low, the gate ahead, the pass. */
  get status(): { gate?: number; calm?: number; high?: boolean; d?: number; v?: number; done?: { v: number; mean: boolean } } | null {
    if (!this.on) return null; const K = this.keeper, b = this.s.player, y = Math.max(0, b.y - b.cg0y); if (K.so && K.so.t > 0.5) return { d: K.so.d, v: K.so.d / K.so.t, high: y > TOP - 12 };
    if (this.shown && this.t - this.shown.at < 12) return { done: this.shown }; const a = K.ahead; return { gate: a?.d, calm: Math.min(LOW, K.calm), high: y > TOP };
  }
}
