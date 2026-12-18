// Present view, most missed today, counted (lib/trainpresent.js). Pure ordering; made-up crew ids only.
const test = require('node:test');
const assert = require('node:assert/strict');
const Present = require('../lib/trainpresent.js');

// A made-up quiz of 9 statements. Odd numbers are true (yes), even are false, so a wrong answer is said !== yes.
const stmts = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ n, yes: n % 2 === 1, es: 'e' + n, en: 'e' + n, fix_es: '', fix_en: '' }));
const bank = { QUIZZES: [{ id: 'q', en: 'Q', es: 'Q', levels: { 1: stmts } }] };
const DAY = '2026-12-11';
let seqNo = 0;
// said = what the person tapped (true = Si). right() / wrong() build it against the statement's key.
function row(crew, num, wrong, over) {
  const yes = num % 2 === 1;
  return Object.assign({ kind: 'answer', crew_id: crew, quiz: 'q', level: 1, num: num, said: wrong ? !yes : yes, try: 1,
    at: DAY + 'T09:00:00', seq: ++seqNo }, over || {});
}
const ids = (o) => o.map((x) => x.n);
const crew = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7'];

// Paper: 7 people answer #4, 5 wrong -> 5/7 = .714. #7: 7 answer, 4 wrong -> .571. #1: 7 answer, 3 wrong -> .4286.
// #2: 2 answer, none wrong -> 0, but answered, so it comes before the five nobody answered (3,5,6,8,9, quiz order).
function scene() {
  const rows = [];
  crew.forEach((c, i) => {
    rows.push(row(c, 4, i < 5));
    rows.push(row(c, 7, i < 4));
    rows.push(row(c, 1, i < 3));
  });
  rows.push(row('C1', 2, false), row('C2', 2, false));
  return rows;
}

test('order: 7 people over 9 statements, #4 is missed by 5 of 7 and leads', () => {
  const o = Present.order(bank, 'q', 1, scene(), DAY, null);
  assert.deepEqual(ids(o), [4, 7, 1, 2, 3, 5, 6, 8, 9]);
  assert.deepEqual(o[0], { n: 4, missed: 5, answered: 7 });
  assert.deepEqual(o[1], { n: 7, missed: 4, answered: 7 });
  assert.deepEqual(o[2], { n: 1, missed: 3, answered: 7 });
  assert.deepEqual(o[3], { n: 2, missed: 0, answered: 2 });
  assert.deepEqual(o[4], { n: 3, missed: 0, answered: 0 });
});

test('order: no answers at all gives the quiz order', () => {
  assert.deepEqual(ids(Present.order(bank, 'q', 1, [], DAY, null)), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('order: a right second answer the same day does not undo a wrong first one', () => {
  // C1 first says wrong on #4 (seq lower), then right on try 2 (seq higher): still missed, one person answered.
  const first = row('C1', 4, true), second = row('C1', 4, false, { try: 2 });
  const o = Present.order(bank, 'q', 1, [second, first], DAY, null);   // handed over out of order on purpose
  assert.deepEqual(o[0], { n: 4, missed: 1, answered: 1 });
  // And the other way round: right first, wrong later is NOT a miss (first answer counts).
  const r1 = row('C2', 6, false), r2 = row('C2', 6, true, { try: 2 });
  const p = Present.order(bank, 'q', 1, [r1, r2], DAY, null);
  assert.deepEqual(p[0], { n: 6, missed: 0, answered: 1 });
});

test("order: yesterday's answers are ignored", () => {
  const old = [row('C1', 4, true, { at: '2026-12-10T21:00:00' }), row('C2', 4, true, { at: '2026-12-10T22:00:00' })];
  assert.deepEqual(ids(Present.order(bank, 'q', 1, old, DAY, null)), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const mixed = old.concat([row('C3', 9, true)]);
  const o = Present.order(bank, 'q', 1, mixed, DAY, null);
  assert.deepEqual(o[0], { n: 9, missed: 1, answered: 1 });
  assert.equal(o.filter((x) => x.n === 4)[0].answered, 0);
});

test('order: with hereIds set, people who are not here are ignored', () => {
  const rows = [row('C1', 4, true), row('C2', 4, true), row('C3', 4, false), row('Z9', 4, true), row('Z8', 4, true)];
  const o = Present.order(bank, 'q', 1, rows, DAY, ['C1', 'C2', 'C3']);
  assert.deepEqual(o[0], { n: 4, missed: 2, answered: 3 });
  const all = Present.order(bank, 'q', 1, rows, DAY, null);
  assert.deepEqual(all[0], { n: 4, missed: 4, answered: 5 });
});

test('order: a tie on the ratio goes to more missed, then quiz order', () => {
  // #2: 1 of 2 = .5, #3: 2 of 4 = .5, #5: 2 of 4 = .5, #1: 0 of 1 = 0. Same ratio -> #3 and #5 (missed 2) before #2 (missed 1);
  // #3 before #5 by quiz order; #1 answered but 0 comes next, then the unanswered 4,6,7,8,9.
  const rows = [row('C1', 2, true), row('C2', 2, false)];
  ['C1', 'C2', 'C3', 'C4'].forEach((c, i) => { rows.push(row(c, 3, i < 2)); rows.push(row(c, 5, i < 2)); });
  rows.push(row('C1', 1, false));
  assert.deepEqual(ids(Present.order(bank, 'q', 1, rows, DAY, null)), [3, 5, 2, 1, 4, 6, 7, 8, 9]);
});

test('order: rows of another quiz or level are ignored', () => {
  const rows = [row('C1', 4, true, { quiz: 'other' }), row('C1', 4, true, { level: 2 })];
  assert.deepEqual(ids(Present.order(bank, 'q', 1, rows, DAY, null)), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('isOpen: false until the view is built', () => {
  assert.equal(Present.isOpen(), false);
});

// I4 (final review 12/11/26): closeSignedIn() shuts a Present a signed-in trainer opened and leaves the signed-out TV picker alone.
// On paper: openPicker({ signedIn: true }) -> isOpen true -> closeSignedIn() -> false; openPicker({ signedIn: false }) -> closeSignedIn() -> still true;
// the explicit close() then ends it. Each close() calls the opts.sync once (the Back stack).
test('closeSignedIn closes a signed-in Present only; the signed-out TV picker stays', () => {
  const made = {};
  const fakeEl = () => ({ innerHTML: '', id: '', setAttribute() {}, addEventListener() {}, remove() { delete made.el; }, classList: { toggle() {} } });
  global.document = {
    getElementById: () => made.el || null,
    createElement: () => { made.el = fakeEl(); return made.el; },
    body: { appendChild() {} }, activeElement: null, addEventListener() {}, removeEventListener() {},
  };
  let syncs = 0;
  try {
    Present.openPicker({ signedIn: true, sync: () => { syncs++; } });
    assert.equal(Present.isOpen(), true);
    Present.closeSignedIn();
    assert.equal(Present.isOpen(), false);
    assert.equal(syncs, 2);   // one when it opened, one when it closed
    Present.openPicker({ signedIn: false, sync: () => { syncs++; } });
    Present.closeSignedIn();
    assert.equal(Present.isOpen(), true);
    Present.close();
    assert.equal(Present.isOpen(), false);
  } finally { delete global.document; }
});

// Retired statements (12/17/26): pretrip level 1 keeps #5 in the bank for the record, but it is never listed. Needs CrewTraining as the page has it.
globalThis.CrewTraining = require('../lib/training.js');
test('order: a retired statement is never listed (pretrip 1 -> n 1,2,3,4,6)', () => {
  const real = require('../lib/trainbank.js');
  assert.deepEqual(ids(Present.order(real, 'pretrip', 1, [], DAY, null)), [1, 2, 3, 4, 6]);
  const withRetired = { QUIZZES: [{ id: 'q', en: 'Q', es: 'Q', levels: { 1: stmts.map((s) => (s.n === 5 ? Object.assign({}, s, { retired: true }) : s)) } }] };
  assert.deepEqual(ids(Present.order(withRetired, 'q', 1, [], DAY, null)), [1, 2, 3, 4, 6, 7, 8, 9]);
});

// Class mode (Task 5, 12/17/26): where Next and Back take the class. On paper, Pre-trip L1 asks 1, 2, 3, 4, 6 (5 retired):
//   Next from 1 -> 2; from 4 -> 6 (5 skipped); from 6 (the last) -> null = the results screen; from the results -> nowhere (undefined).
//   Back from 2 -> 1; from 6 -> 4; from 1 (the first) -> nowhere; from the results -> 6 (the last). A number not in the list -> nowhere.
test('classStep: Next and Back over the live statements, the results screen after the last', () => {
  const nums = [1, 2, 3, 4, 6];
  assert.equal(Present.classStep(nums, 1, 1), 2);
  assert.equal(Present.classStep(nums, 4, 1), 6);
  assert.equal(Present.classStep(nums, 6, 1), null);
  assert.equal(Present.classStep(nums, null, 1), undefined);
  assert.equal(Present.classStep(nums, 2, -1), 1);
  assert.equal(Present.classStep(nums, 6, -1), 4);
  assert.equal(Present.classStep(nums, 1, -1), undefined);
  assert.equal(Present.classStep(nums, null, -1), 6);
  assert.equal(Present.classStep(nums, 5, 1), undefined);
  assert.equal(Present.classStep([], null, -1), undefined);
});
