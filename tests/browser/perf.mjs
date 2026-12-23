// Measures the real build: download size, time to the first useful page, and
// the script time of each frame in a lesson. This machine draws WebGL without
// a graphics chip, so its frame rate says little about a phone. Script time
// does carry over, so it is measured with the processor slowed down 4 times.
// Usage: npm run build && node tests/browser/perf.mjs
import { join } from 'node:path';
import { serve, launch, ready, ride } from './kit.mjs';

const root = new URL('../../', import.meta.url).pathname, site = await serve(join(root, 'dist')), PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const mid = (a, q = 0.5) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))];

async function load(browser, slow, net) {
  const ctx = await browser.newContext(PHONE), page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable'); await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow });
  if (net) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: (9e6 / 8), uploadThroughput: (1.5e6 / 8) });
  let bytes = 0; cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; });
  const t = Date.now(); await page.goto(site.url); await page.waitForFunction(() => document.querySelector('.sentence')?.textContent.length > 5, null, { polling: 30 }); const shown = Date.now() - t; await ready(page);
  const done = Date.now() - t, heap = await page.evaluate(() => Math.round(performance.memory.usedJSHeapSize / 1e6));
  await ctx.close(); return { shown, done, MB: Number((bytes / 1e6).toFixed(2)), heapMB: heap };
}

async function lesson(browser, slow) {
  const ctx = await browser.newContext(PHONE), page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
  await page.goto(`${site.url}/?speed=4`); await ready(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow });
  await page.evaluate(() => { window.frames = []; const real = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => real((t) => { const a = performance.now(); f(t); window.frames.push(performance.now() - a); }); });
  await page.click('#learn'); await ride(page);
  const f = await page.evaluate(() => window.frames), s = await page.evaluate(() => ({ ...app.stage.stats, heap: Math.round(performance.memory.usedJSHeapSize / 1e6), draws: app.stage.world.renderer.info.render }));
  await ctx.close(); return { frames: f.length, medianMs: Number(mid(f).toFixed(1)), p95Ms: Number(mid(f, 0.95).toFixed(1)), over16ms: `${((100 * f.filter((x) => x > 16.7).length) / f.length).toFixed(1)} %`, longestMs: Math.round(Math.max(...f)), heapMB: s.heap, lastFrame: { draws: s.draws.calls, triangles: s.draws.triangles } };
}

const browser = await launch();
const out = {};
out['load, this machine, no limits'] = await load(browser, 1, false);
out['load, processor 4x slower, 9 Mbit/s and 60 ms'] = await load(browser, 4, true);
[out['lesson, this machine'], out['lesson, processor 4x slower']] = await Promise.all([lesson(browser, 1), lesson(browser, 4)]);
console.log(JSON.stringify(out, null, 1));
await browser.close(); site.close();
