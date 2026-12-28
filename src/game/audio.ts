import type { BoatSim } from '../sim/boat.ts';
import type { Env } from '../sim/weather.ts';
import { clamp, smooth } from '../sim/math.ts';
import { FLIES, WHEELS, type BoatId } from '../sim/boats.ts';
import type { Glider } from '../sim/glider.ts';
import type { Aircraft } from '../sim/wings.ts';
import { DesertSound } from './desertSound.ts';
import { SeaSound } from './seaSound.ts';
import { clockStuck, type ClockMark } from './audioClock.ts';

/** Ears: where the listener is and which way they look (bearing). */
export interface Ear { x: number; z: number; az: number }
export type Call = 'gull' | 'tern' | 'eider' | 'eagle' | 'pelican' | 'shearwater' | 'splash' | 'blow' | 'breach' | 'penguin' | 'walrus';
type Loop = { g: GainNode; f: BiquadFilterNode; s: AudioBufferSourceNode };

const VOL = 1.6;
const loopable = (d: Float32Array, n: number) => { const L = d.length; for (let i = 0; i < n; i++) { const k = i / n; d[i] = d[i] * k + d[L - n + i] * (1 - k); } };
/** White and brown noise mixed: the raw material for wind and spray. */
function noiseInto(d: Float32Array) { let p = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; p = p * 0.97 + w * 0.03; d[i] = w * 0.35 + p * 3.2; } }
/** Running water is thousands of bubbles, each a tiny bell that rises in pitch as it dies. */
function bubblesInto(d: Float32Array, rate: number) {
  const N = d.length;
  for (let k = 0; k < (N / rate) * 170; k++) {
    const f = 340 * Math.pow(9, Math.random()), n = Math.floor(rate * Math.min(0.09, 26 / f)), a = 0.16 * Math.pow(600 / f, 0.35) * (0.2 + Math.random() ** 3 * 1.6), at = Math.floor(Math.random() * N), up = 0.1 + Math.random() * 0.5;
    let ph = 0; for (let i = 0; i < n; i++) { const t = i / n; ph += (6.2832 * f * (1 + up * t)) / rate; d[(at + i) % N] += Math.sin(ph) * a * Math.exp(-5 * t) * Math.min(1, i / 24); }
  }
}
/** Flogging sailcloth: separate slaps with a hard edge and a papery rattle, never quite in time. */
function clothInto(d: Float32Array, rate: number) {
  const N = d.length;
  for (let t = 0; t < N / rate; t += 0.075 + Math.random() * 0.075) {
    const at = Math.floor(t * rate), n = Math.floor(rate * (0.07 + Math.random() * 0.05)), a = 0.35 + Math.random() ** 2 * 0.65; let lo = 0, mid = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1, q = i / n; lo += (w - lo) * 0.05; mid += (w - mid) * 0.32; d[(at + i) % N] += a * Math.min(1, i / 40) * (lo * 2.6 * Math.exp(-3.5 * q) + (mid - lo) * 0.75 * Math.exp(-11 * q) + (w - mid) * 0.16 * Math.exp(-26 * q)); }
  }
}

/** Safari's say over how a page's sound mixes with the rest of the phone. */
export const audioSession = () => (navigator as Navigator & { audioSession?: { type: string } }).audioSession ?? null;
/** Synthesised, with recordings of gulls and water laid over it once they have loaded. */
export class Sound {
  private ctx: BaseAudioContext | null = null;
  private master!: GainNode; private air!: GainNode; private under!: GainNode;
  private readonly ch: Record<string, Loop> = {};
  private noise!: AudioBuffer; private sea!: SeaSound;
  private slapAt = 0; private clickAt = 0; private shoreAt = 0; private shore = 0; private day = 1; private bow = 0; private full = 1; private pos = 0; private reed: { o: OscillatorNode; g: GainNode } | null = null; private dry = false; private shakeAt = 0;
  private sand: DesertSound | null = null;
  readonly ear: Ear = { x: 0, z: 0, az: 0 };
  enabled = true;

  private stale = false; private mark: ClockMark = { t: -1, at: 0 }; private builtAt = -1e9; private checkedAt = -1e9;
  /** Browsers only allow audio after a tap or key press. A context that cannot be woken is replaced, which is only allowed inside such a gesture. */
  unlock() {
    const c = this.ctx as AudioContext | null;
    if (c && !this.broken(c)) { if (c.state !== 'running') void c.resume().catch(() => {}); if (c.state !== 'running' || performance.now() - this.checkedAt > 2000) this.verify(c, true); return; }
    if (c && performance.now() - this.builtAt < 1500) void c.resume().catch(() => {}); else this.replace();
  }
  /** Builds a fresh context and everything on it; whatever hangs on the old one sees the change in `context` and follows. */
  private replace() {
    const old = this.ctx as AudioContext | null; if (old) void old.close().catch(() => {});
    const c = new AudioContext(); this.stale = false; this.builtAt = performance.now(); this.mark = { t: c.currentTime, at: this.builtAt }; this.build(c);
    // iOS stops the context when a call comes in or the microphone starts or stops.
    c.addEventListener('statechange', () => { if (c === this.ctx) this.wake(); });
    void c.resume().catch(() => {}); this.verify(c, true);
  }
  private broken(c: AudioContext) { return this.stale || c.state === 'closed' || (c.state === 'running' && this.frozen(c)); }
  private frozen(c: AudioContext) { const r = clockStuck(this.mark, c.currentTime, performance.now()); this.mark = r.mark; return r.stuck; }
  /** Shortly after a wake-up the clock must move. If not, the next tap replaces the context, and so does this one if its tap is still fresh (Safari lets a timer under a second inherit it). */
  private verify(c: AudioContext, retry: boolean) {
    const t = c.currentTime; this.checkedAt = performance.now();
    setTimeout(() => {
      if (c !== this.ctx || document.hidden) return;
      if (c.state === 'running' && c.currentTime > t) { this.stale = false; return; }
      this.stale = true; if (retry && performance.now() - this.builtAt > 1500) this.replace();
    }, 600);
  }
  wake() { const c = this.ctx as AudioContext | null; if (c && c.state !== 'running' && c.state !== 'closed' && !document.hidden) void c.resume().catch(() => {}); }
  /** The radio plays beside the sea, not through it. */
  get context() { return this.ctx as AudioContext | null; }
  /** Where other sources join the mix. */
  get out() { return this.ctx ? this.master : null; }
  /** Holds the sea and sails back while somebody speaks. */
  duck(on: boolean) { if (this.ctx) this.under.gain.setTargetAtTime(on ? 0.4 : 1, this.ctx.currentTime, on ? 0.06 : 0.3); }
  build(c: BaseAudioContext) {
    this.ctx = c; this.sand = null; this.reed = this.tune = null; const R = c.sampleRate;
    this.master = c.createGain(); this.master.gain.value = this.enabled ? VOL : 0;
    // A gale with flogging sails must not clip.
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -14; lim.ratio.value = 8; lim.attack.value = 0.004; lim.release.value = 0.18; this.under = c.createGain(); this.master.connect(this.under).connect(lim).connect(c.destination);
    // Calls carry over water with a faint, late echo.
    this.air = c.createGain(); const d = c.createDelay(1), fb = c.createGain(), lp = c.createBiquadFilter(); d.delayTime.value = 0.19; fb.gain.value = 0.28; lp.type = 'lowpass'; lp.frequency.value = 1900; this.air.connect(this.master); this.air.connect(d); d.connect(lp).connect(fb); fb.connect(d); fb.connect(this.master);
    const make = (sec: number, fill: (d: Float32Array, r: number) => void, seam = 0) => { const b = c.createBuffer(1, R * sec, R), q = b.getChannelData(0); fill(q, R); if (seam) loopable(q, seam); return b; };
    this.noise = make(4, noiseInto, 4000); const wet = make(5, bubblesInto), cloth = make(4, clothInto);
    this.sea = new SeaSound(c, this.master, this.air, this.noise);
    for (const [name, buf, type, freq, q] of [['wind', this.noise, 'bandpass', 420, 0.7], ['whistle', this.noise, 'bandpass', 1500, 9], ['water', this.noise, 'lowpass', 900, 0.4], ['bow', this.noise, 'bandpass', 2300, 0.5], ['rain', this.noise, 'highpass', 2600, 0.3], ['surf', this.noise, 'lowpass', 700, 0.3], ['hum', this.noise, 'bandpass', 300, 16],
      ['lap', wet, 'lowpass', 1600, 0.3], ['flog', cloth, 'lowpass', 2600, 0.3], ['leech', cloth, 'highpass', 900, 0.4]] as const) {
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      s.buffer = buf; s.loop = true; if (buf === this.noise) s.loopEnd = 4 - 4000 / R; s.playbackRate.value = 0.9 + Math.random() * 0.2;
      f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0; s.connect(f).connect(g).connect(this.master); s.start(0, Math.random() * 3); this.ch[name] = { g, f, s };
    }
  }
  /** The game's place among the sounds of the phone. By default an iPhone in silent mode mutes a web page; as `playback` it is heard, but stops the music of other apps. An open microphone needs the choice left to the browser. */
  private claim() { const a = audioSession(); if (!a) return; const t = this.loud && this.enabled && !this.mic ? 'playback' : 'auto'; if (a.type !== t) try { a.type = t; } catch { /* stays as it is */ } }
  private loud = false; private mic = false;
  setLoud(v: boolean) { this.loud = v; this.claim(); }
  setMic(on: boolean) { this.mic = on; this.claim(); }
  /** For feedback: what the browser says about the sound, and whether its clock moves. */
  get report() { const c = this.context; return c ? `${this.enabled ? 'on' : 'off'}, ${this.broken(c) ? 'stuck' : c.state}${audioSession() ? `, ${audioSession()!.type}` : ''}` : `${this.enabled ? 'on' : 'off'}, not started`; }
  setEnabled(v: boolean) { this.enabled = v; this.claim(); if (this.ctx) this.master.gain.setTargetAtTime(v ? VOL : 0, this.ctx.currentTime, 0.1); }
  private set(n: string, v: number, f?: number, rate?: number) { const c = this.ch[n], t = this.ctx!.currentTime; c.g.gain.setTargetAtTime(v, t, 0.12); if (f) c.f.frequency.setTargetAtTime(f, t, 0.15); if (rate) c.s.playbackRate.setTargetAtTime(rate, t, 0.2); }

  update(b: BoatSim, env: Env, t: number) {
    if (!this.ctx || !this.enabled) return; if (this.ctx.state === 'running') this.frozen(this.ctx as AudioContext);
    const a = b.aws, v = Math.abs(b.stw), loa = b.spec.hull.loa, L = Math.sqrt(loa / 5), air = FLIES(b.spec.id) ? (b.engine as Aircraft) : null, low = air ? 1 / (1 + (Math.max(0, air.agl - 2) / 28) ** 1.4) : 1, fly = air ? 1 - Math.min(1, air.wet * 3 + air.plane * +!air.airborne) : b.foiling, hs = env.waves.hs, main = b.sails[0] as BoatSim['sails'][number] | undefined, now = this.ctx.currentTime;
    this.set('wind', air ? 0.28 * smooth(3, 75, a) + clamp(a * a * 0.0004, 0, 0.06) + (b.spec.id === 'racer' ? 0.14 * smooth(70, 200, a) : 0) : clamp(a * a * 0.0011, 0, 0.3), 260 + Math.min(a, 30) * 34); const wires = b.spec.square ? 0.6 : 1; this.set('whistle', smooth(10 * wires, 24, a) * 0.05 / wires, (1100 + Math.min(a, 30) * 45) * wires);

    // Water along the hull: gurgle when slow, rush and hiss when fast, near silence on the foils.
    const hull = air ? 1 - fly : 1 - 0.85 * fly; this.of = b.spec.id; this.flight(air, a, now);
    this.sea.load(env.map.region); if (env.map.region === 'desert') (this.sand ??= new DesertSound(this.ctx, this.master, this.air, this.noise)).update(env, t, this.ear); else if (this.sand) { this.sand.silence(); this.sand = null; }
    this.set('water', clamp(0.012 * smooth(0.15, 0.7, hs) * low + v * 0.017, 0, 0.15) * (1 + 0.35 * Math.sin(t * 1.7)) * hull, 420 + v * 130 / L);
    this.set('bow', clamp(v * v * 0.0016, 0, 0.13) * (1 + clamp(-b.vy, 0, 1.4)) * hull, 1500 + Math.min(v, 14) * 130);
    if (this.sea.hull(v, L, hs, hull)) this.set('lap', 0); else this.set('lap', (0.1 + 0.3 * smooth(0.3, 3, v)) * (1 - 0.6 * smooth(5, 9, v)) * Math.min(1.3, 0.55 + hs) * hull, 1100 + v * 220, 1.15 / Math.sqrt(L));
    this.set('hum', (air ? 0 : fly) * smooth(5, 14, v) * 0.5, 150 + v * 17);
    this.set('rain', env.now.rain * 0.13);
    // The bow falls into a wave: it slaps, harder the faster it falls.
    const fall = b.vy + b.wz * loa * 0.4;
    if (fall > this.bow && this.bow < -0.3 && now > this.slapAt && fly < 0.5) { const k = clamp(-this.bow * 0.42, 0, 1) * Math.min(1.3, 0.6 + L * 0.3); this.burst(520 / L + 240, 0.2 + 0.1 * L, 1.1 * k); this.burst(2400, 0.4 + 0.3 * k, 0.4 * k, 'bandpass', 0.04); this.sea.slap(k, L); this.slapAt = now + 0.3; this.bow = 0; }
    this.bow = Math.min(fall, this.bow * 0.9);
    this.sea.swell(b, env, t, hs * low);
    // Surf on a nearby shore swells and draws back.
    if (now > this.shoreAt) { this.shoreAt = now + 0.7; let near = 1e9; for (let i = 0; i < 8; i++) for (const d of [40, 90, 170, 280]) if (d < near && env.map.heightAt(b.x + Math.sin(i * 0.785) * d, b.z - Math.cos(i * 0.785) * d) > 0) near = d; this.shore = clamp(1.15 - near / 300, 0, 1); this.day = env.sun().day; }
    if (this.sea.shore(this.shore * low, hs)) this.set('surf', 0);
    else this.set('surf', (this.shore * low) ** 1.5 * (0.18 + 0.25 * Math.min(1.5, hs)) * (0.45 + 0.55 * Math.max(0, Math.sin(t * 0.75) * 0.7 + Math.sin(t * 0.47) * 0.5)), 420 + 900 * this.shore);

    // Sails: a lazy leech rattles, a luffing sail thunders. Big cloth moves slower and sounds deeper.
    let luff = 0, area = 0; for (const s of b.sails) { const up = (s.kind === 'kite' ? b.kiteUp : 1) * (1 - b.furl); if (up > 0.2 && s.luff > luff) luff = s.luff; area += s.spec.area * up; }
    const big = Math.pow(Math.max(4, area) / 12, 0.25), press = clamp(a * a * 0.007, 0, 1);
    this.set('flog', smooth(0.3, 0.95, luff) * press * 1.2, 2200 + 120 * a, clamp(0.72 + a * 0.028, 0.7, 1.5) / big);
    this.set('leech', smooth(0.05, 0.35, luff) * (1 - 0.5 * luff) * press * 0.5, 0, 1.7 / big);
    // Filling with a clap after it has been flapping.
    if (luff > 0.6) this.full = 0; else if (luff < 0.22 && this.full < 1) { this.full = 1; if (a > 3.5) this.fill(clamp(a / 14, 0.2, 1), big); }
    // Ratchet blocks and winches click as the sheet comes in.
    const pos = main?.pos ?? this.pos, pull = this.pos - pos; this.pos = pos;
    if (pull > 1e-4 && now > this.clickAt) { this.clickAt = now + (loa > 9 ? 0.085 : 0.055); this.burst(loa > 9 ? 2100 : 3600, 0.022, loa > 9 ? 0.1 : 0.06, 'bandpass'); }
  }
  /** What an aircraft adds: the reed in the wing that sings before the stall, the shaking in it, and the floats touching. */
  private flight(E: Aircraft | null, a: number, now: number) {
    this.sing(E && WHEELS(this.of) && this.vario && E.airborne ? (E as Glider) : null, now); if (!E) { this.reed?.g.gain.setTargetAtTime(0, now, 0.03); return; } const c = this.ctx!;
    if (!this.reed) { const o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain(); o.type = 'sawtooth'; o.frequency.value = 520; f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 1.6; g.gain.value = 0; o.connect(f).connect(g).connect(this.master); o.start(); this.reed = { o, g }; }
    this.reed.g.gain.setTargetAtTime(E.horn && this.of !== 'racer' ? 0.13 : 0, now, 0.03); this.reed.o.frequency.setTargetAtTime(500 + 90 * E.stall + a, now, 0.1);
    // In 1934 nothing sang: the shaking has to do, and it begins sooner.
    if (this.of === 'racer' && E.horn && E.stall <= 0.25 && now > this.shakeAt) { this.shakeAt = now + 0.11; this.burst(120, 0.1, 0.22); }
    if (E.stall > 0.25 && E.airborne && now > this.shakeAt) { this.shakeAt = now + 0.08; this.burst(150, 0.09, 0.5 * E.stall); }
    if (this.dry && !E.airborne && E.airspeed > 12) { const k = clamp(0.35 + E.slam * 0.12, 0.3, 1.2); if (!WHEELS(this.of) || (E as Glider).afloat) this.splash(k); this.thump(k * 0.6); } this.dry = E.airborne;
  }
  /** Tone of the variometer, off by the player's wish. */ vario = true; private of: BoatId = 'laser';
  private tune: { o: OscillatorNode; g: GainNode } | null = null; private beat = 0; private heardAt = 0;
  /** The variometer: quick high beeps in rising air, the quicker and higher the better; a low steady hum once she sinks more than in still air. */
  private sing(E: Glider | null, now: number) {
    const dt = clamp(now - this.heardAt, 0, 0.1); this.heardAt = now; if (!E) { this.tune?.g.gain.setTargetAtTime(0, now, 0.03); return; }
    if (!this.tune) { const c = this.ctx!, o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; g.gain.value = 0; o.connect(g).connect(this.master); o.start(); this.tune = { o, g }; }
    const v = E.vario, up = v > 0.15, { o, g } = this.tune; this.beat = (this.beat + dt * (1.6 + 1.1 * clamp(v, 0, 5))) % 1; o.frequency.setTargetAtTime(up ? 520 + 130 * Math.min(v, 6) : 300 + 45 * Math.max(-4, v), now, 0.04);
    g.gain.setTargetAtTime(up ? (this.beat < 0.5 ? 0.05 : 0) : v < -1.6 ? 0.022 : 0, now, 0.012);
  }
  private fill(k: number, big: number) { this.burst(420 / big, 0.22 * big, 0.95 * k); this.burst(1700, 0.09, 0.4 * k, 'bandpass'); }

  /** Birds and whales, placed around the listener. */
  animal(kind: Call, x: number, z: number, size = 1) {
    const c = this.ctx; if (!c || !this.enabled) return;
    if ((kind === 'gull' || kind === 'tern') && this.sea.bird(kind, x, z, this.ear, this.day)) return;
    const dx = x - this.ear.x, dz = z - this.ear.z, d = Math.hypot(dx, dz), far = kind === 'blow' || kind === 'breach' ? 90 : 30, vol = 1 / (1 + (d / far) ** 1.6); if (vol < 0.012) return;
    const pan = c.createStereoPanner(), lp = c.createBiquadFilter(), to = c.createGain(), late = d / 343; pan.pan.value = clamp(Math.sin(Math.atan2(dx, -dz) - this.ear.az) * 0.85, -1, 1) * smooth(2, 15, d);
    lp.type = 'lowpass'; lp.frequency.value = clamp(11000 - d * 22, 1500, 11000); to.gain.value = vol * (far > 30 ? 5 : 3.2); to.connect(lp).connect(pan).connect(this.air);
    const r = (a: number, b: number) => a + Math.random() * (b - a), v = r(0.92, 1.08);
    if (kind === 'gull') {
      // Either a few mewing "kyow"s or the long laughing call: high wails, then a quickening cackle.
      if (Math.random() < 0.6) { let t = late; for (let i = 0, n = Math.floor(r(1, 5)); i < n; i++) { const q = r(0.32, 0.5); this.cry(to, t, q, [820 * v, 1190 * v, 1010 * v, 720 * v], 0.2, 2300, 34); t += q + r(0.08, 0.3); } }
      else { let t = late; for (let i = 0; i < 2; i++) { this.cry(to, t, 0.62, [760 * v, 1240 * v, 1200 * v, 860 * v], 0.2, 2500, 30); t += 0.72; } for (let i = 0, n = Math.floor(r(5, 10)); i < n; i++) { const k = 1 - i * 0.022; this.cry(to, t, 0.17, [900 * v * k, 1220 * v * k, 1080 * v * k, 780 * v * k], 0.19, 2300, 38); t += 0.215 + i * 0.006; } }
    } else if (kind === 'tern') { let t = late; for (let i = 0, n = Math.floor(r(1, 4)); i < n; i++) { this.cry(to, t, 0.13, [3300 * v, 3900 * v, 3800 * v, 3500 * v], 0.1, 4300, 90); this.cry(to, t + 0.12, 0.3, [3700 * v, 3500 * v, 2900 * v, 2400 * v], 0.12, 3600, 110); t += r(0.55, 0.9); } }
    else if (kind === 'eider') { this.cry(to, late, 0.2, [330 * v, 360 * v, 380 * v, 400 * v], 0.13, 700, 0, 'triangle'); this.cry(to, late + 0.2, 0.75, [420 * v, 540 * v, 500 * v, 350 * v], 0.24, 800, 0, 'triangle'); }
    else if (kind === 'eagle') { let t = late; for (let i = 0, n = Math.floor(r(5, 10)); i < n; i++) { const k = 1 + 0.03 * i; this.cry(to, t, 0.15, [1250 * v * k, 1700 * v * k, 1620 * v * k, 1150 * v * k], 0.17, 2400, 25); t += 0.24 - i * 0.006; } }
    else if (kind === 'pelican') this.cry(to, late, 0.22, [150 * v, 190 * v, 170 * v, 130 * v], 0.2, 520, 45);
    else if (kind === 'shearwater') { let t = late; for (let i = 0; i < 3; i++) { this.cry(to, t, 0.55, [460 * v, 780 * v, 700 * v, 430 * v], 0.12, 1300, 28); t += 0.75; } }
    // A colony is many throats at once, braying in and out; a walrus grunts and bellows, and whistles through its nose.
    else if (kind === 'penguin') { for (let j = 0, m = Math.floor(r(2, 5)); j < m; j++) { let t = late + r(0, 1.4); const p = r(0.85, 1.2); for (let i = 0, n = Math.floor(r(3, 8)); i < n; i++) { this.cry(to, t, 0.16, [390 * p, 560 * p, 600 * p, 430 * p], 0.06, 1500, 55); this.cry(to, t + 0.18, 0.12, [620 * p, 700 * p, 660 * p, 560 * p], 0.035, 2100, 70); t += 0.36; } } }
    else if (kind === 'walrus') { let t = late; for (let i = 0, n = Math.floor(r(1, 4)); i < n; i++) { const q = r(0.35, 1.1); this.cry(to, t, q, [62 * v, 96 * v, 84 * v, 55 * v], 0.42, 330, 24); this.puff(to, t, q, 260, 0.35); t += q + r(0.15, 0.6); } }
    else if (kind === 'blow') { this.puff(to, late, 0.9 + 0.5 * size, 900, 0.9); this.puff(to, late + 1.3 + 0.5 * size, 0.7, 420, 0.28); }
    else { const big = kind === 'breach' ? 1 : clamp(size, 0.15, 1) * 0.5; this.puff(to, late, 0.5 + 1.8 * big, 1700, 0.9 * big + 0.1); if (big > 0.6) this.puff(to, late, 0.7, 170, 1.4 * big); }
    setTimeout(() => to.disconnect(), 9000);
  }
  /** One voiced syllable: a pitch curve through four points, throaty roughness, a beak's resonance. */
  private cry(to: AudioNode, at: number, dur: number, f: number[], vol: number, form: number, rough: number, type: OscillatorType = 'sawtooth') {
    const c = this.ctx!, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain(), b = c.createBiquadFilter(), hp = c.createBiquadFilter();
    o.type = type; o.frequency.setValueAtTime(f[0], t); [0.22, 0.55, 1].forEach((k, i) => o.frequency.linearRampToValueAtTime(f[i + 1], t + dur * k));
    b.type = 'bandpass'; b.Q.value = 1.1; b.frequency.value = form; hp.type = 'highpass'; hp.frequency.value = f[0] * 0.7;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.04, dur * 0.2)); g.gain.setValueAtTime(vol, t + dur * 0.55); g.gain.exponentialRampToValueAtTime(0.0006, t + dur);
    if (rough) { const m = c.createOscillator(), mg = c.createGain(); m.frequency.value = rough; mg.gain.value = f[1] * 0.035; m.connect(mg).connect(o.frequency); m.start(t); m.stop(t + dur + 0.02); }
    o.connect(b).connect(hp).connect(g); const dry = c.createGain(); dry.gain.value = 0.35; o.connect(dry).connect(g); g.connect(to); o.start(t); o.stop(t + dur + 0.02);
  }
  private puff(to: AudioNode, at: number, dur: number, freq: number, vol: number) {
    const c = this.ctx!, t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; s.loop = true; f.type = 'bandpass'; f.Q.value = 0.6;
    f.frequency.setValueAtTime(freq * 1.4, t); f.frequency.exponentialRampToValueAtTime(freq * 0.6, t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0006, t + dur); s.connect(f).connect(g).connect(to); s.start(t, Math.random() * 2); s.stop(t + dur + 0.05);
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
  /** Shallow water: two soft pips, like an echo sounder's alarm. */
  shoal() { this.tone(1480, 0.09, 0.05); this.tone(1480, 0.09, 0.05, 'sine', 0.17); }
  thump(k = 1) { this.burst(200, 0.3, 0.8 * k); }
  /** The hull against ice: a groan low down, the crunch, and splinters after it. `big`: the wall or a berg, which does not give. */
  ice(k: number, big: number) {
    this.burst(90 + 40 * Math.random(), 0.5 + 0.4 * k, 0.9 * k); this.burst(420, 0.22 + 0.2 * k, 0.6 * k + 0.05, 'bandpass'); this.burst(1500, 0.35, 0.3 * k + 0.05, 'bandpass', 0.03); if (big) this.burst(60, 0.9, 0.6 * k);
    for (let i = 0, n = 2 + k * 7; i < n; i++) this.burst(2400 + Math.random() * 3200, 0.03 + Math.random() * 0.04, 0.05 + 0.2 * k * Math.random(), 'bandpass', 0.05 + Math.random() * 0.5);
  }
  /** A tower of the glacier comes down, `d` metres off: a crack, then thunder that rolls away. */
  calving(d: number, k: number) {
    const late = Math.min(6, d / 343), v = 1.6 / (1 + (d / 900) ** 1.3) * (0.6 + 0.6 * k); this.burst(1500, 0.12, v * 0.7, 'bandpass', late); this.burst(500, 0.3, v * 0.6, 'lowpass', late + 0.05);
    for (let i = 0; i < 9; i++) this.burst(70 + 130 * Math.random(), 0.7 + 1.4 * Math.random(), v * (0.75 - 0.06 * i), 'lowpass', late + 0.3 + i * 0.38 + Math.random() * 0.3); this.burst(900, 3.2, v * 0.28, 'bandpass', late + 1.8);
  }
  /** Ice at rest is never quite still: it knocks, creaks and fizzes as old air comes out of it. `near` 0..1. */
  floes(near: number) { const r = Math.random(); if (r < 0.5) for (let i = 0; i < 5; i++) this.burst(5200 + 3000 * Math.random(), 0.012, 0.028 * near, 'bandpass', Math.random() * 0.5); else if (r < 0.8) this.burst(260 + 300 * Math.random(), 0.09, 0.16 * near, 'bandpass'); else { const f = 180 + 160 * Math.random(); for (let i = 0; i < 6; i++) this.burst(f * (1 + i * 0.05), 0.07, 0.07 * near, 'bandpass', i * 0.055); } }
  whoosh() { this.burst(900, 0.45, 0.4, 'bandpass'); this.burst(240, 0.16, 0.7, 'lowpass', 0.3); }
}
