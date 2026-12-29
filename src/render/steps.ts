import type * as THREE from 'three';

/** Work that can stop and go on. It yields every few milliseconds, or whenever something is done; `true` when the rest should wait for the next picture. */
export type Steps = Generator<void | true, void, void>;
export const finish = (s: Steps) => { while (!s.next().done); };
/** Go on for so many milliseconds; true when done. */
export function work(s: Steps, ms: number): boolean { const end = performance.now() + ms; do { const r = s.next(); if (r.done) return true; if (r.value === true) break; } while (performance.now() < end); return false; }

/** While a coast rises at sea, whatever is loaded for it waits here for its turn: one piece per picture. At any other time nothing waits. */
export const calm = { on: false, renderer: null as THREE.WebGLRenderer | null, queue: [] as (() => void)[], /** Let one of them go on; false when nobody waits. */ serve() { const f = this.queue.shift(); f?.(); return !!f; }, end() { this.on = false; while (this.serve()); } };
export const turn = () => new Promise<void>((f) => { if (calm.on) calm.queue.push(f); else f(); });
/** Hand a texture to the graphics card in its own turn, an array layer by layer. */
export async function upload(t: THREE.Texture, layers = 0) {
  if (!calm.on || !calm.renderer) return; const a = t as THREE.DataArrayTexture, mips = t.generateMipmaps;
  for (let i = 0; i < Math.max(1, layers); i++) { await turn(); if (!calm.on || !calm.renderer) { t.generateMipmaps = mips; t.needsUpdate = true; return; } if (layers) { a.addLayerUpdate(i); t.needsUpdate = true; } calm.renderer.initTexture(t); }
}

/** Have the shaders of a scene translated without holding up the picture, for the target they will be drawn to; `whole` holds the lights. */
export function* compiled(r: THREE.WebGLRenderer, o: THREE.Object3D, cam: THREE.Camera, to: THREE.WebGLRenderTarget | null, whole?: THREE.Scene): Steps {
  const old = r.getRenderTarget(); r.setRenderTarget(to); const set = r.compile(o, cam, whole ?? null) as unknown as Set<THREE.Material>; r.setRenderTarget(old); const props = r.properties as unknown as { get(m: THREE.Material): { currentProgram?: { isReady(): boolean } } };
  yield true; for (const m of set) while (props.get(m).currentProgram?.isReady() === false) yield true;
}
