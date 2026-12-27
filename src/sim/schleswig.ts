import type { Grid } from './landform.ts';
import { clamp } from './math.ts';
import { SCHLEI_BERTHS } from './portdata.ts';
import type { Solid } from './ports.ts';
import type { WorkboatKind } from './workboats.ts';

/**
 * The town end of the Schlei close up: Wikinghafen, the clubs at the Luisenbad and the town harbour, in metres like everything in schlei.ts.
 * Shores, landing stages and moles are the surveyed ones (© OpenStreetMap contributors); yards, berths and depths are laid out to fit them.
 */
type P = [x: number, z: number];

/** Built-up ground at one level, clockwise on the chart. Each letter is the side that begins at that corner: q quay wall, b grass bank, s sand, l dry land. */
export interface Yard { name: 'wiking' | 'club' | 'rowers' | 'roklub' | 'town' | 'west'; y: number; l: P[]; edge: string }
export const YARDS: Yard[] = [
  { name: 'wiking', y: 1.35, l: [[-18125, 8560], [-18098, 8509], [-18018, 8536], [-17988, 8566], [-17972, 8591], [-17962, 8618], [-17976, 8668], [-17986, 8666], [-17993, 8698], [-18004, 8696], [-18011, 8727], [-18060, 8720], [-18066, 8755], [-18108, 8748]], edge: 'lbbqqqqqqqqbll' },
  { name: 'club', y: 1.15, l: [[-17392, 8046], [-17392, 8076], [-17398, 8106], [-17416, 8172], [-17405, 8205], [-17412, 8240], [-17442, 8243], [-17442, 8247], [-17453, 8246], [-17461, 8242], [-17469, 8228], [-17482, 8232], [-17484, 8200], [-17489, 8196], [-17465, 8111], [-17455, 8113], [-17441, 8066], [-17405, 8065], [-17405, 8057], [-17438, 8058], [-17432, 8040], [-17402, 8036]], edge: 'lllllbbbbbbqqqqqqqqbll' },
  { name: 'rowers', y: 1.05, l: [[-17412, 8196], [-17352, 8188], [-17292, 8180], [-17263, 8190], [-17291, 8216], [-17315, 8230], [-17341, 8228], [-17370, 8237], [-17412, 8240]], edge: 'lllssssbl' },
  { name: 'roklub', y: 1.1, l: [[-17404, 7984], [-17402, 8036], [-17432, 8040], [-17449, 8024], [-17476, 8014], [-17494, 8014], [-17535, 8018], [-17540, 7986]], edge: 'llbbbbll' },
  { name: 'town', y: 1.5, l: [[-16500, 8141], [-16491, 8135], [-16467, 8180], [-16494, 8208], [-16674, 8189], [-16683, 8158], [-16691, 8160], [-16685, 8174], [-16698, 8180], [-16702, 8136], [-16672, 8143], [-16640, 8149], [-16600, 8153], [-16556, 8152], [-16522, 8147]], edge: 'lqqqqqqblllllll' },
  { name: 'west', y: 1.5, l: [[-16702, 8136], [-16698, 8180], [-16728, 8196], [-16757, 8204], [-16780, 8202], [-16784, 8176], [-16760, 8114], [-16730, 8124]], edge: 'lbbbllll' },
];
/** Dredged or naturally deep enough for the boats that lie there: outline and metres. */
const BASINS: { l: P[]; d: number }[] = [
  { d: 2.5, l: [[-18030, 8512], [-17835, 8545], [-17850, 8640], [-17868, 8775], [-17960, 8790], [-18050, 8752], [-18058, 8720], [-18011, 8727], [-17960, 8618]] },
  { d: 2.5, l: [[-17428, 8052], [-17428, 8070], [-17489, 8196], [-17480, 8203], [-17500, 8222], [-17640, 8200], [-17650, 8110], [-17570, 8062], [-17470, 8056]] },
  { d: 3.1, l: [[-16728, 8206], [-16690, 8190], [-16680, 8155], [-16460, 8180], [-16455, 8320], [-16530, 8350], [-16750, 8350]] },
  { d: 2, l: [[-16467, 8180], [-16491, 8135], [-16474, 8122], [-16440, 8150], [-16440, 8220], [-16460, 8220]] },
];
/** The long stone mole of the Wikinghafen from its southern head, wall on the harbour side, rubble towards the open water. */
export const MOLE = { l: [[-17880.8, 8751.5], [-17861.7, 8630.4], [-17854.9, 8595.8], [-17846.1, 8558.3]] as P[], w: 1.8, y: 1.6 };
/** The platform in the water that the tower stands on. */
export const TOWER = { x: -17919, z: 8589.5, r: 13 };
/** The two arms of the footbridge from the shore to the tower. */
export const BRIDGE: P[][] = [[[-17981, 8591], [-17962, 8589.2], [-17932, 8586]], [[-17981, 8597], [-17962, 8595], [-17931.5, 8592]]];
/** Screens of piles and planks that keep the swell out of the town harbour. */
export const SCREENS: P[][] = [[[-16729.6, 8201.7], [-16745.8, 8316.7], [-16736.2, 8334.6]], [[-16564.5, 8294.7], [-16575.6, 8318], [-16586.4, 8323.6]]];

/** Landing stages: middle line, half width, height of the deck; those that float have no piles of their own height. */
export interface Stage { at: Yard['name']; l: P[]; w: number; y: number; float?: true; lamps?: true }
const stage = (at: Stage['at'], l: P[], o: Partial<Stage> = {}): Stage => ({ at, l, w: 1.15, y: 0.95, ...o });
export const STAGES: Stage[] = [
  stage('wiking', [[-18013.3, 8708.5], [-18008.7, 8710.4], [-17906.5, 8730.9]], { lamps: true }), stage('wiking', [[-17986.2, 8659.9], [-17972.7, 8663.9], [-17977.4, 8682.9], [-17900.4, 8698.1]], { lamps: true }), stage('wiking', [[-17979, 8640.8], [-17970.1, 8641.1], [-17892.3, 8656.9]], { lamps: true }),
  stage('wiking', [[-17967.3, 8610.8], [-17861.7, 8630.4]], { lamps: true }), stage('wiking', [[-17885.2, 8588.6], [-17854.9, 8595.8]]), stage('wiking', [[-18018.4, 8522.8], [-17871, 8552.1]], { lamps: true }),
  stage('club', [[-17489.3, 8196.4], [-17557.7, 8173.5]], { lamps: true }), stage('club', [[-17477.1, 8153.4], [-17569.2, 8124.1], [-17600.8, 8150.3]], { lamps: true }), stage('club', [[-17610.7, 8132.7], [-17600.8, 8150.3], [-17592.8, 8164.8]]), stage('club', [[-17466.9, 8120], [-17532.3, 8077.4], [-17543.2, 8087.3], [-17561, 8080.1]], { lamps: true }),
  stage('club', [[-17482.6, 8172], [-17493, 8168.4]], { w: 0.9 }), stage('club', [[-17448.7, 8093.9], [-17461.6, 8088]], { w: 0.9 }), stage('club', [[-17464.4, 8236.3], [-17472.9, 8240.8]], { w: 1.1, y: 0.42, float: true }), stage('rowers', [[-17433.6, 8242.6], [-17433.6, 8256.4]], { w: 1.4, y: 0.36, float: true }),
  stage('rowers', [[-17370.4, 8236.9], [-17368.4, 8265.1]], { w: 1.7, y: 0.36, float: true }), stage('roklub', [[-17462.3, 8018], [-17467.8, 8037.1]], { w: 1.6, y: 0.36, float: true }), stage('roklub', [[-17548.2, 8028.4], [-17553.4, 8051]], { w: 0.8 }),
  stage('town', [[-16684.9, 8179.6], [-16712.5, 8192.8], [-16725.4, 8307.8]], { lamps: true }), stage('town', [[-16673.2, 8188.4], [-16681.7, 8264.9], [-16687.7, 8314.2]], { lamps: true }), stage('town', [[-16698.2, 8262.9], [-16681.7, 8264.9], [-16604.2, 8273.4], [-16590.2, 8268.4], [-16585, 8232.3]], { lamps: true }),
  stage('town', [[-16703.9, 8312.8], [-16687.7, 8314.2], [-16590.1, 8323.6], [-16564.5, 8287.5], [-16540.2, 8289.9], [-16533.6, 8290.6]], { lamps: true }), stage('town', [[-16540.2, 8289.9], [-16541.3, 8302.5]]), stage('town', [[-16621.4, 8193.6], [-16628, 8248.6]], { lamps: true }), stage('town', [[-16637.4, 8247.7], [-16619.4, 8249.1]], { w: 1.6 }),
  stage('town', [[-16494.3, 8208.1], [-16483.9, 8220.3], [-16487.1, 8250.3], [-16479.9, 8251.2], [-16484.2, 8297.9]], { lamps: true }), stage('town', [[-16689.9, 8156.8], [-16683.6, 8173]], { w: 0.8 }),
];

/** Berths for visitors at the three harbours here. */
const HERE = ['Schleswig', 'Wikinghafen', 'Schlei-Segel-Club'].flatMap((n) => SCHLEI_BERTHS[n]);

/** A place between two piles, stern or bow to a stage: middle, unit vector away from the stage, length and width; the boat in it as length, look 0 to 1 and which way she lies, 0 for an empty place. */
export interface Box { x: number; z: number; ux: number; uz: number; len: number; w: number; boat: number; look: number; bow: 1 | -1; free: boolean }
/** Rows of boxes: stage, its stretch, side, from and to along it, length and pitch. */
const ROWS: [stage: number, seg: number, side: 1 | -1, t0: number, t1: number, len: number, pitch: number][] = [
  [0, 1, 1, 5, 104, 10.5, 3.7], [0, 1, -1, 12, 104, 12, 4], [1, 2, 1, 4, 78, 12, 4], [1, 2, -1, 4, 78, 13.5, 4.3], [2, 1, 1, 3, 79, 13.5, 4.3], [2, 1, -1, 3, 79, 10, 3.6], [3, 0, 1, 6, 96, 9.5, 3.5], [3, 0, -1, 8, 74, 9, 3.4], [5, 0, 1, 5, 149, 9.5, 3.5], [5, 0, -1, 30, 149, 9, 3.4],
  [6, 0, 1, 6, 72, 9, 3.3], [6, 0, -1, 6, 72, 9, 3.3], [7, 0, 1, 6, 94, 11, 3.8], [7, 0, -1, 6, 88, 11, 3.8], [7, 1, 1, 6, 32, 10, 3.6], [9, 0, 1, 6, 70, 10, 3.6], [9, 0, -1, 10, 76, 9.5, 3.5],
  [17, 1, 1, 6, 113, 10, 3.6], [17, 1, -1, 6, 113, 10.5, 3.8], [18, 0, 1, 14, 72, 11, 3.9], [18, 0, -1, 8, 72, 10.5, 3.8], [18, 1, -1, 5, 46, 12, 4], [19, 1, 1, 15, 76, 11.5, 4], [19, 1, -1, 15, 28, 12, 4.1], [19, 3, -1, 4, 34, 9, 3.6], [20, 1, 1, 6, 94, 12, 4.2], [20, 1, -1, 17, 92, 13, 4.4], [22, 0, 1, 12, 50, 9, 3.5], [22, 0, -1, 12, 50, 9, 3.5], [24, 1, 1, 3, 28, 11, 4], [24, 3, 1, 4, 45, 12, 4.2],
];
const hash = (i: number, k: number) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
/** Distance of a point from a line of pieces. */
export function lineGap(x: number, z: number, l: P[], shut = false): number { let d = 1e9; for (let i = shut ? 0 : 1; i < l.length; i++) { const a = l[(i || l.length) - 1], b = l[i], ex = b[0] - a[0], ez = b[1] - a[1], t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1), 0, 1), dx = x - a[0] - ex * t, dz = z - a[1] - ez * t; d = Math.min(d, Math.sqrt(dx * dx + dz * dz)); } return d; }
/** Water that stays clear for visitors: a lane along each of their places. */
export const lane = (x: number, z: number) => HERE.some(([bx, bz, deg, len]) => { const a = (deg * Math.PI) / 180, dx = x - bx, dz = z - bz, out = dx * Math.cos(a) + dz * Math.sin(a); return out > -1 && out < 13 && Math.abs(dx * Math.sin(a) - dz * Math.cos(a)) < len / 2 + 3; });
let boxes: Box[] | null = null; let piles: P[] = [];
/** All boxes, made once. */
export function berthBoxes(): Box[] {
  if (boxes) return boxes; boxes = []; piles = []; let n = 0;
  for (const [s, seg, side, t0, t1, len, pitch] of ROWS) {
    const S = STAGES[s], a = S.l[seg], b = S.l[seg + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ex = (b[0] - a[0]) / L, ez = (b[1] - a[1]) / L, ux = -ez * side, uz = ex * side; let last = -9;
    const at = (t: number, o: number): P => [a[0] + ex * t + ux * o, a[1] + ez * t + uz * o];
    for (let t = t0 + pitch / 2; t + pitch / 2 <= Math.min(t1, L); t += pitch) {
      n++; const o = S.w + 0.5 + len / 2, [x, z] = at(t, o), end = at(t, S.w + 0.5 + len); if ([[x, z] as P, end, at(t, S.w + 2)].some(([px, pz]) => lane(px, pz) || dryAt(px, pz) || lineGap(px, pz, MOLE.l) < 4 || SCREENS.some((q) => lineGap(px, pz, q) < 5) || STAGES.some((q) => q !== S && lineGap(px, pz, q.l) < q.w + pitch / 2 + 0.3))) continue;
      const h = hash(n, 1), free = h < 0.09, boat = h < 0.17 ? 0 : Math.round(clamp(pitch / 0.4, 6, len - 0.6) * (0.8 + 0.2 * hash(n, 2)) * 10) / 10; boxes.push({ x, z, ux, uz, len, w: pitch, boat, look: hash(n, 3), bow: hash(n, 4) < 0.72 ? 1 : -1, free });
      for (const e of [t - pitch / 2, t + pitch / 2]) if (e - last > 0.5) { piles.push(at(e, S.w + 0.5 + len)); last = e; }
    }
  }
  return boxes;
}
/** Lines of the map that are modelled here, so that nobody draws them again. */
export const townPier = (l: P[]) => l[0][0] < -16400 && [...STAGES.map((s) => s.l), MOLE.l, ...SCREENS].some((q) => l.some(([x, z]) => lineGap(x, z, q) < 1.5));
export const inYard = (x: number, z: number) => dryAt(x, z);
export const boxPiles = () => { berthBoxes(); return piles; };

const inside = (x: number, z: number, l: P[]) => { let c = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if (l[i][1] > z !== l[j][1] > z && x < ((l[j][0] - l[i][0]) * (z - l[i][1])) / (l[j][1] - l[i][1]) + l[i][0]) c = !c; return c; };
/** Distance to the sides of a yard that are marked with one of the letters. */
function shoreGap(x: number, z: number, y: Yard, kinds: string): number { let d = 1e9; for (let i = 0; i < y.l.length; i++) { if (!kinds.includes(y.edge[i])) continue; const a = y.l[i], b = y.l[(i + 1) % y.l.length], ex = b[0] - a[0], ez = b[1] - a[1], t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez), 0, 1), dx = x - a[0] - ex * t, dz = z - a[1] - ez * t, q = dx * dx + dz * dz; if (q < d) d = q; } return Math.sqrt(d); }
const boxed = <T extends { l: P[] }>(list: T[], R: number) => list.map((q) => ({ q, x0: Math.min(...q.l.map((p) => p[0])) - R, x1: Math.max(...q.l.map((p) => p[0])) + R, z0: Math.min(...q.l.map((p) => p[1])) - R, z1: Math.max(...q.l.map((p) => p[1])) + R })), FAST = boxed(YARDS, 12), DEEPS = boxed(BASINS, 0);
const dryAt = (x: number, z: number) => FAST.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && inside(x, z, b.q.l));
/** Ground of the town end on the metre, where the raster of the region is too coarse: yards, their banks, dredged basins and the mole. */
export function townHeight(x: number, z: number, h: number): number {
  if (x > -16380 || x < -18130 || z < 7970 || z > 8830) return h;
  for (const b of FAST) {
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue; const y = b.q, wall = inside(x, z, y.l);
    if (wall) return Math.min(y.y, 0.12 + 0.36 * shoreGap(x, z, y, 'b'), 0.1 + 0.11 * shoreGap(x, z, y, 's'));
    const d = shoreGap(x, z, y, 'bs'); if (d < 10 && h < 1) h = Math.min(Math.max(h, -0.1 - 0.2 * d), -0.1);
  }
  for (const b of DEEPS) if (h > -b.q.d && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && inside(x, z, b.q.l)) { const d = Math.min(...FAST.map((f) => (x > f.x0 && x < f.x1 && z > f.z0 && z < f.z1 ? shoreGap(x, z, f.q, 'bs') : 99))); if (d > 10) h = -b.q.d; }
  if (x > -17890 && x < -17830) for (let i = 1; i < MOLE.l.length; i++) { const a = MOLE.l[i - 1], b = MOLE.l[i], ex = b[0] - a[0], ez = b[1] - a[1], L = Math.sqrt(ex * ex + ez * ez), t = ((x - a[0]) * ex + (z - a[1]) * ez) / (L * L), o = ((x - a[0]) * -ez + (z - a[1]) * ex) / L; if (t < -0.01 || t > 1.01 || o < -MOLE.w || o > MOLE.w + 9) continue; h = Math.max(h, MOLE.y - Math.max(0, o - MOLE.w) * 0.72); }
  return h;
}
/** Fit the raster to the yards: low under them and by their walls so that nothing shows in front, rising gently behind. */
export function shapeTown(g: Grid) {
  const { cell: C, n } = g; for (let j = Math.floor((7930 + g.halfZ) / C); j < (8870 + g.halfZ) / C; j++) for (let i = Math.floor((g.half - 18190) / C); i < (g.half - 16330) / C; i++) {
    const x = g.pos(i), z = g.posZ(j), k = j * n + i; let h = g.h[k], dry = false;
    for (const y of YARDS) { const d = lineGap(x, z, y.l, true), sea = shoreGap(x, z, y, 'qbs'); if (inside(x, z, y.l)) { dry = true; h = Math.min(h, sea < 27 ? -0.9 : y.y - 0.35); } else if (d < 70 && h > 0) h = Math.min(h, y.y + 0.1 + Math.max(0, d - 6) * 0.09); }
    if (!dry) for (const b of BASINS) { const d = inside(x, z, b.l) ? 0 : lineGap(x, z, b.l, true); if (d === 0 || (d < 40 && h < 0)) h = Math.min(h, -b.d + d * 0.13); }
    g.h[k] = h;
  }
}

/** `t` metres along a line and `o` to its right. */
export const on = (a: P, c: P, t: number, o: number): P => { const L = Math.hypot(c[0] - a[0], c[1] - a[1]), ux = (c[0] - a[0]) / L, uz = (c[1] - a[1]) / L; return [a[0] + ux * t - uz * o, a[1] + uz * t + ux * o]; };
/** Lamps on the stages and moles, and the tall ones on the quays: foot, bearing in the scene and height of the post. */
export interface Lamp { at: Yard['name']; x: number; y: number; z: number; ry: number; h: 2.3 | 4.2 }
let lamps: Lamp[] | null = null;
export function townLamps(): Lamp[] {
  if (lamps) return lamps; const out: Lamp[] = lamps = [], row = (at: Lamp['at'], a: P, c: P, y: number, from: number, step: number, o: number, h: Lamp['h']) => { const L = Math.hypot(c[0] - a[0], c[1] - a[1]), ry = Math.atan2(-(c[1] - a[1]), c[0] - a[0]); for (let t = from; t < L; t += step) { const p = on(a, c, t, o); out.push({ at, x: p[0], y, z: p[1], ry, h }); } };
  for (const s of STAGES) if (s.lamps) for (let i = 1; i < s.l.length; i++) row(s.at, s.l[i - 1], s.l[i], s.y, 13, 24, s.w - 0.2, 2.3);
  row('wiking', MOLE.l[0], MOLE.l[1], MOLE.y, 20, 26, 0.7, 2.3); row('wiking', MOLE.l[1], MOLE.l[2], MOLE.y, 12, 26, 0.7, 2.3); row('wiking', [-17976, 8668], [-17962, 8618], 1.4, 4, 18, -7, 4.2); row('wiking', [-18060, 8720], [-18011, 8727], 1.4, 4, 18, -5, 4.2);
  row('club', [-17441, 8066], [-17489, 8196], 1.2, 10, 24, 6.5, 4.2); row('town', [-16494, 8208], [-16674, 8189], 1.55, 11, 26, 4.6, 4.2); return out;
}

const seg = (a: P, b: P, w: number): Solid => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return { x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, ux: (b[0] - a[0]) / L, uz: (b[1] - a[1]) / L, half: L / 2, w }; };
/** Things that lie at the quays for good: middle, bearing, length, beam. */
export const LYING = { excursion: [-16557.5, 8206.2, 96, 27, 5.6], rescue: [-16477.6, 8138.6, 150, 8.9, 3.1], station: [-16483.3, 8140.2, 150.2, 16.3, 4.8], houseboats: [[-16474.6, 8259, 5.3, 13, 5], [-16473.1, 8275, 5.3, 13, 5], [-16471.6, 8291, 5.3, 13, 5]] } as const;
let solids: Solid[] | null = null;
/** Everything here that a hull cannot go through, for ports.ts. */
export function townSolids(): Solid[] {
  if (solids) return solids; const out: Solid[] = solids = [];
  for (const s of STAGES) for (let i = 1; i < s.l.length; i++) out.push(seg(s.l[i - 1], s.l[i], s.w)); for (let i = 1; i < MOLE.l.length; i++) out.push(seg(MOLE.l[i - 1], MOLE.l[i], MOLE.w)); for (const l of SCREENS) for (let i = 1; i < l.length; i++) out.push(seg(l[i - 1], l[i], 0.5)); for (const l of BRIDGE) for (let i = 1; i < l.length; i++) out.push(seg(l[i - 1], l[i], 1.2));
  for (const y of YARDS) y.l.forEach((a, i) => { if (y.edge[i] === 'q') out.push(seg(a, y.l[(i + 1) % y.l.length], 0.4)); });
  for (const [x, z] of boxPiles()) out.push({ x, z, ux: 1, uz: 0, half: 0.17, w: 0.17 });
  for (const b of berthBoxes()) if (b.boat) out.push({ x: b.x, z: b.z, ux: b.ux, uz: b.uz, half: b.boat * 0.47, w: b.boat * 0.13 });
  for (const q of [TOWER]) for (const a of [0, Math.PI / 4]) out.push({ x: q.x, z: q.z, ux: Math.cos(a), uz: Math.sin(a), half: q.r * 0.9, w: q.r * 0.9 });
  const L = LYING; for (const [x, z, deg, len, beam] of [L.excursion, L.rescue, L.station, ...L.houseboats]) { const a = (deg * Math.PI) / 180; out.push({ x, z, ux: Math.sin(a), uz: -Math.cos(a), half: len / 2, w: beam / 2 }); }
  return out;
}
/** Those who are out by day in light wind: what, and the water they go up and down. */
export const OUTINGS: { kind: WorkboatKind; l: P[] }[] = [
  { kind: 'four', l: [[-17365, 8292], [-17240, 8290], [-17040, 8300], [-16900, 8340], [-16800, 8400], [-16770, 8480], [-16810, 8560], [-16900, 8620], [-16960, 8700], [-17080, 8740], [-17220, 8700], [-17330, 8600], [-17400, 8480], [-17420, 8370]] },
  { kind: 'inrigger', l: [[-17560, 8056], [-17640, 8060], [-17720, 8110], [-17780, 8190], [-17790, 8290], [-17740, 8390], [-17660, 8470], [-17600, 8560]] },
  { kind: 'kayak', l: [[-17434, 8280], [-17340, 8284], [-17240, 8254], [-17150, 8230], [-17030, 8240], [-16950, 8260], [-16860, 8270]] },
];
