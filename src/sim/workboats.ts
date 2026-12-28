import type { BoatSim } from './boat.ts';
import { type Crossings, type Mover, shove } from './crossings.ts';
import { clamp, mulberry, vecBearing, wrap } from './math.ts';
import type { Track } from './passage.ts';
import { each } from './realms.ts';
import { txt } from '../ui/lang.ts';
import type { RegionId } from './world.ts';

export type WorkboatKind = 'excursion' | 'cutter' | 'workboat' | 'four' | 'inrigger' | 'kayak';
/** Length, beam and speed in the channel (m, m/s), and what a yachtsman calls it. */
export const WORKBOATS: Record<WorkboatKind, { loa: number; beam: number; speed: number; name: string }> = { excursion: { loa: 27, beam: 5.6, speed: 4.4, name: txt('the excursion boat') }, cutter: { loa: 11.5, beam: 4, speed: 3.6, name: txt('a fishing boat') }, workboat: { loa: 9.5, beam: 3.8, speed: 3.1, name: txt('a work boat') },
  four: { loa: 13.4, beam: 3, speed: 3.3, name: txt('a rowing boat') }, inrigger: { loa: 8.6, beam: 2.8, speed: 2.3, name: txt('a rowing boat') }, kayak: { loa: 5, beam: 1.2, speed: 1.6, name: txt('a kayak') } };
/** Which commercial craft a region sees in its channel, in the order they are met. Only small ones fit up the Schlei. */
export const LOCAL: Partial<Record<RegionId, WorkboatKind[]>> = { schlei: ['cutter', 'excursion', 'workboat'], ...each('local') };

/** A small motor vessel that follows the channel, waits for bridges and stops for anyone in its way. It moves on rails of its own: no hull physics. */
export class Workboat implements Mover {
  readonly kind: WorkboatKind; readonly spec: { hull: { loa: number; beam: number } }; private readonly track: Track; private readonly gates: Crossings | null;
  x = 0; z = 0; vx = 0; vz = 0; heading = 0; sog = 0; s: number; dir: 1 | -1; private want = 0; private clock = 0; readonly off: number; /** Rowers and paddlers stay in their own water. */ readonly outing: boolean;
  constructor(kind: WorkboatKind, track: Track, s: number, dir: 1 | -1, gates: Crossings | null, seed: number, outing = false) { const k = WORKBOATS[kind]; this.kind = kind; this.spec = { hull: k }; this.track = track; this.s = clamp(s, 80, track.length - 80); this.dir = dir; this.gates = gates; this.outing = outing; this.off = outing ? 4 : 12 + mulberry(seed)() * 3; const [x, z, hx, hz] = track.point(this.s, dir, this.off); Object.assign(this, { x, z, heading: vecBearing(hx, hz) }); this.sog = k.speed; }
  turn() { this.dir = -this.dir as 1 | -1; }
  update(dt: number, others: Mover[]) {
    const L = this.spec.hull.loa, sx = Math.sin(this.heading), sz = -Math.cos(this.heading), top = WORKBOATS[this.kind].speed;
    if ((this.clock -= dt) <= 0) {
      this.clock = 0.25; [this.s] = this.track.find(this.x, this.z, this.s); if (this.dir > 0 ? this.s > this.track.length - 80 : this.s < 80) this.turn();
      const p = this.track.point(this.s, this.dir), gate = this.gates?.ahead(this.x, this.z, p[2], p[3], 320), stop = 12 + L * 0.7 + this.sog * this.sog * 1.6, [x, z] = this.track.point(this.s + this.dir * (14 + L + this.sog * 3), this.dir, gate && gate.d < 170 ? 0 : this.off); this.want = top;
      if ((gate && gate.b.open < 0.95 && gate.d < gate.b.deck + stop) || this.gates?.ferryAhead(this.x, this.z, sx, sz, stop)) this.want = 0;
      for (const o of others) { if (o === this) continue; const dx = o.x - this.x, dz = o.z - this.z, a = dx * sx + dz * sz, q = Math.abs(dz * sx - dx * sz), room = 3 + (this.spec.hull.beam + o.spec.hull.loa * 0.6) / 2; if (a > 0 && a < stop + o.spec.hull.loa * 0.5 + 8 && q < room) this.want = Math.min(this.want, Math.max(0, (o.vx * sx + o.vz * sz) * 0.9)); }
      const turn = wrap(vecBearing(x - this.x, z - this.z) - this.heading); this.rate = clamp(turn * 0.35, -1, 1) * clamp(0.05 + this.sog * 0.11, 0, 0.35) * 2; if (Math.abs(turn) > 0.7) this.want = Math.min(this.want, 1.6);
    }
    this.sog += clamp(this.want - this.sog, -0.5 * dt, 0.22 * dt); this.heading = wrap(this.heading + this.rate * dt); this.vx = Math.sin(this.heading) * this.sog; this.vz = -Math.cos(this.heading) * this.sog; this.x += this.vx * dt; this.z += this.vz * dt;
  }
  private rate = 0;
  /** Keep a sailing boat out of the hull; true if it was touching. */
  block(b: BoatSim) { return shove(b, this.x, this.z, Math.sin(this.heading), -Math.cos(this.heading), this.spec.hull.loa / 2, this.spec.hull.beam / 2); }
}

/** Those out on the water now, for the picture. */
export let AFLOAT: Workboat[] = [];
export const setAfloat = (l: Workboat[]) => { AFLOAT = l; };
