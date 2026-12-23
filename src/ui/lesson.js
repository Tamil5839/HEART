// The lesson. Watch the few decisions, rehearse the costliest miss, decide for
// yourself, then write the route from memory. The same class runs the cold
// check on the next day, without any help.

import { h, clear, icon, mins, kms, cap } from './dom.js';
import { ExitChoice } from './exits.js';
import { Track, routePoints } from '../world/path.js';
import { INK } from '../world/materials.js';
import { Cancelled } from '../world/stage.js';
import { callMark, exitsOf, makeGuide } from '../engine/guide.js';
import { lesson as lessonSteps, decoys, costliest } from '../engine/plan.js';

const TITLE = { watch: 'Watch', miss: 'Miss it', ask: 'Your turn', write: 'Write it' };

export class Lesson {
  // steps: another order of steps. left: text of a clock that runs down. locked: landmarks cannot be changed.
  constructor({ area, stage, root, guide, memory, mode = 'learn', voice, film, steps, left, locked = false }) {
    Object.assign(this, { area, stage, root, guide, memory, mode, voice, film, steps, left, locked });
    this.g = area.graph;
    this.track = new Track(routePoints(this.g, guide.route));
    this.wrong = new Set(); this.log = []; this.elapsed = 0;
    this.spots = this.#spots();
    this.#build();
  }

  // Where to stop, how high to look from, and where each turn is finished.
  #spots() {
    const { track, guide } = this, tall = this.stage.tall;
    let last = 0;
    return guide.moments.map((m) => {
      const s = track.locate(m.x, m.y, m.at, 260);
      const end = m.steps.at(-1), p = this.g.line(end.exit.d)[0], done = track.locate(p[0], p[1], s + (end.at - m.at) + end.exit.len, 90);
      const gap = m.ring ? (tall ? 46 : 36) : tall ? 50 : 38;
      const stop = Math.max(Math.min(last + 12, s - 14), s - gap, 0);
      const out = Math.min(track.total, Math.max(done, s) + 42);
      last = out;
      const trap = m.traps.at(-1), ts = trap && track.locate(...this.g.end(trap.step.d), s - trap.gap, 60), halt = trap && Math.max(0, ts - Math.min(gap, 34));
      return { trap: trap && { ...trap, stop: halt }, s, stop, from: Math.max(0, stop - 75), out, view: { h: m.kind === 'below' || m.kind === 'underpass' ? 2.6 : tall ? 8.2 : 6.4, look: tall ? 48 : 44, pitch: tall ? 6.5 : 4.4 }, marks: this.#marksFor(m) };
    });
  }

  // The things to look for, and how to draw them.
  #marksFor(m) {
    const { area, stage } = this, out = [];
    for (const s of m.sights) {
      if (out.length >= (stage.tall ? 1 : 2) || s.score < (out.length ? 0.4 : 0.14) ) continue;
      const k = s.mark, name = callMark(k), b = stage.world.buildingAt(k.x, k.y, 9);
      if (out.some((q) => q.b === b && b >= 0)) continue;
      const code = b >= 0 ? area.buildings.code[b] : 0, top = code >= 128 ? code - 128 : code ? code * 3.2 : 8;
      let x = k.x, y = k.y;
      const far = Math.hypot(x - m.x, y - m.y), near = 55;
      if (k.r > 90 && far > near) { x = m.x + ((x - m.x) / far) * near; y = m.y + ((y - m.y) / far) * near; }
      const big = b >= 0 && k.r <= 90;
      out.push({ mark: k, name, b: big ? b : -1, x, y, z: big ? top + 1.5 : 8 });
    }
    return out;
  }

  #build() {
    clear(this.root);
    const n = this.guide.moments.length;
    this.dots = this.guide.moments.map((m, i) => h('span.dot', {}, i + 1));
    this.title = h('span.phase', {}, '');
    this.clock = h('span.clock', { title: this.left ? 'Time left' : 'Time spent' }, this.left?.() ?? '0 s');
    this.line = h('div.caption-line', { 'aria-live': 'polite' });
    this.sub = h('div.caption-sub');
    this.extra = h('div.extra');
    this.voiceButton = h('button.round', { type: 'button', 'aria-label': 'Voice', onclick: () => { this.voice.on = !this.voice.on; this.#voiceIcon(); if (this.voice.on) this.voice.say(this.line.textContent); } });
    this.#voiceIcon();
    this.root.append(
      h('div.top', {}, h('button.round', { type: 'button', 'aria-label': 'Close', onclick: () => this.quit() }, icon('close')), h('div.progress', {}, this.title, h(`div.dots${n > 6 ? '.many' : ''}`, {}, this.dots), this.clock), this.voiceButton),
      h('div.strip', {}, this.line, this.sub, this.extra),
    );
    if (!n) return;
    this.keys = (e) => this.#key(e);
    window.addEventListener('keydown', this.keys);
    this.tap = () => { if (this.canHurry) this.stage.hurry(); };
    this.stage.canvas.addEventListener('click', this.tap);
  }
  #voiceIcon() { clear(this.voiceButton).append(icon(this.voice.on ? 'sound' : 'mute')); this.voiceButton.setAttribute('aria-pressed', String(this.voice.on)); }

  caption(line, sub = '', tone = '') {
    this.root.dataset.tone = tone;
    this.line.textContent = line; this.sub.textContent = sub; clear(this.extra);
  }

  quit() { this.over = true; this.stage.cancel(); this.reject?.(new Cancelled()); }

  async run() {
    const { stage, mode } = this, steps = this.steps || (mode === 'check' ? this.guide.moments.map((m, k) => ({ type: 'ask', k })) : lessonSteps(this.guide));
    this.queue = [...steps]; this.worst = costliest(this.guide);
    this.yellow = stage.world.setPen(this.track.pts, 'route', INK.mark, 1.15, 1);
    this.ink = stage.world.setPen(this.track.pts, 'ink', INK.ink, 0.38);
    this.ink.uTo.value = 0;
    if (mode === 'check') this.yellow.uAlpha.value = 0;
    let t0 = performance.now();
    this.timer = setInterval(() => { const t = performance.now(); this.elapsed += ((t - t0) / 1000) * (stage.speed || 1); t0 = t; this.clock.textContent = this.left?.() ?? `${Math.round(this.elapsed)} s`; }, 250);
    const s0 = this.spots[0]; // everything needed for the first picture
    const p = this.track.at(s0.from); stage.prepare(p[0], p[1], 330);
    stage.jump(stage.at(this.track, s0.from, { h: 3 }), p[2]);
    try {
      for (this.i = 0; this.i < this.queue.length; this.i++) {
        const step = this.queue[this.i];
        this.#ahead();
        this.title.textContent = mode === 'check' ? 'Cold check' : TITLE[step.type];
        this.dots.forEach((d, k) => d.classList.toggle('now', k === step.k));
        this.root.dataset.step = step.type; this.root.dataset.k = step.k ?? '';
        await this[step.type](step.k, step);
      }
      return { wrong: [...this.wrong], log: this.log, seconds: Math.round(this.elapsed), total: this.guide.moments.length };
    } finally { this.#end(); }
  }

  #end() {
    clearInterval(this.timer); this.choice?.clear(); window.removeEventListener('keydown', this.keys); this.stage.canvas.removeEventListener('click', this.tap);
    this.stage.clearPins(); this.stage.canLook = false; this.voice.stop();
    for (const n of ['route', 'ink', 'red']) this.stage.world.setPen(null, n);
    this.stage.world.setMarks([]); this.stage.world.setFlags([]);
  }

  // Build the streets of the next stops in good time, forget the far ones.
  #ahead() {
    const at = (k) => this.track.at(this.spots[k].stop);
    const here = this.queue[this.i]?.k, next = this.queue.slice(this.i).map((q) => q.k).filter((k) => k !== undefined);
    this.stage.keepNear([...new Set([here ?? 0, ...next, ...this.spots.keys()])].slice(0, 5).map(at), 640);
  }

  // Reach a stop: from the air if it is far, along the road if it is near.
  async #arrive(k, quick) {
    const { stage, track } = this, S = this.spots[k], prev = this.at ?? S.from;
    this.canHurry = true;
    const gap = S.from - prev, back = gap < -30, far = Math.abs(gap);
    this.#dim(quick);
    if (far > 160) {
      if (!back) this.#boring(prev, S.from, k);
      else this.caption(this.mode === 'check' ? 'No help this time.' : 'Now you ride. Tap the way to go.');
      const names = this.#hoodsAlong(prev, S.from);
      await stage.fly(track, prev, S.from, Math.min(2300, 1050 + far / 4.2) * (quick ? 0.8 : 1), { h: 2.8 }, (s) => { if (quick && !back && this.ink) this.ink.uTo.value = Math.max(this.ink.uTo.value, s - 8); });
      names.forEach((el) => stage.unpin(el));
    } else if (prev !== S.from) await stage.glide(stage.at(track, S.from, { h: 2.8 }), quick ? 260 : 500);
    this.#show(k, !quick);
    await stage.ride(track, S.from, S.stop, quick ? 900 : 1300, { h: 2.8, look: 30, pitch: 0 }, S.view, 'soft', (s) => { if (quick && this.ink) this.ink.uTo.value = s - 3; });
    this.at = S.stop; this.canHurry = false;
  }

  // The uneventful part: say honestly what it holds.
  #boring(s0, s1, k) {
    const r = this.guide.route, a = this.guide.moments[k - 1]?.at ?? 0, b = this.guide.moments[k].at;
    const n = r.steps.filter((s) => s.at > a + 5 && s.at < b - 5 && s.exit.mem < 0.4 && s.J.exits.length > 1).length;
    this.caption(`${kms(b - a)} with nothing to remember.`, n > 1 ? `${n} junctions. Carry on at every one.` : '', 'air');
  }
  #hoodsAlong(s0, s1) {
    const out = [];
    for (const [x, y, name, level] of this.area.hoods) {
      if (level > 1 || out.length > 8) continue;
      const s = this.track.locate(x, y), p = this.track.at(s);
      if (Math.hypot(p[0] - x, p[1] - y) > 650 || s < Math.min(s0, s1) || s > Math.max(s0, s1)) continue;
      const el = h('div.pin.hood', {}, h('span', {}, name)); this.root.append(el); this.stage.pin(el, x, y, 0); out.push(el);
    }
    return out;
  }

  #dim(quick) { this.stage.clearPins(); if (this.yellow && quick) this.yellow.uAlpha.value = 0; }

  #show(k, help) {
    const { world } = this.stage, S = this.spots[k];
    world.setMarks([]); world.setFlags([]);
    if (this.mode === 'check') return;
    world.setMarks(S.marks.filter((m) => m.b >= 0).map((m) => m.b));
    world.setFlags(S.marks.filter((m) => m.b < 0).map((m) => [m.x, m.y]));
    for (const m of S.marks) {
      const el = this.locked ? h('div.pin.sight', {}, h('span', {}, m.name)) : h('button.pin.sight', { type: 'button', title: 'Change this landmark', onclick: () => this.#fix(m, el) }, h('span', {}, m.name));
      this.root.append(el); this.stage.pin(el, m.x, m.y, m.z, { clamp: 60, top: 60, bottom: 170 });
    }
  }

  // The map is out of date somewhere. The person who lives there knows.
  #fix(m, el) {
    if (this.fixing) return;
    this.fixing = true;
    const input = h('input', { value: m.mark.name, maxlength: 60, 'aria-label': 'Name for this landmark' });
    const done = () => { this.fixing = false; box.remove(); };
    const box = h('form.fix', { onsubmit: (e) => { e.preventDefault(); this.memory.rename(m.mark, input.value); el.firstChild.textContent = callMark(m.mark); this.#reread(); done(); } },
      h('p', {}, `The map says "${m.mark.mapName}". What do people call it?`), input,
      h('div.row', {}, h('button.main', { type: 'submit' }, 'Use this name'), h('button', { type: 'button', onclick: () => { this.memory.setGone(m.mark); this.stage.unpin(el); if (m.b >= 0) this.stage.world.setMarks([]); else this.stage.world.setFlags([]); this.#reread(); done(); } }, 'It is gone'), h('button', { type: 'button', onclick: done }, 'Close')));
    this.root.append(box); input.focus(); input.select();
  }

  // Use the corrected name in every text that is still to come.
  #reread() {
    const again = makeGuide(this.area, this.guide.route);
    this.guide.moments.forEach((m, k) => {
      const n = again.moments.find((q) => q.steps[0] === m.steps[0]);
      for (const f of ['where', 'act', 'short', 'brief', 'sights', 'miss']) m[f] = n[f];
      this.spots[k].marks = this.#marksFor(m);
    });
  }

  // --- the four kinds of step
  async watch(k) {
    const { stage, track } = this, m = this.guide.moments[k], S = this.spots[k];
    this.yellow.uAlpha.value = 1;
    if (this.at === undefined) this.caption(`${this.guide.moments.length} decisions. Everything else is carry on.`);
    await this.#arrive(k, false);
    this.caption(`${m.where}: ${m.act.toLowerCase()}.`, this.#why(m));
    this.voice.say(`${m.where}. ${m.act}.`);
    this.canHurry = true;
    if (this.film?.has(k)) await this.film.play(k, this.root, stage);
    else await stage.wait(1500);
    await stage.ride(track, S.stop, S.out, 1700, S.view, { h: 3, look: 28, pitch: 0 }, 'io');
    this.at = S.out;
  }

  #why(m) {
    if (m.traps.length) return `Not the first one. That comes ${Math.round(m.traps.at(-1).gap / 10) * 10} m earlier.`;
    if (m.miss && m.miss.minutes < 1) return 'Easy to forgive: a miss costs less than a minute.';
    return m.onto && m.onto !== m.where ? `Onto ${m.onto}.` : '';
  }

  async miss(k) {
    const { stage } = this, m = this.guide.moments[k], x = m.miss, S = this.spots[k], g = this.g;
    const line = [...this.track.pts.filter((p, i) => i * this.track.step > S.stop - 30 && i * this.track.step <= S.s)];
    for (const d of x.edges) line.push(...g.line3(d));
    const t = new Track(line), from = Math.min(30, t.total / 4), to = Math.min(t.total - 5, S.s - S.stop + 30 + x.alarm.after + 45);
    this.stage.clearPins(); stage.world.setMarks([]); stage.world.setFlags([]);
    const red = stage.world.setPen(t.pts, 'red', INK.red, 0.38);
    this.caption(`Now miss it. ${m.where}, and you carry on.`, '', 'red'); this.voice.say('Now miss it.');
    this.canHurry = true;
    await stage.glide(stage.at(t, from, { h: 7, look: 46, pitch: 4.5 }), Math.hypot(stage.pose[0] - t.at(0)[0], stage.pose[1] - t.at(0)[1]) > 600 ? 1 : 900);
    const pin = h('div.pin.alarm', {}, h('span', {}, x.alarm.name)); this.root.append(pin); stage.pin(pin, x.alarm.x, x.alarm.y, 5, { clamp: 60, bottom: 170 });
    await stage.ride(t, from, to, 3000, { h: 7, look: 46, pitch: 4.5 }, { h: 4.5, look: 40, pitch: 3 }, 'soft', (s) => { red.uTo.value = s + 14; });
    this.caption(`${cap(x.alarm.text)}. That is your alarm.`, `${mins(x.extraSecs)} minutes lost, ${x.newThings || 'no'} new ${x.newThings === 1 ? 'turn' : 'turns'} to get back.`, 'red');
    this.voice.say(`${x.alarm.text}. That is your alarm.`);
    await stage.wait(2500);
    stage.unpin(pin); stage.world.setPen(null, 'red');
    this.at = this.spots.at(-1).out; // the next flight starts from the far end
    const p = this.track.at(this.at); stage.jump(stage.at(this.track, this.at, { h: 40, look: 60, pitch: 40 }), p[2]);
  }

  async ask(k, step = {}) {
    const { stage, track } = this, m = this.guide.moments[k], S = this.spots[k], check = this.mode === 'check';
    if (k === 0 && !step.again) this.ink.uTo.value = 0;
    if (this.at === undefined) this.caption(check ? 'No help this time.' : 'Now you ride.', 'Tap the way you go.');
    if (S.trap && !step.again && !(await this.#askTrap(k))) return;
    await this.#arrive(k, true);
    this.caption(check ? 'Which way?' : `${m.where}. Which way?`, check || step.again ? '' : 'Drag to look around.');
    stage.canLook = true;
    const t0 = performance.now();
    const choice = this.choice = new ExitChoice({ stage, area: this.area, root: this.root, exits: m.exits, reveal: !check, reach: ['flyover', 'below', 'underpass', 'above'].includes(m.kind) ? 78 : 32 });
    this.reject = choice.reject;
    const pickd = await choice.answer;
    const right = pickd.right, ms = Math.round(performance.now() - t0);
    this.log.push({ k, right, ms, again: Boolean(step.again), chose: Math.round(pickd.angle) });
    stage.canLook = false;
    if (!right && !step.again) this.wrong.add(k);
    if (check) { this.dots[k].classList.add('done'); choice.clear(); }
    else if (right) {
      this.dots[k].classList.add('ink'); this.caption(`${m.act}.`, '', 'ink'); this.voice.say('Yes.');
      await stage.wait(260); choice.clear();
    } else {
      this.dots[k].classList.add('red');
      const lost = m.miss && pickd.exit.d === m.miss.wrong.d ? m.miss.extraSecs : null;
      this.caption(`No: ${m.act.toLowerCase()}.`, lost > 45 ? `That way costs ${mins(lost)} minutes.` : 'You will get this one again.', 'red');
      this.voice.say(`No. ${m.act}.`);
      await stage.wait(1900); choice.clear();
      if (!step.again || this.queue.filter((q) => q.again && q.k === k).length < 3) { const at = this.queue.findIndex((q, i) => i > this.i && q.type === 'write'); this.queue.splice(at < 0 ? this.queue.length : at, 0, { type: 'ask', k, again: true }); }
    }
    await stage.ride(track, S.stop, S.out, 1250, S.view, { h: 3, look: 28, pitch: 0 }, 'io', (s) => { this.ink.uTo.value = s + 6; });
    this.at = S.out;
    if (!check && !step.again && this.worst?.index === k) await this.#askAlarm(k);
  }

  // "Second ramp" is only learned by saying no to the first one.
  async #askTrap(k) {
    const { stage, track } = this, m = this.guide.moments[k], S = this.spots[k], T = S.trap, check = this.mode === 'check';
    const real = { from: S.from, stop: S.stop }; // stop at the trap first
    S.stop = T.stop; S.from = Math.max(0, T.stop - 60);
    await this.#arrive(k, true);
    Object.assign(S, real);
    this.caption(check ? 'Which way?' : `${m.where}. Which way?`);
    stage.canLook = true;
    const choice = this.choice = new ExitChoice({ stage, area: this.area, root: this.root, exits: exitsOf(this.area, T.step), reveal: !check, reach: 34 });
    this.reject = choice.reject;
    const got = await choice.answer; stage.canLook = false;
    this.log.push({ trap: true, k, right: got.right });
    if (!got.right) this.wrong.add(k);
    if (!check) {
      this.caption(got.right ? 'Yes. Not this one yet.' : `No. Not the first one: ${m.act.toLowerCase()}.`, '', got.right ? 'ink' : 'red');
      if (!got.right) this.dots[k].classList.add('red');
      await stage.wait(got.right ? 450 : 1900);
    }
    choice.clear();
    S.from = Math.min(S.stop - 8, T.stop + 6); this.at = T.stop; // roll on to the next one
    await this.#rollOn(k); S.from = real.from;
    return true;
  }
  async #rollOn(k) { const S = this.spots[k]; await this.stage.ride(this.track, this.at, S.from, 500, S.view, S.view, 'in', (s) => { this.ink.uTo.value = s; }); this.at = S.from; }

  // Know your error signal, not only the right way.
  async #askAlarm(k) {
    const m = this.guide.moments[k], own = m.miss.alarm.name;
    const other = this.guide.moments.filter((q) => q !== m && q.miss?.alarm && q.miss.alarm.name !== own).map((q) => q.miss.alarm.name);
    const names = [...new Set([own, ...other, ...m.sights.slice(0, 2).map((s) => callMark(s.mark))])].slice(0, 3).sort();
    this.caption('If you miss that turn, what tells you?');
    const pick = await this.#chips(names.map((n) => ({ text: n, right: n === own })));
    this.log.push({ alarm: true, k, right: pick.right });
    this.caption(pick.right ? `Yes. ${cap(m.miss.alarm.text)}.` : `No: ${m.miss.alarm.text}.`, '', pick.right ? 'ink' : 'red');
    await this.stage.wait(pick.right ? 600 : 1500);
  }
  #chips(list) {
    return new Promise((resolve, reject) => {
      this.reject = reject;
      this.extra.append(h('div.chips', {}, list.map((c) => h('button.chip', { type: 'button', onclick: (e) => { e.currentTarget.classList.add(c.right ? 'ok' : 'no'); resolve(c); } }, c.text))));
    });
  }

  #key(e) {
    if (e.target.tagName === 'INPUT') return;
    if (e.key === 'Escape') this.quit();
    else if (e.key === ' ' && this.canHurry) { e.preventDefault(); this.stage.hurry(); }
  }

  // Write the whole route on an empty page.
  async write() {
    const { guide } = this, real = guide.moments.map((m) => m.short), extra = decoys(guide, Math.min(2, Math.max(1, real.length - 1)));
    this.stage.clearPins();
    this.caption('Write it from memory.', 'Tap the moves in order.');
    const lines = guide.moments.map((m, i) => h('li', {}, h('b', {}, i + 1), h('span.say')));
    const page = h('div.write', {}, h('ol', {}, lines)); this.root.append(page);
    const words = [...real, ...extra]; // shuffled, but never already in order
    do { for (let i = words.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [words[i], words[j]] = [words[j], words[i]]; } } while (words.length > 2 && real.every((w, i) => words[i] === w));
    let at = 0, slips = 0;
    await new Promise((resolve, reject) => {
      this.reject = reject;
      page.append(h('div.chips', {}, words.map((w) => h('button.chip', { type: 'button', onclick: (e) => {
        const b = e.currentTarget;
        if (at >= real.length) return;
        if (w !== real[at]) { slips++; b.classList.remove('no'); void b.offsetWidth; b.classList.add('no'); return; }
        lines[at].classList.add('ink'); lines[at].lastChild.textContent = `${guide.moments[at].where}: ${guide.moments[at].brief}`;
        b.disabled = true; b.classList.add('used'); at++;
        if (at === real.length) resolve();
      } }, w))));
    });
    this.log.push({ write: true, slips });
    this.caption('By heart.', '', 'ink'); this.voice.say('By heart.');
    await this.stage.wait(900);
    page.remove();
  }
}
