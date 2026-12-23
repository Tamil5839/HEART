// Load the packed practice area in Node, for tests and scripts.
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { placeNamed, readArea } from '../src/engine/area.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function loadArea(file = path.join(ROOT, 'public', 'area.bin.gz')) {
  const z = gunzipSync(fs.readFileSync(file));
  return readArea(z.buffer.slice(z.byteOffset, z.byteOffset + z.byteLength));
}
export const spot = placeNamed;
