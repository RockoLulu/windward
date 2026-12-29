import * as THREE from 'three';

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
  if (!calm.on || !calm.renderer) return; const a = t as THREE.DataArrayTexture; if (!layers && t.image instanceof ImageBitmap && t.image.height > 1000) { await strips(calm.renderer, t, t.image); return; }
  // The smaller sizes are made once, after the last layer. three.js would throw the texture away if its own switch for that changed on the way.
  const gl = calm.renderer.getContext() as WebGL2RenderingContext, wait = () => {};
  for (let i = 0; i < Math.max(1, layers); i++) { await turn(); if (!calm.on || !calm.renderer) { t.needsUpdate = true; return; } if (layers) { a.addLayerUpdate(i); t.needsUpdate = true; if (i < layers - 1) gl.generateMipmap = wait; } try { calm.renderer.initTexture(t); } finally { delete (gl as Partial<WebGL2RenderingContext>).generateMipmap; } }
}

/** A large photo in strips: in one piece it holds the picture up for a tenth of a second. three.js makes room for it as always, but is kept from filling it. */
async function strips(r: THREE.WebGLRenderer, t: THREE.Texture, img: ImageBitmap) {
  const gl = r.getContext() as WebGL2RenderingContext, own = gl as Partial<WebGL2RenderingContext>, H = 256, wait = () => {}; await turn();
  gl.texSubImage2D = gl.generateMipmap = wait; try { r.initTexture(t); } finally { delete own.texSubImage2D; delete own.generateMipmap; }
  const tex = (r.properties.get(t) as { __webglTexture?: WebGLTexture }).__webglTexture; if (!tex) { t.needsUpdate = true; return; } const bind = () => r.state.bindTexture(gl.TEXTURE_2D, tex);
  for (let y = 0; y < img.height; y += H) { const s = await createImageBitmap(img, 0, y, img.width, Math.min(H, img.height - y), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); await turn(); bind(); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, gl.RGBA, gl.UNSIGNED_BYTE, s); s.close(); }
  await turn(); bind(); gl.generateMipmap(gl.TEXTURE_2D);
}

/** The large photos on something that is about to be drawn for the first time. */
export function* photos(r: THREE.WebGLRenderer, o: THREE.Object3D): Steps {
  const all = new Set<THREE.Texture>(); o.traverse((q) => { const m = (q as THREE.Mesh).material; for (const w of Array.isArray(m) ? m : m ? [m] : []) for (const t of Object.values(w)) if (t instanceof THREE.Texture && t.image instanceof ImageBitmap && !(r.properties.get(t) as { __webglTexture?: unknown }).__webglTexture) all.add(t); });
  for (const t of all) { let done = false; void upload(t).finally(() => { done = true; }); while (!done) yield true; }
}

/** Have the shaders of a scene translated without holding up the picture, for the target they will be drawn to; `whole` holds the lights. */
export function* compiled(r: THREE.WebGLRenderer, o: THREE.Object3D, cam: THREE.Camera, to: THREE.WebGLRenderTarget | null, whole?: THREE.Scene): Steps {
  const old = r.getRenderTarget(); r.setRenderTarget(to); const set = r.compile(o, cam, whole ?? null) as unknown as Set<THREE.Material>; r.setRenderTarget(old); const props = r.properties as unknown as { get(m: THREE.Material): { currentProgram?: { isReady(): boolean } } };
  yield true; for (const m of set) while (props.get(m).currentProgram?.isReady() === false) yield true;
}

/** Hand the shapes of all these to the graphics card, a megabyte or so for every picture. */
export function* touch(r: THREE.WebGLRenderer, all: THREE.Mesh[]): Steps {
  const plain = new THREE.MeshBasicMaterial({ colorWrite: false, depthTest: false, depthWrite: false }), room = new THREE.Scene(), one = new THREE.WebGLRenderTarget(1, 1), eye = new THREE.Camera(); room.matrixWorldAutoUpdate = false; let sum = 0;
  const forms = new Map(all.map((m) => { const I = m as unknown as THREE.InstancedMesh; return [`${I.isInstancedMesh}${!!I.instanceColor}`, I]; }));
  for (const I of forms.values()) { const g = I.isInstancedMesh ? new THREE.InstancedMesh(I.geometry, plain, 1) : new THREE.Mesh(I.geometry, plain); if (I.instanceColor) (g as unknown as THREE.InstancedMesh).instanceColor = I.instanceColor; room.children = [g]; yield* compiled(r, room, eye, one); }
  room.overrideMaterial = plain;
  for (const m of all) {
    const seen = m.visible, cull = m.frustumCulled, I = m as unknown as THREE.InstancedMesh, n = I.count, kids = m.children, old = r.getRenderTarget(), mask = m.layers.mask;
    m.visible = true; m.frustumCulled = false; m.children = []; m.layers.mask = 1; if (I.isInstancedMesh && !n) I.count = 1; room.children = [m]; r.setRenderTarget(one); r.render(room, eye); r.setRenderTarget(old); m.children = kids; m.visible = seen; m.frustumCulled = cull; m.layers.mask = mask; if (I.isInstancedMesh) I.count = n;
    for (const a of Object.values(m.geometry.attributes)) sum += (a as THREE.BufferAttribute).array?.byteLength ?? 0; if (sum > 1.2e6) { sum = 0; yield true; }
  }
  room.children = []; plain.dispose(); one.dispose();
}
