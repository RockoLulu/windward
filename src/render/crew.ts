import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { wheelAt } from './boatParts.ts';
import { asset, loadTexture, quality } from './assets.ts';

/** Sailors baked by tools/bake/crew.ts. */
type Name = 'd1' | 'd2' | 'd3' | 'k1' | 'k2' | 'k3' | 'k4';
interface Kit { bones: string[]; groups: [number, number][]; J: Record<string, THREE.Vector3>; geo: THREE.BufferGeometry; maps: Record<'albedo' | 'normal' | 'orm', THREE.Texture> }
const kits = new Map<Name, Promise<Kit>>();

async function load(name: Name): Promise<Kit> {
  const [zip, albedo, normal, orm] = await Promise.all([fetch(asset(`crew/${name}.bin`)), loadTexture(`crew/${name}-albedo.webp`, { srgb: true, max: quality.high ? 2048 : 1024 }), loadTexture(`crew/${name}-normal.webp`, { max: quality.high ? 1024 : 512 }), loadTexture(`crew/${name}-orm.webp`, { max: quality.high ? 1024 : 512 })]);
  const buf = await new Response(zip.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const hl = new DataView(buf).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))) as { n: number; box: number[]; groups: [number, number][]; bones: string[]; J: Record<string, [number, number, number]> };
  let o = 4 + hl; const n = h.n, cut = (bytes: number) => { const s = buf.slice(o, o + bytes); o += bytes; return s; };
  const qp = new Uint16Array(cut(n * 8)), g = new THREE.BufferGeometry(), P = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) P[i * 3 + a] = h.box[a] + (qp[i * 4 + a] / 65535) * (h.box[a + 3] - h.box[a]);
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(cut(n * 4)), 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(cut(n * 4)), 2, true));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(cut(n * 4)), 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(cut(n * 4)), 4, true));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf.slice(o)), 1));
  return { bones: h.bones, groups: h.groups, J: Object.fromEntries(Object.entries(h.J).map(([k, v]) => [k, new THREE.Vector3(...v)])), geo: g, maps: { albedo, normal, orm } };
}
const kit = (n: Name) => { let k = kits.get(n); if (!k) kits.set(n, k = load(n)); return k; };

/** Bone matrices are written straight in boat space; there is no hierarchy to walk. */
class Rig extends THREE.Skeleton {
  constructor(n: number) { super(Array.from({ length: n }, () => new THREE.Bone())); this.computeBoneTexture(); }
  override update() { if (this.boneTexture) this.boneTexture.needsUpdate = true; }
}

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _m = new THREE.Matrix4(), _a = v3(), _b = v3(), _c = v3(), _q = new THREE.Quaternion(), ONE = v3(1, 1, 1);
/** Rotation that takes body axes (left, up, forward) to the given forward and up. */
function facing(q: THREE.Quaternion, fwd: THREE.Vector3, up: THREE.Vector3) {
  _b.copy(up).normalize(); _a.crossVectors(_b, fwd).normalize(); _c.crossVectors(_a, _b); return q.setFromRotationMatrix(_m.makeBasis(_a, _b, _c));
}
function frame(q: THREE.Quaternion, d: THREE.Vector3, bend: THREE.Vector3) {
  _a.copy(d).normalize(); _b.copy(bend).addScaledVector(_a, -bend.dot(_a)).normalize(); _c.crossVectors(_a, _b); return q.setFromRotationMatrix(_m.makeBasis(_a, _b, _c));
}

/** What a body should be doing, in boat space. */
class Pose {
  readonly hip = v3(); readonly qP = new THREE.Quaternion(); readonly qC = new THREE.Quaternion(); readonly qH = new THREE.Quaternion();
  readonly foot = [v3(), v3()]; readonly knee = [v3(), v3()]; readonly toe = [v3(), v3()];
  /** Hands relative to the chest unless `fixed`. */
  readonly hand = [v3(), v3()]; fixed = [false, false];
}

class Sailor {
  readonly group = new THREE.Group();
  private readonly k: Kit; private readonly rig: Rig; private readonly body: THREE.SkinnedMesh; private readonly hair: THREE.SkinnedMesh;
  private readonly now = new Pose(); private fresh = true; readonly want = new Pose();
  readonly leg: number; readonly ankle: number; readonly at: THREE.Vector3[];
  /** Wrist positions after solving, for ropes and tillers. */
  readonly grip = [v3(), v3()]; readonly belt = v3();
  private readonly rest: { da: THREE.Quaternion; df: THREE.Quaternion; dt: THREE.Quaternion; ds: THREE.Quaternion; ft: THREE.Quaternion }[];
  private readonly len: { a: number; f: number; t: number; s: number }[];
  constructor(k: Kit, mat: THREE.Material, hairMat: THREE.Material) {
    this.k = k; this.rig = new Rig(k.bones.length);
    const mk = (m: THREE.Material) => { const g = new THREE.BufferGeometry(); for (const [n, a] of Object.entries(k.geo.attributes)) g.setAttribute(n, a); g.setIndex(k.geo.index); const q = new THREE.SkinnedMesh(g, m); q.bindMode = THREE.DetachedBindMode; q.bind(this.rig, new THREE.Matrix4()); q.castShadow = q.receiveShadow = true; q.boundingSphere = new THREE.Sphere(v3(), 1.4); q.userData.shared = true; this.group.add(q); return q; };
    this.body = mk(mat); this.hair = mk(hairMat);
    const J = k.J; this.leg = J.thighL.distanceTo(J.shinL) + J.shinL.distanceTo(J.footL); this.ankle = J.footL.y;
    this.at = k.bones.map(() => v3());
    const fr = (d: THREE.Vector3, b: THREE.Vector3) => frame(new THREE.Quaternion(), d, b).invert(), F = v3(0, 0, 1);
    this.rest = ['L', 'R'].map((s) => ({ da: fr(v3().subVectors(J['fore' + s], J['arm' + s]), F), df: fr(v3().subVectors(J['hand' + s], J['fore' + s]), F), dt: fr(v3().subVectors(J['shin' + s], J['thigh' + s]), F), ds: fr(v3().subVectors(J['foot' + s], J['shin' + s]), F), ft: fr(v3().subVectors(J['toe' + s], J['foot' + s]).setX(0), Y) }));
    this.len = ['L', 'R'].map((s) => ({ a: J['arm' + s].distanceTo(J['fore' + s]), f: J['fore' + s].distanceTo(J['hand' + s]), t: J['thigh' + s].distanceTo(J['shin' + s]), s: J['shin' + s].distanceTo(J['foot' + s]) }));
  }
  lod(l: number) { [this.body, this.hair].forEach((m, i) => { const g = this.k.groups[l * 2 + i]; m.geometry.setDrawRange(g[0], g[1]); m.visible = g[1] > 0; }); }
  private put(i: number, name: string, q: THREE.Quaternion, p: THREE.Vector3) {
    // Rotation about the joint, then the joint to its place.
    const J = this.k.J[name] ?? this.k.J[name.replace('twist', 'fore')]; this.at[i].copy(p);
    _m.compose(p, q, ONE); _a.copy(J).negate(); const e = _m.elements, o = this.rig.boneMatrices!, k = i * 16;
    for (let c = 0; c < 12; c++) o[k + c] = e[c];
    for (let r = 0; r < 3; r++) o[k + 12 + r] = e[r] * _a.x + e[4 + r] * _a.y + e[8 + r] * _a.z + e[12 + r];
    o[k + 15] = 1;
  }
  private joint(parent: string, pq: THREE.Quaternion, pp: THREE.Vector3, child: string, out: THREE.Vector3) { return out.copy(this.k.J[child]).sub(this.k.J[parent]).applyQuaternion(pq).add(pp); }

  solve(dt: number) {
    const n = this.now, w = this.want, f = this.fresh ? 1 : 1 - Math.exp(-dt * 7); this.fresh = false;
    n.hip.lerp(w.hip, f); n.qP.slerp(w.qP, f); n.qC.slerp(w.qC, f); n.qH.slerp(w.qH, this.fresh ? 1 : f * 0.6);
    for (const i of [0, 1]) { n.foot[i].lerp(w.foot[i], f); n.knee[i].lerp(w.knee[i], f); n.toe[i].lerp(w.toe[i], f); if (n.fixed[i] !== w.fixed[i]) { n.hand[i].copy(w.hand[i]); n.fixed[i] = w.fixed[i]; } else n.hand[i].lerp(w.hand[i], w.fixed[i] ? Math.min(1, f * 2) : f); }
    const B = this.k.bones, id = (s: string) => B.indexOf(s), J = this.k.J, q = new THREE.Quaternion(), p = v3(), hip = n.hip;
    this.put(0, 'hips', n.qP, hip);
    const qs = new THREE.Quaternion().slerpQuaternions(n.qP, n.qC, 0.5), ps = this.joint('hips', n.qP, hip, 'spine', v3()); this.put(id('spine'), 'spine', qs, ps);
    const pc = this.joint('spine', qs, ps, 'chest', v3()); this.put(id('chest'), 'chest', n.qC, pc);
    q.slerpQuaternions(n.qC, n.qH, 0.45); const pn = this.joint('chest', n.qC, pc, 'neck', v3()); this.put(id('neck'), 'neck', q, pn);
    const ph = this.joint('neck', q, pn, 'head', v3()); this.put(id('head'), 'head', n.qH, ph);
    this.belt.copy(J.spine).lerp(J.hips, 0.4).add(_c.set(0, 0, 0.13)).sub(J.hips).applyQuaternion(n.qP).add(hip);
    const T = v3(), d = v3(), bend = v3(), mid = v3(), qa = new THREE.Quaternion(), qf = new THREE.Quaternion();
    for (const i of [0, 1]) {
      const s = i ? 'R' : 'L', sg = i ? -1 : 1, L = this.len[i], R = this.rest[i];
      // --- arm
      if (n.fixed[i]) T.copy(n.hand[i]); else T.copy(n.hand[i]).applyQuaternion(n.qC).add(pc);
      const cl = this.joint('chest', n.qC, pc, 'clav' + s, v3()); this.joint('chest', n.qC, pc, 'arm' + s, p);
      // The shoulder girdle follows a far reach.
      d.subVectors(T, p); const need = clamp((d.length() - (L.a + L.f) * 0.86) / 0.12, 0, 1) * 0.28; mid.subVectors(p, cl); qa.setFromUnitVectors(_a.copy(mid).normalize(), _b.copy(mid).addScaledVector(d, need * mid.length() / Math.max(0.1, d.length())).normalize()).multiply(n.qC);
      this.put(id('clav' + s), 'clav' + s, qa, cl); const sh = this.joint('clav' + s, qa, cl, 'arm' + s, v3());
      d.subVectors(T, sh); let D = clamp(d.length(), Math.abs(L.a - L.f) + 0.03, (L.a + L.f) * 0.997); d.normalize();
      bend.set(sg * 0.55, -1, -0.35).applyQuaternion(n.qC); bend.addScaledVector(d, -bend.dot(d)).normalize();
      let x = (D * D + L.a * L.a - L.f * L.f) / (2 * D), h = Math.sqrt(Math.max(0, L.a * L.a - x * x));
      const el = v3().copy(sh).addScaledVector(d, x).addScaledVector(bend, h), wr = v3().copy(sh).addScaledVector(d, D);
      // Elbows bend the forearm away from the pole.
      bend.negate(); frame(q, mid.subVectors(el, sh), bend).multiply(R.da); this.put(id('arm' + s), 'arm' + s, q, sh);
      frame(qf, mid.subVectors(wr, el), bend).multiply(R.df); this.put(id('fore' + s), 'fore' + s, qf, el);
      // Roll the wrist so the palm faces down and in; half of it happens along the forearm.
      mid.normalize(); _a.copy(J['palm' + s]).applyQuaternion(qf); _b.set(-sg * 0.45, -0.9, 0.1).applyQuaternion(n.qC); _b.addScaledVector(mid, -_b.dot(mid)); _a.addScaledVector(mid, -_a.dot(mid));
      const roll = clamp(Math.atan2(_c.crossVectors(_a, _b).dot(mid), _a.dot(_b)), -1.5, 1.5);
      _q.setFromAxisAngle(mid, roll * 0.5); qa.copy(_q).multiply(qf); this.put(id('twist' + s), 'twist' + s, qa, el);
      qa.premultiply(_q); this.put(id('hand' + s), 'hand' + s, qa, wr);
      this.grip[i].copy(J['knuckle' + s]).sub(J['hand' + s]).multiplyScalar(0.8).add(_c.copy(J['palm' + s]).multiplyScalar(0.03)).applyQuaternion(qa).add(wr);
      // --- leg
      this.joint('hips', n.qP, hip, 'thigh' + s, sh); d.subVectors(n.foot[i], sh); D = clamp(d.length(), 0.25, (L.t + L.s) * 0.998); d.normalize();
      bend.copy(n.knee[i]).addScaledVector(d, -n.knee[i].dot(d)).normalize();
      x = (D * D + L.t * L.t - L.s * L.s) / (2 * D); h = Math.sqrt(Math.max(0, L.t * L.t - x * x)); el.copy(sh).addScaledVector(d, x).addScaledVector(bend, h); wr.copy(sh).addScaledVector(d, D);
      frame(q, mid.subVectors(el, sh), bend).multiply(R.dt); this.put(id('thigh' + s), 'thigh' + s, q, sh);
      frame(q, mid.subVectors(wr, el), bend).multiply(R.ds); this.put(id('shin' + s), 'shin' + s, q, el);
      frame(q, n.toe[i], mid.negate()).multiply(R.ft); this.put(id('foot' + s), 'foot' + s, q, wr);
    }
    for (const m of [this.body, this.hair]) m.boundingSphere!.center.copy(hip);
  }
  dispose() { this.rig.dispose(); }
}

const hash = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

/** The people on one boat: who they are, where they sit and what they hold. */
export class Crew {
  readonly root = new THREE.Group();
  readonly sailors: Sailor[] = [];
  private readonly mats: THREE.MeshStandardMaterial[] = []; private readonly u = { uAccent: { value: new THREE.Color() }, uWet: { value: 0 } };
  private readonly side: Float32Array; private readonly n: number; private dead = false; private wet = 0;
  constructor(b: BoatSim, accent: number) {
    const s = b.spec, dinghy = s.board.type === 'daggerboard'; this.n = s.crew.n; this.side = new Float32Array(this.n); this.u.uAccent.value.setHex(accent);
    const h = hash(b.id), D: Name[] = ['d1', 'd2', 'd3'], K: Name[] = ['k4', 'k2', 'k3', 'k1'], names = Array.from({ length: this.n }, (_, i): Name => (dinghy ? D[(h + i) % 3] : i === 0 ? 'k1' : K[(h + i) % 3]));
    void Promise.all(names.map(kit)).then((ks) => { if (this.dead) return; const m = new Map<Kit, THREE.MeshStandardMaterial[]>(); for (const k of ks) { let q = m.get(k); if (!q) m.set(k, q = [this.material(k, false), this.material(k, true)]); const S = new Sailor(k, q[0], q[1]); this.sailors.push(S); this.root.add(S.group); } }).catch((e: unknown) => console.warn('Crew could not be loaded', e));
  }
  private material(k: Kit, hair: boolean) {
    const m = new THREE.MeshStandardMaterial({ map: k.maps.albedo, normalMap: k.maps.normal, roughnessMap: k.maps.orm, aoMap: k.maps.orm, roughness: 1, ...(hair ? { alphaTest: 0.42, side: THREE.DoubleSide } : {}) });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u);
      s.fragmentShader = 'uniform vec3 uAccent; uniform float uWet;\n' + s.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\n{ float tm = texture2D(roughnessMap, vRoughnessMapUv).b; diffuseColor.rgb *= mix(vec3(1.0), uAccent * 0.95 + 0.02, tm) * (1.0 - 0.32 * uWet); }')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= 1.0 - 0.5 * uWet;');
    };
    m.customProgramCacheKey = () => 'crew'; this.mats.push(m); return m;
  }

  pose(b: BoatSim, t: number, dt: number, dist: number, rain: number) {
    const s = b.spec, sh = b.d.shape, L = s.hull.loa, R = b.R, dinghy = s.board.type === 'daggerboard', big = L > 9, U = v3(R[3], R[4], R[5]);
    this.wet += ((b.crewWet ? 1 : Math.max(rain * 0.8, dinghy ? 0.25 : 0)) - this.wet) * Math.min(1, dt * (b.crewWet ? 4 : 0.05)); this.u.uWet.value = this.wet;
    const near = quality.high ? 1 : 0.6, base = dist < 9 * near ? 0 : dist < 40 * near ? 1 : 2;
    const inn = v3(), F = v3(), up = v3(), Fc = v3(), Uc = v3(), look = v3();
    this.sailors.forEach((S, i) => {
      const w = S.want, wob = Math.sin(t * 0.37 + i * 2.1) * 0.6 + Math.sin(t * 0.83 + i * 4.4) * 0.4, breath = Math.sin(t * 1.5 + i * 1.7) * 0.004;
      S.lod(Math.min(2, base + (i > 3 && base === 0 ? 1 : 0)));
      const legs = (l: THREE.Vector3, r: THREE.Vector3, pole: THREE.Vector3, toe: THREE.Vector3, splay = 0.12) => { w.foot[0].copy(l); w.foot[1].copy(r); _c.crossVectors(up, pole).normalize(); w.knee[0].copy(pole).addScaledVector(_c, splay); w.knee[1].copy(pole).addScaledVector(_c, -splay); w.toe[0].copy(toe).addScaledVector(_c, 0.14); w.toe[1].copy(toe).addScaledVector(_c, -0.14); };
      const torso = (lean: number) => { facing(w.qP, F, up); facing(w.qC, Fc, Uc); void lean; };
      const eyes = () => { const c = _c.set(0, 0, 1).applyQuaternion(w.qC).clone(), a = Math.acos(clamp(c.dot(look.normalize()), -1, 1)); if (a > 1.15) look.lerp(c, (a - 1.15) / a).normalize(); facing(w.qH, look, up.clone().lerp(U, 0.7)); };
      const both = (x: number, y: number, z: number) => { w.fixed = [false, false]; w.hand[0].set(x, y, z); w.hand[1].set(-x, y, z); };

      if (b.crewWet) {
        const bd = s.board, k = smooth(0.35, 0.8, b.climb), cg = b.cg0y, x = bd.x + (i ? 0.75 : 0.05);
        const wy = (p: THREE.Vector3) => b.y - R[4] * cg + p.dot(U) - b.waterY;
        // Swimming beside the board, then standing on it hauling on the gunwale.
        const swim = v3(x + 0.35, bd.yTop - 0.35, 0); swim.addScaledVector(U, -0.46 + Math.sin(t * 1.9 + i) * 0.04 - wy(swim));
        const st = v3(x, bd.yTop - bd.span * 0.62 * (1 - b.board), 0).addScaledVector(U, 0.05 + S.ankle), hull = _a.set(0, 1, 0).addScaledVector(U, -U.y).normalize().clone();
        const lean = v3().copy(U).multiplyScalar(0.9).addScaledVector(hull, -0.42).normalize(), hipS = v3().copy(st).addScaledVector(lean, S.leg * 0.9).addScaledVector(hull, -0.08);
        w.hip.lerpVectors(swim, hipS, k); up.copy(U).addScaledVector(hull, 0.35 * (1 - k)).lerp(lean, k).normalize(); F.copy(hull); Fc.copy(hull); Uc.copy(up); torso(0); look.copy(hull).addScaledVector(U, 0.2 + 0.3 * k).addScaledVector(X, 0.3 * wob); eyes();
        const kick = Math.sin(t * 5 + i), fl = v3().copy(swim).addScaledVector(U, -S.leg * 0.72 + 0.1 * kick).addScaledVector(hull, -0.35 - 0.12 * kick).addScaledVector(X, 0.1), fr = v3().copy(swim).addScaledVector(U, -S.leg * 0.72 - 0.1 * kick).addScaledVector(hull, -0.35 + 0.12 * kick).addScaledVector(X, -0.1);
        const l = _b.crossVectors(up, hull).normalize().clone(); legs(fl.lerp(v3().copy(st).addScaledVector(l, 0.13), k), fr.lerp(v3().copy(st).addScaledVector(l, -0.13), k), hull, v3().copy(hull).addScaledVector(U, -0.6 * (1 - k)));
        both(lerp(0.2, 0.16, k), lerp(0.12 + 0.05 * Math.sin(t * 2.2 + i), 0.12, k), 0.46); S.solve(dt); return;
      }

      const helm = i === 0, standing = helm && big, h0 = big || L > 6 ? (Math.abs(b.hike) < 0.3 ? Math.sign(b.hike || this.side[i] || 1) * 0.3 : b.hike) : b.hike;
      this.side[i] += (h0 - this.side[i]) * Math.min(1, dt * (standing ? 2 : 5));
      const v = this.side[i], sg = v >= 0 ? 1 : -1, a = Math.abs(v), cross = smooth(0.25, 0, a);
      if (standing) {
        const wh = wheelAt(s, (q) => sh.sheer(q)), wx = wh.x, floor = wh.floor, z = wh.z ? sg * wh.z : sg * 0.1, wr = wh.r, cy = wh.y;
        up.copy(Y).lerp(U, 0.75).normalize(); const fx = wx - 0.42;
        const l = v3(fx + 0.02, floor + S.ankle, z - 0.17), r = v3(fx - 0.04, floor + S.ankle, z + 0.17);
        w.hip.set(fx - 0.02, floor + S.ankle, z).addScaledVector(up, S.leg * 0.985 + breath); F.set(1, 0, 0.12 * wob); Fc.set(1, 0, 0.18 * wob); Uc.copy(up).addScaledVector(X, 0.1).normalize(); torso(0);
        look.set(1, 0.05 + 0.25 * smooth(0.5, 0.9, Math.sin(t * 0.21)), 0.75 * wob); eyes(); legs(l, r, X, X, 0.18);
        const turn = clamp(b.rudder * 1.6, -0.5, 0.5); w.fixed = [true, true]; w.hand[0].set(wx - 0.09, cy + Math.cos(0.95 - turn) * wr, z - Math.sin(0.95 - turn) * wr); w.hand[1].set(wx - 0.09, cy + Math.cos(0.95 + turn) * wr, z + Math.sin(0.95 + turn) * wr);
        S.solve(dt); return;
      }
      const x = dinghy ? b.crewX + (this.n > 1 ? (i ? 0.45 : -0.35) : 0) : L < 9 ? s.crew.x - 1.1 + i * 0.66 : big && L < 15 ? -2.0 - 0.72 * (i - 1) * (i === 3 ? 0.55 : 1) : s.crew.x + (i - this.n / 2) * 0.66;
      const st = clamp(x / L + 0.5, 0.05, 0.92), deck = sh.sheer(st), half = s.wingBeam ? s.wingBeam / 2 : sh.half(st), inb = v3(0, 0, -sg);
      const steer = helm ? 1 : 0, aft = sg > 0 ? 0 : 1, fore = 1 - aft; // left hand is aft when sitting to starboard
      const tiller = () => {
        w.fixed = [false, false]; const pump = 0.05 * Math.sin(t * 0.9 + i) + 0.12 * (0.5 - b.sails[0].pos), s1 = aft ? -1 : 1;
        w.hand[aft].set(s1 * 0.2, helm ? -0.1 : -0.2, helm ? 0.3 : 0.3); w.hand[fore].set(-s1 * 0.12, -0.06 + pump, 0.36);
      };
      if (s.crew.trapeze && a > 0.62) {
        // On the wire: feet on the rack, body stretched out over the water.
        const k = clamp((a - 0.62) / 0.38, 0, 1), an = lerp(0.95, 0.2, k) + 0.03 * wob, z = half * sg, y = deck + 0.13; up.set(0, Math.sin(an), Math.cos(an) * sg);
        F.set(0.25, Math.cos(an), -Math.sin(an) * sg).normalize(); Fc.copy(F).addScaledVector(X, 0.45 + 0.1 * wob).normalize(); Uc.copy(up).addScaledVector(F, 0.16).normalize();
        w.hip.set(x, y, z).addScaledVector(up, S.leg * (0.965 - 0.05 * Math.max(0, wob)) + S.ankle); torso(0); look.set(1, 0.12, -0.25 * sg + 0.3 * wob); eyes();
        const f = v3(x + (sg > 0 ? -0.16 : 0.16), y, z).addScaledVector(up, S.ankle), g = v3(x + (sg > 0 ? 0.16 : -0.16), y, z).addScaledVector(up, S.ankle); legs(f, g, F, F); tiller(); S.solve(dt); return;
      }
      if (dinghy || (helm && !big)) {
        // On the side deck facing inboard, feet under the hiking straps.
        const reach = dinghy ? clamp((a - 0.45) / 0.55, 0, 1) : clamp((a - 0.5) * 0.7, 0, 0.35), an = lerp(1.42, 0.5, reach) + 0.04 * wob * reach;
        const z = sg * half * lerp(0.1, dinghy ? 1.0 : 0.86, smooth(0, 0.6, a)), y = deck + 0.1 + cross * 0.1; up.set(0, Math.sin(an + 0.18), Math.cos(an + 0.18) * sg);
        const crossing = cross * 1.2; F.copy(inb).multiplyScalar(Math.cos(0.25 + crossing)).addScaledVector(X, Math.sin(0.25 + crossing)); Fc.copy(inb).multiplyScalar(Math.cos(0.75 + crossing * 0.6)).addScaledVector(X, Math.sin(0.75 + crossing * 0.6)); Uc.set(0.05, Math.sin(an - 0.12 * reach), Math.cos(an - 0.12 * reach) * sg);
        w.hip.set(x, y + breath, z + sg * 0.1 * reach); torso(0); look.set(1, 0.08 + 0.3 * smooth(0.55, 0.95, Math.sin(t * 0.29 + i)), -0.35 * sg + 0.35 * wob); eyes();
        const fz = z + sg * 0.1 * reach - sg * lerp(0.46, 0.74, Math.max(reach, 0.3)), fy = dinghy ? (s.wingBeam ? deck + 0.02 : deck - 0.1) : deck - 0.26, k = v3(0, 1, -0.25 * sg);
        const pl = v3(x + (sg > 0 ? -0.12 : 0.12), fy + 0.02, fz), pr = v3(x + (sg > 0 ? 0.12 : -0.12), fy, fz + 0.05 * sg); legs(pl, pr, k, v3(0, 0.55, -sg)); tiller(); void steer; S.solve(dt); return;
      }
      const slot = (i * 37) % 10 / 10;
      if (big && L < 15) {
        // Cruising: on the cockpit seats, back against the coaming, one of them to leeward.
        const lee = i === 3 ? -1 : 1, zs = sg * lee * half * 0.47, y = deck - 0.04; inn.copy(inb).multiplyScalar(lee); up.copy(Y).lerp(U, 0.35).addScaledVector(inn, -0.16).normalize(); F.copy(inn).addScaledVector(X, 0.12); Fc.copy(inn).addScaledVector(X, 0.35 + 0.3 * wob); Uc.copy(up).addScaledVector(inn, 0.06).normalize();
        w.hip.set(x, y + breath, zs * (1 - cross)); torso(0); look.set(0.9, 0.05 + 0.3 * smooth(0.5, 0.9, Math.sin(t * 0.23 + i * 2)), -0.8 * sg * lee + 0.8 * wob); eyes();
        const fz = zs - sg * lee * 0.43, fy = deck - 0.52 + S.ankle; legs(v3(x - 0.1 * sg * lee, fy, fz), v3(x + 0.1 * sg * lee, fy, fz + 0.06 * sg * lee), v3(0, 0.5, -sg * lee), v3(0.1, -0.05, -sg * lee), 0.1 + slot * 0.15);
        w.fixed = [false, false]; w.hand[0].set(0.17, -0.27, 0.3 + slot * 0.05); w.hand[1].set(-0.17, -0.26, 0.3); if (i === 2) { w.hand[aft].set(aft ? -0.5 : 0.5, -0.02, -0.02); } S.solve(dt); return;
      }
      // Racing crew: a row on the rail, legs over the side.
      const reach = clamp((a - 0.3) * 1.1, 0, 0.7), lean = 0.12 + 0.55 * reach + 0.05 * wob, z = sg * (half * lerp(0.5, 1, smooth(0, 0.45, a)) - (big ? 0.34 : 0.1)), y = deck + 0.1; up.set(0.02, Math.cos(lean * 0.4), sg * Math.sin(lean * 0.4)); F.set(0.1, 0, sg); Fc.set(0.22 + 0.25 * wob * slot, 0, sg); Uc.set(0.04, Math.cos(lean), sg * Math.sin(lean));
      Fc.addScaledVector(Uc, -Fc.dot(Uc)); w.hip.set(x, y + breath, z); torso(0); look.set(0.9, 0.05, sg * (0.7 + 0.5 * wob)); eyes();
      const fz = big ? sg * (half + 0.1) : z + sg * 0.4, fy = deck - 0.27 - 0.06 * slot; legs(v3(x + sg * 0.1, fy, fz), v3(x - sg * 0.1, fy + 0.03, fz + sg * 0.05), v3(0, 0.35, sg), v3(0.1, -0.45, sg), 0.08);
      if (big) { w.fixed = [true, true]; w.hand[0].set(x + sg * 0.17, deck + 0.33, sg * (half * 0.96 - 0.02)); w.hand[1].set(x - sg * 0.17, deck + 0.33, sg * (half * 0.96 - 0.02)); if (i % 3 === 2) { w.fixed = [false, false]; both(0.16, -0.26, 0.28); } } else both(0.15, -0.24, 0.3);
      S.solve(dt);
    });
  }
  dispose() { this.dead = true; for (const s of this.sailors) s.dispose(); for (const m of this.mats) m.dispose(); }
}
