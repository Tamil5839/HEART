// How good is the rule of the five-person test? Invent a truth, run the test
// thousands of times on invented people, and count what the rule says. This is
// a model. It says nothing about real people. Usage: node scripts/rule.mjs
import fs from 'node:fs';
import { rng, ROOT } from './lib.mjs';
import { PEOPLE, decide } from '../src/engine/trial.js';

const TESTS = 20000, TURNS = 5, CARRY = 4, R = rng(11), people10 = PEOPLE.filter((p) => !p.trial);
const normal = (sd) => sd * Math.sqrt(-2 * Math.log(1 - R())) * Math.cos(2 * Math.PI * R());
const yes = (x) => 1 / (1 + Math.exp(-x));
// The value on the logit scale that gives this share of right answers on average.
function level(share, sd) {
  const z = [...Array(801).keys()].map((i) => (i - 400) / 100), w = z.map((v) => Math.exp((-v * v) / 2)), W = w.reduce((a, b) => a + b);
  let lo = -9, hi = 9;
  for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2, got = z.reduce((t, v, i) => t + w[i] * yes(m + sd * v), 0) / W; if (got < share) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
// people, points: how much people and pictures differ. trip: how much harder trip B is.
function run([heartTurn, heartCarry, mapTurn, mapCarry], { people = 1, points = 0.8, trip = 0 } = {}) {
  const sd = Math.hypot(people, points), L = { heart: [level(heartTurn, sd), level(heartCarry, sd)], map: [level(mapTurn, sd), level(mapCarry, sd)] };
  const first = {}, last = {}; let asked = 0;
  for (let t = 0; t < TESTS; t++) {
    const hard = Object.fromEntries(['A', 'B'].map((id) => [id, [...Array(TURNS + CARRY)].map(() => normal(points) + (id === 'B' ? trip : 0))]));
    const one = ({ plan }) => { const able = normal(people); return Object.fromEntries(plan.map(([id, how]) => [how, { of: TURNS + CARRY, right: hard[id].filter((h, i) => R() < yes(L[how][i < TURNS ? 0 : 1] + able - h)).length }])); };
    const pairs = people10.slice(0, 5).map(one); let d = decide(pairs); first[d.act] = (first[d.act] || 0) + 1; asked += 5;
    if (d.act === 'more') { d = decide([...pairs, ...people10.slice(5).map(one)]); asked += 5; }
    last[d.act] = (last[d.act] || 0) + 1;
  }
  const pc = (v = 0) => Math.round((100 * v) / TESTS);
  return { lessonIsBetter: pc((last.keep || 0) + (last.improve || 0)), fiveMore: pc(first.more), ...Object.fromEntries(['keep', 'improve', 'router', 'stop'].map((k) => [k, pc(last[k])])), people: Number((asked / TESTS).toFixed(1)) };
}
const truths = { // share of right answers after 24 hours: turns and "carry on" with By Heart, then with the map
  'equal, weak memory: 60 % of turns': [0.60, 0.85, 0.60, 0.85], 'equal, middle: 75 %': [0.75, 0.90, 0.75, 0.90], 'equal, strong memory: 90 %': [0.90, 0.95, 0.90, 0.95], 'worse: 60 against 75 %': [0.60, 0.85, 0.75, 0.90],
  'small gain: 80 against 70 %': [0.80, 0.90, 0.70, 0.88], 'clear gain: 85 against 65 %': [0.85, 0.93, 0.65, 0.85], 'big gain: 92 against 60 %': [0.92, 0.96, 0.60, 0.85], 'huge gain: 97 against 50 %': [0.97, 0.98, 0.50, 0.80],
};
const worlds = { usual: {}, 'people differ more': { people: 1.6 }, 'pictures differ more': { points: 1.4 }, 'trip B is harder': { trip: 0.8 } };
const out = Object.fromEntries(Object.entries(worlds).map(([w, o]) => [w, Object.fromEntries(Object.entries(truths).map(([n, t]) => [n, run(t, o)]))]));
for (const [w, rows] of Object.entries(out)) { console.log(`\n${w}`); for (const [n, r] of Object.entries(rows)) console.log(`  ${n.padEnd(36)} says "better" ${String(r.lessonIsBetter).padStart(3)} %   (keep ${r.keep}, improve ${r.improve})   only the route ${r.router}   stop ${r.stop}   | five more people needed in ${r.fiveMore} %`); }
fs.writeFileSync(`${ROOT}/research/results/rule.json`, `${JSON.stringify(out, null, 1)}\n`);
