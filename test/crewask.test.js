// Crew reminder (12/21/26), the rules with no screen (lib/crewask.js): who is asked, about which site, which quick times fit, and what this
// phone remembers. Every expected value is worked by hand. "Now" is 2:10:30 AM on 10/3/26, in the night shift named 10/2.
// People and sites are made up.
const test = require('node:test');
const assert = require('node:assert');
const Time = require('../lib/time.js');
const Ask = require('../lib/crewask.js');

const at = (day, h, m, s) => new Date(2026, 9, day, h, m, s || 0);
const iso = (day, h, m, s) => Time.localIso(at(day, h, m, s));
const wall = (stamp) => stamp.slice(0, 19); // the local date and clock, without milliseconds and offset
const NOW = at(3, 2, 10, 30);
const NIGHT = 'night-2026-10-02';

// ---- the quick times ----
test('quickTimes: an Arrived at 1:12 leaves room for all five', () => {
  assert.deepEqual(Ask.quickTimes(iso(3, 1, 12), NOW), [0, 5, 10, 15, 30]); // 30 min ago is 1:40, after 1:12
});

test('quickTimes: an Arrived at 2:01 keeps Just now and 5 (2:05), not 10 (2:00)', () => {
  assert.deepEqual(Ask.quickTimes(iso(3, 2, 1), NOW), [0, 5]);
});

test('quickTimes: an Arrived at 2:10 keeps Just now only', () => {
  assert.deepEqual(Ask.quickTimes(iso(3, 2, 10), NOW), [0]); // 2:05 is before 2:10
});

test("quickTimes: the Arrived's own minute counts, whatever its seconds", () => {
  assert.deepEqual(Ask.quickTimes(iso(3, 2, 5, 50), NOW), [0, 5]); // 5 min ago is 2:05:30, the minute of 2:05:50
});

test('quickTimes and agoIso count from the moment given', () => {
  assert.equal(wall(Ask.agoIso(0, NOW)), '2026-10-03T02:10:30');
  assert.equal(wall(Ask.agoIso(15, NOW)), '2026-10-03T01:55:30');
  assert.equal(Ask.agoIso(5, NOW), iso(3, 2, 5, 30)); // a full stamp with the offset
  assert.equal(wall(Ask.agoIso(30, at(3, 0, 10))), '2026-10-02T23:40:00'); // back over midnight
});

// ---- Pick a time ----
test('pickedIso: 01:40 is 1:40 this morning', () => {
  assert.equal(Ask.pickedIso('01:40', iso(3, 1, 12), NOW), iso(3, 1, 40));
});

test('pickedIso: 23:50 is last evening when the crew arrived at 11:30 PM', () => {
  assert.equal(wall(Ask.pickedIso('23:50', iso(2, 23, 30), NOW)), '2026-10-02T23:50:00');
});

test('pickedIso: a time not yet reached today is yesterday\'s, and that is before the Arrived', () => {
  assert.equal(Ask.pickedIso('02:30', iso(3, 1, 12), NOW), null); // 2:30 AM 10/2
});

test("pickedIso: the Arrived's minute and the running minute are taken; a minute earlier is not", () => {
  assert.equal(wall(Ask.pickedIso('01:12', iso(3, 1, 12, 45), NOW)), '2026-10-03T01:12:00');
  assert.equal(Ask.pickedIso('01:11', iso(3, 1, 12, 45), NOW), null);
  assert.equal(wall(Ask.pickedIso('02:10', iso(3, 1, 12), NOW)), '2026-10-03T02:10:00');
});

test('pickedIso: what is not a time is null', () => {
  for (const bad of ['', '1:40', '24:00', '12:60', 'noon', null, undefined]) {
    assert.equal(Ask.pickedIso(bad, iso(2, 9, 0), NOW), null, String(bad));
  }
});

// ---- the open visit and the last site ----
let seq = 0;
function mark(site, state, day, h, m, extra) {
  seq += 1;
  return Object.assign({ id: 'L-' + seq, seq, storm_id: 'ST-1', shift_id: NIGHT, site_id: site, zone_id: '*', state,
    at: iso(day, h, m), by_key: 'C-me', by_name: 'Robin Vale', off_route: false }, extra || {});
}
const PARTNER = { by_key: 'C-pat', by_name: 'Pat Rowe' };
const kept = (...keys) => ({ has: (k) => keys.includes(k) });
function ask(rows, over) {
  return Ask.lastOpen(Object.assign({ rows, stormId: 'ST-1', me: 'C-me', kept: kept(), siteId: 'S-new', onRoute: () => true,
    shift: NIGHT, now: NOW }, over || {}));
}

test('openAt: the standing Arrived of the visit; nothing once Left, in another storm, or past 18 hours', () => {
  const a = mark('S-a', 'arrived', 3, 1, 12);
  const openAt = (rows, over) => Ask.openAt(Object.assign({ rows, stormId: 'ST-1', siteId: 'S-a', shift: NIGHT, now: NOW }, over || {}));
  assert.equal(openAt([a]), a);
  assert.equal(openAt([a, mark('S-a', 'left', 3, 1, 50)]), null);
  assert.equal(openAt([a], { stormId: 'ST-2' }), null);
  assert.equal(openAt([a], { siteId: 'S-b' }), null);
  // 2:10:30 AM less 18 hours is 8:10:30 AM on 10/2: 8:15 is inside (1075 min), 8:05 is past (1085 min).
  const inside = mark('S-a', 'arrived', 2, 8, 15, { shift_id: 'day-2026-10-02' });
  const past = mark('S-a', 'arrived', 2, 8, 5, { shift_id: 'day-2026-10-02' });
  assert.equal(openAt([inside]), inside);
  assert.equal(openAt([past]), null);
});

test("openAt: another storm's rows at the site do not move the visit to another shift", () => {
  const mine = mark('S-a', 'arrived', 3, 1, 12);
  const other = mark('S-a', 'arrived', 3, 9, 30, { storm_id: 'ST-2', shift_id: 'day-2026-10-03' });
  assert.equal(Ask.openAt({ rows: [mine, other], stormId: 'ST-1', siteId: 'S-a', shift: 'day-2026-10-03', now: at(3, 10, 0) }), mine);
});

test("lastOpen: one's own open site", () => {
  const a = mark('S-a', 'arrived', 3, 1, 12);
  assert.equal(ask([a]), a);
});

test('lastOpen: never the site just arrived at', () => {
  assert.equal(ask([mark('S-new', 'arrived', 3, 1, 12)]), null);
});

test("lastOpen: a partner's Arrived counts only when this phone's own tap was answered with it", () => {
  const a = mark('S-a', 'arrived', 3, 1, 12, PARTNER);
  assert.equal(ask([a]), null);
  assert.equal(ask([a], { kept: kept('arr:' + a.id) }), a);
});

test('lastOpen: with no card id, only the kept rows are one\'s own', () => {
  const a = mark('S-a', 'arrived', 3, 1, 12, { by_key: undefined });
  assert.equal(ask([a], { me: undefined }), null);
});

test('lastOpen: two open sites, only the newest is asked about', () => {
  const older = mark('S-a', 'arrived', 3, 0, 30);
  const newer = mark('S-b', 'arrived', 3, 1, 12);
  assert.equal(ask([older, newer]), newer);
  assert.equal(ask([newer, older]), newer); // by seq, not by place in the list
});

test('lastOpen: a newer site already Left is not open, so the older one is asked about', () => {
  const older = mark('S-a', 'arrived', 3, 0, 30);
  const newer = mark('S-b', 'arrived', 3, 1, 12);
  assert.equal(ask([older, newer, mark('S-b', 'left', 3, 1, 50)]), older);
});

test('lastOpen: the newest answered Still there is null, never the older one', () => {
  const older = mark('S-a', 'arrived', 3, 0, 30);
  const newer = mark('S-b', 'arrived', 3, 1, 12);
  assert.equal(ask([older, newer], { kept: kept('left:' + newer.id) }), null);
});

test('lastOpen: moved to another route, the old route\'s site is left out', () => {
  const a = mark('S-a', 'arrived', 3, 1, 12);
  assert.equal(ask([a], { onRoute: (id) => id !== 'S-a' }), null);
});

test('lastOpen: the newest is on a route they were moved off, so nothing is asked, never the older one', () => {
  const older = mark('S-a', 'arrived', 3, 0, 30);
  const newer = mark('S-b', 'arrived', 3, 1, 12); // not a helper's visit, and S-b is no longer theirs
  assert.equal(ask([older, newer], { onRoute: (id) => id === 'S-a' }), null);
});

test("lastOpen: a helper's own Arrived is found off their route", () => {
  const a = mark('S-a', 'arrived', 3, 1, 12, { off_route: true });
  assert.equal(ask([a], { onRoute: () => false }), a);
});

test('lastOpen: past 18 hours is null', () => {
  assert.equal(ask([mark('S-a', 'arrived', 2, 8, 5, { shift_id: 'day-2026-10-02' })]), null);
});

test('lastOpen: a day crew has arrived there since, so the night\'s visit is not asked about', () => {
  const mine = mark('S-a', 'arrived', 3, 1, 12);
  const later = { shift: 'day-2026-10-03', now: at(3, 10, 0) };
  assert.equal(ask([mine], later), mine); // before the day crew comes, last night's visit is still open
  assert.equal(ask([mine, mark('S-a', 'arrived', 3, 9, 30, Object.assign({ shift_id: 'day-2026-10-03' }, PARTNER))], later), null);
});

// ---- what this phone remembers ----
function box() {
  const data = {};
  return { data, getItem: (k) => (Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); }, removeItem: (k) => { delete data[k]; } };
}

test('keep: add and has, under snow-asked, and another open of the app still knows', () => {
  const s = box();
  const k = Ask.keep(s);
  assert.equal(k.has('left:L-1'), false);
  k.add('left:L-1');
  assert.equal(k.has('left:L-1'), true);
  assert.equal(Ask.keep(s).has('left:L-1'), true);
  assert.deepEqual(Object.keys(s.data), ['snow-asked']);
});

test('keep: only the newest 100 stay', () => {
  const s = box();
  const k = Ask.keep(s);
  for (let i = 1; i <= 101; i++) k.add('arr:' + i);
  assert.equal(k.has('arr:1'), false); // the oldest dropped
  assert.equal(k.has('arr:2'), true);
  assert.equal(k.has('arr:101'), true);
  assert.equal(JSON.parse(s.data['snow-asked']).length, 100);
});

test('keep: a key added again is the newest and is held once', () => {
  const s = box();
  const k = Ask.keep(s);
  k.add('a');
  for (let i = 1; i <= 99; i++) k.add('b' + i);
  k.add('a');      // 100 held, 'a' now newest
  k.add('c');      // the oldest is b1
  assert.equal(k.has('a'), true);
  assert.equal(k.has('b1'), false);
  assert.equal(JSON.parse(s.data['snow-asked']).filter((x) => x === 'a').length, 1);
  k.add('z');
  k.add('a');      // added twice with one key between: still one 'a', not two
  assert.equal(JSON.parse(s.data['snow-asked']).filter((x) => x === 'a').length, 1);
});

test('keep: a storage that throws, or holds junk, never throws', () => {
  const boom = () => { throw new Error('quota'); };
  const k = Ask.keep({ getItem: boom, setItem: boom, removeItem: boom });
  k.add('x');
  k.forget();
  assert.equal(k.has('x'), false);
  for (const junk of ['not json', '{"a":1}', 'null']) {
    const s = box();
    s.data['snow-asked'] = junk;
    const j = Ask.keep(s);
    assert.equal(j.has('a'), false, junk);
    j.add('x');
    assert.equal(j.has('x'), true, junk);
  }
});

test('keep: forget wipes it all', () => {
  const s = box();
  const k = Ask.keep(s);
  k.add('left:L-1');
  k.forget();
  assert.equal(k.has('left:L-1'), false);
  assert.deepEqual(Object.keys(s.data), []);
});
