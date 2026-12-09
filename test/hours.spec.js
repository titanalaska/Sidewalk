// The Hours page in the admins' Crew switch (crew hours, 12/8/26, shell 107), on the real page over file://.
//
// Matt and the dispatcher see each crew member's BuilderTrend hours for the pay week (Sunday to Saturday). The server's reply:
//   getWeekHours { week? } -> { ok, week, week_end, read_at, stale, signin_ends, people: [{ crew_id, name, linked, h2b, minutes,
//                                on_clock_since, missing_names }], unlinked: [BT names with no card] }
//   a bad week -> { ok: false, code: 'invalid', reason: 'Pick a week' }
//
// The world, worked on paper (made-up names only). This week = Sun 12/6 - Sat 12/12 2026 (12/6/2026 is a Sunday); read Tue 12/8 4:03 PM.
//   C01 Ada Quill   H2B, 600 min  = 10 h        (600 / 60 = 10)
//   C02 Bo Marlow   H2B, 1900 min = 31.7 h      (1900 / 60 = 31.67 -> 31.7), under 32 h = 1920 min
//   C03 Cy Teller   not H2B, 2500 min = 41.7 h  (2500 / 60 = 41.67 -> 41.7), 40+ (>= 2400), on the clock since 12/8 3:00 PM
//   C04 Di Foster   H2B, 2000 min = 33.3 h      (2000 / 60 = 33.33), not under (>= 1920)
//   C05 Eli Nash    no BT match: a card with no hours
//   unlinked (BT names with no card): "H2B - Test Only Person" (never drawn, never kept)
// Groups, fewest minutes first: under = Ada (600), Bo (1900); everyone = Di (2000), Cy (2500); unlinked fold = Eli.
// Last week = this week - 7 days = 12/6 - 7 = 11/29 (November has 30 days: 12/6 - 6 = 11/30, - 7 = 11/29): label "Sun 11/29 - Sat 12/5".
// In last week's reply Ada has 2400 min = 40 h (and "40+", since 2400 >= 2400).
const { test, expect } = require('./no-real-weather.js');
const { toScreen } = require('./crewtab.js');
const path = require('path');
const url = require('url');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const { isSnow } = require('./snow-url.js');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');
const VERSION = 'bthours-1'; // lib/config.js EXPECTED_BACKEND
const PROFILES = [{ id: 1, name: 'Matthew', status: 'approved', hasPin: true }];
const BT_ONLY = 'H2B - Test Only Person';

const WHO = {
  'tok-matt': { name: 'Matthew', role: 'admin', crew_id: null },
  'tok-disp': { name: 'Dee Spatch', role: 'admin', crew_id: 'C09' },
  'tok-crew': { name: 'Jordan Demo', role: 'crew', crew_id: 'C03' },
  'tok-lead': { name: 'Lee Demo', role: 'lead', crew_id: 'C02' },
};
const P = (id, name, minutes, o = {}) => ({ crew_id: id, name, linked: true, h2b: true, minutes, on_clock_since: null, missing_names: [], ...o });
const thisWeek = () => ({
  ok: true, week: '2026-12-06', week_end: '2026-12-12', read_at: '2026-12-08T16:03', stale: false, signin_ends: null,
  people: [
    P('C03', 'Cy Teller', 2500, { h2b: false, on_clock_since: '2026-12-08T15:00' }),
    P('C01', 'Ada Quill', 600),
    P('C05', 'Eli Nash', 0, { linked: false, h2b: false }),
    P('C04', 'Di Foster', 2000),
    P('C02', 'Bo Marlow', 1900),
  ],
  unlinked: [BT_ONLY],
});
const lastWeek = () => ({
  ok: true, week: '2026-11-29', week_end: '2026-12-05', read_at: '2026-12-05T18:00', stale: false, signin_ends: null,
  people: [P('C01', 'Ada Quill', 2400), P('C02', 'Bo Marlow', 2000, { h2b: false })], unlinked: [],
});
const world = () => ({ crew: [{ id: 'C03', name: 'Jordan Demo', rev: 1, phone: '', is_lead: false, photo_thumb: null }], weeks: { '': thisWeek(), '2026-11-29': lastWeek() } });

function fakeSnow(state) {
  return (body) => {
    const v = { version: VERSION, action: body.action };
    const me = WHO[body.token];
    if (!me) return { ok: false, code: 'signin', reason: 'Session expired. Sign in again.', ...v };
    if (body.action === 'bootstrap') return { ok: true, me, admin_name: 'Matthew', sites: [], routes: [], zones: [], crew: state.crew, post: null, moves: [], callouts: [], gear: [], ...v };
    if (body.action === 'getCrew') return { ok: true, crew: state.crew, ...v };
    if (body.action === 'getPost') return { ok: true, post: null, ...v };
    if (body.action === 'getWeekHours') {
      if (me.role !== 'admin') return { ok: false, code: 'forbidden', reason: 'Only Matt or the dispatcher can do that.', ...v };
      if (state.refuse) return { ok: false, code: 'invalid', reason: 'Pick a week', ...v };
      const r = state.weeks[body.week || ''];
      if (!r) return { ok: false, code: 'invalid', reason: 'Pick a week', ...v };
      return { ...JSON.parse(JSON.stringify(r)), ...v };
    }
    return { ok: false, code: 'error', reason: 'not in the hours fake: ' + body.action, ...v };
  };
}

// The page, signed in as o.token (Matt by default). o.lang 'es'; o.width; o.dark; o.go: false to stay off the Hours screen.
async function open(page, state, o = {}) {
  const calls = [];
  calls.errors = [];
  page.on('pageerror', (e) => calls.errors.push(String(e)));
  await page.setViewportSize({ width: o.width || 400, height: 900 });
  if (o.dark) await page.emulateMedia({ colorScheme: 'dark' });
  const fake = fakeSnow(state);
  await page.route(isSnow, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push({ body });
    if (state.down && body.action === 'getWeekHours') return route.abort();
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(fake(body)) });
  });
  await page.route(isInv, (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ profiles: PROFILES }) }));
  await page.addInitScript((a) => {
    localStorage.setItem('titan-snow-token', a.token);
    if (a.lang) localStorage.setItem('snow-lang', a.lang);
  }, { token: o.token || 'tok-matt', lang: o.lang || null });
  await page.goto(PAGE);
  if (o.go !== false) { await toScreen(page, 'hours'); await expect(page.locator('#hrs_refresh')).toBeVisible(); }
  return calls;
}
const asks = (calls) => calls.filter((c) => c.body.action === 'getWeekHours').map((c) => c.body);
const ids = (page, grp) => page.locator('[data-hgrp="' + grp + '"] [data-hperson]').evaluateAll((els) => els.map((e) => e.getAttribute('data-hperson')));

test('the admin switch reads Board, Roster, Cards, Log, Hours at 320 px with no word cut: light, dark and Spanish; a dispatcher has it too', async ({ page, browser }) => {
  for (const o of [{}, { dark: true }, { lang: 'es' }]) {
    const p = o === undefined ? page : await (await browser.newContext()).newPage();
    await open(p, world(), { width: 320, go: false, ...o });
    await p.click('#tabs [data-tab="board"]');
    const want = o.lang ? ['Tablero', 'Personal', 'Tarjetas', 'Registro', 'Horas'] : ['Board', 'Roster', 'Cards', 'Log', 'Hours'];
    const m = await p.evaluate(() => ({
      texts: Array.from(document.querySelectorAll('#crewsw button')).map((b) => b.textContent.trim()),
      cut: Array.from(document.querySelectorAll('#crewsw button')).filter((b) => b.scrollWidth > b.clientWidth + 1).length,
      tabs: Array.from(document.querySelectorAll('#crewsw button')).map((b) => b.getAttribute('data-tab')),
      docW: document.documentElement.scrollWidth,
    }));
    expect(m.tabs).toEqual(['board', 'roster', 'crew', 'log', 'hours']);
    expect(m.texts).toEqual(want);
    expect(m.cut).toBe(0);
    expect(m.docW).toBeLessThanOrEqual(320);
  }
  const p2 = await (await browser.newContext()).newPage();
  const c2 = await open(p2, world(), { token: 'tok-disp' });
  await expect(p2.locator('#hrs_refresh')).toBeVisible();
  expect(asks(c2).length).toBe(1);
});

test('a crew member and a lead have no Hours anywhere, and never ask for it', async ({ page, browser }) => {
  for (const token of ['tok-crew', 'tok-lead']) {
    const p = await (await browser.newContext()).newPage();
    const calls = await open(p, world(), { token, go: false });
    await expect(p.locator('#tabs')).toBeVisible();
    await expect(p.locator('[data-tab="hours"]')).toHaveCount(0);
    await expect(p.locator('#crewsw button')).toHaveCount(0);
    await expect(p.locator('body')).not.toContainText('Hours');
    await p.click('#tabs [data-tab="crew"]');
    await expect(p.locator('[data-tab="hours"]')).toHaveCount(0);
    expect(asks(calls)).toEqual([]);
  }
});

test('a made-up week: the head line, the label, the groups in order, each row\'s flags, the unlinked fold closed', async ({ page }) => {
  const calls = await open(page, world());
  await expect(page.locator('#hrs_head')).toHaveText('From BuilderTrend, read Tue 12/8 4:03 PM');
  await expect(page.locator('#hrs_head')).not.toHaveClass(/amber/);
  await expect(page.locator('#hrs_week')).toHaveText('Sun 12/6 - Sat 12/12');
  expect(asks(calls)).toEqual([{ action: 'getWeekHours', token: 'tok-matt' }]);   // this week: no `week` at all
  expect(await ids(page, 'under')).toEqual(['C01', 'C02']);
  expect(await ids(page, 'everyone')).toEqual(['C04', 'C03']);
  await expect(page.locator('[data-hgrp="under"] h3')).toHaveText('H2B under 32');
  await expect(page.locator('[data-hgrp="everyone"] h3')).toHaveText('Everyone');
  const row = (id) => page.locator('[data-hperson="' + id + '"]');
  await expect(row('C01')).toContainText('Ada Quill');
  await expect(row('C01')).toContainText('H2B');
  await expect(row('C01')).toContainText('10 h');
  await expect(row('C02')).toContainText('31.7 h');
  await expect(row('C04')).toContainText('33.3 h');
  await expect(row('C03')).toContainText('41.7 h');
  await expect(row('C03')).toContainText('40+');
  await expect(row('C03')).toContainText('on the clock');
  await expect(row('C03')).not.toContainText('H2B');
  await expect(row('C01')).not.toContainText('40+');
  // The fold: closed, counted, names only, no hours; the BT-only name is nowhere on the page.
  const fold = page.locator('details[data-hgrp="unlinked"]');
  await expect(fold.locator('summary')).toHaveText('Not linked to BT (1)');
  expect(await fold.evaluate((d) => d.open)).toBe(false);
  await fold.locator('summary').click();
  await expect(fold).toContainText('Eli Nash');
  await expect(fold).not.toContainText(/\d h\b/);   // no hours for a card with no match
  await expect(page.locator('body')).not.toContainText(BT_ONLY);
  expect(calls.errors).toEqual([]);
});

test('a group with no one is left out: no H2B under 32, no unlinked fold', async ({ page }) => {
  const state = world();
  state.weeks[''].people = [P('C04', 'Di Foster', 2000)];
  await open(page, state);
  await expect(page.locator('[data-hgrp="everyone"]')).toHaveCount(1);
  await expect(page.locator('[data-hgrp="under"]')).toHaveCount(0);
  await expect(page.locator('[data-hgrp="unlinked"]')).toHaveCount(0);
});

test('Last week asks for the week 7 days back, This week comes back; only the other week\'s button is on; Refresh asks the shown week again', async ({ page }) => {
  const calls = await open(page, world());
  await expect(page.locator('#hrs_prev')).toHaveText('‹ Last week');
  await expect(page.locator('#hrs_next')).toHaveText('This week ›');
  await expect(page.locator('#hrs_prev')).toBeEnabled();
  await expect(page.locator('#hrs_next')).toBeDisabled();
  await page.click('#hrs_prev');
  await expect(page.locator('#hrs_week')).toHaveText('Sun 11/29 - Sat 12/5');
  expect(asks(calls)[1]).toEqual({ action: 'getWeekHours', token: 'tok-matt', week: '2026-11-29' });
  await expect(page.locator('[data-hperson="C01"]')).toContainText('40 h');
  await expect(page.locator('#hrs_prev')).toBeDisabled();       // there is no stepping further back
  await expect(page.locator('#hrs_next')).toBeEnabled();
  await page.click('#hrs_refresh');
  await expect(page.locator('#hrs_week')).toHaveText('Sun 11/29 - Sat 12/5');
  expect(asks(calls)[2]).toEqual({ action: 'getWeekHours', token: 'tok-matt', week: '2026-11-29' });   // Refresh keeps the shown week
  await page.click('#hrs_next');
  await expect(page.locator('#hrs_week')).toHaveText('Sun 12/6 - Sat 12/12');
  expect(asks(calls)[3]).toEqual({ action: 'getWeekHours', token: 'tok-matt' });
  expect(asks(calls).length).toBe(4);
});

test('a stale read is an amber line; a read that never happened says so, amber', async ({ page, browser }) => {
  const state = world();
  state.weeks[''].stale = true;
  state.weeks[''].read_at = '2026-12-07T06:00';
  await open(page, state);
  await expect(page.locator('#hrs_head')).toHaveText('Not read since Mon 12/7 6:00 AM. The 6 AM and 4 PM reads need the laptop on and signed in to BT and Shovel Command.');
  await expect(page.locator('#hrs_head')).toHaveClass(/amber/);
  // The amber is a real colour, not the page's text colour.
  const colours = await page.locator('#hrs_head').evaluate((e) => [getComputedStyle(e).color, getComputedStyle(document.body).color]);
  expect(colours[0]).not.toBe(colours[1]);

  const p2 = await (await browser.newContext()).newPage();
  const s2 = world();
  s2.weeks[''].read_at = null;
  await open(p2, s2);
  await expect(p2.locator('#hrs_head')).toHaveText('No BuilderTrend read yet this week.');
  await expect(p2.locator('#hrs_head')).toHaveClass(/amber/);
});

test('the sign-in line shows only inside its warning window', async ({ page }) => {
  const state = world();
  state.weeks[''].signin_ends = new Date(Date.now() + 2 * 86400000).toISOString();   // 2 days away: inside the 5-day window
  await open(page, state);
  await expect(page.locator('#hrs_signin')).toContainText("The laptop's sign-in ends");
  const p2 = await page.context().newPage();
  const s2 = world();
  s2.weeks[''].signin_ends = new Date(Date.now() + 30 * 86400000).toISOString();     // 30 days: nothing
  await open(p2, s2);
  await expect(p2.locator('#hrs_signin')).toHaveCount(0);
});

test('no signal: "Hours need a connection." with Try again, which asks again and shows the page', async ({ page }) => {
  test.setTimeout(60000);
  const state = world();
  state.down = true;
  const calls = await open(page, state, { go: false });
  await toScreen(page, 'hours');
  await expect(page.locator('#main')).toContainText('Hours need a connection.', { timeout: 20000 });
  await expect(page.locator('#hrs_retry')).toHaveText('Try again');
  await expect(page.locator('[data-hperson]')).toHaveCount(0);
  state.down = false;
  const before = asks(calls).length;
  await page.click('#hrs_retry');
  await expect(page.locator('[data-hperson="C01"]')).toBeVisible();
  expect(asks(calls).length).toBe(before + 1);
});

test('a refused read shows the server\'s reason, and Spanish has it', async ({ page, browser }) => {
  const state = world();
  state.refuse = true;
  await open(page, state, { go: false });
  await toScreen(page, 'hours');
  await expect(page.locator('#main')).toContainText('Pick a week');
  await expect(page.locator('[data-hperson]')).toHaveCount(0);
  const p2 = await (await browser.newContext()).newPage();
  const s2 = world();
  s2.refuse = true;
  await open(p2, s2, { go: false, lang: 'es' });
  await toScreen(p2, 'hours');
  await expect(p2.locator('#main')).toContainText('Elige una semana');
});

test('nothing is kept: no localStorage value holds a BT-only name or the hours, no key has "hour" in it, and a reopen asks again', async ({ page }) => {
  const calls = await open(page, world());
  await page.click('#hrs_prev');
  await expect(page.locator('#hrs_week')).toHaveText('Sun 11/29 - Sat 12/5');
  const store = await page.evaluate(() => {
    const out = { local: [], session: [] };
    for (let i = 0; i < localStorage.length; i++) out.local.push([localStorage.key(i), localStorage.getItem(localStorage.key(i))]);
    for (let i = 0; i < sessionStorage.length; i++) out.session.push([sessionStorage.key(i), sessionStorage.getItem(sessionStorage.key(i))]);
    return out;
  });
  for (const [k, v] of store.local.concat(store.session)) {
    expect(v, k).not.toContain(BT_ONLY);
    expect(v, k).not.toContain('"minutes"');
    expect(v, k).not.toContain('read_at');
    expect(k.toLowerCase(), k).not.toContain('hour');
  }
  // Nothing in the Cache API either: whatever caches the page has hold no request and no body that mentions the hours.
  const kept = await page.evaluate(async () => {
    if (typeof caches === 'undefined') return [];
    const out = [];
    for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) { const hit = await (await caches.open(n)).match(r); out.push(r.url + ' ' + (hit ? await hit.text() : '')); }
    return out;
  });
  for (const e of kept) { expect(e).not.toContain(BT_ONLY); expect(e).not.toContain('getWeekHours'); expect(e).not.toContain('"minutes"'); }
  const before = asks(calls).length;
  await page.click('#tabs [data-tab="storm"]');
  await toScreen(page, 'hours');
  await expect(page.locator('#hrs_week')).toHaveText('Sun 12/6 - Sat 12/12');       // reopened: this week, read fresh
  expect(asks(calls).length).toBe(before + 1);
  expect(asks(calls)[asks(calls).length - 1]).toEqual({ action: 'getWeekHours', token: 'tok-matt' });
});

test('at 320 px the hours text never wraps and a long name does; no sideways scroll, light and dark', async ({ page, browser }) => {
  for (const dark of [false, true]) {
    const p = dark ? await (await browser.newContext()).newPage() : page;
    const state = world();
    state.weeks[''].people[0].name = 'Maximilian Alexander Featherstonehaugh Wigglesworth Jr';   // 54 characters
    await open(p, state, { width: 320, dark });
    const m = await p.evaluate(() => {
      const num = document.querySelector('[data-hperson="C03"] .hnum'), name = document.querySelector('[data-hperson="C03"] .hname');
      const n = num.getBoundingClientRect(), lh = parseFloat(getComputedStyle(num).lineHeight) || parseFloat(getComputedStyle(num).fontSize) * 1.3;
      const short = document.querySelector('[data-hperson="C01"] .hname').getBoundingClientRect().height;
      return {
        ws: getComputedStyle(num).whiteSpace, numH: n.height, lh, numRight: n.right, numScroll: num.scrollWidth - num.clientWidth,
        nameH: name.getBoundingClientRect().height, shortH: short, docW: document.documentElement.scrollWidth,
      };
    });
    expect(m.ws).toBe('nowrap');
    expect(m.numH).toBeLessThan(m.lh * 1.6);          // one line
    expect(m.numRight).toBeLessThanOrEqual(320);
    expect(m.numScroll).toBeLessThanOrEqual(1);
    expect(m.nameH).toBeGreaterThan(m.shortH * 1.5);  // the long name took more lines
    expect(m.docW).toBeLessThanOrEqual(320);
  }
});

test('Spanish: the switch, the lines and the buttons read in Spanish; names stay as typed', async ({ page }) => {
  await open(page, world(), { lang: 'es' });
  await expect(page.locator('#crewsw [data-tab="hours"]')).toHaveText('Horas');
  await expect(page.locator('#hrs_head')).toHaveText('De BuilderTrend, leído el mar 12/8 a las 4:03 PM');
  await expect(page.locator('#hrs_week')).toHaveText('dom 12/6 - sáb 12/12');
  await expect(page.locator('#hrs_prev')).toHaveText('‹ Semana pasada');
  await expect(page.locator('#hrs_next')).toHaveText('Esta semana ›');
  await expect(page.locator('#hrs_refresh')).toHaveText('Actualizar');
  await expect(page.locator('[data-hgrp="under"] h3')).toHaveText('H2B con menos de 32 h');
  await expect(page.locator('[data-hgrp="everyone"] h3')).toHaveText('Todos');
  await expect(page.locator('[data-hperson="C03"]')).toContainText('en turno');
  await expect(page.locator('[data-hperson="C03"] .hname')).toContainText('Cy Teller');
  await expect(page.locator('details[data-hgrp="unlinked"] summary')).toHaveText('Sin vincular a BT (1)');
});
