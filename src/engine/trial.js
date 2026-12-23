// The five-person, 24-hour test: who does what, what is asked, and the rule
// that decides. The rule is fixed here, before there is any data.

import { norm180 } from './graph.js';

// Two typical trips, matched by scripts/pairs.mjs: 5 things each, no shared road.
export const TRIPS = {
  A: { from: 'MN Krishna Rao Park', to: 'Sullivan Police Grounds' },
  B: { from: 'Shivajinagar', to: 'Sony Centre Signal' },
};

// Each person learns one trip each way. Order and pairing are balanced over
// four people. The fifth repeats the first pattern.
export const PEOPLE = [
  { id: 'P1', plan: [['A', 'heart'], ['B', 'map']] },
  { id: 'P2', plan: [['B', 'map'], ['A', 'heart']] },
  { id: 'P3', plan: [['B', 'heart'], ['A', 'map']] },
  { id: 'P4', plan: [['A', 'map'], ['B', 'heart']] },
  { id: 'P5', plan: [['A', 'heart'], ['B', 'map']] },
];

export const word = (angle, kind) => (kind === 'flyover' ? 'up' : kind === 'below' ? 'below' : Math.abs(angle) > 150 ? 'back' : angle < -28 ? 'left' : angle > 28 ? 'right' : 'straight');

// Test points in riding order: every decision, and as many places where the
// right answer is "carry on". Without those, "always turn" would score well.
export function testPoints(area, guide, foils = 4) {
  const g = area.graph, r = guide.route, at = guide.moments.map((m) => m.at);
  const real = guide.moments.map((m) => ({ type: 'turn', at: m.at, d: m.steps[0].d, answer: word(m.angle, m.kind), place: m.where, lost: m.miss?.minutes ?? 0 }));
  const temptation = (s) => Math.max(0, ...s.J.exits.filter((x) => x !== s.exit && !x.uturn && Math.abs(norm180(x.angle - s.exit.angle)) > 30).map((x) => 6 - x.rank));
  const pool = r.steps.filter((s) => s.exit.mem < 0.4 && Math.abs(s.exit.angle) < 25 && temptation(s) >= 2 && at.every((a) => Math.abs(a - s.at) > 180) && s.at > 150)
    .map((s) => ({ s, w: temptation(s) }));
  const picked = [];
  for (let k = 0; k < foils && pool.length; k++) { // one from each quarter of the trip
    const lo = (r.dist * k) / foils, hi = (r.dist * (k + 1)) / foils, list = pool.filter((q) => q.s.at >= lo && q.s.at < hi && !picked.includes(q));
    const best = (list.length ? list : pool.filter((q) => !picked.includes(q))).sort((a, b) => b.w - a.w)[0];
    if (best) picked.push(best);
  }
  const more = picked.map(({ s }) => ({ type: 'carry on', at: s.at, d: s.d, answer: 'straight', place: g.name(s.d) || 'junction', lost: 0 }));
  return [...real, ...more].sort((a, b) => a.at - b.at).map((p, i) => {
    const line = g.line(p.d), end = line.at(-1), h = ((g.hIn[p.d] + 360) % 360), back = 45; // stand 45 m before the junction
    const spot = area.snapper.snap(end[0] - Math.sin((h * Math.PI) / 180) * back, end[1] - Math.cos((h * Math.PI) / 180) * back, 30) || { x: end[0], y: end[1] };
    const [lat, lon] = area.toLatLon(spot.x, spot.y);
    return { ...p, n: i + 1, lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)), heading: Math.round(h) };
  });
}

// Google's free link format. It needs no key. It opens a picture that neither
// group has seen, so the test does not favour the By Heart drawing.
export const streetView = (p) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${p.lat},${p.lon}&heading=${p.heading}&pitch=0&fov=90`;

// rows: [{ person, trip, method, answers: { n: word } }]
export function score(points, answers) {
  const got = points.map((p) => ({ ...p, given: answers[p.n], right: answers[p.n] === p.answer }));
  const done = got.every((q) => q.given !== undefined);
  return { done, perfect: done && got.every((q) => q.right), turns: got.filter((q) => q.type === 'turn' && q.right).length, turnsOf: got.filter((q) => q.type === 'turn').length, carry: got.filter((q) => q.type !== 'turn' && q.right).length, carryOf: got.filter((q) => q.type !== 'turn').length, lost: got.filter((q) => q.given !== undefined && !q.right).reduce((s, q) => s + (q.type === 'turn' ? q.lost : 3), 0) };
}

// heart, map = people out of `n` who got every point right after 24 hours.
export function decide(heart, map, n = 5) {
  if (heart < n - 1) return { act: 'change', text: 'By Heart failed its own bar. Change the lesson and test again, or stop.' };
  if (heart - map >= 2) return { act: 'keep', text: 'Keep the lesson. It beat a plain look at the map.' };
  if (map >= n - 1) return { act: 'router', text: 'The simple route did the work. Ship the router and the one-line card. Drop the 3D lesson.' };
  return { act: 'more', text: 'Not clear. Test five more people before you decide.' };
}

// How often would the rule say "keep" by luck, or miss a real effect?
export function chanceOfKeep(pHeart, pMap, n = 5) {
  const pmf = (p) => [...Array(n + 1).keys()].map((k) => choose(n, k) * p ** k * (1 - p) ** (n - k));
  const H = pmf(pHeart), M = pmf(pMap);
  let sum = 0;
  for (let h = 0; h <= n; h++) for (let m = 0; m <= n; m++) if (decide(h, m, n).act === 'keep') sum += H[h] * M[m];
  return sum;
}
const choose = (n, k) => { let r = 1; for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1); return r; };

export function toCsv(rows) {
  const head = ['person', 'trip', 'method', 'point', 'type', 'answer', 'given', 'right', 'confidence', 'learned_at', 'tested_at'];
  return [head, ...rows].map((r) => r.map((v) => (/[",\n]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''))).join(',')).join('\n') + '\n';
}
