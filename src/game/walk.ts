import type { BoatSim } from '../sim/boat.ts';
import { clamp, wrap } from '../sim/math.ts';
import { deckOf, headroom, headsail, passable, route, type Deck } from './deck.ts';

/** Walking pace on a moving deck, m/s. */
export const PACE = 1.35;

/** One person's feet: where they are on deck, which way they face, and how they get to a place somebody pointed at. */
export class Walker {
  x: number; z: number; yaw = 0; /** Speed over the deck. */ v = 0;
  /** Points still ahead, and what to do on arrival. */
  private way: [number, number][] = []; private goal: [x: number, z: number, face: number] | null = null; private stuck = 0;
  readonly deck: Deck; private readonly b: BoatSim;
  constructor(b: BoatSim, x: number, z: number) { this.b = b; this.deck = deckOf(b.spec); this.x = x; this.z = z; }
  get busy() { return !!this.goal; }
  /** Sets off for a spot. Stations may lie where nobody could stand, on a seat's edge or a rail: the last bit is a step into place. */
  go(x: number, z: number, face: number) { this.way = route(this.deck, this.b.spec, this.x, this.z, x, z, headsail(this.b)); this.way.push([x, z]); this.goal = [x, z, face]; let l = 0, a = this.x, c = this.z; for (const [p, q] of this.way) { l += Math.hypot(p - a, q - c); a = p; c = q; } this.stuck = -l; }
  stop() { this.goal = null; this.way = []; }
  put(x: number, z: number, yaw: number) { this.stop(); this.x = x; this.z = z; this.yaw = yaw; this.v = 0; }

  /** `mx`, `mz`: way to go in body axes, up to length 1. */
  step(dt: number, mx: number, mz: number) {
    const push = Math.hypot(mx, mz); let want = 0, dx = 0, dz = 0;
    if (push > 0.12) { this.stop(); want = Math.min(1, push) * PACE; dx = mx / push; dz = mz / push; }
    else if (this.goal) {
      let p = this.way[0]; while (this.way.length > 1 && Math.hypot(p[0] - this.x, p[1] - this.z) < 0.22) { this.way.shift(); p = this.way[0]; }
      const d = Math.hypot(p[0] - this.x, p[1] - this.z); this.stuck += dt;
      if ((this.way.length === 1 && d < 0.04) || this.stuck > 25) { this.x = this.goal[0]; this.z = this.goal[1]; const f = this.goal[2]; this.turn(f, dt, 5); this.v = 0; if (Math.abs(wrap(f - this.yaw)) < 0.05) { this.yaw = f; this.stop(); } return; }
      dx = (p[0] - this.x) / d; dz = (p[1] - this.z) / d; want = this.way.length > 1 ? PACE : Math.min(PACE, 0.25 + d * 2.2);
    }
    // Bent double nobody walks fast, and climbing takes a moment.
    const fl = this.deck.floor(this.x, this.z), room = headroom(this.b, this.x, this.z, fl), up = Math.abs(this.deck.floor(this.x + dx * 0.25, this.z + dz * 0.25) - fl); want *= (room < 1.75 ? 0.65 : 1) * (1 - 0.8 * Math.min(0.75, up));
    this.v += clamp(want - this.v, -dt * 6, dt * 4); if (this.v < 0.01 || (!dx && !dz)) { this.v = Math.max(0, this.v - dt * 6); return; }
    this.turn(Math.atan2(dz, dx), dt, 9);
    const l = Math.min(this.v * dt, this.goal && this.way.length === 1 ? Math.hypot(this.way[0][0] - this.x, this.way[0][1] - this.z) : 9), wall = this.goal ? null : headsail(this.b), ok = (x: number, z: number) => passable(this.deck, this.x, this.z, x, z, wall);
    const x = this.x + dx * l, z = this.z + dz * l;
    if (this.goal || ok(x, z)) { this.x = x; this.z = z; return; }
    // Slide along whatever is in the way.
    for (const a of [0.5, -0.5, 1, -1, 1.4, -1.4]) { const c = Math.cos(a), s = Math.sin(a), k = l * Math.cos(a), nx = this.x + (dx * c - dz * s) * k, nz = this.z + (dx * s + dz * c) * k; if (ok(nx, nz)) { this.x = nx; this.z = nz; return; } }
    this.v = 0;
  }
  private turn(to: number, dt: number, k: number) { this.yaw = wrap(this.yaw + wrap(to - this.yaw) * (1 - Math.exp(-dt * k))); }
}
