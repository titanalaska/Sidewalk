// Crew training, the crew's own screen (Task 9, 12/9/26): Crew -> Cards | Training, the quiz, the answer outbox, the level gate.
// The real page over file://, its own small fake backend (test/training-fake.js) answering materials-1 in the real server's shapes,
// made-up people only (C01 Abel Stone, C02 Bea Marsh, C03 Lena Cole a lead, Dana Park the dispatcher, Matthew = Matt).
//
// The bank (lib/trainbank.js), read here so every expected score is worked from the taps the test makes. Y = the statement is true (Yes is right).
// Re-cut 12/10/26: 13 how-to quizzes (no more 'general'); the generic tests below use buttons L1.
//   buttons L1 (8):   1:Y 2:Y 3:N 4:N 5:Y 6:N 7:N 8:Y
//   sc L1 (6):        1:Y 2:Y 3:N 4:N 5:Y 6:Y      sc L3 #1 carries the picture 'zone_hand'
//   snowblower L1 (4): 1:Y 2:N 3:Y 4:N             icemelt has ONE level (8 statements)
const { test, expect } = require('./no-real-weather.js');
const { toScreen } = require('./crewtab.js');
const path = require('path');
const url = require('url');
const bank = require('../lib/trainbank.js');
const { world, snowFake, holdAnswers } = require('./training-fake.js');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const { isSnow } = require('./snow-url.js');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');
const CLOCK = '2026-12-12T10:00:00-09:00';
const OUTBOX = 'snow-train-outbox';

test.use({ timezoneId: 'America/Anchorage' });

const quizOf = (id) => bank.QUIZZES.find((q) => q.id === id);
const listOf = (quiz, level) => quizOf(quiz).levels[level];

// Every statement of a level answered rightly, as rows (try 1): what a person who finished it has on the server.
let rowSeq = 0;
function answerRow(crew, quiz, level, s, said, tryN = 1) {
  rowSeq++;
  return { id: 'TR-S' + rowSeq, seq: rowSeq, kind: 'answer', crew_id: crew, quiz, level, num: s.n, said: said === undefined ? s.yes : said, try: tryN, at: '2026-12-11T09:00:00-09:00' };
}
function finished(crew, quiz, level) { return listOf(quiz, level).map((s) => answerRow(crew, quiz, level, s)); }

async function open(page, w, token, o = {}) {
  await page.setViewportSize({ width: o.width || 375, height: o.height || 700 });
  if (o.clock) await page.clock.install({ time: new Date(o.clockAt || CLOCK) });
  const fake = snowFake(w);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  w.actions = [];
  await page.route(isSnow, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    w.actions.push(body.action);
    const out = await fake(body);
    if (out === 'abort') return route.abort('failed');
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(out) });
  });
  await page.route(isInv, (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ profiles: [] }) }));
  // F2: the page's Date.now carries a skew the helpers step (settle), so the 400 ms tap guard is passed without spending real time.
  // Every click steps it by 450 ms first (capture phase, before the app's own handler) unless the test pauses its own page clock (noskew).
  await page.addInitScript((auto) => {
    const now = Date.now.bind(Date); window.__skew = 0; Date.now = () => now() + window.__skew;
    if (auto) document.addEventListener('click', () => { window.__skew += 450; }, true);
  }, !o.noskew);
  await page.addInitScript(([t, es, langs, held]) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('titan-snow-token', t);
      if (es) localStorage.setItem('snow-lang', 'es');
      if (held) localStorage.setItem('snow-train-outbox', held);   // answers a person left waiting on this phone earlier
      sessionStorage.setItem('seeded', '1');
    }
    // The phone's speech: records every call, with the voices this phone has.
    window.__speech = [];
    const voices = langs.map((l) => ({ lang: l, name: 'Voice ' + l }));
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      cancel() { window.__speech.push({ op: 'cancel' }); },
      speak(u) { window.__speech.push({ op: 'speak', text: u.text, lang: u.lang, voice: u.voice && u.voice.lang }); },
      getVoices() { return voices; } } });
    window.SpeechSynthesisUtterance = function (t) { this.text = t; };
  }, [token, !!o.es, o.voices || ['es-MX', 'en-US'], o.outbox ? JSON.stringify(o.outbox) : '']);
  await page.goto(PAGE);
  if (o.tab !== false) await toTraining(page);
  return errors;
}
// A crew or lead phone: Crew, then Training in its switch. Matt and the dispatcher: Crew, then the switch as well.
// A second phone: its own browser context (a context shares localStorage, so the language and the outbox would cross over).
async function newPhone(browser) { const c = await browser.newContext({ timezoneId: 'America/Anchorage' }); return c.newPage(); }
async function toTraining(page) {
  await page.locator('#tabs button').first().waitFor();
  if (await page.locator('#tabs [data-tab="crew"]').count()) { await page.click('#tabs [data-tab="crew"]'); await page.click('#crewsw [data-tab="training"]'); }
  else await toScreen(page, 'training');
}
const level = (page, quiz, n) => page.locator('[data-trq="' + quiz + '"][data-trl="' + n + '"]');
const speech = (page) => page.evaluate(() => window.__speech);
const outbox = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), OUTBOX);
// F2: Yes / No and Next ignore a tap for 400 ms after the screen they sit on was drawn, so a helper waits that out before it taps.
// On a paused page clock only the DATE moves (setSystemTime fires no timer), so the flush and retry timers stay where a test put them.
const GUARD = 450;
async function settle(page) {
  if (page.__t) { page.__t += GUARD; await page.clock.setSystemTime(new Date(page.__t)); } /* the page steps its own clock on every click (see open) */
}
async function yesNo(page, yes) { await settle(page); await page.click(yes ? '#tq_yes' : '#tq_no'); }
async function nextTap(page) { await settle(page); await page.click('#tq_next'); }

// Answers the statements of a level from the first one on screen, `says(s)` giving each tap, then Next after each.
async function play(page, quiz, lv, says, from = 1) {
  for (const s of listOf(quiz, lv)) {
    if (s.n < from) continue;
    await yesNo(page, says(s));
    await nextTap(page);
  }
}
const right = (s) => s.yes;
const flat = (a) => a.map((s) => s.replace(/\s+/g, ' ').trim());

test('crew: Crew has a Cards | Training switch; Training lists 7 check-offs "not yet" and 13 quizzes, each Begin', async ({ page }) => {
  const w = world();
  const errors = await open(page, w, 'tok-abel', { tab: false });
  await page.locator('#tabs button').first().waitFor();
  await page.click('#tabs [data-tab="crew"]');
  expect(await page.locator('#crewsw [data-tab]').allInnerTexts()).toEqual(['Cards', 'Training']);
  await page.click('#crewsw [data-tab="training"]');
  await expect(page.locator('#crewsw [data-tab="training"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#tabs [data-tab="crew"]')).toHaveAttribute('aria-current', 'page');   // the bar's Crew stays on for both screens
  await expect(page.locator('.tr-head h2')).toHaveText('My training');
  await expect(page.locator('.tr-checks li')).toHaveCount(7);   // on paper: here, sc, btclock, trailer, snowblower = 5, plus Snowrator and Bobcat (R52) = 7
  expect(flat(await page.locator('.tr-checks li').allInnerTexts())).toEqual(['○ Here not yet', '○ Shovel Command not yet', '○ BT clock not yet', '○ Trailer not yet', '○ Snowblower not yet', '○ Snowrator not yet', '○ Bobcat not yet']);
  await expect(page.locator('.tr-quiz')).toHaveCount(13);   // thirteen quizzes, as the bank has them
  expect(await page.locator('.tr-qname').allInnerTexts()).toEqual(bank.QUIZZES.map((q) => q.en));
  for (const q of bank.QUIZZES) {
    await expect(page.locator('[data-trquiz="' + q.id + '"] .tr-lv')).toHaveCount(1);   // level 1 only: nothing is finished
    await expect(page.locator('[data-trquiz="' + q.id + '"] .tr-lv')).toHaveText('L1 Begin');
  }
  expect(w.readCalls).toBeGreaterThanOrEqual(1);
  expect(errors).toEqual([]);
});

test('lead: the same switch and screen', async ({ page }) => {
  await open(page, world(), 'tok-lena', { tab: false });
  await page.locator('#tabs button').first().waitFor();
  await page.click('#tabs [data-tab="crew"]');
  expect(await page.locator('#crewsw [data-tab]').allInnerTexts()).toEqual(['Cards', 'Training']);
  await page.click('#crewsw [data-tab="training"]');
  await expect(page.locator('.tr-quiz')).toHaveCount(13);
});

test("Matt's Crew switch gets Training after Log (his own screen is trainingadmin.spec.js)", async ({ page }) => {
  await open(page, world(), 'tok-matt', { tab: false });
  await page.locator('#tabs button').first().waitFor();
  await page.click('#tabs [data-tab="board"]');
  expect(await page.locator('#crewsw [data-tab]').allInnerTexts()).toEqual(['Board', 'Roster1', 'Cards', 'Log', 'Training', 'Hours']);   // Roster1: the fake's waiting card C30 (Task 10) is the one person waiting
  await page.click('#crewsw [data-tab="training"]');
  await expect(page.locator('.tr-head h2')).toHaveText('Training');
});

test('check-offs: a crew phone shows its own with who and when, never another person, and never asks a trainer action', async ({ page }) => {
  // Abel: Here ticked by Dana Park 12/12 9:40 AM; Shovel Command ticked then taken back (a newer row) = not yet. Bea has Here ticked too.
  const rows = [
    { id: 'TR-1', seq: 1, kind: 'check', crew_id: 'C01', item: 'here', on: true, at: '2026-12-12T09:40:00-09:00', by_name: 'Dana Park' },
    { id: 'TR-2', seq: 2, kind: 'check', crew_id: 'C01', item: 'sc', on: true, at: '2026-12-12T09:50:00-09:00', by_name: 'Dana Park' },
    { id: 'TR-3', seq: 3, kind: 'check', crew_id: 'C01', item: 'sc', on: false, at: '2026-12-12T09:55:00-09:00', by_name: 'Dana Park' },
    { id: 'TR-4', seq: 4, kind: 'check', crew_id: 'C02', item: 'trailer', on: true, at: '2026-12-12T09:41:00-09:00', by_name: 'Dana Park' },
    ...finished('C02', 'buttons', 1),
  ];
  const w = world({ rows });
  await open(page, w, 'tok-abel');
  expect(flat(await page.locator('.tr-checks li').allInnerTexts())).toEqual(['✓ Here Dana Park · 12/12 9:40 AM', '○ Shovel Command not yet', '○ BT clock not yet', '○ Trailer not yet', '○ Snowblower not yet', '○ Snowrator not yet', '○ Bobcat not yet']);
  await expect(page.locator('body')).not.toContainText('Bea');
  await expect(level(page, 'buttons', 2)).toHaveCount(0);   // Bea's finished level 1 is not Abel's
  await expect(level(page, 'buttons', 1)).toHaveText('L1 Begin');
  await page.reload(); await toTraining(page);
  await expect(page.locator('.tr-quiz')).toHaveCount(13);
  expect(w.actions.filter((a) => /^train(Check|Fresh|PassMark)$/.test(a))).toEqual([]);   // a crew phone never asks them
  expect(w.refused).toEqual([]);
});

test('first answer wins: a statement the server already has is not changed by a later answer waiting in the outbox', async ({ page }) => {
  // snowblower L1: 1:Y 2:N 3:Y 4:N. The server already holds Yes on all four (#1 right, #2 wrong, #3 right, #4 wrong -> 2 of 4). The outbox holds the
  // right answers to the same four (as a retried tap would): they must not count. The level reads 2 of 4, not 4 of 4, before and after they go out.
  const rows = listOf('snowblower', 1).map((s) => answerRow('C01', 'snowblower', 1, s, true));
  const held = listOf('snowblower', 1).map((s) => ({ quiz: 'snowblower', level: 1, num: s.n, said: s.yes, try: 1, crew_id: 'C01' }));
  const w = world({ rows });
  await open(page, w, 'tok-abel', { outbox: held });
  await expect(level(page, 'snowblower', 1)).toHaveText('L1 ✓ 2 of 4');
  await expect.poll(() => w.received.length).toBe(4);   // they went out (the server keeps its first rows too)
  await expect.poll(async () => (await outbox(page)).length).toBe(0);
  await expect(level(page, 'snowblower', 1)).toHaveText('L1 ✓ 2 of 4');
  await page.click('#tr_refresh');
  await expect(level(page, 'snowblower', 1)).toHaveText('L1 ✓ 2 of 4');
});

test('a full quiz (buttons L1): 8 taps each move on while the first save is held out (gated, no stopwatch); 6 of 8 on paper', async ({ page }) => {
  // Taps: 1-6 the right answer, 7 and 8 the wrong one (7 is N, tap Yes; 8 is Y, tap No) -> 6 right, missed [7, 8] -> "6 of 8".
  // No wall-clock bound. The fake HOLDS the first trainAnswers call on a gate the test opens. The save is debounced 300 ms after the
  // last tap, so the order is made deterministic: answer 1, wait until the fake is HOLDING that save, and only then play the other
  // 15 taps. Every one of them (7 more answers, 8 Nexts, the end screen with "6 of 8") must land while that save is still out:
  // a tap or the end screen that waited on it could never get past statement 2. A busy laptop cannot fail this, a fast one cannot hide a wait.
  const w = world(); holdAnswers(w);
  await open(page, w, 'tok-abel');
  await level(page, 'buttons', 1).click();
  await expect(page.locator('.tq-pos')).toHaveText('1 of 8');
  const first = listOf('buttons', 1)[0];
  await yesNo(page, right(first));
  await expect.poll(() => w.answerCalls).toBe(1);   // the first save has left and the fake holds it at the gate
  await nextTap(page);
  await expect(page.locator('.tq-pos')).toHaveText('2 of 8');
  await play(page, 'buttons', 1, (s) => (s.n <= 6 ? right(s) : !s.yes), 2);
  await expect(page.locator('.tq-score')).toHaveText('✓ 6 of 8');   // the end screen, drawn with the first save still held
  expect(w.answerCalls).toBe(1);        // still the one held call: nothing else was sent while it was out
  expect(w.received.length).toBe(0);    // and the server has answered nothing
  await expect(page.locator('#tr_status')).toHaveText(/^Saving \d+ answers?…$/);
  w.releaseAnswers();
  await expect.poll(() => w.received.length, { timeout: 20000 }).toBe(8);
  await expect(page.locator('#tr_status')).toHaveText('', { timeout: 15000 });
  const keys = w.received.map((r) => r.quiz + '.' + r.level + '.' + r.num + '.' + r.try);
  expect(new Set(keys).size).toBe(8);   // none twice
  expect(w.received.every((r) => r.who === 'C01' && r.try === 1)).toBe(true);
  expect(await outbox(page)).toEqual([]);
});

test('"Saving N answers…" is drawn from what the outbox holds: 3 taps while the first call is out read 3, then 2, then nothing', async ({ page }) => {
  const w = world(); w.holdAnswersMs = 2500;
  await open(page, w, 'tok-abel');
  await level(page, 'snowblower', 1).click();
  await yesNo(page, true);   // flushed 300 ms later and held 2.5 s by the fake; the answer is on screen now
  await expect(page.locator('#tr_status')).toHaveText('Saving 1 answer…');
  await nextTap(page);
  await page.waitForTimeout(500);   // the first call is out; its answer is still in the outbox
  await yesNo(page, false); await nextTap(page);
  await yesNo(page, true);
  await expect(page.locator('#tr_status')).toHaveText('Saving 3 answers…');   // the in-flight answer still counts: read from pending()
  await expect.poll(() => w.received.length, { timeout: 15000 }).toBe(3);
  await expect(page.locator('#tr_status')).toHaveText('', { timeout: 15000 });
});

test("leaving mid-quiz at 5 and reopening starts at 6; the phone's Back leaves the quiz for the list", async ({ page }) => {
  const w = world();
  await open(page, w, 'tok-abel');
  await level(page, 'buttons', 1).click();
  const first5 = listOf('buttons', 1).slice(0, 5);
  for (const s of first5) { await yesNo(page, s.yes); if (s.n < 5) await nextTap(page); }   // the 5th is answered and its feedback shows, Next not tapped
  await page.click('#tq_back');
  await expect(page.locator('.tr-quiz')).toHaveCount(13);
  await expect(level(page, 'buttons', 1)).toHaveText('L1 Continue');
  await level(page, 'buttons', 1).click();
  await expect(page.locator('.tq-pos')).toHaveText('6 of 8');
  await page.goBack();   // the phone's Back: the quiz is its own step
  await expect(page.locator('#tr_refresh')).toBeVisible();
  await expect(page.locator('.tq')).toHaveCount(0);
  await expect(page.locator('.tr-quiz')).toHaveCount(13);
  await expect.poll(() => w.received.length, { timeout: 8000 }).toBe(5);
  await level(page, 'buttons', 1).click();
  await expect(page.locator('.tq-pos')).toHaveText('6 of 8');
});

test('Spanish phone: the Spanish statement big, the English small, Sí / No, the tabs in Spanish', async ({ page, browser }) => {
  const s = listOf('buttons', 1)[0];
  await open(page, world(), 'tok-abel', { es: true });
  await expect(page.locator('#crewsw [data-tab="training"]')).toHaveText('Formación');   // the switch's shorter word (Matt 12/12/26); the screen keeps Capacitación
  await expect(page.locator('.tr-head h2')).toHaveText('Mi capacitación');
  await expect(page.locator('.tr-checks li').first()).toContainText('todavía no');
  await expect(level(page, 'buttons', 1)).toHaveText('N1 Empezar');
  await level(page, 'buttons', 1).click();
  await expect(page.locator('.tq-big')).toHaveText(s.es);
  await expect(page.locator('.tq-small')).toHaveText(s.en);
  await expect(page.locator('#tq_yes')).toHaveText('✓ Sí');
  await expect(page.locator('#tq_no')).toHaveText('✗ No');
  await expect(page.locator('.tq-pos')).toHaveText('1 de 8');
  // English phone: the other way round
  const page2 = await newPhone(browser);
  await open(page2, world(), 'tok-abel');
  await level(page2, 'buttons', 1).click();
  await expect(page2.locator('.tq-big')).toHaveText(s.en);
  await expect(page2.locator('.tq-small')).toHaveText(s.es);
  await expect(page2.locator('#tq_yes')).toHaveText('✓ Yes');
});

test('speech: the sound button speaks the statement in the phone\'s language with es-MX; no Spanish voice says so and the text stays', async ({ page, browser }) => {
  const s = listOf('buttons', 1)[0];
  await open(page, world(), 'tok-abel', { es: true, voices: ['en-US', 'es-US', 'es-MX'] });
  await level(page, 'buttons', 1).click();
  await page.click('#tq_say');
  expect(await speech(page)).toEqual([{ op: 'cancel' }, { op: 'speak', text: s.es, lang: 'es-MX', voice: 'es-MX' }]);   // cancel first, then the es-MX voice (not es-US)
  await expect(page.locator('#tq_voice')).toHaveText('');
  // a Spanish phone with no Spanish voice
  const p2 = await newPhone(browser);
  await open(p2, world(), 'tok-abel', { es: true, voices: ['en-US'] });
  await level(p2, 'buttons', 1).click();
  await p2.click('#tq_say');
  await expect(p2.locator('#tq_voice')).toHaveText('Este teléfono no tiene voz en español.');
  await expect(p2.locator('.tq-big')).toHaveText(s.es);
  expect((await speech(p2)).filter((x) => x.op === 'speak')).toEqual([]);
  // an English phone with no Spanish voice reads English and is not troubled; with no English voice it says so in English
  const p3 = await newPhone(browser);
  await open(p3, world(), 'tok-abel', { voices: ['es-MX'] });
  await level(p3, 'buttons', 1).click();
  await p3.click('#tq_say');
  await expect(p3.locator('#tq_voice')).toHaveText('This phone has no English voice.');
});

test('speech: an answer is spoken ("Right", or the answer and its fix) and the picture is never read', async ({ page }) => {
  // snowblower L1 #2 is N (the fix: "Tell your lead before you leave. ..."): tapping Yes is wrong.
  const s2 = listOf('snowblower', 1)[1];
  await open(page, world(), 'tok-abel');
  await level(page, 'snowblower', 1).click();
  await yesNo(page, true); await nextTap(page);   // #1 is Y: right
  expect((await speech(page)).filter((x) => x.op === 'speak').map((x) => x.text)).toEqual(['Right']);
  await yesNo(page, true);                                  // #2 is N: wrong
  const said = (await speech(page)).filter((x) => x.op === 'speak').map((x) => x.text);
  expect(said[1]).toBe('The answer is No. ' + s2.fix_en);
  await expect(page.locator('.tq-fb')).toContainText('The answer is No');
  await expect(page.locator('.tq-fb .tq-fix').first()).toHaveText(s2.fix_en);
});

test('320 x 568 on a Spanish phone: the longest statement (155 characters) shows both answer buttons inside the viewport, each at least 52 px tall', async ({ page }) => {
  let best = null;
  for (const q of bank.QUIZZES) for (const lv of Object.keys(q.levels)) for (const s of q.levels[lv]) if (!best || s.es.length > best.s.es.length) best = { q, lv: Number(lv), s };
  expect(best.s.es.length).toBe(155);
  // seed: everything before the longest statement is answered (every lower level of that quiz, then the statements before it)
  const rows = [];
  for (let l = 1; l < best.lv; l++) rows.push(...finished('C01', best.q.id, l));
  for (const s of listOf(best.q.id, best.lv)) if (s.n < best.s.n) rows.push(answerRow('C01', best.q.id, best.lv, s));
  const w = world({ rows });
  await open(page, w, 'tok-abel', { es: true, width: 320, height: 568 });
  await level(page, best.q.id, best.lv).click();
  await expect(page.locator('.tq-big')).toHaveText(best.s.es);
  const vh = 568, nav = await page.locator('nav').boundingBox();
  for (const id of ['#tq_yes', '#tq_no']) {
    const b = await page.locator(id).boundingBox();
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.y + b.height).toBeLessThanOrEqual(nav.y);   // above the bottom bar, in the window, no scroll
    expect(b.y + b.height).toBeLessThanOrEqual(vh);
    expect(b.height).toBeGreaterThanOrEqual(52);
  }
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  const yes = await page.locator('#tq_yes').boundingBox(), no = await page.locator('#tq_no').boundingBox();
  expect(yes.x + yes.width).toBeLessThanOrEqual(no.x + 1);   // side by side, never overlapping
  expect(no.x + no.width).toBeLessThanOrEqual(320);
});

test('offline: the quiz finishes with no signal; "No signal…" shows; when the server answers again the outbox empties', async ({ page }) => {
  // snowblower L1 has 4 statements; the fake fails the first 2 trainAnswers calls like no signal. Retries wait 3 s, then 10 s (nextDelay 0, 1).
  const w = world(); w.networkAnswers = 2;
  await open(page, w, 'tok-abel', { clock: true, noskew: true });
  await page.clock.pauseAt(new Date('2026-12-12T10:00:30-09:00'));   // the page's clock stands still: a slow machine cannot let a retry fire early
  page.__t = Date.parse('2026-12-12T10:00:30-09:00');
  await level(page, 'snowblower', 1).click();
  await play(page, 'snowblower', 1, right);
  await expect(page.locator('.tq-score')).toHaveText('✓ 4 of 4');
  await page.clock.runFor(400);   // the 300 ms flush: all 4 taps go as ONE call, which fails like no signal
  await expect.poll(() => w.answerCalls).toBe(1);
  await expect(page.locator('#tr_status')).toHaveText("No signal: they will be saved when it's back.");
  expect((await outbox(page)).length).toBe(4);
  await page.clock.runFor(3100);
  await expect.poll(() => w.answerCalls).toBe(2);
  await expect(page.locator('#tr_status')).toHaveText("No signal: they will be saved when it's back.");
  await page.clock.runFor(10100);
  await expect.poll(() => w.received.length).toBe(4);
  await expect(page.locator('#tr_status')).toHaveText('');
  expect(await outbox(page)).toEqual([]);
  expect(w.answerCalls).toBe(3);
});

test('levels: level 2 shows only once level 1 is finished (no pass mark: any score); a one-level quiz never shows a second', async ({ page }) => {
  // icemelt has ONE level (8 statements): even finished it lists L1 only. snowblower L1: 4 wrong taps = 0 of 4, which opens L2 with no pass mark.
  const w = world({ rows: finished('C01', 'icemelt', 1) });
  await open(page, w, 'tok-abel');
  await expect(level(page, 'snowblower', 2)).toHaveCount(0);
  await expect(level(page, 'icemelt', 1)).toHaveText(/^L1 ✓ 8 of 8$/);
  await expect(page.locator('[data-trquiz="icemelt"] .tr-lv')).toHaveCount(1);
  await level(page, 'snowblower', 1).click();
  await play(page, 'snowblower', 1, (s) => !s.yes);   // every tap the wrong one
  await expect(page.locator('.tq-score')).toHaveText('✓ 0 of 4');
  await page.click('#tq_back2');
  await expect(level(page, 'snowblower', 1)).toHaveText('L1 ✓ 0 of 4');
  await expect(level(page, 'snowblower', 2)).toHaveText('L2 Begin');
  await expect(level(page, 'snowblower', 3)).toHaveCount(0);   // snowblower has two levels
});

test('levels: with a pass mark of 75, 2 of 6 on sc L1 keeps L2 closed until a fresh try reaches 5 (75% of 6 = 4.5, so 5)', async ({ page }) => {
  // sc L1: 1:Y 2:Y 3:N 4:N 5:Y 6:Y. First try taps: 1 Yes (right), 2 Yes (right), 3 Yes (wrong), 4 Yes (wrong), 5 No (wrong), 6 No (wrong)
  // -> 2 of 6; 2 < 5: closed.
  // Fresh try (Matt gives it): 1 Yes, 2 Yes, 3 No, 4 No right; 5 No wrong; 6 Yes right -> 5 of 6; 5 >= 5 (passNeeds(75, 6) = 5): L2 opens.
  const w = world({ rows: [{ id: 'TR-P', seq: 1, kind: 'pass', mark: 75, at: '2026-12-11T08:00:00-09:00' }] });
  const fake = snowFake(w);
  await open(page, w, 'tok-abel');
  await level(page, 'sc', 1).click();
  const first = { 1: true, 2: true, 3: true, 4: true, 5: false, 6: false };
  await play(page, 'sc', 1, (s) => first[s.n]);
  await expect(page.locator('.tq-score')).toHaveText('✓ 2 of 6');
  await expect.poll(() => w.received.length).toBe(6);
  await page.click('#tq_back2');
  await expect(level(page, 'sc', 1)).toHaveText('L1 ✓ 2 of 6');
  await expect(level(page, 'sc', 2)).toHaveCount(0);
  // Matt gives a fresh try; the crew phone reads it on Refresh
  const r = await fake({ action: 'trainFresh', token: 'tok-matt', crew_id: 'C01', quiz: 'sc', level: 1 });
  expect(r.ok).toBe(true);
  await page.click('#tr_refresh');
  await expect(level(page, 'sc', 1)).toHaveText('L1 ✓ 2 of 6 Begin');   // the old score stays until the new try is finished
  await expect(level(page, 'sc', 2)).toHaveCount(0);
  await level(page, 'sc', 1).click();
  await expect(page.locator('.tq-pos')).toHaveText('1 of 6');
  const second = { 1: true, 2: true, 3: false, 4: false, 5: false, 6: true };
  await play(page, 'sc', 1, (s) => second[s.n]);
  await expect(page.locator('.tq-score')).toHaveText('✓ 5 of 6');
  await page.click('#tq_back2');
  await expect(level(page, 'sc', 1)).toHaveText('L1 ✓ 5 of 6');
  await expect(level(page, 'sc', 2)).toHaveText('L2 Begin');
  await expect.poll(() => w.received.filter((x) => x.try === 2).length).toBe(6);   // the second try went out as try 2
});

test('the picture: sc L3 #1 shows it above the statement, hidden from a screen reader, and never spoken', async ({ page, browser }) => {
  const s = listOf('sc', 3)[0];
  expect(s.pic).toBe('zone_hand');
  await open(page, world({ rows: [...finished('C01', 'sc', 1), ...finished('C01', 'sc', 2)] }), 'tok-abel');
  await level(page, 'sc', 3).click();
  const pic = page.locator('.tq-pic');
  await expect(pic).toHaveAttribute('aria-hidden', 'true');
  await expect(pic.locator('svg')).toHaveCount(1);
  const pb = await pic.boundingBox(), bb = await page.locator('.tq-big').boundingBox();
  expect(pb.y + pb.height).toBeLessThanOrEqual(bb.y + 1);   // above the statement
  await page.click('#tq_say');
  const spoken = (await speech(page)).filter((x) => x.op === 'speak');
  expect(spoken.map((x) => x.text)).toEqual([s.en]);   // the statement alone: no picture, no words from it
  // a statement with no picture draws none
  const p2 = await newPhone(browser);
  await open(p2, world(), 'tok-abel');
  await level(p2, 'buttons', 1).click();
  await expect(p2.locator('.tq-pic')).toHaveCount(0);
});

test('the end: "See answers" lists the missed statements first, with what was said, what is right and the fix', async ({ page }) => {
  // snowblower L1: 1:Y 2:N 3:Y 4:N. Taps Yes on all four: #1 right, #2 wrong, #3 right, #4 wrong -> "2 of 4", missed [2, 4].
  // Order on screen: 2, 4 (missed, in order), then 1, 3.
  await open(page, world(), 'tok-abel');
  await level(page, 'snowblower', 1).click();
  await play(page, 'snowblower', 1, () => true);
  await expect(page.locator('.tq-score')).toHaveText('✓ 2 of 4');
  await page.click('#tq_answers');
  expect(await page.locator('[data-trs]').evaluateAll((a) => a.map((x) => x.dataset.trs))).toEqual(['2', '4', '1', '3']);
  const two = page.locator('[data-trs="2"]'), s2 = listOf('snowblower', 1)[1];
  await expect(two.locator('.tq-big')).toHaveText(s2.en);
  expect(await two.locator('.tq-youl').allInnerTexts()).toEqual(['You said Yes', 'Right answer No']);
  await expect(two.locator('.tq-fix').first()).toHaveText(s2.fix_en);
  await expect(page.locator('[data-trs="1"] .tq-fix')).toHaveCount(0);   // a right one carries no fix
  await page.locator('[data-trs="2"] [data-trsay]').click();
  const spoken = (await speech(page)).filter((x) => x.op === 'speak').map((x) => x.text);
  expect(spoken[spoken.length - 1]).toBe(s2.en + ' The answer is No. ' + s2.fix_en);   // the statement ends with its own full stop
  await page.click('#tq_endback');
  await expect(page.locator('.tq-score')).toHaveText('✓ 2 of 4');
});

test('Sign-out clears only the read copy; a second person on the phone never sends or sees the first one\'s answers; the first sends them next time', async ({ page }) => {
  // Abel answers buttons #1 Y, #2 Y, #3 N rightly with no signal: 3 entries wait. He signs out. Bea signs in on the same phone: nothing goes out
  // and none of Abel's progress shows. Abel signs in again: his 3 go out as C01's and his progress is on screen.
  const w = world(); w.networkAnswers = 99;
  await open(page, w, 'tok-abel');
  await level(page, 'buttons', 1).click();
  for (const s of listOf('buttons', 1).slice(0, 3)) { await yesNo(page, s.yes); await nextTap(page); }
  await expect.poll(() => w.answerCalls).toBeGreaterThanOrEqual(1);
  await expect(page.locator('#tr_status')).toHaveText("No signal: they will be saved when it's back.");
  expect((await outbox(page)).length).toBe(3);
  expect(await page.evaluate(() => localStorage.getItem('snow-training'))).not.toBeNull();   // the read copy
  await page.click('#signout');
  await expect(page.locator('#signin')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('snow-training'))).toBeNull();        // gone with the sign-out
  const kept = await outbox(page);
  expect(kept.length).toBe(3);                                                                  // the outbox is NOT cleared
  expect(kept.every((e) => e.crew_id === 'C01')).toBe(true);
  // Bea on the same phone, the server answering again
  w.networkAnswers = 0;
  const calls = w.answerCalls;
  await page.evaluate(() => localStorage.setItem('titan-snow-token', 'tok-bea'));
  await page.reload(); await toTraining(page);
  await expect(page.locator('.tr-quiz')).toHaveCount(13);
  await page.waitForTimeout(1500);
  expect(w.answerCalls).toBe(calls);                                                            // nothing of Abel's was sent
  expect(w.received).toEqual([]);
  await expect(level(page, 'buttons', 1)).toHaveText('L1 Begin');                               // none of Abel's progress is on her screen
  await expect(page.locator('#tr_status')).toHaveText('');
  expect((await outbox(page)).length).toBe(3);
  // Abel again
  await page.evaluate(() => localStorage.setItem('titan-snow-token', 'tok-abel'));
  await page.reload(); await toTraining(page);
  await expect.poll(() => w.received.length).toBe(3);
  expect(w.received.every((r) => r.who === 'C01' && r.quiz === 'buttons' && r.level === 1 && r.try === 1)).toBe(true);
  expect(w.received.map((r) => r.num)).toEqual([1, 2, 3]);
  await expect(level(page, 'buttons', 1)).toHaveText('L1 Continue');                            // his three answers count
  await expect.poll(async () => (await outbox(page)).length).toBe(0);
});

test('a card not added yet: the quiz keeps going and says the answers wait for Matt; they go once the card is added', async ({ page }) => {
  const w = world();
  await open(page, w, 'tok-abel', { clock: true });
  w.pending.C01 = true;   // after sign-in Matt's card for Abel went back to waiting: every call answers pending_card
  await level(page, 'snowblower', 1).click();
  await play(page, 'snowblower', 1, right);
  await expect(page.locator('.tq-score')).toHaveText('✓ 4 of 4');   // the quiz went on to its end
  await expect(page.locator('#tr_status')).toHaveText('Your answers will be saved when Matt adds your card.');
  await expect(page.locator('#signin')).toHaveCount(0);            // not read as signed out
  expect(w.received).toEqual([]);
  w.pending.C01 = false;
  // The box tries again after 3 s, then 10 s, each wait starting when the try before it was refused. The clock also runs by itself, so on a
  // slow machine the first try has already gone: step it until the answers arrive.
  await expect(async () => {
    await page.clock.fastForward(3100);
    await expect.poll(() => w.received.length, { timeout: 250 }).toBe(4);
  }).toPass({ timeout: 10000 });
  await expect(page.locator('#tr_status')).toHaveText('');
  expect(await outbox(page)).toEqual([]);
});

test('Spanish: the outbox line, the end and the answers read in Spanish', async ({ page }) => {
  const w = world(); w.holdAnswersMs = 3000;
  await open(page, w, 'tok-abel', { es: true });
  await level(page, 'snowblower', 1).click();
  await yesNo(page, true);   // #1 is Y: right
  await expect(page.locator('.tq-fb')).toHaveText('Correcto');
  await expect(page.locator('#tr_status')).toHaveText('Guardando 1 respuesta…');
  await nextTap(page);
  await yesNo(page, true);   // #2 is N: wrong
  await expect(page.locator('.tq-fb b')).toHaveText('La respuesta es No');
  await expect(page.locator('#tq_next')).toHaveText('Siguiente');
  await nextTap(page);
  await yesNo(page, true); await nextTap(page);
  await yesNo(page, true); await nextTap(page);
  await expect(page.locator('.tq-score')).toHaveText('✓ 2 de 4');
  await page.click('#tq_answers');
  await expect(page.locator('[data-trs="2"] .tq-youl').first()).toHaveText('Tú dijiste Sí');
  await expect(page.locator('#tq_answers, #tq_endback')).toHaveText('Atrás');
});

// ---------- review fixes F1p, F2, F3 (12/10/26) ----------

test('F1p: answers tapped offline on 12/10 reach the server on 12/12 each with its own tap time, and are filed under 12/10', async ({ page }) => {
  // The phone is offline from 12/10 6:30 PM (Anchorage). Two answers are tapped, the person goes to the Storm tab, and two days later the page
  // clock reads 12/12 9:00 AM and Training opens. The fake files each answer by CrewTraining.filedAt (a tap time inside the last 14 days
  // stands) and writes got_at as its own arrival time; a fake that dated by arrival would put every row on 12/12.
  const w = world(); w.networkAnswers = 1000;
  await open(page, w, 'tok-abel', { clock: true, noskew: true, clockAt: '2026-12-10T18:30:00-09:00' });
  await page.clock.pauseAt(new Date('2026-12-10T18:30:30-09:00'));
  page.__t = Date.parse('2026-12-10T18:30:30-09:00');
  await level(page, 'snowblower', 1).click();
  await yesNo(page, true); await nextTap(page);
  await yesNo(page, false);
  const held = await outbox(page);
  expect(held.length).toBe(2);
  expect(held.every((e) => typeof e.tapped_at === 'number' && e.tapped_at > Date.parse('2026-12-10T18:30:30-09:00') && e.tapped_at < Date.parse('2026-12-10T18:32:00-09:00'))).toBe(true);
  expect(held[1].tapped_at).toBeGreaterThan(held[0].tapped_at);
  await page.click('#tabs [data-tab="storm"]');
  w.networkAnswers = 0;
  page.__t = Date.parse('2026-12-12T09:00:00-09:00');
  await page.clock.setSystemTime(new Date(page.__t));
  await toTraining(page);
  await expect.poll(() => w.received.length).toBe(2);
  expect(w.received.map((r) => r.tapped_at)).toEqual(held.map((e) => e.tapped_at));
  expect(w.received.every((r) => r.at.startsWith('2026-12-10T18:3'))).toBe(true);   // filed under the tap, not the arrival
  expect(w.rows.filter((r) => r.kind === 'answer').every((r) => r.at.startsWith('2026-12-10') && r.got_at.startsWith('2026-12-12'))).toBe(true);
  expect(await outbox(page)).toEqual([]);
});

test('F2: a quick second tap never answers a statement nobody has read, and a quick Next never skips the result', async ({ page }) => {
  const w = world();
  await open(page, w, 'tok-abel', { clock: true, noskew: true });
  await page.clock.pauseAt(new Date('2026-12-12T10:00:30-09:00'));   // Date.now stands still: "at once" is 0 ms
  page.__t = Date.parse('2026-12-12T10:00:30-09:00');
  await level(page, 'snowblower', 1).click();
  await yesNo(page, true);   // #1 answered
  expect((await outbox(page)).length).toBe(1);
  await page.click('#tq_next');   // at once: the result stays
  await expect(page.locator('.tq-fb')).toHaveCount(1);
  await expect(page.locator('.tq-pos')).toHaveText('1 of 4');
  await settle(page);
  await page.click('#tq_next');   // 450 ms later: on to #2
  await expect(page.locator('.tq-pos')).toHaveText('2 of 4');
  await page.click('#tq_yes');    // at once: statement #2 is not answered
  await expect(page.locator('#tq_yes')).toHaveCount(1);
  await expect(page.locator('.tq-fb')).toHaveCount(0);
  expect((await outbox(page)).length).toBe(1);
  await settle(page);
  await page.click('#tq_yes');
  await expect(page.locator('.tq-fb')).toHaveCount(1);
  expect((await outbox(page)).length).toBe(2);
});

test('F3: the header EN / ES switch redraws the quiz list and a statement at once, and speaks nothing', async ({ page }) => {
  const w = world();
  await open(page, w, 'tok-abel');
  const q = bank.QUIZZES.find((x) => x.id === 'snowblower');
  const s = listOf('snowblower', 1)[0];
  await expect(page.locator('[data-trquiz="snowblower"] .tr-qname')).toHaveText(q.en);
  await page.click('#langWrap [data-lang="es"]');
  await expect(page.locator('[data-trquiz="snowblower"] .tr-qname')).toHaveText(q.es);
  await page.click('#langWrap [data-lang="en"]');
  await expect(page.locator('[data-trquiz="snowblower"] .tr-qname')).toHaveText(q.en);
  await level(page, 'snowblower', 1).click();
  await expect(page.locator('.tq-big')).toHaveText(s.en);
  const before = (await speech(page)).length;
  await page.click('#langWrap [data-lang="es"]');
  await expect(page.locator('.tq-big')).toHaveText(s.es);
  await expect(page.locator('.tq-small')).toHaveText(s.en);
  await page.click('#langWrap [data-lang="en"]');
  await expect(page.locator('.tq-big')).toHaveText(s.en);
  await expect(page.locator('.tq-small')).toHaveText(s.es);
  expect((await speech(page)).length).toBe(before);   // a redraw never speaks
});

test('pretrip: someone who answered 1-5 sees Pre-trip not finished and is asked only #6', async ({ page }) => {
  // On paper: pretrip L1 asks 1,2,3,4,6 (#5 is retired). Rows for 1..5 cover four of the five asked, so the level is open to continue, at 5 of 5.
  const w = world({ rows: listOf('pretrip', 1).filter((s) => s.n <= 5).map((s) => answerRow('C01', 'pretrip', 1, s)) });
  await open(page, w, 'tok-abel');
  await expect(level(page, 'pretrip', 1)).toHaveText('L1 Continue');
  await level(page, 'pretrip', 1).click();
  await expect(page.locator('.tq-pos')).toHaveText('5 of 5');
  await expect(page.locator('.tq-text, .tq')).toContainText('Gear can ride on the trailer or in the truck bed, as long as it is strapped down.');
});
