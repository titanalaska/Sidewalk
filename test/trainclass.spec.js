// Class mode, the crew's phone (Task 4, 12/17/26): a phone ticked Here while the trainer's class is open shows ONLY the class question;
// the answer locks with "Answer saved. Wait for Matt." until the trainer taps Show answer; a phone not Here sees the whole list; a class
// that ends (by the trainer, or in the fake) gives the list back on the next poll.
// The real page over file://, its own fake backend (test/training-fake.js: getClass and the class actions through the shared
// CrewTrainClass), made-up people only (C01 Abel Stone, C02 Bea Marsh, Matthew = Matt).
//
// The bank, read here so every expected line is worked from it: Pre-trip L1 asks statements 1,2,3,4,6 (5 is retired).
//   1: Yes is right. 4: No is right, fix "It goes in the truck, with the route sheet." (en).
// The page clock is installed (running); a poll is stepped with runFor, and the page's Date.now carries a skew that every click steps
// by 450 ms (as test/training.spec.js does) so the 400 ms tap guard never costs real time.
const { test, expect } = require('./no-real-weather.js');
const path = require('path');
const url = require('url');
const bank = require('../lib/trainbank.js');
const { world, snowFake } = require('./training-fake.js');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const { isSnow } = require('./snow-url.js');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');
const CLOCK = '2026-12-12T10:00:00-09:00';
const DAY = '2026-12-12';
test.use({ timezoneId: 'America/Anchorage' });

const pretrip = bank.QUIZZES.find((q) => q.id === 'pretrip');
const stmt = (n) => pretrip.levels[1].find((s) => s.n === n);
let seq = 0;
const here = (id) => { seq++; return { id: 'TR-H' + seq, seq, kind: 'check', crew_id: id, item: 'here', on: true, at: DAY + 'T09:00:00-09:00', by_name: 'x' }; };
const old = (id, n, said) => { seq++; return { id: 'TR-O' + seq, seq, kind: 'answer', crew_id: id, quiz: 'pretrip', level: 1, num: n, said, try: 1, at: '2026-12-11T09:00:00-09:00' }; };
// C01 and C02 are Here; C01 has an answer from an earlier day in try 1, so the class gives C01 a fresh try (2) and the phone must send 2.
function classWorld(o = {}) {
  seq = 0;
  const rows = [here('C01'), old('C01', 1, true)];
  if (!o.onlyC01) rows.push(here('C02'));
  return world({ rows, extra: { at: DAY + 'T10:00:00-09:00', ...o.extra } });
}
const asMatt = (w, body) => snowFake(w)({ token: 'tok-matt', ...body });
const openClass = (w) => asMatt(w, { action: 'classOpen', quiz: 'pretrip', level: 1 });
const classId = (w) => w.rows.filter((r) => r.kind === 'class').pop().class_id;

async function open(page, w, token, o = {}) {
  await page.setViewportSize({ width: o.width || 375, height: 700 });
  await page.clock.install({ time: new Date(CLOCK) });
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
  await page.addInitScript(() => {
    const now = Date.now.bind(Date); window.__skew = 0; Date.now = () => now() + window.__skew;
    document.addEventListener('click', () => { window.__skew += 450; }, true);
    window.__speech = [];
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      cancel() {}, speak(u) { window.__speech.push({ text: u.text, lang: u.lang }); }, getVoices() { return [{ lang: 'en-US', name: 'v' }, { lang: 'es-MX', name: 'w' }]; } } });
    window.SpeechSynthesisUtterance = function (t) { this.text = t; };
  });
  await page.addInitScript(([t, es]) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('titan-snow-token', t);
      if (es) localStorage.setItem('snow-lang', 'es');
      sessionStorage.setItem('seeded', '1');
    }
  }, [token, !!o.es]);
  await page.goto(PAGE);
  await toTraining(page);
  return errors;
}
async function toTraining(page) {
  await page.locator('#tabs button').first().waitFor();
  await page.click('#tabs [data-tab="crew"]');
  await page.click('#crewsw [data-tab="training"]');
}
const poll = async (page, ms = 5000) => { await page.clock.runFor(ms); await page.waitForTimeout(300); };
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const main = (page) => page.locator('main');

test('a phone ticked Here sees only the class question: the quiz list is gone', async ({ page }) => {
  const w = classWorld();
  await openClass(w);
  const errors = await open(page, w, 'tok-abel');
  await expect(page.locator('.tq-class')).toBeVisible();
  await expect(page.locator('.tq-big')).toHaveText(stmt(1).en);          // the class opens on the first live statement (#1)
  await expect(page.locator('.tq-qn')).toContainText('Class: ' + pretrip.en + ' L1');
  await expect(page.locator('[data-trquiz]')).toHaveCount(0);            // no quiz list
  await expect(page.locator('.tr-checks')).toHaveCount(0);               // no check-off list
  await expect(page.locator('.tr-head')).toHaveCount(0);
  await expect(page.locator('#tq_yes')).toBeVisible();
  await expect(page.locator('#tq_no')).toBeVisible();
  await expect(page.locator('#tq_back')).toHaveCount(0);                 // nothing to go back to
  expect(errors).toEqual([]);
});

test('an answer is sent at once with the class try, locks as "Answer saved. Wait for Matt." and shows no Right or fix', async ({ page }) => {
  const w = classWorld();
  await openClass(w);
  await open(page, w, 'tok-abel');
  await page.locator('#tq_yes').waitFor();
  await page.click('#tq_yes');
  await expect(page.locator('#tq_wait')).toHaveText('Answer saved. Wait for Matt.');
  await expect(page.locator('.tq-fb')).toHaveCount(0);
  await expect(page.locator('#tq_yes')).toHaveCount(0);
  await expect(main(page)).not.toContainText('Right');
  // The phone sent my_try (2: the class gave Abel a fresh try over his old answer), with no wait for the 300 ms flush timer to matter.
  await expect.poll(() => w.received.length).toBe(1);
  expect(w.received[0]).toMatchObject({ who: 'C01', quiz: 'pretrip', level: 1, num: 1, said: true, try: 2 });
  await expect(page.locator('#tr_status')).toHaveText('');               // nothing left waiting
});

test('after Show answer the next poll draws Right, or the answer with its fix, with a speaker button that speaks only when tapped', async ({ page }) => {
  const w = classWorld();
  await openClass(w);
  await open(page, w, 'tok-abel');
  await page.locator('#tq_yes').waitFor();
  await page.click('#tq_yes');
  await expect(page.locator('#tq_wait')).toBeVisible();
  await expect.poll(() => w.received.length).toBe(1);
  await asMatt(w, { action: 'classShow', class_id: classId(w) });
  await poll(page);                                                       // one poll
  await expect(page.locator('.tq-fb.right')).toHaveText('Right');
  await expect(page.locator('#tq_wait')).toHaveCount(0);
  expect(await page.evaluate(() => window.__speech)).toEqual([]);         // never read automatically
  await page.click('#tq_say');
  expect((await page.evaluate(() => window.__speech)).map((x) => x.text)).toEqual(['Right']);
  // Next question: the trainer moves to #4 (No is right); Abel says Yes (wrong); Show answer gives the answer and the fix.
  await asMatt(w, { action: 'classMove', class_id: classId(w), num: 4 });
  await poll(page);
  await expect(page.locator('.tq-big')).toHaveText(stmt(4).en);
  await expect(page.locator('#tq_yes')).toBeVisible();
  await expect(page.locator('.tq-fb')).toHaveCount(0);
  await page.click('#tq_yes');
  await expect(page.locator('#tq_wait')).toHaveText('Answer saved. Wait for Matt.');
  await expect.poll(() => w.received.length).toBe(2);
  await asMatt(w, { action: 'classShow', class_id: classId(w) });
  await poll(page);
  await expect(page.locator('.tq-fb.wrong')).toContainText('The answer is No');
  await expect(page.locator('.tq-fb.wrong .tq-fix').first()).toHaveText(stmt(4).fix_en);
});

test('between questions (the results screen) the phone says Wait for Matt', async ({ page }) => {
  const w = classWorld();
  await openClass(w);
  await open(page, w, 'tok-abel');
  await page.locator('#tq_yes').waitFor();
  await asMatt(w, { action: 'classMove', class_id: classId(w), num: null });
  await poll(page);
  await expect(page.locator('#tq_wait')).toHaveText('Wait for Matt');
  await expect(page.locator('#tq_yes')).toHaveCount(0);
  await expect(page.locator('.tq-big')).toHaveCount(0);
});

test('a phone NOT ticked Here sees the full list while a class is open', async ({ page }) => {
  const w = classWorld({ onlyC01: true });                                // Bea (C02) is not Here
  await openClass(w);
  await open(page, w, 'tok-bea');
  await expect(page.locator('.tr-head h2')).toHaveText('My training');
  await expect(page.locator('.tr-quiz')).toHaveCount(13);
  await expect(page.locator('.tq-class')).toHaveCount(0);
  await poll(page);
  await expect(page.locator('.tq-class')).toHaveCount(0);                 // still not, after a poll
  await expect(page.locator('.tr-quiz')).toHaveCount(13);
});

test('a class that ends gives the held phone the full list on its next poll (never stranded on Wait for Matt)', async ({ page }) => {
  const w = classWorld();
  await openClass(w);
  await open(page, w, 'tok-abel');
  await page.locator('#tq_yes').waitFor();
  await page.click('#tq_yes');
  await expect(page.locator('#tq_wait')).toHaveText('Answer saved. Wait for Matt.');
  await asMatt(w, { action: 'classEnd', class_id: classId(w) });
  await poll(page);
  await expect(page.locator('.tr-quiz')).toHaveCount(13);
  await expect(page.locator('.tq-class')).toHaveCount(0);
  await expect(page.locator('#tq_wait')).toHaveCount(0);
  // The same when the class ends by itself (3 hours idle): the fake's clock moves, the server's rows are unchanged.
  const w2 = classWorld();
  await openClass(w2);
  const p2 = await page.context().newPage();
  await open(p2, w2, 'tok-abel');
  await p2.locator('#tq_yes').waitFor();
  w2.at = DAY + 'T13:30:00-09:00';                                        // 3.5 h after the open (10:00)
  await poll(p2);
  await expect(p2.locator('.tr-quiz')).toHaveCount(13);
});

test('a person ticked Here in the middle of the class gets the class question on their next poll', async ({ page }) => {
  const w = classWorld({ onlyC01: true });
  await openClass(w);
  await open(page, w, 'tok-bea');
  await expect(page.locator('.tr-quiz')).toHaveCount(13);
  await asMatt(w, { action: 'trainCheck', crew_id: 'C02', item: 'here', on: true });
  await poll(page);
  await expect(page.locator('.tq-class')).toBeVisible();
  await expect(page.locator('.tq-big')).toHaveText(stmt(1).en);
  await expect(page.locator('[data-trquiz]')).toHaveCount(0);
});

test('reload in the middle of a question after answering: still "Answer saved" (the server keeps my_said)', async ({ page }) => {
  const w = classWorld();
  await openClass(w);
  await open(page, w, 'tok-abel');
  await page.locator('#tq_yes').waitFor();
  await page.click('#tq_no');
  await expect.poll(() => w.received.length).toBe(1);
  await page.reload();
  await toTraining(page);
  await expect(page.locator('#tq_wait')).toHaveText('Answer saved. Wait for Matt.');
  await expect(page.locator('#tq_yes')).toHaveCount(0);
  await expect(page.locator('.tq-fb')).toHaveCount(0);
  expect(w.received.length).toBe(1);                                      // nothing sent twice
});

test('polling: getClass every 5 s while a class is open, every 15 s when not, never while the page is hidden', async ({ page }) => {
  const w = classWorld();
  await open(page, w, 'tok-abel');                                        // no class yet
  await page.waitForTimeout(300);
  const n0 = w.classCalls;
  expect(n0).toBeGreaterThanOrEqual(1);
  await poll(page, 14000);
  expect(w.classCalls).toBe(n0);                                          // 14 s: not yet
  await poll(page, 1500);
  expect(w.classCalls).toBe(n0 + 1);                                      // 15.5 s: one more
  await openClass(w);
  await poll(page, 15000);                                                // that tick sees the class
  await expect(page.locator('.tq-class')).toBeVisible();
  const n1 = w.classCalls;
  await poll(page, 5000);
  expect(w.classCalls).toBe(n1 + 1);                                      // now every 5 s
  await poll(page, 5000);
  expect(w.classCalls).toBe(n1 + 2);
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); });
  await poll(page, 20000);
  expect(w.classCalls).toBe(n1 + 2);                                      // hidden: no calls
});

test('one dropped read is quiet: the class screen stays as it was', async ({ page }) => {
  const w = classWorld();
  await openClass(w);
  await open(page, w, 'tok-abel');
  await page.locator('#tq_yes').waitFor();
  w.networkClass = 1;
  await poll(page);
  await expect(page.locator('#tq_yes')).toBeVisible();
  await expect(page.locator('.tq-class')).toBeVisible();
});

test('at 320 px nothing runs off the screen: the question, the lock line and the feedback', async ({ page }) => {
  const w = classWorld();
  await openClass(w);
  await asMatt(w, { action: 'classMove', class_id: classId(w), num: 4 });
  await open(page, w, 'tok-abel', { width: 320 });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && document.body.scrollWidth <= window.innerWidth);
  await page.locator('#tq_yes').waitFor();
  expect(await fits()).toBe(true);
  await page.click('#tq_yes');
  await expect(page.locator('#tq_wait')).toBeVisible();
  expect(await fits()).toBe(true);
  await asMatt(w, { action: 'classShow', class_id: classId(w) });
  await poll(page);
  await expect(page.locator('.tq-fb.wrong')).toBeVisible();
  expect(await fits()).toBe(true);
});

test('Spanish: the class words read in Spanish and the statement keeps its own Spanish', async ({ page }) => {
  const w = classWorld();
  await openClass(w);
  await open(page, w, 'tok-abel', { es: true });
  await expect(page.locator('.tq-qn')).toContainText('Clase:');
  await expect(page.locator('.tq-big')).toHaveText(stmt(1).es);
  await page.click('#tq_yes');
  await expect(page.locator('#tq_wait')).toHaveText('Respuesta guardada. Espera a Matt.');
  await asMatt(w, { action: 'classMove', class_id: classId(w), num: null });
  await poll(page);
  await expect(page.locator('#tq_wait')).toHaveText('Espera a Matt');
});

// Fix round 1 (review Important 1): a quiz open when the class begins must not come back when the class ends.
test('a quiz open when the class begins is gone when it ends: the full list, not the old quiz', async ({ page }) => {
  const w = classWorld({ onlyC01: true });
  await open(page, w, 'tok-abel');                                        // no class yet
  await page.locator('[data-trq="pretrip"][data-trl="1"]').click();
  await expect(page.locator('#tq_yes')).toBeVisible();                    // the old quiz screen, not the class
  await expect(page.locator('.tq-class')).toHaveCount(0);
  await openClass(w);
  await poll(page, 15000);
  await expect(page.locator('.tq-class')).toBeVisible();
  await asMatt(w, { action: 'classEnd', class_id: classId(w) });
  await poll(page);
  await expect(page.locator('.tr-quiz')).toHaveCount(13);
  await expect(page.locator('.tq-class')).toHaveCount(0);
  await expect(page.locator('#tq_yes')).toHaveCount(0);
});

// R5: Show answer on a phone that did not answer: the answer and fix, no Yes / No, no Right / wrong of its own.
test('a held phone that did not answer sees the answer and fix after Show answer, with no buttons', async ({ page }) => {
  const w = classWorld();
  await openClass(w);
  await asMatt(w, { action: 'classMove', class_id: classId(w), num: 4 });
  await open(page, w, 'tok-abel');
  await page.locator('#tq_yes').waitFor();
  await asMatt(w, { action: 'classShow', class_id: classId(w) });
  await poll(page);
  await expect(page.locator('.tq-fb')).toContainText('The answer is No');
  await expect(page.locator('.tq-fb .tq-fix').first()).toHaveText(stmt(4).fix_en);
  await expect(page.locator('.tq-fb.right, .tq-fb.wrong')).toHaveCount(0);
  await expect(page.locator('#tq_yes')).toHaveCount(0);
  await expect(page.locator('#tq_no')).toHaveCount(0);
  await expect(main(page)).not.toContainText('Right');
});

// R6: the results screen shows the person's own score for the class level. Statements 1,2,3,4,6 answered: 1,2,3,6 right (Yes), 4 wrong (said Yes) = 4 of 5.
test('at the results screen a held phone shows its own score and Wait for Matt', async ({ page }) => {
  const w = classWorld();
  await openClass(w);
  await open(page, w, 'tok-abel');
  for (const n of [1, 2, 3, 4, 6]) {
    await page.locator('#tq_yes').waitFor();
    await page.click('#tq_yes');
    await expect.poll(() => w.received.length).toBe([1, 2, 3, 4, 6].indexOf(n) + 1);
    if (n !== 6) { await asMatt(w, { action: 'classMove', class_id: classId(w), num: n === 4 ? 6 : n + 1 }); await poll(page); }
  }
  await asMatt(w, { action: 'classMove', class_id: classId(w), num: null });
  await poll(page);
  await expect(page.locator('.tq-score')).toHaveText('✓ 4 of 5');
  await expect(page.locator('#tq_wait')).toHaveText('Wait for Matt');
});

test('Spanish: the score line at the results screen', async ({ page }) => {
  const w = classWorld();
  await openClass(w);
  await asMatt(w, { action: 'classMove', class_id: classId(w), num: null });
  await open(page, w, 'tok-abel', { es: true });
  await expect(page.locator('.tq-score')).toHaveText('✓ 0 de 5');
});

// R11 (final fix wave): the crew's class screen shows neither how many answered nor how many are Here, so another person's answer
// (answered 0 -> 1) does not redraw it: the Yes / No buttons under this person's finger are the same elements after the poll.
test('R11: another person\'s answer does not redraw a held phone\'s Yes / No (answered and here_count left out of the compare)', async ({ page }) => {
  const w = classWorld();
  await openClass(w);
  const errors = await open(page, w, 'tok-abel');
  await page.locator('#tq_yes').waitFor();
  await page.evaluate(() => { document.getElementById('tq_yes').dataset.mark = 'same'; });
  const before = (await asMatt(w, { action: 'getClass' })).class.answered;
  w.seq++;   // Bea answers statement 1 in her class try (try 1: she had no answers before the class)
  w.rows.push({ id: 'TR-B' + w.seq, seq: w.seq, kind: 'answer', crew_id: 'C02', quiz: 'pretrip', level: 1, num: 1, said: true, try: 1, at: DAY + 'T10:00:00-09:00' });
  expect((await asMatt(w, { action: 'getClass' })).class.answered).toBe(before + 1);   // the count did change on the server
  const reads = w.actions.filter((a) => a === 'getClass').length;
  await poll(page);
  expect(w.actions.filter((a) => a === 'getClass').length).toBeGreaterThan(reads);   // the phone did read it
  expect(await page.evaluate(() => document.getElementById('tq_yes').dataset.mark)).toBe('same');
  // a real change still redraws: Show answer
  await asMatt(w, { action: 'classShow', class_id: classId(w) });
  await poll(page);
  await expect(page.locator('#tq_yes')).toHaveCount(0);
  expect(errors).toEqual([]);
});
