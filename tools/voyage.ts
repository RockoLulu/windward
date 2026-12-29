/** Browser test of travelling: a dinghy sails and a seaplane flies from one region to the next, with the time-lapse and without a loading screen. PORT and SHOTS (a folder) are optional. */
import { chromium, type Page } from 'playwright-core';
import { createServer } from 'vite';

const port = Number(process.env.PORT ?? 5198), vite = await createServer({ server: { port, strictPort: true, host: 'localhost', hmr: false }, logLevel: 'error', ...(process.env.CACHE ? { cacheDir: process.env.CACHE } : {}) }); await vite.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
const errors: string[] = []; let failed = 0;
const ok = (name: string, pass: boolean, info = '') => { console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${info ? `  (${info})` : ''}`); if (!pass) failed++; };
const ev = <T>(p: Page, code: string) => p.evaluate(code) as Promise<T>;
const soon = (p: Page, e: string, timeout = 20000) => p.waitForFunction(e, null, { timeout }).then(() => true, () => false);
/** Frames are counted afresh after a picture, which holds the page up. */
const shot = async (p: Page, n: string) => { if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${n}.png` }); await ev(p, 'window.log && (window.log.gaps = [], window.log.was = 0, 0)'); };
const made = (p: Page) => ev<number>(p, 'app.view.renderer.info.memory.geometries');

/** Casts off in a region and is put down on the way out, `on` metres past its gate (or that far before the middle, when negative). */
const set = async (from: string, to: string, boat: string, width: number, height: number, on: number) => {
  const phone = width < 600, c = await browser.newContext({ locale: 'en-US', viewport: { width, height }, hasTouch: phone, isMobile: phone, deviceScaleFactor: phone ? 2 : 1 }), p = await c.newPage(); p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await p.addInitScript(([r, b]) => { if (!localStorage.getItem('windward.profiles.v2')) localStorage.setItem('windward.profiles.v2', JSON.stringify({ v: 2, active: 'x', list: [{ id: 'x', name: 'Test', boat: b, region: r, settings: { openWater: false } }] })); }, [from, boat]);
  await p.goto(`http://localhost:${port}/`); await p.waitForFunction('window.app'); await ev(p, "app.startCruise({ weather: 'fair', hour: 13, from: '' })"); await soon(p, 'app.session?.offing');
  await ev(p, `(async () => {
    const E = await import('/src/sim/earth.ts'), W = await import('/src/sim/world.ts'), s = app.session, b = s.player, c = E.crossing('${from}', '${to}'), air = ${boat === 'seaplane'}, k = ${on} < 0 ? c.water / 2 + ${on} : ${on}, u = Math.sin(c.course), v = -Math.cos(c.course);
    s.dock?.ties.clear(); b.stow = false; b.furl = 0; const rel = Math.atan2(Math.sin(b.wind.from - c.course), Math.cos(b.wind.from - c.course)), h = !air && Math.abs(rel) < 0.9 ? b.wind.from - Math.sign(rel || 1) * 0.9 : c.course;
    b.place(c.out.x + u * k, c.out.z + v * k, h, air ? 55 : 3); if (air) { b.y = 160; b.c.motor = 0.8; } b.c.assist = b.c.autoTrim = b.c.autoHike = true; app.view.cut();
    const L = window.log = { from: W.REGION.id, n: 0, gaps: [], cover: 0, builds: 0, was: 0 };
    const tick = (now) => { if (L.was) L.gaps.push(now - L.was); L.was = now; const o = app.session?.offing; if (!o) return; L.n = Math.max(L.n, o.n); if (!app.menus.root.hidden || app.hud.root.hidden) L.cover++; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
    window.say = s.sailFor('${to}'); s.hold = h;
  })()`); return p;
};
const region = "import('/src/sim/world.ts').then((m) => m.REGION.id)", rest = async (p: Page, id: string, name: string) => {
  ok(`${name}: she arrives`, (await ev(p, region)) === id && await ev<boolean>(p, 'app.session.bound === null')); ok(`${name}: real time again off the coast`, await soon(p, 'app.session.offing.n === 1 && !app.session.offing.fast'));
  const L = await ev<{ gaps: number[]; cover: number }>(p, 'window.log'), g = L.gaps.slice().sort((a, b) => b - a), over = g.filter((q) => q > 30).length;
  ok(`${name}: nothing ever covered the view`, L.cover === 0); ok(`${name}: no hitch`, g[0] < 250 && g[g.length >> 1] < 25, `${over} of ${g.length} frames over 30 ms, longest ${g.slice(0, 3).map((q) => Math.round(q)).join(' ')} ms`);
  ok(`${name}: the player is at home here now`, await ev<boolean>(p, `app.profile.region === '${id}' && app.profile.shores.includes('${id}') && app.profile.trip.at === '${id}'`));
};

try {
  const p = await set('norway', 'denmark', 'laser', 390, 844, 900); ok('sailing: a coast is set', await ev(p, 'window.say === null && app.session.bound === "denmark" && !!app.session.offing.mark'));
  const b = p.getByRole('button', { name: 'Time-lapse' }); ok('sailing: the time-lapse is offered clear of land', await b.waitFor({ timeout: 30000 }).then(() => true, () => false)); await b.tap(); ok('sailing: one tap and time flies', await soon(p, 'app.session.offing.n > 20', 40000)); await shot(p, 'sail-fast');
  // Whatever ends it on the way, the player taps again.
  const t0 = Date.now(); let taps = 1; while (Date.now() - t0 < 330000 && await ev(p, "app.profile.region !== 'denmark'")) { if (await b.isVisible()) { await b.tap().catch(() => {}); taps++; } await p.waitForTimeout(400); }
  ok('sailing: a few minutes and few taps', taps < 6, `${Math.round((Date.now() - t0) / 1000)} s, ${taps} taps, up to ${Math.round(await ev<number>(p, 'window.log.n'))}×`); await rest(p, 'denmark', 'sailing'); await shot(p, 'sail-there'); await p.context().close();

  const f = await set('sweden', 'denmark', 'seaplane', 1100, 720, -2500); const t1 = Date.now(); ok('flying: she stays up', await soon(f, 'app.session.player.engine.airborne'));
  await f.getByRole('button', { name: 'Time-lapse' }).click({ timeout: 30000 }).catch(() => {}); ok('flying: a mild speed-up', await soon(f, 'app.session.offing.n > 2') && await ev<boolean>(f, 'app.session.offing.n <= 4')); await shot(f, 'fly-fast');
  ok('flying: the next region comes in time', await soon(f, "app.profile.region === 'denmark'", 200000), `${Math.round((Date.now() - t1) / 1000)} s`); await rest(f, 'denmark', 'flying'); await shot(f, 'fly-there');
  // To and fro between the same two coasts: whatever is left behind would pile up.
  const hop = async (from: string, to: string) => {
    await ev(f, `(async () => { const E = await import('/src/sim/earth.ts'), s = app.session, b = s.player, c = E.crossing('${from}', '${to}'), k = c.water / 2 - 600; b.place(c.out.x + Math.sin(c.course) * k, c.out.z - Math.cos(c.course) * k, c.course, 55); b.y = 160; b.c.motor = 0.8; app.view.cut(); s.sailFor('${to}'); s.hold = c.course; })()`);
    await f.getByRole('button', { name: 'Time-lapse' }).click({ timeout: 15000 }).catch(() => {}); const there = await soon(f, `app.session.offing.bound === null && !app.session.settling && import('/src/sim/world.ts').then((m) => m.REGION.id === '${to}')`, 90000); await f.waitForTimeout(1500); return there ? made(f) : 1e9;
  };
  await hop('denmark', 'sweden'); const a = await hop('sweden', 'denmark'); await hop('denmark', 'sweden'); const z = await hop('sweden', 'denmark'); ok('flying: nothing of the old regions is left behind', z <= a + 12, `${a} shapes in memory, ${z} after another round`);
  // Back at the menu and out again: the new home, straight from the harbour.
  await ev(f, "app.startCruise({ weather: 'fair', hour: 13, from: '' })"); ok('she casts off there next time', (await ev(f, region)) === 'denmark'); await f.context().close();
} catch (e) { ok('ran through', false, String(e).slice(0, 400)); }
ok('no errors in the console', !errors.length, errors.slice(0, 4).join(' | ')); await browser.close(); await vite.close(); console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
