import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { PLANE as P } from '../sim/seaplaneShape.ts';
import { facing, type Sailor } from './crew.ts';
import { fin, Kit, M } from './motorKit.ts';
import { jolt } from './ribCrew.ts';
import { QUADRANT } from './seaplaneCabin.ts';
import { flying } from './seaplaneState.ts';
import { V } from './boatParts.ts';
import { quality } from './assets.ts';

const v3 = () => new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), up = v3(), F = v3(), L = v3(), Fc = v3(), Uc = v3(), look = v3(), q = v3(), c = v3();
/** Travel of the yoke towards the pilot, metres, and how far it is turned, clockwise for them. */
export const yokeAt = (b: BoatSim) => { const s = flying(b); return { back: 0.08 * clamp(s.pull, -1, 1) + 0.02, turn: 1.15 * clamp(s.roll, -1, 1) }; };
/** Where a hand holds the yoke: `s` -1 left, 1 right. */
export function yokeGrip(b: BoatSim, z: number, s: number, out: THREE.Vector3) { const { back, turn } = yokeAt(b), a = P.yoke, y = 0.055, h = s * a.r; return out.set(a.x - back - 0.015, a.y + y * Math.cos(turn) - h * Math.sin(turn), z + h * Math.cos(turn) + y * Math.sin(turn)); }
const wander = (t: number, s: number) => smooth(0.25, 0.75, Math.sin(t * 0.21 + s * 2)) * (Math.sin(t * 0.09 + s) > 0 ? 1 : -1);

/** Everybody in the cabin, by seat: the pilot with hands on yoke and throttle and feet on the pedals, the others at their windows. */
export function aboard(S: Sailor, n: number, b: BoatSim, t: number, dt: number) {
  const i = n % P.seats.length, seat = P.seats[i], w = S.want, s = flying(b), o = jolt(S, b, dt), seed = n * 2.3, wob = Math.sin(t * 0.37 + seed) * 0.6 + Math.sin(t * 0.83 + seed * 3) * 0.4, out = Math.sign(seat.z), pilot = i === 0, shake = s.air ? clamp(o.rough, 0, 1) : 0;
  // Belted in, they lean with the aircraft; what the seat does not hold sways a little.
  up.copy(Y); up.x += clamp(o.push * 0.008, -0.05, 0.05); up.z += clamp(o.side * 0.006, -0.05, 0.05) + 0.03 * wob * (pilot ? 0.3 : 1); up.normalize(); F.set(1, 0, pilot ? 0 : out * 0.1 * (1 + wob)); F.addScaledVector(up, -F.dot(up)).normalize(); L.crossVectors(up, F).normalize();
  const back = pilot ? 0.06 : 0.14; Uc.copy(up).multiplyScalar(Math.cos(back)).addScaledVector(F, -Math.sin(back)); Fc.copy(F).multiplyScalar(Math.cos(back)).addScaledVector(up, Math.sin(back));
  w.hip.set(seat.x - 0.06, seat.y + 0.085 + clamp(o.y, -0.03, 0.03) * 0.5 + 0.003 * Math.sin(t * 1.4 + seed), seat.z); facing(w.qP, F, up); facing(w.qC, q.copy(Fc).addScaledVector(L, -out * (pilot ? 0 : 0.12 + 0.1 * wob)), Uc);
  const floor = P.cabin.floor + 0.01;
  for (const j of [0, 1]) { const k = j ? 1 : -1; if (i < 2) { const push = pilot ? 0.05 * clamp(s.yaw, -1, 1) * k : 0; w.foot[j].set(pilot ? 1.13 + push : 1.04 - 0.08 * j, pilot ? 1.44 : floor + S.ankle, seat.z + k * 0.11); w.toe[j].set(0.72, pilot ? 0.7 : 0.05, 0); } else { w.foot[j].set(seat.x + 0.42 - 0.07 * (j === n % 2 ? 1 : 0), floor + S.ankle, seat.z + k * 0.12); w.toe[j].set(1, 0.02, k * 0.12); } w.knee[j].set(0.4, 1, k * 0.16); }
  const g = wander(t, seed); if (pilot) { // Into the turn, down at the instruments now and then, along the coast when there is time.
    const read = smooth(0.82, 0.95, Math.sin(t * 0.43)); look.set(1, 0.0 - 0.42 * read, clamp(s.bank * 1.1, -0.8, 0.8) + 0.6 * g * (s.air && s.height > 40 ? 1 : 0.35)); }
  else look.set(lerp(0.75, 0.25, Math.max(0, g)), s.air ? -0.22 - 0.2 * Math.max(0, wob) : -0.03, out * (0.75 + 0.35 * g));
  look.normalize(); c.set(0, 0, 1).applyQuaternion(w.qC); const r = Math.acos(clamp(c.dot(look), -1, 1)); if (r > 1.15) look.lerp(c, (r - 1.15) / r).normalize(); facing(w.qH, look, up);
  if (pilot) {
    // The right hand goes to the throttle for take-off and landing and while the lever moves.
    w.fixed[0] = w.fixed[1] = true; yokeGrip(b, seat.z, -1, w.hand[0]); w.hand[0].x -= 0.07; w.hand[0].y -= 0.02; w.hand[0].z -= 0.015;
    if (!s.air || s.height < 25 || Math.abs(b.c.motor - s.throttle) > 0.03 || Math.sin(t * 0.19) > 0.82) { const a = lever(s.throttle); w.hand[1].set(QUADRANT.x + 0.12 * Math.sin(a) - 0.08, QUADRANT.y + 0.12 * Math.cos(a) - 0.01, QUADRANT.z - 0.042); } else { yokeGrip(b, seat.z, 1, w.hand[1]); w.hand[1].x -= 0.07; w.hand[1].y -= 0.02; w.hand[1].z += 0.015; }
  } else if (shake > 0.6 || s.stall > 0.5) { w.fixed[0] = w.fixed[1] = true; for (const j of [0, 1]) w.hand[j].set(seat.x + 0.14, seat.y + 0.04, seat.z + (j ? 1 : -1) * 0.2); } // Hold on to the seat.
  else { w.fixed[0] = w.fixed[1] = false; w.hand[0].set(0.13, -0.27, 0.27 + 0.03 * wob); w.hand[1].set(-0.12, -0.26, 0.3); if (i % 3 === 2 && g > 0.6) w.hand[0].set(0.05, 0.12, 0.34); }
  S.solve(dt, pilot ? 14 : 8);
}
/** Lean of the throttle lever, radians; forward is open. */
export const lever = (m: number) => lerp(-0.75, 0.3, clamp(m, 0, 1));

/** Headset round the head joint: band, cups, a boom to the mouth. */
export function headsetGeometry(): THREE.BufferGeometry {
  const k = new Kit(), D = fin(0x17191c, 0.5), G = fin(0x3c5a4c, 0.5), hi = quality.high, band: THREE.Vector3[] = []; for (let i = 0; i <= 8; i++) { const a = lerp(-1.45, 1.45, i / 8); band.push(V(0.091 * Math.sin(a), 0.082 + 0.122 * Math.cos(a) * (Math.abs(a) > 1.4 ? 0.4 : 1), 0.004)); } k.pipe(band, 0.007, D, 3, 6);
  k.both((g) => { k.cyl(0.036, 0.031, 0.026, G, M(g * 0.092, 0.07, 0.008, 0, 0, g * -Math.PI / 2), hi ? 18 : 10); k.cyl(0.037, 0.037, 0.012, D, M(g * 0.076, 0.07, 0.008, 0, 0, Math.PI / 2), hi ? 18 : 10); }); k.pipe([V(0.095, 0.052, 0.018), V(0.09, 0.025, 0.07), V(0.055, 0.012, 0.115), V(0.028, 0.014, 0.126)], 0.0035, D, 3, 5); k.ball(0.011, D, M(0.024, 0.015, 0.126));
  return k.build();
}
