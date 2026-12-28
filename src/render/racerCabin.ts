import * as THREE from 'three';
import { TAU, clamp, lerp } from '../sim/math.ts';
import { RACER as P } from '../sim/racerShape.ts';
import { quality } from './assets.ts';
import { V } from './boatParts.ts';
import { drawn, hand } from './gliderCabin.ts';
import { Kit, M, SEWN, dark, fin, patch, type P3 } from './motorKit.ts';
import { BODY, rim } from './racerHull.ts';
import type { Racing } from './racerState.ts';

/** The hole the pilot sits in: a bucket of sheet metal, a stick, a lever, and round dials with white figures on black that all work. */
const LINING = fin(0x5f6a5c, 0.75, 0, 0, 0.75), TUBE = fin(0x8b9396, 0.4, 0.6, 0, 0.8), PAN = fin(0xa2a8aa, 0.45, 0.6, 0, 0.8), HIDE = fin(0x5b3421, 0.65, 0, SEWN, 0.9), BELT = fin(0xb9a883, 0.9), BLACK = fin(0x121314, 0.5), STEEL = fin(0xc3c8cb, 0.25, 0.9), KNOB = fin(0x8d1512, 0.35);
const C = P.cockpit, { sect, wide } = BODY;
/** Foot of the throttle, on the port wall, and how far it leans. */
export const LEVER = { x: -1.0, y: 1.52, z: -0.27 }, leverAt = (m: number) => lerp(-0.6, 0.55, clamp(m, 0, 1)), stickLean = (s: Racing) => ({ aft: 0.22 * s.pull + 0.03, side: 0.24 * s.roll });
export function cabin(k: Kit) {
  const x0 = C.x0 + 0.01, x1 = -0.3, inn = (x: number, y: number) => Math.max(0.04, wide(x, y) - 0.022), low = (x: number) => sect(x).b + 0.05, up = (x: number) => (x < C.x1 ? rim(x) - 0.004 : Math.min(1.93, sect(x).t - 0.05));
  for (const g of [-1, 1]) { k.put(patch((u, v) => { const x = lerp(x0, x1, u), t = g > 0 ? v : 1 - v, y = lerp(low(x), up(x), t ** 1.4); return [x, y, g * inn(x, y) * Math.min(1, 5 * t + 0.02)]; }, 14, 8, 0.8), LINING);
    for (const x of [-1.62, -1.28, -0.94]) k.pipe(Array.from({ length: 7 }, (_, i) => { const y = lerp(low(x) + 0.05, up(x) - 0.03, i / 6); return V(x, y, g * (inn(x, y) - 0.012)); }), 0.011, TUBE, 3, 6); k.rod(V(x0 + 0.05, 1.62, g * (inn(-1.6, 1.62) - 0.014)), V(-0.4, 1.6, g * (inn(-0.5, 1.6) - 0.014)), 0.011, TUBE); }
  for (const x of [x0, x1]) k.put(patch((u, v) => { const y = lerp(low(x), up(x), v); return [x, y, lerp(-1, 1, u) * inn(x, y)]; }, 4, 8, 0.8), LINING); k.box(0.95, 0.012, 0.3, TUBE, M(-0.95, low(-1) + 0.05, 0));
  // Seat, cushion, belts.
  const s = P.seats[0], prof: [number, number][] = [[s.x + 0.3, s.y + 0.06], [s.x + 0.15, s.y + 0.005], [s.x - 0.1, s.y - 0.005], [s.x - 0.19, s.y + 0.07], [s.x - 0.235, s.y + 0.32], [s.x - 0.27, s.y + 0.6]], curve = new THREE.CatmullRomCurve3(prof.map(([x, y]) => V(x, y, 0)), false, 'centripetal'), pan = (w: number, lift: number, a: number, b: number, f: typeof PAN) => k.put(patch((u, v): P3 => { const t = lerp(a, b, u), p = curve.getPoint(t), d = curve.getTangent(t), z = lerp(w, -w, v), e = (Math.abs(z) / w) ** 4 * 0.05 + lift; return [p.x + d.y * e, p.y - d.x * e, z]; }, 14, 8, 0.8), f); pan(0.215, 0, 0, 1, PAN); pan(0.185, 0.03, 0.02, 0.9, HIDE);
  k.both((g) => { const p = curve.getPoint(0.97); k.pipe([V(p.x + 0.03, p.y, g * 0.08), V(s.x - 0.12, s.y + 0.4, g * 0.1), V(s.x + 0.02, s.y + 0.1, g * 0.06)], 0.012, BELT, 4, 4); });
  // Rudder bar, box of the throttle, taps and a hand pump on the starboard side, pipes ahead.
  k.rod(V(-0.5, 1.16, -0.2), V(-0.5, 1.16, 0.2), 0.016, TUBE); k.box(0.17, 0.09, 0.03, BLACK, M(LEVER.x, LEVER.y, LEVER.z - 0.018)); for (const [x, y, f] of [[-0.98, 1.6, KNOB], [-1.08, 1.6, STEEL], [-1.18, 1.6, STEEL]] as const) { const z = inn(x, y) - 0.02; k.cyl(0.02, 0.02, 0.012, f, M(x, y, z, Math.PI / 2), 12); k.box(0.05, 0.01, 0.012, f, M(x, y, z - 0.012, 0, 0, 0.5)); }
  k.rod(V(-1.3, 1.45, 0.27), V(-1.12, 1.52, 0.27), 0.009, STEEL); k.ball(0.018, BLACK, M(-1.12, 1.52, 0.27)); for (const z of [-0.12, -0.04, 0.05, 0.13]) k.pipe([V(P.panel.x + 0.02, 1.7, z), V(-0.72, 1.66, z * 1.1), V(-0.6, 1.3, z * 1.3), V(-0.34, 1.2, z)], 0.006, fin(0xb07a3c, 0.4, 0.7, 0, 0.7), 3, 5);
}
export function stick(): THREE.BufferGeometry { const k = new Kit(); k.pipe([V(0, 0, 0), V(0.01, 0.15, 0), V(-0.01, 0.27, 0)], 0.011, STEEL, 4, 8); k.put(new THREE.TorusGeometry(0.052, 0.0105, 8, 20).scale(0.8, 1.15, 1), fin(0x1a1614, 0.6), M(-0.012, 0.325, 0, 0, Math.PI / 2, 0)); return k.build(); }
export function lever(): THREE.BufferGeometry { const k = new Kit(); k.rod(V(0, 0, 0), V(0, 0.135, 0), 0.007, STEEL); k.ball(0.021, KNOB, M(0, 0.15, 0.004)); return k.build(); }

// ------------------------------------------------------------ dials
export const DASH = { x: P.panel.x, y: 1.785, tilt: 0.2, w: 0.62, h: 0.33 };
const D = { speed: [-0.092, 0.052, 0.072], revs: [0.092, 0.052, 0.072], height: [-0.218, 0.018, 0.045], heat: [0.218, 0.018, 0.045], compass: [0, -0.088, 0.05], climb: [-0.125, -0.092, 0.038], slope: [0.125, -0.092, 0.038] } as const;
const deg = { speed: (k: number) => -2.6 + (clamp(k, 0, 800) / 800) * 5.2, revs: (r: number) => -2.4 + (clamp(r, 0, 4000) / 4000) * 4.8, heat: (c: number) => -2.2 + (clamp(c, 20, 120) - 20) / 100 * 4.4, climb: (v: number) => -Math.PI / 2 + clamp(v / 50, -1, 1) * 2.4 };
let face: THREE.CanvasTexture | null = null, rose: THREE.CanvasTexture | null = null;
function plate() {
  const S = quality.high ? 2400 : 1700, W = DASH.w, H = DASH.h, INK = '#efe7cf'; return drawn(W * S, H * S, (c) => {
    c.scale(S, S); c.translate(W / 2, H / 2); c.fillStyle = '#24272a'; c.fillRect(-W / 2, -H / 2, W, H); c.textAlign = 'center'; c.textBaseline = 'middle';
    const type = (s: string, x: number, y: number, h: number, col = INK) => { c.save(); c.translate(x, y); c.scale(0.001, 0.001); c.font = `600 ${h * 1000}px Futura, "Avenir Next", "Century Gothic", sans-serif`; c.fillStyle = col; c.fillText(s, 0, 0); c.restore(); }, tick = (a: number, r0: number, r1: number, w: number, col = INK) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(r0 * Math.sin(a), -r0 * Math.cos(a)); c.lineTo(r1 * Math.sin(a), -r1 * Math.cos(a)); c.stroke(); }, arc = (a: number, b: number, r: number, w: number, col: string) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.arc(0, 0, r, a - Math.PI / 2, b - Math.PI / 2); c.stroke(); };
    // Brass rings, four screws, a black face.
    const round = (q: readonly [number, number, number], draw: (r: number) => void) => { const [x, y, r] = q; c.save(); c.translate(x, -y); c.fillStyle = '#8d6f3c'; c.beginPath(); c.arc(0, 0, r * 1.1, 0, TAU); c.fill(); c.lineWidth = 0.0012; c.strokeStyle = '#d2b06a'; c.beginPath(); c.arc(0, 0, r * 1.06, 0, TAU); c.stroke(); c.fillStyle = '#0b0b0a'; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill(); for (const a of [0.785, 2.356, 3.927, 5.498]) { c.fillStyle = '#c9c4b4'; c.beginPath(); c.arc(r * 1.19 * Math.cos(a), r * 1.19 * Math.sin(a), 0.0032, 0, TAU); c.fill(); } draw(r); c.restore(); };
    round(D.speed, (r) => { for (let v = 0; v <= 800; v += 20) tick(deg.speed(v), r * (v % 100 ? 0.86 : 0.78), r * 0.95, v % 100 ? 0.0009 : 0.002); for (let v = 100; v <= 800; v += 100) type(String(v), r * 0.61 * Math.sin(deg.speed(v)), -r * 0.61 * Math.cos(deg.speed(v)), 0.0145); tick(deg.speed(709), r * 0.8, r * 0.98, 0.003, '#d8342a'); type('km/h', 0, r * 0.42, 0.01); });
    round(D.revs, (r) => { for (let v = 0; v <= 4000; v += 100) tick(deg.revs(v), r * (v % 500 ? 0.86 : 0.78), r * 0.95, v % 500 ? 0.0009 : 0.002); for (let v = 0; v <= 4000; v += 500) type(String(v / 100), r * 0.61 * Math.sin(deg.revs(v)), -r * 0.61 * Math.cos(deg.revs(v)), 0.0145); tick(deg.revs(3300), r * 0.8, r * 0.98, 0.003, '#d8342a'); type('×100', 0, r * 0.42, 0.01); });
    round(D.height, (r) => { for (let i = 0; i < 50; i++) tick((i / 50) * TAU, r * (i % 5 ? 0.86 : 0.78), r * 0.94, i % 5 ? 0.0007 : 0.0015); for (let i = 0; i < 10; i++) type(String(i), r * 0.6 * Math.sin((i / 10) * TAU), -r * 0.6 * Math.cos((i / 10) * TAU), 0.0115); type('100 m', 0, r * 0.28, 0.0066); });
    round(D.heat, (r) => { arc(deg.heat(97), deg.heat(120), r * 0.9, r * 0.09, '#b3261d'); arc(deg.heat(60), deg.heat(97), r * 0.9, r * 0.05, '#4d8a4a'); for (let v = 20; v <= 120; v += 5) tick(deg.heat(v), r * (v % 20 ? 0.84 : 0.76), r * 0.94, v % 20 ? 0.0007 : 0.0016); for (let v = 20; v <= 120; v += 20) type(String(v), r * 0.55 * Math.sin(deg.heat(v)), -r * 0.55 * Math.cos(deg.heat(v)), 0.0098); type('°C', 0, r * 0.52, 0.0085); });
    round(D.compass, () => {}); round(D.climb, (r) => { for (let v = -50; v <= 50; v += 10) { tick(deg.climb(v), r * 0.76, r * 0.93, 0.0012); if (v % 20 === 10 || v % 20 === -10 || !v) type(String(Math.abs(v)), r * 0.53 * Math.sin(deg.climb(v)), -r * 0.53 * Math.cos(deg.climb(v)), 0.0085); } type('m/s', r * 0.36, 0, 0.0065); });
    round(D.slope, (r) => { for (const a of [-60, -30, 0, 30, 60]) tick(a * TAU / 360, r * 0.8, r * 0.95, 0.0012); arc(TAU / 2 - 0.62, TAU / 2 + 0.62, r * 0.62, r * 0.26, '#cfc6a8'); for (const a of [-0.17, 0.17]) tick(TAU / 2 + a, r * 0.48, r * 0.77, 0.0009, '#0b0b0a'); });
  });
}
function card() { return drawn(256, 256, (c) => { c.translate(128, 128); c.fillStyle = '#0b0b0a'; c.beginPath(); c.arc(0, 0, 128, 0, TAU); c.fill(); c.textAlign = 'center'; c.textBaseline = 'middle'; for (let d = 0; d < 360; d += 10) { c.save(); c.rotate((d * Math.PI) / 180); c.fillStyle = '#efe7cf'; c.fillRect(-1.5, -124, d % 30 ? 2 : 4, d % 30 ? 12 : 20); if (d % 30 === 0) { c.font = `600 ${d % 90 ? 26 : 38}px Futura, "Avenir Next", sans-serif`; c.fillText(d % 90 ? String(d / 10) : 'NESW'[d / 90], 0, -84); } c.restore(); } }); }

/** The working board. Local axes: x to the right, y up the board, z towards the pilot. */
export class Dash {
  readonly root = new THREE.Group(); private readonly own: { dispose(): void }[] = []; private readonly glow: THREE.MeshStandardMaterial[] = []; private readonly hands: Record<'speed' | 'revs' | 'low' | 'high' | 'heat' | 'rose' | 'climb' | 'bank', THREE.Mesh>; private readonly ball: THREE.Mesh; private slip = 0;
  constructor() {
    const p = DASH, mine = <T extends { dispose(): void }>(o: T) => { this.own.push(o); return o; }; this.root.matrixAutoUpdate = false; this.root.matrix.makeBasis(V(0, 0, 1), V(Math.sin(p.tilt), Math.cos(p.tilt), 0), V(-Math.cos(p.tilt), Math.sin(p.tilt), 0)).setPosition(p.x, p.y, 0);
    const lit = (map: THREE.Texture | null, c = 0xffffff) => { const m = mine(new THREE.MeshStandardMaterial({ map, color: c, roughness: 0.5, emissive: map ? 0xffffff : c, emissiveMap: map })); this.glow.push(m); return m; }, add = (g: THREE.BufferGeometry, m: THREE.Material, z: number, x = 0, y = 0) => { const e = new THREE.Mesh(mine(g), m); e.position.set(x, y, z); e.userData.shared = true; e.receiveShadow = true; this.root.add(e); return e; };
    // The board follows the body: narrower at the top.
    const q = new THREE.Shape(), w = p.w / 2, h = p.h / 2; q.moveTo(-w, -h); q.lineTo(w, -h); q.lineTo(w, 0.03); q.quadraticCurveTo(w - 0.01, h, w - 0.17, h); q.lineTo(0.17 - w, h); q.quadraticCurveTo(0.01 - w, h, -w, 0.03); const g = new THREE.ShapeGeometry(q, 10), P0 = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, P0.getX(i) / p.w + 0.5, P0.getY(i) / p.h + 0.5); add(g, lit(face ??= plate()), 0);
    const cream = lit(null, 0xefe7cf), at = (d: readonly [number, number, number], l: number, wide: number, z: number) => add(hand(d[2] * l, wide, d[2] * 0.18), cream, z, d[0], d[1]), R = add(new THREE.CircleGeometry(D.compass[2] * 0.93, 32), lit(rose ??= card()), 0.0012, D.compass[0], D.compass[1]); add(hand(D.compass[2] * 0.34, 0.006, 0), lit(null, 0xd8342a), 0.002, D.compass[0], D.compass[1] + D.compass[2] * 0.99).rotation.z = Math.PI;
    this.hands = { speed: at(D.speed, 0.84, 0.0044, 0.002), revs: at(D.revs, 0.84, 0.0044, 0.002), low: at(D.height, 0.46, 0.0058, 0.0014), high: at(D.height, 0.82, 0.0034, 0.002), heat: at(D.heat, 0.8, 0.0036, 0.002), climb: at(D.climb, 0.76, 0.003, 0.002), bank: at(D.slope, 0.72, 0.003, 0.002), rose: R }; for (const d of [D.speed, D.revs, D.height, D.heat, D.climb]) add(new THREE.CircleGeometry(d[2] * 0.09, 12), lit(null, 0x2a2622), 0.0025, d[0], d[1]);
    this.ball = add(new THREE.CircleGeometry(0.0042, 12), lit(null, 0x161412), 0.002, D.slope[0], D.slope[1]);
  }
  update(s: Racing, sea: number, heading: number, slip: number, dt: number, glow: number) {
    const H = this.hands; H.speed.rotation.z = -deg.speed(s.speed * 3.6); H.revs.rotation.z = -deg.revs(s.rpm); H.high.rotation.z = -(sea / 1000) * TAU; H.low.rotation.z = -(sea / 10000) * TAU; H.heat.rotation.z = -deg.heat(s.heat); H.climb.rotation.z = -deg.climb(s.climb); H.bank.rotation.z = s.bank; H.rose.rotation.z = heading;
    this.slip += (clamp(slip * 5, -1, 1) - this.slip) * Math.min(1, dt * 5); const a = Math.PI + this.slip * 0.5; this.ball.position.x = D.slope[0] - Math.sin(a) * D.slope[2] * 0.62; this.ball.position.y = D.slope[1] + Math.cos(a) * D.slope[2] * 0.62; const n = dark(); for (const m of this.glow) m.emissiveIntensity = lerp(0.1, 0.28 * glow, n);
  }
  dispose() { for (const o of this.own) o.dispose(); }
}
