/**
 * Screenshots from the running dev server, for looking at boats and weather without sailing there.
 * node tools/shot.ts out.png '{"mode":"cruise","boat":"swan60","weather":"fresh","hour":14,"twa":100,"secs":20,"cam":"chase","w":1280,"h":800}'
 */
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const [out = 'shots/out.png', json = '{}', url = 'http://localhost:5180/'] = process.argv.slice(2);
const many = JSON.parse(json) as Record<string, unknown> | Record<string, unknown>[];
mkdirSync(dirname(out), { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
let n = 0;
for (const o of Array.isArray(many) ? many : [many]) {
  const mobile = !!o.mobile, page = await browser.newPage({ locale: o.lang === 'de' ? 'de-DE' : 'en-US', viewport: { width: Number(o.w ?? 1280), height: Number(o.h ?? 800) }, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(m.type(), m.text().slice(0, 400)); });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(url); await page.waitForFunction('window.app');
  await page.evaluate((q) => {
    const app = (window as any).app, P = app.profile;
    P.boat = q.boat ?? 'laser'; P.settings.autoTrim = q.auto ?? true; if (q.region) P.region = q.region; if (q.color) P.color = q.color;
    app.view.adapt = () => {};
    if (q.mode === 'race') app.startRace({ format: q.format ?? 'match', course: q.course ?? 'wl', laps: 1, weather: q.weather ?? 'fair', skill: 'national' });
    else if (q.mode === 'cruise') app.startCruise({ weather: q.weather ?? 'fair', hour: q.hour ?? 14, from: q.from ?? 'Hemön Marina' });
    else app.showBoat();
    if (q.eval) (0, eval)(q.eval);
    const s = app.session, p = s.player;
    if (q.at) { p.x = q.at[0]; p.z = q.at[1]; }
    if (q.twa !== undefined) { s.env.wind(p.x, p.z, p.wind); const hd = p.wind.from - q.twa * Math.PI / 180; p.place(p.x, p.z, hd, 2); p.y += s.env.waves.height(p.x, p.z, 1, 1); s.hold = hd; if (q.kite) p.c.kite = true; if (q.board !== undefined) p.c.board = q.board; }
    if (q.steer !== undefined) s.steer = q.steer;
    if (q.mode) for (let i = 0; i < 120 * (q.secs ?? 8); i++) { s.fixed(); if (i % 6 === 0) { for (const b of s.boats) if (Math.hypot(b.x - p.x, b.z - p.z) < 200) app.view.wake.track(b, 0.05); app.view.wake.render(app.view.renderer, 0.05, p.x, p.z); } }
    app.view.mode = q.cam ?? 'chase'; app.view.yaw = q.yaw ?? 0; app.view.tilt = q.tilt ?? 0; app.view.zoom = q.zoom ?? 1; app.view.cut(); app.view.idle = -1e9;
    // Free camera in boat axes: eye and tgt as [forward, up, starboard] metres.
    if (q.eye) { const v = app.view, mv = v.moveCamera.bind(v); v.moveCamera = (e: any, b: any, dt: number, t: number) => { mv(e, b, dt, t); const h = b.heading, f = (a: number[]) => [b.x + Math.sin(h) * a[0] + Math.cos(h) * a[2], b.waterY + a[1], b.z - Math.cos(h) * a[0] + Math.sin(h) * a[2]]; v.camera.position.set(...f(q.eye as number[])); v.camera.lookAt(...f((q.tgt ?? [0, 0.8, 0]) as number[])); v.camera.fov = q.fov ?? 40; v.camera.updateProjectionMatrix(); }; }
    if (q.page) app.menus[q.page as string](() => {});
    if (q.nohud) app.hud.root.hidden = true;
  }, o as any);
  await page.waitForTimeout(Number(o.wait ?? 1200));
  const f = Array.isArray(many) ? out.replace(/\.png$/, `-${n++}.png`) : out;
  await page.screenshot({ path: f }); console.log(f, await page.evaluate(() => { const p = (window as any).app.session.player; return `stw ${(p.stw * 1.944).toFixed(1)} heel ${(p.heel * 57.3).toFixed(0)} twa ${(p.twa * 57.3).toFixed(0)} pitch ${(p.pitch * 57.3).toFixed(1)}`; }));
  await page.close();
}
await browser.close();
