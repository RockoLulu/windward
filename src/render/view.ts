import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import { FLIES, WHEELS, type Upgrades } from '../sim/boats.ts';
import type { Env } from '../sim/weather.ts';
import { DEG, clamp, lerp, smooth, wrap } from '../sim/math.ts';
import { REGION, REGION_IDS, terrainHeight } from '../sim/world.ts';
import type { Course } from '../sim/race.ts';
import type { Guide } from '../sim/route.ts';
import { BoatModel, type BoatView } from './boatModel.ts';
import { sailorEye, trench } from './crew.ts';
import { CupModel } from './cup.ts';
import { MothModel } from './moth.ts';
import { JetskiModel } from './jetski.ts';
import { dusk } from './motorKit.ts';
import type { Smuggling } from '../game/smuggling.ts';
import { Contraband } from './smugglers.ts';
import { RibModel } from './rib.ts';
import { SeaplaneModel } from './seaplane.ts';
import { Cumuli } from './cumulus.ts';
import { throwShade } from './landShade.ts';
import { Kettle } from './kettle.ts';
import { columns, isDry } from '../sim/devils.ts';
import { AirCam } from './aircam.ts';
import { GliderModel } from './glider.ts';
import { RacerModel } from './racer.ts';
import type { Aircraft } from '../sim/wings.ts';
import { YachtModel } from './yacht.ts';
import { BarqueModel, lanterns } from './barque.ts';
import { DragonModel } from './dragon.ts';
import { Docks } from './docks.ts';
import { Pylons } from './pylons.ts';
import type { Trial } from '../game/trial.ts';
import type { Dock } from '../game/dock.ts';
import { ghosts } from './foilers.ts';
import type { Livery } from './boatParts.ts';
import type { Mate } from '../game/company.ts';
import { clearance, deckOf } from '../game/deck.ts';
import { CourseProps, Rain, Spray } from './fx.ts';
import { Ocean } from './ocean.ts';
import { Atmosphere } from './sky.ts';
import { calm, compiled, finish, photos, work, type Steps } from './steps.ts';
import { World } from './terrain.ts';
import { Planet } from './planet.ts';
import { REACH } from './globeMap.ts';
import { GLOBE } from '../sim/earth.ts';
import { bendAt, dip, setBend } from './bend.ts';
import { Post } from './post.ts';
import { quality as q, setGlow } from './assets.ts';
import { AFLOAT } from '../sim/workboats.ts';
import type { Traffic } from '../sim/traffic.ts';
import type { Watersports } from '../sim/watersports.ts';
import { Fleet } from './ships.ts';
import { Beach } from './watersports.ts';
import { Wake } from './wake.ts';
import { setWash } from './wash.ts';
import { Wildlife } from './wildlife.ts';

export type CamMode = 'chase' | 'helm' | 'bird' | 'deck';
export const CAMS: CamMode[] = ['chase', 'helm', 'bird'];
/** With people on deck: over the player's shoulder, and through their own eyes in place of the view from the helm. */
export const ON_DECK: CamMode[] = ['deck', 'helm', 'chase', 'bird'];

/** Seen through the eyes of whoever steers. */
const EYES = new Set<string>(['yacht80', 'jetski']);

export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(55, 1, 0.25, 24000);
  readonly atm: Atmosphere; world: World; readonly wake: Wake; readonly ocean: Ocean; readonly rain: Rain; readonly cumuli: Cumuli; readonly kettle: Kettle; readonly spray: Spray; readonly wildlife: Wildlife;
  readonly models = new Map<string, BoatView>();
  course: CourseProps | null = null; fleet: Fleet | null = null; beach: Beach | null = null; private readonly docks = new Docks(); private readonly pylons = new Pylons(); private trial: Trial | null = null; private dock: Dock | null = null;
  mode: CamMode = 'chase';
  /** User orbit on top of the camera mode. */
  /** Where the player looks, radians off the usual view; the picture follows the finger. `held`: a finger is down. */
  yaw = 0; tilt = 0; zoom = 1; held = false; /** Closest zoom from above: just clear of the masthead. */ private low = 0.4;
  /** Showroom orbit for menus. */
  showroom = false;
  /** Screen edges covered by panels, px. */
  inset = { left: 0, bottom: 0 };
  /** The player as one of the people on deck, and whether they may look away for as long as they like. */
  self: { id: string; x: number; y: number; z: number; roams: boolean } | null = null;
  /** Seconds since the user last dragged the view. */
  idle = 99;
  readonly high: boolean;
  private ratio: number; private readonly maxRatio: number;
  private readonly eye = new THREE.Vector3(); private readonly look = new THREE.Vector3(); private readonly focus = new THREE.Vector3();
  private readonly head = new THREE.Vector3(); private readonly ride = new THREE.Vector3(); private over = 0;
  private readonly glimmer = new THREE.Color();
  private readonly last = new THREE.Vector2(); private height = 0; private readonly was = new THREE.Vector2(); private side = 1;
  private azimuth = 0; private snap = true; private slow = 0; private before = 0; private stuck = 0; private frames = 0; private shake = 0;
  private readonly air = new AirCam(); private readonly upward = new THREE.Vector3(); private readonly light = new THREE.Vector3(); /** Inside an aircraft: she is drawn by herself on top of the world, so that the far land keeps its depth. */ private inside = false;
  private lastDraw = 0; private readonly post: Post | null;

  constructor(canvas: HTMLCanvasElement, quality: 'auto' | 'low' | 'high') {
    const touch = matchMedia('(pointer: coarse)').matches;
    this.high = quality === 'high' || (quality === 'auto' && !touch);
    q.high = this.high; q.aniso = this.high ? 8 : 4;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.high, stencil: true, powerPreference: 'high-performance' });
    this.camera.layers.enable(1);
    this.maxRatio = Math.min(devicePixelRatio, this.high ? 2 : 1.6); this.ratio = Math.min(this.maxRatio, this.high ? 1.75 : 1.4);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.atm = new Atmosphere(this.renderer, this.scene, this.high ? 2048 : 1024, this.high);
    this.world = new World(this.high, this.renderer, this.atm); this.wake = new Wake(this.high ? 512 : 384); this.ocean = new Ocean(this.renderer, this.atm, this.wake, this.high);
    this.cumuli = new Cumuli(this.atm, this.high); this.kettle = new Kettle(this.atm); this.rain = new Rain(this.atm, this.high ? 5000 : 2200); this.spray = new Spray(this.atm, this.high ? 2200 : 700); this.wildlife = new Wildlife(this.atm, this.high);
    this.scene.add(this.world.root, this.ocean.mesh, this.cumuli.mesh, this.kettle.root, this.rain.mesh, this.spray.mesh, this.wildlife.root, this.docks.root, this.pylons.root);
    this.post = this.high ? new Post() : null;
    this.resize(); addEventListener('resize', () => this.resize());
  }
  /** The earth has the canvas: nothing else is drawn meanwhile. */
  veiled = false; /** Counts how often the canvas was wiped. */ sized = 0; private ball: Planet | null = null;
  /** The earth from outside, made when it is first asked for. */
  get planet() { return (this.ball ??= new Planet(this.renderer, this.high, REGION_IDS.map((id) => ({ at: GLOBE[id], size: GLOBE[id].size * DEG * REACH })))); }
  resize() {
    const w = innerWidth, h = innerHeight; this.sized++;
    // Four million pixels, multisampled, is plenty on any screen.
    this.renderer.setPixelRatio(Math.min(this.veiled ? Math.min(devicePixelRatio, 2.5) : this.ratio, Math.sqrt(4e6 / (w * h)))); this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.fov = w > h ? 52 : 68;
    if (this.inset.left || this.inset.bottom) this.camera.setViewOffset(w, h, -this.inset.left / 2, this.inset.bottom / 2, w, h); else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }
  /** Out at sea: metres the coast has gone down behind the horizon, and how much of it the haze has taken. */
  readonly offing = { sunk: 0, veil: 0 }; private rise: Steps | null = null; private leaving: Steps | null = null;
  /** The coast is there and drawn. */
  get built() { return !this.rise; }
  /** Everything afloat gets other coordinates, and nobody shall see it. */
  shift(dx: number, dz: number) { this.camera.position.x += dx; this.camera.position.z += dz; this.last.x += dx; this.last.y += dz; this.was.x += dx; this.was.y += dz; this.ride.x += dx; this.ride.z += dz; this.wake.shift(dx, dz); this.spray.shift(dx, dz); this.wildlife.shift(dx, dz); }
  /** In the haze between two coasts: the one astern is cleared away and the next one built, a little with every picture. */
  passOver(env: Env) {
    this.settle(); calm.on = true; calm.renderer = this.renderer; const old = this.world.free(), next = this.world = new World(this.high, this.renderer, this.atm, { scene: this.scene, cam: this.camera, to: this.post?.rt ?? null }), sea = this.ocean; this.leaving = old; this.scene.add(next.root); sea.blank();
    this.rise = (function* (): Steps { yield* old; yield* sea.chart(env.map); yield* next.job; })();
  }
  /** Whatever was being built is given up. */
  private settle() { if (this.leaving) finish(this.leaving); this.rise = this.leaving = null; calm.end(); }
  setEnv(env: Env) {
    this.settle(); this.spill(); this.offing.sunk = this.offing.veil = 0; this.wildlife.offshore(false, false);
    if (this.world.region !== env.map.region || !this.world.ready) { this.world.dispose(); this.world = new World(this.high, this.renderer, this.atm); this.scene.add(this.world.root); }
    this.atm.setNoise(env); this.ocean.setMap(env.map); this.wake.clear(); this.wildlife.reset(); this.snap = true; }
  setCourse(c: Course | null) { this.course?.dispose(); this.course = c ? new CourseProps(c) : null; if (this.course) this.scene.add(this.course.root); }
  setTraffic(t: Traffic | null, w: Watersports | null) {
    for (const o of [this.fleet, this.beach]) { o?.root.removeFromParent(); this.bin(o); } this.fleet = t && new Fleet(t, this.atm, this.high); this.beach = w && new Beach(w, this.atm, this.high); setWash(t && t.wash);
    if (this.fleet) this.scene.add(this.fleet.root); if (this.beach) this.scene.add(this.beach.root);
  }
  /** Bathers and the like, for a fleet that is out already. */
  setBeach(w: Watersports) { this.beach?.dispose(); this.beach = new Beach(w, this.atm, this.high); this.scene.add(this.beach.root); }
  /** A boat that is new here is drawn once her shaders are ready. */
  *ready(id: string): Steps { const o = this.models.get(id)?.root; if (!o) return; this.scene.remove(o); yield true; yield* compiled(this.renderer, o, this.camera, this.post?.rt ?? null, this.scene); yield* photos(this.renderer, o); if (this.models.get(id)?.root === o) this.scene.add(o); }
  /** The mission of the session; its things are made when one begins. */
  setDeals(d: Smuggling | null) { this.goods?.dispose(); this.goods = null; this.deals = d; }
  private deals: Smuggling | null = null; private goods: Contraband | null = null;
  setTrial(t: Trial | null) { this.trial = t; }
  setDock(d: Dock | null) { this.dock = d; this.docks.clear(); this.docks.root.visible = !!d; }
  addBoat(b: BoatSim, up: Upgrades, l: Livery) { this.removeBoat(b.id); const m = b.spec.id === 'yacht80' ? new YachtModel(b, l) : b.spec.id === 'jetski' ? new JetskiModel(b, l) : b.spec.id === 'seaplane' ? new SeaplaneModel(b, l) : b.spec.id === 'racer' ? new RacerModel(b, l) : WHEELS(b.spec.id) ? new GliderModel(b, l) : b.spec.engine ? new RibModel(b, l) : b.spec.id === 'barque' ? new BarqueModel(b, l) : b.spec.id === 'ac75' ? new CupModel(b, l) : b.spec.id === 'moth' ? new MothModel(b, up, l) : b.spec.id === 'dragon' ? new DragonModel(b, up, l) : new BoatModel(b, up, l); this.models.set(b.id, m); this.scene.add(m.root); return m; }
  removeBoat(id: string) { const m = this.models.get(id); if (!m) return; if (this.old) m.root.removeFromParent(); this.bin(m); this.models.delete(id); }
  /** What the last region leaves behind while the next one comes: three.js forgets a shader with the last thing that wears it, and to translate it again takes a tenth of a second. */
  private old: { dispose(): void }[] | null = null;
  private bin(o: { dispose(): void } | null) { if (this.old) { if (o) this.old.push(o); } else o?.dispose(); }
  hoard() { this.old ??= []; }
  spill() { const l = this.old; this.old = null; if (!this.rise) calm.end(); l?.forEach((o) => o.dispose()); }
  clearBoats() { for (const id of [...this.models.keys()]) this.removeBoat(id); this.snap = true; }
  /** People to be seen on a boat, or null for her own crew. */
  cast(b: BoatSim, l: Mate[] | null, me: Mate | null = null, y = 0) { if (l && me) { const s = this.self ??= { id: me.id, x: 0, y: 0, z: 0, roams: false }; s.id = me.id; s.x = me.x; s.y = y; s.z = me.z; s.roams = me.at?.job !== 'helm'; } else if (!l && this.self) this.self = null; this.models.get(b.id)?.play?.(b, l); }
  cut() { this.snap = true; }
  jolt(k: number) { this.shake = Math.min(1, this.shake + k); }

  private atsea(env: Env) {
    const { sunk, veil } = this.offing, W = this.world.root, n = env.next; this.atm.u.uVeil.value = veil; W.position.y = -sunk; if (!this.rise) W.visible = veil < 0.999; if (this.beach) this.beach.root.position.y = -sunk;
    this.ocean.coast = Math.max(0, 1 - sunk / 40) * (1 - veil); if (n || this.tinted) this.ocean.tint(env.map.region, n?.region ?? null, n?.k ?? 0); this.tinted = !!n;
  }
  private tinted = false;
  /** Draw a frame. `alpha` extrapolates poses between physics steps. */
  draw(env: Env, boats: Iterable<BoatSim>, player: BoatSim, dt: number, t: number, target: { x: number; z: number } | null, showLine: boolean, way: Guide | null = null, best = false) {
    if (this.veiled) return; const L = player.spec.hull.loa, W = this.world;
    // A ship and the road behind her need a wider window on the water.
    this.wake.size = L > 40 ? 340 : 180;
    // First of all, because a new size wipes the canvas.
    if (!this.rise) { this.adapt(); if (calm.on) calm.serve(); } else if (!calm.serve() && work(this.rise, 5)) { this.rise = this.leaving = null; if (!this.old) calm.end(); }
    this.atsea(env);
    this.moveCamera(env, player, dt, t);
    this.wildlife.update(env, player, t, dt, this.camera.position, { spray: this.spray, wake: this.wake, showroom: this.showroom, day: this.atm.day, race: !!this.course, boats });
    this.focus.set(player.x, 0, player.z);
    const plane = FLIES(player.spec.id) ? (player.engine as Aircraft) : null, high = plane ? Math.max(0, this.camera.position.y - 6) * plane.aloft : 0; this.atm.u.uSoar.value = WHEELS(player.spec.id) ? 1 - smooth(0.65, 0.85, env.now.cloud) : 0; this.atm.aloft(high, player.x - this.was.x, player.z - this.was.y); this.was.set(player.x, player.z);
    this.atm.update(env, dt, this.scene, this.light.set(player.x, plane ? Math.max(0, player.y - player.cg0y) * (WHEELS(player.spec.id) ? 1 : plane.aloft) : 0, player.z), L > 40 || player.spec.id === 'yacht80' ? L * 0.95 : clamp(L * 2.2, 14, 46));
    { let g = WHEELS(player.spec.id) ? player : null; if (!g) for (const b of boats) if (WHEELS(b.spec.id) && Math.hypot(b.x - player.x, b.z - player.z) < 600) g = b; throwShade(g, this.atm.u.uSunDir.value); }
    setGlow(this.atm.glow); dusk(this.atm.day, this.atm.glow); lanterns(this.atm.day, this.atm.glow, innerHeight * this.renderer.getPixelRatio());
    for (const b of boats) {
      const m = this.models.get(b.id); if (!m) continue;
      const d = Math.hypot(b.x - this.camera.position.x, b.z - this.camera.position.z);
      m.lit?.(this.atm.u.uSunCol.value, this.atm.u.uSkyLight.value, this.atm.glow, this.camera.position); m.update(b, t, dt, d, env.now.rain, b === player || d < 60 + b.spec.hull.loa);
      if (d < 200 + b.spec.hull.loa * 2) { this.wake.track(b, dt); if (b.spec.flight || FLIES(b.spec.id)) this.wake.shade(b, this.atm.u.uSunDir.value, this.atm.day); if (d < 90 + b.spec.hull.loa) this.spray.boat(b, dt); }
    }
    for (const [i, w] of AFLOAT.entries()) this.wake.stern(`w${i}`, w.x, w.z, w.heading, w.spec.hull.loa, w.spec.hull.beam, w.sog, dt);
    if (this.fleet) { this.fleet.update(env, t, dt, this.camera.position, this.atm.day, this.atm.glow, this.spray); setWash(this.fleet.traffic.wash); }
    this.pylons.update(this.trial, (x, z) => env.waves.height(x, z, 1));
    if (this.dock) this.docks.update(this.dock, boats, player, env, t, this.camera.position);
    if (this.deals?.run && !this.goods) { this.goods = new Contraband(this.deals, this.atm, this.high); this.scene.add(this.goods.root); } this.goods?.update(env, boats, player, t, dt, this.camera.position, this.atm.day, this.atm.glow, this.spray, this.wake);
    this.beach?.update(env, t, dt, this.camera.position, this.spray, this.wake);
    ghosts(player.waterY, t, this.glimmer.copy(this.atm.u.uSunCol.value).multiplyScalar(0.318 * Math.max(0, this.atm.u.uSunDir.value.y)).add(this.atm.u.uSkyLight.value));
    this.spray.update(dt, player.wind.x, player.wind.z, innerHeight * this.ratio * 0.9);
    this.wake.render(this.renderer, dt, player.x, player.z);
    this.ocean.update(this.renderer, env, this.focus); this.rain.update(env); this.cumuli.update(env, this.camera.position, env.now.cloud, WHEELS(player.spec.id) ? 1 : smooth(0.12, 0.45, this.atm.u.uEyeKm.value)); this.kettle.update(WHEELS(player.spec.id), REGION.id, isDry(REGION.id) ? (WHEELS(player.spec.id) ? columns(env, this.camera.position.x, this.camera.position.z, 2000) : []) : this.cumuli.young, this.camera.position, env.t, env.airX, env.airZ, terrainHeight);
    if (W.root.visible || this.rise) W.aim(this.camera); W.update(t, this.atm.day, env.now.vis, this.camera.position, env.now.wind, this.atm.glow, env); W.buoys?.update(env, t, this.camera.position, this.atm.day, this.atm.glow, !!this.course);
    for (const g of this.world.treasures.values()) if (g.visible && Math.hypot(g.position.x - player.x, g.position.z - player.z) < 1200) { g.position.y = env.waves.height(g.position.x, g.position.z, env.map.shelterAt(g.position.x, g.position.z), 1.2) + 0.1; g.rotation.set(Math.sin(t * 1.3 + g.position.x) * 0.12, t * 0.05, Math.sin(t * 1.1) * 0.12); }
    if (this.course && target) this.course.update(env, t, target, showLine, Math.hypot(target.x - this.camera.position.x, target.z - this.camera.position.z));
    this.course?.way.update(env, t, best ? null : way, player, this.camera.position); this.course?.best.update(env, best ? way : null, player, this.camera.position); if (this.course && way) this.course.arrow.visible = false;
    const near = new Set<THREE.Object3D>(); for (const b of boats) { const m = this.models.get(b.id); if (m && !(FLIES(b.spec.id) && (b.engine as Aircraft).agl > 40) && Math.hypot(b.x - this.camera.position.x, b.z - this.camera.position.z) < (this.high ? 260 : b === player ? 90 : 0)) near.add(m.root); }
    if (this.high && W.buoys && W.buoys.nearest < 160) near.add(W.buoys.root);
    const floes = this.world.scene?.close?.(); if (floes && this.high && floes.nearest < 110) near.add(floes.root);
    if (this.fleet && this.fleet.nearest < (this.high ? 500 : 160)) near.add(this.fleet.root);
    if (this.beach && this.high && this.beach.nearest < 120) near.add(this.beach.root);
    if (this.goods && this.goods.nearest < (this.high ? 160 : 60)) near.add(this.goods.root);
    this.ocean.reflect(this.renderer, this.scene, this.camera, plane && plane.agl > 14 ? 0 : player.waterY, near);
    const own = this.inside ? this.models.get(player.id)?.root : null, all = () => (own ? this.apart(own) : this.renderer.render(this.scene, this.camera)); if (this.post) this.post.render(this.renderer, all); else all();
  }

  /** The world without her, then she alone in front of it with a depth of her own. */
  private apart(own: THREE.Object3D) {
    const r = this.renderer, S = this.scene, C = this.camera, near = C.near, far = C.far; own.visible = false; r.render(S, C); own.visible = true;
    const vis = S.children.map((o) => o.visible), auto = r.autoClear; for (const o of S.children) if (o !== own && !(o as THREE.Light).isLight) o.visible = false;
    C.near = 0.07; C.far = 60; C.updateProjectionMatrix(); r.autoClear = false; r.clearDepth(); const env = S.environmentIntensity; S.environmentIntensity = 1.5 * env; /* The eye is used to the shade in here. */ r.render(S, C); S.environmentIntensity = env; r.autoClear = auto; C.near = near; C.far = far; C.updateProjectionMatrix(); S.children.forEach((o, i) => { o.visible = vis[i]; });
  }

  zoomBy(k: number) { const up = this.mode === 'bird' && !this.showroom; this.zoom = clamp(this.zoom * k, up ? this.low : 0.4, up ? 9 : 4); }

  private moveCamera(env: Env, b: BoatSim, dt: number, t: number) {
    const L = b.spec.hull.loa, mast = b.spec.mast.height, e = this.eye, l = this.look;
    this.idle = this.held ? 0 : this.idle + dt; if (!this.self && (EYES.has(b.spec.id) || FLIES(b.spec.id)) && (this.mode !== 'helm' || this.showroom)) this.models.get(b.id)?.people?.through(false, this.head);
    if (!this.showroom && this.mode !== 'bird' && this.idle > 5 && !(this.self?.roams && (this.mode === 'deck' || this.mode === 'helm'))) { const d = Math.exp(-dt * 1.5); this.yaw = wrap(this.yaw) * d; this.tilt *= d; }
    const k = this.snap ? 1 : 1 - Math.exp(-dt * 5);
    const hx = -b.heading; // screen yaw follows the bow, lagging so tacks read clearly
    this.azimuth = this.snap ? hx : this.azimuth + wrap(hx - this.azimuth) * (1 - Math.exp(-dt * (this.mode === 'helm' || this.mode === 'deck' ? 8 : 1.5)));
    const portrait = innerHeight > innerWidth ? 1.35 : 1;
    const wy = env.waves.height(b.x, b.z, env.map.shelterAt(b.x, b.z), 0.5), plane = FLIES(b.spec.id) ? (b.engine as Aircraft) : null; let roll = 0; this.inside = false; this.upward.set(0, 1, 0);
    const dir = (a: number): [number, number] => [-Math.sin(a), -Math.cos(a)]; // a = -bearing
    if (this.showroom) {
      const base = WHEELS(b.spec.id) ? b.y - b.cg0y : 0, a = t * 0.07 + this.yaw, r = (L * (L > 20 ? 1.1 : 1.4) + mast * 0.46) * this.zoom * portrait, p = clamp(0.2 + this.tilt, 0.03, 1.2);
      e.set(b.x + Math.cos(a) * r * Math.cos(p), base + (base ? 0 : wy * 0.3) + mast * 0.14 + r * Math.sin(p), b.z + Math.sin(a) * r * Math.cos(p));
      l.set(b.x, base + mast * (portrait > 1 ? 0.3 : 0.4), b.z);
    } else if (plane && this.mode === 'helm' && !(this.self && this.self.y < 1.1)) {
      const o = this.head, f = this.self ? this.models.get(b.id)?.people?.eye(this.self.id, true, o) : this.models.get(b.id)?.people?.through(true, o); if (!f) AirCam.eye(b, o); if (this.snap || this.ride.distanceToSquared(o) > 1) this.ride.copy(o); else this.ride.lerp(o, 1 - Math.exp(-dt * 10));
      this.air.cockpit(b, this, this.ride, portrait > 1, e, l, this.upward); this.inside = true;
    } else if (plane && (this.mode === 'chase' || (this.mode === 'deck' && !(this.self && this.self.y < 1.1 && plane.aloft < 0.5)))) roll = this.air.chase(b, this, wy, dt, this.snap, portrait, e, l);
    else if (this.mode === 'chase' || (this.mode === 'deck' && !this.self)) {
      const a = this.azimuth + this.yaw, [fx, fz] = dir(a), r = (L > 40 ? L * 1.05 + mast * 0.5 : L * (b.spec.id === 'yacht80' ? 1.08 : 1.55) + mast * 0.5 + 2) * (b.spec.flight?.arm ? 0.88 : 1) * this.zoom * portrait, p = clamp((L > 40 || b.engine ? 0.17 : 0.24) + this.tilt, 0.02, 1.35);
      l.set(b.x + fx * L * 0.35, wy * 0.6 + mast * 0.3, b.z + fz * L * 0.35);
      e.set(b.x - fx * r * Math.cos(p), wy * 0.4 + mast * 0.08 + 0.8 + r * Math.sin(p), b.z - fz * r * Math.cos(p));
      // On an upright phone the instruments cover the top of the picture: look up enough to keep the masthead vane below them.
      if (portrait > 1) { const far = r * Math.cos(p), up = Math.atan2(b.spec.mast.deckY + mast * 1.05 + L * 0.09 + b.foiling * (b.spec.flight?.ride ?? 0) - e.y, far) - Math.atan(0.38), y = e.y + (far + L * 0.35) * Math.tan(up); l.y += Math.max(0, y - l.y) * smooth(0.75, 0.95, this.zoom) * (1 - smooth(0.4, 0.7, p)); }
      // Once the camera is down at the water, pulling further turns it up along the mast.
      const up = -0.22 - this.tilt; if (up > 0) { const h = Math.hypot(l.x - e.x, l.z - e.z); l.y = e.y + h * Math.tan(Math.min(Math.atan2(l.y - e.y, h) + up, 1.25)); }
    } else if (this.self && (this.mode === 'helm' || this.mode === 'deck')) {
      // From the head of somebody on deck, or from just behind it.
      const me = this.self, R = b.R, o = this.head, own = this.mode === 'helm', f = this.models.get(b.id)?.people?.eye(me.id, own, o); if (!f) o.set(me.x, me.y + 1.62, me.z);
      if (this.snap || this.ride.distanceToSquared(o) > 4) this.ride.copy(o); else this.ride.lerp(o, 1 - Math.exp(-dt * (own ? 22 : 9)));
      const { x, y: h, z } = this.ride, y = h - b.cg0y; e.set(b.x + R[0] * x + R[1] * y + R[2] * z, b.y + R[3] * x + R[4] * y + R[5] * z, b.z + R[6] * x + R[7] * y + R[8] * z);
      const a = this.azimuth + this.yaw, [fx, fz] = dir(a), rel = -a - b.heading; let r = 2.7 * this.zoom * Math.min(portrait, 1.15);
      // Look over the heads of others on deck.
      this.over += ((!own && this.models.get(b.id)?.people?.blocked(me.id, -Math.cos(rel), -Math.sin(rel), r) ? 0.36 : 0) - this.over) * (this.snap ? 1 : 1 - Math.exp(-dt * 3)); const p = clamp((own ? 0.02 : 0.2 + this.over) + this.tilt, -0.5, 1.2);
      if (!own) r = clearance(deckOf(b.spec), x, h, z, -Math.cos(rel), -Math.sin(rel), Math.tan(p), r);
      if (own) l.set(e.x + fx * 20 * Math.cos(p), e.y - 20 * Math.sin(p), e.z + fz * 20 * Math.cos(p));
      else { const s = 0.38 * this.zoom; l.set(e.x + fx * 6 - fz * s, e.y - 0.12 - 6 * Math.tan(p) * 0.6, e.z + fz * 6 + fx * s); e.set(e.x - fx * r * Math.cos(p) - fz * s, e.y + 0.1 + r * Math.sin(p), e.z - fz * r * Math.cos(p) + fx * s); }
    } else if (this.mode === 'helm') {
      const R = b.R, S = b.spec, small = L < 9, side = (b.sails[0]?.beta ?? 1) > 0 ? -1 : 1;
      let x = small ? S.rudder.x * 0.9 : S.rudder.x + 0.6, z = side * S.hull.beam * (small ? 0.12 : 0.3), y = (small ? 1.25 : S.hull.fStern + 1.55) - b.cg0y;
      // The new motor boats are steered through the eyes of whoever holds the wheel or the bar; until that person is there, from where the head will be.
      if (S.id === 'yacht80' || S.id === 'jetski') { const o = this.head, ski = S.id === 'jetski'; if (!this.models.get(b.id)?.people?.through(true, o)) o.set(ski ? -0.5 : 0.25, ski ? 1.65 : 5.62, ski ? 0 : 0.72); if (this.snap || this.ride.distanceToSquared(o) > 4) this.ride.copy(o); else this.ride.lerp(o, 1 - Math.exp(-dt * 14)); x = this.ride.x; y = this.ride.y + 0.03 - b.cg0y; z = this.ride.z; }
      else if (S.engine) { x = portrait > 1 ? -1.75 : -1.2; z = 0.42; y = 2 - b.cg0y; } // Over the driver's shoulder.
      else if (S.square) { x = S.rudder.x - 0.9; z = side * 2.5; y = S.hull.fStern + 2.05 - b.cg0y; } // Behind the wheels, on the weather side.
      else if (S.flight?.arm) { // Over the shoulder of the helm in the windward trench.
        this.side += (side - this.side) * (this.snap ? 1 : 1 - Math.exp(-dt * 2.5)); x = trench(S, 0).x - 1.15; z = this.side * S.hull.beam * 0.325; y = S.hull.fStern + 0.95 + 0.5 * (1 - this.side ** 2) - b.cg0y;
      } else if (S.flight) { const e = sailorEye(b); x = e[0] - (portrait > 1 ? 0.6 : 0); y = e[1] - b.cg0y; z = e[2]; }
      e.set(b.x + R[0] * x + R[1] * y + R[2] * z, b.y + R[3] * x + R[4] * y + R[5] * z, b.z + R[6] * x + R[7] * y + R[8] * z);
      if (b.capsized) e.y = Math.max(e.y, wy + 1.1);
      const wing = S.flight && !S.flight.arm ? z : 0, [fx, fz] = dir(this.azimuth + this.yaw + wing * (portrait > 1 ? 0.24 : 0.19)); l.set(e.x + fx * 20, e.y + 20 * Math.tan(clamp(Math.atan((wing ? -2.4 : S.id === 'jetski' ? -7 : S.id === 'yacht80' ? -5.5 : S.engine ? -4 : 0.6) / 20) - this.tilt, -1.2, 1.45)), e.z + fz * 20);
    } else {
      const far = (L * (L > 20 ? 2.2 : 2.6) + (b.spec.id === 'yacht80' ? 8 : 16)) * portrait, r = far * this.zoom, [fx, fz] = dir(this.yaw); this.low = Math.min(1, (b.spec.mast.deckY + mast + Math.max(4, L * 0.5)) / far);
      // At foiling speed the next minute of racing lies far ahead: slide the picture that way.
      const lead = b.spec.flight || b.engine ? Math.min(0.13 * r, b.sog * 1.6) : 0, cx = b.x + Math.sin(b.course) * lead, cz = b.z - Math.cos(b.course) * lead;
      const y = plane ? Math.max(0, b.y - b.cg0y) : 0; e.set(cx - fx * r * 0.18, y + r, cz - fz * r * 0.18); l.set(cx, y, cz);
    }
    const helm = (this.mode === 'helm' || (this.mode === 'deck' && !!this.self)) && !this.showroom, c = this.camera.position;
    if (helm || this.snap) c.copy(e); else {
      // Ride along with the boat as drawn: at 40 knots the odd extra physics step in a frame is a visible jerk.
      const mx = b.x - this.last.x, mz = b.z - this.last.y, own = (b.spec.flight || b.engine) && Math.hypot(mx, mz) < (plane ? b.spec.id === 'racer' ? 90 : 25 : 6); c.x += own ? mx : b.vx * dt; c.z += own ? mz : b.vz * dt; if (plane) c.y += clamp(b.y - this.height, -9, 9) * plane.aloft; c.lerp(e, k);
    }
    this.last.set(b.x, b.z); this.height = b.y;
    const floor = Math.max(env.waves.height(c.x, c.z, env.map.shelterAt(c.x, c.z)), terrainHeight(c.x, c.z)) + 0.55;
    if (c.y < floor && !helm) c.y = floor;
    if (this.shake > 0.001) { c.x += (Math.random() - 0.5) * this.shake * 0.25; c.y += (Math.random() - 0.5) * this.shake * 0.25; this.shake *= Math.exp(-dt * 5); }
    this.camera.up.copy(this.upward);
    this.camera.lookAt(l); if (roll) this.camera.rotateZ(roll);
    if (helm && !this.inside) this.camera.rotateZ(-b.heel * (this.mode === 'deck' ? 0.15 : 0.35) * Math.cos(this.yaw));
    this.snap = false;
    // The higher the eye, the farther the horizon, and the less there is close to it.
    const up = plane ? smooth(8, 60, c.y) : 0; this.camera.near = this.inside ? lerp(0.5, 2, up) : helm ? 0.12 : lerp(lerp(0.3, 1, clamp(L / 20, 0, 1)), clamp(0.12 * c.distanceTo(l), 0.6, 4), up); this.camera.far = up > 0 ? 120000 : 24000;
    // A wider look at very high speed: more of what is about to pass.
    { const w = portrait > 1 ? 68 : 52, f = this.camera.fov, swift = b.spec.id === 'racer' && !this.showroom && this.mode !== 'bird'; this.camera.fov = swift ? f + (w + 9 * smooth(70, 200, b.sog) - f) * k : w; }
    this.camera.updateProjectionMatrix(); { const on = !!plane && !this.showroom && this.curved; if (on) setBend(this.camera, bendAt(c.y)); this.atm.u.uDip.value = on ? dip(c.y) : 0; this.ocean.bend(on && c.y > 80); }
  }
  /** The horizon bends as one climbs. */ curved = true;

  /** Trade resolution for frame rate on slower GPUs. */
  private adapt() {
    const n = performance.now(), ms = n - this.lastDraw; this.lastDraw = n;
    if (ms > 200) return;
    this.slow += ms; if (++this.frames < 45) return;
    const avg = this.slow / this.frames; this.slow = this.frames = 0;
    let r = this.ratio;
    // If fewer pixels did not help, the limit is elsewhere (30 Hz power saving, CPU): give them back.
    if (this.before) { if (avg > this.before * 0.93 && avg > 24) { this.ratio = Math.min(this.maxRatio, r / 0.87); this.stuck = 20; this.before = 0; this.resize(); return; } this.before = 0; }
    if (this.stuck > 0) { this.stuck--; return; }
    if (avg > 24 && r > 0.75) { this.before = avg; r = Math.max(0.75, r * 0.87); } else if (avg < 17.4 && r < this.maxRatio) r = Math.min(this.maxRatio, r * 1.05);
    if (Math.abs(r - this.ratio) > 0.02) { this.ratio = r; this.resize(); }
  }
}
