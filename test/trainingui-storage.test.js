// I1 (final review 12/10/26): the Training screen on a phone whose storage refuses every write (full, or blocked). A tapped answer
// must still go to the server, and while it waits only in this page's memory the screen says so: closing Training would lose it.
// The screen is driven with a stub page (no browser), the trainingui-flush.test.js way: a fake ctx, a stub element for main.
const test = require('node:test');
const assert = require('node:assert/strict');

const LINE = "This phone's storage is full: keep Training open until your answers are saved.";
const store = {};
const refusing = { getItem: (k) => (k in store ? store[k] : null), setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: (k) => { delete store[k]; } };
global.localStorage = refusing;
const el = new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'querySelectorAll' ? () => [] : () => null), set: (t, k, v) => { t[k] = v; return true; } });
const status = { textContent: '' };
global.document = { getElementById: (id) => (id === 'tr_status' ? status : null), querySelector: () => null };
global.window = { scrollTo() {} };
const outPath = require.resolve('../lib/trainoutbox.js');
const Outbox = require(outPath).make(refusing);
require.cache[outPath].exports = Outbox;
const UI = require('../lib/trainingui.js');

function setup(who) {
  const ctx = { S: { me: { role: 'crew', crew_id: who }, tab: 'training' }, $: () => el, esc: (s) => String(s), syncHistory() {}, toast() {}, render() {},
    signedOutCalls: [], seq: 0, calls: [], handler: async () => ({ ok: true, written: 1 }) };
  ctx.sessionSeq = () => ctx.seq;
  ctx.signedOut = (why) => ctx.signedOutCalls.push(why);
  ctx.call = async (action, body) => { ctx.calls.push({ action, body }); return ctx.handler(ctx.calls.length, body); };
  ctx.read = async () => ({ ok: true, rows: [], mark: null });
  return ctx;
}
async function settle() { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); }
// A tap on the element `sel` (with its data-* values) inside main.
const tap = (sel, dataset) => el.onclick({ target: { closest: (s) => (s === sel ? { dataset: dataset || {} } : null) } });
// F2: Yes / No ignore a tap for 400 ms after a statement is drawn; the test's clock steps past that, as a person reading would.
const realNow = Date.now; let skew = 0;
Date.now = () => realNow() + skew;
const read = () => { skew += 450; };
// Timers held, not run: the test fires the 300 ms flush itself.
function timers() {
  const real = { set: global.setTimeout, clear: global.clearTimeout }, armed = [];
  global.setTimeout = (f, ms) => { armed.push({ f, ms }); return armed.length; };
  global.clearTimeout = () => {};
  return { armed, restore() { global.setTimeout = real.set; global.clearTimeout = real.clear; } };
}

test('I1: storage full: the tapped answer is still sent, and the line shows until the server has it', async () => {
  const ctx = setup('C01');
  UI.forget(); const t = timers();
  try {
    UI.render(ctx); await settle();
    assert.equal(UI.state().loaded, true);
    tap('[data-trl]', { trq: 'sc', trl: '1' });          // Shovel Command L1: statement 1 first, try 1 (nothing answered yet)
    assert.equal(UI.state().view.n, 1);
    read();
    tap('#tq_yes');
    assert.equal(UI.state().pending, 1, 'the answer waits (in memory: the storage refused it)');
    assert.ok(el.innerHTML.includes(LINE), 'the quiz screen says the storage is full');
    const flush = t.armed.filter((a) => a.ms === 300).pop();
    assert.ok(flush, 'the 300 ms flush is armed');
    flush.f(); await settle();
    assert.deepEqual(ctx.calls.map((c) => c.action), ['trainAnswers']);
    const sent = ctx.calls[0].body.answers;   // F1p: the tap time rides with the answer
    assert.equal(typeof sent[0].tapped_at, 'number');
    assert.deepEqual(ctx.calls[0].body, { answers: [{ quiz: 'sc', level: 1, num: 1, said: true, try: 1, tapped_at: sent[0].tapped_at }] });
    assert.equal(UI.state().pending, 0);
    assert.equal(status.textContent, '', 'saved: the line is gone');
    read();
    tap('#tq_next');                                      // the next statement's screen: no line either
    assert.ok(!el.innerHTML.includes(LINE));
  } finally { t.restore(); }
  Outbox.forget(); UI.forget();
});

test('I1: no signal and storage full: the storage line is the one shown (closing Training would lose the answer)', async () => {
  const ctx = setup('C01');
  ctx.handler = async () => ({ ok: false, code: 'network' });
  UI.forget(); const t = timers();
  try {
    UI.render(ctx); await settle();
    tap('[data-trl]', { trq: 'sc', trl: '1' });
    read();
    tap('#tq_yes');
    t.armed.filter((a) => a.ms === 300).pop().f(); await settle();
    assert.equal(ctx.calls.length, 1);
    assert.equal(UI.state().pending, 1, 'kept for the retry');
    assert.equal(status.textContent, LINE);
  } finally { t.restore(); }
  Outbox.forget(); UI.forget();
});
