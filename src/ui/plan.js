// The first page: a map, and next to it what you would have to remember.

import { h, clear, icon, mins, kms, things } from './dom.js';
import { PRICES, best, pick, fresh } from '../engine/plan.js';
import { findRoute, openRoute, snapBoth } from '../engine/route.js';
import { makeGuide } from '../engine/guide.js';
import { filmSheet } from '../film.js';

export class PlanScreen {
  constructor(app) {
    this.app = app; this.root = document.getElementById('plan-page'); this.run = 0;
    app.map.on.drag = (pin, end) => { if (this.app.screen === 'plan') this.#dragged(pin, end); };
    app.map.on.number = (n) => { if (this.app.screen === 'plan') this.#hot(n.id); };
    this.#build();
  }

  #build() {
    this.fromButton = h('button.place', { type: 'button', id: 'from', onclick: () => this.#choose('from', 'Where do you start?') });
    this.toButton = h('button.place', { type: 'button', id: 'to', onclick: () => this.#choose('to', 'Where do you go?') });
    this.due = h('div.due');
    this.sentence = h('p.sentence', { 'aria-live': 'polite' });
    this.sum = h('p.sum');
    this.ruler = h('input', { type: 'range', min: 0, max: 0, step: 1, value: 0, id: 'ruler', 'aria-label': 'Fewer minutes or fewer things to remember', oninput: () => this.show(Number(this.ruler.value)) });
    this.marks = h('div.ruler-marks', { 'aria-hidden': 'true' });
    this.list = h('ol.moves');
    this.go = h('button.main.go', { type: 'button', id: 'learn', onclick: () => this.#start() });
    this.again = h('button.quiet', { type: 'button', id: 'home-way', onclick: () => this.swap() }, 'Plan the way back');
    this.film = h('button.quiet', { type: 'button', id: 'film', onclick: () => filmSheet(this.app, this.guide(this.index), (n) => { this.film.textContent = `Your ride: ${n} of ${this.guide(this.index).moments.length} clips ready`; }) }, 'Add your own ride video');
    clear(this.root).append(
      h('header.head', {}, h('h1.brand', {}, 'By Heart'), h('nav', {}, h('button.link', { type: 'button', id: 'open-city', onclick: () => this.app.go('city') }, 'My city'), h('button.link', { type: 'button', id: 'open-real', onclick: () => this.app.go('real') }, 'What is real?'))),
      this.due,
      h('div.places', {}, h('div.fromto', {}, h('label', {}, h('span', {}, 'From'), this.fromButton), h('label', {}, h('span', {}, 'To'), this.toButton)), h('button.round.swap', { type: 'button', id: 'swap', 'aria-label': 'Swap start and end', onclick: () => this.swap() }, icon('swap'))),
      this.sentence, this.sum,
      h('div.ruler', {}, h('div.ruler-ends', {}, h('span', {}, 'Fastest'), h('span', {}, 'Easiest to remember')), this.marks, this.ruler),
      this.list,
      h('div.act.stick', {}, this.go), h('div.act.links', {}, this.again, this.film),
      h('p.small', {}, 'Times use typical daytime speeds for each kind of road, not live traffic. Practise before you travel, never while you ride or drive.'),
      ...(this.app.memory.lasts ? [] : [h('p.small', { id: 'no-save' }, h('b', {}, 'This browser does not let the page save. '), 'What you learn here is gone when you close it.')]),
    );
  }

  enter() {
    this.app.map.brush = false;
    this.#dueNote();
    this.#names();
    if (!this.options) this.plan({ fit: true }); else this.show(this.index);
  }

  setTrip(from, to) { this.app.trip = { from, to }; this.#names(); this.plan({ fit: true }); }
  swap() { const { from, to } = this.app.trip; this.setTrip(to, from); this.root.scrollTo?.({ top: 0 }); }
  #names() { const { from, to } = this.app.trip; this.fromButton.textContent = from.name; this.toButton.textContent = to.name; }

  #dragged(pin, end) {
    const spot = this.app.nameSpot(pin.x, pin.y);
    this.app.trip[pin.id] = spot; this.#names();
    if (end) { this.plan({}); return; }
    // While the pin moves, redraw only the default route.
    if (!this.dragBusy) { this.dragBusy = true; requestAnimationFrame(() => { this.dragBusy = false; const r = this.#route(60); if (r) this.app.map.set('route', { pts: r.pts }); }); }
  }

  #route(price) {
    const { area, trip, memory } = this.app, a = snapBoth(area.snapper, trip.from.x, trip.from.y, 300), b = snapBoth(area.snapper, trip.to.x, trip.to.y, 300);
    return a && b ? findRoute(area.graph, a, b, { price, known: memory.knower }) : null;
  }

  // Work out the choices a few at a time, so that the page never freezes.
  async plan({ fit }) {
    const run = ++this.run, got = [], known = this.app.memory.knower;
    this.root.classList.add('busy');
    for (const price of PRICES) {
      const r = this.#route(price);
      if (r) got.push(r);
      if (price === 60 || price === PRICES.at(-1)) { // show something early, then refine
        await new Promise((f) => setTimeout(f, 0));
        if (run !== this.run) return;
      }
    }
    this.root.classList.remove('busy');
    if (!got.length || got[0].dist < 60) { this.options = null; this.sentence.textContent = 'No route found between these two places.'; this.sum.textContent = 'Move a pin to a road inside the map.'; clear(this.list); this.go.hidden = true; this.root.classList.add('none'); Object.assign(this.app.map.layers, { grey: null, numbers: [], hot: null }); this.app.map.set('route', null); return; }
    this.root.classList.remove('none');
    this.options = best(got.map((r) => Object.assign(r, { fresh: fresh(r, known) })));
    this.guides = [];
    const n = this.options.length;
    this.ruler.max = String(n - 1); this.ruler.disabled = n < 2; this.ruler.style.setProperty('--n', n - 1 || 1);
    clear(this.marks).append(...this.options.map((r, i) => h('span', { style: `left:${n > 1 ? (i / (n - 1)) * 100 : 50}%` }, h('b', {}, r.count), h('i', {}, `${(r.secs / 60).toFixed(r.secs < 6000 ? 1 : 0)} min`))));
    const i = this.options.indexOf(pick(this.options));
    this.ruler.value = String(i);
    this.show(i, { fit });
  }

  guide(i) { return this.guides[i] || (this.guides[i] = makeGuide(this.app.area, this.options[i])); }

  show(i, { fit } = {}) {
    const { map, memory, trip } = this.app, r = this.options[i], fast = this.options[0], g = this.guide(i), known = memory.knower;
    this.index = i;
    if (this.app.film && this.filmFor !== r) { this.app.film.close(); this.app.film = null; this.film.textContent = 'Add your own ride video'; }
    this.filmFor = r;
    const isInk = (m) => m.steps.every((s) => Number(known(s.J.cluster, s.exit.d, s.d)) >= 1), allInk = g.moments.length > 0 && g.moments.every(isInk);
    this.sentence.textContent = g.moments.length ? g.sentence : 'Just carry on.';
    this.sentence.classList.toggle('ink', allInk); this.sentence.classList.toggle('long', g.sentence.length > 74);
    const slower = (r.secs - fast.secs) / 60, less = fast.count - r.count;
    const gap = slower < 0.75 ? `${Math.max(5, Math.round((slower * 60) / 5) * 5)} seconds` : slower < 1.5 ? 'a minute' : `${Math.round(slower)} minutes`;
    this.sum.replaceChildren(h('b', {}, `${things(r.count)} to remember`), `, ${kms(r.dist)}, about ${mins(r.secs)} minutes. `,
      less > 0 ? `The fastest way has ${fast.count} and saves about ${gap}.` : this.options.length > 1 ? 'The fastest way on this map.' : 'It is also the fastest way.');
    this.ruler.setAttribute('aria-valuetext', `${things(r.count)}, ${mins(r.secs)} minutes`);
    this.marks.childNodes.forEach((m, k) => m.classList.toggle('on', k === i));
    // The list: one ruled line for each thing to remember.
    clear(this.list).append(...g.moments.map((m, k) => {
      const cost = m.miss?.minutes ?? 0;
      return h(`li${isInk(m) ? '.ink' : ''}`, { 'data-k': k, onmouseenter: () => map.set('hot', k), onmouseleave: () => map.set('hot', null), onclick: () => map.fit([[m.x - 260, m.y - 260], [m.x + 260, m.y + 260]], { ms: 700, max: 1.2 }) },
        h('b.num', {}, k + 1), h('span.what', {}, h('span.where', {}, m.where), h('span.do', {}, m.act)), cost >= 1 ? h('span.cost', { title: 'Time lost if you miss it' }, `miss: ${Math.round(cost)} min`) : null);
    }));
    const saved = memory.trip(this.tripId()), n = g.moments.length;
    this.go.hidden = n === 0;
    this.go.textContent = allInk ? 'Check that you still know it' : n > 12 ? `Learn these ${n}` : n === 1 ? 'Learn it' : `Learn these ${n} in ${Math.max(30, Math.round((n * 21 + 8) / 10) * 10)} seconds`;
    this.go.dataset.mode = allInk ? 'check' : 'learn';
    if (saved && !allInk) this.go.textContent = 'Practise it again';
    map.layers.grey = i > 0 ? fast.pts : null;
    map.layers.numbers = g.moments.map((m, k) => ({ id: k, x: m.x, y: m.y, text: String(k + 1), ink: isInk(m) }));
    map.layers.pins = [{ id: 'from', x: trip.from.x, y: trip.from.y, text: 'Start' }, { id: 'to', x: trip.to.x, y: trip.to.y, text: 'End' }];
    map.layers.patches = memory.patches; map.layers.names = null; map.layers.inked = null; map.layers.red = null;
    map.set('route', { pts: r.pts, ink: allInk });
    if (fit) map.fit(this.options.flatMap((q) => q.pts.filter((_, k) => k % 8 === 0)));
  }

  tripId() { const { from, to } = this.app.trip, r = (v) => Math.round(v / 50); return `${r(from.x)},${r(from.y)}>${r(to.x)},${r(to.y)}`; }

  #hot(k) { this.app.map.set('hot', k); this.list.querySelectorAll('li').forEach((li, i) => li.classList.toggle('hot', i === k)); this.list.children[k]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  #start() { this.app.learn(this.guide(this.index), { id: this.tripId(), mode: this.go.dataset.mode }); }

  // The next step for a learned trip: the cold check, then the real ride.
  #dueNote() {
    const { memory } = this.app, now = memory.now(), way = (t) => `${t.from.name} to ${t.to.name}. `;
    clear(this.due);
    const t = memory.data.trips.find((q) => q.sentence && !(q.check?.cold && q.rode) && !(q.check?.cold && q.id === this.skip));
    if (!t) return;
    if (t.check?.cold) { this.#askRide(t, way(t)); return; }
    const cold = memory.isCold(t), ready = new Date(t.learnedAt + 8 * 3600e3);
    this.due.append(h('p', {}, h('b', {}, cold ? 'Cold check ready. ' : 'Learned. '), way(t), cold ? 'Do it before you leave.' : `The check counts from ${ready.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${ready.getDate() !== new Date(now).getDate() ? ' tomorrow' : ''}.`),
      h('button.main', { type: 'button', id: 'cold', onclick: () => this.app.coldCheck(t) }, cold ? 'Start the check' : 'Try it now'));
  }

  // The real road is the real test.
  #askRide(t, way) {
    const { memory, area } = this.app, r = openRoute(area.graph, t.route), g = r && makeGuide(area, r);
    if (!g) return;
    const save = (missed) => { memory.rode(t.id, g.moments, missed); this.options = null; this.enter(); };
    const list = h('div.chips', { hidden: true }, g.moments.map((m, k) => h('button.chip', { type: 'button', 'aria-pressed': 'false', 'data-k': k, onclick: (e) => { const b = e.currentTarget, on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(on)); b.classList.toggle('no', on); done.disabled = !list.querySelector('.no'); } }, `${m.where}: ${m.brief}`)));
    const done = h('button.main', { type: 'button', id: 'rode-save', hidden: true, disabled: true, onclick: () => save([...list.querySelectorAll('.no')].map((b) => Number(b.dataset.k))) }, 'Save');
    const first = h('div.row', {}, h('button.main', { type: 'button', id: 'rode-well', onclick: () => save([]) }, 'Every turn right'), h('button', { type: 'button', id: 'rode-missed', onclick: () => { first.hidden = true; list.hidden = done.hidden = false; } }, 'I missed a turn'), h('button.quiet', { type: 'button', id: 'rode-later', onclick: () => { this.skip = t.id; this.#dueNote(); } }, 'Not yet'));
    this.due.append(h('p', {}, h('b', {}, 'Did you ride it? '), way, 'The road is the real test.'), first, list, done);
  }

  #choose(which, title) {
    this.app.choosePlace(title, (p) => { this.app.trip = { ...this.app.trip, [which]: p }; this.#names(); this.plan({ fit: true }); }, 'You can also drag the Start and End pins on the map.');
  }
}
