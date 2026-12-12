// Crew training, the trainers' screen that updates itself (Task 6, 12/11/26): the record is re-read every POLL_MS (30 s) while the Training
// list is up, the class line (one line per quiz level started among the people Here), the two Trello lines.
// NOT RUN when written (a heavy-run ban was in force that night): every expected value below is worked out on paper, to be run red on the
// old code and green on this in the morning browser slot. The page clock is PAUSED (page.clock.pauseAt) and stepped with runFor, so
// POLL_MS is stepped exactly; the fake's replies are real-time (Playwright's route), so after a tick the test waits for the reply.
//
// The fixture, worked on paper (the clock is 12/12 10:00 Anchorage; the roster of test/training-fake.js: C01 Abel Stone, C02 Bea Marsh,
// C03 Lena Cole are listed; C04 / C23 are staff, C30 waits):
//   Abel: pretrip L1 (5 statements) all answered 12/12 -> finished today.
//   Bea:  pretrip L1 1 answer 12/12 (answering), and sc L1 3 of 6 answered 12/12 ("3 of 6 answered (not finished)" on her line).
//   Lena: nothing.
//   Here today: Abel and Bea by seeded check rows; Lena ticked in the test through roll call.
//   Class line with all three Here: Pre-trip -> done 1 (Abel), answering 1 (Bea), not started 1 (Lena) = "Pre-trip: 1 done · 1 answering · 1 not started";
//   Shovel Command L1 (sc) -> done 0, answering 1 (Bea, 3 of 6), not started 2. Quiz names are read from lib/trainbank.js, never typed here.
const { test, expect } = require('./no-real-weather.js');
const { toScreen } = require('./crewtab.js');
const path = require('path');
const url = require('url');
const bank = require('../lib/trainbank.js');
const { world, snowFake } = require('./training-fake.js');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const { isSnow } = require('./snow-url.js');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');
const CLOCK = '2026-12-12T10:00:00-09:00';
const POLL_MS = 30000;
const DAY = '2026-12-12';

test.use({ timezoneId: 'America/Anchorage' });

const quizOf = (id) => bank.QUIZZES.find((q) => q.id === id);
let seq = 0;
const ans = (crew, quiz, level, s, day) => { seq++; return { id: 'TR-P' + seq, seq, kind: 'answer', crew_id: crew, quiz, level, num: s.n, said: s.yes, try: 1, at: day + 'T09:00:00-09:00' }; };
const here = (id) => { seq++; return { id: 'TR-P' + seq, seq, kind: 'check', crew_id: id, item: 'here', on: true, at: DAY + 'T09:00:00-09:00', by_name: 'x' }; };
function fixtureRows() {
  seq = 0;
  const rows = [];
  quizOf('pretrip').levels[1].forEach((s) => rows.push(ans('C01', 'pretrip', 1, s, DAY)));
  rows.push(ans('C02', 'pretrip', 1, quizOf('pretrip').levels[1][0], DAY));
  quizOf('sc').levels[1].filter((s) => s.n <= 3).forEach((s) => rows.push(ans('C02', 'sc', 1, s, DAY)));
  rows.push(here('C01'), here('C02'));
  return rows;
}
const nextAnswer = (w, crew, quiz, level, n, day) => { const s = quizOf(quiz).levels[level].find((x) => x.n === n); w.seq++; w.rows.push({ ...ans(crew, quiz, level, s, day || DAY), seq: w.seq, id: 'TR-N' + w.seq }); };

async function open(page, w, o = {}) {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.clock.install({ time: new Date(CLOCK) });
  const fake = snowFake(w);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(isSnow, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    const out = await fake(body);
    if (out === 'abort') return route.abort('failed');
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(out) });
  });
  await page.route(isInv, (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ profiles: [] }) }));
  await page.addInitScript(([t, es]) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('titan-snow-token', t);
      if (es) localStorage.setItem('snow-lang', 'es');
      sessionStorage.setItem('seeded', '1');
    }
  }, ['tok-matt', !!o.es]);
  await page.goto(PAGE);
  await page.locator('#tabs button').first().waitFor();
  await toScreen(page, 'training');
  await page.locator('.ta-person').first().waitFor();
  await page.clock.pauseAt(new Date('2026-12-12T10:05:00-09:00'));   // from here the page's clock moves only when a test runs it
  await page.waitForTimeout(400);                                      // a tick that fell inside that jump finishes its read
  return errors;
}
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const summary = async (page, id) => flat(await page.locator('[data-taperson="' + id + '"] .ta-sum').innerText());
const step = async (page, ms) => { await page.clock.runFor(ms); await page.waitForTimeout(400); };
// One tick, so the next one is exactly POLL_MS ahead: a tick re-arms the timer when its read ends, with the clock paused in between.
const sync = async (page) => step(page, POLL_MS);
const hide = (page, hidden) => page.evaluate((h) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') }); }, hidden);

test('while the Training list is up the record is read every POLL_MS and redrawn without a tap', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  const errors = await open(page, w);
  await sync(page);
  expect(await summary(page, 'C02')).toContain('3 of 6 answered (not finished)');
  const base = w.readCalls;
  nextAnswer(w, 'C02', 'sc', 1, 4);                       // a phone in the room answered a 4th statement
  await step(page, POLL_MS - 1);
  expect(w.readCalls).toBe(base);                         // 29.999 s: nothing asked yet, nothing drawn
  expect(await summary(page, 'C02')).toContain('3 of 6 answered (not finished)');
  await step(page, 1);                                    // 30 s: one read
  expect(w.readCalls).toBe(base + 1);
  await expect.poll(() => summary(page, 'C02')).toContain('4 of 6 answered (not finished)');
  await step(page, POLL_MS);                              // and again 30 s after that one ended
  expect(w.readCalls).toBe(base + 2);
  expect(w.maxInflight || 0).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});

// I3 (final review 12/11/26): a draw that throws inside a tick must not stop the chain. On paper: the page is on the list, base = reads so far.
// A new answer is put in the fake, then the next draw of the "Roll call · N" bar (document.getElementById('ta_roll'), called by every redraw)
// is made to throw ONCE. Tick 1 (30 s on) reads (base + 1), its redraw throws. Without the finally the chain ends there and tick 2 never
// reads; with it tick 2, 30 s after, reads again (base + 2) and the new answer is on screen.
test('a draw that throws inside one tick does not stop the next tick', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  const errors = await open(page, w);
  await sync(page);
  const base = w.readCalls;
  nextAnswer(w, 'C02', 'sc', 1, 4);
  await page.evaluate(() => {
    const real = document.getElementById.bind(document);
    let armed = true;
    document.getElementById = (id) => { if (id === 'ta_roll' && armed) { armed = false; throw new Error('planted draw failure'); } return real(id); };
  });
  await step(page, POLL_MS);
  expect(w.readCalls).toBe(base + 1);                     // the tick read, and its draw threw
  expect(errors.some((m) => m.includes('planted draw failure'))).toBe(true);
  await step(page, POLL_MS);
  expect(w.readCalls).toBe(base + 2);                     // the next tick still went out
  await expect.poll(() => summary(page, 'C02')).toContain('4 of 6 answered (not finished)');
});

test('no read while hidden; reading resumes on visible', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w);
  await sync(page);
  const base = w.readCalls;
  await hide(page, true);
  await step(page, POLL_MS * 3);
  expect(w.readCalls).toBe(base);                         // three periods hidden: no read
  await hide(page, false);
  await step(page, POLL_MS);
  expect(w.readCalls).toBe(base + 1);                     // the chain kept going: the first tick after visible reads
});

test('no read on Everyone, in roll call, or on another tab', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w);
  await sync(page);
  let base = w.readCalls;
  await page.click('[data-tad="all"]');
  await step(page, POLL_MS * 2);
  expect(w.readCalls).toBe(base);                         // Everyone: none
  await page.click('[data-tad="today"]');
  await page.click('#ta_roll');
  await step(page, POLL_MS * 2);
  expect(w.readCalls).toBe(base);                         // roll call: none
  // Done closes roll call and redraws the list (render), which makes ONE deliberate fresh read (the Here ticks just made must show) and sets
  // the poll timer again (schedulePoll clears the old one first: one chain). On paper, from base: Done -> base + 1; then one read per POLL_MS,
  // so after 3 more periods base + 4. A second chain would add 2 per period (base + 7), which is what this count rules out.
  await page.click('#tr_done');
  await expect.poll(() => w.readCalls).toBe(base + 1);    // the read at Done
  for (let i = 1; i <= 3; i++) {
    await step(page, POLL_MS);
    expect(w.readCalls).toBe(base + 1 + i);               // exactly one more per period
  }
  base = w.readCalls;
  await page.click('#tabs [data-tab="storm"]');
  await step(page, POLL_MS * 2);
  expect(w.readCalls).toBe(base);                         // another tab: none
  // Present (Task 7) is pinned there: SnowTrainPresent.isOpen() is false until then, so only the guard's wiring is exercised here.
});

test('a reply for the day the trainer left is dropped; the search box keeps focus and its text', async ({ page }) => {
  // Task 7b: the Day box offers only days a class was recorded ("No class days yet", disabled, otherwise), so Lena (C03) answers one
  // statement on 12/11: that day is then in the box. She is not Bea, so Bea's line below is unchanged.
  const rows = fixtureRows();
  rows.push(ans('C03', 'pretrip', 1, quizOf('pretrip').levels[1][0], '2026-12-11'));
  const w = world({ rows });
  await open(page, w);
  await page.selectOption('#ta_day', '2026-12-11');       // the 12/11 view: the poll asks for 12/11
  await sync(page);
  w.holdReadsMs = 2000;                                   // the next reply is made now (with the 4th answer in it) and held 2 s
  nextAnswer(w, 'C02', 'sc', 1, 4);
  await page.clock.runFor(POLL_MS);                       // the tick leaves for 12/11
  await page.waitForTimeout(200);
  await page.click('[data-tad="today"]');                 // the trainer picks Today while it is out
  await page.fill('#ta_search', 'bea');
  await page.focus('#ta_search');
  await page.waitForTimeout(2500);                        // the 12/11 reply lands and is dropped
  expect(await summary(page, 'C02')).toContain('3 of 6 answered (not finished)');   // the 4th answer was in that reply: not drawn
  await expect(page.locator('#ta_search')).toBeFocused();
  await expect(page.locator('#ta_search')).toHaveValue('bea');
});

test('an open person stays open, and window.scrollY is unchanged by a poll', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w);
  await page.click('[data-taopen="C01"]');
  await expect(page.locator('.ta-detail h2')).toHaveText('Abel Stone');
  await page.evaluate(() => { document.body.style.minHeight = '3000px'; window.scrollTo(0, 400); document.querySelector('.ta-detail').dataset.keep = '1'; });
  await sync(page);
  nextAnswer(w, 'C02', 'sc', 1, 4);                       // another person's row: Abel's open page is not redrawn
  await step(page, POLL_MS);
  await expect(page.locator('.ta-detail h2')).toHaveText('Abel Stone');
  expect(await page.evaluate(() => document.querySelector('.ta-detail').dataset.keep)).toBe('1');   // the same element: no redraw
  expect(await page.evaluate(() => window.scrollY)).toBe(400);
  nextAnswer(w, 'C01', 'btposts', 1, 1);                  // Abel's own row: his page is redrawn, still his, still at 400
  await step(page, POLL_MS);
  await expect(page.locator('.ta-detail h2')).toHaveText('Abel Stone');
  await expect(page.locator('[data-talv="btposts-1"]')).toContainText('1 of 7 answered (not finished)');
  expect(await page.evaluate(() => document.querySelector('.ta-detail').dataset.keep)).toBeUndefined();
  expect(await page.evaluate(() => window.scrollY)).toBe(400);
});

test('class line "Pre-trip: 1 done · 1 answering · 1 not started" with roll call in use', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w);
  await page.click('#ta_roll');
  await page.click('[data-tar="C03"]');                   // Lena ticked Here through roll call
  await expect(page.locator('#tr_count')).toHaveText('Here today: 3 of 3');
  await page.click('#tr_done');
  const pre = quizOf('pretrip').en, sc = quizOf('sc').en;
  const lines = (await page.locator('#ta_class .ta-classline').allInnerTexts()).map(flat);
  expect(lines).toEqual([pre + ': 1 done · 1 answering · 1 not started', sc + ': 0 done · 1 answering · 2 not started']);   // quiz order of the bank
  nextAnswer(w, 'C03', 'pretrip', 1, 1);                  // Lena starts: a poll moves her from not started to answering
  await step(page, POLL_MS);
  await expect.poll(async () => (await page.locator('#ta_class .ta-classline').first().innerText()).replace(/\s+/g, ' ')).toBe(pre + ': 1 done · 2 answering · 0 not started');
  await page.click('[data-tad="all"]');
  await expect(page.locator('#ta_class .ta-classline')).toHaveCount(0);   // Everyone has no class line
});

test('"Trello card for 12/12 not made yet: tries again tonight." and "Where everyone stands not updated in Trello yet: tries again tonight." only when trello_failed says so', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w);
  await expect(page.locator('#ta_failed')).toHaveText('');                                   // nothing failed: no line
  w.trello_failed = [{ what: 'day', day: '2026-12-12', at: '2026-12-12T00:15:00.000-09:00' }, { what: 'season', day: '2026-12-12', at: '2026-12-12T00:15:00.000-09:00' }];
  await step(page, POLL_MS);
  await expect.poll(async () => flat(await page.locator('#ta_failed').innerText())).toBe('Trello card for 12/12 not made yet: tries again tonight. Where everyone stands not updated in Trello yet: tries again tonight.');
  w.trello_failed = [];
  await step(page, POLL_MS);
  await expect(page.locator('#ta_failed')).toHaveText('');                                   // it mended: the lines go
});

test('Spanish: the class line and both Trello lines read in Spanish', async ({ page }) => {
  const w = world({ rows: fixtureRows(), extra: { trello_failed: [{ what: 'day', day: '2026-12-12', at: 'x' }, { what: 'season', day: '2026-12-12', at: 'x' }] } });
  await open(page, w, { es: true });
  await step(page, POLL_MS);
  const lines = (await page.locator('#ta_class .ta-classline').allInnerTexts()).map(flat);
  expect(lines[0]).toBe(quizOf('pretrip').es + ': 1 terminaron · 1 contestando · 0 sin empezar');   // Here = Abel and Bea only: 1 done, 1 answering, 0 not started
  expect(flat(await page.locator('#ta_failed').innerText())).toBe('La tarjeta de Trello del 12/12 todavía no se ha hecho: se vuelve a intentar esta noche. Cómo va cada quien todavía no se ha actualizado en Trello: se vuelve a intentar esta noche.');
});

// A tick never starts a read while one is out (`!reading` in schedulePoll). The poll chain is ONE timer set again when a tick ends, so the
// read that can be out under a tick is a deliberate one: the Refresh button (#ta_refresh) reads without touching the poll timer. The page
// clock also runs the call's own 15 s start limit, so the read must be out for under 15 page-seconds when the tick falls.
// On paper, base = reads so far, the fake holds a reply 3 s of real time (the reply already made); a sync() just before puts the next tick
// POLL_MS (30 s) ahead:
//   25 s on: Refresh -> read base + 1, held (the tick is 5 s away). 6 s on (31 s since the sync): the tick falls with that read 6 s old.
//   tip: the tick starts nothing, readCalls stays base + 1 (the mutant without `!reading` starts a second read: base + 2).
//   The held reply lands (3 s real); the tick set itself again when it ended, so POLL_MS after it one read goes out: base + 2.
test('a tick that falls while a read is still out starts no second read, and polling carries on after it lands', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w);
  await sync(page);
  const base = w.readCalls;
  await step(page, 25000);
  expect(w.readCalls).toBe(base);                         // 25 s: no tick yet
  w.holdReadsMs = 3000;
  await page.click('#ta_refresh');
  await expect.poll(() => w.readCalls).toBe(base + 1);    // the Refresh read, held 3 s
  w.holdReadsMs = 0;
  await step(page, 6000);                                 // the tick falls inside that hold
  expect(w.readCalls).toBe(base + 1);                     // none started under it
  await page.waitForTimeout(4500);                        // the held reply lands (3 s hold + room for a loaded machine: a late reply would skip the next tick)
  expect(w.readCalls).toBe(base + 1);
  await step(page, POLL_MS);
  expect(w.readCalls).toBe(base + 2);                     // one more, on the next tick
  expect(w.maxInflight || 0).toBeLessThanOrEqual(1);
});
