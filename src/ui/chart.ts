import type { Session } from '../game/session.ts';
import { DepthMap, HALF_X, HALF_Z, HARBOURS, ISLANDS, LIGHTHOUSES, ROUTES, SEAMARKS, TREASURES, LAND, WORLD_HALF } from '../sim/world.ts';
import { WATERS, schleiMap } from '../sim/schlei.ts';
import { CROSSINGS } from '../sim/crossings.ts';
import { ports, suits } from '../sim/ports.ts';
import type { Seamark } from '../sim/seamarks.ts';
import { TAU, clamp, vnoise } from '../sim/math.ts';
import { WHEELS } from '../sim/boats.ts';
import { AIRFIELDS } from '../sim/world.ts';
import { fieldName, reach } from '../game/soaring.ts';
import { gate } from '../sim/trial.ts';
import { driftOf, iceAt } from '../sim/ice.ts';
import { finish, type Steps } from '../render/steps.ts';
import { t } from './lang.ts';
import { seen } from '../render/realms.ts';

export const INK = '#14263a', MAGENTA = '#b5127e', BUFF = '#f3e9c8', YELLOW = '#ffc400';
let raster: HTMLCanvasElement | null = null, rasterOf = '';
const RES = 1024;

/** Depth contours, the first three with a blue of their own and the last a mere line, and metres between height contours. A fjord and a sandbank need different ones. */
const BANDS: Record<string, [number, number, number, number, number]> = { sweden: [3, 6, 10, 20, 20], norway: [5, 10, 20, 50, 100], denmark: [3, 6, 10, 20, 20], caribbean: [3, 6, 10, 20, 100], mediterranean: [5, 10, 20, 50, 50], schlei: [2, 4, 8, 10, 10], ...seen('bands') };

/** Chart image in the style of a paper nautical chart: buff land with shaded heights, blue shoals, white deep water. */
function chartImage(map: DepthMap): HTMLCanvasElement { if (!raster || rasterOf !== map.region) finish(plot(map)); return raster!; }
/** Region whose chart is being drawn a little at a time: until then the small one shows open water. */
let plotting = '';
export function* plot(map: DepthMap): Steps {
  if (raster && rasterOf === map.region) return; plotting = map.region;
  const c = document.createElement('canvas'), RX = HALF_X > WORLD_HALF ? 2 * RES : RES, RZ = Math.round((RX * HALF_Z) / HALF_X); c.width = RX; c.height = RZ;
  const g = c.getContext('2d')!, im = g.createImageData(RX, RZ), d = im.data, px = (HALF_X * 2) / RX;
  const h = new Float32Array(RX * RZ);
  for (let j = 0; j < RZ; j++) { if (j % 32 === 31) yield; for (let i = 0; i < RX; i++) h[j * RX + i] = map.heightAt((i + 0.5) * px - HALF_X, (j + 0.5) * px - HALF_Z); }
  const [A, B, C, , step] = BANDS[map.region] ?? BANDS.sweden, band = (v: number) => (v > 0 ? 5 + Math.floor(v / step) : v > -0.5 ? 4 : v > -A ? 3 : v > -B ? 2 : v > -C ? 1 : 0);
  const cold = !!driftOf(map.region), col = [[247, 250, 249], [221, 238, 245], [186, 220, 236], [150, 200, 224], [164, 196, 160], [243, 230, 190]];
  for (let j = 0; j < RZ; j++) for (let i = 0; i < RX; i++) {
    if (!i && j % 32 === 31) yield; const k = j * RX + i, b = band(h[k]), e = band(h[k + (i < RX - 1 ? 1 : 0)]), s = band(h[Math.min(RX * RZ - 1, k + RX)]);
    let [r, y, u] = col[Math.min(b, 5)]; const x = (i + 0.5) * px - HALF_X, z = (j + 0.5) * px - HALF_Z; if (cold && LAND && b > 4 && LAND.flow[clamp(Math.floor((z + LAND.halfZ) / LAND.cell), 0, LAND.rows - 1) * LAND.n + clamp(Math.floor((x + LAND.half) / LAND.cell), 0, LAND.n - 1)] > 300) [r, y, u] = [226, 238, 246];
    if (b > 4) { // Light from the north-west, as on every printed map.
      const l = h[j * RX + Math.max(0, i - 1)], n = h[Math.max(0, j - 1) * RX + i], sh = clamp(1 + ((h[k] - l + h[k] - n) / px) * 0.16, 0.7, 1.05), t = Math.min(1, h[k] / 900);
      r = (r - 26 * t) * sh; y = (y - 42 * t) * sh; u = (u - 58 * t) * (sh * 0.9 + 0.1);
    }
    // Drift ice as on an ice chart: hatched as far as it reaches, denser where it lies close.
    if (cold && b < 4) { const q = iceAt(x, z); if (q > 0.08) { const m = (i + j) % (q > 0.4 ? 5 : 9) ? 0.93 : 0.62; r = r * m + 120 * (1 - m); y = y * m + 128 * (1 - m); u = u * m + 190 * (1 - m); } }
    if (b !== e || b !== s) { const coast = b > 4 !== e > 4 || b > 4 !== s > 4, m = coast ? 0.12 : b > 4 ? 0.86 : 0.72, [p, q, w] = b > 4 && !coast ? [120, 78, 30] : [20, 45, 66]; r = r * m + p * (1 - m); y = y * m + q * (1 - m); u = u * m + w * (1 - m); }
    d[k * 4] = r; d[k * 4 + 1] = y; d[k * 4 + 2] = u; d[k * 4 + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  rasterOf = map.region; plotting = ''; raster = c;
}

let line: Path2D | null = null, lineOf = '';
/** The contour in deep water, where charts are read close up: a true line in metres, thin at any scale. */
function deepLine(map: DepthMap): Path2D {
  if (line && lineOf === map.region) return line; const p = new Path2D(), N = map.nx, M = map.nz, d = map.depth, L = -(BANDS[map.region] ?? BANDS.sweden)[3], at = (i: number) => (i + 0.5) * map.texel;
  for (let j = 0; j < M - 1; j++) for (let i = 0; i < N - 1; i++) {
    const k = j * N + i, q = [d[k] - L, d[k + 1] - L, d[k + N + 1] - L, d[k + N] - L]; if (q[0] > 0 === q[1] > 0 && q[1] > 0 === q[2] > 0 && q[2] > 0 === q[3] > 0) continue; let pen = false;
    for (let e = 0; e < 4; e++) { const a = q[e], b = q[(e + 1) % 4]; if (a > 0 === b > 0) continue; const t = a / (a - b), x = i + [t, 1, 1 - t, 0][e], z = j + [0, t, 1, 1 - t][e]; if (pen) p.lineTo(at(x) - HALF_X, at(z) - HALF_Z); else p.moveTo(at(x) - HALF_X, at(z) - HALF_Z); pen = !pen; }
  }
  lineOf = map.region; return (line = p);
}

let shore: Path2D | null = null;
/** The true shoreline of the Schlei, as fine as it was surveyed, and the piers. */
function outline(): Path2D { if (shore) return shore; const p = new Path2D(), m = schleiMap(); for (const r of [...m.water, ...m.islands]) { r.forEach(([x, z], i) => (i ? p.lineTo(x, z) : p.moveTo(x, z))); p.closePath(); } for (const { l } of m.piers) l.forEach(([x, z], i) => (i ? p.lineTo(x, z) : p.moveTo(x, z))); return (shore = p); }

export interface Frame { x: number; z: number; /** Pixels per metre. */ k: number }
/** Frame that holds all points with `pad` px to spare, so a marker on the outermost one is still whole. */
export function frameOf(a: { x: number; z: number }[], w: number, hh: number, pad: number): Frame {
  const x = a.map((q) => q.x), z = a.map((q) => q.z), x0 = Math.min(...x), x1 = Math.max(...x), z0 = Math.min(...z), z1 = Math.max(...z);
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, k: Math.min((w - 2 * pad) / Math.max(40, x1 - x0), (hh - 2 * pad) / Math.max(40, z1 - z0)) };
}

/** Moles, jetties and guest pontoons, and the berths: solid where this boat can lie, hollow where it is taken or not for her. */
function harbours(g: CanvasRenderingContext2D, w: number, hh: number, s: Session, f: Frame, X: (x: number) => number, Y: (z: number) => number) {
  const p = s.player, bar = (x: number, z: number, h: number, l: number) => { g.beginPath(); g.moveTo(X(x - Math.sin(h) * l), Y(z + Math.cos(h) * l)); g.lineTo(X(x + Math.sin(h) * l), Y(z - Math.cos(h) * l)); g.stroke(); };
  for (const q of ports()) {
    if (Math.abs(X(q.harbour.x) - w / 2) > w / 2 + 500 * f.k || Math.abs(Y(q.harbour.z) - hh / 2) > hh / 2 + 500 * f.k) continue; g.strokeStyle = INK; for (const o of q.solids) { g.lineWidth = Math.max(1.2, 2 * o.w * f.k); bar(o.x, o.z, Math.atan2(o.ux, -o.uz), o.half); }
    for (const b of q.berths) {
      const open = suits(b, p.spec, p.draft) && !s.dock!.taken(b), mine = s.dock!.tie?.berth === b; g.strokeStyle = g.fillStyle = MAGENTA; if (!open && !mine) { g.strokeStyle = g.fillStyle = 'rgba(20,38,58,.4)'; }
      if (b.kind === 'buoy') { g.lineWidth = 1.5; g.beginPath(); g.arc(X(b.x), Y(b.z), Math.max(2.5, 3 * f.k), 0, TAU); if (open) g.fill(); else g.stroke(); continue; }
      const o = Math.max(2.4, 2.6 * f.k); g.lineWidth = open ? Math.max(2.5, 3 * f.k) : 1; bar(b.x + (b.nx * o) / f.k, b.z + (b.nz * o) / f.k, b.h, b.len * 0.4);
    }
  }
}

/** What a mission adds: the mark, the cove, packages adrift, and the patrol boats that can be seen from here. */
function jobs(g: CanvasRenderingContext2D, s: Session, f: Frame, big: boolean, X: (x: number) => number, Y: (z: number) => number) {
  const d = s.deals!, r = d.run!, R = big ? 1 : 0.8, say = (n: string, x: number, y: number) => { if (!big) return; g.font = '600 12px "Barlow Condensed", sans-serif'; g.strokeStyle = 'rgba(247,246,236,.85)'; g.lineWidth = 3; g.fillStyle = '#7a1f12'; g.strokeText(n, x, y); g.fillText(n, x, y); }; if (r.over) return; g.save(); g.strokeStyle = '#b3321c'; g.lineWidth = 2;
  { const x = X(r.mark.x), y = Y(r.mark.z), l = 6 * R; g.beginPath(); g.moveTo(x - l, y - l); g.lineTo(x + l, y + l); g.moveTo(x + l, y - l); g.lineTo(x - l, y + l); g.stroke(); say(t('Mark'), x, y - 11); }
  { const x = X(r.cove.x), y = Y(r.cove.z); g.strokeStyle = '#b3321c'; g.lineWidth = 2; g.fillStyle = 'rgba(255,214,120,.9)'; g.beginPath(); g.arc(x, y, 6 * R, 0, TAU); g.fill(); g.stroke(); say(t('Cove'), x, y - 11); }
  g.fillStyle = '#e07a1c'; g.strokeStyle = INK; g.lineWidth = 1; for (const p of r.parcels) if (p.at === 'free') { const q = r.where(p); if (!q) continue; g.beginPath(); g.rect(X(q.x) - 3.5 * R, Y(q.z) - 3.5 * R, 7 * R, 7 * R); g.fill(); g.stroke(); }
  for (const p of r.patrols) if (d.sees(p)) { g.save(); g.translate(X(p.x), Y(p.z)); g.rotate(p.heading); g.fillStyle = p.blue ? '#1556e0' : '#6b7681'; g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(0, -8 * R); g.lineTo(4.5 * R, 6 * R); g.lineTo(-4.5 * R, 6 * R); g.closePath(); g.fill(); g.stroke(); g.restore(); if (f.k > 0.05) say(t('Coastguard'), X(p.x), Y(p.z) - 12); }
  g.restore();
}
/** Draw the chart into `g` (CSS px units) centred on frame. North is always up. */
/** The 3 km speed course: faint for whoever flies, with its pylons once it is switched on. */
function speedCourse(g: CanvasRenderingContext2D, s: Session, big: boolean, X: (x: number) => number, Y: (z: number) => number) {
  const T = s.trial; if (!T || !big && !T.on) return; const a = gate(T.strip, -1), b = gate(T.strip, 1); g.save(); g.strokeStyle = g.fillStyle = T.on ? '#b5121b' : 'rgba(181,18,27,.55)'; g.lineWidth = T.on ? big ? 2.4 : 1.6 : 1.2; g.setLineDash([9, 5]); g.beginPath(); g.moveTo(X(a.x), Y(a.z)); g.lineTo(X(b.x), Y(b.z)); g.stroke(); g.setLineDash([]);
  for (const [i, p] of T.posts.entries()) { if (i % 2) continue; const q = T.posts[i + 1]; g.beginPath(); g.moveTo(X(p.x), Y(p.z)); g.lineTo(X(q.x), Y(q.z)); g.stroke(); for (const o of [p, q]) { g.beginPath(); g.arc(X(o.x), Y(o.z), T.on ? 3.4 : 2.2, 0, TAU); g.fill(); } }
  if (big) { g.font = '600 12px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.lineWidth = 2.5; g.strokeStyle = 'rgba(247,246,236,.8)'; const n = t('3 km speed course'), x = X(T.strip.x), y = Y(T.strip.z) - 7; g.strokeText(n, x, y); g.fillText(n, x, y); } g.restore();
}
/** Draw the chart into `g` (CSS px units) centred on frame. North is always up. */
/** The chart symbol of a grass airfield with its strip to scale, and round a glider the line she reaches without her engine. */
function airfields(g: CanvasRenderingContext2D, w: number, hh: number, s: Session, f: Frame, big: boolean, X: (x: number) => number, Y: (z: number) => number) {
  const p = s.player, mine = WHEELS(p.spec.id); if (!big && !mine) return;
  if (mine && s.cfg.mode !== 'show' && p.engine!.airborne) { const l = reach(s); g.strokeStyle = 'rgba(12,110,70,.9)'; g.fillStyle = 'rgba(20,150,90,.1)'; g.lineWidth = big ? 2 : 1.4; g.setLineDash(big ? [8, 5] : []); g.beginPath(); l.forEach(([x, z], i) => (i ? g.lineTo(X(x), Y(z)) : g.moveTo(X(x), Y(z)))); g.closePath(); g.fill(); g.stroke(); g.setLineDash([]); }
  for (const a of AIRFIELDS) {
    const x = X(a.x), y = Y(a.z), R = big ? 1 : 0.8; if (x < -40 || y < -40 || x > w + 40 || y > hh + 40) continue; const L = Math.max(a.length * f.k, 13 * R), W = Math.max(a.width * f.k, 3 * R);
    g.save(); g.translate(x, y); g.rotate(a.h); g.fillStyle = '#5d9a4a'; g.strokeStyle = INK; g.lineWidth = 1; g.fillRect(-W / 2, -L / 2, W, L); g.strokeRect(-W / 2, -L / 2, W, L); g.restore();
    if (L < 40) { g.strokeStyle = INK; g.lineWidth = 1.3; g.beginPath(); g.arc(x, y, 8 * R, 0, TAU); g.stroke(); }
    if (big) { g.font = '600 12px "Barlow Condensed", sans-serif'; g.strokeStyle = 'rgba(247,246,236,.8)'; g.lineWidth = 2.5; g.fillStyle = '#23591c'; const n = fieldName(a, s.env.map.region); g.strokeText(n, x, y + Math.max(20, L * 0.5 * Math.abs(Math.cos(a.h)) + 13)); g.fillText(n, x, y + Math.max(20, L * 0.5 * Math.abs(Math.cos(a.h)) + 13)); }
  }
}
/** Bergs that sit on the bottom: outlined to scale, for they stay where they are. */
function stranded(g: CanvasRenderingContext2D, s: Session, f: Frame, X: (x: number) => number, Y: (z: number) => number) {
  const D = driftOf(s.env.map.region); if (!D) return; g.save(); g.fillStyle = '#eef6fb'; g.strokeStyle = 'rgba(20,45,66,.7)'; g.lineWidth = 1.2;
  for (const [x, z, r, , w, deg] of D.aground) { g.save(); g.translate(X(x), Y(z)); g.rotate((deg * Math.PI) / 180); g.beginPath(); const a = Math.max(4, r * f.k), b = Math.max(3, w * f.k); for (let i = 0; i < 9; i++) { const q = (i / 9) * TAU, k = 0.86 + 0.14 * Math.sin(i * 2.7 + r); g.lineTo(Math.cos(q) * a * k, Math.sin(q) * b * k); } g.closePath(); g.fill(); g.stroke(); g.restore(); }
  g.restore();
}
export function drawChart(g: CanvasRenderingContext2D, w: number, hh: number, s: Session, f: Frame, big: boolean, found: number[]) {
  const X = (x: number) => (x - f.x) * f.k + w / 2, Y = (z: number) => (z - f.z) * f.k + hh / 2;
  g.fillStyle = '#f7faf9'; g.fillRect(0, 0, w, hh);
  const wide = HALF_X > WORLD_HALF;
  g.imageSmoothingEnabled = true; if (big || !s.settling || plotting !== s.env.map.region) g.drawImage(chartImage(s.env.map), X(-HALF_X), Y(-HALF_Z), HALF_X * 2 * f.k, HALF_Z * 2 * f.k);
  g.lineJoin = g.lineCap = 'round'; g.textAlign = 'center';
  if (big) { g.save(); g.translate(w / 2, hh / 2); g.scale(f.k, f.k); g.translate(-f.x, -f.z); g.strokeStyle = 'rgba(20,45,66,.34)'; g.lineWidth = 1 / f.k; g.stroke(deepLine(s.env.map)); if (wide && f.k > 0.05) { g.strokeStyle = 'rgba(20,38,58,.8)'; g.stroke(outline()); } g.restore(); }
  stranded(g, s, f, X, Y);
  if (big) soundings(g, w, hh, s.env.map, f, X, Y);
  waterways(g, w, hh, f, big, X, Y, !!s.race);
  if (big) {
    g.strokeStyle = 'rgba(20,38,58,.13)'; g.lineWidth = 1; g.beginPath();
    for (let q = -19000; q <= 19000; q += 1000) { if (Math.abs(q) < HALF_X) { g.moveTo(X(q), Y(-HALF_Z)); g.lineTo(X(q), Y(HALF_Z)); } if (Math.abs(q) < HALF_Z) { g.moveTo(X(-HALF_X), Y(q)); g.lineTo(X(HALF_X), Y(q)); } } g.stroke();
    g.fillStyle = 'rgba(20,38,58,.85)'; g.font = `600 ${clamp(150 * f.k + 7, 9, 16)}px "Barlow Condensed", sans-serif`;
    // Names give way to harbours and to larger places.
    const fs = clamp(150 * f.k + 7, 9, 16), taken: number[][] = s.race ? [] : HARBOURS.map((q) => [X(q.x), Y(q.z) + 10, g.measureText(q.name).width / 2 + 3, 15]);
    g.strokeStyle = 'rgba(247,246,236,.75)'; g.lineWidth = 2.5;
    for (const i of [...ISLANDS].sort((a, b) => b.r - a.r)) if (i.kind === 'island' || f.k > 0.09) {
      const x = X(i.x), y = Y(i.z) + (i.kind === 'island' ? 4 : -12), w = g.measureText(i.name).width / 2;
      if (!s.race && HARBOURS.some((q) => q.name === i.name) || taken.some((t) => Math.abs(t[0] - x) < t[2] + w && Math.abs(t[1] - y) < t[3] / 2 + fs / 2)) continue;
      taken.push([x, y, w + 3, fs]); g.strokeText(i.name, x, y); g.fillText(i.name, x, y);
    }
  }
  if (big && wide) {
    if (f.k > 0.045) { g.font = `italic 500 ${clamp(150 * f.k + 7, 11, 16)}px "Barlow Condensed", sans-serif`; g.fillStyle = 'rgba(20,80,120,.9)'; for (const [n, x, z] of WATERS) g.fillText(n, X(x), Y(z)); }
    for (const b of CROSSINGS?.bridges ?? []) { g.strokeStyle = INK; g.lineWidth = Math.max(2, b.deck * 2 * f.k); g.lineCap = 'butt'; g.beginPath(); for (const [p, q] of [[b.clear, b.reach[0]], [-b.clear, -b.reach[1]]]) { g.moveTo(X(b.x + b.ux * p), Y(b.z + b.uz * p)); g.lineTo(X(b.x + b.ux * q), Y(b.z + b.uz * q)); } g.stroke(); g.lineCap = 'round'; if (b.gap) continue; g.strokeStyle = MAGENTA; g.lineWidth = 1.5; g.beginPath(); g.arc(X(b.x), Y(b.z), Math.max(6, b.clear * f.k), 0, TAU); g.stroke(); if (f.k > 0.13) { g.fillStyle = MAGENTA; g.font = '600 12px "Barlow Condensed", sans-serif'; g.fillText(t('{name}, opens for you', { name: t(b.name) }), X(b.x), Y(b.z) - Math.max(6, b.clear * f.k) - 5); } }
    g.setLineDash([3, 3]); g.strokeStyle = MAGENTA; g.lineWidth = 1.2; for (const q of CROSSINGS?.ferries ?? []) { g.beginPath(); g.moveTo(X(q.ax), Y(q.az)); g.lineTo(X(q.ax + q.ux * q.run), Y(q.az + q.uz * q.run)); g.stroke(); if (f.k > 0.2) { g.fillStyle = MAGENTA; g.font = '600 12px "Barlow Condensed", sans-serif'; g.fillText(t(q.name), X(q.ax + q.ux * q.run * 0.5), Y(q.az + q.uz * q.run * 0.5) - 6); } } g.setLineDash([]);
  }
  const R = big ? 1 : f.k < 0.02 ? 0.55 : 0.8;
  if (!s.race) {
    if (s.dock && f.k > 0.1) harbours(g, w, hh, s, f, X, Y);
    for (const l of LIGHTHOUSES) { // Magenta flare, the chart symbol for a light.
      g.save(); g.translate(X(l.x), Y(l.z)); g.rotate(0.7); g.fillStyle = MAGENTA; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(5 * R, 9 * R, 0, 17 * R); g.quadraticCurveTo(-5 * R, 9 * R, 0, 0); g.fill(); g.restore();
      g.fillStyle = INK; g.beginPath(); g.arc(X(l.x), Y(l.z), 2.2 * R, 0, TAU); g.fill();
    }
    for (const h of HARBOURS) { g.fillStyle = MAGENTA; g.beginPath(); g.arc(X(h.x), Y(h.z), 5.5 * R, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.font = `700 ${8 * R}px "Barlow Condensed", sans-serif`; g.fillText('H', X(h.x), Y(h.z) + 3 * R); if (big) { g.fillStyle = MAGENTA; g.font = '600 12px "Barlow Condensed", sans-serif'; g.fillText(h.name, X(h.x), Y(h.z) + 18); } }
    g.fillStyle = '#e39a12'; g.strokeStyle = INK; g.lineWidth = 1;
    if (f.k > 0.02) for (const t of TREASURES) if (!found.includes(t.id)) { g.beginPath(); g.rect(X(t.x) - 3 * R, Y(t.z) - 3 * R, 6 * R, 6 * R); g.fill(); g.stroke(); }
    speedCourse(g, s, big, X, Y);
    if (s.deals?.run) jobs(g, s, f, big, X, Y);
    const goal = s.waypoint ?? s.offing?.mark; if (goal) { g.strokeStyle = MAGENTA; g.lineWidth = 1.5; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(X(s.player.x), Y(s.player.z)); g.lineTo(X(goal.x), Y(goal.z)); g.stroke(); g.setLineDash([]); g.beginPath(); g.arc(X(goal.x), Y(goal.z), 5, 0, TAU); g.stroke(); }
  } else {
    const c = s.race.course, t = s.me && s.me.finish === null ? s.race.target(s.me) : null;
    g.strokeStyle = MAGENTA; g.lineWidth = 1.5; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(X(c.pin.x), Y(c.pin.z)); g.lineTo(X(c.boat.x), Y(c.boat.z)); g.stroke(); g.setLineDash([]);
    if (s.guide) { // Solid to the mark, dashed on to the one after, with arrowheads for the direction.
      const { path, bend } = s.guide, draw = (q: { x: number; z: number }[]) => { g.beginPath(); q.forEach((o, i) => (i ? g.lineTo(X(o.x), Y(o.z)) : g.moveTo(X(o.x), Y(o.z)))); g.stroke(); };
      const heads = (q: { x: number; z: number }[]) => q.forEach((o, i) => { const n = q[i + 1]; if (!n) return; const L = Math.hypot(n.x - o.x, n.z - o.z) * f.k; if (L < 46) return; g.save(); g.translate((X(o.x) + X(n.x)) / 2, (Y(o.z) + Y(n.z)) / 2); g.rotate(Math.atan2(n.x - o.x, o.z - n.z)); g.beginPath(); g.moveTo(0, -7); g.lineTo(5.5, 5); g.lineTo(-5.5, 5); g.fill(); g.restore(); });
      // The trainer's line is yellow, in a dark casing to stand out on paper.
      const best = !!s.tutor?.lesson; if (best) { g.strokeStyle = INK; g.lineWidth = big ? 6 : 3.4; draw(path); }
      if (best) { g.strokeStyle = g.fillStyle = YELLOW; g.lineWidth = big ? 3.4 : 1.8; draw(path); } else {
      g.strokeStyle = g.fillStyle = MAGENTA; g.lineWidth = big ? 3 : 1.6; draw(path.slice(0, bend + 1)); if (big) heads(path.slice(0, bend + 1));
      g.globalAlpha = 0.55; g.lineWidth = big ? 2.2 : 1.2; g.setLineDash(big ? [7, 6] : [3, 4]); draw(path.slice(bend)); g.setLineDash([]); if (big) heads(path.slice(bend)); g.globalAlpha = 1; }
      if (big) for (const o of s.guide.corners) { g.fillStyle = '#fff'; g.strokeStyle = best ? INK : MAGENTA; g.lineWidth = 2; g.beginPath(); g.arc(X(o.x), Y(o.z), 5, 0, TAU); g.fill(); g.stroke(); }
    }
    for (const m of [c.pin, c.boat, ...c.marks]) { g.fillStyle = m === c.boat ? INK : '#f08a1c'; g.strokeStyle = INK; g.lineWidth = 1; g.beginPath(); g.arc(X(m.x), Y(m.z), 3.2, 0, TAU); g.fill(); g.stroke(); }
    if (t) { g.strokeStyle = MAGENTA; g.lineWidth = 2; g.beginPath(); g.arc(X(t.x), Y(t.z), 8, 0, TAU); g.stroke(); }
    // The mark to sail to, or before the start the first one, may be off the chart: point at it from the edge.
    if (t) { const m = s.me!.started ? t : c.marks[c.legs[0]], e = edge(X(m.x), Y(m.z), w, hh, 9, 4); if (e) { g.save(); g.translate(e.x, e.y); g.rotate(e.a); g.fillStyle = '#f08a1c'; g.strokeStyle = INK; g.lineWidth = 1; g.beginPath(); g.moveTo(0, -8); g.lineTo(5, 5); g.lineTo(0, 2.5); g.lineTo(-5, 5); g.closePath(); g.fill(); g.stroke(); g.restore(); } }
  }
  if (!s.race) airfields(g, w, hh, s, f, big, X, Y);
  // Rivals stay small and flat; the player goes on top of everything.
  const p = s.player, col = (id: string) => s.view.models.get(id)?.livery.accent ?? '#555', px = X(p.x), py = Y(p.z);
  // Ships to scale when that is large enough to see, small craft as dots.
  for (const v of s.traffic?.ships ?? []) if (v.here && v.under < 0.6) shipMark(g, X(v.x), Y(v.z), Math.atan2(v.hx, -v.hz), Math.max(v.spec.loa * f.k, big ? 13 : 7), Math.max(v.spec.beam * f.k, big ? 5 : 3));
  if (big) for (const q of s.sports?.parties ?? []) if (q.out) for (const r of q.riders) { g.fillStyle = INK; g.beginPath(); g.arc(X(r.x), Y(r.z), 1.8, 0, TAU); g.fill(); }
  // While exploring alone the other boats are the computer's: a plain grey outline without a name. Real players have colour, a pennant and a name.
  const real = s.meet?.players.filter((q) => q.s) ?? [], solo = s.cfg.mode === 'cruise' && !s.cfg.room;
  for (const b of s.boats) if (b !== p && !s.meet?.name(b.id)) if (solo) plainMark(g, X(b.x), Y(b.z), b.heading, big ? 6 : 4); else boatMark(g, X(b.x), Y(b.z), b.heading, big ? 7 : 5, col(b.id));
  for (const q of real) realMark(g, X(q.s![0]), Y(q.s![2]), big ? 9 : 6, q.color);
  const e = edge(px, py, w, hh, 15), r = big ? 12 : 9;
  if (e) awayMark(g, e.x, e.y, e.a, col(p.id)); else ownMark(g, px, py, p.heading, r, col(p.id));
  if (!big) return;
  // Names go where they cover neither the player nor each other; in a tight bunch some are left out.
  const ox = e?.x ?? px, oy = e?.y ?? py, box = (x: number, y: number, q: number) => [x - q, y - q, 2 * q, 2 * q];
  const taken = [box(ox, oy, r + 3), box(ox + Math.sin(p.heading) * r * 1.6, oy - Math.cos(p.heading) * r * 1.6, 7), ...s.boats.filter((b) => b !== p).map((b) => box(X(b.x), Y(b.z), 5)), ...(s.race ? [s.race.course.pin, s.race.course.boat, ...s.race.course.marks] : HARBOURS).map((m) => box(X(m.x), Y(m.z), 6)), ...(s.race ? [] : HARBOURS.map((m) => [X(m.x) - 40, Y(m.z) + 6, 80, 15]))];
  const label = (text: string, x: number, y: number, gap: number, size: number, must: boolean, sub = '') => {
    const font = (small = false) => { g.font = `${must && !small ? 700 : 600} ${small ? size - 2 : size}px "Barlow Condensed", sans-serif`; };
    font(true); const sw = sub ? g.measureText(sub).width : 0; font(); const tw = Math.max(sw, g.measureText(text).width), one = size * 0.8, th = one + (sub ? size * 0.95 : 0);
    const at = (must ? [gap, gap * 2.4, gap * 4] : [gap]).flatMap((d) => [[x + d, y - th / 2], [x - d - tw, y - th / 2], [x - tw / 2, y - d - th], [x - tw / 2, y + d]]).filter(([a, b]) => a > 2 && b > 2 && a + tw < w - 2 && b + th < hh - 2);
    const q = at.find(([a, b]) => !taken.some(([i, j, u, v]) => a < i + u && a + tw > i && b < j + v && b + th > j)) ?? (must ? at[0] : undefined); if (!q) return;
    taken.push([q[0] - 2, q[1] - 2, tw + 4, th + 4]);
    g.textAlign = 'left'; g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 4; g.strokeText(text, q[0], q[1] + one); g.fillStyle = INK; g.fillText(text, q[0], q[1] + one);
    if (sub) { font(true); g.strokeText(sub, q[0], q[1] + th); g.fillStyle = MAGENTA; g.fillText(sub, q[0], q[1] + th); }
  };
  label(t('You'), ox, oy, r + 6, 18, true);
  if (s.race) {
    const c = s.race.course; for (const m of c.marks) label(t(m.name), X(m.x), Y(m.z), 12, 16, true, c.legs.slice(s.me?.leg ?? 0).some((i) => c.marks[i] === m) ? (c.side > 0 ? t('leave to port') : t('leave to starboard')) : '');
    label(s.me?.started ? t('Finish') : t('Start'), X((c.pin.x + c.boat.x) / 2), Y((c.pin.z + c.boat.z) / 2), 12, 16, true);
    for (const o of s.guide?.corners ?? []) label(o.kind === 'tack' ? t('Tack') : t('Gybe'), X(o.x), Y(o.z), 10, 15, false);
  }
  for (const q of real) label(q.name, X(q.s![0]), Y(q.s![2]), 13, 16, true);
  if (!solo) for (const b of s.boats) if (b !== p) label(s.names.get(b.id) ?? '', X(b.x), Y(b.z), 9, 13, false);
}
type Px = (v: number) => number;
function shipMark(g: CanvasRenderingContext2D, x: number, y: number, a: number, l: number, b: number) { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(0, -l / 2); g.quadraticCurveTo(b / 2, -l * 0.34, b / 2, -l * 0.15); g.lineTo(b / 2, l / 2); g.lineTo(-b / 2, l / 2); g.lineTo(-b / 2, -l * 0.15); g.quadraticCurveTo(-b / 2, -l * 0.34, 0, -l / 2); g.fillStyle = '#5a6672'; g.strokeStyle = '#fff'; g.lineWidth = 1.6; g.stroke(); g.fill(); g.restore(); }
/** Spot depths, on a grid of the world so they stay put while the chart moves. Below ten metres the tenths are set lower, as on paper. */
function soundings(g: CanvasRenderingContext2D, w: number, hh: number, map: DepthMap, f: Frame, X: Px, Y: Px) {
  if (f.k < 0.13) return; let G = 100; while (G * f.k < 44) G *= 2; const fs = 12, x0 = Math.floor((f.x - w / 2 / f.k) / G), z0 = Math.floor((f.z - hh / 2 / f.k) / G);
  g.fillStyle = 'rgba(20,38,58,.72)'; for (let j = z0; j * G < f.z + hh / 2 / f.k; j++) for (let i = x0; i * G < f.x + w / 2 / f.k; i++) {
    const x = (i + 0.5 + 0.3 * vnoise(i * 0.63, j * 0.63, 5)) * G, z = (j + 0.5 + 0.3 * vnoise(i * 0.63, j * 0.63, 6)) * G; if (Math.abs(x) > HALF_X || Math.abs(z) > HALF_Z) continue; const d = -map.heightAt(x, z); if (d < 0.3) continue;
    g.font = `500 ${fs}px "Barlow Condensed", sans-serif`; if (d >= 10) { g.fillText(String(Math.floor(d)), X(x), Y(z) + 4); continue; }
    const t = Math.floor(d * 10); g.textAlign = 'right'; g.fillText(String(Math.floor(t / 10)), X(x), Y(z) + 4); g.textAlign = 'left'; g.font = `500 ${fs * 0.72}px "Barlow Condensed", sans-serif`; g.fillText(String(t % 10), X(x) + 0.5, Y(z) + 6.5); g.textAlign = 'center';
  }
}
const PAINT: Record<Seamark['kind'], string> = { red: '#d0202a', green: '#0c8a4a', safe: '#d0202a', north: '#e8b010', east: '#e8b010', south: '#e8b010', west: '#e8b010', danger: '#d0202a', special: '#e8b010' };
/** The waterways as recommended tracks, with their buoys: cans and cones up close, square and three-cornered dots on a small chart. */
function waterways(g: CanvasRenderingContext2D, w: number, hh: number, f: Frame, big: boolean, X: Px, Y: Px, race: boolean) {
  if (big) { g.strokeStyle = 'rgba(181,18,126,.5)'; g.lineWidth = 1; g.setLineDash([9, 5]); g.beginPath(); for (const l of ROUTES) l.forEach(([x, z], i) => (i ? g.lineTo(X(x), Y(z)) : g.moveTo(X(x), Y(z)))); g.stroke(); g.setLineDash([]); }
  const R = big ? clamp(1.4 + f.k * 13, 2, 7.5) : 1.9, full = big && f.k > 0.14; g.strokeStyle = INK; if (f.k < 0.02) return; // Too small to tell buoys from the channel.
  for (const m of SEAMARKS) {
    const x = X(m.x), y = Y(m.z); if (m.roads && race || x < -9 || y < -9 || x > w + 9 || y > hh + 20) continue;
    g.fillStyle = PAINT[m.kind]; g.lineWidth = full ? 1 : 0.6; const r = m.pillar ? R * 1.25 : R, side = m.kind === 'red' || m.kind === 'green';
    if (!full) { g.beginPath(); if (!side) g.arc(x, y, r, 0, TAU); else if (m.can) g.rect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8); else { g.moveTo(x, y - r * 1.25); g.lineTo(x + r * 1.15, y + r * 0.85); g.lineTo(x - r * 1.15, y + r * 0.85); g.closePath(); } g.fill(); if (big) g.stroke(); continue; }
    // The small ring is the position, the body leans off it.
    g.save(); g.translate(x, y); g.beginPath(); g.arc(0, 0, 1.7, 0, TAU); g.save(); g.fillStyle = '#fff'; g.fill(); g.stroke(); g.restore(); g.rotate(0.24); g.translate(0, -2); g.beginPath();
    if (m.kind === 'safe') { g.arc(0, -r, r * 0.9, 0, TAU); g.fillStyle = '#fff'; g.fill(); g.stroke(); g.fillStyle = PAINT.safe; g.fillRect(-r * 0.3, -r * 1.8, r * 0.6, r * 1.65); g.beginPath(); g.arc(0, -r * 2.5, r * 0.4, 0, TAU); }
    else if (side) { if (m.can) g.rect(-r * 0.7, -r * 1.7, r * 1.4, r * 1.7); else { g.moveTo(0, -r * 2); g.lineTo(r * 0.85, 0); g.lineTo(-r * 0.85, 0); g.closePath(); } }
    else { g.rect(-r * 0.3, -r * 1.9, r * 0.6, r * 1.9); g.fill(); g.stroke(); g.fillStyle = INK; g.beginPath(); const c = (b: number, up: boolean) => { g.moveTo(-r * 0.5, b); g.lineTo(r * 0.5, b); g.lineTo(0, b + (up ? -r * 0.8 : r * 0.8)); g.closePath(); }, up = m.kind === 'north' || m.kind === 'east', lo = m.kind === 'north' || m.kind === 'west'; c(-r * (lo ? 2.1 : 2.9), lo); c(-r * (up ? 3.1 : 3.9), up); }
    g.fill(); g.stroke(); g.restore();
    if (f.k > 0.32 && (m.label || m.no)) { g.font = '600 12px "Barlow Condensed", sans-serif'; g.fillStyle = INK; g.fillText(m.label || String(m.no), x, y + 13); }
  }
}
/** Where a point off the chart meets its edge, and the direction to it; null for a point on the chart. */
function edge(x: number, y: number, w: number, hh: number, pad: number, rim = 0) {
  if (x >= rim && x <= w - rim && y >= rim && y <= hh - rim) return null;
  return { x: clamp(x, pad, w - pad), y: clamp(y, pad, hh - pad), a: Math.atan2(x - clamp(x, pad, w - pad), clamp(y, pad, hh - pad) - y) };
}
function hull(g: CanvasRenderingContext2D, r: number) { g.beginPath(); g.moveTo(0, -r); g.quadraticCurveTo(r * 0.7, 0, r * 0.42, r * 0.8); g.lineTo(-r * 0.42, r * 0.8); g.quadraticCurveTo(-r * 0.7, 0, 0, -r); g.closePath(); }
function boatMark(g: CanvasRenderingContext2D, x: number, y: number, h: number, r: number, c: string) {
  g.save(); g.translate(x, y); g.rotate(h); g.fillStyle = c; g.strokeStyle = '#fff'; g.lineWidth = 1.4; hull(g, r); g.stroke(); g.fill(); g.restore();
}
/** A computer boat. */
function plainMark(g: CanvasRenderingContext2D, x: number, y: number, h: number, r: number) { g.save(); g.translate(x, y); g.rotate(h); hull(g, r); g.fillStyle = 'rgba(255,255,255,.75)'; g.fill(); g.strokeStyle = '#5a6672'; g.lineWidth = 1.3; g.stroke(); g.restore(); }
/** A real player: a filled disc flying the same pennant as over the masthead, upright whatever the course. */
function realMark(g: CanvasRenderingContext2D, x: number, y: number, r: number, c: string) {
  g.save(); g.translate(x, y); g.beginPath(); g.arc(0, 0, r * 0.62, 0, TAU); g.moveTo(0, -r * 0.5); g.lineTo(0, -r * 2.1); g.lineTo(r * 1.5, -r * 1.55); g.lineTo(0, -r); for (const [q, lw] of [['#fff', 4.5], [INK, 1.8]] as const) { g.strokeStyle = q; g.lineWidth = lw; g.stroke(); } g.fillStyle = c; g.fill(); g.restore();
}
/** The player: a hull inside a ring drawn out to a point over the bow. The shape alone tells it from the
 *  round ring of the next mark and from the bare hulls, whatever colour the boat has. */
function ownMark(g: CanvasRenderingContext2D, x: number, y: number, h: number, r: number, c: string) {
  const tip = r * 1.8, a = Math.acos(r / tip);
  g.save(); g.translate(x, y); g.rotate(h);
  g.beginPath(); g.moveTo(0, -tip); g.arc(0, 0, r, a - Math.PI / 2, TAU - a - Math.PI / 2); g.closePath();
  for (const [s, lw] of [['#fff', 7], [INK, 4.4], [c, 2.8]] as const) { g.strokeStyle = s; g.lineWidth = lw; g.stroke(); }
  // Left clear inside, so a boat or mark right beside the player still shows.
  hull(g, r * 0.72); for (const [s, lw] of [['#fff', 4], [INK, 1.6]] as const) { g.strokeStyle = s; g.lineWidth = lw; g.stroke(); }
  g.fillStyle = c; g.fill(); g.restore();
}
/** The player off the chart: a solid disc on the edge with an arrow towards the boat. */
function awayMark(g: CanvasRenderingContext2D, x: number, y: number, a: number, c: string) {
  g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.arc(0, 0, 10, 0, TAU);
  for (const [s, lw] of [['#fff', 5], [INK, 2]] as const) { g.strokeStyle = s; g.lineWidth = lw; g.stroke(); }
  g.fillStyle = c; g.fill(); g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 4); g.lineTo(0, 1.5); g.lineTo(-5, 4); g.closePath(); g.strokeStyle = INK; g.lineWidth = 2; g.stroke(); g.fillStyle = '#fff'; g.fill(); g.restore();
}
export function fit(c: HTMLCanvasElement, w: number, h: number) {
  const r = Math.min(devicePixelRatio, 2.5), W = Math.round(w * r), H = Math.round(h * r);
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const g = c.getContext('2d')!; g.setTransform(r, 0, 0, r, 0, 0); return g;
}
