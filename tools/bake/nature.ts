/**
 * Packs CC0 photo textures from Poly Haven (https://polyhaven.com) into public/nature.
 * node tools/bake/nature.ts <folder with the downloaded JPGs>
 */
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const dir = process.argv[2], OUT = new URL('../../public/nature/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' }), page = await browser.newPage();
await page.route('http://bake/**', (r) => { const p = new URL(r.request().url()).pathname; return p === '/' ? r.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }) : r.fulfill({ contentType: 'image/jpeg', body: readFileSync(`${dir}${p}`) }); });
await page.goto('http://bake/');
const files = await page.evaluate(async () => {
  const S = 1024, load = async (n: string) => createImageBitmap(await (await fetch(`/${n}.jpg`)).blob());
  const cv = (w: number, h: number) => { const c = new OffscreenCanvas(w, h); return [c, c.getContext('2d', { willReadFrequently: true })!] as const; };
  const px = async (n: string, s = S) => { const [, g] = cv(s, s); g.imageSmoothingQuality = 'high'; g.drawImage(await load(n), 0, 0, s, s); return g.getImageData(0, 0, s, s); };
  const out: Record<string, string> = {};
  const save = async (n: string, c: OffscreenCanvas, q: number) => { const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: q })).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); out[n] = btoa(s); };
  const both = async (n: string, c: OffscreenCanvas, q: number) => { await save(n, c, q); const [h, g] = cv(c.width / 2, c.height / 2); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, h.width, h.height); await save(`${n}-s`, h, q); };
  const rnd = ((a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; })(5);
  // Tileable value noise.
  const noise = (n: number) => { const g = Array.from({ length: n * n }, rnd); return (x: number, y: number) => { x *= n; y *= n; const i = Math.floor(x), j = Math.floor(y), f = x - i, h = y - j, u = f * f * (3 - 2 * f), v = h * h * (3 - 2 * h), q = (a: number, b: number) => g[(((b % n) + n) % n) * n + (((a % n) + n) % n)]; return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - v) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * v; }; };

  // Ground layers, stacked: granite, mossy crags, sand, grass, forest floor. Tone: multiply per channel, saturation.
  const layers: ([string, [number, number, number], number] | null)[] = [['rock_boulder_dry', [0.76, 0.755, 0.77], 0.6], ['aerial_rocks_02', [0.95, 0.98, 1.05], 0.72], null, ['leafy_grass', [0.86, 1.0, 0.8], 1.0], ['forrest_ground_01', [0.8, 0.86, 0.72], 0.9]];
  const [A, a] = cv(S, S * layers.length), [B, b] = cv(S, S * layers.length);
  for (const [i, l] of layers.entries()) {
    const col = new ImageData(S, S), nr = new ImageData(S, S);
    if (l) {
      const d = await px(`${l[0]}_diff_2k`), n = await px(`${l[0]}_nor_gl_1k`), r = await px(`${l[0]}_rough_1k`), ao = await px(`${l[0]}_ao_1k`);
      for (let k = 0; k < S * S * 4; k += 4) { const y = d.data[k] * 0.3 + d.data[k + 1] * 0.59 + d.data[k + 2] * 0.11, o = 0.55 + 0.45 * (ao.data[k] / 255); for (let c = 0; c < 3; c++) col.data[k + c] = (y + (d.data[k + c] - y) * l[2]) * l[1][c] * o; col.data[k + 3] = 255; nr.data[k] = n.data[k]; nr.data[k + 1] = n.data[k + 1]; nr.data[k + 2] = r.data[k]; nr.data[k + 3] = 255; }
    } else {
      // Beach: grains, wind ripples, scattered shell and pebble specks.
      const n1 = noise(6), n2 = noise(23), n3 = noise(97), n4 = noise(410), h = new Float32Array(S * S), sp = new Float32Array(S * S);
      for (let k = 0; k < 900; k++) { const x = rnd() * S, y = rnd() * S, R = 1 + rnd() ** 4 * 9, v = rnd() > 0.35 ? -0.4 - rnd() * 0.3 : 0.35, e = 0.6 + rnd() * 0.4; for (let j = -R; j <= R; j++) for (let q = -R; q <= R; q++) { const m = 1 - (q * q) / (R * R) - (j * j) / (R * R * e * e); if (m > 0) sp[((y + j + S) % S | 0) * S + ((x + q + S) % S | 0)] = v * Math.min(1, m * 3); } }
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const u = x / S, v = y / S; h[y * S + x] = n1(u, v) * 3 + n2(u, v) * 1.2 + n3(u, v) * 0.5 + n4(u, v) * 0.35 + 0.35 * Math.sin((v * 21 + n1(u, v) * 1.6 + n2(u, v) * 0.35) * 6.2832) * n1(v, u) + Math.abs(sp[y * S + x]) * 2; }
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const q = y * S + x, k = q * 4, g = 0.8 + 0.13 * n1(x / S, y / S) + 0.16 * (n4(x / S, y / S) - 0.5) + 0.12 * (n3(x / S, y / S) - 0.5) + sp[q] * 0.55, nx = (h[y * S + ((x + S - 1) % S)] - h[y * S + ((x + 1) % S)]) * 0.9, ny = (h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x]) * 0.9; col.data.set([212 * g, 193 * g, 158 * g, 255], k); nr.data.set([128 + nx * 110, 128 + ny * 110, 225, 255], k); }
    }
    a.putImageData(col, 0, i * S); b.putImageData(nr, 0, i * S);
  }
  await both('ground', A, 0.8); await both('ground-nr', B, 0.84);

  // Foliage cards: pine spray, spruce branch, birch leaves, juniper. Base of the branch at the bottom centre.
  const tw = await px('pine_tree_01_twig_diff_2k', 2048), al = await px('pine_twig_alpha', 2048);
  const cut = (x: number, y: number, w: number, h: number) => { const [c, g] = cv(w, h), im = new ImageData(w, h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = ((y + j) * 2048 + x + i) * 4, q = (j * w + i) * 4; im.data.set([tw.data[k], tw.data[k + 1], tw.data[k + 2], al.data[k]], q); }
    // Keep the largest connected piece: neighbours on the sheet reach into the corners.
    const id = new Int32Array(w * h), sz = [0]; for (let s0 = 0; s0 < w * h; s0++) { if (id[s0] || im.data[s0 * 4 + 3] < 40) continue; const n = sz.length, st = [s0]; id[s0] = n; let z = 0; while (st.length) { const p = st.pop()!; z++; for (const o of [p - 1, p + 1, p - w, p + w]) if (o >= 0 && o < w * h && !id[o] && im.data[o * 4 + 3] >= 40 && Math.abs((o % w) - (p % w)) < 2) { id[o] = n; st.push(o); } } sz.push(z); }
    const best = sz.indexOf(Math.max(...sz)); for (let p = 0; p < w * h; p++) if (id[p] !== best) im.data[p * 4 + 3] = 0;
    g.putImageData(im, 0, 0); return c; };
  const t1 = cut(60, 80, 340, 830), t2 = cut(1370, 690, 560, 380), [T, t] = cv(1024, 1024);
  const twig = (x: number, y: number, ang: number, len: number, lum: number) => { t.save(); t.translate(x, y); t.rotate(ang); t.filter = `brightness(${lum}) saturate(1.1) hue-rotate(14deg)`; if (rnd() > 0.4) { const w = (len * 340) / 830; t.drawImage(t1, -w / 2 - w * 0.03, -len, w, len); } else { t.rotate(-Math.PI / 2); const h = (len * 380) / 560; t.drawImage(t2, 0, -h * 0.55, len, h); } t.restore(); };
  const stem = (pts: number[][], w: number, c: string) => { t.strokeStyle = c; t.lineCap = 'round'; for (let i = 1; i < pts.length; i++) { t.lineWidth = w * (1 - (i / pts.length) * 0.75); t.beginPath(); t.moveTo(pts[i - 1][0], pts[i - 1][1]); t.lineTo(pts[i][0], pts[i][1]); t.stroke(); } };
  const clip = (cx: number, cy: number, f: () => void) => { t.save(); t.beginPath(); t.rect(cx + 3, cy + 3, 506, 506); t.clip(); t.translate(cx + 256, cy + 508); f(); t.restore(); };
  const branch = (n: number, spread: number, len: number, lum: number, droop: number) => { for (let i = 0; i < n; i++) { const f = i / (n - 1), side = i % 2 ? 1 : -1, y = -40 - f * 330, l = len * (1 - 0.5 * f) * (0.8 + rnd() * 0.4), a = side * (spread * (1 - 0.65 * f) + rnd() * 0.25) + side * droop, x0 = Math.sin(f * 2.4) * 8; if (i < n - 3) stem([[x0, y], [x0 + Math.sin(a) * l * 0.6, y - Math.cos(a) * l * 0.6]], 5, '#4a3a2b'); for (const k of [0.25, 0.6]) twig(x0 + Math.sin(a) * l * k, y - Math.cos(a) * l * k, a + (rnd() - 0.5) * 0.9, l * 0.62, lum * (0.75 + rnd() * 0.5)); } };
  clip(0, 0, () => { stem([[0, 0], [3, -140], [8, -280], [2, -390]], 13, '#5d4632'); branch(26, 1.15, 240, 1.25, 0); });
  clip(512, 0, () => { stem([[0, 0], [2, -200], [0, -440]], 11, '#46382c'); branch(44, 1.25, 205, 0.85, 0.12); });
  clip(0, 512, () => { for (let i = 0; i < 16; i++) { const a = (rnd() - 0.5) * 1.7, l = 180 + rnd() * 200; stem([[0, -20], [Math.sin(a) * l * 0.5, -40 - Math.cos(a) * l * 0.5], [Math.sin(a * 1.2) * l, -20 - Math.cos(a) * l]], 5, '#4d3c30'); } for (let i = 0; i < 1150; i++) { const L = i % 14, a0 = -1.25 + (L / 13) * 2.5, l0 = 150 + ((L * 97) % 11) * 26, f = 0.35 + rnd() * 0.65, w0 = 34 + 26 * f, x = Math.sin(a0) * l0 * f + (rnd() + rnd() - 1) * w0, y = -30 - Math.cos(a0) * l0 * f * 1.05 + (rnd() + rnd() - 1) * w0, s = 6.5 + rnd() * 6, d = i / 1150, hu = 76 + rnd() * 16, li = 12 + d * 17 + rnd() * 8; t.save(); t.translate(x, y); t.rotate(rnd() * 6.283); t.scale(1, 0.45 + rnd() * 0.5); t.fillStyle = `hsl(${hu} ${36 + rnd() * 12}% ${li}%)`; t.beginPath(); t.moveTo(0, -s * 1.15); t.quadraticCurveTo(s, -s * 0.1, 0, s); t.quadraticCurveTo(-s, -s * 0.1, 0, -s * 1.15); t.fill(); t.strokeStyle = `hsl(${hu} 35% ${li + 9}%)`; t.lineWidth = 1; t.beginPath(); t.moveTo(0, -s); t.lineTo(0, s); t.stroke(); t.restore(); } });
  clip(512, 512, () => { for (let i = 0; i < 70; i++) { const a = (rnd() - 0.5) * 2.6, r = 40 + rnd() * 250; twig(Math.sin(a) * r * 0.8, -30 - Math.cos(a) * r, a * 0.8 + (rnd() - 0.5) * 0.7, 120 + rnd() * 70, 0.9 + rnd() * 0.55); } });
  // Fill clear texels with leaf colour so mip levels do not pick up black.
  const im = t.getImageData(0, 0, 1024, 1024), D = im.data; for (let q = 0; q < 4; q++) { const ox = (q % 2) * 512, oy = (q >> 1) * 512, m = [0, 0, 0, 0]; for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) { const k = ((oy + y) * 1024 + ox + x) * 4, w = D[k + 3]; if (w > 200) { m[0] += D[k]; m[1] += D[k + 1]; m[2] += D[k + 2]; m[3]++; } } for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) { const k = ((oy + y) * 1024 + ox + x) * 4, w = D[k + 3] / 255; for (let c = 0; c < 3; c++) D[k + c] = D[k + c] * w + (m[c] / m[3]) * (1 - w); D[k + 3] = Math.max(D[k + 3], 1); } } t.putImageData(im, 0, 0);
  await both('foliage', T, 0.82);

  const [K, k] = cv(S, S), [N, n] = cv(S, S), w = await px('teak_veneer_diff_2k'), wn = await px('teak_veneer_nor_gl_1k'), wr = await px('teak_veneer_rough_1k');
  for (let i = 0; i < S * S * 4; i += 4) { wn.data[i + 2] = wr.data[i]; } k.putImageData(w, 0, 0); n.putImageData(wn, 0, 0); await both('teak', K, 0.8); await both('teak-nr', N, 0.8);
  return out;
});
for (const [k, v] of Object.entries(files)) { const b = Buffer.from(v, 'base64'); writeFileSync(`${OUT}${k}.webp`, b); console.log(k, `${(b.length / 1024) | 0} kB`); }
await browser.close();
