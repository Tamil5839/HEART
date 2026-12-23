// The trade between minutes and memory for one trip, and the plan to learn it.

import { findRoute } from './route.js';
import { makeGuide } from './guide.js';

export const PRICES = [0, 60, 120, 20, 40, 10, 90, 180, 300];

// Keep, for each number of things to remember, only the quickest route, and
// drop any route that is slower than an easier one.
export function best(routes) {
  const byCount = new Map();
  for (const r of routes) if (r && (!byCount.has(r.count) || r.secs < byCount.get(r.count).secs)) byCount.set(r.count, r);
  const list = [...byCount.values()].sort((a, b) => a.count - b.count), out = [];
  let quick = Infinity;
  for (const r of list) if (r.secs < quick - 1) { out.push(r); quick = r.secs; }
  return out.reverse(); // most things first = fastest first
}

// The default: one thing less to remember is worth one extra minute, not more.
export function pick(options, worth = 60) {
  return options.reduce((p, q) => (q.secs + worth * q.count < p.secs + worth * p.count ? q : p));
}

export function options(g, a, b, known, prices = PRICES) {
  return best(prices.map((price) => findRoute(g, a, b, { price, known })));
}

// Things that are still new to this person on a route.
export function fresh(route, known) {
  return route.moments.filter((m) => m.steps.some((s) => !known || Number(known(s.J.cluster, s.exit.d, s.d)) < 1)).length;
}

// The lesson: watch all, rehearse the costliest miss, then do it yourself,
// then write it from memory.
export function lesson(guide) {
  const n = guide.moments.length, steps = [];
  for (let k = 0; k < n; k++) steps.push({ type: 'watch', k });
  const worst = costliest(guide);
  if (worst) steps.push({ type: 'miss', k: worst.index });
  for (let k = 0; k < n; k++) steps.push({ type: 'ask', k });
  if (n) steps.push({ type: 'write' });
  return steps;
}
export function costliest(guide) {
  const list = guide.moments.filter((m) => m.miss && m.miss.minutes >= 1.5 && m.miss.alarm);
  return list.sort((a, b) => b.miss.minutes - a.miss.minutes)[0] || null;
}

// Wrong moves that look like real ones, for the "write it" step.
export function decoys(guide, count = 2, random = Math.random) {
  const pool = ['Left', 'Right', 'Ramp right', 'Ramp left', 'Flyover: up', 'Flyover: stay below', 'Circle: left', 'Circle: right', 'Circle: straight', 'Second right', 'Second left', 'Keep left', 'Keep right'];
  const used = new Set(guide.moments.map((m) => m.short));
  const out = [];
  // Mirror images of the real moves are the most tempting mistakes.
  for (const m of guide.moments) {
    const t = m.short.replace(/left|right/i, (w) => ({ left: 'right', right: 'left', Left: 'Right', Right: 'Left' })[w]).replace('Flyover: up', 'Flyover: stay below').replace(/^Flyover: stay below$/, (w) => (m.short === w ? 'Flyover: up' : w));
    if (!used.has(t) && !out.includes(t)) out.push(t);
  }
  for (const t of pool) if (!used.has(t) && !out.includes(t)) out.push(t);
  const near = out.slice(0, Math.max(count, guide.moments.length));
  while (near.length > count) near.splice(Math.floor(random() * near.length), 1);
  return near;
}

// Go, or take the phone? Decided by a rule that is fixed before the test.
export function verdict({ wrong, total, cold, unforgiving = 0 }) {
  if (!cold) return { go: false, why: 'too-soon' };
  if (wrong === 0) return { go: true, why: 'all-right' };
  return { go: false, why: unforgiving ? 'costly-miss' : 'some-wrong', wrong, total };
}
