import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { loadArea, spot } from '../scripts/area.mjs';
import { findRoute, snapBoth } from '../src/engine/route.js';
import { makeGuide } from '../src/engine/guide.js';
import { PEOPLE, TRIPS, decide, outside, score, streetView, testPoints, toCsv, usable } from '../src/engine/trial.js';
import { fromCsv, fromStore, report } from '../scripts/results.mjs';

const area = loadArea(), at = (p) => snapBoth(area.snapper, p.x, p.y, 250);
const trip = (t) => makeGuide(area, findRoute(area.graph, at(spot(area, t.from)), at(spot(area, t.to)), { price: 60 }));
const G = Object.fromEntries(Object.entries(TRIPS).map(([id, t]) => [id, trip(t)]));

// DOM-free parts of browser modules
globalThis.document ??= { createElement: () => ({}), createTextNode: () => ({}) };
const { parseGpx, cuts, videoClock } = await import('../src/film.js');
const { calendarFile } = await import('../src/ui/pages.js');

test('every element name in the code is a plain name; Safari stops at others', () => {
  const dir = new URL('../src/', import.meta.url).pathname, files = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.js')); assert.ok(files.length > 15);
  for (const f of files) for (const [, tag] of readFileSync(dir + f, 'utf8').matchAll(/(?<![\w.])h\((['"`])([^'"`]*)\1/g).map((m) => [0, m[2].replace(/\$\{[^}]*\}/g, 'x')])) assert.match(tag, /^[a-z][a-z0-9]*(\.[a-z][\w-]*)*$/, `${f}: ${tag}`);
});
test('the two trial trips are matched and share no road', () => {
  const [a, b] = [G.A, G.B];
  assert.equal(a.moments.length, 5); assert.equal(b.moments.length, 5);
  assert.ok(Math.abs(a.route.secs - b.route.secs) < 60);
  const cells = (r) => new Set(r.pts.map(([x, y]) => `${Math.round(x / 60)},${Math.round(y / 60)}`)), A = cells(a.route), B = cells(b.route);
  assert.equal([...A].filter((k) => B.has(k)).length, 0);
});
test('test points: 5 turns and 4 "carry on" points in riding order', () => {
  for (const id of ['A', 'B']) {
    const p = testPoints(area, G[id]);
    assert.equal(p.filter((q) => q.type === 'turn').length, 5); assert.equal(p.filter((q) => q.type === 'carry on').length, 4);
    for (let i = 1; i < p.length; i++) assert.ok(p[i].at > p[i - 1].at);
    for (const q of p) { assert.ok(q.lat > 12.9 && q.lat < 13.02 && q.lon > 77.55 && q.lon < 77.67); assert.match(streetView(q), /^https:\/\/www\.google\.com\/maps\/@\?api=1&map_action=pano&viewpoint=12\.\d+,77\.\d+&heading=\d+/); }
  }
});
test('each picture is taken on the ridden road, before the junction, after the one before', () => {
  for (const id of ['A', 'B']) {
    const line = G[id].route.pts, dist = (x, y) => Math.min(...line.slice(1).map(([bx, by], i) => { const [ax, ay] = line[i], vx = bx - ax, vy = by - ay, u = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1))); return Math.hypot(ax + u * vx - x, ay + u * vy - y); }));
    for (const q of testPoints(area, G[id])) {
      const [x, y] = area.toXY(q.lat, q.lon), step = G[id].route.steps.find((s) => Math.abs(s.at - q.at) < 0.01), end = area.graph.end(step.d), away = Math.hypot(end[0] - x, end[1] - y);
      assert.ok(dist(x, y) < 2, `${id}${q.n} is ${dist(x, y).toFixed(1)} m from the route`); assert.ok(away > 12 && away < 75, `${id}${q.n} ${away}`);
      const to = (Math.atan2(end[0] - x, end[1] - y) * 180) / Math.PI; assert.ok(Math.abs(((q.heading - to + 540) % 360) - 180) < 25, `${id}${q.n} looks at ${q.heading}, junction at ${to}`);
    }
  }
});
test('each person does both trips and both ways; By Heart gets neither the easier trip nor the better place', () => {
  const real = PEOPLE.filter((p) => !p.trial), n = (f) => real.filter(f).length; assert.equal(real.length, 10); assert.equal(PEOPLE.filter((p) => p.trial).length, 1); assert.deepEqual(real.filter((p) => p.later).map((p) => p.id), ['P6', 'P7', 'P8', 'P9', 'P10']);
  for (const p of PEOPLE) { assert.deepEqual(p.plan.map((q) => q[0]).sort(), ['A', 'B']); assert.deepEqual(p.plan.map((q) => q[1]).sort(), ['heart', 'map']); }
  assert.equal(n((p) => p.plan.some(([t, m]) => t === 'A' && m === 'heart')), 5); assert.equal(n((p) => p.plan[0][1] === 'heart'), 5); assert.equal(n((p) => p.plan[0][0] === 'A'), 6); // not 5: see trial.js
  const five = real.slice(0, 5); assert.equal(five.filter((p) => p.plan[0][1] === 'heart').length, 3); assert.equal(five.filter((p) => p.plan.some(([t, m]) => t === 'A' && m === 'heart')).length, 3); // as even as five can be
  const four = real.slice(0, 4); assert.equal(four.filter((p) => p.plan[0][1] === 'heart').length, 2); assert.equal(four.filter((p) => p.plan.some(([t, m]) => t === 'A' && m === 'heart')).length, 2);
});
test('scores count every point, and a point can be left out or get another picture', () => {
  const p = testPoints(area, G.A), all = Object.fromEntries(p.map((q) => [q.n, q.answer])), foil = p.find((q) => q.type === 'carry on');
  assert.deepEqual(score(p, all), { of: 9, given: 9, right: 9, turns: 5, turnsOf: 5 }); assert.equal(score(p).given, 0); assert.equal(score(p, { ...all, [foil.n]: 'left' }).right, 8);
  const some = usable(p, { A2: 'out', A3: 'https://example.org/x', A4: 'good', B1: 'out' }, 'A'); assert.deepEqual(some.map((q) => q.n), [1, 3, 4, 5, 6, 7, 8, 9]); assert.equal(some[1].link, 'https://example.org/x'); assert.equal(some[2].link, streetView(p[3]));
});
test('the rule: each result leads to one decision', () => {
  const people = (heart, map, of = 9) => heart.map((h, i) => ({ heart: { right: h, of }, map: { right: map[i], of } }));
  const say = (...a) => decide(people(...a)).act;
  assert.equal(say([9, 9, 9, 9, 8], [7, 8, 6, 8, 8]), 'keep'); assert.equal(say([8, 9, 8, 8, 6], [7, 7, 6, 7, 6]), 'improve');
  assert.equal(say([9, 9, 9, 9, 9], [9, 9, 9, 9, 6]), 'router'); assert.equal(say([9, 9, 9, 9, 7], [9, 9, 9, 8, 7]), 'router');
  assert.equal(say([6, 7, 6, 7, 6], [6, 6, 6, 7, 6]), 'stop'); assert.equal(say([4, 4, 4, 4, 4], [8, 8, 8, 8, 8]), 'stop');
  assert.equal(say([8, 8, 8, 8, 5], [7, 7, 7, 7, 5]), 'more'); // four people better, but only by four answers
  assert.equal(say([9, 9, 6, 6, 6], [4, 5, 6, 6, 6]), 'more'); // a big gain, but from two people only
  const ten = [8, 8, 8, 8, 5, 8, 8, 8, 7, 7]; assert.equal(say(ten, [7, 7, 7, 7, 5, 6, 6, 6, 7, 7]), 'improve'); assert.equal(say(ten, [7, 7, 7, 7, 5, 6, 7, 7, 7, 7]), 'stop'); // with ten there is no third round
  assert.equal(decide(people([8, 8, 8, 8, 8], [7, 7, 7, 7, 7], 8)).act, 'keep'); // eight points left, all of them right
  assert.equal(decide([...people([7], [6], 7), ...people([9, 9, 9, 9], [8, 8, 8, 8])]).gain, 5.29);
});
test('the report hides the results until five people are done, then it says what the rule says and where to improve', () => {
  const all = { A: testPoints(area, G.A), B: testPoints(area, G.B) }, t0 = Date.UTC(2026, 0, 5, 12, 30), docs = {}; // invented people
  const add = (p, slips, sure, more = {}) => p.plan.forEach(([t, way]) => { docs[p.id + t] = { knows: 0, starts: 1, rounds: 1, missed: way === 'heart' ? [0] : [], learned: t0, tested: t0 + 24 * 3600e3, sure: sure[way], answers: Object.fromEntries(all[t].map((q) => [q.n, slips[way].includes(q.n) ? 'does not know' : q.answer])), ...more }; });
  const [P0, ...five] = PEOPLE.slice(0, 6), read = () => report(fromStore(docs, all));
  docs.P0A = { knows: 1, answers: {}, rev: 2 }; assert.doesNotMatch(read(), /P0, the person/); // two answers before the start are not a lesson
  Object.assign(docs.P0A, { starts: 1, rounds: 1, learned: t0, frames: 5800, shown: 100, screen: '390 x 664' }); assert.match(read(), /0 of 5 people are done[\s\S]*This does not count\.[\s\S]*\| A \| By Heart \| not asked yet \| - \| - \| 1 \| 58 \| 390 x 664 \| - \| - \|\n$/); delete docs.P0A; // P0 shows from day one on
  assert.deepEqual([19.4, 19.6, 28.4, 28.6].map(outside), [true, false, false, true]); // the second trip follows the first one
  for (const p of five.slice(0, 4)) add(p, { heart: [], map: [1, 2] }, { heart: 9, map: 8 });
  Object.assign(docs, { P5A: { knows: 0, starts: 1, learned: t0, answers: {} } }); let r = read(); assert.match(r, /4 of 5 people are done\. The results stay hidden/); assert.match(r, /P5 \| A: test it from Tue 14:00 to Tue 22:00 \| B: not learned yet/); assert.doesNotMatch(r, /better|of 9|went wrong/); // Indian time
  add(five[4], { heart: [3], map: [3] }, { heart: 7, map: 2 }, { tested: t0 + 30 * 3600e3, knows: 1 }); Object.assign(docs.P2A, { frames: 1190, shown: 100, screen: '390 x 664' }); Object.assign(docs.P3B, { frames: 5900, shown: 100 }); r = read();
  assert.match(r, /^# The 24-hour test\n\n\*\*Keep the lesson\./); assert.match(r, /4 of 5 people were better with By Heart\. In all it is 8 answers ahead\..* in 2 of 32 cases/); // the fifth person has no lead, so two of the 32 patterns are as good
  assert.match(r, /Tested outside 20 to 28 hours: P5 \(A, 30\.0 h\), P5 \(B, 30\.0 h\)/); assert.match(r, /Knew a trip: P5 \(A, partly\)/); assert.match(r, /The street was not smooth: P2 \(A, 12 pictures a second\)\./);
  const first = r.split('They said |\n')[1].split('\n')[1]; assert.ok(first.startsWith(`| A3 ${all.A[2].place}`) && first.includes('| 2 of 3 | does not know |'), first); // what By Heart did not keep comes first
  assert.match(r, /Sure, but wrong \| 1 of 5 \(P5 said 7, 8 of 9 right\) \| 4 of 5/); assert.match(r, /wrong in the lesson: 5 of 5 were right the next day/); assert.doesNotMatch(r, /P0, the person/);
  add(P0, { heart: [], map: [] }, { heart: 5, map: 5 }); assert.match(read(), /This does not count\.[\s\S]*\| A \| By Heart \| 9 of 9 \| 5 \| 24\.0 \| 1 \| - \| - \|/); assert.equal(read().split('## P0')[0], `${r.trimEnd()}\n\n`);
  assert.throws(() => fromCsv('person,trip,way\r\nP1,A,map\r\n'), /the plan says heart/);
});
test('CSV quotes what needs quotes', () => { assert.match(toCsv([['P1', 'a,b', 'x"y']]), /P1,"a,b","x""y"/); });

test('a GPX ride gives one clip time for each decision, in order', () => {
  const g = G.A, t0 = Date.UTC(2026, 11, 20, 3, 0, 0), speed = 6; let s = 0;
  const pts = g.route.pts.map((p, i, a) => { if (i) s += Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]); const [lat, lon] = area.toLatLon(p[0] + 4, p[1] - 3); return `<trkpt lat="${lat}" lon="${lon}"><ele>900</ele><time>${new Date(t0 + (s / speed) * 1000).toISOString()}</time></trkpt>`; });
  const track = parseGpx(`<gpx><trk><trkseg>${pts.join('')}</trkseg></trk></gpx>`); assert.equal(track.length, g.route.pts.length);
  const c = cuts(area, g, track, t0 + 5000); assert.equal(c.size, 5);
  g.moments.forEach((m, k) => assert.ok(Math.abs(c.get(k) - (m.at / speed - 5)) < 12, `${k}: ${c.get(k)} vs ${m.at / speed - 5}`));
  assert.equal(cuts(area, G.B, track, t0).size, 0);
  assert.equal(parseGpx('<gpx><trkpt lat="1" lon="2"></trkpt></gpx>').length, 0);
});
test('the recording time is read from a video header', async () => {
  const box = (type, body) => { const b = new Uint8Array(8 + body.length); new DataView(b.buffer).setUint32(0, b.length); b.set([...type].map((c) => c.charCodeAt(0)), 4); b.set(body, 8); return b; };
  const head = new Uint8Array(100), v = new DataView(head.buffer), when = Date.UTC(2026, 11, 20, 3, 0, 5);
  v.setUint32(4, when / 1000 + 2082844800); v.setUint32(12, 600); v.setUint32(16, 600 * 42);
  const file = new Blob([box('ftyp', new Uint8Array(12)), box('mdat', new Uint8Array(500)), box('moov', box('mvhd', head))]);
  assert.deepEqual(await videoClock(file), { made: when, seconds: 42 }); assert.equal(await videoClock(new Blob([new Uint8Array(40)])), null);
});
test('the calendar file is valid: CRLF, short lines, escaped commas', () => {
  const s = calendarFile({ from: { name: 'A, B' }, to: { name: 'C'.repeat(90) } }, G.A, new Date(Date.UTC(2026, 11, 24, 2, 30)), new Date(Date.UTC(2026, 11, 23)));
  assert.match(s, /^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\n/); assert.match(s, /DTSTART:20261224T023000Z/); assert.match(s, /A\\, B/);
  for (const l of s.split('\r\n')) assert.ok(l.length <= 75, l); assert.ok(!/[^\r]\n/.test(s));
});
