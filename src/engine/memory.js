// What this person knows. Kept only on this device.
//
// A learned move is "arriving here from there, go this way". It is stored by
// position and heading, not by map row, so that it survives a map update.

import { norm180, pointAt } from './graph.js';

const CELL = 100; // metres, for areas that the person says they know already
const HOUR = 3600e3, DAY = 24 * HOUR;
// Wait before the next check, by number of checks passed with a real gap.
export const GAPS = [0, 1 * DAY, 3 * DAY, 8 * DAY, 21 * DAY, 60 * DAY];
// A pass counts only if it comes long enough after learning. Right after
// practice nearly everyone gets it right, and that proves nothing.
export const COLD = 8 * HOUR;

export class Memory {
  constructor(area, store = globalThis.localStorage, now = () => Date.now(), key = 'by-heart-1') {
    this.area = area; this.store = store; this.now = now; this.key = key;
    let d = null;
    try { d = JSON.parse(store?.getItem(key) || 'null'); } catch { d = null; }
    this.data = d && d.v === 1 ? d : blank();
    this.#index();
  }

  save() { try { this.store?.setItem(this.key, JSON.stringify(this.data)); return true; } catch { return false; } }
  wipe() { this.data = blank(); this.save(); this.#index(); }

  // Fixed description of one move: where, arriving how, leaving how.
  id(inD, outD) {
    const g = this.area.graph, p = g.line(inD).at(-1), q = pointAt(g.line(outD), Math.min(15, g.len(outD) / 2));
    const r = (v) => Math.round(v);
    return { key: `${r(p[0] / 8)},${r(p[1] / 8)},${r(((g.hIn[inD] + 360) % 360) / 20)}>${r(((g.hOut[outD] + 360) % 360) / 20)}`, x: r(p[0]), y: r(p[1]), hin: r(g.hIn[inD]), ox: r(q[0]), oy: r(q[1]), hout: r(g.hOut[outD]) };
  }

  // Record one answer. `cold` answers move a memory up or down a level.
  answer(moment, right, { cold = false } = {}) {
    const t = this.now();
    for (const s of moment.steps) {
      const id = this.id(s.d, s.exit.d), m = this.data.moves[id.key] || (this.data.moves[id.key] = { ...id, where: moment.where, short: moment.short, level: 0, first: t, right: 0, wrong: 0 });
      m.last = t; m.where = moment.where; m.short = moment.short;
      if (right) m.right++; else m.wrong++;
      if (!right) m.level = 0;
      else if (cold) m.level = Math.min(GAPS.length - 1, m.level + 1);
      m.due = t + GAPS[Math.max(1, m.level)];
    }
    this.save(); this.#index();
  }

  // "I know this part of the city already": paint or rub out a round patch.
  paint(x, y, radius, on = true) {
    let n = 0;
    for (let i = Math.floor((x - radius) / CELL); i <= Math.floor((x + radius) / CELL); i++) for (let j = Math.floor((y - radius) / CELL); j <= Math.floor((y + radius) / CELL); j++) {
      if (Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - y) > radius) continue;
      const k = `${i},${j}`;
      if (on !== this.cells.has(k)) { n++; if (on) this.cells.add(k); else this.cells.delete(k); }
    }
    return n;
  }
  savePaint() { this.data.cells = [...this.cells]; this.save(); }
  painted(x, y) { return this.cells.has(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`); }
  get patches() { return [...this.cells].map((k) => k.split(',').map((v) => (Number(v) + 0.5) * CELL)); }

  #index() {
    this.cells = new Set(this.data.cells || []);
    // Match stored moves to rows of the present map.
    const g = this.area.graph, S = this.area.snapper;
    this.byExit = new Map(); // out edge -> [{in heading, level, x, y}]
    for (const m of Object.values(this.data.moves)) {
      const hit = S.snap(m.ox, m.oy, 14, (e) => [2 * e, 2 * e + 1].some((d) => g.legal(d) && Math.abs(norm180(g.headingNear(d, m.ox, m.oy) - m.hout)) < 35));
      if (!hit) continue;
      const d = [2 * hit.edge, 2 * hit.edge + 1].filter((q) => g.legal(q)).sort((a, b) => Math.abs(norm180(g.headingNear(a, m.ox, m.oy) - m.hout)) - Math.abs(norm180(g.headingNear(b, m.ox, m.oy) - m.hout)))[0];
      if (!this.byExit.has(d)) this.byExit.set(d, []);
      this.byExit.get(d).push(m);
    }
  }

  // 1 = passed a cold check. Half for the same turn from another side: you know
  // the place, but not from where you stand now.
  known(cluster, exitD, inD) {
    const list = this.byExit.get(exitD), g = this.area.graph;
    if (!list && !this.cells.size) return 0;
    const p = g.end(inD);
    if (this.cells.size && this.painted(p[0], p[1])) return 1;
    if (!list) return 0;
    let best = 0;
    for (const m of list) {
      if (m.level < 1) continue;
      const same = Math.abs(norm180(g.hIn[inD] - m.hin)) < 35 && Math.hypot(p[0] - m.x, p[1] - m.y) < 45;
      best = Math.max(best, same ? 1 : 0.5);
    }
    return best;
  }
  get knower() { return (c, x, d) => this.known(c, x, d); }
  get moves() { return Object.values(this.data.moves); }
  get inked() { return this.moves.filter((m) => m.level >= 1); }

  // --- trips
  trip(id) { return this.data.trips.find((t) => t.id === id); }
  learned(trip, score) {
    const t = this.trip(trip.id) || (this.data.trips.unshift({ id: trip.id }), this.data.trips[0]);
    Object.assign(t, trip, { learnedAt: this.now(), score, check: null });
    this.data.trips = this.data.trips.slice(0, 40); this.save();
    return t;
  }
  checked(id, wrong, cold) { const t = this.trip(id); if (t) { t.check = { at: this.now(), wrong, cold }; this.save(); } return t; }
  isCold(trip) { return Boolean(trip?.learnedAt) && this.now() - trip.learnedAt >= COLD; }

  // --- the user's own names for landmarks
  nameOf(mark) { return this.data.names[markKey(mark)] || mark.name; }
  isGone(mark) { return Boolean(this.data.gone[markKey(mark)]); }
  rename(mark, name) { const k = markKey(mark); if (name) this.data.names[k] = name.slice(0, 60); else delete this.data.names[k]; this.save(); }
  setGone(mark, gone = true) { const k = markKey(mark); if (gone) this.data.gone[k] = this.now(); else delete this.data.gone[k]; this.save(); }
}

const blank = () => ({ v: 1, moves: {}, trips: [], names: {}, gone: {}, cells: [], settings: {} });
const markKey = (m) => `${Math.round(m.x)},${Math.round(m.y)},${m.name.slice(0, 24)}`;
