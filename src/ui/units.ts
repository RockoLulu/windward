import { KN } from '../sim/math.ts';
import { fixed, t, txt } from './lang.ts';

/** Units the player picked by tapping an instrument, as an index into the lists below. */
export interface Units { speed: number; wind: number; dist: number; heading: number; depth: number; height: number; climb: number }
export const noUnits = (): Units => ({ speed: 0, wind: 0, dist: 0, heading: 0, depth: 0, height: 0, climb: 0 });

type Unit = [name: string, format: (v: number) => string];
const one = (f: number) => (v: number) => fixed(v * f, 1), KMH: Unit = ['km/h', one(3.6)], KNOTS: Unit = ['kn', one(KN)], MS: Unit = ['m/s', one(1)], MPH: Unit = ['mph', one(2.23694)];
/** Upper limits of the Beaufort steps, m/s. */
const FORCE = [0.3, 1.6, 3.4, 5.5, 8, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7], POINTS = [txt('N'), txt('NNE'), txt('NE'), txt('ENE'), txt('E'), txt('ESE'), txt('SE'), txt('SSE'), txt('S'), txt('SSW'), txt('SW'), txt('WSW'), txt('W'), txt('WNW'), txt('NW'), txt('NNW')];
const beaufort = (v: number) => { const i = FORCE.findIndex((q) => v < q); return String(i < 0 ? 12 : i); };
const tens = (v: number) => String(v < 60 ? Math.max(5, Math.round(v / 5) * 5) : Math.round(v / 10) * 10);

const deep = (n: string, f: number): Unit => [n, (v) => `${v * f < 9.95 ? fixed(v * f, 1) : Math.round(v * f)} ${n}`];

const high = (v: number) => { const a = Math.max(0, v); return a < 100 ? Math.round(a) : a < 1000 ? Math.round(a / 5) * 5 : Math.round(a / 10) * 10; }, signed = (f: number) => (v: number) => `${v * f >= 0.05 ? '+' : v * f <= -0.05 ? '−' : ''}${fixed(Math.abs(v * f), 1)}`;

/** All take SI units: m/s, metres, radians. */
export const UNITS: Record<keyof Units, Unit[]> = {
  speed: [KNOTS, KMH, MPH, MS],
  wind: [KNOTS, MS, ['Bft', beaufort], KMH, MPH],
  dist: [['m, nm', (v) => (v < 1000 ? `${tens(v)} m` : `${fixed(v / 1852, 1)} nm`)], ['m, km', (v) => (v < 1000 ? `${tens(v)} m` : `${fixed(v / 1000, 1)} km`)], ['ft, mi', (v) => (v < 300 ? `${tens(v * 3.28084)} ft` : `${fixed(v / 1609.34, 1)} mi`)], [txt('cables'), (v) => `${fixed(v / 185.2, 1)} ${t('cables')}`]],
  depth: [deep('m', 1), deep('ft', 3.28084), deep('fm', 1 / 1.8288)],
  height: [['m', (v) => `${high(v)} m`], ['ft', (v) => `${high(v * 3.28084)} ft`]],
  climb: [['m/s', signed(1)], ['ft/min', (v) => `${v > 0.05 ? '+' : v < -0.05 ? '−' : ''}${Math.abs(Math.round(v * 19.685) * 10)}`]],
  heading: [['°', (v) => String(((Math.round((v * 180) / Math.PI) % 360) + 360) % 360).padStart(3, '0') + '°'], [txt('points'), (v) => t(POINTS[((Math.round((v * 8) / Math.PI) % 16) + 16) % 16])]],
};
export const unit = (u: Units, k: keyof Units) => t(UNITS[k][u[k]][0]);
export const show = (u: Units, k: keyof Units, v: number) => UNITS[k][u[k]][1](v);
export function cleanUnits(v: unknown): Units { const o = noUnits(), r = (v ?? {}) as Record<string, unknown>; for (const k of Object.keys(o) as (keyof Units)[]) if (Number.isInteger(r[k]) && UNITS[k][r[k] as number]) o[k] = r[k] as number; return o; }
