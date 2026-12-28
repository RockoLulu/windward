import { member, trails, type Step } from '../sim/caravans.ts';
import { clamp, smooth } from '../sim/math.ts';
import { terrainHeight } from '../sim/world.ts';
import type { Env } from '../sim/weather.ts';
import type { Ear } from './audio.ts';

const r = (a: number, b: number) => a + Math.random() * (b - a), O: Step = { x: 0, z: 0, h: 0, walked: 0, moving: 0 };
/** Sand that runs over sand, bells and voices of a caravan on the shore. All of it made here. */
export class DesertSound {
  private readonly c: BaseAudioContext; private readonly air: AudioNode; private readonly hiss: GainNode; private readonly tone: BiquadFilterNode; private readonly pan: StereoPannerNode; private next = 0; private look = 0; private over = 0; private side = 0; private groan = 0;
  constructor(c: BaseAudioContext, out: AudioNode, air: AudioNode, noise: AudioBuffer) {
    this.c = c; this.air = air; const s = c.createBufferSource(); s.buffer = noise; s.loop = true; s.loopEnd = noise.duration - 0.1; s.playbackRate.value = 1.15; this.tone = c.createBiquadFilter(); this.tone.type = 'bandpass'; this.tone.Q.value = 0.6; this.tone.frequency.value = 5200; this.hiss = c.createGain(); this.hiss.gain.value = 0; this.pan = c.createStereoPanner(); s.connect(this.tone).connect(this.hiss).connect(this.pan).connect(out); s.start(0, r(0, 3));
  }
  silence() { this.hiss.gain.setTargetAtTime(0, this.c.currentTime, 0.4); }
  update(env: Env, t: number, ear: Ear) {
    const now = this.c.currentTime, w = env.now.wind, sand = env.now.sand ?? 0;
    // Grains skip over the dunes from about seven metres a second; in a storm they rattle on everything.
    if (now > this.look) { this.look = now + 0.8; let k = 0, x = 0; for (let i = 0; i < 8; i++) for (const d of [15, 60, 140]) { const a = i * 0.785; if (terrainHeight(ear.x + Math.sin(a) * d, ear.z - Math.cos(a) * d) > 1.5) { const q = 1 / (1 + d / 40); k += q; x += q * Math.sin(a - ear.az); } } this.over = clamp(k / 3, 0, 1); this.side = k ? (x / k) * 0.6 : 0; }
    const gust = 0.55 + 0.3 * Math.sin(t * 0.9) * Math.sin(t * 0.37 + 1) + 0.25 * Math.sin(t * 2.3 + 2) * Math.sin(t * 0.61); this.hiss.gain.setTargetAtTime(Math.max(0, gust) * (0.05 * smooth(6.5, 13, w) * this.over + 0.17 * sand), now, 0.18); this.tone.frequency.setTargetAtTime(4300 + 1900 * gust - 1500 * sand, now, 0.2); this.pan.pan.setTargetAtTime(this.side * (1 - sand), now, 0.5);
    if (now < this.next) return; this.next = now + 0.4;
    for (const q of trails()) for (let i = 0; i < q.camels; i++) {
      member(q, i, t, O); const dx = O.x - ear.x, dz = O.z - ear.z, d = Math.hypot(dx, dz); if (d > 420) { if (d > 900) break; continue; } const p = clamp(Math.sin(Math.atan2(dx, -dz) - ear.az) * 0.8, -1, 1), v = 1 / (1 + (d / 24) ** 1.7);
      if (i % 2 === 0 && Math.random() < 0.3 * O.moving) this.bell(v * r(0.5, 1), p, 560 + 73 * ((i * 5 + q.seed) % 7), now + d / 343 + r(0, 0.4)); if (now > this.groan && Math.random() < 0.02) { this.groan = now + 9; this.voice(v, p, now + d / 343); }
    }
  }
  /** A bell beaten from sheet copper: two dull notes, not in tune with each other. */
  private bell(vol: number, pan: number, f: number, at: number) {
    const c = this.c, g = c.createGain(), p = c.createStereoPanner(); p.pan.value = pan; g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.05 * vol + 0.0002, at + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.42); g.connect(p).connect(this.air);
    for (const [k, a] of [[1, 1], [1.49, 0.55], [2.63, 0.3]]) { const o = c.createOscillator(), h = c.createGain(); o.type = 'triangle'; o.frequency.value = f * k * r(0.995, 1.005); h.gain.value = a; o.connect(h).connect(g); o.start(at); o.stop(at + 0.45); }
  }
  /** A camel's opinion: a low, wet, wavering moan. */
  private voice(vol: number, pan: number, at: number) {
    const c = this.c, n = r(1.1, 2.1), o = c.createOscillator(), wob = c.createOscillator(), wg = c.createGain(), g = c.createGain(), p = c.createStereoPanner(), a = c.createBiquadFilter(), b = c.createBiquadFilter(); p.pan.value = pan; o.type = 'sawtooth'; const f = r(88, 118); o.frequency.setValueAtTime(f, at); o.frequency.linearRampToValueAtTime(f * 1.3, at + n * 0.35); o.frequency.linearRampToValueAtTime(f * 0.8, at + n);
    wob.type = 'triangle'; wob.frequency.value = r(19, 26); wg.gain.value = 13; wob.connect(wg).connect(o.frequency); a.type = 'bandpass'; a.Q.value = 4; a.frequency.setValueAtTime(420, at); a.frequency.linearRampToValueAtTime(760, at + n * 0.4); a.frequency.linearRampToValueAtTime(380, at + n); b.type = 'lowpass'; b.frequency.value = 1500;
    g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(0.32 * vol, at + 0.18); g.gain.setValueAtTime(0.32 * vol, at + n * 0.6); g.gain.linearRampToValueAtTime(0.0001, at + n); o.connect(a).connect(b).connect(g).connect(p).connect(this.air); o.start(at); wob.start(at); o.stop(at + n + 0.05); wob.stop(at + n + 0.05);
  }
}
