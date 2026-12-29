import { type Grid, vnoise } from './landform.ts';
import { clamp, smooth } from './math.ts';

/**
 * Sand and layered rock finer than a land grid can hold, for regions whose grid carries in `flow` what the ground is made of:
 * 1 where dunes stand at full height, 0 on hard flat ground, -1 on rock. The same sums are in DUNES_GLSL; keep them alike.
 */
/** Where the wind that built them blows to, as a unit vector: from the west-south-west. */
export const DRIFT = [0.966, -0.259] as const;
/** Height of the tallest crests, metres from one to the next, the share of that which climbs, and the slope at which sand slides. */
export const DUNE = { high: 62, wave: 440, climb: 0.72, slip: 0.62 };

/** Height of the sand above the ground it lies on. `k` 0..1: how much of it there is. */
export function dune(x: number, z: number, k: number): number {
  if (k <= 0) return 0; const u = x * DRIFT[0] + z * DRIFT[1], f = fold(u / DUNE.wave + 0.72 * vnoise(x / 1150, z / 1150, 11) + 0.22 * vnoise(x / 370, z / 370, 12)), a = DUNE.high * k * (0.6 + 0.4 * vnoise(x / 640, z / 640, 13)), q = f / DUNE.climb;
  const h = f < DUNE.climb ? a * q * q * (1.9 - 0.9 * q) : Math.max(0, a - DUNE.slip * DUNE.wave * (f - DUNE.climb));
  // Smaller ones ride up the backs of the great ones, but not down their lee.
  const g = fold(u / 57 + 0.8 * vnoise(x / 150, z / 150, 14) + 0.3 * vnoise(x / 47, z / 47, 15)), b = 3.1 * k * smooth(0.02, 0.2, f) * smooth(DUNE.climb, 0.6, f) * (0.5 + 0.5 * vnoise(x / 210, z / 210, 16)), p = g / 0.78;
  return h + (g < 0.78 ? b * p * p * (1.9 - 0.9 * p) : b * Math.max(0, 1 - (g - 0.78) / 0.15));
}
const fold = (v: number) => v - Math.floor(v);
/** Rock of hard and soft beds: hard ones stand out as steps, `s` is the slope. */
export function beds(x: number, z: number, h: number, s: number): number {
  const t = (h + 5 * vnoise(x / 420, z / 420, 17)) / 19, f = t - Math.floor(t); return 19 * (smooth(0.32, 0.68, f) - f) * smooth(0.35, 0.9, s) * smooth(4, 14, h);
}
/** What a grid with such ground adds to its height `h`: `m` is its make-up, `s` its slope, `calm` 0 on an airfield. */
export function laid(x: number, z: number, h: number, m: number, s: number, calm: number): number {
  return m > 0 ? dune(x, z, m * calm) : m < 0 ? beds(x, z, h, s) * -m * calm : 0;
}
/** Make-up of the ground at a point, smoothed as the heights are. */
export function madeOf(g: Grid, x: number, z: number): number {
  const n = g.n, F = g.flow; let u = (x + g.half) / g.cell, v = (z + g.half) / g.cell; u -= Math.floor(u / (2 * n)) * 2 * n; if (u >= n) u = 2 * n - u; v -= Math.floor(v / (2 * n)) * 2 * n; if (v >= n) v = 2 * n - v;
  const i = clamp(Math.floor(u), 0, n - 1), j = clamp(Math.floor(v), 0, n - 1), f = u - i - 0.5, w = v - j - 0.5, i0 = i > 0 ? i - 1 : 0, i2 = i < n - 1 ? i + 1 : i, J = j * n, J0 = j > 0 ? J - n : J, J2 = j < n - 1 ? J + n : J;
  const a0 = 0.5 * (0.5 - f) * (0.5 - f), a1 = 0.75 - f * f, a2 = 0.5 * (0.5 + f) * (0.5 + f), b0 = 0.5 * (0.5 - w) * (0.5 - w), b1 = 0.75 - w * w, b2 = 0.5 * (0.5 + w) * (0.5 + w);
  return (F[J0 + i0] * a0 + F[J0 + i] * a1 + F[J0 + i2] * a2) * b0 + (F[J + i0] * a0 + F[J + i] * a1 + F[J + i2] * a2) * b1 + (F[J2 + i0] * a0 + F[J2 + i] * a1 + F[J2 + i2] * a2) * b2;
}

const f1 = (v: number) => v.toFixed(4);
/** Value noise out of the table that the physics reads too. */
export const DOTS_GLSL = /* glsl */ `float dots(vec2 p, float s) { p += s * vec2(37.4, 91.7); vec2 i = floor(p), f = p - i, u = f * f * (3.0 - 2.0 * f); ivec2 a = ivec2(i) & 255, b = (a + 1) & 255;
  return mix(mix(texelFetch(uDots, a, 0).r, texelFetch(uDots, ivec2(b.x, a.y), 0).r, u.x), mix(texelFetch(uDots, ivec2(a.x, b.y), 0).r, texelFetch(uDots, b, 0).r, u.x), u.y); }`;
/** Needs dots(). `slopeOf` gives the dunes' gradient as well, for light on their crests. */
export const DUNES_GLSL = /* glsl */ `
vec3 dots3(vec2 p, float s) { p += s * vec2(37.4, 91.7); vec2 i = floor(p), f = p - i, u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f); ivec2 a = ivec2(i) & 255, b = (a + 1) & 255;
  float A = texelFetch(uDots, a, 0).r, B = texelFetch(uDots, ivec2(b.x, a.y), 0).r, C = texelFetch(uDots, ivec2(a.x, b.y), 0).r, D = texelFetch(uDots, b, 0).r, k = A - B - C + D; return vec3(A + (B - A) * u.x + (C - A) * u.y + k * u.x * u.y, du * vec2(B - A + k * u.y, C - A + k * u.x)); }
/** xy: gradient, z: height, w: 1 on a slip face. */
vec4 dunes(vec2 p, float k) {
  if (k <= 0.0) return vec4(0.0); const vec2 D = vec2(${f1(DRIFT[0])}, ${f1(DRIFT[1])}); float u = dot(p, D); vec3 n1 = dots3(p / 1150.0, 11.0), n2 = dots3(p / 370.0, 12.0), n3 = dots3(p / 640.0, 13.0);
  float f = fract(u / ${f1(DUNE.wave)} + 0.72 * n1.x + 0.22 * n2.x), a = ${f1(DUNE.high)} * k * (0.6 + 0.4 * n3.x), q = f / ${f1(DUNE.climb)}, lee = step(${f1(DUNE.climb)}, f), h, dh, da; vec2 F = D / ${f1(DUNE.wave)} + n1.yz * (0.72 / 1150.0) + n2.yz * (0.22 / 370.0), dA = n3.yz * (${f1(DUNE.high * 0.4)} * k / 640.0);
  if (lee < 0.5) { da = q * q * (1.9 - 0.9 * q); h = a * da; dh = a * (3.8 * q - 2.7 * q * q) / ${f1(DUNE.climb)}; } else { h = a - ${f1(DUNE.slip * DUNE.wave)} * (f - ${f1(DUNE.climb)}); da = step(0.0, h); dh = -${f1(DUNE.slip * DUNE.wave)} * da; lee = da; h = max(0.0, h); }
  vec2 g = dh * F + da * dA; vec3 m1 = dots3(p / 150.0, 14.0), m2 = dots3(p / 47.0, 15.0);
  float e = fract(u / 57.0 + 0.8 * m1.x + 0.3 * m2.x), b = 3.1 * k * smoothstep(0.02, 0.2, f) * smoothstep(${f1(DUNE.climb)}, 0.6, f) * (0.5 + 0.5 * dots(p / 210.0, 16.0)), r = e / 0.78, de; vec2 E = D / 57.0 + m1.yz * (0.8 / 150.0) + m2.yz * (0.3 / 47.0);
  if (e < 0.78) { h += b * r * r * (1.9 - 0.9 * r); de = b * (3.8 * r - 2.7 * r * r) / 0.78; } else { h += b * max(0.0, 1.0 - (e - 0.78) / 0.15); de = e < 0.93 ? -b / 0.15 : 0.0; lee = max(lee, e < 0.93 ? min(1.0, b * 0.5) : 0.0); }
  return vec4(g + de * E, h, lee); }
float beds(vec2 p, float h, float s) { float t = (h + 5.0 * dots(p / 420.0, 17.0)) / 19.0, f = fract(t); return 19.0 * (smoothstep(0.32, 0.68, f) - f) * smoothstep(0.35, 0.9, s) * smoothstep(4.0, 14.0, h); }
float laid(vec2 p, float h, float m, float s, float calm) { return m > 0.0 ? dunes(p, m * calm).z : m < 0.0 ? beds(p, h, s) * -m * calm : 0.0; }`;
