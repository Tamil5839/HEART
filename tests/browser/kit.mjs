// Small helpers for the browser tests: a static server and a rider.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { createRequire } from 'node:module';

const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.gz': 'application/octet-stream' };

// What claude.use() gives on a private page, as far as the app uses it. The
// store first shows an older state that it kept, then the real one, and then
// every write. What it gives is frozen.
function tools() {
  const rows = new Map([['pictures', { A1: 'good', A2: 'good', rev: 2 }]]), hear = [], frozen = (v) => { if (v && typeof v === 'object') { Object.values(v).forEach(frozen); Object.freeze(v); } return v; };
  const state = (fromCache, list) => ({ metadata: { fromCache }, docs: [...list].map(([id, d]) => ({ id, exists: true, data: () => frozen(structuredClone(d)) })) });
  const db = Object.freeze({ collection: (name) => { if (name !== 'trial') throw new Error(name); return { onSnapshot: (next) => { setTimeout(() => next(state(true, [['pictures', { A1: 'good', rev: 1 }]])), 20); setTimeout(() => { hear.push(next); next(state(false, rows)); }, 120); return () => {}; }, doc: (id) => ({ set: async (d) => { await new Promise((ok) => setTimeout(ok, 30)); rows.set(id, structuredClone(d)); const now = state(false, new Map(rows)); setTimeout(() => hear.forEach((f) => f(now)), 60); } }) }; } });
  const claude = window.claude = { rows, saved: [], refuse: false, use: async (name) => (name === 'db' ? db : name === 'downloads' ? Object.freeze({ save: async ({ filename, data }) => { if (claude.refuse) throw new Error('no'); claude.saved.push([filename, await data.text()]); } }) : null) };
}
export async function serve(dir) {
  const s = createServer(async (q, r) => {
    // A frame with the size of a phone, for a browser with a window that cannot be so narrow.
    const f = /^\/phone-frame\?(\d+)x(\d+)&(.*)$/.exec(q.url); if (f) { r.writeHead(200, { 'content-type': 'text/html' }); r.end(`<!doctype html><body style="margin:0"><iframe style="border:0;display:block;width:${f[1]}px;height:${f[2]}px" src="${decodeURIComponent(f[3]).replace(/["<>&]/g, (c) => `&#${c.charCodeAt(0)};`)}"></iframe>`); return; }
    const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/\/$/, '/index.html');
    if (p === '/blocked.html') { // the app in a browser that refuses to store anything
      const page = String(await readFile(join(dir, 'index.html'))); r.writeHead(200, { 'content-type': 'text/html' }); r.end(page.replace('<head>', "<head><script>Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('The operation is insecure.', 'SecurityError'); } })</script>")); return;
    }
    if (p === '/private.html') { // the copy for a private page, with stand-ins for the tools of that page
      const page = String(await readFile(join(dir, 'private/index.html'))); r.writeHead(200, { 'content-type': 'text/html' }); r.end(page.replace('<head>', () => `<head><script>(${tools})()</script>`)); return;
    }
    try { const b = await readFile(join(dir, p)); r.writeHead(200, { 'content-type': TYPE[extname(p)] || 'application/octet-stream' }); r.end(b); } catch { r.writeHead(p === '/favicon.ico' ? 204 : 404); r.end(); }
  });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() };
}

export function chromium() {
  const require = createRequire(import.meta.url);
  try { return require('playwright').chromium; } catch { throw new Error('Install Playwright first: npm i -D playwright && npx playwright install chromium'); }
}
// Software WebGL, so that the tests also run on a machine without a GPU.
export const launch = (extra = {}) => chromium().launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'], ...extra });

export const ready = (page) => page.waitForFunction('window.app && app.plan.options && !document.querySelector("#plan-page.busy")', null, { timeout: 45000 });
export const text = (page, sel) => page.locator(sel).innerText();

// Plays a lesson or a check until another page shows. wrong = decisions to get
// wrong the first time. Returns what was on screen.
export async function ride(page, { wrong = [], keys = false, alarmWrong = false, slip = false, stopAt = null } = {}) {
  const seen = [], missed = new Set();
  let last = '', slipped = false, written = false;
  for (let n = 0; n < 4000; n++) {
    const s = await page.evaluate(() => {
      const u = document.getElementById('ride-ui'), q = (x) => u.querySelector(x), strip = q('.strip'), r = q('.caption-line')?.getBoundingClientRect(); let covered = false;
      if (r?.width && q('.caption-line').textContent) { strip.style.pointerEvents = 'auto'; covered = !document.elementFromPoint(r.left + 6, r.top + 13)?.closest('.strip'); strip.style.pointerEvents = ''; } // can the person read it?
      return { covered, on: document.body.dataset.screen === 'ride', step: u.dataset.step, k: u.dataset.k ? Number(u.dataset.k) : NaN, line: q('.caption-line')?.textContent, sub: q('.caption-sub')?.textContent,
        exits: [...u.querySelectorAll('.exit:not([disabled])')].map((e) => ({ right: e.dataset.right === '1', name: e.getAttribute('aria-label') })),
        chips: [...u.querySelectorAll('.strip .chip')].filter((c) => !u.querySelector('.strip .chip.ok, .strip .chip.no')).map((c) => c.textContent), write: Boolean(q('.write .chip:not([disabled])')) };
    });
    s.k ??= NaN; // WebDriver sends NaN as null
    if (!s.on) return seen;
    const id = `${s.step}|${s.k}|${s.line}`;
    if (s.covered) throw new Error(`Something lies on top of the instruction "${s.line}"`);
    if (id !== last) { seen.push(s); last = id; }
    if (stopAt && stopAt(s)) return seen;
    if (s.exits.length) {
      const bad = wrong.includes(s.k) && !missed.has(s.k); if (bad) missed.add(s.k);
      if (keys && !bad) { const want = s.exits.find((e) => e.right).name; await page.keyboard.press(/left/.test(want) ? 'ArrowLeft' : /right/.test(want) ? 'ArrowRight' : 'ArrowUp'); }
      else await page.evaluate((r) => document.querySelector(`.exit[data-right="${r}"]:not([disabled])`)?.click(), bad ? 0 : 1);
      await page.waitForTimeout(60); continue;
    }
    if (s.chips.length) {
      const own = await page.evaluate(() => app.lesson.worst.miss.alarm.name);
      await page.evaluate((t) => [...document.querySelectorAll('.strip .chip')].find((c) => c.textContent === t).click(), alarmWrong ? s.chips.find((c) => c !== own) : own); continue;
    }
    if (s.write && !written) {
      written = true;
      const words = await page.evaluate(() => app.lesson.guide.moments.map((m) => m.short));
      for (const w of words) {
        if (slip && !slipped) { slipped = true; await page.evaluate((all) => [...document.querySelectorAll('.write .chip:not([disabled])')].find((c) => !all.includes(c.textContent)).click(), words); seen.slip = await page.evaluate(() => document.querySelectorAll('.write .chip.no').length); }
        await page.evaluate((t) => [...document.querySelectorAll('.write .chip:not([disabled])')].find((c) => c.textContent === t).click(), w); await page.waitForTimeout(30);
      }
      await page.waitForTimeout(150); continue;
    }
    await page.waitForTimeout(25);
  }
  throw new Error(`the lesson did not end; last: ${last}`);
}
