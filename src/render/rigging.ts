import * as THREE from 'three';
import type { BoatId, BoatSpec, HullShape } from '../sim/boats.ts';
import { clamp, lerp } from '../sim/math.ts';
import { V, wheelAt, type Zone } from './boatParts.ts';
import { BLACK, CHROME, DYNEEMA, GEL, GREY, HAL, Hardware, JIBSHEET, LINE, RED, SATIN, SHEET, SMOKE, WEB, WOOD, rope } from './hardware.ts';

/** Where wells and coachroofs are, and which hardware sits where on each class. */

export const TEAK = 0xb08a5a;
export function zonesOf(id: BoatId): Zone[] {
  if (id === 'laser') return [{ s0: 0.24, s1: 0.58, w0: 0, w1: 0.5, h: -0.17, color: 0xcfd6d6 }];
  if (id === 'skiff49') return [{ s0: 0.0, s1: 0.6, w0: 0, w1: 0.72, h: -0.12, color: 0xc4c9cb }];
  if (id === 'j70') return [{ s0: 0.0, s1: 0.45, w0: 0, w1: 0.56, h: -0.36, color: 0xc9cfd1 }, { s0: 0.45, s1: 0.76, w0: 0, w1: 0.58, h: 0.24, color: 0xf0f1ee, slope: 0.2 }];
  if (id === 'comfortina39') return [{ s0: 0.07, s1: 0.33, w0: 0, w1: 0.36, h: -0.52, color: TEAK }, { s0: 0.07, s1: 0.33, w0: 0.36, w1: 0.6, h: -0.14, color: TEAK }, { s0: 0.33, s1: 0.75, w0: 0, w1: 0.58, h: 0.42, color: 0xf4f2ea, slope: 0.26 }];
  if (id === 'swan60') return [{ s0: 0.03, s1: 0.36, w0: 0, w1: 0.44, h: -0.5, color: TEAK }, { s0: 0.12, s1: 0.36, w0: 0.44, w1: 0.62, h: -0.1, color: TEAK }, { s0: 0.36, s1: 0.66, w0: 0, w1: 0.5, h: 0.32, color: 0xf2f2ee, slope: 0.3 }];
  return [];
}
/** Height of the deck at a point, the same surface `deckGeometry` draws. */
export function deckAt(sh: HullShape, zones: Zone[]) {
  return (x: number, z: number) => {
    const s = clamp(x / sh.h.loa + 0.5, 0.001, 0.999), b = sh.half(s), a = Math.min(1, Math.abs(z) / b); let y = sh.sheer(s) + 0.03 * b * (1 - a * a);
    for (const q of zones) if (s > q.s0 && s < q.s1 && a >= q.w0 && a < q.w1) { const k = q.slope ? clamp((q.s1 - s) / q.slope, 0.25, 1) : 1; y = q.h < 0 ? sh.sheer(s) + q.h : Math.max(y, sh.sheer(s) + q.h * k * (1 - 0.16 * (a / q.w1) ** 2)); }
    return y;
  };
}

/** Where the moving lines start and end. `d` is measured along the boom from the gooseneck. */
export interface Leads {
  sheet: { d: number; hang: number; at: THREE.Vector3; r: number; parts: number; slide: number };
  vang: { d: number; at: THREE.Vector3 };
  jib?: THREE.Vector3; kite?: THREE.Vector3; ratchet?: THREE.Vector3; bridle?: THREE.Vector3;
}
export interface Gear extends Leads { deck: THREE.BufferGeometry; boom: THREE.BufferGeometry }

const done = new Map<BoatId, Gear>(), X = V(1, 0, 0), Zx = V(0, 0, 1);
export const mastRadius = (s: BoatSpec) => 0.02 + s.hull.loa * 0.0055;
/** Built once per class and shared by every boat of it. */
export function gearOf(s: BoatSpec, sh: HullShape): Gear {
  const old = done.get(s.id); if (old) return old;
  const L = s.hull.loa, D = deckAt(sh, zonesOf(s.id)), H = new Hardware(D), B = new Hardware(), S = (x: number) => clamp(x / L + 0.5, 0, 1), half = (x: number) => sh.half(S(x)), m = s.mast, mr = mastRadius(s), bm = s.main, big = L > 9, swan = L > 15;
  const rr = 0.0035 + L * 0.00045, md = D(m.x, 0), rake = (y: number) => lerp(m.x, bm.xHead, (y - m.deckY) / m.height), bh = mr * 0.95;
  const k = { laser: 0.6, moth: 0.6, skiff49: 0.75, j70: 1, comfortina39: 1.5, swan60: 2.2, ac75: 2, dragon: 1, barque: 3, rib: 1, yacht80: 1, jetski: 1, seaplane: 1, glider: 1, racer: 1 }[s.id];

  // --- mast: collar, gooseneck, masthead sheave box, halyards leaving their slots
  H.rod(V(m.x, md - 0.01, 0), V(m.x, md + 0.05 * k, 0), mr * 1.35, BLACK, mr * 1.12, 14); H.box(mr * 2.6, 0.05 * k, mr * 1.6, SATIN, new THREE.Matrix4().setPosition(m.x - mr * 0.6, bm.y - 0.05, 0));
  const top = m.deckY + m.height; H.box(0.2 * k, 0.05 * k, mr * 0.9, SATIN, new THREE.Matrix4().setPosition(bm.xHead - 0.02, top + 0.02 * k, 0)); H.rod(V(bm.xHead - 0.06 * k, top, 0), V(bm.xHead - 0.06 * k, top + 0.42 * k, 0), 0.004 * k, BLACK, 0.0025 * k); H.box(0.16 * k, 0.012 * k, 0.012 * k, RED, new THREE.Matrix4().setPosition(bm.xHead - 0.08 * k, top + 0.42 * k, 0));
  /** Halyard number i on a side, from its slot to the foot of the mast; returns the block there. */
  const fall = (z: number, i: number, x: number) => { const y1 = md + 1.15 * Math.sqrt(k) + i * 0.16, f = V(x, md + 0.045 * k, z * (mr + 0.035 * k)), q = V(rake(y1) - mr * 0.2, y1, z * mr * 0.8); H.box(0.02, 0.09 * k, 0.006, SATIN, new THREE.Matrix4().setPosition(q.x, y1 + 0.03, z * mr * 0.92)); return { f, q }; };
  /** Halyards and control lines led aft over the roof: organiser, clutches, winch, tails. */
  const pit = (o: { org: number; clutch: number; winch?: number; edge: number; n: number; pitch: number; zc: number; wr?: number }) => {
    for (const z of [-1, 1]) {
      const c = 0.75 * k, r = 0.026 * k; H.organiser(H.on(o.org, z * o.zc, 0.002), o.n, o.pitch, r); H.clutches(H.on(o.clutch, z * o.zc, 0.002), o.n, o.pitch, c);
      for (let i = 0; i < o.n; i++) {
        const zi = z * o.zc + (i - (o.n - 1) / 2) * o.pitch, f = (i * (z > 0 ? 1 : 3) + (z > 0 ? 0 : 1)) % 4, line = i === 1 && o.n > 2 ? LINE[z > 0 ? 0 : 1] : HAL[f], j = z > 0 ? i : o.n - 1 - i, h = fall(z, j, m.x - mr * 0.9 + 0.05 * k * (1.2 - j));
        H.rope([h.q, V(h.q.x - 0.012, h.q.y - 0.18, z * (mr + rr * 1.5)), V(h.f.x, h.f.y + 0.05 * k, h.f.z)], rr, line); H.block(h.f, 0.024 * k, V(0, -1, 0), V(z * 0.4, 0, 1), { ring: false });
        H.lay([[h.f.x - 0.02 * k, h.f.z], [o.org, zi], [o.clutch + 0.02, zi]], rr, line, 0.014 * k); const mid = o.winch !== undefined && i === (z > 0 ? 0 : o.n - 1), e = H.on(o.clutch - 0.16 * c, zi, 0.012 * k);
        if (mid) { const w = H.on(o.winch!, z * o.zc, 0), from = V(e.x, w.y + o.wr! * 0.6, zi); H.rope([H.on(o.clutch, zi, 0.015 * k), e, from], rr, line); H.winch(w, o.wr!, { line, rr, from, to: [V(w.x - o.wr! * 1.5, w.y + o.wr! * 1.2, w.z - z * o.wr!), H.on(o.edge + 0.02, w.z - z * o.wr! * 1.3, rr), V(o.edge - rr * 2, D(o.edge + 0.05, w.z) - 0.1, w.z - z * o.wr! * 1.3)], handle: z > 0 ? 2.4 : undefined }); }
        else H.rope([H.on(o.clutch, zi, 0.015 * k), e, H.on(o.edge + 0.01, zi, rr * 1.4), V(o.edge - rr * 2.5, D(o.edge + 0.05, zi) - 0.12, zi)], rr, line);
      }
      // Tails made up and hung on the bulkhead.
      const y = D(o.edge + 0.05, z * o.zc); for (let i = 0; i < Math.min(3, o.n); i++) H.hank(V(o.edge - rr, y - 0.07, z * o.zc + (i - (Math.min(3, o.n) - 1) / 2) * 0.17 * Math.sqrt(k)), 0.34 * Math.sqrt(k), rr, [HAL[i], LINE[1], HAL[3]][(i + (z > 0 ? 1 : 0)) % 3], V(-1, 0, 0));
    }
  };
  /** Mainsheet block hanging under the boom, and the eye it hangs from. */
  const hung = (d: number, r: number, double = false) => { B.box(r * 1.6, r * 0.3, bh * 1.2, SATIN, new THREE.Matrix4().setPosition(-d, -bh * 0.93, 0)); B.block(V(-d, -bh - r * 1.75, 0), r, V(0, 1, 0), Zx, { double }); return bh + r * 1.75; };
  // Outhaul along the boom, bail for the vang, end cap.
  const foot = bm.foot, by = bh * 1.05; B.rod(V(-foot * 1.045, 0.02, 0), V(-foot * 1.06 - 0.012 * k, 0.02, 0), bh * 0.86, BLACK, bh * 0.8, 14); B.block(V(-foot * 1.035, by + 0.03 * k, 0), 0.02 * k, V(0, -1, 0), Zx, { ring: false }); B.rope([V(-foot * 0.995, by + 0.05 * k, 0), V(-foot * 1.04, by + 0.052 * k, 0)], rr * 0.9, DYNEEMA); B.rope([V(-foot * 1.03, by * 0.6, bh * 0.75), V(-foot * 0.6, bh * 0.25, bh + rr), V(-foot * 0.16, bh * 0.1, bh + rr)], rr * 0.9, LINE[1]); B.cam(V(-foot * 0.16, bh * 0.1, bh), 0.011 * k, 0);
  let out: Leads;

  if (s.id === 'laser') {
    // Centre mainsheet: traveller over the tiller, along the boom, down to the ratchet.
    const r = 0.024, hang = hung(foot * 0.965, r), d2 = foot * 0.46; hung(d2, r); hung(foot * 0.66, r * 0.8); B.rope([V(-foot * 0.965 + 0.01, -hang + r, 0), V(-foot * 0.8, -bh - 0.035, 0), V(-foot * 0.66, -bh - r * 0.75, 0), V(-foot * 0.55, -bh - 0.03, 0), V(-d2 - 0.01, -bh - r * 0.85, 0)], rr, SHEET);
    for (const z of [-1, 1]) { H.padeye(H.on(-1.93, z * half(-1.93) * 0.78), 0.014); H.padeye(H.on(-1.05, z * 0.035), 0.012, 1.57); H.rod(H.on(-0.95, z * half(-0.4) * 0.6, 0.045), H.on(0.2, z * half(0.1) * 0.6, 0.045), 0.011, GEL); for (const x of [-0.95, 0.2]) H.rod(H.on(x, z * half(x > 0 ? 0.1 : -0.4) * 0.6, -0.01), H.on(x, z * half(x > 0 ? 0.1 : -0.4) * 0.6, 0.045), 0.011, GEL); }
    // Traveller tail forward to its cleat, hiking strap, bailer, mast-foot blocks, control lines with handles.
    H.lay([[-1.93, 0.4], [-1.3, 0.16], [-1.13, 0.1]], rr * 0.9, LINE[2]); H.cam(H.on(-1.2, 0.12), 0.013, 0.2);
    { const y = D(0, 0) + 0.075, q = new Hardware(D); q.box(1.1, 0.005, 0.075, WEB, new THREE.Matrix4().setPosition(-0.5, y, 0)); H.box(1.08, 0.006, 0.075, WEB, new THREE.Matrix4().setPosition(-0.46, y, 0)); for (const x of [-1.0, 0.08]) H.box(0.05, 0.085, 0.08, GREY, new THREE.Matrix4().setPosition(x, y - 0.04, 0)); H.box(0.34, 0.012, 0.08, RED, new THREE.Matrix4().setPosition(-0.45, y + 0.002, 0)); }
    H.put(new THREE.CylinderGeometry(0.035, 0.04, 0.02, 14), GEL, new THREE.Matrix4().setPosition(-0.96, D(-0.9, 0) + 0.008, 0.17)); H.standup(H.on(0.02, 0, 0.0), 0.034);
    H.box(0.42, 0.012, 0.1, BLACK, new THREE.Matrix4().setPosition(0.28, D(0.4, 0) + 0.004, 0));
    for (const [z, f] of [[-0.12, LINE[0]], [0.12, LINE[1]]] as const) { const a = V(m.x - 0.03, md + 0.03, z * 0.5); H.block(a, 0.016, V(0, -1, 0), V(z * 6, 0, 1), { ring: false }); H.cam(H.on(0.72, z), 0.014); H.lay([[a.x, a.z], [0.75, z], [0.62, z], [0.5, z * 1.5]], rr * 0.8, f, 0.012); H.rope([H.on(0.5, z * 1.5, 0.01), V(0.31, D(0.4, 0) - 0.01, z * 1.7), V(0.24, D(0.2, 0) + 0.03, z * 1.8)], rr * 0.8, f); H.rod(V(0.22, D(0.2, 0) + 0.012, z * 1.8 - 0.05), V(0.22, D(0.2, 0) + 0.012, z * 1.8 + 0.05), 0.009, BLACK); H.rope([V(a.x, a.y + 0.01, a.z), V(rake(bm.y) - mr, bm.y + (z > 0 ? 0.02 : 0.14), z * 0.3)], rr * 0.8, f); }
    H.padeye(H.on(1.96, 0), 0.016, 0); H.coil(V(-0.35, D(-0.35, 0.14), 0.15), 0.1, rr, SHEET, 5, V(-0.1, D(-0.1, 0) + 0.02, 0.05));
    out = { sheet: { d: foot * 0.965, hang, at: V(-1.9, sh.sheer(S(-1.9)) + 0.19, 0), r: rr, parts: 2, slide: 0.3 }, vang: { d: 0.62, at: V(m.x - mr - 0.02, md + 0.08, 0) }, ratchet: V(0.02, D(0.02, 0) + 0.07, 0), bridle: H.on(-1.93, half(-1.93) * 0.78, 0.02) };
    B.rope([V(-d2, -bh - r * 2, 0), V(-d2 + 0.015, -bh - r * 2.6, 0)], rr, SHEET);
  } else if (s.id === 'skiff49') {
    const x = bm.x - foot * 0.93, r = 0.028, hang = hung(foot * 0.93, r, true); H.standup(H.on(x, 0), 0.04, Zx, true); H.coil(V(x + 0.35, D(x, 0), 0.28), 0.15, rr, SHEET, 6, V(x + 0.05, D(x, 0) + 0.05, 0.03));
    const jx = 0.62, w = s.wingBeam! / 2, a = -L * 0.42, b = L * 0.14, yy = sh.sheer(0.35) + 0.1;
    for (const z of [-1, 1]) {
      H.track(H.on(jx + 0.28, z * 0.36, 0), H.on(jx - 0.05, z * 0.4, 0), 0.02); H.car(H.on(jx + 0.1, z * 0.38, 0.004), V(-1, 0, 0), 0.02, 0.022); H.rope([H.on(jx + 0.09, z * 0.38, 0.05), H.on(jx - 0.12, z * 0.42, 0.03), H.on(0.2, z * 0.44, 0.02)], rr, JIBSHEET); H.cam(H.on(0.22, z * 0.44), 0.018, 0); H.lay([[0.22, z * 0.44], [-0.05, z * 0.46], [-0.35, z * 0.4]], rr, JIBSHEET);
      // Trampoline lashed to the racks, foot loops, non-skid tape on the tube.
      const inn = (q: number) => V(q, sh.sheer(q > 0 ? 0.64 : 0.1) + 0.012, z * half(q) * 0.96), at = (q: number, f: number) => { const u = (q - a) / (b - a); return inn(a).lerp(inn(b), u).lerp(V(q, yy, z * w), f); };
      H.lace(at(a + 0.05, 1), at(b - 0.05, 1), at(a + 0.05, 0.93), at(b - 0.05, 0.93), 46, 0.0032, rope(0xd8d8d2)); H.lace(at(a + 0.01, 0.06), at(a + 0.01, 0.95), at(a + 0.09, 0.06), at(a + 0.09, 0.95), 14, 0.0032, rope(0xd8d8d2)); H.lace(at(b - 0.01, 0.06), at(b - 0.01, 0.95), at(b - 0.09, 0.06), at(b - 0.09, 0.95), 14, 0.0032, rope(0xd8d8d2));
      for (const q of [-1.55, -1.1, -0.55, -0.1]) { const e = at(q, 0.86), f = at(q + 0.24, 0.86); H.rope([e, e.clone().lerp(f, 0.25).setY(e.y + 0.05), e.clone().lerp(f, 0.75).setY(f.y + 0.05), f], 0.013, WEB); }
      for (const q of [-1.75, 0.15]) H.rod(V(q, yy, z * w), V(q + 0.4, yy, z * w), 0.0295, WEB);
      const kb = V(-L * 0.38, yy + 0.06, z * w * 0.985); H.block(kb, 0.034, V(0, -1, 0.0), Zx, { ring: false }); H.rope([V(kb.x + 0.02, kb.y + 0.02, kb.z), at(-1.2, 0.8), at(-0.4, 0.55), H.on(-0.1, z * 0.6, 0.02)], rr, rope(0xe4dfcf, 3)); H.standup(H.on(-0.1, z * 0.6), 0.026);
      const h = fall(z, 0, m.x - mr); H.rope([h.q, V(h.q.x - 0.01, h.q.y - 0.2, z * (mr + 0.01)), V(h.f.x, h.f.y + 0.04, h.f.z)], rr, HAL[z > 0 ? 0 : 1]); H.block(h.f, 0.02, V(0, -1, 0), V(z * 0.4, 0, 1), { ring: false }); H.lay([[h.f.x, h.f.z], [0.6, z * 0.14], [0.45, z * 0.16]], rr, HAL[z > 0 ? 0 : 1], 0.012); H.cam(H.on(0.55, z * 0.14), 0.016); H.lay([[0.45, z * 0.16], [0.1, z * 0.24], [-0.4, z * 0.2], [-0.9, z * 0.3]], rr, HAL[z > 0 ? 0 : 1]);
      // Mesh pocket for tails on the front of the cockpit, compass on the mast.
      H.box(0.02, 0.1, 0.34, WEB, new THREE.Matrix4().setPosition(0.47, D(0.4, 0) + 0.06, z * 0.4)); H.box(0.1, 0.02, 0.02, WEB, new THREE.Matrix4().setPosition(-1.3, D(-1.3, 0) + 0.04, z * 0.3));
    }
    H.box(0.95, 0.006, 0.06, WEB, new THREE.Matrix4().setPosition(-0.6, D(-0.6, 0) + 0.07, 0.34)); H.box(0.95, 0.006, 0.06, WEB, new THREE.Matrix4().setPosition(-0.6, D(-0.6, 0) + 0.07, -0.34));
    H.put(new THREE.SphereGeometry(0.05, 14, 10), SMOKE, new THREE.Matrix4().setPosition(m.x - mr - 0.055, bm.y - 0.28, 0)); H.box(0.05, 0.09, 0.09, BLACK, new THREE.Matrix4().setPosition(m.x - mr - 0.02, bm.y - 0.28, 0));
    out = { sheet: { d: foot * 0.93, hang, at: H.on(x, 0, 0.1), r: rr, parts: 3, slide: 0 }, vang: { d: 0.75, at: V(m.x - mr - 0.02, md + 0.12, 0) }, jib: H.on(jx + 0.1, 0.38, 0.055), kite: V(-L * 0.38, yy + 0.09, w * 0.985), ratchet: H.on(x, 0, 0.09) };
  } else if (s.id === 'j70') {
    const x = bm.x - foot * 0.95, zt = half(x) * 0.62, yt = D(x, zt) + 0.03, r = 0.034, hang = hung(foot * 0.95, r, true); H.box(0.07, 0.035, zt * 2 + 0.1, GEL, new THREE.Matrix4().setPosition(x, yt - 0.018, 0)); H.track(V(x, yt, -zt), V(x, yt, zt), 0.03); H.car(V(x, yt + 0.004, 0), Zx, 0.03, 0.034);
    H.standup(H.on(x + 0.42, 0), 0.042); H.coil(V(x + 0.75, D(x + 0.7, 0.1), 0.3), 0.17, rr, SHEET, 6, V(x + 0.45, D(x, 0) + 0.06, 0)); for (const z of [-1, 1]) { H.cam(H.on(x + 0.12, z * zt, 0), 0.018, 1.57); H.rope([V(x + 0.03, yt + 0.03, z * 0.08), V(x + 0.03, yt + 0.02, z * (zt - 0.05)), H.on(x + 0.2, z * zt, 0.015), H.on(x + 0.45, z * (zt + 0.05), rr)], rr * 0.8, LINE[2]); }
    pit({ org: 0.72, clutch: 0.14, edge: -0.34, n: 3, pitch: 0.075, zc: 0.4 });
    const jx = 0.32, jz = half(0.3) * 0.66;
    for (const z of [-1, 1]) {
      H.track(H.on(jx + 0.4, z * jz), H.on(jx - 0.35, z * jz), 0.026); H.car(H.on(jx, z * jz, 0.004), V(-1, 0, 0), 0.026, 0.03); const w = H.on(-0.12, z * 0.62), f = V(jx - 0.02, H.on(jx, z * jz).y + 0.07, z * jz); H.winch(w, 0.052, { line: JIBSHEET, rr, from: f, to: [V(w.x - 0.1, w.y + 0.05, w.z - z * 0.02), H.on(-0.32, z * 0.6, rr), V(-0.42, D(-0.42, z * 0.5) + 0.2, z * 0.5), H.on(-0.6, z * 0.4, 0.02), H.on(-0.95, z * 0.35, 0.02)], handle: z < 0 ? 0.7 : undefined });
      const kb = V(-L * 0.38, sh.sheer(0.12) + 0.05, z * half(-L * 0.38) * 0.9); H.standup(V(kb.x, D(kb.x, kb.z), kb.z), 0.034); H.lay([[kb.x + 0.04, kb.z], [-1.6, z * half(-1.6) * 0.8], [-0.75, z * half(-0.7) * 0.74]], rr, rope(0xe4dfcf, 3), 0.02); H.standup(H.on(-0.75, z * half(-0.7) * 0.74), 0.03);
      H.cleat(H.on(L * 0.4, z * half(L * 0.4) * 0.6), 0.16, z * 0.35); H.cleat(H.on(-L * 0.46, z * half(-L * 0.46) * 0.86), 0.16);
    }
    // Companionway hatch, compass by the mast, backstay adjuster.
    H.box(0.62, 0.03, 0.52, GEL, new THREE.Matrix4().setPosition(0.02, D(0, 0) + 0.015, 0)); H.box(0.02, 0.4, 0.46, SMOKE, new THREE.Matrix4().setPosition(-0.356, D(-0.3, 0) - 0.24, 0)); H.box(0.05, 0.1, 0.14, BLACK, new THREE.Matrix4().setPosition(m.x - mr - 0.03, bm.y - 0.4, 0)); H.box(0.004, 0.07, 0.11, SMOKE, new THREE.Matrix4().setPosition(m.x - mr - 0.057, bm.y - 0.4, 0));
    { const a = V(-L * 0.485, sh.sheer(0.02), 0), h = V(bm.xHead, top, 0), e = a.clone().lerp(h, 0.1); H.block(e, 0.03, h.clone().sub(a), Zx); H.standup(H.on(-L * 0.485, 0.09), 0.026); H.rope([V(e.x, e.y - 0.02, 0.012), H.on(-L * 0.485, 0.09, 0.06), H.on(-L * 0.42, 0.16, 0.02)], rr * 0.8, LINE[0]); H.rope([V(e.x, e.y - 0.02, -0.012), H.on(-L * 0.485, -0.03, 0.01)], rr * 0.8, LINE[0]); H.cam(H.on(-L * 0.43, 0.15), 0.017); }
    out = { sheet: { d: foot * 0.95, hang, at: V(x, yt + 0.1, 0), r: rr, parts: 4, slide: 0 }, vang: { d: 0.85, at: V(m.x - mr - 0.03, md + 0.14, 0) }, jib: H.on(jx, jz, 0.085), kite: V(-L * 0.38, sh.sheer(0.12) + 0.09, half(-L * 0.38) * 0.9), ratchet: H.on(x + 0.42, 0, 0.09) };
  } else {
    const tx = swan ? -4.3 : -0.62, d = m.x - tx, r = 0.03 * k, hang = hung(d, r, true), zt = swan ? 1.05 : 0.92, yt = D(tx, zt * 0.9); if (!swan) hung(d + 0.35, r * 0.9);
    const w = 0.024 * k, wx = swan ? [-2.6, -3.85, -5.15] : [-2.65, -3.6], wr = swan ? [0.12, 0.145, 0.12] : [0.09, 0.075], jx = swan ? 0.35 : -0.1, jw = swan ? 0.64 : 0.7;
    // Traveller on a beam, with control lines to cleats at its ends.
    if (swan) { H.box(0.14, 0.06, zt * 2 + 0.16, GEL, new THREE.Matrix4().setPosition(tx, yt + 0.03, 0)); H.track(V(tx, yt + 0.06, -zt), V(tx, yt + 0.06, zt), w); H.car(V(tx, yt + 0.065, 0), Zx, w, r); }
    else { const y = D(tx, 0) + 0.04; H.box(0.09, 0.04, zt * 2 + 0.1, WOOD, new THREE.Matrix4().setPosition(tx, y - 0.02, 0)); for (const z of [-1, 1]) H.box(0.09, y - D(tx, z * zt), 0.09, WOOD, new THREE.Matrix4().setPosition(tx, (y + D(tx, z * zt)) / 2, z * zt)); H.track(V(tx, y, -zt), V(tx, y, zt), w); H.car(V(tx, y + 0.004, 0), Zx, w, r); }
    const ty = swan ? yt + 0.06 : D(tx, 0) + 0.04; for (const z of [-1, 1]) { H.rope([V(tx - w, ty + w, z * w * 2.4), V(tx - w * 1.2, ty + w, z * (zt - 0.06)), H.on(tx - 0.16, z * (zt - 0.02), 0.03), H.on(tx - (swan ? 0.42 : 0.24), z * (zt - 0.05), rr)], rr * 0.85, LINE[z > 0 ? 0 : 1]); H.cam(H.on(tx - 0.17, z * (zt - 0.03)), 0.02 * Math.sqrt(k)); }
    if (swan) pit({ org: 1.35, clutch: -1.75, winch: -2.28, edge: -2.62, n: 5, pitch: 0.115, zc: 0.72, wr: 0.105 }); else pit({ org: 0.95, clutch: -1.35, winch: -1.72, edge: -1.98, n: 4, pitch: 0.085, zc: 0.62, wr: 0.07 });
    for (const z of [-1, 1]) {
      const side = (x: number, f: number) => z * half(x) * f, ja = H.on(jx, side(jx, jw)); H.track(H.on(jx + 1.1 * Math.sqrt(k), side(jx + 1.1, jw)), H.on(jx - 0.7 * Math.sqrt(k), side(jx - 0.7, jw)), w); H.car(V(ja.x, ja.y + 0.004, ja.z), V(-1, 0, 0), w, r);
      // Genoa sheet: car, foot block, primary winch, tail down into the cockpit.
      const p = H.on(wx[0], side(wx[0], 0.74)), sheet = [V(ja.x - 0.02, ja.y + r * 2.2, ja.z), H.on(jx - 1.0, side(jx - 1, jw + 0.03), 0.05), V(p.x + wr[0] * 1.4, p.y + wr[0] * 0.55, p.z + z * wr[0])]; H.rope(sheet.slice(0, 2).concat([sheet[2]]), rr * 1.15, JIBSHEET);
      const well = (x: number) => H.on(x, side(x, swan ? 0.52 : 0.5), rr); H.winch(p, wr[0], { line: JIBSHEET, rr: rr * 1.15, from: sheet[2], to: [V(p.x - wr[0] * 1.2, p.y + wr[0] * 1.3, p.z - z * wr[0]), H.on(p.x - wr[0] * 1.6, p.z - z * wr[0] * 1.8, rr), well(p.x - 0.22), well(p.x - 0.4)], handle: z > 0 ? 2.8 : undefined }); { const c = well(p.x - 0.62); H.coil(c, 0.15 * Math.sqrt(k), rr * 1.15, JIBSHEET, 6, well(p.x - 0.4)); }
      // Kite sheet: quarter block to the secondary.
      const q = H.on(wx[1], side(wx[1], 0.74)), kb = H.on(-L * 0.38 - (swan ? 0.6 : 0.4), side(-L * 0.38, 0.9)); H.standup(kb, r * 1.1); const kf = V(q.x - wr[1] * 1.4, q.y + wr[1] * 0.55, q.z + z * wr[1]), ks = rope(0xe4dfcf, 3); H.rope([V(kb.x, kb.y + r * 2.8, kb.z), H.on((kb.x + q.x) / 2, side((kb.x + q.x) / 2, 0.84), 0.05), kf], rr, ks); H.winch(q, wr[1], { line: ks, rr, from: kf, to: [V(q.x + wr[1] * 1.2, q.y + wr[1] * 1.2, q.z - z * wr[1]), H.on(q.x + wr[1] * 1.5, q.z - z * wr[1] * 1.8, rr), well(q.x + 0.25)] });
      if (swan) H.winch(H.on(wx[2], side(wx[2], 0.74)), wr[2], { handle: z < 0 ? 0.4 : undefined });
      // Mooring cleats and their fairleads.
      for (const x of [L * 0.42, L * 0.06, -L * 0.455]) { H.cleat(H.on(x, side(x, 0.9)), 0.2 * Math.sqrt(k), z * (x > L * 0.3 ? 0.3 : 0)); }
      // Runner of the furling line or, on the racer, the tack line, through eyes along the rail.
      if (z < 0) { const xs = [L * 0.4, L * 0.25, L * 0.1, -L * 0.06, -L * 0.2]; for (const x of xs) H.padeye(H.on(x, side(x, 0.86)), 0.012 * Math.sqrt(k), 1.57); H.lay([[s.jib!.x - 0.1, -0.08], ...xs.map((x): [number, number] => [x, side(x, 0.86)]), [wx[1] + 0.35, side(wx[1], 0.84)]], rr * 0.85, LINE[1], 0.022); H.cam(H.on(wx[1] + 0.4, side(wx[1], 0.84)), 0.02); }
      // Handrails on the roof.
      const x0 = swan ? -2.2 : -0.35, x1 = swan ? 1.4 : 1.55, zr = swan ? 1.02 : 0.98, n = 4; for (let i = 0; i <= n; i++) { const x = lerp(x0, x1, i / n); H.rod(H.on(x, z * zr, 0), H.on(x, z * zr, 0.055), 0.013, swan ? CHROME : WOOD); if (i) H.rod(H.on(lerp(x0, x1, (i - 1) / n), z * zr, 0.06), H.on(x, z * zr, 0.06), 0.015, swan ? CHROME : WOOD); }
    }
    // Companionway: garage, hatch, washboards, instruments either side.
    { const e = swan ? -2.64 : -2.015, y = D(e + 0.1, 0), sole = D(e - 0.3, 0), h = y - sole; H.box(0.03, h - 0.24, 0.66, swan ? SMOKE : WOOD, new THREE.Matrix4().setPosition(e - 0.014, sole + 0.22 + (h - 0.24) / 2, 0)); for (const z of [-1, 1]) H.box(0.05, h - 0.2, 0.045, WOOD, new THREE.Matrix4().setPosition(e - 0.02, sole + 0.2 + (h - 0.2) / 2, z * 0.35)); if (!swan) for (const q of [0.33, 0.62]) H.box(0.008, 0.008, 0.62, BLACK, new THREE.Matrix4().setPosition(e - 0.031, sole + 0.22 + (h - 0.24) * q, 0)); H.box(0.75, 0.035, 0.74, swan ? GEL : SMOKE, new THREE.Matrix4().setPosition(e + 0.36, y + 0.02, 0));
      if (swan) for (let i = 0; i < 4; i++) { const z = (i - 1.5) * 0.24; H.box(0.05, 0.17, 0.2, BLACK, new THREE.Matrix4().setPosition(m.x - mr - 0.03, bm.y - 0.42 - (i > 1 ? 0.2 : 0), (i % 2 ? 1 : -1) * 0.105)); void z; } else for (const i of [0, 1, 2]) { const M = new THREE.Matrix4().setPosition(e - 0.012, y - 0.2, 0.5 + i * 0.13); H.box(0.016, 0.11, 0.11, BLACK, M); H.put(new THREE.CylinderGeometry(0.042, 0.042, 0.006, 16).rotateZ(Math.PI / 2).translate(-0.01, 0, 0), SMOKE, M); } }
    // Compass and engine lever on the binnacles.
    { const wh = wheelAt(s, (st) => sh.sheer(st)); for (const z of wh.z ? [-wh.z, wh.z] : [0]) { const y = wh.y + 0.0; H.put(new THREE.SphereGeometry(0.075, 16, 10, 0, 7, 0, Math.PI / 2), SMOKE, new THREE.Matrix4().setPosition(wh.x + 0.13, y + 0.02, z)); H.put(new THREE.CylinderGeometry(0.085, 0.09, 0.03, 18), CHROME, new THREE.Matrix4().setPosition(wh.x + 0.13, y + 0.01, z)); H.rod(V(wh.x + 0.14, y - 0.1, z + 0.1), V(wh.x + 0.18, y + 0.06, z + 0.13), 0.008, CHROME); H.put(new THREE.SphereGeometry(0.02, 8, 6), RED, new THREE.Matrix4().setPosition(wh.x + 0.18, y + 0.06, z + 0.13)); } }
    // Forestay foot, bow roller, windlass, anchor.
    { const jx0 = s.jib!.x + 0.03, y = D(jx0, 0); H.rod(V(jx0, y + 0.02, 0), V(jx0 - 0.02, y + 0.05, 0), 0.02, CHROME); H.put(new THREE.CylinderGeometry(0.055 * k, 0.06 * k, 0.07 * k, 18), BLACK, new THREE.Matrix4().setPosition(jx0 - 0.03, y + 0.13, 0)); H.put(new THREE.CylinderGeometry(0.066 * k, 0.066 * k, 0.012, 18), CHROME, new THREE.Matrix4().setPosition(jx0 - 0.03, y + 0.13 + 0.042 * k, 0)); H.put(new THREE.CylinderGeometry(0.066 * k, 0.066 * k, 0.012, 18), CHROME, new THREE.Matrix4().setPosition(jx0 - 0.03, y + 0.13 - 0.036 * k, 0)); }
    if (!swan) {
      const x = L * 0.485, y = D(x, 0); H.box(0.42, 0.02, 0.12, CHROME, new THREE.Matrix4().setPosition(x, y + 0.03, 0.12)); H.rod(V(x + 0.2, y + 0.04, 0.07), V(x + 0.2, y + 0.04, 0.17), 0.028, BLACK); H.rod(V(x - 0.35, y + 0.07, 0.12), V(x + 0.24, y + 0.06, 0.12), 0.014, SATIN); for (const z of [-1, 1]) { const g = new THREE.BufferGeometry(), p = V(x + 0.02, y - 0.3, 0.12), q = V(x + 0.3, y + 0.03, 0.12), w = V(x + 0.27, y - 0.12, 0.12 + z * 0.13); g.setAttribute('position', new THREE.Float32BufferAttribute([p, w, q].flatMap((v) => v.toArray()), 3)); g.computeVertexNormals(); H.put(g, SATIN); H.rod(p, w, 0.008, SATIN); H.rod(w, q, 0.008, SATIN); } H.rod(V(x + 0.24, y + 0.06, 0.12), V(x + 0.2, y - 0.1, 0.12), 0.013, SATIN);
      const a = 4.55, ay = D(a, 0.1); H.box(0.24, 0.1, 0.2, GEL, new THREE.Matrix4().setPosition(a, ay + 0.05, 0.12)); H.put(new THREE.CylinderGeometry(0.055, 0.075, 0.13, 16), CHROME, new THREE.Matrix4().setPosition(a, ay + 0.16, 0.12)); H.rope([V(a + 0.05, ay + 0.11, 0.12), V((a + x) / 2, ay + 0.03, 0.12), V(x - 0.34, y + 0.07, 0.12)], 0.012, SATIN);
      // Horseshoe buoy on the pushpit.
      H.put(new THREE.TorusGeometry(0.2, 0.055, 8, 20, 4.4).rotateZ(-0.63 - Math.PI / 2 + 1.57).rotateY(Math.PI / 2), { c: 0xe8b51c, r: 0.7, m: 0 }, new THREE.Matrix4().setPosition(-L * 0.47 - 0.05, sh.sheer(0.03) + 0.42, half(-L * 0.47) * 0.62));
      H.hank(V(-L * 0.47 - 0.02, sh.sheer(0.03) + 0.6, -half(-L * 0.47) * 0.62), 0.42, 0.008, rope(0x1d3f7a), V(-1, 0, 0));
    } else {
      // Coffee grinder in the middle of the cockpit.
      const x = -3.35, y = D(x, 0); H.rod(V(x, y, 0), V(x, y + 0.86, 0), 0.075, GEL, 0.055, 14); H.put(new THREE.CylinderGeometry(0.11, 0.13, 0.03, 16), SATIN, new THREE.Matrix4().setPosition(x, y + 0.015, 0)); H.rod(V(x, y + 0.86, -0.12), V(x, y + 0.86, 0.12), 0.05, CHROME, 0.05, 14); for (const z of [-1, 1]) { const e = V(x + z * 0.17, y + 0.86 + z * 0.16, z * 0.14); H.rod(V(x, y + 0.86, z * 0.14), e, 0.018, CHROME, 0.014); H.rod(e, V(e.x, e.y, z * 0.44), 0.02, BLACK); }
      H.coil(V(-3.0, D(-3, 0.6), -0.62), 0.24, rr, HAL[2], 7); H.coil(V(-3.05, D(-3, 0.6), 0.55), 0.22, rr, LINE[1], 6);
    }
    // Reefing lines at the leech end of the boom.
    for (let i = 0; i < s.reefs; i++) { const d0 = foot * (0.86 - i * 0.13); B.rope([V(-foot * 1.05, 0.01, (i ? 1 : -1) * bh * 0.5), V(-foot * 1.0, by + 0.02, (i ? 1 : -1) * bh * 0.75), V(-d0, by * 0.7, (i ? 1 : -1) * (bh + 0.012)), V(-d0 + 0.02, -by, (i ? 1 : -1) * bh * 0.2)], rr * 0.9, i ? HAL[2] : HAL[1]); }
    B.rope([V(-d - 0.35, -bh - 0.05, 0), V(-d * 0.6, -bh - 0.015, 0), V(-0.4, -bh - 0.012, 0), V(-0.04, -bh - 0.06, 0)], rr, SHEET); H.rope([V(m.x - mr - 0.03, bm.y - 0.12, 0), V(m.x - mr - 0.03, md + 0.08, 0.02)], rr, SHEET);
    out = { sheet: { d, hang, at: V(tx, ty + w + r * 1.8, 0), r: rr, parts: 4, slide: 0 }, vang: { d: foot * 0.27, at: V(m.x - mr - 0.02, md + 0.1 * k, 0) }, jib: H.on(jx, half(jx) * jw, w + r * 2.2), kite: H.on(-L * 0.38 - (swan ? 0.6 : 0.4), half(-L * 0.38) * 0.9, r * 2.4) };
  }
  // Bottle screws on the shrouds and the stays; chain plates.
  if (s.jib) { const cx = m.x - 0.12 - L * 0.012; for (const z of [-1, 1]) { const c = V(cx, sh.sheer(S(m.x)), z * half(m.x) * 0.93); H.box(0.05 * k, 0.05 * k, 0.012, CHROME, new THREE.Matrix4().setPosition(c.x, c.y + 0.01, c.z)); H.turnbuckle(c, V(m.x, m.deckY + m.height * (swan ? 0.23 : big ? 0.31 : 0.46), z * half(m.x) * 0.8), 0.9 * k); if (big) { H.turnbuckle(V(c.x - 0.09, c.y, c.z), V(m.x, m.deckY + m.height * 0.25, 0), 0.8 * k); } } if (big) H.turnbuckle(V(-L * 0.485, sh.sheer(0.02), 0), V(bm.xHead, top, 0), 0.9 * k); }
  // Vang bail under the boom, block at the mast foot.
  B.box(0.06 * k, 0.02 * k, bh * 1.3, CHROME, new THREE.Matrix4().setPosition(-out.vang.d, -bh * 0.95, 0)); if (!big) { B.block(V(-out.vang.d + 0.03, -bh - 0.035 * k, 0), 0.018 * k, V(0, 1, 0), Zx, { double: true, ring: false }); H.block(V(out.vang.at.x + 0.005, out.vang.at.y - 0.02 * k, 0), 0.018 * k, X.clone().multiplyScalar(1), Zx, { double: true, ring: false }); }
  const g: Gear = { ...out, deck: H.build(), boom: B.build() }; done.set(s.id, g); return g;
}

let mothGear: { deck: THREE.BufferGeometry; boom: THREE.BufferGeometry } | null = null;
/** The little there is on a Moth: ratchet, sheet blocks, vang lever, control lines out to the racks. */
export function mothFittings(s: BoatSpec, sh: HullShape, rackY: (z: number) => number) {
  if (mothGear) return mothGear; const D = deckAt(sh, []), H = new Hardware(D), B = new Hardware(), f = s.main.foot, m = s.mast, L = s.hull.loa, w = s.wingBeam! / 2, xs = clamp(m.x - f * 0.86, -L * 0.45, 0), rr = 0.0035;
  H.standup(H.on(-0.35, 0, 0.02), 0.028); H.standup(H.on(xs, 0), 0.02, Zx, true); H.padeye(H.on(L * 0.45, 0), 0.012); H.lay([[xs + 0.03, 0.02], [-0.8, 0.03], [-0.38, 0.0]], rr, SHEET, 0.03);
  for (const z of [-1, 1]) {
    const f1 = z > 0 ? LINE[0] : LINE[1]; H.block(V(m.x - 0.06, m.deckY + 0.03, z * 0.035), 0.012, V(0, -1, 0), Zx, { ring: false }); H.lay([[m.x - 0.06, z * 0.035], [0.35, z * 0.07], [0.12, z * 0.1]], rr * 0.8, f1, 0.012);
    const o = (q: number) => V(0.05 - q * 0.05, lerp(D(0.05, 0), rackY(w), q) + 0.045, z * lerp(0.1, w * 0.95, q)); H.rope([o(0), o(0.35), o(0.7), o(1)], rr * 0.8, f1); H.cam(V(0.0, rackY(w) + 0.03, z * w * 0.93), 0.011, Math.PI / 2, f1 === LINE[0] ? RED : GREY); H.rope([o(1), V(-0.1, rackY(w) + 0.04, z * w * 0.97), V(-0.28, rackY(w) + 0.035, z * w * 0.9)], rr * 0.8, f1);
    H.turnbuckle(V(0.32, rackY(w), z * w), V(m.x, m.deckY + m.height * 0.66, 0), 0.5);
  }
  B.block(V(-f * 0.86, -0.065, 0), 0.02, V(0, 1, 0), Zx, { double: true }); B.block(V(-f * 0.3, -0.055, 0), 0.016); B.box(0.04, 0.012, 0.05, CHROME, new THREE.Matrix4().setPosition(-f * 0.24, -0.03, 0)); B.block(V(-f * 1.0, 0.045, 0), 0.013, V(0, -1, 0), Zx, { ring: false });
  B.rope([V(-f * 0.98, 0.05, 0), V(-f * 0.7, 0.018, 0.028), V(-f * 0.2, 0.01, 0.034)], rr * 0.8, LINE[3]); B.cam(V(-f * 0.2, 0.0, 0.032), 0.009);
  return mothGear = { deck: H.build(), boom: B.build() };
}
