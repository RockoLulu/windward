import * as THREE from 'three';
import { mulberry } from '../sim/math.ts';
import { quality } from './assets.ts';
import { V } from './boatParts.ts';

/** Deck hardware and cordage. Everything fixed to a boat ends up in one geometry with a finish per part, everything that moves in one rope mesh. */

/** Colour, roughness, metalness, and for rope the tracer woven into the cover (1 navy, 2 red, 3 green, 4 black). */
export interface Finish { c: number; r: number; m: number; t?: number }
export const CHROME: Finish = { c: 0xe2e6e8, r: 0.17, m: 1 }, SATIN: Finish = { c: 0x9aa1a7, r: 0.42, m: 0.9 }, BLACK: Finish = { c: 0x16181b, r: 0.45, m: 0 }, GREY: Finish = { c: 0x43484e, r: 0.5, m: 0.1 }, RED: Finish = { c: 0xb3222a, r: 0.45, m: 0 }, WEB: Finish = { c: 0x1b1d21, r: 0.95, m: 0 }, WOOD: Finish = { c: 0x7a4d2a, r: 0.55, m: 0 }, GEL: Finish = { c: 0xeeeee8, r: 0.35, m: 0 }, SMOKE: Finish = { c: 0x0c1116, r: 0.08, m: 0 };
export const rope = (c: number, t = 0): Finish => ({ c, r: 0.92, m: 0, t });
export const SHEET = rope(0xe4dfcf, 1), JIBSHEET = rope(0xe4dfcf, 2), HAL = [rope(0xe6e2d6, 1), rope(0xe6e2d6, 3), rope(0xe6e2d6, 2), rope(0xe6e2d6, 4)], LINE = [rope(0x9c1f28), rope(0x1f4d92), rope(0x2a2d31), rope(0x3d7a45)], DYNEEMA = rope(0x8d9296);

let mat: THREE.MeshStandardMaterial | null = null;
export function hardwareMaterial(): THREE.MeshStandardMaterial {
  if (mat) return mat; const m = mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = 'attribute vec3 aFin; varying vec3 vFin; varying vec2 vRp;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFin = aFin; vRp = uv;');
    s.fragmentShader = 'varying vec3 vFin; varying vec2 vRp;\n' + s.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vFin.z > 0.5) { vec2 p = vec2(vRp.x * 8.0, vRp.y); float k = smoothstep(1.1, 0.35, fwidth(p.y)); vec2 q = vec2(p.x + p.y, p.x - p.y), f = fract(q) - 0.5; float w = abs(f.x) * abs(f.y) * 4.0, tr = floor(vFin.z - 0.5);
          vec3 tc = tr < 0.5 ? diffuseColor.rgb : tr < 1.5 ? vec3(0.02, 0.06, 0.26) : tr < 2.5 ? vec3(0.42, 0.02, 0.03) : tr < 3.5 ? vec3(0.02, 0.24, 0.08) : vec3(0.02);
          float on = step(0.72, fract(q.x * 0.25)); diffuseColor.rgb = mix(diffuseColor.rgb, tc, on * mix(0.28, 1.0, k)); diffuseColor.rgb *= 1.0 - k * 0.6 * smoothstep(0.35, 0.95, w); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFin.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFin.y;');
  };
  m.customProgramCacheKey = () => 'hardware'; return m;
}

const _c = new THREE.Color(), hi = () => quality.high;
/** Frame with y along `up` and z as near `axis` as it gets. */
function frame(at: THREE.Vector3, up: THREE.Vector3, axis: THREE.Vector3) { const y = up.clone().normalize(), x = new THREE.Vector3().crossVectors(y, axis); if (x.lengthSq() < 1e-6) x.crossVectors(y, V(1, 0, 0.01)); x.normalize(); return new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)).setPosition(at); }
const Y = V(0, 1, 0), Z = V(0, 0, 1);

export class Hardware {
  private readonly pos: number[] = []; private readonly nor: number[] = []; private readonly col: number[] = []; private readonly fin: number[] = []; private readonly uv: number[] = []; private readonly idx: number[] = [];
  private readonly rnd = mulberry(77);
  /** Height of the deck at a point, for everything that lies on it. */
  private readonly deck: (x: number, z: number) => number;
  constructor(deck: (x: number, z: number) => number = () => 0) { this.deck = deck; }
  on(x: number, z: number, lift = 0) { return V(x, this.deck(x, z) + lift, z); }

  put(g: THREE.BufferGeometry, f: Finish, m?: THREE.Matrix4) {
    if (m) g.applyMatrix4(m); const p = g.attributes.position, n = g.attributes.normal, b = this.pos.length / 3; _c.setHex(f.c);
    for (let i = 0; i < p.count; i++) { this.pos.push(p.getX(i), p.getY(i), p.getZ(i)); this.nor.push(n.getX(i), n.getY(i), n.getZ(i)); this.col.push(_c.r, _c.g, _c.b); this.fin.push(f.r, f.m, 0); this.uv.push(0, 0); }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.idx.push(b + g.index.getX(i)); else for (let i = 0; i < p.count; i++) this.idx.push(b + i);
    g.dispose(); return this;
  }
  box(w: number, h: number, d: number, f: Finish, m: THREE.Matrix4, x = 0, y = 0, z = 0) { return this.put(new THREE.BoxGeometry(w, h, d).translate(x, y, z), f, m); }
  rod(a: THREE.Vector3, b: THREE.Vector3, r: number, f: Finish, r2 = r, seg = hi() ? 10 : 6) { const d = b.clone().sub(a), L = d.length(); return this.put(new THREE.CylinderGeometry(r2, r, L, seg, 1).translate(0, L / 2, 0), f, frame(a, d, Z)); }
  /** Rope through points; `bend` rounds the corners. */
  rope(p: THREE.Vector3[], r: number, f: Finish, bend = true) {
    let q = p; if (bend && p.length > 2) q = new THREE.CatmullRomCurve3(p, false, 'centripetal').getPoints((p.length - 1) * (hi() ? 5 : 3));
    const sides = hi() ? 6 : 4, b = this.pos.length / 3, T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(); let along = 0; _c.setHex(f.c); N.set(0, 1, 0);
    for (let i = 0; i < q.length; i++) {
      T.copy(q[Math.min(q.length - 1, i + 1)]).sub(q[Math.max(0, i - 1)]).normalize(); N.addScaledVector(T, -N.dot(T)); if (N.lengthSq() < 1e-4) N.set(T.y, -T.x, 0.3).addScaledVector(T, -N.dot(T)); N.normalize(); B.crossVectors(T, N); if (i) along += q[i].distanceTo(q[i - 1]);
      for (let j = 0; j <= sides; j++) { const a = (j / sides) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), nx = N.x * c + B.x * s, ny = N.y * c + B.y * s, nz = N.z * c + B.z * s; this.pos.push(q[i].x + nx * r, q[i].y + ny * r, q[i].z + nz * r); this.nor.push(nx, ny, nz); this.col.push(_c.r, _c.g, _c.b); this.fin.push(f.r, f.m, 1 + (f.t ?? 0)); this.uv.push(j / sides, along / (r * 1.6)); }
    }
    for (let i = 0; i < q.length - 1; i++) for (let j = 0; j < sides; j++) { const a = b + i * (sides + 1) + j, c = a + sides + 1; this.idx.push(a, a + 1, c, c, a + 1, c + 1); }
    return this;
  }
  /** Rope lying on the deck through the given points, following camber. */
  lay(p: [number, number][], r: number, f: Finish, lift = r) {
    const q: THREE.Vector3[] = []; for (let i = 0; i < p.length - 1; i++) { const n = Math.max(1, Math.ceil(Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) / 0.35)); for (let k = 0; k < n; k++) q.push(this.on(p[i][0] + ((p[i + 1][0] - p[i][0]) * k) / n, p[i][1] + ((p[i + 1][1] - p[i][1]) * k) / n, lift)); }
    q.push(this.on(...p[p.length - 1], lift)); return this.rope(q, r, f, false);
  }

  /** Self-tailing winch. With `line`, three turns on the drum: led in from `from`, tail to `to`. Returns the height of the top. */
  winch(at: THREE.Vector3, r: number, o: { line?: Finish; rr?: number; from?: THREE.Vector3; to?: THREE.Vector3[]; handle?: number } = {}) {
    const n = hi() ? 26 : 14, L = (p: [number, number][], f: Finish) => this.put(new THREE.LatheGeometry(p.map(([a, b]) => new THREE.Vector2(a * r, b * r)), n), f, new THREE.Matrix4().setPosition(at));
    L([[1.32, 0], [1.32, 0.1], [1.26, 0.16], [1.12, 0.2], [1.08, 0.34], [0.9, 0.42]], CHROME); L([[0.9, 0.42], [0.8, 0.6], [0.78, 0.95], [0.82, 1.2], [0.94, 1.32]], GREY);
    L([[0.94, 1.32], [1.1, 1.38], [1.12, 1.46], [0.9, 1.52]], CHROME); L([[0.9, 1.52], [0.86, 1.58], [0.9, 1.64]], BLACK); L([[0.9, 1.64], [1.12, 1.7], [1.1, 1.8], [0.98, 1.88], [0.5, 1.92], [0.3, 1.92], [0.27, 1.86], [0.25, 1.7], [0, 1.7]], CHROME);
    // Feeder arm that lifts the rope into the jaws.
    const F = frame(at, Y, V(Math.sin(0.7), 0, Math.cos(0.7))); this.box(r * 0.5, r * 0.09, r * 0.26, CHROME, F, r * 1.02, r * 1.52, 0); this.box(r * 0.09, r * 0.4, r * 0.26, CHROME, F, r * 1.22, r * 1.36, 0);
    if (o.line) {
      const rr = o.rr ?? r * 0.11, R = r * 0.86 + rr, a0 = o.from ? Math.atan2(o.from.z - at.z, o.from.x - at.x) + Math.PI / 2 : 0, p: THREE.Vector3[] = [], st = hi() ? 14 : 9, turns = 3.2; if (o.from) p.push(o.from.clone());
      for (let i = 0; i <= st * turns; i++) { const a = a0 + (i / st) * Math.PI * 2; p.push(V(at.x + Math.cos(a) * R, at.y + r * 0.56 + (i / st) * rr * 2.05, at.z + Math.sin(a) * R)); }
      const e = a0 + turns * Math.PI * 2; for (let i = 1; i < 7; i++) { const a = e + (i / 7) * 2.6; p.push(V(at.x + Math.cos(a) * r * 1.02, at.y + r * (1.25 + 0.33 * Math.min(1, i / 3)), at.z + Math.sin(a) * r * 1.02)); }
      if (o.to) p.push(...o.to); this.rope(p, rr, o.line, false);
    }
    if (o.handle !== undefined) { const c = Math.cos(o.handle), s = Math.sin(o.handle), t = at.y + r * 1.92, e = V(at.x + c * 0.25, t + 0.03, at.z + s * 0.25); this.rod(V(at.x, t, at.z), V(at.x, t + 0.04, at.z), 0.02, CHROME); this.rod(V(at.x, t + 0.03, at.z), e, 0.013, CHROME, 0.01); this.rod(e, V(e.x, e.y + 0.13, e.z), 0.019, BLACK, 0.021); }
    return this;
  }

  /** Ball-bearing block: `up` points to what it hangs from, the sheave turns about `axis`. */
  block(at: THREE.Vector3, r: number, up = Y, axis = Z, o: { double?: boolean; ring?: boolean } = {}) {
    const M = frame(at, up, axis), n = hi() ? 18 : 10, cyl = (rr: number, w: number, z: number, f: Finish, rim = rr) => this.put(new THREE.CylinderGeometry(rr, rim, w, n).rotateX(Math.PI / 2).translate(0, 0, z), f, M);
    for (const z of o.double ? [-r * 0.36, r * 0.36] : [0]) {
      // Grooved sheave between two cheeks.
      cyl(r * 0.8, r * 0.18, z - r * 0.09, SATIN, r * 0.98); cyl(r * 0.98, r * 0.18, z + r * 0.09, SATIN, r * 0.8);
      for (const q of [-1, 1]) { cyl(r * 0.78, r * 0.09, z + q * r * 0.26, BLACK); cyl(r * 0.3, r * 0.06, z + q * r * 0.32, CHROME); this.box(r * 0.46, r * 1.32, r * 0.09, BLACK, M, 0, r * 0.62, z + q * r * 0.26); }
    }
    const w = r * (o.double ? 1.36 : 0.62); this.box(r * 0.46, r * 0.26, w, BLACK, M, 0, r * 1.24, 0);
    if (o.ring !== false) this.put(new THREE.TorusGeometry(r * 0.3, r * 0.085, 5, 12).translate(0, r * 1.6, 0), CHROME, M);
    return this;
  }
  /** Block standing on deck on a spring, sheave facing `axis`. Returns the height of its sheave above the deck. */
  standup(at: THREE.Vector3, r: number, axis = Z, double = false) {
    this.put(new THREE.CylinderGeometry(r * 0.75, r * 0.85, r * 0.16, 14).translate(0, r * 0.08, 0), CHROME, new THREE.Matrix4().setPosition(at)); this.put(new THREE.CylinderGeometry(r * 0.34, r * 0.4, r * 0.7, 10).translate(0, r * 0.45, 0), GREY, new THREE.Matrix4().setPosition(at));
    this.block(V(at.x, at.y + r * 2.05, at.z), r, V(0, -1, 0), axis, { double, ring: false }); return r * 2.05;
  }
  /** Turning block lying flat, for lines that change direction on deck. */
  organiser(at: THREE.Vector3, n: number, pitch: number, r: number) {
    const M = new THREE.Matrix4().setPosition(at), w = pitch * (n - 1) + r * 2.5; for (const y of [0.006, r * 0.95]) this.box(r * 2.3, 0.008, w, y > 0.01 ? BLACK : SATIN, M, 0, y, 0);
    for (let i = 0; i < n; i++) { const z = (i - (n - 1) / 2) * pitch; this.put(new THREE.CylinderGeometry(r * 0.9, r * 0.9, r * 0.8, 12).translate(0, r * 0.48, z), GREY, M); this.put(new THREE.CylinderGeometry(r * 0.25, r * 0.25, 0.01, 8).translate(0, r * 0.95 + 0.008, z), CHROME, M); }
    return this;
  }
  /** Bank of rope clutches with their levers. */
  clutches(at: THREE.Vector3, n: number, pitch: number, k = 1) {
    const M = new THREE.Matrix4().setPosition(at); for (let i = 0; i < n; i++) {
      const z = (i - (n - 1) / 2) * pitch, w = pitch * 0.84, open = i === n - 1 && n > 2; this.box(0.17 * k, 0.045 * k, w, BLACK, M, 0, 0.0225 * k, z); this.box(0.1 * k, 0.022 * k, w * 0.94, GREY, M, -0.015 * k, 0.055 * k, z);
      const J = M.clone().multiply(new THREE.Matrix4().makeRotationZ(open ? -1.9 : -0.06).setPosition(0.045 * k, 0.07 * k, z)); this.box(0.14 * k, 0.014 * k, w * 0.66, open ? RED : SATIN, J, -0.07 * k, 0, 0);
    }
    return this;
  }
  /** Cam cleat with its fairlead; the line runs along x turned by `yaw`. */
  cam(at: THREE.Vector3, r: number, yaw = 0, f: Finish = RED) {
    const M = new THREE.Matrix4().makeRotationY(yaw).setPosition(at); this.box(r * 2.1, r * 0.4, r * 3.1, BLACK, M, 0, r * 0.2, 0);
    for (const q of [-1, 1]) { this.put(new THREE.CylinderGeometry(r * 0.62, r * 0.62, r * 0.7, 9).scale(1.15, 1, 0.85).translate(-r * 0.1, r * 0.75, q * r * 0.78), GREY, M); this.put(new THREE.CylinderGeometry(r * 0.2, r * 0.2, r * 0.8, 8).translate(-r * 0.1, r * 0.78, q * r * 0.9), CHROME, M); }
    this.put(new THREE.TorusGeometry(r * 0.75, r * 0.12, 5, 10, Math.PI).rotateY(Math.PI / 2).translate(r * 0.95, r * 0.4, 0), f, M); return this;
  }
  /** Horned mooring cleat. */
  cleat(at: THREE.Vector3, len: number, yaw = 0) {
    const M = new THREE.Matrix4().makeRotationY(yaw).setPosition(at), h = len * 0.24; for (const q of [-1, 1]) { this.put(new THREE.CylinderGeometry(len * 0.055, len * 0.09, h, 8).translate(q * len * 0.17, h / 2, 0), CHROME, M); this.put(new THREE.CylinderGeometry(len * 0.03, len * 0.065, len * 0.5, 8).rotateZ(-q * 1.48).translate(q * len * 0.25, h * 1.05, 0), CHROME, M); }
    return this;
  }
  /** T-track on deck between two points, with end stops and bolt heads. */
  track(a: THREE.Vector3, b: THREE.Vector3, w: number) {
    const d = b.clone().sub(a), L = d.length(), M = frame(a, d, Y), n = Math.min(hi() ? 24 : 0, Math.floor(L / 0.1)); this.box(w * 0.6, L, w * 0.5, SATIN, M, 0, L / 2, w * 0.25); this.box(w, L, w * 0.22, GREY, M, 0, L / 2, w * 0.56);
    for (let i = 0; i < n; i++) this.box(w * 0.34, w * 0.34, 0.002, BLACK, M, 0, ((i + 0.5) / n) * L, w * 0.675); for (const y of [0, L]) this.box(w * 1.5, w * 0.9, w * 1.1, BLACK, M, 0, y, w * 0.5); return this;
  }
  /** Car on a track: rides at `at`, `dir` along the track, with a stand-up block. */
  car(at: THREE.Vector3, dir: THREE.Vector3, w: number, r: number, axis = Z) { const M = frame(at, dir, Y); this.box(w * 1.9, w * 4.6, w * 0.8, BLACK, M, 0, 0, w * 0.7); this.box(w * 0.8, w * 1.2, w * 0.3, RED, M, 0, w * 1.4, w * 1.15); this.block(V(at.x, at.y + w + r * 1.6, at.z), r, V(0, -1, 0), axis, { ring: false }); return this; }
  padeye(at: THREE.Vector3, r: number, yaw = 0) { const M = new THREE.Matrix4().makeRotationY(yaw).setPosition(at); this.put(new THREE.CylinderGeometry(r * 1.3, r * 1.4, r * 0.25, 12).translate(0, r * 0.12, 0), CHROME, M); this.put(new THREE.TorusGeometry(r * 0.75, r * 0.2, 6, 12, Math.PI).translate(0, r * 0.15, 0), CHROME, M); return this; }
  /** Bottle screw at the foot of a stay. */
  turnbuckle(a: THREE.Vector3, to: THREE.Vector3, k: number) { const d = to.clone().sub(a).normalize(), at = (l: number) => a.clone().addScaledVector(d, l * k); this.rod(at(-0.02), at(0.07), 0.011 * k, CHROME); this.rod(at(0.06), at(0.24), 0.017 * k, CHROME, 0.017 * k); this.rod(at(0.23), at(0.34), 0.009 * k, SATIN); this.put(new THREE.SphereGeometry(0.022 * k, 8, 6), CHROME, new THREE.Matrix4().setPosition(at(-0.01))); return this; }
  /** Rope tail coiled down on deck. */
  coil(at: THREE.Vector3, R: number, r: number, f: Finish, turns = 5, lead?: THREE.Vector3) {
    const p: THREE.Vector3[] = [], n = hi() ? 12 : 8, k = 1 + this.rnd() * 0.3, a0 = this.rnd() * 6; if (lead) p.push(lead.clone());
    for (let i = 0; i <= turns * n; i++) { const a = a0 + (i / n) * Math.PI * 2, q = R * (0.72 + 0.28 * Math.sin(i * 0.61 + a0) + 0.1 * (this.rnd() - 0.5)), x = at.x + Math.cos(a) * q * k + 0.12 * R * Math.sin(i * 0.23), z = at.z + (Math.sin(a) * q) / k; p.push(V(x, at.y + r + (i / (turns * n)) * r * 2.6 + r * 0.7 * this.rnd(), z)); }
    return this.rope(p, r, f, false);
  }
  /** Coil made up and hung from a point. */
  hank(at: THREE.Vector3, len: number, r: number, f: Finish, out = Z) {
    const p: THREE.Vector3[] = [], n = hi() ? 12 : 8, side = new THREE.Vector3().crossVectors(Y, out).normalize(), turns = 5; for (let i = 0; i <= turns * n; i++) { const a = (i / n) * Math.PI * 2, j = Math.floor(i / n), w = len * (0.17 + 0.03 * Math.sin(j * 2.1)) * (1 - 0.45 * Math.cos(a)); p.push(at.clone().addScaledVector(Y, -len * 0.5 * (1 - Math.cos(a)) * (1 - 0.05 * j)).addScaledVector(side, Math.sin(a) * w).addScaledVector(out, r * (1 + j * 0.9))); }
    this.rope(p, r, f, false); const w: THREE.Vector3[] = []; for (let i = 0; i <= 4 * n; i++) { const a = (i / n) * Math.PI * 2; w.push(at.clone().addScaledVector(Y, -len * 0.2 - (i / n) * r * 1.9).addScaledVector(side, Math.cos(a) * len * 0.1).addScaledVector(out, r * 3 + Math.sin(a) * r * 3.6)); } return this.rope(w, r, f, false);
  }
  /** Lashing that zigzags between two edges. */
  lace(a0: THREE.Vector3, a1: THREE.Vector3, b0: THREE.Vector3, b1: THREE.Vector3, n: number, r: number, f: Finish) { const p: THREE.Vector3[] = []; for (let i = 0; i <= n; i++) p.push(i % 2 ? b0.clone().lerp(b1, i / n) : a0.clone().lerp(a1, i / n)); return this.rope(p, r, f, false); }

  build() {
    const g = new THREE.BufferGeometry(); for (const [n, a, k] of [['position', this.pos, 3], ['normal', this.nor, 3], ['color', this.col, 3], ['aFin', this.fin, 3], ['uv', this.uv, 2]] as const) g.setAttribute(n, new THREE.Float32BufferAttribute(a, k)); g.setIndex(this.idx); return g;
  }
}

/** All lines on a boat that move, in one draw call. */
const ring = (n: number) => Array.from({ length: n + 1 }, (_, j) => [Math.cos((j / n) * Math.PI * 2), Math.sin((j / n) * Math.PI * 2)] as const);
export class Ropes {
  readonly mesh: THREE.Mesh; private readonly at: Record<string, { o: number; n: number; r: number; on: boolean }> = {}; private readonly sides = quality.high ? 6 : 4; private readonly ring = ring(this.sides);
  private readonly pos: Float32Array; private readonly nor: Float32Array; private readonly uv: Float32Array; private readonly geo = new THREE.BufferGeometry();
  private readonly T = new THREE.Vector3(); private readonly N = new THREE.Vector3(); private readonly B = new THREE.Vector3(); private readonly p = new THREE.Vector3(); private readonly q = new THREE.Vector3(); private readonly m = new THREE.Vector3();
  /** `n` is the number of straight pieces: 1 for a taut line, more for one that hangs. */
  constructor(list: { id: string; r: number; f: Finish; n?: number }[]) {
    const S = this.sides + 1, col: number[] = [], fin: number[] = [], idx: number[] = []; let o = 0;
    for (const { id, r, f, n: want = 1 } of list) {
      const n = quality.high || want < 4 ? want : Math.ceil(want / 2);
      this.at[id] = { o, n, r, on: false }; _c.setHex(f.c); const rp = f.t !== undefined; for (let i = 0; i <= n; i++) for (let j = 0; j < S; j++) { col.push(_c.r, _c.g, _c.b); fin.push(f.r, f.m, rp ? 1 + f.t! : 0); }
      for (let i = 0; i < n; i++) for (let j = 0; j < S - 1; j++) { const a = o + i * S + j, b = a + S; idx.push(a, a + 1, b, b, a + 1, b + 1); } o += (n + 1) * S;
    }
    this.pos = new Float32Array(o * 3); this.nor = new Float32Array(o * 3); this.uv = new Float32Array(o * 2); const G = this.geo;
    for (const [n, a, k] of [['position', this.pos, 3], ['normal', this.nor, 3], ['uv', this.uv, 2]] as const) G.setAttribute(n, new THREE.BufferAttribute(a, k).setUsage(THREE.DynamicDrawUsage)); G.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); G.setAttribute('aFin', new THREE.Float32BufferAttribute(fin, 3)); G.setIndex(idx);
    this.mesh = new THREE.Mesh(G, hardwareMaterial()); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.userData.common = true;
  }
  hide(id: string) { const e = this.at[id]; if (!e?.on) return; e.on = false; this.pos.fill(0, e.o * 3, (e.o + (e.n + 1) * (this.sides + 1)) * 3); }
  /** From a to b, hanging `sag` metres in the middle, or passing through `via`. */
  set(id: string, a: THREE.Vector3, b: THREE.Vector3, sag = 0, via?: THREE.Vector3) {
    const e = this.at[id]; if (!e) return; e.on = true; const { T, N, B, p, q, m } = this, S = this.sides, point = (t: number, o: THREE.Vector3) => { if (via) { const u = 1 - t; m.copy(via).multiplyScalar(2).addScaledVector(a, -0.5).addScaledVector(b, -0.5); return o.copy(a).multiplyScalar(u * u).addScaledVector(m, 2 * u * t).addScaledVector(b, t * t); } o.lerpVectors(a, b, t); o.y -= sag * 4 * t * (1 - t); return o; };
    N.set(0, 1, 0); let along = 0; for (let i = 0, k = e.o; i <= e.n; i++) {
      const t = i / e.n; point(Math.min(1, t + 0.5 / e.n), T); T.sub(point(Math.max(0, t - 0.5 / e.n), p)).normalize(); N.addScaledVector(T, -N.dot(T)); if (N.lengthSq() < 1e-3) N.set(1, 0, 0.2).addScaledVector(T, -(T.x + 0.2 * T.z)); N.normalize(); B.crossVectors(T, N); point(t, p); if (i) along += p.distanceTo(q); q.copy(p);
      for (let j = 0; j <= S; j++, k++) { const c = this.ring[j][0], s = this.ring[j][1], x = N.x * c + B.x * s, y = N.y * c + B.y * s, z = N.z * c + B.z * s; this.pos[k * 3] = p.x + x * e.r; this.pos[k * 3 + 1] = p.y + y * e.r; this.pos[k * 3 + 2] = p.z + z * e.r; this.nor[k * 3] = x; this.nor[k * 3 + 1] = y; this.nor[k * 3 + 2] = z; this.uv[k * 2] = j / S; this.uv[k * 2 + 1] = along / (e.r * 1.6); }
    }
  }
  flush() { for (const k of ['position', 'normal', 'uv']) this.geo.attributes[k].needsUpdate = true; }
}
