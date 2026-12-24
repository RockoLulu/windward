import type { App } from '../main.ts';
import { audioSession } from '../game/audio.ts';
import { awakeText } from '../game/awake.ts';
import { COLORS } from '../game/profile.ts';
import { places } from '../game/stations.ts';
import { cleanCode, MAX_PLAYERS } from '../net/room.ts';
import { SHIP_UPGRADES } from '../sim/barque.ts';
import { BOATS, BOAT_IDS, SAILING, UPGRADES, hullSpeed, upgradePrice, type BoatId, type UpgradeId } from '../sim/boats.ts';
import { RIB_UPGRADES, TOP_SPEED, engineHp } from '../sim/rib.ts';
import { fmtTime } from '../sim/race.ts';
import { WEATHER, type WeatherId } from '../sim/weather.ts';
import { HALF_X, HALF_Z, HARBOURS, LIGHTHOUSES, REGION, REGIONS, REGION_IDS, TREASURES, WORLD_HALF, type RegionId } from '../sim/world.ts';
import type { Skill } from '../sim/ai.ts';
import { clamp } from '../sim/math.ts';
import { describe } from '../sim/route.ts';
import type { Split } from '../sim/trainer.ts';
import { drawChart, fit, frameOf } from './chart.ts';
import { h, icon, put } from './dom.ts';
import { clockTime, company } from './strangers.ts';
import { commonHour } from '../net/openwater.ts';
import { show } from './units.ts';
import { gameDetails, issueUrl, type FeedbackKind } from './feedback.ts';

type W = WeatherId | 'dynamic';
export interface RaceSetup { format: 'match' | 'fleet'; course: 'wl' | 'tri'; laps: number; weather: WeatherId; skill: Skill;
  /** Show the fastest way; `alone` then leaves the opponents at home. */
  trainer: boolean; alone: boolean }
const WEATHERS: [WeatherId, string][] = (Object.keys(WEATHER) as WeatherId[]).map((k) => [k, WEATHER[k].name]);
const cr = (n: number) => `${n.toLocaleString('en')} cr`;

/** One panel, many pages. The live sea stays visible beside (or above) it. */
const HOURS: [number, string][] = [[5.5, 'Dawn'], [14, 'Afternoon'], [19.5, 'Evening'], [23, 'Night']];
export class Menus {
  readonly root = h('div.menu');
  private readonly panel = h('section.panel');
  private readonly app: App;
  page = '';
  race: RaceSetup = { format: 'match', course: 'wl', laps: 1, weather: 'fair', skill: 'club', trainer: false, alone: false };
  cruise: { weather: W; hour: number; from: string } = { weather: 'dynamic', hour: 14, from: '' };
  /** Unsent feedback survives leaving the page. */
  private readonly draft: { kind: FeedbackKind; text: string; details: boolean } = { kind: 'Problem', text: '', details: true };
  private back: () => void = () => {};
  private timer = 0;
  /** Said on the main menu once, e.g. that the host closed the room while you were elsewhere. */
  notice = '';
  private awakeLine: HTMLElement | null = null;

  constructor(app: App) {
    this.app = app; this.root.append(this.panel); this.root.hidden = true;
    addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (this.root.hidden) this.app.pause(); else this.back(); } });
  }
  hide() { this.root.hidden = true; this.page = ''; clearInterval(this.timer); this.app.panelMoved(); }
  private show(page: string, title: string, back: (() => void) | null, body: (Node | null | false)[], foot: (Node | null | false)[] = [], wide = false) {
    clearInterval(this.timer);
    const same = this.page === page, top = this.panel.querySelector('.body')?.scrollTop ?? 0;
    this.page = page; this.back = back ?? (() => {}); this.root.hidden = false; this.root.className = `menu ${page}${wide ? ' wide' : ''}`;
    this.panel.replaceChildren(
      h('header', null, back && h('button.icon', { type: 'button', 'aria-label': 'Back', onclick: back }, icon('back')), h('h1', null, title), h('span.credits', null, cr(this.app.profile.credits))),
      h('div.body', null, ...body.filter(Boolean) as Node[]), ...(foot.some(Boolean) ? [h('footer', null, ...foot.filter(Boolean) as Node[])] : []));
    if (same) this.panel.querySelector('.body')!.scrollTop = top;
    this.app.panelMoved();
  }
  private pick<T extends string | number | null>(label: string, opts: [T, string][], val: T, set: (v: T) => void, off = false) {
    return h('fieldset', { disabled: off }, h('legend', null, label), h('div.seg', null, ...opts.map(([v, t]) => h('button', { type: 'button', 'aria-pressed': String(v === val), onclick: () => set(v) }, t))));
  }
  private toggle(label: string, note: string, val: boolean, set: (v: boolean) => void) {
    return h('label.toggle', null, h('span', null, h('b', null, label), h('small', null, note)), h('input', { type: 'checkbox', checked: val, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
  }
  /** Switch for the screen lock, with what the browser says about it. */
  private keepAwake(val: boolean, set: (v: boolean) => void) {
    const line = this.awakeLine = h('small', { role: 'status' }), A = this.app.awake, show = () => put(line, val ? (this.app.sailing ? awakeText(A.state) : 'Held while you sail.') : awakeText('off'));
    show(); return h('label.toggle', null, h('span', null, h('b', null, 'Keep screen on'), line), h('input', { type: 'checkbox', checked: val, onchange: (e: Event) => { val = (e.target as HTMLInputElement).checked; set(val); show(); } }));
  }
  awakeChanged() { if (this.awakeLine?.isConnected) { const S = this.app.profile.settings; put(this.awakeLine, S.keepAwake ? (this.app.sailing ? awakeText(this.app.awake.state) : 'Held while you sail.') : awakeText('off')); } if (this.page === 'pause') this.pause(); }
  private go = (text: string, fn: () => void, cls = 'primary') => h(`button.${cls}` as 'button', { type: 'button', onclick: fn }, text);

  // ------------------------------------------------------------ pages
  main() {
    const P = this.app.profile, b = BOATS[P.boat], R = this.app.room, S = this.app.saved, say = this.notice; this.notice = '';
    const row = (t: string, sub: string, fn: () => void, off = false) => h('button.row', { type: 'button', disabled: off, onclick: fn }, h('b', null, t), h('span', null, sub));
    const away = 'Leave your room first';
    this.show('main', 'Windward', null, [
      say ? h('p.err', { role: 'alert' }, say) : null,
      h('button.player', { type: 'button', onclick: () => this.profiles() }, h('i', { style: `background:${P.color}` }), h('b', null, P.name || 'Sailor'), h('span', null, R ? 'In a room' : 'Change player')),
      h('div.rows', null,
        R && row(`Back to your room ${R.code} (${R.members.length} ${R.members.length === 1 ? 'player' : 'players'})`, R.host ? 'You are the host' : 'Wait for the host to start', () => this.lobby()),
        R && row('Leave room', R.host ? 'Closes the room for everyone' : 'The others stay', () => this.leave(() => this.main())),
        row('Match race', R ? away : 'One opponent, two marks, right-of-way rules', () => { this.race.format = 'match'; this.raceSetup(); }, !!R),
        row('Fleet race', R ? away : 'Five opponents on the same line', () => { this.race.format = 'fleet'; this.raceSetup(); }, !!R),
        !R && S && row(S.host ? `Reopen room ${S.code}` : `Rejoin room ${S.code}`, S.host ? 'Open it again with the same code' : 'Go back to your friends', () => void this.rejoin(S)),
        !R && row('Race friends', 'Open a room and send the link', () => this.friends()),
        row('Explore', R ? away : `${REGION.name}: ${[...HARBOURS, ...LIGHTHOUSES].filter((q) => P.visited.includes(q.name)).length} of ${HARBOURS.length + LIGHTHOUSES.length} places, ${TREASURES.filter((q) => P.found.includes(q.id)).length} of ${TREASURES.length} barrels`, () => this.explore(), !!R),
        row('Boats and upgrades', `Sailing the ${b.name}`, () => this.boats(() => this.main()))),
      h('div.links', null, h('button', { type: 'button', onclick: () => this.help(() => this.main()) }, 'How to sail'), h('button', { type: 'button', onclick: () => this.settings(() => this.main()) }, 'Settings'), h('button', { type: 'button', onclick: () => this.feedback(() => this.main()) }, 'Feedback'), !R && S && h('button', { type: 'button', onclick: () => { this.app.forgetRoom(); this.main(); } }, 'Forget room'))]);
    this.root.classList.toggle('room', !!R);
  }

  /** Reopens a room that a reload took away. The broker may hold the old code for a while, so the host keeps trying. */
  async rejoin(s: { code: string; host: boolean; key?: string }) {
    const stop = new AbortController(), t0 = Date.now(), note = this.busy(s.host ? `Reopening ${s.code}` : `Joining ${s.code}`, s.host ? 'The matchmaking server may still hold your old room. Trying again for a minute.' : 'Your friend needs to have the game open on their screen.', () => { stop.abort(); this.main(); });
    for (;;) {
      try { await this.app.openRoom(s.code, stop.signal, s.host, (t) => put(note, t), s.key); return; } catch (e) {
        if (stop.signal.aborted) return;
        if (!s.host || Date.now() - t0 > 75000) { this.notice = (e as Error).message; this.main(); return; }
        put(note, `Still waiting for the server to let go of ${s.code}. Trying again.`); await new Promise((f) => setTimeout(f, 4000));
        if (stop.signal.aborted) return;
      }
    }
  }
  /** Leaving ends a room for everybody when you are its host, so that asks first. */
  private leave(back: () => void) {
    const R = this.app.room; if (!R) return this.main();
    if (!R.host) return this.app.leaveRoom();
    this.show('confirm', 'Close the room?', back, [h('p.blurb', null, `Room ${R.code} closes for everyone in it. Your friends will have to be invited again.`)], [this.go('Close room', () => this.app.leaveRoom(), 'danger'), this.go('Keep room', back, 'plain')]);
  }

  // ------------------------------------------------------------ profiles
  profiles(editing = '') {
    const A = this.app, P = A.profile, room = !!A.room, back = () => this.main();
    const name = h('input', { type: 'text', maxLength: 16, placeholder: 'Name', autocomplete: 'off', 'aria-label': 'Name of the new profile' });
    const make = () => { try { A.profiles.create(name.value); A.applySettings(); A.showBoat(); this.profiles(); } catch (e) { put(msg, (e as Error).message); } };
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') make(); });
    const msg = h('p.err', { role: 'alert' });
    const all = A.profiles.all;
    this.show('profiles', 'Players', back, [
      room && h('p.note', null, 'Leave your room to change player.'),
      h('ul.members.people', null, ...all.map((p) => {
        const you = p.id === P.id, edit = editing === p.id, title = h('input', { type: 'text', maxLength: 16, value: p.name, 'aria-label': 'New name' });
        const save = () => { A.profiles.rename(p.id, title.value); this.profiles(); };
        title.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
        return h('li', null, h('i', { style: `background:${p.color}` }),
          edit ? title : h('button.pick', { type: 'button', disabled: room || you, 'aria-pressed': String(you), 'aria-label': you ? `${p.name || 'Sailor'}, playing` : `Play as ${p.name || 'Sailor'}`, onclick: () => { A.switchProfile(p.id); this.profiles(); } }, h('b', null, p.name || 'Sailor'), h('small', null, `${cr(p.credits)}, ${p.races} ${p.races === 1 ? 'race' : 'races'}, ${p.wins} won${you ? ', playing' : ''}`)),
          edit ? h('button', { type: 'button', onclick: save }, 'Save') : h('button', { type: 'button', disabled: room && you, onclick: () => this.profiles(p.id) }, 'Rename'),
          all.length > 1 && !edit ? h('button', { type: 'button', disabled: room, 'aria-label': `Delete ${p.name || 'Sailor'}`, onclick: () => this.drop(p.id) }, 'Delete') : null);
      })),
      msg,
      h('fieldset', { disabled: room || A.profiles.full }, h('legend', null, 'New player'), h('div.join', null, name, h('button.primary', { type: 'button', onclick: make }, 'Create')), h('p.note', null, A.profiles.full ? 'This device is full of players. Delete one first.' : 'Each player has their own name, credits, boats, finds and settings. They stay on this device.')),
      P.settings.quality !== A.quality0 ? h('p.note', null, 'The graphics setting of this player applies after a reload.') : null]);
    if (editing) (this.panel.querySelector('.people input') as HTMLInputElement | null)?.focus();
  }
  private drop(id: string) {
    const A = this.app, p = A.profiles.all.find((q) => q.id === id)!, back = () => this.profiles();
    this.show('confirm', `Delete ${p.name || 'Sailor'}?`, back, [h('p.blurb', null, `Credits, boats, upgrades, finds and results of ${p.name || 'Sailor'} are gone for good. This cannot be undone.`)],
      [this.go('Delete', () => { const was = id === A.profile.id; A.profiles.remove(id); if (was) { A.applySettings(); A.showBoat(); } this.profiles(); }, 'danger'), this.go('Keep', back, 'plain')]);
  }

  boats(back: () => void) {
    const P = this.app.profile, s = BOATS[P.boat], up = P.upgrades[P.boat], H = s.hull;
    const f = (n: number, d = 1) => n.toFixed(d), draft = f(-(s.board.yTop - s.board.span)), F = s.flight;
    const fact = (k: string, v: string) => h('div', null, h('dt', null, k), h('dd', null, v));
    this.show('boats', 'Boats', back, [
      h('div.tabs', null, ...BOAT_IDS.map((id) => h('button', { type: 'button', 'aria-pressed': String(id === P.boat), onclick: () => { P.boat = id as BoatId; this.app.save(); this.app.showBoat(); this.boats(back); } }, BOATS[id].name))),
      h('p.blurb', null, h('b', null, s.kind + '. '), s.blurb),
      s.engine ? h('dl.facts', null, fact('Length', `${f(H.loa)} m`), fact('Beam', `${f(H.beam)} m`), fact('Engine', `${engineHp(up.sails)} hp`), fact('Top speed', `${TOP_SPEED[up.sails]} kn`), fact('Planes from', '13 kn'), fact('Engine down', `${draft} m`), fact('Weight', `${Math.round((s.hullMass + s.mast.mass) / 10) * 10} kg`), fact('Places', String(places(s)))) : h('dl.facts', null, fact('Length', `${f(H.loa)} m`), fact('Beam', `${f(s.wingBeam ?? H.beam)} m`), fact(F ? 'Foils reach down' : s.square ? 'Draught' : s.board.type === 'daggerboard' ? 'Daggerboard' : s.board.type === 'lifting' ? 'Lifting keel' : 'Fixed keel', `${draft} m`), F ? fact('Foil span', `${f(F.span)} m`) : fact('Ballast', s.board.ballast ? `${s.board.ballast.toLocaleString('en')} kg` : 'none'), fact(s.square ? 'Sail area' : 'Upwind sail', `${Math.round(s.main.area + (s.jib?.area ?? 0) + (s.square ? s.square.area * s.square.masts.length : 0))} m²`), F ? fact('Flies at', `${f(F.ride)} m`) : s.square ? fact('Sails', '23 on 3 masts') : fact(s.kite?.pole ? 'Spinnaker' : 'Gennaker', s.kite ? `${Math.round(s.kite.area)} m²` : 'none'), fact('Crew', String(s.crew.n)), F ? fact('Lifts off at', `${f(F.takeoff)} kn`) : fact('Hull speed', `${f(hullSpeed(s) * 1.944)} kn`)),
      h('h2', null, 'Upgrades'),
      h('div.ups', null, ...(Object.keys(UPGRADES) as UpgradeId[]).map((u) => {
        const U = (s.square ? SHIP_UPGRADES : s.engine ? RIB_UPGRADES : UPGRADES)[u], l = up[u], price = l < 3 ? upgradePrice(s, u, l + 1) : 0, can = P.credits >= price;
        return h('div.up', null, h('div', null, h('b', null, U.name), h('span.pips', { 'aria-label': `Level ${l} of 3` }, ...[1, 2, 3].map((i) => h('i', { className: i <= l ? 'on' : '' }))), h('small', null, `${U.levels[l]}. ${U.effect}.`)),
          l < 3 ? h('button', { type: 'button', disabled: !can, 'aria-label': `Fit ${U.levels[l + 1]} for ${price} credits`, onclick: () => { P.credits -= price; up[u]++; this.app.save(); this.app.sound.good(); this.app.showBoat(); this.boats(back); } }, h('b', null, U.levels[l + 1]), h('span', null, cr(price))) : h('em', null, 'Top spec'));
      })),
      h('h2', null, 'Colour'),
      h('div.colors', null, ...COLORS.map((c) => h('button', { type: 'button', style: `background:${c}`, 'aria-label': `Colour ${c}`, 'aria-pressed': String(c === P.color), onclick: () => { P.color = c; this.app.save(); this.app.showBoat(); this.boats(back); } })))]);
  }
  private boatRow(again: () => void, race = false) { const P = this.app.profile; return h('fieldset', null, h('legend', null, 'Boat'), h('div.seg', null, ...BOAT_IDS.map((id) => h('button', { type: 'button', disabled: race && !!BOATS[id].engine, 'aria-pressed': String(id === P.boat), onclick: () => { P.boat = id; this.app.save(); this.app.showBoat(); again(); } }, BOATS[id].name)))); }

  /** Whose map the Schlei is made from; the licence asks for it wherever it is shown. */
  private credit(id: RegionId) { return id === 'schlei' ? h('p.note.credit', null, 'Map data ', h('a', { href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener' }, '© OpenStreetMap contributors')) : null; }
  /** A look at the waters on the chart. */
  private preview() {
    const cv = h('canvas.waters', { 'aria-label': `Chart of ${REGION.name}` });
    requestAnimationFrame(() => { const w = cv.clientWidth, hh = cv.clientHeight; if (w) drawChart(fit(cv, w, hh), w, hh, this.app.session, { x: 0, z: 0, k: Math.min(w / (2 * HALF_X), hh / (2 * HALF_Z)) }, false, this.app.profile.found); }); return cv;
  }
  private regionRow(again: () => void) {
    const P = this.app.profile;
    return h('div', null, this.pick<RegionId>('Waters', REGION_IDS.map((id) => [id, REGIONS[id].name] as [RegionId, string]), P.region, (v) => { if (v === P.region) return; P.region = v; this.app.save(); this.app.showBoat(); this.cruise.from = HARBOURS[0].name; again(); }), h('p.note', null, REGIONS[P.region].blurb), this.credit(P.region), this.preview());
  }

  raceSetup() {
    const r = this.race, motor = !!BOATS[this.app.profile.boat].engine, me = () => this.raceSetup(), set = <K extends keyof RaceSetup>(k: K) => (v: RaceSetup[K]) => { r[k] = v; me(); };
    this.show('race', r.format === 'match' ? 'Match race' : 'Fleet race', () => this.main(), [
      this.boatRow(me, true),
      motor && h('p.note', null, 'The Coach RIB has no sails and does not race. Choose another boat, or take her out under Explore.'),
      this.regionRow(me),
      this.pick('Course', [['wl', 'Windward / leeward'], ['tri', 'Triangle']], r.course, set('course')),
      this.pick('Laps', [[1, '1'], [2, '2'], [3, '3']], r.laps, set('laps')),
      this.pick('Weather', WEATHERS, r.weather, set('weather')),
      this.toggle('Trainer', 'A yellow line shows the fastest way through the wind of this race, and you see how much time you lose. No prize money.', r.trainer, set('trainer')),
      this.pick<Skill | 'none'>('Opponents', [...(r.trainer ? [['none', 'None'] as ['none', string]] : []), ['club', 'Club'], ['national', 'National'], ['olympic', 'Olympic']], r.trainer && r.alone ? 'none' : r.skill, (v) => { r.alone = v === 'none'; if (v !== 'none') r.skill = v; me(); }),
      h('p.note', null, r.format === 'match' ? 'Leave marks to starboard. Port gives way to starboard, windward gives way to leeward. Fouls cost a 360° spin.' : 'Leave marks to port. Port gives way to starboard, windward gives way to leeward. Fouls cost a 360° spin.'),
      !!BOATS[this.app.profile.boat].square && h('p.note', null, 'Ships race out and home across the wind, on a longer line. A foul adds a minute to the time instead.')],
      [Object.assign(this.go('Go to the start', () => this.app.startRace(r)), { disabled: motor })]);
  }

  explore() {
    const c = this.cruise, P = this.app.profile, me = () => this.explore(); if (!HARBOURS.some((q) => q.name === c.from)) c.from = HARBOURS[0].name;
    const ports = HARBOURS.filter((x, i) => i === 0 || P.visited.includes(x.name));
    this.show('explore', 'Explore', () => this.main(), [
      this.regionRow(me),
      this.boatRow(me),
      this.pick('Leave from', ports.map((x) => [x.name, x.name] as [string, string]), c.from, (v) => { c.from = v; me(); }),
      P.settings.openWater === null ? null : this.toggle('Sail among other players', 'Your name and your device\u2019s internet address become visible to them', P.settings.openWater, (v) => { P.settings.openWater = v; this.app.save(); me(); }),
      ...(P.settings.openWater ? [h('p.note', null, `Weather and time of day are the same for everyone here. It is ${clockTime(commonHour(P.region, Date.now()))} now, and the weather changes.`)] : [
        this.pick<W>('Weather', [['dynamic', 'Changing'], ...WEATHERS], c.weather, (v) => { c.weather = v; me(); }),
        this.pick('Time of day', HOURS, c.hour, (v) => { c.hour = v; me(); })]),
      h('p.note', null, 'Pick up drifting barrels, round the lighthouses and visit harbours for credits. Harbours you reach become places to leave from.')],
      [this.go('Cast off', () => this.ask(me, () => this.app.startCruise(c)))]);
  }
  /** Once per player, before the first trip: nothing is connected unless the answer is yes. */
  private ask(back: () => void, on: () => void) {
    const S = this.app.profile.settings; if (S.openWater !== null || this.app.room) { on(); return; }
    const say = (v: boolean) => { S.openWater = v; this.app.save(); on(); if (v) this.app.hud.toast('Weather and time of day are now the same for everyone'); };
    this.show('confirm', 'Other players', back, [h('p.blurb', null, 'Sail among other players? Your name and your device\u2019s internet address become visible to them.'), h('p.note', null, 'You can change this in Settings at any time.')], [this.go('Yes', () => say(true), 'plain'), this.go('No', () => say(false), 'plain')]);
  }

  friends(err = '', code = '') {
    const P = this.app.profile, name = h('input', { type: 'text', value: P.name, maxLength: 16, placeholder: 'Your name', autocomplete: 'nickname', 'aria-label': 'Your name' });
    const inp = h('input.code', { type: 'text', value: code, maxLength: 5, placeholder: 'CODE', autocapitalize: 'characters', autocomplete: 'off', spellcheck: false, 'aria-label': 'Room code' });
    const msg = h('p.err', { role: 'alert' }, err);
    const go = async (c: string | null) => { P.name = name.value.trim().slice(0, 16) || 'Sailor'; this.app.save(); if (c !== null && c.length < 5) { put(msg, 'Room codes have five characters.'); return; } const stop = new AbortController(); const note = this.busy(c ? `Joining ${c}` : 'Opening a room', c ? 'Your friend needs to have the game open on their screen.' : '', () => stop.abort()); try { await this.app.openRoom(c, stop.signal, c === null, (t) => put(note, t)); } catch (e) { this.friends((e as Error).message, c ?? ''); } };
    const join = h('button.primary', { type: 'button', onclick: () => go(cleanCode(inp.value)) }, 'Join');
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') join.click(); });
    const create = h('fieldset', null, h('legend', null, 'Start a room'), h('button.primary', { type: 'button', onclick: () => go(null) }, 'Create room'));
    const joinBox = h('fieldset', null, h('legend', null, 'Join a friend'), h('div.join', null, inp, join));
    this.show('friends', 'Race friends', () => this.main(), [h('fieldset', null, h('legend', null, 'Name'), name), msg, ...(code ? [joinBox, create] : [create, joinBox]), h('p.note', null, `Up to ${MAX_PLAYERS} sailors. Devices connect directly to each other once the room is open.`)]);
  }
  private busy(t: string, note: string, cancel: () => void) { const n = h('p.note', { role: 'status' }, note); this.show('busy', t, null, [h('div.spinner'), n], [this.go('Cancel', cancel, 'plain')]); return n; }

  lobby() {
    const R = this.app.room; if (!R) return this.main();
    const r = R.rules, P = this.app.profile, link = this.app.inviteLink(), local = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|\.local$/.test(location.hostname);
    const out = h('input', { type: 'text', readOnly: true, value: link, 'aria-label': 'Invite link', onclick: (e: Event) => (e.target as HTMLInputElement).select() });
    const share = h('button.primary', { type: 'button', onclick: async () => {
      if (navigator.share) { try { await navigator.share({ title: 'Windward', text: `Race me in Windward. Room ${R.code}`, url: link }); } catch { /* cancelled */ } return; }
      try { await navigator.clipboard.writeText(link); } catch { out.select(); document.execCommand('copy'); } put(share, 'Link copied');
    } }, 'share' in navigator ? 'Send invite' : 'Copy link');
    const set = <K extends keyof typeof r>(k: K) => (v: (typeof r)[K]) => R.setRules({ [k]: v } as Partial<typeof r>);
    const waiting = R.members.filter((m) => !m.ready && m.id !== R.members[0]?.id).length;
    const idle = r.mode === 'race' && !R.racers;
    this.show('lobby', `Room ${R.code}`, () => this.main(), [
      h('fieldset', null, h('legend', null, 'Invite'), h('div.join', null, out, share), local && h('p.note', null, location.hostname === 'localhost' || location.hostname.startsWith('127.') ? 'This link only works on this computer. Open the game on its network or public address to invite others.' : 'This link only works for people on the same Wi-Fi.')),
      h('ul.members', null, ...R.members.map((m, i) => h('li', null, h('i', { style: `background:${m.color}` }), h('b', null, m.name + (m.id === R.me.id ? ' (you)' : '')), h('span', null, r.mode === 'cruise' && m.with ? `with ${R.members.find((q) => q.id === m.with)?.name ?? ''}` : BOATS[r.boat ?? m.boat].name), h('em', null, i === 0 ? 'Host' : m.ready ? 'Ready' : 'Not ready')))),
      R.host && R.door ? h('p.note', { role: 'status' }, R.door) : null,
      r.mode === 'cruise' && r.share ? this.aboard() : null,
      !r.boat && !(r.mode === 'cruise' && R.me.with) ? h('fieldset', null, h('legend', null, 'Your boat'), h('div.seg', null, ...BOAT_IDS.map((id) => h('button', { type: 'button', 'aria-pressed': String(id === P.boat), onclick: () => { P.boat = id; this.app.save(); this.app.showBoat(); R.setMe({ boat: id, up: P.upgrades[id] }); this.lobby(); } }, BOATS[id].name)))) : null,
      r.mode === 'race' && !r.boat ? h('p.note', null, 'Whoever takes the Coach RIB comes along to watch and is not in the race.') : null,
      this.pick('Mode', [['race', 'Race'], ['cruise', 'Sail together']], r.mode, (v) => R.setRules({ mode: v, boat: v === 'race' && r.boat && BOATS[r.boat].engine ? null : r.boat }), !R.host),
      this.pick<RegionId>('Waters', REGION_IDS.map((id) => [id, REGIONS[id].name] as [RegionId, string]), r.region, set('region'), !R.host), this.credit(r.region),
      this.pick<BoatId | null>('Class', [[null, 'Any boat'], ...(r.mode === 'race' ? SAILING : BOAT_IDS).map((id) => [id, BOATS[id].name] as [BoatId, string])], r.boat, set('boat'), !R.host),
      this.pick('Equipment', [['yes', 'One design'], ['no', 'Own upgrades']], r.oneDesign ? 'yes' : 'no', (v) => R.setRules({ oneDesign: v === 'yes' }), !R.host),
      r.mode === 'race' ? this.pick('Course', [['wl', 'Windward / leeward'], ['tri', 'Triangle']], r.course, set('course'), !R.host) : null,
      r.mode === 'race' ? this.pick('Laps', [[1, '1'], [2, '2'], [3, '3']], r.laps, set('laps'), !R.host) : null,
      this.pick<W>('Weather', r.mode === 'cruise' ? [['dynamic', 'Changing'], ...WEATHERS] : WEATHERS, r.weather, set('weather'), !R.host),
      h('div.links', null, h('button', { type: 'button', onclick: () => this.leave(() => this.lobby()) }, 'Leave room'))],
      [R.host ? h('button.primary', { type: 'button', disabled: R.members.length < 2 || idle, onclick: () => this.app.hostStart() }, R.members.length < 2 ? 'Waiting for a friend' : idle ? 'Somebody has to take a sailing boat' : waiting ? `Start (${waiting} not ready)` : 'Start') : h('button.primary', { type: 'button', 'aria-pressed': String(R.me.ready), onclick: () => { R.setMe({ ready: !R.me.ready }); this.lobby(); } }, R.me.ready ? 'Ready. Waiting for the host' : 'I am ready')]);
  }

  /** Own boat, or a place on somebody else's. */
  private aboard() {
    const R = this.app.room!, r = R.rules, crew = (id: string) => R.members.filter((m) => m.with === id), mine = crew(R.me.id), set = (id: string | undefined) => () => { R.setMe({ with: id }); this.lobby(); };
    const row = (id: string | undefined, name: string, note: string, off = false) => h('button', { type: 'button', disabled: off, 'aria-pressed': String(R.me.with === id), onclick: set(id) }, h('b', null, name), h('small', null, note));
    return h('fieldset', null, h('legend', null, 'Sail on'), h('div.seg.aboard', null, row(undefined, 'Own boat', mine.length ? `with ${mine.map((m) => m.name).join(', ')}` : BOATS[r.boat ?? R.me.boat].name),
      ...R.members.filter((m) => m.id !== R.me.id && m.share && !m.with).map((m) => { const s = BOATS[r.boat ?? m.boat], n = places(s) - 1 - crew(m.id).length, on = R.me.with === m.id; return row(m.id, `With ${m.name}`, `${s.name}, ${n > 0 ? `${n} ${n > 1 ? 'places' : 'place'} free` : places(s) < 2 ? 'room for one' : 'full'}`, n < 1 && !on); })),
      mine.length ? h('p.note', null, 'If you sail with somebody else, your crew get boats of their own.') : null);
  }

  pause() {
    const s = this.app.session, net = !!s.cfg.room;
    this.show('pause', net ? 'Menu' : 'Paused', () => this.app.resume(), [h('div.rows', null,
      h('button.row', { type: 'button', onclick: () => this.app.resume() }, h('b', null, 'Keep sailing')),
      s.race && !net ? h('button.row', { type: 'button', onclick: () => this.app.again() }, h('b', null, 'Restart race')) : null,
      h('button.row', { type: 'button', 'aria-pressed': String(this.app.profile.settings.keepAwake), onclick: () => { const S = this.app.profile.settings; S.keepAwake = !S.keepAwake; this.app.save(); this.app.applySettings(); this.pause(); } }, h('b', null, this.app.profile.settings.keepAwake ? 'Keep screen on: on' : 'Keep screen on: off'), h('span', null, this.app.profile.settings.keepAwake ? awakeText(this.app.awake.state) : awakeText('off'))),
      h('button.row', { type: 'button', onclick: () => this.help(() => this.pause()) }, h('b', null, 'How to sail')),
      h('button.row', { type: 'button', onclick: () => this.settings(() => this.pause()) }, h('b', null, 'Settings')),
      h('button.row', { type: 'button', onclick: () => this.feedback(() => this.pause()) }, h('b', null, 'Send feedback')),
      h('button.row', { type: 'button', onclick: () => this.app.quit() }, h('b', null, net ? (this.app.room?.host ? 'Back to the lobby' : 'Leave the room') : s.race ? 'Retire from the race' : 'Back to shore')))]);
  }

  harbour(name: string) {
    this.app.berthed(); const near = (v: number) => { const d = Math.abs(v - this.app.hour) % 24; return Math.min(d, 24 - d); }, now = HOURS.reduce((a, b) => (near(b[0]) < near(a[0]) ? b : a))[0];
    this.show('harbour', name, () => this.app.resume(), [h('p.blurb', null, this.app.session.meet ? 'Change boats or fit new gear here.' : 'Change boats or fit new gear here, or wait for another time of day.'), h('div.rows', null,
      h('button.row', { type: 'button', onclick: () => this.boats(() => this.harbour(name)) }, h('b', null, 'Boats and upgrades'), h('span', null, `Sailing the ${BOATS[this.app.profile.boat].name}`))),
      this.app.session.meet ? h('p.note', null, 'The time of day is the same for everyone among other players.') : this.pick('Time of day', HOURS, now, (v) => { this.app.berthed(v); this.harbour(name); })],
      [this.go('Cast off', () => this.app.castOff()), this.go('Back on board', () => this.app.resume(), 'plain')]);
  }

  results() {
    const s = this.app.session, net = !!s.cfg.room, list = h('ol.results'), place = s.place, reward = this.app.lastReward;
    const fill = () => { const r = s.results(), t0 = r[0]?.time ?? null; list.replaceChildren(...r.map((q) => h('li', { className: q.me ? 'me' : '' }, h('b', null, q.name), h('span', null, q.time === null ? 'racing' : q.time === t0 ? fmtTime(q.time) : `+${fmtTime(q.time - (t0 ?? 0))}`)))); };
    const title = place === 1 ? 'You won' : `${place}${['th', 'st', 'nd', 'rd'][place % 10 > 3 || (place > 10 && place < 14) ? 0 : place % 10]} place`;
    this.show('results', s.tutor && s.results().length < 2 ? 'Finished' : title, () => this.app.resume(), s.tutor ? [s.results().length > 1 && list, this.splits(s.tutor.trainer.splits()), h('p.note', null, 'The perfect run crosses the line at full speed with the gun and has no other boats in its way. Races with the trainer pay no prize money.')] : [list, h('p.note', null, `${cr(reward)} prize money added.`)],
      net ? [this.app.room?.host ? this.go('Back to the lobby', () => this.app.quit()) : h('p.note', null, 'The host will open the lobby for the next race.')] : [this.go('Race again', () => this.app.again()), this.go('Done', () => this.app.quit(), 'plain')]);
    fill(); this.timer = window.setInterval(fill, 700);
  }

  /** Where the time went: every leg against the perfect run. */
  private splits(l: Split[]) {
    if (!l.length) return h('p.note', null, 'The trainer could not work out a perfect run for this race.'); const s = (n: number) => Math.round(n), row = (name: string, took: number, best: number) => h('tr', null, h('th', null, name), h('td', null, fmtTime(took)), h('td', null, fmtTime(best)), h('td', null, `${s(took - best) < 0 ? '−' : '+'}${Math.abs(s(took - best))} s`));
    return h('table.splits', null, h('thead', null, h('tr', null, h('th', null, 'Time to'), h('th', null, 'You'), h('th', null, 'Perfect'), h('th', null, 'Lost'))), h('tbody', null, ...l.map((q) => row(q.name, q.took, q.best)), row('Whole race', l.reduce((a, q) => a + q.took, 0), l.reduce((a, q) => a + q.best, 0))));
  }

  settings(back: () => void) {
    const S = this.app.profile.settings, set = <K extends keyof typeof S>(k: K, v: (typeof S)[K]) => { S[k] = v; this.app.save(); this.app.applySettings(); };
    this.show('settings', 'Settings', back, [
      this.toggle('Trim hints', 'Shows the target sheet position and advice', S.trimHints, (v) => set('trimHints', v)),
      this.toggle('Race guide', 'Arrows on the water show the way round the marks', S.guide, (v) => set('guide', v)),
      this.toggle('Automatic sail trim', 'The crew handles the sheets', S.autoTrim, (v) => set('autoTrim', v)),
      this.toggle('Automatic hiking', 'The crew moves to keep the boat flat', S.autoHike, (v) => set('autoHike', v)),
      this.pick('Steering', [['simple', 'Simple'], ['real', 'Real rudder']], S.steering, (v) => { set('steering', v); this.settings(back); }),
      h('p.note', null, S.steering === 'real' ? 'Laser, Moth, 49er, J/70 and Dragon: you hold the tiller. Push it right and the boat turns left. Comfortina, Swan, AC75 and Coach RIB: you turn the wheel.' : 'The boat turns the way you push.'),
      this.toggle('Helm stays put', 'The helm does not centre when you let go', S.holdHelm, (v) => set('holdHelm', v)),
      this.keepAwake(S.keepAwake, (v) => set('keepAwake', v)),
      this.toggle('Sound', 'Wind, water, sails, engines and signals', S.sound, (v) => set('sound', v)),
      audioSession() && navigator.maxTouchPoints > 0 && this.toggle('Sound in silent mode', 'Plays although the iPhone is muted. Music from other apps stops.', S.loud, (v) => set('loud', v)),
      this.toggle('VHF radio', 'Talk to friends in a room: hold the key and speak', S.radio, (v) => set('radio', v)),
      this.pick('Radio volume', [[0, 'Off'], [1, 'Low'], [2, 'Mid'], [3, 'High']], S.radioVolume, (v) => { set('radioVolume', v); this.settings(back); }),
      this.toggle('Sail among other players', this.app.sailing && this.app.session.cfg.mode === 'cruise' && !this.app.room && !this.app.session.meet ? 'When exploring, from the next time you cast off. Your name and your device\u2019s internet address become visible to them.' : 'When exploring. Your name and your device\u2019s internet address become visible to them.', !!S.openWater, (v) => set('openWater', v)),
      this.pick('Graphics (applies after reload)', [['auto', 'Automatic'], ['low', 'Low'], ['high', 'High']], S.quality, (v) => { set('quality', v); this.settings(back); })]);
  }

  feedback(back: () => void) {
    const D = this.draft, details = gameDetails(this.app.session, this.app.profile, this.app.sailing, this.app.sound.report);
    const text = h('textarea', { value: D.text, rows: 5, maxLength: 2000, placeholder: D.kind === 'Problem' ? 'What happened, and what did you expect?' : D.kind === 'Idea' ? 'What would make the game better?' : 'What is on your mind?', 'aria-label': 'Your feedback' });
    const send = this.go('Continue on GitHub', () => { window.open(issueUrl(D.kind, D.text, D.details ? details : []), '_blank', 'noopener'); });
    const list = h('ul.details', { hidden: !D.details }, ...details.map((d) => h('li', null, d)));
    send.disabled = !D.text.trim();
    text.addEventListener('input', () => { D.text = text.value; send.disabled = !D.text.trim(); });
    this.show('feedback', 'Feedback', back, [
      this.pick<FeedbackKind>('What is it about?', [['Problem', 'Problem'], ['Idea', 'Idea'], ['Other', 'Other']], D.kind, (v) => { D.kind = v; this.feedback(back); }),
      text,
      this.toggle('Include game details', 'Helps to find the cause', D.details, (v) => { D.details = v; list.hidden = !v; }), list,
      h('p.note', null, 'GitHub opens with your text filled in. Sign in there and submit it. Feedback is public.')], [send]);
  }

  help(back: () => void) {
    const kb = matchMedia('(hover: hover)').matches, dt = (a: string, b: string) => h('div', null, h('dt', null, a), h('dd', null, b));
    this.show('help', 'How to sail', back, [
      h('p', null, this.app.profile.settings.steering === 'real' ? 'You steer with the real rudder. A tiller works backwards: push it away from the side you want to turn to. A wheel turns the way you want to go.' : 'The boat turns the way you push the steering pad. For a real tiller or wheel, choose Real rudder in Settings.'),
      h('p', null, 'The dial is your boat seen from above. The magenta arrow is the true wind; the shaded wedge is where no boat can sail. To go upwind, sail along one edge of the wedge, then tack through it to the other.'),
      h('p', null, 'Tap speed, wind, heading, depth or a distance to change its unit.'),
      h('p', null, 'Pull the sheet in until the sail stops flapping, then stop. Bear away: ease. Head up: pull in. The scale near the top of the screen shows your sheet as a black line and the best position as a coloured band: keep the line inside the band.'),
      h('p', null, 'The ribbons on the sails show the wind. When all of them stream aft, the trim is right. If the ones on the windward side flutter, pull in or bear away. If the ones on the leeward side drop, ease or head up. The arrow at the masthead points to where the wind comes from as you feel it on board.'),
      h('p', null, 'When a gust heels the boat, ease the sheet or steer towards the wind. In a dinghy, too much heel means a swim: tap the large button to ease the sheet, climb onto the board and pull her up, then step in.'),
      h('p', null, 'The board or keel stops the boat sliding sideways. Keep it down upwind. In dinghies raise it when running to cut drag, but bring it down before you gybe or head up. The J/70 is less stiff with its keel up.'),
      h('p', null, `Watch the depth in the instruments: it turns yellow when the water under your keel or board gets thin, and red just before you touch. Keep to the waterways between the buoys. Coming in from sea, leave ${REGION.id === 'caribbean' ? 'green cans to port (left) and red cones to starboard (right)' : 'red cans to port (left) and green cones to starboard (right)'}, and the other way round going out. ${REGION.id === 'caribbean' ? 'In Europe the colours are swapped.' : 'In the Caribbean the colours are swapped.'}`),
      h('p', null, 'The Moth and the AC75 fly on foils. Sail across the wind with the sheet in the band until the hull lifts, then head up or bear away in wide, smooth turns. The foils hold their own height. If she drops, go back across the wind and build speed again.'),
      h('p', null, 'The Coach RIB has a throttle in place of the sheet. Push it up to go ahead, pull it down to go astern; in the middle the engine is out of gear. Give her enough to climb over her own bow wave, then ease off once she planes. The engine is also the rudder: without throttle or speed she hardly turns, and in a hard turn at full speed the propeller loses its grip. Slow down for waves. She does not race.'),
      h('p', null, 'In a race, tap the chart in the corner to see the way round the course: where to tack or gybe, which side to leave each mark on, and which mark comes after. On the water the next mark stands in a magenta light, with an arrow that shows which way to turn round it. The Guide button draws the whole way on the water, with a big arrow for where to steer and a call before each tack or gybe.'),
      h('p', null, 'Switch on the Trainer when you set up a race to see the fastest way this boat could sail from here to the finish. It knows every shift and gust still to come, and what land does to the wind. Follow the yellow line. Under the big arrow you read where to tack or gybe and why; below the clock stand your speed and your angle to the wind next to the best ones, and the seconds lost against a perfect run. After the finish you see where the time went. Other boats are not part of the reckoning: give way when you have to. You can also sail with no opponents at all.'),
      h('p', null, 'Turn too slowly through a tack and you stop in irons: ease the sheet and hold the helm over until the bow falls off.'),
      h('p', null, 'In a room with friends you have a VHF radio. Hold the key while you speak and let go to listen: only one can talk at a time. Tap its display to change the channel or the volume, or to send a short call without speaking. Nothing is sent unless you hold the key.'),
      h('p', null, 'Exploring on a keelboat, you can leave the helm: tap On board and choose a place, or Walk about. Your crew holds the course. Push the stick the way you want to go, drag to look around, and stop at a free place to take it.'),
      h('p', null, 'With friends, choose Sail together in the lobby, then Own boat or a place on somebody else’s. One steers, one has the sheets, and with three the headsail gets its own hand; on the biggest boats two can steer. Ask for a place that is taken and its holder hands it over with one tap: you change places. Whatever nobody holds, the skipper works, or the crew. If the skipper leaves the room, the boat passes to somebody on board.'),
      kb ? h('dl.keys', null, dt('A / D', this.app.profile.settings.steering === 'real' ? 'tiller or wheel left / right' : 'steer'), dt('W / S', 'ease / pull in sheet; Coach RIB: more / less throttle'), dt('R / F', 'board up / down'), dt('Q / E', 'weight in / out'), dt('G', 'gennaker or spinnaker'), dt('X', 'flatten sails'), dt('V', 'reef'), dt('T', 'auto trim'), dt('H', 'hold course'), dt('N', 'engine or paddle ahead; Coach RIB: neutral'), dt('J', 'astern'), dt('K', 'moor / cast off'), dt('Space', 'right the boat'), dt('C', 'camera'), dt('M', 'chart, with the way round the race course'), dt('L', 'racing: guide on the water'), dt('B', 'hold to talk on the radio'), dt('P', 'places on board, then a number'), dt('L', 'exploring: leave your place and walk'), dt('Arrows', 'walk, when not at the helm'), dt('Y / U', 'hand over your place / keep it'), dt('Drag', 'look around')) : h('p', null, 'Drag on the water to look around: the picture follows your finger, so pull down to see the top of the mast. Pinch to zoom.')]);
  }

  /** Who is about, real players and computer boats kept apart. */
  private players() {
    const s = this.app.session, M = s.meet; if (!M) { this.chart(); return; } const list = h('div.rows'); let key = '';
    const far = (x: number, z: number) => show(this.app.profile.settings.units, 'dist', Math.hypot(x - s.player.x, z - s.player.z));
    const draw = () => {
      const all = M.everyone, k = all.map((q) => q.id + q.hidden + q.name).join() + s.cruisers.length; if (k === key) return; key = k;
      list.replaceChildren(...all.map((q) => h('button.row', { type: 'button', onclick: () => { M.hide(q.id, !q.hidden); draw(); } }, h('b', null, h('i.swatch', { style: `background:${q.color}` }), q.name), h('span', null, q.hidden ? 'Hidden. Tap to show again.' : `${BOATS[q.boat].name}. Tap to hide this player.`))),
        ...s.cruisers.map((c) => h('div.row.quiet', null, h('b', null, s.names.get(c.b.id) ?? ''), h('span', null, `Computer, ${BOATS[c.b.spec.id].name}, ${far(c.b.x, c.b.z)} away`))));
    };
    draw(); this.show('players', 'On the water', () => this.chart(), [h('p.note', null, company(M)), list]); this.timer = window.setInterval(draw, 1000);
  }
  chart() {
    const s = this.app.session, cv = h('canvas.bigchart', { 'aria-label': 'Chart. Tap to set a waypoint.' });
    const p = s.player, f = { x: p.x, z: p.z, k: 0 }, pts = new Map<number, [number, number]>(); let moved = 0, span = 0;
    const clear = h('button.plain', { type: 'button', onclick: () => { s.waypoint = null; } }, 'Clear waypoint');
    const say = h('p.note', { role: 'status' }), here = s.meet && h('button.here', { type: 'button', onclick: () => this.players() }), tell = () => { if (here && s.meet) put(here, company(s.meet)); put(say, s.guide ? describe(s.guide, p, s.me!.penalty > 0, (d) => show(this.app.profile.settings.units, 'dist', d)) + (s.tutor?.lesson ? ' The yellow line is the fastest way from here.' : '') : ''); }; tell();
    this.show('chart', s.race ? 'Course' : REGION.name, () => this.app.resume(), [cv], s.race ? [say, this.credit(REGION.id)] : [h('p.note', null, 'Tap to set a waypoint: an arrow then points the way. Drag and pinch to move.'), here, clear, this.credit(REGION.id)], true);
    const size = () => [cv.clientWidth, cv.clientHeight] as const;
    const [w0, h0] = size(); f.k = Math.min(w0, h0) / 4200;
    if (s.race) { const c = s.race.course; Object.assign(f, frameOf([p, c.pin, c.boat, ...c.marks], w0, h0, 44)); }
    const zoom = (k: number, x: number, y: number) => { const [w, hh] = size(), wx = f.x + (x - w / 2) / f.k, wz = f.z + (y - hh / 2) / f.k; f.k = clamp(f.k * k, Math.min(w / HALF_X, hh / HALF_Z, Math.min(w, hh) / WORLD_HALF) / 2.1, 1.5); f.x = wx - (x - w / 2) / f.k; f.z = wz - (y - hh / 2) / f.k; };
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
}
