import { BoatSim } from './boat.ts';
import type { Crossings, Mover } from './crossings.ts';
import { DEG, clamp, vecBearing, wrap } from './math.ts';
import { steerTo } from './pilot.ts';
import type { Fairway } from './seamarks.ts';

/** A channel measured along its middle, for whoever follows it. */
export class Track {
  private readonly l: Fairway['pts']; private readonly at: number[] = [0]; readonly length: number;
  constructor(l: Fairway['pts']) { this.l = l; for (let i = 1; i < l.length; i++) this.at.push(this.at[i - 1] + Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1])); this.length = this.at[l.length - 1]; }
  /** The point `s` metres along, `off` metres to starboard of a boat going `dir`, with the unit vector that way. */
  point(s: number, dir: 1 | -1, off = 0): [x: number, z: number, hx: number, hz: number] {
    const { l, at } = this; s = clamp(s, 0, this.length); let i = 1; while (i < l.length - 1 && at[i] < s) i++; const a = l[i - 1], c = l[i], d = at[i] - at[i - 1], t = (s - at[i - 1]) / d, hx = ((c[0] - a[0]) / d) * dir, hz = ((c[1] - a[1]) / d) * dir; return [a[0] + (c[0] - a[0]) * t - hz * off, a[1] + (c[1] - a[1]) * t + hx * off, hx, hz];
  }
  /** Metres along to the point abeam of a place, and how far it lies off the line. With `near` only the stretch around there is searched. */
  find(x: number, z: number, near?: number): [s: number, off: number] {
    const { l, at } = this; let best = 1e18, s = near ?? 0; for (let i = 1; i < l.length; i++) { if (near !== undefined && (at[i] < near - 150 || at[i - 1] > near + 150)) continue; const a = l[i - 1], c = l[i], ex = c[0] - a[0], ez = c[1] - a[1], q = ex * ex + ez * ez, t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / q, 0, 1), d = (x - a[0] - ex * t) ** 2 + (z - a[1] - ez * t) ** 2; if (d < best) { best = d; s = at[i - 1] + Math.sqrt(q) * t; } } return [s, Math.sqrt(best)];
  }
}

/** A yacht on passage in a narrow channel: keeps to starboard, starts the engine when the wind does not serve, and waits for bridges. */
export class Passage {
  readonly b: BoatSim; readonly track: Track; private readonly gates: Crossings | null; /** Towards the end of the line (1) or back to its start (-1). */ dir: 1 | -1;
  /** Metres along the line. */
  s = 0; private clock = 0; private want = 0; private halt = false; private slow = false;
  /** Now and then nobody on board is in a hurry. */
  private readonly rnd: (() => number) | null; private mood = 0; private easy = 0;
  constructor(b: BoatSim, track: Track, dir: 1 | -1, gates: Crossings | null, rnd: (() => number) | null = null) { this.rnd = rnd; if (rnd) this.mood = 60 + rnd() * 300; this.b = b; this.track = track; this.dir = dir; this.gates = gates; this.find(); }
  find(near = false) { const [s, off] = this.track.find(this.b.x, this.b.z, near ? this.s : undefined); this.s = s; return off; }
  turn() { this.dir = -this.dir as 1 | -1; }
  update(dt: number, others: Mover[]) {
    const b = this.b, L = b.spec.hull.loa, T = this.track; this.clock -= dt;
    if (this.clock <= 0) {
      this.clock = 0.4; this.find(true); if (this.dir > 0 ? this.s > T.length - 60 : this.s < 60) this.turn();
      const p = T.point(this.s, this.dir), gate = this.gates?.ahead(b.x, b.z, p[2], p[3], 320), look = 28 + L * 1.6 + b.sog * 5; let off = gate && gate.d < 170 ? 1.5 : 11;
      this.slow = false; for (const o of others) { if (o === b) continue; const dx = o.x - b.x, dz = o.z - b.z, s = Math.sin(b.course), c = -Math.cos(b.course), a = dx * s + dz * c, q = dz * s - dx * c; if (a > 0 && a < 45 + L + b.sog * 6 && Math.abs(q) < 8 + L * 0.4) { if (Math.cos(o.heading - b.heading) < 0.3) off += 6; else if (o.sog < b.sog + 0.3) this.slow = true; } }
      const stop = 14 + L + b.sog * b.sog * 2.4; this.halt = (!!gate && gate.b.open < 0.95 && gate.d < gate.b.deck + stop) || !!this.gates?.ferryAhead(b.x, b.z, Math.sin(b.heading), -Math.cos(b.heading), stop + 10);
      const [x, z] = T.point(this.s + this.dir * look, this.dir, off); this.want = vecBearing(x - b.x, z - b.z);
    }
    if (this.rnd) { this.easy = Math.max(0, this.easy - dt); if ((this.mood -= dt) < 0) { this.mood = 200 + this.rnd() * 400; this.easy = 40 + this.rnd() * 80; } }
    const c = b.c, easy = this.easy > 0 && !this.halt, rel = Math.abs(wrap(b.wind.from - this.want)), kn = b.spec.motorKn / 1.944, sails = !this.halt && rel > (b.spec.upTwa + 9) * DEG; c.kite = false; c.reef = b.tws > 9 && b.spec.reefs ? 1 : 0;
    c.autoTrim = sails && !easy; if (!c.autoTrim) c.sheet = sails ? clamp((b.sails[0].auto ?? 0.4) + 0.28, 0, 1) : 1;
    c.motor = this.halt ? clamp(-b.stw * 1.3, -1, 0.25) : this.slow || easy && b.stw > kn * 0.45 ? 0 : b.stw < kn * 0.85 ? 1 : b.stw < kn * 1.05 && !sails ? 0.7 : 0;
    steerTo(b, this.want);
  }
}
