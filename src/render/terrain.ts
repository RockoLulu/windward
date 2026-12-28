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

const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);

/** Height grid with, per vertex, how much beach, turf and woodland floor covers the bare rock. */
function islandMesh(i: Island, high: boolean): THREE.BufferGeometry {
  const ext = i.r * i.asp * 1.32 + 25, step = Math.max(i.r < 90 ? 1.7 : 5, (ext * 2) / (high ? 250 : 105)), n = Math.ceil((ext * 2) / step);
  const pos: number[] = [], mix: number[] = [], idx: number[] = [], H = new Float32Array((n + 1) ** 2);
  const id = new Int32Array((n + 1) ** 2).fill(-1);
  for (let j = 0; j <= n; j++) for (let k = 0; k <= n; k++) {
    const x = i.x - ext + k * step, z = i.z - ext + j * step, h = terrainHeight(x, z);
    // Ledges and knolls the physics grid does not need, only above the waterline.
    H[j * (n + 1) + k] = h + (vnoise(x * 0.07, z * 0.07, i.seed + 31) * 1.1 + Math.abs(vnoise(x * 0.17, z * 0.17, i.seed + 32)) * 0.9 - 0.3) * smooth(0.6, 5, h) * (i.r < 90 ? 0.8 : 1.5) * broken(AIRFIELDS, x, z);
  }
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
  for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
    const a = j * (n + 1) + k, m = Math.max(H[a], H[a + 1], H[a + n + 1], H[a + n + 2]);
    if (m < -3.5) continue;
    const p = vert(j, k), q = vert(j, k + 1), r = vert(j + 1, k), s = vert(j + 1, k + 1);
    if ((j + k) % 2) idx.push(p, r, q, q, r, s); else idx.push(p, s, q, p, r, s);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aMix', new THREE.Float32BufferAttribute(mix, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Land, buildings, seamarks. */
export class World {
  readonly root = new THREE.Group(); readonly region = REGION.id;
  private readonly props: Props; private readonly airfields: Airfields; readonly buoys: Buoys; private readonly crossings: CrossingModels | null = null; private readonly craft: WorkboatModels | null = null; private readonly town: Town | null = null;
  readonly treasures = new Map<number, THREE.Group>(); private readonly ground: GroundMaterials; readonly land: Land | null = null; private readonly falls: Falls | null = null; private readonly scene: Scene | null = null; private readonly renderer: THREE.WebGLRenderer; private readonly atm: Atmosphere;

  constructor(high: boolean, renderer: THREE.WebGLRenderer, atm: Atmosphere) {
    this.renderer = renderer; this.atm = atm; this.ground = new GroundMaterials(REGION.id, atm); const land = this.ground.isles;
    if (LAND) { this.land = new Land(LAND, REGION.rough, REGION.id, high, renderer, atm, this.ground); this.root.add(this.land.mesh); if (REGION.id === 'norway') { this.falls = new Falls(LAND, atm); this.root.add(this.falls.root); } }
    for (const i of ISLANDS) if (!i.land) { const mesh = new THREE.Mesh(islandMesh(i, high), land); mesh.position.set(i.x, 0, i.z); mesh.receiveShadow = high; this.root.add(mesh); }
    this.props = new Props(high, renderer, atm, land); this.root.add(this.props.root); this.airfields = new Airfields(AIRFIELDS, REGION.id, this.props.paint, high, this.props.tops); this.root.add(this.airfields.root); standing.look = this.look; this.buoys = new Buoys(SEAMARKS, high, atm); this.root.add(this.buoys.root);
    if (REGION.id === 'schlei') { this.crossings = new CrossingModels(this.props.paint, high); this.root.add(this.crossings.root); this.town = new Town(this.props.paint, atm, high, this.props.tops); this.root.add(this.town.root); }

    const own = LOOKS[REGION.id as RealmId]?.scene; if (own) { this.scene = own({ atm, paint: this.props.paint, rock: land, high, tops: (g) => this.props.tops.add(g) }); this.root.add(this.scene.root); }
    if (LOCAL[REGION.id]) { this.craft = new WorkboatModels(this.props.paint, high); this.root.add(this.craft.root); }

    const barrel = new THREE.CylinderGeometry(0.42, 0.42, 1.1, 14).rotateZ(Math.PI / 2), bandM = std({ color: 0xf0b323, roughness: 0.6 }), pole = tube(V(0, 0, 0), V(0, 2.6, 0), 0.03);
    for (const t of TREASURES) {
      const g = new THREE.Group(), f = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55).translate(0.45, 2.3, 0), new THREE.MeshStandardMaterial({ color: 0xb5127e, side: THREE.DoubleSide, roughness: 0.9 }));
      g.add(new THREE.Mesh(barrel, bandM), new THREE.Mesh(pole, bandM), f); g.position.set(t.x, 0, t.z); g.scale.setScalar(1.5); this.root.add(g); this.treasures.set(t.id, g);
    }
  }

  private readonly look = (x: number, z: number) => this.props.look(x, z);
  dispose() {
    if (standing.look === this.look) standing.look = null;
    this.root.removeFromParent(); this.buoys.dispose(); const x = this.crossings, w = this.craft; this.town?.dispose(); this.scene?.dispose(); this.land?.dispose(); this.ground.dispose();
    this.root.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.geometry.dispose(); for (const k of Array.isArray(m.material) ? m.material : [m.material]) k.dispose(); });
    x?.dispose(); w?.dispose();
  }

  /** Before drawing: tiles and mountain shadows for this camera. */
  aim(cam: THREE.PerspectiveCamera) { if (!this.land) return; this.land.update(cam, this.renderer); this.atm.landSun += (Math.max(0.04, this.land.sunHere) - this.atm.landSun) * 0.03; }

  update(t: number, day: number, vis: number, cam: THREE.Vector3, wind: number, glow: number, env: Env) {
    this.craft?.update(env, t); this.falls?.update(t); this.props.update(t, day, vis, cam, wind, glow); this.airfields.update(t, cam, env); this.crossings?.update(t, day, glow); this.town?.update(cam, t, env.meanFrom, wind); this.scene?.update(env, t, cam, day, glow);
  }
}
