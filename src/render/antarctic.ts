import { look, type Look } from './realm.ts';

export const antarctic: Look = {
  ground: look([['face', [0.42, 0.4, 0.4], 15], ['strata', [0.42, 0.4, 0.39], 34], ['sand', [0.28, 0.28, 0.3], 3.4], ['snow', [1.0, 1.01, 1.03], 24], ['stones', [0.5, 0.48, 0.46], 6], ['canopy', [0.4, 0.45, 0.35], 90], ['snow', [1.02, 1.03, 1.06], 30]]),
  cover: `
    rock(c, T, rough, hgt); float k = smoothstep(1.0, 0.65, sl + 0.2 * pc); if (k > 0.0) cover(6.0, k, 0.4, c, T, rough);
    float beach = smoothstep(2.6, 1.6, y + 0.4 * pc) * smoothstep(0.4, 0.2, sl); if (beach > 0.0) cover(2.0, beach, 0.5, c, T, rough);
    soft = max(k, beach);`,
  far: [0x3c3a3a, 0xdfe4ea, 0xdfe4ea, 0xdfe4ea, 9e3, 9e3], water: { fade: [0.6, 0.2, 0.2], deep: [0.0022, 0.0125, 0.0165], shoal: [0.006, 0.04, 0.042], bed: [0.2, 0.19, 0.16], weed: [0.06, 0.055, 0.025], glow: [0.004, 0.034, 0.036], depth: 90, surf: [0.5, 0.8] },
  air: [1.8, 0.9], plants: null, woods: null, grass: [6, '0.96, 0.98, 1.0', '1.0, 1.0, 1.0'], roof: 0xb23a22, wall: 0xc8502a, boulders: 1.2,
  pods: [], whales: [], birds: [['herring', 5, 'roam'], ['shearwater', 6, 'skim']], soarer: 'eagle', bands: [5, 10, 20, 50, 100],
};
