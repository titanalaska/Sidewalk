// Route sheets to Trello (design 12/1/26), the phone's pure part (lib/trelloui.js): the Storm tab's Trello block rows, the
// Start storm reminder, and the words of the "Look at these" lines. The phone never sees a Trello id or the error table: a
// failed send's words come from the server on its TrelloSends row (`reason`).
//
// The world (worked on paper; the server's test/trelloshifts.test.js has the same one):
//   storm ST-9 starts 11/28 7:00 PM (seq 1), Night shift on 7:05 PM (seq 2).
//   Route R1 "N3" = site S1 "PAC" (one sidewalk zone Z1).
//   Log seq 3: Z1 cleared, night-2026-11-28, 11/28 11:00 PM.   Log seq 5: Z1 treated, day-2026-11-29, 11/29 10:30 AM.
//   Ended (seq 6, 11/29 3:00 PM): both shifts can be sent, newest first: Day of 11/29, then Night of 11/28.
const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../lib/trelloui.js');

const ST = 'ST-9';
const N28 = 'night-2026-11-28';
const D29 = 'day-2026-11-29';
const at = (d, hms) => '2026-11-' + d + 'T' + hms + '.000-09:00';

function L(seq, shift, atStr, over) {
  return Object.assign({ id: 'L-' + seq, seq, storm_id: ST, shift_id: shift, site_id: 'S1', zone_id: 'Z1', state: 'cleared',
    note: '', by_key: 'C01', by_name: 'Alex Test', at: atStr, off_route: false, undoes: null }, over || {});
}
function world(over) {
  return Object.assign({
    storm_id: ST,
    storms: [
      { seq: 1, kind: 'start', storm_id: ST, at: at('28', '19:00:00') },
      { seq: 2, kind: 'night_on', storm_id: ST, at: at('28', '19:05:00') },
    ],
    routes: [{ id: 'R1', name: 'N3', site_ids: ['S1'], archived: false }],
    sites: [{ id: 'S1', name: 'PAC', archived: false }],
    zones: [{ id: 'Z1', site_id: 'S1', type: 'sidewalk', name: 'Front walk', archived: false }],
    crew: [], visits: [], posts: [], moves: [], trucks: [], clock: [],
    log: [L(3, N28, at('28', '23:00:00')), L(5, D29, at('29', '10:30:00'), { state: 'treated' })],
  }, over || {});
}
const ended = (o) => Object.assign(o, { storms: o.storms.concat([{ seq: 6, kind: 'end', storm_id: ST, at: at('29', '15:00:00') }]) });
// A TrelloSends row as the poll hands it to an admin phone (PUBLIC_TRELLO_FIELDS: no card, attachment or comment id).
function TS(seq, shift, status, atStr, over) {
  return Object.assign({ id: 'TS-' + seq, seq, storm_id: ST, shift_id: shift, send_id: 'send-' + seq, status, at: atStr, by_name: 'Ben Aumavae',
    card_name: '', file_name: '', why: '', reason: '', updated: false, log_seq: 5, visit_seq: 0, truck_seq: 0, post_at: '' }, over || {});
}
const NOW = at('29', '16:00:00');
const pick = (rows) => rows.map((r) => [r.shift_id, r.label, r.state, r.at, r.by_name, r.reason]);

test('rows: nothing sent = Not sent for every shift that can be sent, newest first', () => {
  assert.deepEqual(pick(U.rows(ended(world()), [], NOW)),
    [[D29, 'Day of 11/29', 'not_sent', '', '', ''], [N28, 'Night of 11/28', 'not_sent', '', '', '']]);
});

test('rows: an open storm offers only the shifts that are over (the shared sendableShifts)', () => {
  // 11/29 10:00 AM: a tap now files under day-2026-11-29, so only Night of 11/28 is over.
  assert.deepEqual(pick(U.rows(world(), [], at('29', '10:00:00'))), [[N28, 'Night of 11/28', 'not_sent', '', '', '']]);
});

test('rows: a send still inside the 6-minute hold reads Sending; at 6 minutes it no longer holds (ruling T1)', () => {
  // 15:54:01 is 5 min 59 s before 16:00:00: sending. 15:54:00 is exactly 6 min: the server lets a new send go, so the phone
  // offers it again (no sent row = not_sent).
  const live = [TS(1, N28, 'sending', at('29', '15:54:01'))];
  assert.deepEqual(pick(U.rows(ended(world()), live, NOW))[1], [N28, 'Night of 11/28', 'sending', at('29', '15:54:01'), 'Ben Aumavae', '']);
  const stale = [TS(1, N28, 'sending', at('29', '15:54:00'))];
  assert.equal(U.rows(ended(world()), stale, NOW)[1].state, 'not_sent');
});

test('rows: sent and nothing newer than its marks = Sent, with the time and who', () => {
  // The sent row marks log_seq 5. Night 11/28's only Log row is seq 3; no Visits, Trucks or Post: not changed.
  const t = [TS(1, N28, 'sending', at('29', '15:00:00')), TS(2, N28, 'sent', at('29', '15:01:00'))];
  assert.deepEqual(pick(U.rows(ended(world()), t, NOW))[1], [N28, 'Night of 11/28', 'sent', at('29', '15:01:00'), 'Ben Aumavae', '']);
});

test('rows: a Log row of that shift past the marks = Changed since sent; another shift\'s does not change it', () => {
  const t = [TS(2, N28, 'sent', at('29', '15:01:00'))];
  // Log seq 7: a late fix at PAC filed under night 11/28 (seq 7 > mark 5): changed.
  const fixed = ended(world());
  fixed.log = fixed.log.concat([L(7, N28, at('29', '15:30:00'), { state: 'treated' })]);
  assert.equal(U.rows(fixed, t, NOW)[1].state, 'changed');
  // Log seq 7 filed under day 11/29 instead: night 11/28 is as it was sent.
  const other = ended(world());
  other.log = other.log.concat([L(7, D29, at('29', '15:30:00'), { state: 'treated' })]);
  assert.equal(U.rows(other, t, NOW)[1].state, 'sent');
});

test('rows: failed with nothing sent = failed, with the server\'s words; after a sent row it reads Sent or Changed', () => {
  const words = "Trello isn't set up yet (Matt's step).";
  const failed = [TS(1, N28, 'sending', at('29', '15:00:00')), TS(2, N28, 'failed', at('29', '15:00:05'), { why: 'not_set_up', reason: words })];
  assert.deepEqual(pick(U.rows(ended(world()), failed, NOW))[1], [N28, 'Night of 11/28', 'failed', at('29', '15:00:05'), 'Ben Aumavae', words]);
  // Sent at 15:01, then an update that failed at 15:40 (a fix came in at seq 7): the shift reads Changed since sent, never
  // "Not sent" (the first sheets are on the card).
  const o = ended(world());
  o.log = o.log.concat([L(7, N28, at('29', '15:30:00'))]);
  const later = [TS(2, N28, 'sent', at('29', '15:01:00')), TS(3, N28, 'failed', at('29', '15:40:00'), { why: 'trello_down', reason: 'x' })];
  assert.deepEqual(pick(U.rows(o, later, NOW))[1], [N28, 'Night of 11/28', 'changed', at('29', '15:01:00'), 'Ben Aumavae', '']);
});

test('rows: another storm\'s or another shift\'s rows never count', () => {
  const t = [TS(1, N28, 'sent', at('29', '15:01:00'), { storm_id: 'ST-8' }), TS(2, D29, 'sent', at('29', '15:02:00'))];
  const r = U.rows(ended(world()), t, NOW);
  assert.deepEqual(r.map((x) => [x.shift_id, x.state]), [[D29, 'sent'], [N28, 'not_sent']]);
});

test('reminderShift: the newest shift not on Trello, changed since sent, or failed; none when all are sent or one is sending', () => {
  const o = () => ended(world());
  const sentBoth = [TS(1, N28, 'sent', at('29', '15:01:00')), TS(2, D29, 'sent', at('29', '15:02:00'))];
  assert.equal(U.reminderShift(o(), sentBoth, NOW), null);
  // Night sent, Day not: the Day (the newest) is the one to send.
  assert.deepEqual(U.reminderShift(o(), [TS(1, N28, 'sent', at('29', '15:01:00'))], NOW), { shift_id: D29, label: 'Day of 11/29', state: 'not_sent' });
  // Day sent, Night changed since (Log seq 7 > mark 5): the Night.
  const ch = o(); ch.log = ch.log.concat([L(7, N28, at('29', '15:30:00'))]);
  assert.deepEqual(U.reminderShift(ch, sentBoth, NOW), { shift_id: N28, label: 'Night of 11/28', state: 'changed' });
  // Day failed: it is not on Trello.
  const f = [TS(1, N28, 'sent', at('29', '15:01:00')), TS(2, D29, 'failed', at('29', '15:02:00'), { why: 'trello_down' })];
  assert.deepEqual(U.reminderShift(o(), f, NOW), { shift_id: D29, label: 'Day of 11/29', state: 'failed' });
  // Day still sending (2 minutes old), Night sent: nothing to remind.
  assert.equal(U.reminderShift(o(), [TS(1, N28, 'sent', at('29', '15:01:00')), TS(2, D29, 'sending', at('29', '15:58:00'))], NOW), null);
});

test('reminderText: not on Trello / changed since sent', () => {
  assert.equal(U.reminderText({ label: 'Night of 11/28', state: 'not_sent' }), "Night of 11/28 sheets aren't on Trello yet. Send them first?");
  assert.equal(U.reminderText({ label: 'Night of 11/28', state: 'failed' }), "Night of 11/28 sheets aren't on Trello yet. Send them first?");
  assert.equal(U.reminderText({ label: 'Day of 11/29', state: 'changed' }), 'Day of 11/29 sheets changed since they were sent. Send the update first?');
});

test('stateWords: one per state; the name and the server\'s words kept apart from the fixed words', () => {
  assert.deepEqual(U.stateWords({ state: 'not_sent' }), { text: 'Not sent', name: '', reason: '' });
  assert.deepEqual(U.stateWords({ state: 'sending' }), { text: 'Sending…', name: '', reason: '' });
  // 15:01 = 3:01 PM (CrewRouteSheet.clock reads the string, never the phone's zone).
  assert.deepEqual(U.stateWords({ state: 'sent', at: at('29', '15:01:00'), by_name: 'Ben Aumavae' }), { text: 'Sent 3:01 PM by', name: 'Ben Aumavae', reason: '' });
  assert.deepEqual(U.stateWords({ state: 'changed', at: at('29', '15:01:00'), by_name: 'Ben Aumavae' }), { text: 'Changed since sent', name: '', reason: '' });
  assert.deepEqual(U.stateWords({ state: 'failed', reason: 'Trello didn\'t answer. Try again in a minute.' }),
    { text: 'Not sent:', name: '', reason: "Trello didn't answer. Try again in a minute." });
});

test('lineParts / lineText: one per kind, the design\'s words; an unknown kind (a newer server) gives nothing', () => {
  const l = (kind, over) => Object.assign({ kind, route: 'Night Route 3', site_id: 'S1', site: 'ANMC', machine: '' }, over || {});
  const cases = [
    [l('no_crew', { site_id: '', site: '' }), 'Night Route 3: no crew on the Post'],
    [l('no_out'), 'ANMC: Done, no Out time'],
    [l('no_in'), 'ANMC: no In time'],
    [l('shoveled', { site: 'Tudor Transit' }), 'Tudor Transit: Shoveled not answered'],
    [l('materials', { site: 'PAC' }), 'PAC: ice melt and sand left blank (type 0 if none)'],
    [l('depth', { site: 'PAC' }), 'PAC: snow depth not entered'],
    [l('machine_minutes', { site: '3600 MLK', machine: 'Bobcat BC5' }), '3600 MLK: Bobcat BC5, no minutes'],
    [l('machine_operator', { site: '3600 MLK', machine: 'Bobcat BC5' }), '3600 MLK: Bobcat BC5, no operator'],
  ];
  cases.forEach(([line, text]) => assert.equal(U.lineText(line), text, line.kind));
  // The name and the machine are what a person typed (data-no-es); only `words` gets Spanish.
  assert.deepEqual(U.lineParts(l('machine_minutes', { site: '3600 MLK', machine: 'Bobcat BC5' })), { name: '3600 MLK', machine: 'Bobcat BC5', words: 'no minutes' });
  assert.deepEqual(U.lineParts(l('no_crew', { site: '' })), { name: 'Night Route 3', machine: '', words: 'no crew on the Post' });
  assert.equal(U.lineParts(l('frost_heave')), null);
  assert.equal(U.lineText(l('frost_heave')), '');
});

test('newSendId: one the server takes (8-64 letters, digits, dashes), never the same twice', () => {
  const a = U.newSendId(), b = U.newSendId();
  assert.match(a, /^[A-Za-z0-9-]{8,64}$/);
  assert.match(b, /^[A-Za-z0-9-]{8,64}$/);
  assert.notEqual(a, b);
});

test('sendLabel: Send updated sheets for a changed shift, else Send to Trello', () => {
  assert.equal(U.sendLabel('changed'), 'Send updated sheets');
  assert.equal(U.sendLabel('not_sent'), 'Send to Trello');
  assert.equal(U.sendLabel('failed'), 'Send to Trello');
});
