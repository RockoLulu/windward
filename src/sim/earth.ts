import { TAU, clamp, smooth, wrap } from './math.ts';
import type { RegionId } from './world.ts';

/**
 * The small earth: where the regions lie and how one gets from one to the next. All of it is one flat chart in metres, x to the east and z to the
 * south as in every region, joined up at its left and right edge; over a pole one comes out half way round, heading the other way.
 * Seas are shrunk and bent until each leg is an afternoon's sail; latitude and longitude are those of the real places, bent to fit in between.
 */
export const ROUND = 76000;
/** The poles, as lines on the chart. */
export const POLE_N = -44000, POLE_S = 122000;

export interface Place {
  /** Middle of the region on the chart. */ x: number; z: number;
  /** Where that is on a globe, degrees. */ lat: number; lon: number;
  /** Half the width and height of the region proper. */ half: [x: number, z: number];
  /** Where its land ends towards the west, east, north and south, metres from the middle. */ land: [w: number, e: number, n: number, s: number];
  /** Sides with open sea. */ open: string;
}
const at = (x: number, z: number, lat: number, lon: number, open: string, land: Place['land'], half: Place['half'] = [5120, 5120]): Place => ({ x: x * 1000, z: z * 1000, lat, lon, open, land, half });
export const EARTH: Record<RegionId, Place> = {
  sweden: at(20, 22, 59.3, 18.8, 'nesw', [5200, 5200, 5200, 5200]),
  norway: at(0, 0, 62, 5.6, 'w', [6500, 8000, 8000, 8000]),
  denmark: at(-10, 22, 55.8, 10.8, 'nes', [8000, 6500, 7000, 7000]),
  caribbean: at(-28, 8, 14.8, -61, 'nesw', [6400, 6600, 7900, 7800]),
  mediterranean: at(8, 74, 38, 19.5, 'esw', [6400, 7400, 8000, 7400]),
  schlei: at(-26.5, 54, 54.6, 9.8, 'e', [20600, 20400, 14200, 14200], [19200, 12800]),
  arctic: at(0, -24, 78.4, 15, 'w', [6500, 8000, 8000, 8000]),
  antarctic: at(9, 104, -68.6, 1, 'nw', [6500, 8000, 6500, 8000]),
  desert: at(31, 88, 24, 37, 'sw', [6500, 8000, 8000, 6600]),
};
const IDS = Object.keys(EARTH) as RegionId[];
export interface Point { x: number; z: number }
export interface LatLon { lat: number; lon: number }

/** The shorter way round. */
const round = (dx: number) => dx - Math.round(dx / ROUND) * ROUND;
/** Middle of region `b` in the coordinates of region `a`. */
export const offset = (a: RegionId, b: RegionId): Point => ({ x: round(EARTH[b].x - EARTH[a].x), z: EARTH[b].z - EARTH[a].z });
/** A point of a region on the chart, x within the chart. */
export const onChart = (r: RegionId, x: number, z: number): Point => { const v = EARTH[r].x + x; return { x: v - Math.floor(v / ROUND + 0.5) * ROUND, z: EARTH[r].z + z }; };
/** A point on the chart in the coordinates of a region, by the shorter way. */
export const fromChart = (r: RegionId, p: Point): Point => ({ x: round(p.x - EARTH[r].x), z: p.z - EARTH[r].z });
/** Metres outside the region's square; 0 inside. */
export function outside(r: RegionId, x: number, z: number): number { const [a, b] = EARTH[r].half, u = Math.max(0, Math.abs(x) - a), v = Math.max(0, Math.abs(z) - b); return Math.sqrt(u * u + v * v); }

/** Degrees of latitude to a metre within a region; the seas between take up what is left. */
const DEGREE = 6e-5;
const own = (p: Place, dx: number, dz: number): [number, number] => [p.lat - dz * DEGREE, p.lon + (dx * DEGREE) / Math.cos((p.lat * Math.PI) / 180)];
/** Latitude and longitude of a point in a region's coordinates, degrees, however far out it lies. Longitude within ±180. */
export function toEarth(r: RegionId, x: number, z: number): LatLon {
  const cx = EARTH[r].x + x, cz = EARTH[r].z + z; let lat = 0, lon = 0, sum = 0;
  // Every region pulls the more the nearer it is, and alone inside itself. Those a whole turn away count as such, so that the far side of the globe lies between them.
  for (const id of IDS) { const p = EARTH[id]; for (let k = Math.floor((cx - p.x) / ROUND) - 1; k < Math.floor((cx - p.x) / ROUND) + 3; k++) { const dx = cx - p.x - k * ROUND, dz = cz - p.z, d = outside(id, dx, dz), [a, o] = own(p, dx, dz); if (d === 0) return { lat: a, lon: wrap(((o + k * 360) * Math.PI) / 180) * (180 / Math.PI) }; const w = 1 / (d * d * d); lat += clamp(a, -88, 88) * w; lon += (o + k * 360) * w; sum += w; } }
  lat /= sum; const up = smooth(-34500, POLE_N, cz), down = smooth(113500, POLE_S, cz); lat += (90 - lat) * up + (-90 - lat) * down; return { lat, lon: wrap((lon / sum / 180) * Math.PI) * (180 / Math.PI) };
}
/** The way back: a place on the globe in a region's coordinates. Exact inside every region, a good guess at sea. */
export function fromEarth(r: RegionId, { lat, lon }: LatLon): Point {
  // Nobody asks for this often, so the nearest region answers, and a few steps downhill do the rest.
  let best = r, bd = 1e9; const off = (p: LatLon) => { const d = ((((p.lon - lon) % 360) + 540) % 360) - 180; return [p.lat - lat, d * Math.cos((lat * Math.PI) / 180)]; };
  for (const id of IDS) { const [a, b] = off(EARTH[id]), d = a * a + b * b; if (d < bd) { bd = d; best = id; } }
  const p = EARTH[best], c = Math.cos((p.lat * Math.PI) / 180), d = ((((lon - p.lon) % 360) + 540) % 360) - 180; let x = (d * c) / DEGREE, z = (p.lat - lat) / DEGREE;
  if (outside(best, x, z) > 0) { x = clamp(x, -30000, 30000); z = clamp(z, -30000, 30000); let e = 1e9, h = 6000; for (let i = 0; i < 400 && h > 0.5; i++) { let bx = x, bz = z; for (const [u, v] of [[0, 0], [h, 0], [-h, 0], [0, h], [0, -h], [h, h], [h, -h], [-h, h], [-h, -h]]) { const [q, s] = off(toEarth(best, x + u, z + v)), g = q * q + s * s; if (g < e) { e = g; bx = x + u; bz = z + v; } } if (bx === x && bz === z) h /= 2; x = bx; z = bz; } }
  const o = offset(r, best); return { x: round(x + o.x), z: z + o.z };
}

export interface Crossing {
  from: RegionId; to: RegionId;
  /** Where the coast of the one is left and that of the other reached, both in the coordinates of `from`. Between them lies nothing but water. */
  out: Point; into: Point;
  /** The other region's middle, in the same coordinates. */ mid: Point;
  /** Bearing from `out` to `into`, radians, and metres between them. */ course: number; water: number;
}
/** Neighbours and the way out of either harbour water, in kilometres from each one's own middle. */
const WAYS: [RegionId, Point2, RegionId, Point2][] = [
  ['norway', [-7.6, -1.6], 'arctic', [-7.6, 3.6]], ['norway', [-7.6, 2.4], 'denmark', [2.6, -7.9]], ['norway', [-7.6, 1.2], 'caribbean', [6.6, -5.4]],
  ['denmark', [6.8, -1.6], 'sweden', [-5.6, 0.6]], ['denmark', [0.4, 7.9], 'schlei', [16.6, -13.4]], ['caribbean', [-7, 1.8], 'sweden', [5.8, -2.6]],
  ['schlei', [20.6, 1.2], 'mediterranean', [-7, -0.8]], ['mediterranean', [7.4, 0.4], 'desert', [-7, -1]], ['mediterranean', [1.6, 7.8], 'antarctic', [-0.6, -7.4]],
  ['desert', [-2.4, 7.4], 'antarctic', [2.2, -7.4]],
];
type Point2 = [x: number, z: number];
const leg = (a: RegionId, p: Point2, b: RegionId, q: Point2): Crossing => { const mid = offset(a, b), out = { x: p[0] * 1000, z: p[1] * 1000 }, into = { x: mid.x + q[0] * 1000, z: mid.z + q[1] * 1000 }, dx = into.x - out.x, dz = into.z - out.z; return { from: a, to: b, out, into, mid, course: ((Math.atan2(dx, -dz) % TAU) + TAU) % TAU, water: Math.hypot(dx, dz) }; };
export const CROSSINGS_FROM = Object.fromEntries(IDS.map((id) => [id, WAYS.flatMap(([a, p, b, q]) => (a === id ? [leg(a, p, b, q)] : b === id ? [leg(b, q, a, p)] : []))])) as Record<RegionId, Crossing[]>;
export const crossing = (a: RegionId, b: RegionId): Crossing | null => CROSSINGS_FROM[a].find((c) => c.to === b) ?? null;
/** The legs from one region to another, fewest metres of open water; empty from a region to itself. */
export function passage(a: RegionId, b: RegionId): Crossing[] {
  const done = new Map<RegionId, { d: number; way: Crossing[] }>([[a, { d: 0, way: [] }]]), open = new Set<RegionId>([a]);
  while (open.size) { const id = [...open].sort((p, q) => done.get(p)!.d - done.get(q)!.d)[0], here = done.get(id)!; open.delete(id); if (id === b) return here.way; for (const c of CROSSINGS_FROM[id]) { const d = here.d + c.water + 9000, o = done.get(c.to); if (!o || d < o.d) { done.set(c.to, { d, way: [...here.way, c] }); open.add(c.to); } } }
  return [];
}
/** Region somebody at sea will come to: the nearest, those ahead counting as nearer than those astern. `course` in radians, null when lying still. */
export function nearest(r: RegionId, x: number, z: number, course: number | null = null, but: RegionId | null = null): { id: RegionId; d: number; mid: Point } {
  let best = { id: r, d: 1e9, mid: { x: 0, z: 0 } }, least = 1e9;
  for (const id of IDS) { if (id === but) continue; const o = offset(r, id), dx = round(x - o.x), dz = z - o.z, d = outside(id, dx, dz), off = course === null ? 0 : Math.abs(wrap(Math.atan2(-dx, dz) - course)), k = d * (1 + 0.9 * smooth(0.5, 2.2, off)); if (k < least) { least = k; best = { id, d, mid: { x: x - dx, z: z - dz } }; } }
  return best;
}
/** Metres from the land of a region, which on some sides goes on past its square; 0 within that. */
export function clear(r: RegionId, x: number, z: number): number { const [w, e, n, s] = EARTH[r].land, u = Math.max(0, -x - w, x - e), v = Math.max(0, -z - n, z - s); return Math.sqrt(u * u + v * v); }
/** The land nearest to a point, seen from region `r`, with its middle in the same coordinates; `but` one of them. */
export function landfall(r: RegionId, x: number, z: number, but: RegionId | null = null): { id: RegionId; d: number; mid: Point } {
  let best = { id: r, d: 1e9, mid: { x: 0, z: 0 } }; for (const id of IDS) { if (id === but) continue; const o = offset(r, id), dx = round(x - o.x), dz = z - o.z, d = clear(id, dx, dz); if (d < best.d) best = { id, d, mid: { x: x - dx, z: z - dz } }; } return best;
}
/** For somebody who has just passed a pole: they go on half way round the earth, heading the other way. The place, in the old coordinates, that the middle of the same region has in the new ones; null short of the poles. */
export const overPole = (r: RegionId, x: number, z: number): Point | null => { const c = EARTH[r].z + z, p = c < POLE_N ? POLE_N : c > POLE_S ? POLE_S : null; return p === null ? null : { x: x + round(x + ROUND / 2), z: 2 * (p - EARTH[r].z) }; };
/** The gate to a region's waters nearest to a point, both in its own coordinates. */
export const gate = (r: RegionId, x: number, z: number): Point => CROSSINGS_FROM[r].reduce((a, c) => (Math.hypot(c.out.x - x, c.out.z - z) < Math.hypot(a.x - x, a.z - z) ? c.out : a), CROSSINGS_FROM[r][0].out);

// ------------------------------------------------------------ the picture of it
/**
 * Where the regions stand on the globe one turns in the menu and on the chart. At their real places five of them would lie on top of each other, and much too small for a thumb:
 * here they are spread out, so that every crossing still leaves and arrives in about its true direction. `size`: half the width of the region, degrees.
 */
export const GLOBE: Record<RegionId, LatLon & { size: number }> = {
  sweden: { lat: 8, lon: 132, size: 10 }, norway: { lat: 51, lon: 11, size: 10 }, denmark: { lat: 21, lon: -6, size: 10 }, caribbean: { lat: 40, lon: -120, size: 10 }, mediterranean: { lat: -17, lon: 14, size: 10 },
  schlei: { lat: -6, lon: -17, size: 13.5 }, arctic: { lat: 77, lon: 20, size: 10 }, antarctic: { lat: -67, lon: 18, size: 10 }, desert: { lat: -38, lon: 56, size: 10 },
};
const RAD = Math.PI / 180;
/** Point of a region on that globe, also far out at sea: where the picture of the region has it, and between the regions drawn towards all of them. */
export function onGlobe(r: RegionId, x: number, z: number): LatLon {
  const cx = EARTH[r].x + x, cz = EARTH[r].z + z, q = [0, 0, 0];
  for (const id of IDS) {
    // Past its edge a region's own scale is far too large for the shrunken sea: it goes on at a quarter of it.
    const p = EARTH[id], g = GLOBE[id], [a, b] = p.half, k = (g.size * RAD) / a, dx = round(cx - p.x), dz = cz - p.z, d = outside(id, dx, dz), u0 = clamp(dx, -a, a), v0 = clamp(dz, -b, b), u = (u0 + (dx - u0) * 0.25) * k, v = (v0 + (dz - v0) * 0.25) * k, up = Math.sqrt(Math.max(0.05, 1 - u * u - v * v));
    const s = Math.sin(g.lat * RAD), c = Math.cos(g.lat * RAD), S = Math.sin(g.lon * RAD), C = Math.cos(g.lon * RAD), e = u, f = -v, w = 1 / (d * d * d + 1), V = [c * C * up - S * e - s * C * f, s * up + c * f, -c * S * up - C * e + s * S * f];
    if (d === 0) { q[0] = V[0]; q[1] = V[1]; q[2] = V[2]; break; } for (let i = 0; i < 3; i++) q[i] += V[i] * w;
  }
  return { lat: Math.atan2(q[1], Math.hypot(q[0], q[2])) / RAD, lon: Math.atan2(-q[2], q[0]) / RAD };
}
