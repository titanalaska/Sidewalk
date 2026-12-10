// The crew training record in Spanish, against the REAL page (R25). The model comes from the real CrewTraining over a small bank,
// the HTML from the real CrewTrainSheet, and every text node outside a data-no-es element goes through SnowEs.translateString:
// none may still hold an English word. (The first draft translated bare strings that never occur as nodes, and four rules were dead.)
const test = require('node:test');
const assert = require('node:assert/strict');
const Es = require('../lib/es.js');
const T = require('../lib/training.js');
const S = require('../lib/trainsheet.js');

const BANK = {
  CHECKOFFS: [{ id: 'here', en: 'Here', es: 'Aqui' }, { id: 'sc', en: 'Shovel Command', es: 'Shovel Command' }],
  QUIZZES: [
    { id: 'q', en: 'General quiz', es: 'Examen general', levels: {
      1: [{ n: 1, yes: true, en: 'Tap Arrived.', es: 'Toca Llegue.' }, { n: 2, yes: false, en: 'Ice melt first.', es: 'Derretidor primero.' }, { n: 3, yes: true, en: 'Vest on.', es: 'Chaleco.' }],
      2: [{ n: 1, yes: false, en: 'Wait.', es: 'Espera.' }, { n: 2, yes: true, en: 'Call.', es: 'Llama.' }],
      3: [{ n: 1, yes: true, en: 'Third.', es: 'Tercero.' }] } },
    { id: 'r', en: 'Trailer quiz', es: 'Examen del trailer', levels: { 1: [{ n: 1, yes: true, en: 'Chain it.', es: 'Encadena.' }] } }
  ]
};
const at = (day, hm) => '2026-12-' + day + 'T' + (hm || '09:00') + ':00.000-09:00';
const ans = (seq, crew, quiz, level, tryN, num, said, when) => ({ seq, id: 'TR-' + seq, kind: 'answer', crew_id: crew, quiz, level, try: tryN, num, said, at: when });
const chk = (seq, crew, item, on, when, by) => ({ seq, id: 'TR-' + seq, kind: 'check', crew_id: crew, item, on, at: when, by_name: by });
const fresh = (seq, crew, quiz, level, tryN, when) => ({ seq, id: 'TR-' + seq, kind: 'fresh', crew_id: crew, quiz, level, try: tryN, at: when });
const CREW = [{ id: 'C1', name: 'Ana Pike' }, { id: 'C2', name: 'Bo Rivera' }];
const ROWS = [
  // Ana q L1 try 1: n1 right, n2 right (said false), n3 wrong -> 2 of 3, missed 3. Then try 2: 3 of 3 (finished). q L2 try 1: one of two (not finished).
  ans(1, 'C1', 'q', 1, 1, 1, true, at('12')), ans(2, 'C1', 'q', 1, 1, 2, false, at('12')), ans(3, 'C1', 'q', 1, 1, 3, false, at('12')),
  fresh(4, 'C1', 'q', 1, 2, at('12', '10:00')),
  ans(5, 'C1', 'q', 1, 2, 1, true, at('12', '10:01')), ans(6, 'C1', 'q', 1, 2, 2, false, at('12', '10:02')), ans(7, 'C1', 'q', 1, 2, 3, true, at('12', '10:03')),
  ans(8, 'C1', 'q', 2, 1, 1, false, at('12', '11:00')),
  chk(9, 'C1', 'here', true, at('12', '09:55'), 'Ben'),
  // Bo: a failed first try with two misses on the trailer quiz (0 of 1 -> one miss), a check-off
  ans(10, 'C2', 'r', 1, 1, 1, false, at('12', '12:00')),
  chk(11, 'C2', 'sc', true, at('12', '13:30'), 'Cy')
];

// Text nodes outside a data-no-es element, from the HTML string: walk tags with a stack; every element with data-no-es holds its subtree.
function nodes(html) {
  const out = [];
  const re = /<(\/?)([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g;
  let m, held = 0; const stack = [];
  const unesc = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  html = html.replace(/<style>[\s\S]*?<\/style>/, '');
  while ((m = re.exec(html))) {
    if (m[4] !== undefined) { if (!held && m[4].trim()) out.push(unesc(m[4])); continue; }
    if (/^(br|hr|img)$/i.test(m[2])) continue;
    if (m[1]) { const was = stack.pop(); if (was) held--; } else { const h = /data-no-es/.test(m[3]) ? 1 : 0; stack.push(h); held += h; }
  }
  return out;
}
// An English word is one the node had and its Spanish still has (a word the engine left alone), apart from the clock's AM / PM, the
// byline's name, the one-word No (the same in Spanish) and the level tag's N.
const ALLOWED = /^(AM|PM|Matt|Walsh|No|N\d*)$/;
function englishLeft(html) {
  const bad = [];
  nodes(html).forEach((n) => {
    const es = Es.translateString(n), had = new Set(n.match(/[A-Za-z]+/g) || []);
    (es.match(/[A-Za-z]+/g) || []).filter((w) => had.has(w) && !ALLOWED.test(w)).forEach((w) => bad.push(JSON.stringify(n) + ' -> ' + JSON.stringify(es) + ' (' + w + ')'));
  });
  return bad;
}

test('the day page, translated node by node, keeps no English word', () => {
  const model = T.dayModel(ROWS, CREW, [], '2026-12-12', BANK);
  const html = S.dayHtml(model, BANK);
  // the page really holds the lines this test is about (so an empty walk cannot pass)
  const all = nodes(html);
  assert.ok(all.indexOf('2 of 3') !== -1 && all.indexOf('missed 3') !== -1 && all.indexOf('try 2') !== -1 && all.indexOf('1 of 2 answered (not finished)') !== -1, JSON.stringify(all));
  assert.deepEqual(englishLeft(html), []);
});

test('the season page, translated node by node, keeps no English word', () => {
  const html = S.everyoneHtml(T.everyoneModel(ROWS, CREW, [], BANK, 100), BANK);
  const all = nodes(html);
  assert.ok(all.indexOf('then') !== -1 && all.indexOf('not finished') !== -1 && all.indexOf('not started') !== -1 && all.indexOf('not open yet') !== -1, JSON.stringify(all));
  assert.deepEqual(englishLeft(html), []);
  assert.deepEqual(englishLeft(S.everyoneHtml(T.everyoneModel([], [], [], BANK, null), BANK)), []);
});

test('the real phrases read in Spanish, worked by hand', () => {
  const t = Es.translateString;
  assert.equal(t('2 of 3'), '2 de 3');
  assert.equal(t('missed 3'), 'incorrectas: 3');
  assert.equal(t('missed 3, 7'), 'incorrectas: 3, 7');
  assert.equal(t('try 2'), 'intento 2');
  assert.equal(t('L1'), 'N1');
  assert.equal(t('1 of 2 answered (not finished)'), '1 de 2 respondidas (sin terminar)');
  assert.equal(t('then'), 'luego');
  assert.equal(t('Key'), 'Respuestas');
  assert.equal(t('Saturday, December 12, 2026'), 'sábado, 12 de diciembre de 2026');
  assert.equal(t('Prepared by Matt Walsh'), 'Preparado por Matt Walsh');
  assert.equal(t('Unknown check-off item'), 'Punto de revisión desconocido');
});
