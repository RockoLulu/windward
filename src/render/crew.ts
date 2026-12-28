import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { FLIES, type BoatSpec, type HullShape } from '../sim/boats.ts';
import { wheelAt } from './boatParts.ts';
import { deckAt, zonesOf } from './rigging.ts';
import { asset, loadTexture, quality } from './assets.ts';
import { rescue } from './rescue.ts';
import { Cast } from './walker.ts';
import { ride } from './ribCrew.ts';
import { astride, lounge, remount } from './motorCrew.ts';
import { aboard, headsetGeometry } from './seaplaneCrew.ts';
import { recline, sunHat, woolHat } from './gliderCrew.ts';
import { leatherHelmet, pilot } from './racerCrew.ts';
import type { Mate } from '../game/company.ts';
import { REGION, type RegionId } from '../sim/world.ts';
import { seen } from './realms.ts';

/** Sailors baked by tools/bake/crew.ts, and the same people in shorts (w). */
type Base = 'd1' | 'd2' | 'd3' | 'k1' | 'k2' | 'k3' | 'k4';
type Name = Base | `${Base}w`;
const HATS: Partial<Record<RegionId, true | 'wool'>> = seen('hats');
const WARM = new Set<RegionId>(['caribbean', 'mediterranean', ...Object.entries(seen('warm')).filter((q) => q[1]).map((q) => q[0] as RegionId)]);
/** The sailor `n` as dressed in the region being sailed. */
export const worn = (n: Base): Name => (WARM.has(REGION.id) ? `${n}w` : n);
interface Kit { bones: string[]; groups: [number, number][]; J: Record<string, THREE.Vector3>; geo: THREE.BufferGeometry; /** Views of `geo` left by people who have gone. Disposing of one would take the buffers from everybody else. */ spare: THREE.BufferGeometry[]; maps: Record<'albedo' | 'normal' | 'orm', THREE.Texture> }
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
  return { bones: h.bones, groups: h.groups, J: Object.fromEntries(Object.entries(h.J).map(([k, v]) => [k, new THREE.Vector3(...v)])), geo: g, spare: [], maps: { albedo, normal, orm } };
}
const kit = (n: Name) => { let k = kits.get(n); if (!k) kits.set(n, k = load(n)); return k; };

/** Bone matrices are written straight in boat space; there is no hierarchy to walk. */
class Rig extends THREE.Skeleton {
  constructor(n: number) { super(Array.from({ length: n }, () => new THREE.Bone())); this.computeBoneTexture(); }
  override update() { if (this.boneTexture) this.boneTexture.needsUpdate = true; }
}

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _m = new THREE.Matrix4(), _a = v3(), _b = v3(), _c = v3(), _d = v3(), _q = new THREE.Quaternion(), ONE = v3(1, 1, 1);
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
    const mk = (m: THREE.Material) => { const g = k.spare.pop() ?? new THREE.BufferGeometry(); if (!g.index) { for (const [n, a] of Object.entries(k.geo.attributes)) g.setAttribute(n, a); g.setIndex(k.geo.index); } const q = new THREE.SkinnedMesh(g, m); q.bindMode = THREE.DetachedBindMode; q.bind(this.rig, new THREE.Matrix4()); q.castShadow = q.receiveShadow = true; q.boundingSphere = new THREE.Sphere(v3(), 1.4); q.userData.shared = true; this.group.add(q); return q; };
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

  /** `pace` is how quickly the body follows what it should be doing. */
  solve(dt: number, pace = 7) {
    const n = this.now, w = this.want, f = this.fresh ? 1 : 1 - Math.exp(-dt * pace); this.fresh = false;
    n.hip.lerp(w.hip, f); n.qP.slerp(w.qP, f); n.qC.slerp(w.qC, f); n.qH.slerp(w.qH, this.fresh ? 1 : f * 0.6);
    for (const i of [0, 1]) { n.foot[i].lerp(w.foot[i], f); n.knee[i].lerp(w.knee[i], f); n.toe[i].lerp(w.toe[i], f); if (n.fixed[i] !== w.fixed[i]) { n.hand[i].copy(w.hand[i]); n.fixed[i] = w.fixed[i]; } else n.hand[i].lerp(w.hand[i], w.fixed[i] ? Math.min(1, f * 2) : f); }
    const B = this.k.bones, id = (s: string) => B.indexOf(s), J = this.k.J, q = new THREE.Quaternion(), p = v3(), hip = n.hip;
    this.put(0, 'hips', n.qP, hip);
    const qs = new THREE.Quaternion().slerpQuaternions(n.qP, n.qC, 0.5), ps = this.joint('hips', n.qP, hip, 'spine', v3()); this.put(id('spine'), 'spine', qs, ps);
    const pc = this.joint('spine', qs, ps, 'chest', v3()); this.put(id('chest'), 'chest', n.qC, pc);
    q.slerpQuaternions(n.qC, n.qH, 0.45); const pn = this.joint('chest', n.qC, pc, 'neck', v3()); this.put(id('neck'), 'neck', q, pn);
    const ph = this.joint('neck', q, pn, 'head', v3()); this.put(id('head'), 'head', n.qH, ph); if (this.headless) for (let c = 0, k = id('head') * 16; c < 12; c++) this.rig.boneMatrices![k + c] = 0;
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
      const el = v3().copy(sh).addScaledVector(d, x).addScaledVector(bend, h), wr = v3().copy(sh).addScaledVector(d, D); if (this.arms === 'low') el.copy(wr).add(_a.set(-0.92, 0.08, -sg * 0.38).multiplyScalar(L.f));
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
    if (this.arms) { // Seen from behind the own shoulders: all but forearms and hands shrinks to a point at the elbow or under the seat.
      const o = this.rig.boneMatrices!; B.forEach((n, i) => { if (/^(fore|twist|hand)/.test(n)) return; const at = n.startsWith('arm') ? this.at[id('fore' + n.slice(3))] : hip, k = i * 16; for (let c = 0; c < 12; c++) o[k + c] = 0; o[k + 12] = at.x; o[k + 13] = at.y; o[k + 14] = at.z; });
    }
    for (const m of [this.body, this.hair]) m.boundingSphere!.center.copy(hip);
  }
  /** Somebody is looking out through these eyes. */
  headless = false; /** Only the forearms are drawn; `low`: with the elbows down, so that nobody looks into the end of a sleeve. */ arms: false | 'low' | 'fore' = false;
  eye(out: THREE.Vector3) { return out.set(0, 0.095, 0.1).applyQuaternion(this.now.qH).add(this.at[this.k.bones.indexOf('head')]); }
  /** Put something on the head. */
  wear(o: THREE.Object3D) { const i = this.k.bones.indexOf('head'); o.position.copy(this.at[i]); o.quaternion.copy(this.now.qH); }
  /** Freeze the solved pose into plain triangles, leaving out those that hang on a hidden bone. */
  freeze(l: number, hide: RegExp) {
    const g = this.k.geo, [o, n] = this.k.groups[l * 2], I = g.index!, sk = g.attributes.skinIndex, w = g.attributes.skinWeight, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, M = this.rig.boneMatrices!;
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], map = new Map<number, number>(), gone = this.k.bones.map((b) => hide.test(b));
    const add = (v: number) => {
      let i = map.get(v); if (i !== undefined) return i; map.set(v, i = map.size); const p = [0, 0, 0], q = [0, 0, 0], x = P.getX(v), y = P.getY(v), z = P.getZ(v), a = N.getX(v), b = N.getY(v), c = N.getZ(v);
      for (let j = 0; j < 4; j++) { const f = w.getComponent(v, j), m = sk.getComponent(v, j) * 16; if (f) for (let r = 0; r < 3; r++) { p[r] += f * (M[m + r] * x + M[m + 4 + r] * y + M[m + 8 + r] * z + M[m + 12 + r]); q[r] += f * (M[m + r] * a + M[m + 4 + r] * b + M[m + 8 + r] * c); } }
      pos.push(...p); nor.push(...q); uv.push(U.getX(v), U.getY(v)); return i;
    };
    for (let i = o; i < o + n; i += 3) { const t = [I.getX(i), I.getX(i + 1), I.getX(i + 2)]; if (t.some((v) => gone[sk.getX(v)] && w.getX(v) > 0.5)) continue; idx.push(...t.map(add)); }
    return { pos, nor, uv, idx };
  }
  dispose() { this.rig.dispose(); this.k.spare.push(this.body.geometry, this.hair.geometry); }
}

/** Open-faced sailing helmet around the head joint: a shell with a rim that drops over the ears and the neck. */
export function helmetGeometry(seg = 20, rows = 9): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [], C = [0, 0.082, 0.022], R = [0.094, 0.112, 0.122];
  for (let i = 0; i <= seg; i++) {
    const az = (i / seg) * Math.PI * 2, f = Math.cos(az), rim = f > 0 ? lerp(-0.5, 0.42, smooth(0.35, 0.8, f)) : lerp(-0.5, -0.72, -f);
    for (let j = 0; j <= rows + 1; j++) {
      const inn = j > rows, el = lerp(Math.PI / 2, rim, Math.min(1, j / rows)), r = inn ? 0.9 : j === rows ? 0.985 : 1 + 0.03 * Math.max(0, f) * smooth(0.6, 1, j / rows) * smooth(0.4, 0.9, f), c = Math.cos(el) * r;
      pos.push(C[0] + Math.sin(az) * c * R[0], C[1] + Math.sin(el) * R[1] * r, C[2] + f * c * R[2]);
    }
  }
  const n = rows + 2; for (let i = 0; i < seg; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j, b = a + n; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

const hash = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

let headset: THREE.BufferGeometry | null = null, cotton: THREE.BufferGeometry | null = null, leather: THREE.BufferGeometry | null = null, headsetPaint: THREE.Material | null = null;
/** The people on one boat: who they are, where they sit and what they hold. */
export class Crew {
  readonly root = new THREE.Group();
  readonly sailors: Sailor[] = [];
  private readonly mats: THREE.MeshStandardMaterial[] = []; private readonly u = { uAccent: { value: new THREE.Color() }, uWet: { value: 0 } };
  /** Which side each one sits on, and how far along a walk to the other side is (0: seated). */
  private readonly side: Float32Array; private readonly on: Int8Array; private readonly walk: Float32Array; private calm = 0; private floor: ((x: number, z: number) => number) | null = null; private readonly n: number; private dead = false; private wet = 0; private readonly hats: THREE.Mesh[] = [];
  /** Players among the crew, if there are any. */
  private cast: Cast | null = null; private readonly ski: boolean; /** Steered sitting down, with something worth seeing in front. */ private readonly sits: boolean; /** In the cabin of an aircraft. */ private readonly flies: boolean; /** On their backs under the canopy of a glider. */ private readonly soars: boolean; /** White overalls, gloves, leather helmet. */ private readonly races: boolean; private readonly hire: (from: number, to: number) => void; private hired = 0;
  constructor(b: BoatSim, accent: number, n = b.spec.crew.n) {
    const s = b.spec, dinghy = s.board.type === 'daggerboard' || s.id === 'jetski'; this.n = n; this.ski = s.id === 'jetski'; this.flies = FLIES(s.id); this.soars = (s.id as string) === 'glider'; this.races = (s.id as string) === 'racer'; this.sits = this.ski || this.flies || s.id === 'yacht80'; this.side = new Float32Array(this.n); this.on = new Int8Array(this.n); this.walk = new Float32Array(this.n); this.u.uAccent.value.setHex(accent);
    const h = hash(b.id), D: Base[] = ['d1', 'd2', 'd3'], K: Base[] = ['k4', 'k2', 'k3', 'k1'], base = (i: number): Base => (dinghy ? D[(h + i) % 3] : s.flight ? 'd3' : i === 0 ? 'k1' : K[(h + i) % 3]), name = (i: number): Name => (this.soars ? `${(['k1', 'k2', 'k3', 'k4'] as const)[(h + i) % 4]}w` : worn(base(i))), m = new Map<Kit, THREE.MeshStandardMaterial[]>();
    this.hire = (from, to) => { this.hired = to; void Promise.all(Array.from({ length: to - from }, (_, i) => kit(name(from + i)))).then((ks) => { if (this.dead) return; for (const k of ks) { let q = m.get(k); if (!q) m.set(k, q = [this.material(k, false), this.material(k, true)]); const S = new Sailor(k, q[0], q[1]); this.sailors.push(S); this.root.add(S.group); if (this.flies) { const q = new THREE.Mesh(this.races ? leather ??= leatherHelmet() : this.soars ? cotton ??= sunHat() : headset ??= headsetGeometry(), headsetPaint ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide })); q.userData.shared = true; q.castShadow = true; this.hats.push(q); this.root.add(q); } else if (s.flight) { const q = new THREE.Mesh(helmetGeometry(), new THREE.MeshStandardMaterial({ color: accent, roughness: 0.28, side: THREE.DoubleSide })); q.castShadow = q.receiveShadow = true; this.hats.push(q); this.root.add(q); } else if (HATS[REGION.id] && (!dinghy || HATS[REGION.id] === 'wool')) { const q = new THREE.Mesh(HATS[REGION.id] === 'wool' ? woolHat(h + this.hats.length) : cotton ??= sunHat(), headsetPaint ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide })); q.userData.shared = true; q.castShadow = true; this.hats.push(q); this.root.add(q); } } }).catch((e: unknown) => console.warn('Crew could not be loaded', e)); }; if (n) this.hire(0, n);
  }
  /** Players on board. Each takes over from one of the crew. */
  play(b: BoatSim, l: Mate[] | null) { if (!l) { if (this.cast) for (const S of this.sailors) { S.group.visible = true; S.headless = S.arms = false; } this.cast = null; return; } this.cast ??= new Cast(b, this.n); this.cast.mates = l; if (this.cast.size > this.hired) this.hire(this.hired, this.cast.size); }
  /** Sailor in a role: at the helm, and whoever has the sheet in hand. */
  private body(role: number) { const j = this.cast ? this.cast.playing(role) : role; return this.sailors[j] as Sailor | undefined; }
  get helm() { return this.body(0); }
  get tail() { const j = this.cast?.holding('main') ?? -1; return j >= 0 ? this.sailors[j] : this.body(this.n - 1) ?? this.helm; }
  wire(i: number) { return this.body(i); }
  /** Out on the wire? */
  hangs(i: number, hike: number) { const j = this.cast?.playing(i) ?? -1; return Math.abs((j >= 0 ? this.cast!.hike(j) : undefined) ?? hike) > 0.62; }
  /** Eyes of a player, in body axes, with the head's own turn. While `through` is set the head itself is not drawn. */
  eye(id: string, through: boolean, out: THREE.Vector3): boolean { const S = this.sailors[this.cast?.body(id) ?? -1]; if (!S) return false; if (this.sits && S === this.helm) return this.through(through, out) || (!through && S.at[0].lengthSq() > 1e-6 && (S.eye(out), true)); S.arms = false; S.headless = through; if (S.at[0].lengthSq() < 1e-6) return false; S.eye(out); return true; }
  /** From just behind the eyes of whoever steers, so that hands, wheel or handlebar are in the picture. */
  through(on: boolean, out: THREE.Vector3): boolean { const S = this.helm; if (!S) return false; S.arms = on && (this.ski ? 'low' : 'fore'); if (!on || S.at[0].lengthSq() < 1e-6) return false; const [x, y] = this.ski ? [-0.6, 0.13] : this.flies ? [-0.03, 0.02] : [-0.36, 0.06]; S.eye(out); out.x += x; out.y += y; if (this.ski) { out.x = lerp(out.x, -0.66, 0.65); out.y = lerp(out.y, 1.7, 0.65); } return true; }
  /** Is anybody in the way of a camera `r` metres from this player, in direction (x, z)? */
  blocked(id: string, x: number, z: number, r: number) { const j = this.cast?.body(id) ?? -1, o = this.sailors[j]?.at[0]; return !!o && this.sailors.some((S, i) => { if (i === j || !S.group.visible) return false; const dx = S.at[0].x - o.x, dz = S.at[0].z - o.z, d = dx * x + dz * z; return d > 0.35 && d < r + 0.5 && Math.abs(dx * z - dz * x) < 0.6; }); }
  private material(k: Kit, hair: boolean) {
    const m = new THREE.MeshStandardMaterial({ map: k.maps.albedo, normalMap: k.maps.normal, roughnessMap: k.maps.orm, aoMap: k.maps.orm, roughness: 1, ...(hair ? { alphaTest: 0.42, side: THREE.DoubleSide } : {}) });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u);
      s.fragmentShader = 'uniform vec3 uAccent; uniform float uWet;\n' + s.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\n{ float tm = texture2D(roughnessMap, vRoughnessMapUv).b; diffuseColor.rgb *= mix(vec3(1.0), uAccent * 0.95 + 0.02, tm) * (1.0 - 0.32 * uWet); }')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= 1.0 - 0.5 * uWet;');
    };
    if (this.races) this.dress(m, k); else m.customProgramCacheKey = () => 'crew'; this.mats.push(m); return m;
  }
  /** The same person in white overalls and brown gloves: all below the collar but the hands, told apart by where it is on the body standing at rest. */
  private dress(m: THREE.MeshStandardMaterial, k: Kit) {
    const before = m.onBeforeCompile, J = k.J, at = (v: THREE.Vector3) => `vec3(${v.x.toFixed(4)}, ${v.y.toFixed(4)}, ${v.z.toFixed(4)})`, axis = (s: string) => at(_a.copy(J['hand' + s]).sub(J['fore' + s]).normalize()); m.customProgramCacheKey = () => `overalls${J.head.y.toFixed(3)}`;
    m.onBeforeCompile = (s, r) => { before.call(m, s, r); s.vertexShader = 'varying vec3 vRest;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;'); s.fragmentShader = 'varying vec3 vRest;\n' + s.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      { float hand = max(dot(vRest - ${at(J.handL)}, ${axis('L')}) + step(distance(vRest, ${at(J.handL)}), 0.3) - 1.0, dot(vRest - ${at(J.handR)}, ${axis('R')}) + step(distance(vRest, ${at(J.handR)}), 0.3) - 1.0), l = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)); float neck = ${(J.neck.y + 0.035).toFixed(4)};
        if (hand > -0.02) { diffuseColor.rgb = vec3(0.12, 0.055, 0.028) * (0.75 + 0.8 * l); roughnessFactor = 0.6; } else if (vRest.y < neck + 0.35 * max(0.0, -vRest.z)) { diffuseColor.rgb = vec3(0.7, 0.68, 0.6) * (0.86 + 0.25 * smoothstep(0.0, 0.5, l)) * (1.0 - 0.25 * uWet); roughnessFactor = 0.85; } }`); };
  }

  pose(b: BoatSim, t: number, dt: number, dist: number, rain: number) {
    const s = b.spec, sh = b.d.shape, L = s.hull.loa, R = b.R, dinghy = s.board.type === 'daggerboard', big = L > 9, U = v3(R[3], R[4], R[5]);
    this.wet += ((b.crewWet ? 1 : Math.max(rain * 0.8, dinghy ? 0.25 : 0)) - this.wet) * Math.min(1, dt * (b.crewWet ? 4 : 0.05)); this.u.uWet.value = this.wet;
    const near = quality.high ? 1 : 0.6, base = dist < 9 * near ? 0 : dist < 40 * near ? 1 : 2;
    this.calm = Math.abs(b.hike) < 0.1 ? Math.min(1, this.calm + dt * 0.4) : 0; const floor = this.floor ??= deckAt(sh, zonesOf(s.id));
    const inn = v3(), F = v3(), up = v3(), Fc = v3(), Uc = v3(), look = v3();
    const C = this.cast; C?.update(b, dt);
    this.sailors.forEach((S, j) => {
      const role = C ? C.role(j) : j, i = role ?? j, hike = C?.hike(j) ?? b.hike;
      if (C) { S.group.visible = role !== null; if (role === null && !b.crewWet) { S.lod(base); S.group.visible = C.pose(j, S, b, t, dt, this.root); return; } }
      const w = S.want, wob = Math.sin(t * 0.37 + i * 2.1) * 0.6 + Math.sin(t * 0.83 + i * 4.4) * 0.4, breath = Math.sin(t * 1.5 + i * 1.7) * 0.004;
      S.lod(Math.min(2, base + (i > 3 && base === 0 ? 1 : 0)));
      if (s.engine && !b.crewWet) { (this.races ? pilot : this.soars ? recline : this.flies ? aboard : s.id === 'yacht80' ? lounge : s.id === 'jetski' ? astride : ride)(S, i, b, t, dt); return; }
      const legs = (l: THREE.Vector3, r: THREE.Vector3, pole: THREE.Vector3, toe: THREE.Vector3, splay = 0.12) => { w.foot[0].copy(l); w.foot[1].copy(r); _c.crossVectors(up, pole).normalize(); w.knee[0].copy(pole).addScaledVector(_c, splay); w.knee[1].copy(pole).addScaledVector(_c, -splay); w.toe[0].copy(toe).addScaledVector(_c, 0.14); w.toe[1].copy(toe).addScaledVector(_c, -0.14); };
      const torso = (lean: number) => { facing(w.qP, F, up); facing(w.qC, Fc, Uc); void lean; };
      const eyes = () => { const c = _c.set(0, 0, 1).applyQuaternion(w.qC).clone(), a = Math.acos(clamp(c.dot(look.normalize()), -1, 1)); if (a > 1.15) look.lerp(c, (a - 1.15) / a).normalize(); facing(w.qH, look, up.clone().lerp(U, 0.7)); };
      const both = (x: number, y: number, z: number) => { w.fixed = [false, false]; w.hand[0].set(x, y, z); w.hand[1].set(-x, y, z); };

      if (b.crewWet) { this.walk[i] = 0; this.on[i] = 0; (s.id === 'jetski' ? remount : rescue)(S, i, b, t, dt); return; }

      const helm = i === 0, standing = helm && big, h0 = big || L > 6 ? (Math.abs(b.hike) < 0.3 ? Math.sign(b.hike || this.side[i] || 1) * 0.3 : b.hike) : hike;
      // Nobody slides across: they stay on their side until the weight has to go over, then walk.
      const to = h0 >= 0 ? 1 : -1, was = this.on[i] || to, seat = Math.max(Math.abs(h0), big || L > 6 ? 0.3 : 0.42 * (1 - smooth(0.4, 1, this.calm)));
      if (!this.on[i]) { this.on[i] = to; this.side[i] = to * seat; }
      if (!this.walk[i] && to !== was && (Math.abs(hike) > 0.06 || this.calm === 1)) { if (Math.abs(this.side[i]) > 0.2) this.walk[i] = 1e-4 - (standing ? 0 : 0.16 * (i % 3)) * (this.n > 2 ? 1 : 0.4); else this.on[i] = to; }
      this.side[i] += (this.on[i] * (to === this.on[i] ? seat : Math.min(seat, 0.42)) - this.side[i]) * Math.min(1, dt * 5);
      const v = this.side[i], sg = v >= 0 ? 1 : -1, a = Math.abs(v), cross = smooth(0.25, 0, a);
      if (standing) {
        const wh = wheelAt(s, (q) => sh.sheer(q)), wx = wh.x, sole = wh.floor, z = wh.z ? sg * wh.z : sg * 0.1, wr = wh.r, cy = wh.y;
        up.copy(Y).lerp(U, 0.75).normalize(); const fx = wx - 0.42;
        const l = v3(fx + 0.02, sole + S.ankle, z - 0.17), r = v3(fx - 0.04, sole + S.ankle, z + 0.17);
        if (this.walk[i]) { if (Math.abs(z) > 0.3 && this.cross(S, i, dt, fx - 0.1, z, s, () => sole, up, F, Fc, Uc, look, true)) return; if (Math.abs(z) <= 0.3) { this.walk[i] = 0; this.on[i] = -sg; } }
        w.hip.set(fx - 0.02, sole + S.ankle, z).addScaledVector(up, S.leg * 0.985 + breath); F.set(1, 0, 0.12 * wob); Fc.set(1, 0, 0.18 * wob); Uc.copy(up).addScaledVector(X, 0.1).normalize(); torso(0);
        look.set(1, 0.05 + 0.25 * smooth(0.5, 0.9, Math.sin(t * 0.21)), 0.75 * wob); eyes(); legs(l, r, X, X, 0.18);
        const turn = clamp(b.rudder * 1.6, -0.5, 0.5); w.fixed = [true, true]; w.hand[0].set(wx - 0.09, cy + Math.cos(0.95 - turn) * wr, z - Math.sin(0.95 - turn) * wr); w.hand[1].set(wx - 0.09, cy + Math.cos(0.95 + turn) * wr, z + Math.sin(0.95 + turn) * wr);
        S.solve(dt); return;
      }
      const x = s.crew.seats ? s.crew.seats[i] : dinghy ? b.crewX + (this.n > 1 ? (i ? 0.45 : -0.35) : 0) : L < 9 ? s.crew.x - 1.1 + i * 0.66 : big && L < 15 ? -2.0 - 0.72 * (i - 1) * (i === 3 ? 0.55 : 1) : s.crew.x + (i - this.n / 2) * 0.66;
      const st = clamp(x / L + 0.5, 0.05, 0.92), rise = s.flight ? RACK : 0, deck = sh.sheer(st), half = s.wingBeam ? s.wingBeam / 2 : sh.half(st), inb = v3(0, 0, -sg);
      if (this.walk[i]) {
        const from = sg * (dinghy || !big ? half * lerp(0.1, dinghy ? 1 : 0.86, smooth(0, 0.6, a)) : L < 15 ? half * 0.47 * (i === 3 ? -1 : 1) : half - 0.34), net = s.wingBeam ? 0.06 : 0;
        const snug = big && L < 15; // Behind the sprayhood, not over it.
        if (this.cross(S, i, dt, snug ? x - 0.35 : x, from, s, (px, pz) => floor(snug ? Math.min(px, -0.18 * L) : px, pz) + (net + rise) * Math.min(1, Math.abs(pz) / half), up, F, Fc, Uc, look, false)) return;
      }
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
      if (dinghy || s.crew.seats || (helm && !big)) {
        // On the side deck facing inboard, feet under the hiking straps.
        const reach = dinghy ? clamp((a - 0.45) / 0.55, 0, 1) : clamp((a - 0.5) * 0.7, 0, 0.35), an = lerp(1.42, 0.5, reach) + 0.04 * wob * reach;
        const z = sg * half * lerp(0.1, dinghy ? 1.0 : 0.86, smooth(0, 0.6, a)), y = deck + 0.1 + cross * 0.1 + rise * Math.min(1, Math.abs(z) / half); up.set(0, Math.sin(an + 0.18), Math.cos(an + 0.18) * sg);
        const crossing = cross * 1.2; F.copy(inb).multiplyScalar(Math.cos(0.25 + crossing)).addScaledVector(X, Math.sin(0.25 + crossing)); Fc.copy(inb).multiplyScalar(Math.cos(0.75 + crossing * 0.6)).addScaledVector(X, Math.sin(0.75 + crossing * 0.6)); Uc.set(0.05, Math.sin(an - 0.12 * reach), Math.cos(an - 0.12 * reach) * sg);
        w.hip.set(x, y + breath, z + sg * 0.1 * reach); torso(0); look.set(1, 0.08 + 0.3 * smooth(0.55, 0.95, Math.sin(t * 0.29 + i)), -0.35 * sg + 0.35 * wob); eyes();
        const fz = z + sg * 0.1 * reach - sg * lerp(0.46, 0.74, Math.max(reach, 0.3)), fy = dinghy ? (s.wingBeam ? deck + 0.02 + rise * Math.min(1, Math.abs(fz) / half) : deck - 0.1) : deck - 0.26, k = v3(0, 1, -0.25 * sg);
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
    this.hats.forEach((q, i) => { this.sailors[i].wear(q); q.visible = this.sailors[i].group.visible && !this.sailors[i].headless && !(this.flies && this.sailors[i].arms); });
  }
  /** Walk from one side to the other, bent double under the boom. False once there, or while still waiting for the others to clear the way. */
  private cross(S: Sailor, i: number, dt: number, x: number, from: number, s: BoatSpec, floor: (x: number, z: number) => number, up: THREE.Vector3, F: THREE.Vector3, Fc: THREE.Vector3, Uc: THREE.Vector3, look: THREE.Vector3, tall: boolean): boolean {
    const w = S.want, len = Math.abs(from) * 2, sg = from >= 0 ? 1 : -1, dir = -sg, secs = clamp(len / (this.n > 2 ? 1.25 : 1.7), 0.8, 2.6), p = this.walk[i] += (dt / secs) * (this.walk[i] < 0 ? secs : 1);
    if (p <= 0) return false;
    if (p >= 1) { this.walk[i] = 0; this.on[i] = -this.on[i] as 1 | -1; this.side[i] = -this.side[i]; return false; }
    const N = Math.max(2, Math.round(len / 0.5)), step = len / N, q = lerp(p, p * p * (3 - 2 * p), 0.6), ph = q * N, z = from + dir * q * len, mid = 1 - Math.abs(2 * q - 1), ground = floor(x, z);
    // Room between the sole and the boom decides how low the back has to go.
    const room = clamp(s.main.y - 0.16 - ground, 0.55, 1.5), hip = tall ? S.leg * 0.86 : clamp(room * 0.54, 0.34, S.leg * 0.8), lean = Math.acos(clamp((room - 0.24 - hip) / 0.6, 0.08, tall ? 0.6 : 0.34)), bob = 0.025 * Math.cos(ph * Math.PI * 2);
    F.set(0.45, 0, dir).normalize(); up.set(0, 1, 0).multiplyScalar(Math.cos(lean * 0.6)).addScaledVector(F, Math.sin(lean * 0.6)); Fc.copy(F).multiplyScalar(Math.cos(lean)).addScaledVector(Y, -Math.sin(lean)); Uc.copy(Y).multiplyScalar(Math.cos(lean)).addScaledVector(F, Math.sin(lean));
    // The hips trail the shoulders, the way weight sits over the feet when bent double.
    w.hip.set(x, ground + S.ankle + hip + bob, z).addScaledVector(F, -0.2 * Math.sin(lean)); facing(w.qP, _d.copy(F).multiplyScalar(Math.cos(lean * 0.6)).addScaledVector(Y, -Math.sin(lean * 0.6)), up); facing(w.qC, Fc, Uc);
    look.copy(F).addScaledVector(Y, -0.35 * Math.sin(lean)).addScaledVector(X, 0.25); facing(w.qH, look.normalize(), _d.copy(Y).addScaledVector(F, 0.35).clone());
    const left = _d.crossVectors(Y, F).normalize().clone();
    for (const j of [0, 1]) {
      const c = (ph + j) / 2, m = Math.floor(c), f = c - m, plant = (k: number) => clamp((2 * k - j + 1.5) * step, 0, len), sw = smooth(0, 0.5, f), at = lerp(plant(m - 1), plant(m), sw), fz = from + dir * at, side = j ? -0.11 : 0.11;
      const fx = x + left.x * side; w.foot[j].set(fx, floor(fx, fz) + S.ankle + (f < 0.5 ? 0.09 * Math.sin(f * 2 * Math.PI) : 0), fz + left.z * side);
      w.knee[j].copy(F).addScaledVector(left, j ? -0.25 : 0.25).addScaledVector(Y, 0.3); w.toe[j].copy(F).addScaledVector(left, j ? -0.12 : 0.12);
      // Arms hang and swing against the legs; low down the hands help along.
      w.hand[j].set(j ? -0.2 : 0.2, 0.02 + 0.12 * Math.cos((c + 0.25) * Math.PI * 2), 0.34 + 0.06 * mid);
    }
    w.fixed = [false, false]; S.solve(dt, 7 + 9 * smooth(0, 0.2, p) * smooth(1, 0.85, p)); return true;
  }
  dispose() { this.dead = true; for (const s of this.sailors) s.dispose(); for (const m of this.mats) m.dispose(); }
}

/** How far the racks of a Moth climb from the hull to their outer tube. */
export const RACK = 0.27;
/** Just behind and inboard of the head of the sailor on a Moth, in body axes; follows the pose in `Crew.pose`. */
export function sailorEye(b: BoatSim): [number, number, number] {
  const s = b.spec, a = Math.abs(b.hike), sg = Math.sign(b.hike), half = s.wingBeam! / 2, reach = clamp((a - 0.45) / 0.55, 0, 1), an = lerp(1.42, 0.5, reach), z = half * lerp(0.1, 1, smooth(0, 0.6, a)) * smooth(0, 0.12, a), up = 0.74;
  return [b.crewX - 1.15, b.d.shape.sheer(0.4) + 0.36 + RACK * Math.min(1, z / half) + up * Math.sin(an), sg * (z + up * Math.cos(an)) * 0.62];
}
/** Trench crew: aft to forward on each side a helm, a trimmer and two on the grinder pedestals. */
export const trench = (s: BoatSpec, i: number) => { const j = i % 4, sg = i < 4 ? 1 : -1; return { x: s.crew.x + (j - 1.5) * 1.42, sg, j }; };
/** Centre and depth of the crew trenches as fractions of the half beam and metres. */
export const TRENCH = { z: 0.685, w0: 0.535, w1: 0.835, floor: 1 };

const teams = new Map<number, Promise<{ geo: THREE.BufferGeometry; k: Kit }>>();
/** The whole crew of a big foiler as one mesh, posed once and shared by every boat of the class. */
function team(s: BoatSpec, sh: HullShape, lod: number) {
  let t = teams.get(lod); if (t) return t;
  t = kit('d3').then((k) => {
    const m = new THREE.MeshBasicMaterial(), pos: number[] = [], nor: number[] = [], uv: number[] = [], fig: number[] = [], hat: number[] = [], idx: number[] = [], up = v3(), F = v3(1, 0, 0), helmet = helmetGeometry(lod ? 12 : 18, lod ? 5 : 8), hp = helmet.attributes.position, hn = helmet.attributes.normal, o = new THREE.Object3D();
    for (let i = 0; i < s.crew.n; i++) {
      const S = new Sailor(k, m, m), w = S.want, { x, sg, j } = trench(s, i), st = clamp(x / s.hull.loa + 0.5, 0, 1), deck = sh.sheer(st), z = sg * sh.half(st) * TRENCH.z, lean = [0.12, 0.3, 0.72, 0.8][j] + 0.05 * Math.sin(i * 2.3), hy = deck - [0.27, 0.36, 0.4, 0.42][j], fl = deck - TRENCH.floor + S.ankle, tw = 0.1 * Math.sin(i * 4.1);
      up.set(Math.sin(lean), Math.cos(lean), 0); w.hip.set(x, hy, z); facing(w.qP, v3(Math.cos(lean * 0.5), -Math.sin(lean * 0.5), 0), v3(Math.sin(lean * 0.5), Math.cos(lean * 0.5), 0)); facing(w.qC, v3(Math.cos(lean), -Math.sin(lean), tw), up);
      facing(w.qH, [v3(1, 0.02, -0.25 * sg), v3(1, 0.42, -0.5 * sg), v3(1, -0.12, 0.1), v3(1, -0.02, -0.15 * sg)][j].normalize(), v3(0.1, 1, 0));
      w.foot[0].set(x + 0.1, fl, z - 0.15); w.foot[1].set(x - 0.12, fl, z + 0.15); w.knee[0].set(1, 0.2, -0.15); w.knee[1].set(1, 0.2, 0.15); w.toe[0].copy(F); w.toe[1].copy(F);
      w.fixed = [true, true]; const hx = x + [0.44, 0.4, 0.62, 0.62][j], hh = deck - [0.02, 0.2, 0.18, 0.18][j], hw = [0.19, 0.12, 0.2, 0.2][j]; w.hand[0].set(hx, hh + (j > 1 ? 0.07 : 0), z - hw); w.hand[1].set(hx, hh - (j > 1 ? 0.07 : 0), z + hw);
      S.solve(1);
      const f = S.freeze(lod ? 2 : 1, /shin|foot/), base = pos.length / 3, amp = j > 1 ? 1 : 0.12;
      const tag = (y: number, h: number) => { fig.push(i * 1.9, amp, sg, clamp(y - hy, 0, 0.8)); hat.push(h); };
      for (const [a, b] of [[pos, f.pos], [nor, f.nor], [uv, f.uv]]) for (const q of b) a.push(q); for (let q = 1; q < f.pos.length; q += 3) tag(f.pos[q], 0); for (const q of f.idx) idx.push(base + q);
      S.wear(o); o.updateMatrix(); const hb = pos.length / 3; for (let q = 0; q < hp.count; q++) { _a.fromBufferAttribute(hp, q); const stripe = 1 + Math.min(1, Math.abs(_a.x) * 9); _a.applyMatrix4(o.matrix); pos.push(_a.x, _a.y, _a.z); tag(_a.y, stripe); _b.fromBufferAttribute(hn, q).applyQuaternion(o.quaternion); nor.push(_b.x, _b.y, _b.z); uv.push(0.5, 0.5); }
      for (let q = 0; q < helmet.index!.count; q++) idx.push(hb + helmet.index!.getX(q)); S.dispose();
    }
    const g = new THREE.BufferGeometry(); for (const [n, a, c] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['aFig', fig, 4], ['aHat', hat, 1]] as const) g.setAttribute(n, new THREE.Float32BufferAttribute(a, c)); g.setIndex(idx); return { geo: g, k };
  });
  teams.set(lod, t); return t;
}

/** Eight in the trenches. Two draw calls at most, however many boats race. */
export class CupCrew {
  readonly root = new THREE.Group(); private readonly lods: THREE.Mesh[] = []; private dead = false; private mat: THREE.MeshStandardMaterial | null = null;
  private readonly u = { uAccent: { value: new THREE.Color() }, uTrim: { value: new THREE.Color() }, uWet: { value: 0.25 }, uT: { value: 0 }, uGone: { value: 0 }, uDuck: { value: new THREE.Vector2() } };
  constructor(s: BoatSpec, sh: HullShape, accent: number, trim: number) {
    this.u.uAccent.value.setHex(accent); this.u.uTrim.value.setHex(trim);
    void Promise.all([team(s, sh, 0), team(s, sh, 1)]).then((l) => {
      if (this.dead) return; const k = l[0].k, m = this.mat = new THREE.MeshStandardMaterial({ map: k.maps.albedo, normalMap: k.maps.normal, roughnessMap: k.maps.orm, aoMap: k.maps.orm, roughness: 1, side: THREE.DoubleSide });
      m.onBeforeCompile = (q) => {
        Object.assign(q.uniforms, this.u);
        // Grinders work, everybody sways a little, and the leeward side gets down when the foot of the main comes over.
        q.vertexShader = 'attribute vec4 aFig; attribute float aHat; varying float vHat; uniform float uT, uGone; uniform vec2 uDuck;\n' + q.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          { vHat = aHat; float a = uT * (aFig.y > 0.5 ? 8.5 : 1.3) + aFig.x, h = aFig.w; transformed.x += sin(a) * 0.10 * h * aFig.y; transformed.z += cos(a) * 0.07 * h * aFig.y; float d = aFig.z > 0.0 ? uDuck.y : uDuck.x; transformed.y -= d * h * 0.75; transformed.x += d * h * 0.55; if (mod(floor(uGone / exp2(floor(aFig.x / 1.9 + 0.5))), 2.0) > 0.5) transformed *= 0.0; }`);
        q.fragmentShader = 'varying float vHat; uniform vec3 uAccent, uTrim; uniform float uWet;\n' + q.fragmentShader
          .replace('#include <map_fragment>', '#include <map_fragment>\n{ float tm = texture2D(roughnessMap, vRoughnessMapUv).b; diffuseColor.rgb *= mix(vec3(1.0), uAccent * 0.95 + 0.02, tm) * (1.0 - 0.32 * uWet); float bl = smoothstep(1.5, 2.2, diffuseColor.b / max(max(diffuseColor.r, diffuseColor.g * 0.75), 0.004)) * smoothstep(0.02, 0.06, diffuseColor.b) * (1.0 - tm); diffuseColor.rgb = mix(diffuseColor.rgb, uAccent * 0.8, bl); if (vHat > 0.5) diffuseColor.rgb = mix(uTrim, uAccent, smoothstep(1.18, 1.2, vHat)); }')
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vHat > 0.5 ? 0.25 : roughnessFactor * (1.0 - 0.5 * uWet);');
      };
      m.customProgramCacheKey = () => 'cupcrew';
      l.forEach((q, i) => { const e = new THREE.Mesh(q.geo, m); e.userData.shared = true; e.castShadow = !i; e.receiveShadow = true; e.visible = i > 0; this.lods.push(e); this.root.add(e); });
    }).catch((e: unknown) => console.warn('Crew could not be loaded', e));
  }
  /** Leaves out the figures whose places players have taken. */
  play(l: Mate[] | null) { let gone = 0, rest = 0; for (const m of l ?? []) { if (m.at?.stance === 'trench' && m.gait === 2) gone |= 1 << m.at.n!; else rest++; } for (const i of [7, 3, 6, 2]) if (rest && !(gone & (1 << i))) { gone |= 1 << i; rest--; } this.u.uGone.value = gone; }
  update(t: number, near: boolean, port: number, starboard: number) { this.u.uT.value = t; this.u.uDuck.value.set(port, starboard); this.lods.forEach((m, i) => { m.visible = near === !i; }); }
  dispose() { this.dead = true; this.mat?.dispose(); }
}
/** For crews that are posed once and frozen elsewhere. */
export { Sailor, facing, kit };
