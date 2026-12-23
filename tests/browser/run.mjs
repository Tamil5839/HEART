// Runs the real build in a real browser and uses it like a person does.
// Usage: npm run build && npm run test:browser [-- name-part ...] [--webkit | --safari]
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve, launch, ready, ride, text } from './kit.mjs';
import { launchWebDriver } from './webdriver.mjs';
import { fromCsv, fromStore, points, report } from '../../scripts/results.mjs';

const root = new URL('../../', import.meta.url).pathname, dist = join(root, 'dist');
if (!existsSync(join(dist, 'private/index.html'))) { console.error('Run "npm run build" first.'); process.exit(2); }
const DESK = { viewport: { width: 1000, height: 640 } }, PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
const HERO = 'Second ramp left. Flyover: up. Circle: right. Left.', FAST = '?speed=16', QUICK = '?speed=40'; // QUICK: only to reach a later page
const later = (page, hours) => page.evaluate((h) => { app.memory.now = () => Date.now() + h * 3600e3; }, hours);
const until = (page, sel, re) => page.waitForFunction(([q, r]) => new RegExp(r).test(document.querySelector(q)?.innerText || ''), [sel, re.source], { timeout: 8000 }).catch(async () => assert.match(await text(page, sel), re));
const known = (page) => page.evaluate(() => app.memory.inked.length);
// A store like the one of the private page: late, and it sends every write back, old states too.
const store = (page, broken = false) => page.evaluate((b) => { const box = window.box = { all: {}, broken: b }, wait = (ms) => new Promise((r) => setTimeout(r, ms)); window.testStore = async (changed) => { if (box.broken) throw new Error('No answer from the store.'); box.changed = changed; return { all: structuredClone(box.all), put: async (id, data) => { await wait(20); if (box.broken) throw new Error('offline'); box.all[id] = data; const old = structuredClone(box.all); setTimeout(() => changed(old), 150); } }; }; }, broken);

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
  'test kit: a picture can be replaced or left out for everybody, until the first answer': [PHONE, async (p, o) => {
    await o.open(); await p.click('#open-real'); await p.click('#open-test'); await p.waitForSelector('#pictures'); assert.equal(await text(p, '#pictures'), 'Check the 18 street pictures'); await p.click('#pictures');
    const links = await p.evaluate(() => [...document.querySelectorAll('.points a')].map((a) => a.href)); assert.equal(links.length, 18); for (const l of links) assert.match(l, /^https:\/\/www\.google\.com\/maps\/@\?api=1&map_action=pano&viewpoint=12\.9\d+,77\.\d+&heading=\d+&pitch=0&fov=90$/);
    await p.click('[data-set="A1:Good"]'); await p.click('[data-set="A2:Leave out"]'); await p.click('[data-set="B3:Other link"]'); await p.fill('.other input', 'maps.google.com/x'); await p.click('.other .main'); assert.match(await text(p, '.other .small'), /starts with https/);
    await p.fill('.other input', 'https://maps.app.goo.gl/abc'); await p.click('.other .main'); await p.goto('about:blank'); await p.goto(`${o.url}/#test`); await p.waitForSelector('#pictures'); assert.match(await text(p, '#pictures'), /\(3 done\)/); // opened again: all still there
    assert.deepEqual(await p.evaluate(() => [app.kit.points('A').map((q) => q.n), app.kit.points('B')[2].link]), [[1, 3, 4, 5, 6, 7, 8, 9], 'https://maps.app.goo.gl/abc']);
    await p.evaluate(() => { app.kit.cell({ id: 'P1' }, 'A').answers = { 1: 'left' }; }); await p.click('#pictures'); assert.equal(await p.evaluate(() => [...document.querySelectorAll('.points .seg button')].every((b) => b.disabled)), true); assert.match(await text(p, '.kit'), /cannot change any more/);
  }],
  'test kit: By Heart stops by itself after two minutes and leaves no trace in the app': [PHONE, async (p, o) => {
    await p.goto(`${o.url}/${FAST}#test`); await p.waitForSelector('#P1A'); assert.equal(await p.locator('#P1B').count(), 0); await p.click('#P1A'); await p.click('[data-knows="A0"]'); assert.equal(await p.locator('#start').count(), 0); // both trips are asked about first
    await p.click('[data-knows="B2"]'); assert.match(await text(p, '#knows-it'), /somebody else for P1/); await p.click('#other'); assert.equal(await p.locator('.chip.on').count(), 0); await p.click('[data-knows="A0"]'); await p.click('[data-knows="B1"]'); assert.equal(await p.locator('#knows-it').count(), 0); await p.click('#start');
    await p.waitForSelector('#ride-ui div.sight', { state: 'attached' }); assert.match(await text(p, '.clock'), /^[012]:\d\d$/); assert.equal(await p.locator('#ride-ui button.sight').count(), 0); // landmarks are locked
    await p.waitForSelector('#next', { timeout: 14000 }); assert.match(await text(p, '.kit'), /Time is up/); assert.doesNotMatch(await text(p, '.kit'), /tomorrow|test|check/i); await p.click('#next');
    const c = await p.evaluate(() => app.kit.data.P1A); assert.deepEqual([c.rounds, c.starts, c.method], [0, 1, 'heart']); assert.ok(Date.now() - c.learned < 20000); assert.match(await text(p, '#row-P1'), /\w{3},? \d\d:\d\d to/);
    await p.click('#P1B'); assert.match(await text(p, '#rest'), /First a break until \d\d:\d\d/); assert.equal(await p.locator('[data-knows]').count(), 0); await p.click('#back'); await p.click('#P1A'); assert.match(await text(p, '.kit'), /Too early/); await p.click('#back');
    await p.click('#done'); await ready(p); assert.equal(await text(p, '.sentence'), HERO); assert.equal(await known(p), 0); assert.equal(await p.evaluate(() => app.memory.moves.length), 0);
  }],
  'lesson: nine moves on a low phone screen, and every answer can be reached': [{ ...PHONE, viewport: { width: 375, height: 560 } }, async (p, o) => {
    await o.open(QUICK); await p.focus('#ruler'); await p.keyboard.press('Home'); await until(p, '.sum', /The fastest way on this map/); await p.click('#learn'); await ride(p, { stopAt: (s) => s.write });
    const at = await p.evaluate(() => { const box = (e) => e.getBoundingClientRect(), w = document.querySelector('.write'), bar = document.querySelector('.progress'), chips = [...document.querySelectorAll('.write .chip')], first = Math.min(...[...document.querySelectorAll('.write li')].map((e) => box(e).top)), low = () => Math.max(...chips.map((c) => box(c).bottom)); w.scrollTop = 9999; return { moves: document.querySelectorAll('.write li').length, first, top: box(bar).bottom, low: low(), strip: box(document.querySelector('.strip')).top, fits: bar.scrollWidth <= bar.clientWidth, side: box(bar).right <= box(document.querySelector('.top [aria-label="Voice"]')).left }; });
    assert.ok(at.moves === 9 && at.first >= at.top && at.low <= at.strip && at.fits && at.side, JSON.stringify(at)); await ride(p); assert.match(await text(p, '.result'), /All 9 right/);
  }],
  'test kit: on a small phone the next tap is always in view, for P0 alone and for a person': [{ ...PHONE, viewport: { width: 375, height: 560 } }, async (p, o) => {
    // The first try on a real phone stopped here: after one answer nothing told the person to go on. So nothing is scrolled in this test.
    const view = async (sel) => { await p.waitForFunction((s) => document.querySelector(s) && !document.querySelector(s).closest('[inert]'), sel); const at = await p.evaluate((s) => { const e = document.querySelector(s), r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom), innerHeight, e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))]; }, sel); assert.ok(at[0] >= 0 && at[1] <= at[2] && at[3], `${sel} is at ${at[0]} to ${at[1]} of ${at[2]}, ${at[3] ? 'free' : 'covered'}`); };
    const tap = async (sel) => { await view(sel); await p.click(sel); }, title = (re) => until(p, '.kit h1', re), blue = async (id) => { assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('.kit .main')].map((b) => b.id)), [id]); await view(`#${id}`); };
    const day2 = async (id, t, last) => { await title(new RegExp(`${id}, trip ${t}$`)); for (let v = 0; v < 11; v++) await view(`[data-sure="${v}"]`); await tap('[data-sure="6"]'); for (let i = 1; i < 10; i++) { await title(new RegExp(`${id}, trip ${t}: ${i} of 9`)); for (const s of ['#picture', '[data-w="left"]', '[data-w="straight"]', '[data-w="right"]', '[data-w="does not know"]']) await view(s); await tap('[data-w="right"]'); } await view('#note'); assert.match(await text(p, '#finish'), last ? /^Save$/ : /^Save and go on with trip B$/); await tap('#finish'); };
    await p.goto(`${o.url}/${QUICK}#test`); await p.waitForSelector('#P0A'); await blue('pictures'); await p.evaluate(() => { for (const t of 'AB') for (let n = 1; n < 10; n++) app.kit.pictures[t + n] = 'good'; app.kit.save('pictures'); });
    await p.goto('about:blank'); await p.goto(`${o.url}/${QUICK}#test`); await p.waitForSelector('#P0A'); await p.evaluate(() => { Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { throw new DOMException('no', 'NotAllowedError'); } } }); }); // as on the private page: the hint about the dark screen takes room
    await blue('P0A'); await tap('#P0A'); await title(/question 1 of 2/); assert.match(await text(p, '.kit'), /Answer for yourself/); for (const k of [0, 1, 2]) await view(`[data-knows="A${k}"]`); await tap('[data-knows="A1"]'); await title(/question 2 of 2/); await tap('#back'); assert.equal(await text(p, '.chip.on'), 'Partly'); await tap('[data-knows="A1"]'); await tap('[data-knows="B0"]');
    await title(/P0, trip A: By Heart/); assert.match(await text(p, '.kit'), /the way from MN Krishna Rao Park to Sullivan Police Grounds/); assert.doesNotMatch(await text(p, '.kit'), /Say:|give them/); await p.waitForSelector('#dark'); await tap('#start');
    await p.waitForSelector('#next'); assert.match(await text(p, '.kit'), /Next is trip B, with a plain map/); await tap('#next'); await tap('#start'); await p.waitForSelector('.plain-map'); await p.waitForSelector('#next'); assert.match(await text(p, '.kit'), /That was day one/); await tap('#later'); await blue('P0A'); await tap('#P0A'); assert.doesNotMatch(await text(p, '.kit'), /Yesterday|Ask:/);
    await day2('P0', 'A'); await day2('P0', 'B', true); await title(/P0 is done/); await view('#copy-invite'); await tap('#next'); assert.match(await text(p, '#row-P0'), /By Heart\s+See\s+4 of 9 right/); await blue('P1A'); // P0 is done: the next step is the first person
    await tap('#P1A'); assert.match(await text(p, '.kit'), /^P1: question 1 of 2\s+Ask:/); await tap('[data-knows="A0"]'); await tap('[data-knows="B2"]'); await tap('#other'); await title(/question 1 of 2/); await tap('[data-knows="A0"]'); await tap('[data-knows="B0"]'); await p.waitForSelector('#dark'); assert.match(await text(p, '.kit'), /Say:[\s\S]*give them the phone/); await tap('#start');
    await p.waitForSelector('#next'); await tap('#next'); await blue('P1B'); await tap('#P1B'); await p.waitForSelector('#rest'); await p.waitForSelector('#dark'); await tap('#start'); await p.waitForSelector('.plain-map'); await p.waitForSelector('#next'); await tap('#next'); await blue('P2B');
    await p.evaluate(() => { app.kit.now = () => Date.now() + 20.01 * 3600e3 - (app.kit.data.P1B.learned - app.kit.data.P1A.learned); app.kit.home(); }); await blue('P1A'); await tap('#P1A'); assert.match(await text(p, '.kit'), /Ask:\s+Yesterday you learned/); await day2('P1', 'A'); await day2('P1', 'B', true); assert.match(await text(p, '#row-P1'), /Done[\s\S]*Done/); // the second trip is a few minutes younger, and that is fine
    await tap('#P2B'); await p.waitForFunction('!document.querySelector("[inert]")'); await p.evaluate(() => { const b = document.querySelector('[data-knows="B0"]'), r = b.getBoundingClientRect(), hit = () => document.elementFromPoint(r.left + 20, r.top + 20).click(); hit(); hit(); }); await title(/question 2 of 2/); assert.equal(await p.evaluate(() => app.kit.data.P2A?.knows ?? 'open'), 'open'); // a double tap answers only one question
  }],
  'test kit: a finished lesson leaves time to ride once more; mistakes are noted': [DESK, async (p, o) => {
    await p.goto(`${o.url}/${FAST}#test`); await p.waitForSelector('#P3B'); await p.evaluate(() => { app.kit.seconds = 240; }); await p.click('#P3B'); // more time, because this machine is slower than a phone
    await p.click('[data-knows="B0"]'); await p.click('[data-knows="A0"]'); await p.click('#start'); await ride(p, { wrong: [1] });
    assert.equal(await text(p, '.kit .sentence'), 'Left. Second right. Left. Ramp right. Right.'); assert.match(await text(p, '.left'), /^[0-3]:\d\d left$/); await p.click('#again'); await p.waitForSelector('#ride-ui .exit .arrow'); assert.equal(await p.evaluate(() => app.lesson.queue.some((q) => q.type === 'watch')), false); await p.click('#ride-ui .exit[data-right="1"] .arrow'); await p.waitForFunction('app.lesson.log.length === 1 && app.lesson.log[0].right');
    await p.evaluate(() => { app.kit.seconds = 0; }); await p.waitForSelector('#next'); const c = await p.evaluate(() => app.kit.data.P3B); assert.deepEqual(c.missed, [1]); assert.ok(c.rounds >= 1);
  }],
  'test kit: the map stops too; next day the person answers, and a wrong tap can be undone': [PHONE, async (p, o) => {
    const tomorrow = () => p.evaluate(() => { app.kit.now = () => Date.now() + 24 * 3600e3; app.kit.home(); });
    await p.goto(`${o.url}/${FAST}#test`); await p.waitForSelector('#P2B'); await p.click('#P2B'); await p.click('[data-knows="B0"]'); await p.click('[data-knows="A0"]'); await p.click('#start'); await p.waitForSelector('.plain-map'); assert.equal(await p.locator('.kit .moves li').count(), 5);
    assert.match(await text(p, '.kit .moves'), /Turn left onto Mahatma Gandhi Road/); await p.waitForFunction(() => { const c = document.querySelector('.plain-map'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 60 && d[i + 2] > 140) n++; return n > 300; }); // the route is on the map
    const state = () => p.evaluate(() => { const m = app.kit.map, q = m.layers.pins[1], r = m.canvas.getBoundingClientRect(), s = m.toScreen(q.x, q.y); return { pin: [q.x, q.y], at: [r.left + s[0], r.top + s[1]] }; }), was = await state(); // a finger on the label moves the map, not the end of the trip
    await p.mouse.move(was.at[0], was.at[1] - 3); await p.mouse.down(); await p.mouse.move(was.at[0] - 60, was.at[1] - 40, { steps: 4 }); await p.mouse.up(); const now = await state(); assert.deepEqual(now.pin, was.pin); assert.ok(was.at[0] - now.at[0] > 40);
    await p.waitForSelector('#next', { timeout: 12000 }); await p.click('#next'); await tomorrow(); assert.match(await text(p, '#row-P2'), /Check the pictures first/); assert.equal(await p.locator('#P2B').count(), 0); // no test before the pictures are checked
    await p.click('#pictures'); for (const t of 'AB') for (let n = 1; n < 10; n++) await p.click(`[data-set="${t}${n}:Good"]`); await p.click('#done'); assert.match(await text(p, '.kit .done'), /All 18 pictures checked/); await p.click('#P2B'); await p.click('[data-sure="7"]');
    const want = await p.evaluate(() => app.kit.points('B').map((q) => q.answer)); assert.equal(want.length, 9);
    for (let i = 0; i < 5; i++) { assert.match(await p.getAttribute('#picture', 'href'), /^https:\/\/www\.google\.com\/maps\/@/); await p.click(`[data-w="${i === 4 ? 'does not know' : want[i]}"]`); }
    await p.click('#back'); assert.equal(await text(p, '.chip.on'), 'does not know'); await p.click(`[data-w="${want[4]}"]`); // the wrong tap is put right
    await p.goto('about:blank'); await p.goto(`${o.url}/${FAST}#test`); await p.waitForSelector('#P2B'); await tomorrow(); assert.match(await text(p, '#P2B'), /Go on, 5 of 9/); await p.click('#P2B'); assert.match(await text(p, '.kit h1'), /6 of 9/); // the phone closed the page: nothing is lost
    for (let i = 5; i < 9; i++) await p.click(`[data-w="${i === 8 ? 'left' : want[i]}"]`); await p.fill('#note', 'the lake, "then" MG Road'); await p.click('#finish'); assert.match(await text(p, '#row-P2'), /plain map\s+Done/); assert.equal(await p.locator('#verdict').count(), 0); // no result before all five
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('#csv')]), rows = readFileSync(await d.path(), 'utf8').trim().split('\r\n'); assert.equal(rows.length, 10); assert.equal(rows.filter((r) => /^P2,B,map,\d,.*,1,,7,No,,1,24\.0,/.test(r)).length, 8); assert.match(rows[9], /,right,left,0,,7,.*"the lake, ""then"" MG Road"$/);
  }],
  'test kit: the rule speaks after five people, and asks for five more only if it is not clear': [DESK, async (p, o) => {
    await p.goto(`${o.url}/#test`); await p.waitForSelector('#P1A');
    const fill = (from, to, slips) => p.evaluate(([a, b, m]) => { const k = app.kit, t0 = Date.now() - 24 * 3600e3; for (const q of k.ten.slice(a, b)) for (const [t, way] of q.plan) { const pts = k.points(t), miss = m[way][k.ten.indexOf(q) - a]; k.data[q.id + t] = { knows: 0, starts: 1, learned: t0, tested: Date.now(), sure: 5, answers: Object.fromEntries(pts.map((x, i) => [x.n, i < miss ? 'does not know' : x.answer])) }; } k.home(); }, [from, to, slips]);
    await p.evaluate(() => { for (const t of 'AB') Object.assign(app.kit.cell({ id: 'P1' }, t), { knows: 0, starts: 1, learned: Date.now() - 24 * 3600e3 }); for (const t of 'AB') for (let n = 1; n < 10; n++) app.kit.pictures[t + n] = 'good'; app.kit.home(); }); assert.match(await text(p, '#row-P1'), /Trip A, By Heart\s+Test\s+until .*\s+Trip B, plain map\s+Learned\. Test it after trip A/); // day two starts with the same trip as day one
    await fill(0, 5, { heart: [0, 0, 0, 0, 1], map: [2, 1, 3, 1, 1] }); assert.match(await text(p, '#verdict'), /^Keep the lesson.*\n+4 of 5 people were better with By Heart\. In all it is 7 answers ahead\. Every answer right: By Heart 4 of 5, plain map 0 of 5\.\s*$/); assert.equal(await p.locator('#P6B').count(), 0);
    await p.evaluate(() => { Object.assign(app.kit.data.P1A, { missed: [1, 3], rounds: 2, frames: 2000, shown: 100, note: 'the park, then "right"\nand a wall' }); }); const [file] = await Promise.all([p.waitForEvent('download'), p.click('#csv')]), made = report(fromCsv(readFileSync(await file.path(), 'utf8')));
    assert.equal(made, report(fromStore(await p.evaluate(() => app.kit.data), await points()))); assert.match(made, /^# The 24-hour test\n\n\*\*Keep the lesson\.[\s\S]*not smooth: P1 \(A, 20 pictures a second\)[\s\S]*P1, By Heart, trip A: the park, then "right" and a wall/); // the file and the store give the same report
    await p.evaluate(() => { app.kit.data.P3A.tested -= 15 * 3600e3; app.kit.data.P4B.knows = 2; app.kit.home(); }); assert.equal(await text(p, '#care'), 'Read this with care. Tested outside 20 to 28 hours: P3. Knew a trip before: P4.');
    await fill(0, 5, { heart: [0, 1, 1, 0, 2], map: [1, 2, 2, 0, 2] }); assert.match(await text(p, '#verdict'), /Not clear\. Test five more/); assert.equal(await p.locator('#P6B').count(), 1);
    await fill(5, 10, { heart: [1, 1, 1, 0, 0], map: [2, 3, 3, 2, 0] }); assert.match(await text(p, '#verdict'), /works better than a map, but it is not good enough yet.*\n+7 of 10 people/);
    await p.click('[data-clear="P1"]'); assert.match(await text(p, '[data-clear="P1"]'), /Delete P1\?/); await p.click('[data-clear="P1"]'); assert.equal(await p.locator('#verdict').count(), 0); assert.equal(await text(p, '#P1A'), 'Learn');
  }],
  'test kit: a store that is late and sends old states back loses nothing': [PHONE, async (p, o) => {
    await o.open(QUICK); await store(p); await p.click('#open-real'); await p.click('#open-test'); await p.waitForSelector('#P1A'); assert.match(await text(p, '.kit'), /go on with another device/);
    await p.click('#P1A'); await p.click('[data-knows="A0"]'); await p.click('[data-knows="B0"]'); await p.click('#start'); await p.waitForSelector('#next', { timeout: 9000 }); await p.waitForTimeout(250); await p.click('#next'); await p.waitForFunction('box.all.P1A.learned > 0');
    await p.evaluate(() => { for (const t of 'AB') for (let n = 1; n < 10; n++) app.kit.pictures[t + n] = 'good'; app.kit.save('pictures'); app.kit.now = () => Date.now() + 24 * 3600e3; app.kit.home(); }); await p.click('#P1A'); await p.click('[data-sure="8"]');
    const want = await p.evaluate(() => app.kit.points('A').map((q) => q.answer)); for (const w of want) { await p.click(`[data-w="${w}"]`); await p.waitForTimeout(90); } await p.fill('#note', 'the park'); await p.click('#finish'); await p.waitForFunction('box.all.P1A.tested > 0'); await p.waitForTimeout(250);
    const c = await p.evaluate(() => box.all.P1A); assert.deepEqual(Object.values(c.answers), want); assert.deepEqual([c.sure, c.note, c.method, c.starts, c.knows], [8, 'the park', 'heart', 1, 0]); assert.match(await text(p, '#row-P1'), /By Heart\s+Done/);
  }],
  'test kit: no store, a broken store, and another device': [PHONE, async (p, o) => {
    await o.open(QUICK); await store(p, true); await p.click('#open-real'); await p.click('#open-test'); await p.waitForSelector('#retry'); assert.match(await text(p, '.kit'), /cannot be kept.*may forget the answers before tomorrow/s); assert.equal(await text(p, '#here'), 'Only try it as P0'); await p.evaluate(() => { box.broken = false; }); await p.click('#retry'); await p.waitForSelector('#P1A');
    await p.evaluate(() => { const good = { rev: 18 }; for (const t of 'AB') for (let n = 1; n < 10; n++) good[t + n] = 'good'; Object.assign(box.all, { pictures: good, P1A: { answers: {}, knows: 0, starts: 1, learned: Date.now() - 24 * 3600e3, rev: 5 } }); box.changed(structuredClone(box.all)); }); assert.equal(await text(p, '#P1A'), 'Test'); // the other device did day one
    await p.click('#P1A'); await p.click('[data-sure="3"]'); await p.waitForSelector('[data-w="left"]'); const top = () => p.evaluate(() => document.querySelector('[data-w="left"]').getBoundingClientRect().top), was = await top();
    await p.evaluate(() => { box.broken = true; console.warn = () => {}; app.kit.save('P1A'); }); await p.waitForSelector('#unsaved'); assert.match(await text(p, '#unsaved'), /not saved yet/); assert.equal(await top(), was); // the warning does not move the answers under the finger
    await p.click('[data-w="right"]');
    await p.click('[data-w="left"]'); await p.evaluate(() => { box.broken = false; document.getElementById('save-now').click(); }); await p.waitForFunction('!document.getElementById("unsaved") && box.all.P1A.answers[2] === "left"'); assert.deepEqual(await p.evaluate(() => box.all.P1A.answers), { 1: 'right', 2: 'left' });
  }],
  'no 3D: the test does not start, and lost 3D memory comes back on a new canvas': [PHONE, async (p, o) => {
    // How many colours has the street? An empty one has one or two.
    const colours = () => p.evaluate(() => { app.stage.frame(0); const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = 60; c.height = 60; x.drawImage(document.getElementById('street'), 0, 0, 60, 60); const d = x.getImageData(0, 0, 60, 60).data, n = new Set(); for (let i = 0; i < d.length; i += 4) n.add(`${d[i] >> 3},${d[i + 1] >> 3},${d[i + 2] >> 3}`); return n.size; });
    const begin = async () => { await p.click('#P1A'); await p.click('[data-knows="A0"]'); await p.click('[data-knows="B0"]'); await p.click('#start'); };
    await p.goto(`${o.url}/#test`); await p.waitForSelector('#P1A'); await p.evaluate(() => { window.real = HTMLCanvasElement.prototype.getContext; console.warn = console.error = () => {}; HTMLCanvasElement.prototype.getContext = function no(k, ...a) { return /webgl/.test(k) ? null : real.call(this, k, ...a); }; });
    await begin(); assert.equal(await text(p, '#page h1'), 'The street does not open'); await p.click('#back'); assert.ok(await p.evaluate(() => !app.kit.data.P1A.starts && !app.kit.data.P1A.learned)); assert.equal(await text(p, '#P1A'), 'Learn'); // nothing was noted
    await p.click('#done'); await ready(p); await p.click('#learn'); assert.equal(await text(p, '#page h1'), 'The street does not open'); await p.click('#done'); await ready(p);
    await p.evaluate(() => { HTMLCanvasElement.prototype.getContext = real; }); await p.click('#open-real'); await p.click('#open-test'); await p.waitForSelector('#P1A'); await p.click('[data-clear="P1"]'); await p.click('[data-clear="P1"]');
    await begin(); await p.waitForFunction('app.stage?.stats.frames > 5'); assert.ok(await colours() > 12, `the street has ${await colours()} colours`); await p.evaluate(() => { window.first = app.stage; app.kit.clock.end(); }); await p.click('#next'); await p.click('[data-clear="P1"]'); await p.click('[data-clear="P1"]');
    await p.evaluate(() => { first.world.renderer.getContext().getExtension('WEBGL_lose_context').loseContext(); }); await p.waitForTimeout(200); // the phone was locked, and the memory stays away
    await begin(); await p.waitForFunction('app.stage !== first && app.stage.stats.frames > 5'); assert.ok(await colours() > 12, `after the loss, the street has ${await colours()} colours`); await p.waitForTimeout(1100); await p.evaluate(() => app.kit.clock.end()); await p.waitForSelector('#next'); const { frames, shown } = await p.evaluate(() => app.kit.data.P1A); assert.ok(frames > 5 && shown >= 1, `${frames} pictures in ${shown} s`);
  }],
  'private copy: answers and files go to the tools of the page': [PHONE, async (p, o) => {
    await p.goto(`${o.url}/private.html${QUICK}`); await ready(p); await p.click('#open-real'); await p.click('#open-test'); await p.waitForSelector('#P0A'); assert.match(await text(p, '.kit'), /kept on this private page/); assert.match(await text(p, '#pictures'), /\(2 done\)/); // the real state, not the older one that came first
    await p.evaluate(() => { Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { throw new DOMException('no', 'NotAllowedError'); } } }); }); await p.click('#P0A'); await p.click('[data-knows="A1"]'); await p.click('[data-knows="B0"]'); await p.waitForSelector('#dark'); assert.match(await text(p, '#dark'), /Auto-Lock to 5 minutes/); // that page may not keep the screen on
    for (let i = 0; i < 3; i++) await p.click('#back'); assert.match(await text(p, '#row-P0'), /Learn\s+not started yet/); assert.deepEqual(await p.evaluate(() => [claude.rows.get('P0A').knows, claude.rows.get('P0B').knows]), [1, 0]);
    await p.click('#pictures'); await p.click('[data-set="B9:Leave out"]'); await p.waitForFunction('claude.rows.get("pictures").B9 === "out"'); await p.click('#done'); await p.evaluate(() => { Object.assign(app.kit.cell({ id: 'P0' }, 'A'), { knows: 0, starts: 1, learned: 1, sure: 1, answers: { 1: 'right' } }); });
    await p.click('#csv'); await p.waitForFunction('claude.saved.length === 1'); const [name, file] = await p.evaluate(() => claude.saved[0]); assert.equal(name, 'by-heart-24h.csv'); assert.match(file, /^person,trip,way,.*\r\nP0,A,heart,1,Madhava Rao Circle,turn,right,right,1,/);
    await p.evaluate(() => { claude.refuse = true; }); await p.click('#csv'); await p.waitForSelector('[role="status"]'); assert.match(await text(p, '[role="status"]'), /not saved. The answers are still safe/);
  }],
  'storage blocked: it still teaches, and says that nothing is kept': [PHONE, async (p, o) => {
    await o.open(''); assert.equal(await p.locator('#no-save').count(), 0); await o.open(`blocked.html${QUICK}`); assert.match(await text(p, '#no-save'), /does not let the page save/); await p.click('#learn'); await ride(p); assert.match(await text(p, '.result'), /All 4 right/); await p.click('#done'); await ready(p); assert.match(await text(p, '.due'), /The check counts from/);
  }],
  'one file: works from disk with the network off': [PHONE, async (p, o) => {
    await p.context().setOffline(true); await p.goto(`file://${join(dist, 'by-heart.html')}${QUICK}`); await ready(p); assert.equal(await text(p, '.sentence'), HERO); await p.click('#learn'); await ride(p); assert.match(await text(p, '.result'), /All 4 right/); assert.equal(await p.evaluate(() => document.getElementById('area-data')), null);
  }],
};

const args = process.argv.slice(2), only = args.filter((a) => !a.startsWith('--')), kind = ['webkit', 'safari'].find((k) => args.includes(`--${k}`));
const list = Object.entries(tests).filter(([n]) => !only.length || only.some((a) => n.includes(a))), site = await serve(dist), browser = kind ? await launchWebDriver(kind) : await launch();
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
