// The five-person, 24-hour test: who does what, what is asked, and the rule
// that decides. The rule is fixed here, before there is any data.

import { norm180, pointAt } from './graph.js';

// Two typical trips, matched by scripts/pairs.mjs: 5 things each, no shared road.
export const TRIPS = {
  A: { from: 'MN Krishna Rao Park', to: 'Sullivan Police Grounds', areas: ['Basavanagudi', 'Richmond Town'] },
  B: { from: 'Shivajinagar', to: 'Sony Centre Signal', areas: ['Shivajinagar', 'Indiranagar'] },
};

// Each person learns one trip each way. Over ten people, By Heart is five times
// on each trip and five times first, so neither a harder trip nor a tired second
// try can favour it. (Trip A comes first six times: with ten people all three
// cannot be even, and this one does not touch the comparison.) P0 is the person
// who runs the test and does not count. P6 to P10 are only needed if five people
// give no clear answer.
const A = ['A', 'heart'], B = ['B', 'heart'], a = ['A', 'map'], b = ['B', 'map'];
export const PEOPLE = [[A, b], [A, b], [b, A], [B, a], [a, B], [A, b], [B, a], [a, B], [A, b], [b, A], [a, B]]
  .map((plan, i) => ({ id: `P${i}`, plan, trial: i === 0, later: i > 5 }));

export const word = (angle, kind) => (kind === 'flyover' ? 'up' : kind === 'below' ? 'below' : Math.abs(angle) > 150 ? 'back' : angle < -28 ? 'left' : angle > 28 ? 'right' : 'straight');

// Test points in riding order: every decision, and as many places where the
// right answer is "carry on". Without those, "always turn" would score well.
export function testPoints(area, guide, foils = 4) {
  const g = area.graph, r = guide.route, at = guide.moments.map((m) => m.at);
  const real = guide.moments.map((m) => ({ type: 'turn', step: m.steps[0], answer: word(m.angle, m.kind), place: m.where }));
  const temptation = (s) => Math.max(0, ...s.J.exits.filter((x) => x !== s.exit && !x.uturn && Math.abs(norm180(x.angle - s.exit.angle)) > 30).map((x) => 6 - x.rank));
  const pool = r.steps.filter((s) => s.exit.mem < 0.4 && Math.abs(s.exit.angle) < 25 && temptation(s) >= 2 && at.every((p) => Math.abs(p - s.at) > 180) && s.at > 150)
    .map((s) => ({ s, w: temptation(s) }));
  const picked = [];
  for (let k = 0; k < foils && pool.length; k++) { // one from each quarter of the trip
    const lo = (r.dist * k) / foils, hi = (r.dist * (k + 1)) / foils, list = pool.filter((q) => q.s.at >= lo && q.s.at < hi && !picked.includes(q));
    const best = (list.length ? list : pool.filter((q) => !picked.includes(q))).sort((p, q) => q.w - p.w)[0];
    if (best) picked.push(best);
  }
  const more = picked.map(({ s }) => ({ type: 'carry on', step: s, answer: 'straight', place: g.name(s.d) || 'junction' }));
  return [...real, ...more].sort((p, q) => p.step.at - q.step.at).map(({ step, ...p }, i) => ({ ...p, n: i + 1, at: step.at, road: g.name(step.d), up: g.edgeLevel[step.d >> 1] > 0, ...stand(area, r, step) }));
}

// Where the picture is taken: on the road that you ride, 45 m before the
// junction, but never before the junction that comes earlier.
function stand(area, r, step) {
  const g = area.graph; let k = r.steps.indexOf(step);
  while (k > 0 && r.steps[k].at - r.steps[k - 1].at < 20) k--; // a wide junction is one junction
  const S = r.steps[k], back = Math.min(45, (S.at - (r.steps[k - 1]?.at ?? 0)) * 0.8);
  const line = r.path.slice(Math.max(0, S.i - 12), S.i + 1).reverse().flatMap((d) => [...g.line(d)].reverse());
  const [x, y] = pointAt(line, back), [ex, ey] = line[0], [lat, lon] = area.toLatLon(x, y);
  return { lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)), heading: Math.round((Math.atan2(ex - x, ey - y) * 180) / Math.PI + 360) % 360 };
}

// Google's free link format. It needs no key. It opens a picture that neither
// group has seen, so the test does not favour the By Heart drawing.
export const streetView = (p) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${p.lat},${p.lon}&heading=${p.heading}&pitch=0&fov=90`;

// After the check of the pictures: a point can be left out for everybody, or
// get another link. pictures: { A1: 'good' | 'out' | 'https://...' }
export const usable = (points, pictures, trip) => points.filter((p) => pictures[trip + p.n] !== 'out').map((p) => ({ ...p, link: /^https:/.test(pictures[trip + p.n]) ? pictures[trip + p.n] : streetView(p) }));

// answers: { n: word }
export function score(points, answers = {}) {
  const right = (p) => answers[p.n] === p.answer, turns = points.filter((p) => p.type === 'turn');
  return { of: points.length, given: points.filter((p) => answers[p.n] !== undefined).length, right: points.filter(right).length, turns: turns.filter(right).length, turnsOf: turns.length };
}

// The rule. Two questions, and each person is compared only with themselves:
// 1. Is the lesson better than a map? More right answers for most people, and
//    enough of them. Between a clear yes and a clear no: five more people.
// 2. Is it good enough to leave the phone in the bag? One wrong turn is enough
//    to get lost, so only "all right" counts.
// What this rule can see and what it cannot: node scripts/rule.mjs
export const RULE = { hours: [20, 28], five: { people: 4, answers: 5, stop: 1 }, ten: { people: 7, answers: 10 }, pass: 0.8 };
// Half an hour is allowed on both sides: the second trip follows the first one.
export const outside = (hours) => hours < RULE.hours[0] - 0.5 || hours > RULE.hours[1] + 0.5;

// pairs: [{ heart: score, map: score }], one for each of 5 or 10 people.
export function decide(pairs) {
  const n = pairs.length, need = n > 5 ? RULE.ten : RULE.five, nine = (s) => (s.right / s.of) * 9; // so that a point that was left out changes nothing
  const count = (f) => pairs.filter(f).length, sum = (f) => pairs.reduce((t, p) => t + f(p), 0), all = (s) => s.right === s.of;
  const more = count((p) => nine(p.heart) > nine(p.map) + 1e-6), gain = Math.round(sum((p) => nine(p.heart) - nine(p.map)) * 100) / 100;
  const heart = count((p) => all(p.heart)), map = count((p) => all(p.map)), enough = (k) => k >= RULE.pass * n;
  const better = more >= need.people && gain >= need.answers, open = n <= 5 && gain > need.stop;
  const act = better ? (enough(heart) ? 'keep' : 'improve') : enough(map) ? 'router' : open ? 'more' : enough(heart) ? 'router' : 'stop';
  return { act, n, more, gain, heart, map, text: {
    keep: 'Keep the lesson. It works better than a map, and it is good enough to try on the road.',
    improve: 'The lesson works better than a map, but it is not good enough yet. Improve the turns that people missed and test again.',
    router: 'The simple route does the work. Keep the slider and the one line. Drop the 3D lesson.',
    more: 'Not clear. Test five more people before you decide.',
    stop: 'The lesson did not help enough. Change it, or stop.',
  }[act] };
}

export function toCsv(rows) {
  return rows.map((r) => r.map((v) => (/[",\n\r]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''))).join(',')).join('\r\n') + '\r\n';
}
