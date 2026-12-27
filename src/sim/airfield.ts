import type { BoatSim } from './boat.ts';
import type { Mishap } from './seaplane.ts';
import { airDraft } from './boats.ts';
import { CROSSINGS, local } from './crossings.ts';
import { DEG, TAU, smooth, wrap } from './math.ts';
import { solidsNear } from './ports.ts';
import { PLANE, FLOAT } from './seaplaneShape.ts';
import { standing } from './standing.ts';
import type { Ship } from './traffic.ts';
import { HALF_X, HALF_Z, SEAMARKS, terrainHeight, type DepthMap } from './world.ts';

/** Places on the plane that meet things: along both wings, the body, the floats and the fin. Body axes from the centre of gravity. */
const FEEL: [number, number, number][] = [];
for (const s of [-1, 1]) { for (const z of [7.2, 5.8, 4.4, 3, 1.6]) FEEL.push([-0.2, PLANE.wing.y - PLANE.cg + 0.08, s * z]); for (const x of [3.2, 1.4, -0.45, -2.4, -4.3]) FEEL.push([x, -0.2 - PLANE.cg, s * FLOAT.z]); }
FEEL.push([3.2, 2 - PLANE.cg, 0], [1.4, 1.6 - PLANE.cg, 0], [-1, 1.6 - PLANE.cg, 0], [-3.2, 2.1 - PLANE.cg, 0], [-5.6, 2.5 - PLANE.cg, 2.2], [-5.6, 2.5 - PLANE.cg, -2.2], [-5.6, PLANE.top - PLANE.cg - 0.1, 0]);
const feel = new Float64Array(FEEL.length * 3);

/** What a plane has just flown into, if anything. */
export function struck(b: BoatSim, boats: readonly BoatSim[], ships: readonly Ship[]): Mishap {
  const R = b.R, n = FEEL.length, low = b.y - terrainHeight(b.x, b.z) < 130;
  for (let i = 0; i < n; i++) { const [x, y, z] = FEEL[i]; feel[i * 3] = b.x + R[0] * x + R[1] * y + R[2] * z; feel[i * 3 + 1] = b.y + R[3] * x + R[4] * y + R[5] * z; feel[i * 3 + 2] = b.z + R[6] * x + R[7] * y + R[8] * z; }
  if (standing.look && low) for (let i = 0; i < n; i++) { const q = standing.look(feel[i * 3], feel[i * 3 + 2]); if (q && feel[i * 3 + 1] < q.top - 0.3) return q.kind; }
  for (const q of CROSSINGS?.bridges ?? []) {
    if (b.y > 40 || Math.hypot(b.x - q.x, b.z - q.z) > Math.max(...q.reach) + 20) continue;
    for (let i = 0; i < n; i++) { const [u, v] = local(q, feel[i * 3], feel[i * 3 + 2]), y = feel[i * 3 + 1], a = Math.abs(u); if (Math.abs(v) > q.deck + 0.3 || u > q.reach[0] || u < -q.reach[1]) continue; if (a > q.clear && a < q.clear + 4.4 && y < q.low) return 'bridge'; if (a < q.clear && (q.gap || q.open > 0.2) ? !q.gap && a > q.clear * (1 - 0.35 * (1 - q.open)) - 1 && y < q.low + q.clear * q.open : y > q.low - 0.2 && y < q.low + 2.4) return 'bridge'; }
  }
  for (const o of boats) {
    if (o === b || o.spec.engine?.drive === 'air' && o.y > 12) continue; const L = o.spec.hull.loa, dx = b.x - o.x, dz = b.z - o.z, high = airDraft(o.spec); if (dx * dx + dz * dz > (L + 9) ** 2 || b.y > o.y + high + 6) continue;
    for (let i = 0; i < n; i++) { const X = feel[i * 3] - o.x, Y = feel[i * 3 + 1] - o.y, Z = feel[i * 3 + 2] - o.z, S = o.R, x = X * S[0] + Y * S[3] + Z * S[6], y = X * S[1] + Y * S[4] + Z * S[7], z = X * S[2] + Y * S[5] + Z * S[8]; if (y > -1 && y < o.spec.hull.fBow + 0.3 && Math.abs(x) < L / 2 && Math.abs(z) < o.spec.hull.beam / 2) return 'ship'; if (!o.spec.engine && y > 0 && y < high && Math.abs(z) < 0.5 && x < L * 0.4 && x > -L * 0.35 && x < L * 0.12 + (1 - y / high) * L * 0.35) return 'mast'; }
  }
  for (const s of ships) {
    if (!s.here) continue; const l = s.spec.loa / 2, w = s.spec.beam / 2, dx = b.x - s.x, dz = b.z - s.z; if (dx * dx + dz * dz > (l + 12) ** 2 || b.y > s.spec.air * 1.5 + 8) continue;
    for (let i = 0; i < n; i++) { const X = feel[i * 3] - s.x, Z = feel[i * 3 + 2] - s.z, a = X * s.hx + Z * s.hz, q = Math.abs(Z * s.hx - X * s.hz), y = feel[i * 3 + 1]; if (Math.abs(a) < l && q < w && y < (a < -l * 0.45 ? s.spec.air * 1.35 : s.spec.air * 0.8)) return 'ship'; }
  }
  return '';
}

/** Where a plane can begin, and the way she runs from there. */
export interface Runway { x: number; z: number; h: number; /** Metres of free water ahead. */ run: number }
/** Water she needs to get off with something in hand, metres; half the width kept clear. */
export const RUN = 900; const WIDE = 14, /** Nobody climbs out in a perfectly straight line, least of all with the wind from the side. */ OUT = [0, -0.11, 0.11, -0.22, 0.22];
/** The nearest water with room to take off, into the wind if there is a choice: deep enough, clear of jetties, buoys and bridges, and with a way out over the land behind it. */
export function runway(map: DepthMap, x0: number, z0: number, from: number, wind: number, far = 4200): Runway | null {
  const wet = (x: number, z: number) => Math.abs(x) < HALF_X - 300 && Math.abs(z) < HALF_Z - 300 && map.heightAt(x, z) < -1.1, bridges = CROSSINGS?.bridges ?? []; let best: Runway | null = null, cost = 1e9;
  const clear = (x: number, z: number, r: number) => { for (let a = 0; a < TAU; a += TAU / 8) if (!wet(x + Math.cos(a) * r, z + Math.sin(a) * r)) return false; return wet(x, z) && terrainHeight(x, z) < -1.2 && !solidsNear(x, z, r).length; };
  for (let r = 0; r <= far; r += r < 600 ? 60 : 140) {
    if (r > cost) break; const n = r ? Math.ceil((TAU * r) / (r < 600 ? 70 : 150)) : 1;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU, x = x0 + Math.sin(a) * r, z = z0 - Math.cos(a) * r; if (r > cost || !clear(x, z, 22)) continue;
      for (let k = 0; k < 24; k++) {
        const h = from + (k & 1 ? -1 : 1) * Math.ceil(k / 2) * 15 * DEG, off = 420 * (1 - Math.cos(h - from)) * smooth(0.5, 7, wind), c = r + off; if (c >= cost) continue; const fx = Math.sin(h), fz = -Math.cos(h); let run = 0;
        for (let d = 25; d <= RUN * 1.6; d += 25) { const X = x + fx * d, Z = z + fz * d; if (!wet(X, Z) || !wet(X - fz * WIDE, Z + fx * WIDE) || !wet(X + fz * WIDE, Z - fx * WIDE) || solidsNear(X, Z, 16).length || bridges.some((q) => { const [u, v] = local(q, X, Z); return Math.abs(v) < 40 && u < q.reach[0] && u > -q.reach[1]; }) || d < RUN && SEAMARKS.some((m) => Math.abs((m.x - x) * fz - (m.z - z) * fx) < 5 && Math.abs((m.x - x) * fx + (m.z - z) * fz - d) < 13)) break; run = d; }
        // Behind the water she climbs at one in fourteen, with room for the trees.
        if (run < RUN) continue; const rim = (d: number) => Math.max(Math.abs(x + fx * d) - HALF_X, Math.abs(z + fz * d) - HALF_Z) > -650; let out = !rim(1200), tight = rim(2200) ? 700 : 0; for (let d = RUN * 0.6; d < run + 1200 && out; d += 50) for (const s of OUT) { const e = s * (d - 300), up = map.heightAt(x + fx * d - fz * e, z + fz * d + fx * e); if (up > 0 && up + 22 > (d - 420) * 0.066) { if (!s) out = false; else tight = Math.max(tight, Math.abs(s) < 0.2 ? 900 : 500); } } if (!out || c + tight >= cost) continue; cost = c + tight; best = { x, z, h: wrap(h), run };
      }
    }
  }
  return best;
}
/** How hard the ground comes up at a plane: seconds until she meets it on her way, up to `reach`. */
export function ahead(b: BoatSim, reach = 12): number { for (let t = 1; t <= reach; t += 0.5) { const h = terrainHeight(b.x + b.vx * t, b.z + b.vz * t); if (h > 0.5 && h + 6 > b.y + b.vy * Math.min(t, 6)) return t; } return Infinity; }
