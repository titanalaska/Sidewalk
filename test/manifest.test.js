// Sidewalk installs like Inventory and Bootprint: its own icon, full screen.
// titanalaska.github.io carries every Titan app, so scope and start_url must be
// "./" (= /Sidewalk/) or the install would swallow, or be swallowed by, another app.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f));
// A PNG's width and height sit in its IHDR chunk, bytes 16-23.
const pngSize = (f) => { const b = read(f); assert.strictEqual(b.toString('ascii', 1, 4), 'PNG', f + ' is not a PNG'); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

test('manifest: own scope, full screen, the name the crew see', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.strictEqual(m.start_url, './');
  assert.strictEqual(m.scope, './');
  assert.strictEqual(m.display, 'standalone');
  assert.strictEqual(m.name, 'Shovel Command'); // matches the page title and header
});

test('manifest icons exist at the sizes they claim, one maskable', () => {
  const m = JSON.parse(read('manifest.json'));
  for (const i of m.icons) {
    const [w, h] = pngSize(i.src.replace('./', ''));
    assert.strictEqual(w + 'x' + h, i.sizes, i.src);
  }
  assert.ok(m.icons.some((i) => i.purpose === 'maskable' && i.sizes === '512x512'));
  assert.ok(m.icons.some((i) => i.purpose === 'any' && i.sizes === '192x192'));
});

test('the page links the manifest and an iPhone icon', () => {
  const html = read('index.html').toString();
  assert.match(html, /<link rel="manifest" href="\.\/manifest\.json">/);
  assert.match(html, /<link rel="apple-touch-icon" href="\.\/icon-192\.png">/);
  assert.match(html, /<meta name="theme-color" content="#[0-9a-fA-F]{6}">/);
});

test('the shell caches the shift log files', () => {
  const sw = read('sw.js').toString();
  const shell = JSON.parse(sw.match(/var SHELL = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"'));
  // The three new files by name...
  for (const f of ['lib/shiftlog.js', 'lib/totals.js', 'lib/routesheet.js', 'lib/handoff.js', 'lib/sitestatus.js', 'lib/shiftlogui.js', 'lib/es.js', 'lib/weather.js', 'lib/callout.js', 'lib/routelist.js', 'lib/share.js', 'lib/crewask.js', 'lib/crewaskui.js']) assert.ok(shell.includes(f), f + ' is not in the shell');
  // ...and, so the next file added can't be forgotten, EVERY script the page loads.
  const html = read('index.html').toString();
  const loaded = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(loaded.length > 10, 'found the page\'s script tags');
  for (const f of loaded) assert.ok(shell.includes(f), f + ' is loaded by index.html but not in the shell');
  // A new shell means a new cache name, or installed phones keep the old one.
  assert.match(sw, /var CACHE_VERSION = 'titan-snow-shell-122';/);
});

// Outlines on demand (10/9/26): lib/points.js (the shared centroid and site point) and
// lib/outlines.js (the kept copies) are loaded by the page and cached in the shell. mapview.js
// reads SnowPoints when it loads, so points.js must come first; a map opened with no signal
// draws from outlines.js, so both are in the shell.
test('the page loads points.js before mapview.js, and outlines.js; the shell carries both', () => {
  const html = read('index.html').toString();
  const loaded = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(loaded.includes('lib/points.js'), 'lib/points.js is not loaded by index.html');
  assert.ok(loaded.includes('lib/outlines.js'), 'lib/outlines.js is not loaded by index.html');
  assert.ok(loaded.indexOf('lib/points.js') < loaded.indexOf('lib/mapview.js'), 'lib/points.js must load before lib/mapview.js');
  const sw = read('sw.js').toString();
  const shell = JSON.parse(sw.match(/var SHELL = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"'));
  for (const f of ['lib/points.js', 'lib/outlines.js']) assert.ok(shell.includes(f), f + ' is not in the shell');
});

// Breaking up the long site lists (11/15/26): lib/grouplist.js (SnowGroupList) is what the Sites tab and the
// route editor's Add sites view draw from, so the page loads it before app.js, and the shell carries it so a
// list still draws with no signal.
test('the page loads grouplist.js before app.js; the shell carries it', () => {
  const html = read('index.html').toString();
  const loaded = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(loaded.includes('lib/grouplist.js'), 'lib/grouplist.js is not loaded by index.html');
  assert.ok(loaded.indexOf('lib/grouplist.js') < loaded.indexOf('lib/app.js'), 'lib/grouplist.js must load before lib/app.js');
  const sw = read('sw.js').toString();
  const shell = JSON.parse(sw.match(/var SHELL = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"'));
  assert.ok(shell.includes('lib/grouplist.js'), 'lib/grouplist.js is not in the shell');
});

// Directions (11/22/26): lib/directions.js (SnowDirections) reads SnowPoints when it loads, so points.js comes first;
// the shell carries it so a Directions link and the Next site bar still draw with no signal.
test('the page loads directions.js after points.js; the shell carries it', () => {
  const html = read('index.html').toString();
  const loaded = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(loaded.includes('lib/directions.js'), 'lib/directions.js is not loaded by index.html');
  assert.ok(loaded.indexOf('lib/points.js') < loaded.indexOf('lib/directions.js'), 'lib/points.js must load before lib/directions.js');
  assert.ok(loaded.indexOf('lib/directions.js') < loaded.indexOf('lib/app.js'), 'lib/directions.js must load before lib/app.js');
  const sw = read('sw.js').toString();
  const shell = JSON.parse(sw.match(/var SHELL = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"'));
  assert.ok(shell.includes('lib/directions.js'), 'lib/directions.js is not in the shell');
});

test('the offline shell carries the manifest and icons', () => {
  const sw = read('sw.js').toString();
  for (const f of ['manifest.json', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) assert.ok(sw.includes("'" + f + "'"), f);
});

test('sheets: clock.js is loaded before routesheet.js, which captures CrewClock when it loads', () => {
  const html = read('index.html').toString();
  const loaded = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(loaded.indexOf('lib/clock.js') !== -1, 'clock.js is loaded');
  assert.ok(loaded.indexOf('lib/clock.js') < loaded.indexOf('lib/routesheet.js'), 'clock.js comes first');
  assert.ok(loaded.indexOf('lib/shiftlog.js') < loaded.indexOf('lib/routesheet.js'), 'shiftlog.js comes first');
});
// Titan colours (Matt, 11/24/26): the phone's own top strip and the splash behind the icon are black, as the header is.
test("the phone's top strip is black", () => {
  const m = JSON.parse(read('manifest.json'));
  assert.strictEqual(m.theme_color, '#000000');
  assert.strictEqual(m.background_color, '#000000');
  assert.match(read('index.html').toString(), /<meta name="theme-color" content="#000000">/);
});
