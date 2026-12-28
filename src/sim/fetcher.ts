import type { BoatSim } from './boat.ts';
import type { Patrol } from './coastguard.ts';
import { clamp, vecBearing, wrap } from './math.ts';
import { steerTo } from './pilot.ts';
import { RUNNER, reachOf, type Run } from './run.ts';
import { ahead, lane, type Point } from './waterway.ts';

/** The friend with the RIB who waits at the mark when nobody else has a boat, picks up what comes down and takes it to the cove. */
export class Fetcher {
  readonly b: BoatSim; private way: Point[] = []; private to: Point | null = null; private planned = -99; private clock = 0; private want = 0;
  constructor(b: BoatSim) { this.b = b; b.c.assist = true; }
  private goal(r: Run): { p: Point; near: number } {
    const b = this.b, t = r.env.t; let best: Point | null = null, d = 1e9; for (const p of r.parcels) { const s = p.at === 'free' ? r.where(p, t, { x: 0, y: 0, z: 0, chute: 0, state: 'fall' }) : null; if (!s || s.state === 'land') continue; const e = Math.hypot(s.x - b.x, s.z - b.z); if (e < d) { d = e; best = s; } }
    if (best) return { p: best, near: reachOf(b) - 1.5 }; return r.held(RUNNER) && !r.parcels.some((p) => p.at === 'quay' || p.at === 'aboard' && p.by !== RUNNER) ? { p: r.cove, near: 25 } : { p: r.mark, near: 35 };
  }
  update(r: Run, patrols: Patrol[], dt: number) {
    const b = this.b, map = r.env.map, need = b.draft + 0.6; if (b.capsized) { b.c.motor = 0; b.c.righting = true; if (b.climb === 1) b.c.heave = 1; return; } b.c.righting = false; if ((this.clock -= dt) > 0) { steerTo(b, this.want); return; } this.clock = 0.15;
    const g = this.goal(r), after = r.held(RUNNER) ? patrols.find((p) => p.mode === 'chase' && p.target === RUNNER && Math.hypot(p.x - b.x, p.z - b.z) < 240) : undefined, d = Math.hypot(g.p.x - b.x, g.p.z - b.z), v = Math.abs(b.stw); let h: number, lever = 1;
    if (after) h = vecBearing(b.x - after.x, b.z - after.z);
    else {
      if (!this.to || Math.hypot(this.to.x - g.p.x, this.to.z - g.p.z) > 15 || r.env.t - this.planned > 20) { this.to = { x: g.p.x, z: g.p.z }; this.planned = r.env.t; this.way = lane(map, b, this.to, need); }
      while (this.way.length > 1 && Math.hypot(this.way[0].x - b.x, this.way[0].z - b.z) < 20) this.way.shift(); const p = this.way.length > 1 ? this.way[0] : g.p; h = vecBearing(p.x - b.x, p.z - b.z);
      if (d < g.near) lever = v > 1 ? -0.4 : 0; else if (d < 30) lever = v > 3 ? -0.3 : 0.14; else if (d < 80) lever = v > 7 ? 0 : 0.3; else lever = clamp(1 - Math.abs(wrap(h - b.heading)) * 0.7, 0.35, 1);
    }
    const reach = 22 + v * 4; if (ahead(map, b.x, b.z, h, Math.min(reach, Math.max(10, d)), need) < Math.min(reach, Math.max(10, d)) - 6) for (const o of [0.35, -0.35, 0.8, -0.8, 1.4, -1.4, 2.1, -2.1]) if (ahead(map, b.x, b.z, h + o, reach, need) >= reach - 6) { h += o; lever = Math.min(lever, 0.6); break; }
    if (b.aground) lever = -0.6; b.c.motor = lever; this.want = d < g.near && !after ? b.heading : h; steerTo(b, this.want);
  }
}
