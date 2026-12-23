// Study 1: in Bengaluru, what does an easy-to-remember route cost?
//
// Picks random pairs of real places, finds the ordinary fastest route, then
// finds routes that trade seconds for fewer things to remember.
// Usage: node scripts/study.mjs [pairs=400] [speeds=busy|free] [seed=7]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import { loadGraph, raw, readJSON, rng, median, quantile, mean, ROOT } from './lib.mjs';
import { SPEED_FREE, SPEED_BUSY } from '../src/engine/graph.js';
import { Snapper, findRoute, snapBoth } from '../src/engine/route.js';

export const PRICES = [0, 20, 40, 60, 90, 120, 240];

if (isMainThread) {
  const N = +(process.argv[2] || 400), speeds = process.argv[3] || 'busy', seed = +(process.argv[4] || 7);
  const W = 4, t0 = Date.now();
  const parts = await Promise.all([...Array(W).keys()].map((k) => new Promise((ok, bad) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { n: Math.ceil(N / W), seed: seed * 1000 + k, speeds } });
    w.on('message', ok); w.on('error', bad);
  })));
  const rows = parts.flat();
  const fast = rows.map((r) => r.routes[0]);
  console.log(`${rows.length} random trips, ${speeds} speeds, seed ${seed}, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  console.log(`fastest route: median ${median(fast.map((f) => f.km)).toFixed(1)} km, ${median(fast.map((f) => f.min)).toFixed(0)} min, ${median(fast.map((f) => f.kmh)).toFixed(1)} km/h, ${median(fast.map((f) => f.n))} things to remember (p25 ${quantile(fast.map((f) => f.n), 0.25)}, p75 ${quantile(fast.map((f) => f.n), 0.75)}), ${median(fast.map((f) => f.junctions))} junctions passed`);
  // For each time budget, take the route with the fewest things to remember.
  const out = [];
  for (const cap of [0.02, 0.05, 0.1, 0.15, 0.2, 0.3]) {
    const best = rows.map((r) => {
      const f = r.routes[0];
      const ok = r.routes.filter((x) => x.min <= f.min * (1 + cap) + 1e-9);
      return ok.reduce((a, b) => (b.n < a.n || (b.n === a.n && b.min < a.min) ? b : a));
    });
    const line = {
      cap, median: median(best.map((b) => b.n)), mean: +mean(best.map((b) => b.n)).toFixed(2),
      removed: +(1 - mean(best.map((b) => b.n)) / mean(fast.map((b) => b.n))).toFixed(3),
      extraMinMedian: +median(best.map((b, i) => b.min - fast[i].min)).toFixed(2),
      extraMinMean: +mean(best.map((b, i) => b.min - fast[i].min)).toFixed(2),
      extraKmMedian: +median(best.map((b, i) => b.km - fast[i].km)).toFixed(2),
      extraKmMean: +mean(best.map((b, i) => b.km - fast[i].km)).toFixed(2),
      fits5: +(best.filter((b) => b.n <= 5).length / rows.length).toFixed(3),
      fits4: +(best.filter((b) => b.n <= 4).length / rows.length).toFixed(3),
      halved: +(best.filter((b, i) => b.n <= fast[i].n / 2).length / rows.length).toFixed(3),
    };
    out.push(line);
    console.log(`allow +${(cap * 100).toFixed(0)}% time: median ${line.median} things (mean ${line.mean}, -${(line.removed * 100).toFixed(0)}%), extra ${line.extraMinMedian} min median / ${line.extraMinMean} mean, ${line.extraKmMedian} km median / ${line.extraKmMean} mean; fits in 5: ${(line.fits5 * 100).toFixed(0)}%  halved: ${(line.halved * 100).toFixed(0)}%`);
  }
  const base5 = fast.filter((b) => b.n <= 5).length / rows.length;
  console.log(`fastest routes that already fit in 5 things: ${(base5 * 100).toFixed(0)}%`);
  fs.mkdirSync(`${ROOT}/research/results`, { recursive: true });
  fs.writeFileSync(`${ROOT}/research/results/simplicity-${speeds}-${seed}.json`, JSON.stringify({
    trips: rows.length, speeds, seed, prices: PRICES,
    fastest: { km: median(fast.map((f) => f.km)), min: median(fast.map((f) => f.min)), kmh: median(fast.map((f) => f.kmh)), junctions: median(fast.map((f) => f.junctions)), things: median(fast.map((f) => f.n)), meanThings: mean(fast.map((f) => f.n)), fits5: base5 },
    budgets: out,
  }, null, 1));
} else {
  const { n, seed, speeds } = workerData;
  const g = loadGraph();
  g.setSpeeds(speeds === 'free' ? SPEED_FREE : SPEED_BUSY);
  g.cache.fill(undefined);
  const snap = new Snapper(g), pts = readJSON(raw('od_points.json')), R = rng(seed);
  const [w, s, e, nn] = g.meta.bbox;
  const inside = ([x, y]) => x > (w + 0.01 - g.meta.lon0) * g.meta.mx && x < (e - 0.01 - g.meta.lon0) * g.meta.mx
    && y > (s + 0.01 - g.meta.lat0) * g.meta.my && y < (nn - 0.01 - g.meta.lat0) * g.meta.my;
  const pool = pts.filter(inside), rows = [];
  while (rows.length < n) {
    const p = pool[Math.floor(R() * pool.length)], q = pool[Math.floor(R() * pool.length)];
    const D = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (D < 3500 || D > 12000) continue;
    const a = snapBoth(snap, p[0], p[1], 120), b = snapBoth(snap, q[0], q[1], 120);
    if (!a || !b) continue;
    const routes = [];
    for (const price of PRICES) {
      const r = findRoute(g, a, b, { price });
      if (!r) break;
      routes.push({ price, min: r.secs / 60, km: r.dist / 1000, n: r.count, mem: r.mem, kmh: r.dist / r.secs * 3.6, junctions: r.steps.filter((t) => t.J.exits.length > 1).length });
    }
    if (routes.length === PRICES.length) rows.push({ from: p[2], to: q[2], routes });
  }
  parentPort.postMessage(rows);
}
