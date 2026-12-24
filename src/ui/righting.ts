import type { Session } from '../game/session.ts';
import type { BoatSim } from '../sim/boat.ts';
import { DEG } from '../sim/math.ts';
import { STEP, STEP_IN, boardOut, capsizes, over, upright } from '../sim/righting.ts';
import { h, put } from './dom.ts';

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
  private readonly steps = { ease: h('li', null, 'Sheet loose'), board: h('li', null, 'Board down'), climb: h('li', null, 'On the board'), step: h('li', null, 'Pulled up') };
  private readonly list = h('ol', null, ...Object.values(this.steps));
  private readonly go = h('button', { type: 'button' });
  readonly root = h('div.capsize', { hidden: true, role: 'group', 'aria-label': 'Right the boat' }, this.say, this.list, h('div.rise', { 'aria-hidden': 'true' }, this.bar), this.go);
  constructor() {
    const b = this.go;
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); this.press(); }); for (const e of ['pointerup', 'pointercancel']) addEventListener(e, () => this.release());
    // Screen readers and switches click without a pointer.
    b.addEventListener('click', (e) => { if (!e.detail) { this.press(); this.release(); } }); b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  attach(s: Session | null) { this.s = s; this.held = false; this.lying = this.rest = 0; this.root.hidden = true; }
  get open() { return !this.root.hidden; }

  private next(b: BoatSim, s: Session): Todo {
    if (!capsizes(b)) return b.spec.board.type === 'lifting' && b.c.board > 0.1 && s.may('board') ? 'board' : 'wait';
    if (b.climb > 1) return 'in';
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
    const t = this.next(b, s), turtle = over(b) > 125 * DEG, moth = !b.spec.board.travel;
    const word: Record<Todo, string> = { ease: 'Ease the sheet', board: b.spec.board.type === 'lifting' ? 'Keel down' : 'Board down', climb: turtle ? 'Climb onto the hull' : moth ? 'Climb onto the foil' : 'Climb onto the board', swim: 'Swimming round', pull: 'Lean out and pull', step: 'Step in', in: 'Climbing in', wait: '' };
    this.bar.style.width = `${Math.round((capsizes(b) ? upright(b) : 1 - Math.min(1, Math.abs(b.heel) / (175 * DEG))) * 100)}%`;
    const sig = `${t}${turtle}`; if (sig !== this.shown) {
      this.shown = sig; put(this.go, word[t]); this.go.hidden = t === 'wait'; const busy = t === 'swim' || t === 'in'; this.go.classList.toggle('busy', busy); this.go.setAttribute('aria-disabled', String(busy));
    }
    const say = b.engine ? 'Upside down. The air bag on the arch turns her back over.' : b.spec.flight?.arm ? 'The chase boats are pulling her upright.' : t === 'board' && b.spec.board.type === 'lifting' ? 'The keel is up. Lower it and its weight brings her back.' : !capsizes(b) ? (b.down > 9 ? 'Another boat is pulling her upright.' : 'Her keel brings her back up by itself.')
      : t === 'wait' ? 'Your crew are righting her. Hang on.' : t === 'swim' ? (turtle ? 'Upside down. Climbing onto the hull takes a little longer.' : moth ? 'Swimming round to the foil.' : 'Swimming round to the board.') : t === 'pull' ? (turtle ? 'Tap or hold to lean back until the sail comes to the surface.' : 'Tap or hold to lean back and lift the sail out of the water.') : t === 'step' ? 'Here she comes. Step in over the side.' : t === 'in' ? 'Up she is. Everybody back on board.'
      : turtle ? 'She has turned upside down. Get her back on her side first.' : 'Capsized. Tap to bring her back up.';
    if (say !== this.spoken) { this.spoken = say; put(this.say, say); }
    this.list.hidden = !capsizes(b); if (this.list.hidden) return;
    const mark = (k: keyof typeof this.steps, done: boolean, now: boolean) => { const e = this.steps[k]; e.classList.toggle('done', done); e.classList.toggle('todo', now && !done); };
    this.steps.board.hidden = moth; put(this.steps.climb, moth ? 'On the foil' : 'On the board');
    mark('ease', b.c.autoTrim || b.sails[0].pos > 0.7, t === 'ease'); mark('board', boardOut(b) && b.board < 0.15, t === 'board'); mark('climb', b.climb >= 1, t === 'climb' || t === 'swim'); mark('step', t === 'in', t === 'step' || t === 'pull');
  }
}
