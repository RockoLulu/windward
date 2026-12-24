import type { Meet } from '../game/meet.ts';
import type { Session } from '../game/session.ts';
import { BOATS } from '../sim/boats.ts';
import { smooth } from '../sim/math.ts';
import { h, put } from './dom.ts';
import { t } from './lang.ts';

/** How many real players are here, in one line. */
export function company(m: Meet): string {
  const n = m.players.length; if (n === 1) return t('One other real player here'); if (n) return t('{n} other real players here', { n });
  return m.net.state === 'host' || m.net.state === 'guest' ? t('No other real players here just now') : t('Looking for other real players');
}
export const clockTime = (hour: number) => `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor((hour % 1) * 60)).padStart(2, '0')}`;

type Spot = (x: number, y: number, z: number) => [number, number] | null;
interface Flag { e: HTMLButtonElement; t: HTMLElement; id: string; wide: number; dry: boolean }
/** Metres: the whole flag up to the first, the name gone at the second, the pennant gone at the third. */
const FULL = 150, NAMED = 520, SEEN = 1200;

/** Pennants with the names of real players over their mastheads. Computer boats carry nothing. */
export class Flags {
  readonly root = h('div.flags'); readonly card = h('div.who', { hidden: true, role: 'status' });
  private readonly pool: Flag[] = []; private clock = 0; private readonly list: { id: string; d: number; b: Session['player'] }[] = []; private readonly taken: DOMRect[] = []; private shut = 0;
  /** Anything to show, so that the instruments have to be measured? */
  get busy() { return this.list.length > 0; }
  private flag(i: number): Flag {
    let f = this.pool[i]; if (f) return f; const t = h('b'), e = h('button.flag', { type: 'button', hidden: true }); e.innerHTML = '<svg viewBox="0 0 22 30" aria-hidden="true"><path class="staff" d="M3 29V3"/><path class="cloth" d="M4 3 21 8.5 4 14Z"/><circle cx="3" cy="3" r="1.7"/></svg>'; e.append(t);
    e.addEventListener('click', () => this.ask(f.id)); this.pool.push(f = { e, t, id: '', wide: 0, dry: true }); this.root.append(e); return f;
  }
  private meet: Meet | null = null;
  private ask(id: string) {
    const M = this.meet, q = M?.net.seen.get(id); if (!M || !q) return; clearTimeout(this.shut); const close = () => { clearTimeout(this.shut); this.card.hidden = true; };
    this.card.replaceChildren(h('b', null, q.name), h('span', null, t('Real player, {boat}', { boat: t(BOATS[q.boat].name) })), h('button.plain', { type: 'button', onclick: () => { M.hide(id); close(); } }, t('Hide this player')), h('button.plain', { type: 'button', onclick: close }, t('Close'))); this.card.hidden = false; this.shut = window.setTimeout(close, 9000);
  }
  /** After the picture is drawn. `walls` are the instruments, which flags stay clear of. */
  update(s: Session | null, dt: number, spot: Spot, walls: DOMRect[]) {
    const M = this.meet = s?.meet ?? null, l = this.list; l.length = 0; this.taken.length = 0; if (!M) this.card.hidden = true;
    if (s && M) for (const b of s.boats) if (s.remote.has(b.id)) { const d = Math.hypot(b.x - s.player.x, b.z - s.player.z); if (d < SEEN) l.push({ id: b.id, d, b }); }
    l.sort((a, b) => a.d - b.d); const look = (this.clock -= dt) <= 0; if (look) this.clock = 0.4;
    for (let i = 0; i < Math.max(l.length, this.pool.length); i++) {
      const q = l[i], f = q ? this.flag(i) : this.pool[i]; if (!q) { f.e.hidden = true; f.id = ''; continue; }
      const b = q.b, m = b.spec.mast.height + 0.6, x = b.x + b.R[1] * m, y = b.y + b.R[4] * m, z = b.z + b.R[7] * m;
      if (f.id !== b.id) { f.id = b.id; const n = M!.name(b.id) ?? ''; put(f.t, n); f.e.style.setProperty('--c', s!.view.models.get(b.id)?.livery.accent ?? '#1f5fbf'); f.e.setAttribute('aria-label', t('{name}, real player', { name: n })); f.wide = 0; f.dry = this.clear(s!, x, y, z); } else if (look) f.dry = this.clear(s!, x, y, z);
      const at = f.dry ? spot(x, y, z) : null, named = 1 - smooth(FULL, NAMED, q.d); if (!at) { f.e.hidden = true; continue; }
      if (f.e.hidden) f.e.hidden = false; f.wide ||= f.t.offsetWidth; const hit = (w: number) => { const r = new DOMRect(at[0] - 4, at[1] - 32, 26 + w, 32); return [walls, this.taken].some((a) => a.some((o) => r.left < o.right && r.right > o.left && r.top < o.bottom && r.bottom > o.top)) ? null : r; };
      const wide = named > 0.03 ? hit(f.wide + 4) : null, r = wide ?? hit(0); if (!r) { f.e.hidden = true; continue; }
      this.taken.push(r); f.t.style.opacity = wide ? named.toFixed(2) : '0'; f.e.classList.toggle('bare', !wide); f.e.style.opacity = (1 - smooth(NAMED, SEEN, q.d)).toFixed(2); f.e.style.transform = `translate(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px)`;
    }
  }
  /** Nothing but air between the eye and the masthead? */
  private clear(s: Session, x: number, y: number, z: number) { const c = s.view.camera.position; for (let i = 1; i < 14; i++) { const t = i / 14; if (s.env.map.heightAt(c.x + (x - c.x) * t, c.z + (z - c.z) * t) > c.y + (y - c.y) * t) return false; } return true; }
}
