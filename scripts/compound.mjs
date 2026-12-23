// Does knowledge add up? A model person starts at one home and learns one trip
// after another to random neighbourhoods. Compare two ways to choose routes:
//   easy    = the memory-first route, which also prefers turns that are known
//   fastest = the ordinary fastest route
//   key     = no trips at all: learn the single turn that is on the way to the
//             most neighbourhoods, then the next one, and so on
// The person is perfect: every turn on a trip is kept. So this shows what the
// street network allows, not what people do.
// Usage: node scripts/compound.mjs [homes=12] [trips=20] [seed=3]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { writeFileSync } from 'node:fs';
import { loadArea } from './area.mjs';
import { rng } from './lib.mjs';
import { findRoute, reach } from '../src/engine/route.js';
import { makeGuide } from '../src/engine/guide.js';
import { hoodGoals, territory } from '../src/engine/city.js';
import { fresh } from '../src/engine/plan.js';
import { Memory, COLD } from '../src/engine/memory.js';

const [homes, trips, seed] = [2, 3, 4].map((i, k) => Number(process.argv[i] || [12, 20, 3][k]));
if (isMainThread) {
  const t0 = Date.now(), W = 3;
  const runs = (await Promise.all([...Array(W).keys()].map((w) => new Promise((ok, no) => { const q = new Worker(new URL(import.meta.url), { workerData: { homes, trips, seed, w, W }, argv: process.argv.slice(2) }); q.on('message', ok); q.on('error', no); })))).flat();
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, out = { homes: runs.length, trips, neighbourhoods: runs[0].total };
  for (const way of ['easy', 'fastest']) {
    out[way] = { newThingsPerTrip: [], openWithNothingNew: [], openWithOneNew: [], minutes: Number(mean(runs.map((r) => mean(r[way].mins))).toFixed(1)), thingsLearnedInAll: Number(mean(runs.map((r) => r[way].learned)).toFixed(1)) };
    for (let i = 0; i < trips; i++) out[way].newThingsPerTrip.push(Number(mean(runs.map((r) => r[way].fresh[i])).toFixed(2)));
    for (let i = 0; i <= trips; i += 5) { out[way].openWithNothingNew.push(Math.round(mean(runs.map((r) => r[way].open0[i / 5])))); out[way].openWithOneNew.push(Math.round(mean(runs.map((r) => r[way].open1[i / 5])))); }
  }
  // The same number of things learned, but chosen as key turns.
  out.key = { afterTurns: runs[0].key.map((q) => q.n), openWithNothingNew: runs[0].key.map((_, i) => Math.round(mean(runs.map((r) => r.key[i].open0)))), openWithOneNew: runs[0].key.map((_, i) => Math.round(mean(runs.map((r) => r.key[i].open1)))) };
  writeFileSync(new URL(`../research/results/compound-${homes}-${trips}-${seed}.json`, import.meta.url), JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out)); console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`);
} else {
  const { w, W } = workerData, area = loadArea(), g = area.graph, goals = hoodGoals(area).filter((q) => q.at), runs = [];
  for (let h = w; h < homes; h += W) {
    const R = rng(seed * 1000 + h), home = goals[Math.floor(R() * goals.length)], far = goals.filter((q) => Math.hypot(q.x - home.x, q.y - home.y) > 2500);
    const plan = [...Array(trips)].map(() => far[Math.floor(R() * far.length)]), run = { total: goals.length };
    for (const way of ['easy', 'fastest']) {
      let now = 1e12; const mem = new Memory(area, null, () => now), price = way === 'easy' ? 60 : 0, r = run[way] = { fresh: [], open0: [], open1: [], mins: [], learned: 0 };
      const open = () => { const rows = reach(g, home.at, goals, { price, known: mem.knower }).filter((q) => q.moves); r.open0.push(rows.filter((q) => q.fresh === 0).length); r.open1.push(rows.filter((q) => q.fresh <= 1).length); };
      open();
      plan.forEach((to, i) => {
        const route = findRoute(g, home.at, to.at, { price, known: mem.knower });
        if (!route) { r.fresh.push(0); return; }
        const n = fresh(route, mem.knower); r.fresh.push(n); r.mins.push(route.secs / 60); r.learned += n;
        const G = makeGuide(area, route); now += COLD; for (const m of G.moments) mem.answer(m, true, { cold: true });
        if ((i + 1) % 5 === 0) open();
      });
    }
    // Key turns, one at a time.
    const mem = new Memory(area, null, () => 1e12); run.key = [];
    for (let n = 0; n <= 60; n++) {
      const t = territory(area, home.at, mem.knower); if (n % 10 === 0) run.key.push({ n, open0: t.within(0), open1: t.within(1) });
      const k = t.keys[0]; if (k) mem.answer({ steps: [{ d: k.from, exit: { d: k.exit } }], where: '', short: '' }, true, { cold: true });
    }
    runs.push(run);
  }
  parentPort.postMessage(runs);
}
