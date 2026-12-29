/** Browser test: menus, a solo race, exploring, capsize recovery and a two-player room over a local PeerJS broker. */
import { chromium, type Page } from 'playwright-core';
import { PeerServer } from 'peer';
import { createServer } from 'vite';
import { circuit, glide } from './flight.ts';
import { smuggle } from './smuggle.ts';

const PEER = 9123;
Object.assign(process.env, { VITE_PEER_HOST: 'localhost', VITE_PEER_PORT: String(PEER), VITE_PEER_PATH: '/', VITE_PEER_SECURE: 'false' });
PeerServer({ port: PEER, path: '/' });
const vite = await createServer({ server: { port: 5191, strictPort: true, host: 'localhost' }, logLevel: 'error' }); await vite.listen();
const url = 'http://localhost:5191/';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const errors: string[] = []; let failed = 0;
/** True as soon as the expression is; frames can be slow on a busy machine. */
const soon = (p: Page, e: string) => p.waitForFunction(e, null, { timeout: 15000 }).then(() => true, () => false);
const ok = (name: string, pass: boolean, info = '') => { console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${info ? `  (${info})` : ''}`); if (!pass) failed++; };
const open = async (path = '', phone = false) => {
  const ctx = await browser.newContext(phone ? { locale: 'en-US', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { locale: 'en-US', viewport: { width: 1100, height: 720 } }), p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await p.goto(url + path); await p.waitForFunction('window.app'); return p;
};
const ev = <T>(p: Page, code: string) => p.evaluate(code) as Promise<T>;
const click = (p: Page, name: string | RegExp) => p.getByRole('button', { name }).first().click();
/** Advance the simulation without waiting for real time. */
/** The active profile as stored on disk. */
const STORED = `(() => { const d = JSON.parse(localStorage['windward.profiles.v2']); return d.list.find((p) => p.id === d.active); })()`;
const skip = (p: Page, s: number) => ev(p, `for (let i = 0; i < ${s * 120}; i++) app.session.fixed()`);

try {
  const a = await open('', true);
  await click(a, 'Feedback'); ok('empty feedback cannot be sent', await a.getByRole('button', { name: 'Continue on GitHub' }).isDisabled());
  await a.locator('textarea').fill('Sheet jams & sail # flaps\nSecond line');
  await ev(a, 'window.open = (u) => { window.sent = u; return null; }'); await click(a, 'Continue on GitHub');
  const sent = new URL(await ev<string>(a, 'window.sent'));
  ok('feedback becomes a filled-in GitHub issue', sent.origin + sent.pathname === 'https://github.com/RockoLulu/windward/issues/new' && sent.searchParams.get('title') === 'Problem: Sheet jams & sail # flaps' && /Second line\n\n---\n- Version: \w{7}/.test(sent.searchParams.get('body')!), sent.searchParams.get('title')!);
  await click(a, 'Back');
  await click(a, /^Match race/); const data = () => a.locator('.specs').innerText().then((q) => q.replace(/\s+/g, ' ')), first = await data(); await click(a, 'Swan 60'); const swan = await data(); await click(a, 'Laser');
  ok('boat data follow the boat chosen', /Top speed 12 kn Draught 0\.9 m/.test(first) && /Top speed 17 kn Draught 3\.8 m/.test(swan) && (await data()) === first, swan);
  await click(a, 'Triangle'); await click(a, 'Go to the start');
  ok('solo race starts', await ev(a, 'app.session.race.racers.length === 2 && !app.hud.root.hidden'));
  // Steer with the touch pad.
  const pad = (await a.locator('.tiller').boundingBox())!, h0 = await ev<number>(a, 'app.session.player.heading');
  await a.mouse.move(pad.x + pad.width / 2, pad.y + 40); await a.mouse.down(); await a.mouse.move(pad.x + pad.width * 0.85, pad.y + 40, { steps: 4 }); await a.waitForTimeout(1200);
  const steer = await ev<number>(a, 'app.session.steer'); await a.mouse.up(); await a.waitForTimeout(600);
  const turn = await ev<number>(a, `((app.session.player.heading - ${h0} + 9.4248) % 6.2832) - 3.1416`);
  ok('tiller pad turns to starboard', steer > 0.5 && turn > 0.05, `steer ${steer.toFixed(2)}, turned ${(turn * 57.3).toFixed(0)}°`);
  ok('tiller centres on release', Math.abs(await ev<number>(a, 'app.session.steer')) < 0.01);
  // Buttons come and go near a harbour and as sails are lowered; a resting hand must not notice.
  await a.mouse.move(pad.x + pad.width / 2, pad.y + 40); await a.mouse.down(); await a.mouse.move(pad.x + pad.width * 0.75, pad.y + 40, { steps: 3 }); await a.waitForTimeout(150); const held = await ev<number>(a, 'app.session.steer');
  await ev(a, 'app.session.player.stow = true'); await a.waitForTimeout(150); const kept = await ev<number>(a, 'app.session.steer'); await ev(a, 'app.session.player.stow = false'); await a.waitForTimeout(100); await a.mouse.up(); await a.waitForTimeout(100);
  ok('helm stays put under a resting finger', held > 0.4 && Math.abs(kept - held) < 0.01, `${held.toFixed(2)} and ${kept.toFixed(2)}`);
  // A thumb that rolls loses contact for a moment; taking over from the autopilot starts where the helm stands.
  await a.waitForTimeout(500); await a.mouse.move(pad.x + pad.width / 2, pad.y + 40); await a.mouse.down(); await a.mouse.move(pad.x + pad.width * 0.75, pad.y + 40, { steps: 3 }); await a.waitForTimeout(150);
  const slip = await ev<number[]>(a, `new Promise((done) => { const e = document.querySelector('.tiller'), b = e.getBoundingClientRect(), x = b.x + b.width * 0.75, fire = (t, id) => e.dispatchEvent(new PointerEvent(t, { pointerId: id, clientX: x, clientY: b.y + 40, bubbles: true })), was = app.session.steer; let low = 9; const look = () => { low = Math.min(low, app.session.steer); if (low < 9) requestAnimationFrame(look); }; look(); fire('pointerup', app.hud.padId); setTimeout(() => done([was, low]), 60); })`); await a.mouse.up(); await a.waitForTimeout(600);
  ok('helm waits out a short loss of contact', slip[0] > 0.4 && Math.abs(slip[0] - slip[1]) < 0.01, slip.map((v) => v.toFixed(2)).join(' and '));
  // Safari numbers contacts from anywhere, also below zero.
  const below = await ev<number[]>(a, `new Promise((done) => { const e = document.querySelector('.tiller'), b = e.getBoundingClientRect(), fire = (t, x) => e.dispatchEvent(new PointerEvent(t, { pointerId: -114199814, clientX: b.x + b.width * x, clientY: b.y + 40, bubbles: true })); e.setPointerCapture = () => {}; fire('pointerdown', 0.5); fire('pointermove', 0.75); setTimeout(() => { const was = app.session.steer; setTimeout(() => { const now = app.session.steer; fire('pointerup', 0.75); delete e.setPointerCapture; done([was, now]); }, 500); }, 60); })`); await a.waitForTimeout(600);
  ok('helm holds with a contact numbered below zero', below[0] > 0.4 && Math.abs(below[0] - below[1]) < 0.01, below.map((v) => v.toFixed(2)).join(' and '));
  await ev(a, 'app.session.hold = app.session.player.heading + 1.2'); await a.waitForTimeout(200); const auto = await ev<number>(a, 'app.session.steer'); await a.mouse.down(); await a.waitForTimeout(60); const mine = await ev<number>(a, 'app.session.steer'); await a.mouse.up(); await a.waitForTimeout(600);
  ok('helm is taken over where the autopilot had it', auto > 0.3 && Math.abs(auto - mine) < 0.15, `${auto.toFixed(2)} and ${mine.toFixed(2)}`);
  // With the real rudder the same push on a tiller turns the boat to port; a wheel still turns her to starboard.
  await click(a, 'Menu'); await click(a, /^Settings/); await click(a, 'Real rudder'); ok('real rudder is saved', (await ev<string>(a, `${STORED}.settings.steering`)) === 'real'); await ev(a, 'app.resume()');
  const push = async () => { const h1 = await ev<number>(a, 'app.session.player.heading'); await a.mouse.move(pad.x + pad.width / 2, pad.y + 40); await a.mouse.down(); await a.mouse.move(pad.x + pad.width * 0.85, pad.y + 40, { steps: 4 }); await a.waitForTimeout(1200); const s1 = await ev<number>(a, 'app.session.steer'), knob = (await a.locator('.knob').boundingBox())!; if (process.env.SHOTS) await a.screenshot({ path: `${process.env.SHOTS}/helm-${s1 < 0 ? 'tiller' : 'wheel'}.png` }); await a.mouse.up(); await a.waitForTimeout(200); return { s1, right: knob.x + knob.width / 2 > pad.x + pad.width * 0.6, turn: await ev<number>(a, `((app.session.player.heading - ${h1} + 9.4248) % 6.2832) - 3.1416`) }; };
  // The steps above leave her turning, or without way: begin from a steady reach.
  await ev(a, `(() => { const s = app.session, b = s.player; s.hold = null; b.place(b.x, b.z, s.env.meanFrom + 1.6, 2.5); b.y += s.env.waves.height(b.x, b.z, 1, 1); })()`); await a.waitForTimeout(500);
  const t = await push(); ok('tiller pushed right turns the boat to port', t.s1 < -0.5 && t.right && t.turn < -0.03, `steer ${t.s1.toFixed(2)}, turned ${(t.turn * 57.3).toFixed(0)}°, ${await ev<string>(a, 'app.session.player.stw.toFixed(1)')} m/s`);
  await ev(a, `app.profile.settings.steering = 'simple'; app.applySettings()`);
  const rail = (await a.locator('.slider[aria-label=Sheet]').locator('.rail').boundingBox())!;
  await a.mouse.click(rail.x + 20, rail.y + rail.height - 8); ok('sheet slider pulls in', (await ev<number>(a, 'app.session.player.c.sheet')) < 0.1);
  await a.mouse.click(rail.x + 20, rail.y + 8); ok('sheet slider eases', (await ev<number>(a, 'app.session.player.c.sheet')) > 0.9);
  const br = (await a.locator('.slider[aria-label=Board]').locator('.rail').boundingBox())!;
  await a.mouse.click(br.x + 20, br.y + 8); await skip(a, 3); ok('daggerboard lifts', (await ev<number>(a, 'app.session.player.board')) > 0.9);
  // The race guide is an option, and the chart shows the way without it.
  const arrows = 'app.view.course.way.mesh', saved = () => ev<boolean>(a, `${STORED}.settings.guide`); ok('race guide is off at first', !(await ev<boolean>(a, `app.profile.settings.guide || ${arrows}.visible`)) && !(await a.locator('.nav').isVisible()));
  await click(a, 'Guide'); ok('race guide shows arrows and what to do', (await soon(a, `${arrows}.visible && ${arrows}.count > 5`)) && /\d+ m|now/.test(await a.locator('.nav').innerText()) && (await saved()), (await a.locator('.nav').innerText()).replace(/\n/g, ', '));
  await a.keyboard.press('l'); ok('race guide switches off', (await soon(a, `!${arrows}.visible && document.querySelector('.nav').hidden`)) && !(await saved()));
  await a.locator('.mini').click(); ok('chart shows the way round the course', (await a.locator('.bigchart').isVisible()) && /^Next is the start line.*Then the windward mark\.$/.test(await a.locator('.menu.chart .note').innerText()) && (await ev<boolean>(a, 'app.session.guide.path.length > 4')), await a.locator('.menu.chart .note').innerText());
  await a.keyboard.press('Escape');
  // Let an AI sail the player's boat round the course.
  const done = await ev<{ place: number; t: number | null }>(a, `(async () => { const s = app.session, { Skipper } = await import('/src/sim/ai.ts'); s.me.ai = true; const k = new Skipper(s.me, s.race, 'olympic', 5); s.player.c.board = 0; s.skippers.push(k);
    const f = Object.getOwnPropertyDescriptor(s, 'steer'); Object.defineProperty(s, 'steer', { get: () => s.player.c.steer, set() {}, configurable: true });
    for (let i = 0; i < 120 * 1500 && s.me.finish === null; i++) s.fixed(); return { place: s.place, t: s.me.finish }; })()`);
  ok('race can be finished', done.t !== null, `place ${done.place}, ${done.t?.toFixed(0)} s`);
  await a.waitForSelector('.menu.results', { timeout: 8000 }); ok('results pay out', (await ev<number>(a, 'app.profile.credits')) > 400);
  await click(a, 'Done');
  // The trainer is a choice for races on one's own, with or without opponents.
  await click(a, /^Match race/); const box = a.locator('label.toggle', { hasText: /^Trainer/ }); ok('trainer is off at first and nobody sails alone without it', !(await box.locator('input').isChecked()) && !(await a.getByRole('button', { name: 'None', exact: true }).count()));
  await box.click(); await click(a, 'None'); await click(a, 'Go to the start'); const purse = await ev<number>(a, 'app.profile.credits');
  ok('trainer finds the way', (await soon(a, 'app.session.tutor.state === "ready" && app.session.tutor.lesson && app.view.course.best.root.visible')) && (await ev<boolean>(a, 'app.session.race.racers.length === 1 && !app.view.course.way.mesh.visible')) && (await a.locator('.pace').isVisible()) && !(await a.getByRole('button', { name: 'Guide' }).isVisible()), (await a.locator('.pace').innerText()).replace(/\n/g, ', '));
  const run = await ev<{ t: number | null; lost: number[] }>(a, `(async () => { const s = app.session, { vecBearing } = await import('/src/sim/math.ts'), lost = []; app.view.adapt = () => {}; s.player.c.autoTrim = true;
    for (let i = 0; i < 700 * 120 && s.me.finish === null; i++) { if (i % 24 === 0) { s.navigate(0.2); const g = s.guide, p = s.player; s.hold = g ? vecBearing(g.aim.x - p.x, g.aim.z - p.z) : null; if (i % 1200 === 0) lost.push(s.tutor.lesson?.lost ?? 0); while (s.tutor.waiting) await new Promise((r) => setTimeout(r, 5)); s.me.penalty = 0; } s.fixed(); } return { t: s.me.finish, lost }; })()`);
  ok('following the line finishes the race', run.t !== null && run.lost.some((n) => n > 0), `${run.t?.toFixed(0)} s, ${run.lost[run.lost.length - 1]?.toFixed(0)} s lost`);
  await a.waitForSelector('.menu.results table.splits', { timeout: 8000 }); ok('results show the legs and pay nothing', (await a.locator('.splits tbody tr').count()) === (await ev<number>(a, 'app.session.race.course.legs.length')) + 3 && (await ev<number>(a, 'app.profile.credits')) === purse, (await a.locator('.splits').innerText()).replace(/\s+/g, ' '));
  await click(a, 'Done'); await click(a, /^Boats and upgrades/);
  const before = await ev<number>(a, 'app.profile.credits'); await a.locator('.up button:not([disabled])').first().click();
  ok('upgrade bought and saved', (await ev<number>(a, 'app.profile.credits')) < before && (await ev<boolean>(a, `Object.values(${STORED}.upgrades.laser).some((v) => v === 1)`)));
  await click(a, 'Back'); await click(a, /^Explore/); await click(a, 'Cast off'); await click(a, 'No'); await skip(a, 5);
  // Keep screen on: held while sailing, switched off from the pause menu, saved.
  ok('screen is held while sailing', await soon(a, `app.awake.state !== 'off' && app.awake.state !== 'waiting'`), await ev(a, 'app.awake.state'));
  await click(a, 'Menu'); await click(a, /^Keep screen on: on/); ok('screen lock switches off from the pause menu', (await a.getByRole('button', { name: /^Keep screen on: off/ }).count()) === 1 && (await ev<string>(a, 'app.awake.state')) === 'off' && !(await ev<boolean>(a, `${STORED}.settings.keepAwake`)));
  await click(a, /^Keep screen on: off/); ok('and on again', (await ev<boolean>(a, `${STORED}.settings.keepAwake`)) && (await soon(a, `app.awake.state !== 'off'`))); await ev(a, 'app.resume()');
  ok('explore starts with traffic', await ev(a, 'app.session.cruisers.length === (app.view.high ? 6 : 4) && app.session.boats.length === app.session.cruisers.length + 1 && app.session.cfg.mode === "cruise"'), await ev(a, 'app.session.cruisers.length + " computer boats, " + app.session.boats.length + " in all"'));
  await ev(a, '(() => { const s = app.session, p = s.player, h = p.heading; s.waypoint = { x: p.x + Math.sin(h) * 600, z: p.z - Math.cos(h) * 600 }; app.view.yaw = 0; })()'); await a.waitForTimeout(400);
  ok('waypoint shows an arrow and a pin', (await a.locator('.nav').isVisible()) && /^(5|6)\d0 m$/.test(await a.locator('.nav b').innerText()) && !(await ev<boolean>(a, 'document.querySelector(".pin").hidden')), await a.locator('.nav').innerText());
  await ev(a, '(() => { const s = app.session; s.waypoint = { x: s.player.x + 8, z: s.player.z }; })()'); ok('waypoint clears on arrival', await soon(a, 'app.session.waypoint === null && document.querySelector(".nav").hidden'));
  await ev(a, `(() => { const p = app.session.player; const t = [...app.view.world.treasures.values()][0].position; p.x = t.x; p.z = t.z; })()`); 
  ok('barrel gives credits', await soon(a, 'app.profile.found.length >= 1'));
  // Capsize, then nothing but taps where a thumb finds the large button. The Laser starts with the sheet in and the board up, so every step has to be done.
  const right = async (name: string, w: number, h: number) => {
    await a.setViewportSize({ width: w, height: h });
    await ev(a, `(() => { const p = app.session.player, h = Math.sin(0.9), c = Math.cos(0.9); p.qx = h; p.qy = 0; p.qz = 0; p.qw = c; p.c.autoTrim = false; p.c.sheet = 0.2; if (p.spec.board.travel) p.c.board = p.board = 1; })()`); await skip(a, 0.2);
    const cap = await ev<boolean>(a, 'app.session.player.capsized'), go = a.locator('.capsize button'), seen = await go.waitFor({ timeout: 8000 }).then(() => true, () => false), bare = !(await a.locator('.tiller').isVisible()) && !(await a.locator('.slider[aria-label=Sheet]').isVisible());
    let small = 999, hidden = 0, last = ''; const words: string[] = [], t0 = await ev<number>(a, 'app.session.env.t');
    for (let i = 0; seen && i < 90 && (await ev<boolean>(a, 'app.session.player.capsized')); i++) {
      const q = await go.boundingBox(), text = await go.innerText().catch(() => ''); if (!q) break; if (text !== last) words.push(last = text); small = Math.min(small, q.width, q.height);
      if (!(await a.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.capsize button'), [q.x + q.width / 2, q.y + q.height / 2]))) hidden++;
      await a.touchscreen.tap(q.x + q.width / 2, q.y + q.height / 2); await skip(a, 0.5); if (process.env.SHOTS && i === 22) await a.screenshot({ path: `${process.env.SHOTS}/e2e-righting-${w}.png` });
    }
    const up = !(await ev<boolean>(a, 'app.session.player.capsized')), secs = (await ev<number>(a, 'app.session.env.t')) - t0; await skip(a, 8);
    ok(`${name} capsized and righted by touch`, cap && seen && bare && up && small >= 56 && !hidden && !(await ev<boolean>(a, 'app.session.player.capsized')) && (await soon(a, `document.querySelector('.capsize').hidden && !document.querySelector('.tiller').hidden`)), `${up ? `up after ${secs.toFixed(0)} s` : 'still down'}, button at least ${small.toFixed(0)} px, covered ${hidden} times: ${words.join(', ')}`);
  };
  await right('Laser', 390, 844);
  for (const [name, w, h] of [['Moth', 390, 844], ['49er', 844, 390]] as const) { await ev(a, 'app.quit()'); await click(a, /^Explore/); await click(a, name); await click(a, 'Cast off'); await skip(a, 3); await right(name, w, h); }
  await a.setViewportSize({ width: 390, height: 844 });
  // Bring a J/70 to a pontoon under engine, moor, look at the harbour page, change the hour, cast off.
  await ev(a, `app.quit()`); await click(a, /^Explore/); await click(a, 'J/70'); await click(a, 'Cast off'); await skip(a, 1);
  const berth = await ev<number>(a, `(async () => { const P = await import('/src/sim/ports.ts'), s = app.session, p = s.player, d = s.dock; d.update(0); await new Promise((r) => setTimeout(r, 300)); const q = d.free.find((b) => b.kind === 'quay'), f = [Math.sin(q.h), -Math.cos(q.h)];
    p.place(q.x + q.nx * 3 - f[0] * 26, q.z + q.nz * 3 - f[1] * 26, q.h, 1); p.stow = true; p.furl = 1; s.hold = q.h; return q.id; })()`);
  await a.keyboard.press('n'); ok('engine starts slow ahead', (await ev<number>(a, 'app.session.player.c.motor')) === 0.35);
  const by = await ev<number>(a, `(async () => { const { berthOf } = await import('/src/sim/ports.ts'), s = app.session, p = s.player, q = berthOf(${berth}), to = () => (q.x - p.x) * Math.sin(q.h) - (q.z - p.z) * Math.cos(q.h); for (let i = 0; i < 120 * 90; i++) { p.c.motor = to() > 6 ? 0.35 : p.stw > 0.35 ? -0.6 : to() > 1 ? 0.35 : 0; s.fixed(); if (to() < 1.5 && p.stw < 0.6) break; } p.c.motor = 0; return to(); })()`);
  ok('she can be stopped beside the berth', Math.abs(by) < 3 && (await soon(a, 'app.session.dock.offer === ' + berth)), `${by.toFixed(1)} m off`);
  await click(a, 'Moor'); await skip(a, 5); ok('made fast with sails down', await ev(a, `app.session.dock.tie.id === ${berth} && app.session.player.furl > 0.9`)); if (process.env.SHOTS) await a.screenshot({ path: `${process.env.SHOTS}/e2e-moored.png` });
  const same = () => ev<boolean>(a, `(async () => { const { berthOf } = await import('/src/sim/ports.ts'), q = berthOf(${berth}), p = app.session.player; return app.session.dock.tie?.id === ${berth} && Math.hypot(p.x - q.x, p.z - q.z) < 8; })()`);
  await click(a, 'Harbour'); ok('harbour page opens beside the moored boat', (await a.locator('.menu.harbour').isVisible()) && (await same()) && (await ev<boolean>(a, 'app.session.paused')));
  await click(a, 'Evening'); ok('the hour changes in the same berth', Math.abs((await ev<number>(a, 'app.session.env.hour')) - 19.5) < 0.1 && (await same()));
  await click(a, 'Boats and upgrades'); await click(a, 'Back'); ok('back from the boats she lies in the same berth', await same()); await click(a, 'Back on board'); ok('and the world goes on', (await ev<boolean>(a, '!app.session.paused')) && (await same()));
  await click(a, 'Cast off'); await skip(a, 8); ok('cast off with sails up', await ev(a, 'app.session.dock.tie === null && app.session.player.furl < 0.1'));
  await a.locator('.mini').click(); ok('chart opens', await a.locator('.bigchart').isVisible()); await a.mouse.click(200, 400); await a.waitForTimeout(100); ok('waypoint set', await ev(a, '!!app.session.waypoint'));
  await a.keyboard.press('Escape'); ok('chart closes', await ev(a, '!app.menus.page && !app.session.paused')); await a.context().close();

  // The seaplane: chosen in the menus, flown with one finger on the stick, and nothing for a race.
  const f = await open('', true); await click(f, /^Fleet race/); ok('no aircraft in a race', (await f.getByRole('button', { name: /Seaplane|Motor Glider/ }).count()) === 0 && (await f.getByRole('button', { name: 'Laser' }).count()) > 0); await click(f, 'Back');
  await click(f, /^Explore/); await click(f, /^Seaplane/); await click(f, 'Cast off'); await click(f, 'No'); await skip(f, 2);
  ok('the seaplane begins on water with room to take off', await ev(f, `(async () => { const { runway } = await import('/src/sim/airfield.ts'), s = app.session, p = s.player, r = runway(s.env.map, p.x, p.z, s.env.meanFrom, s.env.now.wind); return !!s.flight && Math.hypot(r.x - p.x, r.z - p.z) < 120 && r.run >= 900; })()`));
  ok('stick, throttle, flaps and horizon', (await f.locator('.tiller').isVisible()) && (await f.locator('.slider[aria-label=Throttle]').isVisible()) && (await f.locator('.btns .tool', { hasText: 'Flaps' }).isVisible()) && !(await f.locator('.pedals').isVisible()) && /Climb/.test(await f.locator('.inst').innerText()), (await f.locator('.inst').innerText()).replace(/\s+/g, ' '));
  const fly = await circuit(f, async (n) => { if (process.env.SHOTS) await f.screenshot({ path: `${process.env.SHOTS}/e2e-flight-${n}.png` }); });
  ok('take-off by touch', fly.off > 8 && fly.off < 45, `${fly.off.toFixed(0)} s after full throttle`); ok('a circuit', fly.turned > 5 && fly.high > 120 && fly.high < 260 && fly.fast < 135, `${(fly.turned * 57.3).toFixed(0)} degrees turned, up to ${fly.high.toFixed(0)} m, ${fly.fast.toFixed(0)} kn and ${(fly.bank * 57.3).toFixed(0)} degrees of bank`);
  ok('and a landing', !fly.end && fly.down > 0 && fly.left < 8 && !(await ev(f, 'app.session.player.capsized')), fly.end || `${fly.far.toFixed(0)} m past the point, after ${fly.flown.toFixed(0)} s in the air: ${fly.steps.join(', ')}`);
  // A dive into the sea is told in one line, and she lies on open water again.
  await ev(f, '(() => { const p = app.session.player; p.y = 7; p.vy = -25; p.vx = Math.sin(p.heading) * 40; p.vz = -Math.cos(p.heading) * 40; p.engine.wet = 0; p.sub = 0; p.c.stick = -1; app.session.stick = -1; })()'); await skip(f, 2); const hit = await ev<string>(f, 'app.session.player.engine.mishap'), said = await f.locator('.toasts').innerText(); await ev(f, 'app.session.stick = 0'); await skip(f, 8);
  ok('a crash ends on the water again', !!hit && said.length > 10 && (await ev<boolean>(f, `(() => { const s = app.session, p = s.player; return !p.engine.mishap && !p.capsized && p.sog < 3 && s.env.map.heightAt(p.x, p.z) < -1; })()`)), `${hit}: ${said.replace(/\s+/g, ' ')}`); await f.context().close();

  // The racing seaplane: no flaps, hot water, a long run by touch, and the three kilometres against the clock.
  const z = await open('', true); await click(z, /^Explore/); await click(z, /^Racing Seaplane/); await click(z, 'Cast off'); await click(z, 'No'); await skip(z, 2);
  ok('the racing seaplane begins with room for her long run, and has no flaps', await ev<boolean>(z, `(async () => { const { runway, LONG_RUN } = await import('/src/sim/airfield.ts'), s = app.session, p = s.player, r = runway(s.env.map, p.x, p.z, s.env.meanFrom, s.env.now.wind, 4200, LONG_RUN); return !!r && Math.hypot(r.x - p.x, r.z - p.z) < 250 && r.run >= LONG_RUN; })()`) && !(await z.locator('.btns .tool', { hasText: 'Flaps' }).isVisible()) && /Coolant/.test(await z.locator('.inst').innerText()), (await z.locator('.inst').innerText()).replace(/\s+/g, ' '));
  { const r = (await z.locator('.slider[aria-label=Throttle] .rail').boundingBox())!, q0 = (await z.locator('.hud .tiller').boundingBox())!, c = await z.context().newCDPSession(z), x = q0.x + q0.width / 2, y = q0.y + q0.height / 2, touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at: number[][]) => c.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y]) => ({ x, y, id: 7 })) });
    interface Run { kn: number; agl: number; m: number; end: string; coach: string; at: string } await ev(z, `(() => { const p = app.session.player; window.from = [p.x, p.z, p.heading]; })()`); const look = () => ev<Run>(z, `(() => { const s = app.session, p = s.player, E = p.engine, [x, z, h] = window.from; return { kn: E.airspeed * 1.944, agl: E.agl, m: Math.hypot(p.x - x, p.z - z), end: E.mishap || (p.capsized ? 'capsized' : p.aground ? 'aground' : ''), coach: s.coach, at: 'seed ' + s.cfg.env.seed + ', from ' + x.toFixed(0) + ' ' + z.toFixed(0) + ' heading ' + (h * 57.3).toFixed(0) + ', now ' + p.x.toFixed(0) + ' ' + p.z.toFixed(0) + ' heading ' + (p.heading * 57.3).toFixed(0) + ', wind ' + (p.wind.speed * 1.944).toFixed(0) + ' kn from ' + (p.wind.from * 57.3).toFixed(0) + ', throttle ' + p.c.motor.toFixed(2) }; })()`);
    await z.touchscreen.tap(r.x + r.width / 2, r.y + 6); let t = 0, on = false, top = 0, q = await look(); for (; t < 70 && q.agl < 15 && !q.end; t++) { if (!on && q.kn > 104) { on = true; await touch('touchStart', [[x, y]]); await touch('touchMove', [[x, y + q0.height * 0.13]]); } await skip(z, 1); q = await look(); top = Math.max(top, q.kn); } if (on) await touch('touchEnd', []);
    ok('she takes off by touch', t > 20 && t < 60 && q.agl >= 15 && !q.end, `${t} s, ${q.end || (q.agl >= 15 ? 'flying' : 'still on the water')}, ${q.kn.toFixed(0)} kn, at most ${top.toFixed(0)}, ${q.m.toFixed(0)} m from the start, ${q.agl.toFixed(0)} m up, ${q.at}${q.coach ? `: ${q.coach}` : ''}`); }
  await click(z, 'Menu'); await click(z, /^3 km speed course/); ok('the record of 1934 stands in her list', /709|382[.,]9/.test(await z.locator('.bests').innerText()), (await z.locator('.bests').innerText()).replace(/\s+/g, ' ')); await click(z, /^Speed course: off/); ok('the course stands, and the game goes on', await ev<boolean>(z, 'app.session.trial.on && !app.session.paused && !!app.session.waypoint') && await soon(z, `!document.querySelector('.trial').hidden`));
  // Both ways from a flying start: turning round between them is what the tests of the flight are for.
  // Hold flies her: no picture is drawn while these steps run, so the stick would stay where the thumb had it a moment ago.
  for (const way of [1, -1]) { await ev(z, `(() => { const s = app.session, p = s.player, K = s.trial.keeper, S = K.strip, h = S.h + (${way} < 0 ? Math.PI : 0), E = p.engine; p.place(S.x - Math.sin(h) * 1850, S.z + Math.cos(h) * 1850, h, 190); p.y = 45 + p.cg0y; Object.assign(E, { wet: 0, aloft: 1, lifted: 1, lever: 1, w: 340, trimmed: -0.18 }); p.sub = 0; p.c.motor = 1; const last = K.last; s.trial.fixed(1 / 60); K.last = last; K.low = -99; s.hold = h; for (let i = 0; i < 120 * 19; i++) { E.level = 45 + p.cg0y; s.fixed(); } s.hold = null; })()`); }
  const best = await ev<{ v: number; a: number; b: number; up: boolean }[]>(z, 'app.profile.speeds.racer ?? []'); ok('both ways give a mean, and it is kept', best.length === 1 && best[0].v * 3.6 > 640 && best[0].v * 3.6 < 725 && !best[0].up && (await ev<string>(z, `localStorage['windward.profiles.v2'] ?? ''`)).includes('"speeds"'), best.map((q) => `${(q.a * 3.6).toFixed(0)} and ${(q.b * 3.6).toFixed(0)} km/h`).join()); if (process.env.SHOTS) await z.screenshot({ path: `${process.env.SHOTS}/e2e-course.png` }); await z.context().close();

  // The motor glider: from the grass of an airfield, up with the engine, round without it and down again.
  const m = await open('', true); await click(m, /^Explore/); await click(m, 'Motor Glider'); /* A gale is for the tests without a browser. */ await click(m, 'Fair breeze'); await click(m, 'To the airfield'); await click(m, 'No'); await skip(m, 2);
  ok('the motor glider begins on an airfield, engine running', await ev<boolean>(m, 'app.session.player.engine.ready && app.session.player.engine.runs && !app.session.player.engine.mishap') && await soon(m, `/airfield$/.test(document.querySelector('.dockbar').innerText.trim())`), (await m.locator('.dockbar').innerText()).trim());
  const air = await glide(m, async (n) => { if (process.env.SHOTS) await m.screenshot({ path: `${process.env.SHOTS}/e2e-glide-${n}.png` }); });
  ok('she takes off by touch', air.off > 6 && air.off < 25 && air.run < 350, `${air.off.toFixed(0)} s, ${air.run.toFixed(0)} m of grass`); ok('engine and wheel fold away, and she glides', air.folded && air.wheel && air.high > 250 && air.glided > 60, `from ${air.high.toFixed(0)} m, ${air.glided.toFixed(0)} s without the engine`);
  ok('and lands where she came from', !air.end && air.down > 0 && air.ready && air.aside < 20 && air.brakes > 0.5, air.end ? `${air.end} in ${air.steps.at(-1)}` : `${air.aside.toFixed(0)} m beside the middle, ${air.ready ? 'on' : 'off'} the field: ${air.steps.join(', ')}`);
  // Out in a meadow, or here on the water, the flight is over, and one tap takes her back.
  await ev(m, '(() => { const p = app.session.player; p.place(0, 0, app.session.env.meanFrom, 20); p.y = 3; p.c.flaps = 0; p.engine.wet = 0; p.engine.aloft = 1; app.session.steer = app.session.stick = 0; })()'); await skip(m, 40); const lies = await soon(m, `/Back to the airfield/.test(document.querySelector('.dockbar').innerText)`); if (process.env.SHOTS) await m.screenshot({ path: `${process.env.SHOTS}/e2e-glide-out.png` });
  if (lies) await click(m, 'Back to the airfield'); await skip(m, 1); ok('landed out, one tap takes her back to the airfield', lies && await ev(m, 'app.session.player.engine.ready && !app.session.player.engine.mishap'), await ev<string>(m, 'app.session.player.engine.mishap')); await m.context().close();

  // German: the browser's language is the default, the choice can be changed in a game and is remembered, and English stays as it was.
  const dctx = await browser.newContext({ locale: 'de-DE', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }), de = await dctx.newPage();
  de.on('pageerror', (e) => errors.push(e.message)); await de.goto(url); await de.waitForFunction('window.app');
  ok('a German browser starts in German', (await de.getByRole('button', { name: /^Regatta/ }).count()) === 1 && (await ev<string>(de, 'document.documentElement.lang')) === 'de' && !(await ev<string>(de, `localStorage['windward.profiles.v2'] ?? ''`)).includes('"lang"'));
  await click(de, /^Einstellungen/); await click(de, 'English'); ok('English can be chosen and is kept', (await de.getByRole('button', { name: /^Fleet race/ }).count()) === 0 && (await ev<string>(de, `${STORED}.settings.lang`)) === 'en' && (await ev<string>(de, 'document.documentElement.lang')) === 'en');
  await click(de, 'Back'); ok('the menu is English again', (await de.getByRole('button', { name: /^Fleet race/ }).count()) === 1); await dctx.close();
  const g = await open('', true); await click(g, /^Match race/); await click(g, 'Go to the start'); await skip(g, 3);
  await click(g, 'Menu'); await click(g, /^Settings/); await click(g, 'Deutsch');
  ok('switching to German works during a race', (await g.getByRole('heading', { name: 'Einstellungen' }).count()) === 1 && (await ev<string>(g, 'document.documentElement.lang')) === 'de' && (await ev<string>(g, `${STORED}.settings.lang`)) === 'de');
  await click(g, 'Zurück'); await click(g, 'Weitersegeln'); await skip(g, 1);
  ok('the controls on the water are German', (await g.locator('.slider[aria-label=Schot]').count()) === 1 && (await g.locator('.slider[aria-label=Sheet]').count()) === 0 && /Schwert|Kiel/.test(await g.locator('.slider').nth(1).getAttribute('aria-label') ?? ''));
  await click(g, 'Menü'); await click(g, /^Einstellungen/); await click(g, 'English'); await click(g, 'Back'); await click(g, 'Keep sailing'); await skip(g, 1);
  ok('and English again without a reload', (await g.locator('.slider[aria-label=Sheet]').count()) === 1 && (await ev<string>(g, 'document.documentElement.lang')) === 'en'); await g.context().close();

  // The coach's RIB: engine instead of sails.
  const rb = await open('', true);
  await click(rb, /^Explore/); await click(rb, /^Coach RIB/); await click(rb, 'Cast off'); await click(rb, 'No'); await skip(rb, 2);
  ok('throttle takes the place of the sheet', (await rb.locator('.slider[aria-label=Throttle]').isVisible()) && !(await rb.locator('.slider[aria-label=Sheet]').isVisible()) && (await ev<number>(rb, 'Math.abs(app.session.player.engine.lever)')) < 0.01);
  const th = (await rb.locator('.slider[aria-label=Throttle]').locator('.rail').boundingBox())!; await rb.mouse.click(th.x + 20, th.y + 6); const full = await ev<number>(rb, 'app.session.player.c.motor');
  // Open water ahead, so that nothing but the engine decides.
  await ev(rb, '(() => { const p = app.session.player; p.x = 0; p.z = 0; })()'); await skip(rb, 14); const kn = await ev<number>(rb, 'app.session.player.stw * 1.944');
  ok('full throttle brings her up to planing', full > 0.9 && kn > 20 && (await ev<number>(rb, 'app.session.player.engine.plane')) > 0.8, `lever ${full.toFixed(2)}, ${kn.toFixed(1)} kn`); if (process.env.SHOTS) await rb.screenshot({ path: `${process.env.SHOTS}/e2e-rib.png` });
  await rb.keyboard.press('n'); await skip(rb, 10); ok('neutral slows her down', (await ev<number>(rb, 'app.session.player.stw * 1.944')) < 12);
  await click(rb, 'Menu'); await click(rb, 'Back to shore'); ok('and back to the main menu', await rb.getByRole('button', { name: /^Explore/ }).isVisible()); await rb.context().close();

  // Motor boats against the computer, to the finish: the player's boat is driven by the computer too.
  const mb = await open('', true);
  for (const [name, format] of [['Motor Yacht 80', 'Fleet race'], ['Jetski', 'Fleet race'], ['Coach RIB', 'Match race']] as const) {
    await click(mb, new RegExp(`^${format}`)); await click(mb, new RegExp(`^${name}`)); const plain = !(await mb.locator('label.toggle', { hasText: /^Trainer/ }).count()) && /Whoever has the other to starboard gives way/.test(await mb.locator('.panel').innerText()); await click(mb, 'Go to the start'); const purse = await ev<number>(mb, 'app.profile.credits');
    const r = await ev<{ place: number; t: number | null; n: number; kn: number; all: number; early: number }>(mb, `(async () => { const s = app.session, { Coxswain } = await import('/src/sim/coxswain.ts'); app.view.adapt = () => {}; s.skippers.push(new Coxswain(s.me, s.race, 'olympic', 5)); Object.defineProperty(s, 'steer', { get: () => s.player.c.steer, set() {}, configurable: true }); let kn = 0, early = 0;
      for (let i = 0; i < 120 * 480 && s.me.finish === null; i++) { s.fixed(); kn = Math.max(kn, s.player.stw * 1.944); early = Math.max(early, s.race.racers.filter((r) => r.ocs).length); if (i % 1200 === 0) await new Promise((q) => setTimeout(q, 0)); } return { place: s.place, t: s.me.finish, n: s.race.racers.length, kn, all: s.race.racers.filter((r) => r.started).length, early }; })()`);
    ok(`${name}: a ${format.toLowerCase()} against the computer`, plain && r.t !== null && r.t > 90 && r.t < 290 && r.n === (format === 'Fleet race' ? 6 : 2) && r.all === r.n && !r.early, `place ${r.place} of ${r.n}, ${r.t?.toFixed(0)} s, up to ${r.kn.toFixed(0)} kn`);
    await mb.waitForSelector('.menu.results', { timeout: 8000 }); ok('and prize money', (await ev<number>(mb, 'app.profile.credits')) > purse); await click(mb, 'Done');
  }
  // Both new boats come alongside with the throttle alone, are made fast and leave again.
  for (const [name, from] of [['Motor Yacht 80', 70], ['Jetski', 20]] as const) {
    await click(mb, /^Explore/); await click(mb, new RegExp(`^${name}`)); await click(mb, 'Cast off'); if (from === 70) await click(mb, 'No'); await skip(mb, 1);
    const at = await ev<{ id: number; off: number }>(mb, `(async () => { const s = app.session, p = s.player, d = s.dock; d.update(0); await new Promise((r) => setTimeout(r, 300)); const q = d.free.find((b) => b.kind === 'quay'), f = [Math.sin(q.h), -Math.cos(q.h)], out = p.spec.hull.beam / 2 + 1.6;
      p.place(q.x + q.nx * out - f[0] * ${from}, q.z + q.nz * out - f[1] * ${from}, q.h, 1); s.hold = q.h; const to = () => (q.x - p.x) * f[0] + (q.z - p.z) * f[1]; let i = 0; for (; i < 120 * 120; i++) { p.c.motor = to() > 5 + p.stw * 5 ? 0.2 : p.stw > 0.3 ? -0.3 : to() > 1 ? 0.2 : 0; s.fixed(); if (Math.abs(to()) < 2 && p.stw < 0.5) break; } p.c.motor = 0; return { id: q.id, off: to() }; })()`);
    ok(`${name} comes alongside`, Math.abs(at.off) < 3 && (await soon(mb, 'app.session.dock.offer === ' + at.id)), `${at.off.toFixed(1)} m off`); await click(mb, 'Moor'); await skip(mb, 5); ok('is made fast', await ev(mb, `app.session.dock.tie.id === ${at.id}`)); if (process.env.SHOTS) await mb.screenshot({ path: `${process.env.SHOTS}/e2e-moored-${from}.png` });
    await click(mb, 'Cast off'); await skip(mb, 4); ok('and leaves again', await ev(mb, 'app.session.dock.tie === null')); await ev(mb, 'app.quit()');
  }
  await mb.context().close();

  // Players on one device.
  const pr = await open('', true), P = (code: string) => ev<unknown>(pr, code);
  ok('main menu shows who is playing', (await pr.locator('.player').innerText()).includes('Sailor'));
  await ev(pr, 'app.profile.credits = 777; app.profile.name = "Ann"; app.profile.settings.sound = false; app.save()'); await click(pr, 'Settings'); await click(pr, 'Back');
  await pr.locator('.player').click(); await pr.getByLabel('Name of the new profile').fill('Bo'); await click(pr, 'Create');
  ok('a new player starts fresh', (await P('app.profile.name')) === 'Bo' && (await P('app.profile.credits')) === 400 && (await P('app.profile.settings.sound')) === true && (await P(`JSON.parse(localStorage['windward.profiles.v2']).list.length`)) === 2);
  await ev(pr, 'app.profile.credits = 55; app.profile.boat = "moth"; app.save(); app.showBoat()'); await click(pr, /^Play as Ann/);
  ok('switching brings the other player back, sound included', (await P('app.profile.name')) === 'Ann' && (await P('app.profile.credits')) === 777 && (await P('app.profile.boat')) === 'laser' && (await P('app.session.cfg.boat')) === 'laser' && (await P('app.sound.enabled')) !== true);
  await click(pr, 'Rename'); await pr.getByLabel('New name').fill('Anna'); await click(pr, 'Save'); ok('rename', (await P('app.profile.name')) === 'Anna');
  await pr.reload(); await pr.waitForFunction('window.app'); ok('players survive a reload', (await P('app.profile.name')) === 'Anna' && (await P('app.profiles.all.length')) === 2 && (await P('app.profile.credits')) === 777);
  await pr.locator('.player').click(); await click(pr, 'Delete Bo'); await pr.waitForSelector('.menu.confirm'); await click(pr, 'Keep'); ok('delete asks first', (await P('app.profiles.all.length')) === 2);
  await click(pr, 'Delete Bo'); await click(pr, /^Delete$/); ok('delete removes the player', (await P('app.profiles.all.length')) === 1 && (await pr.getByRole('button', { name: /^Delete/ }).count()) === 0);
  await pr.context().close();

  // Every region and the foiling boats, picked in the menu.
  const w = await open('', true);
  for (const [region, boat] of [['Norwegian fjords', 'AC75'], ['Danish coast', 'Moth'], ['Caribbean', 'J/70'], ['Mediterranean', 'Swan 60'], ['Swedish skärgård', 'Laser'], ['Danish coast', 'Dragon'], ['Schlei', 'Laser'], ['Arctic', 'J/70'], ['Antarctic', 'Comfortina 39']]) {
    await click(w, /^Match race/); if (!(await w.locator('.listed[aria-expanded=true]').count())) await click(w, 'List'); await click(w, region); await click(w, boat); await click(w, 'Go to the start');
    const got = await ev<{ r: string; b: string; deep: boolean; v: number; fly: number }>(w, `(async () => { const s = app.session, W = await import('/src/sim/world.ts'), { Skipper } = await import('/src/sim/ai.ts');
      s.me.ai = true; s.skippers.push(new Skipper(s.me, s.race, 'olympic', 5)); Object.defineProperty(s, 'steer', { get: () => s.player.c.steer, set() {}, configurable: true });
      let v = 0, fly = 0; for (let i = 0; i < 120 * 150; i++) { s.fixed(); v = Math.max(v, s.player.stw * 1.944); fly = Math.max(fly, s.player.foiling); }
      return { r: W.REGION.name, b: s.player.spec.name, deep: s.race.course.marks.every((m) => W.terrainHeight(m.x, m.z) < (W.REGION.id === 'schlei' ? -2.5 : -8)), v, fly }; })()`);
    ok(`${boat} races in: ${region}`, got.r === region && got.b === boat && got.deep && got.v > 2 && (!/AC75|Moth/.test(boat) || got.fly > 0.9), `${got.v.toFixed(1)} kn${got.fly > 0.9 ? ', flying' : ''}`);
    await w.waitForTimeout(800); if (process.env.SHOTS) await w.screenshot({ path: `${process.env.SHOTS}/e2e-${boat.replace(/\W/g, '')}.png` }); await ev(w, 'app.quit()');
  }
  await w.context().close();
  const j = await open('', true); await ev(j, "app.profile.settings.openWater = false, app.startCruise({ weather: 'fair', hour: 14, from: 'Hemön Marina' })"); await smuggle(j, ok, async (n) => { if (process.env.SHOTS) await j.screenshot({ path: `${process.env.SHOTS}/e2e-mission-${n}.png` }); }); await j.context().close();
  const host = await open(); await click(host, /^Race friends/); await host.getByLabel('Your name').fill('Ann'); await click(host, 'Create room'); await host.waitForSelector('.menu.lobby');
  const link = await host.getByLabel('Invite link').inputValue(); ok('invite link', /\?join=[A-Z0-9]{5}$/.test(link), link);
  const guest = await open(new URL(link).search, true); await guest.getByLabel('Your name').fill('Bo'); await click(guest, 'Join'); await guest.waitForSelector('.menu.lobby', { timeout: 20000 });
  ok('guest joins from the link', (await guest.locator('.members li').count()) === 2 && (await host.locator('.members li').count()) === 2);
  ok('the room shows the data of one boat', (await host.locator('.specs').count()) === 1 && (await guest.locator('.specs').count()) === 1); if (process.env.SHOTS) { await guest.locator('.specs').scrollIntoViewIfNeeded(); await guest.screenshot({ path: `${process.env.SHOTS}/room-specs.png` }); }
  // Going back to the main menu keeps the room open for host and guest.
  const code = await ev<string>(host, 'app.room.code'), roomBtn = (p: Page, n = 2) => p.getByRole('button', { name: `Back to your room ${code} (${n} players)` });
  await click(host, 'Back'); await host.waitForSelector('.menu.main'); await click(guest, 'Back'); await guest.waitForSelector('.menu.main');
  ok('both see their room in the main menu', (await roomBtn(host).count()) === 1 && (await roomBtn(guest).count()) === 1 && !!(await ev(host, '!!app.room')) && !!(await ev(guest, '!!app.room')));
  ok('solo play is not offered inside a room', (await host.getByRole('button', { name: /^Match race/ }).isDisabled()) && (await host.getByRole('button', { name: /^Explore/ }).isDisabled()) && (await host.getByRole('button', { name: /^Race friends/ }).count()) === 0);
  await host.locator('.player').click(); ok('players cannot change inside a room', (await host.locator('fieldset:disabled').count()) > 0 && /Leave your room/.test(await host.locator('.menu.profiles .note').first().innerText())); await click(host, 'Back');
  await click(host, 'Leave room'); await host.waitForSelector('.menu.confirm'); await click(host, 'Keep room'); ok('closing the room asks the host first', await ev(host, '!!app.room && app.menus.page === "main"'));
  await click(guest, /^Back to your room/); await click(guest, 'I am ready'); await host.waitForFunction(`app.room.members.every((m) => m.ready || m.id === app.room.me.id)`);
  await click(guest, 'Back'); await click(host, /^Back to your room/); await host.waitForSelector('.menu.lobby'); ok('host is back in the lobby with the guest still in', (await host.locator('.members li').count()) === 2);
  await click(host, 'Start');
  for (const p of [host, guest]) await p.waitForFunction('app.session.race && app.session.t > 1', undefined, { timeout: 15000 });
  await host.waitForTimeout(6000);
  const st = (p: Page) => ev<{ t: number; now: number; b: Record<string, [number, number]>; w: number; me: string }>(p, `(() => { const s = app.session, o = {}; for (const b of s.boats) o[b.id] = [b.x, b.z]; return { t: s.env.t, now: app.room.now(), b: o, w: s.env.waves.height(3, 4, 1, 0), me: s.player.id }; })()`);
  const [x, y] = await Promise.all([st(host), st(guest)]), dt = y.t - x.t - (y.now - x.now) / 1000;
  ok('clocks agree', Math.abs(dt) < 0.25, `${(dt * 1000).toFixed(0)} ms`);
  for (const id of Object.keys(x.b)) { const d = Math.hypot(x.b[id][0] - y.b[id][0], x.b[id][1] - y.b[id][1]); ok(`both see ${id === x.me ? 'host' : 'guest'} boat in the same place`, d < 4, `${d.toFixed(2)} m apart`); }
  const t0 = await ev<number>(guest, 'app.session.t'); await guest.locator('.mini').click(); ok('the chart does not stop a race with friends', (await guest.locator('.bigchart').isVisible()) && (await soon(guest, `app.session.t > ${t0} + 1.5`))); await guest.keyboard.press('Escape');
  await host.screenshot({ path: 'shots/e2e-host.png' }); await guest.screenshot({ path: 'shots/e2e-guest.png' });
  await ev(host, 'app.quit()'); await guest.waitForSelector('.menu.lobby', { timeout: 5000 }); ok('host brings everyone back to the lobby', true);
  await ev(guest, 'app.room.patience = 4000'); await host.context().close(); await guest.waitForSelector('.menu.friends', { timeout: 30000 }); ok('guest is told when the host leaves', (await guest.locator('.err').innerText()).length > 5);
  await click(guest, 'Back'); ok('a guest can rejoin when the host just vanished', (await guest.getByRole('button', { name: `Rejoin room ${code}` }).count()) === 1); await guest.context().close();

  // A reload takes the host's room away: reopen it with the same code, and the guest joins again.
  const h2 = await open(); await click(h2, /^Race friends/); await h2.getByLabel('Your name').fill('Cy'); await click(h2, 'Create room'); await h2.waitForSelector('.menu.lobby');
  const c2 = await ev<string>(h2, 'app.room.code'), g2 = await open(`?join=${c2}`, true); await g2.getByLabel('Your name').fill('Di'); await click(g2, 'Join'); await g2.waitForSelector('.menu.lobby', { timeout: 20000 });
  await ev(g2, 'app.room.patience = 4000'); await h2.reload(); await h2.waitForFunction('window.app');
  await h2.waitForSelector('.menu.lobby', { timeout: 80000 }); ok('same code, room open again', (await ev<string>(h2, 'app.room.code')) === c2 && (await ev(h2, 'app.room.host')));
  await g2.waitForSelector('.menu.friends', { timeout: 30000 }); await click(g2, 'Back'); await click(g2, `Rejoin room ${c2}`); await g2.waitForSelector('.menu.lobby', { timeout: 90000 });
  ok('guest rejoins it', (await g2.locator('.members li').count()) === 2 && (await h2.locator('.members li').count()) === 2);
  await click(h2, 'Back'); await click(h2, 'Leave room'); await click(h2, 'Close room'); await h2.waitForSelector('.menu.main'); await g2.waitForSelector('.menu.friends', { timeout: 20000 }); await click(g2, 'Back');
  ok('closing the room ends the offer to rejoin', !(await ev(h2, '!!app.room || !!app.saved')) && (await g2.getByRole('button', { name: /^Rejoin room/ }).count()) === 0 && (await h2.getByRole('button', { name: /^Reopen room/ }).count()) === 0);
} catch (e) { ok('run', false, (e as Error).message); }
ok('no page errors', errors.length === 0, [...new Set(errors)].slice(0, 5).join(' | '));
await browser.close(); await vite.close(); process.exit(failed ? 1 : 0);
