const test = require('node:test');
const assert = require('node:assert');
const T = require('../lib/training.js');

test('every quiz is complete in both languages', () => {
  const ids = new Set();
  for (const z of T.list()) {
    assert.ok(!ids.has(z.id), 'unique id ' + z.id); ids.add(z.id);
    assert.ok(Number.isInteger(z.v) && z.v >= 1);
    assert.ok(z.title.en && z.title.es);
    assert.ok(z.questions.length >= 8, z.id + ' has enough questions');
    z.questions.forEach((q, i) => {
      const where = z.id + ' #' + (i + 1);
      assert.ok(q.q.en && q.q.es, where + ' question');
      assert.ok(q.why.en && q.why.es, where + ' why');
      assert.ok(q.a.length >= 2 && q.a.length <= 4, where + ' answers');
      q.a.forEach(a => assert.ok(a.en && a.es, where + ' answer text'));
      assert.ok(Number.isInteger(q.ok) && q.ok >= 0 && q.ok < q.a.length, where + ' ok');
      assert.strictEqual(new Set(q.a.map(a => a.en)).size, q.a.length, where + ' no repeated answer');
    });
  }
});

test('right answers are not all in one spot', () => {
  for (const z of T.list()) {
    const spots = new Set(z.questions.map(q => q.ok));
    assert.ok(spots.size >= 2, z.id);
  }
});

test('grade: all right passes, 80% is the line', () => {
  for (const z of T.list()) {
    const n = z.questions.length, right = z.questions.map(q => q.ok);
    assert.strictEqual(T.grade(z, right).score, n);
    assert.strictEqual(T.grade(z, right).passed, true);
    const need = Math.ceil(0.8 * n - 1e-9);   // the fewest right answers that pass
    const miss = (k) => right.map((ok, i) => (i < k ? (ok + 1) % z.questions[i].a.length : ok));
    const g = T.grade(z, miss(n - need));
    assert.strictEqual(g.score, need); assert.strictEqual(g.passed, true, z.id + ' ' + need + '/' + n + ' passes');
    const h = T.grade(z, miss(n - need + 1));
    assert.strictEqual(h.passed, false, z.id + ' ' + (need - 1) + '/' + n + ' does not');
    assert.deepStrictEqual(h.marks.slice(0, n - need + 2), [...Array(n - need + 1).fill(false), true]);
  }
});

test('grade refuses a missing or bad answer', () => {
  const z = T.get('night'), right = z.questions.map(q => q.ok);
  assert.ok(T.grade(z, right.slice(1)).error);
  const holes = right.slice(); holes[3] = null; assert.ok(T.grade(z, holes).error);
  const out = right.slice(); out[0] = 9; assert.ok(T.grade(z, out).error);
  assert.strictEqual(T.result(z, holes, 'es', 'x'), null);
});

test('result row carries what the server needs', () => {
  const z = T.get('melt'), r = T.result(z, z.questions.map(q => q.ok), 'es', '2026-12-09T15:00:00-09:00');
  assert.deepStrictEqual(Object.keys(r).sort(), ['answers', 'done_at', 'lang', 'passed', 'quiz', 'score', 'total', 'v']);
  assert.strictEqual(r.lang, 'es'); assert.ok(T.validResult(r));
  assert.ok(!T.validResult({ quiz: 'melt', score: 5, total: 4 }));
});

test('best: current version, then a pass, then the higher score, then newer', () => {
  const v = T.get('trailer').v;
  const rows = [
    { quiz: 'trailer', v: v - 1, score: 10, total: 10, passed: true, done_at: '2026-12-01' },
    { quiz: 'trailer', v, score: 6, total: 10, passed: false, done_at: '2026-12-09T01' },
    { quiz: 'trailer', v, score: 8, total: 10, passed: true, done_at: '2026-12-09T02' },
    { quiz: 'trailer', v, score: 8, total: 10, passed: true, done_at: '2026-12-09T03' },
    { quiz: 'app', v: 1, score: 10, total: 10, passed: true, done_at: '2026-12-09T04' },
  ];
  assert.strictEqual(T.best(rows, 'trailer').done_at, '2026-12-09T03');
  assert.strictEqual(T.best(rows, 'night'), null);
});

test('every picture a quiz names is drawn, and picture answers are labelled 1, 2, 3 in order', () => {
  let n = 0;
  for (const z of T.list()) for (const q of z.questions) {
    if (q.pic) { n++; assert.ok(T.pic(q.pic).startsWith('<svg'), z.id + ' ' + q.pic); }
    if (q.a.some(a => a.pic)) {
      n++;
      q.a.forEach((a, k) => { assert.ok(T.pic(a.pic).startsWith('<svg'), z.id + ' ' + a.pic); assert.strictEqual(a.en, String(k + 1)); });
    }
  }
  assert.ok(n >= 7, 'there are picture questions');
  for (const name of Object.keys(T.PICS)) assert.ok(!/[A-Za-z]{3,}<\/text>|<text/.test(T.PICS[name]), name + ' has no words in it');
});
