import { describe, expect, it } from 'vitest';
import { assign, cleanMember, common, earlier, type RoomRules, type StartInfo } from '../src/net/room.ts';
import { REALMS, type RealmId } from '../src/sim/realms.ts';
import { REGIONS, REGION_IDS } from '../src/sim/world.ts';

const NEW = Object.keys(REALMS) as RealmId[];

describe('regions that older versions do not have', () => {
  it('come after the six that every version knows, in an order that never changes', () => { expect(REGION_IDS).toEqual(['sweden', 'norway', 'denmark', 'caribbean', 'mediterranean', 'schlei', 'arctic', 'antarctic', 'desert']); });
  it('are given up for the whole room as soon as one of them is there', () => {
    const now = cleanMember({ boat: 'laser', lands: REGION_IDS.length, fly: 1, soar: 1, swift: 1 }, 'a'), old = cleanMember({ boat: 'laser', fly: 1, soar: 1, swift: 1 }, 'b'), info = (region: string, entries = [now, old]) => ({ mode: 'cruise', env: { region, seed: 1 }, race: null, oneDesign: false, boat: null, at: 0, entries }) as unknown as StartInfo;
    for (const id of NEW) {
      const q = REALMS[id].stead; expect(REGION_IDS.indexOf(q)).toBeLessThan(6); expect(common(id, [now, now])).toBe(id); expect(common(id, [now, old])).toBe(q); expect(assign(info(id)).env.region).toBe(q); expect(assign(info(id, [now])).env.region).toBe(id);
      const odd = REALMS[id].weathers?.[0]; if (odd) { const i = info(id); i.env.weather = odd; expect(assign(i).env.weather).toBe('fair'); expect(assign({ ...i, entries: [now] }).env.weather).toBe(odd); }
      // Somebody of an older version may only be aboard with others and not among the skippers.
      expect(assign(info(id, [now]), [now, old]).env.region).toBe(q);
      const m = earlier({ k: 'members', list: [now, old], rules: { region: id, boat: null } as RoomRules }, old); expect(m.k === 'members' && m.rules.region).toBe(q);
    }
    for (const id of REGION_IDS.slice(0, 6)) expect(common(id, [now, old])).toBe(id);
  });
});
describe('names', () => {
  it('of places are never used twice: the profile remembers them without their region', () => { const l = REGION_IDS.flatMap((r) => [...REGIONS[r].harbours, ...REGIONS[r].lights].map((q) => q[0])); expect(l.filter((n, i) => l.indexOf(n) !== i)).toEqual([]); });
});
