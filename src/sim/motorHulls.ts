import type { HullShape as Shape } from './boats.ts';
import { DEG, clamp, lerp, smooth } from './math.ts';

/** Hard-chined planing hulls: a V below, a flat chine, topsides that flare out to the deck. Physics and model read the same lines. */
interface Lines {
  /** Station of the transom; aft of it there is only a platform. */
  transom: number;
  /** Deadrise aft, degrees. */
  dead: number;
  half(s: number): number; sheer(s: number): number;
  /** Half width at the chine, and how far the chine has climbed above where it starts. */
  chine(s: number): number; rise(s: number): number;
  /** Height of the keel above its lowest, for hulls drawing `tc`. */
  keel(s: number, tc: number): number;
  /** Knuckle in the topsides: share of the height from chine to sheer, share of the way out reached there, and hollowness below it. */
  knuckle(s: number): [at: number, out: number, pow: number];
  /** Underside and half width of the platform behind the transom. */
  shelf: [y: number, top: number, half: number];
}
/** The larger of two curves with the corner between them rounded off over `k`. */
const soft = (a: number, b: number, k: number) => { const h = clamp(0.5 + (0.5 * (a - b)) / k, 0, 1); return lerp(b, a, h) + k * h * (1 - h); };

const chined = (L: Lines) => (Base: typeof Shape) => class extends Base {
  readonly transom = L.transom;
  override half(s: number) { return s < L.transom ? L.shelf[2] : L.half(s); }
  override sheer(s: number) { return s < L.transom ? L.shelf[1] : L.sheer(s); }
  override keel(s: number) { return s < L.transom ? L.shelf[0] : Math.min(L.sheer(s) - 0.04, L.keel(s, this.tc)); }
  chine(s: number) { return s < L.transom ? L.shelf[2] : Math.min(L.chine(s), L.half(s) * 0.985); }
  chineY(s: number) { return s < L.transom ? L.shelf[0] : clamp(-this.tc + L.chine(0.4) * Math.tan(L.dead * DEG) + L.rise(s), this.keel(s) + 0.01, L.sheer(s) - 0.02); }
  /** Height of the knuckle, and half width there. */
  knuckle(s: number): [y: number, z: number] { const [at, out] = L.knuckle(s), y = this.chineY(s), c = this.chine(s); return [lerp(y, this.sheer(s), at), lerp(c, this.half(s), out)]; }
  /** Half width of the topsides at a height between chine and sheer. */
  side(s: number, y: number) {
    const [at, out, pow] = L.knuckle(s), y0 = this.chineY(s), t = clamp((y - y0) / Math.max(0.01, this.sheer(s) - y0), 0, 1), c = this.chine(s), h = this.half(s);
    return lerp(c, h, t < at ? out * (t / at) ** pow : lerp(out, 1, (t - at) / (1 - at)));
  }
  override width(s: number, y: number) {
    const k = this.keel(s), top = this.sheer(s); if (y < k || y > top) return -1; if (s < L.transom) return L.shelf[2];
    const yc = this.chineY(s); return y < yc ? (this.chine(s) * (y - k)) / Math.max(0.01, yc - k) : this.side(s, y);
  }
  override section(s: number, th: number): [number, number] { const y = lerp(this.keel(s), this.sheer(s), (2 * th) / Math.PI); return [y, Math.max(0, this.width(s, y))]; }
};

/** 24.4 m sports yacht. The stem crosses the waterline 9.8 m forward of the middle, the transom stands 10.75 m aft of it. */
export const yachtOf = chined({
  transom: 0.0594, dead: 16, shelf: [0.2, 0.46, 2.62],
  half: (s) => { const t = clamp((s - 0.42) / 0.58, 0, 1), a = clamp((0.42 - s) / 0.42, 0, 1); return Math.max(0.03, 3.05 * (1 - 0.045 * a * a) * (1 - t ** 2.7) ** 0.86); },
  sheer: (s) => { const u = clamp((s - 0.1) / 0.9, 0, 1); return 2.2 + 1.05 * u * u * (2.3 - 1.3 * u); },
  chine: (s) => 2.62 * (1 - clamp((s - 0.36) / 0.625, 0, 1) ** 2.15), rise: (s) => 2.15 * clamp((s - 0.4) / 0.6, 0, 1) ** 2.1,
  keel: (s, tc) => Math.max(-tc, soft(-tc + 0.85 * clamp((s - 0.5) / 0.4, 0, 1.3) ** 2.7, (s - 0.897) * 31.5, 0.35)),
  knuckle: (s) => { const f = smooth(0.4, 0.95, s); return [0.62, lerp(0.93, 0.7, f), lerp(0.62, 1.25, f)]; },
});
/** 3.4 m runabout. Sheer is the bumper round the deck; hood, saddle and gunwales stand on it. */
export const jetskiOf = chined({
  transom: 0.02, dead: 21, shelf: [0.1, 0.14, 0.42],
  half: (s) => { const t = clamp((s - 0.4) / 0.6, 0, 1), a = clamp((0.4 - s) / 0.4, 0, 1); return Math.max(0.02, 0.625 * (1 - 0.09 * a * a) * (1 - t ** 2.5) ** 0.72); },
  sheer: (s) => 0.3 + 0.25 * clamp((s - 0.25) / 0.75, 0, 1) ** 1.6,
  chine: (s) => 0.53 * (1 - clamp((s - 0.4) / 0.58, 0, 1) ** 2.2), rise: (s) => 0.46 * clamp((s - 0.45) / 0.55, 0, 1) ** 1.9,
  keel: (s, tc) => Math.max(-tc, -tc + (tc + 0.47) * clamp((s - 0.52) / 0.47, 0, 1.02) ** 2.7),
  knuckle: (s) => [0.5, lerp(0.75, 0.6, smooth(0.5, 1, s)), 0.8],
});
export type ChinedShape = InstanceType<ReturnType<typeof yachtOf>>;

/** What stands where on the yacht, body axes. Heights are of whatever is underfoot or under the hips. */
export const YACHT = {
  /** Bathing platform, and the steps on both sides of the garage up to the aft deck. */
  platform: { x0: -12.15, x1: -10.75, y: 0.46, half: 2.55 }, garage: { x: -10.7, half: 1.55, y0: 0.52, y1: 1.62 }, steps: { x0: -10.95, x1: -9.75, z0: 1.75, z1: 2.4, n: 5 },
  aft: { x0: -9.75, x1: -6.3, y: 1.66, half: 2.55 }, sofa: { x0: -9.7, x1: -8.95, z0: -0.85, z1: 1.45, y: 2.1 }, table: { x: -8.15, z: 0.3, a: 0.45, b: 0.85, y: 2.4 },
  saloon: { x0: -6.3, x1: 4.7, half: 2.26, floor: 1.72 },
  /** Stairs from the aft deck up to port, along the boat. */
  stairs: { x0: -9.2, x1: -6.55, z0: -2.2, z1: -1.5, n: 9 },
  fly: { x0: -8.75, x1: 2.2, y: 4.05, half: 2.26, coaming: 4.78, rail: 5.02, screen: 5.22 },
  wheel: { x: 1.02, y: 5.0, z: 0.72, r: 0.21, rake: 0.62 }, throttle: { x: 1.1, y: 4.98, z: 1.2 }, console: { x0: 1.1, x1: 1.75, z0: -0.15, z1: 1.62, y: 4.98 },
  arch: { x: -5.6, top: 6.62, half: 2.08 }, bar: { x0: -3.6, x1: -2.2, z0: 1.42, z1: 2.1, y: 4.98 }, dinette: { x0: -3.9, x1: -1.0, z0: -2.1, z1: -0.75, y: 4.5 }, pad: { x0: -8.6, x1: -6.4, z0: -0.85, z1: 1.9, y: 4.48 },
  /** Fore part: level of the deck below the sheer, the lounge on the coachroof, windlass. */
  lounge: { x0: 5.35, x1: 8.35, half: 1.35, y: 3.18 }, windlass: 10.35,
  /** Height of side and fore deck along the boat; it leaves a bulwark aft that runs out forward. */
  deck: (x: number) => { const u = clamp((x / 24.4 + 0.4) / 0.9, 0, 1); return 2.2 + 1.05 * u * u * (2.3 - 1.3 * u) - lerp(0.36, 0.1, smooth(-3, 5, x)); },
  /** Places, one per role: helm, seat beside it, sofa on the flybridge, sun pad, aft deck, foredeck. `face` as for stations; `y` is what they sit on. */
  seats: [
    { x: 0.46, z: 0.72, y: 4.72, face: 0 }, { x: 0.28, z: -0.62, y: 4.6, face: 0 }, { x: -2.4, z: -1.82, y: 4.5, face: 1.57 },
    { x: -7.1, z: 0.6, y: 4.48, face: Math.PI }, { x: -9.3, z: 0.55, y: 2.1, face: 0 }, { x: 5.75, z: 0.5, y: 3.18, face: 0 },
  ],
};
/** The jetski: footwells either side of the saddle, bar, seats, and the platform one climbs back on by. */
export const SKI = {
  floor: 0.17, well: { x0: -1.35, x1: 0.42, z0: 0.24, z1: 0.46 }, saddle: 0.72, half: 0.17,
  /** Turning axis of the bar, leaning back; the grips are `grip` out from the middle. */
  bar: { x: 0.3, y: 0.98, rake: 0.55, grip: 0.36, back: 0.09, turn: 0.42 }, platform: { x0: -1.7, x1: -1.32, y: 0.24 },
  nozzle: { x: -1.6, y: -0.1 }, hood: { x: 0.62, y: 0.86 },
  seats: [{ x: -0.26, z: 0, y: 0.72 }, { x: -0.84, z: 0, y: 0.77 }],
};
