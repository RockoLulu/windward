import * as THREE from 'three';
import { upload } from './steps.ts';

/** Set once at start-up, before anything loads. */
export const quality = { high: true, aniso: 4 };
export const asset = (p: string) => `${import.meta.env.BASE_URL}${p}`;

const cache = new Map<string, Promise<THREE.Texture>>();
/** Shared texture, scaled down on arrival when the device should not carry the full size. */
export function loadTexture(p: string, o: { srgb?: boolean; max?: number; repeat?: boolean } = {}): Promise<THREE.Texture> {
  const key = `${p}|${o.max ?? 0}`; let t = cache.get(key); if (t) return t;
  t = (async () => {
    const r = await fetch(asset(p)); if (!r.ok) throw new Error(`${p}: ${r.status}`);
    const img = await createImageBitmap(await r.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    let src = img;
    if (o.max && img.width > o.max) { src = await createImageBitmap(img, { resizeWidth: o.max, resizeHeight: Math.round((img.height * o.max) / img.width), resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); img.close(); }
    const x = new THREE.Texture(src); x.flipY = false; x.colorSpace = o.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (o.repeat) x.wrapS = x.wrapT = THREE.RepeatWrapping;
    x.anisotropy = quality.aniso; x.generateMipmaps = true; x.minFilter = THREE.LinearMipmapLinearFilter; x.needsUpdate = true; x.userData.shared = true;
    await upload(x); return x;
  })();
  cache.set(key, t); return t;
}

// Flat-coloured markers and lamps keep their brightness while the exposure follows the daylight.
const glowing = new Map<THREE.MeshBasicMaterial, THREE.Color>();
export function glowMaterial(o: THREE.MeshBasicMaterialParameters, k = 1): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial(o); glowing.set(m, m.color.clone().multiplyScalar(k)); m.addEventListener('dispose', () => glowing.delete(m)); return m;
}
export const setGlow = (k: number) => { for (const [m, c] of glowing) m.color.copy(c).multiplyScalar(k); };
