import { clamp, smooth } from '../sim/math.ts';
import type { Horn, Traffic } from '../sim/traffic.ts';
import type { Watersports } from '../sim/watersports.ts';
import type { Sound } from './audio.ts';

interface Voice { id: string; until: number; low: OscillatorNode; mid: OscillatorNode; beat: OscillatorNode; tone: BiquadFilterNode; wash: BiquadFilterNode; rough: GainNode; foam: GainNode; vol: GainNode; pan: StereoPannerNode }
/** What an engine sounds like: firing note, how bright, how far it carries, share of water noise. */
const DIESEL = { hz: 27, cut: 230, far: 190, foam: 0.5, vol: 0.5 }, SMALL = { hz: 46, cut: 420, far: 60, foam: 0.25, vol: 0.3 }, V8 = { hz: 78, cut: 900, far: 75, foam: 0.5, vol: 0.32 }, JET = { hz: 128, cut: 1700, far: 70, foam: 0.6, vol: 0.26 };
type Engine = typeof DIESEL;

/** Engines within earshot, three at most, and the horns of ships. */
export class TrafficSound {
  private readonly sound: Sound; private voices: Voice[] | null = null; private on: AudioContext | null = null; private at = 0;
  private readonly best = Array.from({ length: 3 }, () => ({ id: '', e: DIESEL as Engine, k: 0, rev: 0, x: 0, z: 0 }));
  constructor(sound: Sound) { this.sound = sound; }
  private build(c: AudioContext, out: AudioNode): Voice[] {
    const n = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return [0, 1, 2].map((): Voice => {
      const low = c.createOscillator(), mid = c.createOscillator(), beat = c.createOscillator(), tone = c.createBiquadFilter(), wash = c.createBiquadFilter(), rough = c.createGain(), depth = c.createGain(), foam = c.createGain(), vol = c.createGain(), pan = c.createStereoPanner(), noise = c.createBufferSource();
      low.type = mid.type = 'sawtooth'; tone.type = 'lowpass'; tone.Q.value = 0.8; wash.type = 'bandpass'; wash.Q.value = 0.5; noise.buffer = n; noise.loop = true; rough.gain.value = 0.7; depth.gain.value = 0.3; foam.gain.value = 0; vol.gain.value = 0;
      low.connect(tone); mid.connect(tone); beat.connect(depth).connect(rough.gain); tone.connect(rough).connect(vol); noise.connect(wash).connect(foam).connect(vol); vol.connect(pan).connect(out); for (const o of [low, mid, beat]) o.start(); noise.start(0, Math.random()); return { id: '', until: 0, low, mid, beat, tone, wash, rough, foam, vol, pan };
    });
  }
  private offer(id: string, e: Engine, x: number, z: number, room: number, rev: number) {
    const ear = this.sound.ear, d = Math.max(0, Math.hypot(x - ear.x, z - ear.z) - room), k = (e.vol * (0.35 + 0.65 * rev)) / (1 + (d / e.far) ** 1.7) * smooth(1800, 900, d); if (k < 0.004) return;
    const b = this.best; for (let i = 0; i < 3; i++) if (k > b[i].k) { for (let j = 2; j > i; j--) Object.assign(b[j], b[j - 1]); b[i].id = id; b[i].e = e; b[i].k = k; b[i].rev = rev; b[i].x = x; b[i].z = z; break; }
  }
  update(T: Traffic, S: Watersports) {
    const c = this.sound.context, out = this.sound.out; if (!c || !out) { T.horns.length = 0; return; } if (c !== this.on) { this.on = c; this.voices = null; this.at = 0; } for (const h of T.horns.splice(0)) this.horn(c, out, h); const now = c.currentTime; if (now < this.at) return; this.at = now + 0.08;
    for (const b of this.best) { b.k = 0; b.id = ''; }
    for (const s of T.ships) if (s.here && s.under < 0.5 && !s.anchor) this.offer(s.id, s.spec.loa > 30 ? DIESEL : SMALL, s.x, s.z, s.spec.loa * 0.3, clamp(Math.abs(s.v) / 9, 0.1, 1));
    for (const p of S.parties) if (p.out && p.w.kind !== 'surf') for (const r of p.riders) if (r.kind !== 'skier') this.offer(`${p.w.x}${r.phase}`, r.kind === 'ski' ? V8 : JET, r.x, r.z, 0, clamp(r.v / 12, 0.2, 1.2));
    if (!this.voices) { if (!this.best[0].k) return; this.voices = this.build(c, out); }
    // A voice stays with its vessel; one that is no longer among the loudest fades before it changes hands.
    for (const v of this.voices) if (v.id && !this.best.some((b) => b.id === v.id)) { v.vol.gain.setTargetAtTime(0, now, 0.25); v.id = ''; v.until = now + 0.9; }
    for (const b of this.best) {
      if (!b.id) continue; let v = this.voices.find((q) => q.id === b.id); const T1 = 0.12; if (!v) { v = this.voices.find((q) => !q.id && now > q.until); if (!v) continue; v.id = b.id; for (const q of [v.low.frequency, v.mid.frequency, v.beat.frequency, v.tone.frequency]) q.cancelScheduledValues(now); }
      const e = b.e, ear = this.sound.ear, dx = b.x - ear.x, dz = b.z - ear.z, d = Math.hypot(dx, dz), hz = e.hz * (0.55 + 0.45 * b.rev) * (1 + ((b.id.length * 7 + b.id.charCodeAt(b.id.length - 1)) % 9) * 0.02);
      v.low.frequency.setTargetAtTime(hz, now, T1); v.mid.frequency.setTargetAtTime(hz * 2.013, now, T1); v.beat.frequency.setTargetAtTime(hz / 4.03, now, T1); v.tone.frequency.setTargetAtTime(e.cut * (0.5 + 0.5 * b.rev) / (1 + d / 500), now, T1); v.wash.frequency.setTargetAtTime(500 + 900 / (1 + d / 120), now, T1); v.foam.gain.setTargetAtTime(e.foam * b.rev, now, T1); v.pan.pan.setTargetAtTime(clamp(Math.sin(Math.atan2(dx, -dz) - ear.az) * 0.8, -1, 1) * smooth(5, 40, d), now, T1); v.vol.gain.setTargetAtTime(b.k, now, 0.2);
    }
  }
  /** One long blast, or five short ones when it is getting tight. Sound takes its time over the water. */
  private horn(c: AudioContext, out: AudioNode, h: Horn) {
    const ear = this.sound.ear, dx = h.x - ear.x, dz = h.z - ear.z, d = Math.hypot(dx, dz), vol = 0.2 / (1 + (d / 260) ** 1.4), t0 = c.currentTime + d / 343, len = h.blasts > 1 ? 0.75 : 3.6, gap = 0.45, end = h.blasts * (len + gap);
    const lp = c.createBiquadFilter(), g = c.createGain(), pan = c.createStereoPanner(); lp.type = 'lowpass'; lp.frequency.value = 1500 / (1 + d / 500); lp.Q.value = 0.6; g.gain.value = 0; pan.pan.value = clamp(Math.sin(Math.atan2(dx, -dz) - ear.az) * 0.8, -1, 1); lp.connect(g).connect(pan).connect(out);
    for (let i = 0; i < h.blasts; i++) { const t = t0 + i * (len + gap); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.09); g.gain.setValueAtTime(vol, t + len); g.gain.linearRampToValueAtTime(0, t + len + 0.22); }
    h.notes.forEach((f, i) => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = i * 4; o.connect(lp); o.start(t0); o.stop(t0 + end); if (!i) o.onended = () => pan.disconnect(); });
  }
  dispose() { for (const v of this.voices ?? []) { v.vol.gain.setTargetAtTime(0, this.sound.context!.currentTime, 0.1); for (const o of [v.low, v.mid, v.beat]) o.stop(this.sound.context!.currentTime + 0.6); v.low.onended = () => v.pan.disconnect(); } this.voices = null; }
}
