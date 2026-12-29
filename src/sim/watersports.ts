import type { BoatSim } from './boat.ts';
import { DEG, clamp, mulberry, smooth } from './math.ts';
import { each } from './realms.ts';
import type { Wash } from './wash.ts';
import type { Env, Weather } from './weather.ts';
import { REGION, type RegionId } from './world.ts';

/** A motor boat towing a skier, a few windsurfers together, one or two jet skis. */
export type SportKind = 'ski' | 'surf' | 'jet';
export interface Water { kind: SportKind; /** Middle of the water they use. */ x: number; z: number; /** Along the beach, degrees, and the room they take that way and across. Windsurfers turn with the wind inside a circle of `len`. */ dir: number; len: number; wide: number; /** Share of the time somebody is out there, in weather that suits. */ chance: number }

/** Where, and how often. Small fleets off the beaches, clear of the fairways. */
export const WATERS: Partial<Record<RegionId, Water[]>> = {
  sweden: [
    { kind: 'ski', x: -2100, z: -1740, dir: 140, len: 460, wide: 90, chance: 0.4 }, { kind: 'surf', x: -1620, z: -360, dir: 0, len: 260, wide: 0, chance: 0.5 },
    { kind: 'jet', x: -2700, z: -360, dir: 80, len: 300, wide: 90, chance: 0.3 }, { kind: 'surf', x: -120, z: 2400, dir: 0, len: 260, wide: 0, chance: 0.45 },
  ],
  norway: [{ kind: 'surf', x: -2220, z: 720, dir: 0, len: 260, wide: 0, chance: 0.35 }, { kind: 'ski', x: 1800, z: -720, dir: 0, len: 460, wide: 90, chance: 0.3 }, { kind: 'jet', x: -1440, z: 2040, dir: 20, len: 300, wide: 90, chance: 0.2 }],
  denmark: [
    { kind: 'surf', x: 3660, z: 3240, dir: 0, len: 260, wide: 0, chance: 0.6 }, { kind: 'surf', x: -2280, z: -1620, dir: 0, len: 260, wide: 0, chance: 0.5 },
    { kind: 'ski', x: -600, z: 2880, dir: 100, len: 460, wide: 90, chance: 0.35 }, { kind: 'jet', x: -2340, z: -420, dir: 140, len: 300, wide: 90, chance: 0.3 },
  ],
  caribbean: [
    { kind: 'jet', x: -420, z: 3480, dir: 0, len: 300, wide: 90, chance: 0.5 }, { kind: 'ski', x: -2040, z: -1140, dir: 0, len: 460, wide: 90, chance: 0.45 }, { kind: 'surf', x: 1800, z: -2160, dir: 0, len: 260, wide: 0, chance: 0.55 },
    { kind: 'surf', x: -1440, z: 2220, dir: 0, len: 260, wide: 0, chance: 0.45 }, { kind: 'jet', x: 2700, z: 1380, dir: 60, len: 300, wide: 90, chance: 0.4 },
  ],
  mediterranean: [
    { kind: 'ski', x: -180, z: -1800, dir: 140, len: 460, wide: 90, chance: 0.5 }, { kind: 'jet', x: -3360, z: 2340, dir: 20, len: 300, wide: 90, chance: 0.5 },
    { kind: 'surf', x: 2220, z: 2040, dir: 0, len: 260, wide: 0, chance: 0.45 }, { kind: 'jet', x: 960, z: 4200, dir: 120, len: 300, wide: 90, chance: 0.4 },
  ],
  ...each('waters'),
};

/** Weather each of them goes out in: wind in m/s from, to, and the most rain. */
const FAIR: Record<SportKind, [number, number]> = { ski: [0, 7.5], jet: [0, 10.5], surf: [5, 14.5] };
/** Half length and half beam, metres. */
export const SIZE = { ski: [3.2, 1.25], skier: [0.9, 0.3], surf: [1.25, 0.35], jet: [1.6, 0.6] } as const;
export type RiderKind = keyof typeof SIZE;
/** One outing lasts this long, then the water may change hands. */
const SLOT = 540, STEP = 2, ROPE = 17;
/** Boats get this much room, and evasion starts this far off. */
const ROOM = 30, SEEN = 110, SIGHT = 600;

/** Closed track, a point every STEP metres. */
class Loop {
  readonly p: Float32Array; readonly n: number;
  constructor(at: (u: number) => [number, number], k = 1500) {
    const raw: [number, number][] = Array.from({ length: k }, (_, i) => at(i / k)), d = [0]; for (let i = 0; i < k; i++) { const a = raw[i], b = raw[(i + 1) % k]; d.push(d[i] + Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2)); }
    this.n = Math.round(d[k] / STEP); this.p = new Float32Array(this.n * 2); let j = 0; for (let i = 0; i < this.n; i++) { const s = (i / this.n) * d[k]; while (d[j + 1] < s) j++; const f = (s - d[j]) / (d[j + 1] - d[j] || 1), a = raw[j], b = raw[(j + 1) % k]; this.p[i * 2] = a[0] + (b[0] - a[0]) * f; this.p[i * 2 + 1] = a[1] + (b[1] - a[1]) * f; }
  }
  get length() { return this.n * STEP; }
  at(s: number, o: Float32Array) { const n = this.n, q = (((s / STEP) % n) + n) % n, i = q | 0, j = (i + 1) % n, f = q - i, p = this.p; o[0] = p[i * 2] + (p[j * 2] - p[i * 2]) * f; o[1] = p[i * 2 + 1] + (p[j * 2 + 1] - p[i * 2 + 1]) * f; return o; }
}
/** Two straights and two bends, optionally weaving. Middle at 0, x along. */
const track = (len: number, wide: number, weave: number) => new Loop((u) => {
  const r = wide / 2, l = Math.max(1, len - wide), P = 2 * l + Math.PI * wide; let s = u * P, x: number, y: number, nx: number, ny: number;
  if (s < l) { x = s - l / 2; y = -r; nx = 0; ny = -1; } else if ((s -= l) < Math.PI * r) { const a = s / r; nx = Math.sin(a); ny = -Math.cos(a); x = l / 2 + r * nx; y = r * ny; } else if ((s -= Math.PI * r) < l) { x = l / 2 - s; y = r; nx = 0; ny = 1; } else { const a = (s - l) / r; nx = -Math.sin(a); ny = Math.cos(a); x = -l / 2 + r * nx; y = r * ny; }
  const w = weave * (Math.sin(u * Math.PI * 2 * 5) * 0.6 + Math.sin(u * Math.PI * 2 * 3 + 1) * 0.4) - Math.abs(weave); return [x + nx * w, y + ny * w];
});
/** Out and back across the wind, gaining a little height on every reach and giving it away in the gybes. y is downwind. */
const reach = (len: number) => { const r = 13, l = len - 2 * r; return new Loop((u) => { const h = u < 0.5 ? u * 2 : u * 2 - 1, sg = u < 0.5 ? 1 : -1, a = 0.72; if (h < a) { const q = h / a; return [sg * (q - 0.5) * l, r * (1 - 2 * smooth(0, 1, q))]; } const g = ((h - a) / (1 - a)) * Math.PI; return [sg * (l / 2 + r * Math.sin(g)), -r * Math.cos(g)]; }); };

const A = new Float32Array(2), B = new Float32Array(2);

export class Rider {
  readonly kind: RiderKind; readonly look: number; x = 0; z = 0; hx = 1; hz = 0; v = 0;
  /** Lean to starboard, radians: into the bend. */
  lean = 0;
  ox = 0; oz = 0; fresh = true;
  readonly phase: number;
  constructor(kind: RiderKind, look: number, phase: number) { this.kind = kind; this.look = look; this.phase = phase; }
}

/** One stretch of water and whoever is on it. */
export class Party {
  readonly w: Water; readonly riders: Rider[] = []; out = false; private readonly loop: Loop; private readonly seed: number; private slot = -1; private going = false; private c = 1; private s = 0; private speed = 8; private began = false;
  constructor(w: Water, seed: number) {
    this.w = w; this.seed = seed; const r = mulberry(seed); this.loop = w.kind === 'surf' ? reach(w.len) : track(w.len, w.wide, w.kind === 'jet' ? w.wide * 0.16 : 0); const L = this.loop.length;
    if (w.kind === 'ski') this.riders.push(new Rider('ski', Math.floor(r() * 3), 0), new Rider('skier', Math.floor(r() * 3), 0));
    else { const n = w.kind === 'surf' ? 2 + Math.floor(r() * 2) : 1 + Math.floor(r() * 2); for (let i = 0; i < n; i++) this.riders.push(new Rider(w.kind, i + Math.floor(r() * 3), (L * (i + 0.25 * r())) / n)); }
  }
  /** Is anybody out during this slot? Decided by seed, clock and forecast alone. */
  private wants(slot: number, env: Env): boolean {
    if (mulberry(this.seed + slot * 7919)() > this.w.chance) return false; const [lo, hi] = FAIR[this.w.kind], h = (env.cfg.hour + (slot + 0.5) * SLOT * env.cfg.dayRate) % 24; if (h < 8.5 || h > 19.5) return false;
    for (let i = 0; i <= 2; i++) { const q: Weather = env.weatherAt((slot + i / 2) * SLOT); if (q.wind < lo || q.wind > hi || q.rain > 0.3 || q.vis < 3000) return false; } return true;
  }
  update(env: Env, dt: number, boats: readonly BoatSim[]) {
    const t = env.t, w = this.w, slot = Math.floor(t / SLOT); if (slot !== this.slot) { this.slot = slot; this.going = this.wants(slot, env); }
    // Nobody comes or goes while a boat is near enough to see it happen.
    if (this.out !== this.going) { let far = true; if (this.began) for (const b of boats) if ((b.x - w.x) ** 2 + (b.z - w.z) ** 2 < (SIGHT + w.len / 2) ** 2) far = false; if (far) { this.out = this.going; for (const r of this.riders) r.fresh = true; if (this.out) this.lay(env, slot); } } this.began = true;
    if (!this.out) return;
    for (const r of this.riders) {
      const s = r.phase + this.speed * t, tow = r.kind === 'skier' ? ROPE + 3 : 0; this.loop.at(s - tow, A); this.loop.at(s - tow + 1.5, B); let tx = B[0] - A[0], tz = B[1] - A[1], n = 1 / (Math.sqrt(tx * tx + tz * tz) || 1); tx *= n; tz *= n;
      let x = A[0], z = A[1], roll = 0; if (tow) { const q = (t * Math.PI * 2) / 8.5, y = 5.5 * Math.sin(q), d = (5.5 * Math.cos(q) * Math.PI * 2) / 8.5 / this.speed; x -= tz * y; z += tx * y; const a = tx, b = tz; tx = a - b * d; tz = b + a * d; n = 1 / Math.sqrt(tx * tx + tz * tz); tx *= n; tz *= n; roll = -Math.sin(q) * 0.42; }
      else { this.loop.at(s + 8, B); const ex = B[0] - A[0], ez = B[1] - A[1], k = (2 * (tx * ez - tz * ex)) / (ex * ex + ez * ez || 1); roll = Math.atan((k * this.speed * this.speed) / 9.81); }
      const bx = w.x + x * this.c - z * this.s, bz = w.z + x * this.s + z * this.c, hx = tx * this.c - tz * this.s, hz = tx * this.s + tz * this.c;
      // Room for every boat: whoever comes close is passed in a wide curve. All devices see the same boats, so all see the same curve.
      let ox = 0, oz = 0; for (const b of boats) { const dx = bx - b.x, dz = bz - b.z, d = Math.sqrt(dx * dx + dz * dz); if (d > SEEN) continue; const push = (ROOM + b.spec.hull.loa / 2) * (1 - d / SEEN), side = d > 1 ? 1 / d : 0; ox += (side ? dx * side : -hz) * push; oz += (side ? dz * side : hx) * push; }
      if (r.fresh) { r.ox = ox; r.oz = oz; } else { const f = 1 - Math.exp(-dt / 0.9); let ex = (ox - r.ox) * f, ez = (oz - r.oz) * f; const m = Math.sqrt(ex * ex + ez * ez), top = this.speed * 0.7 * dt; if (m > top) { ex *= top / m; ez *= top / m; } r.ox += ex; r.oz += ez; }
      const nx = bx + r.ox, nz = bz + r.oz; if (r.fresh || dt <= 0) { r.hx = hx; r.hz = hz; r.v = this.speed; r.lean = roll; } else {
        const vx = (nx - r.x) / dt, vz = (nz - r.z) / dt, v = Math.sqrt(vx * vx + vz * vz), f = 1 - Math.exp(-dt * 6); if (v > 0.5 && v < 40) { let gx = r.hx + (vx / v - r.hx) * f, gz = r.hz + (vz / v - r.hz) * f; const m = 1 / (Math.sqrt(gx * gx + gz * gz) || 1); gx *= m; gz *= m; const turn = Math.asin(clamp(r.hx * gz - r.hz * gx, -1, 1)) / dt; r.lean += ((tow ? roll : clamp(Math.atan((turn * v) / 9.81), -0.8, 0.8)) - r.lean) * f * 0.6; r.hx = gx; r.hz = gz; r.v += (v - r.v) * f; }
      }
      r.x = nx; r.z = nz; r.fresh = false;
    }
  }
  /** Turn the track: along the beach, or across the wind of the hour. */
  private lay(env: Env, slot: number) {
    const q = env.weatherAt((slot + 0.5) * SLOT).wind, a = this.w.kind === 'surf' ? env.cfg.windFrom : (this.w.dir - 90) * DEG; this.c = Math.cos(a); this.s = Math.sin(a); this.speed = this.w.kind === 'surf' ? clamp(q * 0.95, 4.5, 10.5) : this.w.kind === 'jet' ? 12.5 : 10;
  }
}

/** Everybody who plays on the water near the beaches while exploring. */
export class Watersports {
  readonly parties: Party[];
  constructor(seed: number, waters = WATERS[REGION.id] ?? []) { this.parties = waters.map((w, i) => new Party(w, seed * 31 + i * 977 + 5)); }
  update(env: Env, dt: number, boats: readonly BoatSim[]) { for (const p of this.parties) p.update(env, dt, boats); }
  /** Wakes of those too far from (x, z) for the foam that is drawn around the player's boat; ships have the first call. */
  wakes(w: Wash, x: number, z: number) { for (const p of this.parties) if (p.out) for (const r of p.riders) { const d2 = (r.x - x) ** 2 + (r.z - z) ** 2; if (d2 < 80 * 80 || d2 > 700 * 700) continue; const [l, b] = SIZE[r.kind]; w.add(r.x, r.z, r.hx, r.hz, r.v, r.kind === 'ski' ? 0.09 : 0.03, b * 1.6, Math.tan(r.lean) * 9.81 / (r.v * r.v + 9), l * 2, 0.9 * smooth(80, 95, Math.sqrt(d2))); } }
}
