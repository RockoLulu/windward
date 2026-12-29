import { betaOf, braceOf, type BoatSim } from './boat.ts';
import type { Env } from './weather.ts';

const N = 96, W = 14, POS = 1, ROT = 4, VEL = 8, SPIN = 11;
/** Share of a difference put right with each report. */
const GAIN = 0.3;

/**
 * Keeps a boat that is simulated here in step with the device that owns it. Both work out the same physics from the same
 * wind, waves and controls, so they stay close by themselves. A report tells how the boat was a moment ago: it is compared
 * with what this device had at that moment, not with now, so delay on the line does not show as an error.
 */
export class Follower {
  private readonly past = new Float64Array(N * W); private head = 0; private count = 0; private odd = 0;
  /** Metres between the two at the last report. */
  gap = 0;

  record(b: BoatSim, t: number) {
    this.head = (this.head + 1) % N; this.count = Math.min(N, this.count + 1); const o = this.head * W, h = this.past;
    h[o] = t; h[o + 1] = b.x; h[o + 2] = b.y; h[o + 3] = b.z; h[o + 4] = b.qx; h[o + 5] = b.qy; h[o + 6] = b.qz; h[o + 7] = b.qw; h[o + 8] = b.vx; h[o + 9] = b.vy; h[o + 10] = b.vz; h[o + 11] = b.wx; h[o + 12] = b.wy; h[o + 13] = b.wz;
  }
  /** The same way, in other coordinates. */
  shift(dx: number, dz: number) { for (let i = 0; i < N; i++) { this.past[i * W + 1] += dx; this.past[i * W + 3] += dz; } }
  forget() { this.count = this.odd = 0; }

  /** `p` is a report from `pack`, `t` when it was made, `now` the time here. */
  correct(b: BoatSim, p: number[], t: number, now: number, env: Env) {
    const h = this.past; let at = -1, best = 1e9;
    for (let i = 0; i < this.count; i++) { const o = ((this.head - i + N) % N) * W, d = Math.abs(h[o] - t); if (d < best) { best = d; at = o; } else break; }
    // Too old, or the clocks have just jumped: nothing to compare with.
    if (at < 0 || best > 0.15) { this.jump(b, p, Math.max(0, now - t), env); return; }
    // The two clocks tick at different moments; carry the report over to the nearest one here.
    const lag = h[at] - t, ex = p[0] + p[7] * lag - h[at + 1], ey = p[1] + p[8] * lag - h[at + 2], ez = p[2] + p[9] * lag - h[at + 3]; this.gap = Math.hypot(ex, ez);
    const [hx, hy, hz, hw] = [h[at + ROT], h[at + ROT + 1], h[at + ROT + 2], h[at + ROT + 3]], [px, py, pz, pw] = [p[3], p[4], p[5], p[6]];
    // Turn that takes the attitude here to the one reported.
    let rx = -pw * hx + px * hw - py * hz + pz * hy, ry = -pw * hy + px * hz + py * hw - pz * hx, rz = -pw * hz - px * hy + py * hx + pz * hw; const rw = pw * hw + px * hx + py * hy + pz * hz;
    if (rw < 0) { rx = -rx; ry = -ry; rz = -rz; }
    const off = 2 * Math.hypot(rx, ry, rz), wrong = b.capsized !== p[21] > 0 || b.crewWet !== p[19] > 0; this.odd = wrong ? this.odd + 1 : 0;
    if (this.gap > 4 + b.spec.hull.loa * 0.4 || off > 0.8 || this.odd > 8) { this.jump(b, p, Math.max(0, now - t), env); return; }
    const g = GAIN, vx = (p[7] - h[at + VEL]) * g, vy = (p[8] - h[at + VEL + 1]) * g, vz = (p[9] - h[at + VEL + 2]) * g, sx = (p[10] - h[at + SPIN]) * g, sy = (p[11] - h[at + SPIN + 1]) * g, sz = (p[12] - h[at + SPIN + 2]) * g;
    rx *= g; ry *= g; rz *= g;
    const turn = (x: number, y: number, z: number, w: number): [number, number, number, number] => { const X = x + rx * w + ry * z - rz * y, Y = y + ry * w + rz * x - rx * z, Z = z + rz * w + rx * y - ry * x, U = w - rx * x - ry * y - rz * z, l = 1 / Math.hypot(X, Y, Z, U); return [X * l, Y * l, Z * l, U * l]; };
    b.x += ex * g; b.y += ey * g; b.z += ez * g; [b.qx, b.qy, b.qz, b.qw] = turn(b.qx, b.qy, b.qz, b.qw); b.vx += vx; b.vy += vy; b.vz += vz; b.wx += sx; b.wy += sy; b.wz += sz;
    // The past moves along, or the next report would find the same difference again.
    for (let i = 0; i < this.count; i++) { const o = ((this.head - i + N) % N) * W; h[o + POS] += ex * g; h[o + 2] += ey * g; h[o + 3] += ez * g; [h[o + 4], h[o + 5], h[o + 6], h[o + 7]] = turn(h[o + 4], h[o + 5], h[o + 6], h[o + 7]); h[o + 8] += vx; h[o + 9] += vy; h[o + 10] += vz; h[o + 11] += sx; h[o + 12] += sy; h[o + 13] += sz; }
    b.rudder += (p[13] - b.rudder) * g; b.board += (p[14] - b.board) * g; b.hike += (p[15] - b.hike) * g; if (b.crewWet && p[19]) b.climb = Math.abs(p[20] - b.climb) > 0.5 ? p[20] : b.climb + (p[20] - b.climb) * g; b.kiteUp += (p[16] - b.kiteUp) * g; b.reef += (p[17] - b.reef) * g; b.flat += (p[18] - b.flat) * g;
    b.engine?.agree?.(p, 22, g);
    b.sails.forEach((S, i) => { const o = 22 + i * 4; if (S.kind === 'main' || S.kind === 'jib' || S.kind === 'kite') { if (Math.abs(p[o] - S.beta) < 1) S.beta += (p[o] - S.beta) * g; else S.beta = p[o]; } else if (S.kind === 'square') { const c = braceOf(S.beta); S.beta = betaOf(c + (braceOf(p[o]) - c) * g); } S.pos += (p[o + 1] - S.pos) * g; });
    if (b.spec.flight) { const o = 22 + b.sails.length * 4; b.foiling += (p[o] - b.foiling) * g; for (let i = 0; i < 2; i++) b.arms[i] += (p[o + 1 + i] - b.arms[i]) * g; }
  }
  private jump(b: BoatSim, p: number[], age: number, env: Env) { b.mirror(p, age, 2, env); this.forget(); this.gap = 0; }
}
