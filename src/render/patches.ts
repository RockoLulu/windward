import * as THREE from 'three';
import { patches } from '../sim/cover.ts';

/** Large soft noise that the ground, the water and the ice share. */
let patchTex: THREE.DataTexture | null = null;
export function patchTexture() {
  if (patchTex) return patchTex; const n = patches(), d = new Uint8Array(n.size * n.size); for (let i = 0; i < d.length; i++) d[i] = Math.round((n.data[i] * 0.5 + 0.5) * 255);
  const t = patchTex = new THREE.DataTexture(d, n.size, n.size, THREE.RedFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}
