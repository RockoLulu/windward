import type { BoatSim } from '../sim/boat.ts';
import { clamp, smooth } from '../sim/math.ts';
import type { Sound } from './audio.ts';

/** One four-stroke outboard: exhaust under water, whine of the gears above it, the jet of water and the slap of the hull. */
class Motor {
  readonly b: BoatSim; private readonly fire: OscillatorNode; private readonly beat: OscillatorNode; private readonly whine: OscillatorNode; private readonly tone: BiquadFilterNode; private readonly thrum: GainNode; private readonly rough: GainNode; private readonly gear: GainNode; private readonly churn: GainNode; private readonly wet: BiquadFilterNode; private readonly vol: GainNode; private readonly pan: StereoPannerNode; private readonly noise: AudioBuffer; private hit = 0;
  constructor(c: BaseAudioContext, out: AudioNode, b: BoatSim, noise: AudioBuffer) {
    this.b = b; this.noise = noise; const osc = (w: PeriodicWave | OscillatorType) => { const o = c.createOscillator(); if (w instanceof PeriodicWave) o.setPeriodicWave(w); else o.type = w; o.start(); return o; };
    // Four cylinders fire twice a turn, never quite alike: half and whole orders sit under the firing note.
    const n = 24, re = new Float32Array(n), im = new Float32Array(n); for (let i = 1; i < n; i++) im[i] = (i % 4 === 0 ? 1 : i % 2 === 0 ? 0.42 : 0.2 * (1 + ((i * 7) % 5) * 0.15)) / Math.pow(i, 0.72);
    this.fire = osc(c.createPeriodicWave(re, im)); this.beat = osc('sine'); this.whine = osc('triangle'); this.tone = c.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.Q.value = 1.1; const body = c.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = 210; body.Q.value = 0.8; body.gain.value = 7;
    const depth = this.rough = c.createGain(), sh = this.thrum = c.createGain(); depth.gain.value = 0.3; sh.gain.value = 0.7; this.beat.connect(depth).connect(sh.gain); this.fire.connect(this.tone).connect(body).connect(sh);
    this.gear = c.createGain(); this.gear.gain.value = 0; this.whine.connect(this.gear); const src = c.createBufferSource(); src.buffer = noise; src.loop = true; src.start(); this.wet = c.createBiquadFilter(); this.wet.type = 'bandpass'; this.wet.Q.value = 0.45; this.churn = c.createGain(); this.churn.gain.value = 0; src.connect(this.wet).connect(this.churn);
    this.vol = c.createGain(); this.vol.gain.value = 0; this.pan = c.createStereoPanner(); for (const q of [sh, this.gear, this.churn]) q.connect(this.vol); this.vol.connect(this.pan).connect(out); this.stops = [this.fire, this.beat, this.whine, src];
  }
  private readonly stops: AudioScheduledSourceNode[];
  update(c: BaseAudioContext, ear: { x: number; z: number; az: number }, out: AudioNode) {
    const b = this.b, E = b.engine!, now = c.currentTime, T = 0.045, dx = b.x + b.R[0] * E.px - ear.x, dz = b.z + b.R[6] * E.px - ear.z, d = Math.hypot(dx, dz), hz = E.rpm / 120, r = E.revs, load = clamp(Math.abs(E.lever), 0, 1) * (1 - 0.7 * E.vent), air = E.vent;
    this.fire.frequency.setTargetAtTime(hz, now, T); this.beat.frequency.setTargetAtTime(hz / 2, now, T); this.whine.frequency.setTargetAtTime(hz * 13.7, now, T); this.rough.gain.setTargetAtTime(0.34 - 0.24 * smooth(0.15, 0.6, r), now, T);
    // The exhaust leaves through the propeller hub: muffled by the sea, open and hard as soon as it sucks air.
    this.tone.frequency.setTargetAtTime((190 + 900 * r + 700 * load * r + 1500 * air * r) / (1 + d / 260), now, T); this.thrum.gain.setTargetAtTime(0.42 + 0.3 * load + 0.35 * air, now, T); this.gear.gain.setTargetAtTime(0.02 + 0.075 * smooth(0.35, 1, r), now, T);
    this.churn.gain.setTargetAtTime((0.05 + 0.5 * r * load + 0.25 * smooth(4, 16, Math.abs(b.stw))) * (1 - 0.5 * air), now, T); this.wet.frequency.setTargetAtTime(420 + 900 * r + 40 * Math.abs(b.stw), now, T);
    this.vol.gain.setTargetAtTime((0.1 + 0.17 * Math.sqrt(r)) / (1 + (Math.max(0, d - 6) / 45) ** 1.5), now, 0.06); this.pan.pan.setTargetAtTime(clamp(Math.sin(Math.atan2(dx, -dz) - ear.az) * 0.8, -1, 1) * smooth(3, 20, d), now, 0.08);
    // A hard bottom on a hard sea.
    if (E.slam > 2.2 && now > this.hit && d < 160) { this.hit = now + 0.22; const k = clamp((E.slam - 1.8) / 5, 0.1, 1) / (1 + d / 30), s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; f.type = 'lowpass'; f.frequency.setValueAtTime(900, now); f.frequency.exponentialRampToValueAtTime(110, now + 0.25); g.gain.setValueAtTime(1.3 * k, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.34); s.connect(f).connect(g).connect(out); s.start(now, Math.random()); s.stop(now + 0.36); }
  }
  end(c: BaseAudioContext) { this.vol.gain.setTargetAtTime(0, c.currentTime, 0.1); for (const o of this.stops) o.stop(c.currentTime + 0.6); this.stops[0].onended = () => this.pan.disconnect(); }
}

/** The outboards of all RIBs on the water. */
export class OutboardSound {
  private readonly sound: Sound; private motors: Motor[] = []; private noise: AudioBuffer | null = null; private on: BaseAudioContext | null = null;
  constructor(sound: Sound) { this.sound = sound; }
  /** `off`: made fast, engine stopped. */
  update(boats: BoatSim[], off: (b: BoatSim) => boolean) {
    const c = this.sound.context, out = this.sound.out; if (!c || !out) return;
    if (c !== this.on) { this.on = c; this.motors = []; this.noise = null; }
    for (const m of this.motors.slice()) if (!boats.includes(m.b) || off(m.b)) { m.end(c); this.motors.splice(this.motors.indexOf(m), 1); }
    for (const b of boats) {
      if (!b.engine || off(b)) continue; let m = this.motors.find((q) => q.b === b); if (!m) { if (!this.noise) { const n = this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = n.getChannelData(0); let p = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; p = p * 0.94 + w * 0.06; d[i] = w * 0.4 + p * 2; } } this.motors.push(m = new Motor(c, out, b, this.noise)); }
      m.update(c, this.sound.ear, out);
    }
  }
  dispose() { const c = this.sound.context; if (c) for (const m of this.motors) m.end(c); this.motors = []; }
}
