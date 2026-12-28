import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import { clamp, wrap } from '../sim/math.ts';
import { SIZE, type Rider, type RiderKind, type Watersports } from '../sim/watersports.ts';
import type { Env } from '../sim/weather.ts';
import { skin, type P3 } from './build.ts';
import { Sailor, facing, kit } from './crew.ts';
import type { Spray } from './fx.ts';
import { shipMaterial } from './ships.ts';
import { DECK, GEL, Hull, TEAK, Yard } from './shipyard.ts';
import { hazed, type Atmosphere } from './sky.ts';
import type { Wake } from './wake.ts';

const WHITE = skin(0xe9ebe9, GEL), BLACK = skin(0x15171a), GREY = skin(0x8d9396), HANDLE: P3 = [0.1, 1.1, 0], PYLON: P3 = [0.35, 1.75, 0];

/** Open runabout with a tow pylon. */
function runabout(y: Yard, look: number) {
  const h = new Hull({ L: 6.4, B: 2.45, D: 0.82, bow: 0.22, stern: 0, rake: 1.5, counter: 0, enter: 0.62, deck: 0.42, transom: 0.93, vee: 0.42 }), c = skin([0x19324d, 0x7c1f1c, 0xe4e4df][look], GEL), seat = skin([0xd8cfbb, 0xe0ddd4, 0x8c5a3c][look]);
  y.hull(h, 0.04, 0xd8dad8, c, [0.5, 0.05, skin([0xc9a34a, 0xe5e3da, 0x24384c][look])]); y.deck(h, -2.95, 1.15, 0.2, skin(0x9a9c98, DECK)); y.deck(h, 1.15, 3.1, (x) => h.railAt(x) - 0.02, look ? WHITE : skin(0x8a5b36, TEAK));
  for (const s of [-1, 1]) for (let i = 0; i < 8; i++) { const a = -3.1 + i * 0.53, b = a + 0.53, w = (x: number) => s * (h.at(x, h.railAt(x)) - 0.02), v = (x: number) => s * (h.at(x, h.railAt(x)) - 0.24); y.b.quad([a, h.railAt(a), w(a)], [b, h.railAt(b), w(b)], [b, h.railAt(b), v(b)], [a, h.railAt(a), v(a)], WHITE); y.b.quad([a, h.railAt(a), v(a)], [b, h.railAt(b), v(b)], [b, 0.2, v(b)], [a, 0.2, v(a)], seat); }
  y.box(-2.55, 0.2, 0, 0.95, 0.52, 1.75, seat); y.box(-1.5, 0.2, 0, 0.42, 0.42, 1.7, seat); y.box(-1.28, 0.5, 0, 0.14, 0.42, 1.7, seat); for (const s of [-1, 1]) { y.box(0.05, 0.2, s * 0.5, 0.5, 0.36, 0.52, seat); y.box(-0.22, 0.5, s * 0.5, 0.12, 0.48, 0.5, seat); y.box(0.98, 0.2, s * 0.6, 0.35, 0.72, 0.85, WHITE); }
  // Windscreen, wheel, tow pylon, ladder and swim platform.
  y.b.patch([-1, -0.6, 0, 0.6, 1].map((z): P3[] => { const x = 1.42 - 0.6 * z * z; return [[x, 0.9, z * 0.98], [x - 0.24, 1.3, z * 0.9]]; }), skin(0x2b3a40, GEL)); y.b.lathe(0.72, 0.86, 0.5, [[0.17, 0], [0.19, 0.02], [0.17, 0.04]], BLACK, 12); y.beam([0.1, 0.2, 0], [PYLON[0], PYLON[1], 0], 0.06, GREY); y.beam([PYLON[0], PYLON[1] - 0.05, 0], [1.1, 0.8, 0.0], 0.035, GREY); y.box(-3.45, 0.13, 0, 0.55, 0.06, 1.9, skin(0x8a5b36, TEAK));
  y.beam([-3.0, 0.8, -0.9], [-3.0, 1.35, -0.9], 0.025, GREY);
}
function jetski(y: Yard, look: number) {
  const c = skin([0xc8d63a, 0xd9d9d6, 0x1f6fa3][look], GEL), h = new Hull({ L: 3.2, B: 1.18, D: 0.4, bow: 0.2, stern: 0, rake: 0.95, counter: 0.1, enter: 0.66, deck: 0.5, transom: 0.86, vee: 0.26 }); y.hull(h, 0.02, 0x1b1e21, skin(0x22262a, GEL), [0.24, 0.07, c]); y.deck(h, -1.55, 1.4, (x) => h.railAt(x) - 0.01, skin(0x2a2d30));
  const at = (x: number, w: number, top: number, low: number): P3[] => [[x, low, -w], [x, top - 0.05, -w * 0.62], [x, top, 0], [x, top - 0.05, w * 0.62], [x, low, w]]; y.b.patch([at(-1.45, 0.1, 0.5, 0.36), at(-1.3, 0.24, 0.74, 0.36), at(-0.3, 0.25, 0.8, 0.36), at(0.02, 0.24, 0.76, 0.36)], BLACK); y.b.patch([at(-0.02, 0.26, 0.77, 0.36), at(0.35, 0.36, 0.9, 0.36), at(0.72, 0.4, 0.9, 0.38), at(1.15, 0.33, 0.68, 0.42), at(1.52, 0.08, 0.56, 0.5)], c);
  y.beam([0.45, 0.88, 0], [0.32, 1.02, 0], 0.09, BLACK); y.beam([0.28, 1.03, -0.36], [0.32, 1.03, 0], 0.035, BLACK); y.beam([0.28, 1.03, 0.36], [0.32, 1.03, 0], 0.035, BLACK); for (const s of [-1, 1]) y.beam([0.62, 0.92, s * 0.2], [0.56, 1.06, s * 0.36], 0.05, BLACK, 0.09);
}
const BOOM = 1.36, RAKE = 0.13, HEEL = 0.2;
/** Board and sail with the wind over the port side; the other tack is its mirror image. */
function windsurfer(y: Yard, look: number) {
  const c = skin([0xe06b1f, 0xf0efe9, 0x2a8a8f][look], GEL), P = [[0xf2f1ea, 0xd3321f], [0x1e5fa0, 0xf2f1ea], [0xf0c420, 0x23303a]][look], n = 12;
  for (const top of [1, 0]) y.b.patch(Array.from({ length: n + 1 }, (_, i): P3[] => { const u = i / n, x = -1.25 + 2.5 * u, w = 0.33 * Math.min(1, 0.62 + 1.5 * u) * Math.sqrt(Math.max(0, 1 - Math.max(0, (u - 0.45) / 0.55) ** 2.4)), r = 0.14 * Math.max(0, (u - 0.55) / 0.45) ** 2, v = 0.03 + r + (top ? 0.11 * (1 - 0.6 * u) : 0); return [-1, -0.5, 0.5, 1].map((q): P3 => [x, v - (Math.abs(q) === 1 && top ? 0.05 : 0), q * w]); }), top ? c : WHITE, !top);
  y.beam([-1.12, 0.05, 0], [-1.2, -0.34, 0], 0.03, BLACK, 0.12); for (const x of [-0.45, -0.88]) y.beam([x, 0.17, -0.26], [x + 0.1, 0.17, -0.02], 0.07, BLACK, 0.03);
  // In the sail's own axes: up the mast, along the chord, and the belly to leeward.
  const foot: P3 = [0.12, 0.13, 0], H = 4.35, sheet = 0.2, at = (v: number, a: number, belly = 0): P3 => { const X = -a * Math.cos(sheet) + belly * Math.sin(sheet), Z = a * Math.sin(sheet) + belly * Math.cos(sheet), yy = v * H; return [foot[0] + X - RAKE * yy, foot[1] + yy * 0.985 - RAKE * a * 0.9, foot[2] + Z - HEEL * yy]; };
  const chord = (v: number) => (v < 0.3 ? 1.15 + (1.85 - 1.15) * (v / 0.3) ** 0.8 : 1.85 * (1 - ((v - 0.3) / 0.72) ** 1.35) + 0.22 * (v - 0.3)), rows = 15, cols = 7, belly = (v: number, a: number) => 0.13 * chord(v) * 4 * a ** 0.7 * (1 - a) * (1 - 0.35 * v);
  const pt = (i: number, j: number): P3 => { const v = 0.045 + (i / rows) * 0.955, a = j / cols; return at(v, a * chord(v), belly(v, a)); };
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const k = j === 0 ? 0x20252a : i > 10 ? P[1] : i > 2 && i < 8 && j > 0 && j < 5 ? 0x9fb4bb : i < 3 ? 0x2a2f35 : P[0]; y.b.quad(pt(i, j), pt(i, j + 1), pt(i + 1, j + 1), pt(i + 1, j), skin(k, GEL)); if (i % 2 === 1 && i > 1 && y.d > 1) { const a = pt(i, j), b = pt(i, j + 1); y.beam([a[0], a[1], a[2] - 0.012], [b[0], b[1], b[2] - 0.012], 0.022, BLACK); } }
  y.beam(at(0, 0), at(1.01, 0), 0.042, BLACK); const bv = BOOM / H; for (const s of [-1, 1]) for (let i = 0; i < 5; i++) { const q = (u: number): P3 => at(bv, u * 1.98, s * 0.2 * Math.sin(Math.PI * Math.min(1, u * 0.96 + 0.03)) + 0.05); y.beam(q(i / 5), q((i + 1) / 5), 0.03, BLACK); }
}
function skis(y: Yard, look: number) { const k = skin([0xd9d9d6, 0xc8452a, 0x2d7f86][look], GEL); for (const s of [-1, 1]) y.b.patch(Array.from({ length: 9 }, (_, i): P3[] => { const u = i / 8, x = -0.72 + 1.65 * u, v = 0.02 + 0.2 * Math.max(0, (u - 0.72) / 0.28) ** 2; return [[x, v, s * 0.14 - 0.075], [x, v, s * 0.14 + 0.075]]; }), k); y.beam([HANDLE[0], HANDLE[1], -0.16], [HANDLE[0], HANDLE[1], 0.16], 0.03, BLACK); for (const s of [-1, 1]) y.beam([HANDLE[0], HANDLE[1], s * 0.15], [HANDLE[0] + 0.45, HANDLE[1] + 0.02, 0], 0.012, BLACK); }

/** A body in its craft's axes: x ahead, y up, z to starboard. Port side first. */
interface Stance { hip: number[]; /** Where the hips face. */ fwd: number[]; /** Upright of hips and chest. */ hips: number[]; chest: number[]; look: number[]; feet: number[][]; knee: number[]; hands: number[][] }
/** Somebody who never lets go, as a plain mesh: riders of other craft. The caller disposes both. */
async function figure(name: Parameters<typeof kit>[0], s: Stance, lod: number): Promise<{ geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial }> {
  const k = await kit(name), blank = new THREE.MeshBasicMaterial(), S = new Sailor(k, blank, blank), w = S.want, V = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2]), F = V(s.fwd).normalize();
  w.hip.copy(V(s.hip)); facing(w.qP, F, V(s.hips)); facing(w.qC, F, V(s.chest)); facing(w.qH, V(s.look).normalize(), V([0, 1, 0])); w.fixed = [true, true];
  for (const i of [0, 1]) { w.foot[i].copy(V(s.feet[i])); w.knee[i].copy(V(s.knee)); w.toe[i].copy(F).setY(0).normalize(); w.hand[i].copy(V(s.hands[i])); }
  S.solve(1); const f = S.freeze(lod, /$^/), g = new THREE.BufferGeometry(); S.dispose(); blank.dispose();
  g.setAttribute('position', new THREE.Float32BufferAttribute(f.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(f.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(f.uv, 2)); g.setIndex(f.idx);
  return { geo: g, mat: new THREE.MeshStandardMaterial({ map: k.maps.albedo, normalMap: k.maps.normal, roughnessMap: k.maps.orm, aoMap: k.maps.orm, roughness: 1 }) };
}

const up = (x: number, z: number): P3 => [x, Math.sqrt(1 - x * x - z * z), z];
/** How each of them holds on. Feet are ankles. */
const STANCE: Record<'skier' | 'surf' | 'jet' | 'driver' | 'mate', Stance> = {
  skier: { hip: [-0.42, 0.66, 0], fwd: [1, 0.05, 0], hips: up(-0.1, 0), chest: up(-0.3, 0), look: [1, 0.05, 0], feet: [[0, 0.12, -0.14], [0.04, 0.12, 0.14]], knee: [1, 0.35, 0], hands: [[0.02, 1.1, -0.09], [0.02, 1.1, 0.09]] },
  surf: { hip: [-0.62, 0.74, -0.72], fwd: [0.35, 0, 1], hips: up(-0.08, -0.36), chest: up(-0.1, -0.42), look: [1, 0.02, 0.25], feet: [[-0.86, 0.24, -0.17], [-0.42, 0.24, -0.17]], knee: [0.25, 0.3, 1], hands: [[-0.74, 1.4, -0.36], [-0.3, 1.45, -0.3]] },
  jet: { hip: [-0.35, 0.91, 0], fwd: [1, 0, 0], hips: up(0.16, 0), chest: up(0.34, 0), look: [1, 0.02, 0], feet: [[-0.12, 0.46, -0.4], [-0.12, 0.46, 0.4]], knee: [1, 0.5, 0], hands: [[0.24, 1.07, -0.33], [0.24, 1.07, 0.33]] },
  driver: { hip: [0.05, 0.68, 0.5], fwd: [1, 0, 0], hips: up(-0.06, 0), chest: up(0.02, 0), look: [1, 0.02, 0], feet: [[0.62, 0.3, 0.4], [0.62, 0.3, 0.6]], knee: [0.5, 1, 0], hands: [[0.6, 0.93, 0.38], [0.6, 0.93, 0.62]] },
  // Somebody has to watch the skier.
  mate: { hip: [0.02, 0.68, -0.5], fwd: [-0.5, 0, 0.86], hips: up(0, 0), chest: up(-0.05, 0), look: [-1, 0, 0.25], feet: [[0.3, 0.3, -0.25], [0.1, 0.3, -0.05]], knee: [0.3, 1, 0.5], hands: [[-0.2, 0.78, -0.2], [0.2, 0.78, -0.3]] },
};
const CREWED: Record<RiderKind, (keyof typeof STANCE)[]> = { ski: ['driver', 'mate'], skier: ['skier'], surf: ['surf'], jet: ['jet'] }, NAMES = ['d1', 'k2', 'd2', 'k3'] as const;

interface Prop { r: Rider; root: THREE.Group; body: THREE.Mesh; crew: THREE.Group; heave: number; roll: number; pitch: number; acc: { track: BoatSim } }

/** What stands in for a boat where a rider leaves a wake, which only looks at place, speed and size: no boat of the garage, so it has no id in its spec. */
export function trail(kind: RiderKind, id: string) { const [hl, hb] = SIZE[kind]; return { id, x: 0, z: 0, shX: 0, shZ: 0, stw: 0, heel: 0, foiling: 0, R: [1, 0, 0, 0, 1, 0, 0, 0, 1], spec: { hull: { loa: hl * 2, beam: hb * 2, lwl: hl * 1.7 } } } as unknown as BoatSim; }

/** Motor boat and skier, windsurfers and jet skis, with their riders, spray and wakes. */
export class Beach {
  readonly root = new THREE.Group(); readonly sports: Watersports; private readonly high: boolean; private readonly paint; private readonly props: Prop[] = []; private readonly shapes = new Map<string, THREE.BufferGeometry>(); private readonly people: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = []; private readonly ropes: { boat: Prop; skier: Prop; mesh: THREE.Mesh }[] = []; private readonly line = new THREE.CylinderGeometry(1, 1, 1, 4, 1).rotateX(Math.PI / 2); private readonly cord = new THREE.MeshStandardMaterial({ color: 0xd8cf5a, roughness: 0.7 });
  private dead = false; nearest = 1e9;
  constructor(sports: Watersports, atm: Atmosphere, high: boolean) {
    this.sports = sports; this.high = high; this.paint = shipMaterial(atm); hazed(this.cord, atm); const figures = new Map<string, Promise<THREE.Mesh>>();
    for (const p of sports.parties) {
      const mine: Prop[] = [];
      for (const r of p.riders) {
        const look = r.look % 3, body = new THREE.Mesh(this.shape(r.kind, look), this.paint.material), root = new THREE.Group(), crew = new THREE.Group(); root.rotation.order = 'YZX'; root.visible = false; body.castShadow = body.receiveShadow = high; root.add(body, crew); this.root.add(root);
        const q: Prop = { r, root, body, crew, heave: 0, roll: 0, pitch: 0, acc: { track: trail(r.kind, `${p.w.x}${p.w.z}${r.kind}${r.phase}`) } }; mine.push(q); this.props.push(q);
        CREWED[r.kind].forEach((s, i) => { const name = NAMES[(r.look + i) % NAMES.length], key = name + s; let f = figures.get(key); if (!f) figures.set(key, f = figure(name, STANCE[s], high ? 1 : 2).then(({ geo, mat }) => { hazed(mat, atm); if (this.dead) { geo.dispose(); mat.dispose(); } else this.people.push({ geo, mat }); return new THREE.Mesh(geo, mat); })); void f.then((m) => { if (this.dead) return; const c = m.clone(); c.castShadow = high; crew.add(c); }).catch((e: unknown) => console.warn('Riders could not be loaded', e)); });
      }
      if (p.w.kind === 'ski') { const mesh = new THREE.Mesh(this.line, this.cord); mesh.visible = false; this.root.add(mesh); this.ropes.push({ boat: mine[0], skier: mine[1], mesh }); }
    }
  }
  private shape(kind: RiderKind, look: number) { const k = kind + look; let g = this.shapes.get(k); if (!g) { const y = new Yard(this.high ? 2 : 1, look); ({ ski: runabout, jet: jetski, surf: windsurfer, skier: skis })[kind](y, look); g = y.b.mesh(this.paint.material)!.geometry; this.shapes.set(k, g); } return g; }
  update(env: Env, t: number, dt: number, cam: THREE.Vector3, spray: Spray, wake: Wake) {
    this.nearest = 1e9; let i = 0;
    for (const p of this.sports.parties) for (const r of p.riders) {
      const q = this.props[i++], g = q.root, dx = r.x - cam.x, dz = r.z - cam.z, d = Math.sqrt(dx * dx + dz * dz); if (!p.out || d > 2600) { g.visible = false; continue; } g.visible = true; this.nearest = Math.min(this.nearest, d); q.crew.visible = d < (this.high ? 700 : 350); const L = SIZE[r.kind][0];
      const a = env.map.shelterAt(r.x, r.z), cut = r.kind === 'ski' ? 1 : 2, h0 = env.waves.height(r.x - r.hx * L * 0.6, r.z - r.hz * L * 0.6, a, cut) + (env.wash?.height(r.x, r.z) ?? 0), h1 = env.waves.height(r.x + r.hx * L * 0.7, r.z + r.hz * L * 0.7, a, cut) + (env.wash?.height(r.x, r.z) ?? 0), f = 1 - Math.exp(-dt * 9);
      const plane = clamp(r.v / 7, 0, 1), chop = 0.03 * Math.sin(t * 9 + r.phase) * plane, trim = (r.kind === 'ski' ? 0.055 : r.kind === 'jet' ? 0.07 : 0.03) * plane, lift = (r.kind === 'ski' ? 0.07 : 0.06) * plane;
      q.heave += ((h0 + h1) / 2 + lift + chop * 0.6 - q.heave) * f; q.pitch += ((h1 - h0) / (L * 1.3) * 0.6 + trim + chop * 0.4 - q.pitch) * f; let side = 1, roll = r.lean * (r.kind === 'skier' ? 1.15 : r.kind === 'ski' ? 0.75 : 0.9);
      if (r.kind === 'surf') { const w = wrap(env.meanFrom - Math.atan2(r.hx, -r.hz)); side = w < 0 ? 1 : -1; roll = clamp(r.lean * 0.5, -0.3, 0.3) - side * 0.05; g.scale.z = side; roll *= side; } q.roll += (roll - q.roll) * f;
      g.position.set(r.x, q.heave, r.z); g.rotation.set(q.roll * side, Math.atan2(-r.hz, r.hx), q.pitch);
      const w = q.acc.track; w.x = r.x; w.z = r.z; w.stw = r.v * (r.kind === 'surf' || r.kind === 'skier' ? 0.7 : 1); w.heel = q.roll; w.R[0] = r.hx; w.R[6] = r.hz; if (d < 170) wake.track(w, dt); if (d < 260 && r.v > 4) this.splash(r, q, spray, dt);
    }
    for (const o of this.ropes) { const m = o.mesh; m.visible = o.boat.root.visible && o.skier.root.visible; if (!m.visible) continue; o.boat.root.updateMatrixWorld(); o.skier.root.updateMatrixWorld(); from.set(PYLON[0], PYLON[1], 0).applyMatrix4(o.boat.root.matrixWorld); to.set(HANDLE[0] + 0.45, HANDLE[1] + 0.02, 0).applyMatrix4(o.skier.root.matrixWorld); const L = from.distanceTo(to), thick = Math.max(0.008, cam.distanceTo(from) * 0.00035); m.position.copy(from).add(to).multiplyScalar(0.5); m.lookAt(to); m.scale.set(thick, thick, L); }
  }
  private splash(r: Rider, q: Prop, spray: Spray, dt: number) {
    const [l, b] = SIZE[r.kind], k = { ski: 34, skier: 46, jet: 60, surf: 22 }[r.kind], n = Math.floor(k * (r.v / 10) ** 2 * dt * 3 + Math.random());
    for (let i = 0; i < n; i++) { const hard = clamp(Math.abs(q.roll) * 2, 0, 1), s = r.kind === 'skier' ? -Math.sign(q.roll || 1) * (Math.random() < 0.85 ? 1 : -1) : Math.random() < 0.5 ? 1 : -1, a = l * (Math.random() * 1.1 - 0.9), out = s * (0.8 + Math.random() * 2) * (r.kind === 'skier' ? 0.6 + hard * 2 : 1), up = (0.5 + Math.random() * 1.4) * (r.kind === 'skier' ? 0.6 + hard * 1.6 : 1), o = s * b * 0.9; spray.emit(r.x + r.hx * a - r.hz * o, q.heave + 0.05, r.z + r.hz * a + r.hx * o, r.hx * r.v * 0.45 - r.hz * out, up, r.hz * r.v * 0.45 + r.hx * out, 0.05 + Math.random() ** 2 * 0.2, 0.35 + Math.random() * 0.45); }
    // The jet leaves a plume astern.
    if (r.kind === 'jet' && Math.random() < dt * 26) spray.emit(r.x - r.hx * l, q.heave + 0.2, r.z - r.hz * l, r.hx * r.v * 0.2 + (Math.random() - 0.5), 1.8 + Math.random() * 1.6, r.hz * r.v * 0.2 + (Math.random() - 0.5), 0.12 + Math.random() * 0.2, 0.7);
  }
  dispose() { this.dead = true; this.root.removeFromParent(); for (const g of this.shapes.values()) g.dispose(); for (const p of this.people) { p.geo.dispose(); p.mat.dispose(); } this.line.dispose(); this.cord.dispose(); this.paint.material.dispose(); }
}
const from = new THREE.Vector3(), to = new THREE.Vector3();
