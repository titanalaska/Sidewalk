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
