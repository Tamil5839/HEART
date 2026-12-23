// The paper city: loads small tiles of real map shapes around the rider.

import * as THREE from 'three';
import { BRIDGE, ONEWAY } from '../engine/graph.js';
import { ringOf } from './rings.js';
import { Builder, building, disc, polygon, strip } from './shapes.js';
import { INK, flat, guessMaterial, shared, skyMaterial, solidMaterial, penMaterial, treeMaterial, wallMaterial } from './materials.js';

const TILE = 200;
const key = (i, j) => i * 10007 + j;
const cellOf = (v) => Math.floor(v / TILE);

export class World {
  constructor(canvas, area) {
    this.area = area;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setClearColor(INK.paper, 1);
    this.renderer.info.autoReset = true;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.3, 6000);
    this.tiles = new Map();
    this.mat = {
      wall: wallMaterial(), tree: treeMaterial(),
      green: flat(INK.green, 1, { hatch: 5, ink: '#8dba6c' }), wood: flat(INK.wood, 1, { hatch: 3, ink: '#6f9a55' }), water: flat(INK.water, 2, { hatch: 6, ink: '#8fb4de' }), open: flat(INK.open, 1),
      kerb: flat(INK.kerb, 3), road: flat(INK.road, 5), lane: flat(INK.lane, 4), paint: flat(INK.paint, 6, { dash: 1 }), zebra: flat(INK.paint, 6), rail: flat('#c9c8c5', 3), base: flat('#e3e2de', 2.5), baseMain: flat('#cfcecb', 2.6),
      deck: solidMaterial('#e1e0dd'), parapet: solidMaterial('#f3f2ef'), pole: solidMaterial(INK.pencil), pillar: solidMaterial('#cfcfce'), guess: guessMaterial('#a6a6aa'), metro: solidMaterial('#e6e6e5'),
      deckPaint: flat(INK.paint, 0, { dash: 1, depth: true }), rim: flat(INK.pencil, 0, { depth: true }),
      trunk: solidMaterial('#a39a8c'), flag: solidMaterial(INK.mark),
    };
    this.#index();
    const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 12), skyMaterial());
    sky.renderOrder = -10; sky.frustumCulled = false; this.scene.add(sky);
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(14000, 14000, 1, 1).rotateX(-Math.PI / 2), flat(INK.paper, 0));
    this.ground.renderOrder = 0; this.ground.frustumCulled = false; this.scene.add(this.ground);
    this.crown = new THREE.IcosahedronGeometry(1, 2);
    this.trunk = new THREE.CylinderGeometry(0.1, 0.16, 1, 5).translate(0, 0.5, 0);
    this.pole = new THREE.BoxGeometry(0.12, 1, 0.12).translate(0, 0.5, 0);
    this.#metro();
  }

  // Sort everything into tiles once, so that a tile builds quickly.
  #index() {
    const { area } = this, g = area.graph, t = this.byTile = new Map();
    const at = (x, y) => { const k = key(cellOf(x), cellOf(y)); let r = t.get(k); if (!r) t.set(k, r = { b: [], e: [], n: [], tree: [], signal: [], cross: [], area: [] }); return r; };
    const { buildings: B } = area;
    for (let i = 0; i < B.count; i++) at(B.xy[2 * B.start[i]], B.xy[2 * B.start[i] + 1]).b.push(i);
    for (let e = 0; e < g.E; e++) { const m = (g.geoOff[e] + g.geoOff[e + 1]) >> 1; at(g.geo[2 * m] / 10, g.geo[2 * m + 1] / 10).e.push(e); }
    this.nodeHalf = new Float32Array(g.N);
    for (let e = 0; e < g.E; e++) {
      const h = g.edgeHalf[e] / 20;
      for (const n of [g.edgeU[e], g.edgeV[e]]) this.nodeHalf[n] = Math.max(this.nodeHalf[n], h);
    }
    for (let n = 0; n < g.N; n++) at(g.nodeXY[2 * n] / 10, g.nodeXY[2 * n + 1] / 10).n.push(n);
    area.trees.forEach((p) => at(...p).tree.push(p));
    area.signals.forEach((p) => at(...p).signal.push(p));
    area.crossings.forEach((p) => at(...p).cross.push(p));
    // Parks and lakes can span many tiles: draw them all at once, they are few.
    const lay = { 1: new Builder([]), 2: new Builder([]), 3: new Builder([]), 4: new Builder([]) }, A = area.areas;
    for (let i = 0; i < A.count; i++) polygon(lay[A.kind[i]], ringOf(A, i));
    for (const [k, m] of [[1, 'green'], [2, 'wood'], [4, 'open'], [3, 'water']]) this.#add(this.scene, lay[k].geometry(), this.mat[m]);
    const base = new Builder([]), baseMain = new Builder([]);
    this.decks = [];
    for (let e = 0; e < g.E; e++) {
      if (g.edgeClass[e] <= 5) strip(g.edgeClass[e] <= 3 ? baseMain : base, g.line(2 * e), g.edgeHalf[e] / 20);
      const l = g.line3(2 * e);
      if (l.some((p) => p[2] > 0.25)) { const xs = l.map((p) => p[0]), ys = l.map((p) => p[1]); this.decks.push({ e, line: l, half: g.edgeHalf[e] / 20 + 0.45, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }); }
    }
    this.#add(this.scene, base.geometry(), this.mat.base); this.#add(this.scene, baseMain.geometry(), this.mat.baseMain);
    const rail = new Builder([]);
    area.rail.forEach((l) => strip(rail, l, 1.6));
    this.#add(this.scene, rail.geometry(), this.mat.rail);
  }

  #add(parent, geo, mat, order = mat.userData.order || 0) {
    if (!geo) return null;
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = order; m.matrixAutoUpdate = false; parent.add(m);
    return m;
  }

  #metro() {
    // Viaduct positions are mapped. The deck height is assumed.
    const deck = new Builder(['normal']), guess = new Builder(['uv']), z = this.area.meta.metroDeck;
    for (const l of this.area.metro) box(deck, l.map(([x, y]) => [x, y, z]), 4.4, 1.9, 1.1);
    const near = (x, y) => this.area.pillars.some((p) => Math.hypot(p[0] - x, p[1] - y) < 60);
    for (const l of this.area.metro) for (const [x, y] of along(l, 28)) if (!near(x, y)) column(guess, x, y, 0.9, z - 1.9);
    const real = new Builder(['normal']);
    for (const [x, y] of this.area.pillars) columnSolid(real, x, y, 0.9, z - 1.9);
    this.#add(this.scene, deck.geometry({ normal: 3 }), this.mat.metro);
    this.#add(this.scene, guess.geometry({ uv: 2 }), this.mat.guess);
    this.#add(this.scene, real.geometry({ normal: 3 }), this.mat.pillar);
  }

  // Make sure that the tiles near a point exist. Spends at most `ms`.
  ensure(x, y, radius, ms = 1e9) {
    const t0 = performance.now(), want = [];
    for (let i = cellOf(x - radius); i <= cellOf(x + radius); i++) for (let j = cellOf(y - radius); j <= cellOf(y + radius); j++) {
      const d = Math.hypot((i + 0.5) * TILE - x, (j + 0.5) * TILE - y);
      if (d < radius + TILE * 0.7 && !this.tiles.has(key(i, j))) want.push([d, i, j]);
    }
    want.sort((a, b) => a[0] - b[0]);
    for (const [, i, j] of want) {
      this.#tile(i, j);
      if (performance.now() - t0 > ms) return false;
    }
    return true;
  }

  drop(keep) { // free tiles that `keep(x, y)` rejects
    for (const [k, t] of this.tiles) if (t.group && !keep(t.x, t.y)) {
      this.scene.remove(t.group); t.group.traverse((o) => { if (o.geometry && o.geometry !== this.crown && o.geometry !== this.trunk && o.geometry !== this.pole) o.geometry.dispose(); }); this.tiles.delete(k);
    }
  }

  #tile(i, j) {
    const src = this.byTile.get(key(i, j)), t = { x: (i + 0.5) * TILE, y: (j + 0.5) * TILE, group: null };
    this.tiles.set(key(i, j), t);
    if (!src) return;
    const group = t.group = new THREE.Group(), { graph: g, buildings: B } = this.area, m = this.mat;
    group.matrixAutoUpdate = false;
    const wall = new Builder(['normal', 'aWall']);
    for (const b of src.b) building(wall, ringOf(B, b), B.code[b]);
    this.#add(group, wall.geometry({ normal: 3, aWall: 4 }), m.wall, 10);

    const kerb = new Builder([]), road = new Builder([]), lane = new Builder([]), paint = new Builder(['aS']);
    const deck = new Builder(['normal']), deckPaint = new Builder(['aS']), guess = new Builder(['uv']), rim = new Builder([]);
    const dash = (b, s) => b.extra.aS.push(s);
    for (const e of src.e) {
      const line = g.line3(2 * e), half = g.edgeHalf[e] / 20, main = g.edgeClass[e] <= 4, high = line.some((p) => p[2] > 0.25);
      if (high) {
        ramp(deck, line, half + 0.45, (x, y, z) => this.#insideDeck(e, x, y, z));
        strip(deckPaint, line, 0.09, { up: 0.03, extra: dash });
        for (const side of [-1, 1]) for (const run of this.#clear(e, line, side * (half + 0.45))) {
          strip(rim, run, 0.07, { up: 0.76 });
          strip(rim, run, 0.09, { up: 0.02 });
        }
        if (g.edgeFlags[e] & BRIDGE) for (const [x, y, z] of along(line, 24)) if (z > 4) column(guess, x, y, 0.8, z - 1.1);
        continue;
      }
      strip(kerb, line, half + 0.32);
      strip(main ? road : lane, line, half);
      if (main && half > 2.6) strip(paint, line, 0.08, { extra: dash });
    }
    for (const n of src.n) {
      const r = this.nodeHalf[n];
      const x = g.nodeXY[2 * n] / 10, y = g.nodeXY[2 * n + 1] / 10, h = this.#nodeHeight(n);
      if (h > 0.25) { disc(deck, x, y, r + 0.4, h - 0.01, 12, (q) => q.extra.normal.push(0, 1, 0)); continue; }
      disc(kerb, x, y, r + 0.32); disc(r >= 3.3 ? road : lane, x, y, r);
    }
    this.#add(group, kerb.geometry(), m.kerb); this.#add(group, lane.geometry(), m.lane); this.#add(group, road.geometry(), m.road);
    this.#add(group, paint.geometry(), m.paint);
    this.#add(group, deck.geometry({ normal: 3 }), m.deck, 9); this.#add(group, deckPaint.geometry(), m.deckPaint, 11); this.#add(group, guess.geometry({ uv: 2 }), m.guess, 9); this.#add(group, rim.geometry(), m.rim, 11);

    const zebra = new Builder([]);
    for (const [x, y] of src.cross) this.#zebra(zebra, x, y);
    this.#add(group, zebra.geometry(), m.zebra);
    this.#many(group, src.tree, (p, k, M) => { const r = 1.7 + ((k * 7919) % 13) / 9; M.makeScale(r, r * 0.92, r).setPosition(p[0], 3.4 + r * 0.7, -p[1]); }, this.crown, m.tree);
    this.#many(group, src.tree, (p, k, M) => M.makeScale(1, 3.6, 1).setPosition(p[0], 0, -p[1]), this.trunk, m.trunk);
    const posts = src.signal.map((p) => this.#kerbside(...p));
    this.#many(group, posts, (p, k, M) => M.makeScale(1, 4.4, 1).setPosition(p[0], 0, -p[1]), this.pole, m.pole);
    this.#many(group, posts, (p, k, M) => M.makeScale(3.2, 1.0, 3.2).setPosition(p[0], 3.5, -p[1]), this.pole, m.pole);
    this.scene.add(group);
  }

  // Is this point on the surface of another flyover piece at the same level?
  #insideDeck(e, x, y, z) {
    return this.decks.some((d) => {
      if (d.e === e || !inBox(d.box, x, y, d.half)) return false;
      const q = nearest(d.line, x, y);
      return q.dist < d.half - 0.15 && Math.abs(q.z - z) < 1.8;
    });
  }

  // The side of a flyover piece, without the parts where another piece joins.
  #clear(e, line, shift) {
    const runs = [];
    let run = [];
    for (const p of offset(dense(line, 5), shift)) {
      if (this.#insideDeck(e, ...p)) { if (run.length > 1) runs.push(run); run = []; } else run.push(p);
    }
    if (run.length > 1) runs.push(run);
    return runs;
  }

  // Height of the lowest thing overhead, so that the camera stays below it.
  roof(x, y, z) {
    let low = Infinity;
    for (const d of this.decks) if (inBox(d.box, x, y, d.half + 2)) { const q = nearest(d.line, x, y); if (q.dist < d.half + 1.5 && q.z > z + 2.5) low = Math.min(low, q.z - 1.1); }
    for (const l of this.area.metro) if (nearest(l, x, y).dist < 6) low = Math.min(low, this.area.meta.metroDeck - 1.9);
    return low;
  }

  #nodeHeight(n) {
    const g = this.area.graph;
    if (!this.nodeZ) {
      this.nodeZ = new Float32Array(g.N);
      for (let e = 0; e < g.E; e++) {
        const a = g.geoOff[e], b = g.geoOff[e + 1] - 1;
        if (g.geoZ[a]) this.nodeZ[g.edgeU[e]] = Math.max(this.nodeZ[g.edgeU[e]], g.geoZ[a] / 20);
        if (g.geoZ[b]) this.nodeZ[g.edgeV[e]] = Math.max(this.nodeZ[g.edgeV[e]], g.geoZ[b] / 20);
      }
    }
    return this.nodeZ[n];
  }

  #many(group, list, place, geo, mat) {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length), M = new THREE.Matrix4();
    list.forEach((p, k) => { place(p, k, M); mesh.setMatrixAt(k, M); });
    mesh.renderOrder = 12; mesh.computeBoundingSphere(); mesh.matrixAutoUpdate = false; group.add(mesh);
  }

  // Signals are mapped on the middle of the road. Draw the post at its left edge.
  #kerbside(x, y) {
    const g = this.area.graph, hit = this.area.snapper.snap(x, y, 14);
    if (!hit) return [x, y];
    const h = (g.headingNear(2 * hit.edge, x, y) * Math.PI) / 180, o = g.edgeHalf[hit.edge] / 20 + 0.8;
    return [hit.x - Math.cos(h) * o, hit.y + Math.sin(h) * o];
  }

  #zebra(b, x, y) {
    const hit = this.area.snapper.snap(x, y, 12);
    if (!hit) return;
    const g = this.area.graph, half = g.edgeHalf[hit.edge] / 20 - 0.3, h = (g.headingNear(2 * hit.edge, x, y) * Math.PI) / 180;
    const ux = Math.sin(h), uy = Math.cos(h);
    for (let o = -half + 0.3; o <= half - 0.3; o += 1) strip(b, [[hit.x + uy * o - ux * 1.5, hit.y - ux * o - uy * 1.5], [hit.x + uy * o + ux * 1.5, hit.y - ux * o + uy * 1.5]], 0.25);
  }

  // Colour some buildings as landmarks.
  setMarks(ids) {
    if (this.markMesh) { this.scene.remove(this.markMesh); this.markMesh.geometry.dispose(); this.markMesh = null; }
    const b = new Builder(['normal', 'aWall']), B = this.area.buildings;
    for (const i of ids) building(b, grow(ringOf(B, i), 0.12), B.code[i], 1);
    this.markMesh = this.#add(this.scene, b.geometry({ normal: 3, aWall: 4 }), this.mat.wall, 10);
  }

  // A flag for landmarks that are not a building: a gate, a park, a stop.
  setFlags(list) {
    if (this.flagMesh) { this.scene.remove(this.flagMesh); this.flagMesh.geometry.dispose(); this.flagMesh = null; }
    const b = new Builder(['normal']);
    for (const [x, y, h = 7] of list) {
      columnSolid(b, x, y, 0.16, h);
      columnSolid(b, x, y, 0.75, 0.18);
    }
    this.flagMesh = this.#add(this.scene, b.geometry({ normal: 3 }), this.mat.flag, 13);
  }

  // The building that a landmark name belongs to, if the point is in or at one.
  buildingAt(x, y, max = 14) {
    const B = this.area.buildings;
    let best = -1, bd = max;
    for (let i = cellOf(x) - 1; i <= cellOf(x) + 1; i++) for (let j = cellOf(y) - 1; j <= cellOf(y) + 1; j++) {
      for (const b of this.byTile.get(key(i, j))?.b || []) { const d = ringDistance(ringOf(B, b), x, y); if (d < bd) { bd = d; best = b; } }
    }
    return best;
  }

  // Pieces of a flyover overlap where they join. Put a line on the highest one.
  #onTop(p) {
    let z = p[2];
    if (z > 0.25) for (const d of this.decks) if (inBox(d.box, p[0], p[1], d.half)) { const q = nearest(d.line, p[0], p[1]); if (q.dist < d.half && q.z > z && q.z < p[2] + 1) z = q.z; }
    return z === p[2] ? p : [p[0], p[1], z];
  }

  // A line on the road, kept under a name. style 1 = highlighter.
  setPen(points, name, color = INK.ink, half = 0.36, style = 0) {
    const old = this.pens?.[name];
    if (old) { this.scene.remove(old); old.geometry.dispose(); old.material.dispose(); delete this.pens[name]; }
    if (!points || points.length < 2) return null;
    const b = new Builder(['aPen']);
    strip(b, points.map((p) => this.#onTop(p)), half, { up: 0.05, extra: (q, s, side, nx, ny) => q.extra.aPen.push(s, side, nx * side, -ny * side) });
    const mesh = this.#add(this.scene, b.geometry({ aPen: 4 }), penMaterial(color, style), style ? 19 : 20);
    mesh.frustumCulled = false;
    (this.pens ||= {})[name] = mesh;
    return mesh.material.uniforms;
  }

  resize(w, h, dpr = Math.min(2, window.devicePixelRatio || 1)) {
    this.renderer.setPixelRatio(dpr); this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    shared.uPx.value = dpr; this.w = w; this.h = h;
  }

  fog(near, far) { shared.uFogNear.value = near; shared.uFogFar.value = far; }

  render() {
    this.ground.position.set(this.camera.position.x, 0, this.camera.position.z);
    this.renderer.render(this.scene, this.camera);
  }

  // Screen position of a point given as east, north, up.
  project(x, y, z = 0) {
    const v = new THREE.Vector3(x, z, -y).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.w, y: ((1 - v.y) / 2) * this.h, front: v.z < 1 && v.z > -1 };
  }
}

export function ringDistance(ring, x, y) {
  let inside = false, best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j], [bx, by] = ring[i], dx = bx - ax, dy = by - ay;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + dx * t - x, ay + dy * t - y));
  }
  return inside ? 0 : best;
}

function grow(ring, d) {
  const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  return ring.map(([x, y]) => { const L = Math.hypot(x - cx, y - cy) || 1; return [x + ((x - cx) / L) * d, y + ((y - cy) / L) * d]; });
}

function* along(line, step) {
  let left = step / 2;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay, az = 0] = line[i - 1], [bx, by, bz = 0] = line[i], L = Math.hypot(bx - ax, by - ay);
    while (left <= L) { const t = left / L; yield [ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t]; left += step; }
    left -= L;
  }
}

const inBox = (b, x, y, m) => x > b[0] - m && y > b[1] - m && x < b[2] + m && y < b[3] + m;

// Nearest point on a line of [x, y, z?] points.
export function nearest(line, x, y) {
  let best = { dist: Infinity, z: 0 };
  for (let i = 1; i < line.length; i++) {
    const [ax, ay, az = 0] = line[i - 1], [bx, by, bz = 0] = line[i], dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    const dist = Math.hypot(ax + dx * t - x, ay + dy * t - y);
    if (dist < best.dist) best = { dist, z: az + (bz - az) * t };
  }
  return best;
}

function dense(line, step) {
  const out = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step) || 1;
    for (let k = 1; k <= n; k++) out.push(a.map((v, c) => v + ((b[c] - v) * k) / n));
  }
  return out;
}
function offset(line, off) {
  return line.map((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [p[0] + ((b[1] - a[1]) / L) * off, p[1] - ((b[0] - a[0]) / L) * off, p[2]];
  });
}

// A road deck with side walls: from the ground up on a ramp, thin on a bridge.
function ramp(b, flat, half, joined) {
  const line = dense(flat, 6);
  const nor = (x, y, z) => (q) => q.extra.normal.push(x, y, z);
  strip(b, line, half, { extra: nor(0, 1, 0) });
  for (const side of [-1, 1]) {
    const out = (i) => { const p = line[i - 1], q = line[i], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [((q[1] - p[1]) / L) * side, (-(q[0] - p[0]) / L) * side]; };
    const open = line.map((q, i) => { if (!i) return true; const p = line[i - 1], [nx, ny] = out(i); return joined((p[0] + q[0]) / 2 + nx * half, (p[1] + q[1]) / 2 + ny * half, (p[2] + q[2]) / 2); });
    for (let i = 1; i < line.length; i++) {
      if (open[i] || (line.length > 3 && open[i - 1] && (open[i + 1] ?? true))) continue; // no wall where pieces join, and no loose scrap of wall
      const p = line[i - 1], q = line[i], [nx, ny] = out(i);
      const wall = (lo0, hi0, lo1, hi1, off) => {
        const k = b.n, ax = p[0] + nx * off, ay = p[1] + ny * off, bx = q[0] + nx * off, by = q[1] + ny * off;
        b.pos.push(ax, lo0, -ay, bx, lo1, -by, bx, hi1, -by, ax, hi0, -ay);
        for (let c = 0; c < 4; c++) b.extra.normal.push(nx, 0, -ny);
        b.idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
      };
      const lo = (z) => (z > 4 ? z - 1.1 : 0);
      wall(lo(p[2]), p[2] + 0.75 * Math.min(1, p[2]), lo(q[2]), q[2] + 0.75 * Math.min(1, q[2]), half);
    }
  }
  const under = line.filter((p) => p[2] > 4).map((p) => [p[0], p[1], p[2] - 1.1]);
  if (under.length > 1) strip(b, under, half, { extra: nor(0, -1, 0) });
}

function box(b, line, half, depth, wall) {
  const nor = (x, y, z) => (q) => q.extra.normal.push(x, y, z);
  strip(b, line, half, { extra: nor(0, 1, 0) });
  strip(b, line.map((p) => [p[0], p[1], p[2] - depth]), half * 0.7, { extra: nor(0, -1, 0) });
  for (const side of [-1, 1]) for (let i = 1; i < line.length; i++) {
    const p = line[i - 1], q = line[i], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, nx = ((q[1] - p[1]) / L) * side, ny = (-(q[0] - p[0]) / L) * side, k = b.n;
    const at = (s, o, z) => b.pos.push(s[0] + nx * o, z, -(s[1] + ny * o));
    at(p, half * 0.7, p[2] - depth); at(q, half * 0.7, q[2] - depth); at(q, half, q[2]); at(p, half, p[2]); at(q, half, q[2] + wall); at(p, half, p[2] + wall);
    for (let c = 0; c < 6; c++) b.extra.normal.push(nx, c < 2 ? -0.6 : 0, -ny);
    b.idx.push(k, k + 1, k + 2, k, k + 2, k + 3, k + 3, k + 2, k + 4, k + 3, k + 4, k + 5);
  }
}

function column(b, x, y, r, h) {
  const k = b.n, n = 6;
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2; for (const z of [0, h]) { b.pos.push(x + Math.cos(a) * r, z, -(y + Math.sin(a) * r)); b.extra.uv.push(i / n, z); } if (i) { const c = k + 2 * i; b.idx.push(c - 2, c, c - 1, c - 1, c, c + 1); } }
}
function columnSolid(b, x, y, r, h) {
  const k = b.n, n = 8;
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2; for (const z of [0, h]) { b.pos.push(x + Math.cos(a) * r, z, -(y + Math.sin(a) * r)); b.extra.normal.push(Math.cos(a), 0, -Math.sin(a)); } if (i) { const c = k + 2 * i; b.idx.push(c - 2, c, c - 1, c - 1, c, c + 1); } }
}
