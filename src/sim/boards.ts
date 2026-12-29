import type { BoatSim } from './boat.ts';
import { DEG, wrap } from './math.ts';

/** A crew that sails for a place far off on its own: straight there where the wind allows, else in long boards, close-hauled against it or on a broad reach before it. */
export class Boards {
  /** Side of the wind she is on for now: +1 with the wind over the port side; 0 straight for the mark. */
  side = 0; private run = 0; private wear = 0;
  /** Heading to steer. `mark`: bearing, `far`: metres to it, `step`: metres over the ground since the last time; `room`: metres of clear water ahead on a heading. */
  /** Share of her way that takes her nearer to the mark. */ gain = 1;
  steer(b: BoatSim, mark: number, far: number, wind: number, step: number, room: (h: number) => number): number {
    const S = b.spec, up = (S.upTwa + 10) * DEG, dn = Math.min(150, S.downTwa) * DEG, off = Math.abs(wrap(mark - wind)), slack = this.side ? 0.08 : 0, now = Math.sign(wrap(b.heading - wind)) || 1; this.run += step;
    if (off >= up + slack && off <= dn - slack) { this.side = 0; this.gain = 1; return this.round(b, this.clear(mark, wind, up, room), wind); }
    const A = off < up + slack ? up : dn, at = (s: number) => wrap(wind + s * A), miss = (s: number) => Math.abs(wrap(at(s) - mark));
    if (!this.side) { const s = miss(now) < miss(-now) + 0.12 ? now : -now; const a = room(at(s)); this.side = a > 1600 || room(at(-s)) <= a ? s : -s; this.run = 0; }
    // Every turn costs time, so boards are long, and only grow shorter towards the end.
    else if (this.run > Math.min(1500, far * 0.3) && miss(-this.side) < miss(this.side) - (this.run > Math.max(5500, far * 0.5) ? 0.3 : 0.9) && room(at(-this.side)) > 1000 || this.run > 300 && this.tight(room(at(this.side)), () => room(at(-this.side)))) { this.side = -this.side; this.run = 0; }
    let h = this.clear(at(this.side), wind, up, room);
    // Rather the other board than a long way round along a shore.
    if (this.run > 300 && Math.abs(wrap(h - at(this.side))) > 0.3) { const bent = this.bent, o = this.clear(at(-this.side), wind, up, room); if (Math.abs(wrap(h - mark)) > Math.abs(wrap(o - mark)) + 0.3 && room(o) >= 900) { this.side = -this.side; this.run = 0; h = o; } else this.bent = bent; }
    this.gain = Math.max(0.5, Math.cos(miss(this.side))); return this.round(b, h, wind);
  }
  /** The heading nearest to the one wanted with water enough ahead; past a headland she bears off a little. */
  private clear(h: number, wind: number, up: number, room: (h: number) => number): number {
    this.bent *= 0.98; if (room(h) >= 900) return wrap(h + (Math.abs(this.bent) > 0.05 && room(h + this.bent) >= 900 && Math.abs(wrap(h + this.bent - wind)) >= up ? this.bent : 0));
    let best = h, far = 0;
    for (let k = 0.2; k < 1.7; k += 0.2) for (const s of [Math.sign(this.bent) || 1, -(Math.sign(this.bent) || 1)]) { const c = wrap(h + s * k); if (Math.abs(wrap(c - wind)) < up - 0.02) continue; const r = room(c); if (r >= 900) { this.bent = s * k; return c; } if (r > far) { far = r; best = c; } } return far > room(h) ? best : h;
  }
  private bent = 0;
  /** Under engine the wind does not matter. */
  straight(mark: number, room: (h: number) => number) { this.side = 0; this.gain = 1; return this.clear(mark, 0, -1, room); }
  private tight(here: number, there: () => number) { return here < 700 && there() > here + 400; }
  /** Square-rigged ships go round with their stern to the wind: a tack might leave them lying there. */
  private round(b: BoatSim, h: number, wind: number): number {
    const a = wrap(b.heading - wind), to = wrap(h - wind); if (!b.spec.square || a * to > 0 || Math.abs(a) + Math.abs(to) > Math.PI) { this.wear = 0; return h; }
    this.wear ||= Math.sign(a); return wrap(wind + this.wear * Math.min(Math.PI - 0.05, Math.abs(a) + 0.8));
  }
}
