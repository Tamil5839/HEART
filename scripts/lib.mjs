import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readGraph } from '../src/engine/graph.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const raw = (f) => path.join(ROOT, 'pipeline', 'raw', f);
export const readJSON = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

export function loadGraph(file = raw('graph.bin')) {
  const b = fs.readFileSync(file);
  const g = readGraph(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  g.addSignals(readJSON(raw('signals.json')));
  return g;
}

// Small repeatable random generator, so that a study can be run again exactly.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const quantile = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return NaN;
  const i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
};
export const median = (xs) => quantile(xs, 0.5);
export const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
