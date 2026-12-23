import * as THREE from 'three';
import { clamp, lerp, smooth, wrap } from '../sim/math.ts';
import { ISLANDS, REGION, terrainHeight, type RegionId } from '../sim/world.ts';
import { pose } from './animalShapes.ts';
import { rnd, type Habitat } from './habitat.ts';
import type { Atmosphere } from './sky.ts';
import { School, type SwimmerKind } from './swimmers.ts';

/** Playful pods ride the bow, shy ones only pass by. */
const PODS: Record<RegionId, [SwimmerKind, string, number, number, boolean][]> = {
  sweden: [['porpoise', 'Harbour porpoises', 2, 3, false]], denmark: [['porpoise', 'Harbour porpoises', 2, 4, false]], norway: [['whitebeak', 'White-beaked dolphins', 5, 8, true]],
  caribbean: [['bottlenose', 'Bottlenose dolphins', 4, 7, true], ['spotted', 'Spotted dolphins', 5, 8, true]], mediterranean: [['striped', 'Striped dolphins', 5, 8, true], ['common', 'Common dolphins', 5, 8, true]],
};
interface WhaleKind { kind: SwimmerKind; name: string; odds: number; depth: number; v: number; /** Blowhole from the nose; height and width of the blow, forward lean. */ hole: number; blow: [number, number, number]; fluke: boolean; breach: number; breaths: [number, number]; gap: number }
const HUMP: WhaleKind = { kind: 'humpback', name: 'Humpback whale', odds: 1, depth: 15, v: 2.1, hole: 0.17, blow: [3.4, 1.5, 0], fluke: true, breach: 0.5, breaths: [3, 5], gap: 9 };
const MINKE: WhaleKind = { kind: 'minke', name: 'Minke whale', odds: 1, depth: 13, v: 2.9, hole: 0.15, blow: [1.5, 0.4, 0], fluke: false, breach: 0.12, breaths: [3, 5], gap: 7 };
const WHALES: Record<RegionId, WhaleKind[]> = {
  sweden: [], denmark: [{ ...MINKE, odds: 0.45 }],
  norway: [{ ...HUMP, odds: 0.45 }, { ...MINKE, odds: 0.25 }, { kind: 'orca', name: 'Orcas', odds: 0.3, depth: 14, v: 3, hole: 0.1, blow: [1.6, 0.5, 0], fluke: false, breach: 0, breaths: [0, 0], gap: 0 }],
  caribbean: [HUMP], mediterranean: [{ ...HUMP, kind: 'fin', name: 'Fin whale', odds: 0.55, v: 3, hole: 0.17, blow: [5.2, 1.3, 0], fluke: false, breach: 0, gap: 11 }, { ...HUMP, kind: 'sperm', name: 'Sperm whale', odds: 0.45, v: 1.5, hole: 0.03, blow: [2.6, 0.8, 1], breach: 0.1, breaths: [5, 8], gap: 8 }],
};
const SEALS: Partial<Record<RegionId, true>> = { sweden: true, denmark: true, norway: true };

interface Swimmer {
  s: School; on: boolean; x: number; z: number; vx: number; vz: number; h: number; dh: number; v: number;
  /** Depth between breaths, and the arc through the surface: seconds from its top, downward pull, height at the top. */
  D: number; tau: number; a: number; top: number; next: number; blown: boolean; out: boolean;
  y: number; roll: number; rollTo: number; ph: number; beat: number; scale: number; sl: number; sb: number; seed: number;
}
type PodMode = 'off' | 'approach' | 'ride' | 'pass' | 'leave';
/** Places around the boat: share of half its length and metres ahead, metres off the side. Some play in the wake, close to the chase camera. */
const SLOTS = [1, 2.6, 0.5, -1, -2.6, 2.2, 0.35, 1, 2.5, 1, 4.4, 1.6, -1, -5.5, 2.6, 0, 0, 2.9, 1, 9, 2.8, 1, 13, 0.4];
/** Height along a breath: a parabola at the top, easing into the cruising depth on both sides. */
const arc = (tau: number, a: number, top: number, D: number) => { const t = Math.abs(tau), j = -0.35 * D, t1 = Math.sqrt((2 * (top - j)) / a); if (t < t1) return top - 0.5 * a * tau * tau; const r = (a * t1) / (j + D); return -D + (j + D) * Math.exp(-r * (t - t1)); };
/** Slope of its path `o` metres ahead of the animal. */
const slope = (s: Swimmer, o: number) => { const t = s.tau + o / s.v, d = 0.04; return clamp(Math.atan2((arc(t + d, s.a, s.top, s.D) - arc(t - d, s.a, s.top, s.D)) / (2 * d), s.v), -1.15, 1.15); };
const keys = (t: number, k: readonly number[]) => { for (let i = 0; i < k.length - 2; i += 2) if (t < k[i + 2]) { const q = clamp((t - k[i]) / (k[i + 2] - k[i]), 0, 1); return lerp(k[i + 1], k[i + 3], q * q * (3 - 2 * q)); } return k[k.length - 1]; };
/** A breach, then a fluke-up dive, by seconds: nose angle, arch over the whole body, depth of the middle as a share of the length, set of the flukes. */
const LEAP = { p: [0, 1.15, 1.4, 1.05, 2.4, 0.62, 3.6, 0.12, 5, -0.2], r: [0, 0, 0.9, 0.15, 2.6, 1.5, 3.6, 2.2, 6, 2.4], a: [0, -0.2, 1.2, 0.5, 2.4, 1.1, 3.6, 0.6], k: [0, 0, 1.5, -0.25, 2.8, 0.35, 4, 0.1], f: [0, 0.3, 1.6, -0.3, 3.5, 0] };
const DIVE = { p: [0, -0.02, 2.2, -0.42, 4.2, -0.9, 6.4, -1.3, 9, -1.47], k: [0, 0.25, 1.8, 1.05, 3.6, 1.5, 5.6, 0.8, 7.6, 0.15, 9, 0], y: [0, -0.055, 2, -0.05, 4.2, -0.17, 6.4, -0.29, 8.2, -0.43, 10.5, -0.78], f: [0, 0.1, 3.2, 0.75, 5, 0.35, 6.4, -0.35, 10, -0.2] };

export class Sealife {
  readonly root = new THREE.Group(); private readonly schools = new Map<SwimmerKind, School>(); private readonly atm: Atmosphere; private readonly c: Habitat; private region = '';
  // Pod.
  private readonly pod: Swimmer[] = []; private n = 0; private mode: PodMode = 'off'; private podAt = 60; private clock = 0; private podKind!: (typeof PODS)[RegionId][number]; private hx = 0; private hz = 0; private seen = true; private podName = ''; private orcas = false;
  // Whale.
  private w!: Swimmer; private wk: WhaleKind | null = null; private whaleAt = 200; private act: 'off' | 'breath' | 'dive' | 'slip' | 'down' | 'breach' = 'off'; private T = 0; private left = 0; private leaps = 0; private again = false; private wSeen = true; private spin = 1; private spout = 0;
  // Seals, turtle.
  private readonly seals: { s: Swimmer; mode: 'off' | 'rock' | 'slide' | 'peek'; clock: number; y: number; pitch: number; lift: number }[] = []; private sealAt = 0; private ledges: { x: number; z: number; h: number; y: number; rock: number }[] = []; private readonly rock = { id: -1 }; private readonly turtle: Swimmer; private turtleAt = 40;
  constructor(atm: Atmosphere, c: Habitat) { this.atm = atm; this.c = c; for (let i = 0; i < 9; i++) this.pod.push(this.fresh(null!)); this.w = this.fresh(null!); this.turtle = this.fresh(null!); for (let i = 0; i < 7; i++) this.seals.push({ s: this.fresh(null!), mode: 'off', clock: 0, y: 0, pitch: 0, lift: 0 }); }
  private fresh(s: School): Swimmer { return { s, on: false, x: 0, z: 0, vx: 0, vz: 0, h: 0, dh: 0, v: 0, D: 1, tau: 3, a: 9, top: 0, next: 0, blown: true, out: false, y: -2, roll: 0, rollTo: 0, ph: rnd(6), beat: 0, scale: 1, sl: 0, sb: 0, seed: rnd(6.28) }; }
  private school(k: SwimmerKind, max: number) { let s = this.schools.get(k); if (!s) { s = new School(k, this.atm, max); this.schools.set(k, s); this.root.add(s.body, s.under); } return s; }
  reset() {
    const R = REGION.id;
    if (this.region !== R) {
      this.region = R; for (const s of this.schools.values()) s.dispose(); this.schools.clear(); this.ledges = [];
      for (const p of PODS[R]) this.school(p[0], 9); for (const w of WHALES[R]) this.school(w.kind, w.kind === 'orca' ? 9 : 1); if (R === 'norway') this.school('orcaCow', 9); if (R === 'caribbean') this.turtle.s = this.school('turtle', 1);
      if (SEALS[R]) { const s = this.school('seal', this.seals.length); for (const q of this.seals) q.s.s = s; ISLANDS.forEach((i, rock) => { if (i.r > 90) return; for (let k = 0; k < 14; k++) { const a = (k / 14) * 6.283, ux = Math.sin(a), uz = -Math.cos(a); for (let d = i.r * i.asp * 1.5; d > 2; d -= 1) { const x = i.x + ux * d, z = i.z + uz * d, y = terrainHeight(x, z); if (y > 0.32) { if (y < 0.8 && terrainHeight(x + ux * 6, z + uz * 6) < -0.4) this.ledges.push({ x, z, y, h: a, rock }); break; } } } }); }
    }
    this.mode = 'off'; this.act = 'off'; this.podAt = rnd(45, 105); this.whaleAt = rnd(80, 230); this.turtle.on = false; this.turtleAt = rnd(25, 80); this.sealAt = 1; this.rock.id = -1; for (const q of this.seals) q.mode = 'off'; this.wSeen = this.seen = true;
  }

  // ---------------------------------------------------------------- pods
  private startPod(near = false, orcas = false) {
    const c = this.c, P = PODS[REGION.id], p = P[Math.floor(rnd(P.length))]; this.orcas = orcas; this.podKind = p;
    const lo = orcas ? 3 : p[2], hi = orcas ? 5 : p[3], shy = orcas || !p[4], slow = c.speed < 2.06, ride = !shy && !slow && c.speed < 11, n = Math.round(rnd(lo - 0.4, hi + 0.4) * (c.race && !shy ? 0.6 : 1)), depth = orcas ? 13 : shy ? 4 : 5;
    for (let i = 0; i < 12; i++) {
      const side = Math.random() < 0.5 ? -1 : 1, r = near ? 30 : ride ? rnd(75, 125) : orcas ? rnd(65, 120) : shy ? rnd(28, 62) : rnd(28, 55), a = c.view + (ride && !near ? rnd(-0.9, 0.9) : rnd(-0.55, 0.55) * c.half), ahead = near ? 0 : 7, mx = c.p.x + c.p.vx * ahead + Math.sin(a) * r, mz = c.p.z + c.p.vz * ahead - Math.cos(a) * r;
      const h = c.view + side * rnd(1.15, 1.9); this.hx = Math.sin(h); this.hz = -Math.cos(h);
      const back = ride || near ? 0 : orcas ? 26 : 14, x = mx - this.hx * back, z = mz - this.hz * back; if (!c.deep(x, z, depth, mx + this.hx * 60, mz + this.hz * 60)) continue;
      this.n = Math.min(n, this.pod.length); this.mode = ride ? 'approach' : 'pass'; this.clock = ride ? 26 : orcas ? rnd(45, 70) : rnd(26, 42); this.seen = false; this.podName = orcas ? 'Orcas' : p[1];
      for (let k = 0; k < this.n; k++) {
        const s = this.pod[k], q = this.fresh(this.school(orcas ? (k ? 'orcaCow' : 'orca') : p[0], 9)); Object.assign(s, q); s.on = true; const gap = orcas ? 7 : shy ? 3 : 2.6; s.sb = ((k % 3) - 1) * gap + rnd(-0.6, 0.6); s.sl = -Math.floor(k / 3) * gap * 1.2 - (k % 3 ? rnd(0.5, 2.5) : 0);
        s.x = x + this.hx * s.sl - this.hz * s.sb; s.z = z + this.hz * s.sl + this.hx * s.sb; s.v = orcas ? 3 : shy ? 1.9 : 5; s.vx = this.hx * s.v; s.vz = this.hz * s.v; s.h = Math.atan2(s.vx, -s.vz); s.scale = rnd(0.84, 1.06) * (k && k === this.n - 1 && this.n > 4 ? 0.72 : 1); s.D = s.s.L * (orcas ? 0.45 : shy ? 0.42 : 0.3); s.next = rnd(0.3, orcas ? 3 : 1.6) + (near ? 0 : k * 0.35); s.y = -s.D; if (orcas && k && k === this.n - 1) s.scale = 0.62;
      }
      return true;
    }
    return false;
  }
  /** Where each dolphin likes to be: metres ahead and to starboard. Mostly alongside, where hull and sail do not hide them from the chase camera. */
  private slot(i: number, s: Swimmer) {
    const b = this.c.p.spec.hull, L = b.loa / 2, B = b.beam / 2 + (this.c.race ? 2.5 : 0), t = this.c.t, side = Math.sin(t * 0.045 + s.seed) > -0.35 ? 1 : -1, w = Math.sin(t * 0.35 + s.seed), j = Math.min(i, 7) * 3, q = i % 2 ? -side : side;
    this.sl = L * SLOTS[j] + SLOTS[j + 1] + w * (1 + 0.15 * i); this.sb = q * (B + SLOTS[j + 2] + 0.35 * w);
  }
  private sl = 0; private sb = 0;
  private podStep() {
    const c = this.c, dt = c.dt, p = c.p; this.clock -= dt; const fx = Math.sin(p.heading), fz = -Math.cos(p.heading), playful = this.podKind[4] && !this.orcas;
    const lead = this.pod[0], range = c.range(lead.x, lead.z);
    if (this.mode === 'approach' && range < 16) { this.mode = 'ride'; this.clock = rnd(35, 70) * (c.race ? 0.5 : 1); }
    if ((this.mode === 'approach' || this.mode === 'ride') && (this.clock <= 0 || c.speed < 1.4 || c.speed > 11.5 || !c.deep(p.x, p.z, 3.5, p.x + p.vx * 5, p.z + p.vz * 5))) { this.mode = 'leave'; this.clock = 16; const s = Math.random() < 0.5 ? -1 : 1, a = p.heading + s * rnd(0.6, 1.1); this.hx = Math.sin(a); this.hz = -Math.cos(a); }
    if (this.mode === 'pass' && (this.clock <= 0 || range > 190)) { this.mode = 'leave'; this.clock = 8; }
    let any = false;
    for (let i = 0; i < this.n; i++) {
      const s = this.pod[i]; if (!s.on) continue; any = true;
      let gx: number, gz: number, vmax = 9.5;
      if (this.mode === 'approach' || this.mode === 'ride') { this.slot(i, s); const l = this.sl, b = this.sb, tx = p.x + fx * l - fz * b, tz = p.z + fz * l + fx * b, dx = tx - s.x, dz = tz - s.z, d = Math.hypot(dx, dz) || 1, q = Math.min(0.75, 5.5 / d); gx = p.vx + dx * q; gz = p.vz + dz * q; vmax = 12; }
      else { const v = this.orcas ? 3.1 : playful ? 5.2 : 1.9, tx = lead.x + this.hx * (s.sl - lead.sl) - this.hz * (s.sb - lead.sb), tz = lead.z + this.hz * (s.sl - lead.sl) + this.hx * (s.sb - lead.sb); gx = this.hx * v; gz = this.hz * v; if (i) { gx += clamp((tx - s.x) * 0.3, -1.2, 1.2); gz += clamp((tz - s.z) * 0.3, -1.2, 1.2); } }
      // Never into a hull: slide outwards and keep clear of the keel.
      for (const b of c.boats) {
        const bx = Math.sin(b.heading), bz = -Math.cos(b.heading), dx = s.x - b.x, dz = s.z - b.z, al = dx * bx + dz * bz, ab = -dx * bz + dz * bx, hl = b.spec.hull.loa / 2 + s.s.L * 0.55, hb = b.spec.hull.beam / 2 + 0.75 + s.s.L * 0.12, sg = Math.sign(ab) || 1; if (Math.abs(al) > hl + 0.8 || Math.abs(ab) > hb + 1) continue;
        const push = Math.max(0, hb + 1 - Math.abs(ab)); if (al > b.spec.hull.loa / 2) { const f = Math.max(0, hl + 0.8 - al); gx += bx * f * 2.5; gz += bz * f * 2.5; if (al < hl) { s.x += bx * dt * 3; s.z += bz * dt * 3; } } else { gx -= bz * sg * push * 3; gz += bx * sg * push * 3; if (Math.abs(ab) < hb) { const e = Math.min(hb - Math.abs(ab), dt * 6); s.x -= bz * sg * e; s.z += bx * sg * e; } }
      }
      if (this.mode === 'pass' || this.mode === 'leave') { const gap = c.boatGap(s.x, s.z); if (gap < 12) { const dx = s.x - p.x, dz = s.z - p.z, d = Math.hypot(dx, dz) || 1; gx += (dx / d) * (12 - gap) * 0.5; gz += (dz / d) * (12 - gap) * 0.5; } if (c.ground(s.x + this.hx * 18, s.z + this.hz * 18) > -s.D - 2.2) { const a = Math.atan2(this.hx, -this.hz) + dt * 0.5; this.hx = Math.sin(a); this.hz = -Math.cos(a); } }
      const k = 1 - Math.exp(-dt * (s.out ? 0.3 : 1.8)); s.vx += (gx - s.vx) * k; s.vz += (gz - s.vz) * k; const v = Math.hypot(s.vx, s.vz); if (v > vmax) { s.vx *= vmax / v; s.vz *= vmax / v; }
      s.x += s.vx * dt; s.z += s.vz * dt; s.v = Math.max(1.2, Math.min(v, vmax)); const dh = wrap(Math.atan2(s.vx, -s.vz) - s.h), rate = clamp(dh * 3, -1.6, 1.6); s.h = wrap(s.h + rate * dt); s.dh += (rate - s.dh) * (1 - Math.exp(-dt * 4));
      this.breathe(s, i, playful); this.pose(s);
      if (this.mode === 'leave' && this.clock < 0 && s.y < -s.s.back * 1.6 && (c.range(s.x, s.z) > 45 || this.clock < -5)) s.on = false; if (this.mode === 'leave' && this.clock < 4) s.D += dt * 0.25 * s.s.L;
      if (!this.seen && s.y > -0.3 * s.s.L && c.range(s.x, s.z) < (this.orcas ? 160 : 95) && c.inView(s.x, s.z)) { this.seen = true; c.sight(this.podName, s.x, s.z); }
    }
    if (!any) { this.mode = 'off'; if (this.orcas) this.whaleAt = rnd(200, 420); else this.podAt = rnd(120, 300) * (c.race ? 2 : 1); }
  }
  /** Clear water between the animal and the player's topsides, or 9 ahead and astern of them. */
  private beside(s: Swimmer) { const p = this.c.p, x = Math.sin(p.heading), z = -Math.cos(p.heading), dx = s.x - p.x, dz = s.z - p.z, a = dx * x + dz * z; return Math.abs(a) > p.spec.hull.loa / 2 + 4 ? 9 : Math.abs(dz * x - dx * z) - p.spec.hull.beam / 2; }
  /** Decide on the next breath: a quiet roll, a run of low leaps when there is speed, now and then a big one. */
  private breathe(s: Swimmer, i: number, playful: boolean) {
    const c = this.c, dt = c.dt, L = s.s.L * s.scale, back = s.s.back * s.scale; s.tau += dt; const was = s.y; s.y = arc(s.tau, s.a, s.top, s.D);
    if (s.tau > (playful ? 1.4 : 2.2)) {
      s.next -= dt;
      if (s.next <= 0 && !(this.mode === 'leave' && this.clock < 0)) {
        const fast = s.v > 2.3, q = Math.random(), wide = i > 1 && this.beside(s) > 2.1; s.tau = -1.6; s.blown = false;
        if (playful && fast && wide && q < (this.mode === 'pass' ? 0.14 : 0.3)) { s.top = rnd(1.0, 2.1) + (Math.random() < 0.15 ? 0.7 : 0); s.a = 9.4; s.rollTo = Math.random() < 0.25 ? rnd(-1.2, 1.2) : 0; s.next = rnd(4, 9); }
        else if (playful && fast && q < 0.72 && i !== 0) { s.top = rnd(0.2, 0.6) * Math.min(1.2, 0.4 + s.v / 10); s.a = 8.6; s.next = rnd(0.2, 1.1) + (Math.random() < 0.2 ? rnd(2, 5) : 0); }
        else { s.top = -back + L * (this.orcas ? 0.085 : playful ? 0.1 : 0.075); s.a = this.orcas ? 0.75 : playful ? 3.2 : 1.5; s.tau = this.orcas ? -4.2 : -2.4; s.next = this.orcas ? rnd(3.5, 6) + (Math.random() < 0.25 ? 9 : 0) : playful ? rnd(0.3, 2.6) : rnd(0.8, 2.6) + (Math.random() < 0.3 ? rnd(8, 15) : 0); }
        if (c.showroom) s.top = Math.min(s.top, 0.4);
      }
    }
    // Rolling to look up at the boat between breaths.
    if (Math.abs(s.tau) > 1.8 && playful && this.mode === 'ride' && Math.random() < dt * 0.25) s.rollTo = Math.random() < 0.5 ? rnd(-0.9, 0.9) : 0; if (s.tau > 0.9 && s.tau < 1) s.rollTo = 0; s.roll += ((s.y > -0.2 && s.top < 0.8 ? 0 : s.rollTo) + clamp(s.dh * 0.45, -0.5, 0.5) - s.roll) * (1 - Math.exp(-dt * 2.4));
    const nx = Math.sin(s.h), nz = -Math.cos(s.h), leap = s.top > 0.1, line = leap ? 0.05 : -back * 0.55;
    if (was < line && s.y >= line) { s.out = true; c.splash(s.x + nx * L * 0.2, s.z + nz * L * 0.2, leap ? 0.4 * L / 2.4 : 0.14 * L / 2.4, leap); }
    if (s.out && was > line && s.y <= line) { s.out = false; c.splash(s.x + nx * L * 0.28, s.z + nz * L * 0.28, (leap ? 0.55 + s.top * 0.35 : 0.12) * L / 2.4, leap); }
    // Breath: a quick puff as the head clears the water.
    const ahead = s.tau + (0.38 * L) / s.v; if (!s.blown && ahead > -0.15 && s.tau < 0.6) { s.blown = true; const x = s.x + nx * L * 0.38, z = s.z + nz * L * 0.38, y = c.surf(x, z) + 0.15 + Math.max(0, s.y); if (this.orcas) { for (let k = 0; k < 18; k++) c.mist.puff(x + rnd(-0.1, 0.1), y + 0.3, z + rnd(-0.1, 0.1), nx * 1.5 + rnd(-0.5, 0.5), rnd(1.5, 5.4) * s.scale, nz * 1.5 + rnd(-0.5, 0.5), rnd(0.12, 0.3), rnd(1.1, 2.4), 0.3); c.event('blow', x, y, z, 0.6); } else if (c.range(x, z) < 45) for (let k = 0; k < 3; k++) c.mist.puff(x, y, z, s.vx * 0.7, rnd(1, 2.6), s.vz * 0.7, 0.09, rnd(0.4, 0.7), 0.35); }
    s.beat += ((s.out && leap ? 0.05 : s.tau > 0.2 && s.tau < 1 ? 0.5 : 1) - s.beat) * (1 - Math.exp(-dt * 5)); s.ph -= dt * (2.2 + s.v * 1.25) * (2.6 / s.s.L) ** 0.5;
  }
  /** Lay the body along its own path through the water. */
  private pose(s: Swimmer) {
    const c = this.c, S = s.s, L = S.L * s.scale, v = s.v, e = 0.36 * L;
    const m = slope(s, 0), n = slope(s, e), t = slope(s, -e), y = c.surf(s.x, s.z, 6 / L); this.write(s, y + s.y, m, s.roll, clamp((n - t) / (2 * e), -1.1 / L, 1.1 / L), clamp((n + t - 2 * m) / (2 * e * e), -1.2 / (L * L), 1.2 / (L * L)), 0.32 * s.beat, s.ph, clamp(-s.dh * 0.25 / Math.max(1, v), -0.3 / L, 0.3 / L), 0.12 * Math.sin(s.ph * 0.5 + s.seed), 0.3 * s.beat * Math.cos(s.ph - 2.2));
  }
  private write(s: Swimmer, y: number, pitch: number, roll: number, k1: number, k2: number, stroke: number, ph: number, side: number, flip: number, fluke: number, ghost = 1) {
    const S = s.s, c = this.c; if (!c.shown(s.x, s.z, S.L)) return; const i = S.n++, o = i * 4, nx = Math.sin(s.h), nz = -Math.cos(s.h), k = s.scale; pose(S.m, i, s.x, y, s.z, s.h, pitch, roll, k);
    // Bends are per metre of the unscaled body.
    S.k[o] = k1 * k; S.k[o + 1] = k2 * k * k; S.k[o + 2] = stroke; S.k[o + 3] = ph % 6.28318; S.s[o] = side * k; S.s[o + 1] = flip; S.s[o + 2] = fluke; S.s[o + 3] = S.L;
    const d = c.range(s.x, s.z), h = c.surf(s.x, s.z), e = Math.max(0.6, S.L * 0.3), sl = d < 90 ? (c.surf(s.x + nx * e, s.z + nz * e) - c.surf(s.x - nx * e, s.z - nz * e)) / (2 * e) : 0; S.g[o] = h; S.g[o + 1] = sl * nx; S.g[o + 2] = sl * nz; S.g[o + 3] = ghost * smooth(160, 60, d) * (1 - 0.5 * smooth(6, 14, c.env.now.wind));
  }

  // ---------------------------------------------------------------- whales
  private startWhale(only?: SwimmerKind, dist = 0) {
    const c = this.c, W = WHALES[REGION.id]; let q = Math.random(), k: WhaleKind | null = null; for (const w of W) { if (only ? w.kind === only : q < w.odds) { k = w; break; } q -= w.odds; } if (!k) return false;
    if (k.kind === 'orca') { if (this.mode !== 'off') return false; return this.startPod(false, true); }
    for (let i = 0; i < 16; i++) {
      const r = dist || rnd(c.race ? 170 : 115, 290), a = c.view + rnd(-0.8, 0.8) * c.half, x = c.p.x + c.p.vx * 10 + Math.sin(a) * r, z = c.p.z + c.p.vz * 10 - Math.cos(a) * r, h = c.view + (Math.random() < 0.5 ? -1 : 1) * rnd(0.9, 1.75), ex = x + Math.sin(h) * 130, ez = z - Math.cos(h) * 130;
      if (!c.deep(x, z, k.depth, ex, ez) || !c.deep(x - Math.cos(h) * 30, z - Math.sin(h) * 30, k.depth) || !c.deep(x + Math.cos(h) * 30, z + Math.sin(h) * 30, k.depth) || c.boatGap(x, z) < 60) continue;
      const w = this.fresh(this.school(k.kind, 1)); w.on = true; w.x = x; w.z = z; w.h = h; w.v = k.v; w.scale = rnd(0.88, 1.06); w.D = 0.36 * w.s.L; this.w = w; this.wk = k; this.left = Math.round(rnd(k.breaths[0], k.breaths[1])); this.wSeen = false; this.again = Math.random() < 0.55; this.leaps = Math.random() < k.breach ? 1 + Math.floor(rnd(3)) : 0; this.breath(); return true;
    }
    return false;
  }
  private breath() { const w = this.w, B = w.s.back * w.scale, L = w.s.L * w.scale; this.act = 'breath'; w.a = 0.42 * (L / 14); w.top = -B + 0.095 * L * 0.8; w.tau = -7; w.blown = false; w.out = false; }
  private puffs(w: Swimmer, x: number, y: number, z: number) {
    const [H, W, lean] = this.wk!.blow, c = this.c, nx = Math.sin(w.h), nz = -Math.cos(w.h), n = c.dt * 75, m = Math.floor(n + Math.random());
    for (let i = 0; i < m; i++) { const u = rnd(0.12, 1), vy = 2.4 * H * u * (lean ? 0.75 : 1); c.mist.puff(x + rnd(-0.1, 0.1), y + 0.2, z + rnd(-0.1, 0.1), nx * (w.v * 0.5 + lean * 3.2 * u) + nz * lean * 1.8 * u + rnd(-W, W) * 0.7, vy, nz * (w.v * 0.5 + lean * 3.2 * u) - nx * lean * 1.8 * u + rnd(-W, W) * 0.7, rnd(0.14, 0.3) + 0.075 * H * u, rnd(1.6, 3.6), rnd(0.2, 0.38)); }
  }
  private whaleStep() {
    const c = this.c, dt = c.dt, w = this.w, k = this.wk!, L = w.s.L * w.scale, nx = Math.sin(w.h), nz = -Math.cos(w.h); this.T += dt; let shown = false;
    // Give way to boats, and go down if one comes near.
    const gap = c.boatGap(w.x, w.z); if (gap < 130 && this.act !== 'breach') { const away = Math.atan2(w.x - c.p.x, c.p.z - w.z); w.h = wrap(w.h + clamp(wrap(away - w.h), -1, 1) * dt * 0.12); } if (gap < 60) this.left = 0;
    // Turn for deep water before the bottom comes up, and leave.
    if (this.act !== 'breach' && !c.deep(w.x, w.z, k.depth + 0.5, w.x + nx * 75, w.z + nz * 75)) { const s = c.ground(w.x + (nx - nz) * 60, w.z + (nz + nx) * 60) < c.ground(w.x + (nx + nz) * 60, w.z + (nz - nx) * 60) ? 1 : -1; w.h = wrap(w.h + s * dt * 0.16); this.left = 0; this.again = false; if (c.ground(w.x, w.z) > -k.depth && this.act === 'breath' && w.tau > 4) this.down(); }
    if (this.act === 'breath' || this.act === 'slip') {
      w.x += nx * w.v * dt; w.z += nz * w.v * dt; w.tau += dt; const was = w.y; w.y = arc(w.tau, w.a, w.top, w.D); w.ph -= dt * 1.1; w.beat = smooth(-1, 0, Math.abs(w.tau) - 4) * 0.8 + 0.2; const front = (0.5 - k.hole) * L, bx = w.x + nx * front, bz = w.z + nz * front;
      if (w.tau + front / w.v > -0.7 && !w.blown) { w.blown = true; this.spout = 0.95; c.event('blow', bx, c.surf(bx, bz, 0.5) + 1, bz, k.blow[0] / 2.5); c.splash(bx, bz, 0.09 * L, false); }
      if (this.spout > 0) { this.spout -= dt; this.puffs(w, bx, c.surf(bx, bz, 0.5) + 0.2, bz); }
      if (was < w.top - 0.02 * L && w.y >= w.top - 0.02 * L) c.splash(w.x, w.z, 0.1 * L, false); shown = Math.abs(w.tau) < 3.2;
      this.pose(w);
      if (this.act === 'breath' && this.left <= 0 && w.tau > -0.1 && w.tau < 0.4) { if (k.fluke) { this.act = 'dive'; this.T = 0; } else { this.act = 'slip'; w.a *= 1.35; } }
      else if (w.tau > 7 + (this.act === 'slip' ? 3 : 0)) { if (this.act === 'slip') this.down(); else { this.left--; this.breath(); w.tau = -7 - rnd(0, 0.6) * k.gap; } }
    } else if (this.act === 'dive') {
      const T = this.T * (14 / L) ** 0.4, v = w.v * (1 - smooth(1.5, 7, T) * 0.85); w.x += nx * v * dt; w.z += nz * v * dt; const y = c.surf(w.x, w.z, 0.4) + keys(T, DIVE.y) * L; w.y = y;
      this.write(w, y, keys(T, DIVE.p), 0, -keys(T, DIVE.k) / L, 0, 0.02, T, 0, 0.15, keys(T, DIVE.f)); shown = T < 8;
      const tx = w.x - nx * L * 0.42 * Math.cos(keys(T, DIVE.p)), tz = w.z - nz * L * 0.42 * Math.cos(keys(T, DIVE.p)); if (T > 3 && T < 7.5 && Math.random() < dt * 16) c.mist.puff(tx + rnd(-1.6, 1.6), y + L * 0.36 * smooth(2, 5, T), tz + rnd(-1.6, 1.6), 0, -2.5, 0, 0.12, 0.7, 0.3); if (T > 7.4 && !w.out) { w.out = true; c.splash(w.x, w.z, 0.09 * L); } if (T > 10.5) this.down();
    } else if (this.act === 'breach') this.breachStep(w, L, nx, nz);
    else {
      w.x += nx * w.v * dt; w.z += nz * w.v * dt;
      if (this.T > 0) {
        const ok = c.range(w.x, w.z) < 420 && c.range(w.x, w.z) > 85 && c.deep(w.x, w.z, k.depth, w.x + nx * 60, w.z + nz * 60) && c.boatGap(w.x, w.z) > 75;
        if (this.leaps > 0 && ok) { this.leaps--; this.act = 'breach'; this.T = 0; w.out = false; w.blown = false; this.spin = Math.random() < 0.5 ? -1 : 1; w.h = c.view + (Math.random() < 0.5 ? -1 : 1) * rnd(1.1, 2); }
        else if (this.again && ok) { this.again = false; this.left = Math.round(rnd(2, 4)); this.breath(); }
        else { this.act = 'off'; this.whaleAt = rnd(150, 330) * (c.race ? 2 : 1); }
      }
    }
    if (shown && !this.wSeen && c.inView(w.x, w.z)) { this.wSeen = true; c.sight(k.name, w.x, w.z); }
  }
  private down() { this.act = 'down'; this.T = this.leaps > 0 ? -rnd(9, 20) : -rnd(28, 60); }
  /** Out nose first, two thirds clear, turning on to the back, and down flat with a crash. */
  private breachStep(w: Swimmer, L: number, nx: number, nz: number) {
    const c = this.c, T = this.T * (14 / L) ** 0.35, top = 0.2 * L, up = 1.9, y = T < up ? top - 0.27 * L * (T - up) ** 2 : top - 0.17 * L * (T - up) ** 2.1, s = c.surf(w.x, w.z, 0.4), v = T < 4.2 ? 3.2 : 0.8; w.x += nx * v * c.dt; w.z += nz * v * c.dt;
    const pitch = keys(T, LEAP.p), roll = this.spin * keys(T, LEAP.r), flip = keys(T, LEAP.a), low = Math.max(y, -0.9 * L);
    this.write(w, s + low, pitch, roll, keys(T, LEAP.k) / L, 0, 0.05, T * 3, 0, flip, keys(T, LEAP.f)); w.y = low; if (!this.wSeen && T > 1 && c.inView(w.x, w.z, 1)) { this.wSeen = true; c.sight(this.wk!.name, w.x, w.z); }
    const wet = T > 0.45 && T < 3.4; if (wet && Math.random() < c.dt * 45) { const a = rnd(6.28); c.mist.puff(w.x + Math.cos(a) * L * 0.1, s + rnd(0, Math.max(0.5, y + 0.2 * L)), w.z + Math.sin(a) * L * 0.1, Math.cos(a), rnd(-1, 1.5), Math.sin(a), 0.3, 1.1, 0.35); }
    if (!w.out && T > 0.5) { w.out = true; c.splash(w.x, w.z, 0.14 * L); }
    if (!w.blown && T > up && y < 0.05 * L) { w.blown = true; for (const o of [-0.25, 0.05, 0.33]) c.splash(w.x + nx * o * L, w.z + nz * o * L, 0.3 * L, false); for (let i = 0; i < 70; i++) { const a = rnd(6.28), o = rnd(-0.35, 0.4) * L; c.mist.puff(w.x + nx * o + Math.cos(a) * 1.5, s + 0.4, w.z + nz * o + Math.sin(a) * 1.5, Math.cos(a) * rnd(1, 4.5), rnd(3, 9.5), Math.sin(a) * rnd(1, 4.5), rnd(0.4, 1.3), rnd(1.4, 3.2), rnd(0.3, 0.6)); } c.event('breach', w.x, s, w.z, L / 5); }
    if (T > 6.5) this.down();
  }

  // ---------------------------------------------------------------- seals and turtles
  private sealStep() {
    const c = this.c, dt = c.dt; this.sealAt -= dt;
    if (this.sealAt <= 0) {
      this.sealAt = 3; let id = -1, bd = 330; for (const l of this.ledges) { const d = c.range(l.x, l.z); if (d < bd) { bd = d; id = l.rock; } }
      if (id >= 0 && id !== this.rock.id) {
        this.rock.id = id; const list = this.ledges.filter((l) => l.rock === id).sort((a, b) => c.range(a.x, a.z) - c.range(b.x, b.z)), n = 2 + Math.floor(rnd(3.5));
        for (let i = 0; i < 5; i++) { const q = this.seals[i], l = list[Math.floor(i / 2)]; q.mode = 'off'; if (i >= n || !l) continue; const a = l.h, o = (i % 2 ? 1.7 : -0.6) + rnd(-0.3, 0.3), x = l.x + Math.cos(a) * o, z = l.z + Math.sin(a) * o, y = terrainHeight(x, z); if (y < 0.15 || y > 1.2) continue; q.mode = 'rock'; q.clock = rnd(0, 6); Object.assign(q.s, { x, z, h: a + (Math.random() < 0.5 ? 1 : -1) * rnd(0.8, 1.7), scale: rnd(0.75, 1.1), v: 0 }); }
      }
      // A head in the water now and then, even away from the rocks.
      for (let i = 5; i < 7; i++) { const q = this.seals[i]; if (q.mode !== 'off' || Math.random() > (id >= 0 ? 0.25 : 0.035)) continue; for (let k = 0; k < 6; k++) { const r = rnd(24, 60), a = c.view + rnd(-0.8, 0.8) * c.half, x = c.p.x + c.p.vx * 4 + Math.sin(a) * r, z = c.p.z + c.p.vz * 4 - Math.cos(a) * r; if (c.ground(x, z) > -2.5 || c.boatGap(x, z) < 18) continue; q.mode = 'peek'; q.clock = 0; q.lift = 0; Object.assign(q.s, { x, z, scale: rnd(0.85, 1.1), h: Math.atan2(c.p.x - x, z - c.p.z) }); break; } }
    }
    for (const q of this.seals) {
      const s = q.s, L = 2.1 * s.scale; if (q.mode === 'off') continue; q.clock += dt; const d = c.range(s.x, s.z); if (d > 380) { q.mode = 'off'; continue; } const nx = Math.sin(s.h), nz = -Math.cos(s.h);
      if (q.mode === 'peek') {
        const gap = c.boatGap(s.x, s.z), up = q.clock < 9 + (s.seed % 6) && gap > 9; q.lift += ((up ? 1 : 0) - q.lift) * (1 - Math.exp(-dt * (up ? 1.6 : 2.6))); if (!up && q.lift < 0.03) { q.mode = 'off'; continue; }
        s.h = wrap(s.h + clamp(wrap(Math.atan2(c.p.x - s.x, s.z - c.p.z) - s.h), -1, 1) * dt * 0.8); this.write(s, c.surf(s.x, s.z) + lerp(-L * 0.95, -0.335 * L, q.lift) + 0.03 * Math.sin(q.clock * 1.7), 1.25, 0, -0.55 / L, -1.9 / (L * L), 0.05, q.clock * 2, 0, 0.2, 0); continue;
      }
      if (q.mode === 'rock') {
        // Head and tail lifted off the cold stone, resting in between; everyone looks up when a boat comes by.
        const near = c.boatGap(s.x, s.z), alert = smooth(70, 30, near), idle = smooth(0.2, 0.8, Math.sin(q.clock * 0.23 + s.seed)); q.lift += (Math.max(alert, idle * 0.8) - q.lift) * (1 - Math.exp(-dt * 1.2)); const e = 0.6 * L, y1 = terrainHeight(s.x + nx * e * 0.7, s.z + nz * e * 0.7), y0 = terrainHeight(s.x - nx * e * 0.7, s.z - nz * e * 0.7), y = terrainHeight(s.x, s.z), k = 0.12 + 0.62 * q.lift; q.pitch = Math.atan2(y1 - y0, 1.4 * e); q.y = Math.max(y, (y0 + y1) / 2 - 0.05) + 0.065 * L;
        if (near < 15) { q.mode = 'slide'; s.v = 0; q.clock = 0; } this.write(s, q.y, q.pitch, 0.25 * Math.sin(s.seed), k / L, 0.5 * k / (L * L), 0, 0, 0.25 * Math.sin(q.clock * 0.4 + s.seed) / L, 0.1, 0.4 * idle, 0); continue;
      }
      // Into the water.
      let best = terrainHeight(s.x, s.z), bx = nx, bz = nz; for (let i = 0; i < 8; i++) { const a = i * 0.785, x = Math.sin(a), z = -Math.cos(a), y = terrainHeight(s.x + x * 3, s.z + z * 3); if (y < best) { best = y; bx = x; bz = z; } }
      s.v = Math.min(2.6, s.v + dt * 1.6); s.h = wrap(s.h + clamp(wrap(Math.atan2(bx, -bz) - s.h), -1, 1) * dt * 3); s.x += nx * s.v * dt; s.z += nz * s.v * dt; const y = Math.max(terrainHeight(s.x, s.z) + 0.1 * L, -0.4 - q.clock * 0.15), was = q.y; q.y = y; if (was > 0 && y <= 0) c.splash(s.x + nx * 0.6, s.z + nz * 0.6, 0.7); this.write(s, y, -0.12, 0, -0.2 / L, 0, 0.35, -q.clock * 9, 0, 0.3, 0); if (y < -0.9 || q.clock > 9) q.mode = 'off';
    }
  }
  private turtleStep() {
    const c = this.c, s = this.turtle, dt = c.dt; if (REGION.id !== 'caribbean') return;
    if (!s.on) {
      this.turtleAt -= dt; if (this.turtleAt > 0 || c.showroom) return; this.turtleAt = 4; const r = rnd(26, 45), a = c.view + rnd(-0.6, 0.6) * c.half, x = c.p.x + c.p.vx * 4 + Math.sin(a) * r, z = c.p.z + c.p.vz * 4 - Math.cos(a) * r; if (c.ground(x, z) > -3 || c.boatGap(x, z) < 14) return;
      Object.assign(s, { on: true, x, z, h: rnd(6.28), v: 0.55, D: 0.55, tau: -3, a: 0.13, top: -0.06, blown: false, scale: rnd(0.85, 1.15), next: rnd(6, 14), out: false, y: -0.55 }); this.seen2 = false;
    }
    const gap = c.boatGap(s.x, s.z); s.v += ((gap < 9 ? 1.6 : 0.55) - s.v) * dt; if (gap < 9) { s.D += dt * 0.7; if (s.tau < 0) s.tau = 1; } const bow = Math.atan2(s.x - c.p.x, c.p.z - s.z); if (gap < 14) s.h = wrap(s.h + clamp(wrap(bow - s.h), -1, 1) * dt * 0.7);
    s.x += Math.sin(s.h) * s.v * dt; s.z -= Math.cos(s.h) * s.v * dt; s.tau += dt; s.y = arc(s.tau, s.a, s.top, s.D); if (s.tau > 8) { s.next -= dt; if (s.next < 0) { s.next = rnd(6, 14); s.tau = -4.5; } }
    s.ph += dt * (1.6 + s.v * 1.5); this.write(s, c.surf(s.x, s.z, 3) + s.y, 0.12 * smooth(3, 0, Math.abs(s.tau)) + 0.04, 0.08 * Math.sin(s.ph * 0.5), 0, 0.18 * smooth(3, 0.5, Math.abs(s.tau)), 0, 0, 0, -0.1 + 0.5 * Math.sin(s.ph), 0.1 * Math.sin(s.ph));
    if (!this.seen2 && s.y > -0.2 && c.range(s.x, s.z) < 45 && c.inView(s.x, s.z)) { this.seen2 = true; c.sight('Sea turtle', s.x, s.z); } if (c.range(s.x, s.z) > 75 || s.D > 5) { s.on = false; this.turtleAt = rnd(200, 480); }
  }
  private seen2 = true;

  update() {
    const c = this.c, dt = c.dt, day = c.day > 0.12;
    if (this.mode !== 'off') this.podStep(); else { this.podAt -= dt; if (this.podAt <= 0) { this.podAt = 4; if (day && c.env.now.storm < 0.7) this.startPod(); } }
    if (!c.showroom) {
      if (this.act !== 'off') this.whaleStep(); else { this.whaleAt -= dt; if (this.whaleAt <= 0) { this.whaleAt = 5; if (day && c.env.now.storm < 0.7 && WHALES[REGION.id].length) { const got = this.startWhale(); if (!got && REGION.id === 'denmark' && Math.random() < 0.5) this.whaleAt = 240; if (got && this.orcas) this.whaleAt = 1e9; } } }
      if (SEALS[REGION.id]) this.sealStep(); this.turtleStep();
    }
    for (const s of this.schools.values()) s.flush();
  }
  /** Development: start something close to the boat. */
  show(kind: string) {
    if (kind === 'dolphins') { this.mode = 'off'; this.startPod(true); } else if (kind === 'orca') { this.mode = 'off'; this.startPod(false, true); this.whaleAt = 1e9; }
    else if (kind === 'turtle') { this.turtle.on = false; this.turtleAt = 0; } else if (kind === 'seal') this.sealAt = 0;
    else if (kind === 'breach' || kind === 'fluke') { for (let i = 0; i < 20 && !this.startWhale(WHALES[REGION.id].find((w) => kind === 'breach' ? w.breach : w.fluke)?.kind, 75); i++); if (this.act === 'off') return; if (kind === 'breach') { this.leaps = 3; this.act = 'down'; this.T = -0.5; } else this.left = 0; }
    else for (let i = 0; i < 20 && !this.startWhale(kind as SwimmerKind, 80); i++);
  }
}
