// Tiny helpers for building HTML.

export function h(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v; // only for the fixed icons below
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(3)) if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
export const clear = (el) => { while (el.firstChild) el.firstChild.remove(); return el; };

const svg = (body, box = 24) => `<svg viewBox="0 0 ${box} ${box}" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
export const ICON = {
  close: svg('<path d="M5 5l14 14M19 5L5 19"/>'),
  back: svg('<path d="M14 5l-7 7 7 7"/>'),
  swap: svg('<path d="M7 4v14M7 18l-3-3M7 18l3-3M17 20V6M17 6l-3 3M17 6l3 3"/>'),
  sound: svg('<path d="M4 10v4h4l5 4V6L8 10H4zM17 9c1.4 1.8 1.4 4.2 0 6"/>'),
  mute: svg('<path d="M4 10v4h4l5 4V6L8 10H4zM17 10l4 4M21 10l-4 4"/>'),
  pen: svg('<path d="M4 20l1-4L16 5l3 3L8 19l-4 1zM14 7l3 3"/>'),
  rubber: svg('<path d="M8 19l-4-4 9-10 7 7-7 7H8zM8 10l7 7"/>'),
  eye: svg('<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/>'),
};
export const icon = (name) => h('span.icon', { html: ICON[name] });

// A drawn arrow for one exit, turned to its angle.
export function arrow(angle) {
  const a = Math.max(-165, Math.min(165, angle)), rad = (a * Math.PI) / 180;
  // Stem comes from below, bends at the middle, leaves along the exit.
  const ex = 32 + Math.sin(rad) * 20, ey = 33 - Math.cos(rad) * 20;
  const hx = (d) => ex - Math.sin(rad + d) * 9, hy = (d) => ey + Math.cos(rad + d) * 9;
  return h('span.arrow', { html: `<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M32 54V38Q32 33 ${(32 + Math.sin(rad) * 5).toFixed(1)} ${(33 - Math.cos(rad) * 5).toFixed(1)}L${ex.toFixed(1)} ${ey.toFixed(1)}"/><path d="M${hx(0.62).toFixed(1)} ${hy(0.62).toFixed(1)}L${ex.toFixed(1)} ${ey.toFixed(1)}L${hx(-0.62).toFixed(1)} ${hy(-0.62).toFixed(1)}"/></svg>` });
}

export const mins = (secs) => (secs / 60 < 9.95 ? (secs / 60).toFixed(1) : Math.round(secs / 60).toString());
export const kms = (m) => (m < 950 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
export const things = (n) => `${n} ${n === 1 ? 'thing' : 'things'}`;
export const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);
