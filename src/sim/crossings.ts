import { txt } from '../ui/lang.ts';
import type { BoatSim } from './boat.ts';
import { airDraft } from './boats.ts';
import { clamp } from './math.ts';
import { FERRIES } from './schlei-data.ts';
import type { RegionId } from './world.ts';

/** Anything that moves on the water, as far as bridges, ferries and other traffic care. */
export interface Mover { x: number; z: number; vx: number; vz: number; readonly heading: number; readonly sog: number; readonly spec: { hull: { loa: number; beam: number } } }
/** A road across the water. In its own frame `u` runs along the road and `v` along the channel, both from the middle of the opening. */
export interface Bridge {
  name: string; x: number; z: number; /** Unit vector along the road. */ ux: number; uz: number;
  /** Half the clear width of the opening, half the width of the deck, height below it when shut, and how far fixed spans reach to either side. */
  clear: number; deck: number; low: number; reach: [number, number];
  /** 0 shut to 1 up, and what it is doing. */
  open: number; state: 'shut' | 'warn' | 'rise' | 'open' | 'fall'; clock: number;
  /** Still being built: the gap in the middle stays free. */ gap?: true;
}
export interface Ferry { name: string; ax: number; az: number; ux: number; uz: number; run: number; half: number; beam: number; /** Metres from the first bank, speed along the cable, and seconds left at the ramp or spent giving way. */ s: number; v: number; dir: 1 | -1; wait: number; patience: number }

const deg = Math.PI / 180, bridge = (name: string, x: number, z: number, bearing: number, clear: number, deck: number, low: number, reach: [number, number], gap?: true): Bridge => ({ name, x, z, ux: Math.sin(bearing * deg), uz: -Math.cos(bearing * deg), clear, deck, low, reach, open: 0, state: 'shut', clock: 0, ...(gap ? { gap } : {}) });
const ferry = (name: string, [ax, az, bx, bz]: number[], half: number, beam: number): Ferry => { const l = Math.hypot(bx - ax, bz - az); return { name, ax, az, ux: (bx - ax) / l, uz: (bz - az) / l, run: l, half, beam, s: half, v: 0, dir: 1, wait: 20, patience: 0 }; };
/** Seconds from the bell to the first movement, and for the leaves to go up. */
const BELL = 5, RISE = 16, SPEED = 1.7;

/** Opening bridges and cable ferries of the region, and what they do to a boat. */
export class Crossings {
  readonly bridges: Bridge[] = [bridge(txt('Lindaunis bridge'), -490.2, 155.7, 151, 11.25, 3.4, 3.8, [92, 22]), bridge(txt('New Lindaunis bridge'), -386.4, 83.1, 151, 21, 7, 6, [110, 60], true), bridge(txt('Kappeln bridge'), 6981.5, -8288, 80, 13.75, 12, 3.5, [112, 92])];
  readonly ferries: Ferry[] = [ferry(txt('Missunde ferry'), FERRIES.missunde, 14, 4.6), ferry(txt('Arnis ferry'), FERRIES.arnis, 10, 4)];

  update(dt: number, boats: Mover[]) {
    for (const b of this.bridges) {
      if (b.gap) continue; let call = false, under = false;
      for (const s of boats) {
        const [u, v] = local(b, s.x, s.z), d = Math.abs(v), go = -(s.vx * -b.uz + s.vz * b.ux) * Math.sign(v || 1), L = s.spec.hull.loa; if (Math.abs(u) > 75 + d * 0.6) continue;
        if (d < b.deck + L * 0.6 + 6 && Math.abs(u) < b.clear + 8) under = true;
        // Whoever comes this way or lies waiting close by has asked for it.
        if ((go > 0.35 && d < 150 + 45 * go) || (d < 80 && go > -0.35)) call = true;
      }
      b.clock += dt; const next = (s: Bridge['state']) => { b.state = s; b.clock = 0; };
      if (b.state === 'shut') { if (call) next('warn'); } else if (b.state === 'warn') { if (b.clock > BELL) next('rise'); }
      else if (b.state === 'rise') { b.open = Math.min(1, b.open + dt / RISE); if (b.open === 1) next('open'); }
      else if (b.state === 'open') { if (call || under) b.clock = Math.min(b.clock, 12); if (b.clock > 18) next('fall'); }
      else { if (under) { next('rise'); continue; } b.open = Math.max(0, b.open - dt / RISE); if (b.open === 0) next('shut'); }
    }
    for (const f of this.ferries) {
      if (f.wait > 0) {
        f.wait -= dt; f.v = 0; if (f.wait > 0) continue;
        // It leaves the ramp when nobody will be on the line before it is across, or after two minutes of waiting for that.
        const busy = boats.some((b) => { const dx = b.x - f.ax, dz = b.z - f.az, c = dz * f.ux - dx * f.uz, a = dx * f.ux + dz * f.uz, vc = b.vz * f.ux - b.vx * f.uz, va = b.vx * f.ux + b.vz * f.uz, t = -c / (vc || 1e-6), at = a + va * t; return (t > -4 && t < 75 && at > -20 && at < f.run + 20) || (Math.abs(c) < 30 && a > 0 && a < f.run); });
        if (busy && f.patience < 120) { f.wait = 2; f.patience += 2; } else f.patience = 0; continue;
      }
      // Yachts have the right of way over a ferry on its cable only in this game; it stops short of them.
      let give = false; const px = f.ax + f.ux * f.s, pz = f.az + f.uz * f.s;
      for (const b of boats) { const dx = b.x + b.vx * 5 - px, dz = b.z + b.vz * 5 - pz, a = (dx * f.ux + dz * f.uz) * f.dir, c = Math.abs(dx * f.uz - dz * f.ux), ex = b.x - px, ez = b.z - pz, e = (ex * f.ux + ez * f.uz) * f.dir, g = Math.abs(ex * f.uz - ez * f.ux), r = f.half + b.spec.hull.loa * 0.6; if ((a > -r && a < r + 28 && c < 16 + b.spec.hull.loa) || (e > -r && e < r + 22 && g < 12 + b.spec.hull.loa)) give = true; }
      f.patience = give ? f.patience + dt : Math.max(0, f.patience - dt * 0.5); const want = give && f.patience < 45 ? 0 : give ? 0.35 : Math.min(SPEED, 0.25 + 0.16 * (f.dir > 0 ? f.run - f.half - f.s : f.s - f.half));
      f.v += clamp(want - f.v, -0.5 * dt, 0.22 * dt); f.s += f.v * f.dir * dt;
      if (f.dir > 0 ? f.s >= f.run - f.half : f.s <= f.half) { f.s = f.dir > 0 ? f.run - f.half : f.half; f.dir = -f.dir as 1 | -1; f.wait = 40; }
    }
  }

  /** Keep a boat out of piers, from below decks its mast is too tall for, and off the ferries. Says what it ran into. */
  block(b: BoatSim): 'mast' | 'pier' | 'ferry' | '' {
    const L = b.spec.hull.loa, B = b.spec.hull.beam; let hit: ReturnType<Crossings['block']> = '';
    for (const q of this.bridges) {
      const [u, v] = local(q, b.x, b.z); if (Math.abs(v) > q.deck + L || u > q.reach[0] + L || u < -q.reach[1] - L) continue; const fx = -q.uz, fz = q.ux;
      // Piers to either side of the opening, against three points of the hull.
      for (const s of [1, -1]) for (const e of [0.42, 0, -0.42]) { const hx = b.x - b.R[0] * e * L, hz = b.z - b.R[6] * e * L, [a, c] = local(q, hx, hz), du = a - s * (q.clear + 2.2), ou = 2.2 + B * 0.45 - Math.abs(du), ov = q.deck + 1.5 + B * 0.45 - Math.abs(c); if (ou <= 0 || ov <= 0) continue; if (ou < ov) push(b, q.ux * Math.sign(du), q.uz * Math.sign(du), ou, e * L); else push(b, fx * Math.sign(c), fz * Math.sign(c), ov, e * L); hit = 'pier'; }
      if (airDraft(b.spec) < q.low || b.capsized) continue; const free = Math.abs(u) < q.clear && (q.gap || q.open > 0.93), o = q.deck + 0.5 - Math.abs(v); if (free || o <= 0 || u > q.reach[0] || u < -q.reach[1]) continue;
      push(b, fx * Math.sign(v || 1), fz * Math.sign(v || 1), Math.min(o, 0.5), 0); hit = 'mast';
    }
    for (const f of this.ferries) if (shove(b, f.ax + f.ux * f.s, f.az + f.uz * f.s, f.ux, f.uz, f.half, f.beam)) hit = 'ferry';
    return hit;
  }
  /** Is a ferry under way across a boat's bows within `reach` metres? */
  ferryAhead(x: number, z: number, hx: number, hz: number, reach: number): boolean { return this.ferries.some((f) => { if (f.wait > 0) return false; const px = f.ax + f.ux * f.s - x, pz = f.az + f.uz * f.s - z, a = px * hx + pz * hz, c = Math.abs(px * hz - pz * hx); return a > 0 && a < reach + f.beam && c < f.half + 16; }); }
  /** The next bridge that would stop a boat here on its way along (hx, hz), and how far off it is. */
  ahead(x: number, z: number, hx: number, hz: number, reach: number): { b: Bridge; d: number } | null {
    let best: { b: Bridge; d: number } | null = null;
    for (const b of this.bridges) { if (b.gap) continue; const [u, v] = local(b, x, z), go = hx * -b.uz + hz * b.ux, d = Math.abs(v); if (d < reach && Math.abs(u) < 60 + d * 0.6 && go * v < 0 && (!best || d < best.d)) best = { b, d }; }
    return best;
  }
}
export const local = (b: Bridge, x: number, z: number): [u: number, v: number] => { const dx = x - b.x, dz = z - b.z; return [dx * b.ux + dz * b.uz, dx * -b.uz + dz * b.ux]; };
/** Keep a boat out of a floating box at (px, pz) that points along (ux, uz); true if it was touching. */
export function shove(b: BoatSim, px: number, pz: number, ux: number, uz: number, half: number, beam: number): boolean {
  const L = b.spec.hull.loa, B = b.spec.hull.beam; let hit = false; if (Math.abs(b.x - px) > half + L || Math.abs(b.z - pz) > half + L) return false;
  for (const e of [0.45, 0, -0.45]) { const x = b.x - b.R[0] * e * L - px, z = b.z - b.R[6] * e * L - pz, a = x * ux + z * uz, c = x * -uz + z * ux, oa = half + B * 0.45 - Math.abs(a), oc = beam + B * 0.45 - Math.abs(c); if (oa <= 0 || oc <= 0) continue; if (oa < oc) push(b, ux * Math.sign(a), uz * Math.sign(a), oa, e * L); else push(b, -uz * Math.sign(c), ux * Math.sign(c), oc, e * L); hit = true; }
  return hit;
}
/** Move a hull out by `o` metres along (nx, nz), take away the speed into the obstacle and swing it if hit off centre (`e` metres ahead of the middle). */
function push(b: BoatSim, nx: number, nz: number, o: number, e: number) {
  b.x += nx * o; b.z += nz * o; const vn = b.vx * nx + b.vz * nz; if (vn >= 0) return; b.vx -= nx * vn * 1.15; b.vz -= nz * vn * 1.15; if (e) b.wy = clamp(b.wy + ((e / b.spec.hull.loa) * (b.R[6] * nx - b.R[0] * nz) * -vn) / b.spec.hull.loa * 3, -0.8, 0.8);
}

/** Those of the region being sailed. */
export let CROSSINGS: Crossings | null = null;
export const openCrossings = (region: RegionId) => (CROSSINGS = region === 'schlei' ? new Crossings() : null);
