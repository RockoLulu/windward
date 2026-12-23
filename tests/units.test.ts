import { expect, it } from 'vitest';
import { UNITS, cleanUnits, noUnits, show } from '../src/ui/units.ts';

it('converts what the instruments show', () => {
  const u = noUnits(), at = (k: keyof typeof u, i: number, v: number) => show({ ...u, [k]: i }, k, v);
  expect(show(u, 'speed', 5)).toBe('9.7'); expect(at('speed', 1, 5)).toBe('18.0'); expect([0, 5.4, 5.5, 40].map((v) => at('wind', 2, v))).toEqual(['0', '3', '4', '12']);
  expect([show(u, 'dist', 504), show(u, 'dist', 1852), at('dist', 1, 1500), at('dist', 2, 100)]).toEqual(['500 m', '1.0 nm', '1.5 km', '330 ft']);
  expect([show(u, 'depth', 4.26), show(u, 'depth', 31.4), at('depth', 1, 2), at('depth', 2, 9.144)]).toEqual(['4.3 m', '31 m', '6.6 ft', '5.0 fm']);
  expect([show(u, 'heading', -0.001), at('heading', 1, -0.01), at('heading', 1, Math.PI / 2)]).toEqual(['000°', 'N', 'E']);
});
it('ignores stored units it does not know', () => { expect(cleanUnits({ speed: 99, wind: 1, dist: 'x', heading: -1 })).toEqual({ ...noUnits(), wind: 1 }); for (const l of Object.values(UNITS)) expect(l.length).toBeGreaterThan(1); });
