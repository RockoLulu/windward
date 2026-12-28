import * as THREE from 'three';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { RACER as P, SKATE as F } from '../sim/racerShape.ts';
import { fuselage, made, polish, sub, cross, type Moving } from './aircraft.ts';
import { quality } from './assets.ts';
import { V } from './boatParts.ts';
import { ACCENT, DOPE, Kit, M, RIBS, SHEET, fin, patch, skin, slab, type Fin, type P3 } from './motorKit.ts';

/** Outside of the racing seaplane of 1934: a body no wider than the engine, wings that are one large cooler, two long floats, and wires to hold it together. */
export const RED = fin(0x5a0706, 0.24, 0, DOPE), METAL = fin(0xb4b8ba, 0.3, 0.75, SHEET), PLAIN = fin(0xb4b8ba, 0.3, 0.75), BRASS = fin(0xa4875a, 0.38, 0.7, RIBS), OWN = fin(0xffffff, 0.25, 0, ACCENT), DARK = fin(0x15171a, 0.7), SEAM = fin(0x3c0705, 0.5), WIRE = fin(0x9a9fa3, 0.35, 0.85), SOOT = fin(0x4a3a30, 0.5, 0.7), STEEL = fin(0xc3c8cb, 0.2, 0.95), LEATHER = fin(0x5b3421, 0.7);
const hi = () => quality.high, C = P.cockpit;

// ------------------------------------------------------------ body
export const BODY = fuselage([ // x, bottom, top, half width, squareness
  [-3.74, 1.4, 1.94, 0.045, 2], [-3.2, 1.25, 2.03, 0.12, 2.1], [-2.5, 1.09, 2.15, 0.215, 2.2], [-1.86, 0.99, 2.25, 0.29, 2.35], [-1.3, 0.94, 2.14, 0.335, 2.45], [-0.7, 0.91, 2.04, 0.36, 2.5], [0.2, 0.895, 2.0, 0.375, 2.5], [1.2, 0.91, 1.985, 0.38, 2.55], [2.2, 0.98, 1.97, 0.365, 2.45], [3.0, 1.13, 1.915, 0.325, 2.2], [3.36, 1.25, 1.85, 0.3, 2],
], 3.3);
const { sect, wide, side, over } = BODY, top = (x: number) => sect(x).t, bot = (x: number) => sect(x).b, sill = (x: number) => C.sill + 0.05 * smooth(C.x1 - 0.25, C.x1, x) + 0.04 * smooth(C.x0 + 0.3, C.x0, x);
export const rim = sill;
/** Turned about the axis of the propellers. */
const turned = (k: Kit, prof: [number, number][], f: Fin, seg: number, y = P.prop.y, crease = 0.5) => k.put(skin(prof.map(([x, r]) => Array.from({ length: seg + 1 }, (_, j): P3 => { const a = (1 - j / seg) * Math.PI * 2; return [x, y + r * Math.cos(a), r * Math.sin(a)]; })), crease), f);
/** Where the twelve exhausts of one side stand, in two groups of six, one per engine. */
export const STUBS: P3[] = []; for (let e = 0; e < 2; e++) for (let i = 0; i < 6; i++) { const x = 0.42 + e * 1.36 + i * 0.205; STUBS.push([x, 1.66, wide(x, 1.66)]); }

export function body(k: Kit, fine: Kit, glass: Kit) {
  const q = hi() ? 30 : 15, n = hi() ? 22 : 12;
  for (const g of [-1, 1]) {
    side(k, RED, g, -3.74, C.x0, bot, top, hi() ? 16 : 9, n, 0, 0.6, true); side(k, RED, g, C.x0, C.x1, bot, sill, 8, n - 4, 0, 0.6, true); side(k, RED, g, C.x1, 3.36, bot, top, q, n, 0, 0.6, true);
    // The engine shows: covers over the cam shafts, side plates with their screws, twelve stubs a side in a sooty trough.
    for (const [a, b] of [[0.3, 1.58], [1.66, 2.94]] as const) {
      k.put(patch((u, v) => { const x = lerp(a, b, u), e = Math.sin(Math.PI * clamp(u, 0, 1)) ** 0.35, c = lerp(-1, 1, g > 0 ? v : 1 - v), z = 0.2 + 0.078 * c; return [x, over(x, z) - 0.012 + 0.052 * e * Math.sqrt(Math.max(0, 1 - c * c)), g * z]; }, hi() ? 16 : 9, 7, 0.9), RED);
      side(k, SOOT, g, a + 0.03, b - 0.03, () => 1.6, () => 1.72, 8, 2, 0.003); for (const y of [1.585, 1.73]) side(fine, SEAM, g, a, b, () => y - 0.003, () => y + 0.003, 8, 1, 0.004);
      for (const x of [a, b]) side(fine, SEAM, g, x - 0.003, x + 0.003, () => 1.12, (X) => top(X) - 0.1, 1, 10, 0.003); side(fine, SEAM, g, a, b, () => 1.3 - 0.003, () => 1.3 + 0.003, 8, 1, 0.003);
      for (let i = 0; i < 9; i++) { const x = lerp(a + 0.05, b - 0.05, i / 8); for (const y of [1.33, 1.56]) fine.cyl(0.009, 0.009, 0.006, STEEL, M(x, y, g * (wide(x, y) + 0.002), Math.PI / 2), 8); }
    }
    for (const [x, y, z] of STUBS) { const m = M(x, y, g * (z - 0.01), g * 1.35, 0, 0).multiply(M(0, 0, 0, 0, 0, 0.55)); k.put(new THREE.CylinderGeometry(0.036, 0.034, 0.1, hi() ? 10 : 6, 1, true).scale(1.35, 1, 0.7), SOOT, m.clone().multiply(M(0, 0.03, 0))); k.put(new THREE.CircleGeometry(0.031, 8).rotateX(-Math.PI / 2).scale(1.35, 1, 0.7), DARK, m.clone().multiply(M(0, 0.065, 0))); }
    // Intake of the supercharger, low on the flank behind the engine, and the step one climbs in by.
    k.put(patch((u, v) => { const a = v * Math.PI, x = lerp(0.02, -0.5, u), o = 0.075 * (1 - u) ** 0.6, y = 1.14 + 0.085 * Math.cos(a) * (1 - 0.3 * u); return [x, y, g * (wide(x, y) + o * Math.sin(a))]; }, 6, 8, 0.9), RED); k.put(patch((u, v) => { const a = v * Math.PI, y = 1.14 + 0.085 * Math.cos(a); return [0.018, y, g * (wide(0.018, y) + 0.075 * Math.sin(a) * u)]; }, 1, 8), DARK);
    fine.pipe([V(-1.55, 1.12, g * (wide(-1.55, 1.12) - 0.005)), V(-1.55, 1.06, g * (wide(-1.55, 1.1) + 0.06)), V(-1.42, 1.06, g * (wide(-1.42, 1.1) + 0.06)), V(-1.42, 1.12, g * (wide(-1.42, 1.12) - 0.005))], 0.009, WIRE);
    // Coolers flush in the flanks behind the pilot.
    side(k, BRASS, g, -2.95, -1.95, () => 1.36, () => 1.74, 6, 5, 0.002);
  }
  // Coaming: padded leather round the hole.
  const rimAt = (x: number, g: number) => V(x, sill(x), g * (wide(x, sill(x)) - 0.004)), loop: THREE.Vector3[] = []; for (let i = 0; i <= 9; i++) loop.push(rimAt(lerp(C.x0, C.x1, i / 9), -1)); for (const s of [-0.6, 0, 0.6]) { const y = top(C.x1) - 0.004; loop.push(V(C.x1 + 0.01, over(C.x1, s * wide(C.x1, sill(C.x1))) - 0.002, s * wide(C.x1, sill(C.x1)))); void y; } for (let i = 9; i >= 0; i--) loop.push(rimAt(lerp(C.x0, C.x1, i / 9), 1)); k.pipe(loop, 0.018, LEATHER, hi() ? 4 : 2, hi() ? 8 : 5);
  // Head rest that runs out into the fin, and the shoulder of the body behind the seat.
  k.put(patch((u, v) => { const x = C.x0 - 0.001, z = lerp(-1, 1, u) * wide(x, sill(x)), t = over(x, z); return [x, lerp(sill(x) - 0.03, t, v), z]; }, 12, 2), RED); k.soft(0.07, 0.16, 0.2, 0.03, LEATHER, M(C.x0 + 0.02, 2.13, 0));
  // Between the coaming and the panel the deck closes the body.
  k.put(patch((u, v) => { const x = C.x1, z = lerp(-1, 1, u) * wide(x, sill(x)); return [x, lerp(sill(x), over(x, z), v), z]; }, 12, 2), DARK);
  // Windscreen: one bent pane, hardly larger than the face behind it.
  const pane = (u: number, v: number): P3 => { const a = lerp(-1, 1, u), z = a * lerp(0.215, 0.15, v), x0 = -0.52 - 0.3 * a * a, y0 = over(x0, Math.min(0.99, Math.abs(z) / wide(x0, 1.9)) * wide(x0, 1.9)) - 0.004, h = 0.235 - 0.05 * a * a; return [x0 - 0.2 * v - 0.02 * a * a * v, y0 + h * v, z]; };
  glass.put(patch(pane, 14, 4), fin(0xffffff, 0.04)); for (const v of [0, 1]) k.pipe(Array.from({ length: 9 }, (_, i) => V(...pane(i / 8, v))), 0.0045, v ? STEEL : LEATHER, 3, 6); for (const u of [0, 1]) k.pipe([0, 0.5, 1].map((v) => V(...pane(u, v))), 0.0045, STEEL, 3, 6);
  // Ring round the nose, oil cooler under it, fillers and a mirrorless spine.
  turned(k, [[3.33, 0.302], [3.36, 0.306], [3.385, 0.296], [3.385, 0.2]], PLAIN, hi() ? 40 : 22);
  k.put(patch((u, v) => { const a = lerp(-1.2, 1.2, v), x = lerp(2.75, 1.1, u); const e = Math.sin(Math.PI * clamp(u * 0.92 + 0.04, 0, 1)) ** 0.4, z = 0.17 * Math.sin(a); return [x, over(x, z, -1) + 0.01 - 0.05 * e * Math.cos(a) ** 0.7, z]; }, 10, 8, 0.9), BRASS);
  for (const x of [-0.1, 0.12]) fine.cyl(0.045, 0.045, 0.012, STEEL, M(x, top(x), 0), 16); for (let x = -3.4; x < -2; x += 0.44) for (const g of [-1, 1]) side(fine, SEAM, g, x - 0.002, x + 0.002, bot, top, 1, 14, 0.002);
}

// ------------------------------------------------------------ wing and tail
const foil = (x: number, t: number) => { const c = clamp(x, 0, 1); return 5 * t * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4); }, W = P.wing, HALF = P.span / 2;
export function onWing(c: number, s: number, z: number, lift = 0): P3 {
  const a = Math.min(HALF - 0.002, Math.abs(z)), [le, ch] = P.plan(a), d = c * ch, tip = Math.sqrt(Math.max(0, 1 - clamp((a - 4.2) / 0.54, 0, 1) ** 2.2)), h = s * (foil(c, lerp(0.105, 0.075, a / HALF)) * ch * Math.max(0.12, tip) + lift) + 0.012 * ch * Math.sin(Math.PI * c);
  return [le - d, W.y + a * W.dihedral + h - (d - 0.3 * ch) * W.incidence, Math.sign(z) * a || 0];
}
const crowd = (a: number, b: number, n: number) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, a === 0 ? (i / n) ** 1.8 : i / n));
export const hinge = (c: number, z: number): P3 => { const u = onWing(c, 1, z), l = onWing(c, -1, z); return [u[0], (u[1] + l[1]) / 2, z]; };
/** Smooth normals from the surface itself. */
const sheet = (k: Kit, f: Fin, at: (u: number, v: number) => P3, nu: number, nv: number) => { const e = 1e-3, g = patch(at, nu, nv, 0); polish(g, nu, nv, (u, v) => { const a = clamp(u, e, 1 - e), b = clamp(v, e, 1 - e); return cross(sub(at(a, b + e), at(a, b - e)), sub(at(a + e, b), at(a - e, b))); }); k.put(g, f); };
const AI = 1 - P.aileron.chord, OUT = P.coolers;
export function wing(k: Kit, fine: Kit) {
  const n = hi() ? 1 : 0.6, A = P.aileron;
  for (const g of [-1, 1]) for (const s of [1, -1]) {
    const part = (z0: number, z1: number, c0: number, c1: number, f: Fin, nz: number, nc: number) => { const C = crowd(c0, c1, nc); sheet(k, f, (u, v) => { const t = u * nc, i = Math.min(nc - 1, Math.floor(t)); return onWing(lerp(C[i], C[i + 1], t - i), s, g * lerp(z0, z1, (s > 0) === (g > 0) ? v : 1 - v)); }, nc, nz); };
    // Nose of the wing in plain metal, the coolers behind it, then a strip of metal and the aileron.
    part(0.2, OUT, 0, 0.075, PLAIN, Math.round(8 * n), Math.round(8 * n)); part(0.2, OUT, 0.075, AI - 0.03, BRASS, Math.round(8 * n), Math.round(8 * n)); part(0.2, A.z0, AI - 0.03, 1, PLAIN, 4, 3); part(A.z0, OUT, AI - 0.03, AI, PLAIN, 3, 1);
    part(OUT, A.z1, 0, AI, RED, 3, Math.round(11 * n)); part(A.z1, HALF, 0, 1, OWN, Math.round(10 * n), Math.round(12 * n));
    for (const z of [0.95, 1.7, 2.45, 3.2]) fine.put(patch((u, v) => onWing(lerp(0.075, AI - 0.03, u), s, g * (z + (v - 0.5) * 0.012), 0.0015), 8, 1, 0), PLAIN);
  }
  for (const g of [-1, 1]) { for (const z of [A.z0, A.z1]) k.put(patch((u, v) => { const c = lerp(AI, 1, u), a = onWing(c, -1, g * z), b = onWing(c, 1, g * z); return [a[0], lerp(a[1], b[1], v), a[2]]; }, 3, 1), DARK); k.put(patch((u, v) => { const z = g * lerp(A.z0, A.z1, u), a = onWing(AI, -1, z), b = onWing(AI, 1, z); return [a[0], lerp(a[1], b[1], v), z]; }, 5, 1), DARK);
    // Fillet to the body.
    for (const s of [1, -1]) k.put(patch((u, v) => { const c = lerp(0.02, 0.98, u), p = onWing(c, s, g * 0.62), x = p[0], y = lerp(p[1] + s * 0.14 * Math.sin(Math.PI * Math.min(1, c + 0.15)), p[1], v ** 0.6), z = lerp(Math.max(0.05, wide(x, clamp(y, bot(x) + 0.01, 1.9))) - 0.02, 0.62, v); return [x, Math.max(y, bot(x) - 0.03), g * z]; }, hi() ? 14 : 8, 5, 1), RED);
  }
  // Pitot out of the port wing.
  { const q = onWing(0.02, -1, -3.9); fine.rod(V(q[0] - 0.03, q[1] + 0.02, q[2]), V(q[0] + 0.42, q[1] + 0.02, q[2]), 0.009, STEEL, 0.006); }
  const T = P.tailplane, tc = 1 - T.elevator; for (const s of [1, -1]) { k.put(patch((u, v) => onTail(tc * u ** 1.6, s, lerp(-T.half, T.half, 0.5 - 0.5 * Math.cos(Math.PI * (s > 0 ? v : 1 - v)))), hi() ? 9 : 6, hi() ? 22 : 12, 0.5), RED); k.put(patch((u, v) => onFin(u, s > 0 ? 1 - v : v, s), hi() ? 9 : 6, hi() ? 20 : 11, 0.5), RED); }
  k.put(patch((u, v) => { const z = lerp(-T.half + 0.02, T.half - 0.02, u), a = onTail(tc, -1, z), b = onTail(tc, 1, z); return [a[0], lerp(a[1], b[1], v), z]; }, 8, 1), DARK);
}
export function onTail(c: number, s: number, z: number): P3 { const T = P.tailplane, a = Math.min(1, Math.abs(z) / T.half), e = Math.sqrt(Math.max(0, 1 - clamp((a - 0.72) / 0.28, 0, 1) ** 2.2)), te = T.le - T.chord, le = T.le - 0.2 * a - (1 - e) * 0.42, back = te + 0.1 * a + (1 - e) * 0.24; return [lerp(le, back, c), T.y + s * foil(c, 0.09) * T.chord * Math.max(0.04, e), z]; }
const FN = P.fin, finLE = (y: number) => (y > 1.62 ? lerp(-2.72, -3.36, clamp((y - 1.62) / (FN.y1 - 1.62), 0, 1)) - 0.34 * (1 - Math.sqrt(1 - clamp((y - 2.45) / (FN.y1 - 2.45), 0, 1) ** 2)) : lerp(-2.72, -3.2, clamp((1.62 - y) / 0.64, 0, 1) ** 1.2) - 0.45 * (1 - Math.sqrt(1 - clamp((1.2 - y) / 0.22, 0, 1) ** 2)));
function onFin(u: number, v: number, s: number): P3 { const y = lerp(FN.y2 + 0.001, FN.y1 - 0.001, 0.5 - 0.5 * Math.cos(Math.PI * v)), x = lerp(finLE(y), FN.rudder, u ** 1.4), e = Math.sqrt(Math.max(0, Math.sin(Math.PI * v))); return [x, y, s * 0.05 * Math.sin((Math.PI / 2) * Math.min(1, 1.25 * u ** 0.7)) * Math.min(1, e * 1.6) + 0]; }

export function surfaces(): Record<'aileronL' | 'aileronR' | 'elevator' | 'rudder' | 'waterL' | 'waterR', Moving> {
  const n = hi() ? 6 : 4, A = P.aileron, T = P.tailplane, tc = 1 - T.elevator, hx = onTail(tc, 1, 0.3)[0];
  const ail = (g: number): Moving => { const a = hinge(AI, g * A.z0), b = hinge(AI, g * A.z1); return made((k) => { for (const s of [1, -1]) k.put(patch((u, v) => onWing(lerp(AI + 0.008, 1, u), s, g * lerp(A.z0 + 0.01, A.z1 - 0.01, (s > 0) === (g > 0) ? v : 1 - v)), n, 5, 0.5), RED); k.put(patch((u, v) => { const z = g * lerp(A.z0 + 0.01, A.z1 - 0.01, g > 0 ? 1 - u : u), p = onWing(AI + 0.008, -1, z), q = onWing(AI + 0.008, 1, z); return [p[0] + 0.014 * Math.sin(v * Math.PI), lerp(p[1], q[1], v), z]; }, 5, 4), RED); }, g > 0 ? a : b, g > 0 ? b : a); };
  const elevator = made((k) => { k.both((g) => { for (const s of [1, -1]) k.put(patch((u, v) => { const z = g * lerp(0.1 + 0.2 * u, T.half, Math.sin(((s > 0) === (g > 0) ? v : 1 - v) * Math.PI / 2)); return onTail(lerp(tc + 0.012, 1, u), s, z); }, n, hi() ? 12 : 7, 0.5), RED); }); k.rod(V(hx, T.y, -0.12), V(hx, T.y, 0.12), 0.014, PLAIN); }, [hx, T.y, 0], [hx, T.y, 1]);
  // The rudder carries a band in the owner's colour.
  const rx = FN.rudder - 0.012, te = (y: number) => FN.tail + 0.5 * (1 - Math.sqrt(1 - clamp((y - 2.3) / (FN.y1 - 2.3), 0, 1) ** 2)) + 0.5 * (1 - Math.sqrt(1 - clamp((1.45 - y) / (1.45 - FN.y2), 0, 1) ** 2)), rudder = made((k) => { for (const [y0, y1, f] of [[FN.y2, 2.02, RED], [2.02, 2.38, OWN], [2.38, FN.y1, RED]] as const) for (const s of [1, -1]) k.put(patch((u, v) => { const y = lerp(y0, y1, s > 0 ? 1 - v : v), e = Math.sqrt(Math.max(0, Math.sin(Math.PI * clamp((y - FN.y2) / (FN.y1 - FN.y2), 0, 1)))); return [lerp(rx, Math.min(rx - 0.01, te(y)), u), y, s * 0.05 * (1 - u) ** 0.8 * Math.min(1, e * 1.6)]; }, n, 8, 0.5), f); }, [rx, FN.y2, 0], [rx, FN.y1, 0]);
  const water = (g: number) => made((k) => { const R = F.rudder; k.put(slab([[0.02, 0.04], [-0.05, 0.04], [-0.12, -0.12], [-R.chord, -R.deep + 0.08], [-R.chord + 0.03, -R.deep], [-0.06, -R.deep], [-0.01, -0.2]], 0.007, 0.003), PLAIN, M(R.x, R.y, g * F.z)); }, [F.rudder.x, F.rudder.y, g * F.z], [F.rudder.x, F.rudder.y, g * F.z + 1]);
  return { aileronL: ail(-1), aileronR: ail(1), elevator, rudder, waterL: water(-1), waterR: water(1) };
}

// ------------------------------------------------------------ floats, struts, wires
/** Upper edge of a float's bow, brought together to a point. */
const deck = (x: number) => Math.max(F.chine(x) + 0.015, F.deck(x));
export function floats(k: Kit, fine: Kit) {
  const n = hi() ? 36 : 20;
  for (const g of [-1, 1]) {
    const z = g * F.z, run = (x0: number, x1: number, before: boolean, m: number) => {
      const X = Array.from({ length: m + 1 }, (_, i) => { const u = i / m; return lerp(x0, x1, before ? 1 - (1 - u) ** 1.8 : u); });
      for (const s of [-1, 1]) {
        const put = (rows: P3[][], f: Fin, crease = 0.45) => { if (rows.length > 1) k.put(skin(rows.map((r) => (s > 0 ? r.slice().reverse() : r)), crease), f); }, half = (x: number) => Math.max(0.004, F.halfAt(x));
        put(X.map((x) => { const h = half(x), a = F.keel(x, before), b = F.chine(x, before); return [0, 0.3, 0.65, 1].map((t): P3 => [x, lerp(a, b, t) - 0.02 * Math.sin(Math.PI * t), z + s * h * t]); }), METAL);
        // Flank and round back in one sweep; coolers lie in it amidships.
        const skinAt = (x: number, t: number): P3 => { const h = half(x), a = F.chine(x, before), d = deck(x), q = t * Math.PI / 2; return [x, lerp(a, d + 0.05 * Math.min(1, h * 4), Math.sin(q) ** 1.05), z + s * h * Math.cos(q) ** 0.55]; };
        const row = (x: number, a: number, b: number, m: number) => Array.from({ length: m + 1 }, (_, i) => skinAt(x, lerp(a, b, i / m))), cool = X.filter((x) => x >= -2.55 && x <= 1.95);
        put(X.map((x) => row(x, 0, 0.42, 4)), RED, 0.9); if (cool.length > 1) { put(cool.map((x) => row(x, 0.42, 0.86, 5)), BRASS, 0.9); put(cool.map((x) => row(x, 0.86, 1, 2)), RED, 0.9); } for (const p of [X.filter((x) => x <= -2.55 || x === cool[0]), X.filter((x) => x >= 1.95 || x === cool[cool.length - 1])]) put(p.map((x) => row(x, 0.42, 1, 7)), RED, 0.9);
      } };
    // Rows stand where the coolers begin and end, so that their edges are straight.
    run(1.95, F.bow, true, n >> 1); run(F.step, 1.95, true, n >> 2); run(-2.55, F.step, false, n >> 2); run(F.stern, -2.55, false, n >> 2);
    const wall = (x: number, y0: (t: number) => number, y1: (t: number) => number, h: number) => k.put(patch((u, v) => { const t = lerp(-1, 1, u); return [x, lerp(y0(Math.abs(t)), y1(Math.abs(t)), v), z + t * h]; }, 8, 1), METAL);
    wall(F.step, (t) => lerp(F.keel(F.step, true), F.chine(F.step, true), t), (t) => lerp(F.keel(F.step, false), F.chine(F.step, false), t), F.halfAt(F.step)); wall(F.stern, (t) => lerp(F.keel(F.stern), F.chine(F.stern), t), (t) => deck(F.stern) + 0.03 * (1 - t), F.halfAt(F.stern));
    for (const x of F.cleats) { fine.cyl(0.014, 0.018, 0.05, STEEL, M(x, F.deck(x) + 0.07, z), 8); fine.soft(0.12, 0.018, 0.022, 0.008, STEEL, M(x, F.deck(x) + 0.098, z)); }
    // Struts: two a side, thin as knives, with coolers in their flanks.
    for (const [x0, y0, z0, x1] of STRUTS) { const a = V(x0, y0, g * z0), b = V(x1, F.deck(x1) + 0.03, z), sec: [number, number][] = Array.from({ length: 17 }, (_, i) => { const e = (i / 16) * Math.PI * 2, c = Math.cos(e); return [0.115 * c - (c < 0 ? 0.05 * c * c : 0), 0.026 * Math.sin(e)]; }), d = b.clone().sub(a).normalize(), across = V(0, d.z, -d.y).normalize().multiplyScalar(-1); const tube = (t0: number, t1: number, f: Fin, w = 1) => k.put(skin([t0, t1].map((t) => (g > 0 ? sec : sec.slice().reverse()).map(([x, h]): P3 => { const q = a.clone().lerp(b, t); return [q.x + x, q.y + across.y * h * w, q.z + across.z * h * w]; })), 0.8), f); tube(0, 0.1, RED); tube(0.1, 0.9, BRASS); tube(0.9, 1, RED); k.soft(0.3, 0.05, 0.12, 0.02, RED, M(b.x - 0.02, b.y + 0.015, b.z)); }
    // Bracing: floats to the wing, wing to the back of the body, and crosswise between the struts.
    const wire = (a: THREE.Vector3, b: THREE.Vector3) => { k.rod(a, b, 0.0055, WIRE, 0.0055, 4); }, low = (c: number, Z: number) => V(...onWing(c, -1, g * Z)), up = (c: number, Z: number) => V(...onWing(c, 1, g * Z));
    for (const [c, x] of [[0.18, 1.55], [0.62, -0.72]] as const) { wire(V(x, F.deck(x) + 0.06, z + g * 0.12), low(c, 3.05)); wire(up(c, 3.05), V(x > 0 ? 0.55 : -0.5, top(0) - 0.08, g * 0.27)); fine.soft(0.09, 0.02, 0.03, 0.008, STEEL, M(...onWing(c, 1, g * 3.05))); }
    for (const x of [1.55, -0.72]) wire(V(x, F.deck(x) + 0.05, z - g * 0.1), V(x, bot(x) + 0.05, -g * 0.16)); for (const y of [T0.y]) { wire(V(-3.35, y, g * T0.half * 0.62), V(-3.3, 2.5, g * 0.03)); wire(V(-3.35, y, g * T0.half * 0.62), V(-3.35, 1.12, g * 0.03)); }
  }
  for (const x of [1.55, -0.72]) k.rod(V(x, F.deck(x) + 0.05, -F.z), V(x, F.deck(x) + 0.05, F.z), 0.007, WIRE, 0.007, 4);
}
const T0 = P.tailplane, STRUTS: [number, number, number, number][] = [[1.42, 1.0, 0.24, 1.55], [-0.82, 0.97, 0.24, -0.72]];

/** Blades of one of the two propellers; `s` = -1 is cut the other way round and turns against the first. */
export function propeller(s: number): THREE.BufferGeometry {
  const k = new Kit(), R = P.prop.r, n = hi() ? 18 : 10, BLADE = fin(0xb8bcbf, 0.2, 0.85);
  for (let b = 0; b < P.prop.blades; b++) {
    const at = (r: number, c: number, f: number): P3 => { const tw = lerp(1.25, 0.72, clamp((r - 0.25) / (R - 0.25), 0, 1) ** 0.8), ch = lerp(0.12, 0.2, smooth(0.25, 0.62, r)) * (1 - 0.35 * smooth(0.75, R, r)) * Math.sqrt(Math.max(0.02, 1 - clamp((r - R + 0.12) / 0.12, 0, 1) ** 2)), th = lerp(0.06, 0.008, clamp((r - 0.2) / 0.8, 0, 1) ** 0.6), u = (c - 0.42) * ch, w = f * th * Math.sqrt(Math.max(0, 1 - (2 * c - 1) ** 2)), X = u * Math.sin(tw) + w * Math.cos(tw), t = (u * Math.cos(tw) + w * Math.sin(tw)) * s, a = (b / P.prop.blades) * Math.PI * 2; return [X, r * Math.cos(a) - t * Math.sin(a), r * Math.sin(a) + t * Math.cos(a)]; };
    for (const f of [1, -1]) k.put(patch((u, v) => at(lerp(0.22, R, u), f * s > 0 ? v : 1 - v, f), n, 8, 0.8), BLADE);
  }
  return k.build();
}
/** Its part of the nose cone: the front one ends in the point, the rear one is a ring. */
export function cone(s: number): THREE.BufferGeometry {
  const k = new Kit(); turned(k, s > 0 ? [[-0.115, 0.27], [-0.1, 0.281], [0, 0.262], [0.12, 0.215], [0.22, 0.155], [0.3, 0.088], [0.335, 0.045], [0.35, 0.0]] : [[-0.07, 0.2], [-0.07, 0.298], [0.02, 0.293], [0.115, 0.283], [0.12, 0.2]], RED, hi() ? 36 : 20, 0, 0.7); return k.build();
}
/** Flames from the stubs: one small tongue each, pointing aft. */
export function flames(): THREE.BufferGeometry {
  const pos: number[] = [], id: number[] = []; for (const g of [-1, 1]) STUBS.forEach(([x, y, z], i) => { const a: P3 = [x - 0.03, y + 0.02, g * (z + 0.05)], tip: P3 = [x - 0.32, y + 0.03, g * (z + 0.07)]; for (const [dy, dz] of [[0.032, 0], [0, 0.026]]) for (const [p, e] of [[[a[0], a[1] - dy, a[2] - dz], 0], [[a[0], a[1] + dy, a[2] + dz], 0], [tip, 1]] as [P3, number][]) { pos.push(...p); id.push(i + (g > 0 ? 12 : 0) + 0.5, e); } }); const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setAttribute('aId', new THREE.Float32BufferAttribute(id, 2)); return q;
}
