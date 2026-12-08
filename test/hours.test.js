// Hours (Matt, 12/8/26): lib/hours.js, each person's shift hours by day for a Sunday-to-Saturday week that resets at midnight
// Saturday night. Fake names only (test/no-real-names.test.js).
const test = require('node:test');
const assert = require('node:assert');
const H = require('../lib/hours.js');

const crew = [{ id: 'C1', name: 'Alex Test' }, { id: 'C2', name: 'Bo Demo' }, { id: 'C3', name: 'Cam Sample' }];
let seq = 0;
const tap = (crewId, shift, kind, at) => ({ id: 'K-' + (++seq), seq, shift_id: shift, kind, crew_id: crewId, at });
const typed = (crewId, shift, tin, tout) => ({ id: 'K-' + (++seq), seq, shift_id: shift, kind: 'typed', crew_id: crewId, time_in: tin, time_out: tout });
const NOW = '2026-12-08T22:00:00.000-09:00';   // Tuesday night
const byName = (b, name) => b.people.filter((p) => p.name === name)[0];

test('weeks start on Sunday; before 9 AM is still the night before', () => {
  assert.equal(H.weekOf('2026-12-08'), '2026-12-06');
  assert.equal(H.weekOf('2026-12-06'), '2026-12-06');
  assert.equal(H.weekOf('2026-12-12'), '2026-12-06');
  assert.equal(H.weekNow('2026-12-13T03:00:00.000-09:00'), '2026-12-06');   // Saturday night's crew at 3 AM Sunday: still the Saturday's week
  assert.equal(H.weekNow('2026-12-13T10:00:00.000-09:00'), '2026-12-13');
  assert.equal(H.weekWord('2026-12-06'), 'Week of 12/6 to 12/12');
  assert.equal(H.dayWord('2026-12-06'), 'Sun 12/6');
  assert.deepEqual(H.shiftIds('2026-12-06').slice(0, 3), ['night-2026-12-05', 'day-2026-12-06', 'night-2026-12-06']);
});

test('hours read as decimals, as payroll reads them', () => {
  assert.equal(H.hrs(495), '8.25');
  assert.equal(H.hrs(450), '7.5');
  assert.equal(H.hrs(480), '8');
  assert.equal(H.hrs(20), '0.33');
  assert.equal(H.hrs(null), '');
});

test('a night counts on its own date, all of it; days add up; over 8 in a day is marked', () => {
  const rows = [
    tap('C1', 'night-2026-12-07', 'start', '2026-12-07T19:00:00.000-09:00'), tap('C1', 'night-2026-12-07', 'end', '2026-12-08T04:15:00.000-09:00'),
    tap('C1', 'night-2026-12-09', 'start', '2026-12-09T20:00:00.000-09:00'), tap('C1', 'night-2026-12-09', 'end', '2026-12-10T03:30:00.000-09:00'),
  ];
  const b = H.build({ rows, crew, weekStart: '2026-12-06', now: '2026-12-12T12:00:00.000-09:00' });
  const a = byName(b, 'Alex Test');
  assert.deepEqual(a.days, [null, 555, null, 450, null, null, null]);   // Monday's night (9.25 h) and Wednesday's (7.5 h)
  assert.equal(a.total, 1005);
  assert.deepEqual(a.over_day, [false, true, false, false, false, false, false]);
  assert.equal(a.over_week, false);
  assert.deepEqual(b.day_totals, [0, 555, 0, 450, 0, 0, 0]);
});

test('a typed time wins over a tap (CrewClock.personShift)', () => {
  const rows = [
    tap('C2', 'night-2026-12-07', 'start', '2026-12-07T23:06:00.000-09:00'), typed('C2', 'night-2026-12-07', '2026-12-07T19:51', ''),
    tap('C2', 'night-2026-12-07', 'end', '2026-12-08T04:21:00.000-09:00'),
  ];
  const p = byName(H.build({ rows, crew, weekStart: '2026-12-06', now: NOW }), 'Bo Demo');
  assert.equal(p.total, 8 * 60 + 30);
  assert.equal(p.shifts[0].startHow, 'typed');
});

test('the week resets at midnight Saturday: a Saturday night is split there', () => {
  const rows = [
    tap('C1', 'night-2026-12-05', 'start', '2026-12-05T20:00:00.000-09:00'), tap('C1', 'night-2026-12-05', 'end', '2026-12-06T03:30:00.000-09:00'),
    tap('C2', 'night-2026-12-12', 'start', '2026-12-12T21:00:00.000-09:00'), tap('C2', 'night-2026-12-12', 'end', '2026-12-13T02:00:00.000-09:00'),
    typed('C3', 'night-2026-12-05', '2026-12-05T18:00', '2026-12-05T23:30'),   // ended before midnight: last week's alone
  ];
  const now = '2026-12-20T12:00:00.000-09:00';
  const last = H.build({ rows, crew, weekStart: '2026-11-29', now }), mid = H.build({ rows, crew, weekStart: '2026-12-06', now }), next = H.build({ rows, crew, weekStart: '2026-12-13', now });
  assert.equal(byName(last, 'Alex Test').days[6], 240);                 // 8 PM to midnight on Saturday 12/5
  assert.equal(byName(mid, 'Alex Test').days[0], 210);                  // midnight to 3:30 AM on Sunday 12/6
  assert.equal(byName(mid, 'Alex Test').shifts[0].split, true);
  assert.equal(byName(mid, 'Alex Test').shifts[0].minutes, 450);       // the whole shift is still told
  assert.equal(byName(mid, 'Bo Demo').days[6], 180);                    // 9 PM to midnight on Saturday 12/12
  assert.equal(byName(next, 'Bo Demo').days[0], 120);
  assert.equal(byName(mid, 'Cam Sample'), undefined);                   // nothing of it after midnight: not this week's
  assert.equal(byName(last, 'Cam Sample').days[6], 330);
});

test('still on the clock counts up to now; an old start with no end counts nothing and is marked', () => {
  const rows = [
    tap('C1', 'night-2026-12-08', 'start', '2026-12-08T19:00:00.000-09:00'),
    tap('C2', 'night-2026-12-06', 'start', '2026-12-06T19:00:00.000-09:00'),
    tap('C3', 'night-2026-12-07', 'end', '2026-12-08T03:00:00.000-09:00'),
  ];
  const b = H.build({ rows, crew, weekStart: '2026-12-06', now: NOW });
  const a = byName(b, 'Alex Test'), o = byName(b, 'Bo Demo'), c = byName(b, 'Cam Sample');
  assert.equal(a.open, true); assert.equal(a.days[2], 180); assert.equal(a.shifts[0].state, 'open');
  assert.equal(o.missing, 1); assert.equal(o.total, 0); assert.equal(o.shifts[0].state, 'noend');
  assert.equal(c.missing, 1); assert.equal(c.shifts[0].state, 'nostart');
});

test('over 40 in a week is marked; people sort A to Z; an unknown id keeps its row name', () => {
  const rows = [];
  for (let d = 6; d <= 10; d++) {
    const ymd = '2026-12-' + String(d).padStart(2, '0'), next = '2026-12-' + String(d + 1).padStart(2, '0');
    rows.push(typed('C3', 'night-' + ymd, ymd + 'T19:00', next + 'T04:00'));
  }
  rows.push(Object.assign(typed('X9', 'night-2026-12-07', '2026-12-07T20:00', '2026-12-08T01:00'), { name: 'Zed Former' }));
  const b = H.build({ rows, crew, weekStart: '2026-12-06', now: '2026-12-12T12:00:00.000-09:00' });
  assert.deepEqual(b.people.map((p) => p.name), ['Cam Sample', 'Zed Former']);
  assert.equal(byName(b, 'Cam Sample').total, 45 * 60);
  assert.equal(byName(b, 'Cam Sample').over_week, true);
});

test("an old server's list of nights: the week's shifts to ask for one by one", () => {
  const nights = [{ shift_id: 'night-2026-12-13', people: 2 }, { shift_id: 'night-2026-12-08', people: 3 }, { shift_id: 'night-2026-12-05', people: 3 }, { shift_id: 'night-2026-12-01', people: 1 }];
  assert.deepEqual(H.nightsInWeek(nights, '2026-12-06'), ['night-2026-12-08', 'night-2026-12-05']);
});
