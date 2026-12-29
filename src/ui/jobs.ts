import type { Session } from '../game/session.ts';
import { levelOf } from '../sim/coastguard.ts';
import { CARGO } from '../sim/run.ts';
import { h } from './dom.ts';
import { t, txt } from './lang.ts';

/** How keen the coastguard can be, and what that means. */
export const GUARDS: [string, string][] = [
  [txt('Sleepy'), txt('They notice little and tire soon: turn sharply and they let you go. Half the fine, pay 80 %.')],
  [txt('Alert'), txt('They see well, and in open water no slow boat gets away. Full fine, full pay.')],
  [txt('Relentless'), txt('More and faster boats that cut you off and search for long. Double fine, pay 150 %.')],
];

/** The page about missions: what it is, who plays which part, and the way in and out. */
export function jobPage(s: Session, o: { guard: number; setGuard(v: number): void; pick(label: string, opts: [number, string][], val: number, set: (v: number) => void, off?: boolean): HTMLElement; aim: boolean; setAim(v: boolean): void; begin(): void; stop(): void; toggle(label: string, note: string, val: boolean, set: (v: boolean) => void): HTMLElement }) {
  const d = s.deals!, R = s.cfg.room, old = R?.members.filter((m) => !m.run).map((m) => m.name) ?? [], text = (q: string) => h('p.note', null, q);
  if (!d.known) return { body: [text(t('The host has an older version of the game that knows no missions.'))], foot: null };
  const guest = !!R && !R.host, level = levelOf(d.on ? d.run!.level : R ? R.rules.guard : o.guard);
  const body: (Node | false)[] = [h('p.blurb', null, d.carries ? t('Take on three packages, fly to the mark on the chart and throw them. The nearer they land, the more they bring. A friend in a boat fishes them out.') : t('Three packages come down near the mark. Go alongside slowly, lift them out and take them to the quiet cove on the chart. The nearer they came to the mark, the more they bring.')),
    o.pick(t('Coastguard'), GUARDS.map(([n], i) => [i, t(n)]), level, o.setGuard, guest || d.on), text(t(GUARDS[level][1])), guest && text(t('The host of the room chooses how keen the coastguard is.')),
    text(t('On board: {list}.', { list: CARGO.map((c) => t(c.name)).join(', ') })),
    text(t('The coastguard goes its rounds and sees what there is to see: parachutes, smoke, lamps, boats that stop beside a package. If they come, shallow water, islands and the dark with your lights out help you get away, and a boat that keeps turning sharply is hard to board. Heave to with cargo on board and it is gone, with a small fine. Thrown overboard in time it only sinks.')),
    !!R && R.members.length > 1 && text(t('Everybody in the room plays the same mission, and everybody is paid in full.')), !!s.meet && text(t('Other players out here do not take part.')), !!old.length && text(t('With an older version and not part of it: {names}', { names: old.join(', ') })),
    d.carries && o.toggle(t('Show where it would land'), t('A cross on the water while you fly with a package'), o.aim, o.setAim)];
  return { body, foot: d.on ? { label: t('Call it off'), go: o.stop } : { label: t('Take the job'), go: o.begin } };
}
