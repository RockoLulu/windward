import * as THREE from 'three';
import { clamp, lerp, mulberry, smooth, vnoise } from '../sim/math.ts';
import { HARBOURS, ISLANDS, LIGHTHOUSES, TREASURES, terrainHeight, type Island } from '../sim/world.ts';
import { box, merge, tube, V } from './boatParts.ts';

const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);

function islandMesh(i: Island, high: boolean): THREE.BufferGeometry {
  const ext = i.r * i.asp * 1.32 + 25, step = Math.max(i.r < 90 ? 2.2 : 7, (ext * 2) / (high ? 190 : 120)), n = Math.ceil((ext * 2) / step);
  const pos: number[] = [], col: number[] = [], idx: number[] = [], H = new Float32Array((n + 1) ** 2);
  const id = new Int32Array((n + 1) ** 2).fill(-1);
  for (let j = 0; j <= n; j++) for (let k = 0; k <= n; k++) H[j * (n + 1) + k] = terrainHeight(i.x - ext + k * step, i.z - ext + j * step);
  const c = new THREE.Color(), rock = new THREE.Color(0x8d8880), wet = new THREE.Color(0x4c4a45), sand = new THREE.Color(0xcdbb90), grass = new THREE.Color(0x66803f), forest = new THREE.Color(0x3a5230), heath = new THREE.Color(0x8a7f55);
  const vert = (j: number, k: number) => {
    const q = j * (n + 1) + k;
    if (id[q] >= 0) return id[q];
    const x = i.x - ext + k * step, z = i.z - ext + j * step, h = H[q];
    const hx = (H[j * (n + 1) + Math.min(n, k + 1)] - H[j * (n + 1) + Math.max(0, k - 1)]) / (2 * step), hz = (H[Math.min(n, j + 1) * (n + 1) + k] - H[Math.max(0, j - 1) * (n + 1) + k]) / (2 * step);
    const slope = Math.hypot(hx, hz), nn = vnoise(x * 0.05, z * 0.05, i.seed + 9), n2 = vnoise(x * 0.3, z * 0.3, i.seed + 11);
    const beach = smooth(0.2, -0.35, slope - 0.13) * smooth(0.3, 0.5, vnoise(x * 0.012, z * 0.012, i.seed + 5) + 0.45);
    c.copy(wet).lerp(rock, smooth(-0.2, 0.9 + nn * 0.4, h));
    c.lerp(sand, beach * smooth(-1, 0.1, h) * smooth(3.2, 1.6, h));
    const green = smooth(1.6 + nn, 4 + nn * 2, h) * smooth(0.85, 0.5, slope + n2 * 0.12);
    c.lerp(nn > 0.35 ? heath : grass, green * (i.kind === 'skerry' ? 0.45 : 1));
    if (i.trees) c.lerp(forest, green * smooth(6, 14, h) * 0.75);
    c.multiplyScalar(0.9 + 0.16 * n2);
    id[q] = pos.length / 3; pos.push(x - i.x, h, z - i.z); col.push(c.r, c.g, c.b);
    return id[q];
  };
  for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
    const a = j * (n + 1) + k, m = Math.max(H[a], H[a + 1], H[a + n + 1], H[a + n + 2]);
    if (m < -3.5) continue;
    const p = vert(j, k), q = vert(j, k + 1), r = vert(j + 1, k), s = vert(j + 1, k + 1);
    if ((j + k) % 2) idx.push(p, r, q, q, r, s); else idx.push(p, s, q, p, r, s);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function treeGeo(kind: 'pine' | 'birch'): THREE.BufferGeometry {
  const paint = (g: THREE.BufferGeometry, c: number) => { const k = new THREE.Color(c), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const y = g.attributes.position.getY(i); a.set([k.r * (0.75 + y * 0.35), k.g * (0.75 + y * 0.35), k.b * (0.75 + y * 0.35)], i * 3); } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  const list: THREE.BufferGeometry[] = [];
  const prep = (g: THREE.BufferGeometry) => { const h = g.index ? g.toNonIndexed() : g; h.deleteAttribute('uv'); return h; };
  if (kind === 'pine') {
    list.push(paint(prep(new THREE.CylinderGeometry(0.02, 0.035, 0.3, 5).translate(0, 0.15, 0)), 0x5b4433));
    for (const [y, r, h] of [[0.42, 0.2, 0.42], [0.62, 0.155, 0.36], [0.82, 0.1, 0.34]]) list.push(paint(prep(new THREE.ConeGeometry(r, h, 7).translate(0, y, 0)), 0x2f4a2b));
  } else {
    list.push(paint(prep(new THREE.CylinderGeometry(0.018, 0.028, 0.5, 5).translate(0, 0.25, 0)), 0xcfcac0));
    list.push(paint(prep(new THREE.IcosahedronGeometry(0.24, 1).scale(1, 1.25, 1).translate(0, 0.66, 0)), 0x5f7f35));
  }
  const n = list.reduce((s, g) => s + g.attributes.position.count, 0), P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3);
  let o = 0; for (const g of list) { P.set(g.attributes.position.array, o); N.set(g.attributes.normal.array, o); C.set(g.attributes.color.array, o); o += g.attributes.position.array.length; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  return g;
}

/** Land, buildings, seamarks. */
export class World {
  readonly root = new THREE.Group();
  private readonly beams: { beam: THREE.Mesh; lamp: THREE.Mesh; ph: number }[] = [];
  private readonly windows = std({ color: 0x20242a, roughness: 0.3, emissive: 0xffb45a, emissiveIntensity: 0 });
  readonly treasures = new Map<number, THREE.Group>();

  constructor(high: boolean) {
    const land = std({ vertexColors: true, roughness: 0.95 });
    const tp: THREE.Matrix4[] = [], tb: THREE.Matrix4[] = [], rocks: THREE.Matrix4[] = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0);
    const houses: { x: number; z: number; r: number; k: number }[] = [];
    for (const i of ISLANDS) {
      const mesh = new THREE.Mesh(islandMesh(i, high), land); mesh.position.set(i.x, 0, i.z); mesh.receiveShadow = high; this.root.add(mesh);
      const rnd = mulberry(i.seed), n = Math.round(i.trees * (high ? 1 : 0.55) * i.r * i.asp * 1.5);
      for (let t = 0; t < n; t++) {
        const a = rnd() * 6.283, d = Math.sqrt(rnd()) * i.r * i.asp, x = i.x + Math.cos(a) * d, z = i.z + Math.sin(a) * d, h = terrainHeight(x, z);
        if (h < 3.2 || vnoise(x * 0.012, z * 0.012, i.seed + 21) < -0.32) continue;
        if (Math.abs(terrainHeight(x + 4, z) - h) + Math.abs(terrainHeight(x, z + 4) - h) > 5) continue;
        const pine = rnd() > 0.3, s = (pine ? 11 : 8.5) * (0.65 + rnd() * 0.75);
        m.compose(V(x, h - 0.3, z), q.setFromAxisAngle(up, rnd() * 6), V(s, s * (0.85 + rnd() * 0.35), s)); (pine ? tp : tb).push(m.clone());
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
    const leaf = std({ vertexColors: true, roughness: 1, flatShading: true });
    inst(treeGeo('pine'), leaf, tp); inst(treeGeo('birch'), leaf, tb);
    const rk = new THREE.IcosahedronGeometry(1, 1), rp = rk.attributes.position;
    for (let i = 0; i < rp.count; i++) { const f = 0.8 + 0.35 * vnoise(rp.getX(i) * 2.1 + 5, rp.getY(i) * 2.1 + rp.getZ(i) * 3.3, 4); rp.setXYZ(i, rp.getX(i) * f, rp.getY(i) * f, rp.getZ(i) * f); }
    inst(rk, std({ color: 0x86817a, roughness: 0.95, flatShading: true }), rocks);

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
    add(wood, std({ color: 0x8b7a63, roughness: 0.95 })); add(red, std({ color: 0x8e2f24, roughness: 0.9 })); add(roof, std({ color: 0x3b3a3c, roughness: 0.85 }));
    add(trim, std({ color: 0xf1efe8, roughness: 0.8 })); add(glass, this.windows); add(whiteG, std({ color: 0xeeebe0, roughness: 0.85 })); add(redB, std({ color: 0xb02a22, roughness: 0.7 }));

    const barrel = new THREE.CylinderGeometry(0.42, 0.42, 1.1, 14).rotateZ(Math.PI / 2), bandM = std({ color: 0xf0b323, roughness: 0.6 }), pole = tube(V(0, 0, 0), V(0, 2.6, 0), 0.03);
    for (const t of TREASURES) {
      const g = new THREE.Group(), f = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55).translate(0.45, 2.3, 0), new THREE.MeshStandardMaterial({ color: 0xb5127e, side: THREE.DoubleSide, roughness: 0.9 }));
      g.add(new THREE.Mesh(barrel, bandM), new THREE.Mesh(pole, bandM), f); g.position.set(t.x, 0, t.z); g.scale.setScalar(1.5); this.root.add(g); this.treasures.set(t.id, g);
    }
  }

  update(t: number, day: number, vis: number) {
    const n = clamp(1 - day * 1.6, 0, 1) + smooth(5000, 2500, vis) * 0.4;
    this.windows.emissiveIntensity = n * 1.6;
    for (const b of this.beams) { b.beam.rotation.y = t * 0.62 + b.ph; b.beam.visible = n > 0.05; (b.beam.material as THREE.ShaderMaterial).uniforms.uK.value = n; (b.lamp.material as THREE.MeshBasicMaterial).color.setRGB(lerp(0.5, 2.4, n), lerp(0.5, 2.2, n), lerp(0.45, 1.5, n)); }
  }
}
