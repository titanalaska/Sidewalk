// Crew training, the trainers' roll call (Task 4, 12/11/26): the bar "Roll call · Here today: N of M", the roll call view (names only,
// A-Z, letter rows, search, one Here box each), the list showing only the people Here, Tick tonight's Board, Waiting to be added.
// NOT RUN when written (a heavy-run ban was in force that night): every expected value below is worked out on paper, to be run red on
// the old code and green on this in the morning browser slot.
//
// The fixture, worked on paper:
//   61 made-up people P01..P61 (i = 0..60): the name is the letter (65 + i mod 26) + "test Person " + the two-digit number, so P01 is
//   "Atest Person 01", P27 "Atest Person 27", P53 "Atest Person 53", P26 "Ztest Person 26", P52 "Ztest Person 52". All 26 letters
//   appear (61 > 26), so 26 letter rows show (61 is more than 12). Not listed: C04 (the dispatcher card, staff), C23 (Matt's own card,
//   staff), W1 and W2 (two cards still waiting for Add to crew). Listed total M = 61.
//   Tonight's Board (shift night-2026-12-12; the phone's clock is 12/12 10:00 Anchorage, so the oldest shift on offer is day-2026-12-12):
//   route R1 lead P01, members P02..P08, C04; route R2 lead P09, members P10..P14, C23, W1. Listed people on it: P01..P14 = 14.
//   A stale post: shift night-2026-12-10 (older than the day shift of 12/12).
const { test, expect } = require('./no-real-weather.js');
const { toScreen } = require('./crewtab.js');
const path = require('path');
const url = require('url');
const { world, snowFake } = require('./training-fake.js');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const { isSnow } = require('./snow-url.js');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');
const CLOCK = '2026-12-12T10:00:00-09:00';

test.use({ timezoneId: 'America/Anchorage' });

const pad2 = (n) => (n < 10 ? '0' : '') + n;
const P = (n) => 'P' + pad2(n);
function crewOf() {
  const out = [];
  for (let i = 0; i < 61; i++) out.push({ id: P(i + 1), name: String.fromCharCode(65 + (i % 26)) + 'test Person ' + pad2(i + 1), rev: 1, phone: '', is_lead: false, photo_thumb: null });
  out.push({ id: 'C04', name: 'Dana Park', rev: 1, phone: '', is_lead: false, photo_thumb: null, dispatch: true });
  out.push({ id: 'C23', name: 'Mira Holt', rev: 1, phone: '', is_lead: false, photo_thumb: null, profile_id: 'P-admin' });
  out.push({ id: 'W1', name: 'Wait Onetest', rev: 1, phone: '', is_lead: false, photo_thumb: null, pending: true });
  out.push({ id: 'W2', name: 'Wait Twotest', rev: 1, phone: '', is_lead: false, photo_thumb: null, pending: true });
  return out;
}
const FRESH = { shift: 'night-2026-12-12', routes: [
  { lead: 'P01', members: ['P02', 'P03', 'P04', 'P05', 'P06', 'P07', 'P08', 'C04'] },
  { lead: 'P09', members: ['P10', 'P11', 'P12', 'P13', 'P14', 'C23', 'W1'] }] };
const STALE = { ...FRESH, shift: 'night-2026-12-10' };
let seq = 0;
const hereRow = (id, day) => { seq++; return { id: 'TR-H' + seq, seq, kind: 'check', crew_id: id, item: 'here', on: true, at: day + 'T09:00:00-09:00', by_name: 'x' }; };
const mk = (o = {}) => { seq = 0; return world({ rows: o.rows || [], extra: { crew: crewOf(), post: o.post || null, ...(o.extra || {}) } }); };

async function open(page, w, o = {}) {
  await page.setViewportSize({ width: o.width || 320, height: 800 });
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
  return errors;
}
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const trainSent = (w) => w.sent.filter((b) => b.action === 'trainCheck');
const noSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
// the Back stack's steps; the page's first entry has history.state === null = no steps
const steps = (page) => page.evaluate(() => (history.state && history.state.snow) || []);
const names = async (page, sel) => (await page.locator(sel).allInnerTexts()).map(flat);
const sortedNames = () => crewOf().filter((c) => /^P\d\d$/.test(c.id)).map((c) => c.name).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));

test('the bar reads "Roll call · Here today: 0 of 61"; on a picked day "Here 12/9: 8 of 61"', async ({ page }) => {
  // 8 people Here on 12/9 (P01..P08); nobody today. 12/9 is a training day through those rows.
  const w = mk({ rows: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => hereRow(P(n), '2026-12-09')) });
  await open(page, w);
  await expect(page.locator('#ta_roll')).toHaveText('Roll call · Here today: 0 of 61');
  await page.selectOption('#ta_day', '2026-12-09');
  await expect(page.locator('#ta_roll')).toHaveText('Roll call · Here 12/9: 8 of 61');
});

test('roll call: names only, A to Z, letter rows, search, one Here box each; Done and the phone\'s Back both return to the list', async ({ page }) => {
  const w = mk();
  const errors = await open(page, w);
  await page.click('#ta_roll');
  await expect(page.locator('#tr_list [data-tar]')).toHaveCount(61);
  await expect.poll(() => steps(page)).toEqual(['quiz']);   // while roll call is open the Back stack is exactly the quiz step (quizOpen() is true)
  await expect(page.locator('.tr-head h2')).toHaveText('Roll call');
  await expect(page.locator('#tr_list [data-tac], .ta-person, .ta-sum:not(#tr_count)')).toHaveCount(0);   // names only: no chips, no summaries
  expect(await names(page, '#tr_list [data-tar]')).toEqual(sortedNames().map((n) => '○ ' + n));
  await expect(page.locator('#tr_list .grp-letter')).toHaveCount(26);   // 61 people shown is more than 12
  // search: "Ztest" finds P26 and P52 only; two people is not more than 12, so no letter row
  await page.fill('#tr_search', 'Ztest');
  expect(await page.locator('#tr_list [data-tar]').evaluateAll((els) => els.map((e) => e.dataset.tar))).toEqual(['P26', 'P52']);
  await expect(page.locator('#tr_list .grp-letter')).toHaveCount(0);
  // Done returns to the list
  await page.click('#tr_done');
  await expect(page.locator('#tr_list')).toHaveCount(0);
  await expect(page.locator('.ta-person').first()).toBeVisible();
  await expect.poll(() => steps(page)).toEqual([]);
  // the phone's Back does too (one step, like Add sites…)
  await page.click('#ta_roll');
  await expect(page.locator('#tr_list')).toBeVisible();
  await expect.poll(() => steps(page)).toEqual(['quiz']);   // roll call is one Back step
  await page.goBack();
  await expect(page.locator('#tr_list')).toHaveCount(0);
  await expect(page.locator('#ta_roll')).toBeVisible();
  await expect.poll(() => steps(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('a tick in roll call writes the same trainCheck here as the chip', async ({ page }) => {
  const w = mk();
  await open(page, w);
  await page.click('[data-taperson="P06"] [data-tac="here"]');   // the chip: P06 on
  await expect.poll(() => trainSent(w).length).toBe(1);
  const viaChip = trainSent(w)[0];
  expect(viaChip).toMatchObject({ action: 'trainCheck', crew_id: 'P06', item: 'here', on: true });
  await page.click('#ta_roll');
  await page.click('#tr_list [data-tar="P05"]');
  await expect.poll(() => trainSent(w).length).toBe(2);
  const viaRoll = trainSent(w)[1];
  expect(viaRoll).toEqual({ ...viaChip, crew_id: 'P05' });   // the same call, only the person differs
  await expect(page.locator('#tr_list [data-tar="P05"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#tr_count')).toHaveText('Here today: 2 of 61');   // P06 and P05
  // a second tap takes it off: on false
  await page.click('#tr_list [data-tar="P05"]');
  await expect.poll(() => trainSent(w).length).toBe(3);
  expect(trainSent(w)[2]).toMatchObject({ crew_id: 'P05', item: 'here', on: false });
});

test('with anyone Here today the list shows only them, with "Show everyone"; Show everyone then "Show only Here"', async ({ page }) => {
  // P03 (Ctest) and P07 (Gtest) are Here today; A-Z puts P03 first.
  const w = mk({ rows: [hereRow('P03', '2026-12-12'), hereRow('P07', '2026-12-12')] });
  await open(page, w);
  expect(await page.locator('[data-taperson]').evaluateAll((els) => els.map((e) => e.dataset.taperson))).toEqual(['P03', 'P07']);
  await expect(page.locator('#ta_showall')).toHaveText('Show everyone');
  await page.click('#ta_showall');
  await expect(page.locator('[data-taperson]')).toHaveCount(61);
  await expect(page.locator('#ta_showall')).toHaveText('Show only Here');
  await page.click('#ta_showall');
  await expect(page.locator('[data-taperson]')).toHaveCount(2);
  await expect(page.locator('#ta_showall')).toHaveText('Show everyone');
});

test('with nobody Here the list shows everyone and no button', async ({ page }) => {
  const w = mk();
  await open(page, w);
  await expect(page.locator('[data-taperson]')).toHaveCount(61);
  await expect(page.locator('#ta_showall')).toHaveCount(0);
});

test('Tick tonight\'s Board (N): hidden with no post, hidden for a stale post, N counts only people on the training list', async ({ page, browser }) => {
  // no post
  const w0 = mk();
  await open(page, w0);
  await page.click('#ta_roll');
  await expect.poll(() => w0.postCalls).toBe(1);   // the one read on opening
  await expect(page.locator('#tr_board')).toHaveCount(0);
  // a stale post
  const ctx2 = await browser.newContext({ timezoneId: 'America/Anchorage' });
  const p2 = await ctx2.newPage();
  const w1 = mk({ post: STALE });
  await open(p2, w1);
  await p2.click('#ta_roll');
  await expect.poll(() => w1.postCalls).toBe(1);
  await expect(p2.locator('#tr_board')).toHaveCount(0);
  // a fresh post: P01..P14 are listed; the dispatcher card, Matt's own card and the waiting card W1 are not counted
  const ctx3 = await browser.newContext({ timezoneId: 'America/Anchorage' });
  const p3 = await ctx3.newPage();
  const w2 = mk({ post: FRESH });
  await open(p3, w2);
  await p3.click('#ta_roll');
  await expect(p3.locator('#tr_board')).toHaveText("Tick tonight's Board (14)");
  await ctx2.close(); await ctx3.close();   // the extra contexts the test opened
});

test('the Board tick writes one call at a time with "Ticking N of 12…", skips anyone already Here, and ends "Ticked 12."', async ({ page }) => {
  // P02 and P03 are already Here: 14 on the Board, 12 to tick. The fake sits 300 ms on each call, so two calls at once would overlap, and the 12 calls take ~3.6 s: the
  // transient "Ticking N of 12…" is on screen for seconds, long enough for Playwright to see it (at 60 ms the whole run was ~0.7 s).
  const w = mk({ post: FRESH, rows: [hereRow('P02', '2026-12-12'), hereRow('P03', '2026-12-12')], extra: { holdAdminMs: 300 } });
  await open(page, w);
  await page.click('#ta_roll');
  await expect(page.locator('#tr_board')).toHaveText("Tick tonight's Board (14)");
  await page.click('#tr_board');
  await expect(page.locator('#tr_tick')).toHaveText(/^Ticking \d+ of 12…$/);   // "of 12": the two already Here are not counted
  await expect(page.locator('#tr_tick')).toHaveText('Ticked 12.', { timeout: 10000 });
  // Board order (lead, then members, route by route), the two already Here skipped, staff and the waiting card never sent
  expect(trainSent(w).map((b) => b.crew_id)).toEqual(['P01', 'P04', 'P05', 'P06', 'P07', 'P08', 'P09', 'P10', 'P11', 'P12', 'P13', 'P14']);
  expect(trainSent(w).every((b) => b.item === 'here' && b.on === true)).toBe(true);
  expect(w.maxInflight).toBe(1);   // one at a time
  await expect(page.locator('#tr_count')).toHaveText('Here today: 14 of 61');
});

test('a refused call in the Board tick ends "Ticked 11. 1 didn\'t go through: tap them by hand."', async ({ page }) => {
  // P02 and P03 already Here -> 12 to tick; the first call is refused (refuseNext), the other 11 land.
  const w = mk({ post: FRESH, rows: [hereRow('P02', '2026-12-12'), hereRow('P03', '2026-12-12')], extra: { refuseNext: 'Not now' } });
  await open(page, w);
  await page.click('#ta_roll');
  await page.click('#tr_board');
  await expect(page.locator('#tr_tick')).toHaveText("Ticked 11. 1 didn't go through: tap them by hand.", { timeout: 10000 });
  expect(trainSent(w)).toHaveLength(12);   // every one was tried, in order
  await expect(page.locator('#tr_list [data-tar="P01"]')).toHaveAttribute('aria-pressed', 'false');   // the refused one stays unticked
});

// I1 (final review 12/11/26): the Board run only sets Here ON, never toggles. On paper: 14 on the Board, none Here, each call held 300 ms
// (so the run takes about 14 x 0.3 = 4.2 s). While the run is on P01 the trainer taps ONE Board person by hand:
//   P14 (a later person, whose hand tap has landed long before the run gets there) -> the run finds P14 already Here and skips it;
//   P02 (the very next person, whose hand tap is still out when the run reaches it) -> the run skips the busy person too.
// Either way: every call the page sent is on:true (the old code toggled P14 OFF and still counted it as ticked), that person is still Here,
// and 14 - 1 = 13 are ticked by the run, so the end line reads "Ticked 13." with no "didn't go through".
for (const who of ['P14', 'P02']) {
  test('the Board tick never unticks: ' + who + ' ticked by hand while the run is part way stays Here and is skipped', async ({ page }) => {
    const w = mk({ post: FRESH, extra: { holdAdminMs: 300 } });
    await open(page, w);
    await page.click('#ta_roll');
    await expect(page.locator('#tr_board')).toHaveText("Tick tonight's Board (14)");
    await page.click('#tr_board');
    await expect(page.locator('#tr_tick')).toHaveText(/^Ticking \d+ of 14…$/);
    await page.click('#tr_list [data-tar="' + who + '"]');   // a hand tick while the run is on
    await expect(page.locator('#tr_tick')).toHaveText('Ticked 13.', { timeout: 15000 });
    const sent = trainSent(w);
    expect(sent.every((b) => b.item === 'here' && b.on === true)).toBe(true);   // nothing ever sent an OFF
    expect(sent.filter((b) => b.crew_id === who)).toHaveLength(1);              // the hand tap only: the run did not call for them
    await expect(page.locator('#tr_list [data-tar="' + who + '"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#tr_count')).toHaveText('Here today: 14 of 61');
  });
}

test('Waiting to be added (2) lists waiting cards; a tap opens that card on the Roster', async ({ page }) => {
  const w = mk();
  await open(page, w);
  await expect(page.locator('#ta_waiting h3')).toHaveText('Waiting to be added (2)');
  expect(await names(page, '.ta-waitrow')).toEqual(['Wait Onetest', 'Wait Twotest']);
  await expect(page.locator('[data-taperson="W1"], [data-taperson="W2"]')).toHaveCount(0);   // never on the training list
  await page.click('[data-tawait="W1"]');
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#dlg')).toContainText('Wait Onetest');
  // and never in the roll call either
  await page.keyboard.press('Escape');
  await page.click('#ta_roll');
  await expect(page.locator('#tr_list [data-tar="W1"], #tr_list [data-tar="W2"]')).toHaveCount(0);
  // the two names show at the END of roll call, after the 61 boxes, outside the searched list
  await expect(page.locator('#ta_waiting h3')).toHaveText('Waiting to be added (2)');
  expect(await names(page, '#ta_waiting .ta-waitrow')).toEqual(['Wait Onetest', 'Wait Twotest']);
  expect(await page.evaluate(() => { const l = document.getElementById('tr_list'), w = document.getElementById('ta_waiting'); return !!(l.compareDocumentPosition(w) & Node.DOCUMENT_POSITION_FOLLOWING) && !l.contains(w); })).toBe(true);
  await page.fill('#tr_search', 'Ztest');   // a search does not hide them
  await expect(page.locator('#ta_waiting .ta-waitrow')).toHaveCount(2);
  // a tap there opens that card (openWorker's dialog)
  await page.click('#ta_waiting [data-tawait="W2"]');
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#dlg')).toContainText('Wait Twotest');
});

test('on a picked past day roll call shows only (boxes disabled, no Board button)', async ({ page }) => {
  const w = mk({ post: FRESH, rows: [1, 2, 3].map((n) => hereRow(P(n), '2026-12-09')) });
  await open(page, w);
  await page.selectOption('#ta_day', '2026-12-09');
  await page.click('#ta_roll');
  await expect(page.locator('#tr_list [data-tar]')).toHaveCount(61);
  await expect(page.locator('#tr_list [data-tar]:not([disabled])')).toHaveCount(0);   // every box disabled
  await expect(page.locator('#tr_count')).toHaveText('Here 12/9: 3 of 61');
  await expect(page.locator('#tr_list [data-tar="P01"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#tr_board')).toHaveCount(0);
  await expect(page.locator('#ta_waiting .ta-waitrow')).toHaveCount(2);   // the waiting block still shows on a past day
  expect(w.postCalls || 0).toBe(0);   // no Board is even asked for
  await page.locator('#tr_list [data-tar="P04"]').click({ force: true });
  await page.waitForTimeout(200);
  expect(trainSent(w)).toEqual([]);
});

test('the roll call fits at 320 px with no sideways scroll', async ({ page }) => {
  const w = mk({ post: FRESH, rows: [hereRow('P03', '2026-12-12')] });
  await open(page, w, { width: 320 });
  expect(await noSideways(page)).toBe(true);   // the list with its bar, Show everyone and Waiting to be added
  await page.click('#ta_roll');
  await expect(page.locator('#tr_board')).toBeVisible();
  expect(await noSideways(page)).toBe(true);
  const over = await page.locator('#tr_list [data-tar], #tr_board').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().right > window.innerWidth + 0.5).length);
  expect(over).toBe(0);
});

test('Spanish: the bar, the roll call, the Board shortcut, Show everyone and the waiting heading', async ({ page }) => {
  const w = mk({ post: FRESH, rows: [hereRow('P03', '2026-12-12')] });
  await open(page, w, { es: true });
  await expect(page.locator('#ta_roll')).toHaveText('Pasar lista · Presentes hoy: 1 de 61');
  await expect(page.locator('#ta_showall')).toHaveText('Mostrar a todos');
  await expect(page.locator('#ta_waiting h3')).toHaveText('Esperando que los agreguen (2)');
  await page.click('#ta_showall');
  await expect(page.locator('#ta_showall')).toHaveText('Mostrar solo a los presentes');
  await page.click('#ta_roll');
  await expect(page.locator('.tr-head h2')).toHaveText('Pasar lista');
  await expect(page.locator('#tr_count')).toHaveText('Presentes hoy: 1 de 61');
  await expect(page.locator('#tr_board')).toHaveText('Marcar el tablero de esta noche (14)');
  await expect(page.locator('#tr_done')).toHaveText('Listo');
});
