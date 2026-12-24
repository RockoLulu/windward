import { CAST, MOOR, SAILS } from '../game/dock.ts';
import type { Session } from '../game/session.ts';
import { ANCHORED } from '../sim/ports.ts';
import { h, put } from './dom.ts';

/** What can be done in a harbour just now, in one short row where the notices are. */
export class Dockbar {
  private s: Session | null = null; private readonly page: () => void; private kind = '';
  private readonly main = h('button.dock', { type: 'button', onclick: () => { const s = this.s!; if (s.paused) return; s.order(s.dock!.tie ? CAST : MOOR); (document.activeElement as HTMLElement | null)?.blur(); } });
  private readonly ashore = h('button.dock.quiet', { type: 'button', onclick: () => this.page() });
  private readonly sails = h('button.dock.quiet', { type: 'button', onclick: () => { this.s!.order(SAILS); (document.activeElement as HTMLElement | null)?.blur(); } });
  readonly root = h('div.dockbar', { hidden: true }, this.main, this.ashore, this.sails);
  constructor(page: () => void) { this.page = page; }
  attach(s: Session | null) { this.s = s; this.root.hidden = true; this.kind = ''; }
  /** Moor or cast off, for the key. */
  press() { if (!this.root.hidden && !this.main.hidden) this.main.click(); }
  update() {
    const s = this.s, d = s?.dock; if (!s || !d || !s.may('steer') || s.player.capsized) { this.root.hidden = true; return; }
    const t = d.tie, name = d.near?.harbour.name ?? '', at = s.harbour, p = s.player, bare = p.stow; let main = '';
    if (t) main = t.id === ANCHORED ? 'Weigh anchor' : t.berth!.kind === 'buoy' ? 'Let go the buoy' : 'Cast off'; else if (d.offer === ANCHORED) main = 'Drop anchor'; else if (d.offer >= 0) main = 'Moor';
    else if (at) main = d.free.length ? (p.spec.flight?.arm ? `Go to a buoy at ${at}` : `Go alongside at ${at}`) : `Anchor off ${at}`;
    const page = !!t && !s.cfg.room, sails = !t && !p.engine && (!!name && !!(at || d.close) || bare), sig = `${main}|${page}|${sails}|${bare}`; if (sig === this.kind) return; this.kind = sig;
    put(this.main, main); this.main.hidden = !main; put(this.ashore, 'Harbour'); this.ashore.hidden = !page; put(this.sails, bare ? 'Set sails' : 'Lower sails'); this.sails.hidden = !sails; this.root.hidden = !main && !page && !sails;
  }
}
