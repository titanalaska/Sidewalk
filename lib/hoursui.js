(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SnowHours = factory();
})(this, function () {
  'use strict';

  // The Hours page and the numbers in Add people... (crew hours, 12/8/26): each crew member's BuilderTrend hours for the pay week,
  // Sunday to Saturday. Pure: strings in, strings out. The server's getWeekHours reply is
  //   { ok, week: 'YYYY-MM-DD' (a Sunday), week_end, read_at: 'YYYY-MM-DDTHH:MM' (Anchorage wall time, no offset) | null, stale,
  //     signin_ends: ISO instant | null,
  //     people: [{ crew_id, name, linked, h2b, minutes, on_clock_since: 'YYYY-MM-DDTHH:MM' | null, missing_names }], unlinked: [names] }
  // A wall stamp is read from its own fields and never through the phone's zone; signin_ends is a real instant, so its month and
  // day are the phone's own.

  var UNDER_MIN = 1920;     // 32 h: under this a H2B person is flagged
  var FORTY_MIN = 2400;     // 40 h: "40+"
  var MIN_SCALE = 2880;     // 48 h: the bar's shortest full width
  var WARN_DAYS = 5;
  // A weekday's short English name, from a day number (0 = Sunday): no literals, so the Spanish rules read the finished lines whole.
  function dayName(dow) { return new Date(2026, 11, 6 + dow, 12).toLocaleDateString('en-US', { weekday: 'short' }); }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // "14.4 h", "22.0 h": minutes to tenths of an hour, always with its tenth, CUT DOWN to the tenth and never rounded up (review fix #10, ruling):
  // a number must never read past a line (32 h, 40 h) the person has not reached. 1,919 min = 319.8 tenths -> 31.9 h, not 32.0.
  function hoursText(minutes) { return (Math.floor((Number(minutes) || 0) / 6) / 10).toFixed(1) + ' h'; }
  // The season page's weekly AVERAGE is a mean, never compared with a line, so it keeps the nearest tenth.
  function avgText(minutes) { return (Math.round((Number(minutes) || 0) / 6) / 10).toFixed(1) + ' h'; }

  function byMinutes(a, b) {
    if (a.minutes !== b.minutes) return a.minutes - b.minutes;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  }
  function byName(a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; }
  function mins(p) { return Number(p.minutes) || 0; }

  // under = linked H2B people below 32 h; everyone = the other linked people; unlinkedCards = cards with no BuilderTrend match.
  // Each runs fewest minutes first, ties A-Z.
  function groups(reply) {
    var people = ((reply && reply.people) || []).map(function (p) { return Object.assign({}, p, { minutes: mins(p) }); });
    var out = { under: [], everyone: [], unlinkedCards: [] };
    people.forEach(function (p) {
      if (!p.linked) out.unlinkedCards.push(p);
      else if (p.h2b && p.minutes < UNDER_MIN) out.under.push(p);
      else out.everyone.push(p);
    });
    out.under.sort(byMinutes); out.everyone.sort(byMinutes); out.unlinkedCards.sort(byMinutes);
    // Review fix #12: a week with NO BuilderTrend read has no numbers to rank by: the linked people are ONE plain list, A-Z, none under 32.
    if (reply && !reply.read_at) {
      out.everyone = out.under.concat(out.everyone).sort(byName);
      out.under = [];
    }
    return out;
  }

  // 'YYYY-MM-DD' -> { y, m, d, dow }, from the string alone.
  function ymd(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    return { y: y, m: mo, d: d, dow: new Date(Date.UTC(y, mo - 1, d)).getUTCDay() };
  }
  function md(o) { return o.m + '/' + o.d; }

  function weekLabel(sunday) {
    var s = ymd(sunday);
    if (!s) return '';
    var e = new Date(Date.UTC(s.y, s.m - 1, s.d + 6));
    return dayName(0) + ' ' + md(s) + ' - ' + dayName(6) + ' ' + (e.getUTCMonth() + 1) + '/' + e.getUTCDate();
  }

  // "Tue 12/8 4:03 PM" from 'YYYY-MM-DDTHH:MM'.
  function stampText(wall) {
    var m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(String(wall || '')), d = m && ymd(m[1]);
    if (!d) return '';
    var h = +m[2];
    return dayName(d.dow) + ' ' + md(d) + ' ' + (h % 12 || 12) + ':' + m[3] + (h < 12 ? ' AM' : ' PM');
  }

  // past: the view is a week before this one, where "yet" makes no sense.
  function headLine(reply, now, past) {
    var at = reply && reply.read_at;
    if (!at) return { text: past ? 'No BuilderTrend read for this week.' : 'No BuilderTrend read yet this week.', amber: true };
    if (reply.stale) return { text: 'Not read since ' + stampText(at) + '. The 6 AM and 4 PM reads need the laptop on and signed in to BT and Shovel Command.', amber: true };
    return { text: 'From BuilderTrend, read ' + stampText(at), amber: false };
  }

  // The line over Add people...'s list: "BT hours as of Tue 4:03 PM" (weekday and time from the stamp's own fields, never the phone's zone), amber
  // when the read is stale; no read yet = the same amber words as headLine.
  function asOfLine(reply) {
    var at = reply && reply.read_at, m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(String(at || '')), d = m && ymd(m[1]);
    if (!d) return { text: 'No BuilderTrend read yet this week.', amber: true };
    var h = +m[2];
    return { text: 'BT hours as of ' + dayName(d.dow) + ' ' + (h % 12 || 12) + ':' + m[3] + (h < 12 ? ' AM' : ' PM'), amber: !!reply.stale };
  }

  // From 5 days before the laptop's BuilderTrend sign-in ends until it ends: a warning; after: it ended. Else ''.
  function signinLine(reply, now) {
    var iso = reply && reply.signin_ends, end = iso ? new Date(iso) : null;
    if (!end || isNaN(end.getTime())) return '';
    var left = end.getTime() - now.getTime(), day = (end.getMonth() + 1) + '/' + end.getDate();
    if (left <= 0) return "The laptop's sign-in ended " + day + ': sign in again on the laptop.';
    if (left <= WARN_DAYS * 86400000) return "The laptop's sign-in ends " + day + ': sign in again on the laptop before then.';
    return '';
  }

  function scaleOf(people) {
    var top = MIN_SCALE;
    (people || []).forEach(function (p) { if (mins(p) > top) top = mins(p); });
    return top;
  }

  function pct(v, scale) { return Math.round(Math.min(100, v / scale * 100) * 100) / 100; }

  // One person's row: the name (never translated), an H2B tag, a bar with marks at 32 h and 40 h, the hours, "40+", "on the clock".
  // noRead (review fix #12): the week has no BuilderTrend read, so the row is the name and the H2B tag only: no bar, no hours, no 40+.
  function rowHtml(person, scaleMin, escFn, noRead) {
    var e = escFn || esc, m = mins(person), scale = scaleMin || MIN_SCALE;
    if (noRead) return '<div class="hrow"><div class="hname"><span data-no-es>' + e(person.name) + '</span>' + (person.h2b ? ' <span class="htag">H2B</span>' : '') + '</div></div>';
    return '<div class="hrow"><div class="hname"><span data-no-es>' + e(person.name) + '</span>' +
      (person.h2b ? ' <span class="htag">H2B</span>' : '') + '</div>' +
      '<div class="hbar"><div class="hfill" style="width:' + pct(m, scale) + '%"></div>' +
      '<i class="hmark" style="left:' + pct(UNDER_MIN, scale) + '%"></i><i class="hmark" style="left:' + pct(FORTY_MIN, scale) + '%"></i></div>' +
      '<div class="hnum"><span>' + e(hoursText(m)) + '</span>' + (m >= FORTY_MIN ? ' <span class="h40">40+</span>' : '') +
      (person.on_clock_since ? ' <span class="hclock">on the clock</span>' : '') + '</div></div>';
  }

  // The words Add people... puts beside a linked person: "H2B · 14.5 h · 40+". '' when the card has no BuilderTrend match.
  function addLine(person) {
    if (!person || !person.linked) return '';
    var m = mins(person), parts = [];
    if (person.h2b) parts.push('H2B');
    parts.push(hoursText(m));
    if (m >= FORTY_MIN) parts.push('40+');
    return parts.join(' · ');
  }

  // ---------- the season view (crew hours Task 13) ----------
  // getSeasonHours -> { ok, season: '2026-27', first_week, last_week (Sundays of the first and last FINISHED week) | null, weeks, gaps, early,
  //   read_at | null, people: [{ crew_id, name, linked, h2b, minutes, weeks, under32: number | null }] }. The average is worked here, rounded ONCE
  // (avgText of minutes / weeks, never of an already rounded number); a person with no weeks has no average and goes last.
  function wks(p) { return Number(p.weeks) || 0; }
  function perWeek(p) { return mins(p) / wks(p); }
  function byAverage(a, b) {
    if (!wks(a) !== !wks(b)) return wks(a) ? -1 : 1;
    if (wks(a) && perWeek(a) !== perWeek(b)) return perWeek(a) - perWeek(b);
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  }
  function seasonGroups(reply) {
    var out = { h2b: [], others: [], unlinkedCards: [] };
    ((reply && reply.people) || []).forEach(function (p) {
      (!p.linked ? out.unlinkedCards : p.h2b ? out.h2b : out.others).push(p);
    });
    out.h2b.sort(byAverage); out.others.sort(byAverage);
    out.unlinkedCards.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
    return out;
  }

  function nWeeks(n) { return n + ' week' + (n === 1 ? '' : 's'); }
  // The header lines, in order, as strings (the page draws the last early / gaps lines amber).
  function seasonHead(reply) {
    var r = reply || {}, out = [], first = ymd(r.first_week), last = ymd(r.last_week);
    if (first && last) {
      out.push('Season ' + r.season + ': finished weeks ' + weekLabel(r.first_week).split(' - ')[0] + ' - ' + weekLabel(r.last_week).split(' - ')[1] +
        ' (' + nWeeks(r.weeks) + '). This week so far is on the week view.');
    } else out.push('Season ' + r.season + ': no finished week yet.');
    if (r.read_at) out.push('From BuilderTrend, read ' + stampText(r.read_at));
    if (r.early > 0) out.push(r.early === 1 ? '1 week was last read before it ended, so its hours may be short.' :
      r.early + ' weeks were last read before they ended, so their hours may be short.');
    if (r.gaps > 0) out.push(r.gaps === 1 ? '1 week has no BT read and is left out.' : r.gaps + ' weeks have no BT read and are left out.');
    return out;
  }

  // One person's season row: the name (never translated), an H2B tag, then one nowrap span per fact so a narrow phone wraps between them.
  function seasonRowHtml(person, escFn) {
    var e = escFn || esc, w = wks(person), m = mins(person);
    return '<div class="hrow"><div class="hname"><span data-no-es>' + e(person.name) + '</span>' + (person.h2b ? ' <span class="htag">H2B</span>' : '') + '</div>' +
      '<div class="hseason"><span>' + e(w ? 'avg ' + avgText(perWeek(person)) : 'avg —') + '</span>' +
      (person.h2b ? '<span>' + e('under 32: ' + (Number(person.under32) || 0) + ' of ' + nWeeks(w)) + '</span>' : '') +
      '<span>' + e('season ' + hoursText(m)) + '</span></div></div>';
  }

  // The Link screen (Matt 12/12/26, "1 Match + check"): does a BuilderTrend name look like the card being edited? The card's FIRST and
  // LAST words must both be whole words of the BT name (the rule of the 12/12 match table). Both sides: accents dropped, case ignored,
  // brackets, hyphens and other marks split words; the BT side also drops its prefix ("H2B - ", "S - ", "D - ", "EO - ", a leading "*").
  // Only a hint: the list still offers every name, and a tap still asks before it links.
  function nameWords(s, bt) {
    var t = String(s);
    if (bt) t = t.replace(/^\s*\*\s*/, '').replace(/^\s*[A-Za-z0-9]{1,4}\s+-\s+/, '');
    if (t.normalize) t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(Boolean);
  }
  function looksLike(cardName, btName) {
    if (typeof cardName !== 'string' || typeof btName !== 'string') return false;
    var c = nameWords(cardName, false), b = nameWords(btName, true);
    return c.length > 0 && b.indexOf(c[0]) !== -1 && b.indexOf(c[c.length - 1]) !== -1;
  }
  // The pick list's order: the names that look like the card first, then the rest, each in the order given (the editor sorts A-Z).
  function pickOrder(cardName, pool) {
    var looks = [], rest = [];
    (Array.isArray(pool) ? pool : []).forEach(function (n) { (looksLike(cardName, n) ? looks : rest).push(n); });
    return { looks: looks, rest: rest };
  }

  // The scope the page counts (Matt 12/10/26, "Only open jobs"): a shift on a job closed before the read is not counted.
  var SCOPE_LINE = 'Counts BuilderTrend shifts on open jobs only.';

  // Matt's overtime email boxes (H2B overtime email, 12/19/26). getWeekHours carries `overtime` for Matt only:
  //   { to: [address], heads_h: number | null, state: null | { sent_at, failing_since, why: 'signin' | 'denied' | 'retry' | 'failed' } }
  // A dispatcher's reply has no such key, so the boxes are '' (never merely hidden). The state line shows only while a send is failing.
  // Addresses sit in data-no-es; the time is stampText's own form ("Fri 12/18 4:14 PM").
  function otWhy(why) {
    if (why === 'signin') return 'Matt signs in to Microsoft again.';
    if (why === 'denied') return 'Microsoft refused it (ask Titan IT about Mail.Send).';
    if (why === 'retry') return 'trying again every 15 min.';
    if (why === 'failed') return 'Microsoft would not take it (check the addresses).';
    return '';
  }
  function otStateText(state) {
    if (!state || !state.failing_since) return '';
    var why = otWhy(state.why);
    return why ? 'Overtime email: not sent since ' + stampText(state.failing_since) + ': ' + why : '';
  }
  function otBoxHtml(ov, escFn) {
    if (!ov) return '';
    var e = escFn || esc, to = Array.isArray(ov.to) ? ov.to.join(', ') : '', heads = ov.heads_h == null ? '' : String(ov.heads_h), st = otStateText(ov.state);
    return '<div id="hrs_ot" class="hot">' +
      '<div class="row"><label for="ot_to">Overtime email to:</label> <span data-no-es><input id="ot_to" type="text" inputmode="email" autocomplete="off" value="' + e(to) + '"></span></div>' +
      '<div class="row"><label for="ot_heads">Heads-up at:</label> <input id="ot_heads" type="number" step="0.1" inputmode="decimal" value="' + e(heads) + '"> <span>h</span> ' +
      '<button id="ot_save">Save</button></div>' +
      (st ? '<div id="ot_state" class="hhead amber">' + e(st) + '</div>' : '') + '</div>';
  }

  return { SCOPE_LINE: SCOPE_LINE, hoursText: hoursText, avgText: avgText, groups: groups, weekLabel: weekLabel, headLine: headLine, signinLine: signinLine, asOfLine: asOfLine,
    scaleOf: scaleOf, rowHtml: rowHtml, addLine: addLine, esc: esc,
    seasonGroups: seasonGroups, seasonHead: seasonHead, seasonRowHtml: seasonRowHtml, looksLike: looksLike, pickOrder: pickOrder, otBoxHtml: otBoxHtml };
});
