import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import type { Jet } from '../sim/jetski.ts';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { SKI as K, YACHT as A } from '../sim/motorHulls.ts';
import type { Twin } from '../sim/yacht.ts';
import { facing, type Sailor } from './crew.ts';
import { jolt } from './ribCrew.ts';

const v3 = () => new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1), up = v3(), F = v3(), L = v3(), Fc = v3(), Uc = v3(), look = v3(), q = v3(), a = v3(), c = v3(), T = v3(), H = v3(), O = v3(), hip = v3();
/** How far the yacht's wheel and one of her levers are turned, radians. */
export const helmTurn = (b: BoatSim) => b.rudder * 3.4, leverTurn = (m: number) => m * 0.8;
/** Head towards `look`, no further from the chest than a neck allows. */
function eyes(S: Sailor, most = 1.1) { const w = S.want; c.set(0, 0, 1).applyQuaternion(w.qC); const r = Math.acos(clamp(c.dot(look.normalize()), -1, 1)); if (r > most) look.lerp(c, (r - most) / r).normalize(); facing(w.qH, look, up); }
const wander = (t: number, s: number) => smooth(0.3, 0.8, Math.sin(t * 0.23 + s * 2)) * (Math.sin(t * 0.11 + s) > 0 ? 1 : -1);

/** People on the yacht: one steers, the others have a good time. `back` is how far they lie back, `legs` 1 with the legs up. */
const PLACES = [{ back: 0.02, legs: 0 }, { back: 0.36, legs: 1 }, { back: 0.16, legs: 0 }, { back: 1.0, legs: 1 }, { back: 0.17, legs: 0 }, { back: 0.62, legs: 1 }];
export function lounge(S: Sailor, n: number, b: BoatSim, t: number, dt: number) {
  const i = n % A.seats.length, seat = A.seats[i], pl = PLACES[i], w = S.want, E = b.engine as Twin, R = b.R, seed = n * 2.3, o = jolt(S, b, dt), wob = Math.sin(t * 0.37 + seed) * 0.6 + Math.sin(t * 0.83 + seed * 3) * 0.4, breath = 0.004 * Math.sin(t * 1.4 + seed);
  up.copy(Y).lerp(q.set(R[3], R[4], R[5]), 0.3); up.x += clamp(o.push * 0.015, -0.06, 0.06); up.z += clamp(o.side * 0.01, -0.1, 0.1); up.normalize();
  F.set(Math.cos(seat.face), 0, Math.sin(seat.face)); F.addScaledVector(up, -F.dot(up)).normalize(); L.crossVectors(up, F).normalize();
  // Whoever lies in the sun lifts the head now and then.
  const rest = pl.back - 0.12 * smooth(0.6, 0.9, Math.sin(t * 0.13 + seed)); Uc.copy(up).multiplyScalar(Math.cos(rest)).addScaledVector(F, -Math.sin(rest)); Fc.copy(F).multiplyScalar(Math.cos(rest)).addScaledVector(up, Math.sin(rest));
  w.hip.set(seat.x, seat.y + 0.09 + o.y * 0.35 + breath, seat.z); facing(w.qP, q.copy(F).lerp(Fc, 0.75), a.copy(up).lerp(Uc, 0.75)); facing(w.qC, q.copy(Fc).addScaledVector(L, 0.07 * wob), Uc);
  const floor = i === 4 ? A.aft.y : A.fly.y;
  for (const j of [0, 1]) {
    const k = j ? -1 : 1; if (pl.legs) { // Stretched out, one knee drawn up.
      const bent = j === n % 2 ? 0.55 + 0.1 * wob : 0.06, r = S.leg * (1 - 0.42 * bent); w.foot[j].set(seat.x, seat.y + lerp(0.075, S.ankle, smooth(0.2, 0.5, bent)), seat.z).addScaledVector(F, r).addScaledVector(L, k * 0.11); w.knee[j].copy(Y).addScaledVector(L, k * 0.12); w.toe[j].copy(Y).multiplyScalar(lerp(1, 0.05, smooth(0.2, 0.5, bent))).addScaledVector(F, 0.45).addScaledVector(L, k * 0.25);
    } else if (i === 0) { w.foot[j].set(seat.x + 0.33, floor + 0.255 + S.ankle * 0.8, seat.z + k * 0.0 - k * 0.13); w.knee[j].copy(F).multiplyScalar(0.4).addScaledVector(L, k * 0.16).addScaledVector(Y, 1); w.toe[j].copy(F).addScaledVector(L, k * 0.12).addScaledVector(Y, 0.15); }
    else { const out = 0.47 - 0.07 * (j === n % 2 ? 1 : 0); w.foot[j].set(seat.x, floor + 0.01 + S.ankle, seat.z).addScaledVector(F, out).addScaledVector(L, k * 0.13); w.knee[j].copy(F).multiplyScalar(0.55).addScaledVector(L, k * 0.2).addScaledVector(Y, 1); w.toe[j].copy(F).addScaledVector(L, k * 0.2); }
  }
  const g = wander(t, seed); if (i === 0) { look.set(1, 0.02 - 0.05 * E.plane, clamp(b.rudder * 1.4, -0.7, 0.7) + 0.5 * g * (1 - 0.5 * E.plane)); eyes(S); } else { look.copy(F).addScaledVector(L, 0.8 * g).addScaledVector(up, pl.back > 0.8 ? 0.35 : 0.04); if (i === 1) look.x += 0.6; eyes(S, 0.95); }
  if (i === 0) {
    // One hand on the wheel, the other on the levers while they move or she manoeuvres; under way both on the wheel.
    const W = A.wheel, h = A.throttle, turn = clamp(helmTurn(b), -0.7, 0.7), at = (s: number, out: THREE.Vector3) => { const e = Math.PI / 2 + s * 1.18 + turn, y = Math.sin(e) * W.r; out.set(W.x - y * Math.sin(W.rake) - 0.075, W.y + y * Math.cos(W.rake) + 0.03, W.z + Math.cos(e) * W.r - s * 0.0); }; w.fixed[0] = w.fixed[1] = true; at(1, w.hand[0]);
    const busy = b.stw < 5 || Math.abs(b.c.motor - E.lever) > 0.05 || Math.sin(t * 0.17) > 0.6, l = leverTurn((E.levers[0] + E.levers[1]) / 2); if (busy) w.hand[1].set(h.x + Math.sin(l) * 0.11 - 0.085, h.y + Math.cos(l) * 0.11 + 0.02, h.z); else at(-1, w.hand[1]);
  } else if (i === 3) { w.fixed[0] = false; w.hand[0].set(0.12, -0.22, 0.17); w.fixed[1] = false; w.hand[1].set(-0.3, -0.2, 0.02); } // One hand on the belly, the other beside.
  else if (i === 5) { w.fixed[0] = w.fixed[1] = true; for (const j of [0, 1]) w.hand[j].set(seat.x - 0.32, seat.y + 0.2, seat.z).addScaledVector(L, (j ? -1 : 1) * 0.31); }
  else { const lap = i === 1 ? 0.2 : 0.3; w.fixed[0] = w.fixed[1] = false; w.hand[0].set(0.15, -0.25, lap + 0.03 * wob); if (E.slam > 2 || o.rough > 0.7) { w.fixed[1] = true; w.hand[1].copy(w.hip).addScaledVector(L, -0.3).addScaledVector(F, 0.1); w.hand[1].y = seat.y + 0.03; } else w.hand[1].set(-0.13, -0.23, lap - 0.05); }
  S.solve(dt, 9);
}

/** Middle of a grip on the handlebar, turned with it. `s` is -1 to port, 1 to starboard. */
export function gripAt(turn: number, s: number, out: THREE.Vector3) { const B = K.bar; return out.set(-B.back, 0, s * B.grip).applyAxisAngle(Y, -turn).applyAxisAngle(Z, B.rake).add(q.set(B.x, B.y, 0)); }
/** Astride the jetski: rider with both hands on the bar, passenger holding on to the rider. They lean into the turn and stand up when it gets rough. */
export function astride(S: Sailor, n: number, b: BoatSim, t: number, dt: number) {
  const i = n % 2, seat = K.seats[i], w = S.want, E = b.engine as Jet, R = b.R, o = jolt(S, b, dt), fast = E.plane, lean = clamp(E.lean, -1, 1), seed = n * 2.3, stand = clamp(smooth(0.28, 0.8, o.rough) * smooth(3, 8, b.stw) + 0.5 * Math.max(0, 1 - b.sub * 4) * fast, 0, 1) * (i ? 0.3 : 1);
  up.copy(Y).lerp(q.set(R[3], R[4], R[5]), 0.25); up.x += clamp(o.push * 0.018, -0.12, 0.12); up.z += 0.34 * lean; up.normalize(); F.set(1, 0, 0.12 * lean); F.addScaledVector(up, -F.dot(up)).normalize(); L.crossVectors(up, F).normalize();
  const bow = lerp(i ? 0.1 : 0.16, i ? 0.24 : 0.36, fast) + 0.32 * stand - clamp(o.y, -0.1, 0.02) * 2; Uc.copy(up).multiplyScalar(Math.cos(bow)).addScaledVector(F, Math.sin(bow)); Fc.copy(F).multiplyScalar(Math.cos(bow)).addScaledVector(up, -Math.sin(bow));
  w.hip.set(seat.x + 0.05 * stand + (i ? 0.02 : 0), seat.y + 0.085 + 0.2 * stand + o.y * (0.5 + stand) + 0.003 * Math.sin(t * 1.5 + seed), 0.11 * lean); facing(w.qP, q.copy(F).lerp(Fc, 0.6), a.copy(up).lerp(Uc, 0.6)); facing(w.qC, Fc, Uc);
  const well = K.floor + 0.02 + S.ankle; for (const j of [0, 1]) { const k = j ? -1 : 1; w.foot[j].set(seat.x + (i ? 0.02 : 0.1) + 0.04 * k * (i ? 1 : -1), well, -k * 0.335); w.knee[j].copy(F).multiplyScalar(1).addScaledVector(L, k * lerp(0.42, 0.28, stand)).addScaledVector(Y, 0.35); w.toe[j].copy(F).addScaledVector(L, k * 0.14); }
  look.set(1, 0.02 + 0.1 * stand - 0.06 * fast, clamp(E.bar * 1.8, -0.9, 0.9) + wander(t, seed) * (i ? 0.9 : 0.5 * (1 - 0.7 * fast))); eyes(S); w.fixed[0] = w.fixed[1] = true;
  if (i === 0) for (const j of [0, 1]) { gripAt(E.bar, j ? 1 : -1, w.hand[j]); w.hand[j].x -= 0.075; w.hand[j].y += 0.03; w.hand[j].z -= (j ? 1 : -1) * 0.012; }
  else { const f = K.seats[0]; for (const j of [0, 1]) w.hand[j].set(f.x + 0.04 + 0.05 * stand, f.y + 0.24 + 0.16 * stand, (j ? 1 : -1) * 0.185 + 0.12 * lean); }
  S.solve(dt, 15);
}

/** Thrown off: they swim round to the stern, haul themselves onto the platform, kneel, and get back into the saddle. */
export function remount(S: Sailor, n: number, b: BoatSim, t: number, dt: number) {
  const i = n % 2, w = S.want, R = b.R, cg = b.cg0y, late = i * 0.22, go = clamp((b.climb - late * 0.4) / (1 - late * 0.4), 0, 1), m = clamp((b.climb - 1 - late) / (1 - late), 0, 1), side = i ? 1 : -1, wob = Math.sin(t * 0.9 + i * 2.1), moving = b.climb > 0.01 && go < 0.97 ? 1 : 0;
  up.set(R[3], R[4], R[5]); H.set(1, 0, 0).addScaledVector(up, -up.x); if (H.lengthSq() < 0.05) H.set(0, 0, 1); H.normalize(); O.crossVectors(H, up).normalize();
  const dry = (p: THREE.Vector3) => b.y - R[4] * cg + p.dot(up) - b.waterY, spot = (k: number, out: THREE.Vector3) => { const u = Math.min(1, k * 1.7), v = clamp(k * 1.7 - 0.7, 0, 1); return out.set(0, 0, 0).addScaledVector(H, lerp(-0.2 - i * 0.5, -2.25, u)).addScaledVector(O, side * lerp(lerp(1.35, 1.0, u), 0.12 + i * 0.35, v)); };
  spot(go, T); spot(Math.min(1, go + 0.05), a); a.sub(T); const l = a.lengthSq() > 1e-6 ? a.normalize() : a.copy(H), lie = moving * 0.8; F.copy(H).lerp(l, lie); if (b.climb < 0.01) F.copy(O).multiplyScalar(-side); F.normalize();
  hip.copy(T).addScaledVector(up, lerp(-0.5, -0.24, lie) + 0.04 * Math.sin(t * 1.9 + i) - dry(T));
  // Out of the water: belly over the edge, then a knee, then astride.
  const heave = smooth(0, 0.3, m), kneel = smooth(0.25, 0.5, m), sit = smooth(0.62, 1, m), P = K.platform, seat = K.seats[i]; if (m > 0) { hip.lerp(q.set(P.x0 - 0.12, P.y + 0.14, 0.1 * side * i), heave).lerp(q.set(P.x0 + 0.16, P.y + 0.5, 0), kneel).lerp(q.set(seat.x, seat.y + 0.085, 0), sit); hip.y += 0.22 * Math.sin(Math.PI * sit); F.lerp(q.set(1, 0, 0), heave).normalize(); if (m > 0.3) up.lerp(Y, kneel).normalize(); }
  const bow = m > 0 ? lerp(lerp(0.75 * lie, 1.05, heave), lerp(0.6, 0.15, sit), kneel) : lie * 0.95; F.addScaledVector(up, -F.dot(up)).normalize(); L.crossVectors(up, F).normalize(); Uc.copy(up).multiplyScalar(Math.cos(bow)).addScaledVector(F, Math.sin(bow)); Fc.copy(F).multiplyScalar(Math.cos(bow)).addScaledVector(up, -Math.sin(bow));
  w.hip.copy(hip); facing(w.qP, q.copy(F).lerp(Fc, 0.8), a.copy(up).lerp(Uc, 0.8)); facing(w.qC, Fc, Uc); look.copy(F).addScaledVector(up, 0.12).addScaledVector(L, 0.3 * wob); eyes(S, 1.25);
  for (const j of [0, 1]) {
    const k = j ? -1 : 1, kick = Math.sin(t * (moving ? 9 : 5) + i + (j ? Math.PI : 0)); a.copy(hip).addScaledVector(Uc, -S.leg * 0.88).addScaledVector(Fc, 0.15 * kick - 0.05).addScaledVector(L, k * 0.1);
    if (kneel > 0) { a.lerp(q.set(P.x0 + 0.08, P.y + S.ankle, -k * 0.17), kneel); const f = smooth(j ? 0.6 : 0.72, j ? 0.85 : 0.98, m); a.lerp(q.set(seat.x + 0.1, K.floor + 0.02 + S.ankle, -k * 0.335), f); a.y += 0.3 * Math.sin(Math.PI * f); }
    w.foot[j].copy(a); w.knee[j].copy(F).addScaledVector(L, k * lerp(0.2, 0.45, sit)).addScaledVector(up, 0.3 * kneel); w.toe[j].copy(F).multiplyScalar(lerp(0.4, 1, kneel)).addScaledVector(L, k * 0.12).addScaledVector(up, -0.9 * (1 - kneel));
    if (go > 0.94) { w.fixed[j] = true; q.set(P.x1 - 0.02, P.y + 0.06, -k * 0.3).lerp(c.set(-1.28, 0.75, -k * 0.13), kneel); w.hand[j].copy(q); if (sit > 0) { gripAt(0, i ? 0 : -k, c); if (i) c.set(K.seats[0].x + 0.04, K.seats[0].y + 0.24, -k * 0.185); else { c.x -= 0.075; c.y += 0.03; } w.hand[j].lerp(c, sit); } }
    else { const st = t * 4.4 + (j ? Math.PI : 0); w.fixed[j] = false; w.hand[j].set(k * 0.2, 0.12 + moving * 0.35 * Math.sin(st), 0.42 + moving * 0.12 * Math.cos(st)); }
  }
  S.solve(dt, m > 0 ? 9 : 7);
}
