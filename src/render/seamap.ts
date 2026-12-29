import * as THREE from 'three';
import { TAU, bearingVec, clamp, mulberry } from '../sim/math.ts';
import { CHOP, WAVES } from '../sim/waves.ts';
import type { Env } from '../sim/weather.ts';

/** Short waves that cross the wind sea. Too small for a hull to feel, so only the picture has them. */
const CROSS = 8, N = WAVES + CROSS, G = 9.81;
interface Level { size: number; px: number; rt: THREE.WebGLRenderTarget[]; /** Middle of the map, and where that is on the water. */ at: THREE.Vector2; on: THREE.Vector2; t: number }

/**
 * Two maps of the sea around the player, a fine and a wide one: RG = slope, B = foam, A = steepness of the crests.
 * They are kept by rest position, the place a piece of water swings around, so foam stays on the water that
 * broke and the wave runs on without it. The waves are those of sim/waves.ts plus the short crossing ones.
 */
export class SeaMap {
  readonly near: Level; readonly wide: Level;
  private readonly u = {
    uW: { value: Array.from({ length: N }, () => new THREE.Vector4()) }, uB: { value: new Array<number>(N).fill(0) },
    uOld: { value: null as THREE.Texture | null }, uShift: { value: new THREE.Vector2() }, uPos: { value: new THREE.Vector4() }, uFocus: { value: new THREE.Vector2() },
    uSea: { value: new THREE.Vector4() }, uDt: { value: 0 }, uHeight: { value: 0.5 },
  };
  private readonly quad: THREE.Mesh; private readonly scene = new THREE.Scene(); private readonly cam = new THREE.Camera();
  private readonly cross: { x: number; z: number; k: number; w: number; p: number }[]; private seed = -1; private frame = 0;

  constructor(high: boolean, shared: Record<string, THREE.IUniform>) {
    const level = (size: number, px: number): Level => ({ size, px, at: new THREE.Vector2(1e9, 1e9), on: new THREE.Vector2(1e9, 1e9), t: 0, rt: [0, 1].map(() => new THREE.WebGLRenderTarget(px, px, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: high ? 8 : 4 })) });
    this.near = level(high ? 150 : 120, high ? 512 : 256); this.wide = level(high ? 900 : 560, high ? 512 : 256); this.cross = [];
    const m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { ...this.u, uPlace: shared.uSea, uNoise: shared.uNoise, uDepth: shared.uDepth, uMapK: shared.uMapK, uFoam: shared.uFoam, uDrift: shared.uDrift, uDrift2: shared.uDrift2 }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: /* glsl */ `
      precision highp float; varying vec2 vUv; uniform vec3 uPlace; uniform vec4 uW[${N}], uPos, uSea; uniform float uB[${N}], uDt, uHeight; uniform vec2 uMapK, uShift, uFocus, uDrift, uDrift2; uniform sampler2D uOld, uNoise, uDepth, uFoam;
      void main(){
        vec2 w = uPos.xy + (vUv - 0.5) * uPos.z, W = w * uPlace.z + uPlace.xy, p = w - uFocus, m = w * uMapK + 0.5, in2 = step(vec2(0.0), m) * step(m, vec2(1.0));
        vec2 dm = mix(vec2(-40.0, 1.0), texture2D(uDepth, m).rg, in2.x * in2.y); vec2 s = vec2(0.0); float fold = 0.0, crest = 0.0;
        for (int i = 0; i < ${N}; i++) { vec4 v = uW[i]; float a = dot(v.xy, p) + v.w, c = cos(a); s -= v.xy * v.z * sin(a); float f = v.z * length(v.xy) * c; fold += f; crest += f * uB[i]; }
        s *= dm.g; fold *= dm.g * ${CHOP.toFixed(2)}; crest *= dm.g * ${CHOP.toFixed(2)};
        // Water crowds together under the crests: they stand steeper than the troughs lie.
        s /= max(0.45, 1.0 - fold);
        float gust = 0.62 * (texture2D(uNoise, (W - uDrift) / 1100.0).r * 2.0 - 1.0) + 0.38 * (texture2D(uNoise, (W - uDrift2) / 370.0 + vec2(0.37, 0.11)).r * 2.0 - 1.0);
        float U = uSea.x * max(0.25, 1.0 + uSea.y * gust * 1.7);
        // Only the steepest crests break, more of them the harder it blows, and any wave that runs out of depth.
        float q = clamp(3.35 - 0.12 * U, 1.2, 4.0) - 1.3 * smoothstep(2.6, 0.9, -dm.r / max(uHeight, 0.12)) * smoothstep(0.0, 0.25, -dm.r);
        crest += ((texture2D(uFoam, W / 13.0).b - 0.5) * 1.1 + (texture2D(uFoam, W.yx / 9.0).r - 0.45) * 1.3) * uSea.z;
        float born = smoothstep(q, q + 0.9, crest / max(uSea.z, 1e-3)) * smoothstep(4.0, 6.5, U);
        vec2 o = vUv + uShift, on = step(vec2(0.0), o) * step(o, vec2(1.0)); float old = texture2D(uOld, o).b * on.x * on.y;
        // White water collapses in a second or two; the lace it leaves lingers.
        old *= exp(-uDt * (0.09 + 1.2 * old));
        gl_FragColor = vec4(s, max(old, born), fold);
      }` });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); this.quad.frustumCulled = false; this.scene.add(this.quad);
  }

  /** The crossing waves are fixed for a session, like the big ones. */
  private setup(env: Env) {
    const rnd = mulberry(env.cfg.seed + 31); this.seed = env.cfg.seed; this.cross.length = 0; this.near.on.set(1e9, 1e9); this.wide.on.set(1e9, 1e9);
    for (let i = 0; i < CROSS; i++) {
      const L = 7 * Math.pow(1.5 / 7, (i + 0.6 * rnd()) / (CROSS - 1)), [x, z] = bearingVec(env.cfg.windFrom + (env.sx < 0 ? 0 : Math.PI) + (i % 2 ? 1 : -1) * (0.6 + 0.65 * rnd())), k = TAU / L;
      this.cross.push({ x: x * k, z: z * k, k, w: Math.sqrt(G * k), p: rnd() * TAU });
    }
  }

  update(r: THREE.WebGLRenderer, env: Env, focus: THREE.Vector3) {
    if (this.seed !== env.cfg.seed) this.setup(env);
    this.level(r, env, focus, this.near);
    // The wide map holds long waves only, so every other frame will do.
    if (this.frame++ % 2 === 0) this.level(r, env, focus, this.wide); else this.lay(env, this.wide);
  }

  private lay(env: Env, l: Level) { l.at.set(env.sx * (l.on.x - env.ox), env.sx * (l.on.y - env.oz)); }
  private level(r: THREE.WebGLRenderer, env: Env, focus: THREE.Vector3, l: Level) {
    const tx = l.size / l.px, x = Math.round((env.sx * focus.x + env.ox) / tx) * tx, z = Math.round((env.sx * focus.z + env.oz) / tx) * tx;
    const fresh = Math.hypot(x - l.on.x, z - l.on.y) > l.size * 0.5 || Math.abs(env.t - l.t) > 3;
    // A map that starts empty first lives through the seconds before.
    if (fresh) { l.on.set(1e9, 1e9); for (let t = 9; t > 0.4; t -= 0.5) this.pass(r, env, focus, l, x, z, env.t - t, 0.5); }
    this.pass(r, env, focus, l, x, z, env.t, fresh ? 0.5 : Math.max(0, env.t - l.t));
  }

  private pass(r: THREE.WebGLRenderer, env: Env, focus: THREE.Vector3, l: Level, x: number, z: number, t: number, dt: number) {
    const u = this.u, wv = env.waves, tx = l.size / l.px, back = env.t - t, kp = G / (0.62 * env.now.wind + 1.6) ** 2; let sum = 0;
    // Waves finer than the texels carry are left out; the water shader counts them as roughness.
    const seen = (k: number) => { const q = clamp((k * tx - 1.1) / 1.4, 0, 1); return 1 - q * q * (3 - 2 * q); };
    for (let i = 0; i < N; i++) {
      const c = i < WAVES ? null : this.cross[i - WAVES], kx = c ? env.sx * c.x : wv.kx[i], kz = c ? env.sx * c.z : wv.kz[i], k = c ? c.k : wv.k[i], w = c ? c.w : wv.w[i];
      const a = c ? Math.min(0.03, 0.0042 * env.now.wind) / k : wv.amp[i], ph = (c ? c.p - w * env.t + c.x * env.ox + c.z * env.oz : wv.phase[i]) + kx * focus.x + kz * focus.z + w * back;
      u.uW.value[i].set(kx, kz, a * seen(k), ph % TAU);
      const b = (i < 2 ? 0.5 : 1) / (1 + (k / (13 * kp)) ** 2); u.uB.value[i] = b; sum += 0.5 * (k * a * CHOP * b * seen(k)) ** 2;
    }
    u.uSea.value.set(env.now.wind, env.now.gust, Math.sqrt(sum), 0); u.uHeight.value = wv.hs; u.uDt.value = dt;
    u.uPos.value.set(env.sx * (x - env.ox), env.sx * (z - env.oz), l.size, 0); u.uFocus.value.set(focus.x, focus.z); u.uShift.value.set((env.sx * (x - l.on.x)) / l.size, (env.sx * (z - l.on.y)) / l.size); u.uOld.value = l.rt[0].texture;
    const old = r.getRenderTarget(); r.setRenderTarget(l.rt[1]); r.render(this.scene, this.cam); r.setRenderTarget(old);
    l.rt.reverse(); l.on.set(x, z); this.lay(env, l); l.t = t;
  }
}
