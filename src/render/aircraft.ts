import { bendView } from './bend.ts';
import * as THREE from 'three';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { V } from './boatParts.ts';
import { Kit, patch, type Fin, type P3 } from './motorKit.ts';

/** What seaplane and glider have in common: bodies lofted through stations, surfaces on hinges, glass, the disc of a turning propeller, lamps. */

/** Cross-section: bottom, top, half width, squareness. */
export interface Sect { b: number; t: number; w: number; p: number }
/** A body through stations of [x, bottom, top, half width, squareness], from aft to forward: smooth, but straight ahead of `stiff`. */
export function fuselage(STA: readonly (readonly [number, number, number, number, number])[], stiff: number) {
  const sgn = Math.sign;
  const sect = (x: number): Sect => {
    let i = 1; while (i < STA.length - 1 && x > STA[i][0]) i++; const a = STA[i - 1], b = STA[i], q = clamp((x - a[0]) / (b[0] - a[0]), 0, 1), c = STA[Math.max(0, i - 2)], d = STA[Math.min(STA.length - 1, i + 1)];
    const at = (k: number) => { if (x > stiff) return lerp(a[k], b[k], q); const h = b[0] - a[0], m0 = ((b[k] - c[k]) / Math.max(1e-6, b[0] - c[0])) * h, m1 = ((d[k] - a[k]) / Math.max(1e-6, d[0] - a[0])) * h, q2 = q * q, q3 = q2 * q; return a[k] * (2 * q3 - 3 * q2 + 1) + m0 * (q3 - 2 * q2 + q) + b[k] * (3 * q2 - 2 * q3) + m1 * (q3 - q2); };
    return { b: at(1), t: at(2), w: at(3), p: at(4) };
  };
  const angle = (s: Sect, y: number) => { const c = (s.b + s.t) / 2, h = (s.t - s.b) / 2, u = clamp((c - y) / h, -1, 1); return Math.acos(sgn(u) * Math.abs(u) ** (s.p / 2)); };
  const ring = (s: Sect, a: number): [y: number, z: number] => { const c = Math.cos(a); return [(s.b + s.t) / 2 - ((s.t - s.b) / 2) * sgn(c) * Math.abs(c) ** (2 / s.p), s.w * Math.abs(Math.sin(a)) ** (2 / s.p)]; };
  return {
    sect, ring, angle,
    /** Half width of the body at a height. */
    wide: (x: number, y: number) => { const s = sect(x); return ring(s, angle(s, y))[1]; },
    /** Height of its upper side (or lower, `s` = -1) at a distance from the middle. */
    over: (x: number, z: number, s = 1) => { const q = sect(x); return (q.b + q.t) / 2 + s * ((q.t - q.b) / 2) * (1 - Math.min(1, Math.abs(z) / q.w) ** q.p) ** (1 / q.p); },
    /** Part of the skin between two heights, on one side; `out` lifts it off, for glass, seams and stripes. `polished` takes the normals from the surface itself, so that neighbours meet without a seam in the reflection. */
    side(k: Kit, f: Fin, g: number, x0: number, x1: number, lo: (x: number) => number, up: (x: number) => number, nx: number, ny: number, out = 0, crease = 0.6, polished = false) {
      const at = (x: number, a: number): P3 => { const [y, z] = ring(sect(x), a), q = Math.sin(a) ** 0.5; return [x, y - out * Math.cos(a), g * (z + out * q)]; }, xa = (u: number, v: number): [number, number] => { const x = lerp(x0, x1, u), s = sect(x); return [x, lerp(angle(s, lo(x)), angle(s, up(x)), g > 0 ? 1 - v : v)]; };
      const q = patch((u, v) => at(...xa(u, v)), nx, ny, polished ? 0 : crease); if (polished) polish(q, nx, ny, (u, v) => { const [x, a] = xa(u, v), c = clamp(a, 0.02, Math.PI - 0.02), X = Math.min(x, STA[STA.length - 1][0] - 0.004), e = 0.003, l = at(X - e, c), r = at(X + e, c), d = at(x, c - 0.01), t = at(x, c + 0.01), n = cross(sub(r, l), sub(t, d)); if (a !== c && Math.abs(a - c) > 0.015) n[2] = 0; return n[2] * g < 0 || (n[2] === 0 && n[1] * -Math.cos(a) < 0) ? [-n[0], -n[1], -n[2]] : n; }); k.put(q, f);
    },
  };
}
export const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Gives a patch (made without creases) normals of its own. */
export function polish(g: THREE.BufferGeometry, nu: number, nv: number, f: (u: number, v: number) => P3) {
  const n = g.attributes.normal; for (let i = 0, k = 0; i <= nu; i++) for (let j = 0; j <= nv; j++, k++) { const p = f(i / nu, j / nv), l = Math.hypot(...p); if (l > 1e-12) n.setXYZ(k, p[0] / l, p[1] / l, p[2] / l); }
  // The triangles have to face the same way, or the light takes them for the back.
  const I = g.index!, P = g.attributes.position; let turn = 0; for (let i = 0; i < I.count; i += 3) { const [a, b, c] = [0, 1, 2].map((j): P3 => { const q = I.getX(i + j); return [P.getX(q), P.getY(q), P.getZ(q)]; }), m = cross(sub(b, a), sub(c, a)), q = I.getX(i); turn += m[0] * n.getX(q) + m[1] * n.getY(q) + m[2] * n.getZ(q); }
  if (turn < 0) for (let i = 0; i < I.count; i += 3) { const q = I.getX(i); I.setX(i, I.getX(i + 1)); I.setX(i + 1, q); } return g;
}

/** A moving surface, built where it stands and moved so that the hinge is the origin; `at` puts it back. */
export interface Moving { g: THREE.BufferGeometry; at: THREE.Vector3; axis: THREE.Vector3 }
export const made = (f: (k: Kit) => void, a: P3, b: P3): Moving => { const k = new Kit(); f(k); const g = k.build(); g.translate(-a[0], -a[1], -a[2]); return { g, at: V(...a), axis: V(...b).sub(V(...a)).normalize() }; };

let pane: THREE.MeshStandardMaterial | null = null;
/** Clear glass: a faint grey, and the sky where it mirrors. */
export function clearGlass() {
  if (pane) return pane; const m = pane = new THREE.MeshStandardMaterial({ color: 0x1a2226, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false });
  // Seen from inside, close to the eye, the mirror image would only be a veil.
  m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `{ vec3 sp = (reflectedLight.directSpecular + reflectedLight.indirectSpecular) * smoothstep(0.8, 3.5, length(vViewPosition)); float a = clamp(opacity + max(sp.r, max(sp.g, sp.b)), opacity, 1.0); gl_FragColor = vec4((totalDiffuse * opacity + sp) / a, a); }`); };
  m.customProgramCacheKey = () => 'clearpane'; return m;
}
/** What the eye sees of a turning propeller: a faint disc, denser where the blades are broad, with their yellow tips drawn out into a ring and a shimmer that drifts round. */
export const discMaterial = (blades: number, dense = 1) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uOn: { value: 0 }, uTurn: { value: 0 }, uSun: { value: new THREE.Color() }, uGlow: { value: 1 } }, vertexShader: 'varying vec2 vP; void main(){ vP = uv * 2.0 - 1.0; vec4 e = modelViewMatrix * vec4(position, 1.0); ' + bendView('e') + ' gl_Position = projectionMatrix * e; }',
  fragmentShader: `varying vec2 vP; uniform float uOn, uTurn, uGlow; uniform vec3 uSun; void main(){ float r = length(vP); if (r > 1.0 || r < 0.08) discard; float a = atan(vP.y, vP.x), w = 0.5 + 0.5 * cos(a * ${blades}.0 - uTurn); w = 0.55 + 0.45 * w * w; float solid = smoothstep(0.08, 0.3, r) * mix(0.21, 0.07, smoothstep(0.25, 0.95, r)), tip = smoothstep(0.905, 0.92, r) * smoothstep(1.0, 0.985, r);
    vec3 c = mix(vec3(0.16), vec3(0.75, 0.5, 0.05), tip) * uSun; float al = (solid * 0.8 + 0.025 * tip) * ${dense.toFixed(2)} * w * uOn; gl_FragColor = vec4(c, al);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }` });
/** A lamp one sees from far off: a soft point that keeps its size on the screen. */
export const starMaterial = (c: number) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uC: { value: new THREE.Color(c) }, uK: { value: 0 } }, vertexShader: 'uniform float uK; varying vec2 vP; void main(){ vP = position.xy; vec4 p = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); float d = -p.z; p.xy += position.xy * (0.07 + 0.0075 * d) * (0.6 + 0.4 * uK); p.z += min(0.3, d * 0.3); ' + bendView('p') + ' gl_Position = projectionMatrix * p; }',
  fragmentShader: 'uniform vec3 uC; uniform float uK; varying vec2 vP; void main(){ float r = length(vP); if (r > 1.0) discard; float a = exp(-r * r * 9.0) + 0.6 * exp(-r * r * 70.0); gl_FragColor = vec4((uC + 0.5 * exp(-r * r * 70.0)) * a * uK * (1.0 - r), 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });

/** How far into the beam of a lamp that shines forward the eye stands. */
export function facing(root: THREE.Object3D, lamp: THREE.Object3D, eye: THREE.Vector3) { _f.set(1, -0.08, 0).applyQuaternion(root.quaternion); _d.copy(lamp.position).applyQuaternion(root.quaternion).add(root.position).sub(eye).negate().normalize(); return smooth(0.35, 0.97, _f.dot(_d)); }
const _f = new THREE.Vector3(), _d = new THREE.Vector3();
