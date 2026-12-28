import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assign, cleanMember, earlier, type StartInfo } from '../src/net/room.ts';
import { cleanPack } from '../src/net/openwater.ts';
import { knows, settle } from '../src/net/crewlink.ts';
import { Soaring, fieldName, lineUp, nearest, reach } from '../src/game/soaring.ts';
import { apply, encode, levers, wings } from '../src/game/stations.ts';
import { FLAT, onStrip, spot } from '../src/sim/airstrips.ts';
import { BoatSim } from '../src/sim/boat.ts';
import { BOATS, FLIES, FLOATS, RACING, WHEELS, noUpgrades, type Upgrades } from '../src/sim/boats.ts';
import { CELL, SKY, column, coverOf, cumulus, stage } from '../src/sim/cumuli.ts';
import { ENGINE, type Glider } from '../src/sim/glider.ts';
import { DEG, KN, clamp, wrap } from '../src/sim/math.ts';
import { kindOf } from '../src/sim/motors.ts';
import { standing } from '../src/sim/standing.ts';
import { Env, type WeatherId } from '../src/sim/weather.ts';
import { AIRFIELDS, DepthMap, HALF_X, HALF_Z, REGION_IDS, setRegion, terrainHeight, type RegionId } from '../src/sim/world.ts';

const DT = 1 / 120, figures = kindOf(BOATS.glider), TWO = [{ x: 1.62, y: 0.7, z: 0 }, { x: 0.52, y: 0.75, z: 0 }]; let map: DepthMap;
/** The weather of the game, or air that does not move at all. */
function sky(weather: WeatherId | 'still', o: { from?: number; hour?: number; region?: RegionId; at?: number } = {}) {
  const e = new Env({ seed: 7, region: o.region, weather: weather === 'still' ? 'light' : weather, windFrom: o.from ?? 0, hour: o.hour ?? 13, dayRate: 0 }, map); if (weather === 'still') { e.weatherAt = () => ({ wind: 0.001, gust: 0, cloud: 0, rain: 0, vis: 1e4, storm: 0, swell: 0 }) as never; e.now = e.weatherAt(0); } e.setTime(o.at ?? 0); return e;
}
function run(b: BoatSim, e: Env, s: number, each?: (t: number) => boolean | void) { for (let i = 0; i < s / DT; i++) { e.setTime(e.t + DT); if (each?.(i * DT) === false) return; b.step(DT, e); } }
const make = (x: number, z: number, h: number, up: Upgrades = noUpgrades()) => { const b = new BoatSim('g', 'glider', up); b.place(x, z, h, 0); return { b, E: b.engine as Glider }; };
/** In the air with the engine folded in, m and m/s. */
function aloft(y: number, v = 27, o: { x?: number; z?: number; h?: number; up?: Upgrades; engine?: number; wheel?: boolean; two?: boolean } = {}) {
  const b = new BoatSim('g', 'glider', o.up); b.c.engine = o.engine ?? ENGINE.in; if (o.two !== false) b.hands = TWO; b.place(o.x ?? 0, o.z ?? 0, o.h ?? 0, v); const E = b.engine as Glider; b.y = y; E.wet = 0; E.aloft = 1; b.c.skegs = !!o.wheel; E.gear = +!!o.wheel; return { b, E };
}
/** Speed and sink once she has settled, m/s. */
function steady(stick: number, o: Parameters<typeof aloft>[2] & { brakes?: number; motor?: number } = {}) { const { b, E } = aloft(1200, 27, o), e = sky('still'); b.c.stick = stick; b.c.flaps = o.brakes ?? 0; b.c.motor = o.motor ?? 0; let v = 0, s = 0, n = 0; run(b, e, 50, (t) => { if (t > 38) { v += E.airspeed; s -= b.vy; n++; } }); return { kn: (v / n) * KN, sink: s / n, ratio: v / s }; }
const sound = (b: BoatSim) => { const R = b.R, dot = (i: number, j: number) => R[i] * R[j] + R[i + 3] * R[j + 3] + R[i + 6] * R[j + 6]; for (const i of [0, 1, 2]) { expect(dot(i, i)).toBeCloseTo(1, 6); expect(dot(i, (i + 1) % 3)).toBeCloseTo(0, 6); } expect(b.pack().every(Number.isFinite)).toBe(true); };
const region = (r: RegionId) => { setRegion(r); map = new DepthMap(0); };

beforeEach(() => { region('denmark'); standing.look = null; }); afterEach(() => { standing.look = null; });

describe('the motor glider in numbers', () => {
  it('glides one to forty-five near 55 knots and sinks least when slow', () => {
    const best = steady(0), slow = steady(0.7), fast = steady(-0.7); expect(best.ratio).toBeGreaterThan(42.5); expect(best.ratio).toBeLessThan(47); expect(Math.abs(best.kn - figures.air!.cruise)).toBeLessThan(3);
    expect(slow.sink).toBeLessThan(0.67); expect(slow.sink).toBeGreaterThan(0.54); expect(slow.kn).toBeLessThan(49); expect(fast.kn).toBeGreaterThan(80); expect(fast.ratio).toBeLessThan(best.ratio * 0.8); expect(best.ratio).toBeCloseTo(figures.air!.glide!, -1);
  });
  it('pays for the engine that stands out, the wheel and the airbrakes', () => { const clean = steady(0), at = [steady(0, { engine: ENGINE.stopped }), steady(0, { wheel: true }), steady(0, { brakes: 0.5 }), steady(0, { brakes: 1 })].map((q) => q.ratio); expect(at[0]).toBeLessThan(clean.ratio * 0.62); expect(at[1]).toBeGreaterThan(clean.ratio * 0.82); expect(at[1]).toBeLessThan(clean.ratio); expect(at[2]).toBeLessThan(18); expect(at[3]).toBeLessThan(9); });
  it('climbs three metres a second with two on board', () => { const up = steady(0, { engine: ENGINE.runs, motor: 1 }); expect(-up.sink).toBeGreaterThan(2.6); expect(-up.sink).toBeLessThan(3.4); });
  it('stalls near 38 knots, and the horn sounds first', () => {
    const { b, E } = aloft(1200, 27), e = sky('still'); b.c.assist = false; let sum = 0, horn = 0, least = 99; run(b, e, 60, (t) => { const q = (1200 - b.y) * 0.04 - b.vy * 0.25; sum = clamp(sum + q * 0.004, -1, 1); b.c.stick = clamp(q + sum, -1, 1); b.c.steer = clamp(-b.heel * 2, -1, 1); if (E.horn && !horn) horn = E.airspeed * KN; if (E.load > 0.97) least = Math.min(least, E.airspeed * KN); return !(b.vy < -2.5 && t > 5); });
    expect(least).toBeGreaterThan(36.5); expect(least).toBeLessThan(40); expect(horn).toBeGreaterThan(least); expect(horn).toBeLessThan(least + 4);
  });
  it('is better with everything fitted', () => { const up = { sails: 3, rig: 3, hull: 3, bottom: 3, foils: 3, gear: 3 }; expect(steady(0, { up }).ratio).toBeGreaterThan(steady(0).ratio * 1.03); expect(-steady(0, { up, engine: ENGINE.runs, motor: 1 }).sink).toBeGreaterThan(3.3); });
  it('circles without slipping and levels out when the stick is let go', () => {
    const { b, E } = aloft(1200), e = sky('still'); run(b, e, 5); b.c.steer = 1; run(b, e, 12); let slip = 0, bank = 0; const y = b.y; run(b, e, 20, () => { slip = Math.max(slip, Math.abs(E.slip)); bank = Math.max(bank, b.heel); }); expect(bank).toBeGreaterThan(40 * DEG); expect(bank).toBeLessThan(55 * DEG); expect(slip).toBeLessThan(5 * DEG); expect((y - b.y) / 20).toBeLessThan(1.3); b.c.steer = 0; run(b, e, 7); expect(Math.abs(b.heel)).toBeLessThan(4 * DEG);
  });
  it('comes out of a stall with the stick forward', () => { const { b, E } = aloft(1000, 24, { two: false }), e = sky('still'); b.c.assist = false; b.c.stick = 1; let worst = 0; run(b, e, 6, () => { worst = Math.max(worst, E.stall); }); expect(worst).toBeGreaterThan(0.4); b.c.stick = -0.4; run(b, e, 5); b.c.stick = 0; b.c.assist = true; run(b, e, 10); expect(E.stall).toBeLessThan(0.05); expect(Math.abs(b.heel)).toBeLessThan(0.3); expect(b.y).toBeGreaterThan(600); sound(b); });
  it('does not stand being flown far too fast', () => { const { b, E } = aloft(1300, 60), e = sky('still'); b.c.assist = false; b.c.stick = -0.6; run(b, e, 25, () => !E.mishap); expect(E.mishap).toBe('fast'); });
  it('keeps her numbers whatever the stick does', () => { for (const [st, pull] of [[1, 1], [0, 1], [1, 0], [-1, -0.2]]) { const { b } = aloft(1300, 30), e = sky('fresh'); b.c.assist = false; b.c.steer = st; b.c.stick = pull; run(b, e, 25); sound(b); } });
});

describe('the engine and the wheel', () => {
  it('comes out, starts, stops and folds away one after the other', () => {
    const { b, E } = aloft(1000), e = sky('still'); expect(E.out).toBe(0); b.c.engine = ENGINE.runs; run(b, e, 3); expect(E.out).toBeGreaterThan(0.4); expect(E.out).toBeLessThan(0.8); expect(E.runs).toBe(false); run(b, e, 5); expect(E.runs).toBe(true); b.c.motor = 1; run(b, e, 6); expect(E.pull).toBeGreaterThan(500);
    b.c.engine = ENGINE.in; b.c.motor = 0; let folding = 0; run(b, e, 14, () => { if (E.out < 1) folding = Math.max(folding, E.rpm); }); expect(E.out).toBe(0); expect(folding).toBeLessThan(60); expect(E.pull).toBeCloseTo(0, 0);
    b.c.skegs = true; run(b, e, 5); expect(E.gear).toBe(1);
  });
  it('shows on the variometer what the air does and not what the stick does', () => { const { b, E } = aloft(1000, 45), e = sky('still'); run(b, e, 1); b.c.stick = 1; let climb = -9, vario = -9; run(b, e, 6, (t) => { if (t > 1.5) { climb = Math.max(climb, b.vy); vario = Math.max(vario, E.vario); } }); expect(climb).toBeGreaterThan(3); expect(vario).toBeLessThan(climb * 0.4); });
});

describe('from grass to grass', () => {
  /** Simple steering and thumbs: only bank, speed and the lever, never the surfaces. */
  function fly(r: RegionId, weather: WeatherId, rel: number) {
    region(r); const s = AIRFIELDS[0], e = sky(weather, { region: r, from: s.h + rel * DEG }), p = spot(s, -215, 0), { b, E } = make(p.x, p.z, s.h); let off = 0, aside = 0;
    run(b, e, 40, (t) => { b.c.motor = Math.min(1, t / 2); const [d, w0] = onStrip(s, b.x, b.z), w = w0 * s.side; if (E.wet > 0.02) { b.c.steer = clamp(-w * 0.03 + wrap(s.h - b.heading) * 1.2, -1, 1); aside = Math.max(aside, Math.abs(w)); } else { b.c.steer = clamp(wrap(s.h - b.heading), -0.5, 0.5); if (!off && E.agl > 3) off = d + 215; } });
    const up = { off, aside, agl: E.agl, end: E.mishap }, q = spot(s, -1500, 60), l = aloft(s.y + 110, 28, { x: q.x, z: q.z, h: s.h, wheel: true, two: false }), g = l.b, L = l.E, e2 = sky(weather, { region: r, from: s.h + rel * DEG }); let dn: number | null = null;
    run(g, e2, 150, () => {
      const [d, w0] = onStrip(s, g.x, g.z), w = w0 * s.side, high = g.y - 0.78 - s.y, track = Math.atan2(g.vx, -g.vz);
      if (L.wet <= 0.02 && dn === null) { g.c.flaps = clamp((high / Math.max(1, -230 - d) - 0.055) * 18 + 0.15, 0, 1); g.c.steer = L.agl > 2.5 ? clamp(wrap(s.h - clamp(w * 0.008, -0.4, 0.4) - track) * 1.6, -0.7, 0.7) : clamp(wrap(s.h - track), -0.2, 0.2); }
      else { dn ??= d; g.c.flaps = 1; g.c.steer = clamp(wrap(s.h - g.heading) * 1.5 - w * 0.01, -1, 1); } return !L.mishap && !(dn !== null && g.sog < 0.3); });
    return { up, dn, ready: L.ready, end: L.mishap, sog: g.sog, at: onStrip(s, g.x, g.z) };
  }
  it('takes off and lands, also across the wind', () => {
    for (const [r, w, rel] of [['denmark', 'light', 90], ['denmark', 'fresh', 90], ['schlei', 'fair', 60], ['schlei', 'fresh', 45], ['norway', 'fair', 90]] as const) { const q = fly(r, w, rel), name = `${r} ${w} ${rel} ${JSON.stringify(q)}`; expect(q.up.end, name).toBe(''); expect(q.up.off, name).toBeGreaterThan(80); expect(q.up.off, name).toBeLessThan(330); expect(q.up.aside, name).toBeLessThan(9); expect(q.up.agl, name).toBeGreaterThan(15); expect(q.end, name).toBe(''); expect(q.ready, name).toBe(true); expect(q.sog, name).toBeLessThan(0.5); }
  }, 60_000);
  it('stands on every airfield, on level grass, clear of the water and ready to go', () => {
    for (const r of REGION_IDS) { region(r); expect(AIRFIELDS.length).toBeGreaterThan(0); const e = sky('fair', { region: r, from: 1 });
      for (const s of AIRFIELDS) {
        for (let d = -s.length / 2; d <= s.length / 2; d += 25) for (const w of [-18, 0, 18]) { const p = spot(s, d, w); expect(Math.abs(terrainHeight(p.x, p.z) - s.y - s.slope * d), `${s.name} ${d}/${w}`).toBeLessThan(0.05); } expect(FLAT.long * 2).toBeGreaterThan(s.length);
        const seats = [0, 1, 2, 3, 4, 5].map((i) => lineUp(e, s, i)); seats.forEach((p, i) => seats.forEach((q, k) => { if (k > i) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(22); })); expect(Math.cos(e.wind(s.x, s.z, { x: 0, z: 0, speed: 0, from: 0 }).from - seats[0].h)).toBeGreaterThan(-0.01);
        const { b, E } = make(seats[0].x, seats[0].z, seats[0].h); run(b, e, 4); expect(E.ready, s.name).toBe(true); expect(E.mishap).toBe(''); expect(b.sog, s.name).toBeLessThan(0.6); expect(E.airborne).toBe(false); expect(nearest(b.x, b.z)[0]).toBe(s); } }
  }, 60_000);
  it('has room for an approach before the edge of the chart turns her round', () => {
    for (const r of REGION_IDS) { region(r); for (const s of AIRFIELDS) for (const way of [1, -1]) { const p = spot(s, -way * (s.length / 2 + 500), 0), { b, E } = aloft(s.y + 80, 27, { ...p, h: s.h + (way > 0 ? 0 : Math.PI) }); expect(Math.max(Math.abs(p.x) - HALF_X, Math.abs(p.z) - HALF_Z), `${s.name} ${way}`).toBeLessThan(-E.margin); run(b, sky('still', { region: r }), 1); expect(E.astray).toBe(false); } }
    region('denmark'); const { b, E } = aloft(400, 27, { z: -HALF_Z + 700 }); let far = 0, turned = false; run(b, sky('still'), 60, () => { far = Math.max(far, -b.z); turned ||= E.astray; }); expect(turned).toBe(true); expect(far).toBeLessThan(HALF_Z); expect(b.z).toBeGreaterThan(-HALF_Z + 200);
  });
  it('says that the fields on the real Schlei are made up', () => { region('schlei'); expect(fieldName(AIRFIELDS[0], 'schlei')).toMatch(/made up/); region('denmark'); expect(fieldName(AIRFIELDS[0], 'denmark')).not.toMatch(/made up/); });

  const game = (b: BoatSim, e: Env, said: string[]) => ({ player: b, boats: [b], env: e, ships: [], craft: [], helm: { hold: null, steer: 0, stick: 0 }, toast: (s: string) => { said.push(s); }, cut: () => {}, mine: () => true, found: () => false });
  it('ends mildly in a field or on the water and is fetched back', () => {
    for (const wet of [false, true]) {
      const s = AIRFIELDS[0], e = sky('still'); let at = { x: 0, z: 0 }; if (wet) expect(terrainHeight(0, 0)).toBeLessThan(-3); else at = (() => { for (let r = 1200; r < 4000; r += 100) for (let a = 0; a < 6.28; a += 0.1) { const x = s.x + r * Math.sin(a), z = s.z + r * Math.cos(a), h = [0, 100, 200, 300, 400].map((d) => terrainHeight(x, z - d)); if (Math.min(...h) > 2 && Math.max(...h) - Math.min(...h) < 4) return { x, z }; } throw new Error('no meadow'); })();
      const { b, E } = aloft(Math.max(0, terrainHeight(at.x, at.z)) + 6, 24, { ...at, wheel: !wet, two: false }), said: string[] = [], f = new Soaring(game(b, e, said) as never); b.c.flaps = 0.6;
      run(b, e, 50, (t) => { if (E.wet > 0.02) b.c.flaps = 1; if (Math.round(t / DT) % 2) f.fixed(2 * DT); if (Math.round(t / DT) % 12 === 0) f.look(); }); expect(E.mishap, said.join()).toBe(''); expect(E.afloat).toBe(wet); expect(said.join(), JSON.stringify({ wet, sog: b.sog })).toMatch(wet ? /floats/ : /Landed out/); expect(f.stranded).toBeTruthy();
      f.rescue(); run(b, e, 2); expect(E.ready).toBe(true); expect(E.afloat).toBe(false); expect(b.c.engine).toBe(ENGINE.runs);
    }
  });
  it('advises for the moment she is in', () => {
    const s = AIRFIELDS[0], e = sky('still'), said: string[] = [], { b } = make(s.x, s.z, s.h), f = new Soaring(game(b, e, said) as never); run(b, e, 1); expect(f.advise(false)).toMatch(/Full throttle/); b.c.engine = ENGINE.stopped; expect(f.advise(false)).toMatch(/start the engine/i);
    const say = (y: number, o: Parameters<typeof aloft>[2], c: object = {}) => { const q = aloft(y, 28, { x: s.x, z: s.z, ...o }); Object.assign(q.b.c, c); q.E.airspeed = 28; q.E.agl = y - s.y; return new Soaring(game(q.b, e, said) as never).advise(false); };
    expect(say(600, { engine: ENGINE.stopped })).toMatch(/Fold the engine in/); expect(say(100, {})).toMatch(/Wheel out/); expect(say(700, { wheel: true })).toMatch(/Wheel in/); expect(say(700, {}, { flaps: 0.5 })).toMatch(/Airbrakes in/); expect(say(700, {})).toBe('');
  });
  it('shows on the chart as far as she gets', () => {
    const s = AIRFIELDS[0], e = sky('still'), far = (y: number) => { const { b } = aloft(y, 28, { x: s.x, z: s.z }); e.wind(b.x, b.z, b.wind); const l = reach({ player: b, env: e }); return l.map(([x, z]) => Math.hypot(x - b.x, z - b.z)); }, low = far(60); e.setTime(e.t + 5); const high = far(110);
    expect(low.length).toBe(40); expect(Math.max(...low)).toBeGreaterThan(1500); expect(Math.max(...low)).toBeLessThan(60 * 45); for (let i = 0; i < 40; i++) expect(high[i]).toBeGreaterThanOrEqual(low[i]);
  });
});

describe('air that carries', () => {
  /** The middle of every cloud over the region that is in its best years. */
  function clouds(e: Env, warm: (x: number, z: number) => boolean) { const dx = e.driftX * SKY, dz = e.driftZ * SKY, l: { x: number; z: number; r: number }[] = [], n = Math.ceil(HALF_X / CELL) + 3; for (let i = -n; i < n; i++) for (let j = -n; j < n; j++) { const c = cumulus(i + Math.round(-dx / CELL), j + Math.round(-dz / CELL), dx, dz, coverOf(e.now.cloud)); if (!c || Math.abs(c.x) > HALF_X - 600 || Math.abs(c.z) > HALF_Z - 600) continue; if (stage(i + Math.round(-dx / CELL), j + Math.round(-dz / CELL), e.t).lift > 0.9 && warm(c.x, c.z)) l.push({ x: c.x, z: c.z, r: column(c) }); } return l; }
  const inland = (x: number, z: number) => [0, 1, 2, 3, 4, 5].every((k) => terrainHeight(x + 450 * Math.cos(k), z + 450 * Math.sin(k)) > 0.5) && terrainHeight(x, z) > 0.5, offshore = (x: number, z: number) => { for (let r = 0; r < 2200; r += 200) for (let a = 0; a < 6.28; a += 0.5) if (terrainHeight(x + r * Math.sin(a), z + r * Math.cos(a)) > -1) return false; return true; };
  it('rises under the clouds that are seen, by day, over land, in fair weather', () => {
    let n = 0, wet = 0; for (const r of ['denmark', 'schlei'] as const) { region(r); for (const at of [100, 700, 1500]) { const e = sky('fair', { region: r, at }), night = sky('fair', { region: r, at, hour: 1 }), rain = sky('squall', { region: r, at }); rain.now = { ...rain.now, rain: 0.8, cloud: e.now.cloud };
      for (const c of clouds(e, inland)) { n++; const up = e.thermal(c.x, 500, c.z).up; expect(up, `${r} ${at} ${c.x.toFixed(0)}/${c.z.toFixed(0)}`).toBeGreaterThan(1.8); expect(up).toBeLessThan(6); expect(night.thermal(c.x, 500, c.z).up).toBeLessThan(0.05); expect(rain.thermal(c.x, 500, c.z).up).toBeLessThan(0.05); expect(e.thermal(c.x, 500, c.z).up).toBe(up); }
      for (const c of clouds(e, offshore)) { wet++; expect(e.thermal(c.x, 500, c.z).up).toBeLessThan(1.4); } } }
    expect(n).toBeGreaterThan(5); expect(wet).toBeGreaterThan(0);
  });
  it('is the same for everybody with the same seed and clock, whatever they looked at before', () => {
    const a = sky('fair', { at: 900 }), b = sky('fair'); for (let t = 0; t <= 900; t += 0.5) { b.setTime(t); if (t % 90 === 0) b.thermal(t, 400, -t); } b.setTime(900); for (let k = 0; k < 200; k++) { const x = (k * 337) % 7000 - 3500, z = (k * 911) % 7000 - 3500; expect(b.thermal(x, 450, z).up).toBeCloseTo(a.thermal(x, 450, z).up, 1); }
  });
  it('carries a glider that circles in it, and lets her sink beside it', () => {
    region('schlei'); const e = sky('fair', { region: 'schlei', at: 300 }), l = clouds(e, inland); expect(l.length).toBeGreaterThan(0); const c = l.sort((p, q) => e.thermal(q.x, 500, q.z).up - e.thermal(p.x, 500, p.z).up)[0], vx = -Math.sin(e.meanFrom) * 6.5 * SKY, vz = Math.cos(e.meanFrom) * 6.5 * SKY, { b } = aloft(500, 25, { x: c.x - 90, z: c.z }), t0 = e.t, y = b.y;
    run(b, e, 150, () => { const d = Math.hypot(c.x + vx * (e.t - t0) - b.x, c.z + vz * (e.t - t0) - b.z); b.c.steer = clamp(0.75 + (d - 100) * 0.006, 0.4, 1); }); expect(b.y - y).toBeGreaterThan(90);
  });
  it('rises in front of a slope and falls behind it', () => {
    region('norway'); const e = sky('fresh', { region: 'norway', from: 0, hour: 1 }), o = { x: 0, y: 0, z: 0, roll: 0 } as never as { y: number }, w = { x: 0, z: 0, speed: 0, from: 0 }; let up = 0, down = 0, n = 0; for (let x = -3500; x < 3500; x += 140) for (let z = -3500; z < 3500; z += 140) { const g = terrainHeight(x, z), s = (terrainHeight(x, z + 70) - terrainHeight(x, z - 70)) / 140; if (g < 40 || Math.abs(s) < 0.35) continue; e.air(x, g + 60, z, o as never, w, 1, 0, 1); n++; if (s > 0) up += o.y; else down += o.y; } expect(n).toBeGreaterThan(30); expect(up).toBeGreaterThan(0); expect(down).toBeLessThan(0);
  });
});

describe('with friends', () => {
  it('comes over the network smoothly', () => {
    const { b, E } = aloft(700, 30), e = sky('still'), far = new BoatSim('q', 'glider'); let p = b.pack(), t0 = 0, gap = 0, jump = 0; expect(p.length).toBe(b.packLength); expect(p.length).toBeLessThanOrEqual(40); far.mirror(p, 0, 2, e); let was = [far.x, far.y, far.z]; b.c.engine = ENGINE.runs; b.c.flaps = 0.4; b.c.skegs = true;
    run(b, e, 20, (t) => { b.c.steer = t > 8 ? 1 : 0; if (t - t0 > 1 / 12) { p = cleanPack('glider', b.pack(), [HALF_X, HALF_Z])!; t0 = t; } far.mirror(p, t - t0, DT, e); if (t > 2) { gap = Math.max(gap, Math.hypot(far.x - b.x, far.y - b.y, far.z - b.z)); jump = Math.max(jump, Math.hypot(far.x - was[0], far.y - was[1], far.z - was[2]) - b.sog * DT * 1.2); } was = [far.x, far.y, far.z]; });
    const F = far.engine as Glider; expect(gap).toBeLessThan(3); expect(jump).toBeLessThan(0.12); expect(Math.abs(wrap(far.heel - b.heel))).toBeLessThan(8 * DEG); for (const k of ['out', 'gear', 'brakes'] as const) expect(F[k], k).toBeCloseTo(E[k], 1); expect(F.rpm).toBeGreaterThan(500); sound(far);
  });
  it('lets her fly in open water within reason', () => { const { b } = aloft(1200, 40), p = b.pack(), half: [number, number] = [HALF_X, HALF_Z]; expect(cleanPack('glider', p, half)).not.toBeNull(); const q = p.slice(); q[1] = 5000; expect(cleanPack('glider', q, half)).toBeNull(); expect(cleanPack('glider', p.slice(0, 30), half)).toBeNull(); expect(cleanPack('glider', p.map((v, i) => (i === 3 ? NaN : v)), half)).toBeNull(); });
  it('gives older versions something they know', () => {
    const m = (id: string, boat: string, o: object = {}) => cleanMember({ name: id, boat, share: 1, ...o }, id), l = [m('a', 'glider', { fly: 1, soar: 1 }), m('b', 'laser', { fly: 1 }), m('c', 'laser')]; expect(l.map((q) => q.soar)).toEqual([1, undefined, undefined]); expect(l.map((q) => knows(q, 'glider'))).toEqual([true, false, false]);
    const info: StartInfo = { mode: 'cruise', env: {} as StartInfo['env'], race: null, oneDesign: false, boat: null, at: 0, entries: l }, seen = (to: object) => (earlier({ k: 'start', info }, to) as { info: StartInfo }).info.entries[0].boat; expect(seen({})).toBe('rib'); expect(seen({ fly: 1 })).toBe('seaplane'); expect(l[0].boat).toBe('glider');
    expect(assign({ ...info, mode: 'race' }).entries.some((q) => FLIES(q.boat))).toBe(false); expect(RACING).not.toContain('glider'); expect(settle([l[0], { ...l[1], with: 'a' }], null)[1].with).toBeUndefined(); expect(settle([l[0], { ...m('d', 'laser', { fly: 1, soar: 1 }), with: 'a' }], null)[1].with).toBe('a');
    expect(new BoatSim('x', 'seaplane').packLength).toBeLessThanOrEqual(new BoatSim('y', 'glider').packLength); expect([WHEELS('glider'), FLOATS('glider'), WHEELS('seaplane'), FLOATS('seaplane')]).toEqual([true, false, false, true]);
  });
  it('gives both seats the stick, and the engine button and the wheel travel with it', () => { const { b } = aloft(500), v = wings({ ...b.c, engine: ENGINE.runs, flaps: 0.5, skegs: true, motor: 0.7 }, 0.3, -0.4, 0.2, 13); expect(v.length).toBe(encode(b.c, 0).length); apply(b.c, v, () => true, b.spec); levers(b.c, v); expect(b.c).toMatchObject({ engine: ENGINE.runs, flaps: 0.5, skegs: true, motor: 0.7 }); });
});
