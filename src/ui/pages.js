// The pages after a lesson, and the page that says what is real.

import { h, icon, mins, things } from './dom.js';
import { verdict } from '../engine/plan.js';

export function resultPage(app, { guide, trip, result }) {
  const n = guide.moments.length, bad = result.wrong.length;
  // Say nothing about tomorrow to a person in the 24-hour test.
  if (app.trial) return page('result', [h('div.score', {}, tick(true), h('p.big', {}, 'Done.')), h('p', {}, 'Please give the device back.'), h('div.act', {}, h('button', { type: 'button', id: 'done', onclick: () => app.go('plan') }, 'Practise it again'))]);
  const again = result.wrong.map((k) => guide.moments[k]);
  return page('result', [
    h('div.score', {}, tick(bad === 0), h('p.big', {}, bad ? `${n - bad} of ${n} right the first time.` : `All ${n} right the first time.`)),
    h('p.sentence.ink', {}, guide.sentence),
    h('p', {}, `You did this in ${result.seconds} seconds. ${again.length ? `The one to watch is ${again[0].where}: ${again[0].brief}.` : ''}`),
    h('h2', {}, 'Being right now proves little'),
    h('p', {}, 'Almost everyone is right a minute after practice. The cold check tomorrow has no help in it. It decides if you can leave the phone in the bag.'),
    h('div.act', {}, h('button.main', { type: 'button', id: 'remind', onclick: () => remind(app, trip, guide) }, 'Put the check in my calendar'),
      h('button', { type: 'button', id: 'way-back', onclick: () => { app.go('plan'); app.plan.setTrip(trip.to, trip.from); } }, 'Plan the way back'),
      h('button', { type: 'button', id: 'see-city', onclick: () => app.go('city') }, 'See what this opens'),
      h('button', { type: 'button', id: 'done', onclick: () => app.go('plan') }, 'Done')),
  ]);
}

export function verdictPage(app, { guide, trip, result, cold }) {
  const n = guide.moments.length, wrong = result.wrong.map((k) => guide.moments[k]), rule = verdict({ wrong: wrong.length, cold }), go = rule === 'go';
  const alarms = guide.moments.filter((m) => m.miss?.alarm && m.miss.minutes >= 1);
  const body = go ? [h('p', {}, 'You got every turn right with no help, hours after you learned them. Keep the phone in the bag as a backup.')]
    : !cold ? [h('p', {}, wrong.length ? `${n - wrong.length} of ${n} right.` : `All ${n} right.`, ' But it is too soon to count. Memory is only tested after a gap. Try again tomorrow, before you leave.')]
      : [h('p', {}, `${n - wrong.length} of ${n} right. The rule is fixed before the test: one wrong turn means you take the phone.`)];
  return page('verdict', [
    h('div.score', {}, tick(!wrong.length), h('p.big', {}, { go: 'Go without the phone.', 'take the phone': 'Take the phone today.', 'not yet': 'Not yet.', 'too soon': 'Good so far.' }[rule])),
    ...body,
    wrong.length ? h('ol.moves.red', {}, wrong.map((m) => h('li', {}, h('b.num', {}, m.index + 1), h('span.what', {}, h('span.where', {}, m.where), h('span.do', {}, m.act)), m.miss?.minutes >= 1 ? h('span.cost', {}, `miss: ${Math.round(m.miss.minutes)} min`) : null))) : null,
    alarms.length ? h('div', {}, h('h2', {}, 'If you see one of these, you missed a turn'), h('ul.alarms', {}, alarms.map((m) => h('li', {}, h('b', {}, m.miss.alarm.name), ` after ${m.where}. Stop somewhere safe and turn back.`)))) : null,
    h('div.act', {}, wrong.length ? h('button.main', { type: 'button', id: 'fix', onclick: () => app.learn(guide, { id: trip.id, mode: 'learn' }) }, 'Practise it again') : null,
      h('button', { type: 'button', id: 'way-back', onclick: () => { app.go('plan'); app.plan.setTrip(trip.to, trip.from); } }, 'Plan the way back'), h('button', { type: 'button', id: 'see-city', onclick: () => app.go('city') }, 'See my city'), h('button', { type: 'button', id: 'done', onclick: () => app.go('plan') }, 'Done')),
    h('p.small', {}, 'Roads close and signs change. What you see on the road is always right and the map can be wrong.'),
  ]);
}

export function realPage(app) {
  const { meta, buildings: B, marks } = app.area, c = meta.counts || {}, pct = (v) => (v < 10 ? v.toFixed(1) : Math.round(v));
  let tall = 0; for (const q of B.code) if (q) tall++;
  const src = [0, 0, 0]; for (const q of B.src) src[q]++;
  const row = (sample, title, text) => h('li', {}, h(`span.sample.${sample}`), h('div', {}, h('b', {}, title), h('p', {}, text)));
  return page('real', [
    h('h1', {}, 'What is real here?'),
    h('p', {}, `Solid lines come from a map. Dots are a guess. This page lists both, so that you know what to trust. Map date: ${nice(meta.mapDate)}.`),
    h('h2', {}, 'From the map'),
    h('ul.facts', {},
      row('road', 'Streets, one-way rules and turn bans', 'Real shapes and directions from OpenStreetMap, through Overture Maps. A new diversion will not be here.'),
      row('wall', `${B.count.toLocaleString('en-IN')} building outlines`, `${pct((src[0] / B.count) * 100)} % from OpenStreetMap, ${pct((src[1] / B.count) * 100)} % from Google Open Buildings, ${pct((src[2] / B.count) * 100)} % from Microsoft. The last two are read from aerial pictures by a computer.`),
      row('floors', `${tall.toLocaleString('en-IN')} building heights (${pct((tall / B.count) * 100)} %)`, 'Drawn with solid tops, and with floor lines where the number of floors is mapped.'),
      row('mark', `${marks.all.length.toLocaleString('en-IN')} landmarks`, 'Yellow. Names can be old. Tap a landmark in a lesson to correct its name or to say that it is gone.')),
    h('h2', {}, 'Not known, so it is dotted or left out'),
    h('ul.facts', {},
      row('dots', `Height of ${pct(100 - (tall / B.count) * 100)} % of the buildings`, 'These walls fade out in dots. The ground floor is real. The rest is not known.'),
      row('dots', 'Flyover and metro pillars', `Dotted unless mapped. Flyovers are drawn ${meta.deck || 6.2} m high and the metro ${meta.metroDeck} m high. Both numbers are assumed.`),
      row('none', 'Traffic, parked cars, people, shop fronts and hills', 'Not drawn. The ground is flat here. The real one is not.'),
      row('none', 'Road width', 'Mostly set by the kind of road and by the gap between buildings, because few widths are mapped.')),
    h('h2', {}, 'Our own numbers'),
    h('ul.facts', {},
      row('none', 'Minutes', 'Typical daytime speed for each kind of road, set to match published city averages. No live traffic.'),
      row('none', 'Things to remember', 'Our model: people carry on by default and store only the exceptions. It rests on published studies of route memory, but it has not been tested on riders in Bengaluru yet.')),
    h('p.small', {}, 'Map data © OpenStreetMap contributors and Overture Maps Foundation, under ODbL. Buildings also from Google Open Buildings and Microsoft (ODbL). Places from Meta, Microsoft, PinMeTo, DAC and Uberall (CDLA-Permissive-2.0) and AllThePlaces (CC0). Fonts: Kalam and Hanken Grotesk (OFL). Everything you do stays on this device.'),
    h('div.act', {}, h('button.main', { type: 'button', id: 'done', onclick: () => app.go('plan') }, 'Back to the map'), h('button', { type: 'button', id: 'wipe', onclick: (e) => { if (e.currentTarget.dataset.sure) { app.memory.wipe(); app.plan.options = null; app.go('plan'); } else { e.currentTarget.dataset.sure = '1'; e.currentTarget.textContent = 'Tap again to delete what I learned'; } } }, 'Delete what I learned')),
  ]);
}

const nice = (d) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : 'not known');
const tick = (ok) => h(`span.tick${ok ? '' : '.cross'}`, { html: ok ? '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M8 36Q16 40 24 52Q34 26 58 8"/></svg>' : '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M14 12Q30 30 50 52M50 12Q34 30 14 52"/></svg>' });

export function page(name, kids) { return h(`div.paper.${name}`, { tabindex: -1 }, kids); }

// A calendar file is the simplest reminder that needs no account and no server.
export function calendarFile(trip, guide, when, stamp) {
  const z = (d) => d.toISOString().replace(/[-:]|\.\d+/g, ''), esc = (t) => t.replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const fold = (l) => l.replace(/(.{70})(?=.)/g, '$1\r\n '); // long lines must be folded
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//By Heart//EN', 'BEGIN:VEVENT', `UID:${stamp.getTime()}@by-heart`, `DTSTAMP:${z(stamp)}`, `DTSTART:${z(when)}`, `DTEND:${z(new Date(when.getTime() + 5 * 60e3))}`,
    `SUMMARY:${esc(`Cold check: ${trip.from.name} to ${trip.to.name}`)}`, `DESCRIPTION:${esc(`Open By Heart and ride it once with no help, before you leave. ${things(guide.moments.length)} to remember, about ${mins(guide.moments.length * 10 + 20)} minutes.`)}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Cold check', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}

function remind(app, trip, guide) {
  const at = h('input', { type: 'datetime-local', 'aria-label': 'When' }), t = new Date(app.memory.now() + 24 * 3600e3);
  t.setHours(8, 0, 0, 0);
  at.value = new Date(t.getTime() - t.getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
  const box = h('div.sheet.small-sheet', { role: 'dialog', 'aria-label': 'Reminder' });
  box.append(h('div.sheet-head', {}, h('h2', {}, 'Just before you leave'), h('button.round', { type: 'button', 'aria-label': 'Close', onclick: () => box.remove() }, icon('close'))), h('p', {}, 'Pick a time at least eight hours from now.'), at,
    h('button.main', { type: 'button', id: 'save-ics', onclick: () => {
      const file = new Blob([calendarFile(trip, guide, new Date(at.value), new Date(app.memory.now()))], { type: 'text/calendar' }), url = URL.createObjectURL(file);
      const a = h('a', { href: url, download: 'cold-check.ics' }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 20000); box.remove();
    } }, 'Save the calendar file'));
  document.body.append(box); at.focus();
}
