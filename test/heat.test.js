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

// ---- the switch's two lists (lists) ----
// Worked on paper. Acme Health: A1 Birch Clinic has ZH 10,000 + ZN 5,950 = 2 walks, 15,950 sq ft (its archived heated zone and its
// sidewalk count nothing); A2 Alder Pharmacy 1 walk, 100; A3 Cedar Hall 1 walk, 300, heat off since 1:30. Borough Fire (typed with
// spaces round it): B1 Aspen Station 1 walk, 500; G1 Gone Zones, heat off, its only heated zone archived: still listed, 0 walks.
// No customer: N1 Zed Yard 1 walk, 200. Out: X1 archived (heat off too), P1 plain sidewalk only, G2 heat on with an archived zone only.
const hz = (site_id, id, area_sqft, extra) => ({ id, site_id, type: 'heated', area_sqft, ...(extra || {}) });
const listSites = [
  { id: 'N1', name: 'Zed Yard' },
  { id: 'B1', name: 'Aspen Station', customer: '  Borough Fire ' },
  { id: 'A1', name: 'Birch Clinic', customer: 'Acme Health', heat_off: false },
  { id: 'A3', name: 'Cedar Hall', customer: 'Acme Health', heat_off: true, heat_off_at: AT },
  { id: 'G1', name: 'Gone Zones', customer: 'Borough Fire', heat_off: true, heat_off_at: AT },
  { id: 'A2', name: 'Alder Pharmacy', customer: 'Acme Health' },
  { id: 'X1', name: 'Old Depot', customer: 'Acme Health', archived: true, heat_off: true, heat_off_at: AT },
  { id: 'P1', name: 'Plain Walk', customer: 'Acme Health' },
  { id: 'G2', name: 'Spare Lot', customer: 'Acme Health' },
];
const listZones = [
  hz('A1', 'z1', 10000), hz('A1', 'z2', 5950), hz('A1', 'z3', 999, { archived: true }), { id: 'z4', site_id: 'A1', type: 'sidewalk', area_sqft: 4000 },
  hz('A2', 'z5', 100), hz('A3', 'z6', 300), hz('B1', 'z7', 500), hz('N1', 'z8', 200), hz('X1', 'z9', 700),
  { id: 'z10', site_id: 'P1', type: 'sidewalk', area_sqft: 800 }, hz('G1', 'z11', 600, { archived: true }), hz('G2', 'z12', 600, { archived: true }),
];
const row = (id, name, walks, sqft, at) => ({ id, name, walks, sqft, at });

test('lists: the heat-off sites, then the others by customer (none last), names A to Z, live heated walks counted and added', () => {
  const before = JSON.stringify([listSites, listZones]);
  const out = SnowHeat.lists(listSites, listZones);
  assert.deepEqual(out.off, [row('A3', 'Cedar Hall', 1, 300, AT), row('G1', 'Gone Zones', 0, 0, AT)]);
  assert.deepEqual(out.on, [
    { customer: 'Acme Health', rows: [row('A2', 'Alder Pharmacy', 1, 100, null), row('A1', 'Birch Clinic', 2, 15950, null)] },
    { customer: 'Borough Fire', rows: [row('B1', 'Aspen Station', 1, 500, null)] },
    { customer: '', rows: [row('N1', 'Zed Yard', 1, 200, null)] },
  ]);
  assert.equal(JSON.stringify([listSites, listZones]), before);
});

test('lists: nothing heated, or nothing loaded yet: both empty', () => {
  assert.deepEqual(SnowHeat.lists([{ id: 'P1', name: 'Plain' }], []), { off: [], on: [] });
  assert.deepEqual(SnowHeat.lists(undefined, undefined), { off: [], on: [] });
});
