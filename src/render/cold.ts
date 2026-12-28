import * as THREE from 'three';
import { ICE, driftOf } from '../sim/ice.ts';
import type { Env } from '../sim/weather.ts';
import { REGION } from '../sim/world.ts';
import { ColdLife } from './coldLife.ts';
import { ColdAir } from './coldAir.ts';
import { IceModels } from './ice.ts';
import type { Scene, Stage } from './realm.ts';

/** Ground of the two polar regions. Glacier: snow above, bare ice below, crevasses across the flow, rubble along the sides. */
export const COLD_HEAD = /* glsl */ `
  void glacier(float gl, float low, float y, float pa, float pb, float pc, float dd, float far, inout vec3 c, inout vec3 T, inout float rough) {
    vec3 s, T1; float r1; flat2(6.0, far, s, T1, r1); s = mix(s, vec3(0.86, 0.885, 0.92), 0.55) * (1.0 + 0.06 * pc);
    // The wind packs snow into low ridges, all one way.
    float st = texture(uPatch, vec2((vWp.x * 0.8 + vWp.z * 0.6) / 34.0, (vWp.z * 0.8 - vWp.x * 0.6) / 7.0)).r - 0.5; s *= 1.0 + 0.09 * st * (1.0 - far); T1 *= 0.45;
    vec3 b = mix(vec3(0.6, 0.71, 0.77), vec3(0.74, 0.8, 0.83), smoothstep(-0.3, 0.4, pc + 0.6 * pb)); b *= 0.8 + 0.4 * texture(uPatch, vWp.xz / 17.0).r; s = mix(s, b, low * smoothstep(-0.5, 0.2, pb + 0.8 * pc + 0.35)); r1 = mix(r1, 0.5, low);
    // Crevasses run across the flow, that is along lines of equal height, closer where it is steep.
    float q = y / 1.15 + 5.0 * texture(uPatch, vWp.zx / 480.0).r + 1.6 * texture(uPatch, vWp.xz / 90.0).r, w = fwidth(q), l = abs(fract(q) - 0.5), open = smoothstep(0.52, 0.66, texture(uPatch, vWp.xz / 300.0 + 0.4).r + 0.22 * low + 0.1 * pb), k = smoothstep(0.11 + 0.7 * w, 0.02, l) * open * smoothstep(1.4, 0.35, w);
    s = mix(s, vec3(0.12, 0.3, 0.42), 0.8 * k); s = mix(s, vec3(0.9, 0.92, 0.94), 0.35 * open * smoothstep(0.2, 0.13, l) * (1.0 - k)); c = mix(c, s, gl); T = mix(T, T1, gl); rough = mix(rough, max(0.55, r1), gl);
  }
  void snowOn(float k, float far, float pc, inout vec3 c, inout vec3 T, inout float rough) { if (k <= 0.0) return; vec3 s, T1; float r1; flat2(6.0, far, s, T1, r1); s = mix(s, vec3(0.86, 0.885, 0.92), 0.5) * (1.0 + 0.05 * pc); c = mix(c, s, k); T = mix(T, T1 * 0.4, k); rough = mix(rough, max(r1, 0.75), k); }`;

/** Everything that only the polar regions have. */
export class ColdScene implements Scene {
  readonly root = new THREE.Group(); private readonly ice: IceModels; private readonly air: ColdAir; private readonly life: ColdLife;
  constructor(s: Stage) { this.ice = new IceModels(s.atm, s.high, driftOf(REGION.id)!.fronts); this.air = new ColdAir(s.atm, s.high); this.life = new ColdLife(s.atm, s.high); this.root.add(this.ice.root, this.air.root, this.life.root); }
  close() { return { root: this.ice.close, nearest: this.ice.nearest }; }
  update(env: Env, t: number, cam: THREE.Vector3) { this.ice.update(env, t, cam); this.air.update(env, t, cam, ICE); this.life.update(t, cam, this.ice.aboard); }
  dispose() { this.ice.dispose(); this.life.dispose(); }
}
