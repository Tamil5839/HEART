// Route search that knows people forget.
//
// Ordinary routing minimises seconds. This search minimises
//     seconds + price * things_to_remember
// `price` is how many seconds of extra travel one fewer thing to remember is
// worth. price = 0 gives the ordinary fastest route.

import { BRIDGE, ONEWAY, TUNNEL, norm180 } from './graph.js';

class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const { k, v } = this;
    let i = k.length;
    k.push(key); v.push(val);
    while (i) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop() {
    const { k, v } = this;
    const key = k[0], val = v[0], lk = k.pop(), lv = v.pop(), n = k.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    this.key = key;
    return val;
  }
}

// Nearest point on a road. Skips alleys so that a trip starts on a real street.
export class Snapper {
  constructor(graph, maxClass = 6, cell = 80) {
    this.g = graph; this.cell = cell; this.map = new Map(); this.maxClass = maxClass;
    for (let e = 0; e < graph.E; e++) {
      if (graph.edgeClass[e] > maxClass || graph.internal[e]) continue;
      const seen = new Set();
      const p = graph.line(2 * e);
      for (let i = 1; i < p.length; i++) {
        const n = Math.ceil(Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) / (cell / 2)) || 1;
        for (let k = 0; k <= n; k++) {
          const key = this.#key(p[i - 1][0] + ((p[i][0] - p[i - 1][0]) * k) / n, p[i - 1][1] + ((p[i][1] - p[i - 1][1]) * k) / n);
          if (!seen.has(key)) { seen.add(key); if (!this.map.has(key)) this.map.set(key, []); this.map.get(key).push(e); }
        }
      }
    }
  }
  #key(x, y) { return Math.floor(x / this.cell) * 100003 + Math.floor(y / this.cell); }
  // accept(edge) can limit the search, for example to named main roads.
  snap(x, y, max = 250, accept = null) {
    const r = Math.ceil(max / this.cell);
    const ci = Math.floor(x / this.cell), cj = Math.floor(y / this.cell);
    let best = null;
    const seen = new Set();
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
      for (const e of this.map.get(i * 100003 + j) || []) {
        if (seen.has(e) || (accept && !accept(e))) continue;
        seen.add(e);
        const p = this.g.line(2 * e);
        let run = 0;
        for (let k = 1; k < p.length; k++) {
          const ax = p[k - 1][0], ay = p[k - 1][1], bx = p[k][0] - ax, by = p[k][1] - ay;
          const L2 = bx * bx + by * by, L = Math.sqrt(L2);
          const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by) / L2)) : 0;
          const d = Math.hypot(ax + bx * t - x, ay + by * t - y);
          if (d <= max && (!best || d < best.dist)) best = { edge: e, dist: d, at: run + L * t, x: ax + bx * t, y: ay + by * t };
          run += L;
        }
      }
    }
    return best;
  }
}

// A place on a divided road can be reached from either carriageway. Return the
// nearest point on each one. The two sides can be spelled differently on the
// map ("Krishna Rajendra Road", "Krishnarajendra Road"), so names are not used.
export function snapBoth(snapper, x, y, max = 250) {
  const g = snapper.g, first = snapper.snap(x, y, max);
  if (!first) return null;
  const out = [first], e0 = first.edge;
  if (g.edgeFlags[e0] & ONEWAY) {
    const other = snapper.snap(first.x, first.y, 40, (e) => e !== e0 && (g.edgeFlags[e] & ONEWAY)
      && Math.abs(g.edgeClass[e] - g.edgeClass[e0]) <= 1
      && !((g.edgeFlags[e] ^ g.edgeFlags[e0]) & (BRIDGE | TUNNEL))
      && Math.abs(norm180(g.headingNear(2 * e, first.x, first.y) - g.headingNear(2 * e0, first.x, first.y))) > 140);
    if (other) out.push(other);
  }
  return out;
}

// opts.price: seconds per thing to remember
// opts.known(cluster, exitDirected, arrivingDirected) -> how well the person
//   already knows this move, from 0 (or false) to 1 (or true)
// opts.avoid: Set of directed edges that may not be used
export function findRoute(g, a, b, opts = {}) {
  const price = opts.price || 0, known = opts.known || null, avoid = opts.avoid || null;
  // a and b may each be one snapped point or several (both sides of a wide road).
  const A = [].concat(a), B = [].concat(b);
  // Reused typed arrays keep one search near 20 ms on a phone-class CPU.
  const S = g.scratch || (g.scratch = {
    dist: new Float64Array(2 * g.E), prev: new Int32Array(2 * g.E),
    seen: new Uint32Array(2 * g.E), done: new Uint32Array(2 * g.E), run: 0,
  });
  const { dist, prev, seen, done } = S, run = ++S.run;
  const heap = new Heap();
  const goal = new Map(); // directed edge -> seconds saved by stopping part way
  let maxSave = 0;
  for (const q of B) {
    const L = g.edgeLen[q.edge];
    for (const d of [2 * q.edge, 2 * q.edge + 1]) {
      if (!g.legal(d)) continue;
      const save = (L - (d & 1 ? L - q.at : q.at)) / g.speed[g.edgeClass[q.edge]];
      goal.set(d, save);
      maxSave = Math.max(maxSave, save);
    }
  }
  const begin = new Map();
  for (const q of A) {
    for (const d of [2 * q.edge, 2 * q.edge + 1]) {
      if (!g.legal(d) || (opts.startDirected !== undefined && d !== opts.startDirected)) continue;
      const c = (d & 1 ? q.at : g.edgeLen[q.edge] - q.at) / g.speed[g.edgeClass[q.edge]];
      begin.set(d, q); dist[d] = c; prev[d] = -1; seen[d] = run; heap.push(c, d);
    }
  }
  let bestEnd = null, bestCost = Infinity;
  // Same street, destination ahead.
  for (const [d, p] of begin) {
    const q = B.find((y) => y.edge === d >> 1);
    if (!q) continue;
    const ahead = d & 1 ? p.at - q.at : q.at - p.at;
    if (ahead >= 0 && ahead / g.speed[g.cls(d)] < bestCost) { bestEnd = { d, direct: true }; bestCost = ahead / g.speed[g.cls(d)]; }
  }
  while (heap.size) {
    const d = heap.pop(), c = heap.key;
    if (c - maxSave >= bestCost) break;
    if (done[d] === run) continue;
    done[d] = run;
    const J = g.junction(d);
    for (const x of J.exits) {
      if (done[x.d] === run || (avoid && avoid.has(x.d))) continue;
      const m = known ? x.mem * (1 - Number(known(J.cluster, x.d, d))) : x.mem;
      const t = x.secs + g.time(x.d) + price * m;
      const nc = c + t;
      if (seen[x.d] !== run || nc < dist[x.d]) {
        dist[x.d] = nc; prev[x.d] = d; seen[x.d] = run; heap.push(nc, x.d);
        if (goal.has(x.d) && nc - goal.get(x.d) < bestCost) { bestCost = nc - goal.get(x.d); bestEnd = { d: x.d }; }
      }
    }
  }
  if (!bestEnd) return null;
  const endAt = B.find((q) => q.edge === bestEnd.d >> 1);
  if (bestEnd.direct) return Object.assign(describe(g, [bestEnd.d], begin.get(bestEnd.d), endAt), { ends: B, starts: A });
  const path = [bestEnd.d];
  // The end edge may equal a start edge, so walk back at least once.
  let d = prev[bestEnd.d];
  while (d !== -1) { path.push(d); d = prev[d]; if (path.length > 1e5) throw new Error('route loop'); }
  path.reverse();
  return Object.assign(describe(g, path, begin.get(path[0]), endAt), { ends: B, starts: A });
}

// From one place to everywhere: how many new things must a person learn to
// reach each goal? goals = [{x, y, ...}] with `at` = snapped points.
export function reach(g, a, goals, opts = {}) {
  const price = opts.price ?? 60, known = opts.known || (() => 0);
  const dist = new Float64Array(2 * g.E).fill(Infinity), prev = new Int32Array(2 * g.E).fill(-1), done = new Uint8Array(2 * g.E);
  const heap = new Heap();
  for (const q of [].concat(a)) for (const d of [2 * q.edge, 2 * q.edge + 1]) {
    if (!g.legal(d)) continue;
    const c = (d & 1 ? q.at : g.edgeLen[q.edge] - q.at) / g.speed[g.edgeClass[q.edge]];
    dist[d] = c; heap.push(c, d);
  }
  while (heap.size) {
    const d = heap.pop();
    if (done[d]) continue;
    done[d] = 1;
    const J = g.junction(d);
    for (const x of J.exits) {
      if (done[x.d]) continue;
      const nc = dist[d] + x.secs + g.time(x.d) + price * x.mem * (1 - Number(known(J.cluster, x.d, d)));
      if (nc < dist[x.d]) { dist[x.d] = nc; prev[x.d] = d; heap.push(nc, x.d); }
    }
  }
  return goals.map((goal) => {
    let end = -1;
    for (const q of [].concat(goal.at || [])) for (const d of [2 * q.edge, 2 * q.edge + 1]) if (g.legal(d) && dist[d] < Infinity && (end < 0 || dist[d] < dist[end])) end = d;
    if (end < 0) return { goal, moves: null };
    const moves = [];
    let secs = g.time(end);
    for (let d = end; prev[d] >= 0; d = prev[d]) {
      const J = g.junction(prev[d]), x = J.exits.find((q) => q.d === d);
      secs += x.secs + g.time(prev[d]);
      if (x.mem >= 0.4) moves.push({ cluster: J.cluster, from: prev[d], exit: d, know: Number(known(J.cluster, d, prev[d])) });
    }
    moves.reverse();
    return { goal, secs, cost: dist[end], moves, fresh: moves.filter((m) => m.know < 1).length };
  });
}

// Turn a list of directed edges into a route with totals and decisions.
export function describe(g, path, a, b) {
  let secs = 0, dist = 0, mem = 0;
  const steps = [];
  const pts = [];
  const add = (line) => { for (const p of line) { const q = pts[pts.length - 1]; if (!q || Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.05) pts.push(p); } };
  path.forEach((d, i) => {
    let from = 0, to = g.len(d);
    if (i === 0) from = d & 1 ? g.len(d) - a.at : a.at;
    if (i === path.length - 1) to = d & 1 ? g.len(d) - b.at : b.at;
    if (path.length === 1 && to < from) to = from;
    const L = to - from;
    add(cut(g.line(d), from, to));
    dist += L;
    secs += L / g.speed[g.cls(d)];
    if (i < path.length - 1) {
      const J = g.junction(d);
      const x = J.exits.find((y) => y.d === path[i + 1]);
      if (!x) throw new Error('route uses a move that is not legal');
      const at = dist;
      for (const v of x.via) add(g.line(v));
      dist += x.len;
      secs += x.secs;
      mem += x.mem;
      steps.push({ i, at, exit: x, J, d });
    }
  });
  const decisions = steps.filter((s) => s.exit.mem >= 0.4);
  // "Right, then at once left" is one thing to remember, not two.
  const moments = [];
  for (const s of decisions) {
    const m = moments[moments.length - 1];
    if (m && s.at - m.end < 45) { m.steps.push(s); m.end = s.at; } else moments.push({ at: s.at, end: s.at, steps: [s] });
  }
  return { path, steps, decisions, moments, count: moments.length, mem, secs, dist, pts, a, b };
}

// Keep a learned route exactly as it was, so that the check a day later asks
// about the same roads. Edge numbers belong to one map, so the map is named.
export const mapId = (g) => `${g.E}:${g.meta?.mapDate || ''}`;
const end = ({ edge, at, x, y }) => ({ edge, at: Math.round(at * 10) / 10, x: Math.round(x), y: Math.round(y) });
export const saveRoute = (g, r) => ({ map: mapId(g), path: r.path, a: end(r.a), b: end(r.b) });
export function openRoute(g, s) {
  if (s?.map !== mapId(g)) return null; // the map has changed since then
  try { return Object.assign(describe(g, s.path, s.a, s.b), { starts: [s.a], ends: [s.b] }); } catch { return null; }
}

export function cut(line, from, to) {
  const out = [];
  let run = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i];
    const L = Math.hypot(bx - ax, by - ay);
    if (L === 0) continue;
    const s = (from - run) / L, e = (to - run) / L;
    if (e >= 0 && s <= 1) {
      const t0 = Math.max(0, s), t1 = Math.min(1, e);
      if (!out.length) out.push([ax + (bx - ax) * t0, ay + (by - ay) * t0]);
      out.push([ax + (bx - ax) * t1, ay + (by - ay) * t1]);
    }
    run += L;
  }
  return out.length ? out : [line[0]];
}

// What happens if you miss decision k: carry on the way a person with no
// memory would, until you notice, then go back to the route you know. The way
// back favours turns that are already learned, because that is all you have.
export function missCost(g, route, k, noticeAfter = 400) {
  const s = route.decisions[k];
  const J = s.J;
  // The wrong move a person would most likely make.
  const wrong = J.def && J.def !== s.exit ? J.def : J.exits.find((x) => x !== s.exit && !x.uturn);
  if (!wrong) return null;
  const drift = [wrong.d];
  let run = wrong.len + g.len(wrong.d), secs = wrong.secs + g.time(wrong.d);
  while (run < noticeAfter && drift.length < 60) {
    const j = g.junction(drift[drift.length - 1]);
    const x = j.def || j.exits[0];
    if (!x || drift.includes(x.d)) break;
    drift.push(x.d); run += x.len + g.len(x.d); secs += x.secs + g.time(x.d);
  }
  const last = drift[drift.length - 1];
  const e = last >> 1;
  const here = { edge: e, at: last & 1 ? 0 : g.edgeLen[e] };
  const learned = new Set(route.decisions.map((q) => q.exit.d));
  const known = (_, d) => learned.has(d);
  const back = findRoute(g, here, route.ends || route.b, { startDirected: last, price: 45, known });
  if (!back) return null;
  // Time still to go had the decision been right.
  let rest = s.exit.secs, restDist = s.exit.len;
  for (let i = s.i + 1; i < route.path.length; i++) {
    const d = route.path[i];
    let L = g.len(d);
    if (i === route.path.length - 1) L = d & 1 ? g.len(d) - route.b.at : route.b.at;
    rest += L / g.speed[g.cls(d)]; restDist += L;
    if (i < route.path.length - 1) { const x = route.steps[i].exit; rest += x.secs; restDist += x.len; }
  }
  // Where the way back meets the planned route again.
  const plan = new Set(route.path.slice(s.i + 1));
  const joinAt = back.path.findIndex((d) => plan.has(d));
  return {
    wrong, drift, driftDist: run,
    extraSecs: Math.max(0, secs + back.secs - rest),
    extraDist: run + back.dist - restDist,
    back, joinAt,
    newThings: back.moments.filter((m) => m.steps.some((q) => !learned.has(q.exit.d))).length,
    flyover: drift.some((d) => g.flags(d) & BRIDGE),
  };
}

export { norm180 };
