import { bendView } from './bend.ts';
import * as THREE from 'three';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { ADD } from './searchlight.ts';
import type { Atmosphere } from './sky.ts';

const LONG = 640, R0 = 0.45, SPREAD = 0.017;
/** The turning beam of a lighthouse. In clean air there is little in it to light up: it is lost after a few hundred metres, further in haze, rain or sand. */
export class Beam {
  readonly mesh: THREE.Mesh; private readonly u: { uK: { value: number }; uL: { value: number }; uFogDensity: { value: number }; uVeil: { value: number } };
  constructor(atm: Atmosphere) {
    this.u = { uK: { value: 0 }, uL: { value: 1 }, uFogDensity: atm.u.uFogDensity as { value: number }, uVeil: atm.u.uVeil };
    // Facing ratio against its greatest value across the beam: a chord through a round shaft, longer the more one looks along it. Drops of water and dust throw most of the light forwards.
    this.mesh = new THREE.Mesh(new THREE.CylinderGeometry(R0, R0 + SPREAD * LONG, LONG, 24, 1, true).translate(0, -LONG / 2, 0).rotateZ(Math.PI / 2), new THREE.ShaderMaterial({ ...ADD, uniforms: this.u,
      vertexShader: 'varying float vX; varying vec3 vN, vE, vA; void main(){ vX = position.x; vec4 q = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vA = (modelViewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz; vE = -q.xyz; ' + bendView('q') + ' gl_Position = projectionMatrix * q; }',
      fragmentShader: `uniform float uK, uL, uFogDensity, uVeil; varying float vX; varying vec3 vN, vE, vA; void main(){ float d = length(vE); vec3 e = vE / d; float c = dot(normalize(vA), e), s = sqrt(max(1e-4, 1.0 - c * c)), f = min(1.0, abs(dot(normalize(vN), e)) / s), x = vX / uL;
        float far = 1.0 - smoothstep(0.35, 1.0, x), on = max(0.0, c); gl_FragColor = vec4(vec3(1.0, 0.93, 0.72) * uK * f * f * ${(R0 * 0.5).toFixed(3)} / (${R0} + ${SPREAD} * vX) * exp(-2.0 * x) * far * far / max(0.3, s) * (0.4 + 1.0 * on * on + 1.8 * pow(on, 12.0)) * smoothstep(3.0, 30.0, d) * (1.0 - uVeil * smoothstep(1600.0, 3300.0, d)) * exp(-d * uFogDensity), 1.0); }` })); this.mesh.renderOrder = 21;
  }
  update(turn: number, k: number, vis: number) { const haze = smooth(12000, 1500, vis); this.mesh.rotation.y = turn; this.mesh.visible = k > 0.03; this.u.uK.value = k * lerp(0.75, 1.5, haze); this.u.uL.value = clamp(lerp(330, LONG, haze), 1, LONG); }
}
