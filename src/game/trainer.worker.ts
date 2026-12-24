import { BOATS, type BoatId, type Upgrades } from '../sim/boats.ts';
import { Router, type From, type Run } from '../sim/fastest.ts';
import { POLARS } from '../sim/polars.ts';
import type { Course } from '../sim/race.ts';
import { measure, unpack, type Polar } from '../sim/tank.ts';
import { Env, WEATHER, type EnvConfig } from '../sim/weather.ts';
import { DepthMap } from '../sim/world.ts';

/** Everything the search needs to know about a race; sent once. */
export interface Brief { env: EnvConfig; map: DepthMap; course: Course; boat: BoatId; up: Upgrades; buoys: { x: number; z: number }[]; gun: number }
export type Ask = { brief: Brief } | { from: From; old: Run | null; full: boolean };
export type Answer = { polar: Polar; perfect: Run | null } | { run: Run | null };

const host = self as unknown as { onmessage: (e: MessageEvent<Ask>) => void; postMessage(a: Answer): void };
let router: Router;
host.onmessage = ({ data: d }) => {
  if (!('brief' in d)) { host.postMessage({ run: router.renew(d.from, d.old, d.full) }); return; }
  const b = d.brief, spec = BOATS[b.boat], t = POLARS[b.boat]; let polar: Polar;
  if (t) polar = unpack(t, b.up);
  // A boat nobody has measured yet: a quick look at the winds of this race has to do.
  else { const w = b.env.weather === 'dynamic' ? WEATHER.fair.wind : WEATHER[b.env.weather].wind, g = measure(b.boat, b.up, [0.5, 0.8, 1, 1.25, 1.6].map((k) => k * w), 8, 2); let r = g.next(); while (!r.done) r = g.next(); polar = r.value; }
  // The map comes over as bare data.
  router = new Router(new Env(b.env, Object.setPrototypeOf(b.map, DepthMap.prototype) as DepthMap), b.course, spec, polar, b.buoys.map((q) => ({ x: q.x, z: q.z, r: 3 + spec.hull.loa * 0.6 })));
  host.postMessage({ polar, perfect: router.search(router.line(b.gun)) });
};
