import type { Order, Parcel } from '../sim/ahead.worker.ts';
import { cross } from '../sim/traffic.ts';
import { flying } from './flight.ts';
import type { Shore } from './offing.ts';
import type { Session } from './session.ts';
import { t as tr } from '../ui/lang.ts';

/** Has a region worked out by a helper, so that not one picture waits for it; and a way to call that off. */
export function ahead(o: Order, done: (p: Parcel) => void): () => void {
  const w = new Worker(new URL('../sim/ahead.worker.ts', import.meta.url), { type: 'module' }); w.onmessage = (e: MessageEvent<Parcel>) => { w.terminate(); done(e.data); }; w.postMessage(o); return () => w.terminate();
}
/** The session as the sea between the regions sees it. */
export function voyager(s: Session): Shore {
  return {
    player: s.player, env: s.env, view: s.view, get units() { return s.units; }, get ships() { return s.traffic?.ships ?? []; }, get mates() { return s.cfg.room ? s.boats.filter((b) => b !== s.player && s.remote.has(b.id) && !flying(b) && Math.hypot(b.x - s.player.x, b.z - s.player.z) < 2100) : []; }, get hold() { return s.hold; }, set hold(h) { s.hold = h; }, get leads() { return !s.cfg.room || s.cfg.room.host; },
    stays: () => s.stays(), slide: (x, z) => s.slide(x, z), enter: (p, mid, turned) => s.passOver(p, mid, turned), arrived: (id, from) => s.arrive(id, from), toast: (t, k) => s.toast(t, k), order: ahead, meet: (x, z, h, len) => { if (s.passer) cross(s.passer, s.t, x, z, h, len); },
    held() {
      if (!s.may('steer') || s.dock?.tie) return ' '; const far = s.cfg.room && s.boats.find((b) => b !== s.player && s.remote.has(b.id) && Math.hypot(b.x - s.player.x, b.z - s.player.z) > 2000); if (far) return tr('{name} is too far behind', { name: s.names.get(far.id) ?? tr('Somebody') });
      return !s.cfg.room && s.boats.some((b) => b !== s.player && Math.hypot(b.x - s.player.x, b.z - s.player.z) < 500) ? tr('Another boat is near') : '';
    },
    leave() { if (s.meet) { s.meet.dispose(); s.meet = null; s.toast(tr('You leave the waters you shared with others')); } if (s.deals?.on && (!s.cfg.room || s.cfg.room.host)) s.deals.end(); if (s.trial?.on) s.trial.switch(false); },
  };
}
