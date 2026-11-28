// Restore a crew card (restoreCrew, 11/27/26), on the phone, on the real page over file://.
//
// Matt 11/27/26: "I need to unarchive Chad Lowry", and the app had no way back (it was done by hand in the Crew tab).
// Matt's Roster (Crew, then Roster on the switch) now ends with a closed "Archived (n)" list shaped like the Sites and Routes
// ones (test/restore.spec.js): one line per archived card, A to Z, its phone beside the name, a waiting card marked
// "Waiting to be added", and a Restore button. A tap sends { action: restoreCrew, id, rev } and nothing else; the server
// answers { ok: true, record } with archived false and the rev moved on. A card comes back as it was: a crew member to the
// Crew grid, a waiting card to "Waiting to be added". A refusal shows the server's own words and leaves the card archived.
//
// The world, worked on paper. Crew (made-up names only):
//   C01 Alex Test    live, rev 1         C03 Jordan Demo  live, rev 1, sign-in 3
//   C21 Chad Lowry   ARCHIVED, rev 5, phone 555-0121
//   C22 Pat Waiting  ARCHIVED, rev 2, a waiting card (pending), phone 555-0122
//   C23 Sam Twice    ARCHIVED, rev 3, sign-in 3 = Jordan's: the server refuses to bring it back (one sign-in, one card)
// The Crew grid: Alex Test, Jordan Demo (2). Archived, A to Z: Chad Lowry, Pat Waiting, Sam Twice (3). The fixture holds them
// in another order (Sam, Pat, Chad, with a live card between), so the list's own sort is what the tests see.
//
// This file has its own small fake of the backend (a spec file exports nothing). It answers like the real server and no
// better: every POST reply carries `action`; Matt's bootstrap carries every card, archived ones too; a stale rev is a
// conflict; a card that is not archived, or not there, is `invalid`; a card whose sign-in a live card holds is `invalid`
// in saveCrew's words.
const { test, expect } = require('./no-real-weather.js');
const { toScreen } = require('./crewtab.js'); // the admins' Crew tab: Crew, then the switch (bottom tabs, 11/25/26)
const path = require('path');
const url = require('url');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const isSnow = (u) => u.href.includes('AKfycbwc7dcfmJFa1TAspzBZVprJRwBNvCP6q2bqOH5uoS_hU6ScZOnr9Kn');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');
const VERSION = 'stormcontrols-1'; // lib/config.js EXPECTED_BACKEND
const STALE = 'Someone changed this since you opened it. Reload and try again.';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PROFILES = [{ id: 1, name: 'Matthew', status: 'approved', hasPin: true }];

const person = (id, name, extra) => ({ id, name, rev: 1, phone: '', is_lead: false, photo_thumb: null, ...extra });
const world = () => ({
  crew: [
    person('C01', 'Alex Test', { phone: '555-0101', profile_id: '2' }),
    person('C23', 'Sam Twice', { rev: 3, archived: true, phone: '555-0123', profile_id: '3' }),
    person('C22', 'Pat Waiting', { rev: 2, archived: true, pending: true, phone: '555-0122', photo_thumb: PNG, profile_id: '5' }),
    person('C03', 'Jordan Demo', { phone: '555-0103', profile_id: '3' }),
    person('C21', 'Chad Lowry', { rev: 5, archived: true, phone: '555-0121', photo_thumb: PNG, profile_id: '4' }),
  ],
  sites: [], routes: [], zones: [], moves: [],
});

function fakeSnow(state) {
  return (body) => {
    const v = { version: VERSION, action: body.action };
    if (body.token !== 'tok-matt') return { ok: false, code: 'signin', reason: 'Session expired. Sign in again.', ...v };
    const me = { name: 'Matthew', role: 'admin', crew_id: null };
    if (body.action === 'bootstrap') {
      return { ok: true, me, sites: state.sites, routes: state.routes, zones: state.zones, crew: state.crew, post: null, moves: state.moves, callouts: [], gear: [], ...v };
    }
    if (body.action === 'getCrew') return { ok: true, crew: state.crew, ...v };
    if (body.action === 'getPost') return { ok: true, post: null, ...v };
    if (body.action === 'restoreCrew') {
      const cur = state.crew.find((x) => x.id === body.id);
      if (!cur) return { ok: false, code: 'invalid', reason: 'Nothing to restore.', ...v };
      if (cur.rev !== body.rev) return { ok: false, code: 'conflict', reason: STALE, ...v };
      if (cur.archived !== true) return { ok: false, code: 'invalid', reason: 'That one is not archived.', ...v };
      const twin = cur.profile_id && state.crew.find((x) => x.id !== cur.id && x.archived !== true && x.profile_id === cur.profile_id);
      if (twin) return { ok: false, code: 'invalid', reason: 'That sign-in is already on the roster as ' + twin.name, ...v };
      const rec = { ...cur, archived: false, rev: cur.rev + 1 };
      state.crew = state.crew.map((x) => (x.id === rec.id ? rec : x));
      return { ok: true, record: rec, ...v };
    }
    return { ok: false, code: 'error', reason: 'not in the crew restore fake: ' + body.action, ...v };
  };
}

// The page, signed in as Matt, on his Roster. o.holdIf(body): that call waits in calls.waiting until calls.release().
// o.lang: 'es' for a phone set to Spanish. o.width: the viewport width.
async function openRoster(page, state, o = {}) {
  const calls = [];
  calls.errors = [];
  calls.waiting = [];
  calls.release = () => calls.waiting.shift()();
  page.on('pageerror', (e) => calls.errors.push(String(e)));
  await page.setViewportSize({ width: o.width || 400, height: 800 });
  const fake = fakeSnow(state);
  await page.route(isSnow, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push({ body });
    const text = JSON.stringify(fake(body));
    if (o.holdIf && o.holdIf(body)) await new Promise((go) => calls.waiting.push(go));
    await route.fulfill({ contentType: 'application/json', body: text });
  });
  await page.route(isInv, (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ profiles: PROFILES }) }));
  await page.addInitScript((lang) => {
    localStorage.setItem('titan-snow-token', 'tok-matt');
    if (lang) localStorage.setItem('snow-lang', lang);
  }, o.lang || null);
  await page.goto(PAGE);
  await toScreen(page, 'roster');
  await expect(page.locator('#addWorker')).toBeVisible();
  return calls;
}
const callsOf = (calls, action) => calls.filter((c) => c.body.action === action);
const gridNames = (page) => page.locator('#roster_list .tile .tile-name').allInnerTexts();
const archNames = (page) => page.locator('#archivedCrew .archlist li [data-no-es]:first-child').allInnerTexts();
const isOpen = (page) => page.locator('#archivedCrew').evaluate((el) => el.open);

test('Matt\'s Roster ends with Archived (3), closed, A to Z; Restore sends exactly the id and rev, and Chad is on the crew again', async ({ page }) => {
  const state = world();
  const calls = await openRoster(page, state);
  // The grid has the live cards only; the Archived list is the last thing on the screen, under the grid, and closed.
  expect(await gridNames(page)).toEqual(['Alex Test', 'Jordan Demo']);
  await expect(page.locator('#roster_list .grp-count')).toHaveText('2');
  await expect(page.locator('#archivedCrew summary')).toHaveText('Archived (3)');
  expect(await isOpen(page)).toBe(false);
  const kids = await page.evaluate(() => Array.from(document.querySelector('#main').children).map((e) => e.id || e.tagName));
  expect(kids.indexOf('archivedCrew')).toBe(kids.length - 1);
  expect(kids.indexOf('roster_list')).toBeLessThan(kids.indexOf('archivedCrew'));

  await page.click('#archivedCrew summary');
  expect(await archNames(page)).toEqual(['Chad Lowry', 'Pat Waiting', 'Sam Twice']);
  const chadRow = page.locator('#archivedCrew li', { has: page.locator('[data-restore="crew:C21"]') });
  await expect(chadRow).toContainText('555-0121');
  await expect(chadRow).not.toContainText('Waiting to be added');
  await expect(page.locator('#archivedCrew li', { has: page.locator('[data-restore="crew:C22"]') })).toContainText('Waiting to be added');

  await page.click('#archivedCrew [data-restore="crew:C21"]');
  // Chad joins the grid in name order, and the Crew bar counts him.
  await expect.poll(() => gridNames(page)).toEqual(['Alex Test', 'Chad Lowry', 'Jordan Demo']);
  await expect(page.locator('#roster_list .grp-count')).toHaveText('3');
  await expect(page.locator('#roster_list .tile[data-open="C21"]')).toBeVisible();
  await expect(page.locator('#toast')).toHaveText('Restored');
  // The other two are still archived, and the list stayed open through the redraw, as he left it.
  await expect(page.locator('#archivedCrew summary')).toHaveText('Archived (2)');
  expect(await isOpen(page)).toBe(true);
  expect(await archNames(page)).toEqual(['Pat Waiting', 'Sam Twice']);
  expect(callsOf(calls, 'restoreCrew').map((c) => c.body)).toEqual([{ action: 'restoreCrew', id: 'C21', rev: 5, token: 'tok-matt' }]);
  expect(state.crew.find((c) => c.id === 'C21')).toMatchObject({ archived: false, rev: 6 });
  expect(calls.errors).toEqual([]);
});

test('a waiting card comes back to "Waiting to be added", never to the crew grid', async ({ page }) => {
  const state = world();
  const calls = await openRoster(page, state);
  await expect(page.locator('#waitadd')).toHaveCount(0);           // nobody waits before the restore
  await page.click('#archivedCrew summary');
  await page.click('#archivedCrew [data-restore="crew:C22"]');
  await expect(page.locator('#waitadd h2')).toHaveText('Waiting to be added (1)');
  await expect(page.locator('#waitadd')).toContainText('Pat Waiting');
  await expect(page.locator('#waitadd [data-addcrew="C22"]')).toBeVisible();   // Matt's Add to crew, the way onto the crew
  expect(await gridNames(page)).toEqual(['Alex Test', 'Jordan Demo']);
  await expect(page.locator('#archivedCrew summary')).toHaveText('Archived (2)');
  expect(callsOf(calls, 'restoreCrew').map((c) => c.body)).toEqual([{ action: 'restoreCrew', id: 'C22', rev: 2, token: 'tok-matt' }]);
  expect(calls.errors).toEqual([]);
});

test('every Restore button is off while a restore is on the way, and the request goes once', async ({ page }) => {
  const calls = await openRoster(page, world(), { holdIf: (b) => b.action === 'restoreCrew' });
  await page.click('#archivedCrew summary');
  const btn = page.locator('#archivedCrew [data-restore="crew:C21"]');
  await btn.click();
  await expect(btn).toBeDisabled();
  await expect(page.locator('#archivedCrew [data-restore="crew:C22"]')).toBeDisabled();
  await btn.click({ force: true }).catch(() => {}); // a second tap on a disabled button goes nowhere
  expect(calls.waiting).toHaveLength(1);
  calls.release();
  await expect(page.locator('#archivedCrew summary')).toHaveText('Archived (2)');
  expect(callsOf(calls, 'restoreCrew')).toHaveLength(1);
});

test('a refusal shows the server\'s own words, and the card stays under Archived with its button back', async ({ page }) => {
  const calls = await openRoster(page, world());
  await page.click('#archivedCrew summary');
  const btn = page.locator('#archivedCrew [data-restore="crew:C23"]');
  await btn.click();
  await expect(page.locator('#toast')).toHaveText('That sign-in is already on the roster as Jordan Demo');
  await expect(page.locator('#archivedCrew summary')).toHaveText('Archived (3)');
  await expect(btn).toBeEnabled();
  expect(await gridNames(page)).toEqual(['Alex Test', 'Jordan Demo']);
  expect(calls.errors).toEqual([]);
});

test('a stale rev is a conflict: the phone reads the newest copy, and the retry carries the new rev', async ({ page }) => {
  const state = world();
  const calls = await openRoster(page, state);
  state.crew.find((c) => c.id === 'C21').rev = 7;                  // someone saved the card since this phone read it
  await page.click('#archivedCrew summary');
  await page.click('#archivedCrew [data-restore="crew:C21"]');
  await expect(page.locator('#toast')).toHaveText(STALE);
  await expect.poll(() => callsOf(calls, 'bootstrap').length).toBe(2);
  await expect(page.locator('#archivedCrew summary')).toHaveText('Archived (3)');
  expect(await isOpen(page)).toBe(true);
  await page.click('#archivedCrew [data-restore="crew:C21"]');
  await expect.poll(() => gridNames(page)).toEqual(['Alex Test', 'Chad Lowry', 'Jordan Demo']);
  expect(callsOf(calls, 'restoreCrew').map((c) => c.body.rev)).toEqual([5, 7]);
});

test('nothing archived, no Archived list on the Roster', async ({ page }) => {
  const live = world();
  live.crew = live.crew.filter((c) => !c.archived);
  await openRoster(page, live);
  expect(await gridNames(page)).toEqual(['Alex Test', 'Jordan Demo']);
  await expect(page.locator('#archivedCrew')).toHaveCount(0);
  await expect(page.locator('#main')).not.toContainText('Archived');
});

test('everyone archived: "No crew yet." and the Archived list under it, so the way back is still there', async ({ page }) => {
  const gone = world();
  gone.crew = gone.crew.map((c) => ({ ...c, archived: true }));
  await openRoster(page, gone);
  await expect(page.locator('#main')).toContainText('No crew yet.');
  await expect(page.locator('#archivedCrew summary')).toHaveText('Archived (5)');
});

test('a search narrows the grid only: an archived card is never a search result, and the Archived list stays under it', async ({ page }) => {
  await openRoster(page, world());
  await page.fill('#roster_q', 'chad');
  await expect(page.locator('#roster_list')).toContainText('No one matches');
  await expect(page.locator('#archivedCrew summary')).toHaveText('Archived (3)');
  await page.click('#archivedCrew summary');
  expect(await archNames(page)).toEqual(['Chad Lowry', 'Pat Waiting', 'Sam Twice']);
});

test('Spanish: the list and its button read Spanish, the names stay as typed', async ({ page }) => {
  await openRoster(page, world(), { lang: 'es' });
  await expect(page.locator('#archivedCrew summary')).toHaveText('Archivados (3)');
  await page.click('#archivedCrew summary');
  await expect(page.locator('#archivedCrew [data-restore="crew:C21"]')).toHaveText('Restaurar');
  await expect(page.locator('#archivedCrew li', { has: page.locator('[data-restore="crew:C22"]') })).toContainText('Esperando que lo agreguen');
  expect(await archNames(page)).toEqual(['Chad Lowry', 'Pat Waiting', 'Sam Twice']);
});

test('at 320 px every archived line fits: no sideways scroll, each Restore button whole on the screen', async ({ page }) => {
  const state = world();
  state.crew.find((c) => c.id === 'C21').name = 'Christopher Alexander Lowry-Montgomery';
  await openRoster(page, state, { width: 320 });
  await page.click('#archivedCrew summary');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  for (const id of ['C21', 'C22', 'C23']) {
    const box = await page.locator('#archivedCrew [data-restore="crew:' + id + '"]').boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  }
});
