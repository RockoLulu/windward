import { txt } from '../ui/lang.ts';
import { MASTS, SQUARE_AREA } from './barque.ts';
import { JETSKI } from './jetski.ts';
import { G, RHO_W, clamp, lerp } from './math.ts';
import type { EngineSpec } from './planing.ts';
import { jetskiOf, yachtOf } from './motorHulls.ts';
import { veeOf, type VeeSpec } from './rib.ts';
import { MOTORGLIDER, podOf } from './glider.ts';
import { floatsOf } from './floatplane.ts';
import { SEAPLANE } from './seaplane.ts';
import { FLOAT } from './seaplaneShape.ts';
import { RACEPLANE } from './racer.ts';
import { SKATE } from './racerShape.ts';
import { YACHT80 } from './yacht.ts';

/**
 * Body frame used everywhere: x forward, y up, z to starboard, origin amidships on the
 * design waterline. Dimensions follow published data where available; the rest is estimated.
 */
export type BoatId = 'laser' | 'moth' | 'skiff49' | 'j70' | 'comfortina39' | 'swan60' | 'ac75' | 'dragon' | 'barque' | 'rib' | 'yacht80' | 'jetski' | 'seaplane' | 'glider' | 'racer';

export interface HullSpec {
  loa: number; lwl: number; beam: number;
  /** Sheer height above the waterline at bow and stern. */
  fBow: number; fStern: number;
  /** Beam at transom / max beam, station of max beam (0 = stern). */
  transom: number; maxAt: number;
  /** Section fullness: 2 = elliptical, higher = flatter floor. */
  full: number;
  /** Keel-line height at stern and stem, relative to the waterline. */
  kStern: number; kBow: number;
  bowPow: number;
  /** Hulls with long overhangs: how sharply the keel line bends up aft and forward, how hollow the sheer is, and how much longer the waterline gets when heeled. */
  kPow?: [number, number]; spring?: number; grow?: number;
  /** Hard-chined bottom between air tubes instead of round sections. */
  vee?: VeeSpec;
  /** Hard-chined planing hull without tubes: which lines, in motorHulls.ts. */
  chined?: 'yacht' | 'jetski' | 'floats' | 'skates' | 'pod';
}
export interface FoilSpec {
  x: number;
  /** Where the foil leaves the hull. */
  yTop: number;
  span: number; chord: number; tipChord: number; sweep: number;
  cd0: number;
}
export interface BoardSpec extends FoilSpec {
  type: 'daggerboard' | 'lifting' | 'fixed';
  ballast: number;
  /** Fraction of the span that can be retracted. */
  travel: number;
  bulb: number;
}
export interface SailSpec {
  area: number; foot: number; luff: number;
  /** Foot height above waterline. */
  y: number;
  /** x of the tack, and of the head. */
  x: number; xHead: number;
  taper: number;
  min: number; max: number;
  /** Moulded or double-skinned sail: keeps its section when lightly loaded, does not stretch, twists little. */
  stiff?: boolean;
  /** Weight of the boom and what hangs on it, kg, where the cloth alone would say too little. */
  boom?: number;
}
/** Square rig: yards that brace round on the fore and main mast. `main` is then the spanker and `jib` stands for all staysails. */
export interface SquareSpec {
  /** Fore-and-aft position of the masts, main mast first. */
  masts: number[];
  /** Total area of one mast, for trim and sound, m2. */
  area: number;
  /** Sharpest angle between the yards and the keel, degrees, and how fast the crew hauls them round. */
  min: number; rate: number;
}
/** Hydrofoils that carry the whole boat. */
export interface FlightSpec {
  /**
   * `t`: horizontal wings on the ends of the board and the rudder, kept at height by a bow wand.
   * `arms`: one canting arm per side with a wing on its end; leeward arm down, windward arm out of the water as ballast.
   */
  kind: 't' | 'arms';
  /** Main wing, tip to tip. */
  span: number; chord: number; tipChord: number;
  /** Horizontal wing at the foot of the rudder. */
  tailSpan: number; tailChord: number;
  /** How far the hull is lifted above its floating position in steady flight, metres. */
  ride: number;
  /** Boat speed at which it lifts off, knots. */
  takeoff: number;
  /** Profile drag of the wings, and flat-plate area (m2) of everything the wind sees except the sails. */
  cd0: number; cda: number;
  /** Above this speed (m/s) the helm is geared down with its square, so full rudder is a steady turn and not a trip hazard. */
  grip: number;
  /** Fixed incidence of the tail wing, degrees. */
  tail: number;
  /** Hinge of the starboard arm in body axes; angles in degrees from straight down, positive outboard. */
  arm?: { x: number; y: number; z: number; length: number; mass: number; down: number; up: number };
}
export interface BoatSpec {
  id: BoatId; name: string; kind: string; blurb: string;
  hull: HullSpec;
  hullMass: number; hullCg: number;
  crew: { n: number; mass: number; arm: number; y: number; x: number; trapeze: boolean;
    /** Everybody on the side deck facing in, helm first: where they sit along the boat. */
    seats?: number[] };
  board: BoardSpec;
  rudder: FoilSpec & { max: number; rate: number };
  mast: { x: number; height: number; mass: number; deckY: number; seal: number };
  /** Missing on a boat with an `engine`, which has no sails at all. */
  main: SailSpec; jib?: SailSpec; kite?: SailSpec & { asym: boolean; hoist: number;
    /** Length of the pole of a symmetric spinnaker. It swings on the mast, always out to windward. */
    pole?: number };
  reefs: number;
  planing: boolean;
  /** Residuary resistance multiplier. */
  resid: number;
  trimRate: number;
  /** Heel (deg) sailors aim for. */
  heelTarget: number;
  /** Speed made good compared with a plain displacement hull, for sizing race courses. */
  pace?: number;
  /** Target true-wind angles upwind / downwind, deg. */
  upTwa: number; downTwa: number;
  hullColor: string;
  motorKn: number;
  wingBeam?: number;
  /** Set on foiling boats. `board` is then the main strut (`t`) or a stand-in for one lowered arm (`arms`). */
  flight?: FlightSpec;
  /** Set on square-riggers. */
  square?: SquareSpec;
  /** Flat-plate area (m2) of hull and rigging from ahead, where the estimate from the hull would miss a forest of spars. */
  cda?: number;
  /** Bollard pull of the engine as a share of the weight; 0.03 when left out. */
  thrust?: number;
  /** How hard heeling turns the hull to windward, 0.06 when left out: less for a long narrow one. */
  helm?: number;
  /** Extra turn past half helm, 0.16 when left out. */
  whip?: number;
  /** Set on boats that only motor. */
  engine?: EngineSpec;
}

/** The coach boat. `board` is the leg of the outboard below the hull, `mast` the arch with the lights and the aerial. */
const RIB: Omit<BoatSpec, 'main'> = {
  id: 'rib', name: 'Coach RIB', kind: txt('Rigid inflatable, 115 hp'),
  blurb: txt('The boat that follows the others. Deep-V hull, air tubes and one big outboard: push the lever forward, wait for the bow to drop, and hold on.'),
  hull: { loa: 6.3, lwl: 5, beam: 2.5, fBow: 1.0, fStern: 0.56, transom: 1, maxAt: 0.4, full: 2, kStern: -0.3, kBow: 0.62, bowPow: 2.4, vee: { transom: 0.06, dead: 23, chine: 0.86, tube: 0.25, yStern: 0.31, yBow: 0.76 } },
  hullMass: 890, hullCg: 0.3,
  crew: { n: 2, mass: 80, arm: 0.3, y: 1.0, x: -0.72, trapeze: false },
  board: { type: 'fixed', x: -3.05, yTop: -0.26, span: 0.5, chord: 0.26, tipChord: 0.2, sweep: 0, cd0: 0.02, ballast: 0, travel: 0, bulb: 0 },
  rudder: { x: -3.05, yTop: -0.26, span: 0.5, chord: 0.26, tipChord: 0.2, sweep: 0, cd0: 0.02, max: 30, rate: 42 },
  mast: { x: -2.35, height: 1.95, mass: 26, deckY: 0.35, seal: 0 },
  reefs: 0, planing: true, resid: 1, trimRate: 1, heelTarget: 25, upTwa: 0, downTwa: 180,
  hullColor: '#e8eaea', motorKn: 38, cda: 1.35, engine: { drive: 'outboard', cg: -0.72, prop: 0.35, gear: 2.15, torque: 142, rpm: 5700, idle: 720 },
};

export const BOATS: Record<BoatId, BoatSpec> = {
  laser: {
    id: 'laser', name: 'Laser', kind: txt('Single-handed dinghy'),
    blurb: txt('One sail, one sailor. Hike hard, lift the daggerboard downwind, and expect to swim.'),
    hull: { loa: 4.2, lwl: 3.81, beam: 1.39, fBow: 0.36, fStern: 0.22, transom: 0.72, maxAt: 0.42, full: 3.2, kStern: -0.01, kBow: 0.08, bowPow: 2.1 },
    hullMass: 66, hullCg: 0.12,
    crew: { n: 1, mass: 80, arm: 1.12, y: 0.48, x: -0.35, trapeze: false },
    board: { type: 'daggerboard', x: 0.27, yTop: -0.1, span: 0.76, chord: 0.38, tipChord: 0.31, sweep: 0.12, cd0: 0.009, ballast: 0, travel: 0.97, bulb: 0 },
    rudder: { x: -2.16, yTop: 0.02, span: 0.58, chord: 0.22, tipChord: 0.17, sweep: 0.05, cd0: 0.01, max: 42, rate: 220 },
    mast: { x: 1.2, height: 5.55, mass: 9, deckY: 0.3, seal: 0.02 },
    main: { area: 7.06, foot: 2.6, luff: 4.75, y: 0.95, x: 1.2, xHead: 1.05, taper: 0.78, min: 3, max: 96 },
    reefs: 0, planing: true, resid: 1, trimRate: 0.9, heelTarget: 2, upTwa: 46, downTwa: 165,
    hullColor: '#f4f6f5', motorKn: 1.8,
  },
  moth: {
    id: 'moth', name: 'Moth', kind: txt('Single-handed foiler'),
    blurb: txt('Thirty kilos of carbon on two T-foils. Wobbly at rest, silent and very fast once the hull lifts clear.'),
    hull: { loa: 3.355, lwl: 3.3, beam: 0.36, fBow: 0.4, fStern: 0.36, transom: 0.8, maxAt: 0.45, full: 3.4, kStern: 0.0, kBow: 0.02, bowPow: 2.4 },
    hullMass: 26, hullCg: 0.2,
    crew: { n: 1, mass: 76, arm: 1.3, y: 0.62, x: -0.45, trapeze: false },
    board: { type: 'daggerboard', x: 0.22, yTop: -0.1, span: 1.02, chord: 0.12, tipChord: 0.11, sweep: 0, cd0: 0.008, ballast: 0, travel: 0, bulb: 0 },
    rudder: { x: -2.05, yTop: 0.0, span: 1.06, chord: 0.11, tipChord: 0.1, sweep: 0, cd0: 0.009, max: 30, rate: 200 },
    mast: { x: 0.72, height: 5.2, mass: 3, deckY: 0.36, seal: 0.03 },
    main: { area: 8.25, foot: 2.05, luff: 5.0, y: 0.6, x: 0.72, xHead: 0.5, taper: 0.5, min: 2, max: 85, stiff: true },
    reefs: 0, planing: true, resid: 0.6, trimRate: 1.1, heelTarget: 0, pace: 2.9, upTwa: 48, downTwa: 140,
    hullColor: '#1c1f23', motorKn: 1.6, wingBeam: 2.25,
    flight: { kind: 't', span: 0.98, chord: 0.12, tipChord: 0.07, tailSpan: 0.72, tailChord: 0.09, ride: 0.62, takeoff: 7.5, cd0: 0.006, cda: 0.15, tail: 0.5, grip: 4.4 },
  },
  skiff49: {
    id: 'skiff49', name: '49er', kind: txt('Olympic skiff'),
    blurb: txt('Two on trapeze and a huge gennaker. Never flat for long, never slow either.'),
    hull: { loa: 4.99, lwl: 4.75, beam: 1.75, fBow: 0.5, fStern: 0.34, transom: 0.78, maxAt: 0.32, full: 3.6, kStern: 0.0, kBow: 0.0, bowPow: 1.7 },
    hullMass: 112, hullCg: 0.2,
    crew: { n: 2, mass: 82, arm: 2.3, y: 0.62, x: -0.5, trapeze: true },
    board: { type: 'daggerboard', x: 0.2, yTop: -0.12, span: 1.22, chord: 0.31, tipChord: 0.23, sweep: 0.06, cd0: 0.008, ballast: 0, travel: 0.95, bulb: 0 },
    rudder: { x: -2.75, yTop: 0.0, span: 0.85, chord: 0.22, tipChord: 0.16, sweep: 0.03, cd0: 0.009, max: 38, rate: 200 },
    mast: { x: 0.95, height: 8.6, mass: 12, deckY: 0.42, seal: 0.03 },
    main: { area: 16.1, foot: 2.5, luff: 7.35, y: 1.1, x: 0.95, xHead: 0.7, taper: 0.42, min: 2, max: 80 },
    jib: { area: 5.1, foot: 1.5, luff: 5.3, y: 0.75, x: 2.4, xHead: 1.1, taper: 0.9, min: 9, max: 60 },
    kite: { area: 38, foot: 4.6, luff: 8.1, y: 0.9, x: 4.1, xHead: 0.95, taper: 0.45, min: 22, max: 80, asym: true, hoist: 3 },
    reefs: 0, planing: true, resid: 0.5, trimRate: 1.1, heelTarget: 1, pace: 1.35, upTwa: 44, downTwa: 142,
    hullColor: '#f7f7f4', motorKn: 1.8, wingBeam: 2.9,
  },
  j70: {
    id: 'j70', name: 'J/70', kind: txt('Lifting-keel sportsboat'),
    blurb: txt('A 7 m keelboat that planes. Lift the keel for shallow water, and lose stiffness with it.'),
    hull: { loa: 6.93, lwl: 6.24, beam: 2.25, fBow: 0.78, fStern: 0.58, transom: 0.76, maxAt: 0.36, full: 3.0, kStern: 0.02, kBow: 0.05, bowPow: 2.0 },
    hullMass: 500, hullCg: 0.32,
    crew: { n: 4, mass: 78, arm: 1.12, y: 0.85, x: -0.7, trapeze: false },
    board: { type: 'lifting', x: 0.42, yTop: -0.2, span: 1.22, chord: 0.62, tipChord: 0.45, sweep: 0.05, cd0: 0.009, ballast: 290, travel: 0.48, bulb: 0.2 },
    rudder: { x: -3.35, yTop: 0.05, span: 1.05, chord: 0.31, tipChord: 0.22, sweep: 0.03, cd0: 0.01, max: 38, rate: 150 },
    mast: { x: 1.05, height: 9.0, mass: 28, deckY: 0.95, seal: 0.03 },
    main: { area: 13.9, foot: 2.75, luff: 7.75, y: 1.75, x: 1.05, xHead: 0.85, taper: 0.62, min: 2, max: 80 },
    jib: { area: 9.0, foot: 2.35, luff: 7.2, y: 1.05, x: 3.3, xHead: 1.15, taper: 0.92, min: 9, max: 62 },
    kite: { area: 45, foot: 5.0, luff: 8.6, y: 1.2, x: 4.9, xHead: 1.05, taper: 0.42, min: 24, max: 82, asym: true, hoist: 4 },
    reefs: 1, planing: true, resid: 0.62, trimRate: 0.6, heelTarget: 14, upTwa: 43, downTwa: 148,
    hullColor: '#e9eef2', motorKn: 5,
  },
  dragon: {
    id: 'dragon', name: txt('Dragon'), kind: txt('Classic one-design keelboat'),
    blurb: txt('Drawn in 1929 and still raced everywhere. Narrow, wet and close-winded: she heels early, then leans on a tonne of keel and goes.'),
    hull: { loa: 8.9, lwl: 5.7, beam: 1.95, fBow: 0.78, fStern: 0.55, transom: 0.34, maxAt: 0.5, full: 2.3, kStern: 0.46, kBow: 0.6, bowPow: 1.75, kPow: [1.75, 2.6], spring: 0.2, grow: 0.3 },
    hullMass: 676, hullCg: -0.1,
    crew: { n: 3, mass: 82, arm: 1.05, y: 0.75, x: -1.5, trapeze: false, seats: [-1.93, -0.98, -0.4] },
    board: { type: 'fixed', x: 0.42, yTop: -0.2, span: 1.0, chord: 2.3, tipChord: 1.4, sweep: 0.45, cd0: 0.005, ballast: 1000, travel: 0, bulb: 0 },
    rudder: { x: -1.95, yTop: -0.14, span: 0.98, chord: 0.36, tipChord: 0.46, sweep: -0.4, cd0: 0.007, max: 36, rate: 130 },
    mast: { x: 0.95, height: 11.0, mass: 24, deckY: 0.6, seal: 0.03 },
    main: { area: 16, foot: 3.4, luff: 9.6, y: 1.42, x: 0.95, xHead: 0.72, taper: 0.93, min: 2, max: 80 },
    jib: { area: 11.7, foot: 3.05, luff: 7.75, y: 0.78, x: 3.2, xHead: 1.0, taper: 0.93, min: 8, max: 62 },
    kite: { area: 23.6, foot: 3.9, luff: 7.6, y: 1.15, x: 3.2, xHead: 1.08, taper: 0.3, min: 20, max: 92, asym: false, hoist: 4, pole: 2.3 },
    reefs: 0, planing: false, resid: 0.7, trimRate: 0.5, heelTarget: 22, upTwa: 42, downTwa: 165,
    hullColor: '#7a3517', motorKn: 4,
  },
  comfortina39: {
    id: 'comfortina39', name: 'Comfortina 39', kind: txt('Swedish cruiser'),
    blurb: txt('Eight tonnes of manners. Stiff, dry and steady, happiest reaching between islands.'),
    hull: { loa: 11.85, lwl: 10.2, beam: 3.82, fBow: 1.42, fStern: 1.08, transom: 0.66, maxAt: 0.42, full: 2.35, kStern: 0.14, kBow: 0.2, bowPow: 2.2 },
    hullMass: 4900, hullCg: 0.38,
    crew: { n: 4, mass: 80, arm: 1.75, y: 1.5, x: -2.6, trapeze: false },
    board: { type: 'fixed', x: 0.55, yTop: -0.42, span: 1.5, chord: 1.75, tipChord: 1.2, sweep: 0.3, cd0: 0.0085, ballast: 3000, travel: 0, bulb: 0.18 },
    rudder: { x: -4.75, yTop: -0.12, span: 1.45, chord: 0.62, tipChord: 0.46, sweep: 0.05, cd0: 0.01, max: 36, rate: 75 },
    mast: { x: 1.75, height: 16.2, mass: 190, deckY: 1.65, seal: 0.05 },
    main: { area: 41, foot: 4.9, luff: 13.4, y: 2.75, x: 1.75, xHead: 1.45, taper: 0.72, min: 3, max: 78 },
    jib: { area: 34, foot: 4.75, luff: 13.0, y: 1.75, x: 5.55, xHead: 2.0, taper: 0.93, min: 10, max: 62 },
    kite: { area: 105, foot: 7.8, luff: 14.2, y: 2.0, x: 6.3, xHead: 1.85, taper: 0.42, min: 26, max: 82, asym: true, hoist: 7 },
    reefs: 2, planing: false, resid: 1, trimRate: 0.24, heelTarget: 20, upTwa: 45, downTwa: 155,
    hullColor: '#f3f1ea', motorKn: 6.5,
  },
  swan60: {
    id: 'swan60', name: 'Swan 60', kind: txt('Grand-prix cruiser-racer'),
    blurb: txt('Nineteen metres of power on a 3.6 m T-keel. Plan ahead: everything here has momentum.'),
    hull: { loa: 18.86, lwl: 17.2, beam: 5.1, fBow: 1.85, fStern: 1.45, transom: 0.78, maxAt: 0.36, full: 2.6, kStern: 0.12, kBow: 0.06, bowPow: 1.9 },
    hullMass: 11200, hullCg: 0.55,
    crew: { n: 10, mass: 84, arm: 2.45, y: 1.95, x: -3.0, trapeze: false },
    board: { type: 'fixed', x: 0.7, yTop: -0.6, span: 2.95, chord: 1.45, tipChord: 1.05, sweep: 0.15, cd0: 0.008, ballast: 7600, travel: 0, bulb: 0.42 },
    rudder: { x: -8.0, yTop: -0.2, span: 2.7, chord: 0.78, tipChord: 0.52, sweep: 0.04, cd0: 0.0095, max: 34, rate: 60 },
    mast: { x: 2.3, height: 26.5, mass: 560, deckY: 2.0, seal: 0.1 },
    main: { area: 112, foot: 7.7, luff: 23.2, y: 3.5, x: 2.3, xHead: 1.6, taper: 0.55, min: 2, max: 78 },
    jib: { area: 84, foot: 7.3, luff: 22.2, y: 2.15, x: 8.95, xHead: 2.9, taper: 0.93, min: 8, max: 62 },
    kite: { area: 300, foot: 13.2, luff: 24.5, y: 2.4, x: 10.9, xHead: 2.45, taper: 0.4, min: 24, max: 82, asym: true, hoist: 9 },
    reefs: 2, planing: false, resid: 0.6, trimRate: 0.2, heelTarget: 21, upTwa: 42, downTwa: 150,
    hullColor: '#10243f', motorKn: 9,
  },
  ac75: {
    id: 'ac75', name: 'AC75', kind: txt("America's Cup foiling monohull"),
    blurb: txt('Six and a half tonnes flying on one foil the size of a door. Three times the speed of the wind, so look far ahead.'),
    hull: { loa: 20.6, lwl: 19.6, beam: 4.8, fBow: 1.35, fStern: 1.2, transom: 0.72, maxAt: 0.42, full: 2.9, kStern: 0.0, kBow: 0.04, bowPow: 2.3 },
    hullMass: 3000, hullCg: 0.55,
    crew: { n: 8, mass: 88, arm: 1.9, y: 1.0, x: -3.2, trapeze: false },
    board: { type: 'fixed', x: 0.9, yTop: 0.1, span: 3.9, chord: 0.5, tipChord: 0.4, sweep: 0, cd0: 0.004, ballast: 0, travel: 0, bulb: 0 },
    rudder: { x: -9.2, yTop: 0.0, span: 3.5, chord: 0.42, tipChord: 0.3, sweep: 0.05, cd0: 0.0042, max: 24, rate: 45 },
    mast: { x: 1.9, height: 26.5, mass: 340, deckY: 1.25, seal: 0.2 },
    main: { area: 142, foot: 7.4, luff: 25.4, y: 1.5, x: 1.9, xHead: 1.1, taper: 0.45, min: 1, max: 45, stiff: true },
    jib: { area: 88, foot: 7.7, luff: 20.5, y: 1.45, x: 9.6, xHead: 2.3, taper: 0.93, min: 6, max: 40, stiff: true },
    reefs: 0, planing: true, resid: 0.32, trimRate: 0.5, heelTarget: 0, pace: 4.2, upTwa: 46, downTwa: 142,
    hullColor: '#14181d', motorKn: 9,
    flight: { kind: 'arms', span: 4.0, chord: 0.62, tipChord: 0.3, tailSpan: 2.4, tailChord: 0.3, ride: 1.6, takeoff: 17, cd0: 0.0031, cda: 0.9, tail: 0, grip: 14, arm: { x: 0.9, y: 0.25, z: 2.05, length: 4.6, mass: 1250, down: 32, up: 112 } },
  },
  barque: {
    id: 'barque', name: txt('Tall ship'), kind: txt('Three-masted barque'),
    blurb: txt('Eighty-one metres of steel, twenty-three sails and a hundred people hauling. She will not sail closer than six points to the wind, so think five minutes ahead.'),
    hull: { loa: 81, lwl: 70.4, beam: 12, fBow: 6.7, fStern: 5.7, transom: 0.4, maxAt: 0.48, full: 2.5, kStern: 1.2, kBow: 0.9, bowPow: 1.9 },
    hullMass: 1335000, hullCg: -0.1,
    crew: { n: 200, mass: 75, arm: 0, y: 5.2, x: 0, trapeze: false },
    board: { type: 'fixed', x: 0.5, yTop: -4.3, span: 0.9, chord: 44, tipChord: 40, sweep: 0, cd0: 0.004, ballast: 350000, travel: 0, bulb: 0 },
    rudder: { x: -33.5, yTop: -0.6, span: 4.4, chord: 2.3, tipChord: 2.0, sweep: 0, cd0: 0.012, max: 35, rate: 9 },
    mast: { x: MASTS.main.x, height: 41, mass: 60000, deckY: 4.3, seal: 0 },
    main: { area: 235, foot: 13.6, luff: 25, y: 8.4, x: -22.6, xHead: -23.8, taper: 0.8, min: 5, max: 72, boom: 1500 },
    jib: { area: 560, foot: 11, luff: 25, y: 8.5, x: 21, xHead: 17.5, taper: 0.7, min: 12, max: 62 },
    square: { masts: [MASTS.main.x, MASTS.fore.x], area: SQUARE_AREA, min: 34, rate: 6.5 },
    reefs: 3, planing: false, resid: 1.35, trimRate: 0.14, heelTarget: 14, upTwa: 65, downTwa: 160,
    hullColor: '#f2f2ee', motorKn: 15.5, cda: 270, thrust: 0.0165, helm: 0.02, whip: 0.02,
  },
  rib: RIB as BoatSpec, yacht80: YACHT80 as BoatSpec, jetski: JETSKI as BoatSpec, seaplane: SEAPLANE as BoatSpec, glider: MOTORGLIDER as BoatSpec, racer: RACEPLANE as BoatSpec,
};
/** Height of the highest thing on board above the water, for bridges. */
export const airDraft = (s: BoatSpec) => (s.engine ? s.mast.deckY : 0) + s.mast.height;
export const BOAT_IDS = Object.keys(BOATS) as BoatId[];
/** Boats with sails: the ones that have a speed table and turn up on their own. */
export const SAILING = BOAT_IDS.filter((id) => !BOATS[id].engine);
/** She is for exploring: nobody races her. */
export const FLIES = (id: BoatId) => ['air', 'soar', 'race'].includes(BOATS[id].engine?.drive ?? '');
/** Two floats under a body: she takes off from the water and lies at a quay. */
export const FLOATS = (id: BoatId) => ['floats', 'skates'].includes(BOATS[id].hull.chined ?? '');
/** A wheel under a body: she needs an airfield. */
export const WHEELS = (id: BoatId) => BOATS[id].hull.chined === 'pod';
export const RACING = BOAT_IDS.filter((id) => !FLIES(id));

// ---------------------------------------------------------------- upgrades

export type UpgradeId = 'sails' | 'rig' | 'hull' | 'bottom' | 'foils' | 'gear';
export type Upgrades = Record<UpgradeId, number>;
export const noUpgrades = (): Upgrades => ({ sails: 0, rig: 0, hull: 0, bottom: 0, foils: 0, gear: 0 });

export const UPGRADES: Record<UpgradeId, { name: string; effect: string; levels: [string, string, string, string]; cost: number }> = {
  sails: { name: txt('Sails'), effect: txt('More drive, holds its shape in gusts'), levels: [txt('Woven Dacron'), txt('Radial laminate'), txt('Carbon membrane'), txt('Moulded carbon')], cost: 1.2 },
  rig: { name: txt('Rig'), effect: txt('Less weight and windage aloft, so less heel'), levels: [txt('Aluminium'), txt('Tapered aluminium'), txt('Carbon'), txt('High-modulus carbon')], cost: 1.3 },
  hull: { name: txt('Hull laminate'), effect: txt('Lighter: accelerates and planes sooner'), levels: [txt('Polyester glass'), txt('Vinylester sandwich'), txt('Epoxy infusion'), txt('Prepreg carbon')], cost: 1.6 },
  bottom: { name: txt('Bottom finish'), effect: txt('Less skin friction, biggest gain in light air'), levels: [txt('Old antifouling'), txt('Fresh hard paint'), txt('Faired and burnished'), txt('Race-prepped')], cost: 0.7 },
  foils: { name: txt('Keel and rudder'), effect: txt('Less drag, stalls later, points higher'), levels: [txt('Stock foils'), txt('Faired foils'), txt('CNC epoxy'), txt('Moulded carbon')], cost: 1.0 },
  gear: { name: txt('Deck gear'), effect: txt('Sheets and halyards run faster'), levels: [txt('Standard blocks'), txt('Ball-bearing blocks'), txt('Two-speed purchase'), txt('Race hardware')], cost: 0.6 },
};
export const upgradePrice = (b: BoatSpec, u: UpgradeId, toLevel: number) =>
  Math.round((UPGRADES[u].cost * [0, 250, 600, 1300][toLevel] * (1 + Math.min(b.hull.loa, 30) / 9)) / 50) * 50;

export interface Mods {
  lift: number; sailDrag: number; stretch: number; mast: number; windage: number;
  hullMass: number; friction: number; foilDrag: number; foilMax: number; rate: number;
}
export const modsFor = (u: Upgrades): Mods => ({
  lift: [1, 1.035, 1.07, 1.1][u.sails], sailDrag: [1, 0.93, 0.87, 0.82][u.sails], stretch: [1, 0.6, 0.35, 0.15][u.sails],
  mast: [1, 0.86, 0.62, 0.5][u.rig], windage: [1, 0.96, 0.9, 0.86][u.rig],
  hullMass: [1, 0.95, 0.88, 0.8][u.hull],
  friction: [1.12, 1.02, 0.95, 0.9][u.bottom],
  foilDrag: [1.2, 1.05, 0.93, 0.85][u.foils], foilMax: [1, 1.06, 1.12, 1.18][u.foils],
  rate: [1, 1.35, 1.8, 2.4][u.gear],
});

// ---------------------------------------------------------------- hull geometry

/** Lofted hull form. The renderer and the buoyancy model use this same surface. */
export class HullShape {
  readonly h: HullSpec;
  /** Canoe-body draft, solved so the boat floats on its lines. */
  tc: number;
  constructor(h: HullSpec, tc: number) { this.h = h; this.tc = tc; }
  /** Half beam at the sheer; s = 0 stern .. 1 bow. */
  half(s: number) {
    const { beam, transom, maxAt, bowPow } = this.h, b = beam / 2;
    if (s < maxAt) return b * (transom + (1 - transom) * (1 - ((maxAt - s) / maxAt) ** 2));
    const t = (s - maxAt) / (1 - maxAt);
    return b * Math.max(0.012, Math.pow(1 - Math.pow(t, bowPow), 0.85));
  }
  sheer(s: number) {
    const { fBow, fStern } = this.h;
    return lerp(fStern, fBow, s) - (this.h.spring ?? 0.1) * (fBow + fStern) * 0.5 * Math.sin(Math.PI * s);
  }
  keel(s: number) {
    const { kStern, kBow, kPow } = this.h, mid = 0.46;
    const t = s < mid ? (mid - s) / mid : (s - mid) / (1 - mid);
    const end = s < mid ? kStern : kBow;
    return lerp(-this.tc, end, Math.pow(t, s < mid ? kPow?.[0] ?? 2.3 : kPow?.[1] ?? 2.6));
  }
  x(s: number) { return (s - 0.5) * this.h.loa; }
  /** Half width at height y for station s, or -1 outside. */
  width(s: number, y: number) {
    const k = this.keel(s), f = this.sheer(s);
    if (y < k || y > f) return -1;
    const q = (f - y) / (f - k);
    // Bow sections get more V-shaped.
    const n = lerp(this.h.full, 1.5, clamp((s - 0.55) / 0.45, 0, 1));
    return this.half(s) * Math.sqrt(Math.max(0, 1 - Math.pow(q, n)));
  }
  /** Point on the section curve, th = 0 keel .. PI/2 sheer. */
  section(s: number, th: number): [number, number] {
    const n = lerp(this.h.full, 1.5, clamp((s - 0.55) / 0.45, 0, 1));
    const k = this.keel(s), f = this.sheer(s);
    const q = Math.pow(Math.max(0, Math.cos(th)), 2 / n);
    return [f - q * (f - k), this.half(s) * Math.sin(th)];
  }
  /** Volume below y = 0. */
  displacement() {
    let v = 0;
    const N = 40, M = 14;
    for (let i = 0; i < N; i++) {
      const s = (i + 0.5) / N, k = this.keel(s);
      if (k >= 0) continue;
      for (let j = 0; j < M; j++) v += 2 * Math.max(0, this.width(s, k * (1 - (j + 0.5) / M))) * (-k / M);
    }
    return (v * this.h.loa) / N;
  }
}

const Vee = veeOf(HullShape), Chined = { yacht: yachtOf(HullShape), jetski: jetskiOf(HullShape), floats: floatsOf(HullShape, FLOAT), skates: floatsOf(HullShape, SKATE), pod: podOf(HullShape) };
const shapeOf = (h: HullSpec, tc: number): HullShape => new (h.vee ? Vee : h.chined ? Chined[h.chined] : HullShape)(h, tc);

export interface Voxels { n: number; x: Float64Array; y: Float64Array; z: Float64Array; v: Float64Array; dx: number; dy: number; dz: number }

export interface Derived {
  spec: BoatSpec;
  shape: HullShape;
  vox: Voxels;
  /** Total mass at stock spec, kg. */
  mass: number;
  wetted: number;
  boardVol: number;
}

const cache = new Map<BoatId, Derived>();
export function derive(id: BoatId): Derived {
  const hit = cache.get(id);
  if (hit) return hit;
  const spec = BOATS[id], h = spec.hull;
  const mass = spec.hullMass + spec.crew.n * spec.crew.mass + spec.board.ballast + spec.mast.mass + 2 * (spec.flight?.arm?.mass ?? 0);
  const boardVol = spec.board.ballast / 9500;
  const need = mass / RHO_W - boardVol;
  let lo = 0.02, hi = h.beam * 0.5;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (shapeOf(h, m).displacement() < need) lo = m; else hi = m;
  }
  const shape = shapeOf(h, (lo + hi) / 2);

  const nx = 12, ny = 5, nz = 6, sub = 3;
  const y0 = -shape.tc, y1 = Math.max(h.fBow, h.fStern), B = h.beam;
  const dx = h.loa / nx, dy = (y1 - y0) / ny, dz = B / nz;
  const X: number[] = [], Y: number[] = [], Z: number[] = [], V: number[] = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
    let c = 0, sx = 0, sy = 0, sz = 0;
    for (let a = 0; a < sub; a++) for (let b = 0; b < sub; b++) for (let d = 0; d < sub; d++) {
      const s = (i + (a + 0.5) / sub) / nx, y = y0 + (j + (b + 0.5) / sub) * dy, z = -B / 2 + (k + (d + 0.5) / sub) * dz;
      if (Math.abs(z) <= shape.width(s, y)) { c++; sx += shape.x(s); sy += y; sz += z; }
    }
    if (c) { X.push(sx / c); Y.push(sy / c); Z.push(sz / c); V.push((c / sub ** 3) * dx * dy * dz); }
  }
  const vox: Voxels = { n: X.length, x: Float64Array.from(X), y: Float64Array.from(Y), z: Float64Array.from(Z), v: Float64Array.from(V), dx, dy, dz };
  // Wetted girth integrated along the hull.
  let wetted = 0;
  for (let i = 0; i < 40; i++) {
    const s = (i + 0.5) / 40;
    let g = 0, py = shape.section(s, 0)[0], pz = 0;
    for (let j = 1; j <= 24; j++) {
      const [y, z] = shape.section(s, (j / 24) * Math.PI / 2);
      if (py < 0) g += Math.hypot(y - py, z - pz) * (y > 0 ? -py / (y - py) : 1);
      py = y; pz = z;
    }
    wetted += (2 * g * h.loa) / 40;
  }
  const out = { spec, shape, vox, mass, wetted, boardVol };
  cache.set(id, out);
  return out;
}

/** Knots a sailing boat reaches at best, on her fastest course in up to a gale, as she comes; from the tables in polars.ts. */
export const TOP_KN: Partial<Record<BoatId, number>> = { laser: 12, moth: 34, skiff49: 21, j70: 16, dragon: 11, comfortina39: 11, swan60: 17, ac75: 52, barque: 16 };
export const hullSpeed = (s: BoatSpec) => 0.4 * Math.sqrt(G * s.hull.lwl);
