import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, mulberry, smooth, vnoise } from '../sim/math.ts';
import { HARBOURS, ISLANDS, LIGHTHOUSES, terrainHeight } from '../sim/world.ts';
import { box, merge, tube, V } from './boatParts.ts';
import { Flora, type Kind } from './flora.ts';
import { hazed, type Atmosphere } from './sky.ts';

const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);

/** Weathered boards or tiles drawn from world position, so merged buildings need no texture coordinates. */
function boards(m: THREE.MeshStandardMaterial, atm: Atmosphere, w: number, up: boolean, amt: number): THREE.MeshStandardMaterial {
  m.onBeforeCompile = (s) => {
    s.vertexShader = 'varying vec3 vWp, vWn;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz; vWn = mat3(modelMatrix) * objectNormal;');
    s.fragmentShader = `varying vec3 vWp, vWn; float hb(vec2 p){ return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.55); }
` + s.fragmentShader.replace('#include <map_fragment>', `{ vec3 G = normalize(vWn); vec2 h = normalize(vec2(-G.z, G.x) + 1e-5); float a = ${up ? 'dot(vWp.xz, h)' : 'vWp.y'} / ${w.toFixed(3)}, l = ${up ? 'vWp.y' : 'dot(vWp.xz, h)'}; float i = floor(a), f = fract(a), fw = fwidth(a); float seam = smoothstep(0.10 + fw, 0.02, min(f, 1.0 - f)) * smoothstep(0.7, 0.15, fw);
      float g = hb(vec2(i, floor(l * 0.21 + hb(vec2(i, 3.0)) * 9.0))), st = hb(floor(vec2(a * 9.0, l * 1.3 + i * 7.0))); diffuseColor.rgb *= 1.0 + ${amt.toFixed(2)} * ((g - 0.5) * 0.5 + (st - 0.5) * 0.18 * smoothstep(0.25, 0.05, fw)); diffuseColor.rgb *= 1.0 - 0.62 * seam; }`);
  };
  m.customProgramCacheKey = () => `boards${w}${up}${amt}`; return hazed(m, atm);
}

/** Everything that stands on the land of the current region: trees, boulders, houses, harbours, lighthouses. */
export class Props {
  readonly root = new THREE.Group();
  private readonly beams: { beam: THREE.Mesh; lamp: THREE.Mesh; ph: number }[] = [];
  private readonly windows = std({ color: 0x14181c, roughness: 0.06, emissive: 0xffb45a, emissiveIntensity: 0 });
  private readonly flora: Flora;

  /** `land` is the ground material, for boulders. */
  constructor(high: boolean, renderer: THREE.WebGLRenderer, atm: Atmosphere, land: THREE.Material) {
    const trees: ConstructorParameters<typeof Flora>[0] = [];
    const rocks: THREE.Matrix4[] = [], m = new THREE.Matrix4(), q = new THREE.Quaternion();
    const houses: { x: number; z: number; r: number; k: number }[] = [];
    for (const i of ISLANDS) {
      const rnd = mulberry(i.seed), n = Math.round(i.trees * (high ? 9 : 5) * i.r * i.asp * 1.5);
      for (let t = 0; t < n; t++) {
        const a = rnd() * 6.283, d = Math.sqrt(rnd()) * i.r * i.asp, x = i.x + Math.cos(a) * d, z = i.z + Math.sin(a) * d, h = terrainHeight(x, z);
        if (h < 3.2 || h > 26 + 22 * rnd() || vnoise(x * 0.012, z * 0.012, i.seed + 21) < -0.32) continue;
        if (Math.abs(terrainHeight(x + 4, z) - h) + Math.abs(terrainHeight(x, z + 4) - h) > 5) continue;
        const k = rnd(), low = h < 6, kind: Kind = k < (low ? 0.34 : 0.4) ? 'pine' : k < (low ? 0.42 : 0.72) ? 'spruce' : k < 0.88 ? 'birch' : 'juniper', s = (kind === 'pine' ? 12 : kind === 'spruce' ? 13.5 : kind === 'birch' ? 10 : 1.9) * (0.6 + rnd() * 0.7);
        trees.push({ kind, v: rnd() > 0.5 && kind !== 'juniper' ? 1 : 0, x, y: h - 0.35, z, s, w: 0.85 + rnd() * 0.35, r: rnd() * 6.28 });
      }
      for (let t = 0; t < (i.r < 90 ? 26 : 60); t++) {
        const a = rnd() * 6.283; let d = i.r * i.asp * 1.4;
        for (; d > 0; d -= 4) if (terrainHeight(i.x + Math.cos(a) * d, i.z + Math.sin(a) * d) > -0.7) break;
        const x = i.x + Math.cos(a) * d, z = i.z + Math.sin(a) * d, s = 0.7 + rnd() ** 2 * 3.4;
        m.compose(V(x, terrainHeight(x, z) + s * 0.05, z), q.setFromEuler(new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3)), V(s * 1.3, s * 0.7, s)); rocks.push(m.clone());
      }
      if (i.r > 200) for (let t = 0, placed = 0; t < 60 && placed < 5; t++) {
        const a = rnd() * 6.283, d = Math.sqrt(rnd()) * i.r * i.asp, x = i.x + Math.cos(a) * d, z = i.z + Math.sin(a) * d, h = terrainHeight(x, z);
        if (h > 2.4 && h < 12) { houses.push({ x, z, r: rnd() * 6, k: rnd() }); placed++; }
      }
    }
    const inst = (g: THREE.BufferGeometry, mt: THREE.Material, list: THREE.Matrix4[]) => { const I = new THREE.InstancedMesh(g, mt, list.length); list.forEach((k, n) => I.setMatrixAt(n, k)); I.computeBoundingSphere(); this.root.add(I); };
    if (import.meta.env.DEV) console.debug('trees', trees.length);
    this.flora = new Flora(trees, renderer, atm); this.root.add(this.flora.root);
    const rk = mergeVertices(new THREE.IcosahedronGeometry(1, high ? 9 : 4).deleteAttribute('normal').deleteAttribute('uv')), rp = rk.attributes.position;
    // Ice-worn boulder: a few flat facets, rounded edges, small chips.
    const cuts = Array.from({ length: 11 }, (_, i) => { const a = i * 2.4, y = 1 - (2 * (i + 0.5)) / 11, c = Math.sqrt(1 - y * y); return [Math.cos(a) * c, y, Math.sin(a) * c, 0.72 + 0.2 * Math.abs(Math.sin(i * 7.3))]; });
    for (let i = 0; i < rp.count; i++) { const x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i); let f = 1.05; for (const [a, b, c, d] of cuts) { const k = a * x + b * y + c * z; if (k > 0.05) { const t = d / k, e = clamp(0.5 + (f - t) / 0.16, 0, 1); f = f * (1 - e) + t * e - 0.04 * e * (1 - e); } } f *= 1 + 0.07 * vnoise(x * 2.3 + 5, y * 2.3 + z * 3.1, 4) + 0.03 * vnoise(x * 6 + z * 4, y * 7 - z * 3, 6); rp.setXYZ(i, x * f, y * f, z * f); }
    rk.computeVertexNormals(); rk.setAttribute('aMix', new THREE.BufferAttribute(new Float32Array(rp.count * 3), 3)); inst(rk, land, rocks);

    // Harbours: a jetty, sheds and more houses.
    const wood: THREE.BufferGeometry[] = [], red: THREE.BufferGeometry[] = [], roof: THREE.BufferGeometry[] = [], trim: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], whiteG: THREE.BufferGeometry[] = [], redB: THREE.BufferGeometry[] = [];
    for (const h of HARBOURS) {
      const ux = Math.sin(h.dir), uz = -Math.cos(h.dir), ry = Math.atan2(-uz, ux);
      for (let d = -6; d < 46; d += 2) wood.push(box(1.9, 0.14, 2.6, h.x + ux * d, 1.05, h.z + uz * d, ry));
      for (let d = -2; d < 46; d += 6) for (const s of [-1.2, 1.2]) wood.push(tube(V(h.x + ux * d - uz * s, -7, h.z + uz * d + ux * s), V(h.x + ux * d - uz * s, 1.7, h.z + uz * d + ux * s), 0.14, 0.14, 6));
      for (let d = -14; d < 14; d += 2) wood.push(box(2.6, 0.14, 1.9, h.x + ux * 40 - uz * d, 1.05, h.z + uz * 40 + ux * d, ry));
      for (let k = -3; k <= 3; k++) for (const back of [22, 44]) { const x = h.x - ux * back - uz * k * 19 , z = h.z - uz * back + ux * k * 19; if (terrainHeight(x, z) > 1 && (k + back) % 2 === 0 || back === 22 && terrainHeight(x, z) > 0.8) houses.push({ x, z, r: ry + (k % 2) * 0.12, k: ((k + 3) * 0.37 + back) % 1 }); }
    }
    for (const h of houses) {
      const y = terrainHeight(h.x, h.z), w = 8 + h.k * 4, d = 6, t = 3.4;
      const put = (g: THREE.BufferGeometry) => g.rotateY(h.r).translate(h.x, y, h.z);
      (h.k > 0.78 ? whiteG : red).push(put(box(w, t + 1.4, d, 0, t / 2 - 0.7, 0)));
      const sh = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, 2.6)]);
      const gable = new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-w / 2, t, 0); (h.k > 0.78 ? whiteG : red).push(put(gable));
      for (const s of [-1, 1]) roof.push(put(new THREE.BoxGeometry(w + 0.8, 0.16, 4.35).rotateX(s * 0.714).translate(0, t + 1.3, s * 1.62)));
      for (const s of [-1, 1]) for (const k of [-0.28, 0.02, 0.3]) { trim.push(put(box(1.3, 1.45, 0.08, k * w, 1.75, (s * d) / 2))); glass.push(put(box(1.0, 1.15, 0.12, k * w, 1.75, (s * d) / 2))); }
      trim.push(put(box(0.7, 1.5, 0.7, w * 0.25, t + 2.6, 0.4)));
    }
    for (const l of LIGHTHOUSES) {
      const y = terrainHeight(l.x, l.z), T = 17;
      whiteG.push(tube(V(l.x, y - 2, l.z), V(l.x, y + T, l.z), 2.3, 1.45, 18));
      redB.push(tube(V(l.x, y + 5, l.z), V(l.x, y + 9, l.z), 2.12, 1.92, 18), tube(V(l.x, y + T + 2.4, l.z), V(l.x, y + T + 3.9, l.z), 1.5, 0.1, 18), tube(V(l.x, y + T, l.z), V(l.x, y + T + 0.3, l.z), 2.1, 2.1, 18));
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 2.1, 12), new THREE.MeshBasicMaterial({ color: 0xfff2c8 })); lamp.position.set(l.x, y + T + 1.35, l.z);
      const bg = new THREE.ConeGeometry(30, 520, 20, 1, true).translate(0, -260, 0).rotateZ(Math.PI / 2);
      const beam = new THREE.Mesh(bg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uK: { value: 0 } }, vertexShader: 'varying float vX; void main(){ vX = length(position) / 520.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying float vX; uniform float uK; void main(){ gl_FragColor = vec4(vec3(1.0, 0.93, 0.72) * uK * 0.16 * pow(1.0 - vX, 2.2), 1.0); }' }));
      beam.position.copy(lamp.position); beam.renderOrder = 21; this.root.add(lamp, beam); this.beams.push({ beam, lamp, ph: l.x });
    }
    const add = (l: THREE.BufferGeometry[], mt: THREE.Material) => { if (l.length) this.root.add(new THREE.Mesh(merge(l), mt)); };
    add(wood, boards(std({ color: 0x7d7264, roughness: 0.95 }), atm, 0.16, false, 1)); add(red, boards(std({ color: 0x7c2a1e, roughness: 0.92 }), atm, 0.17, true, 0.8)); add(roof, boards(std({ color: 0x4a3a34, roughness: 0.85 }), atm, 0.24, false, 0.9));
    add(trim, hazed(std({ color: 0xe4e1d8, roughness: 0.7 }), atm)); add(glass, hazed(this.windows, atm)); add(whiteG, hazed(std({ color: 0xdedacd, roughness: 0.85 }), atm)); add(redB, hazed(std({ color: 0x9c241d, roughness: 0.6 }), atm));
  }

  update(t: number, day: number, vis: number, cam: THREE.Vector3, wind: number, glow: number) {
    this.flora.update(t, cam, wind);
    const n = clamp(1 - day * 1.6, 0, 1) + smooth(5000, 2500, vis) * 0.4;
    this.windows.emissiveIntensity = n * 0.75 * glow;
    for (const b of this.beams) { b.beam.rotation.y = t * 0.62 + b.ph; b.beam.visible = n > 0.05; (b.beam.material as THREE.ShaderMaterial).uniforms.uK.value = n * glow; (b.lamp.material as THREE.MeshBasicMaterial).color.setRGB(lerp(0.5, 2.4, n), lerp(0.5, 2.2, n), lerp(0.45, 1.5, n)).multiplyScalar(glow); }
  }
}
