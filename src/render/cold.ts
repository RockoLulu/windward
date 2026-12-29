import * as THREE from 'three';
import { ICE, driftOf } from '../sim/ice.ts';
import type { Env } from '../sim/weather.ts';
import { REGION } from '../sim/world.ts';
import { ColdLife } from './coldLife.ts';
import { ColdAir } from './coldAir.ts';
import { IceModels } from './ice.ts';
import type { Scene, Stage } from './realm.ts';
import type { Steps } from './steps.ts';

/** Ground of the two polar regions. Glacier: snow above, bare ice below, crevasses across the flow, rubble along the sides. */
export const COLD_HEAD = /* glsl */ `
  void glacier(float gl, float low, float y, float pa, float pb, float pc, float sl, float far, inout vec3 c, inout vec3 T, inout float rough) {
    vec3 s, T1; float r1; flat2(6.0, far, s, T1, r1); s = mix(s, mix(vec3(0.7, 0.755, 0.82), vec3(0.84, 0.86, 0.885), smoothstep(-0.35, 0.35, pb + 0.7 * pc)), 0.6) * (1.0 + 0.06 * pc);
    // The wind packs snow into low ridges, all one way.
    float st = texture(uPatch, vec2((vWp.x * 0.8 + vWp.z * 0.6) / 34.0, (vWp.z * 0.8 - vWp.x * 0.6) / 7.0)).r - 0.5; s *= 1.0 + 0.09 * st * (1.0 - far); T1 *= 0.45;
    vec3 b = mix(vec3(0.6, 0.71, 0.77), vec3(0.74, 0.8, 0.83), smoothstep(-0.3, 0.4, pc + 0.6 * pb)); b *= 0.8 + 0.4 * texture(uPatch, vWp.xz / 17.0).r; s = mix(s, b, low * smoothstep(-0.5, 0.2, pb + 0.8 * pc + 0.35)); r1 = mix(r1, 0.5, low);
    // Crevasses run across the flow, that is along lines of equal height, closer where it is steep.
    float q = y / 1.15 + 5.0 * texture(uPatch, vWp.zx / 480.0).r + 1.6 * texture(uPatch, vWp.xz / 90.0).r, w = fwidth(q), l = abs(fract(q) - 0.5), open = smoothstep(0.52, 0.66, texture(uPatch, vWp.xz / 300.0 + 0.4).r + 0.22 * low + 0.1 * pb), k = smoothstep(0.11 + 0.7 * w, 0.02, l) * open * smoothstep(1.4, 0.35, w);
    s = mix(s, vec3(0.12, 0.3, 0.42), 0.8 * k); s = mix(s, vec3(0.9, 0.92, 0.94), 0.35 * open * smoothstep(0.2, 0.13, l) * (1.0 - k));
    // Where the ice runs steeply it breaks up: towers and holes, blue inside.
    float fall = smoothstep(0.17, 0.42, sl), b1 = texture(uPatch, vWp.xz / 37.0).r, b2 = texture(uPatch, vec2((vWp.x + vWp.z) / 63.0, y / 19.0)).r, b3 = texture(uPatch, vWp.zx / 11.0 + 0.3).r; if (fall > 0.0) { s *= 1.0 - 0.35 * fall * smoothstep(0.62, 0.34, 0.6 * b2 + 0.4 * b1); s = mix(s, vec3(0.22, 0.42, 0.55), fall * min(0.85, smoothstep(0.05, 0.0, abs(b2 - 0.47)) + 0.7 * smoothstep(0.04, 0.0, abs(b1 - 0.5)))); s *= 1.0 + 0.3 * fall * (b3 - 0.5); }
    // From afar only the great ones show, and the ice between them looks torn.
    float q2 = q * 0.21, w2 = fwidth(q2), k2 = smoothstep(0.13 + 0.7 * w2, 0.02, abs(fract(q2 + 0.6 * pc) - 0.5)) * smoothstep(1.2, 0.3, w2) * smoothstep(0.2, 0.7, w) * open; s = mix(s, vec3(0.2, 0.38, 0.5), 0.6 * k2); c = mix(c, s, gl); T = mix(T, T1, gl); rough = mix(rough, max(0.55, r1), gl);
  }
  void snowOn(float k, float far, float pc, inout vec3 c, inout vec3 T, inout float rough) { if (k <= 0.0) return; vec3 s, T1; float r1; flat2(6.0, far, s, T1, r1); s = mix(s, vec3(0.81, 0.84, 0.88), 0.5) * (1.0 + 0.07 * pc); c = mix(c, s, k); T = mix(T, T1 * 0.4, k); rough = mix(rough, max(r1, 0.75), k); }`;

/** Everything that only the polar regions have. */
export class ColdScene implements Scene {
  readonly root = new THREE.Group(); private ice!: IceModels; private air!: ColdAir; private life!: ColdLife; private readonly s: Stage;
  constructor(s: Stage) { this.s = s; }
  *raise(): Steps { const { s } = this; this.ice = new IceModels(s.high); yield* this.ice.raise(s.atm, driftOf(REGION.id)!.fronts); yield; this.air = new ColdAir(s.atm, s.high); yield; this.life = new ColdLife(s.high); yield* this.life.raise(s.atm, s.high); this.root.add(this.ice.root, this.air.root, this.life.root); }
  close() { return { root: this.ice.close, nearest: this.ice.nearest }; }
  update(env: Env, t: number, cam: THREE.Vector3) { this.ice.update(env, t, cam); this.air.update(env, t, cam, ICE); this.life.update(t, cam, this.ice.aboard); }
  dispose() { this.ice?.dispose(); this.life?.dispose(); }
}
