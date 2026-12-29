import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import { GLIDER as G } from '../sim/gliderShape.ts';
import { clamp, smooth } from '../sim/math.ts';
import { quality } from './assets.ts';
import { facing, type Sailor } from './crew.ts';
import { HANDLE, STICK, stickLean } from './gliderCabin.ts';
import { gliding } from './gliderState.ts';
import { Kit, fin, patch, type P3 } from './motorKit.ts';
import { jolt } from './ribCrew.ts';

const v3 = () => new THREE.Vector3(), up = v3(), F = v3(), L = v3(), Fc = v3(), Uc = v3(), look = v3(), q = v3(), c = v3();
/** Where the hand holds a stick, from its foot. */
export function stickGrip(b: BoatSim, i: number, out: THREE.Vector3) { const S = STICK[i], a = stickLean(gliding(b)), l = 0.27; return out.set(S.x - Math.sin(a.aft) * l, S.y + Math.cos(a.aft) * Math.cos(a.side) * l, Math.sin(a.side) * l); }
const wander = (t: number, s: number) => smooth(0.2, 0.7, Math.sin(t * 0.19 + s * 2)) * (Math.sin(t * 0.083 + s) > 0 ? 1 : -1);

/** The two of them on their backs under the canopy: the pilot with a light hand on the stick, both looking for the next cloud. */
export function recline(S: Sailor, n: number, b: BoatSim, t: number, dt: number) {
  const i = n % G.seats.length, seat = G.seats[i], w = S.want, s = gliding(b), o = jolt(S, b, dt), seed = n * 2.3, wob = Math.sin(t * 0.37 + seed) * 0.6 + Math.sin(t * 0.83 + seed * 3) * 0.4, pilot = i === 0, back = seat.back;
  up.set(clamp(o.push * 0.006, -0.04, 0.04), 1, clamp(o.side * 0.005, -0.05, 0.05) + 0.02 * wob).normalize(); F.set(1, 0, 0).addScaledVector(up, -up.x).normalize(); L.crossVectors(up, F).normalize();
  Uc.copy(up).multiplyScalar(Math.cos(back)).addScaledVector(F, -Math.sin(back)); Fc.copy(F).multiplyScalar(Math.cos(back)).addScaledVector(up, Math.sin(back));
  w.hip.set(seat.x, seat.y + 0.1 + clamp(o.y, -0.03, 0.03) * 0.4 + 0.002 * Math.sin(t * 1.4 + seed), 0); facing(w.qP, q.copy(F).multiplyScalar(0.8).addScaledVector(up, 0.6), c.copy(up).multiplyScalar(0.8).addScaledVector(F, -0.6)); facing(w.qC, q.copy(Fc).addScaledVector(L, pilot ? 0 : 0.08 * wob), Uc);
  for (const j of [0, 1]) { const k = j ? 1 : -1; if (pilot) { const push = 0.045 * clamp(s.yaw, -1, 1) * k; w.foot[j].set(2.4 + push, 0.57, k * 0.085); w.toe[j].set(0.42, 0.9, 0); } else { w.foot[j].set(1.24 + 0.03 * k, 0.5, k * 0.185); w.toe[j].set(0.6, 0.8, -k * 0.05); } w.knee[j].set(0.3, 1, k * (pilot ? 0.16 : 0.24)); }
  // Along the horizon and up into the turn, at the clouds ahead, down at the board now and then.
  const g = wander(t, seed), read = pilot ? smooth(0.86, 0.96, Math.sin(t * 0.41)) : 0, sky = smooth(0.5, 0.9, Math.sin(t * 0.13 + seed * 1.7));
  look.set(1, 0.02 + 0.32 * sky - 0.4 * read, clamp(s.bank * 1.2, -0.9, 0.9) + (pilot ? 0.55 : 0.95) * g * (1 - read)).normalize(); c.set(0, 0, 1).applyQuaternion(w.qC); c.y *= 0.3; c.normalize(); const r = Math.acos(clamp(c.dot(look), -1, 1)); if (r > 1.15) look.lerp(c, (r - 1.15) / r).normalize(); facing(w.qH, look, up);
  if (pilot) {
    w.fixed[0] = w.fixed[1] = true; stickGrip(b, 0, w.hand[1]); w.hand[1].x -= 0.07; w.hand[1].y -= 0.015; w.hand[1].z += 0.02;
    // The left one lies by the airbrakes when they are wanted, else on the thigh.
    if (s.brakes > 0.02 || !s.air || s.height < 80) w.hand[0].set(HANDLE.x - HANDLE.pull * s.brakes - 0.06, HANDLE.y + 0.0, HANDLE.z + 0.05); else w.hand[0].set(1.76, 0.67, -0.15);
  } else { w.fixed[0] = w.fixed[1] = true; w.hand[0].set(0.86, 0.72 + 0.01 * wob, -0.14); w.hand[1].set(0.88, 0.72, 0.14); if (g > 0.75 && s.air) w.hand[1].set(0.72, 1.0, 0.25); }
  S.solve(dt, pilot ? 14 : 8);
}

/** Cotton hat with a floppy brim, round the head joint: under a canopy the sun is hot. */
export function sunHat(): THREE.BufferGeometry {
  const k = new Kit(), n = quality.high ? 28 : 16, C = [0, 0.088, 0.018], COTTON = fin(0xf1ece0, 0.95), BAND = fin(0x6d8794, 0.9), at = (a: number, r: number, y: number): P3 => [C[0] + 0.098 * r * Math.sin(a), C[1] + y, C[2] + 0.12 * r * Math.cos(a)];
  const crown: [number, number][] = [[0, 0.124], [0.35, 0.123], [0.7, 0.113], [0.92, 0.09], [1.02, 0.05], [1.05, 0.022]], brim: [number, number][] = [[1.055, 0.012], [1.25, 0.004], [1.48, -0.012], [1.66, -0.032], [1.65, -0.036], [1.45, -0.018], [1.0, 0.006]], turned = (p: [number, number][], f: ReturnType<typeof fin>, wave: number) => k.put(patch((u, v) => { const [r, y] = p[Math.round(u * (p.length - 1))], a = (1 - v) * Math.PI * 2; return at(a, r, y + wave * clamp(r - 1.1, 0, 1) * (Math.sin(a * 3 + 1) * 0.022 + Math.sin(a * 2) * 0.016)); }, p.length - 1, n, 1.0), f);
  turned(crown, COTTON, 0); turned([[1.058, 0.036], [1.066, 0.012]], BAND, 0); turned(brim, COTTON, 1); return k.build();
}
const KNIT = [0xa3271f, 0x22364f, 0xd8a02c, 0x5b6a5a, 0xc9c4b8, 0x2f6d78], wool: THREE.BufferGeometry[] = [];
/** Knitted hat pulled down over the ears, its edge turned up: in the ice nobody goes without. */
export function woolHat(i: number): THREE.BufferGeometry {
  const c = i % KNIT.length; if (wool[c]) return wool[c]; const k = new Kit(), n = quality.high ? 48 : 20, C = [0, 0.088, 0.012], Y = fin(KNIT[c], 0.98), E = fin(KNIT[(c + 4) % KNIT.length], 0.98);
  // Lower at the back of the neck than over the eyes, with ribs all round.
  const turned = (p: [number, number][], f: ReturnType<typeof fin>, rib: number) => k.put(patch((u, v) => { const [r, y] = p[Math.round(u * (p.length - 1))], a = (1 - v) * Math.PI * 2, q = r * (1 + rib * Math.cos(a * n / 2)); return [C[0] + 0.1 * q * Math.sin(a), C[1] + y - 0.02 * (1 - y / 0.14) * (1 - Math.cos(a)) * 0.5 - 0.012 * (1 - y / 0.14) * Math.abs(Math.sin(a)), C[2] + 0.122 * q * Math.cos(a)]; }, p.length - 1, n, 1.0), f);
  turned([[0, 0.145], [0.3, 0.143], [0.62, 0.13], [0.86, 0.106], [1.0, 0.07], [1.05, 0.035]], Y, 0.006); turned([[1.05, 0.046], [1.1, 0.042], [1.115, 0.02], [1.11, -0.012], [1.07, -0.018], [1.0, -0.012]], E, 0.012); return (wool[c] = k.build());
}
