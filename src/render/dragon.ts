import * as THREE from 'three';
import type { BoatSim, SailState } from '../sim/boat.ts';
import type { BoatSpec, Upgrades } from '../sim/boats.ts';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { V, lidGeometry, merge, tube, type Livery } from './boatParts.ts';
import { SailMesh, std, type BoatView } from './boatModel.ts';
import type { Mate } from '../game/company.ts';
import { Crew } from './crew.ts';
import { BLACK, DYNEEMA, JIBSHEET, LINE, Ropes, SATIN, SHEET, hardwareMaterial, rope } from './hardware.ts';
import { SPREAD, STOCK, deckMaterial, dragonBlade, dragonCloth, dragonDeck, dragonGear, dragonHull, dragonKeel, dragonKite, dragonTiller, hullMaterial, linesOf, type DragonGear } from './dragonParts.ts';
import { glowMaterial, quality } from './assets.ts';
import { WindSigns, type Dressed } from './windSigns.ts';

const MR = 0.052;
/** Shapes are the same for every Dragon; only paint, cloth and spars differ. */
interface Shapes { hull: THREE.BufferGeometry; keel: THREE.BufferGeometry; blade: THREE.BufferGeometry; deck: THREE.BufferGeometry; lid: THREE.BufferGeometry; tiller: ReturnType<typeof dragonTiller>; mast: THREE.BufferGeometry; boom: THREE.BufferGeometry; pole: THREE.BufferGeometry; wires: THREE.BufferGeometry; gear: DragonGear }
let shapes: Shapes | null = null;
/** Rake of the rudder stock. */
const RAKE = Math.atan2(STOCK.fx - STOCK.x, STOCK.y - STOCK.fy);

function build(sim: BoatSim): Shapes {
  if (shapes) return shapes;
  const s = sim.spec, sh = sim.d.shape, gear = dragonGear(s, sh, MR), m = s.mast, top = m.deckY + m.height, { sheer } = linesOf(sh), L = s.hull.loa, bm = s.main;
  const at = (y: number) => V(lerp(m.x, bm.xHead, (y - m.deckY) / m.height), y, 0), mast: THREE.BufferGeometry[] = [], wires: THREE.BufferGeometry[] = [], w = 0.0032;
  // Oval section, thinning above the hounds.
  { const y1 = gear.hounds.y - 0.3; const lower = tube(at(m.deckY - 0.3), at(y1), MR, MR, 14), upper = tube(at(y1), at(top), MR, MR * 0.5, 14); for (const g of [lower, upper]) { g.scale(1, 1, 0.8); mast.push(g); } }
  const ys = m.deckY + (gear.hounds.y - m.deckY) * 0.52, root = at(ys);
  for (const z of [-1, 1]) {
    const tip = V(root.x - 0.17, ys + 0.05, z * SPREAD), c = V(gear.chain.x, gear.chain.y + 0.03, z * gear.chain.z); mast.push(tube(root, tip, 0.02, 0.011, 8)); { const g = new THREE.SphereGeometry(0.016, 8, 6); g.translate(tip.x, tip.y, tip.z); mast.push(g); }
    wires.push(tube(c, tip, w, w, 5), tube(tip, gear.hounds, w, w, 5), tube(V(c.x - 0.09, c.y, c.z), at(ys - 0.08), w, w, 5));
  }
  const fs = V(s.jib!.x + 0.035, sheer(s.jib!.x) + 0.1, 0); wires.push(tube(fs, gear.hounds, w * 1.25, w * 1.25, 5), tube(V(-L * 0.47, sheer(-L * 0.47) + 0.04, 0), V(bm.xHead - 0.14, top + 0.01, 0), w * 0.8, w * 0.8, 5));
  const P = s.kite!.pole!, end = (x: number) => new THREE.SphereGeometry(0.03, 10, 8).scale(1.7, 0.8, 0.8).translate(x, 0, 0);
  shapes = {
    hull: dragonHull(sh), keel: dragonKeel(), blade: dragonBlade(), deck: dragonDeck(sh), lid: lidGeometry(sh), tiller: dragonTiller(RAKE), gear,
    mast: merge(mast), wires: merge(wires), boom: merge([tube(V(0, 0, 0), V(-bm.foot * 1.03, 0.018, 0), 0.045, 0.04, 12).scale(1, 1.15, 0.85)]), pole: merge([tube(V(0.03, 0, 0), V(P - 0.03, 0, 0), 0.027, 0.027, 10), end(0), end(P)]),
  };
  return shapes;
}

/** Symmetric spinnaker between the end of the pole and the sheet, full in the middle and round in the shoulders. */
class Spinnaker extends SailMesh {
  /** Lower corners to port and to starboard. They change jobs when the boat gybes, the sail does not. */
  readonly port = new THREE.Vector3(); readonly star = new THREE.Vector3();
  private last = -1; private out = 0;
  override update(S: SailState, b: BoatSim, t: number, hoist: number, wind: number) {
    this.mesh.visible = hoist > 0.03; if (!this.mesh.visible) { this.last = -1; return; }
    const p = S.spec, m = b.spec.mast, L = b.spec.kite!.pole!, lee = Math.sign(S.beta) || 1, NU = this.nu, NV = this.nv, k = this.last < 0 ? 1 : 1 - Math.exp(-Math.max(0, t - this.last) * 6); this.last = t;
    const tx = m.x + Math.cos(b.pole) * L, tz = Math.sin(b.pole) * L, w0 = p.foot * lerp(0.25, 1, hoist), cx = tx - Math.cos(S.beta) * w0, cz = tz + Math.sin(S.beta) * w0, lift = 0.35 * smooth(0.1, 0.6, 1 - S.pos);
    const tack = lee > 0 ? this.port : this.star, clew = lee > 0 ? this.star : this.port;
    tack.set(lerp(tack.x, tx, k), p.y, lerp(tack.z, tz, k)); clew.set(lerp(clew.x, cx, k), p.y + 0.25 - lift * 0.4, lerp(clew.z, cz, k));
    const A = this.port, B = this.star, ex = B.x - A.x, ez = B.z - A.z, E = Math.hypot(ex, ez) || 1, ux = ex / E, uz = ez / E;
    // The way the sail bellies: across its foot, away from the wind.
    const R = b.R, ax = b.wind.x - b.vx, az = b.wind.z - b.vz, fx = R[0] * ax + R[6] * az, fz = R[2] * ax + R[8] * az, want = -uz * fx + ux * fz >= 0 ? 1 : -1; this.out = k === 1 ? want : this.out + (want - this.out) * k; const nx = -uz * this.out, nz = ux * this.out;
    const H = p.luff * lerp(0.45, 1, hoist), full = lerp(0.35, 1, hoist) * (1 - 0.45 * S.luff), fl = S.luff * clamp(wind / 5, 0.15, 1), P = this.pos; let q = 0;
    for (let j = 0; j < NV; j++) {
      const v = j / (NV - 1), round = Math.pow(Math.max(0, 1 - Math.pow(v, 2.35)), 0.6), wide = E * round * (1 + 0.3 * v) * (hoist < 1 ? lerp(0.35, 1, hoist) : 1), belly = Math.sin(Math.PI * Math.pow(v, 0.8)) * p.luff * 0.13 * full, mx = lerp((A.x + B.x) / 2, p.xHead + 0.06, v), mz = lerp((A.z + B.z) / 2, 0, v), y0 = p.y + H * v;
      for (let i = 0; i < NU; i++) {
        const u = i / (NU - 1), c = 2 * u - 1, arc = 1 - c * c, wind0 = lee > 0 ? 1 - u : u;
        // The luff curls in first when the sheet is out too far.
        const d = wide * 0.31 * arc * full + belly + wide * fl * (0.03 + 0.14 * wind0 ** 3) * (Math.sin(t * 13 - u * 6 + v * 5) + 0.5 * Math.sin(t * 21 + u * 4 - v * 8)) - 0.05 * wide * arc * Math.sin(t * 1.7 + v * 2) * 0.3;
        const a = (c * wide) / 2 * (1 - 0.06 * (1 - arc));
        P[q++] = mx + ux * a + nx * d; P[q++] = y0 + (1 - v) * (lerp(A.y, B.y, u) - p.y) - 0.16 * wide * arc * (1 - v) ** 3 * 0.6 + 0.05 * wide * arc * v; P[q++] = mz + uz * a + nz * d;
      }
    }
    this.normals();
  }
}

/** Genoa that sweeps the deck: clew low, foot rounded down on to the planks. */
class Genoa extends SailMesh {
  override update(S: SailState, b: BoatSim, t: number, hoist: number, wind: number) {
    super.update(S, b, t, hoist, wind); if (!this.mesh.visible) return;
    const f = S.spec.foot, P = this.pos; let q = 1; for (let j = 0; j < this.nv; j++) { const v = j / (this.nv - 1), k = (1 - v) ** 2; for (let i = 0; i < this.nu; i++, q += 3) { const u = i / (this.nu - 1); P[q] -= k * f * (0.055 * u + 0.1 * u * (1 - u)) * (1 - b.furl); if (hoist < 1) for (const [o, x0] of [[-1, lerp(S.spec.x, S.spec.xHead, v)], [1, 0]] as const) P[q + o] = x0 + (P[q + o] - x0) * hoist; } }
    this.normals();
  }
}

export class DragonModel implements BoatView {
  readonly root = new THREE.Group(); readonly livery: Livery;
  private readonly spec: BoatSpec; private readonly k: Shapes; private readonly crew: Crew; private readonly ropes: Ropes; private readonly signs: WindSigns;
  private readonly sails: SailMesh[] = []; private readonly kite: Spinnaker; private readonly own: (THREE.Material | THREE.BufferGeometry | THREE.Texture)[] = []; private readonly fine: THREE.Object3D[] = [];
  private readonly boom = new THREE.Group(); private readonly helm = new THREE.Group(); private readonly stock = new THREE.Group(); private readonly pole: THREE.Mesh;
  private readonly a = V(0, 0, 0); private readonly b = V(0, 0, 0); private readonly c = V(0, 0, 0); private readonly at = [V(0, 0, 0), V(0, 0, 0)];
  /** Port and starboard running backstay: 1 set up, 0 let go. */
  private readonly run = [1, 1]; private set = 0; private tick = Math.floor(Math.random() * 3); private lag = Math.floor(Math.random() * 4);

  constructor(sim: BoatSim, up: Upgrades, l: Livery) {
    const s = this.spec = sim.spec, sh = sim.d.shape, k = this.k = build(sim), root = this.root, carbon = up.rig >= 2, m = s.mast, bm = s.main; this.livery = l;
    const mine = <T extends THREE.Material | THREE.BufferGeometry | THREE.Texture>(o: T) => { this.own.push(o); return o; };
    const add = (g: THREE.BufferGeometry, mt: THREE.Material, p: THREE.Object3D = root, shadow = true) => { const q = new THREE.Mesh(g, mt); q.castShadow = shadow; q.receiveShadow = true; p.add(q); return q; };
    const hull = mine(hullMaterial(l)), spar = mine(std({ color: carbon ? 0x17191c : 0xc3c8cb, roughness: carbon ? 0.35 : 0.36, metalness: carbon ? 0.2 : 0.8 })), wire = mine(std({ color: 0x9aa1a6, roughness: 0.35, metalness: 0.85 }));
    add(k.hull, hull); add(k.keel, hull); add(k.deck, deckMaterial()); add(k.mast, spar); add(k.wires, wire, root, false);
    const lid = add(k.lid, mine(new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide })), root, false); lid.renderOrder = 5;
    // The rudder turns about its raked stock.
    this.stock.position.set(STOCK.x, STOCK.y, 0); this.stock.rotation.z = RAKE; this.stock.add(this.helm); root.add(this.stock); add(k.blade, hull, this.helm); add(k.tiller.geo, deckMaterial(), this.helm);
    this.boom.position.set(bm.x - MR, bm.y - 0.05, 0); root.add(this.boom); add(k.boom, spar, this.boom); this.pole = add(k.pole, spar);

    const dressed: Dressed[] = []; this.kite = new Spinnaker('kite', mine(dragonKite(l)), false);
    sim.sails.forEach((q, i) => {
      const sm = q.kind === 'kite' ? this.kite : new (q.kind === 'jib' ? Genoa : SailMesh)(q.kind, mine(dragonCloth(q.kind as 'main' | 'jib', up.sails, l)), up.sails > 1); this.sails.push(sm); this.own.push(sm.geo, sm.mat); root.add(sm.mesh);
      if (q.kind === 'jib') dressed.push({ sail: i, cloth: sm, luff: [0.2, 0.42, 0.64], leech: [], thin: up.sails < 2, dark: up.sails > 1 });
      if (q.kind === 'main') dressed.push({ sail: i, cloth: sm, luff: [], leech: [0.34, 0.54, 0.74, 0.9], thin: up.sails < 2, dark: up.sails > 1 });
    });
    const top = m.deckY + m.height; this.signs = new WindSigns(root, s.hull.loa, V(bm.xHead, top + 0.05, 0), dressed); this.own.push(this.signs.mesh.geometry);

    for (const [g, p] of [[k.gear.deck, root], [k.gear.boom, this.boom]] as const) this.fine.push(add(g, hardwareMaterial(), p, quality.high));
    const r = k.gear.rr, white = rope(0xe4dfcf, 3);
    this.ropes = new Ropes([...[0, 1, 2, 3].map((i) => ({ id: `sheet${i}`, r, f: SHEET })), ...[0, 1, 2].map((i) => ({ id: `vang${i}`, r: r * 0.85, f: LINE[2] })), { id: 'jib', r: r * 1.1, f: JIBSHEET }, { id: 'lazy', r: r * 1.1, f: JIBSHEET, n: 12 },
      { id: 'sheetK', r, f: white, n: 6 }, { id: 'guy', r, f: white, n: 4 }, { id: 'topping', r: r * 0.7, f: DYNEEMA }, { id: 'down', r: r * 0.8, f: LINE[1] }, { id: 'run0', r: 0.0038, f: SATIN, n: 10 }, { id: 'run1', r: 0.0038, f: SATIN, n: 10 }, { id: 'tail0', r: r * 0.8, f: LINE[2] }, { id: 'tail1', r: r * 0.8, f: LINE[2] }, { id: 'ext', r: 0.011, f: BLACK }]);
    root.add(this.ropes.mesh); this.fine.push(this.ropes.mesh); this.own.push(this.ropes.mesh.geometry);
    this.crew = new Crew(sim, new THREE.Color(l.accent).getHex()); root.add(this.crew.root);
    const lamp = (c: number, x: number, y: number, z: number) => { const q = add(mine(new THREE.SphereGeometry(0.014, 8, 6)), mine(glowMaterial({ color: c }, 1.4)), root, false); q.position.set(x, y, z); };
    const bow = s.hull.loa * 0.462, y = sh.sheer(0.962) + 0.075; lamp(0xff2020, bow, y, -0.035); lamp(0x20ff50, bow, y, 0.035); lamp(0xffffff, bm.xHead, top + 0.035, 0);
  }

  update(b: BoatSim, t: number, dt: number, dist: number, rain: number, detail: boolean) {
    const R = b.R, cg = b.cg0y; this.root.position.set(b.x - R[1] * cg, b.y - R[4] * cg, b.z - R[7] * cg); this.root.quaternion.set(b.qx, b.qy, b.qz, b.qw);
    this.boom.rotation.y = b.sails[0].beta; this.helm.rotation.y = b.rudder;
    // The genoa rolls up round its stay while the spinnaker is set.
    if (dist < 70 || this.tick++ % 3 === 0) b.sails.forEach((S, i) => { this.sails[i].update(S, b, t, S.kind === 'main' ? 1 : S.kind === 'kite' ? b.kiteUp : 1 - b.kiteUp, b.aws); });
    this.crew.pose(b, t, dt, dist, rain);
    const lee = b.sails[0].beta > 0 ? 1 : 0; for (const i of [0, 1]) this.run[i] += ((i === lee ? 0 : 1) - this.run[i]) * Math.min(1, dt * 1.6);
    this.set = b.kiteUp; this.setPole(b);
    const near = detail && dist < (quality.high ? 90 : 32); for (const q of this.fine) q.visible = near;
    this.signs.update(b, t, dt, dist, detail && dist < 75 && b.furl < 0.2); if (near && (dist < 14 || this.lag++ % (dist < 30 ? 2 : 4) === 0)) this.reeve(b, t);
  }
  get people() { return this.crew; }
  play(b: BoatSim, l: Mate[] | null) { this.crew.play(b, l); }
  /** On the mast and out to the corner of the spinnaker, or lashed down on the foredeck. */
  private setPole(b: BoatSim) {
    const s = this.spec, sh = b.d.shape, up = smooth(0.02, 0.3, this.set), A = this.a, B = this.b, L = s.kite!.pole!, y = (x: number) => sh.sheer(x / s.hull.loa + 0.5) + 0.075;
    A.set(lerp(0.75, s.mast.x + MR, up), lerp(y(0.75), s.kite!.y + 0.08, up), lerp(0.62, 0, up)); const x1 = 0.75 + L * 0.985; B.set(lerp(x1, s.mast.x + Math.cos(b.pole) * L, up), lerp(y(x1), s.kite!.y, up), lerp(0.3, Math.sin(b.pole) * L, up));
    this.pole.position.copy(A); this.pole.quaternion.setFromUnitVectors(this.c.set(1, 0, 0), B.sub(A).normalize());
  }

  /** Lead every moving line to where it belongs now. */
  private reeve(b: BoatSim, t: number) {
    const s = this.spec, main = b.sails[0], cb = Math.cos(main.beta), sb = Math.sin(main.beta), { a: A, b: B, c: C, ropes: rp } = this, G = this.k.gear, goose = this.boom.position, Q = this.at;
    const boomAt = (d: number, down: number, side: number, out: THREE.Vector3) => out.set(goose.x - d * cb + side * sb, goose.y - down, d * sb + side * cb);
    boomAt(G.sheet.d, 0, 0, C); const zc = clamp(C.z * 0.6, -0.34, 0.34);
    for (let i = 0; i < 4; i++) { const k = i - 1.5, o = i % 2 ? 0.02 : -0.02; rp.set(`sheet${i}`, boomAt(G.sheet.d + o, G.sheet.hang, k * 0.012, A), B.set(s.mast.x - G.sheet.d + o, G.sheet.y, zc + k * 0.01)); }
    for (let i = 0; i < 3; i++) rp.set(`vang${i}`, boomAt(0.76, 0.075, (i - 1) * 0.008, A), B.set(G.vang.x, G.vang.y, (i - 1) * 0.008));
    if (b.kiteUp < 0.5) {
      const J = this.sails[1], z = Math.sign(b.sails[1].beta || 1); J.point(1, 0, A); rp.set('jib', A, B.set(G.jib.x, G.jib.y, G.jib.z * z)); rp.set('lazy', A, B.set(G.jib.x, G.jib.y, -G.jib.z * z), 0, C.set(s.mast.x + 0.22, A.y - 0.12 - 0.04 * Math.sin(t * 2.1), -0.02 * z));
    } else { rp.hide('jib'); rp.hide('lazy'); }
    if (b.kiteUp > 0.1) {
      const lee = Math.sign(b.sails[2].beta) || 1, L = s.kite!.pole!, K = this.kite, tack = lee > 0 ? K.port : K.star, clew = lee > 0 ? K.star : K.port;
      rp.set('sheetK', clew, B.set(G.kite.x, G.kite.y, G.kite.z * lee), 0.06 + 0.25 * b.sails[2].luff); rp.set('guy', tack, B.set(G.kite.x, G.kite.y, -G.kite.z * lee), 0.03);
      A.set(s.mast.x + Math.cos(b.pole) * L * 0.55, s.kite!.y + 0.06, Math.sin(b.pole) * L * 0.55); rp.set('topping', A, B.set(s.mast.x - 0.05, s.mast.deckY + 4.3, 0)); rp.set('down', A, B.set(s.mast.x + 0.25, b.d.shape.sheer(0.63) + 0.05, 0));
    } else for (const n of ['sheetK', 'guy', 'topping', 'down']) rp.hide(n);
    // Runners: wire to a block, tackle below. The slack one is carried forward out of the way of the boom.
    for (const i of [0, 1]) { const z = i ? 1 : -1, k = this.run[i], e = A.set(G.runner.x, G.runner.y, G.runner.z * z); B.copy(e).lerp(G.hounds, 0.09); B.x = lerp(G.chain.x - 0.25, B.x, k); B.y = lerp(G.chain.y + 0.1, B.y, k); B.z = lerp(G.chain.z * 0.86 * z, B.z, k); rp.set(`run${i}`, G.hounds, B, 0, C.lerpVectors(G.hounds, B, 0.5).add(this.d.set(-0.1 * (1 - k), 0, 0.06 * z * (1 - k)))); rp.set(`tail${i}`, B, A); }
    // Extension from the end of the tiller to the hand.
    const hs = this.crew.helm; if (hs && !b.crewWet) { const e = Q[0].copy(this.k.tiller.end).applyQuaternion(this.helm.quaternion).applyQuaternion(this.stock.quaternion).add(this.stock.position); rp.set('ext', e, hs.grip[b.hike >= 0 ? 0 : 1]); } else rp.hide('ext');
    rp.flush();
  }
  private readonly d = V(0, 0, 0);
  dispose() { this.crew.dispose(); for (const o of this.own) o.dispose(); this.root.removeFromParent(); }
}
