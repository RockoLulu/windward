import * as THREE from 'three';
import { clamp, hash2, lerp, smooth, vnoise } from '../sim/math.ts';
import { Shape, blend, hex, type RGB } from './animalShapes.ts';
import { Extra, join } from './camels.ts';

type P3 = [number, number, number];
/** A cone with round ends: both centres and radii, how much wider than high, and how softly it grows out of what came before. */
type Bone = [ax: number, ay: number, az: number, ar: number, bx: number, by: number, bz: number, br: number, wide: number, soft: number];
const FUR = hex(0xcac0a8), YELLOW = hex(0xa58e5e), SHADE = hex(0x7d6c4b), BLACK = hex(0x141416), LIP = hex(0x2a2625);
/** Rump and barrel, the heavy shoulders, the long neck that slopes down to a flat skull. */
const TRUNK: Bone[] = [
  [-0.82, 0.99, 0, 0.315, -0.5, 0.985, 0, 0.375, 0.98, 0.1], [-0.5, 0.985, 0, 0.375, 0.1, 0.945, 0, 0.385, 1.02, 0.12], [0.1, 0.945, 0, 0.385, 0.5, 1.0, 0, 0.365, 1, 0.12], [0.5, 1.03, 0, 0.35, 0.74, 1.06, 0, 0.275, 0.98, 0.12], [0.74, 1.06, 0, 0.262, 1.22, 1.115, 0, 0.162, 0.95, 0.1], [-1.06, 1.02, 0, 0.075, -1.17, 0.93, 0, 0.045, 1, 0.07],
];
const NECK = [TRUNK[3], TRUNK[4]];
const HEAD: Bone[] = [[1.2, 1.12, 0, 0.152, 1.4, 1.135, 0, 0.122, 1.06, 0.06], [1.32, 1.085, 0.05, 0.095, 1.42, 1.07, 0.045, 0.08, 1, 0.05], [1.4, 1.115, 0, 0.1, 1.645, 1.068, 0, 0.056, 0.98, 0.06], [1.42, 1.045, 0, 0.066, 1.63, 1.018, 0, 0.031, 1.25, 0.022], [1.655, 1.078, 0, 0.044, 1.69, 1.076, 0, 0.034, 1.05, 0.02], [1.435, 1.172, 0.052, 0.034, 1.47, 1.16, 0.05, 0.026, 1, 0.035]];
const BASE = [HEAD[0]];
const EAR: Bone[] = [[1.262, 1.235, 0.098, 0.03, 1.255, 1.268, 0.112, 0.034, 1, 0.03]];
const FORE: Bone[] = [[0.42, 1.12, 0.14, 0.19, 0.6, 0.86, 0.205, 0.185, 0.85, 0.12], [0.6, 0.86, 0.205, 0.178, 0.53, 0.52, 0.215, 0.13, 0.95, 0.1], [0.53, 0.52, 0.215, 0.13, 0.565, 0.17, 0.21, 0.098, 1.05, 0.07], [0.575, 0.1, 0.21, 0.092, 0.75, 0.065, 0.205, 0.075, 1.45, 0.05]];
const HIND: Bone[] = [[-0.72, 1.0, 0.13, 0.25, -0.6, 0.68, 0.205, 0.2, 0.85, 0.12], [-0.6, 0.68, 0.205, 0.19, -0.7, 0.42, 0.21, 0.12, 0.92, 0.1], [-0.7, 0.42, 0.21, 0.12, -0.81, 0.21, 0.205, 0.088, 1, 0.07], [-0.81, 0.16, 0.205, 0.084, -0.78, 0.08, 0.205, 0.08, 1.1, 0.05], [-0.78, 0.075, 0.205, 0.074, -0.56, 0.062, 0.205, 0.07, 1.45, 0.05]];
const toes = (x: number): Bone[] => [-1.5, -0.5, 0.5, 1.5].map((i): Bone => [x - 0.012 * i * i, 0.052, 0.206 + i * 0.05, 0.042, x + 0.045 - 0.012 * i * i, 0.036, 0.206 + i * 0.053, 0.032, 1, 0.016]);
FORE.push(...toes(0.79)); HIND.push(...toes(-0.52));
const LEGS = [{ x: 0.54, h: 0.92, knee: 0.5 }, { x: -0.68, h: 0.92, knee: 0.42 }];

const bone = (b: Bone, x: number, y: number, z: number) => { const w = 1 / b[8], bx = b[4] - b[0], by = b[5] - b[1], bz = (b[6] - b[2]) * w, px = x - b[0], py = y - b[1], pz = (z - b[2]) * w, t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1), dx = px - bx * t, dy = py - by * t, dz = pz - bz * t; return Math.sqrt(dx * dx + dy * dy + dz * dz) - b[3] - (b[7] - b[3]) * t; };
const run = (l: Bone[], x: number, y: number, z: number, d: number) => { for (const b of l) { const e = bone(b, x, y, z), k = b[9], h = Math.max(0, k * 2 - Math.abs(d - e)); d = Math.min(d, e) - (h * h) / (8 * k); } return d; };
/** Distance to the skin, z counted from the plane of symmetry; one surface from nose to claws, so there are no seams. */
function skin(x: number, y: number, z: number): number {
  z = Math.abs(z); let d = 9; if (x > 1.1) return run(EAR, x, y, z, run(HEAD, x, y, z, run(NECK, x, y, z, d)));
  d = run(TRUNK, x, y, z, d); if (x > 0.9) d = run(BASE, x, y, z, d); d = run(x > -0.1 ? FORE : HIND, x, y, z, d); return y < 0.1 ? Math.max(d, 0.004 - y) : d;
}
/** The surface inside a box, as quads about the size of the grid, set exactly onto the skin. Both halves are one computation. */
function* mesh(x0: number, x1: number, y0: number, y1: number, half: number, s: number, P: number[], I: number[], G: number[]) {
  const nx = Math.round((x1 - x0) / s), ny = Math.ceil((y1 - y0) / s), h = Math.ceil(half / s), nz = 2 * h + 1, X = nx + 1, Y = ny + 1, Z = nz + 1, F = new Float32Array(X * Y * Z), at = (i: number, j: number, k: number) => (i * Y + j) * Z + k, zk = (k: number) => (k - h - 0.5) * s, id = new Int32Array(X * Y * Z).fill(-1), sx = (x1 - x0) / nx;
  for (let i = 0; i < X; i++) for (let j = 0; j < Y; j++) for (let k = 0; k <= h; k++) { const v = skin(x0 + i * sx, y0 + j * s, zk(k)); F[at(i, j, k)] = F[at(i, j, nz - k)] = v; if (v > 2.2 * s) { const jump = Math.min(h - k, Math.floor(v / s / 1.6) - 1); for (let q = 1; q <= jump; q++) F[at(i, j, k + q)] = F[at(i, j, nz - k - q)] = v - q * s * 1.5; if (jump > 0) k += jump; } if (!j && i % 4 === 3) yield; }
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
    if (!j && !k && i % 3 === 2) yield; let a = 0, b = 0, c = 0, n = 0; const e = (i0: number, j0: number, k0: number, i1: number, j1: number, k1: number) => { const u = F[at(i + i0, j + j0, k + k0)], v = F[at(i + i1, j + j1, k + k1)]; if (u < 0 === v < 0) return; const t = u / (u - v); a += i0 + (i1 - i0) * t; b += j0 + (j1 - j0) * t; c += k0 + (k1 - k0) * t; n++; };
    e(0, 0, 0, 1, 0, 0); e(0, 1, 0, 1, 1, 0); e(0, 0, 1, 1, 0, 1); e(0, 1, 1, 1, 1, 1); e(0, 0, 0, 0, 1, 0); e(1, 0, 0, 1, 1, 0); e(0, 0, 1, 0, 1, 1); e(1, 0, 1, 1, 1, 1); e(0, 0, 0, 0, 0, 1); e(1, 0, 0, 1, 0, 1); e(0, 1, 0, 0, 1, 1); e(1, 1, 0, 1, 1, 1); if (!n) continue;
    let x = x0 + (i + a / n) * sx, y = y0 + (j + b / n) * s, z = zk(k + c / n); const N = grad(x, y, z), d = clamp(skin(x, y, z), -s, s); x -= N[0] * d; y -= N[1] * d; z -= N[2] * d; id[at(i, j, k)] = P.length / 3; P.push(x, y, z); G.push(...N);
  }
  const quad = (a: number, b: number, c: number, d: number, f: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (f) I.push(a, b, c, a, c, d); else I.push(a, c, b, a, d, c); };
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) { const v = F[at(i, j, k)] < 0; if (j && k && v !== F[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], v); if (i && k && v !== F[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], v); if (i && j && v !== F[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], v); }
}
/** Moves a point onto the skin, `out` metres above it. */
const on = (x: number, y: number, z: number, out = 0): P3 => { for (let i = 0; i < 4; i++) { const d = skin(x, y, z) - out, q = grad(x, y, z); x -= q[0] * d; y -= q[1] * d; z -= q[2] * d; } return [x, y, z]; };
const grad = (x: number, y: number, z: number): P3 => { const e = 0.004, a = skin(x + e, y, z) - skin(x - e, y, z), b = skin(x, y + e, z) - skin(x, y - e, z), c = skin(x, y, z + e) - skin(x, y, z - e), l = Math.hypot(a, b, c) || 1; return [a / l, b / l, c / l]; };
/** Which leg moves this place, and how little of it (0: all the way): the skin between leg and body stretches. */
function limb(x: number, y: number, z: number): [number, number, number, number] {
  const i = x > -0.1 ? 0 : 1, L = LEGS[i]; if (x > 0.95 || y > L.h + 0.15) return [0, 0, 0, 0]; const w = smooth(-0.11, 0.09, run(TRUNK, x, y, Math.abs(z), 9) - run(i ? HIND : FORE, x, y, Math.abs(z), 9)); return w < 0.01 ? [0, 0, 0, 0] : [1 + i + (z > 0 ? 2 : 0) + 0.98 * (1 - w), L.x, L.h, L.knee];
}
/** Polar bear, 2.8 m from nose to tail and 1.35 m at the shoulder. `fine`: 0 from afar, 1 and 2 for the one beside the boat. */
export function bear(fine: number): THREE.BufferGeometry { const g = grown(fine); for (;;) { const q = g.next(); if (q.done) return q.value; } }
/** The same in small steps, for a game that is already running. */
export function* grown(fine: number): Generator<void, THREE.BufferGeometry, void> {
  const P: number[] = [], I: number[] = [], G: number[] = [], s = [0.078, 0.048, 0.035][fine];
  if (fine) { yield* mesh(-1.28, 1.12, 0.16, 1.44, 0.52, s, P, I, G); yield* mesh(1.03, 1.76, 0.78, 1.42, 0.27, s * 0.46, P, I, G); yield* mesh(0.4, 0.96, -0.02, 0.17, 0.42, s * 0.6, P, I, G); yield* mesh(-0.96, -0.36, -0.02, 0.17, 0.42, s * 0.6, P, I, G); } else yield* mesh(-1.3, 1.78, -0.03, 1.45, 0.52, s, P, I, G);
  const n = P.length / 3, C = new Float32Array(n * 3), N = new Float32Array(G), W = new Float32Array(n * 4), U = new Float32Array(n * 2), k = new THREE.Color();
  const long = (x: number, y: number, ny: number) => (x > 1.2 ? 0.1 : clamp(0.3 + 0.6 * smooth(0.1, -0.7, ny) * smooth(0.25, 0.5, y) + 0.3 * smooth(0.7, 1.0, x), 0, 1)) * smooth(0.05, 0.2, y);
  const coat = (x: number, y: number, z: number, ny: number, open: number): RGB => { const m = vnoise(x * 3.7, y * 4.1 + z * 3, 5) + 0.5 * vnoise(x * 11, y * 9 + z * 8, 6); let c = blend(FUR, YELLOW, clamp(0.12 + 0.22 * m + 0.38 * (1 - open) + 0.22 * smooth(0.1, -0.9, ny) + 0.2 * smooth(0.5, 0.1, y), 0, 0.85)); c = blend(c, SHADE, 0.55 * smooth(0.55, 0.05, open)); if (x > 1.45) c = blend(c, hex(0x8c8375), 0.45 * smooth(1.52, 1.64, x)); return c; };
  const eye = on(1.463, 1.16, 0.09);
  for (let i = 0; i < n; i++) {
    if (i % 200 === 199) yield; const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], g: P3 = [G[i * 3], G[i * 3 + 1], G[i * 3 + 2]], open = clamp(skin(x + g[0] * 0.13, y + g[1] * 0.13, z + g[2] * 0.13) / 0.13, 0, 1), az = Math.abs(z);
    let c = coat(x, y, z, g[1], open); c = blend(c, BLACK, Math.max(smooth(1.672, 1.69, x) * smooth(1.035, 1.05, y), smooth(0.02, 0.008, y) * 0.8)); const lid = Math.hypot(x - eye[0], y - eye[1]); if (az > 0.05) c = blend(c, LIP, 0.75 * smooth(0.03, 0.014, lid)); if (x < 1.31 && y > 1.235) c = blend(c, SHADE, 0.5 * smooth(1.262, 1.29, x) * smooth(1.235, 1.255, y));
    k.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace); C.set([k.r, k.g, k.b], i * 3); W.set(limb(x, y, z), i * 4); U.set([long(x, y, g[1]), 0], i * 2);
  }
  const body = new THREE.BufferGeometry(); for (const [a, v, q] of [['position', new Float32Array(P), 3], ['normal', N, 3], ['color', C, 3], ['aW', W, 4], ['uv', U, 2]] as const) body.setAttribute(a, new THREE.BufferAttribute(v, q)); body.setIndex(I); if (!fine) return body;
  // Eyes, the dark line of the lips, nostrils, claws.
  const g = new Shape(), e = new Extra(5), r = (i: number, q: number) => hash2(i, q, 79);
  for (const q of [-1, 1]) {
    const [x, y, z] = on(1.463, 1.16, q * 0.09, -0.005); g.loft([[x - 0.013, y, 0.004, 0.004], [x - 0.008, y, 0.011, 0.011], [x, y, 0.014, 0.014], [x + 0.008, y, 0.011, 0.011], [x + 0.013, y, 0.004, 0.004]], 6, 8, () => hex(0x070606), { z: [z, z, z, z, z] });
    e.cord(Array.from({ length: 9 }, (_, i): P3 => { const t = i / 8; return on(lerp(1.672, 1.45, t), 1.034 - 0.01 * Math.sin(t * 3.1) + 0.012 * t * t, q * lerp(0.012, 0.09, smooth(0, 0.35, t)), -0.002); }), 0.0055, LIP); { const [a, b, c] = on(1.7, 1.082, q * 0.018, -0.002); g.loft([[a - 0.008, b, 0.003, 0.003], [a, b, 0.009, 0.007], [a + 0.006, b, 0.003, 0.003]], 3, 6, () => hex(0x030303), { z: [c, c, c] }); }
    for (const [L, F, x0] of [[0, 0, 0.79], [1, 1, -0.52]] as const) for (const i of [-1.5, -0.5, 0.5, 1.5]) { const x = x0 + 0.045 - 0.012 * i * i + 0.022, z = q * (0.206 + i * 0.054), l = LEGS[L]; g.loft([[x, 0.046, 0.011, 0.01], [x + 0.025, 0.036, 0.009, 0.008], [x + 0.05, 0.012, 0.002, 0.002]], 4, 5, () => hex(0x2b2521), { z: [z, z, z], pin: () => [1 + F + (q > 0 ? 2 : 0), l.x, l.h, l.knee] }); }
  }
  // Guard hairs: a short nap that breaks the outline, a fringe below the belly and behind the legs.
  const root: P3[] = [], many = fine > 1 ? 3000 : 900; for (let i = 0; i < many; i++) {
    if (i % 100 === 99) yield;
    const v = Math.floor(r(i, 1) * n), x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], ny = N[v * 3 + 1]; if (x > 1.42 || y < 0.12 || ((x > 1.04 || y < 0.3) && r(i, 9) < 0.75)) continue; const nx = N[v * 3], nz = N[v * 3 + 2], under = smooth(-0.25, -0.75, ny) * smooth(0.35, 0.5, y), rear = smooth(-0.35, -0.8, nx) * smooth(0.2, 0.35, y) * smooth(1.0, 0.8, y), l = (0.032 + 0.03 * r(i, 2)) * (x > 1.1 ? 0.6 : 1) + (0.06 * under * (x > 0.9 ? 0.25 : 1) + 0.04 * rear) * r(i, 3);
    // Hair lies backwards and down; what is left of that along the skin, and a little outwards.
    const hang = Math.max(under, rear), hx = -0.75 * (1 - hang), hy = -0.5 - 0.6 * hang, dot = hx * nx + hy * ny, lift = 0.22 + 0.25 * r(i, 4) + 0.2 * hang; let d: P3 = [hx - nx * dot, hy - ny * dot, -nz * dot]; const m = Math.hypot(...d) || 1; d = [(d[0] / m + nx * lift - 0.15 * hang) * l, (d[1] / m + ny * lift - 0.8 * hang) * l, (d[2] / m + nz * lift) * l];
    let w: P3 = [nz * d[1] - ny * d[2], nx * d[2] - nz * d[0], ny * d[0] - nx * d[1]]; const wl = Math.hypot(...w) || 1, wide = 0.006 + 0.007 * r(i, 5); w = [(w[0] / wl) * wide, (w[1] / wl) * wide, (w[2] / wl) * wide];
    const c = coat(x, y, z, ny, 0.8 + 0.2 * r(i, 6)); for (let q = 0; q < 5; q++) root.push([nx, ny, nz]); e.lock([x - nx * 0.004, y - ny * 0.004, z - nz * 0.004], w, d, c, blend(c, hex(0xefe8d6), 0.18), limb(x, y, z));
  }
  // They are lit like the skin they grow from.
  const hair = e.build(), hu = hair.attributes.uv, hn = hair.attributes.normal; for (let i = 0; i < hu.count; i++) hu.setXY(i, 0.5, 0); root.forEach((q, i) => hn.setXYZ(hu.count - root.length + i, ...q)); return join([body, g.build(), hair]);
}
