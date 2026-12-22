import * as THREE from 'three';
import type { BoatSpec } from '../sim/boats.ts';
import { lerp, mulberry } from '../sim/math.ts';
import type { Livery } from './boatParts.ts';
import { BATTENS } from './foilers.ts';
import { quality } from './assets.ts';

/** Paint and sail graphics for the foiling classes. Every hue gets its own design, so a fleet reads apart at a distance. */

type G = CanvasRenderingContext2D;
interface Inks { base: string; hot: string; deep: string; lite: string; ink: string; onHot: string; design: number }
const col = (c: THREE.Color) => `#${c.getHexString()}`;
const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
const mix = (a: string, b: string, k: number) => col(new THREE.Color(a).lerp(new THREE.Color(b), k));

function inks(l: Livery): Inks {
  const base = new THREE.Color(l.hull), a = new THREE.Color(l.accent), h = a.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace), deg = h.h * 360;
  // Graphite on a dark hull would vanish: those boats race in silver.
  const grey = h.s < 0.18, hot = grey && Math.abs(lum(a) - lum(base)) < 0.12 ? new THREE.Color('#c3cace') : a.clone().multiplyScalar(1.12);
  const design = grey ? 1 : deg < 20 || deg > 330 ? 0 : deg < 70 ? 1 : deg < 165 ? 2 : deg < 200 ? 3 : deg < 245 ? 4 : 5;
  return { base: l.hull, hot: col(hot), deep: mix(col(hot), '#06080a', 0.55), lite: mix(col(hot), '#ffffff', 0.62), ink: lum(base) > 0.35 ? '#14181d' : '#f3f4f1', onHot: lum(hot) > 0.32 ? '#101317' : '#f6f6f2', design };
}
const poly = (g: G, c: string, p: number[]) => { g.fillStyle = c; g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.closePath(); g.fill(); };
const word = (g: G, s: string, x: number, y: number, h: number, c: string, align: CanvasTextAlign = 'center') => { g.fillStyle = c; g.textAlign = align; g.textBaseline = 'middle'; g.font = `italic 800 ${h}px Barlow, "Helvetica Neue", Arial, sans-serif`; g.fillText(s, x, y); };
const canvas = (w: number, h: number): [HTMLCanvasElement, G] => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')!]; };
const finish = (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = quality.aniso; return t; };

/** Height range of the topsides in the hull texture, metres. */
export const SIDE = [-0.75, 1.45] as const;
export const DARK_UV = [0.012, 0.988] as const;

/** One side drawn in metres: x forward from amidships, y up. */
function topsides(g: G, k: Inks, l: Livery, flip: boolean) {
  const { hot, deep, lite, ink, onHot, base } = k, A = -10.4, B = 10.4, top = 1.5, bot = -0.02;
  g.fillStyle = base; g.fillRect(A, SIDE[0], B - A, top - SIDE[0]);
  let tx = 4.3, tc = ink, nx = -7.7, nc = onHot;
  if (k.design === 0) { // Slabs leaning into the wind, packed aft.
    poly(g, hot, [A, bot, -5.2, bot, -4.2, top, A, top]); let x = -4.75; for (const w of [0.9, 0.5, 0.24]) { poly(g, hot, [x, bot, x + w, bot, x + w + 1, top, x + 1, top]); x += w + 0.38; }
    poly(g, hot, [7.6, bot, B, bot, B, top, 8.6, top]); poly(g, lite, [7.2, bot, 7.45, bot, 8.45, top, 8.2, top]);
  } else if (k.design === 1) { // A long wedge opening aft, and a painted bow.
    poly(g, hot, [2.9, 1.0, A, bot, A, 1.0]); poly(g, lite, [2.9, 1.06, A, 1.06, A, 1.14, 2.9, 1.08]); poly(g, hot, [8.3, bot, B, bot, B, top, 9.4, top]); tx = 5.4; tc = ink; nx = -7.4; poly(g, deep, [A, bot, -8.9, bot, -8.6, 1, A, 1]);
  } else if (k.design === 2) { // Chevrons thinning out towards the bow.
    for (let i = 0; i < 11; i++) { const x = -10.6 + i * 1.12, w = 1.12 * (1 - i / 11) * 0.92; poly(g, i % 3 === 2 ? lite : hot, [x, bot, x + w, bot, x + w + 0.8, 0.62, x + w, top, x, top, x + 0.8, 0.62]); }
    poly(g, hot, [8.7, bot, B, bot, B, top, 8.7, top, 9.4, 0.62]); tx = 5.4; nc = '';
  } else if (k.design === 3) { // Facets, like cut ice.
    const r = mulberry(11), P: [number, number][][] = []; for (let i = 0; i <= 14; i++) P.push([[A + i * 1.49, bot], [A + i * 1.49 + (r() - 0.5) * 0.9, 0.35 + r() * 0.55], [A + i * 1.49 + (r() - 0.5) * 0.7, top]]);
    for (let i = 0; i < 14; i++) for (let j = 0; j < 2; j++) { const a = P[i][j], b = P[i + 1][j], c = P[i + 1][j + 1], d = P[i][j + 1], w = Math.abs(i - 5.2) < 2.2 ? 0 : 1; if (!w) continue; poly(g, mix(hot, r() > 0.5 ? '#06080a' : '#ffffff', r() * 0.42), [...a, ...b, ...c]); poly(g, mix(hot, r() > 0.5 ? '#06080a' : '#ffffff', r() * 0.42), [...a, ...c, ...d]); }
    tx = -2.4; nx = 6.4; nc = '#ffffff';
  } else if (k.design === 4) { // Bow half in colour, dissolving into bars.
    poly(g, hot, [3.2, bot, B, bot, B, top, 4.2, top]); for (let i = 0; i < 9; i++) { const x = 2.75 - i * 0.62, w = 0.44 * (1 - i / 10); poly(g, hot, [x, bot, x + w, bot, x + w + 1, top, x + 1, top]); }
    poly(g, hot, [A, bot, -9, bot, -8, top, A, top]); tx = -5.4; tc = ink; nx = 6.9;
  } else { // Two ribbons crossing amidships.
    const wave = (y0: number, y1: number, h: number, c: string) => { g.fillStyle = c; g.beginPath(); for (let i = 0; i <= 40; i++) { const t = i / 40, e = t * t * (3 - 2 * t); g.lineTo(lerp(A, B, t), lerp(y0, y1, e) + h * (0.6 + 0.4 * Math.cos(t * 6.28))); } for (let i = 40; i >= 0; i--) { const t = i / 40, e = t * t * (3 - 2 * t); g.lineTo(lerp(A, B, t), lerp(y0, y1, e) - h * (0.6 + 0.4 * Math.cos(t * 6.28))); } g.fill(); };
    wave(0.95, 0.12, 0.42, deep); wave(0.1, 1.0, 0.5, hot); wave(-0.32, 0.62, 0.045, lite); tx = 5.6; tc = onHot; nx = -5.6; nc = ink;
  }
  // Bottom, a pinstripe at the chine, and the recess the arm swings in.
  g.fillStyle = '#0d0f12'; g.fillRect(A, SIDE[0], B - A, bot - SIDE[0]); g.fillStyle = lite; g.fillRect(A, bot, B - A, 0.035);
  g.save(); g.scale(1, -1); if (flip) g.scale(-1, 1); const m = flip ? -1 : 1; word(g, l.country, tx * m, -0.6, 1.05, tc); if (nc) word(g, l.sailNo, nx * m, -0.56, 0.72, nc); else word(g, l.sailNo, 2.75 * m, -0.6, 0.72, ink); g.restore();
  g.fillStyle = '#07080a'; g.beginPath(); g.roundRect(0.28, -0.1, 1.24, 1.02, 0.18); g.fill();
}

/** Hull atlas: starboard and port topsides in the lower half, the deck seen from above in the upper half. */
export function cupHullTexture(spec: BoatSpec, l: Livery): THREE.CanvasTexture {
  const W = quality.high ? 2048 : 1024, H = W / 2, [c, g] = canvas(W, H), k = inks(l), L = spec.hull.loa, B = spec.hull.beam;
  const side = (y0: number, flip: boolean) => { g.save(); g.beginPath(); g.rect(0, y0, W, H / 4); g.clip(); const h = SIDE[1] - SIDE[0]; g.setTransform(W / L, 0, 0, -(H / 4) / h, W / 2, y0 + (SIDE[1] / h) * (H / 4)); topsides(g, k, l, flip); g.restore(); };
  side(H * 0.75, false); side(H * 0.5, true);
  // Deck: matt grey with the colours running over the foredeck and the quarters.
  g.save(); g.beginPath(); g.rect(0, 0, W, H / 2); g.clip(); g.setTransform(W / L, 0, 0, (H / 2) / B, W / 2, H / 4);
  const deck = mix(k.base, '#30353b', 0.6); g.fillStyle = deck; g.fillRect(-L / 2, -B / 2, L, B);
  if (k.design % 2) { poly(g, k.hot, [L / 2, -B / 2, 5.4, -B / 2, 3.6, 0, 5.4, B / 2, L / 2, B / 2]); poly(g, k.lite, [5.1, -B / 2, 4.9, -B / 2, 3.1, 0, 4.9, B / 2, 5.1, B / 2, 3.3, 0]); }
  else for (let i = 0; i < 4; i++) { const x = 9.6 - i * 1.35, w = 1.05 * (1 - i * 0.2); poly(g, k.hot, [x, -B / 2, x - w, -B / 2, x - w - 1.1, 0, x - w, B / 2, x, B / 2, x - 1.1, 0]); }
  poly(g, k.hot, [-L / 2, -B / 2, -9.1, -B / 2, -8.3, 0, -9.1, B / 2, -L / 2, B / 2]);
  g.save(); g.translate(k.design % 2 ? 6.6 : 3.9, 0); g.rotate(Math.PI / 2); word(g, l.sailNo, 0, 0, 1.15, k.design % 2 ? k.onHot : k.ink); g.restore();
  g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 0.03; for (const z of [-0.56, 0.56]) { g.beginPath(); g.moveTo(-9, z); g.lineTo(9, z * 0.4); g.stroke(); }
  g.restore();
  g.fillStyle = '#0a0b0d'; g.fillRect(0, 0, W * 0.024, H * 0.024);
  return finish(c);
}

/** Faint load paths and the batten pockets of a moulded membrane, on a cloth W by H units. */
function cloth(g: G, W: number, H: number, tone: string, dark: boolean, seams: number) {
  g.fillStyle = tone; g.fillRect(0, 0, W, H); g.lineWidth = 1.2;
  for (let i = 0; i < 60; i++) { const t = i / 60; g.strokeStyle = dark ? 'rgba(170,180,190,.07)' : 'rgba(20,25,35,.07)'; g.beginPath(); g.moveTo(W, H); g.quadraticCurveTo(W * (0.7 - t * 0.9), H * (0.75 - t * 0.2), W * t * 0.9, 0); g.stroke(); g.beginPath(); g.moveTo(0, H); g.quadraticCurveTo(W * t * 0.5, H * 0.6, W * t, 0); g.stroke(); }
  g.fillStyle = dark ? 'rgba(210,220,230,.05)' : 'rgba(30,40,55,.05)'; for (let i = 0; i < seams; i++) g.fillRect(0, (H * i) / seams, W, H / seams / 2);
}
const battens = (g: G, W: number, H: number, dark: boolean) => { for (const v of BATTENS) { g.fillStyle = dark ? 'rgba(200,208,216,.26)' : 'rgba(25,30,38,.30)'; g.fillRect(0, H * (1 - v) - 3, W, 6); g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(0, H * (1 - v) + 3, W, 2); } };

/** Art of one skin: u = 0 at the luff, y down from the head, in a 512 x 1024 frame. */
function mainArt(g: G, k: Inks) {
  const W = 512, H = 1024, { hot, deep, lite } = k;
  if (k.design === 0) { poly(g, hot, [0, 0, W, 0, W, H * 0.13, 0, H * 0.3]); poly(g, lite, [0, H * 0.32, W, H * 0.15, W, H * 0.165, 0, H * 0.335]); poly(g, hot, [0, H, W, H, W, H * 0.7, 0, H * 0.93]); poly(g, deep, [W, H * 0.69, W, H * 0.64, 0, H * 0.87, 0, H * 0.92]); }
  else if (k.design === 1) { poly(g, hot, [0, 0, W, 0, W, H, W * 0.62, H, 0, H * 0.3]); poly(g, lite, [0, H * 0.32, W * 0.58, H, W * 0.5, H, 0, H * 0.35]); }
  else if (k.design === 2) for (let i = 0; i < 6; i++) { const y = H * (0.01 + i * 0.062), h = H * 0.05 * (1 - i * 0.11), d = H * 0.075; poly(g, i === 3 ? lite : hot, [0, y, W * 0.5, y + d, W, y, W, y + h, W * 0.5, y + d + h, 0, y + h]); if (i < 4) { const Y = H - H * 0.022 - i * H * 0.05; poly(g, hot, [0, Y, W, Y, W, Y - h * 0.7, 0, Y - h * 0.7]); } }
  else if (k.design === 3) { const r = mulberry(23), nx = 4, ny = 9, P = Array.from({ length: nx + 1 }, (_, i) => Array.from({ length: ny + 1 }, (_q, j) => [(i + (i && i < nx ? (r() - 0.5) * 0.7 : 0)) * (W / nx), (j + (j && j < ny ? (r() - 0.5) * 0.7 : 0)) * (H / ny)])); for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { if (j > 2 && j < 7) continue; const a = P[i][j], b = P[i + 1][j], c = P[i + 1][j + 1], d = P[i][j + 1], f = () => mix(hot, r() > 0.5 ? '#06080a' : '#ffffff', r() * 0.45); poly(g, f(), [...a, ...b, ...c]); poly(g, f(), [...a, ...c, ...d]); } }
  else if (k.design === 4) { poly(g, hot, [0, 0, W, 0, W, H * 0.24, 0, H * 0.24]); for (let i = 0; i < 9; i++) g.fillRect(0, H * (0.255 + i * 0.021), W, H * 0.0155 * (1 - i / 10)); poly(g, hot, [0, H, W, H, W, H * 0.9, 0, H * 0.9]); }
  else { g.fillStyle = hot; g.beginPath(); g.moveTo(0, 0); g.lineTo(W, 0); g.bezierCurveTo(W * 0.7, H * 0.2, W * 0.35, H * 0.12, 0, H * 0.42); g.fill(); g.fillStyle = deep; g.beginPath(); g.moveTo(W, H); g.lineTo(W, H * 0.62); g.bezierCurveTo(W * 0.6, H * 0.82, W * 0.4, H * 0.8, 0, H); g.fill(); g.fillStyle = lite; g.beginPath(); g.moveTo(W, H * 0.6); g.bezierCurveTo(W * 0.6, H * 0.8, W * 0.4, H * 0.78, 0, H * 0.97); g.lineTo(0, H * 0.985); g.bezierCurveTo(W * 0.4, H * 0.8, W * 0.6, H * 0.82, W, H * 0.62); g.fill(); }
}
const LIGHT = [true, false, false, true, false, true];

/** Two skins side by side: art runs from the luff on both, letters read the right way round on both. The port luff is on the left, the starboard luff on the right. */
function skins(l: Livery, light: boolean, tone: string, seams: number, art: (g: G, k: Inks) => void, type: (at: (t: string, u: number, y: number, h: number, w: number, c: string) => void, k: Inks, ink: string) => void) {
  const q = quality.high ? 2 : 1, [c, g] = canvas(1024 * q, 1024 * q), k = inks(l);
  for (const s of [0, 1]) {
    g.save(); g.scale(q, q); g.beginPath(); g.rect(s * 512, 0, 512, 1024); g.clip(); g.translate(s ? 1024 : 0, 0); g.scale(s ? -1 : 1, 1); cloth(g, 512, 1024, tone, !light, seams); art(g, k); g.restore();
    g.save(); g.scale(q, q); type((t, u, y, h, w, cc) => { g.save(); g.translate(s ? 1024 - u * 512 : u * 512, y); g.scale(w, 1); word(g, t, 0, 0, h, cc); g.restore(); }, k, light ? '#14181d' : '#f4f5f2'); g.restore();
  }
  return finish(c);
}
export function cupMainTexture(l: Livery): THREE.CanvasTexture {
  const light = LIGHT[inks(l).design];
  return skins(l, light, light ? '#d3d7d9' : '#25292e', 11, (g, k) => { mainArt(g, k); battens(g, 512, 1024, !light); }, (at, k, ink) => { const cx = k.design === 1 ? 0.5 : 0.53, one = k.design === 1 ? k.onHot : ink; at(l.country, cx, 512, 124, 1.5, one); at(l.sailNo, cx, 622, 92, 1.55, k.design === 3 || k.design === 5 ? k.hot : one); });
}
export function cupJibTexture(l: Livery): THREE.CanvasTexture {
  const light = LIGHT[inks(l).design];
  return skins(l, light, light ? '#d3d7d9' : '#25292e', 9, (g, k) => { jibArt(g, k); g.fillStyle = light ? 'rgba(25,30,38,.3)' : 'rgba(200,208,216,.24)'; for (const v of [0.15, 0.36, 0.52, 0.68, 0.82]) g.fillRect(200, 1024 * (1 - v) - 2, 312, 5); }, (at, k, ink) => at(l.country, 0.5, 784, 104, 1.15, ink));
}
function jibArt(g: G, k: Inks) {
  const W = 512, H = 1024, { hot, lite, deep } = k, y0 = 708;
  if (k.design === 0) { poly(g, hot, [0, 0, W, 0, W, y0 - 210, 0, y0 - 40]); poly(g, lite, [0, y0 - 22, W, y0 - 192, W, y0 - 178, 0, y0 - 8]); }
  else if (k.design === 1) { poly(g, hot, [0, 0, W * 0.5, 0, W * 0.5, y0 * 0.6, 0, y0]); poly(g, deep, [W * 0.5, 0, W, 0, W, y0, W * 0.5, y0 * 0.6]); poly(g, hot, [0, H, W, H, W, H * 0.9, 0, H * 0.86]); }
  else if (k.design === 2) for (let i = 0; i < 9; i++) { const y = y0 - 70 - i * 72, h = 48 * (1 - i * 0.07); poly(g, i === 2 ? lite : hot, [0, y, W * 0.5, y + 60, W, y, W, y + h * 0.6, W * 0.5, y + 60 + h * 0.6, 0, y + h * 0.6]); }
  else if (k.design === 3) { const r = mulberry(31); for (let i = 0; i < 26; i++) { const x = r() * W, y = r() * (y0 - 120), a = 60 + r() * 110; poly(g, mix(hot, r() > 0.5 ? '#06080a' : '#ffffff', r() * 0.45), [x, y, x + a, y + a * 0.4, x + a * 0.25, y + a * 1.1]); } poly(g, hot, [0, H, W, H, W, H * 0.92, 0, H * 0.88]); }
  else if (k.design === 4) { for (let i = 0; i < 14; i++) { g.fillStyle = hot; g.fillRect(0, y0 - 40 - i * 46, W, 34 * (1 - i / 18)); } poly(g, hot, [0, H, W, H, W, H * 0.88, 0, H * 0.88]); }
  else { g.fillStyle = hot; g.beginPath(); g.moveTo(W, y0 - 20); g.bezierCurveTo(W * 0.5, y0 - 140, W * 0.4, y0 - 300, 0, y0 - 380); g.lineTo(0, 0); g.lineTo(W, 0); g.fill(); g.fillStyle = lite; g.beginPath(); g.moveTo(W, y0 - 14); g.bezierCurveTo(W * 0.5, y0 - 134, W * 0.4, y0 - 280, 0, y0 - 356); g.lineTo(0, y0 - 378); g.bezierCurveTo(W * 0.4, y0 - 300, W * 0.5, y0 - 140, W, y0 - 22); g.fill(); poly(g, deep, [0, H, W, H, W, H * 0.88, 0, H * 0.94]); }
}

/** Moth sail: smoky film with a coloured head and foot, big number in the clear middle. */
export function mothSailTexture(l: Livery, level: number): THREE.CanvasTexture {
  const light = level < 2, H = 1024, W = 512;
  return skins(l, light, ['#e4e5e1', '#ccd0d1', '#4a4f54', '#25282c'][level], 10, (g, k) => {
    const { hot, deep, lite, design: d } = k;
    if (d % 3 === 0) { poly(g, hot, [0, 0, W, 0, W, H * 0.2, 0, H * 0.3]); poly(g, lite, [0, H * 0.312, W, H * 0.212, W, H * 0.224, 0, H * 0.324]); }
    else if (d % 3 === 1) for (let i = 0; i < 4; i++) poly(g, i === 2 ? lite : hot, [0, H * i * 0.075, W, H * i * 0.075, W, H * (i * 0.075 + 0.055), 0, H * (i * 0.075 + 0.055)]);
    else { poly(g, hot, [0, 0, W, 0, 0, H * 0.33]); poly(g, deep, [W, 0, W, H * 0.33, 0, H * 0.33]); }
    poly(g, deep, [0, H, W, H, W, H * 0.9, 0, H * 0.955]); poly(g, hot, [0, H * 0.948, W, H * 0.893, W, H * 0.905, 0, H * 0.96]); battens(g, W, H, !light);
    // Luff pocket.
    g.fillStyle = light ? 'rgba(20,25,35,.16)' : 'rgba(0,0,0,.35)'; g.fillRect(0, 0, 34, H);
  }, (at, _k, ink) => { at(l.country, 0.5, H * 0.42, 100, 1.3, ink); at(l.sailNo, 0.5, H * 0.52, 100, 1.3, ink); });
}
export const contrast = (l: Livery) => { const k = inks(l); return { hot: new THREE.Color(k.hot).getHex(), lite: new THREE.Color(k.lite).getHex() }; };
