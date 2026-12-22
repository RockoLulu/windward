import { CHOP, WAVES } from '../sim/waves.ts';

/** Trochoidal sum, identical to sim/waves.ts. Positions are relative to uOrigin for precision. */
export const WAVE_GLSL = /* glsl */ `
#define NW ${WAVES}
uniform vec4 uWave[NW]; // kx, kz, k, phase
uniform float uAmp[NW];
void gerstner(vec2 p, float cell, float att, out vec3 disp, out vec2 slope, out float fold) {
  disp = vec3(0.0); slope = vec2(0.0); fold = 0.0;
  for (int i = 0; i < NW; i++) {
    vec4 w = uWave[i];
    // Drop waves the local mesh spacing cannot carry.
    float a = uAmp[i] * att * (1.0 - smoothstep(0.9, 2.1, w.z * cell));
    float th = dot(w.xy, p) + w.w;
    float s = sin(th) * a, c = cos(th) * a;
    disp.y += c;
    disp.xz -= w.xy / w.z * s * ${CHOP.toFixed(2)};
    slope -= w.xy * s;
    fold += w.z * c * ${CHOP.toFixed(2)};
  }
}`;

export const SKY_GLSL = /* glsl */ `
uniform vec3 uSunDir, uSunCol, uZenith, uHorizon, uCloudLit, uCloudDark;
uniform float uCover, uDay, uFlash;
uniform sampler2D uNoise;
uniform vec2 uCloudOff;
vec3 skyBase(vec3 d) {
  float h = max(d.y, 0.0);
  vec3 c = mix(uHorizon, uZenith, 1.0 - exp(-h * 3.4));
  float mu = max(dot(d, uSunDir), 0.0);
  float clear = 1.0 - uCover * 0.85;
  c += uSunCol * (0.09 * pow(mu, 6.0) + 0.25 * pow(mu, 60.0)) * clear;
  return c;
}
float cloudField(vec2 uv) {
  float n = texture2D(uNoise, uv * 0.11).r * 0.55 + texture2D(uNoise, uv * 0.31 + 0.3).r * 0.27
          + texture2D(uNoise, uv * 0.83 + 0.7).r * 0.12 + texture2D(uNoise, uv * 2.3).r * 0.06;
  return n;
}
vec4 clouds(vec3 d) {
  if (d.y < 0.004) return vec4(0.0);
  vec2 uv = d.xz / (d.y + 0.11) * 0.62 + uCloudOff;
  float n = cloudField(uv);
  float lo = mix(0.70, 0.30, uCover);
  float a = smoothstep(lo, lo + mix(0.13, 0.22, uCover), n);
  float toSun = cloudField(uv + uSunDir.xz * 0.16);
  float shade = clamp(0.62 + (n - toSun) * 3.2 - (n - lo) * mix(0.6, 1.5, uCover), 0.0, 1.0);
  vec3 c = mix(uCloudDark, uCloudLit, shade);
  float mu = max(dot(d, uSunDir), 0.0);
  c += uSunCol * pow(mu, 10.0) * 0.22 * (1.0 - a * 0.7) * (1.0 - uCover * 0.7);
  c += vec3(0.7, 0.75, 0.9) * uFlash * n;
  a *= smoothstep(0.004, 0.10, d.y);
  return vec4(c, a);
}`;

export const FOG_GLSL = /* glsl */ `
uniform float uFogDensity;
uniform vec3 uFogCol;
float fogAmount(float d) { float f = d * uFogDensity; return 1.0 - exp(-f * f); }`;
