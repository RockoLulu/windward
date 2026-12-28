import * as THREE from 'three';
import { clamp, hash2, smooth, vnoise } from '../sim/math.ts';
import { bearAt, bears, colonies, member, type Stand } from '../sim/polarLife.ts';
import { terrainHeight } from '../sim/world.ts';
import { Shape, blend, hex, type Node, type Pin, type RGB } from './animalShapes.ts';
import { Herd, shade, walking } from './desertLife.ts';
import type { Raft } from './ice.ts';
import type { Atmosphere } from './sky.ts';

const BLACK = hex(0x17181b), CREAM = hex(0xc4bca4), STRAW = hex(0xa18e64);
/** Polar bear, 2.4 m long and 1.45 m at the shoulder: long neck, small ears, hind quarters higher than the back of the head. */
function bear(high: boolean): THREE.BufferGeometry {
  const g = new Shape(), R = (a: number, b: number) => (high ? a : b), coat = (s: number, c: number, x: number, y: number): RGB => blend(CREAM, STRAW, clamp(0.35 * -c + 0.35 * vnoise(x * 7, y * 7 + s * 3, 5) + 0.25, 0, 1));
  g.loft([[-1.12, 0.92, 0.08, 0.08], [-1.05, 0.98, 0.26, 0.24], [-0.82, 1.03, 0.4, 0.36], [-0.45, 1.02, 0.43, 0.4], [0, 0.98, 0.42, 0.39], [0.4, 1.01, 0.42, 0.37], [0.68, 1.06, 0.36, 0.3], [0.92, 1.09, 0.265, 0.21], [1.16, 1.12, 0.205, 0.165], [1.34, 1.15, 0.175, 0.155], [1.46, 1.13, 0.15, 0.135], [1.58, 1.08, 0.1, 0.09], [1.71, 1.05, 0.08, 0.07], [1.76, 1.045, 0.04, 0.045]] as Node[], R(38, 18), R(16, 9), (s, c, x, y) => (x > 1.725 ? BLACK : x > 1.62 && c < -0.25 && c > -0.6 ? hex(0x4b423a) : coat(s, c, x, y)));
  for (const q of [-1, 1]) {
    for (const [i, x, h] of [[0, 0.6, 0.98], [1, -0.78, 1.0]] as const) { const pin = (): Pin => [1 + i + (q > 0 ? 2 : 0), x, h, 0.5], z = q * (i ? 0.21 : 0.2); g.loft(i ? [[x + 0.02, h + 0.2, 0.03, 0.02], [x + 0.02, h + 0.08, 0.27, 0.12], [x + 0.03, 0.74, 0.25, 0.16], [x - 0.02, 0.46, 0.15, 0.115], [x - 0.05, 0.24, 0.11, 0.1], [x - 0.02, 0.12, 0.105, 0.12], [x + 0.07, 0.075, 0.08, 0.14], [x + 0.19, 0.06, 0.06, 0.135], [x + 0.25, 0.045, 0.02, 0.08]] : [[x + 0.0, h + 0.22, 0.03, 0.02], [x + 0.01, h + 0.08, 0.2, 0.1], [x + 0.02, 0.76, 0.2, 0.145], [x, 0.48, 0.135, 0.12], [x - 0.02, 0.25, 0.115, 0.11], [x, 0.12, 0.11, 0.13], [x + 0.09, 0.08, 0.085, 0.155], [x + 0.21, 0.065, 0.06, 0.145], [x + 0.27, 0.045, 0.02, 0.085]], R(16, 8), R(11, 7), (s, c, a, y) => (a > x + 0.24 && y < 0.12 ? hex(0x3a332d) : coat(s, c, a, y)), { z: [z * 0.7, z * 0.85, z, z, z, z, z, z, z], pin }); }
    g.loft([[1.27, 1.27, 0.025, 0.04], [1.265, 1.35, 0.055, 0.045], [1.26, 1.39, 0.025, 0.025]], R(6, 3), 8, (s) => blend(CREAM, hex(0x8d7f6a), 0.3 * s), { z: [q * 0.1, q * 0.115, q * 0.12] }); g.loft([[1.475, 1.185, 0.016, 0.01], [1.49, 1.185, 0.016, 0.01]], 2, 6, () => BLACK, { z: [q * 0.093, q * 0.09] });
  }
  g.loft([[-1.08, 1.03, 0.05, 0.05], [-1.17, 0.95, 0.05, 0.05], [-1.2, 0.86, 0.02, 0.02]], R(5, 3), 7, () => STRAW); return g.build();
}
/** Walrus at rest, 3.2 m: rolls of skin, front quarters propped up, two tusks. */
function walrus(high: boolean, up: boolean): THREE.BufferGeometry {
  const g = new Shape(), R = (a: number, b: number) => (high ? a : b), B = hex(0x705a4c), D = hex(0x43332a), P = hex(0x8c6d5e), hide = (s: number, c: number, x: number, y: number): RGB => blend(blend(B, P, 0.5 + 0.7 * vnoise(x * 3, y * 4, 9)), D, 0.35 * Math.max(0, Math.sin(x * 21 + 2 * vnoise(x * 3, c * 3, 4))) + 0.3 * smooth(0.2, 0.9, -c) + 0.1 * s);
  g.loft([[-1.75, 0.1, 0.05, 0.14], [-1.55, 0.14, 0.09, 0.17], [-1.25, 0.24, 0.2, 0.28], [-0.7, 0.42, 0.4, 0.5], [-0.1, 0.54, 0.52, 0.62], ...(up ? [[0.45, 0.64, 0.56, 0.6], [0.82, 0.86, 0.46, 0.46], [1.02, 1.06, 0.34, 0.33], [1.16, 1.18, 0.27, 0.26], [1.32, 1.2, 0.225, 0.225], [1.46, 1.13, 0.18, 0.22], [1.55, 1.08, 0.09, 0.13]] : [[0.4, 0.54, 0.52, 0.62], [0.8, 0.5, 0.45, 0.52], [1.1, 0.46, 0.33, 0.36], [1.3, 0.43, 0.26, 0.27], [1.46, 0.4, 0.22, 0.23], [1.6, 0.34, 0.17, 0.215], [1.69, 0.29, 0.09, 0.13]])] as Node[], R(34, 16), R(18, 10), (s, c, x, y) => (x > (up ? 1.4 : 1.54) && c < 0.35 ? hex(0xa58a70) : hide(s, c, x, y)));
  for (const q of [-1, 1]) {
    g.loft(up ? [[1.44, 1.04, 0.035, 0.035], [1.5, 0.84, 0.03, 0.028], [1.5, 0.68, 0.02, 0.02], [1.47, 0.58, 0.006, 0.006]] : [[1.58, 0.26, 0.035, 0.035], [1.74, 0.16, 0.03, 0.028], [1.9, 0.08, 0.02, 0.02], [2.02, 0.05, 0.006, 0.006]], R(8, 4), 7, () => hex(0xd9cda8), { z: [q * 0.09, q * 0.1, q * 0.11, q * 0.1] }); g.loft(up ? [[1.39, 1.27, 0.022, 0.015], [1.41, 1.27, 0.022, 0.015]] : [[1.51, 0.49, 0.022, 0.015], [1.53, 0.49, 0.022, 0.015]], 2, 6, () => BLACK, { z: [q * 0.165, q * 0.16] });
g.loft([[0.72, 0.52, 0.17, 0.13], [0.8, 0.32, 0.15, 0.1], [0.78, 0.13, 0.15, 0.08], [0.66, 0.06, 0.1, 0.13], [0.46, 0.05, 0.055, 0.15], [0.28, 0.035, 0.02, 0.09]], R(12, 7), R(10, 7), (s) => blend(B, D, s), { z: [q * 0.36, q * 0.5, q * 0.58, q * 0.66, q * 0.72, q * 0.76] }); g.sheet([[0, -1.5, 0.14, 0.05, -1.62, 0.1, 0.02, 0.04], [1, -1.85, 0.05, 0.3, -2.02, 0.04, 0.1, 0.02]], 3, 2, [0, 1, 0], () => D, [0, 0, 0, 0], q < 0);
  } return g.build();
}
/** Seal asleep on its belly, 2.3 m, fat as a barrel, speckled. */
function seal(high: boolean, dark: boolean): THREE.BufferGeometry {
  const g = new Shape(), R = (a: number, b: number) => (high ? a : b), B = dark ? hex(0x565a5e) : hex(0x8f8a80), L = dark ? hex(0xa9a89f) : hex(0xc4beb0), paint = (s: number, c: number, x: number, y: number): RGB => blend(blend(B, L, smooth(0.1, -0.7, c)), dark ? hex(0xd8d6cc) : hex(0x55504a), 0.7 * smooth(0.25, 0.5, vnoise(x * 9, c * 5 + y * 4, 3)) + 0.05 * s);
  g.loft([[-1.12, 0.08, 0.03, 0.08], [-0.95, 0.13, 0.08, 0.11], [-0.6, 0.23, 0.2, 0.24], [-0.1, 0.32, 0.31, 0.36], [0.35, 0.33, 0.32, 0.36], [0.72, 0.3, 0.25, 0.26], [0.95, 0.3, 0.175, 0.175], [1.1, 0.32, 0.14, 0.14], [1.2, 0.29, 0.09, 0.1], [1.27, 0.27, 0.04, 0.05]] as Node[], R(26, 12), R(14, 8), paint);
  for (const q of [-1, 1]) { g.sheet([[0, 0.55, 0.2, 0.26, 0.35, 0.18, 0.28, 0.05], [1, 0.44, 0.03, 0.52, 0.28, 0.03, 0.5, 0.015]], 3, 2, [0, 1, 0], () => B, [0, 0, 0, 0], q < 0); g.sheet([[0, -1.02, 0.1, 0.03, -1.1, 0.08, 0.01, 0.03], [1, -1.3, 0.06, 0.18, -1.42, 0.06, 0.05, 0.012]], 3, 2, [0, 1, 0], () => B, [0, 0, 0, 0], q < 0); g.loft([[1.12, 0.375, 0.018, 0.012], [1.135, 0.375, 0.018, 0.012]], 2, 6, () => BLACK, { z: [q * 0.1, q * 0.098] }); } return g.build();
}
/** Penguin, upright. The small one is black and white with a white ring round its eye, the large one wears yellow on its neck. */
function penguin(high: boolean, king: boolean): THREE.BufferGeometry {
  const g = new Shape(), R = (a: number, b: number) => (high ? a : b), W = hex(0xf0efe9), K = king ? hex(0x2a323c) : hex(0x15191e), H = king ? 1.05 : 0.72, k = H / 0.72;
  // Lofted from the feet up; `c` runs from the back (1) to the belly (-1).
  g.loft([[-0.03, 0.03, 0.05, 0.05], [-0.02, 0.07, 0.1, 0.1], [0.0, 0.2, 0.128, 0.122], [0.012, 0.32, 0.128, 0.12], [0.008, 0.44, 0.104, 0.1], [0.002, 0.525, 0.072, 0.07], [0.01, 0.59, 0.062, 0.058], [0.02, 0.645, 0.062, 0.054], [0.022, 0.69, 0.045, 0.04], [0.02, 0.715, 0.01, 0.01]].map((n) => n.map((v) => v * k)) as Node[], R(20, 11), R(14, 9), (s, c, x, y) => { const h = y / H, front = x > 0.012 * k && c < 0.15; if (h > 0.79) return king && h < 0.92 && Math.abs(c) < 0.55 ? hex(0xe8a72e) : K; if (king && h > 0.68) return front ? blend(W, hex(0xf0c04a), smooth(0.68, 0.79, h)) : K; return c < 0.1 + 0.06 * s ? W : K; });
  g.loft([[0.065, 0.638, 0.016, 0.014], [0.1, 0.632, 0.012, 0.009], [0.135, 0.622, 0.003, 0.003]].map((n) => n.map((v) => v * k)) as Node[], 4, 6, () => (king ? hex(0x5a3a2c) : hex(0x3a2622)));
  for (const q of [-1, 1]) {
    if (!king) g.loft([[0.045, 0.662, 0.012, 0.004], [0.047, 0.662, 0.012, 0.004]].map((n) => n.map((v) => v * k)) as Node[], 1, 7, () => W, { z: [q * 0.052 * k, q * 0.054 * k] });
    // Flippers held a little away from the sides.
    g.sheet([[0, 0.05, 0.5, 0.085, -0.03, 0.5, 0.09, 0.012], [0.5, 0.045, 0.37, 0.155, -0.04, 0.36, 0.158, 0.009], [1, 0.0, 0.24, 0.19, -0.035, 0.235, 0.19, 0.003]].map(([t, ...r]) => [t, ...r.map((v) => v * k)]), R(7, 4), 2, [0, 0.2, q], (_t, c, top) => (top === q > 0 ? K : c < 0.2 ? K : W), [0, 0, 0, 0], q < 0);
    g.loft([[-0.03, 0.02, 0.02, 0.026], [0.05, 0.015, 0.016, 0.034], [0.1, 0.008, 0.006, 0.03]].map((n) => n.map((v) => v * k)) as Node[], 3, 6, () => (king ? hex(0x2b2624) : hex(0xc98a74)), { z: [q * 0.05 * k, q * 0.058 * k, q * 0.064 * k], pin: () => [q > 0 ? 7 : 8, 0, 0.2 * k, 0.02 * k] });
  }
  g.loft([[-0.06, 0.1, 0.03, 0.05], [-0.13, 0.03, 0.012, 0.03], [-0.155, 0.01, 0.004, 0.01]].map((n) => n.map((v) => v * k)) as Node[], 4, 6, () => K); return g.build();
}
const O: Stand = { x: 0, z: 0, h: 0, walked: 0, moving: 0 };
/** Bears, walrus, seals and penguins, on the shores and on the ice that drifts by. */
export class ColdLife {
  readonly root = new THREE.Group(); private readonly h: Record<'bear' | 'walrus' | 'lazy' | 'seal' | 'penguin' | 'king', Herd | null>; private readonly mats: THREE.Material[]; private readonly far: number; private readonly share: number; private leapAt = -1e9; private readonly leap = { x: 0, z: 0, h: 0, n: 0 };
  constructor(atm: Atmosphere, high: boolean) {
    const m = walking(atm, 'vec3(0.26, 0.27, 0.29)', true), k = shade(atm), all = colonies(), sum = (q: string) => all.reduce((a, c) => a + (c.kind === q ? c.n : 0), 0), herd = (g: THREE.BufferGeometry, n: number) => { const h = new Herd(g, m, k, n); h.mesh.receiveShadow = high; this.root.add(h.mesh, h.shade); return h; }; this.mats = [m, k]; this.share = high ? 1 : 0.6; this.far = high ? 1500 : 900;
    const cold = bears().length > 0; this.h = { bear: cold ? herd(bear(high), bears().length + 6) : null, walrus: cold ? herd(walrus(high, true), sum('walrus') + 40) : null, lazy: cold ? herd(walrus(high, false), sum('walrus') + 40) : null, seal: herd(seal(high, !cold), 40), penguin: cold ? null : herd(penguin(high, false), Math.min(high ? 520 : 260, sum('penguin') + 160)), king: cold ? null : herd(penguin(high, true), sum('king')) };
  }
  private stand(h: Herd, x: number, z: number, y: number | null, head: number, scale: number, walked: number, moving: number, tone: number, reach = 0.6, roll = 0) { let pitch = 0, h0 = y; if (h0 === null) { const sx = Math.sin(head) * reach, sz = -Math.cos(head) * reach, a = terrainHeight(x + sx, z + sz), b = terrainHeight(x - sx, z - sz); h0 = (a + b) / 2 - 0.02; pitch = Math.atan2(a - b, 2 * reach) * 0.85; } h.add(x, h0, z, head + roll, pitch, scale, walked, moving, tone); }
  update(t: number, cam: THREE.Vector3, rafts: readonly Raft[]) {
    const { h, far } = this, near = (x: number, z: number, d: number) => (x - cam.x) ** 2 + (z - cam.z) ** 2 < d * d;
    if (h.bear) for (const r of bears()) { bearAt(r, t, O); if (near(O.x, O.z, far * 1.4)) this.stand(h.bear, O.x, O.z, null, O.h, 0.92 + 0.13 * hash2(r.seed, 1, 971), O.walked * 1.45, O.moving, 0.92 + 0.12 * hash2(r.seed, 2, 971), 0.8); }
    for (const c of colonies()) {
      const upright = c.kind !== 'walrus', H = h[c.kind]; if (!H || !near(c.x, c.z, (upright ? 0.6 : 1) * far + c.r)) continue;
      for (let i = 0, n = Math.round(c.n * (upright ? this.share : 1)); i < n; i++) { member(c, i, t, O); const u = hash2(i, c.n, 973); if (upright && !near(O.x, O.z, far * 0.6)) continue; this.stand(upright || u < 0.3 ? H : h.lazy!, O.x, O.z, null, O.h, upright ? 0.93 + 0.14 * u : 0.75 + 0.35 * u, O.walked * 5, O.moving, 0.85 + 0.25 * u, upright ? 0.2 : 1.2, upright && O.moving ? 0.1 * Math.sin(O.walked * 21) : 0); }
    }
    for (const f of rafts) {
      if (!near(f.x, f.z, 380)) continue; const H = f.who === 3 ? h.bear : f.who === 1 ? h.seal : (h.walrus ?? h.penguin); if (!H) continue; const u = (k: number) => hash2(f.key & 0xffff, k, 975), n = f.who === 3 ? 1 : f.who === 1 ? 1 + Math.floor(u(1) * 2.6) : h.walrus ? 2 + Math.floor(u(1) * 5) : 5 + Math.floor(u(1) * 12);
      for (let i = 0; i < n; i++) {
        const a = i * 2.4 + u(2) * 6, d = f.who === 3 ? f.r * 0.25 : (H === h.penguin ? 0.75 : 1.5) * Math.sqrt(i + 0.3) + (n > 1 ? 0.4 : 0); if (d > f.r * 0.62) continue; const x = Math.cos(a) * d, z = Math.sin(a) * d, walk = f.who === 3 ? (t * 0.7 + u(3) * 60) % 60 : 0;
        if (f.who === 3) { // Round and round on her floe, and now and then she stands and sniffs.
          const R = f.r * 0.38, q = Math.floor(t / 60 + u(3)) * 1.7 + (Math.min(walk, 24) / R), cx = Math.cos(q) * R, cz = Math.sin(q) * R; this.stand(H, f.x + cx, f.z + cz, f.y, Math.atan2(-Math.sin(q), -Math.cos(q)), 0.95, Math.min(walk, 24) * 1.45, walk < 24 ? 1 : 0, 0.95); continue; }
        const e = u(i + 20) * 6.28 + (H === h.penguin ? 0.6 * Math.sin(t * 0.13 + i * 2) : 0); this.stand(H === h.walrus && u(i + 70) > 0.35 ? h.lazy! : H, f.x + x * f.c - z * f.s, f.z + x * f.s + z * f.c, f.y, e, H === h.penguin ? 1 : 0.8 + 0.3 * u(i + 40), 0, 0, 0.85 + 0.25 * u(i + 60));
      }
    }
    if (h.penguin) this.porpoise(t, cam, h.penguin);
    for (const q of Object.values(h)) q?.flush();
  }
  /** Penguins on their way home shoot out of the water all together, again and again. */
  private porpoise(t: number, cam: THREE.Vector3, H: Herd) {
    const L = this.leap; if (cam.y > 60) return; if (t - this.leapAt > 95 || t < this.leapAt) { this.leapAt = t; const a = hash2(Math.floor(t), 1, 977) * 6.28; L.h = a + 1.9; L.x = cam.x + Math.sin(a) * 130; L.z = cam.z - Math.cos(a) * 130; L.n = 7 + Math.floor(hash2(Math.floor(t), 2, 977) * 9); }
    const age = t - this.leapAt; if (age > 60) return; const sx = Math.sin(L.h), sz = -Math.cos(L.h); for (let i = 0; i < L.n; i++) { const u = hash2(i, 3, 979), v = hash2(i, 4, 979), s = age * 4.2 - 5 * u, q = (age * 0.62 + v * 0.8) % 1, T = q * 1.61, y = -0.12 + 2.6 * T - 4.9 * T * T, x = L.x + sx * s - sz * (i - L.n / 2) * 1.3, z = L.z + sz * s + sx * (i - L.n / 2) * 1.3; if (y < -0.2 || terrainHeight(x, z) > -1) continue; H.add(x - sx * 0.3, y, z - sz * 0.3, L.h, Math.atan2(2.6 - 9.8 * T, 4.2) - 1.45, 1, 0, 0, 0.95); }
  }
  dispose() { for (const q of Object.values(this.h)) q?.mesh.dispose(); for (const m of this.mats) m.dispose(); }
}
