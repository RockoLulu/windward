import * as THREE from 'three';
import { clamp, hash2, lerp, smooth, vnoise } from '../sim/math.ts';
import { Shape, blend, hex, type Pin } from './animalShapes.ts';
import { Extra, join } from './camels.ts';

/** Marks skin and straw in uv.x, so that the cloth's creases leave them alone. */
const BARE = 2;
const bump = (v: number, at: number, w: number) => Math.exp(-(((v - at) / w) ** 2));
/** Where he holds the halter rope, in his own frame. */
export const LEAD = [-0.215, 1.1, -0.4] as const;
/** The man who leads, for those who stand beside him: 1.75 m, a long loose robe, scarf and straw hat, one hand on his stick and the other on the halter. `fine` 1 or 2. */
export function drover(fine: number): THREE.BufferGeometry {
  const cloth = new Extra(4), bare = new Extra(4), body = new Shape(), R = (near: number, best: number) => (fine > 1 ? best : near);
  const skin = hex(0x80573d), dark = hex(0x4d2f20), white = hex(0xd0c6b0), fold = hex(0x85775f), hair = hex(0x2a211c), scarf = hex(0x3f5a66), straw = hex(0xcdb27a);
  // The robe hangs from the shoulders and falls round both legs, each side going with its own.
  const TALL = [0.13, 0.5, 0.85, 1.05, 1.25, 1.38, 1.45, 1.5], X = [0.17, 0.15, 0.135, 0.125, 0.125, 0.108, 0.082, 0.055], Z = [0.2, 0.185, 0.17, 0.165, 0.18, 0.184, 0.14, 0.065], along = (l: number[], y: number) => { let i = 0; while (i < TALL.length - 2 && y > TALL[i + 1]) i++; const t = smooth(0, 1, clamp((y - TALL[i]) / (TALL[i + 1] - TALL[i]), 0, 1)); return lerp(l[i], l[i + 1], t); };
  const pleat = (a: number, y: number) => { const k = smooth(1.0, 0.35, y), top = smooth(0.98, 1.1, y) * smooth(1.46, 1.3, y); return (1 - 0.9 * bump(y, 1.02, 0.05)) * ((0.11 * Math.sin(a * 9 + 1.6 * Math.sin(y * 3 + a * 2)) + 0.05 * Math.sin(a * 17 - y * 5)) * (0.25 + 0.75 * k) * smooth(1.45, 1.05, y) + top * (0.075 * Math.sin(a * 6 + (y - 1.05) * 13 * Math.sign(Math.sin(a) || 1)) + 0.05 * Math.sin(a * 15 + 2 * Math.sin(a * 3)) * smooth(1.3, 1.08, y) + 0.08 * bump(y, 1.1, 0.04))); };
  cloth.grid(R(36, 72), R(20, 36), (u, v) => { const a = u * 6.2832 + 3.1416, y = lerp(0.13, 1.5, v), r = 1 + pleat(a, y); return [Math.cos(a) * along(X, y) * r, y + (v ? 0 : 0.02 * Math.sin(a * 5)), Math.sin(a) * along(Z, y) * r]; },
    (u, v) => { const y = lerp(0.13, 1.5, v), p = pleat(u * 6.2832 + 3.1416, y); return blend(blend(white, fold, clamp(0.28 - p * 7, 0, 0.95)), hex(0x9a7a50), 0.35 * smooth(0.5, 0.13, y)); }, (u, v) => (v < 0.6 ? [9, clamp(-1.25 * Math.sin(u * 6.2832), -1, 1), 0.85, 0] : [0, 0, 0, 0]));
  // Sash.
  cloth.grid(R(18, 30), 4, (u, v) => { const a = u * 6.2832, y = 0.99 + 0.075 * v + 0.012 * Math.sin(a + 1); return [Math.cos(a) * (along(X, y) + 0.02 + 0.006 * Math.sin(v * 9 + a * 3)), y, Math.sin(a) * (along(Z, y) + 0.02 + 0.006 * Math.sin(v * 9 + a * 3))]; }, (_u, v) => blend(hex(0x6e2f24), dark, 0.35 * (0.5 + 0.5 * Math.sin(v * 14))));
  // Arms in wide sleeves: the right one swings with the stick, the left one reaches back to the camel.
  for (const q of [1, -1]) {
    const pin = (): Pin => (q > 0 ? [5, 0, 1.4, 0] : [0, 0, 0, 0]), S = q > 0 ? { x: [0, -0.01, -0.015, 0.05, 0.1], y: [1.4, 1.32, 1.17, 1.07, 1.03], z: [0.125, 0.196, 0.238, 0.256, 0.262] } : { x: [0, -0.03, -0.07, -0.12, -0.15], y: [1.4, 1.32, 1.19, 1.13, 1.115], z: [-0.125, -0.196, -0.25, -0.312, -0.345] }, w = [0.035, 0.057, 0.056, 0.067, 0.08], N = S.x.length - 1, on = (l: number[], t: number) => { const i = Math.min(N - 1, Math.floor(t * N)); return lerp(l[i], l[i + 1], t * N - i); };
    // Cloth pushed together at the elbow, and hanging open below the wrist.
    const crease = (t: number, c: number) => 0.13 * Math.sin(t * 34 + 1.4 * Math.sin(c + q) + c) * smooth(0.12, 0.35, t) * smooth(1, 0.8, t) + 0.09 * Math.sin(c * 5 + t * 6) * smooth(0.6, 1, t);
    cloth.grid(R(16, 34), R(12, 20), (t, v) => { const c = v * 6.2832, e = Math.min(0.96, t), n = new THREE.Vector3(on(S.x, e + 0.04) - on(S.x, e), on(S.y, e + 0.04) - on(S.y, e), on(S.z, e + 0.04) - on(S.z, e)).normalize(), p = new THREE.Vector3(1, 0, 0).addScaledVector(n, -n.x).normalize(), o = new THREE.Vector3().crossVectors(n, p), r = on(w, t) * (1 + crease(t, c)); return [on(S.x, t) + (p.x * Math.cos(c) + o.x * Math.sin(c)) * r, on(S.y, t) + (p.y * Math.cos(c) + o.y * Math.sin(c)) * r - 0.03 * smooth(0.8, 1, t) * Math.max(0, -(p.y * Math.cos(c) + o.y * Math.sin(c))), on(S.z, t) + (p.z * Math.cos(c) + o.z * Math.sin(c)) * r]; }, (t, v) => blend(white, fold, clamp(0.28 - crease(t, v * 6.2832) * 4 + (t > 0.95 ? 0.35 : 0), 0, 0.95)), pin);
    const h: [number, number, number] = q > 0 ? [0.2, 1.0, 0.262] : [LEAD[0], LEAD[1], LEAD[2]], x0 = S.x[N], y0 = S.y[N], z0 = S.z[N];
    body.loft([[lerp(x0, h[0], -0.4), lerp(y0, h[1], -0.4), 0.036, 0.034], [lerp(x0, h[0], 0.45), lerp(y0, h[1], 0.45), 0.027, 0.024], [lerp(x0, h[0], 0.8), lerp(y0, h[1], 0.8), 0.036, 0.026], [h[0], h[1], 0.043, 0.03], [h[0] + (h[0] - x0) * 0.32, h[1] + (h[1] - y0) * 0.32, 0.022, 0.018]], R(8, 14), R(7, 10), () => skin, { z: [lerp(z0, h[2], -0.4), lerp(z0, h[2], 0.45), lerp(z0, h[2], 0.8), h[2], h[2]], pin });
    // Fingers closed round what he holds, thumb across them.
    for (let i = 0; i < 4; i++) { const y = h[1] + 0.028 - i * 0.019, r = 0.021, p: [number, number, number][] = Array.from({ length: 6 }, (_, k) => { const a = -0.9 + k * 0.72; return [h[0] + 0.008 + Math.cos(a) * r * 1.2, y - 0.002 * k, h[2] + q * Math.sin(a) * r]; }); bare.cord(p, 0.0092, blend(skin, dark, 0.12 * i), 5, pin()); }
    bare.cord([[h[0] - 0.02, h[1] + 0.02, h[2] - q * 0.02], [h[0] + 0.005, h[1] + 0.042, h[2] - q * 0.022], [h[0] + 0.028, h[1] + 0.04, h[2] - q * 0.006]], 0.0105, skin, 5, pin());
    // Shins and sandals.
    const foot = (): Pin => [q > 0 ? 7 : 8, 0, 0.85, 0.42], z = q * 0.085; body.loft([[0, 0.6, 0.06, 0.055], [-0.012, 0.36, 0.055, 0.05], [0, 0.12, 0.034, 0.032], [0.02, 0.055, 0.045, 0.036], [0.09, 0.034, 0.028, 0.042], [0.155, 0.024, 0.014, 0.036], [0.17, 0.02, 0.004, 0.02]], R(10, 18), R(7, 11), () => skin, { z: [z, z, z, z, z, z, z], pin: foot });
    bare.grid(8, 2, (u, v) => { const x = lerp(-0.06, 0.19, u); return [x, 0.012 - 0.01 * Math.abs(v - 0.5), z + (v - 0.5) * 2 * (0.045 * Math.sqrt(clamp(1 - ((u - 0.5) * 2) ** 4, 0, 1)))]; }, () => dark, foot); for (const x of [0.035, 0.1]) bare.cord([[x, 0.012, z - 0.045], [x + 0.005, 0.05 - x * 0.12, z - 0.036], [x + 0.008, 0.078 - x * 0.24, z], [x + 0.005, 0.05 - x * 0.12, z + 0.036], [x, 0.012, z + 0.045]], 0.007, dark, 4, foot());
  }
  bare.cord([[0.235, 0.02, 0.262], [0.222, 0.5, 0.265], [0.212, 0.9, 0.262], [0.208, 1.0, 0.262], [0.202, 1.24, 0.262]], 0.0125, hex(0x5f4228), 6, [5, 0, 1.4, 0]); bare.cord([[0.2, 1.235, 0.262], [0.2, 1.262, 0.262]], 0.019, hex(0x5f4228), 6, [5, 0, 1.4, 0]);
  // What is left of the rope hangs in loops from his hand.
  for (const [w, l] of [[0.05, 0.2], [0.065, 0.24], [0.04, 0.17]]) { const p = Array.from({ length: 17 }, (_, i): [number, number, number] => { const a = (i / 16) * 6.2832; return [LEAD[0] + Math.sin(a) * w + 0.02, LEAD[1] + 0.02 - l * (0.5 - 0.5 * Math.cos(a)), LEAD[2] + 0.012 * Math.sin(a * 2 + l * 40)]; }); p[16] = [...p[0]]; bare.cord(p, 0.0062, hex(0x9a7c4e)); }
  // Head: `a` runs round it from the nose, `v` from the chin up.
  const head = (a: number, v: number): [number, number, number] => {
    const s = Math.abs(a), up = v * 2 - 1, ring = Math.sqrt(Math.max(0, 1 - Math.abs(up) ** 2.5)), front = Math.max(0, Math.cos(a)); let r = 1; const jaw = 1 - 0.17 * smooth(0.5, 0.05, v) * smooth(0.3, 1.2, s);
    // Brow, sockets, cheekbones, nose, lips, chin.
    r += 0.035 * bump(v, 0.62, 0.05) * bump(s, 0.35, 0.35) - 0.085 * bump(v, 0.545, 0.05) * bump(s, 0.4, 0.17) + 0.04 * bump(v, 0.43, 0.07) * bump(s, 0.62, 0.22) + 0.045 * bump(v, 0.255, 0.028) * bump(s, 0, 0.24) + 0.035 * bump(v, 0.205, 0.025) * bump(s, 0, 0.2) - 0.03 * bump(v, 0.231, 0.012) * bump(s, 0, 0.26) + 0.06 * bump(v, 0.09, 0.07) * bump(s, 0, 0.35);
    r += (0.03 + 0.2 * smooth(0.6, 0.36, v)) * bump(s, 0, lerp(0.17, 0.1, smooth(0.36, 0.56, v))) * smooth(0.31, 0.36, v) * smooth(0.66, 0.56, v) + 0.06 * bump(v, 0.35, 0.03) * bump(s, 0.17, 0.08);
    return [0.018 + Math.cos(a) * ring * r * (front > 0 ? 0.1 : 0.098) + 0.012 * smooth(0.5, 0, v) * front, 1.515 + v * 0.235, Math.sin(a) * ring * r * jaw * 0.079];
  };
  bare.grid(R(30, 52), R(24, 44), (u, v) => head((u - 0.5) * 6.2832, v), (u, v) => {
    const a = (u - 0.5) * 6.2832, s = Math.abs(a), beard = smooth(0.32, 0.24, v) * smooth(1.7, 1.2, s), lips = bump(v, 0.232, 0.028) * bump(s, 0, 0.2), tash = bump(v, 0.292, 0.02) * bump(s, 0, 0.26), brow = bump(v, 0.625, 0.02) * bump(s, 0.4, 0.17); let c = blend(skin, hex(0x9c6144), 0.5 * bump(v, 0.42, 0.09) * bump(s, 0.5, 0.3)); c = blend(c, dark, 0.5 * bump(v, 0.545, 0.035) * bump(s, 0.4, 0.16) + 0.3 * bump(v, 0.33, 0.015) * bump(s, 0.1, 0.1)); c = blend(c, hair, 0.62 * beard * (0.75 + 0.5 * hash2(Math.round(u * 300), Math.round(v * 300), 43)) + 0.75 * tash + 0.85 * brow); return blend(blend(c, hex(0x74402f), clamp(0.8 * lips, 0, 1)), hex(0x1d120c), 0.42 * smooth(0.36, 0.72, v));
  });
  for (const q of [-1, 1]) {
    const [x, y, z] = head(q * 0.4, 0.545), lid = blend(skin, dark, 0.4); body.loft([[x - 0.007, y - 0.0065, 0.001, 0.001], [x - 0.0015, y - 0.003, 0.0065, 0.0115], [x - 0.001, y + 0.001, 0.007, 0.012], [x - 0.006, y + 0.005, 0.001, 0.001]], 4, 8, () => hex(0x85766a), { z: [z, z, z, z] }); body.loft([[x + 0.0015, y - 0.0052, 0.0008, 0.0008], [x + 0.0047, y - 0.0003, 0.0032, 0.0055], [x + 0.002, y + 0.0045, 0.0008, 0.0008]], 3, 7, () => hex(0x1b120d), { z: [z, z, z].map((k) => k * 0.99) });
    bare.cord([[x - 0.006, y - 0.0005, z - q * 0.0155], [x + 0.0035, y + 0.0052, z - q * 0.007], [x + 0.003, y + 0.0056, z + q * 0.006], [x - 0.008, y - 0.0005, z + q * 0.0165]], 0.0044, lid, 5); bare.cord([[x - 0.006, y - 0.002, z - q * 0.0145], [x + 0.001, y - 0.0075, z - q * 0.005], [x, y - 0.0075, z + q * 0.006], [x - 0.008, y - 0.002, z + q * 0.0155]], 0.003, blend(skin, dark, 0.2), 4);
  }
  body.loft([[-0.005, 1.42, 0.056, 0.052], [0.002, 1.5, 0.05, 0.047], [0.008, 1.56, 0.052, 0.05]], 5, R(8, 12), () => blend(skin, dark, 0.25));
  // The scarf covers head and ears, is wound once round the neck and falls down his back.
  cloth.grid(R(22, 40), R(12, 22), (u, v) => { const open = lerp(0.95, 0.72, v), a = lerp(open, 6.2832 - open, u), y = lerp(1.43, 1.735, v), k = smooth(1.62, 1.45, y), f = 0.007 * Math.sin(a * 11 + y * 24) + 0.012 * vnoise(a * 3, y * 13, 44), r = 1 + smooth(0.75, 1, v) * -0.12; return [0.012 + Math.cos(a) * ((0.112 + 0.028 * k) * r + f), y, Math.sin(a) * ((0.092 + 0.05 * k) * r + f)]; }, (u, v) => blend(scarf, hex(0x24363f), clamp(0.3 + 0.35 * Math.sin(u * 48 + v * 7), 0, 0.7)));
  for (const [y, r, w] of [[1.485, 0.092, 0.027], [1.452, 0.108, 0.029]]) cloth.grid(R(20, 36), R(6, 9), (u, v) => { const a = u * 6.2832 + 3.1416, b = v * 6.2832, k = w * (1 + 0.22 * Math.sin(a * 7 + b * 2) + 0.15 * vnoise(a * 4, b, 45)); return [0.014 + Math.cos(a) * (r + Math.cos(b) * k), y + 0.016 * Math.cos(a + 2.4) + Math.sin(b) * k * 0.8, Math.sin(a) * (r + Math.cos(b) * k)]; }, (u, v) => blend(scarf, hex(0x24363f), clamp(0.3 + 0.4 * Math.sin(u * 40 + v * 12), 0, 0.75)));
  cloth.grid(8, 6, (u, v) => { const z = (v - 0.5) * 0.15 * (1 + 0.25 * u) + 0.03, y = lerp(1.46, 1.1, u); return [-along(X, y) - 0.022 - 0.012 * Math.sin(v * 12 + u * 3), y, z]; }, (u, v) => (u > 0.86 ? blend(scarf, white, 0.7) : blend(scarf, hex(0x24363f), clamp(0.3 + 0.4 * Math.sin(v * 12 + u * 3), 0, 0.7))));
  // Plaited straw in rings, the brim no longer flat.
  const HAT: [number, number][] = [[0.255, 1.7], [0.25, 1.709], [0.2, 1.716], [0.14, 1.716], [0.113, 1.722], [0.108, 1.765], [0.1, 1.808], [0.06, 1.83], [0.002, 1.834]];
  bare.grid(R(24, 40), R(16, 32), (u, v) => { const a = u * 6.2832, t = v * (HAT.length - 1), i = Math.min(HAT.length - 2, Math.floor(t)), r = lerp(HAT[i][0], HAT[i + 1][0], t - i), y = lerp(HAT[i][1], HAT[i + 1][1], t - i), k = smooth(0.12, 0.25, r); return [0.005 + Math.cos(a) * r * 1.04, y + k * (0.012 * Math.sin(a * 2 + 0.6) - 0.018 * Math.cos(a) + 0.006 * Math.sin(a * 5)), Math.sin(a) * r * 0.96]; }, (u, v) => { const t = v * 8; return t > 4.05 && t < 4.75 ? hex(0x6e2f24) : blend(blend(straw, hex(0x8d7142), 0.35 + 0.35 * Math.sin(v * 95)), hex(0xe2cd98), 0.25 * (0.5 + 0.5 * Math.sin(u * 150))); });
  const flag = (g: THREE.BufferGeometry, k: number) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, k, 0); return g; }; return join([flag(cloth.build(), 0), flag(bare.build(), BARE), flag(body.build(), BARE)]);
}
/** Slack rope of unit length along x. */
export function rope(): THREE.BufferGeometry { const e = new Extra(4); e.cord(Array.from({ length: 13 }, (_, i) => { const t = i / 12; return [t, -0.6 * t * (1 - t), 0]; }), 0.0075, hex(0x9a7c4e)); return e.build(); }
