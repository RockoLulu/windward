/** Finds places for the yellow mooring buoys of a region's harbours and prints the entry `yellow` for its file. Run again whenever a harbour moves: node tools/buoys.ts desert */
import { solidsNear } from '../src/sim/ports.ts';
import { HARBOURS, SEAMARKS, berth, setRegion, terrainHeight, type RegionId } from '../src/sim/world.ts';

setRegion(process.argv[2] as RegionId);
const LIKED: [number, number][] = [[10, 145], [-40, 150], [80, 95], [60, 145], [-90, 115], [80, 130], [-20, 185]], ELSE: [number, number][] = []; for (let d = 95; d <= 215; d += 5) for (let t = -120; t <= 120; t += 5) ELSE.push([t, d]);
ELSE.sort((a, b) => Math.hypot(a[0], a[1] - 130) - Math.hypot(b[0], b[1] - 130)); const all: [number, number][] = [];
for (const h of HARBOURS) {
  const ux = Math.sin(h.dir), uz = -Math.cos(h.dir), own: [number, number][] = [];
  for (const [t, d] of [...LIKED, ...ELSE]) {
    const x = Math.round(h.x - uz * t + ux * d), z = Math.round(h.z + ux * t + uz * d); if (own.length === 3) break;
    if (all.some((q) => Math.hypot(q[0] - x, q[1] - z) < 49) || [0, 1, 2, 3, 4, 5].some((i) => { const b = berth(h, i); return Math.hypot(b.x - x, b.z - z) < 36; }) || SEAMARKS.some((m) => Math.hypot(m.x - x, m.z - z) < 38) || solidsNear(x, z, 27).length) continue;
    let deep = true; for (let a = 0; a < 6.28; a += 0.3) if (terrainHeight(x + Math.cos(a) * 26, z + Math.sin(a) * 26) > -6) deep = false; if (deep) { own.push([x, z]); all.push([x, z]); }
  }
  if (own.length < 3) console.error(`${h.name}: only ${own.length}`);
  console.log(`    '${h.name}': ${JSON.stringify(own).replaceAll(',', ', ')},`);
}
