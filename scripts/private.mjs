// Make a copy of the one-file app for a private page on claude.ai. The viewer
// there blocks plain downloads, and it does not promise to keep localStorage.
// So this copy hands files to the viewer, and keeps the answers of the
// five-person test in the page's own store ("db"), which a phone and a laptop
// can share. The page must declare two capabilities: downloads, and db with one
// rule, so that nobody but the owner can read or change the answers:
//   { path: 'trial', read: 'owner', write: 'owner' }
// Part of npm run build. Makes dist/private/index.html from dist/by-heart.html.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url).pathname;
let html = readFileSync(`${root}dist/by-heart.html`, 'utf8');
const put = (a, b) => { if (html.split(a).length !== 2) throw new Error(`"${a}" is there ${html.split(a).length - 1} times`); html = html.replace(a, () => b); };

const about = 'An interactive 3D route trainer for riders in Bengaluru, drawn like a school notebook. You pick a trip on a street map, trade a few minutes for fewer turns to remember, and practise the turns from the saddle in about 90 seconds, with one turn that you miss on purpose. It also holds the kit for a small memory test with five people. Similar to a route planner, a driving simulator and a memory game.';

function helpers() { // runs in the page, before the app
  const soon = (p, ms = 12000) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('The page store does not answer.')), ms))]);
  const use = (name) => Promise.resolve(globalThis.claude?.use?.(name)).catch(() => null);

  // Files: .ics for the calendar, .csv for the answers.
  const kept = new Map(), make = URL.createObjectURL.bind(URL), tool = use('downloads');
  URL.createObjectURL = (b) => { const u = make(b); if (/^text\/(calendar|csv)/.test(b.type)) kept.set(u, b); return u; };
  const note = (text) => { const p = document.createElement('p'); p.setAttribute('role', 'status'); p.textContent = text; p.style.cssText = 'position:fixed;left:16px;right:16px;bottom:16px;z-index:99;margin:0 auto;max-width:520px;padding:14px 18px;background:#fff6b8;color:#23232b;border:1px solid #23232b;font:16px/1.45 system-ui,sans-serif'; document.body.append(p); setTimeout(() => p.remove(), 7000); };
  addEventListener('click', async (e) => {
    const a = e.target.closest?.('a[download]'), file = a && kept.get(a.href);
    if (!file) return;
    e.preventDefault();
    const other = /calendar/.test(file.type) ? 'Set an alarm for tomorrow instead.' : 'The answers are still safe on this page.';
    try {
      const d = await tool;
      if (!d) return note(`This page cannot save files here. ${other}`);
      await d.save({ filename: a.download, data: file });
    } catch (err) { if (err?.code !== 'declined') note(`The file was not saved. ${other}`); }
  }, true);

  // The answers of the test: one document for each person and trip.
  globalThis.testStore = async (changed) => {
    const db = await soon(use('db'));
    if (!db) throw new Error('This page cannot reach its own store here.');
    const rows = db.collection('trial'); let ready = false;
    const all = await soon(new Promise((ok, no) => rows.onSnapshot((s) => {
      if (s.metadata.fromCache) return; // wait for the real state
      const now = Object.fromEntries(s.docs.map((d) => [d.id, JSON.parse(JSON.stringify(d.data()))]));
      if (ready) changed(now); else { ready = true; ok(now); }
    }, no)));
    return { all, put: (id, data) => soon(rows.doc(id).set(JSON.parse(JSON.stringify(data)))) };
  };
}

put('<title>By Heart</title>', `<title>By Heart</title>\n<meta name="claude:search" content="${about}">`);
put('<script id="area-data"', `<script>\n(${helpers})();\n</script>\n<script id="area-data"`);
mkdirSync(`${root}dist/private`, { recursive: true });
writeFileSync(`${root}dist/private/index.html`, html);
console.log(`dist/private/index.html  ${(html.length / 1e6).toFixed(2)} MB`);
