import type { BoatId, Upgrades } from '../sim/boats.ts';
import type { Race, Racer } from '../sim/race.ts';
import { Trainer, type Lesson } from '../sim/trainer.ts';
import type { EnvConfig } from '../sim/weather.ts';
import type { DepthMap } from '../sim/world.ts';
import type { Answer, Ask } from './trainer.worker.ts';

/** Runs the trainer in a race: the search works in a thread of its own, so the picture never waits for it. */
export class Tutor {
  readonly trainer: Trainer; lesson: Lesson | null = null;
  state: 'busy' | 'ready' | 'failed' = 'busy';
  private readonly worker: Worker; private waiting = true; private last = -99; private full = -99; private t = NaN; private gate = 0;
  constructor(race: Race, me: Racer, env: EnvConfig, map: DepthMap, boat: BoatId, up: Upgrades, buoys: { x: number; z: number }[]) {
    this.trainer = new Trainer(race, me);
    this.worker = new Worker(new URL('./trainer.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onerror = (e) => { console.error('Trainer stopped:', e.message); this.state = 'failed'; this.lesson = null; };
    this.worker.onmessage = ({ data: a }: MessageEvent<Answer>) => {
      this.waiting = false; if ('run' in a) { if (a.run && a.run.way[0].gate === this.trainer.gate) this.trainer.accept(a.run); return; }
      this.trainer.polar = a.polar; this.trainer.perfect = a.perfect; this.state = a.perfect ? 'ready' : 'failed';
    };
    this.ask({ brief: { env, map, course: race.course, boat, up, buoys: buoys.map((b) => ({ x: b.x, z: b.z })), gun: race.cfg.countdown } });
  }
  private ask(q: Ask) { this.waiting = true; this.worker.postMessage(q); }
  /** Call often; `t` is the game's clock. */
  update(t: number, wind: number, tack: number) {
    const T = this.trainer, dt = Number.isNaN(this.t) ? 0 : t - this.t; if (dt < 0.1 && this.lesson) return; this.t = t;
    if (this.state !== 'ready') return; this.lesson = T.update(t, dt, wind, tack);
    // The perfect run holds until the gun. After that the way is looked at again every few seconds, and searched afresh when the boat has left it.
    if (this.waiting || t < T.gun - 1 || T.me.finish !== null || (T.turning && T.run)) return;
    const lostIt = T.astray > 2 || !T.run || T.gate !== this.gate; if (!lostIt && t - this.last < 6) return;
    const full = T.astray > 2 || !T.run || t - this.full > 18; this.gate = T.gate; this.last = t; if (full) this.full = t; this.ask({ from: T.from(t, tack), old: T.run, full });
  }
  dispose() { this.worker.terminate(); }
}
