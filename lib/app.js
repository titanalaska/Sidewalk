// Sidewalk snow app -- Foundation. Sign in, routes and sites for everyone;
// roster, sites and routes editors for Matt. Every screen is drawn from what
// the backend sent for THIS person's role: the page never hides private
// fields, because a crew member's phone never receives them.
(function () {
  'use strict';
  var F = window.CrewForms, API = window.SnowApi;
  var OPERATE = ['blower', 'sweepster', 'bobcat', 'snowrator', 'shovel'];
  var TRI = [['is_lead', 'Lead'], ['good_lead', 'Good lead'], ['can_drive', 'Can drive'], ['valid_id', 'Valid ID'],
    ['cold_rated', 'Cold-rated'], ['smokes', 'Smokes'], ['logs_own_work', 'Logs own work'], ['on_call', 'On call'],
    ['reliable_3am', 'Reliable at 3 AM']];
  // card: one's own roster card (the self view the server sends crew and leads; roster self-service, 10/6/26).
  // pendingName: the sign-in name shown while a card is being made or waits for Matt.
  // points: { site_id: [lng, lat] }, the slim sign-in's one point per site (outlines on demand,
  // 10/9/26); {} until bootstrap answers, and {} from a backend that ignores `slim`. zones carry
  // no ring after a slim reply: the outlines live in SnowOutlines (the kept copies), never here.
  var S = { me: null, sites: [], heatSeq: 0, routes: [], crew: [], zones: [], points: {}, moves: [], callouts: [], gear: [], post: null, tab: 'routes', profiles: null, card: null, pendingName: '',
    // The Sites tab's search and customer button (Matt, 11/15/26): memory only, never localStorage; let go at sign-out.
    siteFilter: { q: '', customer: null, off: false },
    rosterFilter: { q: '' },
    // The shift log (lib/shiftlogui.js): rows by tab, how many the server has handed over, and the seq of the last one.
    // Trucks (everyone) and Sheets (Matt's phone only) are two more tabs of the same log. Posts (Matt's
    // phone only, slimmed, for the route sheets) ride the same cursor but carry no seq, so no `last`.
    // clock (times, 11/11/26): the Clock rows this person may see (Matt's phone all of them, a crew phone its own). Its `last` is
    // not the seq of a row held but the tab's newest seq, which the server sends as tail.clock (R12).
    log: [], storms: [], visits: [], trucks: [], sheets: [], posts: [], clock: [], btposts: [], trello: [], titan: null,
    cursor: { log: 0, storms: 0, visits: 0, trucks: 0, sheets: 0, posts: 0, clock: 0, btposts: 0, trello: 0 }, last: { log: null, storms: null, visits: null, trucks: null, sheets: null, clock: null, btposts: null, trello: null } };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // noEs: the label is a name (a person's, a route's, a sign-in's), shown as typed on a Spanish phone (Spanish everywhere, 11/25/26).
  function option(v, label, sel, noEs) { return '<option value="' + esc(v) + '"' + (sel ? ' selected' : '') + (noEs ? ' data-no-es' : '') + '>' + esc(label) + '</option>'; }
  // Where a person is tonight, the route's name as typed: "Unplaced", or the route's name (data-no-es) and " · lead".
  function placeHtml(b, rb, id) {
    var at = CrewBoard.whereIs(b, id);
    if (!at) return esc(SnowPairing.placementLabel(b, rb, id));
    var r = (rb || {})[at.route];
    return '<span data-no-es>' + esc(r ? r.name : at.route) + '</span>' + (at.role === 'lead' ? ' · lead' : '');
  }
  function isAdmin() { return S.me && S.me.role === 'admin'; }
  // Who runs the storm (Matt, 11/25/26): Matt or a card marked Dispatcher, both signed in as admin; the server refuses
  // anyone else (auth.js DISPATCH). The storm controls and the live view; a posted lead keeps their trucks and site
  // buttons, which shiftlogui.js gates itself (canSetTruck, canRunNow).
  function canRunStorm() { return !!isAdmin(); }
  // Short site codes ("PH", "PG") are unreadable on their own (Matt, 10/4/26): lists show
  // the address beside the code. The name stays the code the crew know.
  function addrTag(s) { return s && s.address ? ' <span class="muted site-addr" data-no-es>' + esc(s.address) + '</span>' : ''; }
  function byName(a, b) { return String(a.name).localeCompare(String(b.name)); }
  function site(id) { return S.sites.filter(function (s) { return s.id === id; })[0]; }
  function initials(n) { return String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(function (s) { return s[0].toUpperCase(); }).join(''); }
  function avatar(w) {
    return w && w.photo_thumb && /^data:image\//.test(w.photo_thumb) ? '<img class="av" alt="" src="' + esc(w.photo_thumb) + '">' : '<span class="av">' + esc(initials(w && w.name)) + '</span>';
  }
  function showDialog() { if (!$('dlg').open) { $('dlg').showModal(); syncHistory(); } }
  function closeDialog() { if ($('dlg').open) $('dlg').close(); }
  // Share (Matt, 10/5/26): the phone's share sheet, else the clipboard, else the
  // link on screen to copy by hand. Always the fixed address (lib/share.js).
  async function shareApp() {
    var how = await SnowShare.share(navigator);
    if (how === 'copied') toast('Link copied. Paste it in a text.');
    if (how !== 'show') return;
    $('dlgIn').innerHTML = '<h2>Share Shovel Command</h2><p class="muted">Copy this and text it:</p>' +
      '<textarea id="sharetext" rows="5" readonly>' + esc(SnowShare.message() + ' ' + SnowShare.APP_URL) + '</textarea>' +
      '<div class="row"><button id="dlgClose">Close</button></div>';
    showDialog();
    $('sharetext').select();
  }

  // ---------- the phone's Back button ----------
  // One page, so Back used to leave the app (Matt, 10/1/26). The browser's
  // history now mirrors what is open, as a stack: a route opened on the Storm
  // tab, then a map, then a zone being drawn, then a box. Back pops one step
  // and closes whatever sat above it.
  // history.go() answers later (popstate), so our own pops are counted and the
  // stack is re-matched once they land: a drawing started in the meantime is
  // pushed back on, never cancelled by a stale pop.
  var popping = 0, handlingBack = false;
  // The route editor's Add sites view (Matt, 11/15/26) is a step of its own ABOVE the dialog: Back leaves it for the route view and keeps the
  // dialog open. pickOpen marks it; pickLeave is the editor's own way back to the route view (the editor holds the typed name, the order and
  // the ticks). The dialog closing lets go of both.
  var pickOpen = false, pickLeave = null;
  function wantedSteps() {
    var w = [];
    // A route opened from the live view sits under anything opened from it (a site
    // map), so it is the lower step: Back leaves the map first, then the route.
    if (S.tab === 'storm' && SnowShiftUI.routeOpen()) w.push('route');
    // The print view sits over the live view (Print sheets): Back closes it.
    if ((S.tab === 'storm' || S.tab === 'training') && SnowShiftUI.printOpen()) w.push('print');   // the trainers' Print training (Task 11) opens it from the Training tab
    // A quiz open on the Training screen (Task 9): Back leaves it for the list.
    if (S.tab === 'training' && SnowTrainingUI.quizOpen()) w.push('quiz');
    if (S.mapSite) w.push('map');
    // Print map (11/18/26) sits over the map, Print maps over the Routes tab: Back closes it and leaves what was under it.
    if (mapPrintOpen()) w.push('mapprint');
    if (window.SnowMapEdit && window.SnowMapEdit.drawing()) w.push('draw');
    // Back mid-import closed the map and silently stopped the saves (10/4/26). This
    // step is never cancelled below: syncHistory pushes it straight back on.
    if (window.SnowMapEdit && window.SnowMapEdit.importing()) w.push('import');
    if ($('dlg').open) { w.push('dlg'); if (pickOpen) w.push('pick'); }
    // The TV view (Task 7) is the top step and has no tab condition: it can open on the sign-in screen. Back closes it.
    if (window.SnowTrainPresent && SnowTrainPresent.isOpen()) w.push('present');
    return w;
  }
  function historySteps() { return (history.state && history.state.snow) || []; }
  function syncHistory() {
    if (popping || handlingBack) return;
    var want = wantedSteps(), have = historySteps(), same = 0;
    while (same < want.length && same < have.length && want[same] === have[same]) same++;
    if (same < have.length) { popping++; history.go(same - have.length); return; }
    for (var i = same; i < want.length; i++) history.pushState({ snow: want.slice(0, i + 1) }, '');
  }
  window.addEventListener('popstate', function () {
    if (popping) { popping--; syncHistory(); landAgain(); return; }
    var have = historySteps();
    handlingBack = true; // half-closed screens must not re-push steps mid-way
    try {
      if ($('dlg').open && have.indexOf('dlg') === -1) closeDialog();
      // Back from the Add sites view lands on the route view: the dialog stays open and the editor keeps what was typed.
      if ($('dlg').open && pickOpen && have.indexOf('pick') === -1) pickLeave();
      // Mid-import, Back only explains: the map (under it) stays open.
      if (window.SnowMapEdit && window.SnowMapEdit.importing() && have.indexOf('import') === -1) { window.SnowMapEdit.refuse(); handlingBack = false; syncHistory(); return; }
      if (window.SnowMapEdit && window.SnowMapEdit.drawing() && have.indexOf('draw') === -1) window.SnowMapEdit.cancelDraw();
      if (SnowShiftUI.printOpen() && have.indexOf('print') === -1) SnowShiftUI.closePrint();
      if (mapPrintOpen() && have.indexOf('mapprint') === -1) closeMapPrint();
      if (SnowShiftUI.routeOpen() && have.indexOf('route') === -1) SnowShiftUI.closeRoute(boardCtx());
      if (SnowTrainingUI.quizOpen() && have.indexOf('quiz') === -1) SnowTrainingUI.closeQuiz(trainingCtx());
      if (window.SnowTrainPresent && SnowTrainPresent.isOpen() && have.indexOf('present') === -1) SnowTrainPresent.close();
      if (S.mapSite && have.indexOf('map') === -1) { render(); backToWalk(); }
    } finally { handlingBack = false; }
    syncHistory();
    landAgain(); // walk on the map: after the browser's own scroll for this step
  });
  $('dlg').addEventListener('close', function () { pickOpen = false; pickLeave = null; if (hubKeyShown) { hubKeyShown = false; $('dlgIn').innerHTML = ''; } syncHistory(); });
  // names: the names this toast carries (a person's, a route's), drawn in spans of their own under data-no-es so the Spanish
  // pass translates the words around them and never a name (Spanish everywhere, 11/25/26). Plain text either way.
  function toast(msg, names) { var t = $('toast'); holdNames(t, msg, names); t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(function () { t.style.display = 'none'; }, 5000); }
  function holdNames(el, msg, names) {
    var list = (names || []).filter(function (n) { return typeof n === 'string' && n !== ''; }).sort(function (a, b) { return b.length - a.length; });
    el.textContent = '';
    if (!list.length) { el.textContent = msg; return; }
    var re = new RegExp(list.map(function (n) { return n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|'), 'g'), last = 0, m;
    while ((m = re.exec(msg))) {
      if (m.index > last) el.appendChild(document.createTextNode(msg.slice(last, m.index)));
      var s = document.createElement('span'); s.setAttribute('data-no-es', ''); s.textContent = m[0]; el.appendChild(s);
      last = m.index + m[0].length;
    }
    if (last < msg.length) el.appendChild(document.createTextNode(msg.slice(last)));
  }
  function chrome(signedIn) {
    $('tabs').hidden = !signedIn; $('signout').hidden = !signedIn;
    // The Crew tab's switch (bottom tabs, 11/25/26) leaves with the tabs: the sign-in and waiting screens draw #main without render().
    // No box at all: an index.html from before the switch, beside this app.js. Never let that stop a screen from drawing.
    if (!signedIn && $('crewsw')) { $('crewsw').hidden = true; $('crewsw').innerHTML = ''; }
    // the name as typed (data-no-es); the role tag translates (final review I1)
    $('who').innerHTML = signedIn && S.me ? '<span data-no-es>' + esc(S.me.name) + '</span>' + (isAdmin() ? ' · admin' : S.me.role === 'lead' ? ' · lead' : '') : '';
    picBar(signedIn);
  }
  // Crew pictures (Matt, 11/24/26): the bar under the header, on every tab, while one's own card has no picture. It blocks nothing.
  // Drawn with every chrome() and again the moment Your card is saved (lib/rosterui.js), so a picture takes it away with no reload.
  function picBar(signedIn) {
    $('picwarn').hidden = !(signedIn !== false && SnowRosterUI.needsPicture(S.me, S.card));
  }

  // Snow alerts (lib/push.js): what the server says about this person's phones, then what this phone can do.
  // Never blocks the render and never lets a rejection surface.
  // The state this phone already had carries over (only the first bootstrap of a page load starts at
  // 'unsupported'). When the refresh settles on a DIFFERENT state the app renders once more; the same state
  // draws nothing extra. A refresh that settles after a newer bootstrap replaced S.push is ignored (the
  // check is that S.push is still the object it started with; push.js also drops a stale answer).
  function takePush(r) {
    var mine = S.push = { key: r.push_key || null, ids: Array.isArray(r.push_ids) ? r.push_ids : [], state: S.push ? S.push.state : 'unsupported' };
    // The dispatcher's side (admins only; a crew sign-in carries neither): the dialog's two numbers and the newest send.
    // Last alert: the later of the one on screen and the reply's (a bootstrap that left before a send can land after it).
    S.pushCount = r.push_count || null;
    S.lastNotice = window.SnowPush && window.SnowPush.words ? window.SnowPush.words.newer(S.lastNotice, r.last_notice || null) : (r.last_notice || null);
    var before = mine.state;
    if (!window.SnowPush) return;
    try {
      window.SnowPush.refresh(S).then(function () {
        if (S.push === mine && S.me && mine.state !== before) pushRedraw();
      }, function () {});
    } catch (e) { /* nothing to do */ }
  }
  // Every place that shows this phone's alerts: the screen on display (Tonight's card) and, when Your card is open over it,
  // that dialog's row. render() never touches the dialog, so the row is drawn on its own.
  function pushRedraw() {
    if (S.me) render();
    var w = $('pushwrap');
    if (w && window.SnowPush) w.innerHTML = window.SnowPush.rowHtml(pushCtx());
  }
  // What lib/push.js may use of this file: the buttons on the card and the row (data-push) go to SnowPush.onClick with it.
  function pushCtx() { return { S: S, esc: esc, call: API.call, toast: toast, render: pushRedraw }; }
  // Signing out turns this phone's alerts off (the spec: a borrowed phone does not keep getting them). The phone unsubscribes
  // first, whatever the signal; dropPush then goes out with the token being signed out (API.callAs takes it before it is
  // cleared). Nothing waits on it: sign-out is never held up by a server that cannot be reached. S.push starts again empty,
  // so the next person's screens never show this one's alerts.
  function pushOffAtSignOut() {
    var p = S.push;
    S.push = null; S.pushCount = null; S.lastNotice = null;
    if (!window.SnowPush || !p) return;
    try { window.SnowPush.turnOff({ S: { push: p }, call: API.callAs() }).then(function () {}, function () {}); } catch (e) { /* signs out anyway */ }
  }

  // Sign out (the header's button, and the class TV at End class): this phone's alerts off, the kept copies wiped, the sign-in screen.
  // The class TV's mark goes with it (class mode, Task 5): the next sign-in on this device is a normal one.
  function signOutNow() {
    pushOffAtSignOut(); closeMap(); setEditingPref(false); API.signOut(); Kept.forget(); SnowCrewCardsUI.forget(); SnowTrainingUI.forget(); SnowBoardUI.forgetHours(); /* the read copy only: the answer outbox stays for its owner (R29) */ SnowEsTyped.forget(); S.profiles = null; S.hubKeys = undefined; S.hubAt = 0; S.siteFilter = { q: '', customer: null, off: false }; S.rosterFilter = { q: '' };
    if (window.SnowTrainPresent) { SnowTrainPresent.tvClear(); SnowTrainPresent.closeSignedIn(); }
    showSignIn();
  }
  // The class TV (class mode, Task 5, 12/17/26): this device was marked "This is the TV" when it opened a class (localStorage
  // snow-class-tv = the class id). Signed in as Matt or a dispatcher, it shows only that class (lib/trainpresent.js hides the rest) and
  // reads it at once; when the class is ended or gone it signs out. Anyone else signed in here: the mark is dropped.
  function classTvOpts() {
    return { signedIn: true, call: API.call, read: API.read, sync: syncHistory, tvEnded: signOutNow, signedOut: function (why) { showSignIn(why); } };
  }

  // ---------- load ----------
  async function load(fresh) {   // fresh: just signed in from the PIN screen (doSignIn)
    $('main').innerHTML = '<p class="muted">Loading…</p>';
    if (!API.hasToken()) return showSignIn();
    // slim: the zones without their outlines, and one point per site (outlines on demand, 10/9/26:
    // the outlines were 225 KB of a 341 KB sign-in). A backend that ignores it answers as before.
    // A READ: tried once more by itself when Google drops it (10/22/26), and a failure never says "Not saved".
    var r = await API.read('bootstrap', { slim: true });
    $('verwarn').hidden = !r.versionMismatch || r.code === 'network';
    if (r.ok) { S.me = r.me; S.admin_name = r.admin_name || ''; S.sites = r.sites; S.routes = r.routes; S.crew = r.crew; S.zones = r.zones || []; S.points = r.points || {};
      takePush(r);
      S.moves = r.moves || []; S.callouts = r.callouts || []; S.gear = r.gear || []; S.post = r.post || null; S.card = r.card || null;
      var tvClass = window.SnowTrainPresent ? SnowTrainPresent.tvKey() : null;
      if (tvClass && !isAdmin()) { SnowTrainPresent.tvClear(); tvClass = null; }
      // R8 (fix round 1): someone who just typed a PIN on a device still marked as a class TV is not signed out by a class that has
      // ended: one read, and an ended or replaced class only drops the mark. No signal: the TV opens as before and its own read decides.
      if (tvClass && fresh === true) {
        var gc = await API.read('getClass', {});
        if (gc && gc.ok === true && Object.prototype.hasOwnProperty.call(gc, 'class') && !(gc.class && gc.class.class_id === tvClass)) { SnowTrainPresent.tvClear(); tvClass = null; }
      }
      if (tvClass) { S.tab = 'training'; S.tabChosen = true; }   // under the class screen: the Training screen (its own polls pause while Present is up)
      render();
      if (tvClass) SnowTrainPresent.openTv(classTvOpts(), tvClass);
      if (S.tab === 'tonight') SnowShiftUI.catchUp(boardCtx()); // the shift card needs the Clock rows (times, 11/11/26)
      refreshWaiting(); // Matt's Roster count, from the first screen on
      SnowEsTyped.prefetch(S); // a Spanish phone asks for its own route's typed lines first, then the rest (Spanish everywhere, Ship 2)
      return; }
    if (r.code === 'signin') return showSignIn(r.reason);
    if (r.code === 'not_on_roster') return showNotOnRoster(r.name);
    if (r.code === 'pending_card') return showPending(r.name, r.card);
    chrome(false);
    $('main').innerHTML = '<section class="card"><h2>Couldn\'t reach the server</h2><p class="muted">' + esc(r.reason) +
      '</p><button id="retry" class="primary">Try again</button></section>';
  }

  // ---------- sign in ----------
  async function showSignIn(why) {
    sessionSeq++; // a getZones reply or a zone save still on its way writes no outline after this
    S.me = null; chrome(false);
    delete document.body.dataset.tab; // no tab is up: the wide Storm layout goes with it
    SnowShiftUI.reset(S); // stops the Storm tab's polling and forgets the last person's rows
    SnowHeatUI.reset(); // the heat switch's box goes, and a save still out writes nothing
    SnowTrainingUI.leave(); // a quiz open on the Training screen stops; its answers wait in the outbox
    if (window.SnowTrainPresent) SnowTrainPresent.closeSignedIn(); // I4: a signed-in trainer's Present does not outlive the session (the TV picker from this screen stays)
    syncHistory(); // and drops a route's Back step
    $('main').innerHTML = '<section class="card" id="signin"><h2>Sign in</h2>' +
      '<p class="muted">Pick your name, then your PIN. If you use Titan Inventory, it\'s the same PIN.</p>' +
      '<label>Your name</label><select id="si_who"><option value="">Loading names…</option></select>' +
      '<label id="si_pinlabel">PIN</label><input id="si_pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off">' +
      '<div id="si_err" class="err">' + (why ? esc(why) : '') + '</div>' +
      '<div class="row"><button id="si_go" class="primary">Sign in</button></div>' +
      // A new person who has never used Titan Inventory is not on the list (Matt, 10/20/26): they type their name.
      '<p class="muted" style="margin-top:16px">Not on the list?</p><div class="row" style="margin-top:4px"><button id="si_req">Type your name</button></div>' +
      // The trainer's TV view, signed out (Task 7): quiz order only, no request, no token.
      '<div class="row" style="margin-top:16px"><button id="si_tv">Training on the TV</button></div></section>';
    var list = await askProfiles();
    if (!$('si_who')) return;
    if (!list) { $('si_who').innerHTML = option('', 'Couldn\'t load names', true); $('si_err').textContent = "Couldn't reach the server. Try again."; return; }
    S.profiles = list;
    $('si_who').innerHTML = option('', 'Choose your name', true) + list.map(function (p) {
      return option(p.id, p.name + (p.status === 'pending' ? ' (waiting for approval)' : ''), false);
    }).join('');
    $('si_who').onchange = function () {
      var p = profileById(this.value);
      $('si_pinlabel').textContent = p && p.status === 'approved' && p.hasPin === false ? 'First time: Choose a 4-digit PIN' : 'PIN';
    };
  }
  function profileById(id) { return (S.profiles || []).filter(function (p) { return String(p.id) === String(id); })[0]; }

  async function doSignIn() {
    var id = $('si_who').value, pin = $('si_pin').value.trim(), p = profileById(id);
    if (!id) { $('si_err').textContent = 'Choose your name.'; return; }
    // Pending: say so without spending one of Inventory's six PIN tries.
    if (p && p.status === 'pending') { $('si_err').textContent = 'Your access is still waiting for Matt to approve it.'; return; }
    if (!/^\d{4}$/.test(pin)) { $('si_err').textContent = 'PIN is 4 digits.'; return; }
    $('si_go').disabled = true;
    var r = await API.signIn(id, pin, !!(p && p.hasPin === false));
    if ($('si_go')) $('si_go').disabled = false;
    if (!r.ok) { $('si_err').textContent = r.reason; return; }
    load(true);
  }

  // A new person types their name (Matt, 10/20/26). This is Inventory's own requestProfile, the way its new hires
  // ask: one pending row, and the person's Roster count on Matt's phone, where he taps Approve. The snow backend is
  // not asked. First AND last name (Matt): two Joses must be two names on his Roster. The keyboard's extra spaces
  // are not the name. A name already on the list (Inventory refuses those, ignoring case) is caught here first.
  function showRequest() {
    $('main').innerHTML = '<section class="card" id="request"><h2>Type your name</h2>' +
      '<p class="muted">Type your first and last name and choose a 4-digit PIN. Matt approves it here in Shovel Command. Then sign in with your name and this PIN.</p>' +
      '<label for="rq_name">Your first and last name</label><input id="rq_name" autocomplete="name" autocapitalize="words">' +
      '<label for="rq_pos">Position</label><input id="rq_pos" placeholder="Sidewalk crew">' +
      '<label for="rq_pin">Choose a 4-digit PIN</label><input id="rq_pin" type="password" inputmode="numeric" maxlength="4">' +
      '<div id="rq_err" class="err"></div><div class="row"><button id="rq_go" class="primary">Send request</button><button id="rq_back">Back</button></div></section>';
  }
  function cleanName(v) { return String(v || '').replace(/\s+/g, ' ').trim(); }
  // Two words or more, each with a letter in it: "Rosa M." is a name, "Rosa" and "Rosa 2" are not.
  function firstAndLast(name) {
    var words = name.split(' ');
    return words.length >= 2 && words.every(function (w) { return /\p{L}/u.test(w); });
  }
  function onTheList(name) {
    var key = name.toLowerCase();
    return (S.profiles || []).some(function (p) { return cleanName(p.name).toLowerCase() === key; });
  }
  async function doRequest() {
    var name = cleanName($('rq_name').value), pos = $('rq_pos').value.trim() || 'Sidewalk crew', pin = $('rq_pin').value.trim();
    if (!name) { $('rq_err').textContent = 'Name is required.'; return; }
    if (!firstAndLast(name)) { $('rq_err').textContent = 'Type your first and last name.'; return; }
    if (onTheList(name)) { $('rq_err').textContent = API.ON_THE_LIST; return; }
    if (!/^\d{4}$/.test(pin)) { $('rq_err').textContent = 'PIN is 4 digits.'; return; }
    $('rq_go').disabled = true; // one tap, one request
    var r = await API.requestAccess(name, pos, pin);
    if (!$('rq_go')) return; // they went Back meanwhile
    $('rq_go').disabled = false;
    if (!r.ok) { $('rq_err').textContent = r.reason; return; }
    $('main').innerHTML = '<section class="card" id="reqsent"><h2>Request sent</h2><p class="muted">Matt approves it in Shovel Command. Then come back, pick your name and sign in with your PIN.</p><button id="rq_back">Back to sign in</button></section>';
  }

  // Approved in Inventory, not on the roster yet: fill out your own card (roster self-service, 10/6/26).
  function showNotOnRoster(name) {
    S.me = null; chrome(false); $('signout').hidden = false;
    S.pendingName = name || '';
    SnowRosterUI.notOnRosterScreen(rosterCtx(), name);
  }
  // The card is in, waiting for Matt's Add to crew: show it, let them fix it.
  function showPending(name, card) {
    S.me = null; chrome(false); $('signout').hidden = false;
    S.pendingName = name || '';
    SnowRosterUI.pendingScreen(rosterCtx(), card || { name: name });
  }
  // What the roster screens (lib/rosterui.js) may use of this file. saveRecord goes through
  // the one write path: a refusal lands in a toast (no form is open), a success re-renders.
  var toastErr = { set textContent(v) { if (v) toast(v); } };
  function rosterCtx() {
    return { S: S, $: $, esc: esc, call: API.call, toast: toast, render: render, avatar: avatar, showDialog: showDialog, closeDialog: closeDialog, picBar: picBar,
      pushRow: function () { return window.SnowPush ? window.SnowPush.rowHtml(pushCtx()) : ''; },
      signedOut: function (why) { showSignIn(why); }, load: load, profiles: askProfiles, approve: API.approveProfile, reject: API.rejectProfile,
      saveRecord: function (action, rec, list, done) { return write(action, { record: rec }, list, toastErr, done); } };
  }

  // ---------- signed-in screens ----------
  // Bottom tabs (Matt, 11/25/26: "combining log and board and roster and crew together"): Matt and the dispatcher get four
  // tabs. Seven had left 46 px each at 320 px, and "Roster 2" read "Rost…": the waiting count could not be seen.
  // A bar button's data-tab is the screen it OPENS, so the admins' Crew carries 'board': Crew opens on the Board every time
  // (Matt: "Board every time"). The switch on top of it reaches the other three. S.tab still names the screen on display, so
  // every "is this the Board?" check in boardui / shiftlogui / rosterui / crewcardsui works as before.
  var ADMIN_TABS = [['storm', 'Storm'], ['routes', 'Routes'], ['sites', 'Sites'], ['board', 'Crew']];
  var CREW_SCREENS = [['board', 'Board'], ['roster', 'Roster'], ['crew', 'Cards'], ['log', 'Log'], ['training', 'Training'], ['hours', 'Hours']];
  // Hours (crew hours, 12/8/26) is admins only, like the rest of the switch; crew and leads never see it.
  // Crew and leads: the cards and their own training (Task 9, 12/9/26). Their bar button is Crew itself (data-tab="crew"), the switch sits under it.
  var CREW_OWN = [['crew', 'Cards'], ['training', 'Training']];
  function crewScreens() { return isAdmin() ? CREW_SCREENS : CREW_OWN; }
  // One of the screens under the Crew tab: the admins' five, or the crew's two.
  function inCrewTab(tab) { return !!S.me && crewScreens().some(function (c) { return c[0] === tab; }); }
  function render() {
    closeMap();
    chrome(true);
    // Crew land on Tonight: on a storm night, their route is the first thing they need.
    var tabs = isAdmin() ? ADMIN_TABS : [['storm', 'Storm'], ['tonight', 'Tonight'], ['routes', 'Routes'], ['sites', 'Sites'], ['crew', 'Crew']];
    if (!S.tabChosen && !isAdmin()) S.tab = 'tonight';
    if (!tabs.some(function (t) { return t[0] === S.tab; }) && !inCrewTab(S.tab)) S.tab = tabs[0][0];
    // The count follows its word with no space: es.js matches the exact text node "Crew" (-> Cuadrilla).
    $('tabs').innerHTML = tabs.map(function (t) {
      var on = S.tab === t[0] || (t[0] === (isAdmin() ? 'board' : 'crew') && inCrewTab(S.tab));
      return '<button data-tab="' + t[0] + '"' + (on ? ' aria-current="page"' : '') + '>' + t[1] + (t[0] === 'board' ? countBadge() : '') + '</button>';
    }).join('');
    drawSwitch();
    if (S.tab === 'routes') renderRoutes(); else if (S.tab === 'sites') renderSites();
    else if (S.tab === 'storm') SnowShiftUI.render(boardCtx());
    else if (S.tab === 'board') SnowBoardUI.renderBoard(boardCtx());
    else if (S.tab === 'tonight') SnowBoardUI.renderTonight(boardCtx());
    else if (S.tab === 'crew') SnowCrewCardsUI.render(crewCardsCtx());
    else if (S.tab === 'training') SnowTrainingUI.render(trainingCtx());
    else if (S.tab === 'log') SnowBoardUI.renderLog(boardCtx());
    else if (S.tab === 'hours') renderHours();
    else renderRoster();
    if (S.tab !== 'training') SnowTrainingUI.leave(); // a quiz open on the Training screen closes with the tab; its answers wait in the outbox
    if (S.tab !== 'hours') hoursView = 'this';   // the page opens on this week every time it is opened
    // The page knows which tab is up (live window, 10/6/26): app.css opens the Storm tab out to a wide screen.
    document.body.dataset.tab = S.tab;
    // The Storm tab polls while it is on screen, and only then.
    if (S.tab === 'storm') SnowShiftUI.start(boardCtx()); else SnowShiftUI.stop();
  }

  // What the Crew tab (lib/crewcardsui.js) may use of this file. sessionSeq is a function: its value moves at every sign-in screen.
  function crewCardsCtx() {
    return { S: S, $: $, esc: esc, avatar: avatar, call: API.call, sessionSeq: function () { return sessionSeq; }, signedOut: function (why) { showSignIn(why); },
      shareCard: function (card, copy) { SnowCrewCardsUI.shareMine(card, copy, initials, toast); },
      initials: initials,
      // Edit your card. Crew and leads: the self form. An admin with a crew id (the dispatcher): the server has no self-service card for an admin
      // (bootstrap sends none, saveMyCard refuses), so it is Matt's roster editor on their OWN card, as the Roster tab opens it.
      openSelfForm: function (done) {
        if (isAdmin() && S.me && S.me.crew_id && worker(S.me.crew_id)) { editWorker(S.me.crew_id); return; }
        SnowRosterUI.selfForm(rosterCtx(), S.card || { name: S.me && S.me.name }, 'dlg', function (r) {
          if (r) {
            S.card = r.card;
            // Faces and phones on the Crew tab come from S.crew (filled at sign-in): the saved picture and phone go in there too.
            var me = r.card && S.me && S.crew.filter(function (w) { return w.id === S.me.crew_id; })[0];
            if (me) { me.photo_thumb = r.card.photo_thumb || null; if (r.card.phone !== undefined) me.phone = r.card.phone; }
            picBar();
          }
          if (done) done();
        });
      } };
  }

  // What the Training screen (lib/trainingui.js) may use of this file. sessionSeq is a function: its value moves at every sign-in screen.
  function trainingCtx() {
    return { S: S, $: $, esc: esc, call: API.call, read: API.read, toast: toast, render: render, syncHistory: syncHistory, showDialog: showDialog, closeDialog: closeDialog,
      openWorker: openWorker, showPrintView: SnowShiftUI.showPrintView, sessionSeq: function () { return sessionSeq; }, signedOut: function (why) { showSignIn(why); },
      tvEnded: signOutNow };   // class mode: the class TV signs itself out when its class ends
  }

  // What the pairings screens (lib/boardui.js) may use of this file.
  function boardCtx() {
    return { S: S, $: $, esc: esc, call: API.call, read: API.read, sessionSeq: function () { return sessionSeq; }, toast: toast, render: render, avatar: avatar, openWorker: openWorker, canRun: canRunStorm(),
      showDialog: showDialog, closeDialog: closeDialog, syncHistory: syncHistory, markMap: markMap, heatChanged: heatChanged, openWalkMap: openWalkMap, signedOut: function (why) { showSignIn(why); },
      // A storm control refused as forbidden re-reads the sign-in (a Dispatcher mark taken back, 11/27/26).
      refresh: refresh,
      // A scroll that must outlast a history step's landing (a Trello line closing its dialog: the browser puts back the old scroll).
      landAt: landAt };
  }

  // Heat off (12/23/26): a poll or the switch changed a site's heat, so an open site map is handed its zones again (new colours,
  // and an open card's heading). Never while Matt's editor is open: it draws the zones as they are stored. On the Sites tab
  // only the Heated walks button is redrawn (the search box keeps what is being typed); the Storm tab redraws itself.
  function heatChanged() {
    var m = window.SnowMapView;
    if (S.mapSite) { if (m && !editing) window.SnowMap.setZones(m, drawnZones()); return; }
    if (S.tab === 'sites' && $('heatrow')) $('heatrow').innerHTML = SnowHeatUI.buttonHtml(boardCtx());
  }

  // A site map opened from the Storm tab shows each walk's state (a tick for done,
  // a bang for a problem; a done zone fades) and its zone card's buttons show the
  // newest tap. Called when the map opens and on every redraw of the Storm tab
  // (a poll, a tap's reply), so a tap by someone else lands on a map already on
  // screen. Maps opened from the other tabs carry no marks.
  function markMap() {
    var m = window.SnowMapView;
    if (!m || !S.mapSite || S.tab !== 'storm') return;
    window.SnowMap.setStates(m, drawnZones(), CrewShiftLog.walkStates(S.log, CrewShiftLog.stormState(S.storms).storm_id)); // the zones the map draws: they carry the rings
  }

  // The crew's copy changes only when Matt posts: fetch it when Tonight opens.
  // Tonight is fetched on the tab, on Refresh, and whenever the app comes back
  // on screen (Android keeps it in memory for hours). Always re-rendered: a
  // post can go stale at 9 AM without a new one arriving.
  async function refreshPost(byHand) {
    var r = await API.call('getPost');
    if (r.ok) S.post = r.post;
    else if (byHand) toast('Could not check for a new post: ' + (r.reason || 'no signal'));
    if (S.tab === 'tonight' && S.me) render();
  }
  // ---------- who is waiting (Matt, 10/19/26: "when I have new people signing in, will I get a notification?") ----------
  // Matt's Roster tab carries a count of the people waiting on him (SnowRosterUI.waitingCount: requests from the
  // sign-in screen plus cards not added yet; no count at all when nobody waits). Both lists are read again while the
  // app is open: after sign-in, every 5 minutes it is on screen, and whenever it comes back on screen. Only the
  // newest ask for the sign-in names keeps its reply: Approve and Reject ask again, and an older reply would bring
  // back a request just decided. A record only JOINS S.crew from here (one this phone has not seen: a card filled out
  // meanwhile): every other change to the roster comes back in its own save's reply, which a check that left before
  // the save must not undo.
  var WAIT_EVERY = 5 * 60 * 1000, waitBusy = false, profileAsks = 0;
  function askProfiles() { profileAsks++; return API.profiles(); }
  // The count rides on Crew in the bar and on Roster in the switch (bottom tabs, 11/25/26). No badge at all, never a 0.
  function countBadge() {
    var n = SnowRosterUI.waitingCount(S);
    return n ? '<span class="tabcount">' + n + '</span>' : '';
  }
  // The switch under the admins' Crew tab: drawn only on its four screens, emptied everywhere else.
  function drawSwitch() {
    var box = $('crewsw'), on = inCrewTab(S.tab);
    if (!box) return; // an old index.html: no switch, but render() must still draw the screen (it would hang on "Loading…")
    box.hidden = !on;
    box.innerHTML = on ? crewScreens().map(function (c) {
      return '<button data-tab="' + c[0] + '"' + (S.tab === c[0] ? ' aria-current="page"' : '') + '>' + c[1] + (c[0] === 'roster' ? countBadge() : '') + '</button>';
    }).join('') : '';
  }
  // ---------- Hours (crew hours, 12/8/26): Matt's and the dispatcher's page under Crew ----------
  // One read, getWeekHours, asked fresh on every open and every Refresh; nothing is kept (no localStorage, no Cache API, not even in S):
  // the page's only memory is which week it shows, and it forgets that when another screen draws. The words are lib/hoursui.js's.
  // hoursView is 'this' (this week, no `week` asked), 'back' (the Sunday in hoursWeek, any number of weeks back) or 'season'.
  var hoursView = 'this', hoursWeek = '', hoursAsk = 0;
  function weekBefore(sunday) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(sunday || ''));
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] - 7)).toISOString().slice(0, 10) : '';
  }
  // ---------- Read BT (crew hours Task 10, R41-R45): the carry route from the BuilderTrend tab ----------
  // A real click on Read BT opens BT's Reports page with window.open (NO noopener: the reader posts back through window.opener) and arms ONE
  // message: from BT's origin, from that very window, { kind: 'bthours', text, check } (lib/btcarry.js decides). Then one saveBtHours.
  // The state is mirrored in window.__shovelCarry (never the text, never a name) so the outcome can be read from outside.
  var carry = { win: null, armed: false, epoch: 0, state: '', reason: '' };
  function carryText() {
    return carry.state === 'waiting' ? 'Waiting for BT…' : carry.state === 'sending' ? 'Saving BT hours…' : carry.state === 'saved' ? 'Saved BT hours.' :
      carry.state === 'already' ? 'Already saved.' : carry.state === 'error' ? (carry.reason === 'popup' ? 'Could not open BT. Allow pop-ups for this page and try again.' : 'Not saved: ' + carry.reason) : '';
  }
  // Always drawn (empty and hidden until a click), so setCarry only ever changes the line that is there.
  function carryLineHtml() { return '<div id="hrs_carry" class="hhead' + (carry.state === 'error' ? ' amber' : '') + '"' + (carry.state ? '' : ' hidden') + '>' + esc(carryText()) + '</div>'; }
  function setCarry(state, reason) {
    carry.state = state; carry.reason = reason || '';
    window.__shovelCarry = reason && state === 'error' && reason !== 'popup' ? { state: state, reason: reason } : { state: state };
    var el = $('hrs_carry');
    if (el && S.tab === 'hours') { el.className = 'hhead' + (state === 'error' ? ' amber' : ''); el.hidden = !state; el.textContent = carryText(); }
  }
  function carryButton() {
    return isAdmin() && SnowBtCarry.hasFinePointer(window) ? '<button id="hrs_read">Read BT</button>' : '';
  }
  function wireCarry() {
    var b = $('hrs_read');
    if (b) b.onclick = function () {
      var w = window.open(SnowBtCarry.REPORTS_URL, '_blank');
      if (!w) { carry.armed = false; carry.win = null; return setCarry('error', 'popup'); }
      carry.win = w; carry.armed = true; carry.epoch = sessionSeq;
      setCarry('waiting');
    };
  }
  window.addEventListener('message', async function (ev) {
    if (!carry.armed || !isAdmin() || carry.epoch !== sessionSeq) return;
    var got = SnowBtCarry.accept(ev, carry.win);
    if (!got) return;
    carry.armed = false; carry.win = null;   // one message, then nothing more is listened for
    setCarry('sending');
    var p = SnowBtCarry.send(got.text, got.check);
    var r = p ? await p : { ok: true, already: true };
    if (carry.epoch !== sessionSeq) return;   // signed out meanwhile
    if (r && r.ok) { setCarry(r.already ? 'already' : 'saved'); if (S.tab === 'hours' && !r.already) renderHours(); }
    else setCarry('error', (r && r.reason) || 'no signal');
  });
  async function renderHours() {
    if (!isAdmin()) return;
    var mine = ++hoursAsk, epoch = sessionSeq, view = hoursView;
    $('main').innerHTML = '<p class="muted">Loading…</p>';
    var r = view === 'season' ? await API.read('getSeasonHours', {}) : await API.read('getWeekHours', view === 'back' && hoursWeek ? { week: hoursWeek } : {});
    if (mine !== hoursAsk || epoch !== sessionSeq || S.tab !== 'hours') return;   // another read or screen came after this one
    if (r && r.code === 'signin') return showSignIn(r.reason);
    if (!r || !r.ok) {
      var down = !r || r.code === 'network' || !r.reason || r.reason === "Couldn't reach the server. Try again.";
      $('main').innerHTML = '<div class="hhead amber">' + esc(down ? 'Hours need a connection.' : r.reason) + '</div>' +
        '<div class="row"><button id="hrs_retry">Try again</button></div>';
      $('hrs_retry').onclick = renderHours;
      return;
    }
    if (view === 'season') return drawSeason(r);
    var H = SnowHours, g = H.groups(r), scale = H.scaleOf(g.under.concat(g.everyone)), head = H.headLine(r, new Date(), view !== 'this'), sign = H.signinLine(r, new Date());
    function rows(list) { return list.map(function (p) { return '<div data-hperson="' + esc(p.crew_id) + '">' + H.rowHtml(p, scale, esc, !r.read_at) + '</div>'; }).join(''); }
    $('main').innerHTML = '<div id="hrs_head" class="hhead' + (head.amber ? ' amber' : '') + '">' + esc(head.text) + '</div>' + carryLineHtml() +
      (sign ? '<div id="hrs_signin" class="hhead amber">' + esc(sign) + '</div>' : '') +
      '<div class="hweek"><span id="hrs_week">' + esc(H.weekLabel(r.week)) + '</span><div class="row">' +
        '<button id="hrs_prev"' + (weekBefore(r.week) ? '' : ' disabled') + '>‹ Last week</button>' +
        '<button id="hrs_next"' + (view === 'back' ? '' : ' disabled') + '>This week ›</button>' +
        '<button id="hrs_season">Season</button>' + carryButton() + '<button id="hrs_refresh">Refresh</button></div></div>' + scopeLineHtml() + H.otBoxHtml(r.overtime, esc) +
      (g.under.length ? '<div data-hgrp="under"><h3>H2B under 32</h3>' + rows(g.under) + '</div>' : '') +
      (g.everyone.length ? '<div data-hgrp="everyone"><h3>Everyone</h3>' + rows(g.everyone) + '</div>' : '') +
      unlinkedFoldHtml(g.unlinkedCards);
    function go(v) { hoursView = v; renderHours(); }
    $('hrs_prev').onclick = function () { hoursWeek = weekBefore(r.week); go('back'); };   // the week shown, minus 7 days: no limit going back
    $('hrs_next').onclick = function () { go('this'); };
    $('hrs_season').onclick = function () { go('season'); };
    $('hrs_refresh').onclick = function () { go(view); };
    wireCarry();
    wireUnlinked();
    wireOvertime(r.overtime, epoch);
  }
  // Matt's overtime email boxes: one setOtSettings call (owner only on the server). Addresses split on commas, semicolons and spaces, trimmed, empties dropped;
  // the heads-up is a Number, or null when the box is blank. A refusal is a toast with the server's reason; success redraws from the reply.
  function wireOvertime(ov, epoch) {
    var b = $('ot_save');
    if (!b) return;
    b.onclick = async function () {
      var to = $('ot_to').value.split(/[,;\s]+/).map(function (a) { return a.trim(); }).filter(Boolean), hv = $('ot_heads').value.trim();
      b.disabled = true;
      var r = await API.call('setOtSettings', { to: to, heads_h: hv === '' ? null : Number(hv) });
      if (epoch !== sessionSeq || S.tab !== 'hours' || !$('ot_save')) return;   // signed out or left the page meanwhile
      if (r && r.ok && r.overtime) {
        var next = { to: r.overtime.to, heads_h: r.overtime.heads_h, state: ov && ov.state };
        $('hrs_ot').outerHTML = SnowHours.otBoxHtml(next, esc);
        wireOvertime(next, epoch);
      } else { b.disabled = false; toast((r && r.reason) || 'Not saved.'); }
    };
  }
  // One plain line under the week bar on both views: the read counts open BT jobs only (Matt 12/10/26). Not amber: it is not a warning.
  function scopeLineHtml() { return '<div id="hrs_scope" class="hnote">' + esc(SnowHours.SCOPE_LINE) + '</div>'; }
  // "Not linked to BT (N)": the cards with no BuilderTrend match, on the week view and the season view alike. Each name is a button that
  // opens that card in the Roster's own editor (where the BT names are linked); the name is never translated.
  function unlinkedFoldHtml(list) {
    return list.length ? '<details data-hgrp="unlinked"><summary>Not linked to BT (' + list.length + ')</summary><ul>' +
      list.map(function (p) { return '<li><button type="button" data-hedit="' + esc(p.crew_id) + '" data-no-es>' + esc(p.name) + '</button></li>'; }).join('') + '</ul></details>' : '';
  }
  function wireUnlinked() {
    Array.prototype.forEach.call(document.querySelectorAll('#main [data-hedit]'), function (b) { b.onclick = function () { editWorker(b.getAttribute('data-hedit')); }; });
  }
  // The season view (crew hours Task 13): the finished weeks of the season so far, each person's average a week (lowest first), H2B apart.
  // Drawn from the one fresh read renderHours just checked; its buttons are This week and Refresh.
  function drawSeason(r) {
    var H = SnowHours, g = H.seasonGroups(r), lines = H.seasonHead(r), amberFrom = lines.length - (r.early > 0 ? 1 : 0) - (r.gaps > 0 ? 1 : 0);
    function rows(list) { return list.map(function (p) { return '<div data-hperson="' + esc(p.crew_id) + '">' + H.seasonRowHtml(p, esc) + '</div>'; }).join(''); }
    $('main').innerHTML = '<div id="hrs_head">' + lines.map(function (t, i) { return '<div class="hhead' + (i >= amberFrom ? ' amber' : '') + '">' + esc(t) + '</div>'; }).join('') + '</div>' + carryLineHtml() +
      '<div class="hweek"><div class="row"><button id="hrs_next">This week ›</button>' + carryButton() + '<button id="hrs_refresh">Refresh</button></div></div>' + scopeLineHtml() +
      (g.h2b.length ? '<div data-hgrp="sh2b"><h3>H2B</h3>' + rows(g.h2b) + '</div>' : '') +
      (g.others.length ? '<div data-hgrp="sothers"><h3>Everyone else</h3>' + rows(g.others) + '</div>' : '') +
      unlinkedFoldHtml(g.unlinkedCards);
    $('hrs_next').onclick = function () { hoursView = 'this'; renderHours(); };
    $('hrs_refresh').onclick = function () { renderHours(); };
    wireCarry();
    wireUnlinked();
  }
  // A new count off the screen being drawn: both badges are rewritten in place (a Spanish phone's observer re-reads "Crew").
  function markCounts() {
    var b = isAdmin() && document.querySelector('#tabs [data-tab="board"]'); if (b) b.innerHTML = 'Crew' + countBadge();
    var r = document.querySelector('#crewsw [data-tab="roster"]'); if (r) r.innerHTML = 'Roster' + countBadge();
  }
  async function refreshWaiting() {
    if (!isAdmin() || waitBusy) return;
    waitBusy = true;
    var epoch = sessionSeq, mine = ++profileAsks, before = SnowRosterUI.waitingCount(S);
    try {
      var got = await Promise.all([API.profiles(), API.call('getCrew')]);
      if (epoch !== sessionSeq || !isAdmin()) return; // signed out meanwhile
      if (got[0] && profileAsks === mine) S.profiles = got[0];
      var r = got[1];
      if (r && r.ok && Array.isArray(r.crew)) {
        var have = {};
        S.crew.forEach(function (c) { have[c.id] = true; });
        var fresh = r.crew.filter(function (c) { return c && !have[c.id]; });
        if (fresh.length) S.crew = S.crew.concat(fresh);
      }
      // On the Roster tab the lists themselves change; anywhere else only the count does.
      if (S.tab === 'roster' && SnowRosterUI.waitingCount(S) !== before) render(); else markCounts();
    } catch (e) { /* no signal: the next check asks again */ }
    finally { waitBusy = false; }
  }
  setInterval(function () { if (document.visibilityState === 'visible' && S.me) refreshWaiting(); }, WAIT_EVERY);

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible' || !S.me) return;
    refreshWaiting(); // Matt's only: who is waiting now
    if (S.tab === 'training') SnowTrainingUI.wake(trainingCtx()); // send the answers that wait, read the record again
    if (S.tab === 'tonight') { refreshPost(false); SnowShiftUI.catchUp(boardCtx()); } // the post, and the Clock rows for the shift card
    else if (S.tab === 'storm') SnowShiftUI.wake(boardCtx()); // back on screen: rows, post and zones, now
    else if (S.tab === 'board') SnowShiftUI.catchUp(boardCtx()); // the trucks a lead set meanwhile
  });

  function renderRoutes() {
    var live = S.routes.filter(function (r) { return !r.archived; }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name), undefined, { numeric: true }); });
    $('main').innerHTML = (live.map(function (r) {
      return '<section class="card route-card" data-route="' + esc(r.id) + '"><div class="route-top"><span class="route-badge" data-no-es>' + esc(r.name) + '</span>' +
        ((r.site_ids || []).length ? '<button class="small" data-printroute="' + esc(r.id) + '">Print maps</button>' : '') +
        (isAdmin() ? '<button class="small" data-edit="route:' + esc(r.id) + '">Edit</button>' : '') + '</div>' +
        '<ol class="sitelist">' + (r.site_ids || []).map(function (id) { var s = site(id); return '<li><span><span data-no-es>' + esc(s ? s.name : id) + '</span>' + addrTag(s) + '</span>' + (s ? '<button class="small" data-map="' + esc(id) + '">Map</button>' : '') + '</li>'; }).join('') + '</ol>' + walkLine(routeTotalsOf(r)) + '</section>';
    }).join('') || '<p class="muted">No routes yet.</p>') + (isAdmin() ? '<div class="row"><button class="primary" data-edit="route:">Add route</button></div>' : '') + archivedHtml('routes');
  }

  // Matt's way back for what he archived (10/10/26): a closed list under the live one, a Restore on each. Matt's alone:
  // the server puts archived records in HIS replies only, and this is drawn for no one else even if one arrived. Nothing
  // archived, nothing drawn. It stays open across the redraw a Restore causes, so several can come back in a row.
  // Crew cards too (11/27/26, Matt: "I need to unarchive" a crew member): the Roster ends with one, A to Z.
  var ARCHIVED = { sites: { one: 'site', id: 'archivedSites' }, routes: { one: 'route', id: 'archivedRoutes' }, crew: { one: 'crew', id: 'archivedCrew' } };
  function archivedHtml(list) {
    var open = S.archOpen || (S.archOpen = {});
    var gone = isAdmin() ? S[list].filter(function (r) { return !!r.archived; }) : [];
    if (!gone.length) { delete open[list]; return ''; }
    var k = ARCHIVED[list];
    gone.sort(list === 'routes' ? byRouteName : byName);
    return '<details class="archived" id="' + k.id + '"' + (open[list] ? ' open' : '') + '><summary>Archived (' + gone.length + ')</summary><ul class="archlist">' +
      gone.map(function (r) {
        return '<li><span><span data-no-es>' + esc(r.name) + '</span>' + archivedTag(list, r) + '</span>' +
          '<button class="small" data-restore="' + k.one + ':' + esc(r.id) + '">Restore</button></li>';
      }).join('') + '</ul></details>';
  }
  // What follows the name on an archived line: a site's address, a route's site count; a card's phone (two people of one name
  // told apart) and, on a card that was waiting for Add to crew, that it was: a restore brings it back to Waiting to be added.
  function archivedTag(list, r) {
    if (list === 'sites') return addrTag(r);
    if (list === 'routes') return ' <span class="muted">' + plural((r.site_ids || []).length, 'site') + '</span>';
    return (r.phone ? ' <span class="muted" data-no-es>' + esc(r.phone) + '</span>' : '') +
      (r.pending === true ? ' <span class="muted">Waiting to be added</span>' : '');
  }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  function byRouteName(a, b) { return String(a.name).localeCompare(String(b.name), undefined, { numeric: true }); }

  // ---------- the Sites tab (Matt, 11/15/26: "you're just scrolling through a bunch of words with no separation") ----------
  // One heading bar per customer with the count of its sites showing, letter rows inside a customer with MORE THAN 12 showing, a search
  // box and one button per customer above the list. What is grouped, searched and lettered is lib/grouplist.js, the one place that is
  // decided and tested without a browser (the route editor's Add sites view reads it too). The search box and the buttons sit OUTSIDE
  // #site_list: a key redraws only the list, so the box is never rebuilt and keeps its focus and its caret. S.siteFilter is memory
  // only: it survives a tab switch and the redraw after a save or a Restore, is let go at sign-out, and is never written to this phone.
  // Route marks (Matt, 11/27/26: "When building routes, it would be nice to know which sites are on a route and which ones are not"; his
  // pick: the line and the button on the Sites tab too, for him and the dispatcher only). For admins the answer carries the routes each
  // site is on (every live route, none left out) and the Not on a route button narrows WITH the search and the customer button; a crew
  // phone gets neither (no lookup, no line, off 0).
  function siteResult() {
    var f = S.siteFilter, routesOf = isAdmin() ? SnowGroupList.routeMarks(S.routes) : null;
    var res = SnowGroupList.group(S.sites, { query: f.q, customer: f.customer, routesOf: routesOf, offRoute: f.off });
    res.routesOf = routesOf;
    return res;
  }
  // The line under a site's name: "On: <the live routes>" (names held as typed; "On:" its own text node, so a Spanish phone reads "En:"
  // before them), or a bold "Not on a route". Add sites… rows and Matt's Sites tab cards draw the same one.
  function routeLine(names) {
    return names.length ? '<span class="grp-on muted">On: <span data-no-es>' + esc(names.join(', ')) + '</span></span>' : '<span class="grp-off">Not on a route</span>';
  }
  function renderSites() {
    var f = S.siteFilter, res = siteResult();
    // A button that is on for a customer with no live site left (the last one was archived, or its customer was changed) has no button to
    // show it: let it go. A list must never sit empty under a filter nobody can see. The same for Not on a route once no site is off one.
    if (f.customer !== null && !res.chips.some(function (c) { return c.key === f.customer; })) { f.customer = null; res = siteResult(); }
    if (f.off && !res.off) { f.off = false; res = siteResult(); }
    $('main').innerHTML = (isAdmin() ? '<div class="row" id="heatrow">' + SnowHeatUI.buttonHtml(boardCtx()) + '</div>' : '') + (res.total
      ? '<input id="site_q" type="search" value="' + esc(f.q) + '" placeholder="Search sites" aria-label="Search sites" autocomplete="off" autocapitalize="off" spellcheck="false">' +
        '<div class="row" id="site_chips">' + siteChipsHtml(res) + '</div><div id="site_list">' + siteListHtml(res) + '</div>'
      : '<p class="muted">No sites yet.</p>') +
      (isAdmin() ? '<div class="row"><button class="primary" data-edit="site:">Add site</button></div>' : '') + archivedHtml('sites');
  }
  // The customer buttons: All, then one per customer that has a live site, each counted whatever the search says (the count is its own
  // element, so the word "All" is an exact text node for the Spanish rule). One customer, or none, is no choice: no buttons.
  // aria-pressed says which one is on, so a filter left on is never silent. All carries data-siteany, and the click and the pressed marks key
  // off that, so a customer that is actually named * (its own button, the same data-sitecust="*") is never taken for it.
  // Then, for admins, Not on a route with its count (counted like a customer button), with or without customer buttons; none at 0.
  function siteChipsHtml(res) {
    var on = S.siteFilter.customer;
    var cust = res.chips.length <= 1 ? '' :
      '<button data-sitecust="*" data-siteany aria-pressed="' + (on === null) + '">All <b>' + res.total + '</b></button>' + res.chips.map(function (c) {
        return '<button data-sitecust="' + esc(c.key) + '" aria-pressed="' + (on === c.key) + '">' + (c.key ? '<span data-no-es>' + esc(c.label) + '</span>' : esc(c.label)) + ' <b>' + c.count + '</b></button>';
      }).join('');
    return cust + (res.off ? '<button id="site_off" aria-pressed="' + S.siteFilter.off + '">Not on a route <b>' + res.off + '</b></button>' : '');
  }
  // The list under the box: a bar per customer showing (as before, a bar when the world has more than one group or the group has a name),
  // the letter rows, and the site cards, each the card it always was. Nothing matching says so, with a Clear.
  function siteListHtml(res) {
    if (!res.groups.length) return '<p class="muted">No sites match</p><div class="row"><button id="site_clear">Clear</button></div>';
    var bars = res.chips.length > 1;
    return res.groups.map(function (g) {
      return '<div data-grp="' + esc(g.key) + '">' +
        (bars || g.key ? '<div class="grp-bar"><h2 class="site-group"' + (g.key ? ' data-no-es' : '') + '>' + esc(g.label) + '</h2><span class="grp-count">' + g.showing + '</span></div>' : '') +
        g.items.map(function (it) { return it.letter ? '<div class="grp-letter" data-no-es>' + esc(it.letter) + '</div>' : siteCard(it.site, res.routesOf); }).join('') + '</div>';
    }).join('');
  }
  function drawSiteList() { var box = $('site_list'); if (box) box.innerHTML = siteListHtml(siteResult()); }
  // A tap on a button changes which button is on and the list; the buttons themselves are not rebuilt (the tapped one keeps its focus).
  function markCustomerButtons() {
    var on = S.siteFilter.customer;
    Array.prototype.forEach.call(document.querySelectorAll('#site_chips [data-sitecust]'), function (b) {
      b.setAttribute('aria-pressed', String(b.hasAttribute('data-siteany') ? on === null : b.dataset.sitecust === on));
    });
    if ($('site_off')) $('site_off').setAttribute('aria-pressed', String(S.siteFilter.off));
  }
  function toggleSiteOff() { S.siteFilter.off = !S.siteFilter.off; markCustomerButtons(); drawSiteList(); }
  function chooseCustomer(key) { S.siteFilter.customer = key; markCustomerButtons(); drawSiteList(); }
  // Clear sits inside the redrawn list, so the tap leaves the page with no focus: it goes to the search box, now empty.
  function clearSiteFilter() {
    S.siteFilter.q = ''; S.siteFilter.customer = null; S.siteFilter.off = false;
    if ($('site_q')) $('site_q').value = '';
    markCustomerButtons(); drawSiteList();
    if ($('site_q')) $('site_q').focus({ preventScroll: true });
  }
  // routesOf: the route marks lookup, admins only (siteResult); with it the card says the site's live routes under its address.
  function siteCard(s, routesOf) {
      return '<section class="card site-card" data-site="' + esc(s.id) + '"><div class="route-top"><span class="site-name" data-no-es>' + esc(s.name) + '</span>' +
        '<span class="row tight"><button class="small" data-map="' + esc(s.id) + '">Map</button>' + (isAdmin() ? '<button class="small" data-edit="site:' + esc(s.id) + '">Edit</button>' : '') + '</span></div>' +
        (s.address ? '<div class="muted" data-no-es>' + esc(s.address) + '</div>' : '') + (routesOf ? '<div class="site-routes">' + routeLine(routesOf(s.id)) + '</div>' : '') + (s.notes ? '<div data-no-es data-typed>' + esc(s.notes) + '</div>' : '') + walkLine(siteTotalsOf(s)) + '</section>';
  }
  // Walk totals (Matt, 11/23/26: "How about we just show sidewalk totals?"; it replaced his curb-feet line): the last line
  // of every site card on the Sites tab and every route card on the Routes tab, for everyone. Sidewalk · Heated · Hand sq ft
  // from lib/totals.js (live zones by the server's area_sqft; a "Curb ..." line is a curb, never Hand; each level rounded once).
  // A route's line is its sites added up (SnowTotals.all: each site once, archived sites out). Each part is its own box so a
  // narrow phone wraps between parts, never inside a number. Nothing to list (or an old cached shell without the file): no line.
  function siteTotalsOf(s) { return typeof SnowTotals === 'undefined' ? null : SnowTotals.siteTotals(s.id, S.zones); }
  function routeTotalsOf(r) {
    if (typeof SnowTotals === 'undefined') return null;
    return SnowTotals.all((r.site_ids || []).map(site).filter(Boolean), S.zones);
  }
  function walkLine(t) {
    var parts = t ? SnowTotals.walkParts(t) : [];
    if (!parts.length) return '';
    return '<div class="walkline muted">' + parts.map(function (p) { return '<span class="walkpart">' + esc(p) + '</span>'; }).join(' · ') + '</div>';
  }

  // Live routes by id, for the placement words (place from the roster, Matt 10/6/26).
  function routesById() { var m = {}; S.routes.forEach(function (r) { if (!r.archived) m[r.id] = r; }); return m; }
  // A roster photo at full size, in the app's own dialog: its Close button and the phone's Back button both close it (the Back stack knows 'dlg').
  function openPhoto(id) {
    var w = S.crew.filter(function (x) { return x.id === id; })[0];
    if (!w || !w.photo_thumb || !/^data:image\//.test(w.photo_thumb)) return;
    $('dlgIn').innerHTML = '<img class="bigphoto" alt="" src="' + esc(w.photo_thumb) + '"><h2 data-no-es>' + esc(w.name) + '</h2><div class="row"><button id="photoClose" class="primary">Close</button></div>';
    showDialog();
  }
  // ---------- the Roster tab (Matt, 11/18-19/26: the crew is one long A to Z grid and he cannot find a person in it) ----------
  // Matt's two waiting lists first (roster self-service, 10/6/26: Inventory requests to approve, and self-made cards to add), then Add worker,
  // then a search box, one "Crew" heading bar with the count showing, and letter rows when MORE THAN 12 people show. What is searched, ordered
  // and lettered is lib/grouplist.js people(), the one place that is decided and tested without a browser. A person is found by name, by
  // where tonight's Board has them (the SAME words the row prints: placeOf is the row's own call, so the search can never disagree with it)
  // or by phone digits. The waiting lists are never narrowed: a card waiting for Matt must not hide behind a typed word.
  // The box sits OUTSIDE #roster_list, like the Sites tab's: a key redraws only the list, so the box keeps its focus and its caret.
  // S.rosterFilter is memory only: it survives a tab switch, a person's card opening and closing, and the redraw after a save or the
  // 5-minute check (renderRoster hands the box its text, focus and caret back), is let go at sign-out, and is never written to this phone.
  // The Board is replayed and the routes indexed ONCE per draw (a key, a save, the 5-minute check): rosterDraw hands the result, the board and
  // the routes to the list and its tiles together.
  function rosterDraw() {
    var b = SnowBoardUI.board(S), rb = routesById();
    return { b: b, rb: rb, res: SnowGroupList.people(S.crew, { query: S.rosterFilter.q, placeOf: function (w) { return SnowPairing.placementLabel(b, rb, w.id); } }) };
  }
  // The tile is the compact card (Matt, 11/19/26): a small round photo at the left, the name and the place beside it. A tap on a REAL photo
  // opens it large (openPhoto); a tap anywhere else on the card opens the person, as before. No photo: the initials circle, not a button.
  function rosterTile(w, b, rb) {
    var hasPhoto = SnowRosterUI.hasPicture(w);
    return '<div class="tile" role="button" tabindex="0" data-open="' + esc(w.id) + '">' +
      (hasPhoto ? '<span class="photobtn" role="button" tabindex="0" data-photo="' + esc(w.id) + '" aria-label="Open photo">' + avatar(w) + '</span>' : avatar(w)) +
      '<div class="tile-text"><div class="tile-name" data-no-es>' + esc(w.name) + '</div>' +
      '<div class="where muted">' + placeHtml(b, rb, w.id) + '</div>' +
      // Crew pictures (11/24/26): who still has no face, for Matt to chase.
      (hasPhoto ? '' : '<div class="nopic">No picture</div>') + '</div>' +
      // Snow alerts (11/26/26): a bell on anyone with at least one phone on. Matt's Roster only: a crew phone is never sent the count.
      (w.push_phones > 0 ? '<span class="bell" role="img" aria-label="Snow alerts on">🔔</span>' : '') + '</div>';
  }
  // The list under the box: the Crew bar with how many are showing, then the letter rows and the tiles in one grid. Nobody showing says so, with a Clear.
  function rosterListHtml(d) {
    var res = d.res, b = d.b, rb = d.rb;
    if (!res.matched) return '<p class="muted">No one matches</p><div class="row"><button id="roster_clear">Clear</button></div>';
    // The Crew bar counts, besides who is showing, how many of them have no picture (crew pictures, 11/24/26); none, no chip.
    var nopic = res.items.filter(function (it) { return !it.letter && !SnowRosterUI.hasPicture(it.person); }).length;
    return '<div class="grp-bar"><h2 class="site-group">Crew</h2>' + (nopic ? '<span class="grp-nopic">' + nopic + ' no picture</span>' : '') +
      '<span class="grp-count">' + res.matched + '</span></div><div class="grid">' +
      res.items.map(function (it) { return it.letter ? '<div class="grp-letter" data-no-es>' + esc(it.letter) + '</div>' : rosterTile(it.person, b, rb); }).join('') + '</div>';
  }
  function drawRosterList() { var box = $('roster_list'); if (box) box.innerHTML = rosterListHtml(rosterDraw()); }
  // Clear sits inside the redrawn list, so the tap leaves the page with no focus: it goes to the search box, now empty.
  function clearRosterFilter() {
    S.rosterFilter.q = '';
    if ($('roster_q')) $('roster_q').value = '';
    drawRosterList();
    if ($('roster_q')) $('roster_q').focus({ preventScroll: true });
  }
  function renderRoster() {
    SnowRosterUI.ensureProfiles(rosterCtx());
    // A full redraw (a save, Approve, the 5-minute check) rebuilds the box: if it had the focus, the new one gets it back with the same caret.
    var old = $('roster_q'), had = !!old && document.activeElement === old, from = had ? old.selectionStart : 0, to = had ? old.selectionEnd : 0;
    var d = rosterDraw();
    $('main').innerHTML = SnowRosterUI.waitingHtml(rosterCtx()) + '<div class="row" style="margin-top:0"><button class="primary" id="addWorker">Add worker</button></div>' +
      (d.res.total
        ? '<input id="roster_q" type="search" value="' + esc(S.rosterFilter.q) + '" placeholder="Search crew" aria-label="Search crew" autocomplete="off" autocapitalize="off" spellcheck="false">' +
          '<div id="roster_list">' + rosterListHtml(d) + '</div>'
        : '<p class="muted">No crew yet.</p>') + archivedHtml('crew') + hubBoxHtml();
    if (hubOwner() && (!S.hubAt || Date.now() - S.hubAt > 60000)) loadHubKeys();
    if (had && $('roster_q')) { var q = $('roster_q'); q.focus({ preventScroll: true }); try { q.setSelectionRange(from, to); } catch (e) { /* a type that has no caret */ } }
  }

  // ---------- site map (everyone) ----------
  // window.SnowMapView is the open map, and only while it is on screen.
  var mapSeq = 0;
  // The zones the open map is drawing, each carrying its ring. Rings are never in S.zones (a slim sign-in
  // has none): the Storm tab's marks and the editor's redraws read them here.
  var shown = [];
  // Curbs for the crew (Matt, 11/13/26): `shown` keeps every zone (the editor's saves and marks read it); what the map DRAWS leaves out a
  // No site's curb lines, except while Matt's editor is open on the map. One place decides: every draw goes through drawnZones.
  var editing = false;
  function drawnZones() {
    if (editing || typeof CrewShiftLog === 'undefined' || !CrewShiftLog.crewZones) return shown;
    return CrewShiftLog.crewZones(shown, S.sites);
  }
  // The archived zones of the site whose map is open (Matt's getZones reply carries them), for the editor's Archived list:
  // Restore brings one back. They are never drawn and never kept; only the editor reads them.
  var archivedHere = [];
  // Moves on whenever the sign-in screen comes up: an explicit sign-out, which wipes the kept outlines
  // (Kept.forget), or a session that expired, which keeps them (by design: the spec wipes on sign-out only).
  // Either way a reply or a save that was on its way then writes nothing, so a late write can never bring
  // back what a sign-out just wiped.
  var sessionSeq = 0;
  // How many times each site's map has been opened (getZones asked). Only the newest ask keeps its reply: an
  // older reply was answered before whatever the newer map has kept since (an editor save), and would undo it.
  var asked = Object.create(null);
  // This phone's kept outlines (lib/outlines.js). A cut-off load without the file still runs: nothing is
  // kept, so every map waits for its reply.
  var NOTHING_KEPT = { keep: function () { return false; }, keepOne: function () { return false; }, withRings: function () { return []; }, forget: function () {} };
  var Kept = window.SnowOutlines ? window.SnowOutlines.local : NOTHING_KEPT;
  function closeMap() {
    mapSeq++;
    shown = [];
    editing = false;
    archivedHere = [];
    if (window.SnowMapEdit) window.SnowMapEdit.stop();
    closeMapPrint();
    if (window.SnowMapView) { window.SnowMapView.remove(); window.SnowMapView = null; }
    if (S.mapSite) { S.mapSite = null; syncHistory(); }
  }
  function siteZones(id) { return S.zones.filter(function (z) { return z.site_id === id && !z.archived; }); }
  // In place, so editing a zone doesn't move it to the top of the drawing stack.
  function replaceIn(list, rec) {
    var i = S[list].findIndex(function (x) { return x.id === rec.id; });
    if (i === -1) S[list] = S[list].concat([rec]); else { S[list] = S[list].slice(); S[list][i] = rec; }
  }
  // Edit map stays on until Done (Matt, 10/4/26: mapping site after site, the
  // editor dropped back to view after every Back or reload). One flag on this
  // device, not per site; only Matt's sign-in reads it, and sign-out clears it.
  var EDIT_KEY = 'titan-snow-editing';
  function editingPref() { try { return localStorage.getItem(EDIT_KEY) === '1'; } catch (e) { return false; } }
  function setEditingPref(on) { try { if (on) localStorage.setItem(EDIT_KEY, '1'); else localStorage.removeItem(EDIT_KEY); } catch (e) {} }
  // The list the map shows, after a saved or archived zone: the record in its old place (it keeps its place
  // in the drawing stack), a new one at the end, an archived one taken off. A saved record carries its ring.
  function withZone(list, rec) {
    var out = list.filter(function (z) { return z.id !== rec.id; });
    if (rec.archived) return out;
    var i = list.findIndex(function (z) { return z.id === rec.id; });
    if (i === -1) out.push(rec); else out.splice(i, 0, rec);
    return out;
  }
  function startEdit(id) {
    setEditingPref(true);
    $('mapedit').hidden = true;
    var m = window.SnowMapView, epoch = sessionSeq;
    window.SnowMap.unfocus(m); // a walk row's outline and grey (walk on the map) come off: Matt edits the map as it is
    editing = true; window.SnowMap.setZones(m, drawnZones()); // the editor sees every curb line, a No site's too
    window.SnowMapEdit.start({
      map: m, getSite: function () { return site(id); }, call: API.call,
      els: { tools: $('maptools'), sheet: $('zonesheet') },
      // May arrive after Back (a slow save): keep the record; redraw only if THIS
      // map is still up -- never onto another site's map opened meanwhile. The outline goes in
      // this phone's kept copy too, unless the person signed out while the save was on its way.
      // The redraw is from what the map shows (rings are not in S.zones), not from the kept copy,
      // which a full store may have refused.
      onZone: function (rec) {
        replaceIn('zones', rec);
        if (epoch === sessionSeq && !rec.archived) Kept.keepOne(id, rec);
        if (window.SnowMapView === m) {
          shown = withZone(shown, rec); window.SnowMap.setZones(m, drawnZones());
          // An archived zone goes on the Archived list; a restored (or any live) one comes off it.
          archivedHere = archivedHere.filter(function (z) { return z.id !== rec.id; }).concat(rec.archived ? [rec] : []);
        }
      },
      archived: function () { return archivedHere.slice(); },
      onSite: function (rec) { replaceIn('sites', rec); },
      onSignin: function (reason) { closeMap(); showSignIn(reason); },
      onDone: function () { setEditingPref(false); editing = false; if (window.SnowMapView === m) window.SnowMap.setZones(m, drawnZones()); if ($('mapedit')) $('mapedit').hidden = false; },
      onDraw: syncHistory,
      toast: toast,
    });
  }
  // ---- outlines on demand (10/9/26): a map draws what this phone kept, and asks the server in the background ----
  function hasRing(z) { return !!z && Array.isArray(z.ring) && z.ring.length > 0; }
  // The zones to draw and keep from a getZones reply, or null when the reply is not an answer: not ok, no
  // list, or zones that carry no outline (a slim reply: a map asks with site_id and NO slim to get them). Matt's
  // replies include archived zones, which are dropped. Only this site's zones are this map's.
  function zonesOf(r, id) {
    if (!r || r.ok !== true || !Array.isArray(r.zones)) return null;
    var live = r.zones.filter(function (z) { return z && z.site_id === id && z.archived !== true; });
    if (live.length && !live.some(hasRing)) return null;
    return live.filter(hasRing);
  }
  // The archived zones in a getZones reply for this site: Matt's reply includes them, a crew member's never does. Only a
  // reply that is an answer (zonesOf) is believed. They are listed for the editor, never drawn, never kept.
  function archivedOf(r, id) {
    if (!isAdmin() || zonesOf(r, id) === null) return null;
    return r.zones.filter(function (z) { return z && z.site_id === id && z.archived === true; });
  }
  // True when `fresh` (a reply's zones) differs from `have` (what the map is showing): a zone added or gone, or
  // a corner moved. It is SnowOutlines' own `changed`, run against a scratch store holding what is on SCREEN
  // instead of what is on disk. A map is judged by what it shows: another open of the same site may have kept
  // the newer copy meanwhile, and that must not hide the news from this map. Without lib/outlines.js: yes.
  function differsFrom(have, fresh) {
    if (!window.SnowOutlines) return true;
    var cell = {};
    var scratch = window.SnowOutlines.store({
      getItem: function (k) { return k in cell ? cell[k] : null; },
      setItem: function (k, v) { cell[k] = String(v); },
      removeItem: function (k) { delete cell[k]; } });
    scratch.keep('map', have);
    return scratch.changed('map', fresh);
  }
  // ---- walk on the map (Matt, 11/27/26: "there's no way to learn them to which one's which") ----
  // A walk row's Map (lib/shiftlogui.js) opens its site's map on that walk: zoneIds are the walk's zones. walkBack remembers where
  // the row sat on the screen (back.top, px from the window's top) and the page's scroll: Back lands the list on the same walk.
  var walkBack = null;
  function openWalkMap(siteId, zoneIds, back) {
    var b = { tab: S.tab, key: back && back.key, top: back && back.top, y: window.scrollY };
    openMap(siteId, { zones: zoneIds });
    walkBack = b; // after openMap, which forgets any older one
  }
  // Back from that map (after render() has drawn the list again): the walk's row where it was, or its site's card if the list has
  // folded meanwhile (a Site done from another phone), or the old scroll. Once only.
  function backToWalk() {
    var b = walkBack; walkBack = null;
    if (!b || b.tab !== S.tab) return;
    var rows = document.querySelectorAll('#main [data-walkrow]'), row = null, card = null, i;
    for (i = 0; i < rows.length && !row; i++) if (rows[i].getAttribute('data-walkrow') === b.key) row = rows[i];
    var siteId = String(b.key || '').split('|')[0], cards = document.querySelectorAll('#main [data-shiftsite]');
    for (i = 0; i < cards.length && !card; i++) if (cards[i].getAttribute('data-shiftsite') === siteId) card = cards[i];
    var head = document.querySelector('header'), under = head ? head.getBoundingClientRect().bottom : 0;
    // Measured on the list as drawn now, so a line that grew above the walk meanwhile (its site's bar now reads "1 of 22 walks done")
    // does not push it down the screen.
    if (row && typeof b.top === 'number') landAt(window.scrollY + row.getBoundingClientRect().top - b.top);
    else if (card) landAt(window.scrollY + card.getBoundingClientRect().top - under);
    else landAt(b.y);
  }
  // The browser puts back, on a history step back, the scroll its entry had when the map's step was pushed: AFTER the page has
  // landed the list. So the landing is held (walkLand) and made again when that step lands (the popstate handler, and the frame
  // after it). Held a second and a half at most, so a later Back never jumps to it.
  var walkLand = null;
  function landAt(y) {
    walkLand = { y: Math.max(0, y), until: Date.now() + 1500 };
    window.scrollTo(0, walkLand.y);
  }
  function landAgain() {
    var l = walkLand;
    if (!l || Date.now() > l.until) { walkLand = null; return; }
    window.scrollTo(0, l.y);
    requestAnimationFrame(function () { if (walkLand === l) { window.scrollTo(0, l.y); walkLand = null; } });
  }
  // The map in full right under the header, its card's top under it: a walk opened from far down a list would otherwise keep that
  // scroll, cut down to the shorter map page.
  function mapUnderHeader() {
    var box = $('mapbox'), head = document.querySelector('header');
    if (!box) return;
    window.scrollTo(0, Math.max(0, window.scrollY + box.getBoundingClientRect().top - (head ? head.getBoundingClientRect().bottom : 0)));
  }
  // focus: { zones } for a walk row's Map (walk on the map), else nothing (the site's own Map button).
  async function openMap(id, focus) {
    var s = site(id); if (!s) return;
    closeMap();
    walkBack = null;
    var seq = mapSeq, epoch = sessionSeq;
    var mine = asked[id] = (asked[id] || 0) + 1; // this open's place in line for the site
    var live = siteZones(id);
    // The sign-in lists the site's zones WITHOUT rings. The kept copy lends them: these are the zones that
    // have one. A zone never kept is left out until the reply brings it.
    var kept = Kept.withRings(id, live);
    // Typed lines (Spanish everywhere, Ship 2): data-typed, so lib/estyped.js shows their Spanish on a Spanish phone.
    var info = (s.materials_needed ? '<div><b>Materials:</b> <span data-no-es data-typed>' + esc(s.materials_needed) + '</span></div>' : '') +
      (s.notes ? '<div data-no-es data-typed>' + esc(s.notes) + '</div>' : '');
    // Matt gets the map even with no zones: it's where the first one is drawn.
    var drawn = live.length || isAdmin();
    // Something kept (or nothing to draw): the map opens now. A site with zones and none kept waits for the reply.
    var openNow = kept.length > 0 || live.length === 0;
    $('main').innerHTML = '<div class="route-top"><button id="mapback" class="small">‹ Back</button><span class="site-name" data-no-es>' + esc(s.name) + '</span>' + (typeof SnowDirections === 'undefined' ? '' : SnowDirections.siteLink(S, s.id, esc)) +
      (drawn ? '<button id="mapprint" class="small" disabled>Print</button>' : '') +
      (isAdmin() ? '<button id="mapedit" class="small" data-site="' + esc(s.id) + '" disabled>Edit map</button>' : '') + '</div>' +
      '<section class="card" id="mapsite">' + (s.address ? '<div class="muted" data-no-es>' + esc(s.address) + '</div>' : '') + info + '</section>' +
      (drawn ? '<div id="mapwarn" class="banner" hidden>Aerial photo unavailable. The zones below are still right.</div>' +
        '<div id="mapbox"><div id="maplegend" class="maplegend"></div><div id="maploading" class="mapnote"' + (openNow ? ' hidden' : '') + '>Loading map…</div>' +
        '<div id="mapnosignal" class="mapnote" hidden>This map hasn\'t been opened on this phone yet. It needs signal the first time.</div></div>' +
        '<div id="maptools"></div><section class="card" id="zonesheet" hidden></section>'
        : '<section class="card"><h2>Map not drawn yet</h2><p class="muted">Matt hasn\'t drawn this site\'s zones. Use the site notes for now.</p></section>');
    S.mapSite = id;
    syncHistory();
    if (!drawn) return;
    // The check: this site's zones, rings and all (no slim). Judged and kept the moment it lands, whatever the
    // page is doing by then -- even after Back, so the next open is up to date. A reply that is not an answer
    // is never kept, so it can't wipe the copy a map draws offline. Nothing is written once the sign-in screen
    // is up: an explicit sign-out has wiped the kept copies and a late reply must not bring them back (a
    // session that merely expired keeps its copies, by design, but a reply landing after it is not kept either).
    // And only the newest ask for a site keeps: an older reply would overwrite what a newer map saved meanwhile.
    var answer = API.call('getZones', { site_id: id }).then(function (r) {
      if (epoch !== sessionSeq) return { gone: true };
      var zones = zonesOf(r, id);
      if (zones && asked[id] === mine) Kept.keep(id, zones);
      return { zones: zones, archived: archivedOf(r, id), code: r && r.code, reason: r && r.reason };
    }, function () { return { zones: null }; });
    // The reply did not come (or was no answer). The session may be what died: then it's the sign-in screen.
    function noAnswer(res) { if (res.code === 'signin') { closeMap(); showSignIn(res.reason); } }
    try {
      var first = kept;
      if (!openNow) {
        var res = await answer;
        if (seq !== mapSeq || res.gone) return;
        if (!res.zones) {
          noAnswer(res);
          if (seq === mapSeq) { $('maploading').hidden = true; $('mapnosignal').hidden = false; }
          return;
        }
        first = res.zones;
        archivedHere = res.archived || [];
      }
      shown = first;
      var sitesAsOpened = S.sites;
      var map = await window.SnowMap.open({ map: $('mapbox'), legend: $('maplegend'), warn: $('mapwarn'), sheet: $('zonesheet') }, s, drawnZones());
      // Left the screen while it loaded, or the session ended meanwhile (the sign-in screen has replaced the page
      // without closeMap, so mapSeq did not move): either way the map is nobody's, and is freed here.
      if (seq !== mapSeq || epoch !== sessionSeq) { map.remove(); return; }
      if ($('maploading')) $('maploading').hidden = true;
      window.SnowMapView = map;
      // Heat off (12/23/26): a poll that landed while the map loaded found no map to hand the zones to, and nothing flips again.
      if (S.sites !== sitesAsOpened) window.SnowMap.setZones(map, drawnZones());
      if ($('mapprint')) $('mapprint').disabled = false;
      // Map taps (Matt, 10/19/26): opened from the Storm tab, a zone's card carries its walk's buttons, drawn by the
      // Storm tab's own code. A map opened from Sites or Routes shows the zone's details only.
      if (S.tab === 'storm') window.SnowMap.setCard(map, function (z, el) { SnowShiftUI.mapCard(boardCtx(), el, z.site_id, z.id); });
      markMap();
      // Walk on the map: the view on the walk, its outline and its card. A kept copy may not hold that zone yet: then once the
      // server's outlines are in (below).
      var aimed = !!focus && window.SnowMap.focus(map, focus.zones);
      if (aimed) mapUnderHeader();
      if (openNow) {
        // The quiet check: redraw only if the news differs from what the map shows. No answer: the copy stays,
        // and Edit map stays off (he would be editing what may be stale).
        var news = await answer;
        if (seq !== mapSeq || news.gone) return;
        if (!news.zones) { noAnswer(news); return; }
        archivedHere = news.archived || [];
        if (differsFrom(first, news.zones)) { shown = news.zones; window.SnowMap.setZones(map, drawnZones()); }
        if (focus && !aimed && window.SnowMap.focus(map, focus.zones)) mapUnderHeader();
      }
      if ($('mapedit')) $('mapedit').disabled = false;
      if (isAdmin() && editingPref() && $('mapedit')) startEdit(id);
    } catch (e) {
      if (window.console) console.error('Site map failed to open:', e); // name the real cause next time
      if (seq === mapSeq && $('maploading')) $('maploading').hidden = true;
      if (seq === mapSeq && $('mapwarn')) { $('mapwarn').textContent = "The map couldn't load on this phone. Use the site notes."; $('mapwarn').hidden = false; }
    }
  }

  // ---------- Print map (Matt, 11/18/26) ----------
  // The open map as it is on screen (view, turn, photo), numbered, with the site's details and the zone list, in the
  // same overlay the other print views use; then the phone's print. lib/mapprint.js makes the page and the picture.
  var mapPrinting = false;
  function mapPrintBox() { return document.querySelector('#printview[data-mapprint]'); }
  function mapPrintOpen() { return !!mapPrintBox(); }
  function closeMapPrint() {
    var box = mapPrintBox();
    if (!box) return;
    if (window.SnowPdfView) SnowPdfView.detach(box);   // an iPhone's PDF still being made stops quietly
    box.remove();
    document.body.classList.remove('printing');
  }
  function madeAtText(d) {
    return d.toLocaleString('en-US', { month: 'numeric', day: 'numeric', year: '2-digit', hour: 'numeric', minute: '2-digit' });
  }
  async function printMap() {
    var map = window.SnowMapView, s = site(S.mapSite);
    if (!map || !s || mapPrinting || mapPrintOpen() || !window.SnowMapPrint) return;
    mapPrinting = true;
    if ($('mapprint')) $('mapprint').disabled = true;
    toast('Getting the map ready to print…');
    var items = window.SnowMapPrint.numbered((map._snow && map._snow.zones) || drawnZones()), img = null;
    try { img = await window.SnowMapPrint.capture(map, items, window.SnowMap.centroid); }
    catch (e) { if (window.console) console.error('Map picture failed:', e); }
    finally { mapPrinting = false; if ($('mapprint')) $('mapprint').disabled = false; }
    if (window.SnowMapView !== map || S.mapSite !== s.id) return; // left the map while it was made
    $('toast').style.display = 'none';
    await showMapPrint('Map of <span data-no-es>' + esc(s.name) + '</span>', [mapPage(s, items, img)]);
    if (!img) toast("The map picture couldn't be made. The zone list still prints.");
  }
  function mapPage(s, items, img, loadFailed) {
    return window.SnowMapPrint.pageHtml({ site: s, items: items, img: img, loadFailed: !!loadFailed, types: window.SnowMap.TYPES,
      concreteLabel: window.SnowMap.NEW_CONCRETE_LABEL, madeAt: madeAtText(new Date()) });
  }
  // The overlay (one at a time, Back closes it), then the phone's print once every picture is decoded: a page never
  // prints with an empty box.
  async function showMapPrint(labelHtml, pages) {
    var style = document.getElementById('printstyle');
    if (!style) { style = document.createElement('style'); style.id = 'printstyle'; document.head.appendChild(style); }
    style.textContent = window.SnowMapPrint.css;
    var box = document.createElement('div');
    box.id = 'printview';
    box.setAttribute('data-mapprint', '');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Print map');
    // The print screen's English | Español (Spanish everywhere, 11/25/26): the pages open in the phone's language.
    box.innerHTML = '<div id="printbar"><button id="mapPrintBack" class="small">‹ Back</button>' + SnowShiftUI.printLangBar(SnowShiftUI.phoneLang()) +
      '<span class="muted">' + labelHtml + '</span>' +
      '<button id="mapPrintNow" class="primary">Print</button></div>' +
      '<div id="printsheets">' + pages.join('\n') + '</div>';
    document.body.appendChild(box);
    SnowShiftUI.scopePages(box.querySelector('#printsheets'));
    document.body.classList.add('printing');
    syncHistory();
    box.scrollTop = 0;
    var pics = [].slice.call(box.querySelectorAll('.mp-img'));
    await Promise.all(pics.map(function (p) { return p.decode ? p.decode().catch(function () {}) : null; }));
    if (mapPrintBox() !== box) return;
    // An iPhone's Home Screen app ignores window.print(): there the pages become a PDF and Print hands it to the Share screen
    // (lib/pdfview.js, 12/16/26). Everywhere else the phone's print, as always.
    if (window.SnowPdfView && SnowPdfView.wanted()) SnowPdfView.attach(box, { name: pages.length > 1 ? 'Route maps.pdf' : 'Site map.pdf' });
    else window.print();
  }

  // ---------- Print maps for a route (Matt, 11/18/26) ----------
  // Every site on the route, in the route's order, one page each: the same page as Print on a site map. Each site is
  // drawn off screen at the page's size, framed on its zones (turned as Matt saved it), copied and let go before the
  // next, so one map at a time is ever held. A site's zones are asked for fresh; no answer, the copy kept on this
  // phone; neither, its page says the map could not be made and the rest still print. Leaving the Routes tab, or
  // opening a map, while it runs stops it quietly.
  var routePrintSeq = 0;
  async function printRouteMaps(routeId) {
    var r = S.routes.filter(function (x) { return x.id === routeId; })[0];
    if (!r || mapPrinting || mapPrintOpen() || !window.SnowMapPrint || !window.SnowMap) return;
    var ids = [];
    (r.site_ids || []).forEach(function (id) { var s = site(id); if (s && !s.archived && ids.indexOf(id) === -1) ids.push(id); });
    if (!ids.length) return;
    var seq = ++routePrintSeq, tab = S.tab, epoch = sessionSeq;
    function stale() { return seq !== routePrintSeq || S.tab !== tab || S.mapSite || epoch !== sessionSeq; }
    mapPrinting = true;
    var btns = [].slice.call(document.querySelectorAll('[data-printroute]'));
    btns.forEach(function (b) { b.disabled = true; });
    var host = document.createElement('div');
    // Off screen but laid out and painted (MapLibre needs a sized, visible box to draw into).
    host.style.cssText = 'position:fixed;left:-20000px;top:0;width:' + window.SnowMapPrint.PRINT_W + 'px;height:' + window.SnowMapPrint.PRINT_H + 'px;overflow:hidden;';
    host.setAttribute('aria-hidden', 'true');
    document.body.appendChild(host);
    var pages = [], missing = 0;
    try {
      for (var i = 0; i < ids.length; i++) {
        if (stale()) return;
        var s = site(ids[i]);
        toast('Getting map ' + (i + 1) + ' of ' + ids.length + ' ready… ' + s.name, [s.name]);
        var zones = null;
        try { zones = zonesOf(await API.call('getZones', { site_id: s.id }), s.id); } catch (e) { zones = null; }
        if (stale()) return;
        if (zones === null) {
          var live = siteZones(s.id), kept = Kept.withRings(s.id, live);
          zones = kept.length || !live.length ? kept : null;
        }
        if (zones && typeof CrewShiftLog !== 'undefined' && CrewShiftLog.crewZones) zones = CrewShiftLog.crewZones(zones, S.sites);
        var items = window.SnowMapPrint.numbered(zones || []), img = null;
        if (zones && zones.length) {
          host.innerHTML = '<div class="rp-map" style="position:absolute;inset:0"></div><div class="rp-legend"></div><div class="rp-warn"></div><div class="rp-sheet"></div>';
          var map = null;
          try {
            map = await window.SnowMap.open({ map: host.querySelector('.rp-map'), legend: host.querySelector('.rp-legend'), warn: host.querySelector('.rp-warn'), sheet: host.querySelector('.rp-sheet') },
              { name: s.name, map: { bearing: (s.map && s.map.bearing) || 0 } }, zones);
            var b = new window.maplibregl.LngLatBounds();
            zones.forEach(function (z) { z.ring.forEach(function (p) { b.extend(p); }); });
            map.fitBounds(b, { padding: 70, duration: 0, maxZoom: 20, bearing: (s.map && s.map.bearing) || 0 });
            img = await window.SnowMapPrint.capture(map, items, window.SnowMap.centroid, 8000, true);
          } catch (e) { if (window.console) console.error('Route map picture failed for ' + s.name + ':', e); }
          finally { if (map) map.remove(); host.innerHTML = ''; }
          if (!img) missing++;
        } else if (zones === null) missing++;
        pages.push(mapPage(s, items, img, zones === null));
      }
      if (stale()) return;
      $('toast').style.display = 'none';
      await showMapPrint('<span data-no-es>' + esc(r.name) + '</span>: ' + plural(pages.length, 'map'), pages);
      if (missing) toast(plural(missing, 'map') + " couldn't be made on this phone (no signal?). Their zone lists still print.");
    } finally {
      host.remove();
      mapPrinting = false;
      btns.forEach(function (b) { if (b.isConnected) b.disabled = false; });
    }
  }

  // ---------- roster (admin) ----------
  function worker(id) { return S.crew.filter(function (w) { return w.id === id; })[0]; }
  // How many of this person's phones have snow alerts on (admin sign-ins carry the count; none, no line).
  function pushLine(w) {
    var l = window.SnowPush && window.SnowPush.words ? window.SnowPush.words.crewLine(w) : null;
    return l ? '<p id="w_push">' + esc(l) + '</p>' : '';
  }
  function openWorker(id, extraHtml) {
    var w = worker(id); if (!w) return;
    function yn(v) { return v === true ? 'yes' : v === false ? 'no' : '<span class="muted">not set</span>'; }
    function names(ids) { var s = (ids || []).map(function (x) { return esc((worker(x) || { name: x }).name); }).join(', '); return s ? '<span data-no-es>' + s + '</span>' : '<span class="muted">none</span>'; }
    function typed(v) { return v ? '<span data-no-es>' + v + '</span>' : ''; }   // a person's own words (already escaped)
    // Emergency contact (roster-2, 10/7/26): theirs to fill from their own card, Matt's to see and correct here.
    // Lives in (roster-3, 10/8/26): Valley or Anchorage, theirs to say; Matt uses it to see who not to call in for a short night.
    var rows = [['Phone', typed(esc(w.phone)) || '<span class="muted">none</span>'],
      ['Lives in', w.home_area === 'valley' ? 'Valley' : w.home_area === 'anchorage' ? 'Anchorage' : '<span class="muted">not set</span>'],
      ['Emergency contact', typed(esc(SnowRosterUI.contactText(w))) || '<span class="muted">not set</span>']].concat(TRI.map(function (t) { return [t[1], yn(w[t[0]])]; }))
      // The dispatcher mark (Matt, 11/9/26): his to give; only admins ever get this screen, and the server sends crew and leads no
      // such field. It reads like its neighbours (yes / no / not set).
      .concat([['Dispatcher', yn(w.dispatch)], ['Operates', esc((w.can_operate || []).join(', ')) || '<span class="muted">none</span>'],
        ['Traits', typed(esc(w.traits)) || '<span class="muted">none</span>'], ['Weaknesses', typed(esc(w.weaknesses)) || '<span class="muted">none</span>'],
        ['Clearances', typed(esc(F.formatClearances(w.clearances))) || '<span class="muted">none</span>'],
        ['Rides with', w.rides_with ? typed(esc((worker(w.rides_with) || { name: w.rides_with }).name)) : '<span class="muted">nobody</span>'],
        ['Gear', w.gear === 'own' ? 'own' : w.gear === 'needs_issued' ? 'needs issued' : '<span class="muted">not set</span>'],
        ['Works well with', names(w.works_well_with)], ['Keep apart from', names(w.keep_apart_from)],
        ['Seasons', w.seasons == null ? '<span class="muted">not set</span>' : esc(w.seasons)]]);
    // A self-made card still waiting (roster self-service, 10/6/26): say so, and offer Add to crew here too.
    var waiting = w.pending === true ? '<div class="row"><span class="badge off">Waiting to be added</span>' + SnowRosterUI.addCrewButton(esc, w, 'primary') + '</div>' : '';
    // Place from the roster (Matt, 10/6/26): where tonight's Board has them, and the moves, right here.
    // A card still waiting to be added is not crew: no Place row.
    var b = SnowBoardUI.board(S), rb = routesById(), at = CrewBoard.whereIs(b, w.id);
    var liveR = S.routes.filter(function (r) { return !r.archived; }).sort(function (x, y) { return String(x.name).localeCompare(String(y.name), undefined, { numeric: true }); });
    var place = w.pending === true ? '' : '<div class="place"><div class="muted">Tonight: <b id="w_where">' + placeHtml(b, rb, w.id) + '</b></div>' +
      '<div class="row"><select id="w_route">' + option('', 'Pick a route…', !at) + liveR.map(function (r) { return option(r.id, r.name, !!at && at.route === r.id, true); }).join('') + '</select>' +
      '<button id="w_place">Place</button><button id="w_lead">Make lead</button>' + (at ? '<button id="w_unassign">Unassign</button>' : '') + '</div><div id="w_err" class="err"></div></div>';
    $('dlgIn').innerHTML = '<div class="who-head">' + avatar(w) + '<h2 data-no-es>' + esc(w.name) + '</h2></div>' + waiting + place + '<table>' +
      rows.map(function (r) { return '<tr><th>' + r[0] + '</th><td>' + r[1] + '</td></tr>'; }).join('') + '</table>' + pushLine(w) + (extraHtml || '') +
      // Crew stats (Matt, 11/19/26): this winter's numbers, read only when tapped, on the Roster's card only (the Board's card comes with
      // its own extra rows and gets none, the spec's non-goal). A card still waiting to be added is not crew: none.
      (w.pending === true || extraHtml ? '' : '<div class="stats"><button id="w_stats">Stats</button><div id="w_statsbox"></div></div>') +
      '<div class="row"><button id="w_edit" class="primary">Edit</button><button id="dlgClose">Close</button></div>';
    showDialog();
    $('w_edit').onclick = function () { editWorker(id); };
    if ($('w_stats')) $('w_stats').onclick = function () { SnowCrewStatsUI.load(boardCtx(), id, $('w_statsbox'), $('w_stats')); };
    // The move closes the card first: the roster redraws under the toast, and a slow save is never doubled from a stale card.
    function move(routeId, role) {
      if (role && !routeId) { $('w_err').textContent = 'Pick a route'; return; }
      closeDialog();
      SnowBoardUI.placeFromRoster(boardCtx(), id, routeId, role);
    }
    if ($('w_place')) $('w_place').onclick = function () { move($('w_route').value, 'member'); };
    if ($('w_lead')) $('w_lead').onclick = function () { move($('w_route').value || (at ? at.route : ''), 'lead'); };
    if ($('w_unassign')) $('w_unassign').onclick = function () { move(null, null); };
  }

  // Photos live inside the record as a ~160 px JPEG data URL (lib/rosterui.js makes it; the self-service card uses the same).
  function thumb(file) { return SnowRosterUI.thumb(file); }

  var btEditSeq = 0;   // one per editor opened: a BT-names read that comes back after another editor opened draws nothing
  async function editWorker(id) {
    var w = id ? JSON.parse(JSON.stringify(worker(id))) : { name: '', phone: '', rev: 0, can_operate: [], clearances: [] };
    if (!S.profiles) S.profiles = await askProfiles();
    // Only approved people can be linked. If the names couldn't load, the picker
    // is locked and the existing link is kept -- a phone-number fix on weak
    // signal must never unlink someone and lock them out.
    var loaded = !!S.profiles;
    var profiles = (S.profiles || []).filter(function (p) { return p.status === 'approved'; });
    var shown = !w.profile_id || profiles.some(function (p) { return String(p.id) === String(w.profile_id); });
    // The dispatcher row is off on one's own card (nobody changes their own mark; the server refuses it too).
    var ownMark = SnowRosterUI.ownCard(S.me, w);
    // The BT name row (crew hours, 12/8/26): which BuilderTrend names this card's hours are read under. Not on Matt's card (the card whose
    // sign-in is the admin's own name) nor on a Dispatcher card: no row, and no bt_names key in the save (the server keeps what is stored).
    // If the sign-in names did not load and the card has a sign-in, nobody can tell whether it is Matt's: no row either.
    var edSeq = ++btEditSeq, edEpoch = sessionSeq;
    var btStored = Array.isArray(w.bt_names) ? w.bt_names.slice() : [];
    var btProfile = S.profiles && w.profile_id ? S.profiles.filter(function (p) { return String(p.id) === String(w.profile_id); })[0] : null;
    var btShown = isAdmin() && w.dispatch !== true && (w.profile_id ? !!S.profiles && !(btProfile && btProfile.name === S.admin_name) : true);
    // state: 'loading' (the read is out: controls off, no line), 'ok', 'failed' (controls off, the line says so). unlinked = the read's names with no card.
    // The never-link list (12/11/26): `never` = the read's list, `busy` = the name a Never link / Take back is out for, `err` = its refusal.
    // The Link screen (Matt 12/12/26, "1 Match + check"): `ask` = the name a tap is asking about (nothing links until its Link), `shown` =
    // the pick list as drawn (look-alikes first), `neverShown` = Matt's "Never link a BT name…" section as drawn, `neverPickOpen` = that fold.
    var bt = { names: btStored.slice(), removed: [], unlinked: [], missing: [], state: 'loading', pick: false, never: [], neverOpen: false, busy: '', err: '', gone: {},
      ask: '', shown: [], neverShown: [], neverPickOpen: false };
    var BT_LIMIT = 'Most people have 1 BT name. Up to 4 if BT spells them more than one way.';
    // The card's name as it stands in the editor (typed or stored): the button, the look-alikes and the check all say it.
    function btCard() { var el = $('f_name'); return String(el ? el.value : (w.name || '')).trim(); }
    function btPool() {
      var seen = {};
      return bt.unlinked.concat(bt.removed).filter(function (n) { if (seen[n] || bt.names.indexOf(n) !== -1) return false; return (seen[n] = true); })
        .sort(function (a, b) { return a < b ? -1 : a > b ? 1 : 0; });
    }
    function btRowHtml() {
      var off = bt.state !== 'ok' ? ' disabled' : '', pool = btPool(), who = btCard(), full = bt.names.length >= 4;
      var ord = SnowHours.pickOrder(who, pool);
      bt.shown = ord.looks.concat(ord.rest);
      function pickRow(n) { return '<span class="btpickrow"><button type="button" data-btpick="' + bt.shown.indexOf(n) + '" data-no-es>' + esc(n) + '</button></span>'; }
      // Look-alikes on top under their heading, the rest under theirs; with no look-alike, one A-Z list and no heading.
      var list = ord.looks.length ? '<div class="btpickhead">Looks like this person</div>' + ord.looks.map(pickRow).join('') +
        (ord.rest.length ? '<div class="btpickhead">Other BT names</div>' + ord.rest.map(pickRow).join('') : '') : ord.rest.map(pickRow).join('');
      // A tap asks first, in place of the list, so no second tap can land on a name meanwhile. Every name sits in its own data-no-es
      // span (the whole run of 12/12/26: the card's name inside a translated line read as English left), so the words around it are
      // whole pieces with their own Spanish: the question, then the BT name on its own line under it.
      var ask = '<div id="f_btask" class="btask"><div class="btaskq">' + (who ? 'Link this BT name to <span data-no-es>' + esc(who) + '</span>?' : 'Link this BT name to this card?') + '</div>' +
        '<div class="btaskname" data-no-es>' + esc(bt.ask) + '</div>' +
        '<div class="btaskbtns"><button type="button" id="f_btyes" class="primary">Link</button><button type="button" id="f_btno">Cancel</button></div></div>';
      var chips = bt.names.map(function (n, i) {
        return '<span class="btchip"><span class="btname" data-no-es>' + esc(n) + '</span>' +
          (bt.state === 'ok' && bt.missing.indexOf(n) !== -1 ? '<span class="btmiss">not in BT\'s last two weeks</span>' : '') +
          '<button type="button" data-btunlink="' + i + '" aria-label="Unlink"' + off + '>×</button></span>';
      }).join('');
      return '<label>BT names</label><div id="f_btnames" class="btnames">' + (chips || '<span class="muted">None linked</span>') + '</div>' +
        '<div class="row"><button type="button" id="f_btlink"' + (off || full ? ' disabled' : '') + '>' + (who ? 'Link a BT name to <span data-no-es>' + esc(who) + '</span>…' : 'Link a BT name…') + '</button></div>' +
        (bt.pick || full ? '<div id="f_btlimit" class="muted">' + esc(BT_LIMIT) + '</div>' : '') +
        (bt.pick ? '<div id="f_btpick" class="btpick">' + (bt.ask ? ask : (list || '<span class="muted">No BT names to link</span>')) + '</div>' : '') +
        btNeverPickHtml() + btNeverFoldHtml() +
        (bt.err ? '<div id="f_bterr" class="err">' + esc(bt.err) + '</div>' : '') +
        (bt.state === 'failed' ? '<div id="f_btfail" class="muted">BT names couldn\'t load, so links stay as they are.</div>' : '');
    }
    // Matt only: Never link sits in its own closed section, never beside a name in the pick list (12/12/26), so a tap meant to link can
    // never list a name, nor the other way round. The names are the pick list's, A-Z, less any Matt took off this card and has not saved.
    function btNeverPickHtml() {
      if (!hubOwner() || bt.state !== 'ok') return '';
      bt.neverShown = btPool().filter(function (n) { return bt.removed.indexOf(n) === -1; });
      if (!bt.neverShown.length) return '';
      return '<details id="f_btneverpick"' + (bt.neverPickOpen ? ' open' : '') + '><summary>Never link a BT name…</summary><ul>' +
        bt.neverShown.map(function (n, i) {
          return '<li><span class="btname" data-no-es>' + esc(n) + '</span><button type="button" class="btnever" data-btnever="' + i + '"' + (bt.busy ? ' disabled' : '') + (bt.busy === n ? ' aria-busy="true"' : '') + '>Never link</button></li>';
        }).join('') + '</ul></details>';
    }
    // Matt only, and only when the list has names: a closed fold "Never linked (N)", each name with Take back. The count sits outside the words.
    function btNeverFoldHtml() {
      if (!hubOwner() || bt.state !== 'ok' || !bt.never.length) return '';
      return '<details id="f_btnever"' + (bt.neverOpen ? ' open' : '') + '><summary><span>Never linked</span> (' + bt.never.length + ')</summary><ul>' +
        bt.never.map(function (n, i) {
          return '<li><span class="btname" data-no-es>' + esc(n) + '</span><button type="button" data-bttake="' + i + '"' + (bt.busy ? ' disabled' : '') + (bt.busy === n ? ' aria-busy="true"' : '') + '>Take back</button></li>';
        }).join('') + '</ul></details>';
    }
    // One setBtNever call: not part of the card's Save. Busy while out; a reply after the editor closed, changed or signed out draws nothing.
    async function btNeverSet(name, flag) {
      if (bt.busy) return;
      bt.busy = name; bt.err = ''; drawBt();
      var r = await API.call('setBtNever', { name: name, never: flag });
      if (edSeq !== btEditSeq || edEpoch !== sessionSeq || !$('dlg').open || !$('f_btrow')) return;
      if (r && r.code === 'signin') { closeDialog(); return showSignIn(r.reason); }
      if (!r || !r.ok) { bt.busy = ''; bt.err = (r && r.reason) || 'Not saved.'; return drawBt(); }
      bt.never = Array.isArray(r.never) ? r.never.filter(function (n) { return typeof n === 'string'; }) : [];
      if (flag) { bt.gone[name] = true; bt.unlinked = bt.unlinked.filter(function (n) { return n !== name; }); bt.removed = bt.removed.filter(function (n) { return n !== name; }); if (bt.ask === name) bt.ask = ''; }
      else {
        // The name goes back to the pick list if the pull holds it: only the server's read knows, so ask it again.
        var again = await API.read('getWeekHours', {});
        if (edSeq !== btEditSeq || edEpoch !== sessionSeq || !$('dlg').open || !$('f_btrow')) return;
        if (again && again.ok) bt.unlinked = (again.unlinked || []).filter(function (n) { return typeof n === 'string'; });
        else if (bt.gone[name] && bt.unlinked.indexOf(name) === -1) bt.unlinked.push(name);
        delete bt.gone[name];
      }
      bt.busy = ''; drawBt();
    }
    function drawBt() {
      var row = $('f_btrow'); if (!row) return;
      var nd = $('f_btnever'); if (nd) bt.neverOpen = nd.open;
      var np = $('f_btneverpick'); if (np) bt.neverPickOpen = np.open;
      row.innerHTML = btRowHtml();
      $('f_btlink').onclick = function () { bt.pick = !bt.pick; bt.ask = ''; drawBt(); };
      Array.prototype.forEach.call(row.querySelectorAll('[data-btunlink]'), function (b) {
        b.onclick = function () { var n = bt.names.splice(Number(b.dataset.btunlink), 1)[0]; if (btStored.indexOf(n) !== -1 && bt.removed.indexOf(n) === -1) bt.removed.push(n); drawBt(); };
      });
      // A tap on a name only asks; Link links it (closing the list, as a tap used to), Cancel goes back to the list.
      Array.prototype.forEach.call(row.querySelectorAll('[data-btpick]'), function (b) {
        b.onclick = function () { bt.ask = bt.shown[Number(b.dataset.btpick)] || ''; bt.err = ''; drawBt(); };
      });
      if ($('f_btyes')) $('f_btyes').onclick = function () {
        if (bt.ask && bt.names.indexOf(bt.ask) === -1 && bt.names.length < 4) bt.names.push(bt.ask);
        bt.ask = ''; bt.pick = false; bt.err = ''; drawBt();
      };
      if ($('f_btno')) $('f_btno').onclick = function () { bt.ask = ''; drawBt(); };
      Array.prototype.forEach.call(row.querySelectorAll('[data-btnever]'), function (b) {
        b.onclick = function () { btNeverSet(bt.neverShown[Number(b.dataset.btnever)], true); };
      });
      Array.prototype.forEach.call(row.querySelectorAll('[data-bttake]'), function (b) {
        b.onclick = function () { btNeverSet(bt.never[Number(b.dataset.bttake)], false); };
      });
    }
    function tri(key, label, off) { var v = F.formatTri(w[key]); return '<label>' + label + '</label><select id="f_' + key + '"' + (off ? ' disabled' : '') + '>' + option('', 'not set', v === '') + option('yes', 'yes', v === 'yes') + option('no', 'no', v === 'no') + '</select>'; }
    var others = S.crew.filter(function (o) { return o.id !== w.id && !o.archived; }).sort(byName);
    function checks(key) {
      return others.map(function (o) {
        return '<label class="inline"><input type="checkbox" data-list="' + key + '" value="' + esc(o.id) + '"' + ((w[key] || []).indexOf(o.id) !== -1 ? ' checked' : '') + '><span data-no-es>' + esc(o.name) + '</span></label>';
      }).join('') || '<span class="muted">nobody else yet</span>';
    }
    $('dlgIn').innerHTML = '<h2>' + (id ? 'Edit <span data-no-es>' + esc(w.name) + '</span>' : 'Add worker') + '</h2>' +
      '<label>Name</label><input id="f_name" value="' + esc(w.name) + '">' +
      '<label>Phone</label><input id="f_phone" type="tel" value="' + esc(w.phone) + '">' +
      '<label>Emergency contact: name</label><input id="f_emergency_name" value="' + esc(w.emergency_name) + '" maxlength="60">' +
      '<label>Emergency contact: phone</label><input id="f_emergency_phone" type="tel" value="' + esc(w.emergency_phone) + '" maxlength="30">' +
      '<label>Where they live</label><select id="f_home_area">' + option('', 'not set', !w.home_area) + option('valley', 'Valley', w.home_area === 'valley') +
        option('anchorage', 'Anchorage', w.home_area === 'anchorage') + '</select>' +
      '<label>Sign-in (Titan Inventory name)</label><select id="f_profile"' + (loaded ? '' : ' disabled') + '>' + option('', 'No sign-in yet', !w.profile_id) +
        (shown ? '' : option(w.profile_id, 'Current link (#' + w.profile_id + ', not approved right now)', true)) +
        profiles.map(function (p) { return option(p.id, p.name, String(w.profile_id) === String(p.id), true); }).join('') + '</select>' +
        (loaded ? '' : '<div class="muted">Names couldn\'t load, so the sign-in link stays as it is.</div>') +
      '<label>Photo</label><input id="f_photo" type="file" accept="image/*"><div class="muted" id="f_photo_msg">' + (w.photo_thumb ? 'Has a photo' : 'No photo') + '</div>' +
      TRI.map(function (t) { return tri(t[0], t[1]); }).join('') +
      tri('dispatch', 'Dispatcher' + (ownMark ? ' <span class="muted">(your own card)</span>' : ''), ownMark) +
      (btShown ? '<div id="f_btrow">' + btRowHtml() + '</div>' : '') +
      '<label>Can operate</label>' + OPERATE.map(function (o) { return '<label class="inline"><input type="checkbox" data-op value="' + o + '"' + ((w.can_operate || []).indexOf(o) !== -1 ? ' checked' : '') + '>' + o + '</label>'; }).join('') +
      '<label>Clearances, one per line: SITE | yes/no | cleared date | expires (YYYY-MM-DD)</label><textarea id="f_clearances" rows="3">' + esc(F.formatClearances(w.clearances)) + '</textarea>' +
      // The Crew Board's fields (moved in 10/1/26). All private; all start empty.
      '<label>Rides with</label><select id="f_rides_with">' + option('', 'nobody', !w.rides_with) +
        others.map(function (o) { return option(o.id, o.name, w.rides_with === o.id, true); }).join('') + '</select>' +
      '<label>Gear</label><select id="f_gear">' + option('', 'not set', !w.gear) + option('own', 'own', w.gear === 'own') +
        option('needs_issued', 'needs issued', w.gear === 'needs_issued') + '</select>' +
      '<label>Works well with</label>' + checks('works_well_with') +
      '<label>Keep apart from</label>' + checks('keep_apart_from') +
      '<label>Seasons with Titan</label><input id="f_seasons" inputmode="numeric" value="' + (w.seasons == null ? '' : esc(w.seasons)) + '">' +
      // The line on their crew card (11/24/26): theirs to write, Matt may correct it. 40 characters at most; the server refuses longer.
      '<label>Their line</label><input id="f_card_line" maxlength="40" value="' + esc(w.card_line) + '">' +
      '<label>Traits</label><textarea id="f_traits" rows="2">' + esc(w.traits) + '</textarea>' +
      '<label>Weaknesses</label><textarea id="f_weaknesses" rows="2">' + esc(w.weaknesses) + '</textarea>' +
      '<div id="f_err" class="err"></div><div class="row"><button id="f_save" class="primary">Save</button>' +
      (id ? '<button id="f_archive">Archive</button>' : '') + '<button id="dlgClose">Cancel</button></div>';
    showDialog();
    if (btShown) {
      drawBt();
      // One read per open, fresh: nothing kept. A reply that comes after this editor closed, after another opened or after sign-out draws nothing.
      (async function () {
        var r = await API.read('getWeekHours', {});
        if (edSeq !== btEditSeq || edEpoch !== sessionSeq || !$('dlg').open || !$('f_btrow')) return;
        if (r && r.code === 'signin') { closeDialog(); return showSignIn(r.reason); }
        if (!r || !r.ok) bt.state = 'failed';
        else {
          bt.state = 'ok'; bt.unlinked = (r.unlinked || []).filter(function (n) { return typeof n === 'string'; });
          bt.never = (r.never || []).filter(function (n) { return typeof n === 'string'; });
          var me = (r.people || []).filter(function (p) { return p.crew_id === w.id; })[0];
          bt.missing = me && Array.isArray(me.missing_names) ? me.missing_names : [];
        }
        drawBt();
      })();
    }
    // The button and the look-alikes follow the name as it is typed.
    if (btShown) $('f_name').addEventListener('input', function () { if (edSeq === btEditSeq && $('f_btrow')) drawBt(); });
    $('f_photo').onchange = async function () {
      var file = this.files[0]; if (!file) return;
      try { w.photo_thumb = await thumb(file); $('f_photo_msg').textContent = 'Photo ready. Save to keep it.'; }
      catch (e) { $('f_photo_msg').textContent = "That file isn't a photo this phone can read."; }
    };
    $('f_save').onclick = async function () {
      var cl = F.parseClearances($('f_clearances').value);
      if (cl.errors.length) { $('f_err').textContent = cl.errors.join(' · '); return; }
      var seasons = $('f_seasons').value.trim();
      if (seasons && !/^\d+$/.test(seasons)) { $('f_err').textContent = 'Seasons must be a whole number'; return; }
      function listed(key) { return Array.prototype.map.call(document.querySelectorAll('#dlgIn input[data-list="' + key + '"]:checked'), function (i) { return i.value; }); }
      var rec = Object.assign({}, w, {
        rides_with: $('f_rides_with').value || null, gear: $('f_gear').value || null, seasons: seasons === '' ? null : Number(seasons),
        works_well_with: listed('works_well_with'), keep_apart_from: listed('keep_apart_from'), name: $('f_name').value.trim(), phone: $('f_phone').value.trim(), profile_id: $('f_profile').disabled ? (w.profile_id || null) : ($('f_profile').value || null),
        emergency_name: $('f_emergency_name').value.trim(), emergency_phone: $('f_emergency_phone').value.trim(),
        home_area: $('f_home_area').value || null, card_line: $('f_card_line').value.trim() || null,
        clearances: cl.list, traits: $('f_traits').value, weaknesses: $('f_weaknesses').value,
        can_operate: Array.prototype.map.call(document.querySelectorAll('#dlgIn input[data-op]:checked'), function (i) { return i.value; }) });
      TRI.forEach(function (t) { rec[t[0]] = F.parseTri($('f_' + t[0]).value); });
      // saveCrew replaces the whole record, so the mark always goes back: as it came unless it was changed here. A disabled select
      // still holds its value, so one's own card sends the mark as it is and the server sees no change.
      rec.dispatch = F.parseTri($('f_dispatch').value);
      // push_phones is the sign-in's count of this person's phones with alerts on (admins only), never part of the card: not saved.
      delete rec.push_phones;
      // bt_names goes back only when the row was shown (the list as it stands: the stored one if nothing was touched, or the read failed).
      if (btShown) rec.bt_names = bt.names.slice(); else delete rec.bt_names;
      await save('saveCrew', rec, 'crew', $('f_err'));
    };
    if ($('f_archive')) $('f_archive').onclick = function () { archive('archiveCrew', w, 'crew', $('f_err')); };
  }

  // One save path for every record: send the rev it was edited from; only a
  // confirmed reply changes what is on screen. A refusal leaves the old record.
  // One write path for every record. Only one write at a time: a second tap on
  // a slow Apps Script call must not create a duplicate record.
  var busy = false;
  async function write(action, payload, list, errEl, done) {
    if (busy) return false;
    busy = true;
    try {
      var r = await API.call(action, payload);
      if (!r.ok) {
        // Session died mid-edit: say so on the sign-in screen, never a blank one.
        if (r.code === 'signin') { closeDialog(); showSignIn(r.reason); return false; }
        errEl.textContent = r.reason || 'Not saved.';
        // Someone else saved first: fetch the latest so the next attempt carries the new rev.
        if (r.code === 'conflict') refresh();
        return false;
      }
      // A crew record comes back without the sign-in's phone count (it is never saved): the one on screen stays with it.
      var was = S[list].filter(function (x) { return x.id === r.record.id; })[0], rec = r.record;
      if (list === 'crew' && was && typeof was.push_phones === 'number' && rec.push_phones === undefined) rec = Object.assign({}, rec, { push_phones: was.push_phones });
      S[list] = S[list].filter(function (x) { return x.id !== rec.id; }).concat([rec]);
      closeDialog(); render(); toast.apply(null, Array.isArray(done) ? done : [done]);   // done: a message, or [message, names] (holdNames)
      return true;
    } finally { busy = false; }
  }
  function save(action, rec, list, errEl) { return write(action, { record: rec }, list, errEl, 'Saved'); }
  function archive(action, rec, list, errEl) { return write(action, { id: rec.id, rev: rec.rev }, list, errEl, 'Archived'); }

  // Restore a site, a route or a crew card from the Archived list (Matt, 10/10/26; crew cards 11/27/26): the id and the rev it was archived at, nothing
  // else. Every Restore button is off while one is on the way (one write at a time, and a second tap must not send a
  // second restore); they come back if it was refused. The refusal's own words go to the toast, as a roster save's do;
  // a stale rev reads the newest copy (write() does that), so the next tap carries it. On ok the record replaces the
  // archived one and the lists are drawn again, the site in its customer group, the card in the Crew grid (or, a waiting
  // card, in Waiting to be added).
  var RESTORE = { site: ['sites', 'restoreSite'], route: ['routes', 'restoreRoute'], crew: ['crew', 'restoreCrew'] };
  async function restoreRecord(btn) {
    var p = btn.dataset.restore.split(':'), how = RESTORE[p[0]];
    if (!how) return;
    var list = how[0], rec = S[list].filter(function (x) { return x.id === p[1]; })[0];
    if (!rec || !isAdmin()) return;
    function buttons(off) { Array.prototype.forEach.call(document.querySelectorAll('[data-restore]'), function (b) { b.disabled = off; }); }
    buttons(true);
    (S.archOpen || (S.archOpen = {}))[list] = true; // the list was open to be tapped: it stays open when redrawn
    var ok = await write(how[1], { id: rec.id, rev: rec.rev }, list, toastErr, 'Restored');
    if (!ok) buttons(false);
  }

  // ---------- Hub keys (12/4/26) ----------
  // A manager's dashboard reads Shovel Command with a key of its own (hubkeys.js on the server). Matt's Roster ends with this box:
  // Make key, one row per live key with Cancel key, a closed Cancelled (n) list. Matt only (an admin by his own name: a dispatcher
  // does not get it). The list rides API.read; make and cancel ride API.call. A made key is in the reply once: it goes into a
  // read-only field in the dialog and nowhere else, and closing the dialog empties the dialog (the 'close' listener above).
  var hubKeyShown = false, hubWriting = false, hubLoading = false;
  function hubOwner() { return SnowHubKeys.isOwner(S.me, S.admin_name); }
  function hubBoxHtml() {
    if (!hubOwner()) return '';
    var d = $('hk_cancelled'); if (d) S.hubOpen = d.open;
    return '<div id="hubbox">' + SnowHubKeys.boxHtml(S.hubKeys || null, new Date(), { cancelledOpen: !!S.hubOpen }) + '</div>';
  }
  function drawHubBox() { var b = $('hubbox'); if (b && hubOwner()) { var d = $('hk_cancelled'); if (d) S.hubOpen = d.open; b.innerHTML = SnowHubKeys.boxHtml(S.hubKeys || null, new Date(), { cancelledOpen: !!S.hubOpen }); } }
  async function loadHubKeys() {
    if (!hubOwner() || hubLoading) return;
    hubLoading = true;
    try {
      var r = await API.read('getHubKeys', {});
      if (r && r.ok) S.hubKeys = r.keys || []; else if (!S.hubKeys) S.hubKeys = null;   // a failed read leaves the box with its button and no list
    } catch (e) { if (!S.hubKeys) S.hubKeys = null; }
    finally { hubLoading = false; S.hubAt = Date.now(); }
    drawHubBox();
  }
  function hubMakeDialog() {
    $('dlgIn').innerHTML = '<h2>Make key</h2><input id="hk_name" placeholder="Name, e.g. Plow office hub" autocomplete="off" autocapitalize="off" spellcheck="false">' +
      '<div id="hk_err" class="err"></div><div class="row"><button id="hk_go" class="primary">Make key</button><button id="dlgClose">Cancel</button></div>';
    showDialog();
    $('hk_name').focus({ preventScroll: true });
  }
  async function hubMake() {
    if (hubWriting) return;
    hubWriting = true;
    var go = $('hk_go'); go.disabled = true; $('hk_err').textContent = '';
    try {
      var r = await API.call('makeHubKey', { name: $('hk_name').value });
      if (!r.ok) {
        if (r.code === 'signin') { closeDialog(); showSignIn(r.reason); return; }
        if ($('dlg').open && $('hk_go') === go) { $('hk_err').textContent = r.reason || 'Not saved.'; go.disabled = false; }   // inside the dialog: a toast would sit under it
        else toast(r.reason || 'Not saved.');   // the dialog was closed (or is another one) while the make was out
        return;
      }
      S.hubKeys = [{ id: r.hub.id, name: r.hub.name, made_at: r.hub.made_at, made_by: r.hub.made_by, last_used: null, calls_today: 0, cancelled_at: null }].concat(S.hubKeys || []);
      drawHubBox();
      // Where may the key be written? Only into a dialog that is still the make form. If Matt closed the dialog while the make was
      // out, show the key in a fresh one; if another dialog is open now, keep the key out of the page altogether (a key left in a
      // closed dialog's DOM would sit there with no close event to clear it).
      if (!$('dlg').open || $('hk_go') === go) {
        showKeyDialog(r);
      } else {
        toast('Key made but not shown: cancel it and make another');
      }
    } finally { hubWriting = false; }
  }
  function showKeyDialog(r) {
    hubKeyShown = true;   // the dialog's 'close' listener empties it (the key is in no other place)
    $('dlgIn').innerHTML = '<h2 data-no-es>' + esc(r.hub && r.hub.name) + '</h2><input id="hk_key" readonly spellcheck="false" autocomplete="off" value="' + esc(r.key) + '">' +
      '<p class="muted">Copy it now. It won\'t be shown again.</p><div class="row"><button id="hk_copy" class="primary">Copy</button><button id="dlgClose">Close</button></div>';
    showDialog();
    $('hk_key').select();
  }
  async function hubCopy() {
    var f = $('hk_key'), b = $('hk_copy');
    if (!f) return;
    f.select();
    try { await navigator.clipboard.writeText(f.value); b.textContent = 'Copied'; }
    catch (e) { try { if (document.execCommand('copy')) b.textContent = 'Copied'; } catch (e2) { /* the field is selected: a long press copies it */ } }
  }
  function hubCancelDialog(id) {
    var k = (S.hubKeys || []).filter(function (x) { return x.id === id; })[0];
    if (!k) return;
    $('dlgIn').innerHTML = '<h2>Cancel key</h2><p><span data-no-es>' + esc(k.name) + '</span> stops working at once.</p><div id="hk_err" class="err"></div>' +
      '<div class="row"><button id="hk_confirm" class="primary" data-hk="' + esc(id) + '">Cancel key</button><button id="hk_back">Back</button></div>';
    showDialog();
  }
  async function hubCancel() {
    if (hubWriting) return;
    hubWriting = true;
    var b = $('hk_confirm'), id = b.dataset.hk; b.disabled = true; $('hk_err').textContent = '';
    try {
      var r = await API.call('cancelHubKey', { id: id });
      if (!r.ok) {
        if (r.code === 'signin') { closeDialog(); showSignIn(r.reason); return; }
        $('hk_err').textContent = r.reason || 'Not saved.';
        b.disabled = false;
        return;
      }
      closeDialog();
      // The row moves at once: the follow-up read may be in flight already, or may fail.
      (S.hubKeys || []).forEach(function (k) { if (k.id === id && !k.cancelled_at) k.cancelled_at = new Date().toISOString(); });
      drawHubBox();
    } finally { hubWriting = false; }
    await loadHubKeys();
  }

  async function refresh() {
    var r = await API.call('bootstrap', { slim: true }); // as load(): no outlines, one point per site
    if (r.ok) { S.me = r.me; S.admin_name = r.admin_name || ''; S.sites = r.sites; S.routes = r.routes; S.crew = r.crew; S.zones = r.zones || []; S.points = r.points || {};
      takePush(r);
      S.moves = r.moves || []; S.callouts = r.callouts || []; S.gear = r.gear || []; S.post = r.post || null; S.card = r.card || null; render(); }
  }

  // ---------- sites and routes (admin) ----------
  // A number box Matt decides: blank is null (never 0); a number is sent as a number. Anything else
  // is sent as typed, so the server refuses it in its own words: the phone invents no rule of its own.
  function numShown(v) { return v === null || v === undefined ? '' : String(v); }
  function numBox(raw) {
    raw = String(raw).trim();
    if (raw === '') return null;
    var n = Number(raw);
    return isFinite(n) ? n : raw;
  }
  function editSite(id) {
    var s = id ? JSON.parse(JSON.stringify(site(id))) : { name: '', address: '', materials_needed: '', notes: '', rev: 0 };
    var units = s.units || {};
    $('dlgIn').innerHTML = '<h2>' + (id ? 'Edit <span data-no-es>' + esc(s.name) + '</span>' : 'Add site') + '</h2>' +
      '<label>Name</label><input id="s_name" value="' + esc(s.name) + '"><label>Address</label><input id="s_addr" value="' + esc(s.address) + '">' +
      '<label>Customer (groups the Sites tab, e.g. ANTHC), blank if not set</label><input id="s_cust" value="' + esc(s.customer) + '" maxlength="40">' +
      // The site's BuilderTrend job name (btpanel-1): blank until Matt types it; a site saved before this has no key, so undefined shows empty.
      '<label for="s_btjob">BT job name (as BuilderTrend lists it), blank if not set</label><input id="s_btjob" value="' + esc(s.bt_job) + '" maxlength="120">' +
      '<label>Needs clearance (e.g. JBER), blank if none</label><input id="s_clear" value="' + esc(s.needs_clearance) + '">' +
      '<label>Materials needed (shown to the crew on the map)</label><input id="s_mat" value="' + esc(s.materials_needed) + '" placeholder="e.g. 2-4 bags IceMelt">' +
      // Callouts and day order (Matt, 10/4/26): his numbers, blank until he types them. A site saved
      // before these existed has no key at all: undefined shows as an empty box, never "undefined".
      '<label for="s_callout">Callout depth (inches), blank = no nudge</label><input id="s_callout" type="text" inputmode="decimal" autocomplete="off" value="' + esc(numShown(s.callout_in)) + '">' +
      '<label for="s_rank">Day rank (1 = first on day shift), blank = by choice</label><input id="s_rank" type="text" inputmode="numeric" autocomplete="off" value="' + esc(numShown(s.day_rank)) + '">' +
      // Bobcat and Snowrator stay at a site, so the site carries their unit numbers (they print on the
      // route sheet). Blank until Matt types them; never a made-up number.
      '<label>Bobcat unit # (blank if none; more than one: BC5, BT13)</label><input id="s_bobcat" value="' + esc(units.bobcat) + '" maxlength="60">' +
      '<label>Snowrator unit # (blank if none; more than one: SR1, SR2)</label><input id="s_snowrator" value="' + esc(units.snowrator) + '" maxlength="60">' +
      '<label>Notes</label><textarea id="s_notes" rows="3">' + esc(s.notes) + '</textarea>' +
      // Curbs for the crew (Matt, 11/13/26): off = the site's curb lines stay on Matt's map and are left out of everything the crew sees.
      '<label class="inline"><input type="checkbox" id="s_crew_curbs"' + ((typeof CrewShiftLog !== 'undefined' && CrewShiftLog.crewCurbs ? CrewShiftLog.crewCurbs(s) : s.crew_curbs === true) ? ' checked' : '') + '> Curbs for the crew</label>' +
      '<div class="muted">Off: the curbs stay on your map, the crew doesn\'t see them</div>' +
      '<div id="s_err" class="err"></div><div class="row"><button id="s_save" class="primary">Save</button>' + (id ? '<button id="s_archive">Archive</button>' : '') + '<button id="dlgClose">Cancel</button></div>';
    showDialog();
    // Both fields are always sent, blank when blank: the server keeps stored units only when none are
    // sent at all, so this is how Matt clears one on purpose.
    $('s_save').onclick = function () {
      save('saveSite', Object.assign({}, s, { name: $('s_name').value.trim(), address: $('s_addr').value.trim(), materials_needed: $('s_mat').value.trim(), needs_clearance: $('s_clear').value.trim() || null, customer: $('s_cust').value.trim(), bt_job: $('s_btjob').value.trim(), notes: $('s_notes').value,
        callout_in: numBox($('s_callout').value), day_rank: numBox($('s_rank').value),
        units: { bobcat: $('s_bobcat').value.trim(), snowrator: $('s_snowrator').value.trim() }, crew_curbs: $('s_crew_curbs').checked }), 'sites', $('s_err'));
    };
    if ($('s_archive')) $('s_archive').onclick = function () { archive('archiveSite', s, 'sites', $('s_err')); };
  }

  function editRoute(id) {
    var r = id ? JSON.parse(JSON.stringify(S.routes.filter(function (x) { return x.id === id; })[0])) : { name: '', site_ids: [], rev: 0 };
    // The Add sites view's own state lives here, in the editor, so it survives going to the pick view and back and a new editor starts clean
    // (Matt, 11/15/26): the ticks in the order they were made, the search and customer button, and how many the last Add ticked brought in.
    // Memory only, never localStorage; the dialog closing ends it with the editor. poff: the Not on a route button (route marks, 11/27/26).
    var ticks = [], pq = '', pcust = null, poff = false, added = 0;
    function draw() {
      $('dlgIn').innerHTML = '<h2>' + (id ? 'Edit <span data-no-es>' + esc(r.name) + '</span>' : 'Add route') + '</h2><label>Name</label><input id="r_name" value="' + esc(r.name) + '">' +
        '<label>Sites, in driving order</label><div id="r_hint" class="muted">To rename a site, use its Edit on the Sites tab.</div>' +
        // Above the list, so it is in reach however long the route gets (a 65-site route is a long list).
        // Ticks left behind by Back stay (the spec), but Save sends the route without them: the same slot says so while there are any. Add ticked
        // clears the ticks and sets `added`, and the pick view sets `added` to 0, so at most one of the two lines is ever drawn.
        '<div class="row"><button id="r_pick">Add sites…</button>' + (added ? '<span id="r_added" class="muted" role="status">' + added + ' added</span>' : '') +
        (ticks.length ? '<span id="r_ticked" class="muted" role="status">' + ticks.length + ' ticked, not added yet</span>' : '') + '</div>' +
        '<ol class="sitelist edit">' + r.site_ids.map(function (sid, i) {
          var s = site(sid);
          return '<li><span><span data-no-es>' + esc(s ? s.name : sid) + '</span>' + addrTag(s) + '</span><button class="small" data-up="' + i + '" aria-label="Move up"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
            '<button class="small" data-down="' + i + '" aria-label="Move down"' + (i === r.site_ids.length - 1 ? ' disabled' : '') + '>↓</button><button class="small" data-del="' + i + '" aria-label="Remove">✕</button></li>';
        }).join('') + '</ol>' +
        '<div id="r_err" class="err"></div><div class="row"><button id="r_save" class="primary">Save</button>' + (id ? '<button id="r_archive">Archive</button>' : '') + '<button id="dlgClose">Cancel</button></div>';
      $('r_name').oninput = function () { r.name = this.value; };
      $('r_save').onclick = function () { save('saveRoute', Object.assign({}, r, { name: $('r_name').value.trim() }), 'routes', $('r_err')); };
      if ($('r_archive')) $('r_archive').onclick = function () { archive('archiveRoute', r, 'routes', $('r_err')); };
    }

    // ---- the Add sites view: the same dialog drawn a second way ----
    // The sites not yet on the route, grouped and searched by lib/grouplist.js (the Sites tab reads the same). The search box and the customer
    // buttons sit OUTSIDE #pick_list and the bar at the bottom is never rebuilt: a key, a tick or a tap changes only what it must, so the box
    // keeps its focus and its caret and a tapped button stays under the finger. #pick_scroll is the one scroller; the bar sits under it, not
    // over it, so it can never cover the last row.
    function each(sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); }
    // The routes each site is on (route marks) are read from S.routes as saved, this route left out, and travel with the answer so the
    // rows' lines and the Not on a route button read the same lookup.
    function pickRes() {
      var routesOf = SnowGroupList.routeMarks(S.routes, { skip: r.id });
      var res = SnowGroupList.group(S.sites, { query: pq, customer: pcust, exclude: r.site_ids, routesOf: routesOf, offRoute: poff });
      res.routesOf = routesOf;
      return res;
    }
    function tickSet() { var on = {}; ticks.forEach(function (sid) { on['i:' + sid] = true; }); return on; }
    // All carries data-pickany, so a customer that is actually named * (its own button, the same data-pickcust="*") is never taken for it.
    // Then the Not on a route button (route marks, 11/27/26), counted like a customer button (whatever the search and the customer say),
    // with or without customer buttons; none when every site left is on a route.
    function pickChipsHtml(res) {
      var cust = res.chips.length <= 1 ? '' : // one customer, or none, is no choice
        '<button data-pickcust="*" data-pickany aria-pressed="' + (pcust === null) + '">All <b>' + res.total + '</b></button>' + res.chips.map(function (c) {
          return '<button data-pickcust="' + esc(c.key) + '" aria-pressed="' + (pcust === c.key) + '">' + (c.key ? '<span data-no-es>' + esc(c.label) + '</span>' : esc(c.label)) + ' <b>' + c.count + '</b></button>';
        }).join('');
      return cust + (res.off ? '<button id="pick_off" aria-pressed="' + poff + '">Not on a route <b>' + res.off + '</b></button>' : '');
    }
    // Route marks: under each row's name and address, the routeLine of the live routes the site is already on, read from the routes as
    // saved and leaving out this route (pickRes): its saved list is not the one on screen, and its sites are not offered anyway.
    function pickListHtml(res) {
      if (!res.groups.length) return '<p id="pick_nomatch" class="muted">No sites match</p><div class="row"><button id="pick_reset">Clear</button></div>';
      var bars = res.chips.length > 1, on = tickSet(), routesOf = res.routesOf;
      return res.groups.map(function (g) {
        var n = 0;
        return '<div data-grp="' + esc(g.key) + '">' +
          (bars || g.key ? '<div class="grp-bar"><h2 class="site-group"' + (g.key ? ' data-no-es' : '') + '>' + esc(g.label) + '</h2><span class="grp-count">' + g.showing + '</span>' +
            '<button class="small" data-pickall="' + esc(g.key) + '">Tick all</button></div>' : '') +
          g.items.map(function (it) {
            if (it.letter) return '<div class="grp-letter" data-no-es>' + esc(it.letter) + '</div>';
            var s = it.site;
            return '<label class="grp-row' + (n++ % 2 ? ' grp-alt' : '') + '" data-pick="' + esc(s.id) + '"><input type="checkbox"' + (on['i:' + s.id] ? ' checked' : '') + '>' +
              '<span class="grp-text"><span class="grp-name" data-no-es><span class="grp-site">' + esc(s.name) + '</span>' + (s.address ? '<span class="muted site-addr">' + esc(s.address) + '</span>' : '') + '</span>' +
              routeLine(routesOf(s.id)) + '</span></label>';
          }).join('') + '</div>';
      }).join('');
    }
    // The tick boxes, each bar's Tick all / Untick all, the bar at the bottom and its "N hidden" line, from the ticks as they stand. In place:
    // a tapped button keeps its focus. A button that has gone off (Clear ticks with nothing left) hands the focus to the list.
    function markPick(res) {
      res = res || pickRes();
      var on = tickSet(), whole = {}, shown = [];
      res.groups.forEach(function (g) {
        var all = true;
        g.items.forEach(function (it) { if (it.site) { shown.push(it.site.id); if (!on['i:' + it.site.id]) all = false; } });
        whole['k:' + g.key] = all;
      });
      each('#pick_list [data-pick] input', function (box) { box.checked = !!on['i:' + box.closest('[data-pick]').dataset.pick]; });
      each('#pick_list [data-pickall]', function (b) { b.textContent = whole['k:' + b.dataset.pickall] ? 'Untick all' : 'Tick all'; });
      var n = ticks.length, hid = SnowGroupList.hidden(ticks, shown), why = [];
      if (pq.trim()) why.push('search');
      if (pcust !== null) why.push('the customer button');
      if (poff) why.push('the Not on a route button');
      $('pick_add').textContent = 'Add ticked (' + n + ')';
      $('pick_add').disabled = $('pick_clear').disabled = n === 0;
      $('pick_hidden').hidden = hid === 0;
      // "search and X", or with all three "search, X and Y"
      $('pick_hidden').textContent = hid ? hid + ' hidden by ' + (why.length > 2 ? why.slice(0, -1).join(', ') + ' and ' + why[why.length - 1] : why.join(' and ')) : '';
      var a = document.activeElement;
      if (!a || a === document.body || a.disabled) $('pick_scroll').focus({ preventScroll: true });
    }
    function markPickChips() {
      each('#pick_chips [data-pickcust]', function (b) {
        b.setAttribute('aria-pressed', String(b.hasAttribute('data-pickany') ? pcust === null : b.dataset.pickcust === pcust));
      });
      if ($('pick_off')) $('pick_off').setAttribute('aria-pressed', String(poff));
    }
    function fillPickList() { var res = pickRes(); $('pick_list').innerHTML = pickListHtml(res); markPick(res); }
    function drawPick() {
      var res = pickRes(), head = '<div class="pickhead"><button id="pick_back">‹ Back</button><h2>Add sites</h2></div>';
      if (!res.total) {
        // Nothing to offer: every live site is already on the route, or there is no live site at all.
        $('dlgIn').innerHTML = '<div class="pickview">' + head + '<div class="pickscroll" id="pick_scroll" tabindex="-1"><p id="pick_none" class="muted">' +
          (S.sites.some(function (s) { return !s.archived; }) ? 'Every site is already on this route.' : 'No sites yet. Add them on the Sites tab.') + '</p></div></div>';
        $('pick_scroll').focus({ preventScroll: true });
        return;
      }
      $('dlgIn').innerHTML = '<div class="pickview">' + head + '<div class="pickscroll" id="pick_scroll" tabindex="-1">' +
        '<input id="pick_q" type="search" value="' + esc(pq) + '" placeholder="Search sites" aria-label="Search sites" autocomplete="off" autocapitalize="off" spellcheck="false">' +
        '<div class="row" id="pick_chips">' + pickChipsHtml(res) + '</div><div id="pick_list" class="grp-list">' + pickListHtml(res) + '</div></div>' +
        '<div class="pickbar"><div id="pick_hidden" class="muted" hidden></div><button id="pick_clear">Clear ticks</button><button id="pick_add" class="primary">Add ticked (0)</button></div></div>';
      markPick(res);
    }
    function enterPick() { added = 0; pickOpen = true; pickLeave = leavePick; drawPick(); syncHistory(); }
    // Back, the phone's Back and Add ticked all come here: the route view again, drawn from what the editor holds, with the way in under the finger.
    function leavePick() { pickOpen = false; draw(); $('r_pick').focus(); syncHistory(); }
    function addTicked() {
      if (!ticks.length) return;
      r.site_ids = r.site_ids.concat(ticks);   // in the order they were ticked
      added = ticks.length; ticks = []; pq = ''; pcust = null; poff = false;
      leavePick();
    }
    // Tick all / Untick all for one customer bar: the rows showing under it, as one block in screen order (grouplist.tick leaves out the ones
    // already ticked); when every one of them is ticked it is Untick all, and only those rows go.
    function pickAll(key) {
      var res = pickRes(), g = res.groups.filter(function (x) { return x.key === key; })[0];
      if (!g) return;
      var ids = g.items.filter(function (it) { return it.site; }).map(function (it) { return it.site.id; }), on = tickSet();
      ticks = ids.every(function (sid) { return on['i:' + sid]; }) ? SnowGroupList.untick(ticks, ids) : SnowGroupList.tick(ticks, ids);
      markPick(res);
    }

    draw(); showDialog();
    $('dlgIn').onclick = function (ev) {
      var t = ev.target, el, b, i;
      if (t.closest('#r_pick')) { enterPick(); return; }
      if (t.closest('#pick_back')) { leavePick(); return; }
      if (t.closest('#pick_add')) { addTicked(); return; }
      if (t.closest('#pick_clear')) { ticks = []; markPick(); return; }
      if (t.closest('#pick_reset')) { pq = ''; pcust = null; poff = false; $('pick_q').value = ''; markPickChips(); fillPickList(); return; }
      if (t.closest('#pick_off')) { poff = !poff; markPickChips(); fillPickList(); return; }
      if ((el = t.closest('[data-pickcust]'))) { pcust = el.hasAttribute('data-pickany') ? null : el.dataset.pickcust; markPickChips(); fillPickList(); return; }
      if ((el = t.closest('[data-pickall]'))) { pickAll(el.dataset.pickall); return; }
      b = t.closest('[data-up],[data-down],[data-del]'); if (!b) return;
      if (b.dataset.up != null) { i = Number(b.dataset.up); r.site_ids.splice(i - 1, 0, r.site_ids.splice(i, 1)[0]); }
      else if (b.dataset.down != null) { i = Number(b.dataset.down); r.site_ids.splice(i + 1, 0, r.site_ids.splice(i, 1)[0]); }
      else { r.site_ids.splice(Number(b.dataset.del), 1); }
      draw();
    };
    // A tick box: the label around it takes the whole row's tap, the change comes from the box.
    $('dlgIn').onchange = function (ev) {
      var box = ev.target, row = box.closest && box.closest('[data-pick]');
      if (!row) return;
      ticks = box.checked ? SnowGroupList.tick(ticks, [row.dataset.pick]) : SnowGroupList.untick(ticks, [row.dataset.pick]);
      markPick();
    };
    // The search box: each key redraws the list under it and nothing else.
    $('dlgIn').oninput = function (ev) { if (ev.target.id === 'pick_q') { pq = ev.target.value; fillPickList(); } };
  }

  // ---------- events ----------
  document.addEventListener('click', function (ev) {
    var t = ev.target, el;
    if (t.id === 'dlgClose') { closeDialog(); return; }
    if (t.id === 'share') { shareApp(); return; }
    if (SnowHeatUI.onClick(ev, boardCtx())) return;
    if (t.closest('#heatOpen')) { SnowHeatUI.open(boardCtx()); return; }
    // Snow alerts: Turn on / Turn off on the Tonight card and the Your card row. First, so the permission request is the first
    // thing this tap does (an iPhone refuses one that is not).
    if (window.SnowPush && window.SnowPush.onClick(ev, pushCtx())) return;
    if (SnowRosterUI.onClick(ev, rosterCtx())) return;
    if (SnowBoardUI.onClick(ev, boardCtx())) return;
    if (SnowShiftUI.onClick(ev, boardCtx())) return;
    if (t.id === 'retry') { load(); return; }
    if (t.id === 'si_go') { doSignIn(); return; }
    if (t.id === 'si_req') { showRequest(); return; }
    if (t.id === 'si_tv') { SnowTrainPresent.openPicker({ signedIn: false, sync: syncHistory }); return; }
    if (t.id === 'rq_go') { doRequest(); return; }
    if (t.id === 'rq_back') { showSignIn(); return; }
    // Signing out wipes this phone's kept outlines along with the token. (A session that merely expires keeps
    // them, by design: the spec wipes on sign-out only.)
    if (t.id === 'signout') { signOutNow(); return; }
    if (t.id === 'addWorker') { editWorker(null); return; }
    if (t.id === 'hk_make') { hubMakeDialog(); return; }
    if (t.id === 'hk_go') { hubMake(); return; }
    if (t.id === 'hk_copy') { hubCopy(); return; }
    if (t.id === 'hk_back') { closeDialog(); return; }
    if (t.id === 'hk_confirm') { hubCancel(); return; }
    if ((el = t.closest('[data-hkcancel]'))) { hubCancelDialog(el.dataset.hkcancel); return; }
    // ‹ Back and the tabs close the map, which would stop an import halfway.
    if ((t.id === 'mapback' || t.closest('#tabs [data-tab], #crewsw [data-tab]')) && window.SnowMapEdit && window.SnowMapEdit.importing()) { window.SnowMapEdit.refuse(); return; }
    if (t.id === 'mapback') { render(); backToWalk(); return; }
    if (t.id === 'refreshPost') { refreshPost(true); SnowShiftUI.catchUp(boardCtx()); return; }
    if (t.id === 'mapedit') { startEdit(t.dataset.site); return; }
    if (t.id === 'mapprint') { printMap(); return; }
    if ((el = t.closest('[data-printroute]'))) { printRouteMaps(el.dataset.printroute); return; }
    if (t.id === 'mapPrintBack') { closeMapPrint(); syncHistory(); return; }
    if (t.id === 'mapPrintNow') { if (!window.SnowPdfView || !SnowPdfView.tap(mapPrintBox())) window.print(); return; }
    if ((el = t.closest('[data-sitecust]'))) { chooseCustomer(el.hasAttribute('data-siteany') ? null : el.dataset.sitecust); return; }
    if (t.id === 'site_clear') { clearSiteFilter(); return; }
    if (t.closest('#site_off')) { toggleSiteOff(); return; }
    if (t.id === 'roster_clear') { clearRosterFilter(); return; }
    if ((el = t.closest('[data-map]'))) { openMap(el.dataset.map); return; }
    // The bar and the Crew tab's switch (11/25/26) are one kind of button: data-tab names the screen to show.
    if ((el = t.closest('#tabs [data-tab], #crewsw [data-tab]'))) {
      S.tab = el.dataset.tab; S.tabChosen = true;
      SnowShiftUI.closePrint();
      SnowShiftUI.closeRoute(); // Storm -> Board -> Storm lands on the live view
      render(); syncHistory();
      // The Crew tab's switch sits at the top of the page, not in the fixed bar: a Crew tap shows the top, switch and all,
      // or a long Board scrolled down would leave Roster and Log a scroll away (final review, 11/25/26).
      if (inCrewTab(S.tab)) window.scrollTo(0, 0);
      if (S.tab === 'tonight') { refreshPost(); SnowShiftUI.catchUp(boardCtx()); } // the post, and the Clock rows for the shift card (one read, no polling)
      // The Board shows each route's truck: read the rows once on entering it (a lead may have set one).
      if (S.tab === 'board') SnowShiftUI.catchUp(boardCtx());
      return;
    }
    if ((el = t.closest('[data-photo]'))) { openPhoto(el.dataset.photo); return; }
    if (t.id === 'photoClose') { closeDialog(); return; }
    if ((el = t.closest('[data-open]'))) { openWorker(el.dataset.open); return; }
    if ((el = t.closest('[data-restore]'))) { restoreRecord(el); return; }
    if ((el = t.closest('[data-edit]'))) {
      var p = el.dataset.edit.split(':');
      if (p[0] === 'route') editRoute(p[1] || null); else if (p[0] === 'site') editSite(p[1] || null);
    }
  });
  // The Sites tab's search box: each key redraws the list under it and nothing else, so the box keeps its focus and its caret.
  document.addEventListener('input', function (ev) {
    if (ev.target.id === 'site_q') { S.siteFilter.q = ev.target.value; drawSiteList(); }
    if (ev.target.id === 'roster_q') { S.rosterFilter.q = ev.target.value; drawRosterList(); } // the Roster tab's box, the same way
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && ev.target.id === 'si_pin') { doSignIn(); return; }
    if (S.me) SnowShiftUI.onKeydown(ev, boardCtx()); // Enter in a truck box, on the Board or the Storm tab
  });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
  // Spanish (10/9/26): the engine reads this phone's choice, paints EN / ES, translates what is on
  // screen and watches everything after. Once, before the first render; the app runs English without it.
  if (window.SnowEs) window.SnowEs.start('langWrap');
  // The words people type, in the reader's language (Spanish everywhere, Ship 2): never asked before sign-in (a signin reply
  // would clear the token).
  if (window.SnowEsTyped) window.SnowEsTyped.start({ call: API.call, ready: API.hasToken });
  // The service worker words its alert in this phone's language and cannot read localStorage: keep a copy
  // in the Cache API (lib/push.js), now and on every switch. Never blocks, never throws.
  if (window.SnowPush) {
    var pushLang = window.SnowEs ? window.SnowEs.lang() : 'en';
    window.SnowPush.rememberLang(pushLang);
    if (window.SnowEs && window.SnowEs.onLang) window.SnowEs.onLang(function (l) { window.SnowPush.rememberLang(l); });
  }
  load();
})();
