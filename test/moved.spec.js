// What a phone that has NOT been reopened (shell 98, the code in this repo today) shows when the old server address answers
// "moved" (12/4/26, the server move). On switch day the old Apps Script project is replaced by a stub that answers every call
// the same way (snow-app-script move/old-stub/Code.js):
//   every POST: { ok: false, code: 'moved', version: 'moved-1', action: <the request's action>, reason: MOVED_REASON }
//   GET:        { ok: false, code: 'moved', version: 'moved-1', reason: MOVED_REASON }   (no `action` key; never ok:true)
// MOVED_REASON is one bilingual string, sent as it is to every phone, Spanish or not.
// This file changes no app file: it pins what today's phones do with that reply, which the move's design relies on.
//
// Worked on paper. The reply's version is moved-1, never the label this phone expects, so the "wrong action" guard in
// lib/api.js (which only judges a reply of the expected version) does not fire, versionMismatch is true, and code is 'moved',
// which is not 'network': a read is not retried (SnowApi.read retries only code 'network') and a write is never re-sent.
const { test, expect } = require('./no-real-weather.js');
const path = require('path');
const url = require('url');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const { isSnow, EXPECTED_BACKEND } = require('./snow-url.js');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');
const LIVE = EXPECTED_BACKEND; // read from lib/config.js: the label this phone expects, which the fake answers before the switch
const MOVED_REASON = 'Shovel Command moved: close it all the way and open it again. / Shovel Command cambió de servidor. Ciérrala por completo y ábrela otra vez.';
const STUB_GET = { ok: false, code: 'moved', version: 'moved-1', reason: MOVED_REASON };
const stub = (body) => ({ ok: false, code: 'moved', version: 'moved-1', action: body.action || '', reason: MOVED_REASON });

const START = { id: 'ST-1', seq: 1, kind: 'start', storm_id: 'ST-1', at: '2026-10-03T06:00:00.000-08:00', by_name: 'Matthew' };
const world = () => ({
  routes: [{ id: 'R1', name: 'N1', rev: 1, site_ids: ['S1'] }],
  sites: [{ id: 'S1', name: 'Birch Clinic', rev: 1 }],
  zones: [{ id: 'Z1', site_id: 'S1', name: 'Front walk', type: 'sidewalk', ring: [[-149.9, 61.2], [-149.8999, 61.2], [-149.8999, 61.2001], [-149.9, 61.2001]], rev: 1 }],
  storms: [START],
  // A row the Storm tab has drawn before the switch.
  log: [{ id: 'L-1', seq: 1, storm_id: 'ST-1', shift_id: 'night-2026-10-02', site_id: 'S1', zone_id: 'Z1', state: 'cleared', note: '', by_key: 'C01',
    by_name: 'Alex Test', by_profile: 'P1', at: '2026-10-03T06:30:00.000-08:00', off_route: false, snowing_warned: false, undoes: null, batch: null }],
});

// The fake: answers like the live server (the label this phone expects) until `sw.moved` flips, then every POST answers the stub's exact reply.
function fakeSnow(w, sw) {
  return (body) => {
    if (sw.moved) return sw.hiccup ? STUB_GET : stub(body);
    const v = { version: LIVE, action: body.action };
    if (body.token !== 'tok-matt') return { ok: false, code: 'signin', reason: 'Session expired. Sign in again.', ...v };
    if (body.action === 'bootstrap') {
      return { ok: true, me: { name: 'Matthew', role: 'admin', crew_id: null }, sites: w.sites, routes: w.routes, zones: w.zones, crew: [], post: null,
        moves: [], callouts: [], gear: [], points: {}, ...v };
    }
    if (body.action === 'getShiftLog') {
      const out = { ok: true, cursor: { posts: 0 }, reset: { posts: false }, posts: [], ...v };
      [['log', w.log], ['storms', w.storms], ['visits', []], ['trucks', []], ['sheets', []]].forEach(([t, rows]) => {
        const cur = Math.max(0, Math.floor(Number((body.cursor || {})[t]) || 0));
        out[t] = rows.slice(cur); out.cursor[t] = rows.length; out.reset[t] = false;
      });
      return out;
    }
    if (body.action === 'getPost') return { ok: true, post: null, ...v };
    if (body.action === 'getZones') return { ok: true, zones: w.zones, ...v };
    return { ok: false, code: 'error', reason: 'not in the fake: ' + body.action, ...v };
  };
}

// Opens the app signed in as Matt. sw.moved true from the start = a phone opened after the switch. The page clock is installed
// so a timing test can pause it; it runs unless the test pauses it. Returns every call the page made (`calls`, in order).
async function openApp(page, w, sw, { lang, clock } = {}) {
  const calls = [];
  const fake = fakeSnow(w, sw);
  if (clock) await page.clock.install({ time: clock });
  await page.route(isSnow, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push({ body, moved: !!sw.moved });
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(fake(body)) });
  });
  await page.route(isInv, (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ profiles: [] }) }));
  await page.addInitScript((l) => { localStorage.setItem('titan-snow-token', 'tok-matt'); if (l) localStorage.setItem('snow-lang', l); }, lang || '');
  await page.goto(PAGE);
  return calls;
}
const count = (calls, action) => calls.filter((c) => c.body.action === action).length;
const walkRow = (page, key) => page.locator('[data-walkrow="' + key + '"]');
const walkBtn = (page, key, state) => page.locator('[data-walk="' + key + '"][data-state="' + state + '"]');
// The Storm tab's route view, the way Matt opens it: tab, then the route.
async function toRoute(page) {
  await page.click('nav [data-tab="storm"]');
  await page.locator('[data-openroute="R1"]').click();
  await expect(page.locator('#liveBack')).toBeVisible();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared · Alex Test');
}

test('moved: an app opened after the switch shows the moved line in the "Couldn\'t reach the server" card', async ({ page }) => {
  const calls = await openApp(page, world(), { moved: true });
  await expect(page.locator('#retry')).toBeVisible();
  await expect(page.locator('main h2')).toHaveText("Couldn't reach the server");
  await expect(page.locator('main p.muted')).toHaveText(MOVED_REASON);
  await expect(page.locator('#retry')).toHaveText('Try again');
  // an answered refusal is not a lost call: the load asked once, not three times
  expect(count(calls, 'bootstrap')).toBe(1);
});

test('moved: the version banner shows', async ({ page }) => {
  await openApp(page, world(), { moved: true });
  await expect(page.locator('#retry')).toBeVisible();
  // toContainText passes on a hidden banner: it must be on screen
  await expect(page.locator('#verwarn')).toBeVisible();
  await expect(page.locator('#verwarn')).toContainText('Backend out of date');
});

test('moved: a tap after the switch says "Not saved: " + the moved line', async ({ page }) => {
  const sw = { moved: false };
  const calls = await openApp(page, world(), sw);
  await toRoute(page);
  sw.moved = true;
  await walkBtn(page, 'S1|Z1', 'treated').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Not saved: ' + MOVED_REASON);
  // nothing is shown as done by this tap, and the write went out once, never re-sent by itself
  await expect(walkRow(page, 'S1|Z1')).not.toContainText('Treated · Matthew');
  expect(count(calls, 'tapZone')).toBe(1);
  await expect(page.locator('[data-retry="S1|Z1"]')).toBeVisible();
});

test("moved: a POST handed the stub's GET reply (Google's redirect hiccup) says Not saved, never saved", async ({ page }) => {
  // On paper: the reply is STUB_GET, with no `action`. Its version is moved-1, not the label this phone expects, so api.js's wrong-action guard
  // (which judges only a reply of the expected version) lets it through as it is. Its ok is false and its code is 'moved', so the
  // tap is not saved and the row shows "Not saved: " + the reason. Were the GET body { ok: true, version: 'moved-1' } instead,
  // ok:true would count as saved.
  const sw = { moved: false, hiccup: true };
  const calls = await openApp(page, world(), sw);
  await toRoute(page);
  sw.moved = true;
  await walkBtn(page, 'S1|Z1', 'treated').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Not saved: ' + MOVED_REASON);
  await expect(walkRow(page, 'S1|Z1')).not.toContainText('Treated · Matthew');
  await expect(page.locator('[data-retry="S1|Z1"]')).toBeVisible();
  expect(count(calls, 'tapZone')).toBe(1);
});

test('moved: Retry gets the moved line again, and the fake records each tap\'s write attempt once per press', async ({ page }) => {
  const sw = { moved: false };
  const calls = await openApp(page, world(), sw);
  await toRoute(page);
  sw.moved = true;
  await walkBtn(page, 'S1|Z1', 'treated').click();
  await expect(page.locator('[data-retry="S1|Z1"]')).toBeVisible();
  expect(count(calls, 'tapZone')).toBe(1);
  for (const pressed of [2, 3]) {
    await page.click('[data-retry="S1|Z1"]');
    await expect.poll(() => count(calls, 'tapZone')).toBe(pressed);
    // the same moved line again, and the Retry is back for the next press
    await expect(walkRow(page, 'S1|Z1')).toContainText('Not saved: ' + MOVED_REASON);
    await expect(page.locator('[data-retry="S1|Z1"]')).toBeVisible();
  }
  // each press was one write attempt, the same tap each time, every one answered after the switch
  const taps = calls.filter((c) => c.body.action === 'tapZone');
  expect(taps.map((c) => c.moved)).toEqual([true, true, true]);
  taps.forEach((c) => expect(c.body).toMatchObject({ site_id: 'S1', zone_id: 'Z1', state: 'treated', note: '' }));
});

test('moved: a Storm-tab poll after the switch keeps the rows already drawn, says nothing, and asks no faster than the 20 s tick', async ({ page }) => {
  const sw = { moved: false };
  const calls = await openApp(page, world(), sw, { clock: new Date('2026-12-04T03:00:00-09:00') });
  await toRoute(page);
  // From here the page's clock moves only when this test moves it (a running clock let real seconds leak into the gaps).
  await page.clock.pauseAt(new Date('2026-12-04T03:05:00-09:00'));
  sw.moved = true;
  const base = count(calls, 'getShiftLog');
  // 19 s: the next tick (20 s) has not come, nothing asked
  await page.clock.runFor(19000);
  await page.waitForTimeout(300);
  expect(count(calls, 'getShiftLog')).toBe(base);
  // the 20 s tick: ONE poll, answered "moved". An answered refusal is not a network failure, so no quiet retry follows it.
  await page.clock.runFor(1500);
  await expect.poll(() => count(calls, 'getShiftLog')).toBe(base + 1);
  await page.clock.runFor(10000);
  await page.waitForTimeout(300);
  expect(count(calls, 'getShiftLog')).toBe(base + 1);
  // the next tick: one more
  await page.clock.runFor(10000);
  await expect.poll(() => count(calls, 'getShiftLog')).toBe(base + 2);
  calls.filter((c) => c.body.action === 'getShiftLog').slice(-2).forEach((c) => expect(c.moved).toBe(true));
  // The rows already drawn stay. Once the screen has loaded, a failed poll is silent (the next tick asks again): no line, no wipe.
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared · Alex Test');
  await expect(page.locator('#liveBack')).toBeVisible();
  // says nothing: no unreachable line, no banner text, no error in the Storm tab
  await expect(page.locator('body')).not.toContainText("Can't reach the server");
  await expect(page.locator('body')).not.toContainText('Not saved');
  await expect(page.locator('[role="alert"]')).toHaveCount(0);
});

test('moved: a Storm tab that has not loaded yet says it is trying again, and asks no faster than the tick', async ({ page }) => {
  // The other half of a poll that is answered "moved": a phone whose first Storm read comes after the switch has nothing drawn
  // yet, so it says so (headText's unreachable line) instead of staying on "Checking for a storm…".
  const sw = { moved: false };
  const w = world();
  const calls = await openApp(page, w, sw, { clock: new Date('2026-12-04T03:00:00-09:00') });
  await expect(page.locator('nav [data-tab="storm"]')).toBeVisible();
  await page.clock.pauseAt(new Date('2026-12-04T03:05:00-09:00'));
  sw.moved = true;
  await page.click('nav [data-tab="storm"]');
  await expect.poll(() => count(calls, 'getShiftLog')).toBe(1);
  await expect(page.locator('main')).toContainText("Can't reach the server. Trying again.");
  await page.clock.runFor(19000);
  await page.waitForTimeout(300);
  expect(count(calls, 'getShiftLog')).toBe(1);
  await page.clock.runFor(1500);
  await expect.poll(() => count(calls, 'getShiftLog')).toBe(2);
});

test('moved: a Spanish phone shows the moved line as sent', async ({ page }) => {
  await openApp(page, world(), { moved: true }, { lang: 'es' });
  await expect(page.locator('#retry')).toBeVisible();
  // the card's own words are Spanish (a row in lib/es.js); the server's reason is not translated, it is already both languages
  await expect(page.locator('main h2')).toHaveText('No se pudo conectar con el servidor');
  await expect(page.locator('main p.muted')).toHaveText(MOVED_REASON);
});
