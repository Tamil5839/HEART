// Read one ring from the packed polygon arrays.
export function ringOf(R, i) {
  const out = [];
  for (let k = R.start[i]; k < R.start[i + 1]; k++) out.push([R.xy[2 * k], R.xy[2 * k + 1]]);
  return out;
}
