/** Browser test of the globe: waters chosen with a finger, with the keyboard and from the list, the chart that leads over to it, and doing without it. PORT and SHOTS (a folder) are optional. */
import { chromium, type Page } from 'playwright-core';
import { createServer } from 'vite';

const port = Number(process.env.PORT ?? 5196), vite = await createServer({ server: { port, strictPort: true, host: 'localhost', hmr: false }, logLevel: 'error', ...(process.env.CACHE ? { cacheDir: process.env.CACHE } : {}) }); await vite.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
const errors: string[] = []; let failed = 0;
const ok = (name: string, pass: boolean, info = '') => { console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${info ? `  (${info})` : ''}`); if (!pass) failed++; };
const ev = <T>(p: Page, code: string) => p.evaluate(code) as Promise<T>;
const soon = (p: Page, e: string) => p.waitForFunction(e, null, { timeout: 20000 }).then(() => true, () => false);
const open = async (width: number, height: number, broken = false) => {
  const phone = Math.min(width, height) < 600, c = await browser.newContext({ locale: 'en-US', viewport: { width, height }, hasTouch: phone, isMobile: phone, deviceScaleFactor: phone ? 2 : 1 }), p = await c.newPage();
  if (broken) await p.route('**/globe/*.webp', (r) => r.abort()); else p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push(e.message)); await p.goto(`http://localhost:${port}/`); await p.waitForFunction('window.app'); await ev(p, 'app.profile.settings.openWater = false'); return p;
};
const RESTS = '!app.menus.globe.orb.moving', shot = async (p: Page, n: string) => { if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${n}.png` }); };
/** Where a landscape stands on the screen, or null on the far side. */
const at = (p: Page, id: string) => ev<{ x: number; y: number } | null>(p, `(async () => { const { GLOBE } = await import('/src/sim/earth.ts'), q = app.menus.globe.orb.project(GLOBE['${id}']); return q.up > 0.35 ? { x: q.x, y: q.y } : null; })()`);
/** Pull the earth round with one finger until the landscape is in front, then tap it, as one does. */
const seek = async (p: Page, id: string) => {
  const cdp = await p.context().newCDPSession(p), touch = (type: string, x?: number, y?: number) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: x === undefined ? [] : [{ x, y: y! }] });
  const o = await ev<{ x: number; y: number; r: number }>(p, '(({ x, y, r }) => ({ x, y, r }))(app.menus.globe.orb)'); let pulls = 0, q = await at(p, id);
  while (!q && pulls++ < 10) { await touch('touchStart', o.x + o.r * 0.6, o.y); for (let i = 1; i <= 8; i++) { await touch('touchMove', o.x + o.r * (0.6 - 0.15 * i), o.y); await p.waitForTimeout(16); } await p.waitForTimeout(150); await touch('touchEnd'); await soon(p, RESTS); q = await at(p, id); }
  if (q) { await touch('touchStart', q.x, q.y); await touch('touchEnd'); } await cdp.detach(); return { pulls, hit: !!q };
};

try {
  for (const [w, h] of [[390, 844], [360, 640], [844, 390]]) {
    const p = await open(w, h), size = `${w}x${h}`; await p.getByRole('button', { name: /^Explore/ }).first().click(); await p.waitForSelector('.earth:not([hidden])');
    ok(`${size}: the landscape sailed last is in front, and the globe is round and whole`, await ev<boolean>(p, `(() => { const g = app.menus.globe, o = g.orb, b = g.root.getBoundingClientRect(); return o.r > 90 && o.x - o.r >= b.left - 1 && o.x + o.r <= b.right + 1 && o.y - o.r >= b.top - 1 && o.y + o.r <= b.bottom + 1; })()`) && !!(await at(p, 'sweden')));
    const go = await p.locator('footer .primary').boundingBox(); ok(`${size}: the button that starts is on the screen`, !!go && go.y + go.height <= h && go.x + go.width <= w);
    for (const id of ['caribbean', 'arctic']) {
      const s = await seek(p, id); await soon(p, `app.profile.region === '${id}'`); const named = await p.locator('.place b').innerText(), built = await soon(p, `document.querySelector('canvas.waters')`);
      ok(`${size}: a finger turns the earth and a tap chooses: ${named}`, s.hit && (await ev(p, 'app.profile.region')) === id && built, `${s.pulls} pulls`); await soon(p, RESTS);
      const f = await at(p, id); ok(`${size}: it turns to face`, !!f && await ev<boolean>(p, `Math.hypot(app.menus.globe.orb.x - ${f?.x}, app.menus.globe.orb.y - ${f?.y}) < 8`)); if (id === 'caribbean') await shot(p, `menu-${size}`);
    }
    // Keyboard alone: from the page's first control on.
    await ev(p, "document.querySelector('.earth .turn').focus()"); let n = 0; const facing = () => ev<string>(p, "import('/src/ui/globe.ts').then((m) => m.facing(app.menus.globe.orb))");
    while ((await facing()) !== 'desert' && n++ < 40) await p.keyboard.press(n < 12 ? 'ArrowDown' : 'ArrowRight');
    await p.keyboard.press('Enter'); ok(`${size}: arrow keys and Enter choose too`, await soon(p, "app.profile.region === 'desert' && document.querySelector('canvas.waters')"), `${n} keys`); ok(`${size}: the choice is said aloud`, /Desert/i.test(await p.locator('.earth [role=status]').textContent() ?? ''));
    await p.getByRole('button', { name: 'List' }).focus(); await p.keyboard.press('Enter'); await p.locator('[data-region=norway]').focus(); await p.keyboard.press('Enter');
    ok(`${size}: so does the list`, await soon(p, "app.profile.region === 'norway' && document.querySelector('canvas.waters')")); ok(`${size}: focus stays in the list`, await ev(p, "document.activeElement?.dataset.region === 'norway'"));
    // Straight off after a choice, before the region is made.
    await p.locator('[data-region=schlei]').click(); await p.locator('footer .primary').click(); ok(`${size}: cast off at once and you are there`, await soon(p, "app.session?.player && !app.hud.root.hidden") && await ev(p, "import('/src/sim/world.ts').then((m) => m.REGION.id === 'schlei')"));
    ok(`${size}: the boat has the canvas back`, await ev(p, '!app.view.veiled && document.querySelector(".earth").hidden'));
    // The chart, pinched out.
    await ev(p, 'app.openChart()'); await p.waitForSelector('.bigchart'); const b = (await p.locator('.bigchart').boundingBox())!; await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); for (let i = 0; i < 30 && await ev(p, "app.menus.page === 'chart'"); i++) { await p.mouse.wheel(0, 300); await p.waitForTimeout(20); }
    ok(`${size}: zoomed out far enough the chart becomes the earth`, await soon(p, "app.menus.page === 'world' && !document.querySelector('.earth').hidden")); await soon(p, RESTS);
    const said = await p.locator('.coasts button').allInnerTexts(); ok(`${size}: neighbours with bearing and distance`, said.length > 0 && said.every((q) => /: \d{3}°, [\d.,]+ /.test(q)), said.join('; ')); await p.waitForTimeout(500); await shot(p, `chart-${size}`);
    // A tap on the coast itself, with a finger, sets the course for it.
    const next = await ev<string>(p, "import('/src/sim/earth.ts').then((m) => m.CROSSINGS_FROM.schlei[0].to)"), tap = await seek(p, next); ok(`${size}: a tap on a coast sets it as the destination`, tap.hit && await soon(p, `app.session.bound === '${next}'`), next); await soon(p, RESTS); await shot(p, `bound-${size}`);
    await p.getByRole('button', { name: 'No destination' }).tap(); ok(`${size}: and a button takes it back`, await soon(p, 'app.session.bound === null'));
    await p.locator('.coasts button').first().tap(); ok(`${size}: the buttons below set it too`, await soon(p, 'app.session.bound !== null'));
    await p.locator('.turn').hover(); for (let i = 0; i < 40 && await ev(p, "app.menus.page === 'world'"); i++) { await p.mouse.wheel(0, -300); await p.waitForTimeout(20); } ok(`${size}: zoomed in again it is the chart`, await ev(p, "app.menus.page === 'chart' && document.querySelector('.earth').hidden"));
    await p.context().close();
  }
  // The same with a mouse.
  const m = await open(1100, 720); await ev(m, "app.startCruise({ weather: 'fair', hour: 13, from: '' })"); await soon(m, 'app.session?.offing'); await ev(m, 'app.openChart()'); await m.waitForSelector('.bigchart'); const mb = (await m.locator('.bigchart').boundingBox())!; await m.mouse.move(mb.x + mb.width / 2, mb.y + mb.height / 2);
  for (let i = 0; i < 30 && await ev(m, "app.menus.page === 'chart'"); i++) { await m.mouse.wheel(0, 300); await m.waitForTimeout(20); } await soon(m, "app.menus.page === 'world' && document.querySelector('.earth.made')"); await soon(m, RESTS); await m.waitForTimeout(300); const near = await ev<string[]>(m, "import('/src/sim/earth.ts').then((q) => q.CROSSINGS_FROM[app.session.env.map.region].map((c) => c.to))"); let clicked = '';
  const o = await ev<{ x: number; y: number; r: number }>(m, '(({ x, y, r }) => ({ x, y, r }))(app.menus.globe.orb)');
  for (let k = 0; k < 8 && !clicked; k++) { for (const id of near) { const q = await at(m, id); if (q && !clicked) { await m.mouse.click(q.x, q.y); clicked = id; } } if (!clicked) { await m.mouse.move(o.x - o.r * 0.3, o.y); await m.mouse.down(); await m.mouse.move(o.x + o.r * 0.3, o.y, { steps: 6 }); await m.waitForTimeout(150); await m.mouse.up(); await soon(m, RESTS); } } ok('a click on a coast sets it as the destination', !!clicked && await soon(m, `app.session.bound === '${clicked}'`), clicked); await m.context().close();
  // The host of a room has a page for it; a stand-in for the room will do.
  const r = await open(390, 844); await ev(r, "(() => { const R = { host: true, rules: { region: 'norway', weather: 'fair' }, members: [], setRules(q) { Object.assign(this.rules, q); } }; Object.defineProperty(app, 'room', { value: R, configurable: true, writable: true }); app.menus.roomWaters(); })()"); await soon(r, "document.querySelector('.earth.made')");
  const s = await seek(r, 'caribbean'); ok('the host of a room chooses on the globe too', s.hit && await soon(r, "app.room.rules.region === 'caribbean'") && await ev<boolean>(r, 'app.menus.globe.orb.r > 90')); const g = (await r.locator('footer .primary').boundingBox())!; ok('and has the panel below it', g.y > 700 && g.y + g.height <= 844); await shot(r, 'room-waters'); await r.context().close();
  const x = await open(390, 844, true); await x.getByRole('button', { name: /^Explore/ }).first().click(); ok('without its pictures there is the list', await soon(x, "document.querySelector('[data-region=caribbean]') && document.querySelector('.earth').hidden && !app.view.veiled"));
  await x.locator('[data-region=caribbean]').click(); ok('and it chooses as before', await soon(x, "app.profile.region === 'caribbean' && document.querySelector('canvas.waters')")); await x.context().close();
} catch (e) { ok('ran through', false, String(e).slice(0, 400)); }
ok('no errors in the console', !errors.length, errors.slice(0, 4).join(' | ')); await browser.close(); await vite.close(); console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
