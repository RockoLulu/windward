import type { Sound } from '../game/audio.ts';
import type { Profile } from '../game/profile.ts';
import { RadioSound } from '../game/radioSound.ts';
import { CALLS, CHANNELS, HOME } from '../net/air.ts';
import type { Room } from '../net/room.ts';
import { Voice } from '../net/voice.ts';
import { clamp } from '../sim/math.ts';
import { h, icon, put } from './dom.ts';

export interface RadioHooks { /** Metres to a member's boat, null ashore. */ distance(id: string): number | null; save(): void; shown(on: boolean): void }
const VOLUMES = ['Off', 'Low', 'Mid', 'High'];
const list = (n: string[]) => (n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`);

/** Handheld VHF for rooms with friends: hold the key to talk, tap the display for channels, calls and volume. */
export class Radio {
  private readonly lamp = { tx: h('i.tx', null, 'TX'), rx: h('i.rx', null, 'RX') }; private readonly bars = h('span.bars', null, h('i'), h('i'), h('i'), h('i'), h('i'));
  private readonly num = h('b'); private readonly line = h('small');
  private readonly lcd = h('button.lcd', { type: 'button', 'aria-label': 'Radio: channel, calls and volume', 'aria-expanded': 'false', onclick: () => this.toggle() }, h('span.lamps', null, this.lamp.tx, this.lamp.rx), this.num, this.bars, this.line);
  private readonly word = h('span'); private readonly talk = h('button.ptt', { type: 'button', 'aria-label': 'Hold to talk', 'aria-keyshortcuts': 'B', title: 'Hold to talk (B)' }, icon('mic'), this.word);
  private readonly who = h('div.who', { hidden: true }); private readonly log = h('div.log', { role: 'status' }, this.who);
  private readonly sheet = h('div.sheet', { hidden: true }); private readonly ask = h('div.sheet.ask', { hidden: true, role: 'dialog', 'aria-label': 'Radio' });
  readonly root = h('div.radio', { hidden: true }, h('i.aerial'), h('div.set', null, this.lcd, this.talk), this.log, this.sheet, this.ask);
  private readonly profile: Profile; private readonly hooks: RadioHooks; private readonly speaker: RadioSound; private readonly sound: Sound;
  private room: Room | null = null; private voice: Voice | null = null; private sent = 0; private agreed = false;

  constructor(profile: Profile, sound: Sound, hooks: RadioHooks) {
    this.profile = profile; this.sound = sound; this.hooks = hooks; this.speaker = new RadioSound(sound); this.speaker.volume(profile.settings.radioVolume);
    const t = this.talk; let id = -1;
    t.addEventListener('pointerdown', (e) => { e.preventDefault(); if (id >= 0 || e.button > 0) return; id = e.pointerId; t.setPointerCapture(id); this.down(); });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) t.addEventListener(n, (e) => { if (e.pointerId === id) { id = -1; this.up(); } });
    const typing = (e: Event) => !!(e.target as HTMLElement).closest?.('input[type=text],textarea');
    addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !(this.sheet.hidden && this.ask.hidden)) { e.stopImmediatePropagation(); this.fold(); return; }
      if (e.key.toLowerCase() === 'b' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && !typing(e)) this.down();
    }, true);
    addEventListener('keyup', (e) => { if (e.key.toLowerCase() === 'b') this.up(); });
    // Whatever takes the page away also takes the finger off the key.
    for (const n of ['blur', 'pagehide']) addEventListener(n, () => this.up());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.up(); else this.sound.wake(); });
    addEventListener('pointerdown', (e) => { if (!this.sheet.hidden && !this.root.contains(e.target as Node)) this.fold(); });
    setInterval(() => this.strength(), 250);
  }

  // ------------------------------------------------------------ room and settings
  attach(room: Room | null) {
    this.stop(); this.room = room; this.agreed = false;
    if (room) { room.onSay = (id, c, ch) => { if (ch === this.voice?.channel) { this.speaker.blip(); this.say(room.members.find((m) => m.id === id)?.name ?? '', CALLS[c]); } }; this.apply(); }
  }
  apply() {
    const S = this.profile.settings; this.speaker.volume(S.radioVolume);
    if (this.room && S.radio && !this.voice) {
      this.sound.unlock(); const v = this.voice = new Voice(this.room, this.speaker);
      v.onChange = () => { this.sound.setMic(v.mic === 'asking' || v.mic === 'on'); this.render(); }; v.onCut = () => this.busy(); if (this.room.me.ch !== HOME) this.room.setMe({ ch: HOME });
    } else if (this.voice && !S.radio) { this.stop(); this.room?.setMe({ ch: 0 }); }
    this.root.hidden = !this.voice; this.hooks.shown(!!this.voice); this.render();
  }
  private stop() { this.voice?.close(); this.voice = null; this.sound.setMic(false); this.speaker.open(null); this.fold(); this.root.hidden = true; this.hooks.shown(false); this.who.hidden = true; this.log.replaceChildren(this.who); }

  // ------------------------------------------------------------ the key
  private down() {
    const v = this.voice; if (!v || v.mic === 'asking') return;
    if (v.mic === 'off' && this.agreed) { void v.openMic(); return; }
    if (v.mic !== 'on') { this.question(); return; }
    this.fold();
    if (!v.press()) this.busy(); else if (!v.others.length) this.say('', `Nobody else is on channel ${v.channel}`);
  }
  private up() { this.voice?.release(); }
  private busy() { this.speaker.busy(); this.say('', 'Channel busy'); this.render(); }

  /** Says who will hear before the browser asks for the microphone. */
  private question() {
    const v = this.voice!, R = this.room!, names = R.members.filter((m) => m.id !== R.me.id).map((m) => m.name), b = (cls: 'primary' | 'plain', text: string, fn: () => void) => h(`button.${cls}` as 'button', { type: 'button', onclick: fn }, text);
    const go = async () => { this.agreed = true; const w = v.openMic(); this.question(); await w; if (this.voice !== v) return; this.sound.unlock(); if (v.mic === 'on') { this.ask.hidden = true; this.say('', 'Ready. Hold the key to talk.'); } else this.question(); };
    const T: Record<Voice['mic'], string> = {
      off: `While you hold the key, everyone in this room on the same channel hears you${names.length ? `: ${list(names)}` : ''}. Nobody else does, and nothing is recorded.`, on: '',
      asking: 'Your browser asks for the microphone now.',
      blocked: 'Microphone blocked. You can still listen. To talk, allow the microphone for this page in your browser settings.',
      missing: 'No microphone found. You can still listen.', insecure: 'The microphone needs a secure page (https). You can still listen.' };
    this.sheet.hidden = true; this.ask.hidden = false; this.lcd.setAttribute('aria-expanded', 'false');
    this.ask.replaceChildren(h('p', null, T[v.mic]), ...(v.mic === 'asking' ? [] : [h('div.row2', null, v.mic !== 'insecure' && b('primary', v.mic === 'off' ? 'Allow microphone' : 'Try again', () => void go()), b('plain', 'Just listen', () => this.fold()))]));
  }

  // ------------------------------------------------------------ channels, calls, volume
  private fold() { this.sheet.hidden = this.ask.hidden = true; this.lcd.setAttribute('aria-expanded', 'false'); }
  private toggle() { const open = this.sheet.hidden; this.fold(); if (open) { this.fill(); this.sheet.hidden = false; this.lcd.setAttribute('aria-expanded', 'true'); } }
  private fill() {
    const v = this.voice!, S = this.profile.settings, wait = this.sent + 2000 - performance.now(), others = (ch: number) => this.room!.members.filter((m) => m.ch === ch && m.id !== this.room!.me.id).length;
    const sig = [v.channel, S.radioVolume, wait > 0, ...CHANNELS.map(others)].join(); if (this.sheet.dataset.k === sig && !this.sheet.hidden) return; this.sheet.dataset.k = sig;
    const seg = (label: string, cls: string, kids: HTMLElement[]) => h('fieldset', null, h('legend', null, label), h(`div.${cls}` as 'div', null, ...kids));
    this.sheet.replaceChildren(
      seg('Channel', 'seg', CHANNELS.map((ch) => h('button', { type: 'button', 'aria-pressed': String(ch === v.channel), 'aria-label': `Channel ${ch}, ${others(ch)} others`, onclick: () => { v.tune(ch); this.fill(); } }, String(ch), h('sup', null, '•'.repeat(others(ch)))))),
      seg('Call without speaking', 'calls', CALLS.map((c, i) => h('button', { type: 'button', disabled: wait > 0, onclick: () => { this.sent = performance.now(); this.room!.say(i, v.channel); this.say('You', c); this.fold(); } }, c))),
      seg('Volume', 'seg', VOLUMES.map((n, i) => h('button', { type: 'button', 'aria-pressed': String(i === S.radioVolume), onclick: () => { S.radioVolume = i; this.hooks.save(); this.speaker.volume(i); this.fill(); } }, n))));
    if (wait > 0) setTimeout(() => { if (!this.sheet.hidden) this.fill(); }, wait);
  }

  // ------------------------------------------------------------ display
  /** A short line beside the set, for calls and notices. */
  private say(name: string, text: string) {
    const e = h('div', { className: name ? 'call' : '' }, name && h('b', null, name), text); this.log.append(e); while (this.log.children.length > 4) this.log.children[1].remove();
    setTimeout(() => e.classList.add('gone'), name ? 6000 : 2600); setTimeout(() => e.remove(), name ? 6500 : 3100);
  }
  private strength() {
    const s = this.voice?.speaker; if (!s) return;
    const d = this.hooks.distance(s.id), q = d === null ? 1 : clamp(1.04 - d / 5000, 0, 1); this.speaker.strength(q); this.lit(1 + Math.round(q * 4));
  }
  private lit(n: number) { [...this.bars.children].forEach((b, i) => b.classList.toggle('on', i < n)); }
  render() {
    const v = this.voice; if (!v) return;
    const s = v.speaker, n = v.others.length, deaf = v.mic === 'blocked' || v.mic === 'missing' || v.mic === 'insecure';
    this.speaker.open(s?.id ?? null);
    this.root.classList.toggle('sending', v.talking); this.root.classList.toggle('hearing', !!s); this.talk.classList.toggle('deaf', deaf);
    put(this.num, String(v.channel)); put(this.word, s ? 'Busy' : deaf ? 'Listen' : 'Talk');
    put(this.line, v.talking ? (n && !v.reach ? 'Linking' : `${v.reach} hear you`) : s ? s.name : n ? (n === 1 ? v.others[0].name : `${n} others`) : 'Nobody here');
    this.who.hidden = !s; if (s) { put(this.who, v.hears(s.id) ? s.name : `${s.name}: no sound yet`); this.who.style.setProperty('--c', s.color); this.strength(); } else this.lit(0);
    if (!this.sheet.hidden) this.fill();
  }
}
