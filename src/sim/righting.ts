import type { BoatSim } from './boat.ts';
import { DEG, clamp, lerp, smooth } from './math.ts';

/** What `Controls.heave` says beyond leaning out, 0..1: climb in over the side now. */
export const STEP_IN = 2;
/** Heel below which the crew can swing a leg over the side, and below which they climb in on their own. */
export const STEP = 56 * DEG; const LATE = 34 * DEG;
/** Water in the sail and the cockpit has to run out as she comes up: roll damping per kilo of crew. */
export const DRAIN = 30;
/** Seconds the sheets stay loose once everybody is on board, unless somebody takes the helm sooner. */
export const LOOSE = 10;

/** Seconds until help comes to a keelboat that stays down. */
export const PULLED = 9;

/** Heel measured towards the side that is down, on through 180 degrees and beyond, so nobody changes sides upside down. */
export const over = (b: BoatSim) => { const h = b.heel * b.low; return h < -Math.PI / 2 ? h + 2 * Math.PI : h; };
/** Can she lie on her side until somebody rights her? */
export const capsizes = (b: BoatSim) => b.spec.board.type === 'daggerboard' || b.spec.engine?.drive === 'jet';
/** Is enough of the board out to stand on? */
export const boardOut = (b: BoatSim) => b.spec.board.span * (1 - b.board * b.spec.board.travel) > 0.4;
/** How far up she is, 0 on her side or worse .. 1 with the crew aboard. */
export const upright = (b: BoatSim) => (b.capsized ? clamp(1 - (over(b) - 20 * DEG) / (75 * DEG), 0, 0.97) : 1);

/** Where a sailor stands to right her, in body axes: feet, a direction up through the body, and the hips. */
export interface Perch { foot: [number, number]; lean: [number, number]; hip: [number, number]; /** Level, away from the rig. */ out: [number, number] }
export const newPerch = (): Perch => ({ foot: [0, 0], lean: [0, 0], hip: [0, 0], out: [0, 0] });
/** Feet on the board, or on the edge of the upturned hull until she lies on her side; hands on the high side, body hung out by `far` 0..1. */
export function perch(b: BoatSim, far: number, p: Perch): Perch {
  const s = b.spec, h = over(b), R = b.R, l = Math.hypot(R[4], R[5]) || 1, uy = R[4] / l, uz = R[5] / l, oy = b.low * uz, oz = -b.low * uy;
  const span = s.board.span * (1 - b.board * s.board.travel), turtle = smooth(108 * DEG, 138 * DEG, h), half = (s.wingBeam ?? s.hull.beam) / 2;
  const a = lerp(14, 58, far) * DEG * lerp(1, 0.8, turtle), c = Math.cos(a), n = Math.sin(a);
  p.foot[0] = lerp(s.board.yTop - 0.58 * span, s.wingBeam ? 0.45 : 0.18, turtle); p.foot[1] = lerp(0, b.low * half * 0.94, turtle);
  p.lean[0] = uy * c + oy * n; p.lean[1] = uz * c + oz * n; p.out[0] = oy; p.out[1] = oz;
  p.hip[0] = p.foot[0] + p.lean[0] * 0.95; p.hip[1] = p.foot[1] + p.lean[1] * 0.95; return p;
}

/**
 * The crew of a capsized dinghy. `climb` runs 0..1 from the water onto the board and 1..2 in over the high side.
 * Returns the turning moment with which they bring her bow towards the wind, as an angular acceleration.
 */
export function crewRight(b: BoatSim, dt: number): number {
  const c = b.c, h = over(b);
  // Nobody holds a sheet, a spinnaker halyard or a paddle while swimming.
  c.kite = false; c.motor = 0; b.soak = h > 45 * DEG ? Math.min(1, b.soak + dt / 50) : Math.max(0, b.soak - dt / 4);
  if (b.climb > 1 && Math.abs(b.heel) > 72 * DEG) {
    // Down she goes again. On the other side they have to swim round once more.
    if (h > 0) b.climb = 0.7; else { b.low = -b.low; b.climb = 0.15; }
  } else if (b.climb > 1) {
    b.climb = Math.min(Math.abs(b.heel) < 20 * DEG && Math.abs(b.wx) < 0.5 ? 2 : 1.95, b.climb + dt / (b.hasty ? 1.3 : 2.4)); b.hike *= Math.exp(-dt * 3);
  } else {
    if (h < LATE || (h < STEP && b.climb >= 0.8 && c.heave >= STEP_IN)) { b.hasty = h >= LATE; b.climb = 1.001; return 0; }
    const swim = h > 120 * DEG ? 11 : 7; b.climb = clamp(b.climb + (c.righting ? dt / swim : -dt / 0.6), 0, 1);
    b.hike += clamp((b.climb === 1 && c.righting ? Math.min(1, c.heave) : 0) - b.hike, -1.4 * dt, 1.4 * dt);
  }
  if (c.heave < STEP_IN) c.heave = Math.max(0, c.heave - dt / 2.2);
  // Hanging on to the hull and then aboard they turn her: a sail that comes up with the wind across the deck throws her over again.
  if (!c.righting && b.climb <= 1) return 0; const want = 42 * DEG * (b.twa < 0 ? -1 : 1);
  return clamp((want - b.twa) * 0.8, -0.45, 0.45) - (b.wy * b.R[4] + b.wz * b.R[5]) * 1.8;
}
/**
 * The rider of a jetski that went over: swims round to the stern while `climb` runs 0..1, takes hold of the edge and rolls her
 * upright, and climbs back on over the stern, 1..2. Returns the angular acceleration about the length of the boat.
 */
export function remount(b: BoatSim, dt: number): number {
  const c = b.c, h = over(b), a = Math.abs(b.heel); c.motor = 0;
  if (b.climb > 1) { if (a > 72 * DEG) b.climb = 0.7; else b.climb = Math.min(a < 20 * DEG ? 2 : 1.95, b.climb + dt / 2.2); }
  else if (b.climb >= 0.8 && a < LATE) b.climb = 1.001;
  else b.climb = clamp(b.climb + (c.righting ? dt / 5 : -dt / 1.5), 0, 1);
  const pull = b.climb === 1 && c.righting ? Math.min(1, c.heave) : 0; b.hike = pull; if (c.heave < STEP_IN) c.heave = Math.max(0, c.heave - dt / 2.2);
  // One who hangs on to the edge turns her the way she lies; nobody turns her past upright.
  return b.climb > 1 ? -clamp(b.heel * 22 + b.wx * 7, -9, 9) : pull ? -b.low * 11 * pull * smooth(0, 40 * DEG, h) - b.wx * 4 : -b.wx * 0.8;
}
/** Share of their weight the crew have out of the water. */
export const aboard = (b: BoatSim) => smooth(0.12, 0.45, b.spec.board.span * (1 - b.board * b.spec.board.travel)) * smooth(0.6, 1, b.climb);
/** Climbing in, they keep her level: weight across the boat, + to starboard. */
export const balance = (b: BoatSim) => -clamp(b.heel * 2.6 + b.wx * 1.1, -1, 1) * b.spec.crew.arm * 0.95;
