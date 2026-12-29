/** Browser test for getting into a room when things go wrong on the way: sleeping phones, lost lines, networks that keep the devices apart. Then two friends race motor boats, and fly. PORT and SHOTS (a folder) are optional. */
import { tmpdir } from 'node:os';
import { chromium, type Page } from 'playwright-core';
import { PeerServer } from 'peer';
import { createServer } from 'vite';
import { together } from './smuggle.ts';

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
/** The next start has wind that lets a plane off the ground with hands off the stick; with some seeds she drifts into a house or a ship. */
const steady = (p: Page) => ev(p, '(() => { const r = Math.random; Math.random = () => 0.1063351; setTimeout(() => { Math.random = r; }, 1500); })()');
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
{ // Two friends fly side by side, each with a thumb on the stick; then one of them sits down beside the other.
  const { p: h, code } = await host(), g = await guest(code, '', [844, 390]), both = [h, g]; await soon(h, two); await soon(g, two); const press = (p: Page, name: string | RegExp) => p.getByRole('button', { name }).last().click();
  const race = h.getByRole('button', { name: /Seaplane/ }); ok('no seaplane in a room set to race', !(await race.count())); await press(h, 'Sail together'); await soon(g, 'app.room.rules.mode === "cruise"');
  await press(h, /^Seaplane/); ok('the host chooses the seaplane for all', await soon(g, 'app.room.rules.boat === "seaplane"')); await press(g, 'I am ready').catch(() => {});
  const go = async () => { await steady(h); await h.locator('.panel .primary', { hasText: /^Start/ }).click(); return (await Promise.all(both.map((p) => soon(p, 'app.sailing && app.session.t > 1.5 && !!app.session.flight', 25000)))).every(Boolean); }; ok('both sit in their planes', await go() && (await Promise.all(both.map((p) => ev(p, 'app.session.boats.length === 2')))).every(Boolean));
  /** Where both planes are in every picture, by the clock of the room. */
  const log = (p: Page) => ev(p, '(() => { const s = app.session, f = s.frame.bind(s); app.log = []; s.frame = (dt) => { f(dt); app.log.push([s.env.t, ...["x", "y", "z", "heading", "heel", "stw"].flatMap((k) => s.boats.slice().sort((a, b) => a.id < b.id ? -1 : 1).map((b) => b[k]))]); if (app.log.length > 900) app.log.shift(); }; })()');
  /** A thumb goes down in the middle of the pad and moves: back on the stick is down the glass. */
  const thumb = async (p: Page) => { const c = await p.context().newCDPSession(p), r = (await p.locator('.hud .tiller').boundingBox())!, x = r.x + r.width / 2, y = r.y + r.height / 2, send = (type: 'touchStart' | 'touchMove' | 'touchEnd', at: { x: number; y: number }[]) => c.send('Input.dispatchTouchEvent', { type, touchPoints: at.map((q) => ({ ...q, id: 5 })) }); return { down: async (bank: number, pull: number) => { await send('touchStart', [{ x, y }]); await send('touchMove', [{ x: x + bank * r.width * 0.36, y: y + pull * r.height * 0.36 }]); }, up: () => send('touchEnd', []) }; };
  const full = async (p: Page) => { const r = (await p.locator('.slider[aria-label=Throttle] .rail').boundingBox())!; await p.touchscreen.tap(r.x + r.width / 2, r.y + 6); };
  for (const p of both) { await log(p); await full(p); } const hands = await Promise.all(both.map(thumb));
  ok('both are up', (await Promise.all(both.map((p) => soon(p, 'app.session.player.engine.airspeed * 1.944 > 57', 90000)))).every(Boolean) && (await Promise.all(hands.map((q) => q.down(0, 0.5))), (await Promise.all(both.map((p) => soon(p, 'app.session.boats.every((b) => b.engine.airborne && b.engine.agl > 25)', 60000)))).every(Boolean)), (await ev<number[]>(h, 'app.session.boats.map((b) => b.engine.agl)')).map((v) => `${v.toFixed(0)} m`).join(' and '));
  await shot(h, 'fly-phone'); await shot(g, 'fly-sideways'); await hands[1].up(); await hands[1].down(0.8, 0.2); await h.waitForTimeout(5000); await shot(g, 'fly-turn-sideways'); const l = await Promise.all(both.map((p) => ev<number[][]>(p, 'app.log.slice(-280)')));
  /** The same plane at the same moment on two screens, and the largest step in a picture that her speed does not explain. */
  let n = 0; const far: number[] = [], bank: number[] = []; let jump = 0, high = 0, fast = 0; for (const q of l[0]) { const i = l[1].findIndex((r) => r[0] >= q[0]); if (i < 1) continue; const A = l[1][i - 1], B = l[1][i], k = (q[0] - A[0]) / Math.max(1e-6, B[0] - A[0]), at = (j: number) => A[j] + (B[j] - A[j]) * k; n++; for (const o of [1, 2]) { far.push(Math.hypot(at(o) - q[o], at(o + 2) - q[o + 2], at(o + 4) - q[o + 4])); bank.push(Math.abs(Math.sin(at(o + 8) - q[o + 8])) * 57.3); high = Math.max(high, q[o + 2]); fast = Math.max(fast, q[o + 10] * 1.944); } }
  for (const m of l) for (let i = 1; i < m.length; i++) { const p = m[i - 1], q = m[i], dt = q[0] - p[0]; if (dt > 0 && dt < 0.2) for (const o of [1, 2]) jump = Math.max(jump, Math.hypot(q[o] - p[o], q[o + 2] - p[o + 2], q[o + 4] - p[o + 4]) - (Math.max(p[o + 10], q[o + 10]) + 3) * dt); }
  far.sort((x, y) => x - y); bank.sort((x, y) => x - y); const most = (q: number[]) => q[Math.floor(q.length * 0.95)] ?? 99; ok('each sees the other where she is, and how she banks', n > 40 && most(far) < 4 && most(bank) < 6, `95 % within ${most(far).toFixed(2)} m and ${most(bank).toFixed(1)} degrees, ${n} pictures, up to ${high.toFixed(0)} m and ${fast.toFixed(0)} kn`); ok('without jerks', jump < 1.5, `largest step ${jump.toFixed(2)} m`);

  // Beside the pilot: a second stick.
  for (const q of hands) await q.up(); await ev(h, 'app.quit()'); await g.waitForSelector('.menu.lobby'); for (let i = 0; i < 8 && !(await ev(g, '!!app.room.me.with')); i++) { await g.locator('.aboard button', { hasText: /With/ }).first().click({ timeout: 4000 }).catch(() => {}); await g.waitForTimeout(900); } await press(g, 'I am ready').catch(() => {});
  ok('one plane, two people', await go() && (await Promise.all(both.map((p) => ev(p, 'app.session.boats.length === 1 && app.session.company.mates.length === 2')))).every(Boolean), (await Promise.all(both.map((p) => ev<string>(p, 'app.session.company.station?.id ?? ""')))).join(' and ')); const pad = [await thumb(h), await thumb(g)];
  await full(h); await soon(h, 'app.session.player.engine.airspeed * 1.944 > 57', 90000); await pad[0].down(0, 0.5); ok('they take off', await soon(g, 'app.session.player.engine.airborne && app.session.player.engine.agl > 30', 60000)); await pad[0].up(); await shot(g, 'fly-aboard'); await h.waitForTimeout(1500);
  await pad[1].down(0.8, 0.1); ok('the friend beside the pilot banks her', await soon(h, 'app.session.player.heel > 0.25', 8000) && await soon(g, 'app.session.player.heel > 0.25', 3000), `${((await ev<number>(h, 'app.session.player.heel')) * 57.3).toFixed(0)} degrees`); await pad[1].up(); ok('and lets go', await soon(h, 'Math.abs(app.session.player.heel) < 0.08', 9000)); await shot(h, 'fly-pilot'); await close(h, g);
}
{ // Two motor gliders: off the same strip one behind the other, engines away, and then both friends in one.
  const { p: h, code } = await host(), g = await guest(code, '', [844, 390]), both = [h, g]; await soon(h, two); await soon(g, two); const press = (p: Page, name: string | RegExp) => p.getByRole('button', { name }).last().click();
  ok('no glider in a room set to race', !(await h.getByRole('button', { name: 'Motor Glider' }).count())); await press(h, 'Sail together'); await soon(g, 'app.room.rules.mode === "cruise"'); await press(h, 'Motor Glider'); ok('the host chooses the glider for all', await soon(g, 'app.room.rules.boat === "glider"')); await press(g, 'I am ready').catch(() => {});
  const go = async () => { await steady(h); await h.locator('.panel .primary', { hasText: /^Start/ }).click(); return (await Promise.all(both.map((p) => soon(p, 'app.sailing && app.session.t > 1.5 && !!app.session.flight', 25000)))).every(Boolean); }; ok('both stand on the airfield, one behind the other', await go() && (await Promise.all(both.map((p) => ev(p, `(() => { const [a, b] = app.session.boats, d = Math.hypot(a.x - b.x, a.z - b.z); return app.session.boats.length === 2 && d > 20 && d < 60 && app.session.player.engine.ready; })()`)))).every(Boolean));
  const full = async (p: Page) => { const r = (await p.locator('.slider[aria-label=Throttle] .rail').boundingBox())!; await p.touchscreen.tap(r.x + r.width / 2, r.y + 6); }, front = await ev(h, `(() => { const [a, b] = [app.session.player, app.session.boats.find((q) => q !== app.session.player)]; return (b.x - a.x) * Math.sin(a.heading) - (b.z - a.z) * Math.cos(a.heading) < 0; })()`), [first, then] = front ? [h, g] : [g, h];
  await full(first); await soon(first, 'app.session.player.engine.agl > 25', 90000); await full(then); ok('both are up', (await Promise.all(both.map((p) => soon(p, 'app.session.boats.every((b) => b.engine.airborne && b.engine.agl > 60)', 90000)))).every(Boolean), (await ev<number[]>(h, 'app.session.boats.map((b) => b.engine.agl)')).map((v) => `${v.toFixed(0)} m`).join(' and '));
  await shot(h, 'glide-phone'); await shot(g, 'glide-sideways'); const tool = (p: Page, name: RegExp) => p.locator('.btns .tool', { hasText: name }).tap(); await tool(h, /^Stop engine$/); await tool(h, /^Engine in$/); await tool(h, /^Wheel out$/);
  ok('the friend sees engine and wheel fold away', await soon(g, '(() => { const b = app.session.boats.find((q) => q !== app.session.player); return b.engine.out < 0.02 && b.engine.gear < 0.02; })()', 20000)); await shot(g, 'glide-folded');
  /** The same air for both: what lifts at one place and time lifts there on the other phone. */
  const lift = (p: Page) => ev<string>(p, `(() => { const e = app.session.env, t = e.t, l = []; e.setTime(400); for (let k = 0; k < 900; k++) l.push(e.thermal((k * 337) % 7000 - 3500, 500, (k * 911) % 7000 - 3500).up.toFixed(2)); e.setTime(t); return l.join(); })()`), [u, v] = await Promise.all(both.map(lift)), up = Math.max(...u.split(',').map(Number)); ok('the same air lifts both', u === v && up > 0.5, `${u === v ? 'equal' : 'different'}, strongest ${up.toFixed(1)} m/s`);

  await ev(h, 'app.quit()'); await g.waitForSelector('.menu.lobby'); for (let i = 0; i < 8 && !(await ev(g, '!!app.room.me.with')); i++) { await g.locator('.aboard button', { hasText: /With/ }).first().click({ timeout: 4000 }).catch(() => {}); await g.waitForTimeout(900); } await press(g, 'I am ready').catch(() => {});
  ok('one glider, two people', await go() && (await Promise.all(both.map((p) => ev(p, 'app.session.boats.length === 1 && app.session.company.mates.length === 2')))).every(Boolean), (await Promise.all(both.map((p) => ev<string>(p, 'app.session.company.station?.id ?? ""')))).join(' and '));
  await full(h); ok('they take off', await soon(g, 'app.session.player.engine.airborne && app.session.player.engine.agl > 60', 90000)); await shot(g, 'glide-aboard'); const c = await g.context().newCDPSession(g), r = (await g.locator('.hud .tiller').boundingBox())!, at = (x: number) => [{ x: r.x + r.width / 2 + x * r.width * 0.36, y: r.y + r.height / 2, id: 5 }];
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) }); await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(0.8) }); ok('the friend in the rear seat banks her', await soon(h, 'app.session.player.heel > 0.25', 9000)); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); ok('and lets go', await soon(h, 'Math.abs(app.session.player.heel) < 0.1', 9000));
  await tool(g, /^Stop engine$/); ok('and stops the engine for both', await soon(h, '!app.session.player.engine.runs && app.session.player.c.engine === 3', 5000)); await shot(h, 'glide-pilot'); await close(h, g);
}
{ // A mission in two halves: the host throws from the seaplane, the friend fishes in a Laser.
  const { p: h, code } = await host(), g = await guest(code), both = [h, g]; await soon(h, two); await soon(g, two); const press = (p: Page, name: string | RegExp) => p.getByRole('button', { name }).last().click(), mine = (p: Page, name: string) => p.locator('fieldset', { hasText: 'Your boat' }).getByRole('button', { name, exact: true }).click();
  await press(h, 'Sail together'); await press(h, 'Any boat'); await soon(g, 'app.room.rules.mode === "cruise" && app.room.rules.boat === null'); await mine(h, 'Seaplane'); await mine(g, 'Laser'); await press(g, 'I am ready').catch(() => {}); await soon(h, 'app.room.members.some((m) => m.boat === "laser")'); await h.locator('.panel .primary', { hasText: /^Start/ }).click();
  ok('one flies, one sails', (await Promise.all(both.map((p) => soon(p, 'app.sailing && app.session.t > 1.5 && app.session.boats.some((b) => b.spec.id === "seaplane") && app.session.boats.some((b) => b.spec.id === "laser")', 25000)))).every(Boolean));
  await together(h, g, ok, (p, n) => shot(p, `mission-${n}`)); await close(h, g);
}
ok('no page errors', !errors.length, [...new Set(errors)].slice(0, 3).join(' | '));
await browser.close(); await vite.close(); process.exit(failed ? 1 : 0);
