import type { Session } from '../game/session.ts';
import type { Profile } from '../game/profile.ts';
import { LOW, TOP } from '../sim/trial.ts';
import { h, put } from './dom.ts';
import { t } from './lang.ts';
import { show, unit } from './units.ts';

/** Small board of the timekeepers, there only while the speed course is switched on. */
export class Trialbox {
  readonly root = h('div.trial', { hidden: true, role: 'status' }); private readonly big = h('b'); private readonly small = h('span');
  constructor() { this.root.append(this.big, this.small); }
  update(s: Session, p: Profile) {
    const q = s.trial?.status ?? null; this.root.hidden = !q; if (!q) return; const U = p.settings.units, v = (n: number) => `${show(U, 'speed', n)} ${unit(U, 'speed')}`; this.root.classList.toggle('high', !!q.high);
    const top = show(U, 'height', TOP);
    if (q.v !== undefined) { put(this.big, v(q.v)); put(this.small, q.high ? t('Lower! {top} at most', { top }) : t('{dist} to the gate', { dist: show(U, 'dist', Math.max(0, 3000 - q.d!)) })); }
    else if (q.done) { put(this.big, v(q.done.v)); put(this.small, q.done.mean ? t('Mean of both ways') : t('One way. Now the other')); }
    else { put(this.big, q.gate !== undefined ? t('Gate in {dist}', { dist: show(U, 'dist', q.gate) }) : t('3 km course')); put(this.small, q.high ? t('Lower: {top} at most', { top }) : q.calm! < LOW ? t('Low for {n} of {m} s', { n: Math.floor(q.calm!), m: LOW }) : t('Low long enough, below {top}', { top })); }
  }
}
