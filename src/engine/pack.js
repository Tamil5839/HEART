// Reads the one file format this project uses: a JSON header, then arrays.
// Written by write_pack() in pipeline/build_graph.py.

const TYPES = {
  int8: Int8Array, uint8: Uint8Array, int16: Int16Array, uint16: Uint16Array,
  int32: Int32Array, uint32: Uint32Array, float32: Float32Array,
};

export function readPack(buffer) {
  const view = new DataView(buffer);
  if (view.getUint32(0, false) !== 0x42594831) throw new Error('Not a By Heart data file');
  const n = view.getUint32(4, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, n)));
  const base = 8 + n, arrays = {};
  for (const h of meta.arrays) arrays[h.name] = h.planes ? unpack(buffer, base + h.offset, h) : new TYPES[h.type](buffer, base + h.offset, h.count);
  return { meta, arrays };
}

function unpack(buffer, at, { type, count, planes, delta }) {
  const out = new TYPES[type](count), bytes = new Uint8Array(buffer, at, planes * count);
  for (let i = 0; i < count; i++) {
    let v = bytes[i];
    for (let k = 1, m = 256; k < planes; k++, m *= 256) v += bytes[i + k * count] * m;
    if (delta) {
      v = v % 2 ? -(v + 1) / 2 : v / 2;
      if (i >= delta) v += out[i - delta];
    }
    out[i] = v;
  }
  return out;
}

// Accepts a gzip file or a plain one.
export async function inflate(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b[0] !== 0x1f || b[1] !== 0x8b) return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  const s = new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(s).arrayBuffer();
}
