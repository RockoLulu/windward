import * as THREE from 'three';
import { smooth } from '../sim/math.ts';

/**
 * From high up the horizon is a curve. The world stays the flat one that is sailed and flown in: only on the way to the screen everything sinks with the
 * square of its distance from the eye, so that taps, shadows and reflections, which are reckoned before that, know nothing of it.
 * The number travels in the one place of a perspective matrix that is always zero and that every vertex shader can read. For boats it stays zero, and with it every sum.
 */
export const BEND_GLSL = /* glsl */ `
/** How far a point of the world sinks below the plane, metres. */
float sunk(vec3 w) { float k = projectionMatrix[2][3] < -0.5 ? projectionMatrix[3][3] : 0.0; vec2 d = w.xz - cameraPosition.xz; return k * dot(d, d); }`;
/** The same for a point `q` that is in the coordinates of the eye already. */
export const bendView = (q: string) => `if (projectionMatrix[3][3] > 0.0 && projectionMatrix[2][3] < -0.5) { vec3 zen = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz; float up = dot(${q}.xyz, zen); ${q}.xyz -= zen * (projectionMatrix[3][3] * (dot(${q}.xyz, ${q}.xyz) - up * up)); }`;

// All of three's own materials.
THREE.ShaderChunk.project_vertex = THREE.ShaderChunk.project_vertex.replace('gl_Position =', `${bendView('mvPosition')}\ngl_Position =`);
// Sprites lay out their corners by themselves.
THREE.ShaderLib.sprite.vertexShader = THREE.ShaderLib.sprite.vertexShader.replace('gl_Position =', `${bendView('mvPosition')}\ngl_Position =`);

/** Slope down to the horizon as seen from a height in metres: next to nothing at 200 m, twelve degrees at the ceiling. */
export const dip = (h: number) => 0.22 * smooth(80, 1500, h);
/** Metres sunk per square metre of distance, so that the horizon lies that deep: a line through the eye touches y = -k d² at d = √(h / k), under a slope of 2 √(h k). */
export const bendAt = (h: number) => (h > 80 ? dip(h) ** 2 / (4 * h) : 0);
export const setBend = (cam: THREE.PerspectiveCamera, k: number) => { cam.projectionMatrix.elements[15] = k; };
export const bendOf = (cam: THREE.Camera) => cam.projectionMatrix.elements[15];
