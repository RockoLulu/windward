import * as THREE from 'three';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { CIRCLE, HANGAR, SOCK, spot, stripUniforms, type Airstrip } from '../sim/airstrips.ts';
import { GLIDER as G } from '../sim/gliderShape.ts';
import type { Env, WindSample } from '../sim/weather.ts';
import type { RegionId } from '../sim/world.ts';
import { V } from './boatParts.ts';
import { BOARDS, Builder, METAL, SLATE, STONE, skin, type P3 } from './build.ts';
import { BODY } from './gliderHull.ts';
import { gabled, side } from './houses.ts';
import { seen } from './realms.ts';
import type { Tops } from './tops.ts';

/** Which way the landing T of each field points: 1 along the strip, -1 against it. */
const TEE = { value: new Float32Array([1, 1, 1]) };
export const fieldUniforms = (l: readonly Airstrip[]) => ({ ...stripUniforms(l), uTee: TEE });
/** Layer of the ground pictures that is grass, and its colour cut short. */
const GRASS: Record<RegionId, [layer: number, short: string, long: string, marks?: string]> = { sweden: [3, '1.16, 1.16, 0.84', '0.92, 0.9, 0.66'], norway: [4, '1.2, 1.12, 0.86', '1.0, 0.92, 0.66'], denmark: [3, '1.18, 1.14, 0.8', '0.96, 0.96, 0.62'], schlei: [3, '1.14, 1.14, 0.8', '0.86, 0.95, 0.62'], caribbean: [3, '1.05, 1.02, 0.8', '0.84, 0.82, 0.62'], mediterranean: [3, '1.1, 1.16, 0.86', '0.96, 0.96, 0.8'], ...seen('grass') };
/** Paints the airfields over whatever the ground would be: rough grass, shorter where it is mown, chalk on it. Between fields it ends at a furrow, elsewhere it runs out. Comes after the uniforms of STRIP_GLSL and the function `ground`. */
export const FIELD_GLSL = (r: RegionId) => /* glsl */ `uniform vec4 uStrips[3]; uniform vec2 uStripL[3]; uniform float uTee[3];
  float cv(float d, float w) { return clamp(0.5 - d / w, 0.0, 1.0); }
  // How much of a pixel lies within a bar of half width h; w is the pixel's own width there.
  float bar(float x, float h, float w) { return clamp((min(x + 0.5 * w, h) - max(x - 0.5 * w, -h)) / w, 0.0, 1.0); }
  float airfield(inout vec3 c, inout vec3 T, inout float rough, float far) {
    float all = 0.0; vec2 dx = dFdx(vWp.xz), dy = dFdy(vWp.xz);
    for (int i = 0; i < 3; i++) { vec2 d = vWp.xz - uStrips[i].xy; if (uStripL[i].x < 1.0 || dot(d, d) > 260000.0) continue;
      vec2 f = uStrips[i].zw, s = vec2(-f.y, f.x) * uStripL[i].y; float a = dot(d, f), w = dot(d, s), wa = abs(dot(dx, f)) + abs(dot(dy, f)) + 1e-3, ww = abs(dot(dx, s)) + abs(dot(dy, s)) + 1e-3, n1 = texture(uPatch, vWp.xz / 197.0).r - 0.5, n2 = texture(uPatch, vWp.zx / 61.0 + 0.3).r - 0.5, n3 = texture(uPatch, vWp.xz / 23.0 + 0.6).r - 0.5;
      float on = ${r === 'schlei' || r === 'denmark' ? 'smoothstep(26.0, 22.0, length(max(vec2(abs(a) - 385.0, abs(w - 17.0) - 42.0), 0.0)) + 14.0 * n1 + 5.0 * n3)' : 'smoothstep(44.0, 14.0, length(max(vec2(abs(a) - 385.0, abs(w - 17.0) - 42.0), 0.0)) + 46.0 * n1 + 26.0 * n2)'} * smoothstep(1.6, 3.2, vWp.y); if (on <= 0.0) continue; all = max(all, on);
      float wob = 1.3 * n2 + 0.5 * n3, mow = max(cv(max(abs(w) - 19.5, abs(a) - 354.0) + wob, ww + 0.35), cv(max(abs(w - 31.0) - 17.0, abs(a + 60.0) - 165.0) + wob * 1.6, ww + 0.5));
      vec3 g, G2; vec4 n; ground(vWp.xz, ${GRASS[r][0].toFixed(1)}, SIZE[${GRASS[r][0]}], far, g, n); ${GRASS[r][3] ? '' : 'g = mix(g, vec3(dot(g, vec3(0.3, 0.6, 0.1))) * vec3(1.0, 1.06, 0.6), 0.35);'}
      // Long grass, seeding in tufts; the mower's bands lie one with the light, one against it.
      vec3 tall = g * vec3(${GRASS[r][2]}) * (0.95 + 0.2 * n2 + 0.7 * n3), cut = g * vec3(${GRASS[r][1]}) * (1.08 + 0.3 * n1 + 0.2 * n3); float bnd = abs(w) < 19.5 ? w : a, bw = abs(w) < 19.5 ? ww : wa;
      cut *= 1.0 + ${GRASS[r][3] ? '0.03' : '0.11'} * clamp(sin(bnd * 0.8055) * 3.9 / max(1.0, bw * 2.0), -1.0, 1.0) * smoothstep(5.0, 2.0, bw);
      // Wheels have worn the places where everybody touches down, and the way to the hangar.
      float worn = smoothstep(0.62, 1.05, exp(-w * w / 22.0) * smoothstep(330.0, 290.0, abs(a)) * smoothstep(120.0, 220.0, abs(a)) + exp(-pow(a + 170.0 + 3.0 * n1, 2.0) / 9.0) * step(0.0, w) * smoothstep(46.0, 30.0, w) * 0.9 + n2 * 0.9 + n3 * 0.5); cut = mix(cut, g * vec3(${GRASS[r][3] ? '0.9' : '1.45, 1.15, 0.85'}), worn * 0.6);
      g = mix(tall, cut, mow);
      // Chalk: a board every fifty metres, corners, the landing circle and its T.
      float e = abs(w) - 18.4, m50 = mod(a + 25.0, 50.0) - 25.0, ends = abs(a) - 350.0, fat = 0.5 + 0.22 * min(3.0, max(wa, ww)), chalk = step(abs(a), 352.0) * bar(m50, 1.7 + fat, wa) * bar(e, fat, ww);
      chalk = max(chalk, bar(ends, fat, wa) * bar(abs(w) - 13.5, 5.4, ww)); chalk = max(chalk, bar(e, fat, ww) * bar(ends + 4.5, 5.0, wa));
      vec2 q = vec2(a - ${CIRCLE[0].toFixed(1)}, w - ${CIRCLE[1].toFixed(1)}); float l = length(q), wl = (abs(q.x) * wa + abs(q.y) * ww) / max(l, 1.0); chalk = max(chalk, bar(l - 11.5, 0.1 + fat, max(wl, 1e-3))); q.x *= uTee[i]; chalk = max(chalk, max(bar(q.x + 0.5, 4.5, wa) * bar(q.y, 0.2 + fat, ww), bar(q.x - 4.6, 0.2 + fat, wa) * bar(q.y, 3.6, ww)));
      g = mix(g, vec3(${GRASS[r][3] ?? '0.8, 0.8, 0.76'}) * (0.9 + 0.3 * n3), chalk * 0.93);
      c = mix(c, g, on); T = mix(T, vec3(n.x, 0.0, -n.y) * mix(1.1, 0.55, mow) * (1.0 - 0.7 * chalk), on); rough = mix(rough, 0.95, on);
    } return all; }`;

const WHITE = skin(0xe9e8e2), RED = skin(0xc8371f), STEEL = skin(0x9ea6a8), RUBBER = skin(0x1b1c1e), DARK = skin(0x22262a), COVER = skin(0xdfe2e4);

/** A glider with nobody in her, a few hundred corners, one wing on the grass. Local frame: x forward. */
function parked(b: Builder, accent: number) {
  const bank = 0.135, c = Math.cos(bank), s = Math.sin(bank), at = (x: number, y: number, z: number): P3 => [x, y * c - z * s + x * 0.095, y * s + z * c], own = skin(accent), xs = [G.tail, -5.2, -4, -2.6, -1.4, -0.4, 0.4, 1.1, 1.7, 2.2, 2.55, G.nose];
  b.patch(xs.map((x) => { const q = BODY.sect(Math.min(x, G.nose - 0.004)); return Array.from({ length: 15 }, (_, i) => { const a = (i / 14) * Math.PI * 2 - Math.PI / 2, y = lerp(q.b, q.t, (Math.sin(a) + 1) / 2); return at(x, y, Math.cos(a) * q.w); }); }), (i, j) => (xs[i] > G.canopy.x0 && xs[i] < G.canopy.x1 && j > 4 && j < 10 ? COVER : WHITE), true);
  const zs = [0.2, 2, 4.5, 6.6, 8, 8.55, 9]; for (const g of [-1, 1]) {
    const rows = zs.map((z) => { const [le, ch] = G.plan(z), y = G.wing.y + z * G.wing.dihedral - 0.02; return [0, 0.08, 0.35, 1, 0.35, 0.08, 0].map((u, i) => at(le - u * ch, y + (i < 3 ? 1 : i > 3 ? -0.45 : 0) * [0, 0.05, 0.075, 0][Math.min(i, 6 - i)] * ch, g * z)); }); b.patch(rows, (i) => (zs[i] > 7.9 ? own : WHITE), g < 0);
    const [le, ch] = G.plan(8.9), y = G.wing.y + 9 * G.wing.dihedral, v = [at(le - 0.05, y, g * 9), at(le - ch, y, g * 9), at(le - ch - 0.18, y + 0.46, g * 9.12), at(le - 0.22, y + 0.46, g * 9.12)]; b.quad(v[0], v[1], v[2], v[3], own); b.quad(v[3], v[2], v[1], v[0], own);
    b.patch([0, 0.75, 1.45].map((z) => [0, 0.3, 1, 0.3, 0].map((u, i) => at(-4.98 - z * 0.12 - u * lerp(0.62, 0.36, z / 1.45), G.top - 0.05 + [0, 0.035, 0, -0.035, 0][i], g * z))), WHITE, g < 0);
  }
  const f = [at(-4.6, 0.75, 0), at(-5.72, 0.72, 0), at(-5.78, G.top - 0.05, 0), at(-5.0, G.top - 0.05, 0)]; for (const o of [0.045, -0.045]) { const p = f.map(([x, y, z]): P3 => [x, y, z + o]); if (o < 0) p.reverse(); b.quad(p[1], p[0], p[3], p[2], WHITE); }
  b.beam([-5.5, 1.0, 0.05], [-5.5, 1.6, 0], 0.3, own, 0.06); b.sub(G.wheel.x, 0, Math.PI / 2, () => b.beam([-0.07, G.wheel.r, 0], [0.07, G.wheel.r, 0], 0.34, RUBBER)); // The wing that lies on the grass rests on a tyre.
  b.lathe(-0.4, -0.02, 8.1, [[0.18, 0], [0.33, 0.02], [0.33, 0.2], [0.18, 0.22]], RUBBER, 12);
}
/** Long box that a glider travels in. */
function trailer(b: Builder, accent: number) {
  const L = 9.6, W = 0.75, H = 1.5, own = skin(accent), n = 8, ring = (x: number, k: number): P3[] => Array.from({ length: n * 2 + 1 }, (_, i) => { const a = (i / (n * 2)) * Math.PI; return [x, 0.42 + (H * k) * Math.pow(Math.sin(a), 0.45), Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), 0.45) * W * lerp(0.8, 1, k)]; });
  const rows = [[-L / 2, 0.75], [-L / 2 + 0.05, 0.86], [L / 2 - 1.6, 1], [L / 2 - 0.1, 0.8], [L / 2, 0.66]].map(([x, k]) => ring(x, k)); b.patch(rows, (i, j) => (i >= 1 && i < 3 && (j === 2 || j === n * 2 - 2) ? own : WHITE), true); for (const [r, s] of [[rows[0], 1], [rows[4], -1]] as const) for (let i = 0; i < n * 2; i++) { const m: P3 = [r[0][0], 0.42, 0]; if (s > 0) b.tri(m, r[i], r[i + 1], WHITE); else b.tri(m, r[i + 1], r[i], WHITE); }
  b.box(0, 0.34, 0, L, 0.1, W * 1.6, DARK); for (const x of [-0.75, 0.05]) for (const z of [-1, 1]) { b.beam([x, 0.3, z * 0.72], [x, 0.3, z * 0.9], 0.58, RUBBER); b.box(x, 0.6, z * 0.84, 0.72, 0.05, 0.24, DARK); } b.beam([L / 2, 0.4, 0], [L / 2 + 1.5, 0.42, 0], 0.09, STEEL); b.post(L / 2 + 1.3, 0, 0, 0.5, 0.03, STEEL);
}
/** Hangar with one leaf of its door pushed aside, `w` along the front, front towards +z. */
function hangar(b: Builder, roof: number) {
  const w = 24, d = 15, h = 4.4, rise = 2.3, wall = skin(0x5f6f69, BOARDS); gabled(b, { w, d, h, rise, wall, roof: skin(roof, METAL), trim: 0xe9e8e2, over: 0.4, foot: 1.6 });
  const f = side(b, 0, w, d); f.plate(0, 0.02, 20.4, 3.75, DARK, 0.03); for (const [u, k] of [[-7.65, 0], [-2.55, 1], [6.9, 0], [8.6, 1]] as const) { f.plate(u, 0.02, 5.05, 3.7, skin(0xc5cbc7, BOARDS), 0.12 + k * 0.1); f.plate(u, 2.3, 4.4, 0.7, skin(0x8fa3ab), 0.13 + k * 0.1); }
  b.box(0, 3.72, d / 2 + 0.22, 21, 0.24, 0.4, STEEL); b.box(0, -0.5, d / 2 + 2.1, 21, 0.56, 4.2, skin(0xa5a196, STONE)); for (const i of [1, 3]) for (const u of [-4, 0, 4]) side(b, i, w, d).win(u, 1.7, 1.9, 1.0, 0xe9e8e2, 3, 1);
}
/** The hut where flights are written down: a room, a porch, a bench in the sun. */
function hut(b: Builder, wall: number, roof: number) {
  const w = 8, d = 5; gabled(b, { w, d, h: 2.6, rise: 1.5, wall: skin(wall, BOARDS), roof: skin(roof, SLATE), trim: 0xe9e8e2, over: 0.45, foot: 1.2 }); const f = side(b, 0, w, d); f.win(-2.2, 0.9, 1.9, 1.1, 0xe9e8e2, 3, 2); f.win(2.3, 0.9, 1.9, 1.1, 0xe9e8e2, 3, 2); f.plate(0, 0.02, 0.95, 2.05, skin(0x37506a, BOARDS), 0.04); side(b, 1, w, d).win(0, 0.95, 1.4, 1.05, 0xe9e8e2, 2, 2); side(b, 3, w, d).win(0, 0.95, 1.4, 1.05, 0xe9e8e2, 2, 2);
  b.box(0, -0.7, d / 2 + 1.3, w + 0.4, 0.78, 2.6, skin(0x9a8b74, BOARDS)); for (const x of [-3, 3]) { b.box(x, 0.45, d / 2 + 0.55, 1.7, 0.06, 0.4, skin(0x8a6f4c)); for (const q of [-0.7, 0.7]) b.box(x + q, 0.08, d / 2 + 0.55, 0.06, 0.38, 0.36, DARK); }
}

const RINGS = 11, SEG = 12, LONG = 3.6;
interface Sock { s: Airstrip; x: number; y: number; z: number; mesh: THREE.Mesh; from: number; lift: number; k: number }
/** What stands on the grass airfields. The grass itself is painted by the ground. */
export class Airfields {
  readonly root = new THREE.Group(); private readonly socks: Sock[] = []; private readonly fields: THREE.Mesh[] = []; private readonly o: WindSample = { x: 0, z: 0, speed: 0, from: 0 }; private last = 0;
  constructor(l: readonly Airstrip[], region: RegionId, paint: THREE.Material, high: boolean, tops: Tops) {
    const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }); if (!l.length) return;
    l.forEach((s, k) => {
      const b = new Builder(), ry = Math.PI / 2 - s.h, put = (along: number, across: number, turn: number, f: () => void, lift = 0) => { const p = spot(s, along, across); b.at(p.x, s.y + s.slope * along + lift, p.z, ry + turn); f(); };
      const front = s.side > 0 ? Math.PI : 0, roof = { sweden: 0x7c3a2c, norway: 0x4d5458, denmark: 0x5b6a63, schlei: 0x5b6a63, caribbean: 0xa8493a, mediterranean: 0x9c5a40, ...seen('roof') }[region], wall = { sweden: 0x7c2a1e, norway: 0x8a2f22, denmark: 0xd9d4c4, schlei: 0x55685a, caribbean: 0xd8c27a, mediterranean: 0xd9cdb0, ...seen('wall') }[region], own = [0x2467a8, 0xc8371f, 0x2f7d4f][k];
      put(HANGAR[0], HANGAR[1], front, () => hangar(b, roof)); put(HANGAR[0] + 30, HANGAR[1] - 1, front, () => hut(b, wall, roof));
      put(HANGAR[0] + 58, HANGAR[1] - 8, 0.35 * s.side, () => parked(b, own), 0.02); put(HANGAR[0] - 22, HANGAR[1] - 2, 0.08, () => trailer(b, own)); put(HANGAR[0] - 23, HANGAR[1] + 2.4, 0.05, () => trailer(b, [0xc8371f, 0x2f7d4f, 0x2467a8][k]));
      // Edge boards like little roofs, so that they show from the ground too.
      for (let a = -350; a <= 350; a += 50) for (const q of [-1, 1]) put(a, q * 18.4, 0, () => { const end = Math.abs(a) === 350, c = end ? RED : WHITE, t: P3 = [2, 0.4, 0], u: P3 = [-2, 0.4, 0]; b.quad([-2, -0.05, 0.42], [2, -0.05, 0.42], t, u, c); b.quad([2, -0.05, -0.42], [-2, -0.05, -0.42], u, t, c); b.tri([2, -0.05, 0.42], [2, -0.05, -0.42], t, c); b.tri([-2, -0.05, -0.42], [-2, -0.05, 0.42], u, c); });
      const m = spot(s, ...SOCK), y = s.y + s.slope * SOCK[0]; b.at(m.x, y, m.z); b.lathe(0, 0, 0, [[0.075, -0.6], [0.075, 3.4], [0.05, 3.42], [0.045, 7.1], [0, 7.12]], (i) => (i < 1 ? RED : WHITE), 8); b.box(0, -0.4, 0, 0.8, 0.5, 0.8, skin(0xa5a196, STONE));
      const mesh = b.mesh(paint)!; mesh.receiveShadow = high; mesh.castShadow = high; tops.add(mesh.geometry); this.root.add(mesh); this.fields.push(mesh); mesh.geometry.computeBoundingSphere();
      const g = new THREE.BufferGeometry(), n = RINGS * (SEG + 1), col = new Float32Array(n * 3), idx: number[] = [], A = new THREE.Color(0xf0591a), B = new THREE.Color(0xf2f0ea); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
      // Rings come in pairs, so that the bands have sharp edges.
      for (let i = 0; i < RINGS; i++) for (let j = 0; j <= SEG; j++) (Math.floor(i / 2) % 2 ? B : A).toArray(col, (i * (SEG + 1) + j) * 3); for (let i = 0; i < RINGS - 1; i++) for (let j = 0; j < SEG; j++) { const a = i * (SEG + 1) + j; idx.push(a, a + SEG + 1, a + 1, a + 1, a + SEG + 1, a + SEG + 2); }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx); g.boundingSphere = new THREE.Sphere(V(0, -1, 0), 5); const sock = new THREE.Mesh(g, cloth); sock.position.set(m.x, y + 6.95, m.z); sock.castShadow = high; this.root.add(sock); this.socks.push({ s, x: m.x, y: y + 6.95, z: m.z, mesh: sock, from: 0, lift: 0.5, k });
    });
  }
  /** Cloth hangs until the wind fills it: flat out at fourteen knots, swinging with every gust. */
  update(t: number, cam: THREE.Vector3, env: Env) {
    const dt = clamp(t - this.last, 0, 0.1); this.last = t;
    for (const q of this.socks) {
      const d = Math.hypot(cam.x - q.x, cam.y - q.y, cam.z - q.z); this.fields[q.k].visible = d < 7000; q.mesh.visible = d < 4500; if (!q.mesh.visible) continue;
      const w = env.wind(q.x, q.z, this.o), sp = Math.hypot(w.x, w.z), full = smooth(0, 7, sp), turn = Math.atan2(w.x, -w.z), first = q.from === 0; let e = turn - q.from; e = Math.atan2(Math.sin(e), Math.cos(e)); q.from += first ? e : e * Math.min(1, dt * (0.3 + sp * 0.2)); q.lift += (full - q.lift) * (first ? 1 : Math.min(1, dt * 1.6));
      const along = Math.cos(q.from - q.s.h); if (Math.abs(along) > 0.12) TEE.value[q.k] = along > 0 ? -1 : 1; if (d > 2500 && !first) continue;
      const p = q.mesh.geometry.attributes.position as THREE.BufferAttribute, N = q.mesh.geometry.attributes.normal as THREE.BufferAttribute; let x = 0.12, y = 0, pit = lerp(-1.15, -0.03, q.lift); const step = LONG / (RINGS - 1) * 2, yaw = q.from + Math.sin(t * 1.3 + q.k) * 0.07 + Math.sin(t * 3.1) * 0.03, fx = Math.sin(yaw), fz = -Math.cos(yaw);
      for (let i = 0; i < RINGS; i++) {
        // The half of the sock behind the last filled band falls first.
        const u = Math.floor((i + 1) / 2) / ((RINGS - 1) / 2), bend = lerp(-1.5, -0.04, smooth(u * 0.4 - 0.15, u * 0.4 + 0.4, q.lift)) + Math.sin(t * (5 + sp * 0.5) - u * 5) * 0.09 * u; if (i % 2) { pit = bend; x += Math.cos(pit) * step; y += Math.sin(pit) * step; }
        const r = lerp(0.42, 0.2, u) * lerp(0.72, 1, smooth(u - 0.3, u + 0.2, q.lift + 0.25)), cp = Math.cos(pit), sp2 = Math.sin(pit); for (let j = 0; j <= SEG; j++) { const a = (j / SEG) * Math.PI * 2, up = Math.cos(a), sd = Math.sin(a), k = i * (SEG + 1) + j, h = -sp2 * up * r; p.setXYZ(k, (x + h) * fx - sd * r * fz, y + cp * up * r, (x + h) * fz + sd * r * fx); N.setXYZ(k, -sp2 * up * fx - sd * fz, cp * up, -sp2 * up * fz + sd * fx); }
      }
      p.needsUpdate = N.needsUpdate = true;
    }
  }
}
