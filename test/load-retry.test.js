const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');

// Opening the app: one quiet second try, and a load that never says "Not saved" (Matt, 10/22/26).
//
// What happened: Google now and then fails a doPost in 0 s, before the script's code runs (3 of 22 calls on 10/22:
// 8:27:38, 8:49:25 and 12:21:01 AM/PM). Google's error page carries no CORS header, so the phone's fetch rejects and
// lib/api.js answers code 'network' with the "Not saved" sentence. On the app-open card that sentence was wrong: the
// load is a READ, nothing was being saved. And the same call a moment later answers.
//
// The rules, each worked out on paper below:
//   SnowApi.read(action, body)  = a READ given up to TWO quiet retries (Matt, 10/24/26: "you retry, sometimes you do it
//                                 again"): the first 1500 ms after the failure, the second 4000 ms after the next one, so
//                                 at most three tries. Only code 'network', and only while the read has used under 35 s
//                                 in all (waits included; 10 s until 12/4/26). A failure that took the 45 s limit is not
//                                 tried again: the person has waited a minute, the card comes.
//                                 Each try's answer must START within 15 s, or the try is given up (12/4/26, below).
//   SnowApi.call(action, body)  = NEVER retried: a write that failed may have landed, and its words stay "Not saved". Its
//                                 answer must start within 30 s (45 s until 12/4/26).
//   Once an answer has started, the whole call keeps the old 45 s limit, so a big reply on a weak signal still lands.
//
// 12/4/26 (storm night, about 20 crew phones): Google swallowed about 1 call in 7 to the snow backend from 8:12 PM, and
// they no longer failed fast: the Executions page logged each "Failed, 0 s" (the script never ran) and the phone heard
// NOTHING, so every swallowed call sat the full 45 s. Tonight's 500 answered calls took 3.1 s at the median, 7.2 s at the
// 99th, 9.1 s at the most. Matt: "Build it now": a Storm tab refresh gives up at 15 s and asks again; a tap at 30 s.
//   A read's failure never says "Not saved": "Couldn't reach the server. Try again." (already in the Spanish rows).
//
// lib/api.js is a browser script (SnowApi on `this`): run in a vm holding just what it reads, with a fake clock and a
// setTimeout that records every wait. Delays of 10 s and up are the abort timer: recorded, never fired.
const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'api.js'), 'utf8');
const EXPECTED = 'classtools-1';
const WRITE_WORDS = "Couldn't reach the server. Not saved, try again.";
const READ_WORDS = "Couldn't reach the server. Try again.";
const UNREADABLE = 'The server sent something unreadable. Try again.';

// `script`: what each successive fetch does. 'down' = the fetch rejects (offline, or Google's error page: no CORS header).
// 'html' = a reply that is not JSON. { reply } = a JSON body. Any entry may carry `took` (ms the clock moves while it runs).
// A fetch past the end of the script is a test bug: it throws.
function api(script) {
  const calls = [], waits = [], removed = [], pending = [], fired = [];
  const clock = { t: 1000000 };
  let i = 0;
  const sandbox = {
    SNOW_CONFIG: { SNOW_URL: 'https://snow.example/exec', INV_URL: 'https://inv.example/exec', EXPECTED_BACKEND: EXPECTED },
    localStorage: { getItem: () => 'tok', setItem: () => {}, removeItem: (k) => removed.push(k) },
    fetch: async (u, init) => {
      calls.push({ u, body: JSON.parse(init.body) });
      const step = script[i++];
      if (!step) throw new Error('the test script ran out: a fetch nobody planned');
      clock.t += step.took || 0;
      if (step === 'down' || step.down) throw new TypeError('Failed to fetch');
      // 'swallowed' = Google never answers (12/4/26): no reply ever starts. The soonest pending abort timer fires, the clock
      // moves to it, and the fetch rejects the way a browser's aborted fetch does. No timer = a fetch that hangs for good:
      // a test bug, so it throws.
      if (step === 'swallowed' || step.swallowed) {
        if (!init.signal) throw new Error('a fetch with no abort signal would hang for ever');
        const soonest = pending.slice().sort((a, b) => a.ms - b.ms)[0];
        if (!soonest) throw new Error('swallowed with no abort timer set: this fetch would hang for ever');
        const gone = new Promise((_, no) => init.signal.addEventListener('abort', () => no(new Error('The operation was aborted.'))));
        clock.t += soonest.ms;
        fired.push(soonest.ms);
        pending.splice(pending.indexOf(soonest), 1);
        soonest.fn();
        return gone;
      }
      if (step === 'html' || step.html) return { json: async () => { throw new SyntaxError('Unexpected token <'); } };
      // `during`: called as the reply's body is read, with the abort timers still pending then (their ms).
      return { json: async () => { if (step.during) step.during(pending.map((p) => p.ms).sort((a, b) => a - b)); return step.reply; } };
    },
    AbortController, URLSearchParams, JSON, Object, Promise,
    Date: { now: () => clock.t },
    // A wait between tries moves the fake clock by what it waited. An abort timer (10 s and up) is recorded and kept as
    // pending until clearTimeout takes it away; only a swallowed fetch fires one (the soonest).
    setTimeout: (fn, ms) => {
      waits.push(ms);
      const id = waits.length;
      if (ms < 10000) { clock.t += ms; Promise.resolve().then(fn); } else pending.push({ id, ms, fn });
      return id;
    },
    clearTimeout: (id) => { const k = pending.findIndex((p) => p.id === id); if (k >= 0) pending.splice(k, 1); },
  };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  const retries = () => waits.filter((ms) => ms < 10000); // the waits between tries (the abort timers are 10 s and up)
  return { SnowApi: sandbox.SnowApi, calls, retries, removed, fired, clock, pendingMs: () => pending.map((p) => p.ms) };
}
const plain = (v) => JSON.parse(JSON.stringify(v));
const ok = (action, extra) => ({ reply: Object.assign({ ok: true, version: EXPECTED, action }, extra || {}) });

test('a read that fails fast and then answers: the answer, after one wait of 1500 ms, the same request twice', async () => {
  const { SnowApi, calls, retries } = api(['down', ok('bootstrap', { me: { name: 'Matthew' } })]);
  const r = await SnowApi.read('bootstrap', { slim: true });
  assert.equal(r.ok, true);
  assert.equal(r.me.name, 'Matthew');
  assert.equal(calls.length, 2);
  assert.deepEqual(retries(), [1500]);
  // The same ask both times: action, slim and the token.
  assert.deepEqual(calls[1].body, calls[0].body);
  assert.deepEqual(calls[0].body, { slim: true, action: 'bootstrap', token: 'tok' });
});

test('fail, fail, then an answer: the answer on the third try, after waits of 1500 ms and then 4000 ms', async () => {
  const { SnowApi, calls, retries } = api(['down', 'down', ok('bootstrap', { me: { name: 'Matthew' } })]);
  const r = await SnowApi.read('bootstrap', { slim: true });
  assert.equal(r.ok, true);
  assert.equal(r.me.name, 'Matthew');
  assert.equal(calls.length, 3);
  assert.deepEqual(retries(), [1500, 4000]);
});

test('three failures in a row: the failure stands, after exactly two retries and never a loop', async () => {
  // The script holds NO fourth entry: a fourth fetch would throw "ran out" and fail this test.
  const { SnowApi, calls, retries } = api(['down', 'down', 'down']);
  const r = await SnowApi.read('bootstrap', { slim: true });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'network');
  assert.equal(calls.length, 3);
  assert.deepEqual(retries(), [1500, 4000]);
});

test('a read that answers the first time waits for nothing', async () => {
  const { SnowApi, calls, retries } = api([ok('bootstrap')]);
  const r = await SnowApi.read('bootstrap', { slim: true });
  assert.equal(r.ok, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(retries(), []);
});

test('a read\'s failure never says "Not saved": it is a load, nothing was being saved', async () => {
  const { SnowApi } = api(['down', 'down', 'down']);
  const r = await SnowApi.read('bootstrap', { slim: true });
  assert.equal(r.reason, READ_WORDS);
  assert.doesNotMatch(r.reason, /saved/i);
});

test('a write\'s failure keeps its words: call() says "Not saved, try again"', async () => {
  const { SnowApi } = api(['down']);
  const r = await SnowApi.call('saveZone', { record: {} });
  assert.deepEqual(plain(r), { ok: false, code: 'network', reason: WRITE_WORDS });
});

test('call() is never retried, even when the failure came back instantly: a write that failed may have landed', async () => {
  // The script holds a good answer for a second fetch. If call() ever tried again it would find it and the
  // person would be told "saved" on a request the phone sent twice.
  const { SnowApi, calls, retries } = api(['down', ok('tapZone')]);
  const r = await SnowApi.call('tapZone', { site_id: 'S1', zone_id: 'Z1', state: 'cleared' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'network');
  assert.equal(calls.length, 1);
  assert.deepEqual(retries(), []);
});

test('a failure inside 35 s is tried again: 34.999 s is, 35 s is not (the 45 s limit costs a minute already)', async () => {
  // 12/4/26: the line moved from 10 s to 35 s, so a try given up at the 15 s start limit is asked again (twice: 15 s, then
  // 15 + 1.5 + 15 = 31.5 s, both under 35 s), while a call that ran the whole 45 s still is not.
  const fast = api([{ down: true, took: 34999 }, ok('bootstrap')]);
  const a = await fast.SnowApi.read('bootstrap', { slim: true });
  assert.equal(a.ok, true);
  assert.equal(fast.calls.length, 2);
  const slow = api([{ down: true, took: 35000 }, ok('bootstrap')]);
  const b = await slow.SnowApi.read('bootstrap', { slim: true });
  assert.equal(b.ok, false);
  assert.equal(slow.calls.length, 1);
  assert.deepEqual(slow.retries(), []);
});

test('the second retry needs the whole read under 35 s, waits included: 34.9 s is, 35.5 s is not', async () => {
  // Worked on paper. Try 1 fails after 30000 ms (30000 < 35000: retry, wait 1500 -> 31500).
  //   Try 2 fails after 3400 ms -> 34900 < 35000: a third try, after a wait of 4000.
  //   Try 2 fails after 4000 ms -> 35500 >= 35000: no third try, the card.
  const inside = api([{ down: true, took: 30000 }, { down: true, took: 3400 }, ok('bootstrap')]);
  assert.equal((await inside.SnowApi.read('bootstrap', { slim: true })).ok, true);
  assert.equal(inside.calls.length, 3);
  assert.deepEqual(inside.retries(), [1500, 4000]);
  const past = api([{ down: true, took: 30000 }, { down: true, took: 4000 }, ok('bootstrap')]);
  const r = await past.SnowApi.read('bootstrap', { slim: true });
  assert.equal(r.ok, false);
  assert.equal(past.calls.length, 2);
  assert.deepEqual(past.retries(), [1500]);
});

test('a read that ran out the 45 s limit: no second try, the card comes with the honest words', async () => {
  const { SnowApi, calls } = api([{ down: true, took: 45000 }, ok('bootstrap')]);
  const r = await SnowApi.read('bootstrap', { slim: true });
  assert.equal(calls.length, 1);
  assert.equal(r.code, 'network');
  assert.equal(r.reason, READ_WORDS);
});

test('an unreadable reply (not JSON) is a network failure too: tried again, and its own words survive a second one', async () => {
  const again = api(['html', ok('bootstrap')]);
  assert.equal((await again.SnowApi.read('bootstrap', { slim: true })).ok, true);
  assert.equal(again.calls.length, 2);
  const thrice = api(['html', 'html', 'html']);
  const r = await thrice.SnowApi.read('bootstrap', { slim: true });
  assert.equal(r.code, 'network');
  assert.equal(r.reason, UNREADABLE); // already says nothing about saving: left alone
  assert.equal(thrice.calls.length, 3);
});

test('the 10/10 hiccup, the health reply handed back for a POST, is "no signal" and is tried again on a read', async () => {
  const { SnowApi, calls } = api([{ reply: { ok: true, version: EXPECTED } }, ok('bootstrap')]);
  const r = await SnowApi.read('bootstrap', { slim: true });
  assert.equal(r.ok, true);
  assert.equal(calls.length, 2);
});

test('nothing but a network failure is tried again: refusals and answers are one request', async () => {
  const answers = [
    ['a sign-in refusal', { ok: false, code: 'signin', reason: 'Session expired. Sign in again.' }],
    ['not on the roster', { ok: false, code: 'not_on_roster', reason: 'Not on the roster.' }],
    ['a card waiting for Matt', { ok: false, code: 'pending_card', reason: 'Waiting for Matt.' }],
    ['a server error', { ok: false, code: 'error', reason: 'Something broke on the server.' }],
    ['a forbidden', { ok: false, code: 'forbidden', reason: 'Only Matt can do that.' }],
  ];
  for (const [what, body] of answers) {
    const { SnowApi, calls, retries } = api([{ reply: Object.assign({ version: EXPECTED, action: 'bootstrap' }, body) }, ok('bootstrap')]);
    const r = await SnowApi.read('bootstrap', { slim: true });
    assert.equal(r.code, body.code, what);
    assert.equal(r.reason, body.reason, what);
    assert.equal(calls.length, 1, what);
    assert.deepEqual(retries(), [], what);
  }
});

test('a sign-in refusal on a read still signs out (the token goes), with no second try', async () => {
  const { SnowApi, removed, calls } = api([{ reply: { ok: false, code: 'signin', reason: 'Sign in again.', version: EXPECTED, action: 'bootstrap' } }]);
  const r = await SnowApi.read('bootstrap', { slim: true });
  assert.equal(r.code, 'signin');
  assert.deepEqual(removed, ['titan-snow-token']);
  assert.equal(calls.length, 1);
});

// ---- 12/4/26: Google swallows a call (the script never runs, no reply ever starts) ----

test('a read whose answer never starts is given up at 15 s and asked again: the answer on the second try', async () => {
  // Worked on paper: try 1 swallowed, its 15 s limit fires (clock +15000); 15000 < 35000, so wait 1500; try 2 answers.
  const { SnowApi, calls, retries, fired, clock } = api(['swallowed', ok('getShiftLog', { log: [] })]);
  const t0 = clock.t;
  const r = await SnowApi.read('getShiftLog', { cursor: {}, last: {} });
  assert.equal(r.ok, true);
  assert.equal(calls.length, 2);
  assert.deepEqual(fired, [15000]);
  assert.deepEqual(retries(), [1500]);
  assert.equal(clock.t - t0, 16500);
  assert.deepEqual(calls[1].body, calls[0].body);
});

test('two swallowed tries, then an answer: three tries, each given up at 15 s, waits 1500 then 4000', async () => {
  // On paper: 15000 (< 35000: retry) + 1500 = 16500; try 2 swallowed: 31500 (< 35000: retry) + 4000 = 35500; try 3 answers.
  const { SnowApi, calls, retries, fired, clock } = api(['swallowed', 'swallowed', ok('getShiftLog')]);
  const t0 = clock.t;
  const r = await SnowApi.read('getShiftLog', {});
  assert.equal(r.ok, true);
  assert.equal(calls.length, 3);
  assert.deepEqual(fired, [15000, 15000]);
  assert.deepEqual(retries(), [1500, 4000]);
  assert.equal(clock.t - t0, 35500);
});

test('three swallowed tries: the honest card after exactly three (50.5 s in all), never a fourth', async () => {
  // On paper: 15000 + 1500 + 15000 + 4000 + 15000 = 50500. The script holds no fourth entry: a fourth fetch throws.
  const { SnowApi, calls, fired, clock } = api(['swallowed', 'swallowed', 'swallowed']);
  const t0 = clock.t;
  const r = await SnowApi.read('bootstrap', { slim: true });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'network');
  assert.equal(r.reason, READ_WORDS);
  assert.equal(calls.length, 3);
  assert.deepEqual(fired, [15000, 15000, 15000]);
  assert.equal(clock.t - t0, 50500);
});

test('a write whose answer never starts is given up at 30 s, says "Not saved", and is never sent again', async () => {
  // The script holds a good answer for a second fetch: a retried write would find it.
  const { SnowApi, calls, retries, fired } = api(['swallowed', ok('tapZone')]);
  const r = await SnowApi.call('tapZone', { site_id: 'S1', zone_id: 'Z1', state: 'cleared' });
  assert.deepEqual(plain(r), { ok: false, code: 'network', reason: WRITE_WORDS });
  assert.equal(calls.length, 1);
  assert.deepEqual(fired, [30000]);
  assert.deepEqual(retries(), []);
});

test('callAs (sign-out\'s last call) is a write too: 30 s, never sent again', async () => {
  const { SnowApi, calls, fired } = api(['swallowed', ok('dropPush')]);
  const r = await SnowApi.callAs()('dropPush', { id: 'P1' });
  assert.equal(r.ok, false);
  assert.equal(calls.length, 1);
  assert.deepEqual(fired, [30000]);
});

test('once the answer has started, the start limit is gone and only the old 45 s limit is left while the body comes', async () => {
  // A big reply on a weak signal must not be cut at 15 s (a read) or 30 s (a write) once Google has started answering.
  const seen = {};
  const rd = api([{ reply: { ok: true, version: EXPECTED, action: 'bootstrap' }, during: (ms) => { seen.read = ms; } }]);
  assert.equal((await rd.SnowApi.read('bootstrap', { slim: true })).ok, true);
  assert.deepEqual(seen.read, [45000]);
  const wr = api([{ reply: { ok: true, version: EXPECTED, action: 'tapZone' }, during: (ms) => { seen.write = ms; } }]);
  assert.equal((await wr.SnowApi.call('tapZone', {})).ok, true);
  assert.deepEqual(seen.write, [45000]);
});

test('every timer a call sets is cleared when it is over: nothing is left to fire later', async () => {
  for (const step of [ok('getShiftLog'), 'down', 'html', 'swallowed']) {
    const w = api([step]);
    await w.SnowApi.call('getShiftLog', {});
    assert.deepEqual(w.pendingMs(), [], 'call, ' + JSON.stringify(step));
    const r = api([step, ok('getShiftLog'), ok('getShiftLog')]);
    await r.SnowApi.read('getShiftLog', {});
    assert.deepEqual(r.pendingMs(), [], 'read, ' + JSON.stringify(step));
  }
});
