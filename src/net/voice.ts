import type { MediaConnection } from 'peerjs';
import { HOME, MAX_TALK } from './air.ts';
import type { Member, Room } from './room.ts';

/**
 * Voice for a room. Everyone with a microphone sends straight to every other member, so a word takes the shortest way,
 * nobody's phone has to mix for the others, and people without a microphone never open one: each voice connection runs one way.
 * Who may speak is settled over the room's data connection, see air.ts.
 */
export type Mic = 'off' | 'asking' | 'on' | 'blocked' | 'missing' | 'insecure';
export interface Ears { hear(id: string, s: MediaStream): void; forget(id: string): void }
interface Link { c: MediaConnection; at: number; up: boolean }

const RETRY = 12000, CLAIM = 2500;
/** Send next to nothing while the key is up, and no more than speech needs while it is down. */
const lean = (sdp: string) => sdp.replace(/(a=fmtp:\d+ [^\r\n]*useinbandfec=1)/g, '$1;usedtx=1;maxaveragebitrate=28000');

export class Voice {
  mic: Mic = 'off'; channel = HOME;
  /** The key is down and nobody else had the channel. */
  talking = false; private granted = false; private since = 0; private closed = false;
  private stream: MediaStream | null = null;
  private readonly out = new Map<string, Link>(); private readonly in = new Map<string, Link>(); private readonly again = new Map<string, number>();
  private early: { c: MediaConnection; at: number }[] = [];
  private readonly room: Room; private readonly ears: Ears; private readonly timer: number;
  onChange: () => void = () => {};
  /** Somebody else had the channel first, or the transmission ran too long. */
  onCut: () => void = () => {};

  constructor(room: Room, ears: Ears) {
    this.room = room; this.ears = ears;
    room.onCall = (c) => this.incoming(c); room.onAir = () => this.aired();
    this.timer = window.setInterval(() => this.tick(), 500);
  }

  // ------------------------------------------------------------ microphone
  async openMic() {
    if (this.mic === 'on' || this.mic === 'asking') return;
    if (!navigator.mediaDevices?.getUserMedia) { this.mic = 'insecure'; this.onChange(); return; }
    this.mic = 'asking'; this.onChange();
    let s: MediaStream;
    try { s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { this.mic = ['NotAllowedError', 'SecurityError'].includes((e as Error).name) ? 'blocked' : 'missing'; this.onChange(); return; }
    if (this.closed) { for (const t of s.getTracks()) t.stop(); return; }
    this.stream = s; this.mic = 'on';
    for (const t of s.getTracks()) { t.enabled = false; t.addEventListener('ended', () => { if (this.stream === s) this.closeMic(); }); }
    this.tick(); this.onChange();
  }
  closeMic() {
    this.release(); for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.stream = null; if (this.mic === 'on' || this.mic === 'asking') this.mic = 'off';
    for (const l of this.out.values()) l.c.close(); this.out.clear(); this.again.clear(); this.onChange();
  }

  // ------------------------------------------------------------ push to talk
  /** The member heard on this channel now. */
  get speaker(): Member | null { const a = this.room.air.find((q) => q[1] === this.channel && q[0] !== this.room.me.id); return a && !this.talking ? this.room.members.find((m) => m.id === a[0]) ?? null : null; }
  /** Others listening on this channel, and how many of them the voice can reach. */
  get others() { return this.room.members.filter((m) => m.id !== this.room.me.id && m.ch === this.channel); }
  get reach() { return this.others.filter((m) => this.out.get(m.id)?.up).length; }
  hears(id: string) { return !!this.in.get(id)?.up; }

  press() {
    if (this.mic !== 'on' || this.talking) return false;
    if (this.speaker) return false;
    this.talking = true; this.granted = false; this.since = performance.now(); this.live(true); this.room.key(true, this.channel); this.onChange(); return true;
  }
  release() { if (!this.talking) return; this.talking = false; this.live(false); this.room.key(false, this.channel); this.onChange(); }
  tune(ch: number) { if (ch === this.channel) return; this.release(); this.channel = ch; this.room.setMe({ ch }); this.onChange(); }
  private live(on: boolean) { for (const t of this.stream?.getTracks() ?? []) t.enabled = on; }
  private cut() { this.release(); this.onCut(); }

  private aired() {
    if (this.talking) {
      const mine = this.room.air.some((a) => a[0] === this.room.me.id), taken = this.room.air.some((a) => a[1] === this.channel && a[0] !== this.room.me.id);
      if (mine) this.granted = true; else if (this.granted || taken) { this.cut(); return; }
    }
    this.onChange();
  }

  // ------------------------------------------------------------ connections
  private member(id: string) { return id !== this.room.me.id && this.room.members.some((m) => m.id === id); }
  private incoming(c: MediaConnection) {
    // The caller may hear of a new member before we do. Anyone who does not turn out to be one is never answered.
    if (this.member(c.peer)) this.answer(c); else if (this.early.length < 8) this.early.push({ c, at: performance.now() }); else c.close();
  }
  private answer(c: MediaConnection) {
    const id = c.peer, old = this.in.get(id), l: Link = { c, at: performance.now(), up: false }; this.in.set(id, l); old?.c.close();
    c.on('stream', (s) => { if (this.in.get(id) === l) this.ears.hear(id, s); });
    this.watch(l, () => { if (this.in.get(id) === l) { this.in.delete(id); this.ears.forget(id); } });
    c.answer(undefined, { sdpTransform: lean });
  }
  private watch(l: Link, gone: () => void) {
    l.c.on('iceStateChanged', (s) => { const up = s === 'connected' || s === 'completed'; if (l.up && !up) l.at = performance.now(); l.up = up; this.onChange(); });
    const end = () => { l.up = false; gone(); this.onChange(); }; l.c.on('close', end); l.c.on('error', end);
  }
  private tick() {
    const n = performance.now();
    if (this.talking && (n - this.since > MAX_TALK || (!this.granted && n - this.since > CLAIM))) this.cut();
    for (const e of this.early.splice(0)) if (this.member(e.c.peer)) this.answer(e.c); else if (n - e.at < 5000) this.early.push(e); else e.c.close();
    for (const [id, l] of [...this.in]) if (!this.member(id)) { this.in.delete(id); this.ears.forget(id); l.c.close(); }
    for (const [id, l] of [...this.out]) {
      const m = this.room.members.find((q) => q.id === id);
      if (!m?.ch) { this.out.delete(id); l.c.close(); } else if (!l.up && n - l.at > RETRY) { this.out.delete(id); l.c.close(); }
    }
    if (this.stream) for (const m of this.room.members) if (m.id !== this.room.me.id && m.ch && !this.out.has(m.id) && n > (this.again.get(m.id) ?? 0)) this.dial(m.id, n);
  }
  private dial(id: string, n: number) {
    this.again.set(id, n + 4000); const c = this.room.call(id, this.stream!); if (!c) return;
    const l: Link = { c, at: n, up: false }; this.out.set(id, l); this.watch(l, () => { if (this.out.get(id) === l) this.out.delete(id); });
  }

  close() {
    this.closed = true; this.closeMic(); clearInterval(this.timer); this.room.onCall = (c) => c.close(); this.room.onAir = () => {};
    for (const [id, l] of this.in) { this.ears.forget(id); l.c.close(); } this.in.clear(); for (const e of this.early.splice(0)) e.c.close();
  }
}
