// Runs the real build in a real browser and uses it like a person does.
// Usage: npm run build && npm run test:browser [-- name-part] [--webkit | --safari]
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve, launch, ready, ride, text } from './kit.mjs';
import { launchWebDriver } from './webdriver.mjs';

const root = new URL('../../', import.meta.url).pathname, dist = join(root, 'dist');
if (!existsSync(join(dist, 'by-heart.html'))) { console.error('Run "npm run build" first.'); process.exit(2); }
const DESK = { viewport: { width: 1000, height: 640 } }, PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
const HERO = 'Second ramp left. Flyover: up. Circle: right. Left.', FAST = '?speed=16', QUICK = '?speed=40'; // QUICK: only to reach a later page
const later = (page, hours) => page.evaluate((h) => { app.memory.now = () => Date.now() + h * 3600e3; }, hours);
const until = (page, sel, re) => page.waitForFunction(([q, r]) => new RegExp(r).test(document.querySelector(q)?.innerText || ''), [sel, re.source], { timeout: 8000 }).catch(async () => assert.match(await text(page, sel), re));
const known = (page) => page.evaluate(() => app.memory.inked.length);

const tests = {
  'plan: the page opens on the demo trip with honest numbers': [DESK, async (p, o) => {
    await o.open(); assert.equal(await text(p, '.sentence'), HERO);
    assert.match(await text(p, '.sum'), /^4 things to remember, 11\.0 km, about 31 minutes\. The fastest way has 9 and saves about a minute\.$/);
    assert.equal(await p.locator('.moves li').count(), 4); assert.match(await text(p, '#learn'), /Learn these 4 in 90 seconds/);
    assert.match(await text(p, '#plan-page'), /not live traffic/);
    assert.ok(await p.evaluate(() => { const b = document.getElementById('learn').getBoundingClientRect(); return b.top > 0 && b.bottom <= innerHeight; }), 'the main button is in view without scrolling');
  }],
  'plan: the ruler trades minutes for things, by keyboard too': [DESK, async (p, o) => {
    await o.open(); await p.focus('#ruler'); await p.keyboard.press('Home');
    assert.equal(await p.locator('.moves li').count(), 9); assert.match(await text(p, '.sum'), /The fastest way on this map/);
    await p.keyboard.press('ArrowRight'); assert.equal(await p.locator('.moves li').count(), 6);
    await p.keyboard.press('End'); assert.equal(await text(p, '.sentence'), HERO); assert.match(await p.getAttribute('#ruler', 'aria-valuetext'), /4 things, 31 minutes/);
  }],
  'plan: search, swap and way back change the route': [DESK, async (p, o) => {
    await o.open(); await p.click('#to'); await p.fill('.search input', 'cubbon'); assert.match(await text(p, '.found'), /Cubbon Park/);
    await p.keyboard.press('Enter'); await ready(p); assert.match(await text(p, '#to'), /Cubbon/); assert.notEqual(await text(p, '.sentence'), HERO);
    const a = await text(p, '#from'), b = await text(p, '#to'), way = await text(p, '.sentence');
    await p.click('#swap'); await ready(p); assert.equal(await text(p, '#from'), b); assert.equal(await text(p, '#to'), a); assert.notEqual(await text(p, '.sentence'), way);
    await p.click('#home-way'); await ready(p); assert.equal(await text(p, '#from'), a);
    await p.click('#from'); await p.keyboard.press('Escape'); assert.equal(await p.locator('.sheet').count(), 0);
    await p.click('#from'); await p.fill('.search input', 'zzqqxx'); assert.equal(await p.locator('.found li').count(), 0); await p.click('.sheet [aria-label="Close"]');
  }],
  'plan: pins can be dragged, also to a place with no road': [DESK, async (p, o) => {
    await o.open(); const from = await text(p, '#from');
    const drag = async (id, x, y) => { // map metres
      const [a, b] = await p.evaluate(([k, X, Y]) => { const q = app.map.layers.pins.find((z) => z.id === k), r = app.map.canvas.getBoundingClientRect(); return [app.map.toScreen(q.x, q.y), app.map.toScreen(X, Y)].map((s) => [r.left + s[0], r.top + s[1]]); }, [id, x, y]);
      await p.mouse.move(a[0], a[1] - 4); await p.mouse.down(); await p.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, { steps: 4 }); await p.mouse.move(b[0], b[1] - 4, { steps: 4 }); await p.mouse.up();
    };
    const [x, y] = await p.evaluate(() => { const q = app.find('halasuru')[0]; return [q.x, q.y]; }); await drag('from', x, y); await p.waitForTimeout(100); await ready(p);
    assert.notEqual(await text(p, '#from'), from); assert.notEqual(await text(p, '.sentence'), HERO); assert.ok(await p.locator('.moves li').count() > 0);
    await drag('from', 1464, -395); await until(p, '.sentence', /No route found/); // 385 m from any public road
    assert.equal(await p.isVisible('#learn'), false); assert.equal(await p.isVisible('.ruler'), false); assert.equal(await p.evaluate(() => app.map.layers.numbers.length), 0);
    await drag('from', x, y); await until(p, '.sum', /to remember/); assert.equal(await p.isVisible('#learn'), true);
  }],
  'plan: a trip can come in the address, and a bad one is ignored': [PHONE, async (p, o) => {
    await o.open('#trip=12.978408,77.640398,Swami%20Vivekananda;12.94346,77.576827,Madhava'); assert.equal(await text(p, '#from'), 'Swami Vivekananda'); assert.equal(await text(p, '#to'), 'Madhava');
    await p.goto('about:blank'); await o.open('#trip=1,2,<b>x</b>;3,4,y'); assert.equal(await text(p, '#from'), 'Sony Centre Signal');
  }],
  'phone: no sideways scroll, big enough buttons, and every button has a name': [PHONE, async (p, o) => {
    await o.open();
    for (const go of ['plan', 'city', 'real']) {
      await p.evaluate((n) => app.go(n), go); await p.waitForTimeout(150);
      const r = await p.evaluate(() => ({ wide: document.documentElement.scrollWidth - innerWidth, unnamed: [...document.querySelectorAll('button, a, input')].filter((b) => b.offsetParent && !(b.textContent.trim() || b.getAttribute('aria-label') || b.title)).length, small: [...document.querySelectorAll('button')].filter((b) => b.offsetParent && (b.offsetHeight < 28 || b.offsetWidth < 28)).map((b) => b.textContent) }));
      assert.ok(r.wide <= 0, `${go} scrolls sideways by ${r.wide}`); assert.equal(r.unnamed, 0); assert.deepEqual(r.small, [], go);
    }
  }],
  'lesson: watch, miss, decide, write; a wrong turn comes back': [DESK, async (p, o) => {
    await o.open(FAST); await p.click('#learn'); const seen = await ride(p, { wrong: [2], slip: true });
    const steps = [...new Set(seen.map((s) => `${s.step}${Number.isNaN(s.k) ? '' : s.k}`))]; assert.deepEqual(steps, ['watch0', 'watch1', 'watch2', 'watch3', 'miss0', 'ask0', 'ask1', 'ask2', 'ask3', 'write']);
    const lines = seen.map((s) => s.line).join(' | ');
    for (const part of ['5.4 km with nothing to remember', 'You pass over Old Airport Road. That is your alarm', 'Yes. Not this one yet', 'If you miss that turn, what tells you?', 'No: go right, round the island']) assert.ok(lines.includes(part), part);
    assert.equal(seen.filter((s) => s.step === 'ask' && s.k === 2 && /Which way/.test(s.line)).length, 2, 'asked again'); assert.equal(seen.slip, 1);
    assert.match(await text(p, '.result'), /3 of 4 right the first time/); assert.match(await text(p, '.result'), /The one to watch is KH Circle: right/);
    assert.equal(await known(p), 0, 'practice alone is not knowledge'); assert.equal(await p.evaluate(() => app.memory.moves.length), 4);
  }],
  'lesson: the line on the road is never hidden under a flyover': [DESK, async (p, o) => {
    for (const trip of ['', '#trip=12.94346,77.576827,National College;12.978408,77.640398,Sony Centre']) {
      await p.goto('about:blank'); await o.open(FAST + trip); await p.click('#learn'); await ride(p, { stopAt: (s) => s.step === 'watch' });
      const r = await p.evaluate(() => { // compare each point of the line with every flyover surface at that place
        const { decks, pens } = app.stage.world, q = pens.route.geometry.attributes.position, mid = (f, i) => (q[f](i) + q[f](i + 1)) / 2; let high = 0, hidden = 0;
        for (let i = 0; i < q.count; i += 2) { const x = mid('getX', i), y = -mid('getZ', i), z = mid('getY', i); if (z < 0.3) continue; high++;
          if (decks.some((d) => { let best = d.half, top = -1; d.line.forEach(([bx, by, bz = 0], k) => { if (!k) return; const [ax, ay, az = 0] = d.line[k - 1], dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))), m = Math.hypot(ax + dx * t - x, ay + dy * t - y); if (m < best) { best = m; top = az + (bz - az) * t; } }); return top > z && top < z + 1; })) hidden++; }
        return { high, hidden };
      });
      assert.ok(r.high > 20, `only ${r.high} points on flyovers`); assert.equal(r.hidden, 0, `${r.hidden} of ${r.high} points are hidden`);
    }
  }],
  'lesson: by keyboard only': [DESK, async (p, o) => {
    await o.open(FAST); await p.focus('#learn'); await p.keyboard.press('Enter'); await ride(p, { keys: true }); assert.match(await text(p, '.result'), /All 4 right the first time/);
  }],
  'lesson: quit in the middle saves nothing, and it can start again': [PHONE, async (p, o) => {
    await o.open(FAST); await p.click('#learn'); await ride(p, { stopAt: (s) => s.step === 'ask' && s.exits.length > 0 }); await p.click('#ride-ui [aria-label="Close"]'); await ready(p);
    assert.equal(await p.evaluate(() => document.body.dataset.screen), 'plan'); assert.equal(await p.evaluate(() => app.memory.moves.length), 0);
    await p.click('#learn'); await ride(p, { stopAt: (s) => s.step === 'watch' }); await p.keyboard.press('Escape'); await p.waitForFunction('document.body.dataset.screen === "plan"');
    await p.click('#learn'); await ride(p); assert.match(await text(p, '.result'), /All 4 right/);
  }],
  'check: too soon does not count; after a night it decides, and lasts': [PHONE, async (p, o) => {
    await o.open(FAST); await p.click('#learn'); await ride(p); await p.click('#done'); await ready(p);
    assert.match(await text(p, '.due'), /The check counts from/); await p.click('#cold'); const soon = await ride(p);
    assert.ok(soon.every((s) => s.step === 'ask'), 'no help'); assert.match(await text(p, '.verdict'), /Good so far\.[\s\S]*too soon to count/); assert.equal(await known(p), 0);
    await later(p, 20); await p.click('#done'); await ready(p); assert.match(await text(p, '.due'), /Cold check ready/);
    await p.click('#cold'); await ride(p); assert.match(await text(p, '.verdict'), /Go without the phone\./); assert.match(await text(p, '.verdict'), /Old Airport Road after Domlur Flyover/); assert.equal(await known(p), 4);
    await p.click('#done'); await ready(p); assert.match(await text(p, '.due'), /Did you ride it\?/); await p.click('#rode-missed'); assert.equal(await p.isDisabled('#rode-save'), true); await p.click('.due .chip[data-k="1"]'); await p.click('#rode-save'); await ready(p);
    assert.equal(await known(p), 3); assert.equal(await p.locator('.due p').count(), 0); await p.click('#open-city'); assert.match(await text(p, '#rides'), /Rides without the phone: 1\. Turns missed: 1 of 4/);
    await p.evaluate(() => { const g = app.last.guide; app.memory.answer(g.moments[1], true, { cold: true }); app.go('city'); }); assert.match(await text(p, '#city-page'), /^[\s\S]*13 of 164 neighbourhoods are at most 1 new turn away/); assert.match(await text(p, '#city-page'), /Turns you know \(4\)/);
    await p.reload(); await ready(p); assert.equal(await known(p), 4); assert.equal(await p.locator('.moves li.ink').count(), 4); assert.match(await text(p, '#learn'), /Check that you still know it/); assert.equal(await p.locator('.due p').count(), 0);
  }],
  'check: one wrong turn means take the phone': [DESK, async (p, o) => {
    await o.open(QUICK); await p.click('#learn'); await ride(p); await later(p, 20); await p.click('#done'); await ready(p); await p.click('#cold'); const seen = await ride(p, { wrong: [3] });
    assert.ok(!seen.some((s) => /^(Yes|No)[.:]/.test(s.line)), 'gives no answers away'); assert.match(await text(p, '.verdict'), /Take the phone today\.[\s\S]*3 of 4 right[\s\S]*Fort High School/); assert.equal(await known(p), 3);
    await p.click('#fix'); await ride(p); assert.match(await text(p, '.result'), /All 4 right/);
  }],
  'landmarks: a corrected name is used at once and stays': [DESK, async (p, o) => {
    await o.open('?speed=2'); await p.click('#learn'); await ride(p, { stopAt: (s) => s.step === 'watch' && s.k === 3 && /Fort High School: turn/.test(s.line) });
    await p.evaluate(() => { app.stage.speed = 0.05; }); await p.click('.pin.sight span'); assert.match(await text(p, '.fix'), /The map says "Fort High School"/); await p.fill('.fix input', 'Kote School'); await p.click('.fix button[type=submit]'); assert.match(await text(p, '.pin.sight'), /Kote School/);
    await p.evaluate(() => { app.stage.speed = 8; app.stage.hurry(); }); const seen = await ride(p); assert.ok(seen.some((s) => s.line === 'Kote School. Which way?'), seen.map((s) => s.line).join('|'));
    await p.reload(); await ready(p); assert.match(await text(p, '.moves'), /Kote School/); assert.equal(await p.evaluate(() => app.find('kote school')[0]?.name), 'Kote School');
  }],
  'city: ink what you know, rub it out, change home': [DESK, async (p, o) => {
    await o.open(); await p.click('#open-city'); const n = async () => Number(await text(p, '.huge')); assert.equal(await n(), 4); assert.match(await text(p, '.key'), /Domlur Flyover: second ramp left[\s\S]*67 of the 164/);
    for (const [label, want] of [['Nothing new', 0], ['2 new', 21], ['1 new', 4]]) { await p.click(`.seg button:has-text("${label}")`); assert.equal(await n(), want, label); }
    await p.click('#pen'); const [x, y] = await p.evaluate(() => { const r = app.map.canvas.getBoundingClientRect(), s = app.map.toScreen(app.trip.from.x, app.trip.from.y); return [r.left + s[0], r.top + s[1]]; });
    await p.mouse.move(x - 40, y); await p.mouse.down(); await p.mouse.move(x + 40, y + 20, { steps: 8 }); await p.mouse.move(x - 40, y + 50, { steps: 8 }); await p.mouse.up(); const more = await n(); assert.ok(more > 4, `ink opens more: ${more}`);
    await p.click('#rubber'); await p.mouse.move(x - 60, y); await p.mouse.down(); for (const dy of [0, 25, 50, 75]) { await p.mouse.move(x + 70, y + dy, { steps: 8 }); await p.mouse.move(x - 70, y + dy, { steps: 8 }); } await p.mouse.up(); assert.ok(await n() < more);
    await p.click('#home'); await p.fill('.search input', 'basavanagudi'); await p.keyboard.press('Enter'); assert.match(await text(p, '#home'), /Basavanagudi/); await p.click('#back'); await ready(p); assert.equal(await text(p, '#plan-page .sentence'), HERO);
  }],
  'city: learn the one best turn': [PHONE, async (p, o) => {
    await o.open(QUICK); await p.click('#open-city'); await p.click('#learn-key'); const seen = await ride(p); assert.ok(seen.some((s) => s.step === 'ask')); assert.match(await text(p, '.result'), /All 1 right|right the first time/); assert.equal(await p.evaluate(() => app.memory.moves.length), 1);
    await p.click('#see-city'); assert.match(await text(p, '#city-page'), /1 learned, not proven yet/);
  }],
  'lost on purpose: four drops with a score, or quit': [DESK, async (p, o) => {
    await o.open(FAST); await p.click('#open-city'); await p.click('#drop'); await p.waitForSelector('.exit', { state: 'attached' }); await p.click('#ride-ui [aria-label="Close"]'); await p.waitForFunction('document.body.dataset.screen === "city"');
    await p.click('#drop'); let rounds = 0;
    for (let i = 0; i < 1500 && await p.evaluate(() => document.body.dataset.screen === 'ride'); i++) { if (await p.evaluate(() => { const e = document.querySelector('.exit:not([disabled])'); e?.click(); return Boolean(e); })) rounds++; await p.waitForTimeout(40); }
    assert.equal(rounds, 4); assert.match(await text(p, '.drop'), /minutes lost in 4 drops[\s\S]*Your best is/); assert.equal(await p.locator('.drop .moves li').count(), 4);
  }],
  'calendar: the reminder is a valid file for tomorrow': [DESK, async (p, o) => {
    await o.open(QUICK); await p.click('#learn'); await ride(p); await p.click('#remind'); const [d] = await Promise.all([p.waitForEvent('download'), p.click('#save-ics')]);
    const s = readFileSync(await d.path(), 'utf8'), start = /DTSTART:(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/.exec(s).slice(1).map(Number), t = Date.UTC(start[0], start[1] - 1, ...start.slice(2)); assert.ok(t - Date.now() > 0 && t - Date.now() < 36 * 3600e3); assert.match(s, /Cold check: Sony Centre Signal to/);
  }],
  'own video: clips are cut to the decisions': [DESK, async (p, o) => {
    await o.open('?speed=4'); await p.click('#film'); await p.click('#film-go'); assert.match(await text(p, '.film'), /Choose both files/);
    const gpx = await p.evaluate(() => { const r = app.plan.options[app.plan.index]; let s = 0; const t0 = Date.UTC(2026, 11, 20, 3), v = r.dist / 5; return `<gpx><trk><trkseg>${r.pts.map((q, i) => { if (i) s += Math.hypot(q[0] - r.pts[i - 1][0], q[1] - r.pts[i - 1][1]); const [a, b] = app.area.toLatLon(q[0], q[1]); return `<trkpt lat="${a}" lon="${b}"><time>${new Date(t0 + (s / v) * 1000).toISOString()}</time></trkpt>`; }).join('')}</trkseg></trk></gpx>`; });
    const dir = mkdtempSync(join(tmpdir(), 'heart-')), file = join(dir, 'ride.gpx'); writeFileSync(file, gpx);
    await p.setInputFiles('#film-gpx', file); await p.setInputFiles('#film-video', o.clip); await p.click('#film-go'); await until(p, '.film', /Check the start time/); await p.click('#film-go');
    await until(p, '#film', /4 of 4 clips ready/); await p.click('#learn'); await p.waitForSelector('.clip video', { timeout: 20000 }); await p.waitForFunction(() => document.querySelector('.clip video')?.currentTime > 0); await ride(p); assert.match(await text(p, '.result'), /All 4 right/);
  }],
  'pages: "What is real?" states counts and licences; delete works': [PHONE, async (p, o) => {
    await o.open(QUICK); await p.click('#learn'); await ride(p); await p.click('#done'); await p.click('#open-real'); const s = await text(p, '.real'); for (const part of ['1,08,655 building outlines', '5,036 landmarks', 'OpenStreetMap contributors', 'ODbL', 'has not been tested on riders in Bengaluru']) assert.ok(s.includes(part), part);
    await p.click('#wipe'); assert.equal(await p.evaluate(() => app.memory.moves.length), 4); await p.click('#wipe'); assert.equal(await p.evaluate(() => app.memory.moves.length), 0);
  }],
  'test kit: both ways to prepare, the next-day test, and the file': [DESK, async (p, o) => {
    await p.goto(`${o.url}/study.html`); await p.waitForSelector('#verdict'); assert.match(await text(p, '#verdict'), /No results yet/); await p.click('[data-learn="P1B"]'); await p.waitForSelector('.study-map'); await p.click('#clock'); await p.waitForTimeout(400); assert.match(await text(p, '#clock'), /1:59 left|2:00 left/); await p.click('#finish');
    await p.click('[data-test="P1B"]'); await p.fill('#sure', '7'); const n = await p.evaluate(() => kit.trips.B.points.length); assert.equal(n, 9);
    for (let i = 0; i < n; i++) { assert.match(await p.getAttribute('.act a.main', 'href'), /^https:\/\/www\.google\.com\/maps\/@\?api=1&map_action=pano/); const w = await p.evaluate((k) => kit.trips.B.points[k].answer, i); await p.click(`.chip[data-w="${i === 4 ? 'does not know' : w}"]`); }
    assert.match(await text(p, '#verdict'), /So far, 1 of 10 tests: By Heart 0 passed, plain map 0 passed\. Do not decide yet/); const [d] = await Promise.all([p.waitForEvent('download'), p.click('#csv')]), rows = readFileSync(await d.path(), 'utf8').trim().split('\n'); assert.equal(rows.length, 10); assert.equal(rows.filter((r) => /,1,7,/.test(r)).length, 8);
    for (const who of ['P1A', 'P3B']) { // the lesson opens on the same route, with a clean memory, and hides the test
      await p.goto(`${o.url}/study.html`); await p.click(`[data-learn="${who}"]`); const href = await p.getAttribute('#open-lesson', 'href'), want = await p.evaluate((t) => kit.trips[t].guide.sentence, who[2]);
      await p.goto('about:blank'); await p.goto(`${o.url}/${href.replace('./', QUICK)}`); await ready(p); assert.equal(await text(p, '.sentence'), want); await p.click('#learn'); await ride(p); assert.doesNotMatch(await text(p, '.result'), /tomorrow|check/i); assert.match(await p.evaluate(() => app.memory.key), new RegExp(who.slice(0, 2)));
    }
  }],
  'storage blocked: it still teaches, and says that nothing is kept': [PHONE, async (p, o) => {
    await o.open(''); assert.equal(await p.locator('#no-save').count(), 0); await o.open(`blocked.html${QUICK}`); assert.match(await text(p, '#no-save'), /does not let the page save/); await p.click('#learn'); await ride(p); assert.match(await text(p, '.result'), /All 4 right/); await p.click('#done'); await ready(p); assert.match(await text(p, '.due'), /The check counts from/);
  }],
  'one file: works from disk with the network off': [PHONE, async (p, o) => {
    await p.context().setOffline(true); await p.goto(`file://${join(dist, 'by-heart.html')}${QUICK}`); await ready(p); assert.equal(await text(p, '.sentence'), HERO); await p.click('#learn'); await ride(p); assert.match(await text(p, '.result'), /All 4 right/); assert.equal(await p.evaluate(() => document.getElementById('area-data')), null);
  }],
};

const args = process.argv.slice(2), only = args.find((a) => !a.startsWith('--')), kind = ['webkit', 'safari'].find((k) => args.includes(`--${k}`));
const list = Object.entries(tests).filter(([n]) => !only || n.includes(only)), site = await serve(dist), browser = kind ? await launchWebDriver(kind) : await launch();
// A short clip to stand in for a ride video.
const clip = await (async () => { const dir = mkdtempSync(join(tmpdir(), 'heart-')), chrome = await launch(), c = await chrome.newContext({ recordVideo: { dir, size: { width: 320, height: 180 } }, viewport: { width: 320, height: 180 } }), p = await c.newPage(); await p.setContent('<body style="margin:0;background:linear-gradient(90deg,#789,#dcb)"><h1 style="animation:m 5s linear"></h1><style>@keyframes m{to{margin-left:300px}}</style>ride'); await p.waitForTimeout(5200); await c.close(); const f = await p.video().path(); await chrome.close(); return f; });
const film = list.some(([n]) => n.startsWith('own video')) ? await clip() : null;
let bad = 0, next = 0; const t0 = Date.now();
await Promise.all([...Array(browser.workers || 3)].map(async () => {
  while (next < list.length) {
    const [name, [opts, run]] = list[next++], ctx = await browser.newContext({ ...opts, acceptDownloads: true, reducedMotion: 'no-preference' }), page = await ctx.newPage(), errors = [], away = [], t = Date.now();
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (q) => { if (!q.url().startsWith(site.url) && !/^(data|blob|file|about):/.test(q.url())) away.push(q.url()); });
    page.setDefaultTimeout(15000);
    const open = async (tail = '') => { await page.goto(`${site.url}/${tail}`); await ready(page); };
    try { await run(page, { open, url: site.url, clip: film }); assert.deepEqual(errors, [], 'console errors'); assert.deepEqual(away, [], 'requests to other hosts'); console.log(`ok   ${((Date.now() - t) / 1000).toFixed(1).padStart(5)} s  ${name}${page.size ? `  (${page.version}, ${page.framed ? 'frame ' : ''}${(page.framed ? Object.values(opts.viewport) : page.size).join('×')})` : ''}`); }
    catch (e) { bad++; console.log(`FAIL ${((Date.now() - t) / 1000).toFixed(1).padStart(5)} s  ${name}\n     ${String(e.message).split('\n').slice(0, 14).join('\n     ')}\n     ${errors.slice(0, 3).join('\n     ')}`); await page.screenshot({ path: join(tmpdir(), `fail-${name.replace(/\W+/g, '-').slice(0, 40)}.png`) }).catch(() => {}); }
    await ctx.close();
  }
}));
await browser.close(); site.close();
console.log(`${list.length - bad} of ${list.length} passed in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
process.exit(bad ? 1 : 0);
