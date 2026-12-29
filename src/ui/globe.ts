import type { View } from '../render/view.ts';
import { DEG, wrap } from '../sim/math.ts';
import { GLOBE, onGlobe } from '../sim/earth.ts';
import { REGIONS, REGION_IDS, type RegionId } from '../sim/world.ts';
import { h, put } from './dom.ts';
import { fit } from './chart.ts';
import { t } from './lang.ts';
import { Orb, apart, type Spot } from './orb.ts';

/** The landscape meant by a tap: the one under the finger, or one so close by that a thumb cannot tell; null on open sea and beside the earth. `reach`: how far beside it still counts, px. */
export function hit(orb: Orb, x: number, y: number, reach = 26): RegionId | null {
  const p = orb.under(x, y); let best: RegionId | null = null, least = 1; if (!p) return null;
  for (const id of REGION_IDS) { const g = GLOBE[id], q = orb.project(g); if (q.up < 0.1) continue; const d = apart(p, g) / DEG / g.size, r = Math.hypot(q.x - x, q.y - y) / (Math.max(0.35, q.up) * g.size * DEG * orb.r * orb.zoom + reach), k = Math.min(d, r); if (k < least) { least = k; best = id; } }
  return best;
}
/** The landscape nearest to the middle of the picture. */
export const facing = (orb: Orb): RegionId => REGION_IDS.reduce((a, b) => (apart(orb, GLOBE[b]) < apart(orb, GLOBE[a]) ? b : a));

export interface Shown {
  /** The landscape chosen, or bound for. */ chosen: RegionId | null;
  /** Where the player is. */ here: Spot | null;
  /** A tap on a landscape. */ pick(id: RegionId): void;
  /** What stands under the names, if anything. */ sub?: (id: RegionId) => string;
  /** Drawn over the earth at every change: tracks, courses. */ over?: (g: CanvasRenderingContext2D, orb: Orb) => void;
  /** Pinched out of the picture, towards the ground. */ close?: () => void;
}

/** The earth in the part of the screen that a panel leaves free: turning, taps, names. The canvas behind it is the game's own. */
export class Globe {
  readonly root = h('div.earth', { hidden: true }); readonly orb = new Orb();
  private readonly pad: HTMLElement; private readonly names = new Map<RegionId, { el: HTMLElement; sub: HTMLElement; w: number; h: number }>(); private readonly me: HTMLElement; private readonly sheet = h('canvas.over', { 'aria-hidden': 'true' }); private readonly said = h('p.sr', { role: 'status' });
  private readonly view: View; private shown: Shown | null = null; private sized = -1; private box = { x: 0, y: 0, w: 0, h: 0 }; private keyed = false; private inked = false; private failed = false;
  /** Runs once the earth has come to rest and no finger is on it: for work that would make it stumble. */
  private then: { run: () => void; at: number } | null = null;

  constructor(view: View) {
    this.view = view; this.pad = h('div.turn', { tabIndex: 0, role: 'application', 'aria-label': () => t('Globe with the landscapes. Arrow keys turn it, plus and minus zoom, Enter chooses the landscape in the middle.') });
    for (const id of REGION_IDS) { const sub = h('small'), el = h('span.land', { 'aria-hidden': 'true' }, h('b', null, () => t(REGIONS[id].name)), sub); this.names.set(id, { el, sub, w: 0, h: 0 }); }
    this.me = h('span.me', { 'aria-hidden': 'true' }, h('i')); this.root.append(this.sheet, this.pad, ...[...this.names.values()].map((n) => n.el), this.me, this.said); this.touch(); this.keys();
  }
  get on() { return !!this.shown; }
  /** The earth can be shown on this device; false after the pictures did not arrive, and then the list has to do. */
  get works() { return !this.failed; }

  /** Called when the earth cannot be shown after all, so that the page can offer its list instead. */ onFail: () => void = () => {};
  private fail() { if (this.failed) return; this.failed = true; this.flush(); this.hide(); this.onFail(); }

  /** Make it ahead of time, while nobody waits for it. */
  warm() { if (!this.failed) try { void this.view.planet; } catch (e) { console.warn('globe', e); this.fail(); } }

  /** Take the stage. The first time that takes a moment longer, for the ball has to be made. */
  show(s: Shown) {
    const first = !this.shown; this.shown = s; if (first) { this.root.hidden = false; this.view.veiled = true; this.view.resize(); try { this.view.planet.ready.then((ok) => { this.orb.dirty = true; if (!ok) this.fail(); }); } catch (e) { console.warn('globe', e); queueMicrotask(() => this.fail()); return; } }
    for (const [id, n] of this.names) { n.el.classList.toggle('on', id === s.chosen); put(n.sub, s.sub?.(id) ?? ''); n.w = 0; } this.orb.dirty = true;
  }
  hide() { if (!this.shown) return; this.shown = null; this.root.hidden = true; this.view.veiled = false; this.view.cut(); this.view.resize(); }
  /** The free part of the screen, CSS px. */
  layout(x: number, y: number, w: number, hh: number) { this.box = { x, y, w, h: hh }; this.root.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${hh}px`; this.orb.place(x + w / 2, y + hh / 2, Math.max(40, Math.min(w, hh) / 2 - Math.min(18, 0.05 * Math.min(w, hh)))); this.orb.dirty = true; }
  /** Say the name to those who cannot see it. */
  tell(id: RegionId) { put(this.said, `${t(REGIONS[id].name)}. ${t(REGIONS[id].blurb)}`); }

  later(run: () => void) { this.then = { run, at: performance.now() + 220 }; }
  drop() { this.then = null; }
  flush() { const q = this.then; this.then = null; q?.run(); }

  /** Called every frame while it has the stage; draws only what has changed. */
  frame(dt: number) {
    const s = this.shown; if (!s || this.failed) return; const o = this.orb; if (this.view.sized !== this.sized) { this.sized = this.view.sized; o.dirty = true; }
    if (o.step(Math.min(dt, 0.05))) { try { this.root.classList.toggle('made', this.view.planet.draw(o)); } catch (e) { console.warn('globe', e); this.fail(); return; } this.label(s); }
    if (this.then && !o.moving && !this.fingers.size && performance.now() > this.then.at) this.flush();
  }

  private label(s: Shown) {
    const o = this.orb, { x: X, y: Y, w: W, h: H } = this.box, taken: number[][] = [], put2 = (el: HTMLElement, x: number, y: number, a: number) => { el.style.transform = `translate(${(x - X).toFixed(1)}px, ${(y - Y).toFixed(1)}px)`; el.style.opacity = a.toFixed(2); };
    if (s.over || this.inked) { const g = fit(this.sheet, W, H); g.clearRect(0, 0, W, H); g.translate(-X, -Y); s.over?.(g, o); this.inked = !!s.over; }
    const aim = this.keyed ? facing(o) : null, order = REGION_IDS.map((id) => ({ id, q: o.project(GLOBE[id]) })).sort((a, b) => Number(b.id === s.chosen) - Number(a.id === s.chosen) || b.q.up - a.q.up);
    if (s.here) { const q = o.project(s.here); put2(this.me, q.x, q.y, Math.max(0, Math.min(1, q.up * 6 - 0.6))); if (q.up > 0.1) taken.push([q.x - 9, q.y - 9, 18, 18]); this.me.hidden = false; } else this.me.hidden = true;
    for (const { id, q } of order) {
      const n = this.names.get(id)!, g = GLOBE[id]; if (!n.w) { n.w = n.el.offsetWidth; n.h = n.el.offsetHeight; } n.el.classList.toggle('aim', id === aim);
      // Under the landscape; above it where that place is taken or off the picture.
      const r = g.size * DEG * o.r * o.zoom * (id === 'schlei' ? 0.72 : 1.02) * Math.max(0.5, q.up) + 3, fit = [q.y + r, q.y - r - n.h].find((y) => q.x - n.w / 2 > X && q.x + n.w / 2 < X + W && y > Y && y + n.h < Y + H && !taken.some(([a, b, c, d]) => q.x - n.w / 2 < a + c && q.x + n.w / 2 > a && y < b + d && y + n.h > b));
      if (q.up < 0.16 || fit === undefined) { n.el.style.opacity = '0'; continue; } taken.push([q.x - n.w / 2 - 3, fit - 1, n.w + 6, n.h + 2]); put2(n.el, q.x - n.w / 2, fit, Math.min(1, (q.up - 0.16) * 4));
    }
  }

  private readonly fingers = new Map<number, { x: number; y: number }>();
  private touch() {
    const P = this.pad, F = this.fingers, o = this.orb; let moved = 0, span = 0, last = 0, wide = 0;
    P.addEventListener('pointerdown', (e) => { P.setPointerCapture(e.pointerId); this.keyed = false; F.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (F.size === 1) { moved = 0; } else moved = 99; span = 0; wide = 0; last = e.timeStamp; o.hold(); });
    P.addEventListener('pointermove', (e) => {
      const p = F.get(e.pointerId); if (!p) return; const x = e.clientX, y = e.clientY, dt = (e.timeStamp - last) / 1000; moved = Math.max(moved, Math.hypot(x - p.x, y - p.y)); if (moved < 6 && F.size === 1) return; last = e.timeStamp;
      if (F.size === 1) o.drag(p.x, p.y, x, y, dt); p.x = x; p.y = y;
      if (F.size === 2) { const [a, b] = [...F.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (span) { const was = o.zoom; o.zoomBy(d / span); if (o.zoom === was && d > span && (wide += d / span - 1) > 0.25) { wide = 0; this.shown?.close?.(); } } span = d; }
    });
    const up = (e: PointerEvent) => { const p = F.get(e.pointerId); if (!p) return; F.delete(e.pointerId); span = 0; if (F.size) return; if (moved < 6 && e.type === 'pointerup') { const id = hit(o, e.clientX, e.clientY); if (id) this.shown?.pick(id); } else o.release((e.timeStamp - last) / 1000); };
    P.addEventListener('pointerup', up); P.addEventListener('pointercancel', up);
    P.addEventListener('wheel', (e) => { e.preventDefault(); const was = o.zoom; o.zoomBy(Math.exp(-e.deltaY * 0.0015)); if (o.zoom === was && e.deltaY < 0 && (wide -= e.deltaY / 400) > 1) { wide = 0; this.shown?.close?.(); } }, { passive: false });
  }
  private keys() {
    this.pad.addEventListener('keydown', (e) => {
      const o = this.orb, step = 12 / o.zoom, k = e.key, go = (lat: number, lon: number) => { this.keyed = true; o.look(o.lat + lat, wrap((o.lon + lon) * DEG) / DEG); };
      if (k === 'ArrowLeft') go(0, -step); else if (k === 'ArrowRight') go(0, step); else if (k === 'ArrowUp') go(step, 0); else if (k === 'ArrowDown') go(-step, 0); else if (k === '+' || k === '=') o.zoomBy(1.2); else if (k === '-') o.zoomBy(1 / 1.2); else if (k === 'Enter' || k === ' ') { this.keyed = true; this.shown?.pick(facing(o)); } else return;
      e.preventDefault(); e.stopPropagation();
    });
    this.pad.addEventListener('focus', () => { if (this.pad.matches(':focus-visible')) { this.keyed = true; this.orb.dirty = true; } }); this.pad.addEventListener('blur', () => { this.keyed = false; this.orb.dirty = true; });
  }
}
/** Middle of a region on the globe, or the place of somebody in it. */
export const spotIn = (id: RegionId, x = 0, z = 0): Spot => onGlobe(id, x, z);
