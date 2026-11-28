// Route marks in the route editor's Add sites… view (Matt, 11/27/26, building Ben's routes in the app: "When building routes, it
// would be nice to know which sites are on a route and which ones are not."). Real page over file://, Matt signed in.
//
// Each row of Add sites… says which LIVE routes the site is already on ("On: Night Route 2, Night Route 10"), or "Not on a route".
// The names come from lib/grouplist.js routeMarks (test/grouplist.test.js holds the rules on paper): archived routes never count, a
// route names a site once, names A to Z with numbers as numbers, and the route being edited is left out (its saved list is not the
// one on screen; its sites are not offered anyway). Route names are as typed (data-no-es); the words around them read Spanish.
//
// The world, worked on paper (made-up names and addresses only: public repo):
//   sites  S1 Alder Lot    ANTHC  11 Spruce Lane        routes  R1 "N1"              [S1]           the one edited
//          S2 Birch Court  ANTHC  22 Spruce Lane                R4 "Night Route 10"  [S2, S9, S1]
//          S5 Cedar Yard   ANTHC  33 Spruce Lane                R3 "Night Route 2"   [S9]
//          S7 Elm Plaza    MOA    44 Larch Road                 R6 "Old Night"       [S5, S11, S7]  ARCHIVED
//          S9 Dogwood Row  MOA    55 Larch Road                 R8 "Day Route"       []
//          S11 Fir Annex   (none) 66 Larch Road
//          S50 Old Yard    ANTHC  archived
// Add sites… on N1 lists S2, S5 (ANTHC), S9, S7 (MOA: Dogwood before Elm), S11 (no customer). Their lines:
//   S2  On: Night Route 10
//   S5  Not on a route                    (its only route, Old Night, is archived)
//   S9  On: Night Route 2, Night Route 10 (two routes; 2 before 10)
//   S7  Not on a route                    (archived route only)
//   S11 Not on a route                    (archived route only)
// This file has its own small fake of the backend (a spec file exports nothing): bootstrap, and saveRoute the way the server
// answers it (the record back with its rev moved on).
const { test, expect } = require('./no-real-weather.js');
const path = require('path');
const url = require('url');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const isSnow = (u) => u.href.includes('AKfycbwc7dcfmJFa1TAspzBZVprJRwBNvCP6q2bqOH5uoS_hU6ScZOnr9Kn');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');
const VERSION = 'stormcontrols-1'; // lib/config.js EXPECTED_BACKEND
const PROFILES = [{ id: 1, name: 'Matthew', status: 'approved', hasPin: true }];

const world = () => ({
  sites: [
    { id: 'S1', name: 'Alder Lot', address: '11 Spruce Lane', customer: 'ANTHC', rev: 1 },
    { id: 'S2', name: 'Birch Court', address: '22 Spruce Lane', customer: 'ANTHC', rev: 1 },
    { id: 'S5', name: 'Cedar Yard', address: '33 Spruce Lane', customer: 'ANTHC', rev: 1 },
    { id: 'S7', name: 'Elm Plaza', address: '44 Larch Road', customer: 'MOA', rev: 1 },
    { id: 'S9', name: 'Dogwood Row', address: '55 Larch Road', customer: 'MOA', rev: 1 },
    { id: 'S11', name: 'Fir Annex', address: '66 Larch Road', rev: 1 },
    { id: 'S50', name: 'Old Yard', address: '77 Larch Road', customer: 'ANTHC', rev: 1, archived: true },
  ],
  routes: [
    { id: 'R1', name: 'N1', rev: 1, site_ids: ['S1'] },
    { id: 'R4', name: 'Night Route 10', rev: 1, site_ids: ['S2', 'S9', 'S1'] },
    { id: 'R3', name: 'Night Route 2', rev: 1, site_ids: ['S9'] },
    { id: 'R6', name: 'Old Night', rev: 1, site_ids: ['S5', 'S11', 'S7'], archived: true },
    { id: 'R8', name: 'Day Route', rev: 1, site_ids: [] },
  ],
  // Ben is the dispatcher (his card is marked, so the server signs him in as an admin WITH his crew id); Jordan is crew.
  crew: [{ id: 'C03', name: 'Jordan Demo', phone: '555-0103', rev: 1 }, { id: 'C05', name: 'Ben Dispatch', phone: '555-0105', rev: 1, dispatch: true }],
  zones: [], moves: [],
});

// Who each token signs in as, the way the server resolves it (auth.js): Matt by name with no crew id, the dispatcher as an
// admin with his crew id, Jordan as crew.
const WHO = {
  'tok-matt': { name: 'Matthew', role: 'admin', crew_id: null },
  'tok-ben': { name: 'Ben Dispatch', role: 'admin', crew_id: 'C05' },
  'tok-jordan': { name: 'Jordan Demo', role: 'crew', crew_id: 'C03' },
};

function fakeSnow(state) {
  return (body) => {
    const v = { version: VERSION, action: body.action };
    const me = WHO[body.token];
    if (!me) return { ok: false, code: 'signin', reason: 'Session expired. Sign in again.', ...v };
    if (body.action === 'bootstrap') {
      const out = { ok: true, me, admin_name: 'Matthew', sites: state.sites, routes: state.routes, zones: state.zones, crew: state.crew, post: null, ...v };
      if (me.role === 'admin') return { ...out, moves: state.moves, callouts: [], gear: [] };
      // a crew phone gets its own card (the self view), never the moves
      return { ...out, crew: state.crew.map((c) => ({ id: c.id, name: c.name, phone: c.phone, photo_thumb: null, is_lead: false })), card: { id: me.crew_id, name: me.name, pending: false, phone: '555-0103', photo_thumb: null } };
    }
    if (body.action === 'getPost') return { ok: true, post: null, ...v };
    if (body.action === 'saveRoute') {
      const rec = body.record, cur = state.routes.find((x) => x.id === rec.id);
      const out = cur ? { ...rec, rev: cur.rev + 1 } : { ...rec, id: 'R' + (100 + state.routes.length), rev: 1 };
      state.routes = state.routes.filter((x) => x.id !== out.id).concat([out]);
      return { ok: true, record: out, ...v };
    }
    return { ok: false, code: 'error', reason: 'not in the route mark fake: ' + body.action, ...v };
  };
}

// The page, signed in (Matt unless o.token says), on the Routes tab (or o.tab). o.lang: 'es' for a phone set to Spanish. o.width: the
// viewport width.
async function openRoutes(page, state, o = {}) {
  const calls = [];
  calls.errors = [];
  page.on('pageerror', (e) => calls.errors.push(String(e)));
  await page.setViewportSize({ width: o.width || 400, height: o.height || 800 });
  const fake = fakeSnow(state);
  await page.route(isSnow, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push({ body });
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(fake(body)) });
  });
  await page.route(isInv, (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ profiles: PROFILES }) }));
  await page.addInitScript(([lang, token]) => {
    localStorage.setItem('titan-snow-token', token);
    if (lang) localStorage.setItem('snow-lang', lang);
  }, [o.lang || null, o.token || 'tok-matt']);
  await page.goto(PAGE);
  await page.click('nav [data-tab="' + (o.tab || 'routes') + '"]');
  return calls;
}
// Edit a route (or Add route when id is null) and open Add sites….
async function pickFor(page, id) {
  await page.click(id ? '[data-edit="route:' + id + '"]' : '[data-edit="route:"]');
  await page.click('#r_pick');
  await expect(page.locator('#pick_add')).toBeVisible();
}
const backSettled = (page) => page.waitForFunction(() => !((history.state && history.state.snow) || []).length);
const pickIds = (page) => page.locator('[data-pick]').evaluateAll((els) => els.map((e) => e.dataset.pick));
// What each row says about routes, in screen order: { id: the line's text }.
const marks = (page) => page.locator('[data-pick]').evaluateAll((els) => Object.fromEntries(els.map((e) => {
  const on = e.querySelector('.grp-on'), off = e.querySelector('.grp-off');
  return [e.dataset.pick, (on ? on.textContent : '') + (off ? off.textContent : '')];
})));

test('route marks: each Add sites… row says the live routes its site is on, or Not on a route; an archived route never counts', async ({ page }) => {
  const calls = await openRoutes(page, world());
  await pickFor(page, 'R1');
  expect(await pickIds(page)).toEqual(['S2', 'S5', 'S9', 'S7', 'S11']);
  expect(await marks(page)).toEqual({
    S2: 'On: Night Route 10',
    S5: 'Not on a route',
    S9: 'On: Night Route 2, Night Route 10',
    S7: 'Not on a route',
    S11: 'Not on a route',
  });
  // (marks() joins both lines' text, so a row with both would fail the list above.) The route names are held as typed, the
  // words around them are not.
  await expect(page.locator('[data-pick="S9"] .grp-on [data-no-es]')).toHaveText('Night Route 2, Night Route 10');
  await expect(page.locator('[data-pick="S9"] .grp-on')).not.toHaveAttribute('data-no-es', /.*/);
  await expect(page.locator('[data-pick="S5"] .grp-off')).not.toHaveAttribute('data-no-es', /.*/);
  // Still the row it was: the tick box, the name, the address.
  await expect(page.locator('[data-pick="S2"] .grp-site')).toHaveText('Birch Court');
  await expect(page.locator('[data-pick="S2"] .site-addr')).toHaveText('22 Spruce Lane');
  expect(calls.errors).toEqual([]);
});

test('route marks: the route being edited never names itself; a site taken off it in the editor reads the other routes only', async ({ page }) => {
  const calls = await openRoutes(page, world());
  await page.click('[data-edit="route:R1"]');
  // Take Alder Lot (S1) off N1 in the editor, not saved. N1's SAVED list still holds it, but N1 is the route on screen: S1 is on
  // Night Route 10 (R4) only. Were N1 counted, it would read "On: N1, Night Route 10".
  await page.click('[data-del="0"]');
  await page.click('#r_pick');
  expect(await pickIds(page)).toEqual(['S1', 'S2', 'S5', 'S9', 'S7', 'S11']);
  expect((await marks(page)).S1).toBe('On: Night Route 10');
  // A new route (Add route) leaves nothing out: N1 is just another route there, so S1 reads both.
  await page.click('#pick_back');
  await page.click('#dlgClose');
  await backSettled(page);
  await pickFor(page, null);
  expect((await marks(page)).S1).toBe('On: N1, Night Route 10');
  expect(calls.errors).toEqual([]);
});

test('route marks: the search, the customer buttons and the ticks work as before, and the lines go with their rows', async ({ page }) => {
  const calls = await openRoutes(page, world());
  await pickFor(page, 'R1');
  // "larch" is in the address of S7, S9, S11 only (route names are never searched: "night" finds nothing).
  await page.fill('#pick_q', 'larch');
  expect(await pickIds(page)).toEqual(['S9', 'S7', 'S11']);
  expect(await marks(page)).toEqual({ S9: 'On: Night Route 2, Night Route 10', S7: 'Not on a route', S11: 'Not on a route' });
  await page.fill('#pick_q', 'night');
  expect(await pickIds(page)).toEqual([]);
  await expect(page.locator('#pick_nomatch')).toHaveText('No sites match');
  await page.fill('#pick_q', '');
  // The customer buttons count as before (S1 is on N1, S50 is archived) and narrow the rows, lines and all.
  await expect(page.locator('#pick_chips [data-pickcust]')).toHaveText(['All 5', 'ANTHC 2', 'MOA 2', 'No customer yet 1']);
  await page.click('[data-pickcust="MOA"]');
  expect(await marks(page)).toEqual({ S9: 'On: Night Route 2, Night Route 10', S7: 'Not on a route' });
  await page.click('[data-pickcust="*"]');
  // A tap anywhere on a row, the line included, ticks it (the label takes the tap).
  await page.click('[data-pick="S5"] .grp-off');
  await page.click('[data-pick="S9"] .grp-on');
  await expect(page.locator('#pick_add')).toHaveText('Add ticked (2)');
  await page.click('#pick_add');
  await expect(page.locator('#r_added')).toHaveText('2 added');
  await page.click('#r_save');
  await expect.poll(() => calls.filter((c) => c.body.action === 'saveRoute').length).toBe(1);
  expect(calls.filter((c) => c.body.action === 'saveRoute')[0].body.record.site_ids).toEqual(['S1', 'S5', 'S9']);
  expect(calls.errors).toEqual([]);
});

test('route marks: after a Save the lines read the route as saved', async ({ page }) => {
  const calls = await openRoutes(page, world());
  // N1 takes Cedar Yard (S5), saved.
  await pickFor(page, 'R1');
  await page.click('[data-pick="S5"]');
  await page.click('#pick_add');
  await page.click('#r_save');
  await expect.poll(() => calls.filter((c) => c.body.action === 'saveRoute').length).toBe(1);
  await expect(page.locator('#dlg')).not.toBeVisible();
  // From Night Route 2's editor (R3 holds S9): S5 is on N1 now; S1 is on N1 and Night Route 10 (N1 before Night: n-1 < n-i).
  await pickFor(page, 'R3');
  expect(await pickIds(page)).toEqual(['S1', 'S2', 'S5', 'S7', 'S11']);
  expect(await marks(page)).toEqual({
    S1: 'On: N1, Night Route 10',
    S2: 'On: Night Route 10',
    S5: 'On: N1',
    S7: 'Not on a route',
    S11: 'Not on a route',
  });
  expect(calls.errors).toEqual([]);
});

test('route marks: a route name with quotes, an ampersand and tags is only text', async ({ page }) => {
  const w = world();
  w.routes = w.routes.map((r) => (r.id === 'R3' ? { ...r, name: '<b>Night</b> & "Day" \'2\'' } : r));
  const calls = await openRoutes(page, w);
  await pickFor(page, 'R1');
  // '<b>Night</b> & "Day" \'2\'' against 'Night Route 10': "<" sorts before "N", so it is named first.
  expect((await marks(page)).S9).toBe('On: <b>Night</b> & "Day" \'2\', Night Route 10');
  await expect(page.locator('[data-pick="S9"] b')).toHaveCount(0);
  expect(calls.errors).toEqual([]);
});

test('route marks: on a Spanish phone the words read Spanish and the route names stay as typed', async ({ page }) => {
  const calls = await openRoutes(page, world(), { lang: 'es' });
  await pickFor(page, 'R1');
  expect(await marks(page)).toEqual({
    S2: 'En: Night Route 10',
    S5: 'Sin ruta',
    S9: 'En: Night Route 2, Night Route 10',
    S7: 'Sin ruta',
    S11: 'Sin ruta',
  });
  expect(calls.errors).toEqual([]);
});

test('route marks: at 320 px a site on three long-named routes wraps inside its row; nothing goes sideways', async ({ page }) => {
  const w = world();
  const LONG = 'Mountain View + AHFC East + Eagle River long night';
  const UNBROKEN = 'R' + 'x'.repeat(59);
  w.routes.push({ id: 'R20', name: LONG, rev: 1, site_ids: ['S9'] }, { id: 'R21', name: UNBROKEN, rev: 1, site_ids: ['S9'] });
  const calls = await openRoutes(page, w, { width: 320, height: 640 });
  await pickFor(page, 'R1');
  // S9 on four live routes: "Mountain…" (M), "Night Route 2", "Night Route 10", "Rxxx…" (R): M < N < R.
  expect((await marks(page)).S9).toBe('On: ' + LONG + ', Night Route 2, Night Route 10, ' + UNBROKEN);
  const m = await page.evaluate(() => {
    const pane = document.getElementById('pick_scroll'), dlg = document.getElementById('dlg').getBoundingClientRect();
    const row = document.querySelector('[data-pick="S9"]').getBoundingClientRect(), line = document.querySelector('[data-pick="S9"] .grp-on').getBoundingClientRect();
    // Anything in the dialog running past the screen's right edge, named, so a failure says which piece went sideways. Only the
    // dialog: the Routes tab behind it shows the unbroken name in its route badge, which never wraps (on every screen that has
    // one, before this work too; real route names have spaces). That badge is its own follow-up, not this view's.
    const wide = Array.from(document.querySelectorAll('#dlg *')).filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > window.innerWidth + 1)
      .slice(0, 6).map((e) => e.tagName + '.' + String(e.className) + (e.id ? '#' + e.id : '') + ' right ' + Math.round(e.getBoundingClientRect().right));
    return { inner: window.innerWidth, pane: [pane.scrollWidth, pane.clientWidth], wide,
      dlgRight: Math.ceil(dlg.right), lineRight: Math.ceil(line.right), rowRight: Math.ceil(row.right), lineH: line.height };
  });
  expect(m.wide).toEqual([]);
  expect(m.dlgRight).toBeLessThanOrEqual(m.inner);
  expect(m.pane[0]).toBeLessThanOrEqual(m.pane[1]);
  expect(m.lineRight).toBeLessThanOrEqual(m.rowRight);
  expect(m.rowRight).toBeLessThanOrEqual(m.dlgRight);
  expect(m.lineH).toBeGreaterThan(30);   // it wrapped onto more than one line rather than run past the row
  expect(calls.errors).toEqual([]);
});

// The lines are read against the row they sit on, plain and striped, in light and dark: 4.5 to 1 at least, the address's own bar.
test('route marks: both lines can be read on a plain and a striped row, in light and dark', async ({ page }) => {
  await openRoutes(page, world());
  await pickFor(page, 'R1');
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    const m = await page.evaluate(() => {
      const rgb = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; const [r, g, b] = rgb(c); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const css = (el) => getComputedStyle(el), row = (id) => document.querySelector('[data-pick="' + id + '"]');
      // The card behind a plain row, and the stripe of the second row in a customer (S5, the second ANTHC row). Each line's colour is
      // read against both: a line can land on either kind of row.
      const card = css(document.getElementById('dlg')).backgroundColor, stripe = css(row('S5')).backgroundColor;
      const on = css(row('S2').querySelector('.grp-on')), off = css(row('S5').querySelector('.grp-off'));
      return {
        stripeIsOwn: stripe !== card && stripe !== 'rgba(0, 0, 0, 0)',
        onPlain: ratio(on.color, card), onStriped: ratio(on.color, stripe), offPlain: ratio(off.color, card), offStriped: ratio(off.color, stripe),
        offBold: Number(off.fontWeight), onBold: Number(on.fontWeight),
      };
    });
    expect(m.stripeIsOwn, scheme + ': the second row really is striped').toBe(true);
    for (const k of ['onPlain', 'offStriped', 'onStriped', 'offPlain']) expect(m[k], scheme + ': ' + k).toBeGreaterThanOrEqual(4.5);
    // "Not on a route" stands out from the On: lines: bold, they are not.
    expect(m.offBold, scheme).toBeGreaterThanOrEqual(700);
    expect(m.onBold, scheme).toBeLessThan(700);
  }
});

// ---------- the Not on a route button (options A and B of Matt's Q1) ----------
// Beside All and the customer buttons, "Not on a route N": N counts the rows on no live route whatever the search and the customer
// button say (as a customer button counts). On paper, N1's Add sites…: S5 Cedar Yard, S7 Elm Plaza, S11 Fir Annex -> 3.
// A tap shows only those; it narrows WITH the customer button and the search; Clear (No sites match) and Add ticked let it go.
const off = (page) => page.locator('#pick_off');

test('not on a route button: it counts 3, shows only those, narrows with a customer and the search, and Back keeps it', async ({ page }) => {
  const calls = await openRoutes(page, world());
  await pickFor(page, 'R1');
  await expect(page.locator('#pick_chips [data-pickcust]')).toHaveText(['All 5', 'ANTHC 2', 'MOA 2', 'No customer yet 1']);
  await expect(off(page)).toHaveText('Not on a route 3');
  await expect(off(page)).toHaveAttribute('aria-pressed', 'false');
  await off(page).click();
  expect(await pickIds(page)).toEqual(['S5', 'S7', 'S11']);
  await expect(off(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-pickcust="*"]')).toHaveAttribute('aria-pressed', 'true');   // a customer is still "All"
  // With MOA: Elm Plaza only (Dogwood Row is on two routes). The counts never move with the filters.
  await page.click('[data-pickcust="MOA"]');
  expect(await pickIds(page)).toEqual(['S7']);
  await expect(off(page)).toHaveText('Not on a route 3');
  await expect(page.locator('[data-pickcust="MOA"]')).toHaveText('MOA 2');
  await page.click('[data-pickcust="*"]');
  expect(await pickIds(page)).toEqual(['S5', 'S7', 'S11']);
  // With a search: "cedar" is Cedar Yard alone.
  await page.fill('#pick_q', 'cedar');
  expect(await pickIds(page)).toEqual(['S5']);
  await page.fill('#pick_q', '');
  // Back to the route view and in again: the button is still on, as the search and the customer button stay.
  await page.click('#pick_back');
  await page.click('#r_pick');
  await expect(off(page)).toHaveAttribute('aria-pressed', 'true');
  expect(await pickIds(page)).toEqual(['S5', 'S7', 'S11']);
  // A second tap lets it go.
  await off(page).click();
  await expect(off(page)).toHaveAttribute('aria-pressed', 'false');
  expect(await pickIds(page)).toEqual(['S2', 'S5', 'S9', 'S7', 'S11']);
  expect(calls.errors).toEqual([]);
});

test('not on a route button: nothing matching says so, and Clear lets the search, the customer and the button go', async ({ page }) => {
  const calls = await openRoutes(page, world());
  await pickFor(page, 'R1');
  await off(page).click();
  await page.fill('#pick_q', 'birch');   // Birch Court is on Night Route 10: nothing shows
  await expect(page.locator('#pick_nomatch')).toHaveText('No sites match');
  await page.click('#pick_reset');
  await expect(page.locator('#pick_q')).toHaveValue('');
  await expect(off(page)).toHaveAttribute('aria-pressed', 'false');
  expect(await pickIds(page)).toEqual(['S2', 'S5', 'S9', 'S7', 'S11']);
  expect(calls.errors).toEqual([]);
});

test('not on a route button: ticks it hides are counted and named; Add ticked adds them and lets the button go', async ({ page }) => {
  const calls = await openRoutes(page, world());
  await pickFor(page, 'R1');
  // Birch Court (S2) and Dogwood Row (S9) are on routes: the button hides both.
  await page.click('[data-pick="S2"]');
  await page.click('[data-pick="S9"]');
  await off(page).click();
  await expect(page.locator('#pick_hidden')).toHaveText('2 hidden by the Not on a route button');
  // A search too: "cedar" leaves Cedar Yard showing; the ticks stay hidden for two reasons.
  await page.fill('#pick_q', 'cedar');
  await expect(page.locator('#pick_hidden')).toHaveText('2 hidden by search and the Not on a route button');
  // And a customer: MOA with "cedar" shows nothing; three reasons, the last after "and".
  await page.click('[data-pickcust="MOA"]');
  await expect(page.locator('#pick_hidden')).toHaveText('2 hidden by search, the customer button and the Not on a route button');
  await page.fill('#pick_q', '');
  await page.click('[data-pickcust="*"]');
  await expect(page.locator('#pick_hidden')).toHaveText('2 hidden by the Not on a route button');
  // Add ticked adds the hidden ticks, in tick order, as it always has.
  await expect(page.locator('#pick_add')).toHaveText('Add ticked (2)');
  await page.click('#pick_add');
  await expect(page.locator('#r_added')).toHaveText('2 added');
  // In again: the button is off, still 3 (S2 and S9 were on routes), and the rows are every site not on N1.
  await page.click('#r_pick');
  await expect(off(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(off(page)).toHaveText('Not on a route 3');
  expect(await pickIds(page)).toEqual(['S5', 'S7', 'S11']);
  await page.click('#pick_back');
  await page.click('#r_save');
  await expect.poll(() => calls.filter((c) => c.body.action === 'saveRoute').length).toBe(1);
  expect(calls.filter((c) => c.body.action === 'saveRoute')[0].body.record.site_ids).toEqual(['S1', 'S2', 'S9']);
  expect(calls.errors).toEqual([]);
});

test('not on a route button: one customer has no customer buttons but still the button', async ({ page }) => {
  const w = world();
  w.sites = w.sites.map((s) => ({ ...s, customer: 'ANTHC' }));
  const calls = await openRoutes(page, w);
  await pickFor(page, 'R1');
  await expect(page.locator('#pick_chips [data-pickcust]')).toHaveCount(0);
  await expect(off(page)).toHaveText('Not on a route 3');
  expect(calls.errors).toEqual([]);
});

test('not on a route button: when every site is on a live route there is no button', async ({ page }) => {
  // Old Night (R6) live again: Cedar Yard, Elm Plaza and Fir Annex are on it, so no row is off a route.
  const w = world();
  w.routes = w.routes.map((r) => (r.id === 'R6' ? { ...r, archived: false } : r));
  const calls = await openRoutes(page, w);
  await pickFor(page, 'R1');
  await expect(off(page)).toHaveCount(0);
  await expect(page.locator('#pick_chips [data-pickcust]')).toHaveText(['All 5', 'ANTHC 2', 'MOA 2', 'No customer yet 1']);
  expect(calls.errors).toEqual([]);
});

test('not on a route button: on a Spanish phone it reads Sin ruta and the hidden line reads Spanish', async ({ page }) => {
  const calls = await openRoutes(page, world(), { lang: 'es' });
  await pickFor(page, 'R1');
  await expect(off(page)).toHaveText('Sin ruta 3');
  await page.click('[data-pick="S2"]');
  await off(page).click();
  await expect(page.locator('#pick_hidden')).toHaveText('1 oculto por el botón Sin ruta');
  await page.fill('#pick_q', 'cedar');
  await page.click('[data-pickcust="MOA"]');
  await expect(page.locator('#pick_hidden')).toHaveText('1 oculto por la búsqueda, el botón del cliente y el botón Sin ruta');
  expect(calls.errors).toEqual([]);
});

test('not on a route button: at 320 px the buttons wrap and nothing goes sideways', async ({ page }) => {
  await openRoutes(page, world(), { width: 320, height: 640 });
  await pickFor(page, 'R1');
  const m = await page.evaluate(() => ({ inner: window.innerWidth, right: Math.ceil(document.getElementById('pick_off').getBoundingClientRect().right),
    pane: [document.getElementById('pick_scroll').scrollWidth, document.getElementById('pick_scroll').clientWidth],
    h: document.getElementById('pick_off').getBoundingClientRect().height }));
  expect(m.right).toBeLessThanOrEqual(m.inner);
  expect(m.pane[0]).toBeLessThanOrEqual(m.pane[1]);
  expect(m.h).toBeGreaterThanOrEqual(36);   // a finger-sized button, like the customer buttons
});

// ---------- the Sites tab (Matt's Q1, option A): the same line and button, for Matt and the dispatcher only ----------
// Every live site, nothing left out (no route is being edited). On paper, in screen order:
//   ANTHC  S1 Alder Lot    On: N1, Night Route 10     (R1 and R4; "N1" before "Night": 1 sorts before i)
//          S2 Birch Court  On: Night Route 10
//          S5 Cedar Yard   Not on a route             (Old Night is archived)
//   MOA    S9 Dogwood Row  On: Night Route 2, Night Route 10
//          S7 Elm Plaza    Not on a route
//   none   S11 Fir Annex   Not on a route
// The buttons: All 6, ANTHC 3, MOA 2, No customer yet 1, then Not on a route 3. Crews see none of it.
const siteIds = (page) => page.locator('#site_list [data-site]').evaluateAll((els) => els.map((e) => e.dataset.site));
const siteMarks = (page) => page.locator('#site_list [data-site]').evaluateAll((els) => Object.fromEntries(els.map((e) => {
  const on = e.querySelector('.grp-on'), offEl = e.querySelector('.grp-off');
  return [e.dataset.site, (on ? on.textContent : '') + (offEl ? offEl.textContent : '')];
})));
const siteOff = (page) => page.locator('#site_off');
const SITE_LINES = {
  S1: 'On: N1, Night Route 10', S2: 'On: Night Route 10', S5: 'Not on a route',
  S9: 'On: Night Route 2, Night Route 10', S7: 'Not on a route', S11: 'Not on a route',
};

test('Sites tab: Matt sees each site\'s live routes or Not on a route, and a Not on a route button that narrows with the others', async ({ page }) => {
  const calls = await openRoutes(page, world(), { tab: 'sites' });
  expect(await siteIds(page)).toEqual(['S1', 'S2', 'S5', 'S9', 'S7', 'S11']);
  expect(await siteMarks(page)).toEqual(SITE_LINES);
  await expect(page.locator('[data-site="S9"] .grp-on [data-no-es]')).toHaveText('Night Route 2, Night Route 10');
  await expect(page.locator('#site_chips [data-sitecust]')).toHaveText(['All 6', 'ANTHC 3', 'MOA 2', 'No customer yet 1']);
  await expect(siteOff(page)).toHaveText('Not on a route 3');
  await expect(siteOff(page)).toHaveAttribute('aria-pressed', 'false');
  await siteOff(page).click();
  expect(await siteIds(page)).toEqual(['S5', 'S7', 'S11']);
  await expect(siteOff(page)).toHaveAttribute('aria-pressed', 'true');
  // With MOA: Elm Plaza; with "cedar" (All again): Cedar Yard. The counts never move.
  await page.click('[data-sitecust="MOA"]');
  expect(await siteIds(page)).toEqual(['S7']);
  await expect(siteOff(page)).toHaveText('Not on a route 3');
  await page.click('[data-siteany]');
  await page.fill('#site_q', 'cedar');
  expect(await siteIds(page)).toEqual(['S5']);
  // A tab switch and back keeps it on (the filter is the tab's memory, like the search).
  await page.click('nav [data-tab="routes"]');
  await page.click('nav [data-tab="sites"]');
  await expect(siteOff(page)).toHaveAttribute('aria-pressed', 'true');
  expect(await siteIds(page)).toEqual(['S5']);
  // "alder" with the button on: nothing (Alder Lot is on two routes); Clear lets the search and the button go.
  await page.fill('#site_q', 'alder');
  await expect(page.locator('#site_list')).toContainText('No sites match');
  await page.click('#site_clear');
  await expect(page.locator('#site_q')).toHaveValue('');
  await expect(siteOff(page)).toHaveAttribute('aria-pressed', 'false');
  expect(await siteIds(page)).toEqual(['S1', 'S2', 'S5', 'S9', 'S7', 'S11']);
  expect(calls.errors).toEqual([]);
});

test('Sites tab: after the last sites off a route go on one, the button goes and the list is never left empty under it', async ({ page }) => {
  const calls = await openRoutes(page, world(), { tab: 'sites' });
  await siteOff(page).click();
  expect(await siteIds(page)).toEqual(['S5', 'S7', 'S11']);
  // N1 takes all three, saved, from the Routes tab.
  await page.click('nav [data-tab="routes"]');
  await page.click('[data-edit="route:R1"]');
  await page.click('#r_pick');
  for (const id of ['S5', 'S7', 'S11']) await page.click('[data-pick="' + id + '"]');
  await page.click('#pick_add');
  await page.click('#r_save');
  await expect.poll(() => calls.filter((c) => c.body.action === 'saveRoute').length).toBe(1);
  await expect(page.locator('#dlg')).not.toBeVisible();
  await backSettled(page);
  // Back on Sites: no site is off a route, so no button, and the filter it held is let go: all six show, the three on N1 now.
  await page.click('nav [data-tab="sites"]');
  await expect(siteOff(page)).toHaveCount(0);
  expect(await siteIds(page)).toEqual(['S1', 'S2', 'S5', 'S9', 'S7', 'S11']);
  expect(await siteMarks(page)).toEqual({ ...SITE_LINES, S5: 'On: N1', S7: 'On: N1', S11: 'On: N1' });
  expect(calls.errors).toEqual([]);
});

test('Sites tab: the dispatcher sees the lines and the button too', async ({ page }) => {
  const calls = await openRoutes(page, world(), { tab: 'sites', token: 'tok-ben' });
  expect(await siteMarks(page)).toEqual(SITE_LINES);
  await expect(siteOff(page)).toHaveText('Not on a route 3');
  expect(calls.errors).toEqual([]);
});

test('Sites tab: a crew phone sees no route line and no button; its Sites tab is as it was', async ({ page }) => {
  await openRoutes(page, world(), { tab: 'sites', token: 'tok-jordan' });
  expect(await siteIds(page)).toEqual(['S1', 'S2', 'S5', 'S9', 'S7', 'S11']);
  await expect(page.locator('#site_list .grp-on, #site_list .grp-off')).toHaveCount(0);
  await expect(siteOff(page)).toHaveCount(0);
  await expect(page.locator('#site_chips [data-sitecust]')).toHaveText(['All 6', 'ANTHC 3', 'MOA 2', 'No customer yet 1']);
  await expect(page.locator('#site_list')).not.toContainText('Night Route');
  await expect(page.locator('#site_list')).not.toContainText('Not on a route');
});

test('Sites tab: on a Spanish phone the lines and the button read Spanish, the route names as typed', async ({ page }) => {
  const calls = await openRoutes(page, world(), { tab: 'sites', lang: 'es' });
  expect(await siteMarks(page)).toEqual({
    S1: 'En: N1, Night Route 10', S2: 'En: Night Route 10', S5: 'Sin ruta',
    S9: 'En: Night Route 2, Night Route 10', S7: 'Sin ruta', S11: 'Sin ruta',
  });
  await expect(siteOff(page)).toHaveText('Sin ruta 3');
  expect(calls.errors).toEqual([]);
});

test('Sites tab: at 320 px long route names wrap inside the card, and the lines read on the card in light and dark', async ({ page }) => {
  const w = world();
  w.routes.push({ id: 'R20', name: 'Mountain View + AHFC East + Eagle River long night', rev: 1, site_ids: ['S9'] }, { id: 'R21', name: 'R' + 'x'.repeat(59), rev: 1, site_ids: ['S9'] });
  await openRoutes(page, w, { tab: 'sites', width: 320, height: 640 });
  const m = await page.evaluate(() => {
    const wide = Array.from(document.querySelectorAll('main *')).filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > window.innerWidth + 1)
      .slice(0, 6).map((e) => e.tagName + '.' + String(e.className) + ' right ' + Math.round(e.getBoundingClientRect().right));
    const card = document.querySelector('[data-site="S9"]').getBoundingClientRect(), line = document.querySelector('[data-site="S9"] .grp-on').getBoundingClientRect();
    return { wide, docWide: document.documentElement.scrollWidth, inner: window.innerWidth, lineRight: Math.ceil(line.right), cardRight: Math.ceil(card.right), lineH: line.height };
  });
  expect(m.wide).toEqual([]);
  expect(m.docWide).toBeLessThanOrEqual(m.inner);
  expect(m.lineRight).toBeLessThanOrEqual(m.cardRight);
  expect(m.lineH).toBeGreaterThan(30);
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    const c = await page.evaluate(() => {
      const rgb = (x) => x.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = (x) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; const [r, g, b] = rgb(x); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const css = (el) => getComputedStyle(el), bg = css(document.querySelector('[data-site="S5"]')).backgroundColor;
      return { bgSolid: !/rgba\(0, 0, 0, 0\)/.test(bg), on: ratio(css(document.querySelector('[data-site="S9"] .grp-on')).color, bg),
        off: ratio(css(document.querySelector('[data-site="S5"] .grp-off')).color, bg), offBold: Number(css(document.querySelector('[data-site="S5"] .grp-off')).fontWeight) };
    });
    expect(c.bgSolid, scheme + ': the card has its own background').toBe(true);
    expect(c.on, scheme + ': On: on the card').toBeGreaterThanOrEqual(4.5);
    expect(c.off, scheme + ': Not on a route on the card').toBeGreaterThanOrEqual(4.5);
    expect(c.offBold, scheme).toBeGreaterThanOrEqual(700);
  }
});
