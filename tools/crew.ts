/** Browser test for sharing a boat: three players, one of them on a phone, over connections with delay and loss. PORT and SHOTS (a folder) are optional. */
import { tmpdir } from 'node:os';
import { chromium, type Page } from 'playwright-core';
import { PeerServer } from 'peer';
import { createServer } from 'vite';

const PORT = Number(process.env.PORT ?? 5193), PEER = PORT + 4000, SHOTS = process.env.SHOTS;
Object.assign(process.env, { VITE_PEER_HOST: 'localhost', VITE_PEER_PORT: String(PEER), VITE_PEER_PATH: '/', VITE_PEER_SECURE: 'false' });
PeerServer({ port: PEER, path: '/' });
const vite = await createServer({ cacheDir: `${tmpdir()}/windward-vite-${PORT}`, server: { port: PORT, strictPort: true, host: 'localhost' }, logLevel: 'error' }); await vite.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
const errors: string[] = []; let failed = 0;
const ok = (name: string, pass: boolean, info = '') => { console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${info ? `  (${info})` : ''}`); if (!pass) failed++; };
const ev = <T = boolean>(p: Page, code: string) => p.evaluate(code) as Promise<T>;
const soon = (p: Page, e: string, timeout = 15000) => p.waitForFunction(e, null, { timeout }).then(() => true, () => false);
const click = (p: Page, name: string | RegExp) => p.getByRole('button', { name }).first().click();
const lang = (p: Page, l: string) => ev(p, `import('/src/ui/lang.ts').then((m) => m.setLang('${l}'))`);
/** With SHOTS_DE the picture is taken in German; the test itself runs in English. */
const shot = async (p: Page, name: string) => { if (!SHOTS) return; if (process.env.SHOTS_DE) { await lang(p, 'de'); await p.waitForTimeout(300); } await p.screenshot({ path: `${SHOTS}/${name}.png` }); if (process.env.SHOTS_DE) await lang(p, 'en'); };
const open = async (path: string, name: string, phone = false) => {
  const ctx = await browser.newContext(phone ? { locale: 'en-US', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { locale: 'en-US', viewport: { width: 1000, height: 680 } }), p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  await p.goto(`http://localhost:${PORT}/${path}`); await p.waitForFunction('window.app'); return p;
};
/** 70 ms each way, up to 40 more by chance, and one message in ten lost, of those sent many times a second. */
const lag = (p: Page) => ev(p, `(() => { const r = app.room, hub = r.hub, send = hub.send.bind(hub), from = r.fromHost.bind(r), slow = (f) => (m) => { const often = m.k === 'st' || m.k === 'cr'; if (often && Math.random() < 0.1) return; setTimeout(() => { if (!hub.open) return; f(m); }, m.k === 'ping' || m.k === 'pong' ? 85 : 70 + (often ? Math.random() * 40 : 0)); }; hub.send = slow(send); r.fromHost = slow(from); r.bestRtt = 1e9; })()`);
/** Notes where the boat is in every picture. */
const log = (p: Page) => ev(p, `(() => { const s = app.session; if (s.logged) return; s.logged = true; app.log = []; const f = s.frame.bind(s); s.frame = (dt) => { f(dt); const b = s.player; app.log.push([s.env.t, b.x, b.z, b.heading, b.heel, b.stw, b.c.sheet, b.sails[1]?.pos ?? 0]); if (app.log.length > 1500) app.log.shift(); }; })()`);
type Log = number[][];
const logs = (l: Page[], n = 400) => Promise.all(l.map((p) => ev<Log>(p, `app.log.slice(-${n})`)));
const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
/** Differences between two devices at the same moment on the shared clock: mean, all but the worst 5 %, and the worst, which on a busy machine is a stalled picture. */
const apart = (a: Log, b: Log) => {
  const D: number[] = [], H: number[] = [];
  for (const p of a) { const i = b.findIndex((q) => q[0] >= p[0]); if (i < 1) continue; const A = b[i - 1], B = b[i], k = (p[0] - A[0]) / Math.max(1e-6, B[0] - A[0]); if (B[0] - A[0] > 0.3) continue; const e = Math.hypot(A[1] + (B[1] - A[1]) * k - p[1], A[2] + (B[2] - A[2]) * k - p[2]); D.push(e); H.push(Math.abs(wrap(A[3] + wrap(B[3] - A[3]) * k - p[3])) * 57.3); }
  D.sort((x, y) => x - y); H.sort((x, y) => x - y); const n = D.length, q = Math.floor(n * 0.95); return { n, mean: D.reduce((x, y) => x + y, 0) / Math.max(1, n), d: D[q] ?? 99, h: H[q] ?? 99, worst: D[n - 1] };
};
/** Largest step between two pictures beyond what the speed explains, metres. */
const jump = (l: Log) => l.slice(1).reduce((m, q, i) => { const p = l[i], dt = q[0] - p[0]; return dt <= 0 || dt > 0.25 ? m : Math.max(m, Math.hypot(q[1] - p[1], q[2] - p[2]) - (Math.max(p[5], q[5]) + 0.5) * dt); }, 0);
const post = (p: Page) => ev<string>(p, 'app.session.company?.station?.id ?? ""');
const id = (p: Page) => ev<string>(p, 'app.room.me.id');
const agree = async (name: string, l: Page[], lim = 0.5) => { for (const p of l) await ev(p, 'app.log.length = 0'); await l[0].waitForTimeout(4000); const g = await logs(l); g.slice(1).forEach((q, i) => { const r = apart(g[0], q); ok(`${name}: screens 1 and ${i + 2} agree`, r.n > 20 && r.d < lim && r.h < 3, `mean ${r.mean.toFixed(2)} m, 95 % within ${r.d.toFixed(2)} m and ${r.h.toFixed(1)}°, worst ${r.worst.toFixed(2)} m, ${r.n} pictures`); }); };
/** Chooses a boat in the lobby. The list is drawn anew when somebody else changes something, so a tap can miss. */
const pick = async (p: Page, text: string) => { for (let i = 0; i < 8; i++) { const q = p.locator('.aboard button', { hasText: text }); await q.click({ timeout: 8000 }).catch(() => {}); await p.waitForTimeout(1800); if (await q.getAttribute('aria-pressed') === 'true') return; } throw new Error(`cannot choose ${text}`); };
const room = async (pages: Page[], mode: () => Promise<void>, who: [Page, string][]) => { await mode(); for (const [p, w] of who) await pick(p, w); for (const p of pages.slice(1)) await click(p, 'I am ready').catch(() => {}); };
const go = async (pages: Page[]) => { await pages[0].locator('.panel .primary', { hasText: /^Start/ }).click(); for (const p of pages) await p.waitForFunction('app.sailing && app.session.t > 1.5', null, { timeout: 25000 }); for (const p of pages) await log(p); };

try {
  const a = await open('', 'Ann'); await click(a, /^Race friends/); await a.getByLabel('Your name').fill('Ann'); await click(a, 'Create room'); await a.waitForSelector('.menu.lobby');
  const link = new URL(await a.getByLabel('Invite link').inputValue()).search;
  const enter = async (name: string, phone: boolean) => { const p = await open(link, name, phone); await p.getByLabel('Your name').fill(name); await click(p, 'Join'); await p.waitForSelector('.menu.lobby', { timeout: 20000 }); await lag(p); return p; };
  const b = await enter('Bo', true), c = await enter('Cy', false), all = [a, b, c], [A, B, C] = await Promise.all(all.map(id));
  ok('racing offers no shared boats', !(await a.locator('.aboard').count()));

  // One cruiser, three people.
  await room(all, async () => { await click(a, 'Sail together'); await a.getByRole('button', { name: 'Comfortina 39' }).last().click(); await b.waitForSelector('.aboard'); }, [[b, 'With Ann'], [c, 'With Ann']]);
  ok('lobby shows who sails with whom', await soon(a, `/With Ann|with Ann/i.test(document.querySelector('.members').innerText) && app.room.members.filter((m) => m.with === '${A}').length === 2`), (await a.locator('.members').innerText()).replace(/\s+/g, ' ')); await ev(b, `document.querySelector('.aboard').scrollIntoView({ block: 'nearest' })`); await shot(b, 'lobby-phone'); await shot(a, 'lobby-desktop');
  await go(all); await a.waitForTimeout(3000);
  ok('one boat, three people', (await Promise.all(all.map((p) => ev<string>(p, 'app.session.boats.length + app.session.player.id + app.session.company.mates.length')))).every((s) => s === `1${A}3`));
  const posts = await Promise.all(all.map(post)); ok('the obvious split is dealt at once', posts.join() === 'helm,main,head', posts.join());
  await shot(a, 'c39-ann'); await shot(b, 'c39-bo-phone'); await shot(c, 'c39-cy');
  await agree('sailing', all);

  // Bo eases the main with a finger, Cy the headsail.
  const drag = async (p: Page, sel: string, y: number) => { const r = (await p.locator(sel).locator('.rail').boundingBox())!; await p.mouse.click(r.x + r.width / 2, r.y + r.height * y); };
  await drag(b, '.slider[aria-label=Main]', 0.1); ok('main sheet in Bo\'s hand works the boat on Ann\'s device', await soon(a, 'app.session.player.c.sheet > 0.85 && !app.session.player.c.autoTrim'));
  ok('and the sail goes out', await soon(a, 'app.session.player.sails[0].pos > 0.6'));
  await drag(c, '.slider[aria-label=Jib]', 0.15); ok('headsail in Cy\'s hand', await soon(a, 'typeof app.session.player.c.head === "number" && app.session.player.c.head > 0.8 && app.session.player.sails[1].pos > 0.6') && await ev(a, 'app.session.player.c.sheet > 0.85'));
  await click(b, 'Auto trim'); await click(c, 'Auto trim'); ok('automatic trim hands back', await soon(a, 'app.session.player.c.autoTrim && app.session.player.c.head === "auto"'));
  ok('only the helm may steer', await ev(b, '(() => { app.session.steer = 1; return true; })()') && (await a.waitForTimeout(600), Math.abs(await ev<number>(a, 'app.session.player.c.steer')) < 0.6) && await b.locator('.tiller').isHidden());

  // Bo asks for the wheel; Ann hands it over and gets the sheet.
  await click(b, 'Places on board'); await shot(b, 'places-phone'); await b.locator('.posts button', { hasText: 'Helm' }).click();
  await a.waitForSelector('.ask .primary'); await shot(a, 'ask-desktop'); await shot(b, 'asked-phone'); await click(a, 'Hand over');
  ok('helm and sheet change hands', await soon(b, 'app.session.company.station?.id === "helm"') && await soon(a, 'app.session.company.station?.id === "main"') && await soon(c, `app.session.company.watch.post('${B}').at === 'helm'`));
  await b.waitForTimeout(2500); const pad = (await b.locator('.tiller').boundingBox())!, h0 = await ev<number>(a, 'app.session.player.heading'); await b.mouse.move(pad.x + pad.width / 2, pad.y + 40); await b.mouse.down(); await b.mouse.move(pad.x + pad.width * 0.8, pad.y + 40, { steps: 3 }); const t0 = Date.now(); await soon(b, 'app.session.player.rudder !== 0 && Math.abs(app.session.player.c.steer) > 0.3'); const quick = Date.now() - t0; await b.waitForTimeout(2500); await shot(b, 'c39-bo-helm'); await b.mouse.up();
  const turned = wrap((await ev<number>(a, 'app.session.player.heading')) - h0) * 57.3; ok('Bo turns the boat that Ann\'s device simulates', turned > 4, `${turned.toFixed(0)}°, own rudder answers in ${quick} ms`);
  await b.waitForTimeout(2500); await agree('after turning', all);
  // Ann refuses, Cy walks forward.
  await click(c, 'Places on board'); await c.locator('.posts button', { hasText: 'Mainsheet' }).click(); await a.waitForSelector('.ask .plain'); await click(a, 'Keep it'); ok('a refusal is respected', await soon(c, '!app.session.company.waiting') && (await post(c)) === 'head');
  await click(c, 'Places on board'); await c.locator('.posts button', { hasText: 'Bow' }).click(); await c.waitForTimeout(3500); await shot(c, 'c39-cy-walking'); await shot(a, 'c39-ann-sees-walk');
  ok('Cy walks to the bow', await soon(c, 'app.session.company.me.x > 4 && app.session.company.me.gait === 2', 20000) && await soon(a, `app.session.company.mate('${C}').x > 4`), `headsail now with ${await ev(a, `app.session.company.watch.who('head').map((q) => app.session.person(q)).join()`)}`); await c.waitForTimeout(800); await shot(c, 'c39-cy-bow');
  await c.keyboard.down('ArrowDown'); await c.waitForTimeout(1800); await c.keyboard.up('ArrowDown'); const x = await ev<number>(c, 'app.session.company.me.x'); ok('arrow keys walk aft again', x < 4, `x ${x.toFixed(1)}`);
  // A crew member's phone goes quiet: Ann's device, the owner's, gets on without the helmsman.
  await ev(b, '(() => { app.room.hub.sendOld = app.room.hub.send; app.room.hub.send = () => {}; })()'); ok('silent helmsman: the course is held by itself', await soon(a, `!app.session.company.watch.post('${B}').on && app.session.hold !== null`));
  await ev(b, '(() => { app.room.hub.send = app.room.hub.sendOld; })()'); ok('and has the wheel again when back', await soon(a, `app.session.company.watch.post('${B}').on && app.session.company.watch.who('steer')[0] === '${B}'`));
  const g1 = await logs(all, 1500); ok('no jumps on any screen', g1.every((l) => jump(l) < 0.6), g1.map((l) => `${jump(l).toFixed(2)} m`).join(', '));

  // Bo makes her fast from his phone; Ann's device does it, and everybody sees the lines.
  const q = await ev<number>(a, `(async () => { const P = await import('/src/sim/ports.ts'), s = app.session, p = s.player, d = s.dock, b = P.ports()[0].berths.find((o) => o.kind === 'quay' && P.suits(o, p.spec, p.draft)); p.place(b.x + b.nx * 3, b.z + b.nz * 3, b.h); p.stow = true; p.furl = 1; return b.id; })()`);
  const tied = (p: Page) => soon(p, `app.session.dock.tie?.id === ${q} && app.session.dock.tie.lines.length === 4 && app.session.player.furl > 0.9`); await b.getByRole('button', { name: 'Moor', exact: true }).click(); ok('the helmsman moors a shared boat', (await Promise.all(all.map(tied))).every(Boolean)); await shot(b, 'moored-bo-phone');
  ok('only the helm has the buttons', await ev(c, 'document.querySelector(".dockbar").hidden')); await agree('moored', all);
  await click(b, 'Cast off'); ok('and casts her off again', (await Promise.all(all.map((p) => soon(p, 'app.session.dock.tie === null && app.session.player.furl < 0.1')))).every(Boolean));

  // A maxi of Bo's with everybody on board. Bo is not the host, so the boat must outlive him.
  await ev(a, 'app.quit()'); for (const p of all) await p.waitForSelector('.menu.lobby'); await pick(b, 'Own boat');
  await room(all, async () => { await a.getByRole('button', { name: 'Swan 60' }).last().click(); await a.waitForTimeout(400); await pick(a, 'With Bo'); }, [[c, 'With Bo']]);
  await go(all); await a.waitForTimeout(5000); ok('the host sails as crew', await ev(a, `app.session.player.id === '${B}' && !app.session.company.owner && app.session.company.mates.length === 3`), (await Promise.all(all.map(post))).join()); await agree('Swan 60', [b, a, c]);
  await click(a, 'Places on board'); await a.locator('.posts button', { hasText: 'wheel' }).filter({ hasText: 'Free' }).click(); await a.waitForTimeout(4000);
  const two = await ev<string[]>(b, `app.session.company.watch.who('steer')`); ok('two at the wheels', two.length === 2 && two.includes(A), (await Promise.all(all.map(post))).join()); await ev(a, 'app.hud.keys.add("d")'); ok('the second wheel turns her too', await soon(b, `app.session.company.mate('${A}').u > 0.3 && app.session.player.c.steer > 0.25`)); await shot(b, 's60-bo-phone'); await shot(a, 's60-ann'); await shot(c, 's60-cy'); await ev(a, 'app.hud.keys.delete("d")'); await a.waitForTimeout(1500);
  // His device sleeps and wakes, then he leaves for good.
  await ev(b, '(() => { app.room.hub.sendOld = app.room.hub.send; app.room.hub.send = () => {}; })()'); ok('sleeping skipper: somebody on board takes over', await soon(a, `app.room.ships[0].owner !== '${B}'`, 20000), await ev(a, 'app.session.person(app.room.ships[0].owner)'));
  await ev(b, '(() => { app.room.hub.send = app.room.hub.sendOld; })()'); ok('he comes back as crew', await soon(b, '!app.session.company.owner') && await soon(a, `app.session.company.watch.post('${B}').on`)); await a.waitForTimeout(3000); await agree('after the handover', [a, b, c]);
  const g2 = await logs([a, c], 1500); ok('the boat changes hands without a jump', g2.every((l) => jump(l) < 1), g2.map((l) => `${jump(l).toFixed(2)} m`).join(', '));
  await b.context().close(); ok('nobody is stranded', await soon(a, `app.room.ships.length === 1 && app.room.ships[0].crew.length === 2 && app.session.company.mates.length === 2`, 30000) && await soon(c, 'app.session.company.mates.length === 2 && app.sailing')); await a.waitForTimeout(3000);
  ok('she sails on', await ev(a, 'app.session.boats.length === 1 && app.session.player.stw > 0.5')); await agree('without him', [a, c]);

  // Out together in two RIBs, side by side at full speed and through bends.
  await ev(a, 'app.quit()'); for (const p of [a, c]) await p.waitForSelector('.menu.lobby'); await a.getByRole('button', { name: 'Coach RIB' }).last().click(); await c.waitForSelector('.aboard'); await go([a, c]);
  ok('two RIBs under way', (await Promise.all([a, c].map((p) => ev(p, 'app.session.boats.length === 2 && app.session.boats.every((b) => b.engine) && app.session.player.id === app.room.me.id')))).every(Boolean));
  /** Rows as in the log above, of one boat: time, place, heading, trim, speed, then planing, lever and revs. */
  const trace = (p: Page) => ev(p, `(() => { const s = app.session; if (s.traced) return; s.traced = true; app.rib = { '${A}': [], '${C}': [] }; const o = s.frame.bind(s); s.frame = (dt) => { o(dt); for (const b of s.boats) app.rib[b.id].push([s.env.t, b.x, b.z, b.heading, b.pitch, b.stw, b.engine.plane, b.engine.lever, b.engine.rpm]); }; })()`);
  for (const p of [a, c]) await trace(p); await ev(a, '(() => { const p = app.session.player; p.place(0, 0, 0.5, 0); p.c.motor = 1; app.session.hold = 0.5; app.view.cut(); })()'); await ev(c, '(() => { const p = app.session.player; p.place(22, 14, 0.5, 0); p.c.motor = 1; app.session.hold = 0.5; app.view.cut(); })()'); await a.waitForTimeout(12000);
  const sees = (p: Page, w: string) => ev<number[]>(p, `(() => { const s = app.session, b = s.boats.find((q) => q.id === '${w}'), k = [b.R[0], b.R[6]], W = app.view.wake, near = W.p.filter((q) => { if (q.age > q.life) return false; const x = q.x - b.x, z = q.z - b.z, a = x * k[0] + z * k[1], o = Math.abs(x * k[1] - z * k[0]); return a < 0 && a > -80 && o < 6; }).length, m = s.motors.motors.find((q) => q.b === b); return [b.stw * 1.944, b.engine.plane, b.engine.lever, b.engine.rpm, b.pitch * 57.3, near, m ? m.fire.frequency.value : 0]; })()`);
  for (const [p, w, n] of [[a, C, 'Ann sees Cy'], [c, A, 'Cy sees Ann']] as const) { const [kn, plane, lever, rpm, trim, foam, hz] = await sees(p, w); ok(`${n} planing, with a wake and the sound of the engine`, kn > 20 && plane > 0.9 && lever > 0.9 && rpm > 3500 && Math.abs(trim) < 12 && foam > 60 && Math.abs(hz - rpm / 120) < 8, `${kn.toFixed(0)} kn, planing ${plane.toFixed(2)}, ${rpm.toFixed(0)} rpm, bow up ${trim.toFixed(1)}°, ${foam} patches of foam, ${hz.toFixed(0)} Hz`); }
  await shot(a, 'ribs-ann'); await shot(c, 'ribs-cy');
  for (const p of [a, c]) await ev(p, `(() => { /* On a slow computer the last 420 pictures reach back to where they were put down. */ for (const l of Object.values(app.rib)) l.length = 0; let k = 0; const s = app.session, h = s.hold, id = setInterval(() => { k++; if (app.session !== s) { clearInterval(id); return; } s.hold = h + Math.sin(k / 25) * 0.9; }, 100); })()`); await a.waitForTimeout(9000);
  for (const [w, own, far] of [[A, a, c], [C, c, a]] as const) { const [x, y] = await Promise.all([own, far].map((p) => ev<Log>(p, `app.rib['${w}'].slice(-420)`))), r = apart(x, y), j = jump(y); ok(`${w === A ? 'Ann' : 'Cy'}'s RIB is mirrored smoothly in bends`, r.n > 100 && r.d < 3 && r.h < 14 && j < 0.6, `mean ${r.mean.toFixed(2)} m, 95 % within ${r.d.toFixed(2)} m and ${r.h.toFixed(1)}°, biggest jump ${j.toFixed(2)} m, own ${jump(x).toFixed(2)} m, ${r.n} pictures`); }
  // A yacht and a jetski in company, through bends as well.
  await ev(a, 'app.quit()'); for (const p of [a, c]) await p.waitForSelector('.menu.lobby'); const mine = (p: Page, name: string) => p.locator('fieldset', { hasText: 'Your boat' }).getByRole('button', { name }).click(); await a.getByRole('button', { name: 'Any boat' }).click(); await soon(c, 'app.room.rules.boat === null'); await mine(a, 'Motor Yacht 80'); await mine(c, 'Jetski'); await soon(a, 'app.room.members.some((m) => m.boat === "jetski")'); await a.waitForTimeout(400); await go([a, c]);
  for (const p of [a, c]) await trace(p); await ev(a, '(() => { const p = app.session.player; p.place(0, 0, 0.5, 8); p.c.motor = 1; app.session.hold = 0.5; app.view.cut(); })()'); await ev(c, '(() => { const p = app.session.player; p.place(60, 34, 0.5, 8); p.c.motor = 0.6; app.session.hold = 0.5; app.view.cut(); })()'); await a.waitForTimeout(9000); await shot(a, 'mixed-ann'); await shot(c, 'mixed-cy');
  for (const p of [a, c]) await ev(p, `(() => { /* On a slow computer the last 420 pictures reach back to where they were put down. */ for (const l of Object.values(app.rib)) l.length = 0; let k = 0; const s = app.session, h = s.hold, id = setInterval(() => { k++; if (app.session !== s) { clearInterval(id); return; } s.hold = h + Math.sin(k / 25) * 0.9; }, 100); })()`); await a.waitForTimeout(9000);
  for (const [w, own, far, name, most] of [[A, a, c, 'yacht', 1.2], [C, c, a, 'jetski', 1.6]] as const) { const [x, y] = await Promise.all([own, far].map((p) => ev<Log>(p, `app.rib['${w}'].slice(-420)`))), r = apart(x, y), j = jump(y); ok(`the ${name} is mirrored smoothly in bends`, r.n > 100 && r.d < 5 && r.h < 20 && j < most, `mean ${r.mean.toFixed(2)} m, 95 % within ${r.d.toFixed(2)} m and ${r.h.toFixed(1)}°, biggest jump ${j.toFixed(2)} m, own ${jump(x).toFixed(2)} m, ${r.n} pictures`); }
  await ev(a, 'app.quit()'); for (const p of [a, c]) await p.waitForSelector('.menu.lobby'); await mine(a, 'Coach RIB'); await mine(c, 'Coach RIB'); await a.waitForTimeout(400); await go([a, c]);
  // And both in one.
  await ev(a, 'app.quit()'); for (const p of [a, c]) await p.waitForSelector('.menu.lobby'); await pick(c, 'With Ann'); await go([a, c]); ok('two in one RIB', (await Promise.all([a, c].map((p) => ev(p, `app.session.boats.length === 1 && app.session.player.id === '${A}' && app.session.company.mates.length === 2`)))).every(Boolean), (await Promise.all([a, c].map(post))).join());
  await ev(a, '(() => { const s = app.session, p = s.player; p.place(0, 0, 0.5, 0); s.hold = 0.5; app.view.cut(); })()'); const lever = (await a.locator('.slider[aria-label=Throttle] .rail').boundingBox())!; await a.mouse.click(lever.x + lever.width / 2, lever.y + 8); await a.waitForTimeout(11000);
  ok('the passenger planes along', await soon(c, 'app.session.player.stw * 1.944 > 20 && app.session.player.engine.plane > 0.9 && app.session.motors.motors.length === 1') && await c.locator('.slider[aria-label=Throttle]').isHidden(), `${((await ev<number>(c, 'app.session.player.stw')) * 1.944).toFixed(0)} kn`); await agree('one RIB, two people', [a, c], 1.5); await shot(c, 'rib-passenger');
  for (const [name, places, kn] of [['Motor Yacht 80', 6, 20], ['Jetski', 2, 25]] as const) {
    await ev(a, 'app.quit()'); for (const p of [a, c]) await p.waitForSelector('.menu.lobby'); await mine(a, name); await a.waitForTimeout(500); await go([a, c]); ok(`two on one: ${name}`, (await Promise.all([a, c].map((p) => ev(p, `app.session.boats.length === 1 && app.session.player.spec.name === '${name}' && app.session.company.mates.length === 2 && app.session.company.watch.stations.length === ${places}`)))).every(Boolean), (await Promise.all([a, c].map(post))).join());
    await ev(a, '(() => { const s = app.session, p = s.player; p.place(0, 0, 0.5, 0); s.hold = 0.5; app.view.cut(); })()'); const l = (await a.locator('.slider[aria-label=Throttle] .rail').boundingBox())!; await a.mouse.click(l.x + l.width / 2, l.y + 8); const fast = await soon(c, `app.session.player.stw * 1.944 > ${kn} && app.session.player.engine.plane > 0.9`, 40000); await a.waitForTimeout(3000);
    ok('the passenger comes along at speed', fast, `${((await ev<number>(c, 'app.session.player.stw')) * 1.944).toFixed(0)} kn`); await agree(`${name}, two people`, [a, c], 2.5); await shot(a, `${places}-helm`); await shot(c, `${places}-passenger`);
  }
} catch (e) { ok('run', false, (e as Error).message.slice(0, 600)); }
ok('no page errors', errors.length === 0, [...new Set(errors)].slice(0, 5).join(' | '));
await browser.close(); await vite.close(); process.exit(failed ? 1 : 0);
