import { clamp, lerp, smooth } from './math.ts';
import type { Grid } from './landform.ts';
import type { RegionId } from './world.ts';

/**
 * A grass airfield. The ground of the flat part is a plane, in the physics and in the picture; round it the land runs back into its own shape.
 * Places on it are given along the strip (metres from its middle, in the direction `h`) and across (positive on the side of the hangar).
 */
export interface Airstrip { /** Place it is called after. */ name: string; x: number; z: number; /** Bearing of the strip, radians. */ h: number; /** Height of the middle, metres, and rise per metre along the strip. */ y: number; slope: number; /** Hangar to starboard (1) or to port (-1) of `h`. */ side: 1 | -1; /** Mown grass. */ length: number; width: number }
const A = (name: string, x: number, z: number, deg: number, y: number, slope: number, side: 1 | -1): Airstrip => ({ name, x, z, h: (deg * Math.PI) / 180, y, slope, side, length: 700, width: 36 });
/** All of them are made up, also those on the Schlei, whose real airfields are elsewhere. The first of a region is where newcomers start. */
export const AIRSTRIPS: Record<RegionId, Airstrip[]> = {
  sweden: [A('Långö', 3998, 2054, 20, 7, -0.0072, -1), A('Yttre Vindö', -3410, 1930, 145, 6.6, -0.0047, 1)],
  norway: [A('Høgheia', -2568, -3828, 105, 634, 0.0098, -1), A('Nesheia', 2980, 316, 120, 605.8, 0.018, -1)],
  denmark: [A('Vesterland', -2476, 344, 15, 4.9, 0.0015, -1), A('Klintø', 3792, 916, 70, 5.7, 0.0035, -1)],
  caribbean: [A('Saint Elmo', -2542, -1430, 150, 37.6, -0.018, 1), A('Frigate Island', 3342, -4066, 85, 31.3, -0.018, -1)],
  mediterranean: [A('Nea Fotia', -3882, 2538, 165, 155.7, 0.0013, -1), A('Monte Averno', -3862, -2358, 90, 73.4, -0.01, -1)],
  schlei: [A('Ulsnis', -6204, 1796, 150, 25.7, -0.0025, -1), A('Brodersby', -9372, 2020, 70, 42.5, -0.0037, 1), A('Schwansen', 5732, 8740, 155, 29.9, -0.0114, 1)],
};
/** Where things stand, along and across. */
export const HANGAR = [-170, 50] as const, SOCK = [70, 36] as const, CIRCLE = [0, 30] as const;
/** Half the length and width of the flat part, how far its middle lies towards the hangar, and the width of the bank around it. */
export const FLAT = { long: 390, wide: 45, off: 17, bank: 110, calm: 40 };

/** A place on the field in the world. */
export function spot(s: Airstrip, along: number, across: number) { const fx = Math.sin(s.h), fz = -Math.cos(s.h), w = across * s.side; return { x: s.x + fx * along - fz * w, z: s.z + fz * along + fx * w }; }
/** Along and across from the middle of the strip. */
export function onStrip(s: Airstrip, x: number, z: number): [along: number, across: number] { const fx = Math.sin(s.h), fz = -Math.cos(s.h), dx = x - s.x, dz = z - s.z; return [dx * fx + dz * fz, (dz * fx - dx * fz) * s.side]; }
/** Metres outside the flat part, 0 on it. */
function outside(s: Airstrip, x: number, z: number, more = 0) { const [d, w] = onStrip(s, x, z); return Math.hypot(Math.max(0, Math.abs(d) - FLAT.long - more), Math.max(0, Math.abs(w - FLAT.off) - FLAT.wide - more)); }
const far = (s: Airstrip, x: number, z: number) => Math.abs(x - s.x) > 620 || Math.abs(z - s.z) > 620;

/** The land with the field in it. Shores stay where they are. */
export function levelled(l: readonly Airstrip[], x: number, z: number, h: number, more = 0): number {
  for (const s of l) { if (far(s, x, z)) continue; const e = outside(s, x, z, more); if (e < FLAT.bank) return lerp(h, s.y + s.slope * clamp(onStrip(s, x, z)[0], -FLAT.long - more, FLAT.long + more), (1 - smooth(0, FLAT.bank, e)) * smooth(0.1, 0.9, h)); } return h;
}
/** Levels a height grid; its points are smoothed over their neighbours, so the plane is laid a little larger. */
export function level(g: Grid, l: readonly Airstrip[]) {
  for (const s of l) for (let j = Math.max(0, Math.floor((s.z - 620 + g.halfZ) / g.cell)), e = Math.min(g.rows, Math.ceil((s.z + 620 + g.halfZ) / g.cell)); j < e; j++) for (let i = Math.max(0, Math.floor((s.x - 620 + g.half) / g.cell)), f = Math.min(g.n, Math.ceil((s.x + 620 + g.half) / g.cell)); i < f; i++) { const k = j * g.n + i; g.h[k] = levelled([s], g.pos(i), g.posZ(j), g.h[k], g.cell * 1.5); }
}
/** How much of the ledges and knolls is left: none on the field. The same sum is in LAND_GLSL. */
export function broken(l: readonly Airstrip[], x: number, z: number): number { let k = 1; for (const s of l) if (!far(s, x, z)) k = Math.min(k, smooth(0, FLAT.calm, outside(s, x, z))); return k; }
/** For the shader: middle and direction of each field, then half its length and the side of the hangar; empty ones have no length. */
export const STRIP_GLSL = /* glsl */ `uniform vec4 uStrips[3]; uniform vec2 uStripL[3];
float broken(vec2 p) { float k = 1.0; for (int i = 0; i < 3; i++) if (uStripL[i].x > 0.0) { vec2 d = p - uStrips[i].xy, f = uStrips[i].zw; float w = (d.y * f.x - d.x * f.y) * uStripL[i].y; k = min(k, smoothstep(0.0, ${FLAT.calm.toFixed(1)}, length(max(vec2(abs(dot(d, f)) - uStripL[i].x, abs(w - ${FLAT.off.toFixed(1)}) - ${FLAT.wide.toFixed(1)}), 0.0)))); } return k; }`;
export const stripUniforms = (l: readonly Airstrip[]) => ({ uStrips: { value: Float32Array.from([0, 1, 2].flatMap((i) => (l[i] ? [l[i].x, l[i].z, Math.sin(l[i].h), -Math.cos(l[i].h)] : [0, 0, 0, 0]))) }, uStripL: { value: Float32Array.from([0, 1, 2].flatMap((i) => (l[i] ? [FLAT.long, l[i].side] : [0, 1]))) } });
