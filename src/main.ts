import '@fontsource/barlow/400.css'; import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/500.css'; import '@fontsource/barlow-condensed/600.css'; import '@fontsource/barlow-condensed/700.css';
import './style.css';
import { Sound } from './game/audio.ts';
import { Awake } from './game/awake.ts';
import { CAST } from './game/dock.ts';
import { openSea } from './game/meet.ts';
import { FIRST_CALL, ROUND_TRIP } from './game/offing.ts';
import { COLORS, Profiles, type Profile } from './game/profile.ts';
import { Session, type SessionConfig } from './game/session.ts';
import { HOME } from './net/air.ts';
import { peerBroker } from './net/broker.ts';
import { shipOf, shipsOf } from './net/crewlink.ts';
import { Room, cleanCode, newCode, type StartInfo } from './net/room.ts';
import { View } from './render/view.ts';
import { BOATS, FLIES, noUpgrades } from './sim/boats.ts';
import { ROUND } from './sim/earth.ts';
import { REGION, REGION_IDS, type RegionId } from './sim/world.ts';
import { spotIn } from './ui/globe.ts';
import { DEG, clamp } from './sim/math.ts';
import { hasDark, offered, type WeatherId } from './sim/weather.ts';
import { Hud } from './ui/hud.ts';
import { Menus, type RaceSetup } from './ui/menus.ts';
import { Radio } from './ui/radio.ts';
import { h } from './ui/dom.ts';
import { browserLang, initLang, onLang, setLang, t as tr } from './ui/lang.ts';

export interface SavedRoom { code: string; host: boolean; key?: string }
const ROOM_KEY = 'windward.room.v1', ROOM_AGE = 3 * 3600e3;
function savedRoom(): SavedRoom | null {
  try { const r = JSON.parse(sessionStorage.getItem(ROOM_KEY) ?? 'null'); return r && cleanCode(r.code) === r.code && r.code.length === 5 && Date.now() - r.at < ROOM_AGE ? { code: r.code, host: !!r.host, key: /^\d{3,40}$/.test(r.key) ? r.key : undefined } : null; } catch { return null; }
}
const keepRoom = (r: SavedRoom | null) => { try { if (r) sessionStorage.setItem(ROOM_KEY, JSON.stringify({ ...r, at: Date.now() })); else sessionStorage.removeItem(ROOM_KEY); } catch { /* blocked storage: no reopening */ } };
const rand = () => Math.floor(Math.random() * 1e6);

export class App {
  readonly profiles = new Profiles();
  /** The one profile object everything holds on to; switching profiles rewrites it in place. */
  readonly profile: Profile = this.profiles.live;
  readonly awake = new Awake(); readonly quality0 = this.profile.settings.quality;
  readonly sound = new Sound();
  readonly view: View; readonly hud: Hud; readonly menus: Menus; readonly radio: Radio;
  session!: Session; room: Room | null = null; lastReward = 0;
  /** A room of this tab that a reload or a lost host left behind, to open or join again. */
  saved: SavedRoom | null = null;
  private last = performance.now();
  /** Where the player's boat lies while the harbour page is open: how to put her back there. */
  private laid: { cfg: SessionConfig; t: number; name: string } | null = null;

  constructor() {
    // The language is the profile's own; the browser's until one has been chosen.
    initLang(this.profile.settings.lang ?? browserLang());
    this.view = new View(document.getElementById('sea') as HTMLCanvasElement, this.profile.settings.quality);
    this.view.atm.onThunder = (d: number) => this.sound.thunder(d);
    this.hud = new Hud(this.profile, { menu: () => this.pause(), chart: () => this.openChart(), save: () => this.save(), ashore: () => this.enterHarbour() });
    this.menus = new Menus(this);
    this.radio = new Radio(this.profile, this.sound, { distance: (id) => this.session.apart(id), save: () => this.save(), shown: (on) => this.hud.root.classList.toggle('vhf', on) });
    document.getElementById('ui')!.append(this.hud.root, this.menus.root, this.radio.root);
    this.sound.setEnabled(this.profile.settings.sound); this.sound.setLoud(this.profile.settings.loud); this.awake.onChange = () => this.menus.awakeChanged(); this.saved = savedRoom();
    const page = () => { document.getElementById('sea')?.setAttribute('aria-label', tr('Sailing view')); document.querySelector('meta[name=description]')?.setAttribute('content', tr('Sail a Laser, 49er, J/70, Comfortina 39 or Swan 60. Match races with friends and an archipelago to explore.')); };
    page(); onLang(() => { page(); this.hud.relang(); this.radio.relang(); }); this.gestures(); this.showBoat();
    const join = cleanCode(new URLSearchParams(location.search).get('join') ?? '');
    // Phones throw a page out while its owner sends the link from another app: a host finds the room open again.
    if (join) this.menus.friends('', join); else if (this.saved?.host) void this.menus.rejoin(this.saved); else this.menus.main();
    addEventListener('resize', () => this.panelMoved());
    document.addEventListener('visibilitychange', () => { this.last = performance.now(); if (document.hidden && !this.room && this.sailing) this.pause(); this.sound.setEnabled(!document.hidden && this.profile.settings.sound); });
    requestAnimationFrame(this.loop);
  }
  get sailing() { return this.session.cfg.mode !== 'show'; }
  save() { this.profiles.save(); }
  applySettings() { const s = this.profile.settings; setLang(s.lang ?? browserLang()); this.sound.setEnabled(s.sound); this.sound.setLoud(s.loud); this.sound.vario = s.vario; this.keepAwake(); this.radio.apply(); if (this.session.meet && !s.openWater) { this.session.meet.dispose(); this.session.meet = null; } if (this.sailing) { const S = this.session; if (S.may('sheet')) S.player.c.autoTrim = s.autoTrim; if (S.may('hike')) S.player.c.autoHike = s.autoHike; S.player.c.assist = s.steering !== 'real'; if (S.company) S.company.own = S.player.c.assist; this.hud.attach(this.session); } }

  keepAwake() { this.awake.set(this.sailing && this.profile.settings.keepAwake); }

  private loop = (now: number) => {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.25, (now - this.last) / 1000); this.last = now;
    if (dt <= 0) return;
    // Behind the globe a boat on show waits; a room or a trip goes on unseen.
    if (this.menus.globe.on) { this.menus.globe.frame(dt); if (!this.sailing) return; }
    this.hud.update(dt); this.session.frame(dt); this.hud.guide();
  };
  private begin(cfg: SessionConfig, t = 0) {
    this.session?.dispose();
    this.session = new Session(cfg, this.view, this.sound, this.profile, (t, k) => this.hud.toast(t, k), t);
    const s = this.session, p = this.profile; this.keepAwake();
    if (cfg.mode === 'show') { this.hud.attach(null); return; }
    this.hud.attach(s); this.menus.hide();
    s.onReward = (n, why) => { this.profile.credits += n; this.save(); this.hud.toast(tr('{why}: {n} credits', { why, n }), n < 0 ? 'bad' : 'good'); };
    if (s.offing) s.offing.east = p.trip?.at === cfg.env.region ? p.trip!.east : 0; s.onArrive = (id) => this.landed(s, id);
    s.onHarbour = s.onBest = () => this.save();
    s.onFinish = () => {
      this.lastReward = s.reward(); this.profile.credits += this.lastReward; this.profile.races++; if (s.place === 1 && !s.tutor) this.profile.wins++; this.save();
      setTimeout(() => { if (this.session === s && (!this.menus.page || this.menus.page === 'chart')) this.menus.results(); }, 1800);
    };
  }
  /** Another region reached over the sea: from now on the player is at home there, and once round the world counts most of all. */
  private landed(s: Session, id: RegionId) {
    const p = this.profile, O = s.offing!, R = this.room; if (!R) p.region = id; else if (R.host) R.setRules({ region: id, ...(R.rules.weather !== 'dynamic' && !offered(id, R.rules.weather) ? { weather: 'fair' as const } : {}) }); if (!p.shores.includes(id)) { p.shores.push(id); s.onReward(FIRST_CALL, tr('First time here by sea')); }
    // Coming home from the other side, a harbour more or less.
    if (Math.abs(O.east) > ROUND - 9000) { O.east = 0; if (!p.rounds++) s.onReward(ROUND_TRIP, tr('Round the world')); else this.hud.toast(tr('Round the world once more'), 'good'); } p.trip = { at: id, east: O.east }; this.save();
  }
  /** Boat sailing behind the menus. In a harbour or lobby this also previews changes. */
  showBoat() {
    if (this.session && this.sailing) this.menus.here = spotIn(REGION.id, this.session.player.x, this.session.player.z);
    const p = this.profile, yaw = this.view.yaw;
    this.begin({ mode: 'show', env: { seed: 7, region: p.region, weather: 'fair', windFrom: 200 * DEG, hour: 16.5, dayRate: 0 }, boat: p.boat, upgrades: p.upgrades[p.boat] }); this.view.yaw = yaw || 2.4;
    this.panelMoved();
  }
  /** Keep the boat centred in whatever the menu leaves free. */
  panelMoved() {
    const el = this.menus.root.querySelector('.panel') as HTMLElement, open = !this.menus.root.hidden && (!this.sailing || this.menus.page === 'harbour'), r = el.getBoundingClientRect(), side = innerWidth > innerHeight || innerWidth > 760;
    this.view.inset = open ? (side ? { left: r.right, bottom: 0 } : { left: 0, bottom: innerHeight - r.top }) : { left: 0, bottom: this.sailing && !side ? 170 : 0 };
    this.view.resize(); this.menus.placed(); this.menus.globe.layout(...this.menus.free());
  }

  startRace(r: RaceSetup) {
    const p = this.profile, motor = !!BOATS[p.boat].engine, trainer = r.trainer && !motor, alone = trainer && r.alone, n = r.format === 'match' || alone ? 2 : 6, seed = rand(); this.view.mode = 'chase';
    this.begin({ mode: 'race', env: { seed, region: p.region, weather: r.weather, windFrom: (seed % 360) * DEG, hour: 11 + (seed % 7), dayRate: 0 }, boat: p.boat, upgrades: { ...p.upgrades[p.boat] }, ai: alone ? 0 : n - 1, skill: r.skill, trainer, race: { course: r.course, laps: r.laps, length: 1, countdown: BOATS[p.boat].square ? 120 : BOATS[p.boat].hull.loa > 10 && !motor ? 90 : 60, match: r.format === 'match', entries: n } });
  }
  startCruise(c: { weather: WeatherId | 'dynamic'; hour: number; from: string; dark?: boolean }) {
    const p = this.profile, seed = rand(), sea = p.settings.openWater && !this.room ? openSea(peerBroker, p.region, p) : null; this.view.mode = 'chase';
    this.begin({ mode: 'cruise', from: c.from, open: sea?.open, env: sea?.env ?? { seed, region: p.region, weather: c.weather, windFrom: (190 + (seed % 90)) * DEG, hour: c.hour, dayRate: 1 / 240, ...(c.dark && hasDark(p.region) ? { dark: true } : {}) }, boat: p.boat, upgrades: { ...p.upgrades[p.boat] } });
  }
  /** Harbour page. The boat stays in her berth; the world waits. */
  private enterHarbour() { const s = this.session, t = s.dock?.tie; if (!t || this.menus.page) return; const name = s.dock!.harbour; this.laid = { cfg: { ...s.cfg, from: name, berth: t.id }, t: s.env.t, name }; s.paused = true; this.menus.harbour(name); }
  /** Back in the same berth after a look at the boats, or at another hour of the day. */
  berthed(hour?: number) {
    const l = this.laid!, p = this.profile, e = l.cfg.env; if (hour !== undefined) e.hour = (((hour - l.t * e.dayRate) % 24) + 24) % 24; else if (this.sailing) return;
    const sea = l.cfg.open && p.settings.openWater ? openSea(peerBroker, p.region, p) : null;
    this.begin({ ...l.cfg, open: sea?.open, env: sea?.env ?? e, boat: p.boat, upgrades: { ...p.upgrades[p.boat] } }, l.t); this.session.paused = true; this.panelMoved();
  }
  get hour() { return this.session.env.hour; }
  castOff() { this.resume(); this.session.order(CAST); }

  pause() { if (!this.sailing || this.menus.page) return; this.session.paused = true; this.menus.pause(); }
  resume() { this.menus.hide(); this.session.paused = false; }
  private openChart() { if (this.menus.page === 'chart' || this.menus.page === 'world') this.resume(); else if (!this.menus.page) { this.session.paused = true; this.menus.chart(); } }
  again() { const c = this.session.cfg; if (c.race) { const seed = rand(); this.begin({ ...c, env: { ...c.env, seed, windFrom: (seed % 360) * DEG } }); } }
  quit() {
    if (this.room) { if (this.room.host) { this.room.backToLobby(); this.toLobby(); } else this.leaveRoom(); return; }
    this.showBoat(); this.menus.main();
  }

  // ------------------------------------------------------------ friends
  inviteLink() { return `${location.origin}${location.pathname}?join=${this.room!.code}`; }
  async openRoom(code: string | null, cancel?: AbortSignal, host = code === null, tell?: (s: string) => void, key?: string) {
    const p = this.profile, room = await Room.open(code ?? newCode(), host, { name: p.name, boat: p.boat, up: p.upgrades[p.boat], color: p.color, ready: false, ch: p.settings.radio ? HOME : 0, share: 1, fly: 1, soar: 1, swift: 1, run: 1, lands: REGION_IDS.length, sea: 1 }, cancel, tell, key);
    this.room = room; this.radio.attach(room);
    this.saved = { code: room.code, host: room.host, key: room.proof }; keepRoom(this.saved);
    room.onChange = () => { this.radio.render(); if (this.menus.page === 'lobby') this.menus.lobby(); else if (this.menus.page === 'main') this.menus.main(); else if (this.menus.page === 'job') this.menus.rejob(); };
    room.onStart = (i) => this.netStart(i);
    room.onLobby = () => this.toLobby();
    room.onLeave = (id, name) => { if (this.session.cfg.room) { this.session.drop(id); this.hud.toast(tr('{name} left', { name })); } };
    room.onClosed = (why) => {
      // A host that was only reloaded may come back, so a guest keeps the code unless the host said it was over.
      this.radio.attach(null); this.room = null; if (room.ended || room.host) this.forgetRoom();
      const page = this.menus.page; this.menus.notice = why;
      if (page === 'main') this.menus.main(); else if (['boats', 'settings', 'help', 'feedback', 'profiles'].includes(page)) return; else { this.showBoat(); this.menus.friends(why); }
    };
    if (room.host) { room.rules.region = p.region; room.rules.guard = p.settings.guard; }
    history.replaceState(null, '', location.pathname);
    this.menus.lobby();
  }
  hostStart() {
    // Give everyone a different colour.
    const used = new Set<string>(), paint = (c: string) => { const k = used.has(c) ? COLORS.find((q) => !used.has(q)) ?? c : c; used.add(k); return k; };
    const R = this.room!, r = R.rules, racers = R.racers, seed = rand(), ids = r.boat ? [r.boat] : R.members.map((m) => m.boat), big = ids.some((b) => BOATS[b].hull.loa > 10), ship = ids.some((b) => BOATS[b].square), ships = r.mode === 'cruise' ? shipsOf(R.members) : undefined;
    if (r.mode === 'race' && !racers) return;
    R.start({ mode: r.mode, oneDesign: r.oneDesign, boat: r.boat, at: R.now() + 1200, ships, entries: R.members.filter((m) => !ships || ships.some((s) => s.id === m.id)).map((m) => ({ ...m, color: paint(m.color) })),
      env: { seed, region: r.region, weather: r.mode === 'race' && r.weather === 'dynamic' ? 'fair' : r.weather, windFrom: (seed % 360) * DEG, hour: 14, dayRate: r.mode === 'cruise' ? 1 / 240 : 0, ...(r.dark && r.mode === 'cruise' && hasDark(r.region) ? { dark: true } : {}) },
      race: r.mode === 'race' ? { course: r.course, laps: r.laps, length: 1, countdown: ship ? 120 : big ? 90 : 60, match: racers === 2, entries: Math.max(2, racers) } : null });
  }
  private netStart(i: StartInfo) {
    const p = this.profile, me = this.room!.me, id = i.ships ? shipOf(i.ships, me.id)?.id ?? me.id : me.id, her = id === me.id ? undefined : i.entries.find((m) => m.id === id), mine = i.entries.find((m) => m.id === me.id), boat = i.boat ?? (her ?? mine ?? me).boat; this.view.mode = 'chase'; this.room!.patience = 15000;
    this.begin({ mode: i.mode, env: i.env, race: i.race ?? undefined, boat, upgrades: i.oneDesign ? noUpgrades() : { ...(her?.up ?? p.upgrades[boat]) }, room: this.room!, info: i });
    if (!i.boat && !her && FLIES(me.boat) && boat !== me.boat) this.hud.toast(i.mode === 'race' ? tr('Aircraft do not race; you sail the {boat}', { boat: tr(BOATS[boat].name) }) : tr('This room was opened with an older version that does not have this aircraft'));
  }
  /** Back from a race. Somebody who was away in the menus stays where they are. */
  private toLobby() {
    if (!this.room) return; this.room.patience = 90000; this.room.setMe({ ready: false });
    if (this.menus.page === 'lobby' || this.sailing) { this.showBoat(); this.menus.lobby(); } else if (this.menus.page === 'main') this.menus.main();
  }
  leaveRoom() { this.radio.attach(null); this.room?.close(true); this.room = null; this.forgetRoom(); this.showBoat(); this.menus.main(); }
  forgetRoom() { this.saved = null; keepRoom(null); }
  /** Settings and the like are fine in a room; a profile, a solo race or exploring are not. */
  switchProfile(id: string) {
    if (this.room) return;
    this.profiles.select(id); this.applySettings(); this.showBoat();
  }

  // ------------------------------------------------------------ looking around
  private gestures() {
    const el = this.view.renderer.domElement, v = this.view, pts = new Map<number, [number, number]>(); let span = 0;
    el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); span = 0; v.held = true; });
    el.addEventListener('pointermove', (e) => {
      const o = pts.get(e.pointerId); if (!o) return; const dx = e.clientX - o[0], dy = e.clientY - o[1]; pts.set(e.pointerId, [e.clientX, e.clientY]); v.idle = 0;
      // From outside, the boat turns with the finger; through the sailor's eyes, the sea does.
      if (pts.size === 1) { v.yaw += dx * (v.mode === 'helm' && !v.showroom ? 0.006 : -0.006); v.tilt = v.showroom ? clamp(v.tilt + dy * 0.004, -0.6, 1.1) : clamp(v.tilt - dy * 0.006, -1.6, 1.1); }
      else if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (span) v.zoomBy(span / d); span = d; }
    });
    const up = (e: PointerEvent) => { pts.delete(e.pointerId); span = 0; v.held = pts.size > 0; }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => { e.preventDefault(); v.zoomBy(Math.exp(e.deltaY * 0.001)); }, { passive: false });
    for (const t of ['pointerup', 'keydown', 'touchend']) addEventListener(t, () => this.sound.unlock());
    for (const t of ['gesturestart', 'contextmenu', 'dblclick']) document.addEventListener(t, (e) => { if (!(e.target as HTMLElement).closest?.('input, textarea')) e.preventDefault(); });
  }
}

try {
  const app = new App();
  if (import.meta.env.DEV) Object.assign(window, { app });
} catch (e) {
  console.error(e);
  document.getElementById('ui')!.append(h('div.fatal', null, h('h1', null, tr('Windward could not start')), h('p', null, tr('This browser could not open WebGL 2. Try an up-to-date Safari, Chrome or Firefox, or turn hardware acceleration on.'))));
}
