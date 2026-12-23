// What this person knows. Kept only on this device.
//
// A learned move is "arriving here from there, go this way". It is stored with
// its position and headings, so that it can be found again on a newer map.

import { norm180, pointAt } from './graph.js';
import { mapId } from './route.js';

const CELL = 100; // metres, for areas that the person says they know already
const HOUR = 3600e3, DAY = 24 * HOUR;
// Wait before the next check, by number of checks passed with a real gap.
export const GAPS = [0, 1 * DAY, 3 * DAY, 8 * DAY, 21 * DAY, 60 * DAY];
// A pass counts only if it comes long enough after learning. Right after
// practice nearly everyone gets it right, and that proves nothing.
export const COLD = 8 * HOUR;

// Some browsers refuse storage, for example when all cookies are blocked.
export function shelf() {
  try { const s = globalThis.localStorage; s.setItem('by-heart-try', '1'); s.removeItem('by-heart-try'); return s; } catch { return null; }
}

export class Memory {
  constructor(area, store = shelf(), now = () => Date.now(), key = 'by-heart-1') {
    this.area = area; this.store = store; this.now = now; this.key = key;
    let d = null;
    try { d = JSON.parse(store?.getItem(key) || 'null'); } catch { d = null; }
    this.data = d && d.v === 1 ? d : blank();
    this.#moveToThisMap(); this.#index(); this.#names();
  }

  get lasts() { return Boolean(this.store); } // false: all is lost when the page closes
  save() { try { this.store?.setItem(this.key, JSON.stringify(this.data)); return true; } catch { return false; } }
  wipe() { this.data = blank(); this.save(); this.#index(); this.#names(); }

  // Fixed description of one move: where, arriving how, leaving how.
  id(inD, outD) {
    const g = this.area.graph, p = g.line(inD).at(-1), q = pointAt(g.line(outD), Math.min(15, g.len(outD) / 2));
    const r = (v) => Math.round(v);
    return { key: `${inD}>${outD}`, map: mapId(g), in: inD, out: outD, x: r(p[0]), y: r(p[1]), hin: r(g.hIn[inD]), ox: r(q[0]), oy: r(q[1]), hout: r(g.hOut[outD]) };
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
    this.byExit = new Map(); // out edge -> learned moves
    const here = mapId(this.area.graph);
    for (const m of Object.values(this.data.moves)) {
      if (m.map !== here) continue; // not found on this map, kept for a later one
      if (!this.byExit.has(m.out)) this.byExit.set(m.out, []);
      this.byExit.get(m.out).push(m);
    }
  }

  // After a map update the same turn has other numbers. Find it by its place
  // and its two headings.
  #moveToThisMap() {
    const g = this.area.graph, here = mapId(g), old = Object.values(this.data.moves).filter((m) => m.map !== here);
    if (!old.length) return;
    const ends = new Map(), cell = (x, y) => `${Math.floor(x / 40)},${Math.floor(y / 40)}`;
    for (let d = 0; d < 2 * g.E; d++) if (g.legal(d)) { const p = g.end(d), k = cell(p[0], p[1]); if (!ends.has(k)) ends.set(k, []); ends.get(k).push(d); }
    for (const m of old) {
      let best = null;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const d of ends.get(cell(m.x + i * 40, m.y + j * 40)) || []) {
        const p = g.end(d), far = Math.hypot(p[0] - m.x, p[1] - m.y), bend = Math.abs(norm180(g.hIn[d] - m.hin));
        if (far > 25 || bend > 35) continue;
        for (const x of g.junction(d).exits) {
          const q = pointAt(g.line(x.d), Math.min(15, g.len(x.d) / 2)), off = far + bend / 3 + Math.hypot(q[0] - m.ox, q[1] - m.oy) + Math.abs(norm180(g.hOut[x.d] - m.hout)) / 3;
          if (off < 40 && (!best || off < best.off)) best = { off, d, out: x.d };
        }
      }
      if (!best) continue;
      const key = Object.keys(this.data.moves).find((k) => this.data.moves[k] === m), id = this.id(best.d, best.out);
      delete this.data.moves[key]; Object.assign(m, id);
      if (!(this.data.moves[id.key]?.level > m.level)) this.data.moves[id.key] = m;
    }
    this.save();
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
      const same = m.in === inD || (Math.abs(norm180(g.hIn[inD] - m.hin)) < 35 && Math.hypot(p[0] - m.x, p[1] - m.y) < 45);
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
    Object.assign(t, trip, { learnedAt: this.now(), score, check: null, rode: null });
    this.data.trips = this.data.trips.slice(0, 40); this.save();
    return t;
  }
  checked(id, wrong, cold) { const t = this.trip(id); if (t) { t.check = { at: this.now(), wrong, cold }; this.save(); } return t; }
  // What happened on the real road. It counts like a cold check, and it is the
  // only proof that matters. missed = numbers of the turns that went wrong.
  rode(id, moments, missed) {
    moments.forEach((m, k) => this.answer(m, !missed.includes(k), { cold: true }));
    const t = this.trip(id); if (t) t.rode = this.now();
    (this.data.rides ||= []).push({ at: this.now(), id, of: moments.length, missed: missed.map((k) => moments[k].where) }); this.save();
  }
  get rides() { const r = this.data.rides || []; return { count: r.length, turns: r.reduce((n, q) => n + q.of, 0), missed: r.reduce((n, q) => n + q.missed.length, 0) }; }
  isCold(trip) { return Boolean(trip?.learnedAt) && this.now() - trip.learnedAt >= COLD; }

  // --- the user's own names for landmarks. They win everywhere: in the list,
  // the lesson, the alarms and the search. `mapName` keeps what the map says.
  #names() { for (const m of this.area.marks.all) this.#name(m); }
  apply() { this.#names(); } // after another memory used the same map
  #name(m) {
    const k = markKey(m), own = this.data.names[k];
    m.mapName ??= m.name; m.name = own || m.mapName; m.own = Boolean(own); m.gone = Boolean(this.data.gone[k]);
  }
  rename(mark, name) { const k = markKey(mark), n = name.trim().slice(0, 60); if (n && n !== mark.mapName) this.data.names[k] = n; else delete this.data.names[k]; this.save(); this.#name(mark); }
  setGone(mark, gone = true) { const k = markKey(mark); if (gone) this.data.gone[k] = this.now(); else delete this.data.gone[k]; this.save(); this.#name(mark); }
}

const blank = () => ({ v: 1, moves: {}, trips: [], names: {}, gone: {}, cells: [], settings: {} });
const markKey = (m) => `${Math.round(m.x)},${Math.round(m.y)},${(m.mapName ?? m.name).slice(0, 24)}`;
