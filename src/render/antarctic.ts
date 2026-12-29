import { COLD_HEAD, ColdScene } from './cold.ts';
import { antarcticSettle, antarcticWild } from './coldHouses.ts';
import { HUMP, MINKE } from './whales.ts';
import { look, type Look } from './realm.ts';

export const antarctic: Look = {
  ground: look([['face', [0.36, 0.34, 0.35], 15], ['strata', [0.36, 0.33, 0.33], 34], ['sand', [0.17, 0.185, 0.225], 3.4], ['snow', [1.0, 1.01, 1.03], 24], ['stones', [0.34, 0.33, 0.35], 6], ['canopy', [0.4, 0.45, 0.35], 90], ['snow', [1.0, 1.01, 1.04], 30]]),
  head: COLD_HEAD,
  cover: `
    float gl = smoothstep(0.52, 0.8, wet); wet = min(wet, 0.45) * 2.2 * (1.0 - gl); float ash = smoothstep(-1650.0, -1800.0, vWp.x) * smoothstep(-150.0, -300.0, vWp.z), edge = mix(5.0, 26.0, ash);
    float beach = smoothstep(4.6, 3.4, y + 0.8 * pc) * smoothstep(0.42, 0.25, sl) * (1.0 - gl), bare = smoothstep(edge * 1.35, edge * 0.7, y + (3.0 + 9.0 * ash) * pc + 0.35 * edge * pb) * (1.0 - gl);
    float snow = (1.0 - bare) * smoothstep(1.0, 0.68, sl + 0.22 * pc) * (1.0 - gl);
    if (gl < 1.0 && snow < 1.0) { rock(c, T, rough, hgt); float bed = texture(uPatch, vec2(0.61 + (vWp.x - vWp.z) / 8000.0, (y + 6.0 * pb) / 210.0)).r; c *= mix(vec3(0.82, 0.8, 0.84), vec3(1.18, 0.98, 0.86), smoothstep(0.42, 0.6, bed)) * mix(vec3(1.0), vec3(1.12, 0.94, 0.86), ash * smoothstep(0.0, 0.4, pd));
      // Cinders and gravel lie wherever it is not steep.
      float k = smoothstep(0.72, 0.5, sl + 0.12 * pc) * bare; if (k > 0.0) { vec3 c2, T2; float r2; flat2(4.0, far, c2, T2, r2); c2 = mix(c2, vec3(dot(c2, vec3(0.33))), 0.6) * mix(vec3(0.8, 0.8, 0.84), vec3(1.15, 0.85, 0.72), smoothstep(0.1, 0.5, pd + 0.3 * pc) * ash); c = mix(c, c2, k); T = mix(T, T2 * 0.8, k); rough = mix(rough, 0.95, k); }
      snowOn(bare * smoothstep(0.35, 0.55, pb * 0.5 + pc + 0.12 * y / edge) * smoothstep(0.7, 0.4, sl) * (1.0 - beach), far, pc, c, T, rough); }
    snowOn(smoothstep(0.35, 0.6, snow + 0.2 * (0.5 - hgt)), far, pc, c, T, rough); if (beach > 0.0) cover(2.0, beach, 0.5, c, T, rough);
    if (gl > 0.0) glacier(gl, 0.25 * smoothstep(140.0, 40.0, y) * smoothstep(1500.0, 2200.0, vWp.x), y, pa, pb, pc, sl, far, c, T, rough);
    soft = max(max(snow, beach), max(gl, bare * 0.7));`,
  far: [0x343233, 0xdfe4ea, 0xdfe4ea, 0xdfe4ea, 9e3, 9e3], water: { fade: [0.55, 0.16, 0.15], deep: [0.0018, 0.0105, 0.0175], shoal: [0.006, 0.042, 0.05], bed: [0.12, 0.12, 0.12], weed: [0.05, 0.05, 0.03], glow: [0.004, 0.036, 0.044], depth: 90, surf: [0.5, 0.8] },
  air: [1.8, 0.9], stars: 1, aurora: [0.85, 1], settle: antarcticSettle, wild: antarcticWild, scene: (s) => new ColdScene(s), plants: null, woods: null, grass: [6, '0.7, 0.82, 0.9', '1.0, 1.0, 1.0', '0.72, 0.16, 0.04'], roof: 0xb23a22, wall: 0xc8502a, boulders: 1.2,
  pods: [], whales: [{ ...HUMP, odds: 0.6 }, { ...MINKE, odds: 0.2 }, { kind: 'orca', odds: 0.2, depth: 14, v: 3, hole: 0.1, blow: [1.6, 0.5, 0], fluke: false, breach: 0, breaths: [0, 0], gap: 0 }], birds: [['petrel', 7, 'roam'], ['albatross', 4, 'skim'], ['skua', 3, 'port'], ['petrel', 5, 'line'], ['tern', 3, 'dive']], soarer: 'skua', hats: 'wool', bands: [5, 10, 20, 50, 100],
};
