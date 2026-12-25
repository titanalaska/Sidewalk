(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./time'));
  else root.CrewShiftLog = factory(root.CrewTime);
})(this, function (T) {
  'use strict';

  // The shift log is append-only: a tap, an undo, a storm control and a site
  // card are all new rows, never edits. So every answer here is a replay of the
  // rows, in the server's `seq` order. Never the phone's clock (it can be
  // wrong, and two taps can land in one millisecond), never array position
  // (the phone merges rows from a poll and from its own taps).

  var DONE = ['cleared', 'treated', 'checked'];
  var EQUIPMENT = ['blower', 'snowrator', 'bobcat', 'sweepster'];

  // ---- Machine lines (Matt 11/24/26) ----
  // A site card may carry `machines`: one line per machine run, { type, unit, attachment, operator_key,
  // operator_name, minutes, since }. `since` is the seq of the card save where that line was last changed;
  // the server stamps it (stampMachines), the phone never sends it. Old cards carry minutes by type in
  // `equipment` instead and still count the old way.
  var MACHINE_TYPES = ['bobcat', 'snowrator'];
  var ATTACHMENTS = ['snowblower', 'bucket'];
  var MACHINES_MAX = 10;
  var MACHINE_UNIT_MAX = 20;
  var MACHINE_LABELS = { bobcat: 'Bobcat', snowrator: 'Snowrator', blower: 'Walk-behind blower', sweepster: 'Sweepster' };
  var ATTACHMENT_LABELS = { snowblower: 'Snowblower', bucket: 'Bucket' };
  function machineLabel(key) { return MACHINE_LABELS[key] || ''; }
  function attachmentLabel(key) { return ATTACHMENT_LABELS[key] || ''; }
  function unitOf(line) { return line.unit == null ? '' : String(line.unit).trim(); }
  // A machine as the sheets print it: the label, then the unit; the label is left out when the unit already starts
  // with it (any case), so a unit typed "Snowrator 1" prints "Snowrator 1", never "Snowrator Snowrator 1".
  function machineName(type, unit) {
    var label = machineLabel(type), u = unit == null ? '' : String(unit).trim();
    if (!u) return label;
    if (!label || u.toLowerCase().indexOf(label.toLowerCase()) === 0) return u;
    return label + ' ' + u;
  }

  // '' = fine, else the first refusal. Called with operator_name already stamped by the server.
  function machineProblem(lines) {
    if (!Array.isArray(lines)) return 'Machines must be a list';
    if (lines.length > MACHINES_MAX) return 'Too many machines on one card';
    var i, l;
    for (i = 0; i < lines.length; i++) {
      l = lines[i];
      if (!l || MACHINE_TYPES.indexOf(l.type) < 0) return 'Unknown machine';
      // No attachment (Matt 11/28/26, Ben's notes: the attachments bill at the same rate). A Bobcat line may carry none; a phone still on
      // shell 92 sends snowblower / bucket and those keep saving; any other value is refused.
      if (l.type === 'bobcat' && l.attachment && ATTACHMENTS.indexOf(l.attachment) < 0) return 'Unknown attachment';
      if (l.type === 'snowrator' && l.attachment) return 'A Snowrator has no attachment';
      if (l.unit != null && (typeof l.unit !== 'string' || l.unit.trim().length > MACHINE_UNIT_MAX)) return 'A unit number is text, 20 characters at most';
      if (typeof l.operator_key !== 'string' || !l.operator_key) return 'Pick who ran each machine';
      if (l.minutes === null || l.minutes === undefined || l.minutes === '') return 'Add minutes for each machine';
      var n = typeof l.minutes === 'number' ? l.minutes : (typeof l.minutes === 'string' && l.minutes.trim() !== '' ? Number(l.minutes) : NaN);
      if (!isFinite(n) || n < 0 || Math.floor(n) !== n) return 'Minutes must be a whole number, zero or more';
    }
    for (i = 0; i < lines.length; i++) {
      l = lines[i];
      var name = l.operator_name || l.operator_key, unit = unitOf(l);
      for (var j = 0; j < i; j++) {
        var o = lines[j];
        if (o.type !== l.type || o.operator_key !== l.operator_key || unitOf(o) !== unit) continue;
        if (unit) return name + ' is on ' + unit + ' twice';
        return name + ' is on two ' + machineLabel(l.type) + 's with no unit: pick the units';
      }
    }
    return '';
  }

  function sameLine(a, b) {
    // The attachment is not compared (11/28/26): a shell-92 phone's snowblower line and a new phone's blank one for the same unit, operator and
    // minutes are the same line; nobody bills the difference.
    return a.type === b.type && unitOf(a) === unitOf(b) &&
      a.operator_key === b.operator_key && Number(a.minutes) === Number(b.minutes);
  }

  // Copies of `lines` with `since` stamped against the same person's previous newest card (null for a first card).
  // A line identical to a previous one keeps that line's since (a null since is that card's seq); every other
  // line gets null, which resolves to the seq of the card it is saved on.
  function stampMachines(prevCard, lines) {
    var prev = prevCard && Array.isArray(prevCard.machines) ? prevCard.machines : [];
    var used = prev.map(function () { return false; });
    return (lines || []).map(function (l) {
      var out = {}, k;
      for (k in l) if (Object.prototype.hasOwnProperty.call(l, k)) out[k] = l[k];
      out.since = null;
      for (var i = 0; i < prev.length; i++) {
        if (used[i] || !sameLine(prev[i], l)) continue;
        used[i] = true;
        out.since = prev[i].since != null ? prev[i].since : Number(prevCard.seq);
        break;
      }
      return out;
    });
  }

  function bySeq(a, b) { return Number(a.seq) - Number(b.seq); }
  function inStorm(rows, stormId) {
    return (rows || []).filter(function (r) { return r.storm_id === stormId; });
  }

  function walkKey(siteId, zoneId) { return siteId + '|' + zoneId; }

  // ---- Site marks (start and stop times, Matt 11/10/26) ----
  // Site-level rows { zone_id: '*', state: 'arrived' | 'left' | 'typed' } and their undos
  // ('arrived_undone' / 'left_undone', undoes: the id of the row taken back). They say when
  // the crew got to a site and left it. They are not work: no pass, walk, problem, depth
  // or snow clock ever reads them, so every reader that looks at '*' rows leaves them out.
  var SITE_MARKS = ['arrived', 'left', 'typed'];
  function isSiteMark(row) {
    if (!row || row.zone_id !== '*') return false;
    return SITE_MARKS.indexOf(row.state) !== -1 || row.state === 'arrived_undone' || row.state === 'left_undone';
  }
  // Ruling R16: a typed pass and its removal are times typed from BT, not work at the site: every "latest work" scan skips them.
  function isTypedPassRow(row) {
    return !!row && row.zone_id === '*' && (row.state === 'typed_pass' || row.state === 'typed_pass_undone');
  }

  function byName(a, b) {
    var x = String(a.name).toLowerCase(), y = String(b.name).toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
  }

  // ---- Curb roll-up (Matt, 10/8/26) ----
  // A site's "Curb ..." hand lines are many short walks; tapping each one is too many taps. They
  // roll up into 1 to 5 items sized by length, one tap each (a virtual walk 'curbs-<k>').
  // Matt's 11/13/26 setting: 2,000 ft per tap (was 750, 10/8/26). feetPerItem is the most curb feet one
  // crew can hand-clear at a site in the time left after the sidewalks; an item may run
  // `allowance` over it before the site gets another item; a site gets at most maxItems; a curb
  // zone is a widthFt strip, so its length is its area / widthFt.
  var CURB_ROLLUP = { feetPerItem: 2000, allowance: 0.2, maxItems: 5, widthFt: 4 };

  // A hand zone whose name starts with the word Curb: "Curb - north", "Curb 3"; never "Curbside".
  function isCurbZone(z) { return !!z && z.type === 'hand' && /^curb\b/i.test(String(z.name || '')); }

  function curbFeet(z) {
    var a = Number(z.area_sqft);
    return isFinite(a) && a > 0 ? a / CURB_ROLLUP.widthFt : 0;
  }

  // Trace order: the Bootprint zone id the import carried in `from` ('bootprint:<job>:<zone>').
  // The import cuts an island ring into two strips and marks the second '<zone>:b', so it sorts
  // right after its first half (+0.5); zones drawn in Sidewalk come after, by name.
  function traceKey(z) {
    var m = /^bootprint:[^:]*:(\d+)(:b)?$/.exec(String(z.from || ''));
    return m ? Number(m[1]) + (m[2] ? 0.5 : 0) : Infinity;
  }

  function curbZonesOf(siteId, zones) {
    return (zones || []).filter(function (z) { return z.site_id === siteId && z.archived !== true && isCurbZone(z); })
      .sort(function (a, b) { var x = traceKey(a), y = traceKey(b); return x !== y ? (x < y ? -1 : 1) : byName(a, b); });
  }

  function itemFeet() { return Math.round(CURB_ROLLUP.feetPerItem * (1 + CURB_ROLLUP.allowance) * 1e6) / 1e6; }

  function itemCount(n, feet) {
    if (!n) return 0;
    return Math.min(CURB_ROLLUP.maxItems, n, Math.max(1, Math.ceil(feet / itemFeet())));
  }

  // Cut `lens` (in order) into k groups: the smallest largest group, then the most equal groups
  // (least sum of squares: the total is fixed), then the earliest cuts. Every set of cut points
  // is tried in order, so a tie keeps the first: at most C(n-1, 4) sets, a few thousand for a big site.
  function cutPoints(lens, k) {
    var n = lens.length, best = null, cuts = [];
    function score() {
      var max = 0, sq = 0, from = 0;
      cuts.concat([n]).forEach(function (to) {
        var s = 0;
        for (var i = from; i < to; i++) s += lens[i];
        if (s > max) max = s;
        sq += s * s;
        from = to;
      });
      return { max: max, sq: sq };
    }
    function pick(start, left) {
      if (!left) {
        var s = score();
        if (!best || s.max < best.max - 1e-6 || (Math.abs(s.max - best.max) <= 1e-6 && s.sq < best.sq - 1e-6)) best = { max: s.max, sq: s.sq, cuts: cuts.slice() };
        return;
      }
      for (var c = start; c <= n - left; c++) { cuts.push(c); pick(c + 1, left - 1); cuts.pop(); }
    }
    pick(1, k - 1);
    return best.cuts;
  }

  function commas(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  var curbMemo = {}, curbMemoSize = 0;
  // A site's curb items, in order: [{ zone_id: 'curbs-1', type: 'hand', name, feet, zone_ids, new_concrete }].
  // An item is new concrete (sand only, no salt) if ANY of its zones is.
  function curbItems(siteId, zones) {
    var curbs = curbZonesOf(siteId, zones);
    if (!curbs.length) return [];
    var lens = curbs.map(curbFeet);
    var key = siteId + '\u0001' + curbs.map(function (z, i) { return z.id + ':' + lens[i] + (z.new_concrete === true ? ':nc' : ''); }).join(',');
    if (!curbMemo[key]) {
      if (curbMemoSize > 500) { curbMemo = {}; curbMemoSize = 0; }
      var total = lens.reduce(function (s, l) { return s + l; }, 0), k = itemCount(curbs.length, total);
      var bounds = [0].concat(cutPoints(lens, k), [curbs.length]), items = [];
      for (var g = 0; g < k; g++) {
        var feet = 0, ids = [], striped = false;
        for (var i = bounds[g]; i < bounds[g + 1]; i++) { feet += lens[i]; ids.push(curbs[i].id); if (curbs[i].new_concrete === true) striped = true; }
        // The feet go in brackets: walks are listed with commas (the BuilderTrend note), and
        // "Curbs, about 500 ft" in a comma list reads as two walks.
        var about = feet > 0 ? ' (about ' + commas(Math.round(feet / 10) * 10) + ' ft)' : '';
        // Matt, 11/12/26: the name says the job, not the category (orange = clear the curb 4 ft back).
        var name = (k === 1 ? 'Curbs' : 'Curbs ' + (g + 1) + ' of ' + k) + ': clear ' + CURB_ROLLUP.widthFt + ' ft back' + about;
        items.push({ zone_id: 'curbs-' + (g + 1), type: 'hand', name: name, feet: Math.round(feet), zone_ids: ids, new_concrete: striped });
      }
      curbMemo[key] = items;
      curbMemoSize++;
    }
    return curbMemo[key].map(function (it) { return Object.assign({}, it, { zone_ids: it.zone_ids.slice() }); });
  }

  // For Matt's Sites tab: a site's curb feet, its item count, and whether its items run over
  // feetPerItem + allowance each (more curb than maxItems items can hold).
  function curbSummary(siteId, zones) {
    var curbs = curbZonesOf(siteId, zones);
    var total = curbs.reduce(function (s, z) { return s + curbFeet(z); }, 0), k = itemCount(curbs.length, total);
    return { feet: Math.round(total), items: k, overSize: k > 0 && total > k * itemFeet() + 1e-6 };
  }

  // The walk a zone is tapped under: a curb zone's item, anything else itself.
  function zoneWalkId(siteId, zoneId, zones) {
    var item = curbItems(siteId, zones).filter(function (it) { return it.zone_ids.indexOf(zoneId) !== -1; })[0];
    return item ? item.zone_id : zoneId;
  }

  // Curbs for the crew (Matt, 11/13/26): a site shows its curb zones to the crew only when the site says so.
  // Exactly true counts; "yes", 1, null and absent are all off.
  function crewCurbs(site) { return !!site && site.crew_curbs === true; }

  // The zones the crew sees: every zone, except a curb zone whose site does not have crew_curbs on (a site
  // not found in `sites` counts as off). A heated zone at a site whose heat is off comes back as a sidewalk copy.
  // endedAt (a finished storm's end): a site whose heat went off after it keeps its heated walks.
  // Returns a new list; the inputs are not changed.
  function crewZones(zones, sites, endedAt) {
    var by = {}, ended = Date.parse(endedAt);
    (sites || []).forEach(function (s) { if (s) by[s.id] = s; });
    return (zones || []).filter(function (z) { return !isCurbZone(z) || crewCurbs(by[z.site_id]); }).map(function (z) {
      var site = by[z.site_id];
      // A time that is missing does not parse (NaN), and NaN is later than nothing: the site counts as off.
      if (z.type !== 'heated' || !heatOff(site) || Date.parse(site.heat_off_at) > ended) return z;
      var copy = Object.assign({}, z, { type: 'sidewalk', heat_off: true });
      if (site.heat_off_at !== undefined) copy.heat_off_at = site.heat_off_at;
      return copy;
    });
  }

  // ---- Heat off (Matt, 12/23/26) ----
  // A site's heated walks are worked like sidewalks while its heat is off. The stored zone stays 'heated'.
  function heatOff(site) { return !!site && site.heat_off === true; }
  // When a storm is over, the time it ended: its newest start / end / reopen row when that is an end, else null.
  function stormEndedAt(stormRows, stormId) {
    var rows = inStorm(stormRows, stormId).filter(function (r) { return r.kind === 'start' || r.kind === 'end' || r.kind === 'reopen'; }).sort(bySeq);
    var last = rows.length ? rows[rows.length - 1] : null;
    return last && last.kind === 'end' ? last.at : null;
  }
  // The row the switch writes to put a Checked walk back to Not done: { state: 'none', heat: 'off' }, no `undoes`.
  // It is the walk's newest row, but it is not work: never a tap, and it cannot be undone.
  function isHeatRow(r) { return !!r && r.heat === 'off'; }
  // The walks a flip must put back: each live heated zone (the stored zones) at those sites now marked Checked.
  function heatResets(logRows, stormId, siteIds, zones) {
    var states = walkStates(logRows, stormId);
    return (zones || []).filter(function (z) {
      if (z.type !== 'heated' || z.archived === true || (siteIds || []).indexOf(z.site_id) === -1) return false;
      var r = states[walkKey(z.site_id, z.id)];
      return !!r && r.state === 'checked';
    }).map(function (z) { return { site_id: z.site_id, zone_id: z.id }; });
  }
  // Does a sheet say "Heat off" beside this walk? Never on a Checked one. row: the walk's newest row, or nothing. The
  // tap remembers (heat_off on its row), so the sheet still says so once the heat is back on, and a zone only retyped
  // to heated never claims it. Without the mark, only a site that went off before `until`, the end of the shift or pass
  // being printed: a night the heat was on keeps saying so after a later flip. A time nobody can read counts as off.
  function heatWasOff(walk, row, until) {
    if (row && row.state === 'checked') return false;
    if (row && row.heat_off === true) return true;
    return walk.heat_off === true && !(Date.parse(walk.heat_off_at) >= Date.parse(until));
  }

  // What a crew member walks at a site: its live sidewalk, hand and heated zones,
  // by name, then its curb items (they are done last, after the ease-up). A site
  // with none drawn gets one whole-site walk, so a site Matt has not mapped yet
  // can still be logged.
  function walksFor(siteId, zones) {
    var walks = (zones || []).filter(function (z) {
      return z.site_id === siteId && z.archived !== true && !isCurbZone(z) && (z.type === 'sidewalk' || z.type === 'hand' || z.type === 'heated');
    }).map(function (z) {
      var walk = { zone_id: z.id, type: z.type, name: z.name, new_concrete: z.new_concrete === true };
      if (z.heat_off === true) walk.heat_off = true;
      if (z.heat_off === true && z.heat_off_at !== undefined) walk.heat_off_at = z.heat_off_at;
      return walk;
    });
    walks.sort(byName);
    walks = walks.concat(curbItems(siteId, zones));
    if (!walks.length) return [{ zone_id: 'whole', type: 'sidewalk', name: 'Whole site', new_concrete: false }];
    return walks;
  }

  // New concrete (lime stripes): sand only, no salt. The Treated tap is still saved as `treated`; only the word
  // shown changes, here, in one place, for the phone, the route sheet and the server's sheets.
  var NO_SALT = 'Sand only, no salt';
  var STATE_WORDS = { cleared: 'Cleared', treated: 'Treated', checked: 'Checked', problem: 'Problem', none: 'Not done' };
  function stateWord(state, newConcrete) {
    if (state === 'treated' && newConcrete === true) return 'Sanded';
    return Object.prototype.hasOwnProperty.call(STATE_WORDS, state) ? STATE_WORDS[state] : state;
  }

  // Heated ground is checked, never treated; hand work is walked like a
  // sidewalk; storage and no_touch are never walked.
  function statesFor(type) {
    if (type === 'sidewalk' || type === 'hand') return ['cleared', 'treated', 'problem'];
    if (type === 'heated') return ['checked', 'problem'];
    return [];
  }

  // '' when the tap is allowed, otherwise the reason it is not.
  function checkTap(o) {
    var walk = (o && o.walk) || {};
    var allowed = statesFor(walk.type);
    if (!allowed.length) return 'This zone is not walked';
    // A phone that has not heard of a flip gets told which way it went.
    if (walk.heat_off === true && o.state === 'checked') return 'The heat is off there. Tap Cleared or Treated.';
    if (walk.type === 'heated' && (o.state === 'cleared' || o.state === 'treated')) return 'The heat is on there. Tap Checked.';
    if (allowed.indexOf(o.state) === -1) return 'That is not a state for this zone';
    if (o.state === 'problem' && !String(o.note || '').trim()) return 'Say what the problem is';
    return '';
  }

  // The newest start row names the current storm; end / reopen / snowing /
  // stopped move that storm only. A late row about an older storm is ignored.
  // night_on changes neither (it only affects filing: see shiftFor).
  function stormState(stormRows) {
    var s = { storm_id: null, open: false, snowing: false, check: false };
    (stormRows || []).slice().sort(bySeq).forEach(function (r) {
      if (r.kind === 'start') { s = { storm_id: r.storm_id, open: true, snowing: false, check: r.check === true }; return; }
      if (r.storm_id !== s.storm_id) return;
      // Check night (11/24/26): a start with check:true until a to_storm; to_storm on a plain storm does nothing.
      if (r.kind === 'to_storm') s.check = false;
      else if (r.kind === 'end') s.open = false;
      else if (r.kind === 'reopen') s.open = true;
      else if (r.kind === 'snowing') s.snowing = true;
      else if (r.kind === 'stopped') s.snowing = false;
    });
    return s;
  }

  function hourOf(iso) { return Number(String(iso).slice(11, 13)); }

  // Which shift a tap belongs to, decided on the server from its own clock.
  // Before 9 AM it is still the night that began the evening before. After 9
  // it is day, unless a night_on was logged that same local evening and has
  // already happened.
  function shiftFor(iso, stormRows) {
    if (hourOf(iso) < T.SHIFT_CUTOVER_HOUR) return T.shiftId('night', T.shiftDate(iso));
    var date = String(iso).slice(0, 10);
    var now = Date.parse(iso);
    var night = (stormRows || []).some(function (r) {
      return r.kind === 'night_on' &&
        String(r.at).slice(0, 10) === date &&
        hourOf(r.at) >= T.SHIFT_CUTOVER_HOUR &&
        Date.parse(r.at) <= now;
    });
    return T.shiftId(night ? 'night' : 'day', date);
  }

  // Newest row per walk for one storm. A 'none' row is an undo back to not
  // done; it stays in the map so siteDone can see it is not done.
  // ---- Check night (design 11/24/26) ----
  // A check night is a start row with check:true. "Make it a storm" writes a Log row
  // { site_id: '*', state: 'stormed' } (the cut) and a to_storm storm row; the start row keeps check:true.
  function isCheckNight(stormRows, stormId) {
    return (stormRows || []).some(function (r) { return r.kind === 'start' && r.storm_id === stormId && r.check === true; });
  }
  // The storm's first stormed row, or null.
  function checkCut(logRows, stormId) {
    var rows = inStorm(logRows, stormId).filter(function (r) { return r.site_id === '*' && r.state === 'stormed'; }).sort(bySeq);
    return rows.length ? rows[0] : null;
  }
  // Which kind of night a shift is: 'storm', 'check', or 'split' (the shift the cut falls in).
  function checkShift(logRows, stormRows, stormId, shiftId) {
    if (!isCheckNight(stormRows, stormId)) return 'storm';
    var cut = checkCut(logRows, stormId);
    if (!cut) return 'check';
    var a = T.shiftKey(shiftId), b = T.shiftKey(cut.shift_id);
    return a > b ? 'storm' : a < b ? 'check' : 'split';
  }
  // Was the site visited in the check part? An Arrived that stands, a typed time in, or a real tap,
  // among its rows before the cut (all rows when there is no cut). shiftId null = any shift.
  function checkVisited(logRows, stormRows, stormId, siteId, shiftId) {
    if (!isCheckNight(stormRows, stormId)) return false;
    var cut = checkCut(logRows, stormId);
    var rows = inStorm(logRows, stormId).filter(function (r) {
      return r.site_id === siteId && (shiftId == null || r.shift_id === shiftId) && (!cut || Number(r.seq) < Number(cut.seq));
    });
    return standingMarks(rows, 'arrived').length > 0 ||
      rows.some(function (r) { return r.zone_id === '*' && r.state === 'typed' && String(r.time_in == null ? '' : r.time_in).trim() !== ''; }) ||
      standingTypedPasses(rows).some(function (r) { return String(r.time_in == null ? '' : r.time_in).trim() !== ''; }) ||
      realTaps(rows).length > 0;
  }

  // ---- Clean again: passes (Part B1, Matt 10/4/26) ----
  // A Clean again row { zone_id: '*', state: 'again' } starts every walk at its
  // site over; the earlier pass stays in the Log. An 'again_undone' row (undoes:
  // the again row's id) puts the earlier pass back. '*' rows are never walks.
  // A 'stormed' row (site '*', "Make it a storm" on a check night) is a pass break at EVERY
  // site and cannot be undone (no 'stormed_undone' exists).
  function standingAgains(rows) {
    var undone = {};
    rows.forEach(function (r) { if (r.zone_id === '*' && r.state === 'again_undone' && r.undoes != null) undone[r.undoes] = true; });
    return rows.filter(function (r) { return r.zone_id === '*' && (r.state === 'again' || r.state === 'stormed') && !undone[r.id]; }).sort(bySeq);
  }
  function passRows(rows, siteId) {
    return rows.filter(function (r) { return r.site_id === siteId || (r.site_id === '*' && r.state === 'stormed'); });
  }

  // The site's current pass: its number, the again row that started it, and the
  // seq it starts after (0 for pass 1).
  function passInfo(logRows, stormId, siteId) {
    var ag = standingAgains(passRows(inStorm(logRows, stormId), siteId));
    var again = ag.length ? ag[ag.length - 1] : null;
    return { n: ag.length + 1, again: again, sinceSeq: again ? Number(again.seq) : 0 };
  }

  function walkStates(logRows, stormId) {
    var out = {}, rows = inStorm(logRows, stormId), since = {};
    standingAgains(rows).forEach(function (a) { since[a.site_id] = Number(a.seq); });
    // A site's cut is its own newest again or the storm's stormed row, whichever is later.
    rows.sort(bySeq).forEach(function (r) {
      if (r.zone_id === '*' || Number(r.seq) <= Math.max(since[r.site_id] || 0, since['*'] || 0)) return;
      out[walkKey(r.site_id, r.zone_id)] = r;
    });
    return out;
  }

  // Real taps among one site's rows: never a '*' row, never an undo row, never a heat row, never a
  // tap whose undo still stands (an undo that is itself undone gives it back).
  function realTaps(rows) {
    var undoneBy = {};
    rows.forEach(function (r) { if (r.zone_id !== '*' && r.undoes != null) (undoneBy[r.undoes] = undoneBy[r.undoes] || []).push(r); });
    function stands(r, depth) {
      return depth > 50 || !(undoneBy[r.id] || []).some(function (u) { return stands(u, depth + 1); });
    }
    return rows.filter(function (r) { return r.zone_id !== '*' && r.undoes == null && !isHeatRow(r) && stands(r, 0); });
  }

  // Clean again needs something done in the current pass first, so two quick
  // taps (two phones) never skip a pass.
  function checkAgain(logRows, stormId, siteId) {
    var since = passInfo(logRows, stormId, siteId).sinceSeq;
    var rows = inStorm(logRows, stormId).filter(function (r) { return r.site_id === siteId && Number(r.seq) > since; });
    return realTaps(rows).length ? null : 'Nothing to clean again yet';
  }

  // Typed passes (past-shift fill): a return visit typed from BuilderTrend, { zone_id: '*', state: 'typed_pass',
  // time_in, time_out } with the stored local minute 'YYYY-MM-DDTHH:MM'. It is never 'again', so it never resets
  // a walk and an old shell never reads it as Clean again. 'typed_pass_undone' (undoes: its id) takes one back.
  function standingTypedPasses(rows) {
    var undone = {};
    rows.forEach(function (r) { if (r.zone_id === '*' && r.state === 'typed_pass_undone' && r.undoes != null) undone[r.undoes] = true; });
    return rows.filter(function (r) { return r.zone_id === '*' && r.state === 'typed_pass' && !undone[r.id]; });
  }
  // The again row standing at a shift's start at a site (null = pass 1): the newest standing again / stormed row
  // below the shift's first row there. logRows should be one storm's rows.
  function headAgain(logRows, siteId, shiftId) {
    // A heat row is not work, so one written by day never moves which pass that shift starts in.
    var mine = (logRows || []).filter(function (r) { return r.site_id === siteId && r.shift_id === shiftId && !isHeatRow(r); });
    if (!mine.length) return null;
    var min = Math.min.apply(null, mine.map(function (r) { return Number(r.seq); }));
    var ag = standingAgains(passRows(logRows.filter(function (r) { return r.storm_id === mine[0].storm_id; }), siteId)).filter(function (a) { return Number(a.seq) < min; });
    return ag.length ? ag[ag.length - 1] : null;
  }
  function minuteKey(v) { return typeof v === 'string' ? v.slice(0, 16) : ''; }
  // Ruling R14: the pass_of values read exactly like 'first' at a site in a shift: 'first', the head's again id, and the id of the
  // first live segment the head folds into (R13). A typed row with one of them (or none) is the head's, wherever it is read.
  function firstLikeIds(logRows, siteId, shiftId) {
    var ids = { first: true };
    var mine = (logRows || []).filter(function (r) { return r.site_id === siteId && r.shift_id === shiftId; });
    if (!mine.length) return ids;
    var h = headAgain(logRows, siteId, shiftId);
    if (h) ids[h.id] = true;
    passSegments(logRows, mine[0].storm_id, siteId, shiftId).forEach(function (x) { if (x.foldsHead) ids[x.id] = true; });
    return ids;
  }
  function headTyped(r, ids) { return !r.pass_of || ids[r.pass_of] === true; }
  // One site's standing typed passes in one shift of one storm, by dated time_in (ties by seq).
  function typedPasses(logRows, stormId, siteId, shiftId) {
    var rows = inStorm(logRows, stormId).filter(function (r) { return r.site_id === siteId && r.shift_id === shiftId; });
    return standingTypedPasses(rows).sort(function (a, b) {
      var ka = minuteKey(a.time_in), kb = minuteKey(b.time_in);
      return ka < kb ? -1 : ka > kb ? 1 : bySeq(a, b);
    });
  }

  // Ruling R25: is this site in this shift FILLED (past-shift fill used on it)? True when the shift has a standing typed pass at the
  // site, or a typed Set-times row whose pass_of is not first-like (R14). A night nobody filled is false, and every reader (the route
  // sheet, siteClock, Copy for BT, Held, Set times' R40 check) then takes the path it took before past-shift fill, byte for byte.
  // Cheap (Minor 7): one pass over the site's rows in the shift; firstLikeIds (which lays out the passes) only when a typed row names a
  // pass other than 'first'.
  function isFilled(logRows, siteId, shiftId) {
    var rows = (logRows || []).filter(function (r) { return r.site_id === siteId && r.shift_id === shiftId && r.zone_id === '*'; });
    var undone = {}, named = false;
    rows.forEach(function (r) { if (r.state === 'typed_pass_undone' && r.undoes != null) undone[r.undoes] = true; });
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].state === 'typed_pass' && !undone[rows[i].id]) return true;
      if (rows[i].state === 'typed' && rows[i].pass_of && rows[i].pass_of !== 'first') named = true;
    }
    if (!named) return false;
    var ids = firstLikeIds(logRows, siteId, shiftId);
    return rows.some(function (r) { return r.state === 'typed' && !headTyped(r, ids); });
  }
  // Check night (design 11/24/26): a pass is a check pass when the shift is a check shift, or the shift the switch falls in (split) and
  // the pass began before the cut (a Clean again's seq, or 0 for the first pass). A typed pass is never a check pass. mode = checkShift(),
  // cut = checkCut() on a split night.
  function checkOfPass(seg, mode, cut) {
    return !seg.typed && (mode === 'check' || (mode === 'split' && (seg.again ? Number(seg.again.seq) : 0) < Number(cut.seq)));
  }
  // The passes a sheet (and Copy for BT) lays out: passSegments, with a made-up check pass first on a split night that has none (a site
  // with only Arrived / Left rows makes no pass). The made-up pass has no rows; it is a real window ending at the stormed row (Ruling
  // R7), so passClock is given this whole list.
  function sheetPasses(segs, mode, cut) {
    if (mode === 'split' && !segs.some(function (x) { return checkOfPass(x, mode, cut); })) {
      return [{ n: 1, id: 'check', again: null, typed: null, rows: [], synthetic: true }].concat(segs);
    }
    return segs;
  }

  // One site's rows in one shift, split at Clean again, numbered by the storm's
  // passes. A pass that began in an earlier shift still carries its again row.
  // Each pass has an `id` ('first', the again row's id, or the typed_pass row's id) and `typed` (the typed_pass
  // row or null). Live passes are found by seq as before; typed passes are then put in by time: a typed pass sits
  // after every live pass whose again `at` is not later than its time_in. A typed pass has no rows.
  function passSegments(logRows, stormId, siteId, shiftId) {
    var rows = passRows(inStorm(logRows, stormId), siteId).sort(bySeq);
    var ag = standingAgains(rows), byN = {};
    function nAt(seq) { return 1 + ag.filter(function (a) { return Number(a.seq) < seq; }).length; }
    function seg(n) { return (byN[n] = byN[n] || { n: n, id: 'first', again: null, typed: null, rows: [] }); }
    // A heat row joins a pass only behind a row for the same walk in this shift; alone it makes no pass.
    var held = {};
    rows.forEach(function (r) {
      if (r.shift_id !== shiftId || r.zone_id === '*') return;
      var n = nAt(Number(r.seq)), key = n + '|' + r.zone_id;
      if (isHeatRow(r) && !held[key]) return;
      held[key] = true;
      seg(n).rows.push(r);
    });
    ag.forEach(function (a) { if (a.shift_id === shiftId) seg(nAt(Number(a.seq)) + 1); });
    var live = Object.keys(byN).map(function (k) { var p = byN[k]; if (p.n > 1) { p.again = ag[p.n - 2]; p.id = p.again.id; } return p; })
      .sort(function (a, b) { return a.n - b.n; });
    var typed = typedPasses(logRows, stormId, siteId, shiftId);
    // A site with no live pass and no typed pass in this shift has no segments (single-pass sheets unchanged).
    if (!live.length && !typed.length) return live;
    // The shift's HEAD: the pass standing at the shift's start (its again row's id, or 'first'), with its storm number.
    // It is added (no rows) only when no live segment holds that number: never a made-up pass 1.
    // Ruling R13 (replaces R12's condition): a head with no walk rows in the shift is NOT a segment whenever the shift has a live
    // segment, typed passes or not: the FIRST live segment carries `foldsHead: true` and takes the head's evidence (its window opens
    // at the shift's start, so a standing Arrived / Left before the first Clean again is in it, and a typed Set-times row with no
    // pass_of / 'first' / the head's id / its own id is its), exactly as siteClock read them before passes existed. Adding a typed
    // pass never moves saved times. The head is listed on its own (no rows) only when the shift has no live segment and has typed
    // passes (with neither, the early return above leaves the site single-pass).
    // The head is headAgain's pass (the same one passClock reads), so a typed row is never given to two heads: the storm-wide
    // stormed row is not the site's own first row (on a split night a site whose rows all come after it is headed by it).
    var h = headAgain(rows, siteId, shiftId), hid = h ? h.id : 'first';
    var headN = h ? 2 + ag.indexOf(h) : 1;
    if (!live.some(function (p) { return p.n === headN; })) {
      if (live.length) live[0].foldsHead = true;
      else live.push({ n: headN, id: hid, again: h, typed: null, rows: [] });
    }
    if (!typed.length) return live;
    // Merge: each typed pass goes after the live passes whose again `at` is <= its time_in (the first pass has no at: always before).
    var out = [], ti = 0;
    live.forEach(function (p, i) {
      out.push({ p: p });
      var nextAt = i + 1 < live.length ? minuteKey(live[i + 1].again && live[i + 1].again.at) : null;
      while (ti < typed.length && (nextAt === null || nextAt > minuteKey(typed[ti].time_in))) {
        out.push({ t: typed[ti] }); ti++;
      }
    });
    // n: a live pass keeps its storm number plus the typed passes put before it; a typed pass is one after the pass before it.
    var added = 0, prevN = 0;
    return out.map(function (e) {
      var o;
      if (e.t) { added++; o = { n: prevN + 1, id: e.t.id, again: null, typed: e.t, rows: [] }; }
      else { o = e.p; o.n = e.p.n + added; }
      prevN = o.n;
      return o;
    });
  }

  // What a walk goes back to if `seq` is undone. Only the newest row on its
  // walk can be undone; the state is whatever the row before it said, and so is the
  // note (a walk undone back to 'problem' must keep what the problem was).
  function undoTarget(logRows, stormId, seq) {
    var rows = inStorm(logRows, stormId).sort(bySeq);
    var row = rows.filter(function (r) { return Number(r.seq) === Number(seq); })[0];
    if (!row) return { ok: false, reason: 'That tap is not in this storm' };
    if (isHeatRow(row)) return { ok: false, reason: 'That cannot be undone' };
    if (row.zone_id === '*') {
      if (row.state !== 'again') return { ok: false, reason: 'That cannot be undone' };
      // A depth row is a measuring-stick reading, not work: it never blocks the undo.
      // Nor is a site mark (Arrived, Left, a typed time): not work either.
      var atSite = rows.filter(function (r) { return r.site_id === row.site_id && r.state !== 'depth' && !isSiteMark(r) && !isTypedPassRow(r); });
      if (atSite[atSite.length - 1] !== row) return { ok: false, reason: 'Someone has tapped this site since' };
      return { ok: true, row: row, state: 'again_undone', note: '' };
    }
    var since = passInfo(rows, stormId, row.site_id).sinceSeq;
    if (Number(row.seq) <= since) return { ok: false, reason: 'That tap is from an earlier pass' };
    var key = walkKey(row.site_id, row.zone_id);
    var same = rows.filter(function (r) { return walkKey(r.site_id, r.zone_id) === key && Number(r.seq) > since; });
    var at = same.indexOf(row);
    if (at !== same.length - 1) return { ok: false, reason: 'Someone has tapped this walk since' };
    var prev = at === 0 ? null : same[at - 1];
    return { ok: true, row: row, state: prev ? prev.state : 'none', note: prev ? String(prev.note || '') : '' };
  }

  // ---- New snow since (callouts, Matt 10/4/26) ----
  // Where "new snow since the last cleaning" starts at one site, and the newest
  // depth reading after that point. The clock is, in order: the newest real tap
  // of the site's current pass (an undo is not work); else that pass's Clean
  // again row; else the storm's start row (a Storms-tab row, so fromSeq is 0:
  // Log seqs and Storms seqs are separate counters). A depth row
  // { zone_id: '*', state: 'depth', depth_in } is never a tap, so it never moves
  // the clock; it only counts while it is newer than the clock, so a tap or a
  // Clean again after a reading means the reading no longer applies.
  function snowSince(logRows, stormRows, stormId, siteId) {
    var rows = passRows(inStorm(logRows, stormId), siteId);
    var pass = passInfo(rows, stormId, siteId);
    var taps = realTaps(rows).filter(function (r) { return Number(r.seq) > pass.sinceSeq; }).sort(bySeq);
    var from = null, fromSeq = 0;
    if (taps.length) { var t = taps[taps.length - 1]; from = t.at; fromSeq = Number(t.seq); }
    else if (pass.again) { from = pass.again.at; fromSeq = Number(pass.again.seq); }
    else {
      var starts = (stormRows || []).filter(function (r) { return r.kind === 'start' && r.storm_id === stormId; }).sort(bySeq);
      if (starts.length) from = starts[starts.length - 1].at;
    }
    var depths = rows.filter(function (r) { return r.zone_id === '*' && r.state === 'depth' && Number(r.seq) > fromSeq; }).sort(bySeq);
    return { from: from, fromSeq: fromSeq, measured: depths.length ? depths[depths.length - 1] : null };
  }

  // ---- Open Problems (Matt, 10/4/26; one rule for the Problems box and the handoff) ----
  // A site's open Problems: a walk of the current pass whose newest row is a
  // Problem (pass null), and a walk whose newest row before the current pass is
  // a Problem while the current pass has not tapped that walk: carried, with the
  // pass it was found in (Clean again never hides a Problem). Newest first.
  // states: walkStates(logRows, stormId). Each: { row, pass }.
  function openProblems(logRows, stormId, siteId, states) {
    var rows = passRows(inStorm(logRows, stormId), siteId).sort(bySeq);
    var info = passInfo(rows, stormId, siteId), now = states || {}, found = [], seen = {}, before = {};
    rows.forEach(function (r) {
      if (r.zone_id === '*' || seen[r.zone_id]) return;
      seen[r.zone_id] = true;
      var cur = now[walkKey(siteId, r.zone_id)];
      if (cur && cur.state === 'problem') found.push({ row: cur, pass: null });
    });
    if (info.n >= 2) {
      rows.forEach(function (r) { if (r.zone_id !== '*' && Number(r.seq) <= info.sinceSeq) before[r.zone_id] = r; });
      Object.keys(before).forEach(function (z) {
        var r = before[z];
        if (r.state !== 'problem' || now[walkKey(siteId, z)]) return;
        found.push({ row: r, pass: passInfo(rows.filter(function (x) { return Number(x.seq) <= Number(r.seq); }), stormId, siteId).n });
      });
    }
    return found.sort(function (a, b) { return bySeq(b.row, a.row); });
  }

  // A zone's name on a line: its walk's name, else its zone record (archived
  // since), else 'Whole site' (a tap from before zones were drawn), else its id.
  function zoneName(siteId, zoneId, zones) {
    var w = walksFor(siteId, zones).filter(function (x) { return x.zone_id === zoneId; })[0];
    if (w) return String(w.name);
    var z = (zones || []).filter(function (x) { return x.id === zoneId; })[0];
    if (z) return String(z.name);
    // An old phone's tap on a curb item the site no longer shows (a No site): the item's own name, never the raw id.
    if (/^curbs-\d+$/.test(String(zoneId))) return 'Curbs';
    return zoneId === 'whole' ? 'Whole site' : String(zoneId);
  }

  function walkDone(siteId, w, states) {
    var r = (states || {})[walkKey(siteId, w.zone_id)];
    return !!r && DONE.indexOf(r.state) !== -1;
  }

  function siteDone(siteId, zones, states) {
    return walksFor(siteId, zones).every(function (w) { return walkDone(siteId, w, states); });
  }

  // ---- Touched (Matt, 10/8/26) ----
  // In a storm the crew works every site's sidewalks first and comes back for the curbs and the
  // rest when it eases. The first pass is the site's sidewalk and heated walks; a site is Touched
  // when every one of them is done. A site with no first pass (hand zones only) is Touched only
  // when Done; "Whole site" is a sidewalk walk, so there Touched = Done too.
  function firstPassWalks(siteId, zones) {
    return walksFor(siteId, zones).filter(function (w) { return w.type === 'sidewalk' || w.type === 'heated'; });
  }

  function siteTouched(siteId, zones, states) {
    var first = firstPassWalks(siteId, zones);
    if (!first.length) return siteDone(siteId, zones, states);
    return first.every(function (w) { return walkDone(siteId, w, states); });
  }

  // A site's word on the live view, the snow map and the route cards, in this order:
  // Done, Problem, Touched, "k of n walks", Not started.
  function siteWords(siteId, zones, states) {
    var walks = walksFor(siteId, zones);
    var rows = walks.map(function (w) { return (states || {})[walkKey(siteId, w.zone_id)]; }).filter(Boolean);
    if (siteDone(siteId, zones, states)) return 'Done';
    if (rows.some(function (r) { return r.state === 'problem'; })) return 'Problem';
    if (siteTouched(siteId, zones, states)) return 'Touched';
    var done = rows.filter(function (r) { return DONE.indexOf(r.state) !== -1; }).length;
    return done ? done + ' of ' + walks.length + ' walks' : 'Not started';
  }

  // How many of a site's walks are done, of how many: a handoff's "2 of 5 walks".
  function walkCount(siteId, zones, states) {
    var walks = walksFor(siteId, zones);
    return { done: walks.filter(function (w) { return walkDone(siteId, w, states); }).length, total: walks.length };
  }

  // ---- Day order (Part B2, Matt 10/4/26; shared here for the handoff 10/5/26) ----
  // Day shift lists ranked sites first (day_rank ascending, ties by their place
  // in the list), then the unranked in list order. A rank is a number; a blank,
  // a string, or a site the lookup does not know is unranked. Always a new
  // array: the input is never changed.
  function dayOrder(siteIds, siteById) {
    var items = (siteIds || []).map(function (id, i) {
      var site = (siteById || {})[id], r = site ? site.day_rank : null;
      return { id: id, i: i, rank: typeof r === 'number' && isFinite(r) ? r : null };
    });
    items.sort(function (a, b) {
      if (a.rank !== null && b.rank !== null) return a.rank - b.rank || a.i - b.i;
      if (a.rank !== null) return -1;
      if (b.rank !== null) return 1;
      return a.i - b.i;
    });
    return items.map(function (x) { return x.id; });
  }

  // done: sites Done; touched: sites Touched and not yet Done (the two never overlap).
  function routeProgress(siteIds, zones, states) {
    var done = 0, touched = 0;
    (siteIds || []).forEach(function (id) {
      if (siteDone(id, zones, states)) done++;
      else if (siteTouched(id, zones, states)) touched++;
    });
    return { done: done, touched: touched, total: (siteIds || []).length };
  }

  // First and last tap at a site in one shift, by seq.
  // Start/Finish count real taps only (Matt, 10/4/26: "a new guy mis-taps; an
  // undo is a correction, not work"): never an undo row, never a tap whose undo
  // still stands. An undo that is itself undone gives its tap back.
  // sinceSeq (optional): only taps after it -- one pass's times.
  function siteTimes(logRows, siteId, shiftId, sinceSeq) {
    var all = (logRows || []).filter(function (r) { return r.site_id === siteId && r.shift_id === shiftId; });
    var rows = realTaps(all).filter(function (r) { return Number(r.seq) > (sinceSeq || 0); }).sort(bySeq);
    return { start: rows.length ? rows[0].at : null, finish: rows.length ? rows[rows.length - 1].at : null };
  }

  // The standing rows of one mark kind ('arrived' or 'left') among rows: not undone, by the
  // same chain rule as realTaps (an undo that is itself undone gives its row back). Oldest first.
  function standingMarks(rows, kind) {
    var undoState = kind + '_undone', undoneBy = {};
    rows.forEach(function (r) {
      if (r.zone_id === '*' && r.state === undoState && r.undoes != null) (undoneBy[r.undoes] = undoneBy[r.undoes] || []).push(r);
    });
    function stands(r, depth) {
      return depth > 50 || !(undoneBy[r.id] || []).some(function (u) { return stands(u, depth + 1); });
    }
    return rows.filter(function (r) { return r.zone_id === '*' && r.state === kind && stands(r, 0); }).sort(bySeq);
  }

  // The newest standing Arrived / Left at a site in a shift: what an Undo of that button takes back.
  function markUndoTarget(logRows, stormId, siteId, shiftId, kind) {
    if (kind !== 'arrived' && kind !== 'left') return { ok: false, row: null, reason: 'That cannot be undone' };
    var rows = inStorm(logRows, stormId).filter(function (r) { return r.site_id === siteId && r.shift_id === shiftId; });
    var live = standingMarks(rows, kind);
    if (!live.length) return { ok: false, row: null, reason: kind === 'arrived' ? 'No Arrived to take back' : 'No Left to take back' };
    return { ok: true, row: live[live.length - 1], reason: '' };
  }

  // The latest STANDING tapped mark (Arrived or Left, by seq) at a site in a shift of one storm, or null (R38): what state the visit is in.
  function latestMark(logRows, stormId, siteId, shiftId) {
    var rows = inStorm(logRows, stormId).filter(function (r) { return r.site_id === siteId && r.shift_id === shiftId; });
    var all = standingMarks(rows, 'arrived').concat(standingMarks(rows, 'left')).sort(bySeq);
    return all.length ? all[all.length - 1] : null;
  }

  // Crew reminder (12/21/26): the Arrived a timed Left may still close, or null. It must be the latest standing mark in the shift, with no
  // typed Out over it and no Clean again or Make it a storm since (the Left's time would land in the wrong pass).
  function openVisit(logRows, stormId, siteId, shiftId) {
    var last = latestMark(logRows, stormId, siteId, shiftId);
    if (!last || last.state !== 'arrived') return null;
    if (siteClock(inStorm(logRows, stormId), siteId, shiftId).finishHow === 'typed') return null;
    return passInfo(logRows, stormId, siteId).sinceSeq > Number(last.seq) ? null : last;
  }

  // R45 (round C): the shift a Left is filed in. `current` is the shift the clock is in now; `before` and `before2` are the two shifts before it (the CALLER works
  // them out); `within(at)` is the caller's test that an Arrived tapped at `at` is still inside the 18 hour limit (this file does not read clocks).
  //   1. `current` when it holds a standing tapped Arrived, or a start the dispatcher TYPED (R31): the open visit is the current one;
  //   2. else the nearer of `before`, then `before2`, whose latest standing mark at the site (R43) is within(that mark's at), WHATEVER ITS KIND (R48):
  //      an Arrived is the open visit, so the Left is filed there; a Left is a visit just closed, so the same shift is returned and the caller's same-kind
  //      rule (siteMark_) finds that Left and answers it, writing nothing (a Retry, or a partner's phone that had not polled);
  //      a latest mark past the limit is not looked at: keep looking;
  //   3. else `current` (a Left with nothing within the limit to close or answer).
  // Only this storm's rows count. An Arrived is never filed here: it is always the current shift.
  function leftShift(logRows, stormId, siteId, current, before, before2, within) {
    if (markUndoTarget(logRows, stormId, siteId, current, 'arrived').ok) return current;
    var ours = inStorm(logRows, stormId);
    if (siteClock(ours, siteId, current).startHow === 'typed') return current;
    var cand = [before, before2];
    for (var i = 0; i < cand.length; i++) {
      if (!cand[i]) continue;
      var last = latestMark(logRows, stormId, siteId, cand[i]);
      if (last && within(last.at)) return cand[i];
    }
    return current;
  }

  function typedTime(v) { return typeof v === 'string' && v.trim() !== '' ? v : null; }

  // A site's start and finish in one shift, each side decided on its own:
  // 1. the newest typed row (by seq) with that side filled in (a blank side never erases an older time);
  // 2. else the tapped Arrived (the earliest standing one) / Left (the latest standing one), except that a Left
  //    with a later standing Arrived after it is not a finish: the crew is back on site (R38) and the visit is open;
  // 3. else the walk taps (siteTimes); 4. else nothing.
  // start / finish are the deciding row's own string (a tap's `at`, a typed local time), unchanged.
  // `how` is 'typed' | 'tapped' | 'walk' | null; `by` is the row's by_name (null for the walk taps).
  function siteClock(logRows, siteId, shiftId) {
    var rows = (logRows || []).filter(function (r) { return r.site_id === siteId && r.shift_id === shiftId; });
    // A typed row for a later pass (pass_of not first-like) belongs to that pass's clock (passClock), not this one. Only a FILLED shift
    // (Ruling R25) can have one; an unfilled shift reads every typed row, as before past-shift fill.
    var firstIds = isFilled(logRows, siteId, shiftId) ? firstLikeIds(logRows, siteId, shiftId) : null;
    var typed = rows.filter(function (r) { return r.zone_id === '*' && r.state === 'typed' && (!firstIds || headTyped(r, firstIds)); }).sort(bySeq);
    var arrived = standingMarks(rows, 'arrived'), left = standingMarks(rows, 'left');
    var walk = siteTimes(logRows, siteId, shiftId);
    function typedSide(field) {
      for (var i = typed.length - 1; i >= 0; i--) if (typedTime(typed[i][field]) !== null) return typed[i];
      return null;
    }
    // R38: the latest standing Left, unless a standing Arrived has a higher seq (a return visit is open: no finish, and no walk-tap finish either).
    var lastLeft = left.length ? left[left.length - 1] : null;
    var openAgain = !!lastLeft && arrived.length > 0 && Number(arrived[arrived.length - 1].seq) > Number(lastLeft.seq);
    function side(field, tapRow, walkAt, open) {
      var t = typedSide(field);
      if (t) return { at: t[field], how: 'typed', by: t.by_name == null ? null : t.by_name };
      if (open) return { at: null, how: null, by: null };
      if (tapRow) return { at: tapRow.at, how: 'tapped', by: tapRow.by_name == null ? null : tapRow.by_name };
      if (walkAt) return { at: walkAt, how: 'walk', by: null };
      return { at: null, how: null, by: null };
    }
    var s = side('time_in', arrived.length ? arrived[0] : null, walk.start);
    var f = side('time_out', lastLeft, walk.finish, openAgain);
    return { start: s.at, finish: f.at, startHow: s.how, finishHow: f.how, startBy: s.by, finishBy: f.by };
  }

  // One pass's start and finish at a site in one shift (seg = a passSegments entry).
  // A shift with ONE pass: exactly siteClock. A shift with more than one pass (Ruling R5): each pass has a WINDOW, from its
  // own start (a Clean again's `at`, a typed pass's time_in; the head's window opens at the shift's start) up to the next pass's
  // start in time order, and the tapped Arrived / Left marks belong to the pass whose window holds them. Per pass:
  //   In  = a typed row for the pass > the earliest standing Arrived in its window > the pass's first walk tap;
  //   Out = a typed row for the pass > the latest standing Left in its window > the pass's last walk tap,
  // except that a window whose latest standing Arrived is after its latest standing Left is an open visit (R38): no Out.
  // A typed pass starts from its own typed_pass times (it has no taps); a typed row with pass_of = its id replaces a side.
  // `typed` rows for the head are those with no pass_of, 'first', or the head's again id (a row for a later pass is not the head's).
  // `allSegs` (optional) is the whole list of the shift's passes when the caller has made one up that passSegments does not
  // know: the route sheet's check pass on a split night (Ruling R7), a real window that ends at the stormed row (by seq).
  function passClock(logRows, siteId, shiftId, seg, allSegs) {
    if (!seg) return siteClock(logRows, siteId, shiftId);
    var mine = (logRows || []).filter(function (r) { return r.site_id === siteId && r.shift_id === shiftId; });
    var segs = allSegs || (mine.length ? passSegments(logRows, mine[0].storm_id, siteId, shiftId) : []);
    var at = -1;
    segs.forEach(function (x, i) { if (x.id === seg.id) at = i; });
    if (segs.length <= 1 || at < 0) return siteClock(logRows, siteId, shiftId);

    var head = headAgain(logRows, siteId, shiftId), firstIds = firstLikeIds(logRows, siteId, shiftId);
    // Ruling R10: a typed row with no pass_of (or 'first') belongs to ONE segment: the real head when the list has one; the made-up
    // check pass only when no real segment is the head (on a split night headAgain can be the stormed row, so the storm pass is the head).
    // Rulings R12 / R13: a first segment marked foldsHead (the head has no rows of its own) is the head for this purpose; only
    // first in the list (a made-up check pass before it is then the head, as R10 says).
    var realHead = function (x, i) {
      return !x.synthetic && !x.typed && (x.id === 'first' || (!!head && x.id === head.id) || (x.foldsHead === true && i === 0));
    };
    var isHead = !seg.typed && (realHead(seg, at) || (seg.synthetic === true && !segs.some(realHead)));
    // A window edge is a pass's start: a live Clean again is a row with a seq, so a tapped mark is before it by SEQ (a Left at
    // 23:00:05 written before a Clean again at 23:00:40 is pass 1's); a typed pass has no row in the walk order, only a time_in, so a
    // mark is before it by MINUTE. A typed pass with no time_in has no edge (it takes no marks and cuts nothing).
    function edgeOf(x) {
      if (x.typed) return minuteKey(x.typed.time_in) === '' ? null : { typed: x.typed };
      return x.again ? { again: x.again } : null;
    }
    function before(r, edge) {
      return edge.again ? Number(r.seq) < Number(edge.again.seq) : minuteKey(r.at) < minuteKey(edge.typed.time_in);
    }
    // Ruling R26, the shipped R42 rule (Copy for BT, 11/11/26): at a live Clean again edge, when the latest standing tapped mark at or
    // below the again's seq is an Arrived, the crew was still on site when the pass began, so that one Arrived is the NEXT pass's.
    function carried(edge) {
      if (!edge || !edge.again || !mine.length) return null;
      var below = mine.filter(function (r) { return Number(r.seq) <= Number(edge.again.seq); });
      var last = latestMark(below, mine[0].storm_id, siteId, shiftId);
      return last && last.state === 'arrived' ? last.id : null;
    }
    var lo = at === 0 ? null : edgeOf(segs[at]), hi = null;
    for (var j = at + 1; j < segs.length; j++) { var e = edgeOf(segs[j]); if (e) { hi = e; break; } }
    var loCarry = carried(lo), hiCarry = carried(hi);
    function inWindow(r) {
      return (!lo || !before(r, lo) || r.id === loCarry) && (!hi || (before(r, hi) && r.id !== hiCarry));
    }

    var s = null, f = null, sHow = null, fHow = null, sBy = null, fBy = null;
    if (seg.typed) {
      var by = seg.typed.by_name == null ? null : seg.typed.by_name;
      if (typedTime(seg.typed.time_in) !== null) { s = seg.typed.time_in; sHow = 'typed'; sBy = by; }
      if (typedTime(seg.typed.time_out) !== null) { f = seg.typed.time_out; fHow = 'typed'; fBy = by; }
    } else {
      var arrived = standingMarks(mine, 'arrived').filter(inWindow), left = standingMarks(mine, 'left').filter(inWindow);
      var w = siteTimes(seg.rows || [], siteId, shiftId);
      var lastLeft = left.length ? left[left.length - 1] : null;
      var open = !!lastLeft && arrived.length > 0 && Number(arrived[arrived.length - 1].seq) > Number(lastLeft.seq);
      if (arrived.length) { s = arrived[0].at; sHow = 'tapped'; sBy = arrived[0].by_name == null ? null : arrived[0].by_name; }
      else if (w.start) { s = w.start; sHow = 'walk'; }
      if (open) { f = null; fHow = null; }
      else if (lastLeft) { f = lastLeft.at; fHow = 'tapped'; fBy = lastLeft.by_name == null ? null : lastLeft.by_name; }
      else if (w.finish) { f = w.finish; fHow = 'walk'; }
    }
    var typedRows = mine.filter(function (r) {
      if (r.zone_id !== '*' || r.state !== 'typed') return false;
      return isHead && !seg.typed ? (headTyped(r, firstIds) || r.pass_of === seg.id) : r.pass_of === seg.id;
    }).sort(bySeq);
    function newest(field) {
      for (var i = typedRows.length - 1; i >= 0; i--) if (typedTime(typedRows[i][field]) !== null) return typedRows[i];
      return null;
    }
    var ti = newest('time_in'), to = newest('time_out');
    if (ti) { s = ti.time_in; sHow = 'typed'; sBy = ti.by_name == null ? null : ti.by_name; }
    if (to) { f = to.time_out; fHow = 'typed'; fBy = to.by_name == null ? null : to.by_name; }
    return { start: s, finish: f, startHow: sHow, finishHow: fHow, startBy: sBy, finishBy: fBy };
  }

  function typedMinutes(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }

  // The site cards for one site and shift. Each person has one card (a
  // re-save replaces their own, nobody else's); minutes are summed over those
  // cards. A blank adds nothing, and a piece of equipment nobody logged stays
  // null: blank is "not recorded", not "zero minutes".
  // Machine lines: for each (type, operator) ONE card supplies all of that person's lines of that type: the card
  // whose lines for them have the greatest `since` (the entry made last, not the card saved last; a null since is
  // the card's seq). Lines naming them on any other card are `replaced`, never counted. Minutes saved the old way
  // (equipment.bobcat / snowrator / sweepster) name nobody, so they are added with no replacing.
  function visitTotals(visits, siteId, shiftId) {
    var rows = (visits || []).filter(function (v) { return v.site_id === siteId && v.shift_id === shiftId; }).sort(bySeq);
    var newest = {};
    rows.forEach(function (v) { newest[String(v.by_key || 'admin')] = v; });
    var cards = Object.keys(newest).map(function (k) { return newest[k]; });
    var minutes = {};
    EQUIPMENT.forEach(function (e) {
      var sum = null;
      cards.forEach(function (c) {
        var m = typedMinutes((c.equipment || {})[e]);
        if (m !== null) sum = (sum || 0) + m;
      });
      minutes[e] = sum;
    });

    // Group every machine line by (type, operator), remembering which card each came from.
    var groups = {}, order = [];
    cards.forEach(function (c) {
      if (!Array.isArray(c.machines)) return;
      c.machines.forEach(function (l, li) {
        if (!l || MACHINE_TYPES.indexOf(l.type) < 0) return;
        var since = l.since != null ? Number(l.since) : Number(c.seq);
        var key = l.type + '|' + String(l.operator_key);
        var g = groups[key];
        if (!g) { g = groups[key] = { type: l.type, byCard: {}, cardOrder: [] }; order.push(key); }
        var id = String(c.seq);
        if (!g.byCard[id]) { g.byCard[id] = { card: c, best: since, lines: [] }; g.cardOrder.push(id); }
        var e = g.byCard[id];
        if (since > e.best) e.best = since;
        e.lines.push({ line: l, since: since, idx: li });
      });
    });
    function shape(card, p, counted) {
      var l = p.line;
      var o = { type: l.type, unit: l.unit == null ? '' : l.unit, attachment: l.attachment || '', operator_key: l.operator_key,
        operator_name: l.operator_name == null ? '' : l.operator_name, minutes: Number(l.minutes) };
      if (counted) o.since = p.since;
      o.by_key = card.by_key == null ? 'admin' : card.by_key;
      o.by_name = card.by_name == null ? null : card.by_name;
      return o;
    }
    var counted = [], replaced = [];
    order.forEach(function (key) {
      var g = groups[key], win = null;
      g.cardOrder.forEach(function (id) {
        var e = g.byCard[id];
        if (!win || e.best > win.best || (e.best === win.best && Number(e.card.seq) > Number(win.card.seq))) win = e;
      });
      g.cardOrder.forEach(function (id) {
        var e = g.byCard[id];
        e.lines.forEach(function (p) {
          if (e === win) counted.push({ type: g.type, seq: Number(e.card.seq), idx: p.idx, out: shape(e.card, p, true) });
          else {
            var r = shape(e.card, p, false);
            r.replaced_by = win.card.by_name == null ? null : win.card.by_name;
            replaced.push(r);
          }
        });
      });
    });
    // Counted lines: Bobcats then Snowrators, each in card-seq order, then the card's own line order.
    // (Counted lines were collected group by group, so sort by the card's seq, then the line's own index in that card.)
    var lines = [];
    MACHINE_TYPES.forEach(function (t) {
      counted.map(function (c, i) { return { c: c, i: i }; })
        .filter(function (x) { return x.c.type === t; })
        .sort(function (x, y) { return (x.c.seq - y.c.seq) || (x.c.idx - y.c.idx); })
        .forEach(function (x) { lines.push(x.c.out); });
    });
    lines.forEach(function (l) {
      if (isFinite(l.minutes)) minutes[l.type] = (minutes[l.type] || 0) + l.minutes;
    });
    return { cards: cards, minutes: minutes, lines: lines, replaced: replaced };
  }

  // ---- Site done / Site treated (Matt, 11/13/26) ----
  // One tap writes every walk at a site that still needs it, all under one batch id, so one Undo takes the whole
  // tap back. The server and the phone call these same functions on the crew's walks.
  function isCurbItem(walk) { return /^curbs-\d+$/.test(String(walk && walk.zone_id)); }
  function isBatchId(s) { return typeof s === 'string' && /^B-[A-Za-z0-9]{6,40}$/.test(s); }

  // [{ zone_id, state }] one tap writes, in walksFor order, from the site's current pass; a heat-off walk's entry also
  // carries heat_off: true, for its row. 'done': a sidewalk or
  // hand walk -> cleared, a heated walk -> checked, never a curb item, never a walk already cleared / treated /
  // checked / problem. 'treated': a sidewalk or hand walk not yet treated and not a problem -> treated; never
  // heated, never a curb item. A walk whose newest row is an undo back to none is not done.
  function siteTapWalks(logRows, stormId, siteId, zones, kind) {
    if (kind !== 'done' && kind !== 'treated') return [];
    var states = walkStates(logRows, stormId), out = [];
    function add(w, state) {
      var e = { zone_id: w.zone_id, state: state };
      if (w.heat_off === true) e.heat_off = true;
      out.push(e);
    }
    walksFor(siteId, zones).forEach(function (w) {
      if (isCurbItem(w)) return;
      var r = states[walkKey(siteId, w.zone_id)], cur = r ? r.state : 'none';
      if (kind === 'done') {
        if (DONE.indexOf(cur) !== -1 || cur === 'problem') return;
        add(w, w.type === 'heated' ? 'checked' : 'cleared');
      } else {
        if (w.type === 'heated' || cur === 'treated' || cur === 'problem') return;
        add(w, 'treated');
      }
    });
    return out;
  }

  // What undoing one batch does. targets: its tap rows undoTarget accepts (the newest on their walk, this pass);
  // before: rows whose walk's newest row is already an undo of that very row, or a heat row (the flip put the walk
  // back to Not done); kept: the rest (tapped since, or an earlier pass).
  function batchUndo(logRows, stormId, batch) {
    var rows = inStorm(logRows, stormId).sort(bySeq), newest = walkStates(logRows, stormId);
    var res = { targets: [], kept: 0, before: 0 };
    rows.filter(function (r) { return r.batch === batch && r.undoes == null; }).forEach(function (r) {
      var t = undoTarget(logRows, stormId, r.seq);
      if (t.ok) { res.targets.push({ row: r, state: t.state, note: t.note }); return; }
      var n = newest[walkKey(r.site_id, r.zone_id)];
      if (n && (n.undoes === r.id || isHeatRow(n))) res.before++; else res.kept++;
    });
    return res;
  }

  // The site's newest batch (by its newest row) in the current pass that still has something to undo, or null.
  function siteBatch(logRows, stormId, siteId) {
    var since = passInfo(logRows, stormId, siteId).sinceSeq, by = {};
    inStorm(logRows, stormId).forEach(function (r) {
      if (r.site_id !== siteId || r.batch == null || r.undoes != null || Number(r.seq) <= since) return;
      var b = by[r.batch];
      if (!b || Number(r.seq) > Number(b.seq)) by[r.batch] = r;
    });
    var order = Object.keys(by).sort(function (a, b) { return Number(by[b].seq) - Number(by[a].seq); });
    for (var i = 0; i < order.length; i++) {
      var standing = batchUndo(logRows, stormId, order[i]).targets.length;
      if (standing > 0) {
        var last = by[order[i]];
        return { batch: order[i], kind: last.state === 'treated' ? 'treated' : 'done', at: last.at, by_name: last.by_name, standing: standing };
      }
    }
    return null;
  }

  // A site's row numbers from its Site cards (visitTotals(...).cards).
  // Blank (missing, '', non-number) is none; 0 is a reading.
  var BAG_LB = 50, BUCKET_LB = 75;
  function cardNum_(v) {
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
    if (typeof v === 'string' && v.trim() === '') return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function cardSums(cards) {
    var depth = null, bags = null, buckets = null, yes = false, no = false;
    (cards || []).forEach(function (c) {
      c = c || {};
      var d = cardNum_(c.depth_in);
      if (d !== null && (depth === null || d > depth)) depth = d;
      var b = cardNum_(c.ice_melt_bags);
      if (b !== null) bags = (bags || 0) + b;
      var k = cardNum_(c.sand_buckets);
      if (k !== null) buckets = (buckets || 0) + k;
      if (c.shoveled === true) yes = true;
      else if (c.shoveled === false) no = true;
    });
    return { depth: depth, shoveled: yes ? 'Y' : (no ? 'N' : ''), bags: bags, buckets: buckets };
  }

  // Crew reminder (12/21/26): the newest counted card at a site in a shift that holds a bag or bucket number (0 is one), or null.
  function amountsSaved(visits, stormId, siteId, shiftId) {
    var found = visitTotals(inStorm(visits, stormId), siteId, shiftId).cards.filter(function (c) {
      return cardNum_(c.ice_melt_bags) !== null || cardNum_(c.sand_buckets) !== null;
    }).sort(bySeq);
    return found.length ? found[found.length - 1] : null;
  }

  // Should the phone ask what was put down? A walk was tapped there this shift and nobody saved a number. Never where
  // every walk is heated (curb items do not count): nothing goes down there. `walks` is walksFor(...).
  function needsAmounts(logRows, visits, stormId, siteId, shiftId, walks) {
    if (siteTimes(inStorm(logRows, stormId), siteId, shiftId).start === null) return false;
    if (amountsSaved(visits, stormId, siteId, shiftId)) return false;
    var plain = (walks || []).filter(function (w) { return !isCurbItem(w); });
    return !(plain.length && plain.every(function (w) { return w.type === 'heated'; }));
  }

  // For BT: the standing "BT posted" mark of a site and pass. BtPosts rows are
  // never edited; among this storm's rows for this site and pass (since = the
  // Log seq the pass began after) the highest seq decides.
  var BT_POST_KINDS = ['posted', 'unposted'];
  function btPostedMark(rows, stormId, siteId, since) {
    var mine = (rows || []).filter(function (r) {
      return r.storm_id === stormId && r.site_id === siteId && Number(r.since) === Number(since);
    }).sort(bySeq);
    var last = mine.length ? mine[mine.length - 1] : null;
    return last && last.kind === 'posted' ? last : null;
  }

  return { cardSums: cardSums, BAG_LB: BAG_LB, BUCKET_LB: BUCKET_LB, isCurbItem: isCurbItem, isBatchId: isBatchId, siteTapWalks: siteTapWalks, batchUndo: batchUndo, siteBatch: siteBatch, walkKey: walkKey, walksFor: walksFor, statesFor: statesFor, checkTap: checkTap, stormState: stormState, isCheckNight: isCheckNight, checkCut: checkCut, checkShift: checkShift, checkVisited: checkVisited,
    shiftFor: shiftFor, walkStates: walkStates, undoTarget: undoTarget, siteDone: siteDone,
    routeProgress: routeProgress, siteTimes: siteTimes, passInfo: passInfo, checkAgain: checkAgain, passSegments: passSegments, visitTotals: visitTotals, MACHINE_TYPES: MACHINE_TYPES, ATTACHMENTS: ATTACHMENTS, MACHINES_MAX: MACHINES_MAX, MACHINE_UNIT_MAX: MACHINE_UNIT_MAX,
    machineLabel: machineLabel, attachmentLabel: attachmentLabel, machineName: machineName, machineProblem: machineProblem, sameLine: sameLine, stampMachines: stampMachines, snowSince: snowSince,
    realTaps: realTaps, walkCount: walkCount, dayOrder: dayOrder, openProblems: openProblems, zoneName: zoneName,
    stateWord: stateWord, NO_SALT: NO_SALT, CURB_ROLLUP: CURB_ROLLUP, isCurbZone: isCurbZone, crewCurbs: crewCurbs, crewZones: crewZones, curbItems: curbItems, curbSummary: curbSummary, zoneWalkId: zoneWalkId,
    firstPassWalks: firstPassWalks, siteTouched: siteTouched, siteWords: siteWords,
    SITE_MARKS: SITE_MARKS, isSiteMark: isSiteMark, isTypedPassRow: isTypedPassRow, firstLikeIds: firstLikeIds, isFilled: isFilled, checkOfPass: checkOfPass, sheetPasses: sheetPasses, siteClock: siteClock, passClock: passClock, typedPasses: typedPasses, markUndoTarget: markUndoTarget, latestMark: latestMark, openVisit: openVisit, leftShift: leftShift,
    heatOff: heatOff, stormEndedAt: stormEndedAt, isHeatRow: isHeatRow, heatResets: heatResets, heatWasOff: heatWasOff,
    BT_POST_KINDS: BT_POST_KINDS, btPostedMark: btPostedMark, amountsSaved: amountsSaved, needsAmounts: needsAmounts };
});
