// The kit for the five-person test. It is a screen of the app, so one phone is
// enough: open the page with #test. One person runs the test, reads the
// questions aloud and hands over the phone for two minutes at a time.

import { h, clear, kms } from './dom.js';
import { page, tick } from './pages.js';
import { MapView } from './map.js';
import { awake } from '../awake.js';
import { Lesson } from './lesson.js';
import { Voice } from './voice.js';
import { Memory, shelf } from '../engine/memory.js';
import { placeNamed } from '../engine/area.js';
import { findRoute, snapBoth } from '../engine/route.js';
import { callMark, makeGuide, say } from '../engine/guide.js';
import { lesson as lessonSteps } from '../engine/plan.js';
import { pointAt } from '../engine/graph.js';
import { PEOPLE, RULE, TRIPS, decide, outside, score, testPoints, toCsv, usable } from '../engine/trial.js';

const SECONDS = 120, HOUR = 3600e3, SLACK = 0.5, BREAK = 5 * 60e3, KEY = 'by-heart-test-1';
const WAY = { heart: 'By Heart', map: 'Plain map' }, KNOWS = ['No', 'Partly', 'Yes'];
const when = (t) => new Date(t).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
const clockTime = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const span = (a, b) => (new Date(a).toDateString() === new Date(b).toDateString() ? `${when(a)} to ${clockTime(b)}` : `${when(a)} to ${when(b)}`);
const button = (text, onclick, props = {}) => h(props.main ? 'button.main' : props.quiet ? 'button.quiet' : 'button', { type: 'button', onclick, id: props.id, disabled: props.disabled }, text);
const act = (...kids) => h('div.act', {}, kids);
// Answers. A tap opens the next screen, with new answers in the same place. So
// for a moment they do not react: a double tap must not answer two questions.
const chips = (kids, tight) => { const d = h(`div.chips${tight ? '.tight' : ''}`, {}, kids); d.inert = true; setTimeout(() => { d.inert = false; }, 300); return d; };
const copier = (text, what, other, props) => { const b = button(text, async () => { try { await navigator.clipboard.writeText(what); b.textContent = 'Copied'; } catch { b.textContent = other; } }, props); return b; };
const INVITE = 'Hey! I\'m trying out two ways to learn a route before you ride it. Takes about 12 minutes on my phone, plus a 10 minute call the next day. Do you have time this week?';
const compass = (d) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(d / 45) % 8];

// This browser keeps the answers, or the page brings its own store. See scripts/private.mjs.
// A store gives { all, put(id, data) } and calls changed(all) after every change.
function browserStore(changed) {
  const s = shelf(); if (!s) return null;
  const read = () => JSON.parse(s.getItem(KEY) || '{}');
  addEventListener('storage', (e) => { if (e.key === KEY) changed(read()); }); // another tab
  return { all: read(), put: async (id, data) => s.setItem(KEY, JSON.stringify({ ...read(), [id]: data })) };
}

export class Kit {
  constructor(app) { this.app = app; this.area = app.area; this.now = () => Date.now(); this.seconds = SECONDS; this.dirty = new Set(); }

  async open(here = false) { // here: do not use the page's own store
    this.view = 'opening'; if (location.hash !== '#test') location.hash = 'test'; // a reload comes back here
    this.app.show(page('kit', [h('p', {}, 'Opening the test…')]));
    const news = (all) => this.#news(all), own = globalThis.testStore && !here;
    try {
      this.store ||= own ? await globalThis.testStore(news) : browserStore(news);
      if (!this.store) throw new Error('This browser does not let the page save.');
    } catch (e) {
      const small = own && shelf();
      this.app.show(page('kit', [h('h1', {}, 'The answers cannot be kept'), h('p', {}, `${e.message} Do not start the test before this works. Try again, or open this page in another browser.`), small ? h('p', {}, 'You can still try it as P0. But this browser may forget the answers before tomorrow.') : null,
        act(button('Try again', () => this.open(), { main: true, id: 'retry' }), small ? button('Only try it as P0', () => this.open(true), { id: 'here' }) : null, button('Back to the app', () => this.leave(), { quiet: true }))]));
      return;
    }
    if (!this.data) { this.data = structuredClone(this.store.all); this.shared = Boolean(own); }
    this.#clean();
    this.trips ||= Object.fromEntries(Object.entries(TRIPS).map(([id, t]) => {
      const from = placeNamed(this.area, t.from), to = placeNamed(this.area, t.to), at = (p) => snapBoth(this.area.snapper, p.x, p.y, 250);
      const guide = makeGuide(this.area, findRoute(this.area.graph, at(from), at(to), { price: 60 }));
      return [id, { id, from, to, guide, areas: t.areas, points: testPoints(this.area, guide) }];
    }));
    this.home();
  }
  #clean() { this.memory = new Memory(this.area, null); this.voice = new Voice(this.memory); } // for each person: no turns known, no names changed, no sound
  leave() { this.view = ''; this.clock?.stop(); if (location.hash === '#test') location.hash = ''; this.app.memory.apply(); this.app.plan.options = null; this.app.go('plan'); }

  // --- the answers. One write at a time. What was not saved stays here and is tried again.
  // Each document counts its changes (rev). A store sends our own writes back,
  // sometimes late: only a higher count is news. The objects stay the same ones,
  // because the open screen writes into them.
  cell(p, t) { return (this.data[p.id + t] ||= { answers: {} }); }
  get pictures() { return (this.data.pictures ||= {}); }
  save(id) {
    if (id) { this.data[id].rev = (this.data[id].rev || 0) + 1; this.dirty.add(id); }
    clearTimeout(this.later);
    return (this.saving ||= this.#write().finally(() => { this.saving = null; this.#note(); if (this.dirty.size) this.later = setTimeout(() => this.save(), this.lost ? 5000 : 0); }));
  }
  async #write() {
    while (this.dirty.size) {
      const id = [...this.dirty][0]; this.dirty.delete(id);
      try { await this.store.put(id, structuredClone(this.data[id])); } catch (e) { console.warn('not saved', e); this.dirty.add(id); this.lost = true; return; }
    }
    this.lost = false;
  }
  #note() { // it comes in below, so that it cannot move an answer away from under a finger
    const bar = document.getElementById('unsaved');
    if (!this.lost) bar?.remove(); else if (!bar) document.querySelector('#page .kit')?.append(h('p.unsaved', { id: 'unsaved', role: 'alert' }, 'The last answer is not saved yet. Keep this page open. ', button('Save now', () => this.save(), { id: 'save-now' })));
  }
  #news(all) { // from another device
    let fresh = false;
    for (const [id, now] of Object.entries(this.data ? all : {})) {
      const mine = (this.data[id] ||= {}); if ((now.rev || 0) <= (mine.rev || 0)) continue;
      for (const k of Object.keys(mine)) delete mine[k];
      Object.assign(mine, structuredClone(now)); fresh = true;
    }
    if (fresh && this.view === 'home') this.home();
  }
  #show(view, kids) { this.view = view; this.app.show(page('kit', kids)); this.#note(); }

  // --- what is done, and what comes next
  points(t) { return usable(this.trips[t].points, this.pictures, t); }
  result(people) { const got = people.map((p) => p.plan.every(([t]) => this.cell(p, t).tested) && Object.fromEntries(p.plan.map(([t, m]) => [m, score(this.points(t), this.cell(p, t).answers)]))); return got.every(Boolean) ? decide(got) : null; }
  get five() { return PEOPLE.filter((p) => !p.trial && !p.later); }
  get ten() { return PEOPLE.filter((p) => !p.trial); }
  get unseen() { return Object.values(this.trips).flatMap((t) => t.points.map((p) => t.id + p.n)).filter((id) => !this.pictures[id]).length; }
  get locked() { return this.ten.some((p) => p.plan.some(([t]) => Object.keys(this.cell(p, t).answers || {}).length)); }

  // The one blue button of the overview is the next step: first a trip that is
  // due for the questions, then the next trip to learn.
  #next(people) {
    const all = people.flatMap((p) => p.plan.map(([t]) => ({ id: p.id + t, p, t, c: this.cell(p, t) })));
    return this.unseen ? null : (all.find(({ p, t, c }) => c.learned && !c.tested && (p.trial ? p.plan.every(([q]) => this.cell(p, q).learned) : this.now() >= this.#from(p, t) || Object.keys(c.answers || {}).length)) || all.find(({ c }) => !c.learned))?.id;
  }
  // From 20 hours on. The second trip comes right after the first one, so it may be a little younger.
  #from(p, t) { return this.cell(p, t).learned + (RULE.hours[0] - (this.cell(p, p.plan[0][0]).tested ? SLACK : 0)) * HOUR; }

  home(last) { // last: the person who was here just now
    awake(false);
    const total = Object.values(this.trips).reduce((n, t) => n + t.points.length, 0), seen = total - this.unseen, five = this.result(this.five), ten = five?.act === 'more' && this.result(this.ten);
    const people = PEOPLE.filter((p) => !p.later || five?.act === 'more'), next = this.#next(people);
    this.#show('home', [
      h('h1', {}, 'Does it last 24 hours?'),
      h('p', {}, 'Five people learn two real trips, one with By Heart and one with a plain map. Both ways get two minutes and the same simple route. The next day each person says the way at street pictures.'),
      five ? this.#verdict(ten || five, ten ? this.ten : this.five) : null,
      ...(seen < total ? [h('h2', {}, '1. Alone, before the first person'), act(button(`Check the ${total} street pictures${seen ? ` (${seen} done)` : ''}`, () => this.checkPictures(), { main: true, id: 'pictures' }))]
        : [h('h2.done', {}, `1. All ${total} pictures checked `, button('Look again', () => this.checkPictures(), { quiet: true, id: 'pictures' }))]),
      h('h2', {}, '2. The people'),
      h('p', {}, 'P0 is you. First try all of it on yourself, about 15 minutes. P0 does not count.', next ? ' The blue button is the next step.' : ''),
      h('details', { id: 'how' }, h('summary', {}, 'How to run it'), h('ul.rules', {}, [
        ['The five people: ', 'take people who do not ride every week in Basavanagudi, Richmond Town, Shivajinagar or Indiranagar. ', copier('Copy a message for them', INVITE, INVITE, { id: 'invite' })],
        ['Your phone: ', 'switch on Do Not Disturb, and switch off Low Power Mode. Set Auto-Lock to 5 minutes. If not, the screen goes dark while somebody reads.'],
        ['Day one, 12 minutes: ', 'the left trip, a break of five minutes, the right trip. Do not help. Do not say that you will ask about the trips.'],
        ['Before you go: ', '"Can I call you tomorrow for ten minutes?"'],
        ['Day two, 10 minutes: ', `${RULE.hours[0]} to ${RULE.hours[1]} hours later, again the left trip first. Side by side or in a call. In a call, send the link of each picture. They look at the picture only, not at a map.`],
        ['If something goes wrong ', 'in the two minutes, or somebody drops out, press Clear and take another person for that code.'],
      ].map(([a, ...b]) => h('li', {}, h('b', {}, a), b)))),
      h('table', {}, h('tbody', {}, people.map((p) => h('tr', { id: `row-${p.id}` }, h('th', {}, p.id, this.#empty(p) ? null : this.#clear(p)), p.plan.map((q, i) => h('td', {}, this.#status(p, q, i, next))))))),
      five ? null : h('p.small', {}, 'The results show when all five people are done.'),
      h('h2', {}, '3. The rule, fixed before the first person'),
      h('ul.rules', {}, h('li', {}, h('b', {}, 'Better than a map: '), `at least ${RULE.five.people} of 5 people get more answers right with By Heart, and at least ${RULE.five.answers} more in all.`),
        h('li', {}, h('b', {}, 'Not better: '), `${RULE.five.stop} more in all, or fewer.`), h('li', {}, h('b', {}, 'Not clear: '), `anything between. Then five more people. With ten, the bar is ${RULE.ten.people} people and ${RULE.ten.answers} answers.`),
        h('li', {}, h('b', {}, 'Good enough: '), 'at least 4 of 5 people have every answer right. One wrong turn is enough to get lost.')),
      act(button('Save the answers as a file', () => this.csv(), { id: 'csv' }), button('Back to the app', () => this.leave(), { id: 'done' })),
      h('p.small', {}, `Use the codes, not names. ${this.shared ? 'The answers are kept on this private page. You can go on with another device.' : 'The answers are kept in this browser only. Use the same device on both days.'}`),
    ]);
    if (last && !five) document.getElementById(`row-${last.id}`)?.scrollIntoView({ block: 'center' }); // the result is at the top
    if (next) document.getElementById(next)?.scrollIntoView({ block: 'nearest' });
  }
  #empty(p) { return p.plan.every(([t]) => this.cell(p, t).knows === undefined && !this.cell(p, t).starts); }
  #wipe(p) { for (const [t] of p.plan) { this.data[p.id + t] = { answers: {}, rev: this.cell(p, t).rev }; this.save(p.id + t); } }
  #clear(p) {
    const b = button('Clear', () => { if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = `Delete ${p.id}?`; return; } this.#wipe(p); this.home(p); }, { quiet: true });
    b.dataset.clear = p.id; return b;
  }
  #status(p, [t, m], i, next) {
    const c = this.cell(p, t), n = this.points(t).length, got = Object.keys(c.answers || {}).length, go = (text, fn, note) => [button(text, fn, { id: `${p.id}${t}`, main: next === p.id + t }), note ? h('span', {}, note) : null];
    const from = this.#from(p, t), to = c.learned + RULE.hours[1] * HOUR, early = !p.trial && this.now() < from;
    const other = this.cell(p, p.plan[0][0]), wait = i && (c.learned ? !c.tested && !other.tested : !other.learned); // both days start with the left trip
    return [h('b', {}, `Trip ${t}, ${m === 'map' ? 'plain map' : WAY[m]}`),
      ...(wait ? [h('span', {}, `${c.learned ? 'Learned. Test it ' : ''}after trip ${p.plan[0][0]}`)] : !c.learned ? go('Learn', () => this.before(p, t, m), c.starts ? 'was stopped' : !i && c.knows !== undefined ? 'not started yet' : '')
        : !c.tested && !p.trial && !early && this.unseen ? [h('span', {}, 'Check the pictures first')]
        : !c.tested ? go(got ? `Go on, ${got} of ${n}` : 'Test', () => this.test(p, t), p.trial ? 'any time' : early ? span(from, to) : this.now() > to ? 'late, do it soon' : `until ${when(to)}`)
          : p.trial || this.result(this.five) ? go('See', () => this.see(p, t, m), `${score(this.points(t), c.answers).right} of ${n} right`) : [h('span', {}, 'Done')])];
  }
  #verdict(d, people) {
    const odd = (text, f) => { const who = people.filter((p) => p.plan.some(([t]) => f(this.cell(p, t)))).map((p) => p.id); return who.length ? `${text}: ${who.join(', ')}. ` : ''; };
    const care = odd(`Tested outside ${RULE.hours[0]} to ${RULE.hours[1]} hours`, (c) => outside((c.tested - c.learned) / HOUR)) + odd('Knew a trip before', (c) => c.knows === 2) + odd('Started a trip twice', (c) => c.starts > 1);
    return h('div.verdict', { id: 'verdict' }, h('p.big', {}, d.text), h('p', {}, `${d.more} of ${d.n} people were better with By Heart. In all it is ${Math.abs(d.gain)} answers ${d.gain < 0 ? 'behind' : 'ahead'}. Every answer right: By Heart ${d.heart} of ${d.n}, plain map ${d.map} of ${d.n}.`), care ? h('p', { id: 'care' }, h('b', {}, 'Read this with care. '), care) : null);
  }

  // --- before the first person: look at every picture
  checkPictures() {
    const lock = this.locked, set = (id, v) => { this.pictures[id] = v; this.save('pictures'); };
    const item = (t, p) => {
      const id = t + p.n, li = h('li', {}), draw = () => {
        const now = this.pictures[id], own = /^https:/.test(now), pick = (text, v, on) => h('button', { type: 'button', 'aria-pressed': String(on), disabled: lock, 'data-set': `${id}:${text}`, onclick: () => { if (v) { set(id, v); draw(); } else ask(); } }, text);
        clear(li).append(h('b', {}, `${p.n}. ${p.place}`), h('p', {}, `You come ${p.road ? `along ${say(p.road)}` : 'from a small road'}, going ${compass(p.heading)}${p.up ? ', on the flyover and not below it' : ''}. Right answer: ${p.answer}.`),
          h('a.link', { href: usable([p], this.pictures, t)[0]?.link || usable([p], {}, t)[0].link, target: '_blank', rel: 'noopener noreferrer' }, 'Open the picture'),
          h('div.seg', {}, pick('Good', 'good', now === 'good'), pick('Other link', '', own), pick('Leave out', 'out', now === 'out')));
      };
      const ask = () => {
        const input = h('input', { type: 'url', placeholder: 'https://…', 'aria-label': `Link for picture ${p.n}` }), bad = h('p.small', { role: 'alert' });
        li.append(h('form.other', { novalidate: true, onsubmit: (e) => { e.preventDefault(); const v = input.value.trim(); if (!/^https:\/\/\S+$/.test(v)) { bad.textContent = 'Paste a link that starts with https://'; return; } set(id, v); draw(); } }, h('p', {}, 'In Google Maps, go to a better place, look along the road, and copy the link with Share.'), input, bad, h('button.main', { type: 'submit' }, 'Use this link')));
        input.focus();
      };
      draw(); return li;
    };
    this.#show('pictures', [h('h1', {}, 'Check the pictures'),
      h('p', {}, 'A picture is good if you look along the road that you ride on and see the junction ahead. If it shows another road, use another link. If there is no picture, leave the point out. It is then left out for everybody. Try to keep at least 7 for each trip.'),
      h('p', {}, h('b', {}, lock ? 'A person has answered already, so the pictures cannot change any more.' : 'This page has the answers. Do not show it to the people.')),
      ...Object.values(this.trips).flatMap((t) => [h('h2', {}, `Trip ${t.id}: ${t.from.name} to ${t.to.name}`), h('ol.points', {}, t.points.map((p) => item(t.id, p)))]),
      act(button('Done', () => this.home(), { main: true, id: 'done' }))]);
  }

  // --- day one: two minutes, then the phone comes back. One thing on each screen,
  // and each answer opens the next screen, so that nobody has to look for the
  // next step. Both trips are asked about before the first one, so that nobody
  // has to be replaced half way.
  before(p, t, m) {
    const i = p.plan.findIndex(([q]) => this.cell(p, q).knows === undefined);
    if (i < 0) this.#ready(p, t, m, () => this.home(p)); else this.#knows(p, t, m, i);
  }
  #knows(p, t, m, i) {
    const [q] = p.plan[i], T = this.trips[q], x = this.cell(p, q), area = T.areas[0] === T.from.name ? '' : ` in ${T.areas[0]}`;
    const pick = (k) => { x.knows = k; this.save(p.id + q); if (i) this.#ready(p, t, m, () => this.#knows(p, t, m, i)); else this.#knows(p, t, m, 1); };
    this.#show('knows', [h('h1', {}, `${p.id}: question ${i + 1} of 2`), h('p', {}, p.trial ? 'You are the person now. Answer for yourself.' : 'Ask:'), h('p.say', {}, `Do you know the way from ${T.from.name}${area} to ${T.to.name} in ${T.areas[1]}?`),
      chips(KNOWS.map((text, k) => h(`button.chip${x.knows === k ? '.on' : ''}`, { type: 'button', 'data-knows': `${q}${k}`, onclick: () => pick(k) }, text))),
      act(button('Back', () => (i ? this.#knows(p, t, m, 0) : this.home(p)), { quiet: true, id: 'back' }))]);
  }
  #ready(p, t, m, back) {
    const c = this.cell(p, t), T = this.trips[t], rest = p.plan[0][0] === t ? 0 : this.cell(p, p.plan[0][0]).learned + BREAK, old = !p.trial && p.plan.some(([q]) => this.cell(p, q).knows === 2);
    const dark = h('p', { id: 'dark', hidden: true }, h('b', {}, 'This page cannot keep the screen on. '), 'On an iPhone, first switch off Low Power Mode and set Auto-Lock to 5 minutes (Settings, Display & Brightness).'); awake(true).then((on) => { dark.hidden = on; });
    const start = () => {
      if (m === 'heart' && !this.app.street()) { this.#flat(p); return; }
      Object.assign(c, { method: m, starts: (c.starts || 0) + 1, missed: [], rounds: 0, frames: 0, shown: 0, screen: `${innerWidth} x ${innerHeight}` }); this.save(p.id + t); this.#begin(p, t, m);
    };
    this.#show('ready', [h('h1', {}, `${p.id}, trip ${t}: ${WAY[m]}`),
      old ? h('p', { id: 'knows-it' }, h('b', {}, `Take somebody else for ${p.id}. `), 'This person would answer from an old memory.') : null, old ? act(button('Somebody else is here', () => { this.#wipe(p); this.before(p, t, m); }, { main: true, id: 'other' })) : null,
      this.now() < rest && !p.trial ? h('p', { id: 'rest' }, h('b', {}, `First a break until ${clockTime(rest)}. `), 'Talk about something else.') : null, dark,
      p.trial ? null : h('p', {}, 'Say:'), h('p.say', {}, `You have two minutes to learn the way from ${T.from.name} to ${T.to.name}, so that you could ride it without a map. Use all the time. It stops by itself.`),
      p.trial ? null : h('p', {}, 'Then give them the phone. Do not help.'),
      h('div.act.stick', {}, button('Start the two minutes', start, { main: !old, id: 'start' })), act(button('Back', back, { quiet: true, id: 'back' }))]);
  }
  #flat(p) { // no clock and no note: nobody has seen anything yet
    this.#show('flat', [h('h1', {}, 'The street does not open'), h('p', {}, 'This page cannot draw the 3D street just now. Do not start the test. Close other apps and tabs, then close this page and open it again. All answers are kept.'), act(button('Back', () => this.home(p), { main: true, id: 'back' }))]);
  }
  #begin(p, t, m) {
    const t0 = performance.now(), speed = this.app.speed || 1, left = () => Math.max(0, this.seconds - ((performance.now() - t0) / 1000) * speed), c = this.cell(p, t);
    const text = () => { const s = Math.ceil(left()); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} left`; };
    const end = () => {
      this.clock.stop(); this.clock.over = true; this.lesson?.quit(); awake(false);
      c.learned = this.now(); this.save(p.id + t);
      this.#show('back', [h('div.score', {}, tick(true), h('p.big', {}, 'Time is up.')), ...(p.trial ? this.#mine(p) : [h('p.say', {}, 'Please give the phone back.'), act(button('I have the phone back', () => this.home(p), { id: 'next' }))])]);
    };
    const timer = setInterval(() => { for (const el of document.querySelectorAll('.left')) el.textContent = text(); if (!left()) end(); }, 200);
    this.clock = { left, text, end, stop: () => clearInterval(timer), over: false };
    awake(true); this.#clean();
    if (m === 'heart') this.#heart(p, t); else this.#map(p, t);
  }
  #mine(p) { // P0 has nobody to give the phone to: each step leads to the next one
    const [t, m] = p.plan.find(([q]) => !this.cell(p, q).learned) || [];
    return t ? [h('p', {}, `Next is trip ${t}, with a ${WAY[m].toLowerCase()}. P0 does not need the break of five minutes.`), act(button(`Go on with trip ${t}`, () => this.before(p, t, m), { main: true, id: 'next' }))]
      : [h('p', {}, 'That was day one. P0 does not count, so you can try day two now: nine street pictures for each trip.'), act(button('Try day two now', () => this.test(p, p.plan[0][0]), { main: true, id: 'next' }), button('Later', () => this.home(p), { quiet: true, id: 'later' }))];
  }
  async #heart(p, t, steps) {
    const { app, clock } = this, T = this.trips[t], c = this.cell(p, t), stage = app.street(); if (!stage) { clock.end(); return; }
    const lesson = this.lesson = app.lesson = new Lesson({ area: this.area, stage, root: document.getElementById('ride-ui'), guide: T.guide, memory: this.memory, voice: this.voice, left: () => clock.text().slice(0, 4), locked: true, steps });
    this.view = 'lesson'; let full = null; const seen = stage.stats.frames, t0 = performance.now();
    try { full = await lesson.run(); } catch (e) { if (e.name !== 'Cancelled') console.error(e); } finally { stage.stop(); this.lesson = app.lesson = null; }
    c.missed = [...new Set([...c.missed, ...lesson.wrong])]; c.rounds = (c.rounds || 0) + Number(Boolean(full));
    c.frames = (c.frames || 0) + stage.stats.frames - seen; c.shown = Math.round((c.shown || 0) + (performance.now() - t0) / 1000); this.save(p.id + t); // was the street smooth?
    if (clock.over) return;
    if (clock.left() < 5) { clock.end(); return; }
    awake(true); // the street let go of the screen
    this.#show('again', [h('div.score', {}, tick(true), h('p.big', {}, full ? 'That is the whole trip.' : 'Stopped.')), h('p.sentence.ink', {}, T.guide.sentence), h('p', {}, h('b.left', {}, clock.text()), '. Use the time.'),
      act(button(full || steps ? 'Ride it once more' : 'Start again', () => this.#heart(p, t, full || steps ? lessonSteps(T.guide).filter((s) => s.type === 'ask' || s.type === 'write') : undefined), { main: true, id: 'again' }))]);
  }
  #map(p, t) {
    const T = this.trips[t], G = T.guide, canvas = h('canvas.plain-map');
    this.#show('map', [h('p.head', {}, h('b', {}, `${T.from.name} to ${T.to.name}`), h('b.left', {}, this.clock.text())), canvas,
      h('ol.moves', {}, G.moments.map((q, k) => h('li', {}, h('b.num', {}, k + 1), h('span.what', {}, h('span.where', {}, `${q.act}${q.onto ? ` onto ${say(q.onto)}` : ''}`), h('span.do', {}, `${kms(q.at - (G.moments[k - 1]?.at || 0))} after ${k ? 'the last turn' : 'the start'}, near ${q.where}`)))))]);
    const map = this.map = new MapView(canvas, this.area);
    Object.assign(map.layers, { route: { pts: G.route.pts, ink: true }, numbers: G.moments.map((q, k) => ({ id: k, x: q.x, y: q.y, text: String(k + 1) })), names: null, words: mapWords(this.area, G) });
    map.layers.pins = [{ id: 'a', x: T.from.x, y: T.from.y, text: 'Start' }, { id: 'b', x: T.to.x, y: T.to.y, text: 'End' }];
    map.pad = { l: 0, t: 30, r: 0, b: 10 }; map.resize(); map.fit(G.route.pts);
    for (const q of map.layers.pins) { // the label hangs on the side where it hides no number
      const [x, y] = map.toScreen(q.x, q.y), hides = (a, b) => map.layers.numbers.filter((n) => { const [u, v] = map.toScreen(n.x, n.y); return Math.abs(u - x) < 40 && v > y + a - 11 && v < y + b + 11; }).length;
      q.low = hides(-43, -16) > hides(16, 43);
    }
    map.draw();
    new ResizeObserver(() => map.resize()).observe(canvas); // the phone can be turned
  }

  // --- the next day
  test(p, t, anyway = false) {
    const c = this.cell(p, t), pts = this.points(t), hours = (this.now() - c.learned) / HOUR;
    if (!p.trial && this.now() < this.#from(p, t) && !anyway) { this.#show('early', [h('h1', {}, 'Too early'), h('p', {}, `${p.id} learned this trip ${hours < 1 ? 'less than an hour' : `${Math.round(hours)} hours`} ago. Test from ${when(this.#from(p, t))}. A test on the same day says nothing about tomorrow.`), act(button('Back', () => this.home(p), { main: true, id: 'back' }), button('Test now anyway', () => this.test(p, t, true), { quiet: true, id: 'anyway' }))]); return; }
    if (c.sure === undefined) { this.#sure(p, t); return; }
    const i = pts.findIndex((q) => c.answers[q.n] === undefined);
    if (i < 0) this.#last(p, t); else this.#ask(p, t, i);
  }
  #sure(p, t) {
    const T = this.trips[t], c = this.cell(p, t);
    this.#show('sure', [h('h1', {}, `${p.id}, trip ${t}`), p.trial ? null : h('p', {}, 'Ask:'), h('p.say', {}, `${p.trial ? 'You' : 'Yesterday you'} learned the way from ${T.from.name} to ${T.to.name}. How sure are you that you could ride it now, without a map? 0 is not at all, 10 is completely.`),
      chips([...Array(11).keys()].map((v) => h('button.chip', { type: 'button', 'data-sure': v, onclick: () => { c.sure = v; this.save(p.id + t); this.test(p, t, true); } }, v)), true), act(button('Back', () => this.home(p), { quiet: true, id: 'back' }))]);
  }
  #ask(p, t, i) {
    const T = this.trips[t], c = this.cell(p, t), pts = this.points(t), q = pts[i], has = (w) => T.points.some((x) => x.answer === w);
    const words = ['left', 'straight', 'right', ...['up', 'below', 'back'].filter(has), 'does not know'], copy = copier('Copy the link', q.link, 'Press and hold the picture button to copy', { quiet: true, id: 'copy' });
    this.#show('ask', [h('h1', {}, `${p.id}, trip ${t}: ${i + 1} of ${pts.length}`), i ? null : h('p', {}, `From ${T.from.name} to ${T.to.name}. Show the pictures in this order.`),
      act(h('a.main', { href: q.link, target: '_blank', rel: 'noopener noreferrer', id: 'picture' }, 'Open the picture'), copy), p.trial ? null : h('p', {}, 'Ask:'), h('p.say', {}, 'You ride this way. What do you do here?'),
      chips(words.map((w) => h(`button.chip${c.answers[q.n] === w ? '.on' : ''}`, { type: 'button', 'data-w': w, onclick: () => { c.answers[q.n] = w; this.save(p.id + t); if (i + 1 < pts.length) this.#ask(p, t, i + 1); else this.#last(p, t); } }, w))),
      h('p.small', {}, 'If there is a small map with the picture, hide it first. Do not say if the answer is right.'), act(button(i ? 'Back to the picture before' : 'Back', () => (i ? this.#ask(p, t, i - 1) : this.home(p)), { quiet: true, id: 'back' }))]);
  }
  #last(p, t) {
    const c = this.cell(p, t), note = h('textarea', { rows: 3, id: 'note', 'aria-label': 'What the person saw' }), n = this.points(t).length; note.value = c.note || '';
    const other = p.plan.map(([q]) => q).find((q) => q !== t), both = Boolean(this.cell(p, other).tested), on = !both && Boolean(this.cell(p, other).learned);
    this.#show('last', [h('h1', {}, `${p.id}, trip ${t}: one last question`), ...(p.trial ? [h('p.say', {}, 'What was unclear, slow or wrong until here?'), note]
        : [h('p', {}, 'Ask:'), h('p.say', {}, 'What did you see in your head when you answered?'), note, h('p.small', {}, 'Also write it down if they looked at this trip on a map since yesterday.')]),
      both && !p.trial ? h('p', {}, 'Now say that this was a test of two ways to prepare, and thank them.') : null,
      act(button(on ? `Save and go on with trip ${other}` : 'Save', () => { Object.assign(c, { note: note.value.trim().slice(0, 600), tested: this.now() }); this.save(p.id + t); if (on) this.test(p, other); else if (p.trial && this.#empty(this.five[0])) this.#people(p); else this.home(p); }, { main: true, id: 'finish' }), button('Back to the picture before', () => this.#ask(p, t, n - 1), { quiet: true, id: 'back' }))]);
  }
  #people(p) { // after P0, the next step is not on this page
    this.#show('people', [h('h1', {}, 'P0 is done'), h('p', {}, 'Now find five people who do not ride every week in Basavanagudi, Richmond Town, Shivajinagar or Indiranagar. You can send them this:'), h('p.say', {}, INVITE),
      act(copier('Copy the message', INVITE, 'Press and hold the text to copy it', { main: true, id: 'copy-invite' }), button('Back to the list', () => this.home(p), { id: 'next' }))]);
  }
  see(p, t, m) {
    const c = this.cell(p, t);
    this.#show('see', [h('h1', {}, `${p.id}, trip ${t}: ${WAY[m]}`), h('ol.points', {}, this.points(t).map((q) => h(`li${c.answers[q.n] === q.answer ? '' : '.wrong'}`, {}, h('b', {}, `${q.n}. ${q.place}`), h('p', {}, `Said ${c.answers[q.n]}. Right: ${q.answer}.`)))), c.note ? h('p.say', {}, c.note) : null, act(button('Back', () => this.home(p), { main: true, id: 'back' }))]);
  }

  csv() {
    const iso = (v) => (v ? new Date(v).toISOString() : ''), head = ['person', 'trip', 'way', 'point', 'place', 'type', 'answer', 'given', 'right', 'wrong_in_lesson', 'sure', 'knew_the_way', 'rounds', 'starts', 'hours_after', 'learned_at', 'tested_at', 'fps', 'screen', 'saw'];
    const rows = PEOPLE.flatMap((p) => p.plan.flatMap(([t, m]) => {
      const c = this.cell(p, t), turns = this.trips[t].points.filter((q) => q.type === 'turn');
      return this.points(t).filter((q) => c.answers?.[q.n] !== undefined).map((q) => [p.id, t, m, q.n, q.place, q.type, q.answer, c.answers[q.n], Number(c.answers[q.n] === q.answer), m === 'heart' && q.type === 'turn' ? Number((c.missed || []).includes(turns.findIndex((x) => x.n === q.n))) : '', c.sure ?? '', KNOWS[c.knows] ?? '', m === 'heart' ? c.rounds ?? 0 : '', c.starts ?? '', c.tested ? ((c.tested - c.learned) / HOUR).toFixed(1) : '', iso(c.learned), iso(c.tested), c.shown ? Math.round(c.frames / c.shown) : '', c.screen || '', c.note || '']);
    }));
    const url = URL.createObjectURL(new Blob([toCsv([head, ...rows])], { type: 'text/csv' })), a = h('a', { href: url, download: 'by-heart-24h.csv' });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 20000);
  }
}

// Words for the plain map, so that it is as good as an ordinary one: first the
// landmarks at the turns, then the roads of the trip, then the other big roads.
// Each road gets many possible places. The map takes the ones that have room.
function mapWords(area, guide) {
  const g = area.graph, at = (d, m) => pointAt(g.line(d), m), ride = new Set(guide.route.path.map((d) => d >> 1)), mine = [], other = new Map();
  let run = 0;
  for (const d of guide.route.path) {
    const name = g.name(d), L = g.len(d);
    for (let m = 80 - (run % 80); name && m < L; m += 80) { const [x, y] = at(d, m), [p, q] = at(d, Math.min(L, m + 5)); mine.push({ x, y, text: say(name), from: 0, lean: (q - y) / ((p - x) || 0.01) }); }
    run += L;
  }
  for (let e = 0; e < g.E; e++) {
    const name = g.names[g.edgeName[e]]; if (!name || g.edgeClass[e] > 4 || ride.has(e)) continue;
    const [x, y] = at(2 * e, g.len(2 * e) / 2), key = `${name}|${Math.round(x / 250)}|${Math.round(y / 250)}`;
    if (!other.has(key)) other.set(key, { x, y, text: say(name), from: g.edgeClass[e] < 4 ? 0.08 : 0.13, w: g.edgeClass[e] });
  }
  const marks = guide.moments.flatMap((m) => m.sights.slice(0, 2).map((s) => ({ x: s.mark.x, y: s.mark.y, text: callMark(s.mark), dot: true, from: 0.07 })));
  const middle = (list) => { const n = {}; for (const w of list) (n[w.text] ||= []).push(w); return Object.values(n).flatMap((l) => l.map((w, i) => [Math.abs(i - l.length / 2), w]).sort((p, q) => p[0] - q[0]).map((q) => q[1])); };
  return [...marks, ...middle(mine), ...[...other.values()].sort((p, q) => p.w - q.w)];
}
