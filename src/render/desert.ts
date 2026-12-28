import { look, type Look } from './realm.ts';

export const desert: Look = {
  ground: look([['face', [0.95, 0.74, 0.55], 15], ['strata', [1.0, 0.78, 0.58], 34], ['sand', [1.25, 1.1, 0.86], 3.4], ['dry', [1.1, 0.95, 0.75], 5], ['stones', [1.0, 0.85, 0.68], 6], ['canopy', [0.5, 0.56, 0.42], 90]]),
  cover: `
    rock(c, T, rough, hgt); float k = smoothstep(1.0, 0.65, sl + 0.2 * pc); if (k > 0.0) cover(2.0, k, 0.4, c, T, rough);
    float beach = smoothstep(2.6, 1.6, y + 0.4 * pc) * smoothstep(0.4, 0.2, sl); if (beach > 0.0) cover(2.0, beach, 0.5, c, T, rough);
    soft = max(k, beach);`,
  far: [0x9a7a5a, 0xc9a877, 0xc9a877, 0xc9a877, 9e3, 9e3], water: { fade: [0.36, 0.056, 0.036], deep: [0.0016, 0.0155, 0.043], shoal: [0.008, 0.1, 0.13], bed: [0.74, 0.68, 0.54], weed: [0.17, 0.125, 0.06], glow: [0.003, 0.05, 0.062], depth: 45, surf: [0.7, 0.9] },
  air: [1.1, 0.4], plants: null, woods: null, grass: [3, '1.0, 0.95, 0.85', '0.85, 0.8, 0.7'], roof: 0xc9b48c, wall: 0xd9c49a, boulders: 0.6,
  pods: [], whales: [], birds: [['yellowleg', 6, 'roam'], ['yellowleg', 4, 'port'], ['tern', 3, 'dive']], soarer: 'eagle', bands: [3, 6, 10, 20, 50], warm: true,
};
