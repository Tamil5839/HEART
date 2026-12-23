// "My city": what you know is in ink. Shows what each new turn would open.

import { h, clear, icon, mins, kms } from './dom.js';
import { ExitChoice } from './exits.js';
import { hoodGoals, singleMove, territory } from '../engine/city.js';
import { findRoute, snapBoth } from '../engine/route.js';
import { describeMoment, exitsOf, makeGuide, say } from '../engine/guide.js';
import { Track, routePoints } from '../world/path.js';
import { INK } from '../world/materials.js';

export class CityScreen {
  constructor(app) {
    this.app = app; this.root = document.getElementById('city-page'); this.allow = 1; this.tool = null;
    app.map.on.brush = (x, y, phase) => this.#brush(x, y, phase);
  }

  get home() { return this.app.memory.data.settings.home || this.app.trip.from; }

  enter() { this.tool = null; this.app.map.brush = false; this.#work(); }

  #work() {
    const { area, memory } = this.app, a = snapBoth(area.snapper, this.home.x, this.home.y, 400);
    this.t = a ? territory(area, a, memory.knower) : null;
    this.#draw();
  }

  #draw() {
    const { t, app } = this, { memory, map, area } = app;
    if (!t) { clear(this.root).append(h('p', {}, 'Home is outside the map.')); return; }
    const n = t.within(this.allow), key = t.keys[0], inked = memory.inked, learned = memory.moves.filter((m) => m.level < 1);
    const move = key ? describeMoment(area, singleMove(area.graph, key.from, key.exit), oneMoment(area.graph, key)) : null;
    clear(this.root).append(
      h('header.head', {}, h('button.round', { type: 'button', 'aria-label': 'Back', id: 'back', onclick: () => app.go('plan') }, icon('back')), h('h1.brand', {}, 'My city')),
      h('p.big', {}, h('b.huge', {}, n), ` of ${t.total} neighbourhoods are ${this.allow === 0 ? 'open to you with nothing new to learn' : `at most ${this.allow} new ${this.allow === 1 ? 'turn' : 'turns'} away`}.`),
      h('div.seg', { role: 'group', 'aria-label': 'New turns allowed' }, [0, 1, 2, 3].map((k) => h('button', { type: 'button', 'aria-pressed': String(k === this.allow), onclick: () => { this.allow = k; this.#draw(); } }, k === 0 ? 'Nothing new' : `${k} new`))),
      h('p', {}, 'Counted from ', h('button.place.inline', { type: 'button', id: 'home', onclick: () => app.plan.constructor && this.#pickHome() }, this.home.name), '.'),
      h('h2', {}, 'Ink what you know already'),
      h('p', {}, 'Paint the parts of the city that you can ride without help. Routes will then prefer them, because they cost you nothing to remember.'),
      h('div.tools', {}, h('button', { type: 'button', id: 'pen', 'aria-pressed': String(this.tool === 'pen'), onclick: () => this.#tool('pen') }, icon('pen'), 'Pen'), h('button', { type: 'button', id: 'rubber', 'aria-pressed': String(this.tool === 'rubber'), onclick: () => this.#tool('rubber') }, icon('rubber'), 'Rubber')),
      move ? h('div.key', {}, h('h2', {}, 'The best turn to learn next'), h('p.sentence', {}, `${move.where}: ${move.brief}`),
        h('p', {}, `It is on the way to ${key.hoods.length} of the ${t.total} neighbourhoods, more than any other turn that you do not know yet. For example ${key.hoods.slice(0, 3).join(', ')}.`),
        h('div.act', {}, h('button.main', { type: 'button', id: 'learn-key', onclick: () => this.#learnKey(key) }, 'Learn this one turn'))) : null,
      h('h2', {}, 'Get lost on purpose'),
      h('p', {}, `We drop you at a random junction. You say which way ${this.app.trip.to.name} is. The score is the time you would lose.`),
      h('div.act', {}, h('button', { type: 'button', id: 'drop', onclick: () => app.drop() }, 'Drop me somewhere')),
      h('h2', {}, `Turns you know (${inked.length})`),
      inked.length ? h('ol.moves', {}, inked.map((m) => h('li.ink', {}, h('b.num', {}, '✓'), h('span.what', {}, h('span.where', {}, m.where), h('span.do', {}, m.short)), h('span.cost.calm', {}, dueText(m.due, memory.now()))))) : h('p', {}, learned.length ? `${learned.length} learned, not proven yet. A turn goes into ink after a cold check.` : 'None yet. A turn goes into ink after a cold check, a day after you learn it.'),
      h('p.small', {}, 'A neighbourhood counts by the route that is best for memory, to its centre on the map. This is a model of the streets, not a promise.'),
    );
    const names = new Set(t.rows.filter((r) => r.moves && r.fresh <= this.allow).map((r) => r.goal.name));
    Object.assign(map.layers, { grey: null, red: null, route: null, patches: memory.patches, names, inked: null, pins: [{ id: 'home', x: this.home.x, y: this.home.y, text: 'Home' }],
      numbers: [...inked.map((m, i) => ({ id: `k${i}`, x: m.x, y: m.y, text: '✓', ink: true })), ...(move ? [{ id: 'key', x: move.x, y: move.y, text: '?' }] : [])], hot: 'key' });
    map.draw();
  }

  #tool(name) { this.tool = this.tool === name ? null : name; this.app.map.brush = Boolean(this.tool); document.body.dataset.brush = this.tool || ''; this.#draw(); }
  #brush(x, y, phase) {
    const { memory, map } = this.app;
    if (phase !== 'end') { if (memory.paint(x, y, Math.max(140, Math.min(900, 34 / map.view.k)), this.tool === 'pen')) map.set('patches', memory.patches); return; }
    memory.savePaint(); this.app.plan.options = null; this.#work();
  }

  #pickHome() {
    const { app } = this;
    app.choosePlace('Where is home?', (p) => { app.memory.data.settings.home = { x: p.x, y: p.y, name: p.name }; app.memory.save(); this.#work(); });
  }

  // A short practice trip through just one junction, with a run-up.
  #learnKey(key) {
    const { area } = this.app, g = area.graph, from = this.t.rows.find((r) => r.moves?.some((m) => m.from === key.from && m.exit === key.exit));
    const a = snapBoth(area.snapper, this.home.x, this.home.y, 400), whole = findRoute(g, a, from.goal.at, { price: 60, known: this.app.memory.knower });
    const guide = makeGuide(area, whole), k = guide.moments.findIndex((m) => m.steps.some((s) => s.d === key.from && s.exit.d === key.exit));
    if (k < 0) return this.app.learn(guide, { id: null, mode: 'learn', title: from.goal.name });
    guide.moments = [Object.assign(guide.moments[k], { index: 0 })]; guide.sentence = `${guide.moments[0].short}.`;
    return this.app.learn(guide, { id: null, mode: 'learn', single: true });
  }
}

const oneMoment = (g, key) => { const r = singleMove(g, key.from, key.exit); return r.moments[0] || { at: r.steps[0].at, end: r.steps[0].at, steps: [r.steps[0]] }; };
const dueText = (due, now) => { const d = Math.round((due - now) / 864e5); return d <= 0 ? 'check it today' : `check in ${d} ${d === 1 ? 'day' : 'days'}`; };

// Dropped at a random junction: which way to the place you know?
export class DropTest {
  constructor({ area, stage, root, target, rounds = 4, random = Math.random }) { Object.assign(this, { area, stage, root, target, rounds, random }); this.lost = 0; this.log = []; }

  // Pick a junction on a real way to the target, with a real choice in it.
  scene() {
    const { area, target } = this, g = area.graph, goals = hoodGoals(area), b = snapBoth(area.snapper, target.x, target.y, 300);
    for (let n = 0; n < 60; n++) {
      const h0 = goals[Math.floor(this.random() * goals.length)], far = Math.hypot(h0.x - target.x, h0.y - target.y);
      if (far < 900 || far > 4500) continue;
      const route = findRoute(g, h0.at, b, { price: 0 });
      const list = route?.steps.filter((s) => s.at > 90 && route.dist - s.at > 500 && g.cls(s.d) <= 5 && s.J.exits.filter((x) => !x.uturn && x.rank < 6).length >= 2 && !(this.used ||= new Set()).has(s.J.cluster));
      if (!list?.length) continue;
      const step = list[Math.floor(this.random() * list.length)], exits = this.#cost(step, b);
      if (exits.length < 2 || Math.max(...exits.map((e) => e.lost)) < 20) continue;
      this.used.add(step.J.cluster);
      return { route, step, exits, near: h0.name };
    }
    return null;
  }

  // Seconds lost by each way out, compared with the best one.
  #cost(step, b) {
    const { area } = this, g = area.graph, list = exitsOf(area, step).map((e) => {
      const d = e.exit.d, r = findRoute(g, { edge: d >> 1, at: d & 1 ? g.len(d) : 0 }, b, { startDirected: d });
      return { ...e, secs: r ? r.secs + e.exit.secs : Infinity };
    }).filter((e) => e.secs < Infinity);
    const best = Math.min(...list.map((e) => e.secs));
    return list.map((e) => ({ ...e, lost: e.secs - best, right: e.secs - best < 15 }));
  }

  async run() {
    const { stage, root, area, target } = this, line = h('div.caption-line', { 'aria-live': 'polite' }), sub = h('div.caption-sub'), score = h('span.clock', {}, '0 min lost');
    clear(root).append(h('div.top', {}, h('button.round', { type: 'button', 'aria-label': 'Close', onclick: () => this.quit() }, icon('close')), h('div.progress', {}, h('span.phase', {}, 'Lost on purpose'), score), h('span')), h('div.strip', {}, line, sub));
    root.dataset.tone = ''; root.dataset.step = 'drop';
    const say2 = (a, b = '', tone = '') => { line.textContent = a; sub.textContent = b; root.dataset.tone = tone; };
    try {
      for (let i = 0; i < this.rounds; i++) {
        const S = this.scene();
        if (!S) break;
        const g = area.graph, track = new Track(routePoints(g, S.route)), end = g.end(S.step.d), s = track.locate(end[0], end[1], S.step.at, 200), stop = Math.max(0, s - (stage.tall ? 48 : 38));
        const p = track.at(stop); stage.keepNear([p], 600); stage.prepare(p[0], p[1], 330);
        stage.jump(stage.at(track, Math.max(0, stop - 60), { h: 2.6 }), p[2]);
        say2(`You are somewhere near ${S.near}.`, `Round ${i + 1} of ${this.rounds}`);
        await stage.ride(track, Math.max(0, stop - 60), stop, 1300, { h: 2.6, look: 30, pitch: 0 }, { h: stage.tall ? 8.2 : 6.4, look: 44, pitch: stage.tall ? 6.5 : 4.4 }, 'soft');
        say2(`Which way to ${target.name}?`, `Round ${i + 1} of ${this.rounds}. Drag to look around.`);
        stage.canLook = true;
        this.choice = new ExitChoice({ stage, area, root, exits: S.exits }); this.reject = this.choice.reject;
        const got = await this.choice.answer; stage.canLook = false;
        this.lost += got.lost; this.log.push({ near: S.near, lost: Math.round(got.lost) });
        score.textContent = `${mins(this.lost)} min lost`;
        const dist = Math.hypot(target.x - p[0], target.y - p[1]);
        say2(got.right ? 'Good way.' : `That way loses ${got.lost < 90 ? `${Math.round(got.lost)} seconds` : `${mins(got.lost)} minutes`}.`, `${target.name} is ${kms(dist)} ${compass(target.x - p[0], target.y - p[1])} of here.`, got.right ? 'ink' : 'red');
        await stage.wait(1100); this.choice.clear();
        // Rise until both you and the target are in view: a place on the map, not only a turn.
        const ink = stage.world.setPen(track.pts, 'ink', INK.ink, 0.38); ink.uFrom.value = stop;
        const pin = h('div.pin.hood.goal', {}, h('span', {}, target.name)); root.append(pin); stage.pin(pin, target.x, target.y, 0, { clamp: 60, bottom: 160 });
        const ux = (target.x - p[0]) / dist, uy = (target.y - p[1]) / dist, up = Math.min(1500, 130 + dist * 0.42);
        await stage.glide([p[0] - ux * up * 0.75, p[1] - uy * up * 0.75, up, p[0] + ux * dist * 0.55, p[1] + uy * dist * 0.55, 0], 1500, 'soft');
        await stage.wait(1600);
        stage.unpin(pin); stage.world.setPen(null, 'ink');
      }
      return { lost: this.lost, log: this.log };
    } finally { this.choice?.clear(); stage.canLook = false; stage.clearPins(); stage.world.setPen(null, 'ink'); }
  }
  quit() { this.stage.cancel(); this.reject?.(new Error('cancelled')); }
}

const compass = (dx, dy) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round((((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360) / 45) % 8];
export { say };
