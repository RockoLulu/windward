import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { COCKPIT as C } from '../sim/rib.ts';
import { facing, type Sailor } from './crew.ts';

/** Knees and backs give when the boat stops and the people do not: height of the body over its seat, as a sprung mass. */
export interface Ride { y: number; s: number; vy: number; u: number; push: number; side: number; /** How rough it has been lately. */ rough: number }
const rides = new WeakMap<Sailor, Ride>();
export function jolt(S: Sailor, b: BoatSim, dt: number): Ride {
  let o = rides.get(S); if (!o) rides.set(S, o = { y: 0, s: 0, vy: b.vy, u: b.stw, push: 0, side: 0, rough: 0 }); if (dt <= 0) return o; const d = Math.min(0.05, Math.max(dt, 1e-3)), a = clamp((b.vy - o.vy) / d, -25, 25);
  o.vy = b.vy; o.s += (-a * 0.45 - o.y * 130 - o.s * 13) * d; o.y = clamp(o.y + o.s * d, -0.1, 0.13); o.push += (clamp((b.stw - o.u) / d, -9, 9) - o.push) * d * 4; o.u = b.stw; o.side += (clamp(-b.sog * b.wy, -12, 12) - o.side) * d * 5; o.rough += (Math.min(1.5, Math.abs(a) / 9) - o.rough) * d * (Math.abs(a) / 9 > o.rough ? 2.5 : 0.5); return o;
}
const v3 = () => new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), up = v3(), F = v3(), L = v3(), Fc = v3(), Uc = v3(), look = v3(), q = v3();
/** How far the wheel is turned, and how far the lever leans, radians. */
export const wheelTurn = (b: BoatSim) => b.rudder * 3.2, leverLean = (b: BoatSim) => b.engine!.lever * 0.85;

/** Everybody on the RIB, by seat: driver astride the first saddle, coach behind him, two on the tubes, one before the console. */
export function ride(S: Sailor, n: number, b: BoatSim, t: number, dt: number) {
  const seat = C.seats[n % C.seats.length], w = S.want, E = b.engine!, R = b.R, tube = n === 2 || n === 3, saddle = n < 2, sg = Math.sign(seat.z) || 1, seed = n * 2.3, wob = Math.sin(t * 0.37 + seed) * 0.6 + Math.sin(t * 0.83 + seed * 3) * 0.4;
  const o = jolt(S, b, dt);
  const fast = E.plane, floor = C.floor + 0.012 + S.ankle, face = tube ? -sg * 1.25 : 0; up.copy(Y).lerp(q.set(R[3], R[4], R[5]), 0.35); up.x += clamp(o.push * 0.02, -0.12, 0.12); up.z += clamp(o.side * 0.012, -0.14, 0.14); up.normalize();
  F.set(Math.cos(face), 0, Math.sin(face)); F.addScaledVector(up, -F.dot(up)).normalize(); L.crossVectors(up, F).normalize();
  // Up on the toes at speed, leaning into it; upright and easy when she lies still.
  const stand = saddle ? fast * lerp(1, 0.6, n) : 0, lean = (saddle ? 0.1 + 0.16 * fast : tube ? 0.16 + 0.12 * fast : -0.04) - clamp(o.y, -0.1, 0.02) * 2.2; Uc.copy(up).multiplyScalar(Math.cos(lean)).addScaledVector(F, Math.sin(lean)); Fc.copy(F).multiplyScalar(Math.cos(lean)).addScaledVector(up, -Math.sin(lean));
  const top = tube ? b.d.shape.sheer(seat.x / b.spec.hull.loa + 0.5) : saddle ? C.saddle : C.box.top; w.hip.set(seat.x + 0.05 * stand, top + 0.085 + 0.09 * stand + o.y * (saddle ? 1 : 0.5) + 0.004 * Math.sin(t * 1.5 + seed), seat.z - (tube ? sg * 0.03 : 0));
  facing(w.qP, q.copy(F).lerp(Fc, 0.5), up); facing(w.qC, q.copy(Fc).addScaledVector(L, 0.1 * wob), Uc);
  for (const i of [0, 1]) {
    const k = i ? -1 : 1; if (saddle) w.foot[i].set(seat.x + 0.1 + (i ? -0.04 : 0.03), floor, seat.z - k * 0.29); else w.foot[i].set(seat.x + F.x * 0.44 + L.x * k * 0.14, floor, seat.z + F.z * 0.44 + L.z * k * 0.14);
    w.knee[i].copy(F).multiplyScalar(saddle ? 0.9 : 0.55).addScaledVector(L, k * (saddle ? 0.55 : 0.2)).addScaledVector(Y, saddle ? 0.2 : 1); w.toe[i].copy(F).addScaledVector(L, k * 0.2);
  }
  const turn = clamp(b.rudder * 1.3, -0.7, 0.7), glance = smooth(0.35, 0.8, Math.sin(t * 0.23 + seed * 2)) * (n ? 1.1 : 0.55) * (Math.sin(t * 0.11 + seed) > 0 ? 1 : -1);
  look.set(1, 0.03 - 0.05 * fast, (n ? glance : glance * (1 - 0.6 * fast)) + turn * (n ? 0.5 : 0.9)); if (tube) look.addScaledVector(F, 0.35); const c = q.set(0, 0, 1).applyQuaternion(w.qC), a = Math.acos(clamp(c.dot(look.normalize()), -1, 1)); if (a > 1.1) look.lerp(c, (a - 1.1) / a).normalize(); facing(w.qH, look, up);
  if (n === 0) {
    const W = C.wheel, g = clamp(wheelTurn(b), -0.75, 0.75), A = Math.PI - 0.35 + g, y = Math.sin(A) * W.r, l = leverLean(b), T = C.throttle; w.fixed[0] = w.fixed[1] = true;
    w.hand[0].set(W.x - y * Math.sin(W.rake) - 0.085, W.y + y * Math.cos(W.rake) + 0.035, W.z + Math.cos(A) * W.r - 0.015); w.hand[1].set(T.x + Math.sin(l) * 0.16 - 0.09, T.y + Math.cos(l) * 0.16 + 0.035, T.z + 0.01);
  } else if (n === 1) {
    // One hand is enough at rest; at speed both hold on to the hoop in front.
    const hx = C.jockeys[0] - 0.4, both = fast > 0.35 || Math.abs(o.side) > 3; w.fixed[0] = true; w.fixed[1] = both; w.hand[0].set(hx, 1.13, -0.1); if (both) w.hand[1].set(hx, 1.13, 0.1); else w.hand[1].set(-0.17, -0.3, 0.27);
  } else { const s = top + 0.015, z = tube ? seat.z + sg * 0.05 : 0; w.fixed[0] = w.fixed[1] = true; if (tube) for (const i of [0, 1]) w.hand[i].set(seat.x + (i ? -1 : 1) * sg * 0.3, s, z); else for (const i of [0, 1]) w.hand[i].set(seat.x - 0.08, s, (i ? 1 : -1) * 0.27); }
  S.solve(dt, 15);
}
