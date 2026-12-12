// Task 7b (12/11/26): the Day box says why it is empty. dayBox(days, sel) -> { html, disabled }, days oldest first as CT.trainingDays gives them.
const test = require('node:test');
const assert = require('node:assert/strict');
const store = {};
global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
global.document = { getElementById: () => null, querySelector: () => null };
global.window = { scrollTo() {} };
const UI = require('../lib/trainingui.js');
const CT = require('../lib/training.js');
const BANK = require('../lib/trainbank.js');

test('no rows and no day picked: the only option reads No class days yet and the box is disabled', () => {
  const days = CT.trainingDays([], [], BANK);
  assert.deepEqual(days, []);
  assert.deepEqual(UI.dayBox(days, ''), { html: '<option value="">No class days yet</option>', disabled: true });
});

test('one non-staff answer on 12/9: the Day placeholder plus a 12/9 option, not disabled', () => {
  const q = BANK.QUIZZES[0], s = q.levels[1][0];
  const rows = [{ id: 'R1', seq: 1, kind: 'answer', crew_id: 'C01', quiz: q.id, level: 1, num: s.n, said: s.yes, try: 1, at: '2026-12-09T09:00:00-09:00' }];
  const days = CT.trainingDays(rows, [], BANK);
  assert.deepEqual(days, ['2026-12-09']);
  assert.deepEqual(UI.dayBox(days, ''), { html: '<option value="">Day</option><option value="2026-12-09">12/9</option>', disabled: false });
});

test('a picked day keeps the box on even with no training days; days list newest first', () => {
  assert.equal(UI.dayBox([], '2026-12-08').disabled, false);
  assert.equal(UI.dayBox(['2026-12-08', '2026-12-09'], '').html, '<option value="">Day</option><option value="2026-12-09">12/9</option><option value="2026-12-08">12/8</option>');
});
