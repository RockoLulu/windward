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

/** The finished sky as a panorama: longitude across, square root of the elevation up, which is fine at the horizon and still sharp overhead. */
export const PANO_GLSL = /* glsl */ `
uniform sampler2D uPano, uRing;
vec2 panoUv(vec3 d) { return vec2(atan(d.z, d.x) * 0.15915494 + 0.5, sqrt(atan(max(d.y, 0.0), length(d.xz)) * 0.63661977)); }
vec3 skyAt(vec3 d, float lod) { vec2 q = panoUv(d); return textureLod(uPano, vec2(q.x, max(q.y, 0.004 * exp2(lod))), lod).rgb; }
`;

export const FOG_GLSL = /* glsl */ `
uniform float uFogDensity;
uniform vec3 uFogCol;
/** Haze out on the ocean, 0..1: it takes what is more than a few kilometres off, so that one coast can go and another come. */
uniform float uVeil;
float fogAmount(float d) { float f = d * uFogDensity; return 1.0 - exp(-f * f - f * 0.18) * (1.0 - uVeil * smoothstep(2200.0, 4600.0, d)); }
/** Sun that gets past the mountains; none stand in the way outside their region. q: place as a share of its width, 0 in the middle. */
float shadeAt(sampler2D s, vec2 q) { vec2 e = abs(q); return mix(texture2D(s, q + 0.5).r, 1.0, smoothstep(0.5, 0.52, max(e.x, e.y))); }`;

/** Haze takes the colour of the sky behind it, so distance glows towards the sun; in rain that of the deck above. Needs PANO_GLSL and FOG_GLSL. */
export const HAZE_GLSL = /* glsl */ `
vec3 hazeAt(vec3 dir) {
  float wet = smoothstep(2e-4, 4e-4, uFogDensity), up = smoothstep(60.0, 400.0, cameraPosition.y); vec3 d = normalize(vec3(dir.x, mix(0.035, 0.3, wet), dir.z)), c = vec3(0.0); if (up < 1.0) c = skyAt(d, 4.0 + wet);
  // From high up the haze fills a tall band, where the few columns of the small picture would show as stripes.
  if (up > 0.0) c = mix(c, textureLod(uRing, vec2(atan(dir.z, dir.x) * 0.15915494 + 0.5, 0.25 + 0.5 * wet), 0.0).rgb, up);
  return mix(uFogCol, c, 0.75); }`;

/** Single scattering through air, haze and ozone, in kilometres. Mirrored in sky.ts. */
export const ATMO_GLSL = /* glsl */ `
uniform vec3 uSunDir; uniform float uHaze;
const float RE = 6360.0, RA = 6420.0;
const vec3 BR = vec3(5.8e-3, 13.5e-3, 33.1e-3), BO = vec3(0.65e-3, 1.88e-3, 0.085e-3);
float toTop(vec3 p, vec3 d) { float b = dot(p, d); return -b + sqrt(max(0.0, b * b - dot(p, p) + RA * RA)); }
vec3 dens(float h) { return vec3(exp(-h / 8.0), exp(-h / 1.2), max(0.0, 1.0 - abs(h - 25.0) / 15.0)); }
vec3 sunThrough(vec3 p) {
  float b = dot(p, uSunDir), c = length(p - b * uSunDir), vis = b > 0.0 ? 1.0 : smoothstep(RE - 6.0, RE + 14.0, c);
  float t = toTop(p, uSunDir) / 6.0; vec3 o = vec3(0.0);
  for (int i = 0; i < 6; i++) { vec3 q = p + uSunDir * t * (float(i) + 0.5); o += dens(max(0.0, length(q) - RE)) * t; }
  return vis * exp(-(BR * o.x + 0.0044 * uHaze * o.y + BO * o.z));
}
vec3 atmosphere(vec3 d) {
  vec3 p = vec3(0.0, RE + 0.02, 0.0); float T = toTop(p, d), mu = dot(d, uSunDir), last = 0.0;
  float pr = 0.0596831 * (1.0 + mu * mu), g = 0.77, pm = 0.0795775 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
  vec3 L = vec3(0.0), o = vec3(0.0);
  for (int i = 1; i <= 18; i++) {
    float t = T * pow(float(i) / 18.0, 2.0), ds = t - last; vec3 q = p + d * (last + ds * 0.5); last = t;
    float h = length(q) - RE; vec3 k = dens(h) * ds; o += k * 0.5;
    vec3 through = exp(-(BR * o.x + 0.0044 * uHaze * o.y + BO * o.z)); o += k * 0.5;
    vec3 S = sunThrough(q);
    // Light bounced around more than once is nearly even in all directions.
    vec3 multi = (0.055 + 0.25 * S) * vec3(0.9, 1.0, 1.12) * smoothstep(-0.12, 0.25, uSunDir.y) * 0.32;
    L += through * ((BR * k.x) * (pr * S + multi * 0.35) + 0.004 * uHaze * k.y * (pm * S + multi * 0.12));
  }
  return L * 5.6;
}`;
