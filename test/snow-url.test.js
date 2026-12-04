const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');

// One address for every spec: lib/config.js's SNOW_URL. A server move changes that one line, and no test pastes an id.

const cfg = (() => {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'lib', 'config.js'), 'utf8') + '\n;this.SNOW_CONFIG = SNOW_CONFIG;', ctx);
  return ctx.SNOW_CONFIG;
})();

test('snow url: the helper is config.js\'s SNOW_URL, and it is not Inventory\'s', () => {
  const h = require('./snow-url.js');
  assert.equal(h.SNOW_URL, cfg.SNOW_URL);
  assert.match(h.SNOW_URL, /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/);
  assert.notEqual(h.SNOW_URL, cfg.INV_URL);
});

test('snow url: isSnow accepts the server\'s URL and refuses INV_URL and api.weather.gov', () => {
  const { isSnow, SNOW_URL } = require('./snow-url.js');
  assert.equal(isSnow(new URL(SNOW_URL)), true);
  assert.equal(isSnow(new URL(SNOW_URL + '?x=1')), true);
  assert.equal(isSnow(new URL(cfg.INV_URL)), false);
  assert.equal(isSnow(new URL('https://api.weather.gov/points/61.2,-149.9')), false);
});

test('snow url: no test file pastes a deployment id', () => {
  const dir = __dirname;
  const bad = [];
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.js') && n !== 'snow-url.test.js')) {
    const lines = fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/);
    lines.forEach((l, i) => { if (/AKfycb[A-Za-z0-9_-]{20,}/.test(l)) bad.push(f + ':' + (i + 1)); });
  }
  assert.deepEqual(bad, []);
});

test('snow url: SNOW_URL names the new deployment', () => {
  assert.equal(cfg.SNOW_URL, 'https://script.google.com/macros/s/AKfycbz6o0ZynbDoaKom5sgbWwOdhqW4nbfIxdO1yj2Np_x5YxHavk5J8Pt7AFrNi3qScQ0D5g/exec');
});
