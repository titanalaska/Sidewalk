(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./time'), require('./clock'));
  else root.CrewHours = factory(root.CrewTime, root.CrewClock);
})(this, function (T, K) {
  'use strict';

  // Hours (Matt, 12/8/26: "a weekly tracker of hours on each guy. Or a daily basis."): each person's shift hours from the Clock
  // tab, by day, with the week's total. The pure rules; the screen is lib/hoursui.js. Shared with the node tests.
  //
  // A week runs Sunday to Saturday, the same as the payroll weeks (11/22-11/28 was a Sunday to a Saturday), and resets at midnight
  // Saturday night (Matt, 12/8/26: "resets at saturday at midnight").
  // A shift counts on the date in its name: "Night of 12/3" runs into the morning of 12/4 and counts on Thursday 12/3, all of it.
  // Except at the week's edge: a Saturday night that runs past midnight is split there. The hours before midnight count on that
  // Saturday, the hours after it on the next week's Sunday (so a week asks for the Saturday night before it too).
  // Its start and end are CrewClock.personShift's (a typed time wins over a tap), its minutes CrewClock.minutes.
  // A shift with a start and no end:
  //   started within 18 hours of now (CrewClock.OPEN_LIMIT_MIN): still on the clock, counted up to now and marked so;
  //   older: no end was ever put in, counted as nothing and marked, so the dispatcher can type the end.
  // An end with no start, or an end before its start, counts nothing and is marked too.
  // The lines: over 8 hours in a day and over 40 in a week are marked.

  var DAY_LINE = 8 * 60, WEEK_LINE = 40 * 60;
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function addDays(ymd, n) {
    var p = ymd.split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10);
  }
  function weekday(ymd) {
    var p = ymd.split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
  }
  function isYmd(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && addDays(s, 0) === s; }

  // The Sunday that starts the week holding ymd.
  function weekOf(ymd) { return isYmd(ymd) ? addDays(ymd, -weekday(ymd)) : null; }
  // The week that holds a local stamp's WORK day (before 9 AM is still the night before: CrewTime.shiftDate).
  function weekNow(nowIso) { return weekOf(T.shiftDate(nowIso)); }
  function days(weekStart) { var out = []; for (var i = 0; i < 7; i++) out.push(addDays(weekStart, i)); return out; }
  // Every shift id whose hours can fall in the week, in time order: the Saturday night before it (its hours after midnight), then
  // each date's day and night.
  function shiftIds(weekStart) {
    var out = [T.shiftId('night', addDays(weekStart, -1))];
    days(weekStart).forEach(function (d) { out.push(T.shiftId('day', d), T.shiftId('night', d)); });
    return out;
  }

  // "8.25": hours to two places, no trailing zeros ("8", "7.5"). Nothing for null.
  function hrs(mins) {
    if (typeof mins !== 'number' || !isFinite(mins)) return '';
    var h = Math.round(mins / 60 * 100) / 100;
    return String(h);
  }
  // "Sun 12/6"
  function dayWord(ymd) { return DAYS[weekday(ymd)] + ' ' + Number(ymd.slice(5, 7)) + '/' + Number(ymd.slice(8, 10)); }
  // "Week of 12/6 to 12/12"
  function weekWord(weekStart) {
    var end = addDays(weekStart, 6);
    return 'Week of ' + Number(weekStart.slice(5, 7)) + '/' + Number(weekStart.slice(8, 10)) + ' to ' + Number(end.slice(5, 7)) + '/' + Number(end.slice(8, 10));
  }

  function midnight(ymd) { return [ymd, '00:00'].join('T'); }
  // The minutes of [start, end] that fall between the week's two midnights (lo, hi: 'YYYY-MM-DDT00:00', wall clock).
  function clip(start, end, lo, hi) {
    var full = K.minutes(start, end);
    if (full === null) return 0;
    var front = K.minutes(start, lo), tail = K.minutes(hi, end);
    var n = full - (front !== null ? front : 0) - (tail !== null ? tail : 0);
    return n > 0 ? Math.min(n, full) : 0;
  }
  // One person's line in one shift, as CrewClock.nightRows gives it, with what it counts this week. minutes = the whole shift (so far,
  // when still on the clock); counted = its part inside the week (the same, but for a Saturday night that runs past midnight).
  function shiftOf(line, shiftId, nowIso, lo, hi) {
    var s = { shift_id: shiftId, start: line.start, end: line.end, startHow: line.startHow, endHow: line.endHow, minutes: 0, counted: 0, state: 'done', split: false };
    var until = line.end;
    if (line.start === null) { s.state = 'nostart'; return s; }
    if (line.end === null) {
      var so = K.minutes(line.start, nowIso);
      if (so !== null && so <= K.OPEN_LIMIT_MIN) { s.state = 'open'; s.minutes = so; until = nowIso; }
      else if (so === null && K.minutes(nowIso, line.start) !== null) { s.state = 'open'; return s; }   // a start later than now
      else { s.state = 'noend'; return s; }
    } else if (line.minutes === null) { s.state = 'bad'; return s; }
    else s.minutes = line.minutes;
    s.counted = clip(line.start, until, lo, hi);
    s.split = s.counted !== s.minutes;
    return s;
  }

  // o = { rows: Clock rows (any shifts; only the week's count), crew: the crew list (names), weekStart: a Sunday, now: local stamp }
  // -> { week_start, days: [7 ymd], people: [{ crew_id, name, days: [7 minutes or null], total, shifts: [...], flags }], day_totals, total }
  function build(o) {
    var weekStart = weekOf(o.weekStart);
    var ds = days(weekStart), people = {}, order = [];
    var lo = midnight(weekStart), hi = midnight(addDays(weekStart, 7));
    shiftIds(weekStart).forEach(function (id) {
      var di = Math.max(0, ds.indexOf(T.parseShift(id).date));   // the Saturday night before the week: its part after midnight is Sunday's
      K.nightRows(o.rows || [], id, o.crew || []).forEach(function (line) {
        var key = String(line.crew_id);
        var s = shiftOf(line, id, o.now, lo, hi);
        // The Saturday night before the week counts only its part after midnight; with none, it is last week's alone and not listed here.
        if (id === T.shiftId('night', addDays(weekStart, -1)) && s.counted === 0) return;
        if (!people[key]) {
          people[key] = { crew_id: line.crew_id, name: line.name, days: [null, null, null, null, null, null, null], total: 0, shifts: [],
            open: false, missing: 0, over_day: [false, false, false, false, false, false, false], over_week: false };
          order.push(key);
        }
        var p = people[key];
        s.day = di;
        p.shifts.push(s);
        p.days[di] = (p.days[di] || 0) + s.counted;
        p.total += s.counted;
        if (s.state === 'open') p.open = true;
        if (s.state === 'noend' || s.state === 'nostart' || s.state === 'bad') p.missing++;
      });
    });
    var list = order.map(function (k) { return people[k]; });
    var dayTotals = [0, 0, 0, 0, 0, 0, 0], total = 0;
    list.forEach(function (p) {
      p.days.forEach(function (m, i) { if (m !== null) { dayTotals[i] += m; if (m > DAY_LINE) p.over_day[i] = true; } });
      p.over_week = p.total > WEEK_LINE;
      total += p.total;
    });
    list.sort(function (a, b) {
      var x = String(a.name).toLowerCase(), y = String(b.name).toLowerCase();
      if (x !== y) return x < y ? -1 : 1;
      return String(a.crew_id) < String(b.crew_id) ? -1 : String(a.crew_id) > String(b.crew_id) ? 1 : 0;
    });
    return { week_start: weekStart, days: ds, people: list, day_totals: dayTotals, total: total };
  }

  // The shifts of the week that the server's list of nights says have shift times: the ones an old server must be asked for one by one.
  function nightsInWeek(nights, weekStart) {
    var want = shiftIds(weekStart);
    return (nights || []).map(function (n) { return n && n.shift_id; }).filter(function (id) { return want.indexOf(id) !== -1; });
  }

  return { DAYS: DAYS, DAY_LINE: DAY_LINE, WEEK_LINE: WEEK_LINE, weekOf: weekOf, weekNow: weekNow, days: days, shiftIds: shiftIds,
    addDays: addDays, isYmd: isYmd, hrs: hrs, dayWord: dayWord, weekWord: weekWord, build: build, nightsInWeek: nightsInWeek };
});
