import { KN, clamp } from './math.ts';
import type { DepthMap } from './world.ts';

/** What the friends of the house are waiting for: what a package weighs, kg, and what it brings in. */
export interface Cargo { name: string; mass: number; pay: number }
/** The moment a package leaves the aircraft: clock, place, speed, and the wind down at the water. Everything after that follows from it. */
export interface Drop { t: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; wx: number; wz: number }
export interface Spot { x: number; y: number; z: number; /** Canopy 0 packed to 1 full. */ chute: number; state: 'fall' | 'float' | 'land' }

/** Seconds until the static line has pulled the canopy out, and for it to fill. */
export const LINE = 1, FILL = 0.9;
/** Speeds at which air holds the bare package and the open canopy, m/s. */
const BARE = 48, OPEN = 6.2, G = 9.81, STEP = 1 / 30;
/** Part of the wind that a package makes afloat. The wet canopy hangs below it and holds it back, and catches the bottom where it is this shallow. */
export const LEEWAY = 0.014, HANG = 2.4;

interface Track { /** Time in the air, s. */ T: number; x: number; z: number; land: boolean; /** Seconds afloat until the canopy holds on the bottom. */ stop: number; path: Float32Array }
const known = new WeakMap<Drop, { map: DepthMap; track: Track }>();
/** Wind aloft from the wind at ten metres. */
const aloft = (y: number) => Math.pow(clamp(y, 1, 400) / 10, 0.12);

function track(d: Drop, map: DepthMap): Track {
  const was = known.get(d); if (was?.map === map) return was.track;
  let { x, y, z, vx, vy, vz } = d, t = 0; const path: number[] = [x, y, z]; let land = false;
  for (let i = 0; i < 9000; i++) {
    const k = clamp((t - LINE) / FILL, 0, 1), hold = 1 / (BARE * BARE) + (1 / (OPEN * OPEN) - 1 / (BARE * BARE)) * k * k, w = aloft(y), rx = vx - d.wx * w, rz = vz - d.wz * w, V = Math.hypot(rx, vy, rz), q = G * V * hold;
    // The drag of a filling canopy is stiff: taken implicitly.
    const f = 1 / (1 + q * STEP); vx = d.wx * w + rx * f; vz = d.wz * w + rz * f; vy = (vy - G * STEP) * f; x += vx * STEP; y += vy * STEP; z += vz * STEP; t += STEP;
    const g = map.heightAt(x, z), under = Math.max(0, g); path.push(x, Math.max(under, y), z); if (y <= under) { land = g > -0.3; break; }
  }
  // Afloat she goes straight downwind until the ground has her.
  const ux = d.wx * LEEWAY, uz = d.wz * LEEWAY, v = Math.hypot(ux, uz); let stop = 0;
  if (!land) { stop = 1e9; if (v > 1e-4) for (let s = 0; s < 3600 * v; s += 4) if (map.heightAt(x + (ux / v) * s, z + (uz / v) * s) > -HANG) { stop = Math.max(0, s - 4) / v; break; } }
  const o: Track = { T: t, x, z, land, stop, path: Float32Array.from(path) }; known.set(d, { map, track: o }); return o;
}
/** Where a dropped package is at a moment of the common clock: the same on every device, however late it heard of the drop. */
export function whereabouts(d: Drop, t: number, map: DepthMap, out: Spot = { x: 0, y: 0, z: 0, chute: 0, state: 'fall' }): Spot {
  const k = track(d, map), s = t - d.t;
  if (s < k.T) { const u = Math.max(0, s) / STEP, i = Math.min(Math.floor(u), k.path.length / 3 - 2), f = clamp(u - i, 0, 1), p = k.path, o = i * 3; out.x = p[o] + (p[o + 3] - p[o]) * f; out.y = p[o + 1] + (p[o + 4] - p[o + 1]) * f; out.z = p[o + 2] + (p[o + 5] - p[o + 2]) * f; out.chute = clamp((s - LINE) / FILL, 0, 1); out.state = 'fall'; return out; }
  const a = k.land ? 0 : Math.min(s - k.T, k.stop) * LEEWAY; out.x = k.x + d.wx * a; out.z = k.z + d.wz * a; out.y = k.land ? Math.max(0, map.heightAt(k.x, k.z)) : 0; out.chute = 0; out.state = k.land ? 'land' : 'float'; return out;
}
/** Where and when it comes down. */
export function touchdown(d: Drop, map: DepthMap) { const k = track(d, map); return { x: k.x, z: k.z, t: d.t + k.T, land: k.land }; }

/** Pay for one package brought home. `off`: metres between mark and splash; `high`: height it was thrown from; `late`: seconds since the run began. Those the computer's pilot has thrown bring in the plain price. */
export function worth(c: Cargo, off: number | null, high: number, late: number) {
  const near = off === null ? 0 : 0.6 * clamp(1 - (off - 15) / 135, 0, 1), up = off === null ? 0 : 0.25 * clamp((high - 60) / 140, 0, 1) * clamp(1 - (off - 40) / 110, 0, 1), quick = 0.3 * clamp(1 - (late - 420) / 780, 0, 1);
  return Math.round((c.pay * (1 + near + up + quick)) / 5) * 5;
}
export const knots = (v: number) => v * KN;
