import type { Broker } from '../net/broker.ts';
import { OpenWater, commonSea, dayOf, newId, type Seen } from '../net/openwater.ts';
import { BoatSim } from '../sim/boat.ts';
import { FLIES, noUpgrades } from '../sim/boats.ts';
import { ANCHORED, berthOf } from '../sim/ports.ts';
import { clamp, wrap } from '../sim/math.ts';
import type { EnvConfig } from '../sim/weather.ts';
import { HALF_X, HALF_Z, setRegion, type RegionId } from '../sim/world.ts';
import { BARE } from './dock.ts';
import type { Profile } from './profile.ts';
import type { Session } from './session.ts';

/** Who this is to others, until the page is closed, and whom the player does not want to see. */
const ME = newId(), hidden = new Set<string>();
/** A berth counts only for a boat that lies in it, so that nobody can keep one from afar; else she just has her sails down. */
export function lying(q: { s: number[] | null; m?: number }): number | undefined { if (q.m === undefined || !q.s || q.m >= ANCHORED) return q.m; const b = berthOf(q.m); return b && Math.hypot(b.x - q.s[0], b.z - q.s[2]) < b.len / 2 + 25 && Math.hypot(q.s[7], q.s[9]) < 1.5 ? q.m : BARE; }
/** Metres within which a real player becomes a boat on the water, and beyond which only a mark on the chart is left. */
const NEAR = 1800, FAR = 2200;

export function openSea(broker: Broker, region: RegionId, p: Profile): { open: OpenWater; env: EnvConfig } {
  setRegion(region); const day = dayOf(Date.now());
  return { env: commonSea(region, day), open: new OpenWater({ broker, region, day, half: [HALF_X, HALF_Z], me: { id: ME, name: p.name || 'Sailor', boat: p.boat, color: p.color } }) };
}

/** Real players in the session: keeps the common clock, tells the others where this boat is and shows theirs. */
export class Meet {
  readonly net: OpenWater; private readonly s: Session; private readonly cap: number; private clock = 0; private build = 0; private away = 0; private left = 0; private last = 0;
  constructor(s: Session, net: OpenWater) {
    this.s = s; this.net = net; this.cap = s.view.high ? 7 : 4; net.start(400);
    document.addEventListener('visibilitychange', this.seen); addEventListener('pagehide', this.quit); addEventListener('online', this.wired);
  }
  dispose() { document.removeEventListener('visibilitychange', this.seen); removeEventListener('pagehide', this.quit); removeEventListener('online', this.wired); clearTimeout(this.away); this.net.stop(); for (const b of this.s.boats.slice()) if (this.s.remote.has(b.id)) this.drop(b.id); }
  /** A hidden tab says goodbye after a while: a phone in a pocket is no host. */
  private readonly seen = () => { clearTimeout(this.away); if (document.hidden) { this.left = Date.now(); this.away = window.setTimeout(this.quit, 15000); } else if (this.net.state === 'off') this.net.start(300 + Math.random() * 1200); else if (Date.now() - this.left > 3000) this.net.rewire(); };
  private readonly wired = () => this.net.rewire();
  private readonly quit = () => this.net.stop();

  /** Everybody real who has been heard of, the hidden ones apart. */
  get players(): Seen[] { return [...this.net.seen.values()].filter((q) => !hidden.has(q.id)); }
  get everyone(): (Seen & { hidden: boolean })[] { return [...this.net.seen.values()].map((q) => ({ ...q, hidden: hidden.has(q.id) })); }
  hide(id: string, on = true) { if (on) { hidden.add(id); this.drop(id); } else hidden.delete(id); }
  /** Name of a real player's boat on the water; undefined for the player and for computer boats. */
  name(id: string) { return this.net.seen.get(id)?.name; }

  /** Move the game to another moment without throwing the boats off the waves. */
  leap(t: number) {
    const e = this.s.env, own = this.s.boats.filter((b) => !this.s.remote.has(b.id)), y = (b: BoatSim) => e.waves.height(b.x, b.z, e.map.shelterAt(b.x, b.z), 1), was = own.map(y);
    e.setTime(Math.max(0, t)); own.forEach((b, i) => { b.y += y(b) - was[i]; });
  }
  frame(dt: number) {
    this.build -= dt; if ((this.clock -= dt) > 0) return; this.clock = 0.05; const s = this.s, p = s.player, now = performance.now();
    // A pilot who reads the chart would leave the plane hanging in the sky: she is only on the chart then.
    const hung = (q: Seen) => FLIES(q.boat) && !!q.s && q.s[1] > 12 && Math.hypot(q.s[7], q.s[9]) < 0.5;
    if (this.net.company || now - this.last > 1000) { // A boat whose player reads the chart lies still.
      this.last = now; const q = p.pack(); if (s.paused) q.fill(0, 7, 13); this.net.tell(q, s.paused ? this.net.time : s.env.t, s.dock?.code);
    }
    for (const [id] of s.remote) { const q = this.net.seen.get(id); if (!q || hidden.has(id) || !q.s || hung(q) || Math.hypot(q.s[0] - p.x, q.s[2] - p.z) > FAR || s.boats.find((b) => b.id === id)?.spec.id !== q.boat) this.drop(id); }
    let next: Seen | null = null, best = NEAR;
    for (const q of this.net.seen.values()) {
      if (!q.s || hidden.has(q.id) || hung(q)) continue; const r = s.remote.get(q.id); if (r) { r.s = q.s; r.t = q.t; r.m = lying(q); continue; }
      const d = Math.hypot(q.s[0] - p.x, q.s[2] - p.z); if (d < best) { best = d; next = q; }
    }
    // Building a boat costs a frame, so they come one at a time.
    if (next && this.build <= 0 && s.remote.size < this.cap) { this.build = 1.5; this.add(next); }
  }
  private add(q: Seen) {
    const s = this.s, b = new BoatSim(q.id, q.boat), P = q.s!; this.thin();
    s.env.wind(P[0], P[2], b.wind); b.place(P[0], P[2], 0, 1); s.remote.set(q.id, { s: P, t: q.t, m: lying(q) }); s.enter(b, noUpgrades(), q.color, q.name, 0); b.mirror(P, clamp(s.env.t - q.t, 0, 1), 1 / 60, s.env);
  }
  /** Real company takes the place of computer boats, those furthest off first, so that the picture stays as quick as before. */
  private thin() {
    const s = this.s, p = s.player; if (s.remote.size < 2) return; let far = 500, id = '';
    for (const c of s.cruisers) { const d = Math.hypot(c.b.x - p.x, c.b.z - p.z); if (d > far) { far = d; id = c.b.id; } }
    if (id) { s.cruisers.splice(s.cruisers.findIndex((c) => c.b.id === id), 1); s.drop(id); s.names.delete(id); }
  }
  private drop(id: string) { if (!this.s.remote.has(id)) return; this.s.drop(id); this.s.names.delete(id); }

  /** Hulls of strangers pass through each other. Only this boat is eased aside, gently, and never towards the shore: nobody can ram anybody. */
  fend(dt: number) {
    const s = this.s, p = s.player; if (s.dock?.tie) return; for (const b of s.boats) {
      if (!s.remote.has(b.id)) continue; const L = (p.spec.hull.loa + b.spec.hull.loa) * 0.5, dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz); if (d > L) continue;
      // Sideways from the other hull, the side this boat is on already.
      const side = dx * -b.R[6] + dz * b.R[0] >= 0 ? 1 : -1, nx = -b.R[6] * side, nz = b.R[0] * side, off = Math.abs(dx * nx + dz * nz), wide = (p.spec.hull.beam + b.spec.hull.beam) * 0.6 + p.spec.hull.loa * 0.3 * Math.abs(Math.sin(wrap(p.heading - b.heading)));
      if (off > wide || s.env.map.heightAt(p.x + nx * 8, p.z + nz * 8) > -p.draft - 1) continue; const v = Math.min(0.8, (wide - off) * 0.6) * dt; p.x += nx * v; p.z += nz * v;
    }
  }
}
