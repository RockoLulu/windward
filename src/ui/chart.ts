import type { Session } from '../game/session.ts';
import { DepthMap, HARBOURS, ISLANDS, LIGHTHOUSES, TREASURES, WORLD_HALF } from '../sim/world.ts';
import { TAU, clamp } from '../sim/math.ts';

export const INK = '#14263a', MAGENTA = '#b5127e', BUFF = '#f3e9c8';
let raster: HTMLCanvasElement | null = null, rasterOf = '';
const RES = 1024;

/** Depths where the blue changes, and metres between height contours. A fjord and a sandbank need different ones. */
const BANDS: Record<string, [number, number, number, number]> = { sweden: [3, 6, 12, 20], norway: [5, 20, 60, 100], denmark: [2, 5, 10, 20], caribbean: [3, 8, 25, 100], mediterranean: [5, 15, 40, 50] };

/** Chart image in the style of a paper nautical chart: buff land with shaded heights, blue shoals, white deep water. */
function chartImage(map: DepthMap): HTMLCanvasElement {
  if (raster && rasterOf === map.region) return raster;
  const c = document.createElement('canvas'); c.width = c.height = RES;
  const g = c.getContext('2d')!, im = g.createImageData(RES, RES), d = im.data, px = (WORLD_HALF * 2) / RES;
  const h = new Float32Array(RES * RES);
  for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) h[j * RES + i] = map.heightAt((i + 0.5) * px - WORLD_HALF, (j + 0.5) * px - WORLD_HALF);
  const [A, B, C, step] = BANDS[map.region] ?? BANDS.sweden, band = (v: number) => (v > 0 ? 4 + Math.floor(v / step) : v > -A ? 3 : v > -B ? 2 : v > -C ? 1 : 0);
  const col = [[247, 250, 249], [221, 238, 245], [186, 220, 236], [150, 200, 224], [243, 230, 190]];
  for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) {
    const k = j * RES + i, b = band(h[k]), e = band(h[k + (i < RES - 1 ? 1 : 0)]), s = band(h[Math.min(RES * RES - 1, k + RES)]);
    let [r, y, u] = col[Math.min(b, 4)];
    if (b > 3) { // Light from the north-west, as on every printed map.
      const l = h[j * RES + Math.max(0, i - 1)], n = h[Math.max(0, j - 1) * RES + i], sh = clamp(1 + ((h[k] - l + h[k] - n) / px) * 0.16, 0.7, 1.05), t = Math.min(1, h[k] / 900);
      r = (r - 26 * t) * sh; y = (y - 42 * t) * sh; u = (u - 58 * t) * (sh * 0.9 + 0.1);
    }
    if (b !== e || b !== s) { const coast = b > 3 !== e > 3 || b > 3 !== s > 3, m = coast ? 0.12 : b > 3 ? 0.86 : 0.72, [p, q, w] = b > 3 && !coast ? [120, 78, 30] : [20, 45, 66]; r = r * m + p * (1 - m); y = y * m + q * (1 - m); u = u * m + w * (1 - m); }
    d[k * 4] = r; d[k * 4 + 1] = y; d[k * 4 + 2] = u; d[k * 4 + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  rasterOf = map.region; return (raster = c);
}

export interface Frame { x: number; z: number; /** Pixels per metre. */ k: number }

/** Draw the chart into `g` (CSS px units) centred on frame. North is always up. */
export function drawChart(g: CanvasRenderingContext2D, w: number, hh: number, s: Session, f: Frame, big: boolean, found: number[]) {
  const X = (x: number) => (x - f.x) * f.k + w / 2, Y = (z: number) => (z - f.z) * f.k + hh / 2;
  g.fillStyle = '#f7faf9'; g.fillRect(0, 0, w, hh);
  const size = WORLD_HALF * 2 * f.k;
  g.imageSmoothingEnabled = true; g.drawImage(chartImage(s.env.map), X(-WORLD_HALF), Y(-WORLD_HALF), size, size);
  g.lineJoin = g.lineCap = 'round'; g.textAlign = 'center';
  if (big) {
    g.strokeStyle = 'rgba(20,38,58,.13)'; g.lineWidth = 1; g.beginPath();
    for (let q = -5000; q <= 5000; q += 1000) { g.moveTo(X(q), Y(-WORLD_HALF)); g.lineTo(X(q), Y(WORLD_HALF)); g.moveTo(X(-WORLD_HALF), Y(q)); g.lineTo(X(WORLD_HALF), Y(q)); } g.stroke();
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
  const R = big ? 1 : 0.8;
  if (!s.race) {
    for (const l of LIGHTHOUSES) { // Magenta flare, the chart symbol for a light.
      g.save(); g.translate(X(l.x), Y(l.z)); g.rotate(0.7); g.fillStyle = MAGENTA; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(5 * R, 9 * R, 0, 17 * R); g.quadraticCurveTo(-5 * R, 9 * R, 0, 0); g.fill(); g.restore();
      g.fillStyle = INK; g.beginPath(); g.arc(X(l.x), Y(l.z), 2.2 * R, 0, TAU); g.fill();
    }
    for (const h of HARBOURS) { g.fillStyle = MAGENTA; g.beginPath(); g.arc(X(h.x), Y(h.z), 5.5 * R, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.font = `700 ${8 * R}px "Barlow Condensed", sans-serif`; g.fillText('H', X(h.x), Y(h.z) + 3 * R); if (big) { g.fillStyle = MAGENTA; g.font = '600 12px "Barlow Condensed", sans-serif'; g.fillText(h.name, X(h.x), Y(h.z) + 18); } }
    g.fillStyle = '#e39a12'; g.strokeStyle = INK; g.lineWidth = 1;
    for (const t of TREASURES) if (!found.includes(t.id)) { g.beginPath(); g.rect(X(t.x) - 3 * R, Y(t.z) - 3 * R, 6 * R, 6 * R); g.fill(); g.stroke(); }
    if (s.waypoint) { g.strokeStyle = MAGENTA; g.lineWidth = 1.5; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(X(s.player.x), Y(s.player.z)); g.lineTo(X(s.waypoint.x), Y(s.waypoint.z)); g.stroke(); g.setLineDash([]); g.beginPath(); g.arc(X(s.waypoint.x), Y(s.waypoint.z), 5, 0, TAU); g.stroke(); }
  } else {
    const c = s.race.course, t = s.me && s.me.finish === null ? s.race.target(s.me) : null;
    g.strokeStyle = MAGENTA; g.lineWidth = 1.5; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(X(c.pin.x), Y(c.pin.z)); g.lineTo(X(c.boat.x), Y(c.boat.z)); g.stroke(); g.setLineDash([]);
    for (const m of [c.pin, c.boat, ...c.marks]) { g.fillStyle = m === c.boat ? INK : '#f08a1c'; g.strokeStyle = INK; g.lineWidth = 1; g.beginPath(); g.arc(X(m.x), Y(m.z), 3.2, 0, TAU); g.fill(); g.stroke(); }
    if (t) { g.strokeStyle = MAGENTA; g.lineWidth = 2; g.beginPath(); g.arc(X(t.x), Y(t.z), 8, 0, TAU); g.stroke(); }
  }
  for (const b of s.boats) {
    if (b === s.player) continue;
    boatMark(g, X(b.x), Y(b.z), b.heading, 6 * R, s.view.models.get(b.id)?.livery.accent ?? '#555');
  }
  boatMark(g, X(s.player.x), Y(s.player.z), s.player.heading, 9 * R, INK);
}
function boatMark(g: CanvasRenderingContext2D, x: number, y: number, h: number, r: number, c: string) {
  g.save(); g.translate(x, y); g.rotate(h); g.fillStyle = c; g.strokeStyle = '#fff'; g.lineWidth = 1.4;
  g.beginPath(); g.moveTo(0, -r); g.quadraticCurveTo(r * 0.7, 0, r * 0.42, r * 0.8); g.lineTo(-r * 0.42, r * 0.8); g.quadraticCurveTo(-r * 0.7, 0, 0, -r); g.stroke(); g.fill(); g.restore();
}
export function fit(c: HTMLCanvasElement, w: number, h: number) {
  const r = Math.min(devicePixelRatio, 2.5), W = Math.round(w * r), H = Math.round(h * r);
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const g = c.getContext('2d')!; g.setTransform(r, 0, 0, r, 0, 0); return g;
}
