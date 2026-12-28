import { look, type Look } from './realm.ts';

export const arctic: Look = {
  ground: look([['face', [0.6, 0.56, 0.52], 15], ['strata', [0.58, 0.54, 0.5], 34], ['sand', [0.5, 0.48, 0.47], 3.4], ['moss', [1.05, 0.9, 0.62], 19], ['stones', [0.75, 0.72, 0.68], 6], ['canopy', [0.4, 0.45, 0.35], 90], ['snow', [1.02, 1.03, 1.06], 30]]),
  cover: `
    rock(c, T, rough, hgt); float k = smoothstep(0.95, 0.6, sl + 0.2 * pc) * smoothstep(11.0, 17.0, y + 6.0 * pa); if (k > 0.0) cover(6.0, k, 0.4, c, T, rough);
    float beach = smoothstep(2.6, 1.6, y + 0.4 * pc) * smoothstep(0.4, 0.2, sl); if (beach > 0.0) cover(2.0, beach, 0.5, c, T, rough);
    soft = max(k, beach);`,
  far: [0x4f4a45, 0x5b5540, 0x5b5540, 0xdfe4ea, 9e3, 60], water: { fade: [0.6, 0.2, 0.2], deep: [0.0022, 0.0125, 0.0165], shoal: [0.006, 0.04, 0.042], bed: [0.2, 0.19, 0.16], weed: [0.06, 0.055, 0.025], glow: [0.004, 0.034, 0.036], depth: 70, surf: [0.5, 0.8] },
  air: [1.7, 1.0], plants: null, woods: null, grass: [4, '1.0, 1.0, 1.0', '0.8, 0.78, 0.7'], roof: 0x4d5458, wall: 0x8a2f22, boulders: 1.6,
  pods: [], whales: [], birds: [['herring', 6, 'roam'], ['herring', 4, 'port'], ['puffin', 6, 'line']], soarer: 'eagle', bands: [5, 10, 20, 50, 100],
};
