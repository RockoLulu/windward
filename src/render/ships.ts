import { bendView } from './bend.ts';
import * as THREE from 'three';
import { clamp, smooth, wrap } from '../sim/math.ts';
import type { Ship, Traffic } from '../sim/traffic.ts';
import type { Env } from '../sim/weather.ts';
import type { Spray } from './fx.ts';
import { hazed, type Atmosphere } from './sky.ts';
import { skin, Builder } from './build.ts';
import { BOX, DECK, DOOR, GEL, GLASS, HATCH, PORT, RAIL, STEEL, TEAK, build, pier, trimmed, type Lamps } from './shipyard.ts';

/** Paint, plate, containers, glass and wire of every ship in one material. `glow` lights the windows at night. */
export function shipMaterial(atm: Atmosphere): { material: THREE.MeshStandardMaterial; glow: { value: number } } {
  const glow = { value: 0 }, m = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uGlow = glow;
    s.vertexShader = 'attribute vec4 aCol; attribute vec2 aSh; varying vec4 vCl; varying vec2 vSh, vT; varying vec3 vOb, vWn;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCl = vec4(aCol.rgb / 255.0, aCol.a); vSh = aSh; vT = uv; vOb = position; vWn = mat3(modelMatrix) * normal;');
    s.fragmentShader = /* glsl */ `uniform float uGlow; varying vec4 vCl; varying vec2 vSh, vT; varying vec3 vOb, vWn; vec3 gN, gE; float gR, gM;
      float hb(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y * 3.7); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hb(i), hb(i + vec2(1, 0)), f.x), mix(hb(i + vec2(0, 1)), hb(i + vec2(1, 1)), f.x), f.y); }
` + s.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
      { vec3 G = normalize(vWn), c = vCl.rgb; int k = int(vCl.a + 0.5); vec3 E = normalize(cameraPosition - vOb); gE = vec3(0.0); gM = 0.0; float R = 0.6, tilt = 0.0; vec2 fw = fwidth(vT);
        vec3 eye = inverseTransformDirection(normalize(vViewPosition), viewMatrix); if (dot(G, eye) < 0.0) G = -G;
        float dust = vn(vOb.xz * 0.45 + vOb.y * 0.3) * 0.6 + vn(vOb.xy * 1.9 + vOb.z) * 0.4;
        if (k == ${RAIL}) { vec2 q = vec2(abs(fract(vT.x / 1.5 + 0.5) - 0.5) * 1.5, vT.y); float w = max(0.022, fw.x * 0.55), h = max(0.02, fw.y * 0.55), bars = min(min(abs(q.y - 0.36), abs(q.y - 0.68)) * 1.4, abs(q.y - 0.97)); if ((q.x > w && bars > h) || fw.y > 0.13 || fw.x > 0.4) discard; R = 0.4; }
        else if (k == ${GLASS} || k == ${PORT}) { // uv counts panes; vSh = random number, gap between panes
          vec2 f = abs(fract(vT) - 0.5); float id = floor(vT.x), r = hb(vec2(id, vSh.x * 91.0)), bar, tiny = smoothstep(0.25, 0.7, fw.x);
          if (k == ${PORT}) { float d = length(f * vec2(1.0, vSh.y)) / vSh.y * 2.0; if (d > 1.0 || fw.x > 0.6) discard; bar = smoothstep(0.72, 0.8, d) * 0.5; }
          else { float e = 0.5 - vSh.y * 0.5; vec2 aa = fw * 0.7 + 0.002; bar = max(smoothstep(e - aa.x, e + aa.x, f.x) * (1.0 - tiny) + vSh.y * tiny, smoothstep(0.47 - aa.y, 0.47 + aa.y, f.y)); }
          vec3 g = vec3(0.012, 0.018, 0.022) + vec3(0.09, 0.085, 0.075) * step(0.6, r) * smoothstep(0.1, 0.9, fract(vT.y) + 0.4 * r) * 0.5; gE = mix(vec3(1.0, 0.62, 0.3), vec3(1.0, 0.82, 0.6), fract(r * 7.1)) * step(0.38, r) * (0.35 + 0.9 * fract(r * 13.7)) * uGlow * (1.0 - bar);
          c = mix(g, c, bar); R = mix(0.06, 0.5, bar); }
        else if (k == ${BOX} || k == ${DOOR}) {
          float per = k == ${BOX} ? 0.28 : 0.6, a = vT.x / per, w = smoothstep(0.55, 0.15, fwidth(a)), v = vT.y; tilt = clamp(cos(a * 6.2831853) * 2.2, -1.0, 1.0) * 0.55 * w * (abs(G.y) > 0.5 ? 0.35 : 1.0); c *= 1.0 + 0.1 * sin(a * 6.2831853) * w;
          c *= 0.78 + 0.4 * dust; float wear = smoothstep(0.7, 0.88, vn(vT * vec2(1.6, 0.7) + vCl.r * 50.0) * 0.65 + 0.4 * vn(vT * vec2(9.0, 2.4))); c = mix(c, vec3(0.15, 0.062, 0.028), wear * 0.45); R = mix(0.5, 0.9, wear);
          if (vSh.x < 8.0) c *= 0.42; }
        else if (k == ${STEEL}) { // plates, fouled at the waterline, rust weeping down from the scuppers
          float y = vOb.y, x = vOb.x, seam = max(smoothstep(0.05 + fwidth(x), 0.01, abs(fract(x / 8.0) - 0.5) * 8.0), smoothstep(0.04 + fwidth(y), 0.01, abs(fract(y / 2.4 + 0.3) - 0.5) * 2.4)) * smoothstep(0.35, 0.05, fwidth(x));
          float run = vn(vec2(x * 1.7, y * 0.12 + 3.0)) * 0.6 + vn(vec2(x * 5.5, y * 0.3)) * 0.4, hole = hb(vec2(floor(x / 6.0), 5.0)), sc = smoothstep(0.55, 0.0, abs(fract(x / 6.0) - 0.3 - 0.4 * hole) * 6.0) * step(0.45, hole) * (0.5 + 0.5 * vn(vec2(x * 9.0, y * 0.7)));
          c *= (0.9 + 0.16 * dust) * (1.0 - 0.12 * seam); c = mix(c, vec3(0.20, 0.085, 0.035), clamp(smoothstep(0.7, 0.9, run) * 0.28 + sc * 0.32 * smoothstep(0.3, 0.9, run + 0.25), 0.0, 0.8));
          c = mix(c, vec3(0.05, 0.055, 0.03), 0.8 * smoothstep(0.55, 0.0, y + (run - 0.5) * 0.7)); c = mix(c, c * 0.8 + 0.05, 0.4 * smoothstep(1.6, 0.4, y)); R = mix(0.42, 0.8, dust); if (y < 0.35) R = 0.25; }
        else if (k == ${GEL}) { c *= 0.96 + 0.05 * dust; R = 0.14; c = mix(c, c * 0.72, 0.5 * smoothstep(0.35, 0.05, vOb.y)); }
        else if (k == ${DECK}) { c *= 0.72 + 0.5 * vn(vOb.xz * 0.9); c = mix(c, vec3(0.15, 0.07, 0.035), 0.4 * smoothstep(0.6, 0.85, dust)); R = 0.85; }
        else if (k == ${TEAK}) { float a = vOb.z / 0.075, aa = fwidth(a), n = smoothstep(0.7, 0.2, aa); c *= (0.82 + 0.3 * hb(vec2(floor(a), floor(vOb.x * 0.4 + hb(vec2(floor(a), 2.0)) * 7.0)))) * (1.0 - 0.55 * n * smoothstep(0.1 + aa, 0.02, min(fract(a), 1.0 - fract(a)))); R = 0.75; }
        else if (k == ${HATCH}) { float a = vT.x / 1.5; c *= (0.8 + 0.35 * dust) * (1.0 - 0.35 * smoothstep(0.1 + fwidth(a), 0.0, abs(fract(a) - 0.5) * 1.0) * smoothstep(0.5, 0.1, fwidth(a))); c = mix(c, vec3(0.13, 0.055, 0.025), 0.45 * smoothstep(0.58, 0.8, dust)); R = 0.8; }
        else { float run = vn(vec2((vOb.x + vOb.z) * 2.6, vOb.y * 0.22)); c *= 0.9 + 0.14 * dust; c = mix(c, vec3(0.24, 0.14, 0.08), 0.2 * smoothstep(0.7, 0.92, run)); R = 0.45; }
        // Storeys shade what is below them; at night their lamps light it.
        if (k != ${GLASS} && k != ${PORT} && k != ${BOX} && k != ${DOOR} && vSh.x < 8.0) { float under = smoothstep(1.9, 0.1, vSh.x); c *= 1.0 - 0.42 * under; gE += vCl.rgb * vec3(1.0, 0.72, 0.42) * uGlow * 0.16 * under; }
        diffuseColor.rgb = c; gR = R; vec3 T = normalize(vec3(G.z, 0.0, -G.x) + vec3(1e-4, 0.0, 0.0)); gN = normalize(G + T * tilt); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gR, 0.05, 1.0);').replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gE;');
  };
  m.customProgramCacheKey = () => 'ship'; hazed(m, atm); return { material: m, glow };
}

/** Lamps of vessels, each seen only from the side it shines to, with their streaks on the water. */
export class Lights {
  readonly points: THREE.Points; private readonly at: Float32Array; private readonly lit: Float32Array; private readonly col: Float32Array; private readonly u; private n = 0; private readonly cap: number; k = 0;
  constructor(cap: number, atm: Atmosphere) {
    this.cap = cap; this.at = new Float32Array(cap * 6); this.lit = new Float32Array(cap * 4); this.col = new Float32Array(cap * 6); this.u = { uK: { value: 0 }, uH: { value: 800 }, uFogDensity: atm.u.uFogDensity, uVeil: atm.u.uVeil };
    const g = new THREE.BufferGeometry(); for (const [name, a, size] of [['position', this.at, 3], ['aL', this.lit, 2], ['aC', this.col, 3]] as const) g.setAttribute(name, new THREE.BufferAttribute(a, size).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: this.u,
      vertexShader: `attribute vec2 aL; attribute vec3 aC; uniform float uK, uH, uFogDensity, uVeil; varying vec3 vC; varying float vR; void main(){ vec4 q = modelViewMatrix * vec4(position, 1.0); float d = length(q.xyz), f = d * uFogDensity * 0.45; vR = aL.y; vC = aC * aL.x * uK * exp(-f * f - f * 0.18) * (1.0 - uVeil * smoothstep(1600.0, 3300.0, d)); q.xyz *= 1.0 - 1.2 / max(2.4, d);
        ${bendView('q')} gl_Position = projectionMatrix * q; gl_PointSize = clamp((vR > 0.5 ? 2.8 : 2.0) * projectionMatrix[1][1] * uH * 0.5 / d, uH * (vR > 0.5 ? 0.017 : 0.012), uH * 0.09); }`,
      fragmentShader: `varying vec3 vC; varying float vR; void main(){ vec2 c = gl_PointCoord * 2.0 - 1.0; if (vR > 0.5) c.x *= 4.5; float d = dot(c, c); if (d > 1.0) discard; float h = 1.0 - d; vec3 k = vC * (h * h * h * 0.5) + (vR > 0.5 ? vec3(0.0) : (vC * 1.6 + vec3(0.5) * max(vC.r, vC.g)) * smoothstep(0.09, 0.02, d)); gl_FragColor = vec4(k, 1.0); }` }));
    this.points.frustumCulled = false; this.points.renderOrder = 23; this.points.onBeforeRender = (r) => { this.u.uH.value = r.getDrawingBufferSize(size).y; };
  }
  begin(k: number) { this.n = 0; this.k = this.u.uK.value = k; this.points.visible = k > 0.03; }
  add(p: THREE.Vector3, c: THREE.Color, power: number, cam: THREE.Vector3) {
    if (this.n + 2 > this.cap * 2 || power < 0.01) return; const f = cam.y / (cam.y + Math.max(0.1, p.y)); let i = this.n++; p.toArray(this.at, i * 3); c.toArray(this.col, i * 3); this.lit[i * 2] = power; this.lit[i * 2 + 1] = 0;
    i = this.n++; this.at[i * 3] = cam.x + (p.x - cam.x) * f; this.at[i * 3 + 1] = 0.35; this.at[i * 3 + 2] = cam.z + (p.z - cam.z) * f; c.toArray(this.col, i * 3); this.lit[i * 2] = power * 0.25; this.lit[i * 2 + 1] = 1;
  }
  end() { const g = this.points.geometry; g.setDrawRange(0, this.n); if (this.points.visible) for (const n of ['position', 'aL', 'aC']) g.attributes[n].needsUpdate = true; }
  dispose() { this.points.geometry.dispose(); (this.points.material as THREE.Material).dispose(); }
}
const size = new THREE.Vector2(), CLEAR = new THREE.Color(0xfff3d6), WARM = new THREE.Color(0xffb765), RED = new THREE.Color(0xff1a10), GREEN = new THREE.Color(0x10ff58);

/** The ships of a region, drawn. Shapes are shared by ships of the same kind and look and built when first needed. */
export class Fleet {
  readonly root = new THREE.Group(); readonly traffic: Traffic; private readonly high: boolean; private readonly paint; private readonly shapes = new Map<string, { geo: THREE.BufferGeometry; lamps: Lamps }>();
  private readonly hulls: { s: Ship; mesh: THREE.Mesh; lamps: Lamps | null; key: number; heave: number; pitch: number; roll: number }[] = []; private readonly lights: Lights; private readonly p = new THREE.Vector3(); private readonly empty = new THREE.BufferGeometry(); private readonly extra: THREE.Mesh[] = [];
  /** Metres from the camera to the nearest side of a ship. */
  nearest = 1e9; /** Milliseconds this frame has already given to building. */ private spent = 0;
  constructor(t: Traffic, atm: Atmosphere, high: boolean) {
    this.traffic = t; this.high = high; this.paint = shipMaterial(atm); this.lights = new Lights(t.ships.length * 8, atm); this.root.add(this.lights.points);
    for (const s of t.ships) { const mesh = new THREE.Mesh(this.empty, this.paint.material); mesh.visible = false; mesh.rotation.order = 'YZX'; this.root.add(mesh); this.hulls.push({ s, mesh, lamps: null, key: -1, heave: 0, pitch: 0, roll: 0 }); if (s.anchor) { const c = this.chain(s); mesh.add(c); } }
    for (const l of t.landings) { const m = pier(l.len, l.beam).mesh(this.paint.material)!; m.position.set(l.x, 0, l.z); m.rotation.y = Math.atan2(-l.uz, l.ux); m.castShadow = m.receiveShadow = high; this.extra.push(m); this.root.add(m); }
  }
  /** Cable down to the anchor and the black ball that says so. */
  private chain(s: Ship) { const b = new Builder(), L = s.spec.loa, k = skin(0x3a3d3f); b.at(0, 0, 0); b.beam([L * 0.475, 2.9, 0], [L * 0.475 + 6, -2, 0], 0.12, k); b.beam([L * 0.4, 3, 0], [L * 0.4, 8.5, 0], 0.05, k); b.lathe(L * 0.4, 7.4, 0, Array.from({ length: 7 }, (_, i): [number, number] => [0.45 * Math.sin((i / 6) * Math.PI), -0.45 * Math.cos((i / 6) * Math.PI)]), skin(0x0c0d0e), 12); const m = b.mesh(this.paint.material)!; this.extra.push(m); return m; }
  private shape(s: Ship, lod: number, trim: number) { const k = `${s.kind}${s.look}${lod}${trim}`; let q = this.shapes.get(k); if (!q) { const t = performance.now(); if (this.spent > 5) return null; const { b, lamps } = build(s.kind, s.look, lod, trim), m = b.mesh(this.paint.material)!; m.geometry.computeBoundingSphere(); this.shapes.set(k, q = { geo: m.geometry, lamps }); this.spent += performance.now() - t; } return q; }
  update(env: Env, t: number, dt: number, cam: THREE.Vector3, day: number, glow: number, spray: Spray) {
    const night = clamp(1 - day * 1.6, 0, 1) + smooth(5000, 2500, env.now.vis) * 0.5; this.paint.glow.value = night * 0.75 * glow; this.lights.begin(night * 1.9 * glow); this.spent = 0; this.nearest = 1e9;
    for (const h of this.hulls) {
      const s = h.s, m = h.mesh, L = s.spec.loa, B = s.spec.beam, dx = s.x - cam.x, dz = s.z - cam.z, d = Math.sqrt(dx * dx + dz * dz); if (!s.here || s.under > 0.98 || d > env.now.vis * 1.25 + 500) { m.visible = false; continue; }
      const along = clamp(-(dx * s.hx + dz * s.hz), -L / 2, L / 2), off = Math.hypot(dx + s.hx * along, dz + s.hz * along) - B / 2; this.nearest = Math.min(this.nearest, off); const K = this.high ? 2 : 1, near = 45 + L * 0.6, lod = off < near * K ? 2 : off < near * 5 * K ? 1 : 0;
      const trim = s.kind === 'dhow' || s.kind === 'fisher' ? trimmed(wrap(env.meanFrom - Math.atan2(s.hx, -s.hz))) : 0, key = (s.look * 3 + lod) * 5 + trim; if (key !== h.key) { const q = this.shape(s, lod, trim); if (q) { m.geometry = q.geo; h.lamps = q.lamps; h.key = key; } } if (!h.lamps) { m.visible = false; continue; }
      m.visible = true; m.castShadow = this.high && off < 120; m.receiveShadow = this.high && off < 60;
      // A long hull lies across several waves at once and hardly moves; a short one goes with them.
      if (d < 1600) { const a = env.map.shelterAt(s.x, s.z), cut = 9 / L, q = L * 0.32, bow = env.waves.height(s.x + s.hx * q, s.z + s.hz * q, a, cut), aft = env.waves.height(s.x - s.hx * q, s.z - s.hz * q, a, cut), r = B * 0.3, port = L < 100 ? env.waves.height(s.x + s.hz * r, s.z - s.hx * r, a, cut) - env.waves.height(s.x - s.hz * r, s.z + s.hx * r, a, cut) : 0, f = 1 - Math.exp(-dt * 2.4); h.heave += ((bow + aft) / 2 - h.heave) * f; h.pitch += ((bow - aft) / (2 * q) - h.pitch) * f; h.roll += ((port / (2 * r)) * 0.8 + Math.sin(t * 0.55 + L) * 0.004 - h.roll) * f; }
      const fast = clamp(Math.abs(s.v) / (s.spec.kn * 0.514), 0, 1); m.position.set(s.x, h.heave - (d * d) / 1.48e7 - s.under * (s.spec.air + 12), s.z);
      // Heels a touch outwards in a turn.
      m.rotation.set(-h.roll + clamp(s.bend * s.v * s.v * -0.35, -0.06, 0.06), Math.atan2(-s.hz, s.hx), h.pitch + (s.kind === 'yacht' || s.kind === 'work' ? 0.012 * fast * fast : 0)); m.updateMatrixWorld();
      if (this.lights.k > 0.03 && s.under < 0.4) this.lamps(s, h.lamps, m, cam);
      if (off < 220 && Math.abs(s.v) > 3 && !this.quiet) this.bow(s, spray, dt, env);
    }
    this.lights.end();
  }
  /** Set while the picture is only being prepared. */
  quiet = false;
  private bow(s: Ship, spray: Spray, dt: number, env: Env) {
    const g = Math.sign(s.v), v = s.v * g, mx = s.hx * g, mz = s.hz * g, L = s.spec.loa, B = s.spec.beam, n = Math.floor(v * v * 0.35 * dt * (1 + env.waves.hs) + Math.random()), k = Math.sqrt(B / 8);
    for (let i = 0; i < n; i++) { const sd = Math.random() < 0.5 ? 1 : -1, a = L * (0.47 - Math.random() * 0.05), o = B * (0.05 + 0.12 * Math.random()), out = sd * (0.6 + Math.random() * 1.6) * k; spray.emit(s.x + mx * a - mz * sd * o, 0.3, s.z + mz * a + mx * sd * o, mx * v * 0.6 - mz * out, (0.6 + Math.random() * 1.5) * k, mz * v * 0.6 + mx * out, (0.15 + Math.random() * 0.4) * k, 0.5 + Math.random() * 0.6); }
  }
  private lamps(s: Ship, l: Lamps, m: THREE.Mesh, cam: THREE.Vector3) {
    const g = s.v < 0 ? -1 : 1, put = (x: number, y: number, z: number, c: THREE.Color, k: number) => this.lights.add(this.p.set(x * g, y, z * g).applyMatrix4(m.matrixWorld), c, k, cam);
    const dx = cam.x - s.x, dz = cam.z - s.z, a = Math.atan2((dz * s.hx - dx * s.hz) * g, (dx * s.hx + dz * s.hz) * g) * 57.3, ahead = smooth(116, 110, Math.abs(a));
    if (s.anchor) put(l.fore[0], l.fore[1], 0, CLEAR, 0.9); else { put(l.fore[0], l.fore[1], 0, CLEAR, ahead); if (l.aft) put(l.aft[0], l.aft[1], 0, CLEAR, ahead); put(l.side[0], l.side[1], l.side[2], GREEN, 0.85 * smooth(-2, 1, a) * smooth(116, 110, a)); put(l.side[0], l.side[1], -l.side[2], RED, 0.85 * smooth(2, -1, a) * smooth(-116, -110, a)); put(l.stern[0], l.stern[1], 0, CLEAR, 0.8 * smooth(108, 114, Math.abs(a))); }
    for (const q of l.deck) put(q[0] * g, q[1], q[2] * g, WARM, 0.3);
  }
  dispose() { this.root.removeFromParent(); for (const q of this.shapes.values()) q.geo.dispose(); for (const m of this.extra) m.geometry.dispose(); this.empty.dispose(); this.lights.dispose(); this.paint.material.dispose(); }
}
