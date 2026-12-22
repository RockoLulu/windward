// Yaw-moment budget (kNm, + turns the bow away from the wind on starboard tack = to port)
import { BoatSim } from '../src/sim/boat.ts';
import type { BoatId } from '../src/sim/boats.ts';
import { Env } from '../src/sim/weather.ts';
import { DEG, KN, wrap } from '../src/sim/math.ts';
import { steerTo } from '../src/sim/pilot.ts';
const [, , id = 'j70', tws = '20', twa0 = '35', v0 = '1', want = '45'] = process.argv;
const env = new Env({ seed: 3, weather: 'fair', windFrom: 0, hour: 12, dayRate: 0 });
env.weatherAt = () => ({ wind: +tws / KN, gust: 0, cloud: 0, rain: 0, vis: 1e4, storm: 0, swell: 0 }); env.gustAt = () => 0;
const b = new BoatSim('a', id as BoatId); Object.assign(b.c, { autoTrim: true });
b.place(0, 0, -+twa0 * DEG, +v0);
const any = b as any; const parts: Record<string, number> = {};
const wrapM = (n: string, k: string) => { const f = any[n].bind(b); any[n] = (...a: unknown[]) => { const t = any.TY; const r = f(...a); parts[k] = (parts[k] ?? 0) + any.TY - t; return r; }; };
wrapM('rig', 'rig'); let fc = 0; const fs = any.foilStrip.bind(b);
any.foilStrip = (...a: unknown[]) => { const t = any.TY; const r = fs(...a); const k = (a[0] as number) < -1 ? 'rudder' : 'board'; parts[k] = (parts[k] ?? 0) + any.TY - t; fc++; return r; };
for (let i = 0; i <= 120 * 30; i++) {
  if (i % 4 == 0) { env.setTime(env.t + 1 / 30); env.meanFrom = 0; }
  steerTo(b, wrap(b.wind.from - +want * DEG)); for (const k in parts) parts[k] = 0;
  b.step(1 / 120, env); b.x = b.z = 0;
  if (i % 180 === 0) console.log((i / 120).toFixed(1), 'twa', (b.twa / DEG).toFixed(0), 'v', (b.stw * KN).toFixed(1), 'lee', (b.leeway / DEG).toFixed(0), 'heel', (b.heel / DEG).toFixed(0), 'steer', b.c.steer.toFixed(2), 'st', b.rudderStall.toFixed(1), b.boardStall.toFixed(1), Object.entries(parts).map(([k, v]) => k + ' ' + (v / 1000).toFixed(2)).join(' '), 'tot', (any.TY / 1000).toFixed(2), b.sails.map((s) => (s.beta / DEG).toFixed(0) + '/' + (s.alpha / DEG).toFixed(0)).join(' '), 'flat', b.flat.toFixed(1));
}
