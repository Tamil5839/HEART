// How much of the city is yours? And which junction opens the most of it?

import { reach, snapBoth } from './route.js';
import { describe } from './route.js';

// Neighbourhood centres as goals. Snapped once.
export function hoodGoals(area) {
  return area.hoodGoals || (area.hoodGoals = area.hoods
    .map(([x, y, name, level]) => ({ x, y, name, level, at: snapBoth(area.snapper, x, y, 400) }))
    .filter((h) => h.at));
}

export function territory(area, home, known, price = 60) {
  const rows = reach(area.graph, home, hoodGoals(area), { price, known });
  const keys = new Map();
  for (const r of rows) for (const m of r.moves || []) {
    if (m.know >= 1) continue;
    const k = `${m.from}>${m.exit}`;
    if (!keys.has(k)) keys.set(k, { from: m.from, exit: m.exit, hoods: [] });
    keys.get(k).hoods.push(r.goal.name);
  }
  // A key opens a neighbourhood fully only if nothing else on the way is new.
  const list = [...keys.values()];
  for (const q of list) q.opens = rows.filter((r) => r.moves && r.fresh === 1 && r.moves.some((m) => m.from === q.from && m.exit === q.exit)).length;
  list.sort((a, b) => b.hoods.length - a.hoods.length || b.opens - a.opens);
  const within = (n) => rows.filter((r) => r.moves && r.fresh <= n).length;
  return { rows, keys: list, total: rows.length, within };
}

// A one-junction "route" so that a single move can be shown and practised.
export function singleMove(g, from, exit) {
  const path = [from, exit];
  const a = { edge: from >> 1, at: from & 1 ? g.len(from) : 0 }, b = { edge: exit >> 1, at: exit & 1 ? 0 : g.len(exit) };
  return Object.assign(describe(g, path, a, b), { ends: [b], starts: [a] });
}
