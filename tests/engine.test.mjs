import test from 'node:test';
import assert from 'node:assert/strict';
import { loadArea, spot } from '../scripts/area.mjs';
import { rng } from '../scripts/lib.mjs';
import { ONEWAY, BRIDGE } from '../src/engine/graph.js';
import { findRoute, snapBoth, reach, missCost, saveRoute, openRoute } from '../src/engine/route.js';
import { makeGuide } from '../src/engine/guide.js';
import { best, pick, options, lesson, decoys, costliest, verdict } from '../src/engine/plan.js';
import { Memory, COLD } from '../src/engine/memory.js';
import { territory, hoodGoals } from '../src/engine/city.js';
import { tiny } from './tiny.mjs';

const area = loadArea(), g = area.graph;
const at = (p) => snapBoth(area.snapper, p.x, p.y, 250), A = spot(area, 'Sony Centre Signal'), B = spot(area, 'National College metro');
const fast = findRoute(g, at(A), at(B)), easy = findRoute(g, at(A), at(B), { price: 60 }), guide = makeGuide(area, easy);
const shelf = () => ({ m: {}, getItem(k) { return this.m[k] ?? null; }, setItem(k, v) { this.m[k] = v; } });
const HOUR = 3600e3;

// --- the memory model on small drawings
const ride = (streets, from = 0) => { const G = tiny(streets); return { G, J: G.junction(from) }; };
const S = { pts: [[0, -200], [0, 0]] };

test('going straight over a small side street costs nothing', () => {
  const { J } = ride([S, { pts: [[0, 0], [0, 200]] }, { pts: [[0, 0], [150, 0]], cls: 6 }]);
  assert.equal(J.exits.find((x) => Math.abs(x.angle) < 5).mem, 0);
  assert.ok(J.exits.find((x) => x.angle > 80).mem >= 1);
});
test('at a T-junction both ways must be remembered', () => {
  const { J } = ride([S, { pts: [[0, 0], [200, 0]] }, { pts: [[0, 0], [-200, 0]] }]);
  assert.equal(J.def, null);
  for (const x of J.exits.filter((q) => !q.uturn)) assert.ok(x.mem >= 0.7, `${x.angle}: ${x.mem}`);
});
test('a road that only bends costs nothing', () => {
  const { J } = ride([S, { pts: [[0, 0], [200, 0]] }]);
  assert.equal(J.exits.filter((q) => !q.uturn)[0].mem, 0);
});
test('an even fork costs something on both sides', () => {
  const { J } = ride([S, { pts: [[0, 0], [60, 190]] }, { pts: [[0, 0], [-60, 190]] }]);
  const costs = J.exits.filter((q) => !q.uturn).map((x) => x.mem);
  assert.ok(Math.min(...costs) >= 0.4, String(costs));
});
test('flyover or below is a decision even when both go straight', () => {
  const { J } = ride([S, { pts: [[0, 0], [2, 200]], flags: BRIDGE | ONEWAY }, { pts: [[0, 0], [-14, 200]], flags: ONEWAY }, { pts: [[0, 0], [100, 0]], cls: 6 }]);
  const kinds = J.exits.filter((x) => Math.abs(x.angle) < 20).map((x) => x.kind).sort();
  assert.deepEqual(kinds, ['below', 'flyover']);
});
test('a one-way street against you is not a choice', () => {
  const { J } = ride([S, { pts: [[0, 200], [0, 0]], flags: ONEWAY }, { pts: [[0, 0], [200, 0]] }]);
  assert.ok(!J.exits.some((x) => Math.abs(x.angle) < 10));
});

// --- real streets
test('the demo trip: 9 things on the fastest way, 4 on the easy way, under 2 minutes apart', () => {
  assert.equal(fast.count, 9); assert.equal(easy.count, 4);
  assert.ok(easy.secs - fast.secs > 0 && easy.secs - fast.secs < 120);
  assert.equal(guide.sentence, 'Second ramp left. Flyover: up. Circle: right. Left.');
});
test('every move is legal: direction, turn bans, and no gaps in the line', () => {
  const R = rng(11), goals = hoodGoals(area);
  let moves = 0;
  for (let i = 0; i < 40; i++) {
    const p = goals[Math.floor(R() * goals.length)], q = goals[Math.floor(R() * goals.length)], r = p !== q && findRoute(g, p.at, q.at, { price: i % 2 ? 60 : 0 });
    if (!r) continue;
    const all = r.path.flatMap((d, k) => [d, ...(r.steps[k]?.exit.via || [])]);
    all.forEach((d, k) => {
      assert.ok(!(d & 1 && g.edgeFlags[d >> 1] & ONEWAY), 'against a one-way street');
      if (!k) return;
      moves++;
      assert.equal(g.to(all[k - 1]), g.from(d), 'pieces join');
      assert.ok(!g.banned.has((all[k - 1] >> 1) * g.E + (d >> 1)), 'banned turn');
    });
    for (let k = 1; k < r.pts.length; k++) assert.ok(Math.hypot(r.pts[k][0] - r.pts[k - 1][0], r.pts[k][1] - r.pts[k - 1][1]) < 700);
  }
  assert.ok(moves > 1000);
});
test('route length equals the distance on the globe', () => {
  const rad = Math.PI / 180, hav = (a, b) => { const s = Math.sin(((b[0] - a[0]) * rad) / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(((b[1] - a[1]) * rad) / 2) ** 2; return 2 * 6371008.8 * Math.asin(Math.sqrt(s)); };
  for (const r of [fast, easy]) {
    const ll = r.pts.map(([x, y]) => area.toLatLon(x, y)), L = ll.slice(1).reduce((s, p, i) => s + hav(ll[i], p), 0);
    assert.ok(Math.abs(L / r.dist - 1) < 0.006, `${L} vs ${r.dist}`);
  }
});
test('a higher price never buys more things to remember, and never saves time', () => {
  let mem = Infinity, secs = 0;
  for (const price of [0, 15, 30, 60, 120, 300]) { const r = findRoute(g, at(A), at(B), { price }); assert.ok(r.mem <= mem + 1e-6); assert.ok(r.secs >= secs - 1e-6); mem = r.mem; secs = r.secs; }
});
test('the search is exact: one-to-one and one-to-all agree', () => {
  // reach() counts to the far end of the last street, findRoute() to the door.
  const rows = reach(g, at(A), hoodGoals(area).filter((_, i) => i % 9 === 0), { price: 60 });
  for (const r of rows) {
    const one = findRoute(g, at(A), r.goal.at, { price: 60 }), cost = one.secs + 60 * one.mem;
    const street = Math.max(...r.goal.at.map((q) => g.edgeLen[q.edge] / g.speed[g.edgeClass[q.edge]]));
    // Lengths are stored in whole centimetres, so allow a few centimetres.
    assert.ok(cost <= r.cost + 0.05 && cost >= r.cost - street - 0.05, `${r.goal.name}: ${cost} vs ${r.cost}, last street ${street}`);
    assert.ok(Math.abs(r.moves.length - one.decisions.length) <= 1, r.goal.name);
  }
});
test('options hold only honest trades: fewer things always costs more time', () => {
  const o = options(g, at(A), at(B));
  for (let i = 1; i < o.length; i++) { assert.ok(o[i].count < o[i - 1].count); assert.ok(o[i].secs > o[i - 1].secs); }
  assert.equal(pick(o).count, 4);
  assert.deepEqual(best([{ count: 5, secs: 100 }, { count: 4, secs: 90 }, { count: 6, secs: 95 }]).map((r) => r.count), [4]);
});

// --- missing a turn
test('missing the Domlur ramp is costly and has an alarm; missing the flyover is not', () => {
  const [ramp, fly] = guide.moments;
  assert.ok(ramp.miss.minutes > 5); assert.match(ramp.miss.alarm.text, /Old Airport Road/); assert.equal(ramp.traps.length, 1);
  assert.ok(fly.miss.minutes < 1); assert.equal(costliest(guide), ramp);
});
test('a missed turn never saves time by the model, and the way back is a real route', () => {
  easy.decisions.forEach((_, k) => { const m = missCost(g, easy, k); assert.ok(m.extraSecs >= 0); assert.ok(m.back.path.length > 0); });
});
test('the lesson watches, misses, asks and writes, in that order', () => {
  assert.deepEqual(lesson(guide).map((s) => s.type).join(' '), 'watch watch watch watch miss ask ask ask ask write');
  const d = decoys(guide, 2, rng(1)); assert.equal(d.length, 2); for (const w of d) assert.ok(!guide.moments.some((m) => m.short === w));
});

// --- what the person knows
test('practice alone is not knowledge: only a cold check puts a turn in ink', () => {
  let now = 1e12; const m = new Memory(area, shelf(), () => now), s = guide.moments[2].steps[0];
  m.answer(guide.moments[2], true); assert.equal(m.known(0, s.exit.d, s.d), 0); assert.equal(m.inked.length, 0);
  now += COLD; m.answer(guide.moments[2], true, { cold: true }); assert.equal(m.known(0, s.exit.d, s.d), 1);
  now += HOUR; m.answer(guide.moments[2], false, { cold: true }); assert.equal(m.known(0, s.exit.d, s.d), 0);
});
test('knowledge survives a reload, and a known trip becomes free', () => {
  let now = 1e12; const disk = shelf(), m = new Memory(area, disk, () => now);
  for (const q of guide.moments) { m.answer(q, true); } now += COLD; for (const q of guide.moments) m.answer(q, true, { cold: true });
  const n = new Memory(area, disk, () => now); assert.equal(n.inked.length, 4);
  const r = findRoute(g, at(A), at(B), { price: 60, known: n.knower });
  assert.ok(r.moments.every((q) => q.steps.every((s) => n.known(0, s.exit.d, s.d) === 1)));
});
test('every turn in the area can be learned and found again, also on a map with other numbers', () => {
  const R = rng(8), goals = hoodGoals(area), turns = new Map();
  for (let i = 0; i < 5; i++) for (const k of territory(area, goals[Math.floor(R() * goals.length)].at, () => 0).keys) turns.set(`${k.from}>${k.exit}`, k);
  const all = [...turns.values()], disk = shelf(), m = new Memory(area, disk, () => 1e12);
  assert.ok(all.length > 500);
  m.save = () => true; for (const k of all) { const q = { steps: [{ d: k.from, exit: { d: k.exit } }], where: '', short: '' }; m.answer(q, true, { cold: true }); }
  for (const k of all) assert.equal(m.known(0, k.exit, k.from), 1, `${k.from}>${k.exit}`);
  for (const q of m.moves) { q.map = 'older map'; q.in = q.out = -1; }
  delete m.save; m.save(); const n = new Memory(area, disk, () => 1e12), found = all.filter((k) => n.known(0, k.exit, k.from) === 1).length;
  assert.ok(found / all.length > 0.99, `${found} of ${all.length}`);
});
test('flyover and "stay below" at one junction are two separate things', () => {
  const m = new Memory(area, shelf(), () => 1e12), s = guide.moments[1].steps[0], below = s.J.exits.find((x) => x !== s.exit && x.kind === 'below');
  assert.ok(below); m.answer(guide.moments[1], true, { cold: true }); assert.equal(m.known(0, s.exit.d, s.d), 1); assert.equal(m.known(0, below.d, s.d), 0);
});
test('the same turn from another side counts half', () => {
  let now = 1e12; const m = new Memory(area, shelf(), () => now), q = guide.moments[2], s = q.steps[0];
  m.answer(q, true); now += COLD; m.answer(q, true, { cold: true });
  const other = [...Array(2 * g.E).keys()].find((d) => d !== s.d && g.legal(d) && g.cluster(g.to(d)) === s.J.cluster && g.junction(d).exits.some((x) => x.d === s.exit.d) && Math.abs(((g.hIn[d] - g.hIn[s.d] + 540) % 360) - 180) > 60);
  assert.ok(other !== undefined); assert.equal(m.known(0, s.exit.d, other), 0.5);
});
test('learning the demo trip opens more of the city', () => {
  let now = 1e12; const m = new Memory(area, shelf(), () => now), before = territory(area, at(A), m.knower);
  for (const q of guide.moments) m.answer(q, true); now += COLD; for (const q of guide.moments) m.answer(q, true, { cold: true });
  const after = territory(area, at(A), m.knower);
  assert.equal(before.within(1), 4); assert.equal(after.within(1), 13);
  for (const k of [0, 1, 2, 3]) assert.ok(after.within(k) >= before.within(k));
  assert.equal(before.keys[0].hoods.length, 67);
});
test('painting an area makes its junctions known', () => {
  const m = new Memory(area, shelf()); assert.ok(m.paint(A.x, A.y, 500) > 50); assert.ok(m.painted(A.x, A.y));
  m.savePaint(); assert.ok(m.paint(A.x, A.y, 500, false) > 50); assert.ok(!m.painted(A.x, A.y));
});
test('a learned route opens again exactly as it was, also when the best route has changed', () => {
  const s = JSON.parse(JSON.stringify(saveRoute(g, easy))), r = openRoute(g, s);
  assert.deepEqual(r.path, easy.path); assert.equal(r.count, 4); assert.ok(Math.abs(r.secs - easy.secs) < 0.5);
  assert.equal(makeGuide(area, r).sentence, guide.sentence);
  assert.equal(openRoute(g, { ...s, map: 'older map' }), null); assert.equal(openRoute(g, undefined), null); assert.equal(openRoute(g, { ...s, path: [1, 2, 3] }), null);
  assert.ok(JSON.stringify(s).length < 3000);
});
test('a corrected landmark name is used everywhere, and a landmark that is gone is never used', () => {
  const disk = shelf(), m = new Memory(area, disk), k = 3, mark = guide.moments[k].sights[0].mark, map = mark.name;
  assert.equal(guide.moments[k].where, 'Fort High School');
  m.rename(mark, 'Kote High School'); assert.equal(makeGuide(area, easy).moments[k].where, 'Kote High School'); assert.equal(spot(area, 'kote high').name, 'Kote High School');
  new Memory(area, disk); assert.equal(mark.name, 'Kote High School'); // after a reload
  m.setGone(mark); const again = makeGuide(area, easy); assert.ok(!again.moments.some((q) => q.where === map || q.sights.some((s) => s.mark === mark) || q.miss?.alarm?.mark === mark));
  m.wipe(); assert.equal(mark.name, map); assert.equal(makeGuide(area, easy).moments[k].where, 'Fort High School');
});
test('a real ride counts: good turns go up, a missed one goes back to pencil', () => {
  const m = new Memory(area, shelf(), () => 1e12); m.learned({ id: 't', from: A, to: B, sentence: guide.sentence, route: saveRoute(g, easy) }, 0);
  m.rode('t', guide.moments, [2]); assert.equal(m.inked.length, 3); assert.deepEqual(m.rides, { count: 1, turns: 4, missed: 1 }); assert.equal(m.data.rides[0].missed[0], 'KH Circle'); assert.ok(m.trip('t').rode);
});
test('damaged saved data does not break the app', () => {
  const disk = shelf(); disk.m['by-heart-1'] = '{oops'; assert.equal(new Memory(area, disk).moves.length, 0);
});
test('the go rule is strict and fixed', () => {
  assert.equal(verdict({ wrong: 0, cold: true }), 'go');
  assert.equal(verdict({ wrong: 0, cold: false }), 'too soon');
  assert.equal(verdict({ wrong: 1, cold: true }), 'take the phone');
  assert.equal(verdict({ wrong: 2, cold: false }), 'not yet');
});
