import { txt } from '../ui/lang.ts';
import type { BoatSim } from './boat.ts';
import type { BoatSpec, UpgradeId, UPGRADES } from './boats.ts';
import { Floatplane, design, type Knock } from './floatplane.ts';
import { DEG, G, KN, RHO_A, approach, clamp, lerp, smooth, wrap } from './math.ts';
import { RACER, SKATE } from './racerShape.ts';
import { CEILING, type Strip } from './wings.ts';
import { HALF_X, HALF_Z } from './world.ts';

const PILOT = RACER.seats[0], SIT = 0.24, CG = RACER.cg, HALF = RACER.span / 2, W = RACER.wing;
/** The Italian record machine of 1934. Published: size, wing area, 2,505 kg empty and 2,907 kg loaded, a V24 of up to 3,100 hp and 709.2 km/h. Stalling speed, take-off run, heat and everything else are reckoned. `hullMass` is the empty weight and 322 kg of fuel, oil and water. */
export const RACEPLANE: Omit<BoatSpec, 'main'> = {
  id: 'racer', name: txt('Racing Seaplane 1934'), kind: txt('Italian record machine on floats, V24 of 3,100 hp'),
  blurb: txt('A pilot behind three metres of engine. Two propellers turn against each other, the wings are the radiator, and in 1934 nothing in the world was faster: 709 km/h. She wants a good kilometre of smooth water to get off, and all of the sky to turn round.'),
  hull: { loa: RACER.nose - RACER.tail, lwl: 6.4, beam: 2 * (SKATE.z + SKATE.half), fBow: 0.16, fStern: 0.12, transom: 1, maxAt: 0.5, full: 2, kStern: 0, kBow: 0, bowPow: 2, chined: 'skates' },
  hullMass: 2827, hullCg: (2907 * CG - 80 * (PILOT.y + SIT)) / 2827,
  crew: { n: 1, mass: 80, arm: 0, y: PILOT.y + SIT, x: PILOT.x, trapeze: false },
  board: { type: 'fixed', x: SKATE.rudder.x, yTop: -0.3, span: 0.2, chord: SKATE.rudder.chord, tipChord: SKATE.rudder.chord, sweep: 0, cd0: 0.02, ballast: 0, travel: 0, bulb: 0 },
  rudder: { x: SKATE.rudder.x, yTop: SKATE.rudder.y, span: SKATE.rudder.deep, chord: SKATE.rudder.chord, tipChord: SKATE.rudder.chord, sweep: 0, cd0: 0.02, max: 25, rate: 70 },
  mast: { x: RACER.fin.rudder, height: 1.2, mass: 0, deckY: RACER.top - 1.2, seal: 0 },
  reefs: 0, planing: true, resid: 1, trimRate: 1, heelTarget: 45, upTwa: 0, downTwa: 180,
  hullColor: '#8d1512', motorKn: 383, cda: 0.4, engine: { drive: 'race', cg: 0, prop: 2 * RACER.prop.r, gear: 1.67, torque: 6690, rpm: 3300, idle: 700 },
};
export const RACER_UPGRADES: Record<UpgradeId, Pick<(typeof UPGRADES)[UpgradeId], 'name' | 'effect' | 'levels'>> = {
  sails: { name: txt('Engine'), effect: txt('More power, and more heat: faster than she ever was'), levels: [txt('3,100 hp, as in 1934'), txt('3,300 hp'), txt('3,500 hp'), txt('3,700 hp')] },
  rig: { name: txt('Propellers'), effect: txt('A shorter run and a little more speed'), levels: [txt('As in 1934'), txt('Thinner blades'), txt('New twist'), txt('New twist, polished')] },
  hull: { name: txt('Airframe'), effect: txt('Lighter: comes off the water sooner and climbs better'), levels: [txt('As built'), txt('Less fuel on board'), txt('Light alloy floats'), txt('Bare essentials')] },
  bottom: { name: txt('Float bottoms'), effect: txt('Less friction on the water: on the step sooner'), levels: [txt('As built'), txt('Rubbed down'), txt('Faired and burnished'), txt('Race-prepped')] },
  foils: { name: txt('Coolers and skin'), effect: txt('Less drag and a cooler engine'), levels: [txt('As built'), txt('Filled rivets'), txt('Polished skin'), txt('Mirror finish')] },
  gear: { name: txt('Controls'), effect: txt('Rudders and stick answer faster'), levels: [txt('Worn cables'), txt('New cables and pulleys'), txt('Ball bearings throughout'), txt('Push rods')] },
};

// ---------------------------------------------------------------- wings

const CUTS = [0, 0.75, 1.65, 2.55, 3.5, 4.4, HALF];
const wing = (): Strip[] => { const o: Strip[] = []; for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { const a = CUTS[i], b = CUTS[i + 1], z = (a + b) / 2; let area = 0; for (let k = 0; k < 8; k++) area += RACER.plan(a + ((k + 0.5) / 8) * (b - a))[1] * (b - a) / 8; const c = area / (b - a), le = RACER.plan(z)[0]; o.push({ x: le - c / 4, y: W.y + z * W.dihedral - CG, z: s * z, cy: Math.cos(W.dihedral), cz: -s * Math.sin(W.dihedral), area, chord: c, kind: i === 3 || i === 4 ? 2 : 0, sep: 0, wash: i < 2 ? 0.7 - 0.4 * i : 0 }); } return o; };
const AREA = wing().reduce((a, s) => a + s.area, 0), AR = RACER.span ** 2 / AREA;
const T = RACER.tailplane;
const tail = (): Strip[] => [-1.05, -0.4, 0.4, 1.05].map((z) => { const c = lerp(T.chord, T.tip, Math.abs(z) / T.half); return { x: T.le - 0.12 - c / 4, y: T.y - CG, z, cy: 1, cz: 0, area: c * T.half / 2, chord: c, kind: 1, sep: 0, wash: Math.abs(z) < 0.6 ? 0.7 : 0.25 }; });
/** Fin above the body, and the keel fin under the tail. */
const fin = (): Strip[] => [{ x: -3.5, y: 2.4 - CG, z: 0, cy: 0, cz: 1, area: 0.62, chord: 0.9, kind: 1, sep: 0, wash: 0.6 }, { x: -3.35, y: 1.85 - CG, z: 0, cy: 0, cz: 1, area: 0.6, chord: 1.2, kind: 1, sep: 0, wash: 0.8 }, { x: -3.45, y: 1.2 - CG, z: 0, cy: 0, cz: 1, area: 0.42, chord: 0.8, kind: 1, sep: 0, wash: 0.6 }];
/** Where the air pushes on what is not wing: along, up, across, area from the side and from below, and flat plate from ahead. Struts and wires count with the floats. */
const BULK: [x: number, y: number, z: number, side: number, under: number, front: number][] = [[3, 1.55, 0, 0.8, 0.6, 0.016], [1.2, 1.55, 0, 1.4, 0.6, 0.016], [-1, 1.55, 0, 1.3, 0.6, 0.024], [-2.8, 1.55, 0, 0.7, 0.5, 0.008], [1.7, -0.05, SKATE.z, 1.5, 1.2, 0.037], [-1.9, -0.05, SKATE.z, 1.3, 1.1, 0.034], [1.7, -0.05, -SKATE.z, 1.5, 1.2, 0.037], [-1.9, -0.05, -SKATE.z, 1.3, 1.1, 0.034], [0.2, 0.7, 0, 0.6, 0.1, 0.039]];

// ---------------------------------------------------------------- what touches

const at = (x: number, y: number, z: number, vol: number, area: number, soft = false): Knock => ({ x, y: y - CG, z, vol, area, soft }), tip = W.y + HALF * W.dihedral;
const POINTS: Knock[] = [at(3.4, 0, SKATE.z, 0, 0, true), at(3.4, 0, -SKATE.z, 0, 0, true), at(SKATE.step, -SKATE.draft, SKATE.z, 0, 0, true), at(SKATE.step, -SKATE.draft, -SKATE.z, 0, 0, true), at(-3.7, -0.1, SKATE.z, 0, 0, true), at(-3.7, -0.1, -SKATE.z, 0, 0, true),
  at(-0.1, tip, 4.5, 0.08, 0.25), at(-0.1, tip, -4.5, 0.08, 0.25), at(-0.1, W.y + 0.1, 2.4, 0.2, 0.4), at(-0.1, W.y + 0.1, -2.4, 0.2, 0.4), at(3.6, 1.3, 0, 0.2, 0.6), at(1.4, 1.2, 0, 0.6, 0.5), at(-1, 1.2, 0, 0.6, 0.5), at(-3.2, 1.3, 0, 0.2, 0.3), at(-4.1, RACER.top, 0, 0.02, 0.15), at(-1.4, 2, 0, 0.2, 0.3)];
const LINES = design(SKATE, [-3.4, -1.75, -0.1, 1.55, 3.2], 1.65, { cg: CG, pilot: PILOT, half: HALF, line: 6.4, wetted: 4, strong: 8.5, inertia: [3300, 8900, 6600, 2907], points: POINTS });
/** Places that meet things: along both wings, the body, the floats and the tail. Body axes from the centre of gravity. */
const FEEL: [number, number, number][] = [[4, 1.55 - CG, 0], [2, 1.55 - CG, 0], [0, 1.5 - CG, 0], [-2, 1.55 - CG, 0], [-4.1, 1.55 - CG, 0], [-4, RACER.top - CG, 0], [-3.4, T.y - CG, 1.4], [-3.4, T.y - CG, -1.4]];
for (const s of [-1, 1]) { for (const z of [4.6, 3.4, 2.2, 1]) FEEL.push([0, W.y + z * W.dihedral - CG, s * z]); for (const x of [3.5, 1.6, -0.5, -2.2, -3.7]) FEEL.push([x, -0.2 - CG, s * SKATE.z]); }

/** Never faster than this, m/s; and the load factor at which a pilot sitting upright begins to lose his sight. */
export const LIMITS = { never: 455 / KN, warn: 425 / KN, grey: 4.4 };
/** Cooling water, degrees Celsius: a warm engine at the start, and where it boils. */
export const WATER = { start: 60, warn: 97, boil: 103 }; const AIR = 15;
/** How far down the lever has to come for the engine to stay cool enough at a speed, 0..1 of full power. */
const cooling = (V: number, wet: number) => 0.3 + 0.7 * (Math.max(0, V) / 197) ** 0.8 + 0.12 * Math.min(1, wet);

/** Small wing, long floats, very much engine. */
export class Racer extends Floatplane {
  readonly feel = FEEL;
  /** Cooling water, degrees. */
  coolant = WATER.start;
  /** How much of his sight the pilot has lost, 0..1. */
  grey = 0;
  private readonly wing = wing(); private readonly tail = tail(); private readonly fin = fin();
  private down = 0; private lean = 0; private trimmed = 0; private leaned = 0; private braced = 0;
  constructor(b: BoatSim) { super(b, LINES); }
  override get px() { return RACER.prop.x; }
  override get py() { return RACER.prop.y; }
  /** Reckoned, not published: 100 knots at 2,907 kg. */
  get slowest() { return (100 / KN) * Math.sqrt(this.b.mass / 2907) / Math.sqrt(1 + (this.b.mods.foilMax - 1) * 0.3); }
  /** Room she needs to turn round before the edge, with the bank the pilot takes for it. Straight at it that is more than a kilometre, along it almost nothing: only so is the world wide enough for her. */
  override get margin() { return this.room(2.3); }
  override get brink() { return this.room(6); }
  protected override get steepest() { return 1.33; }
  private steep(V: number) { return Math.min(lerp(28, 75, smooth(this.slowest * 1.15, this.slowest * 2.2, V)) * DEG, Math.acos(1 / Math.max(1.13, 0.74 * (V / this.slowest) ** 2))); }
  /** The way round that needs less room: 1 to starboard. */
  private side = 1;
  private room(late: number) {
    const b = this.b, V = Math.max(40, Math.hypot(b.vx, b.vz)), r = Math.min(1450, (1.12 * V * V) / (G * Math.tan(this.steep(V)))), x = Math.abs(b.x) - HALF_X, z = Math.abs(b.z) - HALF_Z, sx = Math.sign(b.x) || 1, sz = Math.sign(b.z) || 1, ox = (b.vx * sx) / V, oz = (b.vz * sz) / V;
    // Out over an edge she goes for as long as she still points at it: how far depends on the way round. Going in there is nothing to fear.
    const cost = (s: number) => Math.max(x + r * (1 - (s * b.vz * sx) / V) + late * V * Math.max(0, ox), z + r * (1 + (s * b.vx * sz) / V) + late * V * Math.max(0, oz)), port = cost(-1), star = cost(1);
    if (!this.astray) this.side = star <= port ? 1 : -1; return ox <= 0 && oz <= 0 ? 0 : 90 + Math.min(port, star) - Math.max(x, z);
  }
  protected override stray(still: boolean) { const h = super.stray(still); return this.astray && Math.abs(h) > 1 ? this.side * Math.PI : h; }
  override reset() { super.reset(); this.down = this.lean = this.trimmed = this.leaned = this.braced = this.grey = 0; this.coolant = WATER.start; for (const l of [this.wing, this.tail, this.fin]) for (const s of l) s.sep = 0; }

  /** Twelve cylinders behind twelve, each half with a propeller of its own: they turn against each other, and nothing pulls her to one side. */
  protected engine(dt: number, u: number, V: number, k: BoatSim['mods']) {
    const b = this.b, e = this.e, off = !!this.mishap || b.capsized || b.c.motor < -0.02, want = off ? 0 : clamp(b.c.motor, 0, 1); this.lever = approach(this.lever, want, dt * 0.7 * k.rate);
    const L = this.lever, full = e.rpm / 9.55, idle = e.idle / 9.55, thin = 1 - 0.6 * smooth(CEILING - 250, CEILING + 60, b.y), hot = 1 - 0.45 * smooth(WATER.boil, WATER.boil + 9, this.coolant), hp = 1 + (k.lift - 1) * 1.94, r = off ? 0 : L * L * (3 - 2 * L) * 0.35 + L * 0.65, un = Math.max(0, u);
    // Blades set for the record cannot be turned: standing still they are stalled and hold the engine back.
    const turns = lerp(0.74, 1, smooth(0, 185, un)), P = e.torque * full * hp * r * turns * hot * thin; const goal = off ? Math.min(idle, V * 1.2) : Math.max(idle + (full * turns - idle) * Math.min(1, L * 1.5), Math.min(full, V * 1.15)); this.w += clamp(goal - this.w, -90 * dt, 110 * dt);
    const good = 0.845 * (1 + (1 - k.mast) * 0.05), flying = (good * P) / Math.max(20, un), stalled = 10300 * (1 + (1 - k.mast) * 0.22) * hp ** 0.6 * r * hot * thin, A = Math.PI * RACER.prop.r ** 2; let pull = 0;
    if (P > 1) pull = (flying ** -8 + stalled ** -8) ** -0.125; this.pull = pull - 0.026 * A * 0.5 * RHO_A * u * Math.abs(u) * (1 - Math.min(1, L * 4)) + (off || L > 0.02 ? 0 : 160 - 40 * Math.min(4, V));
    this.washed = pull > 50 ? (-un + Math.sqrt(un * un + (2 * pull) / (RHO_A * A))) * 0.85 : 0;
    this.add(RACER.prop.x2, RACER.prop.y - CG, 0, this.pull, 0, 0);
    // The skin of wings, floats and struts cools the water: it needs wind, or the sea around the floats.
    this.coolant += ((73 * hp * (off ? 0 : 0.08 + 0.92 * r * hot) - (this.coolant - AIR) * cooling(V, this.wet) * (1.12 - 0.12 * k.foilDrag / 1.2 * 1)) / 62) * dt;
    if (this.wet > 0.3 && b.c.motor < -0.02) this.add(-0.5, -CG, 0, -190 * -b.c.motor * clamp(1 + u / 0.9, 0, 1), 0, 0);
  }

  protected aero(dt: number, u: number, n: number, v: number, V: number, h: number, k: BoatSim['mods']) {
    const { wx, wy, wz } = this.b, air = this.air, best = 1 + (k.foilMax - 1) * 0.3, slick = 0.55 + k.foilDrag * 0.375, near = Math.max(0.8, h + W.y), g = ((16 * near) / RACER.span) ** 2, free = g / (1 + g), a = this.ailerons;
    // Close to the speed of sound the air no longer gets out of the way; she reaches that only in a dive.
    const thick = 1 + 5 * smooth(0.64, 0.8, V / 340); let mean = 0, turn = 0, gone = 0, edge = -1;
    for (const s of this.wing) {
      const w = s.wash * this.washed, uu = u - wz * s.y + wy * s.z + w, z = s.z / HALF, vv = v + wx * s.y - wy * s.x, nn = (n + wz * s.x - wx * s.z - air.roll * z) * s.cy + vv * s.cz, own = (this.down * (0.86 + 0.34 * z * z) * free + this.lean * z) * Math.abs(uu);
      const d = s.z > 0 ? -a : a, ail = s.kind === 2 ? d * 18 * DEG : 0, top = (9.7 - (ail > 0 ? 6 * d : 0) + (Math.abs(z) > 0.6 ? 1.3 : 0)) * DEG * best;
      const cl = this.strip(s, dt, uu, nn + own, -1.4 * DEG, 0.42 * ail, top, (0.0062 + 0.03 * ail * ail) * slick * thick, -0.028, W.incidence);
      mean += (cl * s.area) / AREA; turn += (cl * z * s.area) / AREA; gone += (s.sep * s.area) / AREA; edge = Math.max(edge, Math.atan2(-(nn + own), uu) + W.incidence - top + 1.3 * DEG);
    }
    const quick = Math.min(1, dt * Math.max(6, V * 0.5)); this.down += (mean / (Math.PI * AR * 0.86) - this.down) * quick; this.lean += ((turn * 6) / (Math.PI * AR * 0.86) - this.lean) * quick; this.stall = gone; this.horn = V > 20 && edge > 0 && !this.mishap && this.wet < 0.4;
    const e = this.elevator * (this.elevator > 0 ? 26 : 20) * DEG, r = this.rudder * 25 * DEG;
    for (const s of this.tail) { const w = s.wash * this.washed, uu = u - wz * s.y + wy * s.z + w, nn = n + wz * s.x - wx * s.z + Math.abs(u) * this.down * 1.5 * lerp(0.75, 1, free); this.strip(s, dt, uu, nn, 0, -0.52 * e, 15 * DEG, (0.0075 + 0.05 * e * e) * slick * thick, 0, -0.35 * DEG); }
    for (const s of this.fin) { const uu = u - wz * s.y + s.wash * this.washed, nn = v + wx * s.y - wy * s.x; this.strip(s, dt, uu, nn, 0, -0.5 * r, 16 * DEG, (0.0075 + 0.05 * r * r) * slick * thick, 0, 0); }
    for (const [x, Y, z, side, under, front] of BULK) { const y = Y - CG, ux = u - wz * y + wy * z, uy = n + wz * x - wx * z, uz = v + wx * y - wy * x, q = 0.5 * RHO_A * Math.sqrt(ux * ux + uy * uy + uz * uz); this.add(x, y, z, -q * front * slick * thick * ux, -q * under * 0.55 * uy, -q * side * 0.6 * uz); }
  }

  /** Hands and feet. With simple steering the stick asks for a bank and a climb, and the pilot does the rest with the same rudders anybody has. */
  protected pilot(dt: number, V: number) {
    const b = this.b, { c, wx, wy, wz } = b, k = b.mods, dead = !!this.mishap || b.capsized, vs = this.slowest, afloat = b.sub > 0.02 || this.wet > 0.02, /* A hop off a wave is no flight yet: he holds her as she is and waits for the water. */ water = afloat || this.agl < 5 && V < vs * 1.03 && this.lever > 0.3 && this.aloft < 0.9, q = Math.max(700, 0.5 * RHO_A * V * V);
    this.aloft = approach(this.aloft, water ? 0 : 1, dt * (water ? 2.5 : 1.2)); this.lifted = approach(this.lifted, dead || (c.assist ? V < 12 && water : c.skegs) ? 0 : 1, dt * 0.8);
    // Whoever pulls longer than a moment loses the blood in his head; it comes back quickly.
    this.grey = clamp(this.grey + dt * (this.g > LIMITS.grey && !dead ? (this.g - LIMITS.grey) * 0.16 : -0.45), 0, 0.85); if (!this.mishap && (V > LIMITS.never || Math.abs(this.g) > 11)) this.crash('fast');
    let e = clamp(c.stick, -1, 1), a = clamp(c.steer, -1, 1), r = clamp(c.pedals, -1, 1); if (this.auto > 0) this.auto--; else this.level = null;
    { const home = this.stray(afloat || dead); if (this.astray) { a = clamp(home * 1.6, -1, 1); e = Math.max(e, 0.03); } }
    if (dead) e = a = r = 0;
    else if (c.assist || this.astray || this.auto > 0) {
      const heel = b.heel, soft = Math.min(3, 2600 / q), path = V > 5 ? Math.asin(clamp(b.vy / V, -1, 1)) : 0, fast = smooth(vs * 1.15, vs * 2.2, V);
      const bank = Math.sign(a) * Math.abs(a) ** 1.25 * this.steep(V), wantRoll = clamp((bank - heel) * 2.7 + this.leaned, -1.9, 1.9), airA = clamp((wantRoll - wx) * 0.62 * soft, -1, 1);
      let g = Math.sign(e) * Math.abs(e) ** 1.3 * 17 * DEG; const dip = clamp((vs * (e < 0.12 ? 1.25 : 1.15) - V) * 0.02, 0, 0.25) * (e < 0.12 ? 1 : smooth(0.1, 0.5, this.lever));
      // For speed he puts the nose down, but not into the sea: just off the water and under power he holds her there until she has it.
      g -= this.lever > 0.3 ? Math.min(dip, (Math.max(0, this.agl - 1) * 0.25) / Math.max(25, V)) : dip; g = Math.min(g, ((CEILING - b.y) * 0.16) / Math.max(40, V));
      const lift = G / Math.max(25, V), heavy = LIMITS.grey * lift, wantPitch = clamp(((g - path) * 1.7) / Math.max(0.35, Math.cos(heel)) + lift * Math.sin(heel) * Math.tan(clamp(heel, -1.36, 1.36)), -1.2 * lift - 0.04, heavy), most = clamp((10.6 * DEG - this.alpha) * 3.2, -0.5, 0.5), err = clamp(wantPitch, -0.35, e < 0.12 ? most : Math.max(most, 0.3 * (1 - smooth(0.1, 0.5, this.lever)))) - wz;
      this.trimmed = clamp(this.trimmed + err * soft * lerp(1.7, 6, fast) * dt * this.aloft, -0.8, 1); const calm = this.aloft * (Math.abs(bank - heel) < 0.12 ? 1 : 0); this.leaned = clamp(this.leaned + (bank - heel) * calm * dt * 1.2, -0.3, 0.3); this.braced = clamp(this.braced + this.slip * calm * dt * 0.7, -0.3, 0.3);
      // He pulls as he banks and lets go as he levels out; trimming alone comes seconds too late at this speed.
      const pull = (0.05 * fast * (1 / Math.max(0.24, Math.cos(heel)) - 1) * 23000) / q, airE = this.trimmed + pull + err * lerp(1.4, 2.6, fast) * soft, airR = clamp(this.braced + (this.slip * 2.4 + (wy + lift * Math.sin(heel)) * 0.6) * Math.min(1.6, soft), -1, 1);
      // On the water the same thumb turns her with the rudders, and the stick finds the angle at which the floats run best.
      const goal = (V < 12 ? 3.5 : lerp(6.6, 5, smooth(16, 30, V)) + 3.4 * smooth(vs * 0.94, vs * 1.04, V) * smooth(0.3, 0.6, this.lever)) * DEG + (e > 0 ? e * 4 * smooth(vs * 0.98, vs * 1.06, V) : e * 6) * DEG, wetE = clamp((goal - b.pitch) * lerp(9, 5, smooth(30, 50, V)) - wz * lerp(1.8, 2.4, smooth(30, 50, V)) + (V < 14 ? 0.6 : 0.2), -1, 1), wetA = clamp((-heel * 3 - wx) * Math.min(3, soft), -1, 1), going = this.lever > 0.03 || b.sog > 2; if (Math.abs(a) > 0.05 || !going || this.aloft > 0.5) this.keep = null; else this.keep ??= b.heading;
      const off = this.keep === null ? 0 : wrap(this.keep - b.heading), wetR = clamp(this.keep === null ? a : this.braced + off * 5 + wy * 2.4, -1, 1), f = this.aloft; if (f < 0.05) { this.leaned = 0; this.braced = this.keep === null || V < 6 ? 0 : clamp(this.braced + off * dt * 2, -0.4, 0.4); this.trimmed = clamp(wetE * 0.4, -0.2, 0.3); }
      e = lerp(wetE, airE, f); a = lerp(wetA, airA, f); r = lerp(wetR, airR, f);
    } else {
      // The faster, the heavier the stick: two arms move the rudders only a little at full speed.
      const arms = Math.min(1, 1400 / q); this.trimmed = clamp(this.trimmed + e * dt * 0.1 * this.aloft * arms, -0.5, 0.6); e = e * arms + this.trimmed; a *= Math.min(1, 6000 / q); r *= Math.min(1, 4500 / q);
    }
    const rate = dt * 3.6 * k.rate; this.elevator = approach(this.elevator, clamp(e, -1, 1), rate); this.ailerons = approach(this.ailerons, clamp(a, -1, 1), rate); this.rudder = approach(this.rudder, clamp(r, -1, 1), rate * 0.8); b.rudder = this.rudder * b.spec.rudder.max * DEG;
  }

  /** Autopilot, for hands that are needed elsewhere: course, and in the air the height as well. Called again and again for as long as it is on. */
  override hold(heading: number) {
    const b = this.b, c = b.c, e = wrap(heading - b.heading); this.auto = 4; if (this.aloft < 0.5) { this.level = null; c.stick = 0; c.steer = Math.abs(e) < 0.04 && b.sog > 6 ? 0 : clamp(e * 2.2 + b.wy * 1.4, -1, 1); return; }
    // After the take-off he climbs clear; at speed low over the sea is where she was meant to stay.
    this.level ??= this.agl > 40 ? b.y : this.airspeed < this.slowest * 1.7 ? b.y + 80 : b.y + Math.max(0, 15 - this.agl); const V = Math.max(50, this.airspeed), way = clamp((this.level - b.y) * 0.3, -10, 12) / V, s = way / (17 * DEG); c.steer = clamp(e * 1.6, -0.7, 0.7); c.stick = Math.sign(s) * Math.min(0.8, Math.abs(s) ** (1 / 1.3));
  }

  /** Others see how hot she is, where others have their flaps: below zero, so that such a report is known for hers. */
  protected get levers(): [number, number] { return [-clamp((this.coolant - 20) / 100, 0.01, 1), this.lifted]; }
  protected set levers(v) { this.coolant = 20 - v[0] * 100; this.lifted = v[1]; }
  override mirror(p: number[], o: number, k: number) { super.mirror(p, o, k); if (p.length < o + 14) return; this.washed = this.lever > 0.02 ? 26 * Math.sqrt(this.lever) * (1 - 0.8 * smooth(20, 190, this.airspeed)) : 0; }
}
