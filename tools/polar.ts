// Prints steady-state speed (kn), heel and leeway for each boat: node tools/polar.ts [boat] [flags]
import { BOATS, BOAT_IDS, derive, noUpgrades, type BoatId } from '../src/sim/boats.ts';
import { BoatSim } from '../src/sim/boat.ts';
import { Env } from '../src/sim/weather.ts';
import { DEG, KN, wrap } from '../src/sim/math.ts';
import { steerTo } from '../src/sim/pilot.ts';

const only = process.argv[2] as BoatId | undefined;
const map = new Env({ seed: 1, weather: 'fair', windFrom: 0, hour: 12, dayRate: 0 }).map;
export function run(id: BoatId, tws: number, twa: number, o: { board?: number; kite?: boolean; waves?: boolean; secs?: number; up?: number; reef?: number } = {}) {
  const env = new Env({ seed: 1, weather: 'fair', windFrom: 0, hour: 12, dayRate: 0 }, map);
  const w = tws / KN;
  env.weatherAt = () => ({ wind: w, gust: 0, cloud: 0, rain: 0, vis: 1e4, storm: 0, swell: 0 });
  env.gustAt = () => 0;
  const up = noUpgrades();
  for (const k of Object.keys(up) as (keyof typeof up)[]) up[k] = o.up ?? 0;
  const b = new BoatSim('p', id, up);
  Object.assign(b.c, { autoTrim: true, autoHike: true, kite: !!o.kite, board: o.board ?? 0, reef: o.reef ?? 0 });
  // Foilers take off on a reach before settling on the course, as they do on the water.
  const fly = BOATS[id].flight ? 40 : 0;
  b.place(0, 0, 360 * DEG - (fly ? 95 : twa) * DEG, 1.5);
  const dt = 1 / 120, n = (o.secs ?? (fly ? 120 : BOATS[id].square ? 260 : 60)) / dt;
  let pt = 0, v = 0, h = 0, l = 0, c = 0, vm = 0, cap = false, air = 0;
  for (let i = 0; i < n; i++) {
    if (i % 4 === 0) { env.setTime(i * dt); env.meanFrom = 0; if (o.waves === false) env.waves.amp.fill(0); }
    steerTo(b, wrap(b.wind.from - (i * dt < fly ? 95 : twa) * DEG));
    b.step(dt, env);
    b.x = b.z = 0;
    if (b.capsized) cap = true;
    if (i > n * 0.6) { v += b.stw; h += b.heel; l += b.leeway; vm += b.vmg; air += b.foiling; pt += b.pitch; c++; }
  }
  return { kn: (v / c) * KN, heel: h / c / DEG, lee: l / c / DEG, pit: pt / c / DEG, vmg: (vm / c) * KN, cap, air: air / c, b };
}
const fly = (v: number) => (v > 0.9 ? ',air' : v > 0.1 ? `,${v.toFixed(1)}` : '');
if (process.argv[1]?.endsWith('polar.ts')) {
  for (const id of BOAT_IDS) {
    if (only && id !== only) continue;
    const d = derive(id);
    console.log(`\n${BOATS[id].name}: mass ${d.mass.toFixed(0)} kg, canoe draft ${d.shape.tc.toFixed(2)} m, wetted ${d.wetted.toFixed(1)} m2, voxels ${d.vox.n}`);
    for (const tws of BOATS[id].flight ? [5, 8, 10, 12, 14, 18] : [6, 12, 18]) {
      const row: string[] = [];
      for (const twa of BOATS[id].square ? [62, 75, 90, 115, 140, 165] : [40, 46, 60, 90, 115, 140, 165]) {
        const r = run(id, tws, twa), k = BOATS[id].kite && twa >= 110 ? run(id, tws, twa, { kite: true }) : null;
        const s = (q: typeof r) => `${q.kn.toFixed(1)}${q.cap ? '!' : ''}(${q.heel.toFixed(0)},${q.lee.toFixed(0)}${fly(q.air)}${Math.abs(q.pit) > 3 ? ',p' + q.pit.toFixed(0) : ''})`;
        row.push(`${twa}:${s(r)}${k ? '/K' + s(k) : ''}`);
      }
      console.log(`  ${tws}kn  ${row.join('  ')}`);
    }
  }
}
