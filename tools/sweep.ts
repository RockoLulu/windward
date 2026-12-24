import { simulate } from './race.ts';
import { SAILING, type BoatId } from '../src/sim/boats.ts';
import type { WeatherId } from '../src/sim/weather.ts';
const ids = process.argv[2] ? [process.argv[2] as BoatId] : SAILING;
for (const id of ids) for (const [w, n] of [['light', 2], ['fair', 4], ['fresh', 2], ['squall', 3]] as [WeatherId, number][]) {
  const r = simulate(id, w, 'national', n);
  console.log(id.padEnd(13), w.padEnd(7), 'leg', r.leg.toFixed(0), 'finish', r.finish.map((f) => f?.toFixed(0) ?? 'DNF').join(' '), 'capsizes', r.caps, 'penalties', r.pens);
}
