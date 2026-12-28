import { expect, it } from 'vitest';
import { driftOf } from '../src/sim/ice.ts';
import { bearAt, bears, colonies, guests, member, type Stand } from '../src/sim/polarLife.ts';
import { HARBOURS, REGION_IDS, setRegion, terrainHeight } from '../src/sim/world.ts';

const at = (): Stand => ({ x: 0, z: 0, h: 0, walked: 0, moving: 0 });
it('only the ice has bears and penguins, and never both', () => { for (const id of REGION_IDS) { setRegion(id); const c = colonies().map((q) => q.kind); if (!driftOf(id)) { expect(c.length + bears().length, id).toBe(0); continue; } if (id === 'arctic') { expect(new Set(c)).toEqual(new Set(['walrus'])); expect(bears().length).toBeGreaterThan(4); } else { expect(c.filter((q) => q === 'penguin').length).toBeGreaterThan(3); expect(c).toContain('king'); expect(bears().length).toBe(0); } } });
it('bears walk on dry land, forwards, at a bear\'s pace, and keep away from houses', () => {
  setRegion('arctic'); for (const r of bears()) { const a = at(), b = at(); let went = 0; for (let t = 0; t < 1500; t += 1) { bearAt(r, t, a); bearAt(r, t + 1, b); const d = Math.hypot(b.x - a.x, b.z - a.z); went += d; expect(terrainHeight(a.x, a.z)).toBeGreaterThan(0.2); expect(d).toBeLessThan(2.2); if (d > 0.9) expect(((b.x - a.x) * Math.sin(a.h) - (b.z - a.z) * Math.cos(a.h)) / d).toBeGreaterThan(0.6); for (const h of HARBOURS) expect(Math.hypot(a.x - h.x, a.z - h.z)).toBeGreaterThan(150); } expect(went).toBeGreaterThan(600); }
});
it('colonies stay ashore, walk to the water and jump nowhere', () => {
  for (const id of ['arctic', 'antarctic'] as const) { setRegion(id); for (const c of colonies()) for (let i = 0; i < c.n; i += 3) { const a = at(), b = at(); for (let t = 0; t < 700; t += 7) { member(c, i, t, a); member(c, i, t + 0.5, b); expect(Math.hypot(a.x - c.x, a.z - c.z), c.kind).toBeLessThan(c.r + c.way + 12); expect(terrainHeight(a.x, a.z), `${c.kind} ${i} at ${a.x | 0}, ${a.z | 0}`).toBeGreaterThan(-2.5); if (Math.hypot(a.x - b.x, a.z - b.z) > 4.5) throw new Error(`${c.kind} ${i} jumped at ${t}`); } } }
});
it('bears ride only on floes that carry them', () => { setRegion('arctic'); for (let k = 0; k < 4000; k++) { expect(guests(k * 7919, 12)).not.toBe(3); expect(guests(k * 7919, 2)).toBe(0); } setRegion('antarctic'); for (let k = 0; k < 4000; k++) expect(guests(k * 7919, 22)).not.toBe(3); });
