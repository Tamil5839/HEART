// The question every junction asks: which way? Shows one arrow on each road
// out, and waits for a tap or an arrow key.

import { h, arrow } from './dom.js';
import { side } from '../engine/guide.js';

export class ExitChoice {
  // exits: [{ exit: {d}, angle, flyover, underpass, right }]
  constructor({ stage, area, root, exits, reach = 32, reveal = true }) {
    const g = area.graph;
    this.stage = stage; this.reveal = reveal;
    // Say "flyover" only where the choice is flyover or not.
    const mixed = exits.some((e) => e.flyover) && exits.some((e) => !e.flyover && Math.abs(e.angle) < 45), deep = exits.some((e) => e.underpass) && exits.some((e) => !e.underpass);
    this.list = exits.map((e) => {
      const p = pointOn(g.look(e.exit.d).edges.flatMap((d) => g.line3(d)), reach);
      const up = mixed && e.flyover, down = deep && e.underpass, word = up ? 'up the flyover' : down ? 'down the underpass' : side(e.angle);
      const el = h('button.pin.exit', { type: 'button', 'aria-label': `Go ${word}`, 'data-right': e.right ? '1' : '0' }, arrow(e.angle), up || down ? h('em', {}, up ? 'flyover' : 'underpass') : null);
      root.append(el); stage.pin(el, p[0], p[1], p[2] + 1.5, { clamp: 44, bottom: 150 });
      return { ...e, el };
    });
    stage.spread(this.list.map((e) => e.el), stage.tall ? 78 : 86);
    this.keys = (e) => this.#key(e);
    window.addEventListener('keydown', this.keys);
    this.answer = new Promise((resolve, reject) => { this.resolve = resolve; this.reject = reject; });
    for (const e of this.list) e.el.addEventListener('click', (ev) => { ev.stopPropagation(); this.#take(e); });
  }

  #take(e) {
    if (this.taken) return;
    this.taken = e; window.removeEventListener('keydown', this.keys);
    for (const q of this.list) { q.el.disabled = true; if (this.reveal && q.right) q.el.classList.add('ok'); }
    e.el.classList.add(this.reveal ? (e.right ? 'ok' : 'no') : 'pick');
    this.resolve(e);
  }

  #key(e) {
    const want = { ArrowLeft: -90, ArrowRight: 90, ArrowUp: 0, ArrowDown: 180 }[e.key];
    if (want === undefined || e.target.tagName === 'INPUT') return;
    e.preventDefault();
    const list = this.list.filter((x) => (want === 0 ? Math.abs(x.angle) < 50 : want === 180 ? Math.abs(x.angle) > 150 : Math.sign(x.angle) === Math.sign(want) && Math.abs(x.angle) > 8));
    if (list.length) this.#take(list.sort((a, b) => Math.abs(a.angle - want) - Math.abs(b.angle - want))[0]);
  }

  clear() { window.removeEventListener('keydown', this.keys); for (const e of this.list) this.stage.unpin(e.el); }
}

function pointOn(line, reach) {
  let run = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (run + L >= reach && L) { const t = (reach - run) / L; return a.map((v, c) => v + (b[c] - v) * t); }
    run += L;
  }
  return line.at(-1);
}
