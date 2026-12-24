import * as THREE from 'three';
import { mulberry } from '../sim/math.ts';
import { quality } from './assets.ts';
import { BREAK, WHEEL, type BarqueShape } from './barqueHull.ts';
import { Sailor, facing, kit, worn } from './crew.ts';

/** The watch on deck, posed once and frozen into one mesh per level of detail. */
type Job = 'stand' | 'helm' | 'haul' | 'rail';
interface Hand { x: number; z: number; /** where the body faces, radians to starboard of the bow */ yaw: number; job: Job }
export const hands = (sh: BarqueShape): Hand[] => {
  const rail = (x: number, sd: number): Hand => ({ x, z: sd * (sh.at(x, sh.rail(x)) - 0.55), yaw: sd * Math.PI / 2, job: 'rail' }), l: Hand[] = [
    { x: WHEEL.x - 0.95, z: 0.95, yaw: 0, job: 'helm' }, { x: WHEEL.x + 0.25, z: -0.95, yaw: 0, job: 'helm' }, { x: -28.6, z: 1.7, yaw: 0.2, job: 'stand' }, { x: -23.6, z: -2.5, yaw: -0.4, job: 'stand' }, { x: -23.2, z: -3.5, yaw: 1.3, job: 'stand' }, rail(-30, -1), rail(-24, 1), rail(-13.6, 1),
    { x: 27.4, z: 1, yaw: 0.6, job: 'stand' }, { x: 28.2, z: 1.9, yaw: -1.9, job: 'stand' }, { x: 31.2, z: -1.6, yaw: 0.1, job: 'stand' }, rail(35, 1), rail(29, -1), rail(14, -1), { x: 18.2, z: 0.9, yaw: 2.8, job: 'stand' }, { x: 7.9, z: -2.6, yaw: 1.2, job: 'stand' }, { x: 8.2, z: -3.8, yaw: -1.6, job: 'stand' }];
  // Two gangs tail on to a brace.
  for (let i = 0; i < 5; i++) l.push({ x: 1.6 - i * 1.05, z: 3.5 + 0.12 * (i % 2), yaw: Math.PI, job: 'haul' }); for (let i = 0; i < 4; i++) l.push({ x: 21.4 - i * 1.05, z: -3.7, yaw: Math.PI, job: 'haul' });
  return l;
};
const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const frozen = new Map<string, Promise<{ geo: THREE.BufferGeometry; less: THREE.BufferGeometry; maps: { albedo: THREE.Texture; normal: THREE.Texture; orm: THREE.Texture } }>>();
function freeze(sh: BarqueShape, lod: number) {
  const dress = worn('k3'), key = `${lod}${dress}`; let p = frozen.get(key); if (p) return p;
  p = kit(dress).then((k) => {
    const none = new THREE.MeshBasicMaterial(), pos: number[] = [], nor: number[] = [], uv: number[] = [], who: number[] = [], idx: number[] = [], rnd = mulberry(21), up = v(0, 1, 0);
    let rest = 0; hands(sh).forEach((h, n) => {
      const S = new Sailor(k, none, none), w = S.want, f = v(Math.cos(h.yaw), 0, Math.sin(h.yaw)), r = v(-Math.sin(h.yaw), 0, Math.cos(h.yaw)), y = sh.deck(h.x, h.z), at = (a: number, b: number, c: number) => v(h.x, y, h.z).addScaledVector(f, a).addScaledVector(up, b).addScaledVector(r, c), lean = h.job === 'haul' ? -0.42 : h.job === 'rail' ? 0.2 : h.job === 'helm' ? 0.08 : 0.02, dir = (a: number) => f.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, -Math.sin(a)), stand = (a: number) => f.clone().multiplyScalar(Math.sin(a)).addScaledVector(up, Math.cos(a)), j = (q: number) => (rnd() - 0.5) * q;
      w.hip.copy(at(h.job === 'haul' ? -0.28 : 0, S.leg * (h.job === 'haul' ? 0.9 : 0.985) + S.ankle, 0)); facing(w.qP, dir(lean * 0.6), stand(lean * 0.6)); facing(w.qC, dir(lean), stand(lean)); facing(w.qH, dir(h.job === 'rail' ? 0.1 : -0.05).addScaledVector(r, j(0.8)).normalize(), up);
      // Index 0 is the left hand side of the body.
      for (const i of [0, 1]) { const s = i ? 1 : -1, step = h.job === 'haul' ? (i ? 0.34 : -0.12) : j(0.16); w.foot[i].copy(at(step, S.ankle, s * (h.job === 'haul' ? 0.14 : 0.13))); w.knee[i].copy(f).addScaledVector(r, s * 0.15); w.toe[i].copy(f).addScaledVector(r, s * 0.18).normalize(); w.fixed[i] = true; }
      if (h.job === 'helm') { const a = 0.95; for (const i of [0, 1]) w.hand[i].copy(at(0.44, 1.12 + Math.cos(a) * WHEEL.r * 0.76, (i ? 1 : -1) * 0.62 - Math.sign(h.z) * 0.1)); }
      else if (h.job === 'haul') { w.hand[0].copy(at(0.42, 1.05, 0.02)); w.hand[1].copy(at(0.2, 1.0, 0.04)); }
      else if (h.job === 'rail') { const t = h.x > BREAK.poop && h.x < BREAK.fore ? 1.2 : 1.12; w.hand[0].copy(at(0.4, t, -0.3)); w.hand[1].copy(at(0.4, t, 0.28)); }
      else { w.fixed = [false, false]; const pose = n % 3; w.hand[0].set(pose === 1 ? 0.14 : 0.24, pose === 1 ? -0.22 : -0.5, pose === 1 ? 0.28 : 0.05); w.hand[1].set(pose === 1 ? -0.14 : -0.24, pose === 1 ? -0.24 : -0.5, pose === 1 ? 0.28 : pose === 2 ? 0.2 : 0.03); }
      S.solve(1); const g = S.freeze(lod, /^$/), b = pos.length / 3; for (const [a, q] of [[pos, g.pos], [nor, g.nor], [uv, g.uv]]) for (const e of q) a.push(e); for (let q = 1; q < g.pos.length; q += 3) who.push(n * 1.7, Math.max(0, g.pos[q] - y - 0.8) * (h.job === 'haul' ? 2.2 : 1), h.job === 'helm' || h.job === 'stand' && n < 5 ? 1 : 0); for (const q of g.idx) idx.push(b + q); if (h.job === 'helm') rest = idx.length; S.dispose();
    });
    const geo = new THREE.BufferGeometry(); for (const [n, a, c] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['aWho', who, 3]] as const) geo.setAttribute(n, new THREE.Float32BufferAttribute(a, c)); geo.setIndex(idx);
    // The same people without the two at the wheels, who come first.
    const less = new THREE.BufferGeometry(); less.attributes = geo.attributes; less.index = geo.index; less.setDrawRange(rest, idx.length - rest); return { geo, less, maps: k.maps };
  });
  frozen.set(key, p); return p;
}

let mat: THREE.MeshStandardMaterial | null = null, matFor = ''; const time = { value: 0 };
export class BarqueCrew {
  readonly root = new THREE.Group(); private readonly lods: THREE.Mesh[] = []; private readonly geos: [THREE.BufferGeometry, THREE.BufferGeometry][] = []; private dead = false; private relieved = false;
  constructor(sh: BarqueShape) {
    void Promise.all([freeze(sh, 1), freeze(sh, 2)]).then((l) => {
      if (this.dead) return; const k = l[0].maps;
      if (!mat || matFor !== worn('k3')) {
        matFor = worn('k3'); const m = mat = new THREE.MeshStandardMaterial({ map: k.albedo, normalMap: k.normal, roughness: 0.9, side: THREE.DoubleSide });
        m.onBeforeCompile = (s) => {
          s.uniforms.uT = time; s.vertexShader = 'attribute vec3 aWho; varying float vOff, vTan; uniform float uT;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvOff = aWho.z; vTan = fract(aWho.x * 0.37 + 0.4); { float a = uT * 1.2 + aWho.x; transformed.x += sin(a) * 0.022 * aWho.y; transformed.z += cos(a * 0.8) * 0.018 * aWho.y; }');
          // Working rig: whatever cloth the kit wears turns navy blue, skin and hair stay.
          s.fragmentShader = 'varying float vOff, vTan;\n' + s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
            { vec3 q = diffuseColor.rgb; float l = dot(q, vec3(0.3, 0.5, 0.2)), warm = smoothstep(1.35, 1.8, q.r / max(q.b, 0.004)) * smoothstep(0.02, 0.06, q.r); vec3 blue = mix(vec3(0.012, 0.024, 0.075), vec3(0.035, 0.065, 0.17), smoothstep(0.0, 0.5, l)) * (0.7 + 0.9 * l); diffuseColor.rgb = mix(mix(blue, blue * 0.45, vOff), q * mix(vec3(1.0), vec3(3.4, 2.9, 2.6), smoothstep(0.15, 0.6, vTan)), warm); }`);
        };
        m.customProgramCacheKey = () => 'barquecrew';
      }
      l.forEach((q, i) => { this.geos.push([q.geo, q.less]); const e = new THREE.Mesh(this.relieved ? q.less : q.geo, mat!); e.userData.shared = true; e.castShadow = quality.high && !i; e.receiveShadow = true; e.visible = i > 0; this.lods.push(e); this.root.add(e); });
    }).catch((e: unknown) => console.warn('Crew could not be loaded', e));
  }
  update(t: number, dist: number) { time.value = t; const near = dist < (quality.high ? 75 : 30); this.lods.forEach((m, i) => { m.visible = dist < 420 && near === !i; }); }
  /** Players have the wheels, or give them back. */
  relieve(on: boolean) { if (on === this.relieved) return; this.relieved = on; this.lods.forEach((m, i) => { m.geometry = this.geos[i][+on]; }); }
  dispose() { this.dead = true; }
}
