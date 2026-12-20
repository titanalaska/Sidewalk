// The Hours page in the admins' Crew switch (crew hours, 12/8/26, shell 107), on the real page over file://.
//
// Matt and the dispatcher see each crew member's BuilderTrend hours for the pay week (Sunday to Saturday). The server's reply:
//   getWeekHours { week? } -> { ok, week, week_end, read_at, stale, signin_ends, people: [{ crew_id, name, linked, h2b, minutes,
//                                on_clock_since, missing_names }], unlinked: [BT names with no card] }
//   a bad week -> { ok: false, code: 'invalid', reason: 'Pick a week' }
//
// The world, worked on paper (made-up names only). This week = Sun 12/6 - Sat 12/12 2026 (12/6/2026 is a Sunday); read Tue 12/8 4:03 PM.
//   C01 Ada Quill   H2B, 600 min  = 10 h        (600 / 60 = 10)
//   C02 Bo Marlow   H2B, 1900 min = 31.6 h      (1900 / 6 = 316.67 tenths, CUT DOWN -> 316 -> 31.6), under 32 h = 1920 min
//   C03 Cy Teller   not H2B, 2500 min = 41.6 h  (2500 / 6 = 416.67 tenths, cut down -> 416 -> 41.6), 40+ (>= 2400), on the clock since 12/8 3:00 PM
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
const VERSION = 'overtime-1'; // lib/config.js EXPECTED_BACKEND
const PROFILES = [{ id: 1, name: 'Matthew', status: 'approved', hasPin: true }];
const BT_ONLY = 'H2B - Test Only Person';
const boardBatchFake = require('./boardbatch-fake.js');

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
// The season view (Task 13). Task 12's season world, "now" Tue 12/22/2026: finished weeks Sun 11/29, 12/6, 12/13 (3; 12/13 + 6 = Sat 12/19),
// read Mon 12/21 6:00 AM, one week read early. Averages worked on paper (minutes / weeks, then / 6 for tenths of an hour):
//   Cris Crew  H2B      4800 / 3 weeks = 1600 min = 26.7 h; under 32 in 2 weeks; season 4800 / 6 = 800 -> 80 h
//   Lee Lead   not H2B  6400 / 3 = 2133.3 min = 35.6 h; season 6400 / 6 = 1066.67 tenths, cut down -> 1066 -> 106.6 h (the average keeps the nearest tenth: 2133.3 / 6 = 355.56 -> 356)
//   Pat Plain  not H2B   600 / 1 =  600 min = 10 h;     season 10 h
//   Una Tied   H2B      1000 / 1 = 1000 min = 16.7 h; under 32 in 1 week ("of 1 week"); season 1000 / 6 = 166.67 -> 166 -> 16.6 h (the average 166.67 -> 167 = 16.7 h)
//   Eli Nash   no BT match: the fold
// Groups, lowest average first: H2B = Una (1000), Cris (1600); everyone else = Pat (600), Lee (2133).
const SP = (id, name, minutes, weeks, o = {}) => ({ crew_id: id, name, linked: true, h2b: false, minutes, weeks, under32: null, ...o });
const seasonReply = () => ({
  ok: true, season: '2026-27', first_week: '2026-11-29', last_week: '2026-12-13', weeks: 3, gaps: 0, early: 1, read_at: '2026-12-21T06:00',
  people: [SP('C02', 'Lee Lead', 6400, 3), SP('C03', 'Cris Crew', 4800, 3, { h2b: true, under32: 2 }), SP('C07', 'Pat Plain', 600, 1),
    SP('C08', 'Una Tied', 1000, 1, { h2b: true, under32: 1 }), SP('C05', 'Eli Nash', 0, 0, { linked: false })],
});
const world = () => ({ crew: [{ id: 'C03', name: 'Jordan Demo', rev: 1, phone: '', is_lead: false, photo_thumb: null }], weeks: { '': thisWeek(), '2026-11-29': lastWeek() }, season: seasonReply() });

function fakeSnow(state) {
  return (body) => {
    const v = { version: VERSION, action: body.action };
    const me = WHO[body.token];
    if (!me) return { ok: false, code: 'signin', reason: 'Session expired. Sign in again.', ...v };
    if (body.action === 'bootstrap') return { ok: true, me, admin_name: 'Matthew', sites: [], routes: state.routes || [], zones: [], crew: state.crew, post: null, moves: state.moves || [], callouts: [], gear: [], ...v };
    if (body.action === 'getShiftLog') {   // the Board's own reads (Add people... group): nothing logged
      const out = { ok: true, cursor: {}, reset: {}, posts: [], ...v };
      out.cursor.posts = 0; out.reset.posts = false;
      ['log', 'storms', 'visits', 'trucks', 'sheets', 'clock'].forEach((t) => { out[t] = []; out.cursor[t] = 0; out.reset[t] = true; });
      out.tail = { clock: null };
      return out;
    }
    if (body.action === 'boardBatch') return { ...boardBatchFake(state, body, { role: me.role, now: new Date() }), ...v };
    if (body.action === 'getCrew') return { ok: true, crew: state.crew, ...v };
    if (body.action === 'getPost') return { ok: true, post: null, ...v };
    if (body.action === 'saveCrew') {   // the server's bt_names rules (roster.js btNameTaken + Code.js saveCrew), on paper
      if (me.role !== 'admin') return { ok: false, code: 'forbidden', reason: 'Only Matt or the dispatcher can do that.', ...v };
      const rec = { ...body.record }, cur = state.crew.find((c) => c.id === rec.id);
      (state.saves = state.saves || []).push(JSON.parse(JSON.stringify(body.record)));
      if (rec.bt_names == null) { if (cur && Array.isArray(cur.bt_names)) rec.bt_names = cur.bt_names; else delete rec.bt_names; }
      if (rec.bt_names && rec.bt_names.length) {
        const clash = state.crew.find((c) => c.id !== rec.id && !c.archived && (c.bt_names || []).some((n) => rec.bt_names.includes(n)));
        if (clash) return { ok: false, code: 'invalid', reason: 'That BT name is already on ' + clash.name + "'s card", ...v };
        if (rec.dispatch === true || rec.profile_id === 1) return { ok: false, code: 'invalid', reason: 'Only crew and lead cards link to BT', ...v };
        if (rec.bt_names.some((n) => (state.never || []).includes(n))) return { ok: false, code: 'invalid', reason: 'That BT name is on the never-link list.', ...v };
      }
      const out = { ...rec, rev: (rec.rev || 0) + 1 };
      state.crew = state.crew.map((c) => (c.id === out.id ? out : c));
      return { ok: true, record: out, ...v };
    }
    if (body.action === 'getWeekHours') {
      if (me.role !== 'admin') return { ok: false, code: 'forbidden', reason: 'Only Matt or the dispatcher can do that.', ...v };
      if (state.refuse) return { ok: false, code: 'invalid', reason: 'Pick a week', ...v };
      const r = state.weeks[body.week || ''];
      if (!r) return { ok: false, code: 'invalid', reason: 'Pick a week', ...v };
      // The never-link list (12/11/26), as the server answers it: `never` sorted, and a listed name is not in `unlinked`.
      const never = [...(state.never || [])].sort();
      const out = JSON.parse(JSON.stringify(r));
      if (out.unlinked) out.unlinked = out.unlinked.filter((n) => !never.includes(n));
      if (state.overtime && me.name === 'Matthew') out.overtime = JSON.parse(JSON.stringify(state.overtime));   // Matt only: a dispatcher's reply has no such key
      return { ...out, never, ...v };
    }
    if (body.action === 'setOtSettings') {   // owner only (Matt by name); the refusal test sets state.otRefuse
      if (!(me.role === 'admin' && me.name === 'Matthew')) return { ok: false, code: 'forbidden', reason: 'Only Matt can do that.', ...v };
      if (state.otRefuse) return { ok: false, code: 'invalid', reason: state.otRefuse, ...v };
      state.overtime = { ...(state.overtime || {}), to: body.to, heads_h: body.heads_h };
      return { ok: true, overtime: { to: body.to, heads_h: body.heads_h }, ...v };
    }
    if (body.action === 'setBtNever') {   // owner only (Matt by name), the server's checks on paper
      if (!(me.role === 'admin' && me.name === 'Matthew')) return { ok: false, code: 'forbidden', reason: 'Only Matt can do that.', ...v };
      const name = String(body.name || '').trim(), list = state.never = state.never || [];
      if (typeof body.never !== 'boolean') return { ok: false, code: 'invalid', reason: 'Never must be yes or no', ...v };
      if (body.never === list.includes(name)) return { ok: true, never: [...list].sort(), already: true, ...v };
      if (body.never && state.crew.some((c) => !c.archived && (c.bt_names || []).includes(name))) return { ok: false, code: 'invalid', reason: 'That BT name is linked to a card. Unlink it first.', ...v };
      state.never = body.never ? [...list, name] : list.filter((n) => n !== name);
      return { ok: true, never: [...state.never].sort(), ...v };
    }
    if (body.action === 'saveBtHours') {   // Task 4's save: admin only; the test sets state.btReply for a refusal or an "already"
      if (me.role !== 'admin') return { ok: false, code: 'forbidden', reason: 'Only Matt or the dispatcher can do that.', ...v };
      return { ...(state.btReply || { ok: true }), ...v };
    }
    if (body.action === 'getSeasonHours') {   // Task 12's reply, as the server sends it (admin only)
      if (me.role !== 'admin') return { ok: false, code: 'forbidden', reason: 'Only Matt or the dispatcher can do that.', ...v };
      if (state.refuseSeason) return { ok: false, code: 'invalid', reason: 'Pick a week', ...v };
      return { ...JSON.parse(JSON.stringify(state.season)), ...v };
    }
    return { ok: false, code: 'error', reason: 'not in the hours fake: ' + body.action, ...v };
  };
}

// The page, signed in as o.token (Matt by default). o.lang 'es'; o.width; o.dark; o.go: false to stay off the Hours screen.
async function open(page, state, o = {}) {
  const calls = [];
  calls.errors = [];
  page.on('pageerror', (e) => calls.errors.push(String(e)));
  if (o.clock) await page.clock.install({ time: new Date(o.clock) });
  await page.setViewportSize({ width: o.width || 400, height: 900 });
  if (o.dark) await page.emulateMedia({ colorScheme: 'dark' });
  const fake = fakeSnow(state);
  await page.route(isSnow, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push({ body });
    if (state.down && body.action === 'getWeekHours') return route.abort();
    if (state.hold && body.action === 'getWeekHours') await state.hold;   // a read held until the test lets it go
    if (state.holdNext && body.action === 'getWeekHours') { const h = state.holdNext; state.holdNext = null; await h; }   // only the NEXT week read is held
    if (state.holdNever && body.action === 'setBtNever') await state.holdNever;   // a Never link / Take back held until the test lets it go
    if (state.downSeason && body.action === 'getSeasonHours') return route.abort();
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
const sasks = (calls) => calls.filter((c) => c.body.action === 'getSeasonHours').map((c) => c.body);
const asks = (calls) => calls.filter((c) => c.body.action === 'getWeekHours').map((c) => c.body);
const ids = (page, grp) => page.locator('[data-hgrp="' + grp + '"] [data-hperson]').evaluateAll((els) => els.map((e) => e.getAttribute('data-hperson')));

test('the admin switch reads Board, Roster, Cards, Log, Training, Hours at 320 px with no word cut: light, dark and Spanish; a dispatcher has it too', async ({ page, browser }) => {
  for (const o of [{}, { dark: true }, { lang: 'es' }]) {
    const p = o === undefined ? page : await (await browser.newContext()).newPage();
    await open(p, world(), { width: 320, go: false, ...o });
    await p.click('#tabs [data-tab="board"]');
    const want = o.lang ? ['Tablero', 'Personal', 'Tarjetas', 'Registro', 'Formación', 'Horas'] : ['Board', 'Roster', 'Cards', 'Log', 'Training', 'Hours'];
    const m = await p.evaluate(() => ({
      texts: Array.from(document.querySelectorAll('#crewsw button')).map((b) => b.textContent.trim()),
      cut: Array.from(document.querySelectorAll('#crewsw button')).filter((b) => b.scrollWidth > b.clientWidth + 1).length,
      tabs: Array.from(document.querySelectorAll('#crewsw button')).map((b) => b.getAttribute('data-tab')),
      docW: document.documentElement.scrollWidth,
    }));
    expect(m.tabs).toEqual(['board', 'roster', 'crew', 'log', 'training', 'hours']);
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
  await expect(row('C01')).toContainText('10.0 h');
  await expect(row('C02')).toContainText('31.6 h');
  await expect(row('C04')).toContainText('33.3 h');
  await expect(row('C03')).toContainText('41.6 h');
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
  await expect(page.locator('[data-hperson="C01"]')).toContainText('40.0 h');
  await expect(page.locator('#hrs_prev')).toBeEnabled();        // no limit going back: Last week is on here too
  await expect(page.locator('#hrs_next')).toBeEnabled();
  await page.click('#hrs_refresh');
  await expect(page.locator('#hrs_week')).toHaveText('Sun 11/29 - Sat 12/5');
  expect(asks(calls)[2]).toEqual({ action: 'getWeekHours', token: 'tok-matt', week: '2026-11-29' });   // Refresh keeps the shown week
  await page.click('#hrs_next');
  await expect(page.locator('#hrs_week')).toHaveText('Sun 12/6 - Sat 12/12');
  expect(asks(calls)[3]).toEqual({ action: 'getWeekHours', token: 'tok-matt' });
  expect(asks(calls).length).toBe(4);
});

// Weeks back, worked on paper: this week = Sun 12/6; minus 7 days each step: 11/29 (Nov has 30 days: 12/6 - 7 = 11/29), then 11/22, then 11/15.
// Review fix #12: this week with NO BuilderTrend read (read_at null). Worked on paper: the head line says "No BuilderTrend read yet this week."; the linked
// people are ONE plain list under "Everyone", A-Z (Ada C01, Bo C02, Cy C03, though the reply sends Cy, Bo, Ada); no "H2B under 32" group although Bo
// (H2B, 1900 min) would be under 32 with a read; 0 bars, 0 hour figures, 0 "40+"; Eli (no BT match) in the "Not linked to BT (1)" fold as today.
test('a week with no BT read: one plain A-Z list with no numbers, no bars, no 40+, nobody under 32; the Not linked fold stays', async ({ page }) => {
  const state = world();
  state.weeks[''] = { ...thisWeek(), read_at: null, people: [P('C03', 'Cy Teller', 2500, { h2b: false }), P('C02', 'Bo Marlow', 1900), P('C01', 'Ada Quill', 600), P('C05', 'Eli Nash', 0, { linked: false, h2b: false })] };
  await open(page, state);
  await expect(page.locator('#hrs_head')).toHaveText('No BuilderTrend read yet this week.');
  await expect(page.locator('[data-hgrp="under"]')).toHaveCount(0);
  expect(await page.locator('[data-hgrp="everyone"] [data-hperson]').evaluateAll((els) => els.map((e) => e.getAttribute('data-hperson')))).toEqual(['C01', 'C02', 'C03']);
  await expect(page.locator('.hbar, .hnum, .h40')).toHaveCount(0);
  await expect(page.locator('[data-hgrp="everyone"]')).not.toContainText(/\d h\b/);
  await expect(page.locator('details[data-hgrp="unlinked"] summary')).toHaveText('Not linked to BT (1)');
});

// Labels run Sunday to the Saturday six days on: 11/22 - 11/28 (22 + 6), 11/15 - 11/21 (15 + 6). The 11/15 week has no stored read (read_at null).
test('Last week has no limit: three taps back ask 11/29, 11/22, 11/15, each head line names its week, This week jumps straight back and is off on this week', async ({ page }) => {
  const state = world();
  state.weeks['2026-11-22'] = { ...lastWeek(), week: '2026-11-22', week_end: '2026-11-28', read_at: '2026-11-29T06:00' };
  state.weeks['2026-11-15'] = { ...lastWeek(), week: '2026-11-15', week_end: '2026-11-21', read_at: null, people: [P('C01', 'Ada Quill', 0)] };
  const calls = await open(page, state);
  await expect(page.locator('#hrs_next')).toBeDisabled();       // on this week, This week is off
  await expect(page.locator('#hrs_week')).toHaveText('Sun 12/6 - Sat 12/12');
  await page.click('#hrs_prev');
  await expect(page.locator('#hrs_week')).toHaveText('Sun 11/29 - Sat 12/5');
  await expect(page.locator('#hrs_head')).toHaveText('From BuilderTrend, read Sat 12/5 6:00 PM');
  await page.click('#hrs_prev');
  await expect(page.locator('#hrs_week')).toHaveText('Sun 11/22 - Sat 11/28');
  await expect(page.locator('#hrs_head')).toHaveText('From BuilderTrend, read Sun 11/29 6:00 AM');
  await page.click('#hrs_prev');
  await expect(page.locator('#hrs_week')).toHaveText('Sun 11/15 - Sat 11/21');
  await expect(page.locator('#hrs_head')).toHaveText('No BuilderTrend read for this week.');   // a past week: no "yet"
  await expect(page.locator('#hrs_head')).toHaveClass(/amber/);
  await expect(page.locator('#hrs_prev')).toBeEnabled();
  await expect(page.locator('#hrs_next')).toBeEnabled();
  expect(asks(calls)).toEqual([
    { action: 'getWeekHours', token: 'tok-matt' },
    { action: 'getWeekHours', token: 'tok-matt', week: '2026-11-29' },
    { action: 'getWeekHours', token: 'tok-matt', week: '2026-11-22' },
    { action: 'getWeekHours', token: 'tok-matt', week: '2026-11-15' },
  ]);
  await page.click('#hrs_next');                                // straight back to this week, not one week forward
  await expect(page.locator('#hrs_week')).toHaveText('Sun 12/6 - Sat 12/12');
  await expect(page.locator('#hrs_head')).toHaveText('From BuilderTrend, read Tue 12/8 4:03 PM');
  await expect(page.locator('#hrs_next')).toBeDisabled();
  expect(asks(calls)[4]).toEqual({ action: 'getWeekHours', token: 'tok-matt' });
  expect(asks(calls).length).toBe(5);
  expect(calls.errors).toEqual([]);
});

test('a week before this one with no stored read says "for this week" in Spanish too; this week keeps "yet"', async ({ page, browser }) => {
  const state = world();
  state.weeks['2026-11-29'] = { ...lastWeek(), read_at: null };
  await open(page, state, { lang: 'es' });
  await page.click('#hrs_prev');
  await expect(page.locator('#hrs_head')).toHaveText('No hay lectura de BuilderTrend para esta semana.');
  const p2 = await (await browser.newContext()).newPage();
  const s2 = world();
  s2.weeks[''].read_at = null;
  await open(p2, s2, { lang: 'es' });
  await expect(p2.locator('#hrs_head')).toHaveText('Aún no hay lectura de BuilderTrend esta semana.');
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


// ---------- Task 8: hours beside each person in the Board's Add people... view ----------
// The Board: five unassigned people C01-C05 (the hours world's names), two empty routes R1 "Night 1" and R2 "Night 2", no moves. pickGroups puts
// them all under "New: never on a route", A-Z: Ada, Bo, Cy, Di, Eli. The hours order (fewest minutes first) would be Ada 600, Bo 1900, Di 2000, Cy 2500,
// so Cy and Di would swap: a list that stayed A-Z was not re-sorted by hours. The lines (addLine, worked on paper, minutes / 6 = tenths of an hour):
//   Ada "H2B · 10 h" (600/6 = 100 -> 10)   Bo "H2B · 31.6 h" (1900/6 = 316.7 -> cut down 316)   Cy "41.6 h · 40+" (2500/6 = 416.7 -> cut down 416, not H2B, >= 2400)
//   Di "H2B · 33.3 h" (2000/6 = 333.3)     Eli: no BT match -> no span text at all.
// The as-of line: read_at 12/8 16:03 = Tue 4:03 PM -> "BT hours as of Tue 4:03 PM".
const PNAMES = { C01: 'Ada Quill', C02: 'Bo Marlow', C03: 'Cy Teller', C04: 'Di Foster', C05: 'Eli Nash' };
const AZ = ['C01', 'C02', 'C03', 'C04', 'C05'];
const LINES = { C01: 'H2B · 10.0 h', C02: 'H2B · 31.6 h', C03: '41.6 h · 40+', C04: 'H2B · 33.3 h', C05: '' };
const pworld = () => ({ ...world(),
  crew: AZ.map((id) => ({ id, name: PNAMES[id], rev: 1, pending: false, archived: false, on_call: true })),
  routes: [1, 2].map((n) => ({ id: 'R' + n, name: 'Night ' + n, rev: 1, site_ids: [] })), moves: [] });
const NOW = '2026-12-08T16:30:00-09:00';
const toBoard = async (page) => { await page.click('#tabs [data-tab="board"]'); await expect(page.locator('#post')).toBeVisible(); };
const openPpl = async (page, rid) => { await page.click('[data-addpeople="' + rid + '"]'); await expect(page.locator('#ppl_list [data-person]').first()).toBeVisible(); };
const pplIds = (page) => page.locator('#ppl_list [data-person]').evaluateAll((els) => els.map((e) => e.getAttribute('data-person')));
const pplHours = (page) => page.locator('#ppl_list [data-person]').evaluateAll((els) => els.map((e) => { const h = e.querySelector('.ppl-hours'); return h ? h.textContent : null; }));
// A held read is always let go when the test ends, pass or fail: a route handler left waiting would hang the page's close.
let heldRelease = null;
const holdRead = (state) => { let go; state.hold = new Promise((r) => { go = r; }); heldRelease = () => { state.hold = null; go(); }; return heldRelease; };
test.afterEach(() => { if (heldRelease) heldRelease(); heldRelease = null; });

test('Add people: the list draws at once with no numbers while the read is held, then the numbers fill in under an as-of line; ticks and Lead made meanwhile stay', async ({ page }) => {
  const state = pworld(), release = holdRead(state);
  const calls = await open(page, state, { go: false });
  await toBoard(page);
  await openPpl(page, 'R1');
  expect(await pplIds(page)).toEqual(AZ);
  expect(await pplHours(page)).toEqual([null, null, null, null, null]);
  await expect(page.locator('#ppl_hoursline')).toHaveText('');
  await page.check('#ppl_list [data-person="C01"] input');
  await page.click('#ppl_list [data-person="C01"] [data-leadpick]');
  release();
  await expect(page.locator('#ppl_list [data-person="C03"] .ppl-hours')).toHaveText('41.6 h · 40+');
  expect(await pplHours(page)).toEqual(['H2B · 10.0 h', 'H2B · 31.6 h', '41.6 h · 40+', 'H2B · 33.3 h', null]);
  expect(await pplIds(page)).toEqual(AZ);   // numbers never reorder the list
  await expect(page.locator('#ppl_hoursline')).toHaveText('BT hours as of Tue 4:03 PM');
  await expect(page.locator('#ppl_hoursline')).not.toHaveClass(/amber/);
  await expect(page.locator('#ppl_list [data-person="C01"] input')).toBeChecked();
  await expect(page.locator('#ppl_list [data-person="C01"] [data-leadpick]')).toHaveAttribute('aria-pressed', 'true');
  await page.check('#ppl_list [data-person="C03"] input');
  await expect(page.locator('#ppl_add')).toHaveText('Add ticked (2)');
  await page.click('#ppl_add');
  await expect(page.locator('#dlg')).toBeHidden();
  const b = calls.filter((c) => c.body.action === 'boardBatch');
  expect(b.length).toBe(1);
  expect(b[0].body.workers).toEqual(['C01', 'C03']);
  expect(b[0].body.lead).toBe('C01');
  expect(calls.errors).toEqual([]);
});

test('Add people: Add ticked sent while the read is still out works, and the late reply draws nothing into the closed view', async ({ page }) => {
  const state = pworld(), release = holdRead(state);
  const calls = await open(page, state, { go: false });
  await toBoard(page);
  await openPpl(page, 'R1');
  await page.check('#ppl_list [data-person="C02"] input');
  await page.click('#ppl_add');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(calls.filter((c) => c.body.action === 'boardBatch').length).toBe(1);
  release();
  await page.waitForTimeout(300);
  await expect(page.locator('.ppl-hours')).toHaveCount(0);
  await expect(page.locator('#ppl_hoursline')).toHaveText('');
  expect(calls.errors).toEqual([]);
});

test('Add people: a late reply after another Add people opened (other route) does not draw into it; the second open asks for itself', async ({ page }) => {
  const state = pworld(), release = holdRead(state);
  const calls = await open(page, state, { go: false });
  await toBoard(page);
  await openPpl(page, 'R1');
  await page.click('#ppl_back');
  await expect(page.locator('#dlg')).toBeHidden();
  await openPpl(page, 'R2');          // the first read is still out: this open asks again, never uses it
  expect(asks(calls).length).toBe(2);
  expect(await pplHours(page)).toEqual([null, null, null, null, null]);
  release();
  await expect(page.locator('#ppl_list [data-person="C01"] .ppl-hours')).toHaveText('H2B · 10.0 h');
  expect(await pplIds(page)).toEqual(AZ);
  expect(calls.errors).toEqual([]);
});

for (const [why, st] of [['refused', { refuse: true }], ['failed (no signal)', { down: true }]]) {
  test('Add people: a ' + why + ' read leaves the list exactly as it was: same rows, no numbers, no error line, everything works', async ({ page }) => {
    const state = { ...pworld(), ...st };
    const calls = await open(page, state, { go: false });
    await toBoard(page);
    await openPpl(page, 'R1');
    await expect.poll(() => asks(calls).length).toBeGreaterThanOrEqual(1);
    await page.waitForTimeout(400);
    expect(await pplIds(page)).toEqual(AZ);
    await expect(page.locator('.ppl-hours')).toHaveCount(0);
    await expect(page.locator('#ppl_hoursline')).toHaveText('');
    await expect(page.locator('#ppl_err')).toBeHidden();
    await expect(page.locator('#ppl_err')).toHaveText('');
    await page.check('#ppl_list [data-person="C05"] input');
    await page.click('#ppl_add');
    await expect(page.locator('#dlg')).toBeHidden();
    expect(calls.filter((c) => c.body.action === 'boardBatch').length).toBe(1);
    expect(calls.errors).toEqual([]);
  });
}

test('Add people: a read with no BuilderTrend read yet shows the amber line and no numbers (R17); a stale read is amber with numbers', async ({ page, browser }) => {
  const state = pworld();
  state.weeks[''].read_at = null;
  await open(page, state, { go: false });
  await toBoard(page);
  await openPpl(page, 'R1');
  await expect(page.locator('#ppl_hoursline')).toHaveText('No BuilderTrend read yet this week.');
  await expect(page.locator('#ppl_hoursline')).toHaveClass(/amber/);
  await expect(page.locator('.ppl-hours')).toHaveCount(0);
  const p2 = await (await browser.newContext()).newPage();
  const s2 = pworld();
  s2.weeks[''].stale = true;
  await open(p2, s2, { go: false });
  await toBoard(p2);
  await openPpl(p2, 'R1');
  await expect(p2.locator('#ppl_hoursline')).toHaveText('BT hours as of Tue 4:03 PM');
  await expect(p2.locator('#ppl_hoursline')).toHaveClass(/amber/);
  await expect(p2.locator('#ppl_list [data-person="C01"] .ppl-hours')).toHaveText('H2B · 10.0 h');
});

test('Add people: one read serves a second route within 5 minutes (nothing asked, numbers there at once); at 5 minutes it asks again', async ({ page }) => {
  const calls = await open(page, pworld(), { go: false, clock: NOW });
  await toBoard(page);
  await openPpl(page, 'R1');
  await expect(page.locator('#ppl_list [data-person="C01"] .ppl-hours')).toHaveText('H2B · 10.0 h');
  expect(asks(calls).length).toBe(1);
  expect(asks(calls)[0].week).toBeUndefined();   // this week
  await page.click('#ppl_back');
  // page.clock.install lets time run between steps, and the copy is stamped when the reply LANDS. Worked on paper: after this jump
  // 295 s + d have passed since the stamp, where d is the real time the steps took (under 5 s even on a loaded laptop): under 300 s,
  // so the same read serves. (A 299 s jump left 1 s of room: a loaded whole run passed it and saw a second ask, 12/11.)
  await page.clock.fastForward(295 * 1000);       // about 4 min 55 s: still the same read
  await page.click('[data-addpeople="R2"]');
  expect(await page.locator('#ppl_list [data-person]').evaluateAll((els) => els.length)).toBe(5);
  expect(await pplHours(page)).toEqual(['H2B · 10.0 h', 'H2B · 31.6 h', '41.6 h · 40+', 'H2B · 33.3 h', null]);   // drawn with the list, no wait
  await expect(page.locator('#ppl_hoursline')).toHaveText('BT hours as of Tue 4:03 PM');
  expect(asks(calls).length).toBe(1);
  await page.click('#ppl_back');
  await page.clock.fastForward(5000);             // 300 s + d since the read came: at least 5 min, expired
  await page.click('[data-addpeople="R1"]');
  await expect.poll(() => asks(calls).length).toBe(2);
});

test('Add people: signing out drops the read: after signing in again the same Add people asks again', async ({ page }) => {
  const calls = await open(page, pworld(), { go: false, clock: NOW });
  await page.route((u) => u.href.includes('AKfycbyudFaJ0dsSYMo'), async (route) => {
    const b = Object.fromEntries(new URL(route.request().url()).searchParams);
    const reply = b.action === 'getProfiles' ? { profiles: [{ id: '1', name: 'Matthew', status: 'approved', hasPin: true }] }
      : b.action === 'verifyPin' ? { valid: true, success: true, id: 1, name: 'Matthew', status: 'approved', token: 'tok-matt' } : {};
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(reply) });
  });
  await toBoard(page);
  await openPpl(page, 'R1');
  await expect(page.locator('#ppl_list [data-person="C01"] .ppl-hours')).toBeVisible();
  expect(asks(calls).length).toBe(1);
  await page.click('#ppl_back');
  await page.click('#signout');
  await expect(page.locator('#signin')).toBeVisible();
  await expect(page.locator('#si_who option')).toHaveCount(2);
  await page.selectOption('#si_who', '1');
  await page.fill('#si_pin', '1111');
  await page.click('#si_go');
  await toBoard(page);
  await openPpl(page, 'R1');
  await expect.poll(() => asks(calls).length).toBe(2);
});

test('Add people at 320 px: a long name with "H2B · 41.6 h · 40+" has no sideways scroll, the hours never wrap, light and dark', async ({ page, browser }) => {
  for (const dark of [false, true]) {
    const p = dark ? await (await browser.newContext()).newPage() : page;
    const state = pworld();
    state.crew[1].name = 'Bartholomew Featherstonehaugh-Marlowe';   // a long single-word-ish name
    state.weeks[''].people[4].name = state.crew[1].name;
    state.weeks[''].people[4].minutes = 2500;                       // Bo: H2B and 40+ -> "H2B · 41.6 h · 40+" (2500 / 6 = 416.7, cut down 416; the widest line)
    await open(p, state, { go: false, width: 320, dark });
    await toBoard(p);
    await openPpl(p, 'R1');
    await expect(p.locator('#ppl_list [data-person="C02"] .ppl-hours')).toHaveText('H2B · 41.6 h · 40+');
    const m = await p.evaluate(() => {
      const row = document.querySelector('#ppl_list [data-person="C02"]'), h = row.querySelector('.ppl-hours'), sc = document.getElementById('ppl_scroll');
      const rr = row.getBoundingClientRect(), hr = h.getBoundingClientRect();
      return { docW: document.documentElement.scrollWidth, scrollW: sc.scrollWidth, scrollC: sc.clientWidth, rowRight: rr.right, hoursRight: hr.right, hoursH: hr.height,
        ws: getComputedStyle(h).whiteSpace, lines: Math.round(hr.height / parseFloat(getComputedStyle(h).lineHeight || 20)) };
    });
    expect(m.docW).toBeLessThanOrEqual(320);
    expect(m.scrollW).toBeLessThanOrEqual(m.scrollC);
    expect(m.hoursRight).toBeLessThanOrEqual(m.rowRight + 0.5);
    expect(m.ws).toBe('nowrap');
    expect(m.lines).toBeLessThanOrEqual(1);
  }
});

// F3 (review fix): the hours are the name's SECOND LINE, so a ticked row's Lead button no longer leaves the name a column of letters. Worked on paper
// for a route with no lead and a long single-word name: row = viewport - dialog/scroller padding; inside it the avatar, the tick box and (once ticked)
// the Lead button take their share, and the name box takes the REST. With the hours as a third sibling of fixed width (~125 px for "H2B · 42.0 h · 40+")
// the rest was ~35 px at 320; with the hours inside the name box, the rest is the old width plus ~125 = at least 80 px (84 at 320 on paper).
// Minutes 2520 = 420 tenths = "42.0 h" under any rounding rule, so this test does not depend on rule #10.
for (const width of [320, 360]) {
  test('Add people at ' + width + ' px: a ticked row on a route with no lead keeps the name at least 80 px wide, the hours one line under it, and no sideways scroll', async ({ page }) => {
    const state = pworld();
    state.crew[1].name = 'Bartholomew Featherstonehaugh-Marlowe';
    state.weeks[''].people[4].name = state.crew[1].name;
    state.weeks[''].people[4].minutes = 2520;   // Bo: H2B and 40+ -> "H2B · 42.0 h · 40+"
    await open(page, state, { go: false, width });
    await toBoard(page);
    await openPpl(page, 'R1');
    await expect(page.locator('#ppl_list [data-person="C02"] .ppl-hours')).toHaveText('H2B · 42.0 h · 40+');
    await page.check('#ppl_list [data-person="C02"] input');
    await expect(page.locator('#ppl_list [data-person="C02"] [data-leadpick]')).toBeVisible();   // no lead on R1: the Lead button shows
    const m = await page.evaluate(() => {
      const row = document.querySelector('#ppl_list [data-person="C02"]'), nm = row.querySelector('.grp-name'), h = row.querySelector('.ppl-hours'), sc = document.getElementById('ppl_scroll');
      const hr = h.getBoundingClientRect(), nr = nm.getBoundingClientRect();
      return { nameW: nr.width, inName: nm.contains(h), scrollW: sc.scrollWidth, scrollC: sc.clientWidth, docW: document.documentElement.scrollWidth,
        hoursH: hr.height, lineH: parseFloat(getComputedStyle(h).lineHeight) || 20, ws: getComputedStyle(h).whiteSpace, hoursRight: hr.right, rowRight: row.getBoundingClientRect().right };
    });
    expect(m.inName).toBe(true);
    expect(m.nameW).toBeGreaterThanOrEqual(80);
    expect(m.ws).toBe('nowrap');
    expect(Math.round(m.hoursH / m.lineH)).toBeLessThanOrEqual(1);
    expect(m.scrollW).toBeLessThanOrEqual(m.scrollC);
    expect(m.docW).toBeLessThanOrEqual(width);
    expect(m.hoursRight).toBeLessThanOrEqual(m.rowRight + 0.5);
  });
}

test('Add people in Spanish: the as-of line reads Spanish, the numbers and the names stay as they are', async ({ page }) => {
  await open(page, pworld(), { go: false, lang: 'es' });
  await toBoard(page);
  await openPpl(page, 'R1');
  await expect(page.locator('#ppl_hoursline')).toHaveText('Horas de BT al mar a las 4:03 PM');
  await expect(page.locator('#ppl_list [data-person="C02"] .ppl-hours')).toHaveText('H2B · 31.6 h');
  await expect(page.locator('#ppl_list [data-person="C02"] .grp-name')).toHaveText('Bo MarlowH2B · 31.6 h');   // F3: the name, then the hours as its second line
});

// ---------------------------------------------------------------------------------------------------------------------------------
// editor: the BT name row in the crew card editor (crew hours, 12/8/26). Matt links each card to that person's name in BuilderTrend's time
// clock, once; the server then adds up that person's hours. The row is on live crew and lead cards and on a waiting card; NOT on Matt's
// card (the one whose sign-in is the admin's own name, here profile 1 "Matthew") and NOT on a Dispatcher card.
//
// The world (made-up names). The one read per editor open is getWeekHours with no week: its `unlinked` = BT names on no live card, its
// people[].missing_names = a card's linked names not in the newest pull.
//   C01 Ada Quill   linked "H2B - Ada Quill" + "H2B - Ada Old" (the second is in missing_names)
//   C02 Bo Marlow   linked "H2B - Bo Marlow"
//   C04 Di Foster   Dispatcher yes: no row
//   C05 Eli Nash    no links
//   C06 Mattie Card sign-in = profile 1 = Matthew = the admin: no row
//   C07 Pat Pending a waiting card: row shown
//   unlinked, as the server would send it, unsorted: Zed, Amy, Cat (Spare); the pick list is A-Z: Amy, Cat, Zed.
const ADA = 'H2B - Ada Quill', ADA_OLD = 'H2B - Ada Old', BO = 'H2B - Bo Marlow';
const SPARE = ['H2B - Zed Spare', 'H2B - Amy Spare', 'H2B - Cat Spare'];
const EDITOR_CREW = () => [
  { id: 'C01', name: 'Ada Quill', rev: 1, pending: false, archived: false, on_call: true, bt_names: [ADA, ADA_OLD] },
  { id: 'C02', name: 'Bo Marlow', rev: 1, pending: false, archived: false, on_call: true, bt_names: [BO] },
  { id: 'C04', name: 'Di Foster', rev: 1, pending: false, archived: false, on_call: true, dispatch: true },
  { id: 'C05', name: 'Eli Nash', rev: 1, pending: false, archived: false, on_call: true },
  { id: 'C06', name: 'Mattie Card', rev: 1, pending: false, archived: false, on_call: true, profile_id: 1 },
  { id: 'C07', name: 'Pat Pending', rev: 1, pending: true, archived: false, on_call: false, photo_thumb: 'data:image/png;base64,AAAA' },
];
const eworld = () => {
  const st = { ...world(), crew: EDITOR_CREW(), saves: [] };
  st.weeks[''].unlinked = SPARE.slice();
  st.weeks[''].people = [P('C01', 'Ada Quill', 600, { missing_names: [ADA_OLD] }), P('C02', 'Bo Marlow', 1900)];
  return st;
};
const editCard = async (page, id) => {
  await toScreen(page, 'roster');
  await page.click('[data-open="' + id + '"]');
  await page.click('#w_edit');
  await expect(page.locator('#f_save')).toBeVisible();
};
const chips = (page) => page.locator('#f_btnames .btname').allTextContents();
const pickNames = (page) => page.locator('#f_btpick [data-btpick]').allTextContents();
// A tap on a BT name asks "Link X to Y?" first (Matt 12/12/26, "1 Match + check"); linkName taps the name, then the check's Link.
const linkName = async (page, text) => { await page.click('#f_btpick [data-btpick]:has-text("' + text + '")'); await page.click('#f_btyes'); };
const saves = (state) => state.saves;

test('editor: linking a name adds a chip and the save body carries bt_names with it; the pick list is names only, A-Z, from `unlinked`', async ({ page }) => {
  const state = eworld(), calls = await open(page, state, { go: false });
  await editCard(page, 'C05');
  await expect(page.locator('#f_btlink')).toBeEnabled();
  expect(await chips(page)).toEqual([]);
  await page.click('#f_btlink');
  expect(await pickNames(page)).toEqual(['H2B - Amy Spare', 'H2B - Cat Spare', 'H2B - Zed Spare']);   // A-Z; "Zed" came first in the reply
  expect(await page.locator('#f_btpick').innerText()).not.toMatch(/\d\s*h\b|H2B ·/);                  // no hours anywhere in the list
  await linkName(page, 'Cat');
  expect(await chips(page)).toEqual(['H2B - Cat Spare']);
  await expect(page.locator('#f_btpick')).toHaveCount(0);   // choosing closes the list
  await page.click('#f_save');
  await expect.poll(() => saves(state).length).toBe(1);
  expect(saves(state)[0].bt_names).toEqual(['H2B - Cat Spare']);
  expect(asks(calls)).toEqual([{ action: 'getWeekHours', token: 'tok-matt' }]);   // one read for the whole editor
  expect(calls.errors).toEqual([]);
});

// The "Not linked to BT (N)" fold (week and season views): each name is a button that opens THAT card in the Roster's own editor; the phone's Back
// (and Cancel) lands on Hours again, on the same week. The unlinked cards of this world, worked on paper: C05 Eli Nash (no links), C07 Pat Pending
// (waiting card, no links). A week read lists a card with linked:false in the fold; the season read's shape is the same on that field.
test('the Not linked fold: a name is a button that opens its own card in the editor; Back returns to Hours on the same week; the season view too', async ({ page }) => {
  const state = eworld();
  state.weeks[''].people = [P('C01', 'Ada Quill', 600), P('C05', 'Eli Nash', 0, { linked: false, h2b: false }), P('C07', 'Pat Pending', 0, { linked: false, h2b: false })];
  state.season = { ...seasonReply(), people: [SP('C01', 'Ada Quill', 600, 1), SP('C05', 'Eli Nash', 0, 0, { linked: false }), SP('C07', 'Pat Pending', 0, 0, { linked: false })] };
  await open(page, state);
  const fold = page.locator('details[data-hgrp="unlinked"]');
  await expect(fold.locator('summary')).toHaveText('Not linked to BT (2)');
  await fold.locator('summary').click();
  await expect(fold.locator('button[data-hedit]')).toHaveText(['Eli Nash', 'Pat Pending']);   // fewest minutes first, ties A-Z
  expect(await fold.locator('button[data-hedit]').evaluateAll((els) => els.map((e) => e.hasAttribute('data-no-es')))).toEqual([true, true]);
  await fold.locator('button[data-hedit="C07"]').click();
  await expect(page.locator('#f_save')).toBeVisible();
  await expect(page.locator('#f_name')).toHaveValue('Pat Pending');   // the tapped card, not the first one
  await page.goBack();
  await expect(page.locator('#f_save')).not.toBeVisible();
  await expect(page.locator('#hrs_refresh')).toBeVisible();
  await expect(page.locator('#hrs_week')).toHaveText('Sun 12/6 - Sat 12/12');
  // the season view has the same fold
  await page.click('#hrs_season');
  const sfold = page.locator('details[data-hgrp="unlinked"]');
  await sfold.locator('summary').click();
  await sfold.locator('button[data-hedit="C05"]').click();
  await expect(page.locator('#f_name')).toHaveValue('Eli Nash');
  await page.click('#dlgClose');
  await expect(page.locator('#f_save')).not.toBeVisible();
  await expect(page.locator('#hrs_next')).toHaveText('This week ›');   // still on the season view
});

test('editor: unlinking sends [] and the name is back in the pick list; a name linked in this edit is not', async ({ page }) => {
  const state = eworld();
  await open(page, state, { go: false });
  await editCard(page, 'C02');
  await expect(page.locator('#f_btlink')).toBeEnabled();
  expect(await chips(page)).toEqual([BO]);
  await page.click('#f_btlink');
  expect(await pickNames(page)).toEqual(SPARE.slice().sort());   // Bo's own name is linked: not offered
  await page.click('#f_btlink');                                  // closes
  await page.click('[data-btunlink]');
  expect(await chips(page)).toEqual([]);
  await page.click('#f_btlink');
  // unlinked in this edit: offered again, and ON TOP: "H2B - Bo Marlow" looks like the card Bo Marlow (Link screen, 12/12/26); the rest A-Z
  expect(await pickNames(page)).toEqual([BO, 'H2B - Amy Spare', 'H2B - Cat Spare', 'H2B - Zed Spare']);
  await linkName(page, 'Amy');
  await page.click('#f_btlink');
  expect(await pickNames(page)).toEqual([BO, 'H2B - Cat Spare', 'H2B - Zed Spare']);   // Amy now linked: gone from the list
  await page.click('[data-btunlink]');   // take Amy off again, then the save carries []
  await page.click('#f_save');
  await expect.poll(() => saves(state).length).toBe(1);
  expect(saves(state)[0].bt_names).toEqual([]);
});

test('editor: a card saved without touching the row sends the stored list unchanged; an untouched card with none sends []', async ({ page }) => {
  const state = eworld();
  await open(page, state, { go: false });
  await editCard(page, 'C01');
  await expect(page.locator('#f_btlink')).toBeEnabled();
  expect(await chips(page)).toEqual([ADA, ADA_OLD]);
  await page.click('#f_save');
  await expect.poll(() => saves(state).length).toBe(1);
  expect(saves(state)[0].bt_names).toEqual([ADA, ADA_OLD]);
  await expect(page.locator('#dlg')).toBeHidden();
  await editCard(page, 'C05');
  await expect(page.locator('#f_btlink')).toBeEnabled();
  await page.click('#f_save');
  await expect.poll(() => saves(state).length).toBe(2);
  expect(saves(state)[1].bt_names).toEqual([]);
});

test('editor: a link missing from BT\'s last two weeks says so in grey; a present one does not; the name stays under data-no-es', async ({ page }) => {
  const state = eworld();
  await open(page, state, { go: false });
  await editCard(page, 'C01');
  await expect(page.locator('.btmiss')).toHaveCount(1);
  await expect(page.locator('.btchip:has-text("Ada Old") .btmiss')).toHaveText("not in BT's last two weeks");
  await expect(page.locator('.btchip:has-text("Ada Quill") .btmiss')).toHaveCount(0);
  expect(await page.locator('.btchip .btname').evaluateAll((els) => els.every((e) => e.hasAttribute('data-no-es')))).toBe(true);
  const grey = await page.locator('.btmiss').evaluate((e) => getComputedStyle(e).color);
  const ink = await page.locator('.btname').first().evaluate((e) => getComputedStyle(e).color);
  expect(grey).not.toBe(ink);
});

test('editor: no row on a Dispatcher card nor on Matt\'s card, no bt_names in their save body and no read; a waiting card has the row', async ({ page }) => {
  const state = eworld(), calls = await open(page, state, { go: false });
  await editCard(page, 'C04');
  await expect(page.locator('#f_dispatch')).toBeVisible();
  await expect(page.locator('#f_btrow, #f_btlink, #f_btnames')).toHaveCount(0);
  await page.click('#f_save');
  await expect.poll(() => saves(state).length).toBe(1);
  expect('bt_names' in saves(state)[0]).toBe(false);
  await expect(page.locator('#dlg')).toBeHidden();
  await editCard(page, 'C06');
  await expect(page.locator('#f_btrow, #f_btlink')).toHaveCount(0);
  await page.click('#f_save');
  await expect.poll(() => saves(state).length).toBe(2);
  expect('bt_names' in saves(state)[1]).toBe(false);
  expect(asks(calls)).toEqual([]);   // a card with no row asks nothing
  await expect(page.locator('#dlg')).toBeHidden();
  await toScreen(page, 'roster');
  await page.locator('#waitadd .pname', { hasText: 'Pat Pending' }).click();
  await page.click('#w_edit');
  await expect(page.locator('#f_btlink')).toBeEnabled();
  expect(asks(calls).length).toBe(1);
});

test('editor: the server\'s refusal ("already on <name>\'s card") shows in the editor\'s error line and the editor stays open', async ({ page }) => {
  const state = eworld();
  state.weeks[''].unlinked = [BO, ...SPARE];   // a stale read: Bo's name is offered although it is on Bo's card
  await open(page, state, { go: false });
  await editCard(page, 'C05');
  await page.click('#f_btlink');
  await linkName(page, 'Bo Marlow');
  await page.click('#f_save');
  await expect(page.locator('#f_err')).toHaveText("That BT name is already on Bo Marlow's card");
  await expect(page.locator('#f_save')).toBeVisible();
  expect(saves(state)[0].bt_names).toEqual([BO]);
});

test('editor: a read that fails or is refused: the stored chips show, Link and Unlink are off, the line says so, and the save sends the stored list', async ({ page, browser }) => {
  for (const how of ['down', 'refuse']) {
    const p = how === 'down' ? page : await (await browser.newContext()).newPage();
    const state = eworld();
    await open(p, state, { go: false });
    state[how] = true;
    await editCard(p, 'C01');
    await expect(p.locator('#f_btfail')).toHaveText("BT names couldn't load, so links stay as they are.", { timeout: 15000 });   // a dropped read is asked again after 1.5 s and 4 s (lib/api.js)
    expect(await chips(p)).toEqual([ADA, ADA_OLD]);
    await expect(p.locator('#f_btlink')).toBeDisabled();
    await expect(p.locator('[data-btunlink]')).toHaveCount(2);
    for (const b of await p.locator('[data-btunlink]').all()) await expect(b).toBeDisabled();
    await expect(p.locator('.btmiss')).toHaveCount(0);   // no read, no notes
    await p.click('#f_save');
    await expect.poll(() => saves(state).length).toBe(1);
    expect(saves(state)[0].bt_names).toEqual([ADA, ADA_OLD]);
  }
});

test('editor: while the read is out the controls are off and there is no line; the reply turns them on; a save meanwhile sends the stored list', async ({ page }) => {
  const state = eworld(), release = holdRead(state);
  await open(page, state, { go: false });
  await editCard(page, 'C02');
  await expect(page.locator('#f_btlink')).toBeDisabled();
  await expect(page.locator('[data-btunlink]')).toBeDisabled();
  expect(await chips(page)).toEqual([BO]);
  await expect(page.locator('#f_btfail')).toHaveCount(0);
  release();
  await expect(page.locator('#f_btlink')).toBeEnabled();
  await expect(page.locator('[data-btunlink]')).toBeEnabled();
  const s2 = eworld(), release2 = holdRead(s2);
  await page.reload();
  await open(page, s2, { go: false });
  await editCard(page, 'C02');
  await page.click('#f_save');
  await expect.poll(() => saves(s2).length).toBe(1);
  expect(saves(s2)[0].bt_names).toEqual([BO]);
  release2();
});

test('editor: a late reply after the editor closed, or after another editor opened, draws nothing there', async ({ page }) => {
  const state = eworld(), release = holdRead(state);
  const calls = await open(page, state, { go: false });
  await editCard(page, 'C01');
  await page.click('#dlgClose');
  await expect(page.locator('#dlg')).toBeHidden();
  await page.click('[data-open="C02"]');
  await page.click('#w_edit');
  await expect(page.locator('#f_btlink')).toBeDisabled();   // C02's own read is held too
  release();
  await expect(page.locator('#f_btlink')).toBeEnabled();      // C02's reply drew
  expect(await chips(page)).toEqual([BO]);                    // and only C02's chips: C01's reply drew nothing into this editor
  await expect(page.locator('.btmiss')).toHaveCount(0);       // Ada Old's note never reached it
  await page.click('#dlgClose');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(asks(calls).length).toBe(2);
  expect(calls.errors).toEqual([]);
  // closed, with a read still to come: nothing drawn into the page
  const s3 = eworld(), release3 = holdRead(s3);
  const p3 = await page.context().newPage();
  const c3 = await open(p3, s3, { go: false });
  await editCard(p3, 'C01');
  await p3.click('#dlgClose');
  release3();
  await p3.waitForTimeout(300);
  await expect(p3.locator('#f_btlink')).toBeDisabled();   // the closed editor's row was never redrawn (a drawn reply would have turned Link on)
  expect(c3.errors).toEqual([]);
});

test('editor: nothing is kept: no BT name reaches localStorage', async ({ page }) => {
  const state = eworld();
  await open(page, state, { go: false });
  await editCard(page, 'C05');
  await page.click('#f_btlink');
  await linkName(page, 'Cat');
  await page.click('#dlgClose');
  const kept = await page.evaluate(() => Object.keys(localStorage).map((k) => k + '=' + localStorage.getItem(k)));
  for (const e of kept) { expect(e).not.toContain('Spare'); expect(e).not.toContain('H2B - '); }
  const caches = await page.evaluate(async () => { let out = ''; for (const n of await caches.keys()) { const c = await caches.open(n); for (const r of await c.keys()) out += r.url + '\n'; } return out; });
  expect(caches).not.toContain('getWeekHours');
});

test('editor at 320 px: a card with three long BT names has no sideways scroll and the chips wrap, light and dark', async ({ page, browser }) => {
  const LONG = ['H2B - Maximilian Alexander Featherstonehaugh Wigglesworth One', 'H2B - Maximilian Alexander Featherstonehaugh Wigglesworth Two', 'H2B - Maximilian Alexander Featherstonehaugh Wigglesworth Three'];
  for (const dark of [false, true]) {
    const p = dark ? await (await browser.newContext()).newPage() : page;
    const state = eworld();
    state.crew[0].bt_names = LONG.slice();
    state.weeks[''].people[0].missing_names = [LONG[1]];
    await open(p, state, { go: false, width: 320, dark });
    await editCard(p, 'C01');
    await expect(p.locator('#f_btlink')).toBeEnabled();
    await expect(p.locator('.btmiss')).toHaveCount(1);
    const m = await p.evaluate(() => {
      const dlg = document.getElementById('dlg'), chips = [...document.querySelectorAll('.btchip')].map((c) => c.getBoundingClientRect());
      return { docW: document.documentElement.scrollWidth, dlgScroll: dlg.scrollWidth - dlg.clientWidth, rights: chips.map((r) => r.right), heights: chips.map((r) => r.height), lefts: chips.map((r) => r.left) };
    });
    expect(m.docW).toBeLessThanOrEqual(320);
    expect(m.dlgScroll).toBeLessThanOrEqual(1);
    for (const r of m.rights) expect(r).toBeLessThanOrEqual(320);
    for (const h of m.heights) expect(h).toBeGreaterThan(50);   // each long name took more than one line (a one-line chip is ~40 px)
  }
});

test('editor in Spanish: the row\'s words read in Spanish and the BT names stay as they are', async ({ page }) => {
  const state = eworld();
  await open(page, state, { go: false, lang: 'es' });
  await editCard(page, 'C01');
  await expect(page.locator('#f_btlink')).toBeEnabled();
  await expect(page.locator('#f_btlink')).toHaveText('Vincular un nombre de BT a Ada Quill…');
  await expect(page.locator('#f_btrow label')).toHaveText('Nombres en BT');
  await expect(page.locator('.btmiss')).toHaveText('no está en BT en las últimas dos semanas');
  await expect(page.locator('[data-btunlink]').first()).toHaveAttribute('aria-label', 'Desvincular');
  expect(await chips(page)).toEqual([ADA, ADA_OLD]);
  await page.click('#f_btlink');
  expect(await pickNames(page)).toEqual(SPARE.slice().sort());
});

// ---------- Task 13: the season view ----------
const toSeason = async (page) => { await page.click('#hrs_season'); await expect(page.locator('#hrs_head .hhead').first()).toContainText('Season'); };

test('Season: the button opens the season view, the fake saw getSeasonHours, the header lines, the groups in order and each row\'s words', async ({ page }) => {
  const calls = await open(page, world());
  await expect(page.locator('#hrs_season')).toHaveText('Season');
  await toSeason(page);
  expect(sasks(calls)).toEqual([{ action: 'getSeasonHours', token: 'tok-matt' }]);
  const lines = page.locator('#hrs_head .hhead');
  await expect(lines).toHaveText([
    'Season 2026-27: finished weeks Sun 11/29 - Sat 12/19 (3 weeks). This week so far is on the week view.',
    'From BuilderTrend, read Mon 12/21 6:00 AM',
    '1 week was last read before it ended, so its hours may be short.']);
  expect(await lines.evaluateAll((els) => els.map((e) => e.classList.contains('amber')))).toEqual([false, false, true]);
  expect(await ids(page, 'sh2b')).toEqual(['C08', 'C03']);
  expect(await ids(page, 'sothers')).toEqual(['C07', 'C02']);
  await expect(page.locator('[data-hgrp="sh2b"] h3')).toHaveText('H2B');
  await expect(page.locator('[data-hgrp="sothers"] h3')).toHaveText('Everyone else');
  const row = (id) => page.locator('[data-hperson="' + id + '"]');
  await expect(row('C03')).toContainText('avg 26.7 h');
  await expect(row('C03')).toContainText('under 32: 2 of 3 weeks');
  await expect(row('C03')).toContainText('season 80.0 h');
  await expect(row('C08')).toContainText('under 32: 1 of 1 week');
  await expect(row('C02')).toContainText('avg 35.6 h');
  await expect(row('C02')).toContainText('season 106.6 h');
  await expect(row('C02')).not.toContainText('under 32');
  await expect(row('C07')).toContainText('avg 10.0 h');
  const fold = page.locator('details[data-hgrp="unlinked"]');
  await expect(fold.locator('summary')).toHaveText('Not linked to BT (1)');
  await expect(page.locator('#hrs_next')).toHaveText('This week ›');
  await expect(page.locator('#hrs_season')).toHaveCount(0);
});

test('Season: a season with no finished week says so, a person with no weeks reads avg —, the gaps line is amber', async ({ page }) => {
  const state = world();
  state.season = { ok: true, season: '2026-27', first_week: null, last_week: null, weeks: 0, gaps: 0, early: 0, read_at: null, people: [SP('C02', 'Lee Lead', 0, 0)] };
  await open(page, state);
  await toSeason(page);
  await expect(page.locator('#hrs_head .hhead')).toHaveText(['Season 2026-27: no finished week yet.']);
  await expect(page.locator('[data-hperson="C02"]')).toContainText('avg —');
  const s2 = world();
  s2.season.gaps = 2; s2.season.early = 0;
  const p2 = await (await page.context().browser().newContext()).newPage();
  await open(p2, s2);
  await toSeason(p2);
  await expect(p2.locator('#hrs_head .hhead').last()).toHaveText('2 weeks have no BT read and are left out.');
  await expect(p2.locator('#hrs_head .hhead').last()).toHaveClass(/amber/);
  await expect(p2.locator('#hrs_head .hhead').first()).not.toHaveClass(/amber/);
});

test('Season: This week › goes back to getWeekHours; Refresh asks the season again; the Season button is on Last week too', async ({ page }) => {
  const calls = await open(page, world());
  await page.click('#hrs_prev');
  await expect(page.locator('#hrs_week')).toHaveText('Sun 11/29 - Sat 12/5');
  await toSeason(page);
  await page.click('#hrs_refresh');
  await expect(page.locator('[data-hgrp="sh2b"]')).toBeVisible();
  expect(sasks(calls).length).toBe(2);
  const before = asks(calls).length;
  await page.click('#hrs_next');
  await expect(page.locator('#hrs_week')).toHaveText('Sun 12/6 - Sat 12/12');
  expect(asks(calls).length).toBe(before + 1);
  expect(asks(calls)[asks(calls).length - 1]).toEqual({ action: 'getWeekHours', token: 'tok-matt' });
});

test('Season: a failed read shows "Hours need a connection." with Try again, which asks the season again', async ({ page }) => {
  test.setTimeout(60000);
  const state = world();
  const calls = await open(page, state);
  state.downSeason = true;
  await page.click('#hrs_season');
  await expect(page.locator('#main')).toContainText('Hours need a connection.', { timeout: 20000 });
  await expect(page.locator('#hrs_retry')).toHaveText('Try again');
  state.downSeason = false;
  const before = sasks(calls).length;
  await page.click('#hrs_retry');
  await expect(page.locator('[data-hgrp="sh2b"]')).toBeVisible();
  expect(sasks(calls).length).toBe(before + 1);
});

test('Season: a week reply that lands after Season was tapped draws nothing', async ({ page }) => {
  // A: Refresh asks the week and is held. B: tapping Hours again asks the week (not held) and draws it. C: Season is tapped and draws.
  // Then A is let go: its reply is older than C, so the page stays on the season view.
  const state = world();
  await open(page, state);
  let go; state.holdNext = new Promise((r) => { go = r; }); heldRelease = () => go();
  await page.click('#hrs_refresh');
  await page.click('#crewsw [data-tab="hours"]');
  await expect(page.locator('#hrs_season')).toBeVisible();
  await toSeason(page);
  go();
  await page.waitForTimeout(400);
  await expect(page.locator('[data-hgrp="sh2b"]')).toBeVisible();
  await expect(page.locator('#hrs_week')).toHaveCount(0);
  await expect(page.locator('#hrs_head .hhead').first()).toContainText('Season 2026-27');
});

test('Season: crew and leads never see it and never ask for it', async ({ page, browser }) => {
  for (const token of ['tok-crew', 'tok-lead']) {
    const p = await (await browser.newContext()).newPage();
    const calls = await open(p, world(), { token, go: false });
    await expect(p.locator('#hrs_season')).toHaveCount(0);
    await expect(p.locator('#crewsw')).toBeHidden();
    expect(sasks(calls)).toEqual([]);
  }
});

test('Season: a dispatcher has it too', async ({ page }) => {
  const calls = await open(page, world(), { token: 'tok-disp' });
  await toSeason(page);
  expect(sasks(calls)).toEqual([{ action: 'getSeasonHours', token: 'tok-disp' }]);
});

test('Season: nothing is kept: no localStorage or sessionStorage value holds a name or the hours; a reopen shows this week', async ({ page }) => {
  await open(page, world());
  await toSeason(page);
  const store = await page.evaluate(() => {
    const out = [];
    for (const st of [localStorage, sessionStorage]) for (let i = 0; i < st.length; i++) out.push([st.key(i), st.getItem(st.key(i))]);
    return out;
  });
  for (const [k, v] of store) {
    for (const bad of ['Cris Crew', 'Lee Lead', 'Pat Plain', '"minutes"', 'under32', 'first_week']) expect(v, k).not.toContain(bad);
    expect(k.toLowerCase(), k).not.toContain('hour');
    expect(k.toLowerCase(), k).not.toContain('season');
  }
  await page.click('#tabs [data-tab="storm"]');
  await toScreen(page, 'hours');
  await expect(page.locator('#hrs_week')).toHaveText('Sun 12/6 - Sat 12/12');
});

test('Season at 320 px: nothing overflows sideways, each fact stays on one line, light and dark', async ({ page, browser }) => {
  for (const dark of [false, true]) {
    const p = dark ? await (await browser.newContext()).newPage() : page;
    const state = world();
    state.season.people[1].name = 'Maximilian Alexander Featherstonehaugh Wigglesworth Jr';   // 54 characters
    state.season.early = 2; state.season.gaps = 2;
    await open(p, state, { width: 320, dark });
    await toSeason(p);
    const m = await p.evaluate(() => ({
      docW: document.documentElement.scrollWidth,
      spans: Array.from(document.querySelectorAll('.hseason span')).map((e) => ({ r: e.getBoundingClientRect().right, h: e.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(e).lineHeight) || parseFloat(getComputedStyle(e).fontSize) * 1.3 })),
      heads: Array.from(document.querySelectorAll('#hrs_head .hhead')).map((e) => e.scrollWidth - e.clientWidth),
    }));
    expect(m.docW).toBeLessThanOrEqual(320);
    expect(m.spans.length).toBeGreaterThan(0);
    for (const s of m.spans) { expect(s.r).toBeLessThanOrEqual(320); expect(s.h).toBeLessThan(s.lh * 1.6); }
    for (const h of m.heads) expect(h).toBeLessThanOrEqual(1);
  }
});

test('Season in Spanish: every new sentence reads Spanish and the names stay as typed', async ({ page }) => {
  const state = world();
  state.season.gaps = 1;
  await open(page, state, { lang: 'es' });
  await expect(page.locator('#hrs_season')).toHaveText('Temporada');
  await page.click('#hrs_season');
  await expect(page.locator('[data-hgrp="sh2b"]')).toBeVisible();
  await expect(page.locator('#hrs_head .hhead')).toHaveText([
    'Temporada 2026-27: semanas terminadas dom 11/29 - sáb 12/19 (3 semanas). Esta semana hasta ahora está en la vista de la semana.',
    'De BuilderTrend, leído el lun 12/21 a las 6:00 AM',
    '1 semana se leyó por última vez antes de que terminara, así que sus horas pueden estar incompletas.',
    '1 semana no tiene lectura de BT y se deja fuera.']);
  await expect(page.locator('[data-hgrp="sh2b"] h3')).toHaveText('H2B');
  await expect(page.locator('[data-hgrp="sothers"] h3')).toHaveText('Todos los demás');
  const c = page.locator('[data-hperson="C03"]');
  await expect(c.locator('.hname')).toContainText('Cris Crew');
  await expect(c.locator('.hseason')).toHaveText(/prom 26\.7 h.*menos de 32: 2 de 3 semanas.*temporada 80\.0 h/);
  await expect(page.locator('[data-hperson="C08"] .hseason')).toContainText('menos de 32: 1 de 1 semana');
  await expect(page.locator('details[data-hgrp="unlinked"] summary')).toHaveText('Sin vincular a BT (1)');
  await expect(page.locator('#hrs_next')).toHaveText('Esta semana ›');
  await expect(page.locator('#hrs_refresh')).toHaveText('Actualizar');
});

// ---------------------------------------------------------------------------------------------------------------------------------
// The carry (Task 10, R41-R45): Read BT opens BuilderTrend's Reports page; the reader running in that tab posts the hours back.
// The page's window.open is stubbed to hand back a REAL window we control (an iframe's), so a message can come "from" it, and a second
// one stands for another BT tab. Messages are dispatched as real MessageEvents with a chosen origin.
// The check below is 8 hex digits; the batch is 'BT-' + that check, so 'BT-a1b2c3d4' on paper.
const BT = 'https://buildertrend.net';
const DATA = { kind: 'bthours', text: 'Week 1\nAda Quill  600\n', check: 'a1b2c3d4' };
const stubOpen = (page, o = {}) => page.addInitScript((o) => {
  window.__opens = [];
  const mk = () => { const f = document.createElement('iframe'); f.style.display = 'none'; document.body.append(f); return f.contentWindow; };
  window.open = function () {
    window.__opens.push(Array.prototype.slice.call(arguments));
    if (o.blocked) return null;
    return (window.__bt = mk());
  };
}, o);
const noFinePointer = (page) => page.addInitScript(() => {
  const orig = window.matchMedia.bind(window);
  window.matchMedia = (q) => (String(q).includes('pointer: fine') ? { matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : orig(q));
});
// A message event as the page sees it: from = 'bt' (the window the click opened), 'other' (another window), or 'none'.
const post = (page, data, o = {}) => page.evaluate(({ data, origin, from }) => {
  const f = document.createElement('iframe'); f.style.display = 'none'; document.body.append(f);
  const source = from === 'bt' ? window.__bt : from === 'other' ? f.contentWindow : null;
  window.dispatchEvent(new MessageEvent('message', { data, origin, source }));
}, { data, origin: o.origin || BT, from: o.from || 'bt' });
const btSaves = (calls) => calls.filter((c) => c.body.action === 'saveBtHours').map((c) => c.body);
const carryState = (page) => page.evaluate(() => window.__shovelCarry || null);

test('carry: Read BT shows for an admin with a mouse, never on a coarse pointer, and a crew member or lead has no Hours page to show it on', async ({ page, browser }) => {
  await open(page, world());
  await expect(page.locator('#hrs_read')).toHaveText('Read BT');
  await expect(page.locator('.hweek .row button')).toHaveText(['‹ Last week', 'This week ›', 'Season', 'Read BT', 'Refresh']);
  const p2 = await (await browser.newContext()).newPage();
  await noFinePointer(p2);
  await open(p2, world());
  await expect(p2.locator('#hrs_refresh')).toBeVisible();
  await expect(p2.locator('#hrs_read')).toHaveCount(0);
  for (const token of ['tok-crew', 'tok-lead']) {
    const p = await (await browser.newContext()).newPage();
    await open(p, world(), { token, go: false });
    await expect(p.locator('#tabs')).toBeVisible();
    await expect(p.locator('#hrs_read')).toHaveCount(0);
  }
  // the season view carries it too (beside This week and Refresh)
  await page.click('#hrs_season');
  await expect(page.locator('#hrs_read')).toBeVisible();
});

test('carry: a click opens the Reports URL in a new window WITHOUT noopener, and says it is waiting', async ({ page }) => {
  await stubOpen(page);
  await open(page, world());
  await expect(page.locator('#hrs_carry')).toBeHidden();
  await page.click('#hrs_read');
  const opens = await page.evaluate(() => window.__opens);
  // exactly one call; the URL is BT's Reports page; the target is a new window; a third argument (the features string, where
  // 'noopener' would go) is absent, so the opened tab keeps window.opener
  expect(opens).toEqual([['https://buildertrend.net/app/TimeClock/Reports', '_blank']]);
  await expect(page.locator('#hrs_carry')).toHaveText('Waiting for BT…');
  expect(await carryState(page)).toEqual({ state: 'waiting' });
});

test('carry: a popup that does not open says so, and nothing is armed', async ({ page }) => {
  await stubOpen(page, { blocked: true });
  const calls = await open(page, world());
  await page.click('#hrs_read');
  await expect(page.locator('#hrs_carry')).toHaveText('Could not open BT. Allow pop-ups for this page and try again.');
  expect(await carryState(page)).toEqual({ state: 'error' });
  await page.evaluate(() => { window.__bt = window; });   // even a message that claims to be the opened window...
  await post(page, DATA, { from: 'bt' });
  await page.waitForTimeout(300);
  expect(btSaves(calls)).toEqual([]);
});

test('carry: a message from another origin, from another window, with a wrong shape, or before any click is ignored', async ({ page }) => {
  await stubOpen(page);
  const calls = await open(page, world());
  // before any click: nothing is armed (the window is the fake BT's own, so only the missing click can be why)
  await page.evaluate(() => { const f = document.createElement('iframe'); document.body.append(f); window.__bt = f.contentWindow; });
  await post(page, DATA);
  await page.click('#hrs_read');
  const tries = [
    [DATA, { origin: 'https://evil.example' }],
    [DATA, { origin: 'http://buildertrend.net' }],
    [DATA, { origin: 'https://buildertrend.net.evil.example' }],
    [DATA, { from: 'other' }],
    [DATA, { from: 'none' }],
    [{ ...DATA, kind: 'else' }, {}],
    [{ ...DATA, check: 'XYZ' }, {}],
    [{ ...DATA, text: '' }, {}],
  ];
  for (const [d, o] of tries) await post(page, d, o);
  await page.waitForTimeout(300);
  expect(btSaves(calls)).toEqual([]);
  await expect(page.locator('#hrs_carry')).toHaveText('Waiting for BT…');
  expect(await carryState(page)).toEqual({ state: 'waiting' });
});

test('carry: a whole message sends ONE saveBtHours, shows Saving then Saved, and redraws the view', async ({ page }) => {
  await stubOpen(page);
  const state = world();
  const calls = await open(page, state);
  await page.click('#hrs_read');
  const before = asks(calls).length;   // 1: the page's own first read
  await post(page, DATA);
  await expect(page.locator('#hrs_carry')).toHaveText('Saved BT hours.');
  expect(await carryState(page)).toEqual({ state: 'saved' });
  expect(btSaves(calls)).toEqual([{ action: 'saveBtHours', token: 'tok-matt', batch: 'BT-a1b2c3d4', text: DATA.text, check: 'a1b2c3d4' }]);
  await expect.poll(() => asks(calls).length).toBe(before + 1);   // redrawn like Refresh: one more read of the week
  await expect(page.locator('#hrs_carry')).toHaveText('Saved BT hours.');   // the line survives the redraw
  // a second message, even identical and from the same window, is not listened for any more
  await post(page, DATA);
  await page.waitForTimeout(300);
  expect(btSaves(calls).length).toBe(1);
  // the state never holds the text or a name
  expect(JSON.stringify(await carryState(page))).not.toMatch(/Ada|Week 1|a1b2c3d4/);
});

test('carry: the Saving line shows while the save is out; the same read read again (a second click) sends nothing more', async ({ page }) => {
  await stubOpen(page);
  const calls = [];
  // hold the save: this test routes saveBtHours itself, ahead of open()'s route
  let release; const held = new Promise((r) => { release = r; });
  const state = world();
  await open(page, state, { go: false });
  await page.unroute(isSnow);
  const fake = fakeSnow(state);
  await page.route(isSnow, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push({ body });
    if (body.action === 'saveBtHours') await held;
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(fake(body)) });
  });
  await toScreen(page, 'hours');
  await expect(page.locator('#hrs_read')).toBeVisible();
  await page.click('#hrs_read');
  await post(page, DATA);
  await expect(page.locator('#hrs_carry')).toHaveText('Saving BT hours…');
  expect(await carryState(page)).toEqual({ state: 'sending' });
  await page.click('#hrs_read');   // armed again while the first is out
  await post(page, DATA);          // the same check: the module sends nothing
  await expect(page.locator('#hrs_carry')).toHaveText('Already saved.');
  release();
  await expect.poll(() => btSaves(calls).length).toBe(1);
});

test('carry: an "already" reply says Already saved and does not redraw; a refusal says why and may be tried again', async ({ page }) => {
  await stubOpen(page);
  const state = world();
  const calls = await open(page, state);
  const reads = () => asks(calls).length;
  state.btReply = { ok: true, already: true };
  await page.click('#hrs_read');
  const r0 = reads();
  await post(page, DATA);
  await expect(page.locator('#hrs_carry')).toHaveText('Already saved.');
  expect(await carryState(page)).toEqual({ state: 'already' });
  await page.waitForTimeout(300);
  expect(reads()).toBe(r0);
  // a refusal (made-up check so the module's memory of the first save does not matter)
  state.btReply = { ok: false, code: 'invalid', reason: 'The hours have no read time. Nothing saved.' };
  await page.click('#hrs_read');
  await post(page, { ...DATA, check: '00000001' });
  await expect(page.locator('#hrs_carry')).toHaveText('Not saved: The hours have no read time. Nothing saved.');
  expect(await carryState(page)).toEqual({ state: 'error', reason: 'The hours have no read time. Nothing saved.' });
  // the same read again after the refusal goes out again (nothing was saved), and now lands
  state.btReply = { ok: true };
  await page.click('#hrs_read');
  await post(page, { ...DATA, check: '00000001' });
  await expect(page.locator('#hrs_carry')).toHaveText('Saved BT hours.');
  expect(btSaves(calls).map((b) => b.batch)).toEqual(['BT-a1b2c3d4', 'BT-00000001', 'BT-00000001']);
});

test('carry in Spanish: the button and every status line read Spanish', async ({ page }) => {
  await stubOpen(page);
  const state = world();
  await open(page, state, { lang: 'es' });
  await expect(page.locator('#hrs_read')).toHaveText('Leer BT');
  await page.click('#hrs_read');
  await expect(page.locator('#hrs_carry')).toHaveText('Esperando a BT…');
  await post(page, DATA);
  await expect(page.locator('#hrs_carry')).toHaveText('Se guardaron las horas de BT.');
  state.btReply = { ok: false, code: 'invalid', reason: 'The hours have no read time. Nothing saved.' };
  await page.click('#hrs_read');
  await post(page, { ...DATA, check: '00000002' });
  await expect(page.locator('#hrs_carry')).toContainText('No se guardó:');
});

// ---------- the scope line: the page says it counts open BT jobs only (Matt 12/10/26) ----------
const SCOPE_EN = 'Counts BuilderTrend shifts on open jobs only.';
const SCOPE_ES = 'Cuenta solo los turnos de BuilderTrend en trabajos abiertos.';

test('Scope line: visible, plain (not amber) on the week view and again on the season view', async ({ page }) => {
  await open(page, world());
  await expect(page.locator('#hrs_scope')).toBeVisible();
  await expect(page.locator('#hrs_scope')).toHaveText(SCOPE_EN);
  expect(await page.locator('#hrs_scope').evaluate((e) => e.classList.contains('amber'))).toBe(false);
  await toSeason(page);
  await expect(page.locator('#hrs_scope')).toBeVisible();
  await expect(page.locator('#hrs_scope')).toHaveText(SCOPE_EN);
  expect(await page.locator('#hrs_scope').evaluate((e) => e.classList.contains('amber'))).toBe(false);
});

test('Scope line: a Spanish phone reads it in Spanish on both views', async ({ page }) => {
  await open(page, world(), { lang: 'es' });
  await expect(page.locator('#hrs_scope')).toBeVisible();
  await expect(page.locator('#hrs_scope')).toHaveText(SCOPE_ES);
  await page.click('#hrs_season');
  await expect(page.locator('#hrs_scope')).toBeVisible();
  await expect(page.locator('#hrs_scope')).toHaveText(SCOPE_ES);
});


// ---------- the never-link list in the editor (Matt 12/11/26: "Me + dispatchers"; R59) ----------
// Matt, and only Matt (an admin by his own name: the Hub keys test), sees a small "Never link" button on each name in the pick list, and a closed
// fold "Never linked (N)" with a "Take back" on each name. A tap sends ONE setBtNever at once (not part of Save). A dispatcher sees neither.
// World: eworld (SPARE = Zed, Amy, Cat unlinked; the pick list A-Z: Amy, Cat, Zed). C05 Eli Nash has no links. Bo Marlow's card holds BO.
const CAT = 'H2B - Cat Spare', AMY = 'H2B - Amy Spare', ZED = 'H2B - Zed Spare', GHOST = 'H2B - Old Ghost';
const nevers = (calls) => calls.filter((c) => c.body.action === 'setBtNever').map((c) => c.body);
const openPick = async (page) => { await expect(page.locator('#f_btlink')).toBeEnabled(); await page.click('#f_btlink'); await expect(page.locator('#f_btpick')).toBeVisible(); };
// Since 12/12/26 the Never link buttons sit in their own closed section, "Never link a BT name…", never beside a name in the pick list.
const openNeverPick = async (page) => { await page.click('#f_btneverpick summary'); await expect(page.locator('#f_btneverpick [data-btnever]').first()).toBeVisible(); };
const neverBtn = (page, text) => page.locator('#f_btneverpick li:has(.btname:has-text("' + text + '")) [data-btnever]');

test('never link: Matt sees Never link on each name in its own section, and no fold while the list is empty', async ({ page }) => {
  const state = eworld(), calls = await open(page, state, { go: false });
  await editCard(page, 'C05');
  await openPick(page);
  expect(await pickNames(page)).toEqual([AMY, CAT, ZED]);
  await openNeverPick(page);
  await expect(page.locator('#f_btneverpick [data-btnever]')).toHaveCount(3);          // paper: one button per name, three names
  await expect(page.locator('#f_btneverpick [data-btnever]').first()).toHaveText('Never link');
  await expect(page.locator('#f_btnever')).toHaveCount(0);                              // nothing listed: no fold
  expect(nevers(calls)).toEqual([]);
});

test('never link: the fold is closed, reads Never linked (N) from the reply, lists the names and offers Take back', async ({ page }) => {
  const state = eworld(); state.never = [GHOST, ZED];
  await open(page, state, { go: false });
  await editCard(page, 'C05');
  await openPick(page);
  expect(await pickNames(page)).toEqual([AMY, CAT]);                                    // the server left ZED out of unlinked
  await expect(page.locator('#f_btnever')).toHaveCount(1);
  expect(await page.locator('#f_btnever').evaluate((e) => e.open)).toBe(false);          // closed
  await expect(page.locator('#f_btnever summary')).toHaveText('Never linked (2)');
  await page.click('#f_btnever summary');
  expect(await page.locator('#f_btnever .btname').allTextContents()).toEqual([GHOST, ZED]);   // A-Z from the reply: "H2B - Old" < "H2B - Zed"
  await expect(page.locator('#f_btnever [data-bttake]')).toHaveCount(2);
  await expect(page.locator('#f_btnever [data-bttake]').first()).toHaveText('Take back');
  expect(await page.locator('#f_btnever .btname').first().getAttribute('data-no-es')).not.toBeNull();
});

test('never link: a tap sends one setBtNever {name, never:true}, busy while out, the name leaves the list, the fold counts 1, nothing saved', async ({ page }) => {
  const state = eworld(); let go; state.holdNever = new Promise((r) => { go = r; });
  const calls = await open(page, state, { go: false });
  await editCard(page, 'C05');
  await openPick(page);
  await openNeverPick(page);
  await neverBtn(page, 'Cat').click();
  await expect(page.locator('#f_btneverpick [data-btnever][aria-busy="true"]')).toHaveCount(1);      // busy while out
  await expect(page.locator('#f_btneverpick [data-btnever]:not([disabled])')).toHaveCount(0);          // every button is off meanwhile
  state.holdNever = null; go();
  await expect(page.locator('#f_btnever summary')).toHaveText('Never linked (1)');
  expect(await pickNames(page)).toEqual([AMY, ZED]);
  expect(nevers(calls)).toEqual([{ action: 'setBtNever', token: 'tok-matt', name: CAT, never: true }]);   // exactly one call
  expect(saves(state)).toEqual([]);                                                                // not part of Save
  await expect(page.locator('#f_btneverpick [data-btnever]')).toHaveCount(2);
  await expect(page.locator('#f_btneverpick [data-btnever][disabled]')).toHaveCount(0);            // back on
  expect(calls.errors).toEqual([]);
});

test('never link: Take back sends never:false, asks the read again, and the name returns to the pick list; the fold goes when empty', async ({ page }) => {
  const state = eworld(); state.never = [CAT];
  const calls = await open(page, state, { go: false });
  await editCard(page, 'C05');
  await openPick(page);
  expect(await pickNames(page)).toEqual([AMY, ZED]);
  await page.click('#f_btnever summary');
  await page.click('#f_btnever [data-bttake]');
  await expect(page.locator('#f_btnever')).toHaveCount(0);                // paper: one name, taken back, none left
  expect(await pickNames(page)).toEqual([AMY, CAT, ZED]);
  expect(nevers(calls)).toEqual([{ action: 'setBtNever', token: 'tok-matt', name: CAT, never: false }]);
  expect(asks(calls).length).toBe(2);                                      // the editor's own read + the one after Take back
  expect(saves(state)).toEqual([]);
});

test('never link: a dispatcher sees the pick list with no Never link buttons and no fold, even when the list has names', async ({ page }) => {
  const state = eworld(); state.never = [GHOST];
  const calls = await open(page, state, { go: false, token: 'tok-disp' });
  await editCard(page, 'C05');
  await openPick(page);
  expect(await pickNames(page)).toEqual([AMY, CAT, ZED]);
  await expect(page.locator('[data-btnever], [data-bttake], #f_btnever, #f_btneverpick')).toHaveCount(0);
  expect(nevers(calls)).toEqual([]);
  // and a dispatcher can link, which is what "Me + dispatchers" is for
  await linkName(page, 'Cat');
  await page.click('#f_save');
  await expect.poll(() => saves(state).length).toBe(1);
  expect(saves(state)[0].bt_names).toEqual([CAT]);
});

test('never link: the server\'s refusal shows in the row, the name stays, no fold, the buttons come back on', async ({ page }) => {
  const state = eworld();
  state.weeks[''].unlinked = [BO, ...SPARE];     // a stale read offers Bo's name although it is on Bo's card
  const calls = await open(page, state, { go: false });
  await editCard(page, 'C05');
  await openPick(page);
  await openNeverPick(page);
  await neverBtn(page, 'Bo Marlow').click();
  await expect(page.locator('#f_bterr')).toHaveText('That BT name is linked to a card. Unlink it first.');
  expect(await pickNames(page)).toEqual([AMY, CAT, BO, ZED].sort());
  await expect(page.locator('#f_btnever')).toHaveCount(0);
  await expect(page.locator('#f_btneverpick [data-btnever][disabled]')).toHaveCount(0);
  expect(nevers(calls).length).toBe(1);
  await expect(page.locator('#f_save')).toBeVisible();
});

test('never link at 320 px: the pick list with the buttons and an open fold has no sideways scroll, and every name keeps 80 px', async ({ page, browser }) => {
  const LONG = ['H2B - Maximiliana Longname-Spare Person', 'H2B - Bartholomew Longname-Spare Person', 'H2B - Zed Spare'];
  for (const dark of [false, true]) {
    const p = dark ? await browser.newPage() : page;
    try {
    const state = eworld(); state.weeks[''].unlinked = LONG; state.never = ['H2B - Wolfeschlegelstein Longname Ghost Person'];
    await open(p, state, { go: false, width: 320, dark });
    await editCard(p, 'C05');
    await openPick(p);
    await p.click('#f_btnever summary');
    await openNeverPick(p);
    const m = await p.evaluate(() => {
      const d = document.getElementById('dlg'), w = (e) => Math.round(e.getBoundingClientRect().width);
      return { dlgOver: d.scrollWidth - d.clientWidth, docOver: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        names: [...document.querySelectorAll('#f_btpick [data-btpick]')].map(w), takes: [...document.querySelectorAll('#f_btnever .btname, #f_btneverpick .btname')].map(w),
        // how far each pick row, Never link and Take back button pokes past the dialog's inner right edge (its right edge minus padding and border)
        past: [...document.querySelectorAll('#f_btpick .btpickrow, #f_btneverpick [data-btnever], #f_btnever [data-bttake]')].map((e) => {
          const cs = getComputedStyle(d), inner = d.getBoundingClientRect().right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth);
          return Math.round((e.getBoundingClientRect().right - inner) * 10) / 10;
        }) };
    });
    expect(m.past.length).toBe(7);   // paper: 3 rows + 3 Never link buttons + 1 Take back
    for (const x of m.past) expect(x).toBeLessThanOrEqual(1);
    expect(m.dlgOver).toBeLessThanOrEqual(0);
    expect(m.docOver).toBeLessThanOrEqual(0);
    expect(m.names.length).toBe(3);
    for (const x of m.names.concat(m.takes)) expect(x).toBeGreaterThanOrEqual(80);
    } finally { if (dark) await p.close(); }
  }
});

test('never link: a name Matt removed from this card (not yet saved) has no Never link; another pulled name still has one', async ({ page }) => {
  const state = eworld();   // C01 Ada Quill holds ADA and ADA_OLD; SPARE names are unlinked
  state.weeks[''].unlinked = [...SPARE];
  await open(page, state, { go: false });
  await editCard(page, 'C01');
  await expect(page.locator('#f_btlink')).toBeEnabled();
  await page.click('#f_btnames [data-btunlink="0"]');             // removes ADA: it is in the pick list now, still on the stored card
  await page.click('#f_btlink');
  expect(await pickNames(page)).toEqual([ADA, AMY, CAT, ZED].sort());
  await openNeverPick(page);
  await expect(neverBtn(page, 'Ada Quill')).toHaveCount(0);
  await expect(neverBtn(page, 'Cat')).toHaveCount(1);
  await expect(page.locator('#f_btneverpick [data-btnever]')).toHaveCount(3);   // paper: four names, minus the removed one
});

test('never link in Spanish: the buttons, the fold and the refusals read Spanish; the names stay as they are', async ({ page }) => {
  const state = eworld(); state.never = [GHOST];
  state.weeks[''].unlinked = [BO, ...SPARE];
  await open(page, state, { go: false, lang: 'es' });
  await editCard(page, 'C05');
  await openPick(page);
  await openNeverPick(page);
  await expect(page.locator('#f_btneverpick [data-btnever]').first()).toHaveText('No vincular nunca');
  await expect(page.locator('#f_btnever summary')).toHaveText('Nunca vinculados (1)');
  await page.click('#f_btnever summary');
  await expect(page.locator('#f_btnever [data-bttake]')).toHaveText('Deshacer');
  await expect(page.locator('#f_btnever .btname')).toHaveText(GHOST);
  await neverBtn(page, 'Bo Marlow').click();
  await expect(page.locator('#f_bterr')).toHaveText('Ese nombre de BT está vinculado a una tarjeta. Desvincúlalo primero.');
  // a save that races a mark: Cat is picked, then Matt lists it, then Save
  await linkName(page, 'Cat');
  state.never.push(CAT);
  await page.click('#f_save');
  await expect(page.locator('#f_err')).toHaveText('Ese nombre de BT está en la lista de no vincular.');
});

// ---------- the Link screen (Matt 12/12/26, "1 Match + check"; the 29 wrong links of 12/12 came from tapping the top of an A-Z list) ----------
// The pick list puts the BT names that LOOK LIKE the card (its first and last words both in the BT name, SnowHours.looksLike) on top
// under "Looks like this person", the rest under "Other BT names"; a tap asks 'Link "X" to <card>?' with Link / Cancel and links nothing
// until Link; the button names the person; a line explains the 4-name limit; Never link lives in its own closed section (Matt only).
// World: eworld, C05 Eli Nash (no links). unlinked, unsorted as the server might send it. Paper, A-Z first ("D" < "H" < "S"):
//   D - Eli Nashton, H2B - Amy Spare, H2B - Cat Spare, H2B - Eli Nash, H2B - Zed Spare, S - Eli Ray Nash
// looks like Eli Nash (eli AND nash): H2B - Eli Nash, S - Eli Ray Nash (Nashton is not nash). The rest keep A-Z.
const ELI = 'H2B - Eli Nash', ELI_RAY = 'S - Eli Ray Nash', ELI_NASHTON = 'D - Eli Nashton';
const lworld = () => { const st = eworld(); st.weeks[''].unlinked = [ZED, ELI, AMY, ELI_NASHTON, CAT, ELI_RAY]; return st; };
const exactPick = (page, name) => page.locator('#f_btpick [data-btpick]').filter({ hasText: new RegExp('^' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') });
const LIMIT_EN = 'Most people have 1 BT name. Up to 4 if BT spells them more than one way.';

test('link screen: the names that look like the card sit on top under "Looks like this person", the rest under "Other BT names", each A-Z', async ({ page }) => {
  const state = lworld(), calls = await open(page, state, { go: false });
  await editCard(page, 'C05');
  await openPick(page);
  expect(await pickNames(page)).toEqual([ELI, ELI_RAY, ELI_NASHTON, AMY, CAT, ZED]);
  const order = await page.locator('#f_btpick > *').evaluateAll((els) => els.map((e) => e.classList.contains('btpickhead') ? 'HEAD ' + e.textContent
    : (e.querySelector('[data-btpick]') ? e.querySelector('[data-btpick]').textContent : '?')));
  expect(order).toEqual(['HEAD Looks like this person', ELI, ELI_RAY, 'HEAD Other BT names', ELI_NASHTON, AMY, CAT, ZED]);
  expect(calls.errors).toEqual([]);
});

test('link screen: a card nothing looks like gets one A-Z list with no headings', async ({ page }) => {
  const state = eworld(); await open(page, state, { go: false });   // SPARE only: no Eli, no Nash
  await editCard(page, 'C05');
  await openPick(page);
  expect(await pickNames(page)).toEqual([AMY, CAT, ZED]);
  await expect(page.locator('#f_btpick .btpickhead')).toHaveCount(0);
});

// A name, the card's or a BT name, sits under data-no-es: the Spanish engine never touches it there and the no-English check skips it.
// The whole run of 12/12/26 found the card's name inside the translated button ("Link Alex Test's BT name…"). This lists every text node
// in the BT row OUTSIDE data-no-es that holds one of the names: it must be empty, in English and in Spanish.
async function looseNames(page, names) {
  return page.evaluate((names) => {
    const out = [], tw = document.createTreeWalker(document.getElementById('f_btrow'), NodeFilter.SHOW_TEXT); let n;
    while ((n = tw.nextNode())) { if (!n.parentElement.closest('[data-no-es]') && names.some((x) => n.nodeValue.includes(x))) out.push(n.nodeValue.trim()); }
    return out;
  }, names);
}

test('link screen: a tap asks "Link this BT name to Eli Nash?" over the BT name, the names held from Spanish, and links nothing; Cancel goes back to the list; Link adds the chip, closes the list, and Save carries it', async ({ page }) => {
  const state = lworld(), calls = await open(page, state, { go: false });
  await editCard(page, 'C05');
  await openPick(page);
  await exactPick(page, ELI).click();
  await expect(page.locator('#f_btask .btaskq')).toHaveText('Link this BT name to Eli Nash?');
  await expect(page.locator('#f_btask .btaskname')).toHaveText(ELI);
  expect(await looseNames(page, ['Eli Nash', ELI])).toEqual([]);
  await expect(page.locator('#f_btyes')).toHaveText('Link');
  await expect(page.locator('#f_btno')).toHaveText('Cancel');
  await expect(page.locator('#f_btpick [data-btpick]')).toHaveCount(0);     // the list is set aside while it asks: no second tap lands on a name
  expect(await chips(page)).toEqual([]);                                    // nothing linked yet
  await page.click('#f_btno');
  await expect(page.locator('#f_btask')).toHaveCount(0);
  expect(await pickNames(page)).toEqual([ELI, ELI_RAY, ELI_NASHTON, AMY, CAT, ZED]);   // the same list, nothing taken out
  expect(await chips(page)).toEqual([]);
  await exactPick(page, ELI_RAY).click();
  await expect(page.locator('#f_btask .btaskq')).toHaveText('Link this BT name to Eli Nash?');
  await expect(page.locator('#f_btask .btaskname')).toHaveText(ELI_RAY);
  await page.click('#f_btyes');
  expect(await chips(page)).toEqual([ELI_RAY]);
  await expect(page.locator('#f_btpick')).toHaveCount(0);                   // linking closes the list, as before
  await page.click('#f_save');
  await expect.poll(() => saves(state).length).toBe(1);
  expect(saves(state)[0].bt_names).toEqual([ELI_RAY]);
  expect(calls.errors).toEqual([]);
});

test('link screen: the button names the person and follows the name as it is typed; with no name it reads Link a BT name… and the check says "this card"', async ({ page }) => {
  const state = lworld(); await open(page, state, { go: false });
  await editCard(page, 'C05');
  await expect(page.locator('#f_btlink')).toHaveText('Link a BT name to Eli Nash…');
  expect(await looseNames(page, ['Eli Nash'])).toEqual([]);
  await page.fill('#f_name', 'Eli Ray');
  await expect(page.locator('#f_btlink')).toHaveText('Link a BT name to Eli Ray…');
  await page.fill('#f_name', '');
  await expect(page.locator('#f_btlink')).toHaveText('Link a BT name…');
  await openPick(page);
  await expect(page.locator('#f_btpick .btpickhead')).toHaveCount(0);       // no name: nothing can look like it
  await exactPick(page, AMY).click();
  await expect(page.locator('#f_btask .btaskq')).toHaveText('Link this BT name to this card?');
  await expect(page.locator('#f_btask .btaskname')).toHaveText(AMY);
});

test('link screen: the limit line shows while the list is open and on a card holding 4 names (Link off), and not otherwise', async ({ page, browser }) => {
  const state = lworld();
  state.crew.push({ id: 'C08', name: 'Fay Four', rev: 1, pending: false, archived: false, on_call: true, bt_names: ['H2B - Fay Four', 'S - Fay Four', 'D - Fay Four', 'EO - Fay Four'] });
  await open(page, state, { go: false });
  await editCard(page, 'C05');
  await expect(page.locator('#f_btlink')).toBeEnabled();
  await expect(page.locator('#f_btlimit')).toHaveCount(0);
  await openPick(page);
  await expect(page.locator('#f_btlimit')).toHaveText(LIMIT_EN);
  await page.click('#f_btlink');                                            // closes the list
  await expect(page.locator('#f_btlimit')).toHaveCount(0);
  const p2 = await browser.newPage();
  try {
    await open(p2, state, { go: false });
    await editCard(p2, 'C08');
    await expect(p2.locator('#f_btlink')).toBeDisabled();
    await expect(p2.locator('#f_btlimit')).toHaveText(LIMIT_EN);
  } finally { await p2.close(); }
});

test('link screen: Never link is off the names; Matt\'s own closed section lists the same names A-Z with Never link, the list open or not', async ({ page }) => {
  const state = lworld(); await open(page, state, { go: false });
  await editCard(page, 'C05');
  await expect(page.locator('#f_btlink')).toBeEnabled();
  await expect(page.locator('#f_btneverpick')).toHaveCount(1);             // there with the list closed
  expect(await page.locator('#f_btneverpick').evaluate((e) => e.open)).toBe(false);
  await expect(page.locator('#f_btneverpick summary')).toHaveText('Never link a BT name…');
  await openPick(page);
  await expect(page.locator('#f_btpick [data-btnever]')).toHaveCount(0);   // never beside a name in the pick list
  await openNeverPick(page);
  expect(await page.locator('#f_btneverpick .btname').allTextContents()).toEqual([ELI_NASHTON, AMY, CAT, ELI, ZED, ELI_RAY]);   // plain A-Z
  await expect(page.locator('#f_btneverpick [data-btnever]')).toHaveCount(6);
  expect(await page.locator('#f_btneverpick .btname').first().getAttribute('data-no-es')).not.toBeNull();
});

test('link screen: a Never link on the name being asked about closes the check, and the list comes back without it', async ({ page }) => {
  const state = lworld(), calls = await open(page, state, { go: false });
  await editCard(page, 'C05');
  await openPick(page);
  await exactPick(page, CAT).click();
  await expect(page.locator('#f_btask')).toBeVisible();
  await openNeverPick(page);
  await neverBtn(page, 'Cat').click();
  await expect(page.locator('#f_btnever summary')).toHaveText('Never linked (1)');
  await expect(page.locator('#f_btask')).toHaveCount(0);
  expect(await pickNames(page)).toEqual([ELI, ELI_RAY, ELI_NASHTON, AMY, ZED]);
  expect(nevers(calls)).toEqual([{ action: 'setBtNever', token: 'tok-matt', name: CAT, never: true }]);
  expect(await chips(page)).toEqual([]);
  expect(saves(state)).toEqual([]);
});

test('link screen in Spanish: the button, the headings, the limit line, the check and its buttons, and the section read Spanish; names stay as typed', async ({ page }) => {
  const state = lworld(); await open(page, state, { go: false, lang: 'es' });
  await editCard(page, 'C05');
  await expect(page.locator('#f_btlink')).toHaveText('Vincular un nombre de BT a Eli Nash…');
  expect(await looseNames(page, ['Eli Nash'])).toEqual([]);
  await expect(page.locator('#f_btneverpick summary')).toHaveText('No vincular nunca un nombre de BT…');
  await openPick(page);
  expect(await page.locator('#f_btpick .btpickhead').allTextContents()).toEqual(['Parece esta persona', 'Otros nombres de BT']);
  await expect(page.locator('#f_btlimit')).toHaveText('La mayoría tiene 1 nombre en BT. Hasta 4 si BT lo escribe de más de una forma.');
  expect(await pickNames(page)).toEqual([ELI, ELI_RAY, ELI_NASHTON, AMY, CAT, ZED]);
  await exactPick(page, ELI).click();
  await expect(page.locator('#f_btask .btaskq')).toHaveText('¿Vincular este nombre de BT a Eli Nash?');
  await expect(page.locator('#f_btask .btaskname')).toHaveText(ELI);
  expect(await looseNames(page, ['Eli Nash', ELI])).toEqual([]);
  await expect(page.locator('#f_btyes')).toHaveText('Vincular');
  await expect(page.locator('#f_btno')).toHaveText('Cancelar');
  await page.click('#f_btno');
  await page.fill('#f_name', '');
  await expect(page.locator('#f_btlink')).toHaveText('Vincular un nombre de BT…');
  await exactPick(page, AMY).click();
  await expect(page.locator('#f_btask .btaskq')).toHaveText('¿Vincular este nombre de BT a esta tarjeta?');
  await expect(page.locator('#f_btask .btaskname')).toHaveText(AMY);
});

test('link screen at 320 px: the headings and the check with a long name have no sideways scroll, light and dark', async ({ page, browser }) => {
  const LONGME = 'H2B - Eli Maximiliano Bartholomew Longname-Nash';    // looks like Eli Nash: eli, nash both there
  for (const dark of [false, true]) {
    const p = dark ? await browser.newPage() : page;
    try {
      const state = eworld(); state.weeks[''].unlinked = [LONGME, 'H2B - Wolfeschlegelstein Longname Spare Person', ZED];
      await open(p, state, { go: false, width: 320, dark });
      await editCard(p, 'C05');
      await openPick(p);
      await expect(p.locator('#f_btpick .btpickhead')).toHaveCount(2);
      const over = () => p.evaluate(() => { const d = document.getElementById('dlg'); return Math.max(d.scrollWidth - d.clientWidth, document.documentElement.scrollWidth - document.documentElement.clientWidth); });
      expect(await over()).toBeLessThanOrEqual(0);
      await exactPick(p, LONGME).click();
      await expect(p.locator('#f_btask .btaskname')).toHaveText(LONGME);
      expect(await over()).toBeLessThanOrEqual(0);
      const btns = await p.locator('#f_btyes, #f_btno').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
      for (const h of btns) expect(h).toBeGreaterThanOrEqual(36);               // a thumb-sized Link and Cancel
    } finally { if (dark) await p.close(); }
  }
});

// ---------- Matt's overtime email boxes (H2B overtime email, 12/19/26, shell 120) ----------
// getWeekHours carries `overtime` for Matt only: { to: [address], heads_h: number | null, state: null | { sent_at, failing_since, why } }.
// Worked on paper: failing_since '2026-12-18T16:14' is Fri 12/18 (12/6/2026 is a Sunday, + 12 days = Friday 12/18), 4:14 PM.
const OT = (o = {}) => ({ to: ['chris@example.com'], heads_h: 36, state: null, ...o });
const FAILING = (why) => ({ sent_at: null, failing_since: '2026-12-18T16:14', why });

test('overtime boxes: Matt sees them filled from the reply', async ({ page }) => {
  const state = world(); state.overtime = OT({ to: ['chris@example.com', 'ops@example.com'], heads_h: 34.5 });
  await open(page, state);
  await expect(page.locator('#hrs_ot')).toBeVisible();
  await expect(page.locator('label[for="ot_to"]')).toHaveText('Overtime email to:');
  await expect(page.locator('label[for="ot_heads"]')).toHaveText('Heads-up at:');
  await expect(page.locator('#ot_to')).toHaveValue('chris@example.com, ops@example.com');
  await expect(page.locator('#ot_heads')).toHaveValue('34.5');
  await expect(page.locator('#ot_heads')).toHaveAttribute('type', 'number');
  await expect(page.locator('#ot_heads')).toHaveAttribute('step', '0.1');
  await expect(page.locator('#ot_save')).toBeVisible();
  await expect(page.locator('#ot_state')).toHaveCount(0);
});

test('overtime boxes: a dispatcher sees none', async ({ page }) => {
  const state = world(); state.overtime = OT();   // the fake leaves `overtime` out of a dispatcher's reply, as the server does
  await open(page, state, { token: 'tok-disp' });
  await expect(page.locator('#hrs_head')).toBeVisible();
  await expect(page.locator('#ot_to')).toHaveCount(0);
  await expect(page.locator('#ot_heads')).toHaveCount(0);
  await expect(page.locator('#ot_save')).toHaveCount(0);
  await expect(page.locator('#hrs_ot')).toHaveCount(0);
});

test('overtime boxes: Save sends the addresses and the number', async ({ page }) => {
  const state = world(); state.overtime = OT({ to: [], heads_h: null });
  const calls = await open(page, state);
  await page.locator('#ot_to').fill('  chris@example.com ,, ops@example.com,  ');
  await page.locator('#ot_heads').fill('34');
  await page.locator('#ot_save').click();
  await expect.poll(() => calls.filter((c) => c.body.action === 'setOtSettings').length).toBe(1);
  const sent = calls.find((c) => c.body.action === 'setOtSettings').body;
  expect({ to: sent.to, heads_h: sent.heads_h }).toEqual({ to: ['chris@example.com', 'ops@example.com'], heads_h: 34 });
  expect(typeof sent.heads_h).toBe('number');
  // Redrawn from the reply: the boxes show the saved values, the Save button is back on.
  await expect(page.locator('#ot_to')).toHaveValue('chris@example.com, ops@example.com');
  await expect(page.locator('#ot_heads')).toHaveValue('34');
  await expect(page.locator('#ot_save')).toBeEnabled();
});

test('overtime boxes: a blank heads-up sends null', async ({ page }) => {
  const state = world(); state.overtime = OT({ heads_h: 36 });
  const calls = await open(page, state);
  await page.locator('#ot_heads').fill('');
  await page.locator('#ot_save').click();
  await expect.poll(() => calls.filter((c) => c.body.action === 'setOtSettings').length).toBe(1);
  const sent = calls.find((c) => c.body.action === 'setOtSettings').body;
  expect(sent.heads_h).toBeNull();
  expect(sent.to).toEqual(['chris@example.com']);
  await expect(page.locator('#ot_heads')).toHaveValue('');
});

test('overtime boxes: a refusal shows the server\'s reason and keeps what was typed', async ({ page }) => {
  const state = world(); state.overtime = OT(); state.otRefuse = 'Heads-up must be under 40 hours';
  await open(page, state);
  await page.locator('#ot_heads').fill('39.5');
  await page.locator('#ot_save').click();
  await expect(page.locator('#toast')).toHaveText('Heads-up must be under 40 hours');
  await expect(page.locator('#ot_heads')).toHaveValue('39.5');
  await expect(page.locator('#ot_save')).toBeEnabled();
});

test('overtime boxes: the state line shows only when failing, with its words and time', async ({ page }) => {
  // Not failing: a state with only sent_at shows nothing.
  const quiet = world(); quiet.overtime = OT({ state: { sent_at: '2026-12-18T16:05:12', failing_since: null, why: null } });
  await open(page, quiet);
  await expect(page.locator('#ot_to')).toBeVisible();
  await expect(page.locator('#ot_state')).toHaveCount(0);
});

for (const [why, words] of [
  ['signin', 'Overtime email: not sent since Fri 12/18 4:14 PM: Matt signs in to Microsoft again.'],
  ['denied', 'Overtime email: not sent since Fri 12/18 4:14 PM: Microsoft refused it (ask Titan IT about Mail.Send).'],
  ['retry', 'Overtime email: not sent since Fri 12/18 4:14 PM: trying again every 15 min.'],
  ['failed', 'Overtime email: not sent since Fri 12/18 4:14 PM: Microsoft would not take it (check the addresses).'],
]) {
  test('overtime boxes: failing (' + why + ') shows the state line', async ({ page }) => {
    const state = world(); state.overtime = OT({ state: FAILING(why) });
    await open(page, state);
    await expect(page.locator('#ot_state')).toBeVisible();
    await expect(page.locator('#ot_state')).toHaveText(words);
  });
}

test('overtime boxes: Spanish reads the labels and the state line; the addresses stay as typed', async ({ page }) => {
  const state = world(); state.overtime = OT({ state: FAILING('retry') });
  await open(page, state, { lang: 'es' });
  await expect(page.locator('label[for="ot_to"]')).toHaveText('Correo de horas extra para:');
  await expect(page.locator('label[for="ot_heads"]')).toHaveText('Aviso a las:');
  await expect(page.locator('#ot_state')).toHaveText('Correo de horas extra: sin enviar desde el vie 12/18 a las 4:14 PM: se vuelve a intentar cada 15 min.');
  await expect(page.locator('#ot_to')).toHaveValue('chris@example.com');
});

test('overtime boxes: a permanent failure (failed) is Spanish too (final-fix item 1)', async ({ page }) => {
  // Paper: why 'failed' = Graph refused the email for good (e.g. a bad address); Matt must see a line, in Spanish on a Spanish phone.
  const state = world(); state.overtime = OT({ state: FAILING('failed') });
  await open(page, state, { lang: 'es' });
  await expect(page.locator('#ot_state')).toHaveText('Correo de horas extra: sin enviar desde el vie 12/18 a las 4:14 PM: Microsoft no lo aceptó (revisa las direcciones).');
});

test('overtime boxes: addresses split on commas, semicolons and spaces (final-fix item 2, R16)', async ({ page }) => {
  // Paper: "a@example.com; b@example.com  c@example.com,d@example.com" is FOUR addresses once split on [,;\s]+.
  const state = world(); state.overtime = OT({ to: [], heads_h: null });
  const calls = await open(page, state);
  await page.locator('#ot_to').fill(' a@example.com; b@example.com  c@example.com,d@example.com ;');
  await page.locator('#ot_save').click();
  await expect.poll(() => calls.filter((c) => c.body.action === 'setOtSettings').length).toBe(1);
  expect(calls.find((c) => c.body.action === 'setOtSettings').body.to).toEqual(['a@example.com', 'b@example.com', 'c@example.com', 'd@example.com']);
});

test('overtime boxes: at 320 px nothing scrolls sideways and the address box and Save are inside the screen, light and dark (final-fix item 7, R17)', async ({ page, browser }) => {
  for (const dark of [false, true]) {
    const p = dark ? await (await browser.newContext()).newPage() : page;
    const state = world(); state.overtime = OT({ to: ['chris@example.com', 'ops@example.com', 'billing@example.com'], heads_h: 34.5, state: FAILING('failed') });
    await open(p, state, { width: 320, dark });
    await expect(p.locator('#ot_save')).toBeVisible();
    const m = await p.evaluate(() => {
      const r = (id) => { const b = document.getElementById(id).getBoundingClientRect(); return { l: b.left, r: b.right }; };
      return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, to: r('ot_to'), save: r('ot_save') };
    });
    expect(m.sw, 'dark=' + dark).toBeLessThanOrEqual(m.cw);
    for (const b of [m.to, m.save]) { expect(b.l).toBeGreaterThanOrEqual(0); expect(b.r).toBeLessThanOrEqual(m.cw); }
  }
});
