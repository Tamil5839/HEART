// Your own ride video, cut down to the few seconds around each decision.
// Nothing is uploaded: the browser plays the file from this device.

import { h } from './ui/dom.js';

// GPX track points with a time: [{ t (ms), lat, lon }]
export function parseGpx(text) {
  const out = [];
  for (const m of text.matchAll(/<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/g)) {
    const lat = /\blat=["']([-\d.]+)["']/.exec(m[1]), lon = /\blon=["']([-\d.]+)["']/.exec(m[1]), time = /<time>\s*([^<]+?)\s*<\/time>/.exec(m[2]);
    const t = time ? Date.parse(time[1]) : NaN;
    if (lat && lon && !Number.isNaN(t)) out.push({ t, lat: Number(lat[1]), lon: Number(lon[1]) });
  }
  return out.sort((a, b) => a.t - b.t);
}

// Recording time that a phone writes into an MP4 or MOV file (box "mvhd").
export async function videoClock(file) {
  const read = async (at, n) => new DataView(await file.slice(at, at + n).arrayBuffer());
  const find = async (from, to, name) => {
    for (let at = from; at + 8 <= to;) {
      const v = await read(at, 16);
      if (v.byteLength < 8) return null;
      let size = v.getUint32(0), head = 8;
      const type = String.fromCharCode(v.getUint8(4), v.getUint8(5), v.getUint8(6), v.getUint8(7));
      if (size === 1) { size = Number(v.getBigUint64(8)); head = 16; } else if (size === 0) size = to - at;
      if (size < head) return null;
      if (type === name) return { at: at + head, end: at + size };
      at += size;
    }
    return null;
  };
  const moov = await find(0, file.size, 'moov'), head = moov && await find(moov.at, moov.end, 'mvhd');
  if (!head) return null;
  const v = await read(head.at, 32), long = v.getUint8(0) === 1, made = long ? Number(v.getBigUint64(4)) : v.getUint32(4);
  const scale = v.getUint32(long ? 20 : 12), len = long ? Number(v.getBigUint64(24)) : v.getUint32(16);
  return made ? { made: made * 1000 - 2082844800000, seconds: scale ? len / scale : null } : null; // counted from 1904
}

// Second in the video at which each decision comes up. A decision that the
// ride did not pass within `near` metres gets no clip.
export function cuts(area, guide, points, startMs, near = 35) {
  const out = new Map(), xy = points.map((p) => [...area.toXY(p.lat, p.lon), p.t]);
  let after = -Infinity;
  for (const m of guide.moments) {
    let best = null;
    for (let i = 1; i < xy.length; i++) {
      const [ax, ay, at] = xy[i - 1], [bx, by, bt] = xy[i];
      if (bt < after || bt - at > 30000) continue; // skip gaps in the track
      const dx = bx - ax, dy = by - ay, u = Math.max(0, Math.min(1, ((m.x - ax) * dx + (m.y - ay) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(ax + dx * u - m.x, ay + dy * u - m.y);
      if (d <= near && (!best || d < best.d - 1)) best = { d, t: at + (bt - at) * u };
    }
    if (best) { out.set(m.index, (best.t - startMs) / 1000); after = best.t; }
  }
  return out;
}

export class Film {
  constructor(file, times) { this.url = URL.createObjectURL(file); this.times = times; this.shift = 0; }
  has(k) { return this.times.has(k); }
  at(k) { return Math.max(0, this.times.get(k) + this.shift); }
  // Show the clip like a photo that is taped into the notebook.
  async play(k, root, stage, { before = 4, after = 2.5 } = {}) {
    const v = h('video', { src: this.url, muted: true, playsInline: true, preload: 'auto' }), box = h('figure.clip', {}, v, h('figcaption', {}, 'Your ride'));
    v.muted = true; v.setAttribute('playsinline', ''); root.append(box);
    try {
      await Promise.race([new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = () => no(new Error('video')); }), stage.wait(4000).then(() => { throw new Error('video'); })]);
      const from = Math.max(0, this.at(k) - before);
      if (Number.isFinite(v.duration) && from > v.duration) throw new Error('outside');
      v.currentTime = from; await v.play().catch(() => {});
      await stage.wait((before + after) * 1000);
    } catch (e) { if (e.name === 'Cancelled') throw e; await stage.wait(900); } finally { v.pause(); box.remove(); }
  }
  close() { URL.revokeObjectURL(this.url); }
}

// The small form: a video, a GPX file, and a way to fix a wrong clock.
export function filmSheet(app, guide, done) {
  const video = h('input', { type: 'file', accept: 'video/*,.mov,.mp4,.webm', id: 'film-video' }), gpx = h('input', { type: 'file', accept: '.gpx,application/gpx+xml', id: 'film-gpx' });
  const note = h('p', { 'aria-live': 'polite' }, 'Record a ride with any track app that saves GPX, and with a phone or action camera. The clips stay on this device.');
  const start = h('input', { type: 'datetime-local', step: 1, id: 'film-start' }), startRow = h('label', { hidden: true }, 'The video does not say when it began. Enter the time:', start);
  const box = h('div.sheet.film', { role: 'dialog', 'aria-label': 'Add your ride video' });
  const work = async () => {
    const f = video.files[0], g = gpx.files[0];
    if (!f || !g) { note.textContent = 'Choose both files.'; return; }
    const points = parseGpx(await g.text());
    if (points.length < 2) { note.textContent = 'This GPX file has no points with a time.'; return; }
    const clock = await videoClock(f).catch(() => null), typed = start.value ? new Date(start.value).getTime() : null, from = typed ?? clock?.made;
    if (!from) { startRow.hidden = false; start.value = new Date(points[0].t - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 19); note.textContent = 'Check the start time, then press the button again.'; return; }
    const times = cuts(app.area, guide, points, from);
    if (!times.size) { note.textContent = 'The ride does not pass any decision of this route.'; return; }
    app.film?.close(); app.film = new Film(f, times); box.remove(); done(times.size);
  };
  box.append(h('div.sheet-head', {}, h('h2', {}, 'Your own ride'), h('button.round', { type: 'button', 'aria-label': 'Close', onclick: () => box.remove() }, '×')),
    note, h('label', {}, 'Video', video), h('label', {}, 'GPX track', gpx), startRow, h('button.main', { type: 'button', id: 'film-go', onclick: work }, 'Cut it to the decisions'));
  document.body.append(box);
}
