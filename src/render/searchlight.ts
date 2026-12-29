import { bendView } from './bend.ts';
import * as THREE from 'three';
import { clamp } from '../sim/math.ts';
import type { Env } from '../sim/weather.ts';

const RINGS = 5, SPOKES = 20, X = new THREE.Vector3(1, 0, 0);
/** Adds light without touching the alpha, which the mirror image of the water uses as a mask. */
export const ADD = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;

/** A narrow beam from the roof of a patrol boat down to the water: a bright patch where it lands, and hardly more than a hint of it in clean air. */
export class Searchlight {
  readonly root = new THREE.Group(); private readonly shaft: THREE.Mesh; private readonly patch: THREE.Mesh; private readonly at: Float32Array; private readonly dir = new THREE.Vector3();
  private readonly u = { uK: { value: 0 }, uL: { value: 1 }, uT: { value: 0 } };
  constructor() {
    // Seen from close by, or from inside, the shaft is nothing: it must not veil the picture of the boat it finds.
    this.shaft = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.06, 1, 32, 1, true).rotateZ(-Math.PI / 2).translate(0.5, 0, 0), new THREE.ShaderMaterial({ ...ADD, uniforms: this.u, vertexShader: 'varying float vX; varying vec3 vN, vE; void main(){ vX = position.x; vec4 q = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vE = -q.xyz; ' + bendView('q') + ' gl_Position = projectionMatrix * q; }',
      fragmentShader: 'uniform float uK, uL; varying float vX; varying vec3 vN, vE; void main(){ float f = abs(dot(normalize(vN), normalize(vE))); gl_FragColor = vec4(vec3(0.85, 0.93, 1.0) * uK * 0.075 * f * f * exp(-vX * uL / 28.0) * (1.0 - smoothstep(0.7, 1.0, vX)) * smoothstep(5.0, 26.0, length(vE)), 1.0); }' }));
    const n = 1 + RINGS * SPOKES, g = new THREE.BufferGeometry(), r = new Float32Array(n), ix: number[] = []; this.at = new Float32Array(n * 3); const id = (k: number, j: number) => (k ? 1 + (k - 1) * SPOKES + (j % SPOKES) : 0);
    for (let k = 1; k <= RINGS; k++) for (let j = 0; j < SPOKES; j++) { r[id(k, j)] = k / RINGS; if (k > 1) ix.push(id(k - 1, j), id(k, j), id(k, j + 1)); ix.push(id(k - 1, j), id(k, j + 1), id(k - 1, j + 1)); }
    g.setAttribute('position', new THREE.BufferAttribute(this.at, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aR', new THREE.BufferAttribute(r, 1)); g.setIndex(ix);
    this.patch = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...ADD, uniforms: this.u, vertexShader: 'attribute float aR; varying float vR; varying vec2 vP; void main(){ vR = aR; vP = position.xz; vec4 e = modelViewMatrix * vec4(position, 1.0); ' + bendView('e') + ' gl_Position = projectionMatrix * e; }',
      fragmentShader: 'uniform float uK, uT; varying float vR; varying vec2 vP; void main(){ float h = 1.0 - vR * vR, w = sin(vP.x * 2.3 + sin(vP.y * 1.7 + uT) * 1.4 + uT * 1.3) * sin(vP.y * 2.9 - sin(vP.x * 1.1 - uT * 0.8) * 1.6 + uT); gl_FragColor = vec4(vec3(0.74, 0.92, 0.9) * uK * 0.62 * h * h * (0.75 + 0.35 * w), 1.0); }' }));
    this.shaft.renderOrder = 24; this.patch.renderOrder = 22; this.shaft.frustumCulled = this.patch.frustumCulled = false; this.root.add(this.patch, this.shaft); this.root.visible = false;
  }
  /** From the lamp to a place on the water. */
  aim(from: THREE.Vector3, x: number, z: number, k: number, env: Env, t: number) {
    const a = env.map.shelterAt(x, z), y = env.waves.height(x, z, a, 1), d = this.dir.set(x - from.x, y - from.y, z - from.z), L = d.length(), R = 0.5 + L * 0.036, long = clamp(R * L / 14, R * 1.2, R * 2.6), h = Math.hypot(d.x, d.z) || 1, cx = d.x / h, cz = d.z / h; this.root.visible = true;
    this.u.uK.value = k * clamp(45 / L, 0.45, 1.15); this.u.uL.value = L; this.u.uT.value = t % 1000; this.shaft.position.copy(from); this.shaft.quaternion.setFromUnitVectors(X, d.normalize()); this.shaft.scale.set(L, R, R);
    for (let i = 0; i < 1 + RINGS * SPOKES; i++) { const q = i ? ((i - 1) % SPOKES) / SPOKES * Math.PI * 2 : 0, r = i ? (1 + Math.floor((i - 1) / SPOKES)) / RINGS : 0, u = Math.cos(q) * r * long, v = Math.sin(q) * r * R * 1.25, px = x + cx * u - cz * v, pz = z + cz * u + cx * v; this.at[i * 3] = px; this.at[i * 3 + 1] = env.waves.height(px, pz, a, 0.5) + 0.07; this.at[i * 3 + 2] = pz; }
    this.patch.geometry.attributes.position.needsUpdate = true;
  }
  dispose() { for (const m of [this.shaft, this.patch]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } }
}
