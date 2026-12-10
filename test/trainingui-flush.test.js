// The Training screen's outbox flush (crew training, fix round 1, R34): a half sent after the person changed, and a timer after leaving.
// The screen is driven with a stub page (no browser): a fake ctx, a memory localStorage, a stub element for main.
const test = require('node:test');
const assert = require('node:assert/strict');

const store = {};
global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
const el = new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'querySelectorAll' ? () => [] : () => null), set: (t, k, v) => { t[k] = v; return true; } });
global.document = { getElementById: () => null };
global.window = { scrollTo() {} };
// The outbox reads its storage from the module's own root, so give the screen an outbox made on the memory store.
const outPath = require.resolve('../lib/trainoutbox.js');
const Outbox = require(outPath).make(global.localStorage);
require.cache[outPath].exports = Outbox;
const UI = require('../lib/trainingui.js');

const entry = (n, who) => ({ quiz: 'sc', level: 1, num: n, said: true, try: 1, crew_id: who });
function setup(who) {
  const ctx = { S: { me: { role: 'crew', crew_id: who }, tab: 'training' }, $: () => el, esc: (s) => String(s), syncHistory() {}, toast() {}, render() {},
    signedOutCalls: [], seq: 0, calls: [], handler: null };
  ctx.sessionSeq = () => ctx.seq;
  ctx.signedOut = (why) => ctx.signedOutCalls.push(why);
  ctx.call = async (action, body) => { ctx.calls.push({ action, body }); return ctx.handler(ctx.calls.length, body); };
  ctx.read = async () => ({ ok: true, rows: [], mark: null });
  return ctx;
}
async function settle() { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); }
function timers() {
  const real = { set: global.setTimeout, clear: global.clearTimeout }, armed = [];
  global.setTimeout = (f, ms) => { armed.push(ms); return real.set(() => {}, 0); };
  global.clearTimeout = () => {};
  return { armed, restore() { global.setTimeout = real.set; global.clearTimeout = real.clear; } };
}

test('a second half is never sent under the next person: A signs out and B signs in during the first half', async () => {
  const ctx = setup('C01');
  Outbox.add(entry(1, 'C01')); Outbox.add(entry(2, 'C01'));
  ctx.handler = async (n) => {
    if (n === 1) return { ok: false, code: 'invalid', reason: 'one is bad' };   // the whole call refused: the outbox halves it
    // the first half is out: A signs out and B signs in while it travels
    ctx.seq++; ctx.S.me = { role: 'crew', crew_id: 'C02' };
    return { ok: true, written: 1 };
  };
  UI.forget(); const t = timers();
  try { UI.render(ctx); await settle(); } finally { t.restore(); }
  assert.equal(ctx.calls.length, 2, 'the second half was not sent');
  assert.deepEqual(Outbox.pending('C01').map((e) => e.num), [2], "A's second answer stays for A");
  assert.deepEqual(ctx.signedOutCalls, [], 'and nobody is signed out by it');
  Outbox.forget(); UI.forget();
});

test('a flush that resolves after the person left the tab arms no retry timer', async () => {
  const ctx = setup('C01');
  Outbox.add(entry(1, 'C01'));
  let release; const gate = new Promise((r) => { release = r; });
  ctx.handler = async () => { await gate; return { ok: false, code: 'network' }; };
  UI.forget(); const t = timers();
  try {
    UI.render(ctx); await settle();
    assert.equal(ctx.calls.length, 1);
    ctx.S.tab = 'storm'; UI.leave();            // off the Training tab while the call is out
    const before = t.armed.length;
    release(); await settle();
    assert.equal(t.armed.length, before, 'no retry timer after leaving');
  } finally { t.restore(); }
  assert.equal(Outbox.pending('C01').length, 1, 'the answer is kept for when they return');
  Outbox.forget(); UI.forget();
});

test('and while they stay on the tab a no-signal flush does arm its retry (the guard is not blind)', async () => {
  const ctx = setup('C01');
  Outbox.add(entry(1, 'C01'));
  ctx.handler = async () => ({ ok: false, code: 'network' });
  UI.forget(); const t = timers();
  try { UI.render(ctx); await settle(); } finally { t.restore(); }
  assert.ok(t.armed.includes(3000), 'the 3 s retry is armed: ' + JSON.stringify(t.armed));
  Outbox.forget(); UI.forget();
});
