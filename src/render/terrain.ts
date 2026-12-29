import * as THREE from 'three';
import { smooth, vnoise } from '../sim/math.ts';
import { broken } from '../sim/airstrips.ts';
import { AIRFIELDS, ISLANDS, LAND, REGION, SEAMARKS, TREASURES, terrainHeight, type Island } from '../sim/world.ts';
import { tube, V } from './boatParts.ts';
import { Buoys } from './buoys.ts';
import type { Env } from '../sim/weather.ts';
import { standing } from '../sim/standing.ts';
import { LOCAL } from '../sim/workboats.ts';
import { Town } from './schleswig.ts';
import { WorkboatModels } from './workboats.ts';
import { CrossingModels } from './crossings.ts';
import { Airfields } from './airfields.ts';
import { Props } from './props.ts';
import { GroundMaterials } from './ground.ts';
import { Land } from './land.ts';
import { Falls } from './falls.ts';
import type { Scene } from './realm.ts';
import { LOOKS } from './realms.ts';
import type { RealmId } from '../sim/realms.ts';
import type { Atmosphere } from './sky.ts';
import { calm, compiled, finish, type Steps } from './steps.ts';

const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);

/** Height grid with, per vertex, how much beach, turf and woodland floor covers the bare rock. */
function* islandMesh(i: Island, high: boolean): Generator<void | true, THREE.BufferGeometry, void> {
  const ext = i.r * i.asp * 1.32 + 25, step = Math.max(i.r < 90 ? 1.7 : 5, (ext * 2) / (high ? 250 : 105)), n = Math.ceil((ext * 2) / step);
  const pos: number[] = [], mix: number[] = [], idx: number[] = [], H = new Float32Array((n + 1) ** 2);
  const id = new Int32Array((n + 1) ** 2).fill(-1);
  for (let j = 0; j <= n; j++) { if (!(j & 7)) yield; for (let k = 0; k <= n; k++) {
    const x = i.x - ext + k * step, z = i.z - ext + j * step, h = terrainHeight(x, z);
    // Ledges and knolls the physics grid does not need, only above the waterline.
    H[j * (n + 1) + k] = h + (vnoise(x * 0.07, z * 0.07, i.seed + 31) * 1.1 + Math.abs(vnoise(x * 0.17, z * 0.17, i.seed + 32)) * 0.9 - 0.3) * smooth(0.6, 5, h) * (i.r < 90 ? 0.8 : 1.5) * broken(AIRFIELDS, x, z);
  } }
  const vert = (j: number, k: number) => {
    const q = j * (n + 1) + k;
    if (id[q] >= 0) return id[q];
    const x = i.x - ext + k * step, z = i.z - ext + j * step, h = H[q];
    const hx = (H[j * (n + 1) + Math.min(n, k + 1)] - H[j * (n + 1) + Math.max(0, k - 1)]) / (2 * step), hz = (H[Math.min(n, j + 1) * (n + 1) + k] - H[Math.max(0, j - 1) * (n + 1) + k]) / (2 * step);
    const slope = Math.hypot(hx, hz), nn = vnoise(x * 0.05, z * 0.05, i.seed + 9), n2 = vnoise(x * 0.3, z * 0.3, i.seed + 11);
    const beach = smooth(0.2, -0.35, slope - 0.13) * smooth(0.3, 0.5, vnoise(x * 0.012, z * 0.012, i.seed + 5) + 0.45) * smooth(3.4, 1.6, h);
    const green = smooth(1.3 + nn, 3.4 + nn * 2, h) * smooth(0.72, 0.34, slope + n2 * 0.12) * smooth(-0.42, 0.05, vnoise(x * 0.021, z * 0.021, i.seed + 14) + 0.12);
    const wood = i.trees ? smooth(-0.42, -0.1, vnoise(x * 0.012, z * 0.012, i.seed + 21)) * smooth(2.8, 6, h) * 0.95 : 0;
    id[q] = pos.length / 3; pos.push(x - i.x, h, z - i.z); mix.push(beach, green * (i.kind === 'skerry' ? 0.4 : 1), wood);
    return id[q];
  };
  for (let j = 0; j < n; j++) { if (!(j & 7)) yield; for (let k = 0; k < n; k++) {
    const a = j * (n + 1) + k, m = Math.max(H[a], H[a + 1], H[a + n + 1], H[a + n + 2]);
    if (m < -3.5) continue;
    const p = vert(j, k), q = vert(j, k + 1), r = vert(j + 1, k), s = vert(j + 1, k + 1);
    if ((j + k) % 2) idx.push(p, r, q, q, r, s); else idx.push(p, s, q, p, r, s);
  } }
  yield;  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aMix', new THREE.Float32BufferAttribute(mix, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Land, buildings, seamarks. */
export class World {
  readonly root = new THREE.Group(); readonly region = REGION.id; /** All there and drawn. */ ready = false; /** What is left to do, while a coast rises at sea. */ readonly job: Steps; private gone = false;
  private readonly props: Props; private airfields: Airfields | null = null; buoys: Buoys | null = null; private crossings: CrossingModels | null = null; private craft: WorkboatModels | null = null; private town: Town | null = null;
  readonly treasures = new Map<number, THREE.Group>(); private readonly ground: GroundMaterials; land: Land | null = null; private falls: Falls | null = null; scene: Scene | null = null; private readonly renderer: THREE.WebGLRenderer; private readonly atm: Atmosphere;

  /** With `sea`, the scene it will stand in and the camera and target that draw it, nothing is there yet and `job` waits to be worked off a little at a time. */
  constructor(high: boolean, renderer: THREE.WebGLRenderer, atm: Atmosphere, sea?: { scene: THREE.Scene; cam: THREE.Camera; to: THREE.WebGLRenderTarget | null }) {
    this.renderer = renderer; this.atm = atm; this.ground = new GroundMaterials(REGION.id, atm); this.props = new Props(atm); this.root.add(this.props.root);
    if (sea) { this.root.visible = false; this.job = this.rise(high, sea); } else { this.job = this.raise(high); finish(this.job); this.ready = true; this.land?.show(); standing.look = this.look; }
  }
  private *raise(high: boolean): Steps {
    const { renderer, atm } = this, land = this.ground.isles, P = this.props;
    if (LAND) { const L = new Land(LAND, atm); this.land = L; yield* L.raise(REGION.rough, REGION.id, high, renderer, this.ground); this.root.add(L.mesh); yield; if (REGION.id === 'norway') { this.falls = new Falls(LAND, atm); this.root.add(this.falls.root); } }
    for (const i of ISLANDS) if (!i.land) { const mesh = new THREE.Mesh(yield* islandMesh(i, high), land); mesh.position.set(i.x, 0, i.z); mesh.receiveShadow = high; this.root.add(mesh); }
    yield* P.raise(high, renderer, atm, land); this.airfields = new Airfields(AIRFIELDS, REGION.id, P.paint, high, P.tops); this.root.add(this.airfields.root); yield; this.buoys = new Buoys(SEAMARKS, high, atm); this.root.add(this.buoys.root); yield;
    if (REGION.id === 'schlei') { this.crossings = new CrossingModels(P.paint, high); this.root.add(this.crossings.root); yield; this.town = new Town(P.paint, atm, high, P.tops); this.root.add(this.town.root); yield; }

    const own = LOOKS[REGION.id as RealmId]?.scene; if (own) { this.scene = own({ atm, paint: P.paint, rock: land, high, tops: (g) => P.tops.add(g) }); this.root.add(this.scene.root); yield; }
    if (LOCAL[REGION.id]) { this.craft = new WorkboatModels(P.paint, high); this.root.add(this.craft.root); yield; }

    const barrel = new THREE.CylinderGeometry(0.42, 0.42, 1.1, 14).rotateZ(Math.PI / 2), bandM = std({ color: 0xf0b323, roughness: 0.6 }), pole = tube(V(0, 0, 0), V(0, 2.6, 0), 0.03);
    for (const t of TREASURES) {
      const g = new THREE.Group(), f = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55).translate(0.45, 2.3, 0), new THREE.MeshStandardMaterial({ color: 0xb5127e, side: THREE.DoubleSide, roughness: 0.9 }));
      g.add(new THREE.Mesh(barrel, bandM), new THREE.Mesh(pole, bandM), f); g.position.set(t.x, 0, t.z); g.scale.setScalar(1.5); this.root.add(g); this.treasures.set(t.id, g);
    }
  }
  /** The same out at sea: built, then handed to the graphics card and shown one thing after another. */
  private *rise(high: boolean, sea: { scene: THREE.Scene; cam: THREE.Camera; to: THREE.WebGLRenderTarget | null }): Steps {
    yield* this.raise(high); const F = this.props.flora; while (!F.done) { if (F.job) yield* F.job; else yield true; }
    while (calm.queue.length) yield true;
    const r = this.renderer, all: THREE.Mesh[] = [], kinds = new Map<string, THREE.Mesh[]>(); this.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) all.push(m); });
    for (const m of all) { const k = `${(m.material as THREE.Material).uuid}|${(m as unknown as THREE.InstancedMesh).isInstancedMesh}|${m.receiveShadow}`, l = kinds.get(k); if (l) l.push(m); else kinds.set(k, [m]); }
    // Shaders first, then the shapes, a megabyte or two for every picture.
    if (this.land) { const M = this.land.mirror; const to = new THREE.WebGLRenderTarget(1, 1); yield* compiled(r, M, sea.cam, to); to.dispose(); }
    for (const [m] of kinds.values()) yield* compiled(r, m, sea.cam, sea.to, sea.scene);
    const plain = new THREE.MeshBasicMaterial({ colorWrite: false, depthTest: false, depthWrite: false }), room = new THREE.Scene(), one = new THREE.WebGLRenderTarget(1, 1), eye = new THREE.Camera(); let sum = 0; room.overrideMaterial = plain; room.matrixWorldAutoUpdate = false;
    for (const m of all) {
      const seen = m.visible, cull = m.frustumCulled, I = m as unknown as THREE.InstancedMesh, n = I.count; m.visible = true; m.frustumCulled = false; if (I.isInstancedMesh && !n) I.count = 1; room.children = [m]; const old = r.getRenderTarget(), kids = m.children; m.children = []; r.setRenderTarget(one); r.render(room, eye); r.setRenderTarget(old); m.children = kids; m.visible = seen; m.frustumCulled = cull; if (I.isInstancedMesh) I.count = n;
      for (const a of Object.values(m.geometry.attributes)) sum += (a as THREE.BufferAttribute).array?.byteLength ?? 0; if (sum > 1.5e6) { sum = 0; yield true; }
    }
    room.children = []; plain.dispose(); one.dispose();
    // One of each kind is drawn once wherever it stands, for the driver does the last of its work with the first use.
    for (const m of all) m.layers.mask = 0; this.root.visible = true; this.ready = true; this.land?.show();
    for (const l of kinds.values()) { const m = l[0], c = m.frustumCulled; m.frustumCulled = false; for (const o of l) o.layers.mask = 1; yield true; m.frustumCulled = c; }
    standing.look = this.look;
  }

  private readonly look = (x: number, z: number) => this.props.look(x, z);
  dispose() { finish(this.free()); }
  /** The same a little at a time. */
  *free(): Steps {
    if (this.gone) return; this.gone = true; this.ready = false; if (standing.look === this.look) standing.look = null;
    this.root.removeFromParent(); this.buoys?.dispose(); const x = this.crossings, w = this.craft; this.town?.dispose(); this.scene?.dispose(); this.land?.dispose(); this.ground.dispose(); this.props.dispose(); const all: THREE.Mesh[] = [];
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) all.push(o as THREE.Mesh); });
    for (const m of all) { m.geometry.dispose(); for (const k of Array.isArray(m.material) ? m.material : [m.material]) k.dispose(); yield; }
    x?.dispose(); w?.dispose();
  }

  /** Before drawing: tiles and mountain shadows for this camera. */
  aim(cam: THREE.PerspectiveCamera) { if (!this.land || !this.ready) return; this.land.update(cam, this.renderer); this.atm.landSun += (Math.max(0.04, this.land.sunHere) - this.atm.landSun) * 0.03; }

  update(t: number, day: number, vis: number, cam: THREE.Vector3, wind: number, glow: number, env: Env) {
    if (!this.ready) return; this.craft?.update(env, t); this.falls?.update(t); this.props.update(t, day, vis, cam, wind, glow); this.airfields?.update(t, cam, env); this.crossings?.update(t, day, glow); this.town?.update(cam, t, env.meanFrom, wind); this.scene?.update(env, t, cam, day, glow);
  }
}
