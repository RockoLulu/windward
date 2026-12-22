import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import { derive, type BoatSpec, type HullShape, type Upgrades } from '../sim/boats.ts';
import { DEG, clamp, lerp, smooth } from '../sim/math.ts';
import { V, box, deckGeometry, hullGeometry, lidGeometry, tube, type Livery } from './boatParts.ts';
import { std, type BoatView } from './boatModel.ts';
import { Crew, RACK } from './crew.ts';
import { quality } from './assets.ts';
import { BLACK, LINE, Ropes, SATIN, SHEET, hardwareMaterial } from './hardware.ts';
import { mothFittings } from './rigging.ts';
import { contrast, mothSailTexture } from './foilerArt.ts';
import { FoilSail, bake, carbon, ghost, loft, torpedo, wing, type Part } from './foilers.ts';

/** Racks run from just behind the mast to the quarter. */
const A = -1.18, B = 0.42;

/** International Moth: a narrow carbon hull hung between two T-foils, with the sailor out on a rack. */
export class MothModel implements BoatView {
  readonly root = new THREE.Group(); readonly livery: Livery;
  private readonly s: BoatSpec; private readonly sh: HullShape; private readonly boom = new THREE.Group(); private readonly rudder = new THREE.Group(); private readonly wand = new THREE.Group(); private readonly mast = new THREE.Group();
  private readonly sail: FoilSail; private readonly crew: Crew; private readonly lid: THREE.Mesh; private readonly wet: THREE.Mesh[] = [];
  private readonly ropes: Ropes; private readonly fine: THREE.Object3D[] = [];
  private readonly tales: { mesh: THREE.Mesh; v: number; side: number }[] = [];
  private readonly a = V(0, 0, 0); private readonly b = V(0, 0, 0); private readonly wandLen: number; private readonly wandAt: THREE.Vector3;

  constructor(sim: BoatSim, up: Upgrades, l: Livery) {
    const s = this.s = sim.spec, sh = this.sh = derive(s.id).shape, L = s.hull.loa, S = (x: number) => clamp(x / L + 0.5, 0, 1), F = s.flight!, w = s.wingBeam! / 2, root = this.root; this.livery = l;
    const hullC = new THREE.Color(l.hull).getHex(), { hot, lite } = contrast(l), dark = 0x121417, mid = 0x2a2e33, metal = 0x8b9298, dk = (x: number) => sh.sheer(S(x));
    const add = (parts: Part[], p: THREE.Object3D = root) => { const e = new THREE.Mesh(bake(parts), carbon()); e.castShadow = e.receiveShadow = true; e.userData.common = true; p.add(e); return e; };
    const plain = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D = root) => { const e = new THREE.Mesh(g, m); e.castShadow = e.receiveShadow = true; p.add(e); return e; };

    // --- hull, racks, gantry
    const P: Part[] = [], wires: Part[] = [], line = (a: THREE.Vector3, b: THREE.Vector3, r: number) => wires.push({ g: tube(a, b, r, r, 4), c: metal }), put = (g: THREE.BufferGeometry, c = dark) => { P.push({ g, c }); }, out = (z: number) => dk(-0.4) + RACK * z / w;
    put(hullGeometry(sh, 44, 14), hullC); const deck = deckGeometry(sh, [], hullC, 0.06); deck.deleteAttribute('color'); put(deck, hullC);
    put(tube(V(L * 0.49, sh.sheer(0.99) - 0.02, 0), V(L * 0.5 + 0.2, sh.sheer(1) + 0.03, 0), 0.013, 0.009));
    for (const z of [-1, 1]) {
      const inn = (x: number) => V(x, dk(x) - 0.03, z * sh.half(S(x)) * 0.9), o = (x: number) => V(x, out(w), z * w), low = (x: number) => V(x, 0.12, z * sh.half(S(x)) * 0.96);
      // Fore and aft beams sweep up; a strut from low on the hull holds each of them.
      for (const x of [A, B]) { put(tube(inn(x), o(x + (x > 0 ? -0.12 : 0.08)), 0.021, 0.018)); put(tube(low(x), V(x, lerp(dk(x), out(w), 0.56), z * w * 0.56), 0.01, 0.01, 6)); }
      put(tube(V(A + 0.02, out(w), z * w), V(B - 0.08, out(w), z * w), 0.02));
      put(new THREE.SphereGeometry(0.024, 10, 8).translate(A + 0.05, out(w), z * w)); put(new THREE.SphereGeometry(0.024, 10, 8).translate(B - 0.1, out(w), z * w));
      // Gantry that carries the rudder clear of the stern.
      const xs = -L / 2; put(tube(V(xs + 0.12, dk(xs) - 0.03, z * 0.12), V(s.rudder.x + 0.05, 0.36, z * 0.02), 0.016)); put(tube(V(xs + 0.03, 0.06, z * 0.11), V(s.rudder.x + 0.05, 0.14, z * 0.02), 0.014));
      // Shrouds to the rack ends, lowers to the hull.
      const m = s.mast, hy = m.deckY + m.height * 0.66, hx = lerp(m.x, s.main.xHead, 0.66); line(V(B - 0.1, out(w), z * w), V(hx, hy, 0), 0.0035); line(V(B, dk(B), z * 0.15), V(lerp(m.x, s.main.xHead, 0.2), m.deckY + m.height * 0.2, 0), 0.003);
    }
    put(tube(V(s.rudder.x + 0.05, 0.08, 0), V(s.rudder.x + 0.05, 0.42, 0), 0.02)); line(V(L * 0.47, dk(L * 0.47), 0), V(lerp(s.mast.x, s.main.xHead, 0.66), s.mast.deckY + s.mast.height * 0.66, 0), 0.0035);
    // Board case, foot straps, control lines, cleats.
    put(box(0.26, 0.05, 0.075, s.board.x - 0.02, dk(s.board.x) + 0.03, 0), mid); for (const x of [0.95, -0.35, -0.75]) put(box(0.1, 0.035, 0.08, x, dk(x) + 0.03, 0), mid);
    // Wires are too thin for the shadow map, they would only leave dashes on the sail.
    add(P); add(wires).castShadow = false;
    // --- board: strut with the main wing
    const bd = s.board, strut = (f: { span: number; chord: number; tipChord: number }, top: number, thick: number) => loft(Array.from({ length: 6 }, (_, i) => { const t = i / 5, ch = lerp(f.chord, f.tipChord, t); return { lead: V(ch * 0.3, lerp(top, -f.span, t), 0), dir: V(0, 0, 1), chord: ch, thick }; }), false);
    const main: Part[] = [{ g: strut(bd, dk(bd.x) - bd.yTop + 0.05, 0.12), c: dark }, { g: torpedo(0.3, 0.026, 0.01, -bd.span, 0), c: dark }, { g: wing({ span: F.span, chord: F.chord, tip: F.tipChord, sweep: 0.035, droop: 0.02, thick: 0.12 }).translate(0, -bd.span, 0), c: dark }], bg = new THREE.Group(); bg.position.set(bd.x, bd.yTop, 0); root.add(bg); this.wet.push(ghost(add(main, bg).geometry, bg));
    // --- rudder on its gantry
    const rd = s.rudder, ry = 0.44 - rd.yTop; const rp: Part[] = [{ g: strut(rd, 0.42 - rd.yTop, 0.12), c: dark }, { g: torpedo(0.24, 0.022, 0, -rd.span, 0), c: dark }, { g: wing({ span: F.tailSpan, chord: F.tailChord, tip: F.tailChord * 0.6, sweep: 0.02, droop: 0, thick: 0.11 }).translate(0, -rd.span, 0), c: dark }, { g: tube(V(-0.02, ry - 0.02, 0), V(0.95, ry + 0.1, 0), 0.016, 0.011), c: dark }, { g: box(0.13, 0.09, 0.045, 0, ry - 0.03, 0), c: mid }];
    this.rudder.position.set(rd.x, rd.yTop, 0); root.add(this.rudder); this.wet.push(ghost(add(rp, this.rudder).geometry, this.rudder));
    // --- wand: sprung lever at the bow that feels the surface
    this.wandAt = V(L * 0.5 + 0.17, sh.sheer(1) + 0.03, 0); this.wandLen = 1.32; this.wand.position.copy(this.wandAt);
    add([{ g: tube(V(0, 0.05, 0), V(0, -this.wandLen, 0), 0.006, 0.0045, 6), c: mid }, { g: box(0.01, 0.11, 0.032, 0, -this.wandLen + 0.04, 0), c: hot }, { g: tube(V(0, 0, -0.03), V(0, 0, 0.03), 0.009, 0.009, 8), c: metal }], this.wand); root.add(this.wand);
    // --- trampolines and the padded covers the sailor sits on
    const net: THREE.BufferGeometry[] = [], cover: Part[] = [], sheet = (x0: number, x1: number, z0: number, z1: number, lift: number, nz = 6) => {
      const g = new THREE.BufferGeometry(), p: number[] = [], ix: number[] = [], nx = 6; for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const z = lerp(z0, z1, j / nz), a = Math.min(1, Math.abs(z) / w), x = lerp(x0, x1, i / nx), over = Math.abs(z) > w ? (Math.abs(z) - w) : 0, inn = dk(x) - 0.03; p.push(x, lerp(inn, out(w), a) + lift - 0.035 * Math.sin((i / nx) * Math.PI) * Math.sin(a * Math.PI) - over * 2.2, Math.sign(z) * Math.min(Math.abs(z), w + 0.03)); }
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + nx + 1; ix.push(a, a + 1, b, b, a + 1, b + 1); } g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
    };
    for (const z of [-1, 1]) { net.push(sheet(A + 0.03, B - 0.05, z * 0.13, z * w * 0.6, 0.004)); cover.push({ g: sheet(A + 0.05, B - 0.1, z * w * 0.56, z * (w + 0.022), 0.03, 8), c: hot }, { g: sheet(A + 0.05, B - 0.1, z * w * 0.6, z * w * 0.645, 0.034, 1), c: lite }, { g: sheet(-0.86, -0.02, z * w * 0.7, z * w * 0.95, 0.036, 2), c: 0x16181b }); }
    plain(bake(net.map((g) => ({ g, c: 0x1d2024 }))), std({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide })); plain(bake(cover), std({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide })).castShadow = false;

    // --- rig: the luff pocket wraps the spar, the boom sits low inside the sweep of the foot
    const m = s.mast, spar = V(s.main.xHead - m.x, m.height, 0), H = spar.length(); this.mast.position.set(m.x, m.deckY, 0); this.mast.quaternion.setFromUnitVectors(V(0, 1, 0), spar.normalize());
    add([{ g: tube(V(0, -0.06, 0), V(0, H, 0), 0.026, 0.014, 10), c: dark }, { g: tube(V(0, -0.07, 0), V(0, 0.02, 0), 0.034, 0.03, 10), c: metal }, { g: new THREE.SphereGeometry(0.02, 8, 6).translate(0, H, 0), c: dark }], this.mast); root.add(this.mast);
    const f = s.main.foot, by = 0.36; add([{ g: tube(V(-0.02, 0, 0), V(-f * 1.02, 0.02, 0), 0.026, 0.02, 10), c: dark }, { g: tube(V(-0.02, -0.02, 0), V(-0.42, 0, 0), 0.034, 0.028, 10), c: dark }], this.boom); this.boom.position.set(m.x, m.deckY + by, 0); root.add(this.boom);
    // Foot sweeps the deck, then lifts to the clew at the boom end.
    const sweep = (d: number) => dk(m.x - d) + 0.05 + (by + 0.02) * smooth(0.55, 1, d / f) * 0.95;
    this.sail = new FoilSail('main', mothSailTexture(l, up.sails), up.sails > 1, { foot: sweep, half: (v) => 0.036 - 0.014 * v, close: 11, draft: 0.125, twist: 9, roach: 0.24, flutter: 0.8, peak: 0.16 }); root.add(this.sail.mesh);
    for (const side of [-1, 1]) for (const v of [0.3, 0.52]) { const g = new THREE.PlaneGeometry(0.15, 0.022, 4, 1).translate(0.075, 0, 0), q = new THREE.Mesh(g, std({ color: side < 0 ? 0xd2262e : 0x138a4b, side: THREE.DoubleSide, roughness: 0.9 })); root.add(q); this.tales.push({ mesh: q, v, side }); }
    const G = mothFittings(s, sh, out); for (const [g, p] of [[G.deck, root], [G.boom, this.boom]] as const) { const e = new THREE.Mesh(g, hardwareMaterial()); e.receiveShadow = true; e.userData.shared = true; p.add(e); this.fine.push(e); }
    this.ropes = new Ropes([{ id: 'ext', r: 0.0095, f: BLACK }, ...[0, 1, 2].map((i) => ({ id: `sheet${i}`, r: 0.0035, f: SHEET })), { id: 'tail', r: 0.0035, f: SHEET, n: 6 }, { id: 'vang', r: 0.012, f: SATIN }, { id: 'cun', r: 0.0028, f: LINE[0] }]); root.add(this.ropes.mesh); this.fine.push(this.ropes.mesh);

    this.lid = new THREE.Mesh(lidGeometry(sh), new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide })); this.lid.renderOrder = 5; root.add(this.lid);
    this.crew = new Crew(sim, hot); root.add(this.crew.root);
  }

  update(b: BoatSim, t: number, dt: number, dist: number, rain: number, detail: boolean) {
    const R = b.R, cg = b.cg0y, s = this.s, M = b.sails[0], AA = this.a, BB = this.b, sh = this.sh, L = s.hull.loa;
    this.root.position.set(b.x - R[1] * cg, b.y - R[4] * cg, b.z - R[7] * cg); this.root.quaternion.set(b.qx, b.qy, b.qz, b.qw);
    this.boom.rotation.y = M.beta; this.rudder.rotation.y = -b.rudder; this.sail.update(M, b, t); this.crew.pose(b, t, dt, dist, rain); this.lid.visible = b.foiling < 0.5;
    // The wand trails with its tip on the water, or hangs back when there is none within reach.
    const w = this.wandAt, y = w.y - cg, h = b.y + R[3] * w.x + R[4] * y - b.waterY; this.wand.rotation.z = -Math.acos(clamp(h / this.wandLen, 0.12, 0.985)) + 0.02 * Math.sin(t * 19);
    for (const q of this.wet) q.visible = detail && dist < 40;
    const near = detail && dist < (quality.high ? 80 : 45); for (const q of this.fine) q.visible = near; if (!detail) return; const rp = this.ropes;
    const bm = s.main, cb = Math.cos(M.beta), sb = Math.sin(M.beta), by = s.mast.deckY + 0.36, at = (f: number, o: THREE.Vector3) => o.set(s.mast.x - bm.foot * f * cb, by, bm.foot * f * sb);
    rp.set('vang', at(0.24, AA), BB.set(s.mast.x - 0.03, s.mast.deckY + 0.04, 0)); rp.set('cun', at(0.02, AA), BB.set(s.mast.x - 0.06, s.mast.deckY + 0.04, 0.035));
    for (let i = 0; i < 3; i++) { at(0.86, AA); AA.y -= 0.07; AA.z += (i - 1) * 0.012; rp.set(`sheet${i}`, AA, BB.set(clamp(s.mast.x - bm.foot * 0.86, -L * 0.45, 0), sh.sheer(0.16) + 0.05, (i - 1) * 0.012)); }
    const S = this.crew.sailors[0], held = !!S && !b.crewWet;
    if (held) { const a = b.rudder, r = 0.95; rp.set('ext', AA.set(s.rudder.x + Math.cos(a) * r, 0.54, Math.sin(a) * r), S.grip[b.hike >= 0 ? 0 : 1]); rp.set('tail', AA.set(-0.35, sh.sheer(0.4) + 0.08, 0), S.grip[b.hike >= 0 ? 1 : 0], 0.03); } else { rp.hide('ext'); rp.hide('tail'); }
    rp.flush();
    for (const q of this.tales) {
      this.sail.point(0.3, q.v, AA); this.sail.point(0.55, q.v, BB); const lee = q.side === Math.sign(M.beta || 1), al = Math.abs(M.alpha) / DEG, bad = lee ? smooth(24, 32, al) : 1 - smooth(8, 13, al), fl = Math.sin(t * 21 + q.side) * (0.12 + bad * 0.9);
      q.mesh.position.set(AA.x + sb * 0.02 * q.side, AA.y, AA.z + cb * 0.02 * q.side); q.mesh.rotation.set(0, Math.PI + Math.atan2(BB.z - AA.z, -(BB.x - AA.x)), bad * 1.25 * Math.sin(t * 9 + q.v * 9) + fl * 0.4);
    }
  }
  dispose() {
    this.crew.dispose();
    this.root.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || m.userData.shared) return; m.geometry.dispose(); if (m.userData.common) return; const k = m.material as THREE.MeshStandardMaterial; k.map?.dispose(); k.dispose(); });
    this.root.removeFromParent();
  }
}
