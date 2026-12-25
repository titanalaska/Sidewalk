// Past-shift fill, Task 6 (Matt + the dispatcher, 12/15/26): the Site card's "For:" shift picker (admins only) and quarter
// bags / buckets. The real page over file:// at 320 px against a small fake backend that mirrors the server's saveVisit
// (materials-1): `shift_id` absent = the current shift; present from a non-admin = forbidden 'Only Matt or the dispatcher can fill an
// earlier shift'; present from an admin = a real shift of the open storm; bags / buckets are multiples of 0.25 (else
// 'Bags must be in quarters (0.25, 0.5, 0.75 …)' / the Buckets twin). Made-up names only.
//
// The world, worked on paper: clock 7:30 AM 10/3, so now is shift night-2026-10-02. Storm ST-1 began 10/1 10 PM with no
// night_on, and the day cutover is 9 AM, so its first shift is day-2026-10-01; the picker lists, newest first: night-2026-10-02,
// day-2026-10-02, night-2026-10-01, day-2026-10-01 (labels "Night of 10/2", "Day of 10/2", "Night of 10/1", "Day of 10/1"). One route R1 with one site S1 "Big Clinic". Matt is admin (key 'admin'); Jordan Demo (C03) is crew.
const { test, expect } = require('./no-real-weather.js');
const path = require('path');
const url = require('url');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const { isSnow } = require('./snow-url.js');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');
const CLOCK = '2026-10-03T07:30:00-08:00';
const STAMP = '2026-10-03T07:50:18.445-08:00';
const NOW = 'night-2026-10-02';
const EARLIER = 'night-2026-10-01';
const START = { id: 'ST-1', seq: 1, kind: 'start', storm_id: 'ST-1', at: '2026-10-01T22:00:00.000-08:00', by_name: 'Matthew' };
const QB = 'Bags must be in quarters (0.25, 0.5, 0.75 \u2026)';
const QK = 'Buckets must be in quarters (0.25, 0.5, 0.75 \u2026)';

function world() {
  return {
    crew: [{ id: 'C01', name: 'Alex Test', is_lead: true, rev: 1 }, { id: 'C03', name: 'Jordan Demo', rev: 1 }],
    routes: [{ id: 'R1', name: 'N1', rev: 1, site_ids: ['S1'] }],
    sites: [{ id: 'S1', name: 'Big Clinic', rev: 1, units: { bobcat: 'BC5', snowrator: '' } }],
    zones: [{ id: 'Z1', site_id: 'S1', name: 'Main entry', type: 'sidewalk', ring: [[-149.9, 61.2], [-149.8999, 61.2], [-149.8999, 61.2001], [-149.9, 61.2001]], priority: false, note: '', rev: 1 }],
    storms: [START], log: [], visits: [],
    post: { id: 'P1', rev: 1, shift: NOW, posted_at: '2026-10-02T00:12:00.000Z',
      routes: [{ id: 'R1', name: 'N1', sites: [{ id: 'S1', name: 'Big Clinic' }], lead: 'C01', members: ['C03'] }],
      people: { C01: { name: 'Alex Test', phone: null, shifts: { night: 1, day: 0 } }, C03: { name: 'Jordan Demo', phone: null, shifts: { night: 1, day: 0 } } } },
  };
}
const visit = (n, shift, extra = {}) => ({ id: 'V-' + n, seq: n, storm_id: 'ST-1', shift_id: shift, site_id: 'S1', by_key: 'admin', by_name: 'Matthew',
  at: '2026-10-03T06:45:00.000-08:00', depth_in: '', materials_used: '', equipment: { blower: '', snowrator: '', bobcat: '', sweepster: '' }, machines: [], ...extra });

const SHIFTS = [NOW, 'day-2026-10-02', EARLIER, 'day-2026-10-01'];
// Quarters as the server reads them: a number, or digits as text, zero or more, n * 4 whole.
const quarter = (v) => {
  let n;
  if (typeof v === 'number') n = v; else if (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim())) n = Number(v.trim()); else return null;
  return isFinite(n) && n >= 0 && Math.floor(n * 4) === n * 4 ? n : null;
};

function fakeSnow(state) {
  return (body) => {
    const v = { version: 'heatoff-1', action: body.action };
    const admin = body.token === 'tok-matt';
    if (!admin && body.token !== 'tok-crew') return { ok: false, code: 'signin', reason: 'Session expired. Sign in again.', ...v };
    const me = admin ? { name: 'Matthew', role: 'admin', crew_id: null } : { name: 'Jordan Demo', role: 'crew', crew_id: 'C03' };
    const key = admin ? 'admin' : 'C03';
    if (body.action === 'bootstrap') return { ok: true, me, admin_name: 'Matthew', sites: state.sites, routes: state.routes, zones: state.zones, crew: state.crew, post: state.post, ...(admin ? { moves: [], callouts: [], gear: [] } : { card: { id: 'C03', name: 'Jordan Demo' } }), ...v };
    if (body.action === 'getZones') return { ok: true, zones: state.zones, ...v };
    if (body.action === 'getPost') return { ok: true, post: state.post, ...v };
    if (body.action === 'getShiftLog') {
      const out = { ok: true, cursor: {}, reset: {}, posts: [], ...v };
      out.cursor.posts = 0; out.reset.posts = false;
      [['log', state.log], ['storms', state.storms], ['visits', state.visits], ['trucks', []], ['sheets', []]].forEach(([t, rows]) => {
        const cur = Math.max(0, Math.floor(Number((body.cursor || {})[t]) || 0));
        out[t] = rows.slice(cur).map((r) => (t === 'log' ? { ...r, by_profile: 'P1' } : r));
        out.cursor[t] = rows.length; out.reset[t] = false;
      });
      return out;
    }
    if (body.action === 'saveVisit') {
      let shift = NOW;
      if (body.shift_id !== undefined) {
        if (!admin) return { ok: false, code: 'forbidden', reason: 'Only Matt or the dispatcher can fill an earlier shift', ...v };
        if (SHIFTS.indexOf(body.shift_id) === -1) return { ok: false, code: 'invalid', reason: 'That shift is not part of this storm', ...v };
        shift = body.shift_id;
      }
      let bags = body.ice_melt_bags, buckets = body.sand_buckets;
      const blank = (x) => x === undefined || x === null || (typeof x === 'string' && !x.trim());
      if (!blank(bags) && (bags = quarter(bags)) === null) return { ok: false, code: 'invalid', reason: QB, ...v };
      if (!blank(buckets) && (buckets = quarter(buckets)) === null) return { ok: false, code: 'invalid', reason: QK, ...v };
      const n = state.visits.reduce((m, r) => Math.max(m, Number(r.seq) || 0), 0) + 1;
      const row = { id: 'V-' + n, seq: n, storm_id: 'ST-1', shift_id: shift, site_id: body.site_id, by_key: key, by_name: me.name, at: STAMP,
        depth_in: body.depth_in === undefined ? '' : body.depth_in, materials_used: body.materials_used || '',
        shoveled: body.shoveled === undefined ? '' : body.shoveled, ice_melt_bags: blank(bags) ? '' : bags, sand_buckets: blank(buckets) ? '' : buckets,
        equipment: { blower: '', snowrator: '', bobcat: '', sweepster: '', ...(body.equipment || {}) }, machines: [] };
      state.visits.push(row);
      return { ok: true, record: row, ...v };
    }
    const passReply = passFake(state, body, admin, me, key, v);
    if (passReply) return passReply;
    return { ok: false, code: 'error', reason: 'not in the fake: ' + body.action, ...v };
  };
}

async function open(page, w, token, lang, clock) {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.clock.install({ time: new Date(clock || CLOCK) });
  const calls = [];
  const fake = fakeSnow(w);
  await page.route(isSnow, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push(body);
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(fake(body)) });
  });
  await page.route(isInv, (route) => route.fulfill({ contentType: 'application/json', body: '{}' }));
  await page.addInitScript((a) => { localStorage.setItem('titan-snow-token', a[0]); if (a[1]) localStorage.setItem('snow-lang', a[1]); }, [token || 'tok-matt', lang || '']);
  await page.goto(PAGE);
  await page.click('nav [data-tab="storm"]');
  // Matt drills into the route from the live view; a crew member's Storm tab already lists their own route's cards.
  if ((token || 'tok-matt') === 'tok-matt') {
    await page.locator('[data-openroute="R1"]').click();
    await expect(page.locator('#liveBack')).toBeVisible();
  }
  return calls;
}
const saves = (calls) => calls.filter((c) => c.action === 'saveVisit');
const openCard = async (page) => { await page.locator('[data-card="S1"]').click(); await expect(page.locator('#dlg')).toBeVisible(); };
const err = (page) => page.locator('#vc_err');

test('admin sees For: picker opening on the current shift, newest first; crew does not', async ({ page, browser }) => {
  await open(page, world());
  await openCard(page);
  await expect(page.locator('label[for="vc_shift"]')).toHaveText('For:');
  await expect(page.locator('#vc_shift')).toHaveValue(NOW);
  // Worked on paper (see the top): newest first.
  expect(await page.locator('#vc_shift option').allTextContents()).toEqual(['Night of 10/2', 'Day of 10/2', 'Night of 10/1', 'Day of 10/1']);
  // The picker is the card's first line, above Snow depth.
  const tops = await page.evaluate(() => ['vc_shift', 'vc_depth'].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().top)));
  expect(tops[0]).toBeLessThan(tops[1]);
  const ctx = await browser.newContext();
  const p2 = await ctx.newPage();
  await open(p2, world(), 'tok-crew');
  await openCard(p2);
  await expect(p2.locator('#vc_shift')).toHaveCount(0);
  await ctx.close();
});

test('admin picks Night of 10/1, types 0.75 bags, Save sends shift_id and ice_melt_bags 0.75; blanks go as empty, an untouched blank bucket box is left out', async ({ page }) => {
  const calls = await open(page, world());
  await openCard(page);
  await page.selectOption('#vc_shift', EARLIER);
  await expect(page.locator('#vc_shift')).toHaveValue(EARLIER);
  await page.fill('#vc_bags', '0.75');
  await page.click('#vc_save');
  await expect(page.locator('#dlg')).toBeHidden();
  const s = saves(calls);
  expect(s).toHaveLength(1);
  expect(s[0].shift_id).toBe(EARLIER);
  expect(s[0].ice_melt_bags).toBe(0.75);
  // The past card sends depth, materials and shoveled present and empty. Buckets opened blank and stayed blank: left out (12/21/26).
  expect(s[0].depth_in).toBe('');
  expect('sand_buckets' in s[0]).toBe(false);
  expect(s[0].materials_used).toBe('');
  expect(s[0].shoveled).toBe('');
});

test('a crew save sends no shift_id key at all, and quarters (1.25 bags) go as typed', async ({ page }) => {
  const calls = await open(page, world(), 'tok-crew');
  await openCard(page);
  await page.fill('#vc_bags', '1.25');
  await page.click('#vc_save');
  await expect(page.locator('#dlg')).toBeHidden();
  const s = saves(calls);
  expect(s).toHaveLength(1);
  expect(Object.prototype.hasOwnProperty.call(s[0], 'shift_id')).toBe(false);
  expect(s[0].ice_melt_bags).toBe(1.25);
});

test('an admin on the current shift sends no shift_id either', async ({ page }) => {
  const calls = await open(page, world());
  await openCard(page);
  await page.fill('#vc_buckets', '2');
  await page.click('#vc_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(Object.prototype.hasOwnProperty.call(saves(calls)[0], 'shift_id')).toBe(false);
});

test('0.3 bags and 1.1 buckets are refused on the card in the quarter words, and nothing is sent; the boxes ask for decimals in steps of 0.25', async ({ page }) => {
  const calls = await open(page, world());
  await openCard(page);
  for (const id of ['vc_bags', 'vc_buckets']) {
    expect(await page.locator('#' + id).evaluate((el) => [el.type, el.inputMode, el.min, el.step])).toEqual(['number', 'decimal', '0', '0.25']);
  }
  await page.fill('#vc_bags', '0.3');
  await page.click('#vc_save');
  await expect(err(page)).toHaveText(QB);
  await page.fill('#vc_bags', '0.5');
  await page.fill('#vc_buckets', '1.1');
  await page.click('#vc_save');
  await expect(err(page)).toHaveText(QK);
  await page.fill('#vc_buckets', '-0.25');
  await page.click('#vc_save');
  await expect(err(page)).toHaveText(QK);
  expect(saves(calls)).toHaveLength(0);
});

test("switching the picker shows that shift's own card and the others' totals", async ({ page }) => {
  const w = world();
  // Matt's own card on the current shift (depth 4); on Night of 10/1 Matt has none, but Jordan logged a Bobcat there (30 min).
  w.visits = [
    visit(1, NOW, { depth_in: 4 }),
    visit(2, EARLIER, { by_key: 'C03', by_name: 'Jordan Demo', ice_melt_bags: 2,
      machines: [{ type: 'bobcat', unit: 'BC5', attachment: '', operator_key: 'C03', operator_name: 'Jordan Demo', minutes: 30, since: 2 }] }),
  ];
  await open(page, w);
  await openCard(page);
  await expect(page.locator('#vc_depth')).toHaveValue('4');
  await expect(page.locator('#vc_logged')).toHaveCount(0);
  await page.selectOption('#vc_shift', EARLIER);
  await expect(page.locator('#vc_shift')).toHaveValue(EARLIER);
  await expect(page.locator('#vc_depth')).toHaveValue('');
  await expect(page.locator('#vc_logged')).toContainText('Jordan Demo');
  await expect(page.locator('#vc_logged')).toContainText('30 min');
  // And back: Matt's own current card again.
  await page.selectOption('#vc_shift', NOW);
  await expect(page.locator('#vc_depth')).toHaveValue('4');
  await expect(page.locator('#vc_logged')).toHaveCount(0);
});

test('the Save guard runs against the chosen shift: a past save over a crew Bobcat line warns first', async ({ page }) => {
  const w = world();
  w.visits = [visit(2, EARLIER, { by_key: 'C03', by_name: 'Jordan Demo',
    machines: [{ type: 'bobcat', unit: 'BC5', attachment: '', operator_key: 'C03', operator_name: 'Jordan Demo', minutes: 30, since: 2 }] })];
  const calls = await open(page, w);
  await openCard(page);
  await page.selectOption('#vc_shift', EARLIER);
  await page.click('#vc_add_bobcat');
  await page.locator('[data-mgroup="bobcat"] [data-munit]').selectOption('BC5');
  await page.locator('[data-mgroup="bobcat"] [data-mop]').selectOption('C03');
  await page.locator('[data-mgroup="bobcat"] [data-mmin]').fill('45');
  await page.click('#vc_save');
  // Matt's line (Jordan, BC5, 45) replaces Jordan's own card's line (Jordan, BC5, 30) for that shift: the guard names it, nothing is sent.
  await expect(page.locator('#vc_guard')).toContainText('Saving replaces');
  await expect(page.locator('#vc_save')).toHaveText('Save anyway');
  expect(saves(calls)).toHaveLength(0);
});

test('a crew card opened at 8:58 AM and saved after the 9 AM cutover sends no shift_id, and saves', async ({ page }) => {
  // Worked on paper: 8:58 AM 10/3 is still night-2026-10-02; at 9:01 the running shift is day-2026-10-03. A crew card never names a
  // shift, so the server files it under the one running at the save; a shift_id from a crew member would be refused.
  const calls = await open(page, world(), 'tok-crew', '', '2026-10-03T08:58:00-08:00');
  await openCard(page);
  await page.fill('#vc_bags', '1');
  await page.clock.runFor(3 * 60 * 1000);
  await page.click('#vc_save');
  await expect(page.locator('#dlg')).toBeHidden();
  const s = saves(calls);
  expect(s).toHaveLength(1);
  expect(Object.prototype.hasOwnProperty.call(s[0], 'shift_id')).toBe(false);
  expect(s[0].ice_melt_bags).toBe(1);
});

test('in Spanish the picker reads Para:, its shifts translate, and the line says to pick the shift first', async ({ page }) => {
  await open(page, world(), 'tok-matt', 'es');
  await openCard(page);
  await expect(page.locator('label[for="vc_shift"]')).toHaveText('Para:');
  expect(await page.locator('#vc_shift option').allTextContents()).toEqual(['Noche del 10/2', 'Día del 10/2', 'Noche del 10/1', 'Día del 10/1']);
  await expect(page.locator('#vc_pickfirst')).toHaveText('Elige primero el turno.');
});

test('in English the picker says Pick the shift first. under it', async ({ page }) => {
  await open(page, world());
  await openCard(page);
  await expect(page.locator('#vc_pickfirst')).toHaveText('Pick the shift first.');
});

test("Matt's own past card with 2 bags: he clears the box and saves, the body sends ice_melt_bags ''", async ({ page }) => {
  const w = world();
  w.visits = [visit(1, EARLIER, { ice_melt_bags: 2 })];
  const calls = await open(page, w);
  await openCard(page);
  await page.selectOption('#vc_shift', EARLIER);
  await expect(page.locator('#vc_bags')).toHaveValue('2');
  await page.fill('#vc_bags', '');
  await page.click('#vc_save');
  await expect(page.locator('#dlg')).toBeHidden();
  const s = saves(calls);
  expect(s).toHaveLength(1);
  expect(s[0].shift_id).toBe(EARLIER);
  expect(s[0].ice_melt_bags).toBe('');
});

// ---------------------------------------------------------------------------------------------------------------------------
// Past-shift fill, Task 7 (12/15/26): Set times gets a Pass picker, Add a pass and Remove this pass. The fake mirrors the
// server's typeSiteTimes_ (pass_of: 'first' or a pass passSegments lists; a first-like id is stored as 'first', R19), addPass_
// (an In needed; R18 before the folded first live pass; an In inside another pass, or the same In as an open one, R15 / R17) and
// undoPass_ (a standing typed pass only), over the same shared CrewShiftLog functions the server calls. The future check and the
// date rules are left out (every test types past times on the shift's own dates).
const SL = require('../lib/shiftlog.js');
const MATT_AT = '2026-10-03T07:50:18.445-08:00';
function passFake(state, body, admin, me, key, v) {
  if (['typeSiteTimes', 'addPass', 'undoPass'].indexOf(body.action) === -1) return null;
  const refuse = (reason) => ({ ok: false, code: 'invalid', reason, ...v });
  if (!admin) return { ok: false, code: 'forbidden', reason: 'Only Matt can do that.', ...v };
  const log = state.log.filter((r) => r.storm_id === 'ST-1');
  const append = (row) => {
    const n = state.log.reduce((m, r) => Math.max(m, Number(r.seq) || 0), 0) + 1;
    const rec = { id: 'L-' + n, seq: n, storm_id: 'ST-1', at: MATT_AT, by_key: key, by_name: me.name, note: '', off_route: false, snowing_warned: false, ...row };
    state.log.push(rec);
    return { ok: true, record: rec, ...v };
  };
  if (body.action === 'undoPass') {
    const r0 = log.filter((r) => r.id === body.pass_id && r.zone_id === '*' && r.state === 'typed_pass')[0];
    const tp = r0 ? SL.typedPasses(log, 'ST-1', r0.site_id, r0.shift_id).filter((r) => r.id === body.pass_id)[0] : null;
    if (!tp) return refuse('No typed pass to remove');
    return append({ shift_id: tp.shift_id, site_id: tp.site_id, zone_id: '*', state: 'typed_pass_undone', undoes: tp.id });
  }
  if (SHIFTS.indexOf(body.shift_id) === -1) return refuse('That shift is not part of this storm');
  const tin = body.time_in || '', tout = body.time_out || '';
  if (body.action === 'addPass' && tin === '') return refuse('A pass needs an In time');
  if (tin === '' && tout === '') return refuse('Type a start, a finish, or both');
  if (tin !== '' && tout !== '' && tout < tin) return refuse('The finish is before the start');
  const site = body.site_id, shift = body.shift_id;
  const segs = SL.passSegments(log, 'ST-1', site, shift);
  if (body.action === 'typeSiteTimes') {
    let passOf = body.pass_of === undefined || body.pass_of === '' ? 'first' : body.pass_of;
    const firstLike = SL.firstLikeIds(log, site, shift);
    if (firstLike[passOf] === true) passOf = 'first';
    else if (!segs.some((x) => x.id === passOf)) return refuse('That pass is not at this site in that shift');
    return append({ shift_id: shift, site_id: site, zone_id: '*', state: 'typed', time_in: tin, time_out: tout, pass_of: passOf });
  }
  const windows = segs.length ? segs.map((x) => ({ n: x.n, seg: x, clk: SL.passClock(log, site, shift, x, segs) })) : (() => {
    const probe = { id: '?new', seq: Infinity, storm_id: 'ST-1', shift_id: shift, site_id: site, zone_id: '*', state: 'typed_pass', time_in: tin, time_out: tout };
    const head = SL.passSegments(log.concat([probe]), 'ST-1', site, shift).filter((x) => !x.typed)[0];
    return [{ n: head ? head.n : 1, seg: null, clk: SL.siteClock(log, site, shift) }];
  })();
  const folded = windows.filter((w) => w.seg && w.seg.foldsHead === true)[0];
  if (folded) {
    const fs = String(folded.clk.start || (folded.seg.again && folded.seg.again.at) || '').slice(0, 16);
    if (fs !== '' && tin < fs) return refuse('That time is before pass ' + folded.n + '. Type it on pass ' + folded.n + ' with Set times.');
  }
  const inside = windows.filter((w) => {
    const s = w.clk.start ? String(w.clk.start).slice(0, 16) : '', f = w.clk.finish ? String(w.clk.finish).slice(0, 16) : '';
    if (s === '' || tin < s) return false;
    if (tin === s) return true;
    return f !== '' && tin < f;
  })[0];
  if (inside) return refuse('That time is inside pass ' + inside.n);
  return append({ shift_id: shift, site_id: site, zone_id: '*', state: 'typed_pass', time_in: tin, time_out: tout });
}

const logRow = (n, extra) => ({ id: 'L-' + n, seq: n, storm_id: 'ST-1', site_id: 'S1', by_key: 'C01', by_name: 'Alex Test', note: '', ...extra });
const CLEARED_NOW = logRow(1, { shift_id: NOW, zone_id: 'Z1', state: 'cleared', at: '2026-10-03T05:30:00.000-08:00' });
const AGAIN_NOW = logRow(2, { shift_id: NOW, zone_id: '*', state: 'again', at: '2026-10-03T06:02:00.000-08:00', by_key: 'C09', by_name: 'Dana Fake' });
const calls_ = (calls, action) => calls.filter((c) => c.action === action);
const passTexts = async (page) => (await page.locator('#st_pass option').allTextContents()).map((t) => t.replace(/\s+/g, ' '));
async function openTimes(page, shift) {
  await page.locator('[data-settimes="S1"]').click();
  await expect(page.locator('#st_pass')).toBeVisible();
  if (shift) { await page.selectOption('#st_shift', shift); await expect(page.locator('#st_shift')).toHaveValue(shift); }
}

test('Set times lists Pass 1 and a live Clean again pass, then New pass', async ({ page }) => {
  const w = world();
  w.log = [CLEARED_NOW, AGAIN_NOW];
  await open(page, w);
  await openTimes(page, NOW);
  // Worked on paper: in night-2026-10-02 the cleared tap (seq 1) is pass 1 (no again before it), the again (seq 2, 6:02 AM by Dana
  // Fake) starts pass 2; the shift's first row has no again under it, so the head is pass 1 itself (nothing folds).
  expect(await passTexts(page)).toEqual(['Pass 1', 'Pass 2 (Clean again 6:02 AM by Dana Fake)', 'New pass']);
  expect(await page.locator('#st_pass option').evaluateAll((os) => os.map((o) => o.value))).toEqual(['first', 'L-2', 'new']);
  await expect(page.locator('label[for="st_pass"]')).toHaveText('Pass');
  await expect(page.locator('#st_rmpass')).toBeHidden();   // neither is a typed pass
});

test("Add a pass sends addPass {site_id, shift_id, time_in '06:02', time_out '08:18'} and the picker then shows Pass 2 (typed)", async ({ page }) => {
  const calls = await open(page, world());
  await openTimes(page, EARLIER);
  expect(await passTexts(page)).toEqual(['Pass 1', 'New pass']);   // no pass at all in that shift: just Pass 1
  await page.click('#st_addpass');
  await expect(page.locator('#st_pass')).toHaveValue('new');
  await expect(page.locator('#st_addpass')).toBeHidden();
  await page.fill('#st_in', '06:02');
  await page.fill('#st_out', '08:18');
  await page.click('#st_save');
  await expect(page.locator('#st_saved')).toHaveText('Saved');
  // Night of 10/1: a time before noon is the morning after, 10/2 (SnowSiteTimes.dateFor).
  const sent = calls_(calls, 'addPass');
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ site_id: 'S1', shift_id: EARLIER, time_in: '2026-10-02T06:02', time_out: '2026-10-02T08:18' });
  expect(calls_(calls, 'typeSiteTimes')).toHaveLength(0);
  // The dialog stays open on the new pass: the head (no rows) is pass 1, the typed pass after it pass 2.
  await expect(page.locator('#dlg')).toBeVisible();
  expect(await passTexts(page)).toEqual(['Pass 1', 'Pass 2 (typed)', 'New pass']);
  await expect(page.locator('#st_pass')).toHaveValue('L-1');
  await expect(page.locator('#st_held')).toContainText('6:02');
  await expect(page.locator('#st_held')).toContainText('8:18');
  await expect(page.locator('#st_rmpass')).toBeVisible();
});

test('typing on Pass 2 sends pass_of = that pass id; typing on Pass 1 sends first', async ({ page }) => {
  const w = world();
  w.log = [CLEARED_NOW, AGAIN_NOW];
  const calls = await open(page, w);
  await openTimes(page, NOW);
  await page.selectOption('#st_pass', 'L-2');
  await page.fill('#st_in', '06:10');
  await page.click('#st_save');
  await expect.poll(() => calls_(calls, 'typeSiteTimes').length).toBe(1);
  // Night of 10/2, 06:10 is the morning after: 10/3.
  expect(calls_(calls, 'typeSiteTimes')[0]).toMatchObject({ site_id: 'S1', shift_id: NOW, time_in: '2026-10-03T06:10', time_out: '', pass_of: 'L-2' });
  await expect(page.locator('#dlg')).toBeHidden();   // the line shows that shift: it closes as before
  await openTimes(page, NOW);
  await expect(page.locator('#st_pass')).toHaveValue('first');
  await page.fill('#st_out', '05:50');
  await page.click('#st_save');
  await expect.poll(() => calls_(calls, 'typeSiteTimes').length).toBe(2);
  expect(calls_(calls, 'typeSiteTimes')[1]).toMatchObject({ pass_of: 'first', time_out: '2026-10-03T05:50' });
});

test("server refusal 'That time is inside pass 1' shows in st_err, dialog stays open", async ({ page }) => {
  const w = world();
  // Night of 10/1 holds typed times for pass 1, 5:00-6:30 AM 10/2, and no pass list (no walk rows, no typed pass): the server reads
  // pass 1 by siteClock, and a new pass at 6:00 AM falls inside it (5:00 <= 6:00 < 6:30).
  w.log = [logRow(1, { shift_id: EARLIER, zone_id: '*', state: 'typed', time_in: '2026-10-02T05:00', time_out: '2026-10-02T06:30', pass_of: 'first', at: '2026-10-02T09:00:00.000-08:00', by_name: 'Matthew' })];
  const calls = await open(page, w);
  await openTimes(page, EARLIER);
  await page.click('#st_addpass');
  await page.fill('#st_in', '06:00');
  await page.click('#st_save');
  await expect(page.locator('#st_err')).toHaveText('That time is inside pass 1');
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#st_pass')).toHaveValue('new');
  await expect(page.locator('#st_save')).toBeEnabled();
  expect(calls_(calls, 'addPass')).toHaveLength(1);
});

test('Remove this pass asks first, then sends undoPass {pass_id}', async ({ page }) => {
  const w = world();
  w.log = [logRow(1, { shift_id: EARLIER, zone_id: '*', state: 'typed_pass', time_in: '2026-10-01T21:30', time_out: '2026-10-01T22:40', at: '2026-10-02T09:00:00.000-08:00', by_name: 'Matthew' })];
  const calls = await open(page, w);
  await openTimes(page, EARLIER);
  expect(await passTexts(page)).toEqual(['Pass 1', 'Pass 2 (typed)', 'New pass']);
  await expect(page.locator('#st_rmpass')).toBeHidden();   // Pass 1 is chosen first: not typed
  await page.selectOption('#st_pass', 'L-1');
  await page.click('#st_rmpass');
  await expect(page.locator('#st_rmask')).toBeVisible();
  await expect(page.locator('#st_rmask')).toContainText('Remove this pass?');
  expect(calls_(calls, 'undoPass')).toHaveLength(0);
  await page.click('#st_rmno');   // Cancel: nothing sent, the confirm goes
  await expect(page.locator('#st_rmask')).toBeHidden();
  expect(calls_(calls, 'undoPass')).toHaveLength(0);
  await page.click('#st_rmpass');
  await page.click('#st_rmyes');
  await expect.poll(() => calls_(calls, 'undoPass').length).toBe(1);
  expect(calls_(calls, 'undoPass')[0]).toMatchObject({ pass_id: 'L-1' });
  await expect(page.locator('#st_saved')).toHaveText('Saved');
  expect(await passTexts(page)).toEqual(['Pass 1', 'New pass']);
  await expect(page.locator('#dlg')).toBeVisible();
});

test('Review Focus 1: adding a typed pass for last night leaves today\'s walk rows on the Storm tab as they were', async ({ page }) => {
  const w = world();
  w.log = [CLEARED_NOW];
  await open(page, w);
  const cleared = page.locator('[data-walk][data-state="cleared"][aria-pressed="true"]');
  await expect(cleared).toHaveCount(1);
  await openTimes(page, EARLIER);
  await page.click('#st_addpass');
  await page.fill('#st_in', '21:30');
  await page.fill('#st_out', '22:40');
  await page.click('#st_save');
  await expect(page.locator('#st_saved')).toHaveText('Saved');
  await page.click('#dlgClose');
  await expect(page.locator('#dlg')).toBeHidden();
  // The typed pass is never a Clean again: the walk stays Cleared and no pass line appears under the site.
  await expect(cleared).toHaveCount(1);
  await expect(page.locator('[data-passline="S1"]')).toHaveCount(0);
});

test('crew never sees Set times', async ({ page }) => {
  await open(page, world(), 'tok-crew');
  await expect(page.locator('[data-card="S1"]')).toBeVisible();
  await expect(page.locator('[data-settimes]')).toHaveCount(0);
});

test('in Spanish the Pass picker, its buttons and a refusal read in Spanish; the name is kept', async ({ page }) => {
  const w = world();
  w.log = [CLEARED_NOW, AGAIN_NOW, logRow(3, { shift_id: NOW, zone_id: '*', state: 'typed', time_in: '2026-10-03T05:00', time_out: '2026-10-03T05:50', pass_of: 'first', at: '2026-10-03T07:00:00.000-08:00', by_name: 'Matthew' })];
  await open(page, w, 'tok-matt', 'es');
  await openTimes(page, NOW);
  expect(await passTexts(page)).toEqual(['Pasada 1', 'Pasada 2 (Limpiar de nuevo 6:02 AM por Dana Fake)', 'Pasada nueva']);
  await expect(page.locator('#st_addpass')).toHaveText('Agregar una pasada');
  await page.click('#st_addpass');
  await page.fill('#st_in', '05:10');   // inside pass 1 (5:00-5:50 typed): 'That time is inside pass 1'
  await page.click('#st_save');
  await expect(page.locator('#st_err')).toHaveText('Esa hora está dentro de la pasada 1');
});

test('Add a pass on the shift the site line shows stays open too, on the new pass', async ({ page }) => {
  // The plain Set times save closes when the saved shift is the one the line shows (night-2026-10-02 here). An added pass never
  // closes: its Out may follow, and the picker shows it. Worked on paper: night of 10/2 has the cleared tap (pass 1); a typed pass
  // at 6:20 AM 10/3 sits after it as pass 2.
  const w = world();
  w.log = [CLEARED_NOW];
  const calls = await open(page, w);
  await openTimes(page, NOW);
  await page.click('#st_addpass');
  await page.fill('#st_in', '06:20');
  await page.click('#st_save');
  await expect(page.locator('#st_saved')).toHaveText('Saved');
  expect(calls_(calls, 'addPass')[0]).toMatchObject({ shift_id: NOW, time_in: '2026-10-03T06:20', time_out: '' });
  await expect(page.locator('#dlg')).toBeVisible();
  expect(await passTexts(page)).toEqual(['Pass 1', 'Pass 2 (typed)', 'New pass']);
});

// ---- Task 7 fix round 1 (review, 12/15/26) ----

test("Set times on Pass 1 does not show pass 2's Arrived / Left on a FILLED night; on Pass 2 it does (the sheet's own per-pass clock)", async ({ page }) => {
  const w = world();
  // Night of 10/2: a cleared tap at 5:30 AM (pass 1), a Clean again at 6:02 AM (pass 2 starts, seq 2), then Arrived 6:10 AM and
  // Left 6:40 AM (seq 3, 4), and a typed pass 7:00 -> 7:30 AM (seq 5), so the night is FILLED (Ruling R25). Worked on paper (R5): pass 1's
  // window ends at the Clean again's seq, so the marks are pass 2's (nothing is carried: no mark at or below the again); pass 1 has only its
  // walk tap, which the Held line does not count ("nothing yet"); pass 2 holds In 6:10 AM · Out 6:40 AM (tapped).
  w.log = [CLEARED_NOW, AGAIN_NOW,
    logRow(3, { shift_id: NOW, zone_id: '*', state: 'arrived', at: '2026-10-03T06:10:00.000-08:00' }),
    logRow(4, { shift_id: NOW, zone_id: '*', state: 'left', at: '2026-10-03T06:40:00.000-08:00' }),
    logRow(5, { shift_id: NOW, zone_id: '*', state: 'typed_pass', time_in: '2026-10-03T07:00', time_out: '2026-10-03T07:30', at: '2026-10-03T08:00:00.000-08:00' })];
  await open(page, w);
  await openTimes(page, NOW);
  await expect(page.locator('#st_pass')).toHaveValue('first');
  await expect(page.locator('#st_held')).toHaveText('Held: nothing yet');
  await page.selectOption('#st_pass', 'L-2');
  await expect(page.locator('#st_held')).toContainText('6:10');
  await expect(page.locator('#st_held')).toContainText('6:40');
  await page.selectOption('#st_pass', 'first');
  await expect(page.locator('#st_held')).toHaveText('Held: nothing yet');
});

test('Set times on Pass 1 on a night nobody filled holds siteClock, as before past-shift fill (the server\'s R40 check reads the same)', async ({ page }) => {
  const w = world();
  // The same night with NO typed pass (Ruling R25): Pass 1's Held line is siteClock over the whole shift, the line the live app shows:
  // the earliest Arrived 6:10 AM and the latest Left 6:40 AM. Pass 2 (a later pass is always its own clock) holds the same 6:10 / 6:40.
  w.log = [CLEARED_NOW, AGAIN_NOW,
    logRow(3, { shift_id: NOW, zone_id: '*', state: 'arrived', at: '2026-10-03T06:10:00.000-08:00' }),
    logRow(4, { shift_id: NOW, zone_id: '*', state: 'left', at: '2026-10-03T06:40:00.000-08:00' })];
  await open(page, w);
  await openTimes(page, NOW);
  await expect(page.locator('#st_pass')).toHaveValue('first');
  await expect(page.locator('#st_held')).toHaveText('Held: In 6:10 AM · Out 6:40 AM');
  await page.selectOption('#st_pass', 'L-2');
  await expect(page.locator('#st_held')).toHaveText('Held: In 6:10 AM · Out 6:40 AM');
});

// A folded first live pass (R13): night of 10/1 has a cleared tap (seq 1); night of 10/2's first row at the site is a Clean again
// at 5:00 AM 10/3 (seq 2), then a cleared tap at 5:10 AM (seq 3). Worked on paper: the head of 10/2 is pass 1 (no again under its
// first row), which has no rows there, so it folds into the first live pass, pass 2 (foldsHead). The picker lists it as
// "Pass 2 (Clean again 5:00 AM by Dana Fake)" with the value 'first' (R14 / R19: where pass-1 times go), and no separate Pass 1.
function foldedWorld() {
  const w = world();
  w.log = [logRow(1, { shift_id: EARLIER, zone_id: 'Z1', state: 'cleared', at: '2026-10-02T05:00:00.000-08:00' }),
    logRow(2, { shift_id: NOW, zone_id: '*', state: 'again', at: '2026-10-03T05:00:00.000-08:00', by_key: 'C09', by_name: 'Dana Fake' }),
    logRow(3, { shift_id: NOW, zone_id: 'Z1', state: 'cleared', at: '2026-10-03T05:10:00.000-08:00' })];
  return w;
}

test("a folded first live pass is listed once, labelled with its Clean again, and sends pass_of 'first'", async ({ page }) => {
  const calls = await open(page, foldedWorld());
  await openTimes(page, NOW);
  expect(await passTexts(page)).toEqual(['Pass 2 (Clean again 5:00 AM by Dana Fake)', 'New pass']);
  expect(await page.locator('#st_pass option').evaluateAll((os) => os.map((o) => o.value))).toEqual(['first', 'new']);
  await page.fill('#st_out', '05:40');
  await page.click('#st_save');
  await expect.poll(() => calls_(calls, 'typeSiteTimes').length).toBe(1);
  expect(calls_(calls, 'typeSiteTimes')[0]).toMatchObject({ shift_id: NOW, time_out: '2026-10-03T05:40', pass_of: 'first' });
});

test('R18: a new pass before the folded first live pass is refused in the dialog, in English and in Spanish', async ({ page, browser }) => {
  // The folded pass 2 starts at its first walk tap, 5:10 AM 10/3 (its clock's In); a new pass at 4:30 AM is before it.
  await open(page, foldedWorld());
  await openTimes(page, NOW);
  await page.click('#st_addpass');
  await page.fill('#st_in', '04:30');
  await page.click('#st_save');
  await expect(page.locator('#st_err')).toHaveText('That time is before pass 2. Type it on pass 2 with Set times.');
  await expect(page.locator('#dlg')).toBeVisible();
  const ctx = await browser.newContext();
  const p2 = await ctx.newPage();
  await open(p2, foldedWorld(), 'tok-matt', 'es');
  await openTimes(p2, NOW);
  await p2.click('#st_addpass');
  await p2.fill('#st_in', '04:30');
  await p2.click('#st_save');
  await expect(p2.locator('#st_err')).toHaveText('Esa hora es antes de la pasada 2. Escríbela en la pasada 2 con Poner horas.');
  await ctx.close();
});

test('a refusal refills the picker: a typed pass another admin removed disappears, the refusal stays', async ({ page }) => {
  const w = world();
  w.log = [logRow(1, { shift_id: EARLIER, zone_id: '*', state: 'typed_pass', time_in: '2026-10-01T21:30', time_out: '2026-10-01T22:40', at: '2026-10-02T09:00:00.000-08:00', by_name: 'Matthew' })];
  await open(page, w);
  await openTimes(page, EARLIER);
  await page.selectOption('#st_pass', 'L-1');
  // Another admin removes it on their phone: the row lands in the Sheet, not yet on this phone.
  w.log.push(logRow(2, { shift_id: EARLIER, zone_id: '*', state: 'typed_pass_undone', undoes: 'L-1', at: '2026-10-03T07:40:00.000-08:00', by_name: 'Ben Ashford' }));
  await page.fill('#st_out', '22:50');
  await page.click('#st_save');
  await expect(page.locator('#st_err')).toHaveText('That pass is not at this site in that shift');
  expect(await passTexts(page)).toEqual(['Pass 1', 'New pass']);
  await expect(page.locator('#st_pass')).toHaveValue('first');
  await expect(page.locator('#st_rmpass')).toBeHidden();
  await expect(page.locator('#st_err')).toHaveText('That pass is not at this site in that shift');
});

// Task 8: the For BT panel's pass choice. Shift NOW has two passes at Big Clinic: pass 1 = one walk tap at 5:30 AM (In and Out both 5:30 AM,
// no marks), pass 2 = a pass typed from BT, 7:10 AM to 7:25 AM. The panel opens on the LATEST pass; choosing Pass 1 swaps Time In / Out.
test('For BT: pass choice changes Time In (default the latest pass, Pass 1 reads its own)', async ({ page }) => {
  const w = world();
  w.log = [CLEARED_NOW, logRow(2, { shift_id: NOW, zone_id: '*', state: 'typed_pass', time_in: '2026-10-03T07:10', time_out: '2026-10-03T07:25', at: '2026-10-03T07:28:00.000-08:00', by_name: 'Matthew' })];
  await open(page, w);
  await page.locator('[data-bt="S1"]').click();
  await expect(page.locator('#bt_panel')).toBeVisible();
  expect(await page.locator('#bt_pass option').allTextContents()).toEqual(['Pass 1', 'Pass 2 (typed)']);
  await expect(page.locator('#bt_pass')).toHaveValue('1');
  await expect(page.locator('[data-btrow="in"] .bt-val')).toHaveText('7:10 AM');
  await expect(page.locator('[data-btrow="out"] .bt-val')).toHaveText('7:25 AM');
  await expect(page.locator('[data-btrow="notes"] .bt-val')).toContainText('Pass 2: In 7:10 AM · Out 7:25 AM');
  await page.selectOption('#bt_pass', '0');
  await expect(page.locator('[data-btrow="in"] .bt-val')).toHaveText('5:30 AM');
  await expect(page.locator('[data-btrow="out"] .bt-val')).toHaveText('5:30 AM');
  await expect(page.locator('[data-btcopy="in"]')).toHaveCount(1);
});

test('For BT: a site with one pass has no pass choice', async ({ page }) => {
  const w = world();
  w.log = [CLEARED_NOW];
  await open(page, w);
  await page.locator('[data-bt="S1"]').click();
  await expect(page.locator('#bt_panel')).toBeVisible();
  await expect(page.locator('#bt_pass')).toHaveCount(0);
  await expect(page.locator('[data-btrow="in"] .bt-val')).toHaveText('5:30 AM');
});
