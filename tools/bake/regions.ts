/**
 * Foliage and wall sheets for the regions outside Sweden, packed into public/nature.
 * node tools/bake/regions.ts <folder with one subfolder per Poly Haven asset>
 * CC0 photo material from https://polyhaven.com: island_tree_02, searsia_lucida and shrub_03 (leaves), clay_roof_tiles,
 * thatch_roof_angled and plastered_wall. Palm fronds, grasses, cypress, agave, stone and brick are drawn here; pine comes from foliage.webp.
 */
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync } from 'node:fs';

const dir = process.argv[2], OUT = new URL('../../public/nature/', import.meta.url).pathname;
const browser = await chromium.launch({ channel: 'chrome' }), page = await browser.newPage();
await page.route('http://bake/**', (r) => { const p = new URL(r.request().url()).pathname; return p === '/' ? r.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }) : p === '/foliage.webp' ? r.fulfill({ contentType: 'image/webp', body: readFileSync(`${OUT}foliage.webp`) }) : r.fulfill({ contentType: 'image/jpeg', body: readFileSync(`${dir}${p}`) }); });
await page.goto('http://bake/');
const files = await page.evaluate(async () => {
  type G = OffscreenCanvasRenderingContext2D;
  const load = async (n: string) => createImageBitmap(await (await fetch(`/${n}`)).blob());
  const cv = (w: number, h: number) => { const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingQuality = 'high'; return [c, g] as const; };
  const px = async (n: string, s: number) => { const [, g] = cv(s, s); g.drawImage(await load(n), 0, 0, s, s); return g.getImageData(0, 0, s, s); };
  const out: Record<string, string> = {};
  const save = async (n: string, c: OffscreenCanvas, q: number) => { const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: q })).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); out[n] = btoa(s); };
  const both = async (n: string, c: OffscreenCanvas, q: number) => { await save(n, c, q); const [h, g] = cv(c.width / 2, c.height / 2); g.drawImage(c, 0, 0, h.width, h.height); await save(`${n}-s`, h, q); };
  const rnd = ((a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; })(8);
  const mid = () => rnd() + rnd() - 1;

  // Single leaves, base at the bottom centre, cut from the photos by brightness, or along an oval where the backdrop is filled in.
  const sprite = (img: ImageBitmap, [x0, y0]: number[], [x1, y1]: number[], width: number, oval: boolean) => {
    const len = Math.hypot(x0 - x1, y0 - y1), w = Math.ceil(width), h = Math.ceil(len * 1.02), [c, g] = cv(w, h);
    g.save(); if (oval) { g.beginPath(); g.moveTo(w / 2, 2); g.bezierCurveTo(w * 0.78, h * 0.2, w * 1.02, h * 0.55, w * 0.88, h * 0.82); g.bezierCurveTo(w * 0.74, h * 0.97, w * 0.6, h * 0.95, w / 2, h - 2); g.bezierCurveTo(w * 0.4, h * 0.95, w * 0.26, h * 0.97, w * 0.12, h * 0.82); g.bezierCurveTo(-w * 0.02, h * 0.55, w * 0.22, h * 0.2, w / 2, 2); g.clip(); }
    g.translate(w / 2, h); g.rotate(-Math.atan2(x0 - x1, y1 - y0)); g.drawImage(img, -x1, -y1); g.restore();
    if (!oval) { const d = g.getImageData(0, 0, w, h); for (let i = 0; i < d.data.length; i += 4) { const m = Math.max(d.data[i], d.data[i + 1], d.data[i + 2]); d.data[i + 3] = m < 34 ? 0 : Math.min(255, (m - 34) * 9); } g.putImageData(d, 0, 0); }
    return c; };
  const isl = await load('island_tree_02/textures/island_tree_02_leaves_diff_1k.jpg'), sea = await load('searsia_lucida/textures/searsia_lucida_diff_1k.jpg'), shr = await load('shrub_03/textures/shrub_03_diff_1k.jpg'), nordic = await load('foliage.webp');
  const tropic = [[92, 22, 98, 408, 140], [281, 22, 283, 400, 182], [612, 48, 610, 370, 140], [720, 22, 771, 422, 128], [85, 645, 93, 995, 172], [287, 592, 322, 1000, 140]].map(([a, b, c, d, w]) => sprite(isl, [a, b], [c, d], w, false));
  const waxy = [[60, 80, 180, 213, 84], [338, 77, 230, 170, 62], [437, 143, 288, 215, 88], [577, 30, 530, 202, 84], [40, 216, 170, 384, 118], [192, 243, 312, 402, 100], [507, 255, 378, 380, 98]].map(([a, b, c, d, w]) => sprite(sea, [a, b], [c, d], w, false));
  const ovate = [[170, 322, 183, 612, 262], [388, 130, 428, 340, 176], [538, 394, 546, 560, 118], [603, 628, 632, 905, 250]].map(([a, b, c, d, w]) => sprite(shr, [a, b], [c, d], w, true));

  const [T, t0] = cv(1024, 1536); let t: G = t0;
  const clear = () => t.clearRect(0, 0, 1024, 1536);
  const cell = (cx: number, cy: number, f: () => void) => { const [c, g] = cv(512, 512); t = g; g.save(); g.beginPath(); g.rect(3, 3, 506, 506); g.clip(); g.translate(256, 508); f(); g.restore(); t = t0; t0.drawImage(c, cx * 512, cy * 512); };
  /** Leaf stamp: length in pixels, width factor, brightness, plus a colour filter shared by the species. */
  const leaf = (set: OffscreenCanvas[], x: number, y: number, a: number, len: number, wf: number, lum: number, tone: string) => { const s = set[(rnd() * set.length) | 0], w = ((len * s.width) / s.height) * wf; t.save(); t.translate(x, y); t.rotate(a); t.filter = `${tone} brightness(${lum.toFixed(2)})`; t.drawImage(s, -w / 2, -len, w, len); t.restore(); };
  const line = (pts: number[][], w: number, c: string) => { t.strokeStyle = c; t.lineCap = 'round'; for (let i = 1; i < pts.length; i++) { t.lineWidth = Math.max(1, w * (1 - (i / pts.length) * 0.7)); t.beginPath(); t.moveTo(pts[i - 1][0], pts[i - 1][1]); t.lineTo(pts[i][0], pts[i][1]); t.stroke(); } };
  /** Twigs fanning out from the base with leaves along each: the shaded ones first, the sunlit ones last. */
  const spray = (o: { set: OffscreenCanvas[]; twigs: number; fan: number; reach: [number, number]; per: number; len: number; wf: number; tone: string; bark: string; lum: [number, number]; angle?: number; curl?: number; bloom?: () => void }) => {
    const tw = Array.from({ length: o.twigs }, (_, i) => { const a = (((i + 0.5) / o.twigs) * 2 - 1) * o.fan + mid() * 0.12, l = o.reach[0] + rnd() * (o.reach[1] - o.reach[0]) * (1 - 0.35 * Math.abs(a / o.fan)), c = mid() * (o.curl ?? 0.35); return (f: number) => [Math.sin(a + c * f) * l * f, -14 - Math.cos(a + c * f) * l * f, a + c * f * 2]; });
    for (const f of tw) line([0, 0.25, 0.5, 0.75, 1].map((q) => f(q)), 7, o.bark);
    const n = o.twigs * o.per; for (let i = 0; i < n; i++) { const d = i / n, f = tw[(rnd() * o.twigs) | 0], q = 0.22 + 0.8 * Math.pow(rnd(), 0.75), [x, y, a] = f(Math.min(1, q)), side = rnd() > 0.5 ? 1 : -1; leaf(o.set, x + mid() * 14, y + mid() * 14, a + side * (o.angle ?? 0.9) * (0.5 + rnd() * 0.9), o.len * (0.7 + rnd() * 0.55), o.wf * (0.6 + rnd() * 0.5), o.lum[0] + (o.lum[1] - o.lum[0]) * d * (0.75 + rnd() * 0.5), o.tone); }
    if (o.bloom) for (let i = 0; i < n * 0.4; i++) { const [x, y] = tw[(rnd() * o.twigs) | 0](0.4 + rnd() * 0.62); t.save(); t.translate(x + mid() * 26, y + mid() * 26); t.rotate(rnd() * 6.28); o.bloom(); t.restore(); } };
  const petals = (n: number, r: number, c: () => string) => () => { t.filter = 'none'; for (let i = 0; i < n; i++) { t.fillStyle = c(); t.beginPath(); t.ellipse(r * 0.55, 0, r * 0.62, r * 0.42, 0, 0, 7); t.fill(); t.rotate(6.283 / n); } };
  /** Grass-like blades from one root. */
  const blades = (n: number, len: [number, number], fan: number, arch: number, w: number, col: (d: number) => string) => { for (let i = 0; i < n; i++) { const a = mid() * fan, l = len[0] + rnd() * (len[1] - len[0]), x0 = mid() * 46, b = Math.sign(a || 1) * arch * (0.4 + rnd()), x1 = x0 + Math.sin(a) * l * 0.55, y1 = -Math.cos(a) * l * 0.62, x2 = x0 + Math.sin(a + b) * l, y2 = -Math.cos(a + b * 0.9) * l; t.fillStyle = col(i / n); t.beginPath(); t.moveTo(x0 - w, 0); t.quadraticCurveTo(x1 - w * 0.8, y1, x2, y2); t.quadraticCurveTo(x1 + w * 0.8, y1, x0 + w, 0); t.fill(); } };
  /** Fill clear texels with the cell's leaf colour so mip levels do not pick up black. */
  const bleed = () => { const im = t0.getImageData(0, 0, 1024, 1536), D = im.data; for (let q = 0; q < 6; q++) { const ox = (q % 2) * 512, oy = (q >> 1) * 512, m = [0, 0, 0, 0]; for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) { const k = ((oy + y) * 1024 + ox + x) * 4; if (D[k + 3] > 200) { for (let c = 0; c < 3; c++) m[c] += D[k + c]; m[3]++; } } for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) { const k = ((oy + y) * 1024 + ox + x) * 4, w = D[k + 3] / 255; for (let c = 0; c < 3; c++) D[k + c] = D[k + c] * w + (m[c] / Math.max(1, m[3])) * (1 - w); D[k + 3] = Math.max(D[k + 3], 1); } } t0.putImageData(im, 0, 0); };
  const pine = (tone: string) => { t.filter = tone; t.drawImage(nordic, 0, 0, 512, 512, -256, -508, 512, 512); t.filter = 'none'; };

  // Denmark: beech, hawthorn, dune pine, marram grass, beach rose, reeds.
  cell(0, 0, () => spray({ set: ovate, twigs: 13, fan: 1.35, reach: [250, 470], per: 46, len: 47, wf: 0.8, tone: 'hue-rotate(20deg) saturate(0.78)', bark: '#5a5046', lum: [0.34, 0.78] }));
  cell(1, 0, () => spray({ set: ovate, twigs: 15, fan: 1.4, reach: [200, 440], per: 78, len: 27, wf: 0.85, tone: 'hue-rotate(26deg) saturate(0.7)', bark: '#54493d', lum: [0.28, 0.66] }));
  cell(0, 1, () => pine('brightness(0.95) saturate(0.95)'));
  cell(1, 1, () => { blades(150, [170, 400], 0.5, 0.75, 3.2, (d) => (rnd() > 0.72 ? `hsl(${42 + rnd() * 8} 38% ${44 + d * 20}%)` : `hsl(${74 + rnd() * 26} ${20 + rnd() * 10}% ${22 + d * 26}%)`)); for (let i = 0; i < 9; i++) { const a = mid() * 0.35, l = 380 + rnd() * 90; line([[mid() * 30, 0], [Math.sin(a) * l * 0.5, -l * 0.5], [Math.sin(a) * l, -l]], 3.5, '#b7a673'); t.save(); t.translate(Math.sin(a) * l, -l + 26); t.rotate(a); t.fillStyle = `hsl(42 40% ${58 + rnd() * 12}%)`; t.beginPath(); t.ellipse(0, 0, 6.5, 42, 0, 0, 7); t.fill(); t.restore(); } });
  cell(0, 2, () => spray({ set: ovate, twigs: 14, fan: 1.35, reach: [210, 430], per: 62, len: 31, wf: 0.75, tone: 'hue-rotate(24deg) saturate(0.85)', bark: '#5c4a3a', lum: [0.32, 0.8], bloom: () => { if (rnd() > 0.16) return; petals(5, 12, () => `hsl(${326 + rnd() * 10} ${56 + rnd() * 14}% ${52 + rnd() * 18}%)`)(); t.fillStyle = '#e2c64e'; t.beginPath(); t.arc(0, 0, 3.5, 0, 7); t.fill(); } }));
  cell(1, 2, () => { blades(120, [250, 460], 0.16, 0.35, 4, (d) => (rnd() > 0.6 ? `hsl(${46 + rnd() * 8} 36% ${40 + d * 20}%)` : `hsl(${78 + rnd() * 18} 28% ${20 + d * 20}%)`)); for (let i = 0; i < 26; i++) { const a = mid() * 0.2, x = mid() * 90, l = 400 + rnd() * 80; line([[x * 0.4, 0], [x + Math.sin(a) * l, -l]], 3, '#a8986a'); t.save(); t.translate(x + Math.sin(a) * l, -l + 18); t.rotate(a + 0.25); t.fillStyle = `hsl(${24 + rnd() * 10} 24% ${30 + rnd() * 16}%)`; t.beginPath(); t.ellipse(0, 0, 8, 30, 0, 0, 7); t.fill(); t.restore(); } });
  bleed(); await both('foliage-denmark', T, 0.8); clear();

  // Caribbean: coconut frond (whole, seen from above), broad leaves, sea grape, undergrowth, bougainvillea, flamboyant.
  cell(0, 0, () => { const N = 62; for (const lum of [0, 1]) for (let i = 0; i < N; i++) for (const s of [-1, 1]) { const f = i / (N - 1), y = -26 - f * 424, l = 232 * Math.pow(Math.sin(Math.PI * (0.16 + 0.82 * f)), 0.75) * (0.86 + rnd() * 0.2), a = s * (1.28 - 0.85 * f + mid() * 0.1), sag = s * 0.22, x1 = Math.sin(a) * l * 0.55, y1 = y - Math.cos(a) * l * 0.55, x2 = Math.sin(a + sag) * l, y2 = y - Math.cos(a + sag) * l, w = 5.2 * (1 - 0.35 * f), dry = rnd() > 0.93; if ((i + (s > 0 ? 1 : 0)) % 2 !== lum) continue; t.fillStyle = dry ? `hsl(44 40% ${38 + rnd() * 12}%)` : `hsl(${70 + rnd() * 14} ${46 + rnd() * 10}% ${17 + lum * 8 + rnd() * 8}%)`; t.beginPath(); t.moveTo(0, y + w); t.quadraticCurveTo(x1, y1 + w, x2, y2); t.quadraticCurveTo(x1, y1 - w, 0, y - w); t.fill(); t.strokeStyle = `hsl(66 38% ${36 + lum * 8}%)`; t.lineWidth = 1; t.beginPath(); t.moveTo(0, y); t.quadraticCurveTo(x1, y1, x2, y2); t.stroke(); } line([[0, 0], [0, -160], [0, -330], [0, -470]], 11, '#9a9a4c'); });
  cell(1, 0, () => spray({ set: tropic, twigs: 11, fan: 1.35, reach: [230, 440], per: 24, len: 92, wf: 0.95, tone: 'hue-rotate(10deg) saturate(1.05)', bark: '#5d5040', lum: [0.5, 1.25] }));
  cell(0, 1, () => spray({ set: ovate, twigs: 10, fan: 1.35, reach: [210, 440], per: 22, len: 74, wf: 1.25, tone: 'hue-rotate(14deg) saturate(0.72)', bark: '#7a6350', lum: [0.42, 0.92], angle: 1.1 }));
  cell(1, 1, () => { for (let i = 0; i < 46; i++) { const d = i / 46, a = mid() * 1.35, l = 230 + rnd() * 230; leaf(tropic, mid() * 30, -4, a, l * (0.75 + 0.25 * Math.cos(a)), 0.62, 0.45 + d * 0.75, 'hue-rotate(16deg) saturate(1.1)'); } });
  cell(0, 2, () => spray({ set: ovate, twigs: 13, fan: 1.35, reach: [220, 450], per: 26, len: 34, wf: 0.75, tone: 'hue-rotate(22deg) saturate(0.8)', bark: '#6b5a48', lum: [0.35, 0.75], bloom: () => { const h = 312 + rnd() * 16, l = 34 + rnd() * 20; petals(3, 14, () => `hsl(${h} ${62 + rnd() * 12}% ${l + rnd() * 8}%)`)(); t.rotate(1); petals(3, 11, () => `hsl(${h} 66% ${l + 8}%)`)(); } }));
  cell(1, 2, () => spray({ set: waxy, twigs: 14, fan: 1.4, reach: [230, 450], per: 60, len: 24, wf: 0.6, tone: 'hue-rotate(8deg) saturate(1.2)', bark: '#77685a', lum: [0.4, 0.85], bloom: () => { if (rnd() > 0.4) return; petals(4, 12, () => `hsl(${6 + rnd() * 12} ${74 + rnd() * 10}% ${40 + rnd() * 14}%)`)(); } }));
  bleed(); await both('foliage-caribbean', T, 0.8); clear();

  // Mediterranean: olive, cypress, stone pine, macchia, agave blade, oleander.
  cell(0, 0, () => spray({ set: waxy, twigs: 17, fan: 1.4, reach: [220, 470], per: 52, len: 44, wf: 0.36, tone: 'saturate(0.42)', bark: '#7d7468', lum: [0.42, 1.25], angle: 0.6 }));
  cell(1, 0, () => { for (let i = 0; i < 2600; i++) { const d = i / 2600, f = Math.pow(rnd(), 0.8), w = 215 * Math.sin(Math.PI * Math.min(0.97, 0.18 + 0.82 * f)) ** 0.7, x = mid() * w, y = -10 - f * 440, a = (x / 215) * 0.55 + mid() * 0.35, l = 24 + rnd() * 34; t.strokeStyle = `hsl(${86 + rnd() * 26} ${22 + rnd() * 14}% ${7 + d * 15 + rnd() * 7}%)`; t.lineWidth = 4.5 - d * 1.5; t.lineCap = 'round'; t.beginPath(); t.moveTo(x, y); t.quadraticCurveTo(x + Math.sin(a) * l * 0.6, y - l * 0.5, x + Math.sin(a * 0.4) * l, y - l); t.stroke(); } });
  cell(0, 1, () => pine('brightness(1.25) saturate(1.15) hue-rotate(-8deg)'));
  cell(1, 1, () => spray({ set: waxy, twigs: 17, fan: 1.42, reach: [200, 450], per: 70, len: 30, wf: 0.62, tone: 'hue-rotate(6deg) saturate(0.85)', bark: '#6a5c4c', lum: [0.34, 0.86] }));
  cell(0, 2, () => { const g = t.createLinearGradient(-120, 0, 120, 0); for (const [o, c] of [[0, '#8d9468'], [0.1, '#5f7466'], [0.42, '#8ba091'], [0.55, '#7b9284'], [0.9, '#566b5e'], [1, '#97a072']] as const) g.addColorStop(o, c); t.fillStyle = g; t.beginPath(); t.moveTo(-62, 0); t.bezierCurveTo(-120, -160, -92, -330, 0, -500); t.bezierCurveTo(92, -330, 120, -160, 62, 0); t.fill(); for (let i = 0; i < 260; i++) { t.fillStyle = `rgba(${rnd() > 0.5 ? '210,222,205' : '40,56,46'},0.10)`; t.fillRect(mid() * 90, -rnd() * 400, 1.5 + rnd() * 2, 30 + rnd() * 60); } });
  cell(1, 2, () => spray({ set: waxy, twigs: 15, fan: 1.2, reach: [260, 470], per: 34, len: 62, wf: 0.4, tone: 'saturate(0.95)', bark: '#6a5c4c', lum: [0.4, 0.85], angle: 0.6, bloom: () => { if (rnd() > 0.42) return; petals(5, 13, () => `hsl(${334 + rnd() * 14} ${60 + rnd() * 14}% ${62 + rnd() * 16}%)`)(); } }));
  bleed(); await both('foliage-mediterranean', T, 0.8);

  // Walls and roofs, stacked: plaster, clay tiles, thatch, rubble stone, brick. Normals in rg, roughness in b.
  const S = 512, L = 5, [A, a] = cv(S, S * L), [B, b] = cv(S, S * L);
  const nz = (n: number) => { const g = Array.from({ length: n * n }, rnd); return (x: number, y: number) => { x *= n; y *= n; const i = Math.floor(x), j = Math.floor(y), f = x - i, h = y - j, u = f * f * (3 - 2 * f), v = h * h * (3 - 2 * h), q = (c: number, d: number) => g[(((d % n) + n) % n) * n + (((c % n) + n) % n)]; return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - v) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * v; }; };
  for (const [i, [n, gain, sat]] of ([['plastered_wall', 1.32, 0.35], ['clay_roof_tiles', 1.45, 0.82], ['thatch_roof_angled', 1.55, 0.9]] as const).entries()) {
    const d = await px(`${n}/${n}_diff_1k.jpg`, S), m = await px(`${n}/${n}_nor_gl_1k.jpg`, S), r = await px(`${n}/${n}_rough_1k.jpg`, S);
    for (let k = 0; k < S * S * 4; k += 4) { const y = d.data[k] * 0.3 + d.data[k + 1] * 0.59 + d.data[k + 2] * 0.11; for (let c = 0; c < 3; c++) d.data[k + c] = (y + (d.data[k + c] - y) * sat) * gain; m.data[k + 2] = r.data[k]; }
    a.putImageData(d, 0, i * S); b.putImageData(m, 0, i * S);
  }
  const relief = (row: number, h: Float32Array, col: (x: number, y: number, k: number) => number[], bump: number, rough: number) => { const d = new ImageData(S, S), m = new ImageData(S, S); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const k = y * S + x, q = (i: number, j: number) => h[((j + S) % S) * S + ((i + S) % S)], c = col(x / S, y / S, k); d.data.set([c[0], c[1], c[2], 255], k * 4); m.data.set([128 + (q(x - 1, y) - q(x + 1, y)) * bump, 128 + (q(x, y + 1) - q(x, y - 1)) * bump, rough, 255], k * 4); } a.putImageData(d, 0, row * S); b.putImageData(m, 0, row * S); };
  { // Field stones in loose courses: nearest and second nearest centre on a wrapped, flattened grid.
    const n1 = nz(9), n2 = nz(40), n3 = nz(150), GX = 11, GY = 17, cx: number[][] = Array.from({ length: GX * GY }, () => [rnd() * 0.7 + 0.15, rnd() * 0.5 + 0.25, rnd(), rnd()]), h = new Float32Array(S * S), id = new Int32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const u = (x / S) * GX + (n1(x / S, y / S) - 0.5) * 0.7, v = (y / S) * GY + (n1(y / S, x / S) - 0.5) * 0.6, i = Math.floor(u), j = Math.floor(v); let d1 = 9, d2 = 9, w = 0; for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) { const c = ((j + q + GY) % GY) * GX + ((i + p + GX) % GX), o = cx[c], dx = i + p + o[0] + ((j + q) & 1) * 0.0 - u, dy = j + q + o[1] - v, d = Math.max(Math.abs(dx) * 0.95, Math.abs(dy)) * 0.6 + Math.hypot(dx, dy) * 0.4; if (d < d1) { d2 = d1; d1 = d; w = c; } else if (d < d2) d2 = d; } const e = Math.min(1, (d2 - d1) * 5); h[y * S + x] = Math.sqrt(e) * 3 + n2(x / S, y / S) * 0.8 + n3(x / S, y / S) * 0.5; id[y * S + x] = w; }
    relief(3, h, (x, y, k) => { const o = cx[id[k]], l = Math.min(1, h[k] / 3.1), g = (0.34 + 0.66 * l) * (0.72 + o[2] * 0.42) * (0.8 + 0.4 * n2(x, y)) * (0.86 + 0.28 * n3(x, y)); return [214 * g, (203 + o[3] * 8) * g, (180 + o[3] * 22) * g]; }, 46, 225);
  }
  { // Brick in running bond.
    const n2 = nz(30), n3 = nz(140), NX = 8, NY = 28, tone = Array.from({ length: NX * NY }, rnd), h = new Float32Array(S * S), id = new Int32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const j = Math.floor((y / S) * NY), u = (x / S) * NX + (j & 1) * 0.5, i = Math.floor(u) % NX, f = u % 1, g = ((y / S) * NY) % 1, e = Math.min(1, Math.min(f, 1 - f) * 22, Math.min(g, 1 - g) * 7); h[y * S + x] = e * 1.6 + n3(x / S, y / S) * 0.6; id[y * S + x] = j * NX + i; }
    relief(4, h, (x, y, k) => { const m = Math.min(1, h[k] / 1.7), g = 0.72 + 0.5 * tone[id[k]] * 0.6 + 0.2 * (n2(x, y) - 0.5) + 0.22 * (n3(x, y) - 0.5); return m < 0.62 ? [176, 168, 154] : [205 * g, 196 * g, 190 * g]; }, 60, 220);
  }
  await both('walls', A, 0.78); await both('walls-nr', B, 0.8);
  return out;
});
for (const [k, v] of Object.entries(files)) { const b = Buffer.from(v, 'base64'); writeFileSync(`${OUT}${k}.webp`, b); console.log(k, `${(b.length / 1024) | 0} kB`); }
await browser.close();
