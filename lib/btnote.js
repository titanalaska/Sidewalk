(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./shiftlog'));
  else root.SnowBtNote = factory(root.CrewShiftLog);
})(this, function (L) {
  'use strict';

  // The "Copy for BT" text for one site and shift (Matt, 10/3/26). The app only
  // writes the text: the lead pastes it into BuilderTrend and posts as
  // themselves, photos and all. Nothing here, or anywhere, talks to BT.
  //
  // Walk states are the storm's current ones (what the site really looks like
  // now); times, depth, materials and minutes are this shift's.

  var STATES = [['cleared', 'Cleared'], ['treated', 'Treated'], ['sanded', 'Sanded'], ['checked', 'Checked'], ['none', 'Not done']];
  // Old-shape minutes (equipment.snowrator / bobcat / sweepster on a card): they print with the site's unit text, as before.
  var OLD_SHAPE = ['snowrator', 'bobcat', 'sweepster'];

  // "2026-12-04T23:55:00.000-09:00" -> "11:55 PM", read off the string itself so
  // the answer never depends on the phone's time zone.
  function clock(iso) {
    if (!iso) return '';
    var h = Number(iso.slice(11, 13)), m = iso.slice(14, 16);
    return (h % 12 === 0 ? 12 : h % 12) + ':' + m + (h < 12 ? ' AM' : ' PM');
  }

  function blank(v) { return v === null || v === undefined || String(v).trim() === ''; }

  // o: {site, zones, storm_id, log, visits, storms}
  function btNote(o, shiftId) {
    var site = o.site, stormLog = (o.log || []).filter(function (r) { return r.storm_id === o.storm_id; });
    // The latest pass only (Clean again, 10/4/26): one BuilderTrend visit per pass.
    var since = L.passInfo(stormLog, o.storm_id, site.id).sinceSeq;
    var siteLog = stormLog.filter(function (r) { return r.site_id === site.id; });
    var newest = {};
    siteLog.filter(function (r) { return Number(r.seq) > since; })
      .sort(function (a, b) { return Number(a.seq) - Number(b.seq); })
      .forEach(function (r) { newest[r.zone_id] = r; });

    // New concrete (R7): a treated striped walk is listed as Sanded (CrewShiftLog.stateWord), the same word the crew read on the Storm tab.
    // Check night (design 11/24/26): in a check pass at a visited site, a walk nobody tapped is Checked, as the route sheet says.
    // The latest pass is a check pass when the shift is a check shift, or the shift the switch falls in and the pass began before it.
    var mode = L.checkShift(o.log || [], o.storms, o.storm_id, shiftId), cut = mode === 'split' ? L.checkCut(o.log || [], o.storm_id) : null;
    var isCheck = mode === 'check' || (mode === 'split' && since < Number(cut.seq));
    var derived = isCheck && L.checkVisited(o.log || [], o.storms, o.storm_id, site.id, shiftId);
    var groups = {}, problems = [], striped = {};
    L.walksFor(site.id, o.zones).forEach(function (w) {
      var r = newest[w.zone_id], state = r ? r.state : 'none';
      if (state === 'none' && derived) state = 'checked';
      striped[w.zone_id] = w.new_concrete === true;
      if (state === 'treated' && L.stateWord(state, w.new_concrete) === 'Sanded') state = 'sanded';
      if (state === 'problem') problems.push(w.name + (blank(r.note) ? '' : ' (' + String(r.note).trim() + ')'));
      else (groups[state] = groups[state] || []).push(w.name);
    });
    var walks = STATES.filter(function (s) { return groups[s[0]]; })
      .map(function (s) { return s[1] + ': ' + groups[s[0]].join(', ') + '.'; });
    if (problems.length) walks.push('Problem: ' + problems.join('; ') + '.');

    var lines = [walks.join(' ')];
    // Site cards are one per person per SHIFT, not per pass: with two passes in this
    // shift the card lines say so, so nobody posts the same minutes twice (Matt 10/4/26).
    var segs = L.passSegments(stormLog, o.storm_id, site.id, shiftId);
    var tag = segs.length > 1 ? ' (this shift, all passes)' : '';
    var thisShift = siteLog.filter(function (r) { return r.shift_id === shiftId && Number(r.seq) > since; });
    // Plain walks keep "Treated while still snowing."; a warned striped walk reads "Sanded while still snowing." (both lines when both were warned).
    var warned = thisShift.filter(function (r) { return r.snowing_warned === true; });
    if (warned.some(function (r) { return !striped[r.zone_id]; })) lines.push('Treated while still snowing.');
    if (warned.some(function (r) { return striped[r.zone_id]; })) lines.push('Sanded while still snowing.');

    var cards = L.visitTotals((o.visits || []).filter(function (v) { return v.storm_id === o.storm_id; }), site.id, shiftId);
    var depths = cards.cards.map(function (c) { return c.depth_in; }).filter(function (d) { return !blank(d); }).map(Number)
      .sort(function (a, b) { return a - b; });
    if (depths.length) lines.push('Depth: ' + (depths[0] === depths[depths.length - 1] ? depths[0] : depths[0] + '-' + depths[depths.length - 1]) + '"' + tag);
    // Shoveled, ice melt and sand (Matt, 11/25/26): one line from the SAME sums the printed sheet reads (cardSums), never re-added here.
    var sums = L.cardSums(cards.cards), extras = [];
    if (sums.bags !== null) extras.push('Ice melt: ' + sums.bags + (sums.bags === 1 ? ' bag' : ' bags') + ' (' + sums.bags * L.BAG_LB + ' lb).');
    if (sums.buckets !== null) extras.push('Sand: ' + sums.buckets + (sums.buckets === 1 ? ' bucket' : ' buckets') + ' (' + sums.buckets * L.BUCKET_LB + ' lb).');
    if (sums.shoveled === 'Y') extras.push('Shoveled.');
    else if (sums.shoveled === 'N') extras.push('Not shoveled.');
    if (extras.length) lines.push(extras.join(' ') + tag);
    var mats = cards.cards.map(function (c) { return c.materials_used; }).filter(function (m) { return !blank(m); })
      .map(function (m) { return String(m).trim(); });
    if (mats.length) lines.push('Materials: ' + mats.join('; ') + tag);
    var units = site.units || {};
    // Equipment (machines spec, 11/24/26): the counted machine lines first ("Bobcat BC5 Snowblower 106 min", no names), then the
    // old-shape minutes by type with the site's unit text, then the walk-behind blower. An old-shape sum is the cards' OWN
    // equipment values added up, never visitTotals().minutes (that one mixes the counted lines in).
    function oldSum(key) {
      var sum = null;
      cards.cards.forEach(function (c) {
        var v = (c.equipment || {})[key];
        if (blank(v) || !isFinite(Number(v))) return;
        sum = (sum || 0) + Number(v);
      });
      return sum;
    }
    function part(parts) { return parts.filter(function (p) { return !blank(p); }).map(function (p) { return String(p).trim(); }).join(' '); }
    var used = (cards.lines || []).map(function (l) {
      return part([L.machineName(l.type, l.unit), l.minutes + ' min']);
    });
    OLD_SHAPE.forEach(function (k) {
      var m = oldSum(k);
      if (m !== null) used.push(part([L.machineName(k, units[k]), m + ' min']));
    });
    var blower = oldSum('blower');
    if (blower !== null) used.push(L.machineLabel('blower') + ' ' + blower + ' min');
    if (used.length) lines.push('Equipment: ' + used.join(', ') + tag);

    // The whole storm's rows at this site, so an undo filed in the next shift still counts.
    var t = L.siteTimes(siteLog, site.id, shiftId, since);
    // Time In / Out (times, 11/10/26): a side that was typed or tapped (Arrived / Left) is siteClock's, the same value the
    // Storm tab's line and the Site card show, over this one storm's rows; a side that is neither keeps what this note always
    // printed (the latest pass's first and last walk tap), as the route sheet's heading does.
    // A pass reads only the marks filed AFTER it began (R38): a Left tapped before Clean again is the earlier visit's, and a pass with no
    // mark of its own falls back to its walk taps, exactly as it did before the Arrived / Left buttons existed.
    // R42: plus the Arrived of a visit still OPEN when the pass began: when the latest standing tapped mark at or below sinceSeq is an Arrived, the
    // crew is still on site (the lead tapped Clean again, or the crew tapped Arrived just before it), so that one Arrived is this pass's. A typed
    // row at or below sinceSeq stays out: it is the earlier visit's.
    var below = stormLog.filter(function (r) { return Number(r.seq) <= since; });
    var openIn = L.latestMark(below, o.storm_id, site.id, shiftId);
    var keep = openIn && openIn.state === 'arrived' ? openIn.id : null;
    var clk = L.siteClock(stormLog.filter(function (r) { return !L.isSiteMark(r) || Number(r.seq) > since || r.id === keep; }), site.id, shiftId);
    var marked = function (how) { return how === 'typed' || how === 'tapped'; };
    // How each side was entered (I4): 'typed' (and who typed it), 'tapped', 'walk' (a walk tap), or null; the post marks a typed side.
    var inHow = marked(clk.startHow) ? clk.startHow : (t.start ? 'walk' : null), outHow = marked(clk.finishHow) ? clk.finishHow : (t.finish ? 'walk' : null);
    var res = { text: lines.join('\n'),
      timeIn: clock(marked(clk.startHow) ? clk.start : t.start), timeOut: clock(marked(clk.finishHow) ? clk.finish : t.finish),
      inHow: inHow, inBy: inHow === 'typed' && clk.startBy ? clk.startBy : null,
      outHow: outHow, outBy: outHow === 'typed' && clk.finishBy ? clk.finishBy : null };
    // Past-shift fill (12/15/26, Task 8, R23, R25): only a FILLED shift (a typed pass, or Set times on a later pass: CrewShiftLog.isFilled, the
    // gate the route sheet uses) gets one In / Out per pass. A shift nobody filled keeps exactly the text and times above (the shipped R38 /
    // R42 rule): billing must not lose tapped time on nights that exist today. A filled shift's passes each read the SAME passClock the route
    // sheet prints (storm-wide numbers, R3), over the same list (sheetPasses: a split night's made-up check pass first, R7), and the note ends
    // with one "Pass N: In t · Out t" line per pass. The single Time In / Out change only when the LATEST pass is a typed one (then it is that pass's).
    if (L.isFilled(stormLog, site.id, shiftId)) {
      var all = L.sheetPasses(segs, mode, cut);
      res.passes = all.map(function (seg) {
        var pc = L.passClock(stormLog, site.id, shiftId, seg, all);
        return { n: seg.n, id: seg.id, typed: !!seg.typed, timeIn: clock(pc.start), timeOut: clock(pc.finish),
          inHow: pc.startHow, inBy: pc.startHow === 'typed' && pc.startBy ? pc.startBy : null,
          outHow: pc.finishHow, outBy: pc.finishHow === 'typed' && pc.finishBy ? pc.finishBy : null };
      });
      var lastP = res.passes[res.passes.length - 1];
      if (lastP.typed) {
        res.timeIn = lastP.timeIn; res.timeOut = lastP.timeOut;
        res.inHow = lastP.inHow; res.inBy = lastP.inBy; res.outHow = lastP.outHow; res.outBy = lastP.outBy;
      } else {
        // The latest pass is live, but Matt typed a side ON it with Set times (pass_of = its id): that typed side is this pass's, so the
        // single Time In / Out say it too, never a tapped or walk time the Pass line has replaced. Untyped sides keep the old rule.
        if (lastP.inHow === 'typed') { res.timeIn = lastP.timeIn; res.inHow = 'typed'; res.inBy = lastP.inBy; }
        if (lastP.outHow === 'typed') { res.timeOut = lastP.timeOut; res.outHow = 'typed'; res.outBy = lastP.outBy; }
      }
      res.text += '\n' + res.passes.map(function (p) {
        return 'Pass ' + p.n + ': ' + (p.timeIn ? 'In ' + p.timeIn : 'In missing') + ' \u00b7 ' + (p.timeOut ? 'Out ' + p.timeOut : 'Out missing');
      }).join('\n');
    }
    return res;
  }

  // The Job Name row (spec, Matt 11/18/26): BT's job list is a pick, so the row is a hint to read. The site's BT job name when Matt has
  // typed one (Sites tab, Edit); with none, the site's own name and address, so the person can find the job in BT's list. Never a
  // guess: one address can sit under two BT jobs.
  function jobHint(site) {
    site = site || {};
    if (typeof site.bt_job === 'string' && site.bt_job.trim() !== '') return 'pick: ' + site.bt_job.trim();
    var name = blank(site.name) ? '' : String(site.name).trim();
    return 'pick the job for: ' + name + (blank(site.address) ? '' : ', ' + String(site.address).trim());
  }

  // One row per BuilderTrend daily-log box (the For BT panel), in BT's order: { id, box, kind: 'copy' | 'pick', value, how, by }.
  // o is btNote's o plus post: the fresh post for this shift, or null (the caller decides freshness). Notes and the two times are
  // btNote's own answer. The machine and material rows (R8, 11/28/26) are worked out from the SAME helpers, pieces and words as
  // btNote's Equipment, Ice melt / Sand and Materials lines (btNote itself is not edited: the spec), so the panel and the note
  // hand over one set of numbers; test/btrows.test.js holds every row against the note's own lines.
  function btRows(o, shiftId) {
    var site = o.site, note = btNote(o, shiftId);
    var stormLog = (o.log || []).filter(function (r) { return r.storm_id === o.storm_id; });
    var since = L.passInfo(stormLog, o.storm_id, site.id).sinceSeq;
    var newest = {};
    stormLog.filter(function (r) { return r.site_id === site.id && Number(r.seq) > since; })
      .sort(function (a, b) { return Number(a.seq) - Number(b.seq); })
      .forEach(function (r) { newest[r.zone_id] = r; });
    // Issues or Delays: the walks this pass left on Problem, each with its note, as the note's Problem: line lists them.
    var problems = [];
    L.walksFor(site.id, o.zones).forEach(function (w) {
      var r = newest[w.zone_id];
      if (r && r.state === 'problem') problems.push(w.name + (blank(r.note) ? '' : ' (' + String(r.note).trim() + ')'));
    });
    var tag = L.passSegments(stormLog, o.storm_id, site.id, shiftId).length > 1 ? ' (this shift, all passes)' : '';
    var cards = L.visitTotals((o.visits || []).filter(function (v) { return v.storm_id === o.storm_id; }), site.id, shiftId);

    // Material Delivered: the note's ice melt and sand pieces (cardSums, the printed sheet's own sums), then everyone's Materials used.
    var sums = L.cardSums(cards.cards), mats = [];
    if (sums.bags !== null) mats.push('Ice melt: ' + sums.bags + (sums.bags === 1 ? ' bag' : ' bags') + ' (' + sums.bags * L.BAG_LB + ' lb)');
    if (sums.buckets !== null) mats.push('Sand: ' + sums.buckets + (sums.buckets === 1 ? ' bucket' : ' buckets') + ' (' + sums.buckets * L.BUCKET_LB + ' lb)');
    cards.cards.forEach(function (c) { if (!blank(c.materials_used)) mats.push(String(c.materials_used).trim()); });

    // Equipment Hours: the note's Equipment items, word for word: each counted machine line (machineName + minutes; no names, and no
    // attachment since noattach-1, even on a line saved with one), then the old-shape minutes by type with the site's unit text, then
    // the walk-behind blower. Equipment Used: the same
    // machines by name only (a pick: BT lists fleet numbers), each once.
    var units = site.units || {};
    function oldSum(key) {
      var sum = null;
      cards.cards.forEach(function (c) {
        var v = (c.equipment || {})[key];
        if (blank(v) || !isFinite(Number(v))) return;
        sum = (sum || 0) + Number(v);
      });
      return sum;
    }
    function part(parts) { return parts.filter(function (p) { return !blank(p); }).map(function (p) { return String(p).trim(); }).join(' '); }
    var hours = [], used = [];
    function machine(name, item) { hours.push(item); if (used.indexOf(name) === -1) used.push(name); }
    (cards.lines || []).forEach(function (l) {
      var name = L.machineName(l.type, l.unit);
      machine(name, part([name, l.minutes + ' min']));
    });
    OLD_SHAPE.forEach(function (k) {
      var m = oldSum(k), name = L.machineName(k, units[k]);
      if (m !== null) machine(name, part([name, m + ' min']));
    });
    var blower = oldSum('blower');
    if (blower !== null) machine(L.machineLabel('blower'), L.machineLabel('blower') + ' ' + blower + ' min');

    // Crew On-site: every route of the post that holds this site, its leads first (route order), then its members, nobody twice.
    var names = [], seen = {};
    if (o.post && o.post.routes) {
      var mine = o.post.routes.filter(function (r) { return (r.sites || []).some(function (s) { return s.id === site.id; }); });
      var ids = mine.map(function (r) { return r.lead; }).filter(function (id) { return id; });
      mine.forEach(function (r) { (r.members || []).forEach(function (id) { ids.push(id); }); });
      ids.forEach(function (id) {
        var p = (o.post.people || {})[id];
        if (seen[id] || !p || blank(p.name)) return;
        seen[id] = true; names.push(String(p.name).trim());
      });
    }

    function r(id, box, kind, value) { return { id: id, box: box, kind: kind, value: value, how: null, by: null }; }
    var out = r('out', 'Time Out', 'copy', note.timeOut), inn = r('in', 'Time In', 'copy', note.timeIn);
    if (note.outHow === 'typed') { out.how = 'typed'; out.by = note.outBy; }
    if (note.inHow === 'typed') { inn.how = 'typed'; inn.by = note.inBy; }
    var rows = [r('title', 'Title', 'copy', 'Snow removal - sidewalks'), r('job', 'Job Name', 'pick', jobHint(site)),
      r('notes', 'Notes', 'copy', note.text)];
    if (problems.length) rows.push(r('issues', 'Issues or Delays', 'copy', problems.join('; ')));
    if (names.length) rows.push(r('crew', 'Crew On-site', 'pick', 'pick: ' + names.join(', ')));
    rows.push(r('equipment', 'Equipment Used', 'pick', 'pick: ' + (used.length ? used.join(', ') : 'None')),
      r('hours', 'Equipment Hours', 'copy', hours.length ? hours.join(', ') + tag : ''),
      r('materials', 'Material Delivered', 'copy', mats.length ? mats.join('; ') + tag : ''), out, inn);
    // More than one pass in the shift: the panel's pass choice reads this (each pass's own In / Out, the same words the note's lines use).
    if (note.passes) rows.passes = note.passes;
    return rows;
  }
  return { btNote: btNote, btRows: btRows, jobHint: jobHint, clock: clock };
});
