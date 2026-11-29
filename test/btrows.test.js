// The For BT panel's rows (one per BuilderTrend daily-log box): SnowBtNote.btRows(o, shiftId).
// Fixture shape follows test/btnote.test.js. Made-up data only (this repo is public).
// Restacked 11/28/26 onto machine lines (machines-1) and the Site card's bags / buckets (nightsheet-1): every expected value
// below was worked again on paper against TODAY's Copy for BT note (lib/btnote.js btNote), ruling R8 in the build ledger.
// Then onto noattach-1 (11/28/26 evening): nothing prints a Bobcat attachment any more, even on a line saved with one (the
// fixtures below keep 'snowblower' / 'bucket' on their lines, as a shell-92 phone saved them), so no expected value carries one.
const test = require('node:test');
const assert = require('node:assert/strict');
const N = require('../lib/btnote.js');

const SHIFT = 'night-2026-12-04';
const ZONES = [
  { id: 'Z1', site_id: 'S1', type: 'sidewalk', name: 'Main entry' },
  { id: 'Z2', site_id: 'S1', type: 'heated', name: 'Heated walk' },
  { id: 'Z3', site_id: 'S1', type: 'sidewalk', name: 'Back stairs' },
];
const SITE = { id: 'S1', name: 'PAC', address: '100 Example St', units: { bobcat: 'BC4', snowrator: '' } };
const row = (seq, zone, state, extra = {}) => ({ id: 'L-' + seq, seq, storm_id: 'ST-1', shift_id: SHIFT, site_id: 'S1',
  zone_id: zone, state, note: '', by_name: 'Alex Test', at: '2026-12-04T23:55:00.000-09:00', snowing_warned: false, ...extra });
const card = (seq, key, extra = {}) => ({ id: 'V-' + seq, seq, storm_id: 'ST-1', shift_id: SHIFT, site_id: 'S1', by_key: key,
  by_name: key, depth_in: '', materials_used: '', equipment: { blower: '', snowrator: '', bobcat: '', sweepster: '' }, ...extra });
const eq = (o) => ({ blower: '', snowrator: '', bobcat: '', sweepster: '', ...o });
// A machine line as the server stores it (since stamped). The operator's name never reaches BT.
const line = (type, unit, attachment, minutes, op = 'C01') => ({ type, unit, attachment, operator_key: op, operator_name: 'Op ' + op, minutes, since: 1 });
const base = () => ({ site: SITE, zones: ZONES, storm_id: 'ST-1', log: [], visits: [], storms: [], post: null });
const rows = (o) => N.btRows(o, SHIFT);
const get = (o, id) => rows(o).find((r) => r.id === id);
const TAG = ' (this shift, all passes)';

// A full site. Walks in name order (walksFor): Back stairs (Z3), Heated walk (Z2), Main entry (Z1).
// Taps by seq: Z1 cleared 11:55 PM (1), Z3 problem 'ice under the mat' 12:30 AM (2), Z2 checked 12:53 AM (3).
// Alex's card (C01): depth 2, 2 bags of ice melt, 1 bucket of sand, shoveled, 'salt by the doors', a Bobcat line on unit BC4 saved
// with the snowblower (never printed), 45 min, and the walk-behind blower 20 min (still the card's old-shape box). Posted: R1, lead Alex, member Sam.
const full = () => {
  const o = base();
  o.log = [row(1, 'Z1', 'cleared'), row(2, 'Z3', 'problem', { note: 'ice under the mat', at: '2026-12-05T00:30:00.000-09:00' }),
    row(3, 'Z2', 'checked', { at: '2026-12-05T00:53:00.000-09:00' })];
  o.visits = [card(1, 'C01', { by_name: 'Alex Test', depth_in: 2, ice_melt_bags: 2, sand_buckets: 1, shoveled: true,
    materials_used: 'salt by the doors', equipment: eq({ blower: 20 }), machines: [line('bobcat', 'BC4', 'snowblower', 45)] })];
  o.post = { shift: SHIFT, routes: [{ id: 'R1', name: 'Route 1', sites: [{ id: 'S1', name: 'PAC' }], lead: 'C01', members: ['C02'] }],
    people: { C01: { name: 'Alex Test' }, C02: { name: 'Sam Test' } } };
  return o;
};

// The note's text for full(), worked on paper from btNote's rules:
//   walks: Cleared: Main entry. Checked: Heated walk. then the Problem: line (states in STATES order, walks in walksFor order)
//   Depth: 2"                                     (one depth)
//   Ice melt: 2 bags (100 lb). Sand: 1 bucket (75 lb). Shoveled.   (2 x 50 lb, 1 x 75 lb; shoveled true)
//   Materials: salt by the doors
//   Equipment: Bobcat BC4 45 min, Walk-behind blower 20 min   (counted line, then the old-shape blower; no names, no attachment)
const FULL_NOTE = 'Cleared: Main entry. Checked: Heated walk. Problem: Back stairs (ice under the mat).\nDepth: 2"\n' +
  'Ice melt: 2 bags (100 lb). Sand: 1 bucket (75 lb). Shoveled.\nMaterials: salt by the doors\n' +
  'Equipment: Bobcat BC4 45 min, Walk-behind blower 20 min';

test('the full site: ten rows in BuilderTrend order, Time Out before Time In, exact box labels', () => {
  const rs = rows(full());
  assert.deepEqual(rs.map((r) => r.id), ['title', 'job', 'notes', 'issues', 'crew', 'equipment', 'hours', 'materials', 'out', 'in']);
  assert.deepEqual(rs.map((r) => r.box), ['Title', 'Job Name', 'Notes', 'Issues or Delays', 'Crew On-site', 'Equipment Used',
    'Equipment Hours', 'Material Delivered', 'Time Out', 'Time In']);
  assert.equal(get(full(), 'title').value, 'Snow removal - sidewalks');
});

test('kinds: job, crew and equipment are pick rows; the rest are copy rows', () => {
  const k = {}; rows(full()).forEach((r) => { k[r.id] = r.kind; });
  assert.deepEqual(k, { title: 'copy', job: 'pick', notes: 'copy', issues: 'copy', crew: 'pick', equipment: 'pick', hours: 'copy', materials: 'copy', out: 'copy', in: 'copy' });
});

test('notes is the note text, and equals the text written out by hand', () => {
  const o = full();
  const v = get(o, 'notes').value;
  assert.equal(v, N.btNote(o, SHIFT).text);
  assert.equal(v, FULL_NOTE);
});

test('every row of the full site, worked on paper', () => {
  // job: no bt_job -> the name and address. equipment: the machines by name, once each, in the note's order. hours: the note's
  // Equipment items. materials: the note's ice melt and sand pieces, then the typed materials, joined with "; ". Out = the last tap
  // by seq (12:53 AM), In = the first (11:55 PM).
  const v = {}; rows(full()).forEach((r) => { v[r.id] = r.value; });
  assert.deepEqual(v, {
    title: 'Snow removal - sidewalks',
    job: 'pick the job for: PAC, 100 Example St',
    notes: FULL_NOTE,
    issues: 'Back stairs (ice under the mat)',
    crew: 'pick: Alex Test, Sam Test',
    equipment: 'pick: Bobcat BC4, Walk-behind blower',
    hours: 'Bobcat BC4 45 min, Walk-behind blower 20 min',
    materials: 'Ice melt: 2 bags (100 lb); Sand: 1 bucket (75 lb); salt by the doors',
    out: '12:53 AM',
    in: '11:55 PM',
  });
});

// One set of numbers (spec goal 4): the rows must never drift from the note. Hours IS the note's Equipment line after its label
// (tag included); every Material Delivered piece is in the note word for word; every Equipment Used name leads an Hours item.
// Three worlds: the full site, the same with a second pass in the shift, and a heavy machine night.
test('cross-checks: hours is the note\'s Equipment line, every material piece and machine name is the note\'s', () => {
  const two = full(); two.log = two.log.concat([row(4, '*', 'again'), row(6, 'Z1', 'cleared')]);
  const heavy = base();
  heavy.visits = [card(1, 'C01', { ice_melt_bags: 1, materials_used: 'salt', equipment: eq({ blower: 15, sweepster: 0 }),
    machines: [line('bobcat', 'BC5', 'snowblower', 106), line('snowrator', 'Snowrator 1', '', 30)] }),
  card(2, 'C02', { sand_buckets: 3, machines: [line('bobcat', 'BC8', 'bucket', 60, 'C02')] })];
  [full(), two, heavy].forEach((o) => {
    const note = N.btNote(o, SHIFT).text, lines = note.split('\n');
    const m = get(o, 'materials').value, h = get(o, 'hours').value, used = get(o, 'equipment').value;
    assert.notEqual(m, ''); assert.notEqual(h, '');
    assert.ok(lines.includes('Equipment: ' + h), note + ' / ' + h);
    m.replace(TAG, '').split('; ').forEach((piece) => assert.ok(note.includes(piece), note + ' / ' + piece));
    const items = h.replace(TAG, '').split(', ');
    used.replace(/^pick: /, '').split(', ').forEach((name) => assert.ok(items.some((it) => it.startsWith(name + ' ')), h + ' / ' + name));
  });
});

test('no card: hours and materials are blank, equipment is pick: None', () => {
  const o = base(); o.log = [row(1, 'Z1', 'cleared')];
  assert.equal(get(o, 'hours').value, '');
  assert.equal(get(o, 'materials').value, '');
  assert.equal(get(o, 'equipment').value, 'pick: None');
});

test('machine lines: one hours item per counted line with its unit, no attachment and no names, each machine named once', () => {
  // C01: Bobcat BC5 (saved with the snowblower) 106 and a Snowrator with no unit 30; C02: Bobcat BC8 (saved with the bucket) 60;
  // C01's blower 20 (old shape). The attachments are never printed (noattach-1).
  // visitTotals counts Bobcats first (card seq order: BC5 on card 1, BC8 on card 2), then Snowrators; then the blower.
  const o = base();
  o.visits = [card(1, 'C01', { equipment: eq({ blower: 20 }), machines: [line('bobcat', 'BC5', 'snowblower', 106), line('snowrator', '', '', 30)] }),
    card(2, 'C02', { machines: [line('bobcat', 'BC8', 'bucket', 60, 'C02')] })];
  assert.equal(get(o, 'hours').value, 'Bobcat BC5 106 min, Bobcat BC8 60 min, Snowrator 30 min, Walk-behind blower 20 min');
  assert.equal(get(o, 'equipment').value, 'pick: Bobcat BC5, Bobcat BC8, Snowrator, Walk-behind blower');
  assert.ok(!/Op C0/.test(rows(o).map((r) => r.value).join('\n')), 'operator names never reach a row');
  assert.ok(!/Snowblower|Bucket/.test(rows(o).map((r) => r.value).join('\n')), 'no attachment reaches a row');
  // Two people on the same unit: the note lists each line, so hours does (60 and 46, never re-added); the unit is named once.
  o.visits = [card(1, 'C01', { machines: [line('bobcat', 'BC5', 'snowblower', 60)] }),
    card(2, 'C02', { machines: [line('bobcat', 'BC5', 'snowblower', 46, 'C02')] })];
  assert.equal(get(o, 'hours').value, 'Bobcat BC5 60 min, Bobcat BC5 46 min');
  assert.equal(get(o, 'equipment').value, 'pick: Bobcat BC5');
});

test('0 minutes is named; a unit that already says Snowrator prints once', () => {
  // A Bobcat line at 0 min reads "0 min" (0 is a reading); an old-shape Sweepster at 0 likewise. A line a new phone saved with no
  // attachment ('') reads the same as one saved with the bucket.
  const o = base();
  o.visits = [card(1, 'C01', { machines: [line('bobcat', 'BC4', 'bucket', 0)] })];
  assert.deepEqual([get(o, 'equipment').value, get(o, 'hours').value], ['pick: Bobcat BC4', 'Bobcat BC4 0 min']);
  o.visits = [card(1, 'C01', { machines: [line('bobcat', 'BC4', '', 0)] })];
  assert.deepEqual([get(o, 'equipment').value, get(o, 'hours').value], ['pick: Bobcat BC4', 'Bobcat BC4 0 min']);
  o.visits = [card(1, 'C01', { equipment: eq({ sweepster: 0 }) })];
  assert.deepEqual([get(o, 'equipment').value, get(o, 'hours').value], ['pick: Sweepster', 'Sweepster 0 min']);
  // machineName: a unit typed "Snowrator 1" is the whole name.
  o.visits = [card(1, 'C01', { machines: [line('snowrator', 'Snowrator 1', '', 50)] })];
  assert.deepEqual([get(o, 'equipment').value, get(o, 'hours').value], ['pick: Snowrator 1', 'Snowrator 1 50 min']);
});

test('old-shape minutes (a card saved before machine lines) keep the site unit text, as the note prints them', () => {
  // Card equipment.bobcat 45 with the site's Bobcat box "BC4" -> "Bobcat BC4 45 min" (no attachment: the old card had none).
  const o = base();
  o.visits = [card(1, 'C01', { equipment: eq({ bobcat: 45 }) })];
  assert.deepEqual([get(o, 'equipment').value, get(o, 'hours').value], ['pick: Bobcat BC4', 'Bobcat BC4 45 min']);
  // A site whose box lists two units prints the box as typed, the note's way (a known limit: old cards only).
  o.site = { ...SITE, units: { bobcat: 'BC5, BC8' } };
  assert.deepEqual([get(o, 'equipment').value, get(o, 'hours').value], ['pick: Bobcat BC5, BC8', 'Bobcat BC5, BC8 45 min']);
  assert.ok(N.btNote(o, SHIFT).text.split('\n').includes('Equipment: Bobcat BC5, BC8 45 min'));
});

test('two cards: bags and buckets added (cardSums), materials joined in card order', () => {
  // C01: 2 bags, 'salt'; C02: 1 bag, 1 bucket, 'sand at the ramp'. Bags 2 + 1 = 3 (150 lb); buckets 1 (75 lb).
  const o = base();
  o.visits = [card(1, 'C01', { ice_melt_bags: 2, materials_used: 'salt' }),
    card(2, 'C02', { ice_melt_bags: 1, sand_buckets: 1, materials_used: 'sand at the ramp' })];
  assert.equal(get(o, 'materials').value, 'Ice melt: 3 bags (150 lb); Sand: 1 bucket (75 lb); salt; sand at the ramp');
});

test('bags and buckets: one bag, zero bags, buckets alone; Shoveled is not a material', () => {
  const o = base();
  o.visits = [card(1, 'C01', { ice_melt_bags: 1, shoveled: true })];
  assert.equal(get(o, 'materials').value, 'Ice melt: 1 bag (50 lb)');
  o.visits = [card(1, 'C01', { ice_melt_bags: 0, sand_buckets: 2 })];
  assert.equal(get(o, 'materials').value, 'Ice melt: 0 bags (0 lb); Sand: 2 buckets (150 lb)');
  o.visits = [card(1, 'C01', { shoveled: false })];
  assert.equal(get(o, 'materials').value, '');
});

test('two passes in the shift: hours and materials carry the tag, equipment does not', () => {
  const o = base();
  o.log = [row(1, 'Z1', 'cleared'), row(4, '*', 'again'), row(6, 'Z1', 'cleared')];
  o.visits = [card(1, 'C01', { materials_used: 'salt', ice_melt_bags: 2, machines: [line('bobcat', 'BC4', 'snowblower', 45)] })];
  assert.equal(get(o, 'hours').value, 'Bobcat BC4 45 min' + TAG);
  assert.equal(get(o, 'materials').value, 'Ice melt: 2 bags (100 lb); salt' + TAG);
  assert.equal(get(o, 'equipment').value, 'pick: Bobcat BC4');
  // One pass: no tag.
  o.log = [row(1, 'Z1', 'cleared')];
  assert.equal(get(o, 'hours').value, 'Bobcat BC4 45 min');
});

test('issues: a Problem with a note, one without, several, and none', () => {
  // Walks in name order: Back stairs, Main entry. Back stairs has a note; Main entry has none.
  const o = base();
  o.log = [row(1, 'Z3', 'problem', { note: 'ice under the mat' })];
  assert.equal(get(o, 'issues').value, 'Back stairs (ice under the mat)');
  o.log = [row(1, 'Z1', 'problem', { note: '  ' })];
  assert.equal(get(o, 'issues').value, 'Main entry');
  o.log = [row(1, 'Z1', 'problem'), row(2, 'Z3', 'problem', { note: 'ice' })];
  assert.equal(get(o, 'issues').value, 'Back stairs (ice); Main entry');
  o.log = [row(1, 'Z1', 'cleared')];
  assert.ok(!rows(o).some((r) => r.id === 'issues'));
});

test('times: none, typed with who typed it, tapped', () => {
  assert.deepEqual([get(base(), 'out').value, get(base(), 'in').value], ['', '']);
  assert.deepEqual([get(base(), 'in').how, get(base(), 'in').by], [null, null]);
  // Typed In 9:40 PM by Matt; Out is the walk tap 11:55 PM, so not typed.
  const o = base();
  o.log = [row(1, 'Z1', 'cleared'), row(4, '*', 'typed', { time_in: '2026-12-04T21:40', time_out: '', by_name: 'Matt', at: '2026-12-05T07:00:00.000-09:00' })];
  const i = get(o, 'in'), out = get(o, 'out');
  assert.deepEqual([i.value, i.how, i.by], ['9:40 PM', 'typed', 'Matt']);
  assert.deepEqual([out.value, out.how, out.by], ['11:55 PM', null, null]);
  // Both typed: Out 1:10 AM.
  o.log = [row(4, '*', 'typed', { time_in: '2026-12-04T21:40', time_out: '2026-12-05T01:10', by_name: 'Matt', at: '2026-12-05T07:00:00.000-09:00' })];
  assert.deepEqual([get(o, 'out').value, get(o, 'out').how, get(o, 'out').by], ['1:10 AM', 'typed', 'Matt']);
  // Tapped Arrived 10:05 PM: tapped, not typed.
  o.log = [row(3, '*', 'arrived', { at: '2026-12-04T22:05:00.000-09:00' })];
  assert.deepEqual([get(o, 'in').value, get(o, 'in').how, get(o, 'in').by], ['10:05 PM', null, null]);
});

test('crew: no post, one route, two routes, a post without the site, a nameless id', () => {
  const o = base();
  assert.ok(!rows(o).some((r) => r.id === 'crew'));
  const people = { C01: { name: 'Alex Test' }, C02: { name: 'Sam Test' }, C03: { name: 'Jo Test' }, C04: { name: 'Kit Test' } };
  const S = [{ id: 'S1', name: 'PAC' }];
  o.post = { shift: SHIFT, routes: [{ id: 'R1', name: 'One', sites: S, lead: 'C01', members: ['C02'] }], people };
  assert.equal(get(o, 'crew').value, 'pick: Alex Test, Sam Test');
  // Two routes hold the site: leads first (C01, C03) in route order, then members (C02, then C04; C01 is a member of R2 too: named once).
  o.post = { shift: SHIFT, routes: [
    { id: 'R1', name: 'One', sites: S, lead: 'C01', members: ['C02'] },
    { id: 'R2', name: 'Two', sites: S, lead: 'C03', members: ['C01', 'C04'] }], people };
  assert.equal(get(o, 'crew').value, 'pick: Alex Test, Jo Test, Sam Test, Kit Test');
  // A route that does not hold the site: no row.
  o.post = { shift: SHIFT, routes: [{ id: 'R1', name: 'One', sites: [{ id: 'S9', name: 'X' }], lead: 'C01', members: [] }], people };
  assert.ok(!rows(o).some((r) => r.id === 'crew'));
  // C77 has no name: left out. Only nameless ids: no row.
  o.post = { shift: SHIFT, routes: [{ id: 'R1', name: 'One', sites: S, lead: 'C01', members: ['C77'] }], people };
  assert.equal(get(o, 'crew').value, 'pick: Alex Test');
  o.post = { shift: SHIFT, routes: [{ id: 'R1', name: 'One', sites: S, lead: null, members: ['C77'] }], people };
  assert.ok(!rows(o).some((r) => r.id === 'crew'));
});

test('a material with <b>&" and a line break comes back unchanged', () => {
  const o = base();
  o.visits = [card(1, 'C01', { materials_used: '<b>&"\nsalt' })];
  assert.equal(get(o, 'materials').value, '<b>&"\nsalt');
});

test('the job row is jobHint: the BT job name when Matt typed one', () => {
  const o = base(); o.site = { ...SITE, bt_job: '26 - TEST - 100 Example St' };
  assert.deepEqual([get(o, 'job').kind, get(o, 'job').value], ['pick', 'pick: 26 - TEST - 100 Example St']);
});
