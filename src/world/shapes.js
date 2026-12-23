// Builds triangles from map shapes. World axes: X east, Y up, Z south.

import * as THREE from 'three';

export class Builder {
  constructor(names) { this.pos = []; this.idx = []; this.extra = Object.fromEntries(names.map((n) => [n, []])); }
  get n() { return this.pos.length / 3; }
  geometry(sizes = {}) {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    for (const [k, v] of Object.entries(this.extra)) if (v.length) g.setAttribute(k, new THREE.Float32BufferAttribute(v, sizes[k] || 1));
    g.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}

// A strip of constant half width along a line of [x, y, height] points.
export function strip(b, line, half, { s0 = 0, up = 0, shift = 0, extra } = {}) {
  const n = line.length;
  if (n < 2) return s0;
  const base = b.n;
  let s = s0;
  for (let i = 0; i < n; i++) {
    const p = line[i], a = line[Math.max(0, i - 1)], c = line[Math.min(n - 1, i + 1)];
    let ux = p[0] - a[0], uy = p[1] - a[1], vx = c[0] - p[0], vy = c[1] - p[1];
    const lu = Math.hypot(ux, uy) || 1, lv = Math.hypot(vx, vy) || 1;
    if (i) s += Math.hypot(ux, uy);
    ux /= lu; uy /= lu; vx /= lv; vy /= lv;
    let tx = (i ? ux : vx) + (i < n - 1 ? vx : ux), ty = (i ? uy : vy) + (i < n - 1 ? vy : uy);
    const lt = Math.hypot(tx, ty) || 1; tx /= lt; ty /= lt;
    const cos = Math.max(0.5, tx * (i ? ux : vx) + ty * (i ? uy : vy)); // limit sharp mitres
    const nx = ty / cos, ny = -tx / cos, h = (p[2] || 0) + up;
    for (const side of [-1, 1]) {
      const o = shift + side * half;
      b.pos.push(p[0] + nx * o, h, -(p[1] + ny * o));
      if (extra) extra(b, s, side, ty, -tx);
    }
    if (i) { const k = base + 2 * i; b.idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
  }
  return s;
}

export function disc(b, x, y, r, h = 0, seg = 12, extra) {
  const c = b.n;
  b.pos.push(x, h, -y); if (extra) extra(b, 0, 0);
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    b.pos.push(x + Math.cos(a) * r, h, -(y + Math.sin(a) * r)); if (extra) extra(b, 0, 1);
    b.idx.push(c, c + 1 + i, c + 1 + ((i + 1) % seg));
  }
}

export function polygon(b, ring, h = 0) {
  const c = b.n, pts = ring.map(([x, y]) => new THREE.Vector2(x, y));
  for (const [x, y] of ring) b.pos.push(x, h, -y);
  for (const t of THREE.ShapeUtils.triangulateShape(pts, [])) b.idx.push(c + t[0], c + t[1], c + t[2]);
}

// One building. code: 0 unknown height, 1-127 mapped floors, 128+ mapped metres.
export function building(b, ring, code, mark = 0) {
  const known = code > 0, top = code >= 128 ? code - 128 : code * 3.2, h = known ? top : 9.6;
  const n = ring.length, floors = code > 0 && code < 128 ? 4 : 0;
  const dir = ring.map((p, i) => { const q = ring[(i + 1) % n]; return Math.atan2(q[1] - p[1], q[0] - p[0]); });
  const corner = (i) => Math.abs(Math.atan2(Math.sin(dir[(i + n) % n] - dir[(i - 1 + n) % n]), Math.cos(dir[(i + n) % n] - dir[(i - 1 + n) % n]))) > 0.35;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % n], L = Math.hypot(bx - ax, by - ay);
    if (L < 0.05) continue;
    const nx = (by - ay) / L, ny = -(bx - ax) / L, k = b.n;
    const flags = (corner(i) ? 1 : 0) + (corner(i + 1) ? 2 : 0) + floors + (mark ? 8 : 0);
    b.pos.push(ax, 0, -ay, bx, 0, -by, bx, h, -by, ax, h, -ay);
    for (let q = 0; q < 4; q++) b.extra.normal.push(nx, 0, -ny);
    b.extra.aWall.push(0, L, known ? top : 0, flags, L, L, known ? top : 0, flags, L, L, known ? top : 0, flags, 0, L, known ? top : 0, flags);
    b.idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  // Roof. With no mapped height it is a loose dotted cover at first-floor level.
  const k = b.n, rh = known ? top : 6.4;
  for (const [x, y] of ring) { b.pos.push(x, rh, -y); b.extra.normal.push(0, 1, 0); b.extra.aWall.push(x, y, known ? top : 0, mark ? 8 : 0); }
  for (const t of THREE.ShapeUtils.triangulateShape(ring.map(([x, y]) => new THREE.Vector2(x, y)), [])) b.idx.push(k + t[0], k + t[1], k + t[2]);
}
