import { describe, expect, it } from 'vitest';
import { quality } from '../src/render/assets.ts';
import { skiParts } from '../src/render/jetskiParts.ts';
import { yachtParts } from '../src/render/yachtParts.ts';
import { derive } from '../src/sim/boats.ts';
import { SKI, YACHT, type ChinedShape } from '../src/sim/motorHulls.ts';

describe('motor yacht and jetski as drawn', () => {
  quality.high = false;
  const parts = { yacht80: yachtParts(derive('yacht80').shape as ChinedShape), jetski: skiParts(derive('jetski').shape as ChinedShape) };
  for (const [id, most] of [['yacht80', 52000], ['jetski', 13000]] as const) it(`${id} is made of sound triangles, few enough for a phone`, () => {
    let n = 0; for (const [name, g] of Object.entries(parts[id])) { const p = g.attributes.position.array as Float32Array, i = g.index!; n += i.count / 3; expect(p.every(Number.isFinite), name).toBe(true); if (g.attributes.normal) expect((g.attributes.normal.array as Float32Array).every(Number.isFinite), name).toBe(true); let top = 0; for (const q of i.array) top = Math.max(top, q); expect(top).toBeLessThan(p.length / 3); }
    expect(n).toBeLessThan(most);
  });
  it('seats, wheel and bar are where a person can reach them', () => {
    const h = YACHT.seats[0], reach = Math.hypot(YACHT.wheel.x - h.x, YACHT.wheel.y - h.y - 0.45); expect(reach).toBeGreaterThan(0.35); expect(reach).toBeLessThan(0.75);
    expect(Math.hypot(SKI.bar.x - SKI.bar.back - SKI.seats[0].x, SKI.bar.y - SKI.seats[0].y - 0.45)).toBeLessThan(0.75);
  });
});
