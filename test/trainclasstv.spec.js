// Class mode, the trainer's side (Task 5, 12/17/26): Present's "Open for class" with its "This is the TV" tick, the TV that shows only
// the class (no tabs, no other screen) and signs itself out at End class, the trainer's phone that drives the same class and keeps its
// sign-in, and the class bar on the trainer's Training screen. Counts only on the TV: never a name or a score (Matt 12/16/26).
// The real page over file://, the fake backend of test/training-fake.js (its class actions go through the shared CrewTrainClass; its
// results are worked like Code.js classResults_), made-up people only: C01 Abel Stone, C02 Bea Marsh, C03 Lena Cole (a lead, on the
// training list), Matthew = Matt (tok-matt, an admin with no card).
//
// The bank, read here so every expected line is worked from it: Pre-trip L1 asks statements 1, 2, 3, 4, 6 (5 is retired), so the
// class opens on 1, Next goes 1 -> 2 -> 3 -> 4 -> 6 -> null (the results screen), and Back from the results goes to 6.
// Worked on paper for the results: the pass mark is 100, so a try passes only with all 5 right. C01 and C02 answer all 5 right,
// C03 answers 4 wrong and the rest right: finished 3, passed 2 -> "2 of 3 passed"; the only miss is statement 4 -> "Most missed:" its
// text. The answers are written AFTER the class opens, in try 1 (nobody had an answer, so the open gave nobody a fresh try).
const { test, expect } = require('./no-real-weather.js');
const path = require('path');
const url = require('url');
const bank = require('../lib/trainbank.js');
const { world, snowFake } = require('./training-fake.js');
const { toScreen } = require('./crewtab.js');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const { isSnow } = require('./snow-url.js');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');
const CLOCK = '2026-12-12T10:00:00-09:00';
const DAY = '2026-12-12';
const TV_KEY = 'snow-class-tv';
const NAMES = ['Abel', 'Stone', 'Bea', 'Marsh', 'Lena', 'Cole', 'Dana', 'Mira', 'Cass', 'Matthew'];
test.use({ timezoneId: 'America/Anchorage' });

const pretrip = bank.QUIZZES.find((q) => q.id === 'pretrip');
const live = pretrip.levels[1].filter((s) => !s.retired);
const stmt = (n) => pretrip.levels[1].find((s) => s.n === n);
let seq = 0;
const here = (id) => { seq++; return { id: 'TR-H' + seq, seq, kind: 'check', crew_id: id, item: 'here', on: true, at: DAY + 'T09:00:00-09:00', by_name: 'x' }; };
function classWorld(extraRows = []) {
  seq = 0;
  return world({ rows: [here('C01'), here('C02'), here('C03'), ...extraRows], extra: { at: DAY + 'T10:00:00-09:00' } });
}
const asMatt = (w, body) => snowFake(w)({ token: 'tok-matt', ...body });
const classId = (w) => w.rows.filter((r) => r.kind === 'class').pop().class_id;
function answer(w, id, n, said) {
  w.seq++;
  w.rows.push({ id: 'TR-A' + w.seq, seq: w.seq, kind: 'answer', crew_id: id, quiz: 'pretrip', level: 1, num: n, said, try: 1, at: DAY + 'T10:00:00-09:00' });
}

// token: who is signed in (null: nobody, the PIN screen). o.width / o.height: the screen (1920 x 1080 for the TV). o.tvKey: a class id
// already marked on this device. o.inv: Inventory's reply to the request's query (the PIN screen's getProfiles / verifyPin), else no profiles.
async function open(page, w, token, o = {}) {
  await page.setViewportSize({ width: o.width || 1920, height: o.height || 1080 });
  await page.clock.install({ time: new Date(CLOCK) });
  const fake = snowFake(w);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  w.bodies = w.bodies || [];
  await page.route(isSnow, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    const { token: _t, ...sent } = body;
    w.bodies.push(sent);
    const out = await fake(body);
    if (out === 'abort') return route.abort('failed');
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(out) });
  });
  await page.route(isInv, (route) => route.fulfill({ contentType: 'application/json',
    body: JSON.stringify(o.inv ? o.inv(Object.fromEntries(new URL(route.request().url()).searchParams)) : { profiles: [] }) }));
  await page.addInitScript(([t, key]) => {
    if (!sessionStorage.getItem('seeded')) {
      if (t) localStorage.setItem('titan-snow-token', t);
      if (key) localStorage.setItem('snow-class-tv', key);
      sessionStorage.setItem('seeded', '1');
    }
  }, [token, o.tvKey || null]);
  await page.goto(PAGE);
  if (o.noNav) return errors;
  await page.locator('#tabs button').first().waitFor();
  if (token === 'tok-matt') { await toScreen(page, 'training'); await page.locator('[data-tascreen]').first().waitFor(); }
  else { await page.click('#tabs [data-tab="crew"]'); await page.click('#crewsw [data-tab="training"]'); }
  return errors;
}
const sent = (w, action) => w.bodies.filter((b) => b.action === action);
const poll = async (page, ms = 3000) => { await page.clock.runFor(ms); await page.waitForTimeout(300); };
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const tvKey = (page) => page.evaluate((k) => localStorage.getItem(k), TV_KEY);
const token = (page) => page.evaluate(() => localStorage.getItem('titan-snow-token'));
async function openForClass(page, o = {}) {
  await page.click('#ta_present');
  await page.locator('#pr_tv').waitFor();
  if (o.tv === false) await page.locator('#pr_tv').uncheck();
  await page.locator('[data-prlv="pretrip-1"] [data-pr="class"]').click();
  await page.locator('#present .pr-class').waitFor();
}
async function signedOut(page) {
  await expect(page.locator('#si_go')).toBeVisible();
  await expect(page.locator('#present')).toHaveCount(0);
  expect(await token(page)).toBeNull();
  expect(await tvKey(page)).toBeNull();
}

test('Present, signed in: Open for class on every level, "This is the TV" ticked by default, Here today beside it', async ({ page }) => {
  const w = classWorld();
  const errors = await open(page, w, 'tok-matt', { width: 375, height: 800 });
  await page.click('#ta_present');
  await expect(page.locator('#present .pr-lv')).toHaveCount(23);
  await expect(page.locator('#present [data-pr="class"]')).toHaveCount(23);
  await expect(page.locator('[data-prlv="pretrip-1"] [data-pr="class"]')).toHaveText('Open for class');
  await expect(page.locator('#pr_tv')).toBeChecked();
  await expect(page.locator('label[for="pr_tv"]')).toHaveText('This is the TV');
  await expect(page.locator('#pr_here')).toHaveText('Here today: 3 of 3');   // C01, C02, C03 ticked; C04, C23 staff and C30 waiting are not listed
  expect(sent(w, 'classOpen')).toEqual([]);                                   // nothing is opened until the tap
  expect(errors).toEqual([]);
});

test('Open for class as the TV: only the class screen (no tab bar, no header, no other screen), the key marks this device', async ({ page }) => {
  const w = classWorld();
  const errors = await open(page, w, 'tok-matt');
  await openForClass(page);
  expect(sent(w, 'classOpen')).toEqual([{ action: 'classOpen', quiz: 'pretrip', level: 1 }]);
  const id = classId(w);
  expect(await tvKey(page)).toBe(id);
  await expect(page.locator('#tabs')).toBeHidden();
  await expect(page.locator('header')).toBeHidden();
  await expect(page.locator('#main')).toBeHidden();
  await expect(page.locator('#crewsw')).toBeHidden();
  await expect(page.locator('#present .pr-st[lang="en"]')).toHaveText(stmt(1).en);
  await expect(page.locator('#present .pr-st[lang="es"]')).toHaveText(stmt(1).es);
  await expect(page.locator('#pr_count')).toHaveText('0 of 3 answered');
  await expect(page.locator('#pr_close')).toHaveCount(0);                     // the TV has no way out but End class
  await page.keyboard.press('Escape');
  await expect(page.locator('#present .pr-class')).toBeVisible();
  // Back (the browser's) does not let the app out from under the class either
  await page.goBack().catch(() => {});
  await page.waitForTimeout(300);
  await expect(page.locator('#present .pr-class')).toBeVisible();
  await expect(page.locator('#tabs')).toBeHidden();
  expect(errors).toEqual([]);
});

test('the TV drives the server: Show answer, Next and Back send the class id; the arrow keys do the same', async ({ page }) => {
  const w = classWorld();
  await open(page, w, 'tok-matt');
  await openForClass(page);
  const id = classId(w);
  await expect(page.locator('#pr_back')).toBeDisabled();   // the first question: nowhere to go back to
  await page.click('#pr_show');
  await expect(page.locator('#pr_ans')).toContainText(stmt(1).yes ? 'The answer is Yes' : 'The answer is No');
  expect(sent(w, 'classShow')).toEqual([{ action: 'classShow', class_id: id }]);
  await page.click('#pr_next');
  await expect(page.locator('#present .pr-st[lang="en"]')).toHaveText(stmt(2).en);
  await expect(page.locator('#pr_ans')).toHaveCount(0);
  expect(sent(w, 'classMove')).toEqual([{ action: 'classMove', class_id: id, num: 2 }]);
  await page.click('#pr_back');
  await expect(page.locator('#present .pr-st[lang="en"]')).toHaveText(stmt(1).en);
  expect(sent(w, 'classMove')[1]).toEqual({ action: 'classMove', class_id: id, num: 1 });
  await page.keyboard.press('ArrowRight');   // not shown yet: the key shows the answer
  await expect(page.locator('#pr_ans')).toBeVisible();
  expect(sent(w, 'classShow').length).toBe(2);
  await page.keyboard.press('ArrowRight');   // shown: the key moves on
  await expect(page.locator('#present .pr-st[lang="en"]')).toHaveText(stmt(2).en);
  expect(sent(w, 'classMove')[2]).toEqual({ action: 'classMove', class_id: id, num: 2 });
});

test('the count: "2 of 3 answered" on the TV within one 3 s poll, never who', async ({ page }) => {
  const w = classWorld();
  await open(page, w, 'tok-matt');
  await openForClass(page);
  await expect(page.locator('#pr_count')).toHaveText('0 of 3 answered');
  answer(w, 'C01', 1, true); answer(w, 'C02', 1, false);
  await poll(page);
  await expect(page.locator('#pr_count')).toHaveText('2 of 3 answered');
  const text = await page.evaluate(() => document.body.innerText);
  for (const n of NAMES) expect(text).not.toContain(n);
});

test('the results screen: "2 of 3 passed" and the most-missed statement, and no crew name anywhere on the page', async ({ page }) => {
  seq = 0;
  const w = classWorld([{ id: 'TR-P', seq: 50, kind: 'pass', mark: 100, at: DAY + 'T08:00:00-09:00', by_name: 'x' }]);
  await open(page, w, 'tok-matt');
  await openForClass(page);
  const id = classId(w);
  live.forEach((s) => { answer(w, 'C01', s.n, s.yes); answer(w, 'C02', s.n, s.yes); answer(w, 'C03', s.n, s.n === 4 ? !s.yes : s.yes); });
  await asMatt(w, { action: 'classMove', class_id: id, num: null });   // Matt's phone moved past the last question
  await poll(page);
  await expect(page.locator('#pr_passed')).toHaveText('2 of 3 passed');
  await expect(page.locator('#pr_missed')).toContainText('Most missed:');
  await expect(page.locator('#pr_missed .pr-st[lang="en"]')).toHaveText(stmt(4).en);
  await expect(page.locator('#pr_missed .pr-st[lang="es"]')).toHaveText(stmt(4).es);
  await expect(page.locator('#pr_show')).toHaveCount(0);
  await expect(page.locator('#pr_next')).toHaveCount(0);
  const text = await page.evaluate(() => document.body.innerText);
  for (const n of NAMES) expect(text).not.toContain(n);
  // no score of a person either: no "N of 5" anywhere (the 5 statements); only the counts above
  expect(flat(text)).not.toMatch(/\b\d of 5\b/);
  await page.click('#pr_back');   // back from the results goes to the last live question (6: 5 is retired)
  await expect(page.locator('#present .pr-st[lang="en"]')).toHaveText(stmt(6).en);
  expect(sent(w, 'classMove').pop()).toEqual({ action: 'classMove', class_id: id, num: 6 });
});

test('End class on the TV signs the TV out and clears its key', async ({ page }) => {
  const w = classWorld();
  const errors = await open(page, w, 'tok-matt');
  await openForClass(page);
  const id = classId(w);
  await page.click('#pr_end');
  await signedOut(page);
  expect(sent(w, 'classEnd')).toEqual([{ action: 'classEnd', class_id: id }]);
  expect(errors).toEqual([]);
});

test('End class from the trainer\'s phone (no TV tick) keeps the phone signed in (Review Focus 4)', async ({ page }) => {
  const w = classWorld();
  const errors = await open(page, w, 'tok-matt', { width: 320, height: 700 });
  await openForClass(page, { tv: false });
  expect(await tvKey(page)).toBeNull();
  await expect(page.locator('#pr_close')).toBeVisible();
  await page.click('#pr_end');
  await expect(page.locator('#present')).toHaveCount(0);
  expect(sent(w, 'classEnd').length).toBe(1);
  await poll(page, 4000);
  await expect(page.locator('#tabs')).toBeVisible();
  await expect(page.locator('[data-tascreen]').first()).toBeVisible();
  expect(await token(page)).toBe('tok-matt');
  expect(await tvKey(page)).toBeNull();
  expect(errors).toEqual([]);
});

test('the TV sees a class ended on the phone on its next poll and signs itself out', async ({ page }) => {
  const w = classWorld();
  await open(page, w, 'tok-matt');
  await openForClass(page);
  await asMatt(w, { action: 'classEnd', class_id: classId(w) });
  await poll(page);
  await signedOut(page);
});

test('a TV reopened mid-class shows only the class again; a TV whose class is gone signs out', async ({ page }) => {
  const w = classWorld();
  await open(page, w, 'tok-matt');
  await openForClass(page);
  await page.reload();
  await expect(page.locator('#present .pr-class .pr-st[lang="en"]')).toHaveText(stmt(1).en);
  await expect(page.locator('#tabs')).toBeHidden();
  await expect(page.locator('#main')).toBeHidden();
  await asMatt(w, { action: 'classEnd', class_id: classId(w) });
  await page.reload();
  await signedOut(page);
});

test('a TV key whose class is already gone at sign-in: signed out at once', async ({ page }) => {
  const w = classWorld();
  await open(page, w, 'tok-matt', { tvKey: 'CL-gone', noNav: true });
  await signedOut(page);
});

test('the trainer\'s Training screen: a class bar with the count, Show answer, Next one and End class, polling every 3 s only on screen', async ({ page }) => {
  const w = classWorld();
  await asMatt(w, { action: 'classOpen', quiz: 'pretrip', level: 1 });   // the TV opened it
  const id = classId(w);
  const errors = await open(page, w, 'tok-matt', { width: 320, height: 700 });
  const bar = page.locator('#ta_classbar');
  await expect(bar).toContainText('Class: ' + pretrip.en + ' L1');
  await expect(page.locator('#tc_count')).toHaveText('0 of 3 answered');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  answer(w, 'C01', 1, true);
  await poll(page);
  await expect(page.locator('#tc_count')).toHaveText('1 of 3 answered');
  await page.click('#tc_show');
  await expect(page.locator('#tc_next')).toBeVisible();
  expect(sent(w, 'classShow')).toEqual([{ action: 'classShow', class_id: id }]);
  await page.click('#tc_next');
  await expect.poll(() => sent(w, 'classMove')).toEqual([{ action: 'classMove', class_id: id, num: 2 }]);
  await expect(page.locator('#tc_show')).toBeVisible();
  // the poll: every 3 s with a class, on this screen only
  let n = w.classCalls;
  await poll(page); await poll(page);
  expect(w.classCalls - n).toBe(2);
  await page.click('#tabs [data-tab="storm"]');
  n = w.classCalls;
  await poll(page, 9000);
  expect(w.classCalls - n).toBe(0);
  await toScreen(page, 'training');
  await expect(bar).toBeVisible();
  await page.click('#tc_end');
  await page.click('#tc_endyes');   // R11: the bar asks first
  await expect(bar).toHaveCount(0);
  expect(sent(w, 'classEnd')).toEqual([{ action: 'classEnd', class_id: id }]);
  await expect(page.locator('#tabs')).toBeVisible();
  expect(await token(page)).toBe('tok-matt');
  // no class: no 3 s poll (the bar is gone; a class is looked for at the trainers' 30 s pace at most)
  n = w.classCalls;
  await poll(page, 9000);
  expect(w.classCalls - n).toBe(0);
  expect(errors).toEqual([]);
});

test('a lead never sees Open for class (a lead gets the crew screen); signed out, "Training on the TV" offers no class', async ({ page }) => {
  const w = classWorld();
  await open(page, w, 'tok-lena', { width: 375, height: 800 });
  await page.locator('[data-trquiz]').first().waitFor();
  await expect(page.locator('#ta_present')).toHaveCount(0);
  await expect(page.locator('[data-pr="class"]')).toHaveCount(0);
  await expect(page.locator('#ta_classbar')).toHaveCount(0);
  await page.click('#signout');
  await page.click('#si_tv');
  await expect(page.locator('#present .pr-lv')).toHaveCount(23);
  await expect(page.locator('#present [data-pr="class"]')).toHaveCount(0);
  await expect(page.locator('#pr_tv')).toHaveCount(0);
  await expect(page.locator('#pr_here')).toHaveCount(0);
});

test('class rows in the admin read change nothing on the trainers\' screens (no training day, no person)', async ({ page }) => {
  const old = (act, s) => ({ id: 'TR-C' + s, seq: s, kind: 'class', class_id: 'CL-old', act, quiz: 'pretrip', level: 1, num: 1, at: '2026-12-10T09:0' + s + ':00-09:00', by_name: 'x' });
  const w = classWorld([old('open', 1), old('end', 2)]);
  const errors = await open(page, w, 'tok-matt', { width: 375, height: 800 });
  // today's Here ticks make 12/12 a training day; the class rows on 12/10 make none (no "12/10" option)
  await expect(page.locator('#ta_day option')).toHaveText(['Day', '12/12']);
  await expect(page.locator('.ta-person')).toHaveCount(3);   // C01, C02, C03: a class row is nobody
  await expect(page.locator('#ta_classbar')).toHaveCount(0);                          // that class ended
  await page.click('#ta_present');
  await page.locator('[data-prlv="pretrip-1"] [data-order="missed"]').click();
  await expect(page.locator('#present .pr-miss')).toHaveText('nobody answered yet');
  expect(errors).toEqual([]);
});

test('Spanish: the TV\'s class words', async ({ page }) => {
  const w = classWorld();
  await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) localStorage.setItem('snow-lang', 'es'); });
  await open(page, w, 'tok-matt');
  await page.click('#ta_present');
  await expect(page.locator('[data-prlv="pretrip-1"] [data-pr="class"]')).toHaveText('Abrir para la clase');
  await expect(page.locator('label[for="pr_tv"]')).toHaveText('Esta es la tele');
  await page.locator('[data-prlv="pretrip-1"] [data-pr="class"]').click();
  await expect(page.locator('#pr_count')).toHaveText('0 de 3 contestaron');
  await expect(page.locator('#pr_end')).toHaveText('Terminar la clase');
  const id = classId(w);
  live.forEach((s) => { answer(w, 'C01', s.n, s.yes); });
  await asMatt(w, { action: 'classMove', class_id: id, num: null });
  await poll(page);
  await expect(page.locator('#pr_passed')).toHaveText('1 de 3 aprobaron');
  await expect(page.locator('#pr_missed')).toHaveCount(0);   // nobody missed one: no most-missed line
});

// Fix round 1 (R7, 12/17/26): Present reopened while a class is open names it with "Rejoin the class", which takes up its controls
// with no classOpen, so the TV in front of the room is not signed out; Open for class asks first, Back sends nothing, Yes opens a new one.
test('R7: Present reopened mid-class: Rejoin the class keeps the same class (no classOpen), and the TV stays signed in', async ({ page, browser }) => {
  test.setTimeout(120000);   // two pages, each loading the whole app
  const w = classWorld();
  const errors = await open(page, w, 'tok-matt');
  await openForClass(page);                                          // page = the TV
  const id = classId(w);
  const ctx2 = await browser.newContext({ timezoneId: 'America/Anchorage' });
  const phone = await ctx2.newPage();
  const errors2 = await open(phone, w, 'tok-matt', { width: 375, height: 800 });
  await expect(phone.locator('#ta_classbar')).toContainText('Class: ' + pretrip.en + ' L1');
  await phone.click('#ta_present');
  await expect(phone.locator('#pr_open p')).toHaveText('Class open: ' + pretrip.en);   // the picker's own name for level 1 (its rows say no L1)
  await phone.click('#pr_rejoin');
  await expect(phone.locator('#present .pr-class .pr-st[lang="en"]')).toHaveText(stmt(1).en);
  await expect(phone.locator('#pr_close')).toBeVisible();          // the phone is not the TV: it keeps Close and its tabs
  expect(await tvKey(phone)).toBeNull();
  await phone.click('#pr_show');
  await expect.poll(() => sent(w, 'classShow')).toEqual([{ action: 'classShow', class_id: id }]);
  await phone.click('#pr_next');
  await expect.poll(() => sent(w, 'classMove')).toEqual([{ action: 'classMove', class_id: id, num: 2 }]);
  expect(sent(w, 'classOpen').length).toBe(1);                       // the TV's own, and no other
  await poll(page);
  await expect(page.locator('#present .pr-class .pr-st[lang="en"]')).toHaveText(stmt(2).en);   // the TV follows the same class
  expect(await token(page)).toBe('tok-matt');
  expect(await tvKey(page)).toBe(id);
  await expect(page.locator('#si_go')).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(errors2).toEqual([]);
  await ctx2.close();
});

test('R7: Open for class while a class is open asks first; Back sends nothing, Yes opens a new one', async ({ page }) => {
  const w = classWorld();
  await asMatt(w, { action: 'classOpen', quiz: 'pretrip', level: 1 });   // the TV opened it
  const first = classId(w);
  const errors = await open(page, w, 'tok-matt', { width: 375, height: 800 });
  await expect(page.locator('#ta_classbar')).toBeVisible();
  w.bodies.length = 0;
  await page.click('#ta_present');
  await page.locator('#pr_tv').uncheck();
  await page.locator('[data-prlv="pretrip-1"] [data-pr="class"]').click();
  await expect(page.locator('#pr_ask')).toContainText('A class is open. Start a new one? Its answers so far are set aside.');
  await page.click('#pr_askback');
  await expect(page.locator('#pr_ask')).toHaveCount(0);
  await expect(page.locator('#present .pr-lv').first()).toBeVisible();  // still the picker
  await page.waitForTimeout(300);
  expect(sent(w, 'classOpen')).toEqual([]);
  await expect(page.locator('#pr_tv')).not.toBeChecked();             // the tick kept through the ask
  await page.locator('[data-prlv="pretrip-1"] [data-pr="class"]').click();
  await page.click('#pr_askyes');
  await page.locator('#present .pr-class').waitFor();
  expect(sent(w, 'classOpen')).toEqual([{ action: 'classOpen', quiz: 'pretrip', level: 1 }]);
  expect(classId(w)).not.toBe(first);
  expect(await tvKey(page)).toBeNull();                               // unticked: this phone is not the TV
  expect(errors).toEqual([]);
});

test('R7: with no class open the picker offers no Rejoin and Open for class asks nothing', async ({ page }) => {
  const w = classWorld();
  await open(page, w, 'tok-matt', { width: 375, height: 800 });
  await page.click('#ta_present');
  await expect(page.locator('#present .pr-lv').first()).toBeVisible();
  await expect(page.locator('#pr_open')).toHaveCount(0);
  await page.locator('#pr_tv').uncheck();
  await page.locator('[data-prlv="pretrip-1"] [data-pr="class"]').click();
  await page.locator('#present .pr-class').waitFor();
  await expect(page.locator('#pr_ask')).toHaveCount(0);
  expect(sent(w, 'classOpen').length).toBe(1);
});

test('R7 Spanish: Rejoin and the ask', async ({ page }) => {
  const w = classWorld();
  await asMatt(w, { action: 'classOpen', quiz: 'pretrip', level: 1 });
  await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) localStorage.setItem('snow-lang', 'es'); });
  await open(page, w, 'tok-matt', { width: 375, height: 800 });
  await expect(page.locator('#ta_classbar')).toBeVisible();
  await page.click('#ta_present');
  await expect(page.locator('#pr_rejoin')).toHaveText('Volver a la clase');
  await expect(page.locator('#pr_open span').first()).toHaveText('Clase abierta:');
  await page.locator('[data-prlv="pretrip-1"] [data-pr="class"]').click();
  await expect(page.locator('#pr_ask p')).toHaveText('Hay una clase abierta. ¿Empezar una nueva? Sus respuestas hasta ahora se dejan aparte.');
  await expect(page.locator('#pr_askyes')).toHaveText('Sí');
  await expect(page.locator('#pr_askback')).toHaveText('Atrás');
});

// R8 (fix round 1): a device still marked as a class TV (its session ran out mid-class), the class since ended. Matt types his PIN on
// the sign-in screen: the mark is dropped and he lands signed in, not signed out at once. A reload with a kept token still signs out.
const PIN_INV = (b) => b.action === 'getProfiles' ? { profiles: [{ id: '1', name: 'Matthew', status: 'approved', hasPin: true }] }
  : b.action === 'verifyPin' ? { valid: true, success: true, id: 1, name: 'Matthew', status: 'approved', token: 'tok-matt' } : {};
async function pinSignIn(page) {
  await page.locator('#si_who option[value="1"]').waitFor({ state: 'attached' });
  await page.selectOption('#si_who', '1');
  await page.fill('#si_pin', '1234');
  await page.click('#si_go');
}

test('R8: a fresh sign-in on a device whose TV class has ended clears the mark and lands signed in', async ({ page }) => {
  const w = classWorld();
  await asMatt(w, { action: 'classOpen', quiz: 'pretrip', level: 1 });
  const gone = classId(w);
  await asMatt(w, { action: 'classEnd', class_id: gone });
  const errors = await open(page, w, null, { tvKey: gone, noNav: true, inv: PIN_INV });
  await pinSignIn(page);
  await expect(page.locator('#tabs')).toBeVisible();
  expect(await tvKey(page)).toBeNull();
  await poll(page, 4000);
  await expect(page.locator('#si_go')).toHaveCount(0);
  await expect(page.locator('#present')).toHaveCount(0);
  expect(await token(page)).toBe('tok-matt');
  expect(errors).toEqual([]);
});

test('R8: a fresh sign-in on a device whose TV class is still open goes back to the class screen', async ({ page }) => {
  const w = classWorld();
  await asMatt(w, { action: 'classOpen', quiz: 'pretrip', level: 1 });
  const id = classId(w);
  await open(page, w, null, { tvKey: id, noNav: true, inv: PIN_INV });
  await pinSignIn(page);
  await expect(page.locator('#present .pr-class .pr-st[lang="en"]')).toHaveText(stmt(1).en);
  await expect(page.locator('#tabs')).toBeHidden();
  expect(await tvKey(page)).toBe(id);
});

// Final fix wave (12/18/26). R9: the TV goes on to the next quiz without signing out. Its results screen has Next quiz, which goes back
// to the picker still as the TV (no Close, no tick, Open for class only), and Open for class there marks the device with the new
// class. A TV that sees a DIFFERENT open class follows it, and only a class that is over (class: null) signs the TV out.
const safety = bank.QUIZZES.find((q) => q.id === 'safety');
async function toResults(page, w) {
  await asMatt(w, { action: 'classMove', class_id: classId(w), num: null });
  await poll(page);
  await expect(page.locator('#pr_passed')).toBeVisible();
}
test('R9: the TV\'s results screen: Next quiz goes back to the picker as the TV, and the next quiz opens with this device marked', async ({ page }) => {
  const w = classWorld();
  const errors = await open(page, w, 'tok-matt');
  await openForClass(page);
  const first = classId(w);
  await toResults(page, w);
  await page.click('#pr_nextquiz');
  await expect(page.locator('#present .pr-lv').first()).toBeVisible();
  await expect(page.locator('#pr_close')).toHaveCount(0);            // still the TV: nothing closes it but End class
  await expect(page.locator('#pr_tv')).toHaveCount(0);
  await expect(page.locator('#present [data-pr="go"]')).toHaveCount(0);
  await expect(page.locator('#tabs')).toBeHidden();
  await expect(page.locator('#pr_ask')).toHaveCount(0);
  await page.keyboard.press('Escape');                                // Escape does nothing on the TV
  await expect(page.locator('#present')).toHaveCount(1);
  await page.locator('[data-prlv="safety-1"] [data-pr="class"]').click();   // no ask on the TV: the old class is done
  await page.locator('#present .pr-class .pr-st[lang="en"]').waitFor();
  const second = classId(w);
  expect(second).not.toBe(first);
  expect(sent(w, 'classOpen').slice(-1)).toEqual([{ action: 'classOpen', quiz: 'safety', level: 1 }]);
  expect(sent(w, 'classEnd')).toEqual([]);
  expect(await tvKey(page)).toBe(second);
  expect(await token(page)).toBe('tok-matt');
  await expect(page.locator('#tabs')).toBeHidden();
  await poll(page);                                                    // the new class's poll keeps it: still the TV, still signed in
  await expect(page.locator('#si_go')).toHaveCount(0);
  await expect(page.locator('#present .pr-class')).toBeVisible();
  expect(errors).toEqual([]);
});

test('R9: Next quiz then Rejoin the class goes back to the class just finished, still as the TV', async ({ page }) => {
  const w = classWorld();
  await open(page, w, 'tok-matt');
  await openForClass(page);
  const id = classId(w);
  await toResults(page, w);
  await page.click('#pr_nextquiz');
  await page.click('#pr_rejoin');
  await expect(page.locator('#pr_passed')).toBeVisible();
  await expect(page.locator('#pr_close')).toHaveCount(0);
  expect(await tvKey(page)).toBe(id);
  expect(sent(w, 'classOpen').length).toBe(1);
});

test('R9: a TV that sees another class opened over its own follows it (the key moves); only a class that is over signs it out', async ({ page }) => {
  const w = classWorld();
  const errors = await open(page, w, 'tok-matt');
  await openForClass(page);
  await asMatt(w, { action: 'classOpen', quiz: 'safety', level: 1 });   // Matt's phone opens the next quiz
  const second = classId(w);
  await poll(page);
  const l2 = safety.levels[1].filter((s) => !s.retired)[0];
  await expect(page.locator('#present .pr-class .pr-st[lang="en"]')).toHaveText(l2.en);
  await expect(page.locator('#present .pr-name')).toContainText(safety.en);
  expect(await tvKey(page)).toBe(second);
  expect(await token(page)).toBe('tok-matt');
  await expect(page.locator('#tabs')).toBeHidden();
  await asMatt(w, { action: 'classEnd', class_id: second });
  await poll(page);
  await signedOut(page);
  expect(errors).toEqual([]);
});

test('R9: a TV whose tap meets "That class has ended" because another class replaced it follows the new class', async ({ page }) => {
  const w = classWorld();
  await open(page, w, 'tok-matt');
  await openForClass(page);
  await asMatt(w, { action: 'classOpen', quiz: 'safety', level: 1 });
  const second = classId(w);
  await page.click('#pr_show');                                       // the old class id: refused, then the TV reads and follows
  const l2 = safety.levels[1].filter((s) => !s.retired)[0];
  await expect(page.locator('#present .pr-class .pr-st[lang="en"]')).toHaveText(l2.en);
  expect(await tvKey(page)).toBe(second);
  await expect(page.locator('#si_go')).toHaveCount(0);
});

// R10: "This is the TV" starts ticked only without a touch-first pointer: unticked on a phone (320 px, touch), ticked on a laptop.
test('R10: on a touch phone at 320 px "This is the TV" starts unticked, and Open for class leaves the phone a phone', async ({ browser }) => {
  const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 700 }, timezoneId: 'America/Anchorage' });
  const page = await ctx.newPage();
  const w = classWorld();
  await open(page, w, 'tok-matt', { width: 320, height: 700 });
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
  await page.click('#ta_present');
  await expect(page.locator('#pr_tv')).not.toBeChecked();
  await page.locator('[data-prlv="pretrip-1"] [data-pr="class"]').click();
  await page.locator('#present .pr-class').waitFor();
  expect(await tvKey(page)).toBeNull();
  await expect(page.locator('#pr_close')).toBeVisible();
  await ctx.close();
});
test('R10: on a laptop (no touch) "This is the TV" starts ticked', async ({ page }) => {
  const w = classWorld();
  await open(page, w, 'tok-matt', { width: 1366, height: 768 });
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(false);
  await page.click('#ta_present');
  await expect(page.locator('#pr_tv')).toBeChecked();
});

// R11: End class on the phone's class bar asks first; Back sends nothing, Yes ends it.
test('R11: End class on the class bar asks "End the class for everyone?"; Back sends nothing, Yes ends it', async ({ page }) => {
  const w = classWorld();
  await asMatt(w, { action: 'classOpen', quiz: 'pretrip', level: 1 });
  const id = classId(w);
  await open(page, w, 'tok-matt', { width: 320, height: 700 });
  await page.click('#tc_end');
  await expect(page.locator('#tc_endask')).toContainText('End the class for everyone?');
  await expect(page.locator('#tc_end')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.click('#tc_endback');
  await expect(page.locator('#tc_endask')).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(sent(w, 'classEnd')).toEqual([]);
  await expect(page.locator('#ta_classbar')).toBeVisible();
  await page.click('#tc_end');
  await page.click('#tc_endyes');
  await expect(page.locator('#ta_classbar')).toHaveCount(0);
  expect(sent(w, 'classEnd')).toEqual([{ action: 'classEnd', class_id: id }]);
});

test('Final fix wave Spanish: Next quiz and the End class ask', async ({ page }) => {
  const w = classWorld();
  await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) localStorage.setItem('snow-lang', 'es'); });
  await open(page, w, 'tok-matt');
  await openForClass(page);
  await toResults(page, w);
  await expect(page.locator('#pr_nextquiz')).toHaveText('Siguiente examen');
  await page.click('#pr_end');
  await signedOut(page);
});
test('Final fix wave Spanish: the class bar\'s End class ask', async ({ page }) => {
  const w = classWorld();
  await asMatt(w, { action: 'classOpen', quiz: 'pretrip', level: 1 });
  await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) localStorage.setItem('snow-lang', 'es'); });
  await open(page, w, 'tok-matt', { width: 375, height: 800 });
  await page.click('#tc_end');
  await expect(page.locator('#tc_endask p')).toHaveText('¿Terminar la clase para todos?');
  await expect(page.locator('#tc_endyes')).toHaveText('Sí');
  await expect(page.locator('#tc_endback')).toHaveText('Atrás');
});
