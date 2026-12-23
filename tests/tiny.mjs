// Builds a very small street graph from drawn lines, for tests of the rules.
import { Graph } from '../src/engine/graph.js';

// streets: [{ pts: [[x,y],...], cls = 3, flags = 0, name = '' }], metres.
export function tiny(streets) {
  const names = [''], nodes = new Map(), xy = [], node = ([x, y]) => { const k = `${x},${y}`; if (!nodes.has(k)) { nodes.set(k, xy.length / 2); xy.push(x * 10, y * 10); } return nodes.get(k); };
  const U = [], V = [], cls = [], flags = [], nm = [], len = [], off = [0], geo = [];
  for (const s of streets) {
    U.push(node(s.pts[0])); V.push(node(s.pts.at(-1))); cls.push(s.cls ?? 3); flags.push(s.flags ?? 0);
    let n = names.indexOf(s.name || ''); if (n < 0) { n = names.length; names.push(s.name); } nm.push(n);
    len.push(Math.round(s.pts.slice(1).reduce((L, p, i) => L + Math.hypot(p[0] - s.pts[i][0], p[1] - s.pts[i][1]), 0) * 100));
    for (const p of s.pts) geo.push(p[0] * 10, p[1] * 10);
    off.push(geo.length / 2);
  }
  const N = xy.length / 2;
  return new Graph({ names, clusters: N, chains: [] }, { edgeU: Uint32Array.from(U), edgeV: Uint32Array.from(V), edgeClass: Uint8Array.from(cls), edgeFlags: Uint8Array.from(flags), edgeName: Uint16Array.from(nm), edgeLenCm: Uint32Array.from(len), geoOff: Uint32Array.from(off), geo: Int32Array.from(geo), nodeXY: Int32Array.from(xy), nodeCluster: Uint32Array.from([...Array(N).keys()]), bans: new Uint32Array(0) });
}
