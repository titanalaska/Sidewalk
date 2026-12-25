// The crew reminder's two questions (Matt, 12/21/26): a forgotten Left, asked on the next Arrived, and missing bags and buckets, asked after
// a Left. The real page over file://, a small fake backend with the server's order of checks (snow-app-script Code.js siteMark_ /
// saveAmounts_) that calls the app's own shared openVisit / leftShift / amountsSaved. Made-up sites and people only.
//
// The world, worked on paper. It is 2:10 AM on 10/3, shift night-2026-10-02, storm ST-1 open. Jordan Demo (C03) is a member of route N1 =
// S1 Big Clinic, S2 Bank, S3 Heated Hall (its one walk is heated: nothing is ever put down there). Alex Test (C01) leads it.
const { test, expect } = require('./no-real-weather.js');
const path = require('path');
const url = require('url');
const SL = require('../lib/shiftlog.js');
const LOG_FIELDS = require('./log-fields.js');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const { isSnow } = require('./snow-url.js');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');
const CLOCK = '2026-10-03T02:10:00-08:00';
const SHIFT = 'night-2026-10-02';
const at = (hhmm) => '2026-10-03T' + hhmm + ':00.000-08:00';

const PEOPLE = { 'tok-jordan': { name: 'Jordan Demo', role: 'crew', crew_id: 'C03' }, 'tok-matt': { name: 'Matthew', role: 'admin', crew_id: null },
  'tok-disp': { name: 'Jordan Demo', role: 'admin', crew_id: 'C03' } };   // a card marked Dispatcher: an admin who is on a route
const mark = (n, site, state, when, extra) => ({ id: 'L-' + n, seq: n, storm_id: 'ST-1', shift_id: SHIFT, site_id: site, zone_id: '*', state, note: '',
  by_key: 'C03', by_name: 'Jordan Demo', at: at(when), off_route: false, snowing_warned: false, undoes: null, batch: null, ...(extra || {}) });
const cleared = (n, site, zone, when) => mark(n, site, 'cleared', when, { zone_id: zone });
const card = (n, site, bags, buckets, extra) => ({ id: 'V-' + n, seq: n, storm_id: 'ST-1', shift_id: SHIFT, site_id: site, at: at('01:50'), depth_in: '', materials_used: '',
  shoveled: '', ice_melt_bags: bags, sand_buckets: buckets, equipment: {}, machines: [], by_key: 'C01', by_name: 'Alex Test', ...(extra || {}) });
const world = (log = [], visits = []) => ({
  now: at('02:10'),
  crew: [{ id: 'C01', name: 'Alex Test', rev: 1 }, { id: 'C03', name: 'Jordan Demo', rev: 1 }],
  routes: [{ id: 'R1', name: 'N1', rev: 1, site_ids: ['S1', 'S2', 'S3'] }],
  sites: [{ id: 'S1', name: 'Big Clinic', rev: 1 }, { id: 'S2', name: 'Bank', rev: 1 }, { id: 'S3', name: 'Heated Hall', rev: 1 }],
  zones: [{ id: 'Z1', site_id: 'S1', type: 'sidewalk', name: 'Front walk', rev: 1 }, { id: 'Z2', site_id: 'S2', type: 'sidewalk', name: 'Door walk', rev: 1 },
    { id: 'Z3', site_id: 'S3', type: 'heated', name: 'Ramp', rev: 1 }],
  post: { id: 'P1', rev: 1, shift: SHIFT, posted_at: at('00:00'), routes: [{ id: 'R1', name: 'N1',
    sites: [{ id: 'S1', name: 'Big Clinic' }, { id: 'S2', name: 'Bank' }, { id: 'S3', name: 'Heated Hall' }], lead: 'C01', members: ['C03'] }],
    people: { C01: { name: 'Alex Test', shifts: {} }, C03: { name: 'Jordan Demo', shifts: {} } } },
  storms: [{ id: 'ST-1', seq: 1, kind: 'start', storm_id: 'ST-1', at: at('00:00'), by_name: 'Matthew' }],
  log, visits,
});
// Big Clinic: arrived 1:30, its walk cleared 1:40, never Left. The usual start.
const openClinic = () => world([mark(1, 'S1', 'arrived', '01:30'), cleared(2, 'S1', 'Z1', '01:40')]);

function fakeSnow(state) {
  // Who the Board has where (state.board, crew id -> route id): onRoute_ / offRoute_ read the Board, not the Post. Everyone is on R1.
  const boardRoute = (id) => state.routes.find((r) => r.id === ({ C01: 'R1', C03: 'R1', ...state.board })[id]);
  return (body) => {
    const v = { version: 'heatoff-1', action: body.action };
    const me = PEOPLE[body.token];
    if (!me) return { ok: false, code: 'signin', reason: 'Session expired. Sign in again.', ...v };
    const refuse = (code, reason) => ({ ok: false, code, reason, ...v });
    const shown = (r) => (me.role === 'admin' ? r : Object.fromEntries(LOG_FIELDS.map((k) => [k, r[k] === undefined ? null : r[k]])));
    if (body.action === 'bootstrap') return { ok: true, me, sites: state.sites, routes: state.routes, zones: state.zones, crew: state.crew, post: state.post, moves: [], callouts: [], gear: [], ...v };
    if (body.action === 'getZones') return { ok: true, zones: state.zones, ...v };
    if (body.action === 'getPost') return { ok: true, post: state.post, ...v };
    if (body.action === 'getShiftLog') {
      const out = { ok: true, cursor: { posts: 0 }, reset: { posts: false }, posts: [], ...v };
      [['log', state.log], ['storms', state.storms], ['visits', state.visits], ['trucks', []], ['sheets', []]].forEach(([t, rows]) => {
        const cur = Math.max(0, Math.floor(Number((body.cursor || {})[t]) || 0));
        out[t] = rows.slice(Math.min(cur, rows.length)).map((r) => (t === 'log' ? shown(r) : r));
        out.cursor[t] = rows.length; out.reset[t] = false;
      });
      return out;
    }
    const st = SL.stormState(state.storms), now = SL.shiftFor(state.now, state.storms);
    const offRoute = (siteId) => me.role !== 'admin' && !(boardRoute(me.crew_id) && boardRoute(me.crew_id).site_ids.includes(siteId));
    const addMark = (extra) => {
      const n = state.log.length + 1;
      const row = mark(n, body.site_id, body.kind, '00:00', { by_key: me.crew_id || 'admin', by_name: me.name, at: state.now, off_route: offRoute(body.site_id), ...extra });
      state.log.push(row);
      return { ok: true, record: shown(row), ...v };
    };
    if (body.action === 'siteMark') {
      if (!st.open) return refuse('invalid', 'No storm is open');
      if (body.kind !== 'arrived' && body.kind !== 'left') return refuse('invalid', 'Arrived or Left');
      if (!state.sites.some((s) => s.id === body.site_id && !s.archived)) return refuse('invalid', 'Unknown site');
      if (me.role !== 'admin' && !boardRoute(me.crew_id)) return refuse('forbidden', 'That site is not on your route');
      const timed = body.left_at !== undefined;
      const PICK = 'Pick a time after you arrived and before now', CHANGED = 'That visit has changed since. Matt can set the time.';
      if (timed && (body.kind !== 'left' || typeof body.arrived !== 'string' || !body.arrived)) return refuse('invalid', PICK);
      const before = now.startsWith('day-') ? [SHIFT, 'day-2026-10-02'] : ['day-2026-10-02', 'night-2026-10-01'];
      const shiftId = body.kind === 'left' ? SL.leftShift(state.log, st.storm_id, body.site_id, now, before[0], before[1], () => true) : now;
      const latest = SL.latestMark(state.log, st.storm_id, body.site_id, shiftId);
      let named = null;
      if (timed) {
        named = state.log.find((r) => r.id === body.arrived && r.site_id === body.site_id && r.state === 'arrived');
        if (!named || named.shift_id !== shiftId) return refuse('conflict', CHANGED);
        if (latest && latest.state === 'left' && Number(latest.seq) > Number(named.seq)) return { ok: true, record: shown(latest), ...v };
        const open = SL.openVisit(state.log, st.storm_id, body.site_id, shiftId);
        if (!open || open.id !== named.id) return refuse('conflict', CHANGED);
      }
      const crewOverHelper = body.kind === 'arrived' && latest && latest.state === 'arrived' && latest.off_route === true && !offRoute(body.site_id);
      if (latest && latest.state === body.kind && !crewOverHelper) return { ok: true, record: shown(latest), ...v };
      if (body.kind === 'left' && latest && latest.state === 'arrived' && latest.off_route !== true && offRoute(body.site_id)) {
        return refuse('conflict', "That site's own crew is still there");
      }
      if (!timed) return addMark({ shift_id: shiftId });
      // timedLeftAt_: by the minute, not before the Arrived's and at most 2 ahead of the server's.
      const t = Date.parse(body.left_at), min = (ms) => Math.floor(ms / 60000);
      if (isNaN(t) || min(t) < min(Date.parse(named.at)) || min(t) - min(Date.parse(state.now)) > 2) return refuse('invalid', PICK);
      return addMark({ shift_id: shiftId, at: body.left_at, said_at: state.now });
    }
    if (body.action === 'undoSiteMark') {
      const named = state.log.find((r) => r.id === body.target);
      if (!named) return refuse('conflict', 'No Left to take back');
      return addMark({ state: body.kind + '_undone', undoes: named.id, shift_id: named.shift_id });
    }
    if (body.action === 'saveAmounts') {
      const blank = (x) => x === undefined || x === null || x === '';
      const quarter = (x) => Number.isFinite(Number(x)) && Number(x) >= 0 && Number.isInteger(Number(x) * 4);
      if (!blank(body.ice_melt_bags) && !quarter(body.ice_melt_bags)) return refuse('invalid', 'Bags must be in quarters (0.25, 0.5, 0.75 \u2026)');
      if (!blank(body.sand_buckets) && !quarter(body.sand_buckets)) return refuse('invalid', 'Buckets must be in quarters (0.25, 0.5, 0.75 \u2026)');
      if (blank(body.ice_melt_bags) && blank(body.sand_buckets)) return refuse('invalid', 'Type bags or buckets, or tap None used');
      if (!st.open) return refuse('invalid', 'No storm is open');
      if (!state.sites.some((s) => s.id === body.site_id)) return refuse('invalid', 'Unknown site');
      if (body.shift_id !== now) return refuse('conflict', 'The shift changed, so nothing was saved');
      const saved = SL.amountsSaved(state.visits, st.storm_id, body.site_id, now);
      if (saved) return { ok: true, already: true, record: saved, ...v };
      const n = state.visits.length + 1;
      const row = card(n, body.site_id, blank(body.ice_melt_bags) ? '' : Number(body.ice_melt_bags), blank(body.sand_buckets) ? '' : Number(body.sand_buckets),
        { at: state.now, by_key: me.crew_id, by_name: me.name });
      state.visits.push(row);
      return { ok: true, record: row, ...v };
    }
    if (body.action === 'saveVisit') {
      // saveVisit_: bags, buckets and Shoveled left out keep the saver's previous card's answer; '' or null clears.
      const shiftId = body.shift_id || now, mine = me.crew_id || 'admin';
      const prev = SL.visitTotals(state.visits, body.site_id, shiftId).cards.find((c) => c.by_key === mine);
      const keep = (x, k) => (x === undefined ? (prev ? prev[k] : '') : (x === null ? '' : x));
      const n = state.visits.length + 1;
      const row = card(n, body.site_id, keep(body.ice_melt_bags, 'ice_melt_bags'), keep(body.sand_buckets, 'sand_buckets'),
        { shift_id: shiftId, at: state.now, by_key: mine, by_name: me.name, depth_in: body.depth_in, materials_used: body.materials_used,
          shoveled: keep(body.shoveled, 'shoveled'), equipment: body.equipment, machines: body.machines });
      state.visits.push(row);
      return { ok: true, record: row, ...v };
    }
    return refuse('error', 'not in the fake: ' + body.action);
  };
}

// o.lose(body): the server does the work and the reply is lost. o.fail(body): the call never reaches it. o.hold(body): a promise the reply waits on.
async function openStorm(page, w, o = {}) {
  const calls = [];
  await page.clock.install({ time: new Date(o.clock || CLOCK) });
  const fake = fakeSnow(w);
  await page.route(isSnow, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push({ body });
    if (o.fail && o.fail(body)) return route.abort();
    const reply = fake(body);
    if (o.hold) await o.hold(body);
    if (o.lose && o.lose(body)) return route.abort();
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(reply) });
  });
  await page.route(isInv, (route) => route.fulfill({ contentType: 'application/json', body: '{"profiles":[]}' }));
  await page.addInitScript(([token, lang]) => { localStorage.setItem('titan-snow-token', token); if (lang) localStorage.setItem('snow-lang', lang); }, [o.token || 'tok-jordan', o.lang || '']);
  await page.goto(PAGE);
  await toStorm(page, o.token, o.others);
  return calls;
}
async function toStorm(page, token, others) {
  await page.click('nav [data-tab="storm"]');
  if (others) await page.click('#otherRoutes'); // no fresh Post: every route is behind Other routes
  if (token === 'tok-matt' || token === 'tok-disp') await page.locator('[data-openroute="R1"]').click();
  await expect(page.locator('[data-shiftsite="S1"]')).toBeVisible();
  await expect(page.locator('#stormhead')).toContainText(/Storm open|Tormenta/);
}

const panel = (page) => page.locator('#ca_panel');
// A closed dialog keeps its last window in the page: text is only asked of a window that is open.
const shown = (page) => page.locator('#ca_panel:visible');
const arrive = (page, site) => page.locator('[data-arrived="' + site + '"]').click();
const leave = (page, site) => page.locator('[data-left="' + site + '"]').click();
// The card's own proof that the tap was answered: the Undo of that mark is offered. The question, if any, has opened by then (same turn).
const answered = (page, site, kind) => expect(page.locator('[data-markundo="' + site + ':' + kind + '"]')).toBeVisible();
const sent = (calls, action) => calls.filter((c) => c.body.action === action).map((c) => c.body);
const timedLefts = (calls) => sent(calls, 'siteMark').filter((b) => b.left_at !== undefined);
const kept = (page) => page.evaluate(() => localStorage.getItem('snow-asked'));
const without = (body) => { const { token, ...rest } = body; return rest; };
const toast = (page) => page.locator('#toast');
// Closing a window pops the Back stack with history.go, which cancels a reload started before it lands.
const backSettled = (page) => page.waitForFunction(() => !((history.state && history.state.snow) || []).length);
const pollNow = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

// ---- 1, 2: the amounts question ----

test('Left with a walk cleared and no card asks; Save sends exactly the site, the shift and the two numbers, and closes', async ({ page }) => {
  const w = openClinic();
  const calls = await openStorm(page, w);
  await leave(page, 'S1');
  await expect(shown(page)).toContainText('How much did you put down here?');
  await expect(shown(page)).toContainText('Big Clinic');
  await expect(page.locator('#ca_bags')).toHaveAttribute('inputmode', 'decimal');
  await expect(page.locator('#ca_buckets')).toHaveAttribute('inputmode', 'decimal');
  await page.fill('#ca_bags', '2');
  await page.fill('#ca_buckets', '0.25');
  await page.click('[data-casave]');
  await expect(panel(page)).toBeHidden();
  expect(sent(calls, 'saveAmounts').map(without)).toEqual([{ action: 'saveAmounts', site_id: 'S1', shift_id: SHIFT, ice_melt_bags: 2, sand_buckets: 0.25 }]);
  await expect(toast(page)).toHaveText('Bags and buckets saved');
  // an ordinary Left leaves left_at out altogether
  expect(sent(calls, 'siteMark').map(without)).toEqual([{ action: 'siteMark', site_id: 'S1', kind: 'left' }]);
});

test('None used sends 0 and 0; Save with both boxes empty sends nothing and says so; one box alone leaves the other blank', async ({ page }) => {
  const w = openClinic();
  const calls = await openStorm(page, w);
  await leave(page, 'S1');
  await page.click('[data-casave]');
  await expect(page.locator('#ca_msg')).toHaveText('Type bags or buckets, or tap None used');
  expect(sent(calls, 'saveAmounts')).toHaveLength(0);
  await page.fill('#ca_bags', '0.1');   // not a quarter
  await page.click('[data-casave]');
  await expect(page.locator('#ca_msg')).toHaveText('Bags must be in quarters (0.25, 0.5, 0.75 \u2026)');
  expect(sent(calls, 'saveAmounts')).toHaveLength(0);
  await page.click('[data-canone]');
  await expect(panel(page)).toBeHidden();
  expect(sent(calls, 'saveAmounts').map(without)).toEqual([{ action: 'saveAmounts', site_id: 'S1', shift_id: SHIFT, ice_melt_bags: 0, sand_buckets: 0 }]);
});

test('one box filled: the other is sent blank, never 0', async ({ page }) => {
  const calls = await openStorm(page, openClinic());
  await leave(page, 'S1');
  await page.fill('#ca_buckets', '1.5');
  await page.click('[data-casave]');
  await expect(panel(page)).toBeHidden();
  expect(sent(calls, 'saveAmounts').map((b) => [b.ice_melt_bags, b.sand_buckets])).toEqual([['', 1.5]]);
});

// ---- 3: no question ----

const quiet = async (page, site) => { await answered(page, site, 'left'); await expect(panel(page)).toHaveCount(0); };

test('no question: somebody already saved the amounts', async ({ page }) => {
  const w = openClinic(); w.visits = [card(1, 'S1', 2, '')];
  await openStorm(page, w);
  await leave(page, 'S1');
  await quiet(page, 'S1');
});
test('no question: only Arrived and Left, no walk marked', async ({ page }) => {
  await openStorm(page, world([mark(1, 'S1', 'arrived', '01:30')]));
  await leave(page, 'S1');
  await quiet(page, 'S1');
});
test('no question: every walk at the site is heated', async ({ page }) => {
  await openStorm(page, world([mark(1, 'S3', 'arrived', '01:30'), mark(2, 'S3', 'checked', '01:40', { zone_id: 'Z3' })]));
  await leave(page, 'S3');
  await quiet(page, 'S3');
});
test('no question for an admin: not after a Left, and not on the next Arrived', async ({ page }) => {
  await openStorm(page, openClinic(), { token: 'tok-matt' });
  await arrive(page, 'S2');
  await answered(page, 'S2', 'arrived');
  await expect(panel(page)).toHaveCount(0);
  await leave(page, 'S1');
  await quiet(page, 'S1');
});
test('no question: the Left failed', async ({ page }) => {
  await openStorm(page, openClinic(), { fail: (b) => b.action === 'siteMark' });
  await leave(page, 'S1');
  await expect(page.locator('[data-markrow="S1"] .walk-fail')).toContainText('no signal');
  await expect(panel(page)).toHaveCount(0);
});
test('no question: a night Left answered after the 9 AM change is filed with the night', async ({ page }) => {
  let release; const held = new Promise((r) => { release = r; });
  const w = openClinic(); w.now = at('09:20'); // the server writes it after the change
  await openStorm(page, w, { hold: (b) => (b.kind === 'left' ? held : null) });
  await leave(page, 'S1');
  await expect.poll(() => w.log.filter((r) => r.state === 'left').map((r) => r.shift_id)).toEqual([SHIFT]);
  await page.clock.setSystemTime(new Date(at('09:20'))); // the phone is on the day shift when the answer lands (no timer fires: no time-out)
  release();
  await expect(page.locator('[data-left="S1"]')).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
});

// The shared cutover rule makes the card's own shift the phone's: a night Left answered in the day asks nothing for the day, even
// though a day-shift walk is already marked there with no amounts.
test('no question: a night Left answered after the change, at a site with a day walk already marked', async ({ page }) => {
  let release; const held = new Promise((r) => { release = r; });
  const w = openClinic(); w.now = at('09:20');
  w.log.push(mark(3, 'S1', 'cleared', '09:05', { zone_id: 'Z1', shift_id: 'day-2026-10-03', by_key: 'C01', by_name: 'Alex Test' }));
  await openStorm(page, w, { hold: (b) => (b.kind === 'left' ? held : null) });
  await leave(page, 'S1');
  await expect.poll(() => w.log.filter((r) => r.state === 'left').map((r) => r.shift_id)).toEqual([SHIFT]);
  await page.clock.setSystemTime(new Date(at('09:20')));
  release();
  await expect(page.locator('[data-left="S1"]')).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
});

// ---- no fresh Post: the phone cannot tell the route, so it asks and the server decides by the Board (R26) ----

test('no fresh Post: his own open Big Clinic is asked about on Arrived at Bank, and the timed Left saves', async ({ page }) => {
  const w = openClinic(); w.post.shift = 'day-2026-10-02'; // the Post is still the shift before's
  const calls = await openStorm(page, w, { others: true });
  await arrive(page, 'S2');
  await expect(shown(page)).toContainText('When did you leave Big Clinic?');
  await page.click('[data-caago="10"]');
  await expect(shown(page)).toContainText('How much did you put down here?');
  expect(timedLefts(calls)).toHaveLength(1);
  expect(w.log.filter((r) => r.state === 'left').map((r) => r.site_id)).toEqual(['S1']);
});

test('no question: a fresh Post has moved Big Clinic off his route', async ({ page }) => {
  const w = openClinic();
  w.post.routes = [{ id: 'R1', name: 'N1', sites: [{ id: 'S2', name: 'Bank' }, { id: 'S3', name: 'Heated Hall' }], lead: 'C01', members: ['C03'] },
    { id: 'R2', name: 'N2', sites: [{ id: 'S1', name: 'Big Clinic' }], lead: 'C01', members: [] }];
  w.routes = [{ id: 'R1', name: 'N1', rev: 1, site_ids: ['S2', 'S3'] }, { id: 'R2', name: 'N2', rev: 1, site_ids: ['S1'] }];
  await openStorm(page, w, { others: true }); // Big Clinic is on the other route now
  await arrive(page, 'S2');
  await answered(page, 'S2', 'arrived');
  await expect(panel(page)).toHaveCount(0);
});

// ---- 4: Skip ----

test('Skip saves nothing and is kept for that Left; the Left undone and tapped again asks about the new one', async ({ page }) => {
  const w = openClinic();
  const calls = await openStorm(page, w);
  await leave(page, 'S1');
  await page.click('[data-caskip]');
  await expect(panel(page)).toBeHidden();
  expect(sent(calls, 'saveAmounts')).toHaveLength(0);
  expect(JSON.parse(await kept(page))).toEqual(['amounts:L-3']);
  // the same Left after a poll: nothing is asked
  const before = sent(calls, 'getShiftLog').length;
  await pollNow(page);
  await expect.poll(() => sent(calls, 'getShiftLog').length).toBeGreaterThan(before);
  await expect(panel(page)).toBeHidden();
  await page.locator('[data-markundo="S1:left"]').click();
  await leave(page, 'S1');
  await expect(shown(page)).toContainText('How much did you put down here?');
});

// ---- 5, 6: the forgotten Left ----

test('Arrived at Bank with Big Clinic open asks about Big Clinic; 10 min ago saves 2:00 and the amounts follow', async ({ page }) => {
  const w = openClinic();
  const calls = await openStorm(page, w);
  await arrive(page, 'S2');
  await expect(shown(page)).toContainText('When did you leave Big Clinic?');
  await expect(page.locator('[data-caago]')).toHaveText(['Just now', '5 min ago', '10 min ago', '15 min ago', '30 min ago']);
  await page.click('[data-caago="10"]');
  await expect(shown(page)).toContainText('How much did you put down here?');
  await expect(shown(page)).toContainText('Big Clinic');
  const lefts = timedLefts(calls);
  expect(lefts).toHaveLength(1);
  expect(Object.keys(without(lefts[0])).sort()).toEqual(['action', 'arrived', 'kind', 'left_at', 'site_id']);
  expect(lefts[0]).toMatchObject({ site_id: 'S1', kind: 'left', arrived: 'L-1' });
  expect(lefts[0].left_at).toMatch(/^2026-10-03T02:00:\d\d/);
  await page.click('[data-caskip]');
  await expect(page.locator('#siteTimes-S1')).toContainText('Out 2:00 AM');
  // the bar an ordinary Left gives: Bank is arrived, so the next site nobody has started is Heated Hall
  await expect(page.locator('[data-shiftsite="S1"] [data-nextsite="S3"]')).toBeVisible();
});

test('a quick time that would land before the Arrived is not shown', async ({ page }) => {
  // arrived 1:58, now 2:10: Just now, 5 and 10 fit (2:00); 15 (1:55) and 30 do not
  await openStorm(page, world([mark(1, 'S1', 'arrived', '01:58')]));
  await arrive(page, 'S2');
  await expect(page.locator('[data-caago]')).toHaveText(['Just now', '5 min ago', '10 min ago']);
});

test('the window left open 7 minutes: 5 min ago counts from the tap, 2:12', async ({ page }) => {
  const w = openClinic();
  const calls = await openStorm(page, w);
  await arrive(page, 'S2');
  await expect(shown(page)).toContainText('When did you leave');
  await page.clock.fastForward('07:00');
  w.now = at('02:17');
  await page.click('[data-caago="5"]');
  await expect.poll(() => timedLefts(calls).length).toBe(1);
  expect(timedLefts(calls)[0].left_at).toMatch(/^2026-10-03T02:12:/);
});

test('a saved Left with nothing missing closes the window and says Left time saved', async ({ page }) => {
  const w = openClinic(); w.visits = [card(1, 'S1', 2, 1)];
  await openStorm(page, w);
  await arrive(page, 'S2');
  await page.click('[data-caago="0"]');
  await expect(panel(page)).toBeHidden();
  await expect(toast(page)).toHaveText('Left time saved');
});

// ---- 7: Still there ----

test('Still there saves nothing and is remembered past a reload; sign-out wipes it', async ({ page }) => {
  const w = openClinic();
  const calls = await openStorm(page, w);
  await arrive(page, 'S2');
  await page.click('[data-castill]');
  await expect(panel(page)).toBeHidden();
  expect(timedLefts(calls)).toHaveLength(0);
  expect(JSON.parse(await kept(page))).toEqual(['left:L-1']);
  await leave(page, 'S2');   // so that Big Clinic is the newest site still open
  await answered(page, 'S2', 'left');
  await backSettled(page);
  await page.reload();
  await toStorm(page);
  await arrive(page, 'S3');
  await answered(page, 'S3', 'arrived');
  await expect(panel(page)).toHaveCount(0);
  await page.click('#signout');
  await expect.poll(() => kept(page)).toBe(null);
});

test('Back or Escape closes the question and keeps nothing', async ({ page }) => {
  await openStorm(page, openClinic());
  await arrive(page, 'S2');
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  expect(await kept(page)).toBe(null);
  await leave(page, 'S2');
  await answered(page, 'S2', 'left');
  await arrive(page, 'S3');
  await expect(shown(page)).toContainText('When did you leave Big Clinic?');
  await page.goBack();
  await expect(panel(page)).toBeHidden();
  expect(await kept(page)).toBe(null);
  await expect(page.locator('[data-shiftsite="S1"]')).toBeVisible();
});

test('a partner tapped Arrived first: the row is theirs, and this phone is still asked about that site later', async ({ page }) => {
  const w = world();
  const calls = await openStorm(page, w);
  w.log.push(mark(1, 'S1', 'arrived', '01:30', { by_key: 'C01', by_name: 'Alex Test' }));   // the phone has not polled it
  await arrive(page, 'S1');
  await answered(page, 'S1', 'arrived');
  expect(JSON.parse(await kept(page))).toEqual(['arr:L-1']);
  await arrive(page, 'S2');
  await expect(shown(page)).toContainText('When did you leave Big Clinic?');
  expect(sent(calls, 'siteMark')).toHaveLength(2);
});

test('the Left at the last site is still on its way when Arrived lands: nothing is asked about it', async ({ page }) => {
  let release;
  const held = new Promise((r) => { release = r; });
  await openStorm(page, openClinic(), { hold: (b) => (b.kind === 'left' ? held : null) });
  await leave(page, 'S1');
  await arrive(page, 'S2');
  await answered(page, 'S2', 'arrived');
  await expect(panel(page)).toHaveCount(0);
  release();
});

// ---- 8: Pick a time ----

test('Pick a time: 01:40 is sent as 1:40; a time before the Arrived is refused in the window and nothing is sent', async ({ page }) => {
  const calls = await openStorm(page, openClinic());
  await arrive(page, 'S2');
  await expect(page.locator('#ca_time')).toBeHidden();
  await page.click('[data-capick]');
  await page.fill('#ca_time', '01:20');
  await page.click('[data-catime]');
  await expect(page.locator('#ca_msg')).toHaveText('Pick a time after you arrived and before now');
  expect(timedLefts(calls)).toHaveLength(0);
  await page.fill('#ca_time', '01:40');
  await page.click('[data-catime]');
  await expect.poll(() => timedLefts(calls).length).toBe(1);
  expect(timedLefts(calls)[0].left_at).toMatch(/^2026-10-03T01:40:00/);
});

test('a phone clock running behind: no quick button fits, and Pick a time and Still there are still there', async ({ page }) => {
  await openStorm(page, world([mark(1, 'S1', 'arrived', '02:15')]));   // the server's Arrived is ahead of this phone's 2:10
  await arrive(page, 'S2');
  await expect(shown(page)).toContainText('When did you leave');
  await expect(page.locator('[data-caago]')).toHaveCount(0);
  await expect(page.locator('[data-capick]')).toBeVisible();
  await expect(page.locator('[data-castill]')).toBeVisible();
});

// ---- 9: a lost reply ----

test('the reply is lost: no signal and Retry in the window; Retry sends the identical time and one Left row exists', async ({ page }) => {
  let drop = true;
  const w = openClinic();
  const calls = await openStorm(page, w, { lose: (b) => { if (drop && b.left_at !== undefined) { drop = false; return true; } return false; } });
  await arrive(page, 'S2');
  await page.click('[data-caago="5"]');
  await expect(page.locator('#ca_msg')).toContainText('Not saved: no signal');
  await expect(shown(page)).toContainText('When did you leave');
  await page.clock.fastForward('03:00');
  w.now = at('02:13');
  await page.click('[data-caretry]');
  await expect(shown(page)).toContainText('How much did you put down here?');
  const lefts = timedLefts(calls);
  expect(lefts).toHaveLength(2);
  expect(lefts[1]).toEqual(lefts[0]);
  expect(w.log.filter((r) => r.state === 'left')).toHaveLength(1);
});

test('the amounts reply is lost: Retry sends the identical numbers, one card exists, and it reads as saved', async ({ page }) => {
  let drop = true;
  const w = openClinic();
  const calls = await openStorm(page, w, { lose: (b) => { if (drop && b.action === 'saveAmounts') { drop = false; return true; } return false; } });
  await leave(page, 'S1');
  await page.fill('#ca_bags', '2');
  await page.click('[data-casave]');
  await expect(page.locator('#ca_msg')).toContainText('Not saved: no signal');
  await expect(page.locator('#ca_bags')).toHaveValue('2');
  await page.click('[data-caretry]');
  await expect(panel(page)).toBeHidden();
  const saves = sent(calls, 'saveAmounts');
  expect(saves).toHaveLength(2);
  expect(saves[1]).toEqual(saves[0]);
  expect(w.visits).toHaveLength(1);
  await expect(toast(page)).toHaveText('Bags and buckets saved');
});

test('a refusal shows inside the window with no Retry, and a conflict reads the log again', async ({ page }) => {
  const w = openClinic();
  const calls = await openStorm(page, w);
  await leave(page, 'S1');
  await expect(panel(page)).toBeVisible();
  w.now = at('09:30');   // the server is in the day shift now; the window was opened for the night
  const before = sent(calls, 'getShiftLog').length;
  await page.click('[data-canone]');
  await expect(page.locator('#ca_msg')).toHaveText('Not saved: The shift changed, so nothing was saved');
  await expect(page.locator('[data-caretry]')).toBeHidden();
  await expect(panel(page)).toBeVisible();
  await expect.poll(() => sent(calls, 'getShiftLog').length).toBeGreaterThan(before);
});

// ---- 10: somebody else first ----

test('a partner\u2019s Left lands first: the phone says who and when, and still asks the amounts', async ({ page }) => {
  const w = openClinic();
  await openStorm(page, w);
  await arrive(page, 'S2');
  await expect(panel(page)).toBeVisible();
  w.log.push(mark(w.log.length + 1, 'S1', 'left', '01:55', { by_key: 'C01', by_name: 'Alex Test' }));
  await page.click('[data-caago="5"]');
  await expect(shown(page)).toContainText('How much did you put down here?');
  await expect(shown(page)).toContainText('Already saved by Alex Test: 1:55 AM');
});

test('a partner\u2019s Left and amounts land first: the toast says who and when', async ({ page }) => {
  const w = openClinic(); w.visits = [card(1, 'S1', 2, 1)];
  await openStorm(page, w);
  await arrive(page, 'S2');
  await expect(panel(page)).toBeVisible();
  w.log.push(mark(w.log.length + 1, 'S1', 'left', '01:55', { by_key: 'C01', by_name: 'Alex Test' }));
  await page.click('[data-caago="5"]');
  await expect(panel(page)).toBeHidden();
  await expect(toast(page)).toHaveText('Already saved by Alex Test: 1:55 AM');
});

test('a partner\u2019s amounts land first: the phone says who and how much, and nothing is added', async ({ page }) => {
  const w = openClinic();
  await openStorm(page, w);
  await leave(page, 'S1');
  await expect(panel(page)).toBeVisible();
  w.visits.push(card(1, 'S1', 2, 1));
  await page.fill('#ca_bags', '3');
  await page.click('[data-casave]');
  await expect(panel(page)).toBeHidden();
  await expect(toast(page)).toHaveText('Already saved by Alex Test: 2 bags, 1 bucket');
  await expect(toast(page).locator('[data-no-es]')).toHaveText('Alex Test');
  expect(w.visits).toHaveLength(1);
});

// ---- 11, 12 ----

test('a Problem note being typed: no question opens, and the note is still there', async ({ page }) => {
  await openStorm(page, openClinic());
  await page.locator('[data-walk="S2|Z2"][data-state="problem"]').click();
  await page.fill('[data-note="S2|Z2"]', 'car in the way');
  await leave(page, 'S1');
  await quiet(page, 'S1');
  await expect(page.locator('[data-note="S2|Z2"]')).toHaveValue('car in the way');
  // the note put away, the next tap that finds something missing asks
  await page.locator('[data-cancelnote="S2|Z2"]').click();
  await page.locator('[data-markundo="S1:left"]').click();
  await leave(page, 'S1');
  await expect(panel(page)).toBeVisible();
});

test('the earlier site\u2019s save fails: the Arrived at Bank still stands', async ({ page }) => {
  const w = openClinic();
  await openStorm(page, w, { fail: (b) => b.left_at !== undefined });
  await arrive(page, 'S2');
  await page.click('[data-caago="0"]');
  await expect(page.locator('#ca_msg')).toContainText('Not saved: no signal');
  await page.keyboard.press('Escape');
  await answered(page, 'S2', 'arrived');
  await expect(page.locator('[data-left="S1"]')).toBeVisible();
  expect(w.log.filter((r) => r.state === 'left')).toHaveLength(0);
});

test('signed out while a save is out: the late answer does nothing', async ({ page }) => {
  let release;
  const held = new Promise((r) => { release = r; });
  const calls = await openStorm(page, openClinic(), { hold: (b) => (b.action === 'saveAmounts' ? held : null) });
  await leave(page, 'S1');
  await page.click('[data-canone]');
  await expect.poll(() => sent(calls, 'saveAmounts').length).toBe(1);
  await page.keyboard.press('Escape');
  await page.click('#signout');
  await expect(page.locator('#signout')).toBeHidden();
  const answer = page.waitForResponse((r) => (r.request().postData() || '').includes('saveAmounts'));
  release();
  await answer;
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
  await expect(toast(page)).toBeHidden();
  await expect(panel(page)).toBeHidden();
});

// ---- 13: a 320 px phone ----

for (const lang of ['en', 'es']) {
  test('both windows at 320 px (' + lang + '): no sideways scroll, every button 48 px or taller', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openStorm(page, openClinic(), { lang });
    const fits = async () => {
      const m = await page.evaluate(() => {
        const box = document.getElementById('dlgIn'), d = document.getElementById('dlg').getBoundingClientRect();
        const buttons = [...box.querySelectorAll('button')].filter((b) => b.offsetParent !== null);
        return { scroll: box.scrollWidth - box.clientWidth, left: d.left, right: d.right, low: buttons.map((b) => b.getBoundingClientRect().height).filter((h) => h < 48), n: buttons.length };
      });
      expect(m.scroll).toBeLessThanOrEqual(0);
      expect(m.left).toBeGreaterThanOrEqual(0);
      expect(m.right).toBeLessThanOrEqual(320);
      expect(m.low).toEqual([]);
      expect(m.n).toBeGreaterThan(2);
    };
    await arrive(page, 'S2');
    await expect(shown(page)).toContainText(lang === 'es' ? '\u00bfCu\u00e1ndo saliste de Big Clinic?' : 'When did you leave Big Clinic?');
    await page.click('[data-capick]');
    await fits();
    if (lang === 'es') await expect(page.locator('#ca_panel button:visible')).toHaveText(['Ahora mismo', 'Hace 5 min', 'Hace 10 min', 'Hace 15 min', 'Hace 30 min', 'Guardar', 'Todav\u00eda estoy ah\u00ed']);
    if (process.env.CA_SHOTS) for (const scheme of ['light', 'dark']) { await page.emulateMedia({ colorScheme: scheme }); await page.screenshot({ path: process.env.CA_SHOTS + '/left-' + lang + '-' + scheme + '.png' }); }
    await page.click('[data-caago="10"]');
    await expect(shown(page)).toContainText(lang === 'es' ? '\u00bfCu\u00e1nto pusiste aqu\u00ed?' : 'How much did you put down here?');
    await page.click('[data-casave]');   // nothing typed: the message shows
    await fits();
    if (lang === 'es') {
      await expect(page.locator('#ca_panel label')).toHaveText(['Bolsas', 'Cubetas']);
      await expect(page.locator('#ca_panel button:visible')).toHaveText(['Guardar', 'No us\u00e9 nada', 'Saltar']);
      await expect(page.locator('#ca_msg')).toHaveText('Escribe bolsas o cubetas, o toca No us\u00e9 nada');
    }
    if (process.env.CA_SHOTS) for (const scheme of ['light', 'dark']) { await page.emulateMedia({ colorScheme: scheme }); await page.screenshot({ path: process.env.CA_SHOTS + '/amounts-' + lang + '-' + scheme + '.png' }); }
  });
}

test('the other new words read Spanish too', async ({ page }) => {
  await openStorm(page, openClinic(), { lang: 'es' });
  const es = (s) => page.evaluate((x) => SnowEs.translateString(x), s);
  expect(await es('Left time saved')).toBe('Hora de salida guardada');
  expect(await es('Bags and buckets saved')).toBe('Bolsas y cubetas guardadas');
  expect(await es('Already saved by')).toBe('Ya lo guard\u00f3');
  expect(await es(': 2 bags, 1 bucket')).toBe(': 2 bolsas, 1 cubeta');
  expect(await es(': 0.25 buckets')).toBe(': 0.25 cubetas');
});

// ---- 14: the Still needed line on the site card (skipped questions, and the last site of the night) ----
//
// Worked on paper. A site looks finished when every walk that is not a curb item has a state, or the shown visit's latest mark is a
// Left. "Left time" is missing while an Arrived is open; "Bags and buckets" while a walk was tapped this shift, nobody saved a number
// and not every walk is heated. openClinic: S1 arrived 1:30, Z1 cleared 1:40 = finished, both missing. S2 Bank: nothing tapped.

const line = (page, site) => page.locator('[data-shiftsite="' + (site || 'S1') + '"] .still-needed');
const BOTH = 'Still needed: Left time \u00b7 Bags and buckets';
const curbZone = { id: 'Z9', site_id: 'S1', type: 'hand', name: 'Curb - lot', area_sqft: 1200, rev: 1 };
const walk = (id, name) => ({ id, site_id: 'S1', type: 'sidewalk', name, rev: 1 });

test('line: walks all done, an open Arrived and no amounts: both parts, on that card only; an open Problem note does not hide it', async ({ page }) => {
  await openStorm(page, openClinic());
  await expect(line(page)).toHaveText(BOTH);
  await expect(page.locator('.still-needed')).toHaveCount(1);
  await page.locator('[data-walk="S2|Z2"][data-state="problem"]').click();
  await expect(page.locator('[data-note="S2|Z2"]')).toBeVisible();
  await expect(line(page)).toHaveText(BOTH);
});

test('line: Left tapped and the amounts skipped: amounts only, kept answer or not', async ({ page }) => {
  await openStorm(page, openClinic());
  await leave(page, 'S1');
  await page.click('[data-caskip]');
  await expect(panel(page)).toBeHidden();
  expect(JSON.parse(await kept(page))).toEqual(['amounts:L-3']);
  await backSettled(page);
  await page.reload();   // the card is drawn again, with the answer already kept
  await toStorm(page);
  await expect(line(page)).toHaveText('Still needed: Bags and buckets');
});

test('line: walks done with no Arrived at all: amounts only, nothing about times', async ({ page }) => {
  await openStorm(page, world([cleared(1, 'S1', 'Z1', '01:40')]));
  await expect(line(page)).toHaveText('Still needed: Bags and buckets');
});

test('line: a walk still Not done and no Left: no line; the Left makes it finished', async ({ page }) => {
  const w = openClinic(); w.zones.push(walk('Z4', 'Side walk'));
  await openStorm(page, w);
  await expect(page.locator('#siteTimes-S1')).toContainText('In 1:30 AM');
  await expect(page.locator('.still-needed')).toHaveCount(0);
  await leave(page, 'S1');
  await page.click('[data-caskip]');
  await expect(line(page)).toHaveText('Still needed: Bags and buckets');
});

test('line: a Problem walk is a mark; a curb item left Not done never counts; a curbs-only site is not finished by nothing', async ({ page }) => {
  // S1: Z1 at Problem, curb item Not done. S2: its only zone is a curb line, nobody has tapped anything but Arrived.
  const w = world([mark(1, 'S1', 'arrived', '01:30'), mark(2, 'S1', 'problem', '01:40', { zone_id: 'Z1', note: 'car' }), mark(3, 'S2', 'arrived', '01:45')]);
  w.sites[0].crew_curbs = true; w.sites[1].crew_curbs = true;
  w.zones = [w.zones[0], curbZone, { ...curbZone, id: 'Z8', site_id: 'S2' }, w.zones[2]];
  await openStorm(page, w);
  await expect(page.locator('[data-walkrow="S1|curbs-1"]')).toHaveCount(1);
  await expect(line(page)).toHaveText(BOTH);
  await expect(page.locator('[data-walkrow="S2|curbs-1"]')).toHaveCount(1);
  await expect(line(page, 'S2')).toHaveCount(0);
});

test('line: a walk tapped and then undone is Not done again: no line', async ({ page }) => {
  await openStorm(page, world([cleared(1, 'S1', 'Z1', '01:40'), mark(2, 'S1', 'none', '01:41', { zone_id: 'Z1', undoes: 1 })]));
  await expect(page.locator('[data-walkrow="S1|Z1"]')).toBeVisible();
  await expect(page.locator('.still-needed')).toHaveCount(0);
});

test('line: a partner saves the amounts, then the Left: each part goes on the poll that brings it', async ({ page }) => {
  const w = openClinic();
  await openStorm(page, w);
  await expect(line(page)).toHaveText(BOTH);
  w.visits.push(card(1, 'S1', 2, ''));
  await pollNow(page);
  await expect(line(page)).toHaveText('Still needed: Left time');
  w.log.push(mark(w.log.length + 1, 'S1', 'left', '01:55', { by_key: 'C01', by_name: 'Alex Test' }));
  await pollNow(page);
  await expect(page.locator('.still-needed')).toHaveCount(0);
});

// Matt has no card on a route; a Dispatcher's card does, so only the role keeps the line from him.
for (const [who, token] of [['Matt', 'tok-matt'], ['a dispatcher who is on the route', 'tok-disp']]) {
  test('line: none for ' + who, async ({ page }) => {
    await openStorm(page, openClinic(), { token });
    await expect(page.locator('#siteTimes-S1')).toContainText('In 1:30 AM');
    await expect(page.locator('.still-needed')).toHaveCount(0);
  });
}

test('line: none at a site off his posted route', async ({ page }) => {
  const w = openClinic();
  w.post.routes = [{ id: 'R1', name: 'N1', sites: [{ id: 'S2', name: 'Bank' }, { id: 'S3', name: 'Heated Hall' }], lead: 'C01', members: ['C03'] },
    { id: 'R2', name: 'N2', sites: [{ id: 'S1', name: 'Big Clinic' }], lead: 'C01', members: [] }];
  w.routes = [{ id: 'R1', name: 'N1', rev: 1, site_ids: ['S2', 'S3'] }, { id: 'R2', name: 'N2', rev: 1, site_ids: ['S1'] }];
  await openStorm(page, w, { others: true });
  await expect(page.locator('#siteTimes-S1')).toContainText('In 1:30 AM');
  await expect(page.locator('.still-needed')).toHaveCount(0);
});

test('line: none with no fresh Post', async ({ page }) => {
  const w = openClinic(); w.post.shift = 'day-2026-10-02';
  await openStorm(page, w, { others: true });
  await expect(page.locator('#siteTimes-S1')).toContainText('In 1:30 AM');
  await expect(page.locator('.still-needed')).toHaveCount(0);
});

test('line: gone once the storm is closed', async ({ page }) => {
  const w = openClinic();
  await openStorm(page, w);
  await expect(line(page)).toHaveText(BOTH);
  w.storms.push({ id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: at('02:05'), by_name: 'Matthew' });
  await pollNow(page);
  await expect(page.locator('#stormhead')).toContainText('No storm open');
  await expect(page.locator('.still-needed')).toHaveCount(0);
});

test('line: each part opens its question; Still there just closes; answering both removes the line', async ({ page }) => {
  const w = openClinic();
  const calls = await openStorm(page, w);
  await line(page).locator('[data-askleft]').click();
  await expect(shown(page)).toContainText('When did you leave Big Clinic?');
  await page.click('[data-castill]');
  await expect(panel(page)).toBeHidden();
  await expect(line(page)).toHaveText(BOTH);   // a kept answer never hides it
  expect(sent(calls, 'siteMark')).toHaveLength(0);
  await line(page).locator('[data-askamounts]').click();
  await expect(shown(page)).toContainText('How much did you put down here?');
  await page.fill('#ca_bags', '2');
  await page.click('[data-casave]');
  await expect(panel(page)).toBeHidden();
  expect(sent(calls, 'saveAmounts').map(without)).toEqual([{ action: 'saveAmounts', site_id: 'S1', shift_id: SHIFT, ice_melt_bags: 2, sand_buckets: '' }]);
  await expect(line(page)).toHaveText('Still needed: Left time');
  await line(page).locator('[data-askleft]').click();   // Still there was kept, a tap still asks
  await page.click('[data-caago="10"]');
  await expect(panel(page)).toBeHidden();
  expect(timedLefts(calls).map((b) => [b.site_id, b.arrived, b.left_at.slice(0, 16)])).toEqual([['S1', 'L-1', '2026-10-03T02:00']]);
  await expect(page.locator('.still-needed')).toHaveCount(0);
});

// The line is drawn for one shift and may be tapped in the next: a phone with no signal, or one just woken, is not drawn again.
test('line: drawn at 8:55, tapped at 9:05 with no poll since: no question, nothing sent, and the part goes', async ({ page }) => {
  let cut = false;
  const calls = await openStorm(page, openClinic(), { clock: at('08:55'), fail: () => cut });
  await expect(line(page)).toHaveText(BOTH);
  cut = true;
  await page.clock.setSystemTime(new Date(at('09:05')));   // no timer fires: nothing redraws the card
  await line(page).locator('[data-askamounts]').click();
  await expect(page.locator('[data-askamounts]')).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
  expect(sent(calls, 'saveAmounts')).toHaveLength(0);
});

// Nine walks: more than 8, so the card starts folded.
const bigClinic = () => {
  const w = openClinic();
  for (let i = 4; i <= 11; i++) { w.zones.push(walk('Z' + (i + 10), 'Walk ' + i)); w.log.push(cleared(w.log.length + 1, 'S1', 'Z' + (i + 10), '01:41')); }
  return w;
};
for (const lang of ['en', 'es']) for (const [kind, make] of [['line', openClinic], ['linebig', bigClinic]]) {
  test(kind + ' at 320 px (' + lang + '): both parts, buttons 48 px or taller, nothing sideways', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openStorm(page, make(), { lang });
    await expect(line(page)).toHaveText(lang === 'es' ? 'Falta: Hora de salida \u00b7 Bolsas y cubetas' : BOTH);
    if (kind === 'linebig') await expect(page.locator('[data-walkrow="S1|Z1"]')).toHaveCount(0);
    const m = await line(page).evaluate((el) => ({
      page: document.documentElement.scrollWidth, own: el.scrollWidth - el.clientWidth,
      heights: [...el.querySelectorAll('button')].map((b) => b.getBoundingClientRect().height),
      rights: [...el.querySelectorAll('button')].map((b) => b.getBoundingClientRect().right), edge: el.getBoundingClientRect().right,
    }));
    expect(m.page).toBeLessThanOrEqual(320);
    expect(m.own).toBeLessThanOrEqual(0);
    expect(m.heights).toHaveLength(2);
    expect(m.heights.filter((h) => h < 48)).toEqual([]);
    expect(m.rights.filter((r) => r > m.edge + 0.5)).toEqual([]);
    if (process.env.CA_SHOTS) for (const scheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      await line(page).evaluate((el) => el.closest('[data-shiftsite]').scrollIntoView({ block: 'center' }));
      await page.screenshot({ path: process.env.CA_SHOTS + '/' + kind + '-' + lang + '-' + scheme + '.png' });
    }
  });
}

// ---- 15: the final review's fix wave ----

const openCard = async (page, site) => { await page.locator('[data-card="' + (site || 'S1') + '"]').click(); await expect(page.locator('#vc_save')).toBeVisible(); };
const holding = () => { let release; const held = new Promise((r) => { release = r; }); return { held, release: () => release() }; };
const mineNow = (w) => SL.visitTotals(w.visits, 'S1', SHIFT).cards.find((c) => c.by_key === 'C03');

test('card: opened while the amounts save is out, then saved with a depth: the 2 bags and 1 bucket stay', async ({ page }) => {
  const h = holding(), w = openClinic();
  const calls = await openStorm(page, w, { hold: (b) => (b.action === 'saveAmounts' ? h.held : null) });
  await leave(page, 'S1');
  await page.fill('#ca_bags', '2');
  await page.fill('#ca_buckets', '1');
  await page.click('[data-casave]');
  await expect.poll(() => sent(calls, 'saveAmounts').length).toBe(1);
  await page.goBack();
  await expect(panel(page)).toBeHidden();
  await openCard(page);
  await expect(page.locator('#vc_bags')).toHaveValue('');   // the save has not landed
  h.release();
  await expect(toast(page)).toHaveText('Bags and buckets saved');
  await page.fill('#vc_depth', '3');
  await page.click('#vc_save');
  await expect(page.locator('#vc_save')).toBeHidden();
  const body = sent(calls, 'saveVisit')[0];
  expect(['ice_melt_bags' in body, 'sand_buckets' in body]).toEqual([false, false]);
  expect([mineNow(w).ice_melt_bags, mineNow(w).sand_buckets, mineNow(w).depth_in]).toEqual([2, 1, 3]);
});

test('card: a box that opened with a number and was emptied still clears it; the other box, blank all along, is left out', async ({ page }) => {
  const w = openClinic(); w.visits = [card(1, 'S1', 2, '', { by_key: 'C03', by_name: 'Jordan Demo' })];
  const calls = await openStorm(page, w);
  await openCard(page);
  await expect(page.locator('#vc_bags')).toHaveValue('2');
  await page.fill('#vc_bags', '');
  await page.click('#vc_save');
  await expect(page.locator('#vc_save')).toBeHidden();
  const body = sent(calls, 'saveVisit')[0];
  expect([body.ice_melt_bags, 'sand_buckets' in body]).toEqual(['', false]);
  expect(mineNow(w).ice_melt_bags).toBe('');
});

// A save with no signal may still have landed: a box that sent a number and is then emptied by hand must go as ''.
const once = (action) => { let done = false; return (b) => { if (done || b.action !== action) return false; done = true; return true; }; };
const noSignal = (page) => expect(page.locator('#vc_err')).toHaveText('Not saved: no signal');
const emptiedSecondSave = async (page, calls, w) => {
  await page.click('#vc_save');
  await expect(page.locator('#vc_save')).toBeHidden();
  const body = sent(calls, 'saveVisit')[1];
  expect([body.ice_melt_bags, 'sand_buckets' in body]).toEqual(['', false]);
  expect(mineNow(w).ice_melt_bags).toBe('');
};

test('card: 2 bags saved, the reply lost, the box emptied and saved again: the bags are cleared', async ({ page }) => {
  const w = openClinic();
  const calls = await openStorm(page, w, { lose: once('saveVisit') });
  await openCard(page);
  await page.fill('#vc_bags', '2');
  await page.click('#vc_save');
  await noSignal(page);
  expect(mineNow(w).ice_melt_bags).toBe(2);   // it did land
  await expect(page.locator('#vc_bags')).toHaveValue('2');
  await page.fill('#vc_bags', '');
  await emptiedSecondSave(page, calls, w);
});

test('card: the call never reached the server, the box emptied and saved: the card has no bags', async ({ page }) => {
  const w = openClinic();
  const calls = await openStorm(page, w, { fail: once('saveVisit') });
  await openCard(page);
  await page.fill('#vc_bags', '2');
  await page.click('#vc_save');
  await noSignal(page);
  expect(w.visits).toHaveLength(0);
  await page.fill('#vc_bags', '');
  await emptiedSecondSave(page, calls, w);
  expect(w.visits).toHaveLength(1);
});

test('card: the box emptied while the save is still out, then the reply lost: it stays empty and Save clears', async ({ page }) => {
  const h = holding(), w = openClinic();
  const first = once('saveVisit'), second = once('saveVisit');
  const calls = await openStorm(page, w, { hold: (b) => (first(b) ? h.held : null), lose: second });
  await openCard(page);
  await page.fill('#vc_bags', '2');
  await page.click('#vc_save');
  await expect.poll(() => sent(calls, 'saveVisit').length).toBe(1);
  await page.fill('#vc_bags', '');
  h.release();
  await noSignal(page);
  await expect(page.locator('#vc_bags')).toHaveValue('');
  await emptiedSecondSave(page, calls, w);
});

const logged = (page) => page.locator('#vc_logged li');

test('card: a partner\u2019s bags and buckets show under Already logged, with the name kept as typed', async ({ page }) => {
  const w = openClinic(); w.visits = [card(1, 'S1', 2, 1)];
  await openStorm(page, w);
  await openCard(page);
  await expect(page.locator('#vc_logged')).toContainText('Already logged here this shift:');
  await expect(logged(page)).toHaveText(['Alex Test: 2 bags, 1 bucket']);
  await expect(logged(page).locator('[data-no-es]')).toHaveText('Alex Test');
  await expect(page.locator('#vc_bags')).toHaveValue('');
});

test('card: 0 and 0 is an answer and is shown', async ({ page }) => {
  const w = openClinic(); w.visits = [card(1, 'S1', 0, 0)];
  await openStorm(page, w);
  await openCard(page);
  await expect(logged(page)).toHaveText(['Alex Test: 0 bags, 0 buckets']);
});

test('card: one\u2019s own numbers are in the boxes and not listed; a partner\u2019s card with neither adds no line', async ({ page }) => {
  const w = openClinic();
  w.visits = [card(1, 'S1', '', '', { depth_in: 2 }), card(2, 'S1', 3, 1, { by_key: 'C03', by_name: 'Jordan Demo' })];
  await openStorm(page, w);
  await openCard(page);
  await expect(page.locator('#vc_bags')).toHaveValue('3');
  await expect(page.locator('#vc_logged')).toHaveCount(0);
});

for (const lang of ['en', 'es']) {
  test('card: the Already logged bags line at 320 px (' + lang + ')', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const w = openClinic(); w.visits = [card(1, 'S1', 2, 1)];
    await openStorm(page, w, { lang });
    await openCard(page);
    await expect(logged(page)).toHaveText([lang === 'es' ? 'Alex Test: 2 bolsas, 1 cubeta' : 'Alex Test: 2 bags, 1 bucket']);
    const over = await page.evaluate(() => [document.getElementById('dlgIn').scrollWidth - document.getElementById('dlgIn').clientWidth, document.documentElement.scrollWidth]);
    expect(over[0]).toBeLessThanOrEqual(0);
    expect(over[1]).toBeLessThanOrEqual(320);
    if (process.env.CA_SHOTS) for (const scheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.locator('#vc_logged').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await page.screenshot({ path: process.env.CA_SHOTS + '/logged-' + lang + '-' + scheme + '.png' });
    }
  });
}

test('line: a day crew\u2019s first of two walks is not finished by last night\u2019s Left', async ({ page }) => {
  // 9:20 AM. The night crew arrived 1:30 and left 1:50; the day crew has cleared Front walk, Side walk is still Not done.
  const w = world([mark(1, 'S1', 'arrived', '01:30'), mark(2, 'S1', 'left', '01:50'), cleared(3, 'S1', 'Z1', '09:05')]);
  w.log[2].shift_id = 'day-2026-10-03'; w.zones.push(walk('Z4', 'Side walk'));
  w.now = at('09:20'); w.post.shift = 'day-2026-10-03';
  await openStorm(page, w, { clock: at('09:20') });
  await expect(page.locator('#siteTimes-S1')).toContainText('Out 1:50 AM');   // the card still shows the night's visit
  await expect(page.locator('.still-needed')).toHaveCount(0);
});

const wake = ['[data-caago="0"]', '[data-capick]', '[data-castill]'];

test('window: its buttons are off for the first half second, then on', async ({ page }) => {
  const calls = await openStorm(page, openClinic());
  await page.clock.pauseAt(new Date(at('02:11')));
  await leave(page, 'S1');   // the amounts question that follows a saved Left
  await expect(shown(page)).toContainText('How much did you put down here?');
  for (const s of ['[data-casave]', '[data-canone]', '[data-caskip]']) await expect(page.locator(s)).toBeDisabled();
  await page.locator('[data-canone]').click({ force: true });
  await page.clock.runFor(499);
  await expect(page.locator('[data-canone]')).toBeDisabled();
  expect(sent(calls, 'saveAmounts')).toHaveLength(0);
  await page.clock.runFor(1);
  await expect(page.locator('[data-canone]')).toBeEnabled();
  await page.locator('[data-canone]').click();
  await expect(panel(page)).toBeHidden();
  expect(sent(calls, 'saveAmounts')).toHaveLength(1);
});

test('window: the timer of a closed window never wakes a later one', async ({ page }) => {
  await openStorm(page, openClinic());
  await page.clock.pauseAt(new Date(at('02:11')));
  await arrive(page, 'S2');
  await expect(shown(page)).toContainText('When did you leave Big Clinic?');
  for (const s of wake) await expect(page.locator(s)).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await page.clock.runFor(300);
  await line(page).locator('[data-askleft]').click();   // a second window, 300 ms after the first
  await expect(shown(page)).toContainText('When did you leave Big Clinic?');
  await page.clock.runFor(300);                         // the first one's half second is over
  for (const s of wake) await expect(page.locator(s)).toBeDisabled();
  await page.clock.runFor(200);
  for (const s of wake) await expect(page.locator(s)).toBeEnabled();
});

test('a window\u2019s Left still out: Arrived at a third site does not ask about it again, and the line drops Left time', async ({ page }) => {
  const h = holding();
  const calls = await openStorm(page, openClinic(), { hold: (b) => (b.left_at !== undefined ? h.held : null) });
  await arrive(page, 'S2');
  await page.click('[data-caago="10"]');
  await expect.poll(() => timedLefts(calls).length).toBe(1);
  await page.goBack();
  await expect(panel(page)).toBeHidden();
  await expect(line(page)).toHaveText('Still needed: Bags and buckets');
  await leave(page, 'S2');   // so that Big Clinic is the newest site the phone still holds open
  await answered(page, 'S2', 'left');
  await arrive(page, 'S3');
  await answered(page, 'S3', 'arrived');
  await expect(panel(page)).toBeHidden();   // the closed first window is still in the page
  h.release();
});

test('a window\u2019s Left that fails puts Left time back on the line', async ({ page }) => {
  const h = holding();
  const calls = await openStorm(page, openClinic(), { hold: (b) => (b.left_at !== undefined ? h.held : null), lose: (b) => b.left_at !== undefined });
  await arrive(page, 'S2');
  await page.click('[data-caago="10"]');
  await expect.poll(() => timedLefts(calls).length).toBe(1);
  await page.goBack();
  await expect(line(page)).toHaveText('Still needed: Bags and buckets');
  h.release();
  await expect(line(page)).toHaveText(BOTH);
});

test('line: while the card\u2019s own Left is out, Left time is not on it; when it fails it is back', async ({ page }) => {
  const h = holding();
  await openStorm(page, openClinic(), { hold: (b) => (b.kind === 'left' ? h.held : null), lose: (b) => b.kind === 'left' });
  await expect(line(page)).toHaveText(BOTH);
  await leave(page, 'S1');
  await expect(line(page)).toHaveText('Still needed: Bags and buckets');
  h.release();
  await expect(page.locator('[data-markrow="S1"] .walk-fail')).toContainText('no signal');
  await expect(line(page)).toHaveText(BOTH);
});

test('a Site card opened while a Left is out: no question lands on top of it', async ({ page }) => {
  const h = holding();
  await openStorm(page, openClinic(), { hold: (b) => (b.kind === 'left' ? h.held : null) });
  await leave(page, 'S1');
  await openCard(page);
  await page.fill('#vc_depth', '3');
  h.release();
  await answered(page, 'S1', 'left');
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator('#vc_depth')).toHaveValue('3');
});

test('a site map opened while a Left is out: no question lands on top of it', async ({ page }) => {
  await page.route((u) => /arcgisonline\.com|ancgis\.com/.test(u.href), (route) => route.abort());
  const h = holding();
  await openStorm(page, openClinic(), { hold: (b) => (b.kind === 'left' ? h.held : null) });
  await leave(page, 'S1');
  await page.locator('[data-map="S1"]').click();
  await expect(page.locator('[data-map="S1"]')).toBeHidden();
  const landed = page.waitForResponse((r) => (r.request().postData() || '').includes('"siteMark"'));
  h.release();
  await landed;
  await page.evaluate(() => new Promise((r) => setTimeout(r, 0)));
  await expect(page.locator('#dlg')).toBeHidden();
  await expect(panel(page)).toHaveCount(0);
});

// ---- no fresh Post and the server refuses the timed Left (ruling T4-1): the window says why ----

const unposted = () => { const w = openClinic(); w.post.shift = 'day-2026-10-02'; return w; };
const refusedInWindow = async (page, w, why) => {
  await page.click('[data-caago="10"]');
  await expect(page.locator('#ca_msg')).toHaveText(why);
  await expect(shown(page)).toContainText('When did you leave Big Clinic?');
  await expect(page.locator('[data-caretry]')).toBeHidden();
  expect(w.log.filter((r) => r.state === 'left')).toHaveLength(0);
  await page.click('[data-castill]');
  await expect(panel(page)).toBeHidden();
};

test('no fresh Post, moved to another route: the server says the site\u2019s own crew is still there', async ({ page }) => {
  const w = unposted(); w.board = { C03: 'R2' };
  w.routes = [{ id: 'R1', name: 'N1', rev: 1, site_ids: ['S1'] }, { id: 'R2', name: 'N2', rev: 1, site_ids: ['S2', 'S3'] }];
  await openStorm(page, w, { others: true });
  await arrive(page, 'S2');
  await refusedInWindow(page, w, "Not saved: That site's own crew is still there");
});

test('no fresh Post, taken off the Board: the server says the site is not on the route', async ({ page }) => {
  const w = unposted();
  await openStorm(page, w, { others: true });
  await arrive(page, 'S2');
  await expect(shown(page)).toContainText('When did you leave Big Clinic?');
  w.board = { C03: null };
  await refusedInWindow(page, w, 'Not saved: That site is not on your route');
});
