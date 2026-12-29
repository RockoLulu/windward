import { describe, expect, it } from 'vitest';
import { Smuggling, type Den } from '../src/game/smuggling.ts';
import { cleanAsk, cleanDrop, cleanNews, type Ask, type News } from '../src/net/runlink.ts';
import { BoatSim } from '../src/sim/boat.ts';
import { noUpgrades, type BoatId } from '../src/sim/boats.ts';
import type { Plane } from '../src/sim/seaplane.ts';
import { DepthMap } from '../src/sim/world.ts';
import { mulberry } from '../src/sim/math.ts';
import { CRUISE, RUNNER } from '../src/sim/run.ts';
import { Env } from '../src/sim/weather.ts';
import { HARBOURS, setRegion } from '../src/sim/world.ts';

setRegion('sweden'); const map = new DepthMap(3.6), DT = 1 / 60;
const env = (hour = 14) => new Env({ seed: 7, region: 'sweden', weather: 'fair', windFrom: 3.6, hour, dayRate: 0 }, map);
/** The game around the smugglers, without pictures: boats move only where the test puts them, but the computer's own. */
function table(id: string, kind: BoatId, e = env(), room?: Den['room'], level?: () => number) {
  const player = new BoatSim(id, kind, noUpgrades()), boats = [player], says: string[] = []; let purse = 0; const h = HARBOURS[0]; player.place(h.x, h.z, 0, 0);
  const mute = new Proxy({}, { get: (_, k) => (k === 'context' || k === 'out' ? null : () => {}) }) as Den['sound'], s = new Smuggling({ level, player, boats, env: e, sound: mute, room, ships: () => [], buoys: [], busy: () => false, aside: () => false, mine: () => true, name: (q) => q, enter: (b) => { boats.push(b); }, leave: (q) => { const i = boats.findIndex((b) => b.id === q); if (i >= 0) boats.splice(i, 1); }, toast: (t) => { says.push(t); }, reward: (n) => { purse += n; }, burst: () => {} });
  let n = 0; const tick = () => { s.fixed(DT); for (let i = 0; i < 2; i++) for (const b of [...boats]) if (b !== player) s.moves(b, DT / 2, !i); s.frame(DT); if (++n % 12 === 0) s.look(); };
  return { s, player, boats, says, e, tick, get purse() { return purse; }, put: (x: number, z: number, v = 0, hd = 0) => { player.place(x, z, hd, v); player.telemetry(); }, fly: (x: number, y: number, z: number, hd: number) => { player.place(x, z, hd, CRUISE); player.y = y; const E = player.engine as Plane; E.wet = 0; E.aloft = 1; E.agl = y; player.telemetry(); }, lie: (x: number, z: number) => { player.place(x, z, 0, 0); player.telemetry(); } };
}
type Table = ReturnType<typeof table>;
/** Sails for the player as somebody would who never makes a mistake: to where the arrow points, and stops there. */
const follow = (g: Table) => { const at = g.s.next.at; if (at) g.put(at.x, at.z); };

describe('alone', () => {
  it('has a plane throw for a sailing boat, and pays at the cove', () => {
    const g = table('me', 'laser'); g.s.start(); expect(g.s.on).toBe(true); let plane = false; for (let i = 0; i < 60 * 600 && g.s.run; i++) { g.e.t += DT; follow(g); g.s.run.patrols.length = 0; g.tick(); plane ||= g.boats.some((b) => b.id === 'courier' && b.y > 30); }
    expect(plane).toBe(true); expect(g.purse).toBeGreaterThan(180); expect(g.s.run).toBeNull(); expect(g.boats.length).toBe(1); expect(g.player.cargo).toBe(0);
  });
  it('has a friend in a RIB fetch what a player throws from the air', () => {
    const g = table('me', 'seaplane'); g.s.start(); expect(g.boats.map((b) => b.id)).toContain(RUNNER); for (let i = 0; i < 60 * 15; i++) { g.e.t += DT; g.tick(); } expect(g.s.cargo.length).toBe(3); expect(g.player.cargo).toBeGreaterThan(60);
    const r = g.s.run!; r.patrols.length = 0; for (let k = 0; k < 3; k++) { g.fly(r.mark.x + k * 15, 60, r.mark.z + 60, 0); g.tick(); g.s.throw(); for (let i = 0; i < 60 * 3; i++) { g.e.t += DT; g.tick(); } } expect(g.s.cargo.length).toBe(0); g.lie(HARBOURS[0].x, HARBOURS[0].z); expect(r.parcels.every((p) => p.at === 'free')).toBe(true);
    for (let i = 0; i < 60 * 900 && g.s.run; i++) { g.e.t += DT; g.tick(); } expect(r.parcels.filter((p) => p.at === 'home').length).toBe(3); expect(g.purse).toBeGreaterThan(200);
  });
});

/** Two devices with a line between them that delays by up to `lag` seconds and loses a share of what goes over it. */
function pair(hostBoat: BoatId, guestBoat: BoatId, lag: number, loss: number, want = [1, 1]) {
  const rnd = mulberry(5), wire: { at: number; go: () => void }[] = []; let t = 0; const post = (go: () => void) => { if (rnd() >= loss) wire.push({ at: t + lag * (0.4 + rnd() * 0.6), go }); }, copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
  const members = [{ id: 'h', run: 1 }, { id: 'g', run: 1 }], base = { members, ships: [] }; const H = { ...base, host: true, me: members[0], onRun: (_: News) => {}, onAsk: (_f: string, _q: Ask) => {}, tellRun: (q: News) => { const c = copy(q); post(() => { const n = cleanNews(c); expect(n).not.toBeNull(); G.onRun(n!); }); }, ask: () => {} }, G = { ...base, host: false, me: members[1], onRun: (_: News) => {}, onAsk: () => {}, tellRun: () => {}, ask: (q: Ask) => { const c = copy(q); post(() => H.onAsk('g', cleanAsk(c)!)); } };
  const a = table('h', hostBoat, env(), H as unknown as Den['room'], () => want[0]), b = table('g', guestBoat, env(), G as unknown as Den['room'], () => want[1]); a.e.t = b.e.t = 60; const other = [new BoatSim('g', guestBoat, noUpgrades()), new BoatSim('h', hostBoat, noUpgrades())]; a.boats.push(other[0]); b.boats.push(other[1]);
  const mirror = (from: BoatSim, to: BoatSim) => { to.x = from.x; to.y = from.y; to.z = from.z; to.vx = from.vx; to.vy = from.vy; to.vz = from.vz; to.sog = from.sog; if (from.engine && 'aloft' in from.engine) { const E = from.engine as Plane, F = to.engine as Plane; F.aloft = E.aloft; F.wet = E.wet; F.agl = E.agl; } };
  const run = (secs: number, act?: () => void) => { for (let i = 0; i < secs * 60; i++) { t += DT; a.e.t += DT; b.e.t += DT; act?.(); mirror(b.player, other[0]); mirror(a.player, other[1]); a.tick(); b.tick(); for (let k = wire.length; k--;) if (wire[k].at <= t) wire.splice(k, 1)[0].go(); } }; return { a, b, run };
}
describe('in the racing seaplane', () => {
  it('has no job for her alone, because she carries nothing', () => {
    const g = table('me', 'racer'); g.s.start(); expect(g.s.on).toBe(false); expect(g.boats.length).toBe(1); expect(g.says.length).toBe(1);
  });
});

describe('together', () => {
  for (const [who, lag, loss] of [['guest', 0.05, 0], ['guest', 0.5, 0.3], ['host', 0.5, 0.3]] as const) it(`${who} flies, the other collects: both see the same and both are paid (${lag} s, ${loss * 100} % lost)`, () => {
    const { a, b, run } = pair(who === 'host' ? 'seaplane' : 'laser', who === 'host' ? 'laser' : 'seaplane', lag, loss), fly = who === 'host' ? a : b, sail = who === 'host' ? b : a; b.s.start(); run(4); expect(a.s.on && b.s.on).toBe(true); expect(b.s.run!.mark).toEqual(a.s.run!.mark); expect(a.boats.length).toBe(2);
    const calm = () => { a.s.run?.patrols.splice(0); }; run(16, calm); expect(fly.s.cargo.length).toBe(3); const m = a.s.run!.mark;
    // Three throws in one second, while the first is still on its way to the host.
    for (let k = 0; k < 3; k++) { fly.fly(m.x + k * 14, 60, m.z + 60, 0); run(0.05, calm); fly.s.throw(); expect(fly.s.cargo.length).toBe(2 - k); run(0.3, calm); } run(5, calm); fly.lie(HARBOURS[0].x, HARBOURS[0].z);
    const at = (g: Table) => g.s.run!.parcels.map((p) => { const q = g.s.run!.where(p, a.e.t); return q && [q.x, q.y, q.z]; }); expect(at(a)).toEqual(at(b)); expect(at(a).every((q) => q)).toBe(true); expect(new Set(a.s.run!.parcels.map((p) => p.drop!.t)).size).toBe(3);
    run(420, () => { calm(); follow(sail); }); expect(a.purse).toBeGreaterThan(200); expect(b.purse).toBe(a.purse); expect(a.s.run).toBeNull(); expect(b.s.run).toBeNull();
  });
  it('meets the coastguard the host has chosen, whoever starts', () => { const { a, b, run } = pair('laser', 'laser', 0.1, 0, [2, 0]); b.s.start(); run(2); expect(a.s.run!.level).toBe(2); expect(b.s.run!.level).toBe(2); expect(b.s.run!.patrols.length).toBe(a.s.run!.patrols.length); expect(a.s.run!.patrols.length).toBeGreaterThan(1); });
  it('counts on when a guest comes back, and tells a wish once however often it arrives', () => {
    const { a, b, run } = pair('laser', 'laser', 0.6, 0.4); b.s.start(); run(6); const n = a.s.run!.n; b.s.end(); run(6); expect(a.s.run!.over).toBe(true); b.s.start(); run(8); expect(a.s.run!.over).toBe(false); expect(a.s.run!.n).toBe(n + 1); expect(b.s.run!.n).toBe(n + 1);
  });
});

it('takes nothing from the net that does not look like a run', () => {
  const g = table('me', 'laser'); g.s.start(); const log = JSON.parse(JSON.stringify(g.s.run!.log())); expect(cleanNews({ log, done: { a: 3 } })).toEqual({ log, done: { a: 3 } }); expect(cleanNews({ log: null, done: {} })).toEqual({ log: null, done: {} });
  const { level, ...old } = log; expect(level).toBe(1); expect(cleanNews({ log: old, done: {} })!.log!.level).toBe(1); for (const [q, n] of [[0, 0], [2, 2], [9, 1], ['x', 1]]) expect(cleanNews({ log: { ...log, level: q }, done: {} })!.log!.level).toBe(n);
  for (const bad of [null, 5, {}, { log: 3 }, { log: { ...log, mark: { x: NaN, z: 0 } } }, { log: { ...log, parcels: [{ ...log.parcels[0], kind: 99 }] } }, { log: { ...log, patrols: [[0, 0, 0, 1e9, 0, 0]] } }, { log: { ...log, pot: 1e9 } }]) expect(cleanNews(bad)).toBeNull();
  const d = { t: 5, x: 1, y: 60, z: 2, vx: 40, vy: 0, vz: 0, wx: 3, wz: 3 }; expect(cleanDrop(d)).toEqual(d); expect(cleanDrop({ ...d, vx: 900 })).toBeNull(); expect(cleanAsk({ n: 1, a: 'drop' })).toBeNull(); expect(cleanAsk({ n: 1, a: 'sink' })).toBeNull(); expect(cleanAsk({ n: 2, a: 'toss' })).toEqual({ n: 2, a: 'toss' });
});
