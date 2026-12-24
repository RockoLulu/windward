import type { BoatSim } from '../sim/boat.ts';
import type { Env } from '../sim/weather.ts';
import { clamp, smooth } from '../sim/math.ts';
import type { Ear } from './audio.ts';

/** Recorded seabirds and water, loaded after sound is unlocked. Anything that fails to load leaves the synthesised sound as it was. */
const URL = `${import.meta.env.BASE_URL}sound/`;
/** Every loop file starts with this much of its own tail, so the seam is inside the file whatever the decoder trims. */
const PAD = 0.25;
const LOOPS = { 'hull-a': 10, 'hull-b': 12, 'shore-a': 10, 'shore-b': 13 } as const;
/** Start and length in seconds of each call in the sprite files. */
type Clip = readonly [number, number];
const HERRING: Record<'wail' | 'kyow' | 'laugh', Clip[]> = { wail: [[0.3, 1], [1.65, 1.04], [3.04, 0.96], [4.35, 0.96]], kyow: [[5.66, 0.64], [6.65, 0.3], [7.3, 0.31], [7.96, 0.34]], laugh: [[8.65, 3.12]] };
const LAUGHING: Record<'laugh' | 'ha' | 'far', Clip[]> = { laugh: [[0.3, 2.75]], ha: [[3.4, 0.46], [4.21, 0.36]], far: [[4.92, 0.4], [5.67, 0.38]] };
/** Where waves hit in shore-a: grains for the bow slapping into a wave. */
const HITS = [1.0, 3.05, 3.45, 7.75];
const GULL = 2.2, HULL = 2.2, SHORE = 2;
const pick = <T>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
const r = (a: number, b: number) => a + Math.random() * (b - a);
type Layer = { s: AudioBufferSourceNode; g: GainNode; f: BiquadFilterNode };

export class SeaSound {
  private readonly c: BaseAudioContext; private readonly out: AudioNode; private readonly air: AudioNode; private readonly noise: AudioBuffer;
  private readonly buf = new Map<string, AudioBuffer>(); private readonly lay: Record<string, Layer> = {}; private readonly swl: Layer[] = [];
  private region = ''; private sprite = ''; private crestAt = 0; private lastH = 0; private rising = false; private calls = 0;
  private readonly ph = [r(0, 6.28), r(0, 6.28), r(0, 6.28)];

  constructor(c: BaseAudioContext, out: AudioNode, air: AudioNode, noise: AudioBuffer) {
    this.c = c; this.out = out; this.air = air; this.noise = noise;
    // Open sea: three bands of noise that swell and ebb on their own slow, uneven clocks.
    for (const [type, freq, q] of [['lowpass', 150, 0.7], ['bandpass', 480, 0.6], ['bandpass', 2300, 0.5]] as const) {
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = noise; s.loop = true; s.loopEnd = noise.duration - 0.1; s.playbackRate.value = r(0.85, 1.1);
      f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0; s.connect(f).connect(g).connect(out); s.start(0, r(0, 3)); this.swl.push({ s, g, f });
    }
  }
  /** Reads the sprite for the region and the water loops, one after the other so no frame has to wait. */
  load(region: string) {
    if (region === this.region) return; this.region = region;
    const want = region === 'caribbean' ? 'laughing' : 'herring';
    if (this.sprite && this.sprite !== want) this.buf.delete(this.sprite); this.sprite = want;
    void (async () => { for (const n of [want, ...Object.keys(LOOPS)]) { if (this.buf.has(n)) continue; await this.fetch(n); await new Promise((ok) => setTimeout(ok, 120)); } })();
  }
  private async fetch(n: string) {
    try {
      const res = await fetch(`${URL}${n}.m4a`); if (!res.ok) return;
      const b = await this.c.decodeAudioData(await res.arrayBuffer()); if (n in LOOPS || n === this.sprite) { this.buf.set(n, b); if (n in LOOPS) this.loop(n, b); }
    } catch { /* the synthesised sound carries on */ }
  }
  private loop(n: string, b: AudioBuffer) {
    const c = this.c, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), L = LOOPS[n as keyof typeof LOOPS];
    s.buffer = b; s.loop = true; s.loopStart = PAD; s.loopEnd = PAD + L; f.type = 'lowpass'; f.frequency.value = 4000; g.gain.value = 0; s.connect(f).connect(g).connect(this.out); s.start(0, PAD + r(0, L)); this.lay[n] = { s, g, f };
  }
  get hullReady() { return !!(this.lay['hull-a'] && this.lay['hull-b']); }
  get shoreReady() { return !!(this.lay['shore-a'] && this.lay['shore-b']); }
  private to(l: Layer, v: number, f: number, rate: number) { const t = this.c.currentTime; l.g.gain.setTargetAtTime(v, t, 0.2); l.f.frequency.setTargetAtTime(f, t, 0.25); l.s.playbackRate.setTargetAtTime(rate, t, 0.4); }

  /** Ripple along the hull, from the pontoon recording: gurgle at rest, chatter as she gains speed. */
  hull(v: number, L: number, hs: number, hull: number) {
    if (!this.hullReady) return false;
    const k = (smooth(0.2, 2.5, v) * (1 - 0.55 * smooth(5, 10, v)) + 0.3 * smooth(0.1, 0.7, hs)) * Math.min(1.3, 0.55 + hs) * hull * HULL, rate = clamp(0.9 + 0.07 * v / L, 0.85, 1.5), f = 2200 + v * 450;
    this.to(this.lay['hull-a'], k, f, rate); this.to(this.lay['hull-b'], k * 0.8, f * 0.9, rate * 1.06); return true;
  }
  /** Waves on a shore close by; `near` is 0 far away to 1 right at it. */
  shore(near: number, hs: number) {
    if (!this.shoreReady) return false;
    const k = near ** 1.5 * SHORE, f = 700 + 9000 * near;
    this.to(this.lay['shore-a'], k * smooth(0.1, 1, hs) * 0.9, f, 1); this.to(this.lay['shore-b'], k * (0.35 + 0.3 * Math.min(1.5, hs)), f * 0.8, 0.97); return true;
  }
  /** The bow lands in a wave: a grain of the recorded wave impact, deeper for a big boat. */
  slap(k: number, L: number) {
    const b = this.buf.get('shore-a'); if (!b) return;
    const c = this.c, s = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter(), t = c.currentTime; s.buffer = b; s.playbackRate.value = clamp(1.15 / Math.sqrt(L), 0.55, 1.3) * r(0.92, 1.08); f.type = 'lowpass'; f.frequency.value = 900 + 2500 * k;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1.6 * k, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.5); s.connect(f).connect(g).connect(this.out); s.start(t, PAD + pick(HITS) - 0.08, 0.55);
  }
  /** Open sea: slow swells, and in fresh wind the hiss of crests breaking as they pass the boat. */
  swell(b: BoatSim, env: Env, t: number, hs: number) {
    const now = this.c.currentTime, w = env.now.wind, p = this.ph, q = (i: number, a: number, k: number) => Math.sin(t * a + p[i]) * k;
    const surge = (a: number, b2: number, c2: number) => Math.max(0, q(0, a, 0.55) + q(1, b2, 0.3) + q(2, c2, 0.2) + 0.25) ** 2;
    const sea = smooth(0.25, 1.4, hs), fresh = smooth(6, 14, w);
    const set = (l: Layer, v: number, f: number) => { l.g.gain.setTargetAtTime(v, now, 0.5); l.f.frequency.setTargetAtTime(f, now, 0.5); };
    set(this.swl[0], sea * (0.03 + 0.2 * surge(0.5, 0.31, 0.77)), 120 + 60 * sea); set(this.swl[1], sea * 0.16 * surge(0.74, 0.43, 1.1), 380 + 220 * sea); set(this.swl[2], fresh ** 1.5 * sea * 0.1 * surge(0.9, 0.57, 1.3), 1800 + 700 * fresh);
    // A crest passes under the boat: the height at her position peaks.
    const h = env.waves.height(b.x, b.z, 1, 1), up = h > this.lastH; this.lastH = h;
    if (this.rising && !up && h > 0.3 * hs && now > this.crestAt) { const x = fresh * smooth(0.3, 1.2, hs); if (Math.random() < 0.8 * x) { this.crestAt = now + 0.8; this.crest((0.1 + 0.2 * Math.random()) * x, 1 + Math.random() * 1.4, Math.random() * 1.6 - 0.8); } }
    this.rising = up;
  }
  private crest(vol: number, dur: number, pan: number) {
    const c = this.c, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner(), t = c.currentTime;
    s.buffer = this.noise; s.loop = true; f.type = 'bandpass'; f.Q.value = 0.4; f.frequency.setValueAtTime(700, t); f.frequency.linearRampToValueAtTime(1900, t + dur * 0.35); f.frequency.linearRampToValueAtTime(900, t + dur); p.pan.value = pan;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.35); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); s.connect(f).connect(g).connect(p).connect(this.out); s.start(t, r(0, 3)); s.stop(t + dur + 0.05);
  }

  /** A gull's call from where the bird is. False when the synthesised call should do it. */
  bird(kind: 'gull' | 'tern', x: number, z: number, ear: Ear, day: number) {
    const b = this.buf.get(this.sprite); if (!b) return false;
    const laughing = this.sprite === 'laughing';
    // Terns stay synthesised, except that in the Caribbean laughing gulls call from somewhere near too.
    if (kind === 'tern' && !(laughing && Math.random() < 0.45)) return false;
    // Gulls are asleep at night, but one calls now and then.
    if (day < 0.15 && Math.random() < 0.9) return true;
    if (this.calls > 5) return true;
    const dx = x - ear.x, dz = z - ear.z, d = Math.hypot(dx, dz), vol = 1 / (1 + (d / 30) ** 1.6); if (vol < 0.012) return true;
    const c = this.c, pan = c.createStereoPanner(), lp = c.createBiquadFilter(), to = c.createGain(), when = c.currentTime + d / 343, az = Math.atan2(dx, -dz) - ear.az;
    // Air takes the highs out of a distant call.
    lp.type = 'lowpass'; lp.frequency.value = clamp(14000 - d * 32, 1800, 14000); to.gain.value = vol * GULL * r(0.8, 1.15); pan.pan.value = clamp(Math.sin(az) * 0.85, -1, 1) * smooth(2, 15, d); to.connect(lp).connect(pan).connect(this.air);
    const sets: Clip[][] = laughing ? [LAUGHING.laugh, LAUGHING.ha, LAUGHING.far] : [HERRING.wail, HERRING.kyow, HERRING.kyow, HERRING.laugh];
    // A bird rarely calls once: a short run of the same sort, and now and then a second bird answers.
    let at = when; const sort = laughing ? pick([LAUGHING.ha, LAUGHING.ha, LAUGHING.far, LAUGHING.laugh]) : pick(sets), n = sort === HERRING.kyow ? Math.floor(r(1, 4)) : 1, rate = r(0.93, 1.07);
    for (let i = 0; i < n; i++) at = this.clip(b, pick(sort), to, at, rate * r(0.98, 1.02)) + r(0.1, 0.3);
    if (Math.random() < 0.3) { const t2 = this.c.createGain(); t2.gain.value = r(0.4, 0.8); t2.connect(to); this.clip(b, pick(pick(sets)), t2, when + r(0.7, 2), r(0.88, 1.12)); setTimeout(() => t2.disconnect(), 9000); }
    this.calls++; setTimeout(() => { to.disconnect(); this.calls--; }, 9000); return true;
  }
  /** Plays one call from the sprite; returns when it ends. */
  private clip(b: AudioBuffer, [at, len]: Clip, to: AudioNode, when: number, rate: number) {
    const s = this.c.createBufferSource(); s.buffer = b; s.playbackRate.value = rate; s.connect(to); s.start(when, at, len); return when + len / rate;
  }
}
