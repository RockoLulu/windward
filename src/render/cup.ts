import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BoatSim } from '../sim/boat.ts';
import { HullShape, derive, type BoatSpec } from '../sim/boats.ts';
import { DEG, clamp, lerp, smooth } from '../sim/math.ts';
import { V, box, deckGeometry, lidGeometry, tube, type Livery } from './boatParts.ts';
import type { BoatView } from './boatModel.ts';
import type { Mate } from '../game/company.ts';
import { Crew, CupCrew, TRENCH, trench } from './crew.ts';
import { DARK_UV, SIDE, contrast, cupHullTexture, cupJibTexture, cupMainTexture } from './foilerArt.ts';
import { FoilSail, armAngle, armPoint, bake, carbon, ghost, loft, release, torpedo, wing, type Part } from './foilers.ts';
import { WindSigns } from './windSigns.ts';
import { quality } from './assets.ts';

/** Outline of the big foiler: fine bow, wide flat deck, slab sides. The floating hull below it follows the physics. */
class CupShape extends HullShape {
  override half(s: number) {
    const { beam, transom, maxAt } = this.h, b = beam / 2; if (s < maxAt) return b * (transom + (1 - transom) * (1 - ((maxAt - s) / maxAt) ** 2));
    const t = (s - maxAt) / (1 - maxAt); return b * Math.max(0.035, Math.pow(1 - Math.pow(t, 1.95), 0.92));
  }
  override sheer(s: number) { return lerp(this.h.fStern, this.h.fBow, s) - 0.1 * Math.sin(Math.PI * s) - 0.3 * smooth(0.8, 1, s) ** 1.5; }
  /** Flat floor, without the bustle. */
  floor(s: number) { return -this.tc + 0.16 * smooth(0.25, 0, s) + (this.tc + 0.34) * Math.pow(clamp((s - 0.5) / 0.5, 0, 1), 1.9); }
  /** The bustle: a narrow keel body that touches first and seals the gap to the water. */
  bustle(s: number) { return this.floor(s) - 0.44 * smooth(0.05, 0.2, s) * (1 - 0.55 * smooth(0.72, 1, s)); }
}

function hullSkin(sh: CupShape): THREE.BufferGeometry {
  const NS = 56, pos: number[] = [], idx: number[] = [], rows: number[][] = [];
  for (let i = 0; i <= NS; i++) {
    const s = 1 - Math.pow(1 - i / NS, 1.3), h = sh.half(s), y = sh.sheer(s), f = sh.floor(s), k = sh.bustle(s), t = Math.min(1, h / 1.1), top = y - f;
    // Keel, bustle flank, floor, soft chine, topside, shoulder, chamfer up to the deck edge.
    const half: [number, number][] = [[0, k], [0.1 * t, k + 0.005], [0.17 * t, k + 0.05], [0.24 * t, lerp(k, f, 0.6)], [0.4 * t, f - 0.02], [0.52 * t + 0.02 * h, f], [h * 0.7, f + 0.05 * top], [h * 0.82, f + 0.11 * top], [h * 0.9, f + 0.22 * top], [h * 0.965, f + 0.46 * top], [h, y - 0.3 * t], [h - 0.05 * t, y - 0.24 * t], [h - 0.3 * t, y - 0.01], [h - 0.34 * t, y]];
    const ring = [...half.slice(1).reverse().map(([z, yy]) => [-z, yy]), ...half]; const r: number[] = [];
    for (const [z, yy] of ring) { r.push(pos.length / 3); pos.push(sh.x(s) + 0.12 * (yy - y) * smooth(0.9, 1, s), yy, z); } rows.push(r);
  }
  const n = rows[0].length; for (let i = 0; i < NS; i++) for (let j = 0; j < n - 1; j++) { const a = rows[i][j], b = rows[i + 1][j]; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  for (const r of [rows[0], rows[NS]]) { const c = pos.length / 3; pos.push(pos[r[0] * 3], (pos[r[0] * 3 + 1] + pos[r[n >> 1] * 3 + 1]) / 2, 0); for (let j = 0; j < n - 1; j++) if (r === rows[0]) idx.push(c, r[j + 1], r[j]); else idx.push(c, r[j], r[j + 1]); idx.push(...(r === rows[0] ? [c, r[0], r[n - 1]] : [c, r[n - 1], r[0]])); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return toCreasedNormals(g, 0.42);
}

interface Geo { hull: THREE.BufferGeometry; fixed: THREE.BufferGeometry; wires: THREE.BufferGeometry; mast: THREE.BufferGeometry; arm: THREE.BufferGeometry; rudder: THREE.BufferGeometry; lid: THREE.BufferGeometry; shape: CupShape }
let shared: Geo | null = null;
const mastHalf = (v: number) => lerp(0.185, 0.075, v * v * 0.6 + v * 0.4);

/** Everything but paint and cloth is the same on every boat of the class, so it is built once. */
function geometry(s: BoatSpec): Geo {
  if (shared) return shared;
  const sh = new CupShape(s.hull, derive(s.id).shape.tc), L = s.hull.loa, B = s.hull.beam, S = (x: number) => clamp(x / L + 0.5, 0, 1), F = s.flight!, A = F.arm!, dark = 0x121417, mid = 0x2a2e33, metal = 0x6d747a;
  const x0 = s.crew.x - 3.35, x1 = s.crew.x + 3.4;
  // --- hull, deck and trenches in one skin with one texture
  const skin = hullSkin(sh), deck = deckGeometry(sh, [{ s0: S(x0), s1: S(x1), w0: TRENCH.w0, w1: TRENCH.w1, h: -TRENCH.floor, color: 0 }], 0xffffff, 0.02), uvS: number[] = [], uvD: number[] = [];
  const p = skin.attributes.position; for (let i = 0; i < p.count; i += 3) { const side = p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2) >= 0 ? 0 : 0.25; for (let j = i; j < i + 3; j++) uvS.push(S(p.getX(j)), side + clamp((p.getY(j) - SIDE[0]) / (SIDE[1] - SIDE[0]), 0.012, 0.988) * 0.25); }
  const d = deck.attributes.position; for (let i = 0; i < d.count; i++) { const x = d.getX(i), z = d.getZ(i), y = d.getY(i), st = S(x), h = sh.half(st), t = Math.min(1, h / 1.1), dy = sh.sheer(st) - y; if (dy > 0.05) uvD.push(...DARK_UV); else uvD.push(st, 0.5 + (0.5 - z / B) * 0.5); d.setZ(i, z * (h - 0.33 * t) / h); if (dy > 0.05) d.setZ(i, z); }
  deck.deleteAttribute('color'); skin.setAttribute('uv', new THREE.Float32BufferAttribute(uvS, 2)); deck.setAttribute('uv', new THREE.Float32BufferAttribute(uvD, 2));
  const hull = joined(skin, deck);
  // --- mast: D-section wing spar that turns with the main
  const m = s.mast, H = m.height, mast: Part[] = [], st = [], MS = 9;
  for (let i = 0; i <= MS; i++) { const v = i / MS, w = mastHalf(v); st.push({ w, y: H * v }); }
  { const N = 14, pos: number[] = [], idx: number[] = []; for (const q of st) for (let j = 0; j <= N; j++) { const a = (j / N) * Math.PI * 2, c = Math.cos(a); pos.push(c > 0 ? c * q.w * 1.75 : c * q.w * 0.9, q.y, Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), c > 0 ? 1 : 0.5) * q.w); } for (let k = 0; k < MS; k++) for (let j = 0; j < N; j++) { const a = k * (N + 1) + j, b = a + N + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); mast.push({ g, c: dark }); }
  mast.push({ g: tube(V(0.05, H, 0), V(0.05, H + 0.5, 0), 0.02), c: metal }, { g: box(0.32, 0.05, 0.14, 0.02, H + 0.02, 0), c: mid });
  // --- foil arm in its lowered position, about the hinge: swept strut, bulb, wing
  const arm: Part[] = [], AS = 12, as = [];
  for (let i = 0; i <= AS; i++) { const t = i / AS, q = armPoint(A, t), r = armPoint(A, Math.min(1, t + 0.02)).sub(armPoint(A, Math.max(0, t - 0.02))).normalize(), ch = lerp(1.0, 0.72, smooth(0, 0.5, t)) * lerp(1, 0.9, t); as.push({ lead: V(ch * 0.36, q.y, q.z), dir: V(0, r.z, -r.y), chord: ch, thick: lerp(0.24, 0.15, smooth(0, 0.4, t)) }); }
  const end = armPoint(A, 1); arm.push({ g: loft(as, false), c: dark }, { g: torpedo(2.3, 0.19, 0.12, end.y, end.z), c: 0x17191c }, { g: wing({ span: F.span, chord: F.chord, tip: F.tipChord, sweep: 0.42, droop: 0.42, thick: 0.13 }).translate(0, end.y, end.z), c: dark });
  // --- rudder: strut, elevator, little bulb
  const R = s.rudder, rs = []; for (let i = 0; i <= 6; i++) { const t = i / 6, ch = lerp(R.chord, R.tipChord, t); rs.push({ lead: V(ch * 0.3 - R.sweep * t, 0.25 - (R.span + 0.25) * t, 0), dir: V(0, 0, 1), chord: ch, thick: 0.13 }); }
  const rudder: Part[] = [{ g: loft(rs, true), c: dark }, { g: torpedo(0.9, 0.075, 0, -R.span, 0), c: dark }, { g: wing({ span: F.tailSpan, chord: F.tailChord, tip: F.tailChord * 0.5, sweep: 0.12, droop: 0.05, thick: 0.11 }).translate(0, -R.span, 0), c: dark }];
  // --- everything fixed to the hull
  const J = s.jib!, dk = (x: number) => sh.sheer(S(x)), hy = J.y + J.luff + 0.2, parts: Part[] = [], wires: Part[] = [], line = (a: THREE.Vector3, b: THREE.Vector3, r: number) => wires.push({ g: tube(a, b, r, r, 5), c: 0x30353a }), add = (g: THREE.BufferGeometry, c = dark) => parts.push({ g, c });
  add(tube(V(L * 0.455, dk(L * 0.455) + 0.02, 0), V(L * 0.5 + 0.95, dk(L * 0.5) + 0.08, 0), 0.085, 0.045, 10)); add(tube(V(L * 0.5 + 0.9, dk(L * 0.5) + 0.07, 0), V(L * 0.488, sh.floor(0.99) - 0.02, 0), 0.012, 0.012, 5), metal);
  line(V(J.x + 0.03, dk(J.x), 0), V(J.xHead, hy, 0), 0.019); add(tube(V(J.x, dk(J.x) - 0.02, 0), V(J.x, dk(J.x) + 0.12, 0), 0.07, 0.05, 10), mid);
  for (const z of [-1, 1]) {
    const ch = V(m.x - 0.75, dk(m.x) + 0.02, z * (sh.half(S(m.x)) - 0.28)), tip = V(lerp(m.x, s.main.xHead, 0.46) - 0.35, m.deckY + H * 0.46, z * 1.35), hd = V(J.xHead - 0.5, hy, z * 0.1);
    line(ch, tip, 0.016); line(tip, hd, 0.014); add(tube(V(tip.x + 0.38, tip.y - 0.04, z * 0.08), tip, 0.045, 0.028, 6)); add(tube(V(ch.x, ch.y - 0.05, ch.z), V(ch.x, ch.y + 0.35, ch.z), 0.035, 0.02, 6), mid);
    // Hinge housing on the topside.
    const e = new THREE.SphereGeometry(1, 16, 10); e.scale(0.74, 0.34, 0.24); add(e.translate(A.x, A.y + 0.08, z * (A.z + 0.1)));
    // Trench coaming, pedestals, wheels, trim boxes.
    const n = 16; for (const w of [TRENCH.w0, TRENCH.w1]) for (let i = 0; i < n; i++) { const a = lerp(x0, x1, i / n), b = lerp(x0, x1, (i + 1) / n), at = (x: number) => { const h = sh.half(S(x)), t = Math.min(1, h / 1.1); return V(x, dk(x) + 0.03, z * w * (h - 0.33 * t)); }; add(tube(at(a), at(b), 0.035, 0.035, 5), mid); }
    for (let i = 0; i < 4; i++) {
      const c = trench(s, z > 0 ? i : i + 4), y = dk(c.x), zz = z * sh.half(S(c.x)) * TRENCH.z, fl = y - TRENCH.floor;
      if (i === 0) { const w = new THREE.TorusGeometry(0.21, 0.018, 6, 22).rotateY(Math.PI / 2).rotateZ(-0.35); add(w.translate(c.x + 0.46, y - 0.03, zz)); add(tube(V(c.x + 0.5, y - 0.04, zz), V(c.x + 0.66, fl, zz), 0.035), mid); add(tube(V(c.x + 0.45, y - 0.03, zz - 0.2), V(c.x + 0.45, y - 0.03, zz + 0.2), 0.014, 0.014, 5)); }
      else if (i === 1) add(box(0.16, 0.05, 0.3, c.x + 0.45, y - 0.22, zz), mid);
      else { add(tube(V(c.x + 0.64, fl, zz), V(c.x + 0.62, y - 0.18, zz), 0.05), mid); for (const q of [-1, 1]) { add(tube(V(c.x + 0.62, y - 0.18, zz), V(c.x + 0.62, y - 0.18 - q * 0.07, zz + q * 0.09), 0.02, 0.02, 5), metal); add(tube(V(c.x + 0.62, y - 0.18 - q * 0.07, zz + q * 0.09), V(c.x + 0.62, y - 0.18 - q * 0.07, zz + q * 0.3), 0.022, 0.022, 6)); } }
    }
    add(box(0.55, 0.012, 0.34, L * 0.2, dk(L * 0.2) + 0.035, z * 0.42), 0x07080a);
  }
  // Traveller, jib track, mast step, camera pods on the quarter.
  add(box(0.07, 0.035, 2.3, s.main.x - s.main.foot * 1.0 - 0.35, dk(s.main.x - s.main.foot) + 0.035, 0)); add(box(0.07, 0.035, 1.9, J.x - J.foot + 0.12, dk(J.x - J.foot) + 0.05, 0), mid);
  { const e = new THREE.SphereGeometry(1, 18, 10); e.scale(0.62, 0.16, 0.42); add(e.translate(m.x, dk(m.x) + 0.02, 0), mid); }
  for (const z of [-0.7, 0.7]) { add(tube(V(-L * 0.478, dk(-L * 0.478), z), V(-L * 0.478, dk(-L * 0.478) + 0.42, z), 0.018, 0.014, 6)); const e = new THREE.SphereGeometry(0.075, 10, 8); add(e.translate(-L * 0.478, dk(-L * 0.478) + 0.47, z)); }
  return shared = { hull, fixed: bake(parts), wires: bake(wires), mast: bake(mast), arm: bake(arm), rudder: bake(rudder), lid: lidGeometry(sh), shape: sh };
}
function joined(a: THREE.BufferGeometry, b: THREE.BufferGeometry) {
  const g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'uv']) { const p = a.attributes[k].array, q = b.attributes[k].array, r = new Float32Array(p.length + q.length); r.set(p); r.set(q, p.length); g.setAttribute(k, new THREE.BufferAttribute(r, a.attributes[k].itemSize)); } return g;
}

const lidMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });

export class CupModel implements BoatView {
  readonly root = new THREE.Group(); readonly livery: Livery;
  private readonly s: BoatSpec;
  private readonly mast = new THREE.Group(); private readonly arms: THREE.Group[] = []; private readonly rudder = new THREE.Group(); private readonly rake = new THREE.Quaternion();
  private readonly main: FoilSail; private readonly jib: FoilSail; private readonly crew: CupCrew; /** Players on board, with bodies of their own. */ people?: Crew; private readonly tint: number; private readonly lid: THREE.Mesh; private readonly wet: THREE.Mesh[] = [];
  private readonly signs: WindSigns; private tick = Math.floor(Math.random() * 3); private readonly q = new THREE.Quaternion();

  constructor(sim: BoatSim, l: Livery) {
    const s = this.s = sim.spec, g = geometry(s), sh = g.shape, L = s.hull.loa, m = s.mast, F = s.flight!; this.livery = l;
    const add = (q: THREE.BufferGeometry, mat: THREE.Material, p: THREE.Object3D = this.root, shadow = true) => { const e = new THREE.Mesh(q, mat); e.castShadow = shadow; e.receiveShadow = true; e.userData.shared = true; p.add(e); return e; };
    const paint = quality.high ? new THREE.MeshPhysicalMaterial({ map: cupHullTexture(s, l), clearcoat: 1, clearcoatRoughness: 0.06, side: THREE.DoubleSide, shadowSide: THREE.BackSide }) : new THREE.MeshStandardMaterial({ map: cupHullTexture(s, l), side: THREE.DoubleSide, shadowSide: THREE.BackSide });
    paint.onBeforeCompile = (q) => {
      // Gloss on the topsides, non-skid on deck; grazing sun needs the shadow lifted off the skin.
      q.fragmentShader = q.fragmentShader.replace('#include <roughnessmap_fragment>', 'float dk = step(0.5, vMapUv.y), roughnessFactor = mix(0.26, 0.82, dk);')
        .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('vDirectionalShadowCoord[ i ]', '(vDirectionalShadowCoord[ i ] + vec4(0.0, 0.0, -0.0006 / max(0.06, abs(dot(normalize(vNormal), directionalLight.direction))), 0.0))'))
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= 1.0 - dk;\n#endif');
    };
    paint.customProgramCacheKey = () => 'cup';
    const hull = add(g.hull, paint); hull.userData.shared = false; hull.userData.keep = true;
    // Wires are too thin for the shadow map, they would only leave dashes on the sails.
    add(g.fixed, carbon()); add(g.wires, carbon(), this.root, false); this.lid = add(g.lid, lidMat, this.root, false); this.lid.receiveShadow = false; this.lid.renderOrder = 5;
    this.rake.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(s.main.xHead - m.x, m.height, 0).normalize());
    this.mast.position.set(m.x, m.deckY - 0.12, 0); add(g.mast, carbon(), this.mast); this.root.add(this.mast);
    const A = F.arm!; for (const z of [-1, 1]) { const p = new THREE.Group(); p.position.set(A.x, A.y, z * A.z); p.scale.z = z; add(g.arm, carbon(), p); this.wet.push(ghost(g.arm, p)); this.arms.push(p); this.root.add(p); }
    this.rudder.position.set(s.rudder.x, s.rudder.yTop, 0); add(g.rudder, carbon(), this.rudder); this.wet.push(ghost(g.rudder, this.rudder)); this.root.add(this.rudder);
    const foot = (x0: number) => (d: number) => sh.sheer(clamp((x0 - d) / L + 0.5, 0.02, 1)) + 0.045;
    this.main = new FoilSail('main', cupMainTexture(l), true, { foot: foot(s.main.x), half: (v) => mastHalf(v) * 0.96, close: 1.5, draft: 0.085, twist: 5, roach: 0.1, flutter: 0.35, peak: 0.05 }); this.jib = new FoilSail('jib', cupJibTexture(l), true, { foot: foot(s.jib!.x), half: () => 0.012, close: 6, draft: 0.095, twist: 5, roach: 0.035, flutter: 0.7, peak: 0 });
    this.root.add(this.main.mesh, this.jib.mesh);
    this.signs = new WindSigns(this.root, L, new THREE.Vector3(s.main.xHead, m.deckY + m.height + 0.4, 0), [{ sail: 1, cloth: this.jib, luff: [0.15, 0.36, 0.58], leech: [], dark: true }, { sail: 0, cloth: this.main, luff: [], leech: [0.33, 0.57, 0.81] }]);
    const c = contrast(l); this.tint = c.hot; this.crew = new CupCrew(s, sh, c.hot, c.lite); this.root.add(this.crew.root);
  }

  update(b: BoatSim, t: number, dt: number, dist: number, rain: number, detail: boolean) {
    const R = b.R, cg = b.cg0y, A = this.s.flight!.arm!, [M, J] = b.sails;
    this.root.position.set(b.x - R[1] * cg, b.y - R[4] * cg, b.z - R[7] * cg); this.root.quaternion.set(b.qx, b.qy, b.qz, b.qw);
    // The spar over-rotates a little so that the leeward skin runs on smoothly.
    this.mast.quaternion.copy(this.rake).multiply(this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, M.beta * 1.25));
    this.arms.forEach((p, i) => { p.rotation.x = (i ? -1 : 1) * armAngle(A, b.arms[i]); });
    this.rudder.rotation.y = b.rudder;
    if (dist < 80 || this.tick++ % 3 === 0) { this.main.update(M, b, t); this.jib.update(J, b, t); }
    // Leeward trench ducks once the foot of the main swings over it.
    const duck = smooth(8, 13, Math.abs(M.beta) / DEG); this.crew.update(t, dist < (quality.high ? 45 : 24), M.beta < 0 ? duck : 0, M.beta > 0 ? duck : 0);
    // Clear of the water there is no sea to keep out, and a lid would only punch holes in it.
    this.lid.visible = b.foiling < 0.5;
    for (const w of this.wet) w.visible = detail && dist < 90;
    this.signs.update(b, t, dt, dist, detail && dist < 110 && b.furl < 0.2); this.people?.pose(b, t, dt, dist, rain);
  }
  play(b: BoatSim, l: Mate[] | null) { this.crew.play(l); if (l && !this.people) { this.people = new Crew(b, this.tint, 0); this.root.add(this.people.root); } else if (!l && this.people) { this.people.dispose(); this.people.root.removeFromParent(); this.people = undefined; } this.people?.play(b, l); }
  dispose() {
    this.crew.dispose(); this.people?.dispose(); for (const o of [this.main.mesh, this.jib.mesh]) { o.geometry.dispose(); const m = o.material as THREE.MeshStandardMaterial; m.map?.dispose(); m.dispose(); o.userData.shared = true; }
    this.root.traverse((o) => { const m = o as THREE.Mesh; if (m.userData.keep) { const k = m.material as THREE.MeshStandardMaterial; k.map?.dispose(); k.dispose(); m.userData.shared = true; } });
    release(this.root);
  }
}
