import * as THREE from 'three';
import { MASTS, YARDS, setAt } from '../sim/barque.ts';
import { braceOf, type BoatSim, type SailState } from '../sim/boat.ts';
import { DEG, clamp, lerp, mulberry, smooth } from '../sim/math.ts';
import { V } from './boatParts.ts';
import { clothMaterial } from './boatModel.ts';
import { quality } from './assets.ts';
import { BUFF, GILT, IRON, WHITE, type BarqueShape } from './barqueHull.ts';
import { Hardware } from './hardware.ts';

/**
 * Masts, yards, wire and cloth of the barque. Whatever swings hangs in a slot: a turn about a mast and a height, handed to the
 * vertex shader, so all yards are one draw call and all lines another, and braces follow their yards without any work.
 */
type MastId = keyof typeof MASTS;
export const SLOT = { fore: 1, main: 6, boom: 11, lower: 12, upper: 13, clewF: 14, clewM: 15, n: 16 };
/** Mast centre at a height. */
export const mastX = (m: MastId, y: number) => { const q = MASTS[m]; return q.x - (q.rake * (y - 4)) / (q.top - 4); };
/** How far the yards hang in front of the mast. */
const TRUSS = 0.62;
const BOOM = { y: 8.4, len: 13.6 }, GAFF = [{ y: 16.4, len: 10.4, up: 0.36 }, { y: 23.8, len: 8.2, up: 0.5 }];
export const gaffPoint = (i: number, t: number): [r: number, y: number] => { const g = GAFF[i]; return [g.len * t * Math.cos(g.up), g.y + g.len * t * Math.sin(g.up)]; };
const sprit = (x: number) => 7.35 + (x - 37) * 0.285;

export const slotUniform = () => ({ value: Array.from({ length: SLOT.n }, () => new THREE.Vector4()) });
export type Slots = ReturnType<typeof slotUniform>;
/** x mast, y turn, z height, w how much of a furled sail lies on the yard. */
const SLOTS = `uniform vec4 uSl[${SLOT.n}];
  vec3 slotTurn(vec3 r, float s){ float a = uSl[int(s + 0.5)].y, c = cos(a), n = sin(a); return vec3(c * r.x + n * r.z, r.y, c * r.z - n * r.x); }
  vec3 slotAt(vec3 p, float s){ vec4 q = uSl[int(s + 0.5)]; p.x -= q.x; p = slotTurn(p, s); return p + vec3(q.x, q.z, 0.0); }
`;

// --- spars
/** Masts, tops and bowsprit: they stand still and share the paint of the deck gear. */
export function masts(sh: BarqueShape): THREE.BufferGeometry {
  const H = new Hardware(), hi = quality.high, seg = hi ? 14 : 8, P = (m: MastId, y: number, dx = 0) => V(mastX(m, y) + dx, y, 0);
  for (const m of ['fore', 'main', 'mizzen'] as const) {
    const k = m === 'mizzen' ? 0.86 : 1, top = MASTS[m].top, y0 = sh.deck(MASTS[m].x) - 0.2, t1 = 17.4 * (m === 'mizzen' ? 0.95 : 1), t2 = m === 'mizzen' ? 27 : 30;
    H.rod(P(m, y0), P(m, t1 + 1.6), 0.4 * k, BUFF, 0.34 * k, seg); H.rod(P(m, t1 + 1.2), P(m, t1 + 1.75), 0.38 * k, WHITE, 0.36 * k, seg); H.rod(P(m, t1 - 1.5, 0.42), P(m, t2 + 1.4, 0.32), 0.29 * k, BUFF, 0.22 * k, seg); H.rod(P(m, t1 - 1.5, 0.42), P(m, t1 + 1.75, 0.42), 0.3 * k, WHITE, 0.3 * k, seg);
    H.rod(P(m, t2 - 1.2, 0.05), P(m, top - 1.5, 0.05), 0.19 * k, BUFF, 0.11 * k, seg); H.rod(P(m, t2 - 1.2, 0.05), P(m, t2 + 1.45, 0.05), 0.2 * k, WHITE, 0.19 * k, seg); H.rod(P(m, top - 1.5, 0.05), P(m, top, 0.05), 0.11 * k, WHITE, 0.07 * k, seg); H.put(new THREE.SphereGeometry(0.14, 10, 8).scale(1, 0.6, 1).translate(mastX(m, top) + 0.05, top + 0.05, 0), GILT);
    for (const y of hi ? [6.5, 9, 11.5, 14, 21, 24, 27] : [9, 14, 24]) if (y < t2) H.rod(P(m, y, y > t1 ? 0.38 : 0), P(m, y + 0.12, y > t1 ? 0.38 : 0), (y > t1 ? 0.3 : 0.41) * k, IRON, undefined, seg);
    // Top: a half-round platform on trestle trees, with its rail.
    const plan = new THREE.Shape(); plan.moveTo(-1.35, -1.75 * k); plan.lineTo(0.35, -1.75 * k); plan.quadraticCurveTo(1.5, -1.2 * k, 1.6, 0); plan.quadraticCurveTo(1.5, 1.2 * k, 0.35, 1.75 * k); plan.lineTo(-1.35, 1.75 * k); plan.closePath();
    H.put(new THREE.ExtrudeGeometry(plan, { depth: 0.12, bevelEnabled: false, curveSegments: 6 }).rotateX(Math.PI / 2).translate(mastX(m, t1), t1 + 0.12, 0), WHITE); for (const z of [-0.45, 0.45]) H.box(2.6, 0.24, 0.12, WHITE, new THREE.Matrix4(), mastX(m, t1) + 0.1, t1 - 0.12, z);
    for (const z of [-1, -0.33, 0.33, 1]) H.rod(V(mastX(m, t1) - 1.3, t1 + 0.1, z * 1.65 * k), V(mastX(m, t1) - 1.3, t1 + 1.1, z * 1.65 * k), 0.03, WHITE, 0.03, 4); H.rod(V(mastX(m, t1) - 1.3, t1 + 1.1, -1.65 * k), V(mastX(m, t1) - 1.3, t1 + 1.1, 1.65 * k), 0.035, WHITE, undefined, 4);
    // Crosstrees.
    for (const x of [-0.7, 0.35]) H.box(0.12, 0.14, 2.3 * k, WHITE, new THREE.Matrix4(), mastX(m, t2) + x, t2, 0); for (const z of [-0.26, 0.26]) H.box(1.5, 0.16, 0.1, WHITE, new THREE.Matrix4(), mastX(m, t2) - 0.1, t2 - 0.12, z);
  }
  H.rod(V(34.5, sprit(34.5), 0), V(41.2, sprit(41.2), 0), 0.34, BUFF, 0.3, seg); H.rod(V(41.2, sprit(41.2), 0), V(48.4, sprit(48.4), 0), 0.3, BUFF, 0.13, seg); H.rod(V(48.2, sprit(48.2), 0), V(48.75, sprit(48.75), 0), 0.13, WHITE, 0.1, seg); for (const x of [41.2, 44.8]) H.rod(V(x, sprit(x), 0), V(x + 0.14, sprit(x + 0.14), 0), 0.31, IRON, undefined, seg);
  H.rod(V(41.4, sprit(41.4), 0), V(41.1, sprit(41.4) - 2.3, 0), 0.08, BUFF, 0.05, 6);
  return H.build();
}

/** Yards, boom and gaffs, each vertex tagged with its slot; the furled sails lie on top and swell with the slot's w. */
export function yards(): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], tag: number[] = [], idx: number[] = [], c = new THREE.Color(), hi = quality.high, rnd = mulberry(3);
  /** Spar along z or -x through given radii; `furl` marks cloth that only shows when the sail is in. */
  const spar = (slot: number, axis: 'z' | 'x', at: (t: number) => [number, number, number], rad: (t: number) => number, n: number, seg: number, color: number, furl = 0, ends?: number) => {
    const b = pos.length / 3; for (let i = 0; i <= n; i++) for (let j = 0; j <= seg; j++) {
      const t = i / n, a = (j / seg) * Math.PI * 2, q = at(t), r = i === 0 || i === n ? rad(t) * 0.35 : rad(t), ca = Math.cos(a), sa = Math.sin(a); c.setHex(ends !== undefined && (t < 0.045 || t > 0.955) ? ends : color);
      if (axis === 'z') { pos.push(q[0] + ca * r, q[1] + sa * r, q[2]); nor.push(ca, sa, 0); } else { pos.push(q[0], q[1] + sa * r, q[2] + ca * r); nor.push(0, sa, ca); }
      col.push(c.r, c.g, c.b); tag.push(slot, furl ? q[1] : 0, furl, furl ? q[0] : 0);
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < seg; j++) { const a = b + i * (seg + 1) + j, d = a + seg + 1; if (axis === 'z') idx.push(a, d, a + 1, d, d + 1, a + 1); else idx.push(a, a + 1, d, d, a + 1, d + 1); }
  };
  for (const [m, base] of [['fore', SLOT.fore], ['main', SLOT.main]] as const) YARDS.forEach((q, i) => {
    const x = mastX(m, q.y) + TRUSS, s = base + i, r = 0.0125 * q.half * 1.95, seg = hi ? 10 : 6;
    spar(s, 'z', (t) => [x, q.y, (t * 2 - 1) * q.half], (t) => r * lerp(1, 0.46, Math.pow(Math.abs(t * 2 - 1), 1.6)), 12, seg, BUFF.c, 0, 0xf0efe8);
    // Truss or parrel to the mast.
    spar(s, 'x', (t) => [x - 0.62 * t, q.y, 0], () => r * 0.8, 1, 6, 0x24272a);
    // Furled sail: a long roll, thickest at the bunt, pinched by its gaskets.
    const n = hi ? 44 : 22, bulk = 0.16 + 0.016 * q.drop, j = Array.from({ length: n + 1 }, () => rnd());
    spar(s, 'z', (t) => [x + 0.1, q.y + r * 0.8 + 0.06, (t * 2 - 1) * q.half * 0.93], (t) => { const e = Math.abs(t * 2 - 1), k = Math.round(t * n); return bulk * (1 - 0.45 * e) * (k % 4 === 0 ? 0.72 : 0.95 + 0.14 * j[k]) * (1 + 0.35 * Math.exp(-((e / 0.12) ** 2))); }, n, hi ? 9 : 6, 0xe4dfce, 1);
  });
  const mz = (y: number) => mastX('mizzen', y) - 0.45;
  spar(SLOT.boom, 'x', (t) => [mz(BOOM.y) - t * (BOOM.len + 0.7), BOOM.y + 0.35 * t, 0], (t) => 0.2 - 0.08 * Math.abs(t - 0.45), 6, hi ? 10 : 6, BUFF.c, 0);
  for (const i of [0, 1]) spar(i ? SLOT.upper : SLOT.lower, 'x', (t) => { const [r, y] = gaffPoint(i, t * 1.05); return [mz(GAFF[i].y) - r, y, 0]; }, (t) => 0.15 - 0.05 * t, 5, hi ? 8 : 5, BUFF.c, 0);
  const g = new THREE.BufferGeometry(); for (const [n, a, k] of [['position', pos, 3], ['normal', nor, 3], ['color', col, 3], ['aTag', tag, 4]] as const) g.setAttribute(n, new THREE.Float32BufferAttribute(a, k)); g.setIndex(idx); return g;
}
const place = (s: THREE.WebGLProgramParametersWithUniforms) => {
  s.vertexShader = `attribute vec4 aTag; ${SLOTS}\n` + s.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = position; if (aTag.z > 0.5) transformed.xy = mix(vec2(aTag.w, aTag.y - 0.25), position.xy, uSl[int(aTag.x + 0.5)].w); transformed = slotAt(transformed, aTag.x);`)
    .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = slotTurn(objectNormal, aTag.x);');
};
/** Paint for the yards and the depth pass that throws their shadow. */
export function yardMaterials(sl: Slots): [THREE.MeshStandardMaterial, THREE.MeshDepthMaterial] {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }), d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  for (const q of [m, d]) { q.onBeforeCompile = (s) => { s.uniforms.uSl = sl; place(s); }; q.customProgramCacheKey = () => 'barqueyards'; }
  return [m, d];
}

// --- wire and rope
const WIRE = 0x1d1f21, HEMP = 0xa58f63;
/** Standing and running rigging as straight pieces: end points, their slots, half width and colour. */
export function lines(sh: BarqueShape): THREE.BufferGeometry {
  const P: number[] = [], Q: number[] = [], S: number[] = [], C: number[] = [], idx: number[] = [], c = new THREE.Color(), hi = quality.high; type E = [THREE.Vector3, number?];
  const line = (a: E, b: E, r: number, color = WIRE) => { const k = P.length / 3; c.setHex(color); for (const [o, e, sd] of [[a, b, 1], [a, b, -1], [b, a, -1], [b, a, 1]] as const) { P.push(o[0].x, o[0].y, o[0].z); Q.push(e[0].x, e[0].y, e[0].z); S.push(o[1] ?? 0, e[1] ?? 0, sd * (o === a ? 1 : -1) * r * 0.72, o === a ? 1 : -1); C.push(c.r, c.g, c.b); } idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); };
  /** Hanging rope in a few pieces. */
  const slack = (a: E, b: E, sag: number, r: number, color = HEMP, n = 5) => { let p = a; for (let i = 1; i <= n; i++) { const t = i / n, q = a[0].clone().lerp(b[0], t); q.y -= sag * 4 * t * (1 - t); const e: E = [q, a[1]]; line(p, i === n ? b : e, r, color); p = e; } };
  const M = (m: MastId, y: number, dx = 0, z = 0) => V(mastX(m, y) + dx, y, z);
  for (const m of ['fore', 'main', 'mizzen'] as const) {
    const k = m === 'mizzen' ? 0.86 : 1, t1 = 17.4 * (m === 'mizzen' ? 0.95 : 1), t2 = m === 'mizzen' ? 27 : 30, top = MASTS[m].top, n = m === 'mizzen' ? 5 : 6, X0 = MASTS[m].x;
    for (const sd of [-1, 1]) {
      const chain = (dx: number) => { const x = X0 + dx, y = sh.rail(x); return V(x, y + 0.1, sd * (sh.at(x, y) - 0.05)); };
      // Lower shrouds with ratlines, futtocks, topmast shrouds with ratlines, topgallant shrouds.
      const foot = Array.from({ length: n }, (_, i) => chain(-0.35 - i * 0.78)), head = foot.map((_, i) => M(m, t1 - 0.3, -0.1 - i * 0.05, sd * 0.36)); foot.forEach((f, i) => { line([f], [head[i]], 0.026); line([f], [V(f.x, f.y + 0.7, f.z).lerp(head[i], 0.02)], 0.05, 0x2b2a27); });
      const rat = (f: THREE.Vector3[], h: THREE.Vector3[], step: number, from: number) => { const L = f[0].distanceTo(h[0]); for (let s = from; s < L - 0.6; s += step) for (let i = 0; i < f.length - 1; i += hi ? 1 : f.length - 1) line([f[i].clone().lerp(h[i], s / L)], [f[hi ? i + 1 : f.length - 1].clone().lerp(h[hi ? i + 1 : f.length - 1], s / L)], 0.011, 0x33302a); };
      rat(foot, head, hi ? 0.42 : 0.62, 1.2);
      const tf = Array.from({ length: 4 }, (_, i) => M(m, t1 + 0.12, -0.1 - i * 0.38, sd * 1.72 * k)), th = tf.map((_, i) => M(m, t2 - 0.3, 0.2 - i * 0.05, sd * 0.25)); tf.forEach((f, i) => { line([f], [th[i]], 0.02); line([f], [M(m, t1 - 1.7, -0.05 - i * 0.04, sd * 0.36)], 0.02); }); rat(tf, th, hi ? 0.42 : 0.62, 0.5);
      const gf = [0, 1, 2].map((i) => M(m, t2 + 0.05, 0.2 - i * 0.45, sd * 1.12 * k)), gh = gf.map((_, i) => M(m, top - (m === 'mizzen' ? 5 : 7), 0.05 - i * 0.03, sd * 0.13)); gf.forEach((f, i) => line([f], [gh[i]], 0.016)); if (hi) rat(gf, gh, 0.42, 0.5);
      // Backstays.
      const b0 = -0.35 - n * 0.78 - 0.5; [t1 + 9, t2 - 0.4, t2 + 5, top - 6.8, top - 2.2].forEach((y, i) => { if (m === 'mizzen' && i === 2) return; line([chain(b0 - i * 0.72)], [M(m, y, 0, sd * 0.12)], 0.022); });
      // Pendant tackle and signal halyards.
      if (hi) line([chain(b0 - 3.4)], [M(m, t2, -0.6, sd * 1)], 0.008, HEMP);
    }
  }
  // --- stays
  const deck = (x: number) => sh.deck(x) + 0.15; const stay = (a: THREE.Vector3, b: THREE.Vector3, r = 0.026) => line([a], [b], r);
  for (const z of [-0.18, 0.18]) stay(V(36.4, deck(36.4), z), M('fore', 17.1, 0.3, z), 0.03);
  for (const [x, y] of HEADSTAYS) stay(V(x, sprit(x) + 0.15, 0), M('fore', y, 0.25));
  for (const [a, b, y0, y1, dx] of BETWEEN) stay(M(a, y0, dx), M(b, y1, 0.25), 0.022);
  stay(V(16.8, deck(16.8), 0), M('main', 17.1, 0.35), 0.03); stay(V(-4.4, deck(-4.4) + 1.2, 0), M('mizzen', 16.2, 0.3), 0.03);
  // --- bowsprit: bobstays, guys and the net
  stay(V(41.2, sprit(41.2) - 0.3, 0), V(35.6, 1.2, 0), 0.045); stay(V(48.3, sprit(48.3) - 0.1, 0), V(41.1, sprit(41.4) - 2.3, 0), 0.03); stay(V(41.1, sprit(41.4) - 2.3, 0), V(35.9, 1.9, 0), 0.035);
  for (const sd of [-1, 1]) {
    const z0 = 1.75, xa = 37.2, ya = sh.rail(xa) + 0.05, A = V(xa, ya, sd * sh.at(xa, sh.rail(xa))), B = V(48.3, sprit(48.3), sd * 0.1); stay(A, B, 0.025); stay(V(34, sh.rail(34) - 0.4, sd * sh.at(34, sh.rail(34) - 0.4)), V(41.2, sprit(41.2), sd * 0.2), 0.03);
    const edge = (t: number) => { const p = A.clone().lerp(B, t); p.z = sd * lerp(z0 * 0.75, 0.12, t); p.y = lerp(sprit(p.x), p.y, 0.6) - 0.35 * Math.sin(Math.PI * Math.min(1, t * 1.1)); return p; }, mid = (t: number) => { const x = lerp(xa, 48.3, t); return V(x, sprit(x) - 0.45, 0); }, N = hi ? 26 : 13, K = hi ? 5 : 3;
    for (let i = 0; i <= N; i++) line([mid(i / N)], [edge(i / N)], 0.008, 0x57544c); for (let j = 1; j <= K; j++) for (let i = 0; i < N; i += 2) line([mid(i / N).lerp(edge(i / N), j / K)], [mid((i + 2) / N > 1 ? 1 : (i + 2) / N).lerp(edge(Math.min(1, (i + 2) / N)), j / K)], 0.008, 0x57544c);
  }
  // --- gear of the yards
  for (const [m, base] of [['fore', SLOT.fore], ['main', SLOT.main]] as const) YARDS.forEach((q, i) => {
    const s = base + i, x = mastX(m, q.y) + TRUSS;
    for (const sd of [-1, 1]) {
      const arm = V(x, q.y, sd * q.half * 0.965);
      // Lifts, footropes with stirrups, jackstay.
      line([arm.clone().setY(q.y + 0.1), s], [M(m, Math.min(q.y + 3.6 + i * 0.1, MASTS[m].top - 0.8), 0.1, sd * 0.2)], 0.013); const stir = hi ? 5 : 3; let p = V(x - 0.12, q.y - 0.1, sd * q.half * 0.94);
      for (let j = 1; j <= stir; j++) { const e = V(x - 0.16, q.y - 0.92, sd * q.half * lerp(0.94, 0.03, j / stir)), w = p.clone().lerp(e, 0.5); w.y = Math.min(p.y, e.y) - 0.12; if (j === 1) w.y = q.y - 0.8; line([p, s], [w, s], 0.012, 0x33302a); line([w, s], [e, s], 0.012, 0x33302a); line([e, s], [V(e.x + 0.12, q.y, e.z), s], 0.01, 0x33302a); p = e; }
      line([V(x + 0.05, q.y + 0.28, 0), s], [V(x + 0.05, q.y + 0.2, sd * q.half * 0.95), s], 0.014, 0x33302a);
      // Braces run aft: to the next mast from aloft, to the rail from below.
      const next = m === 'fore' ? 'main' : 'mizzen', to = i < 2 ? (() => { const bx = MASTS[m].x - (m === 'fore' ? 20 + i * 1.2 : 15 + i * 1.3), y = sh.rail(bx); return V(bx, y + 0.1, sd * (sh.at(bx, y) - 0.1)); })() : M(next, Math.min(q.y - (m === 'fore' ? 3.2 : 5.5), MASTS[next].top - 3), 0.3, sd * 0.3); for (const o of i < 2 ? [-0.16, 0.16] : [0]) line([arm, s], [V(to.x, to.y + o, to.z), 0], 0.013, HEMP);
      if (i === 0) { const cl = V(x + 0.15, q.y - q.drop, sd * q.foot * 0.99), cs = m === 'fore' ? SLOT.clewF : SLOT.clewM, r = (dx: number) => { const bx = MASTS[m].x + dx, y = sh.rail(bx); return V(bx, y + 0.1, sd * (sh.at(bx, y) - 0.08)); }; line([cl, cs], [r(m === 'fore' ? 13 : 13.4), 0], 0.02, HEMP); line([cl, cs], [r(-9.5), 0], 0.02, HEMP); }
    }
  });
  // --- spanker gear
  const mz = (y: number) => mastX('mizzen', y) - 0.45, bx = mz(BOOM.y) - BOOM.len; for (const sd of [-1, 1]) { line([V(bx, BOOM.y + 0.4, sd * 0.1), SLOT.boom], [M('mizzen', 22.5, -0.3, sd * 0.25)], 0.013); line([V(bx + 1.5, BOOM.y + 0.2, sd * 0.1), SLOT.boom], [V(-36.2, sh.deck(-36.2) + 0.3, sd * 1.6)], 0.02, HEMP);
    for (const i of [0, 1]) { const [r, y] = gaffPoint(i, 1); line([V(mz(GAFF[i].y) - r, y, 0), i ? SLOT.upper : SLOT.lower], [V(-33 - i, sh.rail(-33) + 0.1, sd * 4.6)], 0.012, HEMP); } }
  for (const i of [0, 1]) for (const t of [0.55, 1]) { const [r, y] = gaffPoint(i, t); line([V(mz(GAFF[i].y) - r, y + 0.1, 0), i ? SLOT.upper : SLOT.lower], [M('mizzen', GAFF[i].y + 6.2, -0.2)], 0.013); }
  if (hi) for (const x of [8, -8, -14]) slack([V(x, sh.rail(x) + 0.1, 5.6)], [V(x - 3, sh.rail(x - 3) + 0.1, 5.6)], 0.3, 0.012);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aEnd', new THREE.Float32BufferAttribute(Q, 3)); g.setAttribute('aLn', new THREE.Float32BufferAttribute(S, 4)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(idx); return g;
}
/** Turns every piece to the eye and never lets it get thinner than a pixel: a line thinner than that fades instead of breaking up. */
export function lineMaterial(sl: Slots): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uSl = sl; s.uniforms.uPx = LINE_PX;
    s.vertexShader = `attribute vec3 aEnd; attribute vec4 aLn; uniform float uPx; varying float vThin; ${SLOTS}\n` + s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 0.8, 0.0) + transpose(mat3(modelViewMatrix)) * vec3(0.0, 0.0, 0.6);').replace('#include <begin_vertex>', 'vec3 transformed = slotAt(position, aLn.x);')
      .replace('#include <project_vertex>', `vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0), other = modelViewMatrix * vec4(slotAt(aEnd, aLn.y), 1.0); vec3 along = (other.xyz - mvPosition.xyz) * aLn.w, out_ = normalize(cross(along, mvPosition.xyz) + vec3(1e-6)); float hw = abs(aLn.z), least = max(0.05, -mvPosition.z) * uPx / projectionMatrix[1][1]; vThin = clamp(hw / least, 0.0, 1.0); mvPosition.xyz += out_ * sign(aLn.z) * max(hw, least); mvPosition.xyz *= 0.9994; gl_Position = projectionMatrix * mvPosition;`);
    s.fragmentShader = 'varying float vThin;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vThin;');
  };
  m.customProgramCacheKey = () => 'barquelines'; return m;
}
/** Half a pixel and a bit, as a share of half the picture height. */
export const LINE_PX = { value: 1.2 / 900 };

// --- cloth
/** Stays of the headsails: foot on the bowsprit, height on the foremast. */
const HEADSTAYS: [number, number][] = [[40.6, 28.6], [43.4, 33.2], [46, 37], [48.2, 41.6]];
const BETWEEN: [MastId, MastId, number, number, number][] = [['fore', 'main', 17.2, 29.4, -0.4], ['fore', 'main', 27.5, 36.8, -0.2], ['fore', 'main', 34.8, 42.6, -0.1], ['main', 'mizzen', 11.4, 26.4, -0.4], ['main', 'mizzen', 24.6, 33.6, -0.2]];
/** A sail bent to a stay: how much of the stay it uses, the length of its foot, how high its clew hangs, and when it comes in. */
interface Stay { a: THREE.Vector3; b: THREE.Vector3; t0: number; t1: number; foot: number; clew: number; reef: number }
const stays = (): Stay[] => [
  ...HEADSTAYS.map(([x, y], i) => ({ a: V(x, sprit(x) + 0.3, 0), b: V(mastX('fore', y) + 0.25, y, 0), t0: 0.03, t1: [0.88, 0.9, 0.9, 0.86][i], foot: [11.4, 12.4, 12.8, 12.2][i], clew: [1.4, 1.7, 2.2, 3.2][i], reef: [9, 9, 2, 1][i] })),
  ...BETWEEN.map(([p, q, y0, y1, dx], i) => ({ a: V(mastX(p, y0) + dx, y0, 0), b: V(mastX(q, y1) + 0.25, y1, 0), t0: 0.1, t1: [0.9, 0.88, 0.86, 0.9, 0.86][i], foot: [13.2, 12, 10.5, 12.5, 11][i], clew: [-3.6, -3, -2, -1.6, -2][i], reef: [9, 2, 1, 9, 2][i] })),
  { a: V(-4.4, 8.3, 0), b: V(mastX('mizzen', 16.2) + 0.3, 16.2, 0), t0: 0.12, t1: 0.9, foot: 11.5, clew: -1.2, reef: 9 },
];

/** Cloth map: square sails on the left half, everything fore-and-aft on the right; rgb colour, or height for the bump map. */
function canvas(bump: boolean): THREE.CanvasTexture {
  const S = quality.high ? 2048 : 1024, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!, h = S / 2, rnd = mulberry(9), k = S / 1024; g.fillStyle = bump ? '#808080' : '#e9e3d2'; g.fillRect(0, 0, S, S);
  const bar = (x: number, y: number, w: number, d: number, q: string) => { g.fillStyle = q; g.fillRect(x, y, w, d); };
  for (const o of [0, h]) { const n = 32, w = h / n; for (let i = 0; i < n; i++) { if (!bump) bar(o + i * w, 0, w, S, `rgba(${rnd() > 0.5 ? '255,252,240' : '150,135,105'},${(0.03 + 0.07 * rnd()).toFixed(3)})`); bar(o + i * w, 0, 1.6 * k, S, bump ? 'rgba(255,255,255,.55)' : 'rgba(110,98,74,.42)'); bar(o + i * w + 1.6 * k, 0, 1.4 * k, S, bump ? 'rgba(0,0,0,.45)' : 'rgba(255,253,244,.3)'); } }
  // Weather: faint stains that run down from the seams, and soft creases.
  for (let i = 0; i < 160; i++) { const x = rnd() * S, y = rnd() * S, l = (40 + rnd() * 220) * k, w = (6 + rnd() * 30) * k, q = g.createLinearGradient(x - w, 0, x + w, 0), t = bump ? (rnd() > 0.5 ? '255,255,255' : '0,0,0') : rnd() > 0.35 ? '140,122,88' : '255,255,250', a = bump ? 0.16 : 0.055; q.addColorStop(0, `rgba(${t},0)`); q.addColorStop(0.5, `rgba(${t},${a})`); q.addColorStop(1, `rgba(${t},0)`); g.fillStyle = q; g.fillRect(x - w, y, w * 2, l); }
  // Tabling round the edges, bands and buntline cloths on the squares, clew patches.
  const dark = bump ? 'rgba(255,255,255,.4)' : 'rgba(120,104,74,.3)'; for (const o of [0, h]) for (const [x, y, w, d] of [[0, 0, h, 13], [0, S - 15 * k, h, 15], [0, 0, 11, S], [h - 11 * k, 0, 11, S]]) bar(o + x, y, w === h ? h : w * k, d === S ? S : d * k, dark);
  bar(0, S * 0.2, h, 9 * k, bump ? 'rgba(255,255,255,.3)' : 'rgba(130,114,84,.22)'); for (const f of [0.14, 0.32, 0.5, 0.68, 0.86]) { bar(h * f - 5 * k, 0, 10 * k, S, bump ? 'rgba(255,255,255,.22)' : 'rgba(130,114,84,.16)'); if (!bump) bar(h * f - 1.1 * k, 0, 2.2 * k, S, 'rgba(70,58,38,.62)'); }
  if (!bump) for (const [x, y] of [[0, S], [h, S], [0, 0], [h, 0], [h, S], [S, S], [h, 0]]) { g.save(); g.beginPath(); g.rect(x >= h && x !== S ? (x === h && y === S ? 0 : 0) : 0, 0, S, S); g.clip(); g.fillStyle = 'rgba(125,108,78,.2)'; g.beginPath(); g.arc(x, y, 46 * k, 0, 7); g.fill(); g.restore(); }
  const t = new THREE.CanvasTexture(c); if (!bump) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = quality.high ? 8 : 4; return t;
}
let cloth: THREE.MeshStandardMaterial | null = null;
/** One suit of sails for every ship of the class. */
export function clothOf(): THREE.MeshStandardMaterial { if (!cloth) { cloth = clothMaterial('jib', canvas(false), false); cloth.bumpMap = canvas(true); cloth.bumpScale = 1.4; cloth.roughness = 0.85; } return cloth; }

const wave = (t: number, u: number, v: number, p: number) => Math.sin(t * 6.1 - u * 7 + v * 4 + p) + 0.6 * Math.sin(t * 9.7 + u * 5 - v * 8 + p * 2);
/** All 23 sails in one mesh. */
export class Canvas {
  readonly mesh: THREE.Mesh; private readonly geo = new THREE.BufferGeometry(); private readonly pos: Float32Array; private readonly nor: Float32Array;
  private readonly nu = quality.high ? 15 : 9; private readonly nv = quality.high ? 11 : 7; private readonly stays = stays(); private readonly n = 2 * YARDS.length + this.stays.length + 3; private k = 0;
  /** Fullness of each square sail, -1 aback .. 1 drawing; it takes a moment to fill. */
  private readonly full = new Float32Array(2 * YARDS.length).fill(1); private fresh = true;
  constructor() {
    const { nu, nv, n } = this, m = nu * nv, uv = new Float32Array(n * m * 2), idx: number[] = []; this.pos = new Float32Array(n * m * 3); this.nor = new Float32Array(n * m * 3);
    for (let q = 0; q < n; q++) for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = q * m + j * nu + i, right = q >= 2 * YARDS.length; uv[a * 2] = ((right ? 1 : 0) + 0.004 + 0.992 * (i / (nu - 1))) / 2; uv[a * 2 + 1] = 1 - j / (nv - 1); if (i < nu - 1 && j < nv - 1) idx.push(a, a + nu, a + 1, a + nu, a + nu + 1, a + 1); }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); this.geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage)); this.geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, clothOf()); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.userData.common = true;
  }
  update(b: BoatSim, sl: THREE.Vector4[], t: number, dt: number) {
    this.k = 0; const wind = clamp(b.aws / 6, 0.12, 1), [main, fore, spanker, jib] = b.sails;
    for (const [S, base, m, o] of [[fore, SLOT.fore, 'fore', 0], [main, SLOT.main, 'main', YARDS.length]] as const) YARDS.forEach((_, i) => this.square(b, S, sl, base, m, i, o + i, t, dt, wind));
    this.stays.forEach((q, i) => this.triangle(b, jib, q, i, t, wind)); this.fresh = false;
    const ang = (s: number) => sl[s].y, mz = (y: number) => mastX('mizzen', y) - 0.5, R = b.canvas, edge = (y: number, r: number, a: number): [number, number, number] => [mz(y) - r * Math.cos(a), y, r * Math.sin(a)], g0 = gaffPoint(0, 0.97), g1 = gaffPoint(1, 0.97), aB = ang(SLOT.boom), a0 = ang(SLOT.lower), a1 = ang(SLOT.upper);
    const up = (i: number, r: number, y: number, a: number): [number, number, number] => [mz(GAFF[i].y) - r * Math.cos(a), y, r * Math.sin(a)];
    this.quad(spanker, edge(8.75, 0, 0), edge(9.1, BOOM.len * 0.95, aB), [mz(16.2), 16.2, 0], up(0, g0[0], g0[1] - 0.15, a0), Math.max(0.04, 1 - b.furl), t, wind, 0);
    this.quad(spanker, edge(16.75, 0, 0), up(0, g0[0] * 0.97, g0[1] + 0.35, a0), [mz(23.6), 23.6, 0], up(1, g1[0], g1[1] - 0.15, a1), setAt(R, 2), t, wind, 2);
    this.quad(spanker, edge(24.6, 0, 0), up(1, g1[0] * 0.95, g1[1] + 0.35, a1), [mz(34.6), 34.6, 0], edge(35, 0.25, a1), setAt(R, 1), t, wind, 4);
    this.normals(); this.geo.attributes.position.needsUpdate = this.geo.attributes.normal.needsUpdate = true;
  }
  /** Set between two yards: head laced to its own, clews hauled out to the one below. */
  private square(b: BoatSim, S: SailState, sl: THREE.Vector4[], base: number, m: MastId, i: number, id: number, t: number, dt: number, wind: number) {
    const q = YARDS[i], on = setAt(b.canvas, q.reef), { nu, nv, pos } = this, s = sl[base + i], under = i ? sl[base + i - 1] : s, c0 = Math.cos(s.y), s0 = Math.sin(s.y), c1 = Math.cos(under.y), s1 = Math.sin(under.y), x0 = mastX(m, q.y), yh = q.y + s.z - 0.12;
    const yl = i ? YARDS[i - 1].y + under.z + 0.32 : yh - q.drop + 0.12, foot = lerp(yh, yl, on), drive = clamp(Math.abs(S.alpha) / (12 * DEG), 0, 1) * Math.sign(S.alpha * Math.sign(S.beta) || 1) * smooth(0.6, 5, b.aws), f = this.full[id] += (drive - this.full[id]) * (this.fresh ? 1 : Math.min(1, dt * (0.9 + 0.12 * i)));
    // Clewed up, the slack cloth hangs in bights under the yard.
    const slack = 1 - on, belly = (f > 0 ? 0.255 : 0.1) * q.drop * f * (0.72 + 0.28 * wind) + slack * 0.5, loose = clamp(1 - Math.abs(f) * 1.5, 0, 1) * wind, hide = on < 0.015;
    for (let j = 0; j < nv; j++) {
      const v = j / (nv - 1), half = lerp(q.half * 0.94, q.foot, v) * lerp(1, 0.86, slack * v), prof = Math.pow(v, 0.62) * (1 - 0.52 * v * v) * 1.18;
      for (let u0 = 0; u0 < nu; u0++) {
        const u = (u0 / (nu - 1)) * 2 - 1, across = 1 - u * u, k = this.k; this.k += 3; if (hide) { pos[k] = x0; pos[k + 1] = yh; pos[k + 2] = 0; continue; }
        // The foot is cut in an arch, the leeches a little hollow, and between the buntlines the cloth stands out in soft ribs.
        const z = u * half * (1 - 0.035 * Math.sin(Math.PI * v)), arch = (i ? 0.115 : 0.09) * q.drop * across * Math.pow(v, 3) * on, rib = 0.045 * Math.abs(f) * Math.cos(u * 8.7) * v * across, d = TRUSS + 0.12 + belly * prof * Math.pow(across, 0.55) + rib + loose * 0.11 * q.drop * v * wave(t, u, v, id * 1.7) * (0.4 + 0.6 * across) * 0.5 + slack * 0.35 * Math.abs(Math.sin(u * 7.8)) * v;
        const c = lerp(c0, c1, v), n = lerp(s0, s1, v); pos[k] = x0 + c * d + n * z; pos[k + 1] = lerp(yh, foot, v) + arch - slack * 0.5 * Math.abs(Math.sin(u * 7.8)) * v; pos[k + 2] = c * z - n * d;
      }
    }
  }
  /** Jib or staysail, sheeted to the angle the physics gives. */
  private triangle(b: BoatSim, S: SailState, q: Stay, id: number, t: number, wind: number) {
    const { nu, nv, pos } = this, on = setAt(b.canvas, q.reef), side = Math.sign(S.beta) || 1, a = clamp(Math.abs(S.beta), 9 * DEG, 48 * DEG) * side, t0 = q.t0, t1 = lerp(t0 + 0.05, q.t1, on), lx = q.b.x - q.a.x, ly = q.b.y - q.a.y, L = Math.hypot(lx, ly), foot = q.foot * lerp(0.75, 1, on), tx = q.a.x + lx * t0, ty = q.a.y + ly * t0, cx = tx - foot * Math.cos(a), cy = ty + q.clew * on, cz = foot * Math.sin(a), fl = S.luff * wind, hide = on < 0.015;
    for (let j = 0; j < nv; j++) {
      const v = 1 - j / (nv - 1), w = lerp(t0, t1, v), x0 = q.a.x + lx * w, y0 = q.a.y + ly * w, hx = q.a.x + lx * t1, hy = q.a.y + ly * t1, e = v, lee = Math.pow(e, 1.0);
      const x1 = lerp(cx, hx, lee), y1 = lerp(cy, hy, lee), z1 = lerp(cz, 0, Math.pow(e, 1.35)), ch = Math.hypot(x1 - x0, z1);
      for (let i = 0; i < nu; i++) {
        const u = i / (nu - 1), k = this.k; this.k += 3; if (hide) { pos[k] = tx; pos[k + 1] = ty; pos[k + 2] = 0; continue; }
        const cam = Math.pow(u, 0.72) * (1 - u) * 3 * 0.125 * ch * (1 - 0.55 * S.luff), flut = fl * ch * 0.05 * u * wave(t * 1.5, u, v, id * 2.1), off = cam * side + flut, sag = 0.012 * L * Math.sin(Math.PI * v) * side * (1 - u), n = Math.sin(a), c = Math.cos(a), hollow = 0.05 * Math.sin(Math.PI * v) * u * ch;
        pos[k] = lerp(x0, x1, u) + off * n * 0.7 + hollow; pos[k + 1] = lerp(y0, y1, u) - (1 - v) * 0.09 * q.foot * Math.sin(Math.PI * u); pos[k + 2] = lerp(0, z1, u) + off * c + sag;
      }
    }
  }
  /** Four-cornered sail on the mizzen: tack, clew, throat, peak. Brailed in to the mast when it is taken in. */
  private quad(S: SailState, T: [number, number, number], C: [number, number, number], H: [number, number, number], P: [number, number, number], on: number, t: number, wind: number, id: number) {
    const { nu, nv, pos } = this, side = Math.sign(S.beta) || 1, fl = S.luff * wind, hide = on < 0.015;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const v = 1 - j / (nv - 1), u = (i / (nu - 1)) * lerp(0.06, 1, on), k = this.k; this.k += 3; if (hide) { pos[k] = T[0]; pos[k + 1] = T[1]; pos[k + 2] = 0; continue; }
      const x0 = lerp(T[0], H[0], v), y0 = lerp(T[1], H[1], v), x1 = lerp(C[0], P[0], v), y1 = lerp(C[1], P[1], v), z1 = lerp(C[2], P[2], v), ch = Math.hypot(x0 - x1, z1) || 1e-3, off = side * Math.pow(u, 0.72) * (1 - u) * 3 * 0.12 * ch * (1 - 0.5 * S.luff) * Math.min(1, 0.45 + 2 * v * (1.2 - v)) + fl * ch * 0.05 * u * (1 - Math.abs(2 * v - 1) * 0.6) * wave(t * 1.4, u, v, id);
      pos[k] = lerp(x0, x1, u) + (off * z1) / ch; pos[k + 1] = lerp(y0, y1, u); pos[k + 2] = z1 * u + (off * (x0 - x1)) / ch;
    }
  }
  private normals() {
    const { nu, nv, n, pos: P, nor: N } = this, W = nu * 3;
    for (let s = 0, q = 0; s < n; s++) for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++, q += 3) {
      const l = i ? q - 3 : q, r = i < nu - 1 ? q + 3 : q, d = j ? q - W : q, u = j < nv - 1 ? q + W : q, ax = P[r] - P[l], ay = P[r + 1] - P[l + 1], az = P[r + 2] - P[l + 2], bx = P[u] - P[d], by = P[u + 1] - P[d + 1], bz = P[u + 2] - P[d + 2], x = by * az - bz * ay, y = bz * ax - bx * az, z = bx * ay - by * ax, L = Math.sqrt(x * x + y * y + z * z);
      if (L > 1e-7) { N[q] = x / L; N[q + 1] = y / L; N[q + 2] = z / L; } else if (j) { N[q] = N[q - W]; N[q + 1] = N[q - W + 1]; N[q + 2] = N[q - W + 2]; } else { N[q] = 1; N[q + 1] = N[q + 2] = 0; }
    }
  }
  dispose() { this.geo.dispose(); }
}

/** Where every slot stands for the present trim. */
export function setSlots(b: BoatSim, sl: THREE.Vector4[]) {
  const [main, fore, spanker] = b.sails; for (const [S, base, m] of [[fore, SLOT.fore, 'fore'], [main, SLOT.main, 'main']] as const) {
    const th = -braceOf(S.beta); YARDS.forEach((q, i) => { const on = setAt(b.canvas, q.reef), inn = 1 - smooth(0, 0.35, on); sl[base + i].set(mastX(m, q.y), th * (1 - 0.035 * i), (q.low - q.y) * (1 - on), inn); });
    const c = sl[m === 'fore' ? SLOT.clewF : SLOT.clewM]; c.set(mastX(m, YARDS[0].y), th, (1 - setAt(b.canvas, YARDS[0].reef)) * (YARDS[0].drop - 0.4), 0);
  }
  const a = spanker.beta, side = Math.sign(a) || 1; [[SLOT.boom, BOOM.y, 0], [SLOT.lower, GAFF[0].y, 5], [SLOT.upper, GAFF[1].y, 10]].forEach(([s, y, tw]) => sl[s].set(mastX('mizzen', y) - 0.45, a + side * tw * DEG, 0, 0));
}

