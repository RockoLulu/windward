import type * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import { GLIDER as G } from '../sim/gliderShape.ts';

/** Where the glider's shadow falls on land: her wing's height and middle, her axes thrown down-sun onto the level, and the way of the light per metre of height. One for all grounds. */
const u = { uFlyP: { value: [0, 0, 0, 0] }, uFlyM: { value: [1, 0, 0, 1] }, uFlyS: { value: [0, 0] } };
export const flyUniforms = u;
/** `none` when nobody flies here. */
export function throwShade(b: BoatSim | null, sun: THREE.Vector3) {
  const P = u.uFlyP.value; if (!b || sun.y < 0.03) { P[3] = 0; return; } const R = b.R, kx = sun.x / sun.y, kz = sun.z / sun.y, y = G.wing.y + 0.2 - b.cg0y, M = u.uFlyM.value;
  P[0] = b.x + R[1] * y; P[1] = b.y + R[4] * y; P[2] = b.z + R[7] * y; u.uFlyS.value[0] = kx; u.uFlyS.value[1] = kz; M[0] = R[0] - kx * R[3]; M[1] = R[6] - kz * R[3]; M[2] = R[2] - kx * R[5]; M[3] = R[8] - kz * R[5];
  // Edge on to the sun she throws hardly more than a line.
  P[3] = Math.abs(M[0] * M[3] - M[1] * M[2]) > 0.04 ? 1 : 0;
}
/** What is left of the sun on the ground at vWp. The half shade grows with her height by the width of the sun. */
export const FLY_GLSL = /* glsl */ `uniform vec4 uFlyP, uFlyM; uniform vec2 uFlyS;
  float flown(float x, float h, float w) { return clamp((min(x + 0.5 * w, h) - max(x - 0.5 * w, -h)) / w, 0.0, 1.0); }
  float flyShade() {
    if (uFlyP.w < 0.5) return 1.0; float up = uFlyP.y - vWp.y; vec2 d = vWp.xz - uFlyP.xz + uFlyS * up; if (up < -1.0 || dot(d, d) > 900.0) return 1.0;
    float D = uFlyM.x * uFlyM.w - uFlyM.y * uFlyM.z, a = (d.x * uFlyM.w - d.y * uFlyM.z) / D, b = abs(d.y * uFlyM.x - d.x * uFlyM.y) / abs(D), w = 0.05 + 0.0093 * max(up, 0.0) * (1.0 + dot(uFlyS, uFlyS)), t = b / 9.0;
    float wing = flown(a + 0.23 + 0.12 * t * t, mix(0.56, 0.3, t * t), w) * flown(b, 9.0, w), body = flown(a + 1.35, 4.1, w) * flown(b, mix(0.09, 0.35, smoothstep(-3.2, 0.2, a)) * smoothstep(2.9, 1.9, a) + 0.02, w), tail = flown(a + 5.2, 0.23, w) * flown(b, 1.6, w);
    return 1.0 - max(wing, max(body, tail)); }`;
