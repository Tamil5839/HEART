// Test kit for the person who runs the five-person experiment.

import '@fontsource/kalam/latin-400.css';
import '@fontsource/kalam/latin-700.css';
import '@fontsource-variable/hanken-grotesk/wght.css';
import './ui/style.css';
import { inflate } from './engine/pack.js';
import { placeNamed, readArea } from './engine/area.js';
import { findRoute, snapBoth } from './engine/route.js';
import { makeGuide, say } from './engine/guide.js';
import { PEOPLE, TRIPS, chanceOfKeep, decide, score, streetView, testPoints, toCsv } from './engine/trial.js';
import { MapView } from './ui/map.js';
import { shelf } from './engine/memory.js';
import { h, clear, kms } from './ui/dom.js';

const KEY = 'by-heart-trial-1', SECONDS = 120, DAY = 864e5;
const store = shelf(), state = JSON.parse(store?.getItem(KEY) || '{}');
const save = () => store.setItem(KEY, JSON.stringify(state));
const cell = (p, t) => (state[`${p}${t}`] ||= { answers: {} });
const METHOD = { heart: 'By Heart lesson', map: 'Plain map' };

const kit = document.getElementById('kit');
let area, trips;

async function boot() {
  if (!store) throw new Error('This browser does not let the page save, so the results would be lost. Allow storage or use another browser.');
  await Promise.all([400, 700].map((w) => document.fonts.load(`${w} 14px Kalam`))); // the canvas map needs them
  area = readArea(await inflate(new Uint8Array(await (await fetch('./area.bin.gz')).arrayBuffer())));
  trips = Object.fromEntries(Object.entries(TRIPS).map(([id, t]) => {
    const from = placeNamed(area, t.from), to = placeNamed(area, t.to), at = (p) => snapBoth(area.snapper, p.x, p.y, 250);
    const guide = makeGuide(area, findRoute(area.graph, at(from), at(to), { price: 60 }));
    return [id, { id, from, to, guide, points: testPoints(area, guide) }];
  }));
  window.kit = { area, trips, state };
  home();
}

const link = (t, who) => `./#who=${who}&trip=${[t.from, t.to].map((p) => [...area.toLatLon(p.x, p.y).map((v) => v.toFixed(6)), encodeURIComponent(p.name)].join(',')).join(';')}`;
const pc = (v) => `${Math.round(v * 100)} %`;

function home() {
  const row = (p) => p.plan.map(([t, m]) => {
    const c = cell(p.id, t), T = trips[t], s = score(T.points, c.answers), ready = c.learned && Date.now() - c.learned > 20 * 3600e3;
    return h('tr', {}, h('td', {}, p.id), h('td', {}, `${t}: ${T.from.name} to ${T.to.name}`), h('td', {}, METHOD[m]),
      h('td', {}, c.learned ? new Date(c.learned).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : h('button.link', { type: 'button', 'data-learn': `${p.id}${t}`, onclick: () => learn(p, t, m) }, 'Start')),
      h('td', {}, c.learned ? h('button.link', { type: 'button', 'data-test': `${p.id}${t}`, onclick: () => test(p, t, m) }, s.done ? 'See' : ready ? 'Test now' : `Test after ${new Date(c.learned + DAY).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`) : ''),
      h('td', {}, s.done ? `${s.turns}/${s.turnsOf} turns, ${s.carry}/${s.carryOf} carry on${s.perfect ? ', all right' : ''}` : ''));
  });
  const all = PEOPLE.flatMap((p) => p.plan.map(([t, m]) => ({ p: p.id, t, m, s: score(trips[t].points, cell(p.id, t).answers) }))), done = all.filter((q) => q.s.done);
  const count = (m) => done.filter((q) => q.m === m && q.s.perfect).length, full = done.length === all.length;
  clear(kit).append(
    h('h1', {}, 'Does it last 24 hours?'),
    h('p', {}, 'Five people learn two real trips. One trip with By Heart, one with a plain map. Both get two minutes. Both trips use the simple route, so only the way of preparing differs. The next day each person says the way at nine street pictures that they have not seen before.'),
    h('h2', {}, 'The rule, fixed before the test'),
    h('p', {}, 'A person passes a trip if all nine answers are right.'),
    h('ul.rules', {}, h('li', {}, 'By Heart passes 4 or 5 people, and at least 2 more than the map: ', h('b', {}, 'keep the lesson.')), h('li', {}, 'Both pass 4 or 5: ', h('b', {}, 'keep the simple route, drop the 3D lesson.')), h('li', {}, 'By Heart passes 3 or fewer: ', h('b', {}, 'change it or stop.'))),
    h('p', {}, `Five people is a small test. If the two ways were equal, luck alone would say "keep" in ${pc(chanceOfKeep(0.5, 0.5))} to ${pc(chanceOfKeep(0.7, 0.7))} of tests. If By Heart works for 9 in 10 people and the map for 4 in 10, this test finds it in ${pc(chanceOfKeep(0.9, 0.4))} of tests.`),
    h('h2', {}, 'People'),
    h('div.scroll', {}, h('table', {}, h('thead', {}, h('tr', {}, ['Code', 'Trip', 'Prepares with', 'Learned', 'Next day', 'Result'].map((t) => h('th', {}, t)))), h('tbody', {}, PEOPLE.map(row)))),
    h('p', { id: 'verdict' }, done.length ? `${full ? 'Final' : `So far, ${done.length} of ${all.length} tests`}: By Heart ${count('heart')} passed, plain map ${count('map')} passed. ${full ? decide(count('heart'), count('map')).text : 'Do not decide yet.'}` : 'No results yet.'),
    h('div.act', {}, h('button', { type: 'button', id: 'csv', onclick: csv }, 'Save the results as CSV')),
    h('h2', {}, 'Before you start'),
    h('ul.rules', {}, h('li', {}, 'Ask five people who do not know these two trips. Use the codes P1 to P5, not names.'), h('li', {}, 'Open every picture link below yourself. If a link shows no street, take a photo there or change that point for everyone.'), h('li', {}, 'Do not tell people that there is a test the next day. Tell them after it.'), h('li', {}, 'Ask how sure they are before the first picture, from 0 to 10.')),
    ...Object.values(trips).map((t) => h('details', {}, h('summary', {}, `Trip ${t.id}: ${t.points.length} test points and the answers (do not show)`), h('ol.points', {}, t.points.map((p) => h('li', {}, h('a', { href: streetView(p), target: '_blank', rel: 'noopener noreferrer' }, `${p.n}. ${p.place}`), ` ${p.type}, answer: ${p.answer}`))))),
  );
}

function learn(p, t, m) {
  const T = trips[t], c = cell(p.id, t);
  const begin = () => { c.learned = Date.now(); c.method = m; save(); };
  if (m === 'heart') {
    clear(kit).append(h('h1', {}, `${p.id}: By Heart`), h('p', {}, `${T.from.name} to ${T.to.name}. Open the lesson, then press "Learn these ${T.guide.moments.length}". Stop after two minutes in total. If the lesson ends early, the person may repeat it.`),
      h('div.act', {}, h('a.main', { href: link(T, p.id), target: '_blank', id: 'open-lesson' }, 'Open the lesson'), clock(() => begin()), h('button', { type: 'button', id: 'finish', onclick: () => { begin(); home(); } }, 'Finished')));
    return;
  }
  const canvas = h('canvas.study-map'), list = h('ol.moves', {}, T.guide.moments.map((q, k) => h('li', {}, h('b.num', {}, k + 1), h('span.what', {}, h('span.where', {}, `${q.act}${q.onto ? ` onto ${say(q.onto)}` : ''}`), h('span.do', {}, `${kms(q.at - (T.guide.moments[k - 1]?.at || 0))} after ${k ? 'the last turn' : 'the start'}, near ${q.where}`)))));
  clear(kit).append(h('h1', {}, `${p.id}: plain map`), h('p', {}, `${T.from.name} to ${T.to.name}. Look at the map as you would before a trip. Drag and zoom as you like.`), canvas, list, h('div.act', {}, clock(() => {}), h('button.main', { type: 'button', id: 'finish', onclick: () => { begin(); home(); } }, 'Finished')));
  const map = new MapView(canvas, area);
  map.layers.route = { pts: T.guide.route.pts, ink: true }; map.layers.numbers = T.guide.moments.map((q, k) => ({ id: k, x: q.x, y: q.y, text: String(k + 1) }));
  map.layers.pins = [{ id: 'a', x: T.from.x, y: T.from.y, text: 'Start' }, { id: 'b', x: T.to.x, y: T.to.y, text: 'End' }];
  requestAnimationFrame(() => { map.resize(); map.fit(T.guide.route.pts); });
}

function clock(done) {
  const b = h('button', { type: 'button', id: 'clock', onclick: () => {
    if (b.dataset.on) return;
    b.dataset.on = '1'; const t0 = Date.now();
    const tick = () => { const left = SECONDS - Math.floor((Date.now() - t0) / 1000); b.textContent = left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left` : 'Time is up'; if (left > 0) setTimeout(tick, 250); else done(); };
    tick();
  } }, 'Start the two minutes');
  return b;
}

function test(p, t, m) {
  const T = trips[t], c = cell(p.id, t), words = ['left', 'straight', 'right', ...(T.points.some((q) => ['up', 'below'].includes(q.answer)) ? ['up', 'below'] : []), ...(T.points.some((q) => q.answer === 'back') ? ['back'] : []), 'does not know'];
  const show = (i) => {
    const q = T.points[i];
    if (!q) { c.tested = Date.now(); save(); home(); return; }
    clear(kit).append(h('h1', {}, `${p.id}, trip ${t}: ${i + 1} of ${T.points.length}`), i === 0 ? h('label', {}, 'How sure are you that you could ride it now? 0 to 10 ', h('input', { type: 'number', min: 0, max: 10, id: 'sure', value: c.sure ?? '', onchange: (e) => { c.sure = e.target.value; save(); } })) : null,
      h('p', {}, `Trip: ${T.from.name} to ${T.to.name}. Open the picture and ask: "You ride this way. What do you do here?" Do not say if it is right.`),
      h('div.act', {}, h('a.main', { href: streetView(q), target: '_blank', rel: 'noopener noreferrer' }, 'Open the picture')),
      h('div.chips', {}, words.map((w) => h('button.chip', { type: 'button', 'data-w': w, onclick: () => { c.answers[q.n] = w; save(); show(i + 1); } }, w))));
  };
  const first = T.points.findIndex((q) => c.answers[q.n] === undefined);
  if (first < 0) { clear(kit).append(h('h1', {}, `${p.id}, trip ${t}`), h('ol.points', {}, T.points.map((q) => h('li', {}, `${q.n}. ${q.place}: said ${c.answers[q.n]}, answer ${q.answer}`))), h('div.act', {}, h('button.main', { type: 'button', onclick: home }, 'Back'))); return; }
  show(first);
}

function csv() {
  const iso = (v) => (v ? new Date(v).toISOString() : '');
  const rows = PEOPLE.flatMap((p) => p.plan.flatMap(([t, m]) => { const c = cell(p.id, t); return trips[t].points.filter((q) => c.answers[q.n] !== undefined).map((q) => [p.id, t, m, q.n, q.type, q.answer, c.answers[q.n], c.answers[q.n] === q.answer ? 1 : 0, c.sure ?? '', iso(c.learned), iso(c.tested)]); }));
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv' })), a = h('a', { href: url, download: 'by-heart-24h.csv' });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
}

boot().catch((e) => { console.error(e); kit.append(h('p', {}, `The kit could not start. ${e.message}`)); });
