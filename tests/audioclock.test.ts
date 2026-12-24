import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clockStuck } from '../src/game/audioClock.ts';
import { Sound } from '../src/game/audio.ts';

describe('clockStuck', () => {
  it('moves the mark while the clock runs and flags a clock that stands still', () => {
    let r = clockStuck({ t: 1, at: 0 }, 1.2, 100); expect(r).toEqual({ mark: { t: 1.2, at: 100 }, stuck: false });
    r = clockStuck(r.mark, 1.2, 300); expect(r.stuck).toBe(false);
    r = clockStuck(r.mark, 1.2, 600); expect(r.stuck).toBe(true);
    expect(clockStuck(r.mark, 1.3, 700).stuck).toBe(false);
  });
});

/** Any node method answers with another node; only the few things the code reads are real. */
const node = (): any => new Proxy(function () {}, { get: (_t, k) => k === 'getChannelData' ? () => new Float32Array(2) : k === 'duration' ? 4 : node(), set: () => true, apply: () => node() });
let made: Fake[] = [];
class Fake {
  state = 'suspended'; currentTime = 0; sampleRate = 8000; destination = node(); closed = false; live = true;
  constructor() { made.push(this); }
  addEventListener() {}
  resume() { if (this.live) this.state = 'running'; return Promise.resolve(); }
  close() { this.closed = true; this.state = 'closed'; return Promise.resolve(); }
  createBuffer() { return { getChannelData: () => new Float32Array(2), duration: 4 }; }
  [k: string]: any;
}
for (const m of ['createGain', 'createDynamicsCompressor', 'createDelay', 'createBiquadFilter', 'createBufferSource', 'createOscillator', 'createStereoPanner']) Fake.prototype[m] = () => node();

describe('Sound unlock', () => {
  let now = 0;
  beforeEach(() => { made = []; now = 1000; vi.useFakeTimers(); vi.stubGlobal('AudioContext', Fake); vi.stubGlobal('document', { hidden: false }); vi.stubGlobal('performance', { now: () => now }); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const tick = (ms: number, step = 0.1) => { now += ms; for (const c of made) if (c.state === 'running') c.currentTime += step; vi.advanceTimersByTime(ms); };

  it('keeps a healthy context', () => {
    const s = new Sound(); s.unlock(); tick(700); s.unlock(); s.unlock();
    expect(made.length).toBe(1); expect(s.context).toBe(made[0]);
  });
  it('replaces a context that says running but whose clock is frozen', () => {
    const s = new Sound(); s.unlock(); tick(700); const first = made[0]; first.live = false;
    tick(2000, 0); s.unlock(); tick(700, 0);
    expect(made.length).toBe(2); expect(first.closed).toBe(true); expect(s.context).toBe(made[1]);
  });
  it('replaces a context that cannot be woken after the tap', () => {
    const s = new Sound(); s.unlock(); tick(700); const first = made[0]; first.state = 'interrupted'; first.live = false;
    tick(2000); s.unlock(); tick(700);
    expect(made.length).toBe(2); expect(first.closed).toBe(true); expect(s.context).toBe(made[1]);
  });
  it('does not rebuild on every tap while nothing works', () => {
    const s = new Sound(); s.unlock(); made[0].live = false; made[0].state = 'suspended'; tick(100); s.unlock(); s.unlock(); tick(100); s.unlock();
    expect(made.length).toBe(1);
  });
  it('is heard in silent mode only when asked for, and never while the microphone is open', () => {
    const a = { type: 'auto' }; vi.stubGlobal('navigator', { audioSession: a }); const s = new Sound(); s.setEnabled(true); expect(a.type).toBe('auto');
    s.setLoud(true); expect(a.type).toBe('playback'); s.setMic(true); expect(a.type).toBe('auto'); s.setMic(false); expect(a.type).toBe('playback');
    s.setEnabled(false); expect(a.type).toBe('auto');
  });
});
