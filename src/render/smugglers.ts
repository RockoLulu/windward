import { bendView } from './bend.ts';
import * as THREE from 'three';
import type { Smuggling } from '../game/smuggling.ts';
import type { BoatSim } from '../sim/boat.ts';
import { FLIES, WHEELS } from '../sim/boats.ts';
import { flying } from '../game/flight.ts';
import { TAU, clamp, smooth, wrap } from '../sim/math.ts';
import { touchdown, whereabouts } from '../sim/parcels.ts';
import { COURIER, SMOKE, atQuay } from '../sim/run.ts';
import type { Craft } from '../sim/coastguard.ts';
import type { Env, WindSample } from '../sim/weather.ts';
import { terrainHeight } from '../sim/world.ts';
import { Builder, skin, type P3 } from './build.ts';
import type { Spray } from './fx.ts';
import { Searchlight } from './searchlight.ts';
import { FOG_GLSL } from './glsl.ts';
import { Lights, shipMaterial } from './ships.ts';
import { DECK, GEL, Hull, STEEL, TEAK, Yard } from './shipyard.ts';
import type { Atmosphere } from './sky.ts';
import type { Wake } from './wake.ts';
import { rower, shell } from './workboats.ts';

const ORANGE = 0xd9551a, GREY = 0x7f898f, PUFFS = 84, /* s a puff of smoke lives at most, and between two of them */ LONG = 13, EVERY = 0.065;
/** Package: a crate in tarred canvas, corded, on a collar of net floats, with a lamp on a stick. Afloat it shows a good half of itself. */
function bale(b: Builder) {
  const canvas = skin(0x8a7650), cord = skin(0x2b2620); b.box(0, -0.2, 0, 0.94, 0.62, 0.66, canvas, skin(0x988460), { bottom: true }); for (const x of [-0.24, 0.24]) b.box(x, -0.215, 0, 0.035, 0.65, 0.69, cord); b.box(0, -0.215, 0, 0.97, 0.65, 0.035, cord);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU, x = Math.cos(a) * 0.66, z = Math.sin(a) * 0.5; b.lathe(x, 0.02, z, [[0, -0.1], [0.085, -0.06], [0.11, 0], [0.085, 0.06], [0, 0.1]], skin(i % 2 ? ORANGE : 0xe08a2a), 7); }
  b.box(0.3, 0.42, 0.18, 0.02, 0.34, 0.02, cord); b.lathe(0.3, 0.76, 0.18, [[0.035, 0], [0.045, 0.05], [0.03, 0.1], [0, 0.11]], skin(0xf2ead0, GEL), 7);
}
/** Round canopy in gores, with its lines down to the package. The origin is where the lines meet. */
function canopy(b: Builder) {
  const G = 14, R = 1.75, top = 4.1; for (let g = 0; g < G; g++) { const a0 = (g / G) * TAU, rows: P3[][] = []; for (let i = 0; i <= 3; i++) { const a = a0 + (i / 3) * (TAU / G), out = 1 + 0.07 * Math.sin((i / 3) * Math.PI); rows.push(Array.from({ length: 6 }, (_, j): P3 => { const e = (j / 5) * 1.62, r = R * Math.sin(e) * out; return [Math.cos(a) * r, top - 1.25 * (1 - Math.cos(e)) * 1.05, Math.sin(a) * r]; })); } b.patch(rows, skin(g % 2 ? 0xe4e0d2 : ORANGE)); b.beam([Math.cos(a0) * R, top - 1.38, Math.sin(a0) * R], [Math.cos(a0) * 0.12, 0.45, Math.sin(a0) * 0.12], 0.014, skin(0xd8d2c0)); }
}
/** The mark: a fisherman's flag on a pole, with a ring of net floats round it that is found from the air. */
function dan(b: Builder) {
  b.lathe(0, 0, 0, [[0, -0.5], [0.3, -0.3], [0.36, 0], [0.3, 0.3], [0.06, 0.42]], skin(ORANGE), 12); b.lathe(0, -1, 0, [[0.03, 0], [0.024, 5.1], [0, 5.12]], skin(0xb9a06a), 6); for (const [y, c, l] of [[3.05, 0x15171a, 0.95], [2.35, 0xc8202c, 0.8]] as const) for (let i = 0; i < 4; i++) { const x = (k: number) => 0.03 + (k / 4) * l, z = (k: number) => 0.07 * Math.sin(k * 1.9) * (k / 4); b.quad([x(i), y, z(i)], [x(i + 1), y + 0.02, z(i + 1)], [x(i + 1), y + 0.58, z(i + 1)], [x(i), y + 0.6, z(i)], skin(c)); }
  b.lathe(0, 3.95, 0, [[0.05, 0], [0.06, 0.07], [0.04, 0.16], [0, 0.17]], skin(0xf2ead0, GEL), 8);
}
const float = (b: Builder) => b.lathe(0, 0, 0, [[0, -0.28], [0.22, -0.17], [0.28, 0], [0.22, 0.17], [0, 0.28]], skin(0xe8a21c), 10);
/** Somebody who is not here, in a rowing boat, with a lantern. */
function dory(b: Builder) { shell(b, 4.7, 1.55, -0.16, 0.62, skin(0x274a3e, TEAK), skin(0x8b6a40, TEAK), 0.36); b.box(0.75, 0.14, 0, 0.3, 0.1, 1.2, skin(0x8b6a40, TEAK)); b.box(-0.6, 0.14, 0, 0.3, 0.1, 1.3, skin(0x8b6a40, TEAK)); rower(b, -0.6, 0.26, 1, 0x2d3440, 1, 0.06); for (const [x, k] of [[2.33, 1], [-2.33, 0.9]] as const) b.box(x, -0.2, 0, 0.09, 0.72 * k, 0.24, skin(0x55432c)); b.lathe(-0.5, 1.02, 0, [[0.15, 0], [0.12, 0.06], [0.11, 0.13], [0, 0.15]], skin(0x23262b), 9); b.beam([1.65, 0.4, 0], [1.65, 1.35, 0], 0.045, skin(0x55432c)); b.lathe(1.65, 1.35, 0, [[0.07, 0], [0.085, 0.05], [0.07, 0.17], [0.02, 0.22]], skin(0xf0c070, GEL), 8); for (const s of [-1, 1]) b.beam([0.4, 0.44, s * 0.3], [-1.6, 0.52, s * 0.78], 0.05, skin(0xc9a469)); }
/** Patrol boat, thirteen and a half metres: grey, an orange stripe, blue lamps, and nobody's crest on her. */
function cutter(y: Yard) {
  const h = new Hull({ L: 13.5, B: 3.9, D: 1.25, bow: 0.75, stern: 0, rake: 1.9, counter: 0.1, enter: 0.6, deck: 0.42, transom: 0.92, vee: 0.9 }), G = skin(GREY, GEL), O = skin(ORANGE, GEL), W = skin(0xb9c0c3, GEL), K = skin(0x23282c), D = 0.62; y.hull(h, 0.14, 0x1c2023, G); y.deck(h, -6.5, 6, (x) => Math.max(D, h.railAt(x) - 0.42), skin(0x565e60, DECK));
  // The stripe leans, as fast boats like it: up the bow side, all in one piece.
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { const p = (k: number, v: number): P3 => { const Y = 0.24 + v * (h.railAt(2.6) - 0.3), x = 2.1 + v * 0.85 + (k / 6) * 1.5; return [x, Y, s * (h.at(x, Y) + 0.012)]; }; for (let j = 0; j < 4; j++) y.b.quad(p(i, j / 4), p(i + 1, j / 4), p(i + 1, (j + 1) / 4), p(i, (j + 1) / 4), O); }
  y.tier({ x0: -2.6, x1: 1.9, hw: 1.38, y: D, h: 2.15, nose: 0.5, rake: 0.75, back: 0.12, tuck: 0.16, k: W, roof: [0.16, 0.1, skin(0x8f999d, GEL)], glass: [1.1, 0.72, 0.95, 0.09, 0x23282c] }); const R = D + 2.26; y.box(-0.6, R, 0, 0.34, 0.16, 2, K); for (const s of [-1, 1]) y.b.lathe(-0.6, R + 0.14, s * 0.78, [[0.13, 0], [0.14, 0.16], [0.09, 0.24], [0, 0.26]], skin(0x0e3fd0, GEL), 10);
  y.mast(-1.5, R, 2.1, 0.32, W); y.box(0.9, R, 0, 0.24, 0.16, 0.24, K); y.b.lathe(0.95, R + 0.16, 0, [[0.14, 0], [0.16, 0.1], [0.14, 0.24], [0, 0.26]], skin(0xe8ecec, GEL), 9); y.edge(h, -2.2, 6.3, (x) => h.railAt(x), 0.1, 0.78); y.rail([[-6.4, 1.2, -1.6], [-6.4, 1.2, 1.6]], 0.7); for (const s of [-1, 1]) { y.box(-6.95, 0.1, s * 0.62, 0.75, 1.15, 0.52, K); y.b.lathe(-3.4, D, s * 1.05, [[0.2, 0], [0.2, 0.7], [0, 0.72]], O, 9); } y.buoy(-2.4, D + 1.1, 1.46); y.buoy(-2.4, D + 1.1, -1.46); y.box(-4.6, D, 0, 1.5, 0.62, 1.3, skin(0x6d767b, STEEL));
  // A soft fender all round for going alongside.
  for (const s of [-1, 1]) for (let i = 0; i < 12; i++) { const X = (k: number) => -6.6 + (k / 12) * 12.6, p = (k: number): P3 => [X(k), h.railAt(X(k)) - 0.1, s * (h.at(X(k), h.railAt(X(k)) - 0.1) + 0.06)]; y.b.beam(p(i), p(i + 1), 0.17, K); }
}

const RED = new THREE.Color(0xff1a10), GREEN = new THREE.Color(0x10ff58), CLEAR = new THREE.Color(0xfff3d6), WARM = new THREE.Color(0xffb765), BLUE = new THREE.Color(0x2a62ff);
interface Hulk { mesh: THREE.Mesh; heave: number; pitch: number; roll: number; wake: string }

/** Everything a mission puts into the picture. Made with the first mission, so a cruise without one costs nothing. */
export class Contraband {
  readonly root = new THREE.Group(); readonly deals: Smuggling; nearest = 1e9; private readonly paint; private readonly lights: Lights; private readonly geo: Record<'bale' | 'canopy' | 'dan' | 'float' | 'dory' | 'cutter', THREE.BufferGeometry>;
  private readonly bales: THREE.Mesh[] = []; private readonly chutes: THREE.Mesh[] = []; private readonly stowed: THREE.Mesh[] = []; private readonly dan: THREE.Mesh; private readonly floats: THREE.InstancedMesh; private readonly dory: THREE.Mesh; private readonly tender: THREE.Mesh; private readonly boats: Hulk[] = []; private readonly smoke: Smoke; private readonly ray = new Searchlight(); private readonly glow: { value: number };
  private readonly p = new THREE.Vector3(); private readonly q = new THREE.Vector3(); private readonly m = new THREE.Matrix4(); private readonly wind: WindSample = { x: 0, z: 0, speed: 0, from: 0 }; private side = 0;
  constructor(d: Smuggling, atm: Atmosphere, high: boolean) {
    this.deals = d; const { material, glow } = shipMaterial(atm); this.paint = material; this.glow = glow; const make = (f: (b: Builder) => void) => { const b = new Builder(); b.at(0, 0, 0); f(b); return b.mesh(material)!.geometry; }, y = new Yard(high ? 2 : 1, 5); cutter(y);
    this.geo = { bale: make(bale), canopy: make(canopy), dan: make(dan), float: make(float), dory: make(dory), cutter: y.b.mesh(material)!.geometry }; const add = (g: THREE.BufferGeometry) => { const m = new THREE.Mesh(g, material); m.castShadow = m.receiveShadow = high; m.visible = false; m.rotation.order = 'YZX'; this.root.add(m); return m; };
    for (let i = 0; i < 6; i++) { this.bales.push(add(this.geo.bale)); this.chutes.push(add(this.geo.canopy)); this.stowed.push(add(this.geo.bale)); } this.dan = add(this.geo.dan); this.dory = add(this.geo.dory); this.tender = add(this.geo.dory); this.floats = new THREE.InstancedMesh(this.geo.float, material, 16); this.floats.frustumCulled = false; this.root.add(this.floats);
    for (let i = 0; i < 4; i++) this.boats.push({ mesh: add(this.geo.cutter), heave: 0, pitch: 0, roll: 0, wake: `cg${i}` });
    this.lights = new Lights(110, atm); this.root.add(this.lights.points); this.smoke = new Smoke(atm); this.root.add(this.smoke.mesh);
    // The lamp on the roof: a cone of lit haze, brightest at the lamp.
    this.root.add(this.ray.root);
  }
  /** Sit a small thing on the water. */
  private sit(m: THREE.Object3D, x: number, z: number, h: number, L: number, env: Env, t: number, k = 1) {
    const a = env.map.shelterAt(x, z), fx = Math.sin(h) * L, fz = -Math.cos(h) * L, w = (X: number, Z: number) => env.waves.height(X, Z, a, 1.2) + (env.wash?.height(X, Z) ?? 0), f = w(x + fx, z + fz), b = w(x - fx, z - fz), r = w(x - fz, z + fx), l = w(x + fz, z - fx); m.position.set(x, (f + b) / 2, z); m.rotation.set(((l - r) / (2 * L)) * k + Math.sin(t * 1.7 + x) * 0.03, Math.PI / 2 - h, ((f - b) / (2 * L)) * k + Math.sin(t * 1.3 + z) * 0.03);
  }
  update(env: Env, boats: Iterable<BoatSim>, player: BoatSim, t: number, dt: number, cam: THREE.Vector3, day: number, glow: number, spray: Spray, wake: Wake) {
    const r = this.deals.run; this.root.visible = !!r; this.nearest = 1e9; if (!r) return; const night = clamp(1 - day * 1.6, 0, 1) + smooth(4000, 1500, env.now.vis) * 0.3, K = Math.max(0.55, night * 2.1 * glow), dim = clamp((night * 2.1 * glow) / K, 0, 1); this.glow.value = night * 0.35 * glow; this.lights.begin(K);
    const put = (x: number, y: number, z: number, c: THREE.Color, k: number) => this.lights.add(this.p.set(x, y, z), c, k, cam), close = (m: THREE.Object3D) => { this.nearest = Math.min(this.nearest, m.position.distanceTo(cam)); }; this.smoke.begin(Math.max(0.04, day));
    r.parcels.forEach((p, i) => {
      const B = this.bales[i], C = this.chutes[i]; if (!B) return; B.visible = C.visible = false; if (p.at !== 'free' || !p.drop) return; const s = whereabouts(p.drop, t, env.map), e = touchdown(p.drop, env.map), age = t - e.t; if (Math.hypot(s.x - cam.x, s.z - cam.z) > 5000) return; B.visible = true;
      if (s.state === 'fall') { const w = Math.sin(t * 2.1 + i) * 0.16 * s.chute, v = Math.cos(t * 1.7 + i * 2) * 0.13 * s.chute; B.position.set(s.x, s.y, s.z); B.rotation.set(v + (1 - s.chute) * t * 2.2, i, w + (1 - s.chute) * t * 1.7); if (s.chute > 0.02) { C.visible = true; C.position.copy(B.position); C.rotation.set(v, i, w); C.scale.set(0.15 + 0.85 * s.chute, 0.7 + 0.3 * s.chute, 0.15 + 0.85 * s.chute); } }
      else { this.sit(B, s.x, s.z, i * 2 + s.x * 0.01, 0.6, env, t); if (s.state === 'land') { B.position.y = Math.max(0, terrainHeight(s.x, s.z)) + 0.2; return; }
        // The canopy lies on the water for a while and goes under.
        if (age < 14) { C.visible = true; C.position.set(s.x + p.drop.wx * 0.3, B.position.y - 0.12 - Math.max(0, age - 8) * 0.08, s.z + p.drop.wz * 0.3); C.rotation.set(0, i, 0); const f = 1 - smooth(0, 1.6, age); C.scale.set(1.25 - 0.25 * f, 0.03 + 0.97 * f, 1.25 - 0.25 * f); }
        if (age < 0.12 + dt && age >= 0) spray.burst(s.x, 0.2, s.z, 60, 4); if (age > 1.5 && age < SMOKE && day > 0.12) { env.wind(s.x, s.z, this.wind); this.smoke.add(s.x, B.position.y + 0.55, s.z, this.wind, t, smooth(1.5, 7, age) * smooth(SMOKE, SMOKE - 40, age) * smooth(0.12, 0.35, day), i); } }
      close(B); if (r.lit(p)) { const on = s.state === 'fall' ? 1 : smooth(0.55, 0.75, Math.sin(t * 3.2 + i) * 0.5 + 0.5); put(B.position.x, B.position.y + 0.75, B.position.z, CLEAR, on * dim); }
    });
    if (r.over) { for (const m of [this.dan, this.dory, this.tender]) m.visible = false; this.floats.visible = false; } else {
      const D = this.dan; D.visible = this.floats.visible = Math.hypot(r.mark.x - cam.x, r.mark.z - cam.z) < 3500; if (D.visible) { env.wind(r.mark.x, r.mark.z, this.wind); this.sit(D, r.mark.x, r.mark.z, Math.atan2(this.wind.x, -this.wind.z), 0.9, env, t, 0.6); const far = clamp(D.position.distanceTo(cam) / 160, 1, 3); D.scale.setScalar(far); put(D.position.x, D.position.y + 4 * far, D.position.z, WARM, 0.7 * dim * (Math.sin(t * 1.6) > -0.6 ? 1 : 0)); close(D);
        for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU, x = r.mark.x + Math.cos(a) * 9, z = r.mark.z + Math.sin(a) * 9; this.m.makeScale(far, far, far).setPosition(x, env.waves.height(x, z, env.map.shelterAt(x, z), 1) * 0.9, z); this.floats.setMatrixAt(i, this.m); } this.floats.instanceMatrix.needsUpdate = true; }
      const F = this.dory; F.visible = Math.hypot(r.cove.x - cam.x, r.cove.z - cam.z) < 2600; if (F.visible) { this.sit(F, r.cove.x, r.cove.z, Math.atan2(player.x - r.cove.x, r.cove.z - player.z) * 0 + r.cove.x * 0.01 + Math.sin(t * 0.07) * 0.3, 1.6, env, t); F.updateMatrixWorld(); this.q.set(1.65, 1.5, 0).applyMatrix4(F.matrixWorld); put(this.q.x, this.q.y, this.q.z, WARM, (0.9 + 0.1 * Math.sin(t * 9)) * dim); close(F); }
      this.load(r.parcels.filter((p) => p.at === 'quay').length, env, player, t);
    }
    r.patrols.forEach((p, i) => {
      const H = this.boats[i], m = H?.mesh; if (!m) return; const d = Math.hypot(p.x - cam.x, p.z - cam.z); m.visible = d < env.now.vis * 1.2 + 400 && d < 7000; if (i === 0) this.ray.root.visible = false; if (!m.visible) return; const f = 1 - Math.exp(-dt * 4), sh = Math.sin(p.heading), ch = -Math.cos(p.heading), a = env.map.shelterAt(p.x, p.z), w = (k: number, l: number) => env.waves.height(p.x + sh * k - ch * l, p.z + ch * k + sh * l, a, 2.2), v = Math.abs(p.sog), up = smooth(4, 10, v);
      if (d < 1800) { const fore = w(4.5, 0), aft = w(-4.5, 0); H.heave += ((fore + aft) / 2 + 0.28 * up - H.heave) * f; H.pitch += ((fore - aft) / 9 * 0.8 + 0.075 * up + Math.sin(t * 5.3 + i) * 0.012 * up - H.pitch) * f; H.roll += ((w(0, 1.6) - w(0, -1.6)) / 3.2 * 0.7 - H.roll) * f; } m.position.set(p.x, H.heave - (d * d) / 1.48e7, p.z); m.rotation.set(-H.roll, Math.PI / 2 - p.heading, H.pitch); m.updateMatrixWorld(); close(m);
      const at = (x: number, y: number, z: number, c: THREE.Color, k: number) => { this.q.set(x, y, z).applyMatrix4(m.matrixWorld); put(this.q.x, this.q.y, this.q.z, c, k); }, b = wrap(Math.atan2(cam.x - p.x, p.z - cam.z) - p.heading) * 57.3, ahead = smooth(116, 110, Math.abs(b));
      at(-1.6, 4.9, 0, CLEAR, ahead * dim); at(0.6, 2.5, 1.5, GREEN, 0.85 * dim * smooth(-2, 1, b) * smooth(116, 110, b)); at(0.6, 2.5, -1.5, RED, 0.85 * dim * smooth(2, -1, b) * smooth(-116, -110, b)); at(-6.5, 1.8, 0, CLEAR, 0.8 * dim * smooth(108, 114, Math.abs(b)));
      if (p.blue) { const q = (t * 2.1 + i * 0.37) % 1, on = (s: number) => { const k = (q + s) % 1; return k < 0.32 && (k * 14) % 1 < 0.55 ? 1 : 0; }; at(-0.6, 3.3, 0.78, BLUE, 1.5 * on(0)); at(-0.6, 3.3, -0.78, BLUE, 1.5 * on(0.5)); if (night > 0.4) { at(0.95, 3.15, 0, CLEAR, 1.3 * smooth(100, 20, Math.abs(b))); const k = p.mode === 'chase' ? this.deals.den.boats.find((o) => o.id === p.target) : null, near = k && Math.hypot(k.x - p.x, k.z - p.z), sweep = p.heading + Math.sin(t * 0.7) * 0.7; if (near && near < 130 && Math.abs(wrap(Math.atan2(k.x - p.x, p.z - k.z) - p.heading)) < 1.9) this.ray.aim(this.q.set(0.95, 3.1, 0).applyMatrix4(m.matrixWorld), k.x, k.z, night * glow, env, t); else if (!this.ray.root.visible) this.ray.aim(this.q.set(0.95, 3.1, 0).applyMatrix4(m.matrixWorld), p.x + Math.sin(sweep) * 48, p.z - Math.cos(sweep) * 48, night * glow, env, t); } }
      if (d < 260) { wake.stern(H.wake, p.x, p.z, p.heading, 13.5, 3.9, v, dt); const n = Math.floor(up * v * 9 * dt + Math.random()); for (let j = 0; j < n; j++) { const s = Math.random() < 0.5 ? 1 : -1, l = 2 + Math.random() * 2.5, o = s * (1.2 + Math.random() * 0.6), out = s * (1 + Math.random() * 3); spray.emit(p.x + sh * l - ch * o, H.heave + 0.1, p.z + ch * l + sh * o, p.vx * 0.55 - ch * out, 0.6 + Math.random() * 1.6, p.vz * 0.55 + sh * out, 0.08 + Math.random() ** 2 * 0.4, 0.4 + Math.random() * 0.6); } }
    });
    // Boats at sea by night carry lights, and whoever puts them out is harder to find.
    if (night > 0.05) for (const b of boats) {
      if (FLIES(b.spec.id) || r.dark.includes(b.id) || b === player && this.deals.dark || b.capsized || b.spec.square) continue; const L = b.spec.hull.loa, y = b.spec.hull.fBow + 0.25, h = b.heading, s = Math.sin(h), c = -Math.cos(h), a = wrap(Math.atan2(cam.x - b.x, b.z - cam.z) - h) * 57.3, at = (l: number, u: number, o: number, col: THREE.Color, k: number) => put(b.x + s * l - c * o + b.R[1] * u, b.waterY + u, b.z + c * l + s * o + b.R[7] * u, col, k * dim * 0.8);
      at(L * 0.42, y, 0.16, GREEN, 0.8 * smooth(-2, 1, a) * smooth(116, 110, a)); at(L * 0.42, y, -0.16, RED, 0.8 * smooth(2, -1, a) * smooth(-116, -110, a)); at(-L * 0.5, b.spec.hull.fStern + 0.3, 0, CLEAR, 0.6 * smooth(108, 114, Math.abs(a)));
    }
    this.aboard(boats, player, cam); this.smoke.end(); this.lights.end();
  }
  /** What still has to go on board of an aircraft: in a dinghy alongside, or on the grass beside her. */
  private load(left: number, env: Env, p: BoatSim, t: number) {
    const loads = this.deals.carries && left > 0 && !flying(p) && p.sog < 1.2 && atQuay({ x: p.x, z: p.z, up: false, loads: WHEELS(p.spec.id) ? 'grass' : 'water' } as Craft), T = this.tender; T.visible = false; for (const m of this.stowed) { m.visible = false; m.scale.setScalar(1); } if (!loads) { this.side = 0; return; }
    const s = Math.sin(p.heading), c = -Math.cos(p.heading), wheels = WHEELS(p.spec.id), at = (l: number, o: number): [number, number] => [p.x + s * l - c * o, p.z + c * l + s * o]; if (!this.side) { const deep = (o: number) => terrainHeight(...at(0.6, o)); const n = this.deals.den.berth?.(); this.side = n ? (n.x * -c + n.z * s > 0 ? 1 : -1) : deep(5) < deep(-5) ? 1 : -1; }
    if (wheels) { for (let i = 0; i < left && i < 6; i++) { const m = this.stowed[i], [x, z] = at(-2.4 - (i % 3) * 1.15, this.side * 2.5); m.visible = true; m.position.set(x, terrainHeight(x, z) + 0.2, z); m.rotation.set(0, 1.4 - p.heading + i * 0.3, 0); } return; }
    const [x, z] = at(0.8, this.side * 3.1); T.visible = true; this.sit(T, x, z, p.heading, 1.6, env, t); T.updateMatrixWorld(); for (let i = 0; i < left && i < 3; i++) { const m = this.stowed[i]; m.visible = true; m.position.set(0.55 - (i === 2 ? 1.95 : i * 0.02) + (i === 1 ? 0.72 : 0), 0.38, 0).applyMatrix4(T.matrixWorld); m.rotation.copy(T.rotation); m.rotation.y += Math.PI / 2; }
  }
  /** Packages on the deck of whoever carries them, lashed where nobody has to step. */
  private aboard(boats: Iterable<BoatSim>, player: BoatSim, cam: THREE.Vector3) {
    let i = 5; const r = this.deals.run!; for (const b of boats) {
      if (FLIES(b.spec.id) || b.id === COURIER) continue; const n = Math.min(3, r.held(b.id)); if (!n || Math.hypot(b.x - cam.x, b.z - cam.z) > 500) continue; const [l, u, k, o] = STOW[b.spec.id] ?? [b.spec.hull.loa * 0.3, b.spec.hull.fBow, 0.8, 0], R = b.R, cg = b.cg0y;
      for (let j = 0; j < n && i >= 0; j++) { const m = this.stowed[i--], x = l - j * 0.74 * k, y = u + 0.2 * k - cg, z = o; m.visible = true; m.position.set(b.x + R[0] * x + R[1] * y + R[2] * z, b.y + R[3] * x + R[4] * y + R[5] * z, b.z + R[6] * x + R[7] * y + R[8] * z); m.quaternion.set(b.qx, b.qy, b.qz, b.qw).multiply(TURN); m.scale.setScalar(k); }
    } void player;
  }
  dispose() { this.root.removeFromParent(); for (const g of Object.values(this.geo)) g.dispose(); this.floats.dispose(); this.lights.dispose(); this.smoke.dispose(); this.ray.dispose(); this.paint.dispose(); }
}
const TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
/** Where packages are lashed: metres ahead of the middle, height of the deck there, their size, and how far to starboard. */
const STOW: Partial<Record<BoatSim['spec']['id'], [number, number, number, number]>> = { laser: [1.8, 0.35, 0.4, 0], moth: [1.35, 0.38, 0.34, 0], skiff49: [1.8, 0.48, 0.48, 0], j70: [2.2, 0.8, 0.62, 0], dragon: [2.5, 0.76, 0.58, 0], rib: [1.9, 0.46, 0.66, 0], jetski: [-0.8, 0.66, 0.4, 0] };

/**
 * Orange smoke of the floats, puffs whose place follows from the clock alone. Most live only a moment and make the thin dense root at the canister;
 * one in eight goes the whole way, large and frayed, so that downwind there are billows with gaps between them, and little to paint.
 */
class Smoke {
  readonly mesh: THREE.Points; private readonly at = new Float32Array(PUFFS * 6 * 3); private readonly a = new Float32Array(PUFFS * 6 * 4); private n = 0; private readonly u;
  constructor(atm: Atmosphere) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.at, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aA', new THREE.BufferAttribute(this.a, 4).setUsage(THREE.DynamicDrawUsage)); this.u = { ...atm.u, uH: { value: 800 }, uDay: { value: 1 } };
    this.mesh = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.u, vertexShader: 'attribute vec4 aA; uniform float uH; uniform vec3 uSunDir; varying vec4 vA; varying float vD; varying vec3 vL, vU; varying vec2 vT; void main(){ vec4 q = modelViewMatrix * vec4(position, 1.0); vD = -q.z; vA = aA; vA.x *= smoothstep(0.3, 1.0 + aA.y * 0.4, vD); vL = (viewMatrix * vec4(uSunDir, 0.0)).xyz; vU = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz; vT = vec2(cos(aA.z * 44.0), sin(aA.z * 44.0)); ' + bendView('q') + ' gl_Position = projectionMatrix * q; gl_PointSize = clamp(aA.y * projectionMatrix[1][1] * uH / max(0.5, vD), 0.0, uH * 0.7); }',
      fragmentShader: `uniform vec3 uSunCol, uSkyLight; varying vec4 vA; varying float vD; varying vec3 vL, vU; varying vec2 vT; ${FOG_GLSL}
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + vA.z * 40.0) * 43758.5453); }
        /* Noise and its slope. */ vec3 n(vec2 p){ vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f), v = 6.0 * f * (1.0 - f); float a = h(i), b = h(i + vec2(1, 0)), c = h(i + vec2(0, 1)), k = a - b - c + h(i + vec2(1, 1)); return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, v * (vec2(b - a, c - a) + k * u.yx)); }
        void main(){ vec2 c = gl_PointCoord * 2.0 - 1.0; float r = dot(c, c); if (r > 1.0) discard; vec2 p = vec2(c.x * vT.x - c.y * vT.y, c.x * vT.y + c.y * vT.x) + 7.0;
          vec3 n1 = n(p * 1.9), n2 = n(p * 4.3); float w = n1.x * 0.62 + n2.x * 0.38; vec2 s = n1.yz * 1.18 + n2.yz * 1.1; s = vec2(s.x * vT.x + s.y * vT.y, s.y * vT.x - s.x * vT.y);
          float a = vA.x * smoothstep(0.0, mix(0.34, 0.75, vA.w), 1.0 - r + (w - 0.62 - 0.42 * vA.w) * 1.5) * smoothstep(1.0, 0.72, r); if (a < 0.004) discard;
          vec3 N = normalize(vec3(c.x * 1.2 - s.x * 0.5, -c.y * 1.2 + s.y * 0.5, 0.8)); float sun = clamp(dot(N, vL) * 0.62 + 0.38, 0.0, 1.0), sky = 0.5 + 0.5 * dot(N, vU), deep = smoothstep(0.25, 0.75, w);
          vec3 col = mix(vec3(0.55, 0.085, 0.012), vec3(1.0, 0.28, 0.05), deep) * (uSkyLight * (0.25 + 0.75 * sky) + uSunCol * 0.42 * sun * (0.5 + 0.5 * deep)); col = mix(col, vec3(0.62, 0.42, 0.33) * uSkyLight, 0.5 * vA.w);
          gl_FragColor = vec4(mix(col, uFogCol, max(fogAmount(vD), 0.3 * vA.w * vA.w)), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 21; this.mesh.onBeforeRender = (r) => { this.u.uH.value = r.getDrawingBufferSize(size).y * 0.5; };
  }
  begin(day: number) { this.n = 0; this.u.uDay.value = day; }
  add(x: number, y: number, z: number, w: WindSample, t: number, k: number, seed: number) {
    const u = t / EVERY, f = u % 1, v = w.speed || 1, px = -w.z / v, pz = w.x / v, last = Math.floor(LONG / EVERY); for (let j = last; j >= 0; j--) {
      const id = Math.floor(u) - j, a = (j + f) * EVERY, life = LONG * (id % 8 === 0 ? 1 : id % 4 === 0 ? 0.5 : id % 2 === 0 ? 0.25 : 0.12); if (a >= life || this.n >= PUFFS * 6) continue; const i = this.n++, old = a / LONG, go = a * Math.min(1, 0.22 + a * 0.35) * 0.8, s = 0.09 + 0.4 * a ** 0.92, q = Math.sin(id * 12.9 + seed * 7), r = Math.sin(id * 5.3 + seed), sway = (Math.sin(id * EVERY * 0.8 + seed) * 0.13 + q * 0.09) * v * Math.min(a, 5) * 0.35 + q * s * 0.2;
      this.at[i * 3] = x + w.x * go + px * sway; this.at[i * 3 + 1] = y + 0.5 * a ** 0.85 + (r * 0.5 + 0.35) * s * 0.5; this.at[i * 3 + 2] = z + w.z * go + pz * sway; const o = i * 4; this.a[o] = k * smooth(0, 0.05, a) * (1 - smooth(life * 0.55, life, a)) * (0.95 - 0.68 * old); this.a[o + 1] = s * 2.9; this.a[o + 2] = (((id % 97) + 97) % 97) / 97; this.a[o + 3] = old;
    }
  }
  end() { const g = this.mesh.geometry; g.setDrawRange(0, this.n); this.mesh.visible = this.n > 0; g.attributes.position.needsUpdate = g.attributes.aA.needsUpdate = true; }
  dispose() { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
const size = new THREE.Vector2();
