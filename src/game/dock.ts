import { WHEELS } from '../sim/boats.ts';
import type { BoatSim } from '../sim/boat.ts';
import { fixed, t as tr } from '../ui/lang.ts';
import { anchorage, roads } from '../sim/barque.ts';
import { SOFT, Tie, halfOf, lie, reach, fend } from '../sim/mooring.ts';
import { ANCHORED, berthOf, ports, suits, type Berth, type Port } from '../sim/ports.ts';
import type { Env } from '../sim/weather.ts';
import { berth } from '../sim/world.ts';

/** Reported when a boat is not made fast but has her sails down; berth numbers and the anchor come from ports.ts. */
export const BARE = ANCHORED + 1;
/** What a helmsman can ask for: make fast, let go, sails up or down. */
export const MOOR = 1, CAST = 2, SAILS = 3;
export type Order = typeof MOOR | typeof CAST | typeof SAILS;
export interface DockHost { readonly boats: BoatSim[]; readonly player: BoatSim; readonly env: Env; toast(s: string, k?: string): void; knock(hard: number): void; cut(): void; local(b: BoatSim): boolean; /** May another boat keep the berth this one has been in for `ago` seconds? */ stays?(b: BoatSim, ago: number): boolean }

/** Making fast, lying alongside and casting off, for the player's boat and as seen on the others. */
export class Dock {
  readonly ties = new Map<string, Tie>(); /** Harbour the boat is near, its free berths she fits, and the one a line would reach now. */ near: Port | null = null; free: Berth[] = []; offer = -1; /** A berth she is about to lie at, for the fenders. */ close: Berth | null = null;
  /** What is still to do before a line can go ashore. */ hint: '' | 'fast' | 'angle' = '';
  private readonly host: DockHost; private readonly seen = new Map<string, number>(); private clock = 0; private hit = -9; private since = 0; private readonly off = { x: 0, z: 0, s: 0 };
  constructor(host: DockHost) { this.host = host; }
  get tie() { return this.ties.get(this.host.player.id) ?? null; }
  /** Name of the harbour the player lies in. */
  get harbour() { return this.tie ? this.tie.berth?.harbour ?? this.near?.harbour.name ?? '' : ''; }
  /** For the network: berth, anchor or bare poles, nothing under sail. */
  get code() { return this.tie?.id ?? (this.host.player.stow ? BARE : undefined); }

  /** 60 times a second, before the boats move. */
  update(dt: number) {
    const { boats, player } = this.host; if ((this.clock -= dt) <= 0) { this.clock = 0.2; this.look(); }
    for (const b of boats) {
      const mine = this.host.local(b), t = this.ties.get(b.id); if (t) t.haul(dt); else this.follow(b); if (!mine || b.engine?.airborne) continue;
      const v = fend(b, dt); if (b === player && v > SOFT && this.host.env.t - this.hit > 2.5) { this.hit = this.host.env.t; this.host.knock(v); this.host.toast(tr('You hit the quay at {speed} kn. Come in slower.', { speed: fixed((v * 1.944), 1) }), 'bad'); } t?.pull(b, dt);
    }
    // The crew push her off as the lines come in.
    const o = this.off; if (o.s > 0) { o.s -= dt; const f = player.mass * 0.32; if (player.vx * o.x + player.vz * o.z < 0.55) player.nudge(o.x * f, o.z * f, 0, 0, dt); }
  }
  /** Which harbour is near, and what is free there. */
  private look() {
    const p = this.host.player; let best = 360; this.near = this.close = null; this.offer = -1; this.hint = ''; this.free = []; if (p.engine?.airborne || WHEELS(p.spec.id)) return;
    for (const q of ports()) { const at = p.spec.square ? roads(q.harbour) : q.harbour; let d = Math.hypot(at.x - p.x, at.z - p.z); for (const b of q.berths) d = Math.min(d, Math.hypot(b.x - p.x, b.z - p.z)); if (d < best) { best = d; this.near = q; } }
    this.free = this.near ? this.near.berths.filter((b) => suits(b, p.spec, p.draft) && !this.taken(b)) : []; if (this.tie || !this.near) return;
    const v = Math.hypot(p.vx, p.vz);
    if (p.spec.square) { if (best < 260 && v < 1.6) this.offer = ANCHORED; else if (best < 260) this.hint = 'fast'; return; }
    let close = 1e9; for (const b of this.free) { const r = reach(b, p), d = Math.hypot(b.x - p.x, b.z - p.z); if (b.kind === 'quay' && v < 2.5 && d < b.len / 2 + 7 && d < close) this.close = b; if (r === 'far' || d > close) continue; close = d; this.offer = r ? -1 : b.id; this.hint = r; }
  }
  /** Is somebody else in this berth? */
  taken(b: Berth): boolean {
    for (const o of this.host.boats) { if (o === this.host.player) continue; if (this.ties.get(o.id)?.id === b.id || this.seen.get(o.id) === b.id) return true; const dx = o.x - b.x, dz = o.z - b.z; if (o.engine?.airborne) continue; if (b.kind === 'quay' && this.host.player.spec.hull.chined === 'floats' && Math.hypot(dx, dz) < b.len / 2 + 9 + o.spec.hull.loa / 2 && Math.hypot(o.vx, o.vz) < 1) return true; if (b.kind === 'buoy') { if (Math.hypot(dx, dz) < 24 + o.spec.hull.loa / 2) return true; continue; } const out = dx * b.nx + dz * b.nz, L = o.spec.hull.loa / 2; if (out > 0 && out < halfOf(o.spec) + 2.5 && Math.abs(dx * Math.sin(b.h) - dz * Math.cos(b.h)) < b.len / 2 + L * 0.6 && Math.hypot(o.vx, o.vz) < 1) return true; }
    return false;
  }

  /** Does what the helmsman ordered; the same on every device that works this boat. */
  order(o: Order) { if (o === CAST) this.cast(); else if (o === SAILS) { const p = this.host.player; if (!this.tie && !p.engine) p.stow = !p.stow; } else if (!this.tie) { if (this.offer >= 0) this.make(this.offer); else this.easy(); } }
  /** Lines ashore from where she lies. */
  private make(id: number, quiet = false) {
    const p = this.host.player, t = Tie.at(p, id); if (!t) return; this.ties.set(p.id, t); this.since = performance.now(); p.stow = !p.engine; p.c.motor = 0; this.off.s = 0;
    if (!quiet) this.host.toast(id === ANCHORED ? tr('Anchor down') : t.berth?.kind === 'buoy' ? tr('Fast to the buoy') : tr('Made fast at {harbour}', { harbour: t.berth!.harbour }), 'good');
  }
  /** Straight to a free berth: the nearest one, or at anchor off the harbour when there is none for this boat. */
  easy(id = -1, quiet = false) {
    const p = this.host.player, port = this.near ?? ports()[0]; let q = id >= 0 ? berthOf(id) : null; if (q && (!suits(q, p.spec, p.draft) || this.taken(q))) q = null;
    if (!q) { let best = 1e9; for (const b of port.berths) { if (!suits(b, p.spec, p.draft) || this.taken(b)) continue; const d = Math.hypot(b.x - p.x, b.z - p.z); if (d < best) { best = d; q = b; } } }
    this.settle(q, port); this.make(q?.id ?? ANCHORED, quiet); this.host.cut();
  }
  /** Put her there, sails already down. */
  private settle(q: Berth | null, port: Port) {
    const p = this.host.player, env = this.host.env; let x: number, z: number, h: number;
    if (q?.kind === 'quay') { p.heading = Math.cos(p.heading - q.h) >= 0 ? q.h : q.h + Math.PI; ({ x, z, h } = lie(q, p)); }
    else { const a = q ?? (p.spec.square ? anchorage(port.harbour, 0) : berth(port.harbour, 0, p.draft)); env.wind(a.x, a.z, p.wind); const back = q ? p.spec.hull.loa * 0.85 : 0; h = p.wind.from; x = a.x - Math.sin(h) * back; z = a.z + Math.cos(h) * back; }
    p.place(x, z, h); env.wind(x, z, p.wind); p.y += env.waves.height(x, z, env.map.shelterAt(x, z), 1); if (!p.engine) { p.stow = true; p.furl = 1; } p.c.motor = 0;
  }
  private cast() {
    const p = this.host.player, t = this.tie; if (!t) return; this.ties.delete(p.id); p.stow = false; const b = t.berth; if (b?.kind === 'quay') Object.assign(this.off, { x: b.nx, z: b.nz, s: 2.5 });
    this.host.toast(b?.kind === 'quay' ? tr('Lines are in') : b ? tr('Off the buoy') : tr('Anchor is up')); this.clock = 0;
  }

  /** What the network says about a boat. Two in one berth: the one whose name sorts first stays, unless the host of the dock has another rule. */
  heard(b: BoatSim, m: number | undefined) {
    if (this.seen.get(b.id) === m) return; if (m === undefined) this.seen.delete(b.id); else this.seen.set(b.id, m);
    b.stow = m !== undefined && !b.engine; const t = this.ties.get(b.id); if (t && t.id !== m) this.ties.delete(b.id);
    if (b !== this.host.player && this.tie && this.tie.id === m && m < ANCHORED && (this.host.stays?.(b, (performance.now() - this.since) / 1000) ?? b.id < this.host.player.id)) { this.ties.delete(this.host.player.id); this.easy(); }
  }
  /** Lines of a boat steered elsewhere, once she lies where they reach. */
  private follow(b: BoatSim) { const m = this.seen.get(b.id); if (m === undefined || m > ANCHORED) return; const q = berthOf(m); if (m < ANCHORED && (!q || Math.hypot(q.x - b.x, q.z - b.z) > q.len / 2 + b.spec.hull.loa + 12)) return; const t = Tie.at(b, m); if (t) this.ties.set(b.id, t); }
  drop(id: string) { this.ties.delete(id); this.seen.delete(id); }
}
