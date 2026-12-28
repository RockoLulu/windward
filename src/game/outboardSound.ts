import type { BoatSim } from '../sim/boat.ts';
import type { Jet } from '../sim/jetski.ts';
import { clamp, smooth } from '../sim/math.ts';
import type { EngineSpec } from '../sim/planing.ts';
import type { Twin } from '../sim/yacht.ts';
import type { Sound } from './audio.ts';

/** How a kind of engine sounds. */
interface Tone {
  /** Orders of the wave: strength of each multiple of half a turn. */ wave: (i: number) => number;
  /** Cut-off of the exhaust: idling, with revs, with load, with air in the propeller; and where the hull rings. */ cut: [number, number, number, number]; body: number;
  /** Whine of gears, turbos or impeller, as a multiple of the turn, and how loud. */ whine: number; sing: number;
  /** Unevenness at idle and at speed. */ rough: [number, number];
  /** Water: loudness with revs, with speed, and where it hisses. */ churn: [number, number]; wet: [number, number, number];
  /** Loudness idling and with revs, and metres it carries. */ vol: [number, number]; far: number;
}
const TONES: Record<EngineSpec['drive'], Tone> = {
  // Four cylinders fire twice a turn, never quite alike: half and whole orders sit under the firing note.
  outboard: { wave: (i) => (i % 4 === 0 ? 1 : i % 2 === 0 ? 0.42 : 0.2 * (1 + ((i * 7) % 5) * 0.15)) / Math.pow(i, 0.72), cut: [190, 900, 700, 1500], body: 210, whine: 13.7, sing: 0.075, rough: [0.34, 0.1], churn: [0.5, 0.25], wet: [420, 900, 40], vol: [0.1, 0.17], far: 45 },
  // Twelve cylinders fire six times a turn: a low, even note, with the turbos far above it.
  shafts: { wave: (i) => (i % 12 === 0 ? 1.5 : i % 6 === 0 ? 1 : i % 3 === 0 ? 0.55 : 0.1) / Math.pow(i, 0.55), cut: [120, 260, 170, 200], body: 72, whine: 96, sing: 0.018, rough: [0.16, 0.05], churn: [0.34, 0.5], wet: [240, 260, 26], vol: [0.15, 0.2], far: 130 },
  // Nine cylinders fire four and a half times a turn, none like the next, and the blade tips rasp above it.
  air: { wave: (i) => (i % 9 === 0 ? 1.2 : i % 3 === 0 ? 0.5 : 0.3 * (1 + ((i * 5) % 4) * 0.2)) / Math.pow(i, 0.5), cut: [260, 1100, 500, 1300], body: 130, whine: 6, sing: 0.05, rough: [0.4, 0.16], churn: [0.1, 0.5], wet: [500, 900, 30], vol: [0.13, 0.2], far: 160 },
  // Two cylinders on a mast in the open, thin and even.
  soar: { wave: (i) => (i % 4 === 0 ? 1 : i % 2 === 0 ? 0.7 : 0.12) / Math.pow(i, 0.55), cut: [420, 1500, 700, 900], body: 310, whine: 3.4, sing: 0.04, rough: [0.3, 0.08], churn: [0.04, 0.3], wet: [700, 1100, 30], vol: [0.06, 0.13], far: 110 },
  // Twenty-four cylinders fire twelve times a turn: a tearing, even roar, and the supercharger screams above it.
  race: { wave: (i) => (i % 24 === 0 ? 1.3 : i % 12 === 0 ? 1.1 : i % 6 === 0 ? 0.7 : i % 3 === 0 ? 0.42 : 0.16) / Math.pow(i, 0.42), cut: [380, 1500, 1400, 0], body: 420, whine: 34, sing: 0.05, rough: [0.28, 0.12], churn: [0.05, 0.05], wet: [900, 1500, 12], vol: [0.12, 0.24], far: 260 },
  jet: { wave: (i) => (i % 4 === 0 ? 1 : i % 2 === 0 ? 0.5 : 0.14) / Math.pow(i, 0.6), cut: [260, 1500, 900, 1900], body: 340, whine: 6.02, sing: 0.05, rough: [0.3, 0.06], churn: [0.75, 0.14], wet: [1300, 2300, 30], vol: [0.08, 0.16], far: 50 },
};
/** One engine room: exhaust under water, whine above it, the water it throws and the slap of the hull. */
class Motor {
  readonly b: BoatSim; private readonly fire: OscillatorNode; private readonly beat: OscillatorNode; private readonly whine: OscillatorNode; private readonly tone: BiquadFilterNode; private readonly thrum: GainNode; private readonly rough: GainNode; private readonly gear: GainNode; private readonly churn: GainNode; private readonly wet: BiquadFilterNode; private readonly vol: GainNode; private readonly pan: StereoPannerNode; private readonly noise: AudioBuffer; private hit = 0; private readonly tn: Tone; /** The other engine of two. */ private readonly twin: OscillatorNode | null = null;
  constructor(c: BaseAudioContext, out: AudioNode, b: BoatSim, noise: AudioBuffer) {
    this.b = b; this.noise = noise; const osc = (w: PeriodicWave | OscillatorType) => { const o = c.createOscillator(); if (w instanceof PeriodicWave) o.setPeriodicWave(w); else o.type = w; o.start(); return o; };
    const tn = this.tn = TONES[b.spec.engine!.drive], n = 36, re = new Float32Array(n), im = new Float32Array(n); for (let i = 1; i < n; i++) im[i] = i < 24 || tn !== TONES.outboard ? tn.wave(i) : 0;
    this.fire = osc(c.createPeriodicWave(re, im)); this.beat = osc('sine'); this.whine = osc('triangle'); this.tone = c.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.Q.value = 1.1; const body = c.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = tn.body; body.Q.value = 0.8; body.gain.value = 7;
    const depth = this.rough = c.createGain(), sh = this.thrum = c.createGain(); depth.gain.value = 0.3; sh.gain.value = 0.7; this.beat.connect(depth).connect(sh.gain); this.fire.connect(this.tone).connect(body).connect(sh);
    if (b.spec.engine!.drive === 'shafts') { this.twin = osc(c.createPeriodicWave(re, im)); this.twin.connect(this.tone); }
    this.gear = c.createGain(); this.gear.gain.value = 0; this.whine.connect(this.gear); const src = c.createBufferSource(); src.buffer = noise; src.loop = true; src.start(); this.wet = c.createBiquadFilter(); this.wet.type = 'bandpass'; this.wet.Q.value = 0.45; this.churn = c.createGain(); this.churn.gain.value = 0; src.connect(this.wet).connect(this.churn);
    this.vol = c.createGain(); this.vol.gain.value = 0; this.pan = c.createStereoPanner(); for (const q of [sh, this.gear, this.churn]) q.connect(this.vol); this.vol.connect(this.pan).connect(out); this.stops = [this.fire, this.beat, this.whine, src, ...(this.twin ? [this.twin] : [])];
  }
  private readonly stops: AudioScheduledSourceNode[]; private was = -1; private at = 0; private closing = 0;
  /** Higher while she comes, lower once she is past: only the racing seaplane is fast enough to be heard to do it. */
  private shift(d: number, now: number) { if (this.tn !== TONES.race) return 1; const dt = now - this.at; if (dt > 0.008) { const v = this.was < 0 || dt > 0.5 ? 0 : (d - this.was) / dt; if (Math.abs(v) < 420) this.closing += (v - this.closing) * Math.min(1, dt * 14); this.was = d; this.at = now; } return clamp(343 / Math.max(120, 343 + this.closing), 0.55, 2.2); }
  update(c: BaseAudioContext, ear: { x: number; z: number; az: number }, out: AudioNode) {
    const b = this.b, E = b.engine!, tn = this.tn, now = c.currentTime, T = 0.045, dx = b.x + b.R[0] * E.px - ear.x, dz = b.z + b.R[6] * E.px - ear.z, d = Math.hypot(dx, dz), hz = (E.rpm / 120) * this.shift(d, now), r = E.revs, load = clamp(Math.abs(E.lever), 0, 1) * (1 - 0.7 * E.vent), air = E.vent, jet = b.spec.engine!.drive === 'jet', dry = jet && (E as Jet).dry;
    if (this.twin) this.twin.frequency.setTargetAtTime(Math.max(1, (E as Twin).port / 120) * 1.007, now, T);
    this.fire.frequency.setTargetAtTime(hz, now, T); this.beat.frequency.setTargetAtTime(dry && r > 0.9 ? 17 : hz / 2, now, T); this.whine.frequency.setTargetAtTime(hz * tn.whine, now, T); this.rough.gain.setTargetAtTime(dry && r > 0.9 ? 0.62 : tn.rough[0] - (tn.rough[0] - tn.rough[1]) * smooth(0.15, 0.6, r), now, T);
    // Out of the water a jetski screams against its limiter, which cuts the spark in and out, and the hiss is gone.
    // The exhaust leaves through the propeller hub: muffled by the sea, open and hard as soon as it sucks air.
    this.tone.frequency.setTargetAtTime((tn.cut[0] + tn.cut[1] * r + tn.cut[2] * load * r + tn.cut[3] * air * r) / (1 + d / 260), now, T); this.thrum.gain.setTargetAtTime(0.42 + 0.3 * load + 0.35 * air, now, T); this.gear.gain.setTargetAtTime(tn.sing * (0.27 + smooth(0.35, 1, r)), now, T);
    this.churn.gain.setTargetAtTime((0.05 + tn.churn[0] * r * load + tn.churn[1] * smooth(4, 16, Math.abs(b.stw))) * (1 - (jet ? 0.92 : 0.5) * air), now, T); this.wet.frequency.setTargetAtTime(tn.wet[0] + tn.wet[1] * r + tn.wet[2] * Math.abs(b.stw), now, T);
    this.vol.gain.setTargetAtTime((tn.vol[0] + tn.vol[1] * Math.sqrt(r)) * (jet ? smooth(0.02, 0.1, r) : 1) / (1 + (Math.max(0, d - 6) / tn.far) ** 1.5), now, 0.06); this.pan.pan.setTargetAtTime(clamp(Math.sin(Math.atan2(dx, -dz) - ear.az) * 0.8, -1, 1) * smooth(3, 20, d), now, 0.08);
    // A hard bottom on a hard sea.
    if (E.slam > 2.2 && now > this.hit && d < 160) { this.hit = now + 0.22; const k = clamp((E.slam - 1.8) / 5, 0.1, 1) / (1 + d / 30), s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; f.type = 'lowpass'; f.frequency.setValueAtTime(900, now); f.frequency.exponentialRampToValueAtTime(110, now + 0.25); g.gain.setValueAtTime(1.3 * k, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.34); s.connect(f).connect(g).connect(out); s.start(now, Math.random()); s.stop(now + 0.36); }
  }
  end(c: BaseAudioContext) { this.vol.gain.setTargetAtTime(0, c.currentTime, 0.1); for (const o of this.stops) o.stop(c.currentTime + 0.6); this.stops[0].onended = () => this.pan.disconnect(); }
}

/** The engines of all motor boats on the water. */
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
