import { clamp, hash2, lerp, smooth } from './math.ts';
import { terrainHeight } from './world.ts';

/** A fair-weather cloud of the lowest layer, low enough to fly beside and into: middle, flat base, half width, height. Metres. */
export interface Cumulus { x: number; z: number; base: number; r: number; tall: number; seed: number }
export const CELL = 1150;
/**
 * The cloud of one square of the sky, or null. The squares drift with the wind (`dx`, `dz`, metres since the start), so that
 * everybody finds the same clouds in the same places without anybody having to tell.
 */
export function cumulus(i: number, j: number, dx: number, dz: number, cover: number): Cumulus | null {
  const h = hash2(i, j, 211); if (h > 0.62 * smooth(0.08, 0.6, cover) * (1 - smooth(0.7, 0.9, cover))) return null; const s = hash2(i, j, 213), x = (i + 0.2 + 0.6 * hash2(i, j, 214)) * CELL + dx, z = (j + 0.2 + 0.6 * hash2(i, j, 215)) * CELL + dz, r = lerp(150, 430, s * s), base = 960 + 170 * hash2(i, j, 216);
  // Not where a mountain stands.
  if (Math.max(terrainHeight(x, z), terrainHeight(x + r, z), terrainHeight(x - r, z), terrainHeight(x, z + r), terrainHeight(x, z - r)) > base - 120) return null; return { x, z, base, r, tall: clamp(r * lerp(0.7, 1.15, hash2(i, j, 217)), 120, 400), seed: h * 1000 + s };
}
