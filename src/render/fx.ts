import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import type { Env } from '../sim/weather.ts';
import { clamp, smooth } from '../sim/math.ts';
import { glowMaterial } from './assets.ts';
import { FOG_GLSL } from './glsl.ts';
import { V, box, merge, tube } from './boatParts.ts';
import { piercings } from './foilers.ts';
import type { Atmosphere } from './sky.ts';
import type { Course } from '../sim/race.ts';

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
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number) {
    const i = this.i; this.i = (i + 1) % this.N;
    this.p.set([x, y, z], i * 3); this.v.set([vx, vy, vz], i * 3); this.life[i] = life; this.a[i * 2] = 0.8; this.a[i * 2 + 1] = size;
  }
  boat(b: BoatSim, dt: number) {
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

/** Race marks, committee boat, start line. */
export class CourseProps {
  readonly root = new THREE.Group();
  private readonly floats: { o: THREE.Object3D; x: number; z: number; k: number }[] = [];
  readonly arrow: THREE.Mesh;
  private readonly line: THREE.Mesh;
  constructor(c: Course) {
    const orange = new THREE.MeshStandardMaterial({ color: 0xff5a14, roughness: 0.55 }), yellow = new THREE.MeshStandardMaterial({ color: 0xf6c21c, roughness: 0.55 }), dark = new THREE.MeshStandardMaterial({ color: 0x222831, roughness: 0.7 });
    const cyl = new THREE.CylinderGeometry(0.8, 0.95, 2.4, 18).translate(0, 0.75, 0);
    const put = (o: THREE.Object3D, x: number, z: number, k: number) => { o.position.set(x, 0, z); this.floats.push({ o, x, z, k }); this.root.add(o); };
    const flag = (color: number, h: number) => { const g = new THREE.Group(), p = new THREE.Mesh(tube(V(0, 0, 0), V(0, h, 0), 0.035), dark), f = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.8).translate(0.65, h - 0.4, 0), new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.9 })); g.add(p, f); return g; };
    c.marks.forEach((m, i) => { const g = new THREE.Group(); const b = new THREE.Mesh(cyl, i === 0 ? orange : yellow); b.castShadow = true; g.add(b); put(g, m.x, m.z, 1); });
    const pin = new THREE.Group(); pin.add(new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, 1, 14).translate(0, 0.25, 0), orange), flag(0xff5a14, 3)); put(pin, c.pin.x, c.pin.z, 1);
    // Committee boat.
    const g = new THREE.Group(), hull = new THREE.Shape(); hull.moveTo(-4.4, -1.35); hull.lineTo(2, -1.35); hull.quadraticCurveTo(4.2, -1, 5, 0); hull.quadraticCurveTo(4.2, 1, 2, 1.35); hull.lineTo(-4.4, 1.35);
    const hg = new THREE.ExtrudeGeometry(hull, { depth: 1.5, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, -0.45, 0);
    const h = new THREE.Mesh(hg, new THREE.MeshStandardMaterial({ color: 0xf0efe9, roughness: 0.4 })); h.castShadow = true;
    const cab = new THREE.Mesh(merge([box(3.2, 1.5, 2, 0.6, 1.75, 0), box(3.7, 0.12, 2.3, 0.5, 2.55, 0)]), new THREE.MeshStandardMaterial({ color: 0xf5f4ef, roughness: 0.5 })), gl = new THREE.Mesh(box(3.25, 0.65, 2.05, 0.6, 2, 0), new THREE.MeshStandardMaterial({ color: 0x10151b, roughness: 0.1 }));
    const f1 = flag(0xff5a14, 5.4); f1.position.set(-1.5, 1, 0); const f2 = flag(0x1f5fbf, 4.2); f2.position.set(-3, 1, 0);
    g.add(h, cab, gl, f1, f2); g.rotation.y = Math.PI / 2 - c.windFrom; put(g, c.boat.x, c.boat.z, 0.6);
    const L = Math.hypot(c.boat.x - c.pin.x, c.boat.z - c.pin.z);
    this.line = new THREE.Mesh(new THREE.PlaneGeometry(L, 0.5, 60, 1).rotateX(-Math.PI / 2), glowMaterial({ color: 0xff7a3a, transparent: true, opacity: 0.55, depthWrite: false, depthTest: false }));
    this.line.position.set((c.pin.x + c.boat.x) / 2, 0.15, (c.pin.z + c.boat.z) / 2); this.line.rotation.y = -Math.atan2(c.rz, c.rx); this.line.renderOrder = 15; this.root.add(this.line);
    const ag = new THREE.ConeGeometry(1.6, 3.4, 4).rotateX(Math.PI);
    this.arrow = new THREE.Mesh(ag, glowMaterial({ color: 0xd6248f, transparent: true, opacity: 0.9, fog: false })); this.arrow.renderOrder = 25; this.root.add(this.arrow);
  }
  update(env: Env, t: number, target: { x: number; z: number }, showLine: boolean, camDist: number) {
    for (const f of this.floats) {
      const at = env.map.shelterAt(f.x, f.z), h = env.waves.height(f.x, f.z, at, 1.4), hx = env.waves.height(f.x + 1, f.z, at, 1.4), hz = env.waves.height(f.x, f.z + 1, at, 1.4);
      f.o.position.y = h; const y = f.o.rotation.y; f.o.rotation.set((hz - h) * f.k, y, -(hx - h) * f.k);
    }
    this.line.visible = showLine;
    const s = clamp(camDist / 90, 0.8, 9);
    this.arrow.scale.setScalar(s); this.arrow.position.set(target.x, 4 + 3 * s + Math.sin(t * 2.4) * 0.6 * s, target.z); this.arrow.rotation.y = t;
  }
  dispose() { this.root.removeFromParent(); this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); }); }
}

/** A few gulls wheeling around. */
export class Gulls {
  readonly mesh: THREE.InstancedMesh; private readonly u = { uTime: { value: 0 } };
  private readonly d = Array.from({ length: 14 }, () => ({ r: 12 + Math.random() * 45, h: 9 + Math.random() * 22, s: 0.12 + Math.random() * 0.14, p: Math.random() * 6.3, ox: (Math.random() - 0.5) * 160, oz: (Math.random() - 0.5) * 160 }));
  private cx = 0; private cz = 0;
  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0.28, 0, 0, -0.18, 0, 0, 0.02, 0.05, 0.62, 0.28, 0, 0, 0.02, 0.05, -0.62, -0.18, 0, 0, 0.12, 0.04, 0.55, -0.12, 0.04, 0.5, -0.22, 0, 1.15, 0.12, 0.04, -0.55, -0.22, 0, -1.15, -0.12, 0.04, -0.5, 0.45, 0, 0, -0.42, 0, 0.1, -0.42, 0, -0.1], 3)); g.computeVertexNormals();
    const m = new THREE.MeshStandardMaterial({ color: 0xe9ebec, side: THREE.DoubleSide, roughness: 1 });
    m.onBeforeCompile = (s) => { s.uniforms.uTime = this.u.uTime; s.vertexShader = 'uniform float uTime;\n' + s.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = position; float ph = instanceMatrix[3][0] * 0.3; transformed.y += abs(position.z) * sin(uTime * 7.0 + ph) * 0.38 * smoothstep(-0.2, 0.6, sin(uTime * 0.7 + ph));`); };
    this.mesh = new THREE.InstancedMesh(g, m, this.d.length); this.mesh.frustumCulled = false;
  }
  update(t: number, f: THREE.Vector3, dt: number) {
    this.u.uTime.value = t; this.cx += (f.x - this.cx) * dt * 0.05; this.cz += (f.z - this.cz) * dt * 0.05;
    if (Math.hypot(f.x - this.cx, f.z - this.cz) > 300) { this.cx = f.x; this.cz = f.z; }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    this.d.forEach((b, i) => { const a = b.p + t * b.s; q.setFromEuler(e.set(0.35, -a - Math.PI / 2, 0, 'YXZ')); m.compose(V(this.cx + b.ox + Math.cos(a) * b.r, b.h + Math.sin(a * 3) * 1.5, this.cz + b.oz + Math.sin(a) * b.r), q, V(1, 1, 1)); this.mesh.setMatrixAt(i, m); });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
