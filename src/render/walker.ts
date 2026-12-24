import * as THREE from 'three';
import type { Mate } from '../game/company.ts';
import { mergeGeometries as merged } from 'three/addons/utils/BufferGeometryUtils.js';
import { deckOf, headroom, type Deck } from '../game/deck.ts';
import { Walker } from '../game/walk.ts';
import type { BoatSim } from '../sim/boat.ts';
import { stationsOf, type Station } from '../game/stations.ts';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { wheelAt } from './boatParts.ts';
import { WHEEL } from './barqueHull.ts';
import { TRENCH, facing, trench, type Sailor } from './crew.ts';

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), X = v3(1, 0, 0), Y = v3(0, 1, 0);
const _p = v3(), _q = v3();

/** One body that goes where it is told: feet that stay planted while the weight passes over them, hands that hold on. */
class Gait {
  private readonly foot = [v3(), v3()]; private readonly from = [v3(), v3()]; private readonly swing = [1, 1]; private first = true; private ground = 0; private low = 0; private crank = 0; private pull = 0; private act = 0;
  private readonly up = v3(); private readonly F = v3(); private readonly L = v3(); private readonly Fc = v3(); private readonly Uc = v3(); private readonly look = v3();

  private frame(b: BoatSim, yaw: number, lean: number) {
    // People stand up straight on a boat that heels, not at right angles to her deck.
    this.up.set(b.R[3], b.R[4], b.R[5]).lerp(Y, 0.15).normalize(); this.F.set(Math.cos(yaw), 0, Math.sin(yaw)).addScaledVector(this.up, -(Math.cos(yaw) * this.up.x + Math.sin(yaw) * this.up.z)).normalize(); this.L.crossVectors(this.up, this.F).normalize();
    this.Uc.copy(this.up).multiplyScalar(Math.cos(lean)).addScaledVector(this.F, Math.sin(lean)); this.Fc.copy(this.F).multiplyScalar(Math.cos(lean)).addScaledVector(this.up, -Math.sin(lean));
  }
  private torso(S: Sailor, bend = 0.5, twist = 0) { const w = S.want; facing(w.qP, _p.copy(this.F).lerp(this.Fc, bend), _q.copy(this.up).lerp(this.Uc, bend)); facing(w.qC, _p.copy(this.Fc).addScaledVector(this.L, twist), this.Uc); }
  private eyes(S: Sailor, to: THREE.Vector3) { const f = _p.set(0, 0, 1).applyQuaternion(S.want.qC), a = Math.acos(clamp(f.dot(to.normalize()), -1, 1)); if (a > 1.1) to.lerp(f, (a - 1.1) / a).normalize(); facing(S.want.qH, to, _q.copy(this.up)); }
  private leg(S: Sailor, i: number, splay = 0.2) { const w = S.want; w.knee[i].copy(this.F).addScaledVector(this.L, i ? -splay : splay).addScaledVector(this.up, 0.15); w.toe[i].copy(this.F).addScaledVector(this.L, i ? -0.16 : 0.16); }

  /** Standing and walking. */
  stand(S: Sailor, b: BoatSim, d: Deck, m: { x: number; z: number; yaw: number; v: number }, dt: number, t: number, seed: number, crouch: number, lean0: number, ropes = true) {
    const w = S.want, v = m.v, going = v > 0.12, c = Math.cos(m.yaw), s = Math.sin(m.yaw), fl = d.floor(m.x, m.z), room = headroom(b, m.x, m.z, fl), stride = clamp(0.3 + v * 0.26, 0.3, 0.66);
    this.low += (clamp((1.82 - room) / 0.8, 0, 1) - this.low) * Math.min(1, dt * 6); const low = Math.max(this.low, crouch), lean = Math.max(low * 1.15, lean0) + (going ? 0.06 : 0);
    this.frame(b, m.yaw, lean);
    const rest = (i: number, ahead: number, o: THREE.Vector3) => { const k = i ? -1 : 1, w2 = going ? 0.085 : 0.15; o.set(m.x + c * ahead + s * k * w2 + (going || i ? 0 : c * 0.05), 0, m.z + s * ahead - c * k * w2 + (going || i ? 0 : s * 0.05)); o.y = d.floor(o.x, o.z); if (Math.abs(o.y - fl) > d.step) o.y = fl; return o; };
    if (this.first) { this.first = false; for (const i of [0, 1]) rest(i, 0, this.foot[i]); this.ground = fl; }
    // One foot at a time: the one further behind goes next.
    for (const i of [0, 1]) {
      if (this.swing[i] < 1) {
        const k = this.swing[i] = Math.min(1, this.swing[i] + dt * (going ? Math.max(1.6, v / stride) * 1.12 : 2.6)); rest(i, going ? stride * 0.52 : 0, _p); const q = smooth(0, 1, k);
        this.foot[i].lerpVectors(this.from[i], _p, q); this.foot[i].y = Math.max(lerp(this.from[i].y, _p.y, smooth(0.1, 0.7, k)), this.from[i].y * (k < 0.4 ? 1 : 0) + (k < 0.4 ? 0 : -9)) + Math.sin(k * Math.PI) * (going ? 0.1 : 0.05);
      } else if (this.swing[1 - i] >= (going ? 0.94 : 1)) {
        const behind = (m.x - this.foot[i].x) * c + (m.z - this.foot[i].z) * s, other = (m.x - this.foot[1 - i].x) * c + (m.z - this.foot[1 - i].z) * s; rest(i, 0, _p);
        if (going ? behind > stride * 0.3 && behind >= other - 0.02 : _p.distanceTo(this.foot[i]) > 0.14) { this.from[i].copy(this.foot[i]); this.swing[i] = 0; }
      }
    }
    // The hips ride on whichever feet are down, and never further than a leg away from the lower one.
    const lo = Math.min(this.foot[0].y, this.foot[1].y), want = Math.min((this.foot[0].y + this.foot[1].y) / 2, lo + 0.22); this.ground += (want - this.ground) * Math.min(1, dt * 7);
    const ph = this.swing[0] < 1 ? this.swing[0] : this.swing[1], bob = going ? 0.02 * Math.sin(ph * Math.PI) - 0.03 : 0.004 * Math.sin(t * 1.5 + seed), hip = S.ankle + S.leg * lerp(0.985, 0.62, low) + bob, sway = going ? 0 : 0.012 * Math.sin(t * 0.55 + seed);
    w.hip.set(m.x, this.ground, m.z).addScaledVector(this.up, hip).addScaledVector(this.F, -0.2 * Math.sin(lean) - 0.02).addScaledVector(this.L, sway);
    for (const i of [0, 1]) { w.foot[i].copy(this.foot[i]).addScaledVector(Y, S.ankle); this.leg(S, i, 0.14); if (this.swing[i] < 0.5) w.toe[i].addScaledVector(this.up, -0.5 * Math.sin(this.swing[i] * 2 * Math.PI)); }
    const arms = going ? (this.swing[0] < 1 ? 1 : -1) * Math.sin(ph * Math.PI) : 0; this.torso(S, 0.55, arms * 0.12);
    this.look.copy(this.F).addScaledVector(this.up, going ? -0.12 : -0.02).addScaledVector(this.L, going ? 0 : 0.5 * Math.sin(t * 0.31 + seed) * smooth(0.2, 0.8, Math.sin(t * 0.17 + seed * 2))); this.eyes(S, this.look);
    w.fixed[0] = w.fixed[1] = false; for (const i of [0, 1]) { const k = i ? -1 : 1, a = arms * k; w.hand[i].set(k * lerp(0.27, 0.2, low), lerp(-0.47, -0.12, low) + 0.05 * Math.abs(a), 0.06 - 0.17 * a + low * 0.32); }
    if (ropes && !b.spec.engine) this.hold(S, b, d, m, fl);
  }
  /** One hand for the boat: the lifeline or the mast, if it is within reach. */
  private hold(S: Sailor, b: BoatSim, d: Deck, m: { x: number; z: number; yaw: number }, fl: number) {
    const s = b.spec, L = s.hull.loa, w = S.want, st = clamp(m.x / L + 0.5, 0.02, 0.98), half = b.d.shape.half(st) * 0.96, sg = Math.sign(m.z) || 1;
    const grab = (x: number, y: number, z: number) => { const left = (x - m.x) * Math.sin(m.yaw) - (z - m.z) * Math.cos(m.yaw), i = left > 0 ? 0 : 1; w.fixed[i] = true; w.hand[i].set(x, y, z); };
    if (d.rail) { const [h, y] = d.rail(m.x); if (h - Math.abs(m.z) < 0.75) grab(m.x + 0.14 * Math.cos(m.yaw), y, sg * h); return; }
    if (Math.hypot(m.x - s.mast.x, m.z) < 0.85) { const a = Math.atan2(m.z, m.x - s.mast.x), r = 0.05 + L * 0.0055; grab(s.mast.x + Math.cos(a) * r, fl + lerp(1.32, 0.85, this.low), Math.sin(a) * r); return; }
    if (L > 9 && !s.flight && half - Math.abs(m.z) < 0.72) grab(m.x + 0.14 * Math.cos(m.yaw), b.d.shape.sheer(st) + 0.63, sg * (half - 0.01));
  }

  /** Beside one of the ship's wheels, both hands on the near half of the rim. */
  shipWheel(S: Sailor, b: BoatSim, d: Deck, m: Mate, dt: number, t: number, seed: number) {
    const w = S.want, sg = Math.sign(m.z) || 1, y = d.floor(WHEEL.x, 0) + 1.12, r = WHEEL.r * 0.78, x = WHEEL.x + 0.75, turn = clamp(b.rudder * 1.6, -0.5, 0.5); this.stand(S, b, d, { x: m.x, z: m.z, yaw: 0, v: 0 }, dt, t, seed, 0, 0.06, false);
    for (const [i, a] of [[sg > 0 ? 0 : 1, 0.42 + turn * 0.6 * sg], [sg > 0 ? 1 : 0, 1.5 + turn * 0.6 * sg]] as const) { w.fixed[i] = true; w.hand[i].set(x - 0.05, y + Math.cos(a) * r, sg * Math.sin(a) * r); }
  }
  /** Leaning back on a rope, hand over hand while it comes in. */
  haul(S: Sailor, b: BoatSim, d: Deck, m: Mate, dt: number, t: number, seed: number, work: number) {
    const w = S.want; this.act += (clamp(work * 9, 0, 1) - this.act) * Math.min(1, dt * 5); this.pull += dt * 5 * this.act; const q = Math.sin(this.pull) * 0.12 * this.act;
    this.stand(S, b, d, { x: m.x, z: m.z, yaw: m.yaw, v: 0 }, dt, t, seed, 0.1, -0.16 - 0.16 * this.act, false); w.hip.addScaledVector(this.F, -0.1 - 0.1 * this.act); w.fixed[0] = w.fixed[1] = true;
    for (const i of [0, 1]) w.hand[i].set(m.x, this.ground + 1.04, m.z).addScaledVector(this.F, (i ? 0.2 : 0.42) + (i ? -q : q));
  }
  wheel(S: Sailor, b: BoatSim, m: Mate, t: number, seed: number) {
    const w = S.want, sh = b.d.shape, wh = wheelAt(b.spec, (q) => sh.sheer(q)), z = m.at!.z, r = wh.r, turn = clamp(b.rudder * 1.6, -0.5, 0.5), wob = Math.sin(t * 0.37 + seed) * 0.6 + Math.sin(t * 0.83 + seed * 2) * 0.4;
    this.frame(b, 0, 0.1); const y = wh.floor + S.ankle; w.hip.set(m.x + 0.02, y, m.z).addScaledVector(this.up, S.leg * 0.985 + 0.004 * Math.sin(t * 1.5 + seed)); this.torso(S, 0.4, -0.12 * wob);
    this.look.copy(X).addScaledVector(Y, 0.05 + 0.25 * smooth(0.5, 0.9, Math.sin(t * 0.21 + seed))).addScaledVector(v3(0, 0, 1), 0.6 * wob); this.eyes(S, this.look);
    w.foot[0].set(m.x + 0.05, y, m.z - 0.17); w.foot[1].set(m.x - 0.01, y, m.z + 0.17); for (const i of [0, 1]) this.leg(S, i, 0.18); w.fixed[0] = w.fixed[1] = true;
    w.hand[0].set(wh.x - 0.09, wh.y + Math.cos(0.95 - turn) * r, z - Math.sin(0.95 - turn) * r); w.hand[1].set(wh.x - 0.09, wh.y + Math.cos(0.95 + turn) * r, z + Math.sin(0.95 + turn) * r); this.first = true;
  }
  /** Both hands on a winch handle, turning it whenever the line comes in or goes out. */
  winch(S: Sailor, b: BoatSim, d: Deck, m: Mate, dt: number, t: number, seed: number, at: THREE.Vector3, handle: THREE.Object3D | null, work: number) {
    const w = S.want; this.act += (clamp(work * 9, 0, 1) - this.act) * Math.min(1, dt * 5); this.crank += dt * 7.5 * this.act; const r = 0.21, reach = Math.hypot(at.x - m.x, at.z - m.z);
    this.stand(S, b, d, { x: m.x, z: m.z, yaw: m.yaw, v: 0 }, dt, t, seed, clamp((1.02 - (at.y - this.ground)) * 0.9, 0, 0.42), clamp((reach - 0.42) * 0.95, 0.12, 0.85), false);
    // A winch out of arm's length: one foot up on the seat and the weight over it.
    const over = clamp(reach - 0.5, 0, 0.42); if (over > 0.08) { const fx = m.x + this.F.x * (over + 0.12), fz = m.z + this.F.z * (over + 0.12); w.foot[0].set(fx, d.floor(fx, fz) + S.ankle, fz); w.knee[0].copy(this.F).addScaledVector(this.up, 0.5).addScaledVector(this.L, 0.15); w.hip.addScaledVector(this.F, over).addScaledVector(this.up, -0.5 * over * over); }
    const a = this.crank + 0.7, hx = at.x + Math.cos(a) * r, hz = at.z + Math.sin(a) * r; w.fixed[0] = w.fixed[1] = true; w.hand[0].set(hx, at.y + 0.1, hz).addScaledVector(this.L, 0.035); w.hand[1].set(hx, at.y + 0.08, hz).addScaledVector(this.L, -0.045);
    // Between turns one hand keeps hold of the tail.
    if (this.act < 0.25) w.hand[1].set(at.x, at.y + 0.06, at.z).addScaledVector(this.F, -0.24).addScaledVector(this.L, -0.12);
    this.look.set(at.x - m.x, (at.y - this.ground - 1.5) * 0.5, at.z - m.z).lerp(_p.set(b.spec.main.x - m.x, 5, -Math.sin(b.sails[0].beta) * 2).multiplyScalar(0.2), 1 - this.act); this.eyes(S, this.look);
    if (handle) { handle.visible = true; handle.position.copy(at); handle.rotation.y = -a; }
  }
  grind(S: Sailor, b: BoatSim, d: Deck, m: Mate, dt: number, t: number, seed: number, x: number, work: number) {
    const w = S.want, y = d.floor(x + 0.4, 0) + 0.86; this.act += (clamp(work * 9, 0, 1) - this.act) * Math.min(1, dt * 5); this.crank += dt * 6 * this.act;
    this.stand(S, b, d, { x: m.x, z: m.z, yaw: m.yaw, v: 0 }, dt, t, seed, 0.16, 0.38, false); w.hip.addScaledVector(this.L, 0.03 * this.act * Math.sin(this.crank)); w.fixed[0] = w.fixed[1] = true;
    for (const i of [0, 1]) { const k = i ? 1 : -1; w.hand[i].set(x + k * 0.17, y + k * 0.16 + 0.02, k * 0.3); } this.look.copy(X).addScaledVector(Y, 0.25); this.eyes(S, this.look);
  }
  /** Sitting on whatever is there, feet on whatever is below; with a sheet in hand or without. */
  sit(S: Sailor, b: BoatSim, d: Deck, m: Mate, dt: number, t: number, seed: number, sheet: boolean, work: number) {
    const w = S.want, wob = Math.sin(t * 0.29 + seed) * 0.6 + Math.sin(t * 0.71 + seed * 3) * 0.4, seat = d.floor(m.x, m.z);
    this.act += (clamp(work * 9, 0, 1) - this.act) * Math.min(1, dt * 5); this.pull += dt * 7 * this.act; this.frame(b, m.yaw, sheet ? 0.12 + 0.12 * this.act * Math.sin(this.pull) : -0.06); this.up.lerp(Y, 0.4).normalize();
    w.hip.set(m.x, seat + 0.1 + 0.004 * Math.sin(t * 1.5 + seed), m.z); this.torso(S, 1, 0.2 * wob);
    const c = Math.cos(m.yaw), s = Math.sin(m.yaw), sole = d.floor(m.x + c * 0.5, m.z + s * 0.5), deep = clamp((seat - sole) / 0.4, 0, 1), out = lerp(0.62, 0.44, deep);
    for (const i of [0, 1]) { const k = i ? -1 : 1, fx = m.x + c * out + s * k * 0.13, fz = m.z + s * out - c * k * 0.13; w.foot[i].set(fx, d.floor(fx, fz) + S.ankle, fz); w.knee[i].copy(this.F).multiplyScalar(0.5).addScaledVector(Y, 1).addScaledVector(this.L, k * 0.2); w.toe[i].copy(this.F).addScaledVector(this.L, k * 0.14); }
    this.look.copy(X).multiplyScalar(0.8).addScaledVector(this.F, 0.5 + 0.4 * wob).addScaledVector(Y, 0.05 + (sheet ? 0.35 : 0.2 * smooth(0.4, 0.9, Math.sin(t * 0.23 + seed)))); this.eyes(S, this.look); w.fixed[0] = w.fixed[1] = false;
    if (sheet) { const q = Math.sin(this.pull) * 0.13 * this.act; w.hand[0].set(0.13, -0.12 + q, 0.34 - Math.abs(q) * 0.4); w.hand[1].set(-0.1, -0.16 - q, 0.36 - Math.abs(q) * 0.4); } else { w.hand[0].set(0.17, -0.27, 0.3); w.hand[1].set(-0.17, -0.26, 0.31); }
    this.first = true;
  }
  /** On the weather deck with the legs over the side. */
  rail(S: Sailor, b: BoatSim, m: Mate, t: number, seed: number) {
    const w = S.want, L = b.spec.hull.loa, big = L > 9, sg = Math.sign(m.z) || 1, st = clamp(m.x / L + 0.5, 0.05, 0.95), half = b.d.shape.half(st), deck = b.d.shape.sheer(st), wob = Math.sin(t * 0.37 + seed) * 0.6 + Math.sin(t * 0.83 + seed * 2) * 0.4, lean = 0.3 + 0.06 * wob, x = m.x;
    this.up.set(0.02, Math.cos(lean * 0.4), sg * Math.sin(lean * 0.4)).normalize(); this.F.set(0.1, 0, sg).normalize(); this.L.crossVectors(this.up, this.F).normalize(); this.Uc.set(0.04, Math.cos(lean), sg * Math.sin(lean)).normalize(); this.Fc.set(0.22 + 0.2 * wob, 0, sg); this.Fc.addScaledVector(this.Uc, -this.Fc.dot(this.Uc)).normalize();
    w.hip.set(x, deck + 0.1, sg * (half - (big ? 0.34 : 0.1))); this.torso(S, 0.5); facing(w.qC, this.Fc, this.Uc); this.look.set(0.9, 0.05, sg * (0.7 + 0.5 * wob)); this.eyes(S, this.look);
    const fz = sg * (half + (big ? 0.1 : 0.3)), fy = deck - 0.29; w.foot[sg > 0 ? 1 : 0].set(x - 0.1, fy, fz); w.foot[sg > 0 ? 0 : 1].set(x + 0.1, fy + 0.03, fz + sg * 0.04); for (const i of [0, 1]) { w.knee[i].set(0, 0.35, sg); w.toe[i].set(0.1, -0.45, sg); }
    if (big) { w.fixed[0] = w.fixed[1] = true; w.hand[0].set(x + sg * 0.17, deck + 0.33, sg * (half * 0.96 - 0.02)); w.hand[1].set(x - sg * 0.17, deck + 0.33, sg * (half * 0.96 - 0.02)); } else { w.fixed[0] = w.fixed[1] = false; w.hand[0].set(0.15, -0.24, 0.3); w.hand[1].set(-0.15, -0.24, 0.3); }
    this.first = true;
  }
  /** The trench crew of a big foiler: helm, trimmer and grinders at their pedestals. */
  trench(S: Sailor, b: BoatSim, m: Mate, dt: number, t: number, seed: number, work: number) {
    const w = S.want, { x, sg, j } = trench(b.spec, m.at!.n!), sh = b.d.shape, st = clamp(x / b.spec.hull.loa + 0.5, 0, 1), deck = sh.sheer(st), z = sg * sh.half(st) * TRENCH.z, down = b.sails[0].beta * sg > 0.17 ? 1 : 0;
    this.act += (clamp(j > 1 ? 0.6 + work * 9 : work * 9, 0, 1) - this.act) * Math.min(1, dt * 5); this.crank += dt * 8.5 * this.act; this.low += (down - this.low) * Math.min(1, dt * 4);
    const lean = [0.12, 0.3, 0.72, 0.8][j] + 0.35 * this.low + 0.05 * Math.sin(t * 0.6 + seed), hy = deck - [0.27, 0.36, 0.4, 0.42][j] - 0.25 * this.low, k = j > 1 ? this.act : 0;
    this.up.copy(Y); this.F.copy(X); this.L.set(0, 0, -1); this.Uc.set(Math.sin(lean), Math.cos(lean), 0); this.Fc.set(Math.cos(lean), -Math.sin(lean), 0.1 * Math.sin(t * 0.4 + seed)).normalize(); w.hip.set(x + 0.04 * k * Math.sin(this.crank), hy, z + 0.03 * k * Math.cos(this.crank)); this.torso(S, 0.5); facing(w.qC, this.Fc, this.Uc);
    this.look.copy([v3(1, 0.02, -0.25 * sg), v3(1, 0.42, -0.5 * sg), v3(1, -0.12, 0.1), v3(1, -0.02, -0.15 * sg)][j]); this.eyes(S, this.look);
    const fl = deck - TRENCH.floor + S.ankle; w.foot[0].set(x + 0.1, fl, z - 0.15); w.foot[1].set(x - 0.12, fl, z + 0.15); w.knee[0].set(1, 0.2, -0.15); w.knee[1].set(1, 0.2, 0.15); w.toe[0].copy(X); w.toe[1].copy(X); w.fixed[0] = w.fixed[1] = true;
    const hx = x + [0.44, 0.4, 0.62, 0.62][j], hh = deck - [0.02, 0.2, 0.18, 0.18][j], hw = [0.19, 0.12, 0.2, 0.2][j]; for (const i of [0, 1]) { const g = this.crank + i * Math.PI, turn = j ? 0 : clamp(b.rudder * 2, -0.4, 0.4) * (i ? 1 : -1) * 0.2; w.hand[i].set(hx + (j > 1 ? 0.1 * Math.cos(g) : 0), hh + (j > 1 ? 0.1 * Math.sin(g) : turn), z + (i ? hw : -hw)); }
    this.first = true;
  }
}

/** Gives every body on board something to do: the players theirs, and the rest of the crew the places that are left. */
export class Cast {
  mates: Mate[] = []; /** The player looks through these eyes, so the head must not be in the picture. */ eyes = false;
  private readonly gaits: Gait[] = []; private readonly bodies = new Map<string, number>(); private readonly lost = new Map<string, number>();
  /** Per body: the crew's own role it plays, or nothing; and the walk that takes it there. */
  private roles: (number | null)[] = []; private readonly walks: (Walker | null)[] = []; private key = ''; private readonly was = [0, 0, 0]; private readonly work = [0, 0, 0]; private readonly handles: THREE.Mesh[] = [];
  private readonly at = v3(); private readonly deck: Deck; private readonly n: number;
  constructor(b: BoatSim, n: number) { this.deck = deckOf(b.spec); this.n = n; }
  /** Bodies needed: more players than she has crew are extra hands. */
  get size() { return Math.max(this.n, this.mates.length); }
  mate(j: number) { return this.mates.find((m) => this.bodies.get(m.id) === j); }
  body(id: string) { return this.bodies.get(id); }
  /** Body that plays a role, or the player who has taken it over. */
  playing(role: number) { const j = this.roles.indexOf(role); if (j >= 0) return j; const m = this.mates.find((q) => q.at?.stance === 'role' && q.at.n === role); return m ? this.bodies.get(m.id) ?? -1 : -1; }
  holding(job: string) { const m = this.mates.find((q) => q.at?.job === job && q.gait === 2); return m ? this.bodies.get(m.id) ?? -1 : -1; }

  private spot(r: number, b: BoatSim): [number, number] {
    const s = b.spec, own = stationsOf(s.id).find((q) => q.stance === 'role' && q.n === r); if (own) return [own.x, own.z * (b.twa < 0 ? -1 : 1)];
    const L = s.hull.loa, sg = b.hike < 0 || (!b.hike && b.twa < 0) ? -1 : 1; if (!r) { const h = stationsOf(s.id).filter((q) => q.job === 'helm'), q = h.find((k) => Math.sign(k.z) === sg) ?? h[0]; return [q.x, q.lee ? -q.lee * sg * q.z : q.z]; }
    const x = L < 9 ? s.crew.x - 1.1 + r * 0.66 : L < 15 ? -2.0 - 0.72 * (r - 1) * (r === 3 ? 0.55 : 1) : s.crew.x + (r - this.n / 2) * 0.66, half = b.d.shape.half(clamp(x / L + 0.5, 0.05, 0.92)); return [x, sg * (L > 9 && L < 15 ? half * 0.47 * (r === 3 ? -1 : 1) : L < 9 ? half * 0.8 : half - 0.5)];
  }
  /** Who does what changes only when somebody comes, goes or takes another station. */
  private deal(b: BoatSim) {
    const key = this.mates.map((m) => `${m.id}:${m.at?.id ?? ''}`).join(); if (key === this.key) return; const first = !this.key; this.key = key;
    for (const id of [...this.bodies.keys()]) if (!this.mates.some((m) => m.id === id)) { this.bodies.delete(id); this.lost.delete(id); }
    for (const m of this.mates) if (!this.bodies.has(m.id)) { let j = 0; while ([...this.bodies.values()].includes(j)) j++; this.bodies.set(m.id, j); }
    const left = new Set(Array.from({ length: this.n }, (_, i) => i)), take = (m: Mate, r: number | undefined) => { if (r === undefined || !left.delete(r)) return false; this.lost.set(m.id, r); return true; }, todo: Mate[] = [];
    for (const m of this.mates) if (!take(m, m.at?.stance === 'role' ? m.at.n : m.at?.job === 'helm' ? 0 : undefined)) todo.push(m);
    for (const m of todo) {
      const old = this.lost.get(m.id); if (!m.at && old && take(m, old)) continue;
      // Whoever sits closest makes room. The one at the wheel stays there as long as there is somebody else.
      const [r] = [...left].map((q): [number, number] => { const p = this.spot(q, b); return [q, Math.hypot(p[0] - m.x, p[1] - m.z) + (q ? 0 : 99)]; }).sort((p, q) => p[1] - q[1])[0] ?? []; take(m, r);
    }
    const old = this.roles; this.roles = Array.from({ length: this.size }, () => null); const free = this.roles.map((_, j) => j).filter((j) => !this.mate(j));
    for (const j of free.slice()) { const r = old[j]; if (r !== null && r !== undefined && left.delete(r)) { this.roles[j] = r; free.splice(free.indexOf(j), 1); } }
    for (const r of left) { const j = free.shift(); if (j === undefined) break; const from = old[j]; this.roles[j] = r; if (!first && from !== null && from !== undefined && !this.deck.dinghy) { const p = this.spot(from, b), q = this.spot(r, b), w = this.walks[j] = new Walker(b, p[0], p[1]); w.go(q[0], q[1], 0); } }
  }
  /** Before the bodies are posed. */
  update(b: BoatSim, dt: number) {
    this.deal(b); const jib = b.sails.find((s) => s.kind === (b.kiteUp > 0.5 ? 'kite' : 'jib')), now = [b.sails[0]?.pos ?? 0, (jib?.pos ?? 0) + b.kiteUp, b.reef * 0.6 + b.board];
    if (dt > 0) now.forEach((v, i) => { const r = Math.max(0, Math.abs(v - this.was[i]) / dt - 0.02); this.work[i] += (Math.min(r, 1) - this.work[i]) * Math.min(1, dt * 6); this.was[i] = v; }); this.handles.forEach((q) => { q.visible = false; });
  }
  /** Role of a body, or null if it is dealt with here. */
  role(j: number): number | null { const m = this.mate(j); return m ? (m.at?.stance === 'role' && (m.gait === 2 || this.deck.dinghy) ? m.at.n! : null) : this.walks[j] ? null : this.roles[j] ?? null; }
  /** How far out somebody on a light boat hangs, if that is up to them. On a keelboat they sit up on the side deck, where their weight is counted. */
  hike(j: number) { const m = this.mate(j); return this.deck.dinghy || !m ? m?.hike : (Math.sign(m.z) || 1) * 0.6; }
  /** Poses a body that has no role. False if there is nobody for it. */
  pose(j: number, S: Sailor, b: BoatSim, t: number, dt: number, root: THREE.Object3D): boolean {
    const G = this.gaits[j] ??= new Gait(), d = this.deck, w = this.walks[j], m = this.mate(j), seed = j * 2.1;
    if (!m) { if (!w) return false; w.step(Math.min(dt, 0.1), 0, 0); G.stand(S, b, d, w, dt, t, seed, 0, 0); if (!w.busy) this.walks[j] = null; S.solve(dt, 16); return true; }
    const s = m.gait === 2 ? m.at : null, k = !s ? 0 : s.job === 'main' ? this.work[0] : s.job === 'head' ? this.work[1] : s.job === 'pit' ? this.work[2] : 0;
    if (!s || s.stance === 'stand') { G.stand(S, b, d, m, dt, t, seed, 0, 0); if (s?.at) this.lean(S, s); S.solve(dt, 16); return true; }
    if (s.stance === 'wheel') { if (b.spec.square) G.shipWheel(S, b, d, m, dt, t, seed); else G.wheel(S, b, m, t, seed); } else if (s.stance === 'haul') G.haul(S, b, d, m, dt, t, seed, k); else if (s.stance === 'grind') G.grind(S, b, d, m, dt, t, seed, s.at![0], k); else if (s.stance === 'rail') G.rail(S, b, m, t, seed); else if (s.stance === 'trench') G.trench(S, b, m, dt, t, seed, k);
    else if (s.stance === 'winch') { const z = s.at![1] * (s.lee ? Math.sign(m.z) || 1 : 1); this.at.set(s.at![0], d.floor(s.at![0], z) + (s.up ?? 0.15), z); G.winch(S, b, d, m, dt, t, seed, this.at, s.job === 'pit' && b.spec.hull.loa < 9 ? null : this.handle(j, root), k); }
    else G.sit(S, b, d, m, dt, t, seed, s.stance === 'sheet', k);
    S.solve(dt, s.stance === 'winch' || s.stance === 'grind' ? 14 : 7); return true;
  }
  /** Both hands on an edge in front. */
  private lean(S: Sailor, s: Station) { const [x, z] = s.at!, y = this.deck.floor(x, z) + (s.up ?? 0); S.want.fixed[0] = S.want.fixed[1] = true; const f = s.face ?? 0, c = 0.27 * Math.cos(f), q = 0.27 * Math.sin(f); S.want.hand[0].set(x + q, y, z - c); S.want.hand[1].set(x - q, y, z + c); }
  private handle(j: number, root: THREE.Object3D) {
    let h = this.handles[j]; if (h) return h; const bar = new THREE.CylinderGeometry(0.011, 0.014, 0.24, 8).rotateZ(Math.PI / 2).translate(0.11, 0.02, 0), g = grip ??= merged([bar, new THREE.CylinderGeometry(0.019, 0.019, 0.13, 10).translate(0.21, 0.085, 0), new THREE.CylinderGeometry(0.024, 0.024, 0.05, 10)]);
    h = this.handles[j] = new THREE.Mesh(g, steel ??= new THREE.MeshStandardMaterial({ color: 0x8f969b, metalness: 0.8, roughness: 0.35 })); h.castShadow = true; h.userData.shared = true; root.add(h); return h;
  }
}
let grip: THREE.BufferGeometry | null = null, steel: THREE.MeshStandardMaterial | null = null;
