import * as THREE from 'three';
import { clamp, lerp, smooth, wrap } from '../sim/math.ts';
import { HARBOURS, ISLANDS, REGION, terrainHeight, type RegionId } from '../sim/world.ts';
import { pose } from './animalShapes.ts';
import { Flock, birdMaterial, canSit, type BirdKind } from './birds.ts';
import { rnd, type Habitat, type LifeEvent } from './habitat.ts';
import type { Atmosphere } from './sky.ts';
import { seen } from './realms.ts';

/** Airspeed m/s, beats per second, stroke, share of gliding, turn rate, wings at rest: arm, hand, sweep. */
interface Flight { v: number; f: number; amp: number; glide: number; turn: number; arm: number; hand: number; sweep: number; call?: LifeEvent['kind'] }
const FL: Record<BirdKind, Flight> = {
  herring: { v: 10, f: 2.5, amp: 0.55, glide: 0.6, turn: 0.75, arm: 0.17, hand: -0.24, sweep: 0.14, call: 'gull' }, yellowleg: { v: 10, f: 2.5, amp: 0.55, glide: 0.65, turn: 0.75, arm: 0.17, hand: -0.24, sweep: 0.14, call: 'gull' },
  blackhead: { v: 8.8, f: 3.3, amp: 0.62, glide: 0.35, turn: 0.95, arm: 0.18, hand: -0.24, sweep: 0.12, call: 'gull' }, tern: { v: 7.8, f: 2.9, amp: 0.72, glide: 0.18, turn: 1.2, arm: 0.2, hand: -0.28, sweep: 0.15, call: 'tern' }, royaltern: { v: 8.8, f: 2.7, amp: 0.66, glide: 0.25, turn: 1, arm: 0.2, hand: -0.28, sweep: 0.15, call: 'tern' },
  cormorant: { v: 14, f: 4, amp: 0.5, glide: 0.1, turn: 0.4, arm: 0.08, hand: -0.1, sweep: 0.05 }, drake: { v: 16, f: 6, amp: 0.5, glide: 0, turn: 0.5, arm: 0.1, hand: -0.1, sweep: 0.1, call: 'eider' }, duck: { v: 16, f: 6, amp: 0.5, glide: 0, turn: 0.5, arm: 0.1, hand: -0.1, sweep: 0.1, call: 'eider' }, swan: { v: 15, f: 3.1, amp: 0.5, glide: 0, turn: 0.3, arm: 0.1, hand: -0.05, sweep: 0.05 },
  eagle: { v: 9.5, f: 1.8, amp: 0.45, glide: 0.93, turn: 0.4, arm: 0.05, hand: 0.08, sweep: 0.02, call: 'eagle' }, puffin: { v: 16, f: 8, amp: 0.55, glide: 0, turn: 0.6, arm: 0.12, hand: -0.1, sweep: 0.1 }, pelican: { v: 10.5, f: 1.8, amp: 0.5, glide: 0.7, turn: 0.5, arm: 0.07, hand: -0.05, sweep: 0.06, call: 'pelican' },
  vulture: { v: 10, f: 1.6, amp: 0.4, glide: 0.97, turn: 0.35, arm: 0.1, hand: 0.06, sweep: 0.02 }, flamingo: { v: 14, f: 3.2, amp: 0.5, glide: 0, turn: 0.35, arm: 0.08, hand: -0.06, sweep: 0.04 }, feeding: { v: 14, f: 3.2, amp: 0.5, glide: 0, turn: 0.35, arm: 0.08, hand: -0.06, sweep: 0.04 },
  frigate: { v: 9, f: 1.4, amp: 0.4, glide: 0.97, turn: 0.4, arm: 0.13, hand: -0.2, sweep: 0.08 }, shearwater: { v: 13, f: 3.6, amp: 0.42, glide: 0.86, turn: 1.1, arm: -0.02, hand: -0.07, sweep: 0.03, call: 'shearwater' }, petrel: { v: 11, f: 4.6, amp: 0.5, glide: 0.6, turn: 1.3, arm: 0.02, hand: -0.08, sweep: 0.05 }, fulmar: { v: 12, f: 3.8, amp: 0.4, glide: 0.88, turn: 0.95, arm: 0, hand: -0.03, sweep: 0.02 }, albatross: { v: 14.5, f: 1.5, amp: 0.3, glide: 0.985, turn: 0.6, arm: 0.03, hand: -0.09, sweep: 0.03 }, skua: { v: 11.5, f: 2.7, amp: 0.5, glide: 0.5, turn: 0.9, arm: 0.12, hand: -0.16, sweep: 0.1, call: 'gull' },
  flyingfish: { v: 13, f: 0, amp: 0, glide: 1, turn: 0.3, arm: 0.12, hand: 0.03, sweep: 0 },
};
export type Habit = 'roam' | 'port' | 'dive' | 'line' | 'soar' | 'skim' | 'raft' | 'perch' | 'fish';
type Mode = 'off' | 'air' | 'hover' | 'plunge' | 'under' | 'follow' | 'float' | 'perch' | 'flee';
const CAST: Record<RegionId, [BirdKind, number, Habit][]> = {
  sweden: [['herring', 6, 'roam'], ['blackhead', 5, 'roam'], ['herring', 5, 'port'], ['tern', 4, 'dive'], ['cormorant', 5, 'line'], ['cormorant', 5, 'perch'], ['herring', 3, 'perch'], ['drake', 4, 'raft'], ['duck', 3, 'raft'], ['swan', 2, 'raft'], ['herring', 4, 'raft']],
  denmark: [['herring', 6, 'roam'], ['blackhead', 6, 'roam'], ['blackhead', 5, 'port'], ['tern', 4, 'dive'], ['cormorant', 6, 'line'], ['cormorant', 4, 'perch'], ['herring', 3, 'perch'], ['drake', 4, 'raft'], ['duck', 3, 'raft'], ['swan', 3, 'raft'], ['blackhead', 4, 'raft']],
  norway: [['herring', 7, 'roam'], ['herring', 5, 'port'], ['tern', 3, 'dive'], ['puffin', 7, 'line'], ['cormorant', 4, 'line'], ['eagle', 2, 'soar'], ['puffin', 5, 'raft'], ['drake', 3, 'raft'], ['cormorant', 4, 'perch'], ['herring', 3, 'perch']],
  caribbean: [['royaltern', 4, 'roam'], ['pelican', 5, 'line'], ['pelican', 3, 'dive'], ['frigate', 4, 'soar'], ['royaltern', 3, 'dive'], ['pelican', 3, 'raft'], ['pelican', 3, 'port'], ['flyingfish', 9, 'fish']],
  schlei: [['blackhead', 3, 'roam'], ['blackhead', 2, 'port'], ['cormorant', 2, 'perch'], ['swan', 2, 'raft'], ['duck', 2, 'raft']],
  mediterranean: [['yellowleg', 7, 'roam'], ['yellowleg', 5, 'port'], ['shearwater', 7, 'skim'], ['tern', 3, 'dive'], ['yellowleg', 4, 'raft'], ['yellowleg', 4, 'perch'], ['cormorant', 3, 'perch']],
  ...seen('birds'),
};

/** Who follows a ship out of sight of land, in the north and in the south. */
const OFFING: [BirdKind, number, Habit][][] = [[['fulmar', 5, 'skim'], ['shearwater', 5, 'skim'], ['herring', 3, 'roam']], [['albatross', 2, 'skim'], ['petrel', 5, 'skim'], ['shearwater', 4, 'skim']]];

interface Bird {
  k: Flight; kind: BirdKind; fly: Flock; sit: Flock | null; g: Group; i: number; mode: Mode; x: number; y: number; z: number; h: number; v: number; vy: number; turn: number; bank: number; pitch: number;
  ph: number; amp: number; beat: number; flapping: boolean; tx: number; ty: number; tz: number; clock: number; circ: number; size: number; scale: number; look: number; lookAt: number; ox: number; oz: number; dry: boolean; gx: number; gz: number; seed: number;
}
interface Group { habit: Habit; kind: BirdKind; birds: Bird[]; x: number; z: number; h: number; clock: number; live: boolean; site: number }
interface Site { x: number; y: number; z: number; h: number; rock: number }

export class Birdlife {
  readonly root = new THREE.Group(); private readonly mat: THREE.Material; private flocks: Flock[] = []; private groups: Group[] = []; private sites: Site[] = []; private region = '';
  private callAt = 3; private again: Bird | null = null; private readonly c: Habitat; private readonly at = { x: 0, z: 0 }; private readonly high: boolean;
  constructor(atm: Atmosphere, c: Habitat, high: boolean) { this.mat = birdMaterial(atm); this.c = c; this.high = high; }

  shift(dx: number, dz: number) { for (const g of this.groups) { g.x += dx; g.z += dz; for (const b of g.birds) { b.x += dx; b.z += dz; b.tx += dx; b.tz += dz; } } }
  reset() {
    if (this.region !== (this.c.sea ? 'sea' : REGION.id)) this.cast();
    this.callAt = rnd(2, 5); this.fresh = true;
    for (const g of this.groups) { g.live = false; g.clock = 0; g.site = -1; for (const b of g.birds) b.mode = 'off'; }
  }
  private fresh = true;
  private cast() {
    const sea = this.c.sea; this.region = sea ? 'sea' : REGION.id; for (const f of this.flocks) { f.mesh.removeFromParent(); f.mesh.geometry.dispose(); f.mesh.dispose(); } this.flocks = []; this.groups = [];
    const list = sea ? OFFING[this.c.south ? 1 : 0] : CAST[REGION.id], pool = new Map<string, Flock>(), sum = new Map<BirdKind, number>(); for (const [k, n] of list) sum.set(k, (sum.get(k) ?? 0) + n);
    const flock = (k: BirdKind, s: boolean) => { const key = k + s; let f = pool.get(key); if (!f) { f = new Flock(k, s, this.mat, sum.get(k)!); pool.set(key, f); this.flocks.push(f); this.root.add(f.mesh); } return f; };
    for (const [kind, n0, habit] of list) {
      const g: Group = { habit, kind, birds: [], x: 0, z: 0, h: 0, clock: 0, live: false, site: -1 }, n = this.high || n0 < 4 ? n0 : Math.ceil(n0 * 0.75);
      for (let i = 0; i < n; i++) g.birds.push({ k: FL[kind], kind, fly: flock(kind, false), sit: canSit(kind) ? flock(kind, true) : null, g, i, mode: 'off', x: 0, y: 0, z: 0, h: 0, v: 0, vy: 0, turn: 0, bank: 0, pitch: 0, ph: rnd(6.28), amp: 0, beat: 0, flapping: false, tx: 0, ty: 0, tz: 0, clock: 0, circ: 0, size: 0, scale: rnd(0.93, 1.07), look: 0, lookAt: 0, ox: 0, oz: 0, dry: false, gx: 0, gz: 0, seed: rnd(6.28) });
      this.groups.push(g);
    }
    // Low rock just above the splash zone, where birds like to rest.
    this.sites = []; if (sea) return;
    ISLANDS.forEach((s, rock) => {
      const n = s.r < 90 ? 12 : 8;
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + rnd(0.3), ux = Math.sin(a), uz = -Math.cos(a), far = s.r * s.asp * 1.5; for (let d = far; d > 2; d -= 1.5) { const h = terrainHeight(s.x + ux * d, s.z + uz * d); if (h > 0.62) { if (h < 1.5) this.sites.push({ x: s.x + ux * d, y: h, z: s.z + uz * d, h: a, rock }); break; } } }
    });
  }

  /** A point on open water around the boat, mostly where the player is looking. Result in `at`. */
  private spot(r0: number, r1: number, view: number, ahead = 0, deep = 1.5) {
    const c = this.c, at = this.at;
    for (let i = 0; i < 14; i++) { const r = rnd(r0, r1), a = Math.random() < view ? c.view + rnd(-0.85, 0.85) * c.half : rnd(6.28); at.x = c.p.x + c.p.vx * ahead + Math.sin(a) * r; at.z = c.p.z + c.p.vz * ahead - Math.cos(a) * r; if (c.ground(at.x, at.z) < -deep) return true; }
    return false;
  }
  private put(b: Bird, x: number, y: number, z: number, h: number, mode: Mode) { b.x = x; b.y = y; b.z = z; b.h = h; b.mode = mode; b.v = b.k.v; b.vy = b.turn = b.bank = b.pitch = b.circ = 0; b.size = this.fresh ? 1 : 0; b.clock = 0; b.flapping = Math.random() < 0.5; b.beat = rnd(0.5, 3); }

  // ---------------------------------------------------------------- flying
  /** Turn towards bearing `H`, climb towards `Y`, move, and beat the wings when height or speed is needed. */
  private wing(b: Bird, H: number, Y: number, V: number, turn = b.k.turn, climb = 2.4) {
    const c = this.c, dt = c.dt, sx = Math.sin(b.h), sz = -Math.cos(b.h);
    // Over a hill if it can be done, else round it.
    const g0 = c.ground(b.x, b.z), g1 = c.ground(b.x + sx * V * 1.3, b.z + sz * V * 1.3), g2 = c.ground(b.x + sx * V * 3.5, b.z + sz * V * 3.5), hill = Math.max(g0, g1, g2);
    if (hill > 0) { Y = Math.max(Y, hill + 5); climb = 4.5; if (g2 > b.y + 5 || g1 > b.y) H = b.h + (c.ground(b.x + (sx - sz) * V * 2, b.z + (sz + sx) * V * 2) < c.ground(b.x + (sx + sz) * V * 2, b.z + (sz - sx) * V * 2) ? 1.6 : -1.6); if (b.y < g0 + 2.5) b.y += (g0 + 2.5 - b.y) * Math.min(1, dt * 6); }
    if (this.clear(b)) Y = Math.max(Y, b.y + 3); const dh = wrap(H - b.h);
    b.turn += (clamp(dh * 1.5, -turn, turn) - b.turn) * (1 - Math.exp(-dt * 2.6)); b.h = wrap(b.h + b.turn * dt); b.v += (V - b.v) * (1 - Math.exp(-dt * 0.9));
    const want = clamp((Y - b.y) * 0.7, -climb * 1.3, climb); b.vy += (want - b.vy) * (1 - Math.exp(-dt * 2)); b.y += b.vy * dt;
    b.x += (Math.sin(b.h) * b.v + c.wx * 0.3) * dt; b.z += (-Math.cos(b.h) * b.v + c.wz * 0.3) * dt;
    this.attitude(b, Math.atan((b.v * b.turn) / 9.81) * 1.25); this.beatClock(b, b.vy > 0.5 || b.v < V * 0.85);
  }
  /** Give rigging and camera a wide berth. */
  private clear(b: Bird) {
    const c = this.c, dt = c.dt, px = b.x - c.p.x, pz = b.z - c.p.z, d = Math.hypot(px, pz) || 1, R = c.p.spec.hull.loa * 0.55 + 2.5, near = d < R && b.y < c.p.spec.mast.height + 2.5;
    if (near) { const q = (R - d) * 2.2 * dt; b.x += (px / d) * q; b.z += (pz / d) * q; }
    const ex = b.x - c.cam.x, ey = b.y - c.cam.y, ez = b.z - c.cam.z, e = Math.hypot(ex, ey, ez); if (e < 4.5) { const q = ((4.5 - e) * 4 * dt) / (e + 0.1); b.x += ex * q; b.y += Math.abs(ey) * q; b.z += ez * q; }
    return near;
  }
  private attitude(b: Bird, bank: number, pitch = Math.atan2(b.vy, Math.max(4, b.v)) * 0.8 + 0.04) { const q = 1 - Math.exp(-this.c.dt * 4); b.bank += (clamp(bank, -1.25, 1.25) - b.bank) * q; b.pitch += (pitch - b.pitch) * q; }
  private beatClock(b: Bird, need: boolean) {
    const k = b.k; b.beat -= this.c.dt;
    if (need) { b.flapping = true; b.beat = Math.max(b.beat, 0.6); } else if (b.beat <= 0) { b.flapping = !b.flapping && k.glide < 1; const g = k.glide / (1 - k.glide + 0.02); b.beat = b.flapping ? rnd(1, 2.6) : rnd(0.7, 1.4) * clamp(g * 1.8, 0, 14); if (k.glide < 0.05) b.flapping = true; }
    this.stroke(b, b.flapping ? 1 : 0, 1);
  }
  private stroke(b: Bird, amp: number, rate: number) { b.amp += (amp - b.amp) * (1 - Math.exp(-this.c.dt * 5)); b.ph += this.c.dt * 6.283 * b.k.f * rate * (0.94 + 0.12 * ((b.seed * 7) % 1)); }

  private roam(b: Bird, base: { x: number; z: number } | null) {
    const c = this.c, k = b.k; b.clock -= c.dt;
    const d = Math.hypot(b.tx - b.x, b.tz - b.z);
    if (b.circ) { if (b.clock <= 0) b.circ = 0; else { this.wing(b, b.h + b.circ, b.ty, k.v * 0.92, Math.abs(b.circ)); return; } }
    if (d < 9 || b.clock <= 0) {
      if (base) { b.tx = base.x + rnd(-70, 70); b.tz = base.z + rnd(-70, 70); } else { this.spot(18, 105, 0.8, 4, -99); b.tx = this.at.x; b.tz = this.at.z; }
      b.ty = Math.max(rnd(3.5, 13) + (Math.random() < 0.25 ? 10 : 0), c.ground(b.tx, b.tz) + 7); b.clock = rnd(8, 18);
      if (d < 9 && Math.random() < 0.38) { b.circ = (Math.random() < 0.5 ? -1 : 1) * rnd(0.28, 0.42); b.clock = rnd(8, 20); b.ty = b.y + rnd(2, 9); }
      // Now and then one hangs beside the boat for a while.
      if (!base && c.speed > 2 && c.speed < 9 && c.range(b.x, b.z) < 70 && Math.random() < 0.3 && !b.g.birds.some((q) => q.mode === 'follow' && q !== b && Math.random() < 0.8)) { b.mode = 'follow'; b.clock = rnd(14, 34); b.ox = rnd(-0.3, 0.5) * c.p.spec.hull.loa + rnd(0, 5); b.oz = (Math.random() < 0.5 ? -1 : 1) * rnd(4.5, 8.5); b.ty = rnd(3, 5) + c.p.spec.mast.height * rnd(0.1, 0.5); }
    }
    this.wing(b, Math.atan2(b.tx - b.x, b.z - b.tz), Math.max(b.ty, c.ground(b.x + Math.sin(b.h) * 25, b.z - Math.cos(b.h) * 25) + 6), k.v);
  }
  private follow(b: Bird) {
    const c = this.c, p = c.p, fx = Math.sin(p.heading), fz = -Math.cos(p.heading), t = c.t + b.seed * 9; b.clock -= c.dt;
    const l = b.ox + Math.sin(t * 0.31) * 2, s = b.oz + Math.sin(t * 0.43) * 1.3, gx = p.x + fx * l - fz * s, gz = p.z + fz * l + fx * s, dx = gx - b.x, dz = gz - b.z, d = Math.hypot(dx, dz);
    if (b.clock <= 0 || c.speed < 1.6 || c.speed > 10 || d > 130) { b.mode = 'air'; b.clock = 0; b.v = Math.max(b.k.v * 0.8, Math.hypot(b.gx, b.gz)); return; }
    // Held by the wind: it steers through the air, not over the water.
    const q = Math.min(1, 9 / (d * 0.5 + 0.01)) * 0.5, k = 1 - Math.exp(-c.dt * 1.6); b.gx += (p.vx + dx * q - b.gx) * k; b.gz += (p.vz + dz * q - b.gz) * k; b.x += b.gx * c.dt; b.z += b.gz * c.dt;
    { const px = b.x - p.x, pz = b.z - p.z, r = Math.hypot(px, pz) || 1, R = 0.5 * p.spec.hull.beam + 2.4; if (r < R && b.y < p.spec.mast.height + 2) { b.x += (px / r) * (R - r) * Math.min(1, c.dt * 8); b.z += (pz / r) * (R - r) * Math.min(1, c.dt * 8); } }
    const ax = b.gx - c.wx * 0.7, az = b.gz - c.wz * 0.7, dh = wrap(Math.atan2(ax, -az) - b.h); b.turn += (clamp(dh * 1.5, -1, 1) - b.turn) * (1 - Math.exp(-c.dt * 2.6)); b.h = wrap(b.h + b.turn * c.dt); b.v = Math.hypot(ax, az);
    const vy = clamp((c.surf(b.x, b.z, 0.5) + b.ty + Math.sin(t * 0.5) * 0.7 - b.y) * 0.6, -1.6, 1.6); b.vy += (vy - b.vy) * (1 - Math.exp(-c.dt * 2)); b.y += b.vy * c.dt;
    this.attitude(b, b.turn * 0.7 + Math.sin(t * 1.1) * 0.06, b.vy * 0.06 + 0.05); this.beatClock(b, b.vy > 0.6 || d > 15); if (Math.random() < c.dt * 0.12) b.lookAt = rnd(-0.6, 0.6);
  }
  private dive(b: Bird) {
    const c = this.c, k = b.k, pel = b.kind === 'pelican', dt = c.dt; b.clock -= dt;
    if (b.mode === 'air') {
      const d = Math.hypot(b.tx - b.x, b.tz - b.z);
      if (d < 7 || b.clock < -14) {
        const good = d < 7 && c.ground(b.x, b.z) < -2 && b.y < b.ty + 3 && c.boatGap(b.x, b.z) > 7 && Math.hypot(b.x + c.p.vx * -2 - c.p.x, b.z - c.p.vz * 2 - c.p.z) > 7;
        if (good && b.circ > 0) { b.circ = 0; if (pel) { b.mode = 'plunge'; b.vy = 0; return; } b.mode = 'hover'; b.clock = rnd(1.6, 4); return; }
        this.spot(16, 70, 0.8, 3, 2.5); b.tx = this.at.x; b.tz = this.at.z; b.ty = pel ? rnd(8, 14) : rnd(5, 9); b.clock = rnd(0, 6); b.circ = Math.random() < 0.7 ? 1 : 0;
      }
      this.wing(b, Math.atan2(b.tx - b.x, b.z - b.tz), Math.max(b.ty, c.ground(b.x, b.z) + 6), k.v);
    } else if (b.mode === 'hover') {
      // Into the wind, body up, wings beating fast and shallow, eyes down.
      const dh = wrap(Math.atan2(-c.wx, c.wz) - b.h); b.turn = clamp(dh * 2, -2, 2); b.h += b.turn * dt; b.v *= Math.exp(-dt * 1.8); b.x += Math.sin(b.h) * b.v * dt; b.z -= Math.cos(b.h) * b.v * dt; b.y += Math.sin(c.t * 2.3 + b.seed) * 0.12 * dt; b.vy = 0;
      this.attitude(b, 0, 0.5); this.stroke(b, 0.95, 1.5); if (b.clock <= 0) { if (Math.random() < 0.72) { b.mode = 'plunge'; b.vy = 0; } else { b.mode = 'air'; b.clock = -99; } }
    } else if (b.mode === 'plunge') {
      b.vy -= (pel ? 10 : 13) * dt; b.v += ((pel ? 5 : 2.2) - b.v) * (1 - Math.exp(-dt * 1.5)); b.y += b.vy * dt; b.x += Math.sin(b.h) * b.v * dt; b.z -= Math.cos(b.h) * b.v * dt;
      this.attitude(b, pel ? 0.5 * Math.sin(b.seed) : 0, -1.35); b.amp *= Math.exp(-dt * 6);
      if (b.y < c.surf(b.x, b.z) + 0.1) { c.splash(b.x, b.z, pel ? 1.1 : 0.4); b.mode = pel ? 'float' : 'under'; b.clock = pel ? rnd(5, 11) : rnd(0.5, 1); b.v = b.vy = 0; b.pitch = b.bank = 0; }
    } else if (b.mode === 'under' && b.clock <= 0) { b.y = c.surf(b.x, b.z); b.mode = 'air'; b.v = 3; b.vy = 1.6; b.pitch = 0.5; b.clock = -99; b.circ = 0; b.flapping = true; b.beat = 3; b.amp = 1; c.splash(b.x, b.z, 0.25, false); }
    else if (b.mode === 'float') { this.bob(b, 0.3); if (b.clock <= 0 || c.boatGap(b.x, b.z) < 9) { b.mode = 'air'; b.v = 3; b.vy = 0.9; b.clock = -99; b.circ = 0; b.flapping = true; b.beat = 4; b.amp = 1; c.splash(b.x, b.z, 0.5, false); } }
  }
  /** Floating: rides the slope of the waves. */
  private bob(b: Bird, v: number) {
    const c = this.c, sx = Math.sin(b.h), sz = -Math.cos(b.h); if (c.ground(b.x + sx * 1.5, b.z + sz * 1.5) < -0.6) { b.x += sx * v * c.dt; b.z += sz * v * c.dt; } else b.h += c.dt; const y = c.surf(b.x, b.z), q = 1 - Math.exp(-c.dt * 6); b.y += (y - b.y) * (1 - Math.exp(-c.dt * 14)); if (Math.abs(y - b.y) > 1) b.y = y;
    if (c.range(b.x, b.z) < 90) { b.pitch += (clamp((c.surf(b.x + sx * 0.7, b.z + sz * 0.7) - y) / 0.7, -0.4, 0.4) * 0.7 - b.pitch) * q; b.bank += (clamp((y - c.surf(b.x - sz * 0.7, b.z + sx * 0.7)) / 0.7, -0.4, 0.4) * 0.6 - b.bank) * q; }
    if (Math.random() < c.dt * 0.3) b.lookAt = Math.random() < 0.4 ? 0 : rnd(-1.1, 1.1);
  }

  // ---------------------------------------------------------------- groups
  private start(g: Group) {
    const c = this.c, first = this.fresh, n = g.birds.length, at = this.at, far = first ? [30, 120] : [130, 210];
    if (g.habit === 'roam' || g.habit === 'dive') {
      // One at a time, so that they do not turn up in a clump.
      let any = false; for (const b of g.birds) if (b.mode === 'off' && (first || !any)) { any = true; this.spot(far[0], far[1], first ? 0.6 : 0.85, first ? 0 : 7, g.habit === 'dive' ? 2 : -99); this.put(b, at.x, Math.max(rnd(5, 16), c.ground(at.x, at.z) + 8), at.z, rnd(6.28), 'air'); b.tx = b.x; b.tz = b.z; }
      g.live = true; g.clock = rnd(0.6, 2.5);
    } else if (g.habit === 'port') {
      let best = -1, bd = 750; HARBOURS.forEach((h, i) => { const d = c.range(h.x, h.z); if (d < bd) { bd = d; best = i; } }); g.clock = 5; if (best < 0) return;
      const h = HARBOURS[best]; g.x = h.x + Math.sin(h.dir) * 45; g.z = h.z - Math.cos(h.dir) * 45; g.live = true; for (const b of g.birds) { const x = g.x + rnd(-60, 60), z = g.z + rnd(-60, 60); this.put(b, x, Math.max(rnd(6, 20), c.ground(x, z) + 8), z, rnd(6.28), 'air'); b.tx = b.x; b.tz = b.z; }
    } else if (g.habit === 'line') {
      g.clock = 6;
      for (let i = 0; i < 10; i++) {
        // A straight run that crosses the picture well clear of the boat.
        const r = rnd(32, 85), a = c.view + rnd(-0.6, 0.6) * c.half, mx = c.p.x + c.p.vx * 9 + Math.sin(a) * r, mz = c.p.z + c.p.vz * 9 - Math.cos(a) * r, h = c.view + (Math.random() < 0.5 ? 1 : -1) * rnd(0.9, 2), run = first ? rnd(20, 120) : 175, x = mx - Math.sin(h) * run, z = mz + Math.cos(h) * run;
        if (!c.deep(x, z, 0.5, mx + Math.sin(h) * 160, mz - Math.cos(h) * 160) || (!first && c.range(x, z) < 110)) continue;
        g.x = x; g.z = z; g.h = h; g.live = true; for (const b of g.birds) { b.ox = -b.i * 1.15 * (b.k.v > 12 ? 1.5 : 1.8) - 0.4 * Math.random(); b.oz = (b.i % 2 && n > 4 ? -1 : 1) * b.i * 0.75; this.put(b, x + Math.sin(h) * b.ox + Math.cos(h) * b.oz, 3, z - Math.cos(h) * b.ox + Math.sin(h) * b.oz, h, 'air'); b.y = this.lineHeight(b); b.ph = -b.i * 0.7; } return;
      }
    } else if (g.habit === 'soar') {
      // Eagles keep to the nearest high ground, frigatebirds hang anywhere.
      let H = 60, lx = 0, lz = 0; if (g.kind === 'eagle') for (let i = 0; i < 24; i++) { const a = (i / 24) * 6.28, r = 250 + (i % 3) * 350, x = c.p.x + Math.sin(a) * r, z = c.p.z - Math.cos(a) * r, y = c.ground(x, z) - r * 0.06; if (y > H) { H = y; lx = Math.sin(a); lz = -Math.cos(a); } }
      const r = lx || lz ? 130 : rnd(70, 130), a = lx || lz ? Math.atan2(lx, -lz) + rnd(-0.3, 0.3) : c.view + rnd(-0.5, 0.5) * c.half; g.x = c.p.x + c.p.vx * 14 + Math.sin(a) * r; g.z = c.p.z + c.p.vz * 14 - Math.cos(a) * r; g.live = true; g.clock = rnd(45, 90);
      for (const b of g.birds) { b.circ = rnd(0.2, 0.32) * (b.i % 2 ? 1 : -1); b.ty = rnd(30, 52) + b.i * 7; const q = rnd(6.28), R = first ? 30 : 170; this.put(b, g.x + Math.sin(q) * R, b.ty, g.z - Math.cos(q) * R, q + 1.6, 'air'); b.circ = 0; }
    } else if (g.habit === 'skim') {
      if (!this.spot(far[0], far[1], 0.8, 6, 5)) { g.clock = 3; return; } const x = at.x, z = at.z; g.h = rnd(6.28); g.live = true; g.clock = 0; this.leg(g); for (const b of g.birds) { b.ox = rnd(-16, 16); b.oz = rnd(-16, 16); this.put(b, x + b.ox, 2, z + b.oz, g.h, 'air'); b.ph = rnd(6.28); b.seed = rnd(6.28); }
    } else if (g.habit === 'raft') {
      g.clock = 4; const near = g.kind === 'swan';
      for (let i = 0; i < 6; i++) {
        if (!this.spot(first ? 28 : 100, first ? 110 : 190, 0.75, first ? 0 : 8, 1.5)) continue; const { x, z } = at; if (c.boatGap(x, z) < 22) continue;
        // Swans stay within reach of a shore.
        if (near) { let shore = false; for (let q = 0; q < 8; q++) if (c.ground(x + Math.sin(q * 0.785) * 160, z - Math.cos(q * 0.785) * 160) > 0) shore = true; if (!shore) continue; }
        g.x = x; g.z = z; g.live = true; g.h = rnd(6.28); const s = near ? 3.5 : 1.5; for (const b of g.birds) { const a = b.i * 2.4, r = s * Math.sqrt(b.i + 0.4) * rnd(0.8, 1.2); b.ox = Math.sin(a) * r; b.oz = -Math.cos(a) * r; this.put(b, x + b.ox, 0, z + b.oz, g.h + rnd(-0.5, 0.5), 'float'); b.y = c.surf(b.x, b.z); b.clock = rnd(0, 1.4); } return;
      }
    } else if (g.habit === 'perch') {
      g.clock = 2.5; let best = -1, bd = first ? 420 : 380; for (const s of this.sites) { const d = c.range(s.x, s.z); if (d < bd && (first || d > 90)) { bd = d; best = s.rock; } } if (best < 0) return;
      const list = this.sites.filter((s) => s.rock === best).sort((a, b) => c.range(a.x, a.z) - c.range(b.x, b.z)); if (!list.length) return; g.live = true; g.site = best;
      for (const b of g.birds) { const s = list[Math.min(list.length - 1, Math.floor(b.i / 2) + (g.kind === 'cormorant' ? 0 : 1))], a = b.i * 2.1 + rnd(0.5), r = 0.8 + b.i * 0.35, x = s.x + Math.sin(a) * r, z = s.z - Math.cos(a) * r, y = terrainHeight(x, z); if (y < 0.3) { b.mode = 'off'; continue; } this.put(b, x, y, z, rnd(6.28), 'perch'); b.dry = b.kind === 'cormorant' && Math.random() < 0.4; b.clock = rnd(0, 1); }
    } else {
      // Flushed by the bow.
      const p = c.p; if (!c.deep(p.x, p.z, 6) || c.speed < 2 || c.showroom) { g.clock = 6; return; } g.live = true; const L = p.spec.hull.loa, fx = Math.sin(p.heading), fz = -Math.cos(p.heading), side = Math.random() < 0.5 ? -1 : 1, l = L * 0.5 + rnd(9, 16), s = side * rnd(2, 6);
      g.x = p.x + fx * l - fz * s; g.z = p.z + fz * l + fx * s; g.h = p.heading + side * rnd(0.35, 0.9); for (const b of g.birds) { this.put(b, g.x + rnd(-2.5, 2.5), -0.4, g.z + rnd(-2.5, 2.5), g.h + rnd(-0.25, 0.25), 'air'); b.clock = -rnd(0, 0.9); b.ty = rnd(2.2, 4.4); b.oz = rnd(0.5, 1.2); b.size = 1; b.v = 0; }
    }
  }
  private lineHeight(b: Bird) { const c = this.c, s = Math.max(c.surf(b.x, b.z, 0.8), c.ground(b.x, b.z) + 3); return s + (b.kind === 'pelican' ? 0.75 : b.kind === 'puffin' ? 2.6 : 1.3) + 0.35 * Math.sin(c.t * 0.5 + b.i * 0.6); }
  /** Next long reach of a flock of shearwaters. */
  private leg(g: Group) { for (let i = 0; i < 8; i++) { this.spot(30, 95, 0.8, 8, 5); if (Math.hypot(this.at.x - g.x, this.at.z - g.z) > 60) break; } g.x = this.at.x; g.z = this.at.z; g.clock = rnd(12, 20); }

  private run(g: Group) {
    const c = this.c, dt = c.dt; g.clock -= dt; const lively = c.lively > 0.35;
    if (!g.live) { if (g.clock <= 0 && (lively || g.habit === 'raft' || g.habit === 'perch' || (c.lively > 0.12 && g.habit === 'roam' && g.kind !== 'blackhead'))) this.start(g); return; }
    let left = 0;
    for (const b of g.birds) {
      if (b.mode === 'off') continue; left++; const d = c.range(b.x, b.z);
      if (b.mode === 'flee') { b.clock -= dt; const T = 3 - b.clock; this.wing(b, g.h + Math.sin(b.seed) * 0.3, c.surf(b.x, b.z, 0.8) + (T < 2 ? 0.35 : 1.5 + T * 0.25), T < 2 ? 4 + T * 4.5 : b.k.v); b.y = Math.max(b.y, c.surf(b.x, b.z) + 0.12); b.pitch = Math.max(b.pitch, 0.25 * smooth(2.5, 0.5, T)); b.flapping = true; b.beat = 1; if (T < 1.8 && b.g.habit === 'raft' && Math.random() < dt * 5) c.splash(b.x, b.z, 0.18, Math.random() < 0.3); if (d > 230 || b.clock < -40) b.mode = 'off'; continue; }
      if (d > (g.habit === 'soar' || g.habit === 'port' ? 520 : g.habit === 'perch' ? 480 : 270)) { b.mode = 'off'; continue; }
      if (!lively && (b.mode === 'air') && g.habit !== 'roam' && g.habit !== 'line' && g.habit !== 'fish') { b.mode = 'flee'; b.clock = 3; continue; }
      if (b.mode === 'follow') this.follow(b);
      else if (g.habit === 'roam') this.roam(b, null); else if (g.habit === 'port') this.roam(b, g); else if (g.habit === 'dive') this.dive(b);
      else if (g.habit === 'line') {
        // Each keeps its place on the leader's wing; pelicans pass the wing beats down the line.
        let lead = b; for (const q of g.birds) if (q.mode === 'air') { lead = q; break; } let H = g.h, V = b.k.v; const y = this.lineHeight(b);
        if (b !== lead) { const l = b.ox - lead.ox, s = b.oz - lead.oz, gx = lead.x + Math.sin(g.h) * l + Math.cos(g.h) * s, gz = lead.z - Math.cos(g.h) * l + Math.sin(g.h) * s, along = (gx - b.x) * Math.sin(g.h) - (gz - b.z) * Math.cos(g.h), off = (gx - b.x) * Math.cos(g.h) + (gz - b.z) * Math.sin(g.h); H += clamp(off * 0.15, -0.3, 0.3); V += clamp(along * 0.5, -2, 3); }
        this.wing(b, H + 0.06 * Math.sin(c.t * 0.4 + b.i), y, V); if (b.kind === 'pelican') { const w = Math.sin(c.t * 0.8 - b.i * 0.5); b.flapping = w > 0.15; b.beat = 1; }
      } else if (g.habit === 'soar') {
        const dx = b.x - g.x, dz = b.z - g.z, r = Math.hypot(dx, dz) || 1, s = b.i % 2 ? 1 : -1, R = 30 + b.i * 9, a = Math.atan2(dx, -dz) + s * (Math.PI / 2 - clamp((R - r) / R, -1, 1) * 1.1);
        this.wing(b, a, b.ty + 5 * Math.sin(c.t * 0.05 + b.seed), b.k.v); if (b.i === 0 && g.clock <= 0) { g.clock = rnd(40, 80); if (d > 160 && !c.inView(b.x, b.z) && g.kind !== 'eagle') { g.x = c.p.x + c.vx * 100; g.z = c.p.z + c.vz * 100; } }
        if (b.i === 0) { g.x += (c.p.vx * 0.85) * dt; g.z += (c.p.vz * 0.85) * dt; }
      } else if (g.habit === 'skim') {
        // Wheel up into the wind, bank over, slide down into the next trough: a stiff-winged zigzag.
        if (b.i === 0 && (g.clock <= 0 || Math.hypot(b.x - g.x, b.z - g.z) < 25)) this.leg(g);
        const w = c.t * 0.95 + b.seed, H = Math.atan2(g.x + b.ox - b.x, b.z - g.z - b.oz), up = 0.5 - 0.5 * Math.cos(w); this.wing(b, H + 0.95 * Math.sin(w + 0.6), c.surf(b.x, b.z, 1.2) + 0.45 + 4.2 * up * up * clamp(c.env.now.wind / 8, 0.25, 1.3), b.k.v, 1.25, 3.2); b.y = Math.max(b.y, c.surf(b.x, b.z) + 0.3); if (b.vy > 0.5 && b.y > 1) { b.flapping = Math.sin(w * 0.5) > 0.8; }
      } else if (b.mode === 'float') {
        const gap = c.boatGap(b.x, b.z), scare = (g.kind === 'swan' ? 7 : 11) + c.speed * 1.7;
        if (gap < scare) { b.clock -= dt; if (b.clock <= 0) this.flush(b, g); }
        // Paddle back to the others, or away from a boat that is getting close.
        const hx = g.x + b.ox - b.x, hz = g.z + b.oz - b.z, r = Math.hypot(hx, hz), run = gap < scare * 1.9, H = run ? Math.atan2(b.x - c.p.x, c.p.z - b.z) : r > 1.2 ? Math.atan2(hx, -hz) : b.h; b.h = wrap(b.h + clamp(wrap(H - b.h), -0.8, 0.8) * dt); this.bob(b, run ? 0.9 : 0.12 + Math.min(0.5, r * 0.15)); if (run) { const x = g.x + (b.x - c.p.x) / d * 0.25 * dt, z = g.z + (b.z - c.p.z) / d * 0.25 * dt; if (c.ground(x, z) < -1.2) { g.x = x; g.z = z; } }
      } else if (b.mode === 'perch') { if (Math.random() < dt * 0.4) b.lookAt = Math.random() < 0.3 ? 0 : rnd(-1.2, 1.2); if (c.boatGap(b.x, b.z) < 16) { b.clock -= dt; if (b.clock <= 0) this.flush(b, g); } }
      else if (g.habit === 'fish') {
        b.clock += dt; if (b.clock < 0) continue; if (b.v === 0) { b.v = 12.5; b.vy = b.ty; b.y = c.surf(b.x, b.z); c.splash(b.x, b.z, 0.12, false); }
        b.vy -= (b.vy > 0 ? 7 : 1.1 * b.oz) * dt; b.y += b.vy * dt; b.x += Math.sin(b.h) * b.v * dt; b.z -= Math.cos(b.h) * b.v * dt; b.v -= 1.3 * dt; b.pitch = b.vy * 0.05 + 0.06; b.bank = 0.12 * Math.sin(b.clock * 3 + b.seed); if (b.y < c.surf(b.x, b.z) && b.clock > 0.2) { c.splash(b.x, b.z, 0.16, false); b.mode = 'off'; }
      }
    }
    if (g.habit === 'roam' || g.habit === 'dive') { if (g.clock <= 0) this.start(g); }
    else if (!left) { g.live = false; g.clock = g.habit === 'fish' ? rnd(45, 110) : g.habit === 'line' ? rnd(12, 40) : g.habit === 'perch' ? 12 : rnd(8, 25); }
  }
  /** Up and away, running along the surface at first. */
  private flush(b: Bird, g: Group) {
    const c = this.c; if (b.mode === 'flee') return; const first = !g.birds.some((q) => q.mode === 'flee'); if (first) { const a = Math.atan2(b.x - c.p.x, c.p.z - b.z), w = Math.atan2(-c.wx, c.wz); g.h = a + clamp(wrap(w - a), -0.9, 0.9); if (b.k.call) c.event(b.k.call, b.x, b.y, b.z, 1); }
    b.mode = 'flee'; b.clock = 3; b.v = 2; b.vy = 0.5; b.amp = 1; b.dry = false; b.h += clamp(wrap(g.h - b.h), -1.2, 1.2); if (g.habit === 'raft') c.splash(b.x, b.z, 0.3, first);
  }

  private draw(b: Bird) {
    const c = this.c, k = b.k; if (b.mode === 'off' || b.mode === 'under' || (b.g.habit === 'fish' && b.clock < 0)) return;
    b.size = Math.min(1, b.size + c.dt * 0.9); const s = b.scale * (b.size < 1 ? smooth(0, 1, b.size) : 1); b.look += (b.lookAt - b.look) * (1 - Math.exp(-c.dt * 7)); if (!c.shown(b.x, b.z)) return;
    if ((b.mode === 'float' || b.mode === 'perch') && b.sit && !b.dry) {
      const f = b.sit, i = f.n++; pose(f.m, i, b.x, b.y + (b.mode === 'perch' ? (b.kind === 'cormorant' ? -0.08 : 0.125 * (k === FL.blackhead ? 0.67 : 1)) : -0.012), b.z, b.h, b.mode === 'perch' ? 0 : b.pitch, b.mode === 'perch' ? 0 : b.bank, s); f.b[i * 4] = 0; f.b[i * 4 + 1] = b.mode === 'perch' ? 1 : 0; f.b[i * 4 + 2] = b.look; f.b[i * 4 + 3] = 0; return;
    }
    const f = b.fly, i = f.n++, o = i * 4;
    if (b.dry) { // Hung out to dry.
      pose(f.m, i, b.x, b.y + 0.33, b.z, b.h, 1.05, 0, s); const w = 0.05 * Math.sin(c.t * 9 + b.seed) * smooth(0.6, 1, Math.sin(c.t * 0.4 + b.seed)); f.a[o] = 0.1 + w; f.a[o + 1] = -0.25 + w; f.a[o + 2] = 0.5; f.a[o + 3] = 0; f.b.fill(0, o, o + 4); return;
    }
    // The downstroke takes longer than the recovery, and the hand lags behind the arm and folds on the way up.
    const q = b.ph + 0.3 * Math.sin(b.ph), A = b.amp * k.amp, sn = Math.sin(q), cs = Math.cos(q), dive = b.mode === 'plunge' ? smooth(0, -4, b.vy) : 0, soft = Math.sin(c.t * 1.7 + b.seed) * 0.02;
    pose(f.m, i, b.x, b.y - sn * A * 0.12 * k.v * 0.08, b.z, b.h, b.pitch, b.bank, s);
    f.a[o] = lerp(k.arm * (1 - 0.5 * b.amp) + A * sn + A * 0.12 + soft, 0.25, dive); f.a[o + 1] = lerp(k.hand + A * (0.85 * Math.sin(q - 1.15) - 0.1) + soft, -0.1, dive); f.a[o + 2] = lerp(k.sweep + A * 0.55 * Math.max(0, cs), b.kind === 'pelican' ? 1.1 : 1.25, dive); f.a[o + 3] = 0.24 * A * cs;
    f.b[o] = b.mode === 'hover' ? -0.5 : clamp(-b.vy * 0.05, -0.2, 0.2); f.b[o + 1] = 0; f.b[o + 2] = 0; f.b[o + 3] = b.mode === 'hover' ? 0.9 : clamp(Math.abs(b.bank) * 0.8 - 0.1, 0, 0.7) * (k.glide > 0.3 ? 1 : 0.3);
  }

  private calls() {
    const c = this.c; this.callAt -= c.dt; if (this.callAt > 0) return;
    if (this.again) { const b = this.again; this.again = null; this.callAt = rnd(2.5, 9) / Math.max(0.25, c.lively); if (b.mode !== 'off') c.event(b.k.call!, b.x, b.y, b.z, rnd(0.6, 1)); return; }
    let best: Bird | null = null, bd = 160; for (let i = 0; i < 7; i++) { const g = this.groups[Math.floor(rnd(this.groups.length))], b = g.birds[Math.floor(rnd(g.birds.length))]; if (!b.k.call || b.mode === 'off' || b.mode === 'under') continue; const d = c.range(b.x, b.z) * rnd(0.6, 1.4); if (d < bd) { bd = d; best = b; } }
    this.callAt = rnd(2.5, 9) / Math.max(0.25, c.lively); if (!best) return; c.event(best.k.call!, best.x, best.y, best.z, rnd(0.7, 1.1)); if (Math.random() < 0.35) { this.again = best; this.callAt = rnd(0.7, 1.6); }
  }
  update() {
    for (const g of this.groups) { this.run(g); for (const b of g.birds) this.draw(b); }
    this.fresh = false; for (const f of this.flocks) f.flush(); this.calls();
  }
  /** Development: bring one habit of one kind to the boat. */
  show(kind: string) { for (const g of this.groups) if (g.kind === kind || g.habit === kind) { for (const b of g.birds) b.mode = 'off'; this.fresh = true; this.start(g); this.fresh = false; } }
  /** How many birds are flying in the picture, for tests. */
  visible(r = 200) { let n = 0; for (const g of this.groups) for (const b of g.birds) if (b.mode !== 'off' && this.c.range(b.x, b.z) < r && this.c.inView(b.x, b.z, 1)) n++; return n; }
}
