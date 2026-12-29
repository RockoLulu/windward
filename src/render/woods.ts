import { hash2, mulberry, smooth, vnoise } from '../sim/math.ts';
import { ISLANDS, WORLD_HALF, terrainHeight, type RegionId } from '../sim/world.ts';
import type { Plant, Planting } from './flora.ts';
import type { Relief } from './relief.ts';
import type { Steps } from './steps.ts';
import { growSchlei, hedgeSchlei } from './schlei.ts';
import { seen } from './realms.ts';

type Put = (p: Plant, x: number, z: number, s: number, o?: { turn?: number; w?: number; sink?: number }) => boolean;
/** Decides what grows at a point: called for each visible land point of a jittered grid. `s` steepness, `d` distance to the water. */
type Rule = (c: { x: number; z: number; h: number; d: number; s: number; rnd: () => number; n: number; put: Put; k: number }) => void;

/** The Swedish islands keep their own recipe: single trees on every island. */
function* skargard(p: Planting, land: Relief, high: boolean): Steps {
  for (const i of ISLANDS) {
    yield; const rnd = mulberry(i.seed), n = Math.round(i.trees * (high ? 9 : 5) * i.r * i.asp * 1.5);
    for (let t = 0; t < n; t++) {
      const a = rnd() * 6.283, d = Math.sqrt(rnd()) * i.r * i.asp, x = i.x + Math.cos(a) * d, z = i.z + Math.sin(a) * d, h = terrainHeight(x, z);
      if (h < 3.2 || h > 26 + 22 * rnd() || vnoise(x * 0.012, z * 0.012, i.seed + 21) < -0.32) continue;
      if (Math.abs(terrainHeight(x + 4, z) - h) + Math.abs(terrainHeight(x, z + 4) - h) > 5) continue;
      const k = rnd(), low = h < 6, kind = k < (low ? 0.34 : 0.4) ? 'pine' : k < (low ? 0.42 : 0.72) ? 'spruce' : k < 0.88 ? 'birch' : 'juniper', s = (kind === 'pine' ? 12 : kind === 'spruce' ? 13.5 : kind === 'birch' ? 10 : 1.9) * (0.6 + rnd() * 0.7), v = rnd(), w = 0.85 + rnd() * 0.35, r = rnd() * 6.28;
      if (land.free(x, z, 3)) p.add(kind, x, h - 0.35, z, s, w, r, v);
    }
  }
}

export interface Recipe { step: number; far: number; rule: Rule; coast?: (c: { x: number; z: number; ux: number; uz: number; back: number; rnd: () => number; put: Put; k: number }) => void }
const RULES: Record<Exclude<RegionId, 'sweden' | 'schlei'>, Recipe | null> = {
  // Birch by the water and up at the tree line, spruce between, meadows on the flat shelves, bare rock where it is too steep.
  norway: { step: 17, far: 25, rule: ({ x, z, h, s, d, rnd, n, put, k }) => {
    const line = 480 + 110 * vnoise(x * 0.002, z * 0.002, 41) - 130 * smooth(0.7, 1.3, s), up = smooth(line, line - 200, h); if (rnd() > up) return;
    const meadow = smooth(0.26, 0.14, s) * smooth(140, 80, h) * smooth(-0.35, 0, n + 0.12); if (rnd() < meadow * 0.93) return; if (rnd() < smooth(0.95, 1.55, s + n * 0.25)) return;
    const birch = Math.max(smooth(line - 190, line - 60, h), 0.45 * smooth(45, 8, h)) + 0.25 * n, q = rnd(); const grove: Plant = q < birch ? 'birchwood' : q > 0.9 && d < 500 ? 'pinewood' : 'sprucewood';
    if (up < 0.45 || h < 5 || rnd() < 0.12) { for (let i = 0; i < 2; i++) { const t: Plant = rnd() < 0.6 + birch * 0.3 ? 'birch' : 'spruce'; put(t, x + (rnd() - 0.5) * 16, z + (rnd() - 0.5) * 16, (t === 'birch' ? 8 : 12) * (0.6 + 0.6 * rnd()) * (0.55 + 0.45 * up) * k); } if (rnd() < 0.3) put('juniper', x + 3, z - 4, 1.6 * k); }
    else put(grove, x, z, (0.78 + rnd() * 0.42) * (0.62 + 0.38 * up) * k);
  } },
  // Beech woods behind the coast, hedgerows between the fields, wind-shorn thorn, roses, reeds and marram towards the sea.
  denmark: { step: 21, far: 27, rule: ({ x, z, h, d, s, rnd, n, put, k }) => {
    const wood = vnoise(x * 0.0021, z * 0.0021, 61) + 0.3 * n; if (h > 3.2 && d > 70 && s < 0.5 && wood > 0.28) { if (rnd() < 0.94) put(rnd() < 0.86 ? 'beechwood' : 'beech', x, z, (rnd() < 0.5 ? 1 : 0.85) * (0.75 + 0.35 * smooth(0.28, 0.5, wood)) * k); return; }
    if (h > 3 && d > 45 && d < 420 && vnoise(x * 0.0036, z * 0.0036, 63) > 0.42 && s < 0.6) { for (let i = 0; i < 4; i++) put('dunepine', x + (rnd() - 0.5) * 20, z + (rnd() - 0.5) * 20, 4.5 + rnd() * 3.5, { turn: (rnd() - 0.5) * 0.8 }); return; }
    if (h > 2.5 && d < 260 && rnd() < 0.1) put('thorn', x, z, 2.4 + rnd() * 2.4, { turn: (rnd() - 0.5) * 0.7 });
  }, coast: ({ x, z, ux, uz, back, rnd, put, k }) => {
    const wet = vnoise(x * 0.004, z * 0.004, 67) > 0.38 && back < 2.6, n = Math.round(9 * Math.min(1, k)); for (let i = 0; i < n * (wet ? 1 : 1.7); i++) {
      const b = (rnd() - 0.5) * 46, a = wet ? rnd() * 14 - 3 : 14 + rnd() * rnd() * 110, px = x - ux * a - uz * b, pz = z - uz * a + ux * b, h = terrainHeight(px, pz); if (wet) { if (h > -0.35 && h < 1.1) put('reeds', px, pz, 0.8 + rnd() * 0.4); continue; }
      if (h > 1.3 && h < 13) { const q = rnd(); put(q < 0.86 ? 'dunes' : h > 2.2 ? 'roses' : 'dunes', px, pz, 0.8 + rnd() * 0.5); }
    }
  } },
  // Rain forest up to the summits, thinner on the dry points, palms along every beach leaning over the water.
  caribbean: { step: 19, far: 26, rule: ({ x, z, h, d, s, rnd, n, put, k }) => {
    if (h < 2) return; if (h < 5 || d < 45) { if (rnd() < 0.62) put(rnd() < 0.8 ? 'scrub' : 'seagrape', x, z, rnd() < 0.8 ? 0.8 + rnd() * 0.5 : 1); if (rnd() < 0.6) put('palm', x + 5 * rnd(), z - 5 * rnd(), 8 + rnd() * 5); return; }
    if (rnd() < smooth(1.1, 1.7, s + n * 0.2)) return; const dry = smooth(60, 15, h) * smooth(0.05, 0.4, vnoise(x * 0.0024, z * 0.0024, 71)); if (rnd() < dry * 0.8) { put('scrub', x, z, 0.8 + rnd() * 0.6); if (rnd() < 0.25) put(rnd() < 0.2 ? 'flame' : 'broadleaf', x + 6, z, 6 + rnd() * 5); return; }
    put(rnd() < 0.62 - 0.4 * smooth(80, 260, h) ? 'jungle' : 'canopy', x, z, (0.62 + rnd() * rnd() * 0.75) * (1 - 0.35 * smooth(300, 800, h)) * k);
  }, coast: ({ x, z, ux, uz, back, rnd, put, k }) => {
    if (back > 9) return; const n = (vnoise(x * 0.006, z * 0.006, 73) > -0.35 ? 6 : 2) * Math.min(1, k); for (let i = 0; i < n; i++) {
      const b = (rnd() - 0.5) * 44, a = 7 + rnd() * rnd() * 34, px = x - ux * a - uz * b, pz = z - uz * a + ux * b, h = terrainHeight(px, pz); if (h > 0.75 && h < 9) put('palm', px, pz, 8.5 + rnd() * 5, { turn: Math.atan2(-uz, ux) + (rnd() - 0.5) * (a < 18 ? 1.1 : 5), sink: 0.15 });
      if (rnd() < 0.5) { const e = a + 9; const qx = x - ux * e - uz * b, qz = z - uz * e + ux * b; if (terrainHeight(qx, qz) > 1.3) put(rnd() < 0.5 ? 'seagrape' : 'under', qx, qz, 1.5 + rnd() * 1.6); }
    }
  } },
  // Olives in rows on the gentle ground, pines in the hollows, macchia over everything else, thinning on the pale rock.
  mediterranean: { step: 15, far: 23, rule: ({ x, z, h, d, s, rnd, n, put, k }) => {
    if (h < 2.5) return; const grove = vnoise(x * 0.0032, z * 0.0032, 81);
    if (h > 5 && h < 210 && s < 0.42 && grove > 0.12) { for (let i = 0; i < 2; i++) { const gx = Math.round(x / 9 + i) * 9, gz = Math.round(z / 9) * 9; if (hash2(gx, gz, 83) < 0.88) put('olive', gx + rnd() * 1.4, gz + rnd() * 1.4, 4.2 + rnd() * 2.2); } return; }
    if (s < 0.9 && grove < -0.3 - 0.2 * n && h < 320) { put(rnd() < 0.8 ? 'pineta' : 'stonepine', x, z, (rnd() < 0.8 ? 1 : 1) * (0.75 + rnd() * 0.35) * k); return; }
    if (rnd() < 0.028 && s < 0.6 && h < 200) { put('cypress', x, z, 8 + rnd() * 6); return; }
    if (rnd() < 0.05 && s < 0.6 && h < 160) { put('stonepine', x, z, 7 + rnd() * 5); return; }
    if (rnd() > smooth(1.45, 0.6, s) * (0.8 + 0.5 * n) * smooth(420, 240, h - 120 * n)) return;
    put(h > 14 && rnd() < 0.55 + n * 0.6 ? 'maquis' : 'garrigue', x, z, (0.8 + rnd() * 0.5) * k); void d;
  }, coast: ({ x, z, ux, uz, rnd, put }) => { for (let i = 0; i < 2; i++) { const a = 14 + rnd() * 25, b = (rnd() - 0.5) * 40, px = x - ux * a - uz * b, pz = z - uz * a + ux * b, h = terrainHeight(px, pz); if (h > 2 && h < 30) put(rnd() < 0.3 ? 'agave' : 'macchia', px, pz, 0.9 + rnd() * 1.2); } } },
  ...seen('woods'),
};

/** Fills the planting for a region. Everything follows the ground itself, so it does not matter whether land is an island or a mainland. */
export function* grow(region: RegionId, p: Planting, land: Relief, high: boolean): Steps {
  if (region === 'sweden') { yield* skargard(p, land, high); return; }
  const rnd = mulberry(91), thin = high ? 1 : 1.5;
  const put: Put = (plant, x, z, s, o = {}) => {
    if (!land.free(x, z, 2.5)) return false; const h = terrainHeight(x, z); if (h < -0.4) return false; const [gx, gz] = land.grad(x, z), l = Math.hypot(gx, gz, 1), st = Math.hypot(gx, gz);
    p.add(plant, x, h - (o.sink ?? Math.min(2.2, 0.12 + st * (s < 3 && p.types.length ? 1.2 : 0.8))), z, s, o.w ?? 0.88 + rnd() * 0.28, o.turn ?? rnd() * 6.283, rnd(), -gx / l, -gz / l); return true;
  };
  if (region === 'schlei') { yield* growSchlei(put, land, high); return; } const R = RULES[region]; if (!R) return;
  // Two grids: fine along the water, coarse with bigger groves up the slopes behind.
  for (const [step, near] of [[R.step * thin, true], [R.far * thin, false]] as const) {
    const n = Math.floor((WORLD_HALF * 2 - 80) / step), k = (near ? 1 : R.far / R.step) * (high ? 1 : 1.32);
    for (let j = 0; j < n; j++, yield) for (let i = 0; i < n; i++) {
      const x = -WORLD_HALF + 40 + (i + hash2(i, j, 5)) * step, z = -WORLD_HALF + 40 + (j + hash2(i, j, 6)) * step, d = land.inland(x, z); if (d < 14 || (d < 420) !== near || !land.visible(x, z)) continue;
      const h = land.height(x, z); if (h < 0.8) continue; const [gx, gz] = land.grad(x, z); R.rule({ x, z, h, d, s: Math.hypot(gx, gz), rnd, n: vnoise(x * 0.011, z * 0.011, 45), put, k });
    }
  }
  if (region === 'denmark') yield* hedges(land, put, rnd, high);
  if (R.coast) for (const [i, c] of land.coast.entries()) { if (i % 64 === 63) yield; R.coast({ ...c, rnd, put, k: high ? 1 : 0.55 }); }
  // Cays and skerries smaller than the coarse grid.
  if (region === 'caribbean') for (const i of ISLANDS) if (i.r * i.asp < 200) for (let t = 0; t < (high ? 60 : 30); t++) { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * i.r * i.asp, x = i.x + Math.cos(a) * d, z = i.z + Math.sin(a) * d, h = terrainHeight(x, z); if (h > 0.9) put(t % 3 ? 'palm' : 'scrub', x, z, t % 3 ? 7 + rnd() * 5 : 0.8, { turn: Math.atan2(-Math.sin(a), Math.cos(a)) + rnd() - 0.5 }); }
}

/** What stands behind the hills, out of sight for a sailor: thinner, in bigger pieces, and only drawn for those who fly. */
export function* growInland(region: RegionId, p: Planting, land: Relief, high: boolean): Steps {
  p.hidden = p.n; if (region === 'sweden') return; const rnd = mulberry(191), put: Put = (plant, x, z, s, o = {}) => {
    if (!land.free(x, z, 2.5)) return false; const h = terrainHeight(x, z); if (h < 0.5) return false; const [gx, gz] = land.grad(x, z), l = Math.hypot(gx, gz, 1);
    p.add(plant, x, h - (o.sink ?? Math.min(2.2, 0.12 + Math.hypot(gx, gz) * 0.8)), z, s, o.w ?? 0.88 + rnd() * 0.28, o.turn ?? rnd() * 6.283, rnd(), -gx / l, -gz / l); return true;
  };
  if (region === 'schlei') { yield* hedgeSchlei(put, land, rnd, [high ? 1100 : 620, high ? 4200 : 2600], high ? 17 : 30, false); return; }
  const R = RULES[region]; if (!R) return; const step = R.far * (high ? 1.15 : 1.7), n = Math.floor((WORLD_HALF * 2 - 80) / step), k = (R.far / R.step) * (high ? 1.1 : 1.5);
  for (let j = 0; j < n; j++, yield) for (let i = 0; i < n; i++) {
    const x = -WORLD_HALF + 40 + (i + hash2(i, j, 7)) * step, z = -WORLD_HALF + 40 + (j + hash2(i, j, 8)) * step, d = land.inland(x, z); if (d < 100 || land.visible(x, z)) continue; const h = land.height(x, z); if (h < 0.8) continue; const [gx, gz] = land.grad(x, z); R.rule({ x, z, h, d, s: Math.hypot(gx, gz), rnd, n: vnoise(x * 0.011, z * 0.011, 45), put, k });
  }
  if (region === 'denmark') yield* hedges(land, put, rnd, high, true);
}

/** Field boundaries on a turned, slightly bent grid. */
function* hedges(land: Relief, put: Put, rnd: () => number, high: boolean, hidden = false): Steps {
  const c = Math.cos(0.31), s = Math.sin(0.31), step = (high ? 6 : 10) * (hidden ? 2 : 1); for (const [across, along, seed] of [[210, 0, 1], [150, 1, 2]] as const) for (let u = -7200; u < 7200; u += across, yield) for (let v = -7200; v < 7200; v += step) {
    const bend = 14 * vnoise(v * 0.004, u, 31 + seed), a = along ? v : u + bend, b = along ? u + bend : v, x = a * c - b * s, z = a * s + b * c; if (Math.abs(x) > WORLD_HALF - 60 || Math.abs(z) > WORLD_HALF - 60) continue; const d = land.inland(x, z); if (d < 90 || (!hidden && d > 1500) || land.visible(x, z) === hidden || land.height(x, z) < 3) continue;
    if (vnoise(Math.floor(v / 150) * 3.1, u, 37 + seed) < -0.25 || vnoise(x * 0.0021, z * 0.0021, 61) > 0.3) continue; const q = rnd(); put(q < 0.8 ? 'thorn' : 'beech', x + (rnd() - 0.5) * 2, z + (rnd() - 0.5) * 2, q < 0.8 ? 3.2 + rnd() * 2.6 : 9 + rnd() * 6, { turn: q < 0.8 ? (rnd() - 0.5) * 0.8 : undefined, w: 1.1 + rnd() * 0.3 });
  }
}
