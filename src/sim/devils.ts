import { CELL, DRY, SKY, column, coverOf, cumulus, stage, vigour, type Stage } from './cumuli.ts';
import { hash2, smooth } from './math.ts';
import { REALMS } from './realms.ts';
import type { Env } from './weather.ts';
import { making } from './desertLand.ts';
import { terrainHeight, type RegionId } from './world.ts';
import type { Realm } from './realm.ts';

/** Rising air over hot dry ground, with or without a cloud on top, without the drift of the sky. */
export interface Column { x: number; z: number; base: number; seed: number; lift: number; /** Half its width, and m/s in the middle. */ r: number; up: number }
/** A whirl of dust at the foot of such a column: where it stands now, how tall it is and how wide at the top, how thick 0..1. */
export interface Devil { x: number; y: number; z: number; tall: number; r: number; k: number; seed: number }
const S: Stage = { grown: 1, fading: 0, lift: 1 };
export const isDry = (region: RegionId) => (REALMS as Partial<Record<RegionId, Realm>>)[region]?.dry ?? 0;

/** All columns within `far` metres. Like the clouds they follow from the clock and the place alone, so everybody finds the same. */
export function columns(env: Env, x: number, z: number, far: number): Column[] {
  const out: Column[] = [], strong = isDry(env.map.region), heat = env.heating(); if (!strong || heat <= 0.02) return out;
  const dx = env.driftX * SKY, dz = env.driftZ * SKY, cover = Math.max(DRY, coverOf(env.now.cloud)), n = Math.ceil(far / CELL), ci = Math.floor((x - dx) / CELL), cj = Math.floor((z - dz) / CELL);
  for (let i = ci - n; i <= ci + n; i++) for (let j = cj - n; j <= cj + n; j++) { const c = cumulus(i, j, dx, dz, cover); if (!c || Math.hypot(c.x - x, c.z - z) > far) continue; const lift = stage(i, j, env.t, S).lift * env.feeds(c) * heat; if (lift > 0.05) out.push({ x: c.x - dx, z: c.z - dz, base: c.base, seed: c.seed, lift, r: column(c), up: vigour(c) * strong * lift }); }
  return out;
}
/** The dust devils at their feet: only over sand and gravel, not under every column, and wandering about a little. */
export function devils(env: Env, x: number, z: number, far: number): Devil[] {
  const dx = env.driftX * SKY, dz = env.driftZ * SKY, out: Devil[] = []; for (const c of columns(env, x, z, far)) {
    const h = hash2(Math.floor(c.seed * 97), 5, 431), g = hash2(Math.floor(c.seed * 97), 6, 431); if (h > 0.62 || c.lift < 0.3) continue;
    const X = c.x + dx + c.r * 0.3 * Math.sin(env.t * 0.021 + h * 40), Z = c.z + dz + c.r * 0.3 * Math.cos(env.t * 0.017 + g * 40), y = terrainHeight(X, Z); if (y < 1.6 || making(X, Z) < -0.5) continue;
    out.push({ x: X, y, z: Z, tall: (70 + 210 * g) * (0.6 + 0.4 * c.lift), r: 7 + 14 * g, k: smooth(0.3, 0.55, c.lift) * smooth(1.6, 3, y), seed: h * 60 });
  } return out;
}
