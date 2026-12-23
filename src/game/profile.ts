import { REGIONS, REGION_IDS, type RegionId } from '../sim/world.ts';
import { cleanUnits, noUnits, type Units } from '../ui/units.ts';
import { BOAT_IDS, noUpgrades, type BoatId, type Upgrades } from '../sim/boats.ts';

export interface Settings {
  units: Units;
  autoTrim: boolean; autoHike: boolean; trimHints: boolean;
  /** Way round the course drawn on the water during a race. */
  guide: boolean;
  /** `simple`: push towards where you want to go. `real`: you move the tiller, which turns the boat the other way, or the wheel. */
  steering: 'simple' | 'real';
  /** Rudder stays where you leave it instead of centring. */
  holdHelm: boolean;
  quality: 'auto' | 'low' | 'high'; sound: boolean;
  /** VHF radio in rooms with friends; volume 0 to 3. */
  radio: boolean; radioVolume: number;
}
export interface Profile {
  name: string; color: string; credits: number; boat: BoatId; region: RegionId;
  upgrades: Record<BoatId, Upgrades>;
  found: number[]; visited: string[];
  races: number; wins: number;
  settings: Settings;
}
const KEY = 'windward.profile.v1';
export const COLORS = ['#c8202c', '#1f5fbf', '#138a4b', '#e39a12', '#7a3fa8', '#0f8f9c', '#e0567a', '#2b2f36'];

const fresh = (): Profile => ({
  name: '', color: COLORS[1], credits: 400, boat: 'laser', region: 'sweden',
  upgrades: Object.fromEntries(BOAT_IDS.map((b) => [b, noUpgrades()])) as Record<BoatId, Upgrades>,
  found: [], visited: REGION_IDS.map((r) => REGIONS[r].harbours[0][0]), races: 0, wins: 0,
  settings: { units: noUnits(), autoTrim: false, autoHike: true, trimHints: true, guide: false, steering: 'simple', holdHelm: false, quality: 'auto', sound: true, radio: true, radioVolume: 2 },
});

export function loadProfile(): Profile {
  const p = fresh();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Profile> | null;
    if (raw) {
      Object.assign(p, raw, { settings: { ...p.settings, ...raw.settings }, upgrades: { ...p.upgrades, ...raw.upgrades } });
      for (const b of BOAT_IDS) p.upgrades[b] = cleanUpgrades(p.upgrades[b]);
      p.settings.units = cleanUnits(p.settings.units);
      if (!BOAT_IDS.includes(p.boat)) p.boat = 'laser';
      if (!REGION_IDS.includes(p.region)) p.region = 'sweden';
    }
  } catch { /* corrupt or blocked storage: start fresh */ }
  return p;
}
export function saveProfile(p: Profile) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode */ }
}
export function cleanUpgrades(u: unknown): Upgrades {
  const o = noUpgrades(), r = (u ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(o) as (keyof Upgrades)[]) { const v = Math.round(Number(r[k])); o[k] = v >= 0 && v <= 3 ? v : 0; }
  return o;
}
