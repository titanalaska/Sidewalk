// The Hub keys box on Matt's Roster (hub keys, 12/4/26, shell 100), on the real page over file://.
//
// A manager's dashboard (the "hub") reads Shovel Command with a key of its own. Matt makes and cancels the keys here, on the
// Roster, below the Archived list, and only he sees the box: an admin whose name is the admin name (a dispatcher is an admin
// with another name, a crew member has no Roster at all). The server's replies:
//   getHubKeys    -> { ok, keys: [{ id, name, made_at, made_by, last_used, calls_today, cancelled_at }] }, newest first
//   makeHubKey    -> { ok, key: 'hk_' + 64 hex, hub: { id, name, made_at, made_by } }   the key is in THIS reply only
//   cancelHubKey  -> { ok: true }
//
// The world, worked on paper (made-up names and a made-up key only). "Now" is the real clock; the keys' dates are built local:
//   HK1 "Plow office hub"   made 12/1 (local), last used never, 0 calls today, live
//   HK2 "Old hub"       made 11/20, cancelled 11/25, last used 11/24 at 3:10 PM (shown as "at 3:10 PM 11/24")
// Matt's box at the start: one live row  "Plow office hub · made 12/1 · last used never · 0 calls today"  and  Cancelled (1).
// After Make key "Yard hub": the dialog holds the made-up key once; closed, the new row reads
//   "Yard hub · made 12/3 · last used never · 0 calls today"  (the fake stamps it 12/3 10:00 AM) and the page holds no key.
// After Cancel key on Plow office hub: the live list holds only Yard hub and the closed list says Cancelled (2).
const { test, expect } = require('./no-real-weather.js');
const { toScreen } = require('./crewtab.js');
const path = require('path');
const url = require('url');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const { isSnow } = require('./snow-url.js');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');
const VERSION = 'heatoff-1'; // lib/config.js EXPECTED_BACKEND
const PROFILES = [{ id: 1, name: 'Matthew', status: 'approved', hasPin: true }];
const KEY = 'hk_' + 'ab12cd34'.repeat(8); // a made-up key: 'hk_' + 64 hex
const loc = (mo, d, h, mi) => new Date(2026, mo - 1, d, h, mi, 0).toISOString();

const WHO = {
  'tok-matt': { name: 'Matthew', role: 'admin', crew_id: null },
  'tok-disp': { name: 'Dee Spatch', role: 'admin', crew_id: 'C09' },   // a dispatcher: admin, crew id, another name
  'tok-crew': { name: 'Jordan Demo', role: 'crew', crew_id: 'C03' },
};
const world = () => ({
  crew: [{ id: 'C03', name: 'Jordan Demo', rev: 1, phone: '', is_lead: false, photo_thumb: null }],
  keys: [
    { id: 'HK2', name: 'Old hub', made_at: loc(11, 20, 9, 0), made_by: 'Matthew', last_used: loc(11, 24, 15, 10), calls_today: 0, cancelled_at: loc(11, 25, 8, 0) },
    { id: 'HK1', name: "Plow office hub", made_at: loc(12, 1, 9, 0), made_by: 'Matthew', last_used: null, calls_today: 0, cancelled_at: null },
  ],
});

function fakeSnow(state) {
  return (body) => {
    const v = { version: VERSION, action: body.action };
    const me = WHO[body.token];
    if (!me) return { ok: false, code: 'signin', reason: 'Session expired. Sign in again.', ...v };
    if (body.action === 'bootstrap') {
      return { ok: true, me, admin_name: 'Matthew', sites: [], routes: [], zones: [], crew: state.crew, post: null, moves: [], callouts: [], gear: [], ...v };
    }
    if (body.action === 'getCrew') return { ok: true, crew: state.crew, ...v };
    if (body.action === 'getPost') return { ok: true, post: null, ...v };
    if (body.action === 'getHubKeys') {
      if (state.failRead) return { ok: false, code: 'error', reason: 'Could not reach the server', ...v };
      if (me.name !== 'Matthew') return { ok: false, code: 'forbidden', reason: 'Only Matt can do that.', ...v };
      return { ok: true, keys: state.keys.map((k) => ({ ...k })), ...v };
    }
    if (body.action === 'makeHubKey') {
      const name = String(body.name || '').trim();
      if (!name) return { ok: false, code: 'invalid', reason: 'Name the key', ...v };
      if (name.length > 40) return { ok: false, code: 'invalid', reason: 'A key name is 40 characters at most', ...v };
      if (state.keys.some((k) => !k.cancelled_at && k.name === name)) return { ok: false, code: 'invalid', reason: 'A live key already has that name', ...v };
      const hub = { id: 'HK' + (state.keys.length + 1), name, made_at: loc(12, 3, 10, 0), made_by: 'Matthew' };
      state.keys.unshift({ ...hub, last_used: null, calls_today: 0, cancelled_at: null });
      return { ok: true, key: KEY, hub, ...v };
    }
    if (body.action === 'cancelHubKey') {
      const k = state.keys.find((x) => x.id === body.id);
      if (!k) return { ok: false, code: 'invalid', reason: 'No such key', ...v };
      if (k.cancelled_at) return { ok: true, already: true, ...v };
      k.cancelled_at = loc(12, 3, 11, 0);
      return { ok: true, ...v };
    }
    return { ok: false, code: 'error', reason: 'not in the hub keys fake: ' + body.action, ...v };
  };
}

// The page, signed in as o.token (Matt by default), on the Roster when the person has one. o.lang: 'es'. o.width: viewport width.
async function open(page, state, o = {}) {
  const calls = [];
  calls.errors = [];
  page.on('pageerror', (e) => calls.errors.push(String(e)));
  await page.setViewportSize({ width: o.width || 400, height: 900 });
  const fake = fakeSnow(state);
  await page.route(isSnow, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push({ body });
    if (state.gate && state.gate.action === body.action) await state.gate.promise;   // a reply held by the test
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(fake(body)) });
  });
  await page.route(isInv, (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ profiles: PROFILES }) }));
  await page.addInitScript((a) => {
    localStorage.setItem('titan-snow-token', a.token);
    if (a.lang) localStorage.setItem('snow-lang', a.lang);
  }, { token: o.token || 'tok-matt', lang: o.lang || null });
  await page.goto(PAGE);
  if (o.token !== 'tok-crew') { await toScreen(page, 'roster'); await expect(page.locator('#addWorker')).toBeVisible(); }
  return calls;
}
const callsOf = (calls, action) => calls.filter((c) => c.body.action === action);

test('Matt sees the box; a dispatcher and a crew member do not', async ({ page, browser }) => {
  const state = world();
  const calls = await open(page, state);
  await expect(page.locator('#hubbox h2')).toHaveText('Hub keys');
  await expect(page.locator('#hk_make')).toHaveText('Make key');
  // Below the Archived list's place on the screen: the box is the last thing in #main.
  const kids = await page.evaluate(() => Array.from(document.querySelector('#main').children).map((e) => e.id || e.tagName));
  expect(kids[kids.length - 1]).toBe('hubbox');
  await expect(page.locator('#hubbox .hklist li').first()).toHaveText("Plow office hub · made 12/1 · last used never · 0 calls todayCancel key");   // the words, then the button's
  await expect(page.locator('#hk_cancelled summary')).toHaveText('Cancelled (1)');
  expect(callsOf(calls, 'getHubKeys').map((c) => c.body)).toEqual([{ action: 'getHubKeys', token: 'tok-matt' }]);
  expect(calls.errors).toEqual([]);

  // A dispatcher has the Roster and no box, and never asks the server for keys.
  const p2 = await (await browser.newContext()).newPage();
  const c2 = await open(p2, world(), { token: 'tok-disp' });
  await expect(p2.locator('#hubbox')).toHaveCount(0);
  await expect(p2.locator('body')).not.toContainText('Hub keys');
  expect(callsOf(c2, 'getHubKeys')).toEqual([]);
  // A crew member has no Roster; nothing on any screen of theirs, and no ask.
  const p3 = await (await browser.newContext()).newPage();
  const c3 = await open(p3, world(), { token: 'tok-crew' });
  await expect(p3.locator('#tabs')).toBeVisible();
  await expect(p3.locator('#hubbox')).toHaveCount(0);
  await expect(p3.locator('body')).not.toContainText('Hub keys');
  expect(callsOf(c3, 'getHubKeys')).toEqual([]);
});

test('Make key shows the key once with Copy, then only the row', async ({ page }) => {
  const state = world();
  const calls = await open(page, state);
  await page.click('#hk_make');
  await expect(page.locator('#dlg')).toBeVisible();
  await page.fill('#hk_name', "Yard hub");
  await expect(page.locator('#hk_name')).toHaveAttribute('placeholder', "Name, e.g. Plow office hub");
  await page.click('#hk_go');
  // The key: in a read-only field, with Copy and the one-time line.
  await expect(page.locator('#hk_key')).toHaveValue(KEY);
  expect(await page.locator('#hk_key').evaluate((el) => el.readOnly)).toBe(true);
  await expect(page.locator('#dlg')).toContainText("Copy it now. It won't be shown again.");
  await expect(page.locator('#hk_copy')).toHaveText('Copy');
  await page.click('#hk_copy');
  await expect(page.locator('#dlg')).toBeVisible();
  expect(callsOf(calls, 'makeHubKey').map((c) => c.body)).toEqual([{ action: 'makeHubKey', name: "Yard hub", token: 'tok-matt' }]);
  await page.click('#dlgClose');
  await expect(page.locator('#dlg')).not.toBeVisible();
  await expect(page.locator('#dlgIn')).toBeEmpty(); // hidden first, emptied by the 'close' event some 10 ms later: look after that
  // The new row, and the key is nowhere: not in the text, the markup, or any field's value.
  await expect(page.locator('#hubbox .hklist li').first()).toContainText("Yard hub · made 12/3 · last used never · 0 calls today");
  const where = await page.evaluate(() => ({
    html: /hk_[0-9a-f]{8}/.test(document.documentElement.outerHTML),   // 'hk_' alone is also the start of the box's own ids
    text: /hk_[0-9a-f]{8}/.test(document.body.innerText),
    values: Array.from(document.querySelectorAll('input,textarea')).some((e) => /hk_[0-9a-f]{8}/.test(String(e.value))),
  }));
  expect(where).toEqual({ html: false, text: false, values: false });
  expect(calls.errors).toEqual([]);
});

test('Cancel asks, then the key moves to Cancelled (n)', async ({ page }) => {
  const state = world();
  const calls = await open(page, state);
  await page.click('[data-hkcancel="HK1"]');
  await expect(page.locator('#dlg')).toContainText("Plow office hub stops working at once.");
  // Back takes nothing back and sends nothing.
  await page.click('#hk_back');
  await expect(page.locator('#dlg')).not.toBeVisible();
  expect(callsOf(calls, 'cancelHubKey')).toEqual([]);
  await expect(page.locator('#hk_cancelled summary')).toHaveText('Cancelled (1)');
  await page.click('[data-hkcancel="HK1"]');
  await page.click('#hk_confirm');
  await expect(page.locator('#hk_cancelled summary')).toHaveText('Cancelled (2)');
  await expect(page.locator('[data-hkcancel]')).toHaveCount(0);
  await expect(page.locator('#dlg')).not.toBeVisible();
  expect(callsOf(calls, 'cancelHubKey').map((c) => c.body)).toEqual([{ action: 'cancelHubKey', id: 'HK1', token: 'tok-matt' }]);
  await page.click('#hk_cancelled summary');
  await expect(page.locator('#hk_cancelled li')).toHaveCount(2);
  await expect(page.locator('#hk_cancelled')).toContainText('Old hub · made 11/20 · last used at 3:10 PM 11/24 · 0 calls today');
});

test('a refused make shows its reason inside the dialog, which stays open', async ({ page }) => {
  const state = world();
  const calls = await open(page, state);
  await page.click('#hk_make');
  await page.fill('#hk_name', "Plow office hub");   // a live key has that name
  await page.click('#hk_go');
  await expect(page.locator('#dlg #hk_err')).toHaveText('A live key already has that name');
  await expect(page.locator('#dlg #hk_err')).toBeVisible();
  await expect(page.locator('#hk_name')).toBeVisible();
  // an empty name is the server's word too
  await page.fill('#hk_name', '  ');
  await page.click('#hk_go');
  await expect(page.locator('#dlg #hk_err')).toHaveText('Name the key');
  expect(callsOf(calls, 'makeHubKey').length).toBe(2);
  expect(state.keys.length).toBe(2);   // nothing was made
});

test('at 320 px the row wraps, nothing cut', async ({ page }) => {
  const state = world();
  state.keys[1].name = 'A hub with a long name of forty chars!!!';   // 40 characters
  expect(state.keys[1].name.length).toBe(40);
  await open(page, state, { width: 320 });
  const m = await page.evaluate(() => {
    const li = document.querySelector('#hubbox .hklist li'), span = li.querySelector('span'), btn = li.querySelector('button');
    const r = span.getBoundingClientRect(), b = btn.getBoundingClientRect();
    return { docW: document.documentElement.scrollWidth, liW: li.scrollWidth, liC: li.clientWidth, spanRight: r.right, btnLeft: b.left, btnRight: b.right, spanH: r.height };
  });
  expect(m.docW).toBeLessThanOrEqual(320);
  expect(m.liW).toBeLessThanOrEqual(m.liC + 1);
  expect(m.btnRight).toBeLessThanOrEqual(320);
  expect(m.spanRight).toBeLessThanOrEqual(m.btnLeft + 1);   // the words end before the button starts
  expect(m.spanH).toBeGreaterThan(30);                       // more than one line: it wrapped
});

test('Spanish: every new line reads in Spanish', async ({ page }) => {
  const state = world();
  await open(page, state, { lang: 'es' });
  await expect(page.locator('#hubbox h2')).toHaveText('Claves del hub');
  await expect(page.locator('#hk_make')).toHaveText('Crear clave');
  await expect(page.locator('#hubbox .hklist li').first()).toContainText("Plow office hub · creada 12/1 · último uso nunca · 0 llamadas hoy");
  await expect(page.locator('[data-hkcancel="HK1"]')).toHaveText('Cancelar clave');
  await expect(page.locator('#hk_cancelled summary')).toHaveText('Canceladas (1)');
  await page.click('#hk_cancelled summary');
  await expect(page.locator('#hk_cancelled')).toContainText('creada 11/20 · último uso a las 3:10 PM 11/24 · 0 llamadas hoy');
  await page.click('[data-hkcancel="HK1"]');
  await expect(page.locator('#dlg')).toContainText("Plow office hub deja de funcionar al instante.");
  await expect(page.locator('#hk_confirm')).toHaveText('Cancelar clave');
  await expect(page.locator('#hk_back')).toHaveText('Atrás');
  await page.click('#hk_back');
  await page.click('#hk_make');
  await expect(page.locator('#hk_name')).toHaveAttribute('placeholder', "Nombre, p. ej. hub de la oficina de Plow");
  await page.fill('#hk_name', "Plow office hub");
  await page.click('#hk_go');
  await expect(page.locator('#dlg #hk_err')).toHaveText('Ya hay una clave activa con ese nombre');
  await page.fill('#hk_name', 'Yard');
  await page.click('#hk_go');
  await expect(page.locator('#dlg')).toContainText('Cópiala ahora. No se mostrará otra vez.');
  await expect(page.locator('#hk_copy')).toHaveText('Copiar');
});

// ---- Final review (12/4/26): a make answered after its dialog was closed, and a cancel whose follow-up read fails. ----
// Worked on paper. World: the two keys above. "Yard hub" is made; the fake's reply holds KEY once.
const hold = (state, action) => { let go; state.gate = { action, promise: new Promise((r) => { go = r; }) }; return () => { state.gate = null; go(); }; };
const keyLeaks = (page) => page.evaluate(() => {
  const re = /hk_[0-9a-f]{64}/;
  const inputs = Array.from(document.querySelectorAll('input, textarea')).some((i) => re.test(i.value || ''));
  return { html: re.test(document.documentElement.outerHTML), text: re.test(document.body.innerText), inputs };
});

test('a make answered after Matt closed the dialog shows the key in a fresh dialog, once, and leaves nothing in the page', async ({ page }) => {
  const state = world();
  await open(page, state);
  await page.click('#hk_make');
  await page.fill('#hk_name', 'Yard hub');
  const release = hold(state, 'makeHubKey');
  await page.click('#hk_go');
  await page.click('#dlgClose');                         // Cancel on the make form: the dialog closes while the make is out
  await expect(page.locator('#dlg')).not.toBeVisible();
  release();
  // The reply opens a fresh dialog showing the key, with Copy and the one-time line.
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#hk_key')).toHaveValue(KEY);
  await expect(page.locator('#dlg')).toContainText("Copy it now. It won't be shown again.");
  await expect(page.locator('#hk_copy')).toHaveText('Copy');
  // The new key's row is on the list (the fake stamps it 12/3).
  await expect(page.locator('#hubbox .hklist li').first()).toContainText('Yard hub · made 12/3');
  await page.click('#dlgClose');
  await expect(page.locator('#dlg')).not.toBeVisible();
  await expect(page.locator('#dlgIn')).toBeEmpty(); // hidden first, emptied by the 'close' event some 10 ms later
  expect(await keyLeaks(page)).toEqual({ html: false, text: false, inputs: false });
});

test('a make answered while ANOTHER dialog is open keeps the key out of the page and says so', async ({ page }) => {
  const state = world();
  await open(page, state);
  await page.click('#hk_make');
  await page.fill('#hk_name', 'Yard hub');
  const release = hold(state, 'makeHubKey');
  await page.click('#hk_go');
  await page.click('#dlgClose');
  await expect(page.locator('#dlg')).not.toBeVisible();
  await page.click('[data-hkcancel="HK1"]');             // another dialog: Cancel key, asking about Plow office hub
  await expect(page.locator('#hk_confirm')).toBeVisible();
  release();
  await expect(page.locator('#toast')).toHaveText('Key made but not shown: cancel it and make another');
  // That other dialog is untouched, and the key is nowhere.
  await expect(page.locator('#hk_confirm')).toBeVisible();
  await expect(page.locator('#hk_key')).toHaveCount(0);
  expect(await keyLeaks(page)).toEqual({ html: false, text: false, inputs: false });
  await page.click('#hk_back');
  await expect(page.locator('#dlg')).not.toBeVisible();
  // The new key's row shows, so Matt can cancel it and make another.
  await expect(page.locator('#hubbox .hklist li').first()).toContainText('Yard hub · made 12/3');
  expect(await keyLeaks(page)).toEqual({ html: false, text: false, inputs: false });
});

test('a cancel whose follow-up read fails still moves the row to Cancelled', async ({ page }) => {
  const state = world();
  const calls = await open(page, state);
  await expect(page.locator('#hk_cancelled summary')).toHaveText('Cancelled (1)');
  state.failRead = true;                                  // the read after the cancel will be refused
  await page.click('[data-hkcancel="HK1"]');
  await page.click('#hk_confirm');
  await expect(page.locator('#dlg')).not.toBeVisible();
  // Worked on paper: HK1 was the one live row, so the live list is empty and the closed list holds HK1 and HK2 = Cancelled (2).
  await expect(page.locator('#hk_cancelled summary')).toHaveText('Cancelled (2)');
  await expect(page.locator('[data-hkcancel]')).toHaveCount(0);   // no live row is left to cancel
  expect(callsOf(calls, 'getHubKeys').length).toBeGreaterThanOrEqual(2);   // the reload was tried, and failed
});

test('Spanish: the key-made-but-not-shown line reads in Spanish', async ({ page }) => {
  const state = world();
  await open(page, state, { lang: 'es' });
  await page.click('#hk_make');
  await page.fill('#hk_name', 'Yard hub');
  const release = hold(state, 'makeHubKey');
  await page.click('#hk_go');
  await page.click('#dlgClose');
  await page.click('[data-hkcancel="HK1"]');
  release();
  await expect(page.locator('#toast')).toHaveText('Clave creada pero no mostrada: cancélala y crea otra');
});
