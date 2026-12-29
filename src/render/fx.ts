import { FLOATS } from '../sim/boats.ts';
import type { Floatplane } from '../sim/floatplane.ts';
import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import type { Jet } from '../sim/jetski.ts';
import type { Motor } from '../sim/planing.ts';
import type { Twin } from '../sim/yacht.ts';
import type { Env } from '../sim/weather.ts';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { glowMaterial } from './assets.ts';
import { FOG_GLSL } from './glsl.ts';
import { V, box, merge, tube } from './boatParts.ts';
import { piercings } from './foilers.ts';
import type { Atmosphere } from './sky.ts';
import type { Course } from '../sim/race.ts';
import type { Guide } from '../sim/route.ts';

/** Rain streaks in a box that wraps around the camera. */
export class Rain {
  readonly mesh: THREE.LineSegments; private readonly u;
  constructor(atm: Atmosphere, n: number) {
    const p = new Float32Array(n * 6), e = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const x = Math.random(), y = Math.random(), z = Math.random(); p.set([x, y, z, x, y, z], i * 6); e[i * 2 + 1] = 1; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('e', new THREE.BufferAttribute(e, 1));
    this.u = { uT: { value: 0 }, uVel: { value: V(0, -9, 0) }, uAmt: { value: 0 }, uFogCol: atm.u.uFogCol };
    this.mesh = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false,
      vertexShader: `attribute float e; uniform float uT, uAmt; uniform vec3 uVel; varying float vA;
        void main(){ vec3 B = vec3(34.0, 22.0, 34.0); vec3 p = position * B + uVel * uT; p = mod(p - cameraPosition + B * 0.5, B) - B * 0.5 + cameraPosition;
        p -= uVel * e * 0.06; vA = (0.6 - 0.5 * e) * uAmt; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); if (fract(position.x * 91.7) > uAmt) gl_Position = vec4(2.0); }`,
      fragmentShader: `uniform vec3 uFogCol; varying float vA; void main(){ gl_FragColor = vec4(uFogCol * 1.7, vA * 0.8);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 30;
  }
  update(env: Env) {
    const r = env.now.rain; this.mesh.visible = r > 0.02; if (!this.mesh.visible) return;
    const w = env.now.wind * 0.75;
    // Bake velocity into time so a changing wind does not make drops jump.
    this.u.uVel.value.set(-Math.sin(env.meanFrom) * w, -9.5, Math.cos(env.meanFrom) * w); this.u.uT.value = performance.now() / 1000 % 1000; this.u.uAmt.value = r;
  }
}

/** Spray thrown by bows and slapping waves. */
export class Spray {
  readonly mesh: THREE.Points;
  private readonly N: number; private i = 0; private readonly rate: number;
  private readonly p: Float32Array; private readonly a: Float32Array; private readonly v: Float32Array; private readonly life: Float32Array;
  constructor(atm: Atmosphere, n: number) {
    this.N = n; this.rate = n / 700; this.p = new Float32Array(n * 3); this.a = new Float32Array(n * 2); this.v = new Float32Array(n * 3); this.life = new Float32Array(n); const seed = Float32Array.from({ length: n }, Math.random);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('aA', new THREE.BufferAttribute(this.a, 2)); g.setAttribute('aS', new THREE.BufferAttribute(seed, 1));
    this.mesh = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { ...atm.u, uPx: { value: 900 } }, transparent: true, depthWrite: false,
      vertexShader: `attribute vec2 aA; attribute float aS; uniform float uPx; varying float vA, vD, vS; varying vec3 vV; void main(){ vA = aA.x; vS = aS; vec4 q = modelViewMatrix * vec4(position, 1.0); vD = -q.z; vV = normalize(position - cameraPosition); gl_PointSize = clamp(aA.y * uPx / max(0.5, -q.z), 0.0, 120.0); gl_Position = projectionMatrix * q; }`,
      fragmentShader: `uniform vec3 uSunCol, uSunDir, uSkyLight; uniform float uCover; varying float vA, vD, vS; varying vec3 vV; ${FOG_GLSL}
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + vS * 40.0) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        // A puff is a loose cluster of drops: thin veil plus bright beads that thin out towards the rim.
        void main(){ vec2 c = gl_PointCoord * 2.0 - 1.0; float d = 1.0 - dot(c, c); if (d < 0.0) discard; float an = vS * 6.28; vec2 q = mat2(cos(an), sin(an), -sin(an), cos(an)) * c; q.x *= 1.0 + vS;
          float veil = n(q * 2.6) * n(q * 5.3 + 7.0), bead = smoothstep(0.66, 0.9, n(q * 9.0 + vS * 9.0)); float rag = smoothstep(0.15, 0.75, d - 0.55 * n(q * 3.4 + 3.0)); float a = vA * rag * (veil * 0.8 + bead * 0.55 * d);
          float mu = dot(vV, uSunDir), fwd = 0.5 + 3.2 * pow(max(mu, 0.0), 8.0); vec3 col = 0.8 * uSkyLight + uSunCol * 0.2 * fwd * (1.0 - 0.95 * smoothstep(0.55, 1.0, uCover)); gl_FragColor = vec4(mix(col, uFogCol, fogAmount(vD)), clamp(a, 0.0, 1.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 22;
  }
  shift(dx: number, dz: number) { for (let i = 0; i < this.p.length; i += 3) { this.p[i] += dx; this.p[i + 2] += dz; } }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number) {
    const i = this.i; this.i = (i + 1) % this.N;
    this.p.set([x, y, z], i * 3); this.v.set([vx, vy, vz], i * 3); this.life[i] = life; this.a[i * 2] = 0.8; this.a[i * 2 + 1] = size;
  }
  private readonly dry = new Map<string, { wet: number; mishap: string }>();
  /** Floats: a sheet from under each chine, high while they plough and flat once they plane, a burst when they touch down, and drops that run off them for a while in the air. */
  private floats(b: BoatSim, E: Floatplane, dt: number) {
    const FLOAT = E.D.float, R = b.R, v = Math.hypot(b.vx, b.vz); let was = this.dry.get(b.id); if (!was) this.dry.set(b.id, was = { wet: 0, mishap: E.mishap });
    if (E.mishap !== was.mishap) { was.mishap = E.mishap; if (E.mishap && E.agl < 6 && E.mishap !== 'land' && E.mishap !== 'house' && E.mishap !== 'tree') for (const x of [-3, 0, 3]) this.burst(b.x + R[0] * x, Math.max(b.waterY, b.y - 1), b.z + R[6] * x, 90, 8); }
    if (E.airborne) {
      if ((was.wet -= dt) <= 0) return; const n = Math.floor(was.wet ** 2 * 7 * dt * this.rate + Math.random());
      for (let i = 0; i < n; i++) { const s = Math.random() < 0.5 ? -1 : 1, lx = Math.random() < 0.6 ? FLOAT.step + 0.1 : lerp(FLOAT.stern, FLOAT.step, Math.random() ** 2), y = FLOAT.keel(lx, false) - b.cg0y, z = s * FLOAT.z + (Math.random() - 0.5) * 0.3; this.emit(b.x + R[0] * lx + R[1] * y + R[2] * z, b.y + R[3] * lx + R[4] * y + R[5] * z, b.z + R[6] * lx + R[7] * y + R[8] * z, b.vx * 0.985, b.vy - 0.4 * Math.random(), b.vz * 0.985, 0.03 + 0.1 * Math.random() ** 2, 0.7 + Math.random() * 0.8); } return;
    }
    was.wet = Math.min(5, was.wet + dt * 3); const slam = clamp((E.slam - 0.8) * 0.45, 0, 1.6), p = E.plane, hump = smooth(3, 9, v) * (1 - 0.6 * p), front = clamp(E.front, FLOAT.step + 0.15, 2.9);
    for (const [i, side] of [-1, 1].entries()) {
      const wet = smooth(0.0, 0.1, E.sunk[i]); if (wet <= 0 || v < 1.5) continue; const n = Math.floor((hump * 1000 + smooth(9, 18, v) * 700 + slam * smooth(3, 12, v) * 1300) * wet * dt * this.rate + Math.random());
      for (let j = 0; j < n; j++) {
        // Between the floats the two sheets meet and go up; outside they fly free.
        const s = Math.random() < 0.55 ? side : -side, inner = s !== side, q = Math.random(), lx = front - 0.1 - q * q * lerp(2, 0.7, p), lz = side * FLOAT.z + s * FLOAT.halfAt(lx) * (0.85 + 0.2 * q), hard = 1 + slam * 0.6, out = s * v * (0.12 + 0.22 * Math.random()) * hard * (inner ? 0.5 : 1), up = (0.25 + Math.random() ** 2 * 1.6) * (0.35 + v * lerp(0.075, 0.03, p)) * hard * (inner ? 1.15 : 1), on = 0.74 + 0.16 * Math.random();
        this.emit(b.x + R[0] * lx + R[2] * lz, b.waterY + 0.05, b.z + R[6] * lx + R[8] * lz, b.vx * on + R[2] * out, up, b.vz * on + R[8] * out, 0.08 + Math.random() ** 2 * (0.55 + 0.35 * hump + 0.4 * slam), 0.55 + Math.random() * 1.0);
      }
      // Torn water behind the step.
      const m = Math.floor(smooth(4, 14, v) * 320 * wet * dt * this.rate + Math.random()); for (let j = 0; j < m; j++) { const lx = FLOAT.step - 0.3 - Math.random() * 1.4, lz = side * FLOAT.z + (Math.random() - 0.5) * 0.7; this.emit(b.x + R[0] * lx + R[2] * lz, b.waterY + 0.05, b.z + R[6] * lx + R[8] * lz, b.vx * 0.5, 0.5 + Math.random() * 1.9, b.vz * 0.5, 0.08 + Math.random() ** 2 * 0.45, 0.35 + Math.random() * 0.55); }
    }
    // At full throttle and little speed the propeller tears a mist off the water and blows it aft along the body.
    const mist = Math.floor(smooth(1500, 2200, E.rpm) * (1 - smooth(4, 11, v)) * 110 * dt * this.rate + Math.random()); for (let i = 0; i < mist; i++) { const lx = 2.6 - Math.random() * 1.6, lz = (Math.random() - 0.5) * 2; this.emit(b.x + R[0] * lx + R[2] * lz, b.waterY + 0.1, b.z + R[6] * lx + R[8] * lz, b.vx - R[0] * (5 + 6 * Math.random()), 0.6 + 1.6 * Math.random(), b.vz - R[6] * (5 + 6 * Math.random()), 0.08 + 0.3 * Math.random() ** 2, 0.4 + 0.5 * Math.random()); }
  }
  boat(b: BoatSim, dt: number) {
    if (FLOATS(b.spec.id)) { this.floats(b, b.engine as Floatplane, dt); return; }
    if (b.engine) { if (b.spec.id === 'yacht80') this.yacht(b, b.engine as Twin, dt); else if (b.spec.id === 'jetski') this.jetski(b, b.engine as Jet, dt); else this.planing(b, b.engine, dt); return; }
    if (b.spec.square) { this.ship(b, dt); return; }
    if (b.spec.flight) { this.foils(b, dt); if (b.foiling > 0.85) return; }
    const L = b.spec.hull.loa, v = b.stw, fr = v / Math.sqrt(9.81 * b.spec.hull.lwl);
    const slam = clamp(-(b.vy + b.wz * L * 0.4) * 0.9 + 0.1, 0, 2.5), rate = (smooth(0.32, 1.3, fr) * 85 + slam * smooth(0.15, 0.5, fr) * 130) * dt * Math.min(1.6, 0.6 + L / 14) * this.rate * (b.spec.flight ? 1 - b.foiling : 1);
    const n = Math.floor(rate + Math.random()), R = b.R;
    for (let i = 0; i < n; i++) {
      const s = Math.random() < 0.5 + 0.35 * Math.sign(b.heel) * Math.min(1, Math.abs(b.heel) * 4) ? 1 : -1, k = 0.12 + Math.random() * 0.24;
      const lx = L * k, lz = s * b.spec.hull.beam * 0.36, x = b.x + R[0] * lx + R[2] * lz, z = b.z + R[6] * lx + R[8] * lz, q = Math.random();
      const out = (0.7 + q * 1.5) * (0.4 + fr) * s, sc = Math.sqrt(L / 5);
      this.emit(x, b.waterY + 0.08 * sc, z, b.vx * 0.55 + R[2] * out * sc, (0.7 + Math.random() * 1.9) * sc * (0.35 + 0.55 * fr + slam * 0.35), b.vz * 0.55 + R[8] * out * sc, (0.04 + Math.random() ** 2 * 0.3) * sc, 0.45 + Math.random() * 0.6);
    }
  }
  /** A planing bottom throws a flat sheet out from under each chine where it meets the water, and a burst when she lands. */
  private planing(b: BoatSim, E: Motor, dt: number) {
    const R = b.R, v = b.stw; if (v < 2) return; const slam = clamp((E.slam - 1.6) * 0.4, 0, 1.6), wet = Math.min(1, b.sub * 6), fast = smooth(3.5, 9, v), n = Math.floor((fast * 420 + smooth(1.8, 4.5, v) * 60 + slam * 700) * wet * dt * this.rate + Math.random());
    for (let i = 0; i < n; i++) {
      // The side she leans on is the one that works.
      const s = Math.random() < 0.5 + clamp(b.heel * 1.1, -0.38, 0.38) ? 1 : -1, q = Math.random(), lx = E.front - 0.15 - q * q * 1.5, lz = s * (0.62 + 0.4 * Math.min(1, q * 2)), hard = 1 + slam * 0.5, out = s * v * (0.16 + 0.26 * Math.random()) * hard, up = (0.3 + Math.random() ** 2 * 1.5) * (0.35 + v * 0.055) * hard, on = 0.78 + 0.14 * Math.random();
      this.emit(b.x + R[0] * lx + R[2] * lz, b.waterY + 0.05, b.z + R[6] * lx + R[8] * lz, b.vx * on + R[2] * out, up, b.vz * on + R[8] * out, 0.06 + Math.random() ** 2 * (0.42 + 0.25 * slam), 0.35 + Math.random() * 0.6);
    }
    // Water torn up by the propeller, and what comes off the leg.
    const m = Math.floor((smooth(5, 14, v) * 90 + E.vent * smooth(2, 8, v) * 150) * Math.min(1, E.revs) * dt * this.rate + Math.random());
    for (let i = 0; i < m; i++) { const lx = E.px - 0.3 - Math.random() * 0.5, lz = (Math.random() - 0.5) * 0.5, o = (Math.random() - 0.5) * 2.2; this.emit(b.x + R[0] * lx + R[2] * lz, b.waterY + 0.05, b.z + R[6] * lx + R[8] * lz, b.vx * 0.45 + R[2] * o, 0.6 + Math.random() * (1.3 + 2 * E.vent), b.vz * 0.45 + R[8] * o, 0.05 + Math.random() ** 2 * 0.24, 0.3 + Math.random() * 0.45); }
  }
  /** Sixty tonnes on the plane: a low, heavy sheet that peels off each chine and falls back beside her, and boiling water where the shafts come out astern. */
  private yacht(b: BoatSim, E: Twin, dt: number) {
    const R = b.R, v = Math.max(0, b.stw), L = b.spec.hull.loa; if (v < 2.5) return; const slam = clamp((E.slam - 1.2) * 0.4, 0, 1.6), wet = Math.min(1, b.sub * 4), fast = smooth(4, 13, v), front = clamp(E.front, -4, 9.5), n = Math.floor((fast * 1100 + smooth(2.5, 6, v) * 180 + slam * 1200) * wet * dt * this.rate + Math.random());
    for (let i = 0; i < n; i++) {
      const s = Math.random() < 0.5 + clamp(b.heel * 1.6, -0.35, 0.35) ? 1 : -1, q = Math.random(), lx = front - 0.4 - q ** 1.5 * 8.5, lz = s * (b.d.shape.half(clamp(lx / L + 0.5, 0.05, 0.97)) * lerp(0.86, 0.97, q) + 0.1), k = 1 - 0.55 * q, out = s * v * (0.12 + 0.24 * Math.random()) * k * (1 + slam * 0.4), up = (0.5 + Math.random() ** 2 * 2.6) * (0.3 + v * 0.05) * k * (1 + slam * 0.7), on = 0.72 + 0.16 * Math.random();
      this.emit(b.x + R[0] * lx + R[2] * lz, b.waterY + 0.1, b.z + R[6] * lx + R[8] * lz, b.vx * on + R[2] * out, up, b.vz * on + R[8] * out, 0.14 + Math.random() ** 2 * (0.95 + 0.6 * slam), 0.5 + Math.random() * 0.8);
    }
    const m = Math.floor((smooth(4, 13, v) * 150 + smooth(0.3, 1, E.revs) * 40) * dt * this.rate + Math.random());
    for (let i = 0; i < m; i++) { const lx = -L * 0.5 - 0.3 - Math.random() * 2.6, lz = (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 1.6), o = (Math.random() - 0.5) * 2.4; this.emit(b.x + R[0] * lx + R[2] * lz, b.waterY + 0.08, b.z + R[6] * lx + R[8] * lz, b.vx * 0.34 + R[2] * o, 0.7 + Math.random() * (0.8 + v * 0.13), b.vz * 0.34 + R[8] * o, 0.14 + Math.random() ** 2 * 0.62, 0.4 + Math.random() * 0.6); }
  }
  /** Thin sheets off a small, hard bottom, the arc of the jet behind it, and a wall of water on the outside of a turn. */
  private jetski(b: BoatSim, E: Jet, dt: number) {
    const R = b.R, v = b.stw, slam = clamp((E.slam - 1.4) * 0.35, 0, 1.5), wet = Math.min(1, b.sub * 6), turn = clamp(Math.abs(b.wy) * 0.9, 0, 1.2) * smooth(4, 10, v), n = v < 1.5 ? 0 : Math.floor((smooth(3, 9, v) * 480 + turn * 620 + slam * 520) * wet * dt * this.rate + Math.random());
    for (let i = 0; i < n; i++) {
      const s = Math.random() < 0.5 + clamp(b.heel * 1.2, -0.45, 0.45) ? 1 : -1, q = Math.random(), lx = clamp(E.front, -0.9, 1.3) - 0.05 - q * q * 1.3, lz = s * (0.4 + 0.18 * Math.min(1, q * 2)), hard = 1 + slam * 0.5 + turn * 0.45, out = s * v * (0.12 + 0.22 * Math.random()) * hard, up = (0.25 + Math.random() ** 2 * 1.3) * (0.3 + v * 0.05) * hard, on = 0.56 + 0.22 * Math.random();
      this.emit(b.x + R[0] * lx + R[2] * lz, b.waterY + 0.04, b.z + R[6] * lx + R[8] * lz, b.vx * on + R[2] * out, up, b.vz * on + R[8] * out, 0.04 + Math.random() ** 2 * (0.28 + 0.2 * (slam + turn)), 0.3 + Math.random() * 0.55);
    }
    // The jet leaves the nozzle as one rope of water, lifts into an arc and falls apart; the bucket turns it down and forward.
    const pump = E.flow * smooth(0.12, 0.75, E.revs) * (Math.abs(E.lever) > 0.05 ? 1 : 0.25), m = Math.floor(pump * 520 * dt * this.rate + Math.random()), a = E.nozzle, back = E.bucket > 0.85, jet = 4 + 17 * E.revs;
    for (let i = 0; i < m; i++) {
      const q = Math.random(), lx = E.px - 0.12 - q * 0.35, lz = (Math.random() - 0.5) * 0.1 + Math.sin(a) * q * 0.35, w = (Math.random() - 0.5) * (back ? 3.4 : 0.9), rel = back ? 2.2 : -jet * (0.62 + 0.3 * Math.random()), X = rel * Math.cos(a), Z = -rel * Math.sin(a) + w, u = back ? 0.5 + Math.random() : (0.09 + 0.12 * Math.random() ** 0.6) * jet, y = b.y + R[3] * lx + R[4] * (E.py - b.cg0y);
      this.emit(b.x + R[0] * lx + R[2] * lz, Math.max(y, b.waterY + 0.03), b.z + R[6] * lx + R[8] * lz, b.vx + R[0] * X + R[2] * Z, u * smooth(1.5, 7, v + 2 * E.revs), b.vz + R[6] * X + R[8] * Z, 0.04 + Math.random() ** 2 * 0.2, 0.4 + Math.random() * 0.55);
    }
  }
  /** Spray at a ship's stem: a curl on each bow, and a burst when she puts her head into a sea. */
  private ship(b: BoatSim, dt: number) {
    const R = b.R, v = Math.max(0, b.stw), L = b.spec.hull.loa, slam = clamp(-(b.vy + b.wz * L * 0.42) * 0.8, 0, 2.5), n = Math.floor((smooth(3, 8, v) * 60 + slam * smooth(1, 5, v) * 150) * dt * this.rate + Math.random());
    for (let i = 0; i < n; i++) { const s = Math.random() < 0.5 ? -1 : 1, lx = L * (0.36 + 0.07 * Math.random()), lz = s * (0.5 + (0.43 - lx / L) * 34), q = Math.random(), out = (0.8 + 2.2 * q) * s * (0.5 + v / 9); this.emit(b.x + R[0] * lx + R[2] * lz, b.waterY + 0.25, b.z + R[6] * lx + R[8] * lz, b.vx * 0.5 + R[2] * out, (0.9 + 2.4 * Math.random()) * (0.4 + v / 12 + slam * 0.6), b.vz * 0.5 + R[8] * out, 0.12 + Math.random() ** 2 * 0.95, 0.6 + Math.random() * 0.8); }
  }
  private readonly down = new Map<string, number>();
  /** Plumes off the struts, and sheets from the hull when it touches at speed. */
  private foils(b: BoatSim, dt: number) {
    const R = b.R, v = Math.hypot(b.vx, b.vz), f = b.foiling, L = b.spec.hull.loa, big = Math.sqrt(L / 5), dx = b.vx / (v || 1), dz = b.vz / (v || 1), was = this.down.get(b.id) ?? f; this.down.set(b.id, was + (f - was) * Math.min(1, dt * 4));
    if (f > 0.1 && v > 3) piercings(b, (x, z, depth, size) => {
      const n = Math.floor(smooth(3, 14, v) * (30 + 150 * Math.min(0.8, size)) * (1.25 - 0.5 * smooth(0.3, 1.6, depth)) * dt * this.rate + Math.random());
      for (let i = 0; i < n; i++) { const s = Math.random() < 0.5 ? -1 : 1, o = (0.08 + Math.random() * 0.8) * s * big * (0.3 + size), up = (0.4 + Math.random() ** 2 * 2.6) * (0.4 + size) * Math.min(1.7, v / 9); this.emit(x - dx * Math.random() * 0.4, b.waterY + 0.05, z - dz * Math.random() * 0.4, b.vx * (0.25 + 0.3 * Math.random()) - dz * o, up, b.vz * (0.25 + 0.3 * Math.random()) + dx * o, (0.12 + Math.random() ** 2 * 0.5) * (0.3 + size), 0.3 + Math.random() * 0.55); }
    });
    // Falling off the foils: `was` trails behind, so the difference tells how sudden the landing is.
    const hit = clamp((was - f) * 2.2, 0, 1) * smooth(3, 10, v) * (1 - smooth(0.25, 0.7, f)); if (hit < 0.02) return;
    const n = Math.floor(hit * 420 * dt * this.rate * Math.min(1.8, big) + Math.random());
    for (let i = 0; i < n; i++) { const s = Math.random() < 0.5 ? -1 : 1, q = Math.random(), lx = L * (0.3 - 0.55 * q), lz = s * b.spec.hull.beam * (0.2 + 0.28 * Math.min(1, q * 3)), o = s * (0.8 + Math.random() ** 2 * 3.4) * big; this.emit(b.x + R[0] * lx + R[2] * lz, b.waterY + 0.08, b.z + R[6] * lx + R[8] * lz, b.vx * 0.78 + R[2] * o, (0.3 + Math.random() ** 2 * 2.1) * big, b.vz * 0.78 + R[8] * o, (0.16 + Math.random() ** 2 * 0.5) * big, 0.3 + Math.random() * 0.6); }
  }
  burst(x: number, y: number, z: number, n: number, sp: number) { n *= this.rate; for (let i = 0; i < n; i++) { const a = Math.random() * 6.28; this.emit(x, y, z, Math.cos(a) * sp * Math.random(), sp * (0.5 + Math.random()), Math.sin(a) * sp * Math.random(), 0.1 + Math.random() * 0.25, 0.6 + Math.random() * 0.8); } }
  update(dt: number, wx: number, wz: number, px: number) {
    for (let i = 0; i < this.N; i++) {
      if (this.life[i] <= 0) { this.a[i * 2] = 0; this.a[i * 2 + 1] = 0; continue; }
      this.life[i] -= dt; const j = i * 3, k = 1.3 * dt;
      this.v[j] += (wx - this.v[j]) * k; this.v[j + 2] += (wz - this.v[j + 2]) * k; this.v[j + 1] -= 9.5 * dt;
      this.p[j] += this.v[j] * dt; this.p[j + 1] += this.v[j + 1] * dt; this.p[j + 2] += this.v[j + 2] * dt;
      this.a[i * 2] = Math.min(0.85, this.life[i] * 1.7); this.a[i * 2 + 1] *= 1 + dt * 1.1;
    }
    (this.mesh.material as THREE.ShaderMaterial).uniforms.uPx.value = px;
    this.mesh.geometry.attributes.position.needsUpdate = true; this.mesh.geometry.attributes.aA.needsUpdate = true;
  }
}

/** Race guide: arrows floating over the water along the way round the course; paler past the current mark. */
class Way {
  readonly mesh: THREE.InstancedMesh; private readonly N = 48; private readonly m = new THREE.Matrix4(); private readonly q = new THREE.Quaternion(); private readonly e = new THREE.Euler(0, 0, 0, 'YXZ'); private readonly s = V(1, 1, 1); private readonly at = V(0, 0, 0); private readonly c = new THREE.Color();
  constructor() {
    const g = new THREE.Shape(); g.moveTo(0, 1); g.lineTo(0.95, -0.25); g.lineTo(0.95, -0.85); g.lineTo(0, 0.3); g.lineTo(-0.95, -0.85); g.lineTo(-0.95, -0.25);
    this.mesh = new THREE.InstancedMesh(new THREE.ShapeGeometry(g).rotateX(-Math.PI / 2), glowMaterial({ color: 0xffffff, transparent: true, opacity: 0.88, depthWrite: false, side: THREE.DoubleSide, fog: false }), this.N);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 14; this.mesh.visible = false;
  }
  update(env: Env, t: number, g: Guide | null, b: BoatSim, eye: THREE.Vector3) {
    this.mesh.visible = !!g; if (!g) return;
    const loa = b.spec.hull.loa, unit = clamp(loa * 0.11, 0.6, 1.5), P = g.path; let n = 0, k = 1, from = 0, L = 0, total = 0;
    for (let i = 1; i < P.length; i++) total += Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z);
    L = Math.hypot(P[1].x - P[0].x, P[1].z - P[0].z);
    for (let d = loa * 0.75, first = true; d < total && n < this.N;) {
      while (k < P.length - 1 && from + L < d) { from += L; k++; L = Math.hypot(P[k].x - P[k - 1].x, P[k].z - P[k - 1].z); }
      const p = P[k - 1], o = P[k], l = Math.max(1e-6, L), ux = (o.x - p.x) / l, uz = (o.z - p.z) / l, x = p.x + ux * (d - from), z = p.z + uz * (d - from), ex = x - eye.x, ez = z - eye.z, away = Math.hypot(ex, ez) || 1;
      // Grown with the distance and tipped up, they stay readable from a low eye; around a mark they stay small enough to show the curve.
      const s = unit * clamp(away / (loa * 5), 1, 6), along = Math.abs(ux * ex + uz * ez) / away, gap = s * 5 / Math.max(0.05, 1 - along + along * Math.min(1, Math.max(2, eye.y) * 3 / away));
      // Straight ahead, where they would hide each other, they stand further apart. The whole row flows forward by one gap.
      if (first) { first = false; d += ((t * 0.5) % 1) * gap; continue; }
      const y = env.waves.height(x, z, env.map.shelterAt(x, z), 3) + 0.25 + s * 0.45;
      this.e.set(0.42, Math.atan2(-ux, -uz), 0); this.q.setFromEuler(this.e); this.m.compose(this.at.set(x, y, z), this.q, this.s.setScalar(s * Math.min(1, (total - d) / (4 * s) + 0.3))); this.mesh.setMatrixAt(n, this.m);
      this.mesh.setColorAt(n++, this.c.setHex(k <= g.bend ? 0xe02a9a : 0xf4c9e2)); d += gap;
    }
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

/** The trainer's way: a yellow band on the water, with a ring where the next turn is due. */
class Band {
  readonly root = new THREE.Group(); private readonly N = 110; private readonly mesh: THREE.Mesh; private readonly ring: THREE.Mesh; private readonly pos: THREE.BufferAttribute; private readonly col: THREE.BufferAttribute;
  constructor() {
    const g = new THREE.BufferGeometry(), idx: number[] = []; for (let i = 0; i < this.N - 1; i++) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
    g.setIndex(idx); g.setAttribute('position', this.pos = new THREE.BufferAttribute(new Float32Array(this.N * 6), 3)); g.setAttribute('color', this.col = new THREE.BufferAttribute(new Float32Array(this.N * 8).fill(1), 4));
    const mat = (o: number) => glowMaterial({ color: 0xffcf1a, vertexColors: o === 1, transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide, fog: false });
    this.mesh = new THREE.Mesh(g, mat(1)); this.ring = new THREE.Mesh(new THREE.RingGeometry(0.72, 1, 40).rotateX(-Math.PI / 2), mat(0.95)); this.root.add(this.mesh, this.ring); this.root.visible = false;
    for (const m of [this.mesh, this.ring]) { m.frustumCulled = false; m.renderOrder = 14; }
  }
  update(env: Env, g: Guide | null, b: BoatSim, eye: THREE.Vector3) {
    this.root.visible = !!g; if (!g) return; const loa = b.spec.hull.loa, unit = clamp(loa * 0.05, 0.28, 0.8), P = g.path; let n = 0, gone = 0;
    // Close by it rides on the waves; further off it lies a little higher and gets wider, to stay in sight.
    const lift = (x: number, z: number, away: number) => (away < 140 ? env.waves.height(x, z, env.map.shelterAt(x, z), 3) : 0.3) + 0.22 + away * 0.006;
    for (let i = 1; i < P.length && n < this.N; i++) {
      const p = P[i - 1], q = P[i], L = Math.hypot(q.x - p.x, q.z - p.z); if (L < 1e-3) continue; const o = P[i + 1] ?? q, ux = (q.x - p.x) / L, uz = (q.z - p.z) / L;
      for (let d = i === 1 ? Math.min(loa * 0.6, L * 0.5) : 0; n < this.N;) {
        const end = d >= L, f = Math.min(d, L), x = p.x + ux * f, z = p.z + uz * f, away = Math.hypot(x - eye.x, z - eye.z), s = unit * clamp(away / (loa * 5), 1, 7), y = lift(x, z, away); let nx = -uz, nz = ux;
        if (end) { const M = Math.hypot(o.x - q.x, o.z - q.z); if (M > 1e-3) { const mx = nx - (o.z - q.z) / M, mz = nz + (o.x - q.x) / M, m = Math.hypot(mx, mz); if (m > 0.4) { nx = mx / m; nz = mz / m; } } }
        this.pos.setXYZ(2 * n, x + nx * s, y, z + nz * s); this.pos.setXYZ(2 * n + 1, x - nx * s, y, z - nz * s); const a = Math.min(0.92, (gone + f) / (loa * 1.5)) * (i > g.bend ? 0.45 : 1); this.col.setW(2 * n, a); this.col.setW(2 * n + 1, a); n++;
        if (end) break; d = Math.min(L, d + Math.max(loa * 0.3, 1.2, away * 0.09));
      }
      gone += L;
    }
    this.mesh.geometry.setDrawRange(0, Math.max(0, n - 1) * 6); this.pos.needsUpdate = this.col.needsUpdate = true;
    const c = g.corners[0]; this.ring.visible = !!c; if (c) { const away = Math.hypot(c.x - eye.x, c.z - eye.z), s = Math.max(loa * 0.35, unit * 3 * clamp(away / (loa * 5), 1, 7)); this.ring.position.set(c.x, lift(c.x, c.z, away) + 0.05, c.z); this.ring.scale.set(s, 1, s); }
  }
  dispose() { this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) ((o as THREE.Mesh).material as THREE.Material).dispose(); }); }
}

/** Race marks, committee boat, start line. */
export class CourseProps {
  readonly way = new Way(); readonly best = new Band();
  readonly root = new THREE.Group();
  private readonly floats: { o: THREE.Object3D; x: number; z: number; k: number }[] = [];
  /** Ring on the water around the next mark, and a post of light over it that shows from far off. */
  private readonly ring: THREE.Mesh; private readonly beam: THREE.Mesh;
  readonly arrow: THREE.Mesh;
  private readonly line: THREE.Mesh;
  constructor(c: Course) {
    const orange = new THREE.MeshStandardMaterial({ color: 0xff5a14, roughness: 0.55 }), yellow = new THREE.MeshStandardMaterial({ color: 0xf6c21c, roughness: 0.55 }), dark = new THREE.MeshStandardMaterial({ color: 0x222831, roughness: 0.7 });
    const cyl = new THREE.CylinderGeometry(0.8, 0.95, 2.4, 18).translate(0, 0.75, 0);
    // Marks for ships are seen from much farther off.
    const big = c.axis === c.windFrom ? 1 : 2.4;
    const put = (o: THREE.Object3D, x: number, z: number, k: number) => { o.position.set(x, 0, z); this.floats.push({ o, x, z, k }); this.root.add(o); };
    const flag = (color: number, h: number) => { const g = new THREE.Group(), p = new THREE.Mesh(tube(V(0, 0, 0), V(0, h, 0), 0.035), dark), f = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.8).translate(0.65, h - 0.4, 0), new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.9 })); g.add(p, f); return g; };
    c.marks.forEach((m, i) => { const g = new THREE.Group(); const b = new THREE.Mesh(cyl, i === 0 ? orange : yellow); b.castShadow = true; g.add(b); g.scale.setScalar(big); put(g, m.x, m.z, 1); });
    const pin = new THREE.Group(); pin.add(new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, 1, 14).translate(0, 0.25, 0), orange), flag(0xff5a14, 3)); pin.scale.setScalar(big); put(pin, c.pin.x, c.pin.z, 1);
    // Committee boat.
    const g = new THREE.Group(), hull = new THREE.Shape(); hull.moveTo(-4.4, -1.35); hull.lineTo(2, -1.35); hull.quadraticCurveTo(4.2, -1, 5, 0); hull.quadraticCurveTo(4.2, 1, 2, 1.35); hull.lineTo(-4.4, 1.35);
    const hg = new THREE.ExtrudeGeometry(hull, { depth: 1.5, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, -0.45, 0);
    const h = new THREE.Mesh(hg, new THREE.MeshStandardMaterial({ color: 0xf0efe9, roughness: 0.4 })); h.castShadow = true;
    const cab = new THREE.Mesh(merge([box(3.2, 1.5, 2, 0.6, 1.75, 0), box(3.7, 0.12, 2.3, 0.5, 2.55, 0)]), new THREE.MeshStandardMaterial({ color: 0xf5f4ef, roughness: 0.5 })), gl = new THREE.Mesh(box(3.25, 0.65, 2.05, 0.6, 2, 0), new THREE.MeshStandardMaterial({ color: 0x10151b, roughness: 0.1 }));
    const f1 = flag(0xff5a14, 5.4); f1.position.set(-1.5, 1, 0); const f2 = flag(0x1f5fbf, 4.2); f2.position.set(-3, 1, 0);
    g.add(h, cab, gl, f1, f2); g.rotation.y = Math.PI / 2 - c.windFrom; put(g, c.boat.x, c.boat.z, 0.6);
    const L = Math.hypot(c.boat.x - c.pin.x, c.boat.z - c.pin.z);
    this.line = new THREE.Mesh(new THREE.PlaneGeometry(L, 0.5 * big, 60, 1).rotateX(-Math.PI / 2), glowMaterial({ color: 0xff7a3a, transparent: true, opacity: 0.55, depthWrite: false, depthTest: false }));
    this.line.position.set((c.pin.x + c.boat.x) / 2, 0.15, (c.pin.z + c.boat.z) / 2); this.line.rotation.y = -Math.atan2(c.rz, c.rx); this.line.renderOrder = 15; this.root.add(this.line);
    const ag = new THREE.ConeGeometry(1.6, 3.4, 4).rotateX(Math.PI);
    this.arrow = new THREE.Mesh(ag, glowMaterial({ color: 0xd6248f, transparent: true, opacity: 0.9, fog: false })); this.arrow.renderOrder = 25; this.root.add(this.arrow);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 56).rotateX(-Math.PI / 2), glowMaterial({ color: 0xff3fae, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, fog: false })); this.ring.renderOrder = 14;
    const bg = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true).translate(0, 0.5, 0), fade = new Float32Array(bg.attributes.position.count * 4); for (let i = 0; i < bg.attributes.position.count; i++) fade.set([1, 1, 1, bg.attributes.position.getY(i) > 0.5 ? 0 : 1], i * 4);
    bg.setAttribute('color', new THREE.BufferAttribute(fade, 4)); this.beam = new THREE.Mesh(bg, glowMaterial({ color: 0xff3fae, vertexColors: true, transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide, fog: false })); this.beam.renderOrder = 14; this.root.add(this.ring, this.beam, this.way.mesh, this.best.root);
  }
  update(env: Env, t: number, target: { x: number; z: number }, showLine: boolean, camDist: number) {
    for (const f of this.floats) {
      const at = env.map.shelterAt(f.x, f.z), h = env.waves.height(f.x, f.z, at, 1.4), hx = env.waves.height(f.x + 1, f.z, at, 1.4), hz = env.waves.height(f.x, f.z + 1, at, 1.4);
      f.o.position.y = h; const y = f.o.rotation.y; f.o.rotation.set((hz - h) * f.k, y, -(hx - h) * f.k);
    }
    this.line.visible = showLine;
    const s = clamp(camDist / 90, 0.8, 9), mark = !showLine, hw = env.waves.height(target.x, target.z, env.map.shelterAt(target.x, target.z), 4);
    this.arrow.visible = !mark && camDist > 30; this.ring.visible = this.beam.visible = mark;
    if (mark) { const w = Math.max(3, s * 2.4) * (1 + 0.12 * Math.sin(t * 3)), b = 0.5 * Math.max(1, s); this.ring.scale.set(w, 1, w); this.ring.position.set(target.x, hw + 0.35, target.z); this.beam.scale.set(b, 9 + 9 * s, b); this.beam.position.set(target.x, hw, target.z); }
    this.arrow.scale.setScalar(s); this.arrow.position.set(target.x, 4 + 3 * s + Math.sin(t * 2.4) * 0.6 * s, target.z); this.arrow.rotation.y = t;
  }
  dispose() { this.way.mesh.dispose(); this.best.dispose(); this.root.removeFromParent(); this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); }); }
}
