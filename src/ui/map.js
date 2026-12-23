// The pencil map. Drawn on a 2D canvas from the same street data as the rest.

import { ringOf } from '../world/rings.js';

const C = { paper: '#fbfaf6', line: '#a9a9ad', lineSoft: '#d3d3d3', road: '#ffffff', green: '#deebd2', wood: '#d2e4c3', water: '#d0e0f2', label: '#7c7c84', pencil: '#3d3d45', pale: '#8d8d95', ink: '#1d3fa8', red: '#d42f2c', yellow: '#ffe03a' };

export class MapView {
  constructor(canvas, area) {
    this.canvas = canvas; this.area = area; this.ctx = canvas.getContext('2d');
    this.view = { x: 0, y: 0, k: 0.08 }; // centre in metres, pixels per metre
    this.base = document.createElement('canvas'); this.shot = null;
    this.layers = {}; this.on = {}; this.pad = { l: 0, t: 0, r: 0, b: 0 };
    this.#paths(); this.#input();
  }

  #paths() {
    const { graph: g, areas: A } = this.area;
    this.fill = { 1: new Path2D(), 2: new Path2D(), 3: new Path2D() };
    for (let i = 0; i < A.count; i++) { const p = this.fill[A.kind[i]]; if (!p) continue; ringOf(A, i).forEach(([x, y], k) => (k ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath(); }
    // Four road groups, each with a drawn width in metres.
    this.roads = [[2, 17], [3, 13], [4, 10], [9, 6]].map(([max, w]) => ({ max, w, path: new Path2D() }));
    for (let e = 0; e < g.E; e++) {
      const p = this.roads.find((r) => g.edgeClass[e] <= r.max).path;
      for (let i = g.geoOff[e], first = true; i < g.geoOff[e + 1]; i++, first = false) p[first ? 'moveTo' : 'lineTo'](g.geo[2 * i] / 10, g.geo[2 * i + 1] / 10);
    }
    this.metro = new Path2D();
    for (const l of this.area.metro) l.forEach(([x, y], i) => this.metro[i ? 'lineTo' : 'moveTo'](x, y));
  }

  resize() {
    const r = this.canvas.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
    if (!r.width || !r.height) return false;
    this.w = r.width; this.h = r.height; this.d = d;
    for (const c of [this.canvas, this.base]) { c.width = Math.round(r.width * d); c.height = Math.round(r.height * d); }
    this.shot = null; this.draw();
    return true;
  }

  toScreen(x, y) { const { view: v } = this; return [this.w / 2 + (x - v.x) * v.k, this.h / 2 - (y - v.y) * v.k]; }
  toWorld(px, py) { const { view: v } = this; return [v.x + (px - this.w / 2) / v.k, v.y - (py - this.h / 2) / v.k]; }

  // Show all points, clear of the padded edges.
  fit(points, { ms = 0, max = 0.6 } = {}) {
    if (!this.w || !points.length) return;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of points) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const p = this.pad, W = this.w - p.l - p.r - 70, H = this.h - p.t - p.b - 90;
    const k = Math.min(max, W / Math.max(60, x1 - x0), H / Math.max(60, y1 - y0));
    const to = { k, x: (x0 + x1) / 2 - (p.l - p.r) / 2 / k, y: (y0 + y1) / 2 + (p.t - p.b) / 2 / k };
    if (!ms) { this.view = to; this.shot = null; this.draw(); return; }
    const a = { ...this.view }, t0 = performance.now(), run = ++this.moving || (this.moving = 1);
    const step = (t) => {
      if (run !== this.moving) return;
      const u = Math.min(1, (t - t0) / ms), q = u * u * (3 - 2 * u);
      this.view = { x: a.x + (to.x - a.x) * q, y: a.y + (to.y - a.y) * q, k: a.k * (to.k / a.k) ** q };
      this.draw();
      if (u < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  set(layer, value) { this.layers[layer] = value; this.draw(); }

  draw() { if (!this.queued) { this.queued = true; requestAnimationFrame(() => { this.queued = false; this.#paint(); }); } }

  #paint() {
    if (!this.w) return;
    const { ctx, view: v, shot: s, d } = this;
    const same = s && s.x === v.x && s.y === v.y && s.k === v.k;
    if (!s) this.#streets();
    else if (!same) { clearTimeout(this.idle); this.idle = setTimeout(() => { this.shot = null; this.draw(); }, 90); }
    const q = this.shot;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = C.paper; ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    // Reuse the last full drawing while a finger moves the map.
    const z = v.k / q.k, ox = (this.w / 2 - (v.x - q.x) * v.k) * d, oy = (this.h / 2 + (v.y - q.y) * v.k) * d;
    ctx.drawImage(this.base, ox - (this.w / 2) * z * d, oy - (this.h / 2) * z * d, this.w * z * d, this.h * z * d);
    ctx.setTransform(d, 0, 0, d, 0, 0);
    this.#marks(ctx);
  }

  #streets() {
    const c = this.base.getContext('2d'), { view: v, d } = this;
    c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = C.paper; c.fillRect(0, 0, this.base.width, this.base.height);
    c.setTransform(v.k * d, 0, 0, -v.k * d, (this.w / 2 - v.x * v.k) * d, (this.h / 2 + v.y * v.k) * d);
    for (const [k, col] of [[1, C.green], [2, C.wood], [3, C.water]]) { c.fillStyle = col; c.fill(this.fill[k]); }
    c.lineCap = 'round'; c.lineJoin = 'round';
    const px = 1 / v.k, show = this.roads.filter((r) => r.max < 9 || v.k > 0.1);
    // Pencil outline first, then paper inside: roads read as drawn channels.
    const width = (r) => Math.max(r.w, (r.max <= 2 ? 4.2 : r.max <= 3 ? 3.2 : r.max <= 4 ? 2 : 0.9) * px);
    for (const r of [...show].reverse()) { c.strokeStyle = r.max <= 3 ? C.line : C.lineSoft; c.lineWidth = width(r) + 1.7 * px; c.stroke(r.path); }
    for (const r of [...show].reverse()) { c.strokeStyle = C.road; c.lineWidth = width(r); if (r.max < 9 || v.k > 0.2) c.stroke(r.path); }
    c.strokeStyle = '#c4c4ca'; c.lineWidth = 1.4 * px; c.setLineDash([7 * px, 5 * px]); c.stroke(this.metro); c.setLineDash([]);
    this.shot = { ...v };
  }

  #line(ctx, pts) { ctx.beginPath(); for (let i = 0; i < pts.length; i++) { const [x, y] = this.toScreen(pts[i][0], pts[i][1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); } }

  #marks(ctx) {
    const L = this.layers;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (L.patches?.length) { // what the person says they know already
      const s = 100 * this.view.k;
      ctx.fillStyle = 'rgba(29,63,168,.13)';
      for (const [x, y] of L.patches) { const [a, b] = this.toScreen(x, y); ctx.fillRect(a - s / 2 - 0.3, b - s / 2 - 0.3, s + 0.6, s + 0.6); }
    }
    this.#labels(ctx, L);
    if (L.grey) { this.#line(ctx, L.grey); ctx.strokeStyle = C.pencil; ctx.lineWidth = 2.6; ctx.setLineDash([1, 6.5]); ctx.stroke(); ctx.setLineDash([]); }
    for (const t of L.inked || []) { this.#line(ctx, t); ctx.strokeStyle = C.ink; ctx.lineWidth = 3; ctx.globalAlpha = 0.9; ctx.stroke(); ctx.globalAlpha = 1; }
    if (L.route) {
      const pts = L.route.upTo ? L.route.pts.slice(0, Math.max(2, Math.ceil(L.route.pts.length * L.route.upTo))) : L.route.pts;
      if (L.route.ink) { this.#line(ctx, pts); ctx.strokeStyle = C.ink; ctx.lineWidth = 4; ctx.stroke(); }
      else {
        ctx.globalCompositeOperation = 'multiply';
        this.#line(ctx, pts); ctx.lineCap = 'butt'; ctx.strokeStyle = C.yellow; ctx.lineWidth = 13; ctx.stroke();
        ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'round';
        this.#line(ctx, pts); ctx.strokeStyle = C.pencil; ctx.lineWidth = 2.2; ctx.stroke();
      }
    }
    if (L.red) { this.#line(ctx, L.red); ctx.strokeStyle = C.red; ctx.lineWidth = 3; ctx.stroke(); }
    for (const n of L.numbers || []) {
      const [x, y] = this.toScreen(n.x, n.y), on = L.hot === n.id;
      ctx.beginPath(); ctx.arc(x, y, on ? 14 : 11.5, 0, 7); ctx.fillStyle = n.ink ? C.ink : on ? C.yellow : '#fff'; ctx.fill();
      ctx.lineWidth = 1.8; ctx.strokeStyle = n.ink ? C.ink : C.pencil; ctx.stroke();
      ctx.fillStyle = n.ink ? '#fff' : C.pencil; ctx.font = '700 15px Kalam, cursive'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(n.text, x, y + 1.5);
    }
    for (const p of L.pins || []) this.#pin(ctx, p);
  }

  #labels(ctx, L) {
    const boxes = [], k = this.view.k, own = L.names;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const keep = (L.pins || []).map((p) => { const [x, y] = this.toScreen(p.x, p.y); return p.low ? [x - 60, y - 6, x + 60, y + 62] : [x - 60, y - 62, x + 60, y + 6]; });
    for (const n of L.words ? L.numbers || [] : []) { const [x, y] = this.toScreen(n.x, n.y); keep.push([x - 12, y - 12, x + 12, y + 12]); }
    const said = {}; // landmarks and road names, for a map that has to do without the lesson
    for (const w of L.words || []) {
      if (k < w.from) continue;
      const [a, b] = this.toScreen(w.x, w.y); if (a < 0 || b < 0 || a > this.w || b > this.h || said[w.text]?.some((q) => Math.hypot(q[0] - a, q[1] - b) < 230)) continue;
      ctx.font = w.dot ? '700 12.5px Kalam, cursive' : '500 11.5px "Hanken Grotesk Variable", sans-serif';
      const half = (w.half ??= ctx.measureText(w.text).width / 2 + 3), near = w.dot || w.lean !== undefined;
      if (w.dot) { ctx.beginPath(); ctx.arc(a, b, 3.4, 0, 7); ctx.fillStyle = C.yellow; ctx.fill(); ctx.lineWidth = 1.2; ctx.strokeStyle = C.pencil; ctx.stroke(); }
      // Clear of the dot, or of the route line: beside a steep road, below a flat one.
      const spots = w.dot ? [[0, 13], [0, -13], [half + 7, 0], [-half - 7, 0]] : !near ? [[0, 0]] : Math.abs(w.lean) > 1 ? [[half + 8, 0], [-half - 8, 0]] : [[half * w.lean, 13], [-half * w.lean, -13]];
      const box = spots.map(([p, q]) => [a + p - half, b + q - 8, a + p + half, b + q + 8]).find((r) => r[0] > 0 && r[2] < this.w && !boxes.concat(keep).some((q) => q[0] < r[2] && q[2] > r[0] && q[1] < r[3] && q[3] > r[1]));
      if (!box) continue;
      boxes.push(box); (said[w.text] ||= []).push([a, b]);
      ctx.strokeStyle = 'rgba(251,250,246,.92)'; ctx.lineWidth = 3.5; ctx.strokeText(w.text, box[0] + half, box[1] + 8); ctx.fillStyle = near ? C.pencil : C.label; ctx.fillText(w.text, box[0] + half, box[1] + 8);
    }
    for (const [x, y, name, level] of [...this.area.hoods].sort((a, b) => a[3] - b[3])) {
      const mine = own?.has(name);
      if (!mine && level > (k > 0.16 ? 2 : k > 0.1 ? 1 : 0)) continue;
      const [a, b] = this.toScreen(x, y);
      if (a < -40 || b < -20 || a > this.w + 40 || b > this.h + 20) continue;
      ctx.font = mine ? '700 14px Kalam, cursive' : '400 13px Kalam, cursive';
      const w = ctx.measureText(name).width / 2 + 4, box = [a - w, b - 9, a + w, b + 9];
      if (boxes.concat(keep).some((q) => q[0] < box[2] && q[2] > box[0] && q[1] < box[3] && q[3] > box[1])) continue;
      boxes.push(box);
      ctx.strokeStyle = 'rgba(251,250,246,.9)'; ctx.lineWidth = 4; ctx.strokeText(name, a, b);
      ctx.fillStyle = mine ? C.ink : C.label; ctx.fillText(name, a, b);
    }
  }

  #pin(ctx, p) {
    const [x, y] = this.toScreen(p.x, p.y);
    ctx.beginPath(); ctx.arc(x, y, 5.5, 0, 7); ctx.fillStyle = C.pencil; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.font = '700 15px Kalam, cursive'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = Math.max(30, ctx.measureText(p.text).width + 18), side = Math.max(w / 2 + 6 - x, 0) + Math.min(this.w - w / 2 - 6 - x, 0);
    const bx = x - w / 2 + side, by = p.low ? y + 16 : y - 43, tip = p.low ? 8 : -8, foot = p.low ? by + 1 : by + 26;
    ctx.beginPath(); ctx.moveTo(x, y + tip); ctx.lineTo(x - 6, foot); ctx.lineTo(x + 6, foot); ctx.closePath(); ctx.fillStyle = C.pencil; ctx.fill();
    ctx.beginPath(); ctx.roundRect(bx, by, w, 27, 4); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(p.text, bx + w / 2, by + 15);
  }

  #input() {
    const c = this.canvas, touch = new Map();
    let pin = null, start = null, moved = 0, gap = 0;
    const local = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const zoom = (px, py, f) => {
      const [wx, wy] = this.toWorld(px, py), v = this.view, k = Math.max(0.045, Math.min(2.2, v.k * f));
      this.view = { k, x: wx - (px - this.w / 2) / k, y: wy + (py - this.h / 2) / k }; this.moving = (this.moving || 0) + 1; this.draw();
    };
    this.zoomBy = (f) => zoom(this.w / 2, this.h / 2, f);
    c.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = local(e); zoom(x, y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016))); }, { passive: false });
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId); const p = local(e); touch.set(e.pointerId, p); moved = 0;
      if (touch.size === 1) {
        pin = (this.on.drag ? this.layers.pins || [] : []).find((q) => { const [x, y] = this.toScreen(q.x, q.y); return Math.abs(p[0] - x) < 34 && p[1] > y - 50 && p[1] < y + 16; }) || null;
        start = { p, view: { ...this.view } };
        if (this.brush) { pin = null; this.on.brush?.(...this.toWorld(...p), 'start'); }
      } else { pin = null; const q = [...touch.values()]; gap = Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]); }
    });
    c.addEventListener('pointermove', (e) => {
      if (!touch.has(e.pointerId)) return;
      const p = local(e), last = touch.get(e.pointerId); touch.set(e.pointerId, p);
      if (touch.size > 1) {
        const q = [...touch.values()], g = Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]), mx = (q[0][0] + q[1][0]) / 2, my = (q[0][1] + q[1][1]) / 2;
        if (gap) zoom(mx, my, g / gap);
        gap = g; this.view.x -= (p[0] - last[0]) / 2 / this.view.k; this.view.y += (p[1] - last[1]) / 2 / this.view.k; moved = 99; this.draw(); return;
      }
      moved = Math.max(moved, Math.hypot(p[0] - start.p[0], p[1] - start.p[1]));
      if (this.brush) { this.on.brush?.(...this.toWorld(...p), 'move'); return; }
      if (moved < 5) return;
      if (pin) { const [x, y] = this.toWorld(p[0], p[1]); pin.x = x; pin.y = y; this.on.drag?.(pin, false); this.draw(); return; }
      const v = start.view; this.view = { k: this.view.k, x: v.x - (p[0] - start.p[0]) / v.k, y: v.y + (p[1] - start.p[1]) / v.k }; this.moving = (this.moving || 0) + 1; this.draw();
    });
    const up = (e) => {
      if (!touch.has(e.pointerId)) return;
      const p = local(e); touch.delete(e.pointerId); gap = 0;
      if (touch.size === 1) { const q = [...touch.values()][0]; start = { p: q, view: { ...this.view } }; moved = 99; return; }
      if (this.brush) { this.on.brush?.(...this.toWorld(...p), 'end'); return; }
      if (pin && moved >= 5) this.on.drag?.(pin, true);
      else if (moved < 5) {
        const hit = (this.layers.numbers || []).find((n) => { const [x, y] = this.toScreen(n.x, n.y); return Math.hypot(p[0] - x, p[1] - y) < 22; });
        if (hit) this.on.number?.(hit); else this.on.tap?.(...this.toWorld(...p));
      }
      pin = null;
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
  }
}
