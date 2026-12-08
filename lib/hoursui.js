(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./hours'), require('./time'), require('./btclock'));
  else root.SnowHoursUI = factory(root.CrewHours, root.CrewTime, root.CrewBtClock);
})(this, function (H, T, B) {
  'use strict';

  // Hours (Matt, 12/8/26): the fifth screen under the admins' Crew tab. Each person's shift hours for one week (Sunday to Saturday,
  // reset at midnight Saturday night), by day, with the week's total; tap a name for that person's shifts. The rules are lib/hours.js.
  // One read per week shown: getClockNights with `from` and `to` (the Saturday night before the week through its Saturday). A server
  // that does not know `from` answers without it: then the week's shifts are asked for one by one (at most 3 at a time), as Print crew
  // times asks for one night. A reply counts only if the person is still on Hours, on that week, in the same session, when it lands.
  var week = null;       // the Sunday on screen
  var asks = 0;          // the newest ask wins
  var open = {};         // crew id -> true while that person's shifts are showing
  var got = {};          // week -> { rows, at } this session's last good read
  // Buildertrend's time clock (Matt, 12/8/26: "both"). The file Matt picks is read on this phone and only the crew's own entries are
  // kept, in localStorage `snow-hours-bt` = { file, at, kept: [{ crew_id, name, start, end }], others: count }; gone at sign-out.
  var BT_KEY = 'snow-hours-bt';
  var bt;                // undefined: not read yet; null: no file
  var btNote = '';       // why the last file was not taken
  function btLoad() {
    if (bt !== undefined) return bt;
    try { var v = JSON.parse(localStorage.getItem(BT_KEY) || 'null'); bt = v && Array.isArray(v.kept) ? v : null; } catch (e) { bt = null; }
    return bt;
  }
  function btSave(v) { bt = v; try { if (v) localStorage.setItem(BT_KEY, JSON.stringify(v)); else localStorage.removeItem(BT_KEY); } catch (e) { /* a full store keeps it for this session */ } }

  function nowIso(ctx) { return T.localIso(ctx.now ? ctx.now() : new Date()); }
  function onHours(ctx, mine, epoch, wk) { return mine === asks && epoch === ctx.sessionSeq() && ctx.S.tab === 'hours' && !!ctx.S.me && wk === week; }

  // "7:51 PM" from a stamp's own wall clock (a typed time has no offset; never new Date on it).
  function timeWord(iso) {
    var m = /T(\d{2}):(\d{2})/.exec(String(iso || ''));
    if (!m) return '';
    var h = Number(m[1]), ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12; if (h === 0) h = 12;
    return h + ':' + m[2] + ' ' + ap;
  }
  function stateWord(s) {
    if (s.state === 'open') return 'on the clock now, no end yet';
    if (s.state === 'noend') return 'no end put in';
    if (s.state === 'nostart') return 'no start put in';
    if (s.state === 'bad') return 'end is before start';
    return '';
  }
  function shiftLine(ctx, s) {
    var esc = ctx.esc;
    var span = (s.start ? timeWord(s.start) : '?') + ' to ' + (s.end ? timeWord(s.end) : '?');
    var hours = s.state === 'done' || s.state === 'open' ? H.hrs(s.counted) + ' h' : '';
    var note = stateWord(s);
    var split = s.split ? 'split at midnight Saturday: the rest counts in the other week' : '';
    return '<li class="hr-shift' + (note ? ' hr-flag' : '') + '"><b>' + esc(T.shiftLabel(s.shift_id)) + '</b> <span>' + esc(span) + '</span>' +
      (hours ? ' <span class="hr-h">' + esc(hours) + '</span>' : '') + (note ? ' <span class="hr-note">' + esc(note) + '</span>' : '') +
      (split ? ' <span class="muted">' + esc(split) + '</span>' : '') + '</li>';
  }

  function btLine(ctx, e, days) {
    var esc = ctx.esc;
    var span = timeWord(e.start) + ' to ' + (e.end ? timeWord(e.end) : '?');
    return '<li class="hr-shift hr-btline' + (e.end ? '' : ' hr-flag') + '"><b>BT</b> <span>' + esc(H.dayWord(days[e.day])) + '</span> <span>' + esc(span) + '</span>' +
      (e.end ? ' <span class="hr-h">' + esc(H.hrs(e.minutes) + ' h') + '</span>' : ' <span class="hr-note">' + esc('no clock out in the file') + '</span>') + '</li>';
  }
  // A cell: Shovel Command's hours, and under them Buildertrend's when a file is in, outlined when the two are more than 15 minutes apart.
  function cell(ctx, cls, sc, btm, over, hasBt) {
    var esc = ctx.esc, diff = hasBt && B.differs(sc, btm);
    return '<td class="' + cls + (over ? ' hr-over' : '') + (diff ? ' hr-diff' : '') + '">' + (sc === null ? '' : esc(H.hrs(sc))) +
      (hasBt && btm !== null && btm !== undefined ? '<span class="hr-bt">' + esc('BT ' + H.hrs(btm)) + '</span>' : '') + '</td>';
  }

  function table(ctx, b, w) {
    var esc = ctx.esc;
    var head = '<tr><th class="hr-name">Name</th>' + b.days.map(function (d) {
      var w = H.dayWord(d), sp = w.indexOf(' ');
      return '<th class="hr-day"><span>' + esc(w.slice(0, sp)) + '</span><span class="hr-date">' + esc(w.slice(sp + 1)) + '</span></th>';
    }).join('') + '<th class="hr-tot">Week</th></tr>';
    var body = b.people.map(function (p) {
      var id = String(p.crew_id), on = !!open[id], bp = w ? w[id] : null;
      var mark = (p.open ? ' <span class="hr-mark" title="On the clock now">*</span>' : '') + (p.missing || (bp && bp.open) ? ' <span class="hr-mark hr-bad" title="A shift has no end or no start">!</span>' : '');
      var row = '<tr class="hr-row' + (on ? ' on' : '') + '" data-hrperson="' + esc(id) + '"><th class="hr-name"><button class="linkish" aria-expanded="' + on + '"><span data-no-es>' + esc(p.name) + '</span></button>' + mark + '</th>' +
        p.days.map(function (m, i) { return cell(ctx, 'hr-day', m, bp ? bp.days[i] : null, p.over_day[i], !!w); }).join('') +
        cell(ctx, 'hr-tot', p.shifts.length ? p.total : null, bp ? bp.total : (w ? 0 : null), p.over_week, !!w) + '</tr>';
      if (on) row += '<tr class="hr-detail" data-hrdetail="' + esc(id) + '"><td colspan="9"><ul>' + p.shifts.map(function (s) { return shiftLine(ctx, s); }).join('') +
        (bp ? bp.list.map(function (e) { return btLine(ctx, e, b.days); }).join('') : '') + '</ul></td></tr>';
      return row;
    }).join('');
    var btDays = [0, 0, 0, 0, 0, 0, 0], btTotal = 0;
    if (w) Object.keys(w).forEach(function (k) { w[k].days.forEach(function (m, i) { btDays[i] += m || 0; }); btTotal += w[k].total; });
    var foot = '<tr class="hr-all"><th class="hr-name">All crew</th>' + b.day_totals.map(function (m, i) {
      return '<td class="hr-day">' + (m ? esc(H.hrs(m)) : '') + (w && btDays[i] ? '<span class="hr-bt">' + esc('BT ' + H.hrs(btDays[i])) + '</span>' : '') + '</td>';
    }).join('') + '<td class="hr-tot">' + esc(H.hrs(b.total)) + (w ? '<span class="hr-bt">' + esc('BT ' + H.hrs(btTotal)) + '</span>' : '') + '</td></tr>';
    return '<div class="hr-wrap"><table class="hr-table" id="hr_table"><thead>' + head + '</thead><tbody>' + body + '</tbody><tfoot>' + foot + '</tfoot></table></div>';
  }

  function head(ctx, note) {
    var esc = ctx.esc, thisWeek = H.weekNow(nowIso(ctx));
    return '<section class="hr-head"><h2>Hours</h2><div class="row hr-nav"><button class="small" id="hr_prev" aria-label="Week before">‹</button>' +
      '<b id="hr_week">' + esc(H.weekWord(week)) + '</b><button class="small" id="hr_next" aria-label="Week after"' + (week >= thisWeek ? ' disabled' : '') + '>›</button>' +
      (week !== thisWeek ? '<button class="small" id="hr_now">This week</button>' : '') + '<button class="small" id="hr_refresh">Refresh</button></div>' +
      (note ? '<p class="muted" id="hr_note">' + esc(note) + '</p>' : '') + btBar(ctx) + '</section>';
  }
  function btBar(ctx) {
    var esc = ctx.esc, f = btLoad();
    var pick = '<label class="filebtn small">' + (f ? 'Another Buildertrend file' : 'Add Buildertrend file') + '<input id="hr_btfile" type="file" accept=".xlsx,.csv,text/csv"></label>';
    var info = '';
    if (f) {
      var crewN = {}; f.kept.forEach(function (e) { crewN[String(e.crew_id)] = true; });
      var inWeek = B.weeksIn(f.kept).indexOf(week) !== -1;
      info = '<p class="muted hr-btinfo" id="hr_btinfo"><span>Buildertrend file:</span> <b data-no-es>' + esc(f.file) + '</b>. ' +
        '<span>Crew found in it:</span> ' + esc(String(Object.keys(crewN).length)) + '. ' +
        (f.others ? '<span>Names not on the crew list:</span> ' + esc(String(f.others)) + '. ' : '') +
        (inWeek ? '' : '<span>Nothing in it for this week.</span>') + '</p>';
    }
    return '<div class="row hr-btbar">' + pick + (f ? '<button class="small" id="hr_btclear">Take the file off</button>' : '') + '</div>' + info +
      (btNote ? '<p class="hr-note" id="hr_btmsg">' + esc(btNote) + '</p>' : '');
  }
  var FOOT = '<p class="muted hr-key" id="hr_key">Hours from the Start and End taps and typed times in Shovel Command. A shift counts on the day it started; ' +
    'a Saturday night is split at midnight, when the week resets. Shaded: over 8 hours in a day or 40 in a week. * on the clock now. ! a shift with no end or no start.</p>' +
    '<p class="muted hr-key" id="hr_bt">Payroll goes by Buildertrend\'s time clock, not these taps. Add the time clock file exported from Buildertrend to see its hours ' +
    'under each day (BT), counted the same way; a box around a day means the two are more than 15 minutes apart. The file stays on this phone.</p>';

  function wire(ctx) {
    var $ = ctx.$;
    $('hr_prev').onclick = function () { go(ctx, H.addDays(week, -7)); };
    $('hr_next').onclick = function () { go(ctx, H.addDays(week, 7)); };
    if ($('hr_now')) $('hr_now').onclick = function () { go(ctx, H.weekNow(nowIso(ctx))); };
    $('hr_refresh').onclick = function () { ask(ctx); };
    $('hr_btfile').onchange = function (ev) { var f = ev.target.files && ev.target.files[0]; if (f) takeFile(ctx, f); };
    if ($('hr_btclear')) $('hr_btclear').onclick = function () { btSave(null); btNote = ''; redraw(ctx); };
    var t = $('hr_table');
    if (t) t.onclick = function (ev) {
      var tr = ev.target.closest('[data-hrperson]');
      if (!tr) return;
      var id = tr.dataset.hrperson;
      open[id] = !open[id];
      draw(ctx, got[week] ? got[week].rows : [], '');
    };
  }

  // The week's people: everyone with Shovel Command shift times, and anyone on the crew with Buildertrend hours but no taps.
  function withBt(ctx, b, w) {
    if (!w) return b;
    var have = {};
    b.people.forEach(function (p) { have[String(p.crew_id)] = true; });
    Object.keys(w).forEach(function (k) {
      if (have[k]) return;
      var card = (ctx.S.crew || []).filter(function (c) { return String(c.id) === k; })[0];
      b.people.push({ crew_id: w[k].crew_id, name: card ? card.name : k, days: [null, null, null, null, null, null, null], total: 0, shifts: [],
        open: false, missing: 0, over_day: [false, false, false, false, false, false, false], over_week: false });
    });
    b.people.sort(function (a, c) { var x = String(a.name).toLowerCase(), y = String(c.name).toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; });
    return b;
  }
  function redraw(ctx) { if (got[week]) draw(ctx, got[week].rows, ''); else drawWait(ctx, 'Loading…'); }

  async function takeFile(ctx, file) {
    var r;
    try { r = await B.readFile(file); } catch (e) { r = { error: 'notafile' }; }
    if (ctx.S.tab !== 'hours' || !ctx.S.me) return;
    if (r.error || !r.entries.length) {
      btNote = r.error === 'nocolumns' ? 'That file has no person, clock in and clock out columns. Export the time clock from Buildertrend as Excel or CSV.'
        : r.error ? 'That file could not be read. Export the time clock from Buildertrend as Excel or CSV.' : 'That file has no clock entries in it.';
      return redraw(ctx);
    }
    var k = B.keep(r.entries, ctx.S.crew || []);
    btNote = k.kept.length ? '' : 'No one in that file matches a name on the crew list.';
    btSave(k.kept.length ? { file: String(file.name || ''), at: nowIso(ctx), kept: k.kept, others: k.others.length } : bt || null);
    // Jump to the newest week the file covers when this week has nothing from it.
    var ws = B.weeksIn(k.kept);
    if (ws.length && ws.indexOf(week) === -1) { var last = ws[ws.length - 1], now = H.weekNow(nowIso(ctx)); week = last > now ? now : last; return go(ctx, week); }
    redraw(ctx);
  }

  function draw(ctx, rows, note) {
    // Only a file that reaches this week is shown beside it: a file of other weeks would make every day look different.
    var f = btLoad(), w = f && B.weeksIn(f.kept).indexOf(week) !== -1 ? B.week(f.kept, week) : null;
    var b = withBt(ctx, H.build({ rows: rows, crew: ctx.S.crew || [], weekStart: week, now: nowIso(ctx) }), w);
    var body = b.people.length ? table(ctx, b, w) : '<p class="muted" id="hr_none">No shift times this week.</p>';
    ctx.$('main').innerHTML = head(ctx, note) + body + FOOT;
    wire(ctx);
  }
  function drawWait(ctx, words) {
    ctx.$('main').innerHTML = head(ctx, '') + '<p class="muted" id="hr_loading">' + ctx.esc(words) + '</p>' + FOOT;
    wire(ctx);
  }

  function go(ctx, wk) {
    week = wk;
    if (got[week]) draw(ctx, got[week].rows, ''); else drawWait(ctx, 'Loading…');
    ask(ctx);
  }

  // The week's rows from an old server: each listed shift on its own, three at a time. Any failure fails the lot (no half week shown as whole).
  async function oneByOne(ctx, ids) {
    var out = [], i = 0, bad = null;
    async function lane() {
      while (i < ids.length && !bad) {
        var id = ids[i++], r;
        try { r = await ctx.call('getClockNights', { shift_id: id }); } catch (e) { r = { ok: false, code: 'network' }; }
        if (!r || !r.ok || !Array.isArray(r.rows)) { bad = r || { ok: false, code: 'network' }; return; }
        out = out.concat(r.rows);
      }
    }
    await Promise.all([lane(), lane(), lane()]);
    return bad || { ok: true, rows: out };
  }

  async function ask(ctx) {
    var mine = ++asks, epoch = ctx.sessionSeq(), wk = week;
    var from = H.addDays(wk, -1), to = H.addDays(wk, 6), r;
    try { r = await ctx.call('getClockNights', { from: from, to: to }); } catch (e) { r = { ok: false, code: 'network' }; }
    if (!onHours(ctx, mine, epoch, wk)) return;
    if (r && r.ok && r.from !== from && Array.isArray(r.nights)) {   // a server without `from`: the list of nights, then each of the week's
      r = await oneByOne(ctx, H.nightsInWeek(r.nights, wk));
      if (!onHours(ctx, mine, epoch, wk)) return;
    }
    if (r && r.code === 'signin') return ctx.signedOut(r.reason);
    if (r && r.ok && Array.isArray(r.rows)) { got[wk] = { rows: r.rows }; draw(ctx, r.rows, ''); return; }
    var why = r && r.code !== 'network' && r.reason ? String(r.reason) : '';
    if (got[wk]) draw(ctx, got[wk].rows, why || 'No signal. Showing the last read.');
    else drawWait(ctx, why || 'No signal. Hours come back when you do.');
  }

  // ctx = { S, $, esc, call, sessionSeq (a function), signedOut, now (optional, a function giving a Date) }
  function render(ctx) {
    if (!week) week = H.weekNow(nowIso(ctx));
    go(ctx, week);
  }
  // Sign-out: nothing of anyone's hours stays on the phone.
  function forget() { week = null; got = {}; open = {}; asks++; btNote = ''; btSave(null); bt = undefined; }

  return { render: render, forget: forget, timeWord: timeWord };
});
