/** A flight through the real controls, for the browser tests: one finger on the stick, taps on the lever and the flaps. Off the water, round a circuit and down again on the nearest open water. */
import type { Page } from 'playwright-core';

export interface Seen { x: number; y: number; z: number; agl: number; kn: number; vy: number; heel: number; h: number; wet: number; air: boolean; end: string; coach: string; sog: number }
const LOOK = `(() => { const p = app.session.player, E = p.engine; return { x: p.x, y: p.y, z: p.z, agl: E.agl, kn: E.airspeed * 1.944, vy: p.vy, heel: p.heel, h: p.heading, wet: E.wet, air: E.airborne, end: E.mishap, coach: app.session.coach, sog: p.sog * 1.944 }; })()`;
/** Water to land on into the wind: a straight mile without a hill before it. */
const WHERE = `(async () => { const W = await import('/src/sim/world.ts'), P = await import('/src/sim/ports.ts'), s = app.session, p = s.player, from = s.env.meanFrom; let best = null, cost = 1e9;
  for (let r = 1500; r < 4500; r += 250) for (let a = 0; a < 6.28; a += 0.2) { const x = p.x + r * Math.sin(a), z = p.z - r * Math.cos(a); for (const o of [0, 0.4, -0.4, 0.8, -0.8]) { const h = from + o, f = [Math.sin(h), -Math.cos(h)]; let ok = r + Math.abs(o) * 900 < cost; for (let d = -2000; d < 1100 && ok; d += 40) for (const q of d < -300 ? [0] : [-40, 0, 40]) { const X = x + f[0] * d - f[1] * q, Z = z + f[1] * d + f[0] * q; if (Math.abs(X) > W.HALF_X - 900 || Math.abs(Z) > W.HALF_Z - 900 || W.terrainHeight(X, Z) > (d < -300 ? 8 : -2) || d >= -300 && P.solidsNear(X, Z, 25).length) { ok = false; break; } } if (ok) { cost = r + Math.abs(o) * 900; best = { x, z, h }; } } }
  return best; })()`;
/** The game's own clock stands still while a pilot looks and moves a thumb: on a busy computer she flew on unseen for as long as that took, and came down beside the field. What the thumb did counts from the next picture on. */
const CLOCK = (stands: boolean) => `app.session.paused = ${stands}`, FRAME = 'new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(() => go(0))))';
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v)), wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Expects the seaplane afloat with simple steering. Returns what happened on the way; `see` is called at the turning points, for pictures. */
export async function circuit(p: Page, see: (what: string) => Promise<void> = async () => {}, say = false) {
  const ev = <T>(c: string) => p.evaluate(c) as Promise<T>, box = async (q: string) => (await p.locator(q).boundingBox())!, touch = await p.context().newCDPSession(p);
  const pad = await box('.hud .tiller'), rail = await box('.slider[aria-label=Throttle] .rail'), mid = [pad.x + pad.width / 2, pad.y + pad.height / 2]; let held = false, was = '';
  const send = (type: string, l: number[][]) => touch.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: l.map(([x, y]) => ({ id: 7, x, y })) });
  /** The stick, -1..1 each way: down the glass is back, which is up in the sky. */
  const stick = async (bank: number, pull: number) => { const at = [mid[0] + clamp(bank, -1, 1) * pad.width * 0.36, mid[1] + clamp(pull, -1, 1) * pad.height * 0.36]; if (!held) { await send('touchStart', [mid]); held = true; } await send('touchMove', [at]); }, /** Lets go and waits until it has sprung back: a thumb that returns sooner takes it up where it was. */ free = async () => { if (held) { await send('touchEnd', []); await p.waitForFunction('Math.abs(app.session.stick) + Math.abs(app.session.steer) < 0.02'); } held = false; };
  const lever = async (v: number) => { await free(); await p.touchscreen.tap(rail.x + rail.width / 2, rail.y + 8 + (rail.height - 16) * (1 - v) * 0.7); };
  const flaps = async (v: number) => { await free(); for (let i = 0; i < 3 && (await ev<number>('app.session.player.c.flaps')) !== v; i++) await p.locator('.btns .tool', { hasText: 'Flaps' }).tap(); }, skip = async (s: number) => { await ev(FRAME); await ev(`for (let i = 0; i < ${Math.round(s * 120)}; i++) app.session.fixed()`); };
  const out = { off: 0, high: 0, fast: 0, bank: 0, turned: 0, down: 0, flown: 0, end: '', left: 0, far: 0, steps: [] as string[] }, to = await ev<{ x: number; z: number; h: number } | null>(WHERE); if (!to) return { ...out, end: 'no water' };
  const f = [Math.sin(to.h), -Math.cos(to.h)]; let phase = 'run', last = 0, t = 0, side = 1;
  await ev(CLOCK(true)); await flaps(0.5); await lever(1);
  for (; t < 600; t += 0.5) {
    const q = await ev<Seen>(LOOK), a = (q.x - to.x) * f[0] + (q.z - to.z) * f[1], c = -(q.x - to.x) * f[1] + (q.z - to.z) * f[0]; if (t) out.turned += Math.abs(wrap(q.h - last)); last = q.h;
    if (q.end) { out.end = q.end; break; } if (phase !== was) { was = phase; out.steps.push(phase); if (say) console.log(phase, t, JSON.stringify(q), a.toFixed(0), c.toFixed(0)); await see(phase); }
    if (q.air) { out.high = Math.max(out.high, q.agl); out.fast = Math.max(out.fast, q.kn); out.bank = Math.max(out.bank, Math.abs(q.heel)); out.flown += 0.5; }
    // Height by the stick, course by the bank. Every step is one look and one move of the thumb.
    const climb = (y: number) => clamp((y - q.y) * 0.05 - q.vy * 0.06, -0.5, 0.5), head = (h: number) => clamp(wrap(h - q.h) * 1.1, -0.8, 0.8), go = (x: number, z: number) => head(Math.atan2(x - q.x, q.z - z));
    if (phase === 'run') { if (q.kn > 56) await stick(0, 0.4); if (q.agl > 4 && !out.off) out.off = t; if (q.agl > 50) { phase = 'climb'; await flaps(0); } }
    else if (phase === 'climb') { await stick(0, 0.45); if (q.y > 130) { phase = 'out'; side = c < 0 ? -1 : 1; await lever(0.7); } }
    // Round to a point behind the landing place, off to the side she is on, then in.
    else if (phase === 'out') { const x = to.x - f[0] * 1900 - f[1] * 700 * side, z = to.z - f[1] * 1900 + f[0] * 700 * side; await stick(go(x, z), climb(150)); if (Math.hypot(q.x - x, q.z - z) < 260) { phase = 'base'; await lever(0.45); } }
    else if (phase === 'base') { await stick(clamp(head(to.h - clamp(c / 500, -1.2, 1.2)), -0.7, 0.7), climb(110)); if (Math.abs(c) < 120 && Math.abs(wrap(to.h - q.h)) < 0.4) { phase = 'final'; await flaps(1); await lever(0.35); } else if (a > -500) phase = 'out'; }
    else if (phase === 'final') { const y = Math.max(4, -a * 0.085); await stick(head(to.h - clamp(c / 400, -0.4, 0.4)), clamp((y - q.y) * 0.03 + (-3 - q.vy) * 0.08, -0.5, 0.3)); if (q.agl < 5) { phase = 'flare'; await lever(0.05); } }
    else if (phase === 'flare') { await stick(head(to.h) * (q.wet > 0.02 ? 0 : 0.5), clamp(-0.02 + (-0.7 - q.vy) * 0.25, -0.1, 0.4)); if (q.wet > 0.05 && !out.down) out.down = t; if (out.down && q.kn < 25) { phase = 'taxi'; await lever(0); await free(); out.far = Math.hypot(a, c); } }
    else if (q.sog < 8) { out.left = q.sog; break; }
    await skip(phase === 'flare' || q.agl < 12 && phase === 'final' ? 0.2 : 0.5); if (phase === 'flare') t -= 0.3;
  }
  await free(); await see('end'); await ev(CLOCK(false)); return out;
}

export interface Glide { off: number; run: number; high: number; folded: boolean; wheel: boolean; glided: number; turned: number; brakes: number; down: number; aside: number; end: string; ready: boolean; left: number; steps: string[] }
const FIELD = `(async () => { const S = await import('/src/game/soaring.ts'), p = app.session.player, [s] = S.nearest(p.x, p.z); const W = await import('/src/sim/world.ts'), h = p.heading, high = (w) => { let m = 0; for (let a = -1400; a < 1100; a += 60) for (let c = 150; c < 1200; c += 60) m = Math.max(m, W.terrainHeight(s.x + Math.sin(h) * a + Math.cos(h) * c * w, s.z - Math.cos(h) * a + Math.sin(h) * c * w)); return m; }; return { x: s.x, z: s.z, y: s.y, /* round on the side with the lower hills */ side: high(-1) < high(1) ? 1 : -1, h }; })()`;
/** The same with the motor glider, from the grass of an airfield: up with the engine, engine and wheel in, half round without it, and down again with the airbrakes. */
export async function glide(p: Page, see: (what: string) => Promise<void> = async () => {}, say = false): Promise<Glide> {
  const ev = <T>(c: string) => p.evaluate(c) as Promise<T>, touch = await p.context().newCDPSession(p), pad = (await p.locator('.hud .tiller').boundingBox())!, mid = [pad.x + pad.width / 2, pad.y + pad.height / 2]; let held = false, was = '';
  const send = (type: string, l: number[][]) => touch.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: l.map(([x, y]) => ({ id: 7, x, y })) });
  const stick = async (bank: number, pull = 0) => { if (!held) { await send('touchStart', [mid]); held = true; } await send('touchMove', [[mid[0] + clamp(bank, -1, 1) * pad.width * 0.36, mid[1] + clamp(pull, -1, 1) * pad.height * 0.36]]); }, free = async () => { if (held) { await send('touchEnd', []); await p.waitForFunction('Math.abs(app.session.stick) + Math.abs(app.session.steer) < 0.02'); } held = false; };
  /** The lever is the throttle while the engine runs and the airbrakes otherwise; `v` counts from the top. */
  let set = -1; const lever = async (v: number) => { if (Math.abs(v - set) < 0.12) return; set = v; await free(); const r = (await p.locator('.slider.lever .rail, .slider[aria-label=Throttle] .rail, .slider[aria-label=Airbrakes] .rail').first().boundingBox())!; await p.touchscreen.tap(r.x + r.width / 2, r.y + 6 + (r.height - 12) * v); };
  const press = async (name: RegExp) => { await free(); await p.locator('.btns .tool', { hasText: name }).tap(); }, skip = async (s: number) => { await ev(FRAME); await ev(`for (let i = 0; i < ${Math.round(s * 120)}; i++) app.session.fixed()`); };
  const out: Glide = { off: 0, run: 0, high: 0, folded: false, wheel: false, glided: 0, turned: 0, brakes: 0, down: 0, aside: 0, end: '', ready: false, left: 0, steps: [] }, to = await ev<{ x: number; z: number; y: number; side: number; h: number }>(FIELD), f = [Math.sin(to.h), -Math.cos(to.h)];
  let phase = 'run', t = 0, last = to.h, side = to.side, a0 = 0; await ev(CLOCK(true)); await lever(0);
  for (; t < 700; t += 0.5) {
    const q = await ev<Seen & { out: number; gear: number; brakes: number; ready: boolean; runs: boolean; /** The way she goes over the ground, and the wind against the landing, m/s. */ over: number; blow: number }>(`Object.assign(${LOOK}, (({ out, gear, brakes, ready, runs }) => ({ out, gear, brakes, ready, runs }))(app.session.player.engine), { over: Math.atan2(app.session.player.vx, -app.session.player.vz), blow: Math.max(0, Math.min(18, -(app.session.player.wind.x * ${f[0]} + app.session.player.wind.z * ${f[1]}))) })`), a = (q.x - to.x) * f[0] + (q.z - to.z) * f[1], c = -(q.x - to.x) * f[1] + (q.z - to.z) * f[0], over = q.y - 0.8 - to.y; if (!t) a0 = a; out.turned += Math.abs(wrap(q.h - last)); last = q.h;
    if (q.end) { out.end = q.end; break; } if (phase !== was) { was = phase; out.steps.push(phase); if (say) console.log(phase, t, JSON.stringify(q), a.toFixed(0), c.toFixed(0)); await see(phase); } out.high = Math.max(out.high, over); if (q.air && q.out < 0.01) out.glided += 0.5; out.brakes = Math.max(out.brakes, q.brakes);
    if (say && (phase === 'base' || phase === 'final')) console.log(t, 'a', a.toFixed(0), 'c', c.toFixed(0), 'over', over.toFixed(0), 'agl', q.agl.toFixed(0), 'kn', q.kn.toFixed(0), 'trk', (wrap(q.over - to.h) * 57.3).toFixed(0), 'hdg', (wrap(q.h - to.h) * 57.3).toFixed(0), 'br', q.brakes.toFixed(2)); const head = (h: number, k = 1.2) => clamp(wrap(h - q.h) * k, -0.8, 0.8), go = (x: number, z: number) => head(Math.atan2(x - q.x, q.z - z));
    if (phase === 'run') { await stick(q.wet > 0.02 ? clamp(-c * 0.03 + wrap(to.h - q.h) * 1.2, -1, 1) : head(to.h)); if (q.agl > 3 && !out.off) { out.off = t; out.run = a - a0; } if (q.agl > 90) { phase = 'climb'; } }
    else if (phase === 'climb') { await stick(go(to.x + f[1] * 900 * side + f[0] * 900, to.z - f[0] * 900 * side + f[1] * 900)); if (over > 270) { phase = 'fold'; await press(/^Stop engine$/); await press(/^Engine in$/); await press(/^Wheel in$|^Wheel out$/); set = -1; } }
    // Past the field with the wind, without the engine, and round to face it: sooner and higher the harder it blows, or she sinks down before the grass.
    else if (phase === 'fold' || phase === 'along') { await stick(go(to.x - f[0] * 1250 + f[1] * 520 * side, to.z - f[1] * 1250 - f[0] * 520 * side)); if (phase === 'fold' && q.out < 0.01 && q.gear < 0.01) { out.folded = out.wheel = true; phase = 'along'; } if (a < -1000 + q.blow * 25) { phase = 'base'; await press(/^Wheel in$|^Wheel out$/); } }
    else if (phase === 'base' || phase === 'final') { const slope = over / Math.max(1, -150 - a + (phase === 'base' ? Math.abs(c) * 1.3 : 0)); if (phase === 'base' && Math.abs(c) < 70 && Math.abs(wrap(to.h - q.h)) < 0.35) phase = 'final'; await lever(clamp((slope - 0.055 - q.blow * 0.002) * 18 + 0.15, 0, 1)); await stick(q.agl > 2.5 ? clamp(wrap(to.h - clamp(c * (phase === 'base' ? 0.006 : 0.012), -1.4, 1.4) - q.over) * 1.5 * clamp(q.sog / 49, 0.35, 1), -0.8, 0.8) : clamp(wrap(to.h - q.over), -0.25, 0.25)); if (q.wet > 0.02) { phase = 'roll'; out.down = t; out.aside = Math.abs(c); await lever(1); } }
    else { await stick(clamp(wrap(to.h - q.h) * 1.5 - c * 0.02, -1, 1)); if (q.sog < 1) { out.left = q.sog; out.ready = q.ready; break; } }
    const fine = phase === 'roll' || q.agl < 15 && phase === 'final' || phase === 'run'; await skip(fine ? 0.25 : 0.5); if (fine) t -= 0.25;
  }
  await free(); await see('end'); await ev(CLOCK(false)); return out;
}
