// Heat off (Matt, 12/23/26): while a site's heat is off its heated walks are worked like sidewalks. What everyone sees, on the real
// page over file://. The fake backend answers the server's reply shapes and calls the SAME shared functions the server calls
// (lib/shiftlog.js crewZones / walksFor / checkTap / heatResets). Made-up site and people only.
//
// The world, worked on paper. A storm open since midnight 10/3 (Alaska), the night of 10/2; Jordan Demo is posted on N1 = Birch Clinic
// (S1), which has, by name (CrewShiftLog.walksFor):
//   ZH "Heated walk" heated | ZN "Night door" heated + new concrete | ZW "Walk" sidewalk
// flip() is the server's switch at 1:30 AM: the site gets heat_off + heat_off_at, and each heated walk now marked Checked gets a
// heat row (state none, heat 'off', no undoes).
const { test, expect } = require('./no-real-weather.js');
const path = require('path');
const url = require('url');
const SL = require('../lib/shiftlog.js');
const siteTapFake = require('./sitetap-fake.js');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const { isSnow } = require('./snow-url.js');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');
const CLOCK = '2026-10-03T07:30:00-08:00';
const OFF_AT = '2026-10-03T01:30:00.000-08:00';
const PAC = [-149.8885, 61.2177];
const DEGR = Math.PI / 180, RE = 6371000;
const ring = (lng, lat, eastM, northM) => {
  const e = eastM / (RE * Math.cos(lat * DEGR)) / DEGR, n = northM / RE / DEGR;
  return [[lng, lat], [lng + e, lat], [lng + e, lat + n], [lng, lat + n]];
};
const IN_ZH = [PAC[0] + 0.0001, PAC[1] + 0.00032];   // 5 m east, 35.6 m north: inside ZH (33.4-38.4 m)
const zone = (id, name, type, north, extra) => ({ id, site_id: 'S1', name, type, priority: false, note: '', ring: ring(PAC[0], PAC[1] + north, 20, 5), area_sqft: 1076, rev: 1, ...(extra || {}) });
const logRow = (n, zoneId, state, at, extra) => ({ id: 'L-' + n, seq: n, storm_id: 'ST-1', shift_id: 'night-2026-10-02', site_id: 'S1', zone_id: zoneId, state, note: '',
  by_key: 'C03', by_name: 'Jordan Demo', at, off_route: false, snowing_warned: false, undoes: null, ...(extra || {}) });
const world = () => ({
  crew: [{ id: 'C01', name: 'Alex Test' }, { id: 'C03', name: 'Jordan Demo' }],
  routes: [{ id: 'R1', name: 'N1', rev: 1, site_ids: ['S1'] }],
  sites: [{ id: 'S1', name: 'Birch Clinic', rev: 1, map: { center: PAC, zoom: 18 } }],
  zones: [zone('ZW', 'Walk', 'sidewalk', 0), zone('ZH', 'Heated walk', 'heated', 0.0003), zone('ZN', 'Night door', 'heated', 0.0006, { new_concrete: true })],
  storms: [{ id: 'ST-1', seq: 1, kind: 'start', storm_id: 'ST-1', at: '2026-10-03T00:00:00.000-08:00', by_name: 'Matthew' }],
  log: [],
});
const post = { id: 'P1', rev: 1, shift: 'night-2026-10-02', posted_at: '2026-10-03T00:12:00.000Z',
  routes: [{ id: 'R1', name: 'N1', sites: [{ id: 'S1', name: 'Birch Clinic' }], lead: 'C01', members: ['C03'] }],
  people: { C01: { name: 'Alex Test', phone: '555-0101', shifts: { night: 3, day: 1 } }, C03: { name: 'Jordan Demo', phone: '555-0103', shifts: { night: 2, day: 0 } } } };

function flip(w, at = OFF_AT) {
  w.sites = w.sites.map((s) => ({ ...s, heat_off: true, heat_off_at: at }));
  if (SL.stormState(w.storms).open) {
    SL.heatResets(w.log, 'ST-1', ['S1'], w.zones).forEach((r) => {
      const n = w.log.length + 1;
      w.log.push(logRow(n, r.zone_id, 'none', at, { heat: 'off', by_key: 'admin', by_name: 'Matthew' }));
    });
  }
}
const ME = { 'tok-matt': { name: 'Matthew', role: 'admin', crew_id: null }, 'tok-jordan': { name: 'Jordan Demo', role: 'crew', crew_id: 'C03' },
  'tok-dana': { name: 'Dana Demo', role: 'admin', crew_id: 'C05' }, 'tok-alex': { name: 'Alex Test', role: 'lead', crew_id: 'C01' } };
// The switch by the server's own rules (setHeat_): admins only; refusals in its order; all or nothing; a site already there counts
// as `already` and keeps its time; turning off with a storm open writes a heat row for each walk still marked Checked.
const HEAT_AT = '2026-10-03T07:32:00.000-08:00';
function setHeat(w, me, req, v) {
  const no = (reason) => ({ ok: false, code: 'invalid', reason, ...v });
  if (me.role !== 'admin') return { ok: false, code: 'forbidden', reason: 'Only Matt can do that.', ...v };
  if (typeof req.off !== 'boolean') return no('Say heat off or heat on');
  const ids = [...new Set((Array.isArray(req.site_ids) ? req.site_ids : []).map(String))];
  if (!ids.length) return no('Pick a site');
  const named = ids.map((id) => w.sites.find((s) => s.id === id && s.archived !== true));
  if (named.some((s) => !s)) return no('Unknown site');
  if (req.off && !named.every((s) => w.zones.some((z) => z.site_id === s.id && z.archived !== true && z.type === 'heated'))) return no('No heated walks there');
  const changed = named.filter((s) => SL.heatOff(s) !== req.off).map((s) => s.id);
  w.sites = w.sites.map((s) => {
    if (!changed.includes(s.id)) return s;
    const next = { ...s, heat_off: req.off };
    if (req.off) next.heat_off_at = HEAT_AT; else delete next.heat_off_at;
    return next;
  });
  let reset = 0;
  if (req.off && SL.stormState(w.storms).open) {
    SL.heatResets(w.log, 'ST-1', ids, w.zones).forEach((r) => {
      w.log.push(logRow(w.log.length + 1, r.zone_id, 'none', HEAT_AT, { site_id: r.site_id, heat: 'off', by_key: 'admin', by_name: me.name }));
      reset++;
    });
  }
  return { ok: true, changed: changed.length, already: ids.length - changed.length, reset, heat: { off: heatList(w) }, ...v };
}
const heatList = (w) => w.sites.filter((s) => s.archived !== true && SL.heatOff(s)).map((s) => ({ id: s.id, at: s.heat_off_at }));
function fakeSnow(w) {
  return (body) => {
    const v = { version: 'heatoff-1', action: body.action };
    const me = ME[body.token];
    if (!me) return { ok: false, code: 'signin', reason: 'Session expired. Sign in again.', ...v };
    const admin = me.role === 'admin';
    if (body.action === 'bootstrap') return { ok: true, me, sites: w.sites, routes: w.routes, zones: w.zones, crew: w.crew, post, moves: [], callouts: [], gear: [], ...v };
    if (body.action === 'getPost') return { ok: true, post, ...v };
    if (body.action === 'getZones') return { ok: true, zones: w.zones.filter((z) => z.archived !== true && (!body.site_id || z.site_id === body.site_id)), ...v };
    if (body.action === 'getShiftLog') {
      const out = { ok: true, cursor: {}, reset: {}, posts: admin && !(body.cursor || {}).posts ? [post] : [], ...v };
      out.cursor.posts = admin ? 1 : 0; out.reset.posts = false;
      [['log', w.log], ['storms', w.storms], ['visits', []], ['trucks', []], ['sheets', []]].forEach(([t, rows]) => {
        const cur = Math.max(0, Math.floor(Number((body.cursor || {})[t]) || 0));
        out[t] = rows.slice(cur).map((r) => ({ ...r }));
        out.cursor[t] = rows.length; out.reset[t] = false;
      });
      out.heat = { off: heatList(w) };
      return out;
    }
    if (body.action === 'setHeat') return setHeat(w, me, body, v);
    if (body.action === 'tapSite' || body.action === 'undoSiteTap') {
      return { ...siteTapFake(w, body, { storm: SL.stormState(w.storms), me, stamp: '2026-10-03T07:31:00.000-08:00', view: (r) => ({ ...r }) }), ...v };
    }
    if (body.action === 'saveZone') {
      const record = { ...body.record, rev: (body.record.rev || 0) + 1, area_sqft: 1076 };
      w.zones = w.zones.map((z) => (z.id === record.id ? record : z));
      return { ok: true, record, ...v };
    }
    if (body.action === 'tapZone') {
      const walk = SL.walksFor(body.site_id, SL.crewZones(w.zones, w.sites)).find((x) => x.zone_id === body.zone_id);
      const why = SL.checkTap({ walk, state: body.state, note: body.note });
      if (why) return { ok: false, code: 'invalid', reason: why, ...v };
      const row = logRow(w.log.length + 1, body.zone_id, body.state, '2026-10-03T07:31:00.000-08:00', walk.heat_off ? { heat_off: true } : {});
      w.log.push(row);
      return { ok: true, record: row, ...v };
    }
    return { ok: false, code: 'error', reason: 'not in the fake: ' + body.action, ...v };
  };
}

const PNG1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
// o: token ('tok-jordan' unless said), lang. The page clock is Playwright's: a 20 s poll is stepped, never waited for.
async function open(page, w, o = {}) {
  const calls = [];
  await page.clock.install({ time: new Date(CLOCK) });
  await page.route((u) => /ancgis\.com|arcgisonline\.com/.test(u.href), (route) => route.fulfill({ contentType: 'image/png', body: PNG1 }));
  const fake = fakeSnow(w);
  // o.hook(body, reply) may take a request over: it returns a promise to wait on before the reply (worked out when the request
  // arrived) is sent, or 'abort' to lose the reply after the server did its work.
  const gate = o.gate || {};
  await page.route(isSnow, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push({ body });
    const answer = JSON.stringify(fake(body));
    const g = gate[body.action] ? gate[body.action](body) : null;
    if (g === 'abort') return route.abort();
    if (g && (await g) === 'abort') return route.abort();
    await route.fulfill({ contentType: 'application/json', body: answer });
  });
  await page.route(isInv, (route) => route.fulfill({ contentType: 'application/json', body: '{}' }));
  await page.addInitScript(([token, lang]) => {
    localStorage.setItem('titan-snow-token', token);
    if (lang) localStorage.setItem('snow-lang', lang);
    window.__printed = 0; window.print = () => { window.__printed++; };
  }, [o.token || 'tok-jordan', o.lang || '']);
  await page.goto(PAGE);
  return calls;
}
async function openStorm(page, w, o = {}) {
  const calls = await open(page, w, o);
  if ((o.token || 'tok-jordan') === 'tok-jordan') await page.waitForFunction(() => window.SnowShiftUI && SnowShiftUI.isLoaded());
  await page.click('nav [data-tab="storm"]');
  if (o.token === 'tok-matt') { await page.locator('[data-openroute="R1"]').click(); await expect(page.locator('#liveBack')).toBeVisible(); }
  await expect(page.locator('[data-shiftsite="S1"]')).toBeVisible();
  return calls;
}
const poll = (page) => page.clock.runFor(21000); // one 20 s tick
const walk = (page, z) => page.locator('[data-walkrow="S1|' + z + '"]');
const buttons = (page, z) => walk(page, z).locator('.walkbtn');
const heatLine = 'Heat is off: work it like a sidewalk';
const featureType = (page, id) => page.evaluate((zid) => { const s = window.SnowMapView && window.SnowMapView.getSource('zones'); const f = s && s._data && s._data.features.find((x) => x.properties.id === zid); return f ? f.properties.type : null; }, id);
// How often the open map was handed a new zone list, from now on.
const spySetZones = (page) => page.evaluate(() => { window.__setZones = 0; const real = window.SnowMap.setZones; window.SnowMap.setZones = (...a) => { window.__setZones++; return real(...a); }; });
const setZonesCount = (page) => page.evaluate(() => window.__setZones);
async function openSiteMap(page) {
  await page.click('.shift-site [data-map="S1"]');
  await expect.poll(() => featureType(page, 'ZH')).not.toBeNull();
}
const tapMap = async (page, [lng, lat]) => {
  await page.locator('#mapbox').evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
  const pt = await page.evaluate(([a, b]) => { const m = window.SnowMapView; m.jumpTo({ center: [a, b] }); const p = m.project([a, b]); const r = m.getCanvas().getBoundingClientRect(); return { x: r.left + p.x, y: r.top + p.y }; }, [lng, lat]);
  await page.mouse.click(pt.x, pt.y);
};

test('a poll brings the site heat-off: the open list changes its buttons by itself, the line shows, Sanded stays sanded', async ({ page }) => {
  const w = world();
  await openStorm(page, w);
  await expect(buttons(page, 'ZH')).toHaveText(['Checked', 'Problem']);
  await expect(buttons(page, 'ZN')).toHaveText(['Checked', 'Problem']);
  await expect(buttons(page, 'ZW')).toHaveText(['Cleared', 'Treated', 'Problem']);
  await expect(page.locator('.walk-heat')).toHaveCount(0);
  await page.evaluate(() => { window.__noReload = 1; });
  flip(w);
  await poll(page);
  await expect(buttons(page, 'ZH')).toHaveText(['Cleared', 'Treated', 'Problem']);
  await expect(buttons(page, 'ZN')).toHaveText(['Cleared', 'Sanded', 'Problem']);
  await expect(walk(page, 'ZH').locator('.walk-heat')).toHaveText(heatLine);
  await expect(walk(page, 'ZH').locator('.walk-name')).toHaveText('Heated walk'); // the "heated" tag is gone
  await expect(walk(page, 'ZN').locator('.walk-nosalt')).toHaveText('Sand only, no salt');
  // the heat line sits above the no-salt line
  expect(await walk(page, 'ZN').evaluate((el) => !!(el.querySelector('.walk-heat').compareDocumentPosition(el.querySelector('.walk-nosalt')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await expect(walk(page, 'ZW').locator('.walk-heat')).toHaveCount(0);
  expect(await page.evaluate(() => window.__noReload)).toBe(1);
  // and the heat back on puts Checked back
  w.sites = w.sites.map((s) => ({ ...s, heat_off: false, heat_off_at: undefined }));
  await poll(page);
  await expect(buttons(page, 'ZH')).toHaveText(['Checked', 'Problem']);
  await expect(page.locator('.walk-heat')).toHaveCount(0);
});

// H and N were Checked and W Cleared: the site's bar reads Done. The flip puts H and N back: 1 of 3.
test('a Checked walk reads Not done with the heat words, has no Undo, and the site bar is no longer green', async ({ page }) => {
  const w = world();
  w.log = [logRow(1, 'ZH', 'checked', '2026-10-03T00:30:00.000-08:00'), logRow(2, 'ZN', 'checked', '2026-10-03T00:31:00.000-08:00'), logRow(3, 'ZW', 'cleared', '2026-10-03T00:32:00.000-08:00')];
  await openStorm(page, w);
  const bar = page.locator('[data-shiftsite="S1"] .site-bar');
  await expect(bar).toHaveAttribute('data-status', 'done');
  await expect(walk(page, 'ZH').locator('[data-undo]')).toHaveCount(1);
  flip(w);
  await poll(page);
  await expect(walk(page, 'ZH').locator('.walk-last')).toHaveText('Not done: the heat went off 1:30 AM');
  await expect(walk(page, 'ZH').locator('[data-undo]')).toHaveCount(0);
  await expect(walk(page, 'ZH').locator('[aria-pressed="true"]')).toHaveCount(0);
  await expect(walk(page, 'ZW').locator('[data-undo]')).toHaveCount(1);
  await expect(bar).toHaveAttribute('data-status', 'working');
});

// The switch is not a tap: Matt's route card still says when the crew last tapped (12:30 AM), not when the heat went off (1:30).
test("Matt's live view: the heat going off is not a \"Last tap\"", async ({ page }) => {
  const w = world();
  w.log = [logRow(1, 'ZH', 'checked', '2026-10-03T00:30:00.000-08:00')];
  await open(page, w, { token: 'tok-matt' });
  await page.click('nav [data-tab="storm"]');
  await expect(page.locator('[data-liveroute="R1"] .live-last')).toHaveText('Last tap 12:30 AM');
  flip(w);
  await poll(page);
  await expect(page.locator('[data-liveroute="R1"] .live-site .live-status')).toHaveText('Not started');
  await expect(page.locator('[data-liveroute="R1"] .live-last')).toHaveText('Last tap 12:30 AM');
});

test('an open map turns the walk from red to the sidewalk blue on that poll, its open card too, and is redrawn only then', async ({ page }) => {
  const w = world();
  await openStorm(page, w);
  await openSiteMap(page);
  expect(await featureType(page, 'ZH')).toBe('heated');
  await tapMap(page, IN_ZH);
  await expect(page.locator('#zonesheet h2')).toContainText('Heated walk');
  await expect(page.locator('#zonesheet')).toContainText('Heated: check only, no melt');
  await spySetZones(page);
  await poll(page); // nothing changed: the map is left alone
  expect(await setZonesCount(page)).toBe(0);
  flip(w);
  await poll(page);
  await expect.poll(() => featureType(page, 'ZH')).toBe('sidewalk');
  expect(await page.evaluate(() => [window.SnowMap.TYPES.sidewalk.color, window.SnowMap.TYPES.heated.color])).toEqual(['#1c6fb0', '#d62828']);
  expect(await setZonesCount(page)).toBe(1);
  await expect(page.locator('#zonesheet')).not.toContainText('Heated: check only');
  await expect(page.locator('#zonesheet')).toContainText('Sidewalk');
  await expect(page.locator('#zonesheet .walkbtn')).toHaveText(['Cleared', 'Treated', 'Problem']);
  await expect(page.locator('#zonesheet .walk-heat')).toHaveCount(1);
  await poll(page);
  expect(await setZonesCount(page)).toBe(1);
});

test("Matt's open map editor is not redrawn by the flip; Done draws the new colours", async ({ page }) => {
  const w = world();
  const calls = await openStorm(page, w, { token: 'tok-matt' });
  await openSiteMap(page);
  await page.click('#mapedit');
  await expect(page.locator('#ed_done')).toBeVisible();
  await spySetZones(page);
  flip(w);
  const before = calls.filter((c) => c.body.action === 'getShiftLog').length;
  await poll(page);
  await expect.poll(() => calls.filter((c) => c.body.action === 'getShiftLog').length).toBeGreaterThan(before);
  await page.clock.runFor(500);
  expect(await setZonesCount(page)).toBe(0);
  expect(await featureType(page, 'ZH')).toBe('heated');
  await page.click('#ed_done');
  await expect.poll(() => featureType(page, 'ZH')).toBe('sidewalk');
});

test('a map card with no walk buttons (opened from Sites) says the line once', async ({ page }) => {
  const w = world(); flip(w);
  await open(page, w, { token: 'tok-matt' });
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-map="S1"]');
  await expect.poll(() => featureType(page, 'ZH')).toBe('sidewalk');
  await tapMap(page, IN_ZH);
  await expect(page.locator('#zonesheet h2')).toContainText('Heated walk');
  await expect(page.locator('#zonesheet .walk-heat')).toHaveText(heatLine);
  await expect(page.locator('#zonesheet .zonewalk')).toHaveCount(0);
});

test('Checked tapped on a phone that has not polled: the server says why, and the buttons follow', async ({ page }) => {
  const w = world();
  await openStorm(page, w);
  flip(w);
  await walk(page, 'ZH').locator('[data-state="checked"]').click();
  await expect(walk(page, 'ZH').locator('.walk-fail')).toContainText('Not saved: The heat is off there. Tap Cleared or Treated.');
  await expect(buttons(page, 'ZH')).toHaveText(['Cleared', 'Treated', 'Problem']);
  await expect(walk(page, 'ZH').locator('.walk-fail')).toBeVisible();
  // the same refused state would be sent again: no Retry
  await expect(walk(page, 'ZH').locator('[data-retry]')).toHaveCount(0);
});

test('Cleared tapped after the heat came back on: the server says why, and there is no Retry', async ({ page }) => {
  const w = world(); flip(w);
  await openStorm(page, w);
  w.sites = w.sites.map((s) => ({ ...s, heat_off: false, heat_off_at: undefined }));
  await walk(page, 'ZH').locator('[data-state="cleared"]').click();
  await expect(walk(page, 'ZH').locator('.walk-fail')).toContainText('Not saved: The heat is on there. Tap Checked.');
  await expect(walk(page, 'ZH').locator('[data-retry]')).toHaveCount(0);
});

// The poll that carries the flip lands while the site map is still loading: there is no map yet to hand the new zones to,
// and nothing flips a second time. The map is held after it is built (with the old zones) and before the app takes it.
test('a flip that lands while the map is loading still turns the walk blue once the map is up', async ({ page }) => {
  const w = world();
  await openStorm(page, w);
  await page.evaluate(() => {
    const real = window.SnowMap.open;
    window.SnowMap.open = (...a) => real(...a).then((m) => new Promise((done) => { window.__release = () => done(m); }));
  });
  await page.click('.shift-site [data-map="S1"]');
  await page.waitForFunction(() => !!window.__release);
  flip(w);
  const polled = page.waitForResponse((r) => isSnow(new URL(r.url())) && /getShiftLog/.test(r.request().postData() || ''));
  await poll(page);
  await polled;
  await page.clock.runFor(500);
  expect(await page.evaluate(() => window.SnowMapView || null)).toBeNull();
  await page.evaluate(() => window.__release());
  await expect.poll(() => featureType(page, 'ZH')).toBe('sidewalk');
});

test('a half-typed Problem note in the open map card stays when the card changes for a flip', async ({ page }) => {
  const w = world();
  await openStorm(page, w);
  await openSiteMap(page);
  await tapMap(page, IN_ZH);
  await page.locator('#zonesheet [data-state="problem"]').click();
  const note = page.locator('#zonesheet [data-note]');
  await note.pressSequentially('ice by the');
  await expect(page.locator('#zonesheet')).toContainText('Heated: check only');
  flip(w);
  await poll(page);
  await expect(page.locator('#zonesheet .walk-heat')).toHaveCount(1);
  await expect(page.locator('#zonesheet')).not.toContainText('Heated: check only');
  await expect(note).toHaveValue('ice by the');
  await expect(note).toBeFocused();
});

// A poll that left before the flip's reply answers after it (S.heatSeq), and a reply with no `heat`. Driven through
// SnowShiftUI.catchUp with a made-up context, so the reply can be held while heatSeq is raised. Nothing is drawn: tab 'sites'.
test('the poll leaves the sites alone when heatSeq moved while it was out, or the reply has no heat', async ({ page }) => {
  await open(page, world(), { token: 'tok-nobody' });
  const out = await page.evaluate(async () => {
    const S = { tab: 'sites', me: null, sites: [{ id: 'S1' }], heatSeq: 0, cursor: {}, last: {}, log: [], storms: [], visits: [], trucks: [], sheets: [], clock: [], btposts: [], trello: [], posts: [] };
    let answer, changed = 0;
    const ctx = { S, $: () => null, read: () => new Promise((r) => { answer = r; }), heatChanged: () => { changed++; } };
    const reply = (heat) => ({ ok: true, ...(heat ? { heat } : {}) });
    const off = { off: [{ id: 'S1', at: '2026-10-03T01:30:00.000-08:00' }] };
    const seen = [], first = S.sites;
    const ask = async (heat, during) => { const p = SnowShiftUI.catchUp(ctx); if (during) during(); answer(reply(heat)); await p; seen.push([S.sites === first, S.sites[0].heat_off === true, changed]); };
    await ask(off, () => { S.heatSeq++; });   // overtaken: ignored
    await ask(null);                          // no heat: nothing changes
    await ask(off);                           // taken, and the map told once
    await ask(off);                           // the same list again: nothing to tell
    await ask(null);                          // no heat: what it has stays
    return seen;
  });
  expect(out).toEqual([[true, false, 0], [true, false, 0], [false, true, 1], [false, true, 1], [false, true, 1]]);
});

test('the printed route list and the printed site map both show the walks as sidewalk work', async ({ page }) => {
  const w = world(); flip(w);
  await open(page, w, { token: 'tok-matt' });
  await page.click('nav [data-tab="storm"]');
  await page.click('#printRouteLists');
  const list = page.locator('#printsheets');
  await expect(list.locator('.rl-heatoff')).toHaveText('Heat is off, clear and treat: Heated walk, Night door');
  await expect(list).not.toContainText('Heated, check only:');
  await expect(list.locator('.rl-nosalt')).toHaveText('Sand only, no salt: Night door');
  expect(await list.locator('.rl-chip-heatoff').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(28, 111, 176)');
  await page.click('#printBack');
  await page.locator('[data-openroute="R1"]').click();
  await openSiteMap(page);
  await expect(page.locator('#mapprint')).toBeEnabled({ timeout: 20000 });
  await page.click('#mapprint');
  await expect(page.locator('#printview[data-mapprint]')).toBeVisible({ timeout: 15000 });
  const row = page.locator('#printsheets .mp-zones tbody tr').filter({ hasText: 'Heated walk' });
  await expect(row).toContainText('Sidewalk');
  await expect(row).not.toContainText('Heated: check only');
});

// The storm ran and ended before the heat went off (ended 5:00, off 7:00): the night keeps its record. The printed page writes a walk
// its own line when it has a note or a Problem: H Checked with a note, N a Problem. Read on today's zones, N's line would say "Heat off".
test("an ended storm's Print sheets keep the heated walks as they were: no \"Heat off\"", async ({ page }) => {
  const w = world();
  w.log = [logRow(1, 'ZH', 'checked', '2026-10-03T02:00:00.000-08:00', { note: 'dry' }),
    logRow(2, 'ZN', 'problem', '2026-10-03T02:01:00.000-08:00', { note: 'ice at the door' })];
  w.storms.push({ id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: '2026-10-03T05:00:00.000-08:00', by_name: 'Matthew' });
  flip(w, '2026-10-03T07:00:00.000-08:00');
  await open(page, w, { token: 'tok-matt' });
  await page.click('nav [data-tab="storm"]');
  await page.click('#printSheets');
  const sheets = page.locator('#printsheets');
  await expect(sheets).toContainText('Heated walk: Checked');
  await expect(sheets).toContainText('Night door: Problem');
  await expect(sheets).not.toContainText('Heat off');
});

// Ended at 5:00, off at 7:00, reopened at 7:10: the night is running again, so its sheet reads today's heat. N's Problem line
// says "Heat off" (the ended night above never does).
test("a storm reopened after the flip is read with today's heat on Print sheets", async ({ page }) => {
  const w = world();
  w.log = [logRow(1, 'ZN', 'problem', '2026-10-03T02:01:00.000-08:00', { note: 'ice at the door' })];
  w.storms.push({ id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: '2026-10-03T05:00:00.000-08:00', by_name: 'Matthew' });
  flip(w, '2026-10-03T07:00:00.000-08:00');
  w.storms.push({ id: 'ST-3', seq: 3, kind: 'reopen', storm_id: 'ST-1', at: '2026-10-03T07:10:00.000-08:00', by_name: 'Matthew' });
  await open(page, w, { token: 'tok-matt' });
  await page.click('nav [data-tab="storm"]');
  await page.click('#printSheets');
  const sheets = page.locator('#printsheets');
  await expect(sheets).toContainText('Night door: Problem');
  await expect(sheets).toContainText('Heat off');
});

for (const lang of ['en', 'es']) {
  for (const scheme of ['light', 'dark']) {
    test('320 px, ' + lang + ', ' + scheme + ': the walk rows and the map card are no wider than the screen', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 700 });
      await page.emulateMedia({ colorScheme: scheme });
      const w = world();
      w.log = [logRow(1, 'ZH', 'checked', '2026-10-03T00:30:00.000-08:00')];
      flip(w);
      await openStorm(page, w, { lang });
      const es = lang === 'es';
      await expect(walk(page, 'ZH').locator('.walk-heat')).toHaveText(es ? 'La calefacción está apagada: trabájala como una banqueta' : heatLine);
      await expect(walk(page, 'ZH').locator('.walk-last')).toHaveText(es ? 'Pendiente: la calefacción se apagó a la 1:30 AM' : 'Not done: the heat went off 1:30 AM');
      const wide = () => page.evaluate(() => {
        const bad = [...document.querySelectorAll('main *, #zonesheet *')].filter((el) => !el.closest('#mapbox') && el.getBoundingClientRect().right > 320.5).map((el) => el.className || el.tagName);
        return { scroll: document.documentElement.scrollWidth, bad };
      });
      expect(await wide()).toEqual({ scroll: 320, bad: [] });
      await openSiteMap(page);
      await tapMap(page, IN_ZH);
      await expect(page.locator('#zonesheet .walk-heat')).toBeVisible();
      expect(await wide()).toEqual({ scroll: 320, bad: [] });
    });
  }
}

// ---- the box and the reminder (Task 5) ----
// A bigger world for the switch, worked on paper. Acme Health: Alder Pharmacy (S2: 3 heated walks, 5,000 + 5,000 + 5,950 =
// 15,950 sq ft) and Birch Clinic (S1: ZH + ZN = 2 heated walks, 2,152). Borough Fire: Aspen Station (S3, 1 walk, 500).
// No customer: Dogwood Yard (S4, 1 walk, 200). Elm Depot (S5) is archived, Fir Lot (S6) has no heated walk.
const big = () => {
  const w = world();
  const z = (id, site, area, extra) => ({ id, site_id: site, name: id, type: 'heated', priority: false, note: '', ring: ring(PAC[0], PAC[1], 5, 5), area_sqft: area, rev: 1, ...(extra || {}) });
  w.sites = [{ ...w.sites[0], customer: 'Acme Health' }, { id: 'S2', name: 'Alder Pharmacy', customer: 'Acme Health', rev: 1 },
    { id: 'S3', name: 'Aspen Station', customer: 'Borough Fire', rev: 1 }, { id: 'S4', name: 'Dogwood Yard', rev: 1 },
    { id: 'S5', name: 'Elm Depot', customer: 'Borough Fire', rev: 1, archived: true }, { id: 'S6', name: 'Fir Lot', customer: 'Borough Fire', rev: 1 }];
  w.zones = w.zones.concat([z('Z21', 'S2', 5000), z('Z22', 'S2', 5000), z('Z23', 'S2', 5950), z('Z31', 'S3', 500), z('Z41', 'S4', 200), z('Z51', 'S5', 900),
    { ...z('Z61', 'S6', 700), type: 'sidewalk' }]);
  return w;
};
const offSince = (w, ids, at = OFF_AT) => { w.sites = w.sites.map((s) => (ids.includes(s.id) ? { ...s, heat_off: true, heat_off_at: at } : s)); };
const heats = (calls) => calls.filter((c) => c.body.action === 'setHeat').map((c) => ({ off: c.body.off, site_ids: c.body.site_ids }));
const box = (page) => page.locator('#heatbox');
const row = (page, id) => page.locator('#heatbox [data-heatrow="' + id + '"]');
const tick = (page, id) => row(page, id).locator('input');
const offBtn = (page) => page.locator('#heat_go');
const onBtn = (page) => page.locator('#heat_on');
const openBtn = (page) => page.locator('#heatOpen');
const card = (page) => page.locator('#heatcard');
async function openSites(page, w, o = {}) {
  const calls = await open(page, w, { token: 'tok-matt', ...o });
  await page.click('nav [data-tab="sites"]');
  await expect(page.locator('[data-site="S1"]')).toBeVisible();
  return calls;
}
async function openBox(page, w, o = {}) {
  const calls = await openSites(page, w, o);
  await openBtn(page).click();
  await expect(box(page)).toBeVisible();
  return calls;
}
// Set window.__back once the app has been handed the reply to this action (a response seen by Playwright is not yet read by the
// page). Call before the tap that asks: the app picks up SnowApi's function when it builds its context for that tap.
const spyReply = (page, fn, action) => page.evaluate(([f, a]) => {
  window.__back = 0;
  const real = window.SnowApi[f];
  window.SnowApi[f] = (name, body) => { const p = real(name, body); if (name === a) p.then(() => { window.__back++; }); return p; };
}, [fn, action]);
const replied = (page) => page.waitForFunction(() => window.__back > 0);
const held = () => { let release; const p = new Promise((r) => { release = r; }); return { p, release }; };

test('the box lists every live site with heated walks by customer, counts and square feet, nothing ticked and the button off', async ({ page }) => {
  await openSites(page, big());
  await expect(openBtn(page)).toHaveText('Heated walks');
  await openBtn(page).click();
  await expect(box(page).locator('h2').first()).toHaveText('Heated walks');
  await expect(box(page).locator('[data-heatrow]')).toHaveCount(4);
  expect(await box(page).locator('[data-heatrow] .grp-site').allTextContents()).toEqual(['Alder Pharmacy', 'Birch Clinic', 'Aspen Station', 'Dogwood Yard']);
  expect(await box(page).locator('.grp-bar .site-group').allTextContents()).toEqual(['Acme Health', 'Borough Fire', 'No customer yet']);
  await expect(row(page, 'S2')).toContainText('3 heated walks · 15,950 sq ft');
  await expect(row(page, 'S1')).toContainText('2 heated walks · 2,152 sq ft');
  await expect(row(page, 'S3')).toContainText('1 heated walk · 500 sq ft');
  await expect(box(page).locator('input:checked')).toHaveCount(0);
  await expect(offBtn(page)).toHaveText('Turn heat off at 0 sites');
  await expect(offBtn(page)).toBeDisabled();
  await expect(onBtn(page)).toHaveCount(0);
});

test('no heated walk anywhere: no button on the Sites tab', async ({ page }) => {
  const w = big(); w.zones = w.zones.filter((z) => z.type !== 'heated');
  await openSites(page, w);
  await expect(openBtn(page)).toHaveCount(0);
});

test('Tick all for a customer, one tap turns them off together: the exact request, the lists swap, then the same box turns them on', async ({ page }) => {
  const w = big();
  const calls = await openBox(page, w);
  await box(page).locator('[data-heatall="Acme Health"]').click();
  await expect(box(page).locator('[data-heatall="Acme Health"]')).toHaveText('Untick all');
  await expect(box(page).locator('input:checked')).toHaveCount(2);
  await expect(offBtn(page)).toHaveText('Turn heat off at 2 sites');
  await offBtn(page).click();
  await expect(page.locator('#toast')).toHaveText('Saved');
  expect(heats(calls)).toEqual([{ off: true, site_ids: ['S2', 'S1'] }]);
  await expect(box(page)).toBeVisible();
  await expect(box(page).locator('#heat_off_sec [data-heatrow] .grp-site')).toHaveText(['Alder Pharmacy', 'Birch Clinic']);
  await expect(row(page, 'S1')).toContainText('Off since 10/3 7:32 AM');
  await expect(box(page).locator('input:checked')).toHaveCount(0);
  await expect(offBtn(page)).toBeDisabled();
  await expect(onBtn(page)).toHaveText('Turn heat on at 0 sites');
  await expect(onBtn(page)).toBeDisabled();
  await page.click('#dlgClose');
  await expect(openBtn(page)).toHaveText('Heated walks 2 off');
  await openBtn(page).click();
  await tick(page, 'S1').check();
  await expect(onBtn(page)).toHaveText('Turn heat on at 1 site');
  await onBtn(page).click();
  await expect.poll(() => heats(calls).length).toBe(2);
  expect(heats(calls)[1]).toEqual({ off: false, site_ids: ['S1'] });
  await expect(box(page).locator('#heat_off_sec [data-heatrow]')).toHaveCount(1);
  await page.click('#dlgClose');
  await expect(openBtn(page)).toHaveText('Heated walks 1 off');
});

test("the phone's Back leaves the box and the app stays on the Sites tab", async ({ page }) => {
  await openBox(page, big());
  await page.goBack();
  await expect(page.locator('#dlg')).not.toBeVisible();
  await expect(openBtn(page)).toBeVisible();
});

test('the storm-open line shows only with a storm open', async ({ page }) => {
  const w = big(); w.storms = [];
  await openBox(page, w);
  await page.waitForFunction(() => SnowShiftUI.isLoaded()); // the rows are in: a storm would be known by now
  await expect(offBtn(page)).toBeVisible();
  await expect(box(page)).not.toContainText('A storm is open');
});

// Opened from the Sites tab the phone has read no rows yet: the box asks once, and the storm line lands with the ticks kept.
test('the box asks for the newest rows once when it opens; the storm line arrives with the ticks kept, and it opens without waiting', async ({ page }) => {
  const w = big(), h = held();
  const calls = await openSites(page, w, { gate: { getShiftLog: () => h.p } });
  await openBtn(page).click();
  await tick(page, 'S3').check();
  await expect(box(page)).not.toContainText('A storm is open');
  h.release();
  await expect(box(page)).toContainText('A storm is open: walks marked Checked go back to Not done.');
  await expect(tick(page, 'S3')).toBeChecked();
  await expect(offBtn(page)).toHaveText('Turn heat off at 1 site');
  expect(calls.filter((c) => c.body.action === 'getShiftLog')).toHaveLength(1);
});

test('a site someone else switched leaves its list and loses its tick', async ({ page }) => {
  const w = big(), h = held();
  await openSites(page, w, { gate: { getShiftLog: () => h.p } });
  await openBtn(page).click();
  await tick(page, 'S3').check();
  await tick(page, 'S4').check();
  h.release();
  await expect(box(page)).toContainText('A storm is open');
  offSince(w, ['S3']);
  await page.click('#dlgClose');
  await page.click('nav [data-tab="storm"]');
  await card(page).locator('#heatChange').click();
  await expect(row(page, 'S3')).toContainText('Off since');
  await expect(tick(page, 'S3')).not.toBeChecked();
  await expect(offBtn(page)).toHaveText('Turn heat off at 0 sites');
});

// The same, with the box open the whole time: a poll on the Storm tab moves S3 to the off list.
test('a poll while the box is open moves a switched site across and drops its tick, the other ticks stay', async ({ page }) => {
  const w = big(); offSince(w, ['S4']);
  await open(page, w, { token: 'tok-matt' });
  await page.click('nav [data-tab="storm"]');
  await card(page).locator('#heatChange').click();
  await tick(page, 'S2').check();
  await tick(page, 'S3').check();
  offSince(w, ['S3']);
  await poll(page);
  await expect(row(page, 'S3')).toContainText('Off since');
  await expect(tick(page, 'S3')).not.toBeChecked();
  await expect(tick(page, 'S2')).toBeChecked();
  await expect(offBtn(page)).toHaveText('Turn heat off at 1 site');
  // switched back again: its old tick does not come back with it
  offSince(w, []);
  w.sites = w.sites.map((s) => (s.id === 'S4' ? s : { ...s, heat_off: false }));
  await poll(page);
  await expect(box(page).locator('#heat_on_sec [data-heatrow="S3"]')).toHaveCount(1);
  await expect(tick(page, 'S3')).not.toBeChecked();
});

// The server did the work and the reply was lost. The words sit in the box, the ticks stay, and the second tap sends the same
// thing: the server says `already`, and the walks were put back once.
test('a lost reply: the words in the box, ticks kept, and tapping again sends the same request', async ({ page }) => {
  const w = big(); w.log = [logRow(1, 'ZH', 'checked', '2026-10-03T00:30:00.000-08:00')];
  let lose = true;
  const calls = await openBox(page, w, { gate: { setHeat: () => (lose ? 'abort' : null) } });
  await tick(page, 'S1').check();
  await offBtn(page).click();
  await expect(box(page).locator('.err')).toHaveText("Couldn't reach the server. Not saved, try again.");
  await expect(tick(page, 'S1')).toBeChecked();
  await expect(offBtn(page)).toBeEnabled();
  await expect(page.locator('#toast')).toHaveText(''); // never written (a shown one hides itself after 5 s)
  lose = false;
  await offBtn(page).click();
  await expect(page.locator('#toast')).toHaveText('Saved');
  await expect(box(page).locator('.err')).toHaveCount(0);
  expect(heats(calls)).toEqual([{ off: true, site_ids: ['S1'] }, { off: true, site_ids: ['S1'] }]);
  expect(w.log.filter((r) => r.heat === 'off')).toHaveLength(1);
  await expect(row(page, 'S1')).toContainText('Off since');
});

test("a refusal shows in the box with the server's words and the ticks kept", async ({ page }) => {
  const w = big();
  await openBox(page, w);
  await tick(page, 'S3').check();
  w.zones = w.zones.filter((z) => z.id !== 'Z31');
  await offBtn(page).click();
  await expect(box(page).locator('.err')).toHaveText('No heated walks there');
  await expect(tick(page, 'S3')).toBeChecked();
});

test('one request at a time: a double tap sends one, and nothing can be sent while it is out', async ({ page }) => {
  const h = held();
  const calls = await openBox(page, big(), { gate: { setHeat: () => h.p } });
  await tick(page, 'S1').check();
  await page.evaluate(() => { document.getElementById('heat_go').click(); document.getElementById('heat_go').click(); });
  await expect(offBtn(page)).toBeDisabled();
  await page.click('#dlgClose');
  await openBtn(page).click();
  await expect(offBtn(page)).toBeDisabled();
  await expect(tick(page, 'S1')).toBeDisabled();
  h.release();
  await expect(row(page, 'S1')).toContainText('Off since');
  expect(heats(calls)).toHaveLength(1);
});

test('signed out while the save is out: the box goes, and the late reply does nothing', async ({ page }) => {
  const h = held();
  await openBox(page, big(), { gate: { setHeat: () => h.p } });
  await tick(page, 'S1').check();
  await spyReply(page, 'call', 'setHeat');
  await offBtn(page).click();
  await page.evaluate(() => document.getElementById('signout').click());
  await expect(page.locator('#signin')).toBeVisible();
  await expect(page.locator('#dlg')).not.toBeVisible();
  h.release();
  await replied(page);
  await expect(page.locator('#toast')).toHaveText(''); // never written (a shown one hides itself after 5 s)
  await expect(page.locator('#signin')).toBeVisible();
  await expect(page.locator('#heatbox')).toHaveCount(0);
});

// Review Focus 2. The poll the box asks on opening leaves first (no site off in it) and answers after the switch's reply. Every
// later poll is held, so only what the phone already holds is on screen.
test('a poll asked before the reply and answered after it does not bring the heated buttons back', async ({ page }) => {
  const w = big();
  w.log = [logRow(1, 'ZH', 'checked', '2026-10-03T00:30:00.000-08:00')];
  const first = held(), never = held();
  let polls = 0;
  await openSites(page, w, { gate: { getShiftLog: () => (++polls === 1 ? first.p : never.p) } });
  await spyReply(page, 'read', 'getShiftLog');
  await openBtn(page).click();
  await tick(page, 'S1').check();
  await offBtn(page).click();
  await expect(page.locator('#toast')).toHaveText('Saved');
  first.release();
  await replied(page);
  await expect(row(page, 'S1')).toContainText('Off since');
  await page.click('#dlgClose');
  await expect(openBtn(page)).toHaveText('Heated walks 1 off');
  await page.click('nav [data-tab="storm"]');
  await page.locator('[data-openroute="R1"]').click();
  await expect(buttons(page, 'ZH')).toHaveText(['Cleared', 'Treated', 'Problem']);
});

for (const [token, sees] of [['tok-jordan', false], ['tok-alex', false], ['tok-dana', true], ['tok-matt', true]]) {
  test('who has the switch: ' + token + (sees ? ' has the button and the reminder' : ' has neither'), async ({ page }) => {
    const w = big(); offSince(w, ['S3']);
    await open(page, w, { token });
    await page.click('nav [data-tab="storm"]');
    await expect(page.locator('#stormhead')).toHaveText(/./);
    await page.waitForFunction(() => SnowShiftUI.isLoaded());
    await expect(card(page)).toHaveCount(sees ? 1 : 0);
    await page.click('nav [data-tab="sites"]');
    await expect(page.locator('[data-site="S1"]')).toBeVisible();
    await expect(openBtn(page)).toHaveCount(sees ? 1 : 0);
  });
}

for (const storm of [true, false]) {
  test('the reminder, ' + (storm ? 'a storm open' : 'no storm') + ': above the outlook, Change opens the box, gone when the last site is on', async ({ page }) => {
    const w = big(); if (!storm) w.storms = [];
    offSince(w, ['S3', 'S4']);
    await open(page, w, { token: 'tok-matt' });
    await page.click('nav [data-tab="storm"]');
    await expect(card(page).locator('h2')).toHaveText('Heat is off at 2 sites');
    expect(await page.evaluate(() => !!(document.getElementById('heatcard').compareDocumentPosition(document.getElementById('outlook')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
    await card(page).locator('#heatChange').click();
    await tick(page, 'S3').check();
    await onBtn(page).click();
    await expect(card(page).locator('h2')).toHaveText('Heat is off at 1 site');
    await tick(page, 'S4').check();
    await onBtn(page).click();
    await expect(card(page)).toHaveCount(0);
    await expect(box(page)).toBeVisible();
  });
}

// Review Focus 5. The editor draws and saves the zone as stored: heated, whatever the switch says.
test("Matt edits a heated zone's note while its heat is off: it is drawn red, saved heated, and blue again on Done", async ({ page }) => {
  const w = world(); flip(w);
  const calls = await openStorm(page, w, { token: 'tok-matt' });
  await openSiteMap(page);
  expect(await featureType(page, 'ZH')).toBe('sidewalk');
  await page.click('#mapedit');
  await expect.poll(() => featureType(page, 'ZH')).toBe('heated');
  await tapMap(page, IN_ZH);
  await expect(page.locator('[data-ztype="heated"]')).toHaveAttribute('aria-pressed', 'true');
  await page.fill('#z_note', 'mind the drain');
  await page.click('#z_save');
  await expect.poll(() => calls.filter((c) => c.body.action === 'saveZone').length).toBe(1);
  const rec = calls.find((c) => c.body.action === 'saveZone').body.record;
  expect(rec.type).toBe('heated');
  expect(rec.note).toBe('mind the drain');
  expect('heat_off' in rec).toBe(false);
  await page.click('#ed_done');
  await expect.poll(() => featureType(page, 'ZH')).toBe('sidewalk');
});

for (const lang of ['en', 'es']) {
  for (const scheme of ['light', 'dark']) {
    test('320 px, ' + lang + ', ' + scheme + ': the box, the card and the button fit, taps are 48 px or taller', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await page.emulateMedia({ colorScheme: scheme });
      const w = big(); offSince(w, ['S3']);
      const es = lang === 'es';
      await openSites(page, w, { lang });
      const tall = async (sel) => {
        for (const el of await page.locator(sel).all()) expect((await el.boundingBox()).height, sel).toBeGreaterThanOrEqual(48);
      };
      const wide = () => page.evaluate(() => {
        const bad = [...document.querySelectorAll('main *, #dlg[open] *')].filter((el) => el.getBoundingClientRect().right > 320.5).map((el) => el.id || el.className || el.tagName);
        const inner = document.querySelector('#dlg[open] .in');
        return { page: document.documentElement.scrollWidth, box: inner ? inner.scrollWidth - inner.clientWidth : 0, bad };
      });
      await tall('#heatOpen');
      await expect(openBtn(page)).toHaveText(es ? 'Banquetas con calefacción 1 sitio apagado' : 'Heated walks 1 off');
      await openBtn(page).click();
      await expect(box(page)).toContainText(es ? 'Hay una tormenta abierta: las banquetas marcadas Revisado vuelven a Pendiente.' : 'A storm is open: walks marked Checked go back to Not done.');
      await expect(row(page, 'S2')).toContainText(es ? '3 banquetas con calefacción · 15,950 pies²' : '3 heated walks · 15,950 sq ft');
      await expect(row(page, 'S3')).toContainText(es ? 'Apagada desde 10/3 1:30 AM' : 'Off since 10/3 1:30 AM');
      await expect(box(page).locator('#heat_off_sec h3')).toHaveText(es ? 'Calefacción apagada' : 'Heat is off');
      await expect(box(page).locator('#heat_on_sec h3')).toHaveText(es ? 'Calefacción encendida' : 'Heat is on');
      await expect(offBtn(page)).toHaveText(es ? 'Apagar la calefacción en 0 sitios' : 'Turn heat off at 0 sites');
      await tick(page, 'S2').check();
      await expect(offBtn(page)).toHaveText(es ? 'Apagar la calefacción en 1 sitio' : 'Turn heat off at 1 site');
      await tick(page, 'S3').check();
      await expect(onBtn(page)).toHaveText(es ? 'Encender la calefacción en 1 sitio' : 'Turn heat on at 1 site');
      await tall('#heatbox button, #heatbox [data-heatrow]');
      expect(await wide()).toEqual({ page: 320, box: 0, bad: [] });
      await page.click('#dlgClose');
      await page.click('nav [data-tab="storm"]');
      await expect(card(page).locator('h2')).toHaveText(es ? 'Calefacción apagada en 1 sitio' : 'Heat is off at 1 site');
      await expect(card(page).locator('button')).toHaveText(es ? 'Cambiar' : 'Change');
      await tall('#heatChange');
      expect(await wide()).toEqual({ page: 320, box: 0, bad: [] });
    });
  }
}

// ---------- the site card says it, and Site done says what it saw ----------
const card1 = (page) => page.locator('[data-shiftsite="S1"]');
const siteHeat = (page) => card1(page).locator('.site-heat');
const siteSand = (page) => card1(page).locator('.site-nosalt');
const siteDone = (page) => card1(page).locator('[data-sitetap="S1"][data-kind="done"]');
const taps = (calls) => calls.filter((c) => c.body.action === 'tapSite').map((c) => c.body);
const polls = (calls) => calls.filter((c) => c.body.action === 'getShiftLog').length;
// The card's two lines come before the Site done row, in the page's order.
const before = (page, sel) => card1(page).evaluate((el, s) => !!(el.querySelector(s).compareDocumentPosition(el.querySelector('[data-sitetaprow]')) & Node.DOCUMENT_POSITION_FOLLOWING), sel);
// Nine walks (the card starts folded): the three of world() and six plain sidewalks; a striped plain walk among them.
const nine = () => {
  const w = world();
  ['Bay', 'Cove', 'Dock', 'East', 'Fern'].forEach((n, i) => w.zones.push(zone('Z' + n, n + ' walk', 'sidewalk', 0.001 + i * 0.0001)));
  w.zones.push(zone('ZP', 'Patio', 'sidewalk', 0.002, { new_concrete: true }));
  return w;
};

test('heat off at a folded site: the card says the heated walks and names every striped walk, above Site done', async ({ page }) => {
  const w = nine();
  await openStorm(page, w);
  await expect(card1(page).locator('[data-showwalks]')).toHaveText('Show 9 walks');
  await expect(siteHeat(page)).toHaveCount(0);
  await expect(siteSand(page)).toHaveCount(0); // the heat is on: nothing changes, striped walks or not
  flip(w);
  await poll(page);
  await expect(siteHeat(page)).toHaveText('Heat is off: clear and treat 2 heated walks');
  // by name: "Night door" (heated) and "Patio" (a plain sidewalk): naming only the heated one would say the other may be salted
  await expect(siteSand(page)).toHaveText('Sand only, no salt: Night door, Patio');
  await expect(siteSand(page).locator('i.stripes')).toHaveCount(1);
  expect(await siteSand(page).locator('[data-no-es][data-typed]').allTextContents()).toEqual(['Night door', 'Patio']);
  expect(await before(page, '.site-heat')).toBe(true);
  expect(await before(page, '.site-nosalt')).toBe(true);
  // open, it stays
  await card1(page).locator('[data-showwalks]').click();
  await expect(siteHeat(page)).toHaveCount(1);
});

test('heat off: one heated walk is said in the singular, and the lines stay when Site done is not drawn', async ({ page }) => {
  const w = world();
  w.zones = w.zones.filter((z) => z.id !== 'ZN');
  w.log = [logRow(1, 'ZH', 'cleared', '2026-10-03T02:00:00.000-08:00', { heat_off: true }), logRow(2, 'ZW', 'treated', '2026-10-03T02:00:00.000-08:00')];
  flip(w);
  await openStorm(page, w);
  await expect(siteHeat(page)).toHaveText('Heat is off: clear and treat 1 heated walk');
  await expect(siteSand(page)).toHaveCount(0);
  await expect(siteDone(page)).toHaveCount(0); // both walks done
});

for (const off of [false, true]) {
  test('Site done sends the heat the phone drew: ' + (off ? 'off' : 'on'), async ({ page }) => {
    const w = world(); if (off) flip(w);
    const calls = await openStorm(page, w);
    await siteDone(page).click();
    await expect.poll(() => taps(calls).map((b) => b.heat_off)).toEqual([off]);
    await expect(card1(page).locator('[data-sitetaprow] .walk-fail')).toHaveCount(0);
    await expect.poll(() => w.log.length).toBeGreaterThan(0);
  });
}

// H was Checked at 12:30, so the flip writes a heat row at this site: the refusal must outlive it.
test('Site done from a phone that has not heard: refused, no Retry, and the card has the new buttons without waiting for a poll', async ({ page }) => {
  const w = world();
  w.log = [logRow(1, 'ZH', 'checked', '2026-10-03T00:30:00.000-08:00')];
  await openStorm(page, w);
  await expect(buttons(page, 'ZH')).toHaveText(['Checked', 'Problem']);
  flip(w);
  await siteDone(page).click();
  const fail = card1(page).locator('[data-sitetaprow] .walk-fail');
  await expect(fail).toHaveText('Not saved: The heat went off there. Look at the walks, then tap again.');
  await expect(buttons(page, 'ZH')).toHaveText(['Cleared', 'Treated', 'Problem']); // no clock stepped: asked at once
  await expect(siteHeat(page)).toHaveCount(1);
  await expect(fail).toHaveCount(1); // the heat row it brought does not wipe the words
  await expect(fail.locator('[data-retry]')).toHaveCount(0);
});

test('a Retry of Site done sends what it was made with, and after a flip it is refused', async ({ page }) => {
  const w = world();
  let lose = true;
  const calls = await openStorm(page, w, { gate: { tapSite: () => (lose ? 'abort' : null) } });
  // the fake has done the work by the time the reply is lost: take it back, so the site still has walks to tap
  await siteDone(page).click();
  await expect(card1(page).locator('[data-sitetaprow] [data-retry]')).toBeVisible();
  w.log.length = 0;
  lose = false;
  flip(w);
  await card1(page).locator('[data-sitetaprow] [data-retry]').click();
  await expect(card1(page).locator('[data-sitetaprow] .walk-fail')).toContainText('The heat went off there.');
  expect(taps(calls).map((b) => b.heat_off)).toEqual([false, false]);
  expect(w.log.length).toBe(0);
});

test('Site done after the heat came back on: refused in its own words', async ({ page }) => {
  const w = world(); flip(w);
  await openStorm(page, w);
  w.sites = w.sites.map((s) => ({ ...s, heat_off: false, heat_off_at: undefined }));
  await siteDone(page).click();
  await expect(card1(page).locator('[data-sitetaprow] .walk-fail')).toHaveText('Not saved: The heat is back on there. Look at the walks, then tap again.');
  await expect(buttons(page, 'ZH')).toHaveText(['Checked', 'Problem']);
  await expect(card1(page).locator('[data-sitetaprow] [data-retry]')).toHaveCount(0);
});

test('heat on again: a walk the switch put back says to check it again, not when the heat went off', async ({ page }) => {
  const w = world();
  w.log = [logRow(1, 'ZH', 'checked', '2026-10-03T00:30:00.000-08:00')];
  flip(w);
  await openStorm(page, w);
  await expect(walk(page, 'ZH').locator('.walk-last')).toHaveText('Not done: the heat went off 1:30 AM');
  w.sites = w.sites.map((s) => ({ ...s, heat_off: false, heat_off_at: undefined }));
  await poll(page);
  await expect(walk(page, 'ZH').locator('.walk-last')).toHaveText('Not done: check it again, the heat is back on');
});

test('Spanish: the site card, the put-back walk and the refusal', async ({ page }) => {
  const w = world();
  w.log = [logRow(1, 'ZH', 'checked', '2026-10-03T00:30:00.000-08:00')];
  flip(w);
  await openStorm(page, w, { lang: 'es' });
  await expect(siteHeat(page)).toHaveText('Calefacción apagada: limpia y trata 2 banquetas con calefacción');
  await expect(siteSand(page)).toHaveText('Solo arena, sin sal: Night door');
  w.sites = w.sites.map((s) => ({ ...s, heat_off: false, heat_off_at: undefined }));
  await siteDone(page).click();
  await expect(card1(page).locator('[data-sitetaprow] .walk-fail')).toContainText('La calefacción ya está encendida ahí. Mira las banquetas y toca otra vez.');
  await expect(walk(page, 'ZH').locator('.walk-last')).toHaveText('Pendiente: revísala otra vez, la calefacción ya está encendida');
});

// ---------- three slow-signal corners ----------
// The first poll is held from when the tab opens; a refusal asks for the newest rows while it is out.
test('rows asked for while a poll is out are asked once more when it ends, once', async ({ page }) => {
  const w = world();
  const h = held();
  let hold = false;
  const calls = await openStorm(page, w, { gate: { getShiftLog: () => { if (!hold) return null; hold = false; return h.p; } } });
  hold = true;
  await poll(page); // goes out and waits
  const n = polls(calls);
  flip(w);
  await buttons(page, 'ZH').filter({ hasText: 'Checked' }).click(); // refused: asks
  await expect(walk(page, 'ZH').locator('.walk-fail')).toContainText('The heat is off there.');
  await buttons(page, 'ZN').filter({ hasText: 'Checked' }).click(); // refused: asks again
  await expect(walk(page, 'ZN').locator('.walk-fail')).toContainText('The heat is off there.');
  expect(polls(calls)).toBe(n);
  h.release(); // the held reply is from before the flip
  await expect(buttons(page, 'ZH')).toHaveText(['Cleared', 'Treated', 'Problem']);
  expect(polls(calls)).toBe(n + 1);
});

test('signed out with rows still wanted: nothing more is asked', async ({ page }) => {
  const w = world();
  const h = held();
  let hold = false;
  const calls = await openStorm(page, w, { gate: { getShiftLog: () => { if (!hold) return null; hold = false; return h.p; } } });
  hold = true;
  await poll(page);
  const n = polls(calls);
  flip(w);
  await buttons(page, 'ZH').filter({ hasText: 'Checked' }).click();
  await expect(walk(page, 'ZH').locator('.walk-fail')).toContainText('The heat is off there.');
  await page.click('#signout');
  await expect(page.locator('[data-shiftsite]')).toHaveCount(0);
  h.release();
  await page.clock.runFor(2000);
  expect(polls(calls)).toBe(n);
});

test('a lost reply a poll has already proven done: no "Not saved", in either order', async ({ page }) => {
  // the poll first
  const h = held();
  await openBox(page, big(), { gate: { setHeat: () => h.p } });
  await tick(page, 'S1').check();
  await offBtn(page).click();
  await page.click('#dlgClose');
  await openBtn(page).click(); // asks for the newest rows: S1 is off by now
  await expect(page.locator('#heat_off_sec [data-heatrow="S1"]')).toBeVisible();
  h.release('abort');
  await expect(tick(page, 'S1')).toBeEnabled();
  await expect(box(page).locator('.err')).toHaveCount(0);
  await expect(page.locator('#toast')).not.toContainText('Not saved');
});

test('the lost reply first, then the poll that shows it done: the words go', async ({ page }) => {
  const w = big(); offSince(w, ['S3']); // one site off already: the Storm tab's card opens the box, so polls run under it
  await open(page, w, { token: 'tok-matt', gate: { setHeat: () => 'abort' } });
  await page.click('nav [data-tab="storm"]');
  await page.click('#heatChange');
  await expect(box(page)).toBeVisible();
  w.sites = w.sites.map((x) => (x.id === 'S1' ? { ...x, heat_off: true, heat_off_at: OFF_AT } : x)); // done; the phone has not heard
  await tick(page, 'S1').check();
  // the server's own setHeat changes nothing more: S1 is off already
  await offBtn(page).click();
  await expect(box(page).locator('.err')).toHaveCount(1);
  await poll(page);
  await expect(page.locator('#heat_off_sec [data-heatrow="S1"]')).toBeVisible();
  await expect(box(page).locator('.err')).toHaveCount(0);
});

test("a lost reply that was not done keeps its words through a poll, and a refusal's words are never taken back", async ({ page }) => {
  const w = big(); offSince(w, ['S3']);
  await open(page, w, { token: 'tok-matt', gate: { setHeat: () => 'abort' } });
  await page.click('nav [data-tab="storm"]');
  await page.click('#heatChange');
  await tick(page, 'S1').check();
  await offBtn(page).click();
  await expect(box(page).locator('.err')).toHaveCount(1);
  w.sites = w.sites.map((x) => (x.id === 'S1' ? { ...x, heat_off: false, heat_off_at: undefined } : x)); // the server never did it
  offSince(w, ['S2']); // someone else's switch, so the poll can be seen to have arrived
  await poll(page);
  await expect(page.locator('#heat_off_sec [data-heatrow="S2"]')).toBeVisible();
  await expect(box(page).locator('.err')).toHaveCount(1);
  await expect(tick(page, 'S1')).toBeChecked();
});

test('closing and opening the box while a save is out keeps the ticks, and the words land in it', async ({ page }) => {
  const h = held();
  const w = big();
  await openBox(page, w, { gate: { setHeat: () => h.p } });
  await tick(page, 'S1').check();
  await offBtn(page).click();
  w.sites = w.sites.map((s) => ({ ...s, heat_off: false, heat_off_at: undefined })); // the server never did it
  await page.click('#dlgClose');
  await openBtn(page).click();
  await expect(tick(page, 'S1')).toBeChecked();
  await expect(tick(page, 'S1')).toBeDisabled();
  h.release('abort');
  await expect(box(page).locator('.err')).toHaveCount(1);
  await expect(tick(page, 'S1')).toBeChecked();
});
