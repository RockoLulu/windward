import { Grid, type Line, clamp, drain, erode, fbm, lerp, ridged, shoreDistance, smooth, toLine, vnoise } from './landform.ts';

/** Half the side of the square that carries land, metres. Beyond it the land repeats mirrored. */
export const LAND_HALF = 6400;
const out = { d: 0, v: 0 };
/** Broad fields worked out on an 80 m raster and smoothed onto the 40 m one; the shape functions are too dear to call for every cell. */
const broad = (f: (x: number, z: number) => number) => new Grid(160, LAND_HALF).each(f).up().h;
const N = 320, M = 640;

/** Basin in the middle, fjords and sounds between long walls, valleys that hang above the water. */
function norway(): Grid {
  const fjords: Line[] = [
    [[1100, -500, 700], [2300, -1050, 430], [3500, -900, 330], [4700, -1700, 300], [6000, -1500, 270], [8200, -2300, 260]],
    [[-100, -1200, 620], [250, -2500, 340], [-250, -3400, 270], [250, -4200, 220], [250, -4600, 150]],
    [[900, 1100, 620], [1900, 2350, 320], [1650, 3400, 240], [2650, 4250, 220], [3350, 4600, 150]],
    [[-1200, 250, 900], [-2900, 700, 620], [-4200, 250, 900], [-5600, 700, 1700], [-8500, 900, 3300]],
    [[-700, 1300, 640], [-1650, 2450, 280], [-2800, 3250, 260], [-4300, 3350, 330], [-6000, 3500, 700], [-8000, 3700, 1500]],
    [[250, -2500, 260], [-1300, -2950, 210], [-2900, -2650, 230], [-4400, -1900, 330], [-6200, -1500, 900]],
    [[3500, -900, 260], [4100, 250, 210], [4000, 1300, 150]],
  ];
  // Valleys: floor heights along the way. The first ones reach the sea, the rest hang in the wall.
  const valleys: Line[] = [
    [[250, -4450, 170, -2], [450, -5100, 150, 10], [1000, -6000, 120, 50], [1200, -7000, 90, 140]],
    [[3250, 4550, 170, -2], [4100, 4900, 150, 12], [5300, 4700, 120, 70], [7000, 5300, 90, 260]],
    [[4000, 1200, 160, -2], [4300, 2000, 130, 16], [5300, 2700, 100, 120], [6600, 2700, 80, 330]],
    [[1750, 150, 150, 3], [2500, 500, 110, 40], [3150, 1000, 80, 210]],
    [[-1750, -1000, 150, 3], [-2300, -1500, 100, 70], [-2900, -1800, 60, 280]],
    [[2500, -1500, 60, 230], [2900, -2500, 90, 330], [3400, -3600, 90, 480]],
    [[1250, -1900, 60, 300], [1900, -2900, 90, 390], [1500, -4200, 80, 520]],
    [[600, 2000, 60, 260], [300, 2900, 90, 340], [600, 4300, 80, 470]],
    [[2600, 2700, 60, 320], [3400, 3000, 80, 420]],
    [[-3300, -900, 60, 210], [-3700, -1300, 80, 290]],
  ];
  const floor = new Float32Array(160 * 160), g = new Grid(N, LAND_HALF); let c = 0;
  const D = broad((x, z) => {
    const wx = x + 330 * fbm(x, z, 1500, 11, 2) + 110 * fbm(x, z, 430, 13, 2), wz = z + 330 * fbm(x, z, 1500, 21, 2) + 110 * fbm(x, z, 430, 23, 2);
    let d = 1e9; for (const l of fjords) d = Math.min(d, toLine(l, wx, wz, out).d); return Math.min(d, Math.sqrt(x * x + z * z) - 1700 - 210 * fbm(x, z, 900, 31, 2));
  });
  const V = broad((x, z) => { const wx = x + 260 * fbm(x, z, 1100, 15, 2), wz = z + 260 * fbm(x, z, 1100, 25, 2); let v = 1e9; for (const l of valleys) { toLine(l, wx, wz, out); if (out.d < v) { v = out.d; floor[c] = out.v; } } c++; return v; });
  c = 0; const B = broad(() => floor[c++]);
  // Peaks grow towards the inland east; the coast is lower.
  const H = broad((x, z) => lerp(0.6, 1.08, smooth(-5000, 2200, x)) * (600 + 320 * fbm(x, z, 2600, 41, 2) + 900 * (ridged(x, z, 1900, 51, 3) - 0.6))), W = broad((x, z) => 300 + 430 * smooth(-0.5, 0.5, fbm(x, z, 1300, 61, 2)));
  g.each((x, z, i) => {
    const d = D[i], v = V[i], t = clamp(d / W[i], 0, 1), s = 1 - (1 - t) * (1 - t) * (1 - 0.4 * t);
    let h = d > 0 ? Math.max(2 + d * 0.1, H[i] * s + 200 * smooth(W[i], W[i] + 1100, d)) : Math.max(-90, d * 1.7);
    // Valleys have a flat floor and walls like the fjords.
    if (v < 420 && d > -40) { const q = clamp(v / 420, 0, 1), f = B[i], side = f + Math.max(0, v + 60) * 0.03 + (Math.max(h, f) - f) * (q <= 0 ? 0 : 1 - (1 - q) * (1 - q)); if (side < h) h = side; }
    return h > 0 ? h + smooth(4, 120, h) * (70 * fbm(x, z, 520, 71, 3)) : h;
  });
  drain(g); erode(g, 0.011, 12, 4, 0.16, (i) => 0.9 + 1.7 * smooth(-0.3, 0.3, vnoise(g.pos(i % N) / 640, g.pos((i / N) | 0) / 640, 81)));
  const f = g.bent(62);
  f.each((x, z, i) => { const h = f.h[i]; return h > 0 ? Math.max(0.3, h + smooth(5, 90, h) * (20 * vnoise(x / 130, z / 130, 91) + 12 * vnoise(x / 57, z / 57, 93))) : h; });
  erode(f, 0.008, 4, 4, 0.1, (i) => 1 + 2.3 * smooth(-0.25, 0.4, vnoise(f.pos(i % M) / 330, f.pos((i / M) | 0) / 330, 83)));
  return f;
}

/** Moraine: rolling fields that end in a beach, a dune or a bluff, sand on the move along the shore. */
function denmark(): Grid {
  const land: Line[] = [
    [[2950, -3000, 620], [3800, -1900, 1000], [4100, -500, 900], [3700, 700, 420], [3500, 1300, 170]],
    [[-1500, 3300, 260], [-300, 3700, 420], [900, 3650, 430], [1650, 3350, 200]],
    [[-2600, -2350, 330], [-2050, -2850, 130], [-1200, -3080, 80], [-350, -3080, 60], [250, -2850, 38]],
    [[4300, 3300, 260], [5600, 2900, 800], [8000, 2300, 1300]],
    [[-1500, -5600, 420], [600, -5900, 700], [2600, -6300, 500]],
    [[3500, 5200, 300], [5200, 6300, 900], [8000, 6800, 1200]],
  ];
  const coast: Line = [[-3900, -8000, 0], [-3300, -4600, 0], [-2650, -2500, 0], [-2700, -900, 0], [-2250, 250, 0], [-2550, 1500, 0], [-3300, 2700, 0], [-3000, 4200, 0], [-4200, 5700, 0], [-4000, 8000, 0]];
  const inlets: Line[] = [[[-2000, 900, 230], [-3000, 1050, 190], [-3700, 700, 330], [-4600, 1000, 480], [-5700, 500, 300]], [[-2900, -3700, 300], [-3900, -3600, 260], [-4700, -3900, 330]]];
  const shoals: Line[] = [[[250, -2850, 150], [900, -2650, 110], [1500, -2300, 40]], [[3500, 1300, 200], [3150, 1950, 120], [2700, 2250, 60]], [[-1500, 3300, 220], [-2100, 2900, 90]], [[1650, 3350, 260], [2300, 3000, 160]]];
  const g = new Grid(N, LAND_HALF);
  const R0 = broad((x, z) => {
    const wob = 260 * fbm(x, z, 1500, 111, 2) + 130 * fbm(x, z, 560, 113, 2);
    let m = -1e9; for (const [q, l] of land.entries()) m = Math.max(m, -toLine(l, x, z, out).d + (q === 2 ? 0.16 : 0.75) * wob);
    // West of the coast line everything is land.
    let c = 0; for (let i = 1; i < coast.length; i++) if (z >= coast[i - 1][1] && z <= coast[i][1]) c = lerp(coast[i - 1][0], coast[i][0], smooth(coast[i - 1][1], coast[i][1], z)); m = Math.max(m, c - x + wob);
    for (const l of inlets) m = Math.min(m, toLine(l, x + wob * 0.5, z + wob * 0.4, out).d);
    return Math.min(m, Math.sqrt(x * x + z * z) - 1620);
  });
  g.each((x, z, i) => R0[i] + 75 * fbm(x, z, 360, 115, 3));
  const f = g.bent(26), d = shoreDistance(f), S = broad((x, z) => { let sh = 1e9; for (const l of shoals) sh = Math.min(sh, toLine(l, x + 70 * vnoise(x / 260, z / 260, 165), z, out).d); return sh; });
  f.each((x, z, i) => {
    const s = d[i], hills = 15 + 15 * fbm(x, z, 1500, 121, 2) + 9 * vnoise(x / 520, z / 520, 123) + 20 * smooth(250, 1300, s);
    // The chalk: a hill the sea has cut in half.
    const cx = x - 3000, cz = z + 2150, chalk = smooth(1500, 500, Math.sqrt(cx * cx * 0.6 + cz * cz * 0.42)) * smooth(4400, 3700, x), bluff = Math.max(chalk, 0.32 * smooth(0.12, 0.5, fbm(x, z, 1500, 131, 2)));
    if (s > 0) {
      const spit = smooth(-2300, -1900, x) * smooth(-2300, -2600, z) * smooth(1500, 900, x), dune = (1 - bluff) * smooth(18, 62, s) * smooth(190, 85, s) * (4.5 + 5 * vnoise(x / 70, z / 70, 141) + 3 * vnoise(x / 31, z / 31, 143));
      const top = hills * smooth(40, 520, s) * (1 - spit) + 92 * chalk * (0.78 + 0.22 * vnoise(x / 420, z / 420, 151) - 0.3 * smooth(0.25, 0.7, vnoise(x / 230, z / 230, 153)) * smooth(330, 120, s)) + 12 * bluff * (1 - chalk), cut = 14 + 26 * (1 - Math.min(1, bluff * 2.5)) + 22 * smooth(-0.2, 0.7, vnoise(x / 95, z / 95, 155));
      return 0.028 * Math.min(s, 60) + Math.max(0, dune) + (bluff > 0.03 ? lerp(top * smooth(20, 420, s), top, smooth(0.03, 0.3, bluff)) * smooth(cut, cut + 26 + 90 * (1 - bluff), s) : top);
    }
    // Bars run along the shore; some of them nearly dry out.
    const a = -s, wide = 1 + 1.5 * smooth(-0.1, 0.5, fbm(x, z, 1400, 161, 2)), q = a / wide, bars = 1.5 * smooth(60, 95, q) * smooth(150, 105, q) + 1.9 * smooth(190, 235, q) * smooth(330, 260, q);
    let h = -(0.4 + 4.6 * smooth(0, 260, q) + 11 * smooth(240, 760, q)) + bars * (0.6 + 0.6 * vnoise(x / 240, z / 240, 163));
    const sh = S[((i / M) >> 1) * N + ((i % M) >> 1)];
    h = Math.max(h, -1.1 - 1.2 * vnoise(x / 150, z / 150, 167) - 9 * smooth(-60, 330, sh) - 9 * smooth(300, 520, sh));
    return Math.min(-0.12 - a * 0.012, h - 1.2 * vnoise(x / 600, z / 600, 169) * smooth(300, 900, a));
  });
  erode(f, 0.003, 2, 2, 0.1, (i) => (f.h[i] > 30 && f.pos(i % M) > 1500 ? 3.8 : 0.9)); f.flow = d.map((v) => Math.max(0, v));
  return f;
}

/** Old volcanoes furrowed by rain, a shelf of coral around them. */
function caribbean(): Grid {
  // Summit, height, reach.
  const cones = [[-3650, -250, 760, 1900], [-3000, 1050, 430, 1250], [-4700, 900, 520, 1500], [-3300, -1500, 330, 900], [3050, -2900, 420, 1350], [4000, -2150, 330, 1150], [3500, 2750, 610, 1500], [2750, 3650, 340, 1000], [4500, 3500, 300, 1100], [-300, -6600, 700, 1900], [1500, -6900, 420, 1300], [-1700, 6500, 560, 1700]];
  const cays: Line[] = [[[-650, 2450, 60], [-250, 2530, 95], [150, 2470, 50]], [[750, 2700, 45], [1150, 2620, 85], [1450, 2700, 40]], [[-1100, -2500, 40], [-700, -2620, 75], [-350, -2600, 35]], [[-250, 3500, 30], [200, 3600, 60]], [[900, -3500, 40], [1250, -3560, 70]]];
  const banks: Line[] = [[[-900, 2700, 420], [300, 2800, 560], [1700, 2850, 420]], [[-1300, -2700, 300], [-300, -2850, 420]], [[600, -3650, 380], [1500, -3600, 340]], [[2450, 60, 260], [3350, 150, 330], [4250, 260, 300]], [[-1250, -3750, 120], [-2150, -4250, 200]]];
  const g = new Grid(N, LAND_HALF), E = broad((x, z) => {
    let h = -60; const wx = x + 460 * fbm(x, z, 1500, 211, 2) + 260 * fbm(x, z, 560, 213, 2), wz = z + 460 * fbm(x, z, 1500, 221, 2) + 260 * fbm(x, z, 560, 223, 2);
    for (const [cx, cz, H, R] of cones) { const dx = wx - cx, dz = wz - cz, q = 1 - Math.sqrt(dx * dx + dz * dz) / R; if (q > 0) { const v = H * q * (0.35 + 0.75 * q); h = Math.max(h, v, 0) + 0.28 * Math.min(Math.max(h, 0), v); } else h = Math.max(h, q * R * 0.2); }
    return Math.min(h, (Math.sqrt(x * x + z * z) - 1620) * 0.25);
  });
  g.each((x, z, i) => { const h = E[i]; return h > -40 ? Math.max(h * (0.62 + 0.8 * ridged(x, z, 760, 231, 3)), -50) + 45 * fbm(x, z, 330, 233, 3) + 12 : h; });
  drain(g); erode(g, 0.019, 15, 5, 0.17, () => 1.3);
  // The sea has risen since: valley mouths are bays now.
  for (let i = 0; i < N * N; i++) g.h[i] -= 17;
  const f = g.bent(70);
  f.each((x, z, i) => { const h = f.h[i]; return h > 0 ? Math.max(0.5, h + smooth(4, 60, h) * (13 * vnoise(x / 130, z / 130, 241) + 8 * vnoise(x / 60, z / 60, 242))) : h; });
  erode(f, 0.014, 4, 4, 0.08, (i) => 1.15 + 1.1 * smooth(0, 0.5, vnoise(f.pos(i % M) / 500, f.pos((i / M) | 0) / 500, 243)));
  const n = M;
  for (let j = 0, i = 0; j < n; j++) for (let k = 0; k < n; k++, i++) { const x = f.pos(k), z = f.pos(j); if (Math.abs(x) > 2000 || Math.abs(z) > 4000) continue; for (const l of cays) { const d = -toLine(l, x + 30 * vnoise(x / 130, z / 130, 251), z + 30 * vnoise(x / 130, z / 130, 253), out).d; if (d > -60) f.h[i] = Math.max(f.h[i], d > 0 ? Math.min(d * 0.06, 2.3 + 0.5 * vnoise(x / 60, z / 60, 255)) : d * 0.05); } }
  const d = shoreDistance(f);
  f.each((x, z, i) => {
    const s = d[i], h = f.h[i]; if (s > 0) return s < 70 && h < 40 ? Math.min(h, 0.05 * s + Math.max(0, h - 0.05 * s) * smooth(12, 70, s)) : h;
    let b = 1e9; for (const l of banks) b = Math.min(b, toLine(l, x + 120 * vnoise(x / 420, z / 420, 257), z + 120 * vnoise(x / 420, z / 420, 259), out).d);
    // Lagoon out to a reef that almost reaches the surface, then the drop into the blue.
    const R = 330 + 190 * fbm(x, z, 1300, 261, 2), a = Math.min(-s, Math.max(110, R + b)), lee = smooth(0.15, -0.25, vnoise(x / 2100 + 0.3, z / 2100, 263));
    const lagoon = -0.05 * Math.min(a, 34) - 1.9 * smooth(34, 170, a) - 1.1 * vnoise(x / 190, z / 190, 265) * smooth(60, 200, a), head = 2.3 * smooth(0.35, 0.62, vnoise(x / 46, z / 46, 267)) * smooth(90, 200, a);
    const reef = 2.6 * smooth(R - 75, R - 20, a) * smooth(R + 42, R + 8, a) * smooth(-0.55, -0.1, vnoise(x / 330, z / 330, 269)) * lee, drop = smooth(R + 10, R + 330, a);
    const w = lagoon + head + reef - (3 + 41 * drop) * smooth(R - 30, R + 90, a); return clamp(w, -45, -0.25 - 0.012 * Math.min(a, 40));
  });
  return f;
}

/** Limestone: a mainland cut by narrow coves, dry islands, and the rim of a drowned volcano. */
function mediterranean(): Grid {
  const coast: Line = [[-8000, -1900, 0], [-5600, -2700, 0], [-3900, -2150, 0], [-2500, -2350, 0], [-1200, -2050, 0], [100, -2250, 0], [1500, -2050, 0], [2700, -2650, 0], [4300, -2250, 0], [5600, -3300, 0], [8000, -2700, 0]];
  const coves: Line[] = [[[-2050, -1900, 150], [-2150, -2650, 75], [-2450, -3250, 28]], [[-1000, -1800, 130], [-950, -2500, 65], [-700, -2950, 25]], [[620, -1800, 190], [560, -2500, 130], [780, -3000, 45]], [[1750, -1800, 120], [1900, -2550, 60], [1750, -3000, 25]], [[3350, -2100, 190], [3300, -2950, 90], [3550, -3400, 30]]];
  const isles: [Line, number][] = [[[[3050, -500, 330], [3350, 500, 560], [2950, 1500, 350], [3100, 2100, 130]], 330], [[[5300, 2900, 420], [6300, 3600, 700]], 420], [[[700, 3600, 230], [1300, 3850, 380], [1900, 3700, 160]], 190], [[[-5600, -300, 260], [-5900, 500, 420]], 260], [[[-800, 6500, 600], [900, 6800, 500]], 380]];
  const g = new Grid(N, LAND_HALF), CX = -3050, CZ = 2350;
  const R0 = broad((x, z) => {
    const wob = 230 * fbm(x, z, 1300, 311, 2) + 170 * fbm(x, z, 520, 315, 2); let c = 0; for (let i = 1; i < coast.length; i++) if (x >= coast[i - 1][0] && x <= coast[i][0]) c = lerp(coast[i - 1][1], coast[i][1], smooth(coast[i - 1][0], coast[i][0], x));
    let m = c - z + wob; for (const l of coves) m = Math.min(m, toLine(l, x + 0.35 * wob, z, out).d);
    for (const [l] of isles) m = Math.max(m, -toLine(l, x, z, out).d + 0.8 * wob);
    // Caldera: a broken ring, open to the north-east.
    const dx = x - CX, dz = z - CZ, r = Math.sqrt(dx * dx + dz * dz), gate = Math.max(smooth(0.72, 0.9, (dx * 0.8 - dz * 0.6) / (r + 1)), smooth(0.93, 0.985, (-dx * 0.75 - dz * 0.66) / (r + 1)));
    m = Math.max(m, r < 1900 ? Math.min(r - 760, 1330 - r) - 700 * gate + 0.4 * wob : -1e9, 170 - Math.sqrt((dx + 120) * (dx + 120) + (dz - 90) * (dz - 90)) + 0.3 * wob);
    return Math.min(m, Math.sqrt(x * x + z * z) - 1650);
  });
  g.each((x, z, i) => R0[i] + 75 * fbm(x, z, 260, 317, 2));
  const top = broad((x, z) => { if (z < -1500) return 430; let t = 0; for (const [l, H] of isles) { toLine(l, x, z, out); if (out.d < 260) t = Math.max(t, H); } return t; });
  // Cliffs come and go along the coast.
  const K = broad((x, z) => smooth(-0.32, 0.12, fbm(x, z, 1000, 321, 2)));
  const d = shoreDistance(g);
  g.each((x, z, i) => {
    const s = d[i], dx = x - CX, dz = z - CZ, r = Math.sqrt(dx * dx + dz * dz);
    if (s <= 0) return Math.max(-60, s * 0.32);
    if (r < 1700) { const t = clamp((r - 700) / 640, 0, 1); if (r < 420) return 34 * smooth(0, 130, s) * (0.7 + 0.5 * ridged(x, z, 200, 331, 2)); return Math.max(1, (lerp(235, 14, t * (0.7 + 0.3 * t)) + 60 * fbm(x, z, 700, 333, 2)) * (t < 0.5 ? smooth(-20, 70, s) : smooth(0, 160, s))); }
    const cliff = K[i], T = top[i];
    const rise = 1 - 1 / (1 + s / (T > 400 ? 900 : 420)), H = T * (0.75 + 0.55 * fbm(x, z, 1500, 341, 2)) + 620 * (ridged(x, z, 1300, 343, 3) - 0.55) + 130 * fbm(x, z, 420, 347, 2);
    return Math.max(0.5 + s * 0.05, H * rise * (0.35 + 0.65 * smooth(0, 500, s)) + cliff * (70 + 0.16 * T) * smooth(-10, 40, s) * (0.85 + 0.5 * vnoise(x / 300, z / 300, 345)));
  });
  drain(g); erode(g, 0.013, 12, 4, 0.18, (i) => 0.85 + 2.6 * Math.max(d[i] < 260 ? K[i] : 0, smooth(-0.1, 0.45, vnoise(g.pos(i % N) / 700, g.pos((i / N) | 0) / 700, 351))));
  for (let i = 0; i < N * N; i++) g.h[i] -= 14;
  const f = g.bent(70), n = M;
  f.each((x, z, i) => { const h = f.h[i]; return h > 0 ? Math.max(0.4, h + smooth(6, 60, h) * (13 * vnoise(x / 120, z / 120, 361) + 8 * vnoise(x / 55, z / 55, 363))) : h; });
  erode(f, 0.01, 4, 4, 0.1, () => 3.1);
  const e = shoreDistance(f);
  for (let j = 0, i = 0; j < n; j++) for (let k = 0; k < n; k++, i++) if (f.h[i] <= 0) {
    const x = f.pos(k), z = f.pos(j), a = -e[i], cove = smooth(0.2, -0.3, vnoise(x / 520, z / 520, 371)); f.h[i] = -Math.min(60, a * lerp(0.42, 0.055, cove * smooth(230, 60, a)) + Math.max(0, a - 170) * 0.13 + 0.3) - 1.2 * vnoise(x / 120, z / 120, 373) * smooth(40, 120, a);
  }
  return f;
}

export const SHORES = { norway, denmark, caribbean, mediterranean };
