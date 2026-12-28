import type { Session } from '../game/session.ts';
import type { Profile } from '../game/profile.ts';
import { BOATS, BOAT_IDS, FLIES, type BoatId } from '../sim/boats.ts';
import { RECORD } from '../sim/trial.ts';
import { REGIONS } from '../sim/world.ts';
import { h } from './dom.ts';
import { lang, t } from './lang.ts';
import { show, unit } from './units.ts';

let picked: BoatId | null = null, flown: BoatId | null = null;
/** Everything on the page of the speed course: the switch, the rules, the best of this device and of the friends in the room. */
export function speedPage(s: Session, p: Profile, again: () => void, resume: () => void): (Node | null)[] {
  const U = p.settings.units, u = unit(U, 'speed'), v = (n: number) => show(U, 'speed', n), T = s.trial, all = BOAT_IDS.filter(FLIES), mine = s.player.spec.id; if (mine !== flown) { flown = mine; picked = null; } const id = picked ??= FLIES(mine) ? mine : 'racer';
  const day = (n: number) => (n ? new Date(n).toLocaleDateString(lang(), { day: 'numeric', month: 'short', year: 'numeric' }) : ''), row = (cls: string, n: string, speed: number, what: string, sub: string) => h(`li${cls}` as 'li', null, h('i', null, n), h('b', null, `${v(speed)} ${u}`), h('span', null, what, h('small', null, sub)));
  const l = p.speeds[id] ?? [], rows = l.map((q, i) => ({ v: q.v, e: (n: number) => row('', String(n), q.v, `${day(q.t)}${q.t ? ', ' : ''}${t(REGIONS[q.r].name)}`, `${v(q.a)} / ${v(q.b)}${q.up ? ` · ${t('with upgrades')}` : ''}`), i }));
  const list: Node[] = []; let n = 1, told = id !== 'racer'; for (const r of rows) { if (!told && RECORD > r.v) { told = true; list.push(record()); } list.push(r.e(n++)); } if (!told) list.push(record());
  function record() { return row('.old', '★', RECORD, t('World record of 23 October 1934'), t('the one to beat, with an engine as built')); }
  const room = s.friends;
  return [
    h('p.blurb', null, t('Three kilometres between two pairs of pylons, once each way. The mean of both counts, so the wind helps nobody.')),
    T ? h('button.row.switch', { type: 'button', 'aria-pressed': String(T.on), onclick: () => { T.switch(!T.on); if (T.on) resume(); else again(); } }, h('b', null, T.on ? t('Speed course: on') : t('Speed course: off')), h('span', null, T.on ? t('The pylons stand. Tap to take them away.') : t('Puts up the pylons and shows the way to the nearer gate'))) : h('p.note', null, t('Fly there in an aircraft while exploring to switch the course on.')),
    T?.tight ? h('p.note', null, t('Too tight for her here: between these mountains she cannot turn round low at speed. For a record, fly in another region.')) : null,
    h('ul.rules', null, ...[t('Fly through the gate, no higher than the pylons: 75 m.'), t('Be that low for half a minute before the gate already, and do not come down more than 30 m on the way: a dive does not count.'), t('Fly out through the far gate, turn as you like, and come back within ten minutes without touching the water.')].map((x) => h('li', null, x))),
    h('h2', null, t('Best speeds')), h('div.seg', null, ...all.map((b) => h('button', { type: 'button', 'aria-pressed': String(b === id), onclick: () => { picked = b; again(); } }, t(BOATS[b].name)))),
    list.length ? h('ol.speeds', null, ...list) : h('p.note', null, t('Nobody has flown it in this aircraft yet.')),
    room ? h('h2', null, t('In this room')) : null, room ? room.length ? h('ol.speeds', null, ...room.map((q, i) => row('', String(i + 1), q.v, q.name, `${t(BOATS[q.boat].name)} · ${v(q.a)} / ${v(q.b)}${q.up ? ` · ${t('with upgrades')}` : ''}`))) : h('p.note', null, t('Nobody has finished both ways yet.')) : null,
  ];
}
