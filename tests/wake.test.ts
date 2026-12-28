import { describe, expect, it } from 'vitest';
import { Wake } from '../src/render/wake.ts';
import { trail } from '../src/render/watersports.ts';
import { SIZE, type RiderKind } from '../src/sim/watersports.ts';

describe('wakes off a beach', () => {
  it.each(Object.keys(SIZE) as RiderKind[])('a rider (%s) leaves one, though no boat of the garage', (kind) => {
    const wake = new Wake(16), b = trail(kind, 'r'), left = () => (wake as unknown as { p: { age: number; life: number }[] }).p.filter((q) => q.age < q.life).length, before = left(); b.stw = 9;
    for (let i = 0; i < 60; i++) { b.x += 0.15; wake.track(b, 1 / 60); }
    expect(left()).toBeGreaterThan(before);
  });
});
