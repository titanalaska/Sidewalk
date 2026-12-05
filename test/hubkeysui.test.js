// lib/hubkeysui.js (SnowHubKeys): the Hub keys box's words, pure. Worked on paper; every date is built in local time so the
// answers do not move with the machine's zone.
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../lib/hubkeysui.js');

// "Now" = Friday 12/4/2026 3:00 PM local (month index 11).
const NOW = new Date(2026, 11, 4, 15, 0, 0);
const iso = (y, mo, d, h, mi) => new Date(y, mo, d, h, mi, 0).toISOString();
const key = (o) => Object.assign({ id: 'HK1', name: "Plow office hub", made_at: iso(2026, 11, 2, 9, 0), made_by: 'Matthew', last_used: null, calls_today: 0, cancelled_at: null }, o);

test('rowText: never used, 0 calls', () => {
  // made 12/2 (month index 11 + 1 = 12, day 2); never used; 0 calls
  assert.equal(H.rowText(key(), NOW), "Plow office hub · made 12/2 · last used never · 0 calls today");
});
test('rowText: used 2 minutes ago, 5 calls', () => {
  // 3:00 PM - 2 min = 2:58 PM, 2 minutes elapsed, under an hour -> "2 min ago"
  const k = key({ last_used: new Date(NOW.getTime() - 2 * 60000).toISOString(), calls_today: 5 });
  assert.equal(H.rowText(k, NOW), "Plow office hub · made 12/2 · last used 2 min ago · 5 calls today");
});
test('rowText: used yesterday reads the clock and the date', () => {
  // 12/3 at 14:05 = 2:05 PM; more than an hour before now
  const k = key({ last_used: iso(2026, 11, 3, 14, 5), calls_today: 12 });
  assert.equal(H.rowText(k, NOW), "Plow office hub · made 12/2 · last used at 2:05 PM 12/3 · 12 calls today");
});
test('rowText: midnight and noon read 12, one call is singular, 59 min is still minutes, 60 is a clock time', () => {
  assert.equal(H.lastUsed(iso(2026, 11, 3, 0, 7), NOW), 'at 12:07 AM 12/3');
  assert.equal(H.lastUsed(iso(2026, 11, 4, 12, 0), NOW), 'at 12:00 PM 12/4');   // exactly 3 h before
  assert.equal(H.rowText(key({ calls_today: 1 }), NOW), "Plow office hub · made 12/2 · last used never · 1 call today");
  assert.equal(H.lastUsed(new Date(NOW.getTime() - 59 * 60000).toISOString(), NOW), '59 min ago');
  assert.equal(H.lastUsed(new Date(NOW.getTime() - 60 * 60000).toISOString(), NOW), 'at 2:00 PM 12/4');
});

test('isOwner: an admin whose name is the admin name, nobody else', () => {
  assert.equal(H.isOwner({ name: 'Matthew', role: 'admin', crew_id: null }, 'Matthew'), true);
  assert.equal(H.isOwner({ name: 'Matthew', role: 'admin', crew_id: 'C23' }, 'Matthew'), true);   // the crew id is not looked at
  assert.equal(H.isOwner({ name: 'Dee Spatch', role: 'admin', crew_id: 'C09' }, 'Matthew'), false);    // a dispatcher: admin, another name
  assert.equal(H.isOwner({ name: 'Matthew', role: 'lead', crew_id: 'C01' }, 'Matthew'), false);
  assert.equal(H.isOwner({ name: 'Matthew', role: 'crew' }, 'Matthew'), false);
  assert.equal(H.isOwner({ name: '', role: 'admin' }, ''), false);                                // an empty admin name is nobody
  assert.equal(H.isOwner({ name: 'Matthew', role: 'admin' }, undefined), false);
  assert.equal(H.isOwner(null, 'Matthew'), false);
});

test('boxHtml: live keys with Cancel key, cancelled ones counted in a closed list, no key anywhere', () => {
  const html = H.boxHtml([key({ id: 'HK2', name: 'Live one' }), key({ id: 'HK1', cancelled_at: iso(2026, 11, 3, 8, 0) })], NOW);
  assert.match(html, /Hub keys/);
  assert.match(html, /id="hk_make"[^>]*>Make key</);
  assert.equal((html.match(/data-hkcancel="/g) || []).length, 1);          // only the live one can be cancelled
  assert.match(html, /data-hkcancel="HK2"/);
  assert.match(html, /<summary>Cancelled \(1\)<\/summary>/);
  assert.doesNotMatch(html, /<details[^>]* open/);
  assert.match(H.boxHtml([key({ cancelled_at: iso(2026, 11, 3, 8, 0) })], NOW, { cancelledOpen: true }), /<details[^>]* open/);
  assert.doesNotMatch(html, /hk_[0-9a-f]{8}/);
});
test('boxHtml: not read yet shows the heading and the button only; a name is escaped and kept out of translation', () => {
  const html = H.boxHtml(null, NOW);
  assert.match(html, /Make key/);
  assert.doesNotMatch(html, /Cancelled|data-hkcancel/);
  const h2 = H.boxHtml([key({ name: '<b>x</b>' })], NOW);
  assert.match(h2, /<span data-no-es>&lt;b&gt;x&lt;\/b&gt;<\/span>/);
});
