/** Browser test for getting into a room when things go wrong on the way: sleeping phones, lost lines, networks that keep the devices apart. PORT is optional. */
import { tmpdir } from 'node:os';
import { chromium, type Page } from 'playwright-core';
import { PeerServer } from 'peer';
import { createServer } from 'vite';

const PORT = Number(process.env.PORT ?? 5194), PEER = PORT + 4000;
Object.assign(process.env, { VITE_PEER_HOST: 'localhost', VITE_PEER_PORT: String(PEER), VITE_PEER_PATH: '/', VITE_PEER_SECURE: 'false' });
// Like the public broker, and unlike this package, greet a device that takes over its own name.
PeerServer({ port: PEER, path: '/' }).on('connection', (c) => c.getSocket()?.send(JSON.stringify({ type: 'OPEN' })));
const vite = await createServer({ cacheDir: `${tmpdir()}/windward-vite-${PORT}`, server: { port: PORT, strictPort: true, host: 'localhost' }, logLevel: 'error' }); await vite.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
let failed = 0; const errors: string[] = [];
const ok = (name: string, pass: boolean, info = '') => { console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${info ? `  (${info})` : ''}`); if (!pass) failed++; };
const ev = <T = boolean>(p: Page, code: string) => p.evaluate(code) as Promise<T>;
const soon = (p: Page, e: string, timeout = 15000) => p.waitForFunction(e, null, { timeout }).then(() => true, () => false);
const open = async (path = '', before = '') => {
  const p = await (await browser.newContext({ locale: 'en-US', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage(); p.on('pageerror', (e) => errors.push(e.message));
  if (before) await p.addInitScript(before); await p.goto(`http://localhost:${PORT}/${path}`); await p.waitForFunction('window.app'); return p;
};
const host = async () => { const p = await open(); await ev(p, 'app.menus.friends()'); await p.getByRole('button', { name: 'Create room' }).click(); await soon(p, 'app.room && app.menus.page === "lobby"'); return { p, code: await ev<string>(p, 'app.room.code') }; };
const guest = async (code: string, before = '') => { const p = await open(`?join=${code}`, before); await p.getByRole('button', { name: 'Join', exact: true }).click(); return p; };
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
ok('no page errors', !errors.length, [...new Set(errors)].slice(0, 3).join(' | '));
await browser.close(); await vite.close(); process.exit(failed ? 1 : 0);
