// Study 2: are all turns equally important?
//
// For each thing to remember on a route, simulate missing it: the rider
// carries on the obvious way for `drift` metres, notices, then gets back to the
// destination by the best legal way. Reports minutes lost per missed turn.
// Usage: node scripts/risk.mjs [trips=120] [drift=400] [seed=3]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import { loadGraph, raw, readJSON, rng, median, quantile, mean, ROOT } from './lib.mjs';
import { Snapper, findRoute, snapBoth, missCost } from '../src/engine/route.js';

if (isMainThread) {
  const N = +(process.argv[2] || 120), drift = +(process.argv[3] || 400), seed = +(process.argv[4] || 3), W = 4;
  const t0 = Date.now();
  const trips = (await Promise.all([...Array(W).keys()].map((k) => new Promise((ok, bad) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { n: Math.ceil(N / W), seed: seed * 1000 + k, drift } });
    w.on('message', ok); w.on('error', bad);
  })))).flat();
  const all = trips.flatMap((t) => t.loss);
  const share = trips.filter((t) => t.loss.length > 2).map((t) => Math.max(...t.loss) / t.loss.reduce((a, b) => a + b, 0));
  const top2 = trips.filter((t) => t.loss.length > 3).map((t) => { const s = [...t.loss].sort((a, b) => b - a); return (s[0] + s[1]) / s.reduce((a, b) => a + b, 0); });
  const forgiving = all.filter((x) => x < 1).length / all.length;
  const res = {
    trips: trips.length, turns: all.length, drift,
    minutesLost: { p10: quantile(all, 0.1), median: median(all), mean: mean(all), p90: quantile(all, 0.9), max: Math.max(...all) },
    forgivingShare: forgiving, costlyShare: all.filter((x) => x > 4).length / all.length,
    worstTurnShareOfRisk: median(share), worstTwoShareOfRisk: median(top2),
    turnsPerTrip: median(trips.map((t) => t.loss.length)),
  };
  console.log(`${trips.length} trips, ${all.length} turns, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  console.log(JSON.stringify(res, null, 1));
  fs.mkdirSync(`${ROOT}/research/results`, { recursive: true });
  fs.writeFileSync(`${ROOT}/research/results/miss-cost-${drift}m-${seed}.json`, JSON.stringify(res, null, 1));
} else {
  const { n, seed, drift } = workerData;
  const g = loadGraph(), snap = new Snapper(g), pts = readJSON(raw('od_points.json')), R = rng(seed);
  const rows = [];
  while (rows.length < n) {
    const p = pts[Math.floor(R() * pts.length)], q = pts[Math.floor(R() * pts.length)];
    const D = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (D < 3500 || D > 12000) continue;
    const a = snapBoth(snap, p[0], p[1], 120), b = snapBoth(snap, q[0], q[1], 120);
    if (!a || !b) continue;
    const r = findRoute(g, a, b, { price: 60 });
    if (!r || !r.moments.length) continue;
    const loss = r.moments.map((m) => missCost(g, r, r.decisions.indexOf(m.steps[0]), drift)).filter(Boolean).map((x) => x.extraSecs / 60);
    rows.push({ loss });
  }
  parentPort.postMessage(rows);
}
