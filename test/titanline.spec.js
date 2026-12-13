// The Titan copy line (design 12/3/26) on the real page over file:// with a small fake backend (made-up names only): the Storm
// tab's line for an admin, from the poll's `titan`. Matt's phone (admin); a crew phone, which must see nothing even if a wrong
// server sent it the object; a reply with no field at all. The phone's clock: 12/5 10:00 PM, Alaska time.
const { test, expect } = require('./no-real-weather.js');
const path = require('path');
const url = require('url');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const { isSnow } = require('./snow-url.js');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');
const CLOCK = '2026-12-05T22:00:00-09:00';
const at = (d, hms) => '2026-12-' + d + 'T' + hms + '.000-09:00';
const NAME = '12.5.2026 Night Walks Complete Route Sheets.pdf';
const WAITING = { state: 'waiting', since: at('05', '21:05:00'), waiting: 1, skipped: [], at: at('05', '21:50:00') };

function world(o = {}) {
  return {
    me: o.me || { name: 'Matthew', role: 'admin', crew_id: null },
    titan: o.titan,            // undefined = the reply carries no `titan` field at all
    titanForCrew: o.titanForCrew === true,   // a (wrong) server that sends the object to a crew phone too
    storms: [{ id: 'SR-1', seq: 1, kind: 'start', storm_id: 'ST-9', at: at('05', '19:00:00'), by_name: 'Matthew' }],
  };
}

function fakeSnow(state) {
  return async (body) => {
    const v = { version: 'classtools-1', action: body.action };
    if (body.token !== 'tok-matt' && body.token !== 'tok-crew') return { ok: false, code: 'signin', reason: 'Session expired. Sign in again.', ...v };
    if (body.action === 'bootstrap') return { ok: true, me: state.me, sites: [], routes: [], zones: [], crew: [], post: null, moves: [], callouts: [], gear: [], ...v };
    if (body.action === 'getZones') return { ok: true, zones: [], ...v };
    if (body.action === 'getPost') return { ok: true, post: null, ...v };
    if (body.action === 'getShiftLog') {
      const out = { ok: true, cursor: {}, reset: {}, ...v };
      [['log', []], ['storms', state.storms], ['visits', []], ['trucks', []], ['sheets', []], ['posts', []], ['trello', []]].forEach(([t, rows]) => {
        const cur = Math.max(0, Math.floor(Number((body.cursor || {})[t]) || 0));
        out[t] = rows.slice(cur); out.cursor[t] = rows.length; out.reset[t] = false;
      });
      const admin = state.me.role === 'admin';
      if (state.titan !== undefined && (admin || state.titanForCrew)) out.titan = state.titan;
      else if (state.titan !== undefined) out.titan = null;
      return out;
    }
    return { ok: false, code: 'error', reason: 'not in the fake: ' + body.action, ...v };
  };
}

async function open(page, w, o = {}) {
  await page.setViewportSize({ width: o.width || 320, height: 700 });
  if (o.es) await page.addInitScript(() => { if (window.top === window) localStorage.setItem('snow-lang', 'es'); });
  await page.clock.install({ time: new Date(CLOCK) });
  const fake = fakeSnow(w);
  await page.route(isSnow, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(await fake(body)) });
  });
  await page.route(isInv, (route) => route.fulfill({ contentType: 'application/json', body: '{}' }));
  await page.addInitScript((t) => { if (window.top === window) localStorage.setItem('titan-snow-token', t); }, o.token || 'tok-matt');
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(PAGE);
  await page.click('nav [data-tab="storm"]');
  await expect(page.locator('#stormhead')).toBeVisible();
  return errors;
}
const line = (page) => page.locator('#titanline');

test('admin sees the waiting line, then it is replaced whole by the next reply', async ({ page }) => {
  const w = world({ titan: WAITING });
  const errors = await open(page, w);
  await expect(line(page)).toHaveText('Titan copy: 1 PDF waiting since 9:05 PM. Trying again every 15 min.');
  await expect(line(page).locator('.titanline')).toHaveCount(1);
  // The next poll says all is well, with one skipped name: the waiting line goes, the skipped line comes. Nothing is kept.
  w.titan = { state: 'ok', since: null, waiting: 0, skipped: [NAME], at: at('05', '21:55:00') };
  await page.clock.runFor(21000);
  await expect(line(page)).toHaveText('1 PDF could not be copied: ' + NAME);
  await expect(line(page).locator('[data-no-es]')).toHaveText(NAME);
  // Then a plain ok: no line at all.
  w.titan = { state: 'ok', since: null, waiting: 0, skipped: [], at: null };
  await page.clock.runFor(21000);
  await expect(line(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the other states and N PDFs', async ({ page }) => {
  const w = world({ titan: { ...WAITING, waiting: 4, skipped: ['a.pdf', 'b.pdf'] } });
  await open(page, w);
  await expect(line(page)).toContainText('Titan copy: 4 PDFs waiting since 9:05 PM. Trying again every 15 min.');
  await expect(line(page)).toContainText('2 PDFs could not be copied: a.pdf, b.pdf');
  w.titan = { state: 'signin', since: at('05', '21:05:00'), waiting: 0, skipped: [], at: null };
  await page.clock.runFor(21000);
  await expect(line(page)).toHaveText('Titan copy stopped at 9:05 PM: Matt signs in to Microsoft again.');
  w.titan = { state: 'denied', since: at('05', '21:05:00'), waiting: 2, skipped: [], at: at('05', '21:50:00') };
  await page.clock.runFor(21000);
  await expect(line(page)).toHaveText('Titan copy refused at 9:05 PM: Fieldops cannot write to the Snow folder.');
  w.titan = { state: 'not_set_up', since: null, waiting: 0, skipped: [], at: null };
  await page.clock.runFor(21000);
  await expect(line(page)).toHaveText('Titan copy is not set up.');
});

test('crew sees nothing, even when a server sends them the object', async ({ page }) => {
  const w = world({ me: { name: 'Alex Test', role: 'crew', crew_id: 'C01' }, titan: WAITING, titanForCrew: true });
  await open(page, w, { token: 'tok-crew' });
  await page.clock.runFor(21000);
  await expect(line(page)).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Titan copy');
});

test('no titan field, no line; null (unknown) and ok draw none either', async ({ page }) => {
  const w = world({});                       // the reply has no `titan` at all (an older server)
  await open(page, w);
  await expect(line(page)).toHaveCount(0);
  w.titan = null;                            // the server could not read its settings
  await page.clock.runFor(21000);
  await expect(line(page)).toHaveCount(0);
  w.titan = { state: 'ok', since: null, waiting: 0, skipped: [], at: null };
  await page.clock.runFor(21000);
  await expect(line(page)).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Titan copy');
});

test('the line reads in full at 320 px, with a long unbroken file name', async ({ page }) => {
  const long = 'x'.repeat(90) + '.pdf';
  const w = world({ titan: { ...WAITING, waiting: 12, skipped: [long, NAME] } });
  await open(page, w, { width: 320 });
  await expect(line(page)).toBeVisible();
  const m = await page.evaluate(() => {
    const r = document.getElementById('titanline').getBoundingClientRect();
    return { right: r.right, left: r.left, page: document.documentElement.scrollWidth };
  });
  expect(m.left).toBeGreaterThanOrEqual(0);
  expect(m.right).toBeLessThanOrEqual(320);
  expect(m.page).toBeLessThanOrEqual(320);
  await expect(line(page)).toContainText(long);
});

test('Spanish line for an ES admin; the file name is left as it is', async ({ page }) => {
  const w = world({ titan: { ...WAITING, skipped: [NAME] } });
  await open(page, w, { es: true });
  await expect(line(page).locator('.titanline').nth(0)).toHaveText('Copia a Titan: 1 PDF esperando desde las 9:05 PM. Se vuelve a intentar cada 15 min.');
  await expect(line(page).locator('.titanline').nth(1)).toHaveText('1 PDF no se pudo copiar: ' + NAME);
  await expect(line(page).locator('[data-no-es]')).toHaveText(NAME);
  w.titan = { state: 'signin', since: at('05', '21:05:00'), waiting: 0, skipped: [], at: null };
  await page.clock.runFor(21000);
  await expect(line(page)).toHaveText('La copia a Titan se detuvo a las 9:05 PM: Matt tiene que iniciar sesión en Microsoft otra vez.');
  w.titan = { state: 'not_set_up', since: null, waiting: 0, skipped: [], at: null };
  await page.clock.runFor(21000);
  await expect(line(page)).toHaveText('La copia a Titan no está configurada.');
});

// Final fix wave (12/5/26). The phone's clock is 12/5 10:00 PM (CLOCK). R35: a time from another day carries its date, the route
// sheet's "12/3 9:05 PM"; tonight's stays "9:05 PM". R34: a waiting line with no count to say drops the count.
test('a time from another day carries its date; today\'s stays time only; no count drops the count', async ({ page }) => {
  const w = world({ titan: { ...WAITING, since: at('03', '21:05:00'), waiting: 2 } });
  const errors = await open(page, w);
  await expect(line(page)).toHaveText('Titan copy: 2 PDFs waiting since 12/3 9:05 PM. Trying again every 15 min.');
  w.titan = { ...WAITING, since: at('05', '21:05:00'), waiting: 2 };
  await page.clock.runFor(21000);
  await expect(line(page)).toHaveText('Titan copy: 2 PDFs waiting since 9:05 PM. Trying again every 15 min.');
  w.titan = { state: 'signin', since: at('04', '01:05:00'), waiting: 0, skipped: [], at: null };
  await page.clock.runFor(21000);
  await expect(line(page)).toHaveText('Titan copy stopped at 12/4 1:05 AM: Matt signs in to Microsoft again.');
  w.titan = { state: 'denied', since: at('03', '21:05:00'), waiting: 2, skipped: [], at: null };
  await page.clock.runFor(21000);
  await expect(line(page)).toHaveText('Titan copy refused at 12/3 9:05 PM: Fieldops cannot write to the Snow folder.');
  // No count (0, or none at all): the count goes, the time stays.
  w.titan = { ...WAITING, since: at('05', '21:05:00'), waiting: 0 };
  await page.clock.runFor(21000);
  await expect(line(page)).toHaveText('Titan copy: waiting since 9:05 PM. Trying again every 15 min.');
  w.titan = { state: 'waiting', since: at('03', '21:05:00'), skipped: [], at: null };
  await page.clock.runFor(21000);
  await expect(line(page)).toHaveText('Titan copy: waiting since 12/3 9:05 PM. Trying again every 15 min.');
  expect(errors).toEqual([]);
});

test('Spanish: the date form and the line with no count', async ({ page }) => {
  const w = world({ titan: { ...WAITING, since: at('03', '21:05:00'), waiting: 0 } });
  await open(page, w, { es: true });
  await expect(line(page)).toHaveText('Copia a Titan: esperando desde el 12/3 a las 9:05 PM. Se vuelve a intentar cada 15 min.');
  w.titan = { state: 'signin', since: at('04', '01:05:00'), waiting: 0, skipped: [], at: null };
  await page.clock.runFor(21000);
  await expect(line(page)).toHaveText('La copia a Titan se detuvo el 12/4 a la 1:05 AM: Matt tiene que iniciar sesión en Microsoft otra vez.');
  w.titan = { ...WAITING, since: at('05', '21:05:00'), waiting: 3 };
  await page.clock.runFor(21000);
  await expect(line(page)).toHaveText('Copia a Titan: 3 PDF esperando desde las 9:05 PM. Se vuelve a intentar cada 15 min.');
});
