import { REGIONS, REGION_IDS, type RegionId } from '../sim/world.ts';
import { USUAL, levelOf } from '../sim/coastguard.ts';
import { cleanUnits, noUnits, type Units } from '../ui/units.ts';
import { cleanSpeeds, type Speeds } from './speeds.ts';
import { t, type Lang } from '../ui/lang.ts';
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
  /** Aircraft: up on the pad lifts the nose, instead of down as on a real stick. */
  upIsUp: boolean;
  /** Motor glider: the tone of the variometer. */
  vario: boolean;
  quality: 'auto' | 'low' | 'high'; sound: boolean;
  /** Heard even when an iPhone is in silent mode; stops the music of other apps. */
  loud: boolean;
  /** VHF radio in rooms with friends; volume 0 to 3. */
  radio: boolean; radioVolume: number;
  /** Hold the screen awake while sailing. */
  keepAwake: boolean;
  /** Be seen by strangers who explore the same waters, and see them. Null until asked. */
  openWater: boolean | null;
  /** Missions: a cross where a package thrown now would come down. */
  aim: boolean;
  /** Missions: how keen the coastguard is, 0 to 2. */
  guard: number;
  /** Language of the texts; null follows the browser. */
  lang: Lang | null;
}
export interface Profile {
  id: string; name: string; color: string; credits: number; boat: BoatId; region: RegionId;
  upgrades: Record<BoatId, Upgrades>;
  found: number[]; visited: string[];
  races: number; wins: number;
  /** Best on the 3 km speed course, by aircraft. */
  speeds: Speeds;
  /** Regions reached over the sea; the voyage under way, with the metres it has made good to the east; and times round the world. */
  shores: RegionId[]; trip: { at: RegionId; east: number } | null; rounds: number;
  settings: Settings;
}
const OLD = 'windward.profile.v1', KEY = 'windward.profiles.v2', MAX_PROFILES = 8;
export const COLORS = ['#c8202c', '#1f5fbf', '#138a4b', '#e39a12', '#7a3fa8', '#0f8f9c', '#e0567a', '#2b2f36'];
const newId = () => Math.random().toString(36).slice(2, 10);

export const freshProfile = (name = '', color = COLORS[1]): Profile => ({
  id: newId(), name, color, credits: 400, boat: 'laser', region: 'sweden',
  upgrades: Object.fromEntries(BOAT_IDS.map((b) => [b, noUpgrades()])) as Record<BoatId, Upgrades>,
  found: [], visited: REGION_IDS.map((r) => REGIONS[r].harbours[0][0]), races: 0, wins: 0, speeds: {}, shores: [], trip: null, rounds: 0,
  settings: { units: noUnits(), autoTrim: false, autoHike: true, trimHints: true, guide: false, steering: 'simple', holdHelm: false, upIsUp: false, vario: true, quality: 'auto', sound: true, loud: false, radio: true, radioVolume: 2, keepAwake: true, openWater: null, aim: false, guard: USUAL, lang: null },
});

/** Anything stored becomes a complete, valid profile; unknown or broken parts fall back to defaults. */
export function cleanProfile(raw: unknown): Profile {
  const p = freshProfile(), r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Profile>;
  Object.assign(p, r, { settings: { ...p.settings, ...(r.settings ?? {}) }, upgrades: { ...p.upgrades, ...(r.upgrades ?? {}) } });
  for (const b of BOAT_IDS) p.upgrades[b] = cleanUpgrades(p.upgrades[b]);
  p.settings.units = cleanUnits(p.settings.units); if (typeof p.settings.openWater !== 'boolean') p.settings.openWater = null; p.settings.guard = levelOf(p.settings.guard); if (p.settings.lang !== 'en' && p.settings.lang !== 'de') p.settings.lang = null;
  if (!BOAT_IDS.includes(p.boat)) p.boat = 'laser';
  if (!REGION_IDS.includes(p.region)) p.region = 'sweden';
  p.id = typeof r.id === 'string' && r.id ? r.id.slice(0, 24) : newId(); p.name = typeof p.name === 'string' ? p.name.slice(0, 16) : '';
  if (!COLORS.includes(p.color) && !/^#[0-9a-f]{6}$/i.test(String(p.color))) p.color = COLORS[1];
  for (const k of ['credits', 'races', 'wins', 'rounds'] as const) if (!Number.isFinite(p[k]) || p[k] < 0) p[k] = k === 'credits' ? 400 : 0;
  p.shores = Array.isArray(p.shores) ? [...new Set(p.shores.filter((q) => REGION_IDS.includes(q)))] : []; if (!p.trip || !REGION_IDS.includes(p.trip.at) || !Number.isFinite(p.trip.east)) p.trip = null;
  p.speeds = cleanSpeeds(p.speeds); if (!Array.isArray(p.found)) p.found = []; if (!Array.isArray(p.visited)) p.visited = freshProfile().visited;
  return p;
}

type Disk = Pick<Storage, 'getItem' | 'setItem'>;
const disk = (): Disk | null => { try { return localStorage; } catch { return null; } };
const read = (d: Disk | null, key: string): unknown => { try { return JSON.parse(d?.getItem(key) ?? 'null'); } catch { return null; } };

/**
 * All players of this device, in localStorage (cookies hold 4 KB and travel with every request).
 * `live` is the one object everything else holds on to; switching copies the chosen profile into it.
 */
export class Profiles {
  readonly live: Profile; private list: Profile[]; private readonly disk: Disk | null;
  constructor(d: Disk | null = disk()) {
    this.disk = d;
    const v2 = read(d, KEY) as { active?: string; list?: unknown[] } | null;
    let list = Array.isArray(v2?.list) ? v2.list.slice(0, MAX_PROFILES).map(cleanProfile) : [];
    // The single profile of earlier versions becomes the first one; its own key stays as a backup.
    if (!list.length) { const old = read(d, OLD); list = [old ? cleanProfile(old) : freshProfile()]; }
    const seen = new Set<string>(); for (const p of list) { while (seen.has(p.id)) p.id = newId(); seen.add(p.id); }
    this.list = list; this.live = structuredClone(list.find((p) => p.id === v2?.active) ?? list[0]);
  }
  /** All profiles, the live one up to date. */
  get all(): readonly Profile[] { return this.list.map((p) => (p.id === this.live.id ? this.live : p)); }
  get full() { return this.list.length >= MAX_PROFILES; }
  save() {
    this.list = this.all.map((p) => (p === this.live ? structuredClone(this.live) : p));
    try { this.disk?.setItem(KEY, JSON.stringify({ v: 2, active: this.live.id, list: this.list })); } catch { /* private mode or full */ }
  }
  private take(p: Profile) { this.save(); for (const k of Object.keys(this.live)) delete (this.live as unknown as Record<string, unknown>)[k]; Object.assign(this.live, structuredClone(p)); this.save(); }
  select(id: string) { const p = this.list.find((q) => q.id === id); if (p && id !== this.live.id) this.take(p); }
  create(name: string): Profile {
    if (this.full) throw new Error(t('Up to {n} profiles fit on one device.', { n: MAX_PROFILES }));
    const p = freshProfile(name.trim().slice(0, 16) || t('Sailor'), COLORS[this.list.length % COLORS.length]); this.list.push(p); this.take(p); return this.live;
  }
  rename(id: string, name: string) { const p = this.all.find((q) => q.id === id); if (p) { p.name = name.trim().slice(0, 16) || t('Sailor'); this.save(); } }
  /** The last profile cannot go; deleting the live one switches to the first of the others. */
  remove(id: string) {
    if (this.list.length < 2) return;
    if (id === this.live.id) { const next = this.list.find((q) => q.id !== id)!; this.list = this.list.filter((q) => q.id !== id); this.take(next); }
    else { this.list = this.list.filter((q) => q.id !== id); this.save(); }
  }
}

export function cleanUpgrades(u: unknown): Upgrades {
  const o = noUpgrades(), r = (u ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(o) as (keyof Upgrades)[]) { const v = Math.round(Number(r[k])); o[k] = v >= 0 && v <= 3 ? v : 0; }
  return o;
}
