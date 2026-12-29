import type { Session } from '../game/session.ts';
import { h, put } from './dom.ts';
import { t } from './lang.ts';

/** Out at sea: one button that lets time fly until something needs the player, and takes it back. */
export class Seabar {
  private s: Session | null = null; private sig = '';
  private readonly go = h('button.dock', { type: 'button', onclick: () => { if (!this.s?.paused) this.s?.offing?.toggle(); (document.activeElement as HTMLElement | null)?.blur(); } });
  readonly root = h('div.dockbar', { hidden: true }, this.go);
  attach(s: Session | null) { this.s = s; this.sig = ''; this.root.hidden = true; }
  relang() { this.sig = ''; }
  /** On or off, for the key. */
  press() { if (!this.root.hidden) this.go.click(); }
  update() {
    const o = this.s?.offing, fast = !!o?.fast, sig = !o || !fast && !o.offer ? '' : fast ? `x${Math.max(2, Math.round(o.n))}` : 'offer'; if (sig === this.sig) return; this.sig = sig; this.root.hidden = !sig; if (!sig) return;
    put(this.go, fast ? t('Real time (now {n}×)', { n: Math.max(2, Math.round(o!.n)) }) : t('Time-lapse')); this.go.setAttribute('aria-pressed', String(fast)); this.go.classList.toggle('quiet', fast);
  }
}
