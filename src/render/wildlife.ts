import * as THREE from 'three';
import type { BoatSim } from '../sim/boat.ts';
import type { Env } from '../sim/weather.ts';
import { Birdlife } from './birdlife.ts';
import { REGION } from '../sim/world.ts';
import { Fish } from './fish.ts';
import type { Spray } from './fx.ts';
import { Habitat } from './habitat.ts';
import { Sealife } from './sealife.ts';
import type { Atmosphere } from './sky.ts';
import type { Wake } from './wake.ts';

/** Birds, dolphins, whales and seals around the player. For the eye and ear only: nothing here touches the race. */
export class Wildlife {
  readonly root = new THREE.Group(); private readonly c: Habitat; private readonly birds: Birdlife; private readonly sea: Sealife; private readonly fish: Fish; private last = 0; private stale = true;
  constructor(atm: Atmosphere, high: boolean) {
    this.c = new Habitat(atm, high); this.birds = new Birdlife(atm, this.c, high); this.sea = new Sealife(atm, this.c); this.fish = new Fish(atm, this.c);
    this.root.add(this.birds.root, this.sea.root, this.fish.mesh, this.c.mist.mesh, this.c.patches.mesh);
  }
  /** Things to hear, drained by the sound code every frame; the newest are dropped when nobody listens. */
  get events() { return this.c.events; }
  /** Animals that just came into good view. */
  /** Call when a session or a region starts. */
  reset() { this.stale = true; this.c.events.length = 0; }
  shift(dx: number, dz: number) { this.birds.shift(dx, dz); this.sea.shift(dx, dz); this.fish.shift(dx, dz); this.c.mist.shift(dx, dz); this.c.patches.shift(dx, dz); }
  /** Out of sight of land, and back: other birds, other whales. */
  offshore(sea: boolean, south: boolean) { if (this.c.sea === sea) return; this.c.sea = sea; this.c.south = south; this.reset(); }
  /** Animals live on the clock `t` of the waves, so they pause and speed up with the sailing. */
  update(env: Env, player: BoatSim, t: number, dt: number, camera: THREE.Vector3, o: { spray: Spray; wake: Wake; showroom: boolean; day: number; race?: boolean; boats?: Iterable<BoatSim> }) {
    const c = this.c; let step = t - this.last; this.last = t; if (this.stale || step < 0 || step > 1) step = Math.min(dt, 0.05);
    c.spray = o.spray; c.wake = o.wake; c.showroom = o.showroom; c.race = !!o.race; c.day = o.day; c.boats.length = 0; if (o.boats) for (const b of o.boats) c.boats.push(b); else c.boats.push(player);
    c.begin(env, player, t, step, camera);
    if (this.stale) { this.stale = false; this.birds.reset(); this.sea.reset(); }
    // Fast-forward in steps short enough for a wing beat.
    const n = Math.max(1, Math.ceil(step / 0.06)); c.dt = step / n; for (let i = 0; i < n; i++) { this.birds.update(); this.sea.update(); this.fish.update(REGION.id === 'schlei' && !c.sea); c.end(); }
  }
  /** Development: bring an animal to the boat. Bird species or habit, 'dolphins', 'orca', 'turtle', 'ray', 'seal', 'fluke', 'breach' or a whale. */
  show(kind: string) { if (['dolphins', 'orca', 'turtle', 'ray', 'seal', 'fluke', 'breach', 'humpback', 'minke', 'fin', 'sperm'].includes(kind)) this.sea.show(kind); else this.birds.show(kind); }
}
