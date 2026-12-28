import * as THREE from 'three';
import { GLIDER as G } from '../sim/gliderShape.ts';
import { clamp, lerp } from '../sim/math.ts';
import { quality } from './assets.ts';
import { V } from './boatParts.ts';
import { BODY, sill } from './gliderHull.ts';
import type { Gliding } from './gliderState.ts';
import { Kit, M, SEWN, dark, fin, patch, type P3 } from './motorKit.ts';

/** Inside of the motor glider: white lining, two reclined seats, sticks and levers, and the panel on its foot between the pilot's knees with instruments that work. */
const LINING = fin(0xdfd4c2, 0.7, 0, 0, 0.9), EDGE = fin(0x3a3d40, 0.7), CLOTH = fin(0x8b9196, 0.9, 0, SEWN), PAD = fin(0x6d7479, 0.9, 0, SEWN), BELT = fin(0x233a63, 0.85), BLACK = fin(0x15171a, 0.6), METAL = fin(0xb9bfc3, 0.3, 0.8), BLUE = fin(0x1f57b8, 0.4), YELLOW = fin(0xe8b81c, 0.45), GREEN = fin(0x2f8a45, 0.45), RED = fin(0xb81f1a, 0.45);
const { sect, wide } = BODY;
/** Foot of a stick, behind the panel, and how far it leans, radians. */
export const STICK = [{ x: 1.86, y: 0.4 }, { x: 0.8, y: 0.44 }], stickLean = (s: Gliding) => ({ aft: 0.24 * s.pull + 0.1, side: 0.3 * s.roll });
/** Handle of the airbrakes, forward and closed; it comes back by `pull`. */
export const HANDLE = { x: 1.72, y: 0.8, z: -0.285, pull: 0.17 };
export function cabin(k: Kit) {
  const hi = quality.high, n = hi ? 22 : 11, x0 = G.canopy.x0 + 0.08, x1 = 2.6, inn = (x: number, y: number) => Math.max(0.03, wide(x, y) - 0.026), bot = (x: number) => sect(x).b + 0.045, edge = (x: number) => Math.min(sect(x).t - 0.02, x > G.canopy.x1 - 0.12 ? sect(x).t - 0.02 : sill(x) + 0.002);
  for (const g of [-1, 1]) {
    k.put(patch((u, v) => { const x = lerp(x0, x1, u), y = lerp(bot(x), edge(x), (g > 0 ? v : 1 - v) ** (g > 0 ? 1.5 : 1)); const t = g > 0 ? v : 1 - v, q = lerp(bot(x), edge(x), t ** 1.5); void y; return [x, q, g * inn(x, q) * Math.min(1, 6 * t + 0.02)]; }, n, 8, 0.7), LINING);
    // Rim one leans an arm on.
    k.pipe(Array.from({ length: 12 }, (_, i) => { const x = lerp(0.12, 1.86, i / 11), y = sill(x) - 0.012; return V(x, y, g * (wide(x, y) - 0.03)); }), 0.014, EDGE, 3, 6); for (const x of [0.12, 1.86]) k.ball(0.014, EDGE, M(x, sill(x) - 0.012, g * (wide(x, sill(x) - 0.012) - 0.03)));
  }
  // Wall and shelf behind the back seat, with a bag on it.
  k.put(patch((u, v) => { const x = lerp(-0.36, 0.14, u), y = 1.13 - 0.03 * u; return [x, y, lerp(-1, 1, v) * inn(x, y)]; }, 3, 2), LINING); k.soft(0.2, 0.09, 0.32, 0.035, fin(0x9c5a32, 0.85, 0, SEWN), M(-0.16, 1.185, 0.02));
  for (const [i, s] of G.seats.entries()) {
    // One shell from the knees to the shoulders, a cushion in it, a rest for the head, belts over the shoulders.
    const c = Math.cos(s.back), q = Math.sin(s.back), P: [number, number][] = [[s.x + 0.34, s.y + 0.09], [s.x + 0.16, s.y + 0.03], [s.x - 0.02, s.y - 0.005], [s.x - 0.13, s.y + 0.04], [s.x - 0.13 - 0.3 * q, s.y + 0.04 + 0.3 * c], [s.x - 0.13 - 0.62 * q, s.y + 0.04 + 0.62 * c]], curve = new THREE.CatmullRomCurve3(P.map(([x, y]) => V(x, y, 0)), false, 'centripetal'), W = i ? 0.24 : 0.225;
    const pan = (w: number, lift: number, f: typeof CLOTH, a: number, b: number) => k.put(patch((u, v) => { const t = lerp(a, b, u), p = curve.getPoint(t), d = curve.getTangent(t), z = lerp(w, -w, v), e = (Math.abs(z) / w) ** 4; return [p.x + d.y * (lift + 0.035 * e), p.y - d.x * (lift + 0.035 * e), z] as P3; }, hi ? 20 : 10, 10, 0.8), f); pan(W, 0, LINING, 0, 1); pan(W - 0.03, 0.022, CLOTH, 0.02, 0.98);
    const h = curve.getPoint(1); k.soft(0.045, 0.13, 0.2, 0.02, PAD, M(h.x - 0.02 - 0.09 * q, h.y + 0.1, 0, 0, 0, s.back)); k.both((g) => k.pipe([V(h.x + 0.03, h.y - 0.02, g * 0.07), V(s.x - 0.06 - 0.3 * q, s.y + 0.1 + 0.3 * c, g * 0.09), V(s.x + 0.02, s.y + 0.09, g * 0.05)], 0.011, BELT, 4, 4)); k.rod(V(h.x + 0.01, h.y, 0), V(h.x - 0.05, h.y + 0.1, 0), 0.01, METAL);
    // Stick boot, levers along the port side: airbrakes blue, trim green, wheel black, release yellow.
    const S = STICK[i]; k.cyl(0.055, 0.025, 0.07, BLACK, M(S.x, S.y + 0.02, 0)); const z = -(inn(s.x + 0.1, 0.8) - 0.012); if (i) { k.rod(V(s.x + 0.02, 0.8, z), V(s.x + 0.3, 0.8, z), 0.008, METAL); k.soft(0.03, 0.06, 0.03, 0.01, BLUE, M(s.x + 0.12, 0.8, z + 0.03)); }
    else { k.rod(V(1.45, 0.785, z), V(1.95, 0.77, z + 0.02), 0.007, METAL); k.box(0.12, 0.012, 0.02, BLACK, M(1.72, 0.66, z + 0.005)); k.ball(0.014, GREEN, M(1.7, 0.672, z + 0.022)); k.rod(V(1.5, 0.6, -z), V(1.72, 0.6, -z - 0.01), 0.008, METAL); k.soft(0.05, 0.03, 0.03, 0.01, BLACK, M(1.6, 0.6, -z - 0.03)); }
  }
  // Foot of the panel, hood over it, and a small board for the one behind.
  { const p = PANEL, w = p.w / 2, at = (a: number, b: number, o: number): P3 => [p.x + b * Math.sin(p.tilt) - o * Math.cos(p.tilt), p.y + b * Math.cos(p.tilt) + o * Math.sin(p.tilt), a]; k.put(patch((u, v) => { const e = u * Math.PI * 2, s = (q: number) => Math.sign(q) * Math.abs(q) ** 0.35, a = w * 1.03 * s(Math.cos(e)), b = (p.h / 2 + 0.006) * s(Math.sin(e)); const q = at(a, b, -0.004 - 0.11 * v); return v > 0.5 ? [q[0], lerp(q[1], p.y, 0.25), a * 0.72] : q; }, 32, 2, 0.7), BLACK);
    k.put(patch((u, v) => { const a = lerp(-1, 1, v), b = p.h / 2 + 0.014 - 0.03 * a ** 6; const q = at(a * w * 1.06, b, lerp(0.045, -0.13, u) - 0.02 * a * a), t = Math.min(q[1], sect(q[0]).t - 0.035); return [q[0], t, Math.sign(a) * Math.min(Math.abs(q[2]), inn(q[0], t) - 0.012)]; }, 3, 14, 0.8), fin(0x202326, 0.95)); k.put(patch((u, v) => { const e = u * Math.PI * 2, t = v; return [lerp(1.98, 2.02, t) + 0.045 * Math.cos(e), lerp(0.4, p.y - 0.06, t), lerp(0.045, 0.08, t) * Math.sin(e)]; }, 14, 1, 0.8), LINING); }
  k.both((g) => { k.box(0.02, 0.1, 0.07, METAL, M(2.5, 0.62, g * 0.085, 0, 0, -0.4)); k.rod(V(2.52, 0.56, g * 0.085), V(2.5, 0.48, g * 0.085), 0.008, METAL); }); k.ball(0.022, YELLOW, M(1.93, 0.66, -0.13)); k.rod(V(1.93, 0.66, -0.13), V(2.0, 0.68, -0.1), 0.003, METAL); for (const g of [-1, 1]) k.ball(0.013, RED, M(1.62, 0.975, g * (wide(1.62, 0.975) - 0.035)));
  k.soft(0.05, 0.13, 0.24, 0.02, BLACK, M(0.99, 0.94, 0, 0, 0, -0.3)); for (const z of [-0.07, 0, 0.07]) k.cyl(0.028, 0.028, 0.006, fin(0x22272a, 0.15), M(0.963, 0.95, z, 0, 0, Math.PI / 2 - 0.3), 16);
}
export function stick(): THREE.BufferGeometry { const k = new Kit(); k.pipe([V(0, 0, 0), V(0.012, 0.14, 0), V(-0.004, 0.25, 0)], 0.0085, METAL, 4, 8); k.rod(V(-0.003, 0.2, 0), V(-0.016, 0.325, 0), 0.0165, BLACK, 0.0185, 12); k.ball(0.0185, BLACK, M(-0.016, 0.325, 0)); k.cyl(0.006, 0.006, 0.008, RED, M(-0.026, 0.335, 0, 0, 0, 0.8), 8); return k.build(); }
export function handle(): THREE.BufferGeometry { const k = new Kit(); k.rod(V(0, 0, 0), V(0, 0, 0.035), 0.007, METAL); k.soft(0.03, 0.085, 0.026, 0.011, BLUE, M(0, 0, 0.04)); return k.build(); }
/** Red wool on the canopy, about the tape that holds it. */
export function yarn(): THREE.BufferGeometry { const k = new Kit(); k.pipe([V(0, 0, 0), V(-0.04, 0.004, 0.001), V(-0.08, 0.002, -0.001), V(-0.125, 0.005, 0)], 0.0014, fin(0xd8241c, 0.9), 4, 5); return k.build(); }
export function tape(): THREE.BufferGeometry { const k = new Kit(); k.soft(0.014, 0.002, 0.01, 0.0008, fin(0xf0ede0, 0.8), M(0, 0.001, 0)); return k.build(); }

// ------------------------------------------------------------ panel
/** Middle of the board, its lean towards the pilot, width and height. */
export const PANEL = { x: 1.93, y: 0.862, tilt: 0.36, w: 0.4, h: 0.27 };
const DIALS = { speed: [-0.129, 0.056, 0.0575], vario: [0, 0.056, 0.0575], height: [0.129, 0.056, 0.0575], compass: [-0.141, -0.076, 0.046], motor: [0.141, -0.076, 0.046] } as const, GLASS = { x: 0, y: -0.076, w: 0.165, h: 0.098 };
const TAU = Math.PI * 2, KN = 160, degrees = { speed: (kn: number) => (clamp(kn, 0, KN) / KN) * TAU * 0.94, vario: (v: number) => -Math.PI / 2 + (clamp(v, -5.4, 5.4) / 5) * 2.45, motor: (r: number) => -2.3 + (clamp(r, 0, 3000) / 3000) * 4.6 };
let face: THREE.CanvasTexture | null = null, rose: THREE.CanvasTexture | null = null;
export function drawn(w: number, h: number, f: (c: CanvasRenderingContext2D) => void) { const e = document.createElement('canvas'); e.width = w; e.height = h; f(e.getContext('2d')!); const t = new THREE.CanvasTexture(e); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = quality.aniso; return t; }
/** The board with everything on it that does not move. */
function board() {
  const S = quality.high ? 3600 : 2560, W = PANEL.w, H = PANEL.h; return drawn(W * S, H * S, (c) => {
    c.scale(S, S); c.translate(W / 2, H / 2); c.fillStyle = '#2b2e31'; c.fillRect(-W / 2, -H / 2, W, H); c.textAlign = 'center'; c.textBaseline = 'middle';
    const type = (s: string, x: number, y: number, h: number, col = '#eef0ea', bold = 600) => { c.save(); c.translate(x, y); c.scale(0.001, 0.001); c.font = `${bold} ${h * 1000}px "Helvetica Neue", Arial, sans-serif`; c.fillStyle = col; c.fillText(s, 0, 0); c.restore(); };
    const round = (q: readonly [number, number, number], draw: (r: number) => void) => { const [x, y, r] = q; c.save(); c.translate(x, -y); c.fillStyle = '#0a0b0c'; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill(); c.lineWidth = 0.003; c.strokeStyle = '#4a4f53'; c.stroke(); for (const a of [0.785, 2.356, 3.927, 5.498]) { c.fillStyle = '#8d9398'; c.beginPath(); c.arc(r * 1.13 * Math.cos(a), r * 1.13 * Math.sin(a), 0.0028, 0, TAU); c.fill(); } draw(r); c.restore(); };
    const tick = (a: number, r0: number, r1: number, w: number, col = '#eef0ea') => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(r0 * Math.sin(a), -r0 * Math.cos(a)); c.lineTo(r1 * Math.sin(a), -r1 * Math.cos(a)); c.stroke(); }, arc = (a: number, b: number, r: number, w: number, col: string) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.arc(0, 0, r, a - Math.PI / 2, b - Math.PI / 2); c.stroke(); };
    round(DIALS.speed, (r) => { const a = degrees.speed; arc(a(42), a(97), r * 0.94, r * 0.07, '#2f9a46'); arc(a(97), a(145), r * 0.94, r * 0.07, '#e2b41c'); for (let v = 20; v <= KN; v += 5) tick(a(v), r * (v % 10 ? 0.82 : 0.76), r * 0.9, v % 10 ? 0.0009 : 0.0016); tick(a(145), r * 0.72, r * 0.98, 0.0028, '#e0301e'); for (let v = 20; v <= KN; v += 20) type(String(v), r * 0.57 * Math.sin(a(v)), -r * 0.57 * Math.cos(a(v)), 0.0135); const t = a(54); c.save(); c.rotate(t); c.fillStyle = '#f2cd2e'; c.beginPath(); c.moveTo(0, -r * 0.9); c.lineTo(-0.003, -r * 1.0); c.lineTo(0.003, -r * 1.0); c.fill(); c.restore(); type('kn', 0, r * 0.32, 0.009, '#b9beba', 500); });
    round(DIALS.vario, (r) => { const a = degrees.vario; for (let v = -50; v <= 50; v += 5) tick(a(v / 10), r * (v % 10 ? 0.82 : 0.74), r * 0.92, v % 10 ? 0.0009 : 0.0017); for (let v = -5; v <= 5; v++) if (v % 2 === 0 || Math.abs(v) === 5) type(String(Math.abs(v)), r * 0.56 * Math.sin(a(v)), -r * 0.56 * Math.cos(a(v)), 0.0145); type('+', -r * 0.32, -r * 0.3, 0.016, '#7fd08c'); type('−', -r * 0.32, r * 0.28, 0.016, '#e58a72'); type('m/s', r * 0.34, r * 0.0 + 0.0, 0.0085, '#b9beba', 500); });
    round(DIALS.height, (r) => { for (let i = 0; i < 50; i++) tick((i / 50) * TAU, r * (i % 5 ? 0.84 : 0.77), r * 0.92, i % 5 ? 0.0008 : 0.0017); for (let i = 0; i < 10; i++) type(String(i), r * 0.6 * Math.sin((i / 10) * TAU), -r * 0.6 * Math.cos((i / 10) * TAU), 0.0145); type('100 m', 0, r * 0.3, 0.008, '#b9beba', 500); });
    round(DIALS.compass, () => {}); round(DIALS.motor, (r) => { const a = degrees.motor; arc(a(1500), a(2600), r * 0.92, r * 0.08, '#2f9a46'); tick(a(2750), r * 0.7, r * 0.97, 0.0025, '#e0301e'); for (let v = 0; v <= 3000; v += 500) { tick(a(v), r * 0.74, r * 0.88, 0.0014); if (v % 1000 === 0) type(String(v / 1000), r * 0.52 * Math.sin(a(v)), -r * 0.52 * Math.cos(a(v)), 0.012); } type('1000/min', 0, r * 0.56, 0.0066, '#b9beba', 500); });
    c.fillStyle = '#121416'; const g = GLASS; c.beginPath(); c.roundRect(g.x - g.w / 2 - 0.007, -g.y - g.h / 2 - 0.007, g.w + 0.014, g.h + 0.014, 0.008); c.fill(); for (let i = 0; i < 4; i++) { c.fillStyle = '#3f454a'; c.beginPath(); c.roundRect(-0.056 + i * 0.032, -g.y + g.h / 2 + 0.0015, 0.016, 0.0035, 0.0015); c.fill(); }
  });
}
function card() { return drawn(256, 256, (c) => { c.translate(128, 128); c.fillStyle = '#0c0d0e'; c.beginPath(); c.arc(0, 0, 128, 0, TAU); c.fill(); c.textAlign = 'center'; c.textBaseline = 'middle'; for (let d = 0; d < 360; d += 10) { c.save(); c.rotate((d * Math.PI) / 180); c.fillStyle = '#eef0ea'; c.fillRect(-1.6, -124, d % 30 ? 2 : 4, d % 30 ? 12 : 20); if (d % 30 === 0) { c.font = `600 ${d % 90 ? 27 : 36}px "Helvetica Neue", Arial, sans-serif`; if (d === 0) c.fillStyle = '#ff7a50'; c.fillText(d % 90 ? String(d / 10) : 'NESW'[d / 90], 0, -84); } c.restore(); } }); }
export const hand = (l: number, w: number, tail: number) => { const s = new THREE.Shape(); s.moveTo(-w * 0.5, -tail); s.lineTo(w * 0.5, -tail); s.lineTo(w * 0.5, l * 0.72); s.lineTo(0, l); s.lineTo(-w * 0.5, l * 0.72); return new THREE.ShapeGeometry(s); };

/** The working board. Local axes: x to the right, y up the board, z towards the pilot. */
export class Board {
  readonly root = new THREE.Group(); private readonly own: { dispose(): void }[] = []; private readonly hands: Record<'speed' | 'vario' | 'mean' | 'low' | 'high' | 'motor' | 'rose', THREE.Mesh>; private readonly glow: THREE.MeshStandardMaterial[] = [];
  private readonly glass: THREE.CanvasTexture; private readonly pen: CanvasRenderingContext2D; private mean = 0; private wait = 0; private glide = 0;
  constructor() {
    const p = PANEL, mine = <T extends { dispose(): void }>(o: T) => { this.own.push(o); return o; }; this.root.matrixAutoUpdate = false; this.root.matrix.makeBasis(V(0, 0, 1), V(Math.sin(p.tilt), Math.cos(p.tilt), 0), V(-Math.cos(p.tilt), Math.sin(p.tilt), 0)).setPosition(p.x, p.y, 0);
    const lit = (map: THREE.Texture | null, c = 0xffffff) => { const m = mine(new THREE.MeshStandardMaterial({ map, color: c, roughness: 0.55, emissive: map ? 0xffffff : c, emissiveMap: map })); this.glow.push(m); return m; }, add = (g: THREE.BufferGeometry, m: THREE.Material, z: number, x = 0, y = 0) => { const e = new THREE.Mesh(mine(g), m); e.position.set(x, y, z); e.userData.shared = true; e.receiveShadow = true; this.root.add(e); return e; };
    add(new THREE.PlaneGeometry(p.w, p.h), lit(face ??= board()), 0); const white = lit(null, 0xf2f3ee), red = lit(null, 0xe8492e), at = (d: readonly [number, number, number], l: number, w: number, z: number, m = white) => add(hand(d[2] * l, w, d[2] * 0.18), m, z, d[0], d[1]), D = DIALS;
    const R = add(new THREE.CircleGeometry(D.compass[2] * 0.93, 36), lit(rose ??= card()), 0.0012, D.compass[0], D.compass[1]); add(hand(D.compass[2] * 0.34, 0.006, 0), red, 0.002, D.compass[0], D.compass[1] + D.compass[2] * 0.99).rotation.z = Math.PI;
    this.hands = { speed: at(D.speed, 0.78, 0.0036, 0.002), mean: at(D.vario, 0.7, 0.0044, 0.0014, red), vario: at(D.vario, 0.8, 0.0036, 0.002), low: at(D.height, 0.46, 0.0062, 0.0014), high: at(D.height, 0.8, 0.0036, 0.002), motor: at(D.motor, 0.76, 0.0034, 0.002), rose: R };
    for (const d of [D.speed, D.vario, D.height, D.motor]) add(new THREE.CircleGeometry(d[2] * 0.1, 14), lit(null, 0x2a2d30), 0.0025, d[0], d[1]);
    const e = document.createElement('canvas'); e.width = 336; e.height = 200; this.pen = e.getContext('2d')!; this.glass = mine(new THREE.CanvasTexture(e)); this.glass.colorSpace = THREE.SRGBColorSpace; this.glass.generateMipmaps = false; this.glass.minFilter = THREE.LinearFilter; const s = mine(new THREE.MeshBasicMaterial({ map: this.glass })); this.screen = s; add(new THREE.PlaneGeometry(GLASS.w, GLASS.h), s, 0.0008, GLASS.x, GLASS.y); this.write({ height: 0, climb: 0 }, 0);
  }
  private readonly screen: THREE.MeshBasicMaterial;
  /** `sea` is the height above the sea, `heading` in radians, `glow` the exposure. */
  update(s: Gliding, sea: number, heading: number, dt: number, glow: number) {
    const H = this.hands; this.mean += (s.climb - this.mean) * (1 - Math.exp(-dt / 12)); H.speed.rotation.z = -degrees.speed(s.speed * 1.944); H.vario.rotation.z = -degrees.vario(s.climb); H.mean.rotation.z = -degrees.vario(this.mean); H.high.rotation.z = -(sea / 1000) * TAU; H.low.rotation.z = -(sea / 10000) * TAU; H.motor.rotation.z = -degrees.motor(s.rpm); H.rose.rotation.z = heading;
    const n = dark(); for (const m of this.glow) m.emissiveIntensity = lerp(0.12, 0.3 * glow, n); this.screen.color.setScalar(lerp(0.8, 0.45 * glow, n));
    if ((this.wait -= dt) > 0) return; this.wait = 0.3; const g = s.climb < -0.05 && s.speed > 12 ? s.speed / -s.climb : 99; this.glide += (Math.min(99, g) - this.glide) * 0.25; this.write({ height: s.height, climb: this.mean }, sea, s.air);
  }
  /** Flight computer: mean climb, height above the sea and above the ground, glide ratio. Figures and signs only, so that nobody has to translate them. */
  private write(s: { height: number; climb: number }, sea: number, air = false) {
    const c = this.pen, row = (y: number, sign: string, a: string, unit: string, col: string, h = 40) => { c.font = '600 24px "Helvetica Neue", Arial, sans-serif'; c.fillStyle = '#7f9aa8'; c.textAlign = 'left'; c.fillText(sign, 14, y); c.fillText(unit, 262, y); c.font = `600 ${h}px "Helvetica Neue", Arial, sans-serif`; c.fillStyle = col; c.textAlign = 'right'; c.fillText(a, 250, y); };
    c.fillStyle = '#04121b'; c.fillRect(0, 0, 336, 200); const u = s.climb; row(50, 'Ø', `${u >= 0.05 ? '+' : u <= -0.05 ? '−' : ''}${Math.abs(u).toFixed(1)}`, 'm/s', u >= 0 ? '#6fe08a' : '#ffa07a', 52); row(98, 'NN', String(Math.round(sea / 10) * 10), 'm', '#e8f2f6'); row(142, '⏚', String(Math.round(s.height / 10) * 10), 'm', '#e8f2f6'); row(186, '1:', air && this.glide < 98 ? String(Math.round(this.glide)) : '--', '', '#ffd86b'); this.glass.needsUpdate = true;
  }
  dispose() { for (const o of this.own) o.dispose(); }
}
