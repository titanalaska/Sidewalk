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
// Class mode (Task 4, 12/17/26; review focus 3): while a class holds a phone the server refuses an answer to a question the class has not
// reached with code 'class'. That is for good until the trainer moves: sending it again would be refused again, for ever.
test('a class refusal drops the entry, never retries', async () => {
  const box = Outbox.make(mem()); box.add(ans(4));
  const call = recorder([{ ok: false, code: 'class', reason: 'Wait for Matt' }, { ok: true }]);
  assert.equal(await box.flush(call, 'C1'), 'dropped');
  assert.equal(box.pending('C1').length, 0);
  assert.equal(call.calls.length, 1);                       // one call: not asked again
  assert.equal(await box.flush(call, 'C1'), 'idle');
  assert.equal(call.calls.length, 1);
});
test('a class refusal of a batch halves it: the answers the class took go in, only the refused one is dropped', async () => {
  // [1,2] refused (2 is ahead of the class) -> [1] taken, [2] refused alone: dropped. 3 calls, nothing left.
  const box = Outbox.make(mem()); fill(box, 2);
  const refuse = { ok: false, code: 'class', reason: 'Wait for Matt' };
  const call = recorder([refuse, { ok: true }, refuse]);
  assert.equal(await box.flush(call, 'C1'), 'sent');
  assert.deepEqual(call.calls.map((c) => c.body.answers.map((a) => a.num)), [[1, 2], [1], [2]]);
  assert.equal(box.pending('C1').length, 0);
});
test('outbox: signin keeps everything and says signin', async () => {
  const box = Outbox.make(mem()); fill(box, 3);
  assert.equal(await box.flush(recorder([{ ok: false, code: 'signin' }]), 'C1'), 'signin');
  assert.equal(box.pending('C1').length, 3);
});
test('outbox: a refusal (invalid) drops the 30 sent and keeps the 5', async () => {
  const box = Outbox.make(mem()); fill(box, 35);
  assert.equal(await box.flush(async () => ({ ok: false, code: 'invalid', reason: 'Unknown quiz' }), 'C1'), 'dropped');   // every one refused alone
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

// ---- fix round 1 (R31) ----
test('outbox: a transient refusal keeps every entry (R31 table)', async () => {
  const table = { pending_card: 'signin', not_on_roster: 'signin', forbidden: 'retry', moved: 'retry', weird_new_code: 'retry', signin: 'signin' };
  for (const code of Object.keys(table)) {
    const box = Outbox.make(mem()); fill(box, 3);
    assert.equal(await box.flush(recorder([{ ok: false, code, reason: 'x' }]), 'C1'), table[code], code);
    assert.equal(box.pending('C1').length, 3, code);
  }
});
test('outbox: a reply with ok:false and no code is retry and keeps everything', async () => {
  const box = Outbox.make(mem()); fill(box, 2);
  assert.equal(await box.flush(recorder([{ ok: false }]), 'C1'), 'retry');
  assert.equal(box.pending('C1').length, 2);
});
test('outbox: one bad answer among 30: the 29 are sent and removed, only the bad one is dropped, in 11 calls', async () => {
  const box = Outbox.make(mem()); fill(box, 30);
  const seen = [];
  const call = async (action, body) => {
    seen.push(body.answers.map((a) => a.num));
    return body.answers.some((a) => a.num === 17) ? { ok: false, code: 'invalid', reason: 'Unknown statement' } : { ok: true };
  };
  assert.equal(await box.flush(call, 'C1'), 'sent');
  assert.equal(box.pending('C1').length, 0);
  // By paper (halves are floor(n/2) first): 30 bad; 15 (1-15) ok; 15 (16-30) bad; 7 (16-22) bad; 3 (16-18) bad; [16] ok;
  // [17,18] bad; [17] bad, dropped; [18] ok; 4 (19-22) ok; 8 (23-30) ok. 11 calls.
  assert.equal(seen.length, 11);
  const sentOk = seen.filter((s) => !s.includes(17)).flat().sort((a, b) => a - b);
  assert.deepEqual(sentOk, Array.from({ length: 30 }, (_, i) => i + 1).filter((n) => n !== 17));
});
test('outbox: every answer refused alone says dropped and empties the box; a single refused entry is not split further', async () => {
  const box = Outbox.make(mem()); fill(box, 3);
  // 3 -> [1] invalid, dropped; [2,3] invalid -> [2] invalid, [3] invalid: 5 calls in all.
  const more = recorder([{ ok: false, code: 'invalid' }, { ok: false, code: 'invalid' }, { ok: false, code: 'invalid' }, { ok: false, code: 'invalid' }, { ok: false, code: 'invalid' }]);
  assert.equal(await box.flush(more, 'C1'), 'dropped');
  assert.equal(more.calls.length, 5);
  assert.equal(box.pending('C1').length, 0);
});
test('outbox: halving stops at once when the signal goes (the rest stays)', async () => {
  const box = Outbox.make(mem()); fill(box, 4);
  const call = recorder([{ ok: false, code: 'invalid' }, { ok: true }, { ok: false, code: 'network' }]);
  assert.equal(await box.flush(call, 'C1'), 'retry');
  assert.deepEqual(box.pending('C1').map((e) => e.num), [3, 4]);
});
test('outbox: two flushes started together for one person call once and both get the same answer', async () => {
  const box = Outbox.make(mem()); fill(box, 2);
  let n = 0, release;
  const gate = new Promise((r) => { release = r; });
  const call = async () => { n++; await gate; return { ok: true }; };
  const p1 = box.flush(call, 'C1'), p2 = box.flush(call, 'C1');
  assert.equal(p1, p2);
  release();
  assert.deepEqual([await p1, await p2], ['sent', 'sent']);
  assert.equal(n, 1);
  assert.equal(await box.flush(call, 'C1'), 'idle');   // the guard let go
  const other = Outbox.make(mem()); fill(other, 1, 'A'); fill(other, 1, 'B');
  const q = recorder([{ ok: true }, { ok: true }]);
  await Promise.all([other.flush(q, 'A'), other.flush(q, 'B')]);
  assert.equal(q.calls.length, 2);   // two people do not share a guard
});

// I1 (final review 12/10/26): a phone whose storage refuses the write (full, or blocked) must not lose the answer. It waits in this
// page's memory, is sent by the same flush (same person, same batches, same halving) and leaves memory when the server takes it.
function full(limit) {   // a storage that refuses any write longer than `limit` characters (no limit given: refuses every write)
  const m = {};
  return { m, getItem: (k) => (k in m ? m[k] : null), removeItem: (k) => { delete m[k]; },
    setItem: (k, x) => { if (limit === undefined || String(x).length > limit) throw new Error('QuotaExceededError'); m[k] = String(x); } };
}
test('outbox I1: a storage that refuses every write: the answer waits in memory and is still sent, as the server takes it', async () => {
  const box = Outbox.make(full());
  assert.equal(box.add(ans(4)), false, 'add says the storage refused it');
  assert.deepEqual(box.pending('C1'), [{ quiz: 'sc', level: 1, num: 4, said: true, try: 1, crew_id: 'C1' }]);
  assert.equal(box.unsaved('C1'), 1);
  box.add(ans(4));                                     // the same answer twice is one entry
  assert.equal(box.pending('C1').length, 1);
  const call = recorder([{ ok: true, written: 1 }]);
  assert.equal(await box.flush(call, 'C1'), 'sent');
  assert.deepEqual(call.calls[0].body, { answers: [{ quiz: 'sc', level: 1, num: 4, said: true, try: 1 }] });
  assert.deepEqual(box.pending('C1'), []);
  assert.equal(box.unsaved('C1'), 0);
});
test('outbox I1: a memory answer is only ever sent for its own person (R34-3)', async () => {
  const box = Outbox.make(full());
  box.add(ans(1, 'C1')); box.add(ans(2, 'C2'));
  assert.deepEqual(box.pending('C2').map((e) => e.num), [2]);
  const call = recorder([{ ok: true, written: 1 }]);
  assert.equal(await box.flush(call, 'C2'), 'sent');
  assert.deepEqual(call.calls.map((c) => c.body.answers.map((a) => a.num)), [[2]], "C2's flush sends C2's answer alone");
  assert.equal(await box.flush(call, 'C3'), 'idle');
  assert.equal(call.calls.length, 1, 'nothing is sent for someone with nothing waiting');
  assert.deepEqual(box.pending('C1').map((e) => e.num), [1]);
  assert.equal(box.unsaved('C1'), 1);
  assert.equal(box.unsaved('C2'), 0);
});
test('outbox I1: memory answers are halved like stored ones: only the one refused alone is dropped', async () => {
  // On paper: [1,2,3] refused (2 is bad) -> [1] taken, [2,3] refused -> [2] refused alone: dropped, [3] taken. 5 calls, nothing left.
  const box = Outbox.make(full());
  fill(box, 3);
  const bad = { ok: false, code: 'invalid', reason: 'no such statement' };
  const call = recorder([bad, { ok: true }, bad, bad, { ok: true }]);
  assert.equal(await box.flush(call, 'C1'), 'sent');
  assert.deepEqual(call.calls.map((c) => c.body.answers.map((a) => a.num)), [[1, 2, 3], [1], [2, 3], [2], [3]]);
  assert.deepEqual(box.pending('C1'), []);
  assert.equal(box.unsaved('C1'), 0);
});
test('outbox I1: a storage that fills up: the stored answers first, then the one memory holds, in one call', async () => {
  // [{"quiz":"sc","level":1,"num":1,"said":true,"try":1,"crew_id":"C1"}] is 1+1+12+10+8+12+8+14+1+1 = 68 characters; two entries are
  // 68 + a comma + 66 = 135. A limit of 100 takes the first and refuses the second.
  const store = full(100), box = Outbox.make(store);
  assert.equal(box.add(ans(1)), true);
  assert.equal(box.add(ans(2)), false);
  assert.deepEqual(box.pending('C1').map((e) => e.num), [1, 2]);
  assert.equal(box.unsaved('C1'), 1);
  const call = recorder([{ ok: true, written: 2 }]);
  assert.equal(await box.flush(call, 'C1'), 'sent');
  assert.deepEqual(call.calls[0].body.answers.map((a) => a.num), [1, 2]);
  assert.deepEqual(box.pending('C1'), []);
  assert.equal(store.m['snow-train-outbox'], '[]');
});

// F1p (review 12/10/26): the tap time rides with each answer, so a phone that was offline for a day files its answers under the day
// they were tapped. The tap time is not part of an answer's identity (the duplicate check ignores it).
test('outbox F1p: an added entry keeps tapped_at and the sent item carries it; an entry without one sends none', async () => {
  const box = Outbox.make(mem());
  box.add(ans(1, 'C1', { tapped_at: 1765416600000 }));
  box.add(ans(2));
  box.add(ans(3, 'C1', { tapped_at: 'yesterday' }));   // not a number: dropped, never sent
  assert.equal(box.pending('C1')[0].tapped_at, 1765416600000);
  assert.equal('tapped_at' in box.pending('C1')[1], false);
  assert.equal('tapped_at' in box.pending('C1')[2], false);
  const call = recorder([{ ok: true }]);
  await box.flush(call, 'C1');
  assert.deepEqual(call.calls[0].body.answers, [
    { quiz: 'sc', level: 1, num: 1, said: true, try: 1, tapped_at: 1765416600000 },
    { quiz: 'sc', level: 1, num: 2, said: true, try: 1 },
    { quiz: 'sc', level: 1, num: 3, said: true, try: 1 },
  ]);
});
test('outbox F1p: the same answer tapped at another time is still a duplicate in memory', () => {
  const full = { getItem: () => null, setItem: () => { throw new Error('full'); }, removeItem() {} };
  const box = Outbox.make(full);
  box.add(ans(1, 'C1', { tapped_at: 1000 }));
  box.add(ans(1, 'C1', { tapped_at: 2000 }));
  assert.equal(box.pending('C1').length, 1);
});
