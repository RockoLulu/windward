import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Broker, Door, Line } from '../src/net/broker.ts';
import { BARE } from '../src/game/dock.ts';
import { lying } from '../src/game/meet.ts';
import { wrap } from '../src/sim/math.ts';
import { steerTo } from '../src/sim/pilot.ts';
import { ANCHORED, ports } from '../src/sim/ports.ts';
import { DepthMap, arena, setRegion } from '../src/sim/world.ts';
import { cleanName, decent } from '../src/net/names.ts';
import { CREW, Clock, OpenWater, SLOTS, cleanPack, cleanSailor, commonHour, commonSea, commonTime, dayOf, newId, pace, read, slotName } from '../src/net/openwater.ts';
import { BoatSim } from '../src/sim/boat.ts';
import { BOAT_IDS } from '../src/sim/boats.ts';
import { Env } from '../src/sim/weather.ts';

const NOON = Date.UTC(2026, 5, 10, 12), HALF: [number, number] = [4500, 4500];
/** A broker in memory with its delays. `frozen` names stay taken but nobody answers, as with a phone that lost its network. */
class Fake implements Broker {
  doors = new Map<string, { onLine: (l: Line) => void }>(); frozen = new Set<string>(); down = false; opens = 0; dials = 0; lines: [Line & { cut: () => void }, Line][] = [];
  async open(id: string): Promise<Door | 'taken' | 'down'> {
    this.opens++; await new Promise((r) => setTimeout(r, 60)); if (this.down) return 'down'; if (this.doors.has(id)) return 'taken'; let on = true;
    const door: Door = {
      onLine: (l) => l.close(), onLost: () => {}, again: async () => (this.down ? 'down' : 'open'), shut: () => { if (on) { on = false; this.doors.delete(id); } }, close: () => door.shut(),
      dial: async (to, ms) => {
        this.dials++; if (!on || this.down) return 'lost'; if (this.frozen.has(id)) { await new Promise((r) => setTimeout(r, ms)); return 'mute'; } await new Promise((r) => setTimeout(r, 90)); if (this.frozen.has(to)) { await new Promise((r) => setTimeout(r, ms)); return 'mute'; }
        const d = this.doors.get(to); if (!d) { await new Promise((r) => setTimeout(r, 5000)); return 'nobody'; } let open = true;
        const end = (from: string): Line => ({ from, backlog: 0, onText: () => {}, onClose: () => {}, send: () => {}, close: () => {} }), a = end(to), b = end(id), shut = () => { if (!open) return; open = false; setTimeout(() => { a.onClose(); b.onClose(); }, 20); };
        a.send = (t) => { if (open) setTimeout(() => b.onText(t), 25); }; b.send = (t) => { if (open) setTimeout(() => a.onText(t), 25); }; a.close = b.close = shut; this.lines.push([Object.assign(a, { cut: () => { open = false; } }), b]); d.onLine(b); return a;
      },
    };
    this.doors.set(id, door); return door;
  }
}
const all: OpenWater[] = []; let sim: BoatSim;
const player = (broker: Broker, name = 'Ann', seed = all.length + 1) => { let r = seed * 0.137; const w = new OpenWater({ broker, region: 'sweden', day: dayOf(NOON), half: HALF, me: { id: newId(), name, boat: 'j70', color: '#c8202c' }, random: () => (r = (r + 0.381) % 1) }); all.push(w); return w; };
const run = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const stranger = async (b: Fake) => { const p = b.open('windward-evil'); await run(100); return (await p) as Door; };
const pack = (x = 0, z = 0) => { sim.place(x, z, 1, 2); return sim.pack(); };
const states = (...l: OpenWater[]) => l.map((w) => w.state).sort().join(' ');

beforeEach(() => { vi.useFakeTimers({ now: NOON, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] }); sim = new BoatSim('x', 'j70'); });
afterEach(() => { for (const w of all.splice(0)) w.stop(); vi.useRealTimers(); });

describe('open water: finding each other', () => {
  it('the first takes the first slot, the next ones join and see each other sail', async () => {
    const b = new Fake(), a = player(b), c = player(b, 'Bo'), d = player(b, 'Cy'); a.start(); await run(500); c.start(); d.start(); await run(3000);
    expect(a.state).toBe('host'); expect(a.slot).toBe(0); expect([c.state, d.state]).toEqual(['guest', 'guest']); for (const w of [a, c, d]) expect(w.seen.size).toBe(2);
    c.tell(pack(100, 50), c.time); d.tell(pack(-80, 20), d.time); await run(300); expect(d.seen.get(c.me.id)!.s![0]).toBeCloseTo(100, 0); expect(a.seen.get(d.me.id)!.s![0]).toBeCloseTo(-80, 0);
    // Guests let go of the broker once they are on board: only the host's name is left.
    await run(5000); expect(b.doors.size).toBe(1);
  });
  it('sorts out those who start in the same moment', async () => { const b = new Fake(), l = [player(b), player(b), player(b)]; for (const w of l) w.start(); await run(8000); expect(states(...l)).toBe('guest guest host'); });
  it('fills a slot, then opens the next one', async () => {
    const b = new Fake(), l = Array.from({ length: CREW + 2 }, () => player(b)); for (const w of l) { w.start(); await run(700); } await run(4000);
    expect(l.filter((w) => w.slot === 0).length).toBe(CREW); expect(l.filter((w) => w.slot === 1).length).toBe(2); expect(Math.max(...l.map((w) => w.seen.size))).toBe(CREW - 1);
  });
  it('two lonely hosts in different slots find each other', async () => {
    const b = new Fake(), a = player(b), c = player(b); b.frozen.add(slotName('sweden', dayOf(NOON), 0)); b.doors.set(slotName('sweden', dayOf(NOON), 0), { onLine: () => {} }); a.start(); await run(15000); expect(a.slot).toBe(1);
    b.frozen.clear(); b.doors.delete(slotName('sweden', dayOf(NOON), 0)); c.start(); await run(1000); expect(c.slot).toBe(0); await run(150000); expect(states(a, c)).toBe('guest host'); expect(a.seen.size + c.seen.size).toBe(2);
  });
  it('gives nobody a second name, and stops without a trace', async () => { const b = new Fake(), a = player(b), c = player(b); a.start(); c.start(300); await run(4000); a.stop(); c.stop(); await run(1000); expect(b.doors.size).toBe(0); const n = b.opens; await run(600000); expect(b.opens).toBe(n); expect(vi.getTimerCount()).toBe(0); });
});

describe('open water: when things go wrong', () => {
  it('stays together when the host leaves', async () => {
    const b = new Fake(), l = [player(b), player(b), player(b), player(b)]; for (const w of l) { w.start(); await run(600); } await run(3000); const [h, ...rest] = l; let lost = 0; for (const w of rest) w.onChange = () => { for (const q of rest) if (q !== w && !w.seen.has(q.me.id)) lost++; };
    h.stop(); await run(6000); expect(states(...rest)).toBe('guest guest host'); expect(rest[0].state).toBe('host'); expect(rest.every((w) => w.slot === 0)).toBe(true); expect(lost).toBe(0); await run(10000); for (const w of rest) expect(w.seen.size).toBe(2);
  });
  it('moves on when the host falls silent and its name stays taken', async () => {
    const b = new Fake(), l = [player(b), player(b), player(b)]; for (const w of l) { w.start(); await run(600); } await run(6000); b.frozen.add(slotName('sweden', dayOf(NOON), 0)); for (const [a] of b.lines) a.cut(); (l[0] as unknown as { tick(): void }).tick = () => {};
    await run(16000); expect(states(l[1], l[2])).toBe('guest host'); expect(l[1].slot).toBe(1); expect(l[1].seen.has(l[2].me.id)).toBe(true);
  });
  it('notices that its line to the broker is dead, and can be joined again', async () => {
    const b = new Fake(), a = player(b), c = player(b), zero = slotName('sweden', dayOf(NOON), 0); a.start(); await run(1000); b.frozen.add(zero); const n = b.opens; await run(50000); expect(b.opens).toBeGreaterThan(n); b.frozen.delete(zero); await run(1000); expect(a.state).toBe('host'); c.start(); await run(3000); expect(states(a, c)).toBe('guest host');
    c.stop(); await run(500); const h = a.state === 'host' ? a : c; h.rewire(); await run(2000); expect(h.state).toBe('host'); expect(b.doors.size).toBe(1);
  });
  it('leaves those in peace whom its network cannot reach', async () => {
    const b = new Fake(), names = [0, 1, 2].map((k) => slotName('sweden', dayOf(NOON), k)); for (const n of names) { b.frozen.add(n); b.doors.set(n, { onLine: () => {} }); }
    const a = player(b); a.start(); await run(60000); expect(a.state).toBe('host'); expect(a.slot).toBe(3); const n = b.opens, d = b.dials; await run(3600000); expect(a.slot).toBe(3); expect(b.opens).toBe(n); expect(b.dials - d).toBeLessThan(60);
  });
  it('asks a broker that is down less and less often, and comes back', async () => {
    const b = new Fake(); b.down = true; const a = player(b); a.start(); await run(60000); expect(a.state).toBe('waiting'); expect(b.opens).toBeLessThanOrEqual(4); await run(3600000); expect(b.opens).toBeLessThan(20); b.down = false; await run(460000); expect(a.state).toBe('host');
  });
  it('drops guests that send rubbish, and takes no notice of it', async () => {
    const b = new Fake(), a = player(b); a.start(); await run(500); const d = await stranger(b), go = async () => { const p = d.dial(slotName('sweden', dayOf(NOON), 0), 5000); await run(200); return await p as Line; };
    const l = await go(); l.send('{"k":"hi","me":{"id":"x"}}'); await run(1000); expect(a.seen.size).toBe(0);
    const m = await go(); let shut = false; m.onClose = () => { shut = true; }; m.send(JSON.stringify({ k: 'hi', me: { id: 'aaaaaaaaaa', name: '<b>Eve</b>', boat: 'j70', color: 'red' } })); await run(100); expect(a.seen.get('aaaaaaaaaa')).toMatchObject({ name: 'bEve/b', color: '#1f5fbf' });
    const s = pack(); for (const t of ['', 'x'.repeat(5000), '[]', '{"k":"at"}', '{"k":"who","l":[]}', JSON.stringify({ k: 'at', t: 1, s: s.slice(1) }), JSON.stringify({ k: 'at', t: 1, s: [1e9, ...s.slice(1)] })]) m.send(t); await run(100); expect(a.seen.get('aaaaaaaaaa')!.s).toBeNull(); expect(shut).toBe(false);
    for (let i = 0; i < 60; i++) m.send('rubbish'); await run(200); expect(shut).toBe(true); expect(a.seen.size).toBe(0); const n = await go(); n.send(JSON.stringify({ k: 'hi', me: { id: 'bbbbbbbbbb', name: 'Eve', boat: 'j70', color: '#c8202c' } })); await run(200); expect(a.seen.size).toBe(0);
  });
  it('lets nobody take the place of somebody on board', async () => {
    const b = new Fake(), a = player(b), c = player(b); a.start(); await run(500); c.start(); await run(1500); const d = await stranger(b); const p = d.dial(slotName('sweden', dayOf(NOON), 0), 5000); await run(200); const l = await p as Line, got: unknown[] = []; l.onText = (t) => got.push(t);
    l.send(JSON.stringify({ k: 'hi', me: { ...c.me, name: 'Eve' } })); await run(300); expect(got).toEqual(['{"k":"no"}']); expect(a.seen.get(c.me.id)!.name).toBe(c.me.name); expect(c.state).toBe('guest');
  });
});

describe('open water: what strangers send', () => {
  it('takes only sound introductions', () => { for (const v of [null, 1, 'x', {}, { id: 'aaaaaaaaaa', boat: 'battleship' }, { id: 'a<b>aaaaaa', boat: 'j70' }, { id: 'aaaaaaaaaa'.repeat(9), boat: 'j70' }]) expect(cleanSailor(v)).toBeNull(); expect(cleanSailor({ id: 'aaaaaaaaaa', boat: 'laser', name: 7, color: 'url(x)' })).toEqual({ id: 'aaaaaaaaaa', boat: 'laser', name: 'Sailor', color: '#1f5fbf' }); });
  it('takes an honest report of every class unharmed, and in one short message', () => { for (const id of BOAT_IDS) { const b = new BoatSim('x', id); b.place(1234, -2345, 2, 4); const s = b.pack(), p = cleanPack(id, s, HALF)!; expect(p.length, id).toBe(s.length); p.forEach((v, i) => expect(v, `${id} ${i}`).toBeCloseTo(s[i], 1)); expect(JSON.stringify({ k: 'at', t: 86399.999, s }).length).toBeLessThan(1000); } });
  it('refuses or tames impossible ones', () => {
    const s = pack(), bad = (i: number, v: unknown) => cleanPack('j70', s.map((q, k) => (k === i ? v : q)), HALF);
    for (const v of [null, {}, 'x', [], s.slice(1), [...s, 0]]) expect(cleanPack('j70', v, HALF)).toBeNull(); for (const [i, v] of [[0, 1e6], [1, 90], [3, 5], [7, 400], [9, NaN], [20, '1'], [22, null], [2, Infinity]] as const) expect(bad(i, v), `${i}`).toBeNull();
    expect(bad(11, 99)![11]).toBe(3); expect(bad(17, -5)![17]).toBe(0);
  });
  it('reads short objects only', () => { for (const v of [5, null, '', '[]', '1', '{}', '{"k":1}', `{"k":"${'x'.repeat(2000)}"}`, '{"k":']) expect(read(v, 1400)).toBeNull(); expect(read('{"k":"p"}', 1400)).toEqual({ k: 'p' }); });
  it('passes on who is made fast, and a berth only for a boat that lies in it', async () => {
    const b = new Fake(), a = player(b), c = player(b); a.start(); await run(500); c.start(); await run(2000); const at = async (m: unknown) => { c.tell(pack(10, 10), c.time, m as number); await run(1200); return a.seen.get(c.me.id)!.m; };
    expect(await at(7)).toBe(7); for (const m of [-1, 1.5, BARE + 1, '7', null, {}]) expect(await at(m)).toBeUndefined();
    setRegion('sweden'); const q = ports()[0].berths[0], s = pack(q.x + 2, q.z); s[7] = s[9] = 0; expect(lying({ s, m: q.id })).toBe(q.id); expect(lying({ s: pack(q.x + 300, q.z), m: q.id })).toBe(BARE); expect(lying({ s, m: ANCHORED - 1 })).toBe(BARE); expect(lying({ s, m: ANCHORED })).toBe(ANCHORED); expect(lying({ s })).toBeUndefined();
  });
  it('shows a RIB at full speed and in bends where she is, planing and with her engine running', async () => {
    const b = new Fake(), ann = player(b), bo = player(b, 'Bo'); ann.me.boat = bo.me.boat = 'rib'; ann.start(); await run(500); bo.start(); await run(3000); expect([ann.state, bo.state]).toEqual(['host', 'guest']);
    const wf = 1, map = new DepthMap(wf), env = new Env({ seed: 4, region: 'sweden', weather: 'fair', windFrom: wf, hour: 12, dayRate: 0 }, map), at = arena(0.8, false), rib = () => { const r = new BoatSim('r', 'rib'); r.place(at.x, at.z, 0.5, 0); return r; }, real = [rib(), rib()], seen = [rib(), rib()], w = [ann, bo]; real[1].x += 40; seen[1].x += 40;
    const t0 = ann.time; let off = 0, jump = 0, turn = 0; for (const r of real) r.c.motor = 1;
    for (let i = 0; i < 60 * 20; i++) {
      const T = t0 + i / 60; env.setTime(T);
      real.forEach((r, k) => { steerTo(r, 0.5 + (i > 600 ? Math.sin(i / 150) * 0.9 : 0)); for (let n = 0; n < 2; n++) r.step(1 / 120, env); r.events.length = 0; w[k].tell(r.pack(), T); });
      await run(1000 / 60);
      seen.forEach((m, k) => { const q = w[1 - k].seen.get(w[k].me.id)!, r = real[k]; if (!q.s) return; const x = m.x, z = m.z; m.mirror(q.s, T - q.t, 1 / 60, env); if (i < 120) return; off = Math.max(off, Math.hypot(m.x - r.x, m.z - r.z)); jump = Math.max(jump, Math.abs(Math.hypot(m.x - x, m.z - z) - r.sog / 60)); turn = Math.max(turn, Math.abs(wrap(m.heading - r.heading))); });
    }
    real.forEach((r, k) => { const e = seen[k].engine!; expect(r.stw).toBeGreaterThan(9); expect(e.plane).toBeCloseTo(r.engine!.plane, 1); expect(e.lever).toBeCloseTo(1, 1); expect(Math.abs(e.rpm - r.engine!.rpm)).toBeLessThan(300); expect(Math.abs(seen[k].pitch - r.pitch)).toBeLessThan(0.1); });
    expect(off).toBeLessThan(1.5); expect(jump).toBeLessThan(0.15); expect(turn).toBeLessThan(0.3);
  });
  it('sends less to those far away', () => { expect([100, 800, 3000].map(pace)).toEqual([0.1, 0.25, 1]); });
});

describe('open water: names', () => {
  it('leaves ordinary names alone', () => { for (const n of ['Ann', 'Cassandra', 'Marsch', 'Hancock', 'Dick', 'Ignazio', 'Jürgen', 'Åse', 'Essex', 'Scunthorpe', 'Nigel', 'Saul', 'Ass. Prof. Li'.slice(5), 'Bo 7', 'Søren', 'Анна', 'O\'Brien', 'Analena', 'Hassan', 'Kai-Uwe', 'Sue & Bob'.replace('& ', '')]) expect(cleanName(n), n).toBe(n); });
  it('replaces insults and links, also in disguise', () => { for (const n of ['fuck you', 'F.u.c.k', 'fuuuck', 'sh1t', 'Arschloch', '4rschl0ch', 'Hurensohn', 'Wichser', 'f i c k', 'N1gg3r', 'Hitler', 'A$$hole', 'visit x.com', 'https://a', 'www.a.b', 'foo.de', 't.me/abc', 'discord gg', '0171234567']) expect(decent(n), n).toBe(false); });
  it('makes one short line of plain text', () => { expect(cleanName('  a\u0000\n‮b   c ')).toBe('ab c'); expect(cleanName('<img src=x>').includes('<')).toBe(false); expect([...cleanName('x́́́́y'.repeat(30))].length).toBeLessThanOrEqual(17); for (const v of [null, 5, {}, '', '   ', '...', '​']) expect(cleanName(v)).toBe('Sailor'); });
});

describe('open water: one sea for everyone', () => {
  it('is the same for all in a region on a day, and differs between them', () => {
    const d = dayOf(NOON); expect(commonSea('sweden', d)).toEqual(commonSea('sweden', d)); expect(commonSea('sweden', d)).not.toEqual(commonSea('sweden', d + 1)); expect(commonSea('sweden', d).seed).not.toBe(commonSea('norway', d).seed); const h = commonHour('sweden', NOON); expect(h).toBeGreaterThanOrEqual(0); expect(h).toBeLessThan(24);
    const at = () => { const e = new Env(commonSea('sweden', d)); e.setTime(commonTime(NOON, d)); return [e.wind(300, -200, { x: 0, z: 0, speed: 0, from: 0 } as never), e.hour]; }; expect(at()).toEqual(at());
  });
  it('changes at four in the morning', () => { expect(dayOf(Date.UTC(2026, 5, 11, 3, 59))).toBe(dayOf(NOON)); expect(dayOf(Date.UTC(2026, 5, 11, 4))).toBe(dayOf(NOON) + 1); expect(commonTime(NOON, dayOf(NOON))).toBe(8 * 3600); });
  it('names slots by region, day and number, in the form the broker takes', () => { const l = new Set<string>(); for (const r of ['sweden', 'schlei'] as const) for (const d of [1, 2]) for (let s = 0; s < SLOTS; s++) l.add(slotName(r, d, s)); expect(l.size).toBe(4 * SLOTS); for (const n of l) expect(n).toMatch(/^[A-Za-z0-9]+(?:[ _-][A-Za-z0-9]+)*$/); });
  it('follows the clock of the host, but is not shaken by it', async () => {
    const c = new Clock(); c.hear(10_050_000, 100, 10_000_000, 1000); expect(c.offset).toBe(50_050); c.hear(99e9, 100, 10_000_000, 2000); expect(c.offset).toBe(50_050); for (const v of [NaN, '5', null]) c.hear(v, 50, 0, 3000); expect(c.offset).toBe(50_050); c.hear(10_050_060, 60, 10_000_000, 4000); expect(c.offset).toBe(50_090);
  });
});
