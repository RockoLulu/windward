/**
 * The nine landscapes as the globe shows them: public/globe/color.webp and height.webp, three by three tiles in the order of REGION_IDS,
 * and the lights of their harbours in src/render/globeData.ts. Made from the height grids and the rules of the ground cover alone.
 * node tools/bake/globe.ts [folder for looking at them as png]
 */
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { coverAt, type Ground } from '../../src/sim/cover.ts';
import { driftOf, iceAt } from '../../src/sim/ice.ts';
import { clamp, lerp, smooth } from '../../src/sim/math.ts';
import { HALF_X, HALF_Z, HARBOURS, LAND, REGION, REGION_IDS, setRegion, type RegionId } from '../../src/sim/world.ts';
import { vnoise } from '../../src/sim/landform.ts';
import { REACH, encode } from '../../src/render/globeMap.ts';

type C = [number, number, number];
const S = 384, SUB = 3, lin = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4), srgb = (v: number) => 255 * clamp(v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055, 0, 1), c = (h: number): C => [lin(h >> 16), lin((h >> 8) & 255), lin(h & 255)];
/** Colours as they look from very far: the averages of the ground pictures times the tint of the region. */
const PAL: Record<RegionId, Record<Ground | 'rock2', C>> = Object.fromEntries((Object.entries({
  sweden: { beach: 0x9a8f78, rock: 0x7d776c, grass: 0x4f5d33, field: 0x62683c, scrub: 0x46532f, forest: 0x2a3b24, snow: 0xffffff, rock2: 0x756e64 },
  norway: { beach: 0x807e76, rock: 0x62605c, grass: 0x48542f, field: 0x5c683c, scrub: 0x434f30, forest: 0x263926, snow: 0xf3f6fa, rock2: 0x4e4c49 },
  denmark: { beach: 0xc8b993, rock: 0xb9b3a2, grass: 0x5d6d3e, field: 0x737c46, scrub: 0x55643a, forest: 0x33462a, snow: 0xffffff, rock2: 0x8f7a5c },
  schlei: { beach: 0xbcae8c, rock: 0x8d7a5c, grass: 0x566a3a, field: 0x6b7a42, scrub: 0x50603a, forest: 0x2f4427, snow: 0xffffff, rock2: 0x8d7a5c },
  caribbean: { beach: 0xf0e6cb, rock: 0x74665a, grass: 0x55752f, field: 0x7d8b45, scrub: 0x4c6b2c, forest: 0x2b5123, snow: 0xffffff, rock2: 0x5e5248 },
  mediterranean: { beach: 0xd2c19c, rock: 0x9c8f78, grass: 0x6d6c44, field: 0x7a7448, scrub: 0x62633e, forest: 0x40502e, snow: 0xffffff, rock2: 0x857662 },
  arctic: { beach: 0x56565a, rock: 0x5e5751, grass: 0x6d6840, field: 0x6d6840, scrub: 0x5f5c3c, forest: 0x5f5c3c, snow: 0xf0f4f8, rock2: 0x4a4541 },
  antarctic: { beach: 0x38383c, rock: 0x3f3c3d, grass: 0xe9eff5, field: 0xe9eff5, scrub: 0x3f3c3d, forest: 0x3f3c3d, snow: 0xf2f6fa, rock2: 0x302e30 },
  desert: { beach: 0xe6d0a6, rock: 0x9a6040, grass: 0x7c8a44, field: 0xc08a52, scrub: 0xcc9c62, forest: 0x64703c, snow: 0xffffff, rock2: 0x7a4630 },
}) as [RegionId, Record<string, number>][]).map(([id, p]) => [id, Object.fromEntries(Object.entries(p).map(([k, v]) => [k, c(v)]))])) as never;
/** Shoal water over the bed, and how fast the colour is lost with depth. */
const SEA: Record<RegionId, [shoal: number, mid: number, fade: number]> = { sweden: [0x3f7f78, 0x14444f, 6], norway: [0x2d5f62, 0x0e3340, 12], denmark: [0x6f9c90, 0x1f5a66, 4], schlei: [0x5f7f6c, 0x24535a, 4], caribbean: [0x8fe0d0, 0x1a93a8, 8], mediterranean: [0x4fb8bc, 0x12608a, 10], arctic: [0x4b7f85, 0x153f50, 10], antarctic: [0x57909c, 0x123c50, 14], desert: [0x7fd0bc, 0x1b88a0, 8] };
const mix = (a: C, b: C, t: number): C => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

const col: Record<string, string> = {}, hei: Record<string, string> = {}, towns: number[][][] = [], masks: string[] = [], M = 48, 
  /** -1..1 without a period, which would show as a pattern from up here. */ far = (x: number, z: number) => vnoise(x, z, 81), fbm = (x: number, z: number) => far(x, z) * 0.55 + far(x * 2.1 + 5, z * 2.1) * 0.29 + far(x * 4.3, z * 4.3 + 9) * 0.16;
for (const id of REGION_IDS) {
  const t0 = Date.now(); setRegion(id); const P = PAL[id], [a, b, fade] = SEA[id], A = c(a), B = c(b), rx = HALF_X, rz = HALF_X, rgb = new Uint8Array(S * S * 4), hh = new Uint8Array(S * S * 4), cold = !!driftOf(id);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    let sum: C = [0, 0, 0], h0 = 0;
    for (let q = 0; q < SUB * SUB; q++) {
      const u = ((i + ((q % SUB) + 0.5) / SUB) / S) * 2 - 1, v = ((j + (((q / SUB) | 0) + 0.5) / SUB) / S) * 2 - 1, x = u * REACH * rx, z = v * REACH * rz;
      // Past the edge of the chart the land goes on for a little and then ends in a coast of its own.
      const n = fbm(u * 2.6 + 3, v * 2.6) * 0.2 + fbm(u * 9, v * 9) * 0.05, ex = Math.abs(x) / HALF_X, ez = Math.abs(z) / HALF_Z, out = (ex ** 6 + ez ** 6) ** (1 / 6) - 1.04 + n; const k = coverAt(x, z); let h = k.h; if (out > -0.06) h -= smooth(-0.06, 0.2, out) * (Math.max(0, h) * 1.02 + 70) + Math.max(0, out) * 200;
      h0 += h; let w: C;
      if (h > 0.3) {
        // The rules of the cover are sharp; from up here one kind runs into the next.
        w = P[k.kind]; if (k.kind !== 'snow') { const wood = id === 'schlei' || id === 'caribbean' || id === 'desert' ? k.wood : smooth(0.02, 0.3, fbm(x / 900, z / 900) + 0.25 * fbm(x / 200, z / 200)); w = mix(w, P.forest, 0.75 * wood); if (id !== 'desert') w = mix(w, P.scrub, 0.6 * smooth(0, 0.35, fbm(x / 1500 + 40, z / 1500))); const steep = smooth(0.45, 1.3, k.slope); w = mix(w, P.rock2, steep * 0.55); }
        const g = 1 + 0.2 * fbm(x / 1700, z / 1700) + 0.14 * fbm(x / 260, z / 260); w = [w[0] * g, w[1] * g, w[2] * g]; if (h < 3 && k.slope < 0.3 && k.kind !== 'snow') w = mix(w, P.beach, 0.7 * (1 - h / 3));
      } else { const d = Math.max(0, -h); w = mix(mix(A, B, 1 - Math.exp(-d / fade)), mix(P.beach, A, 0.4), 0.5 * Math.exp(-d / 1.2)); if (cold) { const s = HALF_X / 9, ice = iceAt(x + s * fbm(x / 900, z / 900), z + s * fbm(x / 900 + 31, z / 900)) * smooth(0.02, -0.3, out + 0.25 * fbm(u * 4, v * 4 + 8)), floes = 0.75 + 0.5 * fbm(x / 240, z / 240); w = mix(w, c(0xdfeaf0), 0.85 * smooth(0.1, 0.8, ice * floes)); } }
      for (let e = 0; e < 3; e++) sum[e] += w[e] / SUB ** 2;
    }
    const k = (j * S + i) * 4; for (let e = 0; e < 3; e++) rgb[k + e] = Math.round(srgb(sum[e])); rgb[k + 3] = 255; const v = Math.round(encode(h0 / SUB ** 2) * 255); hh[k] = hh[k + 1] = hh[k + 2] = v; hh[k + 3] = 255;
  }
  // Where there is land, coarsely, for the ways over the sea on the chart.
  { const m = new Uint8Array((M * M) / 8), q = S / M; for (let k = 0; k < M * M; k++) { let n = 0; for (let y = 0; y < q; y++) for (let x = 0; x < q; x++) if (hh[((((k / M) | 0) * q + y) * S + (k % M) * q + x) * 4] > 66) n++; if (n > 0.3 * q * q) m[k >> 3] |= 1 << (k & 7); } masks.push(Buffer.from(m).toString('base64')); }
  towns.push(HARBOURS.map((p) => [p.x / rx / REACH, p.z / rz / REACH].map((v) => Math.round(v * 1000) / 1000)));
  col[id] = Buffer.from(rgb).toString('base64'); hei[id] = Buffer.from(hh).toString('base64'); console.log(id, REGION.name, LAND?.n, `${Date.now() - t0} ms`);
}
writeFileSync(new URL('../../src/render/globeData.ts', import.meta.url), `/** Harbours of the regions, in the order of REGION_IDS: east and south, -1..1 across the picture of each on the globe. Written by tools/bake/globe.ts. */\nexport const TOWNS: [number, number][][] = ${JSON.stringify(towns)};\n/** Land in those pictures, 48 by 48 bits each from the north-west corner on, the lowest bit first. */\nexport const LAND: string[] = ${JSON.stringify(masks)};\n`);
const browser = await chromium.launch({ channel: 'chrome' }), page = await browser.newPage(), OUT = new URL('../../public/globe/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
for (const [name, tiles, q] of [['color', col, 0.84], ['height', hei, 0.9]] as const) {
  const [webp, png] = await page.evaluate(async ({ tiles, S, q }) => {
    const c = new OffscreenCanvas(S * 3, S * 3), g = c.getContext('2d')!; tiles.forEach((t, i) => { const b = atob(t), d = new Uint8ClampedArray(b.length); for (let k = 0; k < d.length; k++) d[k] = b.charCodeAt(k); g.putImageData(new ImageData(d, S, S), (i % 3) * S, ((i / 3) | 0) * S); });
    const out = async (type: string, quality?: number) => { const b = new Uint8Array(await (await c.convertToBlob({ type, quality })).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
    return [await out('image/webp', q), await out('image/png')];
  }, { tiles: REGION_IDS.map((r) => tiles[r]), S, q });
  const b = Buffer.from(webp, 'base64'); writeFileSync(`${OUT}${name}.webp`, b); if (process.argv[2]) writeFileSync(`${process.argv[2]}/${name}.png`, Buffer.from(png, 'base64')); console.log(name, `${(b.length / 1024).toFixed(0)} KB`);
}
await browser.close();
