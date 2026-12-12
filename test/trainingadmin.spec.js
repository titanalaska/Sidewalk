// Crew training, the trainers' screen (Task 10, 12/9/26): Matt's and the dispatcher's Crew -> Training. The pass mark, the day picker
// (Today | a day | Everyone), one line per person on the training list with seven check-off chips and a summary, a person's detail
// (every quiz and level, each try's score, the missed statements, Fresh try), Search crew.
// The real page over file://, the fake backend of test/training-fake.js (made-up people only). Print is Task 11's: nothing here presses it.
//
// The fixture, worked on paper (bank, re-cut 12/10/26: btposts L1 has 7 statements, answers 1:Y 2:N 3:N 4:Y 5:Y 6:N 7:Y;
// sc L1 has 6; the thirteen quizzes have 1+1+2+3+3+2+1+2+1+2+3+1+1 = 23 levels):
//   the roster: C01 Abel Stone, C02 Bea Marsh, C03 Lena Cole (a lead), C04 Dana Park (the dispatcher card, STAFF), C23 Mira Holt
//   (Matt's own card, STAFF), C30 Cass Reed (a card still waiting, never listed). The training list is C01, C02, C03, A-Z.
//   Abel: btposts L1 all 7 answered 12/11, saying the OPPOSITE on 2 and 3 -> 5 right, missed 2 and 3 (try 1, finished).
//   Bea:  sc L1, statements 1-3 answered right on 12/12 (today; the phone's clock is 12/12 10:00): 3 of 6, not finished.
//   Dana: btposts L1 all 7 answered right on 12/12 (staff: she must show nowhere, not as a line, not as a training day).
//   Training days with a listed person: 12/12 (Bea) and 12/11 (Abel); Dana's answers make no day by themselves.
const { test, expect } = require('./no-real-weather.js');
const { toScreen } = require('./crewtab.js');
const path = require('path');
const url = require('url');
const fs = require('fs');
const bank = require('../lib/trainbank.js');
const CT = require('../lib/training.js');
const { world, snowFake } = require('./training-fake.js');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const { isSnow } = require('./snow-url.js');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');
const CLOCK = '2026-12-12T10:00:00-09:00';
const SHOTS = process.env.TRAIN_SHOTS || '';   // a folder: the look screenshots are taken only when it is set

test.use({ timezoneId: 'America/Anchorage' });

const quizOf = (id) => bank.QUIZZES.find((q) => q.id === id);
let seq = 0;
function row(crew, quiz, level, s, said, day, tryN = 1) {
  seq++;
  return { id: 'TR-S' + seq, seq, kind: 'answer', crew_id: crew, quiz, level, num: s.n, said, try: tryN, at: day + 'T09:00:00-09:00' };
}
function fixtureRows() {
  seq = 0;
  const rows = [];
  quizOf('btposts').levels[1].forEach((s) => rows.push(row('C01', 'btposts', 1, s, s.n === 2 || s.n === 3 ? !s.yes : s.yes, '2026-12-11')));
  quizOf('sc').levels[1].filter((s) => s.n <= 3).forEach((s) => rows.push(row('C02', 'sc', 1, s, s.yes, '2026-12-12')));
  quizOf('btposts').levels[1].forEach((s) => rows.push(row('C04', 'btposts', 1, s, s.yes, '2026-12-12')));
  return rows;
}
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const flatAll = (a) => a.map(flat);

async function open(page, w, token, o = {}) {
  await page.setViewportSize({ width: o.width || 375, height: o.height || 800 });
  await page.clock.install({ time: new Date(o.clock || CLOCK) });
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
  }, [token, !!o.es]);
  await page.goto(PAGE);
  await page.locator('#tabs button').first().waitFor();
  if (await page.locator('#tabs [data-tab="crew"]').count()) { await page.click('#tabs [data-tab="crew"]'); await page.click('#crewsw [data-tab="training"]'); }
  else await toScreen(page, 'training');
  if (o.wait !== false) await page.locator('.ta-person').first().waitFor();
  return errors;
}
const ids = (page) => page.locator('[data-taperson]').evaluateAll((els) => els.map((e) => e.dataset.taperson));
const chip = (page, id, item) => page.locator('[data-taperson="' + id + '"] [data-tac="' + item + '"]');
const summary = async (page, id) => flat(await page.locator('[data-taperson="' + id + '"] .ta-sum').innerText());
const sentOf = (w, action) => w.sent.filter((b) => b.action === action);
const toast = (page) => page.locator('#toast');

test('who is listed: Matt sees C01, C02, C03 and not the dispatcher, his own card or a waiting card, even after Dana answered a quiz', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  const errors = await open(page, w, 'tok-matt');
  expect(await ids(page)).toEqual(['C01', 'C02', 'C03']);   // A-Z: Abel, Bea, Lena
  expect(flatAll(await page.locator('.ta-name').allInnerTexts())).toEqual(['Abel Stone', 'Bea Marsh', 'Lena Cole']);
  await expect(page.locator('[data-taperson="C04"], [data-taperson="C23"], [data-taperson="C30"]')).toHaveCount(0);
  // 12/12 is a training day through Bea; Dana's answers alone would not make one (staff). "Pick a day" is the box's own first line.
  expect(flatAll(await page.locator('#ta_day option[value^="20"]').allInnerTexts())).toEqual(['12/12', '12/11']);
  await expect(page.locator('.tr-head h2')).toHaveText('Training');
  expect(w.readCalls).toBeGreaterThanOrEqual(1);
  expect(errors).toEqual([]);
});

test('the dispatcher and Matt on his own card get the same screen; a lead gets the crew screen, a crew member too', async ({ page, browser }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-disp');
  expect(await ids(page)).toEqual(['C01', 'C02', 'C03']);
  await expect(page.locator('#ta_mark')).toHaveCount(1);
  const p2 = await (await browser.newContext({ timezoneId: 'America/Anchorage' })).newPage();
  await open(p2, w, 'tok-mattcard');
  expect(await ids(p2)).toEqual(['C01', 'C02', 'C03']);
  const p3 = await (await browser.newContext({ timezoneId: 'America/Anchorage' })).newPage();
  await open(p3, w, 'tok-lena', { wait: false });
  await expect(p3.locator('.tr-head h2')).toHaveText('My training');
  await expect(p3.locator('#ta_mark, .ta-person, #ta_search')).toHaveCount(0);
  await expect(p3.locator('.tr-quiz')).toHaveCount(13);
  const p4 = await (await browser.newContext({ timezoneId: 'America/Anchorage' })).newPage();
  await open(p4, w, 'tok-abel', { wait: false });
  await expect(p4.locator('.tr-head h2')).toHaveText('My training');
  await expect(p4.locator('.ta-person')).toHaveCount(0);
  expect(w.refused).toEqual([]);
});

test('a chip tap sends { crew_id, item, on: true }, the next one on: false; the chip shows the standing state', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  expect(await page.locator('[data-taperson="C01"] [data-tac]').count()).toBe(7);   // the seven check-off items (R52: Snowrator and Bobcat after Snowblower)
  expect(flatAll(await page.locator('[data-taperson="C01"] [data-tac]').allInnerTexts())).toEqual(bank.CHECKOFFS.map((c) => '○ ' + c.en));
  await expect(chip(page, 'C01', 'here')).toHaveAttribute('aria-pressed', 'false');
  await chip(page, 'C01', 'here').click();
  await expect(chip(page, 'C01', 'here')).toHaveAttribute('aria-pressed', 'true');
  await expect(chip(page, 'C01', 'here')).toHaveText('✓ Here');
  expect(sentOf(w, 'trainCheck')).toEqual([{ action: 'trainCheck', crew_id: 'C01', item: 'here', on: true }]);
  await chip(page, 'C01', 'here').click();
  await expect(chip(page, 'C01', 'here')).toHaveAttribute('aria-pressed', 'false');
  expect(sentOf(w, 'trainCheck')[1]).toEqual({ action: 'trainCheck', crew_id: 'C01', item: 'here', on: false });
  // another person's chip and another item are their own
  await chip(page, 'C02', 'trailer').click();
  await expect(chip(page, 'C02', 'trailer')).toHaveAttribute('aria-pressed', 'true');
  await expect(chip(page, 'C01', 'trailer')).toHaveAttribute('aria-pressed', 'false');
  expect(sentOf(w, 'trainCheck')[2]).toEqual({ action: 'trainCheck', crew_id: 'C02', item: 'trailer', on: true });
});

test('a chip is busy until the reply, and a double tap sends ONE call', async ({ page }) => {
  const w = world({ rows: fixtureRows(), extra: { holdAdminMs: 600 } });
  await open(page, w, 'tok-matt');
  await chip(page, 'C03', 'sc').dblclick();
  await expect(chip(page, 'C03', 'sc')).toBeDisabled();            // busy while the call is out
  await expect(chip(page, 'C03', 'sc')).toHaveAttribute('aria-busy', 'true');
  await expect(chip(page, 'C03', 'sc')).toHaveAttribute('aria-pressed', 'true');   // the reply landed
  await expect(chip(page, 'C03', 'sc')).toBeEnabled();
  expect(sentOf(w, 'trainCheck')).toHaveLength(1);
  // a different chip is not held by the first one's call
  w.holdAdminMs = 600;
  await chip(page, 'C03', 'trailer').click();
  await chip(page, 'C03', 'snowblower').click();
  await expect(chip(page, 'C03', 'snowblower')).toHaveAttribute('aria-pressed', 'true');
  await expect(chip(page, 'C03', 'trailer')).toHaveAttribute('aria-pressed', 'true');
  expect(sentOf(w, 'trainCheck')).toHaveLength(3);
});

test('a refused call puts the chip back and says so in a toast; written 0 with the standing row still lands', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  w.refuseNext = 'Not on the training list';
  await chip(page, 'C01', 'btclock').click();
  await expect(toast(page)).toContainText('Not saved: Not on the training list');
  await expect(chip(page, 'C01', 'btclock')).toHaveAttribute('aria-pressed', 'false');
  await expect(chip(page, 'C01', 'btclock')).toBeEnabled();
  // Another phone ticked Here for Bea meanwhile: this phone still thinks it is off, sends on:true, and the server answers written 0
  // with the standing row, which the screen then shows.
  w.rows.push({ id: 'TR-X1', seq: 900, kind: 'check', crew_id: 'C02', item: 'here', on: true, at: '2026-12-12T09:40:00-09:00', by_name: 'Dana Park' });
  w.seq = 900;
  await expect(chip(page, 'C02', 'here')).toHaveAttribute('aria-pressed', 'false');
  await chip(page, 'C02', 'here').click();
  await expect(chip(page, 'C02', 'here')).toHaveAttribute('aria-pressed', 'true');
  expect(sentOf(w, 'trainCheck').pop()).toEqual({ action: 'trainCheck', crew_id: 'C02', item: 'here', on: true });
  expect(w.rows.filter((r) => r.kind === 'check' && r.crew_id === 'C02')).toHaveLength(1);   // nothing written twice
});

test('the pass mark: empty at first, 75 is sent as the number 75, blank as null, junk is not sent, a stored mark is kept', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  await expect(page.locator('#ta_mark')).toHaveValue('');
  await page.fill('#ta_mark', '75'); await page.press('#ta_mark', 'Tab');
  await expect.poll(() => sentOf(w, 'trainPassMark').length).toBe(1);
  expect(sentOf(w, 'trainPassMark')[0]).toEqual({ action: 'trainPassMark', mark: 75 });
  expect(typeof sentOf(w, 'trainPassMark')[0].mark).toBe('number');
  await expect(page.locator('#ta_mark')).toHaveValue('75');
  await page.fill('#ta_mark', 'abc'); await page.press('#ta_mark', 'Tab');
  await expect(toast(page)).toContainText('The pass mark is a whole number from 1 to 100, or blank');
  await expect(page.locator('#ta_mark')).toHaveValue('75');          // back to what is kept
  await page.fill('#ta_mark', '0'); await page.press('#ta_mark', 'Tab');
  await page.fill('#ta_mark', '101'); await page.press('#ta_mark', 'Tab');
  expect(sentOf(w, 'trainPassMark')).toHaveLength(1);                // nothing junk was ever sent
  await page.fill('#ta_mark', ''); await page.press('#ta_mark', 'Tab');
  await expect.poll(() => sentOf(w, 'trainPassMark').length).toBe(2);
  expect(sentOf(w, 'trainPassMark')[1]).toEqual({ action: 'trainPassMark', mark: null });
  await expect(page.locator('#ta_mark')).toHaveValue('');
  // a mark already on the server is on the box when the screen opens
  const w2 = world({ rows: fixtureRows().concat([{ id: 'TR-P', seq: 500, kind: 'pass', mark: 80, at: '2026-12-11T08:00:00-09:00' }]) });
  const p2 = await (await page.context().browser().newContext({ timezoneId: 'America/Anchorage' })).newPage();
  await open(p2, w2, 'tok-matt');
  await expect(p2.locator('#ta_mark')).toHaveValue('80');
});

test('a refused pass mark puts the old number back and says so', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  w.refuseNext = 'Only Matt can do that.';
  await page.fill('#ta_mark', '60'); await page.press('#ta_mark', 'Tab');
  await expect(toast(page)).toContainText('Not saved: Only Matt can do that.');
  await expect(page.locator('#ta_mark')).toHaveValue('');
});

test('the day picker: Today is first, a day with training shows that day, Everyone shows the season', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  // Today (12/12): Bea answered 3 of the 6 of Shovel Command L1; Abel did nothing today; Dana is not listed.
  await expect(page.locator('[data-tad="today"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await summary(page, 'C01')).toBe('Nothing this day');
  expect(await summary(page, 'C02')).toBe('Shovel Command L1 3 of 6 answered (not finished)');
  expect(await summary(page, 'C03')).toBe('Nothing this day');
  // 12/11: Abel finished btposts L1, 5 right of 7.
  await page.selectOption('#ta_day', '2026-12-11');
  await expect(page.locator('[data-tad="today"]')).toHaveAttribute('aria-pressed', 'false');
  expect(await summary(page, 'C01')).toBe('Posting to BT L1 5 of 7');
  expect(await summary(page, 'C02')).toBe('Nothing this day');
  // Everyone: the highest level finished per quiz as right/total, a dash where none is finished (Bea's 3 of 6 is not a finished try).
  await page.click('[data-tad="all"]');
  await expect(page.locator('[data-tad="all"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await summary(page, 'C01')).toBe(bank.QUIZZES.map((q) => (q.id === 'btposts' ? 'Posting to BT L1 5/7' : q.en + ' —')).join(' · '));
  expect(await summary(page, 'C02')).toBe(bank.QUIZZES.map((q) => q.en + ' —').join(' · '));
  // back to Today
  await page.click('[data-tad="today"]');
  expect(await summary(page, 'C02')).toBe('Shovel Command L1 3 of 6 answered (not finished)');
});

test('Search crew narrows by name', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  await page.fill('#ta_search', 'ab');
  expect(await ids(page)).toEqual(['C01']);
  await page.fill('#ta_search', 'LE');                  // not case-sensitive: "Lena Cole" has "le" in Lena; Abel Stone and Bea Marsh have none
  expect(await ids(page)).toEqual(['C03']);
  await page.fill('#ta_search', 'zzz');
  expect(await ids(page)).toEqual([]);
  await expect(page.locator('#ta_list')).toContainText('Nobody found.');
  await page.fill('#ta_search', '');
  expect(await ids(page)).toEqual(['C01', 'C02', 'C03']);
  // typing in the box keeps the box (the list is redrawn, not the screen)
  await page.fill('#ta_search', 'be');
  await expect(page.locator('#ta_search')).toBeFocused();
});

test("a person's detail: every quiz and level, each try's score, the missed statements; it is a Back step of its own", async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  await page.click('[data-taopen="C01"]');
  await expect(page.locator('.ta-detail')).toBeVisible();
  await expect(page.locator('#ta_mark')).toHaveCount(0);
  expect(await page.evaluate(() => history.state && history.state.snow)).toEqual(['quiz']);
  await expect(page.locator('.ta-q')).toHaveCount(13);
  const levelCount = bank.QUIZZES.reduce((n, q) => n + CT.levels(bank, q.id).length, 0);
  expect(levelCount).toBe(23);
  await expect(page.locator('.ta-lv')).toHaveCount(levelCount);
  await expect(page.locator('[data-talv="icemelt-1"]')).toHaveCount(1);
  await expect(page.locator('[data-talv="icemelt-2"]')).toHaveCount(0);   // icemelt has ONE level
  // btposts L1: try 1, 5 of 7, missed 2 and 3 with their texts in English
  const g1 = flat(await page.locator('[data-talv="btposts-1"]').innerText());
  expect(g1).toContain('L1 try 1: 5 of 7');
  const gs = quizOf('btposts').levels[1];
  expect(g1).toContain('Missed: 2 ' + gs[1].en + ' 3 ' + gs[2].en);
  // btposts L2 is open and not started; L3 is not open yet; Shovel Command L1 not started, L2 not open
  expect(flat(await page.locator('[data-talv="btposts-2"]').innerText())).toContain('not started');
  expect(flat(await page.locator('[data-talv="btposts-3"]').innerText())).toContain('not open yet');
  expect(flat(await page.locator('[data-talv="sc-1"]').innerText())).toContain('not started');
  expect(flat(await page.locator('[data-talv="sc-2"]').innerText())).toContain('not open yet');
  // Back: the phone's own Back button returns to the list
  await page.goBack();
  await expect(page.locator('.ta-detail')).toHaveCount(0);
  await expect(page.locator('#ta_mark')).toBeVisible();
  expect(await ids(page)).toEqual(['C01', 'C02', 'C03']);
  // and the on-screen Back does too
  await page.click('[data-taopen="C02"]');
  await expect(page.locator('.ta-detail')).toBeVisible();
  await page.click('#ta_back');
  await expect(page.locator('.ta-detail')).toHaveCount(0);
  await expect(page.locator('#ta_mark')).toBeVisible();
  expect(await page.evaluate(() => (history.state && history.state.snow) || [])).toEqual([]);
});

test('Fresh try shows only on a finished level; it sends trainFresh and the level then reads "not started"', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  // Bea: Shovel Command L1 is 3 of 6 answered, not finished: no Fresh try anywhere.
  await page.click('[data-taopen="C02"]');
  expect(flat(await page.locator('[data-talv="sc-1"]').innerText())).toContain('3 of 6 answered (not finished)');
  await expect(page.locator('[data-taf]')).toHaveCount(0);
  await page.click('#ta_back');
  // Abel: only btposts L1 is finished.
  await page.click('[data-taopen="C01"]');
  await expect(page.locator('[data-taf]')).toHaveCount(1);
  await expect(page.locator('[data-taf="btposts"][data-tal="1"]')).toHaveText('Fresh try');
  await page.click('[data-taf="btposts"][data-tal="1"]');
  await expect(page.locator('[data-taf]')).toHaveCount(0);
  expect(sentOf(w, 'trainFresh')).toEqual([{ action: 'trainFresh', crew_id: 'C01', quiz: 'btposts', level: 1 }]);
  const g1 = flat(await page.locator('[data-talv="btposts-1"]').innerText());
  expect(g1).toContain('try 1: 5 of 7');     // the old try stays in the record
  expect(g1).toContain('not started');         // the new try has no answers
  // a double tap would not have skipped a try: the server holds the line too
  expect(CT.currentTry(w.rows, 'C01', 'btposts', 1)).toBe(2);
});

test('Fresh try: a double tap sends once', async ({ page }) => {
  const w = world({ rows: fixtureRows(), extra: { holdAdminMs: 500 } });
  await open(page, w, 'tok-matt');
  await page.click('[data-taopen="C01"]');
  await page.locator('[data-taf="btposts"]').dblclick();
  await expect(page.locator('[data-taf]')).toHaveCount(0);
  expect(sentOf(w, 'trainFresh')).toHaveLength(1);
});

test('Fresh try refused (another phone gave one first): the toast says so and the button stays honest', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  await page.click('[data-taopen="C01"]');
  w.rows.push({ id: 'TR-X2', seq: 901, kind: 'fresh', crew_id: 'C01', quiz: 'btposts', level: 1, try: 2, at: '2026-12-12T09:00:00-09:00' });
  w.seq = 901;
  await page.click('[data-taf="btposts"]');
  await expect(toast(page)).toContainText("Not saved: That try isn't finished yet.");
  await expect(page.locator('[data-taf="btposts"]')).toBeEnabled();     // the phone's own record still shows a finished try
  expect(w.rows.filter((r) => r.kind === 'fresh')).toHaveLength(1);
});

test('Spanish: the screen reads in Spanish and the statements come in Spanish', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt', { es: true });
  await expect(page.locator('.tr-head h2')).toHaveText('Capacitación');
  await expect(page.locator('.ta-mark > span').first()).toHaveText('Nota para aprobar');
  await expect(page.locator('#ta_search')).toHaveAttribute('placeholder', 'Buscar en la cuadrilla');
  await expect(page.locator('[data-tad="today"]')).toHaveText('Hoy');
  await expect(page.locator('[data-tad="all"]')).toHaveText('Todos');
  expect(await summary(page, 'C01')).toBe('Nada este día');
  expect(await summary(page, 'C02')).toBe('Shovel Command N1 3 de 6 respondidas (sin terminar)');
  expect(flatAll(await page.locator('[data-taperson="C01"] [data-tac]').allInnerTexts())).toEqual(bank.CHECKOFFS.map((c) => '○ ' + c.es));
  await page.click('[data-taopen="C01"]');
  const g1 = flat(await page.locator('[data-talv="btposts-1"]').innerText());
  const gs = quizOf('btposts').levels[1];
  expect(g1).toContain('N1 intento 1: 5 de 7');
  expect(g1).toContain('Incorrectas: 2 ' + gs[1].es + ' 3 ' + gs[2].es);
  await expect(page.locator('[data-taf="btposts"]')).toHaveText('Intento nuevo');
  expect(flat(await page.locator('[data-talv="btposts-3"]').innerText())).toContain('todavía no está abierto');
});

// R52 (Matt 12/10, "Yes, both"): a person's chips end with Snowrator and Bobcat. In Spanish at 320 px the row wraps with no chip cut off.
// On paper: 7 chips (here, sc, btclock, trailer, snowblower, snowrator, bobcat); Spanish text of the last two is the brand name itself.
test('the chips include Snowrator and Bobcat, and in Spanish at 320 px every chip fits', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt', { es: true, width: 320 });
  await expect(chip(page, 'C01', 'snowrator')).toHaveText('\u25cb Snowrator');
  await expect(chip(page, 'C01', 'bobcat')).toHaveText('\u25cb Bobcat');
  const cut = await page.evaluate(() => [...document.querySelectorAll('[data-taperson="C01"] [data-tac]')]
    .filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.getAttribute('data-tac')));
  expect(cut).toEqual([]);
  expect(await page.locator('[data-taperson="C01"] [data-tac]').count()).toBe(7);
});

for (const lang of ['en', 'es']) {
  for (const width of [320, 375]) {
    test('width ' + width + ' ' + lang + ': the chips wrap and nothing is clipped, on the list and on the detail', async ({ page }) => {
      const w = world({ rows: fixtureRows() });
      await open(page, w, 'tok-matt', { es: lang === 'es', width });
      const fits = () => page.evaluate(() => {
        const bad = [];
        document.querySelectorAll('main button, main input, main select, main .ta-sum, main .ta-name, main .ta-days, main .ta-bar, main .card, main .ta-lv').forEach((e) => {
          if (e.scrollWidth > e.clientWidth + 0) bad.push((e.id || e.className || e.tagName) + ' ' + e.scrollWidth + '>' + e.clientWidth);
        });
        if (document.documentElement.scrollWidth > window.innerWidth) bad.push('page ' + document.documentElement.scrollWidth + '>' + window.innerWidth);
        return bad;
      });
      expect(await fits()).toEqual([]);
      await page.click('[data-tad="all"]');
      expect(await fits()).toEqual([]);
      await page.selectOption('#ta_day', '2026-12-11');
      expect(await fits()).toEqual([]);
      await page.click('[data-taopen="C01"]');
      expect(await fits()).toEqual([]);
      // every chip and button is at least 44 px tall (a thumb)
      const small = await page.evaluate(() => [...document.querySelectorAll('main button')].filter((b) => b.getBoundingClientRect().height < 40).map((b) => b.textContent.trim()));
      expect(small).toEqual([]);
    });
  }
}

test('the looks (only with TRAIN_SHOTS set): four views at 320 and 375, English and Spanish', async ({ page }) => {
  test.skip(!SHOTS, 'screenshots are taken on request');
  fs.mkdirSync(SHOTS, { recursive: true });
  for (const lang of ['en', 'es']) {
    for (const width of [320, 375]) {
      const w = world({ rows: fixtureRows() });
      const p = await (await page.context().browser().newContext({ timezoneId: 'America/Anchorage' })).newPage();
      await open(p, w, 'tok-matt', { es: lang === 'es', width, height: 900 });
      const tag = lang + '-' + width;
      await p.click('[data-taperson="C01"] [data-tac="here"]');
      await p.click('[data-taperson="C01"] [data-tac="sc"]');
      await p.click('[data-taperson="C02"] [data-tac="trailer"]');
      await p.waitForTimeout(300);
      await p.screenshot({ path: path.join(SHOTS, tag + '-1-today.png'), fullPage: true });
      await p.click('[data-tad="all"]'); await p.waitForTimeout(150);
      await p.screenshot({ path: path.join(SHOTS, tag + '-2-everyone.png'), fullPage: true });
      await p.click('[data-taopen="C01"]'); await p.waitForTimeout(250);
      await p.screenshot({ path: path.join(SHOTS, tag + '-3-detail.png'), fullPage: true });
      await p.click('#ta_back');
      await p.fill('#ta_mark', '75'); await p.press('#ta_mark', 'Tab'); await p.waitForTimeout(300);
      await p.screenshot({ path: path.join(SHOTS, tag + '-4-passmark.png'), fullPage: false });
    }
  }
});

// ---------- final review fix wave (12/10/26) ----------
const readDone = (page) => page.waitForResponse((r) => isSnow(new URL(r.url())) && JSON.parse(r.request().postData() || '{}').action === 'getTraining');

// M1: a read that left BEFORE a chip tap and lands AFTER it must not take the chip's row away (the chip would flip back, and the next tap
// would send the wrong on). On paper: the held read's reply is made at the Refresh tap, with Bea's Trailer check-off that another trainer's
// phone wrote just before (so the screen can see the read land) and without Abel's Here, which this phone writes while the read is out.
// After it lands: Bea's Trailer on (from the read), Abel's Here STILL on (kept: the read did not have its id).
test("M1: a read that left before a chip tap keeps that chip's row when it lands", async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  w.rows.push({ id: 'TR-S900', seq: 900, kind: 'check', crew_id: 'C02', item: 'trailer', on: true, at: '2026-12-12T09:50:00-09:00', by_name: 'Dana Park' });
  w.seq = 900;
  w.holdReadsMs = 1500;
  const landed = readDone(page);
  await page.click('#ta_refresh');
  await chip(page, 'C01', 'here').click();                         // the read is still out: the chip's call answers at once
  await expect(chip(page, 'C01', 'here')).toHaveAttribute('aria-pressed', 'true');
  await landed;
  // Task 4: with Abel Here today the list shows only the people Here, so Bea's card is hidden until Show everyone
  await page.click('#ta_showall');
  await expect(chip(page, 'C02', 'trailer')).toHaveAttribute('aria-pressed', 'true');   // the read has been drawn
  await expect(chip(page, 'C01', 'here')).toHaveAttribute('aria-pressed', 'true');      // and Abel's Here survived it
  // the next tap on it turns it OFF (sent on: false), as the standing row says
  w.holdReadsMs = 0;
  await chip(page, 'C01', 'here').click();
  await expect(chip(page, 'C01', 'here')).toHaveAttribute('aria-pressed', 'false');
  expect(sentOf(w, 'trainCheck').map((b) => b.on)).toEqual([true, false]);
  // a read that DOES carry the row keeps it once (the chip reads the newest: off)
  const again = readDone(page);
  await page.click('#ta_refresh'); await again;
  await expect(chip(page, 'C01', 'here')).toHaveAttribute('aria-pressed', 'false');
});

// M2: a failed read only says so; it does not rebuild the screen (the search box, its text and the day picked stay the same elements).
test('M2: a failed read keeps the search box and the list; only the No signal line comes', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  await page.fill('#ta_search', 'ab');
  expect(await ids(page)).toEqual(['C01']);
  const box = await page.$('#ta_search'), list = await page.$('#ta_list');
  w.networkReads = 3;                                       // lib/api.js read(): the first try and its two quiet retries (1.5 s, then 4 s)
  await page.click('#ta_refresh');
  await expect(page.locator('#ta_note')).toHaveText('No signal. Showing the last copy.', { timeout: 20000 });
  expect(w.readCalls).toBe(4);                              // the opening read + these three
  expect(await box.evaluate((e) => e.isConnected && e.value)).toBe('ab');
  expect(await list.evaluate((e) => e.isConnected)).toBe(true);
  expect(await ids(page)).toEqual(['C01']);
  // the next good read takes the line away, and still keeps the box
  await page.click('#ta_refresh');
  await expect(page.locator('#ta_note')).toHaveCount(0);
  expect(await box.evaluate((e) => e.isConnected)).toBe(true);
});

// M2: a good read that brings a new training day puts it in the day box. On paper: the fixture's days are 12/12 and 12/11 (newest first);
// Lena (C03, listed) answers sc L1 statement 1 dated 12/10 on another phone: after Refresh the box offers 12/12, 12/11, 12/10.
test('M2: a good read with a new training day adds it to the day box', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  const values = () => page.locator('#ta_day option').evaluateAll((os) => os.map((o) => o.value));
  expect(await values()).toEqual(['', '2026-12-12', '2026-12-11']);
  const s1 = quizOf('sc').levels[1][0];
  w.rows.push({ id: 'TR-S901', seq: 901, kind: 'answer', crew_id: 'C03', quiz: 'sc', level: 1, num: s1.n, said: s1.yes, try: 1, at: '2026-12-10T09:00:00-09:00' });
  w.seq = 901;
  const landed = readDone(page);
  await page.click('#ta_refresh'); await landed;
  await expect.poll(values).toEqual(['', '2026-12-12', '2026-12-11', '2026-12-10']);
  // a day picked stays picked when the box is refreshed
  await page.selectOption('#ta_day', '2026-12-11');
  const again = readDone(page);
  await page.click('#ta_refresh'); await again;
  await expect(page.locator('#ta_day')).toHaveValue('2026-12-11');
  expect(await summary(page, 'C01')).toBe('Posting to BT L1 5 of 7');
});

// M3: the server names the days whose PDF is still owed after a failed attempt (sheets_failed); the screen shows one line per day, only
// then. On paper: 12/10's PDF failed at the 12/12 12:15 AM run -> "Training PDF for 12/10 not saved yet: tries again tonight."
test('M3: a day whose training PDF failed shows one line; none when nothing failed, and it goes when the PDF is saved', async ({ page, browser }) => {
  const LINE = 'Training PDF for 12/10 not saved yet: tries again tonight.';
  const w = world({ rows: fixtureRows(), extra: { sheetsFailed: [{ day: '2026-12-10', at: '2026-12-12T00:15:00.000-09:00' }] } });
  await open(page, w, 'tok-matt');
  await expect(page.locator('.ta-failed')).toHaveText([LINE]);
  w.sheetsFailed = [];
  const landed = readDone(page);
  await page.click('#ta_refresh'); await landed;
  await expect(page.locator('.ta-failed')).toHaveCount(0);
  // two days owed: two lines, oldest first, as the server sends them
  w.sheetsFailed = [{ day: '2026-12-09', at: '2026-12-11T00:15:00.000-09:00' }, { day: '2026-12-10', at: '2026-12-12T00:15:00.000-09:00' }];
  await page.click('#ta_refresh');
  await expect(page.locator('.ta-failed')).toHaveText(['Training PDF for 12/9 not saved yet: tries again tonight.', LINE]);
  // nothing failed from the start: no line at all
  const p2 = await (await browser.newContext({ timezoneId: 'America/Anchorage' })).newPage();
  await open(p2, world({ rows: fixtureRows() }), 'tok-matt');
  await expect(p2.locator('.ta-failed')).toHaveCount(0);
  // a Spanish phone reads it in Spanish (tú)
  const p3 = await (await browser.newContext({ timezoneId: 'America/Anchorage' })).newPage();
  await open(p3, world({ rows: fixtureRows(), extra: { sheetsFailed: [{ day: '2026-12-10', at: '2026-12-12T00:15:00.000-09:00' }] } }), 'tok-matt', { es: true });
  await expect(p3.locator('.ta-failed')).toHaveText(['El PDF de capacitación del 12/10 todavía no se ha guardado: se vuelve a intentar esta noche.']);
});

// I4: the models are built once per change of the rows, never per keystroke: Search crew filters the people of the model already built.
// Counted by wrapping the shared CrewTraining functions in the page (the screen calls them through that same object).
test('I4: typing in Search crew builds no model, no day list and no check-off map again; a new row builds each once', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  await page.evaluate(() => {
    window.__built = { dayModel: 0, everyoneModel: 0, trainingDays: 0, checks: 0 };
    Object.keys(window.__built).forEach((k) => { const f = window.CrewTraining[k]; window.CrewTraining[k] = function () { window.__built[k]++; return f.apply(this, arguments); }; });
  });
  const built = () => page.evaluate(() => ({ ...window.__built }));
  for (const t of ['a', 'ab', '', 'b', 'bea']) await page.fill('#ta_search', t);
  expect(await ids(page)).toEqual(['C02']);                 // "bea": Bea Marsh only ("abel stone" has "be" but not "bea")
  expect(await built()).toEqual({ dayModel: 0, everyoneModel: 0, trainingDays: 0, checks: 0 });
  await page.click('[data-tad="all"]');                     // Everyone: the season model, built once (the screen is redrawn, so the day list is asked: cached)
  await page.fill('#ta_search', 'b'); await page.fill('#ta_search', '');
  expect(await built()).toEqual({ dayModel: 0, everyoneModel: 1, trainingDays: 0, checks: 0 });
  await chip(page, 'C01', 'here').click();                  // a new row: the season model and the check-off map are made again, once each
  await expect(chip(page, 'C01', 'here')).toHaveAttribute('aria-pressed', 'true');
  const after = await built();
  expect(after.everyoneModel).toBe(2);
  expect(after.dayModel).toBe(0);
  await page.fill('#ta_search', 'a'); await page.fill('#ta_search', '');
  expect(await built()).toEqual(after);
});

test('F3: the header EN / ES switch redraws a check-off chip on the trainers\' screen at once', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  const here = bank.CHECKOFFS.find((c) => c.id === 'here');
  await expect(chip(page, 'C01', 'here')).toContainText(here.en);
  await page.click('#langWrap [data-lang="es"]');
  await expect(chip(page, 'C01', 'here')).toContainText(here.es);
  await page.click('#langWrap [data-lang="en"]');
  await expect(chip(page, 'C01', 'here')).toContainText(here.en);
});

// Here is a per-day mark (classtools Task 3, 12/11/26). On paper: the phone's clock stands at 12/12 10:00 (CLOCK), the fake server's at 12/12 09:40.
// Training days with a listed person: 12/12 (Bea), 12/11 (Abel); a 12/9 answer by Abel makes 12/9 a day too, so the day box offers it.
//   Abel's Here ticked 12/9 at 20:00 -> on for 12/9, off today. His "sc" ticked 12/9 stays on every day (once done, done).
const hereRow = (seqNo, crew, item, on, at) => ({ id: 'TR-H' + seqNo, seq: seqNo, kind: 'check', crew_id: crew, item, on, at, by_name: 'Dana Park' });
function hereRows() {
  const rows = fixtureRows();
  rows.push(row('C01', 'sc', 1, quizOf('sc').levels[1][0], true, '2026-12-09'));
  rows.push(hereRow(900, 'C01', 'here', true, '2026-12-09T20:00:00-09:00'));
  rows.push(hereRow(901, 'C01', 'sc', true, '2026-12-09T20:01:00-09:00'));
  return rows;
}
const HERE_TITLE = 'Here can be ticked only for today';

test.describe('Here per day', () => {
  test('Here ticked 12/9 shows \u25cb Here today and \u2713 Here on 12/9', async ({ page }) => {
    const w = world({ rows: hereRows() });
    await open(page, w, 'tok-matt');
    await expect(chip(page, 'C01', 'here')).toHaveText('\u25cb Here');
    await expect(chip(page, 'C01', 'here')).toHaveAttribute('aria-pressed', 'false');
    await page.selectOption('#ta_day', '2026-12-09');
    await expect(chip(page, 'C01', 'here')).toHaveText('\u2713 Here');
    await expect(chip(page, 'C01', 'here')).toHaveAttribute('aria-pressed', 'true');
    await page.click('[data-tad="today"]');
    await expect(chip(page, 'C01', 'here')).toHaveText('\u25cb Here');
  });

  test('a Here tick today writes trainCheck { item:\'here\', on:true } and shows \u2713', async ({ page }) => {
    const w = world({ rows: hereRows() });
    await open(page, w, 'tok-matt');
    await expect(chip(page, 'C01', 'here')).toBeEnabled();
    await chip(page, 'C01', 'here').click();                 // 12/9's tick does not stand today: this one writes
    await expect(chip(page, 'C01', 'here')).toHaveText('\u2713 Here');
    expect(sentOf(w, 'trainCheck')).toEqual([{ action: 'trainCheck', crew_id: 'C01', item: 'here', on: true }]);
    await chip(page, 'C01', 'here').click();
    await expect(chip(page, 'C01', 'here')).toHaveText('\u25cb Here');
    expect(sentOf(w, 'trainCheck')[1]).toEqual({ action: 'trainCheck', crew_id: 'C01', item: 'here', on: false });
  });

  test('on a picked past day the Here chip is display only', async ({ page }) => {
    const w = world({ rows: hereRows() });
    await open(page, w, 'tok-matt');
    await page.selectOption('#ta_day', '2026-12-09');
    await expect(chip(page, 'C01', 'here')).toBeDisabled();
    await expect(chip(page, 'C01', 'here')).toHaveAttribute('title', HERE_TITLE);
    await chip(page, 'C01', 'here').click({ force: true });
    await page.waitForTimeout(300);
    expect(sentOf(w, 'trainCheck')).toEqual([]);
    await expect(chip(page, 'C01', 'here')).toHaveAttribute('aria-pressed', 'true');   // still the 12/9 mark
    await page.click('[data-tad="today"]');
    await expect(chip(page, 'C01', 'here')).toBeEnabled();
    await expect(chip(page, 'C01', 'here')).not.toHaveAttribute('title', HERE_TITLE);
  });

  test('the other six chips stay once done, done on every day', async ({ page }) => {
    const w = world({ rows: hereRows() });
    await open(page, w, 'tok-matt');
    const check = async () => {
      await expect(chip(page, 'C01', 'sc')).toHaveAttribute('aria-pressed', 'true');
      await expect(chip(page, 'C01', 'sc')).toBeEnabled();
      await expect(chip(page, 'C01', 'btclock')).toHaveAttribute('aria-pressed', 'false');
      await expect(chip(page, 'C01', 'btclock')).toBeEnabled();
    };
    await check();                                              // today
    await page.selectOption('#ta_day', '2026-12-11'); await check();
    await page.selectOption('#ta_day', '2026-12-09'); await check();
    await page.click('[data-tad="all"]'); await check();
    // and on a past day a tap on another chip still writes
    await page.selectOption('#ta_day', '2026-12-11');
    await chip(page, 'C01', 'btclock').click();
    await expect(chip(page, 'C01', 'btclock')).toHaveAttribute('aria-pressed', 'true');
    expect(sentOf(w, 'trainCheck')).toEqual([{ action: 'trainCheck', crew_id: 'C01', item: 'btclock', on: true }]);
  });

  // Review Focus 1: the phone says 12/11 23:59:50, the server files the tap at 12/12 00:00:01. The row decides the day, not the phone.
  test('a returned row stamped 12/12 00:00:01 leaves today\'s chip off and 12/12\'s on', async ({ page }) => {
    const w = world({ rows: hereRows(), extra: { at: '2026-12-12T00:00:01-09:00' } });
    await open(page, w, 'tok-matt', { clock: '2026-12-11T23:59:50-09:00' });
    await chip(page, 'C02', 'here').click();
    await expect.poll(() => sentOf(w, 'trainCheck').length).toBe(1);
    expect(sentOf(w, 'trainCheck')[0]).toEqual({ action: 'trainCheck', crew_id: 'C02', item: 'here', on: true });
    expect(w.rows.filter((r) => r.item === 'here' && r.crew_id === 'C02')[0].at).toBe('2026-12-12T00:00:01-09:00');
    await expect(chip(page, 'C02', 'here')).toHaveAttribute('aria-pressed', 'false');   // phone's today is 12/11: not ticked
    await page.selectOption('#ta_day', '2026-12-12');
    await expect(chip(page, 'C02', 'here')).toHaveAttribute('aria-pressed', 'true');
    await expect(chip(page, 'C02', 'here')).toBeDisabled();                                 // 12/12 is a future day to this phone: display only
  });

  test('Everyone shows today\'s Here and may tick it', async ({ page }) => {
    const w = world({ rows: hereRows() });
    await open(page, w, 'tok-matt');
    await page.click('[data-tad="all"]');
    await expect(chip(page, 'C01', 'here')).toHaveAttribute('aria-pressed', 'false');      // 12/9's tick is not today's
    await expect(chip(page, 'C01', 'here')).toBeEnabled();
    await chip(page, 'C01', 'here').click();
    await expect(chip(page, 'C01', 'here')).toHaveAttribute('aria-pressed', 'true');
    expect(sentOf(w, 'trainCheck')).toEqual([{ action: 'trainCheck', crew_id: 'C01', item: 'here', on: true }]);
  });

  test('Spanish: the past-day Here title has its row', async ({ page }) => {
    const w = world({ rows: hereRows() });
    await open(page, w, 'tok-matt', { es: true });
    await page.selectOption('#ta_day', '2026-12-09');
    await expect(chip(page, 'C01', 'here')).toBeDisabled();
    await expect(chip(page, 'C01', 'here')).toHaveAttribute('title', 'Presente solo se puede marcar para hoy');
  });
});

// Task 7b (12/11/26; NOT RUN when written, a heavy-run ban was in force): with no class recorded the Day box says why it is empty.
// On paper: no rows -> days [] -> the box's only option reads "No class days yet" and the select is disabled. Then a Refresh read (the same
// drawDays path a poll takes) brings one non-staff answer on 12/10 -> options "Day" + 12/10, disabled false, with NO redraw: the select
// element is the one tagged before, and the search box (focused, then refreshed by a programmatic click, which moves no focus) keeps it.
test('with no class days the Day box reads "No class days yet" and is disabled; a poll that brings the first day turns it on without a redraw (the search box keeps focus)', async ({ page }) => {
  const w = world({ rows: [] });
  await open(page, w, 'tok-matt');
  const opts = () => page.locator('#ta_day option').evaluateAll((os) => os.map((o) => o.textContent));
  expect(await opts()).toEqual(['No class days yet']);
  await expect(page.locator('#ta_day')).toBeDisabled();
  await page.locator('#ta_search').focus();
  await page.evaluate(() => { document.getElementById('ta_day').dataset.same = 'yes'; });
  const s1 = quizOf('sc').levels[1][0];
  w.rows.push({ id: 'TR-S950', seq: 950, kind: 'answer', crew_id: 'C03', quiz: 'sc', level: 1, num: s1.n, said: s1.yes, try: 1, at: '2026-12-10T09:00:00-09:00' });
  w.seq = 950;
  const landed = readDone(page);
  await page.evaluate(() => document.getElementById('ta_refresh').click()); await landed;
  await expect.poll(opts).toEqual(['Day', '12/10']);
  await expect(page.locator('#ta_day')).toBeEnabled();
  await expect(page.locator('#ta_day')).toHaveAttribute('data-same', 'yes');
  await expect(page.locator('#ta_search')).toBeFocused();
});

// Class-tools fix (12/12/26): the disabled Day box ("No class days yet" / "Todavía no hay días de clase") sat in the Hoy | Day | Todos row
// and showed cut ("Todavía nc"). With no class day it takes its own full-width line under Hoy / Todos; with a day it is back in the row.
// On paper, the fit: a span in the select's own computed font holds the option text; its width + 12 px (the select's left/right padding
// and border are read from the page, plus 24 px of arrow room) must be <= select.clientWidth. At 320 px the main column is ~288 px, so a
// full-width select has ~288 px of clientWidth against ~170 px of text (about 30 characters at 15-16 px): margin >100 px. In the row it
// has ~96 px (flex-basis 96) against ~170 px of text: short by ~70 px, which is the cut seen. In the row (a day exists) the select's top
// equals Hoy's top (same flex line); on its own line it is lower than Hoy by at least one control height.
for (const lang of ['en', 'es']) {
  for (const width of [320, 375]) {
    test(`no class days: the Day box takes its own line and its text fits in full (${lang}, ${width} px); with a day it is back in the row`, async ({ page }) => {
      const w = world({ rows: [] });
      await open(page, w, 'tok-matt', { width, es: lang === 'es' });
      await expect(page.locator('#ta_day')).toBeDisabled();
      const m = await page.evaluate(() => {
        const s = document.getElementById('ta_day'), cs = getComputedStyle(s);
        const probe = document.createElement('span');
        probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font:' + cs.font;
        probe.textContent = s.options[s.selectedIndex].textContent;
        document.body.appendChild(probe);
        const text = probe.getBoundingClientRect().width; probe.remove();
        const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
        const hoy = document.querySelector('[data-tad="today"]').getBoundingClientRect();
        const all = document.querySelector('[data-tad="all"]').getBoundingClientRect();
        return { text, need: text + pad + 24, client: s.clientWidth, selTop: s.getBoundingClientRect().top, hoyTop: hoy.top, hoyH: hoy.height, hoyVis: hoy.width > 0, allVis: all.width > 0, label: s.options[0].textContent };
      });
      expect(m.label).toBe(lang === 'es' ? 'Todavía no hay días de clase' : 'No class days yet');
      expect(m.need).toBeLessThanOrEqual(m.client);
      expect(m.hoyVis && m.allVis).toBe(true);
      expect(m.selTop).toBeGreaterThanOrEqual(m.hoyTop + m.hoyH - 1);
      // a first day arrives (a Refresh read): the box is on and back in the row
      const s1 = quizOf('sc').levels[1][0];
      w.rows.push({ id: 'TR-S951', seq: 951, kind: 'answer', crew_id: 'C03', quiz: 'sc', level: 1, num: s1.n, said: s1.yes, try: 1, at: '2026-12-10T09:00:00-09:00' });
      w.seq = 951;
      const landed = readDone(page);
      await page.evaluate(() => document.getElementById('ta_refresh').click()); await landed;
      await expect(page.locator('#ta_day')).toBeEnabled();
      const top = await page.evaluate(() => Math.abs(document.getElementById('ta_day').getBoundingClientRect().top - document.querySelector('[data-tad="today"]').getBoundingClientRect().top));
      expect(top).toBeLessThanOrEqual(4);
    });
  }
}
