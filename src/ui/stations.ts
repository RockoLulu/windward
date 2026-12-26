import type { Session } from '../game/session.ts';
import type { Station } from '../game/stations.ts';
import type { CamMode, View } from '../render/view.ts';
import { clamp, wrap } from '../sim/math.ts';
import { h, icon, put } from './dom.ts';
import { L, low, t } from './lang.ts';

/** The sheet this player has in hand: all of them, the main alone, or the sails ahead of the mast. */
export function lineOf(s: Session) {
  const p = s.player, c = p.c; if (p.spec.engine) return { sail: null, head: false, auto: false, value: 0, set() {}, toggle() {} };
  const head = !s.may('sheet') && s.may('head'), sail = head ? p.sails.find((q) => q.kind === (p.kiteUp > 0.5 ? 'kite' : 'jib')) ?? p.sails[0] : p.sails[0];
  return { sail, head, auto: head ? c.head === 'auto' : c.autoTrim, value: head ? (typeof c.head === 'number' ? c.head : sail.pos) : c.sheet,
    set(v: number) { if (head) c.head = clamp(v, 0, 1); else { c.autoTrim = false; c.sheet = clamp(v, 0, 1); } },
    toggle() { if (head) c.head = c.head === 'auto' ? sail.pos : 'auto'; else { c.autoTrim = !c.autoTrim; if (!c.autoTrim) c.sheet = p.sails[0].pos; } } };
}

/** Places on board: who has which, how to get there, and the stick to walk with. */
export class Crewboard {
  private readonly knob = h('i.thumb'); private readonly word = h('span');
  readonly stick = h('div.walk', { hidden: true, 'aria-label': L('Walk: push the way you want to go') }, this.knob, this.word);
  readonly button = h('button.tool', { type: 'button', hidden: true, title: L('Places on board (P)'), 'aria-label': L('Places on board'), 'aria-expanded': 'false', onclick: () => this.toggle() }, icon('crew'), h('span', null, L('On board')));
  private readonly list = h('div.posts', { hidden: true, role: 'dialog', 'aria-label': L('Places on board') }); private readonly ask = h('div.asks', { role: 'status' });
  readonly root = h('div.crewboard', null, this.list, this.ask);
  private s: Session | null = null; private pid: number | null = null; private px = 0; private py = 0; private vx = 0; private vy = 0; private sig = ''; private askSig = ''; private before: CamMode | null = null; private walking = false;
  private readonly changed: () => void;
  constructor(changed: () => void) {
    this.changed = changed; const p = this.stick, R = () => p.clientWidth / 2 - 18;
    p.addEventListener('pointerdown', (e) => { e.preventDefault(); this.pid = e.pointerId; p.setPointerCapture(e.pointerId); const r = p.getBoundingClientRect(); this.px = r.left + r.width / 2; this.py = r.top + r.height / 2; this.move(e, R()); p.classList.add('on'); });
    p.addEventListener('pointermove', (e) => { if (e.pointerId === this.pid) this.move(e, R()); });
    const up = (e: PointerEvent) => { if (e.pointerId !== this.pid) return; this.pid = null; this.vx = this.vy = 0; p.classList.remove('on'); }; p.addEventListener('pointerup', up); p.addEventListener('pointercancel', up);
    addEventListener('pointerdown', (e) => { if (!this.list.hidden && !this.list.contains(e.target as Node) && !this.button.contains(e.target as Node)) this.fold(); });
  }
  private move(e: PointerEvent, r: number) { const x = (e.clientX - this.px) / r, y = (this.py - e.clientY) / r, l = Math.max(1, Math.hypot(x, y)); this.vx = x / l; this.vy = y / l; }
  attach(s: Session | null) { this.s = s; this.fold(); this.sig = this.askSig = ''; this.ask.replaceChildren(); this.before = null; this.walking = false; this.vx = this.vy = 0; this.button.hidden = !s || !(s.walkable || s.company); }
  /** True if the key was for this. */
  key(k: string): boolean {
    const s = this.s; if (!s || this.button.hidden) return false;
    if (k === 'p') { this.toggle(); return true; }
    if (k === 'l') { if (!s.company) s.roam(); else if (s.company.station) s.company.leave(); return true; }
    if (!this.list.hidden && /^[0-9]$/.test(k)) { (this.list.querySelectorAll('button')[(Number(k) + 9) % 10] as HTMLButtonElement | undefined)?.click(); return true; }
    if (!this.list.hidden && k === 'Escape') { this.fold(); return true; }
    const a = s.company?.requests[0]; if (a && (k === 'y' || k === 'u')) { s.company!.answer(a.from, k === 'y'); return true; }
    return false;
  }
  relang() { this.sig = this.askSig = ''; }
  private fold() { this.list.hidden = true; this.button.setAttribute('aria-expanded', 'false'); }
  private toggle() { const open = this.list.hidden; this.fold(); if (open) { this.sig = ''; this.fill(); this.list.hidden = false; this.button.setAttribute('aria-expanded', 'true'); } }
  private go(st: Station | null) { const s = this.s!; this.fold(); if (!s.company) s.roam(); s.company?.take(st?.id ?? ''); this.changed(); }
  private fill() {
    const s = this.s!, c = s.company, me = c?.me.id, at = c ? c.station?.id ?? '' : s.stations[0].id, who = (st: Station) => (c ? c.watch.holder(st.id) : st.id === at ? { id: 'me' } : undefined);
    const sig = s.stations.map((q) => who(q)?.id ?? '').join() + at + (c?.waiting?.station ?? ''); if (sig === this.sig) return; this.sig = sig;
    const row = (name: string, note: string, on: boolean, fn: () => void) => h('button', { type: 'button', 'aria-pressed': String(on), onclick: fn }, h('b', null, name), h('small', null, note));
    const light = s.player.spec.hull.loa < 6;
    this.list.replaceChildren(...s.stations.map((st) => { const w = who(st), mine = st.id === at; return row(t(st.name), mine ? t('You') : w ? (c?.waiting?.station === st.id ? t('Asked') : t('{who}: ask', { who: s.person(w.id) })) : t('Free'), mine, () => this.go(st)); }), ...(light ? [] : [row(t('Walk about'), at || !me ? t('Leave this place') : t('You'), !at && !!c, () => this.go(null))]));
  }

  /** Every frame. `keys` is the way the arrow keys point: right, ahead. */
  update(dt: number, keys: [number, number]) {
    const s = this.s; if (!s) return; const c = s.company, helm = !c || c.station?.job === 'helm';
    this.stick.hidden = helm; this.cameras(s.view, !!c && !helm); if (!this.list.hidden) this.fill(); this.requests();
    if (!c) return;
    const x = clamp(this.vx + keys[0], -1, 1), y = clamp(this.vy + keys[1], -1, 1), v = s.view; this.knob.style.transform = `translate(${(this.vx * 38).toFixed(1)}px, ${(-this.vy * 38).toFixed(1)}px)`;
    const q = c.station, near = !q ? c.close() : null, held = near ? c.watch.holder(near.id) : undefined; put(this.word, q ? t(q.name) : near && held ? t('{place}: {who}', { place: t(near.name), who: s.person(held.id) }) : near ? t(near.name) : t('Walk')); this.stick.classList.toggle('held', !!held);
    if (helm) { c.push = [0, 0]; return; }
    if (s.player.spec.hull.loa < 6) { c.push = [y, x]; return; }
    // Ahead is where the camera looks.
    const e = v.camera.matrixWorld.elements, a = wrap(Math.atan2(-e[8], e[10]) - s.player.heading), C = Math.cos(a), S = Math.sin(a); c.push = [y * C - x * S, y * S + x * C];
    if (Math.abs(x) > 0.25 && Math.hypot(x, y) > 0.3) v.yaw -= x * dt * (v.mode === 'helm' ? 1.1 : 0.8);
  }
  /** On foot the camera comes down on deck, and goes back up when the player is at the helm again. */
  private cameras(v: View, on: boolean) {
    if (on === this.walking) return; this.walking = on;
    if (on) { this.before = v.mode; if (v.mode !== 'helm') { v.mode = 'deck'; v.yaw = v.tilt = 0; v.zoom = 1; v.cut(); } }
    else { if (v.mode === 'deck' || (v.mode === 'helm' && this.before !== 'helm')) { v.mode = this.before ?? 'chase'; v.yaw = v.tilt = 0; v.cut(); } this.before = null; }
    this.changed();
  }
  private requests() {
    const s = this.s!, c = s.company, l = c?.requests ?? [], w = c?.waiting, sig = l.map((a) => a.from + a.station).join() + (w ? `>${w.to}${w.station}` : ''); if (sig === this.askSig) return; this.askSig = sig;
    const name = (id: string) => low(t(c!.watch.station(id)!.name));
    this.ask.replaceChildren(...l.map((a) => { const mine = c!.watch.job(a.from) ? name(c!.watch.post(a.from)!.at) : ''; return h('div.ask', null, h('p', null, h('b', null, s.person(a.from)), ' ' + t('asks for the {place}.', { place: name(a.station) }), mine && ' ' + t('You would get the {place}.', { place: mine })), h('div', null, h('button.primary', { type: 'button', title: 'Y', onclick: () => c!.answer(a.from, true) }, t('Hand over')), h('button.plain', { type: 'button', title: 'U', onclick: () => c!.answer(a.from, false) }, t('Keep it')))); }),
      ...(w ? [h('div.ask.quiet', null, h('p', null, t('Asked {who} for the {place}', { who: s.person(w.to), place: name(w.station) })), h('button.plain', { type: 'button', onclick: () => c!.take(c!.station?.id ?? '') }, t('Cancel')))] : []));
  }
}
