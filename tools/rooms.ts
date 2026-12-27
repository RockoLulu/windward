/** Browser test for getting into a room when things go wrong on the way: sleeping phones, lost lines, networks that keep the devices apart. Then two friends race motor boats. PORT and SHOTS (a folder) are optional. */
import { tmpdir } from 'node:os';
import { chromium, type Page } from 'playwright-core';
import { PeerServer } from 'peer';
import { createServer } from 'vite';

const PORT = Number(process.env.PORT ?? 5194), PEER = PORT + 4000, SHOTS = process.env.SHOTS;
Object.assign(process.env, { VITE_PEER_HOST: 'localhost', VITE_PEER_PORT: String(PEER), VITE_PEER_PATH: '/', VITE_PEER_SECURE: 'false' });
// Like the public broker, and unlike this package, greet a device that takes over its own name.
PeerServer({ port: PEER, path: '/' }).on('connection', (c) => c.getSocket()?.send(JSON.stringify({ type: 'OPEN' })));
const vite = await createServer({ cacheDir: `${tmpdir()}/windward-vite-${PORT}`, server: { port: PORT, strictPort: true, host: 'localhost' }, logLevel: 'error' }); await vite.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
let failed = 0; const errors: string[] = [];
const ok = (name: string, pass: boolean, info = '') => { console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${info ? `  (${info})` : ''}`); if (!pass) failed++; };
const ev = <T = boolean>(p: Page, code: string) => p.evaluate(code) as Promise<T>;
const soon = (p: Page, e: string, timeout = 15000) => p.waitForFunction(e, null, { timeout }).then(() => true, () => false);
/** With SHOTS_DE the picture is taken in German; the test itself runs in English. */
const shot = async (p: Page, name: string) => { if (!SHOTS) return; const lang = (l: string) => ev(p, `import('/src/ui/lang.ts').then((m) => { m.setLang('${l}'); if (app.menus.page === 'lobby') app.menus.lobby(); })`); if (process.env.SHOTS_DE) { await lang('de'); await p.waitForTimeout(300); } await p.screenshot({ path: `${SHOTS}/${name}.png` }); if (process.env.SHOTS_DE) await lang('en'); };
const open = async (path = '', before = '', [width, height] = [390, 844]) => {
  const p = await (await browser.newContext({ locale: 'en-US', viewport: { width, height }, hasTouch: true, isMobile: true })).newPage(); p.on('pageerror', (e) => errors.push(e.message));
  if (before) await p.addInitScript(before); await p.goto(`http://localhost:${PORT}/${path}`); await p.waitForFunction('window.app'); return p;
};
const host = async () => { const p = await open(); await ev(p, 'app.menus.friends()'); await p.getByRole('button', { name: 'Create room' }).click(); await soon(p, 'app.room && app.menus.page === "lobby"'); return { p, code: await ev<string>(p, 'app.room.code') }; };
const guest = async (code: string, before = '', size = [390, 844]) => { const p = await open(`?join=${code}`, before, size as [number, number]); await p.getByRole('button', { name: 'Join', exact: true }).click(); return p; };
const two = 'app.room?.members.length === 2', text = (p: Page) => ev<string>(p, 'document.querySelector(".panel")?.innerText ?? document.body.innerText');
const close = async (...l: Page[]) => { for (const p of l) await p.context().close(); };

{ // The host sends the link from another app; the phone drops its line to the broker without noticing.
  const { p: h, code } = await host();
  await ev(h, '(() => { const s = app.room.peer.socket; s._socket.onclose = s._socket.onmessage = null; s._socket.close(); Object.defineProperty(document, "hidden", { get: () => window.away, configurable: true }); window.away = true; document.dispatchEvent(new Event("visibilitychange")); })()');
  const g = await guest(code); await g.waitForTimeout(6000); ok('nobody gets in while the host is asleep', !(await ev(g, '!!app.room')));
  await ev(h, 'window.away = false, document.dispatchEvent(new Event("visibilitychange"))');
  ok('the friend gets in once the host is back', await soon(g, two) && await soon(h, two)); await close(h, g);
}
{ // Lines to the broker that break and come back must leave one room, not two.
  const { p: h, code } = await host(); await ev(h, 'app.room.setRules({ region: "norway" })'); await ev(h, 'app.room.peer.disconnect()'); await soon(h, 'app.room.peer.open');
  ok('the host answers the door once after a new line', await ev<number>(h, 'app.room.peer.listenerCount("connection")') === 1);
  const g = await guest(code); ok('a friend gets in after the host had a new line', await soon(g, two) && await soon(h, two));
  await g.waitForTimeout(1500); ok('the friend sees the rules of the host', await ev<string>(g, 'app.room.rules.region') === 'norway');
  await ev(g, 'app.room.peer.disconnect()'); await g.waitForTimeout(5000); await ev(h, 'app.room.setRules({ laps: 3 })');
  ok('the friend stays when their own line breaks', await soon(g, `${two} && app.room.rules.laps === 3`, 4000) && await ev(h, two)); await close(h, g);
}
{ // The phone threw the page out, and the broker has not noticed yet.
  const { p: h, code } = await host(), kept = await ev<string>(h, 'sessionStorage.getItem("windward.room.v1")'), again = await open('', `sessionStorage.setItem('windward.room.v1', ${JSON.stringify(kept)})`);
  ok('the room is open again by itself, though the server still held it', await soon(again, `app.room?.host && app.room.code === '${code}'`, 6000));
  const g = await guest(code); ok('and a friend gets in', await soon(g, two) && await soon(again, two)); await close(h, again, g);
}
{ // The first attempt goes nowhere.
  const { p: h, code } = await host(), g = await guest(code, 'const set = RTCPeerConnection.prototype.setRemoteDescription; let n = 0; RTCPeerConnection.prototype.setRemoteDescription = function (d) { return n++ ? set.call(this, d) : new Promise(() => {}); }');
  ok('a second attempt follows a lost first one', await soon(g, two, 30000) && await soon(h, two)); await close(h, g);
}
{ // Networks that do not let the devices talk, and no relay.
  const { p: h, code } = await host(), g = await guest(code, 'window.RTCPeerConnection = class extends RTCPeerConnection { constructor(c) { super({ ...c, iceTransportPolicy: "relay" }); } }');
  const says = 'document.body.innerText.includes("networks do not let the devices talk")';
  ok('the friend is told about the networks', await soon(g, says, 40000), (await text(g)).slice(0, 40).replace(/\n/g, ' ')); ok('and so is the host', await soon(h, says, 10000)); await close(h, g);
}
{ // Two friends race RIBs, on an upright phone and on one held sideways.
  const { p: h, code } = await host(), g = await guest(code, '', [844, 390]), both = [h, g]; await soon(h, two); await soon(g, two);
  const click = (p: Page, name: string | RegExp) => p.getByRole('button', { name, exact: typeof name === 'string' }).last().click(), choice = (p: Page) => p.locator('fieldset', { hasText: 'In your motor boat' }), start = h.locator('.panel .primary').last();
  ok('no choice to watch in a sailing boat', !(await choice(h).count())); await click(h, 'Coach RIB'); ok('RIB is a class for a race', await soon(g, 'app.room.rules.boat === "rib"') && await choice(h).isVisible() && await choice(g).isVisible() && await soon(h, 'app.room.racers === 2')); for (const p of both) await choice(p).scrollIntoViewIfNeeded(); await shot(h, 'rib-lobby-phone'); await shot(g, 'rib-lobby-sideways');
  await click(g, 'Only watch'); ok('everybody sees who only watches', await soon(h, 'app.room.racers === 1 && /Coach RIB, watching/.test(document.querySelector(".members").innerText)') && await soon(g, 'app.room.racers === 1')); await click(h, 'Only watch'); ok('nobody racing: no start', await start.isDisabled() && /Somebody has to race/.test(await start.innerText())); await ev(h, 'app.hostStart()'); ok('not even by the back door', await ev(h, '!app.sailing'));
  for (const p of both) await choice(p).getByRole('button', { name: 'Race' }).click(); await soon(h, 'app.room.racers === 2'); await click(g, 'I am ready');
  // A short wait for the gun; the course keeps its length.
  await ev(h, '(() => { const R = app.room, s = R.start.bind(R); R.start = (i) => { if (i.race) i.race.countdown = 25; s(i); }; })()');
  const go = async () => { await start.click(); return (await Promise.all(both.map((p) => soon(p, 'app.session.race && app.session.t > 1', 25000)))).every(Boolean); }, course = (p: Page) => ev<string>(p, 'JSON.stringify(app.session.race.course)');
  ok('both are at the start', await go() && (await Promise.all(both.map((p) => ev<string>(p, 'app.session.race.racers.length + " " + !!app.session.me + " " + app.session.race.cfg.match')))).every((q) => q === '2 true true')); ok('on the same course', await course(h) === await course(g), `${await ev(h, 'app.session.race.course.leg')} m a leg`);
  for (const p of both) { // The lever by touch, clear of everything else.
    const r = (await p.locator('.slider[aria-label=Throttle] .rail').boundingBox())!; await p.touchscreen.tap(r.x + r.width / 2, r.y + 8); const full = await ev<number>(p, 'app.session.player.c.motor'); await p.touchscreen.tap(r.x + r.width / 2, r.y + r.height - 8); const back = await ev<number>(p, 'app.session.player.c.motor'); await ev(p, 'app.session.player.c.motor = 0');
    const clash = await ev<string>(p, `(() => { const l = ['.slider[aria-label=Throttle]', '.tiller', '.btns', '.inst', '.racebox', '.corner'].map((q) => [q, document.querySelector(q).getBoundingClientRect()]), o = []; for (const [n, r] of l) { if (!r.width || r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) o.push(n + ' off'); for (const [m, q] of l) if (n < m && r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1) o.push(n + ' on ' + m); } return o.join(); })()`);
    ok('the throttle works in a race, and nothing lies on it', full > 0.9 && back < -0.9 && !clash, clash);
  }
  /** At the wheel as people do it: flat out on the straights, slower round the marks. */
  const drive = (p: Page, late: number) => ev(p, `(() => { const s = app.session; window.fast = 0; const id = setInterval(() => { if (app.session !== s) { clearInterval(id); return; } const p = s.player, g = s.guide, r = s.me; window.fast = Math.max(window.fast, p.stw * 1.944); if (!g || r.finish !== null) { p.c.motor = 0; s.hold = null; return; } const h = Math.atan2(g.aim.x - p.x, p.z - g.aim.z), e = Math.atan2(Math.sin(h - p.heading), Math.cos(h - p.heading)); if (r.penalty) { s.hold = p.heading + 1.5; p.c.motor = 0.5; return; } s.hold = h; p.c.motor = !r.started && s.raceT < ${late} ? 0 : Math.abs(e) > 0.6 ? 0.45 : r.started && Math.hypot(g.mark.x - p.x, g.mark.z - p.z) < 70 ? 0.6 : 1; }, 40); })()`);
  await drive(h, -9); await drive(g, -6); await h.waitForTimeout(3000); await shot(h, 'rib-start-phone'); await shot(g, 'rib-start-sideways');
  ok('both are off', (await Promise.all(both.map((p) => soon(p, 'app.session.me.started && app.session.race.racers.every((r) => r.started)', 45000)))).every(Boolean)); await h.waitForTimeout(12000); await shot(h, 'rib-race-phone'); await shot(g, 'rib-race-sideways');
  ok('ranking on the water', (await h.locator('.order li').count()) === 2);
  ok('both finish', (await Promise.all(both.map((p) => soon(p, 'app.session.race.racers.every((r) => r.finish !== null)', 280000)))).every(Boolean));
  type R = { name: string; time: number; id: string }; const res = await Promise.all(both.map((p) => ev<R[]>(p, 'app.session.results()'))), same = res[0].every((r, i) => r.id === res[1][i].id && Math.abs(r.time - res[1][i].time) < 0.01), kn = await Promise.all(both.map((p) => ev<number>(p, 'window.fast')));
  ok('with the same result on both phones', same && res[0].every((r) => r.time > 110 && r.time < 260), `${res[0].map((r) => `${r.time.toFixed(1)} s`).join(' and ')}, up to ${kn.map((v) => v.toFixed(0)).join(' and ')} kn, penalties ${await ev(h, 'app.session.me.penalty')} and ${await ev(g, 'app.session.me.penalty')}`);
  ok('results and prize money', (await Promise.all(both.map((p) => soon(p, 'app.menus.page === "results" && document.querySelectorAll(".results li").length === 2 && app.lastReward > 0 && app.profile.races === 1', 8000)))).every(Boolean), (await Promise.all(both.map((p) => ev(p, 'app.lastReward')))).join(' and ')); await shot(h, 'rib-results-phone');

  // Power and sail together: the course has to be the same though the boats are not.
  await ev(h, 'app.quit()'); await g.waitForSelector('.menu.lobby'); await click(h, 'Any boat'); await soon(g, 'app.room.rules.boat === null'); await g.locator('fieldset', { hasText: 'Your boat' }).getByRole('button', { name: 'Laser' }).click(); await h.locator('fieldset', { hasText: 'Your boat' }).getByRole('button', { name: 'Coach RIB' }).click(); await soon(h, 'app.room.members.some((m) => m.boat === "laser") && app.room.racers === 2'); await h.waitForTimeout(300);
  ok('a RIB and a Laser start together', await go() && (await Promise.all(both.map((p) => ev(p, 'app.session.race.racers.length === 2 && !!app.session.me')))).every(Boolean)); const [x, y] = await Promise.all(both.map(course)); ok('on one course, as long as suits the Laser', x === y && JSON.parse(x).leg === 200, `${JSON.parse(x).leg} m and ${JSON.parse(y).leg} m`);
  const places = (p: Page) => ev<number[]>(p, 'app.session.race.racers.flatMap((r) => { const l = app.session.race.line(r.boat.x, r.boat.z); return [l.up, l.f]; })'); const q = await places(h); ok('each in a place of their own below the line', q[0] < -20 && q[2] < -20 && Math.abs(q[1] - q[3]) * 76 > 14, q.map((v) => v.toFixed(1)).join(', '));
  await ev(h, 'app.quit()'); await g.waitForSelector('.menu.lobby'); await choice(h).getByRole('button', { name: 'Only watch' }).click(); await soon(g, 'app.room.racers === 1'); await h.waitForTimeout(300);
  ok('or the RIB only comes along', await go() && (await Promise.all(both.map((p) => ev(p, 'app.session.race.racers.length === 1 && app.session.boats.length === 2')))).every(Boolean) && await ev(h, 'app.session.me === null') && await ev(g, '!!app.session.me') && /You are the coach/.test(await h.locator('.racebox').innerText()) && await course(h) === await course(g));

  // An eighty-foot yacht against a jetski, to the finish.
  await ev(h, 'app.quit()'); await g.waitForSelector('.menu.lobby'); const mine = (p: Page, name: string) => p.locator('fieldset', { hasText: 'Your boat' }).getByRole('button', { name }).click(); await mine(h, 'Motor Yacht 80'); await mine(g, 'Jetski'); for (const p of both) await choice(p).getByRole('button', { name: 'Race' }).click();
  await soon(h, 'app.room.racers === 2 && app.room.members.some((m) => m.boat === "jetski") && app.room.members.some((m) => m.boat === "yacht80")'); await h.waitForTimeout(300); ok('a yacht and a jetski start together', await go() && (await Promise.all(both.map((p) => ev(p, 'app.session.race.racers.length === 2 && !!app.session.me')))).every(Boolean)); const [v, w] = await Promise.all(both.map(course)); ok('on one long course', v === w && JSON.parse(v).leg >= 1200, `${JSON.parse(v).leg} m a leg`);
  await drive(h, -16); await drive(g, -5); await h.waitForTimeout(6000); await shot(h, 'mixed-start-yacht'); await shot(g, 'mixed-start-jetski'); const seen = await Promise.all([[h, 'jetski'], [g, 'yacht80']].map(([p, id]) => ev<number>(p as Page, `Math.round(app.session.boats.find((b) => b.spec.id === '${id}').engine.rpm)`))); ok('each hears the engines of the other', seen[0] > 1000 && seen[1] > 500, seen.join(' and ') + ' rpm');
  ok('both finish, yacht and jetski', (await Promise.all(both.map((p) => soon(p, 'app.session.race.racers.every((r) => r.finish !== null)', 400000)))).every(Boolean)); const end = await Promise.all(both.map((p) => ev<R[]>(p, 'app.session.results()')));
  ok('with one result', end[0].every((r, i) => r.id === end[1][i].id && Math.abs(r.time - end[1][i].time) < 0.01), end[0].map((r) => `${r.time.toFixed(1)} s`).join(' and ')); await shot(h, 'mixed-results'); await close(h, g);
}
ok('no page errors', !errors.length, [...new Set(errors)].slice(0, 3).join(' | '));
await browser.close(); await vite.close(); process.exit(failed ? 1 : 0);
