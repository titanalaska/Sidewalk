// Heat off (Matt, 12/23/26): the phone puts the poll's list of heat-off sites on its own site records (lib/heat.js).
// The walk caches are keyed on the sites ARRAY, so nothing changed must mean the very same array back.
//
// Worked on paper: S1 heat on (no fields), S2 heat on (heat_off false, as the server stores a site switched off and on again),
// S3 heat off since 1:30.
const test = require('node:test');
const assert = require('node:assert/strict');
const SnowHeat = require('../lib/heat.js');

const AT = '2026-12-24T01:30:00.000-09:00';
const sites = () => [{ id: 'S1', name: 'Birch' }, { id: 'S2', name: 'Spruce', heat_off: false }, { id: 'S3', name: 'Cedar', heat_off: true, heat_off_at: AT }];

test('nothing changed: the SAME array and the same records come back', () => {
  const s = sites();
  assert.equal(SnowHeat.apply(s, [{ id: 'S3', at: AT }]), s);
  // no site off at all, and none was
  const on = sites().slice(0, 2);
  assert.equal(SnowHeat.apply(on, []), on);
});

test('one site goes off: a new array, a new record for that site only, the input untouched', () => {
  const s = sites(), before = JSON.stringify(s);
  const out = SnowHeat.apply(s, [{ id: 'S1', at: '2026-12-24T02:00:00.000-09:00' }, { id: 'S3', at: AT }]);
  assert.notEqual(out, s);
  assert.deepEqual(out[0], { id: 'S1', name: 'Birch', heat_off: true, heat_off_at: '2026-12-24T02:00:00.000-09:00' });
  assert.notEqual(out[0], s[0]);
  assert.equal(out[1], s[1]);
  assert.equal(out[2], s[2]);
  assert.equal(JSON.stringify(s), before);
});

test('a site back on loses both fields', () => {
  const s = sites();
  const out = SnowHeat.apply(s, []);
  assert.notEqual(out, s);
  assert.deepEqual(out[2], { id: 'S3', name: 'Cedar' });
  assert.ok(!('heat_off' in out[2]) && !('heat_off_at' in out[2]));
  assert.equal(s[2].heat_off, true, 'the input keeps its own');
  assert.equal(out[0], s[0]);
  assert.equal(out[1], s[1]); // heat_off false and not listed: not a change
});

test('off again since another time: the new time is taken (an older night is judged by it)', () => {
  const s = sites();
  const out = SnowHeat.apply(s, [{ id: 'S3', at: '2026-12-25T05:00:00.000-09:00' }]);
  assert.equal(out[2].heat_off_at, '2026-12-25T05:00:00.000-09:00');
});

test('an id this phone does not know is ignored', () => {
  const s = sites();
  assert.equal(SnowHeat.apply(s, [{ id: 'S9', at: AT }, { id: 'S3', at: AT }]), s);
});
