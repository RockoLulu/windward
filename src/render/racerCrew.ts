import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { RACER as P } from '../sim/racerShape.ts';
import { quality } from './assets.ts';
import { V } from './boatParts.ts';
import { facing, type Sailor } from './crew.ts';
import { Kit, M, fin, patch, type P3 } from './motorKit.ts';
import { LEVER, leverAt, stickLean } from './racerCabin.ts';
import { racing } from './racerState.ts';
import { jolt } from './ribCrew.ts';

const v3 = () => new THREE.Vector3(), up = v3(), F = v3(), L = v3(), Fc = v3(), Uc = v3(), look = v3(), c = v3();
/** The pilot, alone, upright and rather busy: right hand on the stick, left hand on the lever, the head low behind the screen when she is fast. */
export function pilot(S: Sailor, n: number, b: BoatSim, t: number, dt: number) {
  const seat = P.seats[0], w = S.want, s = racing(b), o = jolt(S, b, dt), wob = Math.sin(t * 0.37) * 0.6 + Math.sin(t * 0.83 + 3) * 0.4, fast = smooth(60, 130, s.speed), heavy = clamp((s.g - 1) / 5, 0, 1); void n;
  up.set(clamp(o.push * 0.006, -0.04, 0.05), 1, clamp(o.side * 0.005, -0.05, 0.05) + 0.012 * wob).normalize(); F.set(1, 0, 0).addScaledVector(up, -up.x).normalize(); L.crossVectors(up, F).normalize();
  const back = 0.1 - 0.12 * heavy; Uc.copy(up).multiplyScalar(Math.cos(back)).addScaledVector(F, -Math.sin(back)); Fc.copy(F).multiplyScalar(Math.cos(back)).addScaledVector(up, Math.sin(back));
  w.hip.set(seat.x - 0.02, seat.y + 0.09 - 0.03 * heavy + clamp(o.y, -0.03, 0.03) * 0.4 + 0.003 * Math.sin(t * 1.5), 0); facing(w.qP, F, up); facing(w.qC, Fc, Uc);
  for (const j of [0, 1]) { const k = j ? 1 : -1; w.foot[j].set(-0.56 + 0.05 * clamp(s.yaw, -1, 1) * k, 1.17, k * 0.12); w.toe[j].set(0.65, 0.75, 0); w.knee[j].set(0.4, 1, k * 0.12); }
  // Along the horizon, into the turn, at the coast to the side, at the dials now and then.
  const read = smooth(0.9, 0.97, Math.sin(t * 0.47)), g = smooth(0.4, 0.8, Math.sin(t * 0.21)) * (Math.sin(t * 0.09) > 0 ? 1 : -1); look.set(1, 0.02 - 0.45 * read - 0.1 * heavy, clamp(s.bank * 1.1, -0.9, 0.9) + 0.6 * g * (1 - 0.7 * fast) * (1 - read)).normalize();
  c.set(0, 0, 1).applyQuaternion(w.qC); const r = Math.acos(clamp(c.dot(look), -1, 1)); if (r > 1.1) look.lerp(c, (r - 1.1) / r).normalize(); facing(w.qH, look, up);
  const a = stickLean(s), l = leverAt(s.throttle), T = P.stick; w.fixed[0] = w.fixed[1] = true; w.hand[1].set(T.x - Math.sin(a.aft) * 0.32 - 0.075, T.y + Math.cos(a.aft) * Math.cos(a.side) * 0.32 - 0.01, Math.sin(a.side) * 0.32 + 0.03); w.hand[0].set(LEVER.x + 0.15 * Math.sin(l) - 0.065, LEVER.y + 0.15 * Math.cos(l) + 0.01, LEVER.z + 0.05); S.solve(dt, 14);
}

/** Leather helmet and goggles round the head joint. */
export function leatherHelmet(): THREE.BufferGeometry {
  const k = new Kit(), hi = quality.high, HIDE = fin(0x4a2a18, 0.62), EDGE = fin(0x2f1a0f, 0.7), RIM = fin(0xa58a55, 0.35, 0.8), GLASS = fin(0x1b2629, 0.06, 0.2), STRAP = fin(0x1c1a18, 0.8), C = [0, 0.09, 0.006];
  // How far down it reaches: over the brow in front, past the ear and jaw at the sides, to the neck behind. `a` counts from the face.
  const reach = (a: number) => { const x = Math.abs(a); return x < 0.75 ? lerp(1.02, 1.12, x / 0.75) : x < 1.15 ? lerp(1.12, 2.35, smooth(0.75, 1.15, x)) : lerp(2.35, 2.05, smooth(1.5, Math.PI, x)); }, at = (a: number, t: number, o = 0): P3 => { const y = Math.cos(t), r = Math.sin(t) ** 0.92; return [C[0] + (0.0885 + o) * r * Math.sin(a), C[1] + (0.128 + o) * y - 0.004, C[2] + (0.112 + o) * r * Math.cos(a) + (Math.cos(a) < 0 ? 0.004 : 0)]; };
  k.put(patch((u, v) => { const a = lerp(Math.PI, -Math.PI, v); return at(a, lerp(0.02, reach(a), u)); }, hi ? 12 : 7, hi ? 40 : 22, 1), HIDE); k.pipe(Array.from({ length: 41 }, (_, i) => { const a = lerp(-Math.PI, Math.PI, i / 40); return V(...at(a, reach(a), 0.001)); }), 0.0035, EDGE, 1, 5);
  for (const a of [0.42, -0.42]) k.pipe(Array.from({ length: 9 }, (_, i) => V(...at(a + (i / 8) * (Math.PI - 2 * Math.abs(a)) * Math.sign(a) * 0.999, 0.16 + 0.95 * Math.sin((i / 8) * Math.PI) ** 0.6 * 0.4, 0.001))), 0.0018, EDGE, 2, 4);
  k.both((g) => { k.soft(0.02, 0.06, 0.05, 0.009, HIDE, M(g * 0.092, 0.068, -0.002)); k.put(new THREE.TorusGeometry(0.03, 0.0065, 8, hi ? 22 : 12).scale(1.12, 0.92, 1), RIM, M(g * 0.034, 0.094, 0.112, 0, g * 0.24, 0)); k.put(new THREE.SphereGeometry(0.03, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.12, 0.25, 0.92).rotateX(Math.PI / 2), GLASS, M(g * 0.034, 0.094, 0.111, 0, g * 0.24, 0)); k.pipe([V(g * 0.066, 0.094, 0.102), V(...at(g * 0.95, 1.5, 0.004)), V(...at(g * 1.6, 1.42, 0.004)), V(...at(g * 2.4, 1.36, 0.004)), V(...at(g * 3.14, 1.34, 0.004))], 0.006, STRAP, 4, 5); k.pipe([V(...at(g * 1.2, 2.3, 0)), V(g * 0.05, -0.022, 0.052), V(0, -0.034, 0.07)], 0.0055, EDGE, 4, 5); }); k.box(0.014, 0.008, 0.008, RIM, M(0, 0.096, 0.122)); return k.build();
}
