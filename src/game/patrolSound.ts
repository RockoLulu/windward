import type { Patrol } from '../sim/coastguard.ts';
import { clamp, smooth } from '../sim/math.ts';
import type { Sound } from './audio.ts';

interface Voice { o: OscillatorNode[]; tone: BiquadFilterNode; foam: GainNode; vol: GainNode; pan: StereoPannerNode; src: AudioBufferSourceNode }

/** Coastguard to the ear: two fast diesels, the two notes when they want somebody to stop, and a voice on the radio that nobody understands anyway. */
export class PatrolSound {
  private readonly sound: Sound; private voices: Voice[] = []; private c: AudioContext | null = null; private noise: AudioBuffer | null = null; private at = 0; private next = 0;
  constructor(sound: Sound) { this.sound = sound; }
  private ready() { const c = this.sound.context; if (!c || !this.sound.out) return null; if (c !== this.c) { this.c = c; this.voices = []; this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; } return c; }
  private voice(c: AudioContext): Voice {
    const o = [0, 1].map(() => c.createOscillator()), tone = c.createBiquadFilter(), wash = c.createBiquadFilter(), foam = c.createGain(), vol = c.createGain(), pan = c.createStereoPanner(), src = c.createBufferSource(); tone.type = 'lowpass'; wash.type = 'bandpass'; wash.frequency.value = 900; wash.Q.value = 0.5; foam.gain.value = vol.gain.value = 0; src.buffer = this.noise; src.loop = true;
    for (const q of o) { q.type = 'sawtooth'; q.connect(tone); q.start(); } tone.connect(vol); src.connect(wash).connect(foam).connect(vol); vol.connect(pan).connect(this.sound.out!); src.start(); return { o, tone, foam, vol, pan, src };
  }
  update(l: Patrol[], me: string) {
    if (!l.length && !this.voices.length) return; const c = this.ready(); if (!c || c.currentTime < this.at) return; const now = this.at = c.currentTime + 0.08, ear = this.sound.ear;
    // The three nearest are heard, each with her own voice, so that none changes over when they pass each other.
    const far = (p: Patrol) => Math.hypot(p.x - ear.x, p.z - ear.z), near = [...l].sort((a, b) => far(a) - far(b)).slice(0, 3); near.forEach((p) => {
      const i = p.id, dx = p.x - ear.x, dz = p.z - ear.z, d = Math.hypot(dx, dz), rev = clamp(Math.abs(p.sog) / 14, 0.12, 1), k = (0.36 * (0.3 + 0.7 * rev)) / (1 + (Math.max(0, d - 6) / 110) ** 1.6) * smooth(1500, 800, d); let v = this.voices[i]; if (!v) { if (k < 0.004) return; v = this.voices[i] = this.voice(c); }
      const hz = 34 + 42 * rev; v.o[0].frequency.setTargetAtTime(hz, now, 0.15); v.o[1].frequency.setTargetAtTime(hz * 1.017, now, 0.15); v.tone.frequency.setTargetAtTime((260 + 520 * rev) / (1 + d / 450), now, 0.15); v.foam.gain.setTargetAtTime(0.6 * rev, now, 0.15); v.vol.gain.setTargetAtTime(k, now, 0.15); v.pan.pan.setTargetAtTime(clamp(Math.sin(Math.atan2(dx, -dz) - ear.az) * 0.85, -1, 1) * smooth(2, 15, d), now, 0.1);
      if (p.blue && p.target === me && d < 500 && now > this.next) { this.next = now + 11; this.horn(c, p, 2); }
    });
    /* A boat too far to be heard leaves a gap in the list. */ this.voices.forEach((v, i) => { if (!near.some((p) => p.id === i)) v.vol.gain.setTargetAtTime(0, now, 0.3); });
  }
  /** Two notes in turn, late by the way the sound has to come. */
  private horn(c: AudioContext, p: Patrol, n: number) {
    const ear = this.sound.ear, dx = p.x - ear.x, dz = p.z - ear.z, d = Math.hypot(dx, dz), vol = 0.13 / (1 + (d / 170) ** 1.4), t = c.currentTime + d / 343, g = c.createGain(), lp = c.createBiquadFilter(), pan = c.createStereoPanner(), o = c.createOscillator(); lp.type = 'lowpass'; lp.frequency.value = 2200 / (1 + d / 500); pan.pan.value = clamp(Math.sin(Math.atan2(dx, -dz) - ear.az) * 0.8, -1, 1);
    o.type = 'sawtooth'; for (let i = 0; i < n * 2; i++) o.frequency.setValueAtTime(i % 2 ? 580 : 435, t + i * 0.55); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.05); g.gain.setValueAtTime(vol, t + n * 1.1 - 0.05); g.gain.linearRampToValueAtTime(0, t + n * 1.1 + 0.08); o.connect(lp).connect(g).connect(pan).connect(this.sound.out!); o.start(t); o.stop(t + n * 1.1 + 0.1); o.onended = () => pan.disconnect();
  }
  /** A call on the radio: hiss, a torn voice in syllables, and the squelch. */
  call(words: number) {
    const c = this.ready(); if (!c) return; const t = c.currentTime + 0.05, len = clamp(words * 0.17, 0.8, 2.6), out = c.createGain(), hi = c.createBiquadFilter(), lo = c.createBiquadFilter(), talk = c.createGain(), o = c.createOscillator(), mouth = [c.createBiquadFilter(), c.createBiquadFilter()], s = c.createBufferSource(), hiss = c.createGain(); out.gain.value = 0.75; hi.type = 'highpass'; hi.frequency.value = 420; lo.type = 'lowpass'; lo.frequency.value = 2700; o.type = 'sawtooth'; talk.gain.value = 0; s.buffer = this.noise; s.loop = true;
    for (const [i, m] of mouth.entries()) { m.type = 'bandpass'; m.Q.value = 6; o.connect(m).connect(talk); for (let q = 0; q < len; q += 0.09) m.frequency.setTargetAtTime(i ? 1200 + Math.random() * 1100 : 420 + Math.random() * 480, t + q, 0.025); } for (let q = 0; q < len; ) { const l = 0.07 + Math.random() * 0.13; o.frequency.setTargetAtTime(105 + Math.random() * 45 - 18 * (q / len), t + q, 0.03); talk.gain.setTargetAtTime(0.9 + Math.random() * 0.5, t + q, 0.012); talk.gain.setTargetAtTime(0.04, t + q + l * 0.72, 0.014); q += l + (Math.random() < 0.18 ? 0.14 : 0); } talk.gain.setTargetAtTime(0, t + len, 0.02);
    hiss.gain.setValueAtTime(0.07, t); hiss.gain.setValueAtTime(0.4, t + len + 0.12); hiss.gain.setValueAtTime(0, t + len + 0.26); talk.connect(hi); s.connect(hiss).connect(hi); hi.connect(lo).connect(out).connect(this.sound.out!); o.start(t); s.start(t); o.stop(t + len + 0.3); s.stop(t + len + 0.3); s.onended = () => out.disconnect();
  }
  dispose() { const c = this.c; if (c) for (const v of this.voices) if (v) { v.vol.gain.setTargetAtTime(0, c.currentTime, 0.1); for (const o of [...v.o, v.src]) o.stop(c.currentTime + 0.6); v.src.onended = () => v.pan.disconnect(); } this.voices = []; }
}
