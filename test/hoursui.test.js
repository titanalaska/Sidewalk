// lib/hoursui.js (SnowHours): the Hours page's and Add people...'s words, pure. Worked on paper. Wall stamps (read_at) are read
// from their own fields; signin_ends is a real instant, so every "now" and every end below is built in LOCAL time.
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../lib/hoursui.js');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const P = (o) => Object.assign({ crew_id: 'C01', name: 'Casey Lyman', linked: true, h2b: true, minutes: 0, on_clock_since: null, missing_names: [] }, o);
const reply = (o) => Object.assign({ ok: true, week: '2026-12-06', week_end: '2026-12-12', read_at: '2026-12-08T16:03', stale: false, signin_ends: null, people: [], unlinked: [] }, o);
const names = (a) => a.map((p) => p.name);

test('hoursText: 869 min = 14.48 h, rounds to tenths = 14.5 h; 0, 60, 2400', () => {
  // 869 / 6 = 144.83 -> round 145 -> 14.5
  assert.equal(H.hoursText(869), '14.5 h');
  assert.equal(H.hoursText(0), '0 h');          // 0 / 6 = 0 -> 0
  assert.equal(H.hoursText(60), '1 h');         // 10 -> 1
  assert.equal(H.hoursText(2400), '40 h');      // 400 -> 40
  assert.equal(H.hoursText(1919), '32 h');      // 319.83 -> 320 -> 32
  assert.equal(H.hoursText(2), '0 h');          // 0.33 -> 0
  assert.equal(H.hoursText(3), '0.1 h');        // 0.5 -> 1 (Math.round) -> 0.1
});

test('groups: 1919 is under, 1920 is not; a non-H2B at 1000 and an unlinked card are not under', () => {
  const r = reply({ people: [
    P({ crew_id: 'C1', name: 'Ann A', minutes: 1919 }),
    P({ crew_id: 'C2', name: 'Bea B', minutes: 1920 }),
    P({ crew_id: 'C3', name: 'Cal C', minutes: 1000, h2b: false }),
    P({ crew_id: 'C4', name: 'Dee D', minutes: 0, linked: false, h2b: false }),
  ] });
  const g = H.groups(r);
  assert.deepEqual(names(g.under), ['Ann A']);
  assert.deepEqual(names(g.everyone), ['Cal C', 'Bea B']);   // fewest first: 1000 then 1920
  assert.deepEqual(names(g.unlinkedCards), ['Dee D']);
});

test('groups: fewest minutes first, ties A-Z, in every group', () => {
  const r = reply({ people: [
    P({ name: 'Zed Z', minutes: 500 }), P({ name: 'Amy A', minutes: 500 }), P({ name: 'Mo M', minutes: 100 }),
    P({ name: 'Yan Y', minutes: 3000, h2b: false }), P({ name: 'Bob B', minutes: 3000, h2b: false }), P({ name: 'Cy C', minutes: 2000 }),
    P({ name: 'Wes W', linked: false, h2b: false }), P({ name: 'Ada A', linked: false, h2b: false }),
  ] });
  const g = H.groups(r);
  assert.deepEqual(names(g.under), ['Mo M', 'Amy A', 'Zed Z']);
  assert.deepEqual(names(g.everyone), ['Cy C', 'Bob B', 'Yan Y']);
  assert.deepEqual(names(g.unlinkedCards), ['Ada A', 'Wes W']);
});

test('weekLabel: Sunday 2026-12-06 -> Sun 12/6 - Sat 12/12; a week across a month and a year', () => {
  assert.equal(H.weekLabel('2026-12-06'), 'Sun 12/6 - Sat 12/12');
  assert.equal(H.weekLabel('2026-12-27'), 'Sun 12/27 - Sat 1/2');   // +6 days from 12/27 = 1/2/2027
});

test('headLine: read, stale (amber), none (amber)', () => {
  const now = new Date(2026, 11, 8, 17, 0);
  assert.deepEqual(H.headLine(reply(), now), { text: 'From BuilderTrend, read Tue 12/8 4:03 PM', amber: false });
  assert.deepEqual(H.headLine(reply({ stale: true }), now), {
    text: 'Not read since Tue 12/8 4:03 PM. The 6 AM and 4 PM reads need the laptop on and signed in to BT and Shovel Command.', amber: true });
  assert.deepEqual(H.headLine(reply({ read_at: null }), now), { text: 'No BuilderTrend read yet this week.', amber: true });
  // a stale flag with no read is still "no read" (R4); midnight and noon read 12
  assert.deepEqual(H.headLine(reply({ read_at: null, stale: true }), now), { text: 'No BuilderTrend read yet this week.', amber: true });
  assert.equal(H.headLine(reply({ read_at: '2026-12-08T00:07' }), now).text, 'From BuilderTrend, read Tue 12/8 12:07 AM');
  assert.equal(H.headLine(reply({ read_at: '2026-12-09T12:00' }), now).text, 'From BuilderTrend, read Wed 12/9 12:00 PM');
});

test('signinLine: 6 days out none, 5 days out the warning, past the end it says ended, null is empty', () => {
  const ends = new Date(2027, 0, 20, 12, 0).toISOString();   // 1/20/2027 noon local
  const r = reply({ signin_ends: ends });
  assert.equal(H.signinLine(r, new Date(2027, 0, 14, 12, 0)), '');   // 6 days before
  assert.equal(H.signinLine(r, new Date(2027, 0, 15, 11, 59)), '');   // 5 days and a minute out: still none
  assert.equal(H.signinLine(r, new Date(2027, 0, 15, 12, 0)), "The laptop's sign-in ends 1/20: sign in again on the laptop before then.");   // exactly 5 days
  assert.equal(H.signinLine(r, new Date(2027, 0, 20, 11, 59)), "The laptop's sign-in ends 1/20: sign in again on the laptop before then.");
  assert.equal(H.signinLine(r, new Date(2027, 0, 20, 12, 0)), "The laptop's sign-in ended 1/20: sign in again on the laptop.");   // R13: at the instant
  assert.equal(H.signinLine(r, new Date(2027, 0, 25, 9, 0)), "The laptop's sign-in ended 1/20: sign in again on the laptop.");
  assert.equal(H.signinLine(reply(), new Date(2027, 0, 25)), '');
});

test('scaleOf: at least 2880 (48 h), else the week\'s top minutes', () => {
  assert.equal(H.scaleOf([]), 2880);
  assert.equal(H.scaleOf([P({ minutes: 100 })]), 2880);
  assert.equal(H.scaleOf([P({ minutes: 2880 })]), 2880);
  assert.equal(H.scaleOf([P({ minutes: 100 }), P({ minutes: 3100 })]), 3100);
});

test('rowHtml: 40+ at 2400, not at 2399; H2B tag; on the clock; marks at 32 and 40 h', () => {
  assert.doesNotMatch(H.rowHtml(P({ minutes: 2399 }), 2880, esc), /40\+/);
  assert.match(H.rowHtml(P({ minutes: 2400 }), 2880, esc), /40\+/);
  const h = H.rowHtml(P({ minutes: 869 }), 2880, esc);
  assert.match(h, />H2B</);
  assert.match(h, />14\.5 h</);
  assert.doesNotMatch(h, /on the clock/);
  assert.match(H.rowHtml(P({ on_clock_since: '2026-12-08T15:00' }), 2880, esc), />on the clock</);
  assert.doesNotMatch(H.rowHtml(P({ h2b: false }), 2880, esc), />H2B</);
  // marks: 1920 / 2880 = 66.67%, 2400 / 2880 = 83.33%; fill 869 / 2880 = 30.17%
  assert.match(h, /left:66\.67%/);
  assert.match(h, /left:83\.33%/);
  assert.match(h, /width:30\.17%/);
  // a bar never passes the track
  assert.match(H.rowHtml(P({ minutes: 5000 }), 3000, esc), /width:100%/);
});

test('rowHtml: the name is in a data-no-es span, escaped, and nowhere else', () => {
  const h = H.rowHtml(P({ name: 'Casey <Lyman>' }), 2880, esc);
  assert.match(h, /<span data-no-es>Casey &lt;Lyman&gt;<\/span>/);
  assert.equal(h.split('Casey').length - 1, 1);                       // once
  const outside = h.replace(/<span data-no-es>[^<]*<\/span>/g, '');
  assert.doesNotMatch(outside, /Casey|Lyman/);
});

test('addLine: H2B, hours and 40+ for a linked person; empty when not linked', () => {
  assert.equal(H.addLine(P({ minutes: 869 })), 'H2B · 14.5 h');
  assert.equal(H.addLine(P({ minutes: 2400 })), 'H2B · 40 h · 40+');
  assert.equal(H.addLine(P({ minutes: 2399, h2b: false })), '40 h');   // 399.83 -> 400 -> 40 h, but under 2400 min: no 40+
  assert.equal(H.addLine(P({ minutes: 2399 })), 'H2B · 40 h');
  assert.equal(H.addLine(P({ linked: false, minutes: 900 })), '');
});

test('Spanish: each whole line the module builds reads Spanish (tú), weekdays and times kept', () => {
  const Es = require('../lib/es.js'), t = Es.translateString;
  assert.equal(t('From BuilderTrend, read Tue 12/8 4:03 PM'), 'De BuilderTrend, leído el mar 12/8 a las 4:03 PM');
  assert.equal(t('From BuilderTrend, read Wed 12/9 1:05 AM'), 'De BuilderTrend, leído el mié 12/9 a la 1:05 AM');
  assert.equal(t('Sun 12/6 - Sat 12/12'), 'dom 12/6 - sáb 12/12');
  assert.equal(t('No BuilderTrend read yet this week.'), 'Aún no hay lectura de BuilderTrend esta semana.');
  assert.equal(t('on the clock'), 'en turno');
  assert.equal(t("The laptop's sign-in ended 1/20: sign in again on the laptop."), 'El inicio de sesión de la laptop terminó el 1/20: vuelve a iniciar sesión en la laptop.');
  assert.match(t('Not read since Tue 12/8 4:03 PM. The 6 AM and 4 PM reads need the laptop on and signed in to BT and Shovel Command.'), /^Sin leer desde el mar 12\/8 a las 4:03 PM\. /);
});

// Task 8 (Add people...): asOfLine, the line over the list. Worked on paper: read_at '2026-12-08T16:03' -> Tue (12/8/2026 is a Tuesday:
// 12/6 is a Sunday), 16:03 -> 4:03 PM, so "BT hours as of Tue 4:03 PM" (no date: it is this week's read). Amber is the reply's stale flag.
test('asOfLine: weekday + time from the stamp, amber when stale, the no-read words when read_at is null', () => {
  assert.deepEqual(H.asOfLine(reply()), { text: 'BT hours as of Tue 4:03 PM', amber: false });
  assert.deepEqual(H.asOfLine(reply({ stale: true })), { text: 'BT hours as of Tue 4:03 PM', amber: true });
  assert.deepEqual(H.asOfLine(reply({ read_at: null })), { text: 'No BuilderTrend read yet this week.', amber: true });
  assert.deepEqual(H.asOfLine(reply({ read_at: null, stale: false })), { text: 'No BuilderTrend read yet this week.', amber: true });
  assert.equal(H.asOfLine(reply({ read_at: '2026-12-09T00:07' })).text, 'BT hours as of Wed 12:07 AM');   // midnight reads 12, the day comes from the stamp
  assert.equal(H.asOfLine(reply({ read_at: '2026-12-12T12:00' })).text, 'BT hours as of Sat 12:00 PM');   // noon reads 12 PM; 12/12 is a Saturday
  assert.deepEqual(H.asOfLine(null), { text: 'No BuilderTrend read yet this week.', amber: true });
});
test('asOfLine: Spanish (tú draft), the weekday and time kept', () => {
  const t = require('../lib/es.js').translateString;
  assert.equal(t('BT hours as of Tue 4:03 PM'), 'Horas de BT al mar a las 4:03 PM');
  assert.equal(t('BT hours as of Wed 1:05 AM'), 'Horas de BT al mié a la 1:05 AM');
});
