import '@fontsource/kalam/latin-400.css';
import '@fontsource/kalam/latin-700.css';
import '@fontsource-variable/hanken-grotesk/wght.css';
import './ui/style.css';
import { inflate } from './engine/pack.js';
import { placeNamed, readArea } from './engine/area.js';
import { Memory } from './engine/memory.js';
import { callMark, makeGuide, say } from './engine/guide.js';
import { openRoute, saveRoute } from './engine/route.js';
import { MapView } from './ui/map.js';
import { PlanScreen } from './ui/plan.js';
import { CityScreen, DropTest } from './ui/city.js';
import { Lesson } from './ui/lesson.js';
import { Voice } from './ui/voice.js';
import { Stage } from './world/stage.js';
import { h, clear, icon, mins } from './ui/dom.js';
import { realPage, resultPage, verdictPage, page } from './ui/pages.js';
import { Kit } from './ui/kit.js';

const $ = (id) => document.getElementById(id);

class App {
  constructor(area) {
    this.area = area; this.memory = new Memory(area); this.voice = new Voice(this.memory);
    this.trip = this.#linked() || { from: this.#start('Sony Centre Signal'), to: this.#start('National College metro') };
    this.map = new MapView($('map'), area);
    this.plan = new PlanScreen(this); this.city = new CityScreen(this);
    $('map-tools').append(h('button.round', { type: 'button', 'aria-label': 'Zoom in', onclick: () => this.map.zoomBy(1.6) }, '+'), h('button.round', { type: 'button', 'aria-label': 'Zoom out', onclick: () => this.map.zoomBy(1 / 1.6) }, '−'));
    window.addEventListener('resize', () => this.#size());
  }

  #size() { this.map.resize(); if (this.stage && ['ride'].includes(document.body.dataset.screen)) this.stage.resize(); }

  // --- places
  get places() {
    const v = Object.keys(this.memory.data.names).join() + Object.values(this.memory.data.names).join() + Object.keys(this.memory.data.gone).join(); // names can change
    return this.placeList?.v === v ? this.placeList : (this.placeList = Object.assign(this.#places(), { v }));
  }
  #places() {
    const out = [], seen = new Set(), add = (x, y, name, about, w) => { const k = `${name.toLowerCase()}|${Math.round(x / 150)}|${Math.round(y / 150)}`; if (!name || seen.has(k)) return; seen.add(k); out.push({ x, y, name, about, w, key: name.toLowerCase() }); };
    for (const [x, y, name, level] of this.area.hoods) add(x, y, name, 'Neighbourhood', 3 - level * 0.3);
    for (const [x, y, name] of this.area.meta.signalNames) add(x, y, name, 'Junction', 2.6);
    for (const m of this.area.marks.all) if (!m.gone) add(m.x, m.y, m.name, m.kind.replace(/_/g, ' '), m.weight + 1);
    return out;
  }
  #start(name) { return placeNamed(this.area, name) || this.places[0]; }
  // A trip can come in the address: #trip=lat,lon,name;lat,lon,name
  #linked() {
    const m = /[#&]trip=([^&]+)/.exec(location.hash);
    if (!m) return null;
    const ends = m[1].split(';').map((t) => { const [lat, lon, name] = t.split(','), [x, y] = this.area.toXY(Number(lat), Number(lon)); return { x, y, name: decodeURIComponent(name || 'Pin on the map').slice(0, 60) }; });
    return ends.length === 2 && ends.every((p) => Number.isFinite(p.x) && this.area.snapper.snap(p.x, p.y, 300)) ? { from: ends[0], to: ends[1] } : null;
  }
  find(text) {
    const q = text.trim().toLowerCase();
    if (!q) return ['Sony Centre Signal', 'National College metro', 'Cubbon Park', 'Koramangala', 'Basavanagudi', 'Shivajinagar'].map((n) => { const s = placeNamed(this.area, n); return s && (this.places.find((p) => p.name === s.name) || { ...s, about: '' }); }).filter(Boolean);
    const words = q.split(/\s+/);
    return this.places.map((p) => { const i = p.key.indexOf(q), all = words.every((w) => p.key.includes(w)); return { p, s: (i === 0 ? 6 : i > 0 && /\W/.test(p.key[i - 1]) ? 4 : i > 0 ? 2 : all ? 1.5 : 0) + (i >= 0 || all ? p.w - p.key.length / 80 : 0) }; })
      .filter((r) => r.s >= 1.5).sort((a, b) => b.s - a.s).slice(0, 8).map((r) => r.p);
  }
  nameSpot(x, y) {
    const near = this.area.marks.near(x, y, 130).filter((q) => q.mark.r <= 90 && q.mark.weight > 0.5)[0], road = this.area.snapper.snap(x, y, 200, (e) => this.area.graph.edgeName[e]);
    return { x, y, name: near ? callMark(near.mark) : road ? say(this.area.graph.names[this.area.graph.edgeName[road.edge]]) : 'Pin on the map' };
  }
  choosePlace(title, then, hint = '') {
    const input = h('input', { type: 'search', placeholder: 'A landmark, junction or neighbourhood', 'aria-label': 'Search', autocomplete: 'off' }), out = h('ul.found'), box = h('div.sheet.search', { role: 'dialog', 'aria-label': title });
    const show = () => clear(out).append(...this.find(input.value).map((p) => h('li', {}, h('button', { type: 'button', onclick: () => { box.remove(); then({ x: p.x, y: p.y, name: p.name }); } }, h('b', {}, p.name), h('span', {}, p.about)))));
    input.addEventListener('input', show);
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') box.remove(); if (e.key === 'Enter') out.querySelector('button')?.click(); });
    box.append(h('div.sheet-head', {}, h('h2', {}, title), h('button.round', { type: 'button', 'aria-label': 'Close', onclick: () => box.remove() }, icon('close'))), input, out, hint ? h('p.small', {}, hint) : '');
    document.body.append(box); show(); input.focus();
  }

  // --- screens
  go(name) {
    this.screen = name; document.body.dataset.screen = name; document.body.dataset.brush = '';
    clear($('page'));
    if (name === 'plan') { this.map.resize(); this.plan.enter(); $('plan-page').scrollTop = 0; }
    if (name === 'city') { this.map.resize(); this.city.enter(); $('city-page').scrollTop = 0; }
    if (name === 'real') this.show(realPage(this));
  }
  show(el) { document.body.dataset.screen = 'page'; clear($('page')).append(el); $('page').scrollTop = 0; if (navigator.userActivation?.hasBeenActive !== false) el.focus({ preventScroll: true }); }

  test() { this.kit ||= new Kit(this); return this.kit.open(); } // the five-person test, also at #test

  // The 3D street, or null if this browser cannot draw it. A phone can take the
  // 3D memory of a page away while it is locked. Mostly it comes back by itself.
  // If not, a new canvas gets new memory.
  street() {
    if (this.stage?.world.renderer.getContext().isContextLost()) { this.stage.world.renderer.dispose(); const old = $('street'); old.replaceWith(old.cloneNode()); this.stage = null; }
    try { this.stage ||= new Stage($('street'), this.area); } catch (e) { console.warn('no 3D street', e); return null; }
    this.screen = 'ride'; document.body.dataset.screen = 'ride'; this.stage.speed = this.speed || 1; this.stage.resize(); this.stage.start();
    return this.stage;
  }

  async learn(guide, { id, mode = 'learn', single = false }) {
    const trip = { id, from: this.trip.from, to: this.trip.to }, stage = this.street(); if (!stage) return this.#flat();
    const lesson = this.lesson = new Lesson({ area: this.area, stage, root: $('ride-ui'), guide, memory: this.memory, mode, voice: this.voice, film: this.film });
    let result;
    try { result = await lesson.run(); } catch (e) { if (e.name !== 'Cancelled') console.error(e); } finally { stage.stop(); this.lesson = null; }
    if (!result) { this.go(single ? 'city' : 'plan'); return null; }
    const saved = this.memory.trip(id), cold = mode === 'check' && (this.memory.isCold(saved) || guide.moments.every((m) => this.#old(m)));
    guide.moments.forEach((m, k) => this.memory.answer(m, !result.wrong.includes(k), { cold }));
    this.plan.options = null; // what you know has changed
    if (mode === 'check') { if (id) this.memory.checked(id, result.wrong.length, cold); this.show(verdictPage(this, { guide, trip, result, cold })); }
    else { if (id) this.memory.learned({ ...trip, sentence: guide.sentence, route: saveRoute(this.area.graph, guide.route) }, result.wrong.length); this.show(resultPage(this, { guide, trip, result })); }
    this.last = { guide, trip, result, cold };
    return result;
  }
  #flat() { this.show(page('flat', [h('h1', {}, 'The street does not open'), h('p', {}, 'This browser cannot draw the 3D street just now. Close other tabs, then close this page and open it again. If that does not help, use another browser.'), h('div.act', {}, h('button.main', { type: 'button', id: 'done', onclick: () => this.go('plan') }, 'Back to the plan'))])); return null; }
  #old(m) { return m.steps.every((s) => { const q = this.memory.data.moves[this.memory.id(s.d, s.exit.d).key]; return q && this.memory.now() - q.last >= 8 * 3600e3; }); }

  // The check uses the route that was learned, not a newer or better one.
  async coldCheck(t) {
    this.trip = { from: t.from, to: t.to };
    const r = openRoute(this.area.graph, t.route);
    if (!r) { await this.plan.plan({ fit: true }); return this.learn(this.plan.guide(this.plan.index), { id: t.id, mode: 'learn' }); } // a new map: learn it again
    return this.learn(makeGuide(this.area, r), { id: t.id, mode: 'check' });
  }

  async drop() {
    const stage = this.street(); if (!stage) return this.#flat();
    const test = this.dropTest = new DropTest({ area: this.area, stage, root: $('ride-ui'), target: this.trip.to });
    let r = null;
    try { r = await test.run(); } catch (e) { if (!/cancelled/.test(e.message)) console.error(e); } finally { stage.stop(); this.dropTest = null; }
    if (!r) return this.go('city');
    const best = Math.min(r.lost, this.memory.data.settings.dropBest ?? Infinity); this.memory.data.settings.dropBest = best; this.memory.save();
    return this.show(page('drop', [h('h1', {}, `${mins(r.lost)} minutes lost in ${r.log.length} drops`), h('p', {}, `Your best is ${mins(best)}. Lost time is the extra travel to ${this.trip.to.name} after the way you chose.`),
      h('ol.moves', {}, r.log.map((q, i) => h(`li${q.lost < 15 ? '.ink' : ''}`, {}, h('b.num', {}, i + 1), h('span.what', {}, h('span.where', {}, `Near ${q.near}`)), h('span.cost', {}, q.lost < 15 ? 'good way' : `${q.lost} s lost`)))),
      h('div.act', {}, h('button.main', { type: 'button', id: 'drop-again', onclick: () => this.drop() }, 'Drop me again'), h('button', { type: 'button', id: 'done', onclick: () => this.go('city') }, 'Back to my city'))]));
  }
}

async function boot() {
  try {
    const inline = document.getElementById('area-data'); // present in the single-file build
    const bytes = inline ? Uint8Array.from(atob(inline.textContent), (c) => c.charCodeAt(0)) : new Uint8Array(await (await fetch('./area.bin.gz')).arrayBuffer());
    inline?.remove();
    const area = readArea(await inflate(bytes));
    await Promise.all([400, 700].map((w) => document.fonts.load(`${w} 14px Kalam`))); // the canvas map needs them
    const app = window.app = new App(area);
    app.speed = Number(new URLSearchParams(location.search).get('speed')) || 1; // for tests
    if (location.hash === '#test') app.test(); else app.go('plan');
    window.addEventListener('hashchange', () => { if (location.hash === '#test' && !app.kit?.view) app.test(); });
    $('boot').remove();
  } catch (e) {
    console.error(e);
    $('boot').replaceChildren(h('p', {}, 'The map could not be opened. ', h('br'), String(e.message || e)));
  }
}
boot();
