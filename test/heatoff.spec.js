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
const ME = { 'tok-matt': { name: 'Matthew', role: 'admin', crew_id: null }, 'tok-jordan': { name: 'Jordan Demo', role: 'crew', crew_id: 'C03' } };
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
      out.heat = { off: w.sites.filter((s) => SL.heatOff(s)).map((s) => ({ id: s.id, at: s.heat_off_at })) };
      return out;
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
  await page.route(isSnow, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push({ body });
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(fake(body)) });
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
