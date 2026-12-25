(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./time'), require('./board'), require('./shiftlog'), require('./clock'));
  else root.CrewRouteSheet = factory(root.CrewTime, root.CrewBoard, root.CrewShiftLog, root.CrewClock);
})(this, function (T, B, SL, CK) {
  'use strict';

  // The printable route sheet (sub-project 5): one route, one shift, built only
  // from what the app already records. It is the office's paper trail for
  // slip-and-fall claims, so two rules matter more than the layout:
  //   - a site on the route is never left off: no taps that shift prints
  //     "Not done this shift";
  //   - a sheet prints names and nothing else about a person. Every person
  //     goes through nameOf(), so a roster field added later (phone, PIN,
  //     weaknesses) cannot reach the page by accident.
  // Pure, and byte-identical in the phone app and the backend: the Print view
  // and the PDF in Drive come from the same code.

  var DONE = ['cleared', 'treated', 'checked'];
  var MACHINES = ['blower', 'snowrator', 'bobcat', 'sweepster'];
  // Bobcat and Snowrator are stationed at a site, so the site carries their
  // unit number. Blowers and Sweepsters travel with the crew: no unit.
  var STATIONED = ['snowrator', 'bobcat'];

  function bySeq(a, b) { return Number(a.seq) - Number(b.seq); }
  function blank(v) { return v === null || v === undefined || String(v).trim() === ''; }
  function text(v) { return blank(v) ? '' : String(v).trim(); }

  // The only way a person reaches a sheet.
  function nameOf(p) { return p && !blank(p.name) ? String(p.name) : ''; }

  function inStorm(rows, stormId) {
    return (rows || []).filter(function (r) { return r.storm_id === stormId; });
  }

  // The storm's Log as "was this site or shift worked?" reads it: a heat row (the heat-off switch putting a Checked walk
  // back to Not done) is not work. One sheet's own walks and times read every row, so the walk goes back there.
  function workLog(o) { return inStorm(o.log, o.storm_id).filter(function (r) { return !SL.isHeatRow(r); }); }

  // ---- time: read off the string, never the machine's zone ------------------

  var ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

  // "2026-12-04T23:55:00.000-09:00" -> "11:55 PM"
  function clock(iso) {
    if (!ISO.test(String(iso || ''))) return '';
    var h = Number(iso.slice(11, 13)), m = iso.slice(14, 16);
    return (h % 12 === 0 ? 12 : h % 12) + ':' + m + (h < 12 ? ' AM' : ' PM');
  }
  // -> "12/4 11:55 PM". Anything that is not an iso time prints as it came.
  function stamp(iso) {
    if (!iso) return '';
    if (!ISO.test(String(iso))) return String(iso);
    return Number(iso.slice(5, 7)) + '/' + Number(iso.slice(8, 10)) + ' ' + clock(iso);
  }
  function addDays(ymd, n) {
    var p = ymd.split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10);
  }
  // Local wall-clock end of a shift, as a string comparable with an `at`'s
  // first 19 characters. A night runs to the next 9 AM. A day ends when that
  // evening's night_on was logged (the weather says when the night starts, and
  // Matt sets up the night crew then), else at midnight. Only used to pick
  // which board moves a no-taps sheet's crew line counts.
  function shiftEndLocal(shiftId, o) {
    var s = T.parseShift(shiftId);
    if (s.kind === 'night') return addDays(s.date, 1) + 'T09:00:00';
    var ons = (o.storms || []).filter(function (r) {
      return r.kind === 'night_on' && r.storm_id === o.storm_id && String(r.at).slice(0, 10) === s.date &&
        Number(String(r.at).slice(11, 13)) >= T.SHIFT_CUTOVER_HOUR;
    }).map(function (r) { return String(r.at).slice(0, 19); }).sort();
    return ons.length ? ons[0] : addDays(s.date, 1) + 'T00:00:00';
  }

  // ---- routes ---------------------------------------------------------------

  // "N10" sorts after "N3": by the letters, then the number, then the whole name.
  function routeKey(name) {
    var m = /^(\D*)(\d+)/.exec(String(name || ''));
    return m ? { prefix: m[1].toLowerCase(), num: Number(m[2]) } : { prefix: String(name || '').toLowerCase(), num: Infinity };
  }
  function byRouteName(a, b) {
    var x = routeKey(a.name), y = routeKey(b.name);
    if (x.prefix !== y.prefix) return x.prefix < y.prefix ? -1 : 1;
    if (x.num !== y.num) return x.num < y.num ? -1 : 1;
    return String(a.name) < String(b.name) ? -1 : String(a.name) > String(b.name) ? 1 : 0;
  }
  function liveRoutes(o) {
    return (o.routes || []).filter(function (r) { return r.archived !== true; });
  }
  function siteIdsOf(route) { return (route && route.site_ids) || []; }

  // What one route did in one shift of one storm.
  function activity(o, route, shiftId) {
    var ids = siteIdsOf(route);
    var onRoute = function (r) { return ids.indexOf(r.site_id) !== -1 && r.shift_id === shiftId; };
    var taps = workLog(o).filter(onRoute).sort(bySeq);
    var visits = inStorm(o.visits, o.storm_id).filter(onRoute);
    var trucks = (o.trucks || []).filter(function (t) { return t.route_id === route.id && t.shift_id === shiftId; });
    return { taps: taps, visits: visits, trucks: trucks };
  }

  // ---- crew -----------------------------------------------------------------

  function newestPost(posts, shiftId) {
    var best = null, bestAt = -Infinity;
    (posts || []).forEach(function (p) {
      if (p.shift !== shiftId) return;
      var t = Date.parse(p.posted_at);
      if (isNaN(t)) t = -Infinity;
      if (!best || t >= bestAt) { best = p; bestAt = t; }
    });
    return best;
  }

  // {lead, members, source}: the shift's post if it lists this route, else
  // the board replayed from the moves made by the route's last tap that shift
  // (or, with no taps, by the end of the shift).
  function crewFor(o, route, shiftId, taps) {
    var crewById = {};
    (o.crew || []).forEach(function (c) { crewById[c.id] = c; });

    var post = newestPost(o.posts, shiftId);
    var slot = post && (post.routes || []).filter(function (r) { return r.id === route.id; })[0];
    if (slot) {
      var pname = function (id) { return nameOf((post.people || {})[id]) || nameOf(crewById[id]) || 'Unknown'; };
      return { lead: slot.lead ? pname(slot.lead) : null, members: (slot.members || []).map(pname), source: 'post' };
    }

    // R24: a typed row's own time is when it was submitted (maybe the next
    // day), so it never sets the cut-off; with only typed rows the end of the
    // shift does, as with no taps.
    var lastTap = null;
    for (var i = taps.length - 1; i >= 0; i--) {
      if (taps[i].state !== 'typed') { lastTap = taps[i].said_at || taps[i].at; break; }
    }
    var end = shiftEndLocal(shiftId, o);
    // M2: and never past the shift's own end: R28 files a Left tapped at 9:10 AM under the night, and a helper moved on at 9:05 AM
    // was on the night's crew, not the day's.
    var moves = (o.moves || []).filter(function (m) {
      return (lastTap ? Date.parse(m.at) <= Date.parse(lastTap) : true) && String(m.at).slice(0, 19) < end;
    });
    var slotNow = B.boardFrom(moves, o.routes || [], crewById).routes[route.id] || { lead: null, members: [] };
    var name = function (id) { return nameOf(crewById[id]) || 'Unknown'; };
    return { lead: slotNow.lead ? name(slotNow.lead) : null, members: slotNow.members.map(name), source: 'board' };
  }

  // One route's crew line in one shift, by the sheet's own rule (handoff.js:
  // the day routes of a handoff).
  function crewOf(o, route, shiftId) { return crewFor(o, route, shiftId, activity(o, route, shiftId).taps); }

  // ---- which sheets ---------------------------------------------------------

  // The shifts the storm covers, as shiftKeys: from the shift its start row
  // falls in, through the shift its End falls in (or, while it is still open,
  // the latest shift anyone logged). null when the storm has no start row.
  function stormSpan(o, seenKeys) {
    var rows = (o.storms || []).filter(function (r) { return r.storm_id === o.storm_id; }).sort(bySeq);
    var start = rows.filter(function (r) { return r.kind === 'start'; })[0];
    if (!start) return null;
    var lo = T.shiftKey(SL.shiftFor(start.at, o.storms));
    var last = rows.filter(function (r) { return r.kind === 'start' || r.kind === 'end' || r.kind === 'reopen'; }).pop();
    var hi = lo;
    if (last.kind === 'end') hi = T.shiftKey(SL.shiftFor(last.at, o.storms));
    else seenKeys.forEach(function (k) { if (k > hi) hi = k; });
    return { lo: lo, hi: hi };
  }

  // Does the newest Post for exactly this shift put anyone on this route?
  function postHasCrew(o, route, shiftId) {
    var post = newestPost(o.posts, shiftId);
    var slot = post && (post.routes || []).filter(function (r) { return r.id === route.id; })[0];
    return slotCrewed(slot);
  }

  // A post slot puts someone on its route: a lead, or at least one member.
  function slotCrewed(slot) {
    return !!slot && (!!slot.lead || (slot.members || []).length > 0);
  }

  // Tonight's routes follow the Board (design 12/8/26). The ids of the post's routes that have a lead or members, in the post's order.
  function crewedRouteIds(post) {
    return ((post && post.routes) || []).filter(slotCrewed).map(function (r) { return r.id; });
  }

  // The routes shown for one shift. null = no post: every live route. With a post: the live routes it puts crew on, plus every live
  // route that holds a site with a Log or Visits row in this storm and shift, when no crewed live route holds that site (a tap at a
  // shared site is already on the crewed route's card). "Holds" = the site is in the route's site_ids, archived or not (ruling R9,
  // 12/8/26: work at a site archived after it was worked must still land on a route; and crew phones, which hold no archived site
  // records, then agree with the server). o: { routes, post, log, visits, storm_id, shift_id }. In o.routes order.
  function shownRouteIds(o) {
    if (!o.post) return null;
    var holds = function (route, siteId) { return siteIdsOf(route).indexOf(siteId) !== -1; };
    var crewed = crewedRouteIds(o.post);
    var live = liveRoutes(o);
    var crewedLive = live.filter(function (r) { return crewed.indexOf(r.id) !== -1; });
    var worked = workLog(o).concat(inStorm(o.visits, o.storm_id)).filter(function (r) { return r.shift_id === o.shift_id; });
    var offBoard = worked.filter(function (r) {
      return !crewedLive.some(function (route) { return holds(route, r.site_id); });
    });
    return live.filter(function (route) {
      return crewed.indexOf(route.id) !== -1 || offBoard.some(function (r) { return holds(route, r.site_id); });
    }).map(function (r) { return r.id; });
  }

  // Routes made later do not count on earlier shifts (Matt 12/16/26, "Yes, build it"). On 12/15 at 12:41 PM a route was made 17
  // minutes after ST-80 ended, and every sheet rule, reading today's routes, counted it as one of the earlier day's routes
  // ("Sheets: 10 of 11 saved", a Retry PDF for a route that never worked, a Trello section "no crew on the Post").
  // created_at is local ISO (the server stamps it when a route is first saved). A route counts for shift S unless it was made in
  // a LATER shift than S (shiftFor: the 9 AM cutover and Night shift on). No usable created_at = always there.
  // Fix wave (12/16/26): a storm usually ends MID-shift (ST-76 ended 12/14 9:20 AM, inside day-12-14), so the shift rule alone left a
  // route made at 10:00 AM that day counting for that shift. When the storm's newest start / end / reopen row is an End, a route made
  // after that End instant is later for EVERY shift of the storm; a Reopen (or an open storm) has no cutoff.
  function endCutoff(o) {
    var rows = (o.storms || []).filter(function (r) { return r.storm_id === o.storm_id && (r.kind === 'start' || r.kind === 'end' || r.kind === 'reopen'); }).sort(bySeq);
    var last = rows[rows.length - 1];
    return last && last.kind === 'end' && !isNaN(Date.parse(last.at)) ? Date.parse(last.at) : null;
  }
  function madeAfter(route, shiftId, o) {
    var at = route && route.created_at;
    if (typeof at !== 'string' || !ISO.test(at) || isNaN(Date.parse(at))) return false;
    var cut = endCutoff(o);
    if (cut !== null && Date.parse(at) > cut) return true;
    return T.shiftKey(SL.shiftFor(at, o.storms)) > T.shiftKey(shiftId);
  }

  // The live routes counted for one shift, in o.routes order: the routes made by the end of the shift, plus any later route
  // holding a site worked in this storm and shift that no earlier route holds (work never drops off a sheet: a site moved to a
  // new route after the shift still prints there). A route the shift's own newest Post crews is never later (fix wave R4).
  // o: { routes, storms, posts, log, visits, storm_id }.
  function routesForShift(o, shiftId) {
    var live = liveRoutes(o);
    var older = live.filter(function (r) { return !madeAfter(r, shiftId, o) || postHasCrew(o, r, shiftId); });
    if (older.length === live.length) return live;
    var worked = workLog(o).concat(inStorm(o.visits, o.storm_id)).filter(function (r) { return r.shift_id === shiftId; });
    var heldByOlder = function (siteId) {
      return older.some(function (r) { return siteIdsOf(r).indexOf(siteId) !== -1; });
    };
    return live.filter(function (route) {
      if (older.indexOf(route) !== -1) return true;
      return worked.some(function (w) { return siteIdsOf(route).indexOf(w.site_id) !== -1 && !heldByOlder(w.site_id); });
    });
  }

  // One entry per live route and shift where
  //   (a) the route has a Log row or a site card in that shift, or
  //   (b) the newest Post for that exact shift puts a lead or members on it.
  // The Board never makes a sheet: it is a plan, and it keeps its crews all
  // storm, so it would print a sheet for every route in every shift. (It does
  // fill in the crew line of a sheet that exists for another reason.)
  // Nor does a Truck row (final review C1): a truck is header data on a sheet
  // that exists for its taps, cards or Post. A truck set ahead for a shift
  // nobody worked made a sheet of "Not done" for a crew that never went out.
  // The storm's shifts: the ones its Log and Visits rows name, and any shift
  // inside the storm's span that has a Post (a posted crew that logged
  // nothing is a true "Not done").
  function sheetsFor(o) {
    var shifts = {};
    workLog(o).concat(inStorm(o.visits, o.storm_id)).forEach(function (r) {
      if (T.parseShift(r.shift_id)) shifts[r.shift_id] = true;
    });
    var span = stormSpan(o, Object.keys(shifts).map(T.shiftKey));
    if (span) {
      (o.posts || []).forEach(function (p) {
        var k = T.shiftKey(p.shift);
        if (k && k >= span.lo && k <= span.hi) shifts[p.shift] = true;
      });
    }

    var order = Object.keys(shifts).sort(function (a, b) { return T.shiftKey(a) < T.shiftKey(b) ? -1 : T.shiftKey(a) > T.shiftKey(b) ? 1 : 0; });
    var out = [];
    order.forEach(function (shiftId) {
      var routes = routesForShift(o, shiftId).slice().sort(byRouteName);
      // With a Post for the shift, its Board decides (shownRouteIds); with none, rule (a) alone (postHasCrew is false then).
      var post = newestPost(o.posts, shiftId);
      var shown = post ? shownRouteIds({ routes: routes, post: post, log: o.log, visits: o.visits, storm_id: o.storm_id, shift_id: shiftId }) : null;
      routes.forEach(function (route) {
        var a = activity(o, route, shiftId);
        var has = shown ? shown.indexOf(route.id) !== -1 : a.taps.length || a.visits.length || postHasCrew(o, route, shiftId);
        if (has) out.push({ route_id: route.id, shift_id: shiftId });
      });
    });
    return out;
  }

  // ---- route sheets to Trello (design 12/1/26): which shifts can be sent, and has one changed since it was sent ----

  // The shifts of o.storm_id that have a route sheet and are over, newest first. Over = the storm is not the open one any more,
  // or the shift is earlier than the one a tap made now would be filed under (shiftFor: the 9 AM cutover and Night shift on).
  function sendableShifts(o, nowIso) {
    var st = SL.stormState(o.storms);
    var open = st.open && st.storm_id === o.storm_id;
    var nowKey = T.shiftKey(SL.shiftFor(nowIso, o.storms));
    var seen = {}, out = [];
    sheetsFor(o).forEach(function (p) {
      if (seen[p.shift_id]) return;
      seen[p.shift_id] = true;
      if (!open || T.shiftKey(p.shift_id) < nowKey) out.push(p.shift_id);
    });
    return out.sort(function (a, b) { return T.shiftKey(a) < T.shiftKey(b) ? 1 : T.shiftKey(a) > T.shiftKey(b) ? -1 : 0; });
  }

  // What a send rendered from: the storm's newest Log and Visits seq, the newest Trucks seq (a Trucks row carries no storm),
  // and the newest Post time for this shift ('' when it had none).
  function shiftMarks(o, shiftId) {
    function top(rows) { return rows.reduce(function (n, r) { return Math.max(n, Number(r.seq) || 0); }, 0); }
    var postAt = '';
    (o.posts || []).forEach(function (p) {
      if (p.shift === shiftId && (postAt === '' || Date.parse(p.posted_at) > Date.parse(postAt))) postAt = String(p.posted_at);
    });
    return { log_seq: top(inStorm(o.log, o.storm_id)), visit_seq: top(inStorm(o.visits, o.storm_id)), truck_seq: top(o.trucks || []), post_at: postAt };
  }

  // The handoff's rule (Code.js nightChanged_) widened from one route to the whole shift: a Log or Visits row of this storm and
  // shift, or a Trucks row of this shift, newer than the marks; or a Post for this shift made after the marked one.
  function shiftChanged(o, shiftId, marks) {
    function late(rows, mark) {
      return inStorm(rows, o.storm_id).some(function (r) { return r.shift_id === shiftId && Number(r.seq) > (Number(mark) || 0); });
    }
    var truck = (o.trucks || []).some(function (t) { return t.shift_id === shiftId && Number(t.seq) > (Number(marks.truck_seq) || 0); });
    var post = (o.posts || []).some(function (p) {
      return p.shift === shiftId && (blank(marks.post_at) || Date.parse(p.posted_at) > Date.parse(marks.post_at));
    });
    return late(o.log, marks.log_seq) || late(o.visits, marks.visit_seq) || truck || post;
  }

  // ---- one sheet's data -----------------------------------------------------

  function minutesOf(v) {
    if (blank(v)) return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }

  // ---- who helped (help visits, Matt 11/15/26) ----------------------------------------------------------------------------
  // A crew member the Board has on a route may tap at any site; off the route the Board has them on, the server saves the row with
  // off_route: true (Code.js offRoute_), walk taps and Arrived / Left / Undo alike. The people who helped at a site that shift: the
  // flagged rows there, once per person (by_key; a row with no by_key is keyed by its name), in the order of each person's first
  // flagged row, with the route the Board had them on AT THAT ROW'S TIME (a person moved on afterwards helped from the route they
  // were on). A typed row is the dispatcher's note, never a person on the ground. Built from the Log, the Moves and the Routes,
  // and tolerant of a world without any of them (the phone's copy may not carry moves, routes or crew): a person with no route
  // found prints the name alone. { name, route }, route '' when unknown.
  function helpersAt(o, siteId, shiftId, stormLog) {
    var flagged = stormLog.filter(function (r) {
      return r.site_id === siteId && r.shift_id === shiftId && r.off_route === true && r.state !== 'typed' && !SL.isHeatRow(r);
    }).sort(bySeq);
    if (!flagged.length) return [];

    // A card gone or archived since still gives the route the person was on then: the Board is replayed from the Moves alone, so
    // each card is read for its name only, and a person with no card at all is placed by id.
    var crewById = {};
    (o.crew || []).forEach(function (c) { crewById[c.id] = { id: c.id, name: c.name }; });
    var routes = o.routes || [];

    var seen = {}, out = [];
    flagged.forEach(function (r) {
      var id = text(r.by_key);
      var key = id ? 'key:' + id : 'name:' + text(r.by_name);
      if (seen[key]) return;
      seen[key] = true;
      var route = '';
      if (id) {
        if (!crewById[id]) crewById[id] = { id: id };
        var asOf = (o.moves || []).filter(function (m) { return Date.parse(m.at) <= Date.parse(r.at); });
        var where = B.whereIs(B.boardFrom(asOf, routes, crewById), id);
        var found = where ? routes.filter(function (x) { return x.id === where.route; })[0] : null;
        route = found ? String(found.name || found.id) : '';
      }
      out.push({ name: text(r.by_name) || nameOf(crewById[id]) || 'Unknown', route: route });
    });
    return out;
  }

  function siteData(o, site, shiftId, stormLog, stormVisits) {
    var rows = stormLog.filter(function (r) { return r.site_id === site.id && r.shift_id === shiftId && r.zone_id !== '*'; }).sort(bySeq);

    // walk: the walk or its zone record ({} when the data holds neither). until: when what is printed ended. passRows: the
    // rows r is the newest of.
    var entry = function (name, r, walk, zoneId, until, passRows) {
      var tapped = !!r && r.state !== 'none';
      var out = {
        name: name,
        kind: zoneId === 'whole' ? 'whole' : (/^curbs-\d+$/.test(zoneId) ? 'curb' : 'walk'),
        new_concrete: walk.new_concrete === true,
        state: r ? r.state : 'none',
        heat_off: SL.heatWasOff(walk, r, until),
        note: tapped ? String(r.note || '') : '',
        by_name: tapped ? String(r.by_name || '') : '',
        at: tapped ? String(r.at || '') : '',
        off_route: tapped && r.off_route === true,
        snowing_warned: tapped && r.snowing_warned === true,
      };
      // The heat-off switch put a Checked walk back to Not done: the sheet keeps who checked it, and when. A tap, never
      // an Undo that brought a Checked back.
      if (SL.isHeatRow(r)) {
        var was = passRows.filter(function (x) {
          return x.zone_id === r.zone_id && x.state === 'checked' && x.undoes == null && Number(x.seq) < Number(r.seq);
        }).pop();
        if (was) out.before = { by_name: String(was.by_name || ''), at: String(was.at || '') };
      }
      return out;
    };

    var walksOf = function (passRows, until) {
      var newest = {};
      passRows.forEach(function (r) { newest[r.zone_id] = r; });
      var known = {};
      var list = SL.walksFor(site.id, o.zones).map(function (w) { known[w.zone_id] = true; return entry(w.name, newest[w.zone_id], w, w.zone_id, until, passRows); });
      // A tap on a zone that has since been archived (or on 'whole', from before
      // zones were drawn) is still the record of what happened: it prints too.
      Object.keys(newest).filter(function (z) { return !known[z] && newest[z].state !== 'none'; })
        .sort(function (a, b) { return bySeq(newest[a], newest[b]); })
        .forEach(function (z) {
          var zone = (o.zones || []).filter(function (x) { return x.id === z; })[0];
          list.push(entry(zone ? zone.name : (z === 'whole' ? 'Whole site' : (/^curbs-\d+$/.test(z) ? 'Curbs' : 'Removed zone')), newest[z], zone || {}, z, until, passRows));
        });
      return list;
    };
    var isDone = function (list) { return list.length > 0 && list.every(function (w) { return DONE.indexOf(w.state) !== -1; }); };

    // Check night (design 11/24/26): in a check block at a visited site, a walk nobody tapped is checked by the visit
    // itself. Derived, so the sheet can say "the rest checked" and print no name or time on it.
    var mode = SL.checkShift(o.log, o.storms, o.storm_id, shiftId);
    var cut = mode === 'storm' ? null : SL.checkCut(o.log, o.storm_id);
    var visited = mode !== 'storm' && SL.checkVisited(o.log, o.storms, o.storm_id, site.id, shiftId);
    var derive = function (list, isCheck) {
      if (!isCheck || !visited) return list;
      return list.map(function (w) { return w.state === 'none' ? Object.assign({}, w, { state: 'checked', derived: true, heat_off: false }) : w; });
    };

    // Clean again (Part B1, Matt 10/4/26): one block per pass in this shift, each
    // with its own times and walks; the site's own fields are the latest pass.
    // A check pass starts before the cut (a Clean again's seq, or 0 for the first pass); the pass that began at the stormed
    // row is the storm's. On a night that is not split every pass is a check pass (check) or none is (storm).
    // Ruling R25: a site nobody past-filled in this shift (no typed pass, no Set times on a later pass) prints exactly as it did before
    // past-shift fill: walk-tap pass lines, the heading from siteClock over the latest pass, one In / Out cell. A filled site prints
    // the per-pass layout (Rulings R5 / R6 / R7 / R9 / R26).
    var filled = SL.isFilled(stormLog, site.id, shiftId);
    var segs = SL.sheetPasses(SL.passSegments(stormLog, o.storm_id, site.id, shiftId), mode, cut);
    // A pass ends at the next Clean again written in this shift, else with the shift.
    var shiftEnd = shiftEndLocal(shiftId, o);
    var endOf = function (k) {
      var next = segs.slice(k + 1).filter(function (s) { return !!s.again && s.again.shift_id === shiftId; })[0];
      return next ? String(next.again.at) : shiftEnd;
    };
    var passes, list, t, last, inAt, outAt, inHow, outHow;
    var clk = SL.siteClock(stormLog, site.id, shiftId);
    var marked = function (how) { return how === 'typed' || how === 'tapped'; };
    if (!filled) {
      passes = segs.map(function (seg, k) {
        var isCheck = SL.checkOfPass(seg, mode, cut);
        if (seg.synthetic) {
          // A split night always has a check pass first, even a site with only Arrived / Left rows (they make no pass).
          var firstWalks = derive(walksOf([], endOf(k)), true);
          return { n: 1, again: null, check: true, stormed: false, start: null, finish: null, done: isDone(firstWalks), walks: firstWalks };
        }
        var pt = SL.siteTimes(seg.rows, site.id, shiftId), pl = derive(walksOf(seg.rows, endOf(k)), isCheck);
        return { n: seg.n, again: seg.again ? { at: String(seg.again.at || ''), by_name: String(seg.again.by_name || '') } : null,
          check: isCheck, stormed: !!seg.again && seg.again.state === 'stormed',
          start: pt.start, finish: pt.finish, done: isDone(pl), walks: pl };
      });
      last = passes.length ? passes[passes.length - 1] : null;
      list = last ? last.walks : derive(walksOf(rows, shiftEnd), mode === 'check');
      t = last ? { start: last.start, finish: last.finish } : SL.siteTimes(stormLog, site.id, shiftId);
      // The heading's In and Out (times, 11/10/26): a side that was typed or tapped (Arrived / Left) comes from
      // siteClock; a side that is neither keeps what this sheet printed before (the walk taps, a Clean again's last
      // pass). The per-pass lines above stay on walk taps.
      inAt = marked(clk.startHow) ? clk.start : t.start; outAt = marked(clk.finishHow) ? clk.finish : t.finish;
      inHow = marked(clk.startHow) ? clk.startHow : (t.start !== null ? 'walk' : null);
      outHow = marked(clk.finishHow) ? clk.finishHow : (t.finish !== null ? 'walk' : null);
    } else {
      passes = segs.map(function (seg, k) {
        // A typed pass is never a check pass (its `again` is null, which would otherwise read as "before the cut").
        var typed = !!seg.typed;
        var isCheck = SL.checkOfPass(seg, mode, cut);
        // A typed pass has no walk list: it prints "Times typed from BT". A head segment with no rows (the pass standing at the
        // shift's start, when the shift has typed passes and no taps of its own) has none either: `live` says which segments
        // have a walk list that means something (a tap in this shift, or a Clean again written in it).
        var live = !typed && (seg.synthetic === true || seg.rows.length > 0 || (!!seg.again && seg.again.shift_id === shiftId));
        var pt = SL.passClock(stormLog, site.id, shiftId, seg, segs), pl = typed ? [] : derive(walksOf(seg.rows, endOf(k)), isCheck);
        return { n: seg.n, again: seg.again ? { at: String(seg.again.at || ''), by_name: String(seg.again.by_name || '') } : null,
          check: isCheck, stormed: !typed && !!seg.again && seg.again.state === 'stormed',
          start: pt.start, finish: pt.finish, startHow: pt.startHow, finishHow: pt.finishHow, typed: typed, live: live,
          done: typed ? false : isDone(pl), walks: pl };
      });
      // The site's own walk list and times come from the last pass that has a walk list. With none (only typed passes, or a
      // head with no taps) they come from the shift's rows, as they do for a site with no passes.
      var lastLiveAt = -1;
      passes.forEach(function (p, k) { if (p.live) lastLiveAt = k; });
      last = lastLiveAt >= 0 ? passes[lastLiveAt] : null;
      list = last ? last.walks : derive(walksOf(rows, shiftEnd), mode === 'check');
      t = last ? SL.siteTimes(segs[lastLiveAt].rows, site.id, shiftId) : SL.siteTimes(stormLog, site.id, shiftId);
      inAt = marked(clk.startHow) ? clk.start : t.start; outAt = marked(clk.finishHow) ? clk.finish : t.finish;
      inHow = marked(clk.startHow) ? clk.startHow : (t.start !== null ? 'walk' : null);
      outHow = marked(clk.finishHow) ? clk.finishHow : (t.finish !== null ? 'walk' : null);
      // More than one pass (Ruling R6): the site's In is the first pass's In and its Out the last pass's Out, from the same per-pass
      // clock the pass lines and the table print, so the three never disagree.
      if (passes.length > 1) {
        // Ruling R9 (refines R8): only passes that have any time count. In = the first pass, in order, that has an In; Out = the last
        // timed pass's Out (Out missing only if that pass has an In and no Out). An unworked pass never makes the heading say missing.
        var timed = passes.filter(function (p) { return !blank(p.start) || !blank(p.finish); });
        var fp = passes.filter(function (p) { return !blank(p.start); })[0] || timed[0] || passes[0];
        var lp = timed.length ? timed[timed.length - 1] : passes[passes.length - 1];
        inAt = fp.start; inHow = fp.startHow; outAt = lp.finish; outHow = lp.finishHow;
      }
    }
    var totals = SL.visitTotals(stormVisits, site.id, shiftId), cards = totals.cards;
    var units = site.units || {};

    var equipment = [];
    MACHINES.forEach(function (machine) {
      var minutes = [];
      cards.forEach(function (c) {
        var m = minutesOf((c.equipment || {})[machine]);
        if (m !== null) minutes.push({ by_name: String(c.by_name || ''), min: m });
      });
      if (minutes.length) equipment.push({ machine: machine, unit: STATIONED.indexOf(machine) !== -1 ? text(units[machine]) : '', minutes: minutes });
    });

    // Counted machine lines (machine lines, 11/24/26), already in print order. The operator reaches the page only
    // through nameOf. `equipment` above keeps the old-shape minutes (any card) and the walk-behind blower.
    var machines = (totals.lines || []).map(function (l) {
      return { type: l.type, unit: text(l.unit), attachment: text(l.attachment), operator: nameOf({ name: l.operator_name }), minutes: l.minutes };
    });

    var site_ = {
      id: site.id,
      name: String(site.name || site.id),
      address: text(site.address),
      sums: SL.cardSums(cards),
      start: inAt,
      finish: outAt,
      startHow: inHow,
      finishHow: outHow,
      done: isDone(list),
      walks: list,
      passes: passes,
      depth: cards.filter(function (c) { return !blank(c.depth_in); })
        .map(function (c) { return { by_name: String(c.by_name || ''), depth_in: text(c.depth_in) }; }),
      materials: {
        needed: text(site.materials_needed),
        used: cards.filter(function (c) { return !blank(c.materials_used); })
          .map(function (c) { return { by_name: String(c.by_name || ''), materials_used: text(c.materials_used) }; }),
      },
      machines: machines,
      equipment: equipment,
      helpers: helpersAt(o, site.id, shiftId, stormLog),
      check: mode === 'check',
      visited: visited,
    };
    if (filled) site_.filled = true;
    return site_;
  }

  function sheetData(o, routeId, shiftId) {
    var route = (o.routes || []).filter(function (r) { return r.id === routeId; })[0] || { id: routeId, name: routeId, site_ids: [] };
    var a = activity(o, route, shiftId);
    var stormLog = inStorm(o.log, o.storm_id);
    var stormVisits = inStorm(o.visits, o.storm_id);
    var siteById = {};
    (o.sites || []).forEach(function (s) { siteById[s.id] = s; });

    var truckRow = a.trucks.slice().sort(bySeq).pop();
    var started = (o.storms || []).filter(function (r) { return r.kind === 'start' && r.storm_id === o.storm_id; }).sort(bySeq)[0];
    var checkMode = SL.checkShift(o.log, o.storms, o.storm_id, shiftId);
    var cutRow = checkMode === 'storm' ? null : SL.checkCut(o.log, o.storm_id);
    // The night's own history for the meta line (final review 11/24/26): a later shift's sheet is a plain storm sheet
    // (check_night false) but its line still says the storm began as a check night.
    var wasCheck = SL.isCheckNight(o.storms, o.storm_id);
    var nightCut = wasCheck ? SL.checkCut(o.log, o.storm_id) : null;

    var sites = siteIdsOf(route).map(function (id) { return siteById[id] || { id: id, name: id }; })
      .map(function (s) { return siteData(o, s, shiftId, stormLog, stormVisits); })
      .filter(function (s, i) {
        // A site archived since is no longer on the route, unless it was worked.
        var raw = siteById[siteIdsOf(route)[i]];
        if (!raw || raw.archived !== true) return true;
        // Kept when worked: any tap, or any site card (even one with only materials).
        return s.start !== null || s.finish !== null || stormVisits.some(function (v) { return v.site_id === raw.id && v.shift_id === shiftId; });
      });

    return {
      route_id: route.id,
      route: String(route.name || route.id),
      shift_id: shiftId,
      shift_label: T.shiftLabel(shiftId),
      storm_started: started ? started.at : null,
      check_night: checkMode !== 'storm',
      check_mode: checkMode,
      stormed_at: cutRow ? cutRow.at : null,
      began_check: wasCheck,
      became_storm_at: nightCut ? nightCut.at : null,
      crew: crewFor(o, route, shiftId, a.taps),
      truck: truckRow && !blank(truckRow.truck) ? { truck: String(truckRow.truck), by_name: String(truckRow.by_name || '') } : null,
      sites: sites,
    };
  }

  // ---- the page -------------------------------------------------------------

  function esc(s) {
    var t = String(s === null || s === undefined ? '' : s);
    return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  var CSS = [
    '@page { size: letter; margin: 0.5in; }',
    '* { box-sizing: border-box; }',
    'body { margin: 0; color: #000; background: #fff; font: 11pt/1.35 Arial, Helvetica, sans-serif; }',
    '.sheet { page-break-after: always; }',
    '.sheet:last-child { page-break-after: auto; }',
    'h1 { font-size: 20pt; margin: 0 0 2pt; }',
    'h1 span { font-weight: normal; font-size: 14pt; margin-left: 8pt; }',
    '.meta { margin: 0 0 8pt; color: #333; }',
    '.head { border-top: 2pt solid #000; border-bottom: 1pt solid #000; padding: 4pt 0; margin-bottom: 10pt; }',
    '.head div { margin: 1pt 0; }',
    'div.site { border: 1pt solid #000; padding: 5pt 7pt; margin: 0 0 7pt; page-break-inside: avoid; }',
    'div.site h2 { font-size: 12.5pt; margin: 0 0 3pt; }',
    'div.site h2 span { font-weight: normal; font-size: 10pt; margin-left: 8pt; }',
    '.site h3 span { font-weight: normal; margin-left: 8pt; }',
    '.notdone { margin: 2pt 0; font-weight: bold; }',
    '.site ul { margin: 2pt 0; padding-left: 14pt; }',
    // The end-of-night table: one row per site, never split across pages; the heading row repeats on every page.
    'table.rs { border-collapse: collapse; width: 100%; table-layout: fixed; font-size: 9.5pt; line-height: 1.25; }',
    'table.rs thead { display: table-header-group; }',
    'table.rs th, table.rs td { border: 1pt solid #000; padding: 2pt 3pt; vertical-align: top; text-align: left; overflow-wrap: anywhere; word-wrap: break-word; }',
    'table.rs th { font-size: 8.5pt; background: #eee; color: #000; font-weight: bold; overflow-wrap: normal; word-break: normal; }',
    // Column widths sit on the headings as classes (a class rule beats a page's bare th rule; a colgroup does not). They add to 100.
    'table.rs th.cn { width: 3%; }', 'table.rs th.cdone { width: 5.5%; }', 'table.rs th.csite { width: 29.5%; }', 'table.rs th.cin { width: 9%; }',
    'table.rs th.cout { width: 9%; }', 'table.rs th.csnow { width: 6%; }', 'table.rs th.cshov { width: 8.5%; }', 'table.rs th.cice { width: 7%; }',
    'table.rs th.csand { width: 8.5%; }', 'table.rs th.ceq { width: 14%; }',
    'tr.site { page-break-inside: avoid; break-inside: avoid; }',
    // A pass / check heading inside the Site cell is the cell's own size, so a multi-pass row is not tall.
    'table.rs td.sitecell h3 { font-size: inherit; margin: 3pt 0 1pt; }',
    'table.rs td.sitecell h3 span { margin-left: 4pt; }',
    'table.rs td.n, table.rs td.done, table.rs td.yn, table.rs td.num { text-align: center; }',
    'table.rs .addr { color: #333; font-size: 8.5pt; }',
    'table.rs .lb { display: block; font-size: 8pt; color: #333; }',
    'table.rs .t { white-space: nowrap; }',
    '.site li, .line { margin: 1pt 0; }',
    '.note { margin-left: 8pt; font-style: italic; }',
    '.flag { font-weight: bold; }',
    'table.times { border-collapse: collapse; width: 100%; }',
    'table.times th, table.times td { border: 1pt solid #000; padding: 3pt 6pt; text-align: left; }',
    'footer { margin-top: 10pt; padding-top: 4pt; border-top: 1pt solid #000; font-size: 9pt; color: #333; }',
  ].join('\n');

  // " 12/4 9:55 PM" or " 12/4 9:55 PM (typed)"; nothing at all for a side with no time (the word before it stands alone).
  function timeText(iso, how) {
    if (blank(iso)) return '';
    return ' ' + esc(stamp(iso)) + (how === 'typed' ? ' (typed)' : '');
  }

  // A visit's times (Matt, 11/14/26, "Print one time"): when BOTH sides come from walk taps and print the same text, as after
  // one Site done tap (every row saved at one time), the time prints once, "Done 12/5 2:14 AM", not an In and an Out that
  // read like a zero-minute visit. A typed or tapped side (Arrived / Left) always prints In and Out. Which walks were done
  // is the walk lines' job, not this one's.
  function timesHtml(start, startHow, finish, finishHow) {
    if (startHow === 'walk' && finishHow === 'walk' && stamp(start) === stamp(finish)) return 'Done ' + esc(stamp(start));
    return 'In' + timeText(start, startHow) + ' &middot; Out' + timeText(finish, finishHow);
  }

  // A name or typed text: kept as the crew wrote it when the Espanol button translates the page.
  function nes(v) { return '<span data-no-es>' + esc(v) + '</span>'; }

  // One walk's line, as the sheet has always printed it. The walk record prints it in a list; the billing page prints
  // it alone for a walk that needs its own line (a Problem or a note), so the two parts read the same text.
  function walkLine(w) {
    var line = '<b>' + nes(w.name) + '</b>: ' + esc(SL.stateWord(w.state, w.new_concrete));
    if (w.before && w.state === 'none') {
      line += ' &middot; Checked' + (w.before.by_name ? ' by ' + nes(w.before.by_name) : '') + ' ' + esc(stamp(w.before.at)) + ', before the heat went off';
    } else if (w.heat_off === true) line += ' &middot; Heat off';
    if (w.new_concrete === true) line += ' &middot; ' + esc(SL.NO_SALT);
    if (w.state !== 'none') {
      if (w.by_name) line += ' &middot; ' + nes(w.by_name);
      if (w.at) line += ' &middot; ' + esc(stamp(w.at));
      if (w.snowing_warned) line += ' &middot; <span class="flag">' + esc(SL.stateWord('treated', w.new_concrete)) + ' while snowing</span>';
      if (w.off_route) line += ' &middot; <span class="flag">Off route</span>';
    }
    if (!blank(w.note)) line += '<div class="note">' + nes(w.note) + '</div>';
    return line;
  }

  // A pass's (or a multi-pass site's) times: an In with no Out says "Out missing", an Out with no In says "In missing".
  function passTimes(start, startHow, finish, finishHow) {
    if (!blank(start)) return '<span>' + (blank(finish) ? 'In' + timeText(start, startHow) + ' &middot; Out missing' : timesHtml(start, startHow, finish, finishHow)) + '</span>';
    return !blank(finish) ? '<span>In missing &middot; Out' + timeText(finish, finishHow) + '</span>' : '';
  }
  function siteHeading(s) {
    // A filled site (Ruling R25) with more than one pass: the first pass's In and the last pass's Out, each saying where it came from.
    if (s.filled === true && s.passes && s.passes.length > 1) return '<h2>' + esc(s.name) + passTimes(s.start, s.startHow, s.finish, s.finishHow) + '</h2>';
    return '<h2>' + esc(s.name) + (s.start || s.finish ? '<span>' + timesHtml(s.start, s.startHow, s.finish, s.finishHow) + '</span>' : '') + '</h2>';
  }
  function passHeading(p, split, filled) {
    // A filled site (Ruling R25): each side says where its time came from (typed, tapped, walk taps), and a pass with an In and no
    // Out says so. A site nobody filled keeps its walk-tap pass line, as before past-shift fill.
    var times = filled === true ? passTimes(p.start, p.startHow, p.finish, p.finishHow)
      : (p.start ? '<span>' + timesHtml(p.start, 'walk', p.finish, 'walk') + '</span>' : '');
    var again = p.again ? ' &middot; Clean again ' + esc(stamp(p.again.at)) + (p.again.by_name ? ' by ' + nes(p.again.by_name) : '') : '';
    // A check night that became a storm (design 11/24/26): the pass that began at the stormed row is the storm's, the passes
    // before it are the check. A night that did not split keeps "Pass N".
    if (p.stormed) return '<h3>Storm &middot; became a storm ' + esc(stamp(p.again.at)) + (p.again.by_name ? ' by ' + nes(p.again.by_name) : '') + times + '</h3>';
    if (split && p.check) return '<h3>Check night' + again + times + '</h3>';
    return '<h3>Pass ' + esc(p.n) + again + times + '</h3>';
  }
  function footer(madeAt, updated) {
    return '<footer>Made by Shovel Command from crew taps · ' + esc(stamp(madeAt)) + (updated ? ' (updated)' : '') + '</footer>';
  }
  function isMulti(s) { return s.passes && (s.passes.length > 1 || (s.passes[0] && s.passes[0].n > 1)); }
  // A site prints one block of walks, or one block per pass when it was cleaned again.
  function blocksOf(s) { return isMulti(s) ? s.passes : [{ walks: s.walks, check: s.check === true }]; }

  // What a block says when it has nothing else to say: a check block at a site nobody visited is "Not checked"; a storm block
  // nobody tapped is "Not done this shift" (a site's only block too, as ever); '' when the block has walks to print.
  function emptyNote(p, s, multi) {
    // A typed pass has times and nothing else: no walk list, so nothing to call Not done.
    if (p.typed === true) return 'Times typed from BT';
    // The head of a shift with typed passes and no taps of its own: its walks are not known to be Not done by the crew, only untapped.
    if (p.live === false && multi) return p.check ? (s.visited ? '' : 'Not checked') : 'Not done this shift';
    if (p.check) return s.visited ? '' : 'Not checked';
    // A walk the heat switch put back has something to say (its Checked): it is not "Not done this shift".
    var untouched = p.walks.every(function (w) { return w.state === 'none' && !w.before; });
    return untouched && (p.stormed === true || !multi) ? 'Not done this shift' : '';
  }

  // The heat-off walks a block worked (fold), named for the office: the extra work a site with its heat off took.
  function heatLine(f) {
    return f.heatWorked.length ? ['<div class="line"><b>Heat off, worked like a sidewalk:</b> ' + f.heatWorked.map(nes).join(', ') + '</div>'] : [];
  }

  // A check block at a visited site, as the billing page prints it (design 11/24/26): what was tapped, counted, then "the rest
  // checked" for walks the visit covered. Nothing tapped: "Checked, nothing needed". A Problem or a note keeps its own line.
  function checkLines(walks) {
    var f = fold(walks), h = [], parts = [];
    var real = (walks || []).filter(function (w) { return w.state !== 'none' && w.derived !== true; });
    if (!real.length) {
      h.push('<div class="line">Checked, nothing needed</div>');
    } else {
      var plain = real.filter(function (w) { return w.kind !== 'curb'; }), curbs = real.filter(function (w) { return w.kind === 'curb'; });
      var derivedPlain = (walks || []).some(function (w) { return w.derived === true && w.kind !== 'curb'; });
      var derivedCurb = (walks || []).some(function (w) { return w.derived === true && w.kind === 'curb'; });
      var n = function (test) { return plain.filter(test).length; };
      var counts = [];
      [['cleared', n(function (w) { return w.state === 'cleared'; })],
        ['treated', n(function (w) { return w.state === 'treated' && !w.new_concrete; })],
        ['sanded', n(function (w) { return w.state === 'treated' && w.new_concrete; })],
        ['checked', n(function (w) { return w.state === 'checked'; })]].forEach(function (c) { if (c[1]) counts.push(c[1] + ' ' + c[0]); });
      if (derivedPlain) counts.push('the rest checked');
      if (counts.length) parts.push('<b>Walks:</b> ' + counts.join(' &middot; '));
      if (curbs.length) {
        var done = curbs.filter(function (w) { return DONE.indexOf(w.state) !== -1; }).length;
        parts.push('<b>Curbs:</b> ' + done + ' done' + (derivedCurb ? ' &middot; the rest checked' : ''));
      }
      if (parts.length) h.push('<div class="line">' + parts.join(' &middot; ') + '</div>');
    }
    h = h.concat(heatLine(f));
    f.lines.forEach(function (w) { h.push('<div class="line">' + walkLine(w) + '</div>'); });
    if (f.offRoute.length) h.push('<div class="line"><b>Off route:</b> ' + f.offRoute.map(function (o) { return nes(o.by_name) + ' ' + plural(o.n, 'walk'); }).join(', ') + '</div>');
    if (f.snowing.treated) h.push('<div class="line"><b>Treated while snowing:</b> ' + plural(f.snowing.treated, 'walk') + '</div>');
    if (f.snowing.sanded) h.push('<div class="line"><b>Sanded while snowing:</b> ' + plural(f.snowing.sanded, 'walk') + '</div>');
    return h;
  }

  function metaLine(data) {
    if (!data.storm_started) return '';
    if (!data.began_check) return '<p class="meta">Storm started ' + esc(stamp(data.storm_started)) + '</p>';
    return '<p class="meta">Check night started ' + esc(stamp(data.storm_started)) +
      (data.became_storm_at ? ' &middot; Became a storm ' + esc(stamp(data.became_storm_at)) : '') + '</p>';
  }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

  // One block of walks (a site's, or one pass's) as the billing page prints it: a count, the names left Not done, a full
  // line for each walk that needs one (a Problem or a note, curb items too), then the flags as counts. A curb item left
  // Not done with no note is never named.
  function billingLines(walks) {
    var f = fold(walks), h = [], parts = [];
    var wholeWalk = f.whole ? (walks || []).filter(function (w) { return w.kind === 'whole'; })[0] : null;
    if (wholeWalk) {
      if (f.lines.indexOf(wholeWalk) === -1) parts.push('<b>Whole site</b>: ' + esc(SL.stateWord(wholeWalk.state, wholeWalk.new_concrete)));
    } else if (f.total > 0) {
      parts.push('<b>Walks:</b> ' + f.done + ' of ' + f.total + ' done' + (f.treated ? ' &middot; ' + f.treated + ' treated' : '') + (f.sanded ? ' &middot; ' + f.sanded + ' sanded' : ''));
    }
    if (f.curbTotal > 0) parts.push('<b>Curbs:</b> ' + f.curbDone + ' of ' + f.curbTotal);
    if (parts.length) h.push('<div class="line">' + parts.join(' &middot; ') + '</div>');
    if (f.notDone.length) h.push('<div class="line"><b>Not done:</b> ' + f.notDone.map(nes).join(', ') + '</div>');
    h = h.concat(heatLine(f));
    f.lines.forEach(function (w) { h.push('<div class="line">' + walkLine(w) + '</div>'); });
    if (f.offRoute.length) h.push('<div class="line"><b>Off route:</b> ' + f.offRoute.map(function (o) { return nes(o.by_name) + ' ' + plural(o.n, 'walk'); }).join(', ') + '</div>');
    if (f.snowing.treated) h.push('<div class="line"><b>Treated while snowing:</b> ' + plural(f.snowing.treated, 'walk') + '</div>');
    if (f.snowing.sanded) h.push('<div class="line"><b>Sanded while snowing:</b> ' + plural(f.snowing.sanded, 'walk') + '</div>');
    return h;
  }

  // One side's cell: the clock time, "(typed)" under it. A side with no time is empty.
  function timeCell(iso, how) {
    if (blank(iso)) return '<td class="t"></td>';
    return '<td class="t">' + esc(clock(iso)) + (how === 'typed' ? '<div>(typed)</div>' : '') + '</td>';
  }
  function countCell(n, lb) {
    return '<td class="num">' + (n === null || n === undefined ? '' : esc(n) + ' <span class="lb">(' + esc(n * lb) + ' lb)</span>') + '</td>';
  }

  // One site's row of the end-of-night table (Matt's nightly paper sheet): the site and everything the old billing page
  // printed under it in one cell, then the times and the numbers from the Site cards.
  function siteRow(data, s, n) {
    var h = [];
    h.push('<tr class="site">');
    h.push('<td class="n">' + n + '</td>');
    // Curbs are time-allowance work (Matt): a curb item left Not done never takes the check away, but a curb item in the Problem
    // state does (R21). A site of only curb items keeps s.done.
    var plainWalks = (s.walks || []).filter(function (w) { return w.kind !== 'curb'; });
    var curbProblem = (s.walks || []).some(function (w) { return w.kind === 'curb' && w.state === 'problem'; });
    var tick = plainWalks.length ? plainWalks.every(function (w) { return DONE.indexOf(w.state) !== -1; }) && !curbProblem : s.done;
    h.push('<td class="done">' + (tick ? '&#10003;' : '') + '</td>');
    h.push('<td class="sitecell"><b data-no-es>' + esc(s.name) + '</b>' + (s.address ? '<div class="addr" data-no-es>' + esc(s.address) + '</div>' : ''));
    if (s.helpers && s.helpers.length) {
      h.push('<div class="line"><b>Helped by:</b> ' + s.helpers.map(function (p) { return nes(p.name) + (p.route ? ' (' + nes(p.route) + ')' : ''); }).join(', ') + '</div>');
    }
    var multi = isMulti(s), blocks = blocksOf(s), split = data.check_mode === 'split';
    blocks.forEach(function (p) {
      if (multi) h.push(passHeading(p, split, s.filled));
      var note = emptyNote(p, s, multi);
      if (note) h.push('<p class="notdone">' + note + '</p>');
      else (p.check ? checkLines(p.walks) : billingLines(p.walks)).forEach(function (l) { h.push(l); });
    });
    if (s.materials.needed || s.materials.used.length) {
      h.push('<div class="line"><b>Materials needed:</b> ' + (s.materials.needed ? nes(s.materials.needed) : '—') +
        ' &middot; <b>Used:</b> ' + (s.materials.used.length
          ? s.materials.used.map(function (m) { return nes((m.by_name || '—') + ' ' + m.materials_used); }).join('; ') : '—') + '</div>');
    }
    h.push('</td>');
    if (s.filled === true && s.passes && s.passes.length > 1) {
      // A filled site (Ruling R25) with more than one pass: one time per pass, top to bottom (a pass with no time is a blank line; an In with no Out says so).
      var stack = function (side) {
        return '<td class="t">' + s.passes.map(function (p) {
          var iso = side === 'in' ? p.start : p.finish, how = side === 'in' ? p.startHow : p.finishHow;
          if (blank(iso)) return '<div>' + (side === 'out' && !blank(p.start) ? 'Out missing' : '&nbsp;') + '</div>';
          return '<div>' + esc(clock(iso)) + (how === 'typed' ? ' (typed)' : '') + '</div>';
        }).join('') + '</td>';
      };
      h.push(stack('in'), stack('out'));
    } else if (s.startHow === 'walk' && s.finishHow === 'walk' && stamp(s.start) === stamp(s.finish)) {
      h.push('<td class="t" colspan="2">Done ' + esc(clock(s.start)) + '</td>');
    } else {
      h.push(timeCell(s.start, s.startHow), timeCell(s.finish, s.finishHow));
    }
    var sums = s.sums || {};
    h.push('<td class="num">' + (sums.depth === null || sums.depth === undefined ? '' : esc(sums.depth) + '&quot;') + '</td>');
    h.push('<td class="yn">' + esc(sums.shoveled || '') + '</td>');
    h.push(countCell(sums.bags, SL.BAG_LB), countCell(sums.buckets, SL.BUCKET_LB));
    // Counted lines first, then old-shape minutes by card, then the walk-behind blower. Machine names, units and
    // operators are the crew's own words: one data-no-es block per line.
    var eq = [];
    (s.machines || []).forEach(function (m) {
      eq.push('<div data-no-es><b>' + esc(SL.machineName(m.type, m.unit)) + '</b>: ' +
        esc(m.operator || '—') + ' ' + esc(m.minutes) + '</div>');
    });
    var eqLine = function (e) {
      eq.push('<div data-no-es><b>' + esc(SL.machineName(e.machine, e.unit) || e.machine) + '</b>: ' +
        e.minutes.map(function (m) { return esc(m.by_name || '—') + ' ' + esc(m.min); }).join(', ') + '</div>');
    };
    s.equipment.filter(function (e) { return e.machine !== 'blower'; }).forEach(eqLine);
    s.equipment.filter(function (e) { return e.machine === 'blower'; }).forEach(eqLine);
    h.push('<td class="eq">' + eq.join('') + '</td>');
    h.push('</tr>');
    return h.join('');
  }

  // The end-of-night sheet: one table per route and shift, a row per site. A site on the route is never left off ("Not done this shift").
  function sheetBody(data, madeAt, updated) {
    var h = [];
    h.push('<section class="sheet">');
    h.push('<h1>Route ' + esc(data.route) + '<span>' + esc(data.shift_label) + '</span></h1>');
    if (data.storm_started) h.push(metaLine(data));

    var crew = data.crew || { lead: null, members: [], source: 'board' };
    h.push('<div class="head">');
    h.push('<div><b>Lead:</b> ' + (crew.lead ? esc(crew.lead) : '—') + '</div>');
    h.push('<div><b>Crew:</b> ' + (crew.members.length ? crew.members.map(esc).join(', ') : '—') +
      (crew.source === 'board' ? ' <i>from the Board (not posted)</i>' : '') + '</div>');
    h.push('<div><b>Truck:</b> ' + (data.truck ? esc(data.truck.truck) + (data.truck.by_name ? ' <i>(set by ' + esc(data.truck.by_name) + ')</i>' : '') : '—') + '</div>');
    h.push('</div>');

    var cols = ['#', 'Done', 'Site and notes', 'In', 'Out', 'Snow (in)', 'Shoveled', 'Ice melt (bags)', 'Sand (buckets)', 'Equipment (min)'];
    var classes = ['cn', 'cdone', 'csite', 'cin', 'cout', 'csnow', 'cshov', 'cice', 'csand', 'ceq'];
    h.push('<table class="rs">');
    h.push('<thead><tr>' + cols.map(function (c, i) { return '<th class="' + classes[i] + '">' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>');
    data.sites.forEach(function (s, i) { h.push(siteRow(data, s, i + 1)); });
    h.push('</tbody></table>');
    if (!data.sites.length) h.push('<p class="notdone">No sites on this route.</p>');

    h.push(footer(madeAt, updated));
    h.push('</section>');
    return h.join('\n');
  }

  // The walk record: every walk, one line each, exactly as the sheet has always printed them. The office's paper trail.
  function recordBody(data, madeAt, updated) {
    var h = [];
    h.push('<section class="sheet record">');
    h.push('<h1>Walk record<span>Route ' + esc(data.route) + ' &middot; ' + esc(data.shift_label) + '</span></h1>');
    data.sites.forEach(function (s) {
      h.push('<div class="site">');
      h.push(siteHeading(s));
      var multi = isMulti(s), blocks = blocksOf(s), split = data.check_mode === 'split';
      blocks.forEach(function (p) {
        if (multi) h.push(passHeading(p, split, s.filled));
        var note = emptyNote(p, s, multi);
        if (note) { h.push('<p class="notdone">' + note + '</p>'); return; }
        h.push('<ul>');
        p.walks.forEach(function (w) { h.push('<li>' + walkLine(w) + '</li>'); });
        h.push('</ul>');
      });
      h.push('</div>');
    });
    if (!data.sites.length) h.push('<p class="notdone">No sites on this route.</p>');
    h.push(footer(madeAt, updated));
    h.push('</section>');
    return h.join('\n');
  }

  // One self-contained page: inline CSS, no external anything. The billing page, then the walk record.
  function sheetHtml(data, madeAt, updated) {
    return '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">' +
      '<title>' + esc(data.route + ' ' + data.shift_label) + '</title>' +
      '<style>\n' + CSS + '\n</style></head><body>\n' + sheetBody(data, madeAt, updated) + '\n' + recordBody(data, madeAt, updated) + '\n</body></html>';
  }

  // "N3 Night of 12-4.pdf", or "N3 Night of 12-4 (updated 9-12 AM).pdf". A
  // slash or colon cannot live in a file name, so each becomes a dash.
  function fileSafe(s) { return String(s === null || s === undefined ? '' : s).replace(/[\\\/:*?"<>|]/g, '-'); }
  function fileName(data, madeAt, updated) {
    var name = fileSafe(data.route) + ' ' + fileSafe(data.shift_label);
    if (updated) name += ' (updated ' + fileSafe(ISO.test(String(madeAt || '')) ? clock(madeAt) : madeAt) + ')';
    return name + '.pdf';
  }

  // ---- the Crew times sheet (times, 11/10/26) --------------------------------

  function clockShiftsOf(o) {
    var shifts = {};
    workLog(o).concat(inStorm(o.visits, o.storm_id)).forEach(function (r) {
      if (T.parseShift(r.shift_id)) shifts[r.shift_id] = true;
    });
    return shifts;
  }

  // Each shift the storm covers where somebody worked: [{ shift_id }], oldest first. The Clock tab is not cut at a
  // storm (two storms can share a night), so the caller hands over the rows of ONE storm's span, and a night counts
  // only inside the span the storm's own rows make. A night whose rows print no line (every start taken back) is none.
  // The ONE shift before the storm's start shift also counts, when a line that would print in it is still open (a
  // Start and no End) or ends at or after the storm's start: a crew already on the clock when the storm is called
  // (R19). Clock rows are not cut by storm_id (a Start tapped before the storm opened carries none).
  function shiftBefore(shiftId) {
    var s = T.parseShift(shiftId);
    if (!s) return null;
    if (s.kind === 'night') return T.shiftId('day', s.date);
    return T.shiftId('night', addDays(s.date, -1));
  }
  function onTheClockAtStart(o, shiftId, startAt) {
    return CK.nightRows(o.clock, shiftId, o.crew).some(function (r) {
      return (r.start !== null && r.end === null) || (r.end !== null && CK.minutes(startAt, r.end) !== null);
    });
  }

  function clockSheetsFor(o) {
    var seen = clockShiftsOf(o), named = {};
    (o.clock || []).forEach(function (r) {
      if (r && T.parseShift(r.shift_id)) { named[r.shift_id] = true; seen[r.shift_id] = true; }
    });
    var span = stormSpan(o, Object.keys(seen).map(T.shiftKey));
    var logged = clockShiftsOf(o);
    var first = (o.storms || []).filter(function (r) { return r.storm_id === o.storm_id && r.kind === 'start'; }).sort(bySeq)[0];
    var before = first ? shiftBefore(SL.shiftFor(first.at, o.storms)) : null;
    return Object.keys(named).filter(function (id) {
      var k = T.shiftKey(id);
      if (span && id === before && k < span.lo) return onTheClockAtStart(o, id, first.at);
      return (span ? k >= span.lo && k <= span.hi : !!logged[id]) && CK.nightRows(o.clock, id, o.crew).length > 0;
    }).sort(function (a, b) { return T.shiftKey(a) < T.shiftKey(b) ? -1 : T.shiftKey(a) > T.shiftKey(b) ? 1 : 0; })
      .map(function (id) { return { shift_id: id }; });
  }

  // One night's people: a card's name if the caller has that card, else the crew id (an archived person who worked
  // is never left off). By name (case-insensitive), then crew id.
  function clockSheetData(o, shiftId) {
    var cardOf = {};
    (o.crew || []).forEach(function (c) { cardOf[String(c.id)] = c; });
    // M5: a person whose roster card is gone prints the name their newest Clock row carries (the name the row was written with);
    // the crew id only when no row of theirs carries one.
    var rowName = {};
    (o.clock || []).slice().sort(bySeq).forEach(function (r) { if (r && !blank(r.name)) rowName[String(r.crew_id)] = String(r.name); });
    var rows = CK.nightRows(o.clock, shiftId, o.crew).map(function (r) {
      var card = cardOf[String(r.crew_id)];
      return { crew_id: r.crew_id, name: card && !blank(card.name) ? String(card.name) : (rowName[String(r.crew_id)] || String(r.crew_id)),
        start: r.start, end: r.end, startHow: r.startHow, endHow: r.endHow, minutes: r.minutes, hours: r.minutes === null ? '' : CK.hhmm(r.minutes) };
    });
    rows.sort(function (a, b) {
      var x = a.name.toLowerCase(), y = b.name.toLowerCase();
      if (x !== y) return x < y ? -1 : 1;
      return String(a.crew_id) < String(b.crew_id) ? -1 : String(a.crew_id) > String(b.crew_id) ? 1 : 0;
    });
    return { title: 'Crew times', shift_id: shiftId, shiftLabel: T.shiftLabel(shiftId), rows: rows };
  }

  function clockSheetBody(data, madeAt) {
    var h = [];
    h.push('<section class="sheet">');
    h.push('<h1>' + esc(data.title) + '<span>' + esc(data.shiftLabel) + '</span></h1>');
    h.push('<table class="times"><thead><tr><th>Name</th><th>Start</th><th>End</th><th>Hours</th></tr></thead><tbody>');
    data.rows.forEach(function (r) {
      var cell = function (iso, how) { return blank(iso) ? '' : esc(stamp(iso)) + (how === 'typed' ? ' (typed)' : ''); };
      // data-no-es (Spanish everywhere, Ship 2): a person's name is never put through the app's Spanish (Print crew times
      // has English / Espanol buttons); an invisible attribute, so the PDF reads the same.
      h.push('<tr><td data-no-es>' + esc(r.name) + '</td><td>' + cell(r.start, r.startHow) + '</td><td>' + cell(r.end, r.endHow) + '</td><td>' + esc(r.hours) + '</td></tr>');
    });
    h.push('</tbody></table>');
    h.push('<footer>Made by Shovel Command from crew taps · ' + esc(stamp(madeAt)) + '</footer>');
    h.push('</section>');
    return h.join('\n');
  }

  function clockSheetHtml(data, madeAt) {
    return '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">' +
      '<title>' + esc(data.title + ' ' + data.shiftLabel) + '</title>' +
      '<style>\n' + CSS + '\n</style></head><body>\n' + clockSheetBody(data, madeAt) + '\n</body></html>';
  }

  function clockFileName(data) { return fileSafe(data.title) + ' ' + fileSafe(data.shiftLabel) + '.pdf'; }

  // Counts a block of walk entries (a site's walks or one pass's) without printing anything.
  function fold(walks) {
    var f = { total: 0, done: 0, treated: 0, sanded: 0, curbTotal: 0, curbDone: 0, whole: false, notDone: [], heatWorked: [], lines: [], offRoute: [], snowing: { treated: 0, sanded: 0 } };
    var plain = [], byName = {};
    (walks || []).forEach(function (w) {
      var isDone = DONE.indexOf(w.state) !== -1, tapped = w.state !== 'none';
      if (w.kind === 'curb') { f.curbTotal++; if (isDone) f.curbDone++; }
      else {
        plain.push(w); f.total++;
        if (isDone) f.done++;
        if (w.state === 'treated') { if (w.new_concrete) f.sanded++; else f.treated++; }
      }
      if (w.heat_off === true && (w.state === 'cleared' || w.state === 'treated')) f.heatWorked.push(w.name);
      if (w.state === 'problem' || String(w.note || '').trim() !== '' || (!tapped && w.before)) f.lines.push(w);
      if (tapped && w.off_route) {
        var nm = String(w.by_name || '') || '—';
        if (!byName[nm]) { byName[nm] = { by_name: nm, n: 0 }; f.offRoute.push(byName[nm]); }
        byName[nm].n++;
      }
      if (tapped && w.snowing_warned) f.snowing[w.new_concrete ? 'sanded' : 'treated']++;
    });
    f.whole = plain.length === 1 && plain[0].kind === 'whole';
    if (f.done > 0) f.notDone = plain.filter(function (w) { return w.kind === 'walk' && w.state === 'none'; }).map(function (w) { return w.name; });
    return f;
  }

  return { fold: fold, sheetsFor: sheetsFor, routesForShift: routesForShift, sendableShifts: sendableShifts, shiftMarks: shiftMarks, shiftChanged: shiftChanged, sheetData: sheetData, sheetHtml: sheetHtml, sheetBody: sheetBody, recordBody: recordBody, walkLine: walkLine, css: CSS, fileName: fileName,
    crewOf: crewOf, newestPost: newestPost, postHasCrew: postHasCrew, crewedRouteIds: crewedRouteIds, shownRouteIds: shownRouteIds, byRouteName: byRouteName, esc: esc, clock: clock, stamp: stamp, fileSafe: fileSafe,
    clockSheetsFor: clockSheetsFor, clockSheetData: clockSheetData, clockSheetBody: clockSheetBody, clockSheetHtml: clockSheetHtml, clockFileName: clockFileName };
});
