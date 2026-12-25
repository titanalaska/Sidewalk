// The Storm tab, crew side (sub-project 3, 10/3/26). During a storm the crew
// tap each walk Cleared / Treated / Problem / Checked; the phone polls for
// everyone else's taps. The page never decides what a tap means: the rules are
// CrewShiftLog (a byte-identical copy of the backend's), and the server stamps
// who, when and which shift. Rows are only ever added, in the server's `seq`
// order, so the screen is a replay of the rows.
//
// ctx (built by app.js on every call): {S, $, esc, call, toast, render,
// signedOut(reason), ...}. S.log / S.storms / S.visits hold the rows,
// S.cursor how many rows of each tab the server has handed over, and S.last
// the seq of the last row it handed over (the server checks that row is still
// where the cursor says: a hand-deleted row makes it answer `reset`).
var SnowShiftUI = (function () {
  'use strict';
  // Trucks come to everyone (the crew see them); Sheets rows only to Matt's phone (the server sends
  // everyone else []). Both ride the same cursor as the other tabs. So do the Posts (Matt's only, slimmed),
  // but they carry no seq: S.posts is kept apart from these seq-merged tabs (see pull()).
  var INTERVAL = 20000, TABS = ['log', 'storms', 'visits', 'trucks', 'sheets', 'btposts', 'trello'];
  var timer = null, ctxRef = null, polling = false, gen = 0, loaded = false, unreachable = false;
  var wanted = null; // a catchUp asked for while a poll was out: that poll's reply may be from before what asked
  var readS = null; // the phone's state as the last read saw it: state() below answers from it on a tab that never set ctxRef (Tonight's shift card reads too)
  var inflight = {}, failed = {}, noteOpen = {}, drafts = {}, showOthers = false, showOffBoard = false;
  // Site done / Site treated (Matt, 11/13/26): the sites whose walk list is open under the folded line (memory only, never stored).
  var openWalks = {};
  // The two Site done questions that cost a sort of the storm's log (siteBatch, siteTapWalks), kept for one (S.log, crew zones) pair
  // (final review M1): mergeRows replaces S.log on every change, and crewZonesOf hands back the same array until zones or sites change,
  // so an unchanged pair means an unchanged answer. A redraw of 60 cards then asks each question once, not once per card per draw.
  var tapMemo = { log: null, zones: null, m: {} };
  function tapMemoed(S, name, stormId, siteId, kind, fn) {
    var zones = crewZonesOf(S);
    if (tapMemo.log !== S.log || tapMemo.zones !== zones) tapMemo = { log: S.log, zones: zones, m: {} };
    var k = [name, stormId, siteId, kind].join('|');
    if (!Object.prototype.hasOwnProperty.call(tapMemo.m, k)) tapMemo.m[k] = fn();
    return tapMemo.m[k];
  }
  function siteTapWalksM(S, stormId, siteId, kind) {
    return tapMemoed(S, 'walks', stormId, siteId, kind, function () { return CrewShiftLog.siteTapWalks(S.log, stormId, siteId, crewZonesOf(S), kind); });
  }
  function siteBatchM(S, stormId, siteId) {
    return tapMemoed(S, 'batch', stormId, siteId, '', function () { return CrewShiftLog.siteBatch(S.log, stormId, siteId); });
  }
  // Matt and the dispatcher: the route open from the live view (null = the live view
  // itself), one storm control in flight at a time, and the last refusal.
  var openRoute = null, stormBusy = false, stormErr = '', warnNow = {};
  // The site opened from the handoff card's Left by night list (null = none), for everyone. It is the
  // same Back step as a route opened from the live view (routeOpen); the two are never open together.
  var openSite = null;
  // Hand off now goes through run() on this key, as Clean again goes on a site's '*' key.
  var HANDOFF_KEY = '*handoff';
  // The server's two refusals of a tap made on the other side of the heat switch (12/23/26): no Retry.
  var HEAT_REFUSED = { 'The heat is off there. Tap Cleared or Treated.': true, 'The heat is on there. Tap Checked.': true,
    // Site done's (heatDrawn_, Code.js): the phone drew the other heat.
    'The heat is off there. Close the app all the way, open it again, then look at the walks.': true,
    'The heat went off there. Look at the walks, then tap again.': true, 'The heat is back on there. Look at the walks, then tap again.': true };
  // Route sheets: what is typed in a truck box (kept across redraws until it is saved), a save in
  // flight per route, the last refusal per route; the Print view; Matt's Retry and its message.
  // pickedShift: the shift Matt picked for his Board's trucks when nothing was posted (asked once).
  var truckDrafts = {}, truckBusy = {}, truckErr = {}, printing = false, clockNightsBusy = false, retryBusy = false, sheetsMsg = '', pickedShift = null;
  // The forecast hint (lib/weather.js): one per screen, asked for at most once
  // every 15 minutes whatever the number of redraws and polls, and for a point
  // only. Failure or no answer is no hint, and nothing else on the screen changes.
  var HINT_EVERY = 15 * 60 * 1000;
  var hint = { key: '', text: null, at: 0, busy: false };
  // Callouts (Part B2, Matt 10/4/26): the NWS gridpoint snowfall behind the new-snow estimate. One
  // fetch per distinct point (2 dp), kept 30 minutes whatever the redraws and polls; a failure (null)
  // is kept too, so a failing service is not hammered. Only Matt's and the dispatcher's phones ask (runsStorm, 11/27/26),
  // only while a storm is open, and only for sites with a callout set.
  var SNOW_EVERY = 30 * 60 * 1000;
  var snowfall = {}; // 'lat,lon' -> { series: [...] | null, at: ms, busy }
  // The snow map (lib/snowmap.js, Matt 10/6/26): open or closed (null = not chosen in this sign-in: mapOn),
  // one MapLibre map kept across redraws (its box is moved back into the page after each draw), the points
  // it was built for, and the NWS fetches queued 150 ms apart. mapErr: why the last open failed (12/10/26),
  // shown in the card with Try again until that tap; null = no failure to show.
  var showMap = null, mapHost = null, mapObj = null, mapKey = '', mapOpening = false, mapQueue = null, mapErr = null;
  var FETCH_GAP = 150;
  // The post (who is on which route) and the zones (which walks a site has) change
  // under an open Storm tab too: Matt re-posts, or draws a site's first zone mid-storm.
  // The post is read on entering the tab, every 3rd tick (~60 s) and back on screen;
  // the zones back on screen and when the server refuses a walk the phone still shows.
  var POST_EVERY = 3, ticks = 0, postBusy = false, zonesBusy = false;
  var NOT_WALKED = 'That zone is not walked at this site'; // Code.js tapZone_, word for word

  // Rows from a poll and from this phone's own taps meet here. Same id = same
  // row (rows are never edited), so it is kept once; order is the server's seq.
  function mergeRows(list, rows) {
    var byId = {};
    (list || []).concat(rows || []).forEach(function (r) { byId[r.id] = r; });
    return Object.keys(byId).map(function (k) { return byId[k]; })
      .sort(function (a, b) { return Number(a.seq) - Number(b.seq); });
  }

  // The word for a state; a treated tap on a new-concrete walk reads Sanded (CrewShiftLog.stateWord: the saved state stays treated).
  function stateLabel(s, newConcrete) { return CrewShiftLog.stateWord(s, newConcrete === true); }
  function clock(iso) { return iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''; }
  function nowIso() { return CrewTime.localIso(new Date()); }

  // Where this phone's person stands on tonight's posted Board (Part A, Matt
  // 10/4/26): 'admin', 'lead', 'member', null (a fresh post that does not list
  // them: read-only), or 'unposted' (no fresh post: the phone cannot see the
  // live Board, so it offers the buttons and the server decides).
  function standing(S) {
    if (!S.me) return null;
    if (S.me.role === 'admin') return 'admin';
    var post = S.post, me = S.me.crew_id;
    if (!post || CrewTime.isStale(post.shift, nowIso())) return 'unposted';
    var r = (post.routes || []).filter(function (x) { return x.lead === me || (x.members || []).indexOf(me) !== -1; })[0];
    return !me || !r ? null : r.lead === me ? 'lead' : 'member';
  }
  var readOnly = false; // set by draw(): off the posted Board
  // Worked out from the current post every time, never cached: the 60 s post
  // check can make someone a lead (or stop them being one) mid-session.
  // Since 11/27/26 this gates only the posted lead's own work at a site (Matt's Q2, "Keep all four"): Copy for BT,
  // Clean again and its Undo, New snow (calloutsOn). Set truck is canSetTruck. None of them has a route limit.
  function canRunNow(ctx) { var S = ctx.S; return !!S.me && (S.me.role === 'admin' || standing(S) === 'lead'); }
  // Who runs the night (Matt, 11/25/26: "only the dispatchers can see the start storm, start check night, reopen storm,
  // print sheets, that whole tab", scope "All of it"): Matt, or a card marked Dispatcher (both sign in as admin). The
  // storm panel, the live view and its route drill-in, Problems, Callouts (and their snowfall fetch) and Hand off now.
  // A lead's Storm tab is the crew's (Q1, 11/27/26). The server refuses anyone else (auth.js DISPATCH).
  function runsStorm(ctx) { return !!ctx.S.me && ctx.S.me.role === 'admin'; }

  // The routes on offer. The crew's own route is the one in the newest post
  // (not stale) that lists them, as Tonight does; with no usable post there is
  // no "own" route, and the live board's routes are all that is known. With a usable post every post route comes back, in the post's
  // order; the ones the shared rule leaves out carry off: true (the crew's "Not on the Board (N)" fold under Other routes, Matt 12/8/26,
  // ruling R14). An own route is crewed, so it is never off. With no usable post nothing is off.
  function routesFor(S) {
    var me = S.me && S.me.crew_id, post = usablePost(S);
    var names = {};
    S.sites.forEach(function (s) { names[s.id] = s.name; });
    if (post) {
      // Tonight's routes (12/8/26): the post's routes the shared rule shows (crewed, or with real activity this shift) are on the
      // Storm tab's Other routes; the rest are marked off and go in its fold (R14). The crew's own are crewed, and shownIds keeps every
      // crewed post route (R8), so they are never off.
      var ids = shownIds(S, post);
      return (post.routes || []).map(function (r) {
        return { id: r.id, name: r.name, sites: (r.sites || []).map(function (s) { return { id: s.id, name: s.name || names[s.id] || s.id }; }),
          mine: !!me && (r.lead === me || (r.members || []).indexOf(me) !== -1), off: ids !== null && ids.indexOf(r.id) === -1 };
      });
    }
    return S.routes.filter(function (r) { return !r.archived; })
      .sort(function (a, b) { return String(a.name).localeCompare(String(b.name), undefined, { numeric: true }); })
      .map(function (r) {
        return { id: r.id, name: r.name, mine: false,
          sites: (r.site_ids || []).map(function (id) { return { id: id, name: names[id] || id }; }) };
      });
  }

  function headText(st) {
    if (!loaded) return unreachable ? "Can't reach the server. Trying again." : 'Checking for a storm…';
    if (st.open && st.check) return 'Check night open';   // a check night has no weather words: Snowing / Snow stopped is refused by the server
    return st.open ? 'Storm open · ' + (st.snowing ? 'Snowing' : 'Snow stopped') : 'No storm open';
  }

  // ---------- trucks ----------
  // The truck for a route and shift is the newest Trucks row (higher seq wins); with none, the one
  // the post carries for that same shift; with neither, blank (it prints as a dash, never a guess).
  function truckFor(S, routeId, shiftId) {
    var best = null, post = S.post, slot = null;
    (S.trucks || []).forEach(function (t) {
      if (t.route_id === routeId && t.shift_id === shiftId && (!best || Number(t.seq) > Number(best.seq))) best = t;
    });
    if (best && String(best.truck || '').trim() !== '') return String(best.truck);
    if (post && post.shift === shiftId) slot = (post.routes || []).filter(function (r) { return r.id === routeId; })[0];
    return slot && slot.truck ? String(slot.truck) : '';
  }

  // Which shift a truck is for (final review C1). Matt sets trucks ahead, in the afternoon, for the night
  // he is about to post, while the shift RUNNING is still the day. So the shift is the current post's (not
  // stale); with no current post, the one Matt picked for his Board (asked once); else none yet. The
  // Board sends it, and the Board, Tonight, the live view and a lead's route all SHOW that same shift's
  // truck (with nothing posted or picked: the shift running), so a saved truck never blanks.
  // The newest post when it is not stale, else null: the one rule for "is there a posted Board tonight" (tonight's routes, 12/8/26).
  function usablePost(S) { return S.post && !CrewTime.isStale(S.post.shift, nowIso()) ? S.post : null; }
  function postShift(S) { var p = usablePost(S); return p ? p.shift : null; }
  // The route ids tonight's Board shows (the shared CrewRouteSheet.shownRouteIds), or null when there is no post: one question for
  // the admin live view (shownRoutes), the crew's Other routes (routesFor) and the crew's Tonight tab (boardui renderTonight), so
  // they can never ask different ones. Ruling R11 (12/8/26): each screen asks about the routes IT CAN DRAW. The crew screens (routesFor,
  // renderTonight) draw post.routes, so ruling R8 (fix wave C1) stands for them (fromPost true): a crew phone reads S.routes only at
  // sign-in, while S.post is read again on every wake; so the routes asked about are S.routes PLUS every post route this phone has
  // never seen, holding the sites the post lists for it (a route made or restored after sign-in can be crewed, and its sites count as
  // held), and every route the post crews is in the answer whatever S.routes says (archived there or missing): the crew's own route
  // never vanishes. Matt's and the dispatcher's live view (shownRoutes) draws liveRoutes(S) only, so it passes fromPost false and asks
  // about S.routes alone: a post route it cannot draw must not hold the sites of one it can, or live work lands on no card.
  // Without lib/routesheet.js (a cut-off load) the answer is null, every route, as before 12/8/26 (M2). No o.sites (ruling R9).
  function shownIds(S, post, fromPost) {
    if (typeof CrewRouteSheet === 'undefined') return null;
    var routes = (S.routes || []).slice(), seen = {};
    routes.forEach(function (r) { seen[r.id] = true; });
    ((fromPost !== false && post && post.routes) || []).forEach(function (slot) {
      if (seen[slot.id]) return;
      seen[slot.id] = true;
      routes.push({ id: slot.id, name: slot.name, site_ids: (slot.sites || []).map(function (x) { return x.id; }) });
    });
    var ids = CrewRouteSheet.shownRouteIds({ routes: routes, post: post, log: S.log, visits: S.visits,
      storm_id: CrewShiftLog.stormState(S.storms).storm_id, shift_id: CrewShiftLog.shiftFor(nowIso(), S.storms) });
    if (ids === null) return null;
    CrewRouteSheet.crewedRouteIds(post).forEach(function (id) { if (ids.indexOf(id) === -1) ids.push(id); });
    return ids;
  }
  // 10/4/26: in the afternoon the DAY post is still current while Matt plans TONIGHT, so "the post's shift"
  // filed his trucks under the day. When a LATER shift is on offer, the post's shift is no longer a safe
  // guess: use the shift he picked (still on offer, at or after the post's), else none, and Save asks
  // Day or Night. With nothing later on offer, the post's shift is the only sensible one. The pick lasts
  // until reload, never stored.
  function boardShift(S) {
    var ps = postShift(S), now = nowIso(), offer = CrewTime.shiftChoices(now);
    if (!ps) return pickedShift && !CrewTime.isStale(pickedShift, now) ? pickedShift : null;
    var later = offer.some(function (id) { return CrewTime.shiftKey(id) > CrewTime.shiftKey(ps); });
    if (!later) return ps;
    return pickedShift && offer.indexOf(pickedShift) !== -1 && CrewTime.shiftKey(pickedShift) >= CrewTime.shiftKey(ps) ? pickedShift : null;
  }
  // Change (the Board's #truckchange): the pick, offered from the post's shift on.
  function setPickedShift(s) { pickedShift = s; }
  function shownShift(S) { return boardShift(S) || dayShift(S); }

  // A lead changes the truck of the route the post has them leading, and no other. (The server checks
  // the live Board, and says so if the two disagree.) Crew never; Matt sets them on the Board.
  // A lead's truck is always filed under the shift RUNNING (the server's), so the box is offered only
  // while the posted shift is the one running: a post for tonight, read at 4 PM, shows tonight's truck
  // read-only (Matt's to set), instead of a box whose save would land on the day.
  function canSetTruck(S, routeId) {
    var me = S.me && S.me.crew_id, post = S.post;
    if (!S.me || !me || !post || CrewTime.isStale(post.shift, nowIso())) return false; // the Board, not the roster flag
    if (post.shift !== dayShift(S)) return false;
    var slot = (post.routes || []).filter(function (r) { return r.id === routeId; })[0];
    return !!slot && slot.lead === me;
  }

  // One truck line per route: read-only text, or (edit) a box and Save. Used by the Storm tab and Matt's
  // Board. The shift shown is shownShift() unless one is named (Tonight names its post's).
  function truckHtml(ctx, routeId, edit, shiftId) {
    var S = ctx.S, esc = ctx.esc, id = esc(routeId), cur = truckFor(S, routeId, shiftId === undefined ? shownShift(S) : shiftId);
    if (!edit) return '<div class="truckrow" data-truckrow="' + id + '">Truck: <b>' + (cur ? esc(cur) : '—') + '</b></div>';
    var val = truckDrafts[routeId] !== undefined ? truckDrafts[routeId] : cur;
    return '<div class="truckrow edit" data-truckrow="' + id + '"><label>Truck <input data-truckinput="' + id + '" maxlength="20" autocomplete="off" value="' + esc(val) + '"></label>' +
      '<button class="small" data-settruck="' + id + '"' + (truckBusy[routeId] ? ' disabled aria-busy="true"' : '') + '>Save</button>' +
      (truckErr[routeId] ? '<div class="err" role="alert">' + esc(truckErr[routeId]) + '</div>' : '') + '</div>';
  }

  // Redraw whichever screen the box is on. The Storm tab's own draw leaves an open map alone.
  function redraw(ctx) {
    if (ctx.S.tab === 'storm') draw(ctx);
    else if (ctx.S.tab === 'board') ctx.render();
  }

  async function saveTruck(ctx, routeId) {
    if (truckBusy[routeId]) return;
    var box = findBy('[data-truckinput]', 'data-truckinput', routeId);
    var value = String(box ? box.value : (truckDrafts[routeId] || '')).trim();
    if (value === '') { truckErr[routeId] = 'Type the truck first'; return redraw(ctx); }
    // Matt names the shift (the server refuses his truck without one on offer now): the current post's,
    // else the one he picked. Nothing posted and nothing picked: ask once, with the Post's own picker.
    // A lead sends none: theirs is always the shift running, the server's.
    var payload = { route_id: routeId, truck: value };
    if (ctx.S.me && ctx.S.me.role === 'admin') {
      payload.shift = boardShift(ctx.S);
      if (!payload.shift) {
        truckDrafts[routeId] = value;
        return SnowBoardUI.pickShift(ctx, 'Trucks for which shift?', function (s) { pickedShift = s; saveTruck(ctx, routeId); }, postShift(ctx.S));
      }
    }
    truckBusy[routeId] = true;
    delete truckErr[routeId];
    var btn = findBy('[data-settruck]', 'data-settruck', routeId);
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    var g = gen, r;
    // The route, the truck and (Matt) the shift: the server stamps who set it and when.
    try { r = await ctx.call('setTruck', payload); }
    catch (e) { r = { ok: false, code: 'network' }; }
    if (g !== gen) return; // signed out meanwhile; reset() already cleared everything
    delete truckBusy[routeId];
    if (r.ok) {
      ctx.S.trucks = mergeRows(ctx.S.trucks, [r.record]);
      delete truckDrafts[routeId];
      if (ctx.toast) ctx.toast('Truck saved');
      return redraw(ctx);
    }
    if (r.code === 'signin') return ctx.signedOut(r.reason);
    truckErr[routeId] = 'Not saved: ' + (r.code === 'network' ? 'no signal' : (r.reason || 'try again'));
    redraw(ctx);
  }

  // What is typed survives a redraw (a poll can land mid-typing), and Enter saves.
  document.addEventListener('input', function (ev) {
    var t = ev.target;
    if (t && t.dataset && t.dataset.truckinput !== undefined) truckDrafts[t.dataset.truckinput] = t.value;
  });
  // Enter in a truck box (app.js hands every keydown here with its ctx, as it does clicks): it must work
  // on the Board even if the Storm tab was never drawn, so it never leans on ctxRef.
  function onKeydown(ev, ctx) {
    var t = ev.target;
    if (ev.key !== 'Enter' || !t || !t.dataset || t.dataset.truckinput === undefined) return false;
    if (ctx.S.tab !== 'storm' && ctx.S.tab !== 'board') return false;
    // preventDefault: Save may open the shift picker, whose first button takes focus; without this the
    // same Enter's keypress lands on it and picks the earliest shift: the silent guess Matt does not want.
    ev.preventDefault();
    saveTruck(ctx, t.dataset.truckinput);
    return true;
  }

  // On Matt's Board: a poll that lands puts the newest trucks in the boxes, but never over what is being
  // typed (a box with focus, or a draft not yet saved) or a save on its way.
  function refreshBoardTrucks(ctx) {
    var S = ctx.S;
    if (S.tab !== 'board') return;
    Array.prototype.forEach.call(document.querySelectorAll('[data-truckinput]'), function (box) {
      var id = box.getAttribute('data-truckinput');
      if (box === document.activeElement || truckDrafts[id] !== undefined || truckBusy[id]) return;
      box.value = truckFor(S, id, shownShift(S));
    });
  }

  // ---------- Sheets status (Matt) ----------
  var MAKING_MS = 10 * 60 * 1000;
  // Every Sheets row belongs to one set (handoff sheets, 10/5/26): one End's or one handoff's, named by
  // made_for and for_seq. A row from before then has neither: it is its End's, for_seq its end_seq. kind
  // is 'route' (a route sheet) or 'day' (a day handoff sheet); a row from before then is a route sheet.
  // Take each row's name as given: the server can add " (2)" to it.
  function madeFor(r) { return r.made_for || 'end'; }
  function forSeq(r) { return Number(r.made_for ? r.for_seq : r.end_seq); }
  function sheetKind(r) { return r.kind || 'route'; }
  // The server's clearing row (R22, Crew times, 11/11/26): a later run worked the Crew times sheets out, so the failed placeholder it
  // shares a key with (kind clock, blank shift_id) is no longer a failure. It is status 'saved' with no file and is not a sheet:
  // neither saved nor failed. A sheet cell may hand the flag back as the word.
  function isCleared(r) { return r.cleared === true || String(r.cleared).toLowerCase() === 'true'; }
  // The newest row per sheet (a Retry adds a row; it never edits one) among the storm's rows keep() takes.
  function newestSheets(S, stormId, keep) {
    var newest = {};
    (S.sheets || []).forEach(function (r) {
      if (r.storm_id !== stormId || !keep(r)) return;
      var k = sheetKind(r) + '|' + r.route_id + '|' + r.shift_id;
      if (!newest[k] || Number(r.seq) > Number(newest[k].seq)) newest[k] = r;
    });
    return newest;
  }
  // Ten minutes after the row that queued them, sheets still missing are not "being made": the job never
  // ran, or died part way. Retry is offered then (the server counts what is owed from the rows).
  function lateSince(at) { return Date.parse(nowIso()) - Date.parse(at) >= MAKING_MS; }

  // The sheets a handoff's set holds, by the server's own rule (snow-app-script Code.js handoffJobs_), in the
  // keys newestSheets makes: its night route sheets (CrewHandoff.nightSheets: the shared rule, the handoff
  // moment on its frozen night_routes) and its day sheets, one per crewed day route of the handoff moment
  // (CrewHandoff.handoffData of CrewHandoff.snapshot), or the one left-by-night sheet (route '') when there is
  // none or the day part cannot be worked out, as the server makes it. Throws when the night part cannot be.
  // Only Matt's phone asks (his rows carry truck_seq; his poll carries every Post, with posted_at).
  function handoffSet(S, st, h) {
    var o = sheetOpts(S, st), keys = {}, nights = CrewHandoff.nightSheets(o, h), dayIds = [];
    nights.forEach(function (p) { keys['route|' + p.route_id + '|' + p.shift_id] = true; });
    try { dayIds = CrewHandoff.handoffData(CrewHandoff.snapshot(o, h), h).dayRoutes.map(function (r) { return r.route_id; }); }
    catch (e) { dayIds = []; }
    if (!dayIds.length) dayIds = [''];
    var dayShift = CrewHandoff.dayShiftOf(h.shift_id);
    dayIds.forEach(function (id) { keys['day|' + id + '|' + dayShift] = true; });
    return { nights: nights.length, keys: keys };
  }

  // While the storm is open: the newest handoff's set (rows made_for 'handoff', for_seq its seq). The count
  // Matt reads is the night's route sheets, held against the night sheets the handoff owes (as the End's
  // "k of M"); a failed sheet of either kind is "not saved", with Retry (the server retries an open storm's
  // handoff set). No row yet: the job has not got to it, making. Day sheets are not counted against a total.
  // Only a sheet still in the set counts (final review M3, 10/5/26): the server owes only those (owedIn_), so a
  // failed row for a route archived since, or a left-by-night row from a run that could not work out the day
  // routes, would show a Retry the server can only answer "That storm is open". When the set cannot be worked out
  // on this phone, every row counts (the server, which cannot work it out either, takes that set's Retry).
  function handoffStatus(S, st) {
    if (typeof CrewHandoff === 'undefined') return null; // lib/handoff.js missing: no line, as with no handoff
    var h = CrewHandoff.newestHandoff(S.storms, st.storm_id);
    if (!h) return null;
    var newest = newestSheets(S, st.storm_id, function (r) { return madeFor(r) === 'handoff' && forSeq(r) === Number(h.seq); });
    var keys = Object.keys(newest), nights = 0, failed = 0, late = lateSince(h.at), set = null;
    if (!keys.length) return { text: 'Handoff sheets: making…', retry: late };
    try { set = handoffSet(S, st, h); } catch (e) { set = null; }
    keys.forEach(function (k) {
      if (set && !set.keys[k]) return;
      if (newest[k].status !== 'saved') failed++;
      else if (sheetKind(newest[k]) === 'route') nights++;
    });
    if (failed) return { text: 'Handoff sheets: ' + failed + ' not saved', retry: true };
    if (set && nights < set.nights) {
      var of = 'Handoff sheets: ' + nights + ' of ' + set.nights + ' saved';
      return late ? { text: of, retry: true } : { text: of + ' · making…', retry: false };
    }
    return { text: 'Night sheets saved at handoff ' + CrewRouteSheet.clock(h.at) + ' (' + nights + ')', retry: false };
  }

  // Once the storm is closed, only the newest End counts: a sheet from an earlier End is an older set. Of
  // the rows for that End, the newest per sheet is the one that stands. No row yet = making.
  function sheetsStatus(S, st) {
    if (!st.storm_id) return null;
    if (st.open) return handoffStatus(S, st);
    var ends = (S.storms || []).filter(function (r) { return r.storm_id === st.storm_id && r.kind === 'end'; });
    if (!ends.length) return null;
    var endSeq = Math.max.apply(null, ends.map(function (r) { return Number(r.seq); }));
    var newest = newestSheets(S, st.storm_id, function (r) { return madeFor(r) === 'end' && forSeq(r) === endSeq; });
    var savedRoute = 0, savedClock = 0, failed = 0, counted = 0;
    var end = ends.filter(function (r) { return Number(r.seq) === endSeq; })[0];
    var late = lateSince(end.at);
    // Saved rows alone can hide a sheet that was never made (a run cut short): compare with the sheets
    // this phone expects, the same list the Print view builds.
    var pairs = null;
    try { pairs = CrewRouteSheet.sheetsFor(sheetOpts(S, st)); } catch (e) { pairs = null; }
    var expected = pairs ? pairs.length : null;
    // A night a handoff saved is not made again at Close unless it changed after the handoff (the server's
    // rule), so the End may write no row for it. An expected sheet with no End row stands on the newest
    // handoff copy of that route and night, from any handoff of the storm.
    if (pairs) {
      var copies = newestSheets(S, st.storm_id, function (r) { return madeFor(r) === 'handoff' && sheetKind(r) === 'route'; });
      pairs.forEach(function (p) {
        var k = 'route|' + p.route_id + '|' + p.shift_id;
        if (!newest[k] && copies[k]) newest[k] = copies[k];
      });
    }
    // Route sheets are counted against what this phone expects, on their own: a saved Crew times row ('clock') can never stand
    // in for a missing route sheet, and the phone never works out how many Crew times sheets are owed (R22).
    Object.keys(newest).forEach(function (k) {
      var r = newest[k];
      if (isCleared(r)) return;
      counted++;
      if (r.status !== 'saved') failed++;
      else if (sheetKind(r) === 'clock') savedClock++;
      else savedRoute++;
    });
    if (!counted) {
      // Nothing was tapped, carded or posted: no sheet is owed and the job writes no row. Saying
      // "making…" (and later Retry, which can only answer "Nothing to retry") would wait forever.
      if (expected === 0) return { text: 'Sheets: none (nothing logged)', retry: false };
      return { text: 'Sheets: making…', retry: late };
    }
    if (failed) return { text: 'Sheets: ' + failed + ' not saved', retry: true };
    if (expected !== null && savedRoute < expected) {
      var of = 'Sheets: ' + savedRoute + ' of ' + expected + ' saved';
      return late ? { text: of, retry: true } : { text: of + ' · making…', retry: false };
    }
    return { text: 'Sheets: ' + (savedRoute + savedClock) + ' saved', retry: false };
  }

  // What the sheets are built from: the phone's own rows, and every Post (final review I1): an earlier
  // shift's crew line comes from THAT shift's Post, as in the PDF. Matt's poll brings them all (S.posts,
  // slimmed); the post he just made, not polled yet, is added from S.post. With none polled, the newest.
  function postsFor(S) {
    var list = (S.posts || []).slice();
    if (S.post && !list.some(function (p) { return p.id === S.post.id; })) list.push(S.post);
    return list;
  }
  // Curbs for the crew (Matt, 11/13/26): the zones the crew's screens and sheets work from. A site whose box is not ticked has
  // no curb lines here. Matt's own surfaces (the map editor, pointsFor, sitePoint, refreshZones) keep S.zones. Memoised:
  // worked out again only when S.zones or S.sites is a different array than last time (every save and reload replaces them).
  var cz = { zones: null, sites: null, out: [] };
  function crewZonesOf(S) {
    if (cz.zones !== S.zones || cz.sites !== S.sites) { cz = { zones: S.zones, sites: S.sites, out: CrewShiftLog.crewZones(S.zones || [], S.sites || []) }; }
    return cz.out;
  }
  function sheetOpts(S, st) {
    // Heat off (12/23/26): a storm that is over is read with the heat as it was that night, so a later switch never rewrites it.
    var ended = CrewShiftLog.stormEndedAt(S.storms, st.storm_id);
    return { storm_id: st.storm_id, routes: S.routes, sites: S.sites, zones: ended ? CrewShiftLog.crewZones(S.zones || [], S.sites || [], ended) : crewZonesOf(S), crew: S.crew, log: S.log, visits: S.visits,
      posts: postsFor(S), moves: S.moves || [], trucks: S.trucks || [], storms: S.storms, clock: S.clock || [] };
  }

  function sheetsHtml(ctx, st) {
    var S = ctx.S, s = S.me && S.me.role === 'admin' ? sheetsStatus(S, st) : null;
    if (!s) return '';
    if (!s.retry) sheetsMsg = ''; // a Retry's answer is about failed sheets; none are left
    return '<div id="sheetsstatus" class="sheetsstatus" role="status"><span>' + ctx.esc(s.text) + (s.retry ? ' ·' : '') + '</span>' +
      (s.retry ? ' <button id="retrySheets" class="small"' + (retryBusy ? ' disabled aria-busy="true"' : '') + '>Retry</button>' : '') + '</div>' +
      (sheetsMsg ? '<div id="sheetsmsg" class="muted" role="status">' + ctx.esc(sheetsMsg) + '</div>' : '');
  }

  async function retrySheets(ctx) {
    var st = CrewShiftLog.stormState(ctx.S.storms);
    if (retryBusy || !st.storm_id) return;
    retryBusy = true;
    var g = gen, r;
    try { r = await ctx.call('retrySheets', { storm_id: st.storm_id }); }
    catch (e) { r = { ok: false, code: 'network' }; }
    if (g !== gen) return;
    retryBusy = false;
    if (r.ok) {
      sheetsMsg = r.running ? 'Sheets are being made now; your Retry is queued'
        : r.scheduled ? 'Retrying the sheets that were not saved. They are made in about a minute.' : 'Nothing to retry.';
    } else if (r.code === 'signin') return ctx.signedOut(r.reason);
    else sheetsMsg = 'Retry not sent: ' + (r.code === 'network' ? 'no signal' : (r.reason || 'try again'));
    draw(ctx);
  }

  // ---------- Print sheets ----------
  // Every sheet of the current or last storm, one per page, in an overlay on this page (never a new
  // window), then the phone's print. The sheets are built by CrewRouteSheet, the same file that makes
  // the PDFs in Drive, from what this phone holds. Back closes it (a step on the Back stack).
  // The sheet's stylesheet is written for a page of its own (a body rule, a bare *), so every rule is
  // put under #printsheets: it must not restyle the app.
  function scopeCss(css) {
    return String(css).replace(/(^|\})\s*([^{}@][^{}]*)\{/g, function (m, pre, sel) {
      return pre + '\n' + sel.split(',').map(function (s) {
        s = s.trim();
        // A selector that starts with the print area's own language attribute (the training record's [data-es-scope="es"] .tr-es)
        // names #printsheets itself, which SnowEs.scope sets it on: no space, or it would look for a child that carries it.
        if (s.indexOf('[data-es-scope') === 0) return '#printsheets' + s;
        return s === 'body' ? '#printsheets' : '#printsheets ' + s;
      }).join(', ') + ' {';
    });
  }

  // Print is Matt's (the spec: "Matt's live view"; final review I2). Only his phone holds every Post.
  function canPrint(S) { return !!S.me && S.me.role === 'admin'; }
  function printOpen() { return printing; }
  // body.printing scopes the @media print rule that hides the app (app.css): only while this view is open.
  function closePrint() {
    stopPrintWait();
    printing = false;
    document.body.classList.remove('printing');
    var box = document.getElementById('printview');
    if (box && pdfView()) pdfView().detach(box);   // a PDF still being made stops quietly
    if (box) box.remove();
  }
  // An iPhone's Home Screen app (12/16/26): it ignores window.print(), so there each print view makes a PDF of its pages and Print
  // hands it to the Share screen (lib/pdfview.js). Everywhere else wanted() is false and every view prints as it always has.
  function pdfView() { return typeof SnowPdfView !== 'undefined' ? SnowPdfView : null; }
  function pdfWanted() { var v = pdfView(); return !!v && v.wanted(); }
  // The PDF's name from the view's label: Print route lists -> Route lists.pdf, Print training -> Training.pdf.
  function pdfNameOf(label) { var s = String(label || 'Print').replace(/^Print\s+/, ''); return s.charAt(0).toUpperCase() + s.slice(1) + '.pdf'; }

  // The day handoff sheets (10/5/26), after the route sheets: the storm's newest handoff, one sheet per
  // crewed day route, else the one left-by-night sheet, drawn by CrewHandoff.handoffHtml (the code that
  // makes the PDFs) from this phone's rows as they are now. Each page is that document's body, under the
  // name its PDF has; its stylesheet (the route sheet's plus the part headings) is handed back for the
  // view. lib/handoff.js missing or no handoff: none. broken counts the sheets left out: a page that throws
  // or comes back with no body is never printed as a bare name (null: the data itself could not be built).
  function handoffPages(ctx, o, stormId, madeAt) {
    var out = { pages: [], css: null, broken: 0 }, data, ids;
    if (typeof CrewHandoff === 'undefined') return out;
    try {
      var h = CrewHandoff.newestHandoff(o.storms, stormId);
      if (!h) return out;
      data = CrewHandoff.handoffData(o, h);
      ids = data.dayRoutes.length ? data.dayRoutes.map(function (r) { return r.route_id; }) : [null];
    } catch (e) { return { pages: [], css: null, broken: null }; }
    ids.forEach(function (id) {
      try {
        var html = String(CrewHandoff.handoffHtml(data, id, madeAt));
        var css = /<style>([\s\S]*?)<\/style>/.exec(html), body = /<body>([\s\S]*)<\/body>/.exec(html);
        if (!body) throw new Error('no page body');
        if (css) out.css = css[1];
        out.pages.push('<div class="printname">' + ctx.esc(CrewHandoff.fileName(data, id)) + '</div>' + body[1]);
      } catch (e) { out.broken++; }
    });
    return out;
  }

  // The Crew times pages (times, 11/11/26): one per shift CrewRouteSheet.clockSheetsFor names for THIS storm (its span, and the one shift
  // before it when a crew was already on the clock: R3, R19), and only inside this phone's window (R37, R44): the current shift and the two
  // before it, the only Clock rows a phone is sure to hold whole (R10). An older night may be on the phone in part (rows that came by the
  // cursor); a page of it would look whole and not be, so it never prints. When the storm began before the window, older is true and the view
  // ends with one line saying where those nights are. Throws when a page cannot be built.
  function clockWindow(S) {
    // R44: THREE shifts, because an 18 hour limit can reach two names back (9:20 AM in day-D+1 minus 18 h is 3:20 PM in day-D). `before` is the OLDEST
    // shift of the window: the storm began before it, or not (clockOlder).
    var cur = dayShift(S), b1 = SnowSiteTimes.shiftBefore(cur), b2 = b1 ? SnowSiteTimes.shiftBefore(b1) : null, win = {};
    win[cur] = true;
    if (b1) win[b1] = true;
    if (b2) win[b2] = true;
    return { shifts: win, before: b2 || b1 };
  }
  function clockPages(S, o, madeAt) {
    var win = clockWindow(S).shifts, pages = [];
    CrewRouteSheet.clockSheetsFor(o).forEach(function (p) {
      if (!win[p.shift_id]) return;
      pages.push(CrewRouteSheet.clockSheetBody(CrewRouteSheet.clockSheetData(o, p.shift_id), madeAt));
    });
    return pages;
  }
  // R37 (amended): the line shows when (a) the storm began before the window, or (b) clockSheetsFor names a shift outside the window
  // (rows this phone happens to hold, whose page was skipped). Not merely because the start shift is the shift before. It does not depend on
  // a page having been built; if clockSheetsFor throws, rule (a) alone decides. A storm with no start row has no first shift.
  function clockOlder(S, st, o) {
    try {
      var win = clockWindow(S);
      var outside = false;
      try { outside = CrewRouteSheet.clockSheetsFor(o).some(function (p) { return !win.shifts[p.shift_id]; }); } catch (e) { outside = false; }
      if (outside) return true;
      var before = win.before;
      var first = (S.storms || []).filter(function (r) { return r.storm_id === st.storm_id && r.kind === 'start'; })
        .sort(function (a, b) { return Number(a.seq) - Number(b.seq); })[0];
      return !!first && !!before && CrewTime.shiftKey(CrewShiftLog.shiftFor(first.at, S.storms)) < CrewTime.shiftKey(before);
    } catch (e) { return false; }
  }

  function openPrint(ctx) {
    var S = ctx.S, st = CrewShiftLog.stormState(S.storms);
    if (printing || !canPrint(S) || !st.storm_id) return;
    var o = sheetOpts(S, st);
    var pages, madeAt = nowIso();
    try {
      pages = CrewRouteSheet.sheetsFor(o).map(function (p) {
        return CrewRouteSheet.sheetBody(CrewRouteSheet.sheetData(o, p.route_id, p.shift_id), madeAt, false);
      });
    } catch (e) { ctx.toast("The sheets couldn't be built on this phone. Try again."); return; }
    // The route sheets still print when the day handoff sheets cannot be built.
    var day = handoffPages(ctx, o, st.storm_id, madeAt);
    if (day.broken === null) ctx.toast("The day handoff sheets couldn't be built on this phone.");
    else if (day.broken) ctx.toast(day.broken + (day.broken === 1 ? ' day handoff sheet' : ' day handoff sheets') + " couldn't be built on this phone.");
    pages = pages.concat(day.pages);
    // The Crew times pages come last. They never stop the sheets above: a page that cannot be built is said, the rest still open.
    try { pages = pages.concat(clockPages(S, o, madeAt)); } catch (e) { ctx.toast("The Crew times sheet couldn't be built on this phone."); }
    // R37 amended 2 (I2): while the storm is open the earlier nights' sheets do not exist yet; they are saved when it ends.
    var olderWords = st.open ? 'Crew times here cover the last three shifts only. Earlier nights are saved when the storm ends.'
      : 'Crew times here cover the last three shifts only. Earlier nights, if any were recorded, are in the saved sheets.';
    var older = clockOlder(S, st, o) ? '<p id="clockOlder">' + ctx.esc(olderWords) + '</p>' : '';
    var style = document.getElementById('printstyle');
    if (!style) { style = document.createElement('style'); style.id = 'printstyle'; document.head.appendChild(style); }
    // The sheet css breaks after every .sheet but the LAST child; the older-nights line follows the last sheet, so that sheet must not break
    // before it (the line would print alone on a page of its own).
    style.textContent = scopeCss(day.css || CrewRouteSheet.css) + '\n#printsheets .sheet:has(+ #clockOlder) { page-break-after: auto; break-after: auto; }';
    var box = document.createElement('div');
    box.id = 'printview';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Print sheets');
    box.innerHTML = '<div id="printbar"><button id="printBack" class="small">‹ Back</button>' +
      '<span class="muted">' + pages.length + (pages.length === 1 ? ' sheet' : ' sheets') + '</span>' +
      '<button id="printNow" class="primary">Print</button></div>' +
      '<div id="printsheets">' + (pages.join('\n') || '<p id="printEmpty">No sheets yet: no route has a tap, a site card or a posted crew this storm.</p>') + older + '</div>';
    holdPages(box.querySelector('#printsheets'));
    document.body.appendChild(box);
    document.body.classList.add('printing');
    printing = true;
    ctx.syncHistory();
    box.scrollTop = 0;
    if (pages.length && pdfView()) pdfView().attach(box, { name: 'Route sheets.pdf' });
    if (pages.length && !pdfWanted()) window.print();
  }

  // The night's record (Print sheets, Print crew times) is the Drive PDFs' twin and stays English (Spanish everywhere,
  // 11/25/26): every page is marked data-no-es BEFORE the box joins the page, so a phone set to ES never translates it
  // after the print starts (it used to: "Sidewalk 2" read "Banqueta 2"). The app's own lines around the pages (no sheets
  // yet, the older nights) still follow the phone.
  function holdPages(sheets) {
    if (!sheets) return;
    Array.prototype.forEach.call(sheets.children, function (el) { if (el.id !== 'clockOlder' && el.id !== 'printEmpty') el.setAttribute('data-no-es', ''); });
  }

  // The print screen's English | Español buttons (Matt, 11/25/26): they redraw the pages only (SnowEs.scope on
  // #printsheets); the bar follows the phone. English and Español are each in their own language, never translated.
  function printLangBar(cur) {
    var b = function (l, word) { return '<button type="button" class="small" data-printlang="' + l + '" aria-pressed="' + (cur === l) + '">' + word + '</button>'; };
    return '<span class="print-lang" role="group" aria-label="Language">' + b('en', 'English') + b('es', 'Español') + '</span>';
  }
  function setPrintLang(next) {
    var sheets = document.getElementById('printsheets');
    if (!sheets || typeof SnowEs === 'undefined' || !SnowEs.scope) return;
    SnowEs.scope(sheets, next);
    Array.prototype.forEach.call(document.querySelectorAll('#printbar [data-printlang]'), function (b) { b.setAttribute('aria-pressed', String(b.dataset.printlang === next)); });
    autoPrint = false;   // the person has taken the print over: they tap Print (route list polish)
    holding = next === 'es';   // Español waits again for what it needs; English never waits
    printWait();
  }
  // A view's pages in the phone's language on open (an English phone opens English, a Spanish one Spanish).
  function scopePages(sheets) {
    if (sheets && typeof SnowEs !== 'undefined' && SnowEs.scope) SnowEs.scope(sheets, SnowEs.lang());
  }
  function phoneLang() { return typeof SnowEs !== 'undefined' ? SnowEs.lang() : 'en'; }

  // ---------- Print route lists (Matt, 11/10/26) ----------
  // One page per live route: the plan on paper (crew from the Board as it stands, the sites in the route's
  // order, their walks as the Storm tab lists them), never the log. For a crew that is not in the app yet.
  // The same overlay as Print sheets (one at a time, Back closes it); the pages are lib/routelist.js.
  // The labels are English here; the print screen's English | Español buttons put the pages in either language, and they
  // open in the phone's own (data sits under data-no-es).
  function openRouteLists(ctx) {
    var S = ctx.S;
    if (printing || !canPrint(S)) return;
    var pages;
    try {
      // With a usable post, only the routes it crews print (Matt 12/8/26: "Only posted routes"); no post, every live route.
      var post = usablePost(S);
      pages = SnowRouteList.pages({ routes: S.routes, sites: S.sites, zones: crewZonesOf(S), crew: S.crew, moves: S.moves,
        only: post ? CrewRouteSheet.crewedRouteIds(post) : undefined }).map(function (p) { return SnowRouteList.pageHtml(p); });
    } catch (e) { ctx.toast("The route lists couldn't be built on this phone. Try again."); return; }
    showPrintView(ctx, { label: 'Print route lists', css: SnowRouteList.css, pages: pages, one: ' route list', many: ' route lists', empty: '<p>No routes yet.</p>', langSwitch: true });
  }

  // ---------- Print waits for the Spanish (route list polish, Matt 11/26/26) ----------
  // A Spanish print's typed lines and names come from the typed-words layer (lib/estyped.js). While any of them is being asked
  // for, Print is held and the bar says how many; once none is, Print is back, with "N lines will print in English." and
  // Print anyway when some could not get their Spanish (the crew never gets a page hiding English the dispatcher was not told
  // about). The automatic print on open is decided once, the first time nothing is pending: it fires when nothing will print
  // in English, else it is dropped (a retry landing a minute later never prints by surprise). A tap on English or Español
  // hands the print to the person: no automatic print after it. An English print never waits. Driven by the layer's own
  // counts (SnowEsTyped.stateIn / onUpdate), never a timer.
  // Print is HELD only during the opening wait and the one after a tap on Español (holding, cleared the first time nothing is
  // pending). After that a line asked again (a "later" line's 60 s retry) never takes Print away: the bar says it is being
  // translated and the button stays Print anyway (final review I2, 11/26/26).
  // lastPending: the lines still being asked for when the bar was last drawn (an iPhone's PDF is made only once there are none).
  var waitOff = null, autoPrint = false, waitShown = null, holding = false, lastPending = 0;
  function stopPrintWait() { if (waitOff) waitOff(); waitOff = null; autoPrint = false; waitShown = null; holding = false; lastPending = 0; }
  function printWait() {
    var sheets = document.getElementById('printsheets'), btn = document.getElementById('printNow'), line = document.getElementById('printwait');
    if (!printing || !sheets || !btn || !line || !waitShown) return;
    var L = typeof SnowEsTyped !== 'undefined' && SnowEsTyped.stateIn ? SnowEsTyped : null;
    var st = L && sheets.getAttribute('data-es-scope') === 'es' ? L.stateIn(sheets) : { pending: 0, english: 0 };
    if (!st.pending) holding = false;
    lastPending = st.pending;
    var box = document.getElementById('printview'), pdf = pdfView();
    var msg = '';
    if (st.pending) msg = st.pending === 1 ? 'Translating 1 line…' : 'Translating ' + st.pending + ' lines…';
    else if (st.english) msg = st.english === 1 ? '1 line will print in English.' : st.english + ' lines will print in English.';
    var label = !holding && (st.pending || st.english) ? 'Print anyway' : 'Print';
    // on an iPhone's Home Screen app Print also waits for the PDF of the pages as they are now
    btn.disabled = holding || (!!pdf && !!box && pdf.busy(box));
    // written only when they change: on a Spanish phone the app's own pass translates what is written here
    if (waitShown.msg !== msg) { line.textContent = msg; waitShown.msg = msg; }
    if (waitShown.label !== label) { btn.textContent = label; waitShown.label = label; }
    // the automatic print: never on an iPhone's Home Screen app (it would do nothing; the person taps Print for the Share screen)
    if (autoPrint && !st.pending) { autoPrint = false; if (!st.english && !pdfWanted()) window.print(); }
    if (pdf && box) pdf.refresh(box);
  }

  // The print box the route lists and the Crew times share (one view at a time, Back closes it): o = { label, css, pages, one, many, empty, langSwitch }.
  // langSwitch: the English | Español buttons, the pages opening in the phone's language. Without it the pages are the English record (holdPages).
  function showPrintView(ctx, o) {
    var style = document.getElementById('printstyle');
    if (!style) { style = document.createElement('style'); style.id = 'printstyle'; document.head.appendChild(style); }
    style.textContent = scopeCss(o.css);
    var box = document.createElement('div');
    box.id = 'printview';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', o.label);
    box.innerHTML = '<div id="printbar"><button id="printBack" class="small">‹ Back</button>' +
      (o.langSwitch ? printLangBar(phoneLang()) : '') +
      '<span class="muted">' + o.pages.length + (o.pages.length === 1 ? o.one : o.many) + '</span>' +
      '<span id="printwait" class="printwait"></span>' +   // its own class: .muted is the count, which takes the bar's free space
      '<button id="printNow" class="primary">Print</button></div>' +
      '<div id="printsheets">' + (o.pages.join('\n') || o.empty) + '</div>';
    var sheets = box.querySelector('#printsheets');
    if (!o.langSwitch) holdPages(sheets);
    document.body.appendChild(box);
    if (o.langSwitch) scopePages(sheets); // now, not on the observer's next turn: the count below is next
    document.body.classList.add('printing');
    printing = true;
    ctx.syncHistory();
    box.scrollTop = 0;
    stopPrintWait();
    waitShown = { msg: '', label: 'Print' };   // what the bar was drawn with
    autoPrint = o.pages.length > 0;
    holding = true;                             // the opening wait (released at once when nothing is pending)
    // an iPhone's Home Screen app: a PDF of the pages once nothing is being asked for (lib/pdfview.js; nothing elsewhere)
    if (o.pages.length && pdfView()) pdfView().attach(box, { name: o.pdfName || pdfNameOf(o.label), ready: function () { return !holding && !lastPending; }, onState: printWait });
    if (o.langSwitch && typeof SnowEsTyped !== 'undefined' && SnowEsTyped.onUpdate) waitOff = SnowEsTyped.onUpdate(printWait);
    printWait();                                // prints now when nothing is pending (an English print, nothing to ask)
  }

  // ---------- Print crew times (R47, Matt 11/11/26) ----------
  // Any night's Crew times on paper, storm or not. One read lists the nights that have shift times (the server, whole winter, newest first);
  // a tap on a night reads that shift's rows and opens the same sheet the storm PDFs use. The rows are used for the sheet and dropped: they are
  // never merged into S.clock (the phone's own Clock rows stay the three-shift window, R10 / R37 / R44).
  var CN_FAIL = "Couldn't reach the server. Try again.";
  function cnDialog(ctx, inner) {
    ctx.$('dlgIn').innerHTML = '<h2>Print crew times</h2>' + inner + '<div class="row"><button id="dlgClose">Close</button></div>';
    ctx.showDialog();
  }
  function cnFail(ctx, r) {
    return '<p id="cnErr" class="err" role="alert">' + ctx.esc(!r || r.code === 'network' || !r.reason ? CN_FAIL : r.reason) + '</p>';
  }
  function cnLock(ctx, on) {
    clockNightsBusy = on;
    Array.prototype.forEach.call(document.querySelectorAll('#printCrewTimes, #dlgIn [data-clocknight]'), function (b) { b.disabled = on; });
  }
  async function openClockNights(ctx) {
    if (printing || !canPrint(ctx.S) || clockNightsBusy) return;
    cnLock(ctx, true);
    var g = gen, r;
    try { r = await ctx.call('getClockNights', {}); } catch (e) { r = { ok: false, code: 'network' }; }
    if (g !== gen) return; // signed out meanwhile; reset() already cleared everything
    cnLock(ctx, false);
    if (r.code === 'signin') return ctx.signedOut(r.reason);
    if (printing) return; // another print view opened while this read was out: the late list is dropped, never drawn over it
    if (!r.ok) return cnDialog(ctx, cnFail(ctx, r));
    var nights = r.nights || [];
    cnDialog(ctx, nights.length ? '<div class="col">' + nights.map(function (n) {
      return '<button data-clocknight="' + ctx.esc(n.shift_id) + '">' + ctx.esc(CrewTime.shiftLabel(n.shift_id) + ' \u00b7 ' + n.people + (n.people === 1 ? ' person' : ' people')) + '</button>';
    }).join('') + '</div><div id="cnMsg"></div>' : '<p>No shift times recorded yet.</p>');
  }
  async function openClockNight(ctx, shiftId) {
    if (printing || !canPrint(ctx.S) || clockNightsBusy) return;
    cnLock(ctx, true);
    var g = gen, r;
    try { r = await ctx.call('getClockNights', { shift_id: shiftId }); } catch (e) { r = { ok: false, code: 'network' }; }
    if (g !== gen) return;
    cnLock(ctx, false);
    if (r.code === 'signin') return ctx.signedOut(r.reason);
    if (printing) return; // as above: never a second print view
    var msg = document.getElementById('cnMsg');
    if (!r.ok) { if (msg) msg.innerHTML = cnFail(ctx, r); return; }
    var page;
    try {
      page = CrewRouteSheet.clockSheetBody(CrewRouteSheet.clockSheetData({ clock: r.rows || [], crew: ctx.S.crew }, shiftId), nowIso());
    } catch (e) { if (msg) msg.innerHTML = '<p id="cnErr" class="err" role="alert">' + ctx.esc("The Crew times sheet couldn't be built on this phone.") + '</p>'; return; }
    ctx.closeDialog();
    // English / Espanol (Spanish everywhere, Ship 2): every name in the table is data-no-es (routesheet.js clockSheetBody).
    showPrintView(ctx, { label: 'Print crew times', css: CrewRouteSheet.css, pages: [page], one: ' sheet', many: ' sheets', empty: '', langSwitch: true });
  }

  function warnHtml(ctx, key, newConcrete) {
    return '<div class="walk-warn" data-warn="' + ctx.esc(key) + '" role="status">It\'s still snowing: ' + (newConcrete === true ? 'sanded' : 'treated') + ' anyway</div>';
  }

  // A walk's name is a person's (a zone Matt typed) and stays as typed, EXCEPT a roll-up item the app named itself
  // (zone id 'curbs-N', CrewShiftLog.curbItems): that one is translated, so the Spanish crew read what orange asks (Matt, 11/12/26).
  // A walk's name. A zone's name is typed (data-no-es + data-typed: lib/estyped.js shows its Spanish, Spanish everywhere Ship 2);
  // the curb item and "Whole site" are the app's own words: a plain span, which a rule or a row translates ("Whole site" sat
  // under data-no-es before and read English on a Spanish phone).
  function walkNameSpan(esc, zoneId, name) {
    var own = /^curbs-\d+$/.test(String(zoneId)) || zoneId === 'whole';
    return (own ? '<span>' : '<span data-no-es data-typed>') + esc(name) + '</span>';
  }

  // Walk on the map (Matt, 11/27/26): "there's no way to learn them to which one's which". A walk row's Map button opens the site's
  // map on that walk (walkMapPressed). Every walk that is drawn has one, read-only or not: "Whole site" is no zone, and the map's own
  // card (onMap) is already on the map. A pin, then the word, its own text node so lib/es.js reads it as the site's Map (Mapa).
  var PIN = '<svg class="pin" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.6a2.6 2.6 0 1 1 0-5.2 2.6 2.6 0 0 1 0 5.2z"/></svg>';
  function walkHeadHtml(esc, key, w, onMap) {
    var name = '<div class="walk-name">' + walkNameSpan(esc, w.zone_id, w.name) + (w.type === 'heated' ? ' <span class="muted">heated</span>' : '') + '</div>';
    // Heat off (12/23/26): under the name, in the list and on the map card alike.
    var heat = w.heat_off === true ? '<div class="walk-heat">Heat is off: work it like a sidewalk</div>' : '';
    if (onMap || w.zone_id === 'whole') return name + heat;
    return '<div class="walk-head">' + name + '<button class="small walkmap" data-walkmap="' + esc(key) + '">' + PIN + 'Map</button></div>' + heat;
  }
  function walkHtml(ctx, site, w, states, onMap) {
    var esc = ctx.esc, key = CrewShiftLog.walkKey(site.id, w.zone_id), row = states[key], f = failed[key], nc = w.new_concrete === true;
    var html = '<div class="walk' + (inflight[key] ? ' pending' : '') + '" data-walkrow="' + esc(key) + '"' + (inflight[key] ? ' aria-busy="true"' : '') + '>' +
      walkHeadHtml(esc, key, w, onMap) +
      (nc ? '<div class="walk-nosalt"><i class="stripes"></i>' + esc(CrewShiftLog.NO_SALT) + '</div>' : '') +
      (readOnly ? '' : '<div class="walk-btns">' + CrewShiftLog.statesFor(w.type).map(function (s) {
        return '<button class="walkbtn s-' + s + '" data-walk="' + esc(key) + '" data-state="' + s + '" aria-pressed="' + (!!row && row.state === s) + '">' + stateLabel(s, nc) + '</button>';
      }).join('') + '</div>');
    if (row && CrewShiftLog.isHeatRow(row)) {
      // The switch's own row, not anyone's tap: no name, nothing to Undo.
      html += '<div class="walk-last"><span>' + esc(w.heat_off === true ? 'Not done: the heat went off ' + clock(row.at) : 'Not done: check it again, the heat is back on') + '</span></div>';
    } else if (row) {
      html += '<div class="walk-last"><span>' + esc([stateLabel(row.state, nc), row.by_name, clock(row.at)].filter(Boolean).join(' · ')) + '</span>' +
        // a crew member's note: in the reader's language on every phone (data-typed="crew"); the dash outside it
        (row.note ? '<span class="walk-note">— <span data-no-es data-typed="crew">' + esc(row.note) + '</span></span>' : '') +
        (readOnly ? '' : '<button class="small" data-undo="' + esc(row.seq) + '">Undo</button>') + '</div>';
    }
    // Treated while it is Snowing is allowed, never blocked: the server saved it
    // with snowing_warned, and the warning stays on the walk from that row.
    if ((row && row.state === 'treated' && row.snowing_warned === true) || warnNow[key]) html += warnHtml(ctx, key, nc);
    if (noteOpen[key]) {
      var d = drafts[key] || '';
      html += '<div class="notebox"><textarea data-note="' + esc(key) + '" rows="2" placeholder="What is the problem?">' + esc(d) + '</textarea>' +
        '<div class="row"><button class="primary" data-send="' + esc(key) + '"' + (d.trim() ? '' : ' disabled') + '>Save</button>' +
        '<button data-cancelnote="' + esc(key) + '">Cancel</button></div></div>';
    }
    if (f) {
      html += '<div class="walk-fail err" role="alert">Not saved: ' + esc(f.reason) +
        (f.retry ? ' <button class="small" data-retry="' + esc(key) + '">Retry</button>' : '') + '</div>';
    }
    return html + '</div>';
  }

  // Clean again (Part B1, Matt 10/4/26): the pass line under a site, with Undo for
  // Matt or a posted lead while nothing has been tapped since; a refusal shows here.
  function passHtml(ctx, site, st) {
    var S = ctx.S, esc = ctx.esc, f = failed[CrewShiftLog.walkKey(site.id, '*')], html = '';
    var info = st.storm_id ? CrewShiftLog.passInfo(S.log, st.storm_id, site.id) : { n: 1, again: null };
    if (info.n > 1 && info.again) {
      var canUndo = canRunNow(ctx) && !readOnly && CrewShiftLog.undoTarget(S.log, st.storm_id, info.again.seq).ok;
      // The storm's own 'stormed' row (Make it a storm on a check night) is the pass's start at every site: it is not a
      // Clean again and cannot be undone, so it reads like the PDF heading (final review 11/24/26).
      var stormed = info.again.state === 'stormed';
      html += '<div class="pass-line" data-passline="' + esc(site.id) + '"><span>' +
        esc(stormed ? 'Storm · became a storm ' + clock(info.again.at) + (info.again.by_name ? ' by ' + info.again.by_name : '')
          : 'Pass ' + info.n + ' · Clean again ' + clock(info.again.at) + (info.again.by_name ? ' by ' + info.again.by_name : '')) + '</span>' +
        (canUndo && !stormed ? '<button class="small" data-undo="' + esc(info.again.seq) + '">Undo</button>' : '') + '</div>';
    }
    return html + siteFailHtml(ctx, site.id, f);
  }

  // A Clean again or New snow that was not saved, under its site: Retry as a walk has (B2 review).
  function siteFailHtml(ctx, siteId, f) {
    if (!f) return '';
    return '<div class="err" role="alert">Not saved: ' + ctx.esc(f.reason) +
      (f.retry ? ' <button class="small" data-retry="' + ctx.esc(CrewShiftLog.walkKey(siteId, '*')) + '">Retry</button>' : '') + '</div>';
  }

  function confirmAgain(ctx, siteId) {
    var S = ctx.S, site = S.sites.filter(function (x) { return x.id === siteId; })[0], name = site ? site.name : siteId;
    var st = CrewShiftLog.stormState(S.storms), n = st.storm_id ? CrewShiftLog.passInfo(S.log, st.storm_id, siteId).n : 1;
    var nm = '<span data-no-es>' + ctx.esc(name) + '</span>';   // the site's name as typed (final review I1)
    var posted = !!btMark(S, st, siteId);
    ctx.$('dlgIn').innerHTML = '<h2>Clean ' + nm + ' again?</h2>' +
      '<p>Every walk at ' + nm + ctx.esc(' goes back to not done for pass ' + (n + 1) + '. Pass ' + n + ' stays on the record.') + '</p>' +
      // For BT posted (11/18/26): said only while this pass has no BT posted mark (it was Copy for BT's line, always shown).
      (posted ? '' : '<p class="muted">' + ctx.esc('Post pass ' + n + " in BT first if it isn't posted yet.") + '</p>') +
      '<div class="row"><button id="ag_yes" class="primary">Yes, clean again</button><button id="dlgClose">Cancel</button></div>';
    ctx.showDialog();
    ctx.$('ag_yes').onclick = function () {
      ctx.closeDialog();
      run(ctx, CrewShiftLog.walkKey(siteId, '*'), { action: 'cleanAgain', payload: { site_id: siteId } });
    };
  }

  // New snow (Part B2, Matt 10/4/26): Matt or a lead measures the inches since the last cleaning.
  // Sent as a number through run(), on the site's '*' key as Clean again is: one in flight, and a
  // refusal shows under the site. A blank box is never sent (Number('') would be a reading of 0).
  function confirmDepth(ctx, siteId) {
    var S = ctx.S, site = S.sites.filter(function (x) { return x.id === siteId; })[0], name = site ? site.name : siteId;
    ctx.$('dlgIn').innerHTML = '<h2>' + ctx.esc('New snow at ' + name) + '</h2>' +
      '<label for="dn_in">Inches since the last cleaning</label>' +
      '<input id="dn_in" type="number" inputmode="decimal" min="0" step="any" autocomplete="off">' +
      '<div id="dn_err" class="err" role="alert"></div>' +
      '<div class="row"><button id="dn_save" class="primary">Save</button><button id="dlgClose">Cancel</button></div>';
    ctx.showDialog();
    ctx.$('dn_save').onclick = function () {
      var raw = String(ctx.$('dn_in').value).trim();
      if (raw === '') { ctx.$('dn_err').textContent = 'Type the inches first'; return; }
      ctx.closeDialog();
      run(ctx, CrewShiftLog.walkKey(siteId, '*'), { action: 'depthNow', payload: { site_id: siteId, depth_in: Number(raw) } });
    };
  }

  // The address beside a short site code (Matt, 10/4/26); a post's sites carry no address.
  function addrOf(ctx, siteId) {
    var s = ctx.S.sites.filter(function (x) { return x.id === siteId; })[0];
    return s && s.address ? ' <span class="muted site-addr" data-no-es>' + ctx.esc(s.address) + '</span>' : '';
  }

  // ---------- site times (Matt, 11/10/26) ----------
  // Arrived / Left on each site, the line they make, and the dispatcher's Set times. The rows are the truth: a reply's
  // record is merged into S.log (run() does it, the way the poll does) and the screen is drawn again from siteClock over
  // THIS storm's rows alone (two storms can share a night). A time is read off its own string (SnowBtNote.clock), so the
  // line, the Site card and the BT post print the same text for the same value in any time zone.
  function tclock(iso) { return SnowBtNote.clock(iso); }
  function stormRows(S, st) { return st.storm_id ? S.log.filter(function (r) { return r.storm_id === st.storm_id; }) : []; }
  function markKey(siteId) { return 'mark:' + siteId; }
  function typedMarkHtml(ctx, by) {
    return ' <span class="typed-mark">(' + (by ? '<span>typed by</span> <span data-no-es>' + ctx.esc(by) + '</span>' : '<span>typed</span>') + ')</span>';
  }
  // One side of the line: its word, then the time when it was typed or tapped. A side that is only a walk tap (or has
  // nothing) prints its word and nothing after it: the line is for the marks, and a site with none reads as it always did.
  function sideHtml(ctx, word, at, how, by) {
    var h = '<span>' + word + '</span>';
    if (how === 'typed' || how === 'tapped') h += ' <b>' + ctx.esc(tclock(at)) + '</b>' + (how === 'typed' ? typedMarkHtml(ctx, by) : '');
    return h;
  }
  // R27: the visit a site's line, Undo and Left are about (lib/sitetimes.js visitShift) over THIS storm's rows. The Site card and
  // the BT post stay on the current shift: their other figures are per shift.
  function visitOf(ctx, siteId, st) { return SnowSiteTimes.visitShift(stormRows(ctx.S, st), siteId, dayShift(ctx.S), nowIso()); }
  function clockLineHtml(ctx, clk) {
    return sideHtml(ctx, 'In', clk.start, clk.startHow, clk.startBy) + ' · ' + sideHtml(ctx, 'Out', clk.finish, clk.finishHow, clk.finishBy);
  }
  function isMarked(how) { return how === 'typed' || how === 'tapped'; }
  function timesLineHtml(ctx, site, st) {
    var v = visitOf(ctx, site.id, st), clk = CrewShiftLog.siteClock(stormRows(ctx.S, st), site.id, v.shift);
    if (!isMarked(clk.startHow) && !isMarked(clk.finishHow)) return '';
    return '<div class="site-times" id="siteTimes-' + ctx.esc(site.id) + '">' +
      (v.earlier ? '<span>' + ctx.esc(CrewTime.shiftLabel(v.shift)) + '</span>: ' : '') + clockLineHtml(ctx, clk) + '</div>';
  }
  // Who is offered Arrived / Left / Undo: only while a storm is open, only off a read-only view, and for a non-admin on ANY site once
  // the phone knows they are on a route. An admin is on every site. With no fresh Post (standing 'unposted') the phone cannot tell the
  // route, so it offers them as it offers walk taps, and the server decides by the Board (R26).
  // HELP VISITS (Matt, 11/15/26): a crew on one route may help on another and clock it. The server saves that row and flags it off
  // route, as it does a walk tap there, and refuses only a person on no live route (siteGate_), so the phone no longer limits a person
  // on a route to that route's sites. `siteId` stays in the signature (callers pass it) but no longer decides.
  function canMarkSite(ctx, siteId, st) {
    var S = ctx.S;
    if (!S.me || !st.open || readOnly) return false;
    if (S.me.role === 'admin') return true;
    if (standing(S) === 'unposted') return true;
    return routesFor(S).some(function (r) { return r.mine; });
  }
  // The buttons, from the rows only, and never one the server would refuse (siteMark_ / undoSiteMark_ / markShift_):
  //  - the shown visit is the current shift, and its state is the LATEST standing tapped mark there (R38): none -> Arrived (and Left
  //    when the start side is typed); Arrived -> Left + Undo(that Arrived); Left -> Arrived (a return visit) + Undo(that Left);
  //  - an earlier visit still open (a tapped Arrived, no tapped Left): Undo(arrived) + Left + Arrived (R32: a new visit; the server files that Left with
  //    the earlier shift); an earlier visit not open (closed, or typed only): Arrived (a new visit, in the current shift),
  //    plus Undo(left) when a tapped Left stands there, and no Left.
  // A typed time has no Undo: type it again.
  function marksHtml(ctx, site, st) {
    if (!canMarkSite(ctx, site.id, st)) return '';
    var S = ctx.S, esc = ctx.esc, key = markKey(site.id), f = failed[key], v = visitOf(ctx, site.id, st);
    var arr = CrewShiftLog.markUndoTarget(S.log, st.storm_id, site.id, v.shift, 'arrived').ok;
    var left = CrewShiftLog.markUndoTarget(S.log, st.storm_id, site.id, v.shift, 'left').ok;
    var last = CrewShiftLog.latestMark(S.log, st.storm_id, site.id, v.shift);   // R38: the visit is in the state of the latest standing mark
    var clk = CrewShiftLog.siteClock(stormRows(S, st), site.id, v.shift);
    function undo(kind) { return '<button class="small markbtn" data-markundo="' + esc(site.id) + ':' + kind + '">Undo</button>'; }
    var arrivedBtn = '<button class="markbtn" data-arrived="' + esc(site.id) + '">Arrived</button>';
    var leftBtn = '<button class="markbtn" data-left="' + esc(site.id) + '">Left</button>';
    var btns = '';
    if (v.earlier) {
      // R43: the earlier visit is OPEN when its latest standing mark is an Arrived (a return visit after a Left counts).
      // R45: the earlier visit offers Left only while its Arrived is within the 18 h limit: past it the server files that Left in the current shift (an Out
      // with no In), so the phone offers Arrived and the Arrived's Undo and no Left.
      if (last && last.state === 'arrived' && SnowSiteTimes.arrivedWithin(last.at, nowIso())) btns += undo('arrived') + leftBtn + arrivedBtn;   // R32: a day crew may arrive while last night's visit is open
      else if (last && last.state === 'arrived') btns += arrivedBtn + undo('arrived');
      else btns += arrivedBtn + (last && last.state === 'left' ? undo('left') : '');
    } else {
      if (!last) btns += arrivedBtn + (isMarked(clk.startHow) ? leftBtn : '');
      else if (last.state === 'arrived') btns += undo('arrived') + leftBtn;
      else btns += arrivedBtn + undo('left');
    }
    if (S.me.role === 'admin') btns += '<button class="small" data-settimes="' + esc(site.id) + '">Set times</button>';
    return '<div class="site-marks' + (inflight[key] ? ' pending' : '') + '" data-markrow="' + esc(site.id) + '"' + (inflight[key] ? ' aria-busy="true"' : '') + '>' + btns +
      (f ? '<div class="walk-fail err" role="alert">Not saved: ' + esc(f.reason) + (f.retry ? ' <button class="small" data-retry="' + esc(key) + '">Retry</button>' : '') + '</div>' : '') + '</div>';
  }
  function markSite(ctx, siteId, kind, undo) {
    var st = CrewShiftLog.stormState(ctx.S.storms);
    if (!canMarkSite(ctx, siteId, st)) return;
    var payload = { site_id: siteId, kind: kind };
    if (undo) {
      // R41: name the row this Undo was showing (the newest standing mark of that kind in the shown visit), read now. A Retry resends the
      // same body, so a replay after a lost reply is the same request for the same row and the server writes nothing twice.
      var shownVisit = SnowSiteTimes.visitShift(stormRows(ctx.S, st), siteId, dayShift(ctx.S), nowIso());
      var tgt = CrewShiftLog.markUndoTarget(ctx.S.log, st.storm_id, siteId, shownVisit.shift, kind);
      if (tgt.ok) payload.target = tgt.row.id;
    }
    run(ctx, markKey(siteId), { action: undo ? 'undoSiteMark' : 'siteMark', payload: payload });
  }

  // Set times: the dispatcher types a site's In and Out for a shift of the open storm. The boxes are TIME only; each box's date
  // is worked out from the shift (lib/sitetimes.js) and printed under it as a button that flips it between the shift's date and
  // the day after, so a wrong reading shows and can be put right before Save. The derived date is the default and is derived
  // again whenever the time or the shift changes; a flip holds until then. What is sent is always what the button reads, as
  // YYYY-MM-DDTHH:MM, '' for a box left blank; both blank sends nothing. #st_held says what that shift already holds (siteClock).
  // The shift starts as the one last saved in this session (memory only), else the shift the site's line is showing.
  // The same dialog serves Set shift (a person's shift, below): the id prefix (st / ss), the title, the shifts offered, the Held line, what
  // is sent and what a good reply does are the caller's (o); everything else is one piece of code.
  var timesSeq = 0, timesBusy = {}, lastTimesShift = null, lastShiftShift = null; // timesBusy: one flag per dialog (its id prefix), so a Set times save in flight never blocks Set shift
  function timesShown(ctx, p, token) {
    var b = ctx.$(p + '_save');
    return !!ctx.$('dlg').open && !!b && b.getAttribute('data-timestoken') === String(token);
  }
  // Past-shift fill (12/15/26): `pass` (optional) = the Pass picker's value: 'first' or the id of a pass passSegments lists there;
  // 'new' (Add a pass) holds nothing yet. The Held line is that pass's own clock (passClock), exactly what the route sheet prints for
  // it: 'first' is the first-like segment (the head, or the first live pass the head folds into, R13 / R14), so a later pass's
  // Arrived / Left never shows as pass 1's. siteClock when the shift has no passes (passClock is siteClock with one), and for 'first' on a
  // shift nobody filled (Ruling R25, CrewShiftLog.isFilled): that Held line is siteClock's, as before past-shift fill, the same clock the
  // server's R40 check reads there.
  function heldHtml(ctx, siteId, shift, pass) {
    var st = CrewShiftLog.stormState(ctx.S.storms), rows = stormRows(ctx.S, st), clk;
    if (pass === 'new') return '<span>Held</span>: <span>nothing yet</span>';
    var first = pass === 'first' || !pass;
    var segs = st.storm_id && !(first && !CrewShiftLog.isFilled(rows, siteId, shift)) ? CrewShiftLog.passSegments(rows, st.storm_id, siteId, shift) : [];
    var firstLike = first ? CrewShiftLog.firstLikeIds(rows, siteId, shift) : null;
    var seg = segs.filter(function (x) { return firstLike ? firstLike[x.id] === true : x.id === pass; })[0] || null;
    clk = seg ? CrewShiftLog.passClock(rows, siteId, shift, seg, segs) : CrewShiftLog.siteClock(rows, siteId, shift);
    return '<span>Held</span>: ' + (isMarked(clk.startHow) || isMarked(clk.finishHow) ? clockLineHtml(ctx, clk) : '<span>nothing yet</span>');
  }
  // o = { p, title (html), shifts, start, held(shift) -> html, send(shift, tin, tout) -> reply, ok(r, shift) -> true when the line
  //       the tab shows is that shift (the dialog then closes), redraw(ctx), failWord (the toast's words when the dialog is gone) }
//   Set times adds (past-shift fill, 12/15/26): passes(shift) -> [{ value, label, typed }] (the Pass picker; held, send and ok then get
//   the pass as a last argument), remove(passId) -> reply and removed(r) for Remove this pass. o.refill is set by the dialog.
  function timesDialog(ctx, o) {
    var esc = ctx.esc, p = o.p;
    function el(x) { return ctx.$(p + '_' + x); }
    var token = ++timesSeq;
    ctx.$('dlgIn').innerHTML = '<h2>' + o.title + '</h2>' +
      '<label for="' + p + '_shift">Shift</label>' +
      '<select id="' + p + '_shift">' + o.shifts.map(function (id) { return '<option value="' + esc(id) + '"' + (id === o.start ? ' selected' : '') + '>' + esc(CrewTime.shiftLabel(id)) + '</option>'; }).join('') + '</select>' +
      (o.passes ? '<label for="' + p + '_pass">Pass</label><select id="' + p + '_pass"></select>' +
        '<div class="row"><button type="button" id="' + p + '_addpass" class="small">Add a pass</button>' +
        '<button type="button" id="' + p + '_rmpass" class="small" hidden>Remove this pass</button></div>' +
        '<div id="' + p + '_rmask" hidden><p>Remove this pass? Its typed times come off the sheet.</p>' +
        '<div class="row"><button type="button" id="' + p + '_rmyes" class="primary">Remove</button><button type="button" id="' + p + '_rmno">Cancel</button></div></div>' : '') +
      '<div id="' + p + '_held" class="muted"></div>' +
      '<label for="' + p + '_in">In</label><input id="' + p + '_in" type="time">' +
      '<button type="button" id="' + p + '_in_day" class="small" hidden></button>' +
      '<label for="' + p + '_out">Out</label><input id="' + p + '_out" type="time">' +
      '<button type="button" id="' + p + '_out_day" class="small" hidden></button>' +
      '<p class="muted">Leave a box blank to keep that side as the crew tapped it.</p>' +
      '<div id="' + p + '_saved" class="muted" role="status"></div>' +
      '<div id="' + p + '_err" class="err" role="alert"></div>' +
      '<div class="row"><button id="' + p + '_save" class="primary" data-timestoken="' + token + '">Save</button><button id="dlgClose">Cancel</button></div>';
    ctx.showDialog();
    function passNow() { return o.passes ? el('pass').value : undefined; }
    function held() { el('held').innerHTML = o.held(el('shift').value, passNow()); }
    // The Pass picker (Set times only): o.passes(shift) -> [{ value, label, typed }]; 'New pass' last (Add a pass picks it). Remove this
    // pass shows on a typed pass only; its confirm hides whenever the pass changes.
    function fillPasses(want) {
      if (!o.passes) return;
      var list = o.passes(el('shift').value).concat([{ value: 'new', label: 'New pass', typed: false }]);
      var pick = list.some(function (x) { return x.value === want; }) ? want : list[0].value;
      el('pass').innerHTML = list.map(function (x) {
        return '<option value="' + esc(x.value) + '"' + (x.typed ? ' data-typed="1"' : '') + (x.value === pick ? ' selected' : '') + '>' + esc(x.label) + '</option>';
      }).join('');
      passChanged();
    }
    function passChanged() {
      var opt = el('pass').options[el('pass').selectedIndex];
      el('rmpass').hidden = !(opt && opt.getAttribute('data-typed') === '1');
      el('rmask').hidden = true;
      el('addpass').hidden = el('pass').value === 'new';
    }
    o.refill = fillPasses;
    // The date under a box: derived from the shift and the time, shown on a button (hidden while the box is blank).
    function derive(box) {
      var v = el(box).value, b = el(box + '_day');
      if (!v) { b.hidden = true; b.textContent = ''; delete b.dataset.date; return; }
      var date = SnowSiteTimes.dateFor(el('shift').value, v);
      b.hidden = false; b.dataset.date = date; b.textContent = SnowSiteTimes.onLabel(date);
    }
    function typedIn() { el('saved').textContent = ''; }
    el('shift').onchange = function () { typedIn(); derive('in'); derive('out'); fillPasses(null); held(); };
    if (o.passes) {
      el('pass').onchange = function () { typedIn(); el('err').textContent = ''; passChanged(); held(); };
      el('addpass').onclick = function () { el('pass').value = 'new'; el('pass').onchange(); el('in').focus(); };
      el('rmpass').onclick = function () { el('rmask').hidden = false; el('rmpass').hidden = true; };
      el('rmno').onclick = function () { passChanged(); };
      el('rmyes').onclick = function () { removePass(ctx, o, token); };
    }
    ['in', 'out'].forEach(function (box) {
      el(box).oninput = el(box).onchange = function () { typedIn(); derive(box); };
      el(box + '_day').onclick = function () {
        var b = el(box + '_day');
        b.dataset.date = SnowSiteTimes.otherDate(el('shift').value, b.dataset.date);
        b.textContent = SnowSiteTimes.onLabel(b.dataset.date);
      };
    });
    fillPasses(null);
    held();
    el('save').onclick = function () { saveDialog(ctx, o, token); };
  }

  // Remove this pass (Set times, a typed pass only), after its confirm: o.remove(passId) -> reply. The dialog stays open on the
  // same shift, the picker loses the pass, and an error stays inside the dialog (a toast is drawn under it).
  async function removePass(ctx, o, token) {
    var p = o.p;
    if (timesBusy[p]) return;
    function el(x) { return ctx.$(p + '_' + x); }
    var id = el('pass').value, g = gen, r;
    timesBusy[p] = true;
    el('err').textContent = ''; el('saved').textContent = '';
    el('rmyes').disabled = true;
    try { r = await o.remove(id); }
    catch (e) { r = { ok: false, code: 'network' }; }
    if (g !== gen) return;
    timesBusy[p] = false;
    var here = timesShown(ctx, p, token);
    if (r.ok) {
      o.removed(r);
      if (here) { el('rmyes').disabled = false; o.refill(null); el('held').innerHTML = o.held(el('shift').value, el('pass').value); el('saved').textContent = 'Saved'; }
      return o.redraw(ctx);
    }
    if (r.code === 'signin') { ctx.closeDialog(); return ctx.signedOut(r.reason); }
    if (here) { el('rmyes').disabled = false; el('err').textContent = r.code === 'network' ? 'Not saved: no signal' : (r.reason || 'Not saved: try again'); }
    else if (ctx.toast) ctx.toast(o.failWord + ' not saved: ' + (r.code === 'network' ? 'no signal' : (r.reason || 'try again')));
    if (r.code === 'invalid' || r.code === 'conflict') refreshPasses(ctx, o, token, poll(ctx));
  }
  // After a refusal (Set times), once the poll is in: the Pass picker again from the rows now held, keeping the choice while that pass
  // still stands, so a pass another admin removed disappears. The refusal's words stay in #st_err.
  function refreshPasses(ctx, o, token, pulled) {
    if (!o.passes || !o.refill) return;
    Promise.resolve(pulled).then(function () {
      if (!timesShown(ctx, o.p, token) || timesBusy[o.p]) return;
      var sel = ctx.$(o.p + '_pass');
      o.refill(sel.value);
      ctx.$(o.p + '_held').innerHTML = o.held(ctx.$(o.p + '_shift').value, sel.value);
    }, function () {});
  }

  async function saveDialog(ctx, o, token) {
    var p = o.p;
    if (timesBusy[p]) return;
    function el(x) { return ctx.$(p + '_' + x); }
    var err = el('err'), save = el('save'), shift = el('shift').value, pass = o.passes ? el('pass').value : undefined;
    function sent(box) {
      var v = el(box).value.trim();
      // N4: the button's date, else the one derived for the picked shift (a value set with no input event has no button date)
      return v === '' ? '' : (el(box + '_day').dataset.date || SnowSiteTimes.dateFor(el('shift').value, v)) + 'T' + v;
    }
    var tin = sent('in'), tout = sent('out');
    if (tin === '' && tout === '') { err.textContent = 'Type a start, a finish, or both'; return; }
    timesBusy[p] = true;
    err.textContent = '';
    el('saved').textContent = '';
    save.disabled = true;
    var g = gen, r;
    try { r = await o.send(shift, tin, tout, pass); }
    catch (e) { r = { ok: false, code: 'network' }; }
    if (g !== gen) return; // signed out meanwhile; reset() already cleared everything
    timesBusy[p] = false;
    var here = timesShown(ctx, p, token);
    if (r.ok) {
      var closes = o.ok(r, shift, pass); // the record always counts
      if (here) {
        if (closes) ctx.closeDialog();
        else {
          // Saved for a shift the tab's line is not showing (or a new pass added): stay, say so, clear the boxes, show what the
          // shift holds now; a new pass becomes the picker's choice.
          el('in').value = ''; el('out').value = '';
          ['in_day', 'out_day'].forEach(function (id) { el(id).hidden = true; el(id).textContent = ''; delete el(id).dataset.date; });
          if (o.refill && o.passes) o.refill(pass === 'new' && r.record ? r.record.id : pass);
          el('held').innerHTML = o.held(shift, o.passes ? el('pass').value : undefined);
          el('saved').textContent = 'Saved';
          el('save').disabled = false;
        }
      }
      return o.redraw(ctx);
    }
    if (r.code === 'signin') { ctx.closeDialog(); return ctx.signedOut(r.reason); }
    if (here) {
      el('err').textContent = r.code === 'network' ? 'Not saved: no signal' : (r.reason || 'Not saved: try again');
      el('save').disabled = false;
    } else if (ctx.toast) ctx.toast(o.failWord + ' not saved: ' + (r.code === 'network' ? 'no signal' : (r.reason || 'try again')));
    if (r.code === 'invalid' || r.code === 'conflict') refreshPasses(ctx, o, token, poll(ctx)); // the phone's picture is out of date
  }

  // The Pass picker's entries for a site in one shift of the open storm (past-shift fill, 12/15/26): the passes passSegments lists, in its
  // order and with its storm-wide numbers (R3), as "Pass N" (the head), "Pass N (Clean again 6:02 AM by David)" (a live Clean again) or
  // "Pass N (typed)". The value is what Save sends as pass_of: 'first' for every first-like pass (R14 / R19: the head, and the first live
  // pass the head folds into, R13, which is where pass-1 times go), else the pass's id. A site with no pass in the shift: just "Pass 1".
  function passOptions(ctx, siteId, shift) {
    var st = CrewShiftLog.stormState(ctx.S.storms), rows = stormRows(ctx.S, st);
    var segs = st.storm_id ? CrewShiftLog.passSegments(rows, st.storm_id, siteId, shift) : [];
    if (!segs.length) return [{ value: 'first', label: 'Pass 1', typed: false }];
    var firstLike = CrewShiftLog.firstLikeIds(rows, siteId, shift);
    return segs.map(function (x) {
      if (x.typed) return { value: x.id, label: 'Pass ' + x.n + ' (typed)', typed: true };
      var head = firstLike[x.id] === true && !x.foldsHead;   // the pass standing at the shift's start: plain "Pass N"
      var ag = x.again && x.again.state === 'again' && !head ? x.again : null;
      return { value: firstLike[x.id] === true ? 'first' : x.id, typed: false,
        label: 'Pass ' + x.n + (ag ? ' (Clean again ' + clock(ag.at) + (ag.by_name ? ' by ' + ag.by_name : '') + ')' : '') };
    });
  }

  function openSetTimes(ctx, siteId) {
    var S = ctx.S, esc = ctx.esc, site = S.sites.filter(function (s) { return s.id === siteId; })[0], st = CrewShiftLog.stormState(S.storms);
    if (!site || !S.me || S.me.role !== 'admin' || !st.open) return;
    var now = dayShift(S), begun = (S.storms || []).filter(function (r) { return r.kind === 'start' && r.storm_id === st.storm_id; })[0];
    var first = begun ? CrewShiftLog.shiftFor(begun.at, S.storms) : now;
    var shifts = SnowSiteTimes.shiftsFor(first, now);
    if (!shifts.length) shifts = [now];
    var start = shifts.indexOf(lastTimesShift) !== -1 ? lastTimesShift : visitOf(ctx, siteId, st).shift;
    if (shifts.indexOf(start) === -1) start = shifts[0];
    timesDialog(ctx, {
      p: 'st', title: 'Set times: <span data-no-es>' + esc(site.name) + '</span>', shifts: shifts, start: start,
      passes: function (shift) { return passOptions(ctx, siteId, shift); },
      held: function (shift, pass) { return heldHtml(ctx, siteId, shift, pass); },
      send: function (shift, tin, tout, pass) {
        if (pass === 'new') return ctx.call('addPass', { site_id: siteId, shift_id: shift, time_in: tin, time_out: tout });
        return ctx.call('typeSiteTimes', { site_id: siteId, shift_id: shift, time_in: tin, time_out: tout, pass_of: pass || 'first' });
      },
      ok: function (r, shift, pass) {
        ctx.S.log = mergeRows(ctx.S.log, [r.record]);
        lastTimesShift = shift;
        if (pass === 'new') return false;   // Add a pass stays open on the new pass, so its Out can follow and the picker shows it
        return visitOf(ctx, siteId, CrewShiftLog.stormState(ctx.S.storms)).shift === shift;
      },
      remove: function (passId) { return ctx.call('undoPass', { pass_id: passId }); },
      removed: function (r) { ctx.S.log = mergeRows(ctx.S.log, [r.record]); },
      redraw: draw, failWord: 'Times'
    });
  }

  // Set shift (times, 11/11/26): the dispatcher types a person's shift. The same dialog as Set times, with the ids ss_*; the server
  // takes any shift (no storm needed), so the phone offers the one running now and the seven before it. The shift starts as the one
  // last saved in this session (memory only), else the shift the person's Board line is showing (R33). It closes when the saved
  // shift is the one the line now shows; otherwise it stays open, says Saved and shows what the shift holds from the reply's row.
  function heldShiftHtml(ctx, crewId, shift) {
    var p = CrewClock.personShift(ctx.S.clock, crewId, shift);
    return '<span>Held</span>: ' + (isMarked(p.startHow) || isMarked(p.endHow)
      ? sideHtml(ctx, 'In', p.start, p.startHow, p.startBy) + ' · ' + sideHtml(ctx, 'Out', p.end, p.endHow, p.endBy) : '<span>nothing yet</span>');
  }
  function heldOldHtml() { return '<span>Held: not shown for a shift this old</span>'; }
  function openSetShift(ctx, crewId) {
    var S = ctx.S, esc = ctx.esc, card = S.crew.filter(function (c) { return c.id === crewId; })[0];
    if (!card || !S.me || S.me.role !== 'admin') return;
    var now = dayShift(S), shifts = [now], id = now;
    for (var k = 0; k < 7; k++) { id = SnowSiteTimes.shiftBefore(id); shifts.push(id); }
    var start = shifts.indexOf(lastShiftShift) !== -1 ? lastShiftShift : SnowSiteTimes.shiftShown(S.clock, crewId, now, nowIso()).shift;
    // The phone holds the Clock rows of the shift now and the TWO before it (R44: 18 hours reach two names back) and no more (a first load); for an
    // older shift a Held line would say "nothing yet" when something tapped may exist, and a dispatcher would type over it. It says so instead.
    function inWindow(shift) { var b1 = SnowSiteTimes.shiftBefore(now); return shift === now || shift === b1 || shift === SnowSiteTimes.shiftBefore(b1); }
    timesDialog(ctx, {
      p: 'ss', title: 'Set shift: <span data-no-es>' + esc(card.name) + '</span>', shifts: shifts, start: start,
      held: function (shift) { return inWindow(shift) ? heldShiftHtml(ctx, crewId, shift) : heldOldHtml(); },
      send: function (shift, tin, tout) { return ctx.call('typeClock', { crew_id: crewId, shift_id: shift, time_in: tin, time_out: tout }); },
      ok: function (r, shift) {
        ctx.S.clock = mergeRows(ctx.S.clock, [r.record]); // the record always counts
        lastShiftShift = shift;
        return SnowSiteTimes.shiftShown(ctx.S.clock, crewId, dayShift(ctx.S), nowIso()).shift === shift;
      },
      redraw: function (c) { if (typeof SnowBoardUI !== 'undefined') SnowBoardUI.refreshClock(c); },
      failWord: 'Shift'
    });
  }

  // ---------- Site done / Site treated (Matt, 11/13/26) ----------
  // Two buttons on a site card write every walk the crew sees there that still needs it, all in ONE request under one batch id
  // (CrewShiftLog.siteTapWalks decides the walks and the states, here and on the server, over the CREW's zones). The tap leaves a
  // folded line under the buttons (what is done, what is not) with one Undo for the whole batch, and the walk list folds away until
  // Show walks. Both go through run() on the key 'site:<id>': one request in flight per site, and Retry resends the same request, batch
  // id included, so a lost reply followed by Retry writes nothing twice (the server answers a known batch with its stored rows).
  var DONE_STATES = ['cleared', 'treated', 'checked'];
  function siteKey(siteId) { return 'site:' + siteId; }
  // 'B-' + the time in base 36 + 6 random base 36 characters (CrewShiftLog.isBatchId takes 6 to 40 characters after the dash).
  function newBatchId() {
    var s = '', i;
    for (i = 0; i < 6; i++) s += Math.floor(Math.random() * 36).toString(36);
    return 'B-' + Date.now().toString(36) + s;
  }
  // R7: "sanded anyway" only when EVERY walk the tap would treat is new concrete.
  function allNewConcrete(taps, walks) {
    var nc = {};
    walks.forEach(function (w) { nc[w.zone_id] = w.new_concrete === true; });
    return taps.length > 0 && taps.every(function (t) { return nc[t.zone_id] === true; });
  }
  // The two buttons (each only while its tap would write something), a refusal with Retry, and the warning of a Site treated
  // tapped while it is Snowing (shown at once, the tap still goes). Nothing to draw: ''.
  function siteTapHtml(ctx, site, st, walks) {
    var S = ctx.S, esc = ctx.esc, key = siteKey(site.id), f = failed[key], btns = '';
    var doneW = siteTapWalksM(S, st.storm_id, site.id, 'done');
    var treatW = siteTapWalksM(S, st.storm_id, site.id, 'treated');
    if (doneW.length) btns += '<button class="sitetapbtn" data-sitetap="' + esc(site.id) + '" data-kind="done">Site done</button>';
    if (treatW.length) btns += '<button class="sitetapbtn" data-sitetap="' + esc(site.id) + '" data-kind="treated">Site treated</button>';
    var warn = warnNow[key] ? warnHtml(ctx, key, allNewConcrete(treatW, walks)) : '';
    // An Undo in flight with no button left still draws the row, so mark() has something to mark (final review M3).
    if (!btns && !f && !warn && !inflight[key]) return '';
    return '<div class="site-tap' + (inflight[key] ? ' pending' : '') + '" data-sitetaprow="' + esc(site.id) + '"' + (inflight[key] ? ' aria-busy="true"' : '') + '>' + btns + warn +
      (f ? '<div class="walk-fail err" role="alert">Not saved: ' + esc(f.reason) + (f.retry ? ' <button class="small" data-retry="' + esc(key) + '">Retry</button>' : '') + '</div>' : '') + '</div>';
  }
  // The folded line: shown while the site has a standing batch (CrewShiftLog.siteBatch, worked out once per card by siteHtml).
  // Parts, each its own span: the non-curb walks done ("All 4 walks done" / "3 of 5 walks done"), the walks at Problem (curb items
  // included), the curb items not done, the time of the batch's newest row. Then Undo (the whole batch) and Show walks / Hide walks.
  function siteLineHtml(ctx, site, walks, states, batch, shown) {
    var esc = ctx.esc;
    function stateOf(w) { var r = states[CrewShiftLog.walkKey(site.id, w.zone_id)]; return r ? r.state : 'none'; }
    var main = walks.filter(function (w) { return !CrewShiftLog.isCurbItem(w); }), curbs = walks.filter(CrewShiftLog.isCurbItem);
    var done = main.filter(function (w) { return DONE_STATES.indexOf(stateOf(w)) !== -1; }).length;
    var problems = walks.filter(function (w) { return stateOf(w) === 'problem'; }).length;
    var left = curbs.filter(function (w) { return DONE_STATES.indexOf(stateOf(w)) === -1; }).length;
    var parts = [];
    if (main.length) parts.push(done === main.length ? 'All ' + main.length + (main.length === 1 ? ' walk' : ' walks') + ' done' : done + ' of ' + main.length + ' walks done');
    if (problems) parts.push(problems + (problems === 1 ? ' problem' : ' problems'));
    if (left) parts.push('Curbs: ' + left + ' left');
    parts.push(clock(batch.at));
    var open = shown === true;
    return '<div class="site-line" data-siteline="' + esc(site.id) + '">' +
      parts.map(function (p) { return '<span class="fold-part">' + esc(p) + '</span>'; }).join('') +
      '<button class="small" data-undobatch="' + esc(batch.batch) + '" data-site="' + esc(site.id) + '">Undo</button>' +
      '<button class="small" data-showwalks="' + esc(site.id) + '" aria-expanded="' + open + '">' + (open ? 'Hide walks' : 'Show walks') + '</button></div>';
  }
  // A big site's own toggle (Matt, 11/19/26), drawn only while no Site done line is: that line carries Show walks / Hide walks itself.
  // "Show 23 walks" with " · 12 done" when any is done (the same done states the folded line counts); "Hide walks" while the list is open.
  var BIG_SITE_WALKS = 8;
  function bigToggleHtml(ctx, site, walks, states, shown) {
    var done = walks.filter(function (w) { var r = states[CrewShiftLog.walkKey(site.id, w.zone_id)]; return r && DONE_STATES.indexOf(r.state) !== -1; }).length;
    return '<div class="walks-toggle"><button class="small" data-showwalks="' + ctx.esc(site.id) + '" aria-expanded="' + (shown === true) + '">' +
      (shown ? 'Hide walks' : 'Show ' + walks.length + ' walks' + (done ? ' \u00b7 ' + done + ' done' : '')) + '</button></div>';
  }
  // A batch of Site treated tapped while it was Snowing keeps its yellow warning on the folded line (the rows carry snowing_warned).
  function batchWarnHtml(ctx, st, walks, batch) {
    if (batch.kind !== 'treated') return '';
    var rows = stormRows(ctx.S, st).filter(function (r) { return r.batch === batch.batch && r.undoes == null && r.snowing_warned === true; });
    if (!rows.length) return '';
    return warnHtml(ctx, siteKey(batch.batch), allNewConcrete(rows, walks));
  }
  function sitePressed(ctx, siteId, kind) {
    var S = ctx.S, st = CrewShiftLog.stormState(S.storms), key = siteKey(siteId);
    if (readOnly || !st.open || inflight[key]) return;
    var req = { action: 'tapSite', payload: { site_id: siteId, kind: kind, batch: newBatchId(),
      heat_off: CrewShiftLog.walksFor(siteId, crewZonesOf(S)).some(function (w) { return w.heat_off === true; }) } };
    // Treated while it is Snowing: warn at once, and send it anyway (as a walk's own Treated does).
    if (kind === 'treated' && st.snowing) {
      warnNow[key] = true;
      var row = findBy('[data-sitetaprow]', 'data-sitetaprow', siteId);
      if (row && !row.querySelector('[data-warn]')) {
        var taps = siteTapWalksM(S, st.storm_id, siteId, 'treated');
        row.insertAdjacentHTML('beforeend', warnHtml(ctx, key, allNewConcrete(taps, CrewShiftLog.walksFor(siteId, crewZonesOf(S)))));
      }
    }
    run(ctx, key, req);
  }
  function undoBatchPressed(ctx, siteId, batch) {
    var key = siteKey(siteId);
    if (readOnly || inflight[key] || !CrewShiftLog.isBatchId(batch)) return;
    run(ctx, key, { action: 'undoSiteTap', payload: { batch: batch } });
    // At a site with no button left there is no row for mark() to mark, so draw the card now: run() has already set inflight
    // (everything before its first await runs at once), so the row comes back busy while the Undo is out. Before this it waited
    // for some other redraw, a snow forecast landing, and under load none came (11/14/26).
    if (!findBy('[data-sitetaprow]', 'data-sitetaprow', siteId)) draw(ctx);
  }
  // What a good reply does beyond merging its rows (run() has merged them).
  function afterSiteReply(ctx, req, r) {
    if (req.action === 'tapSite') {
      // Nothing written and no stored rows: someone had done it all already.
      if (r.written === 0 && r.already !== true) { if (ctx.toast) ctx.toast('Already done'); poll(ctx); }
      // A replay found rows another phone may have undone since this one last looked: catch up now, not in up to 20 s (final review M5).
      else if (r.already === true) poll(ctx);
      // A row for a walk this phone does not have: Matt drew a zone since it loaded them. The server decided from its own zones.
      var have = {};
      CrewShiftLog.walksFor(req.payload.site_id, crewZonesOf(ctx.S)).forEach(function (w) { have[w.zone_id] = true; });
      if ((r.records || []).some(function (x) { return !have[x.zone_id]; })) refreshZones(ctx);
      return;
    }
    var n = (Number(r.undone) || 0) + (Number(r.before) || 0), k = Number(r.kept) || 0;
    if (ctx.toast) ctx.toast('Undone: ' + n + (n === 1 ? ' walk.' : ' walks.') + (k > 0 ? ' ' + k + (k === 1 ? ' was' : ' were') + ' tapped since and kept.' : ''));
  }

  // The shown visit's latest mark and the bar's status for one site, in ONE place: the name bar and the Next site bar must read the same
  // row (a Left is the Next bar's trigger). Only while a storm is open; with none every bar is navy and nothing is marked.
  function barOf(ctx, site, walks, states, st) {
    var S = ctx.S;
    if (!(st.open && st.storm_id && typeof SnowSiteStatus !== 'undefined')) return { status: { kind: 'none', text: '' }, mark: null };
    var mark = CrewShiftLog.latestMark(S.log, st.storm_id, site.id, visitOf(ctx, site.id, st).shift);
    return { status: SnowSiteStatus.of(walks, states, site.id, mark), mark: mark };
  }

  // nextSite: the route's next site object (routeHtml works it out once per draw), or nothing (the one-site drill-in).
  // Heat off (12/23/26): what a folded card would hide, said above Site done / Site treated: the heated walks to work as sidewalk,
  // and EVERY striped walk here, so naming a heated one does not read as leave to salt the others. Nothing with the heat on.
  function siteHeatHtml(ctx, walks) {
    var n = walks.filter(function (w) { return w.heat_off === true; }).length;
    if (!n) return '';
    var striped = walks.filter(function (w) { return w.new_concrete === true; });
    return '<div class="site-heat">Heat is off: clear and treat ' + n + ' heated walk' + (n === 1 ? '' : 's') + '</div>' +
      (striped.length ? '<div class="site-nosalt"><i class="stripes"></i><span><span>' + ctx.esc(CrewShiftLog.NO_SALT) + ':</span> ' +
        striped.map(function (w) { return walkNameSpan(ctx.esc, w.zone_id, w.name); }).join(', ') + '</span></div>' : '');
  }
  function siteHtml(ctx, site, states, nextSite) {
    var S = ctx.S, walks = CrewShiftLog.walksFor(site.id, crewZonesOf(S)), st = CrewShiftLog.stormState(S.storms);
    var full = S.sites.filter(function (x) { return x.id === site.id; })[0];
    // Site done / Site treated draw where the walk buttons draw. siteBatch (one sort of the storm's log) is asked once, for this card only.
    var tapOn = !readOnly && st.open && !!st.storm_id, batch = tapOn ? siteBatchM(S, st.storm_id, site.id) : null;
    // The list folds away under the folded line, but never from under someone in the middle of a walk (final review I1): a Problem note
    // being typed, a tap in flight, a refusal with its Retry, or the snowing warning belong to a walk that has to stay on screen. A
    // partner's Site done arriving on a poll must not hide them (the server never saw a failed Problem; the Retry is how it is not lost).
    var busy = walks.some(function (w) { var k = CrewShiftLog.walkKey(site.id, w.zone_id); return noteOpen[k] || failed[k] || inflight[k] || warnNow[k]; });
    // The SAME fold serves a big site (Matt, 11/19/26): more than BIG_SITE_WALKS crew-visible walks start folded, with no batch needed.
    // openWalks[site] is true once the person opened it and false once they folded it themselves; a walk in the middle of a tap (busy) is never hidden.
    var big = walks.length > BIG_SITE_WALKS;
    var shown = !(batch || big) || openWalks[site.id] === true || busy;
    var list = shown ? walks.map(function (w) { return walkHtml(ctx, site, w, states); }).join('') : '';
    // The bar's colour and words (Matt, 11/19/26): lib/sitestatus.js, from this pass's walks and the shown visit's latest mark.
    // Only while a storm is open; with none every bar is navy. The words are their own text node so lib/es.js translates them.
    var bar = barOf(ctx, site, walks, states, st), status = bar.status;
    return '<section class="card shift-site" data-shiftsite="' + ctx.esc(site.id) + '"><div class="site-bar st-' + status.kind + '" data-status="' + status.kind + '">' +
      '<span class="site-name" data-no-es>' + ctx.esc(site.name) + addrOf(ctx, site.id) + '</span>' +
      (status.text ? '<span class="site-status">' + ctx.esc(status.text) + '</span>' : '') + '</div>' +
      '<div class="route-top"><span class="row tight"><button class="small" data-map="' + ctx.esc(site.id) + '">Map</button>' + (typeof SnowDirections === 'undefined' ? '' : SnowDirections.siteLink(ctx.S, site.id, ctx.esc)) +
      (readOnly ? '' : '<button class="small" data-card="' + ctx.esc(site.id) + '">Site card</button>') +
      (readOnly ? '' : '<button class="small" data-bt="' + ctx.esc(site.id) + '">For BT</button>') +
      (canRunNow(ctx) && st.open && !readOnly ? '<button class="small" data-again="' + ctx.esc(site.id) + '">Clean again</button>' : '') +
      (calloutsOn(ctx, st) && !readOnly && full && typeof full.callout_in === 'number' ? '<button class="small" data-depth="' + ctx.esc(site.id) + '">New snow</button>' : '') + '</span></div>' +
      timesLineHtml(ctx, site, st) + marksHtml(ctx, site, st) +
      (typeof SnowCrewAskUI === 'undefined' ? '' : SnowCrewAskUI.lineHtml(ctx, askHelp(ctx), site, walks, states, bar.mark)) +
      nextSiteHtml(ctx, site, st, bar, nextSite) +
      passHtml(ctx, site, st) + btPostedLineHtml(ctx, site.id, st) +
      siteHeatHtml(ctx, walks) + (tapOn ? siteTapHtml(ctx, site, st, walks) : '') +
      (batch ? siteLineHtml(ctx, site, walks, states, batch, shown) + batchWarnHtml(ctx, st, walks, batch) : big ? bigToggleHtml(ctx, site, walks, states, shown) : '') +
      list + '</section>';
  }

  // The Next site bar (Matt, 11/20/26): once a crew has finished a site (a Left, or every walk marked) its card names the first site on
  // the route nobody has started, with a Directions link. Shown only with a storm open, for someone who can tap, never on the site itself.
  function nextSiteHtml(ctx, site, st, bar, nextSite) {
    if (typeof SnowDirections === 'undefined' || !st.open || !st.storm_id || readOnly || !nextSite || nextSite.id === site.id) return '';
    if (!SnowDirections.showNext(bar.status.kind, bar.mark)) return '';
    var link = SnowDirections.siteLink(ctx.S, nextSite.id, ctx.esc);
    return '<div class="next-site" data-nextsite="' + ctx.esc(nextSite.id) + '"><span>Next:</span> <span class="site-name" data-no-es>' + ctx.esc(nextSite.name) + '</span>' + (link ? ' <span class="next-link">\u00b7 ' + link + '</span>' : '') + '</div>';
  }

  // The route's next site, worked out ONCE per draw (not once per card): the on-screen order, each site's status kind by the same call
  // siteHtml makes, then the first one nobody has started. A card that shows the bar is never itself "none", so one answer serves the route.
  function nextOnRoute(ctx, ordered, states) {
    var st = CrewShiftLog.stormState(ctx.S.storms);
    if (typeof SnowDirections === 'undefined' || !st.open || !st.storm_id || readOnly) return null;
    // A site the crew's own list does not hold (archived after the Post: the server sends crews live sites only and refuses an Arrived there)
    // can never be started, so it is never the next site; map built once per call.
    var known = siteMap(ctx.S);
    return SnowDirections.next(ordered, function (site) {
      if (!known[site.id]) return 'gone';
      return barOf(ctx, site, CrewShiftLog.walksFor(site.id, crewZonesOf(ctx.S)), states, st).status.kind;
    }, null);
  }

  function routeHtml(ctx, r, states) {
    var ordered = inOrder(ctx.S, r.sites), nextSite = nextOnRoute(ctx, ordered, states);
    return '<h2 class="shift-route"><span data-no-es>' + ctx.esc(r.name) + '</span>' + (r.mine ? ' <span class="badge">Your route</span>' : '') + '</h2>' +
      truckHtml(ctx, r.id, canSetTruck(ctx.S, r.id)) +
      (ordered.map(function (s) { return siteHtml(ctx, s, states, nextSite); }).join('') || '<p class="muted">No sites on this route.</p>');
  }

  // ---------- day order (Part B2, Matt 10/4/26) ----------
  // On day shift ranked sites come first (SnowCallout.rankOrder); night keeps route order. Worked out
  // on every draw from the clock, so the first draw after 9 AM re-orders the lists with no reload.
  // The paper route sheets are not touched: they keep route order.
  function siteMap(S) { var m = {}; (S.sites || []).forEach(function (s) { m[s.id] = s; }); return m; }
  function isDay(S) { return CrewShiftLog.shiftFor(nowIso(), S.storms).indexOf('day-') === 0; }
  function inOrder(S, sites) {
    var byId = {};
    // lib/callout.js missing (a cut-off load): route order, never a broken tab.
    if (typeof SnowCallout === 'undefined') return sites.slice();
    sites.forEach(function (s) { byId[s.id] = s; });
    return SnowCallout.rankOrder(sites.map(function (s) { return s.id; }), siteMap(S), isDay(S)).map(function (id) { return byId[id]; });
  }

  // ---------- the live view (Matt and the dispatcher) ----------
  // Every route at a glance, from the same rows the crew tap. Nothing here is
  // stored: it is all a replay of Log, Storms and Visits for the current storm.
  function liveRoutes(S) {
    var names = {}, archived = {};
    S.sites.forEach(function (s) { names[s.id] = s.name; archived[s.id] = s.archived === true; });
    return S.routes.filter(function (r) { return !r.archived; })
      .sort(function (a, b) { return String(a.name).localeCompare(String(b.name), undefined, { numeric: true }); })
      .map(function (r) {
        return { id: r.id, name: r.name, mine: false,
          sites: (r.site_ids || []).filter(function (id) { return !archived[id]; }).map(function (id) { return { id: id, name: names[id] || id }; }) };
      });
  }

  // Tonight's routes (Matt 12/8/26, design 2026-12-08-tonights-routes-design.md): the live view's routes split in two, the ones the
  // posted Board crews (plus any with real activity this shift: the shared rule CrewRouteSheet.shownRouteIds) and the rest, which fold
  // under "Not on the Board (N)". Both keep liveRoutes' order. With no usable post nothing says who is crewed: every route is "on".
  function shownRoutes(S) {
    var all = liveRoutes(S), post = usablePost(S);
    if (!post) return { on: all, off: [] };
    var ids = shownIds(S, post, false);   // R11: the live grid draws liveRoutes only, so no routes built from the post
    if (ids === null) return { on: all, off: [] };
    return { on: all.filter(function (r) { return ids.indexOf(r.id) !== -1; }), off: all.filter(function (r) { return ids.indexOf(r.id) === -1; }) };
  }

  // Who is on a route comes from the crew's own source, the newest post that is
  // not stale: lead first, then members, by the names the post carries.
  // With no current post, Matt's phone (the only one that holds the Board)
  // shows the Board instead, marked as not posted (Matt, 10/3/26).
  function whoOn(S, routeId, esc) {
    var post = S.post;
    if (!post || CrewTime.isStale(post.shift, nowIso())) return S.me && S.me.role === 'admin' ? onBoard(S, routeId, esc) : '';
    var r = (post.routes || []).filter(function (x) { return x.id === routeId; })[0];
    if (!r) return '';
    var people = post.people || {};
    function nm(id) { return (people[id] && people[id].name) || id; }
    return whoHtml(esc, r.lead ? nm(r.lead) : null, (r.members || []).map(nm));
  }
  // A route's crew as the live view lists it: each name as typed (data-no-es), "(lead)" after the lead's (Spanish everywhere, 11/25/26).
  function whoHtml(esc, lead, members) {
    var span = function (n) { return '<span data-no-es>' + esc(n) + '</span>'; };
    return (lead ? [span(lead) + ' (lead)'] : []).concat(members.map(span)).join(', ');
  }

  function onBoard(S, routeId, esc) {
    var slot = SnowBoardUI.board(S).routes[routeId];
    if (!slot || (!slot.lead && !slot.members.length)) return '';
    function nm(id) { var w = S.crew.filter(function (c) { return c.id === id; })[0]; return w ? w.name : id; }
    return 'Board, not posted yet: ' + whoHtml(esc, slot.lead ? nm(slot.lead) : null, slot.members.map(nm));
  }

  // Open Problems, by the one rule the day handoff sheet also uses (CrewShiftLog.openProblems):
  // an open Problem from an earlier pass is carried, marked with its pass, until someone taps
  // that walk in the new pass (Matt, 10/4/26): Clean again never hides it. Newest first.
  function problemsHtml(ctx, states) {
    var S = ctx.S, esc = ctx.esc;
    var st = CrewShiftLog.stormState(S.storms), found = [], siteIds = {};
    if (st.storm_id) S.log.forEach(function (r) { if (r.storm_id === st.storm_id) siteIds[r.site_id] = true; });
    Object.keys(siteIds).forEach(function (id) { found = found.concat(CrewShiftLog.openProblems(S.log, st.storm_id, id, states)); });
    found.sort(function (a, b) { return Number(b.row.seq) - Number(a.row.seq); });
    if (!found.length) return '';
    var siteName = {};
    S.sites.forEach(function (s) { siteName[s.id] = s.name; });
    return '<section id="problems" class="card problems"><h2>Problems (' + found.length + ')</h2><ul>' + found.map(function (p) {
      var r = p.row;
      return '<li data-problem="' + esc(CrewShiftLog.walkKey(r.site_id, r.zone_id)) + '"><div><b data-no-es>' + esc(siteName[r.site_id] || r.site_id) + '</b> · ' +
        walkNameSpan(esc, r.zone_id, CrewShiftLog.zoneName(r.site_id, r.zone_id, crewZonesOf(S))) + '</div><div class="problem-note" data-no-es data-typed="crew">' + esc(r.note) + '</div>' +
        '<div class="muted">' + esc([r.by_name, clock(r.at), p.pass ? '(pass ' + p.pass + ')' : ''].filter(Boolean).join(' · ')) + '</div></li>';
    }).join('') + '</ul></section>';
  }

  // ---------- the summary line (live window, Matt 10/6/26) ----------
  // One line at the top of the live view: sites done, open Problems, callouts, the newest real tap,
  // routes with a tap. The numbers are lib/livesum.js's (shared with its node test); the words are here.
  function livesumHtml(ctx, st, states, calloutCount) {
    var S = ctx.S, esc = ctx.esc;
    if (typeof SnowLiveSum === 'undefined') return ''; // lib/livesum.js missing (a cut-off load): no line, never a broken view
    var routes = shownRoutes(S).on.map(function (r) { return { id: r.id, siteIds: r.sites.map(function (s) { return s.id; }) }; });
    var s = SnowLiveSum.liveSummary({ routes: routes, zones: crewZonesOf(S), log: S.log, stormId: st.open ? st.storm_id : null, states: states, storms: S.storms });
    var parts;
    if (!st.open) parts = ['No storm open', s.sitesTotal + ' sites on ' + s.routesTotal + ' routes'];
    else {
      parts = [st.check ? s.sitesChecked + ' of ' + s.sitesTotal + ' sites checked' : s.sitesDone + ' of ' + s.sitesTotal + ' sites done' + (s.sitesTouched ? ', ' + s.sitesTouched + ' touched' : ''),
        s.problems + (s.problems === 1 ? ' problem' : ' problems')];
      if (calloutCount) parts.push(calloutCount + (calloutCount === 1 ? ' callout' : ' callouts'));
      parts.push(s.lastTapAt ? 'last tap ' + clock(s.lastTapAt) : 'no taps yet', s.routesStarted + ' of ' + s.routesTotal + ' routes started');
    }
    return '<div id="livesum" class="livesum" role="status">' + parts.map(esc).join(' · ') + '</div>';
  }

  // ---------- the snow map (Matt, 10/6/26) ----------
  // A dot per site over a plain map of Anchorage: the next 12 hours' forecast snowfall as the
  // colour (the Callouts' NWS series, through the same 30-minute gate), the crews' measured depths
  // as the label, as they come in with the poll. Matt and the dispatcher, on the live view.
  // Open or closed (12/10/26: the dispatcher's iPhone kept finding it closed): this sign-in's tap; else what this phone
  // chose last, kept across a reload (an iPhone drops a home-screen app from memory far sooner than Android) and let go
  // at sign-out (reset); else open on a wide screen. Never open by default on a phone: the ~900 KB map file and a
  // forecast per site would come with every Storm-tab open, and a weak signal must never slow the tab.
  var MAP_KEY = 'titan-snow-snowmap'; // '1' open, '0' closed, missing = not chosen (Edit map's flag is the pattern, lib/app.js)
  function keptMapChoice() { try { var v = localStorage.getItem(MAP_KEY); return v === '1' ? true : v === '0' ? false : null; } catch (e) { return null; } }
  function keepMapChoice(on) { try { localStorage.setItem(MAP_KEY, on ? '1' : '0'); } catch (e) { /* a full or refused store: this sign-in still has showMap */ } }
  function forgetMapChoice() { try { localStorage.removeItem(MAP_KEY); } catch (e) { /* nothing kept */ } }
  function mapOn() {
    if (showMap !== null) return showMap;
    var kept = keptMapChoice();
    return kept !== null ? kept : (typeof window !== 'undefined' && window.innerWidth >= 1000);
  }
  // Why the map did not open, in plain words (12/10/26). lib/mapview.js names its own two cases (err.code); MapLibre's
  // "Failed to initialize WebGL" names the graphics (an iPhone's Lockdown Mode was reported in 2022 to turn them off); anything else is shown as
  // it came, under data-no-es: a raw message is not ours to translate.
  function mapWhyHtml(ctx, e) {
    var code = e && e.code, msg = String((e && e.message) || e || '');
    if (code === 'download') return ctx.esc("The map file didn't download.");
    if (code === 'slow') return ctx.esc('The map file took too long to download.');
    if (/webgl/i.test(msg)) return ctx.esc("This phone's map graphics (WebGL) are off.");
    return '<span data-no-es>' + ctx.esc(msg) + '</span>';
  }
  var LEGEND = [['nofc', 'no forecast'], ['none', 'none'], ['light', 'under 1"'], ['mid', '1-3"'], ['heavy', '3-6"'], ['severe', '6"+']];

  function snowMapHtml(ctx, st) {
    if (typeof SnowMapOverview === 'undefined') return ''; // lib/snowmap.js missing (a cut-off load): no card, never a broken view
    var on = mapOn(), pts = SnowMapOverview.pointsFor(ctx.S.sites, ctx.S.zones, ctx.S.points);
    var legend = LEGEND.map(function (l) { return '<span><i class="' + l[0] + '"></i>' + l[1] + '</span>'; }).join('');
    var head = '<section class="card" id="snowmapcard"><div class="row"><h2>Snow map</h2>' +
      '<button id="snowmaptoggle" class="small" aria-expanded="' + on + '">' + (on ? 'Hide map' : 'Show map') + '</button></div>';
    // Closed: a line says what the card is (12/10/26: its button read "Snow map", like a second heading).
    if (!on) return head + '<p id="snowmapdesc" class="muted">Forecast snow at every site, on a map.</p></section>';
    // A failed open is said, never an empty box; only Try again asks again (a poll does not: the file is ~900 KB).
    if (mapErr) return head + '<div id="snowmapfail" class="banner"><p>The map couldn\'t load on this phone.</p><p>' + mapWhyHtml(ctx, mapErr) + '</p>' +
      '<button id="snowmapretry" class="small">Try again</button></div></section>';
    // Until the map exists its box says so (over the box's top, where the tap was: a line under a 48vh box can be off the screen).
    return head + '<div id="snowmapslot">' + (mapObj ? '' : '<p id="snowmapload">Loading the map…</p>') + '</div>' +
      '<div id="snowmapinfo" class="muted">Tap a dot.</div><div class="snowmapfoot muted">' + legend +
      (pts.missing.length ? '<span id="snowmapmissing">' + pts.missing.length + (pts.missing.length === 1 ? ' site' : ' sites') + ' not mapped yet</span>' : '') + '</div>' +
      '</section>';
  }

  // What each dot shows now: colour from the forecast, label from a measured depth or the forecast,
  // and the words a tap brings up.
  function dotsFor(ctx, st, states, points) {
    var S = ctx.S, esc = ctx.esc, now = Date.now(), dots = {};
    var measured = SnowMapOverview.measuredDepths(S.log, S.visits, st.open ? st.storm_id : null);
    points.forEach(function (p) {
      var c = snowfall[pointKey([p.lat, p.lon])];
      var fc = c && c.series ? SnowMapOverview.forecastInches(c.series, now, SnowMapOverview.HOURS) : null;
      var m = measured[p.id] || null;
      // HTML (lib/snowmap.js puts it in the info line): the site's name, address and the measurer's name as typed (final review I1)
      var span = function (t) { return '<span data-no-es>' + esc(t) + '</span>'; };
      var words = [span(p.name) + (p.address ? ' · ' + span(p.address) : ''),
        esc(fc === null ? 'No forecast' : 'Forecast ~' + fc.toFixed(1) + '" next ' + SnowMapOverview.HOURS + ' h'),
        m ? esc('Measured ' + m.inches.toFixed(1) + '" at ' + clock(m.at)) + (m.by_name ? ' by ' + span(m.by_name) : '') : esc('No reading yet'),
        esc(st.open ? SnowMapOverview.siteStatus(p.id, crewZonesOf(S), states) : 'No storm open')].join(' · ');
      dots[p.id] = { step: SnowMapOverview.dotStep(fc), label: SnowMapOverview.dotLabel(fc, m, clock), measured: !!m, words: words };
    });
    return dots;
  }

  // The NWS, one point at a time, FETCH_GAP apart, through ensureSnowfall's 30-minute gate: the first
  // right away, the rest queued. A point already asked (or asked and failed) inside the gate is skipped.
  function scheduleSnowfall(ctx, points) {
    if (mapQueue) return;
    var todo = [], seen = {};
    points.forEach(function (p) {
      var key = pointKey([p.lat, p.lon]), c = snowfall[key];
      if (seen[key] || (c && (c.busy || Date.now() - c.at < SNOW_EVERY))) return;
      seen[key] = true;
      todo.push([p.lat, p.lon]);
    });
    if (!todo.length) return;
    ensureSnowfall(ctx, todo[0]);
    if (todo.length === 1) return;
    var g = gen, i = 1;
    mapQueue = setInterval(function () {
      if (g !== gen || i >= todo.length) { clearInterval(mapQueue); mapQueue = null; return; }
      ensureSnowfall(ctx, todo[i++]);
    }, FETCH_GAP);
  }

  // After every draw: put the map's box back into the page, open the map if there is none for these
  // points, and set the dots. Nothing to mount when the card is closed or not on the screen.
  function mountSnowMap(ctx, st, states) {
    var slot = document.getElementById('snowmapslot');
    if (!slot || typeof SnowMapOverview === 'undefined') return;
    var pts = SnowMapOverview.pointsFor(ctx.S.sites, ctx.S.zones, ctx.S.points);
    var key = JSON.stringify(pts.points.map(function (p) { return [p.id, p.lat, p.lon]; }));
    if (!mapHost) { mapHost = document.createElement('div'); mapHost.id = 'snowmapbox'; }
    slot.appendChild(mapHost);
    scheduleSnowfall(ctx, pts.points);
    if (mapObj && mapKey === key) {
      try { mapObj.resize(); } catch (e) { /* a detached map: the next draw tries again */ }
      SnowMapOverview.setDots(mapObj, dotsFor(ctx, st, states, pts.points));
      return;
    }
    if (mapOpening) return;
    if (mapObj) { try { mapObj.remove(); } catch (e) { /* already gone */ } mapObj = null; }
    mapOpening = true;
    var g = gen, box = mapHost;
    SnowMapOverview.open({ box: mapHost, info: function () { return document.getElementById('snowmapinfo'); } }, pts.points).then(function (map) {
      mapOpening = false;
      if (g !== gen) { try { map.remove(); } catch (e) { /* signed out meanwhile */ } return; }
      mapObj = map; mapKey = key;
      draw(ctxRef || ctx); // the dots, now that the map exists
    }, function (e) {
      mapOpening = false;
      if (window.console) console.error('Snow map failed to open:', e); // name the real cause next time
      if (g !== gen) return; // signed out meanwhile: the next sign-in starts clean
      mapErr = e; // the card says so, and why (12/10/26)
      if (mapHost === box) mapHost = null; // a half-built map may be left in it (no WebGL): Try again gets a clean box
      draw(ctxRef || ctx);
    });
  }

  // ---------- Callouts (Part B2, Matt 10/4/26) ----------
  // Sites whose new snow since their last cleaning has reached their callout depth: a measured
  // reading if one was taken after it, else the NWS estimate (SnowCallout.calloutList). The box is the
  // live view's: Matt's and the dispatcher's phones (calloutRows asks runsStorm), while a storm is open.
  // calloutsOn is the posted lead's too: it draws New snow on their site card (Matt's Q2, 11/27/26), and
  // their reading feeds the box. Worked out from the rows on every draw.
  function calloutsOn(ctx, st) { return canRunNow(ctx) && st.open; }
  // A site's forecast point, SnowWeather.point's order: its saved view; the server's point for it
  // (S.points, one per site from the slim sign-in; {} from a backend that ignores `slim`); a ring
  // the server sent (that same old backend). Only when all three are missing is this phone's kept
  // copy of the site's outlines read (SnowOutlines, a map opened here; lib/outlines.js missing on a
  // cut-off load is no copy): that read parses every kept outline, and the server's point nearly
  // always answers first.
  function sitePoint(S, site) {
    var live = S.zones.filter(function (z) { return z.site_id === site.id && z.archived !== true; });
    return SnowWeather.point(site, live, (S.points || {})[site.id]) ||
      (typeof SnowOutlines !== 'undefined' ? SnowWeather.point(site, SnowOutlines.local.withRings(site.id, live), null) : null);
  }
  function pointKey(p) { return p[0] + ',' + p[1]; }

  function ensureSnowfall(ctx, p) {
    if (!p || typeof SnowWeather === 'undefined') return;
    var key = pointKey(p), c = snowfall[key];
    if (c && (c.busy || Date.now() - c.at < SNOW_EVERY)) return;
    // While a refresh is on its way the last answer stands, so the box does not flicker.
    snowfall[key] = { series: c ? c.series : null, at: c ? c.at : 0, busy: true };
    var g = gen;
    SnowWeather.fetchSnowfall(p[0], p[1]).then(function (series) {
      if (g !== gen) return; // signed out meanwhile; reset() already cleared it
      snowfall[key] = { series: series, at: Date.now(), busy: false };
      draw(ctxRef || ctx);
    });
  }

  // The live view's sites in its own order, each once (a site on two routes keeps its first place).
  // A callout site with no point (no saved view, no outline) gets no fetch and no estimate; a
  // measured reading still lists it.
  function calloutRows(ctx, st) {
    var S = ctx.S, m = siteMap(S), ids = [], points = {};
    // A lead's phone keeps New snow (calloutsOn) but no box, so it asks the NWS for no snowfall either (11/27/26).
    if (!runsStorm(ctx) || !calloutsOn(ctx, st) || typeof SnowCallout === 'undefined') return []; // no lib/callout.js: no box
    shownRoutes(S).on.forEach(function (r) { inOrder(S, r.sites).forEach(function (s) { ids.push(s.id); }); });
    ids.forEach(function (id) {
      var site = m[id];
      if (!site || typeof site.callout_in !== 'number' || points.hasOwnProperty(id)) return;
      points[id] = sitePoint(S, site);
      ensureSnowfall(ctx, points[id]);
    });
    return SnowCallout.calloutList({ siteIds: ids, siteById: m, log: S.log, storms: S.storms, stormId: st.storm_id, nowIso: nowIso(),
      seriesFor: function (id) { var p = points[id], c = p && snowfall[pointKey(p)]; return c ? c.series : null; }, isDay: isDay(S) });
  }

  // ---------- Storm watch: tonight's outlook (Matt, 11/9/26) ----------
  // A card at the top of the live view for Matt and the dispatcher (role admin; a Board lead never gets it). One tap asks the National Weather Service about every live site that has a point and shows, from
  // now to the end of the night (the day-shift cutover): the most snow anywhere and when it starts, the sites whose
  // forecast reaches their callout depth, how many sites have no depth set and how many have no forecast. Nothing
  // is asked until the tap: sixty sites is dozens of requests, and weak signal must never slow the tab. The answers
  // go into the Callouts' own snowfall store, so both read one forecast. The arithmetic is SnowCallout.outlook.
  var outlookAt = 0, outlookBusy = false;
  function outlookOn(ctx) {
    var S = ctx.S;
    return !!S.me && S.me.role === 'admin' && typeof SnowCallout !== 'undefined' && !!SnowCallout.outlook &&
      typeof SnowWeather !== 'undefined' && !!SnowWeather.fetchSnowfallMany;
  }
  // Live sites by name (ties on the card keep this order). A copy: S.sites is never reordered.
  function outlookSites(S) {
    return (S.sites || []).filter(function (s) { return s.archived !== true; })
      .sort(function (a, b) { return String(a.name).localeCompare(String(b.name), undefined, { numeric: true }); });
  }
  // The end of the night on this phone's wall clock: the next day-shift cutover (9 AM).
  function outlookUntil() {
    var d = new Date(), h = CrewTime.SHIFT_CUTOVER_HOUR;
    if (d.getHours() >= h) d.setDate(d.getDate() + 1);
    d.setHours(h, 0, 0, 0);
    return d;
  }
  function hourLabel(h) { return (h % 12 || 12) + (h < 12 ? ' AM' : ' PM'); }
  function checkOutlook(ctx) {
    if (outlookBusy || !outlookOn(ctx)) return;
    var S = ctx.S, pts = [], g = gen;
    outlookSites(S).forEach(function (s) { var p = sitePoint(S, s); if (p) pts.push(p); });
    outlookBusy = true;
    draw(ctx);
    SnowWeather.fetchSnowfallMany(pts).catch(function () { return {}; }).then(function (byKey) {
      if (g !== gen) return; // signed out meanwhile; reset() already cleared it
      var now = Date.now();
      Object.keys(byKey || {}).forEach(function (k) { snowfall[k] = { series: byKey[k], at: now, busy: false }; });
      outlookAt = now; outlookBusy = false;
      draw(ctxRef || ctx);
    });
  }
  // ---------- Materials box (season material counter, 12/17/26) ----------
  // A closed <details> under the outlook card for Matt and the dispatcher. Nothing is asked until it is opened; a second opening
  // within 10 minutes shows what it has. The box is drawn from these four variables, so a poll's redraw never loses it; a reply
  // that lands after the box was closed (or after a sign-out) is kept and never drawn.
  var matOpen = false, matBusy = false, matAt = 0, matHtml = '';
  function materialsOn(ctx) { return !!ctx.S.me && ctx.S.me.role === 'admin' && typeof SnowMaterialsUI !== 'undefined'; }
  function materialsHtml(ctx) {
    if (!materialsOn(ctx)) return '';
    return '<details id="materials" class="card"' + (matOpen ? ' open' : '') + '><summary>Materials</summary>' + (matOpen ? '<div id="matbox">' + matHtml + '</div>' : '') + '</details>';
  }
  function countMaterials(ctx) {
    if (matBusy || !materialsOn(ctx)) return;
    var g = gen;
    matBusy = true; matHtml = SnowMaterialsUI.loadingHtml();
    SnowMaterialsUI.load(ctx, function (ok, boxHtml) {
      if (g !== gen) return; // signed out meanwhile; reset() already cleared it
      matBusy = false; matHtml = boxHtml; matAt = ok ? Date.now() : 0;
      if (matOpen) redraw(ctxRef || ctx);
    });
  }
  function toggleMaterials(ctx) {
    matOpen = !matOpen;
    if (matOpen && !matBusy && (!matAt || Date.now() - matAt > SnowMaterialsUI.MAX_AGE_MS)) countMaterials(ctx);
    draw(ctx);
  }
  function outlookHtml(ctx) {
    if (!outlookOn(ctx)) return '';
    var S = ctx.S, esc = ctx.esc, by = hourLabel(CrewTime.SHIFT_CUTOVER_HOUR);
    var btn = '<div class="row"><button id="outlookCheck" class="small"' + (outlookBusy ? ' disabled' : '') + '>' +
      (outlookBusy ? 'Checking…' : outlookAt ? 'Check again' : 'Check outlook') + '</button></div>';
    var html = '<section id="outlook" class="card callouts"><h2>Tonight\'s outlook</h2>';
    if (!outlookAt) return html + '<p class="muted">Forecast snow at every site from now to ' + by + ', against its callout depth.</p>' + btn + notifyHtml(ctx) + '</section>';
    var sites = outlookSites(S), byId = {}, points = {};
    sites.forEach(function (s) { byId[s.id] = s; points[s.id] = sitePoint(S, s); });
    var o = SnowCallout.outlook({ siteIds: sites.map(function (s) { return s.id; }), siteById: byId, nowIso: nowIso(), untilIso: CrewTime.localIso(outlookUntil()),
      seriesFor: function (id) { var p = points[id], c = p && snowfall[pointKey(p)]; return c ? c.series : null; } });
    var reach = o.rows.filter(function (r) { return r.reaches; }), sum;
    function count(n, one, many) { return n === 1 ? one : n + many; }
    // No row at all = nothing came back (or no site has a point): that is "not known", never "no snow".
    if (!o.rows.length) sum = 'The forecast could not be fetched. Try again.';
    else if (o.max > 0) sum = 'Up to ' + o.max + '" by ' + by + (o.starts ? ' · ' + (Date.parse(o.starts) - Date.now() < 60000 ? 'snow now' : 'snow from ' + clock(o.starts)) : '');
    else sum = 'No snow expected by ' + by + '.';
    html += '<p><span id="outlookSum">' + esc(sum) + '</span> <span id="outlookAt" class="muted">as of ' + esc(clock(new Date(outlookAt).toISOString())) + '</span></p>';
    if (reach.length) {
      html += '<h3>Would reach callout depth (' + reach.length + ')</h3><ul id="outlookReach">' + reach.map(function (r) {
        return '<li><span data-no-es>' + esc(byId[r.site_id].name) + '</span> · ~' + r.inches + '" · callout ' + r.callout + '"</li>';
      }).join('') + '</ul>';
    } else if (o.rows.length && o.max > 0) html += '<p id="outlookNone" class="muted">No site reaches its callout depth.</p>';
    if (o.rows.length && o.unset) html += '<p id="outlookUnset" class="muted">' + count(o.unset, '1 site has', ' sites have') + ' no callout depth set.</p>';
    if (o.rows.length && o.missing.length) html += '<p id="outlookMissing" class="muted">No forecast for ' + count(o.missing.length, '1 site', ' sites') + '.</p>';
    return html + btn + notifyHtml(ctx) + '</section>';
  }

  // ---------- Notify the crew (crew notifications, Matt 11/9/26; built 11/26/26) ----------
  // On the outlook card, there whether or not the outlook has been checked (the call may rest on something the forecast does
  // not show). The dialog asks with the numbers from this sign-in (S.pushCount); the server sends to whoever is on its list then
  // and the result line carries its true count. One send at a time: the button is off while one is out. The words are
  // lib/push.js SnowPush.words. notifyLast: this sign-in's last send that ran; notifyMsg: the last refusal (HTML: a name inside).
  var notifyBusy = false, notifyLast = null, notifyMsg = '';
  // No answer is not proof that nothing went out (a 45 s timeout, a reply lost on the way back): a second tap is safe, the server
  // refuses it inside the 10 minutes and says when the first one went.
  var NOT_SENT = "Couldn't reach the server. It may not have gone out: tap Notify the crew again.";
  function notifyHtml(ctx) {
    if (typeof SnowPush === 'undefined' || !SnowPush.words) return '';
    var S = ctx.S, esc = ctx.esc, W = SnowPush.words, h = '<div id="notifybox">';
    h += '<div class="row"><button id="notifyCrew" class="primary"' + (notifyBusy ? ' disabled' : '') + '>' + (notifyBusy ? 'Sending…' : 'Notify the crew') + '</button></div>';
    if (notifyLast) {
      var g = W.gone(notifyLast.gone), f = W.failed(notifyLast.failed);
      h += '<p id="notifyResult">' + esc(W.sent(notifyLast, clock)) + '</p>';
      if (g) h += '<p id="notifyGone" class="err">' + esc(g) + '</p>';
      if (f) h += '<p id="notifyFailed" class="err">' + esc(f) + '</p>';
    }
    if (notifyMsg) h += '<p id="notifyMsg" class="err">' + notifyMsg + '</p>';
    var last = W.lastHtml(S.lastNotice, clock, esc);
    if (last) h += '<p id="lastNotice" class="muted">' + last + '</p>';
    // This phone's own alerts: an admin has no Tonight tab, so the line is here (the same row as Your card's).
    return h + '<div id="ownPush">' + SnowPush.rowHtml(ctx) + '</div></div>';
  }
  function openNotify(ctx) {
    if (notifyBusy) return;
    // Always Send (the Notify box gap, 11/27/26): the count under the question is the sign-in's, and says so.
    var line = SnowPush.words.countLine(ctx.S.pushCount), esc = ctx.esc;
    ctx.$('dlgIn').innerHTML = '<h2>Notify the crew</h2><p id="nt_text">' + esc(SnowPush.words.confirm()) + '</p>' +
      (line ? '<p id="nt_count" class="muted">' + esc(line) + '</p>' : '') +
      '<div class="row"><button id="nt_send" class="primary">Send</button><button id="nt_cancel">Cancel</button></div>';
    ctx.showDialog();
  }
  async function sendNotify(ctx) {
    if (notifyBusy) return;
    ctx.closeDialog();
    var g = gen, S = ctx.S, r;
    notifyBusy = true; notifyMsg = '';
    draw(ctx);
    try { r = await ctx.call('notifyCrew', {}); } catch (e) { r = null; }
    if (g !== gen) return;                       // signed out meanwhile: reset() has cleared it
    notifyBusy = false;
    if (r && r.ok) {
      notifyLast = { sent: r.sent, gone: r.gone, failed: r.failed, at: r.at, by_name: r.by_name };
      // A send that reached no phone is not recorded on the server (stormcontrols-1, Matt 11/27/26), so Last alert does not
      // name it either: it stays the newest send that went somewhere. The result line still says "Sent to 0 phones at T."
      if ((r.sent || 0) + (r.gone || 0) + (r.failed || 0) > 0) S.lastNotice = notifyLast;
      // S.pushCount stays the sign-in's: the box says "When this app opened", and a send is not a sign-in (the Notify box gap,
      // 11/27/26; rewriting it here once read "1 phone (0 people)"). The send's own count is on the Last alert line.
    } else if (r && r.code === 'signin') { return ctx.signedOut(r.reason); }
    else if (r && r.code === 'too_soon') {
      notifyMsg = SnowPush.words.tooSoonHtml(r, clock, ctx.esc);
      // The refusal names a send: Last alert must not say an older one (its counts are not in the refusal).
      S.lastNotice = SnowPush.words.newer(S.lastNotice, { at: r.at, by_name: r.by_name });
    }
    else if (!r || r.code === 'network') notifyMsg = ctx.esc(NOT_SENT);
    else notifyMsg = ctx.esc(r.reason || NOT_SENT);
    draw(ctxRef || ctx);
  }

  // One callout's words: the Callouts box's line, and the same line under a leftover on the handoff card.
  // HTML: the site's name and the measurer's are as typed (data-no-es, final review I1); the words around them translate.
  function calloutHtml(S, c, esc) {
    var m = siteMap(S), name = m[c.site_id] ? m[c.site_id].name : c.site_id, span = function (t) { return '<span data-no-es>' + esc(t) + '</span>'; };
    var what = c.measured ? esc(c.inches + '" measured ' + clock(c.since)) + (c.measured.by_name ? ' by ' + span(c.measured.by_name) : '')
      : esc('~' + c.inches + '" since ' + clock(c.since) + ' (estimate)');
    return span(name) + ' · ' + what + esc(' · callout ' + c.callout + '"');
  }

  // One line per site; Clean again (the site card's own data-again) only once its pass has a real tap.
  // A refused Clean again from here says so on the line (the live view shows no site cards).
  function calloutsHtml(ctx, rows, st) {
    var S = ctx.S, esc = ctx.esc;
    if (!rows.length) return '';
    return '<section id="callouts" class="card callouts"><h2>Callouts (' + rows.length + ')</h2><ul>' + rows.map(function (c) {
      var f = failed[CrewShiftLog.walkKey(c.site_id, '*')];
      var again = CrewShiftLog.checkAgain(S.log, st.storm_id, c.site_id) === null;
      return '<li data-callout="' + esc(c.site_id) + '"><div class="callout-row"><span>' + calloutHtml(S, c, esc) + '</span>' +
        (again ? '<button class="small" data-again="' + esc(c.site_id) + '">Clean again</button>' : '') + '</div>' +
        siteFailHtml(ctx, c.site_id, f) + '</li>';
    }).join('') + '</ul></section>';
  }

  // ---------- the day handoff card (handoff sheets, Matt 10/5/26) ----------
  // From a handoff until Close storm, at the top of the Storm tab for everyone signed in. All of it is
  // CrewHandoff's: handoffData replays the rows this phone already polls, cut at the handoff's marks, and
  // heading / siteParts / leftoverParts are the day PDF's own words. Built from what the Print view uses
  // (sheetOpts): on a crew phone that is the newest Post only and no Board, so a day route shows once the
  // day Post is up. Names only. Anything that throws while it is built (a bad copy of lib/handoff.js)
  // costs the card, never the rest of the tab. lib/handoff.js missing: no card.
  function handoffCard(ctx, st) {
    if (typeof CrewHandoff === 'undefined' || !st.open) return '';
    try { return handoffCardHtml(ctx, st); } catch (e) { return ''; }
  }

  // When (ruling, fix round 1, 10/5/26): the shift running is the night the handoff closed (the 8-9 AM
  // truck swap after the 8:00 run, or the rest of the night after an early Hand off now) or the day it
  // hands off to. Nothing before a handoff; and after a quiet next night (no new handoff) the old card
  // does not come back on the later day. The next night's handoff, the newest by seq, replaces it.
  function cardShift(S, h) {
    var now = CrewShiftLog.shiftFor(nowIso(), S.storms);
    return now === h.shift_id || now === CrewHandoff.dayShiftOf(h.shift_id);
  }

  function handoffCardHtml(ctx, st) {
    var S = ctx.S, esc = ctx.esc;
    var h = CrewHandoff.newestHandoff(S.storms, st.storm_id);
    if (!h || !cardShift(S, h)) return '';
    var o = sheetOpts(S, st), data = CrewHandoff.handoffData(o, h);
    var admin = S.me.role === 'admin', routes = dayRoutesFor(S, o, data);
    var callouts = leftoverCallouts(ctx, st, data.leftovers.map(function (l) { return l.site_id; }));
    var html = '<section id="handoff" class="card handoff"><h2>' + headingHtml(esc, data.night) + '</h2>';
    if (routes.length) {
      html += '<h3 class="handoff-part">' + (admin ? 'Day routes' : 'Your route') + '</h3>' + routes.map(function (r) { return dayRouteHtml(ctx, r); }).join('');
    }
    html += '<h3 class="handoff-part">Left by night (' + data.leftovers.length + ')</h3>';
    html += data.leftovers.length ? '<ul class="handoff-left">' + data.leftovers.map(function (l) { return leftoverHtml(ctx, l, callouts[l.site_id]); }).join('') + '</ul>'
      : '<p class="muted">Night left nothing.</p>';
    return html + '</section>';
  }

  // Matt sees every day route. Anyone else sees the day Post's route(s) that list them: none until they are
  // on the day Post (a crew phone holds no Board to replay).
  function dayRoutesFor(S, o, data) {
    if (S.me.role === 'admin') return data.dayRoutes;
    var me = S.me.crew_id, post = CrewRouteSheet.newestPost(o.posts, data.dayShift);
    var ids = ((post && post.routes) || []).filter(function (r) { return !!me && (r.lead === me || (r.members || []).indexOf(me) !== -1); })
      .map(function (r) { return r.id; });
    return data.dayRoutes.filter(function (r) { return ids.indexOf(r.route_id) !== -1; });
  }

  // A line's parts, as CrewHandoff words them: [site, ...the rest]. The address goes beside the site's
  // short code, as on every other list.
  // CrewHandoff.heading's words with the hander's name in a span of its own (as typed; final review I1): "Handoff from Night of 12/4 ·
  // 8:00 AM · by" [Alex Test]. The heading is the shared file's (the PDF says the same), so only its tail is cut here.
  function headingHtml(esc, night) {
    var text = CrewHandoff.heading({ night: night }), by = night && night.by_name, tail = by ? ' · by ' + by : '';
    if (!tail || text.slice(-tail.length) !== tail) return esc(text);
    return esc(text.slice(0, -tail.length)) + ' · by <span data-no-es>' + esc(by) + '</span>';
  }
  function partsHtml(ctx, parts, address) {
    var esc = ctx.esc;
    // A part a person's words or name sit in ("Started by <name> <h:mm>", "Problem: <note> (pass n)") keeps them as typed (final review I1).
    function part(p) {
      var m = /^(Started by )(.+)( \d{1,2}:\d\d(?: [AP]M)?)$/.exec(p);
      if (m) return esc(m[1]) + '<span data-no-es>' + esc(m[2]) + '</span>' + esc(m[3]);
      m = /^(Problem: )(.+?)( \(pass \d+\))?$/.exec(p);
      // the note is a crew member's words: in the reader's language on every phone, as on the walk line (final review M7)
      if (m) return esc(m[1]) + '<span data-no-es data-typed="crew">' + esc(m[2]) + '</span>' + esc(m[3] || '');
      return esc(p);
    }
    return '<span class="site-name" data-no-es>' + esc(parts[0]) + '</span>' + (address ? ' <span class="muted site-addr" data-no-es>' + esc(address) + '</span>' : '') +
      (parts.length > 1 ? ' · ' + parts.slice(1).map(part).join(' · ') : '');
  }

  function dayRouteHtml(ctx, r) {
    var esc = ctx.esc, crew = r.crew;
    return '<div class="handoff-day" data-handoffroute="' + esc(r.route_id) + '"><div class="handoff-route"><b data-no-es>' + esc(r.name) + '</b> · Lead: ' +
      (crew.lead ? '<span data-no-es>' + esc(crew.lead) + '</span>' : '—') + ' · Crew: ' +
      (crew.members.length ? crew.members.map(function (m) { return '<span data-no-es>' + esc(m) + '</span>'; }).join(', ') : '—') +
      (crew.source === 'board' ? ' <i>from the Board (not posted)</i>' : '') + '</div>' +
      (r.sites.length ? '<ul class="handoff-sites">' + r.sites.map(function (s) {
        return '<li data-daysite="' + esc(s.site_id) + '">' + partsHtml(ctx, CrewHandoff.siteParts(s), s.address) + '</li>';
      }).join('') + '</ul>' : '<p class="muted">No sites on this route.</p>') + '</div>';
  }

  // A leftover's line opens its site, with the walk buttons (openSite). A done one keeps its place at the
  // end, greyed. Under it, the Callouts box's line when its new snow has reached its callout.
  function leftoverHtml(ctx, l, callout) {
    var esc = ctx.esc;
    return '<li data-leftsite="' + esc(l.site_id) + '"><button class="handoff-line' + (l.done ? ' done' : '') + '" data-leftover="' + esc(l.site_id) + '">' +
      partsHtml(ctx, CrewHandoff.leftoverParts(l), l.address) + '</button>' +
      (callout ? '<div class="handoff-callout">' + calloutHtml(ctx.S, callout, esc) + '</div>' : '') + '</li>';
  }

  // The leftovers whose new snow has reached their callout, by the Callouts box's rule (calloutList). A
  // measured reading counts on every phone. An estimate only where this phone already holds the forecast:
  // Matt's and the dispatcher's phones, which the Callouts box fetches for. The card never asks the NWS
  // itself, so a crew or lead phone never does. lib/callout.js missing: no lines.
  function leftoverCallouts(ctx, st, ids) {
    var S = ctx.S, m = siteMap(S), out = {};
    if (typeof SnowCallout === 'undefined' || !ids.length) return out;
    var held = runsStorm(ctx) && calloutsOn(ctx, st) && typeof SnowWeather !== 'undefined';
    SnowCallout.calloutList({ siteIds: ids, siteById: m, log: S.log, storms: S.storms, stormId: st.storm_id, nowIso: nowIso(), isDay: true,
      seriesFor: function (id) {
        var p = held && m[id] ? sitePoint(S, m[id]) : null, c = p && snowfall[pointKey(p)];
        return c ? c.series : null;
      } }).forEach(function (c) { out[c.site_id] = c; });
    return out;
  }

  // Hand off now (handoff sheets, Matt 10/5/26): in the storm controls, so for Matt and the dispatcher
  // (runsStorm, 11/25/26), during night shift while the storm is open. It goes through run(), as Clean again does:
  // one in flight, and a refusal shows here (only one made this night). Once this night has a handoff,
  // its line takes the button's place: the server would only answer "Already handed off".
  function handOffHtml(ctx, st) {
    var S = ctx.S, esc = ctx.esc, shift = CrewShiftLog.shiftFor(nowIso(), S.storms), f = failed[HANDOFF_KEY], html = '', done = null;
    // lib/handoff.js missing or broken: no line, and the button (the server decides).
    try {
      var h = typeof CrewHandoff === 'undefined' ? null : CrewHandoff.newestHandoff(S.storms, st.storm_id);
      if (h && h.shift_id === shift) done = headingHtml(esc, h);
    } catch (e) { done = null; }
    if (done) html += '<div id="handoffdone" class="muted">' + done + '</div>';
    else html += '<div class="row"><button id="handOffNow" class="stormbtn"' + (inflight[HANDOFF_KEY] ? ' disabled aria-busy="true"' : '') + '>Hand off now</button></div>';
    if (f && f.req.shift === shift) html += '<div id="handofferr" class="err" role="alert">Not saved: ' + esc(f.reason) + '</div>';
    return html;
  }

  // The dialog is the app's own (never window.confirm), in Matt's words.
  function confirmHandoff(ctx) {
    ctx.$('dlgIn').innerHTML = '<h2>Hand off to day now?</h2><p>The night\'s sheets are saved and the day crew sees what\'s left.</p>' +
      '<div class="row"><button id="ho_yes" class="primary">Yes, hand off</button><button id="dlgClose">Cancel</button></div>';
    ctx.showDialog();
    ctx.$('ho_yes').onclick = function () {
      ctx.closeDialog();
      // The server stamps who, when, which night and the marks: the phone sends the action alone. The
      // reply is a Storms row (tab); shift files a refusal under this night only.
      run(ctx, HANDOFF_KEY, { action: 'handOff', payload: {}, tab: 'storms', shift: CrewShiftLog.shiftFor(nowIso(), ctx.S.storms) });
      draw(ctx); // the button shows it is busy
    };
  }

  // Minutes summed over the cards, depth and materials per person.
  function totalsHtml(ctx, siteId) {
    var S = ctx.S, esc = ctx.esc, t = CrewShiftLog.visitTotals(S.visits, siteId, dayShift(S)), parts = [];
    // Bobcat, Snowrator, Walk-behind blower, then the old Sweepster minutes (Matt, 11/24/26).
    var mins = TOTAL_ORDER.filter(function (k) { return t.minutes[k] !== null && t.minutes[k] !== undefined; })
      .map(function (k) { return CrewShiftLog.machineLabel(k) + ' ' + t.minutes[k] + ' min'; });
    if (mins.length) parts.push(mins.join(' · '));
    // HTML: people's names and what they typed as materials stay as typed (final review I1)
    var span = function (x) { return '<span data-no-es>' + esc(x) + '</span>'; };
    parts = parts.map(esc);
    var depth = t.cards.filter(function (c) { return shown(c.depth_in) !== ''; })
      .map(function (c) { return span(c.by_name || c.by_key) + ' ' + esc(c.depth_in + ' in'); });
    if (depth.length) parts.push('Depth: ' + depth.join(', '));
    // Ice melt, sand and Shoveled (Matt, 11/25/26): per person, in card order, each line only when someone entered it; a blank is left out and a
    // typed 0 shows. Each name sits under data-no-es and each count / answer is its own element, so Spanish can read the whole text node.
    function perPerson(label, text) {
      var bits = [];
      t.cards.forEach(function (c) {
        var v = text(c);
        if (v !== null) bits.push(span(c.by_name || c.by_key) + ' <span>' + esc(v) + '</span>');
      });
      if (bits.length) parts.push(esc(label) + ' ' + bits.join(', '));
    }
    perPerson('Ice melt:', function (c) { var n = CrewShiftLog.cardSums([c]).bags; return n === null ? null : n + (n === 1 ? ' bag' : ' bags'); });
    perPerson('Sand:', function (c) { var n = CrewShiftLog.cardSums([c]).buckets; return n === null ? null : n + (n === 1 ? ' bucket' : ' buckets'); });
    perPerson('Shoveled:', function (c) { var v = CrewShiftLog.cardSums([c]).shoveled; return v === 'Y' ? 'Yes' : v === 'N' ? 'No' : null; });
    var mat = t.cards.filter(function (c) { return String(c.materials_used || '').trim() !== ''; })
      .map(function (c) { return span(String(c.materials_used).trim()) + ' (' + span(c.by_name || c.by_key) + ')'; });
    if (mat.length) parts.push('Materials: ' + mat.join(', '));
    return parts.length ? '<div class="live-totals muted">' + parts.map(function (p) { return '<div>' + p + '</div>'; }).join('') + '</div>' : '';
  }

  function liveSiteHtml(ctx, site, states) {
    var S = ctx.S, esc = ctx.esc, walks = CrewShiftLog.walksFor(site.id, crewZonesOf(S));
    var rows = walks.map(function (w) { return states[CrewShiftLog.walkKey(site.id, w.zone_id)]; }).filter(Boolean);
    // One rule for the words (CrewShiftLog.siteWords): Done, Problem, Touched, k of n walks, Not started.
    var status = CrewShiftLog.siteWords(site.id, crewZonesOf(S), states);
    var done = status === 'Done', problem = status === 'Problem', touched = status === 'Touched';
    // Taps by someone off this route are kept and flagged, never refused: say so here.
    var off = [];
    rows.forEach(function (r) { if (r.off_route === true && r.by_name && off.indexOf(r.by_name) === -1) off.push(r.by_name); });
    return '<li class="live-site" data-livesite="' + esc(site.id) + '"><div class="live-siterow"><span class="live-sitename" data-no-es>' + esc(site.name) + addrOf(ctx, site.id) + '</span>' +
      '<span class="live-status' + (done ? ' done' : problem ? ' bad' : touched ? ' touched' : '') + '">' + esc(status) + '</span></div>' +
      (off.length ? '<div class="muted"><span class="offroute">off-route</span> <span data-no-es>' + esc(off.join(', ')) + '</span></div>' : '') +
      totalsHtml(ctx, site.id) + '</li>';
  }

  function liveRouteHtml(ctx, r, st, states) {
    var S = ctx.S, esc = ctx.esc, prog = CrewShiftLog.routeProgress(r.sites.map(function (s) { return s.id; }), crewZonesOf(S), states);
    var ids = r.sites.map(function (s) { return s.id; });
    // A Clean again or a depth row ('*') is not a tap on a walk: "Last tap" is the crew's last one.
    var taps = (S.log || []).filter(function (x) { return x.storm_id === st.storm_id && x.zone_id !== '*' && !CrewShiftLog.isHeatRow(x) && ids.indexOf(x.site_id) !== -1; })
      .sort(function (a, b) { return Number(a.seq) - Number(b.seq); });
    var last = taps.length ? taps[taps.length - 1] : null;
    return '<section class="card live-route" data-liveroute="' + esc(r.id) + '">' +
      '<button class="live-open" data-openroute="' + esc(r.id) + '"><span class="route-badge" data-no-es>' + esc(r.name) + '</span>' +
      '<span class="live-count">' + prog.done + ' of ' + prog.total + ' sites done' + (prog.touched ? ', ' + prog.touched + ' touched' : '') + '</span></button>' +
      '<progress value="' + prog.done + '" max="' + prog.total + '"></progress>' +
      '<div class="live-who">' + (whoOn(S, r.id, esc) || 'Not posted') + '</div>' +
      truckHtml(ctx, r.id, canSetTruck(S, r.id)) +
      '<div class="live-last muted">' + (last ? 'Last tap ' + esc(clock(last.at)) : 'No taps yet') + '</div>' +
      '<ul class="live-sites">' + inOrder(S, r.sites).map(function (s) { return liveSiteHtml(ctx, s, states); }).join('') + '</ul></section>';
  }

  // Start / End / Reopen storm, the Snowing|Stopped switch, Night shift on: only
  // the ones valid now. Nothing is offered until the phone has heard the real
  // state once (a Start would otherwise be offered over a storm already open).
  function controlsHtml(ctx, st) {
    if (!loaded) return '';
    var S = ctx.S, esc = ctx.esc;
    var cls = stormBusy ? ' pending' : '', busy = stormBusy ? ' aria-busy="true"' : '';
    function b(kind, label, extra) { return '<button class="stormbtn' + cls + (extra || '') + '" data-storm="' + kind + '"' + busy + '>' + label + '</button>'; }
    // An evening Start (Matt, 11/27/26): Night shift on is the next tap, said plainly and made the primary button.
    var eve = eveningStart(S, st);
    var html = '<section id="stormctl" class="card stormctl">' +
      (eve ? '<p id="nightnext" class="nightnext">Started in the evening: tap Night shift on next, so tonight\'s taps file under the night shift.</p>' : '') +
      '<div class="row">';
    if (!st.open) {
      html += b('start', 'Start storm', ' primary') + b('startcheck', 'Start check night') + (st.storm_id ? b('reopen', 'Reopen storm') : '');
    } else if (st.check) {
      // An open check night: close it, turn it into a storm, or mark the night shift. No Snowing switch (the server refuses it).
      var nightC = CrewShiftLog.shiftFor(nowIso(), S.storms).indexOf('night') === 0;
      html += b('end', 'Close check night', ' danger') + b('tostorm', 'Make it a storm') +
        '<button class="stormbtn' + cls + (eve ? ' primary' : '') + '" data-storm="night_on" aria-pressed="' + nightC + '"' + busy + (nightC ? ' disabled' : '') + '>Night shift on</button>';
    } else {
      var night = CrewShiftLog.shiftFor(nowIso(), S.storms).indexOf('night') === 0;
      html += b('end', 'Close storm (cleanup done)', ' danger') +
        '<span class="seg" role="group" aria-label="Weather"><button class="stormbtn' + cls + '" data-storm="snowing" aria-pressed="' + st.snowing + '"' + busy + '>Snowing</button>' +
        '<button class="stormbtn' + cls + '" data-storm="stopped" aria-pressed="' + !st.snowing + '"' + busy + '>Snow stopped (melt + rock OK)</button></span>' +
        '<button class="stormbtn' + cls + (eve ? ' primary' : '') + '" data-storm="night_on" aria-pressed="' + night + '"' + busy + (night ? ' disabled' : '') + '>Night shift on</button>';
    }
    html += '</div>';
    html += shiftNowHtml(ctx, st);
    if (st.open && CrewShiftLog.shiftFor(nowIso(), S.storms).indexOf('night-') === 0) html += handOffHtml(ctx, st);
    // Route sheets (Matt's): the Print view for this storm (or the last one), and the Drive status.
    // Print route lists (11/10/26) is the plan, not the log, so it shows with no storm too.
    if (canPrint(S)) html += '<div class="row">' + (st.storm_id ? '<button id="printSheets">Print sheets</button>' : '') + '<button id="printRouteLists">Print route lists</button><button id="printCrewTimes"' + (clockNightsBusy ? ' disabled' : '') + '>Print crew times</button></div>';
    html += sheetsHtml(ctx, st);
    // Route sheets to Trello (12/1/26): each shift of this storm that is over, sent or not, with View and send (trelloui.js).
    if (typeof SnowTrelloUI !== 'undefined' && st.storm_id) html += SnowTrelloUI.blockHtml(ctx, st, sheetOpts(S, st));
    // Titan copy (12/3/26): how the copy of every saved route sheet to the office is going, said only when something is wrong.
    // Admins only (the server sends a lead or crew phone null); it needs no storm, since a backlog waits after one ends.
    // A time from another day than the phone's today carries its date, the route sheet's "12/3 9:05 PM" (12/5/26).
    if (typeof SnowTitanLine !== 'undefined' && runsStorm(ctx)) html += SnowTitanLine.html(S.titan, CrewRouteSheet.clock, esc, CrewRouteSheet.stamp, nowIso().slice(0, 10));
    if (stormErr) html += '<div id="stormerr" class="err" role="alert">' + esc(stormErr) + '</div>';
    return html + '</section>';
  }

  // The Day / Night line: which shift the server files taps under now (the shared shiftFor). A missed Night shift on is the
  // dispatcher's alone to fix since 11/27/26, so every phone shows it read-only while a storm is open (Matt, 11/27/26, "Both"):
  // in the storm panel for an admin, under the top line for everyone else (draw).
  function shiftNowHtml(ctx, st) {
    if (!st.open) return '';
    return '<div id="shiftnow" class="muted">' + (CrewShiftLog.shiftFor(nowIso(), ctx.S.storms).indexOf('night') === 0 ? 'Night shift' : 'Day shift') + '</div>';
  }

  // The evening prompt (Matt, 11/27/26, "Both"): the open storm (or check night) was STARTED at 6 PM or later today and its taps
  // still file as the day shift (no same-date Night shift on yet). 6 PM is the earliest a night starts by the shift rules (lib/time.js:
  // "Nights start when the weather says (6 PM to 3 AM)"); after midnight the server files the night by itself (the 9 AM cutover).
  // Worked out from the rows on every draw, so it goes once Night shift on is written, the storm closes or midnight passes. The
  // storm's own Start row decides: a Reopen or Make it a storm of a storm started this morning brings no prompt; one started this
  // evening, closed and reopened, keeps it (its night is still not on). A same-date Night shift on in the rows ends it even when
  // this phone's clock is behind the server's (shiftFor would still call that row the future and read "day").
  var EVENING_FROM_HOUR = 18;
  function eveningStart(S, st) {
    if (!st.open || !st.storm_id) return false;
    var start = (S.storms || []).filter(function (r) { return r.id === st.storm_id && r.kind === 'start'; })[0], now = nowIso(), today = now.slice(0, 10);
    if (!start || String(start.at).slice(0, 10) !== today || Number(String(start.at).slice(11, 13)) < EVENING_FROM_HOUR) return false;
    var nightOn = (S.storms || []).some(function (r) {
      return r.kind === 'night_on' && String(r.at).slice(0, 10) === today && Number(String(r.at).slice(11, 13)) >= CrewTime.SHIFT_CUTOVER_HOUR;
    });
    return !nightOn && CrewShiftLog.shiftFor(now, S.storms).indexOf('day') === 0;
  }

  // The first site on the screen's routes that has a point (a saved view, the server's
  // point, or an outline: sitePoint), as [lat, lon] rounded; null when none has.
  function hintPoint(S, routes) {
    var i, j, site, p;
    for (i = 0; i < routes.length; i++) {
      for (j = 0; j < routes[i].sites.length; j++) {
        site = S.sites.filter(function (x) { return x.id === routes[i].sites[j].id; })[0];
        if (!site) continue;
        p = sitePoint(S, site);
        if (p) return p;
      }
    }
    return null;
  }

  // Ask the NWS if this point has not been asked about in the last 15 minutes
  // (a failed answer counts: a failing service is not hammered).
  function ensureHint(ctx, p) {
    if (!p || typeof SnowWeather === 'undefined' || hint.busy) return;
    var key = p[0] + ',' + p[1];
    if (hint.key === key && Date.now() - hint.at < HINT_EVERY) return;
    hint.busy = true;
    var g = gen;
    SnowWeather.fetchHint(p[0], p[1]).then(function (text) {
      if (g !== gen) return; // signed out meanwhile; reset() already cleared it
      hint = { key: key, text: text, at: Date.now(), busy: false };
      draw(ctxRef || ctx);
    });
  }

  function hintHtml(ctx, p) {
    if (!p || !hint.text || hint.key !== p[0] + ',' + p[1]) return '';
    return '<div id="stormhint" class="stormhint muted">' + ctx.esc(hint.text) + '</div>';
  }

  function draw(ctx) {
    var S = ctx.S;
    btRefresh(ctx); // an open For BT window follows the rows (another phone's mark, this phone's own reply)
    if (S.tab !== 'storm' || !S.me) return;
    // A site map opened from the tab is on screen: its marks, fades and zone card take the redraw instead
    // (app.js markMap), so a tap from the map, a poll, or a Problem box opening shows there (map taps, 10/19/26).
    if (S.mapSite) { if (ctx.markMap) ctx.markMap(); return; }
    var main = ctx.$('main'), active = document.activeElement, focusKey = null, selStart = 0, truckFocus = null, truckSel = 0;
    if (active && active.dataset && active.dataset.truckinput !== undefined) { truckFocus = active.dataset.truckinput; truckSel = active.selectionStart; }
    // What is being typed survives a redraw (a poll can land mid-sentence).
    Array.prototype.forEach.call(main.querySelectorAll('[data-note]'), function (n) {
      drafts[n.dataset.note] = n.value;
      if (n === active) { focusKey = n.dataset.note; selStart = n.selectionStart; }
    });
    stale(S);
    var st = CrewShiftLog.stormState(S.storms), states = CrewShiftLog.walkStates(S.log, st.storm_id);
    var routes = routesFor(S), mine = routes.filter(function (r) { return r.mine; }), others = routes.filter(function (r) { return !r.mine && !r.off; }),
      offBoard = routes.filter(function (r) { return !r.mine && r.off; });
    readOnly = standing(S) === null;
    var hp = hintPoint(S, runsStorm(ctx) ? shownRoutes(S).on : mine);
    ensureHint(ctx, hp);
    var callouts = calloutRows(ctx, st); // also asks for the snowfall, through its 30-minute gate
    var html = '<div id="stormhead" class="stormhead' + (loaded && st.open ? ' open' : '') + '" role="status">' + ctx.esc(headText(st)) + '</div>' + hintHtml(ctx, hp);
    // Who starts it (11/27/26): a lead had the Start button here. Only once the real state is in (before it, S.storms
    // is [] and would read "no storm" mid-storm), and its own element: #stormhead's text is pinned on every phone.
    if (!runsStorm(ctx) && loaded && !st.open) html += '<p id="stormwho" class="muted">The dispatcher starts the storm or check night.</p>';
    // The Day / Night line for everyone (Matt, 11/27/26, "Both"): a lead or crew phone reads which shift its taps file under, so a
    // missed Night shift on is seen and the dispatcher called. An admin has it in the storm panel. Never before the real state.
    if (!runsStorm(ctx) && loaded) html += shiftNowHtml(ctx, st);
    // A site opened from the handoff card: its walks, as on a route. One archived meanwhile takes its Back step with it.
    var site = openSite === null ? null : S.sites.filter(function (x) { return x.id === openSite; })[0];
    if (openSite !== null && !site) { openSite = null; if (ctx.syncHistory) ctx.syncHistory(); }
    if (site) {
      html += '<div class="row"><button id="siteBack" class="small">‹ Back</button></div>' + siteHtml(ctx, { id: site.id, name: site.name }, states);
    } else if (runsStorm(ctx)) {
      // Matt and the dispatcher: the live view, and a route opens as the crew see it.
      var shown = shownRoutes(S), live = shown.on, opened = openRoute && live.concat(shown.off).filter(function (r) { return r.id === openRoute; })[0];
      if (opened) {
        html += '<div class="row"><button id="liveBack" class="small">‹ Live view</button></div>' + routeHtml(ctx, opened, states);
      } else {
        // A route that vanished (archived meanwhile) takes its Back step with it.
        if (openRoute) { openRoute = null; if (ctx.syncHistory) ctx.syncHistory(); }
        // The live window (10/6/26): the summary line first; Problems and Callouts share a row on a wide
        // screen (.live-top); the routes sit in a grid there (.live-grid) and in one column on a phone.
        // The Snow map card (10/6/26) sits under the storm controls.
        var top = problemsHtml(ctx, states) + calloutsHtml(ctx, callouts, st);
        // The heat reminder first, storm or no storm (Matt, 12/23/26).
        html += (typeof SnowHeatUI === 'undefined' ? '' : SnowHeatUI.cardHtml(ctx)) + outlookHtml(ctx) + materialsHtml(ctx) + livesumHtml(ctx, st, states, callouts.length) + handoffCard(ctx, st) + controlsHtml(ctx, st) + snowMapHtml(ctx, st) + (top ? '<div class="live-top">' + top + '</div>' : '') +
          (live.length ? '<div class="live-grid">' + live.map(function (r) { return liveRouteHtml(ctx, r, st, states); }).join('') + '</div>'
            : shown.off.length ? '' : '<p class="muted">No routes yet. Add them on the Routes tab.</p>') +
          (shown.off.length ? '<div class="row"><button id="offBoard" aria-expanded="' + showOffBoard + '">Not on the Board (' + shown.off.length + ')</button></div>' +
            (showOffBoard ? '<div class="live-grid">' + shown.off.map(function (r) { return liveRouteHtml(ctx, r, st, states); }).join('') + '</div>' : '') : '');
      }
    } else {
      html += handoffCard(ctx, st) + mine.map(function (r) { return routeHtml(ctx, r, states); }).join('');
      if (readOnly) html += "<section class=\"card\"><h2>You're not on tonight's posted Board.</h2><p class=\"muted\">You can see the routes, but not mark walks. If Matt just added you, ask him to Post again.</p></section>";
      else if (!mine.length) html += '<section class="card"><h2>You\'re not on a route this shift</h2><p class="muted">Ask your lead. To help out on another route, open the other routes below.</p></section>';
      if (others.length || offBoard.length) {
        html += '<div class="row"><button id="otherRoutes" aria-expanded="' + showOthers + '">' + (showOthers ? 'Hide other routes' : 'Other routes') + '</button></div>';
        if (showOthers) {
          html += others.map(function (r) { return routeHtml(ctx, r, states); }).join('');
          // the routes the posted Board leaves out, closed, as on Matt's live view (R15): a helper can still reach any site
          if (offBoard.length) {
            html += '<div class="row"><button id="offBoard" aria-expanded="' + showOffBoard + '">Not on the Board (' + offBoard.length + ')</button></div>';
            if (showOffBoard) html += offBoard.map(function (r) { return routeHtml(ctx, r, states); }).join('');
          }
        }
      }
    }
    main.innerHTML = html;
    mountSnowMap(ctx, st, states); // the live view's Snow map card, when it is open
    if (truckFocus !== null) {
      var tb = findBy('[data-truckinput]', 'data-truckinput', truckFocus);
      if (tb) { tb.focus(); try { tb.setSelectionRange(truckSel, truckSel); } catch (e) {} }
    }
    Array.prototype.forEach.call(main.querySelectorAll('[data-note]'), function (n) {
      wireNote(n);
      if (n.dataset.note === focusKey) { n.focus(); try { n.setSelectionRange(selStart, selStart); } catch (e) {} }
    });
  }
  // A Problem box: what is typed is kept for the next redraw, and Save is on only once there is something to say.
  function wireNote(n) {
    n.oninput = function () {
      drafts[n.dataset.note] = n.value;
      var b = sendBtn(n.dataset.note);
      if (b) b.disabled = !n.value.trim();
    };
  }

  // The site map's zone card (map taps, Matt 10/19/26). el is the card's slot (lib/mapview.js setCard); it gets
  // the walk the zone is tapped under -- its own, or a curb line's Curbs item -- drawn by walkHtml as the list draws
  // it, so a tap from the map IS the list's tap: the same data-walk buttons, Undo, Problem box and Retry, all
  // handled by onClick. Read-only off the posted Board, as the list is. Nothing for a zone that is not walked
  // (storage, no touch) or that this phone's walks do not know yet. Drawn again on every redraw of the tab (draw ->
  // ctx.markMap -> SnowMap.setStates): what is typed in the Problem box, and where, survive it.
  function mapCard(ctx, el, siteId, zoneId) {
    var S = ctx.S, zones = crewZonesOf(S);
    var walkId = CrewShiftLog.zoneWalkId(siteId, zoneId, zones);
    var w = CrewShiftLog.walksFor(siteId, zones).filter(function (x) { return x.zone_id === walkId; })[0];
    var n = el.querySelector('[data-note]'), typing = !!n && n === document.activeElement, sel = typing ? n.selectionStart : 0;
    if (n) drafts[n.dataset.note] = n.value;
    readOnly = standing(S) === null;
    var st = CrewShiftLog.stormState(S.storms);
    el.innerHTML = w ? walkHtml(ctx, { id: siteId }, w, CrewShiftLog.walkStates(S.log, st.storm_id), true) : '';
    var box = el.querySelector('[data-note]');
    if (!box) return;
    wireNote(box);
    if (typing) { box.focus(); try { box.setSelectionRange(sel, sel); } catch (e) {} }
  }

  // Walk on the map (Matt, 11/27/26): the site's map opened on this walk, by app.js (ctx.openWalkMap), with the walk's zones: its
  // own, or every curb line of a curb item. Where its row sits on the screen goes along, so Back can land the list on it again.
  function walkMapPressed(ctx, el) {
    var key = el.dataset.walkmap, cut = key.indexOf('|'), siteId = key.slice(0, cut), walkId = key.slice(cut + 1);
    var w = CrewShiftLog.walksFor(siteId, crewZonesOf(ctx.S)).filter(function (x) { return x.zone_id === walkId; })[0];
    if (!w || !ctx.openWalkMap) return;
    var row = el.closest('[data-walkrow]');
    ctx.openWalkMap(siteId, w.zone_ids || [w.zone_id], { key: key, top: row ? row.getBoundingClientRect().top : null });
  }

  function findBy(sel, attr, key) {
    var list = document.querySelectorAll(sel), i;
    for (i = 0; i < list.length; i++) if (list[i].getAttribute(attr) === key) return list[i];
    return null;
  }
  function sendBtn(key) { return findBy('[data-send]', 'data-send', key); }
  function noteBox(key) { return findBy('[data-note]', 'data-note', key); }

  // Mark a walk as sending WITHOUT replacing its buttons: the guard in run() is
  // what stops a second tap, and a redraw here would hide that from a test.
  function mark(key) {
    var row = findBy('[data-walkrow]', 'data-walkrow', key) || (key.indexOf('mark:') === 0 ? findBy('[data-markrow]', 'data-markrow', key.slice(5)) : null) ||
      (key.indexOf('site:') === 0 ? findBy('[data-sitetaprow]', 'data-sitetaprow', key.slice(5)) : null);
    if (!row) return;
    row.classList.add('pending');
    row.setAttribute('aria-busy', 'true');
    Array.prototype.forEach.call(row.querySelectorAll('.walk-fail'), function (e) { e.remove(); });
  }

  // The newest Log seq at one site, and the site refusals a newer row has made out of date
  // (a Clean again refused with "Nothing to clean again yet" stays only until someone taps there).
  function topSeqAt(S, siteId) {
    // An Arrived, a Left or a typed time (times, 11/11/26) is a row at the site but not work: it cannot make a refusal out of date.
    // Nor is the heat switch's row: it comes with the very poll a heat refusal asks for, and would wipe the words unread.
    return S.log.reduce(function (m, r) { return r.site_id === siteId && !CrewShiftLog.isSiteMark(r) && !CrewShiftLog.isHeatRow(r) ? Math.max(m, Number(r.seq) || 0) : m; }, 0);
  }
  function topMarkSeqAt(S, siteId) {
    return S.log.reduce(function (m, r) { return r.site_id === siteId && CrewShiftLog.isSiteMark(r) ? Math.max(m, Number(r.seq) || 0) : m; }, 0);
  }
  function stale(S) {
    Object.keys(failed).forEach(function (key) {
      var f = failed[key];
      if (f.site && topSeqAt(S, f.site) > f.siteSeq) delete failed[key];
      // A refused Arrived / Left / Undo stays until a newer mark at that site comes in (someone else tapped first).
      if (f.markSite && topMarkSeqAt(S, f.markSite) > f.markSeq) delete failed[key];
    });
  }

  // What the reminder's windows (lib/crewaskui.js) read of this phone. mayAsk: crew and leads, a storm or check night open, not off
  // the posted Board, on the Storm tab. canAsk: that, and nothing else open, so a window never covers what someone is doing.
  function askHelp(ctx) {
    var S = ctx.S;
    function storm() { return CrewShiftLog.stormState(S.storms); }
    function mayAsk() { return !!S.me && S.me.role !== 'admin' && S.tab === 'storm' && storm().open && standing(S) !== null; }
    function onRoute(siteId) { return routesFor(S).some(function (r) { return r.mine && r.sites.some(function (s) { return s.id === siteId; }); }); }
    return {
      shift: function () { return dayShift(S); },
      storm: storm,
      rows: function () { return S.log; },
      visits: function () { return S.visits; },
      walks: function (siteId) { return CrewShiftLog.walksFor(siteId, crewZonesOf(S)); },
      onRoute: onRoute, // the person's posted route
      // May their Left there be asked for: their route, or no fresh Post, when the phone cannot tell and the server decides by the Board (R26, T4-1)
      mayLeave: function (siteId) { return onRoute(siteId) || standing(S) === 'unposted'; },
      // An Arrived, Left or Undo from the card, or a Left from one of the reminder's own windows, is on its way.
      sending: function (siteId) { return !!inflight[markKey(siteId)] || (typeof SnowCrewAskUI !== 'undefined' && SnowCrewAskUI.sending(siteId)); },
      merge: function (tab, record) { S[tab] = mergeRows(S[tab], record ? [record] : []); },
      draw: function () { draw(ctx); },
      poll: function () { poll(ctx); },
      mayAsk: mayAsk,
      canAsk: function () {
        return mayAsk() && !S.mapSite && !printing && !ctx.$('dlg').open && !Object.keys(noteOpen).some(function (k) { return noteOpen[k]; });
      }
    };
  }

  // One request in flight per walk. A double tap, a Retry on top of a tap and
  // an Undo on top of a tap all find the walk busy and do nothing.
  async function run(ctx, key, req) {
    if (inflight[key]) return;
    inflight[key] = true;
    delete failed[key];
    mark(key);
    // The Still needed line drops Left time while this is out (lineHtml asks h.sending); the failure's own redraw brings it back.
    if (key.indexOf('mark:') === 0 && findBy('[data-askleft]', 'data-askleft', key.slice(5))) draw(ctx);
    var g = gen, r;
    try { r = await ctx.call(req.action, req.payload); }
    catch (e) { r = { ok: false, code: 'network' }; }
    if (g !== gen) return; // signed out meanwhile; reset() already cleared everything
    delete inflight[key];
    delete warnNow[key]; // from here the saved row carries the warning, or nothing was saved
    if (r.ok) {
      // The saved row joins its own tab: a tap, an undo, Clean again or a depth reading the Log; a handoff Storms.
      var tab = req.tab || 'log';
      // A Site done / Site treated reply carries records (one row per walk, none when nothing was written); every other reply one record.
      // Rows merge by id, so a replayed batch (already: true) re-merges its stored rows and never brings back a walk that was undone since.
      ctx.S[tab] = mergeRows(ctx.S[tab], Array.isArray(r.records) ? r.records : r.record ? [r.record] : []); // btPosted answers record: null when nothing stands
      delete noteOpen[key];
      delete drafts[key];
      // After a tap the walk list folds (spec): a Show walks from an earlier Site done does not outlive a new one (final review M4).
      if (req.action === 'tapSite' && Number(r.written) > 0) delete openWalks[req.payload.site_id];
      draw(ctx);
      if (req.action === 'tapSite' || req.action === 'undoSiteTap') afterSiteReply(ctx, req, r);
      // Crew reminder (12/21/26): the Arrived or Left is saved and drawn; only now is anything asked.
      if (req.action === 'siteMark' && typeof SnowCrewAskUI !== 'undefined') SnowCrewAskUI.afterMark(ctx, askHelp(ctx), req, r.record);
      return;
    }
    if (r.code === 'signin') return ctx.signedOut(r.reason);
    // Not allowed (not on tonight's Board, not a lead) is refused again however often it is sent: no Retry.
    // Nor are the heat refusals (12/23/26): the same state sent again meets the same heat.
    failed[key] = { req: req, reason: r.code === 'network' ? 'no signal' : (r.reason || 'try again'), retry: r.code !== 'conflict' && r.code !== 'forbidden' && !HEAT_REFUSED[r.reason] };
    // A refused Clean again or New snow (the site's '*' key) was refused on the rows the phone had
    // then; it is kept only until a newer row at that site comes in (stale(), on every draw).
    // One that never reached the server is still wanted, and keeps its Retry.
    if (key.indexOf('mark:') === 0) {
      failed[key].markSite = req.payload.site_id;
      failed[key].markSeq = topMarkSeqAt(ctx.S, req.payload.site_id);
    }
    // The site comes from the 'site:' key: an undo's payload is only { batch } (final review M2), so its refusal cleared itself never.
    if ((r.code === 'invalid' || r.code === 'conflict') && key.indexOf('site:') === 0) {
      failed[key].site = key.slice(5);
      failed[key].siteSeq = topSeqAt(ctx.S, key.slice(5));
    }
    if (r.code === 'invalid' && req.payload && key === CrewShiftLog.walkKey(req.payload.site_id, '*')) {
      failed[key].site = req.payload.site_id;
      failed[key].siteSeq = topSeqAt(ctx.S, req.payload.site_id);
    }
    draw(ctx);
    // Hand off now refused at the door: this sign-in no longer runs the night (the storm controls' rule, stormRun).
    if (r.code === 'forbidden' && req.action === 'handOff') return notTheDispatcher(ctx, 'Not saved: ' + failed[key].reason);
    // A refusal means the phone's picture is out of date (the storm ended, someone tapped first).
    // A heat refusal means the buttons on screen are wrong: asked even with a poll out, so they are right when the words are read.
    if (HEAT_REFUSED[r.reason]) catchUp(ctx);
    else if (r.code === 'invalid' || r.code === 'conflict') poll(ctx);
    // A walk the server says this site does not have: Matt drew (or archived) its zones
    // since this phone loaded them. Fetch them again; the walk on screen may be gone after.
    if (r.code === 'invalid' && r.reason === NOT_WALKED) {
      var site = ctx.S.sites.filter(function (s) { return s.id === req.payload.site_id; })[0];
      if (ctx.toast) ctx.toast('Not saved: the map for ' + (site ? site.name : 'this site') + ' has changed. Mark the walk again.', site ? [site.name] : null);
      refreshZones(ctx);
    }
  }

  async function refreshPost(ctx) {
    if (postBusy) return;
    postBusy = true;
    var g = gen, r;
    try { r = await ctx.call('getPost'); } catch (e) { r = { ok: false }; }
    if (g !== gen) return; // signed out meanwhile
    postBusy = false;
    if (!r.ok) return; // no signal or a lapsed session: the poll says so, this stays quiet
    ctx.S.post = r.post || null;
    draw(ctxRef || ctx);
  }

  async function refreshZones(ctx) {
    if (zonesBusy) return;
    zonesBusy = true;
    var g = gen, r;
    // slim: no outlines (the walks never read a ring; the maps keep their own copies, lib/outlines.js).
    try { r = await ctx.call('getZones', { slim: true }); } catch (e) { r = { ok: false }; }
    if (g !== gen) return;
    zonesBusy = false;
    // Not under an open map: Matt's zone editor keeps its own saves in S.zones, and a
    // read sent before one of them landed would drop it. The next return reads again.
    if (!r.ok || !Array.isArray(r.zones) || ctx.S.mapSite) return;
    ctx.S.zones = r.zones;
    draw(ctxRef || ctx);
  }

  function tap(ctx, key, state, note) {
    var i = key.indexOf('|');
    // Treated while it is Snowing: warn at once, and send it anyway. The server
    // records snowing_warned on the row, which keeps the warning after the save.
    if (state === 'treated' && !inflight[key] && CrewShiftLog.stormState(ctx.S.storms).snowing) {
      warnNow[key] = true;
      var row = findBy('[data-walkrow]', 'data-walkrow', key);
      if (row && !row.querySelector('[data-warn]')) row.insertAdjacentHTML('beforeend', warnHtml(ctx, key, !!row.querySelector('.walk-nosalt')));
    }
    return run(ctx, key, { action: 'tapZone', payload: { site_id: key.slice(0, i), zone_id: key.slice(i + 1), state: state, note: note } });
  }

  async function poll(ctx) {
    ctxRef = ctx;
    return pull(ctx);
  }
  // Matt's Board reads the rows once on entering it (final review C1): trucks a lead set, and a truck
  // Matt just saved, show there without the Storm tab ever being opened. Not the Storm tab's ctxRef.
  // One more when the poll that is out ends, however many ask meanwhile. poll (the 20 s tick) never queues.
  function catchUp(ctx) { if (polling) wanted = ctx; return pull(ctx); }

  async function pull(ctx) {
    if (polling) return;
    polling = true;
    var g = gen, S = ctx.S;
    readS = S;
    var heatSeq = S.heatSeq, flipped = false;
    try {
      // A read (12/4/26): a refresh Google never answers is given up at 15 s and asked again, quietly (lib/api.js).
      var r = await ctx.read('getShiftLog', { cursor: S.cursor, last: S.last });
      if (g !== gen) return;
      if (!r.ok) {
        if (r.code === 'signin') return ctx.signedOut(r.reason);
        if (!loaded) { unreachable = true; draw(ctx); if (typeof SnowBoardUI !== 'undefined') SnowBoardUI.refreshClock(ctx); }
        return; // the next tick asks again
      }
      TABS.forEach(function (t) {
        var rows = r[t] || [];
        // `last` is the seq of the reply's LAST row in the order it was sent (the
        // sheet's physical order): the server checks the row at the cursor
        // position. The highest seq is not the same row if Matt re-sorted the Log.
        if (r.reset && r.reset[t]) S[t] = mergeRows([], rows);
        else S[t] = mergeRows(S[t], rows);
        if (rows.length) S.last[t] = Number(rows[rows.length - 1].seq);
        else if (r.reset && r.reset[t]) S.last[t] = null;
      });
      // The Clock tab (times, 11/11/26) is kept like the others, but its `last` is the server's tail.clock: a crew phone holds
      // only its own rows, so the seq of its newest row is almost never the tab's, and sending that back is a reset every poll
      // (R12). A backend that sends no clock (or no tail) leaves what the phone holds, and its last, alone.
      var clockRows = r.clock || [];
      S.clock = r.reset && r.reset.clock ? mergeRows([], clockRows) : mergeRows(S.clock, clockRows);
      if (r.tail && r.tail.clock !== undefined) S.last.clock = r.tail.clock === null ? null : Number(r.tail.clock);
      // Posts (Matt's phone only; final review I1) are not seq rows, so they are never merged by seq:
      // kept in the order the server sent them, replaced on a reset. The cursor alone says where we are.
      var posts = Array.isArray(r.posts) ? r.posts : [];
      S.posts = r.reset && r.reset.posts ? posts.slice() : (S.posts || []).concat(posts);
      if (r.cursor) S.cursor = { log: r.cursor.log || 0, storms: r.cursor.storms || 0, visits: r.cursor.visits || 0,
        trucks: r.cursor.trucks || 0, sheets: r.cursor.sheets || 0, posts: r.cursor.posts || 0, clock: r.cursor.clock || 0, btposts: r.cursor.btposts || 0,
        trello: r.cursor.trello || 0 };
      // Titan copy (12/3/26): the server's whole word each time, never added to. A reply without it is "unknown" (null), not ok.
      S.titan = r.titan && typeof r.titan === 'object' ? r.titan : null;
      loaded = true;
      unreachable = false;
      // Heat off (12/23/26): the sites first, so one redraw shows the new rows and the new buttons together. A reply that left
      // before this phone's own switch was applied (heatSeq moved) still has the old list.
      if (r.heat && Array.isArray(r.heat.off) && S.heatSeq === heatSeq) {
        var sites = SnowHeat.apply(S.sites, r.heat.off);
        flipped = sites !== S.sites;
        S.sites = sites;
      }
      draw(ctx); // a map left open shows the new taps (draw hands it to ctx.markMap)
      if (typeof SnowHeatUI !== 'undefined') SnowHeatUI.redraw(ctx); // an open heat switch box follows the rows
      if (flipped && ctx.heatChanged) ctx.heatChanged();
      refreshBoardTrucks(ctx);
      if (typeof SnowBoardUI !== 'undefined') SnowBoardUI.refreshClock(ctx); // Tonight's shift card and the Board's lines (times, 11/11/26)
    } finally {
      if (g === gen) {
        polling = false;
        var again = wanted;
        wanted = null;
        if (again) pull(again);
      }
    }
  }

  function tick() {
    if (document.visibilityState !== 'visible' || !ctxRef || ctxRef.S.tab !== 'storm') return;
    poll(ctxRef);
    if (++ticks % POST_EVERY === 0) refreshPost(ctxRef);
  }
  // Entering the tab polls at once (catch up) and reads the post, then polls
  // every 20 s while it is on screen. Safe to call on every render: a running
  // timer is left alone.
  function start(ctx) {
    ctxRef = ctx;
    if (timer) return;
    ticks = 0;
    timer = setInterval(tick, INTERVAL);
    poll(ctx);
    refreshPost(ctx);
  }
  // Back on screen (Android keeps the app in memory for hours): catch up on all three.
  function wake(ctx) {
    ctxRef = ctx;
    poll(ctx);
    refreshPost(ctx);
    refreshZones(ctx);
  }
  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }
  // Signed out (or session gone): forget everything this person's phone knew.
  function reset(S) {
    stop();
    gen++;
    polling = false; wanted = null; loaded = false; unreachable = false; showOthers = false; showOffBoard = false;
    ticks = 0; postBusy = false; zonesBusy = false;
    inflight = {}; failed = {}; noteOpen = {}; drafts = {}; openWalks = {}; cardBusy = false; timesBusy = {}; lastTimesShift = null; lastShiftShift = null;
    if (typeof SnowBoardUI !== 'undefined') SnowBoardUI.resetClock();
    openRoute = null; openSite = null; stormBusy = false; stormErr = ''; warnNow = {};
    hint = { key: '', text: null, at: 0, busy: false };
    snowfall = {};
    outlookAt = 0; outlookBusy = false;
    matOpen = false; matBusy = false; matAt = 0; matHtml = '';
    notifyBusy = false; notifyLast = null; notifyMsg = '';
    showMap = null; mapKey = ''; mapOpening = false; mapErr = null;
    forgetMapChoice(); // the Snow map's open or closed is one person's: the next sign-in on this phone starts from the screen width
    if (mapQueue) { clearInterval(mapQueue); mapQueue = null; }
    if (mapObj) { try { mapObj.remove(); } catch (e) { /* already gone */ } mapObj = null; }
    truckDrafts = {}; truckBusy = {}; truckErr = {}; retryBusy = false; clockNightsBusy = false; sheetsMsg = ''; pickedShift = null;
    closePrint();
    btTicks = {}; btOpen = null; // For BT (R5): what one person ticked is not the next person's
    if (typeof SnowTrelloUI !== 'undefined') SnowTrelloUI.reset(); // Trello: an open window and a send's late answer are forgotten
    if (typeof SnowCrewAskUI !== 'undefined') SnowCrewAskUI.reset(); // the reminder: its window, a late answer, and what was already asked
    S.log = []; S.storms = []; S.visits = []; S.trucks = []; S.sheets = []; S.posts = []; S.clock = []; S.btposts = []; S.trello = []; S.titan = null;
    S.cursor = { log: 0, storms: 0, visits: 0, trucks: 0, sheets: 0, posts: 0, clock: 0, btposts: 0, trello: 0 };
    S.last = { log: null, storms: null, visits: null, trucks: null, sheets: null, clock: null, btposts: null, trello: null };
  }

  // ---------- the site card ----------
  // The paper sheet's per-site fields: depth, materials used, equipment minutes.
  // Start and finish are only shown: they are the first and last tap here this
  // shift. Everything typed is a judgment value, so it is sent blank when it is
  // blank, never 0. Each person has one card per site per shift; saving again
  // replaces their own (the server files a new row, the newest one wins).
  // Machine lines (Matt, 11/24/26): Bobcats and Snowrators are lines (unit, attachment, operator, minutes); the walk-behind
  // blower stays a tick and minutes. Minutes a shell-78 phone saved by type (bobcat, snowrator, sweepster) show read-only and go
  // back unchanged on Save unless removed: nobody types them any more.
  var OLD_EQ = ['bobcat', 'snowrator', 'sweepster'];
  var TOTAL_ORDER = ['bobcat', 'snowrator', 'blower', 'sweepster'];
  var NOT_SURE = '__notsure';
  // Every card opened gets its own token (on its Save button). A save answers only
  // into the card it was sent from, and only while that card is still on screen: a
  // slow save that was cancelled must never close, or write into, the next card.
  // cardBusy = the token of the card whose save is on its way (false = none).
  var cardSeq = 0, cardBusy = false;
  var STILL_SAVING = 'Still saving the last card… try again in a moment';
  function cardShown(ctx, token) {
    var b = ctx.$('vc_save');
    return !!ctx.$('dlg').open && !!b && b.getAttribute('data-cardtoken') === String(token);
  }

  function shown(v) { return v === '' || v === null || v === undefined ? '' : String(v); }
  function dayShift(S) { return CrewShiftLog.shiftFor(nowIso(), S.storms); }

  // This person's newest card for the site in the current shift, never someone else's.
  function myCard(S, siteId, shiftId) {
    var key = (S.me && S.me.crew_id) || 'admin';
    return CrewShiftLog.visitTotals(S.visits, siteId, shiftId).cards.filter(function (c) { return String(c.by_key || 'admin') === key; })[0] || null;
  }

  // For BT (Matt, 11/18/26; replaces Copy for BT of 10/3/26): one row per BuilderTrend box, each copy row with its own Copy button, on every
  // phone that has a Site card. The app fills the clipboard and nothing else; the person posts as themselves in BT, with their photos.
  // Spanish (hub ruling R9, 11/28/26): a row's name is BT's own box label and its value goes into BT, so both stay as BT shows them, English,
  // under data-no-es (a pick row's lead words "pick:" are the panel's own and are translated; what follows them is a name, a job or BT's own
  // pick, held). The panel's own words (title, top line, Copy, the photo line, BT posted, the posted line, Not posted, the toasts, the typed
  // mark) read Spanish on a Spanish phone like every other screen. A copy row reads its full value
  // from btOpen.vals, never from the DOM (CSS cuts a long value on screen). A tick is kept for the app's life only (emptied on sign-out), keyed by
  // site, storm, pass, row and the exact value, so a changed value has none and neither has a new pass (Clean again) whose text came out the same;
  // it is set only when writeText resolved. With no storm the storm part is '' and the pass 0.
  var btTicks = {}, btOpen = null;
  function btPassOf(S, siteId) {
    var id = CrewShiftLog.stormState(S.storms).storm_id || '';
    return { storm: String(id), since: id ? CrewShiftLog.passInfo(S.log, id, siteId).sinceSeq : 0 };
  }
  function btTickKey(siteId, pass, id, value) { return [siteId, pass.storm, pass.since, id, value].join('|'); }
  // BT posted (btpanel-1): the standing mark of this site's CURRENT pass, only while a storm is open (the rows are the BtPosts tab, never the Log).
  function btMark(S, st, siteId) {
    if (!st.open || !st.storm_id) return null;
    return CrewShiftLog.btPostedMark(S.btposts || [], st.storm_id, siteId, CrewShiftLog.passInfo(S.log, st.storm_id, siteId).sinceSeq);
  }
  // "BT posted · <name> · <time>": the words are the panel's own (Spanish on a Spanish phone, R9); the name is a person's, held.
  function btPostedHtml(ctx, row) {
    return 'BT posted · <span data-no-es>' + ctx.esc(row.by_name || '') + '</span> · ' + ctx.esc(tclock(row.at));
  }
  // On the site's card, for everyone who has the card: the same words as the window, no button.
  function btPostedLineHtml(ctx, siteId, st) {
    var row = btMark(ctx.S, st, siteId);
    return row ? '<div class="bt-posted" data-btposted="' + ctx.esc(siteId) + '">' + btPostedHtml(ctx, row) + '</div>' : '';
  }
  var BT_PHOTOS = 'A full post has: before photos, after photos, the tape-measure photo when there is snow.';
  function btPostKey(siteId) { return 'btpost:' + siteId; }
  // The window's foot: the photo reminder always; BT posted (or the posted line with Not posted) only while a storm is open and this phone may mark.
  function btFootHtml(ctx, siteId) {
    var esc = ctx.esc, st = CrewShiftLog.stormState(ctx.S.storms), h = '<p id="bt_photos" class="muted">' + esc(BT_PHOTOS) + '</p>';
    if (!st.open || !st.storm_id || readOnly) return h;
    var row = btMark(ctx.S, st, siteId), key = btPostKey(siteId), f = failed[key], busy = !!inflight[key];
    var dis = busy ? ' disabled aria-busy="true"' : '';
    h += row ? '<div id="bt_postedline" class="bt-posted">' + btPostedHtml(ctx, row) + ' <button id="bt_unpost" class="small"' + dis + '>Not posted</button></div>'
      : '<div class="row"><button id="bt_posted" class="primary"' + dis + '>BT posted</button></div>';
    if (f) h += '<div class="err" role="alert">Not saved: ' + esc(f.reason) + (f.retry ? ' <button class="small" data-retry="' + esc(key) + '">Retry</button>' : '') + '</div>';
    return h;
  }
  // Drawn again by draw(): another phone's mark, this phone's own reply, a refusal. Only while the window for this site is the one on screen.
  function btRefresh(ctx) {
    var foot = btOpen && ctx.$('bt_foot');
    if (foot && ctx.$('dlg') && ctx.$('dlg').open && ctx.$('bt_panel')) foot.innerHTML = btFootHtml(ctx, btOpen.siteId);
  }
  function btPost(ctx, posted) {
    var o = btOpen;
    if (!o || !ctx.$('bt_panel') || readOnly || !CrewShiftLog.stormState(ctx.S.storms).open) return;
    run(ctx, btPostKey(o.siteId), { action: 'btPosted', payload: { site_id: o.siteId, posted: posted }, tab: 'btposts' });
    btRefresh(ctx); // run() has marked it in flight: the button shows busy until the reply
  }
  // A pick row's hint: its lead words (the panel's own, translated) and the rest (a name, a BT job, BT's own pick: held). btRows writes
  // exactly these two leads (lib/btnote.js jobHint and the crew / equipment rows); anything else is held whole.
  var BT_PICK_LEADS = ['pick the job for:', 'pick:'];
  function btPickHtml(esc, value) {
    var v = String(value), lead = BT_PICK_LEADS.filter(function (l) { return v.indexOf(l + ' ') === 0; })[0];
    if (!lead) return '<span data-no-es>' + esc(v) + '</span>';
    return '<span class="bt-lead">' + esc(lead) + '</span> <span data-no-es>' + esc(v.slice(lead.length + 1)) + '</span>';
  }
  function btRowHtml(ctx, siteId, row) {
    var esc = ctx.esc, empty = row.kind === 'copy' && (row.value === '' || row.value === null || row.value === undefined);
    var val = empty ? '—' : row.kind === 'pick' ? btPickHtml(esc, row.value) : '<span data-no-es>' + esc(row.value) + '</span>';
    var h = '<div class="bt-row" data-btrow="' + esc(row.id) + '"><span class="bt-box" data-no-es>' + esc(row.box) + '</span>' +
      '<span class="bt-val' + (row.kind === 'pick' ? ' bt-pick' : '') + '">' + val + '</span>' + (row.how === 'typed' && !empty ? typedMarkHtml(ctx, row.by) : '');
    if (row.kind === 'copy' && !empty) {
      var done = !!btTicks[btTickKey(siteId, btOpen.pass, row.id, row.value)];
      h += '<button class="small bt-copy" data-btcopy="' + esc(row.id) + '"' + (done ? ' data-copied="1"' : '') + '>' + (done ? 'Copy ✓' : 'Copy') + '</button>';
    }
    return h + '</div>';
  }
  function openBt(ctx, siteId) {
    var S = ctx.S, esc = ctx.esc, site = S.sites.filter(function (s) { return s.id === siteId; })[0];
    if (!site || readOnly) return;
    var shiftId = dayShift(S);
    // The post counts for the crew line only while it is the post of the shift now running.
    var rows = SnowBtNote.btRows({ site: site, zones: crewZonesOf(S), storm_id: CrewShiftLog.stormState(S.storms).storm_id,
      log: S.log, visits: S.visits, storms: S.storms, post: postShift(S) === shiftId ? S.post : null }, shiftId);
    btOpen = { siteId: siteId, pass: btPassOf(S, siteId), vals: {}, box: {} };
    delete failed[btPostKey(siteId)]; // an old refusal is not shown on a fresh window
    rows.forEach(function (r) { btOpen.vals[r.id] = r.value; btOpen.box[r.id] = r.box; });
    // Past-shift fill (12/15/26): more than one pass in the shift = a Pass choice above Time Out / Time In, default the latest pass, so each
    // trip can be its own BT post. Time In / Out show that pass's own times (the same passClock the route sheet prints). One pass: no choice.
    var passes = rows.passes && rows.passes.length > 1 ? rows.passes : null;
    btOpen.rows = rows; btOpen.passes = passes;
    function passPick() {
      return '<div class="bt-passpick row"><label for="bt_pass">Pass</label><select id="bt_pass">' + passes.map(function (p, i) {
        return '<option value="' + i + '"' + (i === passes.length - 1 ? ' selected' : '') + '>Pass ' + p.n + (p.typed ? ' (typed)' : '') + '</option>';
      }).join('') + '</select></div>';
    }
    ctx.$('dlgIn').innerHTML = '<div id="bt_panel"><h2>For BT: <span data-no-es>' + esc(site.name) + '</span></h2>' +
      '<p class="muted">In BT, pick the job first. Then tap Copy, switch to BT, paste.</p>' +
      rows.map(function (r) { return (passes && r.id === 'out' ? passPick() : '') + btRowHtml(ctx, siteId, r); }).join('') +
      '<div id="bt_foot">' + btFootHtml(ctx, siteId) + '</div>' +
      '<div class="row"><button id="dlgClose">Close</button></div></div>';
    ctx.showDialog();
    if (passes && ctx.$('bt_pass')) ctx.$('bt_pass').onchange = function () { btPickPass(ctx, siteId, Number(ctx.$('bt_pass').value)); };
  }
  // The Pass choice changed: Time Out and Time In become that pass's own (same words, typed mark and Copy button as any row).
  function btPickPass(ctx, siteId, i) {
    var o = btOpen, p = o && o.passes && o.passes[i];
    if (!p || o.siteId !== siteId || !ctx.$('bt_panel')) return;
    [['out', p.timeOut, p.outHow, p.outBy], ['in', p.timeIn, p.inHow, p.inBy]].forEach(function (x) {
      var row = o.rows.filter(function (r) { return r.id === x[0]; })[0], el = ctx.$('bt_panel').querySelector('[data-btrow="' + x[0] + '"]');
      if (!row || !el) return;
      row.value = x[1]; row.how = x[2] === 'typed' ? 'typed' : null; row.by = row.how ? x[3] : null;
      o.vals[x[0]] = row.value;
      var tmp = document.createElement('div');
      tmp.innerHTML = btRowHtml(ctx, siteId, row);
      el.parentNode.replaceChild(tmp.firstChild, el);
    });
  }
  function btCopy(ctx, id) {
    var o = btOpen, panel = ctx.$('bt_panel');
    if (!o || !panel || !Object.prototype.hasOwnProperty.call(o.vals, id)) return;
    var value = String(o.vals[id]), box = o.box[id];
    function rowEl() { return o === btOpen && ctx.$('bt_panel') ? ctx.$('bt_panel').querySelector('[data-btrow="' + id + '"]') : null; }
    // No clipboard, or it refused: the value is selected where it stands, so a press-and-hold copies it.
    function manual() {
      var el = rowEl(), v = el && el.querySelector('.bt-val');
      if (v && window.getSelection && document.createRange) {
        var sel = window.getSelection(), rg = document.createRange();
        rg.selectNodeContents(v); sel.removeAllRanges(); sel.addRange(rg);
      }
      ctx.toast('Press and hold the text to copy it');
    }
    if (!navigator.clipboard || !navigator.clipboard.writeText) return manual();
    var p;
    try { p = navigator.clipboard.writeText(value); } catch (e) { return manual(); }
    p.then(function () {
      btTicks[btTickKey(o.siteId, o.pass, id, value)] = true;
      var el = rowEl(), b = el && el.querySelector('[data-btcopy]');
      if (b) { b.textContent = 'Copy ✓'; b.setAttribute('data-copied', '1'); }
      ctx.toast("Copied. Paste it into BT's " + box, [box]); // the box is BT's own label: held English (R9)
    }, manual);
  }

  // The people on this site's route tonight, in the order the Tonight tab knows them (lead first), for the operator pick: the
  // current post's routes that hold this site; on Matt's phone with no current post, the Board's.
  function cardFirstIds(S, siteId) {
    var ids = [], post = S.post;
    function inRoute(r) {
      if ((r.sites || []).some(function (x) { return x.id === siteId; })) return true;
      var full = S.routes.filter(function (x) { return x.id === r.id; })[0];
      return !(r.sites) && !!full && (full.site_ids || []).indexOf(siteId) >= 0;
    }
    function add(lead, members) { if (lead) ids.push(lead); (members || []).forEach(function (m) { ids.push(m); }); }
    if (post && !CrewTime.isStale(post.shift, nowIso())) {
      (post.routes || []).filter(inRoute).forEach(function (r) { add(r.lead, r.members); });
    } else if (S.me && S.me.role === 'admin') {
      var board = SnowBoardUI.board(S);
      S.routes.filter(function (r) { return !r.archived && (r.site_ids || []).indexOf(siteId) >= 0; }).forEach(function (r) {
        var slot = board.routes[r.id];
        if (slot) add(slot.lead, slot.members);
      });
    }
    return ids;
  }

  // The shifts an admin may fill from the Site card: the open storm's first shift through the one running now, newest first (the
  // same list and labels as Set times). [] when no storm is open.
  function cardShifts(S) {
    var st = CrewShiftLog.stormState(S.storms);
    if (!st.open) return [];
    var now = dayShift(S), begun = (S.storms || []).filter(function (r) { return r.kind === 'start' && r.storm_id === st.storm_id; })[0];
    var shifts = SnowSiteTimes.shiftsFor(begun ? CrewShiftLog.shiftFor(begun.at, S.storms) : now, now);
    return shifts.length ? shifts : [now];
  }

  // pickedShift (admins only): the shift the card is for; it defaults to the one running now. Crews never get a picker.
  function openCard(ctx, siteId, pickedShift) {
    var S = ctx.S, esc = ctx.esc, site = S.sites.filter(function (s) { return s.id === siteId; })[0];
    if (!site) return;
    var token = ++cardSeq;
    var isAdmin = !!(S.me && S.me.role === 'admin'), cur = dayShift(S), choices = isAdmin ? cardShifts(S) : [];
    var shiftId = isAdmin && pickedShift && choices.indexOf(pickedShift) !== -1 ? pickedShift : cur;
    var mine = myCard(S, siteId, shiftId), eq = (mine && mine.equipment) || {};
    var clk = CrewShiftLog.siteClock(stormRows(S, CrewShiftLog.stormState(S.storms)), siteId, shiftId);
    var myKey = (S.me && S.me.crew_id) || 'admin';
    var totals = CrewShiftLog.visitTotals(S.visits, siteId, shiftId);
    var ops = SnowMachinePick.operatorChoices(S.crew, cardFirstIds(S, siteId), S.admin_name);
    // The card's own lines, as saved (each editable). A line a newer card replaced carries who replaced it, and whether that
    // card is the operator's own (then the note says they logged the line again themselves).
    var lines = ((mine && mine.machines) || []).map(function (l) {
      var repl = totals.replaced.filter(function (r) {
        return r.by_key === myKey && r.type === l.type && (r.unit || '') === (l.unit || '') &&
          r.operator_key === l.operator_key && Number(r.minutes) === Number(l.minutes);
      })[0];
      var win = repl ? totals.lines.filter(function (c) { return c.type === l.type && c.operator_key === l.operator_key; })[0] : null;
      return { type: l.type, unit: l.unit ? l.unit : NOT_SURE, op: l.operator_key, opName: l.operator_name || l.operator_key,
        min: shown(l.minutes), repl: repl ? repl.replaced_by : '', replSelf: !!win && String(win.by_key) === String(l.operator_key) };
    });
    var old = {};
    OLD_EQ.forEach(function (k) { if (shown(eq[k]) !== '') old[k] = eq[k]; });
    var others = totals.lines.filter(function (l) { return l.by_key !== myKey; });
    var blower = shown(eq.blower), blowerOn = blower !== '';
    // What OTHER people put down here this shift (the amounts question saves it on their own card), so it is not counted a second
    // time. One's own numbers are in the boxes; a card with neither number adds no line.
    var stormId = CrewShiftLog.stormState(S.storms).storm_id;
    var put = CrewShiftLog.visitTotals(S.visits.filter(function (v) { return !stormId || v.storm_id === stormId; }), siteId, shiftId).cards
      .filter(function (c) { return String(c.by_key || 'admin') !== myKey; })
      .map(function (c) { return { by_name: c.by_name, what: typeof SnowCrewAskUI === 'undefined' ? '' : SnowCrewAskUI.amountWords(c) }; })
      .filter(function (c) { return c.what; });

    function opt(value, label, sel, noEs) { return '<option value="' + esc(value) + '"' + (sel ? ' selected' : '') + (noEs ? ' data-no-es' : '') + '>' + esc(label) + '</option>'; }
    function lineHtml(ln, i, n) {
      var label = CrewShiftLog.machineLabel(ln.type);
      var units = SnowMachinePick.unitChoices(S.sites, siteId, ln.type);
      var uo = opt('', 'Pick', ln.unit === '') + units.map(function (u) { return opt(u.value, u.label, ln.unit === u.value); }).join('');
      // A unit no site lists any more is still shown as saved.
      if (ln.unit !== '' && ln.unit !== NOT_SURE && !units.some(function (u) { return u.value === ln.unit; })) uo += opt(ln.unit, ln.unit, true);
      uo += opt(NOT_SURE, 'Not sure', ln.unit === NOT_SURE);
      var oo = opt('', 'Pick', ln.op === '') + ops.map(function (o) { return opt(o.key, o.name, ln.op === o.key, true); }).join('');   // names as typed
      if (ln.op !== '' && !ops.some(function (o) { return o.key === ln.op; })) oo += opt(ln.op, ln.opName, true, true);
      return '<div class="vc-mline" data-mtype="' + ln.type + '" data-mi="' + i + '">' +
        '<div class="vc-mhead"><b><span data-no-es>' + esc(label) + '</span> ' + n + '</b><button type="button" class="vc-mremove" data-mremove>Remove</button></div>' +
        '<div class="vc-mrow"><label for="vc_u' + i + '">Unit:</label><select id="vc_u' + i + '" data-munit>' + uo + '</select></div>' +
        '<div class="vc-mrow"><label for="vc_m' + i + '">Minutes:</label><input id="vc_m' + i + '" type="number" inputmode="numeric" min="0" step="1" data-mmin placeholder="min" value="' + esc(ln.min) + '"><span class="vc-munit">min</span></div>' +
        '<div class="vc-mrow"><label for="vc_o' + i + '">Operator:</label><select id="vc_o' + i + '" data-mop>' + oo + '</select></div>' +
        (ln.repl ? '<div class="vc-replaced muted"><span data-no-es>' + esc(ln.repl) + '</span>' + (ln.replSelf ? ' logged this line again later; that line counts.'
          : ' logged <span data-no-es>' + esc(ln.opName) + '</span> later; that line counts.') + '</div>' : '') +
        '</div>';
    }
    function groupsHtml() {
      return CrewShiftLog.MACHINE_TYPES.map(function (type) {
        var n = 0, label = CrewShiftLog.machineLabel(type);
        return '<div class="vc-mgroup" data-mgroup="' + type + '"><div class="vc-mtitle"><span data-no-es>' + esc(label) + 's</span></div>' +
          lines.map(function (ln, i) { if (ln.type !== type) return ''; n++; return lineHtml(ln, i, n); }).join('') +
          '<button type="button" class="vc-madd" id="vc_add_' + type + '">+ Add a <span data-no-es>' + esc(label) + '</span></button></div>';
      }).join('');
    }
    function oldHtml() {
      return Object.keys(old).map(function (k) {
        var label = CrewShiftLog.machineLabel(k);
        return '<div class="vc-oldeq" data-oldeq="' + k + '"><div><span data-no-es>' + esc(label) + '</span> ' + esc(old[k]) + ' min, saved before machine lines' +
          (k !== 'sweepster' ? '<div class="muted">Remove it if you add this <span data-no-es>' + esc(label) + '</span> as a line</div>' : '') + '</div>' +
          '<button type="button" class="vc-mremove" data-oldremove="' + k + '">Remove</button></div>';
      }).join('');
    }
    function loggedHtml() {
      if (!others.length && !put.length) return '';
      return '<div id="vc_logged" class="vc-logged"><div class="muted">Already logged here this shift:</div><ul>' + others.map(function (l) {
        // Names, the unit and the brand are as typed (data-no-es). No attachment is shown (Matt 11/28/26: they bill at the same rate).
        var ns = function (t) { return '<span data-no-es>' + esc(t) + '</span>'; };
        return '<li>' + ns(l.by_name) + ': ' + ns(CrewShiftLog.machineName(l.type, l.unit)) + ', ' + ns(l.operator_name) + ' ' + esc(l.minutes) + ' min</li>';
      }).join('') + put.map(function (c) {
        return '<li><span data-no-es>' + esc(c.by_name) + '</span><span>: ' + esc(c.what) + '</span></li>';
      }).join('') + '</ul></div>';
    }
    function drawLines() { ctx.$('vc_machines').innerHTML = groupsHtml(); ctx.$('vc_old').innerHTML = oldHtml(); }

    var pickerHtml = choices.length ? '<label for="vc_shift">For:</label><select id="vc_shift">' + choices.map(function (id) {
      return '<option value="' + esc(id) + '"' + (id === shiftId ? ' selected' : '') + '>' + esc(CrewTime.shiftLabel(id)) + '</option>';
    }).join('') + '</select><div class="muted" id="vc_pickfirst">Pick the shift first.</div>' : '';
    ctx.$('dlgIn').innerHTML = '<h2>Site card: <span data-no-es>' + esc(site.name) + '</span></h2>' + pickerHtml +
      '<label for="vc_depth">Snow depth (in)</label>' +
      '<input id="vc_depth" type="number" inputmode="decimal" min="0" step="any" value="' + esc(shown(mine && mine.depth_in)) + '">' +
      // End-of-night boxes (Matt, 11/25/26): Shoveled is Yes, No or neither (a card saved before this ship opens with neither),
      // the two numbers prefill through shown() so an old card opens empty, never 0.
      '<label id="vc_shov_l">Shoveled</label>' +
      '<div class="vc-matts" role="group" aria-labelledby="vc_shov_l">' +
      '<button type="button" class="vc-matt" data-shov="yes" aria-pressed="' + (mine && mine.shoveled === true ? 'true' : 'false') + '">Yes</button>' +
      '<button type="button" class="vc-matt" data-shov="no" aria-pressed="' + (mine && mine.shoveled === false ? 'true' : 'false') + '">No</button></div>' +
      '<label for="vc_bags">Ice melt (bags)</label>' +
      '<input id="vc_bags" type="number" inputmode="decimal" min="0" step="0.25" value="' + esc(shown(mine && mine.ice_melt_bags)) + '">' +
      '<label for="vc_buckets">Sand (buckets)</label>' +
      '<input id="vc_buckets" type="number" inputmode="decimal" min="0" step="0.25" value="' + esc(shown(mine && mine.sand_buckets)) + '">' +
      '<label for="vc_mat">Materials used</label>' +
      '<div class="vc-matrow"><input id="vc_mat" type="text" value="' + esc(shown(mine && mine.materials_used)) + '">' +
      (site.materials_needed ? '<div id="vc_needed" class="muted">Needed: <span data-no-es data-typed>' + esc(site.materials_needed) + '</span></div>' : '') + '</div>' +
      '<label>Equipment</label>' +
      '<div id="vc_machines"></div><div id="vc_old"></div>' +
      '<div class="vc-eq row"><label><input type="checkbox" data-eq="blower"' + (blowerOn ? ' checked' : '') + '> Walk-behind blower</label>' +
      '<input type="number" inputmode="numeric" min="0" step="1" data-eqmin="blower" aria-label="Walk-behind blower minutes" placeholder="min" value="' + esc(blower) + '"' + (blowerOn ? '' : ' disabled') + '></div>' +
      loggedHtml() +
      '<div class="vc-times muted">Start <b id="vc_start">' + esc(clk.start ? tclock(clk.start) : '—') + '</b>' + (clk.startHow === 'typed' ? typedMarkHtml(ctx, clk.startBy) : '') +
      ' · Finish <b id="vc_finish">' + esc(clk.finish ? tclock(clk.finish) : '—') + '</b>' + (clk.finishHow === 'typed' ? typedMarkHtml(ctx, clk.finishBy) : '') + '</div>' +
      '<div id="vc_guard" class="vc-guard" role="alert"></div>' +
      '<div id="vc_err" class="err" role="alert"></div>' +
      '<div class="row"><button id="vc_save" class="primary" data-cardtoken="' + token + '">Save</button><button id="dlgClose">Cancel</button></div>';
    drawLines();
    ctx.showDialog();
    // The Save guard (final review, 11/25/26): a first Save that would replace a counted line on SOMEONE ELSE's card sends nothing,
    // says which line, and the button reads Save anyway; a second tap sends. Any edit to the card takes it back to Save.
    var guard = { armed: false };
    function disarm() {
      if (!guard.armed) return;
      guard.armed = false;
      ctx.$('vc_guard').innerHTML = '';
      ctx.$('vc_save').textContent = 'Save';
    }
    if (choices.length) ctx.$('vc_shift').onchange = function () { openCard(ctx, siteId, ctx.$('vc_shift').value); };
    ctx.$('vc_depth').oninput = disarm;
    ctx.$('vc_mat').oninput = disarm;
    ctx.$('vc_bags').oninput = disarm;
    ctx.$('vc_buckets').oninput = disarm;
    // Yes / No: one pressed at most; tapping the pressed one again clears it (neither).
    Array.prototype.forEach.call(ctx.$('dlgIn').querySelectorAll('[data-shov]'), function (b) {
      b.onclick = function () {
        disarm();
        var was = b.getAttribute('aria-pressed') === 'true';
        Array.prototype.forEach.call(ctx.$('dlgIn').querySelectorAll('[data-shov]'), function (o) { o.setAttribute('aria-pressed', 'false'); });
        if (!was) b.setAttribute('aria-pressed', 'true');
      };
    });
    ctx.$('dlgIn').querySelector('[data-eqmin="blower"]').oninput = disarm;
    var box = ctx.$('dlgIn').querySelector('[data-eq="blower"]');
    box.onchange = function () {
      disarm();
      var min = ctx.$('dlgIn').querySelector('[data-eqmin="blower"]');
      min.disabled = !box.checked;
      if (box.checked) min.focus();
    };
    // The lines live in `lines`; the page only draws them. Every edit lands there first (and clears a "replaced" note, which
    // described the line as saved).
    function lineOf(el) { var d = el.closest('.vc-mline'); return d ? { ln: lines[Number(d.dataset.mi)], el: d } : null; }
    function touched(w) { if (w.ln.repl) { w.ln.repl = ''; var n = w.el.querySelector('.vc-replaced'); if (n) n.remove(); } }
    var host = ctx.$('vc_machines');
    host.onchange = function (e) {
      var w = lineOf(e.target); if (!w) return;
      disarm();
      if (e.target.matches('[data-munit]')) { w.ln.unit = e.target.value; touched(w); }
      else if (e.target.matches('[data-mop]')) { w.ln.op = e.target.value; w.ln.opName = e.target.options[e.target.selectedIndex].textContent; touched(w); }
    };
    host.oninput = function (e) {
      var w = lineOf(e.target); if (!w) return;
      disarm();
      if (e.target.matches('[data-mmin]')) { w.ln.min = e.target.value; touched(w); }
    };
    host.onclick = function (e) {
      var btn = e.target.closest('button'); if (!btn) return;
      disarm();
      var w = lineOf(btn);
      if (btn.matches('[data-mremove]') && w) {
        var type = w.ln.type;
        lines.splice(Number(w.el.dataset.mi), 1);
        drawLines();
        ctx.$('vc_add_' + type).focus();
      } else if (btn.id && btn.id.indexOf('vc_add_') === 0) {
        var t = btn.id.slice(7);
        lines.push({ type: t, unit: '', op: '', opName: '', min: '', repl: '' });
        drawLines();
        var made = ctx.$('vc_machines').querySelectorAll('[data-mgroup="' + t + '"] [data-munit]');
        made[made.length - 1].focus();
      }
    };
    ctx.$('vc_old').onclick = function (e) {
      var btn = e.target.closest('[data-oldremove]'); if (!btn) return;
      disarm();
      delete old[btn.dataset.oldremove];
      drawLines();
      ctx.$('vc_add_bobcat').focus();
    };
    ctx.$('vc_save').onclick = function () { saveCard(ctx, siteId, token, lines, old, guard, choices.length ? shiftId : null); };
  }

  // The counted lines on OTHER people's cards that this person's save would replace (the Save guard). The would-be card is this
  // person's lines as on screen, stamped the way the server stamps them (stampMachines against their own newest card: an unchanged
  // line keeps its since, a new or changed one is entered now), filed above every Visits seq the phone holds, in place of their
  // own card. Read over this storm's cards at the site and shift, as the route sheet counts them.
  function guardReplaces(S, siteId, shiftId, named) {
    var myKey = (S.me && S.me.crew_id) || 'admin', stormId = CrewShiftLog.stormState(S.storms).storm_id, top = 0;
    (S.visits || []).forEach(function (v) { var n = Number(v.seq); if (isFinite(n) && n > top) top = n; });
    var here = (S.visits || []).filter(function (v) {
      return v.site_id === siteId && v.shift_id === shiftId && (!stormId || v.storm_id === stormId);
    });
    var keyOf = function (v) { return String(v.by_key == null ? 'admin' : v.by_key); };
    var now = CrewShiftLog.visitTotals(here, siteId, shiftId);
    var mineNow = now.cards.filter(function (c) { return keyOf(c) === myKey; })[0] || null;
    var wouldBe = { seq: top + 1, storm_id: stormId, site_id: siteId, shift_id: shiftId, by_key: myKey,
      by_name: mineNow ? mineNow.by_name : null, equipment: {}, machines: CrewShiftLog.stampMachines(mineNow, named) };
    var after = CrewShiftLog.visitTotals(here.filter(function (v) { return keyOf(v) !== myKey; }).concat([wouldBe]), siteId, shiftId);
    function same(a, b) {
      return String(a.by_key) === String(b.by_key) && a.type === b.type && a.operator_key === b.operator_key &&
        (a.unit || '') === (b.unit || '') && Number(a.minutes) === Number(b.minutes);
    }
    return now.lines.filter(function (l) { return String(l.by_key) !== myKey && !after.lines.some(function (a) { return same(a, l); }); });
  }

  // '' stays '', a typed number is a number; null means "not a valid number".
  // whole = true: a whole number; whole = 'quarter': a multiple of 0.25 (bags and buckets, 12/15/26; n * 4 is exact in binary).
  function typed(raw, whole) {
    raw = String(raw).trim();
    if (raw === '') return '';
    var n = Number(raw);
    if (!isFinite(n) || n < 0 || (whole === 'quarter' ? Math.floor(n * 4) !== n * 4 : (whole && Math.floor(n) !== n))) return null;
    return n;
  }

  async function saveCard(ctx, siteId, token, lines, old, guard, shiftId) {
    if (cardBusy) {
      // Another card's save is still on its way: say so, never swallow the tap. (This
      // card's own second tap finds its button already disabled.)
      if (cardBusy !== token && ctx.$('vc_err')) { ctx.$('vc_err').textContent = STILL_SAVING; ctx.$('vc_err').dataset.stillSaving = '1'; }
      return;
    }
    var dlg = ctx.$('dlgIn'), err = ctx.$('vc_err'), save = ctx.$('vc_save');
    var depth = typed(ctx.$('vc_depth').value, false);
    if (depth === null) { err.textContent = 'Depth must be a number, zero or more'; return; }
    // The server's own words, nothing sent on a refusal. '' (an empty box) stays '' and means "no answer".
    var bags = typed(ctx.$('vc_bags').value, 'quarter');
    if (bags === null) { err.textContent = 'Bags must be in quarters (0.25, 0.5, 0.75 \u2026)'; return; }
    var buckets = typed(ctx.$('vc_buckets').value, 'quarter');
    if (buckets === null) { err.textContent = 'Buckets must be in quarters (0.25, 0.5, 0.75 \u2026)'; return; }
    var shoveled = dlg.querySelector('[data-shov="yes"]').getAttribute('aria-pressed') === 'true' ? true :
      (dlg.querySelector('[data-shov="no"]').getAttribute('aria-pressed') === 'true' ? false : '');
    // Machine lines, in the order the card shows them: an unfinished one is named by its place among its own kind and nothing is sent.
    var machines = [], named = [], t, i, ln, n, label;
    for (t = 0; t < CrewShiftLog.MACHINE_TYPES.length; t++) {
      n = 0;
      for (i = 0; i < lines.length; i++) {
        ln = lines[i];
        if (ln.type !== CrewShiftLog.MACHINE_TYPES[t]) continue;
        n++; label = CrewShiftLog.machineLabel(ln.type) + ' ' + n;
        if (ln.unit === '') { err.textContent = 'Pick the unit for ' + label + ', or remove it'; return; }
        if (ln.op === '') { err.textContent = 'Pick who ran ' + label + ', or remove it'; return; }
        if (String(ln.min).trim() === '') { err.textContent = 'Add minutes for ' + label + ', or remove it'; return; }
        var mins = typed(ln.min, true);
        if (mins === null) { err.textContent = 'Minutes must be a whole number, zero or more'; return; }
        machines.push({ type: ln.type, unit: ln.unit === NOT_SURE ? '' : ln.unit, attachment: '', operator_key: ln.op, minutes: mins });
        named.push({ type: ln.type, unit: ln.unit === NOT_SURE ? '' : ln.unit, attachment: '', operator_key: ln.op, operator_name: ln.opName, minutes: mins });
      }
    }
    // The same person twice on one unit (or on two with no unit) is refused here by name, as the server would.
    var problem = CrewShiftLog.machineProblem(named);
    if (problem) { err.textContent = problem; return; }
    // The walk-behind blower: a tick means "used", so it needs minutes. Minutes a shell-78 phone saved by type go back unchanged.
    var bbox = dlg.querySelector('[data-eq="blower"]'), bmin = dlg.querySelector('[data-eqmin="blower"]');
    if (bbox.checked && bmin.value.trim() === '') { err.textContent = 'Add minutes for Walk-behind blower, or untick it'; return; }
    var equipment = { blower: bbox.checked ? typed(bmin.value, true) : '' };
    if (equipment.blower === null) { err.textContent = 'Minutes must be a whole number, zero or more'; return; }
    Object.keys(old).forEach(function (k) { equipment[k] = old[k]; });
    var payload = { site_id: siteId, depth_in: depth, materials_used: ctx.$('vc_mat').value.trim(), shoveled: shoveled, ice_melt_bags: bags, sand_buckets: buckets, equipment: equipment, machines: machines };
    // shiftId is set only on a card that showed the admin's picker (null for a crew card, which never names a shift: the server files it
    // under the shift running at the save, even when the 9 AM cutover passed while the card was open). A picked shift other than the one
    // running now is named; the current one sends no shift_id at all. Every box above is sent blank as '', so a blank clears, except bags
    // and buckets: one that opened blank and is still blank is left out, and the server keeps what it has (the amounts question's save may
    // have landed since the card opened). A box that opened with a number and was emptied still goes as ''.
    // data-sent: this box sent a number in a save that got no answer, so the server may hold it and a later blank must clear it.
    var bagsBox = ctx.$('vc_bags'), bucketsBox = ctx.$('vc_buckets');
    if (bags === '' && bagsBox.defaultValue === '' && !bagsBox.dataset.sent) delete payload.ice_melt_bags;
    if (buckets === '' && bucketsBox.defaultValue === '' && !bucketsBox.dataset.sent) delete payload.sand_buckets;
    if (shiftId && shiftId !== dayShift(ctx.S)) payload.shift_id = shiftId;
    // The Save guard: the first Save that would replace a counted line on someone else's card sends nothing and names each line;
    // the button then reads Save anyway, and the next tap sends.
    if (guard && !guard.armed) {
      var hit = guardReplaces(ctx.S, siteId, shiftId || dayShift(ctx.S), named), esc = ctx.esc;
      if (hit.length) {
        err.textContent = '';
        ctx.$('vc_guard').innerHTML = hit.map(function (l) {
          return '<p class="vc-guardline">Saving replaces <span data-no-es>' + esc(l.by_name || '') + "</span>'s <span data-no-es>" +
            esc(CrewShiftLog.machineName(l.type, l.unit)) + '</span> line for <span data-no-es>' +
            esc(l.operator_name || l.operator_key) + '</span> (' + esc(l.minutes) + ' min). Add it here too if they ran it.</p>';
        }).join('');
        save.textContent = 'Save anyway';
        guard.armed = true;
        return;
      }
    }
    cardBusy = token;
    err.textContent = '';
    save.disabled = true;
    var g = gen, r;
    try { r = await ctx.call('saveVisit', payload); }
    catch (e) { r = { ok: false, code: 'network' }; }
    if (g !== gen) return; // signed out meanwhile; reset() already cleared everything
    cardBusy = false;
    var here = cardShown(ctx, token);
    var site = ctx.S.sites.filter(function (s) { return s.id === siteId; })[0], name = site ? site.name : siteId;
    if (!here) {
      // Another card is open (or none): its "still saving" note no longer holds.
      // By the flag, never by its text: on a phone in Spanish the note reads differently (10/9/26).
      var other = ctx.$('vc_err');
      if (other && other.dataset.stillSaving) { other.textContent = ''; delete other.dataset.stillSaving; }
    }
    if (r.ok) {
      ctx.S.visits = mergeRows(ctx.S.visits, [r.record]); // the record always counts
      if (here) { ctx.closeDialog(); ctx.toast('Site card saved'); }
      else ctx.toast('Site card saved: ' + name, [name]); // it was cancelled; say which one landed (the name as typed)
      return draw(ctx);
    }
    if (r.code === 'signin') { ctx.closeDialog(); return ctx.signedOut(r.reason); }
    if (here) {
      ctx.$('vc_err').textContent = r.code === 'network' ? 'Not saved: no signal' : (r.reason || 'Not saved: try again');
      ctx.$('vc_save').disabled = false;
      // No answer is not a refusal: what was sent may have been written.
      if (r.code === 'network') {
        if (typeof payload.ice_melt_bags === 'number') bagsBox.dataset.sent = '1';
        if (typeof payload.sand_buckets === 'number') bucketsBox.dataset.sent = '1';
      }
    } else {
      ctx.toast('Site card for ' + name + ' not saved: ' + (r.code === 'network' ? 'no signal' : (r.reason || 'try again')), [name]);
    }
    if (r.code === 'invalid' || r.code === 'conflict') poll(ctx); // the phone's picture is out of date
  }

  // The route opened from the live view (null = the live view). app.js asks
  // routeOpen() to build the Back stack, and calls closeRoute() when Back pops
  // it or the tab changes.
  // A site opened from the handoff card is the same step, and closes the same way.
  function routeOpen() { return openRoute !== null || openSite !== null; }
  function closeRoute(ctx) {
    if (openRoute === null && openSite === null) return;
    openRoute = null;
    openSite = null;
    if (ctx) draw(ctx);
  }

  // ---------- storm controls (Matt and the dispatcher) ----------
  // One request in flight for all of them: a double tap, or End on top of a
  // slow Start, finds the guard up and does nothing. The server stamps who and
  // when from the token; the phone sends only the kind.
  async function stormRun(ctx, kind, extra) {
    if (stormBusy || !runsStorm(ctx)) return;
    stormBusy = true;
    stormErr = '';
    Array.prototype.forEach.call(document.querySelectorAll('[data-storm]'), function (b) { b.classList.add('pending'); b.setAttribute('aria-busy', 'true'); });
    var g = gen, r;
    try { r = await ctx.call('stormAction', Object.assign({ kind: kind }, extra || {})); }
    catch (e) { r = { ok: false, code: 'network' }; }
    if (g !== gen) return; // signed out meanwhile; reset() already cleared everything
    stormBusy = false;
    if (r.ok) {
      ctx.S.storms = mergeRows(ctx.S.storms, [r.record]);
      draw(ctx);
      // Make it a storm also wrote a 'stormed' Log row: read it now, so the walk states reset at once and not at the next poll.
      if (kind === 'to_storm') poll(ctx);
      return;
    }
    if (r.code === 'signin') return ctx.signedOut(r.reason);
    stormErr = 'Not saved: ' + (r.code === 'network' ? 'no signal' : (r.reason || 'try again'));
    draw(ctx);
    if (r.code === 'forbidden') return notTheDispatcher(ctx, stormErr);
    // A refusal means the phone's picture is out of date (someone else started or ended it).
    if (r.code === 'invalid' || r.code === 'conflict') poll(ctx);
  }

  // A storm control or Hand off now refused as forbidden: this sign-in no longer runs the night (Matt took the Dispatcher
  // mark back). The phone learns its role only at sign-in, so it re-reads it now: the panel goes, and the reason stays
  // on screen a moment as a toast, since the panel that would have shown it is gone.
  function notTheDispatcher(ctx, msg) {
    // Nothing of the panel survives the demotion: no live-view route left open as a Back step, no refusal kept for a later
    // sign-in as the dispatcher in the same session.
    openRoute = null; stormErr = '';
    if (ctx.syncHistory) ctx.syncHistory();
    if (ctx.toast) ctx.toast(msg);
    if (ctx.refresh) ctx.refresh();
  }

  // A Look at these line (the Trello window): the window closes, the line's route opens as the crew see it (a step on the Back
  // stack, as a route tapped in the live view), and its site's card is brought into view (a route-only line: the top).
  function trelloLine(ctx, routeId, siteId) {
    if (typeof SnowTrelloUI !== 'undefined') SnowTrelloUI.closed();
    ctx.closeDialog();
    openRoute = routeId || null; openSite = null;
    draw(ctx); ctx.syncHistory();
    // Closing the dialog takes a step off the history, and the browser puts back that step's old scroll AFTER this: the landing
    // is held and made again when the step lands (app.js landAt, as Back from a walk's map does), the card's top under the header.
    var card = siteId ? findBy('[data-shiftsite]', 'data-shiftsite', siteId) : null;
    var head = document.querySelector('header'), under = head ? head.getBoundingClientRect().bottom : 0;
    var y = card ? window.scrollY + card.getBoundingClientRect().top - under : 0;
    if (ctx.landAt) ctx.landAt(y); else window.scrollTo(0, y);
  }

  // Start and End each throw away or stop the crew's work: ask first. The
  // dialog is the app's own (never window.confirm).
  function confirmStorm(ctx, kind, skipTrello) {
    // Route sheets to Trello (12/1/26): a new storm or check night ends the last one's sending. A shift of the last storm not on
    // Trello as it stands (not sent, failed, or changed since sent) is named first, with Send them (its window) or Start anyway.
    if (!skipTrello && (kind === 'start' || kind === 'startcheck') && typeof SnowTrelloUI !== 'undefined' && runsStorm(ctx)) {
      var lastSt = CrewShiftLog.stormState(ctx.S.storms);
      var rem = lastSt.storm_id ? SnowTrelloUI.reminderShift(sheetOpts(ctx.S, lastSt), ctx.S.trello, nowIso()) : null;
      if (rem) {
        ctx.$('dlgIn').innerHTML = '<h2>' + (kind === 'start' ? 'Start a new storm?' : 'Start a check night?') + '</h2>' +
          '<p id="tr_remind">' + ctx.esc(SnowTrelloUI.reminderText(rem)) + '</p>' +
          '<div class="row"><button id="tr_remsend" class="primary">Send them</button><button id="tr_remgo">Start anyway</button>' +
          '<button id="dlgClose">Cancel</button></div>';
        ctx.showDialog();
        ctx.$('tr_remsend').onclick = function () { SnowTrelloUI.open(ctx, rem.shift_id); };
        ctx.$('tr_remgo').onclick = function () { confirmStorm(ctx, kind, true); };
        return;
      }
    }
    // The words for each: start (a storm), startcheck, tostorm (Make it a storm), end (a storm or, with a check night open, the check night).
    var w;
    if (kind === 'start') w = ['Start a new storm?', 'Every walk goes back to not done. Nothing already logged is deleted.', 'Yes, start storm'];
    else if (kind === 'startcheck') w = ['Start a check night?', 'Crews mark Arrived and Left at each site. Nothing already logged is deleted.', 'Yes, start check night'];
    else if (kind === 'tostorm') w = ['Make this check night a storm?', "Every walk goes back to not done for the storm. It can't go back to a check night.", 'Yes, make it a storm'];
    else if (ctx.S && CrewShiftLog.stormState(ctx.S.storms).check) w = ['Close the check night?', 'The crew can no longer mark walks until it is reopened.', 'Yes, close check night'];
    else w = ['Close the storm?', 'The crew can no longer mark walks until it is reopened.', 'Yes, close storm'];
    ctx.$('dlgIn').innerHTML = '<h2>' + w[0] + '</h2><p>Are you sure?</p>' +
      '<p class="muted">' + w[1] + '</p>' +
      '<div class="row"><button id="sc_yes" class="primary">' + w[2] + '</button><button id="dlgClose">Cancel</button></div>';
    ctx.showDialog();
    // The buttons' kinds are the phone's; the request's are the server's: startcheck = start + check:true, tostorm = to_storm.
    ctx.$('sc_yes').onclick = function () {
      ctx.closeDialog();
      if (kind === 'startcheck') stormRun(ctx, 'start', { check: true });
      else if (kind === 'tostorm') stormRun(ctx, 'to_storm');
      else stormRun(ctx, kind);
    };
  }

  // Storm-tab clicks. Returns true when handled.
  function onClick(ev, ctx) {
    var t = ev.target, el, key;
    // The print screen's English | Español (any tab: Print map opens from Sites and Routes too).
    if ((el = t.closest('#printbar [data-printlang]'))) { setPrintLang(el.dataset.printlang); return true; }
    // The Snow map card opens and closes (Matt, 10/6/26); the map itself is kept.
    // Kept on this phone (12/10/26), so a reload opens it as it was left.
    if (ctx.S.tab === 'storm' && t.id === 'snowmaptoggle') { showMap = !mapOn(); keepMapChoice(showMap); ctxRef = ctx; draw(ctx); return true; }
    // A map that could not open: Try again is the only thing that asks again (12/10/26).
    if (ctx.S.tab === 'storm' && t.id === 'snowmapretry') { mapErr = null; ctxRef = ctx; draw(ctx); return true; }
    // The truck box is on the Storm tab (leads) and on Matt's Board.
    if ((ctx.S.tab === 'storm' || ctx.S.tab === 'board') && (el = t.closest('[data-settruck]'))) {
      ctxRef = ctx;
      saveTruck(ctx, el.dataset.settruck);
      return true;
    }
    // Back and Print on the print view work from any tab too (the trainers' Print training opens it from Crew -> Training).
    if (t.closest('#printBack')) { closePrint(); ctx.syncHistory(); return true; }
    // An iPhone's Home Screen app: the PDF to the Share screen, in this tap. Anywhere else tap() says no and the phone prints.
    if (t.closest('#printNow')) { if (!pdfView() || !pdfView().tap(document.getElementById('printview'))) window.print(); return true; }
    if (ctx.S.tab !== 'storm') return false;
    ctxRef = ctx;
    if (typeof SnowCrewAskUI !== 'undefined' && SnowCrewAskUI.onClick(ev, ctx, askHelp(ctx))) return true; // the reminder's window and its line
    // Route sheets to Trello (12/1/26): a Look at these line opens its route at its site; View and send, Send and a card pick are
    // trelloui's.
    if (runsStorm(ctx) && (el = t.closest('[data-trelloline]'))) { trelloLine(ctx, el.dataset.route, el.dataset.site); return true; }
    if (typeof SnowTrelloUI !== 'undefined' && SnowTrelloUI.onClick(ev, ctx, function () { draw(ctx); })) return true;
    if (t.closest('#heatChange')) { SnowHeatUI.open(ctx); return true; }
    if (t.closest('#outlookCheck')) { checkOutlook(ctx); return true; }
    if (materialsOn(ctx) && t.closest('#materials > summary')) { ev.preventDefault(); toggleMaterials(ctx); return true; }
    if (materialsOn(ctx) && t.closest('#matRetry')) { matAt = 0; countMaterials(ctx); draw(ctx); return true; }
    // Notify the crew (crew notifications): the button opens the dialog; Send and Cancel are the dialog's.
    if (t.closest('#notifyCrew')) { openNotify(ctx); return true; }
    if (t.id === 'nt_send') { sendNotify(ctx); return true; }
    if (t.id === 'nt_cancel') { ctx.closeDialog(); return true; }
    if (t.closest('#printSheets')) { openPrint(ctx); return true; }
    if (t.closest('#printRouteLists')) { openRouteLists(ctx); return true; }
    if (t.closest('#printCrewTimes')) { openClockNights(ctx); return true; }
    if ((el = t.closest('[data-clocknight]'))) { openClockNight(ctx, el.dataset.clocknight); return true; }
    if (t.closest('#retrySheets')) { retrySheets(ctx); return true; }
    if (runsStorm(ctx)) {
      if ((el = t.closest('[data-storm]'))) {
        if (stormBusy) return true;
        if (['start', 'startcheck', 'tostorm', 'end'].indexOf(el.dataset.storm) >= 0) confirmStorm(ctx, el.dataset.storm); else stormRun(ctx, el.dataset.storm);
        return true;
      }
      // An open route is a step on the phone's Back stack (app.js wantedSteps): Back
      // returns to the live view instead of leaving the app mid-storm.
      if ((el = t.closest('[data-openroute]'))) { openRoute = el.dataset.openroute; draw(ctx); ctx.syncHistory(); window.scrollTo(0, 0); return true; }
      if (t.closest('#liveBack')) { closeRoute(ctx); ctx.syncHistory(); return true; }
      if (t.closest('#handOffNow')) { if (!inflight[HANDOFF_KEY]) confirmHandoff(ctx); return true; }
    }
    // A leftover on the handoff card opens its site (everyone): a step on the Back stack, as a route is.
    if ((el = t.closest('[data-leftover]'))) { openSite = el.dataset.leftover; draw(ctx); ctx.syncHistory(); window.scrollTo(0, 0); return true; }
    if (t.closest('#siteBack')) { closeRoute(ctx); ctx.syncHistory(); return true; }
    if (t.closest('#otherRoutes')) { showOthers = !showOthers; draw(ctx); return true; }
    if (t.closest('#offBoard')) { showOffBoard = !showOffBoard; draw(ctx); return true; }
    if ((el = t.closest('[data-arrived]'))) { markSite(ctx, el.dataset.arrived, 'arrived', false); return true; }
    if ((el = t.closest('[data-left]'))) { markSite(ctx, el.dataset.left, 'left', false); return true; }
    if ((el = t.closest('[data-markundo]'))) {
      var mu = el.dataset.markundo, cut = mu.lastIndexOf(':');
      markSite(ctx, mu.slice(0, cut), mu.slice(cut + 1), true);
      return true;
    }
    if ((el = t.closest('[data-settimes]'))) { openSetTimes(ctx, el.dataset.settimes); return true; }
    if ((el = t.closest('[data-card]'))) { openCard(ctx, el.dataset.card); return true; }
    if ((el = t.closest('[data-btcopy]'))) { btCopy(ctx, el.dataset.btcopy); return true; }
    if (t.closest('#bt_posted')) { btPost(ctx, true); return true; }
    if (t.closest('#bt_unpost')) { btPost(ctx, false); return true; }
    if ((el = t.closest('[data-bt]'))) { openBt(ctx, el.dataset.bt); return true; }
    if ((el = t.closest('[data-walkmap]'))) { walkMapPressed(ctx, el); return true; }
    if ((el = t.closest('[data-walk]'))) {
      key = el.dataset.walk;
      if (el.dataset.state === 'problem') {
        noteOpen[key] = true;
        draw(ctx);
        var box = noteBox(key);
        if (box) box.focus();
      } else tap(ctx, key, el.dataset.state, '');
      return true;
    }
    if ((el = t.closest('[data-send]'))) {
      key = el.dataset.send;
      var n = noteBox(key), note = n ? n.value.trim() : String(drafts[key] || '').trim();
      if (note) tap(ctx, key, 'problem', note);
      return true;
    }
    if ((el = t.closest('[data-cancelnote]'))) { key = el.dataset.cancelnote; delete noteOpen[key]; delete drafts[key]; draw(ctx); return true; }
    if ((el = t.closest('[data-sitetap]'))) { sitePressed(ctx, el.dataset.sitetap, el.dataset.kind); return true; }
    if ((el = t.closest('[data-undobatch]'))) { undoBatchPressed(ctx, el.dataset.site, el.dataset.undobatch); return true; }
    if ((el = t.closest('[data-showwalks]'))) { var sw = el.dataset.showwalks; openWalks[sw] = !openWalks[sw]; draw(ctx); return true; }
    if ((el = t.closest('[data-again]'))) { confirmAgain(ctx, el.dataset.again); return true; }
    if ((el = t.closest('[data-depth]'))) { if (canRunNow(ctx)) confirmDepth(ctx, el.dataset.depth); return true; }
    if ((el = t.closest('[data-undo]'))) {
      var seq = Number(el.dataset.undo), row = ctx.S.log.filter(function (r) { return Number(r.seq) === seq; })[0];
      if (row) run(ctx, CrewShiftLog.walkKey(row.site_id, row.zone_id), { action: 'undoTap', payload: { seq: seq } });
      return true;
    }
    if ((el = t.closest('[data-retry]'))) {
      key = el.dataset.retry;
      if (failed[key]) run(ctx, key, failed[key].req);
      return true;
    }
    return false;
  }

  return { standing: standing, render: function (ctx) { ctxRef = ctx; draw(ctx); }, poll: poll, catchUp: catchUp, wake: wake, start: start, stop: stop, reset: reset, onClick: onClick, onKeydown: onKeydown,
    mapCard: mapCard,
    showPrintView: showPrintView,
    routeOpen: routeOpen, closeRoute: closeRoute,
    printOpen: printOpen, closePrint: closePrint, printLangBar: printLangBar, scopePages: scopePages, phoneLang: phoneLang, truckFor: truckFor, shownIds: shownIds, truckHtml: truckHtml, boardShift: boardShift, postShift: postShift, setPickedShift: setPickedShift,
    mergeRows: mergeRows, openSetShift: openSetShift, nowShift: dayShift, isLoaded: function () { return loaded; }, isUnreachable: function () { return unreachable && !loaded; },
    typedMarkHtml: typedMarkHtml, sideHtml: sideHtml,
    // What this phone holds, for tests: rows, cursor and last-seq per tab, and per snowfall point whether
    // its answer is in (busy false: the reply landed, and the redraw that follows it has run).
    state: function () {
      var S = (ctxRef && ctxRef.S) || readS, sf = {};
      Object.keys(snowfall).forEach(function (k) { var c = snowfall[k]; sf[k] = { busy: c.busy, periods: c.series ? c.series.length : null }; });
      return S ? { log: S.log, storms: S.storms, visits: S.visits, trucks: S.trucks, sheets: S.sheets, posts: S.posts, clock: S.clock, btposts: S.btposts || [], trello: S.trello || [], cursor: S.cursor, last: S.last, snowfall: sf, outlookAt: outlookAt } : null;
    } };
})();
if (typeof window !== 'undefined') window.SnowShiftUI = SnowShiftUI;
