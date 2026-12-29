import type { Session } from '../game/session.ts';
import { CROSSINGS_FROM, onGlobe, passage, type Crossing } from '../sim/earth.ts';
import { DEG, TAU } from '../sim/math.ts';
import { REGION, REGIONS, type RegionId } from '../sim/world.ts';
import { t } from './lang.ts';
import { apart, between, type Orb, type Spot } from './orb.ts';

export interface Coast { id: RegionId; /** Bearing from the player, radians, and metres to where its waters begin. */ course: number; dist: number; path: Spot[] }
/** The coasts one can sail to from here without passing another, nearest first. */
export function coasts(x: number, z: number, from: RegionId = REGION.id): Coast[] {
  return CROSSINGS_FROM[from].map((c) => {
    // Inside one's own waters the way leads out through the gate; at sea straight across.
    const own = Math.hypot(c.into.x - x, c.into.z - z) > c.water, here = onGlobe(from, x, z), out = onGlobe(from, c.out.x, c.out.z), aim = own ? c.out : c.into;
    return { id: c.to, course: (Math.atan2(aim.x - x, -(aim.z - z)) + TAU) % TAU, dist: own ? Math.hypot(c.out.x - x, c.out.z - z) + c.water : Math.hypot(c.into.x - x, c.into.z - z), path: own ? [...arc(here, out), ...arc(out, gate(c))] : arc(here, gate(c)) };
  }).sort((a, b) => a.dist - b.dist);
}
/** Where a crossing ends, and the shortest way between two places: the picture has the regions closer together than they are, so a line drawn from chart to chart would wander. */
const gate = (c: Crossing) => onGlobe(c.to, c.into.x - c.mid.x, c.into.z - c.mid.z), arc = (a: Spot, b: Spot) => Array.from({ length: 25 }, (_, i) => between(a, b, i / 24));
/** The whole way to a coast several legs off. */
export function route(x: number, z: number, to: RegionId): Spot[] {
  const legs = passage(REGION.id, to); if (!legs.length) return []; const out = [...coasts(x, z).find((c) => c.id === legs[0].to)!.path];
  for (const l of legs.slice(1)) out.push(...arc(out[out.length - 1], onGlobe(l.from, l.out.x, l.out.z)), ...arc(onGlobe(l.from, l.out.x, l.out.z), gate(l))); return out;
}
export const degrees = (a: number) => `${String(Math.round(a / DEG) % 360).padStart(3, '0')}°`;

/** The part of a session that knows about sailing from coast to coast. */
interface Bound { bound?: RegionId | null; sailFor?: (id: RegionId | null) => string | null }
export const bound = (s: Session): RegionId | null => (s as unknown as Bound).bound ?? null;
/** Sets the coast to sail for; says why not when that cannot be. */
export function sailFor(s: Session, id: RegionId | null): string | null { const b = s as unknown as Bound; return b.sailFor ? b.sailFor(id) : id ? t('Sailing from coast to coast is not possible here.') : null; }

/** Ways, course and position, over the picture of the earth. */
export function drawWays(g: CanvasRenderingContext2D, o: Orb, s: Session, ways: Coast[], long: Spot[]) {
  const p = s.player, to = bound(s), line = (l: Spot[]) => { g.beginPath(); let pen = false, last: Spot | null = null; for (const q of l) { const far = last && apart(last, q) > 6 * DEG; for (const m of far ? [between(last!, q, 1 / 3), between(last!, q, 2 / 3), q] : [q]) { const v = o.project(m); if (v.up < 0.03) { pen = false; continue; } if (pen) g.lineTo(v.x, v.y); else g.moveTo(v.x, v.y); pen = true; } last = q; } };
  g.lineJoin = g.lineCap = 'round'; for (const w of ways) if (w.id !== to) { line(w.path); g.setLineDash([2, 6]); g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 1.8; g.stroke(); }
  g.setLineDash([]); if (long.length) { line(long); g.strokeStyle = 'rgba(4,16,31,.6)'; g.lineWidth = 5; g.stroke(); g.strokeStyle = '#ff6ac8'; g.lineWidth = 2.6; g.stroke(); }
  // The player: hull shape along the heading, as on the chart, drawn where the earth is.
  const here = onGlobe(REGION.id, p.x, p.z), v = o.project(here); if (v.up < 0.05) return; const e = 400, q = o.project(onGlobe(REGION.id, p.x + Math.sin(p.heading) * e, p.z - Math.cos(p.heading) * e)), a = Math.atan2(q.x - v.x, v.y - q.y), r = 7.5;
  g.save(); g.translate(v.x, v.y); g.rotate(a); g.setLineDash([]); g.beginPath(); g.moveTo(0, -r * 1.5); g.quadraticCurveTo(r * 0.8, 0, r * 0.5, r * 0.9); g.lineTo(-r * 0.5, r * 0.9); g.quadraticCurveTo(-r * 0.8, 0, 0, -r * 1.5); g.closePath(); g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke(); g.fillStyle = '#b5127e'; g.fill(); g.restore();
}
/** Name and way to it, for a button and for the ear. */
export const say = (c: Coast, dist: (m: number) => string) => t('{name}: {course}, {dist}', { name: t(REGIONS[c.id].name), course: degrees(c.course), dist: dist(c.dist) });
