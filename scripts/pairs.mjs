// Pick two trips for the 24-hour test. They must be equally hard to remember
// and share no road. The demo trip is left out, because it is far better than
// a typical one. Usage: node scripts/pairs.mjs [seconds=30] [seed=5]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { loadArea, spot } from './area.mjs';
import { rng } from './lib.mjs';
import { snapBoth, findRoute } from '../src/engine/route.js';
import { makeGuide } from '../src/engine/guide.js';

const area = loadArea(), g = area.graph, at = (p) => snapBoth(area.snapper, p.x, p.y, 250);
const limit = isMainThread ? 0 : workerData.limit, R = rng(isMainThread ? 0 : workerData.seed);
const cells = (r) => new Set(r.pts.map(([x, y]) => `${Math.round(x / 60)},${Math.round(y / 60)}`));
const demo = cells(findRoute(g, at(spot(area, 'Sony Centre Signal')), at(spot(area, 'National College metro')), { price: 60 }));
const kinds = ['metro', 'hospital', 'park', 'college', 'stadium', 'mall', 'cinema', 'museum', 'palace', 'library', 'theatre', 'landmark', 'university', 'attraction'];
const ends = [...area.marks.all.filter((m) => m.weight > 0.8 && !/\d{2}|OYO/.test(m.name) && kinds.includes(m.kind)).map((m) => ({ x: m.x, y: m.y, name: m.name })),
  ...area.meta.signalNames.map(([x, y, name]) => ({ x, y, name })), ...area.hoods.filter((q) => q[3] === 0).map(([x, y, name]) => ({ x, y, name }))].filter(at);
const share = (a, b) => [...a].filter((k) => b.has(k)).length / Math.min(a.size, b.size);
const pool = [], t0 = Date.now();
let tried = 0;
while (Date.now() - t0 < limit) {
  const p = ends[Math.floor(R() * ends.length)], q = ends[Math.floor(R() * ends.length)], far = Math.hypot(p.x - q.x, p.y - q.y);
  if (far < 4200 || far > 8600) continue;
  tried++;
  const e = findRoute(g, at(p), at(q), { price: 60 });
  if (!e || e.count !== 5) continue;
  const f = findRoute(g, at(p), at(q)), G = makeGuide(area, e), C = cells(e);
  const clear = G.moments.filter((k) => k.place || k.sights[0]?.score > 0.3).length, miss = G.moments.map((k) => k.miss?.minutes || 0);
  if (clear < 4 || new Set(G.moments.map((k) => k.where)).size < 5 || f.count < 7 || e.secs > f.secs * 1.15 || share(C, demo) > 0.1) continue;
  pool.push({ p, q, C, clear, fast: [f.count, f.secs], easy: [e.count, e.secs, e.dist], risk: miss.reduce((a, b) => a + b, 0), worst: Math.max(...miss), bends: G.moments.filter((m) => Math.abs(m.angle) > 45).length, text: G.moments.map((k) => `${k.where}: ${k.brief}`).join(' / ') });
}
if (!isMainThread) parentPort.postMessage({ tried, pool });
else {
  const got = await Promise.all([1, 2, 3].map((k) => new Promise((ok, bad) => { const w = new Worker(new URL(import.meta.url), { workerData: { limit: +(process.argv[2] || 30) * 1000, seed: +(process.argv[3] || 5) * 10 + k } }); w.on('message', ok); w.on('error', bad); })));
  report(got.flatMap((x) => x.pool), got.reduce((n, x) => n + x.tried, 0));
}

function report(pool, tried) {
  const pairs = [];
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
    const a = pool[i], b = pool[j], near = (u, v) => Math.hypot(u.x - v.x, u.y - v.y) < 900;
    if (share(a.C, b.C) > 0.03 || near(a.p, b.q) || near(a.q, b.p) || near(a.p, b.p) || near(a.q, b.q)) continue;
    pairs.push({ a, b, score: Math.abs(a.easy[1] - b.easy[1]) / 60 + Math.abs(a.fast[0] - b.fast[0]) * 0.7 + Math.abs(a.risk - b.risk) / 3 + Math.abs(a.worst - b.worst) / 2 + Math.abs(a.bends - b.bends) + (10 - a.clear - b.clear) * 0.7 });
  }
  pairs.sort((x, y) => x.score - y.score);
  console.log(`${ends.length} ends, ${tried} trips tried, ${pool.length} usable, ${pairs.length} pairs`);
  const show = (t) => `  ${t.p.name} → ${t.q.name} | fastest ${t.fast[0]} things ${(t.fast[1] / 60).toFixed(1)} min | memory-first ${t.easy[0]} things ${(t.easy[1] / 60).toFixed(1)} min ${(t.easy[2] / 1000).toFixed(1)} km | risk ${t.risk.toFixed(1)} min, worst ${t.worst.toFixed(1)}, clear ${t.clear}\n    ${t.text}`;
  for (const { a, b, score } of pairs.slice(0, 7)) console.log(`pair, difference ${score.toFixed(2)}\n${show(a)}\n${show(b)}`);
}
