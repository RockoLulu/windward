import type { Sound } from './audio.ts';

interface Rig { c: AudioContext; mix: GainNode; hiss: GainNode; top: BiquadFilterNode; vol: GainNode; key: GainNode }
interface Station { gate: GainNode; src: MediaStreamAudioSourceNode; el: HTMLAudioElement; stream: MediaStream }

/** Time the speaker's last word needs through the network buffers after the word that the key went up. */
const TAIL = 0.24;
const LOUD = [0, 0.35, 0.75, 1.4];

/** The loudspeaker of a marine VHF: 300 to 3000 Hz, squeezed and slightly torn, hiss while a carrier is up, a burst when it drops. */
export class RadioSound {
  private readonly sound: Sound; private rig: Rig | null = null;
  private readonly stations = new Map<string, Station>(); private readonly waiting = new Map<string, MediaStream>();
  private from: string | null = null; private signal = 1; private level = 2;
  constructor(sound: Sound) { this.sound = sound; }

  private build(): Rig | null {
    const c = this.sound.context; if (this.rig && this.rig.c === c) return this.rig; if (!c) return null;
    // The context was replaced: the stations are heard again on the new one.
    if (this.rig) { this.rig = null; for (const [id, s] of [...this.stations]) { this.waiting.set(id, s.stream); this.forget(id, true); } }
    const mix = c.createGain(), hiss = c.createGain(), vol = c.createGain(), key = c.createGain(), comp = c.createDynamicsCompressor(), up = c.createGain(), tear = c.createWaveShaper(), out = c.createGain();
    const f = (type: BiquadFilterType, freq: number, q = 0.7) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = freq; b.Q.value = q; return b; };
    // Two steep edges and the honk of a small speaker.
    const lo = f('highpass', 330), lo2 = f('highpass', 300), top = f('lowpass', 3000), top2 = f('lowpass', 3000), honk = f('peaking', 1500, 0.9); honk.gain.value = 5;
    comp.threshold.value = -34; comp.knee.value = 12; comp.ratio.value = 7; comp.attack.value = 0.004; comp.release.value = 0.12; up.gain.value = 2.2;
    const curve = new Float32Array(1025); for (let i = 0; i < 1025; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(2.4 * x + 0.18) - Math.tanh(0.18); } tear.curve = curve; tear.oversample = '2x';
    mix.connect(lo).connect(lo2).connect(comp).connect(up).connect(tear).connect(honk).connect(top).connect(top2).connect(out);
    const n = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = c.createBufferSource(), band = f('bandpass', 1900, 0.5); s.buffer = n; s.loop = true; s.connect(band).connect(hiss).connect(out); s.start(); hiss.gain.value = 0;
    key.gain.value = 0; key.connect(out); out.gain.value = 0.5; out.connect(vol).connect(c.destination); vol.gain.value = LOUD[this.level];
    this.rig = { c, mix, hiss, top, vol, key };
    for (const [id, w] of this.waiting) this.hear(id, w); this.waiting.clear();
    return this.rig;
  }

  hear(id: string, stream: MediaStream) {
    this.forget(id); const r = this.build(); if (!r) { this.waiting.set(id, stream); return; }
    // Chrome feeds a remote stream to Web Audio only while a media element plays it too.
    const el = new Audio(); el.muted = true; el.srcObject = stream; void el.play().catch(() => {});
    const src = r.c.createMediaStreamSource(stream), gate = r.c.createGain(); gate.gain.value = id === this.from ? 1 : 0; src.connect(gate).connect(r.mix);
    this.stations.set(id, { gate, src, el, stream });
  }
  forget(id: string, keep = false) { if (!keep) this.waiting.delete(id); const s = this.stations.get(id); if (!s) return; s.src.disconnect(); s.gate.disconnect(); s.el.srcObject = null; this.stations.delete(id); }

  /** Lets one station through, or none. */
  open(id: string | null) {
    if (id === this.from) return; const old = this.from; this.from = id;
    const r = this.build(); if (!r) return; const t = r.c.currentTime, was = old === null ? null : this.stations.get(old), now = id === null ? null : this.stations.get(id), h = r.hiss.gain;
    if (was) { was.gate.gain.cancelScheduledValues(t); was.gate.gain.setTargetAtTime(0, t + TAIL, 0.008); }
    h.cancelScheduledValues(t);
    if (id !== null) {
      if (now) { now.gate.gain.cancelScheduledValues(t); now.gate.gain.setTargetAtTime(1, t, 0.004); }
      this.click(t, 0.25); h.setValueAtTime(0.3, t); h.setTargetAtTime(this.noise, t + 0.05, 0.02);
    } else this.drop(t + TAIL);
    this.hush();
  }
  /** Squelch tail: the carrier is gone, the receiver roars for a moment and then shuts. */
  private drop(t: number) { const h = this.rig!.hiss.gain; h.setValueAtTime(this.noise, t); h.linearRampToValueAtTime(0.42, t + 0.012); h.setValueAtTime(0.42, t + 0.13); h.linearRampToValueAtTime(0, t + 0.137); this.click(t + 0.137, 0.3); }
  private click(t: number, v: number) { const r = this.rig!, o = r.c.createOscillator(), g = r.c.createGain(); o.frequency.setValueAtTime(900, t); o.frequency.exponentialRampToValueAtTime(140, t + 0.012); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.016); o.connect(g).connect(r.vol); o.start(t); o.stop(t + 0.02); }
  private get noise() { return 0.045 + 0.1 * (1 - this.signal) ** 1.5; }
  /** 1 alongside, 0 at the edge of the chart: more hiss and less treble, but the words stay clear. */
  strength(q: number) {
    if (Math.abs(q - this.signal) < 0.01) return; this.signal = q; const r = this.rig; if (!r) return;
    r.top.frequency.setTargetAtTime(2300 + 700 * q, r.c.currentTime, 0.2); if (this.from !== null) r.hiss.gain.setTargetAtTime(this.noise, r.c.currentTime + 0.06, 0.2);
  }
  volume(v: number) { this.level = v; const r = this.rig; if (r) r.vol.gain.setTargetAtTime(LOUD[v] ?? LOUD[2], r.c.currentTime, 0.03); this.hush(); }
  private hush() { this.sound.duck(this.from !== null && this.level > 0); }

  /** A carrier that comes and goes: somebody sent a call. */
  blip() { const r = this.build(); if (!r || this.from !== null) return; const t = r.c.currentTime, h = r.hiss.gain; h.cancelScheduledValues(t); this.click(t, 0.25); h.setValueAtTime(0.12, t); this.drop(t + 0.16); }
  /** Three pips: the channel is taken. */
  busy() {
    const r = this.build(); if (!r) return; const t = r.c.currentTime, o = r.c.createOscillator(); o.type = 'square'; o.frequency.value = 620; o.connect(r.key); const g = r.key.gain; g.cancelScheduledValues(t); g.setValueAtTime(0, t);
    for (let i = 0; i < 3; i++) { g.setValueAtTime(0.16, t + i * 0.16); g.setValueAtTime(0, t + i * 0.16 + 0.09); } o.start(t); o.stop(t + 0.5);
  }
}
