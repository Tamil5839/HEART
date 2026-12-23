// Read the answers of the five-person test and write the report. This was fixed
// before the first answer. Only the rule in src/engine/trial.js decides. The
// other tables cannot change the decision: they show what to improve.
// Usage: node scripts/results.mjs by-heart-24h.csv     the file that the test saves
//        node scripts/results.mjs trial.json           the documents of the page store
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { PEOPLE, RULE, TRIPS, decide, outside, score, testPoints, usable } from '../src/engine/trial.js';

const HOUR = 3600e3, SURE = 7, SMOOTH = 25, KNEW = ['No', 'Partly', 'Yes'], WAY = { heart: 'By Heart', map: 'plain map' };
const real = PEOPLE.filter((p) => !p.trial), when = (t) => new Date(t).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short', hour: '2-digit', minute: '2-digit' });

// --- reading. Both readers give the same thing: one entry for each person and trip.
const entry = (p, trip, way, c, points) => ({ id: p.id, trip, way, first: p.plan[0][0] === trip, done: Boolean(c.tested), learned: c.learned, tested: c.tested, hours: (c.tested - c.learned) / HOUR, sure: c.sure, knew: c.knows ?? 0, rounds: c.rounds ?? 0, starts: c.starts ?? 0, fps: c.shown ? Math.round(c.frames / c.shown) : c.fps, screen: c.screen || '', saw: c.note || '', points });

// docs: { P1A: { answers, learned, tested, ... }, pictures: { A1: 'good', ... } }. all: { A: test points, B: test points }
export function fromStore(docs, all) {
  return PEOPLE.flatMap((p) => p.plan.map(([t, way]) => {
    const c = docs[p.id + t] || {}, turns = all[t].filter((q) => q.type === 'turn').map((q) => q.n);
    return entry(p, t, way, c, usable(all[t], docs.pictures || {}, t).map((q) => ({ n: q.n, place: q.place, type: q.type, answer: q.answer, given: c.answers?.[q.n], slip: way === 'heart' && q.type === 'turn' ? (c.missed || []).includes(turns.indexOf(q.n)) : null })));
  }));
}
export function fromCsv(text) {
  const rows = [[]]; let cell = '', quoted = false;
  const end = () => { rows.at(-1).push(cell); cell = ''; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch !== '"') cell += ch; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else if (ch === '"') quoted = true;
    else if (ch === ',') end(); else if (ch === '\n') { end(); rows.push([]); } else if (ch !== '\r') cell += ch;
  }
  if (cell || rows.at(-1).length) end(); else rows.pop();
  const head = rows.shift(), list = rows.map((r) => Object.fromEntries(head.map((k, i) => [k, r[i]]))), time = (v) => (v ? Date.parse(v) : undefined);
  return PEOPLE.flatMap((p) => p.plan.map(([t, way]) => {
    const mine = list.filter((r) => r.person === p.id && r.trip === t), r = mine[0] || {};
    if (mine.some((x) => x.way !== way)) throw new Error(`${p.id}, trip ${t}: the file says ${r.way}, the plan says ${way}`);
    return entry(p, t, way, { learned: time(r.learned_at), tested: time(r.tested_at), sure: r.sure ? Number(r.sure) : undefined, knows: Math.max(0, KNEW.indexOf(r.knew_the_way)), rounds: Number(r.rounds || 0), starts: Number(r.starts || 0), fps: r.fps ? Number(r.fps) : undefined, screen: r.screen, note: r.saw },
      mine.map((x) => ({ n: Number(x.point), place: x.place, type: x.type, answer: x.answer, given: x.given, slip: x.wrong_in_lesson === '' ? null : x.wrong_in_lesson === '1' })));
  }));
}

// --- the report
const right = (q) => q.given === q.answer, marks = (e) => score(e.points, Object.fromEntries(e.points.map((q) => [q.n, q.given])));
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
const share = (list) => (list.length ? `${list.filter(right).length} of ${list.length}` : 'nobody');

export function report(entries) {
  const of = (p) => Object.fromEntries(entries.filter((e) => e.id === p.id).map((e) => [e.way, e])), done = (p) => Object.values(of(p)).every((e) => e.done);
  const five = real.filter((p) => !p.later), out = ['# The 24-hour test'], say = (...t) => out.push(...t.filter(Boolean));
  const result = (people) => decide(people.map((p) => ({ heart: marks(of(p).heart), map: marks(of(p).map) })));
  const early = five.every(done) ? result(five) : null, people = early?.act === 'more' && real.every(done) ? real : five;
  if (!early) {
    const state = (e) => (e.done ? 'done' : !e.learned ? 'not learned yet' : `test it from ${when(e.learned + RULE.hours[0] * HOUR)} to ${when(e.learned + RULE.hours[1] * HOUR)}`);
    say(`${five.filter(done).length} of 5 people are done. The results stay hidden until all five are done.`, table(['Person', 'First trip', 'Second trip'], five.map((p) => [p.id, ...entries.filter((e) => e.id === p.id).map((e) => `${e.trip}: ${state(e)}`)])));
  } else {
    const d = people === five ? early : result(people), mine = entries.filter((e) => people.some((p) => p.id === e.id)), heart = mine.filter((e) => e.way === 'heart'), map = mine.filter((e) => e.way === 'map'), all = (list) => list.flatMap((e) => e.points);
    const nine = (e) => (marks(e).right / marks(e).of) * 9, lead = people.map((p) => nine(of(p).heart) - nine(of(p).map)), total = lead.reduce((a, b) => a + b, 0);
    let as = 0; for (let k = 0; k < 2 ** lead.length; k++) if (lead.reduce((s, v, i) => s + ((k >> i) & 1 ? v : -v), 0) >= total - 1e-9) as++;
    say(`**${d.text}**`, `${d.more} of ${d.n} people were better with By Heart. In all it is ${Math.abs(d.gain)} answers ${d.gain < 0 ? 'behind' : 'ahead'}. Every answer right: By Heart ${d.heart} of ${d.n}, plain map ${d.map} of ${d.n}.${d.gain > 0 ? ` If both ways were equally good, chance alone would still give a lead like this or a bigger one in ${as} of ${2 ** lead.length} cases.` : ''}`,
      table(['Person', 'First', 'By Heart', 'Plain map', 'Lead'], people.map((p, i) => { const { heart: h, map: m } = of(p); return [p.id, h.first ? 'By Heart' : 'Plain map', `${marks(h).right} of ${marks(h).of} (trip ${h.trip})`, `${marks(m).right} of ${marks(m).of} (trip ${m.trip})`, `${lead[i] > 0 ? '+' : ''}${Math.round(lead[i] * 10) / 10}`]; })));
    const who = (text, f, more = (e) => e.trip) => { const l = mine.filter(f); return l.length ? `- ${text}: ${l.map((e) => `${e.id} (${more(e)})`).join(', ')}.` : ''; };
    const care = [who(`Tested outside ${RULE.hours[0]} to ${RULE.hours[1]} hours`, (e) => outside(e.hours), (e) => `${e.trip}, ${e.hours.toFixed(1)} h`), who('Knew a trip', (e) => e.knew > 0, (e) => `${e.trip}, ${KNEW[e.knew].toLowerCase()}`), who('Started a trip twice', (e) => e.starts > 1), who('Did not reach the end of the lesson in the two minutes', (e) => e.way === 'heart' && !e.rounds), who('The street was not smooth', (e) => e.fps < SMOOTH, (e) => `${e.trip}, ${e.fps} pictures a second`)].filter(Boolean);
    say('## Read this with care', care.length ? care.join('\n') : 'Nothing unusual.');

    const places = [...new Map(all(mine).map((q) => [q.place + q.n, q])).keys()], at = (list, key, t) => list.filter((e) => e.trip === t).flatMap((e) => e.points.filter((q) => q.place + q.n === key));
    const rows = Object.keys(TRIPS).flatMap((t) => places.map((key) => ({ t, key, h: at(heart, key, t), m: at(map, key, t) }))).filter((r) => r.h.length + r.m.length && [...r.h, ...r.m].some((q) => !right(q))).sort((a, b) => b.h.filter((q) => !right(q)).length - a.h.filter((q) => !right(q)).length || b.m.filter((q) => !right(q)).length - a.m.filter((q) => !right(q)).length);
    say('## Where people went wrong', 'Improve the places at the top first. Only two or three people learned each trip in each way, so one row is a hint and not a proof.',
      rows.length ? table(['Place', 'Right answer', 'By Heart: right', 'They said', 'Plain map: right', 'They said'], rows.map(({ t, h, m }) => { const q = h[0] || m[0], said = (l) => [...new Set(l.filter((x) => !right(x)).map((x) => x.given))].join(', ') || '-'; return [`${t}${q.n} ${q.place}${q.type === 'turn' ? '' : ' (no turn)'}`, q.answer, share(h), said(h), share(m), said(m)]; })) : 'Nobody made a mistake.');
    const kind = (list, type) => share(all(list).filter((q) => q.type === type));
    say('## Turns, and places without a turn', table(['', 'By Heart', 'Plain map'], [['The five decisions', kind(heart, 'turn'), kind(map, 'turn')], ['"Straight on" places', kind(heart, 'carry on'), kind(map, 'carry on')]]));

    const lost = (e) => marks(e).right < marks(e).of, risky = (list) => list.filter((e) => e.sure >= SURE && lost(e)), mean = (list) => (list.reduce((s, e) => s + (e.sure ?? 0), 0) / list.length).toFixed(1);
    say('## Sure, but wrong', `The dangerous case: a person is sure (${SURE} to 10) and still has a wrong answer. This person would leave the phone in the bag and get lost.`,
      table(['', 'By Heart', 'Plain map'], [['How sure, on average', mean(heart), mean(map)], ['Sure, but wrong', ...[heart, map].map((l) => `${risky(l).length} of ${l.length}${risky(l).length ? ` (${risky(l).map((e) => `${e.id} said ${e.sure}, ${marks(e).right} of ${marks(e).of} right`).join('; ')})` : ''}`)]]));
    const turns = all(heart).filter((q) => q.slip !== null), slips = turns.filter((q) => q.slip), clean = turns.filter((q) => !q.slip);
    say('## Mistakes in the lesson', slips.length ? `Turns that were wrong in the lesson: ${share(slips)} were right the next day. Turns that were right in the lesson: ${share(clean)}.` : 'Nobody made a mistake in the lesson, or nobody reached the questions.');
    const saw = mine.filter((e) => e.saw); if (saw.length) say('## What they saw in their head', saw.map((e) => `- ${e.id}, ${WAY[e.way]}, trip ${e.trip}: ${e.saw.replace(/\s+/g, ' ')}`).join('\n'));
  }
  const zero = entries.filter((e) => e.id === 'P0' && e.learned); // from day one on: P0 finds the weak points
  if (zero.length) say('## P0, the person who runs the test', 'This does not count.', table(['Trip', 'Way', 'Right', 'Sure', 'Hours after', 'Times to the end of the lesson', 'Pictures a second', 'Screen', 'Wrong', 'Note'], zero.map((e) => [e.trip, WAY[e.way], e.done ? `${marks(e).right} of ${marks(e).of}` : 'not asked yet', e.sure ?? '-', e.done ? e.hours.toFixed(1) : '-', e.way === 'heart' ? e.rounds : '-', e.fps ?? '-', e.screen || '-', e.points.filter((q) => q.given !== undefined && !right(q)).map((q) => `${q.n} ${q.place}: said ${q.given}, right is ${q.answer}`).join('; ') || '-', e.saw.replace(/\s+/g, ' ') || '-'])));
  return `${out.join('\n\n')}\n`;
}

// The test points of both trips, made in the same way as in the app.
export async function points() {
  const [{ loadArea, spot }, { findRoute, snapBoth }, { makeGuide }] = await Promise.all([import('./area.mjs'), import('../src/engine/route.js'), import('../src/engine/guide.js')]);
  const area = loadArea(), at = (name) => { const p = spot(area, name); return snapBoth(area.snapper, p.x, p.y, 250); };
  return Object.fromEntries(Object.entries(TRIPS).map(([id, t]) => [id, testPoints(area, makeGuide(area, findRoute(area.graph, at(t.from), at(t.to), { price: 60 })))]));
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const file = process.argv[2]; if (!file) { console.error('Usage: node scripts/results.mjs by-heart-24h.csv'); process.exit(1); }
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  if (text.startsWith('person,')) console.log(report(fromCsv(text)));
  else { // { P1A: {...} }, or a list of { id, data }, also one on each line
    let j; try { j = JSON.parse(text); } catch { j = text.split('\n').filter((l) => l.startsWith('{"')).map((l) => JSON.parse(l)); }
    const list = Array.isArray(j) ? j : j.docs; console.log(report(fromStore(list ? Object.fromEntries(list.filter((d) => d.id && d.data).map((d) => [d.id, d.data])) : j, await points())));
  }
}
