import { DOTS_GLSL, DRIFT, DUNES_GLSL } from '../sim/dunes.ts';
import { OASIS, SALT } from '../sim/desertLand.ts';
import { making, salt } from '../sim/desertLand.ts';
import { hash2, smooth, vnoise } from '../sim/math.ts';
import { terrainHeight } from '../sim/world.ts';
import { settle, wild } from './desertHouses.ts';
import { look, type Look } from './realm.ts';
import { DesertScene } from './desertScene.ts';
import type { Recipe } from './woods.ts';

/** Beds of rock: colours of the country by height, from two rows of noise. */
const BEDS = `vec3 pal = mix(vec3(0.56, 0.25, 0.14), vec3(0.72, 0.4, 0.22), smoothstep(0.34, 0.5, b1)); pal = mix(pal, vec3(0.74, 0.47, 0.27), smoothstep(0.55, 0.63, b1)); pal = mix(pal, vec3(0.4, 0.18, 0.13), smoothstep(0.38, 0.34, b2) * 0.7); pal *= 0.86 + 0.3 * b2;`;
const v2 = (a: readonly number[]) => `vec2(${a.map((v) => v.toFixed(3)).join(', ')})`;
/** Hardly anything grows: palms where there is water, mangroves in the lagoon, thorn in the dry valleys. */
const woods: Recipe = {
  step: 17, far: 34, rule: ({ x, z, h, s, rnd, n, put, k }) => {
    const m = making(x, z), o = Math.hypot(x - OASIS.x, z - OASIS.z);
    if (o < OASIS.green) { if (o > 70 && h > 0.7 && rnd() < 0.95 - 0.5 * smooth(150, OASIS.green, o)) for (let i = 0; i < 2; i++) put('palm', x + rnd() * 14, z + rnd() * 14, 9 + rnd() * 7); if (rnd() < 0.5) put('under', x + rnd() * 9, z + rnd() * 9, 1.2 + rnd() * 1.6); return; }
    if (salt(x, z) > 0.2 || s > 0.36) return; const wet = smooth(9, 2.2, h) * smooth(0.05, 0.4, vnoise(x * 0.0045, z * 0.0045, 88));
    if (wet > 0.3 && h > 1.5 && rnd() < 0.06 * wet) { put('palm', x, z, 6 + rnd() * 6); return; }
    if (rnd() < (m < -0.4 ? 0.16 : 0.07) * (1 + n) * smooth(30, 8, h) + 0.25 * wet) put(rnd() < 0.8 ? 'under' : 'thicket', x, z, (rnd() < 0.8 ? 0.7 + rnd() * 1.1 : 0.6 + rnd() * 0.4) * (k > 1.5 ? 1.3 : 1)); else if (m < -0.3 && h < 40 && s < 0.12 && rnd() < 0.05) put('broadleaf', x, z, 4 + rnd() * 3);
  },
  coast: ({ x, z, ux, uz, back, rnd, put, k }) => {
    // Mangroves stand with their feet in the quiet water of the lagoon.
    if (x > 1400 && z > 2300 && back < 6 && vnoise(x * 0.004, z * 0.004, 95) > -0.12) { for (let i = 0; i < 5 * k; i++) { const a = rnd() * 30 - 14, b = (rnd() - 0.5) * 38, px = x - ux * a - uz * b, pz = z - uz * a + ux * b, h = terrainHeight(px, pz); if (h > -0.38 && h < 0.9) put('seagrape', px, pz, 2.4 + rnd() * 2.6, { sink: 0.3 }); } return; }
    if (hash2(Math.floor(x / 160), Math.floor(z / 160), 97) < 0.14 && back < 9) for (let i = 0; i < 2; i++) { const a = 16 + rnd() * 26, b = (rnd() - 0.5) * 40, px = x - ux * a - uz * b, pz = z - uz * a + ux * b, h = terrainHeight(px, pz); if (h > 1 && h < 7 && making(px, pz) > -0.4) put('palm', px, pz, 6 + rnd() * 6, { turn: Math.atan2(uz, ux) + rnd() - 0.5 }); }
  },
};
export const desert: Look = {
  ground: look([['strata', [1.12, 0.72, 0.5], 34], ['face', [1.1, 0.74, 0.54], 15], ['sand', [1.24, 1.0, 0.72], 3.4], ['dry', [1.0, 0.92, 0.62], 5], ['stones', [1.12, 0.84, 0.64], 6], ['canopy', [0.66, 0.74, 0.5], 60]]),
  /** What the vertices know of the land under the sand; the crests themselves are worked out for every pixel. */
  head: `varying vec4 vLand; uniform sampler2D uDots; uniform float uTime; uniform vec4 uSand; float gMir; ${DOTS_GLSL} ${DUNES_GLSL}
    float cracks(vec2 p) { vec2 i = floor(p), f = p - i; float a = 9.0, b = 9.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(x, y), q = i + o; q = fract(sin(vec2(dot(q, vec2(127.1, 311.7)), dot(q, vec2(269.5, 183.3)))) * 43758.5); o += q * 0.8 + 0.1 - f; float d = dot(o, o); if (d < a) { b = a; a = d; } else b = min(b, d); } return sqrt(b) - sqrt(a); }`,
  cover: `
    vec3 M0 = G; float mk = wet * 2.0 - 1.0, lee = 0.0, near = smoothstep(mix(1000.0, 2600.0, HQ), mix(600.0, 1700.0, HQ), dd); wet = 0.0; vec2 p = vWp.xz; const vec2 D = ${v2(DRIFT)};
    if (vLand.z > 0.015 && near > 0.0 && y > -3.0) { vec4 du = dunes(p, vLand.z * vLand.w); vec2 gg = vLand.xy + du.xy; vec3 G1 = normalize(vec3(-gg.x, 1.0, -gg.y)); lee = du.w * near; G = normalize(mix(G, G1, near)); vWn = G; sl = length(G.xz) / max(G.y, 0.05); }
    else lee = smoothstep(0.42, 0.56, sl) * step(0.0, mk);
    float rk = smoothstep(-0.22, -0.55, mk + 0.12 * pc), o = length(p - ${v2([OASIS.x, OASIS.z])}), green = smoothstep(${OASIS.green}.0, ${OASIS.green - 60}.0, o + 40.0 * pc + 60.0 * pb) * smoothstep(0.2, 0.7, y), pan = smoothstep(1.1, 0.95, length((p - ${v2([SALT.x, SALT.z])}) / ${v2([SALT.rx, SALT.rz])}) + 0.16 * pd + 0.03 * pc) * smoothstep(1.9, 1.5, y);
    soft = 1.0;
    if (rk < 1.0) {
      // Sand: pale by the sea and in the hollows, redder up the slopes, streaked by the wind that sorts its grains.
      flat2(2.0, far, c, T, rough); { float m = smoothstep(50.0, 420.0, dd); c = mix(c, textureLod(uGc, vec3(p / 900.0, 2.0), 9.0).rgb * TINT[2], 0.8 * m); T *= 1.0 - 0.7 * m; } float st = texture(uPatch, vec2(dot(p, D) / 1500.0, dot(p, vec2(-D.y, D.x)) / 95.0)).r * 2.0 - 1.0, sm = texture(uPatch, vec2(dot(p, D) / 210.0, dot(p, vec2(-D.y, D.x)) / 33.0)).r * 2.0 - 1.0, lum = dot(c, vec3(0.3, 0.6, 0.1)), red = smoothstep(-0.5, 0.6, 0.55 * pa + 0.35 * pb + y / 62.0 - 0.2 + 0.5 * st);
      c = mix(c, vec3(lum), 0.35) * mix(vec3(0.74, 0.66, 0.53), vec3(0.8, 0.5, 0.27), red); c *= 1.0 + 0.2 * st + 0.16 * sm + 0.08 * pc;
      // Heavy dark grains stay behind where the wind takes the light ones; tongues of sand run down the steep side.
      c *= mix(vec3(1.0), vec3(0.74, 0.7, 0.72), smoothstep(0.08, 0.5, 0.9 * sm + 0.7 * st + 0.35 * pc) * (1.0 - lee) * 0.75); c = mix(c, c * vec3(1.07, 1.02, 0.95) * (1.0 + 0.3 * (texture(uPatch, vec2(dot(p, vec2(-D.y, D.x)) / 52.0, y / 260.0)).r - 0.5)), lee); T *= 0.35 * (1.0 - lee);
      // Ripples a hand high, and broader ones of coarse grains between them, across the wind. None hold on a face that slides.
      float hard = smoothstep(0.9, 1.6, y) * (1.0 - lee) * (1.0 - pan) * (1.0 - green), u = dot(p, D), w1 = dots(p / 1.7, 4.0), w2 = dots(p / 9.0, 5.0), a1 = (u + 0.16 * w1 + 0.9 * w2) / 0.17, a2 = (u + 2.6 * w2 + 0.5 * w1) / 2.3, f1 = fwidth(a1), f2 = fwidth(a2), k1 = smoothstep(0.5, 0.12, f1) * hard, k2 = smoothstep(0.5, 0.12, f2) * hard * smoothstep(-0.3, 0.4, pd + 0.6 * pc);
      // Low waves of sand, a stone's throw apart, ride up the back of the big dunes.
      float a3 = (u + 11.0 * dots(p / 70.0, 8.0) + 3.0 * w2) / 19.0, k3 = smoothstep(0.6, 0.15, fwidth(a3)) * hard * smoothstep(-0.35, 0.3, pb + 0.5 * pc), s3 = sin(a3 * 6.2832); T.xz -= D * 0.11 * k3 * (s3 + 0.4 * cos(a3 * 12.566)); c *= 1.0 - 0.05 * k3 * cos(a3 * 6.2832);
      float s1 = sin(a1 * 6.2832), s2 = sin(a2 * 6.2832); T.xz -= D * (0.34 * k1 * (s1 + 0.35 * cos(a1 * 12.566)) + 0.16 * k2 * s2); c *= 1.0 - 0.1 * k1 * cos(a1 * 6.2832) - 0.1 * k2 * cos(a2 * 6.2832);
      // Sheets of gravel lie bare between the dunes.
      float bare = smoothstep(0.1, 0.42, pb + 0.5 * pc) * smoothstep(0.1, 0.04, sl) * smoothstep(1.8, 3.0, y) * (1.0 - green) * (1.0 - pan); if (bare > 0.0) { vec3 c2, T2; float r2; flat2(4.0, far, c2, T2, r2); c = mix(c, c2 * vec3(0.95, 0.9, 0.86), 0.7 * bare); T = mix(T, T2 * 0.7, bare); } rough = 0.95;
    }
    if (pan > 0.0) { vec3 c2, T2; float r2; flat2(2.0, far, c2, T2, r2); float g = dot(c2, vec3(0.33)), k = smoothstep(260.0, 60.0, dd), rim = k > 0.0 ? smoothstep(0.09, 0.015, cracks(p / 2.1 + 0.25 * vec2(dots(p / 1.3, 6.0), dots(p / 1.3, 7.0)))) * k : 0.0;
      vec3 s = mix(vec3(0.3, 0.265, 0.225), vec3(0.45, 0.435, 0.415), smoothstep(-0.4, 0.3, pd + 0.6 * pc)) * (0.86 + 0.3 * g); s = mix(s, vec3(0.33, 0.23, 0.17) * (0.8 + 0.5 * g), 0.55 * smoothstep(0.1, 0.6, -pd - 0.4 * pc)); s *= 1.0 + 0.16 * rim; T = mix(T, T2 * 0.22, pan); c = mix(c, s, pan); rough = mix(rough, 0.62, pan); }
    if (green > 0.0) { vec3 c2, T2; float r2; flat2(3.0, far, c2, T2, r2); vec2 q = vec2(p.x * 0.94 + p.y * 0.34, p.y * 0.94 - p.x * 0.34) / vec2(26.0, 17.0), e = min(fract(q), 1.0 - fract(q)) * vec2(26.0, 17.0); float id = fract(sin(dot(floor(q), vec2(12.7, 78.2))) * 4371.5), bank = smoothstep(1.1, 0.5, min(e.x, e.y)); vec3 crop = id < 0.35 ? vec3(0.62, 0.95, 0.42) : id < 0.6 ? vec3(0.8, 1.0, 0.5) : id < 0.8 ? vec3(1.1, 0.92, 0.62) : vec3(0.5, 0.78, 0.4);
      c2 *= mix(crop, vec3(1.25, 1.05, 0.85), bank); c = mix(c, c2, green * smoothstep(-0.5, -0.2, pc + pb + 0.8 * green)); woods(green * smoothstep(0.0, 0.35, pc + 0.7 * pb + 0.25) * 0.85, vec3(1.0, 1.05, 0.8), c, T, rough, ao); }
    if (rk > 0.0) {
      // Beds of red, ochre and cream, one above the other over the whole country, with a dark skin where water has run down them.
      vec3 c2, T2; float r2, h2; rock(c2, T2, r2, h2); float lum = dot(c2, vec3(0.3, 0.6, 0.1)), yy = y + 5.0 * dots(p / 420.0, 17.0) + 1.5 * pc, b1 = texture(uPatch, vec2(0.37 + p.x / 21000.0, yy / 118.0)).r, b2 = texture(uPatch, vec2(0.71, yy / 31.0)).r;
      ${BEDS}
      vec3 r = pal * (0.16 + 1.45 * lum); float steep = smoothstep(0.75, 1.3, sl), run = texture(uPatch, vec2((abs(G.x) > abs(G.z) ? vWp.z : vWp.x) / 64.0, y / 900.0)).r; r *= mix(1.0, mix(0.5, 1.06, smoothstep(0.36, 0.52, run)), steep * 0.8);
      // Rubble at the foot, gravel and blown sand on whatever is flat.
      float flatk = smoothstep(0.62, 0.4, sl + 0.12 * pc); if (flatk > 0.0) { vec3 c3, T3; float r3; flat2(4.0, far, c3, T3, r3); float l3 = dot(c3, vec3(0.3, 0.6, 0.1)); vec3 q = mix(pal, vec3(0.62, 0.34, 0.19), 0.6) * (0.2 + 1.45 * l3), sd = vec3(0.56, 0.34, 0.19) * (0.75 + 0.5 * l3); q = mix(q, sd, smoothstep(-0.1, 0.35, pb + 0.5 * pc) * smoothstep(0.3, 0.12, sl) * 0.85); r = mix(r, q, flatk); T2 = mix(T2, T3 * 0.8, flatk); r2 = mix(r2, 0.95, flatk);
        // Thorn bushes, each a dark speck.
        woods(smoothstep(0.1, 0.02, sl) * smoothstep(0.0, 0.4, pd + 0.4 * pc) * 0.42, vec3(1.3, 1.15, 0.9), r, T2, r2, ao); }
      c = mix(c, r, rk); T = mix(T, T2, rk); rough = mix(rough, r2, rk); soft = 1.0 - rk * steep; }
    // Hot air over flat ground bends the sky down onto it, a sheet of water that is never there.
    { vec3 V = (cameraPosition - vWp) / dd; float w = texture(uPatch, vec2(p.x / 90.0 + p.y / 70.0, uTime * 0.11)).r - 0.5, gz = dot(M0, V) + 0.004 * w; gMir = smoothstep(0.013, 0.005, gz) * smoothstep(160.0, 420.0, dd) * smoothstep(0.09, 0.03, length(M0.xz)) * smoothstep(0.35, 0.8, uDay) * step(1.0, y) * (1.0 - uSand.a) * 0.85; }`,
  after: `if (gMir > 0.0) { vec3 d = inverseTransformDirection(-normalize(vViewPosition), viewMatrix); gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeAt(normalize(vec3(d.x, 0.03, d.z))), gMir); }`,
  isle: `{ float lum = dot(c, vec3(0.3, 0.6, 0.1)), yy = y + 1.5 * wear, b1 = texture(uPatch, vec2(0.37 + vWp.x / 21000.0, yy / 118.0)).r, b2 = texture(uPatch, vec2(0.71, yy / 31.0)).r, run = texture(uPatch, vec2((vWp.x + vWp.z) / 64.0, y / 900.0)).r; ${BEDS} c = pal * (0.16 + 1.45 * lum) * mix(1.0, mix(0.55, 1.05, smoothstep(0.36, 0.52, run)), smoothstep(0.8, 0.5, abs(G.y))); }`,
  far: [0x7a4630, 0xb58857, 0xb58857, 0xb58857, 9e3, 9e3], water: { fade: [0.36, 0.06, 0.042], deep: [0.0018, 0.0145, 0.036], shoal: [0.009, 0.092, 0.108], bed: [0.5, 0.4, 0.26], weed: [0.15, 0.12, 0.06], glow: [0.003, 0.046, 0.052], depth: 45, surf: [0.6, 0.2] },
  // Coral heads with lanes of sand between them, sea grass on the floor of the lagoon.
  growth: (m, i, j) => {
    const h = m.depth[j * m.nx + i], x = i * m.texel, z = j * m.texel; if (h > -0.55 || h < -24) return 0; if (x - m.texel * m.nx / 2 > 2250 && z - m.texel * m.nz / 2 > 2450) return 0.6 * smooth(0.05, 0.4, vnoise(x / 110, z / 110, 48)) * smooth(-0.6, -1.4, h);
    return Math.max(0.92 * smooth(-0.12, 0.22, vnoise(x / 31, z / 31, 43) + 0.7 * vnoise(x / 88, z / 88, 44)) * smooth(-0.8, -1.5, h) * smooth(-17, -9, h), 0.3 * smooth(0.1, 0.5, vnoise(x / 150, z / 150, 49)) * smooth(-4, -9, h));
  },
  air: [1.35, 0.4], stars: 1, turtles: true, rays: true, scene: (s) => new DesertScene(s), plants: { sheet: 'foliage-caribbean', rows: 3, hue: { palm: [1.12, 1.0, 0.92], under: [1.25, 0.86, 1.0], broadleaf: [1.2, 0.9, 0.9], seagrape: [0.82, 0.86, 0.8] }, list: ['palm', 'broadleaf', 'seagrape', 'under', 'thicket'] }, woods, settle, wild, grass: [2, '0.68, 0.53, 0.52', '0.62, 0.46, 0.44'], roof: 0xcbb48e, wall: 0xd8c39c, boulders: 0.5,
  pods: [['bottlenose', 4, 7, true], ['spotted', 5, 8, true]], whales: [], birds: [['yellowleg', 6, 'roam'], ['yellowleg', 4, 'port'], ['tern', 4, 'dive']], soarer: 'vulture', bands: [3, 6, 10, 20, 50], warm: true, hats: true,
};
