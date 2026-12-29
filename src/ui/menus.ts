import type { App } from '../main.ts';
import { audioSession } from '../game/audio.ts';
import { awakeText } from '../game/awake.ts';
import { COLORS } from '../game/profile.ts';
import { places } from '../game/stations.ts';
import { cleanCode, inRace, MAX_PLAYERS } from '../net/room.ts';
import { SHIP_UPGRADES } from '../sim/barque.ts';
import { BOATS, BOAT_IDS, FLIES, RACING, WHEELS, TOP_KN, UPGRADES, airDraft, hullSpeed, upgradePrice, type BoatId, type BoatSpec, type UpgradeId } from '../sim/boats.ts';
import { BoatSim } from '../sim/boat.ts';
import { kindOf } from '../sim/motors.ts';
import { fmtTime } from '../sim/race.ts';
import { WEATHER, hasDark, offered, weatherName, type WeatherId } from '../sim/weather.ts';
import { HALF_X, HALF_Z, HARBOURS, LIGHTHOUSES, REGION, REGIONS, REGION_IDS, TREASURES, WORLD_HALF, type RegionId } from '../sim/world.ts';
import type { Skill } from '../sim/ai.ts';
import { clamp } from '../sim/math.ts';
import { describe } from '../sim/route.ts';
import type { Split } from '../sim/trainer.ts';
import { speedPage } from './speeds.ts';
import { drawChart, fit, frameOf } from './chart.ts';
import { bound, coasts, drawWays, route, sailFor, say as sayCoast } from './worldChart.ts';
import { AIRFIELDS } from '../sim/world.ts';
import { jobPage } from './jobs.ts';
import { h, icon, put } from './dom.ts';
import { Globe, spotIn } from './globe.ts';
import { NEAR, type Spot } from './orb.ts';
import { GLOBE } from '../sim/earth.ts';
import { clockTime, company } from './strangers.ts';
import { commonHour } from '../net/openwater.ts';
import { show } from './units.ts';
import { gameDetails, issueUrl, type FeedbackKind } from './feedback.ts';
import { LANGS, fixed, grouped, lang, ordinal, t, txt, type Lang } from './lang.ts';

type W = WeatherId | 'dynamic';
export interface RaceSetup { format: 'match' | 'fleet'; course: 'wl' | 'tri'; laps: number; weather: WeatherId; skill: Skill;
  /** Show the fastest way; `alone` then leaves the opponents at home. */
  trainer: boolean; alone: boolean }
const weathers = (r: RegionId): [WeatherId, string][] => (Object.keys(WEATHER) as WeatherId[]).filter((k) => offered(r, k)).map((k) => [k, t(weatherName(r, k))]);
const seasons = (): [boolean, string][] => [[false, t('Bright summer')], [true, t('Dark winter')]];
const cr = (n: number) => `${grouped(n)} cr`;

/** One panel, many pages. The live sea stays visible beside (or above) it. */
const HOURS: [number, string][] = [[5.5, txt('Dawn')], [14, txt('Afternoon')], [19.5, txt('Evening')], [23, txt('Night')]];
const hours = (): [number, string][] => HOURS.map(([n, w]) => [n, t(w)]);
const fact = (k: string, v: string) => h('div', null, h('dt', null, t(k)), h('dd', null, v));
/** Water a boat needs under her, everything lowered: the depth the game grounds her at. */
const draughts: Partial<Record<BoatId, number>> = {}, draught = (id: BoatId) => `${fixed((draughts[id] ??= new BoatSim('', id).draft), 1)} m`;
const weight = (s: BoatSpec) => { const kg = s.hullMass + s.mast.mass + s.board.ballast; return kg > 2000 ? `${kg > 20000 ? grouped(Math.round(kg / 1000)) : fixed(kg / 1000, 1)} t` : `${grouped(kg > 200 ? Math.round(kg / 10) * 10 : kg)} kg`; };
const topSpeed = (s: BoatSpec, engine: number) => `${s.engine ? kindOf(s).top[engine] : TOP_KN[s.id]} kn`;
const sailArea = (s: BoatSpec) => `${grouped(Math.round(s.main.area + (s.jib?.area ?? 0) + (s.square ? s.square.area * s.square.masts.length : 0)))} m²`;
const power = (s: BoatSpec, engine: number) => `${kindOf(s).hp[engine].toLocaleString(lang())} ${t('hp')}`;
/** The figures that count in the air. */
const wings = (s: BoatSpec, engine: number) => { const k = kindOf(s), a = k.air!; return [...(a.glide ? [fact(txt('Best glide'), t('1:{n} at {v} kn', { n: a.glide, v: a.cruise })), fact(txt('Least sink'), `${fixed(a.sink!, 1)} m/s`)] : [fact(txt('Cruises at'), `${a.cruise} kn`)]), fact(txt('Top speed'), topSpeed(s, engine)), fact(txt('Takes off at'), `${a.off} kn`), fact(txt('Stalls at'), `${a.stall} kn`), fact(txt('Wingspan'), `${fixed(a.span, 1)} m`), fact(txt('Length'), `${fixed(s.hull.loa, 1)} m`), ...(a.glide ? [] : [fact(txt('Draught'), draught(s.id))]), fact(txt('Weight'), weight(s)), fact(txt('Engine'), power(s, engine)), fact(txt('Places'), String(places(s)))]; };
/** What one wants to know before choosing a boat; `engine` is the level of the engine fitted. */
export const specs = (id: BoatId, engine: number) => { const s = BOATS[id]; return h('dl.facts.specs', { 'aria-label': t('Boat data') }, ...(FLIES(id) ? wings(s, engine) : [
  fact(txt('Top speed'), topSpeed(s, engine)), fact(txt('Draught'), draught(id)), fact(txt('Length'), `${fixed(s.hull.loa, 1)} m`), fact(txt('Beam'), `${fixed(s.wingBeam ?? s.hull.beam, 1)} m`),
  fact(txt('Height'), `${fixed(airDraft(s), 1)} m`), fact(txt('Weight'), weight(s)), s.engine ? fact(txt('Engine'), power(s, engine)) : fact(txt('Sail area'), sailArea(s)), s.engine ? fact(txt('Places'), String(places(s))) : fact(txt('Crew'), String(s.crew.n))])); };
export class Menus {
  readonly root = h('div.menu');
  private readonly panel = h('section.panel');
  /** The earth in the free part of the screen, on the pages where waters are chosen; the boat has it otherwise. */
  readonly globe: Globe; private stage: 'earth' | 'boat' = 'earth'; private readonly swap = h('button.stage', { type: 'button', onclick: () => { this.stage = this.stage === 'earth' ? 'boat' : 'earth'; this.staged(); } });
  /** Where the player sailed last, for the mark on the globe. */
  here: Spot; private listed = false;
  private readonly app: App;
  page = '';
  race: RaceSetup = { format: 'match', course: 'wl', laps: 1, weather: 'fair', skill: 'club', trainer: false, alone: false };
  cruise: { weather: W; hour: number; from: string; dark?: boolean } = { weather: 'dynamic', hour: 14, from: '' };
  /** Unsent feedback survives leaving the page. */
  private readonly draft: { kind: FeedbackKind; text: string; details: boolean } = { kind: 'Problem', text: '', details: true };
  private back: () => void = () => {};
  private timer = 0;
  /** Said on the main menu once, e.g. that the host closed the room while you were elsewhere. */
  notice = '';
  private awakeLine: HTMLElement | null = null;

  constructor(app: App) {
    this.app = app; this.globe = new Globe(app.view); this.here = spotIn(app.profile.region); this.globe.onFail = () => { const p = this.page; if (p === 'explore') this.explore(); else if (p === 'race') this.raceSetup(); else if (p === 'shores') this.lobby(); else if (p === 'world') this.chart(); }; this.root.append(this.globe.root, this.panel, this.swap); this.root.hidden = true;
    addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (this.root.hidden) this.app.pause(); else this.back(); } });
  }
  private warmed = 0;
  hide() { clearTimeout(this.warmed); this.root.hidden = true; this.page = ''; document.body.classList.remove('orbit'); clearInterval(this.timer); this.globe.drop(); this.globe.hide(); this.app.panelMoved(); }
  /** Pages with the globe beside the panel. */
  private get worldly() { return ['explore', 'race', 'shores'].includes(this.page) && this.globe.works; }
  private chosen(): RegionId { return this.page === 'shores' && this.app.room ? this.app.room.rules.region : this.app.profile.region; }
  /** Earth or boat, whichever the page wants beside it. */
  private staged() {
    const on = this.worldly && this.stage === 'earth', G = this.globe; this.root.classList.toggle('globed', this.worldly); this.swap.hidden = !this.worldly || this.page === 'shores'; put(this.swap, this.stage === 'earth' ? t('Show the boat') : t('Show the globe'));
    if (!on) { if (G.on && this.page !== 'world') { G.flush(); G.hide(); } this.app.panelMoved(); return; }
    if (!G.on) G.orb.face(GLOBE[this.chosen()], 1, true); G.show({ chosen: this.chosen(), here: this.here, pick: (id) => this.pickLand(id) }); this.app.panelMoved();
  }
  /** What the page does with a landscape that was tapped; set while its row is made. */
  private pickLand: (id: RegionId) => void = () => {};
  /** The button that changes between boat and globe stands in the corner of what the panel leaves free. */
  placed() { this.swap.style.bottom = `${this.app.view.inset.bottom + 10}px`; }
  private show(page: string, title: string, back: (() => void) | null, body: (Node | null | false)[], foot: (Node | null | false)[] = [], wide = false) {
    clearInterval(this.timer);
    if (this.page !== page) this.stage = 'earth'; const same = this.page === page, held = same ? (document.activeElement as HTMLElement | null)?.dataset?.region : undefined, top = this.panel.querySelector('.body')?.scrollTop ?? 0;
    this.page = page; this.back = back ?? (() => {}); this.root.hidden = false; this.root.className = `menu ${page}${wide ? ' wide' : ''}`;
    this.panel.replaceChildren(
      h('header', null, back && h('button.icon', { type: 'button', 'aria-label': t('Back'), onclick: back }, icon('back')), h('h1', null, title), h('span.credits', null, cr(this.app.profile.credits))),
      h('div.body', null, ...body.filter(Boolean) as Node[]), ...(foot.some(Boolean) ? [h('footer', null, ...foot.filter(Boolean) as Node[])] : []));
    if (same) this.panel.querySelector('.body')!.scrollTop = top; if (held) (this.panel.querySelector(`[data-region=${held}]`) as HTMLElement | null)?.focus({ preventScroll: true });
    clearTimeout(this.warmed); this.warmed = window.setTimeout(() => this.globe.warm(), 1500);
    this.staged(); document.body.classList.toggle('orbit', page === 'world');
  }
  private pick<T extends string | number | boolean | null>(label: string, opts: [T, string][], val: T, set: (v: T) => void, off = false) {
    return h('fieldset', { disabled: off }, h('legend', null, label), h('div.seg', null, ...opts.map(([v, t]) => h('button', { type: 'button', 'aria-pressed': String(v === val), onclick: () => set(v) }, t))));
  }
  private toggle(label: string, note: string, val: boolean, set: (v: boolean) => void) {
    return h('label.toggle', null, h('span', null, h('b', null, label), h('small', null, note)), h('input', { type: 'checkbox', checked: val, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
  }
  /** Switch for the screen lock, with what the browser says about it. */
  private keepAwake(val: boolean, set: (v: boolean) => void) {
    const line = this.awakeLine = h('small', { role: 'status' }), A = this.app.awake, show = () => put(line, val ? (this.app.sailing ? awakeText(A.state) : t('Held while you sail.')) : awakeText('off'));
    show(); return h('label.toggle', null, h('span', null, h('b', null, t('Keep screen on')), line), h('input', { type: 'checkbox', checked: val, onchange: (e: Event) => { val = (e.target as HTMLInputElement).checked; set(val); show(); } }));
  }
  awakeChanged() { if (this.awakeLine?.isConnected) { const S = this.app.profile.settings; put(this.awakeLine, S.keepAwake ? (this.app.sailing ? awakeText(this.app.awake.state) : t('Held while you sail.')) : awakeText('off')); } if (this.page === 'pause') this.pause(); }
  private go = (text: string, fn: () => void, cls = 'primary') => h(`button.${cls}` as 'button', { type: 'button', onclick: fn }, text);

  // ------------------------------------------------------------ pages
  main() {
    const P = this.app.profile, b = BOATS[P.boat], R = this.app.room, S = this.app.saved, say = this.notice; this.notice = '';
    const row = (t: string, sub: string, fn: () => void, off = false) => h('button.row', { type: 'button', disabled: off, onclick: fn }, h('b', null, t), h('span', null, sub));
    const away = t('Leave your room first');
    this.show('main', 'Windward', null, [
      say ? h('p.err', { role: 'alert' }, say) : null,
      h('button.player', { type: 'button', onclick: () => this.profiles() }, h('i', { style: `background:${P.color}` }), h('b', null, P.name || t('Sailor')), h('span', null, R ? t('In a room') : t('Change player'))),
      h('div.rows', null,
        R && row(t('Back to your room {code} ({n} {n#player|players})', { code: R.code, n: R.members.length }), R.host ? t('You are the host') : t('Wait for the host to start'), () => this.lobby()),
        R && row(t('Leave room'), R.host ? t('Closes the room for everyone') : t('The others stay'), () => this.leave(() => this.main())),
        row(t('Match race'), R ? away : t('One opponent, two marks, right-of-way rules'), () => { this.race.format = 'match'; this.raceSetup(); }, !!R),
        row(t('Fleet race'), R ? away : t('Five opponents on the same line'), () => { this.race.format = 'fleet'; this.raceSetup(); }, !!R),
        !R && S && row(S.host ? t('Reopen room {code}', { code: S.code }) : t('Rejoin room {code}', { code: S.code }), S.host ? t('Open it again with the same code') : t('Go back to your friends'), () => void this.rejoin(S)),
        !R && row(t('Race friends'), t('Open a room and send the link'), () => this.friends()),
        row(t('Explore'), R ? away : t('{region}: {found} of {places} places, {barrels} of {total} barrels', { region: t(REGION.name), found: [...HARBOURS, ...LIGHTHOUSES].filter((q) => P.visited.includes(q.name)).length, places: HARBOURS.length + LIGHTHOUSES.length, barrels: TREASURES.filter((q) => P.found.includes(q.id)).length, total: TREASURES.length }), () => this.explore(), !!R),
        row(t('Boats and upgrades'), t('Sailing the {boat}', { boat: t(b.name) }), () => this.boats(() => this.main()))),
      h('div.links', null, h('button', { type: 'button', onclick: () => this.help(() => this.main()) }, t('How to sail')), h('button', { type: 'button', onclick: () => this.settings(() => this.main()) }, t('Settings')), h('button', { type: 'button', onclick: () => this.feedback(() => this.main()) }, t('Feedback')), !R && S && h('button', { type: 'button', onclick: () => { this.app.forgetRoom(); this.main(); } }, t('Forget room')))]);
    this.root.classList.toggle('room', !!R);
  }

  /** Reopens a room that a reload took away. The broker may hold the old code for a while, so the host keeps trying. */
  async rejoin(s: { code: string; host: boolean; key?: string }) {
    const stop = new AbortController(), t0 = Date.now(), note = this.busy(s.host ? t('Reopening {code}', { code: s.code }) : t('Joining {code}', { code: s.code }), s.host ? t('The matchmaking server may still hold your old room. Trying again for a minute.') : t('Your friend needs to have the game open on their screen.'), () => { stop.abort(); this.main(); });
    for (;;) {
      try { await this.app.openRoom(s.code, stop.signal, s.host, (t) => put(note, t), s.key); return; } catch (e) {
        if (stop.signal.aborted) return;
        if (!s.host || Date.now() - t0 > 75000) { this.notice = (e as Error).message; this.main(); return; }
        put(note, t('Still waiting for the server to let go of {code}. Trying again.', { code: s.code })); await new Promise((f) => setTimeout(f, 4000));
        if (stop.signal.aborted) return;
      }
    }
  }
  /** Leaving ends a room for everybody when you are its host, so that asks first. */
  private leave(back: () => void) {
    const R = this.app.room; if (!R) return this.main();
    if (!R.host) return this.app.leaveRoom();
    this.show('confirm', t('Close the room?'), back, [h('p.blurb', null, t('Room {code} closes for everyone in it. Your friends will have to be invited again.', { code: R.code }))], [this.go(t('Close room'), () => this.app.leaveRoom(), 'danger'), this.go(t('Keep room'), back, 'plain')]);
  }

  // ------------------------------------------------------------ profiles
  profiles(editing = '') {
    const A = this.app, P = A.profile, room = !!A.room, back = () => this.main();
    const name = h('input', { type: 'text', maxLength: 16, placeholder: t('Name'), autocomplete: 'off', 'aria-label': t('Name of the new profile') });
    const make = () => { try { A.profiles.create(name.value); A.applySettings(); A.showBoat(); this.profiles(); } catch (e) { put(msg, (e as Error).message); } };
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') make(); });
    const msg = h('p.err', { role: 'alert' });
    const all = A.profiles.all;
    this.show('profiles', t('Players'), back, [
      room && h('p.note', null, t('Leave your room to change player.')),
      h('ul.members.people', null, ...all.map((p) => {
        const you = p.id === P.id, edit = editing === p.id, title = h('input', { type: 'text', maxLength: 16, value: p.name, 'aria-label': t('New name') });
        const save = () => { A.profiles.rename(p.id, title.value); this.profiles(); };
        title.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
        return h('li', null, h('i', { style: `background:${p.color}` }),
          edit ? title : h('button.pick', { type: 'button', disabled: room || you, 'aria-pressed': String(you), 'aria-label': you ? t('{name}, playing', { name: p.name || t('Sailor') }) : t('Play as {name}', { name: p.name || t('Sailor') }), onclick: () => { A.switchProfile(p.id); this.profiles(); } }, h('b', null, p.name || t('Sailor')), h('small', null, you ? t('{credits}, {n} {n#race|races}, {wins} won, playing', { credits: cr(p.credits), n: p.races, wins: p.wins }) : t('{credits}, {n} {n#race|races}, {wins} won', { credits: cr(p.credits), n: p.races, wins: p.wins }))),
          edit ? h('button', { type: 'button', onclick: save }, t('Save')) : h('button', { type: 'button', disabled: room && you, onclick: () => this.profiles(p.id) }, t('Rename')),
          all.length > 1 && !edit ? h('button', { type: 'button', disabled: room, 'aria-label': t('Delete {name}', { name: p.name || t('Sailor') }), onclick: () => this.drop(p.id) }, t('Delete')) : null);
      })),
      msg,
      h('fieldset', { disabled: room || A.profiles.full }, h('legend', null, t('New player')), h('div.join', null, name, h('button.primary', { type: 'button', onclick: make }, t('Create'))), h('p.note', null, A.profiles.full ? t('This device is full of players. Delete one first.') : t('Each player has their own name, credits, boats, finds and settings. They stay on this device.'))),
      P.settings.quality !== A.quality0 ? h('p.note', null, t('The graphics setting of this player applies after a reload.')) : null]);
    if (editing) (this.panel.querySelector('.people input') as HTMLInputElement | null)?.focus();
  }
  private drop(id: string) {
    const A = this.app, p = A.profiles.all.find((q) => q.id === id)!, back = () => this.profiles();
    this.show('confirm', t('Delete {name}?', { name: p.name || t('Sailor') }), back, [h('p.blurb', null, t('Credits, boats, upgrades, finds and results of {name} are gone for good. This cannot be undone.', { name: p.name || t('Sailor') }))],
      [this.go(t('Delete'), () => { const was = id === A.profile.id; A.profiles.remove(id); if (was) { A.applySettings(); A.showBoat(); } this.profiles(); }, 'danger'), this.go(t('Keep'), back, 'plain')]);
  }

  boats(back: () => void) {
    const P = this.app.profile, s = BOATS[P.boat], up = P.upgrades[P.boat], H = s.hull;
    const f = (n: number, d = 1) => fixed(n, d), draft = f(-(s.board.yTop - s.board.span)), F = s.flight;
    this.show('boats', t('Boats'), back, [
      h('div.tabs', null, ...BOAT_IDS.map((id) => h('button', { type: 'button', 'aria-pressed': String(id === P.boat), onclick: () => { P.boat = id as BoatId; this.app.save(); this.app.showBoat(); this.boats(back); } }, t(BOATS[id].name)))),
      h('p.blurb', null, h('b', null, t(s.kind) + '. '), t(s.blurb)),
      FLIES(P.boat) ? h('dl.facts', null, ...wings(s, up.sails)) : s.engine ? h('dl.facts', null, fact(txt('Length'), `${f(H.loa)} m`), fact(txt('Beam'), `${f(H.beam)} m`), fact(txt('Engine'), power(s, up.sails)), fact(txt('Top speed'), topSpeed(s, up.sails)), fact(txt('Planes from'), `${kindOf(s).planes} kn`), fact(s.engine.drive === 'outboard' ? txt('Engine down') : txt('Draught'), draught(P.boat)), fact(txt('Weight'), weight(s)), fact(txt('Places'), String(places(s)))) : h('dl.facts', null, fact(txt('Length'), `${f(H.loa)} m`), fact(txt('Beam'), `${f(s.wingBeam ?? H.beam)} m`), fact(F ? txt('Foils reach down') : s.square ? txt('Draught') : s.board.type === 'daggerboard' ? txt('Daggerboard') : s.board.type === 'lifting' ? txt('Lifting keel') : txt('Fixed keel'), `${draft} m`), F ? fact(txt('Foil span'), `${f(F.span)} m`) : fact(txt('Ballast'), s.board.ballast ? `${s.board.ballast.toLocaleString(lang())} kg` : t('none')), fact(s.square ? txt('Sail area') : txt('Upwind sail'), sailArea(s)), F ? fact(txt('Flies at'), `${f(F.ride)} m`) : s.square ? fact(txt('Sails'), t('23 on 3 masts')) : fact(s.kite?.pole ? txt('Spinnaker') : txt('Gennaker'), s.kite ? `${Math.round(s.kite.area)} m²` : t('none')), fact(txt('Crew'), String(s.crew.n)), F ? fact(txt('Lifts off at'), `${f(F.takeoff)} kn`) : fact(txt('Hull speed'), `${f(hullSpeed(s) * 1.944)} kn`), fact(txt('Top speed'), topSpeed(s, 0)), fact(txt('Weight'), weight(s))),
      h('h2', null, t('Upgrades')),
      h('div.ups', null, ...(Object.keys(UPGRADES) as UpgradeId[]).map((u) => {
        const U = (s.square ? SHIP_UPGRADES : s.engine ? kindOf(s).upgrades : UPGRADES)[u], l = up[u], price = l < 3 ? upgradePrice(s, u, l + 1) : 0, can = P.credits >= price;
        return h('div.up', null, h('div', null, h('b', null, t(U.name)), h('span.pips', { 'aria-label': t('Level {n} of 3', { n: l }) }, ...[1, 2, 3].map((i) => h('i', { className: i <= l ? 'on' : '' }))), h('small', null, t('{level}. {effect}.', { level: t(U.levels[l]), effect: t(U.effect) }))),
          l < 3 ? h('button', { type: 'button', disabled: !can, 'aria-label': t('Fit {what} for {n} credits', { what: t(U.levels[l + 1]), n: price }), onclick: () => { P.credits -= price; up[u]++; this.app.save(); this.app.sound.good(); this.app.showBoat(); this.boats(back); } }, h('b', null, t(U.levels[l + 1])), h('span', null, cr(price))) : h('em', null, t('Top spec')));
      })),
      h('h2', null, t('Colour')),
      h('div.colors', null, ...COLORS.map((c) => h('button', { type: 'button', style: `background:${c}`, 'aria-label': t('Colour {c}', { c }), 'aria-pressed': String(c === P.color), onclick: () => { P.color = c; this.app.save(); this.app.showBoat(); this.boats(back); } })))]);
  }
  /** `list`: what is on offer here. */
  private boatRow(again: () => void, list = BOAT_IDS) { const P = this.app.profile; return h('fieldset', null, h('legend', null, t('Boat')), h('div.seg', null, ...list.map((id) => h('button', { type: 'button', 'aria-pressed': String(id === P.boat), onclick: () => { P.boat = id; this.app.save(); this.stage = 'boat'; this.globe.drop(); this.app.showBoat(); again(); } }, t(BOATS[id].name)))), specs(P.boat, P.upgrades[P.boat].sails)); }

  /** Whose map the Schlei is made from; the licence asks for it wherever it is shown. */
  private credit(id: RegionId) { return id === 'schlei' ? h('p.note.credit', null, t('Map data') + ' ', h('a', { href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener' }, '© OpenStreetMap contributors')) : null; }
  /** A look at the waters on the chart. */
  private preview() {
    if (REGION.id !== this.app.profile.region) return h('div.waters');
    const cv = h('canvas.waters', { 'aria-label': t('Chart of {region}', { region: t(REGION.name) }) });
    requestAnimationFrame(() => { const w = cv.clientWidth, hh = cv.clientHeight; if (w) drawChart(fit(cv, w, hh), w, hh, this.app.session, { x: 0, z: 0, k: Math.min(w / (2 * HALF_X), hh / (2 * HALF_Z)) }, false, this.app.profile.found); }); return cv;
  }
  /** The waters chosen, in words, with the plain list of all of them for whoever would rather not turn a globe. */
  private waters(now: RegionId, set: (v: RegionId) => void, again: () => void, off = false): (Node | null | false)[] {
    const open = this.listed || !this.globe.works, list = open && h('div.seg', null, ...REGION_IDS.map((id) => h('button', { type: 'button', 'data-region': id, 'aria-pressed': String(id === now), onclick: () => { set(id); (this.panel.querySelector(`[data-region=${id}]`) as HTMLElement | null)?.focus(); } }, t(REGIONS[id].name))));
    return [h('div.place', null, h('div', null, h('b', null, t(REGIONS[now].name)), h('p', null, t(REGIONS[now].blurb))), !off && this.globe.works && h('button.listed', { type: 'button', 'aria-expanded': String(open), onclick: () => { this.listed = !this.listed; again(); (this.panel.querySelector('.listed') as HTMLElement | null)?.focus(); } }, t('List'))), !off && list];
  }
  private regionRow(again: () => void) {
    const P = this.app.profile, G = this.globe, set = (v: RegionId) => {
      if (G.works) { this.stage = 'earth'; if (G.on) G.orb.face(GLOBE[v]); G.tell(v); } if (v === P.region) { if (!G.on) again(); return; }
      P.region = v; for (const q of [this.race, this.cruise]) if (q.weather !== 'dynamic' && !offered(v, q.weather)) q.weather = 'fair'; this.app.save();
      // Making the region takes a moment, and the earth should not stumble while it turns.
      const land = () => { this.app.showBoat(); this.cruise.from = HARBOURS[0].name; }, page = this.page; if (G.works) { G.later(() => { land(); if (this.page === page) again(); }); again(); } else { land(); again(); }
    };
    this.pickLand = set; return h('fieldset', null, h('legend', null, t('Waters')), ...this.waters(P.region, set, again), this.credit(P.region), this.preview());
  }
  /** For the host of a room: the globe on a page of its own, because the lobby needs all the space there is. */
  private roomWaters() {
    const R = this.app.room; if (!R?.host) return this.main(); const set = (v: RegionId) => { const r = R.rules; this.globe.orb.face(GLOBE[v]); this.globe.tell(v); R.setRules({ region: v, ...(r.weather !== 'dynamic' && !offered(v, r.weather) ? { weather: 'fair' as const } : {}) }); this.roomWaters(); };
    this.pickLand = set; this.show('shores', t('Waters'), () => this.lobby(), [h('fieldset', null, ...this.waters(R.rules.region, set, () => this.roomWaters())), this.credit(R.rules.region)], [this.go(t('Sail here'), () => this.lobby())]);
  }

  /** An aircraft stays at its mooring when there is a race: back to a boat that may start. */
  private grounded() { const P = this.app.profile; if (!FLIES(P.boat)) return false; P.boat = 'laser'; this.app.save(); this.app.showBoat(); return true; }

  raceSetup() {
    this.grounded();
    const r = this.race, motor = !!BOATS[this.app.profile.boat].engine, me = () => this.raceSetup(), set = <K extends keyof RaceSetup>(k: K) => (v: RaceSetup[K]) => { r[k] = v; me(); };
    this.show('race', r.format === 'match' ? t('Match race') : t('Fleet race'), () => this.main(), [
      this.boatRow(me, RACING),
      this.regionRow(me),
      this.pick(t('Course'), [['wl', t('Windward / leeward')], ['tri', t('Triangle')]], r.course, set('course')),
      this.pick(t('Laps'), [[1, '1'], [2, '2'], [3, '3']], r.laps, set('laps')),
      this.pick(t('Weather'), weathers(this.app.profile.region), r.weather, set('weather')),
      !motor && this.toggle(t('Trainer'), t('A yellow line shows the fastest way through the wind of this race, and you see how much time you lose. No prize money.'), r.trainer, set('trainer')),
      this.pick<Skill | 'none'>(t('Opponents'), [...(r.trainer && !motor ? [['none', t('None')] as ['none', string]] : []), ['club', t('Club')], ['national', t('National')], ['olympic', t('Olympic')]], r.trainer && r.alone && !motor ? 'none' : r.skill, (v) => { r.alone = v === 'none'; if (v !== 'none') r.skill = v; me(); }),
      h('p.note', null, motor ? (r.format === 'match' ? t('Leave marks to starboard. Whoever has the other to starboard gives way, and so does whoever overtakes. Fouls cost a 360° turn.') : t('Leave marks to port. Whoever has the other to starboard gives way, and so does whoever overtakes. Fouls cost a 360° turn.')) : r.format === 'match' ? t('Leave marks to starboard. Port gives way to starboard, windward gives way to leeward. Fouls cost a 360° spin.') : t('Leave marks to port. Port gives way to starboard, windward gives way to leeward. Fouls cost a 360° spin.')),
      !!BOATS[this.app.profile.boat].square && h('p.note', null, t('Ships race out and home across the wind, on a longer line. A foul adds a minute to the time instead.'))],
      [this.go(t('Go to the start'), () => this.app.startRace(r))]);
  }

  explore() {
    const c = this.cruise, P = this.app.profile, me = () => this.explore(); const wheels = WHEELS(P.boat), all: readonly { name: string }[] = wheels ? AIRFIELDS : HARBOURS; if (!all.some((q) => q.name === c.from)) c.from = all[0].name; const wait = REGION.id !== P.region;
    const ports = wheels ? AIRFIELDS : HARBOURS.filter((x, i) => i === 0 || P.visited.includes(x.name));
    this.show('explore', t('Explore'), () => this.main(), [
      this.regionRow(me),
      this.boatRow(me),
      this.pick(t('Leave from'), wait ? [['', '…']] : ports.map((x) => [x.name, x.name] as [string, string]), wait ? '' : c.from, (v) => { c.from = v; me(); }, wait),
      P.settings.openWater === null ? null : this.toggle(t('Sail among other players'), t('Your name and your device\u2019s internet address become visible to them'), P.settings.openWater, (v) => { P.settings.openWater = v; this.app.save(); me(); }),
      ...(P.settings.openWater ? [h('p.note', null, t('Weather and time of day are the same for everyone here. It is {time} now, and the weather changes.', { time: clockTime(commonHour(P.region, Date.now())) }))] : [
        this.pick<W>(t('Weather'), [['dynamic', t('Changing')], ...weathers(P.region)], c.weather, (v) => { c.weather = v; me(); }),
        hasDark(P.region) ? this.pick<boolean>(t('Season'), seasons(), !!c.dark, (v) => { c.dark = v; me(); }) : null,
        this.pick(t('Time of day'), hours(), c.hour, (v) => { c.hour = v; me(); })]),
      h('p.note', null, wheels ? t('Fly past the lighthouses and land on the other airfields for credits.') : t('Pick up drifting barrels, round the lighthouses and visit harbours for credits. Harbours you reach become places to leave from.'))],
      [this.go(wheels ? t('To the airfield') : t('Cast off'), () => { this.globe.flush(); this.ask(me, () => this.app.startCruise(c)); })]);
  }
  /** Once per player, before the first trip: nothing is connected unless the answer is yes. */
  private ask(back: () => void, on: () => void) {
    const S = this.app.profile.settings; if (S.openWater !== null || this.app.room) { on(); return; }
    const say = (v: boolean) => { S.openWater = v; this.app.save(); on(); if (v) this.app.hud.toast(t('Weather and time of day are now the same for everyone')); };
    this.show('confirm', t('Other players'), back, [h('p.blurb', null, t('Sail among other players? Your name and your device\u2019s internet address become visible to them.')), h('p.note', null, t('You can change this in Settings at any time.'))], [this.go(t('Yes'), () => say(true), 'plain'), this.go(t('No'), () => say(false), 'plain')]);
  }

  friends(err = '', code = '') {
    const P = this.app.profile, name = h('input', { type: 'text', value: P.name, maxLength: 16, placeholder: t('Your name'), autocomplete: 'nickname', 'aria-label': t('Your name') });
    const inp = h('input.code', { type: 'text', value: code, maxLength: 5, placeholder: t('CODE'), autocapitalize: 'characters', autocomplete: 'off', spellcheck: false, 'aria-label': t('Room code') });
    const msg = h('p.err', { role: 'alert' }, err);
    const go = async (c: string | null) => { P.name = name.value.trim().slice(0, 16) || t('Sailor'); this.app.save(); if (c !== null && c.length < 5) { put(msg, t('Room codes have five characters.')); return; } const stop = new AbortController(); const note = this.busy(c ? t('Joining {code}', { code: c }) : t('Opening a room'), c ? t('Your friend needs to have the game open on their screen.') : '', () => stop.abort()); try { await this.app.openRoom(c, stop.signal, c === null, (m) => put(note, m)); } catch (e) { this.friends((e as Error).message, c ?? ''); } };
    const join = h('button.primary', { type: 'button', onclick: () => go(cleanCode(inp.value)) }, t('Join'));
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') join.click(); });
    const create = h('fieldset', null, h('legend', null, t('Start a room')), h('button.primary', { type: 'button', onclick: () => go(null) }, t('Create room')));
    const joinBox = h('fieldset', null, h('legend', null, t('Join a friend')), h('div.join', null, inp, join));
    this.show('friends', t('Race friends'), () => this.main(), [h('fieldset', null, h('legend', null, t('Name')), name), msg, ...(code ? [joinBox, create] : [create, joinBox]), h('p.note', null, t('Up to {n} sailors. Devices connect directly to each other once the room is open.', { n: MAX_PLAYERS }))]);
  }
  private busy(title: string, note: string, cancel: () => void) { const n = h('p.note', { role: 'status' }, note); this.show('busy', title, null, [h('div.spinner'), n], [this.go(t('Cancel'), cancel, 'plain')]); return n; }

  lobby() {
    const R = this.app.room; if (!R) return this.main();
    const r = R.rules, P = this.app.profile, ids = r.mode === 'race' ? RACING : BOAT_IDS; if (r.mode === 'race' && FLIES(R.me.boat)) { if (!FLIES(P.boat) || this.grounded()) R.setMe({ boat: P.boat, up: P.upgrades[P.boat] }); }
    const link = this.app.inviteLink(), local = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|\.local$/.test(location.hostname);
    const out = h('input', { type: 'text', readOnly: true, value: link, 'aria-label': t('Invite link'), onclick: (e: Event) => (e.target as HTMLInputElement).select() });
    const share = h('button.primary', { type: 'button', onclick: async () => {
      if (navigator.share) { try { await navigator.share({ title: 'Windward', text: t('Race me in Windward. Room {code}', { code: R.code }), url: link }); } catch { /* cancelled */ } return; }
      try { await navigator.clipboard.writeText(link); } catch { out.select(); document.execCommand('copy'); } put(share, t('Link copied'));
    } }, 'share' in navigator ? t('Send invite') : t('Copy link'));
    const set = <K extends keyof typeof r>(k: K) => (v: (typeof r)[K]) => R.setRules({ [k]: v } as Partial<typeof r>);
    const waiting = R.members.filter((m) => !m.ready && m.id !== R.members[0]?.id).length;
    const idle = r.mode === 'race' && !R.racers, data = (id: BoatId) => specs(id, r.oneDesign ? 0 : P.upgrades[id].sails);
    this.show('lobby', t('Room {code}', { code: R.code }), () => this.main(), [
      h('fieldset', null, h('legend', null, t('Invite')), h('div.join', null, out, share), local && h('p.note', null, location.hostname === 'localhost' || location.hostname.startsWith('127.') ? t('This link only works on this computer. Open the game on its network or public address to invite others.') : t('This link only works for people on the same Wi-Fi.'))),
      h('ul.members', null, ...R.members.map((m, i) => h('li', null, h('i', { style: `background:${m.color}` }), h('b', null, m.id === R.me.id ? t('{name} (you)', { name: m.name }) : m.name), h('span', null, r.mode === 'cruise' && m.with ? t('with {name}', { name: R.members.find((q) => q.id === m.with)?.name ?? '' }) : r.mode === 'race' && !inRace(m, r.boat) ? t('{boat}, watching', { boat: t(BOATS[r.boat ?? m.boat].name) }) : t(BOATS[r.boat ?? m.boat].name)), h('em', null, i === 0 ? t('Host') : m.ready ? t('Ready') : t('Not ready'))))),
      R.host && R.door ? h('p.note', { role: 'status' }, R.door) : null,
      r.mode === 'cruise' && r.share ? this.aboard() : null,
      !r.boat && !(r.mode === 'cruise' && R.me.with) ? h('fieldset', null, h('legend', null, t('Your boat')), h('div.seg', null, ...ids.map((id) => h('button', { type: 'button', 'aria-pressed': String(id === P.boat), onclick: () => { P.boat = id; this.app.save(); this.app.showBoat(); R.setMe({ boat: id, up: P.upgrades[id] }); this.lobby(); } }, t(BOATS[id].name)))), data(P.boat)) : null,
      r.mode === 'race' && BOATS[r.boat ?? R.me.boat].engine ? this.pick(t('In your motor boat'), [[false, t('Race')], [true, t('Only watch')]], !!R.me.watch, (v) => { R.setMe({ watch: v || undefined }); this.lobby(); }) : null,
      r.mode === 'race' && (!r.boat || BOATS[r.boat].engine) ? h('p.note', null, r.boat ? t('Between motor boats, whoever has the other to starboard gives way, and so does whoever overtakes. Fouls cost a 360° turn.') : t('Motor boats can race too, or only come along to watch. Power gives way to sail.')) : null,
      this.pick(t('Mode'), [['race', t('Race')], ['cruise', t('Sail together')]], r.mode, (v) => R.setRules({ mode: v, ...(v === 'race' && r.boat && FLIES(r.boat) ? { boat: null } : {}) }), !R.host),
      h('fieldset', null, h('legend', null, t('Waters')), ...this.waters(r.region, (v) => { R.setRules({ region: v, ...(r.weather !== 'dynamic' && !offered(v, r.weather) ? { weather: 'fair' as const } : {}) }); }, () => this.lobby(), !R.host), R.host && this.globe.works && h('button.plain', { type: 'button', onclick: () => this.roomWaters() }, t('Choose on the globe'))), R.waters !== r.region ? h('p.note', null, t('Somebody here has an older version without {region}, so you all sail here instead: {other}.', { region: t(REGIONS[r.region].name), other: t(REGIONS[R.waters].name) })) : null, this.credit(R.waters),
      this.pick<BoatId | null>(t('Class'), [[null, t('Any boat')], ...ids.map((id) => [id, t(BOATS[id].name)] as [BoatId, string])], r.boat, set('boat'), !R.host), r.boat && data(r.boat), r.mode === 'cruise' && [r.boat, ...R.members.map((m) => m.boat)].some((b) => b && !R.known(b)) ? h('p.note', null, t('Somebody here has an older version, sees another boat in place of your aircraft and cannot fly along.')) : null,
      this.pick(t('Equipment'), [['yes', t('One design')], ['no', t('Own upgrades')]], r.oneDesign ? 'yes' : 'no', (v) => R.setRules({ oneDesign: v === 'yes' }), !R.host),
      r.mode === 'race' ? this.pick(t('Course'), [['wl', t('Windward / leeward')], ['tri', t('Triangle')]], r.course, set('course'), !R.host) : null,
      r.mode === 'race' ? this.pick(t('Laps'), [[1, '1'], [2, '2'], [3, '3']], r.laps, set('laps'), !R.host) : null,
      this.pick<W>(t('Weather'), r.mode === 'cruise' ? [['dynamic', t('Changing')], ...weathers(r.region)] : weathers(r.region), r.weather, set('weather'), !R.host),
      r.mode === 'cruise' && hasDark(R.waters) ? this.pick<boolean>(t('Season'), seasons(), !!r.dark, (v) => R.setRules({ dark: v }), !R.host) : null,
      h('div.links', null, h('button', { type: 'button', onclick: () => this.leave(() => this.lobby()) }, t('Leave room')))],
      [R.host ? h('button.primary', { type: 'button', disabled: R.members.length < 2 || idle, onclick: () => this.app.hostStart() }, R.members.length < 2 ? t('Waiting for a friend') : idle ? t('Somebody has to race') : waiting ? t('Start ({n} not ready)', { n: waiting }) : t('Start')) : h('button.primary', { type: 'button', 'aria-pressed': String(R.me.ready), onclick: () => { R.setMe({ ready: !R.me.ready }); this.lobby(); } }, R.me.ready ? t('Ready. Waiting for the host') : t('I am ready'))]);
  }

  /** Own boat, or a place on somebody else's. */
  private aboard() {
    const R = this.app.room!, r = R.rules, crew = (id: string) => R.members.filter((m) => m.with === id), mine = crew(R.me.id), set = (id: string | undefined) => () => { R.setMe({ with: id }); this.lobby(); };
    const row = (id: string | undefined, name: string, note: string, off = false) => h('button', { type: 'button', disabled: off, 'aria-pressed': String(R.me.with === id), onclick: set(id) }, h('b', null, name), h('small', null, note));
    return h('fieldset', null, h('legend', null, t('Sail on')), h('div.seg.aboard', null, row(undefined, t('Own boat'), mine.length ? t('with {name}', { name: mine.map((m) => m.name).join(', ') }) : t(BOATS[r.boat ?? R.me.boat].name)),
      ...R.members.filter((m) => m.id !== R.me.id && m.share && !m.with).map((m) => { const s = BOATS[r.boat ?? m.boat], n = places(s) - 1 - crew(m.id).length, on = R.me.with === m.id; return row(m.id, t('With {name}', { name: m.name }), n > 0 ? t('{boat}, {n} {n#place|places} free', { boat: t(s.name), n }) : places(s) < 2 ? t('{boat}, room for one', { boat: t(s.name) }) : t('{boat}, full', { boat: t(s.name) }), n < 1 && !on); })),
      mine.length ? h('p.note', null, t('If you sail with somebody else, your crew get boats of their own.')) : null);
  }

  /** The 3 km course against the clock. */
  speeds(back: () => void) { this.show('speeds', t('3 km speed course'), back, speedPage(this.app.session, this.app.profile, () => this.speeds(back), () => this.app.resume())); }
  pause() {
    const s = this.app.session, net = !!s.cfg.room;
    this.show('pause', net ? t('Menu') : t('Paused'), () => this.app.resume(), [h('div.rows', null,
      h('button.row', { type: 'button', onclick: () => this.app.resume() }, h('b', null, t('Keep sailing'))),
      s.deals && this.jobRow(() => this.pause()),
      s.race && !net ? h('button.row', { type: 'button', onclick: () => this.app.again() }, h('b', null, t('Restart race'))) : null,
      h('button.row', { type: 'button', 'aria-pressed': String(this.app.profile.settings.keepAwake), onclick: () => { const S = this.app.profile.settings; S.keepAwake = !S.keepAwake; this.app.save(); this.app.applySettings(); this.pause(); } }, h('b', null, this.app.profile.settings.keepAwake ? t('Keep screen on: on') : t('Keep screen on: off')), h('span', null, this.app.profile.settings.keepAwake ? awakeText(this.app.awake.state) : awakeText('off'))),
      s.trial ? h('button.row', { type: 'button', onclick: () => this.speeds(() => this.pause()) }, h('b', null, t('3 km speed course')), h('span', null, s.trial.on ? t('Switched on') : t('Against the clock and the record of 1934'))) : null,
      h('button.row', { type: 'button', onclick: () => this.help(() => this.pause()) }, h('b', null, t('How to sail'))),
      h('button.row', { type: 'button', onclick: () => this.settings(() => this.pause()) }, h('b', null, t('Settings'))),
      h('button.row', { type: 'button', onclick: () => this.feedback(() => this.pause()) }, h('b', null, t('Send feedback'))),
      h('button.row', { type: 'button', onclick: () => this.app.quit() }, h('b', null, net ? (this.app.room?.host ? t('Back to the lobby') : t('Leave the room')) : s.race ? t('Retire from the race') : t('Back to shore'))))]);
  }

  private jobRow(back: () => void) { const d = this.app.session.deals!; return h('button.row', { type: 'button', onclick: () => this.job(back) }, h('b', null, t('Missions')), h('span', null, d.on ? d.next.text : t('Packages from the air, and nobody needs to know'))); }
  /** The page about missions once more: the host of the room has changed something. */
  rejob: () => void = () => {};
  private job(back: () => void) {
    this.rejob = () => this.job(back); const s = this.app.session, S = this.app.profile.settings, q = jobPage(s, { guard: S.guard, setGuard: (v) => { S.guard = v; this.app.save(); const R = this.app.room; if (R) R.setRules({ guard: v }); this.job(back); }, pick: (l, a, v, f, off) => this.pick(l, a, v, f, off), aim: S.aim, setAim: (v) => { S.aim = v; this.app.save(); }, begin: () => { this.app.resume(); s.deals!.start(); }, stop: () => { this.app.resume(); s.deals!.end(); }, toggle: (a, b, v, f) => this.toggle(a, b, v, f) });
    this.show('job', t('Missions'), back, q.body, [q.foot && this.go(q.foot.label, q.foot.go)]);
  }

  harbour(name: string) {
    this.app.berthed(); const near = (v: number) => { const d = Math.abs(v - this.app.hour) % 24; return Math.min(d, 24 - d); }, now = HOURS.reduce((a, b) => (near(b[0]) < near(a[0]) ? b : a))[0];
    this.show('harbour', name, () => this.app.resume(), [h('p.blurb', null, this.app.session.meet ? t('Change boats or fit new gear here.') : t('Change boats or fit new gear here, or wait for another time of day.')), h('div.rows', null,
      h('button.row', { type: 'button', onclick: () => this.boats(() => this.harbour(name)) }, h('b', null, t('Boats and upgrades')), h('span', null, t('Sailing the {boat}', { boat: t(BOATS[this.app.profile.boat].name) }))), this.app.session.deals && this.jobRow(() => this.harbour(name))),
      this.app.session.meet ? h('p.note', null, t('The time of day is the same for everyone among other players.')) : this.pick(t('Time of day'), hours(), now, (v) => { this.app.berthed(v); this.harbour(name); })],
      [this.go(t('Cast off'), () => this.app.castOff()), this.go(t('Back on board'), () => this.app.resume(), 'plain')]);
  }

  results() {
    const s = this.app.session, net = !!s.cfg.room, list = h('ol.results'), place = s.place, reward = this.app.lastReward;
    const fill = () => { const r = s.results(), t0 = r[0]?.time ?? null; list.replaceChildren(...r.map((q) => h('li', { className: q.me ? 'me' : '' }, h('b', null, q.name), h('span', null, q.time === null ? t('racing') : q.time === t0 ? fmtTime(q.time) : `+${fmtTime(q.time - (t0 ?? 0))}`)))); };
    const title = place === 1 ? t('You won') : t('{place} place', { place: ordinal(place) });
    this.show('results', s.tutor && s.results().length < 2 ? t('Finished') : title, () => this.app.resume(), s.tutor ? [s.results().length > 1 && list, this.splits(s.tutor.trainer.splits()), h('p.note', null, t('The perfect run crosses the line at full speed with the gun and has no other boats in its way. Races with the trainer pay no prize money.'))] : [list, h('p.note', null, t('{n} prize money added.', { n: cr(reward) }))],
      net ? [this.app.room?.host ? this.go(t('Back to the lobby'), () => this.app.quit()) : h('p.note', null, t('The host will open the lobby for the next race.'))] : [this.go(t('Race again'), () => this.app.again()), this.go(t('Done'), () => this.app.quit(), 'plain')]);
    fill(); this.timer = window.setInterval(fill, 700);
  }

  /** Where the time went: every leg against the perfect run. */
  private splits(l: Split[]) {
    if (!l.length) return h('p.note', null, t('The trainer could not work out a perfect run for this race.')); const s = (n: number) => Math.round(n), row = (name: string, took: number, best: number) => h('tr', null, h('th', null, name), h('td', null, fmtTime(took)), h('td', null, fmtTime(best)), h('td', null, `${s(took - best) < 0 ? '−' : '+'}${Math.abs(s(took - best))} s`));
    return h('table.splits', null, h('thead', null, h('tr', null, h('th', null, t('Time to')), h('th', null, t('You')), h('th', null, t('Perfect')), h('th', null, t('Lost')))), h('tbody', null, ...l.map((q) => row(t(q.name), q.took, q.best)), row(t('Whole race'), l.reduce((a, q) => a + q.took, 0), l.reduce((a, q) => a + q.best, 0))));
  }

  settings(back: () => void) {
    const S = this.app.profile.settings, set = <K extends keyof typeof S>(k: K, v: (typeof S)[K]) => { S[k] = v; this.app.save(); this.app.applySettings(); };
    this.show('settings', t('Settings'), back, [
      this.pick<Lang>('Language / Sprache', LANGS, lang(), (v) => { set('lang', v); this.settings(back); }),
      this.toggle(t('Trim hints'), t('Shows the target sheet position and advice'), S.trimHints, (v) => set('trimHints', v)),
      this.toggle(t('Race guide'), t('Arrows on the water show the way round the marks'), S.guide, (v) => set('guide', v)),
      this.toggle(t('Automatic sail trim'), t('The crew handles the sheets'), S.autoTrim, (v) => set('autoTrim', v)),
      this.toggle(t('Automatic hiking'), t('The crew moves to keep the boat flat'), S.autoHike, (v) => set('autoHike', v)),
      this.pick(t('Steering'), [['simple', t('Simple')], ['real', t('Real rudder')]], S.steering, (v) => { set('steering', v); this.settings(back); }),
      h('p.note', null, S.steering === 'real' ? t('Laser, Moth, 49er, J/70 and Dragon: you hold the tiller. Push it right and the boat turns left. Comfortina, Swan, AC75, Coach RIB and Motor Yacht 80: you turn the wheel. Jetski: you turn the handlebar. Aircraft: the stick moves the ailerons and the elevator, and the rudder gets pedals of its own.') : t('The boat turns the way you push. Aircraft bank and climb as you ask and level out by themselves.')),
      this.toggle(t('Up means up'), t('Aircraft: push the stick up to climb, instead of pulling it down'), S.upIsUp, (v) => set('upIsUp', v)),
      this.toggle(t('Variometer tone'), t('Motor glider: beeps when the air lifts you, hums when it sinks'), S.vario, (v) => set('vario', v)),
      this.toggle(t('Helm stays put'), t('The helm does not centre when you let go'), S.holdHelm, (v) => set('holdHelm', v)),
      this.keepAwake(S.keepAwake, (v) => set('keepAwake', v)),
      this.toggle(t('Sound'), t('Wind, water, sails, engines and signals'), S.sound, (v) => set('sound', v)),
      audioSession() && navigator.maxTouchPoints > 0 && this.toggle(t('Sound in silent mode'), t('Plays although the iPhone is muted. Music from other apps stops.'), S.loud, (v) => set('loud', v)),
      this.toggle(t('VHF radio'), t('Talk to friends in a room: hold the key and speak'), S.radio, (v) => set('radio', v)),
      this.pick(t('Radio volume'), [[0, t('Off')], [1, t('Low')], [2, t('Mid')], [3, t('High')]], S.radioVolume, (v) => { set('radioVolume', v); this.settings(back); }),
      this.toggle(t('Sail among other players'), this.app.sailing && this.app.session.cfg.mode === 'cruise' && !this.app.room && !this.app.session.meet ? t('When exploring, from the next time you cast off. Your name and your device\u2019s internet address become visible to them.') : t('When exploring. Your name and your device\u2019s internet address become visible to them.'), !!S.openWater, (v) => set('openWater', v)),
      this.pick(t('Graphics (applies after reload)'), [['auto', t('Automatic')], ['low', t('Low')], ['high', t('High')]], S.quality, (v) => { set('quality', v); this.settings(back); })]);
  }

  feedback(back: () => void) {
    const D = this.draft, details = gameDetails(this.app.session, this.app.profile, this.app.sailing, this.app.sound.report, this.app.hud.helmReport);
    const text = h('textarea', { value: D.text, rows: 5, maxLength: 2000, placeholder: D.kind === 'Problem' ? t('What happened, and what did you expect?') : D.kind === 'Idea' ? t('What would make the game better?') : t('What is on your mind?'), 'aria-label': t('Your feedback') });
    const send = this.go(t('Continue on GitHub'), () => { window.open(issueUrl(D.kind, D.text, D.details ? details : []), '_blank', 'noopener'); });
    const list = h('ul.details', { hidden: !D.details }, ...details.map((d) => h('li', null, d)));
    send.disabled = !D.text.trim();
    text.addEventListener('input', () => { D.text = text.value; send.disabled = !D.text.trim(); });
    this.show('feedback', t('Feedback'), back, [
      this.pick<FeedbackKind>(t('What is it about?'), [['Problem', t('Problem')], ['Idea', t('Idea')], ['Other', t('Other')]], D.kind, (v) => { D.kind = v; this.feedback(back); }),
      text,
      this.toggle(t('Include game details'), t('Helps to find the cause'), D.details, (v) => { D.details = v; list.hidden = !v; }), list,
      h('p.note', null, t('GitHub opens with your text filled in. Sign in there and submit it. Feedback is public.'))], [send]);
  }

  help(back: () => void) {
    const kb = matchMedia('(hover: hover)').matches, dt = (a: string, b: string) => h('div', null, h('dt', null, a), h('dd', null, b));
    this.show('help', t('How to sail'), back, [
      h('p', null, this.app.profile.settings.steering === 'real' ? t('You steer with the real rudder. A tiller works backwards: push it away from the side you want to turn to. A wheel turns the way you want to go.') : t('The boat turns the way you push the steering pad. For a real tiller or wheel, choose Real rudder in Settings.')),
      h('p', null, t('The dial is your boat seen from above. The magenta arrow is the true wind; the shaded wedge is where no boat can sail. To go upwind, sail along one edge of the wedge, then tack through it to the other.')),
      h('p', null, t('Tap speed, wind, heading, depth or a distance to change its unit.')),
      h('p', null, t('Pull the sheet in until the sail stops flapping, then stop. Bear away: ease. Head up: pull in. The scale near the top of the screen shows your sheet as a black line and the best position as a coloured band: keep the line inside the band.')),
      h('p', null, t('The ribbons on the sails show the wind. When all of them stream aft, the trim is right. If the ones on the windward side flutter, pull in or bear away. If the ones on the leeward side drop, ease or head up. The arrow at the masthead points to where the wind comes from as you feel it on board.')),
      h('p', null, t('When a gust heels the boat, ease the sheet or steer towards the wind. In a dinghy, too much heel means a swim: tap the large button to ease the sheet, climb onto the board and pull her up, then step in.')),
      h('p', null, t('The board or keel stops the boat sliding sideways. Keep it down upwind. In dinghies raise it when running to cut drag, but bring it down before you gybe or head up. The J/70 is less stiff with its keel up.')),
      h('p', null, REGION.id === 'caribbean' ? t('Watch the depth in the instruments: it turns yellow when the water under your keel or board gets thin, and red just before you touch. Keep to the waterways between the buoys. Coming in from sea, leave green cans to port (left) and red cones to starboard (right), and the other way round going out. In Europe the colours are swapped.') : t('Watch the depth in the instruments: it turns yellow when the water under your keel or board gets thin, and red just before you touch. Keep to the waterways between the buoys. Coming in from sea, leave red cans to port (left) and green cones to starboard (right), and the other way round going out. In the Caribbean the colours are swapped.')),
      h('p', null, t('The Moth and the AC75 fly on foils. Sail across the wind with the sheet in the band until the hull lifts, then head up or bear away in wide, smooth turns. The foils hold their own height. If she drops, go back across the wind and build speed again.')),
      h('p', null, t('The Coach RIB has a throttle in place of the sheet. Push it up to go ahead, pull it down to go astern; in the middle the engine is out of gear. Give her enough to climb over her own bow wave, then ease off once she planes. The engine is also the rudder: without throttle or speed she hardly turns, and in a hard turn at full speed the propeller loses its grip. Slow down for waves.')),
      h('p', null, t('The Motor Yacht 80 weighs 62 tonnes: start your turns early and count on 130 metres to stop. At a crawl the wheel works both engines and the bow thruster, so she turns on the spot; take the way off her, turn, then ease her in. She stands 7.5 metres above the water, so some bridges have to open for her.')),
      h('p', null, t('The Jetski steers with the jet of water alone: close the throttle and she runs straight on. Pull the lever down and a bucket turns the jet forward, which brakes. She leans into her turns by herself; full bar at full throttle in rough water can throw you off. Then swim to the stern, roll her upright and climb back on with the large button.')),
      h('p', null, t('The Seaplane takes off from water. Set half flaps, point her into the wind and push the lever right up. At 60 knots pull the stick down a little: like a real one, down lifts the nose. In the air, sideways banks and turns, and let go she levels out. Flaps up once you have height, and Hold keeps heading and height.')),
      h('p', null, t('To land, look for a kilometre of open water, best into the wind. Close the throttle, set full flaps and come down at about 60 knots. Just above the water, raise the nose a little and let her settle. If the horn sounds she is about to stall: stick up, more power. Taxi slowly, make fast like any boat, and keep clear of trees, bridges and masts.')),
      h('p', null, t('The Racing Seaplane 1934 has no flaps and needs well over a kilometre of smooth water. Push the lever right up, keep her straight, and at 105 knots ease the stick down until she comes off. Skin and floats are the radiator: idling or climbing slowly at full power, the engine soon boils. The arc on the horizon shows how hot it is.')),
      h('p', null, t('At 380 knots she covers 200 metres a second. Begin a turn a kilometre before the land, and do not pull harder than you can see: beyond four and a half times your weight the picture goes grey. For landing, close the throttle early, come over the water at about 120 knots and hold her off until she sits down. Waves over half a metre can break the floats.')),
      h('p', null, t('The Motor Glider starts from the grass of an airfield, green on the chart. Push the lever up and keep her straight: at 45 knots she flies. When you are high enough, tap the engine button twice, to stop it and to fold it in, and fold the wheel in. From then on the lever works the airbrakes.')),
      h('p', null, t('Without the engine she loses a good half metre a second and goes 45 metres ahead for each one down. To stay up, find air that rises faster: under the heaped clouds by day, above all over land, where you circle; and along slopes that the wind blows against, where you go to and fro. Beeps and a green arc mean up, the hum and a red arc mean down. At night and in rain there is nothing under the clouds.')),
      h('p', null, t('The green line on the chart is as far as she gets without the engine. To land, put the wheel out, line up with an airfield into the wind at about 55 knots and hold the slope with the airbrakes. If it does not work out, extend and start the engine in good time, or land in a meadow: from there you are taken back.')),
      h('p', null, t('In a race, tap the chart in the corner to see the way round the course: where to tack or gybe, which side to leave each mark on, and which mark comes after. On the water the next mark stands in a magenta light, with an arrow that shows which way to turn round it. The Guide button draws the whole way on the water, with a big arrow for where to steer and a call before each tack or gybe.')),
      h('p', null, t('Switch on the Trainer when you set up a race to see the fastest way this boat could sail from here to the finish. It knows every shift and gust still to come, and what land does to the wind. Follow the yellow line. Under the big arrow you read where to tack or gybe and why; below the clock stand your speed and your angle to the wind next to the best ones, and the seconds lost against a perfect run. After the finish you see where the time went. Other boats are not part of the reckoning: give way when you have to. You can also sail with no opponents at all.')),
      h('p', null, t('Turn too slowly through a tack and you stop in irons: ease the sheet and hold the helm over until the bow falls off.')),
      h('p', null, t('In a room with friends you have a VHF radio. Hold the key while you speak and let go to listen: only one can talk at a time. Tap its display to change the channel or the volume, or to send a short call without speaking. Nothing is sent unless you hold the key.')),
      h('p', null, t('For a mission, open the menu while exploring and tap Missions. The arrow points to what comes next. In a plane, throw the packages from low down: from 60 metres they land within a hundred metres ahead, from higher up the wind carries them off. On the water, stop beside a package to lift it out, and at the cove to hand it over. The eye fills up while the coastguard gets suspicious; when it flashes blue, they are after you.')),
      h('p', null, t('Exploring on a keelboat, you can leave the helm: tap On board and choose a place, or Walk about. Your crew holds the course. Push the stick the way you want to go, drag to look around, and stop at a free place to take it.')),
      h('p', null, t('With friends, choose Sail together in the lobby, then Own boat or a place on somebody else’s. One steers, one has the sheets, and with three the headsail gets its own hand; on the biggest boats two can steer. Ask for a place that is taken and its holder hands it over with one tap: you change places. Whatever nobody holds, the skipper works, or the crew. If the skipper leaves the room, the boat passes to somebody on board.')),
      kb ? h('dl.keys', null, dt('A / D', this.app.profile.settings.steering === 'real' ? t('tiller or wheel left / right') : t('steer')), dt('W / S', t('ease / pull in sheet; motor boats: more / less throttle')), dt(t('Arrows'), t('aircraft: stick, down lifts the nose')), dt('F', t('seaplane: flaps; motor glider: airbrakes')), dt('N / J', t('motor glider: engine / wheel')), dt('Q / E', t('aircraft with the real rudder: pedals')), dt('R / F', t('board up / down')), dt('Q / E', t('weight in / out')), dt('G', t('gennaker or spinnaker')), dt('O / I', t('missions: throw a package / lights')), dt('X', t('flatten sails')), dt('V', t('reef')), dt('T', t('auto trim')), dt('H', t('hold course')), dt('N', t('engine or paddle ahead; motor boats: neutral')), dt('J', t('astern')), dt('K', t('moor / cast off')), dt(t('Space'), t('right the boat')), dt('C', t('camera')), dt('M', t('chart, with the way round the race course')), dt('L', t('racing: guide on the water')), dt('B', t('hold to talk on the radio')), dt('P', t('places on board, then a number')), dt('L', t('exploring: leave your place and walk')), dt(t('Arrows'), t('walk, when not at the helm')), dt('Y / U', t('hand over your place / keep it')), dt(t('Drag'), t('look around'))) : h('p', null, t('Drag on the water to look around: the picture follows your finger, so pull down to see the top of the mast. Pinch to zoom.'))]);
  }

  /** Who is about, real players and computer boats kept apart. */
  private players() {
    const s = this.app.session, M = s.meet; if (!M) { this.chart(); return; } const list = h('div.rows'); let key = '';
    const far = (x: number, z: number) => show(this.app.profile.settings.units, 'dist', Math.hypot(x - s.player.x, z - s.player.z));
    const draw = () => {
      const all = M.everyone, k = all.map((q) => q.id + q.hidden + q.name).join() + s.cruisers.length; if (k === key) return; key = k;
      list.replaceChildren(...all.map((q) => h('button.row', { type: 'button', onclick: () => { M.hide(q.id, !q.hidden); draw(); } }, h('b', null, h('i.swatch', { style: `background:${q.color}` }), q.name), h('span', null, q.hidden ? t('Hidden. Tap to show again.') : t('{boat}. Tap to hide this player.', { boat: t(BOATS[q.boat].name) })))),
        ...s.cruisers.map((c) => h('div.row.quiet', null, h('b', null, s.names.get(c.b.id) ?? ''), h('span', null, t('Computer, {boat}, {dist} away', { boat: t(BOATS[c.b.spec.id].name), dist: far(c.b.x, c.b.z) })))));
    };
    draw(); this.show('players', t('On the water'), () => this.chart(), [h('p.note', null, company(M)), list]); this.timer = window.setInterval(draw, 1000);
  }
  chart() {
    const s = this.app.session, cv = h('canvas.bigchart', { 'aria-label': t('Chart. Tap to set a waypoint.') });
    const p = s.player, f = { x: p.x, z: p.z, k: 0 }, pts = new Map<number, [number, number]>(); let moved = 0, span = 0, pull = 1;
    const clear = h('button.plain', { type: 'button', onclick: () => { s.waypoint = null; } }, t('Clear waypoint'));
    const say = h('p.note', { role: 'status' }), here = s.meet && h('button.here', { type: 'button', onclick: () => this.players() }), tell = () => { if (here && s.meet) put(here, company(s.meet)); put(say, s.guide ? describe(s.guide, p, s.me!.penalty > 0, (d) => show(this.app.profile.settings.units, 'dist', d)) + (s.tutor?.lesson ? ' ' + t('The yellow line is the fastest way from here.') : '') : ''); }; tell();
    this.show('chart', s.race ? t('Course') : t(REGION.name), () => this.app.resume(), [cv], s.race ? [say, this.credit(REGION.id)] : [h('p.note', null, t('Tap to set a waypoint: an arrow then points the way. Drag and pinch to move.')), here, clear, s.trial && h('button.plain', { type: 'button', onclick: () => this.speeds(() => this.chart()) }, t('3 km speed course')), this.globe.works && h('button.plain', { type: 'button', onclick: () => this.world() }, t('Globe')), this.credit(REGION.id)], true);
    const size = () => [cv.clientWidth, cv.clientHeight] as const;
    const [w0, h0] = size(); f.k = Math.min(w0, h0) / 4200;
    if (s.race) { const c = s.race.course; Object.assign(f, frameOf([p, c.pin, c.boat, ...c.marks], w0, h0, 44)); }
    const zoom = (k: number, x: number, y: number) => { const [w, hh] = size(), wx = f.x + (x - w / 2) / f.k, wz = f.z + (y - hh / 2) / f.k; const least = Math.min(w / HALF_X, hh / HALF_Z, Math.min(w, hh) / WORLD_HALF) / 2.1; if (f.k <= least * 1.001 && k < 1) { if ((pull *= k) < 0.8) { this.world(); return; } } else pull = 1; f.k = clamp(f.k * k, least, 1.5); f.x = wx - (x - w / 2) / f.k; f.z = wz - (y - hh / 2) / f.k; };
    cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.offsetX, e.offsetY]); if (pts.size === 1) moved = 0; span = 0; });
    cv.addEventListener('pointermove', (e) => {
      const o = pts.get(e.pointerId); if (!o) return; const dx = e.offsetX - o[0], dy = e.offsetY - o[1]; moved += Math.hypot(dx, dy); pts.set(e.pointerId, [e.offsetX, e.offsetY]);
      f.x -= dx / f.k / pts.size; f.z -= dy / f.k / pts.size;
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (span) zoom(d / span, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); span = d; }
    });
    const up = (e: PointerEvent) => { if (!pts.delete(e.pointerId)) return; if (moved < 8 && !s.race && e.type === 'pointerup') { const [w, hh] = size(); s.waypoint = { x: f.x + (e.offsetX - w / 2) / f.k, z: f.z + (e.offsetY - hh / 2) / f.k }; } };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); }, { passive: false });
    const draw = () => { tell(); const [w, hh] = size(); if (w) drawChart(fit(cv, w, hh), w, hh, s, f, true, this.app.profile.found); };
    draw(); this.timer = window.setInterval(draw, 50);
  }
  /** The chart zoomed out past its region: the earth, with the coasts one can sail to. */
  world() {
    const s = this.app.session, G = this.globe, U = this.app.profile.settings.units, dist = (m: number) => show(U, 'dist', m); if (s.race || !G.works) return;
    const note = h('p.note', { role: 'status' }), list = h('div.coasts'), clear = h('button.plain', { type: 'button', onclick: () => choose(null) }, t('No destination')); let why = '', key = '', at = { x: 1e9, z: 0, h: 0 }, ways = coasts(s.player.x, s.player.z), long: Spot[][] = [];
    const choose = (id: RegionId | null) => { why = id && id === REGION.id ? t('You are here already.') : sailFor(s, id) ?? ''; at.x = 1e9; if (id) { const w = ways.find((c) => c.id === id); if (w && w.path.length) G.orb.face(w.path[w.path.length >> 1], Math.min(G.orb.zoom, 1.5)); } tick(); };
    const tick = () => {
      const p = s.player, to = bound(s); if (Math.hypot(p.x - at.x, p.z - at.z) > 60 || Math.abs(p.heading - at.h) > 0.05 || key !== `${to} ${REGION.id}`) {
        at = { x: p.x, z: p.z, h: p.heading }; key = `${to} ${REGION.id}`; ways = coasts(p.x, p.z); long = to && to !== REGION.id ? route(p.x, p.z, to) : [];
        const had = (document.activeElement as HTMLElement | null)?.dataset?.coast; list.replaceChildren(...ways.map((c) => h('button', { type: 'button', 'data-coast': c.id, 'aria-pressed': String(c.id === to), onclick: () => choose(c.id) }, sayCoast(c, dist)))); if (had) (list.querySelector(`[data-coast=${had}]`) as HTMLElement | null)?.focus();
        clear.hidden = !to; G.show({ chosen: to, here: null, pick: choose, over: (g, o) => drawWays(g, o, s, ways, long), sub: (id) => { const c = ways.find((q) => q.id === id); return c ? dist(c.dist) : ''; }, close: () => this.chart() });
      }
      put(note, why || (to ? t('Bound for {name}.', { name: t(REGIONS[to].name) }) : t('Tap a coast to sail for it. Zoom in to go back to the chart.')));
    };
    // The chart shrinks into its place on the earth, which comes up under it.
    const was = this.panel.querySelector('.bigchart') as HTMLCanvasElement | null, ghost = was && !matchMedia('(prefers-reduced-motion: reduce)').matches ? h('canvas.ghost', { 'aria-hidden': 'true' }) : null; if (ghost && was) { ghost.width = was.width; ghost.height = was.height; ghost.getContext('2d')!.drawImage(was, 0, 0); const b = was.getBoundingClientRect(); ghost.style.cssText = `left:${b.x}px;top:${b.y}px;width:${b.width}px;height:${b.height}px`; }
    this.show('world', t('The earth'), () => this.chart(), [], [note, list, h('button.plain', { type: 'button', onclick: () => this.chart() }, t('Chart')), clear], true);
    const here = spotIn(REGION.id, s.player.x, s.player.z), o = G.orb; if (!G.on) { o.face(here, NEAR, true); o.face({ lat: here.lat * 0.75, lon: here.lon }, 1); } tick(); this.app.panelMoved(); if (ghost) { this.root.append(ghost); requestAnimationFrame(() => requestAnimationFrame(() => ghost.classList.add('gone'))); setTimeout(() => ghost.remove(), 600); }
    this.timer = window.setInterval(tick, 250);
  }
  /** What a panel leaves free for the globe, CSS px. */
  free(): readonly [x: number, y: number, w: number, h: number] {
    if (this.page === 'world') { const b = this.panel.querySelector('.body')!.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; }
    const r = this.panel.getBoundingClientRect(); return innerWidth > innerHeight || innerWidth > 760 ? [r.right, 0, innerWidth - r.right, innerHeight] : [0, 0, innerWidth, r.top];
  }
}
