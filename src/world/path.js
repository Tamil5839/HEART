// A smooth line for the camera, made from the exact streets of a route.

import { ONEWAY } from '../engine/graph.js';

// Exact 3D points of a route (east, north, height), with side offset so that
// the rider keeps left on two-way roads.
export function routePoints(g, route, keepLeft = true) {
  const out = [];
  const add = (d, from = 0, to = Infinity) => {
    const line = clip3(g.line3(d), from, to);
    const off = keepLeft && !(g.flags(d) & ONEWAY) ? -Math.min(2.2, g.edgeHalf[d >> 1] / 20 / 2) : 0;
    for (const p of shift(line, off)) { const q = out[out.length - 1]; if (!q || Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.4) out.push(p); }
  };
  route.path.forEach((d, i) => {
    const L = g.len(d);
    let from = 0, to = L;
    if (i === 0) from = d & 1 ? L - route.a.at : route.a.at;
    if (i === route.path.length - 1) to = d & 1 ? L - route.b.at : route.b.at;
    add(d, from, Math.max(to, from));
    if (i < route.path.length - 1) for (const v of route.steps[i].exit.via) add(v);
  });
  return out;
}

function clip3(line, from, to) {
  const out = [];
  let run = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!L) continue;
    const s = Math.max(0, (from - run) / L), e = Math.min(1, (to - run) / L);
    if (e >= 0 && s <= 1 && e >= s) {
      const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      if (!out.length) out.push(at(s));
      out.push(at(e));
    }
    run += L;
  }
  return out.length ? out : [line[0]];
}

function shift(line, off) {
  if (!off || line.length < 2) return line;
  return line.map((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [p[0] + ((b[1] - a[1]) / L) * off, p[1] - ((b[0] - a[0]) / L) * off, p[2]];
  });
}

// Evenly spaced and rounded at corners, the way a rider turns.
export class Track {
  constructor(points, { step = 2, round = 7 } = {}) {
    const raw = [points[0]], cum = [0];
    for (const p of points.slice(1)) { const q = raw[raw.length - 1], L = Math.hypot(p[0] - q[0], p[1] - q[1]); if (L > 0.05) { raw.push(p); cum.push(cum[cum.length - 1] + L); } }
    const total = cum[cum.length - 1], n = Math.max(2, Math.ceil(total / step) + 1);
    const even = [];
    for (let i = 0, k = 1; i < n; i++) {
      const s = (total * i) / (n - 1);
      while (k < raw.length - 1 && cum[k] < s) k++;
      const t = raw.length > 1 ? (s - cum[k - 1]) / (cum[k] - cum[k - 1] || 1) : 0, a = raw[k - 1], b = raw[k] || a;
      even.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
    this.total = total; this.step = total / (n - 1); this.even = even;
    const w = Math.max(1, Math.round(round / step));
    const soft = (src) => src.map((_, i) => { const m = Math.min(w, i, src.length - 1 - i); const o = [0, 0, 0]; for (let k = -m; k <= m; k++) for (let c = 0; c < 3; c++) o[c] += src[i + k][c]; return o.map((v) => v / (2 * m + 1)); });
    this.pts = soft(soft(even));
  }
  at(s) {
    const q = Math.max(0, Math.min(this.pts.length - 1.0001, s / this.step)), i = Math.floor(q), t = q - i, a = this.pts[i], b = this.pts[i + 1] || a;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  // Distance along this track that is closest to a point, searched near a guess.
  locate(x, y, near = null, reach = 1e9) {
    let best = 0, bd = Infinity;
    this.pts.forEach((p, i) => { const s = i * this.step; if (near !== null && Math.abs(s - near) > reach) return; const d = Math.hypot(p[0] - x, p[1] - y); if (d < bd) { bd = d; best = s; } });
    return best;
  }
}
