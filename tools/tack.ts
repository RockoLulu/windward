// Tack quality: node tools/tack.ts <boat> <kn>
import { BoatSim } from '../src/sim/boat.ts';
import type { BoatId } from '../src/sim/boats.ts';
import { Env } from '../src/sim/weather.ts';
import { DEG, KN, wrap } from '../src/sim/math.ts';
import { steerTo } from '../src/sim/pilot.ts';
const [, , id = 'laser', tws = '12', v = '0'] = process.argv;
const env = new Env({ seed: 3, weather: 'fair', windFrom: 0, hour: 12, dayRate: 0 });
env.weatherAt = () => ({ wind: +tws / KN, gust: 0, cloud: 0, rain: 0, vis: 1e4, storm: 0, swell: 0 }); env.gustAt = () => 0;
let out = '';
for (let trial = 0; trial < 6; trial++) {
  const b = new BoatSim('a', id as BoatId); Object.assign(b.c, { autoTrim: true });
  const up = b.spec.upTwa + 2; env.setTime(trial * 13);
  b.place(0, 0, -up * DEG, 2); let t2 = -1, vmin = 9, v0 = 0, helm = 0;
  for (let i = 0; i < 120 * 60; i++) {
    const t = i / 120;
    if (i % 4 == 0) { env.setTime(env.t + 1 / 30); env.meanFrom = 0; }
    steerTo(b, wrap(b.wind.from - (t < 25 ? up : -up) * DEG));
    b.step(1 / 120, env); b.x = b.z = 0;
    if (t > 15 && t < 25) { v0 += b.stw / 1200; helm += b.c.steer / 1200; }
    if (t > 25) { if (t < 40) vmin = Math.min(vmin, b.stw); if (t2 < 0 && b.twa < -(up - 8) * DEG && b.stw > v0 * 0.75) t2 = t - 25; }
    if (+v && trial === 0 && t > 24 && t < 45 && i % 60 === 0) console.log(t.toFixed(1), 'twa', (b.twa / DEG).toFixed(0), 'v', (b.stw * KN).toFixed(1), 'st', b.c.steer.toFixed(1), 'rs', b.rudderStall.toFixed(1), 'heel', (b.heel / DEG).toFixed(0), 'r', (-b.wy / DEG).toFixed(0), 'boom', (b.sails[0].beta / DEG).toFixed(0));
  }
  out += ` [v0 ${(v0 * KN).toFixed(1)} helm ${helm.toFixed(2)} min ${(vmin * KN).toFixed(1)} recover ${t2.toFixed(0)}s]`;
}
console.log(id, tws, out);
