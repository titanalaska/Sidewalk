// Past-shift fill, Task 6 (Matt + the dispatcher, 12/15/26): the Site card's "For:" shift picker (admins only) and quarter
// bags / buckets. The real page over file:// at 320 px against a small fake backend that mirrors the server's saveVisit
// (pastfill-1): `shift_id` absent = the current shift; present from a non-admin = forbidden 'Only Matt or the dispatcher can fill an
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
    const v = { version: 'pastfill-1', action: body.action };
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

test('admin picks Night of 10/1, types 0.75 bags, Save sends shift_id and ice_melt_bags 0.75; every box goes, blank as empty', async ({ page }) => {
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
  // The past card sends every box, so a blank clears: depth, buckets, materials, shoveled all present and empty.
  expect(s[0].depth_in).toBe('');
  expect(s[0].sand_buckets).toBe('');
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
