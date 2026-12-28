import { NoiseTile, smooth } from './math.ts';
import { groundAt } from './schlei.ts';
import { broken } from './airstrips.ts';
import { REALMS, type RealmId } from './realms.ts';
import { AIRFIELDS, LAND, REGION, terrainHeight } from './world.ts';

let tile: NoiseTile | null = null;
/** Large soft patches that decide where woods, clearings and terraces lie; the ground shader reads the same tile. */
export const patches = () => (tile ??= new NoiseTile(5));

export type Ground = 'water' | 'beach' | 'rock' | 'grass' | 'field' | 'scrub' | 'forest' | 'snow';
export interface Cover { kind: Ground; h: number; /** Tangent of the slope. */ slope: number; /** 0..1, how closely trees stand in the painted woodland. */ wood: number }
/** What covers the ground at a point, for placing things on it. Follows the ground shader closely, not to the metre. */
export function coverAt(x: number, z: number): Cover {
  const e = 4, h = terrainHeight(x, z), gx = (terrainHeight(x + e, z) - terrainHeight(x - e, z)) / (2 * e), gz = (terrainHeight(x, z + e) - terrainHeight(x, z - e)) / (2 * e), slope = Math.sqrt(gx * gx + gz * gz);
  if (h < 0) return { kind: 'water', h, slope, wood: 0 };
  if (broken(AIRFIELDS, x, z) < 0.5) return { kind: 'grass', h, slope, wood: 0 };
  const p = patches(), a = p.sample(x / 3600, z / 3600), b = p.sample(x / 1040 + 0.37, z / 1040 + 0.11); let wood = 0, kind: Ground = 'grass';
  if (REGION.id === 'norway') {
    const snow = smooth(620, 800, h + 170 * a) * smooth(1.35, 0.8, slope); wood = smooth(470, 260, h + 150 * a) * smooth(1.7, 1.05, slope + 0.4 * b) * smooth(3, 9, h) * smooth(-0.55, -0.1, b);
    kind = snow > 0.5 ? 'snow' : slope > 1.15 ? 'rock' : 'grass';
  } else if (REGION.id === 'denmark') {
    const s = LAND ? shore(x, z) : 0; wood = smooth(0.42, 0.55, b) * smooth(3, 7, h) * smooth(160, 240, s) * smooth(0.6, 0.4, slope); kind = slope > 0.62 ? 'rock' : s < 120 ? 'grass' : 'field';
  } else if (REGION.id === 'schlei') { const g = groundAt(x, z); wood = g === 1 ? 1 : 0; kind = g === 4 ? 'beach' : g === 0 ? 'field' : 'grass'; return { kind: wood ? 'forest' : kind, h, slope, wood };
  } else if (REGION.id === 'caribbean') { wood = smooth(2.6, 4.5, h) * smooth(2.2, 1.6, slope) * (1 - smooth(0.3, 0.5, b) * smooth(90, 40, h) * smooth(0.5, 0.3, slope)); kind = slope > 1.7 ? 'rock' : 'grass'; }
  else if (REGION.id === 'mediterranean') { wood = smooth(0, 0.4, b) * smooth(1.05, 0.7, slope) * smooth(4, 12, h) * 0.8; kind = slope > 0.85 ? 'rock' : a > 0.05 && slope > 0.12 && slope < 0.6 && h < 190 ? 'field' : 'scrub'; }
  else if (REGION.id in REALMS) { ({ kind, wood } = REALMS[REGION.id as RealmId].cover({ x, z, h, slope, a, b })); return { kind, h, slope, wood }; }
  if (h < 2.4 && slope < 0.22) kind = 'beach'; else if (wood > 0.5) kind = 'forest';
  return { kind, h, slope, wood };
}
/** Denmark keeps the distance to the shore where other regions keep their rivers. */
const shore = (x: number, z: number) => { const g = LAND!, i = Math.min(g.n - 1, Math.max(0, Math.floor((x + g.half) / g.cell))), j = Math.min(g.n - 1, Math.max(0, Math.floor((z + g.half) / g.cell))); return g.flow[j * g.n + i]; };
