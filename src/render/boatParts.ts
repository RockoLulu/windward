import * as THREE from 'three';
import { quality } from './assets.ts';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BoatSpec, FoilSpec, HullShape } from '../sim/boats.ts';
import { clamp, lerp } from '../sim/math.ts';

/** Hull skin with u along the boat, v up the topsides. */
export function hullGeometry(sh: HullShape, ns = 52, nt = 20): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const y0 = -sh.tc, y1 = Math.max(sh.h.fBow, sh.h.fStern), row = nt * 2 + 1;
  for (let i = 0; i <= ns; i++) {
    // Cluster stations at the stem.
    const s = 1 - Math.pow(1 - i / ns, 1.45);
    for (let j = -nt; j <= nt; j++) {
      const [y, z] = sh.section(s, (Math.abs(j) / nt) * (Math.PI / 2));
      pos.push(sh.x(s), y, Math.sign(j) * z); uv.push(s, (y - y0) / (y1 - y0));
    }
  }
  for (let i = 0; i < ns; i++) for (let j = 0; j < row - 1; j++) {
    const a = i * row + j, b = a + row;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  // Transom.
  const c = pos.length / 3, yc = (sh.keel(0) + sh.sheer(0)) / 2;
  pos.push(sh.x(0), yc, 0); uv.push(0, (yc - y0) / (y1 - y0));
  const base = c + 1;
  for (let j = 0; j < row; j++) { pos.push(pos[j * 3], pos[j * 3 + 1], pos[j * 3 + 2]); uv.push(uv[j * 2], uv[j * 2 + 1]); }
  for (let j = 0; j < row - 1; j++) idx.push(c, base + j + 1, base + j);
  idx.push(c, base, base + row - 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export interface Zone { s0: number; s1: number; /** half width as a fraction of the local half beam */ w0: number; w1: number; h: number; color: number; slope?: number }

/** Deck as a height field over the sheer, with crisp steps for cockpit wells and coachroofs. */
export function deckGeometry(sh: HullShape, zones: Zone[], base: number, crown = 0.03): THREE.BufferGeometry {
  const S = new Set<number>(), T = new Set<number>(), e = 0.0012;
  for (let i = 0; i <= 44; i++) S.add(1 - Math.pow(1 - i / 44, 1.35));
  for (let i = 0; i <= 14; i++) T.add(i / 14);
  for (const z of zones) { for (const s of [z.s0, z.s1]) { S.add(s - e); S.add(s + e); } for (const w of [z.w0, z.w1]) if (w > 0) { T.add(w - 0.004); T.add(w + 0.004); } }
  const ss = [...S].filter((s) => s >= 0 && s <= 1).sort((a, b) => a - b);
  const th = [...T].filter((t) => t <= 1).sort((a, b) => a - b), ts = [...th.slice(1).reverse().map((t) => -t), ...th];
  const pos: number[] = [], col: number[] = [], idx: number[] = [], c = new THREE.Color();
  for (const s of ss) for (const t of ts) {
    const b = sh.half(s), a = Math.abs(t);
    let y = sh.sheer(s) + crown * b * (1 - a * a), color = base;
    for (const z of zones) if (s > z.s0 && s < z.s1 && a >= z.w0 && a < z.w1) {
      const k = z.slope ? clamp((z.s1 - s) / z.slope, 0.25, 1) : 1;
      y = z.h < 0 ? sh.sheer(s) + z.h : Math.max(y, sh.sheer(s) + z.h * k * (1 - 0.16 * (a / z.w1) ** 2)); color = z.color;
    }
    pos.push(sh.x(s), y, t * b); c.setHex(color); col.push(c.r, c.g, c.b);
  }
  const n = ts.length;
  for (let i = 0; i < ss.length - 1; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j, b = a + n; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return toCreasedNormals(g, 0.5);
}

/** Invisible lid at deck level that keeps the sea out of the boat. */
export function lidGeometry(sh: HullShape): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [], n = 40;
  for (let i = 0; i <= n; i++) { const s = i / n, b = sh.half(s) * 0.985; for (const t of [-1, 0, 1]) pos.push(sh.x(s) * 0.995, sh.sheer(s) + 0.01, t * b); }
  for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) { const a = i * 3 + j, b = a + 3; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return g;
}

/** Lofted NACA-style foil hanging down from y = 0, leading edge forward. */
export function foilGeometry(f: FoilSpec, up = 0, thick = 0.12): THREE.BufferGeometry {
  const pts: [number, number][] = [], N = 10;
  const prof = (x: number) => 5 * thick * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
  for (let i = N; i >= 0; i--) { const x = (i / N) ** 2; pts.push([x, prof(x)]); }
  for (let i = 1; i <= N; i++) { const x = (i / N) ** 2; pts.push([x, -prof(x)]); }
  const pos: number[] = [], idx: number[] = [], M = 9, n = pts.length;
  for (let k = 0; k <= M; k++) {
    const t = k / M, y = up - (f.span + up) * t, tt = clamp((f.span + up) * t - up, 0, f.span) / f.span;
    // Rounded tip.
    const tip = k === M ? 0.55 : 1, ch = lerp(f.chord, f.tipChord, tt) * tip;
    const x0 = 0.25 * lerp(f.chord, f.tipChord, tt) - f.sweep * tt - (k === M ? 0.12 * ch : 0);
    for (const [x, z] of pts) pos.push(x0 - x * ch, y, z * ch);
  }
  for (let k = 0; k < M; k++) for (let j = 0; j < n - 1; j++) { const a = k * n + j, b = a + n; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const c = pos.length / 3, last = M * n;
  pos.push(pos[last * 3] - 0, pos[last * 3 + 1], 0);
  for (let j = 0; j < n - 1; j++) idx.push(c, last + j + 1, last + j);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Steering wheel position and radius, shared by the fittings and the helmsman's hands. */
export function wheelAt(s: BoatSpec, sheer: (st: number) => number) {
  const L = s.hull.loa, twin = L > 15, x = s.rudder.x + (twin ? 2.3 : 0.95), r = twin ? 0.62 : 0.48, deck = sheer(x / L + 0.5);
  return { x, r, y: deck - 0.13 + r, z: twin ? 1.15 : 0, floor: deck - (twin ? 0.48 : 0.5) };
}

const UP = new THREE.Vector3(0, 1, 0);
export function tube(a: THREE.Vector3Like, b: THREE.Vector3Like, r: number, r2 = r, seg = 8): THREE.BufferGeometry {
  const A = new THREE.Vector3(a.x, a.y, a.z), B = new THREE.Vector3(b.x, b.y, b.z), d = B.clone().sub(A), L = d.length() || 1e-3;
  const g = new THREE.CylinderGeometry(r2, r, L, seg, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.divideScalar(L)));
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  return g;
}
export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export function merge(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = list.map((g) => { const h = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(h.attributes)) if (k !== 'position' && k !== 'normal') h.deleteAttribute(k); return h; });
  return mergeGeometries(flat)!;
}
export function box(w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d); if (ry) g.rotateY(ry); return g.translate(x, y, z);
}

export interface Livery { hull: string; accent: string; kite: string; sailNo: string; country: string }

export function hullTexture(spec: BoatSpec, tc: number, l: Livery): THREE.CanvasTexture {
  const W = 1024, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!, y1 = Math.max(spec.hull.fBow, spec.hull.fStern), Y = (y: number) => H - ((y + tc) / (y1 + tc)) * H;
  g.fillStyle = l.hull; g.fillRect(0, 0, W, H);
  const big = spec.hull.loa > 6;
  if (big) {
    const k = spec.hull.loa;
    g.fillStyle = spec.id === 'swan60' ? '#5b1f1f' : '#1c2f4a'; g.fillRect(0, Y(0.012 * k * 0.6), W, H);
    g.fillStyle = '#f2f2ee'; g.fillRect(0, Y(0.012 * k * 0.6 + 0.035 * k * 0.22), W, 3);
    g.fillStyle = l.accent; g.fillRect(0, Y(0.012 * k * 0.6 + 0.035 * k * 0.36), W, 7);
  }
  if (spec.id === 'skiff49') { g.fillStyle = '#cfd4d6'; g.fillRect(0, Y(0.14), W, 5); g.fillStyle = l.accent; g.fillRect(W * 0.55, Y(0.36), W * 0.22, 22); }
  g.fillStyle = l.accent;
  if (spec.hull.loa > 9) { const s = spec.id === 'swan60' ? '#c9b37a' : l.accent; g.fillStyle = s; g.fillRect(W * 0.03, Y(y1 * 0.8), W * 0.955, 4); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

const rgb = (h: string) => new THREE.Color(h);
/** Sail cloth: panel layout, battens, insignia and number. Cloth follows the upgrade level. */
export function sailTexture(kind: 'main' | 'jib' | 'kite', level: number, spec: BoatSpec, l: Livery): THREE.CanvasTexture {
  const W = 512, H = 1024, k = quality.high ? 2 : 1, c = document.createElement('canvas'); c.width = W * k; c.height = H * k;
  const g = c.getContext('2d')!; g.scale(k, k);
  if (kind === 'kite') {
    const a = rgb(l.kite), b = rgb('#ffffff'), d = a.clone().lerp(rgb('#000000'), 0.35);
    g.fillStyle = `#${b.getHexString()}`; g.fillRect(0, 0, W, H);
    // Radial head and tri-radial clews.
    for (let i = 0; i < 12; i++) {
      g.fillStyle = `#${(i % 3 === 0 ? d : i % 3 === 1 ? a : b).getHexString()}`;
      g.beginPath(); g.moveTo(W / 2, 0); g.lineTo((i / 12) * W * 1.3 - W * 0.15, H * 0.62); g.lineTo(((i + 1) / 12) * W * 1.3 - W * 0.15, H * 0.62); g.fill();
    }
    g.fillStyle = `#${a.getHexString()}`; g.fillRect(0, H * 0.62, W, H * 0.12);
    g.fillStyle = `#${d.getHexString()}`; g.fillRect(0, H * 0.74, W, H * 0.03);
    g.strokeStyle = 'rgba(0,0,0,.12)'; g.lineWidth = 1.5;
    for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(0, H * 0.77 + i * 28); g.lineTo(W, H * 0.77 + i * 28); g.stroke(); }
  } else {
    const cloth = ['#f3f1ea', '#e9e7dc', '#5b5f63', '#24272a'][level];
    g.fillStyle = cloth; g.fillRect(0, 0, W, H);
    if (level === 0) {
      g.strokeStyle = 'rgba(90,95,110,.35)'; g.lineWidth = 2;
      for (let y = 60; y < H; y += 86) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y + 26); g.stroke(); }
    } else {
      // Load-path yarns from the corners.
      const dark = level === 1;
      for (let i = 0; i < (level === 1 ? 26 : 90); i++) {
        const t = i / (level === 1 ? 26 : 90);
        g.strokeStyle = dark ? 'rgba(120,110,80,.35)' : level === 2 ? 'rgba(15,17,20,.35)' : 'rgba(90,95,100,.12)'; g.lineWidth = dark ? 2 : 1.4;
        g.beginPath(); g.moveTo(W, H); g.quadraticCurveTo(W * (0.7 - t * 0.9), H * (0.75 - t * 0.2), W * t * 0.9, 0); g.stroke();
        g.beginPath(); g.moveTo(0, H); g.quadraticCurveTo(W * t * 0.5, H * 0.6, W * t, 0); g.stroke();
      }
      if (level === 1) { g.strokeStyle = 'rgba(100,95,80,.3)'; for (let y = 120; y < H; y += 160) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y + 14); g.stroke(); } }
    }
    // Draft stripes.
    g.fillStyle = level > 1 ? '#e8582a' : '#33507e';
    for (const y of [0.32, 0.52, 0.72]) g.fillRect(0, H * y, W, 5);
    if (kind === 'main') {
      g.strokeStyle = level > 1 ? 'rgba(255,255,255,.22)' : 'rgba(70,75,90,.4)'; g.lineWidth = 9;
      for (const y of [0.16, 0.34, 0.54, 0.74]) { g.beginPath(); g.moveTo(W * (spec.hull.loa > 4.5 ? 0.02 : 0.62), H * y); g.lineTo(W, H * y + 12); g.stroke(); }
      const ink = level > 1 ? '#f4f4f0' : '#15233a';
      g.fillStyle = ink; g.textAlign = 'center'; g.font = '700 92px Barlow, Arial, sans-serif';
      const mark: Record<string, string> = { laser: '✷', skiff49: '49', j70: 'J/70', comfortina39: 'C39', swan60: '60', moth: 'M', ac75: '75' };
      g.fillStyle = spec.id === 'laser' ? '#c8202c' : ink; g.font = `800 ${spec.id === 'laser' ? 150 : 104}px Barlow, Arial, sans-serif`; g.fillText(mark[spec.id], W * 0.47, H * 0.29);
      g.fillStyle = ink; g.font = '700 82px Barlow, Arial, sans-serif'; g.fillText(l.country, W * 0.47, H * 0.44); g.fillText(l.sailNo, W * 0.47, H * 0.515);
    }
    // Corner patches.
    g.fillStyle = level > 1 ? 'rgba(0,0,0,.35)' : 'rgba(120,125,140,.25)';
    for (const [x, y] of [[0, H], [W, H], [0, 0]]) { g.beginPath(); g.arc(x, y, 90, 0, 7); g.fill(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
