import { txt } from '../ui/lang.ts';
import { DEG, NoiseTile, TAU, bearingVec, clamp, lerp, mulberry, smooth, vecBearing, wrap } from './math.ts';
import { DRY, SKY, coverOf, fed, thermals, type Cumulus, type Thermal } from './cumuli.ts';
import { DepthMap, REGIONS, terrainHeight, type RegionId } from './world.ts';
import { EARTH } from './earth.ts';
import type { Front } from './glacier.ts';
import type { Realm } from './realm.ts';
import { REALMS } from './realms.ts';
import type { Wash } from './wash.ts';
import { WaveField } from './waves.ts';

export interface Weather {
  /** Mean wind at 10 m, m/s. */
  wind: number;
  gust: number;
  cloud: number;
  rain: number;
  /** Visibility in metres. */
  vis: number;
  storm: number;
  swell: number;
  /** Sand in the air, 0..1. */
  sand?: number;
  /** Falling and blowing snow, 0..1. */
  snow?: number;
}
export type WeatherId = 'light' | 'fair' | 'fresh' | 'squall' | 'gale' | 'sandstorm' | 'whiteout';
export const WEATHER: Record<WeatherId, Weather & { name: string; /** Only where a region asks for it. */ rare?: true }> = {
  light: { name: txt('Light airs'), wind: 3.6, gust: 0.22, cloud: 0.2, rain: 0, vis: 14000, storm: 0, swell: 0.15 },
  fair: { name: txt('Fair breeze'), wind: 6.4, gust: 0.24, cloud: 0.4, rain: 0, vis: 16000, storm: 0, swell: 0.25 },
  fresh: { name: txt('Fresh breeze'), wind: 9.6, gust: 0.27, cloud: 0.62, rain: 0, vis: 12000, storm: 0, swell: 0.45 },
  squall: { name: txt('Rain squalls'), wind: 11, gust: 0.42, cloud: 0.92, rain: 0.75, vis: 3800, storm: 0.35, swell: 0.6 },
  gale: { name: txt('Gale'), wind: 17.5, gust: 0.34, cloud: 1, rain: 1, vis: 2600, storm: 1, swell: 1.3 },
  sandstorm: { name: txt('Sandstorm'), wind: 14, gust: 0.4, cloud: 0.55, rain: 0, vis: 480, storm: 0, swell: 0.4, sand: 1, rare: true },
  whiteout: { name: txt('White-out'), wind: 12.5, gust: 0.3, cloud: 1, rain: 0, vis: 230, storm: 0, swell: 0.5, snow: 1, rare: true },
};

export interface EnvConfig {
  seed: number;
  /** Where to sail; Sweden when left out. */
  region?: RegionId;
  /** Fixed preset, or 'dynamic' for weather that develops over time. */
  weather: WeatherId | 'dynamic';
  /** Mean bearing the wind blows FROM, radians. */
  windFrom: number;
  hour: number;
  /** In-game hours per real second. */
  dayRate: number;
  /** The dark half of the year, where a region has one. */
  dark?: boolean;
}
/** Moving air at a height: east, up, south, and how much faster it rises at the starboard wing tip than in the middle. m/s. */
export interface Air { x: number; y: number; z: number; roll: number }
export interface WindSample { x: number; z: number; speed: number; from: number }
/** How far downwind a slope is felt that lifts the air, metres, and how much of it. */
const AHEAD = [[0, 0.55], [130, 0.3], [280, 0.15]] as const;
/** Anything whose rig takes wind from others. */
export interface Shadower { id: string; x: number; z: number; h: number; wx: number; wz: number; power: number }

const COMMON: WeatherId[] = ['fair', 'fresh', 'light', 'fair', 'squall', 'fair', 'fresh', 'gale', 'fresh', 'light'];
const DYN_LEN = 280;
/** Sand comes from inland, whatever wind blew before. */
export const SAND_FROM = 28 * DEG;
/** Is there such weather in a region? */
export const offered = (r: RegionId, w: WeatherId) => !WEATHER[w].rare || !!realm(r)?.weathers?.includes(w);
/** In the cold it snows. */
export const weatherName = (r: RegionId, w: WeatherId) => (realm(r)?.cold && w === 'squall' ? txt('Snow squalls') : WEATHER[w].name);
/** Has it a season without sun? */
export const hasDark = (r: RegionId) => realm(r)?.dark !== undefined;
/** What a sailing begins with, put right where a choice does not fit the region. */
export function settled(c: EnvConfig): EnvConfig { if (c.weather === 'dynamic' || !WEATHER[c.weather].rare) return c; if (!offered(c.region ?? 'sweden', c.weather)) c.weather = 'fair'; else if (c.weather === 'sandstorm') c.windFrom = SAND_FROM; return c; }
const realm = (r: RegionId) => (REALMS as Partial<Record<RegionId, Realm>>)[r];

/** Wind, waves, sky: a pure function of (config, t), so networked players share the same sea. */
export class Env {
  readonly cfg: EnvConfig;
  readonly gusts: NoiseTile;
  map: DepthMap;
  readonly waves: WaveField;
  t = 0;
  now: Weather;
  hour: number;
  /** Current mean direction, including the slow oscillation. */
  meanFrom: number;
  /** Glaciers that cold air pours down. */ private falls: Front[] = []; private readonly fell: [number, number, number] = [0, 0, 0];
  /** Displacement of the gust pattern on the water, and of the squares the clouds stand in. */
  driftX = 0; driftZ = 0; airX = 0; airZ = 0;
  /** Place on the water of the origin of the region's coordinates: both slide over each other on a crossing. `sx` is -1 after a pole. */
  ox = 0; oz = 0; sx = 1;
  /** On the way to another region: its climate, how much of it is felt already, and its frame turned round when a pole lies between. */
  next: { region: RegionId; k: number; turned: boolean } | null = null;
  /** Metres that clouds have been driven on by a time-lapse. */
  rushX = 0; rushZ = 0;
  shadowers: Shadower[] = [];
  /** Waves of passing ships. */
  wash: Wash | null = null;
  private readonly ph: number[];
  private readonly dir0: [number, number];

  constructor(cfg: EnvConfig, map = new DepthMap(cfg.windFrom)) {
    this.cfg = cfg;
    this.map = map; this.arrive();
    this.gusts = new NoiseTile(cfg.seed);
    this.waves = new WaveField(cfg.seed, cfg.windFrom);
    const r = mulberry(cfg.seed + 99);
    this.ph = [r() * TAU, r() * TAU, r() * TAU, r() * COMMON.length];
    this.dir0 = bearingVec(cfg.windFrom);
    this.now = { ...WEATHER.fair };
    this.hour = cfg.hour;
    this.meanFrom = cfg.windFrom;
    this.setTime(0);
  }

  private arrive() { const R = realm(this.map.region); this.falls = (R?.cold && R.ice?.fronts) || []; }
  /** Everything on the water has been moved by this much: the water goes with it. */
  slide(dx: number, dz: number) { this.ox -= this.sx * dx; this.oz -= this.sx * dz; this.waves.moor(this.ox, this.oz, this.sx); this.airX = this.driftX * SKY - this.ox; this.airZ = this.driftZ * SKY - this.oz; }
  /** From now on in the coordinates of another region, whose middle lies at `mid` in those of this one. */
  enter(map: DepthMap, mid: { x: number; z: number }, turned = false) {
    const from = this.map.region; this.map = map; this.cfg.region = map.region; this.cfg.hour += this.apart(from, map.region); this.arrive(); this.next = { region: from, k: 1 - (this.next?.k ?? 0.5), turned };
    this.ox += this.sx * mid.x; this.oz += this.sx * mid.z; if (turned) { this.sx = -this.sx; this.cfg.windFrom = wrap(this.cfg.windFrom + Math.PI); } this.waves.moor(this.ox, this.oz, this.sx); this.setTime(this.t);
  }
  /** How many hours later it is by the sun in region `b` than in `a`. */
  private apart(a: RegionId, b: RegionId) { return (wrap((EARTH[b].lon - EARTH[a].lon) * DEG) / TAU) * 24; }

  weatherAt(t: number): Weather {
    const w = this.over(this.map.region, t), n = this.next; if (!n || n.k <= 0) return w; const b = this.over(n.region, t), o = { ...w }; for (const k of ['wind', 'gust', 'cloud', 'rain', 'storm', 'swell'] as const) o[k] = lerp(w[k], b[k], n.k);
    o.vis = w.vis * (b.vis / w.vis) ** n.k; if (w.snow || b.snow) o.snow = lerp(w.snow ?? 0, b.snow ?? 0, n.k); if (w.sand || b.sand) o.sand = lerp(w.sand ?? 0, b.sand ?? 0, n.k); return o;
  }
  private over(r: RegionId, t: number): Weather {
    const w = this.forecast(r, t), breeze = realm(r)?.breeze; if (!breeze) return w; const calm = (1 - smooth(9.7, 13, w.wind)) * (1 - (w.sand ?? 0));
    return { ...w, wind: w.wind * lerp(1, breeze((((this.cfg.hour + t * this.cfg.dayRate) % 24) + 24) % 24), calm) };
  }
  private forecast(r: RegionId, t: number): Weather { const w = this.outlook(r, t); return realm(r)?.cold && w.rain ? { ...w, snow: Math.max(w.snow ?? 0, 0.85 * w.rain), rain: 0, vis: w.vis * 0.75 } : w; }
  private outlook(r: RegionId, t: number): Weather {
    if (this.cfg.weather !== 'dynamic') return WEATHER[offered(r, this.cfg.weather) ? this.cfg.weather : 'fair']; const DYN = realm(r)?.cycle ?? COMMON;
    const s = t / DYN_LEN + Math.floor(this.ph[3]);
    // Always begin a session in fair weather.
    const at = (i: number) => (i <= Math.floor(this.ph[3]) ? WEATHER.fair : WEATHER[DYN[i % DYN.length]]);
    const i = Math.floor(s), f = smooth(0.45, 1, s - i);
    const a = at(i), b = at(i + 1);
    const o = {} as Weather;
    for (const k of ['wind', 'gust', 'cloud', 'rain', 'vis', 'storm', 'swell'] as const) o[k] = lerp(a[k], b[k], f); if (a.snow || b.snow) { o.snow = lerp(a.snow ?? 0, b.snow ?? 0, f); o.vis = a.vis * (b.vis / a.vis) ** f; } if (a.sand || b.sand) { o.sand = lerp(a.sand ?? 0, b.sand ?? 0, f); o.vis = a.vis * (b.vis / a.vis) ** f; }
    return o;
  }

  setTime(t: number) {
    this.t = t;
    this.now = this.weatherAt(t);
    this.hour = (this.cfg.hour + t * this.cfg.dayRate) % 24; if (this.next) this.hour += this.next.k * this.apart(this.map.region, this.next.region); if (this.hour < 0 || this.hour >= 24) this.hour = ((this.hour % 24) + 24) % 24;
    // Oscillating shifts are what make windward legs tactical.
    const osc = 5.5 * Math.sin((t / 210) * TAU + this.ph[0]) + 3.5 * Math.sin((t / 83) * TAU + this.ph[1]);
    const slow = this.cfg.weather === 'dynamic' ? 16 * Math.sin((t / 1900) * TAU + this.ph[2]) - 16 * Math.sin(this.ph[2]) : 0;
    this.meanFrom = this.cfg.windFrom + (osc + slow) * DEG; if (this.now.sand) this.meanFrom += wrap(SAND_FROM - this.meanFrom) * smooth(0, 0.5, this.now.sand);
    this.driftX = -this.dir0[0] * 6.5 * t;
    this.driftZ = -this.dir0[1] * 6.5 * t;
    this.airX = this.driftX * SKY - this.ox; this.airZ = this.driftZ * SKY - this.oz;
    this.waves.update(t, this.now.wind, this.meanFrom, this.now.swell);
  }

  /** Relative gust strength, roughly -1..1. */
  gustAt(x: number, z: number) {
    x = this.sx * x + this.ox; z = this.sx * z + this.oz;
    const X = x - this.driftX, Z = z - this.driftZ;
    return 0.62 * this.gusts.sample(X / 1100, Z / 1100) + 0.38 * this.gusts.sample((x - this.driftX * 1.25) / 370 + 0.37, (z - this.driftZ * 1.25) / 370 + 0.11);
  }

  /** How far the wind is turned from the mean at a place. */
  private veer(x: number, z: number) { return this.gusts.sample((this.sx * x + this.ox - this.driftX * 0.8) / 1900 + 0.5, (this.sx * z + this.oz - this.driftZ * 0.8) / 1900) * 13 * DEG; }
  /** Wind at 10 m height. */
  wind(x: number, z: number, out: WindSample, selfId = ''): WindSample {
    const g = this.gustAt(x, z) * 1.5;
    let from = this.meanFrom + this.veer(x, z);
    from += this.map.windTurn(x, z, from);
    let v = this.now.wind * Math.max(0.25, 1 + this.now.gust * g);
    v *= 1 - this.map.windShadow(x, z, from); let fx = 0, fz = 0; if (this.falls.length) { const q = this.falling(x, z); fx = q[0]; fz = q[1]; }
    for (const s of this.shadowers) {
      if (s.id === selfId) continue;
      const dx = x - s.x, dz = z - s.z;
      const d = dx * s.wx + dz * s.wz;
      if (d < 0 || d > s.h * 14) continue;
      const lat = Math.abs(dx * -s.wz + dz * s.wx);
      const w = 0.3 * s.h + 0.11 * d;
      v *= 1 - 0.42 * s.power * Math.exp(-((lat / w) ** 2)) * Math.exp(-d / (5.5 * s.h));
    }
    const [ux, uz] = bearingVec(from);
    out.x = -ux * v; out.z = -uz * v; out.speed = v; out.from = wrap(from);
    if (fx || fz) { out.x += fx; out.z += fz; out.speed = Math.sqrt(out.x * out.x + out.z * out.z); if (out.speed > 0.05) out.from = wrap(vecBearing(-out.x, -out.z)); }
    return out;
  }

  /** Cold air falling off a glacier: it breaks out over the water in gusts and dies away two kilometres off. East, south, strength 0..1. */
  falling(x: number, z: number): [number, number, number] {
    const o = this.fell; o[0] = o[1] = o[2] = 0; for (const f of this.falls) {
      const dx = x - f.x, dz = z - f.z, a = dx * f.ux + dz * f.uz; if (a > 2100 || a < -1500) continue; const q = Math.abs(dz * f.ux - dx * f.uz), k = smooth(f.half * 1.15 + 0.15 * Math.max(0, a), f.half * 0.6, q) * smooth(2100, 300, a); if (k <= 0) continue;
      // Each gust is a front that runs out over the water.
      const s = this.t / 95 - a / 1150 + f.seed, g = smooth(0.05, 0.75, this.gusts.sample(s * 0.31 + 0.2, f.seed * 0.37 + q / 5200)) * (0.75 + 0.25 * this.gusts.sample(s * 2.3, 0.6)), v = (2.2 + 0.35 * this.now.wind) * k * (0.25 + 1.15 * g) * (f.shelf ? 0.6 : 1); o[0] += f.ux * v; o[1] += f.uz * v; o[2] = Math.max(o[2], k * g);
    }
    return o;
  }

  /**
   * Wind for whoever flies: stronger with height, its shadow behind hills only as deep as the hills, lifted where it runs up a slope,
   * rough in the lee, over rough water and under squalls. `ex`, `ez` point along the starboard wing. `out` is in m/s, `w` the level part of it.
   */
  air(x: number, h: number, z: number, out: Air, w: WindSample, ex = 0, ez = 0, soar = 0): Air {
    if (soar === 1) return this.lifting(x, h, z, out, w, ex, ez); const now = this.now, g = this.gustAt(x, z) * 1.5, turn = this.map.windTurn(x, z, this.meanFrom), low = Math.exp(-h / 120), from = this.meanFrom + this.veer(x, z) + turn * low;
    const sx = Math.sin(from), sz = -Math.cos(from); let hill = 0; if (h < 600) for (const d of [60, 180, 420]) hill = Math.max(hill, terrainHeight(x + sx * d, z + sz * d));
    const under = h < 600 ? 1 - smooth(0.7 * hill, 1.5 * hill + 25, h) : 0, shade = under > 0 ? this.map.windShadow(x, z, from) * under : 0, tall = Math.pow(clamp(h, 1, 400) / 10, 0.12);
    const v = now.wind * tall * Math.max(0.25, 1 + now.gust * g * (0.45 + 0.55 * Math.exp(-h / 250))) * (1 - shade);
    // Eddies drift along with the wind; the smallest are a few wing spans long.
    const rough = v * (0.035 + 0.05 * Math.exp(-h / 90)) + now.wind * (0.32 * shade + 0.1 * now.rain * now.gust * 2 * (1 - smooth(500, 1300, h))), X = this.sx * x + this.ox + sx * now.wind * this.t, Z = this.sx * z + this.oz + sz * now.wind * this.t, n = (dx: number, k: number, s: number) => this.gusts.sample((X + ex * dx) / k + s, (Z + ez * dx) / k + h / k + s * 0.7), up = (dx: number) => (n(dx, 900, 0.13) + 0.6 * n(dx, 310, 0.57)) * rough;
    // Air has to follow the ground: up the weather side of a hill, down the lee side.
    let rise = 0; if (h < 500 && hill + terrainHeight(x, z) > 2) { const e = 45, q = Math.exp(-Math.max(0, h - Math.max(0, terrainHeight(x, z))) / 90), a = Math.max(0, terrainHeight(x - sx * e, z - sz * e)), b = Math.max(0, terrainHeight(x + sx * e, z + sz * e)); rise = clamp((a - b) / (2 * e), -0.5, 0.5) * now.wind * tall * q * 0.7; }
    const s = up(6), p = up(-6), side = n(0, 640, 0.31) * rough, along = n(0, 780, 0.83) * rough; out.y = clamp((s + p) / 2 + rise, -9, 9) * smooth(0, 14, h); out.roll = ((s - p) / 2) * smooth(0, 14, h); if (soar) out.y += this.thermal(x, h, z).up * soar;
    out.x = -sx * (v + along) - sz * side; out.z = -sz * (v + along) + sx * side; if (this.falls.length && h < 400) { const q = this.falling(x, z), k = Math.exp(-h / 110); out.x += q[0] * k; out.z += q[1] * k; out.y -= 0.12 * Math.hypot(q[0], q[1]) * k * smooth(4, 40, h); } w.x = out.x; w.z = out.z; w.speed = Math.sqrt(out.x * out.x + out.z * out.z); w.from = w.speed > 0.05 ? vecBearing(-out.x, -out.z) : wrap(from); if (w.from > Math.PI) w.from -= TAU; return out;
  }

  private readonly warm: Thermal = { up: 0, inside: 0 }; private heat = 0; private heated = -1; private readonly dry = (x: number, z: number) => smooth(-1.5, 1.5, this.map.known(x, z));
  /** Rising and sinking air under and between the clouds: by day, over land, in fair weather. */
  thermal(x: number, h: number, z: number, above = h): Thermal {
    this.heating(); const dry = realm(this.map.region)?.dry, cover = coverOf(this.now.cloud), o = thermals(x, h, above, z, this.airX, this.airZ, -this.sx * this.dir0[0] * 6.5 * SKY, -this.sx * this.dir0[1] * 6.5 * SKY, dry ? Math.max(DRY, cover) : cover, this.heat, this.dry, this.warm, this.t); if (dry) o.up *= dry; return o;
  }
  /** How strongly the sun warms the ground, 0..1. */
  heating() {
    if (this.heated !== this.t) { this.heated = this.t; const n = this.now; this.heat = smooth(0.12, 0.6, this.sun().y) * (1 - smooth(0.04, 0.25, n.rain)) * (1 - smooth(12, 17, n.wind)) * (1 - (n.sand ?? 0)); }
    return this.heat;
  }
  /** How well a cloud is fed by the land it came over. */
  feeds(c: Cumulus) { return fed(c, -this.sx * this.dir0[0] * 6.5 * SKY, -this.sx * this.dir0[1] * 6.5 * SKY, this.dry); }
  /**
   * The same air for a glider, who lives on it: heights count from the ground below, a slope lifts as far up as it is tall and out in front of it,
   * and the air under a cloud travels with the cloud.
   */
  private lifting(x: number, h: number, z: number, out: Air, w: WindSample, ex: number, ez: number): Air {
    const now = this.now, m = this.map, land = (a: number, b: number) => Math.max(0, m.known(a, b)), up = Math.max(0, h - land(x, z)), g = this.gustAt(x, z) * 1.5, turn = m.windTurn(x, z, this.meanFrom), low = Math.exp(-up / 120), from = this.meanFrom + this.veer(x, z) + turn * low;
    const sx = Math.sin(from), sz = -Math.cos(from), here = land(x, z); let hill = 0, crest = 0; for (const d of [60, 180, 420]) { hill = Math.max(hill, land(x + sx * d, z + sz * d) - here); crest = Math.max(crest, land(x - sx * d, z - sz * d)); }
    const under = hill > 0 ? 1 - smooth(0.7 * hill, 1.5 * hill + 25, up) : 0, shade = under * smooth(4, 60, hill) * 0.6, tall = Math.pow(clamp(up, 1, 400) / 10, 0.12), v = now.wind * tall * Math.max(0.25, 1 + now.gust * g * (0.45 + 0.55 * Math.exp(-up / 250))) * (1 - shade);
    const rough = v * (0.03 + 0.045 * Math.exp(-up / 90)) + now.wind * (0.3 * shade + 0.1 * now.rain * now.gust * 2 * (1 - smooth(500, 1300, h))), X = this.sx * x + this.ox + sx * now.wind * this.t, Z = this.sx * z + this.oz + sz * now.wind * this.t, n = (dx: number, k: number, s: number) => this.gusts.sample((X + ex * dx) / k + s, (Z + ez * dx) / k + h / k + s * 0.7), bump = (dx: number) => (n(dx, 900, 0.13) + 0.6 * n(dx, 310, 0.57)) * rough;
    let slope = 0; for (const [d, k] of AHEAD) slope += k * clamp((land(x - sx * (d + 70), z - sz * (d + 70)) - land(x - sx * (d - 70), z - sz * (d - 70))) / 140, -0.6, 0.6); const over = Math.max(0, h - Math.max(crest, here)), rise = slope * now.wind * tall * Math.exp(-over / (70 + 0.35 * Math.max(0, crest)));
    const t = this.thermal(x, h, z, up), base = clamp(rise, -4, 6) + t.up, s = bump(8), p = bump(-8), e = 25, tilt = (this.thermal(x + ex * e, h, z + ez * e, up).up - this.thermal(x - ex * e, h, z - ez * e, up).up) * (9 / (2 * e)), inside = this.thermal(x, h, z, up).inside, f = smooth(0, 14, up);
    out.y = clamp((s + p) / 2 + base, -9, 9) * f; out.roll = ((s - p) / 2 + tilt) * f; const side = n(0, 640, 0.31) * rough, along = n(0, 780, 0.83) * rough, go = 6.5 * SKY, j = inside * 0.9;
    out.x = lerp(-sx * (v + along) - sz * side, -this.sx * this.dir0[0] * go, j); out.z = lerp(-sz * (v + along) + sx * side, -this.sx * this.dir0[1] * go, j); w.x = out.x; w.z = out.z; w.speed = Math.sqrt(out.x * out.x + out.z * out.z); w.from = w.speed > 0.05 ? vecBearing(-out.x, -out.z) : wrap(from); if (w.from > Math.PI) w.from -= TAU; return out;
  }

  /** Sun direction (towards the sun) and altitude-derived daylight 0..1. */
  sun() {
    const n = this.next, h = this.hour; if (!n || n.k <= 0) return this.sunOver(this.map.region, h); const d = this.apart(this.map.region, n.region), a = this.sunOver(this.map.region, h - n.k * d), b = this.sunOver(n.region, h + (1 - n.k) * d), f = (n.turned ? -1 : 1) * n.k;
    const x = a.x * (1 - n.k) + b.x * f, y = lerp(a.y, b.y, n.k), z = a.z * (1 - n.k) + b.z * f, l = Math.hypot(x, y, z) || 1; return { x: x / l, y: y / l, z: z / l, day: clamp(smooth(-0.1, 0.22, y / l), 0, 1) };
  }
  private sunOver(r: RegionId, hour: number) {
    const place = REGIONS[r].sun;
    if (place) {
      const [lat, dec] = [place[0] * DEG, ((this.cfg.dark && realm(r)?.dark) || place[1]) * DEG], H = ((hour - place[2]) / 24) * TAU, y = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H);
      const x = -Math.cos(dec) * Math.sin(H), n = Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.cos(H) * Math.sin(lat); return { x, y, z: -n, day: clamp(smooth(-0.1, 0.22, y), 0, 1) };
    }
    // Nordic summer: sunrise about 05, noon at 13, sunset about 21.
    const d = ((((hour % 24) + 24) % 24 - 13 + 36) % 24) - 12;
    const alt = Math.cos((d / 16) * Math.PI) * 50 * DEG + 2 * DEG;
    const az = (d / 12) * Math.PI + Math.PI;
    const [bx, bz] = bearingVec(az);
    const c = Math.cos(alt);
    return { x: bx * c, y: Math.sin(alt), z: bz * c, day: clamp(smooth(-0.1, 0.22, Math.sin(alt)), 0, 1) };
  }
}
