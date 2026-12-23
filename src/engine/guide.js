// Turns a route into what a person has to keep in mind: a few moments, each
// with something to see, something to do, and what happens if it is missed.

import { BRIDGE, CIRCLE, RANK, RING, norm180 } from './graph.js';
import { missCost } from './route.js';

const LONG = [[/\bKengal Hanumanthaiah\b/, 'KH'], [/\bKrishna ?Rajendra\b/i, 'KR'], [/\bHAL Old Airport Road\b/, 'Old Airport Road'], [/\bSrinagar - Kanyakumari Highway\b/, 'Outer Ring Road']];
// Bengaluru people say "KR Road", not "Krishna Rajendra Road".
export function say(name) {
  let n = name || '';
  for (const [re, to] of LONG) n = n.replace(re, to);
  return n;
}

const TAIL = /(,| -| \(| Bangalore| Bengaluru| Karnataka).*$/i;
// "The Pride Hotel Bangalore" is "The Pride Hotel" to anyone who is there.
export const sayMark = (name) => { const t = name.replace(TAIL, '').trim(); return t.length > 3 ? t : name; };
// "Shell" alone could be anything. In Bengaluru it is the Shell petrol bunk.
export const callMark = (mark) => { if (mark.own) return mark.name; const n = sayMark(mark.name); return /gas_station|fuel|petrol/.test(mark.kind) && !/petrol|fuel|bunk|pump|station|service/i.test(n) ? `${n} petrol bunk` : n; };

export const side = (a) => (a < -30 ? 'left' : a > 30 ? 'right' : a < -8 ? 'slight left' : a > 8 ? 'slight right' : 'straight');

// What is there to see at a junction? `ways` are the headings that matter.
export function sights(area, x, y, inHeading, angle, max = 95) {
  const out = [];
  for (const { mark, dist } of area.marks.near(x, y, max)) {
    const b = norm180((Math.atan2(mark.x - x, mark.y - y) * 180) / Math.PI - inHeading);
    // A sight ahead, or on the side of the turn, helps more than one behind you.
    const onSide = mark.r > 90 ? 0.9 : Math.abs(b) < 40 ? 1 : Math.abs(angle) > 30 && Math.sign(b) === Math.sign(angle) && Math.abs(b) < 125 ? 1 : Math.abs(b) < 100 ? 0.8 : 0.5;
    // Long names and names with numbers in them are hard to spot and to keep.
    const plain = /\d{3}/.test(mark.name) || mark.name.length > 44 ? 0.6 : 1;
    out.push({ mark, dist, bearing: b, score: mark.weight * plain * onSide * Math.exp(-dist / 70) });
  }
  out.sort((p, q) => q.score - p.score);
  // The same place is often listed twice with two spellings.
  const key = (m) => m.name.toLowerCase().replace(/^the /, '').split(/[^a-z0-9]+/)[0];
  return out.filter((s, i) => !out.slice(0, i).some((t) => key(t.mark) === key(s.mark) && Math.hypot(t.mark.x - s.mark.x, t.mark.y - s.mark.y) < 90));
}

// "The second ramp on the left": count similar choices on the same side that
// come up shortly before the right one. They are traps.
function trapsBefore(route, step, angle, back = 170) {
  const out = [];
  for (const s of route.steps) {
    const gap = step.at - s.at;
    if (gap <= 5 || gap > back || s.exit.mem >= 0.4) continue;
    const e = s.J.exits.find((x) => x !== s.exit && !x.uturn && Math.sign(x.angle) === Math.sign(angle) && Math.abs(x.angle) > 12 && x.rank - step.exit.rank < 1.6 && x.rank < 6.5);
    if (e) out.push({ exit: e, gap, step: s });
  }
  return out;
}
const NTH = ['', 'first', 'second', 'third', 'fourth'];

function ringName(g, step) {
  for (const v of step.exit.via) if (g.flags(v) & RING && /circle|square|junction/i.test(g.name(v))) return say(g.name(v));
  return '';
}

// One moment = one thing to remember.
export function describeMoment(area, route, m) {
  const g = area.graph, first = m.steps[0], last = m.steps[m.steps.length - 1];
  const at = g.line(first.d).at(-1), hin = g.hIn[first.d];
  const angle = norm180(g.hOut[last.exit.d] - hin);
  const x = first.exit, kind = m.steps.length > 1 ? 'pair' : x.kind;
  const ring = ringName(g, first) || ringName(g, last), isRing = m.steps.some((s) => s.exit.via.some((v) => g.flags(v) & CIRCLE));
  const place = g.junctionName.get(first.J.cluster) || ring;
  const see = sights(area, at[0], at[1], hin, angle);
  const onto = say(g.name(last.exit.d)), from = say(g.name(first.d));
  const s = side(angle), go = Math.abs(angle) > 150 ? 'make a U-turn' : Math.abs(angle) > 30 ? `turn ${s}` : s === 'straight' ? 'go straight on' : `keep ${s.split(' ')[1]}`;
  const onDeck = g.flags(first.d) & BRIDGE || g.line3(first.d).at(-1)[2] > 2;
  const turning = Math.abs(angle) > 12 && !isRing && !['flyover', 'below', 'underpass', 'above', 'pair'].includes(kind);
  const traps = turning ? trapsBefore(route, first, angle) : [], nth = traps.length && traps.length < 4 ? NTH[traps.length + 1] : '';
  const hand = angle < 0 ? 'left' : 'right';
  let act, short;
  if (kind === 'flyover') { act = 'Take the flyover'; short = 'Flyover: up'; }
  else if (kind === 'below') { act = `Stay below the flyover${s === 'straight' ? '' : `, ${s.replace('slight ', '')} side`}`; short = 'Flyover: stay below'; }
  else if (kind === 'underpass') { act = 'Take the underpass'; short = 'Underpass: down'; }
  else if (kind === 'above') { act = 'Do not take the underpass'; short = 'Underpass: stay up'; }
  else if (kind === 'pair') {
    const a1 = side(first.exit.angle).replace('slight ', ''), a2 = side(last.exit.angle).replace('slight ', '');
    act = a1 === a2 ? `Go ${a1}, then ${a2} again at once` : `Go ${a1}, then ${a2} at once`; short = a1 === a2 ? `${cap(a1)}, ${a2} again` : `${cap(a1)}, then ${a2}`;
  } else if (onDeck && Math.abs(angle) > 8 && Math.abs(angle) < 75) { act = `Take the ${nth ? `${nth} ` : ''}ramp on the ${hand}`; short = nth ? `${cap(nth)} ramp ${hand}` : `Ramp ${hand}`; }
  else if (isRing) { act = Math.abs(angle) > 30 ? `Go ${s}, round the island` : 'Go straight on, round the island'; short = `Circle: ${Math.abs(angle) > 150 ? 'back' : s.replace('slight ', '')}`; }
  else if (nth && Math.abs(angle) > 30 && Math.abs(angle) < 150) { act = `Take the ${nth} ${s}`; short = `${cap(nth)} ${s}`; }
  else { act = cap(go); short = cap(go.replace('turn ', '')); }
  // The same move after the place name: "KH Circle: right".
  const brief = { flyover: 'up the flyover', below: 'stay below the flyover', underpass: 'down the underpass', above: 'not the underpass' }[kind] || short.replace(/^Circle: /, '').replace(/^./, (c) => c.toLowerCase());
  const where = place || (onDeck && /flyover|bridge/i.test(from) ? from.replace(/ Ramp$/, '') : '') || (see[0] && see[0].score > 0.15 ? callMark(see[0].mark) : '') || onto || from || 'the junction';
  return {
    at: m.at, x: at[0], y: at[1], heading: hin, angle, kind, act, short, brief, where, onto, from,
    named: Boolean(place), place, sights: see.slice(0, 6), deck: Boolean(onDeck), ring: isRing,
    steps: m.steps, exits: exitsOf(area, first), lit: Boolean(first.J.lit), traps, cluster: first.J.cluster,
  };
}

const cap = (t) => t[0].toUpperCase() + t.slice(1);

// The choices a rider sees, merged when two are really one road.
export function exitsOf(area, step) {
  const g = area.graph, out = [];
  for (const e of [...step.J.exits].sort((a, b) => a.angle - b.angle)) {
    if (e.uturn && e !== step.exit) continue;
    const same = out.find((q) => Math.abs(q.angle - e.angle) < 45 && g.sameRoad(q.exit, e));
    if (same) { if (e === step.exit) { same.exit = e; same.right = true; } continue; }
    const see = g.look(e.d);
    out.push({ exit: e, angle: e.angle, name: say(g.name(e.d)), right: e === step.exit, flyover: see.flyover, underpass: see.underpass, big: e.rank <= 4 });
  }
  return out;
}

// What if you miss it? Where do you end up, what tells you, how do you recover?
// Orienteers call the thing that tells you a "catching feature".
export function describeMiss(area, route, moment, noticeAfter = 400) {
  const g = area.graph, k = route.decisions.indexOf(moment.steps[0]);
  const miss = missCost(g, route, k, noticeAfter);
  if (!miss) return null;
  let run = 0, alarm = null;
  const path = [], road = say(g.name(miss.wrong.d));
  const offer = (a) => { if (!alarm || a.score > alarm.score) alarm = a; };
  const own = new Set([road, moment.from, moment.onto]);
  for (const d of [...miss.wrong.via, ...miss.drift]) {
    for (const p of g.line(d)) {
      const q = path[path.length - 1];
      if (q) {
        run += Math.hypot(p[0] - q[0], p[1] - q[1]);
        // Passing over or across a main road is the clearest alarm of all.
        for (const c of mainRoadsCrossed(area, q, p, d)) {
          if (!own.has(c.name) && run > 50) offer({ text: c.over ? `you pass over ${c.name}` : `you cross ${c.name}`, name: c.name, after: run, x: p[0], y: p[1], score: 0.95 * Math.exp(-run / 700) });
        }
      }
      path.push(p);
      if (!q || run < 60) continue;
      for (const { mark, dist } of area.marks.near(p[0], p[1], 45)) {
        if (mark.weight < 0.55 || moment.sights.some((s) => s.mark.id === mark.id && s.score > 0.15) || mark.name === road) continue;
        offer({ text: `you pass ${callMark(mark)}`, name: callMark(mark), mark, after: run, x: mark.x, y: mark.y, score: mark.weight * Math.exp(-dist / 60) * Math.exp(-run / 700) });
      }
    }
  }
  return { ...miss, minutes: miss.extraSecs / 60, alarm, road, path, edges: [...miss.wrong.via, ...miss.drift] };
}

// Main roads that a short piece of travel passes over or across.
function mainRoadsCrossed(area, p, q, d) {
  const g = area.graph, out = [], grid = area.mainGrid || (area.mainGrid = mainGrid(g));
  const deck = g.flags(d) & BRIDGE;
  for (const [a, b, e] of grid.near(p, q)) {
    if (e === d >> 1 || !g.edgeName[e]) continue;
    const s = cross(p, q, a), t = cross(p, q, b), u = cross(a, b, p), v = cross(a, b, q);
    if (s * t < 0 && u * v < 0) out.push({ name: say(g.names[g.edgeName[e]]), over: Boolean(deck && !(g.edgeFlags[e] & BRIDGE)) });
  }
  return out;
}
const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function mainGrid(g, cell = 60) {
  const map = new Map();
  for (let e = 0; e < g.E; e++) {
    if (RANK[g.edgeClass[e]] > 3) continue;
    const l = g.line(2 * e);
    for (let i = 1; i < l.length; i++) {
      const n = Math.ceil(Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]) / (cell / 2)) || 1;
      let last = null;
      for (let k = 0; k <= n; k++) {
        const key = Math.floor((l[i - 1][0] + ((l[i][0] - l[i - 1][0]) * k) / n) / cell) * 100003 + Math.floor((l[i - 1][1] + ((l[i][1] - l[i - 1][1]) * k) / n) / cell);
        if (key !== last) { if (!map.has(key)) map.set(key, []); map.get(key).push([l[i - 1], l[i], e]); last = key; }
      }
    }
  }
  return {
    near(p, q) {
      const seen = new Set(), out = [], n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / (cell / 2)) || 1;
      for (let k = 0; k <= n; k++) {
        const key = Math.floor((p[0] + ((q[0] - p[0]) * k) / n) / cell) * 100003 + Math.floor((p[1] + ((q[1] - p[1]) * k) / n) / cell);
        if (seen.has(key)) continue;
        seen.add(key);
        for (const s of map.get(key) || []) out.push(s);
      }
      return out;
    },
  };
}

// The whole plan for one trip.
export function makeGuide(area, route) {
  const moments = route.moments.map((m) => describeMoment(area, route, m));
  moments.forEach((m, i) => { m.index = i; m.miss = describeMiss(area, route, m); });
  return { route, moments, sentence: moments.map((m) => m.short).join('. ') + '.' };
}
