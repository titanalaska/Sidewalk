// Crew training, the trainer's TV "Present" view (Task 7, 12/11/26): one statement at a time, English and Spanish together, from the
// trainer's Training screen (quiz order or most missed today) and from the sign-in screen (quiz order only, signed out). It records nothing.
// NOT RUN when written (a heavy-run ban was in force that night): every expected value below is worked out on paper, to be run red on the
// old code (no #present at all) and green on this in the morning browser slot.
//
// The real page over file://, the fake backend of test/training-fake.js (made-up people only). The page clock is 12/12 10:00 Anchorage.
// SnowSpeak.say is replaced in the page by a recorder (window.__said = [[text, lang], ...]); nothing is spoken.
//
// The bank, read from lib/trainbank.js (never typed here), worked on paper:
//   13 quizzes, 23 levels in all (pretrip 1, safety 1, btclock 2, sc 3, hitch 3, loadtrailer 2, walks 1, buttons 2, icemelt 1, snowblower 2,
//   btposts 3, posttrip 1, wrong 1). btposts L1 has 7 statements, answers 1:Y 2:N 3:N 4:Y 5:Y 6:N 7:Y; statement 2 has fix lines, 1 has none.
//   The only picture: sc L3, its first statement, pic 'zone_hand'.
//   The longest statement (EN + ES together) is found from the bank in the fit test (posttrip L1 n3 today: 126 + 155 = 281 characters).
//
// Most missed, on paper (btposts L1, today 12/12; no roll call, so every answer counts):
//   statement 4 (yes = true): C01 C02 C03 C04 C23 say No (wrong), C05 and C06 say Yes (right) -> answered 7, missed 5 -> 5/7 = .714
//   statement 1 (yes = true): C01 says No (wrong), C02 says Yes -> answered 2, missed 1 -> .5
//   the other five have no answer today and go last in quiz order, so the order is 4, 1, 2, 3, 5, 6, 7.
// With roll call (Here rows for C01 and C02 only), statement 4 answered by C01 (wrong), C02 (right), C03 (wrong), C04 (wrong):
//   only C01 and C02 count -> answered 2, missed 1 -> "1 of 2".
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
const DAY = '2026-12-12';
const POLL_MS = 30000;

test.use({ timezoneId: 'America/Anchorage' });

const quizOf = (id) => bank.QUIZZES.find((q) => q.id === id);
const stmtOf = (quiz, level, n) => quizOf(quiz).levels[level].find((s) => s.n === n);
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const LEVELS = [];
bank.QUIZZES.forEach((q) => Object.keys(q.levels).forEach((l) => LEVELS.push({ quiz: q.id, level: Number(l), name: q.en + (Number(l) > 1 ? ' L' + l : '') })));
let seq = 0;
function ans(crew, quiz, level, n, said, day = DAY) {
  seq++;
  return { id: 'TR-V' + seq, seq, kind: 'answer', crew_id: crew, quiz, level, num: n, said, try: 1, at: day + 'T09:00:00-09:00' };
}
const here = (id) => { seq++; return { id: 'TR-V' + seq, seq, kind: 'check', crew_id: id, item: 'here', on: true, at: DAY + 'T09:00:00-09:00', by_name: 'x' }; };
function missedRows() {
  seq = 0;
  const rows = [];
  ['C01', 'C02', 'C03', 'C04', 'C23'].forEach((c) => rows.push(ans(c, 'btposts', 1, 4, false)));
  ['C05', 'C06'].forEach((c) => rows.push(ans(c, 'btposts', 1, 4, true)));
  rows.push(ans('C01', 'btposts', 1, 1, false), ans('C02', 'btposts', 1, 1, true));
  return rows;
}

// token === null: signed out, the page stays on the sign-in screen. Otherwise the trainer's Training screen.
async function open(page, w, token, o = {}) {
  await page.setViewportSize({ width: o.width || 375, height: o.height || 800 });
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
      if (t) localStorage.setItem('titan-snow-token', t);
      if (es) localStorage.setItem('snow-lang', 'es');
      sessionStorage.setItem('seeded', '1');
    }
  }, [token, !!o.es]);
  await page.goto(PAGE);
  if (token === null) await page.locator('#si_tv').waitFor();
  else {
    await page.locator('#tabs button').first().waitFor();
    if (await page.locator('#tabs [data-tab="crew"]').count()) { await page.click('#tabs [data-tab="crew"]'); await page.click('#crewsw [data-tab="training"]'); }
    else await toScreen(page, 'training');
    await page.locator('.ta-person').first().waitFor();
  }
  await page.evaluate(() => { window.__said = []; window.SnowSpeak.say = (t, l) => { window.__said.push([t, l]); return 'ok'; }; });
  return errors;
}
const picker = (page, quiz, level, order) => page.locator('[data-prlv="' + quiz + '-' + level + '"] [data-order="' + order + '"]');
const pos = async (page) => flat(await page.locator('#present .pr-pos').innerText());
const said = (page) => page.evaluate(() => window.__said);
async function advance(page, steps) { for (let i = 0; i < steps; i++) { await page.keyboard.press('PageDown'); await page.keyboard.press('PageDown'); } }
async function startTrainer(page, quiz, level, order, rows, token = 'tok-matt', o = {}) {
  const w = world({ rows });
  const errors = await open(page, w, token, o);
  await page.click('#ta_present');
  await picker(page, quiz, level, order).click();
  await page.locator('#present .pr-st').first().waitFor();
  return { w, errors };
}

test('the trainer\'s Present lists every quiz level with "In quiz order" and "Most missed today"', async ({ page }) => {
  const w = world({ rows: [] });
  const errors = await open(page, w, 'tok-matt');
  await expect(page.locator('#present')).toHaveCount(0);
  await page.click('#ta_present');
  await expect(page.locator('#present .pr-lv')).toHaveCount(23);
  expect(LEVELS.length).toBe(23);
  for (const l of LEVELS) {
    const row = page.locator('[data-prlv="' + l.quiz + '-' + l.level + '"]');
    expect(flat(await row.locator('b').innerText())).toBe(l.name);   // "Pre-trip", "Pre-trip L2" the way the Training screen names a level
    await expect(row.locator('[data-order="quiz"]')).toHaveText('In quiz order');
    await expect(row.locator('[data-order="missed"]')).toHaveText('Most missed today');
    await expect(row.locator('[data-pr="class"]')).toHaveText('Open for class');   // class mode (Task 5, 12/17/26): signed in only
  }
  expect(await page.locator('[data-prlv="btclock-2"] b').innerText()).toBe('BT clock L2');
  expect(errors).toEqual([]);
});

test('from the sign-in screen, signed out, "Training on the TV" offers quiz order only and sends no request', async ({ page }) => {
  const w = world({ rows: [] });
  const errors = await open(page, w, null);
  await expect(page.locator('#si_tv')).toHaveText('Training on the TV');
  await expect(page.locator('#si_pin')).toBeVisible();   // really the sign-in screen
  const reqs = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (isSnow(u) || isInv(u)) reqs.push(r.url()); });
  const sentBefore = w.sent.length, readsBefore = w.readCalls;
  await page.click('#si_tv');
  await expect(page.locator('#present .pr-lv')).toHaveCount(23);
  await expect(page.locator('#present [data-order="quiz"]')).toHaveCount(23);
  await expect(page.locator('#present [data-order="missed"]')).toHaveCount(0);
  await expect(page.locator('#present [data-pr="class"]')).toHaveCount(0);   // no class from a signed-out TV (Task 5)
  await expect(page.locator('#pr_tv')).toHaveCount(0);
  await picker(page, 'btposts', 1, 'quiz').click();
  await expect(page.locator('#present .pr-st[lang="en"]')).toHaveText(stmtOf('btposts', 1, 1).en);
  await expect(page.locator('#present .pr-miss')).toHaveCount(0);
  await advance(page, 2);
  await page.keyboard.press('Escape');
  await expect(page.locator('#present')).toHaveCount(0);
  await expect(page.locator('#si_pin')).toBeVisible();   // back on the sign-in screen
  expect(reqs).toEqual([]);
  expect(w.sent.length).toBe(sentBefore);
  expect(w.readCalls).toBe(readsBefore);
  expect(errors).toEqual([]);
});

test('one statement at a time: EN and ES both shown, the picture when it has one, "3 of 7"', async ({ page }) => {
  const { errors } = await startTrainer(page, 'btposts', 1, 'quiz', []);
  // fixed on <body>, never inside <main> (a render() wipes <main>)
  expect(await page.evaluate(() => document.getElementById('present').parentElement === document.body)).toBe(true);
  await expect(page.locator('main #present')).toHaveCount(0);
  const s1 = stmtOf('btposts', 1, 1);
  expect(await pos(page)).toBe('1 of 7');
  expect(flat(await page.locator('#present .pr-st[lang="en"]').innerText())).toBe(flat(s1.en));
  expect(flat(await page.locator('#present .pr-st[lang="es"]').innerText())).toBe(flat(s1.es));
  await expect(page.locator('#present .pr-pic')).toHaveCount(0);   // btposts has no picture
  await advance(page, 2);   // statement 3
  expect(await pos(page)).toBe('3 of 7');
  expect(flat(await page.locator('#present .pr-st[lang="en"]').innerText())).toBe(flat(stmtOf('btposts', 1, 3).en));
  await page.keyboard.press('Escape');
  // sc L3 is the level whose first statement has a picture (found in the bank: pic 'zone_hand'), 1 of its statements
  const sc3 = quizOf('sc').levels[3];
  expect(sc3[0].pic).toBe('zone_hand');
  await page.click('#ta_present');
  await picker(page, 'sc', 3, 'quiz').click();
  await expect(page.locator('#present .pr-pic svg')).toHaveCount(1);
  expect(await pos(page)).toBe('1 of ' + sc3.length);
  await advance(page, 1);
  expect(await pos(page)).toBe('2 of ' + sc3.length);
  await expect(page.locator('#present .pr-pic')).toHaveCount(sc3[1].pic ? 1 : 0);
  expect(errors).toEqual([]);
});

test('Show answer reveals Yes or No and the fix line; Next and Back move; Back hides the answer again', async ({ page }) => {
  await startTrainer(page, 'btposts', 1, 'quiz', []);
  await expect(page.locator('#pr_ans')).toHaveCount(0);
  await expect(page.locator('#pr_back')).toBeDisabled();   // the first statement, nothing shown: nowhere to go back to
  await expect(page.locator('#pr_next')).toHaveCount(0);
  await page.click('#pr_show');
  const s1 = stmtOf('btposts', 1, 1);   // yes = true, no fix lines
  await expect(page.locator('#pr_ans .pr-yn')).toHaveText('The answer is Yes');
  await expect(page.locator('#pr_ans .pr-fix')).toHaveCount(0);
  // Back on the first statement with the answer showing hides the answer again and stays put
  await page.click('#pr_back');
  await expect(page.locator('#pr_ans')).toHaveCount(0);
  expect(await pos(page)).toBe('1 of 7');
  await page.click('#pr_show');
  await page.click('#pr_next');
  expect(await pos(page)).toBe('2 of 7');
  await expect(page.locator('#pr_ans')).toHaveCount(0);   // a new statement starts with the answer hidden
  const s2 = stmtOf('btposts', 1, 2);   // yes = false, has fix lines in both languages
  await page.click('#pr_show');
  await expect(page.locator('#pr_ans .pr-yn')).toHaveText('The answer is No');
  expect(flat(await page.locator('#pr_ans .pr-fix[lang="en"]').innerText())).toBe(flat(s2.fix_en));
  expect(flat(await page.locator('#pr_ans .pr-fix[lang="es"]').innerText())).toBe(flat(s2.fix_es));
  await page.click('#pr_back');   // Back moves to statement 1; its answer is hidden again
  expect(await pos(page)).toBe('1 of 7');
  await expect(page.locator('#pr_ans')).toHaveCount(0);
  expect(flat(await page.locator('#present .pr-st[lang="en"]').innerText())).toBe(flat(s1.en));
  // the last statement: Next is off and the room is told
  await advance(page, 6);
  expect(await pos(page)).toBe('7 of 7');
  await page.click('#pr_show');
  await expect(page.locator('#pr_next')).toBeDisabled();
  await expect(page.locator('#pr_ans .pr-last')).toHaveText('That was the last one.');
});

test('keys: → / PageDown / Space / Enter show the answer, then go next; ← / PageUp go back; Esc and the phone\'s Back leave', async ({ page }) => {
  await startTrainer(page, 'btposts', 1, 'quiz', []);
  expect(await page.evaluate(() => history.state.snow)).toContain('present');
  let n = 1;
  for (const key of ['ArrowRight', 'PageDown', ' ', 'Enter']) {
    await page.keyboard.press(key);                       // the first press shows the answer
    await expect(page.locator('#pr_ans')).toHaveCount(1);
    expect(await pos(page)).toBe(n + ' of 7');            // and does not move on
    await page.keyboard.press(key);                       // the second goes to the next statement
    n++;
    await expect(page.locator('#pr_ans')).toHaveCount(0);
    expect(await pos(page)).toBe(n + ' of 7');
  }
  expect(n).toBe(5);
  await page.keyboard.press('ArrowLeft');
  expect(await pos(page)).toBe('4 of 7');
  await page.keyboard.press('PageUp');
  expect(await pos(page)).toBe('3 of 7');
  await page.keyboard.press('Escape');
  await expect(page.locator('#present')).toHaveCount(0);
  // after Present closes the Back stack is at the page's first entry, whose state is null = no steps; history.go settles asynchronously
  await expect.poll(() => page.evaluate(() => ((history.state && history.state.snow) || []).includes('present'))).toBe(false);
  await page.keyboard.press('PageDown');   // the key handler is gone with the view
  await expect(page.locator('#present')).toHaveCount(0);
  // the phone's Back leaves too
  await page.click('#ta_present');
  await expect(page.locator('#present')).toHaveCount(1);
  expect(await page.evaluate(() => history.state.snow)).toContain('present');
  await page.goBack();
  await expect(page.locator('#present')).toHaveCount(0);
  await expect(page.locator('.ta-person').first()).toBeVisible();   // still on the Training list
  // and the same with a statement on screen
  await page.click('#ta_present');
  await picker(page, 'btposts', 1, 'quiz').click();
  await page.goBack();
  await expect(page.locator('#present')).toHaveCount(0);
});

test('keys typed into the search box under the overlay never move Present; Escape still leaves', async ({ page }) => {
  // On paper: statement 1 of 7 is showing, answer hidden. Focus goes to #ta_search (empty), Space types one space and ArrowRight / PageDown /
  // Enter do nothing to Present: still "1 of 7", no #pr_ans. The box then holds exactly " " (one space, nothing else). Escape closes Present.
  await startTrainer(page, 'btposts', 1, 'quiz', []);
  expect(await pos(page)).toBe('1 of 7');
  await page.evaluate(() => document.getElementById('ta_search').focus());
  await page.keyboard.press(' ');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('PageDown');
  await page.keyboard.press('Enter');
  expect(await pos(page)).toBe('1 of 7');
  await expect(page.locator('#pr_ans')).toHaveCount(0);
  expect(await page.evaluate(() => document.getElementById('ta_search').value)).toBe(' ');
  await page.keyboard.press('Escape');
  await expect(page.locator('#present')).toHaveCount(0);
});

test('🔊 EN says the English statement and 🔊 ES the Spanish (say() called with \'en\' / \'es\'); Show answer reads in the last voice tapped', async ({ page }) => {
  await startTrainer(page, 'btposts', 1, 'quiz', []);
  const s1 = stmtOf('btposts', 1, 1), s2 = stmtOf('btposts', 1, 2);
  await page.click('#pr_en');
  expect(await said(page)).toEqual([[s1.en, 'en']]);
  await page.click('#pr_es');
  expect(await said(page)).toEqual([[s1.en, 'en'], [s1.es, 'es']]);
  // the last voice tapped was Spanish: Show answer reads "La respuesta es Sí." (statement 1: yes), no fix line
  await page.click('#pr_show');
  expect((await said(page))[2]).toEqual(['La respuesta es Sí.', 'es']);
  await page.click('#pr_next');
  // statement 2 (No, with a fix line): still the Spanish voice
  await page.click('#pr_show');
  expect((await said(page))[3]).toEqual(['La respuesta es No. ' + s2.fix_es, 'es']);
  await page.click('#pr_en');
  expect((await said(page))[4]).toEqual([s2.en, 'en']);
  await page.click('#pr_back');   // statement 1 again, answer hidden
  await page.click('#pr_show');
  expect((await said(page))[5]).toEqual(['The answer is Yes.', 'en']);   // the voice is the last 🔊: English
});

test('Show answer reads in the app\'s language before any 🔊 (an English phone: English)', async ({ page }) => {
  await startTrainer(page, 'btposts', 1, 'quiz', []);
  const s2 = stmtOf('btposts', 1, 2);
  await advance(page, 1);   // shows 1's answer (reads it) then moves to statement 2
  await page.keyboard.press('PageDown');
  expect(await said(page)).toEqual([['The answer is Yes.', 'en'], ['The answer is No. ' + s2.fix_en, 'en']]);
});

test('most missed: "missed by 5 of 7" on the first statement; no name anywhere in #present', async ({ page }) => {
  const { w } = await startTrainer(page, 'btposts', 1, 'missed', missedRows());
  // the order on paper: 4, 1, 2, 3, 5, 6, 7
  expect(flat(await page.locator('#present .pr-st[lang="en"]').innerText())).toBe(flat(stmtOf('btposts', 1, 4).en));
  expect(flat(await page.locator('#present .pr-miss').innerText())).toBe('missed by 5 of 7');
  await advance(page, 1);
  expect(flat(await page.locator('#present .pr-st[lang="en"]').innerText())).toBe(flat(stmtOf('btposts', 1, 1).en));
  expect(flat(await page.locator('#present .pr-miss').innerText())).toBe('missed by 1 of 2');
  await advance(page, 1);
  expect(flat(await page.locator('#present .pr-st[lang="en"]').innerText())).toBe(flat(stmtOf('btposts', 1, 2).en));
  expect(flat(await page.locator('#present .pr-miss').innerText())).toBe('nobody answered yet');
  expect(await pos(page)).toBe('3 of 7');
  // no person anywhere: no name of the fake world's roster (every word of every name), no crew id (the roster's and the answer rows').
  // Built from the world, never typed. Statements may say "Matt", so only the roster's own words are forbidden.
  const words = new Set();
  w.crew.forEach((c) => String(c.name).split(/\s+/).filter(Boolean).forEach((x) => words.add(x)));
  w.crew.forEach((c) => words.add(c.id));
  w.rows.forEach((r) => { if (r.crew_id) words.add(r.crew_id); });
  expect(words.size).toBeGreaterThanOrEqual(12);          // 6 cards x 2 name words, plus ids: the regex is not empty
  const forbidden = new RegExp('\\b(?:' + [...words].map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b');
  // walk all 7 positions from the first (back from 3 to 1), the answer hidden then shown at each one
  await page.click('#pr_back'); await page.click('#pr_back');
  for (let i = 1; i <= 7; i++) {
    expect(await pos(page)).toBe(i + ' of 7');
    await expect(page.locator('#pr_ans')).toHaveCount(0);
    expect(await page.locator('#present').innerText()).not.toMatch(forbidden);   // answer hidden
    await page.click('#pr_show');
    await expect(page.locator('#pr_ans')).toHaveCount(1);
    expect(await page.locator('#present').innerText()).not.toMatch(forbidden);   // answer shown
    if (i < 7) await page.click('#pr_next');
  }
  await expect(page.locator('#pr_next')).toBeDisabled();
});

test('most missed with roll call in use counts only today\'s Here people', async ({ page }) => {
  seq = 0;
  const rows = [here('C01'), here('C02'), ans('C01', 'btposts', 1, 4, false), ans('C02', 'btposts', 1, 4, true), ans('C03', 'btposts', 1, 4, false), ans('C04', 'btposts', 1, 4, false)];
  await startTrainer(page, 'btposts', 1, 'missed', rows);
  expect(flat(await page.locator('#present .pr-st[lang="en"]').innerText())).toBe(flat(stmtOf('btposts', 1, 4).en));
  expect(flat(await page.locator('#present .pr-miss').innerText())).toBe('missed by 1 of 2');   // not 3 of 4
});

test('Present records nothing: no request leaves the page while it is open', async ({ page }) => {
  const w = world({ rows: missedRows() });
  const errors = await open(page, w, 'tok-matt');
  const reqs = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (isSnow(u) || isInv(u)) reqs.push(r.url()); });
  const sentBefore = w.sent.length, readsBefore = w.readCalls, recvBefore = w.received.length;
  await page.click('#ta_present');
  await picker(page, 'btposts', 1, 'missed').click();
  await advance(page, 7);                      // walk the whole level, answers shown
  await page.click('#pr_en'); await page.click('#pr_es'); await page.click('#pr_back');
  await page.keyboard.press('Escape');
  await page.click('#ta_present');
  await picker(page, 'sc', 1, 'quiz').click();
  await advance(page, 2);
  await page.click('#pr_close');
  await expect(page.locator('#present')).toHaveCount(0);
  expect(reqs).toEqual([]);
  expect(w.sent.length).toBe(sentBefore);
  expect(w.readCalls).toBe(readsBefore);
  expect(w.received.length).toBe(recvBefore);
  expect(errors).toEqual([]);
});

test('a statement whose pic is not in trainpics shows its text and no picture', async ({ page }) => {
  const w = world({ rows: [] });
  const errors = await open(page, w, 'tok-matt');
  await page.evaluate(() => { window.SnowTrainPics.zone_hand = undefined; });   // the name stays on the statement; the drawing is gone
  await page.click('#ta_present');
  await picker(page, 'sc', 3, 'quiz').click();
  const s = quizOf('sc').levels[3][0];
  expect(s.pic).toBe('zone_hand');
  expect(flat(await page.locator('#present .pr-st[lang="en"]').innerText())).toBe(flat(s.en));
  await expect(page.locator('#present .pr-pic')).toHaveCount(0);
  await expect(page.locator('#present .pr-st')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('at 1920x1080 the statement is at least 56 px and the longest statement in the bank (EN + ES) fits with no scroll', async ({ page }) => {
  // the longest, found from the bank: EN + ES characters together
  let best = null;
  bank.QUIZZES.forEach((q) => Object.keys(q.levels).forEach((l) => q.levels[l].forEach((s, i) => {
    const len = s.en.length + s.es.length;
    if (!best || len > best.len) best = { len, quiz: q.id, level: Number(l), index: i, n: s.n };
  })));
  const w = world({ rows: [] });
  const errors = await open(page, w, 'tok-matt', { width: 1920, height: 1080 });
  await page.click('#ta_present');
  await picker(page, best.quiz, best.level, 'quiz').click();
  await advance(page, best.index);
  expect(await pos(page)).toBe((best.index + 1) + ' of ' + quizOf(best.quiz).levels[best.level].length);
  const fit = await page.evaluate(() => {
    const el = document.getElementById('present'), r = el.querySelector('.pr-sts').getBoundingClientRect();
    return { px: parseFloat(getComputedStyle(el.querySelector('.pr-st')).fontSize), sh: el.scrollHeight, ch: el.clientHeight, sw: el.scrollWidth, cw: el.clientWidth, bottom: r.bottom, vh: innerHeight,
      doc: document.scrollingElement.scrollHeight };
  });
  expect(fit.px).toBeGreaterThanOrEqual(56);
  expect(fit.sh).toBeLessThanOrEqual(fit.ch);   // #present does not scroll
  expect(fit.sw).toBeLessThanOrEqual(fit.cw);
  expect(fit.bottom).toBeLessThanOrEqual(fit.vh);
  // a short statement takes the full clamp(28px, 4.5vw, 96px) = 86.4 px at 1920
  await page.keyboard.press('Escape');
  await page.click('#ta_present');
  await picker(page, 'btposts', 1, 'quiz').click();
  const px = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#present .pr-st')).fontSize));
  expect(px).toBeGreaterThanOrEqual(56);
  expect(errors).toEqual([]);
});

test('at 320 px the view still works: no sideways scroll, the longest statement is readable and the buttons are reachable', async ({ page }) => {
  const w = world({ rows: [] });
  const errors = await open(page, w, 'tok-matt', { width: 320, height: 640 });
  await page.click('#ta_present');
  const side = () => page.evaluate(() => ({ doc: document.documentElement.scrollWidth, pr: document.getElementById('present').scrollWidth, cw: document.getElementById('present').clientWidth }));
  let m = await side();
  expect(m.doc).toBeLessThanOrEqual(320);
  expect(m.pr).toBeLessThanOrEqual(m.cw);
  await picker(page, 'posttrip', 1, 'quiz').click();
  await advance(page, 2);   // posttrip L1 n3, the longest
  m = await side();
  expect(m.doc).toBeLessThanOrEqual(320);
  expect(m.pr).toBeLessThanOrEqual(m.cw);
  await page.click('#pr_show').catch(() => {});
  await expect(page.locator('#pr_close')).toBeVisible();
  await page.locator('#pr_back').scrollIntoViewIfNeeded();
  await expect(page.locator('#pr_back')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a poll under an open Present changes nothing in #present, and no getTraining read goes out while it is open', async ({ page }) => {
  const w = world({ rows: missedRows() });
  const errors = await open(page, w, 'tok-matt');
  await page.clock.pauseAt(new Date('2026-12-12T10:05:00-09:00'));   // the page's clock moves only when the test runs it
  await page.click('#ta_present');
  await picker(page, 'btposts', 1, 'missed').click();
  await page.locator('#present .pr-miss').waitFor();
  const before = await page.locator('#present').innerHTML();
  const reads = w.readCalls;
  await page.clock.runFor(POLL_MS + 1000);   // one poll tick would fire
  await page.clock.runFor(POLL_MS + 1000);
  expect(w.readCalls).toBe(reads);
  expect(await page.locator('#present').innerHTML()).toBe(before);
  expect(await pos(page)).toBe('1 of 7');
  await page.keyboard.press('Escape');
  await expect(page.locator('#present')).toHaveCount(0);
  await page.clock.runFor(POLL_MS + 1000);   // closed: the list reads again by itself
  await expect.poll(() => w.readCalls).toBeGreaterThan(reads);
  expect(errors).toEqual([]);
});

// I4 (final review 12/11/26): a sign-out while a signed-in trainer's Present is open leaves no #present and no 'present' Back step; the signed-out
// TV picker (opened from the sign-in screen) is a different case and is pinned by the "from the sign-in screen" test above.
// The Sign out button sits under Present's full-screen overlay, so the test presses it with a script click (the same handler a tap reaches).
test('a sign-out closes a signed-in Present: no #present and no present step in the Back stack', async ({ page }) => {
  const { errors } = await startTrainer(page, 'btposts', 1, 'quiz', missedRows());
  await expect(page.locator('#present')).toHaveCount(1);
  expect(await page.evaluate(() => history.state.snow)).toContain('present');
  await page.evaluate(() => document.getElementById('signout').click());
  await expect(page.locator('#signin')).toBeVisible();
  await expect(page.locator('#present')).toHaveCount(0);
  // after sign-out the state is null (no steps) or a list without 'present'; the toContain above, while it was open, is what makes this non-vacuous
  await expect.poll(() => page.evaluate(() => (history.state && history.state.snow) || [])).not.toContain('present');
  expect(errors).toEqual([]);
});

test('Spanish: the picker and the buttons read in Spanish, the statements stay as the bank has them', async ({ page }) => {
  const w = world({ rows: [] });
  const errors = await open(page, w, 'tok-matt', { es: true });
  await page.click('#ta_present');
  await expect(page.locator('#present h2')).toHaveText('Capacitación en la tele');
  await expect(picker(page, 'btposts', 1, 'quiz')).toHaveText('En orden del cuestionario');
  await expect(picker(page, 'btposts', 1, 'missed')).toHaveText('Las más falladas hoy');
  await picker(page, 'btposts', 1, 'quiz').click();
  await expect(page.locator('#pr_show')).toHaveText('Mostrar la respuesta');
  const s1 = stmtOf('btposts', 1, 1);
  expect(flat(await page.locator('#present .pr-st[lang="en"]').innerText())).toBe(flat(s1.en));   // never touched by the Spanish pass
  await page.click('#pr_show');
  await expect(page.locator('#pr_ans .pr-yn')).toHaveText('La respuesta es Sí');
  expect(errors).toEqual([]);
});
