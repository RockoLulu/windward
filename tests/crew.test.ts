import { describe, expect, it } from 'vitest';
import { Company, type Helm } from '../src/game/company.ts';
import { deckOf, headsail, passable, route } from '../src/game/deck.ts';
import { PATIENCE, Watch, apply, encode, places, stationsOf } from '../src/game/stations.ts';
import { PACE, Walker } from '../src/game/walk.ts';
import { cleanDeck, cleanInput, cleanShips, owns, settle, shipsOf, without, type CrewInput, type Ship } from '../src/net/crewlink.ts';
import { BoatSim, newControls } from '../src/sim/boat.ts';
import { BOATS, BOAT_IDS, type BoatId } from '../src/sim/boats.ts';
import { DEG, KN, wrap } from '../src/sim/math.ts';
import { steerTo } from '../src/sim/pilot.ts';
import { DepthMap } from '../src/sim/world.ts';
import { Env } from '../src/sim/weather.ts';

const map = new DepthMap(0), DT = 1 / 120;
function steady(knots: number) { const e = new Env({ seed: 3, weather: 'fair', windFrom: 0, hour: 12, dayRate: 0 }, map); e.weatherAt = () => ({ wind: knots / KN, gust: 0, cloud: 0, rain: 0, vis: 1e4, storm: 0, swell: 0 }); e.gustAt = () => 0; return e; }
function boat(id: BoatId, twa: number, v = 2) { const b = new BoatSim('s', id); Object.assign(b.c, { autoTrim: true, autoHike: true }); b.place(0, 0, -twa * DEG, v); return b; }
const BIG = BOAT_IDS.filter((id) => !deckOf(BOATS[id]).dinghy);

describe('stations', () => {
  it('two people on a big boat get helm and sheets at once', () => {
    for (const id of ['comfortina39', 'swan60', 'j70', 'ac75', 'barque'] as const) { const w = new Watch(BOATS[id]); w.deal(['ann', 'bo']); expect(w.job('ann')).toBe('helm'); expect(w.job('bo')).toBe('main'); expect(w.who('steer')).toEqual(['ann']); for (const c of ['sheet', 'head', 'kite'] as const) expect(w.who(c)).toEqual(['bo']); expect(w.split).toBe(false); }
  });
  it('one alone works everything, and the crew takes over whatever nobody holds', () => {
    const w = new Watch(BOATS.swan60); w.deal(['ann']); for (const c of ['steer', 'sheet', 'head', 'reef', 'kite'] as const) expect(w.may('ann', c)).toBe(true);
    w.want('ann', '', 0); expect(w.who('steer')).toEqual([]); expect(w.who('sheet')).toEqual([]);
  });
  it('a third hand splits the sheets, and two share the steering at two wheels', () => {
    const w = new Watch(BOATS.swan60); w.deal(['ann', 'bo', 'cy']); expect(w.split).toBe(true); expect(w.who('head')).toEqual(['cy']); expect(w.want('bo', 'helmS', 0)).toBe('ok'); expect(w.who('steer').sort()).toEqual(['ann', 'bo']); expect(w.who('sheet')).toEqual(['cy']);
  });
  it('a taken station is asked for; two asking at once get one answer each', () => {
    const w = new Watch(BOATS.swan60); w.deal(['ann', 'bo', 'cy']);
    expect(w.want('bo', 'helmP', 1)).toBe('asked'); expect(w.want('cy', 'helmP', 1)).toBe('asked'); expect(w.holder('helmP')!.id).toBe('ann'); expect(w.asks).toHaveLength(2);
    expect(w.answer('cy', 'bo', true)).toBe(false); // only the holder decides
    expect(w.answer('ann', 'cy', true)).toBe(true); expect(w.holder('helmP')!.id).toBe('cy'); expect(w.holder('head')!.id).toBe('ann'); expect(w.asks.some((a) => a.from === 'cy')).toBe(false);
    for (const s of w.stations) expect(w.posts.filter((p) => p.at === s.id).length).toBeLessThan(2);
  });
  it('a request is refused, runs out, or is met when the holder walks off', () => {
    const w = new Watch(BOATS.comfortina39); w.deal(['ann', 'bo']); w.want('bo', 'helm', 0); w.answer('ann', 'bo', false); expect(w.asks).toHaveLength(0); expect(w.holder('helm')!.id).toBe('ann');
    w.want('bo', 'helm', 0); w.expire(PATIENCE - 1); expect(w.asks).toHaveLength(1); w.expire(PATIENCE + 1); expect(w.asks).toHaveLength(0);
    w.want('bo', 'helm', 20); w.want('ann', 'bow', 21); expect(w.holder('helm')!.id).toBe('bo'); expect(w.asks).toHaveLength(0);
  });
  it('somebody out of contact loses the say, and the station if it is wanted', () => {
    const w = new Watch(BOATS.comfortina39); w.deal(['ann', 'bo']); w.post('bo')!.on = false; expect(w.who('sheet')).toEqual(['ann']); expect(w.want('ann', 'main', 0)).toBe('ok'); expect(w.job('bo')).toBe(null);
  });
  it('unknown people and stations get nowhere', () => { const w = new Watch(BOATS.j70); w.deal(['ann']); expect(w.want('eve', 'helm', 0)).toBe('no'); expect(w.want('ann', 'crowsnest', 0)).toBe('no'); expect(w.job('ann')).toBe('helm'); });
  it('takes over only the controls named, within limits', () => {
    const c = newControls(), junk = [9, 1, 9, 7, -5, 0, -8, 1, 9, 4, -9, 1]; apply(c, junk, (k) => k === 'sheet' || k === 'reef', BOATS.comfortina39);
    expect(c).toMatchObject({ autoTrim: true, sheet: 1, reef: 2, head: null, kite: false, motor: 0, steer: 0 }); apply(c, junk, () => true, BOATS.laser); expect(c).toMatchObject({ kite: false, reef: 0, motor: -1, hike: -1, board: 0, head: 1 });
    const d = newControls(); Object.assign(d, { head: 'auto', reef: 1, sheet: 0.25 }); const e = newControls(); apply(e, encode(d, 0), () => true, BOATS.swan60); expect(e).toMatchObject({ head: 'auto', reef: 1, sheet: 0.25 });
  });
});

describe('sharing a boat over the network', () => {
  const m = (id: string, boat: BoatId, w?: string, share = 1) => ({ id, boat, with: w, share });
  it('meets wishes only as far as there is room, and in one step', () => {
    const l = settle([m('a', 'skiff49'), m('b', 'laser', 'a'), m('c', 'laser', 'a'), m('d', 'laser', 'b'), m('e', 'laser', 'x'), m('f', 'swan60', undefined, 0)], null);
    expect(l.map((q) => q.with)).toEqual([undefined, 'a', undefined, undefined, undefined, undefined]); expect(settle([m('a', 'laser'), m('b', 'laser', 'a')], null)[1].with).toBeUndefined(); expect(settle([m('a', 'laser'), m('b', 'laser', 'a')], 'swan60')[1].with).toBe('a'); expect(settle([m('f', 'swan60', undefined, 0), m('b', 'laser', 'f')], null)[1].with).toBeUndefined();
    expect(shipsOf(l)).toContainEqual({ id: 'a', owner: 'a', crew: ['a', 'b'] }); expect(BOAT_IDS.map((id) => places(BOATS[id]))).toEqual(BOAT_IDS.map((id) => ({ laser: 1, moth: 1, skiff49: 2, j70: 4 })[id as string] ?? places(BOATS[id])));
  });
  it('only the owner reports a boat, and somebody on board inherits it', () => {
    const s: Ship[] = [{ id: 'a', owner: 'a', crew: ['a', 'b', 'c'] }, { id: 'd', owner: 'd', crew: ['d'] }];
    expect(owns(s, 'a', 'a')).toBe(true); expect(owns(s, 'b', 'a')).toBe(false); expect(owns(s, 'b', 'b')).toBe(false); expect(owns([], 'b', 'b')).toBe(true);
    const t = without(s, 'a', ['d', 'c', 'b']); expect(t[0]).toEqual({ id: 'a', owner: 'c', crew: ['b', 'c'] }); expect(owns(t, 'a', 'a')).toBe(false); expect(without(without(without(s, 'a', []), 'b', []), 'c', [])).toEqual([s[1]]);
  });
  it('throws out whatever is not well formed', () => {
    const c = new Array(12).fill(0), good: CrewInput = { n: 1, s: 'helm', w: [0, ''], y: [0, '', 0], h: [0, null], c, p: [0, 0, 0, 0, 0] }; expect(cleanInput(good)).toEqual(good);
    for (const bad of [null, 5, 'x', [], {}, { ...good, n: NaN }, { ...good, s: 'x'.repeat(99) }, { ...good, c: [1] }, { ...good, c: c.map(() => Infinity) }, { ...good, c: c.map(() => '1') }, { ...good, p: [1e9, 0, 0, 0, 0] }, { ...good, w: [1] }, { ...good, w: 'ab' }, { ...good, h: [1, 'n'] }, { ...good, y: [1, 5, 1] }]) expect(cleanInput(bad)).toBeNull();
    const deck = { c, h: null, p: [['a', 'helm', 0, 1, 0, 0, 0, 0, 0]], a: [] }; expect(cleanDeck(deck)).toEqual(deck); for (const bad of [null, {}, { ...deck, p: new Array(7).fill(deck.p[0]) }, { ...deck, p: [['a']] }, { ...deck, a: [['a', 'b']] }, { ...deck, h: NaN }]) expect(cleanDeck(bad)).toBeUndefined();
    expect(cleanShips([{ id: 'a', owner: 'x', crew: ['a'] }, { id: 'b', owner: 'b', crew: ['b', 'b'] }, null, { id: 'c', owner: 'c', crew: ['c', 'd'] }, { id: 'e', owner: 'd', crew: ['d'] }])).toEqual([{ id: 'c', owner: 'c', crew: ['c', 'd'] }]); expect(cleanShips('x')).toEqual([]);
  });
});

describe('on deck', () => {
  it.each(BIG)('%s: every station can be walked to, on the deck all the way', (id) => {
    const s = BOATS[id], d = deckOf(s), at = stationsOf(id).flatMap((q) => (q.lee ? [[q.x, q.z], [q.x, -q.z]] : [[q.x, q.z]]));
    for (const a of at) for (const b of at) if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.7) { const r = route(d, s, a[0], a[1], b[0], b[1]); expect(r.length, `${a} to ${b}`).toBeGreaterThan(0); for (const p of r) expect(d.free(p[0], p[1])).toBe(true); expect(Math.hypot(r.at(-1)![0] - b[0], r.at(-1)![1] - b[1])).toBeLessThan(0.75); }
  });
  it.each(BIG)('%s: nobody gets off her deck, through the mast or up a wall', (id) => {
    const b = boat(id, 90), s = b.spec, w = new Walker(b, stationsOf(id)[0].x, 0), d = w.deck; let far = 0; let r = 7;
    for (let i = 0; i < 60; i++) { r = (r * 16807) % 2147483647; const a = (r / 2147483647) * Math.PI * 2; for (let k = 0; k < 200; k++) { const x = w.x, z = w.z, f = d.floor(x, z); w.step(1 / 60, Math.cos(a), Math.sin(a)); const l = Math.hypot(w.x - x, w.z - z); expect(l).toBeLessThan(PACE / 60 + 1e-6); if (l) { expect(d.free(w.x, w.z)).toBe(true); expect(Math.abs(d.floor(w.x, w.z) - f)).toBeLessThanOrEqual(d.step + 1e-9); } far = Math.max(far, Math.abs(w.x)); } }
    expect(far).toBeLessThan(s.hull.loa / 2);
  });
  it('the sheeted headsail is in the way', () => {
    const b = boat('comfortina39', 60); b.sails.find((q) => q.kind === 'jib')!.beta = 0.4; const w = headsail(b)!, x = 3, z = -Math.tan(0.4) * (w[0] - x), d = deckOf(b.spec); expect(passable(d, x, z - 0.15, x, z + 0.15, w)).toBe(false); expect(passable(d, x, z - 0.15, x, z + 0.15)).toBe(true);
  });
});

/** Two devices sailing one boat, with a line between them that is slow and loses messages. */
function pair(id: BoatId, o: { delay?: number; loss?: number; twa?: number; wind?: number } = {}) {
  const envs = [steady(o.wind ?? 11), steady(o.wind ?? 11)], twa = o.twa ?? 60, A = boat(id, twa), B = boat(id, twa), ship: Ship = { id: 's', owner: 'ann', crew: ['ann', 'bo'] }, helms: Helm[] = [{ steer: 0, hold: null, stick: 0, pedals: 0 }, { steer: 0, hold: null, stick: 0, pedals: 0 }];
  const a = new Company(A, helms[0], 'ann', ship, 0), b = new Company(B, helms[1], 'bo', ship, 0), q: { at: number; f: () => void }[] = []; let i = 0, r = 5; const said: string[][] = [[], []]; a.say = (s) => said[0].push(s); b.say = (s) => said[1].push(s);
  const send = (f: () => void) => { r = (r * 16807) % 2147483647; if (r / 2147483647 >= (o.loss ?? 0)) q.push({ at: i * DT + (o.delay ?? 0) / 1000, f }); }, on = [true, true];
  const p = { A, B, a, b, helms, said, on, get t() { return i * DT; }, gap: () => Math.hypot(A.x - B.x, A.z - B.z), run(secs: number, each?: (t: number) => void) {
    for (const end = i + secs / DT; i < end; i++) {
      const t = i * DT; for (const m of q.splice(0)) if (m.at <= t) m.f(); else q.push(m);
      [A, B].forEach((s, k) => { if (!on[k]) return; if (i % 2 === 0) { envs[k].setTime(t); envs[k].meanFrom = 0; [a, b][k].tick(2 * DT, t); if (![a, b][k].owner) [a, b][k].follow.record(s, t); } s.step(DT, envs[k]); });
      if (i % 6 === 0) { if (on[1] && !b.owner) { const m = structuredClone(b.input()); send(() => { if (on[0]) a.heard('bo', m); }); } const [O, S, T] = b.owner ? [b, B, a] : [a, A, b]; if (on[b.owner ? 1 : 0]) { const d = structuredClone(O.report()), s = S.pack(), at = t; send(() => { if (!T.owner) T.told(d, s, at, i * DT, envs[1]); }); } }
      each?.(t);
    }
  } };
  return p;
}

describe('two devices, one boat', () => {
  it.each(['skiff49', 'dragon', 'j70', 'comfortina39', 'swan60', 'ac75', 'barque'] as const)('%s: both screens show the same boat with 120 ms of delay and every fifth message lost', (id) => {
    const p = pair(id, { delay: 120, loss: 0.2 }); let worst = 0, jump = 0, last = [p.B.x, p.B.z]; p.helms[0].hold = p.A.heading;
    p.run(25, (t) => { if (t > 3) { worst = Math.max(worst, p.gap()); jump = Math.max(jump, Math.abs(Math.hypot(p.B.x - last[0], p.B.z - last[1]) - Math.hypot(p.B.vx, p.B.vz) * DT)); } last = [p.B.x, p.B.z]; if (Math.abs(t - 8) < DT) p.helms[0].hold = wrap(p.A.heading + 0.5); });
    expect(worst).toBeLessThan(0.6); expect(jump).toBeLessThan(0.12); expect(Math.abs(wrap(p.A.heading - p.B.heading))).toBeLessThan(3 * DEG); expect(p.B.stw).toBeGreaterThan(1);
  });
  it('the trimmer works the sheets, the helmsman steers, and neither can do the other’s job', () => {
    const p = pair('comfortina39', { delay: 60 }); p.helms[0].hold = p.A.heading; p.run(4); expect(p.b.may('sheet')).toBe(true); expect(p.a.may('sheet')).toBe(false);
    p.B.c.autoTrim = false; p.B.c.sheet = 0.9; p.A.c.sheet = 0.1; p.run(0.3); expect(p.A.c.sheet).toBeCloseTo(0.9, 2); p.run(6); expect(p.A.sails[0].pos).toBeGreaterThan(0.8);
    const h = p.A.heading; p.helms[1].steer = 1; p.helms[1].hold = 0; p.run(4); expect(p.helms[1].steer).toBe(0); expect(Math.abs(wrap(p.A.heading - h))).toBeLessThan(6 * DEG);
  });
  it('no delay for the one who steers from another device', () => {
    const p = pair('j70', { delay: 200 }); p.helms[0].hold = p.A.heading; p.run(3); p.b.take('helm'); p.run(1); expect(p.a.requests).toHaveLength(1); p.a.answer('bo', true); p.run(1); expect(p.b.station?.id).toBe('helm'); expect(p.a.station?.id).toBe('main'); expect(p.said[1]).toContain('You have the helm');
    p.helms[1].hold = null; p.helms[1].steer = 0.5; p.run(0.1); expect(p.B.rudder).not.toBe(0); expect(Math.sign(p.B.c.steer)).toBe(1); p.run(2); expect(p.A.c.steer).toBeCloseTo(0.5, 1); expect(p.gap()).toBeLessThan(0.8);
  });
  it('holds the course when nobody steers, and lets the crew trim', () => {
    const p = pair('swan60', { delay: 50 }); p.run(1); const h = p.A.heading; p.a.leave(); p.b.leave(); p.run(8); expect(p.a.watch.who('steer')).toEqual([]); expect(p.helms[0].hold).not.toBeNull(); expect(Math.abs(wrap(p.A.heading - h))).toBeLessThan(8 * DEG); expect(p.A.c.autoTrim).toBe(true); expect(p.gap()).toBeLessThan(0.6);
  });
  it('somebody who drops out leaves the sheets to the skipper; lies about a station change nothing', () => {
    const p = pair('comfortina39'); p.run(1); p.on[1] = false; p.run(4); expect(p.a.may('sheet')).toBe(true);
    const c = new Array(12).fill(0), i: CrewInput = { n: 1e6, s: 'helm', w: [0, ''], y: [0, '', 0], h: [9, 1], c: c.map(() => 1), p: [99, 50, 0, 2, 1] }; p.a.heard('bo', i); p.run(0.1); expect(p.A.c.steer).toBe(0); expect(p.A.c.kite).toBe(false); expect(Math.abs(p.A.hands[1].x)).toBeLessThan(6); p.a.heard('eve', i); expect(p.a.mates).toHaveLength(2);
  });
  it('the boat passes to the crew without a jump when her owner leaves', () => {
    const p = pair('comfortina39', { delay: 100, loss: 0.1 }); p.helms[0].hold = p.A.heading; p.run(8); p.on[0] = false; const at = [p.B.x, p.B.z], v = Math.hypot(p.B.vx, p.B.vz); p.run(0.5); p.b.crew({ owner: 'bo', crew: ['bo'] }); let jump = 0, last = [p.B.x, p.B.z];
    p.run(6, () => { jump = Math.max(jump, Math.abs(Math.hypot(p.B.x - last[0], p.B.z - last[1]) - Math.hypot(p.B.vx, p.B.vz) * DT)); last = [p.B.x, p.B.z]; });
    expect(p.b.owner).toBe(true); expect(p.b.mates.map((m) => m.id)).toEqual(['bo']); expect(jump).toBeLessThan(0.02); expect(Math.hypot(p.B.x - at[0], p.B.z - at[1])).toBeGreaterThan(v * 4); expect(p.helms[1].hold).not.toBeNull(); expect(p.b.may('sheet')).toBe(true); p.b.take('helm'); p.run(3); expect(p.b.station?.id).toBe('helm');
  });
  it('two at the wheels steer together', () => {
    const p = pair('swan60'); p.run(3); p.b.take(p.a.station!.id === 'helmS' ? 'helmP' : 'helmS'); p.run(1); p.helms[0].steer = 0.4; p.helms[1].steer = 0.3; p.run(0.5); expect(p.A.c.steer).toBeCloseTo(0.7, 1); p.helms[1].steer = -0.4; p.run(0.5); expect(p.A.c.steer).toBeCloseTo(0, 1);
  });
  it('walks to a free station by standing there', () => {
    const p = pair('comfortina39'); p.run(1); p.b.push = [0, 1]; p.run(0.2); p.b.push = [0, 0]; p.run(1); expect(p.b.station).toBeNull(); p.b.walker.go(-3.35, 0.86, 0); p.run(6); expect(p.b.station?.id).toBe('cockpit'); expect(Math.hypot(p.a.mate('bo')!.x - p.b.me.x, p.a.mate('bo')!.z - p.b.me.z)).toBeLessThan(0.1);
  });
});

describe('weight', () => {
  /** Mean heel to leeward and bow-down trim, degrees, with one person standing somewhere. */
  const stand = (id: BoatId, hands: { x: number; y: number; z: number }[]) => { const env = steady(9), b = boat(id, 60); let heel = 0, trim = 0, n = 0; b.c.autoHike = false; b.hands = hands; for (let i = 0; i < 40 / DT; i++) { if (i % 4 === 0) { env.setTime(i * DT); env.meanFrom = 0; } steerTo(b, wrap(b.wind.from - 60 * DEG)); b.step(DT, env); b.x = b.z = 0; if (i > 25 / DT) { heel -= b.heel / DEG; trim -= Math.asin(b.R[3]) / DEG; n++; } } return { heel: heel / n, trim: trim / n }; };
  it('a person on the rail or at the bow matters on a small boat and hardly on a big one', () => {
    const y = 1, eff = (id: BoatId) => { const s = BOATS[id], mid = stand(id, [{ x: 0, y, z: 0 }]); return { heel: stand(id, [{ x: 0, y, z: -s.hull.beam * 0.45 }]).heel - stand(id, [{ x: 0, y, z: s.hull.beam * 0.45 }]).heel, trim: stand(id, [{ x: s.hull.loa * 0.42, y, z: 0 }]).trim - mid.trim }; };
    const d = eff('dragon'), c = eff('comfortina39'), s = eff('swan60'); expect(d.heel).toBeGreaterThan(3); expect(d.heel).toBeGreaterThan(c.heel * 2.5); expect(c.heel).toBeGreaterThan(s.heel * 1.5); expect(s.heel).toBeGreaterThan(0.1); expect(d.trim).toBeGreaterThan(0.6); expect(d.trim).toBeGreaterThan(c.trim * 3); expect(c.trim).toBeGreaterThan(s.trim); expect(s.trim).toBeGreaterThan(0);
  }, 60000);
  it('with nobody but her own crew a boat sails exactly as before', () => {
    // One player standing in for a sailor who sits where the crew sits is the same boat, but for rounding.
    const a = stand('comfortina39', []), b = stand('comfortina39', [{ x: BOATS.comfortina39.crew.x, y: BOATS.comfortina39.crew.y, z: 0 }]); expect(Math.abs(b.heel - a.heel)).toBeLessThan(0.1); expect(Math.abs(b.trim - a.trim)).toBeLessThan(0.1);
  }, 60000);
});
