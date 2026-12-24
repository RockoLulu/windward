// Headless AI race: node tools/race.ts <boat> [weather] [skill] [n] [verbose] [seed] [wind from, deg] [wl|tri] [region]
import { BoatSim } from '../src/sim/boat.ts';
import type { BoatId } from '../src/sim/boats.ts';
import { Skipper, type Skill } from '../src/sim/ai.ts';
import { Race, buildCourse, newRacer } from '../src/sim/race.ts';
import { DEG, KN } from '../src/sim/math.ts';
import { DepthMap, REGION_IDS, setRegion, type RegionId } from '../src/sim/world.ts';
import { Env, type WeatherId } from '../src/sim/weather.ts';

if (process.argv[10] && REGION_IDS.includes(process.argv[10] as RegionId)) setRegion(process.argv[10] as RegionId);
const map = new DepthMap(0);
export function simulate(id: BoatId, weather: WeatherId = 'fair', skill: Skill = 'national', n = 2, log = 0, maxT = 1500, seed = 5, from = 0, course: 'wl' | 'tri' = 'wl') {
  const env = new Env({ seed, weather, windFrom: from * DEG, hour: 12, dayRate: 0 }, map);
  const cfg = { course, laps: 1, length: 1, countdown: id === 'ac75' ? 90 : id === 'barque' ? 120 : 60, match: n === 2, entries: n };
  const race = new Race(cfg, buildCourse(new BoatSim('x', id).spec, cfg, from * DEG));
  const ai: Skipper[] = [];
  let caps = 0, pens = 0;
  for (let i = 0; i < n; i++) {
    const b = new BoatSim('ai' + i, id), s = race.slot(i, b.spec.hull.loa), v = b.spec.square ? 3 : 1.5;
    env.wind(s.x, s.z, b.wind);
    b.place(s.x, s.z, s.heading, v);
    const r = newRacer('ai' + i, 'AI ' + i, b, true, true);
    race.racers.push(r); ai.push(new Skipper(r, race, skill, 11 + i));
  }
  const dt = 1 / 120;
  let i = 0;
  for (; i * dt < maxT && race.racers.some((r) => r.finish === null); i++) {
    const t = i * dt;
    if (i % 2 === 0) {
      env.setTime(t);
      env.shadowers = race.racers.map((r) => { const b = r.boat, v = Math.max(0.1, b.aws); return { id: b.id, x: b.x, z: b.z, h: b.spec.mast.height, wx: (b.wind.x - b.vx) / v, wz: (b.wind.z - b.vz) / v, power: 1 }; });
      race.update(t - cfg.countdown);
      for (const a of ai) a.update(2 * dt);
      race.contacts();
    }
    for (const r of race.racers) { r.boat.step(dt, env); for (const e of r.boat.events.splice(0)) { if (e === 'capsize') caps++; if (log > 1) console.log(race.t.toFixed(0), r.id, e); } }
    for (const m of race.msgs.splice(0)) { if (m.kind === 'bad') pens++; if (log) console.log(race.t.toFixed(0), m.to, m.text); }
    if (log && i % (120 * 10) === 0) for (const r of race.racers) { const b = r.boat, l = race.line(b.x, b.z); console.log(`  ${race.t.toFixed(0)} ${r.id} leg${r.leg} up ${l.up.toFixed(0)} rt ${((l.f - 0.5) * 100).toFixed(0)}% v ${(b.stw * KN).toFixed(1)} twa ${(b.twa / DEG).toFixed(0)} heel ${(b.heel / DEG).toFixed(0)} kite ${b.kiteUp.toFixed(1)} reef ${b.reef.toFixed(0)} tws ${(b.tws * KN).toFixed(0)}`); }
  }
  return { finish: race.racers.map((r) => r.finish), caps, pens, leg: race.course.leg };
}
if (process.argv[1]?.endsWith('race.ts')) {
  const [, , id = 'laser', w = 'fair', s = 'national', n = '2', v = '1', seed = '5', from = '0', course = 'wl'] = process.argv;
  console.log(simulate(id as BoatId, w as WeatherId, s as Skill, +n, +v, id === 'barque' ? 3000 : 1500, +seed, +from, course as 'wl' | 'tri'));
}
