// Fp review, Minor 1: the F2 tap guards (400 ms after a statement is drawn / after an answer) must never block a tap because the
// phone's clock stepped BACKWARD (a network-time correction). A negative difference is past the guard.
// Paper: statement drawn at clock T (drawnAt = T). Clock steps to T - 60000. Tap Yes: d = (T - 60000) - T = -60000. The old guard
// `d < 400` is true -> the tap is dropped (outbox 0). The fixed guard `0 <= d && d < 400` is false -> the tap answers (outbox 1).
// Same for Next: answeredAt = A, clock set to A - 60000, d = -60000 -> Next must move on (view.n 1 -> 2), not stay.
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
const ok = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
global.localStorage = ok;
const el = new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'querySelectorAll' ? () => [] : () => null), set: (t, k, v) => { t[k] = v; return true; } });
const status = { textContent: '' };
global.document = { getElementById: (id) => (id === 'tr_status' ? status : null), querySelector: () => null };
global.window = { scrollTo() {} };
const outPath = require.resolve('../lib/trainoutbox.js');
const Outbox = require(outPath).make(ok);
require.cache[outPath].exports = Outbox;
const UI = require('../lib/trainingui.js');

function setup(who) {
  const ctx = { S: { me: { role: 'crew', crew_id: who }, tab: 'training' }, $: () => el, esc: (s) => String(s), syncHistory() {}, toast() {}, render() {},
    seq: 0, calls: [] };
  ctx.sessionSeq = () => ctx.seq;
  ctx.signedOut = () => {};
  ctx.call = async (action, body) => { ctx.calls.push({ action, body }); return { ok: true, written: 1 }; };
  ctx.read = async () => ({ ok: true, rows: [], mark: null });
  return ctx;
}
async function settle() { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); }
const tap = (sel, dataset) => el.onclick({ target: { closest: (s) => (s === sel ? { dataset: dataset || {} } : null) } });
const realNow = Date.now; let clock = realNow();
Date.now = () => clock;
function timers() {
  const real = { set: global.setTimeout, clear: global.clearTimeout };
  global.setTimeout = () => 1; global.clearTimeout = () => {};
  return { restore() { global.setTimeout = real.set; global.clearTimeout = real.clear; } };
}

test('Fp-clock: the clock stepped back a minute after a statement is drawn: Yes still answers, Next still moves on', async () => {
  const ctx = setup('C01');
  Outbox.forget(); UI.forget(); const t = timers();
  try {
    UI.render(ctx); await settle();
    clock += 1000;
    tap('[data-trl]', { trq: 'sc', trl: '1' });
    assert.equal(UI.state().view.n, 1);
    clock -= 60000;                               // d = -60000 for the Yes guard
    tap('#tq_yes');
    assert.equal(UI.state().pending, 1, 'Yes was taken (today: 0, dropped)');
    clock -= 60000;                               // answeredAt was set at the stepped-back time; step back again: d = -60000 for Next
    tap('#tq_next');
    assert.equal(UI.state().view.n, 2, 'Next moved on to statement 2 (today: stays on 1)');
  } finally { t.restore(); }
  Outbox.forget(); UI.forget();
});

// Fp review, Minor 1 (fix round 1): the guard's own purpose still holds. A tap 100 ms after the statement is drawn is the accidental
// second half of a double tap: d = +100, 0 <= 100 && 100 < 400 -> dropped (outbox 0). Then a real tap at +450 answers (d = 450, past it);
// a Next 100 ms after that answer is dropped (the view stays on 1), a Next at +450 moves on.
test('Fp-clock: inside 0 <= d < 400 a tap is still dropped, past 400 it is taken', async () => {
  const ctx = setup('C01');
  Outbox.forget(); UI.forget(); const t = timers();
  try {
    UI.render(ctx); await settle();
    clock += 1000;
    tap('[data-trl]', { trq: 'sc', trl: '1' });
    clock += 100; tap('#tq_yes');
    assert.equal(UI.state().pending, 0, 'Yes 100 ms after the draw is dropped');
    clock += 350; tap('#tq_yes');                 // 450 ms after the draw
    assert.equal(UI.state().pending, 1, 'Yes 450 ms after the draw is taken');
    clock += 100; tap('#tq_next');
    assert.equal(UI.state().view.n, 1, 'Next 100 ms after the answer is dropped');
    clock += 350; tap('#tq_next');
    assert.equal(UI.state().view.n, 2, 'Next 450 ms after the answer moves on');
  } finally { t.restore(); }
  Outbox.forget(); UI.forget();
});
