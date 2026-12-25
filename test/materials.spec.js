// The Storm tab's Materials box (season material counter, 12/17/26): a closed <details> for Matt and the dispatcher, under the
// outlook card. The page: nothing asked until it is opened, the numbers, who gets it, a failed read with Retry, a late reply,
// Spanish, the 320 px fit. The words and sums are lib/materialsui.js (test/materialsui.test.js); the sums are the server's
// (CrewStats.materials). The real page over file://, its own small fake backend, made-up names only.
//
// The fake's reply, worked on paper (same fixture as the node test): total 412 bags (20,600 lb) and 96 buckets (7,200 lb);
//   ANTHC 180 bags . 12 buckets (Annex North 60 + 12, Annex South 120); No customer 1 bag . 1 bucket (Old Lot, archived).
const { test, expect } = require('./no-real-weather.js');
const path = require('path');
const url = require('url');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const { isSnow } = require('./snow-url.js');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');
const CLOCK = '2026-12-06T02:40:00.000Z';   // 5:40 PM in Alaska

test.use({ timezoneId: 'America/Anchorage' });

const WHO = { 'tok-matt': { name: 'Matthew', role: 'admin', crew_id: null }, 'tok-ben': { name: 'Ben Dispatch', role: 'admin', crew_id: 'C02' },
  'tok-alex': { name: 'Alex Test', role: 'lead', crew_id: 'C01' }, 'tok-jordan': { name: 'Jordan Demo', role: 'crew', crew_id: 'C03' } };
const REPLY = {
  season: '2026-27', counted_at: '2026-12-17T19:42:00', total: { bags: 412, buckets: 96 },
  sites: [
    { id: 'S1', name: 'Annex North', customer: 'ANTHC', archived: false, bags: 60, buckets: 12 },
    { id: 'S2', name: 'Annex South', customer: 'ANTHC', archived: false, bags: 120, buckets: null },
    { id: 'S4', name: 'Old Lot', customer: '', archived: true, bags: 1, buckets: 1 },
  ],
};
function world() {
  return {
    crew: [{ id: 'C01', name: 'Alex Test', rev: 1, phone: '', is_lead: true }, { id: 'C02', name: 'Ben Dispatch', rev: 1, phone: '', is_lead: false, dispatch: true },
      { id: 'C03', name: 'Jordan Demo', rev: 1, phone: '', is_lead: false }],
    sites: [{ id: 'S1', name: 'PAC', rev: 1 }], routes: [{ id: 'R1', name: 'N1', rev: 1, site_ids: ['S1'] }],
    post: { id: 'P1', rev: 1, shift: 'night-2026-12-05', posted_at: '2026-12-06T01:00:00.000Z',
      people: { C01: { name: 'Alex Test', phone: null, shifts: { night: 0, day: 0 } }, C03: { name: 'Jordan Demo', phone: null, shifts: { night: 0, day: 0 } } },
      routes: [{ id: 'R1', name: 'N1', sites: [{ id: 'S1', name: 'PAC' }], lead: 'C01', members: ['C03'] }] },
    asks: [], replies: [], hold: null,
  };
}
function fakeSnow(state) {
  return async (body) => {
    const v = { version: 'heatoff-1', action: body.action };
    const me = WHO[body.token];
    if (!me) return { ok: false, code: 'signin', reason: 'Session expired. Sign in again.', ...v };
    const admin = me.role === 'admin';
    if (body.action === 'bootstrap') {
      const crew = admin ? state.crew : state.crew.map((c) => ({ id: c.id, name: c.name, phone: c.phone, photo_thumb: null, is_lead: c.is_lead }));
      const out = { ok: true, me, admin_name: 'Matthew', sites: state.sites, routes: state.routes, zones: [], crew, post: state.post, push_ids: [], ...v };
      if (admin) Object.assign(out, { moves: [], callouts: [], gear: [] });
      else out.card = { id: me.crew_id, name: me.name, pending: false, phone: null };
      return out;
    }
    if (body.action === 'getPost') return { ok: true, post: state.post, ...v };
    if (body.action === 'getShiftLog') {
      const out = { ok: true, cursor: { posts: 0 }, reset: { posts: false }, posts: [], ...v };
      ['log', 'storms', 'visits', 'trucks', 'sheets'].forEach((t) => { out[t] = []; out.cursor[t] = 0; out.reset[t] = false; });
      return out;
    }
    if (body.action === 'getMaterials') {
      state.asks.push(me.name);
      if (!admin) return { ok: false, code: 'forbidden', reason: 'Only Matt can do that.', ...v };
      if (state.hold) await state.hold;
      if (state.failing) return 'abort';
      const r = state.replies.length ? state.replies.shift() : REPLY;
      return r === 'abort' ? r : { ok: true, ...r, ...v };
    }
    return { ok: false, code: 'error', reason: 'not in the fake: ' + body.action, ...v };
  };
}
async function open(page, w, token = 'tok-matt', o = {}) {
  await page.setViewportSize({ width: o.width || 390, height: 760 });
  await page.clock.install({ time: new Date(CLOCK) });
  if (o.lang) await page.addInitScript((l) => localStorage.setItem('snow-lang', l), o.lang);
  const fake = fakeSnow(w);
  await page.route(isSnow, async (route) => {
    const out = await fake(JSON.parse(route.request().postData() || '{}'));
    if (out === 'abort') return route.abort('failed');
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(out) });
  });
  await page.route(isInv, (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ profiles: [] }) }));
  await page.addInitScript((t) => localStorage.setItem('titan-snow-token', t), token);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(PAGE);
  await page.click('nav [data-tab="storm"]');
  await expect(page.locator('#stormhead')).toBeVisible();
  return errors;
}
const lines = (page) => page.locator('#matbox').evaluate((b) => b.innerText.split('\n').map((s) => s.trim()).filter(Boolean));

// The failure, after the read's two quiet retries. Their waits (1.5 s, then 4 s: lib/api.js) start one after the other, each when the try
// before it has failed, so one jump of the clock cannot cover both: step it until the words are there.
const failed = (page, words) => expect(async () => {
  await page.clock.fastForward(4000);
  await expect(page.locator('#matbox')).toContainText(words, { timeout: 250 });
}).toPass({ timeout: 10000 });

test.describe('materials box:', () => {
  test('Matt sees it closed, under the outlook card, and nothing is asked until he opens it', async ({ page }) => {
    const w = world();
    await open(page, w);
    await expect(page.locator('#materials')).toBeVisible();
    await expect(page.locator('#materials > summary')).toHaveText('Materials');
    expect(await page.locator('#materials').evaluate((d) => d.open)).toBe(false);
    expect(await page.locator('#outlook + #materials').count()).toBe(1);
    await page.waitForTimeout(300);
    expect(w.asks).toEqual([]);
  });

  test('opening it counts once and shows the numbers; closing and opening again inside 10 minutes asks nothing more', async ({ page }) => {
    const w = world();
    await open(page, w);
    await page.click('#materials > summary');
    await expect(page.locator('#matbox')).toContainText('Materials, season 2026-27');
    expect(await lines(page)).toEqual(['Materials, season 2026-27', '(counted 7:42 PM)', 'Ice melt 412 bags (20,600 lb)', 'Sand 96 buckets (7,200 lb)',
      'ANTHC · 180 bags · 12 buckets', 'Annex North 60 bags · 12 buckets', 'Annex South 120 bags', 'No customer · 1 bag · 1 bucket', 'Old Lot (archived) 1 bag · 1 bucket']);
    expect(w.asks).toEqual(['Matthew']);
    await page.click('#materials > summary');
    expect(await page.locator('#materials').evaluate((d) => d.open)).toBe(false);
    await page.click('#materials > summary');
    await expect(page.locator('#matbox')).toContainText('Ice melt 412 bags');
    expect(w.asks).toEqual(['Matthew']);
    // 11 minutes later it counts again
    await page.clock.fastForward(11 * 60 * 1000);
    await page.click('#materials > summary');
    await page.click('#materials > summary');
    await expect.poll(() => w.asks.length).toBe(2);
  });

  test('the dispatcher card sees it too', async ({ page }) => {
    const w = world();
    await open(page, w, 'tok-ben');
    await page.click('#materials > summary');
    await expect(page.locator('#matbox')).toContainText('Ice melt 412 bags');
  });

  for (const [who, token] of [['a Board lead', 'tok-alex'], ['a crew phone', 'tok-jordan']]) {
    test(who + ' has no Materials box and never asks', async ({ page }) => {
      const w = world();
      await open(page, w, token);
      await page.waitForTimeout(300);
      await expect(page.locator('#materials')).toHaveCount(0);
      expect(w.asks).toEqual([]);
    });
  }

  test('a failed read says so, never "Not saved"; Retry counts again', async ({ page }) => {
    const w = world();
    w.failing = true;   // every try is dropped: the read's own quiet retries (1.5 s, 4 s) run out first
    await open(page, w);
    await page.click('#materials > summary');
    await failed(page, 'Could not count the materials.');
    await expect(page.locator('#materials')).not.toContainText('Not saved');
    const before = w.asks.length;
    w.failing = false;
    await page.click('#matRetry');
    await expect(page.locator('#matbox')).toContainText('Ice melt 412 bags');
    expect(w.asks.length).toBe(before + 1);
  });

  test('closing the box before the reply lands draws nothing and throws nothing', async ({ page }) => {
    const w = world();
    let release; w.hold = new Promise((r) => { release = r; });
    const errors = await open(page, w);
    await page.click('#materials > summary');
    await expect(page.locator('#matbox')).toContainText('Counting…');
    await page.click('#materials > summary');                       // closed again while the answer is out
    release();
    await page.waitForTimeout(400);
    await expect(page.locator('#matbox')).toHaveCount(0);
    expect(await page.locator('#materials').evaluate((d) => d.open)).toBe(false);
    expect(await page.locator('#materials').innerText()).toBe('Materials');
    expect(errors).toEqual([]);
  });

  test('a Spanish phone reads Spanish words, site and customer names as typed', async ({ page }) => {
    const w = world();
    await open(page, w, 'tok-matt', { lang: 'es' });
    await page.click('#materials > summary');
    await expect(page.locator('#matbox')).toContainText('Derretidor de hielo 412 bolsas (20,600 lb)');
    expect(await lines(page)).toEqual(['Materiales, temporada 2026-27', '(contado a las 7:42 PM)', 'Derretidor de hielo 412 bolsas (20,600 lb)', 'Arena 96 cubetas (7,200 lb)',
      'ANTHC · 180 bolsas · 12 cubetas', 'Annex North 60 bolsas · 12 cubetas', 'Annex South 120 bolsas', 'Sin cliente · 1 bolsa · 1 cubeta', 'Old Lot (archivado) 1 bolsa · 1 cubeta']);
    expect(await page.locator('#materials > summary').innerText()).toBe('Materiales');
  });

  test('a Spanish failure and its Retry read in Spanish', async ({ page }) => {
    const w = world();
    w.failing = true;
    await open(page, w, 'tok-matt', { lang: 'es' });
    await page.click('#materials > summary');
    await failed(page, 'No se pudieron contar los materiales.');
    await expect(page.locator('#matRetry')).toHaveText('Reintentar');
  });

  test('at 320 px nothing scrolls sideways, with a long site name', async ({ page }) => {
    const w = world();
    w.replies.push({ ...REPLY, sites: [{ id: 'S1', name: 'Anchorage Native Medical Center Annex North Loading Dock', customer: 'Alaska Native Tribal Health Consortium', archived: true, bags: 12345.5, buckets: 6789 }] });
    await open(page, w, 'tok-matt', { width: 320 });
    await page.click('#materials > summary');
    await expect(page.locator('#matbox')).toContainText('Loading Dock');
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over).toBeLessThanOrEqual(0);
  });
});
