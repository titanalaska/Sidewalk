const { test, expect } = require('./no-real-weather.js');
const { spawn } = require('child_process');
const path = require('path');

// Served over http on its own port: a service worker cannot run from file://.
const PORT = 4173 + Math.floor(Math.random() * 500);
let server;
test.beforeAll(async () => {
  server = spawn(process.execPath, [path.join(__dirname, 'serve.js'), String(PORT)], { stdio: 'pipe' });
  await new Promise((r) => server.stdout.once('data', r));
});
test.afterAll(() => server && server.kill());

test('with no signal, the folder address still opens the app from cache', async ({ page, context }) => {
  // Phones open https://titanalaska.github.io/<app>/ -- the folder, not index.html.
  await page.route((u) => u.href.includes('script.google.com'), (route) => route.abort());
  await page.goto('http://localhost:' + PORT + '/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForTimeout(300);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('header h1')).toHaveText('Shovel Command');
  await expect(page.locator('main')).toContainText("Couldn't reach the server");
  await context.setOffline(false);
});

test('the shell is cached, Apps Script never is, and other apps\' caches survive', async ({ page }) => {
  // Same origin carries every titanalaska app: the snow worker must never delete their caches.
  await page.route((u) => u.href.includes('script.google.com'), (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: false, code: 'signin', reason: 'Sign in', version: 'pairings-1' }) }));
  await page.goto('http://localhost:' + PORT + '/index.html');
  await page.evaluate(async () => { await caches.open('wolf-beds-v2'); await caches.open('groundwork-shell-v34'); await caches.open('titan-snow-shell-2'); await caches.open('titan-snow-shell-3'); await caches.open('titan-snow-shell-4'); await caches.open('titan-snow-shell-5'); await caches.open('titan-snow-shell-6'); await caches.open('titan-snow-shell-7'); await caches.open('titan-snow-shell-8'); await caches.open('titan-snow-shell-9'); await caches.open('titan-snow-shell-10'); await caches.open('titan-snow-shell-11'); await caches.open('titan-snow-shell-12'); await caches.open('titan-snow-shell-13'); await caches.open('titan-snow-shell-14'); await caches.open('titan-snow-shell-15'); await caches.open('titan-snow-shell-17'); await caches.open('titan-snow-shell-18'); await caches.open('titan-snow-shell-19'); await caches.open('titan-snow-shell-20'); await caches.open('titan-snow-shell-21'); await caches.open('titan-snow-shell-22'); await caches.open('titan-snow-shell-23'); await caches.open('titan-snow-shell-24'); await caches.open('titan-snow-shell-25'); await caches.open('titan-snow-shell-40'); await caches.open('titan-snow-shell-42'); await caches.open('titan-snow-shell-43'); await caches.open('titan-snow-shell-44'); await caches.open('titan-snow-shell-45'); await caches.open('titan-snow-shell-46'); await caches.open('titan-snow-shell-47'); await caches.open('titan-snow-shell-48'); await caches.open('titan-snow-shell-49'); await caches.open('titan-snow-shell-50'); await caches.open('titan-snow-shell-51'); await caches.open('titan-snow-shell-52'); await caches.open('titan-snow-shell-53'); await caches.open('titan-snow-shell-54'); await caches.open('titan-snow-shell-55'); await caches.open('titan-snow-shell-56'); await caches.open('titan-snow-shell-57'); await caches.open('titan-snow-shell-58'); await caches.open('titan-snow-shell-59'); await caches.open('titan-snow-shell-60'); await caches.open('titan-snow-shell-61'); await caches.open('titan-snow-shell-62'); await caches.open('titan-snow-shell-63'); await caches.open('titan-snow-shell-64'); await caches.open('titan-snow-shell-67'); await caches.open('titan-snow-shell-68'); await caches.open('titan-snow-shell-69'); await caches.open('titan-snow-shell-70'); await caches.open('titan-snow-shell-71'); await caches.open('titan-snow-shell-74'); await caches.open('titan-snow-shell-75'); await caches.open('titan-snow-shell-76'); await caches.open('titan-snow-shell-77'); await caches.open('titan-snow-shell-78'); await caches.open('titan-snow-shell-79'); await caches.open('titan-snow-shell-80'); await caches.open('titan-snow-shell-81'); await caches.open('titan-snow-shell-82'); await caches.open('titan-snow-shell-83'); await caches.open('titan-snow-shell-84'); await caches.open('titan-snow-shell-85'); await caches.open('titan-snow-shell-86'); await caches.open('titan-snow-shell-87'); await caches.open('titan-snow-shell-88'); await caches.open('titan-snow-shell-89'); await caches.open('titan-snow-shell-90'); await caches.open('titan-snow-shell-91'); await caches.open('titan-snow-shell-92'); await caches.open('titan-snow-shell-93'); await caches.open('titan-snow-shell-94'); await caches.open('titan-snow-shell-95'); await caches.open('titan-snow-shell-96'); await caches.open('titan-snow-shell-97'); await caches.open('titan-snow-shell-98'); await caches.open('titan-snow-shell-99'); await caches.open('titan-snow-shell-100'); await caches.open('titan-snow-shell-101'); await caches.open('titan-snow-shell-102'); await caches.open('titan-snow-shell-103'); await caches.open('titan-snow-shell-104'); await caches.open('titan-snow-shell-105'); await caches.open('titan-snow-shell-106'); await caches.open('titan-snow-shell-107'); await caches.open('titan-snow-shell-108'); await caches.open('titan-snow-shell-109'); await caches.open('titan-snow-shell-110'); await caches.open('titan-snow-shell-111'); await caches.open('titan-snow-shell-112'); await caches.open('titan-snow-shell-113'); await caches.open('titan-snow-shell-114'); await caches.open('titan-snow-shell-115'); await caches.open('titan-snow-shell-116'); await caches.open('titan-snow-shell-117'); await caches.open('titan-snow-shell-118'); await caches.open('titan-snow-shell-119'); await caches.open('titan-snow-shell-120'); await caches.open('titan-snow-shell-121'); });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(500);
  const state = await page.evaluate(async () => {
    const names = await caches.keys();
    const shell = await caches.open('titan-snow-shell-122');
    const urls = (await shell.keys()).map((r) => r.url);
    return { names, urls };
  });
  expect(state.names).toContain('titan-snow-shell-122');
  expect(state.names).toContain('wolf-beds-v2');
  expect(state.names).toContain('groundwork-shell-v34');
  expect(state.names).not.toContain('titan-snow-shell-2');          // its own old versions are cleaned up
  expect(state.names).not.toContain('titan-snow-shell-3');
  expect(state.names).not.toContain('titan-snow-shell-4');
  expect(state.names).not.toContain('titan-snow-shell-5');
  expect(state.names).not.toContain('titan-snow-shell-6');
  expect(state.names).not.toContain('titan-snow-shell-7');
  expect(state.names).not.toContain('titan-snow-shell-8');
  expect(state.names).not.toContain('titan-snow-shell-9');
  expect(state.names).not.toContain('titan-snow-shell-10');
  expect(state.names).not.toContain('titan-snow-shell-11');
  expect(state.names).not.toContain('titan-snow-shell-12');
  expect(state.names).not.toContain('titan-snow-shell-13');
  expect(state.names).not.toContain('titan-snow-shell-14');
  expect(state.names).not.toContain('titan-snow-shell-15');
  expect(state.names).not.toContain('titan-snow-shell-17');
  expect(state.names).not.toContain('titan-snow-shell-18');
  expect(state.names).not.toContain('titan-snow-shell-19');
  expect(state.names).not.toContain('titan-snow-shell-20');
  expect(state.names).not.toContain('titan-snow-shell-21');
  expect(state.names).not.toContain('titan-snow-shell-22');
  expect(state.names).not.toContain('titan-snow-shell-23');
  expect(state.names).not.toContain('titan-snow-shell-24');
  expect(state.names).not.toContain('titan-snow-shell-25');
  expect(state.names).not.toContain('titan-snow-shell-16');
  expect(state.names).not.toContain('titan-snow-shell-40');
  expect(state.names).not.toContain('titan-snow-shell-42');
  expect(state.names).not.toContain('titan-snow-shell-43');
  expect(state.names).not.toContain('titan-snow-shell-44');
  expect(state.names).not.toContain('titan-snow-shell-45');
  expect(state.names).not.toContain('titan-snow-shell-46');
  expect(state.names).not.toContain('titan-snow-shell-47');
  expect(state.names).not.toContain('titan-snow-shell-48');
  expect(state.names).not.toContain('titan-snow-shell-49');
  expect(state.names).not.toContain('titan-snow-shell-50');
  expect(state.names).not.toContain('titan-snow-shell-51');
  expect(state.names).not.toContain('titan-snow-shell-52');
  expect(state.names).not.toContain('titan-snow-shell-53');
  expect(state.names).not.toContain('titan-snow-shell-54');
  expect(state.names).not.toContain('titan-snow-shell-55');
  expect(state.names).not.toContain('titan-snow-shell-56');
  expect(state.names).not.toContain('titan-snow-shell-57');
  expect(state.names).not.toContain('titan-snow-shell-58');
  expect(state.names).not.toContain('titan-snow-shell-59');
  expect(state.names).not.toContain('titan-snow-shell-60');
  expect(state.names).not.toContain('titan-snow-shell-61');
  expect(state.names).not.toContain('titan-snow-shell-62');
  expect(state.names).not.toContain('titan-snow-shell-63');
  expect(state.names).not.toContain('titan-snow-shell-64');
  expect(state.names).not.toContain('titan-snow-shell-67');
  expect(state.names).not.toContain('titan-snow-shell-68');
  expect(state.names).not.toContain('titan-snow-shell-69');
  expect(state.names).not.toContain('titan-snow-shell-70');
  expect(state.names).not.toContain('titan-snow-shell-71');
  expect(state.names).not.toContain('titan-snow-shell-74');
  expect(state.names).not.toContain('titan-snow-shell-75');
  expect(state.names).not.toContain('titan-snow-shell-76');
  expect(state.names).not.toContain('titan-snow-shell-77');
  expect(state.names).not.toContain('titan-snow-shell-78');
  expect(state.names).not.toContain('titan-snow-shell-79');
  expect(state.names).not.toContain('titan-snow-shell-80');
  expect(state.names).not.toContain('titan-snow-shell-81');
  expect(state.names).not.toContain('titan-snow-shell-82');
  expect(state.names).not.toContain('titan-snow-shell-83');
  expect(state.names).not.toContain('titan-snow-shell-84');
  expect(state.names).not.toContain('titan-snow-shell-85');
  expect(state.names).not.toContain('titan-snow-shell-86');
  expect(state.names).not.toContain('titan-snow-shell-87');
  expect(state.names).not.toContain('titan-snow-shell-88');
  expect(state.names).not.toContain('titan-snow-shell-89');
  expect(state.names).not.toContain('titan-snow-shell-90');
  expect(state.names).not.toContain('titan-snow-shell-91');
  expect(state.names).not.toContain('titan-snow-shell-92');
  expect(state.names).not.toContain('titan-snow-shell-93');
  expect(state.names).not.toContain('titan-snow-shell-94');
  expect(state.names).not.toContain('titan-snow-shell-95');
  expect(state.names).not.toContain('titan-snow-shell-96');
  expect(state.names).not.toContain('titan-snow-shell-97');
  expect(state.names).not.toContain('titan-snow-shell-98');
  expect(state.names).not.toContain('titan-snow-shell-99');
  expect(state.names).not.toContain('titan-snow-shell-100');
  expect(state.names).not.toContain('titan-snow-shell-101');
  expect(state.names).not.toContain('titan-snow-shell-102');
  expect(state.names).not.toContain('titan-snow-shell-103');
  expect(state.names).not.toContain('titan-snow-shell-104');
  expect(state.names).not.toContain('titan-snow-shell-105');
  expect(state.names).not.toContain('titan-snow-shell-106');
  expect(state.names).not.toContain('titan-snow-shell-107');
  expect(state.names).not.toContain('titan-snow-shell-108');
  expect(state.names).not.toContain('titan-snow-shell-109');
  expect(state.names).not.toContain('titan-snow-shell-110');
  expect(state.names).not.toContain('titan-snow-shell-111');
  expect(state.names).not.toContain('titan-snow-shell-112');
  expect(state.names).not.toContain('titan-snow-shell-113');
  expect(state.names).not.toContain('titan-snow-shell-114');
  expect(state.names).not.toContain('titan-snow-shell-115');
  expect(state.names).not.toContain('titan-snow-shell-117');
  expect(state.names).not.toContain('titan-snow-shell-118');
  expect(state.names).not.toContain('titan-snow-shell-119');
  expect(state.names).not.toContain('titan-snow-shell-120');
  // The map pieces are in the shell, so a map opens with no signal (zones only, no photo); since
  // 10/9/26 that includes the shared points file and the kept outlines (lib/points.js, lib/outlines.js).
  for (const f of ['/vendor/maplibre-gl.js', '/vendor/maplibre-gl.css', '/lib/geo.js', '/lib/points.js', '/lib/outlines.js', '/lib/mapview.js', '/lib/bpimport.js', '/lib/mapedit.js',
    '/lib/time.js', '/lib/board.js', '/lib/boardbatch.js', '/lib/history.js', '/lib/gear.js', '/lib/warnings.js', '/lib/pairing.js', '/lib/boardui.js',
    '/lib/shiftlog.js', '/lib/totals.js', '/lib/routesheet.js', '/lib/handoff.js', '/lib/shiftlogui.js', '/lib/es.js', '/lib/weather.js', '/lib/callout.js', '/lib/routelist.js', '/lib/grouplist.js', '/lib/share.js', '/lib/hoursui.js', '/manifest.json', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png']) {
    expect(state.urls.some((u) => u.endsWith(f)), f).toBe(true);
  }
  expect(state.urls.some((u) => u.endsWith('/lib/app.js'))).toBe(true);
  for (const name of state.names) {
    const urls = await page.evaluate(async (n) => (await (await caches.open(n)).keys()).map((r) => r.url), name);
    expect(urls.filter((u) => u.includes('script.google.com'))).toEqual([]);
  }
});

test('aerial photo tiles pass straight through and are never cached', async ({ page }) => {
  // MOA and Esri tiles are other origins: the worker must not keep them (they'd
  // fill the phone, and a stale photo is worse than none).
  await page.route((u) => u.href.includes('script.google.com'), (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: false, code: 'signin', reason: 'Sign in', version: 'pairings-1' }) }));
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  await page.route((u) => /ancgis\.com|arcgisonline\.com/.test(u.href), (route) => route.fulfill({ contentType: 'image/png', body: PNG }));
  await page.goto('http://localhost:' + PORT + '/index.html');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  const ok = await page.evaluate(async () => {
    const a = await fetch('https://www.ancgis.com/arcgis/rest/services/imagery_public/Photo_2024/MapServer/tile/18/76543/12345');
    const b = await fetch('https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/18/76543/12345');
    return a.ok && b.ok && !!navigator.serviceWorker.controller;
  });
  expect(ok).toBe(true); // the tiles really went through a page the worker controls
  await page.waitForTimeout(300);
  const tiles = await page.evaluate(async () => {
    const out = [];
    for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) if (/ancgis|arcgisonline/.test(r.url)) out.push(n + ' ' + r.url);
    return out;
  });
  expect(tiles).toEqual([]);
});

test('rememberLang writes the entry the worker reads: same absolute URL, es then en', async ({ page }) => {
  // The page stores ./prefs/lang in titan-snow-prefs; sw.js reads './prefs/lang' from the same cache. Both relative
  // keys must resolve to ONE absolute URL, or the worker never sees the language. Checked on a real page and a real
  // Cache API, reading back by the URL the WORKER resolves (new URL('./prefs/lang', <the sw.js URL>)).
  await page.route((u) => u.href.includes('script.google.com'), (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: false, code: 'signin', reason: 'Sign in', version: 'pairings-1' }) }));
  await page.goto('http://localhost:' + PORT + '/index.html');
  await page.evaluate(() => navigator.serviceWorker.ready);
  const swUrl = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).active.scriptURL);
  expect(swUrl).toBe('http://localhost:' + PORT + '/sw.js');
  const workerKey = new URL('./prefs/lang', swUrl).href;
  const readBack = (key) => page.evaluate(async (k) => {
    const hit = await (await caches.open('titan-snow-prefs')).match(k);
    return hit ? await hit.text() : null;
  }, key);
  await page.evaluate(() => window.SnowPush.rememberLang('es'));
  expect(await readBack(workerKey)).toBe('es');
  await page.evaluate(() => window.SnowPush.rememberLang('en'));
  expect(await readBack(workerKey)).toBe('en');          // overwritten in place, not appended
  const keys = await page.evaluate(async () => (await (await caches.open('titan-snow-prefs')).keys()).map((r) => r.url));
  expect(keys).toEqual([workerKey]);
});

test('the app opens with its language already remembered, and a language switch is remembered', async ({ page }) => {
  await page.route((u) => u.href.includes('script.google.com'), (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: false, code: 'signin', reason: 'Sign in', version: 'pairings-1' }) }));
  await page.goto('http://localhost:' + PORT + '/index.html');
  await page.evaluate(() => navigator.serviceWorker.ready);
  const read = () => page.evaluate(async () => {
    const hit = await (await caches.open('titan-snow-prefs')).match('./prefs/lang');
    return hit ? await hit.text() : null;
  });
  await expect.poll(read).toBe('en');
  await page.evaluate(() => window.SnowEs.setLang('es'));
  await expect.poll(read).toBe('es');
  await page.evaluate(() => window.SnowEs.setLang('en'));
  await expect.poll(read).toBe('en');
});
