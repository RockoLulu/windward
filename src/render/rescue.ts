import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import { DEG, clamp, lerp, smooth } from '../sim/math.ts';
import { newPerch, over, perch } from '../sim/righting.ts';
import type { Sailor } from './crew.ts';

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), X = v3(1, 0, 0), P = newPerch();
const U = v3(), O = v3(), G = v3(), hip = v3(), up = v3(), face = v3(), look = v3(), swim = v3(), stand = v3(), foot = v3(), seat = v3(), a = v3(), l = v3(), T = v3();
const q0 = new THREE.Matrix4(), bx = v3(), by = v3(), bz = v3();
const facing = (q: THREE.Quaternion, f: THREE.Vector3, u: THREE.Vector3) => { by.copy(u).normalize(); bx.crossVectors(by, f).normalize(); bz.crossVectors(bx, by); return q.setFromRotationMatrix(q0.makeBasis(bx, by, bz)); };

/** Middle of the board where they stand: its place in the boat is the quarter chord. */
const middle = (b: BoatSim) => b.spec.board.x - b.spec.board.chord * 0.22 - b.spec.board.sweep * 0.58;
/** Edge of the boat that stands highest while she lies on her side: what the crew hold on to and climb in over. */
export function highEdge(b: BoatSim, x: number, out: THREE.Vector3) {
  const s = b.spec, st = clamp(x / s.hull.loa + 0.5, 0.05, 0.95), half = s.wingBeam ? s.wingBeam / 2 : b.d.shape.half(st); return out.set(x, b.d.shape.sheer(st) + (s.flight ? 0.27 : s.wingBeam ? 0.08 : 0.02), -b.low * half * 0.97);
}
/** Way round the stern from the cockpit to the board: along the boat, and out from the middle on the side of the board. */
function round(b: BoatSim, t: number, i: number, out: THREE.Vector3) {
  const L = b.spec.hull.loa, w = 0.75 + i * 0.35, B = b.spec.board.x + (i ? 0.7 : 0.05), ax = -L * 0.34 + i * 0.6, back = -L * 0.5 - 0.65, legs = [ax - back, 2 * w, B - back], d = t * (legs[0] + legs[1] + legs[2]);
  const turn = (x0: number, z0: number, x1: number, z1: number, k: number) => out.set(lerp(x0, x1, k), 0, lerp(z0, z1, k));
  return d < legs[0] ? turn(ax, -w, back, -w, d / legs[0]) : d < legs[0] + legs[1] ? turn(back, -w, back, w, (d - legs[0]) / legs[1]) : turn(back, w, B, w, (d - legs[0] - legs[1]) / legs[2]);
}

/** Crew of a capsized dinghy: swimming round, standing on the board and hauling her up, climbing back in. */
export function rescue(S: Sailor, i: number, b: BoatSim, t: number, dt: number) {
  const s = b.spec, w = S.want, R = b.R, cg = b.cg0y, h = over(b), n = s.crew.n, bx0 = middle(b), span = s.board.span * (1 - b.board * s.board.travel), wob = Math.sin(t * 0.9 + i * 2.1);
  perch(b, b.hike, P); U.set(R[3], R[4], R[5]); O.set(0, P.out[0], P.out[1]).normalize();
  /** Height of a point above the water. */
  const dry = (p: THREE.Vector3) => b.y - R[4] * cg + p.dot(U) - b.waterY;
  const turtle = smooth(108 * DEG, 138 * DEG, h), k = smooth(0.62, 0.9, b.climb), side = n > 1 ? (i ? 1 : -1) : 0, x = bx0 + side * lerp(0.1, 0.4, turtle);

  // --- in the water: hips under the surface, body along the way they swim
  const go = smooth(0, 0.62, b.climb) * 1, moving = b.climb > 0.01 && b.climb < 0.6 ? 1 : 0; round(b, go, i, T); round(b, Math.min(1, go + 0.03), i, a);
  const lie = moving * 0.75; l.set(a.x - T.x, 0, 0).addScaledVector(O, a.z - T.z); if (l.lengthSq() < 1e-8) l.copy(O).negate(); l.normalize();
  swim.set(T.x, s.board.yTop, 0).addScaledVector(O, T.z); swim.addScaledVector(U, lerp(-0.5, -0.3, lie) + Math.sin(t * 1.9 + i) * 0.04 - dry(swim));

  // --- on the board, or on the edge of the upturned hull
  foot.set(x, P.foot[0] - side * 0.2 * span * (1 - turtle), P.foot[1]); up.set(0, P.lean[0], P.lean[1]).normalize();
  highEdge(b, x, G); const bend = lerp(0.9, 0.97, clamp(b.hike, 0, 1));
  stand.copy(foot).addScaledVector(U, S.ankle).addScaledVector(up, S.leg * bend).addScaledVector(O, -0.05);
  // As she comes up the side moves out over the board: they hang on outside it.
  const clear = Math.max(0, G.dot(O) + 0.24 - stand.dot(O)) * smooth(80 * DEG, 55 * DEG, h); stand.addScaledVector(O, clear); foot.addScaledVector(O, clear * 0.6);

  // --- in over the side
  const c = clamp(b.climb - 1, 0, 1), half = s.hull.beam / 2, deck = b.d.shape.sheer(0.45); seat.set(s.crew.x + (n > 1 ? (i ? 0.45 : -0.35) : 0), deck + 0.16 + (s.flight ? 0.2 : 0), -b.low * half * 0.55);
  hip.lerpVectors(swim, stand, k);
  const swing = smooth(0.05, 0.55, c), sit = smooth(0.5, 1, c); if (c > 0) { G.x += side * 0.3 * swing; a.copy(G).addScaledVector(U, 0.34).addScaledVector(O, 0.05); hip.lerp(a, swing).lerp(seat, sit); }

  // Chest towards the boat; a swimmer lies along the way they go.
  const inward = a.copy(O).negate(); face.copy(inward).lerp(l, lie * (1 - k)).addScaledVector(U, -0.75 * lie * (1 - k)).normalize();
  if (k < 1) up.lerp(U, 1 - k).addScaledVector(l, 1.1 * lie * (1 - k)).normalize(); if (c > 0) up.lerp(U, swing).addScaledVector(inward, 0.55 * swing * (1 - sit)).normalize();
  w.hip.copy(hip); facing(w.qP, face, up); by.copy(up).addScaledVector(U, 0.28 * k * (1 - swing)).normalize(); facing(w.qC, face, up.clone().addScaledVector(U, 0.22 * k * (1 - swing)));
  // Eyes on the masthead as it leaves the water.
  look.copy(face).addScaledVector(U, (0.15 + 0.35 * k) * (1 - lie * 0.4) + lie * (1 - k) * 0.7).addScaledVector(X, 0.25 * wob).normalize(); facing(w.qH, look, l.copy(up).lerp(U, 0.6));

  const kick = Math.sin(t * (moving ? 9 : 5) + i), right = bx.crossVectors(face, up).normalize().clone();
  for (const j of [0, 1]) {
    const sg = j ? 1 : -1, kk = j ? -kick : kick;
    T.copy(swim).addScaledVector(up, -S.leg * 0.86).addScaledVector(face, 0.16 * kk - 0.06).addScaledVector(right, 0.09 * sg);
    a.copy(foot).addScaledVector(U, S.ankle).addScaledVector(right, (n > 1 && turtle < 0.5 ? 0.06 : Math.min(0.13, 0.42 * s.board.chord + turtle)) * sg);
    w.foot[j].lerpVectors(T, a, k);
    // One leg after the other over the edge, then feet in the cockpit.
    if (c > 0) { const m = smooth(j ? 0.1 : 0.3, j ? 0.6 : 0.8, c); a.set(seat.x + sg * 0.12, deck - (s.wingBeam ? 0.02 : 0.12), b.low * half * 0.1); w.foot[j].lerp(a, m); w.foot[j].addScaledVector(U, 0.45 * Math.sin(Math.PI * m)); }
    w.knee[j].copy(face).addScaledVector(right, 0.22 * sg).addScaledVector(U, 0.6 * swing); w.toe[j].copy(face).addScaledVector(right, 0.14 * sg).addScaledVector(U, -0.8 * (1 - k));
    // Hands: strokes in the water, on the edge when it is in reach, else on a line led over it.
    const near = smooth(1.02, 0.72, a.copy(G).sub(stand).addScaledVector(up, -0.42).length()) * k;
    if (b.climb > 1 || near > 0.5) { w.fixed[j] = true; w.hand[j].copy(G); w.hand[j].x += (j ? 1 : -1) * (O.dot(face) < 0 ? right.x : 1) * 0.19; }
    else { const st = moving * (1 - k); w.fixed[j] = false; w.hand[j].set((j ? -1 : 1) * lerp(0.2, 0.07, k), lerp(0.12, 0.02, k) + st * 0.35 * Math.sin(t * 4.4 + (j ? Math.PI : 0)), lerp(0.42, 0.44, k) + st * 0.12 * Math.cos(t * 4.4 + (j ? Math.PI : 0))); }
  }
  S.solve(dt, b.climb > 1 ? 9 : 7);
}
/** Does this one hold the line over the high side just now? `at` becomes the hands, `edge` where it leads over the side. */
export function hauling(S: Sailor, b: BoatSim, i: number, edge: THREE.Vector3) { if (!b.crewWet || b.climb < 0.9 || b.climb > 1 || S.want.fixed[0]) return false; highEdge(b, middle(b) + (b.spec.crew.n > 1 ? (i ? 0.1 : -0.1) : 0), edge); return true; }
