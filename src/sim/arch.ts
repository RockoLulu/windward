import type { RegionId } from './world.ts';

/** The rock arch off Tamesh: middle, unit vector along its span, half its opening and height at the water, half its outside. High enough for any mast, wide enough for a pair of wings. */
export const ARCH = { x: 1600, z: -1770, ux: 0.673, uz: 0.74, in: 35, high: 41, out: 55, top: 55, w: 8.5 };
/** Rock over a point: from where to where, or null. */
export function archOver(region: RegionId, x: number, z: number): { under: number; top: number } | null {
  if (region !== 'desert') return null; const dx = x - ARCH.x, dz = z - ARCH.z; if (Math.abs(dx) > 70 || Math.abs(dz) > 70) return null;
  const u = Math.abs(dx * ARCH.ux + dz * ARCH.uz), v = Math.abs(dz * ARCH.ux - dx * ARCH.uz); if (u > ARCH.out || v > ARCH.w * (0.8 + 0.6 * (u / ARCH.out) ** 2)) return null;
  return { under: u < ARCH.in ? ARCH.high * Math.sqrt(1 - (u / ARCH.in) ** 2) : -9, top: ARCH.top * Math.sqrt(Math.max(0, 1 - (u / ARCH.out) ** 2)) };
}
