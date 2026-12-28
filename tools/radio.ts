/** Browser test for the VHF radio: three players in a room, with Chrome's fake microphone (a beep every second). PORT and SHOTS (a folder) are optional. */
import { tmpdir } from 'node:os';
import { chromium, type Page } from 'playwright-core';
import { PeerServer } from 'peer';
import { createServer } from 'vite';

const PORT = Number(process.env.PORT ?? 5192), PEER = PORT + 4000, SHOTS = process.env.SHOTS;
Object.assign(process.env, { VITE_PEER_HOST: 'localhost', VITE_PEER_PORT: String(PEER), VITE_PEER_PATH: '/', VITE_PEER_SECURE: 'false' });
PeerServer({ port: PEER, path: '/' });
const vite = await createServer({ cacheDir: `${tmpdir()}/windward-vite-${PORT}`, server: { port: PORT, strictPort: true, host: 'localhost' }, logLevel: 'error' }); await vite.listen();
const args = ['--enable-gpu', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--use-fake-device-for-media-stream'];
// The first browser says yes to the microphone, the second one says no.
const [yes, no] = await Promise.all([[...args, '--use-fake-ui-for-media-stream'], args].map((a) => chromium.launch({ channel: 'chrome', headless: true, args: a })));
const errors: string[] = []; let failed = 0;
const ok = (name: string, pass: boolean, info = '') => { console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${info ? `  (${info})` : ''}`); if (!pass) failed++; };
const ev = <T = boolean>(p: Page, code: string) => p.evaluate(code) as Promise<T>;
const soon = (p: Page, e: string, timeout = 20000) => p.waitForFunction(e, null, { timeout }).then(() => true, () => false);
const click = (p: Page, name: string | RegExp) => p.getByRole('button', { name }).first().click();
const lang = (p: Page, l: string) => ev(p, `import('/src/ui/lang.ts').then((m) => m.setLang('${l}'))`);
/** With SHOTS_DE the picture is taken in German; the test itself runs in English. */
const shot = async (p: Page, name: string) => { if (!SHOTS) return; if (process.env.SHOTS_DE) { await lang(p, 'de'); await p.waitForTimeout(300); } await p.screenshot({ path: `${SHOTS}/${name}.png` }); if (process.env.SHOTS_DE) await lang(p, 'en'); };
const open = async (b: typeof yes, path = '', size: [number, number] | null = null) => {
  const ctx = await b.newContext(size ? { locale: 'en-US', viewport: { width: size[0], height: size[1] }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { locale: 'en-US', viewport: { width: 1280, height: 800 } }), p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await p.addInitScript(() => { const w = window as any, md = navigator.mediaDevices, get = md.getUserMedia.bind(md); w.mics = []; md.getUserMedia = async (c) => { w.asked = (w.asked ?? 0) + 1; const s = await get(c); w.mics.push(...s.getTracks()); return s; }; });
  await p.goto(`http://localhost:${PORT}/${path}`); await p.waitForFunction('window.app'); return p;
};
/** Loudest moment of the voice that passes the squelch, and of the whole loudspeaker, over some seconds. */
const level = (p: Page, sec = 2.6) => ev<{ voice: number; all: number }>(p, `(async () => { const r = app.radio.speaker.build(), tap = (n) => { const a = r.c.createAnalyser(); a.fftSize = 2048; n.connect(a); return a; }, A = [tap(r.mix), tap(r.vol)], d = new Float32Array(2048), top = [0, 0], end = performance.now() + ${sec * 1000};
  while (performance.now() < end) { A.forEach((a, i) => { a.getFloatTimeDomainData(d); let s = 0; for (const v of d) s += v * v; top[i] = Math.max(top[i], Math.sqrt(s / d.length)); }); await new Promise((f) => setTimeout(f, 25)); } r.mix.disconnect(A[0]); r.vol.disconnect(A[1]); return { voice: top[0], all: top[1] }; })()`);
const f = (n: number) => n.toFixed(4), HEARD = 0.004;
const box = async (p: Page) => { const b = (await p.locator('.ptt').boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const; };
const join = async (b: typeof yes, link: string, name: string, size: [number, number]) => { const p = await open(b, new URL(link).search, size); await p.getByLabel('Your name').fill(name); await click(p, 'Join'); await p.waitForSelector('.menu.lobby', { timeout: 20000 }); return p; };
const allow = async (p: Page) => { const [x, y] = await box(p); await p.mouse.click(x, y); await click(p, 'Allow microphone'); return soon(p, `app.radio.voice.mic === 'on'`); };

try {
  const a = await open(yes); ok('no radio in the menu', await a.locator('.radio').isHidden());
  await click(a, /^Match race/); await click(a, 'Go to the start'); ok('no radio when sailing alone', await a.locator('.radio').isHidden()); await a.keyboard.press('b'); await ev(a, 'app.quit()');
  await click(a, /^Race friends/); await a.getByLabel('Your name').fill('Ann'); await click(a, 'Create room'); await a.waitForSelector('.menu.lobby');
  const link = await a.getByLabel('Invite link').inputValue(), b = await join(yes, link, 'Bo', [390, 844]);
  ok('radio in the lobby', await b.locator('.radio').isVisible() && await a.locator('.radio').isVisible());
  ok('nobody is asked for a microphone on joining', !(await ev(a, 'window.asked')) && !(await ev(b, 'window.asked')));
  { const [x, y] = await box(a); await a.mouse.click(x, y); }
  const card = await a.locator('.ask').innerText(); ok('first press explains who hears, before the browser asks', /Bo/.test(card) && !(await ev(a, 'window.asked')), card.split('\n')[0]); await shot(a, 'ask-desktop');
  await click(a, 'Allow microphone'); ok('microphone on, silent', await soon(a, `app.radio.voice.mic === 'on'`) && await ev(a, 'mics.length === 1 && !mics[0].enabled'));
  ok('voice connects', await soon(a, 'app.radio.voice.reach === 1') && await soon(b, 'app.radio.voice.in.size === 1')); await shot(a, 'lobby-desktop'); await shot(b, 'lobby-phone');

  const talk = async (from: Page, to: Page[]) => { const [x, y] = await box(from); await from.mouse.move(x, y); await from.mouse.down(); const l = await Promise.all(to.map((p) => level(p))); return { l, up: async () => { await from.mouse.up(); await from.waitForTimeout(500); } }; };
  let quiet = await level(b); ok('silence before the key is pressed', quiet.all < 1e-4, f(quiet.all));
  let t = await talk(a, [b]); ok('key down: the voice arrives', t.l[0].voice > HEARD, `voice ${f(t.l[0].voice)}, loudspeaker ${f(t.l[0].all)}`);
  ok('listener sees who talks', (await b.locator('.radio .who').innerText()) === 'Ann' && await ev(b, `document.querySelector('.radio').classList.contains('hearing')`)); await shot(b, 'lobby-phone-rx'); await t.up();
  quiet = await level(b); ok('silence after it is released', quiet.all < 1e-4 && await ev(a, '!mics[0].enabled'), f(quiet.all));

  // A third player, late, who says no to the microphone.
  const c = await join(no, link, 'Cy', [360, 740]); ok('late joiner is connected', await soon(a, 'app.radio.voice.reach === 2'));
  { const [x, y] = await box(c); await c.mouse.click(x, y); } await click(c, 'Allow microphone'); await soon(c, `app.radio.voice.mic === 'blocked'`);
  ok('refusal is explained', /Microphone blocked\. You can still listen\./.test(await c.locator('.ask').innerText())); await shot(c, 'blocked-phone'); await click(c, 'Just listen');
  t = await talk(a, [b, c]); ok('both others hear, also without a microphone', t.l.every((q) => q.voice > HEARD), t.l.map((q) => f(q.voice)).join(', ')); await t.up();

  // Into the race; the connections stay.
  await b.waitForTimeout(500); await click(b, 'I am ready'); await click(c, 'I am ready'); await a.getByRole('button', { name: 'Start', exact: true }).click();
  for (const p of [a, b, c]) await p.waitForFunction('app.session.race && app.session.t > 1', undefined, { timeout: 20000 });
  t = await talk(a, [b, c]); ok('heard in the race', t.l.every((q) => q.voice > HEARD), t.l.map((q) => f(q.voice)).join(', ')); await shot(a, 'race-desktop-tx'); await shot(b, 'race-phone-rx'); await shot(c, 'race-phone-360-rx');
  ok('sea is held back meanwhile', await ev<number>(b, 'app.sound.under.gain.value') < 0.6);

  // Two at once: the first one has it.
  ok('second microphone', await (async () => { const [x, y] = await box(b); await t.up(); await b.mouse.click(x, y); await click(b, 'Allow microphone'); return soon(b, `app.radio.voice.reach === 2`); })());
  { const [x, y] = await box(a), [u, v] = await box(b); await a.mouse.move(x, y); await b.mouse.move(u, v); await a.mouse.down(); await soon(b, `app.radio.voice.speaker?.name === 'Ann'`); await b.mouse.down(); await b.waitForTimeout(200);
    ok('busy channel stops a second speaker', await ev(b, `!app.radio.voice.talking && !mics[0].enabled`)); await shot(b, 'race-phone-busy'); await b.mouse.up(); await a.mouse.up(); await b.waitForTimeout(400); }
  await Promise.all([ev(a, `app.radio.down()`), ev(b, `app.radio.down()`)]); await a.waitForTimeout(700);
  ok('pressed at the same moment, one wins', (await Promise.all([a, b].map((p) => ev<boolean>(p, 'app.radio.voice.talking')))).filter(Boolean).length === 1); await Promise.all([ev(a, 'app.radio.up()'), ev(b, 'app.radio.up()')]); await a.waitForTimeout(500);

  // Steering with one finger while the other holds the key.
  // Nobody has steered so far: a dinghy may lie on her side by now, and then there is no tiller to hold.
  await ev(b, '(() => { const p = app.session.player; if (p.capsized) p.place(p.x, p.z, p.wind.from + 1.2, 1.5); })()'); await b.locator('.tiller').waitFor({ timeout: 5000 });
  const cdp = await b.context().newCDPSession(b), pad = (await b.locator('.tiller').boundingBox())!, [px, py] = await box(b), P = (x: number, y: number, id: number) => ({ x, y, id }), send = (type: string, touchPoints: object[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints } as never);
  const steer = P(pad.x + pad.width / 2, pad.y + 40, 1), right = P(pad.x + pad.width * 0.85, pad.y + 40, 1), key = P(px, py, 2);
  await send('touchStart', [steer]); await send('touchMove', [right]); await send('touchStart', [right, key]); await b.waitForTimeout(500);
  ok('talk and steer with two thumbs', await ev(b, 'app.radio.voice.talking && app.session.steer > 0.5')); await shot(b, 'race-phone-tx'); await send('touchEnd', [key]); await b.waitForTimeout(200);
  ok('letting go of the key keeps the helm', await ev(b, '!app.radio.voice.talking && app.session.steer > 0.5')); await send('touchStart', [right, key]); await b.waitForTimeout(200); await send('touchCancel', []); await b.waitForTimeout(200); ok('a cancelled touch releases the key', await ev(b, '!app.radio.voice.talking && !mics[0].enabled'));

  // Keyboard, and everything that must let go of the key.
  await a.keyboard.down('b'); await a.waitForTimeout(300); const held = await ev(a, 'app.radio.voice.talking && mics[0].enabled'); await a.keyboard.up('b'); ok('key B talks', !!held && !!(await ev(a, '!app.radio.voice.talking')));
  await a.keyboard.down('b'); await a.waitForTimeout(200); await ev(a, `dispatchEvent(new Event('blur'))`); ok('losing the window releases the key', await ev(a, '!app.radio.voice.talking && !mics[0].enabled')); await a.keyboard.up('b');

  // Channels.
  await c.locator('.lcd').click(); await shot(c, 'race-phone-360-sheet'); await click(c, /^Channel 77/); await b.locator('.lcd').click(); await shot(b, 'race-phone-sheet'); await b.locator('.lcd').click(); ok('others see the channel change', await soon(a, `app.room.members.find((m) => m.name === 'Cy').ch === 77`));
  // The crackle after the last words has to die away first.
  await c.locator('.lcd').click(); await c.waitForTimeout(600); t = await talk(a, [b, c]); ok('only the same channel hears', t.l[0].voice > HEARD && t.l[1].all < 1e-4, `72: ${f(t.l[0].voice)}, 77: ${f(t.l[1].all)}`); await t.up();

  // Calls without a voice.
  await a.locator('.lcd').click(); await shot(a, 'race-desktop-sheet'); await a.locator('.calls button', { hasText: 'Starboard!' }).click();
  ok('a call shows up with its sender', await b.locator('.radio .call', { hasText: 'Starboard!' }).waitFor({ timeout: 3000 }).then(() => true, () => false) && /Ann/.test(await b.locator('.radio .call').first().innerText())); await shot(b, 'race-phone-call'); ok('not on another channel', (await c.locator('.radio .call').count()) === 0);
  await a.waitForTimeout(4500); const seen = await ev<number>(b, `(() => { window.calls = 0; const f = app.room.onSay; app.room.onSay = (...q) => { window.calls++; f(...q); }; return 0; })()`); await ev(a, `for (let i = 0; i < 30; i++) app.room.said(app.room.me.id, 0, 72)`); await ev(a, `app.room.said(app.room.me.id, 99, 72)`); await b.waitForTimeout(600); const n = await ev<number>(b, 'window.calls'); ok('calls are rate limited', seen === 0 && n >= 1 && n <= 2, `${n} of 30`);
  await ev(c, `app.room.hub.send({ k: 'say', id: '${await ev(a, 'app.room.me.id')}', c: 2, ch: 72 })`); await b.waitForTimeout(500); ok('a call carries the name of its real sender', /Cy/.test(await b.locator('.radio .call').last().innerText()));
  // Junk from a peer.
  await ev(c, `for (const m of [{ k: 'key', on: true, ch: 9 }, { k: 'key', on: true }, { k: 'say', c: 'x', ch: 72 }, { k: 'say' }]) app.room.hub.send(m)`); await a.waitForTimeout(300); ok('junk is ignored', await ev(a, 'app.room.air.length === 0'));

  // A stranger who knows a peer id but is not in the room.
  const s = await open(yes); await ev(s, `(async () => { const src = performance.getEntriesByType('resource').map((e) => e.name).find((n) => /peerjs/.test(n)), { Peer } = await import(src); const p = new Peer({ host: 'localhost', port: ${PEER}, path: '/', secure: false }); await new Promise((f) => p.on('open', f)); const m = await navigator.mediaDevices.getUserMedia({ audio: true }); window.heard = 0; const q = p.call(${JSON.stringify(await ev(b, 'app.room.me.id'))}, m); q.on('iceStateChanged', () => { window.heard++; }); })()`);
  await b.waitForTimeout(6500); ok('a stranger is not answered', (await ev<number>(s, 'window.heard')) === 0 && await ev(b, 'app.radio.voice.in.size === 1 && app.radio.voice.early.length === 0')); await s.context().close();

  // Idle traffic with the key up.
  const sent = () => ev<number>(a, `(async () => { let n = 0; for (const l of app.radio.voice.out.values()) (await l.c.peerConnection.getStats()).forEach((r) => { if (r.type === 'outbound-rtp') n += r.bytesSent + (r.headerBytesSent ?? 0); }); return n; })()`), s0 = await sent(); await a.waitForTimeout(4000); ok('next to nothing is sent with the key up', (await sent() - s0) / 4 < 500, `${((await sent() - s0) / 4).toFixed(0)} B/s to two players`);

  // Back to the lobby and talk again, someone leaves, the host leaves.
  await click(c, 'Radio: channel').catch(() => {}); await ev(c, 'app.radio.fold(); app.radio.voice.tune(72)');
  await ev(a, 'app.quit()'); for (const p of [b, c]) await p.waitForSelector('.menu.lobby', { timeout: 5000 }); t = await talk(a, [b, c]); ok('heard back in the lobby', t.l.every((q) => q.voice > HEARD), t.l.map((q) => f(q.voice)).join(', ')); await t.up();
  { const [x, y] = await box(b); await b.mouse.move(x, y); await b.mouse.down(); await soon(a, `app.radio.voice.speaker?.name === 'Bo'`); const up = await level(a); ok('a guest reaches the host', up.voice > HEARD, f(up.voice)); await click(b, 'Back').catch(() => {}); await ev(b, 'app.room && app.leaveRoom()'); }
  ok('leaving stops the microphone', await ev(b, `mics.length > 0 && mics.every((m) => m.readyState === 'ended')`) && await b.locator('.radio').isHidden()); ok('leaving frees the channel', await soon(a, 'app.room.air.length === 0 && app.radio.voice.speaker === null'));
  const d = await join(yes, link, 'Di', [390, 664]); ok('another late joiner', await soon(a, 'app.radio.voice.reach === 2') && await allow(d) && await soon(d, 'app.radio.voice.reach === 2')); await shot(d, 'lobby-phone-664');
  await ev(d, `app.profile.settings.radio = false; app.applySettings()`); ok('radio off in the settings: microphone stopped, others see it', await ev(d, `mics.every((m) => m.readyState === 'ended') && document.querySelector('.radio').hidden`) && await soon(a, `app.room.members.find((m) => m.name === 'Di').ch === 0 && app.radio.voice.out.size === 1`));
  await ev(d, `app.profile.settings.radio = true; app.applySettings()`); await ev(d, 'app.radio.down()'); ok('and on again', await soon(a, 'app.radio.voice.reach === 2') && await soon(d, `app.radio.voice.mic === 'on'`));
  await ev(a, 'app.leaveRoom()'); ok('host leaves: the microphone stops', await ev(a, `mics.every((m) => m.readyState === 'ended')`)); await d.waitForSelector('.menu.friends', { timeout: 30000 }); ok('and the guests\' too', await ev(d, `mics.every((m) => m.readyState === 'ended') && document.querySelector('.radio').hidden`));
} catch (e) { ok('run', false, (e as Error).message); }
ok('no page errors', errors.length === 0, [...new Set(errors)].slice(0, 5).join(' | '));
await yes.close(); await no.close(); await vite.close(); process.exit(failed ? 1 : 0);
