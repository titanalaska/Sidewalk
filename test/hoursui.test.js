// lib/hoursui.js (SnowHours): the Hours page's and Add people...'s words, pure. Worked on paper. Wall stamps (read_at) are read
// from their own fields; signin_ends is a real instant, so every "now" and every end below is built in LOCAL time.
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../lib/hoursui.js');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const P = (o) => Object.assign({ crew_id: 'C01', name: 'Casey Lyman', linked: true, h2b: true, minutes: 0, on_clock_since: null, missing_names: [] }, o);
const reply = (o) => Object.assign({ ok: true, week: '2026-12-06', week_end: '2026-12-12', read_at: '2026-12-08T16:03', stale: false, signin_ends: null, people: [], unlinked: [] }, o);
const names = (a) => a.map((p) => p.name);

test('hoursText: 869 min = 14.48 h, CUT DOWN to the tenth = 14.4 h (never rounded up); always one decimal: 0.0, 1.0, 40.0', () => {
  // 869 / 6 = 144.83 -> floor 144 -> 14.4 (the rounded rule read 14.5)
  assert.equal(H.hoursText(869), '14.4 h');
  assert.equal(H.hoursText(0), '0.0 h');        // 0 / 6 = 0 -> 0 -> "0.0"
  assert.equal(H.hoursText(60), '1.0 h');       // 10 -> 1 -> "1.0"
  assert.equal(H.hoursText(1320), '22.0 h');    // 1320 / 6 = 220 -> 22 -> "22.0" (the design's own example)
  assert.equal(H.hoursText(2400), '40.0 h');    // 400 -> 40 -> "40.0"
  assert.equal(H.hoursText(1919), '31.9 h');    // 319.83 -> floor 319 -> 31.9: one minute short of the 32 h line never reads 32.0
  assert.equal(H.hoursText(2), '0.0 h');        // 0.33 -> 0
  assert.equal(H.hoursText(3), '0.0 h');        // 0.5 -> floor 0 -> 0.0 (the rounded rule read 0.1)
  assert.equal(H.hoursText(6), '0.1 h');        // 1 -> 0.1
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
  // a week before this one (the third argument): "yet" makes no sense there
  assert.deepEqual(H.headLine(reply({ read_at: null }), now, true), { text: 'No BuilderTrend read for this week.', amber: true });
  assert.deepEqual(H.headLine(reply({ read_at: null, stale: true }), now, true), { text: 'No BuilderTrend read for this week.', amber: true });
  assert.equal(H.headLine(reply(), now, true).text, 'From BuilderTrend, read Tue 12/8 4:03 PM');   // a week with a read says the same as ever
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
  assert.match(h, />14\.4 h</);   // 869 / 6 = 144.83 -> floor 144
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
  assert.equal(H.addLine(P({ minutes: 869 })), 'H2B · 14.4 h');   // 869 / 6 = 144.83 -> floor 144
  assert.equal(H.addLine(P({ minutes: 2400 })), 'H2B · 40.0 h · 40+');
  assert.equal(H.addLine(P({ minutes: 2399, h2b: false })), '39.9 h');   // 399.83 -> floor 399 -> 39.9 h, under 2400 min: no 40+ (it no longer reads 40.0)
  assert.equal(H.addLine(P({ minutes: 2399 })), 'H2B · 39.9 h');
  assert.equal(H.addLine(P({ linked: false, minutes: 900 })), '');
});

test('Spanish: each whole line the module builds reads Spanish (tú), weekdays and times kept', () => {
  const Es = require('../lib/es.js'), t = Es.translateString;
  assert.equal(t('From BuilderTrend, read Tue 12/8 4:03 PM'), 'De BuilderTrend, leído el mar 12/8 a las 4:03 PM');
  assert.equal(t('From BuilderTrend, read Wed 12/9 1:05 AM'), 'De BuilderTrend, leído el mié 12/9 a la 1:05 AM');
  assert.equal(t('Sun 12/6 - Sat 12/12'), 'dom 12/6 - sáb 12/12');
  assert.equal(t('No BuilderTrend read yet this week.'), 'Aún no hay lectura de BuilderTrend esta semana.');
  assert.equal(t('No BuilderTrend read for this week.'), 'No hay lectura de BuilderTrend para esta semana.');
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

// ---------- Task 13: the season view ----------
// Task 12's season world (made-up names), "now" Tue 12/22/2026: finished weeks Sun 11/29, 12/6, 12/13 (3 weeks, 12/13 + 6 = Sat 12/19);
// one week was last read before it ended (early 1); read_at 12/21 6:00 AM (12/21/2026 is a Monday: 12/6 is a Sunday, +15 days).
//   Cris Crew  H2B      4800 min over 3 weeks, under 32 in 2 of them: avg 4800 / 3 = 1600 min = 26.7 h (1600 / 6 = 266.7 -> 267); season 4800 / 6 = 800 -> 80 h
//   Lee Lead   not H2B  6400 min over 3 weeks: avg 6400 / 3 = 2133.3 min = 35.6 h (2133.3 / 6 = 355.6 -> 356); season 6400 / 6 = 1066.7 -> floor 1066 = 106.6 h (the season total is cut down; the AVERAGE keeps the nearest tenth)
//   Pat Plain  not H2B   600 min over 1 week:  avg 600 min = 10 h
const SP = (o) => Object.assign({ crew_id: 'C1', name: 'Cris Crew', linked: true, h2b: false, minutes: 0, weeks: 3, under32: null }, o);
const CRIS = SP({ crew_id: 'C03', name: 'Cris Crew', h2b: true, minutes: 4800, weeks: 3, under32: 2 });
const LEE = SP({ crew_id: 'C02', name: 'Lee Lead', minutes: 6400, weeks: 3 });
const PAT = SP({ crew_id: 'C07', name: 'Pat Plain', minutes: 600, weeks: 1 });
const sreply = (o) => Object.assign({ ok: true, season: '2026-27', first_week: '2026-11-29', last_week: '2026-12-13', weeks: 3, gaps: 0, early: 1,
  read_at: '2026-12-21T06:00', people: [CRIS, LEE, PAT] }, o);

test('seasonGroups: H2B and the others apart, lowest average first (600 / 1 = 600 min before 6400 / 3 = 2133), unlinked cards A-Z', () => {
  const g = H.seasonGroups(sreply({ people: [LEE, CRIS, PAT, SP({ name: 'Zed Z', linked: false }), SP({ name: 'Ann A', linked: false })] }));
  assert.deepEqual(names(g.h2b), ['Cris Crew']);
  assert.deepEqual(names(g.others), ['Pat Plain', 'Lee Lead']);
  assert.deepEqual(names(g.unlinkedCards), ['Ann A', 'Zed Z']);
});

test('seasonGroups: the order is by average, not by total; weeks 0 goes last; ties A-Z', () => {
  // Big B 3000 over 1 week = 3000 per week; Small S 4000 over 4 weeks = 1000 per week: by total Big B is first, by average Small S is.
  // Bob and Amy both 1000 / 1 = 1000: A-Z. Nil N has weeks 0 (minutes 0): last, though 0 is the lowest number.
  const g = H.seasonGroups(sreply({ people: [
    SP({ name: 'Nil N', minutes: 0, weeks: 0 }), SP({ name: 'Big B', minutes: 3000, weeks: 1 }), SP({ name: 'Small S', minutes: 4000, weeks: 4 }),
    SP({ name: 'Bob B', minutes: 1000, weeks: 1 }), SP({ name: 'Amy A', minutes: 1000, weeks: 1 }) ] }));
  assert.deepEqual(names(g.others), ['Amy A', 'Bob B', 'Small S', 'Big B', 'Nil N']);
});

test('seasonRowHtml: Cris reads avg 26.7 h, under 32: 2 of 3 weeks, season 80 h; Lee has no under 32', () => {
  const c = H.seasonRowHtml(CRIS, esc);
  assert.match(c, />H2B</);
  assert.match(c, />avg 26\.7 h</);
  assert.match(c, />under 32: 2 of 3 weeks</);
  assert.match(c, />season 80\.0 h</);
  const l = H.seasonRowHtml(LEE, esc);
  assert.match(l, />avg 35\.6 h</);
  assert.match(l, />season 106\.6 h</);   // 6400 / 6 = 1066.67 -> floor 1066; avg 35.6 stays rounded (355.56 -> 356)
  assert.doesNotMatch(l, /under 32/);
  assert.doesNotMatch(l, />H2B</);
});

test('seasonRowHtml: "of 1 week" for one week; weeks 0 reads avg —', () => {
  assert.match(H.seasonRowHtml(SP({ h2b: true, minutes: 1000, weeks: 1, under32: 1 }), esc), />under 32: 1 of 1 week</);
  const n = H.seasonRowHtml(SP({ minutes: 0, weeks: 0 }), esc);
  assert.match(n, />avg —</);
  assert.match(n, />season 0\.0 h</);
});

test('seasonRowHtml: the average is rounded once: 1331 min over 4 weeks = 332.75 per week = 55.458 tenths -> 55 = 5.5 h (rounding 333 first would say 5.6 h)', () => {
  assert.match(H.seasonRowHtml(SP({ minutes: 1331, weeks: 4 }), esc), />avg 5\.5 h</);
});

test('seasonRowHtml: the name is in a data-no-es span, escaped, and nowhere else', () => {
  const h = H.seasonRowHtml(SP({ name: 'Cris <Crew>' }), esc);
  assert.match(h, /<span data-no-es>Cris &lt;Crew&gt;<\/span>/);
  assert.doesNotMatch(h.replace(/<span data-no-es>[^<]*<\/span>/g, ''), /Cris|Crew/);
});

test('seasonHead: the lines word for word: finished weeks, the read, 1 early, 2 gaps', () => {
  assert.deepEqual(H.seasonHead(sreply({ gaps: 2 })), [
    'Season 2026-27: finished weeks Sun 11/29 - Sat 12/19 (3 weeks). This week so far is on the week view.',
    'From BuilderTrend, read Mon 12/21 6:00 AM',
    '1 week was last read before it ended, so its hours may be short.',
    '2 weeks have no BT read and are left out.']);
});

test('seasonHead: plural early, singular gap, one finished week, no read: no read line', () => {
  assert.deepEqual(H.seasonHead(sreply({ early: 2, gaps: 1, weeks: 1, first_week: '2026-12-13', last_week: '2026-12-13', read_at: null })), [
    'Season 2026-27: finished weeks Sun 12/13 - Sat 12/19 (1 week). This week so far is on the week view.',
    '2 weeks were last read before they ended, so their hours may be short.',
    '1 week has no BT read and is left out.']);
});

test('seasonHead: no finished week yet; nothing early and no gap adds no line', () => {
  assert.deepEqual(H.seasonHead({ ok: true, season: '2026-27', first_week: null, last_week: null, weeks: 0, gaps: 0, early: 0, read_at: null, people: [] }),
    ['Season 2026-27: no finished week yet.']);
  assert.deepEqual(H.seasonHead(sreply({ early: 0 })).length, 2);
});

test('SCOPE_LINE: the Hours page says it counts open jobs only (Matt 12/10/26), in English and in Spanish', () => {
  assert.equal(H.SCOPE_LINE, 'Counts BuilderTrend shifts on open jobs only.');
  const t = require('../lib/es.js').translateString;
  assert.equal(t(H.SCOPE_LINE), 'Cuenta solo los turnos de BuilderTrend en trabajos abiertos.');
});

// Review fix #10 (ruling): the hours words are cut DOWN to the tenth, never rounded up, so a number never reads past a line the person has not reached.
// Worked on paper (minutes / 6 = tenths of an hour, then floor):
//   1,917 / 6 = 319.5 -> 319 -> 31.9 h     1,919 / 6 = 319.83 -> 319 -> 31.9 h     1,920 / 6 = 320 -> 32.0 h (the 32 h line, reached)
//   2,399 / 6 = 399.83 -> 399 -> 39.9 h    2,400 / 6 = 400 -> 40.0 h (the 40 h line, reached)
//   870 / 6 = 145 -> 14.5 h    1,900 / 6 = 316.67 -> 316 -> 31.6 h    2,500 / 6 = 416.67 -> 416 -> 41.6 h
test('hoursText cuts down to the tenth: 1917 and 1919 read 31.9, 1920 reads 32.0, 2399 reads 39.9, 2400 reads 40.0', () => {
  const cases = [[1917, '31.9 h'], [1919, '31.9 h'], [1920, '32.0 h'], [2399, '39.9 h'], [2400, '40.0 h'], [870, '14.5 h'], [1900, '31.6 h'], [2500, '41.6 h']];
  for (const [m, want] of cases) assert.equal(H.hoursText(m), want, String(m));
});

// The season page's weekly average is a mean and is never compared with a line, so it keeps the nearest tenth: 2,133.33 min = 355.56 tenths -> 356 -> 35.6 h
// (cut down it would read 35.5).
test('avgText rounds to the nearest tenth (a mean): 2133.33 min reads 35.6, hoursText of the same reads 35.5', () => {
  assert.equal(H.avgText(6400 / 3), '35.6 h');
  assert.equal(H.hoursText(6400 / 3), '35.5 h');
});

// Review fix #12: a week with no BuilderTrend read (read_at null) shows no numbers: one plain A-Z list, nobody under 32, no bar, no hours, no 40+.
// Worked on paper: Zed 600 (H2B), Amy 1900 (H2B, would be "under 32" with a read), Cal 2500 (not H2B, would be 40+), Eli unlinked.
//   With a read: under = [Zed 600, Amy 1900] (fewest minutes first), everyone = [Cal].  With NO read: under = [], everyone = [Amy, Cal, Zed] (A-Z), Eli in unlinkedCards.
test('groups: a reply with no read puts the linked people in one A-Z list, nobody under 32; the same people with a read group as before', () => {
  const people = [P({ crew_id: 'C1', name: 'Zed Test', minutes: 600 }), P({ crew_id: 'C2', name: 'Amy Test', minutes: 1900 }),
    P({ crew_id: 'C3', name: 'Cal Test', minutes: 2500, h2b: false }), P({ crew_id: 'C4', name: 'Eli Test', linked: false, h2b: false })];
  const noRead = H.groups(reply({ read_at: null, people }));
  assert.deepEqual(names(noRead.under), []);
  assert.deepEqual(names(noRead.everyone), ['Amy Test', 'Cal Test', 'Zed Test']);
  assert.deepEqual(names(noRead.unlinkedCards), ['Eli Test']);
  const read = H.groups(reply({ people }));
  assert.deepEqual(names(read.under), ['Zed Test', 'Amy Test']);
  assert.deepEqual(names(read.everyone), ['Cal Test']);
});

test('rowHtml with no read: the name and the H2B tag only, no bar, no hours, no 40+, no on-the-clock', () => {
  const h = H.rowHtml(P({ minutes: 2500, on_clock_since: '2026-12-08T15:00' }), 2880, esc, true);
  assert.match(h, />Casey Lyman</);
  assert.match(h, />H2B</);
  assert.doesNotMatch(h, /hbar|hmark|hnum| h<|40\+|on the clock/);
  assert.match(H.rowHtml(P({ minutes: 2500 }), 2880, esc), /hbar.*41\.6 h.*40\+/s);   // with a read: unchanged (2500 / 6 = 416.7, cut down 416)
});

// ---------- the Link screen (Matt 12/12/26, "1 Match + check"): which BT names look like the card being edited ----------
// The rule, the one the 12/12 match table used: the card's FIRST and LAST words must both be whole words of the BT name.
// Both sides: the BT prefix ("H2B - ", "S - ", "D - ", "EO - ", a leading "*") is dropped, accents are dropped, case is ignored,
// brackets and hyphens split words, runs of spaces are one space. Made-up names only (public repo).
test('looksLike: a prefixed BT name with the same two words is a match, in any case and either word order', () => {
  assert.equal(H.looksLike('Ada Quill', 'H2B - Ada Quill'), true);
  assert.equal(H.looksLike('Ada Quill', 'S - ADA QUILL'), true);        // case ignored
  assert.equal(H.looksLike('Ada Quill', 'D - Quill Ada'), true);        // word order does not matter
  assert.equal(H.looksLike('Ada Quill', 'EO - Ada Quill'), true);
  assert.equal(H.looksLike('Ada Quill', '*Ada Quill'), true);           // a leading star is a prefix too
});

test('looksLike: middle names, double spaces, accents, hyphens and brackets do not stop a match', () => {
  assert.equal(H.looksLike('Ada Quill', 'H2B - Ada Marie Quill'), true);      // a middle name in BT: first + last still both there
  assert.equal(H.looksLike('Ada Marie Quill', 'H2B - Ada Quill'), true);      // a middle name on the card: only its first + last count
  assert.equal(H.looksLike('José Núñez', 'H2B - Jose  Nunez'), true);         // accents on the card, two spaces in BT
  assert.equal(H.looksLike('Jose Nunez', 'S - José Núñez'), true);            // accents in BT
  assert.equal(H.looksLike('Rosa Mejia', 'H2B - Rosa Vega-Mejia'), true);     // a hyphen splits: vega, mejia
  assert.equal(H.looksLike('Rosa Mejia', 'H2B - Rosa (Rosie) Mejia'), true);  // brackets split: rosa, rosie, mejia
});

test('looksLike: a missing word, or a word that only starts the same, is not a match', () => {
  assert.equal(H.looksLike('Ada Quill', 'H2B - Ada Smith'), false);      // last word missing
  assert.equal(H.looksLike('Ada Quill', 'H2B - Amy Quill'), false);      // first word missing
  assert.equal(H.looksLike('Ada Quill', 'H2B - Ada Quillen'), false);    // whole words only: quillen is not quill
  assert.equal(H.looksLike('Ada Quill', 'H2B - Ada'), false);
  assert.equal(H.looksLike('Eli Nash', 'D - Eli Nashton'), false);
});

test('looksLike: a card with no name matches nothing; a one-word card needs its one word; bad input is false, never a throw', () => {
  assert.equal(H.looksLike('', 'H2B - Ada Quill'), false);
  assert.equal(H.looksLike('   ', 'H2B - Ada Quill'), false);
  assert.equal(H.looksLike('Ada', 'H2B - Ada Quill'), true);       // first = last = "ada"
  assert.equal(H.looksLike('Ada', 'H2B - Amy Quill'), false);
  assert.equal(H.looksLike(null, 'H2B - Ada Quill'), false);
  assert.equal(H.looksLike('Ada Quill', null), false);
  assert.equal(H.looksLike('Ada Quill', ''), false);
});

test('pickOrder: the names that look like the card first, the rest after, each keeping the order it came in', () => {
  // pool as the editor sorts it, A-Z ("D" < "H"): the card is Eli Nash. Paper: only "H2B - Eli Nash" and "S - Eli Ray Nash" have both
  // "eli" and "nash"; "D - Eli Nashton" has nashton, not nash.
  const pool = ['D - Eli Nashton', 'H2B - Amy Spare', 'H2B - Eli Nash', 'H2B - Zed Spare', 'S - Eli Ray Nash'];
  assert.deepEqual(H.pickOrder('Eli Nash', pool), {
    looks: ['H2B - Eli Nash', 'S - Eli Ray Nash'],
    rest: ['D - Eli Nashton', 'H2B - Amy Spare', 'H2B - Zed Spare'] });
  assert.deepEqual(H.pickOrder('Nobody Here', pool), { looks: [], rest: pool });
  assert.deepEqual(H.pickOrder('', pool), { looks: [], rest: pool });
  assert.deepEqual(H.pickOrder('Eli Nash', null), { looks: [], rest: [] });
  assert.notEqual(H.pickOrder('Eli Nash', pool).rest, pool);   // a new array: the caller's pool is never handed back to be changed
});
