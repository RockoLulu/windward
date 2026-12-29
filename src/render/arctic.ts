import { COLD_HEAD, ColdScene } from './cold.ts';
import { arcticSettle, arcticWild } from './coldHouses.ts';
import { HUMP, MINKE } from './whales.ts';
import { look, type Look } from './realm.ts';

export const arctic: Look = {
  ground: look([['face', [0.5, 0.46, 0.44], 15], ['strata', [0.5, 0.45, 0.42], 34], ['sand', [0.42, 0.44, 0.5], 3.4], ['moss', [1.25, 0.92, 0.6], 19], ['stones', [0.62, 0.62, 0.66], 6], ['canopy', [0.4, 0.45, 0.35], 90], ['snow', [1.0, 1.01, 1.04], 30]]),
  head: COLD_HEAD,
  cover: `
    float gl = smoothstep(0.52, 0.8, wet); wet = min(wet, 0.45) * 2.2 * (1.0 - gl); float beach = smoothstep(2.4, 1.5, y + 0.4 * pc) * smoothstep(0.4, 0.2, sl) * (1.0 - gl);
    float snow = smoothstep(150.0, 330.0, y + 90.0 * pa + 60.0 * pb + 40.0 * pc + 160.0 * wet - 60.0 * G.z) * smoothstep(1.15, 0.7, sl + 0.2 * pc) * (1.0 - gl), drift = smoothstep(0.45, 0.8, wet + 0.3 * pc) * smoothstep(20.0, 60.0, y) * smoothstep(1.0, 0.6, sl) * (1.0 - gl); snow = max(snow, drift);
    float turf = smoothstep(0.6, 0.38, sl + 0.15 * pc) * smoothstep(210.0, 90.0, y + 60.0 * pb) * smoothstep(1.4, 2.4, y) * (1.0 - gl), scree = smoothstep(0.95, 0.7, sl + 0.15 * pd) * (1.0 - turf) * (1.0 - gl);
    if (gl < 1.0 && turf < 1.0) { rock(c, T, rough, hgt); float st = texture(uPatch, vec2((abs(G.x) > abs(G.z) ? vWp.z : vWp.x) / 150.0, y / 2300.0)).r, bed = texture(uPatch, vec2(0.21 + (vWp.x + vWp.z) / 9000.0, (y + 9.0 * pb) / 260.0)).r; c *= mix(0.66, 1.12, smoothstep(0.3, 0.68, st)) * mix(vec3(0.74, 0.72, 0.74), vec3(1.12, 1.0, 0.88), smoothstep(0.4, 0.6, bed)); }
    if (scree > 0.0 && gl < 1.0) { vec3 c2, T2; float r2; flat2(4.0, far, c2, T2, r2); c2 = mix(c2, vec3(dot(c2, vec3(0.33))), 0.5) * mix(vec3(0.78, 0.74, 0.72), vec3(1.0, 0.93, 0.85), smoothstep(-0.3, 0.4, pd)); c = mix(c, c2, 0.7 * scree); T = mix(T, T2 * 0.8, 0.7 * scree); rough = mix(rough, 0.95, scree); }
    if (turf > 0.0) {
      // Tundra: moss and low heather, rust and ochre, worn through to gravel where frost lifts the ground.
      vec3 c2, T2, c3, T3; float r2; flat2(3.0, far, c2, T2, r2); flat2(4.0, far, c3, T3, r2); c2 *= mix(vec3(0.82, 0.88, 0.72), mix(vec3(1.25, 0.72, 0.5), vec3(1.2, 1.05, 0.62), smoothstep(-0.2, 0.3, pd)), smoothstep(-0.25, 0.35, pb + 0.5 * pc)); c3 = mix(c3, vec3(dot(c3, vec3(0.33))), 0.45) * vec3(0.96, 0.92, 0.86);
      vec2 fp = vWp.xz / 6.3 + 1.5 * vec2(pc, pd), fi = floor(fp); float a9 = 9.0, b9 = 9.0; float nearf = smoothstep(260.0, 90.0, dd); if (nearf > 0.0) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 o = vec2(i, j), h = fract(sin(vec2(dot(fi + o, vec2(127.1, 311.7)), dot(fi + o, vec2(269.5, 183.3)))) * 43758.5); float d = length(o + h * 0.8 - fract(fp)); if (d < a9) { b9 = a9; a9 = d; } else b9 = min(b9, d); }
      float net = smoothstep(0.16, 0.04, b9 - a9) * nearf * smoothstep(-0.2, 0.3, pd + 0.3 * pa), bare = max(smoothstep(0.08, 0.5, pd + 0.55 * pc - 0.25 * pb), net * 0.7); c2 = mix(c2, c3, bare); T2 = mix(T2, T3 * 0.7, bare); float bog = smoothstep(0.75, 1.0, wet + 0.2 * pc) * smoothstep(0.12, 0.05, sl); c2 *= mix(vec3(1.0), vec3(0.62, 0.72, 0.5), bog);
      c = mix(c, c2, turf); T = mix(T, T2, turf); rough = mix(rough, r2, turf); }
    snowOn(smoothstep(0.35, 0.6, snow + 0.2 * (0.5 - hgt)), far, pc, c, T, rough); if (beach > 0.0) cover(2.0, beach, 0.5, c, T, rough);
    if (gl > 0.0) { glacier(gl, smoothstep(230.0, 60.0, y + 60.0 * pb), y, pa, pb, pc, sl, far, c, T, rough);
      // Rock that fell on the ice where two streams met is carried down in dark bands.
      vec2 p = vWp.xz + 40.0 * vec2(pb, pc), a = vec2(5230.0, -1590.0), d = vec2(-1150.0, 250.0); float k = clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0), m1 = length(p - a - d * k); p -= vec2(120.0, -260.0); k = clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0); m1 = min(m1, length(p - a - d * k) + 6.0); float mo = smoothstep(26.0, 6.0, m1 + 14.0 * pc) * 0.75; c = mix(c, vec3(0.2, 0.185, 0.175) * (0.7 + 0.6 * texture(uPatch, vWp.xz / 11.0).r), mo * gl); }
    soft = max(max(turf, beach), max(gl, snow));`,
  far: [0x4a4440, 0x57503c, 0x57503c, 0xdfe4ea, 9e3, 230], water: { fade: [0.62, 0.21, 0.2], deep: [0.0024, 0.0125, 0.0165], shoal: [0.007, 0.04, 0.042], bed: [0.2, 0.19, 0.16], weed: [0.06, 0.055, 0.025], glow: [0.004, 0.034, 0.036], depth: 70, surf: [0.5, 0.8] },
  air: [1.7, 1.0], stars: 0.7, aurora: [1, 0], settle: arcticSettle, wild: arcticWild, scene: (s) => new ColdScene(s), plants: null, woods: null, grass: [4, '0.72, 0.75, 0.78', '0.6, 0.62, 0.62', '0.84, 0.84, 0.8'], roof: 0x4d5458, wall: 0x8a2f22, boulders: 1.6,
  pods: [['whitebeak', 4, 7, true]], seals: true, whales: [{ ...HUMP, odds: 0.6 }, { ...MINKE, odds: 0.4 }], birds: [['fulmar', 6, 'skim'], ['herring', 5, 'roam'], ['herring', 3, 'port'], ['tern', 4, 'dive'], ['puffin', 9, 'line'], ['puffin', 6, 'raft'], ['skua', 2, 'roam'], ['drake', 3, 'raft']], soarer: 'skua', hats: 'wool', bands: [5, 10, 20, 50, 100],
};
