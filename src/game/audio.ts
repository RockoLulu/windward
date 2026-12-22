import type { BoatSim } from '../sim/boat.ts';
import type { Env } from '../sim/weather.ts';
import { clamp, smooth } from '../sim/math.ts';

/** Everything is synthesised from filtered noise, so there is nothing to download. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private readonly ch: Record<string, { g: GainNode; f: BiquadFilterNode }> = {};
  private noise!: AudioBuffer;
  enabled = true;

  /** Browsers only allow audio after a tap or key press. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const c = this.ctx = new AudioContext();
    this.master = c.createGain(); this.master.gain.value = this.enabled ? 0.8 : 0; this.master.connect(c.destination);
    const n = c.sampleRate * 4, b = this.noise = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    let p = 0; for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; p = p * 0.97 + w * 0.03; d[i] = w * 0.35 + p * 3.2; }
    for (let i = 0; i < 4000; i++) { const k = i / 4000; d[i] = d[i] * k + d[n - 4000 + i] * (1 - k); }
    for (const [name, type, freq, q] of [['wind', 'bandpass', 420, 0.7], ['whistle', 'bandpass', 1500, 9], ['water', 'lowpass', 900, 0.4], ['bow', 'bandpass', 2300, 0.5], ['rain', 'highpass', 2600, 0.3], ['flog', 'bandpass', 260, 0.9]] as const) {
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      s.buffer = b; s.loop = true; s.loopEnd = 4 - 4000 / c.sampleRate; s.playbackRate.value = 0.9 + Math.random() * 0.2;
      f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0; s.connect(f).connect(g).connect(this.master); s.start(0, Math.random() * 3); this.ch[name] = { g, f };
    }
  }
  setEnabled(v: boolean) { this.enabled = v; if (this.ctx) this.master.gain.setTargetAtTime(v ? 0.8 : 0, this.ctx.currentTime, 0.1); }
  private set(n: string, v: number, f?: number) { const c = this.ch[n], t = this.ctx!.currentTime; c.g.gain.setTargetAtTime(v, t, 0.12); if (f) c.f.frequency.setTargetAtTime(f, t, 0.15); }

  update(b: BoatSim, env: Env, t: number) {
    if (!this.ctx) return;
    const a = b.aws, v = Math.abs(b.stw), L = Math.sqrt(b.spec.hull.loa / 5), luff = Math.max(...b.sails.map((s) => (s.kind === 'kite' && b.kiteUp < 0.2 ? 0 : s.luff)));
    this.set('wind', clamp(a * a * 0.0011, 0, 0.32), 260 + a * 34); this.set('whistle', smooth(10, 24, a) * 0.05, 1100 + a * 45);
    this.set('water', clamp(0.02 + v * 0.02, 0, 0.17) * (1 + 0.4 * Math.sin(t * 1.7)), 420 + v * 130 / L);
    this.set('bow', clamp(v * v * 0.0016, 0, 0.13) * (1 + clamp(-b.vy, 0, 1.4)), 1500 + v * 130); this.set('rain', env.now.rain * 0.13);
    this.set('flog', luff * clamp(a * 0.035, 0, 0.42) * (0.35 + 0.65 * Math.abs(Math.sin(t * (13 / L)) * Math.sin(t * 5.1))), 170 + 130 / L);
  }
  private tone(f: number, dur: number, vol: number, type: OscillatorType = 'sine', delay = 0) {
    if (!this.ctx) return; const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime + delay;
    o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.015); g.gain.setValueAtTime(vol, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }
  private burst(freq: number, dur: number, vol: number, type: BiquadFilterType = 'lowpass', delay = 0) {
    if (!this.ctx) return; const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime + delay;
    s.buffer = this.noise; f.type = type; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.3), t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random() * 2, dur + 0.1);
  }
  beep(high = false) { this.tone(high ? 1320 : 880, high ? 0.35 : 0.12, 0.16, 'square'); }
  horn() { for (const f of [233, 294, 311]) this.tone(f, 1.3, 0.11, 'sawtooth'); }
  good() { this.tone(660, 0.16, 0.12); this.tone(990, 0.3, 0.12, 'sine', 0.12); }
  bad() { this.tone(220, 0.35, 0.14, 'square'); }
  thunder(d: number) { this.burst(d < 1500 ? 420 : 160, 3.5, 0.9 * clamp(1400 / d, 0.2, 1), 'lowpass', d / 343); }
  splash(k = 1) { this.burst(1800, 0.7, 0.35 * k, 'bandpass'); }
  thump(k = 1) { this.burst(200, 0.3, 0.8 * k); }
  whoosh() { this.burst(900, 0.45, 0.4, 'bandpass'); this.burst(240, 0.16, 0.7, 'lowpass', 0.3); }
}
