import { WASHES, type Wash } from '../sim/wash.ts';

const none = () => new Float32Array(WASHES * 4);
/** Uniforms of the ships' waves; the water reads the very numbers the hulls feel. */
export const washUniforms = { uWashN: { value: 0 }, uWashA: { value: none() }, uWashB: { value: none() }, uWashC: { value: none() } };
export function setWash(w: Wash | null) { const u = washUniforms; u.uWashN.value = w ? w.n : 0; if (w) { u.uWashA.value = w.a; u.uWashB.value = w.b; u.uWashC.value = w.c; } }

/** Same sum as Wash.height, with its slope, and the white water: froth along the hull, the bow wave and the long trail. */
export const WASH_GLSL = /* glsl */ `
uniform int uWashN; uniform vec4 uWashA[${WASHES}], uWashB[${WASHES}], uWashC[${WASHES}];
/** Height, slope along x and z. */
vec3 washAt(vec2 p, float fine) {
  vec3 o = vec3(0.0);
  for (int q = 0; q < ${WASHES}; q++) {
    if (q >= uWashN) break; vec4 a = uWashA[q], b = uWashB[q]; vec2 d = p - a.xy; float X = -dot(d, a.zw); if (X < 0.0 || X > 900.0) continue;
    float y = d.y * a.z - d.x * a.w - 0.5 * b.w * X * X, Y = abs(y), s = y < 0.0 ? -1.0 : 1.0, k = b.x; if (Y > 0.36 * X + b.z * 2.0 + 12.0) continue;
    float sd = b.z * 0.45 + 0.055 * X, e = (Y - b.z * 0.5 - 0.325 * X) / sd, on = min(1.0, X / (b.z * 0.8)) * min(1.0, (900.0 - X) / 300.0) * b.y / pow(1.0 + X * k * 0.6, 0.3333) * smoothstep(1.6, 0.5, k * fine);
    float g = exp(-e * e) * on, h = 0.3 * exp(-pow(Y / (0.2 * X + b.z), 2.0)) * on, th = k * (0.866 * Y - 1.2247 * X), n = sin(th) * g * k;
    vec2 along = -a.zw, out_ = vec2(-a.w, a.z) * s;
    o += vec3(g * cos(th) + h * cos(k * X), along * (n * 1.2247 - h * k * sin(k * X)) - out_ * (n * 0.866));
  }
  return o;
}
/** Foam and churned water. */
vec2 washFoam(vec2 p) {
  vec2 o = vec2(0.0);
  for (int q = 0; q < ${WASHES}; q++) {
    if (q >= uWashN) break; vec4 a = uWashA[q], b = uWashB[q], c = uWashC[q]; vec2 d = p - a.xy; float X = -dot(d, a.zw); if (X < -4.0 || X > 900.0) continue;
    float Y = abs(d.y * a.z - d.x * a.w - 0.5 * b.w * X * X); if (Y > 0.36 * X + b.z * 2.0) continue; float aft = X - c.x * 0.94, T = max(aft, 0.0);
    float w = b.z * 0.36 + 0.035 * T, body = smoothstep(1.0, 0.25, Y / w) * smoothstep(-b.z * 0.4, b.z * 0.3, aft);
    float side = b.z * 0.5 * (1.0 - pow(1.0 - clamp(X / (c.x * 0.36), 0.0, 1.0), 1.7)), skin = smoothstep(0.6 + b.z * 0.05, 0.0, abs(Y - side)) * smoothstep(-1.5, 1.0, X) * step(aft, 0.0);
    // The bow wave stands off the hull and falls over once.
    float ride = Y - side - 0.2 * X - 0.3, bow = smoothstep(0.35 + b.z * 0.06 + 0.03 * X, 0.0, abs(ride)) * exp(-X / (6.0 + b.z * 1.6)) * smoothstep(-0.5, 1.5, X);
    o = max(o, vec2(c.y * max(max(body * (0.95 * exp(-T / (c.z * 11.0)) + 0.2 * exp(-T / (c.z * 45.0))), skin * 0.55), bow * 1.15), body * exp(-T / (c.z * 70.0)) * 0.9));
  }
  return o;
}`;
