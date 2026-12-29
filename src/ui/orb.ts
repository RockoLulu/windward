import { DEG, clamp, wrap } from '../sim/math.ts';

export interface Spot { /** Degrees north and east. */ lat: number; lon: number }
type V = [number, number, number];
/** Unit vector of a place: x through 0° E on the equator, y through the north pole, z through 90° W. */
export const unit = (s: Spot): V => { const c = Math.cos(s.lat * DEG); return [c * Math.cos(s.lon * DEG), Math.sin(s.lat * DEG), -c * Math.sin(s.lon * DEG)]; };
export const spot = ([x, y, z]: V): Spot => ({ lat: Math.asin(clamp(y, -1, 1)) / DEG, lon: Math.atan2(-z, x) / DEG });
/** Angle between two places, radians. */
export const apart = (a: Spot, b: Spot) => { const p = unit(a), q = unit(b); return 2 * Math.asin(Math.min(1, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) / 2)); };
/** Compass bearing in radians of the shortest way from a to b, where it starts. */
export const bearing = (a: Spot, b: Spot) => { const d = (b.lon - a.lon) * DEG, p = a.lat * DEG, q = b.lat * DEG; return (Math.atan2(Math.sin(d) * Math.cos(q), Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(d)) + 2 * Math.PI) % (2 * Math.PI); };
/** The place `t` of the way from a to b, on the shortest line. */
export function between(a: Spot, b: Spot, t: number): Spot { const p = unit(a), q = unit(b), w = apart(a, b); if (w < 1e-6) return a; const s = Math.sin((1 - t) * w) / Math.sin(w), u = Math.sin(t * w) / Math.sin(w); return spot([p[0] * s + q[0] * u, p[1] * s + q[1] * u, p[2] * s + q[2] * u]); }

/** Distance of the eye from the middle of the earth, in its radii. */
export const EYE = 5.2;
/** Closest and widest look: radius of the picture of the earth over that at rest. */
export const NEAR = 3.4, FAR = 0.72;

/**
 * The earth as it stands on the screen: which place faces the eye, how large, and how it moves under a finger.
 * North is always up. Nothing in here draws; planet.ts and the labels both ask it where things are.
 */
export class Orb {
  /** The place in the middle. */
  lat = 20; lon = 0; zoom = 1;
  /** Middle and radius of its disc at zoom 1, CSS px. */
  x = 0; y = 0; r = 100;
  /** Something changed since it was drawn last. */
  dirty = true;
  /** Degrees per second it goes on turning after the finger has left. */
  private vLat = 0; private vLon = 0;
  private goal: { from: Spot; to: Spot; zoom: [number, number]; t: number; T: number } | null = null;

  place(x: number, y: number, r: number) { if (x === this.x && y === this.y && r === this.r) return; this.x = x; this.y = y; this.r = r; this.dirty = true; }
  /** Pixels per tangent of the angle off the line of sight. */
  get focal() { return this.r * this.zoom * Math.sqrt(EYE * EYE - 1); }
  /** Right, up and towards the eye, as unit vectors of the earth. */
  get axes(): [V, V, V] { const a = this.lat * DEG, o = this.lon * DEG, s = Math.sin(a), c = Math.cos(a), S = Math.sin(o), C = Math.cos(o); return [[-S, 0, -C], [-s * C, c, s * S], [c * C, s, -c * S]]; }
  /** Where a place is on the screen; `up` is the cosine of the angle under which one looks at it, negative on the far side. */
  project(s: Spot): { x: number; y: number; up: number } {
    const p = unit(s), [R, U, F] = this.axes, d = (a: V) => a[0] * p[0] + a[1] * p[1] + a[2] * p[2], f = d(F), k = this.focal / (EYE - f); return { x: this.x + d(R) * k, y: this.y - d(U) * k, up: (EYE * f - 1) / Math.sqrt(EYE * EYE + 1 - 2 * EYE * f) };
  }
  /** The place under a point of the screen, null beside the earth. */
  under(x: number, y: number): Spot | null {
    const f = this.focal, a = (x - this.x) / f, b = (this.y - y) / f, n = Math.hypot(a, b, 1), q = EYE / n, D = q * q - EYE * EYE + 1; if (D < 0) return null;
    const t = (q - Math.sqrt(D)) / n, u = a * t, v = b * t, w = EYE - t, [R, U, F] = this.axes; return spot([0, 1, 2].map((i) => R[i] * u + U[i] * v + F[i] * w) as V);
  }
  get moving() { return !!this.goal || Math.abs(this.vLat) + Math.abs(this.vLon) > 0; }
  /** A finger touches it. */
  hold() { this.vLat = this.vLon = 0; this.goal = null; }
  /** The finger goes from one point to another: the ground stays under it, as far as north stays up. */
  drag(x0: number, y0: number, x1: number, y1: number, dt: number) {
    this.goal = null; const lat = this.lat, lon = this.lon, lim = 1.6 * Math.hypot(x1 - x0, y1 - y0) / (this.r * this.zoom) / DEG, a = this.under(x0, y0);
    if (a && this.under(x1, y1)) for (let i = 0; i < 3; i++) { const b = this.under(x1, y1); if (!b) break; this.look(this.lat + a.lat - b.lat, this.lon + wrap((a.lon - b.lon) * DEG) / DEG); }
    // Off its rim, or close to a pole where a hair's breadth is many degrees: simply roll.
    if (!a || !this.under(x1, y1) || Math.abs(this.lat - lat) > lim || Math.abs(wrap((this.lon - lon) * DEG)) / DEG * Math.max(0.3, Math.cos(lat * DEG)) > lim) { const k = 1 / (this.r * this.zoom) / DEG; this.look(lat + (y1 - y0) * k, lon - (x1 - x0) * k / Math.max(0.45, Math.cos(lat * DEG))); }
    if (dt > 0) { const w = Math.min(1, dt / 0.05), u = (this.lat - lat) / dt, v = wrap((this.lon - lon) * DEG) / DEG / dt; this.vLat += (u - this.vLat) * w; this.vLon += (v - this.vLon) * w; }
  }
  look(lat: number, lon: number) { this.lat = clamp(lat, -80, 80); this.lon = wrap(lon * DEG) / DEG; this.dirty = true; }
  /** The finger has left, `rest` seconds after it moved last. */
  release(rest: number) { if (rest > 0.09 || Math.hypot(this.vLat, this.vLon) < 6) this.vLat = this.vLon = 0; const q = Math.min(1, 260 / (Math.hypot(this.vLat, this.vLon) + 1e-6)); this.vLat *= q; this.vLon *= q; }
  zoomBy(k: number) { const z = clamp(this.zoom * k, FAR, NEAR); if (z !== this.zoom) { this.zoom = z; this.dirty = true; } }
  /** Turn until a place faces the eye. */
  face(to: Spot, zoom = this.zoom, now = false) {
    this.vLat = this.vLon = 0; const from = { lat: this.lat, lon: this.lon }, w = apart(from, to); this.goal = null; to = { lat: clamp(to.lat, -80, 80), lon: to.lon };
    if (now) { this.look(to.lat, to.lon); this.zoom = zoom; } else if (w > 0.002 || Math.abs(zoom - this.zoom) > 0.01) this.goal = { from, to, zoom: [this.zoom, zoom], t: 0, T: 0.45 + 0.35 * w };
  }
  /** Moves on by dt seconds; true while there is something new to draw. */
  step(dt: number): boolean {
    const g = this.goal;
    if (g) { g.t = Math.min(1, g.t + dt / g.T); const e = g.t * g.t * (3 - 2 * g.t); this.look(g.from.lat + (g.to.lat - g.from.lat) * e, g.from.lon + (wrap((g.to.lon - g.from.lon) * DEG) / DEG) * e); this.zoom = g.zoom[0] * (g.zoom[1] / g.zoom[0]) ** e; if (g.t >= 1) this.goal = null; }
    else if (this.vLat || this.vLon) { this.look(this.lat + this.vLat * dt, this.lon + this.vLon * dt); const k = Math.exp(-dt * 2.6); this.vLat *= k; this.vLon *= k; if (Math.hypot(this.vLat, this.vLon) < 1.5) this.vLat = this.vLon = 0; }
    const d = this.dirty; this.dirty = false; return d;
  }
}
