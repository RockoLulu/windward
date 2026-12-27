/**
 * The worlds from the air: pictures from a free camera, gathered on one sheet, or frame times along a straight flight.
 * node tools/air.ts out.png '[{"region":"sweden","hour":14,"weather":"fair","x":0,"z":0,"h":300,"hd":40,"pitch":-12}]' http://localhost:5340/
 * With "fly": seconds at 60 m/s are flown and measured instead; "tier":"low" is the quality of a phone, "vw" and "vh" the size of the picture.
 */
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const [out = 'shots/air.png', json = '[{}]', url = 'http://localhost:5340/', cols = '3'] = process.argv.slice(2);
const list = JSON.parse(json) as Record<string, any>[], shots: { png: string; label: string }[] = [];
mkdirSync(dirname(out), { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-precise-memory-info'] });
let page: Page | null = null, was = '';
for (const o of list) {
  const w = o.vw ?? 800, h = o.vh ?? 500, tier = o.tier ?? 'high', key = JSON.stringify([o.region, o.weather, o.hour, tier, w, h, o.boat, o.eval]);
  if (key !== was) {
    was = key; await page?.close(); page = await browser.newPage({ locale: 'en-US', viewport: { width: w, height: h }, deviceScaleFactor: o.dpr ?? 1 });
    page.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 600)); }); page.on('pageerror', (e) => console.log('pageerror', e.message));
    await page.addInitScript((t) => { try { const k = 'windward.air'; if (!sessionStorage.getItem(k)) sessionStorage.setItem(k, t); } catch { /* */ } }, tier);
    await page.goto(url); await page.waitForFunction('window.app');
    // The quality is read once, when the page opens.
    if (await page.evaluate((t) => { const P = (window as any).app.profile; if (P.settings.quality === t) return false; P.settings.quality = t; (window as any).app.save(); return true; }, tier)) { await page.reload(); await page.waitForFunction('window.app'); }
    await page.evaluate((q) => {
      const app = (window as any).app, P = app.profile; P.boat = q.boat ?? 'rib'; P.region = q.region ?? 'sweden'; app.startCruise({ weather: q.weather ?? 'fair', hour: q.hour ?? 14, from: '' }); app.hud.root.hidden = true; app.view.adapt = () => {};
      const v = app.view, s = app.session, mv = v.moveCamera.bind(v); s.paused = true;
      v.moveCamera = (e: any, b: any, dt: number, t: number) => { mv(e, b, dt, t); const c = (window as any).air; if (!c) return; const a = c.hd * Math.PI / 180, p = c.pitch * Math.PI / 180, C = v.camera; C.position.set(c.x, c.h, c.z); C.up.set(0, 1, 0); C.lookAt(c.x + Math.sin(a) * Math.cos(p), c.h + Math.sin(p), c.z - Math.cos(a) * Math.cos(p)); C.rotateZ((c.roll ?? 0) * Math.PI / 180); if (c.fov) C.fov = c.fov; C.near = c.near ?? 1; C.far = 120000; C.updateProjectionMatrix(); const A = v.atm; if (A.aloft && !A.held) { A.held = A.aloft.bind(A); A.aloft = () => {}; } A.held?.(c.h, 0, 0); };
      if (q.eval) (0, eval)(q.eval);
    }, o as any); await page.waitForTimeout(1500);
  }
  await page!.evaluate((q) => { const app = (window as any).app, p = app.session.player, c = { x: 0, z: 0, h: 300, hd: 0, pitch: -12, ...q }; (window as any).air = c; p.x = c.x; p.z = c.z; app.view.cut(); }, o as any);
  if (o.fly) {
    const r = await page!.evaluate((q) => new Promise<any>((done) => {
      const app = (window as any).app, c = (window as any).air, p = app.session.player, a = c.hd * Math.PI / 180, R = app.view.renderer, ms: number[] = [], cpu: number[] = [], V = q.speed ?? 60; let t0 = 0, last = 0, calls = 0, tris = 0, n = 0; R.info.autoReset = false;
      const d = app.view.draw.bind(app.view); app.view.draw = (...z: any[]) => { const s = performance.now(); R.info.reset(); d(...z); if (q.finish) { const g = R.getContext(), px = new Uint8Array(4); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); } cpu.push(performance.now() - s); calls += R.info.render.calls; tris += R.info.render.triangles; n++; };
      const heap0 = (performance as any).memory?.usedJSHeapSize ?? 0, g0 = R.info.memory.geometries, x0 = R.info.memory.textures;
      const f = (now: number) => { if (!t0) { t0 = last = now; } else { ms.push(now - last); const dt = Math.min(0.1, (now - last) / 1000); last = now; c.x += Math.sin(a) * V * dt; c.z -= Math.cos(a) * V * dt; p.x = c.x; p.z = c.z; }
        if (now - t0 < q.fly * 1000) requestAnimationFrame(f); else { app.view.draw = d; const S = (l: number[]) => { const z = l.slice(3).sort((u, v) => u - v), at = (k: number) => +z[Math.min(z.length - 1, Math.floor(k * z.length))].toFixed(1); return { mean: +(z.reduce((u, v) => u + v, 0) / z.length).toFixed(1), p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1), over30: z.filter((u) => u > 30).length }; };
          done({ frames: ms.length, frame: S(ms), draw: S(cpu), calls: Math.round(calls / n), ktris: Math.round(tris / n / 1000), heapMB: +(((performance as any).memory?.usedJSHeapSize ?? 0) / 1e6 - heap0 / 1e6).toFixed(1), geometries: R.info.memory.geometries - g0, textures: R.info.memory.textures - x0 }); } };
      requestAnimationFrame(f); }), o as any);
    console.log(o.label ?? '', JSON.stringify({ region: o.region, tier, h: o.h ?? 300 }), JSON.stringify(r)); continue;
  }
  await page!.waitForTimeout(o.wait ?? 700);
  const label = o.label ?? `${o.region ?? 'sweden'} ${o.h ?? 300} m ${o.hour ?? 14} h ${o.weather ?? 'fair'}${tier === 'low' ? ' phone' : ''}`; shots.push({ png: (await page!.screenshot()).toString('base64'), label });
  console.log(label, JSON.stringify(await page!.evaluate(() => { const r = (window as any).app.view.renderer.info.render; return { calls: r.calls, tris: r.triangles }; })));
}
await page?.close();
if (shots.length === 1) writeFileSync(out, Buffer.from(shots[0].png, 'base64'));
else if (shots.length) {
  const n = Math.min(Number(cols), shots.length), sheet = await browser.newPage({ viewport: { width: 640 * n, height: 100 } });
  await sheet.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(${n},1fr);gap:2px;font:14px sans-serif">${shots.map((s) => `<div style="position:relative"><img style="width:100%;display:block" src="data:image/png;base64,${s.png}"><b style="position:absolute;left:4px;top:2px;color:#fff;text-shadow:0 0 3px #000">${s.label}</b></div>`).join('')}</body>`);
  await sheet.screenshot({ path: out, fullPage: true });
}
await browser.close();
