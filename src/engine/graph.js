// Street graph: reads the compact file made by pipeline/build_graph.py and
// answers one question the rest of the engine depends on:
//
//   "You arrive at this junction from this road. What can you legally do,
//    and what would you do if you had no idea?"
//
// Units: metres, seconds, degrees. x points east, y points north.

import { readPack } from './pack.js';

export const ONEWAY = 1, BRIDGE = 2, TUNNEL = 4, LINK = 8, RING = 16, CIRCLE = 32;

// Rank used to judge "stay on the bigger road". Index = class code in the file.
//            motorway trunk primary secondary tertiary unclass resid living service unknown
export const RANK = [0, 1, 2, 3, 4, 5, 5.5, 6, 7, 6.5];

// Assumed typical daytime speeds in km/h by road class. NOT live traffic.
// Chosen so that a cross-town trip averages near the 16-18 km/h that TomTom and
// the Bengaluru Traffic Police both report. scripts/study.mjs tests other tables.
export const SPEED_BUSY = [40, 27, 22, 20, 17, 14, 12, 8, 8, 9];
// Free-flowing speeds from the OSRM car profile, for the sensitivity check.
export const SPEED_FREE = [90, 85, 65, 55, 40, 25, 25, 10, 15, 15];

export function readGraph(buffer) {
  const { meta, arrays } = readPack(buffer);
  return new Graph(meta, arrays);
}

export const norm180 = (d) => ((d + 540) % 360) - 180;
const heading = (dx, dy) => (Math.atan2(dx, dy) * 180) / Math.PI; // clockwise from north

// Point at distance m along a polyline.
export function pointAt(line, m) {
  let left = m;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i], L = Math.hypot(bx - ax, by - ay);
    if (L >= left) { const t = L ? left / L : 0; return [ax + (bx - ax) * t, ay + (by - ay) * t]; }
    left -= L;
  }
  return line[line.length - 1];
}

export class Graph {
  constructor(meta, a) {
    Object.assign(this, a);
    if (a.edgeLenCm) this.edgeLen = Float32Array.from(a.edgeLenCm, (v) => v / 100);
    this.meta = meta;
    this.names = meta.names;
    this.E = a.edgeU.length;
    this.N = a.nodeXY.length / 2;
    this.setSpeeds(SPEED_BUSY);
    this.#index();
  }

  setSpeeds(table) { this.speed = table.map((k) => k / 3.6); }

  // A directed edge is 2*edge (drawn direction) or 2*edge+1 (against it).
  legal(d) { return !(d & 1) || !(this.edgeFlags[d >> 1] & ONEWAY); }
  from(d) { return d & 1 ? this.edgeV[d >> 1] : this.edgeU[d >> 1]; }
  to(d) { return d & 1 ? this.edgeU[d >> 1] : this.edgeV[d >> 1]; }
  len(d) { return this.edgeLen[d >> 1]; }
  cls(d) { return this.edgeClass[d >> 1]; }
  flags(d) { return this.edgeFlags[d >> 1]; }
  name(d) { return this.names[this.edgeName[d >> 1]]; }
  time(d) { return this.edgeLen[d >> 1] / this.speed[this.edgeClass[d >> 1]]; }

  // Polyline of a directed edge as [[x,y],...] in metres.
  line(d) {
    const e = d >> 1, out = [];
    for (let i = this.geoOff[e]; i < this.geoOff[e + 1]; i++) out.push([this.geo[2 * i] / 10, this.geo[2 * i + 1] / 10]);
    return d & 1 ? out.reverse() : out;
  }

  // The point where a directed edge ends.
  end(d) { const e = d >> 1, i = d & 1 ? this.geoOff[e] : this.geoOff[e + 1] - 1; return [this.geo[2 * i] / 10, this.geo[2 * i + 1] / 10]; }

  // The same line with height above the ground as a third number.
  line3(d) {
    const e = d >> 1, out = [], z = this.geoZ;
    for (let i = this.geoOff[e]; i < this.geoOff[e + 1]; i++) out.push([this.geo[2 * i] / 10, this.geo[2 * i + 1] / 10, z ? z[i] / 20 : 0]);
    return d & 1 ? out.reverse() : out;
  }

  // Heading over the last (or first) `reach` metres. A person judges a bend
  // over a car length or two, not over the last 50 cm of map geometry.
  #headingAt(d, atEnd, reach = 18) {
    const e = d >> 1, lo = this.geoOff[e], hi = this.geoOff[e + 1] - 1;
    const forward = !(d & 1);
    // Walk from the junction end inwards.
    const fromHi = atEnd === forward;
    let i = fromHi ? hi : lo;
    const step = fromHi ? -1 : 1, stop = fromHi ? lo : hi;
    const g = this.geo, x0 = g[2 * i], y0 = g[2 * i + 1];
    let px = x0, py = y0, left = reach * 10, qx = x0, qy = y0;
    while (i !== stop) {
      i += step;
      qx = g[2 * i]; qy = g[2 * i + 1];
      const L = Math.hypot(qx - px, qy - py);
      if (L >= left) { const t = left / L; qx = px + (qx - px) * t; qy = py + (qy - py) * t; break; }
      left -= L; px = qx; py = qy;
    }
    return atEnd ? heading(x0 - qx, y0 - qy) : heading(qx - x0, qy - y0);
  }

  // Heading of a road where it passes nearest to a point.
  headingNear(d, x, y) {
    const p = this.line(d);
    let best = 0, bd = Infinity;
    for (let i = 1; i < p.length; i++) {
      const ax = p[i - 1][0], ay = p[i - 1][1], bx = p[i][0] - ax, by = p[i][1] - ay, L2 = bx * bx + by * by;
      const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by) / L2)) : 0;
      const q = Math.hypot(ax + bx * t - x, ay + by * t - y);
      if (q < bd && L2) { bd = q; best = heading(bx, by); }
    }
    return best;
  }

  #index() {
    const { E, N } = this;
    this.hIn = new Float32Array(2 * E);
    this.hOut = new Float32Array(2 * E);
    for (let d = 0; d < 2 * E; d++) {
      this.hIn[d] = this.#headingAt(d, true);
      this.hOut[d] = this.#headingAt(d, false);
    }
    // Outgoing legal directed edges per node.
    const cnt = new Uint32Array(N + 1);
    for (let d = 0; d < 2 * E; d++) if (this.legal(d)) cnt[this.from(d) + 1]++;
    for (let i = 0; i < N; i++) cnt[i + 1] += cnt[i];
    this.outOff = cnt.slice();
    this.out = new Uint32Array(cnt[N]);
    const fill = cnt.slice();
    for (let d = 0; d < 2 * E; d++) if (this.legal(d)) this.out[fill[this.from(d)]++] = d;
    // Turn bans, keyed by "in*E + out" at a node.
    this.banned = new Set();
    for (let i = 0; i < this.bans.length; i += 3) this.banned.add(this.bans[i] * E + this.bans[i + 2]);
    // Longer bans: "from A through the short link B you may not enter C".
    this.chains = new Map();
    for (const c of this.meta.chains || []) {
      const z = c[c.length - 1];
      if (!this.chains.has(z)) this.chains.set(z, []);
      this.chains.get(z).push(c);
    }
    // Edges that lie inside one junction.
    this.internal = new Uint8Array(E);
    for (let e = 0; e < E; e++) {
      if (this.nodeCluster[this.edgeU[e]] === this.nodeCluster[this.edgeV[e]]
        && (this.edgeLen[e] <= 60 || this.edgeFlags[e] & RING)) this.internal[e] = 1;
    }
    this.signals = new Uint8Array(this.meta.clusters); // filled by addSignals
    this.junctionName = new Map();
    this.cache = new Array(2 * E);
    this.lookCache = new Map();
  }

  cluster(node) { return this.nodeCluster[node]; }

  // signals: [x, y, name?] in metres. Attach each to the nearest junction.
  addSignals(list, maxDist = 45) {
    const grid = this.junctionGrid();
    let used = 0;
    for (const [x, y, name] of list) {
      const hit = grid.nearest(x, y, maxDist);
      if (!hit) continue;
      used++;
      const c = this.nodeCluster[hit.node];
      this.signals[c] = 1;
      if (name) this.junctionName.set(c, name);
    }
    this.cache.fill(undefined);
    return used;
  }

  // Spatial index of nodes where three or more roads meet.
  junctionGrid(cell = 60) {
    if (this._jg) return this._jg;
    const deg = new Uint8Array(this.N);
    for (let e = 0; e < this.E; e++) { deg[this.edgeU[e]]++; deg[this.edgeV[e]]++; }
    const map = new Map(), xy = this.nodeXY;
    const key = (i, j) => i * 100003 + j;
    for (let n = 0; n < this.N; n++) {
      if (deg[n] < 3) continue;
      const k = key(Math.floor(xy[2 * n] / 10 / cell), Math.floor(xy[2 * n + 1] / 10 / cell));
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(n);
    }
    this._jg = {
      nearest: (x, y, max) => {
        const r = Math.ceil(max / cell), ci = Math.floor(x / cell), cj = Math.floor(y / cell);
        let best = null, bd = max;
        for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
          for (const n of map.get(key(i, j)) || []) {
            const dd = Math.hypot(xy[2 * n] / 10 - x, xy[2 * n + 1] / 10 - y);
            if (dd < bd) { bd = dd; best = n; }
          }
        }
        return best === null ? null : { node: best, dist: bd };
      },
    };
    return this._jg;
  }

  // Everything you can do on arriving along directed edge d.
  // Returns { exits:[{d, angle, via, len, secs, mem, kind}], def, margin }.
  junction(d) {
    return this.cache[d] || (this.cache[d] = this.#junction(d));
  }

  #junction(d) {
    const { E, nodeCluster, internal } = this;
    const start = this.to(d), C = nodeCluster[start];
    // Search the inside of the junction for every way out.
    const best = new Map([[start, 0]]);
    const via = new Map([[start, []]]);
    const inE = new Map([[start, d >> 1]]);
    const queue = [start];
    const exits = new Map();
    while (queue.length) {
      queue.sort((a, b) => best.get(a) - best.get(b));
      const n = queue.shift(), L = best.get(n), last = inE.get(n);
      for (let i = this.outOff[n]; i < this.outOff[n + 1]; i++) {
        const o = this.out[i], oe = o >> 1;
        if (this.banned.has(last * E + oe)) continue;
        if (this.chains.has(oe) && this.#chainBanned(d, via.get(n), oe)) continue;
        if (internal[oe]) {
          if (oe === last) continue;
          const m = this.to(o), nl = L + this.edgeLen[oe];
          if (nl > (this.edgeFlags[oe] & RING ? 330 : 130) || (best.has(m) && best.get(m) <= nl)) continue;
          best.set(m, nl); via.set(m, [...via.get(n), o]); inE.set(m, oe);
          if (!queue.includes(m)) queue.push(m);
        } else if (o !== (d ^ 1) && (!exits.has(o) || exits.get(o).len > L)) {
          exits.set(o, { d: o, len: L, via: via.get(n) });
        }
      }
    }
    let list = [...exits.values()];
    // Dead end: the only thing left is to turn round.
    if (!list.length && this.legal(d ^ 1)) list = [{ d: d ^ 1, len: 0, via: [] }];

    const rin = RANK[this.cls(d)], hin = this.hIn[d], nin = this.edgeName[d >> 1];
    const lit = this.signals[C];
    for (const x of list) {
      x.angle = norm180(this.hOut[x.d] - hin);
      x.rank = RANK[this.cls(x.d)];
      const nout = this.edgeName[x.d >> 1];
      x.uturn = Math.abs(x.angle) > 150;
      // How strongly does this exit look like "just carry on"? Lower is stronger.
      let s = Math.abs(x.angle);
      s += Math.max(0, x.rank - rin) * 14;
      // A name is only a hint that the road feels like the same road. Riders
      // rarely see it, so it counts for little.
      s += nin && nin === nout ? -5 : nin && nout ? 6 : 3;
      if ((this.flags(x.d) & LINK) && !(this.flags(d) & LINK)) s += 15;
      if (x.uturn) s += 200;
      x.score = s;
    }
    list.sort((a, b) => a.score - b.score);
    // The obvious way: nearly straight, or a bend that no similar road rivals.
    const first = list[0];
    let def = first && Math.abs(first.angle) < 60 ? first : null;
    if (def && Math.abs(def.angle) >= 45 && list.some((y) => y !== def && Math.abs(y.angle) < 80 && y.rank - def.rank < 1.5)) def = null;
    const margin = def && list[1] ? list[1].score - first.score : 999;

    for (const x of list) {
      x.secs = this.#turnSeconds(x, list.length, lit) + x.len / this.speed[this.cls(d)];
      const m = this.#memory(d, x, list, def, lit);
      x.mem = m.cost; x.kind = m.kind;
    }
    return { exits: list, def, margin, cluster: C, lit };
  }

  // Follow the straightest road from directed edge d for about 130 m. Tells
  // where it leads, and whether it climbs a flyover or dives into an underpass.
  // Short bridges over storm drains do not count.
  look(d, reach = 130) {
    const hit = this.lookCache.get(d);
    if (hit) return hit;
    const line = [], edges = [];
    let run = 0, over = 0, under = 0, cur = d, flyover = false, underpass = false;
    for (let k = 0; k < 14; k++) {
      const L = this.len(cur), f = this.flags(cur);
      if (run < reach) { edges.push(cur); for (const q of this.line(cur)) line.push(q); }
      over = f & BRIDGE && (run < reach || over) ? over + L : 0;
      under = f & TUNNEL && (run < reach || under) ? under + L : 0;
      if (over >= 80) flyover = true;
      if (under >= 20) underpass = true;
      run += L;
      if (run >= reach && (flyover || underpass || (!over && !under))) break;
      const n = this.to(cur), hin = this.hIn[cur];
      let best = -1, bs = 60;
      for (let i = this.outOff[n]; i < this.outOff[n + 1]; i++) {
        const o = this.out[i];
        if (o === (cur ^ 1)) continue;
        const s = Math.abs(norm180(this.hOut[o] - hin)) + Math.max(0, RANK[this.cls(o)] - RANK[this.cls(cur)]) * 14;
        if (s < bs) { bs = s; best = o; }
      }
      if (best < 0) break;
      cur = best;
    }
    const r = { line, edges, len: Math.min(run, reach), flyover, underpass };
    this.lookCache.set(d, r);
    return r;
  }

  // Are two exits just two lanes or carriageways of one road? Only if they
  // leave side by side, stay side by side, and are on the same level.
  sameRoad(y, z) {
    if (Math.abs(y.angle - z.angle) >= 16) return false;
    const a = this.look(y.d), b = this.look(z.d);
    if (a.flyover !== b.flyover || a.underpass !== b.underpass) return false;
    const m = Math.min(a.len, b.len), p = pointAt(a.line, m), q = pointAt(b.line, m);
    return Math.hypot(p[0] - q[0], p[1] - q[1]) < 30;
  }

  // Does the way taken so far, plus this edge, end in a forbidden sequence?
  #chainBanned(d, via, oe) {
    const way = [d >> 1, ...via.map((v) => v >> 1), oe];
    return this.chains.get(oe).some((c) => c.length <= way.length
      && c.every((e, i) => e === way[way.length - c.length + i]));
  }

  // OSRM car profile turn model (profiles/car.lua, master, Dec 2026), left-hand traffic.
  #turnSeconds(x, roads, lit) {
    let t = lit ? 2 : 0;
    if (roads < 2 && !x.uturn) return t;
    const P = 7.5, bias = 1 / 1.075, a = x.angle;
    t += a >= 0
      ? P / (1 + Math.exp(-((13 / bias) * a / 180 - 6.5 * bias)))
      : P / (1 + Math.exp(-((13 * bias) * -a / 180 - 6.5 / bias)));
    if (a > 0 && !x.uturn && roads > 1) t += 2 / (1 + Math.exp(-(13 * a / 180 - 3.25))); // right turn crosses traffic
    if (x.uturn) t += 20;
    return t;
  }

  // What must a person store to get this junction right?
  //
  // People remember the exceptions and go straight by default (Meilinger,
  // Frankenstein & Buelthoff 2014, doi:10.3389/fpsyg.2014.01363). So "carry on"
  // costs nothing, a real turn costs about one item, and an unclear fork costs
  // something in between. The numbers are a hypothesis until riders test them.
  #memory(d, x, list, def, lit) {
    const real = list.filter((y) => !y.uturn);
    if (real.length <= 1 && !x.uturn) return { cost: 0, kind: 'none' };
    if (x.uturn) return { cost: 1.8, kind: 'uturn' };
    if (def && x !== def && Math.abs(x.angle) < 45 && this.sameRoad(x, def)) return { cost: 0, kind: 'none' };
    const rivals = real.filter((y) => y !== x && !(Math.abs(y.angle) < 45 && this.sameRoad(y, x)));
    if (!rivals.length) return { cost: 0, kind: 'none' };
    // Up the flyover, or stay below? You must know, whichever one is right.
    if (Math.abs(x.angle) < 45) {
      const me = this.look(x.d);
      for (const y of rivals) {
        if (Math.abs(y.angle) >= 45 || Math.abs(y.angle - x.angle) > 35 || y.rank > 5) continue;
        const it = this.look(y.d);
        if (me.flyover !== it.flyover) return { cost: 0.9, kind: me.flyover ? 'flyover' : 'below' };
        if (me.underpass !== it.underpass) return { cost: 0.9, kind: me.underpass ? 'underpass' : 'above' };
      }
    }
    if (x === def) {
      const near = Math.min(...rivals.map((y) => y.score)) - x.score;
      let cost = near >= 24 ? 0 : 0.8 * (1 - near / 24);
      // A bend is not "straight on" when another road of similar size is ahead.
      if (Math.abs(x.angle) >= 28 && rivals.some((y) => Math.abs(y.angle) <= 75 && y.rank - x.rank < 1.5)) cost = Math.max(cost, 0.7);
      return { cost, kind: cost ? 'fork' : 'none' };
    }
    let c, kind;
    if (!def) { c = 0.8; kind = 'end'; } // the road ends: you cannot miss that a choice is due
    else { c = 1; kind = 'turn'; }
    // A second road on the same side at a similar angle makes "turn left" unclear.
    const twin = rivals.some((y) => Math.sign(y.angle) === Math.sign(x.angle)
      && Math.abs(y.angle - x.angle) < 50 && Math.abs(y.angle) > 20);
    if (twin) c += 0.5;
    if (def) {
      const drop = x.rank - RANK[this.cls(d)];
      if (drop >= 1.5) c += 0.4;       // leaving a big road for a small one is easy to miss
      else if (lit || drop <= 0) c -= 0.1;
    }
    return { cost: c, kind };
  }
}
