// The part of the Playwright API that the flows use, on top of WebDriver.
// So the same flows also run in Safari's engine:
//   Linux: apt install webkit2gtk-driver xvfb   (WebKitWebDriver + MiniBrowser)
//   Mac:   safaridriver --enable                (real Safari, one page at a time)
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MINI = '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser', wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';
const KEYS = { ArrowLeft: '\uE012', ArrowUp: '\uE013', ArrowRight: '\uE014', ArrowDown: '\uE015', Home: '\uE011', End: '\uE010', Enter: '\uE007', Escape: '\uE00C' };
const FIND = `function find(sel) { const m = /^(.*):has-text\\("(.*)"\\)$/.exec(sel), all = [...document.querySelectorAll(m ? m[1] : sel)]; return m ? all.filter((e) => e.textContent.includes(m[2])) : all; }
function seen(e) { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; }`;

class Page {
  constructor(base, id, opts, context) { this.path = `/session/${id}`; this.base = base; this.opts = opts; this.ctx = context; this.limit = 15000; this.on = () => {}; const p = this;
    this.keyboard = { press: (k) => p.keys(KEYS[k] || k) };
    this.mouse = { at: [0, 0], async move(x, y, { steps = 1 } = {}) { x = Math.max(0, Math.min(p.size[0] - 1, x)); y = Math.max(0, Math.min(p.size[1] - 1, y)); const [a, b] = this.at; this.at = [x, y]; await p.pointer([...Array(steps)].map((_, i) => ({ type: 'pointerMove', duration: 16, origin: 'viewport', x: Math.round(a + ((x - a) * (i + 1)) / steps), y: Math.round(b + ((y - b) * (i + 1)) / steps) }))); }, down: () => p.pointer([{ type: 'pointerDown', button: 0 }]), up: () => p.pointer([{ type: 'pointerUp', button: 0 }]) };
  }
  async call(method, path, body) {
    const r = await fetch(this.base + this.path + path, { method, headers: { 'content-type': 'application/json' }, body: method === 'POST' ? JSON.stringify(body || {}) : undefined }), j = await r.json();
    if (j.value?.error) throw new Error(`WebDriver ${path}: ${j.value.error}: ${j.value.message}`); return j.value;
  }
  pointer(actions) { return this.call('POST', '/actions', { actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions }] }); }
  keys(k) { return this.call('POST', '/actions', { actions: [{ type: 'key', id: 'keys', actions: [{ type: 'keyDown', value: k }, { type: 'keyUp', value: k }] }] }); }
  evaluate(f, arg) { return this.call('POST', '/execute/sync', { script: typeof f === 'string' ? `return (${f})` : `return (${f})(arguments[0])`, args: [arg ?? null] }); }
  setDefaultTimeout(ms) { this.limit = ms; }
  waitForTimeout(ms) { return wait(ms); }
  async waitForFunction(f, arg, { timeout = this.limit } = {}) { const end = Date.now() + timeout; let why = ''; for (;;) { try { if (await this.evaluate(f, arg)) return; } catch (e) { why = e.message; } if (Date.now() > end) throw new Error(`Timeout: ${JSON.stringify(arg)} ${String(f).slice(-160)} ${why}`); await wait(40); } }
  waitForSelector(sel, { state = 'visible', timeout } = {}) { return this.waitForFunction(new Function('a', `${FIND} return find(a[0]).some((e) => a[1] || seen(e));`), [sel, state === 'attached'], timeout ? { timeout } : {}); }
  async element(sel) { await this.waitForSelector(sel, { state: 'attached' }); const e = await this.evaluate(new Function('s', `${FIND} const all = find(s); return all.find(seen) || all[0];`), sel); return `/element/${e[ELEMENT]}`; }
  async click(sel) { const end = Date.now() + this.limit; for (;;) { try { await this.waitForSelector(sel); await this.call('POST', `${await this.element(sel)}/click`); return; } catch (e) { if (Date.now() > end) throw e; await wait(80); } } }
  async fill(sel, value) { await this.waitForSelector(sel); const e = await this.element(sel); await this.call('POST', `${e}/clear`); await this.call('POST', `${e}/value`, { text: value }); }
  async setInputFiles(sel, file) { await this.call('POST', `${await this.element(sel)}/value`, { text: file }); }
  async focus(sel) { await this.waitForSelector(sel); await this.evaluate((s) => document.querySelector(s).focus(), sel); }
  locator(sel) { return { count: () => this.evaluate(new Function('s', `${FIND} return find(s).length;`), sel), innerText: async () => { await this.waitForSelector(sel, { state: 'attached' }); return this.evaluate(new Function('s', `${FIND} return find(s)[0].innerText;`), sel); } }; }
  async getAttribute(sel, name) { await this.waitForSelector(sel, { state: 'attached' }); return this.evaluate((a) => document.querySelector(a[0]).getAttribute(a[1]), [sel, name]); }
  isVisible(sel) { return this.evaluate(new Function('s', `${FIND} return find(s).some(seen);`), sel); }
  isDisabled(sel) { return this.evaluate((s) => document.querySelector(s).disabled, sel); }
  async goto(url) {
    const { width, height } = this.opts.viewport, frame = this.size[0] !== width && url.startsWith('http'); this.framed = frame;
    await this.call('POST', '/url', { url: frame ? `${new URL(url).origin}/phone-frame?${width}x${height}&${encodeURIComponent(url)}` : url }); if (frame) await this.enter();
  }
  enter() { return this.call('POST', '/frame', { id: 0 }); }
  async reload() { if (this.framed) await this.call('POST', '/frame', { id: null }); await this.call('POST', '/refresh'); if (this.framed) await this.enter(); }
  // WebDriver has no download event. Catch the file that the page offers.
  async waitForEvent() {
    await this.evaluate(() => { if (window.__offer) return; window.__offer = []; const go = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function click() { if (!this.download) return go.call(this); fetch(this.href).then((r) => r.text()).then((t) => window.__offer.push(t)); }; });
    await this.waitForFunction(() => window.__offer.length > 0); const body = await this.evaluate(() => window.__offer.shift()), file = join(mkdtempSync(join(tmpdir(), 'heart-')), 'file'); writeFileSync(file, body); return { path: async () => file };
  }
  context() { return { setOffline: async () => {} }; }
  async screenshot({ path }) { writeFileSync(path, Buffer.from(await this.call('GET', '/screenshot'), 'base64')); }
}

export async function launchWebDriver(kind, workers = 3) {
  const safari = kind === 'safari', pads = [], n = safari ? 1 : workers, first = 4470 + Math.floor(Math.random() * 400);
  const xvfb = safari ? null : spawn('Xvfb', [`:${first}`, '-screen', '0', '1500x1200x24', '-nolisten', 'tcp'], { stdio: 'ignore' }); if (xvfb) await wait(700);
  const env = { ...process.env, DISPLAY: `:${first}`, GDK_BACKEND: 'x11', LIBGL_ALWAYS_SOFTWARE: '1', NO_PROXY: '*', no_proxy: '*' }; for (const k of ['http_proxy', 'https_proxy', 'HTTP_PROXY', 'HTTPS_PROXY', 'all_proxy', 'ALL_PROXY']) delete env[k];
  for (let i = 0; i < n; i++) {
    const port = first + 10 + i, pad = { base: `http://127.0.0.1:${port}`, free: true, heard: () => {} };
    pad.proc = safari ? spawn('safaridriver', ['--port', String(port)], { stdio: 'pipe' }) : spawn('dbus-run-session', ['--', 'WebKitWebDriver', `--port=${port}`], { env, stdio: 'pipe', detached: true }); // its own group, so that it can be stopped with all its children
    for (const s of [pad.proc.stdout, pad.proc.stderr]) s.on('data', (b) => { for (const l of String(b).split('\n')) if (/CONSOLE .*ERROR/.test(l)) pad.heard(l); });
    pads.push(pad);
  }
  const stop = () => { for (const q of pads.splice(0)) try { if (safari) q.proc.kill(); else process.kill(-q.proc.pid); } catch { /* already gone */ } xvfb?.kill(); };
  process.once('exit', stop); for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => { stop(); process.exit(1); });
  await wait(1200);
  const caps = safari ? { browserName: 'Safari' } : { 'webkitgtk:browserOptions': { binary: MINI, args: ['--automation', '--enable-write-console-messages-to-stdout=1', '--autoplay-policy=allow'] } };
  return {
    workers: n,
    async newContext(opts) {
      const pad = pads.find((q) => q.free); pad.free = false; let page = null;
      return {
        async newPage() {
          const r = await (await fetch(`${pad.base}/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ capabilities: { alwaysMatch: caps } }) })).json();
          if (r.value?.error) throw new Error(`No session: ${r.value.message}`);
          page = new Page(pad.base, r.value.sessionId, opts); page.version = `${r.value.capabilities.browserName} ${r.value.capabilities.browserVersion}`;
          page.on = (what, f) => { if (what === 'console') pad.heard = (l) => f({ type: () => 'error', text: () => l }); };
          const { width, height } = opts.viewport; let W = width, H = height;
          for (let i = 0; i < 3; i++) { await page.call('POST', '/window/rect', { x: 0, y: 0, width: W, height: H }); await wait(150); const [w, h] = page.size = await page.evaluate(() => [innerWidth, innerHeight]); if (w === width && h === height) break; W += width - w; H += height - h; }
          return page;
        },
        async close() { if (page) await page.call('DELETE', '').catch(() => {}); pad.heard = () => {}; pad.free = true; },
      };
    },
    async close() { stop(); },
  };
}
