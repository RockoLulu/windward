import { clamp, smooth } from '../sim/math.ts';

/**
 * Takes a shaped sail in, in place: `drop` lets it down along the luff until it lies in folds on its boom or on deck,
 * `roll` winds it up round its stay or mast. The grid runs from luff to leech and from foot to head.
 */
export function stowed(P: Float32Array, nu: number, nv: number, f: number, how: 'drop' | 'roll', start = 0) {
  if (f <= 0) return; const w = nu * 3, top = start + (nv - 1) * w, y0 = P[start + 1], H = P[top + 1] - y0, foot = Math.hypot(P[start + w - 3] - P[start], P[start + w - 1] - P[start + 2]);
  if (how === 'roll') {
    const g = 1 - f;
    for (let j = nv - 1; j >= 0; j--) { const a = start + j * w, bx = P[a], by = P[a + 1], bz = P[a + 2], thick = (0.022 + foot * 0.011) * (1 - (0.6 * j) / (nv - 1)); for (let i = 0; i < nu; i++) { const k = a + i * 3, u = i / (nu - 1), r = thick * (1 - 0.35 * u) * smooth(0, 0.5, f), t = u * 19; P[k] = bx + (P[k] - bx) * g - r * Math.cos(t); P[k + 1] = by + (P[k + 1] - by) * g; P[k + 2] = bz + (P[k + 2] - bz) * g + r * Math.sin(t); } }
    return;
  }
  // The foot stays where it is; each row above comes down on it and is laid from side to side.
  const cb = (P[start + w - 3] - P[start]) / foot, sb = (P[start + w - 1] - P[start + 2]) / foot, amp = 0.05 + foot * 0.018, pile = 0.03 + foot * 0.028;
  for (let j = nv - 1; j > 0; j--) {
    const v = j / (nv - 1), a = start + j * w, lies = smooth(-0.02, 0.05, f * 1.05 - v), fall = Math.min(v, f * 1.05) * H, side = (j & 1 ? 1 : -1) * amp * (1 - 0.35 * v), len = Math.hypot(P[a + w - 3] - P[a], P[a + w - 1] - P[a + 2]);
    for (let i = 0; i < nu; i++) {
      const k = a + i * 3, q = start + i * 3, u = i / (nu - 1), d = Math.min(u * (0.35 * len + 0.65 * foot), foot), e = clamp(u * 9, 0, 1) * clamp((1 - u) * 7, 0.25, 1), s = side * e + 0.25 * amp * Math.sin(u * 17 + j * 2.1);
      const x = P[start] + cb * d - sb * s, y = P[q + 1] + 0.02 + pile * Math.sqrt(v) * (0.75 + 0.25 * e), z = P[start + 2] + sb * d + cb * s;
      P[k] += (x - P[k]) * lies; P[k + 1] = P[k + 1] - fall + (y - P[k + 1] + fall) * lies; P[k + 2] += (z - P[k + 2]) * lies;
    }
  }
}
