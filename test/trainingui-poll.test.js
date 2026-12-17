// Task 6 (12/11/26): the class line, worked on paper. classLines(rows, hereIds, day, bank) gives one entry per quiz LEVEL that anyone
// among the Here people started on `day`: { quiz, level, done, answering, notStarted }.
//   done = the person's newest try of that level is finished and its last answer falls on that day;
//   answering = that newest try has an answer on that day but is not finished;
//   notStarted = every other Here person (no answer on that day for that level, or the answers are from another day).
// Bank (lib/trainbank.js): pretrip L1 asks 5 statements (1,2,3,4,6: #5 is retired, so the helper skips it); btclock L1 5 and L2 5.
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
global.document = { getElementById: () => null, querySelector: () => null };
global.window = { scrollTo() {} };
const UI = require('../lib/trainingui.js');
const BANK = require('../lib/trainbank.js');

let seq = 0;
function answers(crew, quiz, level, count, day, tryN) {
  const q = BANK.QUIZZES.find((x) => x.id === quiz), out = [];
  q.levels[level].filter((x) => x.retired !== true).slice(0, count).forEach((s) => { seq++; out.push({ id: 'R' + seq, seq, kind: 'answer', crew_id: crew, quiz, level, num: s.n, said: s.yes, try: tryN || 1, at: day + 'T09:00:00-09:00' }); });
  return out;
}
const TODAY = '2026-12-12', YEST = '2026-12-11';
const lines = (rows, here, day) => UI.classLines(rows, here, day || TODAY, BANK);

test('8 people Here, Pre-trip L1: 5 finished today, 2 part way, 1 untouched -> 5 done, 2 answering, 1 not started', () => {
  const rows = [];
  ['C01', 'C02', 'C03', 'C04', 'C05'].forEach((id) => rows.push(...answers(id, 'pretrip', 1, 5, TODAY)));
  ['C06', 'C07'].forEach((id) => rows.push(...answers(id, 'pretrip', 1, 1, TODAY)));
  const out = lines(rows, ['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08']);
  assert.deepEqual(out, [{ quiz: 'pretrip', level: 1, done: 5, answering: 2, notStarted: 1 }]);   // no line for any other quiz or level
});

test('a try finished yesterday counts as not started today', () => {
  const rows = [...answers('C01', 'pretrip', 1, 5, YEST), ...answers('C02', 'pretrip', 1, 2, TODAY), ...answers('C03', 'pretrip', 1, 2, YEST)];
  // C01 finished yesterday -> not started; C02 two answers today -> answering; C03 unfinished from yesterday -> not started.
  assert.deepEqual(lines(rows, ['C01', 'C02', 'C03']), [{ quiz: 'pretrip', level: 1, done: 0, answering: 1, notStarted: 2 }]);
});

test('a level nobody among Here started today gets no line; neither does a person who is not Here', () => {
  const rows = [...answers('C01', 'pretrip', 1, 5, YEST), ...answers('C09', 'pretrip', 1, 5, TODAY)];   // C09 finished today but is not Here
  assert.deepEqual(lines(rows, ['C01', 'C02']), []);
});

test('a two-level quiz gives one line per level started, in level order', () => {
  const rows = [...answers('C01', 'btclock', 1, 5, TODAY), ...answers('C01', 'btclock', 2, 1, TODAY), ...answers('C02', 'btclock', 1, 5, TODAY)];
  // L1: C01 and C02 done. L2: C01 answering, C02 not started.
  assert.deepEqual(lines(rows, ['C01', 'C02']), [
    { quiz: 'btclock', level: 1, done: 2, answering: 0, notStarted: 0 },
    { quiz: 'btclock', level: 2, done: 0, answering: 1, notStarted: 1 }]);
});

test('lines follow the quiz order of the bank, and the day argument picks the day', () => {
  const rows = [...answers('C01', 'btclock', 1, 5, YEST), ...answers('C01', 'pretrip', 1, 5, YEST)];
  assert.deepEqual(lines(rows, ['C01'], YEST).map((l) => l.quiz), ['pretrip', 'btclock']);
  assert.deepEqual(lines(rows, ['C01'], TODAY), []);
});
