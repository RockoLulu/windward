import type { Session } from '../game/session.ts';
import { flying } from '../game/flight.ts';
import { touchdown } from '../sim/parcels.ts';
import { CARGO } from '../sim/run.ts';
import { h, put } from './dom.ts';
import { t } from './lang.ts';

/** How a mission stands, in one line where the notices are: what to do next, the packages, and what the coastguard thinks. */
export class Runbar {
  private s: Session | null = null; private sig = ''; private asked = -9; private aim: { x: number; z: number; at: number } | null = null;
  private readonly eye = h('i.eye', { role: 'img' }); private readonly text = h('span'); private readonly pips = h('span.pips');
  readonly root = h('div.runbar', { hidden: true }, this.eye, this.pips, this.text);
  /** Throws a package from the air, or overboard from a boat. */
  readonly cargo: HTMLButtonElement; readonly lamps: HTMLButtonElement;
  constructor(cargo: HTMLButtonElement, lamps: HTMLButtonElement) { this.cargo = cargo; this.lamps = lamps; cargo.classList.add('throw'); }
  attach(s: Session | null) { this.s = s; this.sig = ''; this.root.hidden = this.cargo.hidden = this.lamps.hidden = true; this.aim = null; }
  relang() { this.sig = ''; }
  /** Out it goes. On the water nothing is after her as a rule: then it takes a second tap, for a slip of the thumb would sink good rum. */
  press() {
    const s = this.s, d = s?.deals; if (!s || !d?.on || !d.cargo.length || s.paused && !s.cfg.room) return; if (flying(s.player)) { d.throw(); this.sig = ''; return; }
    if (d.eye > 0.45 || s.t - this.asked < 3) { this.asked = -9; d.toss(); } else this.asked = s.t; this.sig = '';
  }
  light() { const d = this.s?.deals; if (d?.on && d.night) { d.lamps(); this.sig = ''; } }
  /** Where a package let go now would come down, for those who have asked to be shown. */
  mark(): { x: number; z: number } | null {
    const s = this.s, d = s?.deals, p = s?.player; if (!d?.on || !p || !d.cargo.length || !flying(p)) return this.aim = null; if (this.aim && s!.t - this.aim.at < 0.15 && s!.t >= this.aim.at) return this.aim;
    const w = s!.env.wind(p.x, p.z, { x: 0, z: 0, speed: 0, from: 0 }), e = touchdown({ t: s!.t, x: p.x, y: p.y - 1.4, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, wx: w.x, wz: w.z }, s!.env.map); this.aim = { x: e.x, z: e.z, at: s!.t }; return this.aim;
  }
  update() {
    const s = this.s, d = s?.deals, r = d?.run; if (!s || !d || !r || r.over) { if (!this.root.hidden || !this.cargo.hidden) this.root.hidden = this.cargo.hidden = this.lamps.hidden = true; return; }
    const up = flying(s.player), n = d.next, sure = s.t - this.asked < 3, eye = Math.round(d.eye * 8), after = !!d.hunter && d.eye >= 0.99, sig = `${n.text}|${r.parcels.map((p) => p.at + (p.by === s.player.id ? '!' : '')).join()}|${eye}${after}${d.cargo.length}${up}${sure}${d.dark}${d.night}`; if (sig === this.sig) return; this.sig = sig;
    this.root.hidden = false; put(this.text, n.text); this.eye.style.setProperty('--k', String(eye / 8)); this.eye.classList.toggle('after', after); this.eye.setAttribute('aria-label', after ? t('The coastguard is after you') : eye > 3 ? t('The coastguard is suspicious') : t('Nobody suspects you'));
    this.pips.replaceChildren(...r.parcels.map((p) => h(`i.${p.at === 'aboard' && p.by === s.player.id ? 'mine' : p.at}`, { title: t(CARGO[p.kind].name) })));
    this.cargo.hidden = !d.cargo.length || !up && d.carries && eye < 4; put(this.cargo.lastChild as HTMLElement, up ? t('Throw') : sure ? t('Sure?') : t('Overboard')); this.cargo.title = this.cargo.ariaLabel = up ? t('Throw a package (O)') : t('Cargo overboard (O)');
    this.lamps.hidden = !d.night || d.carries && up; this.lamps.setAttribute('aria-pressed', String(!d.dark)); put(this.lamps.lastChild as HTMLElement, t('Lights'));
  }
}
