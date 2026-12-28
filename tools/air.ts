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
  const w = o.vw ?? 800, h = o.vh ?? 500, tier = o.tier ?? 'high', key = JSON.stringify([o.region, o.weather, o.hour, tier, w, h, o.boat, o.eval, o.crew, o.from, o.quay]);
  if (key !== was) {
    was = key; await page?.close(); page = await browser.newPage({ locale: 'en-US', viewport: { width: w, height: h }, deviceScaleFactor: o.dpr ?? 1 });
    page.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 600)); }); page.on('pageerror', (e) => console.log('pageerror', e.message));
    await page.addInitScript((t) => { try { const k = 'windward.air'; if (!sessionStorage.getItem(k)) sessionStorage.setItem(k, t); } catch { /* */ } }, tier);
    await page.goto(url); await page.waitForFunction('window.app');
    // The quality is read once, when the page opens.
    if (await page.evaluate((t) => { const P = (window as any).app.profile; if (P.settings.quality === t) return false; P.settings.quality = t; (window as any).app.save(); return true; }, tier)) { await page.reload(); await page.waitForFunction('window.app'); }
    await page.evaluate((q) => {
      const app = (window as any).app, P = app.profile; P.boat = q.boat ?? 'rib'; P.region = q.region ?? 'sweden'; const go = () => app.startCruise({ weather: q.weather ?? 'fair', hour: q.hour ?? 14, from: q.from ?? '' }); go(); app.session.player.spec.crew.n = q.crew ?? app.session.player.spec.crew.n; if (q.crew) go(); app.hud.root.hidden = !q.hud; app.view.adapt = () => {};
      const v = app.view, s = app.session, mv = v.moveCamera.bind(v); s.paused = true;
      v.moveCamera = (e: any, b: any, dt: number, t: number) => { mv(e, b, dt, t); const c = (window as any).air; if (!c) { v.idle = -1e9; return; } const a = c.hd * Math.PI / 180, p = c.pitch * Math.PI / 180, C = v.camera; C.position.set(c.x, c.h, c.z); C.up.set(0, 1, 0); C.lookAt(c.x + Math.sin(a) * Math.cos(p), c.h + Math.sin(p), c.z - Math.cos(a) * Math.cos(p)); C.rotateZ((c.roll ?? 0) * Math.PI / 180); if (c.fov) C.fov = c.fov; C.near = c.near ?? 1; C.far = 120000; C.updateProjectionMatrix(); const A = v.atm; if (A.aloft && !A.held) { A.held = A.aloft.bind(A); A.aloft = () => {}; } A.held?.(c.h, 0, 0); };
      if (q.eval) (0, eval)(q.eval);
      if (q.quay !== undefined) return import('/src/sim/ports.ts' as string).then((P: any) => { const p = s.player, all = P.ports().flatMap((o: any) => o.berths.map((b: any) => ({ b, o }))).filter((e: any) => e.b.kind === 'quay' && P.suits(e.b, p.spec, p.draft)), e = all[q.quay % all.length]; if (!e) { console.error('no quay'); return; } p.x = e.b.x; p.z = e.b.z; s.dock.near = e.o; s.dock.easy(e.b.id, true); });
    }, o as any); await page.waitForTimeout(1500);
  }
  await page!.evaluate((q) => { const app = (window as any).app, p = app.session.player, c = { x: 0, z: 0, h: 300, hd: 0, pitch: -12, ...q }; (window as any).air = q.cam ? null : c; if (q.cam) return; p.x = c.x; p.z = c.z; app.view.cut(); }, o as any);
  // "quay" makes her fast at the n-th quay she fits. With "cam" the aircraft itself flies here at 105 knots in one of the game's own views; "secs" of flight first, "c" for the controls, "afloat" to begin on the water, or where the glider stands.
  await page!.evaluate((q) => {
    const app = (window as any).app, v = app.view, s = app.session, p = s.player, a = (q.hd ?? 0) * Math.PI / 180; if (!q.cam) return; (window as any).air = null; v.mode = q.cam; v.yaw = q.yaw ?? 0; v.tilt = q.tilt ?? 0; v.zoom = q.zoom ?? 1; v.idle = -1e9; if (q.from || q.quay !== undefined) { s.paused = false; v.cut(); return; } s.dock = null;
    p.capsized = false; const soar = p.spec.id === 'glider', E = p.engine; if (soar) p.c.engine = q.c?.engine ?? (q.afloat ? 2 : 0); if (!soar || q.x !== undefined || !q.afloat) E.reset?.(); if (!soar || q.x !== undefined || !q.afloat) p.place(q.x ?? p.x, q.z ?? p.z, a, q.v ?? (q.afloat ? 0 : soar ? 28.5 : 54)); if (!q.afloat) { p.y = (q.h ?? 300) + p.cg0y; E.lever = q.c?.motor ?? 0.6; if (q.trim) Object.assign(E, { trimmed: q.trim, elevator: q.trim, aloft: 1, lifted: 1 }); if (!soar) { E.rpm = 2000; E.w = p.spec.id === 'racer' ? 340 : 209; } else { E.gear = q.c?.skegs ? 1 : 0; E.out = p.c.engine ? 1 : 0; E.runs = p.c.engine === 2; E.aloft = 1; E.past = 28.5; if (E.runs) E.w = 250; } }
    Object.assign(p.c, { assist: true, motor: q.afloat || soar && p.c.engine !== 2 ? 0 : soar ? 1 : 0.6, steer: 0, stick: 0, flaps: 0, skegs: soar ? !!q.afloat : p.c.skegs }, q.c ?? {}); s.steer = q.c?.steer ?? 0;
    for (let i = 0; i < 120 * (q.secs ?? 3); i++) { s.steer = q.c?.steer ?? 0; Object.assign(p.c, q.c ?? {}); s.fixed(); if (i % 4 === 0) { v.wake.track(p, 1 / 30); v.spray.boat(p, 1 / 30); v.spray.update(1 / 30, p.wind.x, p.wind.z, 900); v.wake.render(v.renderer, 1 / 30, p.x, p.z); } }
    v.cut(); v.idle = -1e9;
    s.paused = !!q.still;
  }, o as any);
  if (o.fly) {
    const r = await page!.evaluate((q) => new Promise<any>((done) => {
      const app = (window as any).app, c = (window as any).air, p = app.session.player, a = (c?.hd ?? 0) * Math.PI / 180, R = app.view.renderer, ms: number[] = [], cpu: number[] = [], slow: number[][] = [], V = q.speed ?? 60; let t0 = 0, last = 0, calls = 0, tris = 0, n = 0; R.info.autoReset = false;
      const d = app.view.draw.bind(app.view); app.view.draw = (...z: any[]) => { const s = performance.now(); R.info.reset(); d(...z); if (q.finish) { const g = R.getContext(), px = new Uint8Array(4); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); } cpu.push(performance.now() - s); calls += R.info.render.calls; tris += R.info.render.triangles; n++; };
      const heap0 = (performance as any).memory?.usedJSHeapSize ?? 0, g0 = R.info.memory.geometries, x0 = R.info.memory.textures;
      const f = (now: number) => { if (!t0) { t0 = last = now; } else { ms.push(now - last); const dt = Math.min(0.1, (now - last) / 1000); last = now; if (dt > 0.045) slow.push([Math.round(now - t0), Math.round(dt * 1000), R.info.memory.geometries - g0]); if (c) { c.x += Math.sin(a) * V * dt; c.z -= Math.cos(a) * V * dt; p.x = c.x; p.z = c.z; } }
        if (now - t0 < q.fly * 1000) requestAnimationFrame(f); else { app.view.draw = d; const S = (l: number[]) => { const z = l.slice(3).sort((u, v) => u - v), at = (k: number) => +z[Math.min(z.length - 1, Math.floor(k * z.length))].toFixed(1); return { mean: +(z.reduce((u, v) => u + v, 0) / z.length).toFixed(1), p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1), over30: z.filter((u) => u > 30).length }; };
          done({ slow, frames: ms.length, frame: S(ms), draw: S(cpu), calls: Math.round(calls / n), ktris: Math.round(tris / n / 1000), heapMB: +(((performance as any).memory?.usedJSHeapSize ?? 0) / 1e6 - heap0 / 1e6).toFixed(1), geometries: R.info.memory.geometries - g0, textures: R.info.memory.textures - x0 }); } };
      requestAnimationFrame(f); }), o as any);
    console.log(o.label ?? '', JSON.stringify({ region: o.region, tier, h: o.h ?? 300 }), JSON.stringify(r)); continue;
  }
  await page!.waitForTimeout(o.wait ?? 700);
  const label = o.label ?? `${o.region ?? 'sweden'} ${o.h ?? 300} m ${o.hour ?? 14} h ${o.weather ?? 'fair'}${tier === 'low' ? ' phone' : ''}`; if (process.env.EACH) writeFileSync(`${process.env.EACH}-${label}.png`, await page!.screenshot()); shots.push({ png: (await page!.screenshot()).toString('base64'), label });
  console.log(label, JSON.stringify(await page!.evaluate(() => { const r = (window as any).app.view.renderer.info.render; const p = (window as any).app.session.player; return { calls: r.calls, tris: r.triangles, kn: +(Math.hypot(p.vx, p.vz) * 1.944).toFixed(0), y: +p.y.toFixed(1), bank: +(p.heel * 57.3).toFixed(0), pitch: +(p.pitch * 57.3).toFixed(1), mishap: p.engine?.mishap }; })));
}
await page?.close();
if (shots.length === 1) writeFileSync(out, Buffer.from(shots[0].png, 'base64'));
else if (shots.length) {
  const n = Math.min(Number(cols), shots.length), sheet = await browser.newPage({ viewport: { width: 640 * n, height: 100 } });
  await sheet.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(${n},1fr);gap:2px;font:14px sans-serif">${shots.map((s) => `<div style="position:relative"><img style="width:100%;display:block" src="data:image/png;base64,${s.png}"><b style="position:absolute;left:4px;top:2px;color:#fff;text-shadow:0 0 3px #000">${s.label}</b></div>`).join('')}</body>`);
  await sheet.screenshot({ path: out, fullPage: true });
}
await browser.close();
