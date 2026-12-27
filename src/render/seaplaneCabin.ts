import * as THREE from 'three';
import { lerp } from '../sim/math.ts';
import { PLANE as P } from '../sim/seaplaneShape.ts';
import { quality } from './assets.ts';
import { V } from './boatParts.ts';
import { DIAL, GRIP, Kit, LAMP, M, SEWN, fin, patch, slab, type Fin } from './motorKit.ts';
import { sect, wide } from './seaplaneHull.ts';

/** Inside of the seaplane: lining, seats, panel with its instruments, pedals. The yokes and the levers over the panel move. */
const LINING = fin(0xb9b4a8, 0.85, 0, 0, 0.8), LOW = fin(0x4a4d50, 0.8, 0, 0, 0.8), FLOOR = fin(0x2b2d30, 0.9, 0, GRIP, 0.8), HIDE = fin(0x7a4a2c, 0.55, 0, SEWN), HIDES = fin(0x623a22, 0.6, 0, SEWN), FRAME = fin(0x3a3d40, 0.5, 0.4), PANEL = fin(0x34383c, 0.7), CRACKLE = fin(0x6a7176, 0.6), BLACK = fin(0x0d0e10, 0.5), CHROME = fin(0xc8cdd0, 0.2, 0.95), BELT = fin(0x20242a, 0.85), RED = fin(0xb81f1a, 0.45), PAPER = fin(0xe9e6da, 0.9);
/** Middles of the instruments on the panel in front of the pilot: across, up, radius, which. */
export const PANEL_AT = { x: P.panel.x - 0.025, top: P.panel.top, bottom: 1.86 };
/** Hinge of the levers. */
export const QUADRANT = V(P.panel.x - 0.07, 1.985, -0.075);
const DIALS: [number, number, number, number][] = [[-0.44, 2.29, 0.052, 0], [-0.32, 2.29, 0.056, 1], [-0.2, 2.29, 0.052, 2], [-0.44, 2.165, 0.05, 3], [-0.32, 2.165, 0.05, 4], [-0.2, 2.165, 0.05, 5], [0.06, 2.285, 0.046, 6], [0.17, 2.285, 0.046, 7]];

export function cabin(k: Kit) {
  const C = P.cabin, hi = quality.high, n = hi ? 16 : 8;
  // Lining a finger's breadth inside the skin, so that sides, roof and floor hide the metal.
  const inn = (x: number, y: number) => Math.max(0.05, wide(x, y) - 0.035);
  for (const g of [-1, 1]) {
    const wall = (y0: number, y1: number, x0: number, x1: number, f: Fin, nx = n, ny = 4) => k.put(patch((u, v) => { const x = lerp(x0, x1, u), y = lerp(y0, y1, g > 0 ? v : 1 - v); return [x, y, g * inn(x, y)]; }, nx, ny, 0.6), f);
    wall(C.floor, 1.72, C.x0, 1.4, LOW); wall(1.72, 2.05, C.x0, 1.4, LINING);
    for (const [a, b] of [[-2.1, -1.98], [-1.36, -1.26], [-0.34, -0.2], [0.34, 0.42]] as const) wall(2.05, 2.69, a, b, LINING, 1, 4);
    k.put(patch((u, v) => { const x = lerp(C.x0, 0.93, u), s = sect(x), y = lerp(2.68, s.t - 0.05, g > 0 ? v : 1 - v); return [x, y, g * Math.min(inn(x, 2.68), inn(x, y))]; }, n, 4, 0.8), LINING);
    k.soft(0.36, 0.05, 0.05, 0.015, HIDES, M(0.66, 1.98, g * (wide(0.6, 1.98) - 0.06))); k.soft(0.4, 0.05, 0.05, 0.015, HIDES, M(-0.8, 1.98, g * (wide(-0.8, 1.98) - 0.06))); k.rod(V(0.9, 1.92, g * (wide(0.9, 1.92) - 0.05)), V(0.98, 1.92, g * (wide(0.98, 1.92) - 0.05)), 0.009, CHROME);
  }
  k.put(patch((u, v) => { const x = lerp(C.x0, 0.93, u); return [x, sect(x).t - 0.05, lerp(0.52, -0.52, v)]; }, n, 4, 0.8), LINING); k.put(patch((u, v) => [lerp(C.x0, 1.45, u), C.floor, lerp(-0.62, 0.62, v)], n, 4), FLOOR);
  k.put(patch((u, v) => { const y = lerp(C.floor, 2.82, v); return [C.x0 + 0.005, y, lerp(-1, 1, u) * inn(C.x0, y)]; }, 6, 8), LINING); k.put(patch((u, v) => { const y = lerp(C.floor, 2.28, v); return [1.44, y, lerp(1, -1, u) * inn(1.42, Math.min(y, 2.2))]; }, 6, 6), LOW);
  // Net with baggage at the back, a dome lamp, trim crank between the front seats.
  k.soft(0.3, 0.42, 0.5, 0.08, fin(0x3f5a49, 0.9, 0, SEWN), M(-1.93, 1.53, -0.24, 0, 0.1, 0)); k.soft(0.28, 0.3, 0.42, 0.06, fin(0x9a5a2e, 0.8, 0, SEWN), M(-1.93, 1.47, 0.28)); k.cyl(0.05, 0.045, 0.02, fin(0xffe2b0, 0.4, 0, LAMP), M(-0.3, 2.862, 0)); k.put(new THREE.TorusGeometry(0.055, 0.007, 6, 20), CHROME, M(0.2, 2.845, 0.0, Math.PI / 2));
  // Seats: two in front on frames, two rows behind.
  for (const [i, s] of P.seats.entries()) {
    const y = s.y - 0.055, w = 0.46; k.soft(0.46, 0.11, w, 0.045, HIDE, M(s.x + 0.02, y, s.z)); k.soft(0.1, 0.6, w - 0.02, 0.045, HIDE, M(s.x - 0.235, y + 0.33, s.z, 0, 0, 0.14)); k.soft(0.075, 0.16, 0.24, 0.035, HIDES, M(s.x - 0.3, y + 0.71, s.z, 0, 0, 0.1)); k.soft(0.05, 0.55, w - 0.06, 0.02, HIDES, M(s.x - 0.275, y + 0.31, s.z, 0, 0, 0.14));
    for (const e of [-0.17, 0.17]) { k.rod(V(s.x + 0.18, C.floor, s.z + e), V(s.x + 0.15, y - 0.04, s.z + e), 0.013, FRAME); k.rod(V(s.x - 0.2, C.floor, s.z + e), V(s.x - 0.16, y - 0.04, s.z + e), 0.013, FRAME); if (i < 2) k.box(0.7, 0.02, 0.03, FRAME, M(s.x, C.floor + 0.01, s.z + e)); }
    k.both((g) => k.pipe([V(s.x - 0.2, y + 0.06, s.z + g * 0.2), V(s.x - 0.06, y + 0.12, s.z + g * 0.18), V(s.x + 0.06, y + 0.13, s.z + g * 0.06)], 0.012, BELT, 3, 4)); k.soft(0.05, 0.02, 0.05, 0.006, CHROME, M(s.x + 0.06, y + 0.14, s.z));
  }
  panel(k);
  // Pedals, two pairs, and the fuel selector on the floor.
  for (const z of [-0.3, 0.3]) for (const e of [-0.1, 0.1]) { k.soft(0.02, 0.11, 0.08, 0.008, CHROME, M(1.24, 1.44, z + e, 0, 0, -0.35)); k.rod(V(1.26, 1.4, z + e), V(1.3, C.floor, z + e), 0.01, FRAME); } k.cyl(0.05, 0.05, 0.015, RED, M(0.86, C.floor + 0.02, 0)); k.box(0.07, 0.015, 0.015, CHROME, M(0.86, C.floor + 0.035, 0));
}
function panel(k: Kit) {
  const { x, top, bottom } = PANEL_AT, hi = quality.high, half = wide(x, 2.0) - 0.045;
  // A flat board with rounded corners under a hood that keeps the sun off.
  k.put(slab([[0, 0], [0.03, 0], [0.03, top - bottom], [0, top - bottom]], half, 0.008), CRACKLE, M(x + 0.0, bottom, 0)); k.put(patch((u, v) => { const z = lerp(half, -half, v), a = Math.abs(z) / half; return [lerp(x - 0.07, 1.43, u), top + 0.018 + 0.035 * Math.sin(Math.PI * Math.min(1, u * 0.8 + 0.1)) - 0.05 * a ** 6, z * lerp(1, 0.95, u)]; }, 5, 16, 0.8), PANEL); k.pipe([V(x - 0.07, top - 0.03, -half), V(x - 0.075, top + 0.026, -half * 0.8), V(x - 0.078, top + 0.03, 0), V(x - 0.075, top + 0.026, half * 0.8), V(x - 0.07, top - 0.03, half)], 0.011, BLACK);
  for (const [z, y, r, i] of DIALS) { k.put(new THREE.TorusGeometry(r + 0.004, 0.005, 6, hi ? 28 : 16).rotateY(Math.PI / 2), BLACK, M(x - 0.004, y, z)); dial(k, x - 0.006, y, z, r, i); for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) k.cyl(0.004, 0.004, 0.004, CHROME, M(x - 0.002, y + a * (r + 0.001) * 0.78, z + b * (r + 0.001) * 0.78, 0, 0, Math.PI / 2), 6); }
  // Small gauges to starboard, radios in the middle, switches along the bottom, a chart clipped to the right.
  for (const [i, z] of [0.3, 0.38, 0.46].entries()) for (const y of [2.3, 2.21]) { k.cyl(0.031, 0.031, 0.006, BLACK, M(x - 0.002, y, z, 0, 0, Math.PI / 2), 18); k.cyl(0.026, 0.026, 0.002, fin(0x15181a, 0.2), M(x - 0.006, y, z, 0, 0, Math.PI / 2), 18); k.rod(V(x - 0.008, y - 0.008, z), V(x - 0.008, y + 0.016 * Math.cos(i * 1.3 - 1), z + 0.016 * Math.sin(i * 1.3 - 1)), 0.0014, PAPER); }
  for (let i = 0; i < 2; i++) { k.soft(0.02, 0.055, 0.17, 0.005, BLACK, M(x - 0.004, 2.185 - i * 0.065, 0.1)); k.box(0.002, 0.018, 0.075, fin(0xff9a2e, 0.3, 0, LAMP), M(x - 0.0155, 2.187 - i * 0.065, 0.1)); for (const z of [0.035, 0.165]) k.cyl(0.011, 0.011, 0.02, CHROME, M(x - 0.02, 2.185 - i * 0.065, z, 0, 0, Math.PI / 2), 12); }
  for (let i = 0; i < 9; i++) { k.cyl(0.006, 0.006, 0.012, CHROME, M(x - 0.004, 1.945, -0.48 + i * 0.05, 0, 0, Math.PI / 2), 8); k.rod(V(x - 0.008, 1.945, -0.48 + i * 0.05), V(x - 0.024, 1.95 + (i % 3 ? 0.008 : -0.008), -0.48 + i * 0.05), 0.0028, CHROME); } k.box(0.003, 0.17, 0.13, PAPER, M(x - 0.006, 1.99, 0.42, 0, 0, 0)); k.box(0.006, 0.02, 0.06, CHROME, M(x - 0.008, 2.07, 0.42));
  // Compass on the post of the windscreen.
  k.soft(0.04, 0.045, 0.055, 0.015, BLACK, M(1.0, 2.755, 0)); k.cyl(0.018, 0.018, 0.01, fin(0x20262a, 0.1), M(0.977, 2.755, 0, 0, 0, Math.PI / 2), 14); k.rod(V(1.0, 2.77, 0), V(1.0, 2.81, 0), 0.005, BLACK);
  // Quadrant the levers stand in, low in the middle, within reach of the pilot's right hand.
  k.soft(0.09, 0.05, 0.145, 0.014, BLACK, M(QUADRANT.x + 0.02, QUADRANT.y - 0.012, QUADRANT.z));
}
function dial(k: Kit, x: number, y: number, z: number, r: number, i: number) {
  const g = new THREE.CircleGeometry(r, quality.high ? 32 : 18), uv = g.attributes.uv; for (let j = 0; j < uv.count; j++) uv.setXY(j, uv.getX(j) + i * 2, uv.getY(j)); g.userData.metric = true; g.rotateY(-Math.PI / 2); k.put(g, fin(0xffffff, 0.2, 0, DIAL), M(x, y, z));
}
/** A yoke about the point where its column enters the panel; x points at the pilot's chest when negative. */
export function yoke(): THREE.BufferGeometry {
  const k = new Kit(), r = P.yoke.r; k.cyl(0.015, 0.015, 0.3, fin(0x8b9094, 0.55, 0.3), M(0.15, 0, 0, 0, 0, Math.PI / 2)); k.soft(0.045, 0.055, 0.1, 0.014, BLACK, M(-0.005, 0, 0));
  k.both((g) => { k.pipe([V(0, -0.005, g * 0.03), V(0, -0.02, g * r * 0.62), V(0, 0.0, g * r * 0.95), V(-0.012, 0.055, g * r), V(-0.02, 0.105, g * r * 0.93)], 0.0125, BLACK, 5, 8); k.rod(V(-0.004, 0.02, g * r * 0.99), V(-0.021, 0.107, g * r * 0.93), 0.0155, fin(0x1d1f22, 0.85, 0, GRIP)); k.cyl(0.005, 0.005, 0.008, RED, M(-0.034, 0.108, g * r * 0.9, 0, 0, Math.PI / 2), 8); }); return k.build();
}
/** Throttle, propeller and mixture, about the hinge of the quadrant. */
export function levers(): THREE.BufferGeometry[] { return [-0.042, 0, 0.042].map((z, i) => { const k = new Kit(); k.rod(V(0, 0, z), V(-0.012, 0.115, z), 0.005, CHROME); if (i) k.ball(0.017, i === 1 ? fin(0x2757a8, 0.4) : RED, M(-0.012, 0.122, z)); else k.soft(0.026, 0.026, 0.05, 0.01, BLACK, M(-0.012, 0.122, z)); return k.build(); }); }
