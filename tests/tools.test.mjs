import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { loadArea, spot } from '../scripts/area.mjs';
import { findRoute, snapBoth } from '../src/engine/route.js';
import { makeGuide } from '../src/engine/guide.js';
import { PEOPLE, TRIPS, chanceOfKeep, decide, score, streetView, testPoints, toCsv } from '../src/engine/trial.js';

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
test('each person does both trips and both methods; the plan is balanced', () => {
  for (const p of PEOPLE) { assert.deepEqual(p.plan.map((q) => q[0]).sort(), ['A', 'B']); assert.deepEqual(p.plan.map((q) => q[1]).sort(), ['heart', 'map']); }
  const four = PEOPLE.slice(0, 4);
  assert.equal(four.filter((p) => p.plan[0][1] === 'heart').length, 2); assert.equal(four.filter((p) => p.plan.some(([t, m]) => t === 'A' && m === 'heart')).length, 2);
});
test('scores count only what was answered, and a decoy can be wrong too', () => {
  const p = testPoints(area, G.A), all = Object.fromEntries(p.map((q) => [q.n, q.answer]));
  assert.equal(score(p, all).perfect, true); assert.equal(score(p, {}).done, false);
  const foil = p.find((q) => q.type === 'carry on'); assert.equal(score(p, { ...all, [foil.n]: 'left' }).perfect, false);
});
test('the rule covers every result, and its error rates are as stated', () => {
  assert.equal(decide(5, 2).act, 'keep'); assert.equal(decide(4, 4).act, 'router'); assert.equal(decide(3, 0).act, 'change'); assert.equal(decide(4, 3).act, 'more'); assert.equal(decide(5, 5).act, 'router');
  assert.ok(Math.abs(chanceOfKeep(0.5, 0.5) - 0.104) < 0.001); assert.ok(Math.abs(chanceOfKeep(0.7, 0.7) - 0.138) < 0.001); assert.ok(Math.abs(chanceOfKeep(0.9, 0.4) - 0.763) < 0.001);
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
