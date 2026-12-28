import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp } from '../sim/math.ts';
import { quality } from './assets.ts';
import { V } from './boatParts.ts';
import type { Finish, Hardware } from './hardware.ts';
import { GLIDER } from '../sim/gliderShape.ts';

/** Building blocks of the motor yacht and the jetski: everything opaque ends up in one mesh with one material that knows what each face is made of. */

/** What a face is made of, beyond colour, roughness and metalness. 1 to 5 are rope, as in hardware.ts. `uv` counts metres. */
export const TEAK = 10, SEWN = 11, ACCENT = 12, HULL = 13, LAMP = 14, GRIP = 15, PANE = 16, SCREEN = 17, WOODEN = 18, GRAPHIC = 19, LIVERY = 20, SHEET = 21, DIAL = 22, RIBS = 23, DOPE = 24;
export interface Fin extends Finish { k?: number; /** Share of the light that gets there at all, for what stands in a cabin. */ a?: number }
export const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z);
export const fin = (c: number, r: number, m = 0, k = 0, a = 1): Fin => ({ c, r, m, k, a });
export type P3 = [x: number, y: number, z: number];

/** Lamps come on as the light goes. Brightness follows the exposure, so that they look the same by day and night. */
const night = { uNight: { value: 0 }, uGlow: { value: 1 } };
export const dusk = (day: number, glow: number) => { night.uNight.value = clamp((0.5 - day) / 0.42, 0, 1); night.uGlow.value = glow; };
export const dark = () => night.uNight.value;

export interface Paint { material: THREE.MeshStandardMaterial; accent: THREE.Color; hull: THREE.Color; time: { value: number }; wet: { value: number }; /** Instruments of an aircraft: airspeed, height, climb, engine speed as needle angles; bank, pitch, heading, turn; boost, height by the thousand, slip. */ dial: { value: THREE.Vector4[] }; /** Two corners of the room whose lamps are on by night; everywhere under a roof unless told otherwise. */ room: { value: THREE.Vector3[] } }
/** A wing that bends: how far its tip stands above the straight one, and a surface that turns about a hinge on it (a point and the angle, the axis). */
export interface Flex { tip: { value: number }; hinge: { value: THREE.Vector4[] } }
const FLEX = `uniform float uFlex; uniform vec4 uHinge[2]; vec3 hinged(vec3 p) { vec3 a = uHinge[1].xyz; float c = cos(uHinge[0].w); return p * c + cross(a, p) * sin(uHinge[0].w) + a * dot(a, p) * (1.0 - c); }
      vec2 flexed(vec3 p) { float a = max(0.0, abs(p.z) - 0.4) / 8.6 * step(-2.5, p.x); return uFlex * vec2(a * a * (1.5 - 0.5 * a), (3.0 * a - 1.5 * a * a) / 8.6); }\n`;
const FLEXED = `{ transformed = uHinge[0].xyz + hinged(transformed - uHinge[0].xyz); vec2 fl = flexed(transformed); float up = transformed.y - ${GLIDER.wing.y.toFixed(3)} - ${GLIDER.wing.dihedral.toFixed(4)} * abs(transformed.z); transformed.y += fl.x; transformed.z -= sign(transformed.z) * fl.y * up; }`;
/** Shadow of a bending wing. */
export function flexDepth(f: Flex) {
  const m = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); m.onBeforeCompile = (s) => { Object.assign(s.uniforms, { uFlex: f.tip, uHinge: f.hinge }); s.vertexShader = FLEX + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${FLEXED}`); }; m.customProgramCacheKey = () => 'flexdepth'; return m;
}
/** Panels are seen from both sides and their normals may point inwards; the offset against shadow acne has to go towards the light all the same. */
const TOWARDS = THREE.ShaderChunk.shadowmap_vertex.replace('shadowWorldNormal * directionalLightShadows', '( dot( shadowWorldNormal, vec3( directionalShadowMatrix[ i ][ 0 ].z, directionalShadowMatrix[ i ][ 1 ].z, directionalShadowMatrix[ i ][ 2 ].z ) ) > 0.0 ? - 1.0 : 1.0 ) * shadowWorldNormal * directionalLightShadows');
/** One per boat, for her colours; the program is shared. */
export function motorMaterial(accent: string, hull: string, flex?: Flex): Paint {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }), p: Paint = { material: m, accent: new THREE.Color(accent), hull: new THREE.Color(hull), time: { value: 0 }, wet: { value: 0 }, dial: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] }, room: { value: [V(-1e4, -1e4, -1e4), V(1e4, 1e4, 1e4)] } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, night, { uAccent: { value: p.accent }, uHull: { value: p.hull }, uT: p.time, uWet: p.wet, uDial: p.dial, uRoom: p.room });
    s.vertexShader = 'attribute vec4 aFin; varying vec4 vFin; varying vec2 vM; varying vec3 vOb;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFin = aFin; vM = uv; vOb = position;').replace('#include <shadowmap_vertex>', TOWARDS);
    if (flex) { Object.assign(s.uniforms, { uFlex: flex.tip, uHinge: flex.hinge }); s.vertexShader = FLEX + s.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n{ objectNormal = hinged(objectNormal); float sl = flexed(position).y * sign(position.z); objectNormal.yz += vec2(objectNormal.z, -objectNormal.y) * vec2(sl); }').replace('#include <begin_vertex>', `#include <begin_vertex>\n${FLEXED}`); }
    s.fragmentShader = /* glsl */ `varying vec4 vFin; varying vec2 vM; varying vec3 vOb; uniform vec3 uAccent, uHull; uniform float uNight, uGlow, uT, uWet; uniform vec4 uDial[3]; uniform vec3 uRoom[2]; float gR, gB; vec3 gE;
      float h1(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y * 3.7); }
      float v1(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
      float line(float x, float w) { float a = fwidth(x); return smoothstep(w + a, w, abs(x)) * smoothstep(0.7, 0.2, a); }
` + s.fragmentShader
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
      { vec3 c = diffuseColor.rgb; int k = int(vFin.z + 0.5); gR = vFin.x; gB = 0.0; gE = vec3(0.0); vec2 fw = fwidth(vM);
        if (k == ${TEAK} || k == ${WOODEN}) { // Planks along u, caulked with black; bleached a little, darker where wet.
          float w = k == ${TEAK} ? 0.062 : 0.14, a = vM.y / w, id = floor(a), n = smoothstep(0.8, 0.25, fwidth(a)), at = vM.x * 0.42 + h1(vec2(id, 3.0)) * 9.0, tone = h1(vec2(id, floor(at)));
          float f = abs(fract(a) - 0.5), seam = max(smoothstep(0.42 - fwidth(a), 0.46, f), k == ${TEAK} ? smoothstep(0.005 + fw.x, 0.002, abs(fract(at) - 0.5 < 0.0 ? fract(at) : 1.0 - fract(at)) / 0.42) : 0.0) * n;
          float grain = v1(vec2(vM.x * 2.4 + tone * 31.0, vM.y * 170.0)) * 0.65 + v1(vec2(vM.x * 9.0, vM.y * 420.0)) * 0.35;
          c *= (0.86 + 0.26 * tone) * mix(1.0, 0.82 + 0.34 * grain, smoothstep(0.02, 0.004, fw.y)); c = mix(c, c * (k == ${TEAK} ? 0.09 : 0.6), seam * 0.92); gR = k == ${TEAK} ? mix(0.62, 0.8, grain) : 0.28; }
        else if (k == ${SEWN}) { // Upholstery: welted panels with a fine weave.
          vec2 q = vM / vec2(0.42, 0.42), d = abs(fract(q) - 0.5); float e = max(d.x, d.y), n = smoothstep(0.35, 0.05, max(fw.x, fw.y) / 0.42), seam = smoothstep(0.484, 0.5, e) * n;
          c *= 1.0 - 0.38 * seam; c *= 1.0 - 0.1 * smoothstep(0.38, 0.49, e) * n; c *= 0.97 + 0.06 * v1(vM * 260.0) * smoothstep(0.004, 0.001, fw.x); }
        else if (k == ${ACCENT}) { c *= uAccent; }
        else if (k == ${HULL}) { // Antifouling, boot stripe, paint; salt dries on the lower topsides.
          float y = vOb.y, af = fwidth(y); vec3 white = vec3(0.86, 0.87, 0.87);
          c *= uHull; float low = smoothstep(0.17 + af, 0.17, y); c = mix(c, white, smoothstep(0.23 + af, 0.23, y)); c = mix(c, uAccent, low); c = mix(c, vec3(0.022, 0.026, 0.032), smoothstep(0.08 + af, 0.08, y)); gR = mix(gR, 0.55, smoothstep(0.08 + af, 0.08, y));
          float salt = smoothstep(1.5, 0.2, y) * v1(vOb.xy * vec2(1.3, 6.0)) * 0.5; gR += 0.1 * salt; }
        else if (k == ${LAMP}) { gE = c * uNight * uGlow; c = mix(vec3(0.75), c, 0.25); }
        else if (k == ${GRIP}) { // Moulded non-slip, or ribbed mats.
          vec2 q = vec2(vM.x + vM.y, vM.x - vM.y) / 0.024, d = abs(fract(q) - 0.5); float n = smoothstep(0.7, 0.2, max(fwidth(q.x), fwidth(q.y))); c *= mix(0.95, 0.82 + 0.2 * smoothstep(0.48, 0.38, max(d.x, d.y)), n); gR = 0.75; }
        else if (k == ${PANE}) { // Tinted glass that cannot be seen through: the rooms behind it are lit here and there.
          vec2 q = vec2(vM.x / 1.35, vM.y); float id = floor(q.x), r = h1(vec2(id, 7.0)); gE = mix(vec3(1.0, 0.62, 0.32), vec3(1.0, 0.78, 0.52), r) * step(0.42, r) * (0.1 + 0.5 * smoothstep(0.1, 0.9, q.y)) * smoothstep(0.5, 0.44, abs(fract(q.x) - 0.5)) * uNight * uGlow * 0.5; }
        else if (k == ${SCREEN}) { // Chart plotter: land, depth lines, a course and a column of figures; vM runs 0..1 over the glass.
          vec2 q = fract(vM), g = q * vec2(1.6, 1.0); float d = length(g - vec2(0.15, 0.35)) + 0.1 * sin(atan(g.y - 0.35, g.x - 0.15) * 5.0 + 1.0) + 0.05 * v1(g * 9.0); vec3 s = mix(vec3(0.02, 0.10, 0.17), vec3(0.03, 0.17, 0.26), smoothstep(0.75, 0.3, d)); s = mix(s, vec3(0.55, 0.45, 0.2), smoothstep(0.31, 0.3, d));
          s += vec3(0.1, 0.25, 0.3) * smoothstep(0.02, 0.0, abs(fract(d * 7.0) - 0.5) / 7.0 - 0.001) * step(0.31, d) * 0.6; s = mix(s, vec3(0.95, 0.2, 0.7), smoothstep(0.008, 0.003, abs((g.x - 0.75) * 0.92 - (g.y - 0.3) * 0.38)) * step(0.3, g.y)); s = mix(s, vec3(1.0), smoothstep(0.03, 0.02, length((g - vec2(0.75, 0.28)) * vec2(1.6, 1.0))));
          if (q.x > 0.76) { s = vec3(0.01, 0.015, 0.02); vec2 t = vec2((q.x - 0.79) / 0.03, q.y * 14.0); float row = floor(t.y); s += vec3(0.35, 0.95, 0.7) * step(0.35, fract(t.x)) * step(0.0, t.x) * step(t.x, 6.0) * step(0.3, fract(t.y)) * step(1.0, mod(row, 3.0)) * step(0.35, h1(vec2(floor(t.x), row + floor(uT * 0.7) * step(6.0, row)))); }
          c = vec3(0.01); gE = s * mix(0.75, 0.3 * uGlow, uNight); gR = 0.14; }
        else if (k == ${GRAPHIC}) { // A runabout's deck: white aft, a slanted dark edge, then the owner's colour.
          float q = vOb.x + 1.5 * (vOb.y - 0.42) + 0.12, a = fwidth(q); c = mix(c, vec3(0.012), smoothstep(-a, a, q)); c = mix(c, uAccent, smoothstep(-a, a, q - 0.075)); }
        else if (k == ${LIVERY} || k == ${SHEET}) { // Riveted sheet: seams between the panels, a row of rivets along each. The body wears the owner's colour below a line that climbs to the tail.
          if (k == ${LIVERY}) { float e = vOb.y - (1.93 + 0.98 * smoothstep(-1.7, -4.4, vOb.x) + 0.7 * smoothstep(1.2, 1.56, vOb.x)), a = fwidth(e) + 1e-4; float own = smoothstep(a, -a, e) * (1.0 - smoothstep(0.022 + a, 0.022, abs(e + 0.075))); c = mix(c, uAccent, own); }
          vec2 q = k == ${LIVERY} ? vec2(vOb.x, vOb.y) : vM.yx, cell = k == ${LIVERY} ? vec2(0.62, 0.44) : vec2(0.61, 0.52), g = abs(fract(q / cell + 0.5) - 0.5) * cell; vec2 w2 = fwidth(q); float n = smoothstep(0.012, 0.004, max(w2.x, w2.y));
          c *= 1.0 - 0.32 * max(smoothstep(0.003 + w2.x, 0.002, g.x), 0.6 * smoothstep(0.003 + w2.y, 0.002, g.y)) * smoothstep(0.03, 0.006, max(w2.x, w2.y));
          if (n > 0.0) { vec2 r1 = vec2(g.x - 0.016, (fract(q.y / 0.034) - 0.5) * 0.034), r2 = vec2((fract(q.x / 0.034) - 0.5) * 0.034, g.y - 0.016); float d = min(length(r1), length(r2)); c *= 1.0 - 0.22 * n * smoothstep(0.0045, 0.003, d); gR += 0.12 * n * smoothstep(0.0045, 0.003, d); }
          gR += 0.05 * v1(q * 3.0); }
        else if (k == ${RIBS}) { // Cooler lying flush in the skin: narrow channels side by side along the flow, joined by a header here and there; the brass is stained by the heat.
          float a = vOb.z * 0.8 + vOb.y * 0.6, q = a / 0.011, n = smoothstep(0.6, 0.15, fwidth(q)), r = abs(fract(q) - 0.5) * 2.0; c *= mix(0.86, 0.66 + 0.44 * smoothstep(0.1, 0.75, r), n); float t = v1(vec2(vOb.x * 2.1, a * 5.0)) * 0.6 + v1(vec2(vOb.x * 0.7, a * 19.0)) * 0.4; c *= mix(vec3(0.86, 0.74, 0.62), vec3(1.1, 1.06, 0.96), t); gR += 0.12 * t; }
        else if (k == ${DOPE}) {} // Old paint, see below.
        else if (k == ${DIAL}) { // Round instruments; vM.x carries the number of the dial, two apart.
          int di = int(floor(vM.x / 2.0)); vec2 p = vec2(vM.x - float(di) * 2.0, vM.y) * 2.0 - 1.0; float r = length(p), a = atan(p.x, p.y), w = fwidth(p.x) * 1.2; vec3 s = vec3(0.012); vec3 white = vec3(0.86, 0.87, 0.82);
          #define NEEDLE(t, len, wd) { vec2 u = vec2(sin(t), cos(t)); float al = dot(p, u), ac = abs(dot(p, vec2(u.y, -u.x))); s = mix(s, white, smoothstep(wd + w, wd - w, ac + max(0.0, al - len * 0.8) * 0.14) * step(-0.16, al) * step(al, len)); }
          if (di == 1) { float cb = cos(uDial[1].x), sb = sin(uDial[1].x); vec2 h = vec2(cb * p.x - sb * p.y, sb * p.x + cb * p.y); h.y += clamp(uDial[1].y, -0.6, 0.6) * 1.5; s = mix(vec3(0.16, 0.08, 0.03), vec3(0.05, 0.2, 0.42), smoothstep(-w, w, h.y)); s = mix(s, white, smoothstep(0.018 + w, 0.018, abs(h.y))); for (int i = 1; i < 4; i++) s = mix(s, white * 0.8, smoothstep(0.012 + w, 0.012, abs(abs(h.y) - 0.2 * float(i))) * step(abs(h.x), i == 2 ? 0.3 : 0.17));
            s = mix(s, vec3(0.9, 0.5, 0.05), max(smoothstep(0.03 + w, 0.03, abs(p.y)) * step(0.18, abs(p.x)) * step(abs(p.x), 0.55), smoothstep(0.045 + w, 0.045, r))); s *= smoothstep(0.86, 0.84, r); }
          else {
            float per = di == 4 ? 12.0 : 10.0, off = di == 4 ? uDial[1].z : 0.0, tk = abs(fract((a - off) / 6.2831853 * per + 0.5) - 0.5) / per * 6.2831853 * r, tf = abs(fract((a - off) / 6.2831853 * per * 5.0 + 0.5) - 0.5) / (per * 5.0) * 6.2831853 * r;
            if (di != 3) s = mix(s, white, max(smoothstep(0.022 + w, 0.022, tk) * step(0.68, r), smoothstep(0.008 + w, 0.008, tf) * step(0.79, r) * 0.7) * step(r, 0.88));
            float A = mod(a + 6.2831853, 6.2831853);
            if (di == 0) { float band = step(0.89, r) * step(r, 0.95); s = mix(s, white, band * step(1.05, A) * step(A, 2.2)); s = mix(s, vec3(0.05, 0.5, 0.12), step(0.82, r) * step(r, 0.89) * step(1.25, A) * step(A, 3.7)); s = mix(s, vec3(0.75, 0.55, 0.03), step(0.82, r) * step(r, 0.89) * step(3.7, A) * step(A, 4.7)); s = mix(s, vec3(0.8, 0.05, 0.03), smoothstep(0.03, 0.02, abs(A - 4.72)) * step(0.7, r) * step(r, 0.95)); NEEDLE(uDial[0].x, 0.72, 0.03) }
            else if (di == 2) { NEEDLE(uDial[2].y, 0.42, 0.05) NEEDLE(uDial[0].y, 0.74, 0.03) }
            else if (di == 3) { float cb = cos(uDial[1].w), sb = sin(uDial[1].w); vec2 h = vec2(cb * p.x - sb * p.y, sb * p.x + cb * p.y); s = mix(s, white, max(smoothstep(0.035 + w, 0.035, abs(h.y)) * step(abs(h.x), 0.6), smoothstep(0.09 + w, 0.09, length(h)))); vec2 bl = p - vec2(clamp(uDial[2].z, -1.0, 1.0) * 0.28, -0.52 + 0.06 * abs(uDial[2].z)); s = mix(s, vec3(0.32), smoothstep(0.11 + w, 0.11, abs(p.y + 0.51)) * step(abs(p.x), 0.44)); s = mix(s, vec3(0.01), smoothstep(0.09 + w, 0.09, length(bl))); }
            else if (di == 4) { s = mix(s, vec3(0.9, 0.5, 0.05), max(smoothstep(0.03 + w, 0.03, abs(p.x)) * step(-0.45, p.y) * step(p.y, 0.55), smoothstep(0.03 + w, 0.03, abs(p.y - 0.1)) * step(abs(p.x), 0.38))); }
            else if (di == 5) { NEEDLE(uDial[0].z, 0.74, 0.03) }
            else if (di == 6) { s = mix(s, vec3(0.05, 0.5, 0.12), step(0.82, r) * step(r, 0.89) * step(2.6, A) * step(A, 4.1)); s = mix(s, vec3(0.8, 0.05, 0.03), smoothstep(0.03, 0.02, abs(A - 4.75)) * step(0.7, r) * step(r, 0.95)); NEEDLE(uDial[0].w, 0.72, 0.035) }
            else { NEEDLE(uDial[2].x, 0.72, 0.035) } }
          c = s * 1.0 * step(r, 1.0) + vec3(0.02) * step(1.0, r); gE = s * uGlow * (0.05 * (1.0 - uNight) + 0.32 * uNight) * step(r, 0.98); gR = 0.2; }
        else if (vFin.z > 0.5) { vec2 p = vec2(vM.x * 8.0, vM.y); float w = smoothstep(1.1, 0.35, fwidth(p.y)); vec2 q = vec2(p.x + p.y, p.x - p.y), f = fract(q) - 0.5; float tr = floor(vFin.z - 0.5); vec3 tc = tr < 0.5 ? c : tr < 1.5 ? vec3(0.02, 0.06, 0.26) : tr < 2.5 ? vec3(0.42, 0.02, 0.03) : tr < 3.5 ? vec3(0.02, 0.24, 0.08) : vec3(0.02);
          c = mix(c, tc, step(0.72, fract(q.x * 0.25)) * mix(0.28, 1.0, w)); c *= 1.0 - w * 0.6 * smoothstep(0.35, 0.95, abs(f.x) * abs(f.y) * 4.0); }
        // Wet: darker where it soaks in, shinier everywhere.
        float soak = smoothstep(0.35, 0.7, gR) * (1.0 - vFin.y); c *= 1.0 - 0.38 * uWet * soak * step(0.55, vFin.w); gR *= 1.0 - 0.55 * uWet * step(0.55, vFin.w);
        diffuseColor.rgb = c; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gR, 0.04, 1.0);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFin.y;')
      .replace('#include <aomap_fragment>', /* glsl */ `{ float ao = clamp(vFin.w, 0.0, 1.0); reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= clamp(ao * 1.35 - 0.12 + 0.2 * ao * ao, 0.0, 1.0); reflectedLight.directDiffuse *= mix(1.0, ao, 0.25);
        // Brushed and weathered paint keeps a sheen at a flat angle, but does not turn into a mirror of the sky.
        if (int(vFin.z + 0.5) == ${DOPE}) reflectedLight.indirectSpecular *= mix(1.0, 0.2, smoothstep(0.75, 0.2, abs(dot(normal, normalize(vViewPosition)))));
        // Lit from within: what stands under a roof catches the lamps there.
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1.0, 0.68, 0.4) * uNight * uGlow * 0.55 * smoothstep(0.62, 0.3, ao) * step(3.0, dot(step(uRoom[0], vOb) * step(vOb, uRoom[1]), vec3(1.0))); }`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gE;');
  };
  m.customProgramCacheKey = () => (flex ? 'motorflex' : 'motor'); return p;
}

let pane: THREE.MeshStandardMaterial | null = null;
/** Tinted glass: the reflection stays as bright as it is while what lies behind shows through darker. */
export function glassMaterial(): THREE.MeshStandardMaterial {
  if (pane) return pane; const m = pane = new THREE.MeshStandardMaterial({ color: 0x0b1013, roughness: 0.045, metalness: 0, transparent: true, opacity: 0.56, side: THREE.DoubleSide, depthWrite: false });
  m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `{ vec3 sp = reflectedLight.directSpecular + reflectedLight.indirectSpecular; float a = clamp(opacity + max(sp.r, max(sp.g, sp.b)), opacity, 1.0); gl_FragColor = vec4((totalDiffuse * opacity + sp) / a, a); }`); };
  m.customProgramCacheKey = () => 'pane'; return m;
}

const _c = new THREE.Color();
/** Collects parts into one mesh. */
export class Kit {
  private readonly pos: number[] = []; private readonly nor: number[] = []; private readonly col: number[] = []; private readonly fn: number[] = []; private readonly uv: number[] = []; private readonly idx: number[] = [];
  get tris() { return this.idx.length / 3; }
  /** Both hands of a thing: `f` is called for port (-1) and starboard (1). */
  both(f: (g: number) => void) { f(-1); f(1); return this; }
  put(g: THREE.BufferGeometry, f: Fin, m?: THREE.Matrix4) {
    if (m) g.applyMatrix4(m); const p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv, b = this.pos.length / 3, flat = f.k && !g.userData.metric; _c.setHex(f.c);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i); this.pos.push(x, y, z); this.nor.push(nx, ny, nz); this.col.push(_c.r, _c.g, _c.b); this.fn.push(f.r, f.m, f.k ?? 0, f.a ?? 1);
      // Without coordinates of its own a part is measured along its largest face.
      if (flat || !t) { const X = Math.abs(nx), Y = Math.abs(ny), Z = Math.abs(nz); if (Y >= X && Y >= Z) this.uv.push(x, z); else if (Z >= X) this.uv.push(x, y); else this.uv.push(z, y); } else this.uv.push(t.getX(i), t.getY(i));
    }
    const flip = !!m && m.determinant() < 0, I = g.index, c = I ? I.count : p.count; for (let i = 0; i < c; i += 3) { const q = I ? [I.getX(i), I.getX(i + 1), I.getX(i + 2)] : [i, i + 1, i + 2]; if (flip) this.idx.push(b + q[0], b + q[2], b + q[1]); else this.idx.push(b + q[0], b + q[1], b + q[2]); }
    g.dispose(); return this;
  }
  /** Fittings and rope made with Hardware. */
  take(h: Hardware) {
    const g = h.build(), f = g.attributes.aFin, b = this.pos.length / 3; for (const [n, a] of [['position', this.pos], ['normal', this.nor], ['color', this.col], ['uv', this.uv]] as const) for (const q of g.attributes[n].array) a.push(q);
    for (let i = 0; i < f.count; i++) this.fn.push(f.getX(i), f.getY(i), f.getZ(i), 1); for (const q of g.index!.array) this.idx.push(b + q); g.dispose(); return this;
  }
  box(w: number, h: number, d: number, f: Fin, m: THREE.Matrix4) { return this.put(new THREE.BoxGeometry(w, h, d), f, m); }
  /** Box with soft edges. */
  soft(w: number, h: number, d: number, r: number, f: Fin, m: THREE.Matrix4) { return this.put(new RoundedBoxGeometry(w, h, d, quality.high ? 3 : 1, Math.min(r, w / 2.02, h / 2.02, d / 2.02)), f, m); }
  rod(a: THREE.Vector3, b: THREE.Vector3, r: number, f: Fin, r2 = r, seg = quality.high ? 9 : 5) { const d = b.clone().sub(a), L = d.length() || 1e-4; return this.put(new THREE.CylinderGeometry(r2, r, L, seg, 1).translate(0, L / 2, 0), f, new THREE.Matrix4().compose(a, new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.divideScalar(L)), V(1, 1, 1))); }
  /** Bent pipe through these points. */
  pipe(p: THREE.Vector3[], r: number, f: Fin, per = quality.high ? 5 : 3, seg = quality.high ? 8 : 5) { return this.put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p, false, 'centripetal'), (p.length - 1) * per, r, seg), f); }
  cyl(r0: number, r1: number, h: number, f: Fin, m: THREE.Matrix4, seg = quality.high ? 20 : 12) { return this.put(new THREE.CylinderGeometry(r1, r0, h, seg), f, m); }
  ball(r: number, f: Fin, m: THREE.Matrix4, half = false) { return this.put(new THREE.SphereGeometry(r, quality.high ? 20 : 12, quality.high ? 12 : 8, 0, Math.PI * 2, 0, half ? Math.PI / 2 : Math.PI), f, m); }

  /** `cell` is the size of the boxes in which the bake looks for whatever takes the light away; `still` parts were given their light already. */
  build(cell = 0, rays = quality.high ? 26 : 16, others: Kit[] = []) {
    this.weld(); if (cell) this.shade(cell, rays, others); const g = new THREE.BufferGeometry();
    for (const [n, a, k] of [['position', this.pos, 3], ['normal', this.nor, 3], ['color', this.col, 3], ['aFin', this.fn, 4], ['uv', this.uv, 2]] as const) g.setAttribute(n, new THREE.Float32BufferAttribute(a, k)); g.setIndex(this.idx); g.computeBoundingSphere(); return g;
  }
  /** Corners that agree in everything become one: a creased surface arrives with three of its own for every triangle. */
  private weld() {
    const n = this.pos.length / 3, K = 14, Q = new Int32Array(n * K), src: [number[], number, number][] = [[this.pos, 3, 4000], [this.nor, 3, 50], [this.uv, 2, 1000], [this.col, 3, 400], [this.fn, 3, 100]]; let size = 4; while (size < n * 2) size *= 2; const T = new Int32Array(size).fill(-1), to = new Int32Array(n); let m = 0;
    for (let i = 0; i < n; i++) {
      let o = i * K, h = 0; for (const [a, w, k] of src) for (let j = 0; j < w; j++) { const v = Math.round(a[i * w + (w === 3 && a === this.fn ? i : 0) + j] * k); Q[o++] = v; h = Math.imul(h ^ v, 0x5bd1e995); h ^= h >>> 13; }
      let q = h & (size - 1); for (;; q = (q + 1) & (size - 1)) { const e = T[q]; if (e < 0) { T[q] = i; to[i] = m; for (const [a, w] of [[this.pos, 3], [this.nor, 3], [this.uv, 2], [this.col, 3], [this.fn, 4]] as const) for (let j = 0; j < w; j++) a[m * w + j] = a[i * w + j]; m++; break; } let same = true; for (let j = 0; j < K && same; j++) same = Q[e * K + j] === Q[i * K + j]; if (same) { to[i] = to[e]; break; } }
    }
    for (const [a, w] of [[this.pos, 3], [this.nor, 3], [this.uv, 2], [this.col, 3], [this.fn, 4]] as const) a.length = m * w; for (let i = 0; i < this.idx.length; i++) this.idx[i] = to[this.idx[i]];
  }
  /** How much of the sky every corner sees, found by walking through a coarse grid of what is there. */
  private shade(cell: number, rays: number, others: Kit[]) {
    const P = this.pos, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], all = [this, ...others]; for (const K of all) for (let i = 0; i < K.pos.length; i++) { const a = i % 3; lo[a] = Math.min(lo[a], K.pos[i]); hi[a] = Math.max(hi[a], K.pos[i]); }
    const n = lo.map((l, a) => Math.ceil((hi[a] - l) / cell) + 3), at = (x: number, y: number, z: number) => { const i = Math.floor((x - lo[0]) / cell) + 1, j = Math.floor((y - lo[1]) / cell) + 1, k = Math.floor((z - lo[2]) / cell) + 1; return i < 0 || j < 0 || k < 0 || i >= n[0] || j >= n[1] || k >= n[2] ? -1 : (i * n[1] + j) * n[2] + k; }, G = new Float32Array(n[0] * n[1] * n[2]), full = cell * cell * 0.85;
    for (const { pos: Q, idx: I } of all) for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, ux = Q[b] - Q[a], uy = Q[b + 1] - Q[a + 1], uz = Q[b + 2] - Q[a + 2], vx = Q[c] - Q[a], vy = Q[c + 1] - Q[a + 1], vz = Q[c + 2] - Q[a + 2], A = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx), m = Math.min(4000, Math.ceil(A / (full * 0.3)));
      for (let q = 0; q < m; q++) { let u = m === 1 ? 0.33 : (q * 0.7548776662) % 1, v = m === 1 ? 0.33 : (q * 0.5698402910) % 1; if (u + v > 1) { u = 1 - u; v = 1 - v; } const g = at(Q[a] + ux * u + vx * v, Q[a + 1] + uy * u + vy * v, Q[a + 2] + uz * u + vz * v); if (g >= 0) G[g] += A / m; }
    }
    for (let i = 0; i < G.length; i++) G[i] = Math.min(1, G[i] / full);
    // Close by, between the boxes: a step from one to the next would show as a pattern.
    const [, n1, n2] = n, soft = (x: number, y: number, z: number) => { const a = (x - lo[0]) / cell + 0.5, b = (y - lo[1]) / cell + 0.5, c = (z - lo[2]) / cell + 0.5, i = Math.floor(a), j = Math.floor(b), k = Math.floor(c); if (i < 0 || j < 0 || k < 0 || i > n[0] - 2 || j > n1 - 2 || k > n2 - 2) return 0; const u = a - i, v = b - j, w = c - k, o = (i * n1 + j) * n2 + k, q = n1 * n2; return lerp(lerp(lerp(G[o], G[o + 1], w), lerp(G[o + n2], G[o + n2 + 1], w), v), lerp(lerp(G[o + q], G[o + q + 1], w), lerp(G[o + q + n2], G[o + q + n2 + 1], w), v), u); };
    const D: number[][] = []; for (let i = 0; i < rays; i++) { const y = 1 - (2 * i + 1) / rays, r = Math.sqrt(1 - y * y), a = i * 2.39996; D.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
    const reach = [0.5, 1.3, 2.4, 4, 6, 9, 13].map((q) => q * cell);
    for (let i = 0; i < P.length; i += 3) {
      if (this.fn[(i / 3) * 4 + 2] === LAMP) continue; const nx = this.nor[i], ny = this.nor[i + 1], nz = this.nor[i + 2], off = cell * 1.05; let fr = 0, bk = 0, wf = 0, wb = 0;
      for (let r = 0; r < rays; r++) {
        const d = D[r], c = d[0] * nx + d[1] * ny + d[2] * nz, s = c >= 0 ? off : -off, x = P[i] + nx * s, y = P[i + 1] + ny * s, z = P[i + 2] + nz * s; let T = 1;
        for (let e = 0; e < 7; e++) { const q = reach[e], X = x + d[0] * q, Y = y + d[1] * q, Z = z + d[2] * q; if (e < 3) T *= 1 - soft(X, Y, Z); else { const g = at(X, Y, Z); if (g < 0) break; T *= 1 - G[g]; } if (T < 0.02) break; }
        // The sky gives more than the sea does.
        const w = Math.abs(c) * (0.75 + 0.35 * d[1]); if (c > 0) { fr += w * T; wf += w; } else { bk += w * T; wb += w; }
      }
      this.fn[(i / 3) * 4 + 3] *= clamp(0.1 + 1.0 * Math.max(wf ? fr / wf : 0, wb ? (bk / wb) * 0.9 : 0), 0, 1);
    }
  }
}

/** Skin between rows of points. `uv` counts metres along both ways unless `scale` says otherwise. */
export function skin(rows: P3[][], crease = 0.5, metric = true): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], m = rows[0].length, mid = m >> 1, down: number[] = [0]; for (let i = 1; i < rows.length; i++) down.push(down[i - 1] + dist(rows[i][mid], rows[i - 1][mid]));
  rows.forEach((r, i) => { const a = [0]; for (let j = 1; j < m; j++) a.push(a[j - 1] + dist(r[j], r[j - 1])); r.forEach((p, j) => { pos.push(...p); uv.push(down[i], a[j] - a[mid]); }); });
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < m - 1; j++) { const a = i * m + j, b = a + m; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.userData.metric = metric;
  if (crease <= 0) { g.computeVertexNormals(); return g; } const c = toCreasedNormals(g, crease); c.userData.metric = metric; return c;
}
const dist = (a: P3, b: P3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** Patch over a function of two shares. */
export const patch = (f: (u: number, v: number) => P3, nu: number, nv: number, crease = 0.5) => skin(Array.from({ length: nu + 1 }, (_, i) => Array.from({ length: nv + 1 }, (_q, j) => f(i / nu, j / nv))), crease);
/** Side view with rounded edges, standing between z = -half and half. */
export function slab(p: [number, number][], half: number, r = 0.02, crease = 0.6): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(p.map(([x, y]) => new THREE.Vector2(x, y))), { depth: 2 * (half - r), bevelEnabled: r > 0, bevelSize: r, bevelThickness: r, bevelOffset: -r, bevelSegments: quality.high ? 3 : 1, curveSegments: 4 }); return toCreasedNormals(g.translate(0, 0, r - half), crease);
}
/** Plan view (x, z) with rounded edges, standing between two heights. */
export function plate(p: [number, number][], y0: number, y1: number, r = 0.02, crease = 0.6): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, z))), { depth: y1 - y0 - 2 * r, bevelEnabled: r > 0, bevelSize: r, bevelThickness: r, bevelOffset: -r, bevelSegments: quality.high ? 3 : 1, curveSegments: 4 }); return toCreasedNormals(g.translate(0, 0, r).rotateX(Math.PI / 2).translate(0, y1, 0), crease);
}
/** Rectangle in plan with rounded corners. */
export function rounded(x0: number, x1: number, z0: number, z1: number, r: number, n = quality.high ? 6 : 3): [number, number][] {
  const o: [number, number][] = []; for (const [cx, cz, a] of [[x1 - r, z1 - r, 0], [x0 + r, z1 - r, 1], [x0 + r, z0 + r, 2], [x1 - r, z0 + r, 3]] as const) for (let i = 0; i <= n; i++) { const q = ((a + i / n) * Math.PI) / 2; o.push([cx + Math.cos(q) * r, cz + Math.sin(q) * r]); } return o;
}
export const mix3 = (a: P3, b: P3, t: number): P3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
