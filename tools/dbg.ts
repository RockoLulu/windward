import { run } from './polar.ts';
import { BoatSim } from '../src/sim/boat.ts';
import { Env } from '../src/sim/weather.ts';
import { DEG, KN, wrap } from '../src/sim/math.ts';
import { steerTo } from '../src/sim/pilot.ts';
import { noUpgrades } from '../src/sim/boats.ts';
const env = new Env({ seed: 3, weather: 'fair', windFrom: 0, hour: 12, dayRate: 0 });
let W = 9;
env.weatherAt = () => ({ wind: W / KN, gust: 0, cloud: 0, rain: 0, vis: 1e4, storm: 0, swell: 0 }); env.gustAt = () => 0;
const go = (b: BoatSim, s: number, twa: number | null, log = 0) => { for (let i = 0; i < s * 120; i++) { if (i % 4 == 0) { env.setTime(env.t + 1 / 30); env.meanFrom = 0; } if (twa !== null) steerTo(b, wrap(b.wind.from - twa * DEG)); b.step(1 / 120, env); b.x = b.z = 0; if (log && i % (log * 120) == 0) console.log((i / 120).toFixed(1), 'twa', (b.twa / DEG).toFixed(0), 'heel', (b.heel / DEG).toFixed(0), 'v', (b.stw * KN).toFixed(1), 'beta', (b.sails[0].beta / DEG).toFixed(0), 'cap', b.capsized, 'y', b.y.toFixed(2), 'st', b.c.steer.toFixed(1), b.events.splice(0).join()); } };
console.log('gybe'); let b = new BoatSim('a', 'laser'); Object.assign(b.c, { autoTrim: true }); b.place(0, 0, -160 * DEG, 2); go(b, 10, 160, 5); go(b, 12, -150, 1);
W = 18; console.log('capsize'); b = new BoatSim('a', 'laser'); Object.assign(b.c, { autoHike: false, sheet: .1 }); b.place(0, 0, -90 * DEG, 2); go(b, 12, 90, 2);
b.c.sheet = 1; b.c.board = 1; go(b, 20, null, 2);
for (const u of [null, 'sails', 'rig', 'hull', 'bottom', 'foils'] as const) {
  W = 10; const c = new BoatSim('a', 'comfortina39'); const up = noUpgrades(); if (u) up[u] = 3; c.setUpgrades(up); Object.assign(c.c, { autoTrim: true }); c.place(0, 0, -45 * DEG, 3); go(c, 60, 45);
  console.log(u, 'v', (c.stw * KN).toFixed(2), 'vmg', (c.vmg * KN).toFixed(2), 'heel', (c.heel / DEG).toFixed(1), 'lee', (c.leeway / DEG).toFixed(1), 'flat', c.flat.toFixed(2), 'main', c.sails[0].pos.toFixed(3), (c.sails[0].alpha / DEG).toFixed(1), 'jib', c.sails[1].pos.toFixed(3), (c.sails[1].alpha / DEG).toFixed(1));
}
void run;
