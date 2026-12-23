// The practice area: streets, buildings, green, water and landmarks, unpacked
// from public/area.bin.gz into plain arrays in metres.

import { readPack } from './pack.js';
import { Graph } from './graph.js';
import { Snapper } from './route.js';

export function readArea(buffer) {
  const { meta, arrays: a } = readPack(buffer);
  const graph = new Graph(meta, a);
  const signals = pairs(a.signalXY).map(([x, y]) => [x, y, '']);
  graph.addSignals(signals.concat(meta.signalNames));
  return {
    meta, graph, snapper: new Snapper(graph),
    buildings: rings(a.bldN, a.bldXY, { code: a.bldCode, src: a.bldSrc }),
    areas: rings(a.areaN, a.areaXY, { kind: a.areaKind }),
    metro: lines(a.metroN, a.metroXY), rail: lines(a.railN, a.railXY),
    trees: pairs(a.treeXY), signals: pairs(a.signalXY), crossings: pairs(a.crossingXY),
    buses: pairs(a.busXY), pillars: pairs(a.pillarXY), lamps: pairs(a.lampXY),
    marks: new Marks(meta, a), hoods: meta.hoods,
    // Convert between local metres and latitude / longitude.
    toLatLon: (x, y) => [y / meta.my + meta.lat0, x / meta.mx + meta.lon0],
    toXY: (lat, lon) => [(lon - meta.lon0) * meta.mx, (lat - meta.lat0) * meta.my],
  };
}

// A place by its name. An exact name wins over a longer one that starts the same.
export function placeNamed(area, name) {
  const n = name.toLowerCase(), all = [...area.marks.all.filter((m) => !m.gone).map((m) => [m.x, m.y, m.name]), ...area.hoods, ...area.meta.signalNames];
  const p = all.find((q) => q[2].toLowerCase() === n) || all.find((q) => q[2].toLowerCase().startsWith(n));
  return p ? { x: p[0], y: p[1], name: p[2] } : null;
}

const pairs = (q) => { const out = []; for (let i = 0; i < q.length; i += 2) out.push([q[i] / 5, q[i + 1] / 5]); return out; };

// Rings stay in typed arrays: 108,000 buildings as objects would be wasteful.
function rings(counts, xy, extra) {
  const start = new Uint32Array(counts.length + 1);
  for (let i = 0; i < counts.length; i++) start[i + 1] = start[i] + counts[i];
  const p = new Float32Array(xy.length);
  for (let i = 0; i < xy.length; i++) p[i] = xy[i] / 5;
  return { count: counts.length, start, xy: p, ...extra };
}
function lines(counts, xy) {
  const r = rings(counts, xy), out = [];
  for (let i = 0; i < r.count; i++) { const l = []; for (let k = r.start[i]; k < r.start[i + 1]; k++) l.push([r.xy[2 * k], r.xy[2 * k + 1]]); out.push(l); }
  return out;
}

// Named, visible things and where their names come from.
export class Marks {
  constructor(meta, a, cell = 100) {
    this.cell = cell; this.map = new Map(); this.all = [];
    for (let i = 0; i < meta.markNames.length; i++) {
      const m = {
        id: i, x: a.markXY[2 * i] / 5, y: a.markXY[2 * i + 1] / 5, name: meta.markNames[i],
        kind: meta.markKinds[a.markKind[i]], source: meta.markSources[a.markSrc[i]], weight: a.markWeight[i] / 200, r: a.markR[i],
      };
      this.all.push(m);
      const k = this.#key(m.x, m.y);
      if (!this.map.has(k)) this.map.set(k, []);
      this.map.get(k).push(m);
    }
    this.big = this.all.filter((m) => m.r > 90); // parks and campuses reach far from their centre
  }
  #key(x, y) { return Math.floor(x / this.cell) * 100003 + Math.floor(y / this.cell); }
  near(x, y, max) {
    const out = [], r = Math.ceil(max / this.cell), ci = Math.floor(x / this.cell), cj = Math.floor(y / this.cell), seen = new Set();
    const take = (m) => {
      const d = m.gone ? Infinity : Math.max(0, Math.hypot(m.x - x, m.y - y) - m.r);
      if (d <= max && !seen.has(m.id)) { seen.add(m.id); out.push({ mark: m, dist: d }); }
    };
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) for (const m of this.map.get(i * 100003 + j) || []) take(m);
    this.big.forEach(take);
    return out.sort((p, q) => p.dist - q.dist);
  }
}
