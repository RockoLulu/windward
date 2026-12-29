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
  const c = heap(i, j, dx, dz, cover); return !c || hidden(c) ? null : c;
}
/** Not where a mountain stands. */
const hidden = ({ x, z, r, base }: Cumulus) => Math.max(terrainHeight(x, z), terrainHeight(x + r, z), terrainHeight(x - r, z), terrainHeight(x, z + r), terrainHeight(x, z - r)) > base - 120;
function heap(i: number, j: number, dx: number, dz: number, cover: number): Cumulus | null {
  const h = hash2(i, j, 211); if (h > 0.8 * smooth(0.08, 0.6, cover) * (1 - smooth(0.7, 0.9, cover))) return null; const s = hash2(i, j, 213), r = lerp(150, 430, s * s);
  return { x: (i + 0.2 + 0.6 * hash2(i, j, 214)) * CELL + dx, z: (j + 0.2 + 0.6 * hash2(i, j, 215)) * CELL + dz, base: 960 + 170 * hash2(i, j, 216), r, tall: clamp(r * lerp(0.5, 0.95, hash2(i, j, 217)), 90, 380), seed: h * 1000 + s };
}
/** How fast the squares of the sky go, compared with the gusts: for the picture and for whoever flies under them. */
export const SKY = 1.3;
/** The cover as the clouds are laid out for it: in steps, so that they do not come and go all the time. */
export const coverOf = (cloud: number) => Number(cloud.toFixed(1));

/** Cover that brings the sky as many columns as it can hold: over sand they do not wait for a cloud to be seen. */
export const DRY = 0.55;

/** How far a cloud has come: how much of it there is to be seen, whether it is falling apart (0..1), and how strongly the air under it rises, 0..1. */
export interface Stage { grown: number; fading: number; lift: number }
/**
 * Every square of the sky grows a cloud, keeps it for a while and loses it again, within half an hour or so and each in its own time. The air rises before there is
 * much to be seen and stops while the cloud still stands there in rags: whoever looks for lift takes the young ones with a clear edge.
 */
export function stage(i: number, j: number, t: number, out: Stage = { grown: 1, fading: 0, lift: 1 }): Stage {
  const q = t / (1500 + 900 * hash2(i, j, 218)) + hash2(i, j, 219), u = q - Math.floor(q); out.grown = smooth(0.01, 0.15, u) * (1 - smooth(0.93, 0.98, u)); out.fading = smooth(0.78, 0.96, u); out.lift = smooth(0, 0.06, u) * (1 - smooth(0.76, 0.86, u)); return out;
}
const NOW: Stage = { grown: 1, fading: 0, lift: 1 };

/** Air that rises under a cloud: `up` in m/s with the sink around it, and how far one is inside, 0..1. */
export interface Thermal { up: number; inside: number }
/** Seconds ago, and what warm ground a cloud went over then still gives it: columns live on for a while where they have been carried out over the water. */
const FED = [[0, 1], [40, 0.95], [85, 0.75], [140, 0.4]] as const;
/** Half the width of the rising air under a cloud, metres. */
export const column = (c: Cumulus) => 110 + 0.38 * c.r;
/** Strongest lift in the middle, m/s, over warm land at noon. */
export const vigour = (c: Cumulus) => lerp(3, 4.7, smooth(150, 400, c.r));
/** How well the ground it came over feeds a cloud, 0..1. `gx`, `gz` is how fast the clouds go, m/s, `land` how much of the ground at a place is dry. */
export function fed(c: Cumulus, gx: number, gz: number, land: (x: number, z: number) => number): number {
  const R = column(c); let o = 0; for (const [t, w] of FED) { const X = c.x - gx * t, Z = c.z - gz * t; let dry = 2 * land(X, Z); for (let n = 0; n < 6; n++) dry += land(X + Math.cos(n * 1.047) * R * 1.5, Z + Math.sin(n * 1.047) * R * 1.5); o = Math.max(o, w * smooth(0, 0.5, dry / 8)); if (o > 0.99) break; } return o;
}
/**
 * Lift under the clouds that are to be seen, a pure function of place and time. `sun` 0..1 is how strongly the ground is heated, `land` how much
 * of the ground at a place is dry, `gx`, `gz` how fast the clouds go, m/s, `above` the height over the ground. `t` is the time that makes clouds come and go. Broad in the middle, steep at the edge. It begins near the ground, is full from 300 m on and ends in the cloud; around each column the air comes down again.
 */
export function thermals(x: number, h: number, above: number, z: number, dx: number, dz: number, gx: number, gz: number, cover: number, sun: number, land: (x: number, z: number) => number, out: Thermal, t?: number): Thermal {
  out.up = out.inside = 0; if (sun <= 0 || above < 5) return out; const i0 = Math.floor((x - dx) / CELL), j0 = Math.floor((z - dz) / CELL), low = smooth(10, 260, above);
  for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) {
    const c = heap(i, j, dx, dz, cover); if (!c) continue; const R = column(c), q = ((x - c.x) ** 2 + (z - c.z) ** 2) / (R * R); if (q > 7 || hidden(c)) continue;
    const e = (1 - smooth(c.base + 0.25 * c.tall, c.base + 0.8 * c.tall, h)) * lerp(0.25, 1, fed(c, gx, gz, land)) * (t === undefined ? 1 : stage(i, j, t, NOW).lift); out.up += vigour(c) * (Math.exp(-(q ** 1.5)) - 0.16 * q * Math.exp(-0.55 * q)) * e; out.inside = Math.max(out.inside, Math.exp(-q * 0.6) * Math.min(1, e * 2));
  }
  // What goes up in one place comes down everywhere else.
  out.up = (out.up * low - 0.22 * low * smooth(0.1, 0.4, cover) * (1 - out.inside)) * sun; out.inside *= low * sun; return out;
}
