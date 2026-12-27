/** Browser test for open water: strangers who explore the same region meet, over a broker of our own. PORT and SHOTS (a folder) are optional. */
import { tmpdir } from 'node:os';
import { chromium, type Page } from 'playwright-core';
import { PeerServer } from 'peer';
import { createServer } from 'vite';

const PORT = Number(process.env.PORT ?? 5194), PEER = PORT + 4000, SHOTS = process.env.SHOTS;
Object.assign(process.env, { VITE_PEER_HOST: 'localhost', VITE_PEER_PORT: String(PEER), VITE_PEER_PATH: '/', VITE_PEER_SECURE: 'false' });
PeerServer({ port: PEER, path: '/' });
const vite = await createServer({ cacheDir: `${tmpdir()}/windward-vite-${PORT}`, server: { port: PORT, strictPort: true, host: 'localhost' }, logLevel: 'error' }); await vite.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const errors: string[] = []; let failed = 0; const sockets = new Map<Page, number>(), live = new Map<Page, number>();
const ok = (name: string, pass: boolean, info = '') => { console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${info ? `  (${info})` : ''}`); if (!pass) failed++; };
const ev = <T = boolean>(p: Page, code: string) => p.evaluate(code) as Promise<T>;
const soon = (p: Page, e: string, timeout = 20000) => p.waitForFunction(e, null, { timeout }).then(() => true, () => false);
const click = (p: Page, name: string | RegExp) => p.getByRole('button', { name }).first().click();
const lang = (p: Page, l: string) => ev(p, `import('/src/ui/lang.ts').then((m) => m.setLang('${l}'))`);
/** With SHOTS_DE the picture is taken in German; the test itself runs in English. */
const shot = async (p: Page, name: string) => { if (!SHOTS) return; if (process.env.SHOTS_DE) { await lang(p, 'de'); await p.waitForTimeout(300); } await p.screenshot({ path: `${SHOTS}/${name}.png` }); if (process.env.SHOTS_DE) await lang(p, 'en'); };
const open = async (name: string, color: string, size: [number, number], phone: boolean, broker = true) => {
  const ctx = await browser.newContext({ locale: 'en-US', viewport: { width: size[0], height: size[1] }, hasTouch: phone, isMobile: phone, deviceScaleFactor: phone ? 2 : 1 }), p = await ctx.newPage(); sockets.set(p, 0); live.set(p, 0); const add = () => sockets.set(p, sockets.get(p)! + 1);
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); p.on('websocket', (w) => { if (!w.url().includes(`:${PEER}`)) return; add(); live.set(p, live.get(p)! + 1); w.on('close', () => live.set(p, live.get(p)! - 1)); });
  if (!broker) await p.routeWebSocket((u) => u.port === String(PEER), (w) => { add(); void w.close(); });
  // Neither address servers nor relays: everything stays on this machine. PeerJS makes two connection objects on loading, to see what the browser can do; only one that gets a description looks for a way out.
  await p.addInitScript(() => { const w = window as any, R = w.RTCPeerConnection; w.rtc = 0; w.RTCPeerConnection = class extends R { constructor(c: object) { super({ ...c, iceServers: [] }); } setLocalDescription(...a: unknown[]) { w.rtc++; return super.setLocalDescription(...a); } }; });
  await p.goto(`http://localhost:${PORT}/`); await p.waitForFunction('window.app'); await ev(p, `(() => { const P = app.profile; P.name = '${name}'; P.color = '${color}'; P.boat = 'j70'; P.settings.autoTrim = true; app.view.adapt = () => {}; app.save(); app.showBoat(); app.menus.main(); })()`); return p;
};
const M = 'app.session.meet', net = `${M}.net`, state = (p: Page) => ev<string>(p, `${net}.state`);
const sail = async (p: Page, yes: boolean) => { await click(p, /^Explore/); await click(p, 'Cast off'); await click(p, yes ? 'Yes' : 'No'); };
/** Puts a boat beside a spot of open water and keeps it there. */
const put = (p: Page, dx: number, dz: number) => ev(p, `(() => { const s = app.session, b = s.player, m = s.mid; window.stay && clearInterval(window.stay); b.place(m.x + ${dx}, m.z + ${dz}, s.env.meanFrom - 1.5, 1.5); b.y += s.env.waves.height(b.x, b.z, 1, 1); s.hold = s.env.meanFrom - 1.5; app.view.cut(); })()`);

try {
  const a = await open('Ann', '#c8202c', [1280, 800], false); await click(a, /^Explore/);
  ok('weather can be chosen before the question is answered', await a.getByText('Time of day', { exact: true }).isVisible()); await click(a, 'Cast off');
  ok('asks before the first trip', (await a.locator('.panel .blurb').innerText()) === 'Sail among other players? Your name and your device’s internet address become visible to them.' && await ev(a, `app.session.cfg.mode === 'show'`)); await shot(a, 'ask-desktop');
  await a.keyboard.press('Escape'); ok('going back answers nothing', await ev(a, `app.profile.settings.openWater === null && app.menus.page === 'explore'`)); ok('nothing is connected before a yes', sockets.get(a) === 0 && await ev(a, 'window.rtc === 0'));
  await click(a, 'Cast off'); const t0 = Date.now(); await click(a, 'Yes'); await soon(a, `app.session.cfg.mode === 'cruise' && app.session.t > 0`); ok('exploring starts at once', Date.now() - t0 < 4000, `${Date.now() - t0} ms`); ok('first one here becomes the host', await soon(a, `${net}.state === 'host' && ${net}.slot === 0`));

  const b = await open('Bo', '#138a4b', [390, 844], true), c = await open('Cy', '#e39a12', [844, 390], true); await sail(b, true); ok('second one joins', await soon(b, `${net}.state === 'guest'`)); await sail(c, true); ok('third one joins', await soon(c, `${net}.state === 'guest'`));
  for (const p of [a, b, c]) ok('sees the two others', await soon(p, `${M}.players.length === 2 && app.session.remote.size === 2`));
  await put(a, 0, 0); await put(b, 45, 25); await put(c, 20, 70); await a.waitForTimeout(3500);
  const sea = await Promise.all([a, b, c].map((p) => ev<number[]>(p, `(() => { const s = app.session, o = {}; s.env.wind(0, 0, o); return [s.t - ${net}.time, s.env.hour, s.env.meanFrom, o.speed ?? 0, s.cfg.env.seed]; })()`)));
  ok('same clock, light and wind for all', sea.every((q) => Math.abs(q[0]) < 0.3 && Math.abs(q[1] - sea[0][1]) < 0.02 && Math.abs(q[2] - sea[0][2]) < 0.01 && Math.abs(q[3] - sea[0][3]) < 0.4 && q[4] === sea[0][4]), sea.map((q) => q.slice(0, 4).map((v) => v.toFixed(2)).join('/')).join('  '));
  const lag = await ev<number>(a, `(async () => { const s = app.session, id = [...${net}.seen.values()].find((q) => q.name === 'Bo').id, m = s.boats.find((q) => q.id === id); return [m.x, m.z]; })()`) as unknown as number[], at = await ev<number[]>(b, '[app.session.player.x, app.session.player.z]');
  ok('boats are where they are', Math.hypot(lag[0] - at[0], lag[1] - at[1]) < 4, `${Math.hypot(lag[0] - at[0], lag[1] - at[1]).toFixed(1)} m apart`);
  const flags = async (p: Page) => (await p.locator('.flag:visible').allInnerTexts()).map((q) => q.trim()).sort().join();
  await ev(a, 'app.view.yaw = 0.9'); await a.waitForTimeout(600); for (const [p, n] of [[a, 'desktop'], [b, 'phone'], [c, 'sideways']] as const) { let seen = ''; for (let y = 0; y < 6.3 && !seen; y += 0.5) { await ev(p, `app.view.yaw = ${y}; app.view.idle = -1e9`); await p.waitForTimeout(350); seen = await flags(p); } ok(`real players carry a pennant, ${n}`, /Ann|Bo|Cy/.test(seen), seen); await shot(p, `flags-${n}`); }
  ok('computer boats carry none', await ev(a, `[...document.querySelectorAll('.flag:not([hidden]) b')].every((q) => ['Bo', 'Cy'].includes(q.textContent)) && app.session.cruisers.length > 0`));
  ok('no radio among strangers', await b.locator('.radio').isHidden()); ok('guests have left the broker', await soon(b, `true`) && (await b.waitForTimeout(3000), live.get(b) === 0 && live.get(c) === 0 && live.get(a) === 1), `opened: ${[a, b, c].map((p) => sockets.get(p)).join(', ')}`);

  await put(c, 420, -350); await a.waitForTimeout(1500); await a.locator('.mini').click(); const line = () => a.locator('.here').innerText(); ok('chart says how many are here', (await line()) === '2 other real players here'); await a.waitForTimeout(400); await shot(a, 'chart-desktop'); await click(a, /real players here/);
  const rows = await a.locator('.menu.players .row').allInnerTexts(); ok('list keeps real and computer apart', rows.filter((r) => /Computer/.test(r)).length === await ev<number>(a, 'app.session.cruisers.length') && rows.filter((r) => /hide this player/.test(r)).length === 2); await shot(a, 'list-desktop');
  const cyRow = a.locator('.menu.players .row', { hasText: 'Cy' }); await cyRow.click(); ok('a hidden player is gone from the water and the count', await ev(a, `app.session.remote.size === 1 && ${M}.players.length === 1`)); await cyRow.click(); await a.keyboard.press('Escape'); await a.keyboard.press('Escape');
  await b.locator('.mini').click(); await b.waitForTimeout(400); await shot(b, 'chart-phone'); await ev(b, 'app.resume()');
  await click(a, 'Speed up'); ok('no speeding up on a shared clock', await ev(a, 'app.session.speed === 1') && /cannot be sped up/.test(await a.locator('.toasts').innerText()));
  { for (let y = 0; y < 6.3 && !(await b.locator('.flag:visible').count()); y += 0.5) { await ev(b, `app.view.yaw = ${y}; app.view.idle = -1e9`); await b.waitForTimeout(350); } const f = b.locator('.flag:visible').first(); if (await f.count()) { const q = (await f.boundingBox())!; await b.touchscreen.tap(q.x + q.width / 2, q.y + q.height / 2); ok('tapping a name offers to hide the player', await b.getByRole('button', { name: 'Hide this player' }).isVisible()); await shot(b, 'hide-phone'); await click(b, 'Hide this player'); ok('and hides them', await ev(b, `app.session.remote.size === 1`)); await ev(b, `${M}.everyone.forEach((q) => ${M}.hide(q.id, false))`); } else ok('tapping a name offers to hide the player', false, 'no flag in view'); }

  // Hulls pass through each other without harm.
  await put(b, 0, 0); await put(c, 1, 1); await b.waitForTimeout(2500); ok('nobody is rammed', await ev(b, 'Math.abs(app.session.player.heel) < 0.7 && app.session.player.sog < 6 && !app.session.player.capsized')); await put(b, 45, 25); await put(c, 20, 70);

  // Made fast in a harbour, among others.
  await ev(b, 'app.session.dock.easy()'); const berth = await ev<number>(b, 'app.session.dock.tie.id'), bo = await ev<string>(b, `${net}.me.id`); await put(a, 0, 0); await ev(a, `(() => { const q = app.session.remote.get('${bo}').s, p = app.session.player; p.place(q[0] + 70, q[2], 0, 0); app.view.cut(); })()`);
  ok('a real player is seen lying in a berth', await soon(a, `app.session.dock.ties.get('${bo}')?.id === ${berth} && app.session.boats.find((q) => q.id === '${bo}').stow`)); await a.waitForTimeout(700); await ev(a, 'app.session.dock.easy()'); await a.waitForTimeout(2500);
  ok('and nobody else gets that berth', await ev<number>(a, 'app.session.dock.tie.id') !== berth && await ev<number>(b, 'app.session.dock.tie.id') === berth, `${await ev(a, 'app.session.dock.tie.id')} and ${berth}`); await shot(a, 'berth-desktop');
  await ev(a, `app.session.dock.since = -1e9; app.session.dock.heard(app.session.boats.find((q) => q.id === '${bo}'), app.session.dock.tie.id)`); ok('a stranger cannot claim a berth away', await ev<number>(a, 'app.session.dock.tie.id') !== berth && await ev(a, 'performance.now() - app.session.dock.since > 1e8'));
  await a.getByRole('button', { name: 'Harbour', exact: true }).click(); ok('harbour page has no choice of hour among others', await ev(a, `app.menus.page === 'harbour'`) && !(await a.getByText('Afternoon', { exact: true }).count()), await ev(a, 'app.menus.page')); await ev(a, 'app.castOff()'); await ev(b, 'app.session.order(2)');
  await put(a, 0, 0); await put(b, 45, 25); ok('cast off again', await soon(a, `!app.session.dock.ties.has('${bo}')`));

  // Two of them come back in RIBs.
  for (const p of [b, c]) { await ev(p, 'app.quit()'); await click(p, /^Explore/); await click(p, /^Coach RIB/); await click(p, 'Cast off'); } for (const p of [b, c]) ok('back among the others, in a RIB', await soon(p, `${M}?.players.length === 2 && app.session.boats.filter((q) => q.engine).length === 2`, 40000));
  const race = (p: Page, dx: number) => ev(p, `(() => { const s = app.session, b = s.player, h = s.env.meanFrom - 1.5; b.place(${dx}, 60, h, 0); b.y += s.env.waves.height(b.x, b.z, 1, 1); s.hold = h; b.c.motor = 1; app.view.cut(); })()`); await race(b, 0); await race(c, 25); await b.waitForTimeout(12000);
  const other = (p: Page) => ev<number[]>(p, `(() => { const s = app.session, q = s.boats.find((o) => o.engine && o !== s.player); return [q.x, q.z, q.stw * 1.944, q.engine.plane, s.motors.motors.some((m) => m.b === q) ? 1 : 0, s.t]; })()`), self = (p: Page) => ev<number[]>(p, '[app.session.player.x, app.session.player.z, app.session.player.vx, app.session.player.vz, app.session.t]');
  for (const [p, o, n] of [[b, c, 'Bo'], [c, b, 'Cy']] as const) { const [q, w] = await Promise.all([other(p), self(o)]), dt = q[5] - w[4], off = Math.hypot(w[0] + w[2] * dt - q[0], w[1] + w[3] * dt - q[1]); ok(`${n} sees the other RIB planing where she is`, q[2] > 22 && q[3] > 0.9 && q[4] === 1 && off < 5, `${q[2].toFixed(0)} kn, ${off.toFixed(1)} m off`); } await shot(b, 'ribs-phone'); await shot(c, 'ribs-sideways');
  for (const p of [b, c]) await ev(p, 'app.session.player.c.motor = 0'); await put(b, 45, 25); await put(c, 20, 70);

  // Somebody who says no.
  const d = await open('Dee', '#7a3fa8', [390, 844], true); await click(d, /^Explore/); await click(d, 'Cast off'); await shot(d, 'ask-phone'); await click(d, 'No'); await soon(d, `app.session.cfg.mode === 'cruise' && app.session.t > 2`); await d.waitForTimeout(4000);
  ok('after a no nothing is connected at all', sockets.get(d) === 0 && await ev(d, 'window.rtc === 0 && app.session.meet === null && app.profile.settings.openWater === false')); ok('and only computer boats sail', await ev(d, 'app.session.cruisers.length === app.session.boats.length - 1 && app.session.cruisers.length > 1')); await ev(d, 'app.quit()'); await click(d, /^Explore/); await click(d, 'Cast off'); ok('is not asked again', await soon(d, `app.session.cfg.mode === 'cruise'`)); await d.context().close();

  // The host closes the tab.
  await ev(b, `window.gone = 0; window.watch = setInterval(() => { if (!app.session.remote.size) window.gone++; }, 50); window.worst = 0; { let l = performance.now(); const f = (n) => { window.worst = Math.max(window.worst, n - l); l = n; requestAnimationFrame(f); }; requestAnimationFrame(f); }`); const cy = await ev<string>(c, `${net}.me.id`), t1 = Date.now(); await a.close();
  const both = await Promise.all([soon(b, `${net}.state === 'host' || ${net}.state === 'guest'`), soon(c, `${net}.state === 'host' || ${net}.state === 'guest'`), soon(b, `${net}.seen.size === 1`), b.waitForTimeout(4000)]); const s2 = [await state(b), await state(c)].sort().join(); ok('the rest find a new host', both[0] && both[1] && s2 === 'guest,host', s2);
  ok('and stay together without a gap', await ev(b, `window.gone === 0 && ${net}.seen.has('${cy}')`) && await soon(b, `performance.now() - ${net}.seen.get('${cy}').at < 1500`), `slowest frame ${(await ev<number>(b, 'window.worst')).toFixed(0)} ms, ${Date.now() - t1} ms in all`);
  // Changing one's mind in Settings.
  await click(c, 'Menu'); await click(c, 'Settings'); await c.getByLabel(/Sail among other players/).setChecked(false); ok('switching it off leaves at once', await ev(c, 'app.session.meet === null && app.session.remote.size === 0') && await soon(b, `${net}.seen.size === 0`));
  // A room with friends is something else.
  await ev(b, 'app.quit()'); let ms = 0; while (live.get(b) && ms < 10000) { await b.waitForTimeout(200); ms += 200; } ok('back on shore nothing stays open', live.get(b) === 0 && await ev(b, 'app.session.meet === null'), `${live.get(b)} open after ${ms} ms`);

  const e = await open('Eve', '#0f8f9c', [390, 844], true, false); await sail(e, true); await e.waitForTimeout(9000); ok('broker down: sails on with the computer boats and says nothing', await ev(e, `${net}.state === 'waiting' && app.session.t > 5 && app.session.cruisers.length > 1`) && !/server|connect/i.test(await e.locator('.toasts').innerText()) && sockets.get(e)! <= 2, `${sockets.get(e)} attempts`); await shot(e, 'alone-phone');
  ok('no errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) { failed++; console.log('FAIL', (e as Error).message.slice(0, 600), errors.slice(0, 3)); }
await browser.close(); await vite.close(); console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0);
