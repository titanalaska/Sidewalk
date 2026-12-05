// The Titan copy line (design 12/3/26), the phone's pure part (lib/titanline.js). The words are the design's, worked on paper:
// the time is whatever the page's short formatter says (here a stand-in), the number picks "1 PDF" or "N PDFs", and the skipped
// names are their own line. A missing field, null, `ok` with nothing skipped and a state this phone does not know draw nothing.
const test = require('node:test');
const assert = require('node:assert');
const L = require('../lib/titanline.js');
const Es = require('../lib/es.js');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmt = (iso) => (iso === '2026-12-05T21:05:00.000-09:00' ? '9:05 PM' : iso === '2026-12-05T01:05:00.000-09:00' ? '1:05 AM' : '');
const T = { state: 'ok', since: null, waiting: 0, skipped: [], at: null };
const text = (h) => h.replace(/<[^>]*>/g, '');
const S9 = '2026-12-05T21:05:00.000-09:00';

test('no line: null, a missing field, ok with nothing skipped, a state this phone does not know', () => {
  assert.strictEqual(L.html(null, fmt, esc), '');
  assert.strictEqual(L.html(undefined, fmt, esc), '');
  assert.strictEqual(L.html('ok', fmt, esc), '');
  assert.strictEqual(L.html(T, fmt, esc), '');
  assert.strictEqual(L.html(Object.assign({}, T, { state: 'sideways', since: S9 }), fmt, esc), '');
  assert.strictEqual(L.html({ state: 'ok' }, fmt, esc), '', 'no skipped field at all');
});

test('waiting: 1 PDF and N PDFs, the time, the retry words', () => {
  assert.strictEqual(text(L.html(Object.assign({}, T, { state: 'waiting', since: S9, waiting: 1 }), fmt, esc)),
    'Titan copy: 1 PDF waiting since 9:05 PM. Trying again every 15 min.');
  assert.strictEqual(text(L.html(Object.assign({}, T, { state: 'waiting', since: S9, waiting: 3 }), fmt, esc)),
    'Titan copy: 3 PDFs waiting since 9:05 PM. Trying again every 15 min.');
});

test('waiting with no time to say leaves "since" out rather than printing a hole', () => {
  assert.strictEqual(text(L.html(Object.assign({}, T, { state: 'waiting', since: null, waiting: 2 }), fmt, esc)),
    'Titan copy: 2 PDFs waiting. Trying again every 15 min.');
});

test('signin, denied and not_set_up', () => {
  assert.strictEqual(text(L.html(Object.assign({}, T, { state: 'signin', since: S9 }), fmt, esc)), 'Titan copy stopped at 9:05 PM: Matt signs in to Microsoft again.');
  assert.strictEqual(text(L.html(Object.assign({}, T, { state: 'denied', since: S9, waiting: 2 }), fmt, esc)), 'Titan copy refused at 9:05 PM: Fieldops cannot write to the Snow folder.');
  assert.strictEqual(text(L.html(Object.assign({}, T, { state: 'not_set_up' }), fmt, esc)), 'Titan copy is not set up.');
});

test('skipped: its own line, 1 vs N, beside any state, the names under data-no-es and escaped', () => {
  const one = L.html(Object.assign({}, T, { skipped: ['12.5.2026 Night Walks Complete Route Sheets.pdf'] }), fmt, esc);
  assert.strictEqual(text(one), '1 PDF could not be copied: 12.5.2026 Night Walks Complete Route Sheets.pdf');
  assert.ok(/<span data-no-es>12\.5\.2026 Night Walks Complete Route Sheets\.pdf<\/span>/.test(one));
  const two = L.html(Object.assign({}, T, { state: 'waiting', since: S9, waiting: 1, skipped: ['a <b>.pdf', 'c.pdf'] }), fmt, esc);
  assert.strictEqual(text(two), 'Titan copy: 1 PDF waiting since 9:05 PM. Trying again every 15 min.2 PDFs could not be copied: a &lt;b&gt;.pdf, c.pdf');
  assert.strictEqual((two.match(/class="titanline/g) || []).length, 2, 'two lines');
  assert.ok(two.indexOf('<b>') === -1);
});

test('Spanish: every sentence reads in Spanish, the file names untouched (drafts, tú)', () => {
  const es = (s) => Es.translateString(s);
  assert.strictEqual(es('Titan copy: 1 PDF waiting since 9:05 PM. Trying again every 15 min.'), 'Copia a Titan: 1 PDF esperando desde las 9:05 PM. Se vuelve a intentar cada 15 min.');
  assert.strictEqual(es('Titan copy: 3 PDFs waiting since 1:05 AM. Trying again every 15 min.'), 'Copia a Titan: 3 PDF esperando desde la 1:05 AM. Se vuelve a intentar cada 15 min.');
  assert.strictEqual(es('Titan copy stopped at 9:05 PM: Matt signs in to Microsoft again.'), 'La copia a Titan se detuvo a las 9:05 PM: Matt tiene que iniciar sesión en Microsoft otra vez.');
  assert.strictEqual(es('Titan copy refused at 9:05 PM: Fieldops cannot write to the Snow folder.'), 'La copia a Titan fue rechazada a las 9:05 PM: Fieldops no puede escribir en la carpeta Snow.');
  assert.strictEqual(es('Titan copy is not set up.'), 'La copia a Titan no está configurada.');
  assert.strictEqual(es('1 PDF could not be copied:'), '1 PDF no se pudo copiar:');
  assert.strictEqual(es('2 PDFs could not be copied:'), '2 PDF no se pudieron copiar:');
});

// Final fix wave (12/5/26). R34: a waiting line with no count to say (the server's waiting below 1, or not a number, as after a
// throw with no count kept) drops the count, never "0 PDFs waiting". R35: a time from another day than the phone's today carries its
// date, the route sheet's own stamp ("12/3 9:05 PM", CrewRouteSheet.stamp); today's stays time only (CrewRouteSheet.clock).
const RS = require('../lib/routesheet.js');
const on = (d, hm) => '2026-12-' + d + 'T' + hm + ':00.000-09:00';

test('waiting with no count to say (below 1, or not a number) drops the count, never "0 PDFs"', () => {
  const line = (w) => text(L.html(Object.assign({}, T, { state: 'waiting', since: S9 }, w), fmt, esc));
  // 0, below 0, a fraction below 1, null, missing, NaN, a word, a number in a string: none is a count of 1 or more.
  [{ waiting: 0 }, { waiting: -2 }, { waiting: 0.5 }, { waiting: null }, { waiting: undefined }, { waiting: NaN }, { waiting: 'x' }, { waiting: '3' }]
    .forEach((w) => assert.strictEqual(line(w), 'Titan copy: waiting since 9:05 PM. Trying again every 15 min.', JSON.stringify(w) + ' ' + String(w.waiting)));
  const bare = Object.assign({}, T, { state: 'waiting', since: S9 });
  delete bare.waiting;                                               // the field not there at all
  assert.strictEqual(text(L.html(bare, fmt, esc)), 'Titan copy: waiting since 9:05 PM. Trying again every 15 min.');
  // No count and no time: both left out.
  assert.strictEqual(text(L.html(Object.assign({}, T, { state: 'waiting', since: null, waiting: 0 }), fmt, esc)), 'Titan copy: waiting. Trying again every 15 min.');
  // 1 and more still say the count (unchanged).
  assert.strictEqual(line({ waiting: 1 }), 'Titan copy: 1 PDF waiting since 9:05 PM. Trying again every 15 min.');
  assert.strictEqual(line({ waiting: 2 }), 'Titan copy: 2 PDFs waiting since 9:05 PM. Trying again every 15 min.');
});

test('a time from another day carries its date ("12/3 9:05 PM"); today\'s stays time only', () => {
  const line = (t, today) => text(L.html(Object.assign({}, T, t), RS.clock, esc, RS.stamp, today));
  // Today 12/5: 9:05 PM tonight prints alone; 9:05 PM on 12/3 is "12/3 9:05 PM" (month 12, day 3, no leading zero).
  assert.strictEqual(line({ state: 'waiting', since: on('05', '21:05'), waiting: 2 }, '2026-12-05'), 'Titan copy: 2 PDFs waiting since 9:05 PM. Trying again every 15 min.');
  assert.strictEqual(line({ state: 'waiting', since: on('03', '21:05'), waiting: 2 }, '2026-12-05'), 'Titan copy: 2 PDFs waiting since 12/3 9:05 PM. Trying again every 15 min.');
  assert.strictEqual(line({ state: 'waiting', since: on('03', '21:05'), waiting: 0 }, '2026-12-05'), 'Titan copy: waiting since 12/3 9:05 PM. Trying again every 15 min.');
  // Just past midnight: 11:50 PM is yesterday's, so it carries 12/5 when the phone's today is 12/6.
  assert.strictEqual(line({ state: 'waiting', since: on('05', '23:50'), waiting: 1 }, '2026-12-06'), 'Titan copy: 1 PDF waiting since 12/5 11:50 PM. Trying again every 15 min.');
  // The stopped and refused lines the same way: 1:05 AM on 12/4 read on 12/5.
  assert.strictEqual(line({ state: 'signin', since: on('04', '01:05') }, '2026-12-05'), 'Titan copy stopped at 12/4 1:05 AM: Matt signs in to Microsoft again.');
  assert.strictEqual(line({ state: 'denied', since: on('03', '21:05'), waiting: 2 }, '2026-12-05'), 'Titan copy refused at 12/3 9:05 PM: Fieldops cannot write to the Snow folder.');
  assert.strictEqual(line({ state: 'signin', since: on('05', '01:05') }, '2026-12-05'), 'Titan copy stopped at 1:05 AM: Matt signs in to Microsoft again.');
  // The whole YYYY-MM-DD decides, not month and day: the same 12/5 a year back is another day (printed 12/5, no year).
  assert.strictEqual(line({ state: 'signin', since: '2025-12-05T21:05:00.000-09:00' }, '2026-12-05'), 'Titan copy stopped at 12/5 9:05 PM: Matt signs in to Microsoft again.');
  // With no since, the time printed is `at`'s, so `at`'s date decides.
  assert.strictEqual(line({ state: 'signin', since: null, at: on('03', '21:05') }, '2026-12-05'), 'Titan copy stopped at 12/3 9:05 PM: Matt signs in to Microsoft again.');
  // A time that is not an iso time prints nothing either way, so no "since" and no date.
  assert.strictEqual(line({ state: 'waiting', since: 'soon', waiting: 1 }, '2026-12-05'), 'Titan copy: 1 PDF waiting. Trying again every 15 min.');
});

test('Spanish: the line with no count, and a time with its date (drafts, tú)', () => {
  const es = (s) => Es.translateString(s);
  assert.strictEqual(es('Titan copy: waiting since 9:05 PM. Trying again every 15 min.'), 'Copia a Titan: esperando desde las 9:05 PM. Se vuelve a intentar cada 15 min.');
  assert.strictEqual(es('Titan copy: waiting. Trying again every 15 min.'), 'Copia a Titan: esperando. Se vuelve a intentar cada 15 min.');
  assert.strictEqual(es('Titan copy: waiting since 12/3 1:05 AM. Trying again every 15 min.'), 'Copia a Titan: esperando desde el 12/3 a la 1:05 AM. Se vuelve a intentar cada 15 min.');
  assert.strictEqual(es('Titan copy: 2 PDFs waiting since 12/3 9:05 PM. Trying again every 15 min.'), 'Copia a Titan: 2 PDF esperando desde el 12/3 a las 9:05 PM. Se vuelve a intentar cada 15 min.');
  assert.strictEqual(es('Titan copy stopped at 12/4 1:05 AM: Matt signs in to Microsoft again.'), 'La copia a Titan se detuvo el 12/4 a la 1:05 AM: Matt tiene que iniciar sesión en Microsoft otra vez.');
  assert.strictEqual(es('Titan copy refused at 12/3 9:05 PM: Fieldops cannot write to the Snow folder.'), 'La copia a Titan fue rechazada el 12/3 a las 9:05 PM: Fieldops no puede escribir en la carpeta Snow.');
  // 12 o'clock is "las" (only 1 o'clock is "la").
  assert.strictEqual(es('Titan copy stopped at 12/4 12:05 AM: Matt signs in to Microsoft again.'), 'La copia a Titan se detuvo el 12/4 a las 12:05 AM: Matt tiene que iniciar sesión en Microsoft otra vez.');
});
