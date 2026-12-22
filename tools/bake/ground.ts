/**
 * Ground layers for the coasts: one file each, colour above, normal (xy) and roughness below, so a region loads only what it shows.
 * Photo textures: CC0 from Poly Haven (https://polyhaven.com). The canopy, woodland seen from the air, is drawn here.
 * node tools/bake/ground.ts <folder with <name>/<name>_{diff,nor_gl,rough}_1k.jpg>
 */
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const dir = process.argv[2], OUT = new URL('../../public/nature/ground/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' }), page = await browser.newPage();
await page.route('http://bake/**', (r) => { const p = new URL(r.request().url()).pathname; return p === '/' ? r.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }) : r.fulfill({ contentType: 'image/jpeg', body: readFileSync(`${dir}${p}`) }); });
await page.goto('http://bake/');
const files = await page.evaluate(async () => {
  const cv = (w: number, h: number) => { const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingQuality = 'high'; return [c, g] as const; };
  const px = async (n: string, s: number) => { const [, g] = cv(s, s); g.drawImage(await createImageBitmap(await (await fetch(`/${n}.jpg`)).blob()), 0, 0, s, s); return g.getImageData(0, 0, s, s).data; };
  const out: Record<string, string> = {};
  const save = async (n: string, c: OffscreenCanvas, q: number) => { const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: q })).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); out[n] = btoa(s); };
  const both = async (n: string, S: number, col: ImageData, nr: ImageData, q: number) => { const [c, g] = cv(S, S * 2); g.putImageData(col, 0, 0); g.putImageData(nr, 0, S); await save(n, c, q); const [h, k] = cv(S / 2, S); k.drawImage(c, 0, 0, S / 2, S); await save(`${n}-s`, h, q - 0.04); };
  // Name, source, size, wanted mean luminance, saturation, tint. Even brightness lets the shader set each region's colours.
  const list: [string, string, number, number, number, [number, number, number]][] = [
    ['face', 'rock_face_03', 1024, 118, 0.32, [1, 1, 1.02]], ['strata', 'cliff_side', 1024, 118, 0.22, [1, 1, 1]], ['lime', 'marble_cliff_01', 1024, 165, 0.5, [1, 1, 1]],
    ['coral', 'coral_ground_02', 768, 120, 0.6, [1, 1, 1]], ['dry', 'withered_grass', 768, 140, 1, [1, 0.99, 0.9]], ['stones', 'dry_ground_rocks', 768, 130, 0.75, [1, 1, 1]], ['moss', 'rocky_terrain_02', 1024, 78, 0.62, [1, 1, 1]], ['snow', 'snow_02', 512, 225, 0.4, [0.99, 1, 1.01]],
  ];
  for (const [name, src, S, lum, sat, tint] of list) {
    const d = await px(`${src}/${src}_diff_1k`, S), n = await px(`${src}/${src}_nor_gl_1k`, S), r = await px(`${src}/${src}_rough_1k`, S), col = new ImageData(S, S), nr = new ImageData(S, S); let m = 0;
    for (let k = 0; k < d.length; k += 4) m += d[k] * 0.3 + d[k + 1] * 0.59 + d[k + 2] * 0.11; const f = (lum * S * S) / m;
    for (let k = 0; k < d.length; k += 4) { const y = d[k] * 0.3 + d[k + 1] * 0.59 + d[k + 2] * 0.11; for (let c = 0; c < 3; c++) col.data[k + c] = (y + (d[k + c] - y) * sat) * f * tint[c]; col.data[k + 3] = 255; nr.data.set([n[k], n[k + 1], r[k], 255], k); }
    await both(name, S, col, nr, 0.8);
  }
  // Woodland from above: domes of leaves, each crown its own green, deep gaps between them. The tile is about 110 m wide.
  const S = 512, rnd = ((a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; })(9), h = new Float32Array(S * S), id = new Float32Array(S * S), leaf = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) leaf[i] = rnd(); for (let p = 0; p < 2; p++) { const q = leaf.slice(); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) leaf[y * S + x] = (q[y * S + x] * 2 + q[y * S + ((x + 1) % S)] + q[((y + 1) % S) * S + x] + q[((y + 1) % S) * S + ((x + 1) % S)]) / 5; }
  for (let t = 0; t < 1150; t++) { const cx = rnd() * S, cy = rnd() * S, R = 9 + rnd() ** 1.6 * 15, H = 0.45 + rnd() * 0.55, hue = rnd(), a0 = rnd() * 6.28, lob = 3 + Math.floor(rnd() * 4); for (let y = -R - 3 | 0; y <= R + 3; y++) for (let x = -R - 3 | 0; x <= R + 3; x++) { const a = Math.atan2(y, x), r = Math.hypot(x, y) / (R * (1 + 0.13 * Math.sin(a * lob + a0) + 0.07 * Math.sin(a * 9 + a0 * 3))); if (r >= 1) continue; const k = (((cy + y + S) | 0) % S) * S + (((cx + x + S) | 0) % S), v = H * Math.sqrt(1 - r * r) * (0.86 + 0.3 * leaf[k]); if (v > h[k]) { h[k] = v; id[k] = hue; } } }
  const col = new ImageData(S, S), nr = new ImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = y * S + x, k = i * 4, v = h[i], g = (0.22 + 0.78 * Math.min(1, v * 1.35)) * (0.72 + 0.5 * leaf[i]) * (0.8 + 0.4 * id[i]), w = id[i], dx = (h[y * S + ((x + S - 1) % S)] - h[y * S + ((x + 1) % S)]) * 3.4, dy = (h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x]) * 3.4, l = 1 / Math.hypot(dx, dy, 1); col.data.set([(84 + 22 * w) * g, 118 * g, (62 - 8 * w) * g, 255], k); nr.data.set([128 + dx * l * 126, 128 + dy * l * 126, 210, 255], k); }
  await both('canopy', S, col, nr, 0.84);
  return out;
});
for (const [k, v] of Object.entries(files)) { const b = Buffer.from(v, 'base64'); writeFileSync(`${OUT}${k}.webp`, b); console.log(k, `${(b.length / 1024) | 0} kB`); }
await browser.close();
