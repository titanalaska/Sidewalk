// lib/btcarry.js (SnowBtCarry): which message the Hours page accepts from BuilderTrend, and the one save it sends. Worked on paper.
// The window objects are plain stand-ins: accept() compares event.source to the window the click opened by identity.
const test = require('node:test');
const assert = require('node:assert/strict');

const OPENED = { name: 'the window Read BT opened' };
const OTHER = { name: 'some other window' };
const GOOD = { kind: 'bthours', text: 'Week 1\nAda Quill  600\n', check: 'a1b2c3d4' };
const ev = (o) => Object.assign({ origin: 'https://buildertrend.net', source: OPENED, data: GOOD }, o);
const fresh = () => { delete require.cache[require.resolve('../lib/btcarry.js')]; return require('../lib/btcarry.js'); };

test('accept: the whole message from BT, from the window Read BT opened, gives the text and check', () => {
  const C = fresh();
  assert.deepEqual(C.accept(ev(), OPENED), { text: GOOD.text, check: 'a1b2c3d4' });
});

test('accept: a message from any other origin is ignored', () => {
  const C = fresh();
  for (const origin of ['https://evil.example', 'http://buildertrend.net', 'https://buildertrend.net.evil.example', 'https://titanalaska.github.io', ''])
    assert.equal(C.accept(ev({ origin }), OPENED), null, origin);
});

test('accept: a message from another window (another BT tab) is ignored, and nothing is accepted before a click opened a window', () => {
  const C = fresh();
  assert.equal(C.accept(ev({ source: OTHER }), OPENED), null);
  assert.equal(C.accept(ev(), null), null);
  assert.equal(C.accept(ev({ source: null }), null), null);
});

test('accept: the data must be exactly the reader\'s shape', () => {
  const C = fresh();
  const bad = [
    null, 'text', 42, {}, { ...GOOD, kind: 'other' }, { ...GOOD, kind: undefined },
    { ...GOOD, text: '' }, { ...GOOD, text: 5 }, { ...GOOD, text: undefined },
    { ...GOOD, check: 'A1B2C3D4' }, { ...GOOD, check: 'a1b2c3d' }, { ...GOOD, check: 'a1b2c3d45' }, { ...GOOD, check: 'zzzzzzzz' }, { ...GOOD, check: 12345678 },
  ];
  for (const data of bad) assert.equal(C.accept(ev({ data }), OPENED), null, JSON.stringify(data));
  assert.equal(C.accept(null, OPENED), null);
});

test('accept: text up to 60,000 characters passes, 60,001 does not (the server saves at most 60,000)', () => {
  const C = fresh();
  assert.ok(C.accept(ev({ data: { ...GOOD, text: 'x'.repeat(60000) } }), OPENED));
  assert.equal(C.accept(ev({ data: { ...GOOD, text: 'x'.repeat(60001) } }), OPENED), null);
});

test('send: ONE saveBtHours with batch BT- plus the check, the text and the check', async () => {
  const C = fresh(), calls = [];
  const api = { call: async (action, body) => { calls.push({ action, body }); return { ok: true }; } };
  const r = await C.send('some text', 'a1b2c3d4', api);
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(calls, [{ action: 'saveBtHours', body: { batch: 'BT-a1b2c3d4', text: 'some text', check: 'a1b2c3d4' } }]);
});

test('send: a second message with the same check sends nothing, while the first is out and after it landed', async () => {
  const C = fresh(); let n = 0, release;
  const api = { call: () => { n++; return new Promise((res) => { release = () => res({ ok: true }); }); } };
  const first = C.send('t', 'a1b2c3d4', api);
  assert.equal(C.send('t', 'a1b2c3d4', api), null);   // in flight
  release(); await first;
  assert.equal(C.send('t', 'a1b2c3d4', api), null);   // landed
  assert.equal(n, 1);
  const other = C.send('t', '00000000', api);          // another read is its own save
  assert.notEqual(other, null); assert.equal(n, 2);
});

test('send: a refused save may be sent again (nothing was saved, so Read BT can be clicked again)', async () => {
  const C = fresh(); let n = 0;
  const api = { call: async () => { n++; return n === 1 ? { ok: false, code: 'invalid', reason: 'x' } : { ok: true }; } };
  assert.equal((await C.send('t', 'a1b2c3d4', api)).ok, false);
  assert.equal((await C.send('t', 'a1b2c3d4', api)).ok, true);
  assert.equal(n, 2);
});
