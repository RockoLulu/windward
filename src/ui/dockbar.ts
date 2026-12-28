import { CAST, MOOR, SAILS } from '../game/dock.ts';
import type { Session } from '../game/session.ts';
import { WHEELS } from '../sim/boats.ts';
import { ANCHORED } from '../sim/ports.ts';
import { h, put } from './dom.ts';
import { t } from './lang.ts';

/** What can be done in a harbour just now, in one short row where the notices are. */
export class Dockbar {
  private s: Session | null = null; private readonly page: () => void; private kind = '';
  private readonly main = h('button.dock', { type: 'button', onclick: () => { const s = this.s!; if (s.paused) return; if (s.flight?.stranded) { s.flight.rescue(); (document.activeElement as HTMLElement | null)?.blur(); return; } s.order(s.dock!.tie ? CAST : MOOR); (document.activeElement as HTMLElement | null)?.blur(); } });
  private readonly ashore = h('button.dock.quiet', { type: 'button', onclick: () => this.page() });
  private readonly sails = h('button.dock.quiet', { type: 'button', onclick: () => { this.s!.order(SAILS); (document.activeElement as HTMLElement | null)?.blur(); } });
  readonly root = h('div.dockbar', { hidden: true }, this.main, this.ashore, this.sails);
  constructor(page: () => void) { this.page = page; }
  attach(s: Session | null) { this.s = s; this.root.hidden = true; this.kind = ''; }
  relang() { this.kind = ''; }
  /** Moor or cast off, for the key. */
  press() { if (!this.root.hidden && !this.main.hidden) this.main.click(); }
  update() {
    const s = this.s, d = s?.dock; if (!s || !d || !s.may('steer') || s.player.capsized) { this.root.hidden = true; return; }
    const tie = d.tie, name = d.near?.harbour.name ?? '', at = s.harbour, p = s.player, bare = p.stow; let main = '';
    if (s.flight?.stranded) main = WHEELS(s.player.spec.id) ? t('Back to the airfield') : t('Back to the water'); else if (tie) main = tie.id === ANCHORED ? t('Weigh anchor') : tie.berth!.kind === 'buoy' ? t('Let go the buoy') : t('Cast off'); else if (d.offer === ANCHORED) main = t('Drop anchor'); else if (d.offer >= 0) main = t('Moor');
    else if (at && WHEELS(p.spec.id)) main = at; else if (at) main = d.free.length ? (p.spec.flight?.arm ? t('Buoy at {place}', { place: at }) : t('Berth at {place}', { place: at })) : t('Anchor off {place}', { place: at });
    const page = !!tie && !s.cfg.room, sails = !tie && !p.engine && (!!name && !!(at || d.close) || bare), sig = `${main}|${page}|${sails}|${bare}`; if (sig === this.kind) return; this.kind = sig;
    put(this.main, main); this.main.hidden = !main; put(this.ashore, t('Harbour')); this.ashore.hidden = !page; put(this.sails, bare ? t('Set sails') : t('Lower sails')); this.sails.hidden = !sails; this.root.hidden = !main && !page && !sails;
  }
}
