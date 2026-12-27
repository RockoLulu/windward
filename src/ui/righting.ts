import type { Session } from '../game/session.ts';
import type { BoatSim } from '../sim/boat.ts';
import { DEG } from '../sim/math.ts';
import { STEP, STEP_IN, boardOut, capsizes, over, upright } from '../sim/righting.ts';
import { h, put } from './dom.ts';
import { L, t } from './lang.ts';

/** Seconds the panel stays once she is up, so that a last quick tap does not land on the sheet or the helm behind it. */
const LINGER = 0.8;
/** What there is to do next while she lies on her side. */
type Todo = 'ease' | 'board' | 'climb' | 'swim' | 'pull' | 'step' | 'in' | 'wait';

/**
 * Takes the place of the sailing controls while the boat is capsized: the steps, done or to do, how far up she is, and one
 * large button that always does the next step. Tapping it again and again is enough; leaning out longer and stepping in early is faster.
 */
export class Righting {
  private s: Session | null = null; private held = false; private shown = ''; private lying = 0; private rest = 0; private spoken = '';
  private readonly say = h('p', { role: 'status' }); private readonly bar = h('i');
  private readonly steps = { ease: h('li', null, L('Sheet loose')), board: h('li', null, L('Board down')), climb: h('li', null, L('On the board')), step: h('li', null, L('Pulled up')) };
  private readonly list = h('ol', null, ...Object.values(this.steps));
  private readonly go = h('button', { type: 'button' });
  readonly root = h('div.capsize', { hidden: true, role: 'group', 'aria-label': L('Right the boat') }, this.say, this.list, h('div.rise', { 'aria-hidden': 'true' }, this.bar), this.go);
  constructor() {
    const b = this.go;
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); this.press(); }); for (const e of ['pointerup', 'pointercancel']) addEventListener(e, () => this.release());
    // Screen readers and switches click without a pointer.
    b.addEventListener('click', (e) => { if (!e.detail) { this.press(); this.release(); } }); b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  relang() { this.shown = this.spoken = ''; }
  attach(s: Session | null) { this.s = s; this.held = false; this.lying = this.rest = 0; this.root.hidden = true; }
  get open() { return !this.root.hidden; }

  private next(b: BoatSim, s: Session): Todo {
    if (!capsizes(b)) return b.spec.board.type === 'lifting' && b.c.board > 0.1 && s.may('board') ? 'board' : 'wait';
    if (b.climb > 1) return 'in'; if (b.engine) return !s.may('righting') ? 'wait' : !b.c.righting ? 'climb' : b.climb < 1 ? 'swim' : 'pull';
    if (s.may('sheet') && !b.c.autoTrim && b.c.sheet < 0.8) return 'ease';
    if (s.may('board') && b.spec.board.travel && b.c.board > 0.1) return 'board';
    if (!s.may('righting')) return 'wait';
    return !b.c.righting ? 'climb' : b.climb < 1 ? 'swim' : over(b) < STEP ? 'step' : 'pull';
  }
  /** The large button, or the space bar. */
  press() {
    const s = this.s, b = s?.player; if (!s || !b || !this.open || s.paused || this.rest < LINGER) return; const c = b.c, t = this.next(b, s);
    if (t === 'ease') c.sheet = 1; else if (t === 'board') c.board = 0; else if (t === 'climb') c.righting = true; else if (t === 'step') c.heave = STEP_IN; else if (t === 'pull') { c.heave = 1; this.held = true; }
    this.draw(b, s);
  }
  release() { this.held = false; }

  /** Every frame. */
  update(dt: number) {
    const s = this.s, b = s?.player; if (!s || !b) return;
    // A boat with ballast is only down once she has stayed there for a moment.
    this.lying = !b.engine && !capsizes(b) && Math.abs(b.heel) > (this.lying ? 40 : 75) * DEG ? this.lying + dt : 0;
    const lies = b.capsized || this.lying > 1.5; this.rest = lies ? LINGER : Math.max(0, this.rest - dt); const down = this.rest > 0; if (this.root.hidden === down) { this.root.hidden = !down; this.held = false; this.shown = this.spoken = ''; }
    if (!lies) return;
    if (this.held && this.next(b, s) === 'pull') b.c.heave = Math.max(b.c.heave, 1);
    this.draw(b, s);
  }
  private draw(b: BoatSim, s: Session) {
    const todo = this.next(b, s), jet = !!b.engine && capsizes(b), turtle = over(b) > 125 * DEG, moth = !b.spec.board.travel;
    const word: Record<Todo, string> = { ease: t('Ease the sheet'), board: b.spec.board.type === 'lifting' ? t('Keel down') : t('Board down'), climb: jet ? t('Swim to the stern') : turtle ? t('Climb onto the hull') : moth ? t('Climb onto the foil') : t('Climb onto the board'), swim: t('Swimming round'), pull: jet ? t('Roll her over') : t('Lean out and pull'), step: t('Step in'), in: t('Climbing in'), wait: '' };
    this.bar.style.width = `${Math.round((capsizes(b) ? upright(b) : 1 - Math.min(1, Math.abs(b.heel) / (175 * DEG))) * 100)}%`;
    const sig = `${todo}${turtle}`; if (sig !== this.shown) {
      this.shown = sig; put(this.go, word[todo]); this.go.hidden = todo === 'wait'; const busy = todo === 'swim' || todo === 'in'; this.go.classList.toggle('busy', busy); this.go.setAttribute('aria-disabled', String(busy));
    }
    const say = jet ? (todo === 'wait' ? t('The rider is in the water. Hang on.') : todo === 'swim' ? t('The cord on your wrist has stopped the engine. Swimming to the stern.') : todo === 'pull' ? t('Tap or hold to pull on the edge until she rolls upright.') : todo === 'in' ? t('Climbing back on over the stern.') : t('Thrown off. Tap to swim to the stern.')) : b.engine && b.spec.engine!.drive !== 'outboard' ? (b.down > 9 ? t('Another boat is pulling her upright.') : t('Upside down. Help is on its way.')) : b.engine ? t('Upside down. The air bag on the arch turns her back over.') : b.spec.flight?.arm ? t('The chase boats are pulling her upright.') : todo === 'board' && b.spec.board.type === 'lifting' ? t('The keel is up. Lower it and its weight brings her back.') : !capsizes(b) ? (b.down > 9 ? t('Another boat is pulling her upright.') : t('Her keel brings her back up by itself.'))
      : todo === 'wait' ? t('Your crew are righting her. Hang on.') : todo === 'swim' ? (turtle ? t('Upside down. Climbing onto the hull takes a little longer.') : moth ? t('Swimming round to the foil.') : t('Swimming round to the board.')) : todo === 'pull' ? (turtle ? t('Tap or hold to lean back until the sail comes to the surface.') : t('Tap or hold to lean back and lift the sail out of the water.')) : todo === 'step' ? t('Here she comes. Step in over the side.') : todo === 'in' ? t('Up she is. Everybody back on board.')
      : turtle ? t('She has turned upside down. Get her back on her side first.') : t('Capsized. Tap to bring her back up.');
    if (say !== this.spoken) { this.spoken = say; put(this.say, say); }
    this.list.hidden = !capsizes(b); if (this.list.hidden) return;
    const mark = (k: keyof typeof this.steps, done: boolean, now: boolean) => { const e = this.steps[k]; e.classList.toggle('done', done); e.classList.toggle('todo', now && !done); };
    this.steps.ease.hidden = jet; this.steps.board.hidden = moth; put(this.steps.step, jet ? t('Rolled upright') : t('Pulled up')); put(this.steps.climb, jet ? t('At the stern') : moth ? t('On the foil') : t('On the board'));
    mark('ease', b.c.autoTrim || jet || b.sails[0].pos > 0.7, todo === 'ease'); mark('board', boardOut(b) && b.board < 0.15, todo === 'board'); mark('climb', b.climb >= 1, todo === 'climb' || todo === 'swim'); mark('step', todo === 'in', todo === 'step' || todo === 'pull');
  }
}
