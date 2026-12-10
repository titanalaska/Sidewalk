// The quiz answer outbox (lib/trainoutbox.js): what is sent, what stays, and whose.
const test = require('node:test');
const assert = require('node:assert/strict');
const Outbox = require('../lib/trainoutbox.js');

function mem() { const m = {}; return { m, getItem: (k) => (k in m ? m[k] : null), setItem: (k, x) => { m[k] = String(x); }, removeItem: (k) => { delete m[k]; } }; }
const ans = (n, who, extra) => Object.assign({ quiz: 'sc', level: 1, num: n, said: true, try: 1, crew_id: who || 'C1' }, extra);
function fill(box, count, who) { for (let i = 1; i <= count; i++) box.add(ans(i, who)); }
function recorder(replies) { const calls = []; const f = async (action, body) => { calls.push({ action, body }); const r = replies.shift(); return typeof r === 'function' ? r() : r; }; f.calls = calls; return f; }

test('outbox: 35 queued go as 30 then 5, and nothing else is left', async () => {
  const box = Outbox.make(mem()); fill(box, 35);
  const call = recorder([{ ok: true, written: 30 }, { ok: true, written: 5 }]);
  assert.equal(await box.flush(call, 'C1'), 'sent');
  assert.equal(call.calls[0].action, 'trainAnswers');
  assert.equal(call.calls[0].body.answers.length, 30);
  assert.equal(call.calls[0].body.answers[0].num, 1);
  assert.equal(box.pending('C1').length, 5);
  assert.equal(await box.flush(call, 'C1'), 'sent');
  assert.equal(call.calls[1].body.answers.length, 5);
  assert.equal(call.calls[1].body.answers[0].num, 31);
  assert.equal(box.pending('C1').length, 0);
  assert.equal(await box.flush(call, 'C1'), 'idle');
  assert.equal(call.calls.length, 2);
});
test('outbox: an answer is sent as the server takes it, with no crew_id', async () => {
  const box = Outbox.make(mem()); box.add(ans(4));
  const call = recorder([{ ok: true }]);
  await box.flush(call, 'C1');
  assert.deepEqual(call.calls[0].body, { answers: [{ quiz: 'sc', level: 1, num: 4, said: true, try: 1 }] });
});
test('outbox: network and busy keep everything and say retry; an unreadable reply too', async () => {
  for (const code of ['network', 'busy', 'error']) {
    const box = Outbox.make(mem()); fill(box, 3);
    assert.equal(await box.flush(recorder([{ ok: false, code, reason: 'x' }]), 'C1'), 'retry', code);
    assert.equal(box.pending('C1').length, 3, code);
  }
  const box = Outbox.make(mem()); fill(box, 2);
  assert.equal(await box.flush(async () => { throw new Error('boom'); }, 'C1'), 'retry');
  assert.equal(box.pending('C1').length, 2);
});
test('outbox: signin keeps everything and says signin', async () => {
  const box = Outbox.make(mem()); fill(box, 3);
  assert.equal(await box.flush(recorder([{ ok: false, code: 'signin' }]), 'C1'), 'signin');
  assert.equal(box.pending('C1').length, 3);
});
test('outbox: a refusal (invalid) drops the 30 sent and keeps the 5', async () => {
  const box = Outbox.make(mem()); fill(box, 35);
  assert.equal(await box.flush(recorder([{ ok: false, code: 'invalid', reason: 'Unknown quiz' }]), 'C1'), 'dropped');
  const left = box.pending('C1');
  assert.equal(left.length, 5);
  assert.equal(left[0].num, 31);
  const b2 = Outbox.make(mem()); fill(b2, 1);
  assert.equal(await b2.flush(recorder([{ ok: false, code: 'conflict' }]), 'C1'), 'dropped');
  assert.equal(b2.pending('C1').length, 0);
});
test('outbox: answers added while a call is out stay', async () => {
  const box = Outbox.make(mem()); fill(box, 2);
  const call = recorder([() => { box.add(ans(9)); return { ok: true }; }]);
  await box.flush(call, 'C1');
  assert.deepEqual(box.pending('C1').map((e) => e.num), [9]);
});
test("outbox: another person's answers are never sent, and survive their flush untouched", async () => {
  const store = mem(); const box = Outbox.make(store);
  fill(box, 2, 'A'); fill(box, 3, 'B');
  const call = recorder([{ ok: true }]);
  assert.equal(await box.flush(call, 'B'), 'sent');
  assert.equal(call.calls[0].body.answers.length, 3);
  assert.deepEqual(box.pending('A').map((e) => e.num), [1, 2]);
  assert.equal(box.pending('B').length, 0);
  assert.equal(await box.flush(recorder([]), 'nobody'), 'idle');
  assert.equal(await box.flush(recorder([]), undefined), 'idle');
});
test('outbox: an entry with no crew_id is not stored', () => {
  const box = Outbox.make(mem());
  assert.equal(box.add({ quiz: 'sc', level: 1, num: 1, said: true, try: 1 }), false);
  assert.equal(box.add(ans(1, 'C1', { crew_id: '' })), false);
  assert.equal(box.add(null), false);
  assert.equal(box.pending('C1').length, 0);
});
test('outbox: the 501st add drops the oldest, whoever\'s it was', () => {
  const store = mem(); const box = Outbox.make(store);
  box.add(ans(1, 'A'));
  for (let i = 2; i <= 500; i++) box.add(ans(i, 'B'));
  assert.equal(JSON.parse(store.m['snow-train-outbox']).length, 500);
  assert.equal(box.pending('A').length, 1);
  box.add(ans(501, 'B'));
  assert.equal(JSON.parse(store.m['snow-train-outbox']).length, 500);
  assert.equal(box.pending('A').length, 0);
  assert.equal(box.pending('B')[0].num, 2);
  assert.equal(box.pending('B').at(-1).num, 501);
});
test('outbox: forget empties the key; sign-out does not need it (entries persist in the same storage)', () => {
  const store = mem(); const box = Outbox.make(store); fill(box, 2);
  assert.ok('snow-train-outbox' in store.m);
  assert.equal(Outbox.make(store).pending('C1').length, 2);
  box.forget();
  assert.equal('snow-train-outbox' in store.m, false);
  assert.equal(box.pending('C1').length, 0);
});
test('outbox: a broken stored value, or a storage that throws, reads as empty and never throws', () => {
  const s = mem(); s.m['snow-train-outbox'] = '{not json'; assert.equal(Outbox.make(s).pending('C1').length, 0);
  s.m['snow-train-outbox'] = '{"a":1}'; assert.equal(Outbox.make(s).pending('C1').length, 0);
  const bad = { getItem() { throw new Error('private'); }, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('x'); } };
  const box = Outbox.make(bad);
  assert.equal(box.pending('C1').length, 0);
  assert.equal(box.add(ans(1)), false);
  assert.doesNotThrow(() => box.forget());
  assert.equal(Outbox.make(null).add(ans(1)), false);
});
test('outbox: retry waits 3 s, 10 s, 30 s, then 60 s', () => {
  const box = Outbox.make(mem());
  assert.deepEqual([0, 1, 2, 3, 4, 20].map((n) => box.nextDelay(n)), [3000, 10000, 30000, 60000, 60000, 60000]);
});
test('outbox: the page default is bound to window.localStorage when there is one', () => {
  assert.equal(typeof Outbox.add, 'function');
  assert.equal(Outbox.KEY, 'snow-train-outbox');
  assert.equal(Outbox.pending('C1').length, 0);   // node has no localStorage: reads empty
});
