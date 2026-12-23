// Write down what the app claims about its routes, so that pipeline/audit.py
// can check it against the raw map and against sources that are not this map.
// Usage: node scripts/audit.mjs   (then: python pipeline/audit.py)
import { mkdirSync, writeFileSync } from 'node:fs';
import { loadArea, spot } from './area.mjs';
import { snapBoth, findRoute } from '../src/engine/route.js';
import { makeGuide } from '../src/engine/guide.js';
import { TRIPS } from '../src/engine/trial.js';
import { rng } from './lib.mjs';

const area = loadArea(), g = area.graph, ll = (x, y) => area.toLatLon(x, y).map((v) => Number(v.toFixed(7)));
const at = (p) => snapBoth(area.snapper, p.x, p.y, 250);
const HERO = { from: 'Sony Centre Signal', to: 'National College metro' };
const list = [['demo, easy', HERO, 60], ['demo, fastest', HERO, 0], ['demo, way back', { from: HERO.to, to: HERO.from }, 60], ['test A', TRIPS.A, 60], ['test B', TRIPS.B, 60]];
const routes = list.map(([name, t, price]) => {
  const r = findRoute(g, at(spot(area, t.from)), at(spot(area, t.to)), { price }), G = makeGuide(area, r);
  const path = r.path.flatMap((d, i) => [d, ...(r.steps[i]?.exit.via || [])]);
  return {
    name, from: t.from, to: t.to, km: r.dist / 1000, minutes: r.secs / 60, things: r.count, sentence: G.sentence, line: r.pts.map(([x, y]) => ll(x, y)),
    edges: path.map((d, i) => ({ name: g.name(d), cls: g.cls(d), flags: g.flags(d), part: i === 0 || i === path.length - 1, line: g.line(d).map(([x, y]) => ll(x, y)) })),
    turns: G.moments.map((m) => ({ act: m.act, where: m.where, at: ll(m.x, m.y), heading: m.heading, angle: m.angle, sights: m.sights.filter((s) => s.score > 0.14).slice(0, 2).map((s) => ({ name: s.mark.name, kind: s.mark.kind, source: s.mark.source, at: ll(s.mark.x, s.mark.y) })), alarm: m.miss?.alarm ? { name: m.miss.alarm.mark?.name || m.miss.alarm.name, road: !m.miss.alarm.mark, at: ll(m.miss.alarm.x, m.miss.alarm.y) } : null })),
  };
});
// A random sample of buildings and all green and water, for the area as a whole.
const R = rng(4), B = area.buildings, ring = (S, i) => { const o = []; for (let k = S.start[i]; k < S.start[i + 1]; k++) o.push(ll(S.xy[2 * k], S.xy[2 * k + 1])); return o; };
const buildings = [...Array(1500)].map(() => { const i = Math.floor(R() * B.count); return { src: B.src[i], ring: ring(B, i) }; });
const areas = [...Array(area.areas.count).keys()].map((i) => ({ kind: area.areas.kind[i], ring: ring(area.areas, i) }));
const main = [...Array(g.E).keys()].filter((e) => g.edgeClass[e] <= 4).map((e) => g.line(2 * e).map(([x, y]) => ll(x, y)));
const roads = [...Array(g.E).keys()].filter((e) => g.edgeClass[e] <= 5).map((e) => ({ oneway: g.edgeFlags[e] & 1, line: g.line(2 * e).map(([x, y]) => ll(x, y)) }));
mkdirSync(new URL('../pipeline/raw/', import.meta.url), { recursive: true });
writeFileSync(new URL('../pipeline/raw/claims.json', import.meta.url), JSON.stringify({ routes, buildings, areas, main, roads, meta: { release: area.meta.release, mapDate: area.meta.mapDate } }));
for (const r of routes) console.log(`${r.name}: ${r.sentence} ${r.km.toFixed(1)} km, ${r.edges.length} road pieces`);
