import { describe, expect, it } from 'vitest';
import { Air, Bucket, CALLS, MAX_TALK, cleanAir, cleanCall, cleanChannel } from '../src/net/air.ts';

describe('radio', () => {
  it('gives a channel to the first who presses, until they let go', () => {
    const a = new Air();
    expect(a.key('ann', true, 72, 0)).toBe(true); expect(a.key('bo', true, 72, 1)).toBe(false); expect(a.key('cy', true, 6, 2)).toBe(true);
    expect(a.list).toEqual([['ann', 72], ['cy', 6]]);
    expect(a.key('bo', false, 72, 3)).toBe(false); expect(a.key('ann', false, 72, 4)).toBe(true); expect(a.key('bo', true, 72, 5)).toBe(true);
  });
  it('one station holds one channel, and only real ones', () => {
    const a = new Air(); expect(a.key('ann', true, 72, 0)).toBe(true); expect(a.key('ann', true, 6, 1)).toBe(false); expect(a.key('bo', true, 16, 1)).toBe(false); expect(a.list).toEqual([['ann', 72]]);
  });
  it('cuts off a jammed key', () => { const a = new Air(); a.key('ann', true, 72, 0); expect(a.expire(MAX_TALK)).toBe(false); expect(a.expire(MAX_TALK + 1)).toBe(true); expect(a.list).toEqual([]); });
  it('drops junk from the network', () => {
    const known = (id: string) => id === 'ann' || id === 'bo';
    for (const v of [null, 5, 'x', {}, [null], [['ann']], [['ann', '72']], [['eve', 72]], [[1, 72]]]) expect(cleanAir(v, known)).toEqual([]);
    expect(cleanAir([['ann', 72], ['bo', 72], ['bo', 6], ['ann', 8]], known)).toEqual([['ann', 72], ['bo', 6]]);
    for (const v of [-1, CALLS.length, 0.5, '0', null, NaN]) expect(cleanCall(v)).toBe(-1); expect(cleanCall(0)).toBe(0);
    for (const v of [16, '72', null, undefined]) expect(cleanChannel(v)).toBe(0);
  });
  it('limits the rate per sender', () => {
    const b = new Bucket(0.5, 2); expect([b.take('a', 0), b.take('a', 0), b.take('a', 0), b.take('b', 0)]).toEqual([true, true, false, true]); expect(b.take('a', 1000)).toBe(false); expect(b.take('a', 3100)).toBe(true);
  });
});
