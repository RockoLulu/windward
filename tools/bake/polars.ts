/**
 * Measures what every boat can do and writes src/sim/polars.ts, which the trainer reads: node tools/bake/polars.ts [boat ...]
 * Takes two or three minutes for each boat, nine for the tall ship. Run it again for a boat whose shape, sails or physics changed; a boat without a table is measured in the game instead, which takes longer to begin.
 */
import { existsSync, writeFileSync } from 'node:fs';
import { BOAT_IDS, noUpgrades, type UpgradeId } from '../../src/sim/boats.ts';
import { measure, pack, sector, WINDS, type Polar, type Table } from '../../src/sim/tank.ts';
import { DepthMap } from '../../src/sim/world.ts';

const file = new URL('../../src/sim/polars.ts', import.meta.url).pathname, map = new DepthMap(0), only = process.argv.slice(2);
const old: Partial<Record<string, Table>> = existsSync(file) ? (await import(file)).POLARS : {}, all: Partial<Record<string, Table>> = {};
const run = (g: Generator<number, Polar>) => { for (;;) { const r = g.next(); if (r.done) return r.value; } };
for (const id of BOAT_IDS) {
  if (only.length && !only.includes(id)) { if (old[id]) all[id] = old[id]; continue; }
  const t = performance.now(), some = [4.2, 6.5, 10], base = run(measure(id, noUpgrades(), some, 15, 0, map)), ups = {} as Table['ups'];
  for (const u of Object.keys(noUpgrades()) as UpgradeId[]) {
    const p = run(measure(id, { ...noUpgrades(), [u]: 3 }, some, 15, 0, map)), a = [0, 0, 0], b = [0, 0, 0];
    p.v.forEach((c, i) => c.forEach((v, j) => { const w = base.v[i][j]; if (j * 5 >= 35 && v && w && Math.abs(v / w - 1) < 0.35) { a[sector(j)] += v / w; b[sector(j)]++; } })); ups[u] = a.map((s, q) => (b[q] ? Math.round((s / b[q]) * 1000) / 1000 : 1)) as [number, number, number];
  }
  all[id] = { ...pack(run(measure(id, noUpgrades(), WINDS, 40, 6, map))), ups }; console.log(id, `${((performance.now() - t) / 1000).toFixed(0)} s`, JSON.stringify(ups));
}
const row = (t: Table) => `{\n    v: [\n${t.v.map((c) => `      [${c.join(', ')}],`).join('\n')}\n    ],\n    kite: ${JSON.stringify(t.kite)},\n    tack: ${JSON.stringify(t.tack)}, gybe: ${JSON.stringify(t.gybe)},\n    ups: ${JSON.stringify(t.ups)},\n  }`;
writeFileSync(file, `import type { Table } from './tank.ts';\n\n/** Measured by tools/bake/polars.ts; do not edit by hand. */\nexport const POLARS: Partial<Record<string, Table>> = {\n${Object.entries(all).map(([k, t]) => `  ${k}: ${row(t!)},\n`).join('')}};\n`);
