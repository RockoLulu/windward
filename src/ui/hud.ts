import { bendOf } from '../render/bend.ts';
import { Flags } from './strangers.ts';
import { Vector3 } from 'three';
import type { Session } from '../game/session.ts';
import type { Profile } from '../game/profile.ts';
import type { Ctl } from '../game/stations.ts';
import { CAMS, ON_DECK } from '../render/view.ts';
import { fmtTime } from '../sim/race.ts';
import { DETENT, REST, leverAt, leverPos } from '../sim/rib.ts';
import type { Guide, Pt } from '../sim/route.ts';
import { FLIES, FLOATS, WHEELS } from '../sim/boats.ts';
import { ENGINE, SPEEDS, type Glider } from '../sim/glider.ts';
import { STILL } from '../game/soaring.ts';
import { NOTCHES } from '../sim/seaplane.ts';
import type { Aircraft } from '../sim/wings.ts';
import { LIMITS, WATER, type Racer } from '../sim/racer.ts';
import { DEG, TAU, clamp, smooth, vecBearing, wrap } from '../sim/math.ts';
import { REGIONS } from '../sim/world.ts';
import { INK, MAGENTA, drawChart, fit, frameOf, type Frame } from './chart.ts';
import { Dockbar } from './dockbar.ts';
import { Runbar } from './runbar.ts';
import { Seabar } from './seabar.ts';
import { h, icon, put } from './dom.ts';
import { L, low, t, txt } from './lang.ts';
import { Trialbox } from './trialbox.ts';
import { Righting } from './righting.ts';
import { Crewboard, lineOf } from './stations.ts';
import { UNITS, show, unit, type Units } from './units.ts';

export interface HudActions { menu(): void; chart(): void; save(): void; ashore(): void }
/** Slow ahead, as a share of full power. */
const SLOW = 0.35;
/** How long the helm waits for a thumb that lost contact, in seconds. */
const SLIP = 0.15;
/** What there is nothing to do with once the sails are down. */
const SAILING: Ctl[] = ['sheet', 'head', 'kite', 'flat', 'reef', 'hike'];

/** Instruments, touch controls and keyboard for the boat being sailed. */
export class Hud {
  readonly root = h('div.hud');
  private s: Session | null = null;
  private readonly profile: Profile; private readonly act: HudActions;
  private readonly dial = h('canvas.dial', { 'aria-label': L('Wind dial') });
  private readonly mini = h('canvas.mini', { 'aria-label': L('Chart') });
  private readonly speed = h('b'); private readonly speedUnit = h('span'); private readonly windName = h('span'); private readonly cells: Record<string, HTMLElement> = {};
  private readonly race = h('div.racebox'); private readonly clock = h('b.clock'); private readonly leg = h('button.leg', { type: 'button', title: L('Change unit'), onclick: () => this.nextUnit('dist') }); private readonly order = h('ol.order');
  /** The trainer's figures: time lost, and own speed and angle beside the best ones. */
  private readonly lost = h('b'); private readonly mine = [h('b'), h('b')]; private readonly ideal = [h('b'), h('b')];
  private readonly pace = h('div.pace', { hidden: true }, h('p', null, this.lost), h('div', null, h('span'), h('small', null, L('you')), h('small', null, L('best')), h('span', null, L('Speed')), this.mine[0], this.ideal[0], h('span', null, L('Angle')), this.mine[1], this.ideal[1]));
  /** What a hard turn takes from the pilot's sight. */ private readonly faint = h('div.faint', { hidden: true }); private dim = 0;
  private readonly coach = h('div.coach', { role: 'status' }); private readonly toasts = h('div.toasts', { role: 'status' });
  /** Everything the game tells or offers in passing: small, under the instruments, clear of the boat. */
  readonly notices = h('div.notices', null, this.toasts); private readonly dock: Dockbar; private readonly job: Runbar; private readonly sea = new Seabar(); private readonly cross = h('div.cross', { hidden: true });
  private readonly pad = h('div.tiller'); private readonly padLabel = h('span'); private readonly stick = h('i.stick'); private readonly knob = h('i.knob'); private readonly ghost = h('i.ghost');
  /** Sheet position against the best one, high on the screen where the thumb does not cover it. */
  private readonly trim = h('div.trim'); private readonly trimWord = h('b'); private readonly best = h('i.best'); private readonly now = h('i.now');
  /** Way to the waypoint: an arrow in perspective, and a pin where the point itself is in view. */
  private readonly navArrow = arrow3d(); private readonly navDist = h('b', { title: L('Change unit'), onclick: () => this.nextUnit('dist') }); private readonly navHow = h('small'); private readonly nav = h('div.nav', { hidden: true }, this.navArrow, this.navDist, this.navHow);
  /** The buoy to round next, seen through sails and waves, with the way to turn round it. The race guide adds the one after. */
  private readonly marks = [0, 1].map((i) => { const t = h('b'); return { e: h(`div.mark${i ? '.then' : ''}`, { hidden: true }, turnIcon(), t), t, wide: 0, low: false }; });
  /** Instruments and texts that a pin has to keep clear of, measured now and then. */
  private walls: DOMRect[] = []; private readonly flags = new Flags(); private stamp = 0;
  private readonly pin = h('div.pin', { hidden: true }); private readonly proj = new Vector3();
  private readonly sheet: Slider; private readonly board: Slider; private readonly hike: Slider; private readonly throttle: Slider;
  private readonly buttons = h('div.btns'); private readonly btn: Record<string, HTMLButtonElement> = {};
  private readonly people = new Crewboard(() => this.refresh());
  private readonly depthName = h('span'); /** Feet on the rudder, for whoever flies by hand. */ private readonly feet = h('div.pedals', { hidden: true }, h('i.track'), h('i.sole'), h('span')); private feetId: number | null = null; private feetX = 0; private press = 0;
  private readonly heelName = h('span'); private readonly vmgName = h('span'); private readonly aglName = h('span');
  private readonly righting = new Righting(); private readonly trial = new Trialbox();
  private readonly keys = new Set<string>();
  /** Manual crew weight, 0 to leeward of centre .. 1 fully hiked to windward. */
  private weight = 0.5; /** The contact that steers, null for none. Safari counts contacts from anywhere, also below zero. */ private padId: number | null = null; private padX = 0; private padSteer = 0; /** The same up and down, on the stick of an aircraft: + is towards the player. */ private padY = 0; private padPull = 0; /** Every contact on the helm and where it is; a rolling thumb can be two. */ private touches = new Map<number, [number, number]>(); /** Seconds until a helm that was let go centres. */ private slip = 0; private left = -1e9; /** What the thumb did, for feedback: a jump that stays can then be told apart. */ private grip = { grabs: 0, splits: 0, cancels: 0, gaps: [] as number[], step: 0 }; private slow = 0; private drawn = 0; private frame: Frame | null = null; private post = ''; /** A key has brought the lever to neutral and is still down. */ private stop = false;

  constructor(profile: Profile, act: HudActions) {
    this.profile = profile; this.act = act;
    const cell = (k: string, label: (() => string) | HTMLElement, u?: keyof Units | (() => keyof Units)) => (u ? h('button.cell', { type: 'button', title: L('Change unit'), onclick: () => this.nextUnit(typeof u === 'function' ? u() : u) }, label instanceof HTMLElement ? label : h('span', null, label), (this.cells[k] = h('b'))) : h('div.cell', null, label instanceof HTMLElement ? label : h('span', null, label), (this.cells[k] = h('b'))));
    this.sheet = new Slider(txt('Sheet'), txt('ease'), txt('pull in'), (v) => { if (this.s) lineOf(this.s).set(1 - v); });
    this.board = new Slider(txt('Board'), txt('up'), txt('down'), (v) => { if (this.s) this.s.player.c.board = v; });
    this.hike = new Slider(txt('Weight'), txt('hike out'), txt('inboard'), (v) => { this.weight = v; });
    this.throttle = new Slider(txt('Throttle'), txt('ahead'), txt('astern'), (v) => { if (!this.s) return; const c = this.s.player.c; if (!this.glider) c.motor = leverAt(v); else if (c.engine === ENGINE.runs) c.motor = v; else c.flaps = 1 - v; }); this.throttle.root.classList.add('lever');
    const b = (k: string, label: string, ic: string, fn: () => void) => (this.btn[k] = h('button.tool', { type: 'button', title: L(label), 'aria-label': L(label), onclick: () => { fn(); this.refresh(); } }, icon(ic), h('span', null, L(label))));
    const c = () => this.s!.player.c;
    this.buttons.append(
      b('auto', txt('Auto trim'), 'auto', () => lineOf(this.s!).toggle()),
      b('hold', txt('Hold'), 'hold', () => this.toggleHold()),
      b('kite', txt('Gennaker'), 'kite', () => { c().kite = !c().kite; }),
      b('flat', txt('Flatten'), 'flat', () => { c().flat = c().flat > 0.5 ? 0 : 1; }),
      b('reef', txt('Reef'), 'reef', () => this.reef()),
      b('hike', txt('Auto hike'), 'hike', () => { this.setHike(!this.own().autoHike); }),
      b('motor', txt('Engine'), 'motor', () => this.ahead()), b('astern', txt('Astern'), 'astern', () => this.astern()),
      b('flaps', txt('Flaps'), 'flaps', () => this.flaps()), b('skegs', txt('Rudders'), 'skegs', () => { c().skegs = !c().skegs; }),
      b('power', txt('Engine out'), 'power', () => this.power()), b('wheel', txt('Wheel'), 'wheel', () => { c().skegs = !c().skegs; }),
      b('guide', txt('Guide'), 'guide', () => { const S = this.profile.settings; S.guide = !S.guide; this.act.save(); }),
      b('fast', txt('Speed up'), 'fast', () => { if (this.s!.meet) { this.toast(t('Time cannot be sped up among other players: you all share one clock')); return; } this.s!.speed = this.s!.speed === 1 ? 2 : this.s!.speed === 2 ? 3 : 1; }),
      b('lamps', txt('Lights'), 'lamps', () => this.job.light()), this.people.button);
    this.pad.append(h('i.track'), this.stick, this.ghost, this.knob, this.padLabel);
    this.race.append(this.clock, this.leg, this.pace, this.order);
    this.trim.append(this.trimWord, h('div.scale', null, this.best, this.now));
    // Marks first, so that instruments cover them.
    this.notices.append(this.trial.root, this.flags.card); this.root.append(this.faint, this.flags.root, ...this.marks.map((m) => m.e),
      h('div.top', null,
        h('div.inst', null, this.dial, h('div.nums', null, h('div.speed', null, h('button.knots', { type: 'button', title: L('Change unit'), onclick: () => this.nextUnit('speed') }, this.speed, this.speedUnit), cell('depth', this.depthName, () => (this.plane?.airborne ? 'height' : 'depth'))), h('div.cells', null, cell('hdg', L('Heading'), 'heading'), cell('wind', this.windName, 'wind'), cell('heel', this.heelName), cell('vmg', this.vmgName, 'speed'), cell('climb', L('Climb'), 'climb'), cell('agl', this.aglName, 'height')))),
        this.race,
        h('div.corner', null, this.mini, h('div.sys', null,
          h('button.tool', { type: 'button', 'aria-label': L('Change camera'), title: L('Camera (C)'), onclick: () => this.camera() }, icon('camera')),
          h('button.tool', { type: 'button', 'aria-label': L('Menu'), title: L('Menu (Esc)'), onclick: () => this.act.menu() }, icon('menu'))))),
      this.pin, this.cross, this.nav, this.trim, this.notices, this.coach, this.righting.root,
      this.people.root, h('div.left', null, this.buttons, this.pad, this.people.stick),
      h('div.rightside', null, this.hike.root, this.board.root, this.sheet.root, this.throttle.root), b('cargo', txt('Throw'), 'cargo', () => this.job.press()), this.feet);
    this.mini.addEventListener('click', () => this.act.chart());
    this.bindPad(); this.bindFeet(); this.bindKeys();
    this.dock = new Dockbar(act.ashore); this.job = new Runbar(this.btn.cargo, this.btn.lamps); this.notices.prepend(this.job.root, this.dock.root, this.sea.root); this.root.hidden = true;
  }

  attach(s: Session | null) {
    this.s = s; this.frame = null; this.root.hidden = !s; this.keys.clear(); this.letGo(true); this.toasts.replaceChildren();
    if (!s) return;
    const p = s.player, sp = p.spec;
    this.post = ''; if (sp.square) p.c.autoHike = true; const fly = FLIES(sp.id); this.root.classList.toggle('flies', fly);
    for (const k of ['heel', 'vmg']) this.cells[k].parentElement!.hidden = fly; for (const k of ['climb', 'agl']) this.cells[k].parentElement!.hidden = !fly; this.dial.setAttribute('aria-label', fly ? t('Artificial horizon') : t('Wind dial'));
    this.btn.fast.hidden = !!s.race || !!s.cfg.room; this.btn.fast.classList.toggle('off', !!s.meet); this.race.hidden = !s.race; this.btn.guide.hidden = !s.race || !s.me; this.root.classList.toggle('racing', !!s.race);
    // The trainer takes the place of the guide.
    if (s.tutor) this.btn.guide.hidden = true; this.pace.hidden = !s.tutor; this.root.classList.toggle('coached', !!s.tutor); this.order.hidden = !!s.race && s.race.racers.length < 2;
    const helm = this.helm(); this.pad.classList.toggle('real', helm === 'tiller'); this.pad.classList.toggle('wheel', helm === 'wheel'); this.pad.classList.toggle('bar', helm === 'handlebar'); this.pad.classList.toggle('yoke', helm === 'stick');
    this.people.attach(s); this.labels();
    this.dock.attach(s); this.job.attach(s); this.sea.attach(s); this.righting.attach(s); this.refresh();
  }
  /** The words that depend on the boat; run again when the language changes. */
  private labels() {
    const s = this.s; if (!s) return; const sp = s.player.spec, helm = this.helm();
    this.board.name(sp.board.type === 'lifting' ? txt('Keel') : txt('Board'), txt('up'), txt('down')); if (sp.square) this.sheet.name(txt('Yards'), txt('square'), txt('brace up')); else this.sheet.name(txt('Sheet'), txt('ease'), txt('pull in'));
    const kite = sp.kite?.pole ? t('Spinnaker') : t('Gennaker'); put(this.btn.kite.lastChild as HTMLElement, kite); this.btn.kite.title = kite; this.btn.kite.setAttribute('aria-label', kite);
    put(this.btn.motor.lastChild as HTMLElement, sp.hull.loa < 6 ? t('Paddle') : t('Engine'));
    put(this.heelName, sp.engine ? t('Revs') : t('Heel')); put(this.vmgName, sp.engine ? t('Over ground') : t('VMG')); put(this.padLabel, helm === 'tiller' ? t('tiller') : helm === 'wheel' ? t('wheel') : helm === 'handlebar' ? t('handlebar') : helm === 'stick' ? '' : t('steer')); put(this.depthName, WHEELS(sp.id) ? t('Height') : t('Depth')); put(this.aglName, t('Revs')); put(this.feet.lastChild as HTMLElement, t('pedals')); this.feet.setAttribute('aria-label', t('Rudder pedals: drag left or right'));
    if (!this.glider) this.throttle.name(txt('Throttle'), txt('ahead'), FLOATS(sp.id) ? txt('paddle') : txt('astern')); else if (s.player.c.engine === ENGINE.runs) this.throttle.name(txt('Throttle'), txt('full'), txt('idle')); else this.throttle.name(txt('Airbrakes'), txt('in'), txt('out')); this.throttle.root.classList.toggle('lever', !this.glider); this.root.classList.toggle('soars', !!this.glider);
    this.pad.setAttribute('aria-label', helm === 'tiller' ? t('Tiller: push it left to turn right, and right to turn left') : helm === 'handlebar' ? t('Handlebar: drag left or right to steer') : helm === 'stick' ? t('Stick: sideways banks and steers, up and down lowers and lifts the nose') : helm === 'wheel' ? t('Wheel: drag left or right to steer') : t('Drag left or right to steer'));
  }
  /** The language changed: everything that was written once is written again. */
  relang() { this.labels(); this.people.relang(); this.righting.relang(); this.dock.relang(); this.job.relang(); this.sea.relang(); for (const q of [this.sheet, this.board, this.hike, this.throttle]) q.relang(); this.post = ''; this.refresh(); this.slow = 0; }
  toast(text: string, kind = 'info') {
    for (const o of [...this.toasts.children]) if (o.textContent === text) o.remove();
    const e = h(`div.toast.${kind === 'radio' ? 'call' : kind}`, null, text); this.toasts.append(e);
    while (this.toasts.children.length > 2) this.toasts.firstChild!.remove();
    const ms = Math.min(4200, 1800 + text.length * 45); setTimeout(() => e.classList.add('gone'), ms); setTimeout(() => e.remove(), ms + 500);
  }

  // ------------------------------------------------------------ input
  private get units() { return this.profile.settings.units; }
  private nextUnit(k: keyof Units) { const u = this.units; u[k] = (u[k] + 1) % UNITS[k].length; this.slow = 0; (document.activeElement as HTMLElement | null)?.blur(); this.act.save(); }
  private toggleHold() { const s = this.s!; s.hold = s.hold === null ? s.player.heading : null; this.padPull = 0; if (s.hold === null) this.padSteer = 0; }
  private get plane() { const p = this.s?.player; return p && FLIES(p.spec.id) ? (p.engine as Aircraft) : null; }
  private get racer() { const p = this.s?.player; return p?.spec.id === 'racer' ? (p.engine as Racer) : null; }
  private get glider() { const p = this.s?.player; return p && WHEELS(p.spec.id) ? (p.engine as Glider) : null; }
  /** The engine button does whatever comes next: out, start, stop, in. */
  private power() { const c = this.s!.player.c; c.engine = (c.engine + 1) % 4; c.motor = 0; if (c.engine === ENGINE.runs) c.flaps = 0; this.labels(); }
  /** In the order of a flight: up once she is away, down for landing, back to the middle to go round. */
  private flaps() { if (this.s!.player.spec.id === 'racer') return; const c = this.s!.player.c, i = NOTCHES.reduce((a, v, k) => (Math.abs(v - c.flaps) < Math.abs(NOTCHES[a] - c.flaps) ? k : a), 0); c.flaps = NOTCHES[i === 1 ? 0 : i === 0 ? 2 : 1]; }
  private reef() { const p = this.s!.player, c = p.c; c.reef = (Math.round(c.reef) + 1) % (p.spec.reefs + 1); if (p.spec.square) this.toast(t([txt('All sail set'), txt('Royals and light staysails in'), txt('Topgallants in'), txt('Courses in: topsails and lower staysails')][c.reef])); }
  /** One notch at a time like an engine lever, always through neutral. A paddle has no slow. */
  private ahead() { const c = this.s!.player.c, slow = this.s!.player.spec.hull.loa < 6 ? 1 : SLOW; c.motor = c.motor < 0 ? 0 : c.motor === 0 ? slow : c.motor < 0.5 ? 1 : 0; }
  private astern() { const c = this.s!.player.c, slow = this.s!.player.spec.hull.loa < 6 ? 0 : SLOW; c.motor = c.motor > 0.5 ? slow : c.motor === 0 ? -0.6 : 0; }
  /** The lever astern comes up where it is needed: with the engine on, near a harbour and aground. */
  private handy() { const s = this.s!; return !s.dock?.tie && (s.player.c.motor !== 0 || !!s.harbour || !!s.dock?.close || s.player.aground); }
  private camera() { const v = this.s!.view; const l = this.s!.company ? ON_DECK : CAMS; v.mode = l[(l.indexOf(v.mode) + 1) % l.length]; v.yaw = v.tilt = 0; v.zoom = 1; v.cut(); }
  /** Whose weight the slider moves: the crew's, or on a shared skiff the player's own. */
  private own() { const s = this.s!; return s.company && s.player.spec.board.type === 'daggerboard' ? s.company.body : s.player.c; }
  private setHike(auto: boolean) { const p = this.s!.player, o = this.own(); o.autoHike = auto; if (!auto) this.weight = clamp(((o === p.c ? p.hike : o.hike) * (Math.sign(p.twa) || 1) + 0.4) / 1.4, 0, 1); }
  private refresh() {
    const s = this.s; if (!s) return; const c = s.player.c, on = (k: string, v: boolean, label?: string) => { this.btn[k].setAttribute('aria-pressed', String(v)); if (label) put(this.btn[k].lastChild as HTMLElement, label); };
    on('auto', !!lineOf(s).auto); on('hold', s.hold !== null); on('kite', c.kite); on('flat', c.flat > 0.5); on('reef', c.reef > 0, c.reef ? t('Reef {n}', { n: c.reef }) : t('Reef')); on('hike', this.own().autoHike); on('guide', this.profile.settings.guide);
    const m = s.player.spec.hull.loa < 6 ? t('Paddle') : t('Engine'); on('motor', c.motor > 0, c.motor > 0.5 ? t('Ahead') : c.motor > 0 ? t('Slow') : m); on('astern', c.motor < 0); this.btn.astern.hidden = !!s.race || !!s.player.engine || !s.may('motor') || !this.handy(); on('fast', s.speed > 1, s.speed > 1 ? t('{n}× speed', { n: s.speed }) : t('Speed up'));
    // Everybody finds the controls of their own station; the rest is somebody else's job.
    const bare = s.player.stow, fast = !!s.dock?.tie, may = (...l: Ctl[]) => l.some((q) => s.may(q) && !(bare && SAILING.includes(q)) && !fast), sp = s.player.spec, power = !!sp.engine, line = !power && may('sheet', 'head'), free = s.company?.station?.job !== 'helm' && !!s.company;
    this.pad.hidden = !may('steer') || free; this.sheet.root.hidden = !line; this.btn.auto.hidden = !line; this.btn.hold.hidden = !may('steer'); this.btn.kite.hidden = !sp.kite || !may('kite'); this.btn.flat.hidden = !!sp.square || power || !may('flat'); this.btn.reef.hidden = !sp.reefs || !may('reef'); this.btn.motor.hidden = !!s.race || power || !may('motor'); this.throttle.root.hidden = !power || !may('motor'); this.btn.hike.hidden = !!sp.square || power || !may('hike');
    const fly = FLIES(sp.id); this.btn.flaps.hidden = !FLOATS(sp.id) || sp.id === 'racer' || fast || !s.may('motor'); this.btn.skegs.hidden = !FLOATS(sp.id) || fast || c.assist || !s.may('motor'); this.feet.hidden = !fly || fast || !this.bare() || !s.may('steer') || free; on('flaps', c.flaps > 0.1, c.flaps < 0.2 ? t('Flaps up') : c.flaps < 0.8 ? t('Flaps 1') : t('Flaps 2')); on('skegs', c.skegs); const wheels = WHEELS(sp.id) && s.may('motor'); this.btn.power.hidden = this.btn.wheel.hidden = !wheels; if (wheels) { on('power', c.engine > 0, [t('Engine out'), t('Start engine'), t('Stop engine'), t('Engine in')][c.engine]); this.btn.power.setAttribute('aria-label', this.btn.power.textContent!); on('wheel', c.skegs, c.skegs ? t('Wheel out') : t('Wheel in')); } this.root.classList.toggle('feet', !this.feet.hidden);
    this.board.root.hidden = sp.board.type === 'fixed' || !sp.board.travel || !may('board'); this.root.classList.toggle('onfoot', free); if (!sp.square) this.sheet.name(lineOf(s).head ? (s.player.kiteUp > 0.5 ? txt('Kite') : txt('Jib')) : s.company?.watch.split ? txt('Main') : txt('Sheet'));
    const lazy = power || this.own().autoHike || !may('hike'); this.hike.root.hidden = lazy; this.root.classList.toggle('three', !lazy && !this.board.root.hidden);
  }
  private bindPad() {
    const p = this.pad;
    // The helm is taken up where it stands, also from the autopilot.
    const grab = (id: number, x: number, y: number) => { this.padId = id; this.padX = x - this.padSteer * this.reach(); this.padY = y - this.padPull * this.rise(); };
    p.addEventListener('pointerdown', (e) => {
      e.preventDefault(); p.setPointerCapture(e.pointerId); this.touches.set(e.pointerId, [e.clientX, e.clientY]); if (this.padId !== null) return;
      const s = this.s; if (s && s.hold !== null) { this.padSteer = clamp(s.steer * (this.helm() === 'tiller' ? -1 : 1), -1, 1); s.hold = null; }
      const gap = e.timeStamp - this.left; this.grip.grabs++; if (gap < 600) this.grip.gaps.push(Math.round(gap)); grab(e.pointerId, e.clientX, e.clientY); p.classList.add('on'); this.refresh();
    });
    p.addEventListener('pointermove', (e) => { if (!this.touches.has(e.pointerId)) return; this.grip.step = Math.max(this.grip.step, Math.abs(e.clientX - this.touches.get(e.pointerId)![0])); this.touches.set(e.pointerId, [e.clientX, e.clientY]); if (e.pointerId === this.padId) { this.padSteer = clamp((e.clientX - this.padX) / this.reach(), -1, 1); if (this.plane) this.padPull = clamp((e.clientY - this.padY) / this.rise(), -1, 1); } });
    const up = (e: PointerEvent) => { if (!this.touches.delete(e.pointerId) || e.pointerId !== this.padId) return; if (e.type === 'pointercancel') this.grip.cancels++; const [next] = this.touches; if (next) { this.grip.splits++; grab(next[0], ...next[1]); } else { this.left = e.timeStamp; this.letGo(); } };
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) p.addEventListener(t, up);
  }
  get helmReport() { const g = this.grip; return `${g.grabs} grabs, ${g.splits} split, ${g.cancels} cancelled, biggest step ${g.step.toFixed(0)} px${g.gaps.length ? `, gaps ${g.gaps.slice(-8).join(' ')} ms` : ''}`; }
  /** The hand leaves the helm. A thumb that rolls loses contact for a moment, so the helm waits a little before it centres. */
  private letGo(now = false) { this.padId = null; this.pad.classList.remove('on'); this.slip = now ? 0 : SLIP; if (now) { this.touches.clear(); this.padSteer = this.padPull = 0; } }
  /** Rudder pedals under the other thumb; they always come back to the middle. */
  private bindFeet() {
    const f = this.feet, off = (e: PointerEvent) => { if (e.pointerId === this.feetId) { this.feetId = null; this.press = 0; f.classList.remove('on'); } };
    f.addEventListener('pointerdown', (e) => { e.preventDefault(); if (this.feetId !== null) return; f.setPointerCapture(e.pointerId); this.feetId = e.pointerId; this.feetX = e.clientX; f.classList.add('on'); }); f.addEventListener('pointermove', (e) => { if (e.pointerId === this.feetId) this.press = clamp((e.clientX - this.feetX) / (f.clientWidth * 0.36), -1, 1); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) f.addEventListener(t, off);
  }
  private bare() { return this.profile.settings.steering === 'real'; }
  /** What the hand is on: with real steering, sailing boats under nine metres have a tiller. */
  private helm() { return this.plane ? 'stick' : this.profile.settings.steering !== 'real' ? 'steer' : this.s!.player.spec.engine?.drive === 'jet' ? 'handlebar' : this.s!.player.spec.hull.loa < 9 && !this.s!.player.spec.engine ? 'tiller' : 'wheel'; }
  private reach() { return this.pad.clientWidth * 0.4; }
  private rise() { return this.pad.clientHeight * 0.36; }
  private bindKeys() {
    addEventListener('keydown', (e) => {
      const s = this.s; if (!s || s.paused || (e.target as HTMLElement).closest?.('input,select,textarea')) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key, c = s.player.c;
      if (k.startsWith('Arrow') || k === ' ') e.preventDefault();
      if (this.people.key(k)) { this.refresh(); return; }
      if (['a', 'd', 'ArrowLeft', 'ArrowRight'].includes(k) && s.may('steer')) s.hold = null; if (this.plane && (k === 'ArrowUp' || k === 'ArrowDown') && s.may('steer')) s.hold = null;
      this.keys.add(k); if (e.repeat) return;
      if (this.glider && 'fnj'.includes(k)) { if (s.may('motor')) { if (k === 'f') c.flaps = c.flaps > 0.5 ? 0 : 1; else if (k === 'n') this.power(); else c.skegs = !c.skegs; } }
      else if (this.plane && k === 'f' && s.may('motor') && !s.dock?.tie) this.flaps(); else if (this.plane && k === 'j') { if (s.may('motor') && !c.assist) c.skegs = !c.skegs; }
      else if (k === 'g' && s.player.spec.kite && s.may('kite')) c.kite = !c.kite;
      else if (k === 't' && (s.may('sheet') || s.may('head'))) lineOf(s).toggle();
      else if (k === 'n' && s.player.engine) { if (s.may('motor')) { c.motor = 0; this.stop = true; } }
      else if (k === 'x' && s.may('flat') && !s.player.spec.square) c.flat = c.flat > 0.5 ? 0 : 1;
      else if (k === 'v' && s.player.spec.reefs && s.may('reef')) this.reef();
      else if (k === 'c') this.camera(); else if (k === 'h' && s.may('steer')) this.toggleHold(); else if (k === 'm') this.act.chart(); else if (k === 'l' && s.race && !s.tutor) this.btn.guide.click();
      else if (k === 'n' && !s.race && s.may('motor')) this.ahead(); else if (k === 'j' && !s.race && s.may('motor')) this.astern(); else if (k === 'k') this.dock.press(); else if (k === 'o') this.job.press(); else if (k === 'p') this.sea.press(); else if (k === 'i') this.job.light(); else if (k === ' ') this.righting.press();
      this.refresh();
    });
    addEventListener('keyup', (e) => { const k = e.key.length === 1 ? e.key.toLowerCase() : e.key; this.keys.delete(k); if (k === ' ') this.righting.release(); });
    addEventListener('blur', () => { this.keys.clear(); });
  }

  // ------------------------------------------------------------ per frame
  update(dt: number) {
    const s = this.s; if (!s) return; { const g = this.racer?.grey ?? 0; if (Math.abs(g - this.dim) > 0.01 || !g !== !this.dim) { this.dim = g; this.faint.style.opacity = g.toFixed(2); this.faint.hidden = !g; } }
    const p = s.player, c = p.c, K = this.keys, has = (...k: string[]) => k.some((q) => K.has(q));
    const steers = s.may('steer'), sig = `${s.company?.station?.id ?? s.company?.me.id ?? ''}${[...'sheet head board kite reef flat motor steer hike'.split(' ')].map((q) => +s.may(q as Ctl)).join('')}${+(p.kiteUp > 0.5)}${+this.handy()}${+!!s.dock?.tie}${+p.stow}${this.glider ? `${c.engine}${+c.skegs}` : ''}`; if (sig !== this.post) { this.post = sig; if (this.glider) this.labels(); this.refresh(); if (this.pad.hidden) this.letGo(true); }
    const line = lineOf(s), trims = p.engine ? s.may('motor') && !s.dock?.tie : s.may('sheet') || s.may('head'), foot = !!s.company && s.company.station?.job !== 'helm', post = foot && trims;
    this.dock.update(); this.job.update(); this.sea.update(); this.righting.update(dt); this.root.classList.toggle('swim', this.righting.open); this.people.update(dt, foot ? [(has('ArrowRight') || (!post && has('d')) ? 1 : 0) - (has('ArrowLeft') || (!post && has('a')) ? 1 : 0), (has('ArrowUp') || (!post && has('w')) ? 1 : 0) - (has('ArrowDown') || (!post && has('s')) ? 1 : 0)] : [0, 0]);
    const key = !steers ? 0 : (has('d', 'ArrowRight') ? 1 : 0) - (has('a', 'ArrowLeft') ? 1 : 0);
    if (this.padId === null) { // Keys ramp like a hand on the tiller.
      if (key) this.padSteer = clamp(this.padSteer + key * dt * (Math.sign(key) !== Math.sign(this.padSteer) ? 5 : 2.2), -1, 1);
      else if (this.slip > 0) { if ((this.slip -= dt) <= 0 && !this.profile.settings.holdHelm) this.padSteer = 0; } else if (!this.profile.settings.holdHelm) this.padSteer *= Math.exp(-dt * 9);
      if (this.plane) { const pull = !steers || foot ? 0 : (has('ArrowDown') ? 1 : 0) - (has('ArrowUp') ? 1 : 0); if (pull) this.padPull = clamp(this.padPull + pull * dt * (Math.sign(pull) !== Math.sign(this.padPull) ? 5 : 1.8), -1, 1); else if (this.slip <= 0 && !this.profile.settings.holdHelm) this.padPull *= Math.exp(-dt * 9); }
    }
    // A tiller points the opposite way to the rudder blade.
    const helm = this.helm(), dir = helm === 'tiller' ? -1 : 1; if (s.hold === null && steers) s.steer = this.padSteer * dir;
    // Up and down is felt from an eighth of the way on, so that a thumb that only steers does not pull her nose about.
    if (this.plane && s.hold === null && steers) { const q = Math.abs(this.padPull); s.stick = Math.sign(this.padPull) * (q < 0.12 ? 0 : (q - 0.12) / 0.88) * (this.profile.settings.upIsUp ? -1 : 1); }
    if (this.plane) { const k = (has('e') ? 1 : 0) - (has('q') ? 1 : 0); if (this.feetId === null) this.press = k ? clamp(this.press + k * dt * 3.5, -1, 1) : this.press * Math.exp(-dt * 10); s.pedals = this.bare() && steers ? this.press : 0; (this.feet.children[1] as HTMLElement).style.transform = `translateX(${(this.press * this.feet.clientWidth * 0.36).toFixed(1)}px)`; }
    const up = foot || this.plane ? ['w'] : ['w', 'ArrowUp'], down = foot || this.plane ? ['s'] : ['s', 'ArrowDown'], sh = trims ? (has(...up) ? 1 : 0) - (has(...down) ? 1 : 0) : 0;
    const G = this.glider; if (G) {
      const runs = c.engine === ENGINE.runs; if (sh) { if (runs) c.motor = clamp(c.motor + sh * dt * 0.55, 0, 1); else c.flaps = clamp(c.flaps - sh * dt * 0.8, 0, 1); }
      this.throttle.set(runs ? c.motor : 1 - c.flaps, runs ? G.lever : 1 - G.brakes, null);
    } else if (p.engine) {
      // The keys move the lever and stop at neutral; let go and press again to pass it.
      if (!sh) this.stop = false; else if (!this.stop) { const m = leverAt(clamp(leverPos(c.motor) + sh * dt * 0.55, 0, 1)); if (c.motor && m * c.motor <= 0) { c.motor = 0; this.stop = true; } else c.motor = m || sh * (DETENT + 0.01); }
      this.throttle.set(leverPos(c.motor), leverPos(p.engine.lever), REST);
    } else if (sh && line.sail) { const a = line.auto; line.set((a ? line.sail.pos : line.value) + sh * dt * 0.75); if (a) this.refresh(); }
    const bo = (has('r') ? 1 : 0) - (has('f') ? 1 : 0); if (bo && p.spec.board.type !== 'fixed' && s.may('board')) c.board = clamp(c.board + bo * dt * 0.8, 0, 1);
    const hi = (has('e') ? 1 : 0) - (has('q') ? 1 : 0); const own = this.own(); if (hi && !p.engine && s.may('hike') && !p.spec.square) { if (own.autoHike) { this.setHike(false); this.refresh(); } this.weight = clamp(this.weight + hi * dt * 1.1, 0, 1); }
    const wind = Math.sign(p.twa) || 1; if (!own.autoHike && s.may('hike')) { if (own !== c && s.company!.push[1]) this.weight = clamp((own.hike * wind + 0.4) / 1.4, 0, 1); else own.hike = (this.weight * 1.4 - 0.4) * wind; }

    const kx = s.steer * dir * this.reach(); this.knob.style.transform = helm === 'stick' ? `translate(${kx.toFixed(1)}px, ${((s.hold === null ? this.padPull : -c.stick * (this.profile.settings.upIsUp ? 1 : -1)) * this.rise()).toFixed(1)}px)` : `translateX(${kx.toFixed(1)}px)${helm === 'wheel' ? ` rotate(${(s.steer * 150).toFixed(0)}deg)` : helm === 'handlebar' ? ` rotate(${(s.steer * 35).toFixed(0)}deg)` : ''}`;
    if (helm === 'tiller') { const y = this.pad.clientHeight / 2; this.stick.style.height = `${Math.hypot(kx, y).toFixed(1)}px`; this.stick.style.transform = `rotate(${Math.atan2(kx, y).toFixed(3)}rad)`; }
    this.ghost.style.transform = `translateX(${((p.rudder / (p.spec.rudder.max * DEG)) * dir * this.reach()).toFixed(1)}px)`;
    if (this.plane) this.ghost.style.transform = `translate(${(this.plane.ailerons * this.reach()).toFixed(1)}px, ${(this.plane.elevator * (this.profile.settings.upIsUp ? -1 : 1) * this.rise()).toFixed(1)}px)`;
    const main = line.sail, hint = trims && this.profile.settings.trimHints && main?.auto !== undefined && !line.auto;
    if (main) this.sheet.set(1 - (line.auto ? main.pos : line.value), 1 - main.pos, hint ? 1 - (main.auto ?? 0) : null);
    // The scale runs the same way as the slider: easing goes up.
    this.trim.hidden = !hint || p.capsized || p.stow;
    if (!this.trim.hidden) {
      const best = main?.auto ?? 0, off = line.value - best, good = Math.abs(off) < (this.trim.classList.contains('ok') ? 0.1 : 0.07);
      this.trim.classList.toggle('ok', good); put(this.trimWord, good ? t('Good') : off > 0 ? t('Pull in') : t('Ease'));
      this.best.style.top = `${((1 - best) * 100).toFixed(1)}%`; this.now.style.top = `${((1 - line.value) * 100).toFixed(1)}%`;
    }
    this.board.set(c.board, p.board, null); this.hike.set(this.weight, clamp(((own === c ? p.hike : s.company!.me.hike) * wind + 0.4) / 1.4, 0, 1), null);
    this.drawn += dt; if (this.drawn > 1 / 30) { this.drawn = 0; if (this.plane) this.drawHorizon(this.plane); else this.drawDial(); }
    this.slow -= dt; if (this.slow > 0) return; this.slow = 0.12;

    const U = this.units;
    put(this.speed, show(U, 'speed', Math.abs(p.stw))); put(this.speedUnit, unit(U, 'speed')); put(this.cells.hdg, show(U, 'heading', p.heading)); put(this.windName, t('Wind {unit}', { unit: unit(U, 'wind') })); put(this.cells.wind, `${show(U, 'wind', p.tws)} · ${Math.round(Math.abs(p.twa) / DEG)}°`);
    this.trial.update(s, this.profile);
    if (p.engine) { put(this.cells.heel, s.dock?.tie ? t('Off') : String(Math.round(p.engine.rpm / 50) * 50)); put(this.cells.vmg, show(U, 'speed', p.sog)); } else { put(this.cells.heel, `${Math.round(Math.abs(p.heel) / DEG)}°`); put(this.cells.vmg, show(U, 'speed', p.vmg)); }
    const E = this.plane, Z = this.racer; if (E) {
      /* Lying still in a breeze she makes no way: what the air does counts once she runs. */ const run = E.airborne && E.agl > 1 ? 1 : smooth(4, 12, p.stw); put(this.speed, show(U, 'speed', p.sog + (E.airspeed - p.sog) * run)); this.speed.classList.toggle('hot', !!G && E.airspeed > SPEEDS.never * 0.93 || !!Z && E.airspeed > LIMITS.warn || E.horn || E.stall > 0.35 && E.airborne); put(this.cells.climb, show(U, 'climb', E.airborne ? (G ? G.vario : E.climbing) : 0)); const near = !Z && E.airborne && (E.agl < 150 || E.agl < p.y * 0.6);
      put(this.aglName, near ? t('Above ground') : t('Revs')); put(this.cells.agl, near ? show(U, 'height', E.agl) : s.dock?.tie ? t('Off') : String(Math.round(E.rpm / 50) * 50)); put(this.depthName, E.airborne || G ? t('Height') : t('Depth')); if (Z) { put(this.aglName, t('Coolant')); put(this.cells.agl, `${Math.round(Z.coolant)} °C`); } this.cells.agl.classList.toggle('hot', !!Z && Z.coolant > WATER.warn); if (G && !near && G.out < 0.1) { put(this.aglName, t('Reach')); put(this.cells.agl, show(U, 'dist', Math.max(0, E.agl) * STILL)); }
    }
    this.cells.heel.classList.toggle('hot', !p.engine && Math.abs(p.heel) / DEG > p.spec.heelTarget + (p.spec.flight ? 22 : 12));
    const high = !!E?.airborne || !!G; put(this.cells.depth, high ? show(U, 'height', p.y - 1.1) : show(U, 'depth', s.sounder.depth)); this.cells.depth.className = high ? '' : ['', 'low', 'danger'][s.sounder.level];
    put(this.coach, this.profile.settings.trimHints || p.aground ? s.coach : ''); this.coach.hidden = !this.coach.textContent || this.righting.open;
    const r = s.race;
    if (r || this.flags.busy) { this.walls = [this.nav, this.race, this.trim, ...this.root.querySelectorAll('.toast, .dock, .who, .inst, .mini, .sys, .rightside, .left, .capsize')].map((e) => e.getBoundingClientRect()).filter((q) => q.width); for (const m of this.marks) if (!m.e.hidden) m.wide = m.t.offsetWidth; }
    if (r && s.me) {
      const rt = s.raceT; put(this.clock, rt < 0 ? `−${fmtTime(Math.ceil(-rt))}` : fmtTime(s.me.finish ?? rt)); this.clock.classList.toggle('hot', rt < 0 && rt > -10);
      const tg = r.target(s.me), d = Math.hypot(tg.x - p.x, tg.z - p.z);
      put(this.leg, s.me.finish !== null ? s.me.added ? t('Finished, {n} s added', { n: s.me.added }) : t('Finished') : s.me.penalty > 0 ? t('Penalty: {n}° to turn', { n: Math.ceil(360 - Math.abs(s.me.spin) / DEG) }) : rt < 0 ? t('Start line {dist}', { dist: show(U, 'dist', d) }) : !s.me.started ? t('Cross the line') : t('{mark} {dist}', { mark: t(tg.name), dist: show(U, 'dist', d) })); this.leg.classList.toggle('hot', s.me.penalty > 0);
      if (s.tutor) this.figures(s);
      const rk = r.ranking().slice(0, 6), key2 = rk.map((q) => q.id + (q.finish ?? '')).join();
      if (this.order.dataset.k !== key2) { this.order.dataset.k = key2; this.order.replaceChildren(...rk.map((q) => h('li', { className: q === s.me ? 'me' : '' }, h('i', { style: `background:${s.view.models.get(q.id)?.livery.accent}` }), q.name))); }
    }
    if (r && !s.me) { const rt = s.raceT; put(this.clock, rt < 0 ? `−${fmtTime(Math.ceil(-rt))}` : fmtTime(rt)); put(this.leg, s.player.spec.id === 'rib' ? t('You are the coach') : t('You are watching')); }
    const el = this.mini, w = el.clientWidth, g = fit(el, w, w);
    drawChart(g, w, w, s, r ? this.raceFrame(w) : { x: p.x, z: p.z, k: w / Math.max(this.plane?.airborne ? 5200 : 2600, Math.min(30000, (s.offing?.away ? s.offing.gap : 0) * 3.4 + 2600)) }, false, this.profile.found);
  }
  private figures(s: Session) {
    const T = s.tutor!, l = T.lesson, p = s.player, U = this.units, n = l?.lost === null || !l ? null : Math.round(l.lost);
    this.pace.hidden = s.me!.finish !== null; put(this.lost, T.state === 'busy' ? t('Working out the best way…') : T.state === 'failed' ? t('No trainer: no way found') : n === null ? t('Follow the yellow line') : n > 0 ? t('{n} s lost', { n }) : n < 0 ? t('{n} s ahead', { n: -n }) : t('Nothing lost'));
    put(this.mine[0], show(U, 'speed', Math.abs(p.stw))); put(this.mine[1], `${Math.round(Math.abs(p.twa) / DEG)}°`); put(this.ideal[0], l ? show(U, 'speed', l.speed) : '–'); put(this.ideal[1], l ? `${Math.round(l.angle / DEG)}°` : '–');
  }
  /** Before the start the chart shows the line and the boats around it close up, then it opens out to the whole course. */
  private raceFrame(w: number): Frame {
    const s = this.s!, c = s.race!.course, p = s.player, x = (c.pin.x + c.boat.x) / 2, z = (c.pin.z + c.boat.z) / 2, q = Math.max(45, Math.hypot(c.pin.x - c.boat.x, c.pin.z - c.boat.z) * 0.75);
    const to = frameOf(s.me && !s.me.started ? [p, { x: x - q, z: z - q }, { x: x + q, z: z + q }] : [p, c.pin, c.boat, ...c.marks], w, w, 17), f = this.frame;
    if (!f || matchMedia('(prefers-reduced-motion: reduce)').matches) return (this.frame = to);
    f.x += (to.x - f.x) * 0.3; f.z += (to.z - f.z) * 0.3; f.k *= (to.k / f.k) ** 0.3; return f;
  }

  /** Where a spot in the picture lies on the screen; null while it is out of view. */
  private onScreen(x: number, y: number, z: number): [number, number] | null {
    const cam = this.s!.view.camera, q = this.proj.set(x, y - bendOf(cam) * ((x - cam.position.x) ** 2 + (z - cam.position.z) ** 2), z).project(cam); return q.z < 1 && Math.abs(q.x) < 1 && Math.abs(q.y) < 1 ? [((q.x + 1) * innerWidth) / 2, ((1 - q.y) * innerHeight) / 2] : null;
  }
  private stick3d(el: HTMLElement, at: [number, number] | null) { el.hidden = !at; if (at) el.style.transform = `translate(${at[0]}px, ${at[1]}px)`; }
  private far(d: number) { return show(this.units, 'dist', d); }
  /** Turn the big arrow towards a point; gives its bearing. */
  private point(w: Pt) {
    const p = this.s!.player, e = this.s!.view.camera.matrixWorld.elements, brg = vecBearing(w.x - p.x, w.z - p.z);
    this.navArrow.style.transform = `rotateX(52deg) rotateZ(${(wrap(brg - Math.atan2(-e[8], e[10])) / DEG).toFixed(1)}deg)`; return brg;
  }
  /** Runs after the frame is drawn, so pins sit exactly on their spot in the picture. */
  guide() {
    const now = performance.now(); this.flags.update(this.s, (now - this.stamp) / 1000, (x, y, z) => this.onScreen(x, y, z), this.walls); this.stamp = now;
    const s = this.s, w = s?.target, g = s?.guide ?? null, full = !!g && (s!.tutor ? !!s!.tutor.lesson : this.profile.settings.guide); this.nav.hidden = !w && !full; if (!w) this.pin.hidden = true;
    const aim = this.profile.settings.aim ? this.job.mark() : null; this.stick3d(this.cross, aim && this.onScreen(aim.x, 0.5, aim.z));
    if (!g) for (const m of this.marks) m.e.hidden = true;
    if (!s) return; if (g) { this.course(s, g, full); return; } if (!w) return;
    const p = s.player, d = Math.hypot(w.x - p.x, w.z - p.z), brg = this.point(w);
    const speed = p.sog * Math.cos(wrap(p.course - brg)), sec = d / Math.max(0.1, speed), min = sec / 60, upwind = Math.abs(wrap(p.wind.from - brg)) < (p.spec.upTwa - 4) * DEG;
    this.navArrow.style.visibility = ''; put(this.navDist, this.far(d));
    const O = s.offing, coast = O && w !== s.waypoint && !s.deals?.next.at ? O.coast : null; put(this.navHow, coast && d > 400 ? t(REGIONS[coast].name) : upwind ? t('upwind: tack') : speed > 0.4 && min < 100 ? sec < 59.5 ? t('{n} s', { n: Math.max(1, Math.round(sec)) }) : t('{n} min', { n: Math.max(1, Math.round(min)) }) : show(this.units, 'heading', brg));
    this.stick3d(this.pin, this.onScreen(w.x, 1.5, w.z));
  }
  /** Pin on the next mark; with the race guide on also the big arrow, what to do next, and a pin on the mark after. */
  private course(s: Session, g: Guide, full: boolean) {
    const p = s.player, d = Math.hypot(g.mark.x - p.x, g.mark.z - p.z), owes = s.me!.penalty > 0;
    if (full) {
      const line = Math.abs(s.race!.line(p.x, p.z).up), tack = g.turn === 'tack';
      this.point(g.aim); this.navArrow.style.visibility = owes ? 'hidden' : '';
      put(this.navDist, owes ? t('Turn a circle') : g.now ? (tack ? t('Tack now') : t('Gybe now')) : g.turn ? (tack ? t('Tack in {dist}', { dist: this.far(g.dist) }) : t('Gybe in {dist}', { dist: this.far(g.dist) })) : this.far(g.leave ? d : line));
      put(this.navHow, owes ? t('penalty') : (s.tutor?.lesson?.why ? t(s.tutor.lesson.why) : '') || (g.leave ? (g.leave === 'port' ? t('leave to port') : t('leave to starboard')) : '') || this.early(s, g, line) || low(t(g.mark.name)));
    }
    const a = g.leave ? this.hang(0, g.mark, g.leave, full ? t(g.mark.name) : this.far(d), null) : null; if (!a) this.marks[0].e.hidden = true;
    if (!full || !g.next || !this.hang(1, g.next, g.then, t('Then: {mark}', { mark: low(t(g.next.name)) }), a)) this.marks[1].e.hidden = true;
  }
  /** At the start: does the boat get to the line too soon at this speed? */
  private early(s: Session, g: Guide, line: number) {
    if (s.me!.started) return ''; if (s.me!.ocs) return t('over early: go back');
    const wait = -s.raceT - g.path.slice(1, g.bend + 1).reduce((d, q, i) => d + Math.hypot(q.x - g.path[i].x, q.z - g.path[i].z), 0) / Math.max(1.2, s.player.stw);
    return s.raceT < 0 && wait > 4 && line < 400 ? t('{n} s early', { n: Math.round(wait) }) : '';
  }
  /** Hang a pin over a mark, or under it where something is in the way above. Gives the place it takes, null for none. */
  private hang(i: number, m: Pt, side: Guide['leave'], text: string, other: DOMRect | null) {
    const q = this.marks[i], at = this.onScreen(m.x, 2.6, m.z); if (!at) return null;
    if (q.t.textContent !== text) { put(q.t, text); if (!q.e.hidden) q.wide = q.t.offsetWidth; }
    q.e.classList.toggle('port', side === 'port'); q.e.classList.toggle('line', !side);
    const w = Math.max(44, q.wide || 90) + 8, tall = side ? 52 : 26, box = (low: boolean) => new DOMRect(at[0] - w / 2, low ? at[1] + 4 : at[1] - tall, w, tall);
    const hit = (b: DOMRect) => [...this.walls, ...(other ? [other] : [])].find((o) => b.left < o.right && b.right > o.left && b.top < o.bottom && b.bottom > o.top);
    let low = hit(box(q.low)) ? !q.low : q.low, b = box(low), o: DOMRect | undefined;
    // An instrument lies over the mark itself: hang the pin below that, still in the direction of the mark.
    for (let k = 0; k < 4 && (o = hit(b)); k++) { low = true; if (i || k > 2 || o.bottom - at[1] > innerHeight * 0.3) return null; at[1] = o.bottom - 2; b = box(true); }
    q.low = low; q.e.classList.toggle('low', low); this.stick3d(q.e, at);
    // Quieter in the middle of the view and near by, gone when she is almost there.
    const p = this.s!.player, near = Math.hypot(m.x - p.x, m.z - p.z); q.e.style.opacity = near < 30 ? '0' : near < 90 || Math.hypot(at[0] - innerWidth / 2, at[1] - innerHeight / 2) < innerHeight * 0.2 ? '.5' : ''; return b;
  }

  /** Artificial horizon: sky and earth behind a fixed wing, bank along the rim, the wind and the way to go as seen from the seat. */
  private drawHorizon(E: Aircraft) {
    const s = this.s!, p = s.player, w = this.dial.clientWidth; if (!w) return; const g = fit(this.dial, w, w), c = w / 2, R = c - 3, k = R / (26 * DEG), bank = p.heel, off = clamp(p.pitch * k, -R * 1.5, R * 1.5);
    g.clearRect(0, 0, w, w); g.translate(c, c); g.save(); g.beginPath(); g.arc(0, 0, R, 0, TAU); g.clip(); g.rotate(-bank); g.fillStyle = '#6fa9cf'; g.fillRect(-R * 2, -R * 4, R * 4, R * 4 + off); g.fillStyle = '#7b6a4c'; g.fillRect(-R * 2, off, R * 4, R * 4);
    g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-R * 2, off); g.lineTo(R * 2, off); g.stroke(); g.lineWidth = 1; g.beginPath();
    for (let a = -90; a <= 90; a += 10) { const y = off - a * DEG * k; if (!a || Math.abs(y) > R * 0.72) continue; const l = R * (a % 20 ? 0.14 : 0.26); g.moveTo(-l, y); g.lineTo(l, y); } g.stroke();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -R * 0.97); g.lineTo(-R * 0.08, -R * 0.8); g.lineTo(R * 0.08, -R * 0.8); g.fill(); g.restore();
    g.strokeStyle = '#fff'; g.lineWidth = 1.2; g.beginPath(); for (const a of [-60, -30, 0, 30, 60]) { const x = Math.sin(a * DEG), y = -Math.cos(a * DEG); g.moveTo(x * R, y * R); g.lineTo(x * R * 0.9, y * R * 0.9); } g.stroke();
    for (const [col, wide] of [[INK, 5], ['#ffc400', 2.6]] as const) { g.strokeStyle = col; g.lineWidth = wide; g.beginPath(); g.moveTo(-R * 0.6, 0); g.lineTo(-R * 0.22, 0); g.lineTo(-R * 0.22, R * 0.1); g.moveTo(R * 0.6, 0); g.lineTo(R * 0.22, 0); g.lineTo(R * 0.22, R * 0.1); g.moveTo(-1.5, 0); g.lineTo(1.5, 0); g.stroke(); }
    // Ball of the turn indicator: out to the side she slips to.
    const slip = clamp(E.airborne ? E.slip * 4 : 0, -1, 1) * R * 0.22; g.fillStyle = 'rgba(251,248,238,.9)'; g.beginPath(); g.ellipse(0, R * 0.68, R * 0.34, R * 0.1, 0, 0, TAU); g.fill(); g.fillStyle = INK; g.beginPath(); g.arc(slip, R * 0.68, R * 0.08, 0, TAU); g.fill();
    const rim = (a: number, col: string) => { g.save(); g.rotate(a); g.fillStyle = col; g.strokeStyle = '#fff'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, -R * 0.68); g.lineTo(-R * 0.12, -R); g.lineTo(0, -R * 0.9); g.lineTo(R * 0.12, -R); g.closePath(); g.fill(); g.stroke(); g.restore(); };
    if (p.tws > 0.4) rim(p.twa, MAGENTA); const go = s.target; if (go) { const a = vecBearing(go.x - p.x, go.z - p.z) - p.heading; g.fillStyle = '#f08a1c'; g.strokeStyle = INK; g.lineWidth = 1; g.beginPath(); g.arc(Math.sin(a) * R * 0.9, -Math.cos(a) * R * 0.9, 4, 0, TAU); g.fill(); g.stroke(); }
    // The variometer round the left side: up from the middle for lift, down for sink, five metres a second to the end.
    const G = this.glider; if (G) { const a = Math.PI, v = E.airborne ? clamp(G.vario / 5, -1, 1) * 1.15 : 0; for (const [col, wide] of [['rgba(251,248,238,.85)', 8], [v > 0 ? '#1f9d55' : '#c8202c', 5]] as const) { g.strokeStyle = col; g.lineWidth = wide; g.lineCap = 'butt'; g.beginPath(); if (wide > 6) g.arc(0, 0, R - 5, a - 1.15, a + 1.15); else g.arc(0, 0, R - 5, Math.min(a, a + v), Math.max(a, a + v)); g.stroke(); } g.fillStyle = INK; g.fillRect(-R, -1, 10, 2); }
    // Her cooling water round the same side, from the bottom up: the red part is where it boils.
    const Z = this.racer; if (Z) { const at = (c: number) => Math.PI - 1.15 + 2.3 * clamp((c - 20) / 95, 0, 1), arc = (c0: number, c1: number, col: string, wide: number) => { g.strokeStyle = col; g.lineWidth = wide; g.beginPath(); g.arc(0, 0, R - 5, at(c0), at(c1)); g.stroke(); }; g.lineCap = 'butt'; arc(20, 115, 'rgba(251,248,238,.85)', 8); arc(WATER.warn, 115, 'rgba(200,32,44,.45)', 8); arc(20, Math.max(21, Z.coolant), Z.coolant > WATER.warn ? '#c8202c' : Z.coolant > 90 ? '#e39a12' : '#1f9d55', 5); }
    if (E.horn) { g.fillStyle = 'rgba(200,32,44,.92)'; g.fillRect(-R * 0.62, -R * 0.52, R * 1.24, R * 0.34); g.fillStyle = '#fff'; g.font = `700 ${Math.round(R * 0.32)}px "Barlow Condensed", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t('STALL'), 0, -R * 0.34); }
    g.strokeStyle = INK; g.lineWidth = 1.5; g.beginPath(); g.arc(0, 0, R, 0, TAU); g.stroke();
  }

  /** Boat-up wind dial: true and apparent wind, sail angles, close-hauled and running sectors, bearing to mark. */
  private drawDial() {
    const s = this.s!, p = s.player, w = this.dial.clientWidth; if (!w) return;
    const g = fit(this.dial, w, w), c = w / 2, R = c - 3;
    g.clearRect(0, 0, w, w); g.translate(c, c);
    g.fillStyle = 'rgba(247,250,249,.94)'; g.beginPath(); g.arc(0, 0, R, 0, TAU); g.fill();
    // No-go zone around the true wind.
    const tw = p.twa, up = p.spec.upTwa * DEG; // twa > 0: wind over starboard, drawn clockwise from the bow
    if (up) { g.fillStyle = 'rgba(181,18,126,.16)'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R, tw - up - Math.PI / 2, tw + up - Math.PI / 2); g.fill(); }
    g.strokeStyle = INK; g.lineWidth = 1; g.beginPath(); for (let i = 0; i < 36; i++) { const a = i * 10 * DEG, k = i % 9 === 0 ? 0.82 : i % 3 === 0 ? 0.88 : 0.93; g.moveTo(Math.sin(a) * R, -Math.cos(a) * R); g.lineTo(Math.sin(a) * R * k, -Math.cos(a) * R * k); } g.stroke();
    // Hull and sails.
    g.fillStyle = '#d7dde0'; g.strokeStyle = INK; g.lineWidth = 1.2; g.beginPath(); g.moveTo(0, -R * 0.52); g.bezierCurveTo(R * 0.2, -R * 0.2, R * 0.2, R * 0.2, R * 0.13, R * 0.46); g.lineTo(-R * 0.13, R * 0.46); g.bezierCurveTo(-R * 0.2, R * 0.2, -R * 0.2, -R * 0.2, 0, -R * 0.52); g.fill(); g.stroke();
    g.lineCap = 'round';
    for (const S of p.sails) {
      if (S.kind === 'kite' && p.kiteUp < 0.3) continue;
      if (S.kind === 'square') { // A yard across the ship, its sail curving to leeward or, aback, the other way.
        const y0 = R * (S === p.sails[0] ? 0.06 : -0.26), l = R * 0.3, cx = Math.sin(S.beta) * l, cy = Math.cos(S.beta) * l, nx = Math.cos(S.beta) * Math.sign(S.beta || 1), ny = Math.sin(S.beta) * Math.sign(S.beta || 1), full = Math.sin(S.alpha * Math.sign(S.beta || 1)) > 0 ? 1 : -1, b = l * 0.45 * full * (1 - S.luff);
        g.strokeStyle = full < 0 || S.luff > 0.5 ? '#c8202c' : INK; g.lineWidth = 2.4; g.beginPath(); g.moveTo(-cx, y0 - cy); g.lineTo(cx, y0 + cy); g.stroke(); g.lineWidth = 1.4; g.beginPath(); g.moveTo(-cx, y0 - cy); g.quadraticCurveTo(nx * b * 2, y0 - Math.abs(ny) * b * 2, cx, y0 + cy); g.stroke(); continue;
      }
      const y = p.spec.square && S.kind === 'main' ? R * 0.24 : S.kind === 'main' ? -R * 0.14 : S.kind === 'jib' ? -R * 0.46 : -R * 0.6, L = R * (p.spec.square ? 0.24 : S.kind === 'main' ? 0.56 : S.kind === 'jib' ? 0.36 : 0.52);
      const ex = Math.sin(S.beta) * L, ey = y + Math.cos(S.beta) * L, bulge = Math.sign(S.beta || 1) * L * 0.2 * (1 - S.luff);
      g.strokeStyle = S.luff > 0.5 ? '#c8202c' : INK; g.lineWidth = 2.4; g.beginPath(); g.moveTo(0, y); g.quadraticCurveTo(ex / 2 + Math.cos(S.beta) * bulge, (y + ey) / 2 - Math.sin(S.beta) * bulge, ex, ey); g.stroke();
    }
    const arrow = (a: number, col: string, len: number, wide: number) => { g.save(); g.rotate(a); g.fillStyle = col; g.beginPath(); g.moveTo(0, -R + len); g.lineTo(-wide, -R); g.lineTo(0, -R + len * 0.25); g.lineTo(wide, -R); g.fill(); g.restore(); };
    arrow(p.awa, '#1f5fbf', R * 0.3, R * 0.1); arrow(tw, MAGENTA, R * 0.4, R * 0.13);
    const t = s.race && s.me && s.me.finish === null ? s.race.target(s.me) : s.target;
    if (t) { const a = vecBearing(t.x - p.x, t.z - p.z) - p.heading; g.fillStyle = '#f08a1c'; g.strokeStyle = INK; g.lineWidth = 1; g.beginPath(); g.arc(Math.sin(a) * R * 0.9, -Math.cos(a) * R * 0.9, 4, 0, TAU); g.fill(); g.stroke(); }
    g.strokeStyle = INK; g.lineWidth = 1.5; g.beginPath(); g.arc(0, 0, R, 0, TAU); g.stroke();
  }
}

/** Arrow bending clockwise round a mark; mirrored in CSS for marks left to port. */
function turnIcon() {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path'), c = document.createElementNS(NS, 'circle'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', 'M5 20V12a7 7 0 0 1 14 0v5M15 14l4 4.500 4-4.500'); c.setAttribute('cx', '12'); c.setAttribute('cy', '13'); c.setAttribute('r', '2.4'); s.append(p, c); return s;
}
function arrow3d() {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '-50 -50 100 100'); s.setAttribute('aria-hidden', 'true');
  // The lower copy gives the arrow thickness once it is tilted.
  for (const [cls, dy] of [['side', 5], ['top', 0]] as const) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', 'M0 -44L34 2H14V40H-14V2H-34Z'); p.setAttribute('class', cls); if (dy) p.setAttribute('transform', 'scale(1.07)'); s.append(p); }
  return s;
}

/** Vertical slider with the commanded value (handle), the actual value (fill) and an optional target band. */
class Slider {
  readonly root: HTMLElement; private readonly rail = h('div.rail'); private readonly fill = h('i.fill'); private readonly target = h('i.target'); private readonly handle = h('i.handle');
  constructor(name: string, top: string, bottom: string, set: (v: number) => void) {
    this.rail.append(this.fill, this.target, this.handle);
    this.root = h('div.slider', { 'aria-label': t(name) }, this.words[0], this.words[1], this.rail, this.words[2]); this.name(name, top, bottom);
    // 1 is the top of the rail; the sheet passes 1 - v because easing goes up.
    const inv = name === 'Sheet';
    let id: number | null = null; const at = (e: PointerEvent) => { const r = this.rail.getBoundingClientRect(), v = clamp(1 - (e.clientY - r.top - 14) / (r.height - 28), 0, 1); set(inv ? 1 - v : v); };
    this.root.addEventListener('pointerdown', (e) => { e.preventDefault(); id = e.pointerId; this.root.setPointerCapture(id); at(e); });
    this.root.addEventListener('pointermove', (e) => { if (e.pointerId === id) at(e); });
    const up = (e: PointerEvent) => { if (e.pointerId === id) id = null; }; this.root.addEventListener('pointerup', up); this.root.addEventListener('pointercancel', up);
    this.inv = inv;
  }
  private readonly inv: boolean; private readonly words = [h('span.name'), h('small'), h('small')];
  /** English texts; written out in the language of the moment. */
  name(...keys: string[]) { this.keys = keys; this.relang(); }
  private keys: string[] = [];
  relang() { this.keys.forEach((q, i) => put(this.words[i], t(q))); this.root.setAttribute('aria-label', t(this.keys[0])); }
  set(v: number, actual: number, target: number | null) {
    const y = (q: number) => (this.inv ? q : 1 - q) * 100;
    this.handle.style.setProperty('--y', y(v).toFixed(1)); this.fill.style.setProperty('--y', y(actual).toFixed(1));
    this.target.hidden = target === null; if (target !== null) { this.target.style.setProperty('--y', y(target).toFixed(1)); this.target.classList.toggle('ok', Math.abs(target - actual) < 0.07); }
  }
}
