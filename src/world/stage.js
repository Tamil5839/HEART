// Camera work: ride along a street, stop at a junction, fly over the boring
// part. Also places HTML labels on points in the street.

import { shared } from './materials.js';
import { World } from './world.js';
import { awake } from '../awake.js';

export class Cancelled extends Error { constructor() { super('cancelled'); this.name = 'Cancelled'; } }

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
export const EASE = { io: (t) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2), out: (t) => 1 - (1 - t) ** 3, in: (t) => t * t, lin: (t) => t, soft: (t) => t * t * (3 - 2 * t) };
const mixPose = (p, q, t) => p.map((v, i) => mix(v, q[i], t));

export class Stage {
  constructor(canvas, area) {
    this.area = area; this.canvas = canvas;
    this.world = new World(canvas, area);
    this.pose = [0, 0, 60, 0, 60, 0]; // eye x, y, z, target x, y, z
    this.speed = 1; this.jobs = new Set(); this.labels = new Map(); this.goals = [];
    this.turn = 0; this.tilt = 0; this.running = false; this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.stats = { frames: 0, slow: 0, ms: 0, build: 0, longest: 0 };
    this.#dragLook();
  }

  get tall() { return this.world.h > this.world.w; }
  resize(w = this.canvas.clientWidth, h = this.canvas.clientHeight) {
    if (!w || !h) return;
    this.world.resize(w, h, this.dpr);
    this.world.camera.fov = w / h < 0.8 ? 76 : w / h < 1.3 ? 68 : 60;
    this.world.camera.updateProjectionMatrix();
    this.frame(0);
  }

  start() {
    if (this.running) return;
    this.running = true; this.last = performance.now(); awake(true);
    const loop = (t) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(100, t - this.last); this.last = t;
      this.frame(dt);
    };
    this.raf = requestAnimationFrame(loop);
  }
  stop() { this.running = false; cancelAnimationFrame(this.raf); awake(false); }

  // --- time. Every animation is a promise. cancel() unwinds them all.
  tween(ms, fn, ease = 'io') {
    return new Promise((resolve, reject) => { this.jobs.add({ t: 0, ms: Math.max(1, ms), fn, ease: EASE[ease] || EASE.io, resolve, reject }); });
  }
  wait(ms) { return this.tween(ms, () => {}, 'lin'); }
  cancel() { const j = [...this.jobs]; this.jobs.clear(); j.forEach((q) => q.reject(new Cancelled())); }
  hurry() { for (const j of this.jobs) j.t = Math.max(j.t, j.ms * 0.999); } // tap to skip

  frame(dt) {
    const t0 = performance.now();
    for (const j of [...this.jobs]) {
      j.t += dt * this.speed;
      const u = clamp(j.t / j.ms);
      j.fn(j.ease(u), u);
      if (u >= 1) { this.jobs.delete(j); j.resolve(); }
    }
    if (!this.dragging) { const k = Math.exp(-dt / 260); this.turn *= k; this.tilt *= k; }
    this.#stream();
    const [x, y, z, tx, ty, tz] = this.pose, cam = this.world.camera;
    let dx = tx - x, dy = ty - y, dz = tz - z;
    if (this.turn || this.tilt) { const c = Math.cos(this.turn), s = Math.sin(this.turn), L = Math.hypot(dx, dy); [dx, dy] = [dx * c + dy * s, dy * c - dx * s]; dz += this.tilt * L; }
    cam.position.set(x, z, -y); cam.lookAt(x + dx, z + dz, -(y + dy));
    const alt = z - (this.ground || 0), air = smooth(30, 280, alt);
    this.world.fog(mix(60, 1500, air), mix(470, 7000, air));
    shared.uFocus.value.set(mix(x, tx, 0.4), -mix(y, ty, 0.4), 860 * (1 - smooth(50, 250, alt)));
    this.world.render();
    for (const [el, p] of this.labels) this.#place(el, p);
    if (this.onframe) this.onframe(alt);
    const ms = performance.now() - t0;
    if (dt) { this.stats.frames++; this.stats.ms += ms; this.stats.longest = Math.max(this.stats.longest, ms); this.#adapt(dt); }
  }

  // Build a little of the city each frame: first here, then where we go next.
  #stream() {
    const [x, y, z, tx, ty] = this.pose, t = performance.now();
    const budget = z - (this.ground || 0) > 120 ? 9 : 7;
    let done = z > 260 || this.world.ensure(mix(x, tx, 0.5), mix(y, ty, 0.5), 460, budget);
    for (const g of this.goals) { if (!done || performance.now() - t > budget) break; done = this.world.ensure(g[0], g[1], 420, budget - (performance.now() - t)); }
    this.stats.build += performance.now() - t;
    this.ready = done;
  }
  // Load everything near a point now. Used before the first picture.
  prepare(x, y, radius = 420) { this.world.ensure(x, y, radius); }
  keepNear(points, radius = 700) { this.goals = points; this.world.drop((x, y) => points.some((p) => Math.hypot(p[0] - x, p[1] - y) < radius)); }

  // Slow phone: draw fewer pixels rather than fewer frames.
  #adapt(dt) {
    this.stats.slow = dt > 30 ? this.stats.slow + 1 : Math.max(0, this.stats.slow - 0.5);
    if (this.stats.slow > 45 && this.dpr > 1) { this.dpr = Math.max(1, this.dpr - 0.5); this.stats.slow = 0; this.world.resize(this.world.w, this.world.h, this.dpr); }
  }

  // --- poses
  at(track, s, { h = 2.3, look = 26, pitch = 0, back = 0 } = {}) {
    const p = track.at(Math.max(0, s - back)), q = track.at(Math.min(track.total, s - back + look));
    let [tx, ty, tz] = q;
    if (Math.hypot(tx - p[0], ty - p[1]) < 4) { const o = track.at(Math.max(0, s - back - 8)); tx = p[0] + (p[0] - o[0]) * 3; ty = p[1] + (p[1] - o[1]) * 3; }
    const roof = this.world.roof(p[0], p[1], p[2]), eye = Math.min(p[2] + h, roof - 1.6);
    return [p[0], p[1], Math.max(p[2] + 1.6, eye), tx, ty, tz + Math.max(1.2, eye - p[2]) - pitch];
  }
  jump(pose, ground = 0) { this.pose = pose; this.ground = ground; this.turn = this.tilt = 0; }

  // Ride from s0 to s1 while the camera height and tilt change.
  ride(track, s0, s1, ms, from = {}, to = from, ease = 'io', each) {
    return this.tween(ms, (t, u) => {
      const s = mix(s0, s1, t), k = smooth(0, 1, u), o = {};
      for (const n of ['h', 'look', 'pitch', 'back']) if (from[n] !== undefined || to[n] !== undefined) o[n] = mix(from[n] ?? to[n], to[n] ?? from[n], k);
      this.pose = this.at(track, s, o); this.ground = track.at(s)[2];
      if (each) each(s, u);
    }, ease);
  }
  // Move from the present pose to another one.
  glide(pose, ms, ease = 'io') { const a = this.pose; return this.tween(ms, (t) => { this.pose = mixPose(a, pose, t); }, ease); }

  // Take off, cross the uneventful part, land.
  fly(track, s0, s1, ms, land, each) {
    const start = this.pose, end = this.at(track, s1, land), a = track.at(s0), b = track.at(s1);
    const far = Math.hypot(b[0] - a[0], b[1] - a[1]), peak = clamp(far * 0.17, 45, 640), g0 = this.ground || 0;
    return this.tween(ms, (t, u) => {
      const s = mix(s0, s1, t), p = track.at(s), chord = [mix(a[0], b[0], t), mix(a[1], b[1], t)], k = smooth(0, 0.2, u) * (1 - smooth(0.8, 1, u)) * 0.75;
      const x = mix(p[0], chord[0], k), y = mix(p[1], chord[1], k), up = Math.sin(Math.PI * clamp(u)) ** 1.15 * peak;
      const L = far || 1, ax = (b[0] - a[0]) / L, ay = (b[1] - a[1]) / L, reach = 40 + up * 0.85;
      const air = [x - ax * up * 0.25, y - ay * up * 0.25, 8 + up, x + ax * reach, y + ay * reach, 0];
      this.pose = mixPose(mixPose(start, air, smooth(0, 0.28, u)), end, smooth(0.66, 1, u));
      this.ground = mix(g0, b[2], u);
      if (each) each(s, u);
    }, 'io');
  }

  // --- HTML on top of the street
  pin(el, x, y, z = 0, opt = {}) { this.labels.set(el, { x, y, z, ...opt }); }
  unpin(el) { if (el) { this.labels.delete(el); el.remove(); } }
  clearPins() { for (const el of [...this.labels.keys()]) this.unpin(el); }
  #place(el, p) {
    const { w, h } = this.world;
    let q = this.world.project(p.x, p.y, p.z), { x, y } = q;
    if (p.clamp) {
      if (!p.wide) p.wide = Math.max(p.clamp, (el.firstElementChild?.offsetWidth || 0) / 2 + 10);
      const m = p.wide, cam = this.pose;
      if (!q.front) { // behind the camera: put it on the side where it lies
        const c = (cam[3] - cam[0]) * (p.y - cam[1]) - (cam[4] - cam[1]) * (p.x - cam[0]);
        x = c > 0 ? 0 : w; y = h * 0.55;
      }
      x = clamp(x, m, w - m); y = clamp(y, (p.top || 90) + p.clamp, h - (p.bottom || 150) - p.clamp); q.front = true;
    }
    p.sx = x; p.sy = y;
    if (p.shift) { x += p.shift[0]; y += p.shift[1]; }
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    el.style.visibility = q.front ? 'visible' : 'hidden';
  }
  // Push buttons apart so that each one can be tapped.
  spread(els, min = 74) {
    const list = els.map((el) => { const p = this.labels.get(el); this.#place(el, p); return p; });
    for (const p of list) p.shift = [0, 0];
    for (let n = 0; n < 60; n++) {
      let moved = false;
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const p = list[i], q = list[j], ax = p.sx + p.shift[0], ay = p.sy + p.shift[1], bx = q.sx + q.shift[0], by = q.sy + q.shift[1];
        let dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy);
        if (d >= min) continue;
        if (d < 1) { dx = 1; dy = 0; d = 1; }
        const k = (min - d) / 2 + 0.5; moved = true;
        const kx = (dx / d) * k, ky = (dy / d) * k * 0.6;
        p.shift[0] -= kx; q.shift[0] += kx; p.shift[1] -= ky; q.shift[1] += ky;
      }
      if (!moved) break;
    }
  }

  #dragLook() {
    let at = null;
    this.canvas.addEventListener('pointerdown', (e) => { if (!this.canLook) return; at = [e.clientX, e.clientY, this.turn, this.tilt]; this.dragging = true; this.canvas.setPointerCapture(e.pointerId); });
    this.canvas.addEventListener('pointermove', (e) => { if (!at) return; this.turn = clamp(at[2] - (e.clientX - at[0]) / 260, -1.9, 1.9); this.tilt = clamp(at[3] + (e.clientY - at[1]) / 500, -0.5, 0.6); });
    const end = () => { at = null; this.dragging = false; };
    this.canvas.addEventListener('pointerup', end); this.canvas.addEventListener('pointercancel', end);
  }

  destroy() { this.stop(); this.cancel(); this.clearPins(); this.world.renderer.dispose(); }
}
