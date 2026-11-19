const { test, expect } = require('./no-real-weather.js');
const { toScreen } = require('./crewtab.js'); // the admins' Crew tab: Crew, then the switch (bottom tabs, 11/25/26)
const path = require('path');
const url = require('url');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const isSnow = (u) => u.href.includes('AKfycbwc7dcfmJFa1TAspzBZVprJRwBNvCP6q2bqOH5uoS_hU6ScZOnr9Kn');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');

// Inventory: names and status only, like the real getProfiles (no PINs).
const PROFILES = [
  { id: 1, name: 'Matthew', status: 'approved', hasPin: true },
  { id: 3, name: 'Jordan Demo', status: 'approved', hasPin: true },
  { id: 4, name: 'Nina Nursery', status: 'approved', hasPin: true },
  { id: 6, name: 'New Ned', status: 'approved', hasPin: false },
  { id: 9, name: 'Pending Pat', status: 'pending', hasPin: true },
];
const TOKENS = { 'tok-matt': 'admin', 'tok-jordan': 'crew', 'tok-alex': 'lead' };
// The server's own points file (byte-identical on both halves): the fake answers `slim` with it,
// so what it sends is what the real backend sends, never more.
const SnowPoints = require('../lib/points.js');

// A small fake of the snow backend, with the real reply shapes.
// opts.oldBackend: the backend as it is live today (curbs-1), which has never heard of `slim`:
// rings in every reply, no `points` key. A phone that has updated must still work against it.
function fakeSnow(state, opts = {}) {
  return (body) => {
    // Every POST reply carries `action`, the action it answers (outlines-1 on): the phone refuses a reply from its own version that
    // does not (lib/api.js, the not-saved guard). A curbs-1 server (opts.oldBackend) has never sent one.
    const v = { version: opts.version || (opts.oldBackend ? 'curbs-1' : 'btpanel-1'), ...(opts.oldBackend ? {} : { action: body.action }) };
    // Outlines on demand (10/9/26, snow-app-script Code.js): `slim: true`, exactly true, and nothing else.
    const slim = body.slim === true && !opts.oldBackend;
    if (opts.expired && opts.expired.on) return { ok: false, code: 'signin', reason: 'Session expired. Sign in again.', ...v };
    // Roster self-service (10/6/26): the real backend's rules for one's own card (snow-app-script
    // saveMyCard_, test/api.test.js). Nina is approved in Inventory and not on the roster: her save
    // makes a pending card (an id past the highest, never the count); until Matt's Add to crew every
    // other action answers pending_card with the self view. Crew and leads edit their own live record.
    // roster-2 (10/7/26): cold_rated and the emergency contact are theirs; smokes is Matt's alone.
    // roster-3 (10/8/26): home_area (valley | anchorage), theirs to say.
    const SELF = ['phone', 'photo_thumb', 'can_drive', 'valid_id', 'on_call', 'cold_rated', 'can_operate', 'seasons', 'gear', 'emergency_name', 'emergency_phone', 'home_area'];
    const selfView = (c) => ({ id: c.id, name: c.name, pending: c.pending === true, ...Object.fromEntries(SELF.map((k) => [k, c[k] === undefined ? null : c[k]])) });
    const applySelf = (stored, card) => ({ ...stored, ...Object.fromEntries(SELF.filter((k) => card && card[k] !== undefined).map((k) => [k, card[k]])) });
    const refuseCard = (card) => {
      if (typeof card.photo_thumb === 'string' && card.photo_thumb.length > 30000) return 'That picture is too big';
      if (card.seasons != null && !(Number.isInteger(card.seasons) && card.seasons >= 0)) return 'Seasons must be a whole number';
      return null;
    };
    const nina = () => state.crew.find((c) => String(c.profile_id) === '4' && !c.archived);
    if (body.token === 'tok-nina') {
      const mine = nina();
      if (body.action === 'saveMyCard') {
        const card = body.card || {}, why = refuseCard(card);
        if (why) return { ok: false, code: 'invalid', reason: why, ...v };
        if (mine) { Object.assign(mine, applySelf(mine, card), { rev: mine.rev + 1 }); return { ok: true, card: selfView(mine), pending: mine.pending === true, ...v }; }
        const max = state.crew.reduce((m, c) => Math.max(m, Number((/^C(\d+)$/.exec(c.id) || [0, 0])[1])), 0);
        const rec = applySelf({ id: 'C' + String(max + 1).padStart(2, '0'), name: 'Nina Nursery', profile_id: '4', pending: true, rev: 1, archived: false }, card);
        state.crew.push(rec);
        return { ok: true, card: selfView(rec), pending: true, ...v };
      }
      if (mine && mine.pending) return { ok: false, code: 'pending_card', name: 'Nina Nursery', reason: 'Your card is in. Matt will add you to the crew.', card: selfView(mine), ...v };
      if (!mine) return { ok: false, code: 'not_on_roster', name: 'Nina Nursery', reason: "You're signed in, but not on the snow crew yet. Ask Matt to add you.", ...v };
    }
    const base = body.token === 'tok-nina' ? 'crew' : TOKENS[body.token];
    if (!base) return { ok: false, code: 'signin', reason: 'Session expired. Sign in again.', ...v };
    // Matt is not on the roster; Alex (C01) is the lead on the roster, Jordan (C03) crew.
    const baseId = base === 'admin' ? null : base === 'lead' ? 'C01' : 'C03';
    // The dispatcher mark (snow-app-script auth.js, 11/9/26): a live roster record marked dispatch (the literal true)
    // signs in as an admin WITH its crew id; Matt stays admin by name with none.
    const marked = body.token !== 'tok-nina' && state.crew.some((c) => c.id === baseId && c.dispatch === true && c.pending !== true && !c.archived);
    const role = marked ? 'admin' : base;
    const me = body.token === 'tok-nina' ? { name: 'Nina Nursery', role: 'crew', crew_id: nina().id }
      : { name: base === 'admin' ? 'Matthew' : base === 'lead' ? 'Alex Test' : 'Jordan Demo', role, crew_id: baseId };
    state.moves = state.moves || []; state.callouts = state.callouts || []; state.gear = state.gear || []; state.posts = state.posts || [];
    const own = () => state.crew.find((c) => c.id === me.crew_id) || { id: me.crew_id, name: me.name };
    if (body.action === 'saveMyCard') {
      if (role === 'admin') return { ok: false, code: 'invalid', reason: 'An admin sign-in has no crew card', ...v };
      const card = body.card || {}, why = refuseCard(card);
      if (why) return { ok: false, code: 'invalid', reason: why, ...v };
      const rec = own();
      Object.assign(rec, applySelf(rec, card), { rev: (rec.rev || 0) + 1 });
      return { ok: true, card: selfView(rec), pending: false, ...v };
    }
    if (body.action === 'bootstrap') {
      // Crew and leads never receive a pending card; Matt gets them whole.
      const crew = role === 'admin' ? state.crew : state.crew.filter((c) => c.pending !== true).map((c) => ({ id: c.id, name: c.name, phone: c.phone, photo_thumb: c.photo_thumb || null, is_lead: !!c.is_lead }));
      const out = { ok: true, me, admin_name: 'Matthew', sites: state.sites, routes: state.routes, zones: state.zones || [], crew, post: state.posts.at(-1) || null, ...v };
      if (role === 'admin') Object.assign(out, { moves: state.moves, callouts: state.callouts, gear: state.gear });
      else out.card = selfView(own());   // one's own card, the self view (never the record)
      // As Code.js: the points are worked out FIRST, from the outlines the zones still have, then the
      // rings go. Only on `slim: true`; any other request gets the reply it always got.
      if (slim) { out.points = SnowPoints.pointsFor(out.sites, out.zones); out.zones = SnowPoints.slim(out.zones); }
      return out;
    }
    // Pairings: the real backend's shapes (snow-app-script test/pairing.test.js).
    if (['getBoard', 'addMove', 'addGear', 'saveCallout', 'post'].includes(body.action) && role !== 'admin') return { ok: false, code: 'forbidden', reason: 'Only Matt can do that.', ...v };
    if (body.action === 'getPost') return { ok: true, post: state.posts.at(-1) || null, ...v };
    // The real getCrew (Code.js: SNOW_ROSTER.crewFor): Matt gets every record whole, pending cards included; crew
    // and leads the public fields of the live roster only.
    if (body.action === 'getCrew') {
      return { ok: true, crew: role === 'admin' ? state.crew : state.crew.filter((c) => c.pending !== true && c.archived !== true).map((c) => ({ id: c.id, name: c.name, phone: c.phone, photo_thumb: c.photo_thumb || null, is_lead: !!c.is_lead })), ...v };
    }
    // The real getZones: Matt gets archived zones too, everyone else live ones; site_id narrows it.
    if (body.action === 'getZones') {
      const zones = (state.zones || []).filter((z) => role === 'admin' || z.archived !== true).filter((z) => !body.site_id || z.site_id === body.site_id);
      return { ok: true, zones: slim ? SnowPoints.slim(zones) : zones, ...v };
    }
    if (body.action === 'getBoard') return { ok: true, moves: state.moves, callouts: state.callouts, gear: state.gear, post: state.posts.at(-1) || null, ...v };
    if (body.action === 'addMove' || body.action === 'addGear') {
      const list = body.action === 'addMove' ? state.moves : state.gear;
      const rec = { ...body.record, id: (body.action === 'addMove' ? 'M' : 'G') + (list.length + 1), rev: 1 };
      list.push(rec);
      return { ok: true, record: rec, ...v };
    }
    // Board bulk place (11/18/26): the server's rules and reply shapes (test/boardbatch-fake.js, also used by boardbulk.spec.js).
    if (body.action === 'boardBatch') return { ...require('./boardbatch-fake.js')(state, body, { role }), ...v };
    if (body.action === 'saveCallout') {
      const rec = { ...body.record, id: body.record.shift, rev: (body.record.rev || 0) + 1 };
      state.callouts = state.callouts.filter((x) => x.id !== rec.id).concat([rec]);
      return { ok: true, record: rec, ...v };
    }
    if (body.action === 'post') {
      const B = require('../lib/board.js'), H = require('../lib/history.js');
      const live = state.routes.filter((r) => !r.archived);
      const byId = Object.fromEntries(state.crew.map((c) => [c.id, c]));
      const board = B.boardFrom(state.moves, live, byId);
      const people = Object.fromEntries(state.crew.filter((c) => !c.archived).map((c) => {
        const w = H.shiftsWorked(state.callouts, c.id);
        return [c.id, { name: c.name, phone: c.phone || null, shifts: { night: w.night, day: w.day } }];
      }));
      const rec = { id: 'P' + (state.posts.length + 1), rev: 1, shift: body.shift, posted_at: new Date().toISOString(), people,
        routes: live.map((r) => ({ id: r.id, name: r.name, sites: (r.site_ids || []).map((id) => ({ id, name: (state.sites.find((s) => s.id === id) || {}).name })),
          lead: board.routes[r.id].lead, members: board.routes[r.id].members })) };
      state.posts.push(rec);
      return { ok: true, record: rec, ...v };
    }
    // The shift log: the real backend's reply shapes (snow-app-script test/shiftlog-api.test.js).
    // Rows are only ever appended; seq is the row's place in its tab. Crew and
    // lead rows are allow-listed (no by_profile, undoes null); Matt's are raw
    // (by_profile present, no undoes key on a tap). Refusals are {ok:false, code, reason}.
    if (['getShiftLog', 'tapZone', 'undoTap', 'tapSite', 'undoSiteTap', 'stormAction', 'saveVisit', 'cleanAgain', 'depthNow', 'handOff',
      'siteMark', 'undoSiteMark', 'typeSiteTimes', 'clockTap', 'clockUndo', 'typeClock', 'getClockNights', 'btPosted'].includes(body.action)) {
      const SL = require('../lib/shiftlog.js');
      state.log = state.log || []; state.storms = state.storms || []; state.visits = state.visits || [];
      const stamp = state.clock || '2026-10-03T07:50:18.445-08:00';
      const view = (row) => {
        if (role !== 'admin') return row;
        const { undoes, ...raw } = row;
        return { ...raw, by_profile: 'P1', ...(undoes ? { undoes } : {}) };
      };
      // The Clock tab rows (snow-app-script roster.js PUBLIC_CLOCK_FIELDS): Matt gets the whole row, everyone else the allow-list, and
      // a crew phone only the rows whose crew_id is its own (clockShownAll_).
      const CLOCK_FIELDS = require('./clock-fields.js');
      const LOG_FIELDS = require('./log-fields.js'); // roster.js PUBLIC_LOG_FIELDS (log-fields.test.js holds it to the server's list)
      const BTPOST_FIELDS = require('./btpost-fields.js'); // roster.js PUBLIC_BTPOST_FIELDS (btpost-fields.test.js holds it to the server's list)
      const btview = (row) => (role === 'admin' ? { ...row, by_profile: 'P1' } : Object.fromEntries(BTPOST_FIELDS.map((k) => [k, row[k] === undefined ? null : row[k]])));
      const clockView = (row) => (role === 'admin' ? { ...row, by_profile: 'P1' } : Object.fromEntries(CLOCK_FIELDS.map((k) => [k, row[k] === undefined ? null : row[k]])));
      const clockShown = (rows) => rows.filter((r) => role === 'admin' || r.crew_id === me.crew_id).map(clockView);
      const shiftBefore = (id) => { // a day's is the night before it, a night's is its own day (Code.js shiftBefore_)
        const p = require('../lib/time.js').parseShift(id);
        if (p.kind === 'night') return 'day-' + p.date;
        return 'night-' + new Date(Date.UTC(+p.date.slice(0, 4), +p.date.slice(5, 7) - 1, +p.date.slice(8, 10) - 1)).toISOString().slice(0, 10);
      };
      // Storms rows reach crew and leads through the server's allow-list (snow-app-script roster.js
      // PUBLIC_STORM_FIELDS, publicRow): a missing field is null, so a start row carries shift_id: null and
      // a handoff row loses its truck_seq and by_profile. Matt gets the whole row. The list is
      // test/storm-fields.js, checked against the backend's own by test/storm-fields.test.js.
      const STORM_FIELDS = require('./storm-fields.js');
      const stormView = (row) => (role === 'admin' ? { by_profile: 'P1', ...row } : Object.fromEntries(STORM_FIELDS.map((k) => [k, row[k] === undefined ? null : row[k]])));
      const refuse = (code, reason) => ({ ok: false, code, reason, ...v });
      if (body.action === 'getShiftLog') {
        const out = { ok: true, cursor: {}, reset: {}, ...v };
        // Route sheets (snow-app-script test/routesheet-api.test.js): trucks go to everyone (admin
        // rows are whole rows); the Sheets tab is Matt's only. A non-admin gets [] / cursor 0 / reset false.
        state.trucks = state.trucks || []; state.sheets = state.sheets || [];
        const tview = (row) => (role === 'admin' ? { ...row, by_profile: 'P1', rev: 1, archived: false } : row);
        // For BT posted (btpanel-1, Code.js getShiftLog_): the BtPosts tab, read like the Log (cursor + last seq + reset), crew and leads the
        // public fields (test/btpost-fields.js), Matt the whole row. opts.noBtposts = a server that has never heard of it (boardbulk-1): no key at all.
        state.btposts = state.btposts || [];
        [['log', state.log], ['storms', state.storms], ['visits', state.visits], ['trucks', state.trucks], ['sheets', role === 'admin' ? state.sheets : []],
          ...(opts.noBtposts ? [] : [['btposts', state.btposts]])].forEach(([t, rows]) => {
          const cur = Math.max(0, Math.floor(Number((body.cursor || {})[t]) || 0)), last = (body.last || {})[t];
          let reset = cur > rows.length;
          if (!reset && cur >= 1 && last != null && Number(rows[cur - 1].seq) !== Number(last)) reset = true;
          out[t] = rows.slice(reset ? 0 : cur).map(t === 'trucks' ? tview : t === 'sheets' ? (x) => x : t === 'storms' ? stormView : t === 'btposts' ? btview : view);
          out.cursor[t] = rows.length;
          out.reset[t] = reset;
        });
        // Posts (final review I1): Matt's poll carries every Post after his cursor, slimmed to what a sheet's
        // crew line reads (snow-app-script slimPost_): no phones, no shift counts, no site lists. Posts rows
        // have no seq, so only the cursor counts. Everyone else: none, cursor 0.
        if (role === 'admin') {
          const cur = Math.max(0, Math.floor(Number((body.cursor || {}).posts) || 0)), reset = cur > state.posts.length;
          out.posts = state.posts.slice(reset ? 0 : cur).map((p) => ({ id: p.id, shift: p.shift, posted_at: p.posted_at,
            people: Object.fromEntries(Object.entries(p.people || {}).map(([id, x]) => [id, { name: String((x || {}).name || '') }])),
            routes: (p.routes || []).map((r) => ({ id: r.id, lead: r.lead || null, members: (r.members || []).slice(), truck: r.truck === undefined ? null : r.truck })) }));
          out.cursor.posts = state.posts.length; out.reset.posts = reset;
        } else { out.posts = []; out.cursor.posts = 0; out.reset.posts = false; }
        // The Clock tab (snow-app-script times-1, readClockAfter_ + clockShownAll_): a first load or a reset is the current
        // shift and the one before it (R10), reset: true; a crew phone is sent only its own rows while the cursor counts every
        // row; `tail.clock` is the tab's newest seq, which the phone must send back as last.clock (R12). opts.noClock = a
        // backend that has never heard of any of this.
        if (!opts.noClock) {
          const cr = state.clockRows = state.clockRows || [], total = cr.length;
          const ccur = Math.max(0, Math.floor(Number((body.cursor || {}).clock) || 0)), clast = (body.last || {}).clock;
          let creset = ccur > total;
          if (!creset && ccur >= 1 && clast != null && Number(cr[ccur - 1].seq) !== Number(clast)) creset = true;
          let crows;
          if (creset || (ccur === 0 && total > 0)) {
            const now = SL.shiftFor(stamp, state.storms);
            crows = cr.filter((r) => [now, shiftBefore(now), shiftBefore(shiftBefore(now))].includes(r.shift_id));   // R44: three shifts
            creset = true;
          } else crows = cr.slice(ccur);
          out.clock = clockShown(crows); out.cursor.clock = total; out.reset.clock = creset;
          out.tail = { clock: total ? cr[total - 1].seq : null };
        }
        return out;
      }
      // BT posted (snow-app-script Code.js btPosted_, btpanel-1): posted is exactly true or false; a storm must be open; the siteMark gate
      // (a live site, then a person on a live route; an admin goes anywhere); the pass is the Log's (SL.passInfo); the standing mark of that
      // site and pass is the shared SL.btPostedMark. A repeat writes nothing and answers the newest row of that site and pass (or null).
      // The row is flagged off_route off the person's own route, an admin never. Rows are in their own tab (state.btposts), never the Log.
      if (body.action === 'btPosted') {
        const B = require('../lib/board.js');
        state.btposts = state.btposts || []; state.moves = state.moves || [];
        if (typeof body.posted !== 'boolean') return refuse('invalid', 'Posted or not posted');
        const st0 = SL.stormState(state.storms);
        if (!st0.open) return refuse('invalid', 'No storm is open');
        const siteId = typeof body.site_id === 'string' ? body.site_id : '';
        if (!state.sites.some((s) => s.id === siteId && !s.archived)) return refuse('invalid', 'Unknown site');
        const live = state.routes.filter((r) => !r.archived);
        const board = B.boardFrom(state.moves, live, Object.fromEntries(state.crew.filter((c) => c.pending !== true).map((c) => [c.id, c])));
        const where = role === 'admin' ? null : B.whereIs(board, me.crew_id), ownRoute = where && live.find((r) => r.id === where.route);
        if (role !== 'admin' && !where) return refuse('forbidden', 'That site is not on your route');
        const since = SL.passInfo(state.log, st0.storm_id, siteId).sinceSeq;
        const mine = state.btposts.filter((r) => r.storm_id === st0.storm_id && r.site_id === siteId && Number(r.since) === since).sort((x, y) => Number(x.seq) - Number(y.seq));
        const newest = mine.length ? mine[mine.length - 1] : null;
        if (body.posted === !!SL.btPostedMark(mine, st0.storm_id, siteId, since)) return { ok: true, written: 0, record: newest ? btview(newest) : null, ...v };
        const n = state.btposts.length + 1;
        const row = { id: 'B-' + n, seq: n, storm_id: st0.storm_id, shift_id: SL.shiftFor(stamp, state.storms), site_id: siteId, since, kind: body.posted ? 'posted' : 'unposted',
          at: stamp, by_key: me.crew_id || 'admin', by_name: me.name, off_route: role !== 'admin' && (!ownRoute || !(ownRoute.site_ids || []).includes(siteId)) };
        state.btposts.push(row);
        return { ok: true, written: 1, record: btview(row), ...v };
      }
      // Print crew times (R47, snow-app-script Code.js getClockNights_): admin only (the door's own refusal), a READ of the whole Clock tab:
      // the shifts that have shift times (CrewClock.nightRows by the shared function, taken-back-only shifts left out), newest first by
      // CrewTime.shiftKey; with a shift_id that parses, that shift's rows through the public Clock fields; a bad id is 'Pick a shift'.
      if (body.action === 'getClockNights') {
        if (role !== 'admin') return refuse('forbidden', 'Only Matt can do that.');
        const CK = require('../lib/clock.js'), T = require('../lib/time.js');
        const cr = state.clockRows || [];
        const want = body.shift_id;
        if (want !== undefined && want !== null && (typeof want !== 'string' || !T.parseShift(want))) return refuse('invalid', 'Pick a shift');
        const ids = [...new Set(cr.map((r) => r.shift_id).filter((id) => typeof id === 'string' && T.parseShift(id)))];
        const nights = ids.map((id) => ({ shift_id: id, people: CK.nightRows(cr, id, state.crew).length })).filter((n) => n.people > 0)
          .sort((a, b) => (T.shiftKey(a.shift_id) < T.shiftKey(b.shift_id) ? 1 : T.shiftKey(a.shift_id) > T.shiftKey(b.shift_id) ? -1 : 0));
        const rows = typeof want === 'string' ? cr.filter((r) => r.shift_id === want).map((r) => Object.fromEntries(CLOCK_FIELDS.map((k) => [k, r[k] === undefined ? null : r[k]]))) : [];
        return { ok: true, nights, rows, ...v };
      }
      // KNOWN, HARMLESS differences from Code.js in this section: the first-load read has no `floorDate` early stop (it filters the
      // whole tab by shift id, same rows); seq / id come from the array length, not a script property; no lock, no Sheets;
      // the admin's raw rows carry by_profile 'P1'. Everything else (who, refusals and their words, the shift id written, the
      // reply shape) is meant to match handler for handler.
      // The six times actions (snow-app-script Code.js, times-1): who comes from the token, the route check is the
      // Board's (the two clock actions: a crew member on no route, or naming another, is refused; the three site actions, help visits:
      // only a person on no live route is refused, one on a live route may mark any live site and the row is flagged off_route when
      // that site is not on their own route, an admin never), the two typed ones are admin only, every
      // reply echoes `action` (...v).
      if (['siteMark', 'undoSiteMark', 'typeSiteTimes', 'clockTap', 'clockUndo', 'typeClock'].includes(body.action)) {
        const CK = require('../lib/clock.js'), B = require('../lib/board.js'), T = require('../lib/time.js');
        state.clockRows = state.clockRows || []; state.moves = state.moves || [];
        if (['typeSiteTimes', 'typeClock'].includes(body.action) && role !== 'admin') return refuse('forbidden', 'Only Matt can do that.');
        const live = state.routes.filter((r) => !r.archived);
        const pool = state.crew.filter((c) => c.pending !== true);
        const board = B.boardFrom(state.moves, live, Object.fromEntries(pool.map((c) => [c.id, c])));
        const st0 = SL.stormState(state.storms), now = SL.shiftFor(stamp, state.storms), n0 = state.log.length + 1;
        const markRow = (extra) => ({ id: 'L-' + n0, seq: n0, storm_id: st0.storm_id, shift_id: now, zone_id: '*', note: '', by_key: me.crew_id || 'admin',
          by_name: me.name, at: stamp, off_route: false, snowing_warned: false, undoes: null, ...extra });
        const typedMinute = (x) => { // '' when blank, the trimmed minute when real, null when refused (Code.js typedMinute_)
          if (typeof x !== 'string') return null;
          const t = x.trim(); if (t === '') return '';
          const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(t); if (!m) return null;
          const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]));
          return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === m[2] - 1 && d.getUTCDate() === +m[3] && d.getUTCHours() === +m[4] && d.getUTCMinutes() === +m[5] ? t : null;
        };
        const realShift = (id) => { // Code.js realShift_: the shape AND a date that exists (night-2026-13-01 and day-2026-02-30 are not shifts)
          const p = T.parseShift(id); if (!p) return null;
          const d = new Date(Date.UTC(+p.date.slice(0, 4), +p.date.slice(5, 7) - 1, +p.date.slice(8, 10)));
          return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === p.date ? p : null;
        };
        const markShown = (row) => (role === 'admin' ? view(row) : Object.fromEntries(LOG_FIELDS.map((k) => [k, row[k] === undefined ? null : row[k]])));
        const typedCheck = (shiftId, spanOk, held) => { // the shared time rules of typeSiteTimes_ / typeClock_; a string = a refusal
          const sd = realShift(shiftId); if (!sd) return 'Pick a shift';
          if (spanOk && !spanOk()) return 'That shift is not part of this storm';
          const tin = typedMinute(body.time_in), tout = typedMinute(body.time_out);
          if (tin === null || tout === null) return 'A time is YYYY-MM-DDTHH:MM, a real date and minute';
          if (tin === '' && tout === '') return 'Type a start, a finish, or both';
          const next = new Date(Date.UTC(+sd.date.slice(0, 4), +sd.date.slice(5, 7) - 1, +sd.date.slice(8, 10) + 1)).toISOString().slice(0, 10);
          if ([tin, tout].some((x) => x !== '' && x.slice(0, 10) !== sd.date && x.slice(0, 10) !== next)) return 'That time is not on the ' + sd.kind + ' you picked';
          const nowMin = stamp.slice(0, 16);
          if ((tin !== '' && tin > nowMin) || (tout !== '' && tout > nowMin)) return 'A time cannot be in the future';
          if (tin !== '' && tout !== '' && tout < tin) return 'The finish is before the start';
          // R40 (typedAgainstHeld_): ONE typed side is held to the other side the shift already has (a tapped or typed time).
          if (held && (tin === '') !== (tout === '')) {
            const h = held(), bad = tin === '' ? (h.start && CK.minutes(h.start, tout) === null) : (h.end && CK.minutes(tin, h.end) === null);
            if (bad) return 'The finish is before the start';
          }
          return { tin, tout };
        };
        if (body.action === 'typeClock') {
          const card = pool.find((c) => c.id === body.crew_id);
          if (!card) return refuse('invalid', 'Unknown person');
          const t = typedCheck(String(body.shift_id || ''), null, () => { const p = CK.personShift(state.clockRows, card.id, body.shift_id); return { start: p.start, end: p.end }; });
          if (typeof t === 'string') return refuse('invalid', t);
          const kn = state.clockRows.length + 1;
          const row = { id: 'K-' + kn, seq: kn, shift_id: body.shift_id, kind: 'typed', crew_id: card.id, name: card.name, route_id: '',
            storm_id: st0.open ? st0.storm_id : '', at: stamp, time_in: t.tin, time_out: t.tout, undoes: '', by_key: me.crew_id || 'admin', by_name: me.name };
          state.clockRows.push(row);
          return { ok: true, record: clockView(row), ...v };
        }
        if (body.action === 'clockTap' || body.action === 'clockUndo') {
          const kind = body.kind;
          if (kind !== 'start' && kind !== 'end') return refuse('invalid', 'Start or End');
          let routeId;
          if (role === 'admin') {
            routeId = typeof body.route_id === 'string' ? body.route_id : '';
            if (!Object.prototype.hasOwnProperty.call(board.routes, routeId)) return refuse('invalid', 'Pick a route');
          } else {
            const where = B.whereIs(board, me.crew_id);
            if (!where) return refuse('forbidden', 'The dispatcher has not placed you on a route');
            routeId = where.route;
            if (body.route_id !== undefined && body.route_id !== null && body.route_id !== routeId) return refuse('forbidden', 'That is not your route');
          }
          const slot = board.routes[routeId], ids = (slot.lead ? [slot.lead] : []).concat(slot.members);
          const byId = Object.fromEntries(pool.map((c) => [c.id, c])), cr = state.clockRows, out = [];
          const push = (extra) => { const kn = cr.length + 1; const row = { id: 'K-' + kn, seq: kn, route_id: routeId, storm_id: st0.open ? st0.storm_id : '', at: stamp,
            time_in: '', time_out: '', by_key: me.crew_id || 'admin', by_name: me.name, ...extra }; cr.push(row); out.push(row); };
          if (body.action === 'clockTap') {
            // R34 / R13: the SAME function the server calls (clock.js tapShifts): no second Start for someone still open in the shift
            // before; an End closes whichever shift is open (now, else the one before)
            const shiftOf = CK.tapShifts(cr, ids, now, stamp, kind);
            ids.filter((id) => shiftOf[id] !== undefined).forEach((id) => push({ shift_id: shiftOf[id], kind, crew_id: id, name: byId[id].name, undoes: '' }));
          } else {
            const targets = CK.undoTargets(cr, ids, now, shiftBefore(now), shiftBefore(shiftBefore(now)), stamp, kind); // R35 / R14, per person: the server's own function
            if (!targets.length) return refuse('conflict', 'Nothing to take back');
            targets.forEach((id) => { const t = cr.find((r) => r.id === id); push({ shift_id: t.shift_id, kind: kind + '_undone', crew_id: t.crew_id, name: t.name, route_id: t.route_id, undoes: t.id }); });
          }
          return { ok: true, written: out.length, records: clockShown(out), ...v };
        }
        // The three site actions: a storm must be open; the site must be live; a person on no live route is refused, one on a live route
        // may mark any live site (flagged off_route when it is not on their own route, admins never flagged: HELP VISITS, below).
        if (!st0.open) return refuse('invalid', 'No storm is open');
        const siteId = typeof body.site_id === 'string' ? body.site_id : '';
        if (body.action !== 'typeSiteTimes' && body.kind !== 'arrived' && body.kind !== 'left') return refuse('invalid', 'Arrived or Left');   // the kind first (siteMark_, undoSiteMark_)
        if (!state.sites.some((s) => s.id === siteId && !s.archived)) return refuse('invalid', 'Unknown site');
        if (body.action === 'typeSiteTimes') {
          // Code.js: from the shift of the storm's start row to the shift now, inclusive.
          const spanOk = () => {
            const begun = state.storms.find((r) => r.kind === 'start' && r.storm_id === st0.storm_id), first = begun ? SL.shiftFor(begun.at, state.storms) : now;
            return T.shiftKey(body.shift_id) >= T.shiftKey(first) && T.shiftKey(body.shift_id) <= T.shiftKey(now);
          };
          const held = () => {
            // R40 amended: whatever siteClock holds on the other side counts, a walk tap included.
            const c = SL.siteClock(state.log.filter((r) => r.storm_id === st0.storm_id), siteId, body.shift_id);
            return { start: c.start, end: c.finish };
          };
          const t = typedCheck(typeof body.shift_id === 'string' ? body.shift_id : '', spanOk, held); if (typeof t === 'string') return refuse('invalid', t);
          const row = markRow({ shift_id: body.shift_id, site_id: siteId, state: 'typed', time_in: t.tin, time_out: t.tout });
          state.log.push(row);
          return { ok: true, record: markShown(row), ...v };
        }
        // HELP VISITS (snow-app-script Code.js siteGate_ / onRoute_ / offRoute_, 11/15/26): an admin goes anywhere and is never flagged; anyone the Board has
        // on a LIVE route may mark ANY live site, and the row is flagged off_route when that site is not on the route the Board has them on; a person on
        // no live route is refused with the old words, and nothing is written.
        const where = role === 'admin' ? null : B.whereIs(board, me.crew_id), ownRoute = where && live.find((r) => r.id === where.route);
        if (role !== 'admin' && !where) return refuse('forbidden', 'That site is not on your route');
        const offRoute = role !== 'admin' && (!ownRoute || !(ownRoute.site_ids || []).includes(siteId));
        if (body.action === 'siteMark') {
          // R28 / R31 / R43 / R45 (markShift_): an Arrived is the current shift. A Left goes where the shared leftShift says: the current shift when it holds a
          // standing tapped Arrived or a typed start; else the shift before, then the one before that, when its latest mark is an Arrived within 18 h.
          const within = (at) => { const m = CK.minutes(at, stamp); return m === null || m <= CK.OPEN_LIMIT_MIN; };
          const shiftId = body.kind === 'left' ? SL.leftShift(state.log, st0.storm_id, siteId, now, shiftBefore(now), shiftBefore(shiftBefore(now)), within) : now;
          // R29 + R38: a tap of the SAME kind as the latest standing mark there writes nothing and answers that row; an Arrived after a
          // standing Left (a return visit) and a Left after a standing Arrived are written.
          const latest = SL.latestMark(state.log, st0.storm_id, siteId, shiftId);
          // The one exception (Code.js siteMark_, 11/15/26): an Arrived that is not a helper's is written over a standing helper's (flagged) Arrived.
          const crewOverHelper = body.kind === 'arrived' && latest && latest.state === 'arrived' && latest.off_route === true && !offRoute;
          if (latest && latest.state === body.kind && !crewOverHelper) return { ok: true, record: markShown(latest), ...v };
          // HELP VISITS (Code.js siteMark_, 11/15/26): a Left by a helper (offRoute; an admin never is) does not close a visit whose latest standing mark is
          // an Arrived that was not itself a helper's: refused (conflict), nothing written. The site's own crew's Left, and a helper's own flagged visit, go on.
          if (body.kind === 'left' && latest && latest.state === 'arrived' && latest.off_route !== true && offRoute) return refuse('conflict', "That site's own crew is still there");
          const row = markRow({ site_id: siteId, state: body.kind, shift_id: shiftId, off_route: offRoute });
          state.log.push(row);
          return { ok: true, record: markShown(row), ...v };
        }
        // R4 / R14 (undoSiteMark_): the current shift first; only when it holds NO mark of that kind here, standing or undone, the
        // shift before it. The undo row takes the TARGET's shift and storm.
        // R41 (undoSiteMark_): a request that NAMES its row takes back that row or nothing.
        if (typeof body.target === 'string' && body.target !== '') {
          const named = state.log.find((r) => r.id === body.target && r.storm_id === st0.storm_id && r.site_id === siteId && r.zone_id === '*' && r.state === body.kind);
          if (!named) return refuse('conflict', body.kind === 'arrived' ? 'No Arrived to take back' : 'No Left to take back');
          const gone = state.log.find((r) => r.zone_id === '*' && r.state === body.kind + '_undone' && r.undoes === named.id);
          if (gone) return { ok: true, record: markShown(gone), ...v };
          const lat = SL.latestMark(state.log, st0.storm_id, siteId, named.shift_id);
          if ((named.shift_id !== now && named.shift_id !== shiftBefore(now) && named.shift_id !== shiftBefore(shiftBefore(now))) || !lat || lat.id !== named.id) return refuse('conflict', 'That cannot be undone');
          const nrow = markRow({ storm_id: named.storm_id, shift_id: named.shift_id, site_id: siteId, state: body.kind + '_undone', undoes: named.id, off_route: offRoute });
          state.log.push(nrow);
          return { ok: true, record: markShown(nrow), ...v };
        }
        let t = SL.markUndoTarget(state.log, st0.storm_id, siteId, now, body.kind);
        const here = state.log.some((r) => r.storm_id === st0.storm_id && r.site_id === siteId && r.shift_id === now && (r.state === body.kind || r.state === body.kind + '_undone'));
        if (!t.ok && !here) { const t2 = SL.markUndoTarget(state.log, st0.storm_id, siteId, shiftBefore(now), body.kind); if (t2.ok) t = t2; }
        if (!t.ok) return refuse('conflict', t.reason);
        const row = markRow({ storm_id: t.row.storm_id, shift_id: t.row.shift_id, site_id: siteId, state: body.kind + '_undone', undoes: t.row.id, off_route: offRoute });
        state.log.push(row);
        return { ok: true, record: markShown(row), ...v };
      }
      const storm = SL.stormState(state.storms);
      if (body.action === 'stormAction') {
        // The storm is the dispatcher's (snow-app-script stormcontrols-1, Matt 11/25/26): an admin (Matt, or a card marked
        // Dispatcher) runs it; a lead or a member is refused at the door, in its words.
        if (role !== 'admin') return refuse('forbidden', 'Only the dispatcher or Matt can do that.');
        const kind = body.kind;
        if (!['start', 'end', 'reopen', 'snowing', 'stopped', 'night_on', 'to_storm'].includes(kind)) return refuse('invalid', 'Unknown storm control');
        // Check night (11/24/26), the server's stormAction_ in its order: a start's check is true or left out; Make it a storm
        // (to_storm) needs an open storm whose start row says check:true, writes the 'stormed' Log row (unless the storm has one),
        // then the Storms row pointing at it (unless it has one: a retry repairs only what is missing); Snowing / Snow stopped
        // are refused while the check night is open.
        if (kind === 'start' && body.check !== undefined && body.check !== null && body.check !== true) return refuse('invalid', 'Check must be true or left out');
        if (kind === 'to_storm') {
          if (!storm.open || !SL.isCheckNight(state.storms, storm.storm_id)) return refuse('invalid', 'No check night is open');
          const top = (rows) => (rows || []).reduce((m, r) => Math.max(m, Number(r.seq) || 0), 0);
          let cut = SL.checkCut(state.log, storm.storm_id);
          if (!cut) {
            const ln = state.log.length + 1;
            cut = { id: 'L-' + ln, seq: ln, storm_id: storm.storm_id, shift_id: 'night-2026-10-02', site_id: '*', zone_id: '*', state: 'stormed', note: '',
              by_key: me.crew_id || 'admin', by_name: me.name, at: stamp, off_route: false, snowing_warned: false, undoes: null };
            state.log.push(cut);
          }
          let have = state.storms.find((r) => r.kind === 'to_storm' && r.storm_id === storm.storm_id);
          if (!have) {
            const sn = state.storms.length + 1;
            have = { id: 'ST-' + sn, seq: sn, kind: 'to_storm', storm_id: storm.storm_id, at: stamp, by_name: me.name, by_profile: role === 'admin' ? 'P1' : 'P2',
              log_seq: cut.seq, visit_seq: top(state.visits) };
            state.storms.push(have);
          }
          return { ok: true, record: stormView(have), ...v };
        }
        if ((kind === 'snowing' || kind === 'stopped') && storm.open && storm.check) return refuse('invalid', 'Make it a storm first');
        if (kind === 'start' && storm.open) return refuse('invalid', 'End the storm first');
        if (kind === 'reopen' && storm.open) return refuse('invalid', 'The storm is already open');
        if (kind === 'reopen' && !storm.storm_id) return refuse('invalid', 'There is no storm to reopen');
        if (!['start', 'reopen'].includes(kind) && !storm.open) return refuse('invalid', 'No storm is open');
        const n = state.storms.length + 1, id = 'ST-' + n;
        const row = { id, seq: n, kind, storm_id: kind === 'start' ? id : storm.storm_id, at: stamp, by_name: me.name };
        if (kind === 'start' && body.check === true) row.check = true;
        state.storms.push(row);
        return { ok: true, record: stormView(row), ...v };
      }
      // Hand off now (snow-app-script handOffNow_, 10/5/26): Matt or the dispatcher (stormcontrols-1). Refused, in this order:
      // no storm open; the server's own shift is not a night; no real tap that night in this storm (an undo,
      // a tap whose undo stands, a '*' row are not work); this night already handed off. The mark carries the
      // newest seq of Log, Visits and Trucks, and the night's routes frozen (CrewHandoff.nightRouteIds).
      if (body.action === 'handOff') {
        const HO = require('../lib/handoff.js'), RS = require('../lib/routesheet.js');
        if (role !== 'admin') return refuse('forbidden', 'Only the dispatcher or Matt can do that.');
        if (!storm.open) return refuse('invalid', 'No storm is open');
        const shift = SL.shiftFor(stamp, state.storms);
        if (shift.indexOf('night-') !== 0) return refuse('invalid', "It isn't night shift");
        const stormLog = state.log.filter((r) => r.storm_id === storm.storm_id);
        if (!SL.realTaps(stormLog).some((r) => r.shift_id === shift)) return refuse('invalid', 'Nothing to hand off yet');
        const already = HO.newestHandoff(state.storms.filter((r) => r.shift_id === shift), storm.storm_id);
        if (already) return refuse('invalid', 'Already handed off at ' + RS.clock(String(already.at)));
        const top = (rows) => (rows || []).reduce((m, r) => Math.max(m, Number(r.seq) || 0), 0), n = state.storms.length + 1;
        const mark = { id: 'ST-' + n, seq: n, kind: 'handoff', storm_id: storm.storm_id, shift_id: shift, at: stamp, by_name: me.name,
          by_profile: role === 'admin' ? 'P1' : 'P2', log_seq: top(state.log), visit_seq: top(state.visits), truck_seq: top(state.trucks) };
        mark.night_routes = HO.nightRouteIds({ storm_id: storm.storm_id, routes: state.routes, posts: state.posts, storms: state.storms,
          log: stormLog, visits: state.visits, trucks: state.trucks || [] }, mark);
        state.storms.push(mark);
        return { ok: true, record: stormView(mark), ...v };
      }
      if (!storm.open) return refuse('invalid', 'No storm is open');
      // An undo names only the row (seq); a tap or a card names a site.
      if (body.action !== 'undoTap' && body.action !== 'undoSiteTap' && body.action !== 'tapSite' && !state.sites.find((s) => s.id === body.site_id && !s.archived)) return refuse('invalid', 'Unknown site');
      if (body.action === 'saveVisit') {
        const n = state.visits.length + 1, eq = { blower: '', snowrator: '', bobcat: '', sweepster: '', ...(body.equipment || {}) };
        // Machine lines (snow-app-script saveVisit_, machines-1): absent = none; a non-list or a non-object line is refused; each
        // operator_key (trimmed) is 'admin' (Matt's name) or a live, added roster card; a key no longer live is HELD and accepted only
        // as the same line (CrewShiftLog.sameLine) as one on the saver's previous card, keeping its stamped name, else refused;
        // CrewShiftLog.machineProblem judges the lines; each is saved as exactly the keys below, stamped against the saver's own
        // previous newest card at this site and shift in THIS storm.
        const sentLines = body.machines == null ? [] : body.machines;
        if (!Array.isArray(sentLines)) return refuse('invalid', 'Machines must be a list');
        const roster = state.crew || [], lines = [], held = [];
        for (const sl of sentLines) {
          if (!sl || typeof sl !== 'object' || Array.isArray(sl)) return refuse('invalid', 'Unknown machine');
          const line = { type: sl.type, unit: sl.unit == null ? '' : (typeof sl.unit === 'string' ? sl.unit.trim() : sl.unit),
            attachment: sl.attachment || '', operator_key: typeof sl.operator_key === 'string' ? sl.operator_key.trim() : sl.operator_key,
            operator_name: '', minutes: sl.minutes };
          const op = line.operator_key;
          if (op !== undefined && op !== null && String(op).trim() !== '') {
            if (op === 'admin') line.operator_name = 'Matthew';
            else {
              const card = roster.find((r) => r.id === op && r.archived !== true && r.pending !== true);
              if (card) line.operator_name = card.name;
              else { const gone = roster.find((r) => r.id === op); line.operator_name = gone ? String(gone.name || '') : ''; held.push(line); }
            }
          }
          lines.push(line);
        }
        const problem = SL.machineProblem(lines);
        if (problem) return refuse('invalid', problem);
        lines.forEach((l) => { l.minutes = Number(l.minutes); });
        const mine = me.crew_id || 'admin';
        const prev = SL.visitTotals(state.visits.filter((r) => r.storm_id === storm.storm_id), body.site_id, 'night-2026-10-02').cards.find((c) => c.by_key === mine) || null;
        const prevLines = (prev && prev.machines) || [], usedPrev = prevLines.map(() => false);
        for (const hl of held) {
          const at = prevLines.findIndex((p, i) => !usedPrev[i] && SL.sameLine(p, hl));
          if (at < 0) return refuse('invalid', "That person isn't on the roster");
          usedPrev[at] = true; hl.operator_name = prevLines[at].operator_name || hl.operator_name;
        }
        // The three end-of-night keys (snow-app-script saveVisit_, nightsheet): shoveled true / false / null / "" (anything else
        // "Shoveled must be yes or no"); bags and buckets whole numbers zero or more, as numbers or digits as text (else "Bags ..." /
        // "Buckets ..."); a key LEFT OUT keeps the saver's previous card's answer, a key sent as blank clears it.
        const blankV = (x) => x === undefined || x === null || (typeof x === 'string' && !x.trim());
        const wholeV = (x) => { let k; if (typeof x === 'number') k = x; else if (typeof x === 'string' && /^\d+(\.\d+)?$/.test(x.trim())) k = Number(x.trim()); else return null; return isFinite(k) && k >= 0 && Math.floor(k) === k ? k : null; };
        if (body.shoveled !== undefined && !(body.shoveled === true || body.shoveled === false || body.shoveled === null || body.shoveled === '')) return refuse('invalid', 'Shoveled must be yes or no');
        let bagsV = body.ice_melt_bags, bucketsV = body.sand_buckets;
        if (bagsV !== undefined && !blankV(bagsV) && (bagsV = wholeV(bagsV)) === null) return refuse('invalid', 'Bags must be a whole number, zero or more');
        if (bucketsV !== undefined && !blankV(bucketsV) && (bucketsV = wholeV(bucketsV)) === null) return refuse('invalid', 'Buckets must be a whole number, zero or more');
        const keepV = (x, k) => (x === undefined ? (prev && prev[k] !== undefined ? prev[k] : '') : (blankV(x) ? '' : x));
        const three = { shoveled: keepV(body.shoveled, 'shoveled'), ice_melt_bags: keepV(bagsV, 'ice_melt_bags'), sand_buckets: keepV(bucketsV, 'sand_buckets') };
        // by_key is the crew id, or 'admin' for Matt (who is not on the roster): the server's rule.
        const row = { id: 'V-' + n, seq: n, storm_id: storm.storm_id, shift_id: 'night-2026-10-02', site_id: body.site_id, by_key: mine, by_name: me.name, at: stamp,
          depth_in: body.depth_in === undefined ? '' : body.depth_in, materials_used: body.materials_used || '', ...three, equipment: eq,
          machines: SL.stampMachines(prev, lines.map((l) => ({ type: l.type, unit: l.unit, attachment: l.type === 'snowrator' ? '' : l.attachment,
            operator_key: l.operator_key, operator_name: l.operator_name, minutes: l.minutes }))) };
        state.visits.push(row);
        return { ok: true, record: view(row), ...v };
      }
      // Site done / Site treated (11/13/26): the server's reply shapes, the same shared functions (test/sitetap-fake.js, also used by sitedone.spec.js).
      if (body.action === 'tapSite' || body.action === 'undoSiteTap') return { ...require('./sitetap-fake.js')(state, body, { storm, me, stamp, view }), ...v };
      const n = state.log.length + 1;
      let row;
      // Clean again (Part B1): the server's rules -- Matt or a lead; something done in the current pass first.
      if (body.action === 'cleanAgain') {
        if (role === 'crew') return refuse('forbidden', "Only Matt or a route lead on tonight's Board can do that.");
        const why = SL.checkAgain(state.log, storm.storm_id, body.site_id);
        if (why) return refuse('invalid', why);
        row = { id: 'L-' + n, seq: n, storm_id: storm.storm_id, shift_id: 'night-2026-10-02', site_id: body.site_id, zone_id: '*',
          state: 'again', note: '', by_key: me.crew_id || 'admin', by_name: me.name, at: stamp, off_route: false, snowing_warned: false, undoes: null };
      } else if (body.action === 'depthNow') {
        // New snow (Part B2): the server's rules (snow-app-script depthNow_) -- Matt or a lead; a JSON number 0 to 60.
        if (role === 'crew') return refuse('forbidden', "Only Matt or a route lead on tonight's Board can do that.");
        const d = body.depth_in;
        if (typeof d !== 'number' || !isFinite(d) || d < 0 || d > 60) return refuse('invalid', 'Depth is 0 to 60 inches');
        row = { id: 'L-' + n, seq: n, storm_id: storm.storm_id, shift_id: 'night-2026-10-02', site_id: body.site_id, zone_id: '*',
          state: 'depth', depth_in: d, note: '', by_key: me.crew_id || 'admin', by_name: me.name, at: stamp, off_route: false, snowing_warned: false, undoes: null };
      } else if (body.action === 'tapZone') {
        // The server's rule (tapZone_): the walk is looked up in the CREW's view first (what the phone shows: a No site's curbs cut, so a
        // curbs-only No site is 'whole'), then in every zone (an old phone's curbs-N tap is still saved).
        const pick = (zs) => SL.walksFor(body.site_id, zs).find((w) => w.zone_id === body.zone_id);
        const walk = pick(SL.crewZones(state.zones || [], state.sites)) || pick(state.zones || []);
        if (!walk) return refuse('invalid', 'That zone is not walked at this site');
        const why = SL.checkTap({ walk, state: body.state, note: body.note });
        if (why) return refuse('invalid', why);
        row = { id: 'L-' + n, seq: n, storm_id: storm.storm_id, shift_id: 'night-2026-10-02', site_id: body.site_id, zone_id: body.zone_id,
          state: body.state, note: String(body.note || ''), by_key: me.crew_id || 'admin', by_name: me.name, at: stamp, off_route: false,
          // The server sets this from the switch: Treated while Snowing is saved, flagged.
          snowing_warned: body.state === 'treated' && storm.snowing, undoes: null };
      } else {
        const t = SL.undoTarget(state.log, storm.storm_id, body.seq);
        if (!t.ok) return refuse('conflict', t.reason);
        row = { id: 'L-' + n, seq: n, storm_id: storm.storm_id, shift_id: 'night-2026-10-02', site_id: t.row.site_id, zone_id: t.row.zone_id,
          state: t.state, note: t.note, by_key: me.crew_id || 'admin', by_name: me.name, at: stamp, off_route: false, snowing_warned: false, undoes: t.row.id };
      }
      state.log.push(row);
      return { ok: true, record: view(row), ...v };
    }
    // setTruck and retrySheets: the real reply shapes (snow-app-script reports for tasks 2 and 3).
    // setTruck: the server stamps who and when. The shift (final review C1): Matt names it and it must be one
    // on offer now (CrewTime.shiftChoices), else "Pick a shift"; a lead's is always the server's own shiftFor,
    // whatever is sent. A lead may set only the route the live Board has them leading. Crew never.
    if (body.action === 'setTruck') {
      const SL = require('../lib/shiftlog.js'), B = require('../lib/board.js'), T = require('../lib/time.js');
      if (role === 'crew') return { ok: false, code: 'forbidden', reason: 'Only Matt can do that.', ...v };
      const truck = typeof body.truck === 'string' ? body.truck.trim() : '';
      if (truck.length < 1 || truck.length > 20) return { ok: false, code: 'invalid', reason: 'A truck is 1 to 20 characters', ...v };
      const route = state.routes.find((r) => r.id === body.route_id && !r.archived);
      if (!route) return { ok: false, code: 'invalid', reason: 'Unknown route', ...v };
      if (role === 'lead') {
        const board = B.boardFrom(state.moves, state.routes.filter((r) => !r.archived), Object.fromEntries(state.crew.map((c) => [c.id, c])));
        if (board.routes[route.id].lead !== me.crew_id) return { ok: false, code: 'forbidden', reason: "Only Matt or that route's lead can set its truck.", ...v };
      }
      state.trucks = state.trucks || [];
      const stamp = state.clock || '2026-10-03T07:50:18.445-08:00', n = state.trucks.length + 1;
      if (role === 'admin' && !T.shiftChoices(stamp).includes(String(body.shift || ''))) return { ok: false, code: 'invalid', reason: 'Pick a shift', ...v };
      const row = { id: 'T-' + n, seq: n, route_id: route.id, shift_id: role === 'admin' ? body.shift : SL.shiftFor(stamp, state.storms || []), truck,
        by_key: me.crew_id || 'admin', by_name: me.name, at: stamp };
      state.trucks.push(row);
      const record = role === 'admin' ? { ...row, by_profile: 'P1', rev: 1, archived: false } : row;
      return { ok: true, record, ...v };
    }
    if (body.action === 'retrySheets') {
      if (role !== 'admin') return { ok: false, code: 'forbidden', reason: 'Only Matt can do that.', ...v };
      return { ...(opts.retryReply || { ok: true, storm_id: body.storm_id, failed: 1, owed: 1, scheduled: true }), ...v };
    }
    if (/^archive/.test(body.action)) {
      if (role !== 'admin') return { ok: false, code: 'forbidden', reason: 'Only Matt can do that.', ...v };
      const tab = { archiveCrew: 'crew', archiveSite: 'sites', archiveRoute: 'routes', archiveZone: 'zones' }[body.action];
      const cur = (state[tab] || []).find((x) => x.id === body.id);
      if (!cur) return { ok: false, code: 'invalid', reason: 'Nothing to archive.', ...v };
      const rec = { ...cur, archived: true, rev: cur.rev + 1 };
      state[tab] = state[tab].filter((x) => x.id !== rec.id).concat([rec]);
      return { ok: true, record: rec, ...v };
    }
    if (/^save/.test(body.action)) {
      if (role !== 'admin') return { ok: false, code: 'forbidden', reason: 'Only Matt can do that.', ...v };
      if (opts.saveReply) return { ...opts.saveReply, ...v };
      const tab = { saveCrew: 'crew', saveSite: 'sites', saveRoute: 'routes', saveZone: 'zones' }[body.action];
      state[tab] = state[tab] || [];
      // The real site checks (snow-app-script roster.js validate), word for word, joined with '; '.
      if (tab === 'sites') {
        const r = body.record, errs = [];
        if (r.callout_in != null && !(typeof r.callout_in === 'number' && r.callout_in > 0 && r.callout_in <= 24)) errs.push('Callout depth is inches, more than 0 and at most 24');
        if (r.day_rank != null && !(Number.isInteger(r.day_rank) && r.day_rank >= 1 && r.day_rank <= 99)) errs.push('Day rank is a whole number from 1 to 99');
        // BT job name (btpanel-1, roster.js validate): text, at most 120 after trimming.
        if (r.bt_job != null && !(typeof r.bt_job === 'string' && r.bt_job.trim().length <= 120)) errs.push('BT job name must be short text');
        if (errs.length) return { ok: false, code: 'invalid', reason: errs.join('; '), ...v };
      }
      const rec = { ...body.record, rev: (body.record.rev || 0) + 1 };
      // The real write_: bt_job is stored trimmed; left out (or null) it keeps what is stored, and a site that never had one gets no key.
      if (tab === 'sites') {
        if (rec.bt_job == null) { const cur = state[tab].find((x) => x.id === rec.id); if (cur && typeof cur.bt_job === 'string') rec.bt_job = cur.bt_job; else delete rec.bt_job; }
        else rec.bt_job = rec.bt_job.trim();
      }
      // The real saveSite: a site is saved with both unit keys (missing = blank, trimmed, text).
      if (tab === 'sites') rec.units = { bobcat: String(((body.record.units || {}).bobcat) || '').trim(), snowrator: String(((body.record.units || {}).snowrator) || '').trim() };
      // A fresh id per new record, as the real backend does (one fixed id let a
      // second new zone overwrite the first and hid nothing until the import test).
      if (!rec.id) rec.id = (tab === 'crew' ? 'C' : 'X') + (90 + (state._made = (state._made || 0) + 1));
      state[tab] = state[tab].filter((x) => x.id !== rec.id).concat([rec]);
      return { ok: true, record: rec, ...v };
    }
    // Typed words (Spanish everywhere, Ship 2; snow-app-script Code.js translate_): every ask is kept on state.translateAsks. By
    // default every line is refused, so a screen shows its typed lines as typed and nothing is asked again; a test sets
    // state.translate(body) to answer { done, later, refused } itself.
    if (body.action === 'translate') {
      (state.translateAsks = state.translateAsks || []).push(body);
      const r = state.translate ? state.translate(body) : { done: {}, later: [], refused: body.texts };
      return { ok: true, lang: body.lang, ...r, ...v };
    }
    return { ok: false, code: 'error', reason: 'unknown action', ...v };
  };
}
const world = () => ({
  crew: [{ id: 'C01', name: 'Alex Test', phone: '555-0101', is_lead: true, rev: 1, profile_id: '2', weaknesses: 'slow starter' },
    { id: 'C03', name: 'Jordan Demo', phone: '555-0103', is_lead: false, rev: 1, profile_id: '3' }],
  sites: [{ id: 'S1', name: 'PAC', rev: 1 }, { id: 'S2', name: 'TUDOR-TRANSIT', rev: 1 }],
  routes: [{ id: 'R1', name: 'N1', rev: 1, site_ids: ['S1'] }],
});

// delay: { action: ms } holds that action's reply; abortIf(body) drops a call
// the way a lost signal does (the call is still recorded first); hangIf(body)
// never answers it at all (Apps Script stuck, or a dead zone that never errors).
// invDelay(p): ms to hold an Inventory reply. The reply is worked out when the call ARRIVES (what the server read
// then), and only sent after the wait: a slow reply carries old news. calls.invAnswered counts the replies sent.
async function open(page, { token, snow, inv, abortSnow, clockAt, delay, abortIf, hangIf, invDelay } = {}) {
  const calls = [];
  calls.inv = [];   // Inventory calls, apart (approve / reject carry Matt's token)
  // Shift choices depend on the wall clock: pin it, never trust the test's hour.
  if (clockAt) await page.clock.install({ time: new Date(clockAt) });
  await page.route(isSnow, async (route) => {
    const req = route.request();
    const body = JSON.parse(req.postData() || '{}');
    calls.push({ body, contentType: req.headers()['content-type'], method: req.method() });
    if (abortSnow || (abortIf && abortIf(body))) return route.abort();
    if (hangIf && hangIf(body)) return; // never fulfilled: only the page's own timeout ends it
    if (delay && delay[body.action]) await new Promise((r) => setTimeout(r, delay[body.action]));
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(snow(body)) });
  });
  await page.route(isInv, async (route) => {
    const p = Object.fromEntries(new URL(route.request().url()).searchParams);
    calls.inv.push(p);
    const out = inv ? inv(p) : p.action === 'getProfiles' ? { profiles: PROFILES } : {};
    const body = JSON.stringify(out);
    const wait = invDelay ? invDelay(p) : 0;
    if (wait) await new Promise((r) => setTimeout(r, wait));
    await route.fulfill({ contentType: 'application/json', body });
    calls.invAnswered = (calls.invAnswered || 0) + 1;
  });
  if (token) await page.addInitScript((t) => localStorage.setItem('titan-snow-token', t), token);
  await page.goto(PAGE);
  return calls;
}

// ---------- Share (Matt, 10/5/26: text the app to future workers) ----------
// The page here is file://…/index.html, nowhere near the real address: whatever is
// shared must still be exactly https://titanalaska.github.io/Sidewalk/.
const APP_URL = 'https://titanalaska.github.io/Sidewalk/';
// sheet: 'ok' | 'cancel' | 'refuse' | null (no share sheet); clip: true | false (clipboard works) | null (none)
async function stubShare(page, sheet, clip) {
  await page.addInitScript(([sheet, clip]) => {
    window.__shared = []; window.__copied = [];
    const def = (k, v) => Object.defineProperty(navigator, k, { value: v, configurable: true });
    def('share', sheet === null ? undefined : async (d) => {
      window.__shared.push(d);
      if (sheet === 'cancel') throw new DOMException('cancelled', 'AbortError');
      if (sheet === 'refuse') throw new DOMException('no', 'NotAllowedError');
    });
    def('clipboard', clip === null ? undefined : { writeText: async (t) => { if (!clip) throw new Error('blocked'); window.__copied.push(t); } });
  }, [sheet, clip]);
}

test('Share is on the sign-in screen and sends the fixed app address, never this page', async ({ page }) => {
  await stubShare(page, 'ok', true);
  await open(page, { snow: fakeSnow(world()) });
  await expect(page.locator('#signin')).toBeVisible();
  await expect(page.locator('#share')).toBeVisible();
  await page.click('#share');
  await expect.poll(() => page.evaluate(() => window.__shared.length)).toBe(1);
  const d = await page.evaluate(() => window.__shared[0]);
  expect(d.url).toBe(APP_URL);
  expect(d.text).toContain('Type your name');
  expect(await page.evaluate(() => window.__copied.length)).toBe(0); // the sheet took it: nothing copied
});

test('Share is in the top bar once signed in, for crew and for Matt', async ({ page }) => {
  await stubShare(page, 'ok', true);
  await open(page, { token: 'tok-jordan', snow: fakeSnow(world()) });
  await expect(page.locator('#who')).toContainText('Jordan');
  await expect(page.locator('#share')).toBeVisible();
  await page.click('#share');
  await expect.poll(() => page.evaluate(() => window.__shared.map((d) => d.url))).toEqual([APP_URL]);
});

test('backing out of the share sheet copies nothing and says nothing', async ({ page }) => {
  await stubShare(page, 'cancel', true);
  await open(page, { token: 'tok-jordan', snow: fakeSnow(world()) });
  await page.click('#share');
  await expect.poll(() => page.evaluate(() => window.__shared.length)).toBe(1);
  await page.waitForTimeout(200); // a wrong fallback would copy right after the sheet's reply
  expect(await page.evaluate(() => window.__copied.length)).toBe(0);
  await expect(page.locator('#toast')).toBeHidden();
});

test('no share sheet: the message and the fixed address are copied, and it says so', async ({ page }) => {
  await stubShare(page, null, true);
  await open(page, { token: 'tok-jordan', snow: fakeSnow(world()) });
  await page.click('#share');
  await expect(page.locator('#toast')).toBeVisible();
  await expect(page.locator('#toast')).toContainText('Link copied');
  const c = await page.evaluate(() => window.__copied);
  expect(c).toHaveLength(1);
  expect(c[0].endsWith(' ' + APP_URL)).toBe(true);
});

test('nothing to share or copy with: the link shows on screen to copy by hand', async ({ page }) => {
  await stubShare(page, null, false);
  await open(page, { token: 'tok-jordan', snow: fakeSnow(world()) });
  await page.click('#share');
  await expect(page.locator('#sharetext')).toBeVisible();
  expect(await page.locator('#sharetext').inputValue()).toContain(APP_URL);
  await page.click('#dlgClose');
  await expect(page.locator('#sharetext')).toBeHidden();
});

test('the top bar still fits a small phone with Share in it (Matt signed in, the longest badge)', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  await expect(page.locator('#signout')).toBeVisible();
  for (const id of ['#share', '#signout']) {
    const b = await page.locator(id).boundingBox();
    expect(b.x + b.width).toBeLessThanOrEqual(360); // on screen, not pushed off the right edge
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

// Renamed Shovel Command (Matt, 10/20/26: "we're about to create a new one ... plow command"). The name is 14 letters
// where Snow Crew was 9. Signed in on a phone, the name badge takes the title's place; signed out, the title is
// all the top bar says, so on the narrowest phone in use (320 px) it must read in full beside EN/ES and Share.
test('sign-in screen at 320 px: "Shovel Command" reads in full and the top bar stays on screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page, { snow: fakeSnow(world()) });
  await expect(page.locator('#signin')).toBeVisible();
  const h1 = page.locator('header h1');
  await expect(h1).toBeVisible();
  await expect(h1).toHaveText('Shovel Command');
  const fit = await h1.evaluate((e) => ({ scroll: e.scrollWidth, client: e.clientWidth }));
  expect(fit.scroll, 'title cut short with an ellipsis').toBeLessThanOrEqual(fit.client);
  const hdr = await page.locator('header > *').evaluateAll((els) => els.filter((e) => e.offsetParent).map((e) => Math.round(e.getBoundingClientRect().right)));
  for (const r of hdr) expect(r).toBeLessThanOrEqual(320);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('signed out shows the sign-in screen; pending people can find their name', async ({ page }) => {
  await open(page, { snow: fakeSnow(world()) });
  await expect(page.locator('#signin')).toBeVisible();
  const names = await page.locator('#si_who option').allTextContents();
  expect(names).toEqual(['Choose your name', 'Jordan Demo', 'Matthew', 'New Ned', 'Nina Nursery', 'Pending Pat (waiting for approval)']);
});

test('a good PIN signs in, stores the token and lands on Tonight', async ({ page }) => {
  const calls = await open(page, { snow: fakeSnow(world()),
    inv: (p) => p.action === 'getProfiles' ? { profiles: PROFILES } : p.action === 'verifyPin' && p.id === '3' && p.pin === '3333' ? { valid: true, success: true, id: 3, name: 'Jordan Demo', status: 'approved', token: 'tok-jordan' } : { valid: false, attemptsLeft: 4 } });
  await page.selectOption('#si_who', '3');
  await page.fill('#si_pin', '3333');
  await page.click('#si_go');
  await expect(page.locator('nav [data-tab="tonight"][aria-current="page"]')).toBeVisible(); // crew land on Tonight (pairings, 10/1/26)
  await page.click('nav [data-tab="routes"]');
  await expect(page.locator('.route-card[data-route="R1"]')).toContainText('PAC');
  expect(await page.evaluate(() => localStorage.getItem('titan-snow-token'))).toBe('tok-jordan');
  const boot = calls.find((c) => c.body.action === 'bootstrap');
  expect(boot.method).toBe('POST');
  expect(boot.contentType).toMatch(/^text\/plain/);
  expect(boot.body.token).toBe('tok-jordan');
});

test('a wrong PIN says how many tries are left', async ({ page }) => {
  await open(page, { snow: fakeSnow(world()), inv: (p) => p.action === 'getProfiles' ? { profiles: PROFILES } : { valid: false, attemptsLeft: 4 } });
  await page.selectOption('#si_who', '3');
  await page.fill('#si_pin', '0000');
  await page.click('#si_go');
  await expect(page.locator('#si_err')).toHaveText('Wrong PIN. 4 tries left.');
});

test('approved in Inventory but not on the snow roster gets its own screen, with the card to fill out', async ({ page }) => {
  await open(page, { token: 'tok-nina', snow: fakeSnow(world()) });
  await expect(page.locator('#notroster')).toContainText('Nina Nursery');
  await expect(page.locator('#notroster')).toContainText('Fill out your card and Matt will add you');
  await expect(page.locator('#fillCard')).toBeVisible();
  await expect(page.locator('#tabs')).toBeHidden();
});

test('an expired session goes back to sign-in and forgets the token', async ({ page }) => {
  await open(page, { token: 'tok-old', snow: fakeSnow(world()) });
  await expect(page.locator('#signin')).toBeVisible();
  await expect(page.locator('#si_err')).toContainText('Sign in again');
  expect(await page.evaluate(() => localStorage.getItem('titan-snow-token'))).toBeNull();
});

test('a backend version mismatch warns', async ({ page }) => {
  await open(page, { token: 'tok-jordan', snow: fakeSnow(world(), { version: 'foundation-0' }) });
  // Visible, not just present: the banner's text is in the page even while hidden.
  await expect(page.locator('#verwarn')).toBeVisible();
  await expect(page.locator('#verwarn')).toContainText('Backend out of date');
});

test('a matching backend version shows no warning', async ({ page }) => {
  await open(page, { token: 'tok-jordan', snow: fakeSnow(world()) });
  await expect(page.locator('nav [data-tab="tonight"][aria-current="page"]')).toBeVisible(); // crew land on Tonight (pairings, 10/1/26)
  await page.click('nav [data-tab="routes"]');
  await expect(page.locator('.route-card')).toHaveCount(1);
  await expect(page.locator('#verwarn')).toBeHidden();
});

test('no network on load is said plainly, with a retry', async ({ page }) => {
  await open(page, { token: 'tok-jordan', abortSnow: true });
  // The card comes after the load's three tries and their waits (1500 + 4000 ms, 10/24/26): about 5.6 s.
  await expect(page.locator('main')).toContainText("Couldn't reach the server", { timeout: 20000 });
  await expect(page.locator('#retry')).toBeVisible();
});

test('crew see routes and sites but no roster or edit buttons', async ({ page }) => {
  await open(page, { token: 'tok-jordan', snow: fakeSnow(world()) });
  await expect(page.locator('nav [data-tab="tonight"][aria-current="page"]')).toBeVisible(); // crew land on Tonight (pairings, 10/1/26)
  await page.click('nav [data-tab="routes"]');
  await expect(page.locator('.route-card[data-route="R1"]')).toBeVisible();
  await expect(page.locator('nav [data-tab="roster"]')).toHaveCount(0);
  await expect(page.locator('[data-tab="roster"]')).toHaveCount(0); // nor in a Crew tab switch (bottom tabs, 11/25/26)
  await expect(page.locator('[data-edit]')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('slow starter');
});

test('admin sees roster, sites and routes, with the private fields', async ({ page }) => {
  await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  // Roster sits under Crew (bottom tabs, 11/25/26). Worked by hand: Pending Pat (PROFILES) waits = 1, so Crew reads Crew1.
  await expect(page.locator('#tabs [data-tab="board"]')).toHaveText('Crew1');
  await toScreen(page, 'roster');
  await page.click('[data-open="C01"]');
  await expect(page.locator('#dlg')).toContainText('slow starter');
});

test('an admin save sends the revision and shows the saved record', async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  await toScreen(page, 'roster');
  await page.click('[data-open="C03"]');
  await page.click('#w_edit');
  await page.fill('#f_phone', '555-0199');
  await page.click('#f_save');
  await expect(page.locator('#dlg')).toBeHidden();
  const save = calls.find((c) => c.body.action === 'saveCrew');
  expect(save.body.record).toMatchObject({ id: 'C03', rev: 1, phone: '555-0199' });
  await page.click('[data-open="C03"]');
  await expect(page.locator('#dlg')).toContainText('555-0199');
});

test('a conflict says reload and does not show the edit as saved', async ({ page }) => {
  await open(page, { token: 'tok-matt', snow: fakeSnow(world(), { saveReply: { ok: false, code: 'conflict', reason: 'Someone changed this since you opened it. Reload and try again.' } }) });
  await toScreen(page, 'roster');
  await page.click('[data-open="C03"]');
  await page.click('#w_edit');
  await page.fill('#f_phone', '555-0199');
  await page.click('#f_save');
  await expect(page.locator('#f_err')).toContainText('Someone changed this');
  await page.keyboard.press('Escape');
  await page.click('[data-open="C03"]');
  await expect(page.locator('#dlg')).toContainText('555-0103');
  await expect(page.locator('#dlg')).not.toContainText('555-0199');
});

test('the sign-in picker on a roster record lists approved Inventory names', async ({ page }) => {
  await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  await toScreen(page, 'roster');
  await page.click('[data-open="C03"]');
  await page.click('#w_edit');
  const opts = await page.locator('#f_profile option').allTextContents();
  expect(opts).toEqual(['No sign-in yet', 'Jordan Demo', 'Matthew', 'New Ned', 'Nina Nursery']);
  expect(await page.locator('#f_profile').inputValue()).toBe('3');
});

test('a photo becomes a small thumbnail in the record', async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 900;
    const g = c.getContext('2d'); g.fillStyle = '#3a7'; g.fillRect(0, 0, 1200, 900); return c.toDataURL('image/png').split(',')[1]; });
  await toScreen(page, 'roster');
  await page.click('[data-open="C03"]');
  await page.click('#w_edit');
  await page.locator('#f_photo').setInputFiles({ name: 'j.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(page.locator('#f_photo_msg')).toContainText('Photo ready');
  await page.click('#f_save');
  await expect(page.locator('#dlg')).toBeHidden();
  const thumb = calls.find((c) => c.body.action === 'saveCrew').body.record.photo_thumb;
  expect(thumb.slice(0, 15)).toBe('data:image/jpeg');
  expect(thumb.length).toBeLessThan(30000);
});

test('the route editor orders sites and saves the order', async ({ page }) => {
  // Add sites... (11/15/26) replaced the one-site dropdown: R1 holds S1; S2 is ticked in the pick view and added, lands after S1,
  // and the up arrow on the second row puts it first.
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  await page.click('nav [data-tab="routes"]');
  await page.click('[data-edit="route:R1"]');
  await page.click('#r_pick');
  await page.click('[data-pick="S2"]');
  await page.click('#pick_add');
  await page.click('[data-up="1"]');
  await page.click('#r_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(calls.find((c) => c.body.action === 'saveRoute').body.record).toMatchObject({ id: 'R1', rev: 1, site_ids: ['S2', 'S1'] });
});

test('a refused save from a non-admin is shown, not swallowed', async ({ page }) => {
  // Defence in depth: even if an edit button leaked to a crew screen, the refusal must show.
  await open(page, { token: 'tok-jordan', snow: fakeSnow(world()) });
  const r = await page.evaluate(() => SnowApi.call('saveSite', { record: { id: 'S1', name: 'x', rev: 1 } }));
  expect(r).toMatchObject({ ok: false, code: 'forbidden' });
});

// ---------------- final review fixes ----------------
test('editing a worker keeps a sign-in link the picker cannot show', async ({ page }) => {
  // I1. Alex is linked to Inventory profile 2, which is not in the approved list
  // (pending, rejected, or the list failed to load). A phone-number fix must not unlink him.
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  await toScreen(page, 'roster');
  await page.click('[data-open="C01"]');
  await page.click('#w_edit');
  expect(await page.locator('#f_profile').inputValue()).toBe('2');
  await page.fill('#f_phone', '555-0111');
  await page.click('#f_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(calls.find((c) => c.body.action === 'saveCrew').body.record.profile_id).toBe('2');
});

test('if the names cannot load, the sign-in link is left alone', async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: () => ({ nope: true }) });
  await toScreen(page, 'roster');
  await page.click('[data-open="C03"]');
  await page.click('#w_edit');
  await expect(page.locator('#f_profile')).toBeDisabled();
  await page.click('#f_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(calls.find((c) => c.body.action === 'saveCrew').body.record.profile_id).toBe('3');
});

test('a double tap on Save sends one save', async ({ page }) => {
  // I2. Apps Script takes a second or two; the second tap must not create a duplicate.
  const calls = [];
  const snow = fakeSnow(world());
  await page.route(isSnow, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push(body);
    if (body.action === 'saveSite') await new Promise((r) => setTimeout(r, 700));
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(snow(body)) });
  });
  await page.route(isInv, (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ profiles: PROFILES }) }));
  await page.addInitScript(() => localStorage.setItem('titan-snow-token', 'tok-matt'));
  await page.goto(PAGE);
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-edit="site:"]');
  await page.fill('#s_name', 'New Lot');
  await page.evaluate(() => { const b = document.getElementById('s_save'); b.click(); b.click(); });
  await expect(page.locator('#dlg')).toBeHidden();
  expect(calls.filter((c) => c.action === 'saveSite')).toHaveLength(1);
});

test('a first sign-in with no PIN yet claims one instead of spending a try', async ({ page }) => {
  // I3. New Ned is approved but has never set a PIN: verifyPin would count a failure.
  const invCalls = [];
  await open(page, { snow: fakeSnow(world()), inv: (p) => { invCalls.push(p.action);
    if (p.action === 'getProfiles') return { profiles: PROFILES };
    if (p.action === 'claimPin' && p.id === '6' && p.pin === '6666') return { valid: true, success: true, id: 6, name: 'New Ned', status: 'approved', token: 'tok-jordan' };
    return { valid: false, attemptsLeft: 5 }; } });
  await page.selectOption('#si_who', '6');
  await expect(page.locator('#signin')).toContainText('Choose a 4-digit PIN');
  await page.fill('#si_pin', '6666');
  await page.click('#si_go');
  await expect(page.locator('nav [data-tab="tonight"][aria-current="page"]')).toBeVisible(); // crew land on Tonight (pairings, 10/1/26)
  await page.click('nav [data-tab="routes"]');
  await expect(page.locator('.route-card[data-route="R1"]')).toBeVisible();
  expect(invCalls).not.toContain('verifyPin');
});

// ---------- a new person types their name (Matt, 10/20/26) ----------
// First snow, four on the roster: a new crew member who has never used Titan Inventory is not on the name list.
// They type their name (first AND last, Matt 10/20/26) and choose a PIN. That is Inventory's own requestProfile,
// the endpoint the Inventory app's new hires use: it adds one 'pending' row, and the snow backend is never asked
// (it never writes Inventory's Sheet). The request is one of Matt's Roster count, he taps Approve, and they sign
// in with that name and PIN. Matt kept the name list for everyone already set up.
// An Inventory fake that does what the real requestProfile does (titan-inventory-script Code.js): a name that
// matches a row ignoring case and the ends' spaces is a duplicate, answered with that row's status; otherwise the
// new row gets the highest id + 1, pending. The PIN is kept for verifyPin, never sent back by getProfiles.
function invWithSignup(list) {
  const pins = {};
  return (p) => {
    if (p.action === 'getProfiles') return { profiles: list.map((x) => ({ ...x })) };
    if (p.action === 'requestProfile') {
      const name = (p.name || '').trim();
      const hit = list.find((x) => String(x.name).trim().toLowerCase() === name.toLowerCase());
      if (hit) return { duplicate: true, id: hit.id, name: hit.name, status: hit.status, hasPin: hit.hasPin };
      const id = Math.max(...list.map((x) => Number(x.id))) + 1;
      list.push({ id, name, status: 'pending', hasPin: true });
      pins[id] = p.pin;
      return { id, name, position: p.position, status: 'pending' };
    }
    if (p.action === 'approveProfile') { const hit = list.find((x) => String(x.id) === p.id); if (hit) hit.status = 'approved'; return { success: !!hit }; }
    if (p.action === 'verifyPin') {
      const hit = list.find((x) => String(x.id) === p.id);
      return hit && hit.status === 'approved' && pins[p.id] === p.pin ? { valid: true, success: true, id: hit.id, name: hit.name, status: 'approved', token: 'tok-nina' } : { valid: false, attemptsLeft: 4 };
    }
    return {};
  };
}
const requests = (calls) => calls.inv.filter((c) => c.action === 'requestProfile');
const ALREADY = "That name is already on the list. If it's you, go back and pick it. If not, add your second last name or a middle initial.";

test('new person: types a first and last name and a PIN; Inventory gets one pending request; Matt counts it, approves it, and they sign in with it', async ({ page, browser }) => {
  const list = PROFILES.map((p) => ({ ...p }));
  const calls = await open(page, { snow: fakeSnow(world()), inv: invWithSignup(list) });
  // The sign-in screen no longer tells a new person they need a Titan Inventory account.
  await expect(page.locator('#si_who option')).toHaveCount(6);
  await expect(page.locator('#signin')).not.toContainText('Same name and PIN as Titan Inventory');
  await expect(page.locator('#signin')).toContainText('Not on the list?');
  await expect(page.locator('#si_req')).toHaveText('Type your name');
  await page.click('#si_req');
  await expect(page.locator('#request h2')).toHaveText('Type your name');
  await expect(page.locator('#request')).toContainText('Matt approves it here in Shovel Command');
  await expect(page.locator('#request')).not.toContainText('Titan Inventory');
  // Spaces at the ends and doubled inside are the phone keyboard's, not the name: "Rosa Mendez" is what is sent.
  await page.fill('#rq_name', '  Rosa   Mendez ');
  await page.fill('#rq_pin', '4821');
  await page.click('#rq_go');
  await expect(page.locator('#reqsent h2')).toHaveText('Request sent');
  await expect(page.locator('#reqsent')).toContainText('Matt approves it in Shovel Command. Then come back, pick your name and sign in with your PIN.');
  expect(requests(calls)).toEqual([{ action: 'requestProfile', name: 'Rosa Mendez', position: 'Sidewalk crew', pin: '4821' }]);
  expect(calls.length).toBe(0); // the snow backend was never asked
  // Back on the list they find their own name, waiting. The new row: ids 1, 3, 4, 6, 9 -> highest 9 + 1 = 10.
  await page.click('#rq_back');
  await expect(page.locator('#si_who option[value="10"]')).toHaveText('Rosa Mendez (waiting for approval)');
  // Matt's phone: Pending Pat (9) + Rosa (10) = Roster 2. Approve Rosa.
  const matt = await (await browser.newContext()).newPage(); // his own phone: his token never reaches Rosa's
  const mc = await open(matt, { token: 'tok-matt', snow: fakeSnow(world()), inv: invWithSignup(list) });
  await expect(matt.locator('#tabs [data-tab="board"]')).toHaveText('Crew2'); // Crew carries the count (bottom tabs, 11/25/26)
  await toScreen(matt, 'roster');
  await matt.click('[data-approve="10"]');
  await expect(matt.locator('#toast')).toHaveText('Rosa Mendez can sign in now');
  expect(mc.inv.find((x) => x.action === 'approveProfile')).toMatchObject({ id: '10', token: 'tok-matt' });
  // Rosa signs in with her name and the PIN she chose: verifyPin, never claimPin (her PIN is set).
  await page.goto(PAGE);
  await page.selectOption('#si_who', '10');
  await page.fill('#si_pin', '4821');
  await page.click('#si_go');
  await expect(page.locator('#notroster')).toBeVisible(); // signed in; next is her own card (roster self-service)
  expect(calls.inv.filter((c) => c.action === 'verifyPin' || c.action === 'claimPin').map((c) => [c.action, c.id, c.pin])).toEqual([['verifyPin', '10', '4821']]);
});

test('new person: a first name alone, a number for a last name, or nothing is refused on the phone, and nothing is sent', async ({ page }) => {
  const calls = await open(page, { snow: fakeSnow(world()), inv: invWithSignup(PROFILES.map((p) => ({ ...p }))) });
  await page.click('#si_req');
  await page.fill('#rq_pin', '4821');
  for (const [typed, said] of [['', 'Name is required.'], ['   ', 'Name is required.'], ['Rosa', 'Type your first and last name.'],
    ['  Rosa  ', 'Type your first and last name.'], ['Rosa 2', 'Type your first and last name.']]) {
    await page.fill('#rq_name', typed);
    await page.click('#rq_go');
    await expect(page.locator('#rq_err')).toHaveText(said);
  }
  // An initial is a name: "Rosa M." passes the name rule (the PIN rule comes next, and stops it here).
  await page.fill('#rq_name', 'Rosa M.');
  await page.fill('#rq_pin', '12');
  await page.click('#rq_go');
  await expect(page.locator('#rq_err')).toHaveText('PIN is 4 digits.');
  expect(requests(calls)).toEqual([]);
});

test('new person: a name already on the list is caught on the phone, any case or spacing, approved or waiting', async ({ page }) => {
  const calls = await open(page, { snow: fakeSnow(world()), inv: invWithSignup(PROFILES.map((p) => ({ ...p }))) });
  await expect(page.locator('#si_who option')).toHaveCount(6); // the list is in: the phone checks against it
  await page.click('#si_req');
  await page.fill('#rq_pin', '4821');
  for (const typed of ['jordan  demo', ' PENDING PAT ']) { // approved (3), waiting (9)
    await page.fill('#rq_name', typed);
    await page.click('#rq_go');
    await expect(page.locator('#rq_err')).toHaveText(ALREADY);
  }
  expect(requests(calls)).toEqual([]);
});

test("new person: Inventory's own duplicate answer reads right for a name the phone could not see", async ({ page }) => {
  // The phone's list leaves rejected people out (lib/api.js profiles), and a name can arrive after the list was read.
  // Inventory still refuses both: a rejected name is not this person's to take; an approved or waiting one is on the list.
  const inv = (p) => p.action === 'getProfiles' ? { profiles: PROFILES }
    : p.name === 'Rex Rejected' ? { duplicate: true, id: 12, name: 'Rex Rejected', status: 'rejected' }
    : p.name === 'Late Larry' ? { duplicate: true, id: 13, name: 'Late Larry', status: 'approved' }
    : p.name === 'Late Lou' ? { duplicate: true, id: 14, name: 'Late Lou', status: 'pending' } : {};
  await open(page, { snow: fakeSnow(world()), inv });
  await page.click('#si_req');
  await page.fill('#rq_pin', '4821');
  for (const [typed, said] of [['Rex Rejected', 'That name was not approved. Talk to Matt.'], ['Late Larry', ALREADY], ['Late Lou', ALREADY]]) {
    await page.fill('#rq_name', typed);
    await page.click('#rq_go');
    await expect(page.locator('#rq_err')).toHaveText(said);
  }
});

test('new person: Send request is off while the request is on its way; a double tap sends one', async ({ page }) => {
  const calls = await open(page, { snow: fakeSnow(world()), inv: invWithSignup(PROFILES.map((p) => ({ ...p }))),
    invDelay: (p) => (p.action === 'requestProfile' ? 1500 : 0) });
  await page.click('#si_req');
  await page.fill('#rq_name', 'Rosa Mendez');
  await page.fill('#rq_pin', '4821');
  await page.click('#rq_go');
  await expect(page.locator('#rq_go')).toBeDisabled();
  await page.locator('#rq_go').click({ force: true });
  await expect(page.locator('#reqsent')).toBeVisible();
  expect(requests(calls)).toHaveLength(1);
});

test('new person: no signal on Send request says so, and the button comes back for another try', async ({ page }) => {
  // Inventory unreachable: lib/api.js inv() gets nothing readable -> "Couldn't reach the server. Try again."
  await open(page, { snow: fakeSnow(world()), inv: (p) => p.action === 'getProfiles' ? { profiles: PROFILES } : null });
  await page.click('#si_req');
  await page.fill('#rq_name', 'Rosa Mendez');
  await page.fill('#rq_pin', '4821');
  await page.click('#rq_go');
  await expect(page.locator('#rq_err')).toHaveText("Couldn't reach the server. Try again.");
  await expect(page.locator('#rq_go')).toBeEnabled();
});

test('a pending person is told they are waiting, without spending a try', async ({ page }) => {
  const invCalls = [];
  await open(page, { snow: fakeSnow(world()), inv: (p) => { invCalls.push(p.action); return p.action === 'getProfiles' ? { profiles: PROFILES } : { valid: false, attemptsLeft: 5 }; } });
  await page.selectOption('#si_who', '9');
  await page.fill('#si_pin', '9999');
  await page.click('#si_go');
  await expect(page.locator('#si_err')).toContainText('waiting for Matt');
  expect(invCalls).not.toContain('verifyPin');
});

test('a session that expires during a save says sign in again', async ({ page }) => {
  // M6, raised to Important. The token died while the dialog was open.
  await open(page, { token: 'tok-matt', snow: fakeSnow(world(), { saveReply: { ok: false, code: 'signin', reason: 'Session expired. Sign in again.' } }) });
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-edit="site:S1"]');
  await page.click('#s_save');
  await expect(page.locator('#signin')).toBeVisible();
  await expect(page.locator('#si_err')).toContainText('Sign in again');
});

test('after a conflict the app reloads the latest, so the retry can save', async ({ page }) => {
  // M7, raised to Important. Someone else saved S1 (now rev 2). Our first save
  // conflicts; the retry must carry rev 2 and show their change.
  const state = world();
  let first = true;
  const base = fakeSnow(state);
  const calls = await open(page, { token: 'tok-matt', snow: (b) => {
    if (b.action === 'saveSite' && first) {
      first = false;
      state.sites = state.sites.map((s) => (s.id === 'S1' ? { ...s, rev: 2, notes: 'theirs' } : s));
      return { ok: false, code: 'conflict', reason: 'Someone changed this since you opened it. Reload and try again.', version: 'btpanel-1', action: b.action };
    }
    return base(b);
  } });
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-edit="site:S1"]');
  await page.click('#s_save');
  await expect(page.locator('#s_err')).toContainText('Someone changed this');
  await page.keyboard.press('Escape');
  await page.click('[data-edit="site:S1"]');
  await expect(page.locator('#s_notes')).toHaveValue('theirs');
  await page.click('#s_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(calls.filter((c) => c.body.action === 'saveSite').at(-1).body.record.rev).toBe(2);
});

// ---------------- site maps: crew view ----------------
// A 30 m x 10 m walk near PAC at 61.2177 N: 300 m2 = 3,229 sq ft (worked by hand).
const DEGR = Math.PI / 180, RE = 6371000;
const ring = (lng, lat, eastM, northM) => {
  const e = eastM / (RE * Math.cos(lat * DEGR)) / DEGR, n = northM / RE / DEGR;
  return [[lng, lat], [lng + e, lat], [lng + e, lat + n], [lng, lat + n]];
};
const PAC = [-149.8885, 61.2177];
const mapWorld = () => {
  const w = world();
  w.sites = w.sites.map((s) => (s.id === 'S1' ? { ...s, map: { center: PAC, zoom: 18 }, materials_needed: '4-5 bags IceMelt' } : s));
  w.zones = [
    { id: 'Z1', site_id: 'S1', type: 'sidewalk', name: 'Main entry', priority: true, note: 'ADA ramp first', ring: ring(PAC[0], PAC[1], 30, 10), area_sqft: 3229, rev: 1 },
    { id: 'Z2', site_id: 'S1', type: 'heated', name: 'Heated walk', priority: false, note: '', ring: ring(PAC[0], PAC[1] + 0.0003, 20, 5), area_sqft: 1076, rev: 1 },
    { id: 'Z3', site_id: 'S1', type: 'no_touch', name: 'Ski trail', priority: false, note: 'Do not gravel', ring: ring(PAC[0] + 0.0006, PAC[1], 10, 30), area_sqft: 3229, rev: 1 },
  ];
  return w;
};
const PNG1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
async function tiles(page, fail) {
  await page.route((u) => /ancgis\.com|arcgisonline\.com/.test(u.href), (route) =>
    fail ? route.fulfill({ status: 404, body: '' }) : route.fulfill({ contentType: 'image/png', body: PNG1 }));
}
async function openMap(page, token, state, fail) {
  await tiles(page, fail);
  const calls = await open(page, { token, snow: fakeSnow(state) });
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-map="S1"]');
  return calls;
}
const zoneSource = (page) => page.evaluate(() => new Promise((res) => {
  const go = () => { const s = window.SnowMapView && window.SnowMapView.getSource('zones'); if (s && s._data) res(s._data.features.map((f) => ({ id: f.properties.id, type: f.properties.type }))); else setTimeout(go, 100); };
  go();
}));

// Matt 10/4/26: Bootprint's colours, two new types. The legend reads in this
// order everywhere, and Matt's editor offers the same five.
test('the legend and the editor list the five zone types in order', async ({ page }) => {
  await adminMap(page, mapWorld());
  expect(await page.locator('#maplegend span').allTextContents()).toEqual(
    ['Sidewalk', 'Clear 4 ft back', 'Heated: check only, no melt', 'Snow storage', 'Do not touch', 'New concrete: sand only, no salt']); // the last row is the stripes flag (11/12/26), not a sixth type // legend: wording changed on Matt's word 11/12/26 (was "Hand work")
  await page.click('#mapedit');
  await page.click('#ed_new');
  expect(await page.locator('[data-ztype]').evaluateAll((els) => els.map((e) => e.dataset.ztype + ':' + e.textContent))).toEqual(
    ['sidewalk:Sidewalk', 'hand:Hand', 'heated:Heated', 'storage:Snow storage', 'no_touch:Do not touch']);
});

// 10/4/26: the photo switch asked the map about the city photo layer right
// after new Map(), before the style is built. MapLibre logs "non-existing
// layer moa" as a console error on every map open (six in one session in
// Claude's pane). The real library, no patches: five opens, no errors, and the
// switch reads the photo each map opens on: Esri since Matt's 11/27/26 word (it read the city photo before).
test('opening site maps logs no errors, and the photo switch reads Esri', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await openMap(page, 'tok-jordan', mapWorld());
  for (let i = 0; i < 5; i++) {
    await zoneSource(page);
    await expect(page.locator('#photoswitch')).toHaveText('Photo: Esri');
    if (i < 4) { await page.click('nav [data-tab="sites"]'); await page.click('[data-map="S1"]'); }
  }
  expect(errors.filter((e) => /layer|maplibre|Style/i.test(e))).toEqual([]);
});

// Matt, 11/12/26: orange says the job. The legend reads "Clear 4 ft back" / "Despejar 4 pies (1.2 m)"; the old
// "Hand work" / "Trabajo a mano" is nowhere on the screen.
test('the legend names orange by its job, in English', async ({ page }) => {
  await openMap(page, 'tok-jordan', mapWorld());
  await expect(page.locator('#maplegend')).toContainText('Clear 4 ft back');
  await expect(page.locator('#maplegend')).not.toContainText('Hand work');
});

test('the legend names orange by its job, in Spanish', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await openMap(page, 'tok-jordan', mapWorld());
  await expect(page.locator('#maplegend')).toContainText('Despejar 4 pies (1.2 m)');
  await expect(page.locator('#maplegend')).not.toContainText('Clear 4 ft back');
  await expect(page.locator('#maplegend')).not.toContainText('Trabajo a mano');
});

test('the crew map draws every zone with its type and a legend', async ({ page }) => {
  await openMap(page, 'tok-jordan', mapWorld());
  expect(await zoneSource(page)).toEqual([{ id: 'Z1', type: 'sidewalk' }, { id: 'Z2', type: 'heated' }, { id: 'Z3', type: 'no_touch' }]);
  await expect(page.locator('#maplegend')).toContainText('Heated: check only, no melt');
  await expect(page.locator('#maplegend')).toContainText('Do not touch');
  await expect(page.locator('#mapsite')).toContainText('4-5 bags IceMelt');
  // Tiles load here, so no outage banner (gives the tile probe time to answer).
  await page.waitForTimeout(1500);
  await expect(page.locator('#mapwarn')).toBeHidden();
});

test('a priority zone is starred on the map', async ({ page }) => {
  await openMap(page, 'tok-jordan', mapWorld());
  await zoneSource(page);
  await expect(page.locator('.zone-star')).toHaveCount(1);
});

test('tapping a zone shows its details and area', async ({ page }) => {
  await openMap(page, 'tok-jordan', mapWorld());
  await zoneSource(page);
  const pt = await page.evaluate(([lng, lat]) => { const p = window.SnowMapView.project([lng, lat]); const r = window.SnowMapView.getCanvas().getBoundingClientRect(); return { x: r.left + p.x, y: r.top + p.y }; },
    [PAC[0] + 0.00025, PAC[1] + 0.00004]);
  await page.mouse.click(pt.x, pt.y);
  await expect(page.locator('#zonesheet')).toContainText('Main entry');
  await expect(page.locator('#zonesheet')).toContainText('ADA ramp first');
  await expect(page.locator('#zonesheet')).toContainText('3,229 sq ft');
  await expect(page.locator('#zonesheet')).toContainText('Priority');
});

test('a site with no zones says the map is not drawn yet', async ({ page }) => {
  const w = mapWorld(); w.zones = [];
  await openMap(page, 'tok-jordan', w);
  await expect(page.locator('main')).toContainText('Map not drawn yet');
  expect(await page.evaluate(() => !!window.SnowMapView)).toBe(false);
});

test('if the aerial photo fails, the zones still show', async ({ page }) => {
  await openMap(page, 'tok-jordan', mapWorld(), true);
  expect((await zoneSource(page)).length).toBe(3);
  // Visible, not just present: the banner's text is in the page even while hidden.
  await expect(page.locator('#mapwarn')).toBeVisible();
  await expect(page.locator('#mapwarn')).toContainText('Aerial photo unavailable');
});

test('crew have no edit-map button', async ({ page }) => {
  await openMap(page, 'tok-jordan', mapWorld());
  await zoneSource(page);
  await expect(page.locator('#mapedit')).toHaveCount(0);
});

// ---------- site maps: Matt's zone editor ----------
// Corners are clicked at whole pixels; the expected lng/lat is the map's own
// unproject of that same pixel, so the check is exact (1e-6 deg is ~0.1 m).
async function adminMap(page, state) {
  await tiles(page);
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(state) });
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-map="S1"]');
  await page.waitForFunction(() => window.SnowMapView && window.SnowMapView.getSource('zones'));
  return calls;
}
// Pixel offsets from the canvas CENTRE (which is PAC), all west of it: every
// zone in mapWorld starts at PAC's longitude and runs east, so this ground is
// clear at any map height (the map shrinks when the old-map sheet is open).
const CORNERS = [[-150, -60], [-40, -60], [-40, 20], [-150, 20]];
// A person scrolls the map into view before tapping it; so does the test.
const mapInView = (page) => page.locator('#mapbox').evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
async function tapCorners(page, px) {
  const out = [];
  for (const [x, y] of px) {
    await mapInView(page);
    const r = await page.evaluate(() => { const b = window.SnowMapView.getCanvas().getBoundingClientRect(); return { l: b.left + b.width / 2, t: b.top + b.height / 2 }; });
    const cx = Math.round(r.l + x), cy = Math.round(r.t + y);
    await page.mouse.click(cx, cy);
    out.push(await page.evaluate(([a, b]) => { const c = window.SnowMapView.getCanvas().getBoundingClientRect(); const ll = window.SnowMapView.unproject([a - c.left, b - c.top]); return [ll.lng, ll.lat]; }, [cx, cy]));
  }
  return out;
}
const lastCall = (calls, action) => calls.filter((c) => c.body.action === action).at(-1);

test('Matt draws a heated priority zone and it saves with its corners', async ({ page }) => {
  const calls = await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await page.click('#ed_new');
  const want = await tapCorners(page, CORNERS);
  await expect(page.locator('.zone-corner')).toHaveCount(4);
  await page.click('[data-ztype="heated"]');
  await page.check('#z_priority');
  await page.fill('#z_name', 'Back steps');
  await page.fill('#z_note', 'Check the drain');
  await page.click('#z_save');
  await expect(page.locator('#zoneform')).toBeHidden();
  const rec = lastCall(calls, 'saveZone').body.record;
  expect(rec).toMatchObject({ site_id: 'S1', type: 'heated', priority: true, name: 'Back steps', note: 'Check the drain', rev: 0 });
  expect(rec.id).toBeFalsy();
  expect(rec.ring.length).toBe(4);
  rec.ring.forEach((p, i) => { expect(Math.abs(p[0] - want[i][0])).toBeLessThan(1e-6); expect(Math.abs(p[1] - want[i][1])).toBeLessThan(1e-6); });
  expect(await zoneSource(page)).toHaveLength(4); // the new zone is on the map now
  await expect(page.locator('.zone-star')).toHaveCount(2);
});

test('undo takes back the last corner', async ({ page }) => {
  const calls = await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await page.click('#ed_new');
  const want = await tapCorners(page, CORNERS);
  await page.click('#z_undo');
  await expect(page.locator('.zone-corner')).toHaveCount(3);
  await page.click('[data-ztype="sidewalk"]');
  await page.fill('#z_name', 'Three corners');
  await page.click('#z_save');
  await expect(page.locator('#zoneform')).toBeHidden();
  const ring = lastCall(calls, 'saveZone').body.record.ring;
  expect(ring.length).toBe(3);
  expect(Math.abs(ring[2][0] - want[2][0])).toBeLessThan(1e-6);
});

test('two corners is not a zone: blocked before it is sent', async ({ page }) => {
  const calls = await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await page.click('#ed_new');
  await tapCorners(page, CORNERS.slice(0, 2));
  await page.click('[data-ztype="sidewalk"]');
  await page.fill('#z_name', 'Too small');
  await page.click('#z_save');
  await expect(page.locator('#z_err')).toContainText('At least 3 corners');
  expect(calls.filter((c) => c.body.action === 'saveZone')).toHaveLength(0);
});

test('a zone with no type picked is not sent', async ({ page }) => {
  const calls = await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await page.click('#ed_new');
  await tapCorners(page, CORNERS);
  await page.fill('#z_name', 'No type');
  await page.click('#z_save');
  await expect(page.locator('#z_err')).toContainText('Pick a type');
  expect(calls.filter((c) => c.body.action === 'saveZone')).toHaveLength(0);
});

test('Save view stores the map centre and zoom on the site, keeping its other fields', async ({ page }) => {
  const calls = await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await page.evaluate(() => window.SnowMapView.jumpTo({ center: [-149.9, 61.22], zoom: 17.5 }));
  await page.click('#ed_view');
  await expect.poll(() => calls.filter((c) => c.body.action === 'saveSite').length).toBe(1);
  const rec = lastCall(calls, 'saveSite').body.record;
  expect(rec.id).toBe('S1');
  expect(rec.name).toBe('PAC');
  expect(rec.materials_needed).toBe('4-5 bags IceMelt');
  expect(rec.map.zoom).toBeCloseTo(17.5, 6);
  expect(rec.map.center[0]).toBeCloseTo(-149.9, 6);
  expect(rec.map.center[1]).toBeCloseTo(61.22, 6);
});

test('the old-map picture shows beside the map and is never sent or stored', async ({ page }) => {
  const calls = await adminMap(page, mapWorld());
  await page.click('#mapedit');
  // After Edit map, which stores its own on/off flag: from here, nothing new may be kept.
  // R13: every key EXCEPT snow-outlines. Editor saves now keep the zone's outline there, per the outlines spec; the picture rule is unchanged (it is checked on that key below).
  const others = () => page.evaluate(() => JSON.stringify(Object.keys(localStorage).filter((k) => k !== 'snow-outlines').sort().map((k) => [k, localStorage.getItem(k)])));
  const before = await others();
  await page.setInputFiles('#ed_reffile', { name: 'Night 1 - PAC.png', mimeType: 'image/png', buffer: PNG1 });
  await expect(page.locator('#refpanel img')).toBeVisible();
  expect(await page.locator('#refpanel img').getAttribute('src')).toMatch(/^blob:/);
  // Work with the picture open: draw a zone and save the view.
  await page.click('#ed_new');
  await tapCorners(page, CORNERS);
  await page.click('[data-ztype="sidewalk"]');
  await page.fill('#z_name', 'Traced');
  await page.click('#z_save');
  await expect(page.locator('#zoneform')).toBeHidden();
  await page.click('#ed_view');
  await expect.poll(() => calls.filter((c) => c.body.action === 'saveSite').length).toBe(1);
  for (const c of calls) {
    const s = JSON.stringify(c.body);
    expect(s).not.toContain('data:image');
    expect(s).not.toContain('Night 1 - PAC');
    expect(s).not.toContain('blob:');
  }
  expect(await others()).toBe(before);
  // The one key a save does write: the zone's outline, and nothing of the picture.
  const kept = await page.evaluate(() => localStorage.getItem('snow-outlines'));
  expect(kept).not.toBeNull();
  expect(kept).not.toContain('data:image');
  expect(kept).not.toContain('blob:');
  expect(kept).not.toContain('Night 1 - PAC');
  await page.click('#ref_close');
  await expect(page.locator('#refpanel')).toBeHidden();
});

test('editing a zone keeps its id and rev; Archive takes it off the map', async ({ page }) => {
  const calls = await adminMap(page, mapWorld());
  await zoneSource(page);
  await page.click('#mapedit');
  const tapZone = async (lng, lat) => {
    await mapInView(page);
    const pt = await page.evaluate(([a, b]) => { const p = window.SnowMapView.project([a, b]); const r = window.SnowMapView.getCanvas().getBoundingClientRect(); return { x: r.left + p.x, y: r.top + p.y }; }, [lng, lat]);
    await page.mouse.click(pt.x, pt.y);
  };
  await tapZone(PAC[0] + 0.00025, PAC[1] + 0.00004); // Z1, Main entry
  await expect(page.locator('#z_name')).toHaveValue('Main entry');
  await expect(page.locator('.zone-corner')).toHaveCount(4);
  await expect(page.locator('#zonesheet')).toBeHidden(); // editing, not the crew sheet
  await page.fill('#z_name', 'Main entry + ramp');
  await page.click('#z_save');
  await expect(page.locator('#zoneform')).toBeHidden();
  const rec = lastCall(calls, 'saveZone').body.record;
  expect(rec).toMatchObject({ id: 'Z1', rev: 1, name: 'Main entry + ramp', type: 'sidewalk', priority: true, note: 'ADA ramp first' });

  // Z3 is ~240 px east of PAC at z18 (MapLibre zooms are 512 px tiles): off a
  // phone-width map. Pan to it first, as Matt would.
  await page.evaluate(([a, b]) => window.SnowMapView.jumpTo({ center: [a, b] }), [PAC[0] + 0.00065, PAC[1] + 0.0001]);
  await tapZone(PAC[0] + 0.0006 + 0.00005, PAC[1] + 0.0001); // Z3, Ski trail
  await expect(page.locator('#z_name')).toHaveValue('Ski trail');
  await page.click('#z_archive');
  await expect(page.locator('#zoneform')).toBeHidden();
  expect(lastCall(calls, 'archiveZone').body).toMatchObject({ id: 'Z3', rev: 1 });
  expect((await zoneSource(page)).map((z) => z.id)).toEqual(['Z1', 'Z2']);
});

test('Matt gets a map to draw on even before a site has zones', async ({ page }) => {
  const w = mapWorld(); w.zones = [];
  await adminMap(page, w);
  await expect(page.locator('#mapedit')).toBeVisible();
});

test('tapping a corner that is already there does not add another', async ({ page }) => {
  // Found in review: MapLibre fires the map click for a tap on a marker, so a
  // tap to grab corner 2 made A,B,C,D,B -- a spike that encloses only BCD.
  const calls = await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await page.click('#ed_new');
  await tapCorners(page, CORNERS);
  await page.locator('.zone-corner').nth(1).click();
  await expect(page.locator('.zone-corner')).toHaveCount(4);
  await page.click('[data-ztype="sidewalk"]');
  await page.fill('#z_name', 'Four');
  await page.click('#z_save');
  await expect(page.locator('#zoneform')).toBeHidden();
  expect(lastCall(calls, 'saveZone').body.record.ring.length).toBe(4);
});

// Found in review: a save still in flight when Matt taps Done or Back was
// stored by the server but never shown, so he would draw it again.
async function slowZoneSaves(page) {
  await page.route(isSnow, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    if (body.action === 'saveZone') await new Promise((r) => setTimeout(r, 1200));
    await route.fallback();
  });
}
async function drawAndSave(page) {
  await page.click('#mapedit');
  await page.click('#ed_new');
  await tapCorners(page, CORNERS);
  await page.click('[data-ztype="sidewalk"]');
  await page.fill('#z_name', 'Slow one');
  await page.click('#z_save');
}

test('a zone saved while Done is tapped still shows on the map', async ({ page }) => {
  const calls = await adminMap(page, mapWorld());
  await slowZoneSaves(page);
  await drawAndSave(page);
  await page.click('#ed_done');
  await expect.poll(() => calls.filter((c) => c.body.action === 'saveZone').length).toBe(1);
  await expect.poll(async () => (await zoneSource(page)).length, { timeout: 5000 }).toBe(4);
});

test('a zone saved while Back is tapped is there when the map is reopened', async ({ page }) => {
  const calls = await adminMap(page, mapWorld());
  await slowZoneSaves(page);
  await drawAndSave(page);
  await page.click('#mapback');
  await expect.poll(() => calls.filter((c) => c.body.action === 'saveZone').length).toBe(1);
  await page.waitForTimeout(1600); // the slow reply lands after Back
  await page.click('[data-map="S1"]');
  expect(await zoneSource(page)).toHaveLength(4);
});

test('a slow save never draws its zone onto another site opened meanwhile', async ({ page }) => {
  const calls = await adminMap(page, mapWorld());
  await slowZoneSaves(page);
  await drawAndSave(page);
  await page.click('#mapback');
  await page.click('[data-map="S2"]'); // TUDOR-TRANSIT: no zones
  await page.waitForFunction(() => window.SnowMapView && window.SnowMapView.getSource('zones'));
  await expect.poll(() => calls.filter((c) => c.body.action === 'saveZone').length).toBe(1);
  await page.waitForTimeout(1600); // the PAC zone's reply lands now
  expect(await zoneSource(page)).toEqual([]);
});

test('leads have no edit-map button either', async ({ page }) => {
  await openMap(page, 'tok-alex', mapWorld());
  await zoneSource(page);
  await expect(page.locator('#mapedit')).toHaveCount(0);
});

// ---------- the phone's Back button ----------
// Matt, 10/1/26: Back closed the whole app and he had to start over. The app is
// one page, so Back must undo one step at a time: an open box, then the map.
const phoneBack = (page) => page.evaluate(() => history.back());

test('Back on a map returns to the list, not out of the app', async ({ page }) => {
  await openMap(page, 'tok-jordan', mapWorld());
  await zoneSource(page);
  await phoneBack(page);
  await expect(page.locator('.site-card')).toHaveCount(2);
  await expect(page.locator('#mapbox')).toHaveCount(0);
  expect(await page.evaluate(() => window.SnowMapView)).toBeFalsy();
});

test('Back with an edit box open closes the box and stays on the screen', async ({ page }) => {
  await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-edit="site:S1"]');
  await expect(page.locator('#dlg')).toBeVisible();
  await phoneBack(page);
  await expect(page.locator('#dlg')).toBeHidden();
  await expect(page.locator('.site-card')).toHaveCount(2);
});

test('a box closed with Cancel leaves no extra Back step behind', async ({ page }) => {
  await tiles(page);
  await open(page, { token: 'tok-matt', snow: fakeSnow(mapWorld()) });
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-edit="site:S1"]');
  await page.click('#dlgClose');
  await expect(page.locator('#dlg')).toBeHidden();
  // Straight after Cancel: no step left for a dead box (else the next Back does nothing).
  await expect.poll(() => page.evaluate(() => ((history.state && history.state.snow) || []).length)).toBe(0);
  await page.click('[data-map="S1"]');
  await page.waitForFunction(() => window.SnowMapView);
  await phoneBack(page); // one Back: off the map. Not a ghost step for the closed box.
  await expect(page.locator('.site-card')).toHaveCount(2);
  await expect(page.locator('#mapbox')).toHaveCount(0);
});

test('the in-app ‹ Back and the phone Back agree', async ({ page }) => {
  await openMap(page, 'tok-jordan', mapWorld());
  await zoneSource(page);
  await page.click('#mapback');
  await expect(page.locator('.site-card')).toHaveCount(2);
  // Nothing left to undo (history moves a moment later, so wait for it).
  await expect.poll(() => page.evaluate(() => (history.state && history.state.snow) || []).then((s) => s.length)).toBe(0);
});

test('Back while drawing a zone cancels the drawing and keeps the map', async ({ page }) => {
  const calls = await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await page.click('#ed_new');
  await tapCorners(page, CORNERS.slice(0, 2));
  await phoneBack(page);
  await expect(page.locator('#zoneform')).toBeHidden();
  await expect(page.locator('.zone-corner')).toHaveCount(0);
  await expect(page.locator('#mapbox')).toBeVisible();
  expect(calls.filter((c) => c.body.action === 'saveZone')).toHaveLength(0);
  await phoneBack(page); // and the next Back leaves the map
  await expect(page.locator('.site-card')).toHaveCount(2);
});

test('switching zones while drawing does not lose the map on the next Back', async ({ page }) => {
  await adminMap(page, mapWorld());
  await zoneSource(page);
  await page.click('#mapedit');
  await page.click('#ed_new');
  // Cancel and start again in the same instant, before the history has answered the
  // Cancel: the late answer must not cancel the new drawing.
  await page.evaluate(() => { document.getElementById('z_cancel').click(); document.getElementById('ed_new').click(); });
  await expect(page.locator('#zoneform')).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.locator('#zoneform')).toBeVisible(); // still drawing once the history settled
  await phoneBack(page);
  await expect(page.locator('#zoneform')).toBeHidden();
  await expect(page.locator('#mapbox')).toBeVisible();
});

// ---------- polish from the site-maps review (10/1/26) ----------
test('the route edit box says where sites are renamed', async ({ page }) => {
  // Matt, 10/1: tried to rename JBER sites inside the route box, where names are plain text.
  await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  await page.click('[data-edit="route:R1"]');
  await expect(page.locator('#r_hint')).toBeVisible();
  await expect(page.locator('#r_hint')).toContainText('Sites tab');
});

test('materials needed can be typed on a site and is sent with it', async ({ page }) => {
  const w = world();
  w.sites[0] = { ...w.sites[0], materials_needed: '2-4 bags IceMelt' };
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w) });
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-edit="site:S1"]');
  await expect(page.locator('#s_mat')).toHaveValue('2-4 bags IceMelt');
  await page.fill('#s_mat', '3-5 bags IceMelt, gravel at the ramp');
  await page.click('#s_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(calls.filter((c) => c.body.action === 'saveSite').at(-1).body.record.materials_needed).toBe('3-5 bags IceMelt, gravel at the ramp');
});

test('signing out from the map editor clears the map and the old-map picture', async ({ page }) => {
  await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await page.setInputFiles('#ed_reffile', { name: 'Night 1 - PAC.png', mimeType: 'image/png', buffer: PNG1 });
  await expect(page.locator('#refpanel')).toBeVisible();
  await page.click('#signout');
  await expect(page.locator('#signin')).toBeVisible();
  await expect(page.locator('#refpanel')).toHaveCount(0);
  expect(await page.evaluate(() => window.SnowMapView)).toBeFalsy();
});

test('a refused Save view says so, even while a zone is being drawn', async ({ page }) => {
  await tiles(page);
  await open(page, { token: 'tok-matt', snow: fakeSnow(mapWorld(), { saveReply: { ok: false, code: 'invalid', reason: 'Test refusal: not saved' } }) });
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-map="S1"]');
  await page.waitForFunction(() => window.SnowMapView && window.SnowMapView.getSource('zones'));
  await page.click('#mapedit');
  await page.click('#ed_new'); // drawing: the editor's message line is hidden now
  await page.click('#ed_view');
  await expect(page.locator('#toast')).toBeVisible();
  await expect(page.locator('#toast')).toContainText('Test refusal: not saved');
});

// Matt, 10/1/26, tracing PAC: tall buildings lean over the walks in the city's
// photo. A different flight leans differently, so one tap flips the photo.
// Matt, 11/27/26, on the ER map: the city's 2024 photo is out of date, "I think it should just stay on the ESRI". So a map opens
// on Esri (the city layer hidden, Esri always underneath), and one tap shows City 2024, as before.
test('the photo switch: a map opens on Esri, one tap shows the city photo, the next goes back', async ({ page }) => {
  await openMap(page, 'tok-jordan', mapWorld()); // crew get it too: the lean hides walks from them as well
  await zoneSource(page);
  const moa = () => page.evaluate(() => window.SnowMapView.getLayoutProperty('moa', 'visibility') || 'visible');
  await expect(page.locator('#photoswitch')).toHaveText('Photo: Esri');
  expect(await moa()).toBe('none');
  expect(await page.evaluate(() => window.SnowMapView.getLayoutProperty('esri', 'visibility') || 'visible')).toBe('visible');
  await page.click('#photoswitch');
  await expect(page.locator('#photoswitch')).toHaveText('Photo: City 2024');
  expect(await moa()).toBe('visible');
  await page.click('#photoswitch');
  await expect(page.locator('#photoswitch')).toHaveText('Photo: Esri');
  expect(await moa()).toBe('none');
  expect(await zoneSource(page)).toHaveLength(3); // the zones never move
});

// Every site map opens through the one SnowMap.open: the crew's from Sites (above), the Storm tab's, a walk row's (walk on the
// map), Matt's, and Matt's with the editor open. Each starts on Esri. (Print maps for a route opens its maps the same way.)
test('the photo switch: every map opens on Esri: the Storm tab\'s, a walk row\'s, Matt\'s, and his Edit map', async ({ page }) => {
  const esriOnly = async () => {
    await expect(page.locator('#photoswitch')).toHaveText('Photo: Esri');
    await expect.poll(() => page.evaluate(() => window.SnowMapView.getLayoutProperty('moa', 'visibility') || 'visible')).toBe('none');
  };
  await tiles(page);
  await nws(page);
  await openStorm(page, tapWorld(), { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await page.click('.shift-site [data-map="S1"]');
  await zoneSource(page);
  await esriOnly();
  await page.click('#mapback');
  await walkMapBtn(page, 'S1|Z1').click();
  await zoneSource(page);
  await esriOnly();
  await page.click('#mapback');
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-map="S1"]');
  await zoneSource(page);
  await esriOnly();
  await page.click('#mapedit');
  await expect(page.locator('#ed_new')).toBeVisible();
  await esriOnly();
});

// The banner rule is unchanged (Matt, 10/1/26: warn only when NO photo loads at all). With Esri down and the city's photo
// there, a map that stayed on Esri would show no photo AND no banner: so it shows the city photo by itself, the switch says so,
// and one tap still flips it. With both down: the banner, as before (the test above, "if the aerial photo fails").
test('the photo switch: Esri down and the city photo there: the map shows the city photo, no banner', async ({ page }) => {
  await page.route((u) => /arcgisonline\.com/.test(u.href), (route) => route.fulfill({ status: 404, body: '' }));
  await page.route((u) => /ancgis\.com/.test(u.href), (route) => route.fulfill({ contentType: 'image/png', body: PNG1 }));
  await open(page, { token: 'tok-jordan', snow: fakeSnow(mapWorld()) });
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-map="S1"]');
  await zoneSource(page);
  await expect(page.locator('#photoswitch')).toHaveText('Photo: City 2024');
  await expect.poll(() => page.evaluate(() => window.SnowMapView.getLayoutProperty('moa', 'visibility') || 'visible')).toBe('visible');
  await expect(page.locator('#mapwarn')).toBeHidden();
  await page.click('#photoswitch');
  await expect(page.locator('#photoswitch')).toHaveText('Photo: Esri');
});

test('the photo switch: a tap before the photo check answers is the person\'s choice, and the check never undoes it', async ({ page }) => {
  // Esri down, the city photo there, every photo answer held until the crew member has tapped City 2024 and then Esri again.
  let release;
  const gate = new Promise((r) => { release = r; });
  let answered = 0;
  await page.route((u) => /arcgisonline\.com/.test(u.href), async (route) => { await gate; await route.fulfill({ status: 404, body: '' }); answered++; });
  await page.route((u) => /ancgis\.com/.test(u.href), async (route) => { await gate; await route.fulfill({ contentType: 'image/png', body: PNG1 }); answered++; });
  await open(page, { token: 'tok-jordan', snow: fakeSnow(mapWorld()) });
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-map="S1"]');
  await zoneSource(page);
  await page.click('#photoswitch');
  await page.click('#photoswitch');
  await expect(page.locator('#photoswitch')).toHaveText('Photo: Esri');
  release();
  await expect.poll(() => answered).toBeGreaterThanOrEqual(2); // both checks answered (and the tiles behind them)
  await page.waitForTimeout(500);                               // the check's own reply has run
  await expect(page.locator('#photoswitch')).toHaveText('Photo: Esri');
  expect(await page.evaluate(() => window.SnowMapView.getLayoutProperty('moa', 'visibility') || 'visible')).toBe('none');
});

test('the photo switch in Spanish reads Foto: Esri on opening, Foto: Ciudad 2024 after a tap', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await openMap(page, 'tok-jordan', mapWorld());
  await zoneSource(page);
  await expect(page.locator('#photoswitch')).toHaveText('Foto: Esri');
  await page.click('#photoswitch');
  await expect(page.locator('#photoswitch')).toHaveText('Foto: Ciudad 2024');
});

// Matt, 10/1/26, first real trace: "I'm trying to move the map. It places a dot.
// I can't delete them. And I'm trying to spin the map."
test('in Move map mode a tap adds no corner; switching back adds again', async ({ page }) => {
  await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await page.click('#ed_new');
  await tapCorners(page, CORNERS.slice(0, 2));
  await expect(page.locator('#z_mode')).toContainText('Adding corners');
  await page.click('#z_mode');
  await expect(page.locator('#z_mode')).toContainText('Moving map');
  await tapCorners(page, CORNERS.slice(2, 3));
  await expect(page.locator('.zone-corner')).toHaveCount(2);
  await page.click('#z_mode');
  await tapCorners(page, CORNERS.slice(2, 3));
  await expect(page.locator('.zone-corner')).toHaveCount(3);
});

test('a tapped corner can be deleted, and Undo brings it back', async ({ page }) => {
  const calls = await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await page.click('#ed_new');
  const want = await tapCorners(page, CORNERS);
  await expect(page.locator('#z_delcorner')).toBeDisabled(); // nothing chosen yet
  await page.locator('.zone-corner').nth(1).click();
  await expect(page.locator('.zone-corner.sel')).toHaveCount(1);
  await page.click('#z_delcorner');
  await expect(page.locator('.zone-corner')).toHaveCount(3);
  await page.click('#z_undo');
  await expect(page.locator('.zone-corner')).toHaveCount(4);
  await page.locator('.zone-corner').nth(1).click();
  await page.click('#z_delcorner');
  await page.click('[data-ztype="sidewalk"]');
  await page.fill('#z_name', 'Three left');
  await page.click('#z_save');
  await expect(page.locator('#zoneform')).toBeHidden();
  const ring = lastCall(calls, 'saveZone').body.record.ring;
  expect(ring.length).toBe(3);
  [want[0], want[2], want[3]].forEach((w, i) => { expect(Math.abs(ring[i][0] - w[0])).toBeLessThan(1e-6); expect(Math.abs(ring[i][1] - w[1])).toBeLessThan(1e-6); });
});

test('the map turns with buttons and the compass turns it back to north', async ({ page }) => {
  await adminMap(page, mapWorld());
  await page.click('#mapedit');
  const bearing = () => page.evaluate(() => window.SnowMapView.getBearing());
  await page.click('#ed_rotr');
  await expect.poll(bearing).toBeCloseTo(15, 3);
  await page.click('#ed_rotl');
  await page.click('#ed_rotl');
  await expect.poll(bearing).toBeCloseTo(-15, 3);
  await page.click('.maplibregl-ctrl-compass');
  await expect.poll(bearing).toBeCloseTo(0, 3);
});

// Matt, 10/1/26: "is rotating it gone because I saved it" -- Save view kept the
// spot and zoom but dropped the turn. The turn is part of the view.
test('Save view keeps the turn, and the map reopens turned', async ({ page }) => {
  const calls = await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await page.click('#ed_rotr');
  await page.click('#ed_rotr'); // 30 degrees
  await expect.poll(() => page.evaluate(() => window.SnowMapView.getBearing())).toBeCloseTo(30, 3);
  await page.click('#ed_view');
  await expect.poll(() => calls.filter((c) => c.body.action === 'saveSite').length).toBe(1);
  expect(lastCall(calls, 'saveSite').body.record.map.bearing).toBeCloseTo(30, 3);
  await page.click('#mapback');
  await page.click('[data-map="S1"]');
  await page.waitForFunction(() => window.SnowMapView);
  expect(await page.evaluate(() => window.SnowMapView.getBearing())).toBeCloseTo(30, 3);
});

// Matt, 10/1/26: drew all the way round PAC tapping New zone between walks,
// thinking each was banked. Every New zone silently threw the last one away.
test('New zone never throws away a zone in progress', async ({ page }) => {
  await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await page.click('#ed_new');
  await tapCorners(page, CORNERS.slice(0, 3));
  await page.click('#ed_new');
  await expect(page.locator('.zone-corner')).toHaveCount(3);
  await expect(page.locator('#toast')).toContainText('Save or Cancel this zone first');
});

test('Done never throws away a zone in progress', async ({ page }) => {
  await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await page.click('#ed_new');
  await tapCorners(page, CORNERS.slice(0, 3));
  await page.click('#ed_done');
  await expect(page.locator('.zone-corner')).toHaveCount(3);
  await expect(page.locator('#zoneform')).toBeVisible();
  await expect(page.locator('#toast')).toContainText('Save or Cancel this zone first');
});

// ---------- import from Bootprint (Matt, 10/1/26: trace in Bootprint, bring it here) ----------
const mPin = (x, y) => ({ lat: PAC[1] + y / RE / DEGR, lng: PAC[0] + x / (RE * Math.cos(PAC[1] * DEGR)) / DEGR, accuracy: 0 });
const bpRect = (x, y) => [mPin(x, y), mPin(x + 10, y), mPin(x + 10, y + 5), mPin(x, y + 5)];
const bpExport = () => Buffer.from(JSON.stringify({
  schema: 'bootprint-library-export', version: 1, exportedAt: '2026-10-01T18:00:00Z',
  jobs: [
    { id: 'FARJOB', name: 'FAR-SECRET-JOB', zones: [{ id: 1, name: 'Far walk', mode: 'area', surface: 'walk', pins: bpRect(0, 20000), widthFt: '' }] },
    { id: 'NEAR', name: 'Near PAC', zones: [
      { id: 1, name: 'West walk', mode: 'area', surface: 'walk', pins: bpRect(-80, -20), widthFt: '' },
      { id: 2, name: 'Lot', mode: 'area', surface: 'plow', pins: bpRect(-80, -60), widthFt: '' },
      { id: 3, name: 'Back run', mode: 'line', surface: 'walk', pins: [mPin(-80, -30), mPin(-50, -30)], widthFt: '6' },
    ] },
  ],
  prefs: { snowTerms: 'PREF-SECRET' },
}));
async function importFile(page, buf) {
  await page.setInputFiles('#ed_bpfile', { name: 'bootprint-library-2026-10-01.json', mimeType: 'application/json', buffer: buf });
}

test('a Bootprint job imports its walks as sidewalk zones, and nothing else leaves the laptop', async ({ page }) => {
  const calls = await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await importFile(page, bpExport());
  await expect(page.locator('#bp_jobs [data-bpjob]').first()).toContainText('Near PAC'); // nearest the site first
  await page.locator('#bp_jobs [data-bpjob]').first().click();
  await expect(page.locator('#bp_sum')).toContainText('2 walks to add');
  await expect(page.locator('#bp_sum')).toContainText('1 lot');
  await page.click('#bp_add');
  await expect.poll(() => calls.filter((c) => c.body.action === 'saveZone').length).toBe(2);
  const recs = calls.filter((c) => c.body.action === 'saveZone').map((c) => c.body.record);
  expect(recs.map((r) => [r.name, r.type, r.site_id, r.from])).toEqual([
    ['West walk', 'sidewalk', 'S1', 'bootprint:NEAR:1'], ['Back run', 'sidewalk', 'S1', 'bootprint:NEAR:3']]);
  expect(recs[1].ring.length).toBe(4); // the run came across as a strip
  await expect.poll(async () => (await zoneSource(page)).length).toBe(5);
  await expect(page.locator('#toast')).toContainText('Added 2');
  for (const c of calls) {
    const s = JSON.stringify(c.body);
    expect(s).not.toContain('FAR-SECRET-JOB');
    expect(s).not.toContain('PREF-SECRET');
    expect(s).not.toContain('bootprint-library-2026');
  }
});

// Matt 10/4/26: hand work keeps its own colour, and a pile shows the Bobcat
// operator where snow goes. A pile is not a walk, so it is counted on its own.
test('hand work and snow piles import as their own types, and piles are not called walks', async ({ page }) => {
  const calls = await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await importFile(page, Buffer.from(JSON.stringify({ schema: 'bootprint-library-export', version: 1, jobs: [
    { id: 'NEAR', name: 'Near PAC', zones: [
      { id: 1, name: 'Front walk', mode: 'area', surface: 'walk', pins: bpRect(-80, -20), widthFt: '' },
      { id: 2, name: 'Lot cleanout', mode: 'area', surface: 'hand', pins: bpRect(-80, -40), widthFt: '' },
      { id: 3, name: 'Snow pile 1', mode: 'area', surface: 'storage', pins: bpRect(-80, -60), widthFt: '' },
    ] }] })));
  // The job button: 2 walks (front walk + lot cleanout), 1 snow pile.
  await expect(page.locator('#bp_jobs [data-bpjob]').first()).toContainText('2 walks · 1 snow pile');
  await page.locator('#bp_jobs [data-bpjob]').first().click();
  await expect(page.locator('#bp_sum')).toContainText('2 walks · 1 snow pile to add');
  await page.click('#bp_add');
  await expect.poll(() => calls.filter((c) => c.body.action === 'saveZone').length).toBe(3);
  expect(calls.filter((c) => c.body.action === 'saveZone').map((c) => [c.body.record.name, c.body.record.type])).toEqual([
    ['Front walk', 'sidewalk'], ['Lot cleanout', 'hand'], ['Snow pile 1', 'storage']]);
});

test('importing the same Bootprint job twice adds nothing the second time', async ({ page }) => {
  const calls = await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await importFile(page, bpExport());
  await page.locator('#bp_jobs [data-bpjob]').first().click();
  await page.click('#bp_add');
  await expect.poll(() => calls.filter((c) => c.body.action === 'saveZone').length).toBe(2);
  await importFile(page, bpExport());
  await page.locator('#bp_jobs [data-bpjob]').first().click();
  await expect(page.locator('#bp_sum')).toContainText('0 walks to add');
  await expect(page.locator('#bp_sum')).toContainText('2 already imported');
  await expect(page.locator('#bp_add')).toBeDisabled();
});

// Matt's imports, 10/4/26: the job list rendered off screen, ~1 zone per 2-3 s
// saved with no word on screen, and Done mid-way stopped it ("Added 2 of 5").
test('the Bootprint job list is brought onto the screen when the file is read', async ({ page }) => {
  await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await page.evaluate(() => window.scrollTo(0, 0)); // where Matt was: the map buttons at the top
  await importFile(page, bpExport());
  await expect(page.locator('#bp_jobs [data-bpjob]').first()).toBeVisible();
  // toBeVisible passes off screen; the list's top must be inside the window.
  await expect.poll(() => page.locator('#bp_jobs').evaluate((el) => {
    const r = el.getBoundingClientRect(); return r.top >= 0 && r.top < window.innerHeight;
  })).toBe(true);
});

async function importSlowly(page) {
  const calls = await adminMap(page, mapWorld());
  await slowZoneSaves(page); // 1.2 s per zone; bpExport's near job has 2
  await page.click('#mapedit');
  await importFile(page, bpExport());
  await page.locator('#bp_jobs [data-bpjob]').first().click();
  await page.click('#bp_add');
  await expect(page.locator('#bp_add')).toHaveText('Adding 1 of 2…');
  return calls;
}
const zoneSaves = (calls) => calls.filter((c) => c.body.action === 'saveZone').length;

test('an import says "Adding n of N…" and locks its panel until it is done', async ({ page }) => {
  const calls = await importSlowly(page);
  await expect(page.locator('#bp_add')).toBeDisabled();
  await expect(page.locator('#bp_cancel')).toBeDisabled();
  await expect(page.locator('#bp_jobs [data-bpjob]').first()).toBeDisabled();
  await expect(page.locator('#bp_add')).toHaveText('Adding 2 of 2…', { timeout: 3000 });
  await expect(page.locator('#toast')).toContainText('Added 2 zones from Bootprint');
  expect(zoneSaves(calls)).toBe(2);
  await expect(page.locator('#bpimport')).toBeHidden();
});

test('Done, New zone and a tab mid-import are refused with a word, and every zone still saves', async ({ page }) => {
  const calls = await importSlowly(page);
  for (const sel of ['#ed_done', '#ed_new', 'nav [data-tab="routes"]']) {
    await page.evaluate(() => { document.getElementById('toast').style.display = 'none'; }); // the next toast must be a new one
    await page.click(sel);
    await expect(page.locator('#toast')).toBeVisible();
    await expect(page.locator('#toast')).not.toContainText('Added');
  }
  await expect(page.locator('#zoneform')).toBeHidden();   // New zone did not start a drawing
  await expect(page.locator('#bpimport')).toBeVisible();  // Done did not close the editor
  await expect(page.locator('#toast')).toContainText('Added 2 zones from Bootprint', { timeout: 5000 });
  expect(zoneSaves(calls)).toBe(2);
  await expect(page.locator('#ed_new')).toBeVisible();    // still in the editor, on the map
});

test('the phone\'s Back and ‹ Back mid-import leave the map open, and the import finishes', async ({ page }) => {
  const calls = await importSlowly(page);
  for (const press of [() => phoneBack(page), () => page.click('#mapback')]) {
    await page.evaluate(() => { document.getElementById('toast').style.display = 'none'; }); // the next toast must be a new one
    await press();
    await expect(page.locator('#toast')).toBeVisible();
    await expect(page.locator('#toast')).not.toContainText('Added'); // Matt was told why, before the end
    await expect(page.locator('#mapbox')).toBeVisible();
  }
  await expect(page.locator('#toast')).toContainText('Added 2 zones from Bootprint', { timeout: 5000 });
  expect(zoneSaves(calls)).toBe(2);
  await expect.poll(async () => (await zoneSource(page)).length).toBe(5);
  // Once done, Back works as before: it closes the map.
  await phoneBack(page);
  await expect(page.locator('#mapbox')).toHaveCount(0);
});

test('the file pickers do not open mid-import', async ({ page }) => {
  await importSlowly(page);
  let opened = 0;
  page.on('filechooser', () => { opened++; });
  await page.click('label.filebtn:has(#ed_bpfile)');
  await page.click('label.filebtn:has(#ed_reffile)');
  await page.waitForTimeout(400);
  expect(opened).toBe(0);
  await expect(page.locator('#toast')).toBeVisible();
});

// Matt 10/4/26: mapping site after site, the editor dropped back to view after
// every Back and every reload. Edit map now stays on until Done.
const inEditor = (page) => expect(page.locator('#ed_new')).toBeVisible();
async function reopenS1(page) {
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-map="S1"]');
  await page.waitForFunction(() => window.SnowMapView && window.SnowMapView.getSource('zones'));
}

test('Edit map stays on after ‹ Back, the phone\'s Back and a reload, until Done', async ({ page }) => {
  await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await inEditor(page);
  await page.click('#mapback');
  await page.click('[data-map="S2"]'); // another site: still in the editor
  await inEditor(page);
  await expect(page.locator('#mapedit')).toBeHidden();
  await phoneBack(page);
  await expect(page.locator('#mapbox')).toHaveCount(0);
  await page.reload();
  await reopenS1(page);
  await inEditor(page);
  await page.click('#ed_done');
  await expect(page.locator('#ed_new')).toHaveCount(0);
  await page.click('#mapback');
  await reopenS1(page);
  await expect(page.locator('#mapedit')).toBeVisible(); // Done ended it: the map opens to view
  await expect(page.locator('#ed_new')).toHaveCount(0);
});

test('signing out ends Edit map: the next map opens to view', async ({ page }) => {
  await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await inEditor(page);
  await page.click('#signout');
  expect(await page.evaluate(() => localStorage.getItem('titan-snow-editing'))).toBeNull();
});

test('a crew phone never opens a map in the editor, whatever this device remembers', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('titan-snow-editing', '1'));
  await openMap(page, 'tok-jordan', mapWorld());
  await zoneSource(page);
  await expect(page.locator('#ed_new')).toHaveCount(0);
  await expect(page.locator('#edbar')).toHaveCount(0);
});

// 10/9/26, Fire Station #10 (14861 Mountain Air Dr): MapLibre parses an inline style on
// the NEXT ANIMATION FRAME, and frames stop while the page is off screen (the phone's
// screen off, the app behind another; the desktop pane's window hidden). SnowMap.open
// still hands the map over after its 8 s fallback, so Edit map came on over a map whose
// style was not parsed yet: the editor's addSource('draft') threw "Style is not done
// loading", the bar never came, and with Edit map remembered the map said it couldn't
// load. The aerial tiles are held open as well, as they were that night: the editor
// must never wait for the photo, which may never come.
// Frames are held from the tap on the site until the test lets them go; MapLibre looks
// requestAnimationFrame up on each call, so the page's own copy is what it gets. The stub
// stays in place and passes frames through once released: Playwright's own in-page script
// keeps a bound copy of whatever it first found there, and polls its waits with it.
const tilesHang = (page) => page.route((u) => /ancgis\.com|arcgisonline\.com/.test(u.href), () => { /* never answered */ });
const holdFrames = (page) => page.evaluate(() => {
  const real = window.requestAnimationFrame.bind(window), held = [];
  let holding = true;
  window.requestAnimationFrame = (cb) => (holding ? (held.push(cb), 0) : real(cb));
  window.__frames = { release: () => { holding = false; held.splice(0).forEach((cb) => real(cb)); } };
});
const releaseFrames = (page) => page.evaluate(() => window.__frames.release());
const draftFeatures = (page) => page.evaluate(() => {
  const s = window.SnowMapView.getSource('draft'), d = s && s._data;
  return !d ? -1 : d.type === 'FeatureCollection' ? d.features.length : 1;
});
async function unparsedMap(page, errors) {
  page.on('pageerror', (e) => errors.push(String(e)));
  await tilesHang(page);
  await open(page, { token: 'tok-matt', snow: fakeSnow(mapWorld()) });
  await page.click('nav [data-tab="sites"]');
  await holdFrames(page);
  await page.click('[data-map="S1"]');
  // The 8 s fallback hands the map over with its style still unparsed (no zones source yet).
  await expect(page.locator('#mapedit')).toBeEnabled({ timeout: 12000 });
  expect(await page.evaluate(() => !!window.SnowMapView.getSource('zones'))).toBe(false);
}

test('Edit map on a map whose style is still unparsed: the bar comes, and the import previews once the style parses', async ({ page }) => {
  const errors = [];
  await unparsedMap(page, errors);
  await page.click('#mapedit');
  await expect(page.locator('#ed_new')).toBeVisible();
  await expect(page.locator('#ed_bpfile')).toHaveCount(1);
  await expect(page.locator('#ed_reffile')).toHaveCount(1);
  // The file can be picked and the job chosen before the style is there; the preview waits for it.
  await importFile(page, bpExport());
  await page.locator('#bp_jobs [data-bpjob]').first().click();
  await expect(page.locator('#bp_sum')).toContainText('2 walks to add');
  expect(await draftFeatures(page)).toBe(-1);
  await releaseFrames(page);
  await page.waitForFunction(() => window.SnowMapView.getSource('zones'));
  await expect.poll(() => draftFeatures(page)).toBe(2);
  // The photo never came (its tiles are still held): the preview did not wait for it.
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => window.SnowMapView.isStyleLoaded())).toBe(false);
  expect(errors).toEqual([]);
});

test('with Edit map remembered, a map whose style is still unparsed opens in the editor, and a zone can be started', async ({ page }) => {
  const errors = [];
  await page.addInitScript(() => localStorage.setItem('titan-snow-editing', '1'));
  await unparsedMap(page, errors);
  await expect(page.locator('#ed_new')).toBeVisible();
  await expect(page.locator('#mapwarn')).not.toContainText("couldn't load");
  await page.click('#ed_new');
  await expect(page.locator('#zoneform')).toBeVisible();
  // Corners tapped before the style is there are kept (the markers are the page's own);
  // their outline is drawn the moment the draft arrives with the style.
  await tapCorners(page, CORNERS.slice(0, 3));
  await expect(page.locator('.zone-corner')).toHaveCount(3);
  expect(await draftFeatures(page)).toBe(-1);
  await releaseFrames(page);
  await page.waitForFunction(() => window.SnowMapView.getSource('zones'));
  await expect.poll(() => draftFeatures(page)).toBe(1); // the outline, drawn on the draft that arrived with the style
  expect(await page.evaluate(() => window.SnowMapView.getSource('draft')._data.geometry.type)).toBe('Polygon');
  expect(errors).toEqual([]);
});

test('a file that is not a Bootprint export is refused with a reason', async ({ page }) => {
  await adminMap(page, mapWorld());
  await page.click('#mapedit');
  await importFile(page, Buffer.from('{"hello": 1}'));
  await expect(page.locator('#toast')).toContainText('not a Bootprint export');
  await expect(page.locator('#bp_jobs')).toHaveCount(0);
});

// ---------- pairings (sub-project 4, 10/1/26) ----------
test('the roster card edits the Crew Board fields and sends them', async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  await toScreen(page, 'roster');
  await page.click('[data-open="C03"]');
  await page.click('#w_edit');
  await page.selectOption('#f_rides_with', 'C01');
  await page.selectOption('#f_gear', 'needs_issued');
  await page.check('input[data-list="keep_apart_from"][value="C01"]');
  await page.fill('#f_seasons', '2');
  await page.click('#f_save');
  await expect(page.locator('#dlg')).toBeHidden();
  const r = calls.filter((c) => c.body.action === 'saveCrew').at(-1).body.record;
  expect([r.rides_with, r.gear, r.keep_apart_from, r.works_well_with, r.seasons]).toEqual(['C01', 'needs_issued', ['C01'], [], 2]);
});

test('a site can be marked as needing a clearance', async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-edit="site:S1"]');
  await page.fill('#s_clear', 'JBER');
  await page.click('#s_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(calls.filter((c) => c.body.action === 'saveSite').at(-1).body.record.needs_clearance).toBe('JBER');
});

test('a blank clearance and blank seasons are sent as empty, never invented', async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-edit="site:S1"]');
  await page.click('#s_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(calls.filter((c) => c.body.action === 'saveSite').at(-1).body.record.needs_clearance).toBe(null);
  await toScreen(page, 'roster');
  await page.click('[data-open="C03"]');
  await page.click('#w_edit');
  await page.click('#f_save');
  await expect(page.locator('#dlg')).toBeHidden();
  const r = calls.filter((c) => c.body.action === 'saveCrew').at(-1).body.record;
  expect([r.seasons, r.rides_with, r.gear]).toEqual([null, null, null]);
});

test('Matt places a lead and a member; one move per tap', async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  await page.click('nav [data-tab="board"]');
  await page.click('.chip[data-worker="C01"]');
  await page.click('[data-place="R1"][data-role="lead"]');
  await expect(page.locator('[data-route="R1"] .chip')).toHaveCount(1);
  await page.click('.chip[data-worker="C03"]');
  await page.click('[data-place="R1"][data-role="member"]');
  await expect(page.locator('[data-route="R1"] .chip')).toHaveCount(2);
  expect(calls.filter((c) => c.body.action === 'addMove').map((c) => [c.body.record.worker, c.body.record.role])).toEqual([['C01', 'lead'], ['C03', 'member']]);
});

test('a route warns, never blocks: no driver on a crew of one', async ({ page }) => {
  const w = world(); w.crew = w.crew.map((c) => ({ ...c, can_drive: false }));
  await open(page, { token: 'tok-matt', snow: fakeSnow(w) });
  await page.click('nav [data-tab="board"]');
  await page.click('.chip[data-worker="C01"]');
  await page.click('[data-place="R1"][data-role="lead"]');
  await expect(page.locator('[data-route="R1"] .warns')).toContainText('Nobody on this route can drive');
});

test("a lead who can't drive is placed anyway, and the route names them (Matt, 10/7/26 field test)", async ({ page }) => {
  const w = world(); w.crew = w.crew.map((c) => ({ ...c, can_drive: c.id === 'C03' }));   // Alex can't, Jordan can
  await open(page, { token: 'tok-matt', snow: fakeSnow(w) });
  await page.click('nav [data-tab="board"]');
  await page.click('.chip[data-worker="C01"]');
  await page.click('[data-place="R1"][data-role="lead"]');
  await page.click('.chip[data-worker="C03"]');
  await page.click('[data-place="R1"][data-role="member"]');
  await expect(page.locator('[data-route="R1"] .chip')).toHaveCount(2);                 // placed, not blocked
  await expect(page.locator('[data-route="R1"] .warns [data-rule="lead-no-licence"]')).toHaveText("Alex Test leads but can't drive");
  await expect(page.locator('[data-route="R1"] .warns')).not.toContainText('Nobody on this route can drive');   // Jordan drives
});

test('a site with no clearance set never warns about clearance', async ({ page }) => {
  await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  await page.click('nav [data-tab="board"]');
  await page.click('.chip[data-worker="C03"]');
  await page.click('[data-place="R1"][data-role="member"]');
  await expect(page.locator('[data-route="R1"] .chip')).toHaveCount(1);
  await expect(page.locator('[data-route="R1"] .warns li[data-rule^="clearance"]')).toHaveCount(0);
});

test('a site that needs a clearance warns about who lacks it', async ({ page }) => {
  const w = world(); w.sites = w.sites.map((s) => (s.id === 'S1' ? { ...s, needs_clearance: 'JBER' } : s));
  await open(page, { token: 'tok-matt', snow: fakeSnow(w) });
  await page.click('nav [data-tab="board"]');
  await page.click('.chip[data-worker="C03"]');
  await page.click('[data-place="R1"][data-role="member"]');
  await expect(page.locator('[data-route="R1"] .warns li[data-rule="clearance"]')).toContainText('Jordan Demo: no JBER clearance');
});

test('an archived worker never shows on the board', async ({ page }) => {
  const w = world(); w.crew.push({ id: 'C09', name: 'Gone Worker', archived: true, rev: 1 });
  w.moves = [{ id: 'M1', at: '2026-10-01T17:00:00.000-08:00', worker: 'C09', to_route: 'R1', role: 'lead' }];
  await open(page, { token: 'tok-matt', snow: fakeSnow(w) });
  await page.click('nav [data-tab="board"]');
  await expect(page.locator('[data-route="R1"]')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Gone Worker');
});

test('the person card shows placed routes, shifts worked and gear on hand', async ({ page }) => {
  const w = world();
  w.moves = [{ id: 'M1', at: '2026-10-01T17:00:00.000-08:00', worker: 'C01', to_route: 'R1', role: 'lead' }];
  w.callouts = [{ id: 'night-2026-10-01', shift: 'night-2026-10-01', roster: { R1: { lead: 'C01', members: [] } }, rev: 1 }];
  w.gear = [{ id: 'G1', date: '2026-10-01', shift: 'night-2026-10-01', at: '2026-10-01T17:05:00.000-08:00', worker: 'C01', type: 'issued', item: 'Parka' }];
  await open(page, { token: 'tok-matt', snow: fakeSnow(w) });
  await page.click('nav [data-tab="board"]');
  await page.click('.chip[data-worker="C01"]');
  await page.click('[data-act="card"]');
  await expect(page.locator('#dlgIn')).toContainText('N1 from 10/1');
  await expect(page.locator('#dlgIn')).toContainText('1 night · 0 days');
  await expect(page.locator('#dlgIn')).toContainText('Parka');
  await expect(page.locator('#dlgIn')).toContainText('slow starter'); // Matt's own card: private fields show
});

test('crew and leads have no Board tab', async ({ page }) => {
  await open(page, { token: 'tok-jordan', snow: fakeSnow(world()) });
  await expect(page.locator('nav [data-tab="routes"]')).toBeVisible();
  await expect(page.locator('nav [data-tab="board"]')).toHaveCount(0);
});

test('Post offers the shifts around now with none picked: 8:59 AM', async ({ page }) => {
  await open(page, { token: 'tok-matt', snow: fakeSnow(world()), clockAt: '2026-10-02T08:59:00-08:00' });
  await page.click('nav [data-tab="board"]');
  await page.click('#post');
  await expect(page.locator('[data-shift]')).toHaveText(['Night of 10/1', 'Day of 10/2', 'Night of 10/2']);
  await expect(page.locator('[data-shift][aria-pressed="true"]')).toHaveCount(0);
});

test('Post at 9:00 AM offers today and tonight', async ({ page }) => {
  await open(page, { token: 'tok-matt', snow: fakeSnow(world()), clockAt: '2026-10-02T09:00:00-08:00' });
  await page.click('nav [data-tab="board"]');
  await page.click('#post');
  await expect(page.locator('[data-shift]')).toHaveText(['Day of 10/2', 'Night of 10/2']);
});

test('posting sends the chosen shift and clears "Changed since post"', async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()), clockAt: '2026-10-01T16:00:00-08:00' });
  await page.click('nav [data-tab="board"]');
  await expect(page.locator('#crewsees')).toContainText('Not posted');
  await page.click('.chip[data-worker="C01"]');
  await page.click('[data-place="R1"][data-role="lead"]');
  await expect(page.locator('#changed')).toBeVisible();
  await page.click('#post');
  await page.click('[data-shift="night-2026-10-01"]');
  await expect.poll(() => calls.filter((c) => c.body.action === 'post').length).toBe(1);
  expect(calls.filter((c) => c.body.action === 'post')[0].body.shift).toBe('night-2026-10-01');
  await expect(page.locator('#changed')).toBeHidden();
  await expect(page.locator('#crewsees')).toContainText('Night of 10/1');
});

test('Post waits for a move that is still saving', async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()), clockAt: '2026-10-01T16:00:00-08:00' });
  await page.route(isSnow, async (route) => {
    const b = JSON.parse(route.request().postData() || '{}');
    if (b.action === 'addMove') await new Promise((r) => setTimeout(r, 1200));
    await route.fallback();
  });
  await page.click('nav [data-tab="board"]');
  await page.click('.chip[data-worker="C01"]');
  await page.click('[data-place="R1"][data-role="lead"]');
  await expect(page.locator('#post')).toBeDisabled();
  await expect(page.locator('#post')).toBeEnabled({ timeout: 5000 });
  expect(calls.filter((c) => c.body.action === 'addMove').length).toBe(1);
});

test('Callout saves the board for the chosen shift', async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()), clockAt: '2026-10-01T20:00:00-08:00' });
  await page.click('nav [data-tab="board"]');
  await page.click('.chip[data-worker="C01"]');
  await page.click('[data-place="R1"][data-role="lead"]');
  await expect(page.locator('[data-route="R1"] .chip')).toHaveCount(1);
  await page.click('#callout');
  await page.click('[data-shift="night-2026-10-01"]');
  await page.click('#co_save');
  await expect.poll(() => calls.filter((c) => c.body.action === 'saveCallout').length).toBe(1);
  expect(calls.filter((c) => c.body.action === 'saveCallout')[0].body.record).toMatchObject({ shift: 'night-2026-10-01', roster: { R1: { lead: 'C01', members: [] } }, rev: 0 });
});

const POST = { id: 'P1', rev: 1, shift: 'night-2026-10-01', posted_at: '2026-10-02T00:12:00.000Z',
  routes: [{ id: 'R2', name: 'N2', sites: [{ id: 'S2', name: 'TUDOR-TRANSIT' }], lead: 'C01', members: [] },
           { id: 'R1', name: 'N1', sites: [{ id: 'S1', name: 'PAC' }], lead: 'C01', members: ['C03'] }],
  people: { C01: { name: 'Alex Test', phone: '555-0101', shifts: { night: 3, day: 1 } },
            C03: { name: 'Jordan Demo', phone: '555-0103', shifts: { night: 2, day: 0 } } } };

test('crew see their own route first, partners and sites', async ({ page }) => {
  const w = world(); w.posts = [POST];
  await open(page, { token: 'tok-jordan', snow: fakeSnow(w), clockAt: '2026-10-01T18:00:00-08:00' });
  await expect(page.locator('.tonight-route').first()).toContainText('N1');
  await expect(page.locator('.tonight-route').first()).toContainText('Alex Test');
  await expect(page.locator('.tonight-route').first().locator('[data-map="S1"]')).toBeVisible();
  await expect(page.locator('.tonight-route').first().locator('a[href="tel:555-0101"]')).toHaveCount(1);
  await expect(page.locator('#tonight-head')).toContainText('Night of 10/1');
});

// Worked on paper: this world's S1 is PAC with no zones, so the sign-in sends no point for it; give it the address
// '100 Test Way' and the link is the address, encoded: space -> %20, so destination=100%20Test%20Way.
// Jordan is on N1 (R1), so N1 is the first .tonight-route; its list holds S1 only.
test('tonight: each site line has Directions after Map', async ({ page }) => {
  const w = world(); w.posts = [POST]; w.sites[0].address = '100 Test Way';
  await open(page, { token: 'tok-jordan', snow: fakeSnow(w), clockAt: '2026-10-01T18:00:00-08:00' });
  const li = page.locator('.tonight-route').first().locator('li', { has: page.locator('[data-map="S1"]') });
  const a = li.locator('a[data-directions]');
  await expect(a).toHaveCount(1);
  await expect(a).toHaveAttribute('href', 'https://www.google.com/maps/dir/?api=1&destination=100%20Test%20Way&travelmode=driving');
  expect(await a.evaluate((el) => el.previousElementSibling.getAttribute('data-map'))).toBe('S1');
  // 320 px, on paper: the line fits its card and the link is as tall as the Map button beside it
  await page.setViewportSize({ width: 320, height: 700 });
  const m = await li.evaluate((el) => { const l = el.querySelector('a[data-directions]').getBoundingClientRect(), b = el.querySelector('[data-map]').getBoundingClientRect(), c = el.closest('.card').getBoundingClientRect(); return { hA: l.height, hM: b.height, right: l.right, cardRight: c.right, scrollW: el.scrollWidth, clientW: el.clientWidth }; });
  expect(m.hA).toBeCloseTo(m.hM, 1);
  expect(m.right).toBeLessThanOrEqual(m.cardRight);
  expect(m.scrollW).toBeLessThanOrEqual(m.clientW);
});

// F7 (final review): the same Tonight line in Spanish at 320 px. On paper: the link reads "Cómo llegar" (wider than "Directions"); the site's line
// still fits its card and the link is still as tall as Map. The address link is the same as the English test (destination=100%20Test%20Way).
test('tonight in Spanish at 320 px: the line with Cómo llegar fits its card', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  const w = world(); w.posts = [POST]; w.sites[0].address = '100 Test Way';
  await open(page, { token: 'tok-jordan', snow: fakeSnow(w), clockAt: '2026-10-01T18:00:00-08:00' });
  await page.setViewportSize({ width: 320, height: 700 });
  const li = page.locator('.tonight-route').first().locator('li', { has: page.locator('[data-map="S1"]') });
  const a = li.locator('a[data-directions]');
  await expect(a).toHaveText('Cómo llegar');
  const m = await li.evaluate((el) => { const l = el.querySelector('a[data-directions]').getBoundingClientRect(), b = el.querySelector('[data-map]').getBoundingClientRect(), c = el.closest('.card').getBoundingClientRect(); return { hA: l.height, hM: b.height, right: l.right, cardRight: c.right, scrollW: el.scrollWidth, clientW: el.clientWidth, docW: document.documentElement.scrollWidth }; });
  expect(m.hA).toBeCloseTo(m.hM, 1);
  expect(m.right).toBeLessThanOrEqual(m.cardRight);
  expect(m.scrollW).toBeLessThanOrEqual(m.clientW);
  expect(m.docW).toBeLessThanOrEqual(320);
});

test('a crew member not on the post is told so and sees the whole board', async ({ page }) => {
  const w = world(); w.posts = [{ ...POST, routes: POST.routes.map((r) => ({ ...r, members: [] })) }];
  await open(page, { token: 'tok-jordan', snow: fakeSnow(w), clockAt: '2026-10-01T18:00:00-08:00' });
  await expect(page.locator('main')).toContainText("You're not on a route this shift");
  await expect(page.locator('.tonight-route')).toHaveCount(2);
});

test('a stale post shows no old routes', async ({ page }) => {
  const w = world(); w.posts = [POST];
  await open(page, { token: 'tok-jordan', snow: fakeSnow(w), clockAt: '2026-10-02T10:00:00-08:00' });
  await expect(page.locator('main')).toContainText('Not posted yet for this shift');
  await expect(page.locator('.tonight-route')).toHaveCount(0);
});

test('a morning post for tonight is shown, not stale', async ({ page }) => {
  const w = world(); w.posts = [POST];
  await open(page, { token: 'tok-jordan', snow: fakeSnow(w), clockAt: '2026-10-01T08:00:00-08:00' });
  await expect(page.locator('.tonight-route')).toHaveCount(2);
});

test('shifts worked show for everyone, night and day', async ({ page }) => {
  const w = world(); w.posts = [POST];
  await open(page, { token: 'tok-jordan', snow: fakeSnow(w), clockAt: '2026-10-01T18:00:00-08:00' });
  await expect(page.locator('#shifts-worked')).toContainText('Alex Test');
  await expect(page.locator('#shifts-worked')).toContainText('3 nights · 1 day');
  await expect(page.locator('#shifts-worked')).toContainText('2 nights · 0 days');
});

test('nothing posted yet is said plainly', async ({ page }) => {
  await open(page, { token: 'tok-jordan', snow: fakeSnow(world()), clockAt: '2026-10-01T18:00:00-08:00' });
  await expect(page.locator('main')).toContainText('Not posted yet for this shift');
});

test('a gear entry guesses the route from the shift and is sent with a calendar date', async ({ page }) => {
  const w = world(); w.callouts = [{ id: 'night-2026-10-01', shift: 'night-2026-10-01', roster: { R1: { lead: 'C01', members: [] } }, rev: 1 }];
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: '2026-10-01T22:00:00-08:00' });
  await toScreen(page, 'log');
  await page.click('#newEntry');
  await page.selectOption('#g_worker', 'C01');
  await page.selectOption('#g_shift', 'night-2026-10-01');
  await expect(page.locator('#g_route')).toHaveValue('R1');
  await page.selectOption('#g_type', 'issued');
  await page.fill('#g_item', 'Parka');
  await page.click('#g_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(calls.filter((c) => c.body.action === 'addGear')[0].body.record).toMatchObject({ worker: 'C01', type: 'issued', item: 'Parka', route: 'R1', date: '2026-10-01', shift: 'night-2026-10-01' });
  await expect(page.locator('#gearlog')).toContainText('Parka');
});

test('a gear entry needs a worker, a type, an item and a shift', async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()), clockAt: '2026-10-01T22:00:00-08:00' });
  await toScreen(page, 'log');
  await page.click('#newEntry');
  await page.click('#g_save');
  await expect(page.locator('#g_err')).toContainText('Pick a worker');
  await expect(page.locator('#g_err')).toContainText('Item is required');
  expect(calls.filter((c) => c.body.action === 'addGear')).toHaveLength(0);
});

test('issued gear clears the cold-gear warning on the board', async ({ page }) => {
  const w = world(); w.crew = w.crew.map((c) => (c.id === 'C03' ? { ...c, gear: 'needs_issued' } : c));
  w.moves = [{ id: 'M1', at: '2026-10-01T17:00:00.000-08:00', worker: 'C03', to_route: 'R1', role: 'member' }];
  await open(page, { token: 'tok-matt', snow: fakeSnow(w) });
  await page.click('nav [data-tab="board"]');
  await expect(page.locator('[data-route="R1"] .warns li[data-rule="gear"]')).toHaveCount(1);
  const w2 = { ...w, gear: [{ id: 'G1', date: '2026-10-01', shift: 'night-2026-10-01', at: '2026-10-01T17:05:00.000-08:00', worker: 'C03', type: 'issued', item: 'Parka' }] };
  await page.unrouteAll(); // reopen with the gear logged
  await open(page, { token: 'tok-matt', snow: fakeSnow(w2) });
  await page.click('nav [data-tab="board"]');
  await expect(page.locator('[data-route="R1"]')).toBeVisible();
  await expect(page.locator('[data-route="R1"] .warns li[data-rule="gear"]')).toHaveCount(0);
});

// Review 10/1/26: Android keeps the app in memory. Opened at 4 PM, switched
// back to at 8 PM after Matt posted: Tonight must show the post, not "Not
// posted yet", without the crew knowing to tap the tab again.
test('Tonight picks up a new post when the app comes back on screen', async ({ page }) => {
  const w = world();
  await open(page, { token: 'tok-jordan', snow: fakeSnow(w), clockAt: '2026-10-01T18:00:00-08:00' });
  await expect(page.locator('main')).toContainText('Not posted yet for this shift');
  w.posts.push(POST);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('.tonight-route')).toHaveCount(2);
  await expect(page.locator('main')).not.toContainText('Not posted yet');
});

test('Tonight has a Refresh button that fetches the newest post', async ({ page }) => {
  const w = world();
  await open(page, { token: 'tok-jordan', snow: fakeSnow(w), clockAt: '2026-10-01T18:00:00-08:00' });
  await expect(page.locator('#refreshPost')).toBeVisible();
  w.posts.push(POST);
  await page.click('#refreshPost');
  await expect(page.locator('.tonight-route')).toHaveCount(2);
});

// Review 10/1/26: a callout is who ACTUALLY went out. Someone placed who never
// showed must not get a night under "Shifts worked", which every crew phone sees.
const PLACED = [{ id: 'M1', at: '2026-10-01T17:00:00.000-08:00', worker: 'C01', to_route: 'R1', role: 'lead' },
  { id: 'M2', at: '2026-10-01T17:01:00.000-08:00', worker: 'C03', to_route: 'R1', role: 'member' }];

test('a callout can mark a no-show: left off the roster, listed, with a note', async ({ page }) => {
  const w = world(); w.moves = PLACED.slice();
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: '2026-10-01T20:00:00-08:00' });
  await page.click('nav [data-tab="board"]');
  await page.click('#callout');
  await page.click('[data-shift="night-2026-10-01"]');
  await expect(page.locator('[data-noshow="C03"]')).toHaveAttribute('aria-pressed', 'false');
  await page.click('[data-noshow="C03"]');
  await expect(page.locator('[data-noshow="C03"]')).toHaveAttribute('aria-pressed', 'true');
  await page.fill('#co_note', 'Jordan no call no show');
  await page.click('#co_save');
  await expect.poll(() => calls.filter((c) => c.body.action === 'saveCallout').length).toBe(1);
  expect(calls.filter((c) => c.body.action === 'saveCallout')[0].body.record).toMatchObject({
    shift: 'night-2026-10-01', roster: { R1: { lead: 'C01', members: [] } }, no_shows: ['C03'], note: 'Jordan no call no show' });
});

test('reopening a saved callout keeps its no-shows and note', async ({ page }) => {
  const w = world(); w.moves = PLACED.slice();
  w.callouts = [{ id: 'night-2026-10-01', shift: 'night-2026-10-01', started_at: '2026-10-01T20:00:00.000-08:00', note: 'short a truck',
    roster: { R1: { lead: 'C01', members: [] } }, no_shows: ['C03'], rev: 1 }];
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: '2026-10-01T22:00:00-08:00' });
  await page.click('nav [data-tab="board"]');
  await page.click('#callout');
  await page.click('[data-shift="night-2026-10-01"]');
  await expect(page.locator('[data-noshow="C03"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#co_note')).toHaveValue('short a truck');
  await page.click('[data-noshow="C03"]'); // he turned up late after all
  await page.click('#co_save');
  await expect.poll(() => calls.filter((c) => c.body.action === 'saveCallout').length).toBe(1);
  expect(calls.filter((c) => c.body.action === 'saveCallout')[0].body.record).toMatchObject({
    roster: { R1: { lead: 'C01', members: ['C03'] } }, no_shows: [], note: 'short a truck', rev: 1 });
});

// ---------------- the Storm tab: crew tap each walk ----------------
// Fixture, worked by hand. Clock 7:30 AM on 10/3 is before the 9 AM cutover, so
// the shift on offer is still "night-2026-10-02", and the post below is that
// night's: not stale. The post lists R2 (S2) first, then R1 (S1) with Jordan
// (C03) as a member, so Jordan's own route is N1 = the PAC site.
// Walks at PAC, by name: "Heated walk" (Z2, heated: Checked / Problem), then
// "Main entry" (Z1, sidewalk: Cleared / Treated / Problem). "Ski trail" (Z3) is
// no_touch and is never walked. TUDOR-TRANSIT (S2) has no zones: one "Whole site".
// The fake stamps every row at 7:50:18 AM Alaska time (-08:00 on 10/3).
const STORM_CLOCK = '2026-10-03T07:30:00-08:00';
const START_ROW = { id: 'ST-1', seq: 1, kind: 'start', storm_id: 'ST-1', at: '2026-10-03T06:00:00.000-08:00', by_name: 'Matthew' };
const stormWorld = () => {
  const w = world();
  w.routes = [{ id: 'R1', name: 'N1', rev: 1, site_ids: ['S1'] }, { id: 'R2', name: 'N2', rev: 1, site_ids: ['S2'] }];
  w.zones = [
    { id: 'Z1', site_id: 'S1', type: 'sidewalk', name: 'Main entry', rev: 1 },
    { id: 'Z2', site_id: 'S1', type: 'heated', name: 'Heated walk', rev: 1 },
    { id: 'Z3', site_id: 'S1', type: 'no_touch', name: 'Ski trail', rev: 1 },
  ];
  w.posts = [{ ...POST, shift: 'night-2026-10-02' }];
  w.storms = [START_ROW];
  return w;
};
const logRow = (n, siteId, zoneId, state, by, extra = {}) => ({ id: 'L-' + n, seq: n, storm_id: 'ST-1', shift_id: 'night-2026-10-02',
  site_id: siteId, zone_id: zoneId, state, note: '', by_key: 'C01', by_name: by, at: '2026-10-03T06:30:00.000-08:00',
  off_route: false, snowing_warned: false, undoes: null, ...extra });
async function openStorm(page, w, o = {}) {
  const calls = await open(page, { token: o.token || 'tok-jordan', snow: fakeSnow(w, o.fake), clockAt: o.clockAt || STORM_CLOCK, delay: o.delay, abortIf: o.abortIf, hangIf: o.hangIf });
  // A crew phone lands on Tonight, which reads the shift log once for the shift card (times, 11/11/26). Let that read finish before the
  // Storm tab is opened, so that the first Storm poll is always the SECOND call of a crew phone and never races the first.
  if ((o.token || 'tok-jordan') !== 'tok-matt') await page.waitForFunction(() => window.SnowShiftUI && SnowShiftUI.isLoaded(), null, { timeout: 3000 }).catch(() => {});   // (a read that never lands: go on)
  await page.click('nav [data-tab="storm"]');
  return calls;
}
const shiftCalls = (calls) => calls.filter((c) => c.body.action === 'getShiftLog');
const tapCalls = (calls) => calls.filter((c) => c.body.action === 'tapZone');
const walkRow = (page, key) => page.locator('[data-walkrow="' + key + '"]');
const walkBtn = (page, key, state) => page.locator('[data-walk="' + key + '"][data-state="' + state + '"]');
const phoneState = (page) => page.evaluate(() => SnowShiftUI.state());
// Another visibilitychange = the app coming back on screen = one poll now.
const pollNow = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
// The app mirrors what is open onto the browser history (the phone's Back button) and pops it
// with history.go(), which answers later. Before a second page.goto in one test, wait for that
// pop to land: with nothing open, the app's own stack is empty.
const backSettled = (page) => page.waitForFunction(() => !((history.state && history.state.snow) || []).length);
// Matt and the leads land on the live view; tapping a route opens it as the crew see it.
const openRoute = async (page, id) => { await page.locator('[data-openroute="' + id + '"]').click(); await expect(page.locator('#liveBack')).toBeVisible(); };

// Matt 10/4/26: hand work (lot rows, curbs) is walked like a sidewalk; a snow
// pile only shows where snow goes and is never walked.
test('hand work is walked like a sidewalk; a snow pile is never walked', async ({ page }) => {
  const w = stormWorld();
  w.zones.push({ id: 'Z4', site_id: 'S1', type: 'hand', name: 'Lot row', rev: 1 },
    { id: 'Z5', site_id: 'S1', type: 'storage', name: 'Snow pile 1', rev: 1 });
  await openStorm(page, w);
  // By name: Heated walk, Lot row, Main entry. No pile, no ski trail.
  expect(await page.locator('[data-walkrow]').evaluateAll((els) => els.map((e) => e.dataset.walkrow))).toEqual(['S1|Z2', 'S1|Z4', 'S1|Z1']);
  expect(await page.locator('[data-walkrow="S1|Z4"] [data-walk]').evaluateAll((els) => els.map((e) => e.dataset.state))).toEqual(['cleared', 'treated', 'problem']);
  await expect(page.locator('[data-walk^="S1|Z5"]')).toHaveCount(0);
});

// Part A (Matt, 10/4/26): tonight's posted Board decides what a phone offers;
// the server's live Board stays the authority.
const boardPost = (r1, r2) => ({ ...POST, shift: 'night-2026-10-02', routes: [
  { id: 'R2', name: 'N2', sites: [{ id: 'S2', name: 'TUDOR-TRANSIT' }], lead: null, members: [], ...r2 },
  { id: 'R1', name: 'N1', sites: [{ id: 'S1', name: 'PAC' }], lead: null, members: [], ...r1 }] });

test('off the posted Board: the Storm tab is read-only and says why', async ({ page }) => {
  const w = stormWorld();
  w.posts = [boardPost({ lead: 'C01' }, {})]; // Jordan is not on it
  w.log = [logRow(2, 'S1', 'Z1', 'cleared', 'Alex Test')];
  await openStorm(page, w);
  await expect(page.locator('main')).toContainText("You're not on tonight's posted Board.");
  await page.click('#otherRoutes');
  await expect(page.locator('main')).toContainText('PAC');
  await expect(page.locator('[data-walk]')).toHaveCount(0);
  await expect(page.locator('[data-undo]')).toHaveCount(0);
  await expect(page.locator('[data-card]')).toHaveCount(0);
});

test('no post yet: the crew still get the walk buttons, and the server decides', async ({ page }) => {
  const w = stormWorld();
  w.posts = [];
  await openStorm(page, w);
  await page.click('#otherRoutes');
  await expect(page.locator('[data-walk^="S1|"]').first()).toBeVisible();
});

test('a Board lead who is crew on the roster gets the lead\'s site buttons and no storm controls (the dispatcher runs the storm)', async ({ page }) => {
  const w = stormWorld();
  w.posts = [boardPost({ lead: 'C03' }, {})]; // Jordan (is_lead false) leads N1 tonight
  await openStorm(page, w);
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await expect(page.locator('[data-again="S1"]')).toBeVisible();
  await expect(page.locator('[data-bt="S1"]')).toBeVisible();
  await expect(page.locator('#stormctl')).toHaveCount(0);
});

test('a crew card marked Dispatcher gets the storm controls, in Matt\'s words', async ({ page }) => {
  const w = stormWorld();
  w.crew = w.crew.map((c) => (c.id === 'C03' ? { ...c, dispatch: true } : c)); // Jordan (is_lead false) is the dispatcher
  await openStorm(page, w);
  await expect(page.locator('#stormctl')).toBeVisible();
  await expect(page.locator('[data-storm="stopped"]')).toHaveText('Snow stopped (melt + rock OK)');
  await expect(page.locator('[data-storm="end"]')).toHaveText('Close storm (cleanup done)');
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await page.click('[data-storm="end"]');
  await expect(page.locator('#dlgIn h2')).toHaveText('Close the storm?');
  await expect(page.locator('#sc_yes')).toHaveText('Yes, close storm');
});

test('a roster lead who is not on the posted Board gets no storm controls', async ({ page }) => {
  const w = stormWorld();
  w.posts = [boardPost({ members: ['C03'] }, {})]; // Alex (is_lead true) is on no route tonight
  await openStorm(page, w, { token: 'tok-alex' });
  await expect(page.locator('#stormhead')).toBeVisible();
  await expect(page.locator('#stormctl')).toHaveCount(0);
  await expect(page.locator('main')).toContainText("You're not on tonight's posted Board.");
});

// Review fix (10/4/26): Matt posts Jordan as N1's lead while Jordan has the Storm tab open.
// The 60 s post check redraws the tab, and the controls follow the new post, no reopen needed.
test('a new post that makes you lead brings the lead\'s site buttons without reopening the tab, never the storm controls', async ({ page }) => {
  const w = stormWorld();
  w.posts = [boardPost({ members: ['C03'] }, {})]; // Jordan rides N1
  await openStorm(page, w);
  await expect(page.locator('[data-walk^="S1|"]').first()).toBeVisible();
  await expect(page.locator('[data-again="S1"]')).toHaveCount(0);
  w.posts = [{ ...boardPost({ lead: 'C03' }, {}), id: 'P2', posted_at: '2026-10-03T15:30:00.000Z' }];
  await page.clock.runFor(60000); // three 20 s ticks: the third re-reads the post
  await expect(page.locator('[data-again="S1"]')).toBeVisible();
  await expect(page.locator('#stormctl')).toHaveCount(0);
});


// ---- Clean again (Part B1, Matt 10/4/26) ----
// PAC (S1) on N1: Z1 cleared + Z2 checked by Alex (seq 1, 2: the fake numbers new rows by count). The fake stamps rows 7:50 AM.
const cleanedWorld = () => { const w = stormWorld(); w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test'), logRow(2, 'S1', 'Z2', 'checked', 'Alex Test')]; return w; };
const pressed = (page, key) => page.locator('[data-walk="' + key + '"][aria-pressed="true"]');

test('Matt cleans a site again: every walk starts over and the site shows pass 2', async ({ page }) => {
  const calls = await openStorm(page, cleanedWorld(), { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await expect(pressed(page, 'S1|Z1')).toHaveCount(1);
  await page.click('[data-again="S1"]');
  await expect(page.locator('#dlgIn h2')).toHaveText('Clean PAC again?');
  await expect(page.locator('#dlgIn')).toContainText('Every walk at PAC goes back to not done for pass 2. Pass 1 stays on the record.');
  await page.click('#ag_yes');
  await expect.poll(() => calls.filter((c) => c.body.action === 'cleanAgain').length).toBe(1);
  await expect(page.locator('[data-passline="S1"]')).toContainText('Pass 2 · Clean again 7:50 AM by Matthew');
  await expect(pressed(page, 'S1|Z1')).toHaveCount(0);
  await expect(pressed(page, 'S1|Z2')).toHaveCount(0);
});

test('Undo on the pass line puts pass 1 back', async ({ page }) => {
  await openStorm(page, cleanedWorld(), { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await page.click('[data-again="S1"]');
  await page.click('#ag_yes');
  await expect(page.locator('[data-passline="S1"]')).toBeVisible();
  await page.click('[data-passline="S1"] [data-undo]');
  await expect(page.locator('[data-passline="S1"]')).toHaveCount(0);
  await expect(pressed(page, 'S1|Z1')).toHaveCount(1);
});

test('a member sees no Clean again; the posted lead does', async ({ page }) => {
  await openStorm(page, cleanedWorld()); // Jordan, a member of N1
  await expect(page.locator('[data-walk^="S1|"]').first()).toBeVisible();
  await expect(page.locator('[data-again]')).toHaveCount(0);
});

test('the posted lead gets Clean again; a refusal shows its reason', async ({ page }) => {
  const w = stormWorld(); // nothing done yet at PAC
  await openStorm(page, w, { token: 'tok-alex' }); // Alex leads N1 on the post
  await page.click('[data-again="S1"]');
  await page.click('#ag_yes');
  await expect(page.locator('[data-shiftsite="S1"]')).toContainText('Nothing to clean again yet');
});

// B1 review minor (10/6/26): a refused Clean again stayed under the site for good, even after
// the site had work in its pass. It goes once a newer row AT THAT SITE comes in, and not before:
// a poll that brings only another site's row leaves it.
test('a refused Clean again stays until a newer row at that site comes in', async ({ page }) => {
  const w = stormWorld(); // nothing done yet at PAC
  await openStorm(page, w, { token: 'tok-alex' });
  await page.click('[data-again="S1"]');
  await page.click('#ag_yes');
  const site = page.locator('[data-shiftsite="S1"]');
  await expect(site).toContainText('Nothing to clean again yet');
  // Someone on N2 clears the other site: the phone has the row, the refusal stays.
  w.log.push(logRow(1, 'S2', 'whole', 'cleared', 'Jordan Demo', { by_key: 'C03' }));
  await pollNow(page);
  await expect.poll(async () => (await phoneState(page)).log.length).toBe(1);
  await expect(site).toContainText('Nothing to clean again yet');
  // Jordan clears PAC's main entry on his own phone: the refusal is out of date and goes.
  w.log.push(logRow(2, 'S1', 'Z1', 'cleared', 'Jordan Demo', { by_key: 'C03' }));
  await pollNow(page);
  await expect(pressed(page, 'S1|Z1')).toHaveCount(1);
  await expect(site).not.toContainText('Nothing to clean again yet');
  await expect(site.locator('[role="alert"]')).toHaveCount(0);
});

// A Clean again or New snow that never reached the server gets Retry, as a walk does
// (B2 review: it said "not saved" on the site line with no way to send it again).
test('no signal: a Clean again says not saved, and Retry sends it', async ({ page }) => {
  const net = { down: true }, w2 = cleanedWorld();
  const calls = await openStorm(page, w2, { token: 'tok-alex', abortIf: (b) => net.down && b.action === 'cleanAgain' });
  await page.click('[data-again="S1"]');
  await page.click('#ag_yes');
  const site = page.locator('[data-shiftsite="S1"]');
  await expect(site).toContainText('Not saved: no signal');
  // Unlike a refusal, a Clean again that never left the phone is still wanted after
  // someone else taps the site: it keeps its Retry.
  w2.log.push(logRow(3, 'S1', 'Z1', 'cleared', 'Jordan Demo', { by_key: 'C03' }));
  await pollNow(page);
  await expect.poll(async () => (await phoneState(page)).log.length).toBe(3);
  await expect(site).toContainText('Not saved: no signal');
  net.down = false;
  await page.click('[data-retry="S1|*"]');
  await expect(page.locator('[data-passline="S1"]')).toContainText('Pass 2 · Clean again');
  await expect(site).not.toContainText('Not saved');
  expect(calls.filter((c) => c.body.action === 'cleanAgain').map((c) => c.body.site_id)).toEqual(['S1', 'S1']);
});

// Matt 10/4/26: an open Problem is carried into the next pass, marked with its pass,
// until someone taps that walk again. Clean again never hides it.
test('an open Problem stays in the Problems box after Clean again, marked (pass 1)', async ({ page }) => {
  const w = stormWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'problem', 'Alex Test', { note: 'ice, needs chipper' }), logRow(2, 'S1', 'Z2', 'checked', 'Alex Test')];
  await openStorm(page, w, { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await page.click('[data-again="S1"]');
  // For BT posted (11/18/26): the line moved from Copy for BT to BT. Pass 1 has no BT posted mark here, so the window says to post it first.
  await expect(page.locator('#dlgIn')).toContainText("Post pass 1 in BT first if it isn't posted yet.");
  await page.click('#ag_yes');
  await expect(page.locator('[data-passline="S1"]')).toBeVisible();
  await page.click('#liveBack');
  await expect(page.locator('#problems')).toContainText('ice, needs chipper');
  await expect(page.locator('#problems')).toContainText('(pass 1)');
  await openRoute(page, 'R1');
  await page.click('[data-walk="S1|Z1"][data-state="cleared"]');
  await expect(pressed(page, 'S1|Z1')).toHaveCount(1);
  await page.click('#liveBack');
  await expect(page.locator('#problems')).toHaveCount(0);
});

// Matt 10/4/26: short site codes ("PH", "PG") are unreadable, even to Matt. Every list shows the
// address beside the code; the name itself stays the code the crew know.
test('short site names show their address on the Routes tab, in the route editor and on the Storm tab', async ({ page }) => {
  const w = stormWorld();
  w.sites = w.sites.map((s) => ({ ...s, address: s.id === 'S1' ? '4001 TUDOR CENTRE' : '3600 MLK' }));
  w.routes = [{ id: 'R1', name: 'N1', rev: 1, site_ids: ['S1'] }, { id: 'R2', name: 'N2', rev: 1, site_ids: [] }];
  await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: STORM_CLOCK });
  await page.click('nav [data-tab="routes"]');
  await expect(page.locator('.sitelist li').first()).toContainText('PAC');
  await expect(page.locator('.sitelist li').first()).toContainText('4001 TUDOR CENTRE');
  await page.click('[data-edit="route:R2"]');
  await page.click('#r_pick');
  await expect(page.locator('[data-pick="S1"]')).toContainText('PAC');
  await expect(page.locator('[data-pick="S1"]')).toContainText('4001 TUDOR CENTRE');
  await page.click('#pick_back');
  await page.click('#dlgClose');
  // Closing the editor pops its Back step with history.go(-1), which lands later; a goto
  // started before it lands is cancelled (net::ERR_ABORTED, 10/9/26). Wait for the stack to settle.
  await backSettled(page);
  await openStorm(page, w);
  await expect(page.locator('.shift-site').first()).toContainText('4001 TUDOR CENTRE');
});

// Matt 10/4/26: the Sites tab groups by customer so the hospital sites sit together. A site with
// no customer yet goes last, under its own heading; nothing is guessed.
test('the Sites tab groups sites by customer, and the site form edits it', async ({ page }) => {
  const w = world();
  w.sites = [{ id: 'S1', name: 'PAC', rev: 1, customer: 'ANTHC' }, { id: 'S2', name: 'TUDOR-TRANSIT', rev: 1 },
    { id: 'S3', name: 'APMB', rev: 1, customer: 'ANTHC' }];
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w) });
  await page.click('nav [data-tab="sites"]');
  expect(await page.locator('.site-group').allTextContents()).toEqual(['ANTHC', 'No customer yet']);
  expect(await page.locator('.site-card').evaluateAll((els) => els.map((e) => e.dataset.site))).toEqual(['S3', 'S1', 'S2']);
  await page.click('[data-edit="site:S2"]');
  await expect(page.locator('#s_cust')).toHaveValue('');
  await page.fill('#s_cust', 'MOA');
  await page.click('#s_save');
  await expect.poll(() => calls.filter((c) => c.body.action === 'saveSite').length).toBe(1);
  expect(calls.find((c) => c.body.action === 'saveSite').body.record.customer).toBe('MOA');
});

// ---------- The Sites tab, broken up (Matt, 11/15/26: "you're just scrolling through a bunch of words with no separation") ----------
// Each customer is a heading bar with the count of its sites; a customer with MORE THAN 12 sites showing gets letter rows; a search
// box and one button per customer sit above the list. The fixture, worked on paper: ANTHC holds 14 live sites (ids with gaps, Aspen
// right after Alder so the letter A holds two), MOA holds Beta, Gamma has no customer, and S50 is archived in ANTHC (it is in no list
// and no count). Made-up names only (public repo), none of them with "bet" in it, so the search test finds Beta alone.
const LIST_NAMES = ['Alder Lot', 'Aspen Court', 'Birch Court', 'Cedar Yard', 'Dogwood Row', 'Elm Plaza', 'Fir Annex',
  'Grove Wing', 'Hazel Gate', 'Ivy Hall', 'Juniper Walk', 'Kestrel Pad', 'Larch Depot', 'Maple Dock'];
const LIST_IDS = ['S1', 'S2', 'S4', 'S5', 'S7', 'S8', 'S10', 'S11', 'S13', 'S14', 'S16', 'S17', 'S19', 'S20'];
const listWorld = () => {
  const w = world();
  w.sites = LIST_NAMES.map((name, i) => ({ id: LIST_IDS[i], name, rev: 1, customer: 'ANTHC' }))
    .concat([{ id: 'S30', name: 'Beta', rev: 1, customer: 'MOA' }, { id: 'S40', name: 'Gamma', rev: 1 },
      { id: 'S50', name: 'Old Yard', rev: 1, customer: 'ANTHC', archived: true }]);
  return w;
};
const siteIds = (page) => page.locator('.site-card').evaluateAll((els) => els.map((e) => e.dataset.site));
const sitesTabOf = async (page, w, o = {}) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const calls = await open(page, { token: o.token || 'tok-matt', snow: fakeSnow(w), inv: o.inv });
  calls.errors = errors;
  await page.click('nav [data-tab="sites"]');
  return calls;
};
const ALL_LIST_IDS = [...LIST_IDS, 'S30', 'S40'];
const activeId = (page) => page.evaluate(() => document.activeElement && document.activeElement.id);

test('the Sites tab: a heading bar per customer with its count, letters only where more than 12 sites show, the archived site nowhere', async ({ page }) => {
  const calls = await sitesTabOf(page, listWorld());
  // Bars, in the order customers sort (ANTHC, MOA, then no customer last); the count is its own element, the heading is the bare name.
  expect(await page.locator('.grp-bar .site-group').allTextContents()).toEqual(['ANTHC', 'MOA', 'No customer yet']);
  expect(await page.locator('.grp-bar .grp-count').allTextContents()).toEqual(['14', '1', '1']); // S50 is archived: 14, not 15
  // 14 > 12, so ANTHC has letter rows: A (Alder, Aspen), B, C ... M = 13 letters. MOA and Gamma hold 1 each: none.
  expect(await page.locator('.grp-letter').allTextContents()).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M']);
  expect(await page.locator('[data-grp="ANTHC"] .grp-letter').count()).toBe(13);
  expect(await page.locator('[data-grp="MOA"] .grp-letter').count()).toBe(0);
  expect(await page.locator('[data-grp=""] .grp-letter').count()).toBe(0);
  // Top to bottom inside ANTHC: the bar, the A row, Alder (S1), Aspen (S2), the B row, Birch (S4).
  const flow = await page.locator('[data-grp="ANTHC"] > *').evaluateAll((els) => els.slice(0, 6).map((e) =>
    e.classList.contains('grp-bar') ? 'bar' : e.classList.contains('grp-letter') ? 'letter ' + e.textContent : e.dataset.site));
  expect(flow).toEqual(['bar', 'letter A', 'S1', 'S2', 'letter B', 'S4']);
  // Every live site once, A to Z inside its customer, the customers in bar order; the archived one is not among them.
  expect(await siteIds(page)).toEqual(ALL_LIST_IDS);
  await expect(page.locator('.site-card[data-site="S50"]')).toHaveCount(0);
  await expect(page.locator('#archivedSites summary')).toHaveText('Archived (1)');
  // Each site card is the card it always was (Map, and Edit for Matt).
  await expect(page.locator('[data-site="S1"] [data-map="S1"]')).toBeVisible();
  await expect(page.locator('[data-site="S1"] [data-edit="site:S1"]')).toBeVisible();
  expect(calls.errors).toEqual([]);
});

test('the Sites tab: the customer buttons count the live sites, and the one that is on says so', async ({ page }) => {
  await sitesTabOf(page, listWorld());
  // All 16 live sites; ANTHC 14, MOA 1, no customer 1 (the archived Old Yard counts nowhere).
  await expect(page.locator('#site_chips [data-sitecust]')).toHaveCount(4);
  await expect(page.locator('[data-siteany]')).toHaveText('All 16');
  await expect(page.locator('[data-sitecust="ANTHC"]')).toHaveText('ANTHC 14');
  await expect(page.locator('[data-sitecust="MOA"]')).toHaveText('MOA 1');
  await expect(page.locator('[data-sitecust=""]')).toHaveText('No customer yet 1');
  await expect(page.locator('[data-siteany]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-sitecust="MOA"]')).toHaveAttribute('aria-pressed', 'false');
  // MOA on: only Beta, the bar still there, the button says it is on, All says it is off. A filter left on must be visible.
  await page.click('[data-sitecust="MOA"]');
  expect(await siteIds(page)).toEqual(['S30']);
  expect(await page.locator('.grp-bar .site-group').allTextContents()).toEqual(['MOA']);
  await expect(page.locator('[data-sitecust="MOA"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-siteany]')).toHaveAttribute('aria-pressed', 'false');
  // The buttons do not move with the filter: ANTHC still says 14.
  await expect(page.locator('[data-sitecust="ANTHC"]')).toHaveText('ANTHC 14');
  // No customer yet: Gamma alone, and it keeps its bar because the world has customers.
  await page.click('[data-sitecust=""]');
  expect(await siteIds(page)).toEqual(['S40']);
  expect(await page.locator('.grp-bar .site-group').allTextContents()).toEqual(['No customer yet']);
  await expect(page.locator('[data-sitecust=""]')).toHaveAttribute('aria-pressed', 'true');
  // ANTHC: 14 sites, letters back; All: everything.
  await page.click('[data-sitecust="ANTHC"]');
  expect(await siteIds(page)).toEqual(LIST_IDS);
  expect(await page.locator('.grp-letter').count()).toBe(13);
  await page.click('[data-siteany]');
  expect(await siteIds(page)).toEqual(ALL_LIST_IDS);
  await expect(page.locator('[data-siteany]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-sitecust="ANTHC"]')).toHaveAttribute('aria-pressed', 'false');
});

// Final review (11/15/26): All used to be data-sitecust="*", so a customer actually named * could not be filtered here. All now carries
// data-siteany as well (as the pick view's All carries data-pickany), and the click and the pressed marks key off that. The fixture, worked
// on paper: five live sites, ANTHC has Birch Court S2 and Cedar Yard S5, MOA has Fir Annex S11, and the customer called * has Elm Plaza S7
// and Dogwood Row S9 (by name Dogwood is above Elm). So All 5, ANTHC 2, MOA 1, * 2.
test('the Sites tab: a customer named * is its own button that filters to its own sites, and All stays All', async ({ page }) => {
  const w = world();
  w.sites = [
    { id: 'S2', name: 'Birch Court', rev: 1, customer: 'ANTHC' }, { id: 'S5', name: 'Cedar Yard', rev: 1, customer: 'ANTHC' },
    { id: 'S7', name: 'Elm Plaza', rev: 1, customer: '*' }, { id: 'S9', name: 'Dogwood Row', rev: 1, customer: '*' },
    { id: 'S11', name: 'Fir Annex', rev: 1, customer: 'MOA' },
  ];
  const calls = await sitesTabOf(page, w);
  const star = page.locator('#site_chips [data-sitecust="*"]:not([data-siteany])');
  const any = page.locator('[data-siteany]');
  const moa = page.locator('[data-sitecust="MOA"]');
  // Two buttons carry data-sitecust="*": All (marked as the one that means every customer) and the customer called *.
  await expect(page.locator('#site_chips [data-sitecust="*"]')).toHaveCount(2);
  await expect(page.locator('#site_chips [data-sitecust]')).toHaveCount(4);
  await expect(any).toHaveCount(1);
  await expect(any).toHaveText('All 5');
  await expect(star).toHaveText('* 2');
  await expect(any).toHaveAttribute('aria-pressed', 'true');
  await expect(star).toHaveAttribute('aria-pressed', 'false');                 // All on does not turn the * customer on
  expect((await siteIds(page)).sort()).toEqual(['S11', 'S2', 'S5', 'S7', 'S9']);
  // The * customer: its own two sites, not everything; All is off, and so is MOA.
  await star.click();
  expect(await siteIds(page)).toEqual(['S9', 'S7']);
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(any).toHaveAttribute('aria-pressed', 'false');
  await expect(moa).toHaveAttribute('aria-pressed', 'false');
  // MOA: Fir Annex alone; the * button goes off.
  await moa.click();
  expect(await siteIds(page)).toEqual(['S11']);
  await expect(moa).toHaveAttribute('aria-pressed', 'true');
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await expect(any).toHaveAttribute('aria-pressed', 'false');
  // All: everything again, and only All is on.
  await any.click();
  expect((await siteIds(page)).sort()).toEqual(['S11', 'S2', 'S5', 'S7', 'S9']);
  await expect(any).toHaveAttribute('aria-pressed', 'true');
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await expect(moa).toHaveAttribute('aria-pressed', 'false');
  // The * customer on and a search that finds nothing in it, then Clear: back to All, the * button off (the buttons are marked in place).
  await star.click();
  await page.fill('#site_q', 'birch');                                          // Birch Court is ANTHC's, not the * customer's
  await expect(page.locator('#site_list')).toContainText('No sites match');
  await page.click('#site_clear');
  expect((await siteIds(page)).sort()).toEqual(['S11', 'S2', 'S5', 'S7', 'S9']);
  await expect(any).toHaveAttribute('aria-pressed', 'true');
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  expect(calls.errors).toEqual([]);
});

// Review Focus 1: typing keeps the keyboard. The box is never rebuilt by the redraw (only #site_list is), so after each key it is
// the same element, still the active one, holding what has been typed so far.
test('the Sites tab: typing a search keeps focus and the caret on every key, and finds Beta alone', async ({ page }) => {
  const calls = await sitesTabOf(page, listWorld());
  const q = page.locator('#site_q');
  await q.click();
  await q.evaluate((el) => { el.dataset.mark = 'kept'; }); // a rebuilt box would lose this mark
  const typed = 'bet';
  for (let i = 0; i < typed.length; i++) {
    await page.keyboard.type(typed[i]);
    expect(await activeId(page), 'after "' + typed.slice(0, i + 1) + '"').toBe('site_q');
    expect(await q.inputValue()).toBe(typed.slice(0, i + 1));
    expect(await q.evaluate((el) => el.dataset.mark)).toBe('kept');
    expect(await q.evaluate((el) => [el.selectionStart, el.selectionEnd])).toEqual([i + 1, i + 1]); // the caret is at the end
  }
  // "bet" is in Beta and no other name or address: one site, the MOA bar with a count of 1, no letters, no ANTHC bar.
  expect(await siteIds(page)).toEqual(['S30']);
  expect(await page.locator('.grp-bar .site-group').allTextContents()).toEqual(['MOA']);
  expect(await page.locator('.grp-bar .grp-count').allTextContents()).toEqual(['1']);
  expect(await page.locator('.grp-letter').count()).toBe(0);
  // The buttons still say what is on the list overall (14 ANTHC), whatever is typed.
  await expect(page.locator('[data-sitecust="ANTHC"]')).toHaveText('ANTHC 14');
  // Capitals and spaces around the words do not matter.
  await q.fill('  BETA ');
  expect(await siteIds(page)).toEqual(['S30']);
  expect(calls.errors).toEqual([]);
});

test('the Sites tab: letters follow what is showing: narrowed to 12 or fewer they go, and the bar counts what is showing', async ({ page }) => {
  await sitesTabOf(page, listWorld());
  // "court" is in Aspen Court (S2) and Birch Court (S4) and nowhere else: 2 showing in ANTHC, so no letters, and the bar says 2.
  await page.fill('#site_q', 'court');
  expect(await siteIds(page)).toEqual(['S2', 'S4']);
  expect(await page.locator('.grp-bar .grp-count').allTextContents()).toEqual(['2']);
  expect(await page.locator('.grp-letter').count()).toBe(0);
  // "a" is in 11 of the 14 ANTHC names, worked name by name: Alder S1, Aspen S2, Cedar S5, Elm Plaza S8, Fir Annex S10, Hazel S13,
  // Ivy Hall S14, Juniper S16, Kestrel S17, Larch S19, Maple S20 (not Birch Court, Dogwood Row, Grove Wing); and Beta, Gamma too.
  // 11 is not more than 12: no letters, though the group is the one that has them at 14. The bars say 11, 1, 1.
  await page.fill('#site_q', 'a');
  expect(await siteIds(page)).toEqual(['S1', 'S2', 'S5', 'S8', 'S10', 'S13', 'S14', 'S16', 'S17', 'S19', 'S20', 'S30', 'S40']);
  expect(await page.locator('.grp-bar .grp-count').allTextContents()).toEqual(['11', '1', '1']);
  expect(await page.locator('.grp-letter').count()).toBe(0);
  // Cleared: 14 again, and the 13 letters come back.
  await page.fill('#site_q', '');
  expect(await page.locator('.grp-bar .grp-count').allTextContents()).toEqual(['14', '1', '1']);
  expect(await page.locator('.grp-letter').count()).toBe(13);
});

// The rule is MORE THAN 12 (Matt's spec): 12 sites in a customer get no letter rows, 13 do. The first 13 names run Alder, Aspen, Birch,
// Cedar, Dogwood, Elm, Fir, Grove, Hazel, Ivy, Juniper, Kestrel, Larch: the letters A to L, 12 rows (A holds two). The first 12 stop at Kestrel.
for (const [count, drop, letters] of [[12, ['Larch Depot', 'Maple Dock'], []], [13, ['Maple Dock'], ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L']]]) {
  test('the Sites tab: ' + count + ' sites in a customer ' + (letters.length ? 'get their letter rows' : 'get none') + ' (more than 12 is the rule)', async ({ page }) => {
    const w = listWorld();
    w.sites = w.sites.filter((s) => !drop.includes(s.name));
    await sitesTabOf(page, w);
    expect(await page.locator('[data-grp="ANTHC"] .grp-count').allTextContents()).toEqual([String(count)]);
    expect(await page.locator('[data-grp="ANTHC"] .grp-letter').allTextContents()).toEqual(letters);
  });
}

test('the Sites tab: no match says so, the buttons stay, and Clear puts everything back', async ({ page }) => {
  await sitesTabOf(page, listWorld());
  await page.fill('#site_q', 'zzz');
  await expect(page.locator('#site_list')).toContainText('No sites match');
  await expect(page.locator('#site_clear')).toBeVisible();
  expect(await siteIds(page)).toEqual([]);
  await expect(page.locator('.grp-bar')).toHaveCount(0);
  await expect(page.locator('[data-sitecust="ANTHC"]')).toHaveText('ANTHC 14'); // the buttons are not counted by the search
  // The search is plain text: no name or address holds a dot, a bracket or a star, so each finds nothing (as a pattern, "." finds all 16).
  for (const text of ['.', '(', '*', '[a', '.*']) {
    await page.fill('#site_q', text);
    await expect(page.locator('#site_list'), JSON.stringify(text)).toContainText('No sites match');
    expect(await siteIds(page), JSON.stringify(text)).toEqual([]);
  }
  // Spaces only is no search at all: everything.
  await page.fill('#site_q', '   ');
  expect(await siteIds(page)).toEqual(ALL_LIST_IDS);
  // A customer on AND a search that finds nothing in it: Clear lets go of both.
  await page.click('[data-sitecust="MOA"]');
  await page.fill('#site_q', 'alder');   // Alder Lot is ANTHC's, not MOA's
  await expect(page.locator('#site_list')).toContainText('No sites match');
  await page.click('#site_clear');
  await expect(page.locator('#site_q')).toHaveValue('');
  await expect(page.locator('[data-siteany]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-sitecust="MOA"]')).toHaveAttribute('aria-pressed', 'false');
  expect(await siteIds(page)).toEqual(ALL_LIST_IDS);
  await expect(page.locator('#site_clear')).toHaveCount(0);
});

// Final review (11/15/26): #site_clear sits inside the redrawn #site_list, so tapping it used to leave the focus on the page. It goes
// to the search box now (empty, with everything back under it), so the next key is a new search.
test('the Sites tab: Clear hands the keyboard to the search box, which is empty', async ({ page }) => {
  await sitesTabOf(page, listWorld());
  await page.fill('#site_q', 'zzz');
  await expect(page.locator('#site_clear')).toBeVisible();
  await page.click('#site_clear');
  expect(await activeId(page)).toBe('site_q');
  await expect(page.locator('#site_q')).toHaveValue('');
  expect(await siteIds(page)).toEqual(ALL_LIST_IDS);
  // A key typed now lands in the box: "bet" finds Beta (S30) alone.
  await page.keyboard.type('bet');
  await expect(page.locator('#site_q')).toHaveValue('bet');
  expect(await siteIds(page)).toEqual(['S30']);
});

test('the Sites tab: search and customer survive a tab switch and the redraw after a save', async ({ page }) => {
  const calls = await sitesTabOf(page, listWorld());
  const phone = () => page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]));
  const before = await phone();
  // "court" finds Aspen Court (S2) and Birch Court (S4).
  await page.fill('#site_q', 'court');
  expect(await siteIds(page)).toEqual(['S2', 'S4']);
  await page.click('nav [data-tab="routes"]');
  await expect(page.locator('#site_q')).toHaveCount(0);
  await page.click('nav [data-tab="sites"]');
  await expect(page.locator('#site_q')).toHaveValue('court');
  expect(await siteIds(page)).toEqual(['S2', 'S4']);
  // The tab switch drew the buttons again, with the search on: they still count every live site (16; 14, 1, 1), never what the search finds.
  const counts = async () => (await page.locator('#site_chips [data-sitecust]').allTextContents()).map((t) => t.trim());
  expect(await counts()).toEqual(['All 16', 'ANTHC 14', 'MOA 1', 'No customer yet 1']);
  // A save redraws the tab: Aspen Court's notes change, the search is still on and still finds the same two.
  await page.click('[data-edit="site:S2"]');
  await page.fill('#s_mat', '2 bags');
  await page.click('#s_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(calls.filter((c) => c.body.action === 'saveSite')).toHaveLength(1);
  await expect(page.locator('#site_q')).toHaveValue('court');
  expect(await siteIds(page)).toEqual(['S2', 'S4']);
  expect(await counts()).toEqual(['All 16', 'ANTHC 14', 'MOA 1', 'No customer yet 1']);   // and after the save's redraw
  // The customer button is kept the same way: MOA on, away to Routes and back.
  await page.fill('#site_q', '');
  await page.click('[data-sitecust="MOA"]');
  await page.click('nav [data-tab="routes"]');
  await page.click('nav [data-tab="sites"]');
  await expect(page.locator('[data-sitecust="MOA"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-siteany]')).toHaveAttribute('aria-pressed', 'false');   // drawn again: MOA on means All is off
  expect(await siteIds(page)).toEqual(['S30']);
  expect(await counts()).toEqual(['All 16', 'ANTHC 14', 'MOA 1', 'No customer yet 1']);
  // Nothing was written to this phone for any of it: the search and the filter are in memory only (never localStorage).
  expect(await phone()).toBe(before);
});

test('the Sites tab: a customer filter whose customer has no live site left is dropped, never left on', async ({ page }) => {
  await sitesTabOf(page, listWorld());
  await page.click('[data-sitecust="MOA"]');
  expect(await siteIds(page)).toEqual(['S30']);
  // Beta moves to ANTHC: MOA has no site now, so its button is gone. The list must not sit empty under a button that is not there.
  await page.click('[data-edit="site:S30"]');
  await page.fill('#s_cust', 'ANTHC');
  await page.click('#s_save');
  await expect(page.locator('#dlg')).toBeHidden();
  await expect(page.locator('[data-sitecust="MOA"]')).toHaveCount(0);
  await expect(page.locator('[data-siteany]')).toHaveAttribute('aria-pressed', 'true');
  // All 16 again, ANTHC now 15 (the 14 and Beta) with its letters, no customer 1.
  await expect(page.locator('[data-sitecust="ANTHC"]')).toHaveText('ANTHC 15');
  expect(await page.locator('.grp-bar .grp-count').allTextContents()).toEqual(['15', '1']);
  expect(await siteIds(page)).toHaveLength(16);
});

// A world with no customers at all, or one customer, shows no customer buttons (one choice is no choice); the bar rule is as it was:
// a bar when there is more than one group or the group has a name.
test('the Sites tab: a world of sites with no customer has no heading bar and no customer buttons, but the search is there', async ({ page }) => {
  await sitesTabOf(page, world()); // PAC and TUDOR-TRANSIT, neither with a customer
  expect(await siteIds(page)).toEqual(['S1', 'S2']);                 // PAC before TUDOR-TRANSIT
  await expect(page.locator('.grp-bar')).toHaveCount(0);
  await expect(page.locator('.site-group')).toHaveCount(0);
  await expect(page.locator('[data-sitecust]')).toHaveCount(0);
  await expect(page.locator('#site_q')).toBeVisible();
  await page.fill('#site_q', 'tudor');
  expect(await siteIds(page)).toEqual(['S2']);
  await page.fill('#site_q', 'zzz');
  await expect(page.locator('#site_list')).toContainText('No sites match');
});

test('the Sites tab: one customer gets its bar and no customer buttons', async ({ page }) => {
  const w = world();
  w.sites = [{ id: 'S1', name: 'PAC', rev: 1, customer: 'ANTHC' }, { id: 'S3', name: 'APMB', rev: 1, customer: 'ANTHC' }];
  await sitesTabOf(page, w);
  expect(await page.locator('.grp-bar .site-group').allTextContents()).toEqual(['ANTHC']);
  expect(await page.locator('.grp-bar .grp-count').allTextContents()).toEqual(['2']);
  await expect(page.locator('[data-sitecust]')).toHaveCount(0);
});

test('the Sites tab: no sites at all says so, without a search box', async ({ page }) => {
  const w = world();
  w.sites = [{ id: 'S3', name: 'APMB', rev: 1, customer: 'ANTHC', archived: true }];
  await sitesTabOf(page, w);
  await expect(page.locator('#main')).toContainText('No sites yet.');
  await expect(page.locator('#site_q')).toHaveCount(0);
  await expect(page.locator('#archivedSites summary')).toHaveText('Archived (1)');
});

test('the Sites tab: signing out lets go of the search and the customer button', async ({ page }) => {
  await sitesTabOf(page, listWorld(), { inv: (p) => p.action === 'getProfiles' ? { profiles: PROFILES }
    : p.action === 'verifyPin' && p.id === '1' && p.pin === '1111' ? { valid: true, success: true, id: 1, name: 'Matthew', status: 'approved', token: 'tok-matt' } : { valid: false, attemptsLeft: 4 } });
  await page.fill('#site_q', 'bet');
  await page.click('[data-sitecust="MOA"]');
  expect(await siteIds(page)).toEqual(['S30']);
  await page.click('#signout');
  await expect(page.locator('#signin')).toBeVisible();
  // Matthew signs in again on the same phone: the list is whole, the box empty, All on.
  await page.selectOption('#si_who', '1');
  await page.fill('#si_pin', '1111');
  await page.click('#si_go');
  await page.click('nav [data-tab="sites"]');
  await expect(page.locator('#site_q')).toHaveValue('');
  await expect(page.locator('[data-siteany]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-sitecust="MOA"]')).toHaveAttribute('aria-pressed', 'false');
  expect(await siteIds(page)).toEqual(ALL_LIST_IDS);
});

// 320 px, light and dark. Nothing may go sideways (a 60-character customer with no space to wrap at is the worst case), every new text reads
// (WCAG AA, 4.5:1, computed from the colours the page really paints), and a heading bar sticks right under the top bar, never under it.
test('the Sites tab at 320 px, light and dark: nothing sideways, the texts read, and a heading bar sticks just under the top bar', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const w = listWorld();
  const LONG = 'Z' + 'x'.repeat(59);                                   // 60 characters, nowhere to break
  w.sites.push({ id: 'S60', name: 'Pine Walk', address: '1 Long Test Way ' + 'lane '.repeat(14), rev: 1, customer: LONG });
  await sitesTabOf(page, w);
  await expect(page.locator('.grp-bar')).toHaveCount(4);              // ANTHC, MOA, the long one, no customer
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.evaluate(() => window.scrollTo(0, 0));
    const m = await page.evaluate(() => {
      const rgb = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; const [r, g, b] = rgb(c); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const css = (el) => getComputedStyle(el);
      const bar = document.querySelector('.grp-bar'), pressed = document.querySelector('#site_chips [aria-pressed="true"]');
      const edge = (sel) => Array.from(document.querySelectorAll(sel)).map((e) => Math.ceil(e.getBoundingClientRect().right));
      return {
        wide: document.documentElement.scrollWidth,
        rights: edge('.grp-bar, .grp-count, .grp-letter, #site_q, #site_chips button, .site-card'),
        bar: ratio(css(bar.querySelector('.site-group')).color, css(bar).backgroundColor),
        count: ratio(css(bar.querySelector('.grp-count')).color, css(bar.querySelector('.grp-count')).backgroundColor),
        letter: ratio(css(document.querySelector('.grp-letter')).color, css(document.body).backgroundColor),
        pressed: ratio(css(pressed).color, css(pressed).backgroundColor),
        barBg: css(bar).backgroundColor, pageBg: css(document.body).backgroundColor,
      };
    });
    expect(m.wide, scheme + ': page width').toBeLessThanOrEqual(320);
    for (const r of m.rights) expect(r, scheme + ': an edge past the screen').toBeLessThanOrEqual(320);
    for (const k of ['bar', 'count', 'letter', 'pressed']) expect(m[k], scheme + ': contrast of ' + k).toBeGreaterThanOrEqual(4.5);
    expect(m.barBg, scheme + ': the bar is told apart from the page').not.toBe(m.pageBg);
  }
  // Scrolled well into ANTHC, its bar is stuck with its top edge on the top bar's bottom edge, and the top bar is still on top of it.
  await page.evaluate(() => window.scrollTo(0, 500));
  const st = await page.evaluate(() => {
    const head = document.querySelector('header').getBoundingClientRect();
    const bar = document.querySelector('[data-grp="ANTHC"] .grp-bar').getBoundingClientRect();
    const over = document.elementFromPoint(10, Math.floor(head.bottom) - 4);
    return { headBottom: head.bottom, barTop: bar.top, barH: bar.height, headOnTop: !!(over && over.closest('header')) };
  });
  expect(st.barTop).toBeCloseTo(st.headBottom, 0);
  expect(st.barH).toBeGreaterThanOrEqual(44);   // a finger-sized heading
  expect(st.headOnTop).toBe(true);
});

// Spanish (Matt's crew read the Storm tab in ES; this tab is theirs too). Tú, plain words. Names stay as typed.
test('Spanish: the Sites tab search, buttons and empty line read in Spanish; site and customer names stay as typed', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  // A customer typed as "Valley" is a customer's name, not the word the dictionary knows (it has a row, "El Valle"): it must stay as typed.
  const w = listWorld();
  w.sites.push({ id: 'S60', name: 'Pine Walk', rev: 1, customer: 'Valley' });
  await sitesTabOf(page, w);
  await expect(page.locator('#site_q')).toHaveAttribute('placeholder', 'Buscar sitios');
  await expect(page.locator('#site_q')).toHaveAttribute('aria-label', 'Buscar sitios');
  await expect(page.locator('[data-siteany]')).toHaveText('Todos 17');   // 14 + Beta + Pine Walk + Gamma
  await expect(page.locator('[data-sitecust="ANTHC"]')).toHaveText('ANTHC 14');
  await expect(page.locator('[data-sitecust="Valley"]')).toHaveText('Valley 1');
  await expect(page.locator('[data-grp="Valley"] .site-group')).toHaveText('Valley');
  await expect(page.locator('[data-sitecust=""]')).toHaveText('Sin cliente todavía 1');
  await expect(page.locator('.grp-bar .site-group').last()).toHaveText('Sin cliente todavía');
  await expect(page.locator('[data-site="S30"] .site-name')).toHaveText('Beta');
  await page.fill('#site_q', 'zzz');
  await expect(page.locator('#site_list')).toContainText('Ningún sitio coincide');
  await expect(page.locator('#site_clear')).toHaveText('Borrar');
  await expect(page.getByText('No sites match', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Clear', { exact: true })).toHaveCount(0);
});

// ---------- The route editor's Add sites view (Matt, 11/15/26: a 65-site route by one dropdown is 65 rounds of choose-and-Add) ----------
// "Add sites…" swaps the same dialog to a pick view: a search box, one button per customer, the sites not yet on the route under customer
// bars (letter rows when more than 12 show), a tick box on every row, Tick all / Untick all on each bar and a bar at the bottom that reads
// "Add ticked (N)". The fixture, worked on paper: R1 holds S1 (Alder Lot, ANTHC). Not yet on it: ANTHC has Birch Court S2 and Cedar Yard S5;
// MOA has Dogwood Row S9 and Elm Plaza S7 (the ids run against the names, so the screen order is S9 then S7); Fir Annex S11 has no
// customer; Old Yard S50 is archived (never a row, never counted). Made-up names and addresses only (public repo), and nothing but Birch Court
// holds "birch", nothing but Cedar Yard "cedar".
const pickWorld = () => {
  const w = world();
  w.sites = [
    { id: 'S1', name: 'Alder Lot', address: '11 Spruce Lane', customer: 'ANTHC', rev: 1 },
    { id: 'S2', name: 'Birch Court', address: '22 Spruce Lane', customer: 'ANTHC', rev: 1 },
    { id: 'S5', name: 'Cedar Yard', address: '33 Spruce Lane', customer: 'ANTHC', rev: 1 },
    { id: 'S7', name: 'Elm Plaza', address: '44 Larch Road', customer: 'MOA', rev: 1 },
    { id: 'S9', name: 'Dogwood Row', address: '55 Larch Road', customer: 'MOA', rev: 1 },
    { id: 'S11', name: 'Fir Annex', address: '66 Larch Road', rev: 1 },
    { id: 'S50', name: 'Old Yard', address: '77 Larch Road', customer: 'ANTHC', rev: 1, archived: true },
  ];
  return w;
};
// 65 ANTHC sites (63 plain "Lot NN", one 70-character name with nowhere to break, one 90-character name and address with spaces), one MOA,
// one with no customer, and a route holding none of them.
const BIG_UNBROKEN = 'Q' + 'z'.repeat(69);
const BIG_LONG = 'wide words wrap '.repeat(6).slice(0, 90);
const bigPickWorld = () => {
  const w = world();
  w.routes = [{ id: 'R1', name: 'N1', rev: 1, site_ids: [] }];
  w.sites = [];
  for (let i = 1; i <= 63; i++) w.sites.push({ id: 'S' + (100 + 2 * i), name: 'Lot ' + String(i).padStart(2, '0'), address: i + ' Made Up Way', customer: 'ANTHC', rev: 1 });
  w.sites.push({ id: 'S300', name: BIG_UNBROKEN, address: BIG_UNBROKEN, customer: 'ANTHC', rev: 1 }, { id: 'S302', name: BIG_LONG, address: BIG_LONG, customer: 'ANTHC', rev: 1 },
    { id: 'S400', name: 'Beta Lot', rev: 1, customer: 'MOA' }, { id: 'S402', name: 'Gamma Lot', rev: 1 });
  return w;
};
// Screen order of the 65 ANTHC sites: Lot 01 to Lot 63 (by name, zero-padded), then Q..., then w... (L < Q < w).
const BIG_ANTHC_IDS = [...Array(63)].map((_, i) => 'S' + (100 + 2 * (i + 1))).concat(['S300', 'S302']);
const routeEditorOf = async (page, w, o = {}) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w) });
  calls.errors = errors;
  await page.click('nav [data-tab="routes"]');
  await page.click('[data-edit="route:' + (o.route || 'R1') + '"]');
  if (o.pick !== false) await page.click('#r_pick');
  return calls;
};
const pickIds = (page) => page.locator('[data-pick]').evaluateAll((els) => els.map((e) => e.dataset.pick));
const tickedIds = (page) => page.locator('[data-pick] input:checked').evaluateAll((els) => els.map((e) => e.closest('[data-pick]').dataset.pick));
const savedRoute = async (page, calls) => {
  await page.click('#r_save');
  await expect.poll(() => calls.filter((c) => c.body.action === 'saveRoute').length).toBeGreaterThan(0);
  return calls.filter((c) => c.body.action === 'saveRoute').at(-1).body.record;
};
const dialogStack = (page) => page.evaluate(() => (history.state && history.state.snow) || []);

test('Add sites: the pick view lists what is not on the route under customer bars with counts; the archived site and the one on the route are nowhere', async ({ page }) => {
  const calls = await routeEditorOf(page, pickWorld(), { pick: false });
  // The route view first: the one-site dropdown and its Add are gone; one button opens the pick view; nothing says "added" yet.
  await expect(page.locator('#r_pick')).toHaveText('Add sites…');
  await expect(page.locator('#r_add, #r_addbtn')).toHaveCount(0);
  await expect(page.locator('#r_added')).toHaveCount(0);
  await page.click('#r_pick');
  // Customers A to Z, none last; sites A to Z inside; S1 is on R1 and S50 is archived, so neither is a row.
  expect(await page.locator('.grp-bar .site-group').allTextContents()).toEqual(['ANTHC', 'MOA', 'No customer yet']);
  expect(await page.locator('.grp-bar .grp-count').allTextContents()).toEqual(['2', '2', '1']);
  expect(await pickIds(page)).toEqual(['S2', 'S5', 'S9', 'S7', 'S11']);
  await expect(page.locator('.grp-letter')).toHaveCount(0);                   // no group shows more than 12
  await expect(page.locator('[data-pick="S1"], [data-pick="S50"]')).toHaveCount(0);
  // Each row: a tick box, the name, the address under it.
  await expect(page.locator('[data-pick="S2"] input[type="checkbox"]')).not.toBeChecked();
  await expect(page.locator('[data-pick="S2"] .grp-site')).toHaveText('Birch Court');
  await expect(page.locator('[data-pick="S2"] .site-addr')).toHaveText('22 Spruce Lane');
  // The buttons: All, then a button per customer with its sites not on the route (S1 and S50 count nowhere); the one that is on says so.
  await expect(page.locator('#pick_chips [data-pickcust]')).toHaveText(['All 5', 'ANTHC 2', 'MOA 2', 'No customer yet 1']);
  await expect(page.locator('[data-pickcust="*"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-pickcust="ANTHC"]')).toHaveAttribute('aria-pressed', 'false');
  await page.click('[data-pickcust="MOA"]');
  expect(await pickIds(page)).toEqual(['S9', 'S7']);
  await expect(page.locator('[data-pickcust="MOA"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-pickcust="*"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-pickcust="ANTHC"]')).toHaveText('ANTHC 2');   // the buttons do not move with the filter
  await page.click('[data-pickcust=""]');
  expect(await pickIds(page)).toEqual(['S11']);
  await expect(page.locator('[data-pickcust=""]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('[data-pickcust="*"]');
  expect(await pickIds(page)).toEqual(['S2', 'S5', 'S9', 'S7', 'S11']);
  await expect(page.locator('[data-pickcust="*"]')).toHaveAttribute('aria-pressed', 'true');
  // Nothing ticked: the bar says 0 and neither of its buttons does anything; every bar offers Tick all; no hidden line.
  await expect(page.locator('#pick_add')).toHaveText('Add ticked (0)');
  await expect(page.locator('#pick_add')).toBeDisabled();
  await expect(page.locator('#pick_clear')).toBeDisabled();
  await expect(page.locator('#pick_hidden')).toBeHidden();
  await expect(page.locator('[data-pickall]')).toHaveText(['Tick all', 'Tick all', 'Tick all']);
  expect(calls.errors).toEqual([]);
});

test('Add sites: Add ticked appends in the order the sites were ticked, and Tick all is one block in screen order', async ({ page }) => {
  const calls = await routeEditorOf(page, pickWorld());
  // Cedar Yard (S5) first, then Birch Court (S2): the screen has them the other way round (S2 above S5).
  await page.click('[data-pick="S5"]');
  await page.click('[data-pick="S2"]');
  await expect(page.locator('#pick_add')).toHaveText('Add ticked (2)');
  // Tick all on MOA: Dogwood Row (S9) is above Elm Plaza (S7) on the screen by name, though S7 comes first by id. One block, screen order.
  await page.click('[data-pickall="MOA"]');
  expect(await tickedIds(page)).toEqual(['S2', 'S5', 'S9', 'S7']);             // (the screen's order, whatever the order of ticks)
  await expect(page.locator('#pick_add')).toHaveText('Add ticked (4)');
  await page.click('#pick_add');
  // Back on the route view: it says how many came in; the route is S1 (already there), then S5, S2, S9, S7.
  await expect(page.locator('#r_pick')).toBeVisible();
  await expect(page.locator('#r_added')).toHaveText('4 added');
  await expect(page.locator('ol.sitelist.edit li')).toHaveCount(5);
  expect((await savedRoute(page, calls)).site_ids).toEqual(['S1', 'S5', 'S2', 'S9', 'S7']);
});

test('Add sites: Tick all adds only the rows not yet ticked, after the ones already ticked; the next tap is Untick all', async ({ page }) => {
  const calls = await routeEditorOf(page, pickWorld());
  await page.click('[data-pick="S7"]');                                        // Elm Plaza by hand: first in the sequence
  await expect(page.locator('[data-pickall="MOA"]')).toHaveText('Tick all');   // Dogwood Row is still not ticked
  await page.click('[data-pickall="MOA"]');                                    // adds Dogwood Row after it
  await expect(page.locator('[data-pickall="MOA"]')).toHaveText('Untick all');
  await expect(page.locator('#pick_add')).toHaveText('Add ticked (2)');
  await page.click('#pick_add');
  expect((await savedRoute(page, calls)).site_ids).toEqual(['S1', 'S7', 'S9']);  // S7 first, as ticked; never S9, S7 re-sorted
  // The same button the other way round, in a fresh editor on the saved route (S2 and S5, ANTHC's two, are still to add).
  await backSettled(page);
  await page.click('[data-edit="route:R1"]');
  await page.click('#r_pick');
  await page.click('[data-pickall="ANTHC"]');
  await expect(page.locator('[data-pickall="ANTHC"]')).toHaveText('Untick all');
  expect(await tickedIds(page)).toEqual(['S2', 'S5']);
  await page.click('[data-pickall="ANTHC"]');
  await expect(page.locator('[data-pickall="ANTHC"]')).toHaveText('Tick all');
  expect(await tickedIds(page)).toEqual([]);
  await expect(page.locator('#pick_add')).toHaveText('Add ticked (0)');
});

test('Add sites: ticks survive a search and a customer button; the bar counts every tick and says how many are hidden; Untick all touches only the rows showing', async ({ page }) => {
  const calls = await routeEditorOf(page, pickWorld());
  await page.click('[data-pick="S2"]');
  await page.click('[data-pick="S5"]');
  await expect(page.locator('[data-pickall="ANTHC"]')).toHaveText('Untick all');   // both of its rows are ticked
  await expect(page.locator('#pick_hidden')).toBeHidden();
  // "birch" is in Birch Court alone: one row shows, the bar still counts both ticks, and says one is out of sight.
  await page.fill('#pick_q', 'birch');
  expect(await pickIds(page)).toEqual(['S2']);
  await expect(page.locator('#pick_add')).toHaveText('Add ticked (2)');
  await expect(page.locator('#pick_hidden')).toBeVisible();
  await expect(page.locator('#pick_hidden')).toHaveText('1 hidden by search');
  // Untick all (the one row showing is ticked): S2 goes, Cedar Yard (S5), hidden, stays.
  await expect(page.locator('[data-pickall="ANTHC"]')).toHaveText('Untick all');
  await page.click('[data-pickall="ANTHC"]');
  await expect(page.locator('#pick_add')).toHaveText('Add ticked (1)');
  await expect(page.locator('#pick_hidden')).toHaveText('1 hidden by search');
  await expect(page.locator('[data-pickall="ANTHC"]')).toHaveText('Tick all');
  // Search cleared: Cedar Yard is there, still ticked; Birch Court is not.
  await page.fill('#pick_q', '');
  expect(await tickedIds(page)).toEqual(['S5']);
  await expect(page.locator('#pick_hidden')).toBeHidden();
  // A customer button hides too, and says so in its own words; both together say both.
  await page.click('[data-pickcust="MOA"]');
  await expect(page.locator('#pick_add')).toHaveText('Add ticked (1)');
  await expect(page.locator('#pick_hidden')).toHaveText('1 hidden by the customer button');
  await page.fill('#pick_q', 'dogwood');
  await expect(page.locator('#pick_hidden')).toHaveText('1 hidden by search and the customer button');
  await page.fill('#pick_q', '');
  await page.click('[data-pickcust="*"]');
  expect(await tickedIds(page)).toEqual(['S5']);
  // Add ticked adds every tick, hidden ones too: tick Fir Annex, hide it with a search, add.
  await page.click('[data-pick="S11"]');
  await page.fill('#pick_q', 'cedar');
  await expect(page.locator('#pick_hidden')).toHaveText('1 hidden by search');
  await page.click('#pick_add');
  await expect(page.locator('#r_added')).toHaveText('2 added');
  expect((await savedRoute(page, calls)).site_ids).toEqual(['S1', 'S5', 'S11']);
  expect(calls.errors).toEqual([]);
});

test('Add sites: the search is plain text over the name and the address, and nothing matching says so with a Clear', async ({ page }) => {
  const calls = await routeEditorOf(page, pickWorld());
  // "larch" is in three addresses (S7, S9, S11), no name: the ANTHC bar goes, MOA keeps both, no customer keeps its one.
  await page.fill('#pick_q', '  LARCH ');
  expect(await pickIds(page)).toEqual(['S9', 'S7', 'S11']);
  expect(await page.locator('.grp-bar .site-group').allTextContents()).toEqual(['MOA', 'No customer yet']);
  expect(await page.locator('.grp-bar .grp-count').allTextContents()).toEqual(['2', '1']);
  // A bracket is a character, not a pattern: nothing has one, and nothing throws.
  await page.fill('#pick_q', '(');
  await expect(page.locator('#pick_list')).toContainText('No sites match');
  await expect(page.locator('[data-pick]')).toHaveCount(0);
  await expect(page.locator('#pick_chips [data-pickcust]')).toHaveText(['All 5', 'ANTHC 2', 'MOA 2', 'No customer yet 1']);
  // Spaces only is no search.
  await page.fill('#pick_q', '   ');
  expect(await pickIds(page)).toEqual(['S2', 'S5', 'S9', 'S7', 'S11']);
  // Tick all ticks what is showing and nothing else: "dogwood" shows Dogwood Row (S9) alone under MOA, so Tick all there ticks S9, not Elm Plaza (S7).
  await page.fill('#pick_q', 'dogwood');
  await page.click('[data-pickall="MOA"]');
  await expect(page.locator('#pick_add')).toHaveText('Add ticked (1)');
  await page.fill('#pick_q', '');
  expect(await tickedIds(page)).toEqual(['S9']);
  await page.click('#pick_clear');
  // Clear: the search is emptied, the customer button goes back to All, the list is whole, and the focus is not left on a button that went.
  await page.click('[data-pickcust="MOA"]');
  await page.fill('#pick_q', 'cedar');                                         // Cedar Yard is ANTHC's, not MOA's
  await expect(page.locator('#pick_reset')).toHaveText('Clear');
  await page.click('#pick_reset');
  await expect(page.locator('#pick_q')).toHaveValue('');
  await expect(page.locator('[data-pickcust="*"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-pickcust="MOA"]')).toHaveAttribute('aria-pressed', 'false');
  expect(await pickIds(page)).toEqual(['S2', 'S5', 'S9', 'S7', 'S11']);
  expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).toBe('pick_scroll');
  expect(calls.errors).toEqual([]);
});

test('Add sites: typing keeps the keyboard on every key, and a tap never leaves the focus on a button that went away or turned off', async ({ page }) => {
  await routeEditorOf(page, pickWorld());
  const q = page.locator('#pick_q');
  await q.click();
  await q.evaluate((el) => { el.dataset.mark = 'kept'; });                     // a rebuilt box would lose this mark
  const typed = 'ced';
  for (let i = 0; i < typed.length; i++) {
    await page.keyboard.type(typed[i]);
    expect(await activeId(page), 'after "' + typed.slice(0, i + 1) + '"').toBe('pick_q');
    expect(await q.inputValue()).toBe(typed.slice(0, i + 1));
    expect(await q.evaluate((el) => el.dataset.mark)).toBe('kept');
    expect(await q.evaluate((el) => [el.selectionStart, el.selectionEnd])).toEqual([i + 1, i + 1]);   // the caret stays at the end
  }
  expect(await pickIds(page)).toEqual(['S5']);
  await q.fill('');
  // Tick all keeps the focus on its own button (the same one, now Untick all).
  await page.click('[data-pickall="MOA"]');
  expect(await page.evaluate(() => document.activeElement.dataset.pickall)).toBe('MOA');
  await expect(page.locator('[data-pickall="MOA"]')).toHaveText('Untick all');
  // Clear ticks: it works, then it has nothing left to do and turns off; the focus goes to the list, not to the page behind the dialog.
  await page.click('#pick_clear');
  expect(await tickedIds(page)).toEqual([]);
  await expect(page.locator('#pick_clear')).toBeDisabled();
  expect(await activeId(page)).toBe('pick_scroll');
  // Back and Add ticked each land on the button that opens the pick view again.
  await page.click('#pick_back');
  expect(await activeId(page)).toBe('r_pick');
  await page.click('#r_pick');
  await page.click('[data-pick="S9"]');
  await page.click('#pick_add');
  expect(await activeId(page)).toBe('r_pick');
});

test('Add sites: the phone\'s Back from the pick view returns to the route view with the name, the order and the ticks kept, and the dialog stays open', async ({ page }) => {
  const calls = await routeEditorOf(page, pickWorld(), { pick: false });
  expect(await dialogStack(page)).toEqual(['dlg']);
  await page.fill('#r_name', 'Night 9');
  await page.click('#r_pick');
  expect(await dialogStack(page)).toEqual(['dlg', 'pick']);                    // the pick view is its own step above the dialog
  await page.click('[data-pick="S5"]');
  await page.fill('#pick_q', 'cedar');
  await page.goBack();                                                         // the phone's Back
  await expect(page.locator('#r_pick')).toBeVisible();
  await expect(page.locator('#dlg')).toBeVisible();                            // the dialog is still open
  await expect(page.locator('#r_name')).toHaveValue('Night 9');
  await expect(page.locator('ol.sitelist.edit li')).toHaveCount(1);            // the order is as it was: Alder Lot alone
  expect(await dialogStack(page)).toEqual(['dlg']);
  // Reopened: the tick and the search are as they were left.
  await page.click('#r_pick');
  await expect(page.locator('#pick_q')).toHaveValue('cedar');
  expect(await tickedIds(page)).toEqual(['S5']);
  await expect(page.locator('#pick_add')).toHaveText('Add ticked (1)');
  // The dialog's own Back button does the same, and the stack follows.
  await page.click('#pick_back');
  await expect(page.locator('#r_pick')).toBeVisible();
  await page.waitForFunction(() => history.state.snow.length === 1);
  await expect(page.locator('#r_name')).toHaveValue('Night 9');
  // Add ticked lets go of the ticks AND the search (the box was left saying "cedar"); the buttons are counted again without Cedar Yard.
  await page.click('#r_pick');
  await page.click('#pick_add');
  await expect(page.locator('#r_added')).toHaveText('1 added');
  await page.click('#r_pick');
  await expect(page.locator('#pick_q')).toHaveValue('');
  expect(await tickedIds(page)).toEqual([]);
  await expect(page.locator('#pick_add')).toHaveText('Add ticked (0)');
  await expect(page.locator('#pick_chips [data-pickcust]')).toHaveText(['All 4', 'ANTHC 1', 'MOA 2', 'No customer yet 1']);
  await page.click('#pick_back');
  await expect(page.locator('#r_added')).toHaveCount(0);                       // a new look at the pick view starts a new count
  await page.click('#r_pick');
  expect(await pickIds(page)).toEqual(['S2', 'S9', 'S7', 'S11']);
  // Closing the dialog with the ticks still up lets go of them: Back twice (pick view, then the dialog), then a fresh editor.
  await page.click('[data-pick="S2"]');
  await page.goBack();
  await expect(page.locator('#r_pick')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#dlg')).toBeHidden();
  await backSettled(page);
  await page.click('[data-edit="route:R1"]');
  await expect(page.locator('#r_name')).toHaveValue('N1');                     // the saved name, not the one typed and never saved
  await expect(page.locator('ol.sitelist.edit li')).toHaveCount(1);
  await page.click('#r_pick');
  expect(await tickedIds(page)).toEqual([]);
  await expect(page.locator('#pick_add')).toHaveText('Add ticked (0)');
  // The route saved from here is the one Matt typed in the first place, order and all.
  await page.click('#pick_back');
  await page.fill('#r_name', 'Night 9');
  expect((await savedRoute(page, calls)).name).toBe('Night 9');
  expect(calls.errors).toEqual([]);
});

// Final review (11/15/26): ticks survive Back by design, but nothing on the route view said so, and Save sends the route without them.
// The route view now says it, beside Add sites… in the slot "N added" uses. The line follows the ticks as they stand (never the last
// Add ticked's count), shows only on the route view, and never beside "N added" (Add ticked lets go of the ticks).
test('Add sites: ticks left behind by Back are named on the route view, and the line follows the ticks', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });                     // the narrowest phone: the line may drop under the button, never off the screen
  const calls = await routeEditorOf(page, pickWorld());
  // The pick view is open and three are ticked: the line belongs to the route view, so it is nowhere yet.
  await page.click('[data-pick="S5"]');
  await page.click('[data-pick="S2"]');
  await page.click('[data-pick="S9"]');
  await expect(page.locator('#pick_add')).toHaveText('Add ticked (3)');
  await expect(page.locator('#r_ticked')).toHaveCount(0);
  // Back: three ticked, none added. The line sits in the row of Add sites… and is announced (role status); "N added" is not there.
  await page.click('#pick_back');
  await expect(page.locator('#r_ticked')).toBeVisible();
  await expect(page.locator('#r_ticked')).toHaveText('3 ticked, not added yet');
  await expect(page.locator('#r_ticked')).toHaveAttribute('role', 'status');
  await expect(page.locator('.row:has(#r_pick) > #r_ticked')).toHaveCount(1);
  await expect(page.locator('#r_added')).toHaveCount(0);
  const edge = await page.evaluate(() => ({ right: Math.ceil(document.querySelector('#r_ticked').getBoundingClientRect().right), wide: document.documentElement.scrollWidth }));
  expect(edge.right).toBeLessThanOrEqual(320);
  expect(edge.wide).toBeLessThanOrEqual(320);
  expect(await page.locator('#r_ticked').evaluate((el) => getComputedStyle(el).alignSelf)).toBe('center');   // level with the button, as "N added" is
  // The route is still S1 alone: the three are ticks, not sites on the route.
  await expect(page.locator('ol.sitelist.edit li')).toHaveCount(1);
  // The route view redraws on a Remove: the line is still there, still the ticks' count.
  await page.click('[data-del="0"]');
  await expect(page.locator('ol.sitelist.edit li')).toHaveCount(0);
  await expect(page.locator('#r_ticked')).toHaveText('3 ticked, not added yet');
  // Back to the pick view (the three are still ticked, in screen order: ANTHC's Birch Court S2 and Cedar Yard S5, then MOA's Dogwood Row
  // S9) and one tick taken off (S2): Back says 2, which is the ticks as they stand now, not the 3 it said before. S1, taken off the
  // route a moment ago, is a row again and unticked, so it changes nothing.
  await page.click('#r_pick');
  expect(await tickedIds(page)).toEqual(['S2', 'S5', 'S9']);
  await expect(page.locator('#r_ticked')).toHaveCount(0);                      // the pick view is open again: not there
  await page.click('[data-pick="S2"]');
  await expect(page.locator('#pick_add')).toHaveText('Add ticked (2)');
  await page.click('#pick_back');
  await expect(page.locator('#r_ticked')).toHaveText('2 ticked, not added yet');
  expect(calls.errors).toEqual([]);
});

test('Add sites: Clear ticks takes the line away, and Add ticked says "N added" and never both', async ({ page }) => {
  const calls = await routeEditorOf(page, pickWorld());
  await page.click('[data-pick="S5"]');
  await page.click('[data-pick="S2"]');
  await page.click('#pick_back');
  await expect(page.locator('#r_ticked')).toHaveText('2 ticked, not added yet');
  // Back in, Clear ticks, Back out: nothing is ticked, so nothing is said.
  await page.click('#r_pick');
  await page.click('#pick_clear');
  await expect(page.locator('#pick_add')).toHaveText('Add ticked (0)');
  await page.click('#pick_back');
  await expect(page.locator('#r_pick')).toBeVisible();
  await expect(page.locator('#r_ticked')).toHaveCount(0);
  await expect(page.locator('#r_added')).toHaveCount(0);
  // Two ticked and Add ticked: the route says "2 added" and the ticks are gone, so the other line is not there.
  await page.click('#r_pick');
  await page.click('[data-pick="S9"]');
  await page.click('[data-pick="S7"]');
  await page.click('#pick_add');
  await expect(page.locator('#r_added')).toHaveText('2 added');
  await expect(page.locator('#r_ticked')).toHaveCount(0);
  // A look at the pick view with nothing ticked and Back starts a new count: neither line.
  await page.click('#r_pick');
  await page.click('#pick_back');
  await expect(page.locator('#r_added')).toHaveCount(0);
  await expect(page.locator('#r_ticked')).toHaveCount(0);
  expect(calls.errors).toEqual([]);
});

test('Add sites: Save sends the route without the ticks left behind (the line is the warning), and a reopened route starts with none', async ({ page }) => {
  const calls = await routeEditorOf(page, pickWorld());
  await page.click('[data-pick="S2"]');
  await page.click('[data-pick="S5"]');
  await page.click('#pick_back');
  await expect(page.locator('#r_ticked')).toHaveText('2 ticked, not added yet');
  // Save as it stands: R1 holds S1 alone, and S2 and S5 were only ticked, so the saved route is S1 alone. (This pins what Save does
  // today: it neither adds the ticks nor warns or blocks.)
  const saved = await savedRoute(page, calls);
  expect(saved.site_ids).toEqual(['S1']);
  expect(saved.site_ids).not.toContain('S2');
  expect(saved.site_ids).not.toContain('S5');
  await expect(page.locator('#dlg')).toBeHidden();
  await backSettled(page);
  // The same again, leaving by Cancel with the line showing: the next editor on the route starts clean, no ticks, no line.
  await page.click('[data-edit="route:R1"]');
  await page.click('#r_pick');
  await page.click('[data-pick="S2"]');
  await page.click('#pick_back');
  await expect(page.locator('#r_ticked')).toHaveText('1 ticked, not added yet');
  await page.click('#dlgClose');
  await expect(page.locator('#dlg')).toBeHidden();
  await backSettled(page);
  await page.click('[data-edit="route:R1"]');
  await expect(page.locator('#r_pick')).toBeVisible();
  await expect(page.locator('#r_ticked')).toHaveCount(0);
  await expect(page.locator('#r_added')).toHaveCount(0);
  await page.click('#r_pick');
  expect(await tickedIds(page)).toEqual([]);
  expect(calls.errors).toEqual([]);
});

test('Add sites: Escape in the pick view closes the dialog, and the next dialog starts on its route view with nothing ticked', async ({ page }) => {
  await routeEditorOf(page, pickWorld());
  await page.click('[data-pick="S2"]');
  expect(await dialogStack(page)).toEqual(['dlg', 'pick']);
  await page.keyboard.press('Escape');
  await expect(page.locator('#dlg')).toBeHidden();
  await backSettled(page);                                                     // both steps are popped
  await page.click('[data-edit="route:R1"]');
  await expect(page.locator('#r_pick')).toBeVisible();
  expect(await dialogStack(page)).toEqual(['dlg']);                            // no 'pick' left over from the editor that was closed
  await page.click('#r_pick');
  expect(await tickedIds(page)).toEqual([]);
});

test('Add sites: a route that holds every site says so, with no buttons and no rows', async ({ page }) => {
  const w = pickWorld();
  w.routes[0].site_ids = ['S1', 'S2', 'S5', 'S7', 'S9', 'S11'];                // every live site (S50 is archived)
  await routeEditorOf(page, w);
  await expect(page.locator('#pick_none')).toHaveText('Every site is already on this route.');
  await expect(page.locator('[data-pickcust], [data-pick], .grp-bar, #pick_add')).toHaveCount(0);
  await page.click('#pick_back');
  await expect(page.locator('#r_pick')).toBeVisible();                         // the way back is still there
});

test('Add sites: a customer whose sites are all on the route has no button and no bar', async ({ page }) => {
  // All of ANTHC (S1, S2, S5) is on the route; MOA and no customer remain: the buttons are All 3, MOA 2, none 1, and two bars.
  const w = pickWorld();
  w.routes[0].site_ids = ['S1', 'S2', 'S5'];
  await routeEditorOf(page, w);
  await expect(page.locator('#pick_none')).toHaveCount(0);
  await expect(page.locator('#pick_chips [data-pickcust]')).toHaveText(['All 3', 'MOA 2', 'No customer yet 1']);
  await expect(page.locator('[data-pickcust="ANTHC"]')).toHaveCount(0);
  expect(await page.locator('.grp-bar .site-group').allTextContents()).toEqual(['MOA', 'No customer yet']);
});

test('Add sites: with no live site at all the pick view says so, not that every site is on the route', async ({ page }) => {
  const w = world();
  w.sites = [{ id: 'S1', name: 'Old Yard', rev: 1, archived: true }];
  w.routes = [{ id: 'R1', name: 'N1', rev: 1, site_ids: [] }];
  await routeEditorOf(page, w);
  await expect(page.locator('#pick_none')).toHaveText('No sites yet. Add them on the Sites tab.');
  await expect(page.locator('[data-pick], [data-pickcust], #pick_add')).toHaveCount(0);
});

test('Add sites: a site taken off the route is offered again, with its customer button counted again', async ({ page }) => {
  const calls = await routeEditorOf(page, pickWorld(), { pick: false });
  await page.click('[data-del="0"]');                                          // Alder Lot (S1) off R1
  await page.click('#r_pick');
  expect(await pickIds(page)).toEqual(['S1', 'S2', 'S5', 'S9', 'S7', 'S11']);
  await expect(page.locator('#pick_chips [data-pickcust]')).toHaveText(['All 6', 'ANTHC 3', 'MOA 2', 'No customer yet 1']);
  await page.click('[data-pick="S1"]');
  await page.click('#pick_add');
  expect((await savedRoute(page, calls)).site_ids).toEqual(['S1']);
});

test('Add sites: a customer named * is not the All button, and a name with quotes, an ampersand and tags is only text', async ({ page }) => {
  const odd = 'Smith & "Sons" <b>x</b>';
  const w = pickWorld();
  w.sites = [
    { id: 'S2', name: 'Birch Court', rev: 1, customer: 'ANTHC' }, { id: 'S5', name: 'Cedar Yard', rev: 1, customer: 'ANTHC' },
    { id: 'S7', name: 'Elm Plaza', rev: 1, customer: '*' }, { id: 'S9', name: 'Dogwood Row', rev: 1, customer: '*' },
    { id: 'S11', name: 'Fir Annex', rev: 1, customer: odd },
  ];
  w.routes[0].site_ids = [];
  const calls = await routeEditorOf(page, w);
  // Two buttons carry data-pickcust="*": All (marked as the one that means every customer) and the customer called *.
  const star = page.locator('#pick_chips [data-pickcust="*"]:not([data-pickany])');
  await expect(page.locator('#pick_chips [data-pickcust="*"]')).toHaveCount(2);
  await expect(star).toHaveText('* 2');
  await expect(page.locator('[data-pickany]')).toHaveText('All 5');
  await expect(page.locator('[data-pickany]')).toHaveAttribute('aria-pressed', 'true');
  await expect(star).toHaveAttribute('aria-pressed', 'false');                 // All on does not turn the * customer on
  await star.click();
  expect((await pickIds(page)).sort()).toEqual(['S7', 'S9']);                  // the customer's own two sites, not everything
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-pickany]')).toHaveAttribute('aria-pressed', 'false');
  await page.click('[data-pickall="*"]');                                      // Tick all of the * customer
  expect(await tickedIds(page)).toEqual(['S9', 'S7']);                         // screen order: Dogwood Row, Elm Plaza
  await page.click('[data-pickany]');
  expect((await pickIds(page)).sort()).toEqual(['S11', 'S2', 'S5', 'S7', 'S9']);
  await expect(page.locator('[data-pickany]')).toHaveAttribute('aria-pressed', 'true');
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  // The odd name: a plain button and a plain bar, no element made of the tags in it, and its Tick all ticks its own row.
  const oddBtn = page.locator('#pick_chips button', { hasText: 'Smith' });
  await expect(oddBtn).toHaveText(odd + ' 1');
  await oddBtn.click();
  await expect(page.locator('.grp-bar .site-group')).toHaveText(odd);
  await expect(page.locator('.grp-bar .site-group *')).toHaveCount(0);         // the tags in the name made no element
  await expect(oddBtn.locator('b')).toHaveCount(1);                            // the button's only <b> is its count
  expect(await pickIds(page)).toEqual(['S11']);
  await page.locator('.grp-bar button[data-pickall]').click();
  expect(await tickedIds(page)).toEqual(['S11']);                              // (the two * rows, ticked before, are out of sight now)
  await expect(page.locator('#pick_add')).toHaveText('Add ticked (3)');
  await expect(page.locator('#pick_hidden')).toHaveText('2 hidden by the customer button');
  await page.click('[data-pickany]');
  await page.click('#pick_add');
  expect((await savedRoute(page, calls)).site_ids).toEqual(['S9', 'S7', 'S11']);
  expect(calls.errors).toEqual([]);
});

test('Add sites: 65 sites are one Tick all and one Add ticked; at 320 px nothing goes sideways and the bar never covers the last row', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  expect(BIG_LONG.length).toBe(90);
  const calls = await routeEditorOf(page, bigPickWorld());
  await expect(page.locator('#pick_chips [data-pickcust]')).toHaveText(['All 67', 'ANTHC 65', 'MOA 1', 'No customer yet 1']);
  await page.click('[data-pickall="ANTHC"]');
  await expect(page.locator('#pick_add')).toHaveText('Add ticked (65)');
  expect(await tickedIds(page)).toEqual(BIG_ANTHC_IDS);
  // Nothing sideways: the page, the dialog, the list's own scroller, and the right edge of every piece of the list.
  const m = await page.evaluate(() => {
    const dlg = document.getElementById('dlg').getBoundingClientRect(), pane = document.getElementById('pick_scroll'), outer = document.getElementById('dlgIn');
    const els = (sel) => Array.from(document.querySelectorAll(sel));
    const rights = els('.pickview *').filter((e) => e.getClientRects().length && e.closest('#pick_scroll') !== null && !e.matches('#pick_scroll'))
      .map((e) => Math.ceil(e.getBoundingClientRect().right));
    return {
      docWide: document.documentElement.scrollWidth, inner: window.innerWidth, dlgRight: Math.ceil(dlg.right),
      pane: [pane.scrollWidth, pane.clientWidth], outer: [outer.scrollHeight, outer.clientHeight, outer.scrollWidth, outer.clientWidth],
      widest: Math.max.apply(null, rights),
      rowMin: Math.min.apply(null, els('[data-pick]').map((e) => e.getBoundingClientRect().height)),
    };
  });
  expect(m.docWide).toBeLessThanOrEqual(m.inner);
  expect(m.dlgRight).toBeLessThanOrEqual(m.inner);
  expect(m.pane[0]).toBeLessThanOrEqual(m.pane[1]);                            // the list does not scroll sideways
  expect(m.outer[0]).toBeLessThanOrEqual(m.outer[1]);                          // the dialog itself does not scroll (one scroller, the list)
  expect(m.outer[2]).toBeLessThanOrEqual(m.outer[3]);
  expect(m.widest).toBeLessThanOrEqual(m.dlgRight);
  expect(m.rowMin).toBeGreaterThanOrEqual(44);                                 // finger-sized rows (the long ones are taller)
  // Scrolled to the last row: it is above the bar, and what is on top at its centre is the row, not the bar.
  await page.locator('[data-pick]').last().evaluate((el) => el.scrollIntoView({ block: 'end' }));
  const g = await page.evaluate(() => {
    const rows = document.querySelectorAll('[data-pick]'), last = rows[rows.length - 1], r = last.getBoundingClientRect();
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { lastBottom: r.bottom, addTop: document.getElementById('pick_add').getBoundingClientRect().top,
      barBottom: document.querySelector('.pickbar').getBoundingClientRect().bottom, high: window.innerHeight, topmost: !!(at && at.closest('[data-pick]') === last) };
  });
  expect(g.lastBottom).toBeLessThanOrEqual(g.addTop);
  expect(g.topmost).toBe(true);
  expect(g.barBottom).toBeLessThanOrEqual(g.high);                             // and the bar itself is on the screen
  // One tap on Add ticked: all 65, in screen order, and the route view says so.
  await page.click('#pick_add');
  await expect(page.locator('#r_added')).toHaveText('65 added');
  await expect(page.locator('ol.sitelist.edit li')).toHaveCount(65);
  expect((await savedRoute(page, calls)).site_ids).toEqual(BIG_ANTHC_IDS);
  expect(calls.errors).toEqual([]);
});

// Both heading bars and letter rows are the Sites tab's own classes; in the pick view the scroller is the list pane, with no top bar above
// it, so the bar sticks flush at the pane's top edge (the Sites tab sticks it 61 px down, under its own header).
test('Add sites: a heading bar sticks flush at the top of the pick list, not 61 px down', async ({ page }) => {
  await routeEditorOf(page, bigPickWorld());
  await page.locator('#pick_scroll').evaluate((el) => { el.scrollTop = 900; });
  const st = await page.evaluate(() => {
    const pane = document.getElementById('pick_scroll').getBoundingClientRect(), head = document.querySelector('.pickhead').getBoundingClientRect();
    const bar = document.querySelector('[data-grp="ANTHC"] .grp-bar').getBoundingClientRect();
    const at = document.elementFromPoint(bar.left + bar.width / 2, bar.top + bar.height / 2);
    return { paneTop: pane.top, headBottom: head.bottom, barTop: bar.top, barH: bar.height, scrolled: document.getElementById('pick_scroll').scrollTop, barOnTop: !!(at && at.closest('.grp-bar')) };
  });
  expect(st.scrolled).toBeGreaterThan(500);                                    // really scrolled: the bar left its own place
  expect(Math.abs(st.barTop - st.paneTop)).toBeLessThan(1);                    // flush, no gap
  expect(Math.abs(st.paneTop - st.headBottom)).toBeLessThan(1);                // the Back row sits right above the list
  expect(st.barH).toBeGreaterThanOrEqual(44);
  expect(st.barOnTop).toBe(true);
});

// Every second site row is striped and every row has a line, in light and dark; the route view's own order list keeps its plain look
// (.sitelist is also the Routes tab and Tonight: the lines belong to the pick list's own classes, never to a bare .sitelist li).
test('Add sites: every second row is striped and every row has a line in light and dark, and the route list keeps its plain look', async ({ page }) => {
  await routeEditorOf(page, pickWorld());
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    const m = await page.evaluate(() => {
      const rgb = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; const [r, g, b] = rgb(c); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const css = (el) => getComputedStyle(el), row = (id) => document.querySelector('[data-pick="' + id + '"]');
      const card = css(document.getElementById('dlg')).backgroundColor;
      const read = (id, bg) => ({ bg: css(row(id)).backgroundColor, line: css(row(id)).borderBottomWidth + ' ' + css(row(id)).borderBottomStyle,
        name: ratio(css(row(id).querySelector('.grp-name')).color, bg), addr: ratio(css(row(id).querySelector('.site-addr')).color, bg) });
      const plain = read('S2', card), striped = read('S5', css(row('S5')).backgroundColor);
      return { card, plain, striped, mo: [css(row('S9')).backgroundColor, css(row('S7')).backgroundColor] };
    });
    // ANTHC: Birch Court (S2) plain, Cedar Yard (S5) striped; MOA starts over: Dogwood Row (S9) plain, Elm Plaza (S7) striped.
    expect(m.plain.bg, scheme + ': the first row shows the card behind it').toBe('rgba(0, 0, 0, 0)');
    expect(m.striped.bg, scheme + ': the second row is striped').not.toBe('rgba(0, 0, 0, 0)');
    expect(m.striped.bg, scheme + ': the stripe is told apart from the card').not.toBe(m.card);
    expect(m.mo, scheme + ': the stripe starts over in each customer').toEqual(['rgba(0, 0, 0, 0)', m.striped.bg]);
    expect(m.plain.line, scheme + ': a line under each row').toBe('1px solid');
    expect(m.striped.line).toBe('1px solid');
    for (const k of ['name', 'addr']) {
      expect(m.plain[k], scheme + ': ' + k + ' on the card').toBeGreaterThanOrEqual(4.5);
      expect(m.striped[k], scheme + ': ' + k + ' on the stripe').toBeGreaterThanOrEqual(4.5);
    }
  }
  // The route view's own list: no line, no stripe.
  await page.click('#pick_back');
  const plainList = await page.evaluate(() => { const li = document.querySelector('ol.sitelist.edit li'), c = getComputedStyle(li); return [c.borderBottomWidth, c.backgroundColor]; });
  expect(plainList).toEqual(['0px', 'rgba(0, 0, 0, 0)']);
});

// Callouts and day ranking (Part B2, Matt 10/4/26): two numbers Matt decides per site, so they ship
// blank and blank is sent as null, never 0. PAC (S1) is a site saved before this work: it has no
// callout_in or day_rank key at all, and its boxes must read empty, never "undefined".
test('the site form sets a callout depth and a day rank, sent as numbers; blank sends null', async ({ page }) => {
  const w = world();
  w.sites = [{ id: 'S1', name: 'PAC', rev: 1 }, { id: 'S2', name: 'CALLOUT-TEST', rev: 1, callout_in: 1.5, day_rank: 3 }];
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w) });
  const saves = () => calls.filter((c) => c.body.action === 'saveSite');
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-edit="site:S1"]');
  await expect(page.locator('label[for="s_callout"]')).toHaveText('Callout depth (inches), blank = no nudge');
  await expect(page.locator('label[for="s_rank"]')).toHaveText('Day rank (1 = first on day shift), blank = by choice');
  await expect(page.locator('#s_callout')).toHaveValue('');
  await expect(page.locator('#s_rank')).toHaveValue('');
  await page.fill('#s_callout', '1');
  await page.fill('#s_rank', '2');
  await page.click('#s_save');
  await expect.poll(() => saves().length).toBe(1);
  expect(saves()[0].body.record.callout_in).toBe(1);   // the number 1, never the text '1'
  expect(saves()[0].body.record.day_rank).toBe(2);
  // Reopened: the stored values are in the boxes. Cleared: both are sent as null (the key is there).
  await page.click('[data-edit="site:S1"]');
  await expect(page.locator('#s_callout')).toHaveValue('1');
  await expect(page.locator('#s_rank')).toHaveValue('2');
  await page.fill('#s_callout', '');
  await page.fill('#s_rank', '');
  await page.click('#s_save');
  await expect.poll(() => saves().length).toBe(2);
  expect(saves()[1].body.record).toHaveProperty('callout_in', null);
  expect(saves()[1].body.record).toHaveProperty('day_rank', null);
  await page.click('[data-edit="site:S2"]');
  await expect(page.locator('#s_callout')).toHaveValue('1.5');
  await expect(page.locator('#s_rank')).toHaveValue('3');
  // Something that is not a number is sent as typed: the server refuses it in its own words.
  await page.fill('#s_callout', 'abc');
  await page.fill('#s_rank', '2.5');
  await page.click('#s_save');
  await expect.poll(() => saves().length).toBe(3);
  expect(saves()[2].body.record.callout_in).toBe('abc');
  expect(saves()[2].body.record.day_rank).toBe(2.5);
  await expect(page.locator('#s_err')).toHaveText('Callout depth is inches, more than 0 and at most 24; Day rank is a whole number from 1 to 99');
});

test('crew see their own route\'s walks first and other routes behind a button', async ({ page }) => {
  await openStorm(page, stormWorld());
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  // Own route N1 only: PAC, with Heated walk before Main entry (by name).
  await expect(page.locator('.shift-site')).toHaveCount(1);
  await expect(page.locator('.shift-site')).toContainText('PAC');
  await expect(page.locator('[data-walkrow]')).toHaveCount(2);
  expect(await page.locator('[data-walkrow]').evaluateAll((els) => els.map((e) => e.dataset.walkrow))).toEqual(['S1|Z2', 'S1|Z1']);
  expect(await page.locator('[data-walkrow="S1|Z2"] [data-walk]').evaluateAll((els) => els.map((e) => e.dataset.state))).toEqual(['checked', 'problem']);
  expect(await page.locator('[data-walkrow="S1|Z1"] [data-walk]').evaluateAll((els) => els.map((e) => e.dataset.state))).toEqual(['cleared', 'treated', 'problem']);
  await expect(page.locator('[data-walk^="S1|Z3"]')).toHaveCount(0); // no_touch is never walked
  await expect(page.locator('[data-walk^="S2|"]')).toHaveCount(0);   // N2 is not Jordan's
  await expect(page.locator('main')).not.toContainText('TUDOR-TRANSIT');
  await page.click('#otherRoutes');
  await expect(page.locator('main')).toContainText('TUDOR-TRANSIT');
  await expect(walkBtn(page, 'S2|whole', 'cleared')).toBeVisible();
});

test('a tap sends site, zone and state, and the walk shows who and when', async ({ page }) => {
  const calls = await openStorm(page, stormWorld());
  await walkBtn(page, 'S1|Z1', 'cleared').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared · Jordan Demo · 7:50 AM');
  expect(tapCalls(calls)).toHaveLength(1);
  const body = tapCalls(calls)[0].body;
  expect(body).toMatchObject({ action: 'tapZone', site_id: 'S1', zone_id: 'Z1', state: 'cleared', note: '' });
  // The server knows who and when and which shift: the phone sends none of it.
  for (const k of ['by_name', 'by_key', 'by_profile', 'at', 'shift_id', 'storm_id', 'seq']) expect(body).not.toHaveProperty(k);
  await expect(walkBtn(page, 'S1|Z1', 'cleared')).toHaveAttribute('aria-pressed', 'true');
  await expect(walkRow(page, 'S1|Z2')).not.toContainText('Jordan Demo'); // the other walk is untouched
});

test('a problem needs a note before it can be sent', async ({ page }) => {
  const calls = await openStorm(page, stormWorld());
  await walkBtn(page, 'S1|Z1', 'problem').click();
  await expect(page.locator('[data-note="S1|Z1"]')).toBeVisible();
  await expect(page.locator('[data-send="S1|Z1"]')).toBeDisabled();
  expect(tapCalls(calls)).toHaveLength(0); // opening the box sent nothing
  await page.fill('[data-note="S1|Z1"]', '   ');
  await expect(page.locator('[data-send="S1|Z1"]')).toBeDisabled(); // spaces are blank
  await page.fill('[data-note="S1|Z1"]', 'ice under the mat');
  await expect(page.locator('[data-send="S1|Z1"]')).toBeEnabled();
  await page.click('[data-send="S1|Z1"]');
  await expect(walkRow(page, 'S1|Z1')).toContainText('Problem · Jordan Demo · 7:50 AM');
  await expect(walkRow(page, 'S1|Z1')).toContainText('ice under the mat');
  expect(tapCalls(calls)).toHaveLength(1);
  expect(tapCalls(calls)[0].body).toMatchObject({ site_id: 'S1', zone_id: 'Z1', state: 'problem', note: 'ice under the mat' });
  await expect(page.locator('[data-note="S1|Z1"]')).toHaveCount(0); // the box closes once it is saved
});

test('a double tap sends one tap', async ({ page }) => {
  // Apps Script takes a second or two: the second tap must not add a second row.
  const calls = await openStorm(page, stormWorld(), { delay: { tapZone: 700 } });
  await expect(walkBtn(page, 'S1|Z1', 'cleared')).toBeVisible();
  await page.evaluate(() => { const b = document.querySelector('[data-walk="S1|Z1"][data-state="cleared"]'); b.click(); b.click(); });
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared · Jordan Demo');
  expect(tapCalls(calls)).toHaveLength(1);
  expect((await phoneState(page)).log).toHaveLength(1);
});

test('no signal: the walk says not saved and Retry sends it', async ({ page }) => {
  const net = { down: true };
  const calls = await openStorm(page, stormWorld(), { abortIf: (b) => net.down && b.action === 'tapZone' });
  await walkBtn(page, 'S1|Z1', 'treated').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Not saved');
  await expect(page.locator('[data-retry="S1|Z1"]')).toBeVisible();
  await expect(walkRow(page, 'S1|Z1')).not.toContainText('Jordan Demo'); // nothing is shown as done
  net.down = false;
  await page.click('[data-retry="S1|Z1"]');
  await expect(walkRow(page, 'S1|Z1')).toContainText('Treated · Jordan Demo · 7:50 AM');
  await expect(page.locator('[data-retry]')).toHaveCount(0);
  // The first try and the retry are the same tap.
  expect(tapCalls(calls)).toHaveLength(2);
  expect(tapCalls(calls)[1].body).toMatchObject({ site_id: 'S1', zone_id: 'Z1', state: 'treated', note: '' });
});

// Part A review minor (10/6/26): a tap refused because the person is not on tonight's Board was
// offered Retry, which can only be refused again. The reason shows; Retry does not.
test("a tap refused as not allowed shows why, with no Retry", async ({ page }) => {
  const fake = fakeSnow(stormWorld());
  const NOT_ON = "You're not on tonight's Board. Ask Matt to add you.";
  await open(page, { token: 'tok-jordan', clockAt: STORM_CLOCK,
    snow: (b) => b.action === 'tapZone' ? { ok: false, code: 'forbidden', reason: NOT_ON, version: 'handoff-1' } : fake(b) });
  await page.click('nav [data-tab="storm"]');
  await walkBtn(page, 'S1|Z1', 'cleared').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Not saved: ' + NOT_ON);
  await expect(page.locator('[data-retry]')).toHaveCount(0);
});

test('with no storm open the tap is refused and says so', async ({ page }) => {
  // Matt ends the storm while Jordan's screen is open: the phone has not heard yet.
  const w = stormWorld();
  const calls = await openStorm(page, w);
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  w.storms.push({ id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: '2026-10-03T07:40:00.000-08:00', by_name: 'Matthew' });
  await walkBtn(page, 'S1|Z1', 'cleared').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Not saved: No storm is open');
  await expect(walkRow(page, 'S1|Z1')).not.toContainText('Jordan Demo');
  expect(w.log || []).toHaveLength(0); // nothing was written
  // The refusal also makes the phone ask again, so the banner catches up.
  await expect(page.locator('#stormhead')).toHaveText('No storm open');
  expect(shiftCalls(calls).length).toBeGreaterThanOrEqual(2);
});

test('undo sends the seq and the walk goes back', async ({ page }) => {
  // Alex cleared Main entry (seq 1), then Jordan marked it treated (seq 2).
  // Undoing seq 2 restores what the row before it said: Cleared, by Alex.
  // The fake writes that as a NEW row (seq 3, by whoever undid it).
  const w = stormWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test'), logRow(2, 'S1', 'Z1', 'treated', 'Jordan Demo')];
  const calls = await openStorm(page, w);
  await expect(walkRow(page, 'S1|Z1')).toContainText('Treated · Jordan Demo');
  await expect(page.locator('[data-undo]')).toHaveCount(1);       // only the newest row on the walk
  await expect(page.locator('[data-undo="2"]')).toBeVisible();
  await page.click('[data-undo="2"]');
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared · Jordan Demo · 7:50 AM');
  const undo = calls.filter((c) => c.body.action === 'undoTap');
  expect(undo).toHaveLength(1);
  expect(undo[0].body.seq).toBe(2);
  expect(w.log.map((r) => [r.seq, r.state, r.undoes])).toEqual([[1, 'cleared', null], [2, 'treated', null], [3, 'cleared', 'L-2']]);
  await expect(page.locator('[data-undo="3"]')).toBeVisible(); // the new newest row can be undone in turn
  await expect(page.locator('[data-undo="2"]')).toHaveCount(0);
});

test('a poll and a tap carrying the same row show it once', async ({ page }) => {
  // Jordan taps (the fake writes L-1, seq 1) before his phone's cursor moves, so
  // the next poll (cursor 0) carries L-1 again. Then Alex treats the same walk
  // (L-2, seq 2) and the next poll carries only that. Worked by hand:
  // rows after the tap [L-1]; after poll 2 still [L-1]; after poll 3 [L-1, L-2].
  const w = stormWorld();
  const calls = await openStorm(page, w);
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped'); // first poll answered
  await walkBtn(page, 'S1|Z1', 'cleared').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared · Jordan Demo');
  await pollNow(page);
  await expect.poll(async () => (await phoneState(page)).cursor.log).toBe(1); // poll 2 has been merged
  const s = await phoneState(page);
  expect(shiftCalls(calls)[1].body.cursor.log).toBe(0);      // it did ask from 0, so it was handed L-1 again
  expect(s.log.map((r) => r.id)).toEqual(['L-1']);          // once
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared · Jordan Demo');
  w.log.push(logRow(2, 'S1', 'Z1', 'treated', 'Alex Test'));
  await pollNow(page);
  await expect.poll(async () => (await phoneState(page)).cursor.log).toBe(2);
  expect((await phoneState(page)).log.map((r) => r.id)).toEqual(['L-1', 'L-2']);
  await expect(walkRow(page, 'S1|Z1')).toContainText('Treated · Alex Test');
  expect(w.log).toHaveLength(2);
});

test('the phone asks only for rows after its cursor', async ({ page }) => {
  // The fake holds 2 log rows and 1 storm row, no visits. First ask: from zero.
  // The reply says how many rows each tab has (2, 1, 0); the second ask carries
  // that back, plus the seq of the last row it got per tab (2, 1, none).
  const w = stormWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test'), logRow(2, 'S1', 'Z2', 'checked', 'Alex Test')];
  const calls = await openStorm(page, w);
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared · Alex Test');
  await pollNow(page);
  await expect.poll(() => shiftCalls(calls).length).toBe(3);   // a crew phone's first screen is Tonight, which read the shift log once for the shift card (times, 11/11/26): that read is call 1 and the Storm tab's first poll is call 2; the pollNow is the third
  const [first, second] = shiftCalls(calls).map((c) => c.body);
  // Trucks and Sheets (route sheets) are two more tabs on the same cursor; this fake has none of either.
  // Posts ride the cursor too (Matt's only: Jordan's poll gets none, cursor 0); they have no seq, so no `last`.
  expect(first.cursor).toEqual({ log: 0, storms: 0, visits: 0, trucks: 0, sheets: 0, posts: 0, clock: 0 });
  expect(second.cursor).toEqual({ log: 2, storms: 1, visits: 0, trucks: 0, sheets: 0, posts: 0, clock: 0 });
  expect(second.last).toEqual({ log: 2, storms: 1, visits: null, trucks: null, sheets: null, clock: null });
  // The pollNow is the THIRD call and says the same as the Storm tab's first: nothing new came, the cursor and last-seq stay put (F7: this
  // is the assertion the old second call carried before the Tonight read moved every count by one).
  const third = shiftCalls(calls)[2].body;
  expect(third.cursor).toEqual({ log: 2, storms: 1, visits: 0, trucks: 0, sheets: 0, posts: 0, clock: 0 });
  expect(third.last).toEqual({ log: 2, storms: 1, visits: null, trucks: null, sheets: null, clock: null });
  await expect.poll(async () => (await phoneState(page)).cursor.log).toBe(2);
  expect((await phoneState(page)).log.map((r) => r.id)).toEqual(['L-1', 'L-2']); // nothing came twice
});

test('rows kept out of seq order in the Sheet do not make every poll reset', async ({ page }) => {
  // Matt hand-sorted the Log tab: the sheet holds [L-2, L-1] in that physical
  // order. The server checks the row at the cursor POSITION (the 2nd row, L-1),
  // so after the first poll the phone must say last = 1 (the last row it was
  // handed, in the order it was handed), not 2 (the highest seq). Saying 2
  // would mismatch row 2's seq 1: reset:true with the whole tab, every 20 s.
  const w = stormWorld();
  w.log = [logRow(2, 'S1', 'Z1', 'treated', 'Alex Test'), logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test')];
  const replies = [];
  page.on('response', async (res) => {
    if (!isSnow(new URL(res.url()))) return;
    try { const j = await res.json(); if (j.reset) replies.push(j); } catch (e) { /* not ours */ }
  });
  const calls = await openStorm(page, w);
  await expect(walkRow(page, 'S1|Z1')).toContainText('Treated · Alex Test'); // seq 2 is the newest row, wherever it sits
  await pollNow(page);
  await expect.poll(() => shiftCalls(calls).length).toBe(3);   // a crew phone's first screen is Tonight, which read the shift log once for the shift card (times, 11/11/26): that read is call 1 and the Storm tab's first poll is call 2; the pollNow is the third
  expect(shiftCalls(calls)[1].body.cursor.log).toBe(2);
  expect(shiftCalls(calls)[1].body.last.log).toBe(1);
  // F7: and the pollNow, the third call, must still say last = 1 (the last row it was HANDED), not 2, or the server would reset every poll
  expect(shiftCalls(calls)[2].body.cursor.log).toBe(2);
  expect(shiftCalls(calls)[2].body.last.log).toBe(1);
  await expect.poll(() => replies.length).toBe(3);
  expect(replies[1].reset.log).toBe(false);
  expect(replies[1].log).toEqual([]);
  expect(replies[2].reset.log).toBe(false);
  expect(replies[2].log).toEqual([]);
});

test('polling runs only on the Storm tab, and only while the page is visible', async ({ page }) => {
  const calls = await openStorm(page, stormWorld());
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  // a crew phone's first screen is Tonight, which read the shift log once for the shift card (times, 11/11/26): that read is call 1 and the Storm tab's first poll is call 2: so every count below is one more than the Storm tab's own.
  expect(shiftCalls(calls)).toHaveLength(2);
  // Another tab: the timer is gone. Entering Tonight reads the shift log ONCE (the shift card's Clock rows: times, F6a) and three ticks'
  // worth of time asks nothing more.
  await page.click('nav [data-tab="tonight"]');
  await expect.poll(() => shiftCalls(calls).length).toBe(3);
  await page.clock.runFor(60000);
  await page.waitForTimeout(300);
  expect(shiftCalls(calls)).toHaveLength(3);
  // Back on Storm: one poll at once, and the timer runs again (one tick = one more).
  await page.click('nav [data-tab="storm"]');
  await expect.poll(() => shiftCalls(calls).length).toBe(4);
  // Page hidden (phone locked): the timer ticks but asks nothing.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.runFor(60000);
  await page.waitForTimeout(300);
  expect(shiftCalls(calls)).toHaveLength(4);
  // Visible again: exactly one poll, straight away.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => shiftCalls(calls).length).toBe(5);
  await page.waitForTimeout(300);
  expect(shiftCalls(calls)).toHaveLength(5);
});

test('polling stops on an expired session and shows sign-in', async ({ page }) => {
  const expired = { on: false };
  const calls = await openStorm(page, stormWorld(), { fake: { expired } });
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  expired.on = true;
  await page.clock.runFor(20000); // the 20 s timer fires one poll; the server says the session is gone
  await expect(page.locator('#signin')).toBeVisible();
  await expect(page.locator('#si_err')).toContainText('Sign in again');
  const before = shiftCalls(calls).length; // Tonight's read, the Storm tab's first poll, and the one that was refused: 3
  expect(before).toBe(3);
  await page.clock.runFor(60000);          // three more timer ticks' worth of time
  await page.waitForTimeout(300);
  expect(shiftCalls(calls)).toHaveLength(before);
});

test('a reset reply replaces the phone\'s rows', async ({ page }) => {
  // The phone has seen 3 rows (cursor 3). Then rows are deleted by hand in the
  // Sheet: only L-1 is left. The cursor (3) is past the tab (1 row), so the
  // server answers every row with reset: true. Heated walk's "Checked" (L-2)
  // and the Whole site row (L-3) must go from the phone; Main entry stays.
  const w = stormWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test'), logRow(2, 'S1', 'Z2', 'checked', 'Alex Test'), logRow(3, 'S2', 'whole', 'cleared', 'Alex Test')];
  await openStorm(page, w);
  await expect(walkRow(page, 'S1|Z2')).toContainText('Checked · Alex Test');
  expect((await phoneState(page)).cursor.log).toBe(3);
  w.log = [w.log[0]];
  await pollNow(page);
  await expect(walkRow(page, 'S1|Z2')).not.toContainText('Alex Test');
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared · Alex Test');
  const s = await phoneState(page);
  expect(s.log.map((r) => r.id)).toEqual(['L-1']);
  expect(s.cursor.log).toBe(1);
});

test('a site with no zones shows one Whole site walk', async ({ page }) => {
  const calls = await openStorm(page, stormWorld());
  await page.click('#otherRoutes');
  await expect(page.locator('[data-walkrow^="S2|"]')).toHaveCount(1);
  await expect(walkRow(page, 'S2|whole')).toContainText('Whole site');
  expect(await page.locator('[data-walkrow="S2|whole"] [data-walk]').evaluateAll((els) => els.map((e) => e.dataset.state))).toEqual(['cleared', 'treated', 'problem']);
  await walkBtn(page, 'S2|whole', 'treated').click();
  await expect(walkRow(page, 'S2|whole')).toContainText('Treated · Jordan Demo · 7:50 AM');
  expect(tapCalls(calls)[0].body).toMatchObject({ site_id: 'S2', zone_id: 'whole', state: 'treated' });
});

test('the banner says whether it is snowing, or that no storm is open', async ({ page }) => {
  const w = stormWorld();
  w.storms.push({ id: 'ST-2', seq: 2, kind: 'snowing', storm_id: 'ST-1', at: '2026-10-03T06:10:00.000-08:00', by_name: 'Matthew' });
  await openStorm(page, w);
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snowing');
});

test('with no storm row at all the banner says no storm is open', async ({ page }) => {
  const w = stormWorld(); w.storms = [];
  await openStorm(page, w);
  await expect(page.locator('#stormhead')).toHaveText('No storm open');
});

test('Matt lands on the live view, and opens any route to tap its walks', async ({ page }) => {
  const w = stormWorld();
  const calls = await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  // The live view shows no walk buttons: a route opens on tap (Task 6).
  await expect(page.locator('[data-liveroute]')).toHaveCount(2);
  await expect(page.locator('[data-walk]')).toHaveCount(0);
  await openRoute(page, 'R2');
  await expect(walkBtn(page, 'S2|whole', 'cleared')).toBeVisible();
  await expect(walkBtn(page, 'S1|Z1', 'cleared')).toHaveCount(0); // that route only
  await expect(page.locator('#otherRoutes')).toHaveCount(0);
  await walkBtn(page, 'S2|whole', 'cleared').click();
  await expect(walkRow(page, 'S2|whole')).toContainText('Cleared · Matthew');
  expect(tapCalls(calls)).toHaveLength(1);
  // Back to the live view: the route now counts that site as done.
  await page.click('#liveBack');
  await expect(page.locator('[data-liveroute="R2"] .live-count')).toHaveText('1 of 1 sites done');
  await expect(page.locator('[data-walk]')).toHaveCount(0);
});

test('crew still land on Tonight, with a Storm tab beside it', async ({ page }) => {
  await open(page, { token: 'tok-jordan', snow: fakeSnow(stormWorld()), clockAt: STORM_CLOCK });
  await expect(page.locator('nav [data-tab="tonight"][aria-current="page"]')).toBeVisible();
  await expect(page.locator('nav [data-tab="storm"]')).toBeVisible();
});

// ---------------- the Storm tab: the site card ----------------
// Replaces the paper route sheet's per-site fields: depth, materials used,
// equipment minutes. Start and finish are never typed: they are the first and
// last tap at the site this shift (CrewShiftLog.siteTimes). Same 7:30 AM clock
// as above, so the shift is "night-2026-10-02" and the fake files cards there.
const visitRow = (n, siteId, byKey, byName, extra = {}) => ({ id: 'V-' + n, seq: n, storm_id: 'ST-1', shift_id: 'night-2026-10-02',
  site_id: siteId, by_key: byKey, by_name: byName, at: '2026-10-03T06:45:00.000-08:00', depth_in: '', materials_used: '',
  equipment: { blower: '', snowrator: '', bobcat: '', sweepster: '' }, machines: [], ...extra });
const cardBtn = (page, id) => page.locator('[data-card="' + id + '"]');
const visitCalls = (calls) => calls.filter((c) => c.body.action === 'saveVisit');
const openCard = async (page, id) => { await cardBtn(page, id).click(); await expect(page.locator('#dlg')).toBeVisible(); };

// Copy for BT (Matt, 10/3/26): the lead copies the text and posts it in BuilderTrend
// as themselves. The app never talks to BT; this only fills the clipboard.
const stubClipboard = (page) => page.addInitScript(() => {
  window.__copied = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied.push(t); } } });
});
// The For BT panel (Matt, 11/18/26) replaced the old "Copy for BT" window: one row per BuilderTrend box, each copy row with its
// own Copy button, on every crew phone. The base world below, worked on paper (stormWorld, clock 7:30 AM 10/3 = shift night-2026-10-02):
// Alex Test cleared Main entry at 6:30 AM and checked Heated walk at 6:45 AM at PAC (S1).
//   Title      = "Snow removal - sidewalks"
//   Job Name   = a pick row (the hint is a stub for now, so these tests say nothing about its text)
//   Notes      = "Cleared: Main entry. Checked: Heated walk."
//   Issues     = absent (no Problem)
//   Crew       = "pick: Alex Test, Jordan Demo" (the fresh post: R1's lead C01 then its member C03)
//   Equipment  = "pick: None" (no machine minutes)
//   Hours, Material = '' (no card), so a dash and no button
//   Time Out   = 6:45 AM (the last tap), Time In = 6:30 AM (the first)
const BT_NOTE = 'Cleared: Main entry. Checked: Heated walk.';
const BT_BASE = () => {
  const w = stormWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: '2026-10-03T06:30:00.000-08:00' }),
    logRow(2, 'S1', 'Z2', 'checked', 'Alex Test', { at: '2026-10-03T06:45:00.000-08:00' })];
  return w;
};
const btRow = (page, id) => page.locator('[data-btrow="' + id + '"]');
const btCopy = (page, id) => page.locator('[data-btcopy="' + id + '"]');
const copiedList = (page) => page.evaluate(() => window.__copied);
const openBt = async (page, id = 'S1') => { await page.locator('[data-bt="' + id + '"]').click(); await expect(page.locator('#bt_panel')).toBeVisible(); };
const stubClipboardRefused = (page) => page.addInitScript(() => {
  window.__copied = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('refused'); } } });
});
const stubClipboardMissing = (page) => page.addInitScript(() => {
  window.__copied = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
});

test('For BT: a crew member of the route has the button, Matt has it, someone the post does not list has none, nobody has Copy for BT', async ({ page }) => {
  // The rule is now "on a posted route (or Matt)": Jordan (C03) is a MEMBER of R1 in the fresh post, so he sees For BT at PAC.
  // He used to see nothing (the button was for leads only).
  await openStorm(page, BT_BASE(), { token: 'tok-jordan' });
  await expect(page.locator('[data-bt="S1"]')).toBeVisible();
  await expect(page.locator('[data-bt="S1"]')).toHaveText('For BT');
  await expect(page.getByText('Copy for BT')).toHaveCount(0);
});
test('For BT: a signed-in person the fresh post does not list sees the site but no For BT button', async ({ page }) => {
  // Jordan is on the roster but the fresh post lists him on no route (R1's members emptied): readOnly, so no Site card and no For BT either.
  // Other routes show the sites.
  const w = BT_BASE();
  w.posts = [{ ...w.posts[0], routes: w.posts[0].routes.map((r) => ({ ...r, members: [] })) }];
  await openStorm(page, w, { token: 'tok-jordan' });
  await page.click('#otherRoutes');
  await expect(page.locator('[data-shiftsite="S1"] [data-map]')).toBeVisible();
  await expect(page.locator('[data-bt]')).toHaveCount(0);
  await expect(page.locator('[data-card]')).toHaveCount(0);
});
test('For BT: Matt sees the button on a route he opens, and no element reads Copy for BT', async ({ page }) => {
  await openStorm(page, BT_BASE(), { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await expect(page.locator('[data-bt="S1"]')).toHaveText('For BT');
  await expect(page.getByText('Copy for BT')).toHaveCount(0);
});

test('For BT: the rows are in BT\'s order with its exact labels, Time Out above Time In', async ({ page }) => {
  // Add a Problem on Main entry (6:50 AM) and a card with materials, so all ten boxes exist:
  // ids and labels in order = Title, Job Name, Notes, Issues or Delays, Crew On-site, Equipment Used, Equipment Hours,
  // Material Delivered, Time Out, Time In. (Equipment Hours needs a machine with minutes: Bobcat 45.)
  const w = BT_BASE();
  w.log.push(logRow(3, 'S1', 'Z1', 'problem', 'Alex Test', { note: 'ice', at: '2026-10-03T06:50:00.000-08:00' }));
  w.visits = [visitRow(1, 'S1', 'C01', 'Alex Test', { materials_used: 'salt', equipment: { blower: '', snowrator: '', bobcat: 45, sweepster: '' } })];
  await openStorm(page, w, { token: 'tok-alex' });
  await openRoute(page, 'R1');
  await openBt(page);
  await expect(page.locator('#bt_panel')).toHaveAttribute('data-no-es', '');
  await expect(page.locator('[data-btrow]')).toHaveCount(10);
  expect(await page.locator('[data-btrow]').evaluateAll((els) => els.map((e) => e.dataset.btrow)))
    .toEqual(['title', 'job', 'notes', 'issues', 'crew', 'equipment', 'hours', 'materials', 'out', 'in']);
  expect(await page.locator('[data-btrow] .bt-box').allTextContents())
    .toEqual(['Title', 'Job Name', 'Notes', 'Issues or Delays', 'Crew On-site', 'Equipment Used', 'Equipment Hours', 'Material Delivered', 'Time Out', 'Time In']);
  await expect(page.locator('#bt_panel h2')).toContainText('For BT: PAC');
  await expect(page.locator('#bt_foot')).toBeVisible(); // the foot now holds the photo reminder and BT posted (it was empty until For BT posted)
  await expect(page.locator('#dlgClose')).toHaveText('Close');
});

test('For BT: each Copy puts exactly its own row on the clipboard and the toast names the box', async ({ page }) => {
  // Base world: copy rows with a value are Title, Notes, Time Out, Time In. In the order tapped below the clipboard holds:
  //   Title -> "Snow removal - sidewalks", Notes -> BT_NOTE, Time Out -> "6:45 AM", Time In -> "6:30 AM".
  await stubClipboard(page);
  const calls = await openStorm(page, BT_BASE(), { token: 'tok-alex' });
  await openRoute(page, 'R1');
  await openBt(page);
  const steps = [['title', 'Snow removal - sidewalks', 'Title'], ['notes', BT_NOTE, 'Notes'], ['out', '6:45 AM', 'Time Out'], ['in', '6:30 AM', 'Time In']];
  const want = [];
  for (const [id, value, box] of steps) {
    await btCopy(page, id).click();
    want.push(value);
    await expect.poll(() => copiedList(page)).toEqual(want);
    await expect(page.locator('#toast')).toBeVisible();
    await expect(page.locator('#toast')).toHaveText("Copied. Paste it into BT's " + box);
  }
  // Nothing is sent anywhere: copying makes no server call.
  expect(calls.filter((c) => !['bootstrap', 'getShiftLog', 'getPost', 'getZones'].includes(c.body.action))).toEqual([]);
});

test('For BT: an empty copy row shows a dash and no button; a pick row has no button', async ({ page }) => {
  // Base world: Equipment Hours and Material Delivered have nothing (dash, no Copy). Job Name, Crew On-site and Equipment Used are pick rows.
  await openStorm(page, BT_BASE(), { token: 'tok-alex' });
  await openRoute(page, 'R1');
  await openBt(page);
  for (const id of ['hours', 'materials']) {
    await expect(btRow(page, id).locator('.bt-val')).toHaveText('—');
    await expect(btCopy(page, id)).toHaveCount(0);
  }
  await expect(btRow(page, 'job').locator('.bt-box')).toHaveText('Job Name');
  for (const id of ['job', 'crew', 'equipment']) {
    await expect(btRow(page, id)).toBeVisible();
    await expect(btCopy(page, id)).toHaveCount(0);
  }
  await expect(btRow(page, 'crew').locator('.bt-val')).toHaveText('pick: Alex Test, Jordan Demo');
  await expect(btRow(page, 'equipment').locator('.bt-val')).toHaveText('pick: None');
});

test('For BT: Copy shows a tick that survives closing, and a changed value loses its tick', async ({ page }) => {
  // Alex's card says "salt". He ticks Title and Materials (Copy -> "Copy ✓", data-copied=1), closes, reopens: both still ticked.
  // Then his card changes to "salt, 2 bags": Materials has a new value, so it is NOT ticked; Title (unchanged) keeps its tick.
  const w = BT_BASE();
  w.visits = [visitRow(1, 'S1', 'C01', 'Alex Test', { materials_used: 'salt' })];
  await stubClipboard(page);
  await openStorm(page, w, { token: 'tok-alex' });
  await openRoute(page, 'R1');
  await openBt(page);
  await expect(btCopy(page, 'title')).toHaveText('Copy');
  await btCopy(page, 'title').click();
  await btCopy(page, 'materials').click();
  for (const id of ['title', 'materials']) {
    await expect(btCopy(page, id)).toHaveText('Copy ✓');
    await expect(btCopy(page, id)).toHaveAttribute('data-copied', '1');
  }
  await expect(btCopy(page, 'notes')).not.toHaveAttribute('data-copied', '1');
  await page.click('#dlgClose');
  await openBt(page);
  await expect(btCopy(page, 'title')).toHaveText('Copy ✓');
  await expect(btCopy(page, 'materials')).toHaveText('Copy ✓');
  await page.click('#dlgClose');
  await openCard(page, 'S1');
  await page.fill('#vc_mat', 'salt, 2 bags');
  await page.click('#vc_save');
  await expect(page.locator('#dlg')).toBeHidden();
  await openBt(page);
  await expect(btRow(page, 'materials').locator('.bt-val')).toContainText('salt, 2 bags');
  await expect(btCopy(page, 'materials')).toHaveText('Copy');
  await expect(btCopy(page, 'materials')).not.toHaveAttribute('data-copied', '1');
  await expect(btCopy(page, 'title')).toHaveText('Copy ✓');
});

for (const [label, stub] of [['writeText rejects', stubClipboardRefused], ['there is no clipboard', stubClipboardMissing]]) {
  test('For BT: when ' + label + ' the value is selected in place, the fallback toast shows and there is no tick', async ({ page }) => {
    // The Notes value is BT_NOTE: the selection must read exactly that text; the toast is the old fallback line; no data-copied.
    await stub(page);
    await openStorm(page, BT_BASE(), { token: 'tok-alex' });
    await openRoute(page, 'R1');
    await openBt(page);
    await btCopy(page, 'notes').click();
    await expect.poll(() => page.evaluate(() => document.getSelection().toString())).toBe(BT_NOTE);
    await expect(page.locator('#toast')).toBeVisible();
    await expect(page.locator('#toast')).toHaveText('Press and hold the text to copy it');
    await expect(btCopy(page, 'notes')).toHaveText('Copy');
    await expect(page.locator('[data-copied]')).toHaveCount(0);
    expect(await copiedList(page)).toEqual([]);
  });
}

test('For BT: a material with markup is shown as text and copied raw', async ({ page }) => {
  // One card whose materials read <b>&"x. One card, one pass, so the Material Delivered value is exactly that text.
  const w = BT_BASE();
  w.visits = [visitRow(1, 'S1', 'C01', 'Alex Test', { materials_used: '<b>&"x' })];
  await stubClipboard(page);
  await openStorm(page, w, { token: 'tok-alex' });
  await openRoute(page, 'R1');
  await openBt(page);
  await expect(btRow(page, 'materials').locator('.bt-val')).toHaveText('<b>&"x');
  await expect(btRow(page, 'materials').locator('b')).toHaveCount(0);
  await btCopy(page, 'materials').click();
  await expect.poll(() => copiedList(page)).toEqual(['<b>&"x']);
});

for (const scheme of ['light', 'dark']) {
  test('For BT: at 320 px a 400-character value never makes the page or the window scroll sideways, and Copy hands over all of it (' + scheme + ')', async ({ page }) => {
    // The Problem note is 400 characters ("ice " 99 times = 396, then "iceN" = 4; spaced words, so the page BEHIND the window wraps and only
    // the window is under test), so Issues or Delays reads "Main entry (" + note + ")": 12 + 400 + 1 = 413 characters, copied whole.
    const note = 'ice '.repeat(99) + 'iceN';
    expect(note).toHaveLength(400);
    const w = BT_BASE();
    w.log.push(logRow(3, 'S1', 'Z1', 'problem', 'Alex Test', { note, at: '2026-10-03T06:50:00.000-08:00' }));
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 320, height: 640 });
    await stubClipboard(page);
    await openStorm(page, w, { token: 'tok-alex' });
    await openRoute(page, 'R1');
    await openBt(page);
    await expect(btRow(page, 'issues')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    expect(await page.evaluate(() => { const i = document.querySelector('#dlgIn'); return i.scrollWidth <= i.clientWidth; })).toBe(true);
    expect(await page.evaluate(() => { const p = document.querySelector('#bt_panel'); return p.scrollWidth <= p.clientWidth && p.getBoundingClientRect().right <= 320; })).toBe(true);
    // The value is cut on screen (one line), not wrapped into a tall block.
    expect(await page.evaluate(() => document.querySelector('[data-btrow="issues"] .bt-val').getBoundingClientRect().height)).toBeLessThan(40);
    await btCopy(page, 'issues').click();
    await expect.poll(() => copiedList(page)).toEqual(['Main entry (' + note + ')']);
    expect((await copiedList(page))[0]).toHaveLength(413);
  });
}

test('For BT: on a Spanish phone the window stays English and the copied note is the same bytes', async ({ page }) => {
  // The whole window is data-no-es: the label reads Notes (the dictionary's Notas never applies), Copy and Close stay English, and
  // the note copied on an ES phone is byte-identical to the EN one.
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await stubClipboard(page);
  await openStorm(page, BT_BASE(), { token: 'tok-alex' });
  await openRoute(page, 'R1');
  await openBt(page);
  await expect(btRow(page, 'notes').locator('.bt-box')).toHaveText('Notes');
  await expect(btCopy(page, 'notes')).toHaveText('Copy');
  await expect(page.locator('#dlgClose')).toHaveText('Close');
  await btCopy(page, 'notes').click();
  await expect.poll(() => copiedList(page)).toEqual([BT_NOTE]);
});

test('the lead copies a site\'s BT note and sees the times to copy', async ({ page }) => {
  // PAC: Main entry cleared 6:30 AM, Heated walk checked 6:45 AM, both this shift (night of 10/2, clock 7:30 AM).
  // Walks in name order: "Cleared: Main entry. Checked: Heated walk." Time In 6:30 AM, Time Out 6:45 AM (each its own row, each its own Copy).
  await stubClipboard(page);
  const calls = await openStorm(page, BT_BASE(), { token: 'tok-alex' });
  await openRoute(page, 'R1');
  await openBt(page);
  await expect(btRow(page, 'in').locator('.bt-val')).toHaveText('6:30 AM');
  await expect(btRow(page, 'out').locator('.bt-val')).toHaveText('6:45 AM');
  await expect(btRow(page, 'notes').locator('.bt-val')).toHaveText(BT_NOTE);
  await btCopy(page, 'notes').click();
  await expect(page.locator('#toast')).toContainText('Copied');
  expect(await copiedList(page)).toEqual([BT_NOTE]);
  // Nothing is sent anywhere: copying makes no server call.
  expect(calls.filter((c) => !['bootstrap', 'getShiftLog', 'getPost', 'getZones'].includes(c.body.action))).toEqual([]);
});
// ---------------- For BT job (btpanel-1, 11/18/26): the BT job name box in Matt's site editor ----------------
// A site may carry bt_job (BuilderTrend's own name for the job, text, trimmed, at most 120). Matt sets it in the site editor; the editor sends
// it on every Save (the trimmed box), so clearing the box sends ''. The fake mirrors the server (roster.js validate + Code.js write_):
// not text or longer than 120 after trimming -> invalid "BT job name must be short text"; text is stored trimmed; null/missing keeps what
// is stored; a site that never had one gets no key. Fixture: PAC (S1) has no bt_job and no address; TUDOR-TRANSIT (S2) has bt_job below.
const BTJ = '26 - TEST - 100 Example St';
const BTJ_LABEL = 'BT job name (as BuilderTrend lists it), blank if not set';
const btjWorld = () => {
  const w = world();
  w.sites = [{ id: 'S1', name: 'PAC', rev: 1 }, { id: 'S2', name: 'TUDOR-TRANSIT', rev: 1, bt_job: BTJ }];
  return w;
};
const btjEdit = async (page, w, id = 'S1') => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w) });
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-edit="site:' + id + '"]');
  await expect(page.locator('#s_btjob')).toBeVisible();
  return calls;
};
const btjSaves = (calls) => calls.filter((c) => c.body.action === 'saveSite');

test('For BT job: the editor has the labelled box under Customer, 120 characters at most, empty for a site that never had one (never "undefined")', async ({ page }) => {
  await btjEdit(page, btjWorld(), 'S1');
  // PAC has no bt_job key at all: the box is empty, and no "undefined" is drawn anywhere in the editor.
  await expect(page.locator('#s_btjob')).toHaveValue('');
  await expect(page.locator('#dlgIn')).not.toContainText('undefined');
  await expect(page.locator('#s_btjob')).toHaveAttribute('maxlength', '120');
  await expect(page.locator('label:has-text("BT job name")')).toHaveText(BTJ_LABEL);
  // Order worked on paper: Name, Address, Customer, then the BT job box, then Needs clearance.
  const ids = await page.locator('#dlgIn input').evaluateAll((els) => els.map((e) => e.id));
  expect(ids.slice(0, 5)).toEqual(['s_name', 's_addr', 's_cust', 's_btjob', 's_clear']);
});

test('For BT job: a site that has one shows it in the box', async ({ page }) => {
  await btjEdit(page, btjWorld(), 'S2');
  await expect(page.locator('#s_btjob')).toHaveValue(BTJ);
});

test('For BT job: Save sends bt_job trimmed, and reopening the editor shows it', async ({ page }) => {
  const calls = await btjEdit(page, btjWorld(), 'S1');
  // Typed with a space each side; the body must carry the text with the spaces cut: '26 - TEST - 100 Example St'.
  await page.fill('#s_btjob', '  ' + BTJ + '  ');
  await page.click('#s_save');
  await expect.poll(() => btjSaves(calls).length).toBe(1);
  expect(btjSaves(calls)[0].body.record.bt_job).toBe(BTJ);
  await expect(page.locator('#s_btjob')).toBeHidden();
  await page.click('[data-edit="site:S1"]');
  await expect(page.locator('#s_btjob')).toHaveValue(BTJ);
});

test('For BT job: clearing the box and saving sends an empty bt_job', async ({ page }) => {
  const calls = await btjEdit(page, btjWorld(), 'S2');
  await expect(page.locator('#s_btjob')).toHaveValue(BTJ);
  await page.fill('#s_btjob', '');
  await page.click('#s_save');
  await expect.poll(() => btjSaves(calls).length).toBe(1);
  // '' is sent (not left out, not null), so the server clears it; the stored site then reads empty.
  expect(btjSaves(calls)[0].body.record.bt_job).toBe('');
  await page.click('[data-edit="site:S2"]');
  await expect(page.locator('#s_btjob')).toHaveValue('');
});

test('For BT job: saving another field of a site that has one sends the same bt_job back (nothing is lost)', async ({ page }) => {
  const calls = await btjEdit(page, btjWorld(), 'S2');
  await page.fill('#s_cust', 'MOA');
  await page.click('#s_save');
  await expect.poll(() => btjSaves(calls).length).toBe(1);
  expect(btjSaves(calls)[0].body.record.bt_job).toBe(BTJ);
  expect(btjSaves(calls)[0].body.record.customer).toBe('MOA');
});

test('For BT job: a bad value is refused and the editor shows the server\'s words', async ({ page }) => {
  const calls = await btjEdit(page, btjWorld(), 'S1');
  // The box stops typing at 120; take the limit off to send 121 characters, one past the server's 120.
  await page.evaluate(() => document.getElementById('s_btjob').removeAttribute('maxlength'));
  await page.fill('#s_btjob', 'x'.repeat(121));
  await page.click('#s_save');
  await expect.poll(() => btjSaves(calls).length).toBe(1);
  await expect(page.locator('#s_err')).toBeVisible();
  await expect(page.locator('#s_err')).toContainText('BT job name must be short text');
  await expect(page.locator('#s_btjob')).toBeVisible();   // still open: nothing saved
  // Exactly 120 (after trimming) is accepted: 118 x's with a space each side trims to 118.
  await page.fill('#s_btjob', ' ' + 'y'.repeat(118) + ' ');
  await page.click('#s_save');
  await expect.poll(() => btjSaves(calls).length).toBe(2);
  expect(btjSaves(calls)[1].body.record.bt_job).toBe('y'.repeat(118));
  await expect(page.locator('#s_btjob')).toBeHidden();
});

// These two read the Job Name row's TEXT in the For BT window, which SnowBtNote.jobHint writes. While jobHint is the stub they are RED (R6).
test('For BT job: the Job Name row reads the pick text once Matt has saved the name (needs jobHint)', async ({ page }) => {
  const w = BT_BASE();
  w.sites = [{ id: 'S1', name: 'PAC', address: '100 Example St', rev: 1 }, { id: 'S2', name: 'TUDOR-TRANSIT', rev: 1 }];
  await openStorm(page, w, { token: 'tok-matt' });
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-edit="site:S1"]');
  await page.fill('#s_btjob', BTJ);
  await page.click('#s_save');
  await expect(page.locator('#s_btjob')).toBeHidden();
  await page.click('nav [data-tab="storm"]');
  await openRoute(page, 'R1');
  await openBt(page);
  // Worked on paper: bt_job = '26 - TEST - 100 Example St' -> the row reads 'pick: ' + that.
  await expect(btRow(page, 'job').locator('.bt-val')).toHaveText('pick: 26 - TEST - 100 Example St');
});

test('For BT job: clearing the name puts the Job Name row back to the name and address fallback (needs jobHint)', async ({ page }) => {
  const w = BT_BASE();
  w.sites = [{ id: 'S1', name: 'PAC', address: '100 Example St', bt_job: BTJ, rev: 1 }, { id: 'S2', name: 'TUDOR-TRANSIT', rev: 1 }];
  await openStorm(page, w, { token: 'tok-matt' });
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-edit="site:S1"]');
  await page.fill('#s_btjob', '');
  await page.click('#s_save');
  await expect(page.locator('#s_btjob')).toBeHidden();
  await page.click('nav [data-tab="storm"]');
  await openRoute(page, 'R1');
  await openBt(page);
  // Worked on paper: no bt_job, name 'PAC', address '100 Example St' -> 'pick the job for: PAC, 100 Example St'.
  await expect(btRow(page, 'job').locator('.bt-val')).toHaveText('pick the job for: PAC, 100 Example St');
});

// ---------------- For BT posted (btpanel-1, 11/18/26): the BT posted mark ----------------
// The foot of the For BT window: a photo reminder, and BT posted (one btPosted call). Once it lands the site reads "BT posted · name · time" in the
// window and on the site's card on the Storm tab, for everyone, and Not posted takes it back. A mark belongs to the site's CURRENT pass: Clean again
// starts a new, unposted one. The base world, worked on paper: BT_BASE (Alex Test cleared Main entry 6:30 AM, checked Heated walk 6:45 AM, both at
// PAC = S1, shift night-2026-10-02, no Clean again so pass 1 and since 0) with Alex (C01) lead and Jordan (C03) member of R1 on the Board, so the
// fake lets both mark PAC. The fake stamps every new row at 7:50:18 AM (-08:00), which the phone reads off the string itself as "7:50 AM".
const BTP_PHOTOS = 'A full post has: before photos, after photos, the tape-measure photo when there is snow.';
const BTP_WORLD = () => {
  const w = BT_BASE();
  w.moves = [{ id: 'M1', at: '2026-10-01T17:00:00.000-08:00', worker: 'C01', to_route: 'R1', role: 'lead' },
    { id: 'M2', at: '2026-10-01T17:00:00.000-08:00', worker: 'C03', to_route: 'R1', role: 'member' }];
  return w;
};
const btpRow = (n, o = {}) => ({ id: 'B-' + n, seq: n, storm_id: 'ST-1', shift_id: 'night-2026-10-02', site_id: 'S1', since: 0, kind: 'posted',
  at: '2026-10-03T07:10:00.000-08:00', by_key: 'C03', by_name: 'Jordan Demo', off_route: false, ...o });
const btpCalls = (calls) => calls.filter((c) => c.body.action === 'btPosted');
const btpCard = (page, id = 'S1') => page.locator('[data-btposted="' + id + '"]');
const btpIds = async (page) => (await phoneState(page)).btposts.map((r) => r.id);

test('For BT posted: BT posted sends one btPosted call; the window and the site card read the row\'s name and time; Copy still works', async ({ page }) => {
  await stubClipboard(page);
  const w = BTP_WORLD();
  const calls = await openStorm(page, w, { token: 'tok-alex' });
  await openRoute(page, 'R1');
  await openBt(page);
  await expect(page.locator('#bt_photos')).toBeVisible();
  await expect(page.locator('#bt_photos')).toHaveText(BTP_PHOTOS);
  await expect(page.locator('#bt_posted')).toBeVisible();
  await expect(page.locator('#bt_posted')).toHaveText('BT posted');
  await expect(page.locator('#bt_postedline')).toHaveCount(0);
  await expect(btpCard(page)).toHaveCount(0);
  await page.click('#bt_posted');
  // The fake files the row at 7:50:18 AM as Alex Test: the line reads "BT posted · Alex Test · 7:50 AM", in the window and on the card.
  await expect(page.locator('#bt_postedline')).toBeVisible();
  await expect(page.locator('#bt_postedline')).toContainText('BT posted · Alex Test · 7:50 AM');
  await expect(page.locator('#bt_unpost')).toHaveText('Not posted');
  await expect(page.locator('#bt_posted')).toHaveCount(0);
  await expect(btpCard(page)).toBeVisible();
  await expect(btpCard(page)).toHaveText('BT posted · Alex Test · 7:50 AM');
  expect(btpCalls(calls)).toHaveLength(1);
  expect(btpCalls(calls)[0].body).toMatchObject({ action: 'btPosted', site_id: 'S1', posted: true });
  expect(w.btposts).toHaveLength(1);
  // Pass 1 has since 0 (no Clean again): the row is filed against it.
  expect(w.btposts[0]).toMatchObject({ site_id: 'S1', since: 0, kind: 'posted', by_name: 'Alex Test' });
  // The Copy rows still work afterwards: Title copies its exact value.
  await btCopy(page, 'title').click();
  await expect.poll(() => copiedList(page)).toEqual(['Snow removal - sidewalks']);
});

test('For BT posted: Not posted sends posted:false and the line is gone from the window and the card, BT posted offered again', async ({ page }) => {
  const w = BTP_WORLD();
  const calls = await openStorm(page, w, { token: 'tok-alex' });
  await openRoute(page, 'R1');
  await openBt(page);
  await page.click('#bt_posted');
  await expect(page.locator('#bt_postedline')).toBeVisible();
  await page.click('#bt_unpost');
  await expect(page.locator('#bt_posted')).toBeVisible();
  await expect(page.locator('#bt_postedline')).toHaveCount(0);
  await expect(btpCard(page)).toHaveCount(0);
  expect(btpCalls(calls).map((c) => c.body.posted)).toEqual([true, false]);
  expect(btpCalls(calls)[1].body.site_id).toBe('S1');
  // Two rows: posted then unposted (the newest decides).
  expect(w.btposts.map((r) => r.kind)).toEqual(['posted', 'unposted']);
});

test('For BT posted: another phone sees the mark after its next poll and loses it after the first takes it back; a reset leaves one copy of each row', async ({ page, browser }) => {
  // Alex posts on his phone; Jordan's phone (crew, same route) polls: his card reads the line. Alex takes it back; Jordan's next poll drops it.
  // Then the server's BtPosts is replaced by one different row (a hand edit; fewer rows than Jordan's cursor, so the reply says reset): Jordan holds
  // exactly that one row, B-7, and its line, and not the two he held before.
  const w = BTP_WORLD();
  await openStorm(page, w, { token: 'tok-alex' });
  await openRoute(page, 'R1');
  await openBt(page);
  const jordan = await browser.newContext({ timezoneId: 'America/Anchorage', viewport: { width: 390, height: 844 } });
  try {
    const p2 = await jordan.newPage();
    await openStorm(p2, w, { token: 'tok-jordan' });
    await expect(btpCard(p2)).toHaveCount(0);
    await page.click('#bt_posted');
    await expect(page.locator('#bt_postedline')).toBeVisible();
    await pollNow(p2);
    await expect(btpCard(p2)).toBeVisible();
    await expect(btpCard(p2)).toHaveText('BT posted · Alex Test · 7:50 AM');
    await page.click('#bt_unpost');
    await expect(page.locator('#bt_posted')).toBeVisible();
    await pollNow(p2);
    await expect(btpCard(p2)).toHaveCount(0);
    expect(await btpIds(p2)).toEqual(['B-1', 'B-2']);
    w.btposts = [btpRow(7, { by_name: 'Alex Test', by_key: 'C01', at: '2026-10-03T07:20:00.000-08:00' })];
    await pollNow(p2);
    await expect(btpCard(p2)).toHaveText('BT posted · Alex Test · 7:20 AM');
    expect(await btpIds(p2)).toEqual(['B-7']);
  } finally { await jordan.close(); }
});

test('For BT posted: Clean again starts a new unposted pass, and its window says to post the pass first only while that pass has no mark', async ({ page }) => {
  // Pass 1 has no mark: the Clean again window reads "Post pass 1 in BT first if it isn't posted yet." Alex posts pass 1 (since 0); now the window
  // has no such line. Yes: the Clean again row is seq 3 (the log held 1 and 2), so pass 2 has since 3: no line on the card, BT posted offered
  // again, and a post there is filed with since 3 and reads in its own right.
  const w = BTP_WORLD();
  await openStorm(page, w, { token: 'tok-alex' });
  await openRoute(page, 'R1');
  await page.click('[data-again="S1"]');
  await expect(page.locator('#dlgIn')).toContainText("Post pass 1 in BT first if it isn't posted yet.");
  await expect(page.locator('#dlgIn')).not.toContainText('Copy for BT');
  await page.click('#dlgClose');
  await openBt(page);
  await page.click('#bt_posted');
  await expect(btpCard(page)).toBeVisible();
  await page.click('#dlgClose');
  await page.click('[data-again="S1"]');
  await expect(page.locator('#dlgIn')).toContainText('Clean PAC again?');
  await expect(page.locator('#dlgIn')).not.toContainText('in BT first');
  await page.click('#ag_yes');
  await expect(page.locator('[data-passline="S1"]')).toContainText('Pass 2 · Clean again');
  await expect(btpCard(page)).toHaveCount(0);
  await openBt(page);
  await expect(page.locator('#bt_posted')).toBeVisible();
  await expect(page.locator('#bt_postedline')).toHaveCount(0);
  await page.click('#bt_posted');
  await expect(btpCard(page)).toBeVisible();
  expect(w.btposts.map((r) => r.since)).toEqual([0, 3]);
});

test('For BT posted: with no storm open the rows copy, and there is no BT posted button and no posted line', async ({ page }) => {
  await stubClipboard(page);
  const w = BTP_WORLD();
  w.btposts = [btpRow(1)];
  w.storms.push({ id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: '2026-10-03T07:40:00.000-08:00', by_name: 'Matthew' });
  await openStorm(page, w, { token: 'tok-alex' });
  await expect(page.locator('#stormhead')).toHaveText('No storm open');
  await openRoute(page, 'R1');
  await openBt(page);
  await btCopy(page, 'title').click();
  await expect.poll(() => copiedList(page)).toEqual(['Snow removal - sidewalks']);
  await expect(page.locator('#bt_posted')).toHaveCount(0);
  await expect(page.locator('#bt_postedline')).toHaveCount(0);
  await expect(page.locator('#bt_unpost')).toHaveCount(0);
  await expect(btpCard(page)).toHaveCount(0);
});

test('For BT posted: a refusal shows the server\'s words with no line and no Retry', async ({ page }) => {
  // Jordan is on the fresh post but the Board has nobody on a route here (no moves): the fake's gate refuses "That site is not on your route"
  // (forbidden: no Retry), and nothing is written.
  const w = stormWorld(); w.log = BT_BASE().log;
  await openStorm(page, w, { token: 'tok-jordan' });
  await openBt(page);
  await page.click('#bt_posted');
  await expect(page.locator('#bt_foot')).toContainText('Not saved: That site is not on your route');
  await expect(page.locator('#bt_foot [data-retry]')).toHaveCount(0);
  await expect(page.locator('#bt_postedline')).toHaveCount(0);
  await expect(btpCard(page)).toHaveCount(0);
  expect(w.btposts || []).toHaveLength(0);
});

test('For BT posted: a lost signal shows Not saved with Retry, and the retry writes the row once', async ({ page }) => {
  const net = { down: true }, w = BTP_WORLD();
  const calls = await openStorm(page, w, { token: 'tok-alex', abortIf: (b) => net.down && b.action === 'btPosted' });
  await openRoute(page, 'R1');
  await openBt(page);
  await page.click('#bt_posted');
  await expect(page.locator('#bt_foot')).toContainText('Not saved: no signal');
  await expect(page.locator('#bt_foot [data-retry]')).toBeVisible();
  await expect(page.locator('#bt_postedline')).toHaveCount(0);
  expect(w.btposts || []).toHaveLength(0);
  net.down = false;
  await page.click('#bt_foot [data-retry]');
  await expect(page.locator('#bt_postedline')).toContainText('BT posted · Alex Test · 7:50 AM');
  await expect(page.locator('#bt_foot')).not.toContainText('Not saved');
  expect(btpCalls(calls)).toHaveLength(2);
  expect(w.btposts).toHaveLength(1);
});

test('For BT posted: a server that sends no btposts (boardbulk-1) still opens the panel and copies, with no page error', async ({ page }) => {
  // New phone, old server: getShiftLog has no btposts, no cursor.btposts, no reset.btposts. It is treated as no rows: nothing throws.
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await stubClipboard(page);
  await openStorm(page, BTP_WORLD(), { token: 'tok-alex', fake: { noBtposts: true, version: 'boardbulk-1' } });
  await openRoute(page, 'R1');
  await openBt(page);
  await btCopy(page, 'title').click();
  await expect.poll(() => copiedList(page)).toEqual(['Snow removal - sidewalks']);
  expect((await phoneState(page)).btposts).toEqual([]);
  await expect(btpCard(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('For BT posted: a mark leaves the site\'s times line, walk rows and Arrived buttons exactly as they are', async ({ page, browser }) => {
  // Two worlds that differ only by a BtPosts row from Jordan: the card's HTML, with the [data-btposted] element taken out, is identical.
  // Both hold Arrived at 6:20 AM (a times line), Cleared Main entry and Checked Heated walk (walk rows).
  const build = (marked) => {
    const w = BTP_WORLD();
    w.log.push(logRow(3, 'S1', '*', 'arrived', 'Alex Test', { at: '2026-10-03T06:20:00.000-08:00' }));
    if (marked) w.btposts = [btpRow(1)];
    return w;
  };
  const cardHtml = (p) => p.evaluate(() => { const c = document.querySelector('[data-shiftsite="S1"]').cloneNode(true); c.querySelectorAll('[data-btposted]').forEach((e) => e.remove()); return c.outerHTML; });
  await openStorm(page, build(true), { token: 'tok-alex' });
  await openRoute(page, 'R1');
  await expect(btpCard(page)).toHaveText('BT posted · Jordan Demo · 7:10 AM');
  const withMark = await cardHtml(page);
  const other = await browser.newContext({ timezoneId: 'America/Anchorage', viewport: { width: 390, height: 844 } });
  try {
    const p2 = await other.newPage();
    await openStorm(p2, build(false), { token: 'tok-alex' });
    await openRoute(p2, 'R1');
    await expect(btpCard(p2)).toHaveCount(0);
    const without = await cardHtml(p2);
    expect(withMark).toContain('Cleared');
    expect(withMark).toContain('6:20 AM');
    expect(withMark).toBe(without);
  } finally { await other.close(); }
});

test('For BT posted: a mark also leaves the Site done line, the walk rows, the times line and the Touched count as they are', async ({ page, browser }) => {
  // Matt (admin) sees PAC (S1) in liveWorld with crew curbs on. Alex tapped Site done at PAC: Main entry (Z1) cleared and Heated walk (Z2) checked,
  // both rows in ONE batch (B-phone1abc), last one at 6:45 AM; the two curb zones make ONE curb item (curbs-1), untapped.
  // On paper: the folded Site done line reads "All 2 walks done" (Z1, Z2 are the only non-curb walks; Z3 is no_touch), "Curbs: 1 left", "6:45 AM".
  // The site is Touched (sidewalks and heated done, a curb item left): the summary reads "0 of 4 sites done, 1 touched" (S1 touched; S2, S3, S4 untapped,
  // so none done), "0 problems". The two worlds differ ONLY by a BtPosts row from Jordan. Both must read these literals, and the card (minus the
  // posted element), opened with Show walks, and the live summary text must be identical.
  const build = (marked) => {
    const w = crewCurbsOn(liveWorld(), 'S1'); w.zones.push(...CURBS);
    w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: at('06:30'), batch: 'B-phone1abc' }),
      logRow(2, 'S1', 'Z2', 'checked', 'Alex Test', { at: at('06:45'), batch: 'B-phone1abc' }),
      logRow(3, 'S1', '*', 'arrived', 'Alex Test', { at: at('06:20') })];
    if (marked) w.btposts = [btpRow(1)];
    return w;
  };
  const SUM = '0 of 4 sites done, 1 touched · 0 problems';
  const read = async (p, marked) => {
    await expect(p.locator('#livesum')).toContainText(SUM);
    const sum = await p.locator('#livesum').innerText();
    await openRoute(p, 'R1');
    await expect(p.locator('[data-siteline="S1"] .fold-part')).toHaveText(['All 2 walks done', 'Curbs: 1 left', '6:45 AM']);
    await p.click('[data-showwalks="S1"]');
    await expect(p.locator('[data-walkrow="S1|Z1"]')).toBeVisible();
    if (marked) await expect(btpCard(p)).toHaveText('BT posted · Jordan Demo · 7:10 AM'); else await expect(btpCard(p)).toHaveCount(0);
    const card = await p.evaluate(() => { const c = document.querySelector('[data-shiftsite="S1"]').cloneNode(true); c.querySelectorAll('[data-btposted]').forEach((e) => e.remove()); return c.outerHTML; });
    await p.click('#liveBack');
    await expect(p.locator('#livesum')).toContainText(SUM);
    return { sum, card, back: await p.locator('#livesum').innerText() };
  };
  await openStorm(page, build(true), { token: 'tok-matt' });
  const withMark = await read(page, true);
  const other = await browser.newContext({ timezoneId: 'America/Anchorage', viewport: { width: 390, height: 844 } });
  try {
    const p2 = await other.newPage();
    await openStorm(p2, build(false), { token: 'tok-matt' });
    const without = await read(p2, false);
    expect(withMark.card).toContain('6:20 AM');
    expect(withMark.sum).toBe(without.sum);
    expect(withMark.back).toBe(without.back);
    expect(withMark.card).toBe(without.card);
  } finally { await other.close(); }
});

// R5: a copy tick is keyed by site, storm, pass, row and value, and the tick map is emptied on sign-out.
test('For BT posted: R5 after Clean again a row whose value did not change (Title) is not ticked: the tick belongs to the pass', async ({ page }) => {
  // Alex ticks Title ("Snow removal - sidewalks") in pass 1. Clean again makes pass 2: Title's value is the same text, but the tick was for pass 1, so
  // the row reads Copy, not Copy ✓.
  await stubClipboard(page);
  await openStorm(page, BTP_WORLD(), { token: 'tok-alex' });
  await openRoute(page, 'R1');
  await openBt(page);
  await btCopy(page, 'title').click();
  await expect(btCopy(page, 'title')).toHaveText('Copy ✓');
  await page.click('#dlgClose');
  await openBt(page);
  await expect(btCopy(page, 'title')).toHaveText('Copy ✓');   // same pass: the tick is still there
  await page.click('#dlgClose');
  await page.click('[data-again="S1"]');
  await page.click('#ag_yes');
  await expect(page.locator('[data-passline="S1"]')).toContainText('Pass 2');
  await openBt(page);
  await expect(btRow(page, 'title').locator('.bt-val')).toHaveText('Snow removal - sidewalks');
  await expect(btCopy(page, 'title')).toHaveText('Copy');
  await expect(btCopy(page, 'title')).not.toHaveAttribute('data-copied', '1');
});

test('For BT posted: R5 with no storm open a tick still works (the storm part of the key is empty)', async ({ page }) => {
  await stubClipboard(page);
  const w = BTP_WORLD();
  w.storms.push({ id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: '2026-10-03T07:40:00.000-08:00', by_name: 'Matthew' });
  await openStorm(page, w, { token: 'tok-alex' });
  await openRoute(page, 'R1');
  await openBt(page);
  await btCopy(page, 'title').click();
  await expect(btCopy(page, 'title')).toHaveText('Copy ✓');
  await page.click('#dlgClose');
  await openBt(page);
  await expect(btCopy(page, 'title')).toHaveText('Copy ✓');
});

test('For BT posted: R5 signing out and in again empties the ticks', async ({ page }) => {
  // Matthew ticks Title, signs out, signs in again on the same page (nothing reloads): the window opens with no tick.
  await stubClipboard(page);
  const inv = (p) => (p.action === 'getProfiles' ? { profiles: PROFILES }
    : p.action === 'verifyPin' && p.id === '1' && p.pin === '1111' ? { valid: true, success: true, id: 1, name: 'Matthew', status: 'approved', token: 'tok-matt' } : { valid: false, attemptsLeft: 4 });
  await open(page, { token: 'tok-matt', snow: fakeSnow(BTP_WORLD()), clockAt: STORM_CLOCK, inv });
  await page.click('nav [data-tab="storm"]');
  await openRoute(page, 'R1');
  await openBt(page);
  await btCopy(page, 'title').click();
  await expect(btCopy(page, 'title')).toHaveText('Copy ✓');
  await page.click('#dlgClose');
  await page.click('#signout');
  await expect(page.locator('#signin')).toBeVisible();
  await page.selectOption('#si_who', '1');
  await page.fill('#si_pin', '1111');
  await page.click('#si_go');
  await page.click('nav [data-tab="storm"]');
  await openRoute(page, 'R1');
  await openBt(page);
  await expect(btRow(page, 'title').locator('.bt-val')).toHaveText('Snow removal - sidewalks');
  await expect(btCopy(page, 'title')).toHaveText('Copy');
  await expect(btCopy(page, 'title')).not.toHaveAttribute('data-copied', '1');
});

test('a crew member has For BT (a member of a posted route, not only its lead)', async ({ page }) => {
  // Jordan (C03) is a member of R1 in the fresh post: he has For BT on PAC, the lead's button no longer being the only way in.
  await openStorm(page, stormWorld());
  await expect(page.locator('[data-walkrow="S1|Z1"]')).toBeVisible();
  await expect(page.locator('[data-bt="S1"]')).toHaveCount(1);
});
test('Matt sees For BT on a route he opens', async ({ page }) => {
  await openStorm(page, stormWorld(), { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await expect(page.locator('[data-bt="S1"]')).toBeVisible();
});

test('the site card sends depth, materials, the walk-behind blower and its machine lines only', async ({ page }) => {
  const w = stormWorld();
  const calls = await openStorm(page, w);
  await openCard(page, 'S1');
  // Minutes cannot be typed until the walk-behind blower is ticked. The Bobcat, Snowrator and Sweepster boxes are gone.
  await expect(page.locator('[data-eqmin="blower"]')).toBeDisabled();
  await expect(page.locator('[data-eq="bobcat"], [data-eq="snowrator"], [data-eq="sweepster"]')).toHaveCount(0);
  await page.fill('#vc_depth', '3.5');
  await page.fill('#vc_mat', 'salt, 2 bags');
  await page.check('[data-eq="blower"]');
  await expect(page.locator('[data-eqmin="blower"]')).toBeEnabled();
  await page.fill('[data-eqmin="blower"]', '99');
  // Ticked, typed, then unticked: the minutes are not sent. Ticked again with 30 they are.
  await page.uncheck('[data-eq="blower"]');
  await expect(page.locator('[data-eqmin="blower"]')).toBeDisabled();
  await page.check('[data-eq="blower"]');
  await page.fill('[data-eqmin="blower"]', '30');
  // One Bobcat line: Not sure for the unit, Alex (C01), 45 minutes.
  await page.click('#vc_add_bobcat');
  await page.selectOption('[data-munit]', '__notsure');
  await page.selectOption('[data-mop]', 'C01');
  await page.fill('[data-mmin]', '45');
  await page.click('#vc_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(visitCalls(calls)).toHaveLength(1);
  const body = visitCalls(calls)[0].body;
  // Worked out: 3.5 in; the text as typed; walk-behind blower 30; one Bobcat line, unit blank (Not sure), no attachment (11/28/26), C01, 45.
  expect(body).toMatchObject({ action: 'saveVisit', site_id: 'S1', depth_in: 3.5, materials_used: 'salt, 2 bags', equipment: { blower: 30 },
    machines: [{ type: 'bobcat', unit: '', attachment: '', operator_key: 'C01', minutes: 45 }] });
  expect(Object.keys(body.equipment)).toEqual(['blower']);
  // The server knows who, when and which shift: the phone sends none of it, nor start/finish.
  for (const k of ['by_name', 'by_key', 'by_profile', 'at', 'shift_id', 'storm_id', 'seq', 'start', 'finish']) expect(body).not.toHaveProperty(k);
  expect(w.visits).toHaveLength(1);
  expect((await phoneState(page)).visits.map((r) => r.id)).toEqual(['V-1']);
});

test('blank fields are sent blank, never 0', async ({ page }) => {
  const w = stormWorld();
  const calls = await openStorm(page, w);
  await openCard(page, 'S1');
  // Nothing typed, nothing ticked, no machine line: depth, materials and the blower go as '', machines as [].
  await page.click('#vc_save');
  await expect(page.locator('#dlg')).toBeHidden();
  const first = visitCalls(calls)[0].body;
  expect(first.depth_in).toBe('');
  expect(first.materials_used).toBe('');
  expect(first.equipment).toEqual({ blower: '' });
  expect(first.machines).toEqual([]);
  // A typed zero is a real answer and is sent as 0.
  await openCard(page, 'S1');
  await page.fill('#vc_depth', '0');
  await page.check('[data-eq="blower"]');
  await page.fill('[data-eqmin="blower"]', '0');
  await page.click('#vc_save');
  await expect(page.locator('#dlg')).toBeHidden();
  const second = visitCalls(calls)[1].body;
  expect(second.depth_in).toBe(0);
  expect(second.equipment).toEqual({ blower: 0 });
  expect(second.materials_used).toBe('');
});

test('a ticked walk-behind blower needs minutes before it saves', async ({ page }) => {
  // Ticking says "this machine was used"; saved blank, the tick would be lost on reopening.
  const w = stormWorld();
  const calls = await openStorm(page, w);
  await openCard(page, 'S1');
  await page.check('[data-eq="blower"]');
  await page.click('#vc_save');
  await expect(page.locator('#vc_err')).toBeVisible();
  await expect(page.locator('#vc_err')).toHaveText('Add minutes for Walk-behind blower, or untick it');
  await expect(page.locator('#dlg')).toBeVisible();
  expect(visitCalls(calls)).toHaveLength(0);
  expect(w.visits || []).toHaveLength(0);
  // Minutes filled in: Save sends them.
  await page.fill('[data-eqmin="blower"]', '30');
  await page.click('#vc_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(visitCalls(calls)).toHaveLength(1);
  expect(visitCalls(calls)[0].body.equipment).toEqual({ blower: 30 });
});

test('materials needed is printed beside materials used', async ({ page }) => {
  const w = stormWorld();
  w.sites = w.sites.map((s) => (s.id === 'S1' ? { ...s, materials_needed: '4-5 bags <b>IceMelt</b>' } : s));
  await openStorm(page, w);
  await openCard(page, 'S1');
  // Same row as the input, shown as text (the markup is not run).
  await expect(page.locator('.vc-matrow #vc_mat')).toHaveCount(1);
  await expect(page.locator('.vc-matrow #vc_needed')).toHaveText('Needed: 4-5 bags <b>IceMelt</b>');
  await expect(page.locator('#vc_needed b')).toHaveCount(0);
  // The typed box starts empty: the needed list is a hint, not an answer.
  await expect(page.locator('#vc_mat')).toHaveValue('');
  await page.click('#dlgClose');
  // A site with none listed prints no "Needed".
  await page.click('#otherRoutes');
  await openCard(page, 'S2');
  await expect(page.locator('#vc_needed')).toHaveCount(0);
});

test('start and finish come from the first and last tap, not typed', async ({ page }) => {
  // Seeded taps at S1 this shift: 6:30 AM (L-1) and 7:10 AM (L-2). Not counted: a tap at
  // S1 on another shift (L-3, 1:00 AM 10/1). S2 has none.
  // The fake stamps Jordan's own tap at 7:50:18 AM: finish moves to 7:50 AM, start stays 6:30 AM.
  const w = stormWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: '2026-10-03T06:30:00.000-08:00' }),
    logRow(2, 'S1', 'Z2', 'checked', 'Alex Test', { at: '2026-10-03T07:10:00.000-08:00' }),
    logRow(3, 'S1', 'Z1', 'treated', 'Alex Test', { storm_id: 'ST-0', shift_id: 'day-2026-10-01', at: '2026-10-01T01:00:00.000-08:00' })];
  const calls = await openStorm(page, w);
  await openCard(page, 'S1');
  await expect(page.locator('#vc_start')).toHaveText('6:30 AM');
  await expect(page.locator('#vc_finish')).toHaveText('7:10 AM');
  // Read-only: not form fields.
  expect(await page.locator('#vc_start, #vc_finish').evaluateAll((els) => els.map((e) => e.tagName))).not.toContain('INPUT');
  await page.click('#dlgClose');
  await walkBtn(page, 'S1|Z1', 'treated').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Treated · Jordan Demo · 7:50 AM');
  await openCard(page, 'S1');
  await expect(page.locator('#vc_start')).toHaveText('6:30 AM');
  await expect(page.locator('#vc_finish')).toHaveText('7:50 AM');
  await page.click('#vc_save');
  await expect(page.locator('#dlg')).toBeHidden();
  for (const k of ['start', 'finish']) expect(visitCalls(calls)[0].body).not.toHaveProperty(k);
  // A site nobody has tapped yet shows a dash, not a time.
  await page.click('#otherRoutes');
  await openCard(page, 'S2');
  await expect(page.locator('#vc_start')).toHaveText('—');
  await expect(page.locator('#vc_finish')).toHaveText('—');
});

test('reopening the card shows your own last save, not someone else\'s', async ({ page }) => {
  // S1, this shift (night-2026-10-02). Jordan (C03) saved V-1; Alex (C01) saved V-2
  // and then V-5, so the newest card on the site is Alex's, and Jordan must still see V-1.
  // Not Jordan's: V-3 (S1 on an earlier shift) and V-4 (another site).
  const w = stormWorld();
  w.visits = [
    visitRow(1, 'S1', 'C03', 'Jordan Demo', { depth_in: 2, materials_used: 'salt', equipment: { blower: 20, snowrator: '', bobcat: '', sweepster: 0 } }),
    visitRow(2, 'S1', 'C01', 'Alex Test', { depth_in: 9, materials_used: 'sand', equipment: { blower: '', snowrator: '', bobcat: 45, sweepster: '' } }),
    visitRow(3, 'S1', 'C03', 'Jordan Demo', { storm_id: 'ST-0', shift_id: 'day-2026-10-01', depth_in: 7, materials_used: 'old shift' }),
    visitRow(4, 'S2', 'C03', 'Jordan Demo', { depth_in: 5, materials_used: 'other site' }),
    visitRow(5, 'S1', 'C01', 'Alex Test', { depth_in: 11, materials_used: 'alex again' })];
  const calls = await openStorm(page, w);
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await openCard(page, 'S1');
  await expect(page.locator('#vc_depth')).toHaveValue('2');
  await expect(page.locator('#vc_mat')).toHaveValue('salt');
  await expect(page.locator('[data-eq="blower"]')).toBeChecked();
  await expect(page.locator('[data-eqmin="blower"]')).toHaveValue('20');
  // Jordan's shell-78 Sweepster 0 (a saved 0 is a real answer) shows read-only, as saved before machine lines; no box to type in.
  await expect(page.locator('.vc-oldeq[data-oldeq="sweepster"]')).toContainText('Sweepster 0 min, saved before machine lines');
  await expect(page.locator('[data-eq="sweepster"], [data-eqmin="sweepster"]')).toHaveCount(0);
  await expect(page.locator('.vc-oldeq[data-oldeq="bobcat"]')).toHaveCount(0); // Alex's 45 is not Jordan's
  // Change the depth and save: that re-save is Jordan's newest card (V-6).
  await page.fill('#vc_depth', '4');
  await page.click('#vc_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(visitCalls(calls)[0].body).toMatchObject({ depth_in: 4, materials_used: 'salt', machines: [] });
  // Exactly Jordan's own two keys: an old key from Alex's card (his bobcat 45) must never leak into the re-save.
  expect(visitCalls(calls)[0].body.equipment).toEqual({ blower: 20, sweepster: 0 });
  expect(w.visits).toHaveLength(6);
  expect(w.visits[5]).toMatchObject({ by_key: 'C03', depth_in: 4 });
  await openCard(page, 'S1');
  await expect(page.locator('#vc_depth')).toHaveValue('4');
  await expect(page.locator('#vc_mat')).toHaveValue('salt');
});

test('Matt\'s card starts blank when only crew have saved one', async ({ page }) => {
  const w = stormWorld();
  w.visits = [visitRow(1, 'S1', 'C03', 'Jordan Demo', { depth_in: 2, materials_used: 'salt', equipment: { blower: 20, snowrator: '', bobcat: '', sweepster: '' } })];
  const calls = await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await openRoute(page, 'R1'); // Matt lands on the live view; the card is on the route's page
  await openCard(page, 'S1');
  await expect(page.locator('#vc_depth')).toHaveValue('');
  await expect(page.locator('#vc_mat')).toHaveValue('');
  await expect(page.locator('[data-eq="blower"]')).not.toBeChecked();
  await page.fill('#vc_depth', '1');
  await page.click('#vc_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(w.visits[1]).toMatchObject({ by_key: 'admin', depth_in: 1 });
  await openCard(page, 'S1');
  await expect(page.locator('#vc_depth')).toHaveValue('1'); // his own now
  expect(visitCalls(calls)).toHaveLength(1);
});

test('a card refused for no open storm says so and stays open; a double tap on Save sends one', async ({ page }) => {
  const w = stormWorld();
  const calls = await openStorm(page, w, { delay: { saveVisit: 600 } });
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await openCard(page, 'S1');
  await page.fill('#vc_depth', '2');
  await page.evaluate(() => { const b = document.querySelector('#vc_save'); b.click(); b.click(); });
  await expect(page.locator('#dlg')).toBeHidden();
  expect(visitCalls(calls)).toHaveLength(1);
  expect(w.visits).toHaveLength(1);
  // Matt ends the storm while the card is open: the refusal shows on the card and nothing is saved.
  await openCard(page, 'S1');
  w.storms.push({ id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: '2026-10-03T07:40:00.000-08:00', by_name: 'Matthew' });
  await page.click('#vc_save');
  await expect(page.locator('#vc_err')).toHaveText('No storm is open');
  await expect(page.locator('#dlg')).toBeVisible();
  expect(w.visits).toHaveLength(1);
  await expect(page.locator('#vc_save')).toBeEnabled(); // can try again once the busy lock is released
});

// ---------------- the Storm tab: the live view and storm controls (Matt and leads) ----------------
// Matt and the leads land on the live view: Problems in red on top, then every
// route with how far along it is. Tapping a route opens it as the crew see it.
// Crew never get the live view or the controls (the server refuses them too).
const stormCalls = (calls) => calls.filter((c) => c.body.action === 'stormAction');
const at = (hhmm) => '2026-10-03T' + hhmm + ':00.000-08:00';
const ctl = (page, kind) => page.locator('[data-storm="' + kind + '"]');

test('problems show first, in red, with the note and who', async ({ page }) => {
  // Newest row per walk in storm ST-1, worked by hand:
  //   S1|Z1    L1 problem (Alex, 6:30, "ice under the mat")           -> a problem
  //   S1|Z2    L2 problem (Alex, 6:35), then L3 checked (Jordan, 6:40) -> checked: NOT a problem
  //   S2|whole L4 problem (Jordan, 6:50, "drain blocked")             -> a problem
  // Newest first by seq: L4 (TUDOR-TRANSIT, Whole site) then L1 (PAC, Main entry).
  const w = stormWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'problem', 'Alex Test', { note: 'ice under the mat', at: at('06:30') }),
    logRow(2, 'S1', 'Z2', 'problem', 'Alex Test', { note: 'heat cable dead', at: at('06:35') }),
    logRow(3, 'S1', 'Z2', 'checked', 'Jordan Demo', { by_key: 'C03', at: at('06:40') }),
    logRow(4, 'S2', 'whole', 'problem', 'Jordan Demo', { note: 'drain blocked', by_key: 'C03', at: at('06:50') })];
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('#problems')).toBeVisible();
  expect(await page.locator('[data-problem]').evaluateAll((els) => els.map((e) => e.dataset.problem))).toEqual(['S2|whole', 'S1|Z1']);
  const first = page.locator('[data-problem="S2|whole"]'), second = page.locator('[data-problem="S1|Z1"]');
  for (const t of ['TUDOR-TRANSIT', 'Whole site', 'drain blocked', 'Jordan Demo', '6:50 AM']) await expect(first).toContainText(t);
  for (const t of ['PAC', 'Main entry', 'ice under the mat', 'Alex Test', '6:30 AM']) await expect(second).toContainText(t);
  await expect(page.locator('#problems')).not.toContainText('heat cable dead'); // a problem since marked Checked is not one
  // Red (--warn, #b3261e in the light theme), and above every route.
  expect(await page.locator('#problems h2').evaluate((e) => getComputedStyle(e).color)).toBe('rgb(179, 38, 30)');
  const problemsY = (await page.locator('#problems').boundingBox()).y, routeY = (await page.locator('[data-liveroute]').first().boundingBox()).y;
  expect(problemsY).toBeLessThan(routeY);
});

// Routes N1 (PAC, EXTRA), N10 (NEWSITE), N2 (TUDOR-TRANSIT), stored in that order.
const liveWorld = () => {
  const w = stormWorld();
  w.sites = [...w.sites, { id: 'S3', name: 'EXTRA', rev: 1 }, { id: 'S4', name: 'NEWSITE', rev: 1 }];
  w.routes = [{ id: 'R1', name: 'N1', rev: 1, site_ids: ['S1', 'S3'] }, { id: 'R3', name: 'N10', rev: 1, site_ids: ['S4'] }, { id: 'R2', name: 'N2', rev: 1, site_ids: ['S2'] }];
  return w;
};

// Matt, 10/3/26: with no current Post, his live view shows who the Board has on
// each route, marked as not posted. Leads never get the Board, so they keep
// seeing "Not posted" until he posts.
const boardMoves = () => [
  { id: 'M1', at: '2026-10-02T17:00:00.000-08:00', worker: 'C01', to_route: 'R1', role: 'lead' },
  { id: 'M2', at: '2026-10-02T17:01:00.000-08:00', worker: 'C03', to_route: 'R1', role: 'member' },
];
test('with no current post, Matt sees the Board on each route, marked not posted', async ({ page }) => {
  // No post at all. The Board: Alex leads N1, Jordan on N1; N2 and N10 empty.
  const w = liveWorld(); w.posts = []; w.moves = boardMoves();
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('[data-liveroute="R1"] .live-who')).toBeVisible();
  await expect(page.locator('[data-liveroute="R1"] .live-who')).toHaveText('Board, not posted yet: Alex Test (lead), Jordan Demo');
  await expect(page.locator('[data-liveroute="R2"] .live-who')).toHaveText('Not posted'); // nobody on the Board either
});
test('a stale post gives way to the Board; a current post wins over it', async ({ page }) => {
  // The post is for night-2026-09-30: stale at the storm clock. The Board moved Jordan to N2 since.
  const w = liveWorld(); w.posts = [{ ...POST, shift: 'night-2026-09-30' }];
  w.moves = [...boardMoves(), { id: 'M3', at: '2026-10-02T18:00:00.000-08:00', worker: 'C03', to_route: 'R2', role: 'member' }];
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('[data-liveroute="R1"] .live-who')).toHaveText('Board, not posted yet: Alex Test (lead)');
  await expect(page.locator('[data-liveroute="R2"] .live-who')).toHaveText('Board, not posted yet: Jordan Demo');
});
test('a current post is shown even when the Board has changed since', async ({ page }) => {
  // stormWorld's post is for the current shift (Alex leads N1, Jordan on N1). The Board says Jordan moved to N2.
  const w = liveWorld();
  w.moves = [...boardMoves(), { id: 'M3', at: '2026-10-02T18:00:00.000-08:00', worker: 'C03', to_route: 'R2', role: 'member' }];
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('[data-liveroute="R1"] .live-who')).toHaveText('Alex Test (lead), Jordan Demo');
});
// Part A (Matt, 10/4/26, Q5): the live view and storm controls come from LEADING a route on
// tonight's posted Board, not the roster flag. With no post yet, a roster lead gets the crew
// view: the walk buttons (the server's live Board decides), no live view, no controls.
test('a roster lead with no current post gets the crew view, never the Board', async ({ page }) => {
  const w = liveWorld(); w.posts = []; w.moves = boardMoves();
  await openStorm(page, w, { token: 'tok-alex' });
  await expect(page.locator('#stormhead')).toBeVisible();
  await expect(page.locator('[data-liveroute]')).toHaveCount(0);
  await expect(page.locator('#stormctl')).toHaveCount(0);
});

test('a route shows how many sites are done', async ({ page }) => {
  // N1 = PAC (Z1 sidewalk cleared 6:30, Z2 heated checked 6:40: both walks done -> done) + EXTRA (no zones,
  // its one Whole-site walk untapped -> not done): 1 of 2. Last tap 6:40.
  // N2 = TUDOR-TRANSIT untapped: 0 of 1, no taps yet. N10 = NEWSITE untapped: 0 of 1.
  // Numeric order is N1, N2, N10 (not N1, N10, N2). The post names Alex (lead) and Jordan on N1.
  const w = liveWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: at('06:30') }), logRow(2, 'S1', 'Z2', 'checked', 'Jordan Demo', { by_key: 'C03', at: at('06:40') })];
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('[data-liveroute="R1"]')).toBeVisible();
  expect(await page.locator('[data-liveroute]').evaluateAll((els) => els.map((e) => e.dataset.liveroute))).toEqual(['R1', 'R2', 'R3']);
  await expect(page.locator('[data-liveroute="R1"] .live-count')).toHaveText('1 of 2 sites done');
  await expect(page.locator('[data-liveroute="R1"] progress')).toHaveAttribute('value', '1');
  await expect(page.locator('[data-liveroute="R1"] progress')).toHaveAttribute('max', '2');
  await expect(page.locator('[data-liveroute="R1"] .live-who')).toHaveText('Alex Test (lead), Jordan Demo');
  await expect(page.locator('[data-liveroute="R1"] .live-last')).toHaveText('Last tap 6:40 AM');
  await expect(page.locator('[data-liveroute="R2"] .live-count')).toHaveText('0 of 1 sites done');
  await expect(page.locator('[data-liveroute="R2"] progress')).toHaveAttribute('value', '0');
  await expect(page.locator('[data-liveroute="R2"] .live-last')).toHaveText('No taps yet');
  await expect(page.locator('[data-liveroute="R2"] .live-who')).toHaveText('Alex Test (lead)');
  await expect(page.locator('[data-liveroute="R3"] .live-count')).toHaveText('0 of 1 sites done');
  await expect(page.locator('[data-liveroute="R3"] .live-who')).toHaveText('Not posted'); // N10 is not on the post
  // Site totals under each site: Jordan's and Alex's cards at PAC, shift night-2026-10-02 (the fake's shift).
  w.visits = [visitRow(1, 'S1', 'C03', 'Jordan Demo', { depth_in: 3.5, materials_used: 'salt', equipment: { blower: 30, snowrator: '', bobcat: '', sweepster: '' } }),
    visitRow(2, 'S1', 'C01', 'Alex Test', { depth_in: 2, materials_used: 'sand', equipment: { blower: 15, snowrator: '', bobcat: 45, sweepster: '' } })];
  await pollNow(page);
  // Worked out: blower 30 + 15 = 45, bobcat 45, nothing logged for the others; depth per person.
  const totals = page.locator('[data-livesite="S1"] .live-totals');
  await expect(totals).toContainText('Walk-behind blower 45 min');
  await expect(totals).toContainText('Bobcat 45 min');
  await expect(totals).not.toContainText('Snowrator');
  await expect(totals).toContainText('Jordan Demo 3.5 in');
  await expect(totals).toContainText('Alex Test 2 in');
  await expect(page.locator('[data-livesite="S3"] .live-totals')).toHaveCount(0);
});

test('an off-route tap is marked in the live view', async ({ page }) => {
  const w = stormWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: at('06:30') }),
    logRow(2, 'S2', 'whole', 'cleared', 'Jordan Demo', { by_key: 'C03', off_route: true, at: at('06:50') })];
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('[data-livesite="S2"] .offroute')).toBeVisible();
  await expect(page.locator('[data-livesite="S2"] .offroute')).toContainText('off-route');
  await expect(page.locator('[data-livesite="S2"]')).toContainText('Jordan Demo');
  await expect(page.locator('[data-livesite="S1"] .offroute')).toHaveCount(0); // Alex's tap was on his route
});

test('crew see no storm controls and no live view', async ({ page }) => {
  const w = stormWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'problem', 'Alex Test', { note: 'ice under the mat', at: at('06:30') })];
  await openStorm(page, w); // Jordan
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await expect(walkBtn(page, 'S1|Z1', 'cleared')).toBeVisible(); // the crew view is there
  await expect(page.locator('#stormctl')).toBeHidden();
  await expect(page.locator('#problems')).toBeHidden();
  await expect(page.locator('#liveBack')).toBeHidden();
  await expect(page.locator('[data-storm]')).toHaveCount(0);
  await expect(page.locator('[data-liveroute]')).toHaveCount(0);
  await expect(page.locator('[data-openroute]')).toHaveCount(0);
  // Matt ends the storm: still no Start / Reopen for crew.
  w.storms.push({ id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: at('07:40'), by_name: 'Matthew' });
  await pollNow(page);
  await expect(page.locator('#stormhead')).toHaveText('No storm open');
  await expect(page.locator('#stormctl')).toBeHidden();
  await expect(page.locator('[data-storm]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^(Start|End|Reopen) storm$/ })).toHaveCount(0);
});

test('a Dispatcher card can start a storm; End asks first', async ({ page }) => {
  const w = stormWorld(); w.storms = [];
  w.crew = w.crew.map((c) => (c.id === 'C01' ? { ...c, dispatch: true } : c)); // Alex: posted lead and the dispatcher
  const calls = await openStorm(page, w, { token: 'tok-alex' });
  await expect(page.locator('#stormhead')).toHaveText('No storm open');
  // No storm yet: only Start. (Reopen needs a storm to reopen; the rest need one open.)
  await expect(ctl(page, 'start')).toHaveText('Start storm');
  for (const k of ['reopen', 'end', 'snowing', 'stopped', 'night_on']) await expect(ctl(page, k)).toHaveCount(0);
  // Start asks first; Cancel sends nothing.
  await ctl(page, 'start').click();
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#dlgIn')).toContainText('Are you sure?');
  expect(stormCalls(calls)).toHaveLength(0);
  await page.click('#dlgClose');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(stormCalls(calls)).toHaveLength(0);
  await ctl(page, 'start').click();
  await page.click('#sc_yes');
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  expect(stormCalls(calls)).toHaveLength(1);
  expect(stormCalls(calls)[0].body).toMatchObject({ action: 'stormAction', kind: 'start' });
  for (const k of ['by_name', 'by_key', 'by_profile', 'at', 'storm_id', 'seq']) expect(stormCalls(calls)[0].body).not.toHaveProperty(k);
  expect(w.storms.map((r) => [r.kind, r.by_name])).toEqual([['start', 'Alex Test']]); // who comes from the token
  // Open: End, the Snowing|Stopped switch and Night shift on; no Start, no Reopen.
  for (const k of ['end', 'snowing', 'stopped', 'night_on']) await expect(ctl(page, k)).toBeVisible();
  for (const k of ['start', 'reopen']) await expect(ctl(page, k)).toHaveCount(0);
  await expect(ctl(page, 'stopped')).toHaveAttribute('aria-pressed', 'true');
  // End asks first.
  await ctl(page, 'end').click();
  await expect(page.locator('#dlgIn')).toContainText('Are you sure?');
  expect(stormCalls(calls)).toHaveLength(1);
  await page.click('#sc_yes');
  await expect(page.locator('#stormhead')).toHaveText('No storm open');
  expect(stormCalls(calls)).toHaveLength(2);
  expect(stormCalls(calls)[1].body).toMatchObject({ kind: 'end' });
  // Ended: Start and Reopen are on offer, End is gone.
  await expect(ctl(page, 'start')).toBeVisible();
  await expect(ctl(page, 'reopen')).toBeVisible();
  await expect(ctl(page, 'end')).toHaveCount(0);
  // Reopen and the switch do not ask.
  await ctl(page, 'reopen').click();
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await expect(page.locator('#dlg')).toBeHidden();
  await ctl(page, 'snowing').click();
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snowing');
  await expect(ctl(page, 'snowing')).toHaveAttribute('aria-pressed', 'true');
  expect(w.storms.map((r) => r.kind)).toEqual(['start', 'end', 'reopen', 'snowing']);
  expect(stormCalls(calls).map((c) => c.body.kind)).toEqual(['start', 'end', 'reopen', 'snowing']);
});

test('a refused storm control says why and the phone catches up', async ({ page }) => {
  // Another lead started a storm a moment ago: this phone has not heard yet. The
  // fake's reasons are the backend's ("End the storm first").
  const w = stormWorld(); w.storms = [];
  const calls = await openStorm(page, w, { token: 'tok-matt' });
  await expect(ctl(page, 'start')).toBeVisible();
  w.storms.push(START_ROW);
  await ctl(page, 'start').click();
  await page.click('#sc_yes');
  await expect(page.locator('#stormerr')).toHaveText('Not saved: End the storm first');
  expect(w.storms).toHaveLength(1); // nothing was written
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped'); // caught up
  expect(stormCalls(calls)).toHaveLength(1);
});

test('a double tap on a storm control sends one', async ({ page }) => {
  const w = stormWorld();
  const calls = await openStorm(page, w, { token: 'tok-matt', delay: { stormAction: 600 } });
  await expect(ctl(page, 'snowing')).toBeVisible();
  await page.evaluate(() => { const b = document.querySelector('[data-storm="snowing"]'); b.click(); b.click(); });
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snowing');
  expect(stormCalls(calls)).toHaveLength(1);
  expect(w.storms.filter((r) => r.kind === 'snowing')).toHaveLength(1);
});

test('night shift on is sent and shown', async ({ page }) => {
  // 7 PM on 10/3, no night_on yet: the day shift carries on (day-2026-10-03). The fake stamps the
  // night_on row 7 PM; at or after 9 AM the same date and already happened -> night-2026-10-03.
  const w = stormWorld(); w.clock = at('19:00');
  const calls = await openStorm(page, w, { token: 'tok-matt', clockAt: at('19:00') });
  await expect(page.locator('#shiftnow')).toHaveText('Day shift');
  await expect(ctl(page, 'night_on')).toHaveText('Night shift on');
  await expect(ctl(page, 'night_on')).toHaveAttribute('aria-pressed', 'false');
  await ctl(page, 'night_on').click();
  await expect(page.locator('#shiftnow')).toHaveText('Night shift');
  expect(stormCalls(calls)).toHaveLength(1);
  expect(stormCalls(calls)[0].body).toMatchObject({ action: 'stormAction', kind: 'night_on' });
  expect(w.storms.at(-1)).toMatchObject({ kind: 'night_on', by_name: 'Matthew', at: at('19:00') });
  await expect(ctl(page, 'night_on')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped'); // the weather is untouched
});

test('treated while snowing shows the yellow warning and still saves', async ({ page }) => {
  const w = stormWorld();
  w.storms.push({ id: 'ST-2', seq: 2, kind: 'snowing', storm_id: 'ST-1', at: at('06:10'), by_name: 'Matthew' });
  const calls = await openStorm(page, w, { delay: { tapZone: 500 } });
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snowing');
  const warn = page.locator('[data-warn="S1|Z1"]');
  await expect(warn).toBeHidden();
  await walkBtn(page, 'S1|Z1', 'treated').click();
  // The warning shows at once, while the tap is still on its way: the tap is not blocked.
  await expect(warn).toBeVisible();
  await expect(walkRow(page, 'S1|Z1')).toHaveAttribute('aria-busy', 'true');
  await expect(walkRow(page, 'S1|Z1')).toContainText('Treated · Jordan Demo · 7:50 AM');
  await expect(warn).toHaveText("It's still snowing: treated anyway");
  expect(tapCalls(calls)).toHaveLength(1);
  expect(tapCalls(calls)[0].body).toMatchObject({ site_id: 'S1', zone_id: 'Z1', state: 'treated' });
  expect(w.log).toHaveLength(1);
  expect(w.log[0]).toMatchObject({ state: 'treated', snowing_warned: true }); // saved, and flagged by the server
  // It stays after a poll (it comes from the saved row), and goes when the walk's newest row is not a Treated.
  await pollNow(page);
  await expect(warn).toBeVisible();
  await walkBtn(page, 'S1|Z1', 'cleared').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared · Jordan Demo');
  await expect(warn).toBeHidden(); // Cleared while snowing is fine
  expect(w.log[1]).toMatchObject({ state: 'cleared', snowing_warned: false });
  // Another walk shows no warning of its own.
  await expect(page.locator('[data-warn="S1|Z2"]')).toBeHidden();
});

// Matt, 10/1/26: Back closed the whole app mid-job. A route opened from the live
// view is one more step on the Back stack, so Back returns to the live view.
const backSteps = (page) => page.evaluate(() => (history.state && history.state.snow) || []);
const problemWorld = () => {
  const w = stormWorld();
  w.log = [logRow(1, 'S2', 'whole', 'problem', 'Jordan Demo', { note: 'drain blocked', by_key: 'C03', at: at('06:50') })];
  return w;
};

test('Back on a route opened from the live view returns to the live view', async ({ page }) => {
  await openStorm(page, problemWorld(), { token: 'tok-matt' });
  await expect(page.locator('#problems')).toBeVisible();
  await openRoute(page, 'R2');
  await expect(page.locator('#problems')).toBeHidden(); // the route's own page
  await expect.poll(() => backSteps(page)).toEqual(['route']);
  await page.goBack(); // the phone's Back
  await expect(page.locator('#liveBack')).toBeHidden();
  await expect(page.locator('#problems')).toBeVisible();
  await expect(page.locator('#stormctl')).toBeVisible();
  await expect(page.locator('[data-liveroute]')).toHaveCount(2);
  expect(page.url()).toContain('index.html'); // still in the app, not gone back past it
  expect(await backSteps(page)).toEqual([]);
});

test('the in-app ‹ Live view and the phone Back agree', async ({ page }) => {
  await openStorm(page, problemWorld(), { token: 'tok-matt' });
  await openRoute(page, 'R2');
  await page.click('#liveBack');
  await expect(page.locator('#problems')).toBeVisible();
  // Nothing left to undo: the in-app button takes its Back step with it.
  await expect.poll(() => backSteps(page)).toEqual([]);
  // Open again: one Back returns to the live view (a stale step would eat the first Back).
  await openRoute(page, 'R2');
  await page.goBack();
  await expect(page.locator('#problems')).toBeVisible();
  await expect(page.locator('#liveBack')).toBeHidden();
  expect(page.url()).toContain('index.html');
});

test('Back with a site card open closes the card, then the next Back leaves the route', async ({ page }) => {
  await openStorm(page, stormWorld(), { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await openCard(page, 'S1');
  await expect.poll(() => backSteps(page)).toEqual(['route', 'dlg']);
  await page.goBack();
  await expect(page.locator('#dlg')).toBeHidden();
  await expect(page.locator('#liveBack')).toBeVisible(); // still on the route
  await page.goBack();
  await expect(page.locator('#liveBack')).toBeHidden();
  await expect(page.locator('[data-liveroute]')).toHaveCount(2);
});

test('a route left open on the Storm tab is not still open when you come back', async ({ page }) => {
  await openStorm(page, problemWorld(), { token: 'tok-matt' });
  await openRoute(page, 'R2');
  await page.click('nav [data-tab="board"]');
  await expect.poll(() => backSteps(page)).toEqual([]); // the route's step went with it
  await page.click('nav [data-tab="storm"]');
  await expect(page.locator('#liveBack')).toBeHidden();
  await expect(page.locator('#problems')).toBeVisible();
  await expect(page.locator('[data-liveroute]')).toHaveCount(2);
});

test('treated while stopped shows no warning', async ({ page }) => {
  const w = stormWorld();
  await openStorm(page, w);
  await walkBtn(page, 'S1|Z1', 'treated').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Treated · Jordan Demo');
  await expect(page.locator('[data-warn]')).toHaveCount(0);
  expect(w.log[0].snowing_warned).toBe(false);
});

// ---------------- the Storm tab: forecast hint and walk marks on the map ----------------
// The hint is the National Weather Service's, and only a hint: the Snowing/Stopped
// switch is what counts. A made-up point: -149.5149, 61.3351 (lng, lat as the map
// saves it) goes out as /points/61.34,-149.51, rounded to two decimals (~1 km).
// Clock 7:30 AM Alaska. The fixture's hours start at 7 AM (the current hour):
// Light Snow, Snow, Snow Showers, then Mostly Cloudy. The run of snow ends at the
// 10 AM period: "Snow until 10 AM".
const NWS_POINT = [-149.5149, 61.3351];
const NWS_POINTS = 'https://api.weather.gov/points/61.34,-149.51';
const NWS_HOURLY = 'https://api.weather.gov/gridpoints/ZZZ/1,1/forecast/hourly';
const NWS_GRID = 'https://api.weather.gov/gridpoints/ZZZ/1,1';
const NWS_PERIODS = ['Light Snow', 'Snow', 'Snow Showers', ...Array(9).fill('Mostly Cloudy')].map((t, i) => ({
  startTime: '2026-10-03T' + String(7 + i).padStart(2, '0') + ':00:00-08:00', shortForecast: t }));
async function nws(page, o = {}) {
  const seen = [];
  const cors = { 'access-control-allow-origin': '*' };
  const pointsUrl = o.points || NWS_POINTS; // the one point the NWS answers; any other is a 404
  await page.route((u) => u.hostname === 'api.weather.gov', (route) => {
    const u = route.request().url();
    seen.push(u);
    if (o.fail) return route.abort();
    if (u === pointsUrl) return route.fulfill({ contentType: 'application/geo+json', headers: cors, body: JSON.stringify({ properties: { forecastHourly: NWS_HOURLY, forecastGridData: NWS_GRID } }) });
    if (u === NWS_GRID) return route.fulfill({ contentType: 'application/geo+json', headers: cors, body: JSON.stringify({ properties: { snowfallAmount: { uom: 'wmoUnit:mm', values: o.grid || [] } } }) });
    if (u === NWS_HOURLY) return route.fulfill({ contentType: 'application/geo+json', headers: cors, body: JSON.stringify({ properties: { periods: NWS_PERIODS } }) });
    return route.fulfill({ status: 404, headers: cors, body: '{}' });
  });
  return seen;
}
// Curbs for the crew (11/13/26): a site's curb lines reach the crew only when its box is ticked. The curb tests below tick it.
const crewCurbsOn = (w, ...ids) => { w.sites = w.sites.map((s) => (ids.includes(s.id) ? { ...s, crew_curbs: true } : s)); return w; };
const withView = (w, id, center) => { w.sites = w.sites.map((s) => (s.id === id ? { ...s, map: { center, zoom: 18 } } : s)); return w; };

test('the forecast shows as a hint', async ({ page }) => {
  const seen = await nws(page);
  const calls = await openStorm(page, withView(stormWorld(), 'S1', NWS_POINT));
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await expect(page.locator('#stormhint')).toHaveText('Snow until 10 AM');
  await expect(page.locator('#stormhead + #stormhint')).toHaveCount(1); // right under the header, once
  expect(seen).toEqual([NWS_POINTS, NWS_HOURLY]);                       // the rounded point, never the saved one
  // Not on every poll: three more polls, and the tab left and re-entered inside 15 minutes.
  for (let i = 1; i <= 3; i++) { // one at a time: a poll already running swallows the next
    const before = shiftCalls(calls).length;
    await pollNow(page);
    await expect.poll(() => shiftCalls(calls).length).toBe(before + 1);
    await page.waitForTimeout(300); // let the reply land
  }
  await page.click('nav [data-tab="tonight"]');
  await page.click('nav [data-tab="storm"]');
  await expect(page.locator('#stormhint')).toHaveText('Snow until 10 AM');
  expect(seen).toHaveLength(2);
  // Once 15 minutes have gone by the next redraw asks again.
  await page.clock.fastForward('16:00');
  await expect.poll(() => seen.length).toBe(4);
  await expect(page.locator('#stormhint')).toHaveText('Snow until 10 AM');
});

test("the hint comes from the first site with a point (Matt's live view)", async ({ page }) => {
  // PAC (S1, N1) has no saved view and its zones have no outline: no point. TUDOR-TRANSIT
  // (S2, N2) has one: the live view's hint is from it.
  const seen = await nws(page);
  await openStorm(page, withView(stormWorld(), 'S2', NWS_POINT), { token: 'tok-matt' });
  await expect(page.locator('#stormhint')).toHaveText('Snow until 10 AM');
  expect(seen).toEqual([NWS_POINTS, NWS_HOURLY]);
  await expect(page.locator('#stormhead + #stormhint')).toHaveCount(1);
});

test('a crew member with no mapped site on their route gets no hint and no request', async ({ page }) => {
  const seen = await nws(page);
  await openStorm(page, withView(stormWorld(), 'S2', NWS_POINT)); // Jordan's route is N1 (S1): no point
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await expect(page.locator('#stormhint')).toHaveCount(0);
  expect(seen).toEqual([]);
});

test('a forecast failure shows no hint and taps still work', async ({ page }) => {
  const seen = await nws(page, { fail: true });
  const calls = await openStorm(page, withView(stormWorld(), 'S1', NWS_POINT));
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await expect.poll(() => seen.length).toBeGreaterThanOrEqual(1); // it did try
  await expect(page.locator('#stormhint')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('Snow until');
  await walkBtn(page, 'S1|Z1', 'cleared').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared · Jordan Demo · 7:50 AM');
  expect(tapCalls(calls)).toHaveLength(1);
  await pollNow(page);
  await expect(page.locator('#stormhint')).toHaveCount(0);
  expect(seen).toHaveLength(1); // no hammering a failing service
});

// ---------------- Outlines on demand (Matt, 10/9/26): the slim sign-in ----------------
// Sign-in used to carry every zone's outline (225 KB of 341 KB). The phone now sends `slim: true`
// on both bootstrap calls and on the Storm tab's zone refresh, and the server answers with zones
// that have no `ring` plus one [lng, lat] per site (`points`). The forecast point is then the saved
// view, else the server's point, else a ring. A backend that has never heard of `slim` (curbs-1,
// live today) answers as it always did, and the phone must still work against it.
//
// Main entry (Z1 at PAC) drawn as a 2-thousandth square around (-149.8761, 61.2049), so its
// centroid IS that point, with no saved view on PAC. Paper, two decimals as the NWS is asked:
// 61.2049 * 100 = 6120.49 -> 6120 -> 61.2; -149.8761 * 100 = -14987.61 -> -14988 -> -149.88.
const SLIM_RING = [[-149.8771, 61.2039], [-149.8751, 61.2039], [-149.8751, 61.2059], [-149.8771, 61.2059]];
const SLIM_POINTS = 'https://api.weather.gov/points/61.2,-149.88';
const slimWorld = () => { const w = stormWorld(); w.zones = w.zones.map((z) => (z.id === 'Z1' ? { ...z, ring: SLIM_RING } : z)); return w; };
// The fake's replies, kept beside the calls: what the phone was sent, not only what it asked.
const recorded = (fake) => { const replies = []; const f = (b) => { const r = fake(b); replies.push({ body: b, reply: r }); return r; }; f.replies = replies; return f; };
const boots = (calls) => calls.filter((c) => c.body.action === 'bootstrap');
const zoneCalls = (calls) => calls.filter((c) => c.body.action === 'getZones');

test('the fake answers slim exactly as the server does: rings dropped and points added only on slim === true', async () => {
  // Checked without a page: the fake is what every slim test below trusts, so it is pinned here first.
  const f = fakeSnow(slimWorld());
  const plain = f({ action: 'bootstrap', token: 'tok-jordan' });
  expect(plain.points).toBeUndefined();
  expect(plain.zones.map((z) => Array.isArray(z.ring))).toEqual([true, false, false]); // today's reply: Z1's ring, Z2 and Z3 undrawn
  for (const notTrue of ['true', 1, 'yes', {}, [], null]) {
    const r = f({ action: 'bootstrap', token: 'tok-jordan', slim: notTrue });
    expect(r.points, JSON.stringify(notTrue)).toBeUndefined();
    expect(r.zones.map((z) => Array.isArray(z.ring)), JSON.stringify(notTrue)).toEqual([true, false, false]);
  }
  const slim = f({ action: 'bootstrap', token: 'tok-jordan', slim: true });
  expect(JSON.stringify(slim)).not.toContain('"ring"');
  expect(slim.zones.map((z) => [z.id, z.site_id, z.type, z.name])).toEqual([['Z1', 'S1', 'sidewalk', 'Main entry'], ['Z2', 'S1', 'heated', 'Heated walk'], ['Z3', 'S1', 'no_touch', 'Ski trail']]);
  expect(Object.keys(slim.points)).toEqual(['S1']); // TUDOR-TRANSIT (S2) has no view and no zones: no entry
  expect(slim.points.S1[0]).toBeCloseTo(-149.8761, 9);
  expect(slim.points.S1[1]).toBeCloseTo(61.2049, 9);
  // getZones the same way; and an old backend ignores the flag on both.
  expect(f({ action: 'getZones', token: 'tok-jordan', slim: true }).zones.some((z) => 'ring' in z)).toBe(false);
  expect(f({ action: 'getZones', token: 'tok-jordan' }).zones[0].ring).toEqual(SLIM_RING);
  const old = fakeSnow(slimWorld(), { oldBackend: true });
  const ob = old({ action: 'bootstrap', token: 'tok-jordan', slim: true });
  expect(ob.version).toBe('curbs-1');
  expect(ob.points).toBeUndefined();
  expect(ob.zones[0].ring).toEqual(SLIM_RING);
  expect(old({ action: 'getZones', token: 'tok-jordan', slim: true }).zones[0].ring).toEqual(SLIM_RING);
});

test('every bootstrap asks for the slim reply: at sign-in, and the reload after a conflict', async ({ page }) => {
  // Matt's save of S1 conflicts (someone else saved first): the app reloads with a second bootstrap.
  const state = world();
  let first = true;
  const base = recorded(fakeSnow(state));
  const calls = await open(page, { token: 'tok-matt', snow: (b) => {
    if (b.action === 'saveSite' && first) {
      first = false;
      state.sites = state.sites.map((s) => (s.id === 'S1' ? { ...s, rev: 2, notes: 'theirs' } : s));
      return { ok: false, code: 'conflict', reason: 'Someone changed this since you opened it. Reload and try again.', version: 'btpanel-1', action: b.action };
    }
    return base(b);
  } });
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-edit="site:S1"]');
  await page.click('#s_save');
  await expect(page.locator('#s_err')).toContainText('Someone changed this');
  await expect.poll(() => boots(calls).length).toBe(2);
  expect(boots(calls).map((c) => c.body.slim)).toEqual([true, true]);
  // And the server answered both as slim: a points map, no ring anywhere.
  const sent = base.replies.filter((r) => r.body.action === 'bootstrap').map((r) => r.reply);
  expect(sent).toHaveLength(2);
  for (const r of sent) { expect(r.points).toEqual({}); expect(JSON.stringify(r)).not.toContain('"ring"'); } // world() has no zones: no points
  await expect(page.locator('#verwarn')).toBeHidden(); // btpanel-1 is the version the app expects
});

test('the forecast point is the server\'s point: the slim sign-in carries no outline, and the hint still comes from where Main entry is', async ({ page }) => {
  const seen = await nws(page, { points: SLIM_POINTS });
  const calls = await openStorm(page, slimWorld());
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await expect(page.locator('#stormhint')).toHaveText('Snow until 10 AM');
  expect(seen).toEqual([SLIM_POINTS, NWS_HOURLY]); // the server's point, rounded; never the saved-view point (there is none)
  expect(boots(calls).map((c) => c.body.slim)).toEqual([true]);
  // The reply a slim bootstrap gets from this world has no ring in it (the fake is deterministic):
  // the phone could only have had the point from `points`.
  expect(JSON.stringify(fakeSnow(slimWorld())({ action: 'bootstrap', token: 'tok-jordan', slim: true }))).not.toContain('"ring"');
  // The walk list is whole with zero outlines on the phone: Heated walk, Main entry.
  expect(await page.locator('[data-walkrow]').evaluateAll((els) => els.map((e) => e.dataset.walkrow))).toEqual(['S1|Z2', 'S1|Z1']);
  await walkBtn(page, 'S1|Z1', 'cleared').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared · Jordan Demo · 7:50 AM');
});

test('the saved view still beats the server\'s point', async ({ page }) => {
  // PAC has a saved view at NWS_POINT and Main entry drawn elsewhere (the server's point would be
  // the ring's centroid only when there is no view; with one, points.S1 IS the view).
  const seen = await nws(page);
  await openStorm(page, withView(slimWorld(), 'S1', NWS_POINT));
  await expect(page.locator('#stormhint')).toHaveText('Snow until 10 AM');
  expect(seen).toEqual([NWS_POINTS, NWS_HOURLY]);
});

test('the Storm tab\'s zone refresh asks for the slim reply, and the walks still follow it', async ({ page }) => {
  // Matt archives Main entry (Z1) while Jordan's phone is in his pocket. Back on screen the phone
  // asks for the zones again, slim, with no site named; Heated walk is still there, Main entry gone.
  const w = slimWorld();
  const calls = await openStorm(page, w);
  await expect(walkRow(page, 'S1|Z1')).toBeVisible();
  w.zones = w.zones.map((z) => (z.id === 'Z1' ? { ...z, archived: true, rev: 2 } : z));
  await pollNow(page);
  await expect(walkRow(page, 'S1|Z1')).toHaveCount(0);
  await expect(walkRow(page, 'S1|Z2')).toBeVisible();
  expect(zoneCalls(calls)).toHaveLength(1);
  expect(zoneCalls(calls)[0].body.slim).toBe(true);
  expect(zoneCalls(calls)[0].body.site_id).toBeUndefined();
});

test('against a backend that ignores slim (curbs-1, live today) the phone still works: outlines come, no points, the hint from the first outline, and the version banner', async ({ page }) => {
  const seen = await nws(page, { points: SLIM_POINTS });
  const fake = recorded(fakeSnow(slimWorld(), { oldBackend: true }));
  const calls = await open(page, { token: 'tok-jordan', snow: fake, clockAt: STORM_CLOCK });
  await page.click('nav [data-tab="storm"]');
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  // The phone asked for slim; the old server sent today's reply: Z1's ring, no points key.
  expect(boots(calls).map((c) => c.body.slim)).toEqual([true]);
  const sent = fake.replies.find((r) => r.body.action === 'bootstrap').reply;
  expect(sent.points).toBeUndefined();
  expect(sent.zones[0].ring).toEqual(SLIM_RING);
  // No point from the server: the hint comes from the outline's centroid, the same place.
  await expect(page.locator('#stormhint')).toHaveText('Snow until 10 AM');
  expect(seen).toEqual([SLIM_POINTS, NWS_HOURLY]);
  // The labels differ, so the banner says so; nothing else breaks.
  await expect(page.locator('#verwarn')).toBeVisible();
  await expect(page.locator('#verwarn')).toContainText('Backend out of date');
  await walkBtn(page, 'S1|Z1', 'cleared').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared · Jordan Demo · 7:50 AM');
  await expect(page.locator('#stormerr')).toHaveCount(0);
});

// ---------------- Callouts: new snow since the last cleaning (Part B2, Matt 10/4/26) ----------------
// Worked on paper. Clock 7:30 AM Alaska on 10/3: night shift (before the 9 AM cutover); the storm
// started 6:00 AM. Both sites have the same saved view, so the same rounded point and ONE fetch.
//   PAC (S1, N1): Main entry cleared 6:30 AM by Alex, so its new snow is counted from 6:30.
//   CALLOUT-TEST (S2, N2): nothing tapped, so from the storm's start, 6:00. (S2 is renamed to a
//   made-up name wherever a callout or rank sits on it: the repo is public, and TUDOR TRANSIT is a
//   real site. PAC is not a real site code.)
// The gridpoint has one period, 6:30-7:30 AM (14:30Z for 1 h), 30 mm. Both spans cover all of it:
// 30 / 25.4 = 1.18 -> shown 1.2, which meets a callout of 1 and not one of 2. CALLOUT-TEST's span
// starts 6:00 but the series only starts 6:30: its line says "since 6:30 AM", never the storm start.
const GRID_30MM = [{ validTime: '2026-10-03T14:30:00+00:00/PT1H', value: 30 }];
const gridHits = (seen) => seen.filter((u) => u === NWS_GRID).length;
const fakeS2 = (s) => (s.id === 'S2' ? { ...s, name: 'CALLOUT-TEST' } : s);
const calloutWorld = (callout = 1) => {
  const w = withView(withView(stormWorld(), 'S1', NWS_POINT), 'S2', NWS_POINT);
  w.sites = w.sites.map((s) => ({ ...fakeS2(s), callout_in: callout }));
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test')];
  return w;
};
const depthRow = (n, siteId, inches, at) => ({ ...logRow(n, siteId, '*', 'depth', 'Alex Test', { at }), depth_in: inches });

test('Callouts: the NWS estimate lists sites whose new snow meets the callout, with Clean again once the pass has a tap', async ({ page }) => {
  const seen = await nws(page, { grid: GRID_30MM });
  await openStorm(page, calloutWorld(1), { token: 'tok-matt' });
  const box = page.locator('#callouts');
  await expect(box).toBeVisible();
  await expect(box.locator('h2')).toHaveText('Callouts (2)');
  await expect(box.locator('[data-callout="S1"]')).toContainText('PAC · ~1.2" since 6:30 AM (estimate) · callout 1"');
  await expect(box.locator('[data-callout="S2"]')).toContainText('CALLOUT-TEST · ~1.2" since 6:30 AM (estimate) · callout 1"');
  await expect(box.locator('[data-callout="S1"] [data-again="S1"]')).toBeVisible();
  await expect(box.locator('[data-again="S2"]')).toHaveCount(0); // nothing tapped at CALLOUT-TEST this pass
  expect(gridHits(seen)).toBe(1);                                 // one point, one fetch, two sites
  await box.locator('[data-again="S1"]').click();                 // the same Clean again as the site card's
  await expect(page.locator('#dlgIn h2')).toHaveText('Clean PAC again?');
});

test('Callouts: an estimate under the callout is not listed', async ({ page }) => {
  // 1.2 meets CALLOUT-TEST's 1 and not PAC's 2: one line, and PAC's is hidden.
  const seen = await nws(page, { grid: GRID_30MM });
  const w = calloutWorld(1);
  w.sites = w.sites.map((s) => (s.id === 'S1' ? { ...s, callout_in: 2 } : s));
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('[data-callout="S2"]')).toBeVisible();
  await expect(page.locator('#callouts h2')).toHaveText('Callouts (1)');
  await expect(page.locator('[data-callout="S1"]')).toBeHidden();
  expect(gridHits(seen)).toBe(1);
});

test('Callouts: with every callout above the estimate the box is hidden', async ({ page }) => {
  const seen = await nws(page, { grid: GRID_30MM });
  await openStorm(page, calloutWorld(2), { token: 'tok-matt' });
  await expect.poll(() => gridHits(seen)).toBe(1);
  // A positive signal, never a fixed wait: the point's answer is in (one period), and the redraw that
  // follows it runs in the same step, so the box below is the box drawn from the estimate.
  await expect.poll(() => phoneState(page).then((s) => s.snowfall['61.34,-149.51'])).toEqual({ busy: false, periods: 1 });
  await expect(page.locator('#stormctl')).toBeVisible();
  await expect(page.locator('#callouts')).toBeHidden();
});

test('Callouts: a lead measures new snow on the crew view; the depth goes as a number', async ({ page }) => {
  // PAC has a callout but no saved view and no outline: no point, so no estimate and no fetch.
  // TUDOR-TRANSIT has no callout: no New snow button.
  const seen = await nws(page);
  const w = stormWorld();
  w.sites = w.sites.map((s) => (s.id === 'S1' ? { ...s, callout_in: 1 } : s));
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test')];
  const calls = await openStorm(page, w, { token: 'tok-alex' }); // Alex leads N1 and N2 on the post
  const depthCalls = () => calls.filter((c) => c.body.action === 'depthNow');
  // The crew's view (11/27/26): both his routes on screen, no panel, no Callouts box.
  await expect(page.locator('[data-shiftsite="S2"]')).toBeVisible();
  await expect(page.locator('#stormctl')).toHaveCount(0);
  await expect(page.locator('#callouts')).toHaveCount(0);
  await expect(page.locator('[data-depth="S2"]')).toHaveCount(0);
  // A refusal shows its reason on the site, as Clean again's does.
  await page.click('[data-depth="S1"]');
  await expect(page.locator('#dlgIn h2')).toHaveText('New snow at PAC');
  await expect(page.locator('label[for="dn_in"]')).toHaveText('Inches since the last cleaning');
  await page.fill('#dn_in', '61');
  await page.click('#dn_save');
  await expect(page.locator('[data-shiftsite="S1"]')).toContainText('Not saved: Depth is 0 to 60 inches');
  await expect(page.locator('[data-depth="S1"]')).toHaveText('New snow');
  await page.click('[data-depth="S1"]');
  await page.fill('#dn_in', '2');
  await page.click('#dn_save');
  await expect.poll(() => depthCalls().length).toBe(2);
  expect(depthCalls()[1].body.site_id).toBe('S1');
  expect(depthCalls()[1].body.depth_in).toBe(2); // the number 2: the server refuses the text '2'
  await expect(page.locator('[data-shiftsite="S1"]')).not.toContainText('Not saved');
  expect(gridHits(seen)).toBe(0);
});

test('Callouts: a lead\'s measured reading lists in Matt\'s Callouts box', async ({ page }) => {
  // The box is the dispatcher's since 11/27/26; a lead's New snow still feeds it. On paper: PAC (callout 1") was cleared at
  // 6:30 AM; Alex measured 2" at 7:50 AM, after the cleaning, so the measured reading lists it (no point: no estimate).
  const w = stormWorld();
  w.sites = w.sites.map((s) => (s.id === 'S1' ? { ...s, callout_in: 1 } : s));
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test'), depthRow(2, 'S1', 2, '2026-10-03T07:50:18.000-08:00')];
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('#callouts')).toBeVisible();
  await expect(page.locator('#callouts [data-callout="S1"]')).toContainText('PAC · 2" measured 7:50 AM by Alex Test · callout 1"');
});

test('Callouts: a crew member never sees the box or New snow, and never asks the NWS for snowfall', async ({ page }) => {
  const seen = await nws(page, { grid: GRID_30MM });
  const w = calloutWorld(1);
  w.log.push(depthRow(2, 'S1', 3, '2026-10-03T07:00:00.000-08:00'));
  await openStorm(page, w); // Jordan, a member of N1
  await expect(page.locator('#stormhint')).toHaveText('Snow until 10 AM'); // the hint still comes: PAC has a point
  await expect(page.locator('[data-walk^="S1|"]').first()).toBeVisible();
  await page.click('#otherRoutes');
  await expect(page.locator('[data-shiftsite="S2"]')).toBeVisible();
  await pollNow(page);
  await page.waitForTimeout(500);
  await expect(page.locator('#callouts')).toHaveCount(0);
  await expect(page.locator('[data-depth]')).toHaveCount(0);
  expect(gridHits(seen)).toBe(0);
});

test('Callouts: with the NWS down there is no estimate and no error; a measured depth still lists', async ({ page }) => {
  // CALLOUT-TEST: 1.5" measured at 7:05 AM, nothing tapped. A depth row is not a tap, so no Clean again.
  const seen = await nws(page, { fail: true });
  const w = calloutWorld(1);
  w.log.push(depthRow(2, 'S2', 1.5, '2026-10-03T07:05:00.000-08:00'));
  const calls = await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('#callouts')).toBeVisible();
  await expect(page.locator('#callouts h2')).toHaveText('Callouts (1)');
  await expect(page.locator('[data-callout="S2"]')).toContainText('CALLOUT-TEST · 1.5" measured 7:05 AM by Alex Test · callout 1"');
  await expect(page.locator('[data-callout="S2"] [data-again]')).toHaveCount(0);
  await expect(page.locator('[data-callout="S1"]')).toHaveCount(0);
  await expect(page.locator('main .err')).toHaveCount(0);
  // Asked once (the hint and the snowfall each ask for the point), and a failure is kept: a poll asks nothing.
  await expect.poll(() => seen.filter((u) => u === NWS_POINTS).length).toBe(2);
  const before = shiftCalls(calls).length;
  await pollNow(page);
  await expect.poll(() => shiftCalls(calls).length).toBe(before + 1);
  await page.waitForTimeout(300);
  expect(seen.filter((u) => u === NWS_POINTS)).toHaveLength(2);
  await expect(page.locator('[data-callout="S2"]')).toBeVisible();
});

test('Callouts: Clean again from the box retires the old reading; a reading after it lists again', async ({ page }) => {
  // PAC: cleared 6:30, 3" measured at 7:00 (seq 2). No point, so no estimate. Clean again (seq 3,
  // stamped 7:50 by the fake) moves "since" past the reading: off the list. New snow 1" (seq 4) after it: back on.
  const seen = await nws(page);
  const w = stormWorld();
  w.sites = w.sites.map((s) => (s.id === 'S1' ? { ...s, callout_in: 1 } : s));
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test'), depthRow(2, 'S1', 3, '2026-10-03T07:00:00.000-08:00')];
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('[data-callout="S1"]')).toContainText('PAC · 3" measured 7:00 AM by Alex Test · callout 1"');
  await page.click('[data-callout="S1"] [data-again="S1"]');
  await page.click('#ag_yes');
  await expect(page.locator('#callouts')).toBeHidden();
  await openRoute(page, 'R1');
  await expect(page.locator('[data-passline="S1"]')).toBeVisible();
  await page.click('[data-depth="S1"]');
  await page.fill('#dn_in', '1');
  await page.click('#dn_save');
  await page.click('#liveBack');
  await expect(page.locator('[data-callout="S1"]')).toContainText('PAC · 1" measured 7:50 AM by Matthew · callout 1"');
  await expect(page.locator('[data-callout="S1"] [data-again]')).toHaveCount(0); // a reading is not a tap: nothing to clean again yet
  expect(gridHits(seen)).toBe(0);
});

test('Callouts: a site on two routes is listed once', async ({ page }) => {
  // On paper: the live view sorts routes by name, N1 then N2. N1 = [S2]; N2 = [S1, S2]. First
  // appearances: S2 (N1), then S1 (N2); the second S2 is dropped. So [S2, S1], unlike the Sites
  // list order [S1, S2]. Night shift (7:30 AM) and no ranks: no re-ordering.
  const seen = await nws(page);
  const w = stormWorld();
  w.routes = [{ id: 'R1', name: 'N1', rev: 1, site_ids: ['S2'] }, { id: 'R2', name: 'N2', rev: 1, site_ids: ['S1', 'S2'] }];
  w.sites = w.sites.map((s) => ({ ...fakeS2(s), callout_in: 1 }));
  w.log = [depthRow(1, 'S1', 2, '2026-10-03T07:00:00.000-08:00'), depthRow(2, 'S2', 2, '2026-10-03T07:05:00.000-08:00')];
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('#callouts h2')).toHaveText('Callouts (2)');
  expect(await page.locator('[data-callout]').evaluateAll((els) => els.map((e) => e.dataset.callout))).toEqual(['S2', 'S1']);
  expect(gridHits(seen)).toBe(0);
});

test('Callouts: polls inside 30 minutes fetch the snowfall once; after 30 minutes it is asked again', async ({ page }) => {
  const seen = await nws(page, { grid: GRID_30MM });
  const calls = await openStorm(page, calloutWorld(1), { token: 'tok-matt' });
  await expect(page.locator('[data-callout="S1"]')).toBeVisible();
  for (let i = 1; i <= 2; i++) { // one at a time: a poll already running swallows the next
    const before = shiftCalls(calls).length;
    await pollNow(page);
    await expect.poll(() => shiftCalls(calls).length).toBe(before + 1);
    await page.waitForTimeout(300);
  }
  expect(gridHits(seen)).toBe(1);
  await page.clock.fastForward('16:00'); // the hint asks again after 15 minutes; the snowfall does not
  await expect.poll(() => seen.filter((u) => u === NWS_HOURLY).length).toBe(2);
  expect(gridHits(seen)).toBe(1);
  await page.clock.fastForward('15:00'); // 31 minutes
  await expect.poll(() => gridHits(seen)).toBe(2);
  await expect(page.locator('[data-callout="S1"]')).toBeVisible();
});

// ---- Day ranking (Part B2, Matt 10/4/26) ----
// Route N1 drives PAC (S1), RANK-TEST-2 (S2), RANK-TEST (S3). The ranked ones have made-up names: the
// repo is public, so no rank ever sits on a real site code. Ranks: RANK-TEST 1, RANK-TEST-2 2, PAC none
// (no key at all, as an old site). Day: RANK-TEST, RANK-TEST-2, PAC (ranked first by rank, then the
// unranked in route order). Night: route order, PAC, RANK-TEST-2, RANK-TEST.
const rankWorld = (shift) => {
  const w = stormWorld();
  w.sites = [{ id: 'S1', name: 'PAC', rev: 1 }, { id: 'S2', name: 'RANK-TEST-2', rev: 1, day_rank: 2 }, { id: 'S3', name: 'RANK-TEST', rev: 1, day_rank: 1 }];
  w.routes = [{ id: 'R1', name: 'N1', rev: 1, site_ids: ['S1', 'S2', 'S3'] }];
  w.posts = [{ ...POST, shift, routes: [{ id: 'R1', name: 'N1', lead: 'C01', members: ['C03'],
    sites: [{ id: 'S1', name: 'PAC' }, { id: 'S2', name: 'RANK-TEST-2' }, { id: 'S3', name: 'RANK-TEST' }] }] }];
  return w;
};
const idsOf = (page, attr) => page.locator('[' + attr + ']').evaluateAll((els, a) => els.map((e) => e.getAttribute(a)), attr);
const tonightIds = (page) => page.locator('.tonight-route [data-map]').evaluateAll((els) => els.map((e) => e.dataset.map));
const DAY_ORDER = ['S3', 'S2', 'S1'], ROUTE_ORDER = ['S1', 'S2', 'S3'];

test('day shift: ranked sites lead Tonight and the Storm tab', async ({ page }) => {
  await open(page, { token: 'tok-jordan', snow: fakeSnow(rankWorld('day-2026-10-03')), clockAt: '2026-10-03T10:00:00-08:00' });
  await expect(page.locator('.tonight-route')).toHaveCount(1);
  expect(await tonightIds(page)).toEqual(DAY_ORDER);
  await page.click('nav [data-tab="storm"]');
  await expect(page.locator('[data-shiftsite]')).toHaveCount(3);
  expect(await idsOf(page, 'data-shiftsite')).toEqual(DAY_ORDER);
});

test('night shift: Tonight and the Storm tab keep route order', async ({ page }) => {
  const w = rankWorld('night-2026-10-03');
  w.storms = [START_ROW, { id: 'ST-2', seq: 2, kind: 'night_on', storm_id: 'ST-1', at: '2026-10-03T18:00:00.000-08:00', by_name: 'Matthew' }];
  await open(page, { token: 'tok-jordan', snow: fakeSnow(w), clockAt: '2026-10-03T22:00:00-08:00' });
  await expect(page.locator('.tonight-route')).toHaveCount(1);
  expect(await tonightIds(page)).toEqual(ROUTE_ORDER);
  await page.click('nav [data-tab="storm"]');
  await expect(page.locator('[data-shiftsite]')).toHaveCount(3);
  expect(await idsOf(page, 'data-shiftsite')).toEqual(ROUTE_ORDER);
});

test("Tonight orders by the post's own shift: tonight's post read at 4 PM keeps route order", async ({ page }) => {
  // 4 PM is day by the clock (no night_on), so the Storm tab ranks; the post is for tonight, so Tonight does not.
  await open(page, { token: 'tok-jordan', snow: fakeSnow(rankWorld('night-2026-10-03')), clockAt: '2026-10-03T16:00:00-08:00' });
  await expect(page.locator('.tonight-route')).toHaveCount(1);
  expect(await tonightIds(page)).toEqual(ROUTE_ORDER);
  await page.click('nav [data-tab="storm"]');
  await expect(page.locator('[data-shiftsite]')).toHaveCount(3);
  expect(await idsOf(page, 'data-shiftsite')).toEqual(DAY_ORDER);
});

test("9 AM cutover: Matt's live view re-orders into day rank on the next draw, no reload", async ({ page }) => {
  await openStorm(page, rankWorld('night-2026-10-02'), { token: 'tok-matt', clockAt: '2026-10-03T08:58:00-08:00' });
  await expect(page.locator('[data-livesite]')).toHaveCount(3);
  expect(await idsOf(page, 'data-livesite')).toEqual(ROUTE_ORDER);
  await expect(page.locator('#shiftnow')).toHaveText('Night shift');
  await page.clock.fastForward('03:00'); // 9:01 AM: the 20 s poll redraws
  await expect(page.locator('#shiftnow')).toHaveText('Day shift');
  expect(await idsOf(page, 'data-livesite')).toEqual(DAY_ORDER);
  await openRoute(page, 'R1');
  expect(await idsOf(page, 'data-shiftsite')).toEqual(DAY_ORDER);
});

// A phone that gets the new index.html but not lib/callout.js (a cut-off load, an old cached copy
// missing) must still show every route: route order and no Callouts box, never a broken tab.
test('without lib/callout.js, Tonight and the Storm tab still show their routes, in route order', async ({ page }) => {
  await page.route((u) => u.href.endsWith('/lib/callout.js'), (r) => r.abort());
  await open(page, { token: 'tok-jordan', snow: fakeSnow(rankWorld('day-2026-10-03')), clockAt: '2026-10-03T10:00:00-08:00' });
  expect(await page.evaluate(() => typeof SnowCallout)).toBe('undefined'); // the block really held
  await expect(page.locator('.tonight-route')).toBeVisible();
  expect(await tonightIds(page)).toEqual(ROUTE_ORDER);
  await page.click('nav [data-tab="storm"]');
  await expect(page.locator('[data-shiftsite="S1"]')).toBeVisible();
  expect(await idsOf(page, 'data-shiftsite')).toEqual(ROUTE_ORDER);
});

test("without lib/callout.js, Matt's live view still shows its routes, with no Callouts box", async ({ page }) => {
  await page.route((u) => u.href.endsWith('/lib/callout.js'), (r) => r.abort());
  const w = stormWorld();
  w.sites = w.sites.map((s) => (s.id === 'S1' ? { ...s, callout_in: 1 } : s));
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test'), depthRow(2, 'S1', 3, '2026-10-03T07:00:00.000-08:00')];
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('[data-liveroute="R1"]')).toBeVisible();
  await expect(page.locator('[data-liveroute="R2"]')).toBeVisible();
  await expect(page.locator('#callouts')).toHaveCount(0);
});

test('"Last tap" counts walk taps only, never a Clean again or a depth row', async ({ page }) => {
  const t = (hhmm) => '2026-10-03T' + hhmm + ':00.000-08:00';
  const w = stormWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: t('06:30') }), logRow(2, 'S1', 'Z2', 'checked', 'Alex Test', { at: t('06:40') }),
    logRow(3, 'S1', '*', 'again', 'Matthew', { at: t('07:10') }), depthRow(4, 'S1', 1, t('07:20')), depthRow(5, 'S2', 2, t('07:25'))];
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('[data-liveroute="R1"] .live-last')).toHaveText('Last tap 6:40 AM');
  await expect(page.locator('[data-liveroute="R2"] .live-last')).toHaveText('No taps yet');
});

// Paint order on the live map (Matt, 11/12/26: the orange overlapped the blue). The world lists a no_touch zone, a walk,
// an orange curb strip lying over that walk, and a storage zone, in that order. On the open map the source must hold them
// storage, orange, walk, heated, no_touch (bottom to top), and a tap's lookup where the strip and the walk overlap finds
// the walk first.
test('map paint order: the walk is painted over the orange strip that overlaps it, and is found first there', async ({ page }) => {
  const w = stormWorld();
  withView(w, 'S1', PAC); crewCurbsOn(w, 'S1');
  const base = mapWorld().zones;
  w.zones = [base[2], base[0],
    Object.assign({}, base[0], { id: 'Z9', type: 'hand', name: 'Curb - entry', priority: false, note: '', area_sqft: 400 }),
    Object.assign({}, base[1], { id: 'Z8', type: 'storage', name: 'Pile', note: '' }), base[1]];
  await tiles(page);
  await nws(page);
  await openStorm(page, w);
  await page.click('.shift-site [data-map="S1"]');
  const order = await zoneSource(page);
  expect(order.map((f) => f.id)).toEqual(['Z8', 'Z9', 'Z1', 'Z2', 'Z3']);
  // Z9 has Z1's own outline, so every point of Z1 is on both: the topmost rendered there is the walk.
  const top = await page.evaluate(() => {
    const m = window.SnowMapView, c = m.getSource('zones')._data.features.find((f) => f.properties.id === 'Z1').geometry.coordinates[0];
    const lng = c.slice(0, -1).reduce((s, p) => s + p[0], 0) / (c.length - 1), lat = c.slice(0, -1).reduce((s, p) => s + p[1], 0) / (c.length - 1);
    return new Promise((res) => { const go = () => { const hit = m.queryRenderedFeatures(m.project([lng, lat]), { layers: ['zones-fill'] }); if (hit.length) res(hit.map((f) => f.properties.id)); else setTimeout(go, 100); }; go(); });
  });
  expect(top[0]).toBe('Z1');
  expect(top).toContain('Z9');
});

test('the map marks done and problem walks', async ({ page }) => {
  // Newest row per walk in storm ST-1, worked by hand:
  //   S1|Z1 (sidewalk, priority, so it carries a star) L1 problem  -> "!"
  //   S1|Z2 (heated)                                  L2 checked   -> tick
  //   S1|Z3 (no_touch)                                 never walked -> no mark
  //   S1|whole                                        L3 cleared: the site has drawn zones, so no
  //                                                    zone is "whole" and no mark is made for it
  // Then Jordan clears Z1 (L4) and a poll turns its "!" into a tick.
  const w = stormWorld();
  withView(w, 'S1', PAC);
  w.zones = mapWorld().zones;
  w.log = [logRow(1, 'S1', 'Z1', 'problem', 'Alex Test', { note: 'ice under the mat', at: at('06:30') }),
    logRow(2, 'S1', 'Z2', 'checked', 'Alex Test', { at: at('06:35') }),
    logRow(3, 'S1', 'whole', 'cleared', 'Alex Test', { at: at('06:40') })];
  await tiles(page);
  await nws(page);
  await openStorm(page, w);
  await page.click('.shift-site [data-map="S1"]');
  await zoneSource(page);
  const mark = (z) => page.locator('.zone-mark[data-zone="' + z + '"]');
  await expect(page.locator('.zone-mark')).toHaveCount(2);
  await expect(mark('Z1')).toHaveText('!');
  await expect(mark('Z1')).toHaveClass(/\bbad\b/);
  await expect(mark('Z2')).toHaveText('✓');
  await expect(mark('Z2')).toHaveClass(/\bdone\b/);
  await expect(mark('Z3')).toHaveCount(0);
  // Bootprint's colours (Matt, 10/4/26), and a mark never sits on the priority star.
  expect(await page.evaluate(() => window.SnowMapView.getPaintProperty('zones-fill', 'fill-color')))
    .toEqual(['match', ['get', 'type'], 'sidewalk', '#1c6fb0', 'hand', '#d98c00', 'heated', '#d62828',
      'storage', '#7d5ba6', 'no_touch', '#e0218a', '#888888']);
  const star = await page.locator('.zone-star').boundingBox(), bang = await mark('Z1').boundingBox();
  expect(star.y + star.height <= bang.y + 1 || bang.y + bang.height <= star.y + 1 || star.x + star.width <= bang.x + 1 || bang.x + bang.width <= star.x + 1).toBe(true);
  // A new row while the map is open updates the marks.
  w.log.push(logRow(4, 'S1', 'Z1', 'cleared', 'Jordan Demo', { by_key: 'C03', at: at('07:00') }));
  await pollNow(page);
  await expect(mark('Z1')).toHaveText('✓');
  await expect(page.locator('.zone-mark')).toHaveCount(2);
  // Back lands on the Storm tab.
  await page.click('#mapback');
  await expect(page.locator('#stormhead')).toBeVisible();
  await expect(page.locator('.zone-mark')).toHaveCount(0);
});

test('a map opened from the Sites tab carries no walk marks', async ({ page }) => {
  const w = stormWorld();
  withView(w, 'S1', PAC);
  w.zones = mapWorld().zones;
  w.log = [logRow(1, 'S1', 'Z1', 'problem', 'Alex Test', { note: 'ice', at: at('06:30') })];
  await tiles(page);
  await openStorm(page, w, { token: 'tok-matt' });
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-map="S1"]');
  await zoneSource(page);
  await expect(page.locator('.zone-star')).toHaveCount(1);
  await expect(page.locator('.zone-mark')).toHaveCount(0);
});

// ---------------- map taps (Matt, 10/19/26) ----------------
// On the Storm tab a crew member taps a zone ON THE SITE MAP and gets that walk's own buttons, drawn by the list's own
// code, so a tap from the map IS the list's tap: the same tapZone body, the same Undo, Problem note and Retry. A tap
// reaches a finger's width around itself (20 px each way); with more than one zone in reach the card asks "Which zone?"
// and the crew pick. A done zone fades on the map; a problem and what is left stay bright. A map opened anywhere else
// has no buttons and fades nothing.
//
// The ground, at zoom 18 at 61.22 N: 40,075,016 m x cos 61.2177 / (512 x 2^18) = 0.144 m a pixel, so 20 px = 2.9 m.
//   Z1 Main entry   sidewalk  0-30 m east of PAC, 0-10 m north
//   Z6 Curb - entry hand      0-30 m east, 10-11.22 m north: a 4-ft strip along Z1's north edge, 30 m x 1.2192 m =
//                             36.58 m2 = 394 sq ft; / 4 ft = 98.5 ft, to the nearest 10: one item "Curbs: clear 4 ft back (about 100 ft)"
//   Z2 Heated walk  heated    0-20 m east, 33.4-38.4 m north;  Z3 Ski trail no_touch 32.3-42.3 m east, 0-30 m north
// Every tap centres the map on its point first (a person pans to what they tap), so nothing is off the screen.
//   MID      13.4 m east, 4.5 m north: in Z1. Its reach is 1.6-7.4 m north: Z1 only (the curb starts at 10 m)
//   ON_CURB  13.4 m east, 10.6 m north: on the strip. Its reach is 7.7-13.5 m north: Z1 and Z6
const NORTH_OF_PAC = (m) => PAC[1] + m / RE / DEGR;
const MID = [PAC[0] + 0.00025, PAC[1] + 0.00004];
const ON_CURB = [PAC[0] + 0.00025, NORTH_OF_PAC(10.6)];
const ON_HEATED = [PAC[0] + 0.0001, PAC[1] + 0.00032];
const ON_SKI = [PAC[0] + 0.00065, PAC[1] + 0.0001];
const CURB_Z6 = { id: 'Z6', site_id: 'S1', type: 'hand', name: 'Curb - entry', priority: false, note: '', ring: ring(PAC[0], NORTH_OF_PAC(10), 30, 1.2192), area_sqft: 394, rev: 1 };
const tapWorld = (extra) => { const w = stormWorld(); withView(w, 'S1', PAC); w.zones = mapWorld().zones.concat(extra || []); w.log = []; return w; };
async function stormMap(page, w, o) {
  await tiles(page);
  await nws(page);
  const calls = await openStorm(page, w, o);
  await page.click('.shift-site [data-map="S1"]');
  await zoneSource(page);
  return calls;
}
const tapAt = async (page, [lng, lat]) => {
  await mapInView(page);
  const pt = await page.evaluate(([a, b]) => { const m = window.SnowMapView; m.jumpTo({ center: [a, b] }); const p = m.project([a, b]); const r = m.getCanvas().getBoundingClientRect(); return { x: r.left + p.x, y: r.top + p.y }; }, [lng, lat]);
  await page.mouse.click(pt.x, pt.y);
};
const inSheet = (page, sel) => page.locator('#zonesheet ' + sel);
// What the map's zones source says is done (the paint fades those), by zone id.
const doneOf = (page) => page.evaluate(() => Object.fromEntries(window.SnowMapView.getSource('zones')._data.features.map((f) => [f.properties.id, f.properties.done])));

test("map taps: on the Storm tab a zone on the map has the list's buttons, and its tap is the list's tap", async ({ page }) => {
  const calls = await stormMap(page, tapWorld());
  await tapAt(page, MID);
  await expect(page.locator('#zonesheet')).toBeVisible();
  await expect(inSheet(page, 'h2')).toContainText('Main entry');
  await expect(inSheet(page, 'h2')).toContainText('★'); // the card is still the zone's own card
  // Main entry is a sidewalk: Cleared / Treated / Problem, as in the list.
  expect(await inSheet(page, '[data-walk="S1|Z1"]').evaluateAll((els) => els.map((e) => e.dataset.state))).toEqual(['cleared', 'treated', 'problem']);
  await inSheet(page, '[data-walk="S1|Z1"][data-state="cleared"]').click();
  await expect(inSheet(page, '[data-walkrow="S1|Z1"]')).toContainText('Cleared · Jordan Demo · 7:50 AM');
  expect(tapCalls(calls)).toHaveLength(1);
  const body = tapCalls(calls)[0].body;
  expect(body).toMatchObject({ action: 'tapZone', site_id: 'S1', zone_id: 'Z1', state: 'cleared', note: '' });
  for (const k of ['by_name', 'by_key', 'by_profile', 'at', 'shift_id', 'storm_id', 'seq']) expect(body).not.toHaveProperty(k);
  await expect(inSheet(page, '[data-walk="S1|Z1"][data-state="cleared"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.zone-mark[data-zone="Z1"]')).toHaveText('✓');
  // It fades: the fill from 0.35 to 0.12, the outline from 1 to 0.4. The others keep their strength.
  await expect.poll(() => doneOf(page)).toEqual({ Z1: true, Z2: false, Z3: false });
  const paint = await page.evaluate(() => [window.SnowMapView.getPaintProperty('zones-fill', 'fill-opacity'), window.SnowMapView.getPaintProperty('zones-line', 'line-opacity')]);
  expect(paint).toEqual([['case', ['==', ['get', 'done'], true], 0.12, 0.35], ['case', ['==', ['get', 'done'], true], 0.4, 1]]);
  // Back on the list it is the same walk, done.
  await page.click('#mapback');
  await expect(walkBtn(page, 'S1|Z1', 'cleared')).toHaveAttribute('aria-pressed', 'true');
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared · Jordan Demo · 7:50 AM');
});

// New concrete (11/12/26): a done striped walk's stripes fade with its fill, and a walk still to do keeps them full.
// Paper: Z1 is striped and cleared -> done; its stripe layer's opacity is the same case expression the fill uses, with
// 0.3 for done and 1 for the rest; Z2 (not striped, not done) is not in the stripe layer's filter at all.
test("new concrete: on the Storm tab a done striped walk's stripes fade with it, and the layer reads the same done flag as the fill", async ({ page }) => {
  const w = tapWorld(); w.zones[0].new_concrete = true;
  await stormMap(page, w);
  const flags = () => page.evaluate(() => Object.fromEntries(window.SnowMapView.getSource('zones')._data.features.map((f) => [f.properties.id, [f.properties.new_concrete, f.properties.done]])));
  expect(await flags()).toMatchObject({ Z1: [true, false], Z2: [false, false] });
  await tapAt(page, MID);
  await inSheet(page, '[data-walk="S1|Z1"][data-state="cleared"]').click();
  await expect.poll(() => doneOf(page)).toEqual({ Z1: true, Z2: false, Z3: false });
  expect(await flags()).toMatchObject({ Z1: [true, true] }); // still striped, now done
  const paint = await page.evaluate(() => [window.SnowMapView.getPaintProperty('zones-new-concrete', 'fill-opacity'), window.SnowMapView.getFilter('zones-new-concrete')]);
  expect(paint[0]).toEqual(['case', ['==', ['get', 'done'], true], 0.3, 1]); // faded, never gone (0 would vanish) and never left at full
  expect(paint[1]).toEqual(['==', ['get', 'new_concrete'], true]);
});

test('map taps: a heated walk offers Checked / Problem; a no-touch zone and a snow pile only show their card', async ({ page }) => {
  const PILE = { id: 'Z5', site_id: 'S1', type: 'storage', name: 'Snow pile 1', priority: false, note: '', ring: ring(PAC[0] - 0.0004, PAC[1], 10, 10), area_sqft: 1076, rev: 1 };
  await stormMap(page, tapWorld([PILE]));
  await tapAt(page, ON_HEATED);
  await expect(inSheet(page, 'h2')).toContainText('Heated walk');
  expect(await inSheet(page, '[data-walk]').evaluateAll((els) => els.map((e) => e.dataset.walk + ' ' + e.dataset.state))).toEqual(['S1|Z2 checked', 'S1|Z2 problem']);
  await tapAt(page, [PAC[0] - 0.0003, NORTH_OF_PAC(5)]); // the pile's middle: 16 m west, 5 m north
  await expect(inSheet(page, 'h2')).toContainText('Snow pile 1');
  await expect(inSheet(page, '[data-walkrow]')).toHaveCount(0);
  await tapAt(page, ON_SKI);
  await expect(inSheet(page, 'h2')).toContainText('Ski trail');
  await expect(inSheet(page, '[data-walkrow]')).toHaveCount(0);
});

test('map taps: a tap near a walk and its curb asks which zone; the curb line marks its Curbs item', async ({ page }) => {
  const calls = await stormMap(page, crewCurbsOn(tapWorld([CURB_Z6]), 'S1'));
  const picks = () => inSheet(page, '[data-pickzone]').evaluateAll((els) => els.map((e) => e.dataset.pickzone));
  // Matt 10/19/26: the zone under the finger on top, then the rest smallest first. Just inside the walk's north
  // edge (9.5 m north, its reach 6.6-12.4 m): under the finger is Main entry, the curb is in reach.
  await tapAt(page, [MID[0], NORTH_OF_PAC(9.5)]);
  await expect(inSheet(page, 'h2')).toHaveText('Which zone?');
  expect(await picks()).toEqual(['Z1', 'Z6']);
  // On the strip: under the finger is the curb, the walk is in reach.
  await tapAt(page, ON_CURB);
  await expect(inSheet(page, '[data-pickzone]').first()).toHaveAttribute('data-pickzone', 'Z6');
  expect(await picks()).toEqual(['Z6', 'Z1']);
  await expect(inSheet(page, '[data-walk]')).toHaveCount(0); // nothing to tap until a zone is picked
  await inSheet(page, '[data-pickzone="Z6"]').click();
  await expect(inSheet(page, 'h2')).toContainText('Curb - entry');
  await expect(inSheet(page, '[data-walkrow="S1|curbs-1"]')).toContainText('Curbs: clear 4 ft back (about 100 ft)'); // wording changed on Matt's word 11/12/26
  await inSheet(page, '[data-walk="S1|curbs-1"][data-state="cleared"]').click();
  await expect.poll(() => tapCalls(calls).length).toBe(1);
  expect(tapCalls(calls)[0].body).toMatchObject({ action: 'tapZone', site_id: 'S1', zone_id: 'curbs-1', state: 'cleared' });
  await expect.poll(() => doneOf(page)).toEqual({ Z1: false, Z2: false, Z3: false, Z6: true });
  // In the walk's middle, out of the curb's reach, the walk opens straight away.
  await tapAt(page, MID);
  await expect(inSheet(page, 'h2')).toContainText('Main entry');
  await expect(inSheet(page, '[data-pickzone]')).toHaveCount(0);
  await expect(inSheet(page, '[data-walkrow="S1|Z1"]')).toBeVisible();
});

test('map taps: a Problem from the map needs its note, keeps what is typed through a poll, stays bright, and Undo works there', async ({ page }) => {
  const w = tapWorld();
  const calls = await stormMap(page, w);
  await tapAt(page, MID);
  await inSheet(page, '[data-walk="S1|Z1"][data-state="problem"]').click();
  await expect(inSheet(page, '[data-note="S1|Z1"]')).toBeFocused();
  await expect(inSheet(page, '[data-send="S1|Z1"]')).toBeDisabled();
  expect(tapCalls(calls)).toHaveLength(0); // opening the box sent nothing
  await page.keyboard.type('ice under');
  await expect(inSheet(page, '[data-send="S1|Z1"]')).toBeEnabled();
  // Alex checks the heated walk meanwhile, and the poll lands mid-sentence.
  w.log.push(logRow(1, 'S1', 'Z2', 'checked', 'Alex Test', { at: at('07:40') }));
  await pollNow(page);
  await expect(page.locator('.zone-mark[data-zone="Z2"]')).toHaveText('✓');
  await expect(inSheet(page, '[data-note="S1|Z1"]')).toHaveValue('ice under');
  await expect(inSheet(page, '[data-note="S1|Z1"]')).toBeFocused();
  await page.keyboard.type(' the mat');
  await inSheet(page, '[data-send="S1|Z1"]').click();
  await expect(inSheet(page, '[data-walkrow="S1|Z1"]')).toContainText('Problem · Jordan Demo · 7:50 AM');
  expect(tapCalls(calls)).toHaveLength(1);
  expect(tapCalls(calls)[0].body).toMatchObject({ site_id: 'S1', zone_id: 'Z1', state: 'problem', note: 'ice under the mat' });
  await expect(page.locator('.zone-mark[data-zone="Z1"]')).toHaveText('!');
  expect(await doneOf(page)).toEqual({ Z1: false, Z2: true, Z3: false }); // the problem stays bright; the checked walk fades
  // Undo from the card: the walk goes back to not done, and its mark goes.
  await inSheet(page, '[data-undo]').click();
  await expect.poll(() => calls.filter((c) => c.body.action === 'undoTap').length).toBe(1);
  await expect(page.locator('.zone-mark[data-zone="Z1"]')).toHaveCount(0);
  await expect(inSheet(page, '[data-walk="S1|Z1"][data-state="problem"]')).toHaveAttribute('aria-pressed', 'false');
});

test('map taps: no signal in the card says not saved, and Retry there sends the same tap', async ({ page }) => {
  const net = { down: true };
  const calls = await stormMap(page, tapWorld(), { abortIf: (b) => net.down && b.action === 'tapZone' });
  await tapAt(page, MID);
  await inSheet(page, '[data-walk="S1|Z1"][data-state="treated"]').click();
  await expect(inSheet(page, '[data-walkrow="S1|Z1"]')).toContainText('Not saved');
  await expect(inSheet(page, '[data-retry="S1|Z1"]')).toBeVisible();
  expect(await doneOf(page)).toEqual({ Z1: false, Z2: false, Z3: false }); // nothing is shown as done
  net.down = false;
  await inSheet(page, '[data-retry="S1|Z1"]').click();
  await expect(inSheet(page, '[data-walkrow="S1|Z1"]')).toContainText('Treated · Jordan Demo · 7:50 AM');
  await expect(inSheet(page, '[data-retry]')).toHaveCount(0);
  expect(tapCalls(calls)).toHaveLength(2);
  expect(tapCalls(calls)[1].body).toMatchObject({ site_id: 'S1', zone_id: 'Z1', state: 'treated', note: '' });
  await expect.poll(() => doneOf(page)).toEqual({ Z1: true, Z2: false, Z3: false });
});

test('map taps: off the posted Board the card shows who did what, with no buttons', async ({ page }) => {
  const w = tapWorld();
  w.posts = [boardPost({ lead: 'C01' }, {})]; // Jordan is not on it
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test')];
  await tiles(page);
  await nws(page);
  await openStorm(page, w);
  await page.click('#otherRoutes');
  await page.click('.shift-site [data-map="S1"]');
  await zoneSource(page);
  await tapAt(page, MID);
  await expect(inSheet(page, 'h2')).toContainText('Main entry');
  await expect(inSheet(page, '[data-walkrow="S1|Z1"]')).toContainText('Cleared · Alex Test');
  await expect(inSheet(page, '[data-walk]')).toHaveCount(0);
  await expect(inSheet(page, '[data-undo]')).toHaveCount(0);
  await expect.poll(() => doneOf(page)).toEqual({ Z1: true, Z2: false, Z3: false }); // a Storm tab map still shows what is done
});

// The card works out read-only itself: Matt can re-post while a map is open, and the Storm tab's own list is not
// drawn under a map, so nothing else would tell the card.
test('map taps: a re-post that drops Jordan while his map is open takes the buttons off the card', async ({ page }) => {
  const w = tapWorld();
  await stormMap(page, w);
  await tapAt(page, MID);
  await expect(inSheet(page, '[data-walk="S1|Z1"]')).toHaveCount(3);
  w.posts.push(boardPost({ lead: 'C01' }, {})); // the newest post: Alex leads N1, Jordan is on neither route
  await pollNow(page); // back on screen: the post is read again
  await expect(inSheet(page, '[data-walk]')).toHaveCount(0);
  await expect(inSheet(page, 'h2')).toContainText('Main entry');
});

test('map taps: a map opened from the Sites tab has no walk buttons and fades nothing', async ({ page }) => {
  const w = tapWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test')];
  await tiles(page);
  await openStorm(page, w, { token: 'tok-matt' });
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-map="S1"]');
  await zoneSource(page);
  await tapAt(page, MID);
  await expect(inSheet(page, 'h2')).toContainText('Main entry');
  await expect(inSheet(page, '[data-walkrow]')).toHaveCount(0);
  expect(await doneOf(page)).toEqual({ Z1: false, Z2: false, Z3: false });
});

// ---------------- walk on the map (Matt, 11/27/26) ----------------
// Matt: "I got this long list of all these different zones. And there's no way to learn them to which one's which."
// Every walk row in a Storm-tab list carries a small Map button (data-walkmap="<site>|<walk>"). One tap opens the site's
// map ON THAT WALK: fitted to its corners (48 px clear on every side, never closer than zoom 19, the site's own turn kept),
// outlined (the zones-focus layer's filter names its zones), and its card open with the walk's own buttons, drawn by the
// list's own code, so a tap there IS the list's tap. Back (the page's or the phone's) lands on the list at the same walk.
// A curb item outlines every curb line it covers. "Whole site" (a site with no zones) has no button, nor has the map's own card.
//
// The fit, on paper, at 320 x 700 (MapLibre's tiles are 512 px, so the world is 512 x 2^z px wide at zoom z):
//   the map box: 320 - 2 x 16 (main's padding) - 2 x 1 (its border) = 286 px wide; 62vh = 434 - 2 = 432 px tall.
//   Z1 Main entry, 30 m east x 10 m north at 61.2177 N (ring() takes metres with RE 6,371,000):
//     cos 61.2177 = 0.481483; 30 / (6,371,000 x 0.481483) rad = 0.000560345 deg of longitude.
//     wide: 286 - 96 = 190 px = 0.000560345 / 360 x 512 x 2^z  ->  2^z = 190 x 360 / (512 x 0.000560345) = 238,413  ->  z = 17.863
//     tall: 10 m is 0.0000899322 deg of latitude, x sec 61.2177 on the Mercator: 0.0000899322 x 2.07691 x pi / 180 / (2 pi) x 512 x 2^z
//           = 336 px gives z = 20.27. The width decides: zoom 17.863 (under the 19 cap); the walk is 190 px wide, 63.3 px tall.
//     centred: its west edge 48 px from the canvas's left, its east edge 48 px from its right; middle of the canvas at 143, 216.
const walkMapBtn = (page, key) => page.locator('[data-walkmap="' + key + '"]');
// The zones the outline names: the focus layer's filter is ['in', ['get', 'id'], ['literal', ids]].
const focusIds = (page) => page.evaluate(() => { const m = window.SnowMapView, f = m && m.getLayer('zones-focus') && m.getFilter('zones-focus'); return f ? f[2][1].slice().sort() : null; });
// A ring's corners on the map's canvas (px from its top left), and the canvas's own size.
const onCanvas = (page, rings) => page.evaluate((rs) => {
  const m = window.SnowMapView, c = m.getCanvas();
  return { w: c.clientWidth, h: c.clientHeight, zoom: m.getZoom(), bearing: m.getBearing(), pts: rs.flat().map((p) => { const q = m.project(p); return [q.x, q.y]; }) };
}, rings);
// The map has stopped moving (fitBounds with duration 0 still lands on the next frame).
const mapSettled = (page) => page.waitForFunction(() => window.SnowMapView && !window.SnowMapView.isMoving());

test("walk on map: a walk row's Map opens the site map on that walk, outlined, its card open; the tap there is the list's tap; Back lands on it", async ({ page }) => {
  await tiles(page);
  await nws(page);
  const calls = await openStorm(page, tapWorld());
  // PAC's two walks each have one; Ski trail (no touch) is never a walk.
  await expect(walkMapBtn(page, 'S1|Z1')).toBeVisible();
  await expect(walkMapBtn(page, 'S1|Z2')).toBeVisible();
  await expect(page.locator('[data-walkmap]')).toHaveCount(2);
  await expect(walkMapBtn(page, 'S1|Z1')).toHaveText('Map');
  await walkMapBtn(page, 'S1|Z1').click();
  await zoneSource(page);
  await expect.poll(() => focusIds(page)).toEqual(['Z1']);
  await expect(page.locator('#zonesheet')).toBeVisible();
  await expect(inSheet(page, 'h2')).toContainText('Main entry');
  expect(await inSheet(page, '[data-walk="S1|Z1"]').evaluateAll((els) => els.map((e) => e.dataset.state))).toEqual(['cleared', 'treated', 'problem']);
  await expect(inSheet(page, '[data-walkmap]')).toHaveCount(0); // the map's own card has no button to the map it is on
  // The outline is drawn over the zones' own lines: white, with a dark edge under it.
  const layers = await page.evaluate(() => window.SnowMapView.getStyle().layers.map((l) => l.id));
  expect(layers.slice(layers.indexOf('zones-line'))).toEqual(['zones-line', 'zones-focus-edge', 'zones-focus']);
  await inSheet(page, '[data-walk="S1|Z1"][data-state="cleared"]').click();
  await expect(inSheet(page, '[data-walkrow="S1|Z1"]')).toContainText('Cleared · Jordan Demo · 7:50 AM');
  expect(tapCalls(calls)).toHaveLength(1);
  expect(tapCalls(calls)[0].body).toMatchObject({ action: 'tapZone', site_id: 'S1', zone_id: 'Z1', state: 'cleared', note: '' });
  await page.click('#mapback');
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared · Jordan Demo · 7:50 AM');
  await expect(walkBtn(page, 'S1|Z1', 'cleared')).toHaveAttribute('aria-pressed', 'true');
});

test('walk on map: a site with no zones (Whole site) has no Map button on its walk', async ({ page }) => {
  await openStorm(page, tapWorld());
  await page.click('#otherRoutes'); // N2: TUDOR-TRANSIT, nothing drawn
  await expect(walkRow(page, 'S2|whole')).toBeVisible();
  await expect(walkMapBtn(page, 'S2|whole')).toHaveCount(0);
  await expect(walkMapBtn(page, 'S1|Z1')).toHaveCount(1); // and the other route's walks still have theirs
});

test('walk on map: at 320 px the map is fitted to the walk as worked on paper (512 px tiles), centred, under the zoom-19 cap', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await tiles(page);
  await nws(page);
  await openStorm(page, tapWorld());
  await walkMapBtn(page, 'S1|Z1').click();
  await zoneSource(page);
  await expect.poll(() => focusIds(page)).toEqual(['Z1']);
  await mapSettled(page);
  const z1 = tapWorld().zones.find((z) => z.id === 'Z1').ring;
  const c = await onCanvas(page, [z1]);
  expect([c.w, c.h]).toEqual([286, 432]);
  expect(c.zoom).toBeCloseTo(17.863, 2);
  expect(c.bearing).toBe(0);
  const xs = c.pts.map((p) => p[0]), ys = c.pts.map((p) => p[1]);
  expect(Math.min(...xs)).toBeCloseTo(48, 0);
  expect(Math.max(...xs)).toBeCloseTo(238, 0);   // 286 - 48
  expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(63.3, 0);
  expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo(216, 0);
  // The map sits right under the header, so the walk and its card's title show without a scroll.
  const gap = await page.evaluate(() => document.getElementById('mapbox').getBoundingClientRect().top - document.querySelector('header').getBoundingClientRect().bottom);
  expect(Math.abs(gap)).toBeLessThanOrEqual(1);
});

test("walk on map: a site Matt turned keeps its turn, and the walk is still all on the canvas", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await tiles(page);
  await nws(page);
  const w = tapWorld();
  w.sites = w.sites.map((s) => (s.id === 'S1' ? { ...s, map: { center: PAC, zoom: 18, bearing: 30 } } : s));
  await openStorm(page, w);
  await walkMapBtn(page, 'S1|Z1').click();
  await zoneSource(page);
  await expect.poll(() => focusIds(page)).toEqual(['Z1']);
  await mapSettled(page);
  const c = await onCanvas(page, [w.zones.find((z) => z.id === 'Z1').ring]);
  expect(c.bearing).toBeCloseTo(30, 6); // MapLibre's fitBounds turns the map back to north unless told the bearing
  for (const [x, y] of c.pts) {
    expect(x).toBeGreaterThan(8); expect(x).toBeLessThan(c.w - 8);
    expect(y).toBeGreaterThan(8); expect(y).toBeLessThan(c.h - 8);
  }
});

// A big site (Matt's hospital has dozens of walks): 22 sidewalk walks, 10 m x 4 m each, four to a row 14 m apart, rows 8 m apart.
//   Walk NN = zone W(NN), index i = NN - 1: (i % 4) x 14 m east and floor(i / 4) x 8 m north of PAC.
//   Walk 17 (i = 16): column 0, row 4: 0-10 m east, 32-36 m north.
//   The fit: 10 m is a third of Z1's 30 m, so the width alone would allow 17.863 + log2 3 = 17.863 + 1.585 = 19.448, past the cap:
//   zoom 19, where the walk is 190 / 2^0.448 = 190 / 1.364 = 139.3 px wide, centred on the canvas middle (143, 216).
const BIG_WALKS = () => Array.from({ length: 22 }, (_, i) => {
  const nn = String(i + 1).padStart(2, '0');
  const lng = PAC[0] + ((i % 4) * 14) / (RE * Math.cos(PAC[1] * DEGR)) / DEGR, lat = NORTH_OF_PAC(Math.floor(i / 4) * 8);
  return { id: 'W' + nn, site_id: 'S1', type: 'sidewalk', name: 'Walk ' + nn, priority: false, note: '', ring: ring(lng, lat, 10, 4), area_sqft: 431, rev: 1 };
});
test('walk on map: on a 22-walk site, Walk 17 opens on Walk 17 (zoom 19 cap), its tap lands, and the phone\'s Back returns to Walk 17 in the open list', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await tiles(page);
  await nws(page);
  const w = tapWorld(); w.zones = BIG_WALKS();
  const calls = await openStorm(page, w);
  // More than 8 walks: the site starts folded, and opens with one tap.
  await page.click('[data-showwalks="S1"]');
  await expect(page.locator('[data-walkrow^="S1|"]')).toHaveCount(22);
  await expect(page.locator('[data-walkmap^="S1|"]')).toHaveCount(22);
  await walkRow(page, 'S1|W17').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const before = await walkRow(page, 'S1|W17').evaluate((el) => ({ top: el.getBoundingClientRect().top, y: window.scrollY }));
  expect(before.y).toBeGreaterThan(500); // well down the list
  await walkMapBtn(page, 'S1|W17').click();
  await zoneSource(page);
  await expect.poll(() => focusIds(page)).toEqual(['W17']);
  await expect(inSheet(page, 'h2')).toContainText('Walk 17');
  await mapSettled(page);
  const c = await onCanvas(page, [w.zones.find((z) => z.id === 'W17').ring]);
  expect(c.zoom).toBeCloseTo(19, 6);
  const xs = c.pts.map((p) => p[0]), ys = c.pts.map((p) => p[1]);
  expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(139.3, 0);
  expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(143, 0);
  expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo(216, 0);
  await inSheet(page, '[data-walk="S1|W17"][data-state="treated"]').click();
  await expect(inSheet(page, '[data-walkrow="S1|W17"]')).toContainText('Treated · Jordan Demo · 7:50 AM');
  expect(tapCalls(calls).map((x) => x.body.zone_id)).toEqual(['W17']);
  // The page's ‹ Back. The tap made PAC's bar a line taller ("1 of 22 walks done", 22.6 px at 320 px), above Walk 17: the list
  // still lands with Walk 17 where it was on the screen, not where the old scroll would put it (22.6 px lower).
  const top17 = () => walkRow(page, 'S1|W17').evaluate((el) => el.getBoundingClientRect().top);
  await page.click('#mapback');
  await backSettled(page).catch(() => {}); // the map's step popped (the route stack under it is empty here)
  await expect(page.locator('#mapbox')).toHaveCount(0);
  await expect(page.locator('[data-walkrow^="S1|"]')).toHaveCount(22); // still open
  await expect(walkRow(page, 'S1|W17')).toContainText('Treated · Jordan Demo · 7:50 AM');
  await expect.poll(top17).toBeCloseTo(before.top, 0);
  await page.waitForTimeout(300);
  expect(Math.abs((await top17()) - before.top)).toBeLessThanOrEqual(2); // and it stays there
  // The phone's Back button, from the same walk again.
  await walkMapBtn(page, 'S1|W17').click();
  await zoneSource(page);
  await expect.poll(() => focusIds(page)).toEqual(['W17']);
  await page.goBack();
  await expect(page.locator('#mapbox')).toHaveCount(0);
  await expect(page.locator('[data-walkrow^="S1|"]')).toHaveCount(22);
  await expect.poll(top17).toBeCloseTo(before.top, 0);
  await page.waitForTimeout(300);
  expect(Math.abs((await top17()) - before.top)).toBeLessThanOrEqual(2);
});

// The phone's Back right after a tap on the map. The browser puts back, after the popstate the app lands the list in, the scroll
// it kept for the list's step: the scroll from before the Map tap. The tap made PAC's bar a line taller ("1 of 22 walks done",
// 22.6 px at 320 px) above Walk 17, so that old scroll would leave Walk 17 22.6 px lower than it sat. The app lands it again the
// frame after (landAgain), so it is where it was: before.top, within 2 px. (The test above taps, then Backs with the page's ‹ Back;
// its phone's Back comes after a second open with no tap, where the old scroll is right, so it cannot tell.)
test("walk on map: the phone's Back right after a tap on the map still lands on Walk 17", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await tiles(page);
  await nws(page);
  const w = tapWorld(); w.zones = BIG_WALKS();
  await openStorm(page, w);
  await page.click('[data-showwalks="S1"]');
  await expect(page.locator('[data-walkrow^="S1|"]')).toHaveCount(22);
  await walkRow(page, 'S1|W17').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const before = await walkRow(page, 'S1|W17').evaluate((el) => ({ top: el.getBoundingClientRect().top, y: window.scrollY }));
  expect(before.y).toBeGreaterThan(500);
  const top17 = () => walkRow(page, 'S1|W17').evaluate((el) => el.getBoundingClientRect().top);
  await walkMapBtn(page, 'S1|W17').click();
  await zoneSource(page);
  await expect.poll(() => focusIds(page)).toEqual(['W17']);
  await inSheet(page, '[data-walk="S1|W17"][data-state="treated"]').click();
  await expect(inSheet(page, '[data-walkrow="S1|W17"]')).toContainText('Treated · Jordan Demo · 7:50 AM');
  await page.goBack();
  await expect(page.locator('#mapbox')).toHaveCount(0);
  await expect(page.locator('[data-walkrow^="S1|"]')).toHaveCount(22);
  await expect.poll(top17).toBeCloseTo(before.top, 0);
  await page.waitForTimeout(300);
  expect(Math.abs((await top17()) - before.top)).toBeLessThanOrEqual(2);
});

// Two curb lines, one item (Curbs for the crew ticked): Z6 along Main entry's north edge (394 sq ft), Z7 along its south edge,
// the same 30 m x 1.2192 m = 394 sq ft. Together 2 x 98.5 = 197 ft, one item under 2,000 ft: "Curbs: clear 4 ft back (about 200 ft)".
const CURB_Z7 = { ...CURB_Z6, id: 'Z7', name: 'Curb - south', ring: ring(PAC[0], NORTH_OF_PAC(-1.2192), 30, 1.2192) };
test('walk on map: a curb item outlines every curb line it covers, and its card carries the item', async ({ page }) => {
  await tiles(page);
  await nws(page);
  const w = crewCurbsOn(tapWorld([CURB_Z6, CURB_Z7]), 'S1');
  await openStorm(page, w);
  await expect(walkRow(page, 'S1|curbs-1')).toContainText('Curbs: clear 4 ft back (about 200 ft)');
  await walkMapBtn(page, 'S1|curbs-1').click();
  await zoneSource(page);
  await expect.poll(() => focusIds(page)).toEqual(['Z6', 'Z7']);
  await expect(inSheet(page, '[data-walkrow="S1|curbs-1"]')).toContainText('Curbs: clear 4 ft back (about 200 ft)');
  await mapSettled(page);
  const c = await onCanvas(page, [CURB_Z6.ring, CURB_Z7.ring]);
  for (const [x, y] of c.pts) { expect(x).toBeGreaterThan(40); expect(x).toBeLessThan(c.w - 40); expect(y).toBeGreaterThan(40); expect(y).toBeLessThan(c.h - 40); }
});

// Matt's Q2 (11/27/26): "Outline + dim the others": only that walk stays in full colour. On this map a faded walk already means
// DONE, so the dim is not a fade: the other walks still to do turn GREY (fill #808080 at 0.2, line #a0a0a0 at 0.8), and a done walk
// keeps exactly its done fade (its own colour, fill 0.12, line 0.4). The walk asked about is full strength (fill 0.35, line 1) even
// once it is done. Lifted (a tap on another zone, a tap on the map away from every zone, leaving the map): the paint is the
// map's own again, the very expressions the map taps test pins.
// Read through MapLibre's own evaluation of each layer's paint for one feature, so it is what the map paints, not what was asked.
//   PAC: Z1 Main entry (sidewalk #1c6fb0 = 28,111,176), Z2 Heated walk (heated #d62828 = 214,40,40), Z3 Ski trail (no touch #e0218a).
const paintOf = (page, id) => page.evaluate((zid) => {
  const m = window.SnowMapView, f = m.getSource('zones')._data.features.find((x) => x.properties.id === zid);
  const feat = { type: 3, properties: f.properties };
  const ev = (layer, prop) => { const v = m.style._layers[layer].paint.get(prop).evaluate(feat, {}); return typeof v === 'number' ? v : [Math.round(v.r * 255), Math.round(v.g * 255), Math.round(v.b * 255)].join(','); };
  return { fill: ev('zones-fill', 'fill-color'), fillOp: ev('zones-fill', 'fill-opacity'), line: ev('zones-line', 'line-color'), lineOp: ev('zones-line', 'line-opacity') };
}, id);
const ORIGINAL_PAINT = (page) => page.evaluate(() => ['zones-fill|fill-color', 'zones-fill|fill-opacity', 'zones-new-concrete|fill-opacity', 'zones-line|line-color', 'zones-line|line-opacity']
  .map((k) => { const [l, p] = k.split('|'); return window.SnowMapView.getPaintProperty(l, p); }));
const PAC_DEFAULT_PAINT = [
  ['match', ['get', 'type'], 'sidewalk', '#1c6fb0', 'hand', '#d98c00', 'heated', '#d62828', 'storage', '#7d5ba6', 'no_touch', '#e0218a', '#888888'],
  ['case', ['==', ['get', 'done'], true], 0.12, 0.35],
  ['case', ['==', ['get', 'done'], true], 0.3, 1],
  ['match', ['get', 'type'], 'sidewalk', '#1c6fb0', 'hand', '#d98c00', 'heated', '#d62828', 'storage', '#7d5ba6', 'no_touch', '#e0218a', '#888888'],
  ['case', ['==', ['get', 'done'], true], 0.4, 1],
];
test('walk on map: the other walks go grey while the walk is up, a done walk keeps its done fade, and a tap on another zone brings the map back exactly', async ({ page }) => {
  await tiles(page);
  await nws(page);
  const w = tapWorld();
  w.log = [logRow(1, 'S1', 'Z2', 'checked', 'Alex Test')]; // Heated walk is done
  await openStorm(page, w);
  await walkMapBtn(page, 'S1|Z1').click();
  await zoneSource(page);
  await expect.poll(() => focusIds(page)).toEqual(['Z1']);
  // Z1 asked about: its own blue, full. Z2 done: its own red, the done fade. Z3 still to do: grey.
  await expect.poll(() => paintOf(page, 'Z1')).toEqual({ fill: '28,111,176', fillOp: 0.35, line: '28,111,176', lineOp: 1 });
  expect(await paintOf(page, 'Z2')).toEqual({ fill: '214,40,40', fillOp: 0.12, line: '214,40,40', lineOp: 0.4 });
  expect(await paintOf(page, 'Z3')).toEqual({ fill: '128,128,128', fillOp: 0.2, line: '160,160,160', lineOp: 0.8 });
  // Cleared from the card: Z1 is done now, and stays full while it is the walk asked about (its tick says done).
  await inSheet(page, '[data-walk="S1|Z1"][data-state="cleared"]').click();
  await expect(page.locator('.zone-mark[data-zone="Z1"]')).toHaveText('✓');
  await expect.poll(() => doneOf(page)).toEqual({ Z1: true, Z2: true, Z3: false });
  expect(await paintOf(page, 'Z1')).toEqual({ fill: '28,111,176', fillOp: 0.35, line: '28,111,176', lineOp: 1 });
  // Another zone tapped: no outline, no grey, the map's own paint; Z1 now fades as done.
  await tapAt(page, ON_SKI);
  await expect(inSheet(page, 'h2')).toContainText('Ski trail');
  await expect.poll(() => focusIds(page)).toEqual([]);
  expect(await ORIGINAL_PAINT(page)).toEqual(PAC_DEFAULT_PAINT);
  await expect.poll(() => paintOf(page, 'Z1')).toEqual({ fill: '28,111,176', fillOp: 0.12, line: '28,111,176', lineOp: 0.4 });
  expect(await paintOf(page, 'Z3')).toEqual({ fill: '224,33,138', fillOp: 0.35, line: '224,33,138', lineOp: 1 });
});

test('walk on map: a tap on the map away from every zone lifts the outline and the grey, and leaves the card', async ({ page }) => {
  await tiles(page);
  await nws(page);
  await openStorm(page, tapWorld());
  await walkMapBtn(page, 'S1|Z1').click();
  await zoneSource(page);
  await expect.poll(() => paintOf(page, 'Z3')).toEqual({ fill: '128,128,128', fillOp: 0.2, line: '160,160,160', lineOp: 0.8 });
  // 60 m west of PAC: the nearest zone (Z1, at 0 m) is 60 m = ~400 px away at zoom 18, far past the 20 px reach.
  await tapAt(page, [PAC[0] - 60 / (RE * Math.cos(PAC[1] * DEGR)) / DEGR, PAC[1] + 0.00004]);
  await expect.poll(() => focusIds(page)).toEqual([]);
  expect(await ORIGINAL_PAINT(page)).toEqual(PAC_DEFAULT_PAINT);
  await expect(inSheet(page, 'h2')).toContainText('Main entry'); // the card stays: its buttons are still to hand
});

test('walk on map: leaving the map lifts it: the site\'s own Map opens with no outline and no grey', async ({ page }) => {
  await tiles(page);
  await nws(page);
  await openStorm(page, tapWorld());
  await walkMapBtn(page, 'S1|Z1').click();
  await zoneSource(page);
  await expect.poll(() => focusIds(page)).toEqual(['Z1']);
  await page.click('#mapback');
  await page.click('.shift-site [data-map="S1"]');
  await zoneSource(page);
  expect(await focusIds(page)).toEqual([]);
  expect(await ORIGINAL_PAINT(page)).toEqual(PAC_DEFAULT_PAINT);
  await expect(page.locator('#zonesheet')).toBeHidden(); // no card until a zone is tapped, as before
});

test("walk on map: Matt's Edit map on a walk's map lifts the outline and the grey: he edits the map as it is", async ({ page }) => {
  await tiles(page);
  await nws(page);
  await openStorm(page, tapWorld(), { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await walkMapBtn(page, 'S1|Z1').click();
  await zoneSource(page);
  await expect.poll(() => focusIds(page)).toEqual(['Z1']);
  await expect(page.locator('#mapedit')).toBeEnabled();
  await page.click('#mapedit');
  await expect(page.locator('#ed_new')).toBeVisible();
  await expect.poll(() => focusIds(page)).toEqual([]);
  expect(await ORIGINAL_PAINT(page)).toEqual(PAC_DEFAULT_PAINT);
});

test('walk on map: tapping another zone on the map moves the card there and takes the outline off', async ({ page }) => {
  await tiles(page);
  await nws(page);
  await openStorm(page, tapWorld());
  await walkMapBtn(page, 'S1|Z1').click();
  await zoneSource(page);
  await expect.poll(() => focusIds(page)).toEqual(['Z1']);
  await tapAt(page, ON_HEATED);
  await expect(inSheet(page, 'h2')).toContainText('Heated walk');
  await expect.poll(() => focusIds(page)).toEqual([]);
  // Back on Main entry by a tap on the map: its card, no outline (the outline is the list's question, now answered).
  await tapAt(page, MID);
  await expect(inSheet(page, 'h2')).toContainText('Main entry');
  expect(await focusIds(page)).toEqual([]);
});

// Outlines on demand (10/11/26): a map draws what this phone kept and asks the server meanwhile. Here the kept copy has Main
// entry only; Heated walk's outline comes with the reply (held 1 s), and only then can it be outlined and its card shown.
test('walk on map: a walk this phone has not kept yet is outlined, with its card, once the reply brings its outline', async ({ page }) => {
  await tiles(page);
  await nws(page);
  const w = tapWorld();
  const kept = JSON.stringify({ v: 1, sites: { S1: { at: '2026-10-03T06:00:00.000Z', rings: { Z1: w.zones.find((z) => z.id === 'Z1').ring } } } });
  await page.addInitScript((k) => localStorage.setItem('snow-outlines', k), kept);
  await openStorm(page, w, { delay: { getZones: 1000 } });
  await walkMapBtn(page, 'S1|Z2').click();
  await expect(page.locator('#mapbox canvas')).toHaveCount(1); // the kept copy draws at once
  await expect.poll(() => focusIds(page)).toEqual(['Z2']);
  await expect(inSheet(page, 'h2')).toContainText('Heated walk');
  expect(await inSheet(page, '[data-walk="S1|Z2"]').evaluateAll((els) => els.map((e) => e.dataset.state))).toEqual(['checked', 'problem']);
});

test("walk on map: Matt's route drill-in has the button too, and his tap there is saved", async ({ page }) => {
  await tiles(page);
  await nws(page);
  const calls = await openStorm(page, tapWorld(), { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await walkMapBtn(page, 'S1|Z2').click();
  await zoneSource(page);
  await expect.poll(() => focusIds(page)).toEqual(['Z2']);
  await inSheet(page, '[data-walk="S1|Z2"][data-state="checked"]').click();
  await expect.poll(() => tapCalls(calls).length).toBe(1);
  expect(tapCalls(calls)[0].body).toMatchObject({ site_id: 'S1', zone_id: 'Z2', state: 'checked' });
  await page.click('#mapback');
  await expect(page.locator('#liveBack')).toBeVisible(); // still in the route he opened
  await expect(walkBtn(page, 'S1|Z2', 'checked')).toHaveAttribute('aria-pressed', 'true');
});

test('walk on map: at 320 px a long walk name wraps beside its button, nothing runs off the side', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const w = tapWorld();
  w.zones = w.zones.map((z) => (z.id === 'Z1' ? { ...z, name: 'North sidewalk from the emergency doors to the parking garage stairs' } : z));
  await openStorm(page, w);
  await expect(walkMapBtn(page, 'S1|Z1')).toBeVisible(); // measured once the Storm tab has drawn it
  const m = await walkRow(page, 'S1|Z1').evaluate((row) => {
    const b = row.querySelector('[data-walkmap]').getBoundingClientRect(), r = row.getBoundingClientRect(), n = row.querySelector('.walk-name span').getBoundingClientRect();
    return { bRight: b.right, rRight: r.right, bH: b.height, bW: b.width, nameRight: n.right, bLeft: b.left, over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  expect(m.over).toBeLessThanOrEqual(0);
  expect(m.bRight).toBeLessThanOrEqual(m.rRight + 0.5);
  expect(m.bH).toBeGreaterThanOrEqual(36);           // a gloved thumb's target
  expect(m.nameRight).toBeLessThanOrEqual(m.bLeft);  // the name wraps beside it, never under it
});

test('walk on map: Spanish: the button reads Mapa', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await openStorm(page, tapWorld());
  await expect(walkMapBtn(page, 'S1|Z1')).toHaveText('Mapa');
});

// ---------------- final review fixes (10/3/26) ----------------
// A post with Jordan (C03) as the member of one route only (Alex leads both, as in POST).
const postWith = (id, shift, jordanOn) => ({ ...POST, id, shift, posted_at: '2026-10-03T15:00:00.000Z',
  routes: POST.routes.map((r) => ({ ...r, members: r.id === jordanOn ? ['C03'] : [] })) });
const getPosts = (calls) => calls.filter((c) => c.body.action === 'getPost');

// F1: the Storm tab used to read the post only from bootstrap (or a visit to Tonight).
test('the Storm tab picks up a re-post: on entering the tab, every third poll, and back on screen', async ({ page }) => {
  // Bootstrap's post P1 has Jordan on N1 (PAC). Each re-post is read by a different trigger:
  //   P2 (Jordan on N2) lands while he is on Tonight   -> tapping Storm fetches it at once;
  //   P3 (Jordan on N1) lands on the Storm tab          -> ticks 1 and 2 (20 s, 40 s) do not fetch it,
  //                                                        tick 3 (60 s) does: one getPost more;
  //   P4 (Jordan on N2)                                 -> the app coming back on screen fetches it.
  // His own route is drawn open; the other one is behind "Other routes" (not opened here).
  const w = stormWorld();
  w.posts = [postWith('P1', 'night-2026-10-02', 'R1')];
  const calls = await open(page, { token: 'tok-jordan', snow: fakeSnow(w), clockAt: STORM_CLOCK });
  await expect(page.locator('nav [data-tab="tonight"][aria-current="page"]')).toBeVisible();
  w.posts.push(postWith('P2', 'night-2026-10-02', 'R2'));
  await page.click('nav [data-tab="storm"]');
  await expect(walkBtn(page, 'S2|whole', 'cleared')).toBeVisible();
  await expect(walkRow(page, 'S1|Z1')).toHaveCount(0);
  const before = getPosts(calls).length;
  w.posts.push(postWith('P3', 'night-2026-10-02', 'R1'));
  await page.clock.runFor(40000);
  await page.waitForTimeout(300);
  expect(getPosts(calls)).toHaveLength(before);
  await expect(walkBtn(page, 'S2|whole', 'cleared')).toBeVisible(); // still P2
  await page.clock.runFor(20000);
  await expect(walkBtn(page, 'S1|Z1', 'cleared')).toBeVisible();
  await expect(walkRow(page, 'S2|whole')).toHaveCount(0);
  expect(getPosts(calls)).toHaveLength(before + 1);
  w.posts.push(postWith('P4', 'night-2026-10-02', 'R2'));
  await pollNow(page);
  await expect(walkBtn(page, 'S2|whole', 'cleared')).toBeVisible();
  await expect(walkRow(page, 'S1|Z1')).toHaveCount(0);
});

test('after 9 AM a new day post shows the day route without visiting Tonight', async ({ page }) => {
  // 8:59:30 AM: the night post (night-2026-10-02) has Jordan on N1. Matt posts the day shift
  // (day-2026-10-03) with Jordan on N2. Ticks at about 8:59:50, 9:00:10, 9:00:30; the third reads the
  // post. From 9:00 the night post is stale, so without that read Jordan would be told he is on no
  // route until he happened to open Tonight. The 9 AM rule itself is unchanged.
  const w = stormWorld();
  w.posts = [postWith('P1', 'night-2026-10-02', 'R1')];
  await openStorm(page, w, { clockAt: '2026-10-03T08:59:30-08:00' });
  await expect(walkBtn(page, 'S1|Z1', 'cleared')).toBeVisible();
  w.posts.push(postWith('P2', 'day-2026-10-03', 'R2'));
  await page.clock.runFor(60000);
  await expect(walkBtn(page, 'S2|whole', 'cleared')).toBeVisible();
  await expect(page.locator('h2.shift-route', { hasText: 'Your route' })).toContainText('N2');
  await expect(page.locator('main')).not.toContainText("You're not on a route this shift");
  await expect(page.locator('nav [data-tab="storm"][aria-current="page"]')).toBeVisible(); // never left Storm
});

// F2: a request that never answers used to hang the walk (and the polling) for good.
test('a tap the server never answers says not saved after 45 s, with Retry', async ({ page }) => {
  // Apps Script waits up to 25 s for its lock, so 45 s with no answer means it is not coming.
  const net = { hang: true };
  const calls = await openStorm(page, stormWorld(), { hangIf: (b) => net.hang && b.action === 'tapZone' });
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await walkBtn(page, 'S1|Z1', 'cleared').click();
  await expect(walkRow(page, 'S1|Z1')).toHaveAttribute('aria-busy', 'true');
  await page.clock.runFor(44000);
  await page.waitForTimeout(300);
  await expect(walkRow(page, 'S1|Z1')).toHaveAttribute('aria-busy', 'true'); // 44 s: still waiting
  await expect(page.locator('[data-retry="S1|Z1"]')).toHaveCount(0);
  await page.clock.runFor(1000);
  const fail = page.locator('[data-walkrow="S1|Z1"] .walk-fail');
  await expect(fail).toBeVisible();
  await expect(fail).toContainText('Not saved: no signal');
  await expect(page.locator('[data-retry="S1|Z1"]')).toBeVisible();
  await expect(walkRow(page, 'S1|Z1')).not.toHaveAttribute('aria-busy', 'true');
  await expect(walkRow(page, 'S1|Z1')).not.toContainText('Jordan Demo'); // nothing shown as done
  net.hang = false;
  await page.click('[data-retry="S1|Z1"]');
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared · Jordan Demo · 7:50 AM');
  expect(tapCalls(calls)).toHaveLength(2);
});

test('a poll the server never answers does not stop the polls after it', async ({ page }) => {
  // Poll 1 answers (entering the tab). Poll 2 (the 20 s tick) never answers. The ticks at 40 s and
  // 60 s find it still running and ask nothing. Its 45 s timeout ends it at 65 s; the 80 s tick asks
  // again (poll 3) and brings Alex's tap.
  const net = { hang: false };
  const w = stormWorld();
  const calls = await openStorm(page, w, { hangIf: (b) => net.hang && b.action === 'getShiftLog' });
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  expect(shiftCalls(calls)).toHaveLength(2);   // a crew phone's first screen is Tonight, which read the shift log once for the shift card (times, 11/11/26): that read is call 1 and the Storm tab's first poll is call 2
  net.hang = true;
  await page.clock.runFor(20000);
  await expect.poll(() => shiftCalls(calls).length).toBe(3);
  net.hang = false;
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test')];
  await page.clock.runFor(40000);
  await page.waitForTimeout(300);
  expect(shiftCalls(calls)).toHaveLength(3);
  await page.clock.runFor(20000);
  await expect.poll(() => shiftCalls(calls).length).toBe(4);
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared · Alex Test');
});

// F4: zones came only from bootstrap, so a site Matt drew mid-storm refused every Whole-site tap.
test('a zone Matt draws mid-storm replaces Whole site after the refused tap', async ({ page }) => {
  // TUDOR-TRANSIT (S2) had no zones at bootstrap: one Whole-site walk. Matt draws "Front walk" (Z9,
  // sidewalk) there. With a drawn zone the site has no whole walk, so the server refuses Jordan's
  // Whole-site tap ("That zone is not walked at this site") and writes nothing. The phone reloads the
  // zones once and shows Front walk instead, and says the tap was not saved.
  const w = stormWorld();
  const calls = await openStorm(page, w);
  await page.click('#otherRoutes');
  await expect(walkBtn(page, 'S2|whole', 'cleared')).toBeVisible();
  w.zones = [...w.zones, { id: 'Z9', site_id: 'S2', type: 'sidewalk', name: 'Front walk', rev: 1 }];
  await walkBtn(page, 'S2|whole', 'cleared').click();
  await expect(walkBtn(page, 'S2|Z9', 'cleared')).toBeVisible();
  await expect(walkRow(page, 'S2|whole')).toHaveCount(0);
  await expect(page.locator('#toast')).toBeVisible();
  await expect(page.locator('#toast')).toContainText('TUDOR-TRANSIT');
  await expect(page.locator('#toast')).toContainText('Not saved');
  expect(calls.filter((c) => c.body.action === 'getZones')).toHaveLength(1);
  expect(w.log || []).toHaveLength(0);
  await walkBtn(page, 'S2|Z9', 'cleared').click();
  await expect(walkRow(page, 'S2|Z9')).toContainText('Cleared · Jordan Demo · 7:50 AM');
  expect(tapCalls(calls).at(-1).body).toMatchObject({ site_id: 'S2', zone_id: 'Z9', state: 'cleared' });
});

test('coming back on screen reloads the zones', async ({ page }) => {
  // Matt archives Main entry (Z1) at PAC while Jordan's phone is in his pocket. Back on screen:
  // that walk is gone and Heated walk (Z2) is still there.
  const w = stormWorld();
  const calls = await openStorm(page, w);
  await expect(walkRow(page, 'S1|Z1')).toBeVisible();
  w.zones = w.zones.map((z) => (z.id === 'Z1' ? { ...z, archived: true, rev: 2 } : z));
  await pollNow(page);
  await expect(walkRow(page, 'S1|Z1')).toHaveCount(0);
  await expect(walkRow(page, 'S1|Z2')).toBeVisible();
  expect(calls.filter((c) => c.body.action === 'getZones')).toHaveLength(1);
});

// F5: the card's save answered into whatever dialog was open by then.
test('a slow card save, cancelled, never closes or writes into the next card', async ({ page }) => {
  // Card A (PAC) saves slowly; Jordan cancels it, opens card B (TUDOR-TRANSIT), types, and taps Save
  // while A is still on its way: B says so and sends nothing. Then A lands: B stays open with its
  // typing and no word from A in it (a toast about A is fine only if it names PAC). Then B saves.
  const w = stormWorld();
  const calls = await openStorm(page, w, { delay: { saveVisit: 2000 } });
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await openCard(page, 'S1');
  await page.fill('#vc_depth', '2');
  await page.click('#vc_save');
  await page.click('#dlgClose');
  await expect(page.locator('#dlg')).toBeHidden();
  await page.click('#otherRoutes');
  await openCard(page, 'S2');
  await page.fill('#vc_depth', '7');
  await page.fill('#vc_mat', 'sand, 1 bag');
  await page.click('#vc_save');
  await expect(page.locator('#vc_err')).toBeVisible();
  await expect(page.locator('#vc_err')).toHaveText('Still saving the last card… try again in a moment');
  expect(visitCalls(calls)).toHaveLength(1);
  // A lands.
  await expect.poll(async () => (await phoneState(page)).visits.map((r) => r.id)).toEqual(['V-1']);
  await page.waitForTimeout(300);
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#dlgIn h2')).toHaveText('Site card: TUDOR-TRANSIT');
  await expect(page.locator('#vc_depth')).toHaveValue('7');
  await expect(page.locator('#vc_mat')).toHaveValue('sand, 1 bag');
  await expect(page.locator('#vc_err')).toHaveText(''); // the "still saving" note is gone, and A wrote nothing here
  if (await page.locator('#toast').isVisible()) await expect(page.locator('#toast')).toContainText('PAC');
  await page.click('#vc_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(visitCalls(calls)).toHaveLength(2);
  expect(visitCalls(calls)[1].body).toMatchObject({ site_id: 'S2', depth_in: 7, materials_used: 'sand, 1 bag' });
  expect(w.visits.map((v) => v.site_id)).toEqual(['S1', 'S2']);
});

test('a cancelled card whose save fails says so by name, not inside the next card', async ({ page }) => {
  // Same sequence, but Matt ends the storm before A lands: A is refused. B must not show A's
  // refusal; the toast names PAC.
  const w = stormWorld();
  await openStorm(page, w, { delay: { saveVisit: 2000 } });
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await openCard(page, 'S1');
  w.storms.push({ id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: '2026-10-03T07:40:00.000-08:00', by_name: 'Matthew' });
  await page.click('#vc_save');
  await page.click('#dlgClose');
  await page.click('#otherRoutes');
  await openCard(page, 'S2');
  await page.fill('#vc_depth', '7');
  await expect(page.locator('#toast')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('#toast')).toContainText('PAC');
  await expect(page.locator('#toast')).toContainText('No storm is open');
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#vc_err')).toHaveText('');
  await expect(page.locator('#vc_depth')).toHaveValue('7');
});

// ---------------- route sheets (sub-project 5, 10/3/26) ----------------
// A truck per route and shift (newest row wins), unit numbers on a site, the Print
// view (every sheet, one per page) and the Sheets status line.
// The storm clock above (7:30 AM on 10/3) is still the night of 10/2, and the fake
// files every row there, so a truck set in these tests belongs to this shift.
const SHIFT = 'night-2026-10-02';
const truckRow = (n, routeId, truck, by = 'Matthew', byKey = 'admin') => ({ id: 'T-' + n, seq: n, route_id: routeId, shift_id: SHIFT, truck, by_key: byKey, by_name: by, at: at('06:10') });
const truckCalls = (calls) => calls.filter((c) => c.body.action === 'setTruck');
// The post of this shift: N1 led by Alex (C01) with Jordan, N2 led by Alex. `o.R1` / `o.R2` override a route's fields.
const postOf = (o = {}) => ({ ...POST, shift: SHIFT, routes: [
  { id: 'R1', name: 'N1', sites: [{ id: 'S1', name: 'PAC' }], lead: 'C01', members: ['C03'], truck: null, ...(o.R1 || {}) },
  { id: 'R2', name: 'N2', sites: [{ id: 'S2', name: 'TUDOR-TRANSIT' }], lead: 'C01', members: [], truck: null, ...(o.R2 || {}) }] });
// The window's print dialog is not opened in a test: count the asks instead.
const stubPrint = (page) => page.addInitScript(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });

test("Matt sets a route's truck on the Board and it is sent", async ({ page }) => {
  // The storm clock (7:30 AM on 10/3) has the post for the night of 10/2 current, but the day and night of
  // 10/3 are on offer too, so the Board asks (10/4/26); Matt picks the night of 10/2, the post's own.
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(stormWorld()), clockAt: STORM_CLOCK });
  await page.click('nav [data-tab="board"]');
  await expect(page.locator('#truckshift')).toHaveText('Trucks: Save asks which shift');
  // Blank until someone sets it: never a made-up truck.
  await expect(page.locator('[data-truckinput="R1"]')).toHaveValue('');
  await expect(page.locator('[data-truckinput="R2"]')).toHaveValue('');
  await page.fill('[data-truckinput="R1"]', ' T-14 ');
  await page.click('[data-settruck="R1"]');
  await page.click('[data-shift="' + SHIFT + '"]');
  await expect(page.locator('#truckshift')).toHaveText('Trucks for Night of 10/2');
  await expect.poll(() => truckCalls(calls).length).toBe(1);
  // The phone names the route, the truck and the shift (the current post's); the server stamps who and when.
  expect(Object.keys(truckCalls(calls)[0].body).sort()).toEqual(['action', 'route_id', 'shift', 'token', 'truck']);
  expect(truckCalls(calls)[0].body).toMatchObject({ route_id: 'R1', truck: 'T-14', shift: SHIFT }); // trimmed
  await expect(page.locator('[data-truckinput="R1"]')).toHaveValue('T-14');
  // Any route: N2 too, and N1 keeps its own.
  await page.fill('[data-truckinput="R2"]', 'T-9');
  await page.click('[data-settruck="R2"]');
  await expect.poll(() => truckCalls(calls).length).toBe(2);
  expect(truckCalls(calls)[1].body).toMatchObject({ route_id: 'R2', truck: 'T-9', shift: SHIFT });
  await expect(page.locator('[data-truckinput="R1"]')).toHaveValue('T-14');
  await expect(page.locator('[data-truckinput="R2"]')).toHaveValue('T-9');
});

// Final review C1. 4 PM on 10/3, no storm, no night_on: the shift running is the DAY of 10/3. Matt posted
// the night of 10/3 at 3:30 and sets N1's truck for it. Worked by hand: the Board sends shift
// night-2026-10-03 (the current post's), the server files it there, and every screen shows that
// shift's truck: the Board box keeps T-14 after the save, and Matt's live view says "Truck: T-14".
// (Shown for the running day shift instead, both would be blank: the bug.)
const NIGHT3 = 'night-2026-10-03';
const AT_4PM = '2026-10-03T16:00:00-08:00';
test('a truck set at 4 PM for the posted night is sent with that shift and shown after the save', async ({ page }) => {
  const w = stormWorld();
  w.storms = [];
  w.clock = '2026-10-03T16:00:30.000-08:00';
  w.posts = [{ ...postOf(), shift: NIGHT3, posted_at: '2026-10-03T15:30:00.000-08:00' }];
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: AT_4PM });
  await page.click('nav [data-tab="board"]');
  await expect(page.locator('#truckshift')).toHaveText('Trucks for Night of 10/3');
  await page.fill('[data-truckinput="R1"]', 'T-14');
  await page.click('[data-settruck="R1"]');
  await expect.poll(() => truckCalls(calls).length).toBe(1);
  expect(truckCalls(calls)[0].body).toMatchObject({ route_id: 'R1', truck: 'T-14', shift: NIGHT3 });
  await expect(page.locator('#dlg')).toBeHidden();                       // a current post: nothing to ask
  expect(w.trucks.map((t) => [t.route_id, t.shift_id, t.truck])).toEqual([['R1', NIGHT3, 'T-14']]);
  await expect(page.locator('#toast')).toBeVisible();
  await expect(page.locator('[data-truckinput="R1"]')).toHaveValue('T-14');
  await page.click('nav [data-tab="storm"]');
  await expect(page.locator('[data-liveroute="R1"] [data-truckrow="R1"]')).toHaveText('Truck: T-14');
  await expect(page.locator('[data-liveroute="R2"] [data-truckrow="R2"]')).toHaveText('Truck: —');
});

test('with no current post, the Board asks once which shift its trucks are for', async ({ page }) => {
  // 4 PM on 10/3, nothing posted. The first Save asks (the shifts on offer at 4 PM: Day of 10/3, Night of
  // 10/3, none picked); Matt picks the night. The second route's Save does not ask again.
  const w = stormWorld();
  w.storms = []; w.posts = [];
  w.clock = '2026-10-03T16:00:30.000-08:00';
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: AT_4PM });
  await page.click('nav [data-tab="board"]');
  await expect(page.locator('#truckshift')).toHaveText('Trucks: nothing is posted, so Save asks which shift');
  await page.fill('[data-truckinput="R1"]', 'T-14');
  await page.click('[data-settruck="R1"]');
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('.shiftpick [data-shift]')).toHaveText(['Day of 10/3', 'Night of 10/3']);
  await expect(page.locator('.shiftpick [aria-pressed="true"]')).toHaveCount(0);
  expect(truckCalls(calls)).toHaveLength(0);                             // nothing is sent before the pick
  await page.click('[data-shift="' + NIGHT3 + '"]');
  await expect.poll(() => truckCalls(calls).length).toBe(1);
  expect(truckCalls(calls)[0].body).toMatchObject({ route_id: 'R1', truck: 'T-14', shift: NIGHT3 });
  await expect(page.locator('#truckshift')).toHaveText('Trucks for Night of 10/3');
  await expect(page.locator('[data-truckinput="R1"]')).toHaveValue('T-14');
  await page.fill('[data-truckinput="R2"]', 'T-9');
  await page.click('[data-settruck="R2"]');
  await expect.poll(() => truckCalls(calls).length).toBe(2);
  await expect(page.locator('#dlg')).toBeHidden();
  expect(truckCalls(calls)[1].body).toMatchObject({ route_id: 'R2', truck: 'T-9', shift: NIGHT3 });
  await expect(page.locator('[data-truckinput="R2"]')).toHaveValue('T-9');
  await expect(page.locator('[data-truckinput="R1"]')).toHaveValue('T-14');
});

// Truck shift fix (10/4/26). In the afternoon the DAY post is still current, but Matt is planning TONIGHT:
// filing his trucks under the post's shift put them on the day sheet and left tonight's blank. So when a
// later shift is on offer, the Board asks Day or Night (from the post's shift on; none pre-picked), and
// Change re-opens the same question. The pick lasts until reload, never stored.
const DAY3 = 'day-2026-10-03';
const dayPostWorld = (clock) => {
  const w = stormWorld();
  w.storms = [];
  w.clock = clock;
  w.posts = [{ ...postOf(), shift: DAY3, posted_at: '2026-10-03T09:30:00.000-08:00' }];
  return w;
};
const pickerLabels = (page) => page.locator('.shiftpick [data-shift]');

test('a day post at 4 PM: Save asks Day or Night and Night files the truck under tonight', async ({ page }) => {
  // 4:00 PM on 10/3. Day post of 10/3 current. Shifts on offer: Day of 10/3, Night of 10/3 (both at or after
  // the post's day). Night is LATER than the post's shift, so Save must ask, offering exactly those two.
  const w = dayPostWorld('2026-10-03T16:00:30.000-08:00');
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: AT_4PM });
  await page.click('nav [data-tab="board"]');
  await expect(page.locator('#truckshift')).toHaveText('Trucks: Save asks which shift');
  await page.fill('[data-truckinput="R1"]', 'T-14');
  await page.click('[data-settruck="R1"]');
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(pickerLabels(page)).toHaveText(['Day of 10/3', 'Night of 10/3']);
  await expect(page.locator('.shiftpick [aria-pressed="true"]')).toHaveCount(0);   // none pre-picked
  expect(truckCalls(calls)).toHaveLength(0);                                       // nothing sent before the pick
  await page.click('[data-shift="' + NIGHT3 + '"]');
  await expect.poll(() => truckCalls(calls).length).toBe(1);
  expect(truckCalls(calls)[0].body).toMatchObject({ route_id: 'R1', truck: 'T-14', shift: NIGHT3 });
  expect(w.trucks.map((t) => [t.route_id, t.shift_id, t.truck])).toEqual([['R1', NIGHT3, 'T-14']]);
  await expect(page.locator('#truckshift')).toHaveText('Trucks for Night of 10/3');
  await expect(page.locator('[data-truckinput="R1"]')).toHaveValue('T-14');
  // A second Save does not ask again.
  await page.fill('[data-truckinput="R2"]', 'T-9');
  await page.click('[data-settruck="R2"]');
  await expect.poll(() => truckCalls(calls).length).toBe(2);
  await expect(page.locator('#dlg')).toBeHidden();
  expect(truckCalls(calls)[1].body).toMatchObject({ route_id: 'R2', truck: 'T-9', shift: NIGHT3 });
  // The pick is never stored: after a reload the Board asks again.
  await page.reload();
  await page.click('nav [data-tab="board"]');
  await expect(page.locator('#truckshift')).toHaveText('Trucks: Save asks which shift');
});

test('a night post at 20:00 never asks', async ({ page }) => {
  // 8:00 PM on 10/3: shifts on offer are Day of 10/3 and Night of 10/3. The night post is the last shift
  // on offer, nothing is later, so its shift is sent with no picker.
  const w = stormWorld();
  w.storms = [];
  w.clock = at('20:00');
  w.posts = [{ ...postOf(), shift: NIGHT3, posted_at: at('19:30') }];
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: at('20:00') });
  await page.click('nav [data-tab="board"]');
  await expect(page.locator('#truckshift')).toHaveText('Trucks for Night of 10/3');
  await page.fill('[data-truckinput="R1"]', 'T-14');
  await page.click('[data-settruck="R1"]');
  await expect.poll(() => truckCalls(calls).length).toBe(1);
  await expect(page.locator('#dlg')).toBeHidden();
  expect(truckCalls(calls)[0].body).toMatchObject({ route_id: 'R1', truck: 'T-14', shift: NIGHT3 });
});

test("Change switches the Board's truck shift", async ({ page }) => {
  // 4 PM, day post current. Change opens the same Day/Night question; Day is picked, the label follows and
  // the next Save sends the day; Change again to Night and the label and the next Save follow that.
  const w = dayPostWorld('2026-10-03T16:00:30.000-08:00');
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: AT_4PM });
  await page.click('nav [data-tab="board"]');
  await page.click('#truckchange');
  await expect(pickerLabels(page)).toHaveText(['Day of 10/3', 'Night of 10/3']);
  await expect(page.locator('.shiftpick [aria-pressed="true"]')).toHaveCount(0);
  await page.click('[data-shift="' + DAY3 + '"]');
  await expect(page.locator('#truckshift')).toHaveText('Trucks for Day of 10/3');
  await page.fill('[data-truckinput="R1"]', 'T-14');
  await page.click('[data-settruck="R1"]');
  await expect.poll(() => truckCalls(calls).length).toBe(1);
  await expect(page.locator('#dlg')).toBeHidden();                                 // Change answered it: no second question
  expect(truckCalls(calls)[0].body).toMatchObject({ route_id: 'R1', truck: 'T-14', shift: DAY3 });
  await page.click('#truckchange');
  await page.click('[data-shift="' + NIGHT3 + '"]');
  await expect(page.locator('#truckshift')).toHaveText('Trucks for Night of 10/3');
  await page.fill('[data-truckinput="R2"]', 'T-9');
  await page.click('[data-settruck="R2"]');
  await expect.poll(() => truckCalls(calls).length).toBe(2);
  expect(truckCalls(calls)[1].body).toMatchObject({ route_id: 'R2', truck: 'T-9', shift: NIGHT3 });
});

test("Change offers nothing earlier than the post's shift", async ({ page }) => {
  // 7:30 AM on 10/3 the shifts on offer are Night of 10/2, Day of 10/3, Night of 10/3. The post is the DAY
  // of 10/3, so the night of 10/2 (already over) is not offered.
  const w = dayPostWorld('2026-10-03T07:50:18.445-08:00');
  await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: STORM_CLOCK });
  await page.click('nav [data-tab="board"]');
  await page.click('#truckchange');
  await expect(pickerLabels(page)).toHaveText(['Day of 10/3', 'Night of 10/3']);
});

test('the Board loads the trucks a lead set', async ({ page }) => {
  // Alex set N1's truck from his phone this shift (the night of 10/2). Matt opens the app and goes straight
  // to the Board, never the Storm tab: the Board reads the trucks itself.
  const w = stormWorld();
  w.trucks = [truckRow(1, 'R1', 'T-22', 'Alex Test', 'C01')];
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: STORM_CLOCK });
  await page.click('nav [data-tab="board"]');
  await expect(page.locator('[data-truckinput="R1"]')).toHaveValue('T-22');
  await expect(page.locator('[data-truckinput="R2"]')).toHaveValue('');
  expect(shiftCalls(calls).length).toBeGreaterThanOrEqual(1);
});

test('Enter in a Board truck box saves it, before the Storm tab was ever opened', async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(stormWorld()), clockAt: STORM_CLOCK });
  await page.click('nav [data-tab="board"]');
  await page.fill('[data-truckinput="R1"]', 'T-14');
  await page.press('[data-truckinput="R1"]', 'Enter');
  // 7:30 AM: later shifts are on offer, so Enter asks (10/4/26). The same Enter must not pick for him:
  // the picker's first button takes focus, and the key's own keypress used to click it.
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(pickerLabels(page)).toHaveText(['Night of 10/2', 'Day of 10/3', 'Night of 10/3']);
  expect(truckCalls(calls)).toHaveLength(0);
  await page.click('[data-shift="' + SHIFT + '"]');
  await expect.poll(() => truckCalls(calls).length).toBe(1);
  expect(truckCalls(calls)[0].body).toMatchObject({ route_id: 'R1', truck: 'T-14', shift: SHIFT });
  await expect(page.locator('[data-truckinput="R1"]')).toHaveValue('T-14');
});

test("a lead sees the posted night's truck read-only until that night is running", async ({ page }) => {
  // 4 PM on 10/3: the day shift is running, and the post (Alex leads N1) is for the night of 10/3, with
  // Matt's truck T-14 set for it. Alex's save would be filed under the DAY (a lead's truck is always the
  // shift running), so his screen shows the night's truck read-only: no box until the night is on.
  const w = stormWorld();
  w.storms = [];
  w.moves = boardMoves();
  w.posts = [{ ...postOf(), shift: NIGHT3, posted_at: '2026-10-03T15:30:00.000-08:00' }];
  w.trucks = [{ ...truckRow(1, 'R1', 'T-14'), shift_id: NIGHT3 }];
  await openStorm(page, w, { token: 'tok-alex', clockAt: AT_4PM });
  await expect(page.locator('[data-truckrow="R1"]')).toHaveText('Truck: T-14');
  await expect(page.locator('[data-truckinput]')).toHaveCount(0);
});

test("a lead changes their own route's truck from the Storm tab", async ({ page }) => {
  // The Board has Alex (C01) leading N1 only. The post says Alex leads N1 and Jordan (C03) leads N2.
  // Matt set N1's truck to T-9 at 6:10 AM; Alex changes it to T-22. N2 is not his: read-only.
  const w = stormWorld();
  w.moves = boardMoves();
  w.posts = [postOf({ R2: { lead: 'C03', members: [] } })];
  w.trucks = [truckRow(1, 'R1', 'T-9')];
  const calls = await openStorm(page, w, { token: 'tok-alex' });
  await expect(page.locator('[data-truckinput="R1"]')).toHaveValue('T-9');
  await page.click('#otherRoutes');                                    // N2 is not his: behind Other routes on the crew view
  await expect(page.locator('[data-truckinput="R2"]')).toHaveCount(0);
  await expect(page.locator('[data-truckrow="R2"]')).toHaveText('Truck: —');
  await expect(page.locator('[data-settruck="R2"]')).toHaveCount(0);
  await page.fill('[data-truckinput="R1"]', 'T-22');
  await page.click('[data-settruck="R1"]');
  await expect.poll(() => truckCalls(calls).length).toBe(1);
  expect(truckCalls(calls)[0].body).toMatchObject({ route_id: 'R1', truck: 'T-22' });
  expect(truckCalls(calls)[0].body.shift).toBeUndefined(); // a lead's truck is the shift running: the server's, never the phone's
  await expect(page.locator('[data-truckinput="R1"]')).toHaveValue('T-22'); // the newest row wins over Matt's T-9
  await expect(page.locator('[data-truckinput="R1"]')).toHaveValue('T-22');
});

test('a refused truck says why and keeps what was typed; a blank one is not sent', async ({ page }) => {
  // The post names Alex as N1's lead, but the Board does not: the server refuses and says so.
  const w = stormWorld();
  w.moves = [];
  w.posts = [postOf()];
  const calls = await openStorm(page, w, { token: 'tok-alex' });
  await page.click('[data-settruck="R1"]');
  await expect(page.locator('[data-truckrow="R1"] .err')).toHaveText('Type the truck first');
  expect(truckCalls(calls)).toHaveLength(0);
  await page.fill('[data-truckinput="R1"]', 'T-5');
  await page.click('[data-settruck="R1"]');
  await expect(page.locator('[data-truckrow="R1"] .err')).toContainText("Only Matt or that route's lead can set its truck.");
  await expect(page.locator('[data-truckinput="R1"]')).toHaveValue('T-5');
  expect(truckCalls(calls)).toHaveLength(1);
});

test('crew see the truck but cannot change it', async ({ page }) => {
  // Jordan rides N1 as a MEMBER (Trucks row: T-9): no box, since only the route's lead on
  // tonight's Board sets its truck (Part A, 10/4/26). N2 has no Trucks row but the post carries T-4.
  const w = stormWorld();
  w.posts = [postOf({ R1: { lead: null, members: ['C03'] }, R2: { truck: 'T-4' } })];
  w.trucks = [truckRow(1, 'R1', 'T-9')];
  await openStorm(page, w); // Jordan, crew
  await expect(page.locator('[data-truckrow="R1"]')).toHaveText('Truck: T-9');
  await page.click('#otherRoutes');
  await expect(page.locator('[data-truckrow="R2"]')).toHaveText('Truck: T-4');
  await expect(page.locator('[data-truckinput]')).toHaveCount(0);
  await expect(page.locator('[data-settruck]')).toHaveCount(0);
  // Crew print nothing and see no Sheets line.
  await expect(page.locator('#printSheets')).toHaveCount(0);
  await expect(page.locator('#sheetsstatus')).toHaveCount(0);
  // Tonight shows the same two trucks.
  await page.click('nav [data-tab="tonight"]');
  await expect(page.locator('.tonight-route.mine')).toContainText('Truck: T-9');
  await expect(page.locator('.tonight-route:not(.mine)')).toContainText('Truck: T-4');
  await expect(page.locator('[data-truckinput]')).toHaveCount(0);
});

test('site units are typed in the site box and sent, blank by default', async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  const saves = () => calls.filter((c) => c.body.action === 'saveSite');
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-edit="site:S1"]');
  await expect(page.locator('#s_bobcat')).toHaveValue('');
  await expect(page.locator('#s_snowrator')).toHaveValue('');
  await page.click('#s_save'); // nothing typed: both fields still go, blank
  await expect(page.locator('#dlg')).toBeHidden();
  expect(saves()[0].body.record.units).toEqual({ bobcat: '', snowrator: '' });
  await page.click('[data-edit="site:S1"]');
  await page.fill('#s_bobcat', ' B-2 ');
  await page.fill('#s_snowrator', 'SR-1');
  await page.click('#s_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(saves()[1].body.record.units).toEqual({ bobcat: 'B-2', snowrator: 'SR-1' });
  // They come back; clearing one on purpose is sent as blank, and the other stays.
  await page.click('[data-edit="site:S1"]');
  await expect(page.locator('#s_bobcat')).toHaveValue('B-2');
  await expect(page.locator('#s_snowrator')).toHaveValue('SR-1');
  await page.fill('#s_bobcat', '');
  await page.click('#s_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(saves()[2].body.record.units).toEqual({ bobcat: '', snowrator: 'SR-1' });
  // A new site sends both too.
  await page.click('[data-edit="site:"]');
  await page.fill('#s_name', 'New Lot');
  await page.click('#s_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(saves()[3].body.record.units).toEqual({ bobcat: '', snowrator: '' });
});

// Machines spec 11/24/26: a site may carry several units ("BC5, BT13, ..."), so the box takes 60 characters, not 20.
// By hand: the list below is 11 units (BC5, BT13, BC7, BC9, then BT21..BT26 and B27); the test asserts it is exactly 60 characters,
// the old box's maxlength of 20 would have cut it, the new one is 60, and the save carries all 60 untouched.
test('Sites editor: a 60-character unit list fits and is sent whole', async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  const list = 'BC5, BT13, BC7, BC9, BT21, BT22, BT23, BT24, BT25, BT26, B27'; // 60 characters
  expect(list.length).toBe(60);
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-edit="site:S1"]');
  await expect(page.locator('#s_bobcat')).toHaveAttribute('maxlength', '60');
  await expect(page.locator('#s_snowrator')).toHaveAttribute('maxlength', '60');
  await expect(page.locator('label:has(+ #s_bobcat)')).toContainText('more than one: BC5, BT13');
  await page.fill('#s_bobcat', list);
  await page.fill('#s_snowrator', 'SR-1, SR-2');
  await page.click('#s_save');
  await expect(page.locator('#dlg')).toBeHidden();
  const save = calls.filter((c) => c.body.action === 'saveSite').pop();
  expect(save.body.record.units).toEqual({ bobcat: list, snowrator: 'SR-1, SR-2' });
});

test('Print sheets shows one page per route and shift, with not-done sites', async ({ page }) => {
  // liveWorld: N1 = PAC + EXTRA, N10 = NEWSITE, N2 = TUDOR-TRANSIT. One tap this shift: Alex cleared Main entry (PAC).
  // The post puts Alex and Jordan on N1 and Alex on N2; it does not list N10.
  // Sheets (one per route with a tap or a posted crew), in route order: N1, N2. N10 has neither: no sheet.
  //   N1: PAC prints its tap and "Heated walk: Not done"; EXTRA has no tap at all: "Not done this shift".
  //   N2: nobody tapped, but a crew was posted: TUDOR-TRANSIT "Not done this shift".
  const w = liveWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: at('06:30') })];
  w.posts = [postOf()];
  await stubPrint(page);
  await openStorm(page, w, { token: 'tok-matt' });
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  const sheets = page.locator('#printsheets .sheet');
  await expect(sheets).toHaveCount(2);
  await expect(sheets.nth(0)).toContainText('Route N1');
  await expect(sheets.nth(0)).toContainText('Night of 10/2');
  // Reworked 11/17/26 for the short route sheet: this page is the BILLING PAGE, which folds walks. PAC has two walks (Main entry,
  // Heated walk), one tap (Main entry Cleared, 6:30): done 1 of 2, so 'Walks: 1 of 2 done'; Heated walk was never tapped, so it is named
  // on the 'Not done:' line. (The per-walk words 'Main entry: Cleared' now belong to the walk record, not printed here.)
  await expect(sheets.nth(0).locator('.site').filter({ hasText: 'PAC' })).toContainText('Walks: 1 of 2 done');
  await expect(sheets.nth(0).locator('.site').filter({ hasText: 'PAC' })).toContainText('Not done: Heated walk');
  await expect(sheets.nth(0).locator('.site').filter({ hasText: 'EXTRA' })).toContainText('Not done this shift');
  await expect(sheets.nth(1)).toContainText('Route N2');
  await expect(sheets.nth(1).locator('.site').filter({ hasText: 'TUDOR-TRANSIT' })).toContainText('Not done this shift');
  await expect(page.locator('#printsheets')).not.toContainText('NEWSITE');
  // One page each: a break after every sheet but the last.
  expect(await sheets.nth(0).evaluate((e) => getComputedStyle(e).breakAfter)).toBe('page');
  expect(await sheets.nth(1).evaluate((e) => getComputedStyle(e).breakAfter)).toBe('auto');
  // The print dialog is asked for once, and again from the Print button.
  await expect.poll(() => page.evaluate(() => window.__printed)).toBe(1);
  await page.click('#printNow');
  await expect.poll(() => page.evaluate(() => window.__printed)).toBe(2);
  // The sheet's own style does not leak into the app (its body rule would restyle the whole page).
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('header h1')).fontFamily)).not.toMatch(/Arial/);
});

test('print sheets: the walks are folded, a problem keeps its line, the walk record is not printed', async ({ page }) => {
  // BILLING PAGE (sheetBody). Short route sheet, 11/17/26. PAC (S1) gets a third walk, "Side lot" (Z4, a sidewalk),
  // beside Main entry (Z1) and Heated walk (Z2); Ski trail (no_touch) is never a walk. Worked by hand:
  //   Z1 cleared, Z4 cleared, Z2 problem "ice"  ->  3 walks; done = the two Cleared (a Problem is not done) = 2.
  // So the count line reads "Walks: 2 of 3 done" (nobody Treated, so no treated part, and no curbs, so none of that).
  // One exception line: the Problem keeps its own line with its note "ice". Walks WERE done, so a "Not done:" line
  // exists only for walks left undone: none are (the Problem is on its own line), so none is printed here.
  // The walk-by-walk record is the other part (recordBody) and is not on this page: no "Walk record", no <li>.
  const w = stormWorld();
  w.zones = [...w.zones, { id: 'Z4', site_id: 'S1', type: 'sidewalk', name: 'Side lot', rev: 1 }];
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: at('06:30') }),
    logRow(2, 'S1', 'Z4', 'cleared', 'Alex Test', { at: at('06:32') }),
    logRow(3, 'S1', 'Z2', 'problem', 'Alex Test', { note: 'ice', at: at('06:35') })];
  await stubPrint(page);
  await openStorm(page, w, { token: 'tok-matt' });
  await page.click('#printSheets');
  const view = page.locator('#printsheets');
  await expect(view).toContainText('Walks: 2 of 3 done');
  await expect(view.locator('.note')).toHaveText('ice');
  // The Problem walk is Z2, whose name in this fixture is "Heated walk": its own line starts with that name then ": Problem".
  // No walk was left undone (Z1, Z4 Cleared; Z2 a Problem, not Not done), so no "Not done:" line prints.
  await expect(view).toContainText('Heated walk: Problem');
  await expect(view).not.toContainText('Not done:');
  await expect(view).not.toContainText('Walk record');
  // A done walk is folded into the count and never named: neither Cleared walk's own line prints (worked on paper: Z1 and Z4 are Cleared).
  await expect(view).not.toContainText('Main entry');
  await expect(view).not.toContainText('Side lot');
  // Only the route's own sheet (the first .sheet): the handoff and crew-times pages are not what is counted.
  await expect(view.locator('.sheet').first().locator('li')).toHaveCount(0);
  await expect(view.locator('.sheet').first().locator('h1')).toContainText('Route N1');
});

test('print sheets: machine minutes and materials are on the short page', async ({ page }) => {
  // BILLING PAGE (sheetBody). PAC's Site cards: Alex (C01) ran the Bobcat 45 min and used "2 bags"; Jordan (C03)
  // ran the walk-behind blower 30 min. Worked by hand: the page keeps "Bobcat" with "Alex Test 45 min", "Walk-behind blower"
  // (the machines spec's label for the old "Blower", 11/24/26) with "Jordan Demo 30", and "Used:" with "Alex Test 2 bags"
  // (these are billing facts, not walk lines). End-of-night table, 11/25/26: the site is a row (tr.site), the machines sit in its
  // Equipment cell (td.eq) and the word "min" is gone from the cell (the heading says "Equipment (min)"): 45 and 30 stay.
  const w = stormWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: at('06:30') })];
  w.visits = [visitRow(1, 'S1', 'C01', 'Alex Test', { materials_used: '2 bags', equipment: { blower: '', snowrator: '', bobcat: 45, sweepster: '' } }),
    visitRow(2, 'S1', 'C03', 'Jordan Demo', { equipment: { blower: 30, snowrator: '', bobcat: '', sweepster: '' } })];
  await stubPrint(page);
  await openStorm(page, w, { token: 'tok-matt' });
  await page.click('#printSheets');
  const site = page.locator('#printsheets .sheet').first().locator('tr.site').filter({ hasText: 'PAC' });
  await expect(site.locator('td.eq')).toContainText('Bobcat: Alex Test 45');
  await expect(site.locator('td.eq')).toContainText('Walk-behind blower: Jordan Demo 30');
  await expect(site.locator('td.eq')).not.toContainText('min');
  await expect(site.locator('td.sitecell')).toContainText('Used: Alex Test 2 bags');
});

test('Back closes the print view', async ({ page }) => {
  await stubPrint(page);
  await openStorm(page, stormWorld(), { token: 'tok-matt' });
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  await expect.poll(() => backSteps(page)).toEqual(['print']);
  await page.goBack(); // the phone's Back
  await expect(page.locator('#printview')).toBeHidden();
  await expect(page.locator('[data-liveroute]')).toHaveCount(2); // the live view, still in the app
  expect(page.url()).toContain('index.html');
  expect(await backSteps(page)).toEqual([]);
  // The in-app Back takes its step with it, so the next phone Back is not eaten by a stale one.
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  await page.click('#printBack');
  await expect(page.locator('#printview')).toBeHidden();
  await expect.poll(() => backSteps(page)).toEqual([]);
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#printview')).toBeHidden();
  expect(page.url()).toContain('index.html');
});

test('the sheets status shows saved, failed with Retry, and making', async ({ page }) => {
  // Storm ST-1: Start (seq 1), End (2), Reopen (3), End again (4). The newest End is seq 4, so only
  // Sheets rows with end_seq 4 count, and the newest row per route and shift wins.
  const w = stormWorld();
  w.storms = [START_ROW, { id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: at('08:00'), by_name: 'Matthew' },
    { id: 'ST-3', seq: 3, kind: 'reopen', storm_id: 'ST-1', at: at('09:00'), by_name: 'Matthew' },
    { id: 'ST-4', seq: 4, kind: 'end', storm_id: 'ST-1', at: at('10:00'), by_name: 'Matthew' }];
  const sh = (n, route, endSeq, status) => ({ id: 'SH-' + n, seq: n, storm_id: 'ST-1', route_id: route, shift_id: SHIFT, end_seq: endSeq,
    file_id: status === 'saved' ? 'f' + n : '', url: status === 'saved' ? 'https://drive.example/f' + n : '', name: (route === 'R1' ? 'N1' : 'N2') + ' Night of 10-2.pdf',
    made_at: at('15:01'), status, error: status === 'failed' ? 'Drive said no' : '', updated: endSeq === 4, by_name: 'Sidewalk' });
  // The first End's set: one saved, one failed. They belong to End 2, which is no longer the newest.
  w.sheets = [sh(1, 'R1', 2, 'saved'), sh(2, 'R2', 2, 'failed')];
  const fake = {};
  // The clock is pinned at 10:05, five minutes after End 4 (10:00): too soon to offer Retry on "making".
  const calls = await openStorm(page, w, { token: 'tok-matt', fake, clockAt: at('10:05') });
  const status = page.locator('#sheetsstatus');
  const retries = () => calls.filter((c) => c.body.action === 'retrySheets');
  // The newest End (4) has no Sheets row yet: making. The old End's failed row is not counted.
  await expect(status).toBeVisible();
  await expect(status).toHaveText('Sheets: making…');
  await expect(page.locator('#retrySheets')).toHaveCount(0);
  // End 4's files: N1 saved, N2 failed -> "1 not saved", with Retry.
  w.sheets.push(sh(3, 'R1', 4, 'saved'), sh(4, 'R2', 4, 'failed'));
  await pollNow(page);
  await expect(status).toHaveText('Sheets: 1 not saved · Retry');
  // Retry: a double tap sends one, naming the storm; the reply says it is scheduled.
  await page.evaluate(() => { const b = document.getElementById('retrySheets'); b.click(); b.click(); });
  await expect.poll(() => retries().length).toBe(1);
  expect(retries()[0].body).toMatchObject({ storm_id: 'ST-1', token: 'tok-matt' });
  await expect(page.locator('#sheetsmsg')).toContainText('Retrying');
  // A Retry while the job is already running is queued, and the phone says so.
  fake.retryReply = { ok: true, storm_id: 'ST-1', failed: 1, owed: 1, scheduled: false, running: true };
  await page.click('#retrySheets');
  await expect.poll(() => retries().length).toBe(2);
  await expect(page.locator('#sheetsmsg')).toHaveText('Sheets are being made now; your Retry is queued');
  // The job saves N2: its newest row (seq 5) is saved, so all is saved and Retry goes.
  w.sheets.push(sh(5, 'R2', 4, 'saved'));
  await pollNow(page);
  await expect(status).toHaveText('Sheets: 2 saved');
  await expect(page.locator('#retrySheets')).toHaveCount(0);
  // Open again: no line while the storm is open.
  w.storms.push({ id: 'ST-5', seq: 5, kind: 'reopen', storm_id: 'ST-1', at: at('11:00'), by_name: 'Matthew' });
  await pollNow(page);
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await expect(status).toHaveCount(0);
});

// Ten minutes after the newest End, a sheet that has still not appeared is not "being made": the job
// never ran (or died), and Matt can Retry. Before that, only the wait is shown. The clock is pinned at
// 8:09 AM, 9 minutes after an End at 8:00, then moved to 8:11 (11 minutes after).
const endedAt8 = () => {
  const w = stormWorld();
  w.storms = [START_ROW, { id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: at('08:00'), by_name: 'Matthew' }];
  w.sheets = [];
  return w;
};
const savedRow = (n, route) => ({ id: 'SH-' + n, seq: n, storm_id: 'ST-1', route_id: route, shift_id: SHIFT, end_seq: 2, file_id: 'f' + n,
  url: 'https://drive.example/f' + n, name: (route === 'R1' ? 'N1' : 'N2') + ' Night of 10-2.pdf', made_at: at('08:02'), status: 'saved', error: '', updated: false, by_name: 'Sidewalk' });

test('"making" offers Retry only ten minutes after the End, and Retry answers are said', async ({ page }) => {
  const w = endedAt8(), fake = {};
  const calls = await openStorm(page, w, { token: 'tok-matt', fake, clockAt: at('08:09') });
  const retries = () => calls.filter((c) => c.body.action === 'retrySheets');
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: making…'); // 9 minutes: still waiting
  await expect(page.locator('#retrySheets')).toHaveCount(0);
  await page.clock.fastForward(2 * 60 * 1000); // 8:11, 11 minutes after the End
  await pollNow(page);
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: making… · Retry');
  await page.click('#retrySheets');
  await expect.poll(() => retries().length).toBe(1);
  expect(retries()[0].body).toMatchObject({ storm_id: 'ST-1' });
  await expect(page.locator('#sheetsmsg')).toContainText('Retrying');
  // Nothing owed (the sheets arrived in the meantime): the phone says so.
  fake.retryReply = { ok: true, storm_id: 'ST-1', failed: 0, owed: 0, scheduled: false };
  await page.click('#retrySheets');
  await expect.poll(() => retries().length).toBe(2);
  await expect(page.locator('#sheetsmsg')).toHaveText('Nothing to retry.');
  // A refusal is shown with its reason.
  fake.retryReply = { ok: false, code: 'invalid', reason: 'That storm is open: its sheets are made when it is ended' };
  await page.click('#retrySheets');
  await expect.poll(() => retries().length).toBe(3);
  await expect(page.locator('#sheetsmsg')).toHaveText('Retry not sent: That storm is open: its sheets are made when it is ended');
});

test('"N of M saved" offers Retry only ten minutes after the End', async ({ page }) => {
  // The post names Alex on N1 and N2: this phone expects two sheets (N1 and N2, night of 10/2).
  // Only N1's file has been made: 1 of 2. Nothing failed, so before 10 minutes it is "making", after it Retry.
  const w = endedAt8();
  w.sheets = [savedRow(1, 'R1')];
  await openStorm(page, w, { token: 'tok-matt', clockAt: at('08:09') });
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 1 of 2 saved · making…');
  await expect(page.locator('#retrySheets')).toHaveCount(0);
  await page.clock.fastForward(2 * 60 * 1000);
  await pollNow(page);
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 1 of 2 saved · Retry');
  // The second file lands: all saved, no Retry.
  w.sheets.push(savedRow(2, 'R2'));
  await pollNow(page);
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 2 saved');
  await expect(page.locator('#retrySheets')).toHaveCount(0);
});

test("the Sheets status, Retry and Print sheets are Matt's alone", async ({ page, browser }) => {
  // Final review I2: Print is in "Matt's live view" (the spec). A lead's phone holds no Posts but the
  // newest, so its print could differ from the PDF in Drive: leads have no Print (they have Copy for BT).
  const w = stormWorld();
  w.storms = [START_ROW, { id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: at('08:00'), by_name: 'Matthew' }];
  w.sheets = [{ id: 'SH-1', seq: 1, storm_id: 'ST-1', route_id: 'R1', shift_id: SHIFT, end_seq: 2, status: 'failed', error: 'x', name: 'N1 Night of 10-2.pdf', updated: false }];
  await openStorm(page, w, { token: 'tok-alex' });
  await expect(page.locator('#stormhead')).toHaveText('No storm open');
  await expect(page.locator('#stormwho')).toBeVisible();                 // the tab drew; the storm panel is the dispatcher's
  await expect(page.locator('#stormctl')).toHaveCount(0);
  await expect(page.locator('#sheetsstatus')).toHaveCount(0);
  await expect(page.locator('#retrySheets')).toHaveCount(0);
  await expect(page.locator('#printSheets')).toHaveCount(0);
  // Matt, same storm, his own phone: all three.
  const matt = await browser.newContext({ timezoneId: 'America/Anchorage', viewport: { width: 390, height: 844 } }); // as playwright.config.js
  try {
    const p2 = await matt.newPage();
    await openStorm(p2, w, { token: 'tok-matt' });
    await expect(p2.locator('#printSheets')).toBeVisible();
    await expect(p2.locator('#sheetsstatus')).toBeVisible();
    await expect(p2.locator('#retrySheets')).toBeVisible();
  } finally { await matt.close(); }
});

test('an ended storm with nothing logged says so, with no Retry', async ({ page }) => {
  // Final review M2. Started 6:00, ended 8:00, nobody tapped, carded or was posted: no sheet is owed
  // (the server makes none and writes no Sheets row). Twenty minutes later it must not still say
  // "making…" with a Retry that can only answer "Nothing to retry".
  const w = endedAt8();
  w.posts = [];
  await openStorm(page, w, { token: 'tok-matt', clockAt: at('08:20') });
  await expect(page.locator('#sheetsstatus')).toBeVisible();
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: none (nothing logged)');
  await expect(page.locator('#retrySheets')).toHaveCount(0);
});

// Final review I1. A storm from the day of 10/2 (start 10:00) into that night. Two Posts: the DAY's
// (Jordan leads N2, nobody on N1), then the night's, which is the newest (Alex leads N1 with Jordan; N2
// empty). The Board (moved at 5 PM on 10/2) has Alex and Jordan on N1, nobody on N2.
const DAY2 = 'day-2026-10-02';
const twoPostStorm = () => {
  const w = stormWorld();
  w.storms = [{ ...START_ROW, at: '2026-10-02T10:00:00.000-08:00' }];
  w.moves = boardMoves();
  w.posts = [
    { ...postOf({ R1: { lead: null, members: [] }, R2: { lead: 'C03', members: [] } }), id: 'P-day', shift: DAY2, posted_at: '2026-10-02T09:30:00.000-08:00' },
    { ...postOf({ R2: { lead: null, members: [] } }), id: 'P-night', posted_at: '2026-10-02T17:30:00.000-08:00' },
  ];
  return w;
};

test("Print of an earlier shift shows that shift's posted crew, not the Board", async ({ page }) => {
  // Taps: Jordan cleared TUDOR-TRANSIT (N2) at 11:00 on 10/2 (day of 10/2); Alex cleared Main entry (N1)
  // at 6:30 on 10/3 (night of 10/2). Sheets, worked by hand: N2 Day of 10/2 (its tap; crew from the DAY's
  // Post: Jordan leads), N1 Night of 10/2 (its tap; the night's Post: Alex, Jordan). N1 has no day sheet
  // (no tap, empty in the day Post); N2 none at night (no tap, empty in the night Post).
  // With only the newest Post, the day sheet's crew would come from the Board: "—", "not posted".
  const w = twoPostStorm();
  w.log = [logRow(1, 'S2', 'whole', 'cleared', 'Jordan Demo', { by_key: 'C03', shift_id: DAY2, at: '2026-10-02T11:00:00.000-08:00' }),
    logRow(2, 'S1', 'Z1', 'cleared', 'Alex Test', { at: at('06:30') })];
  await stubPrint(page);
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  const sheets = page.locator('#printsheets .sheet');
  await expect(sheets).toHaveCount(2);
  await expect(sheets.nth(0).locator('h1')).toHaveText('Route N2Day of 10/2');
  await expect(sheets.nth(0).locator('.head')).toContainText('Lead: Jordan Demo');
  await expect(sheets.nth(0)).not.toContainText('not posted');
  await expect(sheets.nth(1).locator('h1')).toHaveText('Route N1Night of 10/2');
  await expect(sheets.nth(1).locator('.head')).toContainText('Lead: Alex Test');
  await expect(sheets.nth(1).locator('.head')).toContainText('Crew: Jordan Demo');
});

test("the Sheets count expects an earlier shift's posted crew that logged nothing", async ({ page }) => {
  // The same storm, ended at 8:00 on 10/3. One tap: Alex, Main entry (N1), 6:30, night of 10/2. Sheets owed,
  // worked by hand: N2 Day of 10/2 (the DAY's Post sent Jordan out on N2: a true "Not done") and N1 Night
  // of 10/2 (the tap). N1's night file is saved: "1 of 2 saved", not "1 saved". Nine minutes after the End.
  const w = twoPostStorm();
  w.storms.push({ id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: at('08:00'), by_name: 'Matthew' });
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: at('06:30') })];
  w.sheets = [savedRow(1, 'R1')];
  await openStorm(page, w, { token: 'tok-matt', clockAt: at('08:09') });
  await expect(page.locator('#sheetsstatus')).toBeVisible();
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 1 of 2 saved · making…');
});

test('the print rule hides the app only while Print sheets is open', async ({ page }) => {
  // Final review M6: the @media print rule hid everything but #printview on ANY print of the app (a
  // browser's own Print, a screenshot to PDF). It now applies only while the Print view is open.
  await stubPrint(page);
  await openStorm(page, stormWorld(), { token: 'tok-matt' });
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('header')).toBeVisible();
  await expect(page.locator('main')).toBeVisible();
  await page.click('#printSheets');
  await expect(page.locator('body')).toHaveClass(/(^|\s)printing(\s|$)/);
  await expect(page.locator('header')).toBeHidden();
  await expect(page.locator('#printsheets')).toBeVisible();
  await page.emulateMedia({ media: 'screen' });                          // the bar (and its Back) is not printed
  await page.click('#printBack');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('#printview')).toHaveCount(0);
  await expect(page.locator('body')).not.toHaveClass(/(^|\s)printing(\s|$)/);
  await expect(page.locator('header')).toBeVisible();
  await expect(page.locator('main')).toBeVisible();
});

test('a note with <b> prints as text', async ({ page }) => {
  // The note, and the site's materials line, hold markup. Both must print as the characters typed.
  const w = stormWorld();
  w.sites = w.sites.map((s) => (s.id === 'S1' ? { ...s, materials_needed: '<script>window.__x = 1</script>' } : s));
  w.log = [logRow(1, 'S1', 'Z1', 'problem', 'Alex Test', { note: '<b>ice</b> & "mud"', at: at('06:30') })];
  await stubPrint(page);
  await openStorm(page, w, { token: 'tok-matt' });
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  await expect(page.locator('#printsheets .note')).toHaveText('<b>ice</b> & "mud"');
  await expect(page.locator('#printsheets .note b')).toHaveCount(0);
  await expect(page.locator('#printsheets')).toContainText('<script>window.__x = 1</script>');
  await expect(page.locator('#printsheets script')).toHaveCount(0);
  expect(await page.evaluate(() => window.__x)).toBeUndefined();
});

// Final review minor 1: a map opened from a drilled-in route sits on top of the route.
test('Back from a site map opened on a route returns to the route, then the live view', async ({ page }) => {
  await tiles(page);
  await openStorm(page, stormWorld(), { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await page.click('.shift-site [data-map="S1"]');
  await expect(page.locator('#mapback')).toBeVisible();
  await expect.poll(() => backSteps(page)).toEqual(['route', 'map']);
  await page.goBack(); // the phone's Back
  await expect(page.locator('#mapback')).toBeHidden();
  await expect(page.locator('#liveBack')).toBeVisible(); // the route, not the live view
  await expect(walkBtn(page, 'S1|Z1', 'cleared')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#liveBack')).toBeHidden();
  await expect(page.locator('[data-liveroute]')).toHaveCount(2);
  expect(page.url()).toContain('index.html');
  expect(await backSteps(page)).toEqual([]);
});

// ---------------- the 8 AM handoff (handoff sheets, Matt 10/5/26) ----------------
// Night crews stop at 8 AM and the day crew starts at 9. The night of 10/2 is handed off at 8:00 AM on
// 10/3 by the 8 AM run (by_name 'Sidewalk'). Worked by hand:
//   Routes by name: D1 (R3: DAY-SITE), N1 (R1: PAC, LEFT-RANK-2, LEFT-RANK-1), N2 (R2: TUDOR-TRANSIT).
//   Night Post (night of 10/2): Alex leads N1 with Jordan, Alex leads N2, D1 empty. So night_routes = [R1, R2].
//   Day Post (day of 10/3, posted 8:30, the newest, so the one a crew phone holds): Alex leads D1 with
//   Jordan, Alex leads N2, N1 empty. Day routes, by name: D1 (Alex, Jordan), N2 (Alex).
//   Night's taps, seq 1-5 (the mark's log_seq is 5):
//     PAC: Main entry cleared 6:00, Heated walk checked 6:05: done, so not left by night.
//     LEFT-RANK-2 (day rank 2; Walk A-E): A cleared 6:10, B cleared 6:15, D Problem "ice at door" 6:20: 2 of 5 walks.
//     LEFT-RANK-1 (day rank 1; no zones: one Whole site walk) and TUDOR-TRANSIT (unranked): untouched.
//   Left by night, in day order: LEFT-RANK-1 (rank 1), LEFT-RANK-2 (rank 2), TUDOR-TRANSIT (unranked).
//   Route order would put LEFT-RANK-2 first.
// The repo is public: every site carrying a day rank or a callout has a made-up name.
const hoRoutes = (d1, n1, n2) => [
  { id: 'R3', name: 'D1', sites: [{ id: 'S5', name: 'DAY-SITE' }], lead: null, members: [], ...d1 },
  { id: 'R1', name: 'N1', sites: [{ id: 'S1', name: 'PAC' }, { id: 'S3', name: 'LEFT-RANK-2' }, { id: 'S4', name: 'LEFT-RANK-1' }], lead: null, members: [], ...n1 },
  { id: 'R2', name: 'N2', sites: [{ id: 'S2', name: 'TUDOR-TRANSIT' }], lead: null, members: [], ...n2 }];
const HO_NIGHT_POST = { ...POST, id: 'P-night', shift: SHIFT, posted_at: '2026-10-02T17:30:00.000-08:00', routes: hoRoutes({}, { lead: 'C01', members: ['C03'] }, { lead: 'C01' }) };
const HO_DAY_POST = { ...POST, id: 'P-day', shift: DAY3, posted_at: '2026-10-03T08:30:00.000-08:00', routes: hoRoutes({ lead: 'C01', members: ['C03'] }, {}, { lead: 'C01' }) };
const HANDOFF_ROW = { id: 'ST-2', seq: 2, kind: 'handoff', storm_id: 'ST-1', shift_id: SHIFT, at: at('08:00'), by_name: 'Sidewalk', by_profile: '',
  log_seq: 5, visit_seq: 0, truck_seq: 0, night_routes: ['R1', 'R2'] };
const HO_DAY = '2026-10-03T09:30:00-08:00', HO_NIGHT = '2026-10-03T06:30:00-08:00';
const handoffWorld = () => {
  const w = stormWorld();
  w.sites = [{ id: 'S1', name: 'PAC', rev: 1 }, { id: 'S2', name: 'TUDOR-TRANSIT', rev: 1 }, { id: 'S3', name: 'LEFT-RANK-2', rev: 1, day_rank: 2 },
    { id: 'S4', name: 'LEFT-RANK-1', rev: 1, day_rank: 1 }, { id: 'S5', name: 'DAY-SITE', rev: 1 }];
  w.routes = [{ id: 'R1', name: 'N1', rev: 1, site_ids: ['S1', 'S3', 'S4'] }, { id: 'R2', name: 'N2', rev: 1, site_ids: ['S2'] },
    { id: 'R3', name: 'D1', rev: 1, site_ids: ['S5'] }];
  w.zones = w.zones.concat(['A', 'B', 'C', 'D', 'E'].map((x, i) => ({ id: 'Z3' + (i + 1), site_id: 'S3', type: 'sidewalk', name: 'Walk ' + x, rev: 1 })));
  w.posts = [HO_NIGHT_POST, HO_DAY_POST];
  w.storms = [START_ROW, HANDOFF_ROW];
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: at('06:00') }), logRow(2, 'S1', 'Z2', 'checked', 'Alex Test', { at: at('06:05') }),
    logRow(3, 'S3', 'Z31', 'cleared', 'Alex Test', { at: at('06:10') }), logRow(4, 'S3', 'Z32', 'cleared', 'Alex Test', { at: at('06:15') }),
    logRow(5, 'S3', 'Z34', 'problem', 'Alex Test', { note: 'ice at door', at: at('06:20') })];
  return w;
};
// A tap after the mark, filed under the day of 10/3 as the server would.
const dayTap = (n, siteId, zoneId, state, by, byKey, hhmm) => logRow(n, siteId, zoneId, state, by, { by_key: byKey, shift_id: DAY3, at: at(hhmm) });
const card = (page) => page.locator('#handoff');
const leftIds = (page) => idsOf(page, 'data-leftover');

test('the handoff card at 9:30: the heading, your day route, and what night left in day order', async ({ page }) => {
  await openStorm(page, handoffWorld(), { clockAt: HO_DAY }); // Jordan, on D1 in the day Post
  await expect(card(page)).toBeVisible();
  await expect(card(page).locator('h2')).toHaveText('Handoff from Night of 10/2 · 8:00 AM'); // the 8 AM run: no "· by"
  // Your route: Jordan's day-Post route only. N2 is crewed on the day Post too, but not with Jordan.
  await expect(card(page).locator('.handoff-part')).toHaveText(['Your route', 'Left by night (3)']);
  expect(await idsOf(page, 'data-handoffroute')).toEqual(['R3']);
  await expect(card(page).locator('[data-handoffroute="R3"] .handoff-route')).toHaveText('D1 · Lead: Alex Test · Crew: Jordan Demo');
  await expect(card(page).locator('[data-daysite="S5"]')).toHaveText('DAY-SITE · 0 of 1 walks');
  // Left by night: the three sites night did not finish, ranked ones first by day rank, with walks and the Problem.
  expect(await leftIds(page)).toEqual(['S4', 'S3', 'S2']);
  await expect(page.locator('[data-leftover="S4"]')).toHaveText('LEFT-RANK-1 · Not started');
  await expect(page.locator('[data-leftover="S3"]')).toHaveText('LEFT-RANK-2 · 2 of 5 walks · Problem: ice at door');
  await expect(page.locator('[data-leftover="S2"]')).toHaveText('TUDOR-TRANSIT · Not started');
  // Names only: the day Post carries phones, and none reaches the card.
  await expect(card(page)).not.toContainText('555-01');
  // At the top of the Storm tab, above Jordan's own route.
  expect((await card(page).boundingBox()).y).toBeLessThan((await page.locator('.shift-route').first().boundingBox()).y);
});

test("Matt's card lists every day route, above the storm controls; a tapped handoff says who", async ({ page }) => {
  const w = handoffWorld();
  w.storms = [START_ROW, { ...HANDOFF_ROW, at: at('07:10'), by_name: 'Alex Test' }];
  await openStorm(page, w, { token: 'tok-matt', clockAt: HO_DAY });
  await expect(card(page)).toBeVisible();
  await expect(card(page).locator('h2')).toHaveText('Handoff from Night of 10/2 · 7:10 AM · by Alex Test');
  await expect(card(page).locator('.handoff-part')).toHaveText(['Day routes', 'Left by night (3)']);
  expect(await idsOf(page, 'data-handoffroute')).toEqual(['R3', 'R2']); // D1, N2: by name
  await expect(card(page).locator('[data-handoffroute="R2"] .handoff-route')).toHaveText('N2 · Lead: Alex Test · Crew: —');
  await expect(card(page).locator('[data-daysite="S2"]')).toHaveText('TUDOR-TRANSIT · 0 of 1 walks');
  expect(await leftIds(page)).toEqual(['S4', 'S3', 'S2']);
  expect((await card(page).boundingBox()).y).toBeLessThan((await page.locator('#stormctl').boundingBox()).y);
});

test('with no day Post a crew card has no "Your route", and still lists what night left', async ({ page }) => {
  // Only the night Post: at 9:30 it is stale, so Jordan's phone has no day route to show (ruling 10/5/26).
  const w = handoffWorld(); w.posts = [HO_NIGHT_POST];
  await openStorm(page, w, { clockAt: HO_DAY });
  await expect(card(page)).toBeVisible();
  await expect(card(page).locator('.handoff-part')).toHaveText(['Left by night (3)']);
  await expect(page.locator('[data-handoffroute]')).toHaveCount(0);
  expect(await leftIds(page)).toEqual(['S4', 'S3', 'S2']);
});

test('the card is hidden at night: 10 PM, after night shift on', async ({ page }) => {
  // The same handoff, read at 10 PM on 10/3 with night shift on since 6 PM: the night of 10/3, not day.
  const w = handoffWorld();
  w.storms.push({ id: 'ST-3', seq: 3, kind: 'night_on', storm_id: 'ST-1', at: at('18:00'), by_name: 'Matthew' });
  await openStorm(page, w, { clockAt: '2026-10-03T22:00:00-08:00' });
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped'); // the poll has landed
  await expect(page.locator('[data-shiftsite="S5"]')).toBeVisible();
  await expect(card(page)).toBeHidden();
});

test('the card is up at 8:30, after the 8:00 run: the night handed off, before the day crew starts', async ({ page }) => {
  // 8:30 AM on 10/3 is still the night of 10/2 by the clock (9 AM cutover): the night the row hands off.
  await openStorm(page, handoffWorld(), { clockAt: at('08:30') });
  await expect(card(page)).toBeVisible();
  await expect(card(page).locator('h2')).toHaveText('Handoff from Night of 10/2 · 8:00 AM');
  expect(await leftIds(page)).toEqual(['S4', 'S3', 'S2']);
});

test('after a quiet night the old card does not come back the next day', async ({ page }) => {
  // The night of 10/2 was handed off at 8:00 on 10/3. Night shift on at 6 PM on 10/3, nothing tapped that
  // night, so the 8 AM run on 10/4 handed off nothing. At 9:30 on 10/4 (the day of 10/4) the only handoff is
  // the night of 10/2's, whose day was 10/3: no card.
  const w = handoffWorld();
  w.storms.push({ id: 'ST-3', seq: 3, kind: 'night_on', storm_id: 'ST-1', at: at('18:00'), by_name: 'Matthew' });
  await openStorm(page, w, { token: 'tok-matt', clockAt: '2026-10-04T09:30:00-08:00' });
  await expect(page.locator('#shiftnow')).toHaveText('Day shift');
  await expect(page.locator('[data-liveroute="R1"]')).toBeVisible();
  await expect(card(page)).toBeHidden();
});

test('the card is hidden with no handoff', async ({ page }) => {
  const w = handoffWorld(); w.storms = [START_ROW];
  await openStorm(page, w, { clockAt: HO_DAY });
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await expect(page.locator('[data-shiftsite="S5"]')).toBeVisible();
  await expect(card(page)).toBeHidden();
});

test('the card goes at Close storm', async ({ page }) => {
  const w = handoffWorld();
  await openStorm(page, w, { clockAt: HO_DAY });
  await expect(card(page)).toBeVisible();
  w.storms.push({ id: 'ST-3', seq: 3, kind: 'end', storm_id: 'ST-1', at: at('09:35'), by_name: 'Matthew' });
  await pollNow(page);
  await expect(page.locator('#stormhead')).toHaveText('No storm open');
  await expect(card(page)).toBeHidden();
});

test("the next night's handoff replaces the card", async ({ page }) => {
  // The storm runs on: night shift on at 6 PM on 10/3, TUDOR-TRANSIT cleared that night at 11 PM (seq 6),
  // and the 8 AM run hands off the night of 10/3 at 8:00 on 10/4 (seq 4, log_seq 6). At 9:30 on 10/4 the
  // card is that handoff's, and night left the two ranked sites (PAC done on 10/2, TUDOR-TRANSIT on 10/3).
  const w = handoffWorld();
  w.storms.push({ id: 'ST-3', seq: 3, kind: 'night_on', storm_id: 'ST-1', at: at('18:00'), by_name: 'Matthew' },
    { ...HANDOFF_ROW, id: 'ST-4', seq: 4, shift_id: 'night-2026-10-03', at: '2026-10-04T08:00:00.000-08:00', log_seq: 6 });
  w.log.push(logRow(6, 'S2', 'whole', 'cleared', 'Alex Test', { shift_id: 'night-2026-10-03', at: '2026-10-03T23:00:00.000-08:00' }));
  await openStorm(page, w, { token: 'tok-matt', clockAt: '2026-10-04T09:30:00-08:00' });
  await expect(card(page).locator('h2')).toHaveText('Handoff from Night of 10/3 · 8:00 AM');
  expect(await leftIds(page)).toEqual(['S4', 'S3']);
});

test('a day tap on a leftover shows "Started by" on the next poll; a finished one moves last with Done', async ({ page }) => {
  const w = handoffWorld();
  await openStorm(page, w, { clockAt: HO_DAY });
  await expect(page.locator('[data-leftover="S3"]')).toHaveText('LEFT-RANK-2 · 2 of 5 walks · Problem: ice at door');
  await page.evaluate(() => { window.__sameLoad = true; });
  // 9:41: Jordan clears Walk C at LEFT-RANK-2 from another phone. This one hears it on its next poll.
  w.log.push(dayTap(6, 'S3', 'Z33', 'cleared', 'Jordan Demo', 'C03', '09:41'));
  await pollNow(page);
  await expect(page.locator('[data-leftover="S3"]')).toHaveText('LEFT-RANK-2 · 3 of 5 walks · Problem: ice at door · Started by Jordan Demo 9:41');
  // 9:50: Alex clears LEFT-RANK-1's one walk. It is done, and goes to the end of the list.
  w.log.push(dayTap(7, 'S4', 'whole', 'cleared', 'Alex Test', 'C01', '09:50'));
  await pollNow(page);
  await expect(page.locator('[data-leftover="S4"]')).toHaveText('LEFT-RANK-1 · 1 of 1 walks · Started by Alex Test 9:50 · Done 9:50');
  expect(await leftIds(page)).toEqual(['S3', 'S2', 'S4']);
  await expect(page.locator('[data-leftover="S4"]')).toHaveClass(/(^|\s)done(\s|$)/);
  await expect(page.locator('[data-leftover="S3"]')).not.toHaveClass(/(^|\s)done(\s|$)/);
  expect(await page.evaluate(() => window.__sameLoad)).toBe(true); // no reload
});

test("tapping a leftover opens that site's walks; Back returns to the card", async ({ page }) => {
  const w = handoffWorld(); w.clock = at('09:35'); // the fake stamps Jordan's tap 9:35
  const calls = await openStorm(page, w, { clockAt: HO_DAY });
  await expect(card(page)).toBeVisible();
  await page.click('[data-leftover="S3"]');
  await expect(page.locator('#siteBack')).toBeVisible();
  await expect(card(page)).toBeHidden();
  expect(await idsOf(page, 'data-walkrow')).toEqual(['S3|Z31', 'S3|Z32', 'S3|Z33', 'S3|Z34', 'S3|Z35']);
  await expect(walkRow(page, 'S3|Z34')).toContainText('Problem · Alex Test · 6:20 AM');
  await expect.poll(() => backSteps(page)).toEqual(['route']);
  await walkBtn(page, 'S3|Z33', 'cleared').click();
  await expect(walkRow(page, 'S3|Z33')).toContainText('Cleared · Jordan Demo · 9:35 AM');
  expect(tapCalls(calls).at(-1).body).toMatchObject({ site_id: 'S3', zone_id: 'Z33', state: 'cleared' });
  await page.goBack(); // the phone's Back
  await expect(page.locator('#siteBack')).toBeHidden();
  await expect(page.locator('[data-leftover="S3"]')).toHaveText('LEFT-RANK-2 · 3 of 5 walks · Problem: ice at door · Started by Jordan Demo 9:35');
  expect(await backSteps(page)).toEqual([]);
  // The in-app ‹ Back does the same, and takes its step with it.
  await page.click('[data-leftover="S2"]');
  await expect(walkRow(page, 'S2|whole')).toBeVisible();
  await page.click('#siteBack');
  await expect(card(page)).toBeVisible();
  await expect.poll(() => backSteps(page)).toEqual([]);
});

// LEFT-RANK-2 (callout 2"): 2" measured by Alex at 9:20, after its last tap (6:20): at its callout.
// LEFT-RANK-1 (callout 1"): 0.5" measured at 9:25: under it. Neither site has a point: no estimate, no fetch.
const calloutLeftovers = () => {
  const w = handoffWorld();
  w.sites = w.sites.map((s) => (s.id === 'S3' ? { ...s, callout_in: 2 } : s.id === 'S4' ? { ...s, callout_in: 1 } : s));
  w.log.push({ ...depthRow(6, 'S3', 2, at('09:20')), shift_id: DAY3 }, { ...depthRow(7, 'S4', 0.5, at('09:25')), shift_id: DAY3 });
  return w;
};

test('a leftover whose measured new snow is at its callout shows the callout line; one under it shows none', async ({ page }) => {
  const seen = await nws(page);
  await openStorm(page, calloutLeftovers(), { token: 'tok-matt', clockAt: HO_DAY });
  await expect(card(page).locator('[data-leftsite="S3"] .handoff-callout')).toHaveText('LEFT-RANK-2 · 2" measured 9:20 AM by Alex Test · callout 2"');
  await expect(card(page).locator('[data-leftsite="S4"]')).toBeVisible();
  await expect(card(page).locator('[data-leftsite="S4"] .handoff-callout')).toHaveCount(0);
  await expect(card(page).locator('[data-leftsite="S2"] .handoff-callout')).toHaveCount(0); // no callout set
  // A depth reading is not a tap: neither line says "Started by".
  await expect(page.locator('[data-leftover="S3"]')).toHaveText('LEFT-RANK-2 · 2 of 5 walks · Problem: ice at door');
  await expect(page.locator('[data-leftover="S4"]')).toHaveText('LEFT-RANK-1 · Not started');
  expect(gridHits(seen)).toBe(0);
});

test('a crew card shows the same measured callout line, and the crew phone never asks the NWS for snowfall', async ({ page }) => {
  const seen = await nws(page);
  await openStorm(page, calloutLeftovers(), { clockAt: HO_DAY }); // Jordan
  await expect(card(page).locator('[data-leftsite="S3"] .handoff-callout')).toHaveText('LEFT-RANK-2 · 2" measured 9:20 AM by Alex Test · callout 2"');
  await expect(card(page).locator('[data-leftsite="S4"] .handoff-callout')).toHaveCount(0);
  await expect(page.locator('#callouts')).toHaveCount(0); // the Callouts box stays Matt's and the leads'
  expect(gridHits(seen)).toBe(0);
});

// ---- Hand off now: the night of 10/2 at 6:30 AM, nothing handed off yet ----
// Only the night Post is up: Alex leads N1 and N2 (a posted night lead), Jordan rides N1 (a member).
const nightWorld = () => { const w = handoffWorld(); w.posts = [HO_NIGHT_POST]; w.storms = [START_ROW]; w.clock = at('06:30'); return w; };
const handOffCalls = (calls) => calls.filter((c) => c.body.action === 'handOff');

test('Hand off now is in the live view at 6:30 for Matt; the posted night lead has none (the dispatcher\'s)', async ({ page, browser }) => {
  await openStorm(page, nightWorld(), { token: 'tok-matt', clockAt: HO_NIGHT });
  await expect(page.locator('#shiftnow')).toHaveText('Night shift');
  await expect(page.locator('#handOffNow')).toBeVisible();
  await expect(page.locator('#handOffNow')).toHaveText('Hand off now');
  const lead = await browser.newContext({ timezoneId: 'America/Anchorage', viewport: { width: 390, height: 844 } }); // as playwright.config.js
  try {
    const p2 = await lead.newPage();
    await openStorm(p2, nightWorld(), { token: 'tok-alex', clockAt: HO_NIGHT });
    await expect(p2.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
    await expect(walkBtn(p2, 'S1|Z1', 'cleared')).toBeVisible();
    await expect(p2.locator('#stormctl')).toHaveCount(0);
    await expect(p2.locator('#handOffNow')).toHaveCount(0);
  } finally { await lead.close(); }
});

test('a member never gets Hand off now', async ({ page }) => {
  await openStorm(page, nightWorld(), { clockAt: HO_NIGHT }); // Jordan, a member of N1
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await expect(walkBtn(page, 'S1|Z1', 'cleared')).toBeVisible();
  await expect(page.locator('#handOffNow')).toBeHidden();
});

test('Hand off now is gone by day (10 AM)', async ({ page }) => {
  const w = nightWorld(); w.clock = at('10:00');
  await openStorm(page, w, { token: 'tok-matt', clockAt: at('10:00') });
  await expect(page.locator('#shiftnow')).toHaveText('Day shift');
  await expect(ctl(page, 'end')).toBeVisible();
  await expect(page.locator('#handOffNow')).toBeHidden();
});

test("Hand off now asks first, in Matt's words; Yes sends handOff and the night shows as handed off", async ({ page }) => {
  const w = nightWorld();
  const calls = await openStorm(page, w, { token: 'tok-matt', clockAt: HO_NIGHT });
  await page.click('#handOffNow');
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#dlgIn h2')).toHaveText('Hand off to day now?');
  await expect(page.locator('#dlgIn p')).toHaveText("The night's sheets are saved and the day crew sees what's left.");
  await expect(page.locator('#ho_yes')).toHaveText('Yes, hand off');
  await expect(page.locator('#dlgClose')).toHaveText('Cancel');
  await page.click('#dlgClose');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(handOffCalls(calls)).toHaveLength(0); // Cancel sends nothing
  await page.click('#handOffNow');
  await page.click('#ho_yes');
  await expect.poll(() => handOffCalls(calls).length).toBe(1);
  // The phone sends the action alone: the server stamps who, when, which night and the marks.
  expect(Object.keys(handOffCalls(calls)[0].body).sort()).toEqual(['action', 'token']);
  // On paper: the night of 10/2; the newest Log seq is 5; no Visits or Trucks rows (0); the night Post crews N1 and N2.
  expect(w.storms.at(-1)).toMatchObject({ kind: 'handoff', storm_id: 'ST-1', shift_id: SHIFT, at: at('06:30'), by_name: 'Matthew',
    log_seq: 5, visit_seq: 0, truck_seq: 0, night_routes: ['R1', 'R2'] });
  // Handed off: the button gives way to the handoff's line, and Matt's sheets line waits for its files.
  await expect(page.locator('#handoffdone')).toHaveText('Handoff from Night of 10/2 · 6:30 AM · by Matthew');
  await expect(page.locator('#handOffNow')).toHaveCount(0);
  await expect(page.locator('#sheetsstatus')).toHaveText('Handoff sheets: making…');
  // Still the night of 10/2, the night just handed off: the card is up from the handoff on (ruling, fix round 1).
  await expect(card(page)).toBeVisible();
  await expect(card(page).locator('h2')).toHaveText('Handoff from Night of 10/2 · 6:30 AM · by Matthew');
});

test('a refused Hand off now shows its reason: nothing tapped tonight', async ({ page }) => {
  const w = nightWorld(); w.log = [];
  const calls = await openStorm(page, w, { token: 'tok-matt', clockAt: HO_NIGHT });
  await page.click('#handOffNow');
  await page.click('#ho_yes');
  await expect(page.locator('#handofferr')).toHaveText('Not saved: Nothing to hand off yet');
  expect(handOffCalls(calls)).toHaveLength(1);
  expect(w.storms).toHaveLength(1); // nothing was written
  await expect(page.locator('#handOffNow')).toBeVisible(); // it can be tapped again once the crew have tapped
});

test('two phones: the second Hand off now is refused with the first one\'s time, and the phone catches up', async ({ page }) => {
  const w = nightWorld();
  w.crew = w.crew.map((c) => (c.id === 'C01' ? { ...c, dispatch: true } : c)); // Alex's phone runs the night as the dispatcher
  await openStorm(page, w, { token: 'tok-alex', clockAt: HO_NIGHT });
  await expect(page.locator('#handOffNow')).toBeVisible();
  // Matt's phone handed off at 6:20; Alex's has not heard yet.
  w.storms.push({ ...HANDOFF_ROW, at: at('06:20'), by_name: 'Matthew' });
  await page.click('#handOffNow');
  await page.click('#ho_yes');
  await expect(page.locator('#handofferr')).toHaveText('Not saved: Already handed off at 6:20 AM');
  expect(w.storms.filter((r) => r.kind === 'handoff')).toHaveLength(1);
  // The refusal makes the phone ask again: the handoff arrives, and the button gives way to its line.
  await expect(page.locator('#handoffdone')).toHaveText('Handoff from Night of 10/2 · 6:20 AM · by Matthew');
  await expect(page.locator('#handOffNow')).toHaveCount(0);
});

test("the next night gets Hand off now again: last night's handoff is not tonight's", async ({ page }) => {
  // The night of 10/2 was handed off at 8:00 on 10/3. Night shift on at 6 PM on 10/3: at 10 PM it is the night
  // of 10/3, which has no handoff yet, so the button is back and no "handed off" line shows.
  const w = handoffWorld(); w.clock = at('22:00');
  w.storms.push({ id: 'ST-3', seq: 3, kind: 'night_on', storm_id: 'ST-1', at: at('18:00'), by_name: 'Matthew' });
  await openStorm(page, w, { token: 'tok-matt', clockAt: '2026-10-03T22:00:00-08:00' });
  await expect(page.locator('#shiftnow')).toHaveText('Night shift');
  await expect(page.locator('#handOffNow')).toBeVisible();
  await expect(page.locator('#handoffdone')).toBeHidden();
});

// The handoff's Sheets rows (snow-app-script Task 3): made_for 'handoff', for_seq = the handoff's seq (2), end_seq null.
const hoSheet = (n, kind, route, shift, name, status) => ({ id: 'SH-' + n, seq: n, storm_id: 'ST-1', made_for: 'handoff', for_seq: 2, kind,
  route_id: route, shift_id: shift, end_seq: null, file_id: status === 'saved' ? 'f' + n : '', url: '', name, made_at: at('08:01'), status,
  error: status === 'failed' ? 'Drive said no' : '', updated: false, by_name: 'Sidewalk' });

test("Matt's sheets line after a handoff: making, then the night's saved count; a failed one offers Retry", async ({ page }) => {
  const w = handoffWorld();
  w.sheets = [{ ...hoSheet(1, 'route', 'R1', SHIFT, 'N1 Night of 10-2.pdf', 'failed'), storm_id: 'ST-0' }]; // another storm's: never counted
  const calls = await openStorm(page, w, { token: 'tok-matt', clockAt: at('08:05') });
  const status = page.locator('#sheetsstatus');
  await expect(status).toHaveText('Handoff sheets: making…'); // 5 minutes after the handoff: no Retry yet
  await page.clock.fastForward(6 * 60 * 1000); // 8:11, 11 minutes after it
  await pollNow(page);
  await expect(status).toHaveText('Handoff sheets: making… · Retry');
  // The job's set: the night's two route sheets and its day sheet, all saved. The count is the night's (2).
  // The day sheet is the left-by-night one (route ''): at 8:00 the day had no plan (the day Post went up at 8:30,
  // and nobody was moved on the Board), so that is the one day sheet the server's set holds (final review M3: the
  // line now counts only sheets still in the set, and this test used to hold two day sheets the set never had).
  w.sheets.push(hoSheet(2, 'route', 'R1', SHIFT, 'N1 Night of 10-2.pdf', 'saved'), hoSheet(3, 'route', 'R2', SHIFT, 'N2 Night of 10-2.pdf', 'saved'),
    hoSheet(4, 'day', '', DAY3, 'Day handoff 10-3 (left by night).pdf', 'saved'));
  await pollNow(page);
  await expect(status).toHaveText('Night sheets saved at handoff 8:00 AM (2)');
  await expect(page.locator('#retrySheets')).toHaveCount(0);
  // The day sheet made again, and failed: the newest row per sheet stands, so 1 not saved, with Retry.
  w.sheets.push(hoSheet(6, 'day', '', DAY3, 'Day handoff 10-3 (left by night).pdf', 'failed'));
  await pollNow(page);
  await expect(status).toHaveText('Handoff sheets: 1 not saved · Retry');
  await page.click('#retrySheets');
  await expect.poll(() => calls.filter((c) => c.body.action === 'retrySheets').length).toBe(1);
  expect(calls.filter((c) => c.body.action === 'retrySheets')[0].body).toMatchObject({ storm_id: 'ST-1' });
});

test("Matt's line counts the handoff's night set: 1 of 2 saved is not \"saved\"", async ({ page }) => {
  // The handoff's night set, the server's rule (snow-app-script handoffJobs_): sheetsFor at the handoff moment
  // (Log, Visits, Trucks cut at the marks; Posts and Moves made by 8:00), that night's pairs on night_routes
  // [R1, R2]. On paper: N1 (its taps), N2 (Alex on the 5:30 PM night Post): 2. D1 is not a night route.
  const w = handoffWorld();
  w.sheets = [hoSheet(1, 'route', 'R1', SHIFT, 'N1 Night of 10-2.pdf', 'saved'), hoSheet(2, 'day', 'R3', DAY3, 'D1 Day handoff 10-3.pdf', 'saved'),
    hoSheet(3, 'day', 'R2', DAY3, 'N2 Day handoff 10-3.pdf', 'saved')];
  await openStorm(page, w, { token: 'tok-matt', clockAt: at('08:05') });
  const status = page.locator('#sheetsstatus');
  await expect(status).toHaveText('Handoff sheets: 1 of 2 saved · making…'); // 5 minutes: still being made
  await expect(page.locator('#retrySheets')).toHaveCount(0);
  // 8:12. Meanwhile Matt re-posted the night at 8:10 with nobody on N2. The handoff's set is the 8:00 one, so
  // N2's night sheet is still owed (a count from the live Posts would drop it and say "(1)").
  w.posts.push({ ...HO_NIGHT_POST, id: 'P-night-2', posted_at: at('08:10'), routes: hoRoutes({}, { lead: 'C01', members: ['C03'] }, {}) });
  await page.clock.fastForward(7 * 60 * 1000); // its 20 s tick polls, and carries the re-post
  await pollNow(page);
  await expect.poll(async () => (await phoneState(page)).posts.map((p) => p.id)).toContain('P-night-2'); // the phone holds it
  await expect(status).toHaveText('Handoff sheets: 1 of 2 saved · Retry');
  w.sheets.push(hoSheet(4, 'route', 'R2', SHIFT, 'N2 Night of 10-2.pdf', 'saved'));
  await pollNow(page);
  await expect(status).toHaveText('Night sheets saved at handoff 8:00 AM (2)');
  await expect(page.locator('#retrySheets')).toHaveCount(0);
});

// Final review M3 (10/5/26): the server owes only the sheets still in a handoff's set (snow-app-script owedIn_), so a
// failed row for a sheet that has left the set is owed by nobody, and its Retry could only hear "That storm is open".
// Matt's line counts a failed row only while its sheet is in the set: the night sheets (CrewHandoff.nightSheets) and
// the day sheets of the handoff moment (one per crewed day route, else the left-by-night one).
test("Matt's handoff line leaves out a failed sheet the set no longer holds: no Retry the server would refuse", async ({ page, browser }) => {
  // (a) N2 archived after its night sheet failed. The set at the moment, by hand: sheetsFor on LIVE routes only, so
  //     N1 (its taps), and not N2 -> night set {N1}. Day: no plan at 8:00 (the day Post is 8:30's) -> {left by night}.
  //     Rows: N1 saved (in), N2 failed (out), left-by-night saved (in) -> nothing failed, 1 of 1 night: "(1)".
  const a = handoffWorld();
  a.routes = a.routes.map((r) => (r.id === 'R2' ? { ...r, archived: true } : r));
  a.sheets = [hoSheet(1, 'route', 'R1', SHIFT, 'N1 Night of 10-2.pdf', 'saved'), hoSheet(2, 'route', 'R2', SHIFT, 'N2 Night of 10-2.pdf', 'failed'),
    hoSheet(3, 'day', '', DAY3, 'Day handoff 10-3 (left by night).pdf', 'saved')];
  await openStorm(page, a, { token: 'tok-matt', clockAt: at('08:05') });
  await expect(page.locator('#sheetsstatus')).toHaveText('Night sheets saved at handoff 8:00 AM (1)');
  await expect(page.locator('#retrySheets')).toHaveCount(0);

  // (b) A left-by-night row from a run that could not work out the day part (it failed, seq 3), and the day sheet a
  //     later run made once it could (seq 4). At 7:30 Matt put Alex on D1 as lead, after the 5:30 PM night Post: the
  //     Board is the day's plan at 8:00, so the set's day sheet is D1's, not the left-by-night one.
  //     Rows: N1, N2 saved (the night set {N1, N2}), left by night failed (out), D1 saved (in) -> "(2)", no Retry.
  const ctx = await browser.newContext({ timezoneId: 'America/Anchorage', viewport: { width: 390, height: 844 } }); // as playwright.config.js
  try {
    const p2 = await ctx.newPage();
    const b = handoffWorld();
    b.moves = [{ id: 'M1', rev: 1, at: at('07:30'), worker: 'C01', to_route: 'R3', role: 'lead' }];
    b.sheets = [hoSheet(1, 'route', 'R1', SHIFT, 'N1 Night of 10-2.pdf', 'saved'), hoSheet(2, 'route', 'R2', SHIFT, 'N2 Night of 10-2.pdf', 'saved'),
      { ...hoSheet(3, 'day', '', DAY3, 'Day handoff 10-3 (left by night).pdf', 'failed'), error: 'no day part' },
      hoSheet(4, 'day', 'R3', DAY3, 'D1 Day handoff 10-3.pdf', 'saved')];
    await openStorm(p2, b, { token: 'tok-matt', clockAt: at('08:05') });
    const status = p2.locator('#sheetsstatus');
    await expect(status).toHaveText('Night sheets saved at handoff 8:00 AM (2)');
    await expect(p2.locator('#retrySheets')).toHaveCount(0);
    // A failed sheet that IS in the set still says so, with Retry: D1's day sheet made again, and failed.
    b.sheets.push(hoSheet(5, 'day', 'R3', DAY3, 'D1 Day handoff 10-3.pdf', 'failed'));
    await pollNow(p2);
    await expect(status).toHaveText('Handoff sheets: 1 not saved · Retry');
  } finally { await ctx.close(); }
});

test('after Close storm, a night the handoff saved counts as saved: no false "of" and no Retry', async ({ page }) => {
  // Closed at 10:00 on 10/3; read 20 minutes later. The sheets this phone expects (CrewRouteSheet.sheetsFor), by hand:
  //   night of 10/2: N1 (its taps), N2 (Alex posted); day of 10/3: D1 (Jordan's 9:41 tap), N2 (Alex on the day Post).
  //   D1 has no night sheet (no tap, nobody on it in the night Post); N1 no day sheet (no tap, empty in the day Post). 4.
  // The End made only the two day sheets: both nights were saved at the handoff and did not change after it.
  // The handoff's first try at N2's night failed (seq 2); it is retried below.
  const w = handoffWorld();
  w.storms.push({ id: 'ST-3', seq: 3, kind: 'end', storm_id: 'ST-1', at: at('10:00'), by_name: 'Matthew' });
  w.log.push(dayTap(6, 'S5', 'whole', 'cleared', 'Jordan Demo', 'C03', '09:41'));
  const endSheet = (n, route, name) => ({ ...hoSheet(n, 'route', route, DAY3, name, 'saved'), made_for: 'end', for_seq: 3, end_seq: 3 });
  w.sheets = [hoSheet(1, 'route', 'R1', SHIFT, 'N1 Night of 10-2.pdf', 'saved'), hoSheet(2, 'route', 'R2', SHIFT, 'N2 Night of 10-2.pdf', 'failed'),
    hoSheet(3, 'day', 'R3', DAY3, 'D1 Day handoff 10-3.pdf', 'saved'), hoSheet(4, 'day', 'R2', DAY3, 'N2 Day handoff 10-3.pdf', 'saved'),
    endSheet(5, 'R3', 'D1 Day of 10-3.pdf'), endSheet(6, 'R2', 'N2 Day of 10-3.pdf')];
  await openStorm(page, w, { token: 'tok-matt', clockAt: at('10:20') });
  await expect(page.locator('#stormhead')).toHaveText('No storm open');
  // N2's night stands on the handoff's failed row: that night has no saved record.
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 1 not saved · Retry');
  // Its Retry saves it: every expected sheet is now saved, the days by the End's rows and the nights by the handoff's.
  w.sheets.push(hoSheet(7, 'route', 'R2', SHIFT, 'N2 Night of 10-2.pdf', 'saved'));
  await pollNow(page);
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 4 saved');
  await expect(page.locator('#retrySheets')).toHaveCount(0);
});

test('Print sheets lists the day handoff sheets after the route sheets, each named as its PDF', async ({ page }) => {
  // On paper (Matt, 9:30, storm open): route sheets N1 and N2 for the night of 10/2 (the day Post's shift is past
  // the storm's latest logged shift, so it adds none yet), then one day handoff sheet per crewed day route, by
  // name: D1, N2. Four sheets.
  await stubPrint(page);
  await openStorm(page, handoffWorld(), { token: 'tok-matt', clockAt: HO_DAY });
  await expect(card(page)).toBeVisible();
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  await expect(page.locator('#printbar .muted')).toHaveText('4 sheets');
  const sheets = page.locator('#printsheets .sheet');
  await expect(sheets).toHaveCount(4);
  await expect(sheets.nth(0).locator('h1')).toHaveText('Route N1Night of 10/2');
  await expect(sheets.nth(1).locator('h1')).toHaveText('Route N2Night of 10/2');
  await expect(page.locator('#printsheets .printname')).toHaveText(['D1 Day handoff 10-3.pdf', 'N2 Day handoff 10-3.pdf']);
  await expect(sheets.nth(2).locator('h1')).toHaveText('Route D1Day of 10/3');
  await expect(sheets.nth(2)).toContainText('Handoff from Night of 10/2 · 8:00 AM');
  await expect(sheets.nth(2)).toContainText('Left by night (3)');
  await expect(sheets.nth(2).locator('.site').filter({ hasText: 'LEFT-RANK-2' })).toContainText('2 of 5 walks · Problem: ice at door');
  await expect(sheets.nth(3).locator('h1')).toHaveText('Route N2Day of 10/3');
  // The day sheet's own style came with it, kept inside the print view.
  expect(await sheets.nth(2).locator('h2.part').first().evaluate((e) => getComputedStyle(e).borderBottomStyle)).toBe('solid');
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('header h1')).fontFamily)).not.toMatch(/Arial/);
  // The file name is for the screen; on paper the sheet's own heading says what it is.
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('#printsheets .printname').first()).toBeHidden();
  await expect(sheets.nth(2)).toBeVisible();
});

test('without lib/handoff.js the Storm tab still works: no card, no throw, and Print makes the route sheets', async ({ page, browser }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route((u) => u.href.endsWith('/lib/handoff.js'), (r) => r.abort());
  await stubPrint(page);
  await openStorm(page, handoffWorld(), { token: 'tok-matt', clockAt: HO_DAY });
  expect(await page.evaluate(() => typeof CrewHandoff)).toBe('undefined'); // the block really held
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await expect(page.locator('[data-liveroute="R1"]')).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  await page.click('#printSheets');
  await expect(page.locator('#printsheets .sheet')).toHaveCount(2);
  await expect(page.locator('#printsheets .printname')).toHaveCount(0);
  // A crew phone missing the file too.
  const crew = await browser.newContext({ timezoneId: 'America/Anchorage', viewport: { width: 390, height: 844 } }); // as playwright.config.js
  try {
    const p2 = await crew.newPage();
    p2.on('pageerror', (e) => errors.push(String(e)));
    await p2.route((u) => u.href.endsWith('/lib/handoff.js'), (r) => r.abort());
    await openStorm(p2, handoffWorld(), { clockAt: HO_DAY });
    await expect(p2.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
    await expect(walkBtn(p2, 'S5|whole', 'cleared')).toBeVisible();
    await expect(p2.locator('#handoff')).toHaveCount(0);
  } finally { await crew.close(); }
  expect(errors).toEqual([]);
});

test("without lib/handoff.js at night Matt's live view still draws, with Hand off now (the server decides)", async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route((u) => u.href.endsWith('/lib/handoff.js'), (r) => r.abort());
  await openStorm(page, nightWorld(), { token: 'tok-matt', clockAt: HO_NIGHT });
  expect(await page.evaluate(() => typeof CrewHandoff)).toBe('undefined');
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await expect(page.locator('#shiftnow')).toHaveText('Night shift');
  await expect(page.locator('[data-liveroute="R1"]')).toBeVisible();
  await expect(page.locator('#handOffNow')).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a card that throws while it is drawn leaves the rest of the Storm tab drawn', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const w = handoffWorld();
  await openStorm(page, w, { clockAt: HO_DAY }); // Jordan
  await expect(card(page)).toBeVisible();
  // One of the card's words breaks (a bad copy of lib/handoff.js, say); the next redraw is a poll's.
  await page.evaluate(() => { CrewHandoff.leftoverParts = () => { throw new Error('broken leftover line'); }; });
  w.log.push(dayTap(6, 'S5', 'whole', 'cleared', 'Alex Test', 'C01', '09:40'));
  await pollNow(page);
  await expect(walkRow(page, 'S5|whole')).toContainText('Cleared · Alex Test · 9:40 AM'); // the poll landed and drew
  await expect(card(page)).toHaveCount(0);
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await expect(walkBtn(page, 'S5|whole', 'treated')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a day handoff sheet whose page cannot be read is left out and said, not printed as a bare name', async ({ page }) => {
  // D1's page comes back with no <body>: only N2's day sheet prints after the two route sheets.
  await stubPrint(page);
  await openStorm(page, handoffWorld(), { token: 'tok-matt', clockAt: HO_DAY });
  await expect(card(page)).toBeVisible();
  await page.evaluate(() => {
    const real = CrewHandoff.handoffHtml;
    CrewHandoff.handoffHtml = (data, id, madeAt) => (id === 'R3' ? '<p>no page here</p>' : real(data, id, madeAt));
  });
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  await expect(page.locator('#printbar .muted')).toHaveText('3 sheets');
  await expect(page.locator('#printsheets .printname')).toHaveText(['N2 Day handoff 10-3.pdf']);
  await expect(page.locator('#printsheets .sheet')).toHaveCount(3);
  await expect(page.locator('#printsheets .sheet').nth(2).locator('h1')).toHaveText('Route N2Day of 10/3');
  await expect(page.locator('#toast')).toHaveText("1 day handoff sheet couldn't be built on this phone.");
});

// ---------- Roster self-service (Matt, 10/6/26) ----------
// A person fills out their own card from their phone; Matt approves the Inventory request and
// taps Add to crew on the Roster tab; crew edit their own card from Tonight. The server keeps
// everything Matt owns: what leaves the phone is the self fields and nothing else.
const SELF_FIELDS = ['phone', 'photo_thumb', 'can_drive', 'valid_id', 'on_call', 'cold_rated', 'can_operate', 'seasons', 'gear', 'emergency_name', 'emergency_phone', 'home_area', 'card_line'];
const pngOf = (page) => page.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400;
  const g = c.getContext('2d'); g.fillStyle = '#a73'; g.fillRect(0, 0, 600, 400); return c.toDataURL('image/png').split(',')[1]; });
// Inventory with a live request list: Approve and Reject change it, as the real one does.
function invWithRequests(list) {
  return (p) => {
    if (p.action === 'getProfiles') return { profiles: list };
    if (p.action === 'approveProfile' || p.action === 'rejectProfile') {
      const hit = list.find((x) => String(x.id) === p.id);
      if (hit) hit.status = p.action === 'approveProfile' ? 'approved' : 'rejected';
      return { success: !!hit };
    }
    return {};
  };
}

test('self-service: not on the roster, the card is theirs to fill; Save sends only the self fields, the picture as a JPEG, never a name; then the pending screen', async ({ page }) => {
  const calls = await open(page, { token: 'tok-nina', snow: fakeSnow(world()) });
  await expect(page.locator('#notroster')).toContainText('Nina Nursery');
  await expect(page.locator('#signout')).toBeVisible();
  await page.click('#fillCard');
  await expect(page.locator('#s_title')).toHaveText('Nina Nursery');
  await expect(page.locator('#s_photo_cam')).toHaveAttribute('capture', 'user');   // the front camera on a phone
  await page.fill('#s_phone', ' 555-0199 ');
  await page.selectOption('#s_can_drive', 'yes');
  await page.selectOption('#s_valid_id', 'no');
  // roster-2: cold-rated is theirs to claim; Smokes is not asked; the emergency contact is theirs to fill.
  await expect(page.locator('#s_smokes')).toHaveCount(0);
  await page.selectOption('#s_cold_rated', 'yes');
  await page.fill('#s_emergency_name', ' Pat Nursery ');
  await page.fill('#s_emergency_phone', '555-0911');
  await page.check('input[data-sop][value="blower"]');
  await page.fill('#s_seasons', '2');
  await page.selectOption('#s_gear', 'needs_issued');
  const png = await pngOf(page);
  await page.locator('#s_photo_file').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(page.locator('#s_photo_msg')).toContainText('Picture ready');
  await page.click('#s_save');
  await expect(page.locator('#pendingcard')).toBeVisible();
  await expect(page.locator('#pendingcard')).toContainText('Your card is in');
  await expect(page.locator('#pendingcard')).toContainText('555-0199');
  await expect(page.locator('#pendingcard')).toContainText('Pat Nursery · 555-0911');
  await expect(page.locator('#pendingcard')).not.toContainText('Smokes');
  await expect(page.locator('#pendingcard img.av')).toHaveAttribute('src', /^data:image\/jpeg/);
  const c = calls.find((x) => x.body && x.body.action === 'saveMyCard');
  expect(Object.keys(c.body.card).sort()).toEqual(SELF_FIELDS.slice().sort());
  expect(c.body.card).toMatchObject({ phone: '555-0199', can_drive: true, valid_id: false, on_call: null, cold_rated: true, can_operate: ['blower'], seasons: 2, gear: 'needs_issued',
    emergency_name: 'Pat Nursery', emergency_phone: '555-0911' });
  expect('smokes' in c.body.card).toBe(false);
  expect(c.body.card.photo_thumb).toMatch(/^data:image\/jpeg;base64,/);
  expect(c.body.card.photo_thumb.length).toBeLessThan(30000);
  expect('name' in c.body.card).toBe(false);
  expect(c.body.token).toBe('tok-nina');
  expect(c.contentType).toContain('text/plain');
});

// Pictures (Matt, 10/7/26 field test: Gene's 160 px picture stretched over a 140+ px tile was blurry):
// stored at 240 px on the long side. The server caps the data URL at 30,000 characters, so a
// noisy picture is squeezed (lower quality, then smaller) until it fits, instead of being refused.
const noisyPngOf = (page) => page.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 600;
  const g = c.getContext('2d'); const d = g.createImageData(600, 600); for (let i = 0; i < d.data.length; i++) d.data[i] = (i % 4 === 3) ? 255 : Math.floor(Math.random() * 256);
  g.putImageData(d, 0, 0); return c.toDataURL('image/png').split(',')[1]; });
const sizeOf = (page, src) => page.evaluate((s) => new Promise((res) => { const i = new Image(); i.onload = () => res([i.naturalWidth, i.naturalHeight]); i.src = s; }), src);

test('self-service: pictures are stored at 240 px; a noisy one is squeezed under the server cap, never refused', async ({ page }) => {
  const calls = await open(page, { token: 'tok-nina', snow: fakeSnow(world()) });
  await page.click('#fillCard');
  await page.locator('#s_photo_file').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: Buffer.from(await pngOf(page), 'base64') });
  await expect(page.locator('#s_photo_msg')).toContainText('Picture ready');
  await page.click('#s_save');
  await expect(page.locator('#pendingcard')).toBeVisible();
  const flat = calls.find((x) => x.body && x.body.action === 'saveMyCard').body.card.photo_thumb;
  expect(await sizeOf(page, flat)).toEqual([240, 160]);                       // 600x400 scaled to the 240 px long side
  expect(flat.length).toBeLessThan(30000);
  await page.click('#editCard');
  await page.locator('#s_photo_file').setInputFiles({ name: 'noise.png', mimeType: 'image/png', buffer: Buffer.from(await noisyPngOf(page), 'base64') });
  await expect(page.locator('#s_photo_msg')).toContainText('Picture ready');
  await page.click('#s_save');
  await expect(page.locator('#pendingcard')).toBeVisible();
  const noisy = calls.filter((x) => x.body && x.body.action === 'saveMyCard').at(-1).body.card.photo_thumb;
  expect(noisy).toMatch(/^data:image\/jpeg;base64,/);
  expect(noisy.length).toBeLessThan(30000);                                   // squeezed, not refused
  const [nw] = await sizeOf(page, noisy);
  expect(nw).toBeLessThanOrEqual(240);
  expect(nw).toBeGreaterThanOrEqual(120);                                     // squeezed by quality first, size last
});

test('self-service: a pending sign-in sees its card and edits it; a picture not touched is left out of the save; Check again asks the server', async ({ page }) => {
  const w = world();
  w.crew.push({ id: 'C04', name: 'Nina Nursery', profile_id: '4', pending: true, rev: 1, phone: '555-0199', photo_thumb: 'data:image/jpeg;base64,QUJD', can_drive: true, seasons: 2 });
  const calls = await open(page, { token: 'tok-nina', snow: fakeSnow(w) });
  await expect(page.locator('#pendingcard')).toContainText('Your card is in');
  await expect(page.locator('#pendingcard img.av')).toHaveAttribute('src', /^data:image\/jpeg/);
  await expect(page.locator('#signout')).toBeVisible();
  await expect(page.locator('#tabs')).toBeHidden();
  await page.click('#editCard');
  await expect(page.locator('#s_phone')).toHaveValue('555-0199');
  await expect(page.locator('#s_can_drive')).toHaveValue('yes');
  await expect(page.locator('#s_seasons')).toHaveValue('2');
  await expect(page.locator('#s_photo_msg')).toHaveText('Picture on file');
  await page.fill('#s_phone', '555-0000');
  await page.click('#s_save');
  await expect(page.locator('#pendingcard')).toContainText('555-0000');
  const c = calls.find((x) => x.body && x.body.action === 'saveMyCard');
  expect('photo_thumb' in c.body.card).toBe(false);
  expect(c.body.card.phone).toBe('555-0000');
  await page.click('#checkAgain');
  await expect(page.locator('#pendingcard')).toBeVisible();
  expect(calls.filter((x) => x.body && x.body.action === 'bootstrap').length).toBe(2);
});

test('self-service: the server refuses a card in its own words; the form keeps what was typed; Cancel goes back', async ({ page }) => {
  await open(page, { token: 'tok-nina', snow: fakeSnow(world()) });
  await page.click('#fillCard');
  await page.fill('#s_seasons', 'two');
  await page.click('#s_save');
  await expect(page.locator('#s_err')).toHaveText('Seasons must be a whole number');
  await expect(page.locator('#s_seasons')).toHaveValue('two');
  await expect(page.locator('#pendingcard')).toHaveCount(0);
  await page.click('#s_cancel');
  await expect(page.locator('#notroster')).toBeVisible();
});

test('self-service: crew open Your card on Tonight, see their card from bootstrap, and save only the form', async ({ page }) => {
  const calls = await open(page, { token: 'tok-jordan', snow: fakeSnow(world()) });
  await expect(page.locator('#yourCard')).toBeVisible();
  await page.click('#yourCard');
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#s_title')).toHaveText('Jordan Demo');
  await expect(page.locator('#s_phone')).toHaveValue('555-0103');
  await page.fill('#s_phone', '555-0333');
  await page.check('input[data-sop][value="shovel"]');
  await page.click('#s_save');
  await expect(page.locator('#dlg')).toBeHidden();
  await expect(page.locator('#toast')).toHaveText('Saved');
  const c = calls.find((x) => x.body && x.body.action === 'saveMyCard');
  expect(c.body.card.phone).toBe('555-0333');
  expect(c.body.card.can_operate).toEqual(['shovel']);
  expect('name' in c.body.card).toBe(false);
  await page.click('#yourCard');
  await expect(page.locator('#s_phone')).toHaveValue('555-0333');   // the card follows the reply
});

test('self-service: Matt sees the pending Inventory request; Approve calls Inventory with his token and the row goes', async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: invWithRequests(PROFILES.map((p) => ({ ...p }))) });
  await toScreen(page, 'roster');
  await expect(page.locator('#waitapprove')).toContainText('Waiting for approval (1)');
  await expect(page.locator('#waitapprove')).toContainText('Pending Pat');
  await page.click('[data-approve="9"]');
  await expect(page.locator('#toast')).toHaveText('Pending Pat can sign in now');
  const a = calls.inv.find((x) => x.action === 'approveProfile');
  expect(a).toMatchObject({ action: 'approveProfile', id: '9', token: 'tok-matt' });
  await expect(page.locator('#waitapprove')).toHaveCount(0);
  await page.click('#addWorker');
  await expect(page.locator('#f_profile option[value="9"]')).toHaveCount(1);   // approved: a sign-in Matt can link
});

test('self-service: Reject takes a second tap, then calls Inventory; one tap alone sends nothing', async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: invWithRequests(PROFILES.map((p) => ({ ...p }))) });
  await toScreen(page, 'roster');
  await page.click('[data-reject="9"]');
  await expect(page.locator('[data-reject="9"]')).toHaveText('Really reject?');
  expect(calls.inv.some((x) => x.action === 'rejectProfile')).toBe(false);
  await page.click('[data-reject="9"]');
  await expect(page.locator('#toast')).toHaveText('Request rejected');
  expect(calls.inv.find((x) => x.action === 'rejectProfile')).toMatchObject({ id: '9', token: 'tok-matt' });
  await expect(page.locator('#waitapprove')).toHaveCount(0);
});

// ---- who is waiting (Matt, 10/19/26: "when I have new people signing in, will I get a notification?") ----
// Matt's Roster tab carries a count: requests from the sign-in screen (Inventory names still pending) plus cards
// filled out and not added yet, the same rows as the two waiting lists. Read at sign-in, every 5 minutes while
// the app is on screen, and whenever it comes back on screen. Only Matt's phone asks; crew phones never do.
// Bottom tabs (11/25/26): the count rides on the bar's Crew (data-tab="board": Crew opens the Board), and on Roster in the switch.
const crewTab = (page) => page.locator('#tabs [data-tab="board"]');
// It carries a picture: Add to crew needs one (crew pictures, 11/24/26; the gate itself is test/pictures.spec.js).
const NINA_CARD = { id: 'C04', name: 'Nina Nursery', profile_id: '4', pending: true, rev: 1, phone: '555-0199', photo_thumb: 'data:image/jpeg;base64,QUJD' };

test('roster count: the Roster tab counts who is waiting on Matt, and each decision takes one off', async ({ page }) => {
  // Worked by hand: Pending Pat's request (PROFILES, pending) + Nina's card (pending, not added) = 2.
  const w = world(); w.crew.push({ ...NINA_CARD });
  await open(page, { token: 'tok-matt', snow: fakeSnow(w), inv: invWithRequests(PROFILES.map((p) => ({ ...p }))) });
  await expect(crewTab(page)).toHaveText('Crew2'); // before the Roster tab was ever opened
  await toScreen(page, 'roster');
  await expect(page.locator('#crewsw [data-tab="roster"]')).toHaveText('Roster2'); // the switch's Roster carries it too
  await page.click('[data-approve="9"]');
  await expect(page.locator('#toast')).toHaveText('Pending Pat can sign in now');
  await expect(crewTab(page)).toHaveText('Crew1');
  await expect(page.locator('#crewsw [data-tab="roster"]')).toHaveText('Roster1');
  await page.click('[data-addcrew="C04"]');
  await expect(crewTab(page)).toHaveText('Crew');
  await expect(page.locator('#crewsw [data-tab="roster"]')).toHaveText('Roster');
  await expect(page.locator('#tabs .tabcount')).toHaveCount(0); // nobody waiting: no count at all, never a 0
  await expect(page.locator('#crewsw .tabcount')).toHaveCount(0);
});

test('roster count: a request sent while the app is open shows within 5 minutes, and a new card at once when the app comes back on screen', async ({ page }) => {
  const list = PROFILES.filter((p) => p.status !== 'pending').map((p) => ({ ...p })); // nobody waiting
  const w = world();
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w), inv: invWithRequests(list), clockAt: STORM_CLOCK });
  await expect.poll(() => calls.inv.filter((c) => c.action === 'getProfiles').length).toBe(1); // the sign-in check
  await expect(crewTab(page)).toHaveText('Crew');
  list.push({ id: 12, name: 'Newbie Nate', status: 'pending', hasPin: true }); // asks from his own phone
  await page.clock.fastForward('04:50');
  expect(calls.inv.filter((c) => c.action === 'getProfiles')).toHaveLength(1); // not yet: 4 min 50 s
  await page.clock.fastForward('00:15');
  await expect(crewTab(page)).toHaveText('Crew1');
  await toScreen(page, 'roster');
  await expect(page.locator('#waitapprove')).toContainText('Newbie Nate');
  await expect(page.locator('#waitadd')).toHaveCount(0);
  // Nina fills out her card on her phone; Matt's phone comes back on screen, on the Roster tab: the list itself
  // shows her, with no tap.
  w.crew.push({ ...NINA_CARD });
  await pollNow(page);
  await expect(crewTab(page)).toHaveText('Crew2');
  await expect(page.locator('#waitadd')).toContainText('Nina Nursery');
  await expect(page.locator('#waitapprove')).toContainText('Newbie Nate');
  expect(await page.locator('[data-addcrew]').count()).toBe(1); // Nina once, never twice
});

test('roster count: a check on its way when Matt approves never brings the request back', async ({ page }) => {
  // The check reads Pat as pending; Matt approves before its reply lands. The newer ask (the one Approve makes)
  // has already answered with Pat approved, so the old reply is thrown away.
  const list = PROFILES.map((p) => ({ ...p }));
  const slow = { next: false };
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: invWithRequests(list),
    invDelay: (p) => (slow.next && p.action === 'getProfiles' ? ((slow.next = false), 2000) : 0) });
  await toScreen(page, 'roster');
  await expect(page.locator('#waitapprove')).toContainText('Pending Pat');
  const asked = calls.inv.filter((c) => c.action === 'getProfiles').length;
  slow.next = true;
  await pollNow(page); // back on screen: the check asks, and its reply is held 2 s
  await expect.poll(() => calls.inv.filter((c) => c.action === 'getProfiles').length).toBe(asked + 1);
  await page.click('[data-approve="9"]');
  await expect(page.locator('#toast')).toHaveText('Pending Pat can sign in now');
  await expect(page.locator('#waitapprove')).toHaveCount(0);
  await expect.poll(() => calls.invAnswered).toBe(calls.inv.length); // the held reply has landed
  await page.waitForTimeout(300);
  await expect(page.locator('#waitapprove')).toHaveCount(0);
  await expect(crewTab(page)).toHaveText('Crew');
});

test('roster count: crew phones never ask for the waiting lists', async ({ page }) => {
  const calls = await open(page, { token: 'tok-jordan', snow: fakeSnow(world()), clockAt: STORM_CLOCK });
  await expect(page.locator('#tabs [data-tab="tonight"]')).toBeVisible();
  await page.clock.fastForward('05:01');
  await pollNow(page);
  await page.waitForTimeout(300);
  expect(calls.filter((c) => c.body.action === 'getCrew')).toEqual([]);
  expect(calls.inv.filter((c) => c.action === 'getProfiles')).toEqual([]);
  await expect(page.locator('#tabs .tabcount')).toHaveCount(0);
});

test('bars: with 12 waiting, the four admin tabs and the Crew tab switch still sit inside a 320 px screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  // Pending Pat + 11 more requests = 12.
  const list = PROFILES.map((p) => ({ ...p })).concat(Array.from({ length: 11 }, (_, i) => ({ id: 20 + i, name: 'Request ' + i, status: 'pending', hasPin: true })));
  await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: invWithRequests(list) });
  await expect(crewTab(page)).toHaveText('Crew12');
  const tabs = await page.locator('#tabs button').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { t: e.textContent, l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width) }; }));
  for (const t of tabs) { expect(t.l, t.t).toBeGreaterThanOrEqual(0); expect(t.r, t.t).toBeLessThanOrEqual(320); expect(t.w, t.t).toBeGreaterThan(30); }
  expect(tabs.map((t) => t.t)).toEqual(['Storm', 'Routes', 'Sites', 'Crew12']);
  await toScreen(page, 'roster');
  await expect(page.locator('#crewsw [data-tab="roster"]')).toHaveText('Roster12');
  const sws = await page.locator('#crewsw button').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { t: e.textContent, l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width) }; }));
  expect(sws.map((t) => t.t)).toEqual(['Board', 'Roster12', 'Cards', 'Log']);
  for (const t of sws) { expect(t.l, t.t).toBeGreaterThanOrEqual(0); expect(t.r, t.t).toBeLessThanOrEqual(320); expect(t.w, t.t).toBeGreaterThan(30); }
});

test('self-service: a pending card waits to be added, off the grid and off the Board; Add to crew saves it whole with pending false', async ({ page }) => {
  const w = world();
  w.crew.push({ id: 'C04', name: 'Nina Nursery', profile_id: '4', pending: true, rev: 1, phone: '555-0199', can_drive: true, photo_thumb: 'data:image/jpeg;base64,QUJD' }); // a picture: Add to crew needs one (11/24/26)
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w) });
  await page.click('nav [data-tab="board"]');
  await expect(page.locator('.chip[data-worker="C01"]')).toHaveCount(1);
  await expect(page.locator('.chip[data-worker="C04"]')).toHaveCount(0);
  await toScreen(page, 'roster');
  await expect(page.locator('#waitadd')).toContainText('Waiting to be added (1)');
  await expect(page.locator('#waitadd')).toContainText('Nina Nursery');
  await expect(page.locator('.grid [data-open="C04"]')).toHaveCount(0);
  await page.click('#waitadd .pname[data-open="C04"]');
  await expect(page.locator('#dlg')).toContainText('Waiting to be added');
  await page.click('#dlgClose');
  await page.click('#waitadd [data-addcrew="C04"]');
  await expect(page.locator('#toast')).toHaveText('Nina Nursery is on the crew');
  const c = calls.find((x) => x.body && x.body.action === 'saveCrew');
  expect(c.body.record).toMatchObject({ id: 'C04', name: 'Nina Nursery', profile_id: '4', pending: false, rev: 1, phone: '555-0199', can_drive: true });
  await expect(page.locator('#waitadd')).toHaveCount(0);
  await expect(page.locator('.grid [data-open="C04"]')).toHaveCount(1);
  await page.click('nav [data-tab="board"]');
  await expect(page.locator('.chip[data-worker="C04"]')).toHaveCount(1);
});

// ---- roster-2 (Matt, 10/6/26 bedtime): cold-rated theirs to claim, Smokes his alone, an emergency contact only he sees ----
test("roster-2: Matt's worker card shows the emergency contact (not set when blank); his editor keeps Smokes and saves the contact trimmed", async ({ page }) => {
  const w = world();
  Object.assign(w.crew[0], { emergency_name: 'Kim Test', emergency_phone: '555-0911', smokes: true, cold_rated: false });
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w) });
  await toScreen(page, 'roster');
  await page.click('[data-open="C03"]');
  await expect(page.locator('#dlg tr:has-text("Emergency contact")')).toContainText('not set');
  await page.click('#dlgClose');
  await page.click('[data-open="C01"]');
  await expect(page.locator('#dlg tr:has-text("Emergency contact")')).toContainText('Kim Test · 555-0911');
  await page.click('#w_edit');
  await expect(page.locator('#f_smokes')).toHaveValue('yes');            // Smokes stays Matt's to set
  await expect(page.locator('#f_cold_rated')).toHaveValue('no');         // and cold-rated his to correct
  await expect(page.locator('#f_emergency_name')).toHaveValue('Kim Test');
  await expect(page.locator('#f_emergency_phone')).toHaveValue('555-0911');
  await page.fill('#f_emergency_name', ' Kim Tester ');
  await page.fill('#f_emergency_phone', ' 555-0913 ');
  await page.click('#f_save');
  await expect(page.locator('#dlg')).toBeHidden();
  const save = calls.find((c) => c.body.action === 'saveCrew');
  expect(save.body.record).toMatchObject({ id: 'C01', emergency_name: 'Kim Tester', emergency_phone: '555-0913', smokes: true, cold_rated: false });
  await page.click('[data-open="C01"]');
  await expect(page.locator('#dlg tr:has-text("Emergency contact")')).toContainText('Kim Tester · 555-0913');
});

test('roster-2: Your card on Tonight shows the cold-rated question and the emergency contact from bootstrap, never Smokes; a save carries them', async ({ page }) => {
  const w = world();
  Object.assign(w.crew[1], { cold_rated: true, emergency_name: 'Dee Demo', emergency_phone: '555-0912', smokes: true });
  const calls = await open(page, { token: 'tok-jordan', snow: fakeSnow(w) });
  await page.click('#yourCard');
  await expect(page.locator('#s_cold_rated')).toHaveValue('yes');
  await expect(page.locator('#s_emergency_name')).toHaveValue('Dee Demo');
  await expect(page.locator('#s_emergency_phone')).toHaveValue('555-0912');
  await expect(page.locator('#s_smokes')).toHaveCount(0);
  await expect(page.locator('#dlg')).not.toContainText('smoke');
  await page.selectOption('#s_cold_rated', 'no');
  await page.fill('#s_emergency_phone', '555-0914');
  await page.click('#s_save');
  await expect(page.locator('#toast')).toHaveText('Saved');
  const c = calls.find((x) => x.body && x.body.action === 'saveMyCard');
  expect(c.body.card).toMatchObject({ cold_rated: false, emergency_name: 'Dee Demo', emergency_phone: '555-0914' });
  expect('smokes' in c.body.card).toBe(false);
  // Every self field but the picture, which was not touched: left out, so the one on file is kept.
  expect(Object.keys(c.body.card).sort()).toEqual(SELF_FIELDS.filter((k) => k !== 'photo_thumb').sort());
});

test('self-service: with no requests and no cards waiting, the Roster tab has no waiting sections', async ({ page }) => {
  await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: invWithRequests(PROFILES.filter((x) => x.status !== 'pending')) });
  await toScreen(page, 'roster');
  await expect(page.locator('.grid')).toBeVisible();
  await expect(page.locator('#waitapprove')).toHaveCount(0);
  await expect(page.locator('#waitadd')).toHaveCount(0);
});

// ---------- Place from the roster (Matt, 10/6/26) ----------
// The Roster tab says where tonight's Board has each person, and the worker card places,
// promotes or pulls them: one Move each, planned as a Board tap is, through the Board's
// one-at-a-time write. Nothing is stored but the Move.
const MOVE = (worker, to_route, role) => ({ id: 'M-' + worker, at: '2026-10-06T17:00:00-08:00', worker, to_route, role });

test("place from the roster: tiles say where tonight's Board has each person", async ({ page }) => {
  const w = world();
  w.moves = [MOVE('C01', 'R1', 'lead')];
  await open(page, { token: 'tok-matt', snow: fakeSnow(w) });
  await toScreen(page, 'roster');
  await expect(page.locator('[data-open="C01"] .where')).toHaveText('N1 · lead');
  await expect(page.locator('[data-open="C03"] .where')).toHaveText('Unplaced');
});

test('place from the roster: Place sends one Move as a member; the tile and the Board follow', async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  await toScreen(page, 'roster');
  await page.click('[data-open="C03"]');
  await expect(page.locator('#w_where')).toHaveText('Unplaced');
  await page.selectOption('#w_route', 'R1');
  await page.click('#w_place');
  await expect(page.locator('#dlg')).toBeHidden();
  await expect(page.locator('#toast')).toHaveText('Jordan Demo placed on N1');
  const m = calls.filter((c) => c.body.action === 'addMove');
  expect(m.length).toBe(1);
  expect(m[0].body.record).toMatchObject({ worker: 'C03', to_route: 'R1', role: 'member' });
  expect(m[0].body.record.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  await expect(page.locator('[data-open="C03"] .where')).toHaveText('N1');
  await page.click('nav [data-tab="board"]');
  await expect(page.locator('.board-route[data-route="R1"] .chip[data-worker="C03"]')).toHaveCount(1);
});

test('place from the roster: Make lead and Unassign are one Move each; nothing to change writes nothing', async ({ page }) => {
  const w = world();
  w.moves = [MOVE('C03', 'R1', 'member')];
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w) });
  await toScreen(page, 'roster');
  await page.click('[data-open="C03"]');
  await expect(page.locator('#w_route')).toHaveValue('R1');
  await page.click('#w_place');   // already a member of N1
  await expect(page.locator('#toast')).toHaveText('Nothing to change');
  expect(calls.filter((c) => c.body.action === 'addMove').length).toBe(0);
  await page.click('[data-open="C03"]');
  await page.click('#w_lead');
  await expect(page.locator('#toast')).toHaveText('Jordan Demo: lead on N1');
  await expect(page.locator('[data-open="C03"] .where')).toHaveText('N1 · lead');
  await page.click('[data-open="C03"]');
  await page.click('#w_unassign');
  await expect(page.locator('#toast')).toHaveText('Jordan Demo taken off the Board');
  await expect(page.locator('[data-open="C03"] .where')).toHaveText('Unplaced');
  const m = calls.filter((c) => c.body.action === 'addMove').map((c) => c.body.record);
  expect(m).toMatchObject([{ worker: 'C03', to_route: 'R1', role: 'lead' }, { worker: 'C03', to_route: null, role: null }]);
});

test("place from the roster: Place with no route picked asks for one and sends nothing; a lost save toasts and changes nothing", async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()), abortIf: (b) => b.action === 'addMove' });
  await toScreen(page, 'roster');
  await page.click('[data-open="C03"]');
  await expect(page.locator('#w_unassign')).toHaveCount(0);   // not on the Board: nothing to pull
  await page.click('#w_place');
  await expect(page.locator('#w_err')).toHaveText('Pick a route');
  expect(calls.filter((c) => c.body.action === 'addMove').length).toBe(0);
  await page.selectOption('#w_route', 'R1');
  await page.click('#w_place');
  await expect(page.locator('#toast')).toContainText('Not saved');
  await expect(page.locator('[data-open="C03"] .where')).toHaveText('Unplaced');
});

test('place from the roster: a second place while one is saving sends nothing more', async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()), delay: { addMove: 1500 } });
  await toScreen(page, 'roster');
  await page.click('[data-open="C03"]');
  await page.selectOption('#w_route', 'R1');
  await page.click('#w_place');
  await page.click('[data-open="C01"]');
  await page.selectOption('#w_route', 'R1');
  await page.click('#w_place');
  await expect(page.locator('#toast')).toContainText('Still saving');
  await expect(page.locator('[data-open="C03"] .where')).toHaveText('N1', { timeout: 5000 });
  expect(calls.filter((c) => c.body.action === 'addMove').length).toBe(1);
});

test('place from the roster: a card still waiting to be added has no Place row', async ({ page }) => {
  const w = world();
  w.crew.push({ id: 'C04', name: 'Nina Nursery', profile_id: '4', pending: true, rev: 1 });
  await open(page, { token: 'tok-matt', snow: fakeSnow(w) });
  await toScreen(page, 'roster');
  await page.click('[data-open="C04"]');
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#w_route')).toHaveCount(0);
  await expect(page.locator('#w_place')).toHaveCount(0);
});

// ---------- Live window (Matt, 10/6/26) ----------
// The live view's summary line, and the wide layout on a laptop or TV. The numbers below are
// worked by hand from stormWorld: R1 = [S1] (walks Z1 sidewalk + Z2 heated; Z3 is no_touch and
// never walked), R2 = [S2] (no zones: one "Whole site" walk).
test('live window: the summary line counts sites done, open Problems, the newest real tap and routes started, and follows the poll', async ({ page }) => {
  const w = stormWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test'), logRow(2, 'S1', 'Z2', 'checked', 'Alex Test')];   // S1 done; S2 untouched
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('#livesum')).toHaveText('1 of 2 sites done · 0 problems · last tap 6:30 AM · 1 of 2 routes started');
  // A Problem lands at S1 on the next poll: S1 is no longer done, one Problem is open, the tap is newer.
  w.log.push(logRow(3, 'S1', 'Z1', 'problem', 'Jordan Demo', { note: 'ice', at: '2026-10-03T06:45:00.000-08:00' }));
  await pollNow(page);
  await expect(page.locator('#livesum')).toHaveText('0 of 2 sites done · 1 problem · last tap 6:45 AM · 1 of 2 routes started');
  // An undo of that Problem is not a tap: the newest real tap is the 6:30 one again.
  w.log.push(logRow(4, 'S1', 'Z1', 'cleared', 'Jordan Demo', { undoes: 'L-3', at: '2026-10-03T06:50:00.000-08:00' }));
  await pollNow(page);
  await expect(page.locator('#livesum')).toHaveText('1 of 2 sites done · 0 problems · last tap 6:30 AM · 1 of 2 routes started');
});

test('live window: with no storm open the line says so and still counts the sites and routes', async ({ page }) => {
  const w = stormWorld();
  w.storms = [];
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('#livesum')).toHaveText('No storm open · 2 sites on 2 routes');
});

test('live window: crew get no summary line (they see their own route, not the live view)', async ({ page }) => {
  await openStorm(page, stormWorld());
  await expect(page.locator('h2.shift-route')).toHaveCount(1);
  await expect(page.locator('#livesum')).toHaveCount(0);
});

test('live window: on a wide screen the Storm tab opens out and the routes sit in a grid; on a phone, one column', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openStorm(page, stormWorld(), { token: 'tok-matt' });
  await expect(page.locator('.live-grid .live-route')).toHaveCount(2);
  expect(await page.evaluate(() => document.body.dataset.tab)).toBe('storm');
  const wide = await page.evaluate(() => ({
    cols: getComputedStyle(document.querySelector('.live-grid')).gridTemplateColumns.split(' ').length,
    main: getComputedStyle(document.querySelector('main')).maxWidth,
  }));
  expect(wide.cols).toBeGreaterThanOrEqual(2);
  expect(wide.main).toBe('none');
  await page.setViewportSize({ width: 390, height: 844 });
  const narrow = await page.evaluate(() => ({
    cols: getComputedStyle(document.querySelector('.live-grid')).gridTemplateColumns,
    main: getComputedStyle(document.querySelector('main')).maxWidth,
  }));
  expect(narrow.cols).toBe('none');
  expect(narrow.main).toBe('720px');
  // Another tab is not the live window, whatever the width.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.click('nav [data-tab="routes"]');
  expect(await page.evaluate(() => [document.body.dataset.tab, getComputedStyle(document.querySelector('main')).maxWidth])).toEqual(['routes', '720px']);
});

// ---------- Snow map (Matt, 10/6/26) ----------
// stormWorld with S1 given a saved view at NWS_POINT (so the NWS is asked about 61.34,-149.51) and
// S2 left with no view and no outline (not mapped). Clock 7:30 AM Alaska on 10/3 (15:30Z).
// The gridpoint has one 6-hour period from 7:00 AM (15:00Z), 50.8 mm: 5.5 of its 6 hours fall in
// the next 12 h, so 50.8 * 5.5 / 6 = 46.57 mm = 1.83" -> ~1.8", the 1-3" step.
const GRID_6H = [{ validTime: '2026-10-03T15:00:00+00:00/PT6H', value: 50.8 }];
const noTiles = (page) => page.route((u) => /arcgisonline\.com|ancgis\.com/.test(u.href), (route) => route.abort());
const snowWorld = () => withView(stormWorld(), 'S1', NWS_POINT);

test('snow map: Matt opens it from the live view; one dot per mapped site, coloured and labelled by the forecast; the rest counted; the NWS asked once', async ({ page }) => {
  await noTiles(page);
  const seen = await nws(page, { grid: GRID_6H });
  await openStorm(page, snowWorld(), { token: 'tok-matt' });
  await expect(page.locator('#snowmapcard')).toBeVisible();
  await expect(page.locator('#snowmaptoggle')).toHaveText('Snow map');   // closed on a phone
  await expect(page.locator('#snowmapslot')).toHaveCount(0);
  await page.click('#snowmaptoggle');
  await expect(page.locator('#snowmapbox')).toBeVisible();
  await expect(page.locator('.snowdot')).toHaveCount(1);
  await expect(page.locator('#snowmapmissing')).toHaveText('1 site not mapped yet');
  const dot = page.locator('.snowdot[data-site="S1"]');
  await expect(dot).toHaveClass(/\bmid\b/);
  await expect(dot.locator('.snowdot-label')).toHaveText('~1.8"');
  await dot.click();
  await expect(page.locator('#snowmapinfo')).toHaveText('PAC · Forecast ~1.8" next 12 h · No reading yet · Not started');
  expect(gridHits(seen)).toBe(1);
  await pollNow(page);
  await expect(page.locator('.snowdot')).toHaveCount(1);
  expect(gridHits(seen)).toBe(1);   // inside the 30-minute gate: not asked again
  await page.click('#snowmaptoggle');
  await expect(page.locator('#snowmapslot')).toHaveCount(0);
  await expect(page.locator('#snowmaptoggle')).toHaveText('Snow map');
});

// The dots stay on their sites (Matt, 11/10/26: "the dots are in a straight line and trail off down into the Kenai").
// Two mapped sites, because one dot alone has nothing to fall under: S1 at NWS_POINT and S2 at SOUTHWEST,
// south and west of it. fitBounds centres the map on the middle of the two (the padding is the same on
// every side), so on paper, whatever the zoom:
//   halfway between the two dots' tips = the middle of the map box,
//   S2's tip is BELOW S1's (61.2176 N is south of 61.3351 N) and LEFT of it (149.8997 W is west of 149.5149 W).
// A dot's tip is its top centre (the marker is anchored 'top'). MapLibre rounds each marker to a whole
// pixel, so the halfway point may be out by a pixel either way: within 2.
// S2's point is one the fake NWS does not answer (a 404), so its dot stays grey with a question mark. It is
// recoloured like any other, and the recolouring is when the dots used to come loose.
const SOUTHWEST = [-149.8997, 61.2176];
test('snow map: once the forecast has coloured them the dots are still on their sites (two sites: halfway between them is the middle of the map)', async ({ page }) => {
  await noTiles(page);
  await nws(page, { grid: GRID_6H });
  await openStorm(page, withView(snowWorld(), 'S2', SOUTHWEST), { token: 'tok-matt' });
  await page.click('#snowmaptoggle');
  await expect(page.locator('.snowdot')).toHaveCount(2);
  await expect(page.locator('.snowdot[data-site="S1"] .snowdot-label')).toHaveText('~1.8"');   // the forecast is in: every dot has been recoloured
  await expect(page.locator('.snowdot[data-site="S2"]')).toHaveClass(/\bnofc\b/);
  // Measured until it holds (up to 5 s): the map moves its markers on its next drawn frame, and on a loaded
  // machine the label can be in before that frame is. With the dots loose it never holds, so this still fails.
  await expect(async () => {
    const at = await page.evaluate(() => {
      const box = document.querySelector('#snowmapbox .maplibregl-canvas').getBoundingClientRect();
      const tip = (id) => {
        const el = document.querySelector('.snowdot[data-site="' + id + '"]');
        const pin = el.querySelector('.snowdot-pin').getBoundingClientRect();
        return { x: pin.left + pin.width / 2 - box.left, y: el.getBoundingClientRect().top - box.top, position: getComputedStyle(el).position };
      };
      return { w: box.width, h: box.height, s1: tip('S1'), s2: tip('S2') };
    });
    expect(Math.abs((at.s1.x + at.s2.x) / 2 - at.w / 2)).toBeLessThanOrEqual(2);
    expect(Math.abs((at.s1.y + at.s2.y) / 2 - at.h / 2)).toBeLessThanOrEqual(2);
    expect(at.s2.y).toBeGreaterThan(at.s1.y);   // south is down
    expect(at.s2.x).toBeLessThan(at.s1.x);      // west is left
    expect([at.s1.position, at.s2.position]).toEqual(['absolute', 'absolute']);   // held by the map, not laid out like lines of text
  }).toPass({ timeout: 5000 });
});

test('snow map: open by default on a wide screen; a measured depth rings the dot and the label follows the crews, poll by poll', async ({ page }) => {
  await noTiles(page);
  await nws(page, { grid: GRID_6H });
  await page.setViewportSize({ width: 1280, height: 800 });
  const w = snowWorld();
  w.log = [logRow(1, 'S1', '*', 'depth', 'Alex Test', { depth_in: 3 })];
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('#snowmaptoggle')).toHaveText('Hide map');
  const dot = page.locator('.snowdot[data-site="S1"]');
  await expect(dot).toHaveClass(/\bmeasured\b/);
  await expect(dot.locator('.snowdot-label')).toHaveText('3.0" 6:30 AM Alex Test');
  await dot.click();
  await expect(page.locator('#snowmapinfo')).toContainText('Measured 3.0" at 6:30 AM by Alex Test');
  // A site card with a newer depth lands on the next poll.
  w.visits = [{ id: 'V-1', seq: 1, storm_id: 'ST-1', shift_id: 'night-2026-10-02', site_id: 'S1', by_key: 'C03', by_name: 'Jordan Demo',
    at: '2026-10-03T07:00:00.000-08:00', depth_in: 4, materials_used: '', equipment: {} }];
  await pollNow(page);
  await expect(dot.locator('.snowdot-label')).toHaveText('4.0" 7:00 AM Jordan Demo');
  await expect(dot).toHaveClass(/\bmid\b/);   // the colour is still the forecast
});

test('snow map: a failing NWS leaves a grey dot with a question mark, and no error on the screen', async ({ page }) => {
  await noTiles(page);
  await nws(page, { fail: true });
  await page.setViewportSize({ width: 1280, height: 800 });
  await openStorm(page, snowWorld(), { token: 'tok-matt' });
  const dot = page.locator('.snowdot[data-site="S1"]');
  await expect(dot).toHaveClass(/\bnofc\b/);
  await expect(dot.locator('.snowdot-label')).toHaveText('?');
  await dot.click();
  await expect(page.locator('#snowmapinfo')).toContainText('No forecast');
  await expect(page.locator('#stormerr')).toHaveCount(0);
});

test('snow map: crew get no map card', async ({ page }) => {
  await noTiles(page);
  await nws(page, { grid: GRID_6H });
  await openStorm(page, snowWorld());
  await expect(page.locator('h2.shift-route')).toHaveCount(1);
  await expect(page.locator('#snowmapcard')).toHaveCount(0);
});

// ---------- The bars fit a phone (Matt, 10/6/26 evening) ----------
// On Matt's phone, with its larger text, the six admin tabs overflowed the bottom bar and Roster sat
// off the right edge; the top bar squeezed his name to "M…" while "Snow Crew" kept its full width.
// 320 px is the narrowest phone in use; every tab must sit inside it, and the name must outrank the title.
test('bars: all four admin tabs sit inside a 320 px screen, and the name badge keeps room over the title', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  await expect(page.locator('#tabs button')).toHaveCount(4);   // Storm, Routes, Sites, Crew (bottom tabs, 11/25/26; was seven)
  const tabs = await page.locator('#tabs button').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { t: e.textContent, l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width) }; }));
  for (const t of tabs) { expect(t.l, t.t).toBeGreaterThanOrEqual(0); expect(t.r, t.t).toBeLessThanOrEqual(320); expect(t.w, t.t).toBeGreaterThan(30); }
  // Pending Pat (PROFILES) is waiting: Crew counts 1 (10/19/26, on Crew since 11/25/26). Read once the sign-in check lands.
  await expect(page.locator('#tabs [data-tab="board"]')).toHaveText('Crew1');
  const all = await page.locator('#tabs button').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { t: e.textContent, l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width) }; }));
  for (const t of all) { expect(t.l, t.t).toBeGreaterThanOrEqual(0); expect(t.r, t.t).toBeLessThanOrEqual(320); expect(t.w, t.t).toBeGreaterThan(30); }
  expect(all.map((t) => t.t)).toEqual(['Storm', 'Routes', 'Sites', 'Crew1']);
  await toScreen(page, 'roster');
  await expect(page.locator('#addWorker')).toBeVisible();
  // The top bar: the name badge is at least as wide as the words it holds minus the title's share; concretely, wider than a lone initial.
  const who = await page.locator('#who').evaluate((e) => ({ w: Math.round(e.getBoundingClientRect().width), text: e.textContent, scroll: e.scrollWidth, client: e.clientWidth }));
  expect(who.text).toBe('Matthew · admin');
  expect(who.w).toBeGreaterThanOrEqual(90);
  // Nothing in the header leaves the screen.
  const hdr = await page.locator('header > *').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().right)));
  for (const r of hdr) expect(r).toBeLessThanOrEqual(320);
});

// ---- bottom tabs (Matt, 11/25/26: "combining log and board and roster and crew together") ----
// Matt and the dispatcher: Storm · Routes · Sites · Crew. Crew opens on the Board EVERY time (Matt: "Board every time"),
// with a switch on top: Board · Roster · Cards · Log. A bar button's data-tab is the screen it opens, so the admins'
// Crew button carries data-tab="board". Crew and leads keep Storm · Tonight · Routes · Sites · Crew and never get the switch.
// The waiting count rides on Crew in the bar and on Roster in the switch (it was cut to "Rost…" on the 7-tab bar).
// Design + plan: Snow/Sidewalk specs + ledgers/2026-11-25-bottom-tabs-*.md.
const barOf = (page) => page.locator('#tabs button').evaluateAll((b) => b.map((x) => [x.dataset.tab, x.textContent]));
const switchOf = (page) => page.locator('#crewsw button').evaluateAll((b) => b.map((x) => [x.dataset.tab, x.textContent]));
const crewBtn = (page) => page.locator('#tabs [data-tab="board"]');
const sw = (page, tab) => page.locator('#crewsw [data-tab="' + tab + '"]');
const SWITCH = [['board', 'Board'], ['roster', 'Roster'], ['crew', 'Cards'], ['log', 'Log']];
const JORDAN_PIN = (p) => p.action === 'getProfiles' ? { profiles: PROFILES } : p.action === 'verifyPin' && p.id === '3' && p.pin === '3333'
  ? { valid: true, success: true, id: 3, name: 'Jordan Demo', status: 'approved', token: 'tok-jordan' } : { valid: false, attemptsLeft: 4 };

test.describe('bottom tabs:', () => {
  test('bottom tabs: Matt has Storm, Routes, Sites, Crew; Crew opens on the Board with the switch Board, Roster, Cards, Log', async ({ page }) => {
    // Nobody waiting: no requests, and world() holds no pending card. So no badge anywhere.
    await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: invWithRequests([]) });
    await expect(page.locator('#tabs button')).toHaveCount(4);
    expect(await barOf(page)).toEqual([['storm', 'Storm'], ['routes', 'Routes'], ['sites', 'Sites'], ['board', 'Crew']]);
    await expect(page.locator('#crewsw')).toBeHidden(); // Matt opens on Routes, as before
    await crewBtn(page).click();
    await expect(page.locator('#crewsw')).toBeVisible();
    expect(await switchOf(page)).toEqual(SWITCH);
    await expect(sw(page, 'board')).toHaveAttribute('aria-current', 'page');
    await expect(crewBtn(page)).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#post')).toBeVisible();
  });

  test('bottom tabs: the switch reaches Roster, Cards and Log, and Crew stays the current tab', async ({ page }) => {
    await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: invWithRequests([]) });
    await crewBtn(page).click();
    for (const [tab, mark] of [['roster', '#addWorker'], ['crew', 'main h2'], ['log', '#newEntry']]) {
      await sw(page, tab).click();
      await expect(sw(page, tab)).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('#crewsw [aria-current="page"]')).toHaveCount(1);
      await expect(crewBtn(page)).toHaveAttribute('aria-current', 'page');
      await expect(page.locator(mark).first()).toBeVisible();
    }
    // Roster's search box keeps what was typed while Matt switches away and back (memory only, as today).
    await sw(page, 'roster').click();
    await page.fill('#roster_q', 'Al');
    await sw(page, 'log').click();
    await expect(page.locator('#newEntry')).toBeVisible();
    await sw(page, 'roster').click();
    await expect(page.locator('#roster_q')).toHaveValue('Al');
  });

  test('bottom tabs: Crew opens on Board every time', async ({ page }) => {
    await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: invWithRequests([]) });
    await crewBtn(page).click();
    await sw(page, 'roster').click();
    await expect(page.locator('#addWorker')).toBeVisible();
    await crewBtn(page).click(); // already on Crew, on Roster: the tap still lands on the Board
    await expect(page.locator('#post')).toBeVisible();
    await expect(sw(page, 'board')).toHaveAttribute('aria-current', 'page');
    await sw(page, 'log').click();
    await page.click('#tabs [data-tab="storm"]');
    await expect(page.locator('#crewsw')).toBeHidden();
    await crewBtn(page).click(); // left from Log, back from Storm: the Board, never Log
    await expect(page.locator('#post')).toBeVisible();
    await sw(page, 'crew').click();
    await expect(page.locator('main h2').first()).toHaveText('Crew');
    await crewBtn(page).click();
    await expect(page.locator('#post')).toBeVisible();
  });

  test('bottom tabs: the Board from the switch reads the trucks once, as the Board tab did', async ({ page }) => {
    const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: invWithRequests([]) });
    const reads = () => calls.filter((c) => c.body.action === 'getShiftLog').length;
    await crewBtn(page).click();
    await sw(page, 'roster').click();
    await expect(page.locator('#addWorker')).toBeVisible();
    await page.waitForTimeout(300); // let the Board's own read from the first tap land
    const before = reads();
    await sw(page, 'board').click(); // one read, as entering the Board tab did (the trucks a lead set)
    await expect.poll(reads).toBe(before + 1);
    await sw(page, 'roster').click();
    await crewBtn(page).click(); // the bar's Crew lands on the Board: one more read
    await expect.poll(reads).toBe(before + 2);
    await page.waitForTimeout(300);
    expect(reads()).toBe(before + 2); // and no more than one each
  });

  test('bottom tabs: switching sections adds no Back step; Back from a card opened on Roster leaves Roster on screen', async ({ page }) => {
    await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: invWithRequests([]) });
    await crewBtn(page).click();
    await expect(page.locator('#post')).toBeVisible();
    const len = await page.evaluate(() => history.length);
    for (const tab of ['roster', 'log', 'roster']) await sw(page, tab).click();
    await expect(page.locator('#addWorker')).toBeVisible();
    expect(await page.evaluate(() => history.length)).toBe(len); // a switch tap is no Back step, as a tab tap never was
    await page.click('[data-open="C01"]');
    await expect(page.locator('#dlg')).toBeVisible();
    await page.goBack();
    await expect(page.locator('#dlg')).toBeHidden();
    await expect(sw(page, 'roster')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#addWorker')).toBeVisible();
  });

  test("bottom tabs: the dispatcher gets Matt's four tabs and the switch", async ({ page }) => {
    // Jordan (C03) carries the dispatcher mark: he signs in as an admin with his crew id (dispatch-1, 11/9/26).
    const w = world();
    w.crew = w.crew.map((c) => (c.id === 'C03' ? { ...c, dispatch: true } : c));
    await open(page, { token: 'tok-jordan', snow: fakeSnow(w), inv: invWithRequests([]) });
    await expect(page.locator('#who')).toContainText('admin');
    expect(await barOf(page)).toEqual([['storm', 'Storm'], ['routes', 'Routes'], ['sites', 'Sites'], ['board', 'Crew']]);
    await crewBtn(page).click();
    expect(await switchOf(page)).toEqual(SWITCH);
    await expect(page.locator('#post')).toBeVisible();
  });

  for (const [who, token] of [['a lead', 'tok-alex'], ['a crew phone', 'tok-jordan']]) {
    test('bottom tabs: ' + who + ' keeps Storm, Tonight, Routes, Sites, Crew and never sees the switch', async ({ page }) => {
      await open(page, { token, snow: fakeSnow(world()), inv: invWithRequests([]) });
      await expect(page.locator('#tabs button')).toHaveCount(5);
      expect((await barOf(page)).map((t) => t[0])).toEqual(['storm', 'tonight', 'routes', 'sites', 'crew']);
      await expect(page.locator('#crewsw')).toBeHidden();
      await page.click('#tabs [data-tab="crew"]');
      await expect(page.locator('main h2').first()).toHaveText('Crew');
      await expect(page.locator('#crewsw')).toBeHidden();
      await expect(page.locator('#crewsw button')).toHaveCount(0);
    });
  }

  test('bottom tabs: signing out leaves no switch', async ({ page }) => {
    await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: invWithRequests([]) });
    await crewBtn(page).click();
    await sw(page, 'roster').click();
    await expect(page.locator('#addWorker')).toBeVisible();
    await page.click('#signout');
    await expect(page.locator('#signin')).toBeVisible();
    await expect(page.locator('#crewsw')).toBeHidden();
  });

  test('bottom tabs: a crew phone after Matt signed out on Roster', async ({ page }) => {
    // The same phone, Matt then Jordan. The screen Matt left (Roster) is no crew screen: Jordan gets his own tabs, no switch.
    await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: JORDAN_PIN });
    await crewBtn(page).click();
    await sw(page, 'roster').click();
    await expect(page.locator('#addWorker')).toBeVisible();
    await page.click('#signout');
    await page.selectOption('#si_who', '3');
    await page.fill('#si_pin', '3333');
    await page.click('#si_go');
    await expect(page.locator('#tabs button')).toHaveCount(5);
    expect((await barOf(page)).map((t) => t[0])).toEqual(['storm', 'tonight', 'routes', 'sites', 'crew']);
    await expect(page.locator('#crewsw')).toBeHidden();
    await expect(page.locator('#tabs [aria-current="page"]')).toHaveCount(1);
    expect((await page.locator('main').innerText()).trim()).not.toBe('');
  });

  test('bottom tabs: a Spanish phone reads Cuadrilla in the bar and Tarjetas in the switch', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
    await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: invWithRequests([]) });
    await expect(crewBtn(page)).toHaveText('Cuadrilla');
    expect((await barOf(page)).map((t) => t[1])).toEqual(['Tormenta', 'Rutas', 'Sitios', 'Cuadrilla']);
    await crewBtn(page).click();
    await expect(sw(page, 'crew')).toHaveText('Tarjetas');
    // Board, Roster and Log read Spanish since Spanish everywhere (Matt, 11/25/26: "everything"): exact-text rules in es.js.
    expect((await switchOf(page)).map((t) => t[1])).toEqual(['Tablero', 'Personal', 'Tarjetas', 'Registro']);
  });

  test('bottom tabs: the count on a Spanish phone', async ({ page }) => {
    // Worked by hand: Pending Pat's request (PROFILES, pending) + Nina's card (pending, not added) = 2. Approve Pat -> 1.
    await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
    const w = world(); w.crew.push({ ...NINA_CARD });
    await open(page, { token: 'tok-matt', snow: fakeSnow(w), inv: invWithRequests(PROFILES.map((p) => ({ ...p }))) });
    await expect(crewBtn(page)).toHaveText('Cuadrilla2');
    await expect(crewBtn(page).locator('.tabcount')).toHaveText('2');
    await crewBtn(page).click();
    await expect(sw(page, 'roster').locator('.tabcount')).toHaveText('2');
    await sw(page, 'roster').click();
    await page.click('[data-approve="9"]');
    await expect(crewBtn(page)).toHaveText('Cuadrilla1'); // the redraw on a Spanish phone still reads Cuadrilla
    await expect(sw(page, 'roster').locator('.tabcount')).toHaveText('1');
  });

  test('bottom tabs: a request that lands while Matt is on the Board shows on Crew and on the switch\'s Roster at once', async ({ page }) => {
    // Off the Roster screen a new count is written in place (markCounts), not by a redraw: both badges must move.
    // Worked by hand: nobody waits (no pending names, world() has no pending card); Newbie Nate asks = 1.
    const list = PROFILES.filter((p) => p.status !== 'pending').map((p) => ({ ...p }));
    await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: invWithRequests(list) });
    await crewBtn(page).click();
    await expect(page.locator('#post')).toBeVisible();
    await expect(page.locator('#tabs .tabcount, #crewsw .tabcount')).toHaveCount(0);
    list.push({ id: 12, name: 'Newbie Nate', status: 'pending', hasPin: true });
    await pollNow(page); // back on screen: the waiting lists are read again
    await expect(crewBtn(page).locator('.tabcount')).toHaveText('1');
    await expect(sw(page, 'roster').locator('.tabcount')).toHaveText('1');
    await expect(page.locator('#post')).toBeVisible(); // still on the Board
  });

  test('bottom tabs: on a Spanish phone a request that lands while Matt is on the Board reads Cuadrilla with its count', async ({ page }) => {
    // markCounts rewrites the bar's Crew in place; on a Spanish phone the page's observer must still turn it into Cuadrilla.
    // (The Approve path in "the count on a Spanish phone" redraws through render() and never reaches markCounts.)
    await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
    const list = PROFILES.filter((p) => p.status !== 'pending').map((p) => ({ ...p }));
    await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: invWithRequests(list) });
    await crewBtn(page).click();
    await expect(page.locator('#post')).toBeVisible();
    await expect(crewBtn(page)).toHaveText('Cuadrilla');
    list.push({ id: 12, name: 'Newbie Nate', status: 'pending', hasPin: true }); // worked by hand: 0 + Nate = 1
    await pollNow(page);
    await expect(crewBtn(page)).toHaveText('Cuadrilla1');
    await expect(sw(page, 'roster').locator('.tabcount')).toHaveText('1');
  });

  test('bottom tabs: Crew shows the top of the Board, with the switch on screen, even from far down a long page', async ({ page }) => {
    // The switch sits at the top of the page, not in the fixed bar: a Crew tap that kept the old scroll left it off screen,
    // so Roster and Log took a scroll before the tap. A short screen makes the Board scroll.
    await page.setViewportSize({ width: 320, height: 400 });
    await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: invWithRequests([]) });
    await crewBtn(page).click();
    await expect(page.locator('#post')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    await crewBtn(page).click();
    await expect(page.locator('#post')).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(sw(page, 'roster')).toBeInViewport();
  });

  test('bottom tabs: a phone whose page has no switch box (an old index.html beside a new app.js) still signs in and draws', async ({ page }) => {
    // The shell can pair an index.html from before this change with the new app.js. A missing #crewsw must never stop
    // render(): that is the page that sits on "Loading…" forever (CLAUDE.md). Here the box is taken out as it is parsed.
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => new MutationObserver(() => { const e = document.getElementById('crewsw'); if (e) e.remove(); })
      .observe(document, { childList: true, subtree: true }));
    await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: invWithRequests([]) });
    await expect(page.locator('#tabs button')).toHaveCount(4);
    await expect(page.locator('.route-card[data-route="R1"]')).toBeVisible(); // Matt opens on Routes
    await crewBtn(page).click();
    await expect(page.locator('#post')).toBeVisible();
    await page.click('#signout');
    await expect(page.locator('#signin')).toBeVisible();
    expect(errors).toEqual([]);
  });

  // ---- every tab's words fit at 320 px (the narrowest phone in use), every role, EN and ES ----
  // A button's word is its first text node. The Range's box is the word's full width even when CSS paints it as "Rout…"
  // (an ellipsis is paint only: scrollWidth said "Routes" fit while the screen showed "Rout…"). One line per word that
  // leaves its button's padding box by more than half a pixel.
  const wordsFit = (page, sel) => page.locator(sel).evaluateAll((bs) => bs.flatMap((b) => {
    const box = b.getBoundingClientRect(), cs = getComputedStyle(b);
    const l = box.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft), r = box.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight);
    const rg = document.createRange(); rg.selectNodeContents(b.firstChild); const w = rg.getBoundingClientRect();
    const out = w.left < l - 0.5 || w.right > r + 0.5 || w.top < box.top - 0.5 || w.bottom > box.bottom + 0.5;
    return out ? [b.firstChild.textContent + ': ' + Math.round(w.width) + 'x' + Math.round(w.height) + ' in ' + Math.round(r - l) + 'x' + Math.round(box.height)] : [];
  }));
  // Pending Pat + 11 more requests = 12 waiting (as in the bars: test): the widest count a phone will see.
  const TWELVE = () => PROFILES.map((p) => ({ ...p })).concat(Array.from({ length: 11 }, (_, i) => ({ id: 20 + i, name: 'Request ' + i, status: 'pending', hasPin: true })));
  const DISPATCH = () => { const w = world(); w.crew = w.crew.map((c) => (c.id === 'C03' ? { ...c, dispatch: true } : c)); return w; };
  // Worked on paper (live app.css, 320 px): admins' tabs are 80 px with 76 px of room; "Tormenta" needs 58-60 (bold),
  // "Cuadrilla" 54-56. Crew tabs are 64 px with 60 of room: "Esta noche" needs 67-68, so it must wrap to two lines.
  for (const [who, token, w, admin] of [['Matt', 'tok-matt', world, true], ['the dispatcher', 'tok-jordan', DISPATCH, true], ['a lead', 'tok-alex', world, false], ['crew', 'tok-jordan', world, false]]) {
    for (const lang of ['en', 'es']) {
      test("bottom tabs: at 320 px every tab's words show in full, for " + who + ' (' + lang + ')', async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 640 });
        if (lang === 'es') await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
        await open(page, { token, snow: fakeSnow(w()), inv: invWithRequests(admin ? TWELVE() : []) });
        await expect(page.locator('#tabs button').first()).toBeVisible();
        if (admin) await expect(crewBtn(page).locator('.tabcount')).toHaveText('12');
        // Each tab in turn is the current one: its word is bold, so wider.
        const tabs = (await barOf(page)).map((t) => t[0]);
        for (const tab of tabs) {
          await page.click('#tabs [data-tab="' + tab + '"]');
          await expect(page.locator('#tabs [data-tab="' + tab + '"]')).toHaveAttribute('aria-current', 'page');
          expect(await wordsFit(page, '#tabs button, #crewsw button'), tab).toEqual([]);
        }
        if (!admin) return;
        for (const [tab] of SWITCH) {
          await sw(page, tab).click();
          await expect(sw(page, tab)).toHaveAttribute('aria-current', 'page');
          expect(await wordsFit(page, '#tabs button, #crewsw button'), 'switch ' + tab).toEqual([]);
        }
      });
    }
  }

  // ---- the switch's current button keeps an edge at night ----
  // Dark mode paints the page black (--bg #000) and the current switch button black too: with a black edge it vanished,
  // only its gold word showing. The app's dark buttons carry a gold edge (--btn-edge: #111 by day, #f5b800 at night).
  test("bottom tabs: at night the switch's current button keeps its gold edge on the black page", async ({ browser }) => {
    const ctx = await browser.newContext({ colorScheme: 'dark', viewport: { width: 320, height: 640 } });
    const page = await ctx.newPage();
    await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: invWithRequests([]) });
    await crewBtn(page).click();
    await expect(sw(page, 'board')).toHaveAttribute('aria-current', 'page');
    const c = await sw(page, 'board').evaluate((b) => ({ edge: getComputedStyle(b).borderTopColor, page: getComputedStyle(document.body).backgroundColor }));
    expect(c.page).toBe('rgb(0, 0, 0)');
    expect(c.edge).toBe('rgb(245, 184, 0)'); // #f5b800, the dark --btn-edge
    await ctx.close();
  });

  // ---- the count never covers its word ----
  // Beside it (badge.left >= word.right - 1) or under it (badge.top >= word.bottom - 3: a font's box runs about 2 px past
  // its line), and always inside its button and the 320 px screen. Worked on paper: EN "Crew" 32 + 2 + badge ~24 = 58 of
  // 76: beside. ES "Cuadrilla" 56 + 2 + 24 = 82 > 76: under. The switch's Roster at 15 px is ~47 of 63 of room: with a
  // badge it goes under, in both languages (Roster stays English).
  for (const lang of ['en', 'es']) {
    test('bottom tabs: the count never covers its word (' + lang + ', 12 waiting, 320 px)', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      if (lang === 'es') await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
      await open(page, { token: 'tok-matt', snow: fakeSnow(world()), inv: invWithRequests(TWELVE()) });
      await expect(crewBtn(page).locator('.tabcount')).toHaveText('12');
      await crewBtn(page).click();
      await expect(sw(page, 'roster').locator('.tabcount')).toHaveText('12');
      const placeOf = (sel) => page.locator(sel).evaluate((b) => {
        const box = b.getBoundingClientRect();
        const rg = document.createRange(); rg.selectNodeContents(b.firstChild); const w = rg.getBoundingClientRect();
        const c = b.querySelector('.tabcount').getBoundingClientRect();
        const inside = c.left >= box.left - 0.5 && c.right <= box.right + 0.5 && c.top >= box.top - 0.5 && c.bottom <= box.bottom + 0.5 && c.right <= 320;
        const place = c.left >= w.right - 1 ? 'beside' : c.top >= w.bottom - 3 ? 'under' : 'covers';
        return { word: b.firstChild.textContent, inside, place };
      });
      const bar = await placeOf('#tabs [data-tab="board"]'), roster = await placeOf('#crewsw [data-tab="roster"]');
      expect(bar).toEqual(lang === 'es' ? { word: 'Cuadrilla', inside: true, place: 'under' } : { word: 'Crew', inside: true, place: 'beside' });
      // (Spanish everywhere: the ES switch says Personal, ~56 px, wider than Roster's ~47: under all the more)
      expect(roster).toEqual({ word: lang === 'es' ? 'Personal' : 'Roster', inside: true, place: 'under' }); // ~47 + 26 of 63 px: under, in both languages
    });
  }
});

// ---- roster-3 (Matt, 10/8/26): where one lives, and a short night on the Board ----
// Valley or Anchorage is theirs to say (blank until chosen) and only Matt sees it. On a short night he will
// not call Valley people in for under 8 hours: the Board marks them (a V always; amber plus a line while it
// is a short night). Short = after 11:30 PM and before 8 AM (8 h work + the 30-minute lunch), or Matt's own
// switch for a night only he knows is short. Warn, never block; a blank never fires.
const homeWorld = () => { const w = world(); w.crew = w.crew.map((c) => (c.id === 'C03' ? { ...c, home_area: 'valley' } : c.id === 'C01' ? { ...c, home_area: 'anchorage' } : c)); return w; };
const JORDAN_ON_N1 = [{ id: 'M1', at: '2026-10-01T17:00:00.000-08:00', worker: 'C03', to_route: 'R1', role: 'member' }];

test('roster-3: Your card asks where you live, blank until chosen; Valley is sent with the save and the card follows the reply', async ({ page }) => {
  const calls = await open(page, { token: 'tok-jordan', snow: fakeSnow(world()) });
  await page.click('#yourCard');
  await expect(page.locator('#s_home_area')).toHaveValue('');
  await expect(page.locator('#dlgIn')).toContainText('Only the dispatcher and Matt see where you live.');   // 11/9/26: a dispatcher sees it too
  await page.selectOption('#s_home_area', 'valley');
  await page.click('#s_save');
  await expect(page.locator('#dlg')).toBeHidden();
  const saves = () => calls.filter((x) => x.body && x.body.action === 'saveMyCard');
  expect(saves().at(-1).body.card.home_area).toBe('valley');
  await page.click('#yourCard');
  await expect(page.locator('#s_home_area')).toHaveValue('valley');
  // Saved again with nothing touched: still Valley, never cleared by the form.
  await page.click('#s_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(saves().at(-1).body.card.home_area).toBe('valley');
  // Chosen back to not set: sent as null, the server clears it.
  await page.click('#yourCard');
  await page.selectOption('#s_home_area', '');
  await page.click('#s_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(saves().at(-1).body.card.home_area).toBe(null);
});

test("roster-3: Matt's worker card shows where they live (not set when blank) and his editor sets and clears it", async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  const saved = () => calls.filter((c) => c.body.action === 'saveCrew').at(-1).body.record;
  await toScreen(page, 'roster');
  await page.click('[data-open="C03"]');
  await expect(page.locator('#dlgIn tr', { hasText: 'Lives in' })).toContainText('not set');
  await page.click('#w_edit');
  await expect(page.locator('#f_home_area')).toHaveValue('');
  await page.selectOption('#f_home_area', 'valley');
  await page.click('#f_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(saved().home_area).toBe('valley');
  await toScreen(page, 'roster');
  await page.click('[data-open="C03"]');
  await expect(page.locator('#dlgIn tr', { hasText: 'Lives in' })).toContainText('Valley');
  await page.click('#w_edit');
  await page.selectOption('#f_home_area', '');
  await page.click('#f_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(saved().home_area).toBe(null);
});

test('roster-3: a Valley chip carries a V all the time; Anchorage and not set carry nothing; a normal evening has no line and the switch is off', async ({ page }) => {
  const w = homeWorld(); w.moves = JORDAN_ON_N1;
  await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: '2026-10-02T18:00:00-08:00' });
  await page.click('nav [data-tab="board"]');
  await expect(page.locator('.chip[data-worker="C03"] .home')).toHaveText('V');
  await expect(page.locator('.chip[data-worker="C01"] .home')).toHaveCount(0);
  await expect(page.locator('.chip[data-worker="C03"]')).not.toHaveClass(/valley-short/);
  await expect(page.locator('li[data-rule="valley-short"]')).toHaveCount(0);
  await expect(page.locator('#shortnight')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#shortnight')).toContainText('off');
});

// 8 working hours + the 30-minute lunch = 8.5 h before the 8 AM deadline: 11:30 PM is the last start that
// reaches 8 h. Exactly 11:30:00 PM is exactly 8 hours (not short): that second is pinned in warnings.test.js; the page clock
// keeps running after install, so a screen test at the exact second would drift to 23:30:01 under load. At 8:00 AM the night is over.
for (const [stamp, short] of [['2026-10-02T23:29:00', false], ['2026-10-02T23:29:30', false], ['2026-10-02T23:31:00', true],
  ['2026-10-03T00:00:00', true], ['2026-10-03T07:59:00', true], ['2026-10-03T08:00:00', false]]) {
  test('roster-3: at ' + stamp.slice(11, 19) + ' the clock says ' + (short ? 'a short night' : 'a normal night') + ': a Valley person on a route ' + (short ? 'warns and is amber' : 'is left alone'), async ({ page }) => {
    const w = homeWorld(); w.moves = JORDAN_ON_N1;
    await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: stamp + '-08:00' });
    await page.click('nav [data-tab="board"]');
    await expect(page.locator('[data-route="R1"]')).toBeVisible();
    await expect(page.locator('[data-route="R1"] .warns li[data-rule="valley-short"]')).toHaveCount(short ? 1 : 0);
    if (short) {
      await expect(page.locator('[data-route="R1"] .warns li[data-rule="valley-short"]')).toHaveText('Jordan Demo: Valley, short night (under 8 hours)');
      await expect(page.locator('.chip[data-worker="C03"]')).toHaveClass(/valley-short/);
      // The clock's own answer cannot be switched off: the button says so and is disabled.
      await expect(page.locator('#shortnight')).toBeDisabled();
      await expect(page.locator('#shortnight')).toContainText('after 11:30 PM');
    } else {
      await expect(page.locator('.chip[data-worker="C03"]')).not.toHaveClass(/valley-short/);
      await expect(page.locator('#shortnight')).toBeEnabled();
    }
    await expect(page.locator('#shortnight')).toHaveAttribute('aria-pressed', short ? 'true' : 'false');
  });
}

test('roster-3: on a short night an unplaced Valley person is amber in Unassigned too, and an Anchorage person or a blank is not', async ({ page }) => {
  const w = homeWorld(); w.crew.push({ id: 'C04', name: 'Blank Person', rev: 1 });
  await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: '2026-10-03T01:00:00-08:00' });
  await page.click('nav [data-tab="board"]');
  await expect(page.locator('.chip[data-worker="C03"]')).toHaveClass(/valley-short/);
  await expect(page.locator('.chip[data-worker="C01"]')).not.toHaveClass(/valley-short/);
  await expect(page.locator('.chip[data-worker="C04"]')).not.toHaveClass(/valley-short/);
  await expect(page.locator('.chip[data-worker="C04"] .home')).toHaveCount(0);
});

test("roster-3: the switch is Matt's own for a cleanup night: off at 8 PM, on until 9 AM when tapped, nothing sent, and off again when tapped back", async ({ page }) => {
  const w = homeWorld(); w.moves = JORDAN_ON_N1;
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: '2026-10-02T20:00:00-08:00' });
  await page.click('nav [data-tab="board"]');
  await expect(page.locator('#shortnight')).toContainText('off');
  await expect(page.locator('li[data-rule="valley-short"]')).toHaveCount(0);
  const before = calls.length;
  await page.click('#shortnight');
  await expect(page.locator('#shortnight')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#shortnight')).toContainText('until 9 AM');
  await expect(page.locator('[data-route="R1"] .warns li[data-rule="valley-short"]')).toHaveCount(1);
  await expect(page.locator('.chip[data-worker="C03"]')).toHaveClass(/valley-short/);
  // Phone-local: no write of any kind goes to the backend.
  expect(calls.slice(before).filter((c) => /^(save|add|post|handoff|archive)/.test(c.body.action))).toEqual([]);
  // It lasts until the next 9 AM after it was turned on: 8 PM on 10/2 -> 9 AM on 10/3.
  expect(await page.evaluate(() => Number(localStorage.getItem('snow-short-night-until')))).toBe(new Date('2026-10-03T09:00:00-08:00').getTime());
  await page.click('#shortnight');
  await expect(page.locator('#shortnight')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('li[data-rule="valley-short"]')).toHaveCount(0);
});

test('roster-3: the switch is remembered on this phone until 9 AM and is off again at 9:00 sharp', async ({ browser }) => {
  const ctx = await browser.newContext({ timezoneId: 'America/Anchorage', viewport: { width: 390, height: 844 } });
  const w = homeWorld(); w.moves = JORDAN_ON_N1;
  const visit = async (stamp, tap) => {
    const page = await ctx.newPage();
    await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: stamp });
    await page.click('nav [data-tab="board"]');
    await expect(page.locator('#shortnight')).toBeVisible();
    if (tap) await page.click('#shortnight');
    const on = await page.locator('#shortnight').getAttribute('aria-pressed');
    await page.close();
    return on;
  };
  expect(await visit('2026-10-02T20:00:00-08:00', true)).toBe('true');
  expect(await visit('2026-10-03T08:59:00-08:00', false)).toBe('true');   // the clock window ended at 8:00; only the switch keeps it on until 9:00
  expect(await visit('2026-10-03T09:00:00-08:00', false)).toBe('false');  // 9:00 sharp: the switch has expired, the night is over
  await ctx.close();
});

// ---------------- Touched + the curb roll-up (Matt, 10/8/26) ----------------
// A site is Touched once its sidewalks and heated walks are done; its "Curb ..." hand lines roll up
// into "Curbs" items (2,000 ft x 1.2 = 2,400 ft each, at most 5; was 750 ft, Matt 11/13/26), one tap each. PAC's curbs here:
// Z6 1,200 sq ft = 300 ft, Z7 800 sq ft = 200 ft -> 500 ft, one item "Curbs: clear 4 ft back (about 500 ft)".
const CURBS = [
  { id: 'Z6', site_id: 'S1', type: 'hand', name: 'Curb - lot', area_sqft: 1200, from: 'bootprint:J1:6', rev: 1 },
  { id: 'Z7', site_id: 'S1', type: 'hand', name: 'Curb - island', area_sqft: 800, from: 'bootprint:J1:7', rev: 1 },
];
test('the crew see one Curbs walk for the curb lines, after the others, and tapping it sends curbs-1', async ({ page }) => {
  const w = crewCurbsOn(stormWorld(), 'S1'); w.zones.push(...CURBS);
  const calls = await openStorm(page, w);
  // By name: Heated walk, Main entry; then the curbs item. The two curb lines are not walks of their own.
  expect(await page.locator('[data-walkrow]').evaluateAll((els) => els.map((e) => e.dataset.walkrow))).toEqual(['S1|Z2', 'S1|Z1', 'S1|curbs-1']);
  await expect(walkRow(page, 'S1|curbs-1')).toContainText('Curbs: clear 4 ft back (about 500 ft)'); // wording changed on Matt's word 11/12/26
  await walkBtn(page, 'S1|curbs-1', 'cleared').click();
  await expect.poll(() => tapCalls(calls).length).toBe(1);
  expect(tapCalls(calls)[0].body).toMatchObject({ action: 'tapZone', site_id: 'S1', zone_id: 'curbs-1', state: 'cleared' });
});

// C1 (final review): a No site whose only zones are curb lines shows ONE 'Whole site' walk (the crew's view has no zones, so walksFor falls
// back to whole). The server must save that tap: Z6 + Z7 are curbs only, S1 is not ticked, so the crew see Whole site and Cleared sends 'whole'.
test('a curbs-only No site shows Whole site, and tapping Cleared sends whole and reads Cleared', async ({ page }) => {
  const w = stormWorld(); w.zones = [...CURBS]; // S1 only has the two curb lines, crew_curbs absent
  const calls = await openStorm(page, w);
  expect(await page.locator('[data-walkrow]').evaluateAll((els) => els.map((e) => e.dataset.walkrow))).toEqual(['S1|whole']);
  await expect(walkRow(page, 'S1|whole')).toContainText('Whole site');
  await walkBtn(page, 'S1|whole', 'cleared').click();
  await expect.poll(() => tapCalls(calls).length).toBe(1);
  expect(tapCalls(calls)[0].body).toMatchObject({ action: 'tapZone', site_id: 'S1', zone_id: 'whole', state: 'cleared' });
  await expect(walkRow(page, 'S1|whole')).toContainText('Cleared · Jordan Demo · 7:50 AM'); // the saved row, not just the button's label
  await expect(walkBtn(page, 'S1|whole', 'cleared')).toHaveAttribute('aria-pressed', 'true');
});

// Five long curb groups: 5 zones of 3,000 ft (12,000 sq ft / 4) = 15,000 ft, ceil(15000 / 2400) = 7, capped at 5 items,
// one zone each. The longest name is "Curbs 5 of 5: clear 4 ft back (about 3,000 ft)"; in Spanish
// "Bordillos 5 de 5: despejar 4 pies (1.2 m) (unos 3,000 pies)". Neither may push the page wider than the screen.
for (const lang of ['en', 'es']) {
  test('the longest curb name fits a 320 px Storm tab without sideways scroll (' + lang + ')', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.addInitScript((l) => localStorage.setItem('snow-lang', l), lang);
    const w = crewCurbsOn(stormWorld(), 'S1');
    w.zones.push(...[1, 2, 3, 4, 5].map((n) => ({ id: 'ZC' + n, site_id: 'S1', type: 'hand', name: 'Curb - ' + n, area_sqft: 12000, from: 'bootprint:J1:' + (20 + n), rev: 1 })));
    // Names a person typed (not roll-up items) must stay exactly as typed in both languages, even when a Spanish rule could touch them.
    w.zones.push({ id: 'ZF', site_id: 'S1', type: 'sidewalk', name: 'Front walk', rev: 1 }, { id: 'ZB', site_id: 'S1', type: 'sidewalk', name: 'Back stairs', rev: 1 }, { id: 'ZD', site_id: 'S1', type: 'sidewalk', name: 'Curbs at dock', rev: 1 });
    await openStorm(page, w);
    await page.locator('[data-showwalks="S1"]').click();   // more than 8 walks here: the site starts folded (11/19/26)
    const last = walkRow(page, 'S1|curbs-5');
    await expect(last).toBeVisible();
    // Matt's ruling 11/12/26: the roll-up item the app named itself is translated (Spanish crew must read what orange asks); every real zone stays as typed.
    await expect(last.locator('.walk-name')).toHaveText(lang === 'en' ? 'Curbs 5 of 5: clear 4 ft back (about 3,000 ft)' : 'Bordillos 5 de 5: despejar 4 pies (1.2 m) (unos 3,000 pies)');
    await expect(walkRow(page, 'S1|ZF').locator('.walk-name')).toHaveText('Front walk');
    await expect(walkRow(page, 'S1|ZB').locator('.walk-name')).toHaveText('Back stairs'); // the dictionary WOULD turn this into "Atras stairs"
    await expect(walkRow(page, 'S1|ZD').locator('.walk-name')).toHaveText('Curbs at dock');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });
}

test('Touched: sidewalks done and curbs left reads Touched in its own colour; the route and the summary count it', async ({ page }) => {
  // PAC: Main entry cleared 6:30, Heated walk checked 6:40, curbs untapped -> Touched, not done.
  // N1 = PAC + EXTRA (untapped): 0 of 2 sites done, 1 touched. Four sites in all on the live view.
  const w = crewCurbsOn(liveWorld(), 'S1'); w.zones.push(...CURBS);
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: at('06:30') }), logRow(2, 'S1', 'Z2', 'checked', 'Jordan Demo', { by_key: 'C03', at: at('06:40') })];
  await openStorm(page, w, { token: 'tok-matt' });
  const status = page.locator('[data-livesite="S1"] .live-status');
  await expect(status).toHaveText('Touched');
  await expect(status).toHaveClass(/\btouched\b/);
  await expect(status).not.toHaveClass(/\bdone\b/);
  await expect(page.locator('[data-liveroute="R1"] .live-count')).toHaveText('0 of 2 sites done, 1 touched');
  await expect(page.locator('#livesum')).toContainText('0 of 4 sites done, 1 touched · 0 problems');
  // Its colour is not the Done green.
  const touchedColour = await status.evaluate((e) => getComputedStyle(e).color);
  w.log.push(logRow(3, 'S1', 'curbs-1', 'cleared', 'Alex Test', { at: at('06:50') }));
  await pollNow(page);
  await expect(status).toHaveText('Done');
  expect(await status.evaluate((e) => getComputedStyle(e).color)).not.toBe(touchedColour);
  await expect(page.locator('[data-liveroute="R1"] .live-count')).toHaveText('1 of 2 sites done');
});

// ---------- walk totals (Matt, 11/23/26: "How about we just show sidewalk totals?") ----------
// Every site card on the Sites tab ends with that site's Sidewalk · Heated · Hand square feet, for everyone;
// the curb feet line ("Curbs: 500 ft in 1 item") is gone. Each route card on the Routes tab ends with one line
// adding up its sites. The numbers are lib/totals.js (live zones by the server's area_sqft, a "Curb ..." hand
// line is a curb and never Hand, each level rounded once); storage, no-touch and curbs are never on the line.
//   PAC (S1): sidewalk 1,200 + 850 = 2,050; heated 640; hand = Steps 300 (CURBS Z6 + Z7 are curbs, not Hand);
//             the pile (900) and the planter (50) are not walks; the archived 4,000 walk counts nothing.
//             -> "Sidewalk 2,050 sq ft · Heated 640 · Hand 300"
//   TUDOR-TRANSIT (S2): sidewalk 12,500 -> "Sidewalk 12,500 sq ft"
//   LOT ONLY (S3): a pile and a curb line only -> no line at all
//   N1 = PAC -> PAC's line. N2 = PAC + TUDOR-TRANSIT: sidewalk 2,050 + 12,500 = 14,550, heated 640, hand 300
//             -> "Sidewalk 14,550 sq ft · Heated 640 · Hand 300". N3 = LOT ONLY -> no line.
const walkWorld = () => {
  const w = crewCurbsOn(world(), 'S1'); // the crew see PAC's curbs: they still never reach this line
  w.sites.push({ id: 'S3', name: 'LOT ONLY', rev: 1 });
  w.routes = [{ id: 'R1', name: 'N1', rev: 1, site_ids: ['S1'] }, { id: 'R2', name: 'N2', rev: 1, site_ids: ['S1', 'S2'] },
    { id: 'R3', name: 'N3', rev: 1, site_ids: ['S3'] }];
  w.zones = [...CURBS,
    { id: 'W1', site_id: 'S1', type: 'sidewalk', name: 'Front walk', area_sqft: 1200, rev: 1 },
    { id: 'W2', site_id: 'S1', type: 'sidewalk', name: 'Side walk', area_sqft: 850, rev: 1 },
    { id: 'W3', site_id: 'S1', type: 'heated', name: 'Entry', area_sqft: 640, rev: 1 },
    { id: 'W4', site_id: 'S1', type: 'hand', name: 'Steps', area_sqft: 300, rev: 1 },
    { id: 'W5', site_id: 'S1', type: 'storage', name: 'Pile', area_sqft: 900, rev: 1 },
    { id: 'W6', site_id: 'S1', type: 'no_touch', name: 'Planter', area_sqft: 50, rev: 1 },
    { id: 'W7', site_id: 'S1', type: 'sidewalk', name: 'Old walk', area_sqft: 4000, rev: 2, archived: true },
    { id: 'W8', site_id: 'S2', type: 'sidewalk', name: 'Bus walk', area_sqft: 12500, rev: 1 },
    { id: 'W9', site_id: 'S3', type: 'storage', name: 'Pile', area_sqft: 500, rev: 1 },
    { id: 'W10', site_id: 'S3', type: 'hand', name: 'Curb - lot', area_sqft: 400, rev: 1 }];
  return w;
};
const PAC_WALKS = 'Sidewalk 2,050 sq ft · Heated 640 · Hand 300';

for (const [who, token] of [['Matt', 'tok-matt'], ['the crew', 'tok-jordan']]) {
  test(`walk totals: ${who}'s Sites cards end with each site's Sidewalk · Heated · Hand, and no curb feet`, async ({ page }) => {
    await open(page, { token, snow: fakeSnow(walkWorld()) });
    await page.click('nav [data-tab="sites"]');
    await expect(page.locator('[data-site="S1"] .walkline')).toHaveText(PAC_WALKS);
    await expect(page.locator('[data-site="S2"] .walkline')).toHaveText('Sidewalk 12,500 sq ft');
    await expect(page.locator('[data-site="S3"]')).toBeVisible();
    await expect(page.locator('[data-site="S3"] .walkline')).toHaveCount(0);
    // The line is the card's last line, and the curb feet are gone from every card.
    expect(await page.locator('[data-site="S1"]').evaluate((e) => e.lastElementChild.className)).toMatch(/\bwalkline\b/);
    await expect(page.locator('.curbline')).toHaveCount(0);
    await expect(page.locator('#main')).not.toContainText(' ft in ');
  });

  test(`walk totals: ${who}'s Routes cards end with their sites' walk totals added up`, async ({ page }) => {
    await open(page, { token, snow: fakeSnow(walkWorld()) });
    await page.click('nav [data-tab="routes"]');
    await expect(page.locator('[data-route="R1"] .walkline')).toHaveText(PAC_WALKS);
    await expect(page.locator('[data-route="R2"] .walkline')).toHaveText('Sidewalk 14,550 sq ft · Heated 640 · Hand 300');
    await expect(page.locator('[data-route="R3"]')).toBeVisible();
    await expect(page.locator('[data-route="R3"] .walkline')).toHaveCount(0);
    expect(await page.locator('[data-route="R2"]').evaluate((e) => e.lastElementChild.className)).toMatch(/\bwalkline\b/);
  });
}

test('walk totals: on a Spanish phone the line reads in Spanish, the numbers untouched', async ({ page }) => {
  // The dictionary turns the bare word Sidewalk into Banqueta first; the rule then reads each part whole.
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await open(page, { token: 'tok-jordan', snow: fakeSnow(walkWorld()) });
  await page.click('nav [data-tab="sites"]');
  const line = page.locator('[data-site="S1"] .walkline');
  await expect(line).toHaveText('Banqueta 2,050 pies² · Con calefacción 640 · A mano 300');
  await expect(line).not.toContainText('sq ft');
  await expect(page.locator('[data-site="S2"] .walkline')).toHaveText('Banqueta 12,500 pies²');
  await page.click('nav [data-tab="routes"]');
  await expect(page.locator('[data-route="R2"] .walkline')).toHaveText('Banqueta 14,550 pies² · Con calefacción 640 · A mano 300');
});

test('walk totals: at 320 px the line wraps between parts, never mid-number, and nothing scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const w = walkWorld();
  w.zones.push({ id: 'W11', site_id: 'S1', type: 'sidewalk', name: 'Huge walk', area_sqft: 1234567, rev: 1 });
  // PAC: sidewalk 2,050 + 1,234,567 = 1,236,617.
  await open(page, { token: 'tok-matt', snow: fakeSnow(w) });
  await page.click('nav [data-tab="sites"]');
  const line = page.locator('[data-site="S1"] .walkline');
  await expect(line).toHaveText('Sidewalk 1,236,617 sq ft · Heated 640 · Hand 300');
  // Each part is kept whole: one box per part, so no number is ever split across two lines. One width can happen to
  // wrap between parts anyway (it did: the first cut of this test passed with the parts free to break), so every phone
  // width from 320 to 480 px is tried, 4 px apart; somewhere in there a free part would land on the edge.
  const parts = line.locator('.walkpart');
  await expect(parts).toHaveCount(3);
  for (let wd = 320; wd <= 480; wd += 4) {
    await page.setViewportSize({ width: wd, height: 700 });
    const rects = await parts.evaluateAll((els) => els.map((e) => e.getClientRects().length));
    expect(rects, 'at ' + wd + ' px').toEqual([1, 1, 1]);
  }
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

// ---------- Spanish (Matt, 10/9/26: crew screens, switched on the phone) ----------
// The screen is translated by lib/es.js; a test on translated text asserts the Spanish
// is visible AND the English is gone (10/5/26 rule), never toContainText alone.
test('Spanish: a phone set to ES opens the sign-in form in Spanish, before anyone signs in', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await open(page, { snow: fakeSnow(world()) });
  await expect(page.locator('#signin h2')).toHaveText('Iniciar sesión');
  await expect(page.getByText('Sign in', { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('es');
  await expect(page.locator('#langWrap .lang-btn[data-lang="es"]')).toHaveAttribute('aria-pressed', 'true');
});

test('Spanish: no snow-lang yet, wolf-lang=es from Groundwork opens Spanish and writes snow-lang', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('wolf-lang', 'es'));
  await open(page, { snow: fakeSnow(world()) });
  await expect(page.locator('#signin h2')).toHaveText('Iniciar sesión');
  expect(await page.evaluate(() => localStorage.getItem('snow-lang'))).toBe('es');
});

test('Spanish: snow-lang=en wins over wolf-lang=es; a garbage value reads as English', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('snow-lang', 'en'); localStorage.setItem('wolf-lang', 'es'); });
  await open(page, { snow: fakeSnow(world()) });
  await expect(page.locator('#signin h2')).toHaveText('Sign in');
  expect(await page.evaluate(() => localStorage.getItem('snow-lang'))).toBe('en'); // not overwritten by wolf-lang
  await page.evaluate(() => { localStorage.setItem('snow-lang', 'fr'); localStorage.removeItem('wolf-lang'); });
  await page.goto(PAGE);
  await expect(page.locator('#signin h2')).toHaveText('Sign in');
  await expect(page.locator('#langWrap .lang-btn[data-lang="en"]')).toHaveAttribute('aria-pressed', 'true');
});

test('Spanish: EN comes back without a reload, and ES twice does not double-translate', async ({ page }) => {
  const calls = await open(page, { token: 'tok-jordan', snow: fakeSnow(world()) });
  await expect(page.locator('nav [data-tab="routes"]')).toHaveText('Routes');
  const boots = () => calls.filter((c) => c.body.action === 'bootstrap').length;
  const before = boots();
  await page.click('#langWrap [data-lang="es"]');
  await page.click('#langWrap [data-lang="es"]');
  await expect(page.locator('nav [data-tab="routes"]')).toHaveText('Rutas');
  await expect(page.locator('nav [data-tab="sites"]')).toHaveText('Sitios');
  await page.click('#langWrap [data-lang="en"]');
  await expect(page.locator('nav [data-tab="routes"]')).toHaveText('Routes');
  await expect(page.locator('nav [data-tab="sites"]')).toHaveText('Sites');
  expect(boots()).toBe(before);
  expect(await page.evaluate(() => localStorage.getItem('snow-lang'))).toBe('en');
});

test('Spanish: the Storm tab reads Spanish, the English is gone, and a tap still sends cleared', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  const calls = await openStorm(page, stormWorld());
  await expect(walkBtn(page, 'S1|Z1', 'cleared')).toHaveText('Despejado');
  await expect(walkBtn(page, 'S1|Z1', 'treated')).toHaveText('Tratado');
  await expect(page.getByText('Cleared', { exact: true })).toHaveCount(0);
  await expect(page.locator('#stormhead')).toHaveText('Tormenta abierta · Nieve detenida');
  await walkBtn(page, 'S1|Z1', 'cleared').click();
  await expect.poll(() => tapCalls(calls).length).toBe(1);
  expect(tapCalls(calls)[0].body.state).toBe('cleared'); // the server never sees a Spanish word
});

test('Spanish: Tonight for the crew: Tu ruta, and LÍDER keeps its space before the name', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await openStorm(page, stormWorld());
  await page.click('nav [data-tab="tonight"]');
  await expect(page.locator('.tonight-route.mine .badge')).toHaveText('Tu ruta');
  await expect(page.getByText('Your route', { exact: true })).toHaveCount(0);
  await expect(page.locator('.tonight-route.mine .lead').first()).toHaveText('LÍDER ');
  await expect(page.locator('.tonight-route.mine .crewlist li').first()).toContainText('LÍDER Alex Test');
});

test('Spanish: a walk refused after the switch says No se guardó (the observer path)', async ({ page }) => {
  await openStorm(page, stormWorld(), { abortIf: (b) => b.action === 'tapZone' });
  await expect(walkBtn(page, 'S1|Z1', 'cleared')).toHaveText('Cleared');
  await page.click('#langWrap [data-lang="es"]');
  await walkBtn(page, 'S1|Z1', 'cleared').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('No se guardó');
  await expect(walkRow(page, 'S1|Z1').getByText('Not saved')).toHaveCount(0);
  await expect(page.locator('[data-retry="S1|Z1"]')).toHaveText('Reintentar');
});

test('Spanish: the weather hint is translated by rule', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await nws(page);
  await openStorm(page, withView(stormWorld(), 'S1', NWS_POINT));
  await expect(page.locator('#stormhint')).toHaveText('Nieve hasta las 10 AM');
});

test('Spanish: a zone name, a site note and a name stay as typed', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  const w = stormWorld();
  w.zones[0].name = 'Sidewalk - front entry';            // "Sidewalk" is a dictionary row; the name is Matt's
  w.sites[0].notes = 'Clean again between every car';     // "Clean again" is a dictionary row; the note is Matt's
  await openStorm(page, w);
  await expect(walkRow(page, 'S1|Z1')).toContainText('Sidewalk - front entry');
  await expect(walkRow(page, 'S1|Z1').getByText('Banqueta')).toHaveCount(0);
  await expect(page.locator('#who')).toHaveText('Jordan Demo');
  await page.click('nav [data-tab="sites"]'); // the Sites list prints s.notes (lib/app.js)
  await expect(page.locator('.site-card[data-site="S1"]')).toContainText('Clean again between every car');
  await expect(page.locator('.site-card[data-site="S1"]').getByText('Limpiar de nuevo')).toHaveCount(0);
  await expect(page.locator('.site-card[data-site="S1"] [data-map]')).toHaveText('Mapa'); // the button beside it still translates
});

test('Spanish: the For BT note is byte-identical in EN and ES, and the label stays English', async ({ page }) => {
  const w = stormWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: '2026-10-03T06:30:00.000-08:00' }),
    logRow(2, 'S1', 'Z2', 'checked', 'Alex Test', { at: '2026-10-03T06:45:00.000-08:00' })];
  await stubClipboard(page);
  await openStorm(page, w, { token: 'tok-alex' });
  await page.locator('[data-bt="S1"]').click();
  await page.click('[data-btcopy="notes"]');
  await page.click('#dlgClose'); // the dialog is modal: the header switch is reachable only between openings
  await page.click('#langWrap [data-lang="es"]');
  await page.locator('[data-bt="S1"]').click();
  // CHANGED (For BT, 11/18/26): the whole window is data-no-es, so the label reads Notes even on a Spanish phone (it was Notas).
  await expect(page.locator('[data-btrow="notes"] .bt-box')).toHaveText('Notes');
  await page.click('[data-btcopy="notes"]');
  const copied = await page.evaluate(() => window.__copied);
  expect(copied).toEqual(['Cleared: Main entry. Checked: Heated walk.', 'Cleared: Main entry. Checked: Heated walk.']);
});

test('Spanish: without lib/es.js the app still signs in and runs, in English', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route((u) => u.href.endsWith('/lib/es.js'), (r) => r.abort());
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await openStorm(page, stormWorld());
  expect(await page.evaluate(() => typeof SnowEs)).toBe('undefined'); // the block really held
  await expect(walkBtn(page, 'S1|Z1', 'cleared')).toHaveText('Cleared');
  await expect(page.locator('#langWrap .lang-btn[aria-pressed="true"]')).toHaveCount(0); // nothing painted, nothing thrown
  expect(errors).toEqual([]);
});

// ---- Spanish, final-review fix pass (10/9/26): the data rule on Tonight, the guard's own holes, a lead's
// controls, a comparison on translated text, and rows the review found missing. Each failed before its fix.
test('Spanish: Tonight never translates a route, site or person name, while its labels still do', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  const w = stormWorld();
  // Tonight draws every name from the post itself: a real route name with a dictionary word in it, a site
  // with two, and a night lead named like two rows.
  w.posts = [{ ...POST, shift: 'night-2026-10-02',
    routes: [{ id: 'R1', name: 'ANTHC Sidewalk 1', sites: [{ id: 'S1', name: 'Map Valley Plaza' }], lead: 'C01', members: ['C03'] }],
    people: { C01: { name: 'Valley Lead', phone: '555-0101', shifts: { night: 3, day: 1 } }, C03: POST.people.C03 } }];
  await openStorm(page, w);
  await page.click('nav [data-tab="tonight"]');
  const mine = page.locator('.tonight-route.mine');
  await expect(page.locator('#shifts-worked')).toContainText('Valley Lead — 3 noches · 1 día'); // the name kept, the counts by rule
  await expect(mine.locator('.route-badge')).toHaveText('ANTHC Sidewalk 1');
  await expect(mine.locator('.sitelist li').first()).toContainText('Map Valley Plaza');
  await expect(mine.locator('.crewlist li').first()).toContainText('LÍDER Valley Lead');
  await expect(page.locator('#main').getByText('Banqueta')).toHaveCount(0);
  await expect(page.locator('#main').getByText('El Valle')).toHaveCount(0);
  await expect(page.locator('#main').getByText('Mapa Valley')).toHaveCount(0);
  await expect(mine.locator('.badge')).toHaveText('Tu ruta');                 // the labels beside them still translate
  await expect(mine.locator('.sitelist li [data-map]').first()).toHaveText('Mapa');
});

test('Spanish: data-no-es holds for a text node set later and for attributes under it (the engine itself)', async ({ page }) => {
  const w = stormWorld();
  await openStorm(page, w);
  await page.evaluate(() => {
    const p = document.createElement('span'); p.id = 'probe'; p.setAttribute('data-no-es', '');
    p.innerHTML = '<img id="probe_img" alt="Lead" title="Valley">';
    const q = document.createElement('img'); q.id = 'probe_out'; q.alt = 'Lead';
    document.querySelector('main').append(p, q);
  });
  await page.click('#langWrap [data-lang="es"]');                              // the full-body path
  expect(await page.evaluate(() => [document.getElementById('probe_img').alt, document.getElementById('probe_img').title, document.getElementById('probe_out').alt]))
    .toEqual(['Lead', 'Valley', 'Líder']);
  // (#who's name is its own data-no-es span since the final review's I1, 11/25/26: the role tag beside it translates)
  await page.evaluate(() => { document.querySelector('#who [data-no-es]').textContent = 'Valley Lead'; });   // the observer path, a new Text node
  await expect(page.locator('#who [data-no-es]')).toHaveText('Valley Lead');
  await page.evaluate(() => { document.querySelector('#who [data-no-es]').firstChild.nodeValue = 'Map Start'; }); // characterData
  await expect(page.locator('#who [data-no-es]')).toHaveText('Map Start');
});

test("Spanish: a lead's no-storm line reads Spanish, and the card's Start and Finish are", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  const w = stormWorld(); w.storms = [];                                       // no storm open: Start storm shows
  await openStorm(page, w, { token: 'tok-alex' });
  // Spanish everywhere (Matt 11/25/26): the line that stands where the lead's Start was (11/27/26) reads Spanish, whole.
  await expect(page.locator('#stormwho')).toHaveText('El despachador empieza la tormenta o la noche de revisión.');
  w.storms = [START_ROW];
  await page.reload();                                                        // the storm is open now
  await page.click('nav [data-tab="storm"]');
  await openCard(page, 'S1');
  await expect(page.locator('.vc-times')).toContainText('Inicio');
  await expect(page.locator('.vc-times')).toContainText('Fin');
  await expect(page.locator('.vc-times').getByText('Start')).toHaveCount(0);
  await expect(page.locator('.vc-times').getByText('Finish')).toHaveCount(0);
});

test('Spanish: the still-saving note on another card still clears when the slow save lands', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  const w = stormWorld();
  const calls = await openStorm(page, w, { delay: { saveVisit: 2000 } });
  await openCard(page, 'S1');
  await page.fill('#vc_depth', '2');
  await page.click('#vc_save');
  await page.click('#dlgClose');
  await expect(page.locator('#dlg')).toBeHidden();
  await page.click('#otherRoutes');
  await openCard(page, 'S2');
  await page.fill('#vc_depth', '7');
  await page.click('#vc_save');
  await expect(page.locator('#vc_err')).toContainText('Todavía se está guardando');
  expect(visitCalls(calls)).toHaveLength(1);
  await expect.poll(async () => (await phoneState(page)).visits.map((r) => r.id)).toEqual(['V-1']);
  await expect(page.locator('#vc_err')).toHaveText('');                        // cleared, as it is in English
});

test('Spanish: the Problems box keeps the site name as typed', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  const w = stormWorld();
  w.sites[0].name = 'Sidewalk Plaza';
  w.log = [logRow(1, 'S1', 'Z1', 'problem', 'Alex Test', { note: 'ice, needs chipper' })];
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('#problems b').first()).toHaveText('Sidewalk Plaza');
  await expect(page.locator('#problems').getByText('Banqueta')).toHaveCount(0);
});

test('Spanish: a three-digit PIN is refused in Spanish', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await open(page, { snow: fakeSnow(world()) });
  await page.selectOption('#si_who', '3');
  await page.fill('#si_pin', '123');
  await page.click('#si_go');
  await expect(page.locator('#si_err')).toHaveText('El PIN tiene 4 dígitos.');
});

// Map taps (10/19/26) shipped after Spanish was built: its "Which zone?" list reads Spanish, and the zone names on
// its buttons are Matt's words, never translated ("Sidewalk" is a dictionary row: Banqueta). Same tap as the map-taps
// test: 9.5 m north, Main entry under the finger, the curb in reach, so the list is [Z1, Z6].
test('Spanish: the map\'s "Which zone?" list reads Spanish and keeps the zone names as typed', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  const w = crewCurbsOn(tapWorld([CURB_Z6]), 'S1');
  w.zones.filter((z) => z.id === 'Z1')[0].name = 'Sidewalk - front entry';
  await stormMap(page, w);
  await tapAt(page, [MID[0], NORTH_OF_PAC(9.5)]);
  await expect(inSheet(page, 'h2')).toHaveText('¿Qué zona?');
  await expect(page.getByText('Which zone?', { exact: true })).toHaveCount(0);
  await expect(inSheet(page, '[data-pickzone="Z1"]')).toHaveText('Sidewalk - front entry');
  await expect(inSheet(page, '[data-pickzone="Z6"]')).toHaveText('Curb - entry');
  // each button's zone name is a typed word (Ship 2: data-typed, so lib/estyped.js can show its Spanish; the fake refuses here)
  expect(await inSheet(page, '.zonepick [data-typed]').allTextContents()).toEqual(['Sidewalk - front entry', 'Curb - entry']);
  await expect(inSheet(page, '.zonepick').getByText('Banqueta')).toHaveCount(0);
  await inSheet(page, '[data-pickzone="Z1"]').click();
  await expect(inSheet(page, 'h2')).toContainText('Sidewalk - front entry');
  await expect(inSheet(page, '[data-walk="S1|Z1"][data-state="cleared"]')).toHaveText('Despejado');
});

// A new person types their name (10/20/26): the sign-in line, the button, the form, the first-and-last rule, the
// already-on-the-list line and Request sent all read Spanish; what is SENT is the name as typed, never translated.
test('Spanish: a new person types their name in Spanish, and Inventory gets the name as typed', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  const calls = await open(page, { snow: fakeSnow(world()), inv: invWithSignup(PROFILES.map((p) => ({ ...p }))) });
  await expect(page.locator('#si_who option')).toHaveCount(6);
  await expect(page.locator('#signin')).toContainText('Elige tu nombre y luego tu PIN. Si usas Titan Inventory, es el mismo PIN.');
  await expect(page.locator('#signin')).toContainText('¿No estás en la lista?');
  await expect(page.locator('#si_req')).toHaveText('Escribe tu nombre');
  await expect(page.getByText('Not on the list?', { exact: true })).toHaveCount(0);
  await page.click('#si_req');
  await expect(page.locator('#request h2')).toHaveText('Escribe tu nombre');
  await expect(page.locator('#request')).toContainText('Escribe tu nombre y apellido y elige un PIN de 4 dígitos. Matt lo aprueba aquí en Shovel Command. Después inicia sesión con tu nombre y este PIN.');
  await expect(page.locator('#request label').first()).toHaveText('Tu nombre y apellido');
  await page.fill('#rq_pin', '4821');
  await page.fill('#rq_name', 'Rosa');
  await page.click('#rq_go');
  await expect(page.locator('#rq_err')).toHaveText('Escribe tu nombre y apellido.');
  await page.fill('#rq_name', 'jordan demo');
  await page.click('#rq_go');
  await expect(page.locator('#rq_err')).toHaveText('Ese nombre ya está en la lista. Si eres tú, regresa y elígelo. Si no, agrega tu segundo apellido o una inicial.');
  await page.fill('#rq_name', 'Clear Snow'); // two dictionary words ("Clear", "Snow"): still sent exactly as typed
  await page.click('#rq_go');
  await expect(page.locator('#reqsent h2')).toHaveText('Solicitud enviada');
  await expect(page.locator('#reqsent')).toContainText('Matt la aprueba en Shovel Command. Después regresa, elige tu nombre e inicia sesión con tu PIN.');
  await expect(page.locator('#reqsent')).not.toContainText('Matt approves');
  expect(requests(calls)).toEqual([{ action: 'requestProfile', name: 'Clear Snow', position: 'Sidewalk crew', pin: '4821' }]);
});

// ---------- The dispatcher mark (Matt, 11/9/26; Plow Command's mark of 10/21/26) ----------
// Someone other than Matt runs the board some nights (Ben is the first). Matt marks a roster card "Dispatcher: yes"
// and that sign-in is an admin for the whole app (snow-app-script auth.js). Nobody changes their own mark: the server
// refuses it and the editor locks the row on one's own card. The crew's own card now says who sees their private
// answers: the dispatcher and Matt (Matt's ruling, 11/9/26).
const dispatchSaves = (calls) => calls.filter((c) => c.body && c.body.action === 'saveCrew');

test("dispatcher mark: Matt's editor has the row, not set until he says; yes is sent as true and the card reads it back", async ({ page }) => {
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(world()) });
  await toScreen(page, 'roster');
  await page.click('[data-open="C03"]');
  // The card: its own row, "not set" on a card nobody has answered for (never a guessed "no").
  const row = page.locator('#dlgIn tr', { has: page.locator('th', { hasText: /^Dispatcher$/ }) });
  await expect(row.locator('td')).toHaveText('not set');
  await page.click('#w_edit');
  await expect(page.locator('#f_dispatch')).toBeVisible();
  await expect(page.locator('#f_dispatch')).toBeEnabled();
  await expect(page.locator('#f_dispatch')).toHaveValue('');
  await expect(page.locator('#dlgIn')).not.toContainText('your own card');
  await page.selectOption('#f_dispatch', 'yes');
  await page.click('#f_save');
  await expect(page.locator('#dlg')).toBeHidden();
  // What went to the server: a real true, on Jordan's record, at the revision Matt opened.
  expect(dispatchSaves(calls).at(-1).body.record).toMatchObject({ id: 'C03', rev: 1, dispatch: true });
  await page.click('[data-open="C03"]');
  await expect(row.locator('td')).toHaveText('yes');
  // And he takes it back: "no" is sent as false (an answer), never dropped from the record.
  await page.click('#w_edit');
  await expect(page.locator('#f_dispatch')).toHaveValue('yes');
  await page.selectOption('#f_dispatch', 'no');
  await page.click('#f_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(dispatchSaves(calls).at(-1).body.record.dispatch).toBe(false);
  await page.click('[data-open="C03"]');
  await expect(row.locator('td')).toHaveText('no');
});

test('dispatcher mark: an edit that never touches the row sends the mark back as it came (yes stays yes, blank stays null)', async ({ page }) => {
  const w = world();
  w.crew = w.crew.map((c) => (c.id === 'C03' ? { ...c, dispatch: true } : c));
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w) });
  await toScreen(page, 'roster');
  // Jordan carries the mark: a phone-number fix must not cost him the board.
  await page.click('[data-open="C03"]');
  await page.click('#w_edit');
  await page.fill('#f_phone', '555-0142');
  await page.click('#f_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(dispatchSaves(calls).at(-1).body.record).toMatchObject({ id: 'C03', phone: '555-0142', dispatch: true });
  // Alex was never answered for: the same kind of edit sends null (not set), never false and never true.
  await page.click('[data-open="C01"]');
  await page.click('#w_edit');
  await page.fill('#f_phone', '555-0143');
  await page.click('#f_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(dispatchSaves(calls).at(-1).body.record).toMatchObject({ id: 'C01', phone: '555-0143', dispatch: null });
});

test("dispatcher mark: a dispatcher gets Matt's screens; on their own card the row is locked and goes back as it is", async ({ page }) => {
  const w = world();
  w.crew = w.crew.map((c) => (c.id === 'C03' ? { ...c, dispatch: true } : c));
  const calls = await open(page, { token: 'tok-jordan', snow: fakeSnow(w) });
  // Jordan is crew on the roster and an admin by the mark: the header says so and the tabs are Matt's.
  await expect(page.locator('#who')).toHaveText('Jordan Demo · admin');
  await expect(page.locator('#tabs [data-tab="board"]')).toBeVisible();
  await expect(page.locator('#tabs button')).toHaveCount(4); // Matt's four: Storm, Routes, Sites, Crew (bottom tabs, 11/25/26)
  // The Storm tab is Matt's too: with no storm open, Start storm is his to tap, and there is no crew Tonight tab.
  await page.click('#tabs [data-tab="storm"]');
  await expect(page.locator('[data-storm="start"]')).toBeVisible();
  await expect(page.locator('#tabs [data-tab="tonight"]')).toHaveCount(0);
  await toScreen(page, 'roster');
  // His own card: the row is there, locked, and says why.
  await page.click('[data-open="C03"]');
  await page.click('#w_edit');
  await expect(page.locator('#f_dispatch')).toBeDisabled();
  await expect(page.locator('#f_dispatch')).toHaveValue('yes');
  await expect(page.locator('#dlgIn')).toContainText('Dispatcher (your own card)');
  // The rest of his card is his to fix like anyone's, and the mark goes back exactly as it came.
  await page.fill('#f_phone', '555-0144');
  await page.click('#f_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(dispatchSaves(calls).at(-1).body.record).toMatchObject({ id: 'C03', phone: '555-0144', dispatch: true });
  // Someone else's card: the row is open to him, on and off, like it is to Matt.
  await page.click('[data-open="C01"]');
  await page.click('#w_edit');
  await expect(page.locator('#f_dispatch')).toBeEnabled();
  await expect(page.locator('#dlgIn')).not.toContainText('your own card');
  await page.selectOption('#f_dispatch', 'yes');
  await page.click('#f_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(dispatchSaves(calls).at(-1).body.record).toMatchObject({ id: 'C01', dispatch: true });
  // A brand-new worker is nobody's own card: open, and blank.
  await page.click('#addWorker');
  await expect(page.locator('#f_dispatch')).toBeEnabled();
  await expect(page.locator('#f_dispatch')).toHaveValue('');
});

test('dispatcher mark: a crew phone never draws the row, and Your card says who sees the private answers', async ({ page }) => {
  await open(page, { token: 'tok-jordan', snow: fakeSnow(world()) });
  await expect(page.locator('#who')).toHaveText('Jordan Demo');
  await expect(page.locator('#tabs [data-tab="roster"]')).toHaveCount(0);
  await expect(page.locator('#crewsw button')).toHaveCount(0); // no Crew tab switch either (bottom tabs, 11/25/26)
  await page.click('#yourCard');
  await expect(page.locator('#s_home_area')).toBeVisible();
  await expect(page.locator('#f_dispatch')).toHaveCount(0);
  await expect(page.locator('#dlgIn')).not.toContainText('Dispatcher');
  // The promise on the form, word for word, is the one that is now true.
  await expect(page.locator('#dlgIn')).toContainText('Only the dispatcher and Matt see where you live.');
  await expect(page.locator('#dlgIn')).toContainText('Only the dispatcher and Matt see your emergency contact.');
  await expect(page.locator('#dlgIn')).not.toContainText('Only Matt sees');
});

test('dispatcher mark, Spanish: Your card makes the same promise in Spanish and the English is gone', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('snow-lang', 'es'); } catch (e) { /* no storage */ } });
  await open(page, { token: 'tok-jordan', snow: fakeSnow(world()) });
  await page.click('#yourCard');
  await expect(page.locator('#s_home_area')).toBeVisible();
  await expect(page.locator('#dlgIn')).toContainText('Solo el despachador y Matt ven dónde vives.');
  await expect(page.locator('#dlgIn')).toContainText('Solo el despachador y Matt ven tu contacto de emergencia.');
  await expect(page.locator('#dlgIn')).not.toContainText('Only the dispatcher');
  await expect(page.locator('#dlgIn')).not.toContainText('Solo Matt ve');
});

// ---------- Storm watch: tonight's outlook (Matt, 11/9/26) ----------
// A card at the top of the Storm tab for Matt and the dispatcher. One tap asks the National Weather Service about
// every live site and shows, from now to the end of the night (the 9 AM cutover): the most snow anywhere and when it
// starts, the sites whose forecast reaches their callout depth, how many sites have no depth set, and how many have
// no forecast. Nothing is asked until the tap. The arithmetic is lib/callout.js outlook (test/callout.test.js works
// it on paper); these are the same two series:
//   SERIES A  3 PM-9 PM 15.24 mm | 9 PM-3 AM 25.4 | 3 AM-9 AM 43.18 | 9 AM-3 PM 99   -> 6 PM to 9 AM = 76.2 mm = 3 in, snowing now
//   SERIES B  6 PM-midnight 0    | midnight-6 AM 20.32 | 6 AM-noon 30.48             -> 6 PM to 9 AM = 35.56 mm = 1.4 in, from midnight
// The clock is 6 PM on 11/9/2026 on THIS machine's wall clock, and the periods are built from the same wall clock,
// so the test reads the same in any time zone.
const OUT_CLOCK = new Date(2026, 10, 9, 18, 0, 0);
const outAt = (day, hour) => new Date(2026, 10, day, hour, 0, 0).toISOString();
const six = (day, hour, mm) => ({ validTime: outAt(day, hour) + '/PT6H', value: mm });
const GRID_A = [six(9, 15, 15.24), six(9, 21, 25.4), six(10, 3, 43.18), six(10, 9, 99)];
const GRID_B = [six(9, 18, 0), six(10, 0, 20.32), six(10, 6, 30.48)];
const GRID_DRY = [six(9, 18, 0), six(10, 0, 0), six(10, 6, 0)];
const OUT_G1 = 'https://api.weather.gov/gridpoints/ZZZ/1,1', OUT_G2 = 'https://api.weather.gov/gridpoints/ZZZ/2,2';
// Map centres (lng, lat as the map saves them) and the rounded points that go to the NWS.
const OUT_PTS = { A: [[-149.5149, 61.3351], '61.34,-149.51'], B: [[-149.5212, 61.3489], '61.35,-149.52'], C: [[-149.8011, 61.1042], '61.1,-149.8'],
  C2: [[-149.8188, 61.1123], '61.11,-149.82'], D: [[-149.9, 61.2], '61.2,-149.9'], X: [[-149.7, 61.5], '61.5,-149.7'] };
// Seven sites, named so that neither the alphabet nor the ids give the order on the card:
//   S1 PAC            point A  -> grid 1 (A)   callout 2      3 in    reaches
//   S2 TUDOR-TRANSIT  point B  -> grid 1 (A)   callout 4      3 in    under its depth        (shares S1's grid)
//   S3 Fire 12        point C  -> grid 2 (B)   callout 1.4    1.4 in  reaches, AT its depth
//   S4 Blood Bank     point C2 -> grid 2 (B)   no callout     1.4 in  not set                (shares S3's grid)
//   S5 Hillside lot   point D  -> the NWS answers 404         callout 1     no forecast
//   S6 No map yet     no saved view, no outline: no point     no callout    no forecast AND not set
//   S7 Old site       archived, point X, callout 0.1: never looked at, never asked about
const outlookWorld = () => {
  const w = world();
  const view = (k) => ({ center: OUT_PTS[k][0], zoom: 18 });
  w.sites = [
    { id: 'S1', name: 'PAC', rev: 1, map: view('A'), callout_in: 2 },
    { id: 'S2', name: 'TUDOR-TRANSIT', rev: 1, map: view('B'), callout_in: 4 },
    { id: 'S3', name: 'Fire 12', rev: 1, map: view('C'), callout_in: 1.4 },
    { id: 'S4', name: 'Blood Bank', rev: 1, map: view('C2'), callout_in: null },
    { id: 'S5', name: 'Hillside lot', rev: 1, map: view('D'), callout_in: 1 },
    { id: 'S6', name: 'No map yet', rev: 1 },
    { id: 'S7', name: 'Old site', rev: 1, archived: true, map: view('X'), callout_in: 0.1 }];
  w.routes = [{ id: 'R1', name: 'N1', rev: 1, site_ids: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'] }];
  return w;
};
// The NWS for several points. grids: { url: values | 'fail' }; points: { 'lat,lon': grid url } (a point not listed
// answers 404). Returns every URL asked, in order. o.down: nothing answers at all.
async function nwsMany(page, o = {}) {
  const seen = [];
  const cors = { 'access-control-allow-origin': '*' };
  const points = o.points || { [OUT_PTS.A[1]]: OUT_G1, [OUT_PTS.B[1]]: OUT_G1, [OUT_PTS.C[1]]: OUT_G2, [OUT_PTS.C2[1]]: OUT_G2 };
  const grids = o.grids || { [OUT_G1]: GRID_A, [OUT_G2]: GRID_B };
  await page.route((u) => u.hostname === 'api.weather.gov', (route) => {
    const u = route.request().url();
    seen.push(u);
    if (o.down && o.down.on) return route.abort();
    const pt = /\/points\/(.+)$/.exec(u);
    if (pt && points[pt[1]]) return route.fulfill({ contentType: 'application/geo+json', headers: cors, body: JSON.stringify({ properties: { forecastHourly: points[pt[1]] + '/forecast/hourly', forecastGridData: points[pt[1]] } }) });
    if (grids[u] && grids[u] !== 'fail') return route.fulfill({ contentType: 'application/geo+json', headers: cors, body: JSON.stringify({ properties: { snowfallAmount: { uom: 'wmoUnit:mm', values: grids[u] } } }) });
    if (/\/forecast\/hourly$/.test(u)) return route.fulfill({ contentType: 'application/geo+json', headers: cors, body: JSON.stringify({ properties: { periods: [] } }) });
    return route.fulfill({ status: 404, headers: cors, body: '{}' });
  });
  return seen;
}
const openOutlook = async (page, w, o = {}) => {
  const calls = await open(page, { token: o.token || 'tok-matt', snow: fakeSnow(w), clockAt: OUT_CLOCK });
  await page.click('nav [data-tab="storm"]');
  return calls;
};
const gridAsks = (seen) => seen.filter((u) => /\/gridpoints\/ZZZ\/\d+,\d+$/.test(u));
const pointAsks = (seen) => seen.filter((u) => u.includes('/points/')).map((u) => u.split('/points/')[1]);

test('outlook: one tap shows the most snow by 9 AM, the sites that reach their callout depth, and what is not known', async ({ page }) => {
  const seen = await nwsMany(page);
  await openOutlook(page, outlookWorld());
  // Before the tap: the card and its button, no figures, and no grid has been asked for.
  await expect(page.locator('#outlook h2')).toHaveText("Tonight's outlook");
  await expect(page.locator('#outlookCheck')).toHaveText('Check outlook');
  await expect(page.locator('#outlookSum')).toHaveCount(0);
  await page.waitForTimeout(400);
  expect(gridAsks(seen)).toEqual([]);
  await page.click('#outlookCheck');
  // 3 in at PAC is the most anywhere, and series A is already under snow at 6 PM.
  await expect(page.locator('#outlookSum')).toHaveText('Up to 3" by 9 AM · snow now');
  await expect(page.locator('#outlookAt')).toHaveText(/^as of 6:0[0-9] PM$/);   // the clock runs on from 6:00 while the page loads
  // Reaches: PAC (3 against 2) and Fire 12 (1.4 against 1.4: AT the depth counts), deepest first. TUDOR-TRANSIT has
  // 3 in against a 4 in depth and is not listed; Blood Bank has no depth and is not listed.
  await expect(page.locator('#outlookReach li')).toHaveText(['PAC · ~3" · callout 2"', 'Fire 12 · ~1.4" · callout 1.4"']);
  await expect(page.locator('#outlook h3')).toHaveText('Would reach callout depth (2)');
  await expect(page.locator('#outlookNone')).toHaveCount(0);
  // Blood Bank and No map yet have no depth; Hillside lot (404) and No map yet (no point) have no forecast.
  await expect(page.locator('#outlookUnset')).toBeVisible();
  await expect(page.locator('#outlookUnset')).toHaveText('2 sites have no callout depth set.');
  await expect(page.locator('#outlookMissing')).toBeVisible();
  await expect(page.locator('#outlookMissing')).toHaveText('No forecast for 2 sites.');
  await expect(page.locator('#outlookCheck')).toHaveText('Check again');
  // The archived site is nowhere on the card, and its point was never asked about.
  await expect(page.locator('#outlook')).not.toContainText('Old site');
  expect(pointAsks(seen)).not.toContain(OUT_PTS.X[1]);
  // Five live sites have a point: each looked up for its grid (PAC's was also asked once by the hint, before the
  // tap), and the two grids downloaded ONCE each though two sites sit in each.
  const asked = pointAsks(seen);
  for (const k of ['B', 'C', 'C2', 'D']) expect(asked.filter((p) => p === OUT_PTS[k][1]), k).toHaveLength(1);
  expect(gridAsks(seen).sort()).toEqual([OUT_G1, OUT_G2]);
});

test('outlook: snow that reaches no callout depth says so; a dry night says no snow and lists nothing', async ({ page }) => {
  // Every depth is above the forecast: PAC and TUDOR-TRANSIT get 3 in against 4.
  const w = outlookWorld();
  w.sites = w.sites.filter((s) => ['S1', 'S2'].includes(s.id)).map((s) => ({ ...s, callout_in: 4 }));
  w.routes = [{ id: 'R1', name: 'N1', rev: 1, site_ids: ['S1', 'S2'] }];
  const grids = { [OUT_G1]: GRID_A };
  await nwsMany(page, { grids });
  await openOutlook(page, w);
  await page.click('#outlookCheck');
  await expect(page.locator('#outlookSum')).toHaveText('Up to 3" by 9 AM · snow now');
  await expect(page.locator('#outlookNone')).toBeVisible();
  await expect(page.locator('#outlookNone')).toHaveText('No site reaches its callout depth.');
  await expect(page.locator('#outlookReach')).toHaveCount(0);
  // Every site has a depth and a forecast: neither note is drawn.
  await expect(page.locator('#outlookUnset')).toHaveCount(0);
  await expect(page.locator('#outlookMissing')).toHaveCount(0);
  // The forecast turns dry; Check again asks again and the card follows.
  grids[OUT_G1] = GRID_DRY;
  await page.click('#outlookCheck');
  await expect(page.locator('#outlookSum')).toHaveText('No snow expected by 9 AM.');
  await expect(page.locator('#outlookNone')).toHaveCount(0);
  await expect(page.locator('#outlookReach')).toHaveCount(0);
});

test('outlook: snow later in the night says when it starts; one site not set and one without a forecast read in the singular', async ({ page }) => {
  // Fire 12 and Blood Bank only (series B: 1.4 in, from midnight), plus Hillside lot (no forecast).
  const w = outlookWorld();
  w.sites = w.sites.filter((s) => ['S3', 'S4', 'S5'].includes(s.id));
  w.routes = [{ id: 'R1', name: 'N1', rev: 1, site_ids: ['S3', 'S4', 'S5'] }];
  await nwsMany(page);
  await openOutlook(page, w);
  await page.click('#outlookCheck');
  await expect(page.locator('#outlookSum')).toHaveText('Up to 1.4" by 9 AM · snow from 12:00 AM');
  await expect(page.locator('#outlookReach li')).toHaveText(['Fire 12 · ~1.4" · callout 1.4"']);
  await expect(page.locator('#outlook h3')).toHaveText('Would reach callout depth (1)');
  await expect(page.locator('#outlookUnset')).toHaveText('1 site has no callout depth set.');
  await expect(page.locator('#outlookMissing')).toHaveText('No forecast for 1 site.');
});

test('outlook: the weather service down says the forecast could not be fetched, never "no snow"; Check again asks again', async ({ page }) => {
  const down = { on: true };
  const seen = await nwsMany(page, { down });
  await openOutlook(page, outlookWorld());
  await page.click('#outlookCheck');
  await expect(page.locator('#outlookSum')).toHaveText('The forecast could not be fetched. Try again.');
  await expect(page.locator('#outlookSum')).not.toContainText('No snow');
  await expect(page.locator('#outlookReach')).toHaveCount(0);
  await expect(page.locator('#outlookNone')).toHaveCount(0);
  await expect(page.locator('#outlookCheck')).toHaveText('Check again');
  // The service comes back: the same button gets the real answer.
  down.on = false;
  const before = pointAsks(seen).length;
  await page.click('#outlookCheck');
  await expect(page.locator('#outlookSum')).toHaveText('Up to 3" by 9 AM · snow now');
  expect(pointAsks(seen).length).toBeGreaterThan(before);
});

test('outlook: while it is checking the button is off, and a second tap asks nothing more', async ({ page }) => {
  const seen = await nwsMany(page);
  // Hold every grid download so the check stays in flight.
  let release;
  const held = new Promise((r) => { release = r; });
  await page.route((u) => /\/gridpoints\/ZZZ\/\d+,\d+$/.test(u.href), async (route) => { await held; await route.fallback(); });
  await openOutlook(page, outlookWorld());
  await page.click('#outlookCheck');
  await expect(page.locator('#outlookCheck')).toBeDisabled();
  await expect(page.locator('#outlookCheck')).toHaveText('Checking…');
  await page.locator('#outlookCheck').click({ force: true });
  await page.waitForTimeout(300);
  release();
  await expect(page.locator('#outlookSum')).toHaveText('Up to 3" by 9 AM · snow now');
  await expect(page.locator('#outlookCheck')).toBeEnabled();
  // One check's worth: point B looked up once, each grid once.
  expect(pointAsks(seen).filter((p) => p === OUT_PTS.B[1])).toHaveLength(1);
  expect(gridAsks(seen).sort()).toEqual([OUT_G1, OUT_G2]);
});

test('outlook: a dispatcher has the card and its figures', async ({ page }) => {
  // The dispatcher: Jordan, crew on the roster, an admin by the mark.
  const seenD = await nwsMany(page);
  const wd = outlookWorld();
  wd.crew = wd.crew.map((c) => (c.id === 'C03' ? { ...c, dispatch: true } : c));
  await openOutlook(page, wd, { token: 'tok-jordan' });
  await expect(page.locator('#who')).toHaveText('Jordan Demo · admin');
  await expect(page.locator('#outlook')).toBeVisible();
  await page.click('#outlookCheck');
  await expect(page.locator('#outlookSum')).toHaveText('Up to 3" by 9 AM · snow now');
  expect(gridAsks(seenD).length).toBe(2);
});

test('outlook: a crew phone never sees the card', async ({ page }) => {
  const seen = await nwsMany(page);
  await openOutlook(page, outlookWorld(), { token: 'tok-jordan' });
  await expect(page.locator('#stormhead')).toBeVisible();
  await expect(page.locator('#outlook')).toHaveCount(0);
  await expect(page.locator('#outlookCheck')).toHaveCount(0);
  await page.waitForTimeout(400);
  expect(gridAsks(seen)).toEqual([]);
});

test('outlook: a Board lead has no live view and no outlook card', async ({ page }) => {
  // Alex leads N1 on the post (stormWorld): the crew's view since 11/27/26; the live view and the outlook are the dispatcher's.
  await nwsMany(page);
  await openStorm(page, stormWorld(), { token: 'tok-alex' });
  await expect(page.locator('[data-shiftsite="S1"]')).toBeVisible();   // the tab drew his own route
  await expect(page.locator('[data-openroute]')).toHaveCount(0);
  await expect(page.locator('#outlook')).toHaveCount(0);
});

test('outlook: with a route opened from the live view the card steps aside, and comes back with the live view', async ({ page }) => {
  await nwsMany(page);
  await openOutlook(page, outlookWorld());
  await expect(page.locator('#outlook')).toBeVisible();
  await openRoute(page, 'R1');
  await expect(page.locator('#outlook')).toHaveCount(0);
  await page.click('#liveBack');
  await expect(page.locator('#outlook')).toBeVisible();
});

test('outlook: signing out forgets the outlook; the next sign-in starts with the button, not the last answer', async ({ page }) => {
  await nwsMany(page);
  await openOutlook(page, outlookWorld());
  await page.click('#outlookCheck');
  await expect(page.locator('#outlookSum')).toHaveText('Up to 3" by 9 AM · snow now');
  expect(await page.evaluate(() => SnowShiftUI.state().outlookAt > 0)).toBe(true);
  await page.evaluate(() => SnowShiftUI.reset({}));
  expect(await page.evaluate(() => SnowShiftUI.state().outlookAt)).toBe(0);
});

// ---------------- Print route lists (Matt, 11/10/26): the plan on paper, one page per live route ----------------
// rlWorld, by hand: NO storm at all. Routes given N10 (R1, site S2), N2 (R2, site S1), N1 (R3, archived).
// The Routes tab lists live routes by name, numbers as numbers: N2 then N10. So two pages, N2 first.
//   N2: Alex Test is placed as lead (a move), PAC (S1): materials "NO SALT: fresh concrete", walks by name:
//       "Heated walk" (heated) then "Main entry" -> two boxes.
//   N10: nobody placed -> blanks; "Lead Yard" (S2; "Lead" is a word the Spanish pass would change, so a site name
//   that slipped out of data-no-es would show) has no zones -> "No walks drawn yet.".
const rlWorld = () => {
  const w = world();
  w.sites = [{ id: 'S1', name: 'PAC', address: '3 Test Way', materials_needed: 'NO SALT: fresh concrete', rev: 1 }, { id: 'S2', name: 'Lead Yard', rev: 1 }];
  w.routes = [{ id: 'R1', name: 'N10', rev: 1, site_ids: ['S2'] }, { id: 'R2', name: 'N2', rev: 1, site_ids: ['S1'] }, { id: 'R3', name: 'N1', rev: 1, site_ids: ['S1'], archived: true }];
  w.zones = [{ id: 'Z1', site_id: 'S1', type: 'sidewalk', name: 'Main entry', rev: 1 }, { id: 'Z2', site_id: 'S1', type: 'heated', name: 'Heated walk', rev: 1 }];
  w.moves = [{ id: 'M1', at: '2026-10-01T17:00:00.000-08:00', worker: 'C01', to_route: 'R2', role: 'lead' }];
  w.storms = [];
  return w;
};

test('route lists: an admin with no storm sees Print route lists and no Print sheets; it opens one page per live route', async ({ page }) => {
  await stubPrint(page);
  await openStorm(page, rlWorld(), { token: 'tok-matt' });
  await expect(page.locator('#printRouteLists')).toBeVisible();
  await expect(page.locator('#printRouteLists')).toHaveText('Print route lists');
  await expect(page.locator('#printSheets')).toHaveCount(0);
  await page.click('#printRouteLists');
  await expect(page.locator('#printview')).toBeVisible();
  await expect(page.locator('#printbar')).toContainText('2 route lists');
  const pages = page.locator('#printsheets .rl-page');
  await expect(pages).toHaveCount(2);
  await expect(pages.nth(0).locator('h1')).toHaveText('N2');
  await expect(pages.nth(1).locator('h1')).toHaveText('N10');
  await expect(pages.nth(0)).toContainText('Lead: Alex Test');
  await expect(pages.nth(1)).toContainText('Lead: ____________________');
  await expect(pages.nth(1)).toContainText('No walks drawn yet.');
  await expect(pages.nth(0).locator('.rl-box')).toHaveCount(2);
  expect(await page.locator('#printsheets h1').allInnerTexts()).toEqual(['N2', 'N10']); // exactly the two live routes: the archived N1 is not there
  // A break after every page but the last.
  expect(await pages.nth(0).evaluate((e) => getComputedStyle(e).breakAfter)).toBe('page');
  expect(await pages.nth(1).evaluate((e) => getComputedStyle(e).breakAfter)).toBe('auto');
  // The phone's print is asked for once on open, and again from Print.
  await expect.poll(() => page.evaluate(() => window.__printed)).toBe(1);
  await page.click('#printNow');
  await expect.poll(() => page.evaluate(() => window.__printed)).toBe(2);
  // The list's own style does not leak into the app.
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('header h1')).fontFamily)).not.toMatch(/Arial/);
});

test('route lists: one route reads "1 route list"; no live route reads "No routes yet." and the phone is not asked to print', async ({ page, browser }) => {
  const w = rlWorld();
  w.routes = [w.routes[1]];
  await stubPrint(page);
  await openStorm(page, w, { token: 'tok-matt' });
  await page.click('#printRouteLists');
  await expect(page.locator('#printbar')).toContainText('1 route list');
  await expect(page.locator('#printbar')).not.toContainText('route lists');
  await expect.poll(() => page.evaluate(() => window.__printed)).toBe(1);
  // Now none live.
  const w2 = rlWorld();
  w2.routes = [w2.routes[2]];
  const c = await browser.newContext({ timezoneId: 'America/Anchorage', viewport: { width: 390, height: 844 } }); // as playwright.config.js
  try {
    const p2 = await c.newPage();
    await stubPrint(p2);
    await openStorm(p2, w2, { token: 'tok-matt' });
    await p2.click('#printRouteLists');
    await expect(p2.locator('#printview')).toBeVisible();
    await expect(p2.locator('#printsheets')).toHaveText('No routes yet.');
    await expect(p2.locator('#printbar')).toContainText('0 route lists');
    await p2.waitForTimeout(300);
    expect(await p2.evaluate(() => window.__printed)).toBe(0);
  } finally { await c.close(); }
});

test('route lists: a crew member and a lead never see the button; an admin does in the same world', async ({ page, browser }) => {
  // The storm world of the Sheets-are-Matt's-alone test, storm closed: Alex (lead) draws his own route and the dispatcher
  // line there, so the button's absence on his phone is the admin gate and not a tab that never got as far.
  const w = stormWorld();
  w.storms = [START_ROW, { id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: at('08:00'), by_name: 'Matthew' }];
  await openStorm(page, w, { token: 'tok-jordan' });
  await expect(page.locator('#stormhead')).toBeVisible(); // the tab drew
  await expect(page.locator('#printRouteLists')).toHaveCount(0);
  const ctxOpts = { timezoneId: 'America/Anchorage', viewport: { width: 390, height: 844 } }; // as playwright.config.js
  for (const [token, want] of [['tok-alex', 0], ['tok-matt', 1]]) {
    const c = await browser.newContext(ctxOpts);
    try {
      const p = await c.newPage();
      await openStorm(p, w, { token });
      await expect(p.locator('#stormhead')).toBeVisible();
      if (token === 'tok-alex') await expect(p.locator('#stormwho')).toBeVisible(); // the lead's tab drew, so the button's absence is the gate and not a tab that never reached it
      if (want) await expect(p.locator('#printRouteLists')).toBeVisible(); else await expect(p.locator('#printRouteLists')).toHaveCount(0);
    } finally { await c.close(); }
  }
});

test('route lists: the NO SALT line is on its site page, bold; a heated walk says check only', async ({ page }) => {
  await stubPrint(page);
  await openStorm(page, rlWorld(), { token: 'tok-matt' });
  await page.click('#printRouteLists');
  const n2 = page.locator('#printsheets .rl-page').nth(0);
  await expect(n2.locator('.rl-materials')).toBeVisible();
  await expect(n2.locator('.rl-materials')).toContainText('NO SALT: fresh concrete');
  expect(await n2.locator('.rl-materials b[data-no-es]').evaluate((e) => Number(getComputedStyle(e).fontWeight))).toBeGreaterThanOrEqual(700);
  // One line per site (11/14/26): the heated walk is named on its site's "Heated, check only:" line; a plain walk is not listed.
  await expect(n2.locator('.rl-heated')).toHaveText('Heated, check only: Heated walk');
  await expect(n2).not.toContainText('Main entry');
  await expect(n2).toContainText('3 Test Way');
  await expect(page.locator('#printsheets .rl-page').nth(1)).not.toContainText('NO SALT');
});

// One page per route, proved on paper (Matt, 11/14/26: Print route lists came to 32 pages, "a page per route"). The view is
// printed to a PDF with the app's OWN page rule (preferCSSPageSize: Letter LANDSCAPE, half-inch margins, since the route sheet
// columns of 11/19/26), and the PDF's pages are counted. N2 is 12 sites, the size of the biggest live routes (Loussac, Midtown +
// South has 11), every site with an address, materials and a two-sentence note, one heated walk and one priority walk; site 5 is
// Tudor Transit-sized (61 walks, 12 of them heated, the last 3 striped) and sites 3, 6, 9, 12 carry curbs (crew_curbs on); every
// site has a Bobcat and a Snowrator unit number (the Equipment cell's longest line). N10 is one small site.
// Matt 11/19/26, after the new columns: "Two pages is fine": a landscape page holds about 7 such sites (the 3-line Equipment cell
// sets the floor of a row), so N2's twelve rows take TWO pages and never more, and N10 starts its own: 2 + 1 = 3 pages.
const bigRouteWorld = () => {
  const w = rlWorld();
  const sites = [], zones = [];
  for (let i = 1; i <= 12; i++) {
    const id = 'B' + i, n = i === 5 ? 61 : 6, heated = i === 5 ? 12 : 1;
    sites.push({ id, name: 'Big Route Site ' + i + ' Medical Center', address: (1000 + i) + ' East Tudor Road, Anchorage', rev: 1,
      materials_needed: '2 bags ice melt, 1 bucket sand', notes: 'Gate code on the east side. Call the night desk before the loading dock.', crew_curbs: i % 3 === 0 });
    for (let k = 1; k <= n; k++) {
      zones.push({ id: id + 'z' + k, site_id: id, type: k <= heated ? 'heated' : 'sidewalk', name: 'Walk ' + k + ' north entrance', rev: 1,
        priority: k === n, new_concrete: i === 5 && k > n - 3 });
    }
    if (i % 3 === 0) zones.push({ id: id + 'c', site_id: id, type: 'hand', name: 'Curb along the lot', area_sqft: 2400, rev: 1 });
  }
  w.sites = sites.concat([{ id: 'S2', name: 'Lead Yard', rev: 1 }]);
  w.zones = zones;
  w.routes = [{ id: 'R1', name: 'N10', rev: 1, site_ids: ['S2'] }, { id: 'R2', name: 'N2', rev: 1, site_ids: sites.map((s) => s.id) }];
  w.sites.forEach((s, i) => { if (i < 12) s.units = { bobcat: 'BT13', snowrator: 'Snowrator 2' }; });
  return w;
};
// The printed PDF: its page count and every page's size in points ([width, height]).
const routeListsPdf = async (page) => {
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
  const pages = (pdf.match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
  const boxes = [...pdf.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)].map((m) => [Math.round(+m[1]), Math.round(+m[2])]);
  return { pages, boxes };
};
// Matt 11/28/26, shown the squeezed English page and asked what Spanish should do: "2 pages in Spanish is fine (Recommended)" =
// ship as it is: English 12 sites on one page, Spanish spills onto a second page, nothing smaller or narrower; bigger routes print one
// page more than before in both languages (the site column is narrower).
test('route lists: the bigger 12-site route prints on THREE landscape letter pages (4 with the next route), never more; the next route starts its own page', async ({ page }) => {
  const w = bigRouteWorld();
  await stubPrint(page);
  await openStorm(page, w, { token: 'tok-matt' });
  await page.click('#printRouteLists');
  const lists = page.locator('#printsheets .rl-page');
  await expect(lists).toHaveCount(2);
  await expect(lists.nth(0).locator('.rl-site')).toHaveCount(12);
  await expect(lists.nth(0).locator('.rl-curbs')).toHaveCount(4);
  await expect(lists.nth(0).locator('.rl-heated')).toHaveCount(12);
  const { pages, boxes } = await routeListsPdf(page);
  expect(pages).toBe(4);   // was 3 before the Bobcat / Snowrator columns (Matt's ruling above)
  // Letter landscape in points: 11 in x 72 = 792 wide, 8.5 in x 72 = 612 tall.
  expect(boxes.length).toBeGreaterThan(0);
  for (const b of boxes) expect(b).toEqual([792, 612]);
});

// End-of-night sheet (Matt, 11/25/26): Print sheets prints each route as ONE TABLE, a row per site, and a 12-site route must take
// at most TWO Letter portrait pages (the spec: more pages win over less content). The heavy route is bigRouteWorld's N2: site B5 has
// 61 walks, and here also two Clean again passes, a helper's Arrived and a Problem with a two-sentence note; every site has a full
// Site card (depth 3, Shoveled yes, 2 bags, 1 bucket, a Bobcat line of 45 minutes).
// On paper: 12 sites -> 12 tr.site; the table header repeats (thead), a row never splits (break-inside: avoid), the page is
// @page letter portrait = 612 x 792 points. The spec's limit is 2 pages (the measured count is in the comment at the assertion).
test("print sheets: a 12-site route's table prints on at most 2 Letter portrait pages", async ({ page }) => {
  const w = bigRouteWorld();
  const ids = w.routes.find((r) => r.id === 'R2').site_ids;
  w.storms = [START_ROW];
  w.posts = [{ id: 'P1', rev: 1, shift: 'night-2026-10-02', posted_at: '2026-10-02T00:12:00.000Z',
    routes: [{ id: 'R2', name: 'N2', sites: ids.map((id) => ({ id, name: 'Big Route Site ' + id.slice(1) + ' Medical Center' })), lead: 'C01', members: ['C03'] }],
    people: { C01: { name: 'Alex Test', phone: '555-0101', shifts: { night: 3, day: 1 } }, C03: { name: 'Jordan Demo', phone: '555-0103', shifts: { night: 2, day: 0 } } } }];
  let n = 0;
  w.log = [];
  // Every site but B5: its 6 walks (id + 'z1'..'z6') Cleared by Alex, so each reads "Walks: 6 of 6 done" (the night's work as it would stand).
  ids.filter((id) => id !== 'B5').forEach((id, i) => { for (let k = 1; k <= 6; k++) w.log.push(logRow(++n, id, id + 'z' + k, 'cleared', 'Alex Test', { at: at('06:' + String(10 + i).padStart(2, '0')) })); });
  // B5 (61 walks, B5z1..B5z61): the night's work, as it would stand. Pass 1: a helper's Arrived, all 61 walks Cleared; Clean again; pass 2:
  // all 61 Cleared again; Clean again; pass 3: 60 Cleared and the Problem walk B5z4 with a two-sentence note (a Problem is not done).
  w.log.push(logRow(++n, 'B5', '*', 'arrived', 'Jordan Demo', { by_key: 'C03', off_route: true, at: at('06:40') }));
  for (let k = 1; k <= 61; k++) w.log.push(logRow(++n, 'B5', 'B5z' + k, 'cleared', 'Alex Test', { at: at('06:41') }));
  w.log.push(logRow(++n, 'B5', '*', 'again', 'Matthew', { by_key: 'admin', at: at('06:45') }));
  for (let k = 1; k <= 61; k++) w.log.push(logRow(++n, 'B5', 'B5z' + k, 'cleared', 'Alex Test', { at: at('06:46') }));
  w.log.push(logRow(++n, 'B5', '*', 'again', 'Matthew', { by_key: 'admin', at: at('06:55') }));
  for (let k = 1; k <= 61; k++) {
    if (k === 4) w.log.push(logRow(++n, 'B5', 'B5z4', 'problem', 'Alex Test', { note: 'Black ice under the awning by the north door. Salt was out and the crew will come back at first light.', at: at('07:00') }));
    else w.log.push(logRow(++n, 'B5', 'B5z' + k, 'cleared', 'Alex Test', { at: at('06:56') }));
  }
  w.visits = ids.map((id, i) => visitRow(i + 1, id, 'C01', 'Alex Test', { depth_in: 3, shoveled: true, ice_melt_bags: 2, sand_buckets: 1,
    machines: [{ type: 'bobcat', unit: 'BT13', attachment: 'bucket', operator_key: 'C01', operator_name: 'Alex Test', minutes: 45 }] }));
  await stubPrint(page);
  await openStorm(page, w, { token: 'tok-matt' });
  await page.click('#printSheets');
  const sheets = page.locator('#printsheets .sheet');
  await expect(sheets.first().locator('h1')).toContainText('Route N2');
  // Only the route's table is measured: every other .sheet (handoff, crew times) is taken out of the view.
  await page.evaluate(() => { const all = [...document.querySelectorAll('#printsheets .sheet')]; all.slice(1).forEach((e) => e.remove()); });
  await expect(page.locator('#printsheets .sheet')).toHaveCount(1);
  await expect(page.locator('#printsheets table.rs th')).toHaveText(['#', 'Done', 'Site and notes', 'In', 'Out', 'Snow (in)', 'Shoveled', 'Ice melt (bags)', 'Sand (buckets)', 'Equipment (min)']);
  await expect(page.locator('#printsheets tr.site')).toHaveCount(12);
  // Every card gave depth 3 (3"), Shoveled Y, bags 2 then (100 lb), buckets 1 then (75 lb), and "Bobcat BT13 Bucket: Alex Test 45".
  const row = page.locator('#printsheets tr.site').nth(4);
  await expect(row.locator('td.num').nth(0)).toHaveText('3"');
  await expect(row.locator('td.yn')).toHaveText('Y');
  await expect(row.locator('td.num').nth(1)).toContainText('2');
  await expect(row.locator('td.num').nth(1)).toContainText('(100 lb)');
  await expect(row.locator('td.num').nth(2)).toContainText('(75 lb)');
  await expect(row.locator('td.eq')).toContainText('Alex Test 45');
  await expect(row.locator('td.sitecell')).toContainText('Helped by:');
  await expect(row.locator('td.sitecell')).toContainText('Black ice under the awning');
  // Headings wrap only at spaces: in print layout (Letter, 0.5 in margins = 720 px wide) every word of every th fits its cell's content
  // width, so none is split mid-word (with the old 4 % Done and 6 % Shoveled, "Done" and "Shoveled" did not fit).
  await page.setViewportSize({ width: 720, height: 900 });
  await page.emulateMedia({ media: 'print' });
  const split = await page.evaluate(() => [...document.querySelectorAll('#printsheets table.rs th')].flatMap((th) => {
    const cs = getComputedStyle(th), avail = th.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const out = [], w = document.createTreeWalker(th, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) for (const m of n.data.matchAll(/\S+/g)) {
      const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
      if (r.getBoundingClientRect().width > avail + 0.5) out.push(m[0] + ' ' + Math.round(r.getBoundingClientRect().width) + ' > ' + Math.round(avail));
    }
    return out;
  }));
  expect(split).toEqual([]);
  const { pages, boxes } = await routeListsPdf(page);
  // MEASURED 11/25/26: 2 pages. Before the column widths moved onto the headings (classes, since the app's own bare th rule beat a
  // colgroup) the ten columns printed equal and the same route took 6 pages. The spec's limit is 2; content is not shrunk to pass.
  expect(pages).toBeLessThanOrEqual(2);
  expect(boxes.length).toBe(pages);
  for (const b of boxes) expect(b).toEqual([612, 792]);   // Letter portrait in points
});

// Room to circle and write (Matt 11/28/26: Bobcat and Snowrator columns): on paper the table is 11 in - 1 in of margins = 10 in = 960
// CSS px wide. At that width, in print media, every Bobcat and Snowrator cell has a blank under Operator: at least 1.4 in (134 px)
// long, and no word to circle breaks across two lines.
test('route lists: the Bobcat and Snowrator cells have a blank 1.4 in long and no circle word splits', async ({ page }) => {
  await stubPrint(page);
  await page.setViewportSize({ width: 960, height: 700 });
  await openStorm(page, bigRouteWorld(), { token: 'tok-matt' });
  await page.click('#printRouteLists');
  await expect(page.locator('#printsheets .rl-page').nth(0).locator('.rl-site')).toHaveCount(12);
  await page.emulateMedia({ media: 'print' });
  const cells = await page.locator('#printsheets .rl-page').nth(0).locator('tr.rl-site td.rl-equip').evaluateAll((tds) => tds.map((td) => {
    const snow = td.classList.contains('rl-snowrator');
    // Snowrator: the ruled blank under Operator:. Bobcat (skid steer lines, 11/28/26): the Operator: blank fills the line (about 1 in = 90 px
    // or more) and the Min: blank is 0.4 in (38 px or more).
    const blank = td.querySelector(snow ? '.rl-line' : '.rl-fill'), min = td.querySelector('.rl-short');
    // A word to circle never breaks across two lines (one line box = one client rect for an inline span).
    const split = [...td.querySelectorAll('.rl-pick')].filter((s) => s.getClientRects().length > 1).map((s) => s.textContent);
    return { cls: td.className, blank: blank ? blank.getBoundingClientRect().width : 0, min: min ? min.getBoundingClientRect().width : 999, split };
  }));
  expect(cells.length).toBe(24);   // 12 sites x (Bobcat, Snowrator)
  expect(cells.filter((c) => c.cls.includes('rl-bobcat')).length).toBe(12);
  for (const c of cells) {
    expect(c.blank).toBeGreaterThanOrEqual(c.cls.includes('rl-snowrator') ? 134 : 85);
    expect(c.min).toBeGreaterThanOrEqual(38);
    expect(c.split).toEqual([]);
  }
});

// Route list polish (found measuring the fit, 11/26/26): app.css gives the body padding-bottom 140px so the last card clears the
// bottom tabs. While printing that is blank paper: on paper the page area is 10 in x 7.5 in = 960 x 720 CSS px, the typical
// 12-site route in Spanish is about 640 px of sheet, and 640 + 140 = 780 > 720 pushed a BLANK second sheet out of the printer
// (10 such sites: about 550 + 140 = 690, one page). While printing the body adds nothing above, below or around the sheets; on
// screen the room for the tabs stays.
test('route lists: the room the app keeps for its bottom tabs never prints (no blank sheet after a full page)', async ({ page }) => {
  await stubPrint(page);
  await openStorm(page, rlWorld(), { token: 'tok-matt' });
  await page.click('#printRouteLists');
  const box = () => page.evaluate(() => { const cs = getComputedStyle(document.body); return [cs.paddingTop, cs.paddingBottom, cs.marginTop, cs.marginBottom]; });
  expect(await box()).toEqual(['0px', '140px', '0px', '0px']);   // on screen: the tabs' room, as app.css has it
  await page.emulateMedia({ media: 'print' });
  expect(await box()).toEqual(['0px', '0px', '0px', '0px']);
  await page.emulateMedia({ media: 'screen' });
});

// The landscape rule belongs to the route lists only: the print view swaps #printstyle's text on every open, and the rule must
// reach the page unscoped (scopeCss leaves an @-rule alone only at the very start of the css).
test('route lists: landscape stays with route lists (Print sheets after it is not landscape)', async ({ page }) => {
  const w = liveWorld();
  w.posts = [postOf()];
  await stubPrint(page);
  await openStorm(page, w, { token: 'tok-matt' });
  await page.click('#printRouteLists');
  await expect(page.locator('#printview')).toBeVisible();
  const rl = await page.locator('#printstyle').textContent();
  expect(rl).toContain('size: letter landscape');
  expect(rl).not.toContain('#printsheets @page');
  await page.click('#printBack');
  await expect(page.locator('#printview')).toBeHidden();
  await page.click('#printSheets');
  await expect(page.locator('#printsheets .sheet').first()).toBeVisible();
  expect(await page.locator('#printstyle').textContent()).not.toContain('landscape');
});

test('route lists: Back and the phone Back both close the view and take their step with them', async ({ page }) => {
  await stubPrint(page);
  await openStorm(page, rlWorld(), { token: 'tok-matt' });
  await page.click('#printRouteLists');
  await expect(page.locator('#printview')).toBeVisible();
  await expect.poll(() => backSteps(page)).toEqual(['print']);
  await page.goBack(); // the phone's Back
  await expect(page.locator('#printview')).toBeHidden();
  await expect(page.locator('#printRouteLists')).toBeVisible(); // still in the app
  expect(page.url()).toContain('index.html');
  expect(await backSteps(page)).toEqual([]);
  await page.click('#printRouteLists');
  await expect(page.locator('#printview')).toBeVisible();
  await page.click('#printBack');
  await expect(page.locator('#printview')).toBeHidden();
  await expect.poll(() => backSteps(page)).toEqual([]);
  await page.click('#printRouteLists');
  await expect(page.locator('#printview')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#printview')).toBeHidden();
  expect(page.url()).toContain('index.html');
});

test('route lists: in Spanish the labels are Spanish and the site name is not', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await stubPrint(page);
  // What the paper would say: the pages' text at the very moment the phone's print is asked for, before any later pass.
  await page.addInitScript(() => { const real = window.print; window.print = () => { window.__textAtPrint = document.getElementById('printsheets').innerText; real(); }; });
  // Route list polish (11/26/26): a Spanish print waits for its typed lines and names and prints itself only when none of them
  // will print in English (the fake refuses every line by default). Here the fake answers each line unchanged, so the typed
  // lines read as typed and every name prints once: the labels are this test's whole subject.
  const w = rlWorld();
  w.translate = (b) => ({ done: Object.fromEntries(b.texts.map((t) => [t, t])), later: [], refused: [] });
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('#printRouteLists')).toHaveText('Imprimir listas de rutas');
  await page.click('#printRouteLists');
  await page.clock.runFor(600);
  await expect.poll(() => page.evaluate(() => window.__textAtPrint || '')).toContain('Fecha:');
  expect(await page.evaluate(() => window.__textAtPrint)).not.toContain('Date:');
  await expect(page.locator('#printbar')).toContainText('2 listas de rutas');
  const n2 = page.locator('#printsheets .rl-page').nth(0), n10 = page.locator('#printsheets .rl-page').nth(1);
  await expect(n2.locator('.rl-date')).toContainText('Fecha:');
  await expect(n2).toContainText('Líder: Alex Test');
  await expect(n2).toContainText('Materiales: NO SALT: fresh concrete');
  await expect(n2.locator('.rl-heated')).toHaveText('Con calefacción, solo revisar: Heated walk');
  // One line per site (11/14/26): the columns head the table once.
  const head = n2.locator('.rl-table thead');
  // Route sheet columns (11/19/26): Shoveled, Ice melt (bags), Sand (buckets), Equipment; Treated and Materials used are gone.
  for (const es of ['Listo', 'Paleado', 'Entrada:', 'Salida:', 'Derretidor de hielo (bolsas)', 'Arena (cubetas)', 'Nieve (pulg)', 'Bobcat', 'Snowrator']) await expect(head).toContainText(es);
  await expect(head).not.toContainText('Tratado');
  await expect(head).not.toContainText('Materiales usados');
  // The Equipment cell: its words in Spanish, the brand names as typed. The machines spec (11/24/26) circles only Snowblower and
  // Bucket on a Bobcat: Plow (Arado), Box (Caja) and Sweepster are off the paper.
  const bobcat = n2.locator('td.rl-bobcat').first(), snowrator = n2.locator('td.rl-snowrator').first();
  for (const es of ['Operador:', 'Minutos:']) await expect(bobcat).toContainText(es);
  for (const es of ['Soplador de empuje', 'Operador:']) await expect(snowrator).toContainText(es);
  for (const gone of ['Arado', 'Caja', 'Sweepster']) await expect(bobcat).not.toContainText(gone);
  await expect(n10).toContainText('Cuadrilla:');
  await expect(n10).toContainText('Todavía no hay recorridos dibujados.');
  // The English is gone from the labels; the data stays as typed.
  const body = await page.locator('#printsheets').innerText();
  for (const en of ['Date:', 'Lead:', 'Crew:', 'Materials', 'In:', 'Out:', 'No walks drawn yet', 'check only', 'Done', 'Treated',
    'Shoveled', 'Ice melt', 'Snow (in)', 'Equipment', 'buckets', 'Bucket', 'Snowblower', 'Plow', 'Operator', 'Walk-behind']) expect(body).not.toContain(en);
  await expect(n2).toContainText('PAC');
  await expect(n10).toContainText('Lead Yard');
  await expect(n2).toContainText('Heated walk');
});

// The Spanish words are longer than the English ("Derretidor de hielo (bolsas)", "Soplador de empuje"): in Spanish too a 12-site
// route takes two landscape pages and never more, and no word to circle breaks across two lines (same paper as the English test).
// Matt 11/28/26, shown the squeezed English page and asked what Spanish should do: "2 pages in Spanish is fine (Recommended)" =
// ship as it is: English 12 sites on one page, Spanish spills onto a second page, nothing smaller or narrower; bigger routes print one
// page more than before in both languages (the site column is narrower).
test('route lists: in Spanish the bigger 12-site route prints on three landscape pages (4 with the next route), never more, and no circle word splits', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await stubPrint(page);
  await page.setViewportSize({ width: 960, height: 700 });
  await openStorm(page, bigRouteWorld(), { token: 'tok-matt' });
  await page.click('#printRouteLists');
  const lists = page.locator('#printsheets .rl-page');
  await expect(lists).toHaveCount(2);
  await expect(lists.nth(0).locator('.rl-table thead')).toContainText('Paleado');
  const { pages, boxes } = await routeListsPdf(page);
  expect(pages).toBe(4);   // was 3 before the Bobcat / Snowrator columns (Matt's ruling above)
  for (const b of boxes) expect(b).toEqual([792, 612]);
  await page.emulateMedia({ media: 'print' });
  const split = await lists.nth(0).locator('.rl-pick').evaluateAll((ss) => ss.filter((s) => s.getClientRects().length > 1).map((s) => s.textContent));
  expect(split).toEqual([]);
});

// ---- the fit (route list polish, Matt 11/26/26: "we gotta get it where most of a route fits on one sheet") ----
// typicalRouteWorld, by hand: route N2 = 12 typical sites, each: a two-word name with a number ("Harbor Clinic 3") that Google
// makes longer ("Clínica del Puerto 3"), an address, the materials "2 bags ice melt", one heated walk "Front walk" (one warning
// line) and one plain walk "Side walk" (not listed), no notes, no units typed. No other route.
const TYP_ES = { '2 bags ice melt': '2 bolsas de derretidor de hielo', 'Front walk': 'Banqueta del frente', 'Side walk': 'Banqueta lateral', N2: 'N2' };
const typicalRouteWorld = () => {
  const w = rlWorld();
  const sites = [], zones = [];
  for (let i = 1; i <= 12; i++) {
    const id = 'T' + i;
    sites.push({ id, name: 'Harbor Clinic ' + i, address: (2000 + i) + ' Spenard Road', materials_needed: '2 bags ice melt', notes: '', rev: 1 });
    zones.push({ id: id + 'h', site_id: id, type: 'heated', name: 'Front walk', rev: 1 }, { id: id + 's', site_id: id, type: 'sidewalk', name: 'Side walk', rev: 1 });
  }
  w.sites = sites; w.zones = zones;
  w.routes = [{ id: 'R2', name: 'N2', rev: 1, site_ids: sites.map((s) => s.id) }];
  w.moves = [];
  w.translate = (b) => ({ done: Object.fromEntries(b.texts.map((t) => [t, TYP_ES[t] || t.replace(/^Harbor Clinic (\d+)$/, 'Clínica del Puerto $1')])), later: [], refused: [] });
  return w;
};
// What the paper looks like, for the ledger: the PDF's pages, each site row's height in print media at the table's printed width
// (10 in = 960 CSS px), and how many Equipment cells have a first line taller than one and a half lines (wrapped).
async function fitNumbers(page) {
  const pdf = await routeListsPdf(page);
  await page.emulateMedia({ media: 'print' });
  const rows = await page.locator('#printsheets .rl-page').nth(0).locator('tr.rl-site').evaluateAll((trs) => trs.map((tr) => {
    const first = tr.querySelector('.rl-eqline'), cs = first ? getComputedStyle(first) : null;
    const line = cs ? parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2 : 0;
    const site = tr.querySelector('.rl-sitecell'), eq = tr.querySelector('td.rl-equip');
    return { h: Math.round(tr.getBoundingClientRect().height), wrapped: !!first && first.getBoundingClientRect().height > line * 1.5,
      siteH: site ? Math.round(site.scrollHeight) : 0, eqH: eq ? Math.round(eq.scrollHeight) : 0 };
  }));
  // where the page goes: the band row, the column headings row, and everything above the table (the bar, the page padding)
  const parts = await page.locator('#printsheets .rl-page').nth(0).evaluate((sec) => {
    const r = (el) => (el ? Math.round(el.getBoundingClientRect().height) : 0);
    const trs = sec.querySelectorAll('thead tr'), bar = document.getElementById('printbar');
    return { band: r(trs[0]), headings: r(trs[1]), barShown: !!bar && getComputedStyle(bar).display !== 'none', tableTop: Math.round(sec.querySelector('table').getBoundingClientRect().top - document.getElementById('printsheets').getBoundingClientRect().top) };
  });
  await page.emulateMedia({ media: 'screen' });
  return { pages: pdf.pages, rowH: rows.map((r) => r.h), equipWrapped: rows.filter((r) => r.wrapped).length,
    first: { siteH: rows[0] && rows[0].siteH, eqH: rows[0] && rows[0].eqH }, ...parts };
}
async function openSpanishLists(page, w) {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await stubPrint(page);
  await page.setViewportSize({ width: 960, height: 700 });
  await openStorm(page, w, { token: 'tok-matt' });
  await page.click('#printRouteLists');
  await page.clock.runFor(600);
  // the pre-flight ruling: the paper is read once the wait is over (every line answered: nothing pending, nothing English).
  // (The pre-polish code has no wait line: there the calls settling is the whole wait, so the same test measures the base.)
  if (await page.locator('#printwait').count()) await expect(page.locator('#printwait')).toHaveText('', { timeout: 10000 });
  await expect.poll(() => page.evaluate(() => window.SnowEsTyped && window.SnowEsTyped.pending().inflight)).toBe(0);
}

// Matt 11/28/26: "Squeeze back to one page (Recommended)" was the goal. Shown the squeezed English page and asked what Spanish should do,
// he answered "2 pages in Spanish is fine (Recommended)": that accepted a limit, it was not a wish for 2. Then, 11/28, the attachment words
// came off (Ben, same rates) and the Spanish first line no longer wraps: rows 49 px, ONE page again. Hub ruling A3: the pin is 1.
test('route lists: a typical 12-site route prints on ONE landscape page in Spanish (and in English)', async ({ page }) => {
  await openSpanishLists(page, typicalRouteWorld());
  const site1 = page.locator('#printsheets .rl-page').nth(0).locator('.rl-sitehead').first();
  if (await site1.locator('.rl-es').count()) await expect(site1.locator('.rl-es')).toHaveText('Clínica del Puerto 1');   // the branch's markup
  const n = await fitNumbers(page);
  console.log('FIT typical 12 in Spanish: ' + JSON.stringify(n));
  // MEASURED 11/26/26 (the ledger, Task 5). The base (744fea4): 2 pages, rows 49 px: ONE page and a blank sheet the body's 140 px
  // of room for the bottom tabs pushed out (about 640 + 140 > 720 px). This branch: 1 page, rows 46 px (the Equipment cell, its
  // first line wrapping in Spanish at the 31% width, is the row's floor). The spec's target: one page.
  // 11/28/26: with the Bobcat / Snowrator columns and the attachment words, 2 pages, rows 62 px; with the attachment words gone, 1 page, rows 49 px.
  expect(n.pages).toBe(1);
});

// Matt's goal (11/28/26, "Squeeze back to one page"): the typical 12-site route in ENGLISH prints on ONE landscape Letter page, with the
// Bobcat and Snowrator columns and Snow (in). Nothing pinned it before. Seen red with the 4-line machine cells (unit on its own line): 2.
test('route lists: a typical 12-site route prints on ONE landscape page in English', async ({ page }) => {
  await stubPrint(page);
  await page.setViewportSize({ width: 960, height: 700 });
  await openStorm(page, typicalRouteWorld(), { token: 'tok-matt' });
  await page.click('#printRouteLists');
  await expect(page.locator('#printsheets .rl-page').nth(0).locator('.rl-site')).toHaveCount(12);
  const { pages, boxes } = await routeListsPdf(page);
  expect(pages).toBe(1);
  for (const b of boxes) expect(b).toEqual([792, 612]);
});

test('route lists: the heavy 12-site route in Spanish with names beside prints the pages measured, never more', async ({ page }) => {
  // bigRouteWorld's N2 + N10, every name answered about 20% longer ("Big Route Site 3 Medical Center" -> "Centro Médico del
  // Sitio 3 de la Ruta Grande"), every typed line answered with "[ES] " before it (a little longer, as Spanish runs).
  const w = bigRouteWorld();
  w.translate = (b) => ({ done: Object.fromEntries(b.texts.map((t) => [t, /^Big Route Site (\d+) Medical Center$/.test(t)
    ? t.replace(/^Big Route Site (\d+) Medical Center$/, 'Centro Médico del Sitio $1 de la Ruta Grande') : t === 'N2' || t === 'N10' ? t
      : t === 'Lead Yard' ? 'Patio Plomo' : '[ES] ' + t])), later: [], refused: [] });
  await openSpanishLists(page, w);
  const n = await fitNumbers(page);
  console.log('FIT heavy 12 in Spanish: ' + JSON.stringify(n));
  // MEASURED 11/26/26 (the ledger, Task 5): the spec aimed at N2 on two pages + N10 = 3. With the typed lines in Spanish it is
  // 4 (N2 three, N10 one) on the base (744fea4, rows 98 px, the Site 5 row 186) and on this branch (rows 113 px, Site 5 201):
  // a long Spanish name and its small English take a second line in the site column. Nothing is cut or shrunk to pass (the
  // spec; Matt has the numbers). The English pin above stays 3, and so does the Spanish one with the lines left English.
  expect(n.pages).toBe(4);
});

test('route lists: with Print sheets open the route lists cannot open a second view, and the other way round', async ({ page }) => {
  await stubPrint(page);
  // liveWorld has a tap and a posted crew (the Print sheets test above), so Print sheets has pages to print: 2 sheets.
  // Its three live routes (N1, N10, N2) are the route lists: 3 pages.
  const w = liveWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: at('06:30') })];
  w.posts = [postOf()];
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('#printRouteLists')).toBeVisible();
  await expect(page.locator('#printSheets')).toBeVisible();
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  // The overlay covers the buttons: tap the one underneath the way a stray tap would reach it.
  await page.evaluate(() => document.getElementById('printRouteLists').click());
  await expect(page.locator('#printview')).toHaveCount(1);
  await expect(page.locator('#printsheets .rl-page')).toHaveCount(0);
  expect(await page.evaluate(() => window.__printed)).toBe(1);
  await page.click('#printBack');
  await expect(page.locator('#printview')).toBeHidden();
  await page.click('#printRouteLists');
  await expect(page.locator('#printsheets .rl-page')).toHaveCount(3);
  await page.evaluate(() => document.getElementById('printSheets').click());
  await expect(page.locator('#printview')).toHaveCount(1);
  await expect(page.locator('#printsheets .rl-page')).toHaveCount(3);
  await expect(page.locator('#printsheets .sheet')).toHaveCount(0);
  expect(await page.evaluate(() => window.__printed)).toBe(2);
});

// ---------------- print wait (route list polish, Matt 11/26/26): Print waits for the Spanish ----------------
// A Spanish route list prints each route and site name in Spanish beside the English (lib/routelist.js data-typed-beside) and
// its typed lines in Spanish (lib/estyped.js). While any of them is being asked for, Print is held and the bar says how many;
// the automatic print on open waits and fires only when nothing will print in English. rlWorld by hand: pages N2 (PAC:
// materials "NO SALT: fresh concrete", the heated walk "Heated walk" listed, "Main entry" a plain walk not listed) and N10
// (Lead Yard, no zones) -> 4 names (N2, PAC, N10, Lead Yard) + 2 typed lines (the materials, Heated walk).
// The phone holds the Spanish of the typed lines already (RL_HELD), so its sign-in fill asks nothing: the names are the wait.
// The fake answers RL_ES: Google leaves N2, PAC and N10 alone (each prints once) and changes Lead Yard.
const RL_HELD = { es: { 'NO SALT: fresh concrete': 'SIN SAL: concreto nuevo', 'Heated walk': 'Banqueta con calefacción', 'Main entry': 'Entrada principal' }, en: {} };
const RL_ES = { ...RL_HELD.es, N2: 'N2', PAC: 'PAC', N10: 'N10', 'Lead Yard': 'Patio Plomo' };
const answerRl = (refuse = []) => (b) => ({
  done: Object.fromEntries(b.texts.filter((t) => !refuse.includes(t)).map((t) => [t, RL_ES[t] || t])), later: [], refused: b.texts.filter((t) => refuse.includes(t)),
});
async function rlSpanish(page, w, o = {}) {
  await page.addInitScript((lang) => localStorage.setItem('snow-lang', lang), o.lang || 'es');
  await page.addInitScript((held) => localStorage.setItem('snow-es-typed', JSON.stringify(held)), o.held || RL_HELD);
  await stubPrint(page);
  await openStorm(page, w, { token: 'tok-matt', delay: { translate: o.hold === undefined ? 2000 : o.hold } });
}
const printed = (page) => page.evaluate(() => window.__printed);

test('print wait: a Spanish route list holds Print and the automatic print until the names arrive', async ({ page }) => {
  const w = rlWorld();
  w.translate = answerRl();
  await rlSpanish(page, w);
  await page.click('#printRouteLists');
  await page.clock.runFor(600);
  // on paper: the 2 typed lines are held (shown); the 4 names are asked for -> 4 pending
  await expect(page.locator('#printwait')).toHaveText('Traduciendo 4 líneas…');
  await expect(page.locator('#printNow')).toBeDisabled();
  expect(await printed(page)).toBe(0);
  // the reply (2 s later): N2, PAC, N10 come back the same (printed once), Lead Yard -> Patio Plomo beside it
  await expect(page.locator('#printNow')).toBeEnabled({ timeout: 8000 });
  await expect(page.locator('#printwait')).toHaveText('');
  await expect.poll(() => printed(page)).toBe(1);
  const ly = page.locator('#printsheets .rl-page').nth(1).locator('.rl-sitehead');
  await expect(ly.locator('.rl-es')).toHaveText('Patio Plomo');
  await expect(ly.locator('.rl-en')).toHaveText('Lead Yard');
  expect(await ly.locator('.rl-en').evaluate((e) => getComputedStyle(e).fontSize)).toBe('10.5px');
  await expect(page.locator('#printsheets .rl-page').nth(0).locator('.rl-sitehead .rl-es')).toHaveText(''); // PAC: once
  // the names were asked once, in Spanish, never in English
  const names = (w.translateAsks || []).filter((b) => b.texts.includes('Lead Yard'));
  expect(names.map((b) => b.lang)).toEqual(['es']);
  // Print still prints
  await page.click('#printNow');
  await expect.poll(() => printed(page)).toBe(2);
});

test('print wait: lines that cannot get their Spanish say so, and Print anyway prints', async ({ page }) => {
  const w = rlWorld();
  w.translate = answerRl(['N10', 'Lead Yard']);
  await rlSpanish(page, w);
  await page.click('#printRouteLists');
  await page.clock.runFor(600);
  // on paper: N10 and Lead Yard refused -> 2 will print in English; N2 and PAC answered the same (once): no automatic print
  await expect(page.locator('#printwait')).toHaveText('2 líneas se imprimirán en inglés.', { timeout: 8000 });
  await expect(page.locator('#printNow')).toBeEnabled();
  await expect(page.locator('#printNow')).toHaveText('Imprimir de todos modos');
  await page.waitForTimeout(300);
  expect(await printed(page)).toBe(0);
  await page.click('#printNow');
  await expect.poll(() => printed(page)).toBe(1);
});

test('print wait: an English print never waits', async ({ page }) => {
  const w = rlWorld();
  w.translate = answerRl();
  await rlSpanish(page, w, { lang: 'en' });
  await page.click('#printRouteLists');
  await expect.poll(() => printed(page)).toBe(1);
  await expect(page.locator('#printwait')).toHaveText('');
  await expect(page.locator('#printNow')).toBeEnabled();
  await expect(page.locator('#printNow')).toHaveText('Print');
  await page.clock.runFor(1000);
  expect((w.translateAsks || []).filter((b) => b.texts.includes('Lead Yard'))).toEqual([]); // a name is never asked for in English
});

test('print wait: Back while waiting never prints later; opening again prints once', async ({ page }) => {
  const w = rlWorld();
  w.translate = answerRl();
  await rlSpanish(page, w, { hold: 1500 });
  await page.click('#printRouteLists');
  await page.clock.runFor(600);
  await expect(page.locator('#printNow')).toBeDisabled();
  await page.click('#printBack');
  await expect(page.locator('#printview')).toBeHidden();
  // the names' reply lands with the view closed: nothing prints
  await expect.poll(() => page.evaluate(() => window.SnowEsTyped.pending().inflight), { timeout: 8000 }).toBe(0);
  await page.waitForTimeout(300);
  expect(await printed(page)).toBe(0);
  // open again: every name is answered on this phone now -> nothing to wait for, one automatic print, and only one
  await page.click('#printRouteLists');
  await expect.poll(() => printed(page)).toBe(1);
  await expect(page.locator('#printwait')).toHaveText('');
  await page.clock.runFor(1000);
  await page.waitForTimeout(300);
  expect(await printed(page)).toBe(1);
});

test('print wait: English while waiting enables Print at once; Español waits again; no automatic print after a switch', async ({ page }) => {
  const w = rlWorld();
  w.translate = answerRl();
  await rlSpanish(page, w);
  await page.click('#printRouteLists');
  await page.clock.runFor(600);
  await expect(page.locator('#printNow')).toBeDisabled();
  await page.click('#printbar [data-printlang="en"]');
  // English: nothing to wait for (names print as typed, typed lines in English)
  await expect(page.locator('#printNow')).toBeEnabled();
  await expect(page.locator('#printwait')).toHaveText('');
  expect(await printed(page)).toBe(0);
  // Español again while the names are still out: 4 pending again
  await page.click('#printbar [data-printlang="es"]');
  await expect(page.locator('#printwait')).toHaveText('Traduciendo 4 líneas…');
  await expect(page.locator('#printNow')).toBeDisabled();
  // the reply: Print enabled, and still no automatic print (the switch handed the print to the person)
  await expect(page.locator('#printNow')).toBeEnabled({ timeout: 8000 });
  await expect(page.locator('#printwait')).toHaveText('');
  await page.waitForTimeout(300);
  expect(await printed(page)).toBe(0);
  await page.click('#printNow');
  await expect.poll(() => printed(page)).toBe(1);
});

test('print wait: lines this phone already holds never hold the print', async ({ page }) => {
  // Review Focus 1: nothing to ask for. The phone holds every name and typed line (a second print of the night): the automatic
  // print fires at once, while the once-a-session check of the held lines is still out (held 5 s).
  const w = rlWorld();
  w.translate = answerRl();
  await rlSpanish(page, w, { held: { es: RL_ES, en: {} }, hold: 5000 });
  await page.click('#printRouteLists');
  await expect.poll(() => printed(page), { timeout: 2000 }).toBe(1);
  await expect(page.locator('#printwait')).toHaveText('');
  await expect(page.locator('#printNow')).toBeEnabled();
  await expect(page.locator('#printsheets .rl-page').nth(1).locator('.rl-sitehead .rl-es')).toHaveText('Patio Plomo');
});

test('print wait: a line answered "later" does not hold Print; its Spanish lands on the page when the retry answers', async ({ page }) => {
  // The spec: a line waiting for a retry does not hold Print. On paper: the first ask of Lead Yard is answered "later" (Google's
  // budget), the other three names come back the same (once). So 1 will print in English: Print is there (Print anyway), and the
  // automatic print, decided then, is dropped. 60 s later the retry answers Patio Plomo: the page and the bar update, and
  // nothing prints by itself.
  const w = rlWorld();
  let asked = 0;
  w.translate = (b) => {
    const later = b.texts.filter((t) => t === 'Lead Yard' && ++asked === 1);
    return { done: Object.fromEntries(b.texts.filter((t) => !later.includes(t)).map((t) => [t, RL_ES[t] || t])), later, refused: [] };
  };
  await rlSpanish(page, w, { hold: 0 });
  await page.click('#printRouteLists');
  await page.clock.runFor(600);
  await expect(page.locator('#printwait')).toHaveText('1 línea se imprimirá en inglés.');
  await expect(page.locator('#printNow')).toBeEnabled();
  await expect(page.locator('#printNow')).toHaveText('Imprimir de todos modos');
  await page.clock.runFor(61000);
  const ly = page.locator('#printsheets .rl-page').nth(1).locator('.rl-sitehead .rl-es');
  await expect(ly).toHaveText('Patio Plomo');
  await expect(page.locator('#printwait')).toHaveText('');
  await expect(page.locator('#printNow')).toHaveText('Imprimir');
  await page.waitForTimeout(300);
  expect(await printed(page)).toBe(0);
});

test('print wait: a retry never takes Print away once Print anyway is offered', async ({ page }) => {
  // Final review I2 (11/26/26). Every reply held 3 s of real time. On paper: the first call answers Lead Yard "later" ->
  // "1 línea se imprimirá en inglés.", Print anyway. 60 s later its retry goes out and is held 3 s: while it is out the bar says
  // so ("Traduciendo 1 línea…"), and Print stays there and still says Print anyway (that line may yet print English). Only the
  // opening wait (and a tap on Español) holds Print. Then the answer lands: Patio Plomo on the page, Print.
  const w = rlWorld();
  let asked = 0;
  w.translate = (b) => {
    const later = b.texts.filter((t) => t === 'Lead Yard' && ++asked === 1);
    return { done: Object.fromEntries(b.texts.filter((t) => !later.includes(t)).map((t) => [t, RL_ES[t] || t])), later, refused: [] };
  };
  await rlSpanish(page, w, { hold: 3000 });
  await page.click('#printRouteLists');
  await page.clock.runFor(600);
  await expect(page.locator('#printwait')).toHaveText('1 línea se imprimirá en inglés.', { timeout: 10000 });
  await expect(page.locator('#printNow')).toHaveText('Imprimir de todos modos');
  await page.clock.runFor(61000);
  await expect(page.locator('#printwait')).toHaveText('Traduciendo 1 línea…');
  await expect(page.locator('#printNow')).toBeEnabled();
  await expect(page.locator('#printNow')).toHaveText('Imprimir de todos modos');
  await expect(page.locator('#printsheets .rl-page').nth(1).locator('.rl-sitehead .rl-es')).toHaveText('Patio Plomo', { timeout: 10000 });
  await expect(page.locator('#printwait')).toHaveText('');
  await expect(page.locator('#printNow')).toHaveText('Imprimir');
  expect(await printed(page)).toBe(0);
});

// ---------------- times rows: the phone keeps the Clock rows it is sent (times plan, Task 8) ----------------
// Fixture, worked by hand. The fake stamps 7:50 AM on 10/3, so the shift now is night-2026-10-02 and the one before it is
// day-2026-10-02 (a night's is its own day). The Clock tab holds four rows, in this order:
//   K-1 C03 day-2026-09-30 (an old night: R10, a first load never carries it)
//   K-2 C01 night-2026-10-02   K-3 C03 night-2026-10-02   K-4 C01 day-2026-10-02
// So a first load for Matt is K-2, K-3, K-4 (cursor 4, reset true); for Jordan (C03) it is K-3 alone, yet the cursor still
// counts all four rows, and the tab's newest seq (the tail) is 4, which is NOT the newest seq Jordan holds (3).
const clockRow = (n, crew, name, shift, kind = 'start', extra = {}) => ({ id: 'K-' + n, seq: n, shift_id: shift, kind, crew_id: crew, name, route_id: 'R1',
  storm_id: 'ST-1', at: '2026-10-02T20:00:00.000-08:00', time_in: '', time_out: '', undoes: '', by_key: crew, by_name: name, ...extra });
const timesWorld = () => {
  const w = stormWorld();
  w.moves = [{ id: 'M1', at: '2026-10-01T17:00:00.000-08:00', worker: 'C01', to_route: 'R1', role: 'lead' },
    { id: 'M2', at: '2026-10-01T17:00:00.000-08:00', worker: 'C03', to_route: 'R1', role: 'member' }];
  w.clockRows = [clockRow(1, 'C03', 'Jordan Demo', 'day-2026-09-30'), clockRow(2, 'C01', 'Alex Test', 'night-2026-10-02'),
    clockRow(3, 'C03', 'Jordan Demo', 'night-2026-10-02'), clockRow(4, 'C01', 'Alex Test', 'day-2026-10-02')];
  return w;
};
const clockIds = async (page) => (await phoneState(page)).clock.map((r) => r.id);
const clockReplies = (page) => {
  const got = [];
  page.on('response', async (res) => {
    if (!isSnow(new URL(res.url()))) return;
    try { const j = await res.json(); if (j.action === 'getShiftLog') got.push(j); } catch (e) { /* not ours */ }
  });
  return got;
};

test('times rows: Matt\'s first poll holds everyone\'s Clock rows of this shift and the one before, and not the old night', async ({ page }) => {
  await openStorm(page, timesWorld(), { token: 'tok-matt' });
  await expect.poll(async () => (await phoneState(page)).cursor.clock).toBe(4);
  expect(await clockIds(page)).toEqual(['K-2', 'K-3', 'K-4']);   // K-1 is an old night
  const s = await phoneState(page);
  expect(s.last.clock).toBe(4);
});

test('times rows: a crew member holds only their own Clock rows, and sends the TAB\'s newest seq back, not their own', async ({ page }) => {
  const replies = clockReplies(page);
  const calls = await openStorm(page, timesWorld());   // Jordan, C03
  await expect.poll(async () => (await phoneState(page)).cursor.clock).toBe(4);
  expect(await clockIds(page)).toEqual(['K-3']);        // never Alex's K-2 / K-4
  expect((await phoneState(page)).last.clock).toBe(4);  // the server's tail; Jordan's newest row is seq 3
  await pollNow(page);
  await expect.poll(() => shiftCalls(calls).length).toBe(3);   // a crew phone's first screen is Tonight, which read the shift log once for the shift card (times, 11/11/26): that read is call 1 and the Storm tab's first poll is call 2; the pollNow is the third
  // R12: the second poll's REQUEST says cursor 4 and last 4. Sending 3 (his own newest) would make the server compare
  // row 4's seq with 3, call it a reset, and re-send the window every 20 s.
  expect(shiftCalls(calls)[0].body.cursor.clock).toBe(0);
  expect(shiftCalls(calls)[0].body.last.clock).toBe(null);
  expect(shiftCalls(calls)[1].body.cursor.clock).toBe(4);
  expect(shiftCalls(calls)[1].body.last.clock).toBe(4);
  expect(shiftCalls(calls)[2].body.cursor.clock).toBe(4);
  expect(shiftCalls(calls)[2].body.last.clock).toBe(4);
  await expect.poll(() => replies.length).toBe(3);
  expect(replies[0].reset.clock).toBe(true);
  expect(replies[1].reset.clock).toBe(false);
  expect(replies[1].clock).toEqual([]);
  expect(replies[2].reset.clock).toBe(false);
  expect(replies[2].clock).toEqual([]);
  expect(await clockIds(page)).toEqual(['K-3']);
});

test('times rows: rows that arrive later join what the phone holds, and the cursor and tail move with them', async ({ page }) => {
  const w = timesWorld();
  const calls = await openStorm(page, w, { token: 'tok-matt' });
  await expect.poll(async () => (await phoneState(page)).cursor.clock).toBe(4);
  w.clockRows.push(clockRow(5, 'C03', 'Jordan Demo', 'night-2026-10-02', 'end'));
  await pollNow(page);
  await expect.poll(async () => (await phoneState(page)).cursor.clock).toBe(5);
  expect(await clockIds(page)).toEqual(['K-2', 'K-3', 'K-4', 'K-5']);
  expect((await phoneState(page)).last.clock).toBe(5);
  expect(shiftCalls(calls).at(-1).body.cursor.clock).toBe(4);
});

test('times rows: a reset replaces the Clock rows the phone holds', async ({ page }) => {
  const w = timesWorld();
  await openStorm(page, w, { token: 'tok-matt' });
  await expect.poll(async () => (await phoneState(page)).cursor.clock).toBe(4);
  // Rows deleted by hand: only K-2 is left. The cursor (4) is past the tab (1 row): the server answers reset.
  w.clockRows = [w.clockRows[1]];
  await pollNow(page);
  await expect.poll(async () => (await phoneState(page)).cursor.clock).toBe(1);
  expect(await clockIds(page)).toEqual(['K-2']);
  expect((await phoneState(page)).last.clock).toBe(2);
  // And an emptied tab: nothing held, the tail is null.
  w.clockRows = [];
  await pollNow(page);
  await expect.poll(async () => (await phoneState(page)).cursor.clock).toBe(0);
  expect(await clockIds(page)).toEqual([]);
  expect((await phoneState(page)).last.clock).toBe(null);
});

test('times rows: signing out forgets the Clock rows, the cursor and the tail', async ({ page }) => {
  await openStorm(page, timesWorld(), { token: 'tok-matt' });
  await expect.poll(async () => (await phoneState(page)).cursor.clock).toBe(4);
  await page.click('#signout');
  await expect(page.locator('#signin')).toBeVisible();
  const s = await phoneState(page);
  expect(s.clock).toEqual([]);
  expect(s.cursor).toEqual({ log: 0, storms: 0, visits: 0, trucks: 0, sheets: 0, posts: 0, clock: 0 });
  expect(s.last).toEqual({ log: null, storms: null, visits: null, trucks: null, sheets: null, clock: null });
});

test('times rows: a backend that has never heard of Clock rows leaves the phone working', async ({ page }) => {
  const calls = await openStorm(page, timesWorld(), { fake: { noClock: true } });
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await pollNow(page);
  await expect.poll(() => shiftCalls(calls).length).toBe(3);   // a crew phone's first screen is Tonight, which read the shift log once for the shift card (times, 11/11/26): that read is call 1 and the Storm tab's first poll is call 2; the pollNow is the third
  expect((await phoneState(page)).clock).toEqual([]);
  expect(shiftCalls(calls)[1].body.cursor.clock).toBe(0);
  expect(shiftCalls(calls)[1].body.last.clock).toBe(null);
});

test('times rows: the fake answers the six actions as the server does', async () => {
  const w = timesWorld(), f = fakeSnow(w);
  const as = (token, body) => f({ token, ...body });
  // Who comes from the token; the row is the server's. Jordan (C03, a member of R1) marks PAC (S1, on R1).
  const mk = as('tok-jordan', { action: 'siteMark', kind: 'arrived', site_id: 'S1' });
  expect(mk).toMatchObject({ ok: true, action: 'siteMark', record: { site_id: 'S1', zone_id: '*', state: 'arrived', by_key: 'C03', by_name: 'Jordan Demo' } });
  expect(mk.record.by_profile).toBeUndefined();   // crew rows are allow-listed
  // Help visit (11/15/26): TUDOR (S2) is on R2 and he is on R1, a live route. The row is written, flagged off route, who from the token; his own
  // route's row above is not flagged. His Undo of the help visit is a row carrying the same flag.
  expect(mk.record.off_route).toBe(false);
  const help = as('tok-jordan', { action: 'siteMark', kind: 'arrived', site_id: 'S2' });
  expect(help).toMatchObject({ ok: true, action: 'siteMark', record: { site_id: 'S2', zone_id: '*', state: 'arrived', by_key: 'C03', by_name: 'Jordan Demo', off_route: true } });
  expect(as('tok-jordan', { action: 'undoSiteMark', kind: 'arrived', site_id: 'S2' })).toMatchObject({ ok: true, record: { site_id: 'S2', state: 'arrived_undone', undoes: help.record.id, off_route: true } });
  // A person on NO live route (the Board has him nowhere) is refused with the old words and nothing is written.
  const none = timesWorld(); none.moves = []; const g = fakeSnow(none);
  expect(g({ token: 'tok-jordan', action: 'siteMark', kind: 'arrived', site_id: 'S1' })).toMatchObject({ ok: false, code: 'forbidden', reason: 'That site is not on your route', action: 'siteMark' });
  expect(g({ token: 'tok-jordan', action: 'siteMark', kind: 'arrived', site_id: 'S2' })).toMatchObject({ ok: false, code: 'forbidden', reason: 'That site is not on your route', action: 'siteMark' });
  expect(none.log).toEqual([]);
  expect(as('tok-matt', { action: 'siteMark', kind: 'arrived', site_id: 'S2' })).toMatchObject({ ok: true });   // an admin goes anywhere
  expect(as('tok-jordan', { action: 'siteMark', kind: 'bogus', site_id: 'S1' })).toMatchObject({ ok: false, code: 'invalid', reason: 'Arrived or Left' });
  // Undo takes back that mark: a new row, the undone state, undoes the id.
  expect(as('tok-jordan', { action: 'undoSiteMark', kind: 'arrived', site_id: 'S1' })).toMatchObject({ ok: true, record: { state: 'arrived_undone', undoes: mk.record.id } });
  expect(as('tok-jordan', { action: 'undoSiteMark', kind: 'arrived', site_id: 'S1' })).toMatchObject({ ok: false, code: 'conflict' });
  // The two typed actions are admin only.
  expect(as('tok-jordan', { action: 'typeSiteTimes', site_id: 'S1', shift_id: 'night-2026-10-02', time_in: '2026-10-02T21:00' })).toMatchObject({ ok: false, code: 'forbidden', action: 'typeSiteTimes' });
  expect(as('tok-alex', { action: 'typeClock', crew_id: 'C03', shift_id: 'night-2026-10-02', time_in: '2026-10-02T21:00' })).toMatchObject({ ok: false, code: 'forbidden', action: 'typeClock' });
  expect(as('tok-matt', { action: 'typeSiteTimes', site_id: 'S1', shift_id: 'night-2026-10-02', time_in: '2026-10-02T21:00', time_out: '' }))
    .toMatchObject({ ok: true, record: { state: 'typed', time_in: '2026-10-02T21:00', time_out: '' } });
  expect(as('tok-matt', { action: 'typeSiteTimes', site_id: 'S1', shift_id: 'night-2026-10-02', time_in: '', time_out: '' })).toMatchObject({ ok: false, code: 'invalid' });
  // A tap covers the whole route: Jordan's Start is Alex's too, two rows written, but Jordan is sent only his own.
  w.clockRows = [];
  const tap = as('tok-jordan', { action: 'clockTap', kind: 'start' });
  expect(tap).toMatchObject({ ok: true, written: 2, action: 'clockTap' });
  expect(tap.records.map((r) => r.crew_id)).toEqual(['C03']);
  expect(w.clockRows.map((r) => [r.crew_id, r.shift_id, r.kind, r.by_key])).toEqual([['C01', 'night-2026-10-02', 'start', 'C03'], ['C03', 'night-2026-10-02', 'start', 'C03']]);
  expect(as('tok-matt', { action: 'clockTap', kind: 'start', route_id: 'R1' })).toMatchObject({ ok: true, written: 0 });   // nobody still owed
  expect(as('tok-matt', { action: 'clockTap', kind: 'start' })).toMatchObject({ ok: false, code: 'invalid', reason: 'Pick a route' });
  expect(as('tok-jordan', { action: 'clockTap', kind: 'start', route_id: 'R2' })).toMatchObject({ ok: false, code: 'forbidden', reason: 'That is not your route' });
  expect(as('tok-jordan', { action: 'clockUndo', kind: 'start' })).toMatchObject({ ok: true, written: 2 });
  expect(as('tok-jordan', { action: 'clockUndo', kind: 'start' })).toMatchObject({ ok: false, code: 'conflict', reason: 'Nothing to take back' });
  expect(as('tok-matt', { action: 'typeClock', crew_id: 'C03', shift_id: 'night-2026-10-02', time_in: '2026-10-02T21:00', time_out: '' }))
    .toMatchObject({ ok: true, record: { kind: 'typed', crew_id: 'C03', by_key: 'admin' } });
  // A crew member the Board has not placed.
  w.moves = [];
  expect(as('tok-jordan', { action: 'clockTap', kind: 'start' })).toMatchObject({ ok: false, code: 'forbidden', reason: 'The dispatcher has not placed you on a route' });
  expect(as('tok-jordan', { action: 'siteMark', kind: 'arrived', site_id: 'S1' })).toMatchObject({ ok: false, code: 'forbidden' });
});

// The reader audit (lib/shiftlogui.js topSeqAt): a refused Clean again goes once a newer row AT THAT SITE comes in. An Arrived
// or a Left is a row at the site but not work: it cannot make "Nothing to clean again yet" out of date.
test('times rows: a refused Clean again stays when only an Arrived or a typed time comes in at that site', async ({ page }) => {
  const w = stormWorld(); // nothing done yet at PAC
  await openStorm(page, w, { token: 'tok-alex' });
  await page.click('[data-again="S1"]');
  await page.click('#ag_yes');
  const site = page.locator('[data-shiftsite="S1"]');
  await expect(site).toContainText('Nothing to clean again yet');
  w.log.push(logRow(1, 'S1', '*', 'arrived', 'Jordan Demo', { by_key: 'C03' }), logRow(2, 'S1', '*', 'typed', 'Matthew', { time_in: '2026-10-02T21:00', time_out: '' }));
  await pollNow(page);
  await expect.poll(async () => (await phoneState(page)).log.length).toBe(2);
  await expect(site).toContainText('Nothing to clean again yet');
  // A real tap at the site still clears it.
  w.log.push(logRow(3, 'S1', 'Z1', 'cleared', 'Jordan Demo', { by_key: 'C03' }));
  await pollNow(page);
  await expect(site).not.toContainText('Nothing to clean again yet');
});

// The reader audit, on the page: a log holding one of each new state (and a typed row with both times) changes nothing the live
// view says. Worked by hand: Z1 cleared 6:30 and Z2 checked 6:40 make PAC (S1) done; TUDOR (S2) has no walk tap, so it is not done and
// its route has not started. The marks sit at 7:00 to 7:40, later than every tap and at both sites.
test('times rows: Arrived, Left, typed and their undos change nothing on the live view', async ({ page }) => {
  const t = (hhmm) => '2026-10-03T' + hhmm + ':00.000-08:00';
  const w = stormWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: t('06:30') }), logRow(2, 'S1', 'Z2', 'checked', 'Alex Test', { at: t('06:40') }),
    logRow(3, 'S1', '*', 'arrived', 'Mark Maker', { at: t('07:00') }), logRow(4, 'S2', '*', 'arrived', 'Mark Maker', { at: t('07:05') }),
    logRow(5, 'S2', '*', 'left', 'Mark Maker', { at: t('07:10') }), logRow(6, 'S2', '*', 'typed', 'Mark Maker', { at: t('07:15'), time_in: '2026-10-03T05:00', time_out: '2026-10-03T07:00' }),
    logRow(7, 'S1', '*', 'arrived_undone', 'Mark Maker', { at: t('07:20'), undoes: 'L-3' }), logRow(8, 'S2', '*', 'left_undone', 'Mark Maker', { at: t('07:25'), undoes: 'L-5' }),
    logRow(9, 'S1', '*', 'left', 'Mark Maker', { at: t('07:40') })];
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('#livesum')).toHaveText('1 of 2 sites done · 0 problems · last tap 6:40 AM · 1 of 2 routes started');
  await expect(page.locator('[data-liveroute="R1"] .live-last')).toHaveText('Last tap 6:40 AM');
  await expect(page.locator('[data-liveroute="R1"] .live-count')).toHaveText('1 of 1 sites done');
  await expect(page.locator('[data-liveroute="R2"] .live-last')).toHaveText('No taps yet');
  await expect(page.locator('[data-liveroute="R2"] .live-count')).toHaveText('0 of 1 sites done');
  await openRoute(page, 'R2');
  await expect(walkRow(page, 'S2|whole')).not.toContainText('Mark Maker');
  await expect(walkBtn(page, 'S2|whole', 'cleared')).toBeVisible();
});

// ---- the fake, held to the server (fix round 1): each test below is a rule of Code.js the stand-in must keep ----
const AT = (hhmm) => '2026-10-03T' + hhmm + ':00.000-08:00';
const asTok = (f, token, body) => f({ token, ...body });

test('times rows: the fake steps an Undo back to the shift before only when the current shift holds no mark of that kind (R4, R14)', async () => {
  const w = timesWorld(), f = fakeSnow(w);
  // 8:55 AM is still the night (before the 9 AM cutover): an Arrived there is in night-2026-10-02.
  w.clock = AT('08:55');
  const night = asTok(f, 'tok-jordan', { action: 'siteMark', kind: 'arrived', site_id: 'S1' });
  expect(night.record.shift_id).toBe('night-2026-10-02');
  // 9:05 AM is the day. Undo finds nothing in the day, none was ever tapped there, so it reaches back to the night's
  // mark and the undo row is written in the NIGHT, with the target's own storm.
  w.clock = AT('09:05');
  const undo = asTok(f, 'tok-jordan', { action: 'undoSiteMark', kind: 'arrived', site_id: 'S1' });
  expect(undo).toMatchObject({ ok: true, action: 'undoSiteMark', record: { state: 'arrived_undone', shift_id: 'night-2026-10-02', storm_id: 'ST-1', undoes: night.record.id } });
  // R14: a night Arrived that stands, then a day Arrived, undone. A second Undo must not reach back to the night's.
  const w2 = timesWorld(), g = fakeSnow(w2);
  w2.clock = AT('08:55');
  asTok(g, 'tok-jordan', { action: 'siteMark', kind: 'arrived', site_id: 'S1' });
  w2.clock = AT('09:05');
  const day = asTok(g, 'tok-jordan', { action: 'siteMark', kind: 'arrived', site_id: 'S1' });
  expect(day.record.shift_id).toBe('day-2026-10-03');
  expect(asTok(g, 'tok-jordan', { action: 'undoSiteMark', kind: 'arrived', site_id: 'S1' })).toMatchObject({ ok: true, record: { shift_id: 'day-2026-10-03', undoes: day.record.id } });
  expect(asTok(g, 'tok-jordan', { action: 'undoSiteMark', kind: 'arrived', site_id: 'S1' })).toMatchObject({ ok: false, code: 'conflict', reason: 'No Arrived to take back' });
});

test('times rows: the fake writes a clock Undo with the TARGET row\'s route, not the route the person is on now', async () => {
  const w = timesWorld(), f = fakeSnow(w);
  w.clockRows = [];
  asTok(f, 'tok-jordan', { action: 'clockTap', kind: 'start' });   // C01 and C03 on R1: both rows say R1
  // The dispatcher moves Jordan to R2 (a later move wins). Alex stays on R1.
  w.moves.push({ id: 'M3', at: '2026-10-02T12:00:00.000-08:00', worker: 'C03', to_route: 'R2', role: 'member' });
  const undo = asTok(f, 'tok-jordan', { action: 'clockUndo', kind: 'start' });
  // His route now is R2 and holds only him: one undo, of his own row, which was tapped on R1.
  expect(undo).toMatchObject({ ok: true, written: 1, records: [{ kind: 'start_undone', crew_id: 'C03', route_id: 'R1' }] });
});

test('times rows: the fake refuses an impossible shift date in both typed actions, in the server\'s words', async () => {
  const f = fakeSnow(timesWorld());
  for (const shift_id of ['night-2026-13-01', 'day-2026-02-30', 'night-2026-00-10', 'nonsense']) {
    expect(asTok(f, 'tok-matt', { action: 'typeSiteTimes', site_id: 'S1', shift_id, time_in: '2026-10-02T21:00', time_out: '' })).toMatchObject({ ok: false, code: 'invalid', reason: 'Pick a shift' });
    expect(asTok(f, 'tok-matt', { action: 'typeClock', crew_id: 'C03', shift_id, time_in: '2026-10-02T21:00', time_out: '' })).toMatchObject({ ok: false, code: 'invalid', reason: 'Pick a shift' });
  }
  // A real leap day is real: 2028-02-29 passes the shift check (and then fails the future check, not the shift check).
  expect(asTok(f, 'tok-matt', { action: 'typeClock', crew_id: 'C03', shift_id: 'night-2028-02-29', time_in: '2028-02-29T21:00', time_out: '' })).toMatchObject({ reason: 'A time cannot be in the future' });
});

test('times rows: the fake keeps typeSiteTimes inside the open storm\'s span', async () => {
  const f = fakeSnow(timesWorld());   // the storm began 6:00 AM on 10/3 (night-2026-10-02); now is night-2026-10-02
  const typed = (shift_id, time_in) => asTok(f, 'tok-matt', { action: 'typeSiteTimes', site_id: 'S1', shift_id, time_in, time_out: '' });
  expect(typed('night-2026-10-01', '2026-10-01T21:00')).toMatchObject({ ok: false, code: 'invalid', reason: 'That shift is not part of this storm' });   // before it began
  expect(typed('day-2026-10-03', '2026-10-03T07:00')).toMatchObject({ ok: false, code: 'invalid', reason: 'That shift is not part of this storm' });   // after now
  expect(typed('night-2026-10-02', '2026-10-02T21:00')).toMatchObject({ ok: true });
});

test('times rows: the fake checks the kind before the site, as the server does', async () => {
  const f = fakeSnow(timesWorld());
  for (const action of ['siteMark', 'undoSiteMark']) {
    expect(asTok(f, 'tok-jordan', { action, kind: 'bogus', site_id: 'S2' })).toMatchObject({ ok: false, code: 'invalid', reason: 'Arrived or Left' });     // off route AND bad kind: the kind
    expect(asTok(f, 'tok-jordan', { action, kind: 'bogus', site_id: 'NOPE' })).toMatchObject({ ok: false, code: 'invalid', reason: 'Arrived or Left' });
    expect(asTok(f, 'tok-jordan', { action, kind: 'arrived', site_id: 'NOPE' })).toMatchObject({ ok: false, code: 'invalid', reason: 'Unknown site' });
  }
});

test('times rows: a crew phone behind on other people\'s Clock rows moves its cursor and tail and still holds only its own', async ({ page }) => {
  // Worked by hand. First load (the four rows of timesWorld): Jordan holds K-3, cursor 4, tail 4.
  // Alex's K-5 lands: the second poll sends cursor 4 / last 4, and the server (row 4 has seq 4: no reset) answers rows after 4 =
  // [K-5], none of them Jordan's, so clock [], cursor 5, tail 5. The THIRD poll must then send cursor 5 and last 5.
  // (A crew phone's first screen is Tonight, which read the shift log once for the shift card (times, 11/11/26): that read is call 1,
  // the Storm tab's first poll call 2 (4 / 4); so the "second" and "third" polls below are calls 3 and 4.)
  const w = timesWorld();
  const replies = clockReplies(page);
  const calls = await openStorm(page, w);
  await expect.poll(async () => (await phoneState(page)).cursor.clock).toBe(4);
  w.clockRows.push(clockRow(5, 'C01', 'Alex Test', 'night-2026-10-02', 'end'));
  await pollNow(page);
  await expect.poll(async () => (await phoneState(page)).cursor.clock).toBe(5);
  expect((await phoneState(page)).last.clock).toBe(5);
  await pollNow(page);
  await expect.poll(() => shiftCalls(calls).length).toBe(4);
  expect(shiftCalls(calls)[2].body.cursor.clock).toBe(4);
  expect(shiftCalls(calls)[2].body.last.clock).toBe(4);
  expect(shiftCalls(calls)[3].body.cursor.clock).toBe(5);
  expect(shiftCalls(calls)[3].body.last.clock).toBe(5);
  await expect.poll(() => replies.length).toBe(4);
  expect(replies[2]).toMatchObject({ clock: [], cursor: { clock: 5 }, tail: { clock: 5 }, reset: { clock: false } });
  expect(replies[3]).toMatchObject({ clock: [], cursor: { clock: 5 }, tail: { clock: 5 }, reset: { clock: false } });
  expect(await clockIds(page)).toEqual(['K-3']);
});

// ---------------- site times: Arrived / Left on each site, the times line, Set times (Matt, 11/10/26) ----------------
// Fixture (timesWorld): Alex (C01) leads R1 and Jordan (C03) is a member, so Jordan's route is N1 = PAC (S1); TUDOR-TRANSIT (S2) is
// R2's, nobody's. The clock is 7:30 AM on 10/3, so the shift is night-2026-10-02. The fake stamps a row at w.clock.
const arrivedBtn = (page, id) => page.locator('[data-arrived="' + id + '"]');
const leftBtn = (page, id) => page.locator('[data-left="' + id + '"]');
const markUndoBtn = (page, id, kind) => page.locator('[data-markundo="' + id + ':' + kind + '"]');
const timesLine = (page, id) => page.locator('#siteTimes-' + id);
const setTimesBtn = (page, id) => page.locator('[data-settimes="' + id + '"]');
const siteActionCalls = (calls, action) => calls.filter((c) => c.body.action === action);
const tAt = (hms) => '2026-10-03T' + hms + '.000-08:00';
const seedMark = (n, state, extra = {}) => logRow(n, 'S1', '*', state, 'Alex Test', extra);

test('site times: a crew member on the route taps Arrived, then Left, and takes each back', async ({ page }) => {
  const w = timesWorld(); w.clock = tAt('03:02:11');
  const calls = await openStorm(page, w);
  await expect(page.locator('#stormhead')).toContainText('Storm open');
  // Nothing tapped: Arrived only (Left comes after it), and no line at all.
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await expect(leftBtn(page, 'S1')).toHaveCount(0);
  await expect(page.locator('[data-markundo]')).toHaveCount(0);
  await expect(timesLine(page, 'S1')).toHaveCount(0);
  const before = await phoneState(page);
  await arrivedBtn(page, 'S1').click();
  await expect(timesLine(page, 'S1')).toHaveText('In 3:02 AM · Out');
  await expect(arrivedBtn(page, 'S1')).toHaveCount(0);
  await expect(markUndoBtn(page, 'S1', 'arrived')).toBeVisible();
  await expect(leftBtn(page, 'S1')).toBeVisible();
  // The request names the site and the kind and nothing that names a person; the row joins the log, the cursor does not move.
  expect(siteActionCalls(calls, 'siteMark')).toHaveLength(1);
  const b = siteActionCalls(calls, 'siteMark')[0].body;
  expect(Object.keys(b).sort()).toEqual(['action', 'kind', 'site_id', 'token']);
  expect([b.site_id, b.kind]).toEqual(['S1', 'arrived']);
  const after = await phoneState(page);
  expect(after.cursor).toEqual(before.cursor);
  expect(after.last).toEqual(before.last);
  expect(after.log.map((r) => r.state)).toEqual(['arrived']);
  // Left, three hours later (by the server's clock): Out. Arrived's own Undo steps aside until Left is taken back.
  w.clock = tAt('06:10:40');
  await leftBtn(page, 'S1').click();
  await expect(timesLine(page, 'S1')).toHaveText('In 3:02 AM · Out 6:10 AM');
  await expect(leftBtn(page, 'S1')).toHaveCount(0);
  // R38 (final review C1): the latest mark is a Left, so Arrived is offered again (a return visit) beside the Left's Undo. Before
  // R38 this expected no Arrived button at all, and a crew back on site had no way to say so.
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await expect(markUndoBtn(page, 'S1', 'left')).toBeVisible();
  await expect(markUndoBtn(page, 'S1', 'arrived')).toHaveCount(0);
  // Undo Left: the Out goes, the word stays.
  await markUndoBtn(page, 'S1', 'left').click();
  await expect(timesLine(page, 'S1')).toHaveText('In 3:02 AM · Out');
  await expect(leftBtn(page, 'S1')).toBeVisible();
  const u = siteActionCalls(calls, 'undoSiteMark')[0].body;
  // CHANGED by R41: an Undo also names the row it takes back (here the Left, the second row written: L-2). It used to carry only these four.
  expect(Object.keys(u).sort()).toEqual(['action', 'kind', 'site_id', 'target', 'token']);
  expect([u.site_id, u.kind, u.target]).toEqual(['S1', 'left', 'L-2']);
  // Undo Arrived: back to the start, no line, Arrived again.
  await markUndoBtn(page, 'S1', 'arrived').click();
  await expect(timesLine(page, 'S1')).toHaveCount(0);
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await expect(page.locator('[data-markundo]')).toHaveCount(0);
  expect((await phoneState(page)).log.map((r) => r.state)).toEqual(['arrived', 'left', 'left_undone', 'arrived_undone']);
});

test('site times: a double tap on Arrived sends one request and leaves one row', async ({ page }) => {
  const w = timesWorld(); w.clock = tAt('03:02:11');
  const calls = await openStorm(page, w, { delay: { siteMark: 700 } });
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await arrivedBtn(page, 'S1').dblclick();
  await expect(page.locator('[data-markrow="S1"]')).toHaveAttribute('aria-busy', 'true');   // saving: the row says so
  await expect(timesLine(page, 'S1')).toHaveText('In 3:02 AM · Out');
  await expect(page.locator('[data-markrow="S1"]')).not.toHaveAttribute('aria-busy', 'true');
  expect(siteActionCalls(calls, 'siteMark')).toHaveLength(1);
  expect((await phoneState(page)).log.filter((r) => r.state === 'arrived')).toHaveLength(1);
});

test('site times: another route\'s site shows the times and, to a person on a route, the same buttons (a help visit); Set times stays Matt\'s', async ({ page }) => {
  // Jordan is on N1. TUDOR-TRANSIT (S2) is N2's: an Arrived there at 5:40 AM shows as the line. Help visits (11/15/26): Jordan is on a route, so S2 offers him
  // what an Arrived-and-not-left site offers on his own route, Undo (that Arrived) and Left, and no second Arrived. Before, he was offered none of them.
  const w = timesWorld();
  w.log = [logRow(1, 'S2', '*', 'arrived', 'Alex Test', { at: tAt('05:40:00') })];
  await openStorm(page, w);
  await expect(arrivedBtn(page, 'S1')).toBeVisible();   // his own route offers it
  await page.click('#otherRoutes');
  await expect(page.locator('[data-shiftsite="S2"]')).toBeVisible();
  await expect(timesLine(page, 'S2')).toHaveText('In 5:40 AM · Out');
  await expect(page.locator('[data-shiftsite="S2"] [data-left]')).toBeVisible();
  await expect(page.locator('[data-shiftsite="S2"] [data-markundo]')).toHaveCount(1);
  await expect(page.locator('[data-shiftsite="S2"] [data-markundo="S2:arrived"]')).toBeVisible();
  await expect(page.locator('[data-shiftsite="S2"] [data-arrived]')).toHaveCount(0);   // the latest mark there is an Arrived: no second one (R38)
  await expect(page.locator('[data-shiftsite="S2"] [data-settimes]')).toHaveCount(0);   // typing a time is still Matt's
});

test('help visit: a member on N1 taps Arrived at N2\'s site: the request is the same siteMark body and the row comes back flagged off route', async ({ page }) => {
  // Help visits (Matt, 11/15/26). Jordan (C03) is a member of N1 = PAC (S1); TUDOR-TRANSIT (S2) is N2's, on the Board and in tonight's Post. The phone
  // offers him Arrived there as it does at PAC and sends the same body (no route, no flag: the server decides both from his token and the Board). The fake
  // answers as Code.js does (siteGate_ / onRoute_ / offRoute_): written, off_route true, who from the token. His own site is untouched.
  const w = timesWorld(); w.clock = tAt('03:02:11');
  const calls = await openStorm(page, w);
  await page.click('#otherRoutes');
  await expect(page.locator('[data-shiftsite="S2"]')).toBeVisible();
  await expect(arrivedBtn(page, 'S2')).toBeVisible();
  await expect(leftBtn(page, 'S2')).toHaveCount(0);
  await expect(markUndoBtn(page, 'S2', 'arrived')).toHaveCount(0);
  await arrivedBtn(page, 'S2').click();
  await expect(timesLine(page, 'S2')).toHaveText('In 3:02 AM · Out');
  await expect(markUndoBtn(page, 'S2', 'arrived')).toBeVisible();
  await expect(leftBtn(page, 'S2')).toBeVisible();
  await expect(arrivedBtn(page, 'S2')).toHaveCount(0);
  const sent = siteActionCalls(calls, 'siteMark');
  expect(sent).toHaveLength(1);
  expect(Object.keys(sent[0].body).sort()).toEqual(['action', 'kind', 'site_id', 'token']);   // the SAME body as a tap at his own site
  expect([sent[0].body.site_id, sent[0].body.kind]).toEqual(['S2', 'arrived']);
  // The row the server sent back is the one the phone holds: flagged off route, his name from the token, in the allow-listed crew shape.
  const held = (await phoneState(page)).log;
  expect(held).toHaveLength(1);
  expect(held[0]).toMatchObject({ site_id: 'S2', zone_id: '*', state: 'arrived', by_key: 'C03', by_name: 'Jordan Demo', off_route: true });
  expect(w.log.map((r) => [r.site_id, r.state, r.off_route])).toEqual([['S2', 'arrived', true]]);
  // Left, then Undo of that Left: every row written is flagged, and the Undo names the row it takes back as it does on his own route.
  w.clock = tAt('04:10:00');
  await leftBtn(page, 'S2').click();
  await expect(timesLine(page, 'S2')).toHaveText('In 3:02 AM · Out 4:10 AM');
  await markUndoBtn(page, 'S2', 'left').click();
  await expect(timesLine(page, 'S2')).toHaveText('In 3:02 AM · Out');
  const u = siteActionCalls(calls, 'undoSiteMark')[0].body;
  expect(Object.keys(u).sort()).toEqual(['action', 'kind', 'site_id', 'target', 'token']);
  expect([u.site_id, u.kind, u.target]).toEqual(['S2', 'left', 'L-2']);
  expect(w.log.map((r) => [r.site_id, r.state, r.off_route, r.by_key])).toEqual([['S2', 'arrived', true, 'C03'], ['S2', 'left', true, 'C03'], ['S2', 'left_undone', true, 'C03']]);
  // PAC, his own route's site, was never touched: still Arrived, no row.
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  expect(w.log.filter((r) => r.site_id === 'S1')).toEqual([]);
});

test('help visit: the fake refuses a helper\'s Left over the site\'s own crew\'s open visit as the server does', () => {
  // Code.js siteMark_ (11/15/26), the cases sitetimes-api.test.js works out on paper. In this world Alex leads N1 (site S1); Jordan is moved to N2 (site S2)
  // and helps at S1, so his rows there are flagged and Alex's are not.
  const STILL = "That site's own crew is still there";
  const world = () => { const w = timesWorld(); w.moves = [{ id: 'M1', at: '2026-10-01T17:00:00.000-08:00', worker: 'C01', to_route: 'R1', role: 'lead' },
    { id: 'M2', at: '2026-10-01T17:00:00.000-08:00', worker: 'C03', to_route: 'R2', role: 'member' }]; return w; };
  const w = world(), f = fakeSnow(w);
  const as = (token, body) => f({ token, ...body });
  expect(as('tok-alex', { action: 'siteMark', kind: 'arrived', site_id: 'S1' })).toMatchObject({ ok: true, record: { off_route: false } });
  const no = as('tok-jordan', { action: 'siteMark', kind: 'left', site_id: 'S1' });
  expect(no).toMatchObject({ ok: false, code: 'conflict', reason: STILL, action: 'siteMark' });
  expect(w.log.map((r) => [r.state, r.by_key, r.off_route])).toEqual([['arrived', 'C01', false]]);   // nothing written
  // The crew's own Left lands, unflagged; then the helper's own Arrived (a return visit, flagged) and his Left close a visit HE opened.
  expect(as('tok-alex', { action: 'siteMark', kind: 'left', site_id: 'S1' })).toMatchObject({ ok: true, record: { state: 'left', by_key: 'C01', off_route: false } });
  expect(as('tok-jordan', { action: 'siteMark', kind: 'arrived', site_id: 'S1' })).toMatchObject({ ok: true, record: { off_route: true } });
  expect(as('tok-jordan', { action: 'siteMark', kind: 'left', site_id: 'S1' })).toMatchObject({ ok: true, record: { state: 'left', by_key: 'C03', off_route: true } });
  expect(w.log.map((r) => [r.state, r.by_key, r.off_route])).toEqual([['arrived', 'C01', false], ['left', 'C01', false], ['arrived', 'C03', true], ['left', 'C03', true]]);
  // Matt (an admin, never flagged) opened it: the helper's Left is refused too. With no Arrived at all, the helper's Left is written, as before.
  const m = world(), g = fakeSnow(m);
  g({ token: 'tok-matt', action: 'siteMark', kind: 'arrived', site_id: 'S1' });
  expect(g({ token: 'tok-jordan', action: 'siteMark', kind: 'left', site_id: 'S1' })).toMatchObject({ ok: false, code: 'conflict', reason: STILL });
  const n = world(), h = fakeSnow(n);
  expect(h({ token: 'tok-jordan', action: 'siteMark', kind: 'left', site_id: 'S1' })).toMatchObject({ ok: true, record: { state: 'left', off_route: true } });
  // The mirror case (Matt, 11/15/26: "Let the crews arrived win too"): the crew's Arrived over a helper's earlier Arrived is written, the one exception to the
  // same-kind rule. Then a repeat by the crew writes nothing, the helper's Left is refused, and the crew's own Left is the Out.
  const r = world(), k = fakeSnow(r);
  expect(k({ token: 'tok-jordan', action: 'siteMark', kind: 'arrived', site_id: 'S1' })).toMatchObject({ ok: true, record: { id: 'L-1', off_route: true } });
  expect(k({ token: 'tok-jordan', action: 'siteMark', kind: 'arrived', site_id: 'S1' })).toMatchObject({ ok: true, record: { id: 'L-1' } });   // a helper's own repeat writes nothing
  expect(k({ token: 'tok-alex', action: 'siteMark', kind: 'arrived', site_id: 'S1' })).toMatchObject({ ok: true, record: { id: 'L-2', by_key: 'C01', off_route: false } });
  expect(k({ token: 'tok-alex', action: 'siteMark', kind: 'arrived', site_id: 'S1' })).toMatchObject({ ok: true, record: { id: 'L-2' } });
  expect(k({ token: 'tok-jordan', action: 'siteMark', kind: 'left', site_id: 'S1' })).toMatchObject({ ok: false, code: 'conflict', reason: STILL });
  expect(k({ token: 'tok-alex', action: 'siteMark', kind: 'left', site_id: 'S1' })).toMatchObject({ ok: true, record: { state: 'left', by_key: 'C01', off_route: false } });
  expect(r.log.map((x) => [x.state, x.by_key, x.off_route])).toEqual([['arrived', 'C03', true], ['arrived', 'C01', false], ['left', 'C01', false]]);
});

test('help visit: a helper taps Left while the site\'s own crew is still there: the server\'s words show, no Retry, and nothing changes', async ({ page }) => {
  // Jordan (N1) helps at TUDOR-TRANSIT (S2, N2's), where Alex's crew arrived at 5:40 AM and is still there. The phone offers him Left (the latest mark is an
  // Arrived: R38) and sends it; the server refuses (siteMark_, a conflict) and writes nothing. The words show under the buttons with no Retry (a conflict is
  // not resent), the buttons stay as they were, and the line still reads In 5:40 AM with no Out.
  const w = timesWorld();
  w.log = [logRow(1, 'S2', '*', 'arrived', 'Alex Test', { at: tAt('05:40:00') })];
  const calls = await openStorm(page, w);
  await page.click('#otherRoutes');
  await expect(leftBtn(page, 'S2')).toBeVisible();
  await leftBtn(page, 'S2').click();
  await expect(page.locator('[data-markrow="S2"] .walk-fail')).toHaveText("Not saved: That site's own crew is still there");
  await expect(page.locator('[data-markrow="S2"] .walk-fail [data-retry]')).toHaveCount(0);
  await expect(leftBtn(page, 'S2')).toBeVisible();
  await expect(timesLine(page, 'S2')).toHaveText('In 5:40 AM · Out');
  expect(w.log).toHaveLength(1);
  expect(siteActionCalls(calls, 'siteMark')).toHaveLength(1);
});

test('help visit: the buttons are not offered with no storm open, or to a non-admin the fresh Post does not list, on any site', async ({ browser }) => {
  // The rule widened from "a site of my route" to "any site, if I am on a route", and only that. Each case is a fresh phone (a new context) over its own world.
  // Counted on every site the phone shows, S1 (N1) and S2 (N2). The Board (moves) has Jordan on N1 in every case: the phone reads the POST, not the Board.
  const phone = async (w, check) => {
    const ctx = await browser.newContext({ timezoneId: 'America/Anchorage', viewport: { width: 390, height: 844 } });
    const p = await ctx.newPage();
    try { await openStorm(p, w); await check(p); } finally { await ctx.close(); }
  };
  const anyButton = (p) => p.locator('[data-arrived], [data-left], [data-markundo], [data-settimes]');
  // 1. No storm open: Jordan is on a route, and no site offers anything.
  const closed = timesWorld(); closed.storms = [START_ROW, { id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: tAt('07:00:00'), by_name: 'Matthew' }];
  closed.log = [seedMark(1, 'arrived', { at: tAt('04:15:00') })];
  await phone(closed, async (p) => {
    await expect(p.locator('#stormhead')).toHaveText('No storm open');
    await expect(anyButton(p)).toHaveCount(0);
  });
  // 2. A fresh Post that does not list him (a read-only view): he sees both routes' sites and the times, and no button at either.
  const off = timesWorld(); off.posts = [boardPost({ lead: 'C01' }, {})];
  off.log = [seedMark(1, 'arrived', { at: tAt('04:15:00') }), logRow(2, 'S2', '*', 'arrived', 'Alex Test', { at: tAt('05:40:00') })];
  await phone(off, async (p) => {
    await p.click('#otherRoutes');
    await expect(p.locator('[data-shiftsite="S1"]')).toBeVisible();
    await expect(p.locator('[data-shiftsite="S2"]')).toBeVisible();
    await expect(timesLine(p, 'S1')).toHaveText('In 4:15 AM · Out');
    await expect(timesLine(p, 'S2')).toHaveText('In 5:40 AM · Out');
    await expect(anyButton(p)).toHaveCount(0);
  });
  // 3. The same Post but listing him on N1: both sites offer the buttons (help is a tap on a site that is not his route's), so cases 1 and 2 are not blind.
  const on = timesWorld(); on.posts = [boardPost({ lead: 'C01', members: ['C03'] }, {})];
  await phone(on, async (p) => {
    await p.click('#otherRoutes');
    await expect(arrivedBtn(p, 'S1')).toBeVisible();
    await expect(arrivedBtn(p, 'S2')).toBeVisible();
  });
});

test('site times: with no post the phone cannot tell the route, so it offers Arrived and Left as it offers walk taps (R26)', async ({ page }) => {
  const w = timesWorld(); w.posts = [];
  await openStorm(page, w);
  await page.click('#otherRoutes');
  await expect(page.locator('[data-walk^="S1|"]').first()).toBeVisible();
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await expect(arrivedBtn(page, 'S2')).toBeVisible();   // the server decides by the Board
});

test('site times: with no post, a person off the route taps Arrived: the words of the server show and nothing changes', async ({ page }) => {
  const w = timesWorld(); w.posts = []; w.moves = []; w.clock = tAt('03:02:11');   // the Board has Jordan nowhere
  const calls = await openStorm(page, w);
  await page.click('#otherRoutes');
  await arrivedBtn(page, 'S1').click();
  await expect(page.locator('[data-markrow="S1"] .walk-fail')).toHaveText('Not saved: That site is not on your route');
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await expect(timesLine(page, 'S1')).toHaveCount(0);
  expect((await phoneState(page)).log).toEqual([]);
  expect(siteActionCalls(calls, 'siteMark')).toHaveLength(1);
});

test('site times: off the posted Board there are no buttons, and still the times', async ({ page }) => {
  const w = timesWorld(); w.posts = [boardPost({ lead: 'C01' }, {})];   // Jordan is not on it
  w.log = [seedMark(1, 'arrived', { at: tAt('04:15:00') })];
  await openStorm(page, w);
  await page.click('#otherRoutes');
  await expect(timesLine(page, 'S1')).toHaveText('In 4:15 AM · Out');   // read-only, still sees the times
  await expect(page.locator('[data-arrived], [data-left], [data-markundo], [data-settimes]')).toHaveCount(0);
});

test('site times: with the storm closed Matt sees the line but no Arrived, Left, Undo or Set times', async ({ page }) => {
  const w = timesWorld();
  w.storms = [START_ROW, { id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: tAt('07:00:00'), by_name: 'Matthew' }];
  w.log = [seedMark(1, 'arrived', { at: tAt('04:15:00') })];
  await openStorm(page, w, { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await expect(timesLine(page, 'S1')).toHaveText('In 4:15 AM · Out');
  await expect(page.locator('[data-arrived], [data-left], [data-markundo], [data-settimes]')).toHaveCount(0);
});

test('site times: a refused tap shows the server\'s words and changes nothing', async ({ page }) => {
  // Jordan was moved off R1 on the Board after his phone loaded (the post he holds is still the old one): the server says forbidden.
  const w = timesWorld(); w.clock = tAt('03:02:11');
  const calls = await openStorm(page, w);
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  w.moves = [];
  await arrivedBtn(page, 'S1').click();
  await expect(page.locator('[data-markrow="S1"] .walk-fail')).toHaveText('Not saved: That site is not on your route');
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await expect(timesLine(page, 'S1')).toHaveCount(0);
  await expect(page.locator('[data-markundo]')).toHaveCount(0);
  expect((await phoneState(page)).log).toEqual([]);
  expect(siteActionCalls(calls, 'siteMark')).toHaveLength(1);
});

test('site times: a typed time has no Undo; a tapped one does, under the typed time', async ({ page }) => {
  // Seeded: a dispatcher typed In 2:55 AM (seq 1). Nobody tapped: Arrived is still offered and there is nothing to undo.
  // Then Jordan taps Arrived (3:02 AM): Undo appears, the line keeps the typed 2:55 AM (typed beats tapped).
  const w = timesWorld(); w.clock = tAt('03:02:11');
  w.log = [seedMark(1, 'typed', { time_in: '2026-10-03T02:55', time_out: '', by_name: 'Matthew' })];
  await openStorm(page, w);
  await expect(timesLine(page, 'S1')).toHaveText('In 2:55 AM (typed by Matthew) · Out');
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await expect(leftBtn(page, 'S1')).toBeVisible();   // I3: the start side is typed, so Left is offered without a tapped Arrived
  await expect(page.locator('[data-markundo]')).toHaveCount(0);
  await arrivedBtn(page, 'S1').click();
  await expect(markUndoBtn(page, 'S1', 'arrived')).toBeVisible();
  await expect(timesLine(page, 'S1')).toHaveText('In 2:55 AM (typed by Matthew) · Out');
});

test('site times: no mark at all reads as it always did, walk taps or not', async ({ page }) => {
  const w = timesWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: tAt('06:30:00') })];
  await openStorm(page, w);
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared');
  await expect(timesLine(page, 'S1')).toHaveCount(0);
});

test('site times: a tap by someone else arrives by the poll as the line and an Undo', async ({ page }) => {
  const w = timesWorld();
  await openStorm(page, w);
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  w.log.push(seedMark(1, 'arrived', { at: tAt('05:20:00') }));
  await pollNow(page);
  await expect(timesLine(page, 'S1')).toHaveText('In 5:20 AM · Out');
  await expect(markUndoBtn(page, 'S1', 'arrived')).toBeVisible();
  await expect(arrivedBtn(page, 'S1')).toHaveCount(0);
});

test('site times: the dispatcher sees the buttons on every site, Set times too', async ({ page }) => {
  const w = timesWorld();
  await openStorm(page, w, { token: 'tok-matt' });
  await openRoute(page, 'R2');   // nobody's route: Matt is an admin
  await expect(arrivedBtn(page, 'S2')).toBeVisible();
  await expect(setTimesBtn(page, 'S2')).toBeVisible();
});

test('site times: a member and a lead have no Set times', async ({ page, browser }) => {
  const w = timesWorld();
  await openStorm(page, w);   // Jordan, a member
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await expect(page.locator('[data-settimes]')).toHaveCount(0);
  const lead = await browser.newContext({ timezoneId: 'America/Anchorage', viewport: { width: 390, height: 844 } });
  const p2 = await lead.newPage();
  try {
    await openStorm(p2, timesWorld(), { token: 'tok-alex' });
    await expect(arrivedBtn(p2, 'S1')).toBeVisible();
    await expect(p2.locator('[data-settimes]')).toHaveCount(0);
  } finally { await lead.close(); }
});

// Set times. The storm began at 3 AM on 10/2 (the night of 10/1), the clock is 7:30 AM on 10/3 (the night of 10/2): the server takes
// typed times for, newest first, the night of 10/2, the day of 10/2 and the night of 10/1.
const settimesWorld = () => {
  const w = timesWorld(); w.clock = tAt('07:50:18');
  w.storms = [{ ...START_ROW, at: '2026-10-02T03:00:00.000-08:00' }];
  return w;
};
const openSetTimes = async (page, id) => { await setTimesBtn(page, id).click(); await expect(page.locator('#st_save')).toBeVisible(); };

test('site times: Set times lists the shifts the server accepts, time-only boxes, and prints each box\'s date', async ({ page }) => {
  await openStorm(page, settimesWorld(), { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await openSetTimes(page, 'S1');
  expect(await page.locator('#st_shift option').allTextContents()).toEqual(['Night of 10/2', 'Day of 10/2', 'Night of 10/1']);
  expect(await page.locator('#st_shift option').evaluateAll((os) => os.map((o) => o.value))).toEqual(['night-2026-10-02', 'day-2026-10-02', 'night-2026-10-01']);
  await expect(page.locator('#st_shift')).toHaveValue('night-2026-10-02');   // the shift running now
  await expect(page.locator('#st_in')).toHaveAttribute('type', 'time');
  await expect(page.locator('#st_out')).toHaveAttribute('type', 'time');
  await expect(page.locator('#st_in_day')).toHaveText('');   // a blank box prints no date
  // Night of 10/2: 11:40 PM is on 10/2, 12:10 AM and 11:59 AM on 10/3, 12:00 PM on 10/2.
  const cases = [['23:40', 'on 10/2'], ['00:10', 'on 10/3'], ['11:59', 'on 10/3'], ['12:00', 'on 10/2']];
  for (const [t, label] of cases) { await page.fill('#st_in', t); await expect(page.locator('#st_in_day')).toHaveText(label); }
  // The date line follows the shift picked, with no new typing: 12:10 AM on the night of 10/2 is on 10/3; on the day of 10/2 it is on 10/2.
  await page.fill('#st_in', '00:10');
  await expect(page.locator('#st_in_day')).toHaveText('on 10/3');
  await page.selectOption('#st_shift', 'day-2026-10-02');
  await expect(page.locator('#st_in_day')).toHaveText('on 10/2');
  // A day shift is its own date for every time.
  await page.fill('#st_out', '09:15');
  await expect(page.locator('#st_out_day')).toHaveText('on 10/2');
  await page.fill('#st_out', '16:30');
  await expect(page.locator('#st_out_day')).toHaveText('on 10/2');
  await page.selectOption('#st_shift', 'night-2026-10-01');
  await page.fill('#st_out', '03:00');
  await expect(page.locator('#st_out_day')).toHaveText('on 10/2');   // the night of 10/1, before noon: 10/2
  await page.fill('#st_in', '23:40');
  await expect(page.locator('#st_in_day')).toHaveText('on 10/1');
});

test('site times: Set times sends the derived dates, and the line reads the typed time with the name', async ({ page }) => {
  const w = settimesWorld();
  const calls = await openStorm(page, w, { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await openSetTimes(page, 'S1');
  await page.fill('#st_in', '02:55');   // night of 10/2, before noon: 10/3
  await page.click('#st_save');
  await expect(page.locator('#dlg')).toBeHidden();
  const sent = siteActionCalls(calls, 'typeSiteTimes');
  expect(sent).toHaveLength(1);
  expect(Object.keys(sent[0].body).sort()).toEqual(['action', 'shift_id', 'site_id', 'time_in', 'time_out', 'token']);
  expect(sent[0].body).toMatchObject({ site_id: 'S1', shift_id: 'night-2026-10-02', time_in: '2026-10-03T02:55', time_out: '' });
  await expect(timesLine(page, 'S1')).toHaveText('In 2:55 AM (typed by Matthew) · Out');
  // A typed time has no Undo; correcting it is typing again (the newest typed time wins).
  await expect(page.locator('[data-markundo]')).toHaveCount(0);
  await openSetTimes(page, 'S1');
  await page.fill('#st_in', '02:40');
  await page.fill('#st_out', '06:05');
  await page.click('#st_save');
  await expect(timesLine(page, 'S1')).toHaveText('In 2:40 AM (typed by Matthew) · Out 6:05 AM (typed by Matthew)');
  expect(siteActionCalls(calls, 'typeSiteTimes')[1].body).toMatchObject({ time_in: '2026-10-03T02:40', time_out: '2026-10-03T06:05' });
});

test('site times: Set times with both boxes blank says so and sends nothing', async ({ page }) => {
  const calls = await openStorm(page, settimesWorld(), { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await openSetTimes(page, 'S1');
  await page.click('#st_save');
  await expect(page.locator('#st_err')).toHaveText('Type a start, a finish, or both');
  await expect(page.locator('#dlg')).toBeVisible();
  expect(siteActionCalls(calls, 'typeSiteTimes')).toHaveLength(0);
});

test('site times: a refused Set times keeps the box open with the server\'s words and saves nothing', async ({ page }) => {
  const calls = await openStorm(page, settimesWorld(), { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await openSetTimes(page, 'S1');
  await page.fill('#st_in', '08:00');   // night of 10/2, before noon: 10/3 08:00, and it is 7:50 AM
  await page.click('#st_save');
  await expect(page.locator('#st_err')).toHaveText('A time cannot be in the future');
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#st_save')).toBeEnabled();
  expect(siteActionCalls(calls, 'typeSiteTimes')).toHaveLength(1);
  expect((await phoneState(page)).log).toEqual([]);
  await page.fill('#st_in', '03:00');
  await page.fill('#st_out', '02:00');
  await page.click('#st_save');
  await expect(page.locator('#st_err')).toHaveText('The finish is before the start');
});

// R40 (final review M1): a one-sided typed time is held to the other side the shift already has. Paper: it is 7:50 AM on 10/3, the night of
// 10/2; Alex's Arrived was tapped at 6:10 AM. A typed Out of 6:00 AM is ten minutes before it: the server refuses with the both-sided words
// and the box stays open; 6:10 AM, the same minute, saves.
test('site times: a typed Out before the standing Arrived is refused in the server words; the same minute saves', async ({ page }) => {
  const w = settimesWorld();
  w.log = [seedMark(1, 'arrived', { at: tAt('06:10:00') })];
  const calls = await openStorm(page, w, { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await openSetTimes(page, 'S1');
  await page.fill('#st_out', '06:00');
  await page.click('#st_save');
  await expect(page.locator('#st_err')).toHaveText('The finish is before the start');
  await expect(page.locator('#dlg')).toBeVisible();
  expect((await phoneState(page)).log.map((r) => r.state)).toEqual(['arrived']);
  await page.fill('#st_out', '06:10');
  await page.click('#st_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(siteActionCalls(calls, 'typeSiteTimes')).toHaveLength(2);
  await expect(timesLine(page, 'S1')).toContainText('Out 6:10 AM');
});

test('site times: the Site card and the BT post read the same In and Out as the line, a typed side marked on the card', async ({ page }) => {
  // Seeded at PAC this shift: a walk tap at 5:00 AM (L-1, walk only), Alex's Left tapped at 6:10 AM (L-2), In typed 2:55 AM by Matthew (L-3).
  // In = typed 2:55 AM (typed beats the 5:00 AM walk tap), Out = tapped 6:10 AM. Line, card and BT post agree.
  const w = timesWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: tAt('05:00:00') }),
    seedMark(2, 'left', { at: tAt('06:10:00') }),
    seedMark(3, 'typed', { time_in: '2026-10-03T02:55', time_out: '', by_name: 'Matthew', at: tAt('07:00:00') })];
  await stubClipboard(page);
  await openStorm(page, w, { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await expect(timesLine(page, 'S1')).toHaveText('In 2:55 AM (typed by Matthew) · Out 6:10 AM');
  await openCard(page, 'S1');
  await expect(page.locator('#vc_start')).toHaveText('2:55 AM');
  await expect(page.locator('#vc_finish')).toHaveText('6:10 AM');
  expect((await page.locator('.vc-times').textContent()).replace(/\s+/g, ' ')).toBe('Start 2:55 AM (typed by Matthew) · Finish 6:10 AM');
  await page.click('#dlgClose');
  await page.locator('[data-bt="S1"]').click();
  await expect(page.locator('[data-btrow="in"] .bt-val')).toHaveText('2:55 AM');
  await expect(page.locator('[data-btrow="out"] .bt-val')).toHaveText('6:10 AM');
  // I4 (final review), carried onto the For BT rows: the typed In is marked like the line and the card (typed by Matthew), beside its
  // value; Out was tapped, so it stays bare. The mark is NOT part of what Copy hands over: Time In copies "2:55 AM" and nothing more.
  expect((await page.locator('[data-btrow="in"] .typed-mark').textContent()).replace(/\s+/g, ' ').trim()).toBe('(typed by Matthew)');
  await expect(page.locator('[data-btrow="out"] .typed-mark')).toHaveCount(0);
  await page.click('[data-btcopy="in"]');
  await page.click('[data-btcopy="out"]');
  expect(await page.evaluate(() => window.__copied)).toEqual(['2:55 AM', '6:10 AM']);
});

test('site times: the Site card of an untyped, untapped site still reads the first and last walk tap', async ({ page }) => {
  const w = timesWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: tAt('06:30:00') }), logRow(2, 'S1', 'Z2', 'checked', 'Alex Test', { at: tAt('07:10:00') })];
  await openStorm(page, w);
  await openCard(page, 'S1');
  await expect(page.locator('#vc_start')).toHaveText('6:30 AM');
  await expect(page.locator('#vc_finish')).toHaveText('7:10 AM');
  expect((await page.locator('.vc-times').textContent()).replace(/\s+/g, ' ')).toBe('Start 6:30 AM · Finish 7:10 AM');
});

test('site times: Spanish for every new word, the names stay as typed, and the server still gets English', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  const w = timesWorld(); w.clock = tAt('03:02:11');
  w.log = [seedMark(1, 'typed', { time_in: '2026-10-03T02:40', time_out: '', by_name: 'Matthew' })];
  const calls = await openStorm(page, w);
  await expect(arrivedBtn(page, 'S1')).toHaveText('Llegué');
  await expect(timesLine(page, 'S1')).toHaveText('Entrada 2:40 AM (escrito por Matthew) · Salida');
  await arrivedBtn(page, 'S1').click();
  await expect(markUndoBtn(page, 'S1', 'arrived')).toHaveText('Deshacer');
  await expect(leftBtn(page, 'S1')).toHaveText('Salí');
  expect(siteActionCalls(calls, 'siteMark')[0].body.kind).toBe('arrived');
  await leftBtn(page, 'S1').click();
  await expect(timesLine(page, 'S1')).toHaveText('Entrada 2:40 AM (escrito por Matthew) · Salida 3:02 AM');
  await expect(page.locator('[data-shiftsite="S1"]')).not.toContainText('Arrived');
  await openCard(page, 'S1');
  await expect(page.locator('.vc-times')).toContainText('Inicio 2:40 AM (escrito por Matthew) · Fin 3:02 AM');
});

test('site times: Spanish for the Set times box', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await openStorm(page, settimesWorld(), { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await expect(setTimesBtn(page, 'S1')).toHaveText('Poner horas');
  await openSetTimes(page, 'S1');
  await expect(page.locator('#dlgIn h2')).toContainText('Poner horas');
  await expect(page.locator('label[for="st_shift"]')).toHaveText('Turno');
  await expect(page.locator('label[for="st_in"]')).toHaveText('Entrada');
  await expect(page.locator('label[for="st_out"]')).toHaveText('Salida');
  expect(await page.locator('#st_shift option').allTextContents()).toEqual(['Noche del 10/2', 'Día del 10/2', 'Noche del 10/1']);
  await page.fill('#st_in', '02:55');
  await expect(page.locator('#st_in_day')).toHaveText('el 10/3');
  await page.click('#st_save');
  await expect(page.locator('#dlg')).toBeHidden();
  await expect(timesLine(page, 'S1')).toHaveText('Entrada 2:55 AM (escrito por Matthew) · Salida');
  await openSetTimes(page, 'S1');
  await page.fill('#st_in', '');
  await page.click('#st_save');
  await expect(page.locator('#st_err')).toHaveText('Escribe una entrada, una salida, o las dos');
});

test('site times: at 320 px wide a site row with Arrived, with Undo + Left, and with both times and a typed mark stays on screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const w = timesWorld(); w.clock = tAt('03:02:11');
  await openStorm(page, w);
  const fits = async (label) => {
    const r = await page.evaluate(() => {
      const box = (e) => { const b = e.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right) }; };
      const els = Array.from(document.querySelectorAll('[data-shiftsite="S1"] [data-arrived], [data-shiftsite="S1"] [data-left], [data-shiftsite="S1"] [data-markundo], [data-shiftsite="S1"] [id^="siteTimes-"]'));
      return { scroll: document.documentElement.scrollWidth, boxes: els.map(box), clipped: els.filter((e) => e.scrollWidth > e.clientWidth + 1).length };
    });
    expect(r.scroll, label).toBeLessThanOrEqual(320);
    for (const b of r.boxes) { expect(b.l, label).toBeGreaterThanOrEqual(0); expect(b.r, label).toBeLessThanOrEqual(320); }
    expect(r.clipped, label).toBe(0);
    return r.boxes.length;
  };
  expect(await fits('Arrived')).toBe(1);
  await arrivedBtn(page, 'S1').click();
  await expect(leftBtn(page, 'S1')).toBeVisible();
  expect(await fits('Undo + Left')).toBe(3);   // the line, Undo, Left
  w.log.push(seedMark(9, 'typed', { time_in: '2026-10-03T02:55', time_out: '2026-10-03T06:05', by_name: 'Matthew Longname-Jones', at: tAt('07:00:00') }));
  await pollNow(page);
  await expect(timesLine(page, 'S1')).toContainText('typed by Matthew Longname-Jones');
  expect(await fits('both times')).toBe(3);
});

// ---- the fake, held to the server again (Task 9 fix round 1; Code.js siteMark_ / markShift_ at fb3bab9) ----
test('the fake: a Left after 9 AM closes the night\'s open visit in the night (R28), and never reaches two shifts back', async () => {
  const w = timesWorld(), f = fakeSnow(w);
  w.clock = AT('08:30');
  const arr = asTok(f, 'tok-jordan', { action: 'siteMark', kind: 'arrived', site_id: 'S1' });
  expect(arr.record.shift_id).toBe('night-2026-10-02');
  w.clock = AT('09:10');
  // The day has no standing tapped Arrived, the night has one and no Left: the Left is the night's.
  const left = asTok(f, 'tok-jordan', { action: 'siteMark', kind: 'left', site_id: 'S1' });
  expect(left.record).toMatchObject({ state: 'left', shift_id: 'night-2026-10-02', storm_id: 'ST-1' });
  // CHANGED by R48 (was: "another Left goes to the day"). The night's visit is now closed, its latest mark is the 9:10 Left, so another Left answers
  // THAT row and writes nothing (a Retry, or a partner's phone): no Out with no In in the day.
  const again = asTok(f, 'tok-jordan', { action: 'siteMark', kind: 'left', site_id: 'S1' });
  expect(again.record.id).toBe(left.record.id);
  expect(w.log.filter((r) => r.state === 'left' && r.site_id === 'S1')).toHaveLength(1);
  // An Arrived on a site with no earlier Arrived: a Left stays in the current shift.
  expect(asTok(f, 'tok-matt', { action: 'siteMark', kind: 'left', site_id: 'S2' }).record.shift_id).toBe('day-2026-10-03');
});

test('the fake: a tap of a kind that already stands writes nothing and answers the standing row (R29)', async () => {
  const w = timesWorld(), f = fakeSnow(w);
  w.clock = AT('03:02');
  const first = asTok(f, 'tok-jordan', { action: 'siteMark', kind: 'arrived', site_id: 'S1' });
  w.clock = AT('03:05');
  const second = asTok(f, 'tok-alex', { action: 'siteMark', kind: 'arrived', site_id: 'S1' });
  expect(second.record).toMatchObject({ id: first.record.id, by_name: 'Jordan Demo', at: AT('03:02') });
  expect(w.log.filter((r) => r.state === 'arrived')).toHaveLength(1);
  // After an Undo it no longer stands: the next tap writes a row.
  asTok(f, 'tok-jordan', { action: 'undoSiteMark', kind: 'arrived', site_id: 'S1' });
  const third = asTok(f, 'tok-alex', { action: 'siteMark', kind: 'arrived', site_id: 'S1' });
  expect(third.record.id).not.toBe(first.record.id);
  expect(w.log.filter((r) => r.state === 'arrived')).toHaveLength(2);
});

// ---------------- site times, fix round 1: the shown visit across 9 AM, and Set times that shows what it holds ----------------
// R27: the line, Undo and Left are about the CURRENT shift when it has any arrived / left / typed row at the site; else the shift
// before when that holds a standing mark; the Site card and the BT post stay on the current shift. At 9:10 AM on 10/3 the shift
// is day-2026-10-03 and the shift before is night-2026-10-02 (timesWorld's storm began at 6 AM on 10/3, so the night is its first).
const NINE_TEN = '2026-10-03T09:10:00-08:00', NINE_THIRTY = '2026-10-03T09:30:00-08:00';
const setPhoneClock = (page, iso) => page.clock.setSystemTime(new Date(iso));

test('site times: across 9 AM the night crew keeps its line, Undo and Left; a Left closes the night visit; an Arrived starts the day', async ({ page }) => {
  const w = timesWorld(); w.clock = tAt('08:30:00');
  const calls = await openStorm(page, w, { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await arrivedBtn(page, 'S1').click();
  await expect(timesLine(page, 'S1')).toHaveText('In 8:30 AM · Out');
  // 9:10 AM: the day shift has no row at PAC, the night has a standing Arrived: the night's visit is still the one shown.
  w.clock = tAt('09:10:00');
  await setPhoneClock(page, NINE_TEN);
  await pollNow(page);
  await expect(timesLine(page, 'S1')).toHaveText('Night of 10/2: In 8:30 AM · Out');
  await expect(markUndoBtn(page, 'S1', 'arrived')).toBeVisible();
  await expect(leftBtn(page, 'S1')).toBeVisible();
  await expect(arrivedBtn(page, 'S1')).toBeVisible();   // R32: an open earlier visit also offers Arrived
  // Left: a plain siteMark (the phone does not choose the shift); the server files it in the night. The visit is closed:
  // Arrived again (a new visit) and the Undo of the Left, and no Left.
  await leftBtn(page, 'S1').click();
  const sent = siteActionCalls(calls, 'siteMark');
  expect(Object.keys(sent[1].body).sort()).toEqual(['action', 'kind', 'site_id', 'token']);
  expect(sent[1].body.kind).toBe('left');
  await expect(timesLine(page, 'S1')).toHaveText('Night of 10/2: In 8:30 AM · Out 9:10 AM');
  expect((await phoneState(page)).log.map((r) => [r.state, r.shift_id])).toEqual([['arrived', 'night-2026-10-02'], ['left', 'night-2026-10-02']]);
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await expect(markUndoBtn(page, 'S1', 'left')).toBeVisible();
  await expect(leftBtn(page, 'S1')).toHaveCount(0);
  await expect(markUndoBtn(page, 'S1', 'arrived')).toHaveCount(0);
  // Arrived: a new visit in the day shift, shown with no label.
  w.clock = tAt('09:12:00');
  await arrivedBtn(page, 'S1').click();
  await expect(timesLine(page, 'S1')).toHaveText('In 9:12 AM · Out');
  expect((await phoneState(page)).log[2]).toMatchObject({ state: 'arrived', shift_id: 'day-2026-10-03' });
  await expect(markUndoBtn(page, 'S1', 'arrived')).toBeVisible();
  await expect(leftBtn(page, 'S1')).toBeVisible();
});

test('site times: an Undo of the night\'s Arrived at 9:05 AM works and the row comes back in the night', async ({ page }) => {
  const w = timesWorld(); w.clock = tAt('08:30:00');
  const calls = await openStorm(page, w, { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await arrivedBtn(page, 'S1').click();
  await expect(timesLine(page, 'S1')).toHaveText('In 8:30 AM · Out');
  w.clock = tAt('09:05:00');
  await setPhoneClock(page, '2026-10-03T09:05:00-08:00');
  await pollNow(page);
  await expect(timesLine(page, 'S1')).toHaveText('Night of 10/2: In 8:30 AM · Out');
  await markUndoBtn(page, 'S1', 'arrived').click();
  expect(siteActionCalls(calls, 'undoSiteMark')[0].body).toMatchObject({ site_id: 'S1', kind: 'arrived' });
  await expect(timesLine(page, 'S1')).toHaveCount(0);
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  expect((await phoneState(page)).log[1]).toMatchObject({ state: 'arrived_undone', shift_id: 'night-2026-10-02' });
});

test('site times: an earlier closed visit offers Arrived and the Undo of its Left, never Left; the Site card stays on the current shift', async ({ page }) => {
  // Seeded at PAC in the night: Arrived 8:30 (seq 1), Left 9:00 (seq 2). It is 9:30 AM (the day shift, no row of its own yet).
  const w = timesWorld(); w.clock = tAt('09:30:00');
  w.log = [seedMark(1, 'arrived', { at: tAt('08:30:00') }), seedMark(2, 'left', { at: tAt('08:59:00') })];
  await openStorm(page, w, { token: 'tok-matt', clockAt: NINE_THIRTY });
  await openRoute(page, 'R1');
  await expect(timesLine(page, 'S1')).toHaveText('Night of 10/2: In 8:30 AM · Out 8:59 AM');
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await expect(markUndoBtn(page, 'S1', 'left')).toBeVisible();
  await expect(leftBtn(page, 'S1')).toHaveCount(0);
  // The card reads the DAY shift: nothing there but a walk tap at 9:20.
  await openCard(page, 'S1');
  await expect(page.locator('#vc_start')).toHaveText('—');
  await page.click('#dlgClose');
  w.log.push(logRow(3, 'S1', 'Z1', 'cleared', 'Alex Test', { shift_id: 'day-2026-10-03', at: tAt('09:20:00') }));
  await pollNow(page);
  await openCard(page, 'S1');
  await expect(page.locator('#vc_start')).toHaveText('9:20 AM');
  await expect(timesLine(page, 'S1')).toHaveText('Night of 10/2: In 8:30 AM · Out 8:59 AM');   // a walk tap is not a mark
});

test('site times: a typed-only earlier shift offers Arrived and no Left; the long typed name wraps at 320 px with the label', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const w = timesWorld(); w.clock = tAt('09:30:00');
  w.log = [seedMark(1, 'typed', { time_in: '2026-10-03T02:55', time_out: '2026-10-03T06:05', by_name: 'Matthew Longname-Jones', at: tAt('09:00:00') })];
  await openStorm(page, w, { token: 'tok-matt', clockAt: NINE_THIRTY });
  await openRoute(page, 'R1');
  await expect(timesLine(page, 'S1')).toHaveText('Night of 10/2: In 2:55 AM (typed by Matthew Longname-Jones) · Out 6:05 AM (typed by Matthew Longname-Jones)');
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await expect(leftBtn(page, 'S1')).toHaveCount(0);
  await expect(page.locator('[data-markundo]')).toHaveCount(0);
  const r = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('[data-shiftsite="S1"] [data-arrived], [data-shiftsite="S1"] [data-settimes], [data-shiftsite="S1"] [id^="siteTimes-"]'));
    return { scroll: document.documentElement.scrollWidth, boxes: els.map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)]; }), n: els.length };
  });
  expect(r.n).toBe(3);
  expect(r.scroll).toBeLessThanOrEqual(320);
  for (const [l, rt] of r.boxes) { expect(l).toBeGreaterThanOrEqual(0); expect(rt).toBeLessThanOrEqual(320); }
});

test('site times: two storms that share a night never show each other\'s marks', async ({ page }) => {
  const w = timesWorld();
  w.clock = tAt('03:02:11');
  w.storms = [{ id: 'ST-0', seq: 1, kind: 'start', storm_id: 'ST-0', at: '2026-10-02T21:00:00.000-08:00', by_name: 'Matthew' },
    { id: 'ST-0e', seq: 2, kind: 'end', storm_id: 'ST-0', at: '2026-10-02T23:00:00.000-08:00', by_name: 'Matthew' },
    { ...START_ROW, id: 'ST-1', seq: 3, storm_id: 'ST-1' }];
  w.log = [logRow(1, 'S1', '*', 'arrived', 'Alex Test', { storm_id: 'ST-0', at: '2026-10-02T22:00:00.000-08:00' })];
  await openStorm(page, w);
  await expect(arrivedBtn(page, 'S1')).toBeVisible();   // ST-0's Arrived is not this storm's
  await expect(timesLine(page, 'S1')).toHaveCount(0);
  await expect(page.locator('[data-markundo]')).toHaveCount(0);
  await arrivedBtn(page, 'S1').click();
  await expect(timesLine(page, 'S1')).toHaveText('In 3:02 AM · Out');
  expect(w.log.filter((r) => r.state === 'arrived').map((r) => r.storm_id)).toEqual(['ST-0', 'ST-1']);
});

test('site times: two people tapping Arrived leave one row, and the second phone shows the first person\'s time', async ({ page, browser }) => {
  const w = timesWorld(); w.clock = tAt('03:02:11');
  await openStorm(page, w);   // Jordan
  const ctx2 = await browser.newContext({ timezoneId: 'America/Anchorage', viewport: { width: 390, height: 844 } });
  const p2 = await ctx2.newPage();
  try {
    await openStorm(p2, w, { token: 'tok-alex' });   // Alex, the lead
    await expect(arrivedBtn(p2, 'S1')).toBeVisible();
    await arrivedBtn(page, 'S1').click();
    await expect(timesLine(page, 'S1')).toHaveText('In 3:02 AM · Out');
    w.clock = tAt('03:05:30');
    await arrivedBtn(p2, 'S1').click();   // his phone has not polled: it still offers Arrived
    await expect(timesLine(p2, 'S1')).toHaveText('In 3:02 AM · Out');   // the standing row answered: the first tap wins
    await expect(markUndoBtn(p2, 'S1', 'arrived')).toBeVisible();
    await expect(leftBtn(p2, 'S1')).toBeVisible();
    expect(w.log.filter((r) => r.state === 'arrived')).toHaveLength(1);
  } finally { await ctx2.close(); }
});

test('site times: a tap whose reply was lost shows Not saved with Retry, and Retry leaves ONE row (R29)', async ({ page }) => {
  const w = timesWorld(); w.clock = tAt('03:02:11');
  const f = fakeSnow(w);
  let drop = true;
  // The first siteMark REACHES the server (the row is written) and its reply is lost.
  const calls = await open(page, { token: 'tok-jordan', snow: f, clockAt: STORM_CLOCK, abortIf: (b) => { if (drop && b.action === 'siteMark') { drop = false; f(b); return true; } return false; } });
  await page.click('nav [data-tab="storm"]');
  await arrivedBtn(page, 'S1').click();
  await expect(page.locator('[data-markrow="S1"] .walk-fail')).toContainText('Not saved: no signal');
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await expect(timesLine(page, 'S1')).toHaveCount(0);
  expect(w.log.filter((r) => r.state === 'arrived')).toHaveLength(1);   // it landed
  await page.locator('[data-retry="mark:S1"]').click();
  await expect(timesLine(page, 'S1')).toHaveText('In 3:02 AM · Out');
  expect(w.log.filter((r) => r.state === 'arrived')).toHaveLength(1);
  expect((await phoneState(page)).log).toHaveLength(1);
  expect(siteActionCalls(calls, 'siteMark')).toHaveLength(2);
});

// Set times. settimesWorld: the storm began at 3 AM on 10/2 (the night of 10/1); now is 7:50 AM on 10/3 (the night of 10/2).
test('site times: Set times for a shift that is neither current nor shown stays open, says Saved, and shows what it holds', async ({ page }) => {
  const calls = await openStorm(page, settimesWorld(), { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await openSetTimes(page, 'S1');
  await expect(page.locator('#st_held')).toHaveText('Held: nothing yet');
  await page.selectOption('#st_shift', 'night-2026-10-01');
  await page.fill('#st_in', '23:50');
  await page.fill('#st_out', '00:20');
  await expect(page.locator('#st_in_day')).toHaveText('on 10/1');     // 11:50 PM: the evening, the shift's own date
  await expect(page.locator('#st_out_day')).toHaveText('on 10/2');    // 12:20 AM: the day after; finish after start
  await page.click('#st_save');
  await expect(page.locator('#st_saved')).toHaveText('Saved');
  await expect(page.locator('#dlg')).toBeVisible();
  expect(siteActionCalls(calls, 'typeSiteTimes')[0].body).toMatchObject({ site_id: 'S1', shift_id: 'night-2026-10-01', time_in: '2026-10-01T23:50', time_out: '2026-10-02T00:20' });
  await expect(page.locator('#st_held')).toHaveText('Held: In 11:50 PM (typed by Matthew) · Out 12:20 AM (typed by Matthew)');
  await expect(page.locator('#st_in')).toHaveValue('');
  await expect(page.locator('#st_out')).toHaveValue('');
  await expect(page.locator('#st_save')).toBeEnabled();
  await expect(timesLine(page, 'S1')).toHaveCount(0);   // the tab's line is the current shift's: nothing there
  // The Held line follows the shift picked.
  await page.selectOption('#st_shift', 'night-2026-10-02');
  await expect(page.locator('#st_held')).toHaveText('Held: nothing yet');
  await page.selectOption('#st_shift', 'night-2026-10-01');
  await expect(page.locator('#st_held')).toContainText('In 11:50 PM');
  // Reopened, the shift is the one last saved.
  await page.click('#dlgClose');
  await openSetTimes(page, 'S1');
  await expect(page.locator('#st_shift')).toHaveValue('night-2026-10-01');
});

test('site times: Set times at 9:30 AM for the night just ended closes and the line carries the night\'s label', async ({ page }) => {
  const w = timesWorld(); w.clock = tAt('09:30:00');
  const calls = await openStorm(page, w, { token: 'tok-matt', clockAt: NINE_THIRTY });
  await openRoute(page, 'R1');
  await openSetTimes(page, 'S1');
  expect(await page.locator('#st_shift option').allTextContents()).toEqual(['Day of 10/3', 'Night of 10/2']);
  await expect(page.locator('#st_shift')).toHaveValue('day-2026-10-03');   // the shown visit: the current shift
  await page.selectOption('#st_shift', 'night-2026-10-02');
  await page.fill('#st_in', '02:55');
  await page.click('#st_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(siteActionCalls(calls, 'typeSiteTimes')[0].body).toMatchObject({ shift_id: 'night-2026-10-02', time_in: '2026-10-03T02:55', time_out: '' });
  await expect(timesLine(page, 'S1')).toHaveText('Night of 10/2: In 2:55 AM (typed by Matthew) · Out');
});

test('site times: Set times on a day shift sends the shift date for both, and a flipped date is the date sent', async ({ page }) => {
  const calls = await openStorm(page, settimesWorld(), { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await openSetTimes(page, 'S1');
  await page.selectOption('#st_shift', 'day-2026-10-02');
  await page.fill('#st_in', '09:15');
  await page.fill('#st_out', '16:30');
  await page.click('#st_save');
  expect(siteActionCalls(calls, 'typeSiteTimes')[0].body).toMatchObject({ shift_id: 'day-2026-10-02', time_in: '2026-10-02T09:15', time_out: '2026-10-02T16:30' });
  // The night of 10/2: Out 06:05 reads on 10/3; a flip makes it 10/2; a new time derives it again; flip again and Save sends the button's date.
  await openSetTimes(page, 'S1');
  await page.selectOption('#st_shift', 'night-2026-10-02');
  await page.fill('#st_out', '06:05');
  await expect(page.locator('#st_out_day')).toHaveText('on 10/3');
  await page.click('#st_out_day');
  await expect(page.locator('#st_out_day')).toHaveText('on 10/2');
  await page.fill('#st_out', '06:06');
  await expect(page.locator('#st_out_day')).toHaveText('on 10/3');   // re-derived: the flip held only until the time changed
  await page.click('#st_out_day');
  await expect(page.locator('#st_out_day')).toHaveText('on 10/2');
  await page.click('#st_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(siteActionCalls(calls, 'typeSiteTimes')[1].body).toMatchObject({ shift_id: 'night-2026-10-02', time_in: '', time_out: '2026-10-02T06:06' });
});

test('site times: a Set times that never reached the server shows no signal, keeps the dialog and the values, and Save again works', async ({ page }) => {
  let drop = true;
  const w = settimesWorld();
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: STORM_CLOCK, abortIf: (b) => { if (drop && b.action === 'typeSiteTimes') { drop = false; return true; } return false; } });
  await page.click('nav [data-tab="storm"]');
  await openRoute(page, 'R1');
  await openSetTimes(page, 'S1');
  await page.fill('#st_in', '02:55');
  await page.click('#st_save');
  await expect(page.locator('#st_err')).toHaveText('Not saved: no signal');
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#st_in')).toHaveValue('02:55');
  await expect(page.locator('#st_in_day')).toHaveText('on 10/3');
  await expect(page.locator('#st_save')).toBeEnabled();
  await page.click('#st_save');
  await expect(page.locator('#dlg')).toBeHidden();
  await expect(timesLine(page, 'S1')).toHaveText('In 2:55 AM (typed by Matthew) · Out');
  expect(siteActionCalls(calls, 'typeSiteTimes')).toHaveLength(2);
});

test('site times: Spanish for the earlier-visit label, Held, nothing yet and Saved', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await openStorm(page, settimesWorld(), { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await openSetTimes(page, 'S1');
  await expect(page.locator('#st_held')).toHaveText('Registrado: nada todavía');
  await page.selectOption('#st_shift', 'night-2026-10-01');
  await page.fill('#st_in', '23:50');
  await page.click('#st_save');
  await expect(page.locator('#st_saved')).toHaveText('Guardado');
  await expect(page.locator('#st_held')).toHaveText('Registrado: Entrada 11:50 PM (escrito por Matthew) · Salida');
});

test('site times: Spanish for the label of an earlier visit', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  const w = timesWorld(); w.clock = tAt('09:30:00');
  w.log = [seedMark(1, 'arrived', { at: tAt('08:30:00') })];
  await openStorm(page, w, { token: 'tok-matt', clockAt: NINE_THIRTY });
  await openRoute(page, 'R1');
  await expect(timesLine(page, 'S1')).toHaveText('Noche del 10/2: Entrada 8:30 AM · Salida');
});

// ---- fix round 2: R31 (a typed start in the current shift keeps a Left there), R32 (an earlier open visit also offers Arrived), N4 ----
test('the fake: a Left stays in the current shift when the dispatcher typed that shift\'s start (R31)', async () => {
  const w = timesWorld(), f = fakeSnow(w);
  w.clock = AT('08:30');
  asTok(f, 'tok-jordan', { action: 'siteMark', kind: 'arrived', site_id: 'S1' });   // the night's Arrived, never closed
  w.clock = AT('09:40');
  expect(asTok(f, 'tok-matt', { action: 'typeSiteTimes', site_id: 'S1', shift_id: 'day-2026-10-03', time_in: '2026-10-03T09:15', time_out: '' }).ok).toBe(true);
  const left = asTok(f, 'tok-jordan', { action: 'siteMark', kind: 'left', site_id: 'S1' });
  expect(left.record).toMatchObject({ state: 'left', shift_id: 'day-2026-10-03' });
  // Another storm's typed start does not count: S2 has only ST-0's typed row in the day, and no Arrived anywhere.
  const w2 = timesWorld(), g = fakeSnow(w2);
  w2.clock = AT('08:30');
  asTok(g, 'tok-jordan', { action: 'siteMark', kind: 'arrived', site_id: 'S1' });
  w2.log.push(logRow(9, 'S1', '*', 'typed', 'Matthew', { storm_id: 'ST-0', shift_id: 'day-2026-10-03', time_in: '2026-10-03T09:15', time_out: '' }));
  w2.clock = AT('09:40');
  expect(asTok(g, 'tok-jordan', { action: 'siteMark', kind: 'left', site_id: 'S1' }).record.shift_id).toBe('night-2026-10-02');
});

test('site times: a Left after a typed day start stays in the day, and the night\'s open Arrived is untouched (R31)', async ({ page }) => {
  // Night Arrived 8:30 AM never closed; the dispatcher typed a day start 9:15 AM; Jordan taps Left at 9:40 AM.
  const NINE_FORTY = '2026-10-03T09:40:00-08:00';
  const w = timesWorld(); w.clock = tAt('09:40:00');
  w.log = [seedMark(1, 'arrived', { at: tAt('08:30:00') }),
    seedMark(2, 'typed', { shift_id: 'day-2026-10-03', time_in: '2026-10-03T09:15', time_out: '', by_name: 'Matthew', at: tAt('09:30:00') })];
  await openStorm(page, w, { clockAt: NINE_FORTY });
  await page.click('#otherRoutes');
  await expect(timesLine(page, 'S1')).toHaveText('In 9:15 AM (typed by Matthew) · Out');
  await expect(leftBtn(page, 'S1')).toBeVisible();
  await leftBtn(page, 'S1').click();
  await expect(timesLine(page, 'S1')).toHaveText('In 9:15 AM (typed by Matthew) · Out 9:40 AM');
  expect((await phoneState(page)).log.filter((r) => r.state === 'left')).toMatchObject([{ shift_id: 'day-2026-10-03' }]);
});

test('site times: an earlier OPEN visit offers Undo, Left and Arrived; Arrived starts the day\'s own visit and leaves the night alone (R32)', async ({ page }) => {
  const w = timesWorld(); w.clock = tAt('11:00:00');
  w.log = [seedMark(1, 'arrived', { at: tAt('08:30:00') })];
  await openStorm(page, w, { token: 'tok-matt', clockAt: '2026-10-03T11:00:00-08:00' });
  await openRoute(page, 'R1');
  await expect(timesLine(page, 'S1')).toHaveText('Night of 10/2: In 8:30 AM · Out');
  await expect(markUndoBtn(page, 'S1', 'arrived')).toBeVisible();
  await expect(leftBtn(page, 'S1')).toBeVisible();
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await arrivedBtn(page, 'S1').click();
  await expect(timesLine(page, 'S1')).toHaveText('In 11:00 AM · Out');
  const log = (await phoneState(page)).log;
  expect(log.map((r) => [r.state, r.shift_id])).toEqual([['arrived', 'night-2026-10-02'], ['arrived', 'day-2026-10-03']]);
  expect(w.log.filter((r) => r.state === 'left' || r.state.endsWith('_undone'))).toEqual([]);   // the night's Arrived: still standing, no Left
});

test('site times: the three buttons of an earlier open visit stay on screen at 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const w = timesWorld(); w.clock = tAt('11:00:00');
  w.log = [seedMark(1, 'arrived', { at: tAt('08:30:00') })];
  await openStorm(page, w, { token: 'tok-matt', clockAt: '2026-10-03T11:00:00-08:00' });
  await openRoute(page, 'R1');
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  const r = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('[data-shiftsite="S1"] [data-arrived], [data-shiftsite="S1"] [data-left], [data-shiftsite="S1"] [data-markundo], [data-shiftsite="S1"] [data-settimes]'));
    return { scroll: document.documentElement.scrollWidth, n: els.length, boxes: els.map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)]; }) };
  });
  expect(r.n).toBe(4);   // Undo, Left, Arrived, Set times
  expect(r.scroll).toBeLessThanOrEqual(320);
  for (const [l, rt] of r.boxes) { expect(l).toBeGreaterThanOrEqual(0); expect(rt).toBeLessThanOrEqual(320); }
});

test('site times: a Set times box whose value was set with no input event still sends a real date (N4)', async ({ page }) => {
  const calls = await openStorm(page, settimesWorld(), { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await openSetTimes(page, 'S1');
  await page.evaluate(() => { document.getElementById('st_in').value = '02:55'; });   // no input / change event
  await page.click('#st_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(siteActionCalls(calls, 'typeSiteTimes')[0].body).toMatchObject({ shift_id: 'night-2026-10-02', time_in: '2026-10-03T02:55', time_out: '' });
});

// ---------------- shift times: Start shift / End shift on Tonight, each person's line on the Board, Set shift (times plan, Task 10) ----------------
// Fixture (shiftWorld): the Clock tab is empty and no storm is open (a shift needs none). Alex (C01) leads R1, Jordan (C03) and Casey (C04) are
// members, so a tap by anyone on R1 covers THREE people. R2 has nobody. The fake stamps a row at w.clock (3:05 AM on 10/3 unless a test says
// otherwise), the phone's own clock is STORM_CLOCK (7:30 AM), and the shift now is night-2026-10-02 until 9 AM.
const shiftWorld = () => {
  const w = timesWorld(); w.clockRows = []; w.storms = []; w.clock = tAt('03:05:00');
  w.crew.push({ id: 'C04', name: 'Casey Third', phone: '555-0104', is_lead: false, rev: 1, profile_id: '5' });
  w.moves.push({ id: 'M3', at: '2026-10-01T17:00:00.000-08:00', worker: 'C04', to_route: 'R1', role: 'member' });
  w.posts = [{ ...POST, shift: 'night-2026-10-02', people: { ...POST.people, C04: { name: 'Casey Third', phone: '555-0104', shifts: { night: 0, day: 0 } } },
    routes: [{ id: 'R2', name: 'N2', sites: [{ id: 'S2', name: 'TUDOR-TRANSIT' }], lead: null, members: [] },
      { id: 'R1', name: 'N1', sites: [{ id: 'S1', name: 'PAC' }], lead: 'C01', members: ['C03', 'C04'] }] }];
  return w;
};
const NIGHT = 'night-2026-10-02', DAYSHIFT = 'day-2026-10-03';
// An evening is still the day shift until Matt logs night_on (shiftlog.js shiftFor): the 8 PM tests log it at 7:30 PM.
const nightOn = () => [{ id: 'ST-9', seq: 1, kind: 'night_on', storm_id: 'ST-1', at: '2026-10-02T19:30:00.000-08:00', by_name: 'Matthew' }];
const openShift = (page, w, o = {}) => open(page, { token: o.token || 'tok-jordan', snow: fakeSnow(w, o.fake), clockAt: o.clockAt || STORM_CLOCK, delay: o.delay, abortIf: o.abortIf, hangIf: o.hangIf });
const shiftLine = (page) => page.locator('#shiftLine');
const clockLine = (page, id) => page.locator('[data-clock="' + id + '"]');
const clockCalls = (calls, action) => calls.filter((c) => c.body.action === action);
const goBoard = async (page) => { await page.click('nav [data-tab="board"]'); await expect(page.locator('#post')).toBeVisible(); };
const openSetShift = async (page, id) => { await page.locator('[data-setshift="' + id + '"]').click(); await expect(page.locator('#ss_save')).toBeVisible(); };
const kindsOf = async (page) => (await phoneState(page)).clock.map((r) => [r.kind, r.shift_id]);

test('shift times: a crew member on a route taps Start with no storm open, then End; the line and the count come from the rows', async ({ page }) => {
  const w = shiftWorld();
  const calls = await openShift(page, w);
  await expect(page.locator('#shiftcard')).toBeVisible();
  await expect(page.locator('#shiftStart')).toBeVisible();
  await expect(page.locator('#shiftEnd')).toHaveCount(0);   // nobody to end yet
  await expect(page.locator('#shiftUndo')).toHaveCount(0);
  await expect(shiftLine(page)).toHaveText('');
  await page.click('#shiftStart');
  await expect(shiftLine(page)).toHaveText('On the clock since 3:05 AM');
  await expect(page.locator('#shiftNote')).toHaveText('Started for 3 people');   // `written`: Jordan, Alex and Casey
  await expect(page.locator('#shiftStart')).toHaveCount(0);
  await expect(page.locator('#shiftEnd')).toBeVisible();
  await expect(page.locator('#shiftUndo')).toHaveText('Undo start');
  // The request names the kind and nothing that names a person, a time or a route; three rows were written, the phone holds its own.
  const sent = clockCalls(calls, 'clockTap');
  expect(sent).toHaveLength(1);
  expect(Object.keys(sent[0].body).sort()).toEqual(['action', 'kind', 'token']);
  expect(sent[0].body.kind).toBe('start');
  expect(w.clockRows.map((r) => r.crew_id).sort()).toEqual(['C01', 'C03', 'C04']);
  expect(await kindsOf(page)).toEqual([['start', NIGHT]]);
  expect((await phoneState(page)).clock.map((r) => r.crew_id)).toEqual(['C03']);
  w.clock = tAt('08:40:00');
  await page.click('#shiftEnd');
  await expect(shiftLine(page)).toHaveText('Ended 8:40 AM');
  await expect(page.locator('#shiftNote')).toHaveText('Ended for 3 people');
  await expect(page.locator('#shiftEnd')).toHaveCount(0);
  await expect(page.locator('#shiftStart')).toHaveCount(0);   // started and ended in this shift: the server writes nothing more
  await expect(page.locator('#shiftUndo')).toHaveText('Undo end');
  expect(clockCalls(calls, 'clockTap')[1].body.kind).toBe('end');
  expect(await kindsOf(page)).toEqual([['start', NIGHT], ['end', NIGHT]]);
});

test('shift times: a person the fresh Post does not list sees the card with no buttons and is told to ask the dispatcher', async ({ page }) => {
  const w = shiftWorld();
  w.posts[0].routes[1].members = ['C04'];   // Jordan is on no route
  w.moves = w.moves.filter((m) => m.worker !== 'C03');
  const calls = await openShift(page, w);
  await expect(page.locator('#shiftcard')).toBeVisible();
  await expect(page.locator('#shiftcard')).toContainText('Ask the dispatcher to put you on a route.');
  await expect(page.locator('#shiftStart')).toHaveCount(0);
  await expect(page.locator('#shiftEnd')).toHaveCount(0);
  await expect(page.locator('#shiftUndo')).toHaveCount(0);
  await expect(page.locator('#shiftcard button')).toHaveCount(0);
  expect(clockCalls(calls, 'clockTap')).toHaveLength(0);
});

test('shift times: with no fresh Post the phone offers Start and the server decides by the Board; a refusal shows its words and changes nothing', async ({ page }) => {
  const w = shiftWorld();
  w.posts = [];
  w.moves = w.moves.filter((m) => m.worker !== 'C03');   // the Board has Jordan on no route
  const calls = await openShift(page, w);
  await expect(page.locator('#shiftStart')).toBeVisible();
  await expect(page.locator('#shiftcard')).not.toContainText('Ask the dispatcher');
  await page.click('#shiftStart');
  await expect(page.locator('#shiftcard .err')).toContainText('Not saved: The dispatcher has not placed you on a route');
  await expect(page.locator('#shiftcard [data-clockretry]')).toHaveCount(0);   // refused again however often it is sent
  await expect(shiftLine(page)).toHaveText('');
  await expect(page.locator('#shiftStart')).toBeVisible();
  expect((await phoneState(page)).clock).toHaveLength(0);
  expect(w.clockRows).toHaveLength(0);
  const sent = clockCalls(calls, 'clockTap');
  expect(sent).toHaveLength(1);
  expect(Object.keys(sent[0].body).sort()).toEqual(['action', 'kind', 'token']);   // a route the phone only guessed is never sent
});

test('shift times: with no Post at all a person on the Board starts their crew, and the card reads the same', async ({ page }) => {
  const w = shiftWorld();
  w.posts = [];
  await openShift(page, w);
  await page.click('#shiftStart');
  await expect(shiftLine(page)).toHaveText('On the clock since 3:05 AM');
  expect(w.clockRows).toHaveLength(3);
});

test('shift times: across 9 AM the night crew keeps its card with the night\'s label; End files in the night; Start begins the day (the 9 AM walk)', async ({ page }) => {
  const w = shiftWorld(); w.clock = '2026-10-02T20:00:00.000-08:00'; w.storms = nightOn();
  await openShift(page, w, { clockAt: '2026-10-02T20:00:00-08:00' });
  await page.click('#shiftStart');
  await expect(shiftLine(page)).toHaveText('On the clock since 8:00 PM');
  // 9:10 AM: the day shift has no row of Jordan's, the night has a standing Start: the night's card, with its label, End and Undo.
  w.clock = tAt('09:10:00');
  await setPhoneClock(page, NINE_TEN);
  await pollNow(page);
  await expect(shiftLine(page)).toHaveText('Night of 10/2: On the clock since 8:00 PM');
  await expect(page.locator('#shiftEnd')).toBeVisible();
  await expect(page.locator('#shiftUndo')).toHaveText('Undo start');
  await expect(page.locator('#shiftStart')).toHaveCount(0);   // the night is still open: End it first
  // End: the row is in the NIGHT; the card reads the night's Ended line and offers a new Start and the Undo of the End.
  w.clock = tAt('09:12:00');
  await page.click('#shiftEnd');
  await expect(shiftLine(page)).toHaveText('Night of 10/2: Ended 9:12 AM');
  expect((await phoneState(page)).clock.map((r) => [r.kind, r.shift_id])).toEqual([['start', NIGHT], ['end', NIGHT]]);
  await expect(page.locator('#shiftStart')).toBeVisible();
  await expect(page.locator('#shiftUndo')).toHaveText('Undo end');
  await expect(page.locator('#shiftEnd')).toHaveCount(0);
  // Start: a new shift in the day, shown with no label.
  w.clock = tAt('09:15:00');
  await page.click('#shiftStart');
  await expect(shiftLine(page)).toHaveText('On the clock since 9:15 AM');
  expect((await phoneState(page)).clock.map((r) => [r.kind, r.shift_id])).toEqual([['start', NIGHT], ['end', NIGHT], ['start', DAYSHIFT]]);
  await expect(page.locator('#shiftEnd')).toBeVisible();
  await expect(page.locator('#shiftUndo')).toHaveText('Undo start');
});

test('shift times: an Undo at 9:05 AM of a Start tapped at 8:55 AM works, and the undo row is filed in the night', async ({ page }) => {
  const w = shiftWorld(); w.clock = tAt('08:55:00');
  const calls = await openShift(page, w, { clockAt: '2026-10-03T08:55:00-08:00' });
  await page.click('#shiftStart');
  await expect(shiftLine(page)).toHaveText('On the clock since 8:55 AM');
  w.clock = tAt('09:05:00');
  await setPhoneClock(page, '2026-10-03T09:05:00-08:00');
  await pollNow(page);
  await expect(shiftLine(page)).toHaveText('Night of 10/2: On the clock since 8:55 AM');
  await page.click('#shiftUndo');
  expect(clockCalls(calls, 'clockUndo')[0].body).toMatchObject({ kind: 'start' });
  expect(Object.keys(clockCalls(calls, 'clockUndo')[0].body).sort()).toEqual(['action', 'kind', 'token']);
  await expect(shiftLine(page)).toHaveText('');
  await expect(page.locator('#shiftStart')).toBeVisible();
  await expect(page.locator('#shiftUndo')).toHaveCount(0);
  expect(await kindsOf(page)).toEqual([['start', NIGHT], ['start_undone', NIGHT]]);
  await expect(page.locator('#shiftNote')).toHaveText('Start taken back for 3 people');
});

test('shift times: a second phone on the route tapping Start a minute later writes nothing and shows the FIRST start', async ({ page, browser }) => {
  const w = shiftWorld();
  await openShift(page, w);   // Jordan
  const ctx2 = await browser.newContext({ timezoneId: 'America/Anchorage', viewport: { width: 390, height: 844 } });
  const p2 = await ctx2.newPage();
  try {
    await openShift(p2, w, { token: 'tok-alex' });   // Alex, the lead
    await expect(p2.locator('#shiftStart')).toBeVisible();
    w.clock = tAt('03:02:11');
    await page.click('#shiftStart');
    await expect(shiftLine(page)).toHaveText('On the clock since 3:02 AM');
    w.clock = tAt('03:03:30');
    await p2.click('#shiftStart');   // his phone has not polled: it still offers Start
    await expect(p2.locator('#shiftNote')).toHaveText('Nothing to change: it was already recorded');
    await expect(p2.locator('#shiftLine')).toHaveText('On the clock since 3:02 AM');   // read back from the rows: the first start wins
    await expect(p2.locator('#shiftEnd')).toBeVisible();
    expect(w.clockRows).toHaveLength(3);
    expect(w.clockRows.every((r) => r.at === tAt('03:02:11'))).toBe(true);
  } finally { await ctx2.close(); }
});

test('shift times: with an End standing there is no Undo of the Start; taking the End back brings End and Undo of the Start (R2)', async ({ page }) => {
  const w = shiftWorld(); w.clock = tAt('03:00:00');
  const calls = await openShift(page, w);
  await page.click('#shiftStart');
  await expect(shiftLine(page)).toHaveText('On the clock since 3:00 AM');
  w.clock = tAt('08:00:00');
  await page.click('#shiftEnd');
  await expect(shiftLine(page)).toHaveText('Ended 8:00 AM');
  await expect(page.locator('#shiftUndo')).toHaveCount(1);
  await expect(page.locator('#shiftUndo')).toHaveAttribute('data-kind', 'end');
  await expect(page.locator('#shiftUndo')).toHaveText('Undo end');
  await page.click('#shiftUndo');
  expect(clockCalls(calls, 'clockUndo')[0].body.kind).toBe('end');
  await expect(shiftLine(page)).toHaveText('On the clock since 3:00 AM');
  await expect(page.locator('#shiftEnd')).toBeVisible();
  await expect(page.locator('#shiftUndo')).toHaveAttribute('data-kind', 'start');
  await expect(page.locator('#shiftStart')).toHaveCount(0);
  expect(await kindsOf(page)).toEqual([['start', NIGHT], ['end', NIGHT], ['end_undone', NIGHT]]);
});

test('shift times: a crew phone never draws a teammate\'s name or time on the card, though the dispatcher\'s Board shows them', async ({ page, browser }) => {
  const w = shiftWorld();
  await openShift(page, w);   // Jordan
  await page.click('#shiftStart');
  await expect(shiftLine(page)).toHaveText('On the clock since 3:05 AM');
  expect(w.clockRows).toHaveLength(3);
  await expect(page.locator('#shiftcard').getByText('Alex Test')).toHaveCount(0);
  await expect(page.locator('#shiftcard').getByText('Casey Third')).toHaveCount(0);
  await expect(page.locator('#shiftcard [data-clock]')).toHaveCount(0);
  expect((await phoneState(page)).clock.every((r) => r.crew_id === 'C03')).toBe(true);
  const ctx2 = await browser.newContext({ timezoneId: 'America/Anchorage', viewport: { width: 390, height: 844 } });
  const p2 = await ctx2.newPage();
  try {
    await openShift(p2, w, { token: 'tok-matt' });
    await p2.click('nav [data-tab="board"]');
    await expect(clockLine(p2, 'C01')).toHaveText('On the clock since 3:05 AM');   // the control: the Board does show a teammate
    await expect(clockLine(p2, 'C04')).toHaveText('On the clock since 3:05 AM');
  } finally { await ctx2.close(); }
});

test('shift times: Matt\'s Board lists each placed person\'s line; a route Start covers its crew and names the route', async ({ page }) => {
  const w = shiftWorld();
  const calls = await openShift(page, w, { token: 'tok-matt' });
  await goBoard(page);
  // M3 (final review): a placed person with no times for the shown shift reads "Not started" on the Board (it used to read nothing, which
  // looked like a line that had not loaded). The crew's own card on Tonight is unchanged.
  for (const id of ['C01', 'C03', 'C04']) { await expect(clockLine(page, id)).toHaveText('Not started'); await expect(page.locator('[data-setshift="' + id + '"]')).toBeVisible(); }
  await expect(page.locator('[data-clockstart="R1"]')).toBeVisible();
  await expect(page.locator('[data-clockend="R1"]')).toHaveCount(0);   // nobody is on the clock to end
  await expect(page.locator('[data-clockstart="R2"]')).toHaveCount(0); // R2 has nobody
  await expect(page.locator('[data-clockend="R2"]')).toHaveCount(0);
  await page.locator('[data-clockstart="R1"]').click();
  for (const id of ['C01', 'C03', 'C04']) await expect(clockLine(page, id)).toHaveText('On the clock since 3:05 AM');
  await expect(page.locator('[data-routeclock="R1"]')).toContainText('Started for 3 people');
  await expect(page.locator('[data-clockstart="R1"]')).toHaveCount(0);   // everyone has a start: it would cover nobody
  await expect(page.locator('[data-clockend="R1"]')).toBeVisible();
  const sent = clockCalls(calls, 'clockTap');
  expect(Object.keys(sent[0].body).sort()).toEqual(['action', 'kind', 'route_id', 'token']);
  expect([sent[0].body.kind, sent[0].body.route_id]).toEqual(['start', 'R1']);
  w.clock = tAt('08:40:00');
  await page.locator('[data-clockend="R1"]').click();
  for (const id of ['C01', 'C03', 'C04']) await expect(clockLine(page, id)).toHaveText('Ended 8:40 AM');
  await expect(page.locator('[data-clockend="R1"]')).toHaveCount(0);
  await expect(page.locator('[data-clockstart="R1"]')).toHaveCount(0);
  expect(w.clockRows.map((r) => r.kind)).toEqual(['start', 'start', 'start', 'end', 'end', 'end']);
});

test('shift times: the Board shows only the people the Clock rules would cover: a half-started crew offers both Start and End', async ({ page }) => {
  const w = shiftWorld();
  w.clockRows = [clockRow(1, 'C01', 'Alex Test', NIGHT, 'start', { at: tAt('02:00:00') })];
  await openShift(page, w, { token: 'tok-matt' });
  await goBoard(page);
  await expect(clockLine(page, 'C01')).toHaveText('On the clock since 2:00 AM');
  await expect(clockLine(page, 'C03')).toHaveText('Not started');
  await expect(page.locator('[data-clockstart="R1"]')).toBeVisible();   // Jordan and Casey have no start
  await expect(page.locator('[data-clockend="R1"]')).toBeVisible();     // Alex is open
  await page.locator('[data-clockstart="R1"]').click();
  await expect(page.locator('[data-routeclock="R1"]')).toContainText('Started for 2 people');
  await expect(clockLine(page, 'C01')).toHaveText('On the clock since 2:00 AM');   // his first start stands
  await expect(clockLine(page, 'C03')).toHaveText('On the clock since 3:05 AM');
});

test('shift times: Set shift saves a typed start marked typed, closes when it is the shift the line shows, and sends the person, shift and derived dates', async ({ page }) => {
  const w = shiftWorld();
  const calls = await openShift(page, w, { token: 'tok-matt' });
  await goBoard(page);
  await page.locator('[data-clockstart="R1"]').click();
  await expect(clockLine(page, 'C03')).toHaveText('On the clock since 3:05 AM');
  await openSetShift(page, 'C03');
  await expect(page.locator('#dlg h2')).toContainText('Set shift: Jordan Demo');
  expect(await page.locator('#ss_shift option').evaluateAll((os) => os.map((o) => o.value))).toEqual([NIGHT, 'day-2026-10-02', 'night-2026-10-01', 'day-2026-10-01',
    'night-2026-09-30', 'day-2026-09-30', 'night-2026-09-29', 'day-2026-09-29']);   // the shift now and the seven before it
  await expect(page.locator('#ss_shift')).toHaveValue(NIGHT);   // the shift the line shows
  await expect(page.locator('#ss_held')).toHaveText('Held: In 3:05 AM · Out');
  await expect(page.locator('#ss_in')).toHaveAttribute('type', 'time');
  await page.fill('#ss_in', '02:55');
  await expect(page.locator('#ss_in_day')).toHaveText('on 10/3');
  await page.click('#ss_save');
  await expect(page.locator('#dlg')).toBeHidden();
  const sent = clockCalls(calls, 'typeClock');
  expect(Object.keys(sent[0].body).sort()).toEqual(['action', 'crew_id', 'shift_id', 'time_in', 'time_out', 'token']);
  expect(sent[0].body).toMatchObject({ crew_id: 'C03', shift_id: NIGHT, time_in: '2026-10-03T02:55', time_out: '' });
  await expect(clockLine(page, 'C03')).toHaveText('On the clock since 2:55 AM (typed by Matthew)');   // the typed time wins over the tapped 3:05
  await expect(clockLine(page, 'C01')).toHaveText('On the clock since 3:05 AM');
  // A blank box leaves that side to the tap: only an end typed for Alex, his tapped start stands (the Held line says so).
  w.clock = tAt('08:50:00');   // the server's now, so that 8:00 AM is not in the future
  await openSetShift(page, 'C01');
  await page.fill('#ss_out', '08:00');
  await page.click('#ss_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(clockCalls(calls, 'typeClock')[1].body).toMatchObject({ crew_id: 'C01', time_in: '', time_out: '2026-10-03T08:00' });
  await expect(clockLine(page, 'C01')).toHaveText('Ended 8:00 AM (typed by Matthew)');
  await openSetShift(page, 'C01');
  await expect(page.locator('#ss_held')).toHaveText('Held: In 3:05 AM · Out 8:00 AM (typed by Matthew)');
  await page.click('#dlgClose');
  // An end typed over a typed start: both marked.
  await openSetShift(page, 'C03');
  await page.fill('#ss_out', '08:10');
  await page.click('#ss_save');
  await expect(clockLine(page, 'C03')).toHaveText('Ended 8:10 AM (typed by Matthew) · In 2:55 AM (typed by Matthew)');
});

test('shift times: the date button under a Set shift box is the date sent, flipped or not', async ({ page }) => {
  const w = shiftWorld();
  const calls = await openShift(page, w, { token: 'tok-matt' });
  await goBoard(page);
  await openSetShift(page, 'C03');
  await page.fill('#ss_in', '23:40');
  await expect(page.locator('#ss_in_day')).toHaveText('on 10/2');   // the evening of the night of 10/2
  await page.fill('#ss_out', '02:30');
  await expect(page.locator('#ss_out_day')).toHaveText('on 10/3');
  await page.click('#ss_in_day');   // wrongly read? flip it: the day after
  await expect(page.locator('#ss_in_day')).toHaveText('on 10/3');
  await page.click('#ss_out_day');
  await expect(page.locator('#ss_out_day')).toHaveText('on 10/2');
  await page.click('#ss_out_day');
  await expect(page.locator('#ss_out_day')).toHaveText('on 10/3');
  await page.click('#ss_save');
  // 10/3 23:40 is in the future of the fake's 3:05 AM clock: the server's words stay in the open dialog and nothing is filed
  await expect(page.locator('#ss_err')).toHaveText('A time cannot be in the future');
  expect(clockCalls(calls, 'typeClock')[0].body).toMatchObject({ time_in: '2026-10-03T23:40', time_out: '2026-10-03T02:30' });
  await page.click('#ss_in_day');   // back to 10/2
  await page.click('#ss_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(clockCalls(calls, 'typeClock')[1].body).toMatchObject({ time_in: '2026-10-02T23:40', time_out: '2026-10-03T02:30' });
  // a box set with no input event still sends a real date (the fallback)
  await openSetShift(page, 'C01');
  await page.evaluate(() => { document.getElementById('ss_in').value = '02:55'; });
  await page.click('#ss_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(clockCalls(calls, 'typeClock')[2].body).toMatchObject({ crew_id: 'C01', time_in: '2026-10-03T02:55', time_out: '' });
});

test('shift times: Set shift for a shift outside the two the phone holds stays open, says Saved, and shows what it holds', async ({ page }) => {
  const w = shiftWorld();
  const calls = await openShift(page, w, { token: 'tok-matt' });
  await goBoard(page);
  await openSetShift(page, 'C04');
  await expect(page.locator('#ss_held')).toHaveText('Held: nothing yet');
  await page.selectOption('#ss_shift', 'night-2026-09-29');
  await page.fill('#ss_in', '22:00');
  await page.fill('#ss_out', '05:00');
  await expect(page.locator('#ss_in_day')).toHaveText('on 9/29');
  await expect(page.locator('#ss_out_day')).toHaveText('on 9/30');
  await page.click('#ss_save');
  await expect(page.locator('#ss_saved')).toHaveText('Saved');
  await expect(page.locator('#dlg')).toBeVisible();
  expect(clockCalls(calls, 'typeClock')[0].body).toMatchObject({ crew_id: 'C04', shift_id: 'night-2026-09-29', time_in: '2026-09-29T22:00', time_out: '2026-09-30T05:00' });
  await expect(page.locator('#ss_held')).toHaveText('Held: not shown for a shift this old');   // F4: the phone holds no rows that old, so it does not guess
  await expect(page.locator('#ss_in')).toHaveValue('');
  await expect(page.locator('#ss_save')).toBeEnabled();
  await expect(clockLine(page, 'C04')).toHaveText('Not started');   // the Board line is the shown shift's: nothing there
  await page.selectOption('#ss_shift', NIGHT);
  await expect(page.locator('#ss_held')).toHaveText('Held: nothing yet');
  // Reopened, the shift is the one last saved.
  await page.click('#dlgClose');
  await openSetShift(page, 'C04');
  await expect(page.locator('#ss_shift')).toHaveValue('night-2026-09-29');
  await expect(page.locator('#ss_held')).toHaveText('Held: not shown for a shift this old');
});

test('shift times: a person on no route still has a line and a Set shift in Unassigned', async ({ page }) => {
  const w = shiftWorld();
  w.crew.push({ id: 'C05', name: 'Dana Unplaced', phone: '555-0105', is_lead: false, rev: 1, profile_id: '6' });
  const calls = await openShift(page, w, { token: 'tok-matt' });
  await goBoard(page);
  await expect(page.locator('section:has(h2:text("Unassigned")) [data-setshift="C05"]')).toBeVisible();
  await expect(clockLine(page, 'C05')).toHaveText('');   // M3: only a PLACED person reads "Not started"; an unassigned one has no shift to start
  await openSetShift(page, 'C05');
  await page.fill('#ss_in', '01:00');
  await page.click('#ss_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(clockCalls(calls, 'typeClock')[0].body).toMatchObject({ crew_id: 'C05', shift_id: NIGHT, time_in: '2026-10-03T01:00', time_out: '' });
  await expect(clockLine(page, 'C05')).toHaveText('On the clock since 1:00 AM (typed by Matthew)');
});

test('shift times: the Board at 9:10 AM labels the night\'s lines and still offers End for the crew that is on the clock', async ({ page }) => {
  const w = shiftWorld(); w.clock = '2026-10-02T20:00:00.000-08:00'; w.storms = nightOn();
  await openShift(page, w, { token: 'tok-matt', clockAt: '2026-10-02T20:00:00-08:00' });
  await goBoard(page);
  await page.locator('[data-clockstart="R1"]').click();
  await expect(clockLine(page, 'C03')).toHaveText('On the clock since 8:00 PM');
  w.clock = tAt('09:10:00');
  await setPhoneClock(page, NINE_TEN);
  await pollNow(page);
  for (const id of ['C01', 'C03', 'C04']) await expect(clockLine(page, id)).toHaveText('Night of 10/2: On the clock since 8:00 PM');
  await expect(page.locator('[data-clockend="R1"]')).toBeVisible();
  w.clock = tAt('09:12:00');
  await page.locator('[data-clockend="R1"]').click();
  expect(w.clockRows.filter((r) => r.kind === 'end').map((r) => r.shift_id)).toEqual([NIGHT, NIGHT, NIGHT]);   // R13: the End closes the night
  for (const id of ['C01', 'C03', 'C04']) await expect(clockLine(page, id)).toHaveText('Night of 10/2: Ended 9:12 AM');
});

test('shift times: a double tap on Start sends one request', async ({ page }) => {
  const w = shiftWorld();
  const calls = await openShift(page, w, { delay: { clockTap: 700 } });
  await page.locator('#shiftStart').dblclick();
  await expect(page.locator('#shiftcard')).toHaveAttribute('aria-busy', 'true');
  await expect(shiftLine(page)).toHaveText('On the clock since 3:05 AM');
  await expect(page.locator('#shiftcard')).not.toHaveAttribute('aria-busy', 'true');
  expect(clockCalls(calls, 'clockTap')).toHaveLength(1);
  expect(w.clockRows).toHaveLength(3);
});

test('shift times: a tap whose reply was lost shows Not saved with Retry, and Retry leaves ONE start', async ({ page }) => {
  const w = shiftWorld();
  const f = fakeSnow(w);
  let drop = true;
  // The first clockTap REACHES the server (three rows are written) and its reply is lost.
  const calls = await open(page, { token: 'tok-jordan', snow: f, clockAt: STORM_CLOCK, abortIf: (b) => { if (drop && b.action === 'clockTap') { drop = false; f(b); return true; } return false; } });
  await page.click('#shiftStart');
  await expect(page.locator('#shiftcard .walk-fail')).toContainText('Not saved: no signal');
  await expect(page.locator('#shiftStart')).toBeVisible();
  await expect(shiftLine(page)).toHaveText('');
  expect(w.clockRows).toHaveLength(3);   // it landed
  await page.locator('[data-clockretry="card"]').click();
  await expect(shiftLine(page)).toHaveText('On the clock since 3:05 AM');   // read back from the rows the server already had
  expect(w.clockRows).toHaveLength(3);
  expect((await phoneState(page)).clock.map((r) => r.kind)).toEqual(['start']);
  expect(clockCalls(calls, 'clockTap')).toHaveLength(2);
  await expect(page.locator('#shiftcard .walk-fail')).toHaveCount(0);
});

test('shift times: a Set shift that never reached the server shows no signal, keeps the dialog and the values, and Save again works', async ({ page }) => {
  let drop = true;
  const w = shiftWorld();
  const calls = await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: STORM_CLOCK, abortIf: (b) => { if (drop && b.action === 'typeClock') { drop = false; return true; } return false; } });
  await goBoard(page);
  await openSetShift(page, 'C03');
  await page.fill('#ss_in', '02:55');
  await page.click('#ss_save');
  await expect(page.locator('#ss_err')).toHaveText('Not saved: no signal');
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#ss_in')).toHaveValue('02:55');
  await expect(page.locator('#ss_in_day')).toHaveText('on 10/3');
  await expect(page.locator('#ss_save')).toBeEnabled();
  await page.click('#ss_save');
  await expect(page.locator('#dlg')).toBeHidden();
  await expect(clockLine(page, 'C03')).toHaveText('On the clock since 2:55 AM (typed by Matthew)');
  expect(clockCalls(calls, 'typeClock')).toHaveLength(2);
});

test('shift times: a crew member has no Board and no controls of the dispatcher\'s', async ({ page }) => {
  await openShift(page, shiftWorld());
  await expect(page.locator('nav [data-tab="board"]')).toHaveCount(0);
  await expect(page.locator('[data-clockstart]')).toHaveCount(0);
  await expect(page.locator('[data-clockend]')).toHaveCount(0);
  await expect(page.locator('[data-setshift]')).toHaveCount(0);
  await expect(page.locator('[data-clock]')).toHaveCount(0);
  await expect(page.locator('#shiftStart')).toBeVisible();
});

test('shift times: Spanish for every new word; names stay as typed; the server still gets English', async ({ page, browser }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  const w = shiftWorld();
  const calls = await openShift(page, w);
  await expect(page.locator('#shiftcard h2')).toHaveText('Tu turno');
  await expect(page.locator('#shiftStart')).toHaveText('Empezar turno');
  await page.click('#shiftStart');
  await expect(shiftLine(page)).toHaveText('En turno desde 3:05 AM');
  await expect(page.locator('#shiftNote')).toHaveText('Empezó el turno para 3 personas');
  await expect(page.locator('#shiftEnd')).toHaveText('Terminar turno');
  await expect(page.locator('#shiftUndo')).toHaveText('Deshacer inicio');
  w.clock = tAt('08:40:00');
  await page.click('#shiftEnd');
  await expect(shiftLine(page)).toHaveText('Terminó 8:40 AM');
  await expect(page.locator('#shiftNote')).toHaveText('Terminó el turno para 3 personas');
  await expect(page.locator('#shiftUndo')).toHaveText('Deshacer final');
  expect(clockCalls(calls, 'clockTap').map((c) => c.body.kind)).toEqual(['start', 'end']);
  // Not on a route, and the Board (Matt)
  const ctx2 = await browser.newContext({ timezoneId: 'America/Anchorage', viewport: { width: 390, height: 844 } });
  const p2 = await ctx2.newPage();
  try {
    await p2.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
    const w2 = shiftWorld();
    w2.clockRows = [clockRow(1, 'C01', 'Alex Test', NIGHT, 'start', { at: tAt('02:00:00') })];
    await openShift(p2, w2, { token: 'tok-matt' });
    await p2.click('nav [data-tab="board"]');
    await expect(clockLine(p2, 'C01')).toHaveText('En turno desde 2:00 AM');
    await expect(p2.locator('[data-clockstart="R1"]')).toHaveText('Empezar turno');
    await expect(p2.locator('[data-clockend="R1"]')).toHaveText('Terminar turno');
    await expect(p2.locator('[data-setshift="C01"]')).toHaveText('Poner turno');
    await expect(p2.locator('.clockrow').first().locator('[data-no-es]')).toHaveText('Alex Test');
    await p2.locator('[data-setshift="C01"]').click();
    await expect(p2.locator('#dlg h2')).toContainText('Poner turno: Alex Test');
  } finally { await ctx2.close(); }
});

test('shift times: Spanish for a crew member who is on no route', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  const w = shiftWorld();
  w.posts[0].routes[1].members = ['C04'];
  await openShift(page, w);
  await expect(page.locator('#shiftcard')).toContainText('Pídele al despachador que te ponga en una ruta.');
});

test('shift times: at 320 px wide the card with the night\'s label and both buttons stays on screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const w = shiftWorld(); w.clock = tAt('08:55:00');
  await openShift(page, w, { clockAt: '2026-10-03T08:55:00-08:00' });
  await page.click('#shiftStart');
  await expect(shiftLine(page)).toHaveText('On the clock since 8:55 AM');
  w.clock = tAt('09:05:00');
  await setPhoneClock(page, '2026-10-03T09:05:00-08:00');
  await pollNow(page);
  await expect(shiftLine(page)).toHaveText('Night of 10/2: On the clock since 8:55 AM');
  const r = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('#shiftcard button'));
    return { scroll: document.documentElement.scrollWidth, n: els.length, boxes: els.map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)]; }) };
  });
  expect(r.n).toBe(2);   // End shift and Undo start
  expect(r.scroll).toBeLessThanOrEqual(320);
  for (const [l, rt] of r.boxes) { expect(l).toBeGreaterThanOrEqual(0); expect(rt).toBeLessThanOrEqual(320); }
});

test('shift times: at 320 px wide a Board route card with lines, a long typed name and both controls stays on screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const w = shiftWorld();
  w.crew.find((c) => c.id === 'C04').name = 'Bartholomew Featherstonehaugh-Smythe';
  w.clockRows = [clockRow(1, 'C01', 'Alex Test', NIGHT, 'start', { at: tAt('02:00:00') }),
    clockRow(2, 'C04', 'Bartholomew Featherstonehaugh-Smythe', NIGHT, 'typed', { time_in: '2026-10-02T23:40', by_name: 'Matthew' })];
  await openShift(page, w, { token: 'tok-matt' });
  await goBoard(page);
  await expect(clockLine(page, 'C04')).toHaveText('On the clock since 11:40 PM (typed by Matthew)');
  await expect(page.locator('[data-clockstart="R1"]')).toBeVisible();
  await expect(page.locator('[data-clockend="R1"]')).toBeVisible();
  const r = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('.board-route[data-route="R1"] button, .board-route[data-route="R1"] .clockrow, .board-route[data-route="R1"] [data-clock]'));
    return { scroll: document.documentElement.scrollWidth, n: els.length, boxes: els.map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)]; }) };
  });
  expect(r.n).toBeGreaterThanOrEqual(9);
  expect(r.scroll).toBeLessThanOrEqual(320);
  for (const [l, rt] of r.boxes) { expect(l).toBeGreaterThanOrEqual(0); expect(rt).toBeLessThanOrEqual(320); }
});

// ---------------- shift times, fix round 1 ----------------
// R34 at the phone: A (Alex C01) and C (Casey C04) started at 8:00 PM and are still on the clock at 9:10 AM; B (Jordan C03) has nothing.
const splitWorld = () => {
  const w = shiftWorld(); w.clock = tAt('09:10:00');
  w.clockRows = [clockRow(1, 'C01', 'Alex Test', NIGHT, 'start'), clockRow(2, 'C04', 'Casey Third', NIGHT, 'start')];
  return w;
};
const AT_910 = '2026-10-03T09:10:00-08:00';

test('shift times: a late Start after 9 AM leaves the night crew\'s shifts alone, and the End closes each person\'s own', async ({ page }) => {
  const w = splitWorld();
  const calls = await openShift(page, w, { token: 'tok-matt', clockAt: AT_910 });
  await goBoard(page);
  for (const id of ['C01', 'C04']) await expect(clockLine(page, id)).toHaveText('Night of 10/2: On the clock since 8:00 PM');
  await expect(clockLine(page, 'C03')).toHaveText('Not started');
  await expect(page.locator('[data-clockstart="R1"]')).toBeVisible();   // Jordan has nothing
  await expect(page.locator('[data-clockend="R1"]')).toBeVisible();     // Alex and Casey are open
  await page.locator('[data-clockstart="R1"]').click();
  await expect(page.locator('[data-routeclock="R1"]')).toContainText('Started for 1 person');   // covers Jordan only
  expect(clockCalls(calls, 'clockTap')[0].body).toMatchObject({ kind: 'start', route_id: 'R1' });
  expect(w.clockRows.slice(2).map((r) => [r.kind, r.crew_id, r.shift_id])).toEqual([['start', 'C03', DAYSHIFT]]);
  for (const id of ['C01', 'C04']) await expect(clockLine(page, id)).toHaveText('Night of 10/2: On the clock since 8:00 PM');   // untouched
  await expect(clockLine(page, 'C03')).toHaveText('On the clock since 9:10 AM');
  await expect(page.locator('[data-clockstart="R1"]')).toHaveCount(0);   // nobody left to start
  // 9:30: one End closes all three, the nights in the NIGHT and Jordan's in the day.
  w.clock = tAt('09:30:00');
  await page.locator('[data-clockend="R1"]').click();
  await expect(page.locator('[data-routeclock="R1"]')).toContainText('Ended for 3 people');
  expect(w.clockRows.filter((r) => r.kind === 'end').map((r) => [r.crew_id, r.shift_id])).toEqual([['C01', NIGHT], ['C03', DAYSHIFT], ['C04', NIGHT]]);   // in crew order: lead, then members
  await expect(clockLine(page, 'C01')).toHaveText('Night of 10/2: Ended 9:30 AM');
  await expect(clockLine(page, 'C04')).toHaveText('Night of 10/2: Ended 9:30 AM');
  await expect(clockLine(page, 'C03')).toHaveText('Ended 9:30 AM');
});

test('shift times: the late crew member\'s own Start at 9:10 AM says it covered one person, and the open nights stay open', async ({ page }) => {
  const w = splitWorld();
  const calls = await openShift(page, w, { clockAt: AT_910 });   // Jordan
  await expect(page.locator('#shiftStart')).toBeVisible();
  await page.click('#shiftStart');
  await expect(page.locator('#shiftNote')).toHaveText('Started for 1 person');
  await expect(shiftLine(page)).toHaveText('On the clock since 9:10 AM');
  expect(w.clockRows).toHaveLength(3);
  expect(clockCalls(calls, 'clockTap')).toHaveLength(1);
  expect(w.clockRows.filter((r) => r.crew_id !== 'C03').every((r) => r.shift_id === NIGHT && r.kind === 'start')).toBe(true);
});

test('shift times: a crew member still open from last night is offered End and no Start at 9:10 AM', async ({ page }) => {
  await openShift(page, splitWorld(), { token: 'tok-alex', clockAt: AT_910 });
  await expect(shiftLine(page)).toHaveText('Night of 10/2: On the clock since 8:00 PM');
  await expect(page.locator('#shiftEnd')).toBeVisible();
  await expect(page.locator('#shiftStart')).toHaveCount(0);
});

test('shift times: Set shift says the older shifts are not shown, and shows the real times for the three the phone holds', async ({ page }) => {
  const w = shiftWorld();
  await openShift(page, w, { token: 'tok-matt' });
  await goBoard(page);
  await page.locator('[data-clockstart="R1"]').click();
  await expect(clockLine(page, 'C03')).toHaveText('On the clock since 3:05 AM');
  await openSetShift(page, 'C03');
  await expect(page.locator('#ss_held')).toHaveText('Held: In 3:05 AM · Out');                 // the shift now
  await page.selectOption('#ss_shift', 'day-2026-10-02');
  await expect(page.locator('#ss_held')).toHaveText('Held: nothing yet');                       // the shift before: held, and empty
  // CHANGED by R44 (round C): the phone holds THREE shifts (18 hours reach two names back). night-2026-10-01, the third, is held and empty; the fourth
  // (day-2026-10-01) is the first one older than the phone holds.
  await page.selectOption('#ss_shift', 'night-2026-10-01');
  await expect(page.locator('#ss_held')).toHaveText('Held: nothing yet');
  await page.selectOption('#ss_shift', 'day-2026-10-01');
  await expect(page.locator('#ss_held')).toHaveText('Held: not shown for a shift this old');
  await expect(page.locator('#ss_held')).not.toContainText('nothing yet');
  await page.selectOption('#ss_shift', NIGHT);
  await expect(page.locator('#ss_held')).toHaveText('Held: In 3:05 AM · Out');
});

test('shift times: Spanish for the not-shown Held line', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await openShift(page, shiftWorld(), { token: 'tok-matt' });
  await goBoard(page);
  await openSetShift(page, 'C03');
  await page.selectOption('#ss_shift', 'day-2026-10-01');   // R44: the fourth shift back; three are held
  await expect(page.locator('#ss_held')).toHaveText('Registrado: no se muestra para un turno tan antiguo');
});

test('shift times: a Set times save still out does not stop a Set shift Save from sending', async ({ page }) => {
  const w = settimesWorld();
  const calls = await openStorm(page, w, { token: 'tok-matt', delay: { typeSiteTimes: 2500 } });
  await openRoute(page, 'R1');
  await openSetTimes(page, 'S1');
  await page.fill('#st_in', '02:55');
  await page.click('#st_save');
  await page.click('#dlgClose');   // gone from the screen; its reply is 2.5 s away
  await goBoard(page);
  await openSetShift(page, 'C03');
  await page.fill('#ss_in', '02:40');
  await page.click('#ss_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(clockCalls(calls, 'typeClock')).toHaveLength(1);
  expect(clockCalls(calls, 'typeClock')[0].body).toMatchObject({ crew_id: 'C03', time_in: '2026-10-03T02:40' });
});

test('shift times: opening the Tonight tab reads the Clock rows again, without polling', async ({ page }) => {
  const w = shiftWorld();
  const calls = await openShift(page, w);
  await page.waitForFunction(() => SnowShiftUI.isLoaded());
  await page.click('nav [data-tab="sites"]');
  w.clockRows.push(clockRow(1, 'C03', 'Jordan Demo', NIGHT, 'start', { at: tAt('02:00:00') }));   // Jordan started on another phone
  const before = shiftCalls(calls).length;
  await page.click('nav [data-tab="tonight"]');
  await expect(shiftLine(page)).toHaveText('On the clock since 2:00 AM');
  expect(shiftCalls(calls).length).toBe(before + 1);
  await page.clock.runFor(60000);
  await page.waitForTimeout(300);
  expect(shiftCalls(calls).length).toBe(before + 1);
});

test('shift times: a first read that fails says it could not reach the server, and the message goes when a read lands', async ({ page }) => {
  let drop = true;
  const w = shiftWorld();
  await open(page, { token: 'tok-jordan', snow: fakeSnow(w), clockAt: STORM_CLOCK, abortIf: (b) => { if (drop && b.action === 'getShiftLog') { drop = false; return true; } return false; } });
  await expect(page.locator('#shiftOffline')).toHaveText("Couldn't reach the server. Try again.");
  await expect(page.locator('#shiftStart')).toHaveCount(0);   // nothing is offered before the rows are known
  await page.click('#refreshPost');
  await expect(page.locator('#shiftOffline')).toHaveCount(0);
  await expect(page.locator('#shiftStart')).toBeVisible();
});

test('shift times: M3 the Board reads Sin empezar in Spanish for a placed person with no times', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await openShift(page, shiftWorld(), { token: 'tok-matt' });
  await goBoard(page);
  for (const id of ['C01', 'C03', 'C04']) await expect(clockLine(page, id)).toHaveText('Sin empezar');
});

test('shift times: M3 the crew card on Tonight still reads nothing before the person starts', async ({ page }) => {
  await openShift(page, shiftWorld());
  await expect(page.locator('#shiftStart')).toBeVisible();
  await expect(shiftLine(page)).toHaveText('');
});

test('shift times: Spanish for the card\'s could-not-reach line', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  let drop = true;
  await open(page, { token: 'tok-jordan', snow: fakeSnow(shiftWorld()), clockAt: STORM_CLOCK, abortIf: (b) => { if (drop && b.action === 'getShiftLog') { drop = false; return true; } return false; } });
  await expect(page.locator('#shiftOffline')).toHaveText('No se pudo conectar con el servidor. Intenta de nuevo.');
});

// ---------------- crew times sheet: Print sheets ends with the night's Crew times (times plan, Task 11) ----------------
// Fixture (ctWorld), worked by hand. The phone's clock is 7:30 AM on 10/3, so the shift now is night-2026-10-02 and the one before it is
// day-2026-10-02: that is the window (R10). The storm ST-1 starts 6:00 AM on 10/3, which is also night-2026-10-02. The post puts a crew on
// N1 and N2 for that night, so Print sheets already holds TWO route sheets (derived from POST, not from the app). The Clock tab, night of 10/2:
//   Alex Test    tapped start 10/2 22:00, tapped end 10/3 05:30 (same offset)   -> 22:00 to 05:30 = 7 h 30 min = "7:30"
//   Jordan Demo  TYPED start 10/2 21:15, tapped end 10/3 05:45                  -> no offset on a typed time, so wall clock: 21:15 to 05:45 = 8 h 30 min = "8:30"
//   Casey Third  tapped start 10/3 00:10, never ended                           -> still open: no hours
// By name that order is Alex, Casey, Jordan. A tapped stamp prints "M/D h:mm AM" and a typed one adds " (typed)".
const ctRow = (n, crew, name, kind, iso, extra = {}) => clockRow(n, crew, name, 'night-2026-10-02', kind, { at: iso, ...extra });
const ctWorld = () => {
  const w = stormWorld();
  w.crew = w.crew.concat([{ id: 'C04', name: 'Casey Third', phone: '555-0104', is_lead: false, rev: 1, profile_id: '5' }]);
  w.clockRows = [
    ctRow(1, 'C01', 'Alex Test', 'start', '2026-10-02T22:00:00.000-08:00'),
    ctRow(2, 'C01', 'Alex Test', 'end', '2026-10-03T05:30:00.000-08:00'),
    ctRow(3, 'C03', 'Jordan Demo', 'typed', '2026-10-03T05:00:00.000-08:00', { time_in: '2026-10-02T21:15', time_out: '', by_name: 'Matthew', by_key: 'ADMIN' }),
    ctRow(4, 'C03', 'Jordan Demo', 'end', '2026-10-03T05:45:00.000-08:00'),
    ctRow(5, 'C04', 'Casey Third', 'start', '2026-10-03T00:10:00.000-08:00'),
  ];
  return w;
};
const ctPages = (page) => page.locator('#printsheets .sheet').filter({ has: page.locator('table.times') });
const ctCells = (pageLoc) => pageLoc.locator('table.times tbody tr').evaluateAll((trs) => trs.map((tr) => Array.from(tr.children).map((td) => td.textContent)));
const ctOpen = async (page, w, o = {}) => {
  await stubPrint(page);
  const calls = await openStorm(page, w, { token: 'tok-matt', ...o });
  return calls;
};
// I2 / R37 amended 2 (final review): while the storm is OPEN the line says the earlier nights are saved when the storm ends (the saved
// sheets do not exist yet, so the old wording pointed at nothing); once it is ENDED the old sentence stands. These tests ran an open
// storm and used the old sentence as OLDER_NOTE; they now read the open wording.
const OLDER_NOTE = 'Crew times here cover the last three shifts only. Earlier nights are saved when the storm ends.';
const OLDER_NOTE_ENDED = 'Crew times here cover the last three shifts only. Earlier nights, if any were recorded, are in the saved sheets.';
const OLDER_NOTE_ES = 'Aquí las horas del equipo cubren solo los tres últimos turnos. Las noches anteriores se guardan cuando termina la tormenta.';
const OLDER_NOTE_ES_ENDED = 'Aquí las horas del equipo cubren solo los tres últimos turnos. Las noches anteriores, si se registraron, están en las hojas guardadas.';

test('crew times sheet: Print sheets ends with a page headed Crew times, three people worked on paper, and the count includes it', async ({ page }) => {
  await ctOpen(page, ctWorld());
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  await expect(page.locator('#printsheets .sheet')).toHaveCount(3);   // 2 route sheets (N1, N2 from the post) + 1
  await expect(page.locator('#printbar .muted')).toHaveText('3 sheets');
  await expect(page.locator('#printsheets .sheet').nth(0)).toContainText('Route N1');
  await expect(page.locator('#printsheets .sheet').nth(1)).toContainText('Route N2');
  const ct = ctPages(page);
  await expect(ct).toHaveCount(1);
  await expect(page.locator('#printsheets .sheet').nth(2)).toContainText('Crew times');   // it is the LAST page
  await expect(ct.locator('h1')).toHaveText('Crew timesNight of 10/2');
  expect(await ctCells(ct)).toEqual([
    ['Alex Test', '10/2 10:00 PM', '10/3 5:30 AM', '7:30'],
    ['Casey Third', '10/3 12:10 AM', '', ''],                      // open: no end, no hours
    ['Jordan Demo', '10/2 9:15 PM (typed)', '10/3 5:45 AM', '8:30'],
  ]);
  await expect(page.locator('#clockOlder')).toHaveCount(0);        // the storm began inside the window: nothing to point at
  // The sheet's table style reaches the page (scoped under #printsheets, as the route sheets' css is).
  expect(await ct.locator('table.times').evaluate((e) => getComputedStyle(e).borderCollapse)).toBe('collapse');
  // One page each: the route sheet before it breaks after itself, the last page does not.
  expect(await page.locator('#printsheets .sheet').nth(1).evaluate((e) => getComputedStyle(e).breakAfter)).toBe('page');
  expect(await page.locator('#printsheets .sheet').nth(2).evaluate((e) => getComputedStyle(e).breakAfter)).toBe('auto');
});

test('crew times sheet: with no Clock rows there is no such page and the count is the route sheets alone', async ({ page }) => {
  const w = ctWorld(); w.clockRows = [];
  await ctOpen(page, w);
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  await expect(page.locator('#printsheets .sheet')).toHaveCount(2);   // N1 and N2: the post names a crew on both
  await expect(page.locator('#printbar .muted')).toHaveText('2 sheets');
  await expect(ctPages(page)).toHaveCount(0);
  await expect(page.locator('#printsheets')).not.toContainText('Crew times');
  await expect(page.locator('#clockOlder')).toHaveCount(0);
});

test('crew times sheet: Print route lists is a different view and carries no Crew times page', async ({ page }) => {
  await ctOpen(page, ctWorld());
  await page.click('#printRouteLists');
  await expect(page.locator('#printview')).toBeVisible();
  await expect(page.locator('#printsheets .rl-page')).toHaveCount(2);   // the two live routes, N1 and N2
  await expect(page.locator('#printsheets .sheet')).toHaveCount(0);
  await expect(page.locator('#printsheets')).not.toContainText('Crew times');
  await expect(page.locator('#clockOlder')).toHaveCount(0);
});

// R3: two storms can share a night, and the Clock tab is not cut at a storm. The rule that decides is CrewRouteSheet.clockSheetsFor's span: this
// storm's span starts at the shift its own start row falls in (ST-1: night-2026-10-02), and the ONE shift before it counts only when a line there is
// still open or ends at or after the storm's start (R19, snow-app-script test/routesheet.test.js "a crew on the clock before the storm was called").
// ST-0 ran 10/2 10:00 to 15:00 (day-2026-10-02, the shift before ST-1's night). Alex worked it 9:30 AM to 2:30 PM and went home: 2:30 PM on 10/2
// is before ST-1's start at 6:00 AM on 10/3, so ST-0's day is not on ST-1's paper. Jordan worked ST-1's night.
const twoStorms = () => {
  const w = ctWorld();
  w.storms = [{ id: 'ST-0', seq: 1, kind: 'start', storm_id: 'ST-0', at: '2026-10-02T10:00:00.000-08:00', by_name: 'Matthew' },
    { id: 'ST-0e', seq: 2, kind: 'end', storm_id: 'ST-0', at: '2026-10-02T15:00:00.000-08:00', by_name: 'Matthew' }, { ...START_ROW, seq: 3 }];
  w.clockRows = [
    clockRow(1, 'C01', 'Alex Test', 'day-2026-10-02', 'start', { at: '2026-10-02T09:30:00.000-08:00', storm_id: 'ST-0' }),
    clockRow(2, 'C01', 'Alex Test', 'day-2026-10-02', 'end', { at: '2026-10-02T14:30:00.000-08:00', storm_id: 'ST-0' }),
    ctRow(3, 'C03', 'Jordan Demo', 'start', '2026-10-02T22:00:00.000-08:00'),
    ctRow(4, 'C03', 'Jordan Demo', 'end', '2026-10-03T05:00:00.000-08:00'),
  ];
  return w;
};

test("crew times sheet: two storms sharing a night print only this storm's nights (R3): the other storm's day, gone home, has no page", async ({ page }) => {
  await ctOpen(page, twoStorms());
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  await expect.poll(async () => (await phoneState(page)).clock.length).toBe(4);   // the phone holds both nights' rows
  const ct = ctPages(page);
  await expect(ct).toHaveCount(1);
  await expect(ct.locator('h1')).toHaveText('Crew timesNight of 10/2');
  expect(await ctCells(ct)).toEqual([['Jordan Demo', '10/2 10:00 PM', '10/3 5:00 AM', '7:00']]);   // 22:00 to 05:00 = 7:00
  await expect(ct).not.toContainText('Alex Test');   // (the route sheets name Alex as lead; the Crew times page must not)
  await expect(page.locator('#printsheets')).not.toContainText('Day of 10/2');
  await expect(page.locator('#printbar .muted')).toHaveText('3 sheets');
});

test('crew times sheet: a crew still on the clock when this storm was called gets the shift before on its paper (R19)', async ({ page }) => {
  // Same two storms, but Alex never took an End on ST-0's day: her line is open at ST-1's start, so day-2026-10-02 prints, first (oldest first).
  const w = twoStorms(); w.clockRows = w.clockRows.filter((r) => r.id !== 'K-2');
  await ctOpen(page, w);
  await page.click('#printSheets');
  const ct = ctPages(page);
  await expect(ct).toHaveCount(2);
  await expect(ct.nth(0).locator('h1')).toHaveText('Crew timesDay of 10/2');
  expect(await ctCells(ct.nth(0))).toEqual([['Alex Test', '10/2 9:30 AM', '', '']]);
  await expect(ct.nth(1).locator('h1')).toHaveText('Crew timesNight of 10/2');
  await expect(page.locator('#printbar .muted')).toHaveText('4 sheets');
});

// R37: the window is the current shift and the TWO before it (R10, R44: 18 hours reach two names back). ST-1 starts 10/1 12:00 = day-2026-10-01, which is
// three shifts back from the night of 10/2 (day-10-01, night-10-01, day-10-02, night-10-02) and so older than the window. (Before R44 the window was two
// shifts and these tests used night-2026-10-01.)
const olderStorm = () => {
  const w = ctWorld();
  w.storms = [{ ...START_ROW, at: '2026-10-01T12:00:00.000-08:00' }];
  // A tap in the night of 10/2 (Alex, N1) makes that night one the storm's route sheets reach (a post alone names only the start shift):
  // N1 by its tap and N2 by the posted crew = 2 route sheets.
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: at('06:30') })];
  return w;
};
const oldNight = (n, crew, name, kind, iso, extra = {}) => clockRow(n, crew, name, 'day-2026-10-01', kind, { at: iso, ...extra });

test('crew times sheet: a storm that began before the window prints only the window and ends with one plain line, not counted', async ({ page }) => {
  const w = olderStorm();
  await ctOpen(page, w);
  // Rows of the old night arrive later through the cursor (a first load never carries them): they are on the phone, and still not a page.
  w.clockRows.push(oldNight(6, 'C01', 'Alex Test', 'start', '2026-10-01T22:30:00.000-08:00'), oldNight(7, 'C01', 'Alex Test', 'end', '2026-10-02T04:30:00.000-08:00'));
  await pollNow(page);
  await expect.poll(async () => (await phoneState(page)).clock.map((r) => r.id)).toContain('K-7');
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  const ct = ctPages(page);
  await expect(ct).toHaveCount(1);
  await expect(ct.locator('h1')).toHaveText('Crew timesNight of 10/2');
  await expect(page.locator('#printsheets')).not.toContainText('Day of 10/1');
  await expect(page.locator('#printbar .muted')).toHaveText('3 sheets');   // 2 route + the one Crew times page; the line is not a sheet
  await expect(page.locator('#clockOlder')).toBeVisible();
  await expect(page.locator('#clockOlder')).toHaveText(OLDER_NOTE);
  expect(await page.locator('#printsheets').evaluate((e) => e.lastElementChild.id)).toBe('clockOlder');   // after the pages
  // It is part of the paper: under the PRINT stylesheet it is still displayed (F4: the screen sheet proves nothing about paper).
  await page.emulateMedia({ media: 'print' });
  expect(await page.locator('#clockOlder').evaluate((e) => getComputedStyle(e).display)).not.toBe('none');
});

test('crew times sheet: F1 on paper: the last sheet does not break before the older-nights line, and every earlier sheet still breaks', async ({ page }) => {
  // Print media. 3 sheets (N1, N2, Crew times) then the line. The sheet css says .sheet { break-after: page } and .sheet:last-child { auto }; the line
  // makes the Crew times sheet no longer the last child, so without the phone's own rule it would break and the line would print alone on a page.
  await ctOpen(page, olderStorm());
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  const sheets = page.locator('#printsheets .sheet');
  await expect(sheets).toHaveCount(3);
  await expect(page.locator('#clockOlder')).toBeVisible();
  const brk = (i) => sheets.nth(i).evaluate((e) => getComputedStyle(e).breakAfter);
  expect(await brk(0)).toBe('page');
  expect(await brk(1)).toBe('page');
  expect(['page', 'always']).not.toContain(await brk(2));
  expect(await page.locator('#clockOlder').evaluate((e) => getComputedStyle(e).display)).not.toBe('none');
});

test('crew times sheet: R37 (b): a shift outside the window that clockSheetsFor names gets no page, and the line shows; without such rows there is no line', async ({ page }) => {
  // ST-1 starts 10/2 01:00 = night-2026-10-01 (before 9 AM, so the night of 10/1), the third shift of the window: the storm fits it, so rule (a) is silent.
  // R19: the ONE shift before the storm's start shift is day-2026-10-01. clockSheetsFor names it when a line there is still open at the storm's
  // start (a Start and no End). Alex tapped Start 10/1 15:00 in day-2026-10-01 and never ended: open -> named. It is three shifts back from the
  // current night, outside the window, and its row reaches the phone later through the cursor (a first load never carries it). No page, but the line.
  const w = ctWorld(); w.storms = [{ ...START_ROW, at: '2026-10-02T01:00:00.000-08:00' }];
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: at('06:30') })];   // a tap in the night of 10/2: N1 by the tap, N2 by the post = 2 route sheets
  await ctOpen(page, w);
  await expect(page.locator('#printSheets')).toBeVisible();
  w.clockRows.push(oldNight(6, 'C01', 'Alex Test', 'start', '2026-10-01T15:00:00.000-08:00'));
  await pollNow(page);
  await expect.poll(async () => (await phoneState(page)).clock.map((r) => r.id)).toContain('K-6');
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  await expect(ctPages(page)).toHaveCount(1);
  await expect(page.locator('#printsheets')).not.toContainText('Day of 10/1');
  await expect(page.locator('#clockOlder')).toHaveText(OLDER_NOTE);
  await expect(page.locator('#printbar .muted')).toHaveText('3 sheets');
});

test('crew times sheet: a storm that began in the shift before the current one fits the window, so there is no older-nights line', async ({ page }) => {
  // ST-1 starts 10/2 12:00 = day-2026-10-02, the shift before the night of 10/2: inside the window. (And 10/1 22:00, the third, is inside too.)
  const w = ctWorld(); w.storms = [{ ...START_ROW, at: '2026-10-02T12:00:00.000-08:00' }];
  await ctOpen(page, w);
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  await expect(ctPages(page)).toHaveCount(1);
  await expect(page.locator('#clockOlder')).toHaveCount(0);
});

test('crew times sheet: a partial old night that arrives through the cursor never prints as a page', async ({ page }) => {
  // One typed row for Jordan on the night of 10/1 (outside the window), nothing else of that night. The phone holds it; the sheet must not look whole.
  const w = olderStorm();
  await ctOpen(page, w);
  w.clockRows.push(oldNight(6, 'C03', 'Jordan Demo', 'typed', '2026-10-02T06:00:00.000-08:00', { time_in: '2026-10-01T23:00', time_out: '', by_name: 'Matthew', by_key: 'ADMIN' }));
  await pollNow(page);
  await expect.poll(async () => (await phoneState(page)).clock.map((r) => r.id)).toContain('K-6');
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  await expect(ctPages(page)).toHaveCount(1);                      // the night of 10/2 only
  await expect(page.locator('#printsheets')).not.toContainText('Day of 10/1');
  await expect(page.locator('#printsheets')).not.toContainText('11:00 PM');
  await expect(page.locator('#clockOlder')).toBeVisible();
});

test('crew times sheet: a person archived from the roster, or with no card at all, still prints their worked shift (R17)', async ({ page }) => {
  const w = ctWorld();
  w.crew = w.crew.map((c) => (c.id === 'C03' ? { ...c, archived: true } : c));   // Jordan: archived, the card still names him
  w.clockRows.push(ctRow(6, 'C09', 'Old Hand', 'start', '2026-10-02T23:00:00.000-08:00'), ctRow(7, 'C09', 'Old Hand', 'end', '2026-10-03T04:00:00.000-08:00'));
  // M5 (final review): C09's card is gone, so the sheet prints the name on their Clock rows ("Old Hand"); C08's rows carry no name at all, so
  // only that one prints as the crew id. Before M5 both printed as ids.
  w.clockRows.push(ctRow(8, 'C08', '', 'start', '2026-10-02T23:30:00.000-08:00'), ctRow(9, 'C08', '', 'end', '2026-10-03T03:30:00.000-08:00'));
  await ctOpen(page, w);
  await page.click('#printSheets');
  const ct = ctPages(page);
  await expect(ct).toHaveCount(1);
  // By name, case-insensitive: "alex test" < "c08" ('0' sorts before 'a') < "casey third" < "jordan demo" < "old hand".
  // C09, no card: "Old Hand", 23:00 to 04:00 = 5:00. C08, no card and no name: the crew id, 23:30 to 03:30 = 4:00.
  expect(await ctCells(ct)).toEqual([
    ['Alex Test', '10/2 10:00 PM', '10/3 5:30 AM', '7:30'],
    ['C08', '10/2 11:30 PM', '10/3 3:30 AM', '4:00'],
    ['Casey Third', '10/3 12:10 AM', '', ''],
    ['Jordan Demo', '10/2 9:15 PM (typed)', '10/3 5:45 AM', '8:30'],
    ['Old Hand', '10/2 11:00 PM', '10/3 4:00 AM', '5:00'],
  ]);
});

test("crew times sheet: if the Crew times page cannot be built the route sheets still open, with a toast", async ({ page }) => {
  await ctOpen(page, ctWorld());
  await page.evaluate(() => { CrewRouteSheet.clockSheetData = () => { throw new Error('boom'); }; });
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  await expect(page.locator('#printsheets .sheet')).toHaveCount(2);
  await expect(page.locator('#printbar .muted')).toHaveText('2 sheets');
  await expect(ctPages(page)).toHaveCount(0);
  await expect(page.locator('#toast')).toHaveText("The Crew times sheet couldn't be built on this phone.");
});

test('crew times sheet: in Spanish the older-nights line (open storm) and the build-failed toast are Spanish', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await ctOpen(page, olderStorm());
  await page.evaluate(() => { CrewRouteSheet.clockSheetData = () => { throw new Error('boom'); }; });
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  const toast = 'No se pudo armar la hoja de horas del equipo en este teléfono.';
  await expect(page.locator('#toast')).toHaveText(toast);
  await expect(page.locator('#clockOlder')).toHaveText(OLDER_NOTE_ES);
  await expect(page.locator('#printsheets')).not.toContainText('Earlier nights');
  await expect(page.getByText("couldn't be built", { exact: false })).toHaveCount(0);
});

// I2: the same storm ENDED (an End row after the Start): the line points at the saved sheets, in both languages. Paper: ST-1 starts 10/1
// 22:00 (the night of 10/1, outside the window of the night of 10/2 and the day before it) and is ended 10/3 7:00 AM.
const endedOlderStorm = () => {
  const w = olderStorm();
  w.storms = w.storms.concat([{ id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: '2026-10-03T07:00:00.000-08:00', by_name: 'Matthew' }]);
  return w;
};
test('crew times sheet: I2 an ENDED storm keeps the sentence that points at the saved sheets; an open one says they are saved when it ends', async ({ page }) => {
  await ctOpen(page, endedOlderStorm());
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  await expect(page.locator('#clockOlder')).toHaveText(OLDER_NOTE_ENDED);
  await expect(page.locator('#printsheets')).not.toContainText('saved when the storm ends');
});

test('crew times sheet: I2 in Spanish the ended storm and the open storm each read their own sentence', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await ctOpen(page, endedOlderStorm());
  await page.click('#printSheets');
  await expect(page.locator('#clockOlder')).toHaveText(OLDER_NOTE_ES_ENDED);
});

// ---- the Sheets status line learns about Crew times records (R22) ----
// endedAt8: the storm ended 8:00; the post names a crew on N1 and N2, so this phone EXPECTS two route sheets. The server's Crew times rows are
// kind 'clock', route_id '' and a shift_id (a blank one is the "could not be worked out" placeholder), made_for 'end' / for_seq 2 like the End's
// other rows; its clearing row is status 'saved', cleared true, no file, the placeholder's key (clock||'').
const ctSheet = (n, over = {}) => ({ id: 'SH-' + n, seq: n, storm_id: 'ST-1', made_for: 'end', for_seq: 2, kind: 'clock', route_id: '', shift_id: SHIFT, end_seq: 2,
  file_id: 'f' + n, url: 'https://drive.example/f' + n, name: 'Crew times Night of 10-2.pdf', made_at: at('08:02'), status: 'saved', error: '', updated: false,
  by_name: 'Sidewalk', clock_seq: 7, ...over });
const ctFailed = (n, over = {}) => ctSheet(n, { status: 'failed', file_id: '', url: '', error: 'Drive said no', ...over });
const ctPlaceholder = (n) => ctFailed(n, { shift_id: '', name: 'Crew times (could not be worked out).pdf', clock_seq: undefined, error: 'Clock read failed' });
const ctClearing = (n) => ctSheet(n, { shift_id: '', file_id: '', url: '', name: 'Crew times (worked out).pdf', cleared: true, clock_seq: undefined });

test('crew times sheet: status: a saved Crew times row never stands in for a missing route sheet', async ({ page }) => {
  // Expected route sheets: 2 (N1, N2). Saved: N1 and one Crew times row. Route count is 1 of 2, not 2 of 2.
  const w = endedAt8(); w.sheets = [savedRow(1, 'R1'), ctSheet(2)];
  await openStorm(page, w, { token: 'tok-matt', clockAt: at('08:09') });
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 1 of 2 saved · making…');
  await expect(page.locator('#retrySheets')).toHaveCount(0);
  await page.clock.fastForward(2 * 60 * 1000);   // 8:11
  await pollNow(page);
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 1 of 2 saved · Retry');
});

test('crew times sheet: status: all route sheets saved plus a saved Crew times row reads "Sheets: 3 saved"', async ({ page }) => {
  // 2 route sheets + 1 Crew times sheet = 3 saved.
  const w = endedAt8(); w.sheets = [savedRow(1, 'R1'), savedRow(2, 'R2'), ctSheet(3)];
  await openStorm(page, w, { token: 'tok-matt', clockAt: at('08:09') });
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 3 saved');
  await expect(page.locator('#retrySheets')).toHaveCount(0);
});

test('crew times sheet: status: a failed Crew times row, the placeholder included, is "not saved" with Retry', async ({ page }) => {
  const w = endedAt8(); w.sheets = [savedRow(1, 'R1'), savedRow(2, 'R2'), ctPlaceholder(3)];
  await openStorm(page, w, { token: 'tok-matt', clockAt: at('08:09') });
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 1 not saved · Retry');
  // A failed row for a named night is the same, and the newest row per night stands: failed (4), then saved (5) -> no failure left.
  w.sheets = [savedRow(1, 'R1'), savedRow(2, 'R2'), ctFailed(4)];
  await pollNow(page);
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 1 not saved · Retry');
  w.sheets.push(ctSheet(5));
  await pollNow(page);
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 3 saved');
  await expect(page.locator('#retrySheets')).toHaveCount(0);
});

test('crew times sheet: status: a clearing row cancels the placeholder it clears and is not counted as a saved sheet', async ({ page }) => {
  // Placeholder (seq 3, failed) then its clearing row (seq 4, saved, cleared) share one key: the newest, the clearing row, stands, and is neither
  // saved nor failed. Two route sheets saved: "2 saved" (a counted clearing row would read 3).
  const w = endedAt8(); w.sheets = [savedRow(1, 'R1'), savedRow(2, 'R2'), ctPlaceholder(3)];
  await openStorm(page, w, { token: 'tok-matt', clockAt: at('08:09') });
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 1 not saved · Retry');
  w.sheets.push(ctClearing(4));
  await pollNow(page);
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 2 saved');
  await expect(page.locator('#retrySheets')).toHaveCount(0);
  // The clearing row does not stand in for a route sheet either: with N2 missing it is "1 of 2".
  w.sheets = [savedRow(1, 'R1'), ctPlaceholder(3), ctClearing(4)];
  await pollNow(page);
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 1 of 2 saved · making…');
  // A clearing row as a string cell ("TRUE") reads the same as the boolean.
  w.sheets = [savedRow(1, 'R1'), savedRow(2, 'R2'), ctPlaceholder(3), { ...ctClearing(4), cleared: 'TRUE' }];
  await pollNow(page);
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 2 saved');
});

test('crew times sheet: status: an unchanged Reopen and End leaves the new set with no clock row: the line is the new set route sheets', async ({ page }) => {
  // Start (1), End (2) 8:00, Reopen (3) 9:00, End (4) 10:00. The first End's set held N1 and a Crew times row (for_seq 2). The new End's set (4) is
  // N1 and N2 route rows and NO clock row (the Clock rows did not change). Expected route sheets: 2 (the post names N1 and N2). Only End 4's rows
  // count: 2 route saved = "Sheets: 2 saved". Counting the old clock row would read 3; expecting a clock row would read "of".
  const w = stormWorld();
  w.storms = [START_ROW, { id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: at('08:00'), by_name: 'Matthew' },
    { id: 'ST-3', seq: 3, kind: 'reopen', storm_id: 'ST-1', at: at('09:00'), by_name: 'Matthew' },
    { id: 'ST-4', seq: 4, kind: 'end', storm_id: 'ST-1', at: at('10:00'), by_name: 'Matthew' }];
  w.sheets = [savedRow(1, 'R1'), ctSheet(2), { ...savedRow(3, 'R1'), end_seq: 4 }];
  await openStorm(page, w, { token: 'tok-matt', clockAt: at('10:05') });
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 1 of 2 saved \u00b7 making\u2026');   // N2 not in yet
  w.sheets.push({ ...savedRow(4, 'R2'), end_seq: 4 });
  await pollNow(page);
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 2 saved');
  await expect(page.locator('#retrySheets')).toHaveCount(0);
});

test('crew times sheet: status: a saved clock row whose cleared flag is blank, missing, false or "FALSE" counts as a saved sheet', async ({ page }) => {
  // 2 route sheets + the clock row = 3 saved. A row read as cleared would be skipped and read 2.
  const w = endedAt8();
  w.sheets = [savedRow(1, 'R1'), savedRow(2, 'R2'), ctSheet(3, { cleared: '' })];
  await openStorm(page, w, { token: 'tok-matt', clockAt: at('08:09') });
  await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 3 saved');
  for (const v of [undefined, false, 'FALSE']) {
    w.sheets = [savedRow(1, 'R1')];   // a different line first, so the next read must redraw
    await pollNow(page);
    await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 1 of 2 saved · making…');
    w.sheets = [savedRow(1, 'R1'), savedRow(2, 'R2'), ctSheet(3, { cleared: v })];
    await pollNow(page);
    await expect(page.locator('#sheetsstatus')).toHaveText('Sheets: 3 saved');
  }
});

test('crew times sheet: status: a stray clock row never changes the handoff line (a handoff run writes none)', async ({ page }) => {
  // The server writes kind clock only in an End's set (Code.js clockOwed_ is called from owedSheets_ under `if (s.ended)`). Were one to land with
  // made_for 'handoff', the handoff line must read what it read without it: 1 of 2 night sheets saved.
  const w = handoffWorld();
  w.sheets = [hoSheet(1, 'route', 'R1', SHIFT, 'N1 Night of 10-2.pdf', 'saved'), { ...hoSheet(2, 'route', '', SHIFT, 'Crew times Night of 10-2.pdf', 'failed'), kind: 'clock' }];
  await openStorm(page, w, { token: 'tok-matt', clockAt: at('08:05') });
  await expect(page.locator('#sheetsstatus')).toHaveText('Handoff sheets: 1 of 2 saved · making…');
  await expect(page.locator('#retrySheets')).toHaveCount(0);
});

// A return visit (final review C1 / R38): the crew comes back to a site inside one shift and taps Arrived again. The clock is the
// night of 10/2 throughout (before 9 AM). Paper: Arrived 3:02 (seq 1), Left 6:10 (2), Arrived 6:20 (3), Left 6:40 (4); the line
// is In = the EARLIEST Arrived, Out = the LATEST Left, blank while the last mark is an Arrived.
test('site times: a return visit can be tapped', async ({ page }) => {
  const w = timesWorld(); w.clock = tAt('03:02:11');
  const calls = await openStorm(page, w);
  await arrivedBtn(page, 'S1').click();
  await expect(timesLine(page, 'S1')).toHaveText('In 3:02 AM · Out');
  w.clock = tAt('06:10:40');
  await leftBtn(page, 'S1').click();
  await expect(timesLine(page, 'S1')).toHaveText('In 3:02 AM · Out 6:10 AM');
  // The latest mark is a Left: Arrived is offered again beside the Left's Undo, and Left is not.
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await expect(markUndoBtn(page, 'S1', 'left')).toBeVisible();
  await expect(leftBtn(page, 'S1')).toHaveCount(0);
  await expect(markUndoBtn(page, 'S1', 'arrived')).toHaveCount(0);
  // A return visit: the second Arrived is written, the line goes back to open (no Out), Left + Undo(Arrived) are offered.
  w.clock = tAt('06:20:00');
  await arrivedBtn(page, 'S1').click();
  await expect(timesLine(page, 'S1')).toHaveText('In 3:02 AM · Out');
  await expect(leftBtn(page, 'S1')).toBeVisible();
  await expect(markUndoBtn(page, 'S1', 'arrived')).toBeVisible();
  await expect(arrivedBtn(page, 'S1')).toHaveCount(0);
  await expect(markUndoBtn(page, 'S1', 'left')).toHaveCount(0);
  w.clock = tAt('06:40:00');
  await leftBtn(page, 'S1').click();
  await expect(timesLine(page, 'S1')).toHaveText('In 3:02 AM · Out 6:40 AM');
  // Undo the second Left: open again. Undo the second Arrived (the NEWEST standing one): closed again at the first Left, 6:10 AM.
  await markUndoBtn(page, 'S1', 'left').click();
  await expect(timesLine(page, 'S1')).toHaveText('In 3:02 AM · Out');
  await markUndoBtn(page, 'S1', 'arrived').click();
  await expect(timesLine(page, 'S1')).toHaveText('In 3:02 AM · Out 6:10 AM');
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  // The requests: four siteMark taps in this order, then the two Undos, each with only action, kind, site_id, token.
  const marks = siteActionCalls(calls, 'siteMark').map((c) => c.body);
  expect(marks.map((b) => b.kind)).toEqual(['arrived', 'left', 'arrived', 'left']);
  marks.forEach((b) => expect(Object.keys(b).sort()).toEqual(['action', 'kind', 'site_id', 'token']));
  expect(siteActionCalls(calls, 'undoSiteMark').map((c) => c.body.kind)).toEqual(['left', 'arrived']);
  const log = (await phoneState(page)).log;
  expect(log.map((r) => [r.seq, r.state, r.undoes])).toEqual([[1, 'arrived', null], [2, 'left', null], [3, 'arrived', null], [4, 'left', null], [5, 'left_undone', 'L-4'], [6, 'arrived_undone', 'L-3']]);
});

test('site times: I4 the BT post marks a typed Out too, bare for tapped and walk times, and on a Spanish phone the For BT window stays English', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  // In tapped 3:02 AM (seq 1); Out typed 6:20 AM by Matthew (seq 2). In bare, Out marked.
  const w = timesWorld();
  w.log = [seedMark(1, 'arrived', { at: tAt('03:02:00') }),
    seedMark(2, 'typed', { time_in: '', time_out: '2026-10-03T06:20', by_name: 'Matthew', at: tAt('07:00:00') })];
  await stubClipboard(page);
  await openStorm(page, w, { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await page.locator('[data-bt="S1"]').click();
  await expect(page.locator('[data-btrow="in"] .bt-val')).toHaveText('3:02 AM');
  // CHANGED (For BT, 11/18/26): the whole window is data-no-es, so the mark of the typed Out reads "(typed by Matthew)" in English even on
  // a Spanish phone (it was "(escrito por Matthew)" in the old window). In was tapped: no mark. The mark is not in what Copy hands over.
  await expect(page.locator('[data-btrow="in"] .typed-mark')).toHaveCount(0);
  expect((await page.locator('[data-btrow="out"] .typed-mark').textContent()).replace(/\s+/g, ' ').trim()).toBe('(typed by Matthew)');
  await expect(page.locator('[data-btrow="out"] .bt-val')).toHaveText('6:20 AM');
  await page.click('[data-btcopy="out"]');
  expect(await page.evaluate(() => window.__copied)).toEqual(['6:20 AM']);
});

test('site times: I4 a walk-tap-only site posts its times bare', async ({ page }) => {
  const w = timesWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: tAt('06:30:00') }), logRow(2, 'S1', 'Z2', 'checked', 'Alex Test', { at: tAt('07:10:00') })];
  await openStorm(page, w, { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await page.locator('[data-bt="S1"]').click();
  // Walk taps at 6:30 and 7:10 AM: Time In 6:30 AM, Time Out 7:10 AM, neither marked.
  await expect(page.locator('[data-btrow="in"] .bt-val')).toHaveText('6:30 AM');
  await expect(page.locator('[data-btrow="out"] .bt-val')).toHaveText('7:10 AM');
  await expect(page.locator('#bt_panel .typed-mark')).toHaveCount(0);
});

// R41 (final fix round B): the Undo button names the mark it was showing, and a Retry sends the same one. Paper (night of 10/2, ids by seq):
// L-1 Arrived 3:02, L-2 Left 6:10, L-3 Arrived 6:20 (a return visit). The latest standing mark is L-3, so the button's body names L-3. The first
// Undo REACHES the server (L-4 undoes L-3) and its reply is lost; Retry resends target L-3 and the server answers the undo it already wrote. Four
// rows, not five: L-1 and L-2 still stand, so the line reads In 3:02 AM and Out 6:10 AM (without the target the replay took L-1 back).
test('site times: R41 an Undo names its row and a Retry sends the same one', async ({ page }) => {
  const w = timesWorld(); w.clock = tAt('06:30:00');
  w.log = [seedMark(1, 'arrived', { at: tAt('03:02:00') }), seedMark(2, 'left', { at: tAt('06:10:00') }), seedMark(3, 'arrived', { at: tAt('06:20:00') })];
  const f = fakeSnow(w);
  let drop = true;
  const calls = await open(page, { token: 'tok-jordan', snow: f, clockAt: STORM_CLOCK, abortIf: (b) => { if (drop && b.action === 'undoSiteMark') { drop = false; f(b); return true; } return false; } });
  await page.click('nav [data-tab="storm"]');
  await expect(timesLine(page, 'S1')).toHaveText('In 3:02 AM · Out');
  await markUndoBtn(page, 'S1', 'arrived').click();
  await expect(page.locator('[data-markrow="S1"] .walk-fail')).toContainText('Not saved: no signal');
  expect(w.log.map((r) => r.state)).toEqual(['arrived', 'left', 'arrived', 'arrived_undone']);   // it landed
  await page.locator('[data-retry="mark:S1"]').click();
  await expect(page.locator('[data-markrow="S1"] .walk-fail')).toHaveCount(0);
  await expect(timesLine(page, 'S1')).toHaveText('In 3:02 AM · Out 6:10 AM');
  const sent = siteActionCalls(calls, 'undoSiteMark').map((c) => c.body);
  expect(sent.map((b) => [b.kind, b.site_id, b.target])).toEqual([['arrived', 'S1', 'L-3'], ['arrived', 'S1', 'L-3']]);
  expect(w.log).toHaveLength(4);
});

// R40 amended (final fix round B 4): a typed Out is held to a WALK TAP start too. Paper: the night of 10/2, now 7:50 AM; PAC's first walk tap
// is 6:30 AM. A typed Out of 6:00 AM is before it: the server's words, the box stays open; 6:30 AM is the same minute and saves.
test('site times: R40 a typed Out before the first walk tap is refused in the server words', async ({ page }) => {
  const w = settimesWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: tAt('06:30:00') })];
  const calls = await openStorm(page, w, { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await openSetTimes(page, 'S1');
  await page.fill('#st_out', '06:00');
  await page.click('#st_save');
  await expect(page.locator('#st_err')).toHaveText('The finish is before the start');
  await page.fill('#st_out', '06:30');
  await page.click('#st_save');
  await expect(page.locator('#dlg')).toBeHidden();
  expect(siteActionCalls(calls, 'typeSiteTimes')).toHaveLength(2);
});

// R43 (final fix round B 5): at 9:10 AM on 10/3 the clock's shift is the day; the night of 10/2 holds Arrived 3:00 (L-1), Left 3:30 (L-2),
// Arrived 4:00 (L-3): a return visit, so the night's visit is OPEN (its latest mark is an Arrived). Undo(arrived) + Left + Arrived are
// offered; Left is answered IN THE NIGHT (not the day), and the line reads Night of 10/2: In 3:00 AM Out 9:10 AM.
test('site times: R43 at 9:10 AM the night crew taps Left on a return visit and the row is filed in the night', async ({ page }) => {
  const w = timesWorld(); w.clock = tAt('09:10:00');
  w.log = [seedMark(1, 'arrived', { at: tAt('03:00:00') }), seedMark(2, 'left', { at: tAt('03:30:00') }), seedMark(3, 'arrived', { at: tAt('04:00:00') })];
  const calls = await openStorm(page, w, { token: 'tok-matt', clockAt: '2026-10-03T09:10:00-08:00' });
  await openRoute(page, 'R1');
  await expect(timesLine(page, 'S1')).toHaveText('Night of 10/2: In 3:00 AM · Out');
  await expect(markUndoBtn(page, 'S1', 'arrived')).toBeVisible();
  await expect(leftBtn(page, 'S1')).toBeVisible();
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await leftBtn(page, 'S1').click();
  await expect(timesLine(page, 'S1')).toHaveText('Night of 10/2: In 3:00 AM · Out 9:10 AM');
  const log = (await phoneState(page)).log;
  expect(log.map((r) => [r.seq, r.state, r.shift_id])).toEqual([[1, 'arrived', 'night-2026-10-02'], [2, 'left', 'night-2026-10-02'], [3, 'arrived', 'night-2026-10-02'], [4, 'left', 'night-2026-10-02']]);
  expect(siteActionCalls(calls, 'siteMark')).toHaveLength(1);
  // Control: when the night's visit is CLOSED (latest mark a Left) only Arrived and the Left's Undo are offered, no Left.
  await expect(leftBtn(page, 'S1')).toHaveCount(0);
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await expect(markUndoBtn(page, 'S1', 'left')).toBeVisible();
});

// ---- R44 (final fix round C): on the clock by TIME ----
// P1. Jordan tapped Start 10/2 8:00 PM before Night shift was switched on, so the row is filed under day-2026-10-02. It is now 9:20 AM on 10/3
// (the clock's shift is day-2026-10-03, and Night shift was never logged): 13 h 20 min later, inside the 18 h limit. The card shows THAT shift, earlier,
// with its label; End and Undo are offered and Start is not. End writes in day-2026-10-02 (13:20 on the sheet); Undo end at 9:25 takes it back (the card still
// shows that shift: rule 4); End again, then a Start at 9:27 AM is offered and writes in day-2026-10-03.
test('shift times: R44 P1 a Start filed under the day at 8 PM is ended at 9:20 AM in THAT shift; Undo end and a new Start follow', async ({ page }) => {
  const w = shiftWorld();
  w.clockRows = [clockRow(1, 'C03', 'Jordan Demo', 'day-2026-10-02', 'start')];
  w.clock = tAt('09:20:00');
  const calls = await openShift(page, w, { token: 'tok-jordan', clockAt: '2026-10-03T09:20:00-08:00' });
  await expect(shiftLine(page)).toHaveText('Day of 10/2: On the clock since 8:00 PM');
  await expect(page.locator('#shiftEnd')).toBeVisible();
  await expect(page.locator('#shiftUndo')).toBeVisible();
  await expect(page.locator('#shiftStart')).toHaveCount(0);
  await page.click('#shiftEnd');
  await expect(shiftLine(page)).toHaveText('Day of 10/2: Ended 9:20 AM');
  expect(w.clockRows.slice(1).map((r) => [r.kind, r.shift_id, r.crew_id])).toEqual([['end', 'day-2026-10-02', 'C03']]);
  await expect(page.locator('#shiftStart')).toBeVisible();
  w.clock = tAt('09:25:00');
  await expect(page.locator('#shiftUndo')).toHaveText('Undo end');
  await page.click('#shiftUndo');
  await expect(shiftLine(page)).toHaveText('Day of 10/2: On the clock since 8:00 PM');
  expect(w.clockRows.slice(-1).map((r) => [r.kind, r.shift_id])).toEqual([['end_undone', 'day-2026-10-02']]);
  await expect(page.locator('#shiftEnd')).toBeVisible();
  w.clock = tAt('09:26:00');
  await page.click('#shiftEnd');
  await expect(shiftLine(page)).toHaveText('Day of 10/2: Ended 9:26 AM');
  w.clock = tAt('09:27:00');
  await page.click('#shiftStart');
  await expect(shiftLine(page)).toHaveText('On the clock since 9:27 AM');
  expect(w.clockRows.filter((r) => r.crew_id === 'C03').slice(-1).map((r) => [r.kind, r.shift_id])).toEqual([['start', 'day-2026-10-03']]);   // the Start covers the crew (Alex, Casey too)
  expect(clockCalls(calls, 'clockTap').map((c) => c.body.kind)).toEqual(['end', 'end', 'start']);
});

// P2. The edge on the phone: the Start 8:00 PM is 18 h exactly at 2:00 PM (End offered, no Start) and 18 h 01 min at 2:01 PM (no End, Start offered,
// and the old shift keeps its start with no end). A Start then writes in the current shift.
test('shift times: R44 P2 the card offers End up to 18 hours exactly and Start a minute later', async ({ page }) => {
  const ON = shiftWorld(); ON.clockRows = [clockRow(1, 'C03', 'Jordan Demo', 'day-2026-10-02', 'start')]; ON.clock = tAt('14:00:00');
  await openShift(page, ON, { token: 'tok-jordan', clockAt: '2026-10-03T14:00:00-08:00' });
  await expect(page.locator('#shiftEnd')).toBeVisible();
  await expect(page.locator('#shiftStart')).toHaveCount(0);
});
test('shift times: R44 P2 a minute past the limit the card offers Start, not End, and the Start goes to the current shift', async ({ page }) => {
  const w = shiftWorld(); w.clockRows = [clockRow(1, 'C03', 'Jordan Demo', 'day-2026-10-02', 'start')]; w.clock = tAt('14:01:00');
  await openShift(page, w, { token: 'tok-jordan', clockAt: '2026-10-03T14:01:00-08:00' });
  await expect(page.locator('#shiftStart')).toBeVisible();
  await expect(page.locator('#shiftEnd')).toHaveCount(0);
  await expect(shiftLine(page)).toHaveText('');
  await page.click('#shiftStart');
  await expect(shiftLine(page)).toHaveText('On the clock since 2:01 PM');
  expect(w.clockRows.filter((r) => r.crew_id === 'C03').map((r) => [r.kind, r.shift_id])).toEqual([['start', 'day-2026-10-02'], ['start', 'day-2026-10-03']]);
});

// R44 (round C): the Print window is THREE shifts. ST-1 starts 10/2 01:00 = night-2026-10-01, the third shift of the window (night-10-01, day-10-02,
// night-10-02). Alex's night of 10/1 (a Start 10/1 22:30, an End 10/2 04:30) arrives with the first load and prints as its own page BEFORE the night of
// 10/2's; there is no older-nights line, because the storm began inside the window. (Before R44 the window was two shifts and that night was dropped.)
test('crew times sheet: R44 the window is three shifts: the third shift back prints a page and the storm that began there has no older-nights line', async ({ page }) => {
  const w = ctWorld(); w.storms = [{ ...START_ROW, at: '2026-10-02T01:00:00.000-08:00' }];
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: at('06:30') })];
  w.clockRows.push(clockRow(6, 'C01', 'Alex Test', 'night-2026-10-01', 'start', { at: '2026-10-01T22:30:00.000-08:00' }),
    clockRow(7, 'C01', 'Alex Test', 'night-2026-10-01', 'end', { at: '2026-10-02T04:30:00.000-08:00' }));
  await ctOpen(page, w);
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  await expect(ctPages(page)).toHaveCount(2);
  await expect(ctPages(page).nth(0).locator('h1')).toHaveText('Crew timesNight of 10/1');
  await expect(ctPages(page).nth(1).locator('h1')).toHaveText('Crew timesNight of 10/2');
  await expect(page.locator('#clockOlder')).toHaveCount(0);
});

// ---- R45 (final fix round C): a visit is found by time, two names back ----
// Paper: an Arrived tapped 10/2 8:00 PM before Night shift was switched on is filed under day-2026-10-02. It is 9:10 AM on 10/3 (the clock's shift is
// day-2026-10-03, the shift before it night-2026-10-02 holds nothing): 13 h 10 min later, inside 18 h. The Storm tab shows that visit with its label,
// offers Undo(arrived) + Left + Arrived, and the Left is filed in day-2026-10-02; the line reads In 8:00 PM Out 9:10 AM.
const r45Arrived = (extra = {}) => seedMark(1, 'arrived', { shift_id: 'day-2026-10-02', at: '2026-10-02T20:00:00.000-08:00', ...extra });
test('site times: R45 S2 at 9:10 AM a Left on the Arrived of 8 PM two names back is offered and filed in that shift', async ({ page }) => {
  const w = timesWorld(); w.clock = tAt('09:10:00');
  w.log = [r45Arrived()];
  const calls = await openStorm(page, w, { token: 'tok-matt', clockAt: '2026-10-03T09:10:00-08:00' });
  await openRoute(page, 'R1');
  await expect(timesLine(page, 'S1')).toHaveText('Day of 10/2: In 8:00 PM · Out');
  await expect(markUndoBtn(page, 'S1', 'arrived')).toBeVisible();
  await expect(leftBtn(page, 'S1')).toBeVisible();
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await leftBtn(page, 'S1').click();
  // R46 (changed from "the line goes"): the visit is closed now and STAYS on the Storm tab while its Left is within 18 h: the crew sees the Out they
  // tapped, can take it back, and can arrive again. No second Left is offered.
  await expect(timesLine(page, 'S1')).toHaveText('Day of 10/2: In 8:00 PM · Out 9:10 AM');
  await expect(markUndoBtn(page, 'S1', 'left')).toBeVisible();
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await expect(leftBtn(page, 'S1')).toBeHidden();
  expect(w.log[1].at.slice(11, 16)).toBe('09:10');
  expect(w.log.map((r) => [r.state, r.shift_id])).toEqual([['arrived', 'day-2026-10-02'], ['left', 'day-2026-10-02']]);
  expect(siteActionCalls(calls, 'siteMark')).toHaveLength(1);
});
// S3: at 2:01 PM the same Arrived is 18 h 01 min old: that visit is not shown (nothing in the current shift), only Arrived is offered, never Left.
test('site times: R45 S3 past 18 hours the old Arrived is not shown and no Left is offered', async ({ page }) => {
  const w = timesWorld(); w.clock = tAt('14:01:00');
  w.log = [r45Arrived()];
  await openStorm(page, w, { token: 'tok-matt', clockAt: '2026-10-03T14:01:00-08:00' });
  await openRoute(page, 'R1');
  await expect(timesLine(page, 'S1')).toHaveCount(0);
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await expect(leftBtn(page, 'S1')).toHaveCount(0);
  await expect(page.locator('[data-markundo]')).toHaveCount(0);
});
test('site times: R45 at exactly 18 hours the old Arrived is still shown and Left is offered', async ({ page }) => {
  const w = timesWorld(); w.clock = tAt('14:00:00');
  w.log = [r45Arrived()];
  await openStorm(page, w, { token: 'tok-matt', clockAt: '2026-10-03T14:00:00-08:00' });
  await openRoute(page, 'R1');
  await expect(timesLine(page, 'S1')).toHaveText('Day of 10/2: In 8:00 PM · Out');
  await expect(leftBtn(page, 'S1')).toBeVisible();
});
test('site times: R45 an earlier Arrived PAST the limit (shown as the shift before) offers Arrived and its Undo, and no Left', async ({ page }) => {
  // The Arrived was tapped 10/2 14:00 in night-2026-10-02 (the shift before the day of 10/3): 19 h 10 min before 9:10 AM. It is shown, but the server would
  // file a Left in the current shift (an Out with no In), so no Left is offered.
  const w = timesWorld(); w.clock = tAt('09:10:00');
  w.log = [seedMark(1, 'arrived', { shift_id: 'night-2026-10-02', at: '2026-10-02T14:00:00.000-08:00' })];
  await openStorm(page, w, { token: 'tok-matt', clockAt: '2026-10-03T09:10:00-08:00' });
  await openRoute(page, 'R1');
  await expect(timesLine(page, 'S1')).toHaveText('Night of 10/2: In 2:00 PM · Out');
  await expect(arrivedBtn(page, 'S1')).toBeVisible();
  await expect(markUndoBtn(page, 'S1', 'arrived')).toBeVisible();
  await expect(leftBtn(page, 'S1')).toHaveCount(0);
});
test('site times: R45 the Undo of an Arrived two names back names its row and the server takes it back', async ({ page }) => {
  const w = timesWorld(); w.clock = tAt('09:10:00');
  w.log = [r45Arrived()];
  const calls = await openStorm(page, w, { token: 'tok-matt', clockAt: '2026-10-03T09:10:00-08:00' });
  await openRoute(page, 'R1');
  await markUndoBtn(page, 'S1', 'arrived').click();
  await expect(timesLine(page, 'S1')).toHaveCount(0);
  expect(siteActionCalls(calls, 'undoSiteMark').map((c) => c.body.target)).toEqual(['L-1']);
  expect(w.log.map((r) => [r.state, r.shift_id, r.undoes])).toEqual([['arrived', 'day-2026-10-02', null], ['arrived_undone', 'day-2026-10-02', 'L-1']]);
});

// ---------------- Print crew times (R47, Matt 11/11/26): any night's crew times on paper, storm or not ----------------
// cnWorld: NO Storms row at all, an admin on the Storm tab. The Clock tab (the brief's fixture, worked by hand), December 2026, all outside the
// phone's own three-shift window (the phone's clock is 10/3), plus one row inside it so that S.clock is not empty:
//   night-2026-12-04  Alex (C1): start tap 20:05:10, end tap 06:35:40 next day  -> 20:05 to 06:35 = 10 h 30 (30 s dropped) = "10:30"
//                     Bea (C2):  TYPED start 19:45, end tap 06:35:40            -> 19:45 to 06:35 = 10 h 50 = "10:50"
//                     Cy (C3):   start tap 20:10:00, never ended                -> End and Hours blank
//   day-2026-12-06    Dee (C4):  start tap 10:00, end tap 14:15                 -> 4 h 15 = "4:15"
//   night-2026-12-02  Eli (C5):  a start and the undo of it                     -> nobody has a time: not listed
// The list is the whole winter, newest first: Day of 12/6 · 1 person, Night of 12/4 · 3 people, then the in-window Night of 10/2 · 1 person
// (Alex Test; the phone holds that one itself, the list still offers it). The sheet of 12/4 reads, by name: Alex, Bea, Cy.
const cnWorld = () => {
  const w = stormWorld();
  w.storms = [];
  w.crew = w.crew.concat(['Alex', 'Bea', 'Cy', 'Dee', 'Eli'].map((name, i) => ({ id: 'C' + (i + 1), name, phone: '555-02' + i, is_lead: false, rev: 1 })));
  const k = (n, crew, name, shift, kind, extra) => clockRow(n, crew, name, shift, kind, { storm_id: '', route_id: '', ...extra });
  w.clockRows = [
    k(1, 'C1', 'Alex', 'night-2026-12-04', 'start', { at: '2026-12-04T20:05:10.000-09:00' }),
    k(2, 'C1', 'Alex', 'night-2026-12-04', 'end', { at: '2026-12-05T06:35:40.000-09:00' }),
    k(3, 'C2', 'Bea', 'night-2026-12-04', 'typed', { at: '2026-12-05T07:00:00.000-09:00', time_in: '2026-12-04T19:45', by_name: 'Matthew', by_key: 'ADMIN' }),
    k(4, 'C2', 'Bea', 'night-2026-12-04', 'end', { at: '2026-12-05T06:35:40.000-09:00' }),
    k(5, 'C3', 'Cy', 'night-2026-12-04', 'start', { at: '2026-12-04T20:10:00.000-09:00' }),
    k(6, 'C4', 'Dee', 'day-2026-12-06', 'start', { at: '2026-12-06T10:00:00.000-09:00' }),
    k(7, 'C4', 'Dee', 'day-2026-12-06', 'end', { at: '2026-12-06T14:15:00.000-09:00' }),
    k(8, 'C5', 'Eli', 'night-2026-12-02', 'start', { at: '2026-12-02T20:00:00.000-09:00' }),
    k(9, 'C5', 'Eli', 'night-2026-12-02', 'start_undone', { at: '2026-12-02T20:05:00.000-09:00', undoes: 'K-8' }),
    k(10, 'C01', 'Alex Test', 'night-2026-10-02', 'start', { at: '2026-10-02T22:00:00.000-08:00' }),
  ];
  return w;
};
const cnBodies = (calls) => calls.filter((c) => c.body.action === 'getClockNights').map((c) => { const { token, action, ...rest } = c.body; return rest; });
const cnOpen = async (page, w, o = {}) => { await stubPrint(page); return openStorm(page, w, { token: 'tok-matt', ...o }); };
const NIGHT_BTNS = (page) => page.locator('#dlgIn [data-clocknight]');

test('print crew times: an admin with no storm sees the button; a crew member and a lead do not', async ({ page, browser }) => {
  await cnOpen(page, cnWorld());
  await expect(page.locator('#printCrewTimes')).toBeVisible();
  await expect(page.locator('#printCrewTimes')).toHaveText('Print crew times');
  await expect(page.locator('#printSheets')).toHaveCount(0);   // no storm: the button is not tied to one
  const w = cnWorld(); w.storms = [START_ROW];   // an open storm: still there, beside Print sheets
  const ctxOpts = { timezoneId: 'America/Anchorage', viewport: { width: 390, height: 844 } }; // as playwright.config.js
  for (const [token, want] of [['tok-jordan', 0], ['tok-alex', 0], ['tok-matt', 1]]) {
    const c = await browser.newContext(ctxOpts);
    try {
      const p = await c.newPage();
      await openStorm(p, w, { token });
      await expect(p.locator('#stormhead')).toBeVisible();
      if (token === 'tok-alex') await expect(p.locator('[data-shiftsite="S1"]')).toBeVisible();   // the lead's own route drew: the absence is the gate, not a tab that never got there
      if (want) { await expect(p.locator('#printCrewTimes')).toBeVisible(); await expect(p.locator('#printSheets')).toBeVisible(); }
      else await expect(p.locator('#printCrewTimes')).toHaveCount(0);
    } finally { await c.close(); }
  }
});

test('print crew times: the list reads the two nights newest first with their counts, and the request is empty', async ({ page }) => {
  const calls = await cnOpen(page, cnWorld());
  await page.click('#printCrewTimes');
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#dlgIn h2')).toHaveText('Print crew times');
  expect(await NIGHT_BTNS(page).allInnerTexts()).toEqual(['Day of 12/6 · 1 person', 'Night of 12/4 · 3 people', 'Night of 10/2 · 1 person']);   // 12/2 (only a taken-back start) is not offered
  expect(await NIGHT_BTNS(page).evaluateAll((els) => els.map((e) => e.dataset.clocknight))).toEqual(['day-2026-12-06', 'night-2026-12-04', 'night-2026-10-02']);
  expect(cnBodies(calls)).toEqual([{}]);
});

test('print crew times: tapping a night asks for that shift and opens its sheet in the print view, rows worked on paper', async ({ page }) => {
  const calls = await cnOpen(page, cnWorld());
  await page.click('#printCrewTimes');
  await page.click('[data-clocknight="night-2026-12-04"]');
  await expect(page.locator('#printview')).toBeVisible();
  await expect(page.locator('#printview')).toHaveAttribute('aria-label', 'Print crew times');
  await expect(page.locator('#dlg')).toBeHidden();
  await expect(page.locator('#printbar .muted')).toHaveText('1 sheet');
  await expect(page.locator('#printsheets .sheet')).toHaveCount(1);
  await expect(page.locator('#printsheets h1')).toHaveText('Crew timesNight of 12/4');
  expect(await ctCells(page.locator('#printsheets .sheet'))).toEqual([
    ['Alex', '12/4 8:05 PM', '12/5 6:35 AM', '10:30'],
    ['Bea', '12/4 7:45 PM (typed)', '12/5 6:35 AM', '10:50'],
    ['Cy', '12/4 8:10 PM', '', ''],
  ]);
  expect(cnBodies(calls)).toEqual([{}, { shift_id: 'night-2026-12-04' }]);
  // one sheet: no break after it; the phone is asked to print once on open and again from Print; Back closes the view
  expect(await page.locator('#printsheets .sheet').evaluate((e) => getComputedStyle(e).breakAfter)).toBe('auto');
  expect(await page.locator('#printsheets table.times').evaluate((e) => getComputedStyle(e).borderCollapse)).toBe('collapse');
  await expect.poll(() => page.evaluate(() => window.__printed)).toBe(1);
  await page.click('#printNow');
  await expect.poll(() => page.evaluate(() => window.__printed)).toBe(2);
  await page.click('#printBack');
  await expect(page.locator('#printview')).toBeHidden();
  await expect(page.locator('#printCrewTimes')).toBeVisible();
  // the other night is its own sheet: Dee, 10:00 AM to 2:15 PM = 4 h 15
  await page.click('#printCrewTimes');
  await page.click('[data-clocknight="day-2026-12-06"]');
  await expect(page.locator('#printsheets h1')).toHaveText('Crew timesDay of 12/6');
  expect(await ctCells(page.locator('#printsheets .sheet'))).toEqual([['Dee', '12/6 10:00 AM', '12/6 2:15 PM', '4:15']]);
});

test("print crew times: the fetched rows are not merged into the phone's own Clock rows", async ({ page }) => {
  await cnOpen(page, cnWorld());
  // the phone holds the three-shift window around 10/3 only: the one in-window row
  await expect.poll(async () => (await phoneState(page)).clock.map((r) => r.id)).toEqual(['K-10']);
  await page.click('#printCrewTimes');
  await page.click('[data-clocknight="night-2026-12-04"]');
  await expect(page.locator('#printview')).toBeVisible();
  expect((await phoneState(page)).clock.map((r) => r.id)).toEqual(['K-10']);
  await page.click('#printBack');
  expect((await phoneState(page)).clock.map((r) => r.id)).toEqual(['K-10']);
});

test('print crew times: with nothing recorded the dialog says so and closes', async ({ page }) => {
  const w = cnWorld(); w.clockRows = [];
  await cnOpen(page, w);
  await page.click('#printCrewTimes');
  await expect(page.locator('#dlgIn')).toContainText('No shift times recorded yet.');
  await expect(NIGHT_BTNS(page)).toHaveCount(0);
  await expect(page.locator('#dlgIn [role="alert"]')).toHaveCount(0);
  await page.click('#dlgClose');
  await expect(page.locator('#dlg')).toBeHidden();
});

test('print crew times: a failed read says so in an alert, can be closed, and a failed night read keeps the list', async ({ page }) => {
  let drop = 'list';
  await cnOpen(page, cnWorld(), { abortIf: (b) => b.action === 'getClockNights' && ((drop === 'list') || (drop === 'night' && b.shift_id)) });
  await page.click('#printCrewTimes');
  await expect(page.locator('#dlgIn [role="alert"]')).toHaveText("Couldn't reach the server. Try again.");
  await expect(NIGHT_BTNS(page)).toHaveCount(0);
  await page.click('#dlgClose');
  await expect(page.locator('#dlg')).toBeHidden();
  await expect(page.locator('#printCrewTimes')).toBeEnabled();   // not stuck busy
  // the list reads; the night's rows fail: the alert shows inside the open dialog, the list stays, nothing prints
  drop = 'night';
  await page.click('#printCrewTimes');
  await expect(NIGHT_BTNS(page)).toHaveCount(3);
  await page.click('[data-clocknight="night-2026-12-04"]');
  await expect(page.locator('#dlgIn [role="alert"]')).toHaveText("Couldn't reach the server. Try again.");
  await expect(NIGHT_BTNS(page)).toHaveCount(3);
  await expect(NIGHT_BTNS(page).first()).toBeEnabled();
  await expect(page.locator('#printview')).toHaveCount(0);
  // and a retry works
  drop = '';
  await page.click('[data-clocknight="night-2026-12-04"]');
  await expect(page.locator('#printview')).toBeVisible();
  await expect(page.locator('#printsheets h1')).toHaveText('Crew timesNight of 12/4');
});

test('print crew times: a double tap sends one request, on the button and on a night', async ({ page }) => {
  const calls = await cnOpen(page, cnWorld(), { delay: { getClockNights: 600 } });
  await page.evaluate(() => { const b = document.getElementById('printCrewTimes'); b.click(); b.click(); });
  await expect(page.locator('#printCrewTimes')).toBeDisabled();
  await expect(NIGHT_BTNS(page)).toHaveCount(3);
  expect(cnBodies(calls)).toEqual([{}]);
  await page.evaluate(() => { const b = document.querySelector('[data-clocknight="night-2026-12-04"]'); b.click(); b.click(); });
  await expect(NIGHT_BTNS(page).first()).toBeDisabled();
  await expect(NIGHT_BTNS(page).last()).toBeDisabled();
  await expect(page.locator('#printview')).toBeVisible();
  expect(cnBodies(calls)).toEqual([{}, { shift_id: 'night-2026-12-04' }]);
});

// Round D review, finding 1: the list read is out for 600 ms; the admin taps Print route lists meanwhile, so a print view is open when the list lands.
// The late list is dropped: ONE print view (the route lists), no night buttons over it, and after Back the button works again.
test('print crew times: a list that lands after another print view opened is dropped, and the button works again after Back', async ({ page }) => {
  const calls = await cnOpen(page, cnWorld(), { delay: { getClockNights: 600 } });
  await page.locator('#printCrewTimes').click();
  await page.locator('#printRouteLists').click();
  await expect(page.locator('#printview')).toHaveAttribute('aria-label', 'Print route lists');
  await page.waitForTimeout(1000);   // the list reply (600 ms) has landed
  expect(cnBodies(calls)).toEqual([{}]);
  await expect(page.locator('#printview')).toHaveCount(1);
  await expect(page.locator('#printview')).toHaveAttribute('aria-label', 'Print route lists');
  await expect(NIGHT_BTNS(page)).toHaveCount(0);
  await page.locator('#printBack').click();
  await expect(page.locator('#printview')).toHaveCount(0);
  await expect(page.locator('#printCrewTimes')).toBeEnabled();
  await page.locator('#printCrewTimes').click();
  await expect(NIGHT_BTNS(page)).toHaveCount(3);
});

test('print crew times: at 320 px wide the button row stays on screen, in English and in Spanish', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await cnOpen(page, cnWorld());
  const fits = () => page.evaluate(() => {
    const b = document.getElementById('printCrewTimes').getBoundingClientRect();
    return { left: b.left, right: b.right, scroll: document.documentElement.scrollWidth, inner: window.innerWidth };
  });
  let f = await fits();
  expect(f.left).toBeGreaterThanOrEqual(0); expect(f.right).toBeLessThanOrEqual(320); expect(f.scroll).toBeLessThanOrEqual(320);
  await page.evaluate(() => { localStorage.setItem('snow-lang', 'es'); });
  await page.reload();
  await page.click('nav [data-tab="storm"]');
  await expect(page.locator('#printCrewTimes')).toHaveText('Imprimir horas del equipo');
  f = await fits();
  expect(f.left).toBeGreaterThanOrEqual(0); expect(f.right).toBeLessThanOrEqual(320); expect(f.scroll).toBeLessThanOrEqual(320);
});

test('print crew times: in Spanish the button, the dialog and the counts are Spanish; names stay as typed', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await cnOpen(page, cnWorld());
  await expect(page.locator('#printCrewTimes')).toHaveText('Imprimir horas del equipo');
  await page.click('#printCrewTimes');
  await expect(page.locator('#dlgIn h2')).toHaveText('Imprimir horas del equipo');
  expect(await NIGHT_BTNS(page).allInnerTexts()).toEqual(['Día del 12/6 · 1 persona', 'Noche del 12/4 · 3 personas', 'Noche del 10/2 · 1 persona']);
  await page.click('#dlgClose');
  const w = cnWorld(); w.clockRows = [];
  const p2 = await page.context().newPage();
  await p2.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await cnOpen(p2, w);
  await p2.click('#printCrewTimes');
  await expect(p2.locator('#dlgIn')).toContainText('Todavía no hay horas de turno registradas.');
});

// ---------------- board undo (11/12/26): an Undo start / Undo end on the dispatcher's Board route card ----------------
// R1 holds Alex C01 (lead), Jordan C03, Casey C04. Two tapped starts (Alex 2:00, Jordan 2:30) and Casey with none: Start shift would cover ONE
// person (Casey) and Undo start takes back TWO (written 2).
const undoWorld = () => {
  const w = shiftWorld();
  w.clockRows = [clockRow(1, 'C01', 'Alex Test', NIGHT, 'start', { at: tAt('02:00:00') }), clockRow(2, 'C03', 'Jordan Demo', NIGHT, 'start', { at: tAt('02:30:00') })];
  return w;
};
test('board undo: an Undo start on a route with two tapped starts takes both back with one request and offers Start again', async ({ page }) => {
  const w = undoWorld();
  const calls = await openShift(page, w, { token: 'tok-matt' });
  await goBoard(page);
  await expect(clockLine(page, 'C01')).toHaveText('On the clock since 2:00 AM');
  await expect(clockLine(page, 'C03')).toHaveText('On the clock since 2:30 AM');
  const btn = page.locator('[data-clockundo="R1"]');
  await expect(btn).toBeVisible();
  await expect(btn).toHaveText('Undo start');
  await expect(btn).toHaveAttribute('data-kind', 'start');
  await btn.click();
  await expect(page.locator('[data-routeclock="R1"]')).toContainText('Start taken back for 2 people');
  for (const id of ['C01', 'C03', 'C04']) await expect(clockLine(page, id)).toHaveText('Not started');
  await expect(page.locator('[data-clockundo="R1"]')).toHaveCount(0);
  await expect(page.locator('[data-clockstart="R1"]')).toBeVisible();
  const sent = clockCalls(calls, 'clockUndo');
  expect(sent).toHaveLength(1);
  expect(sent[0].body).toEqual({ token: 'tok-matt', action: 'clockUndo', kind: 'start', route_id: 'R1' });
  expect(w.clockRows.map((r) => r.kind)).toEqual(['start', 'start', 'start_undone', 'start_undone']);
});

test('board undo: after an End the card offers Undo end (not Undo start); taking it back brings Undo start', async ({ page }) => {
  const w = undoWorld();
  w.clock = tAt('08:40:00');
  const calls = await openShift(page, w, { token: 'tok-matt' });
  await goBoard(page);
  await page.locator('[data-clockend="R1"]').click();
  await expect(clockLine(page, 'C01')).toHaveText('Ended 8:40 AM');
  const btn = page.locator('[data-clockundo="R1"]');
  await expect(btn).toHaveText('Undo end');
  await expect(btn).toHaveAttribute('data-kind', 'end');
  await btn.click();
  await expect(page.locator('[data-routeclock="R1"]')).toContainText('End taken back for 2 people');
  expect(clockCalls(calls, 'clockUndo')[0].body).toEqual({ token: 'tok-matt', action: 'clockUndo', kind: 'end', route_id: 'R1' });
  await expect(clockLine(page, 'C01')).toHaveText('On the clock since 2:00 AM');
  await expect(page.locator('[data-clockundo="R1"]')).toHaveAttribute('data-kind', 'start');
  await expect(page.locator('[data-clockundo="R1"]')).toHaveText('Undo start');
});

test('board undo: no Undo on a route with nothing to take back, on a route with nobody, or on a typed time; none for the unassigned list', async ({ page }) => {
  const w = shiftWorld();
  w.crew.push({ id: 'C05', name: 'Dana Spare', phone: '555-0105', is_lead: false, rev: 1, profile_id: '6' });   // on no route
  w.clockRows = [clockRow(1, 'C03', 'Jordan Demo', NIGHT, 'typed', { time_in: '2026-10-02T23:40', by_name: 'Matthew' }),
    clockRow(2, 'C05', 'Dana Spare', NIGHT, 'start', { at: tAt('02:00:00') })];
  await openShift(page, w, { token: 'tok-matt' });
  await goBoard(page);
  await expect(page.locator('[data-routeclock="R1"]')).toBeVisible();
  await expect(clockLine(page, 'C03')).toHaveText('On the clock since 11:40 PM (typed by Matthew)');
  await expect(page.locator('[data-clockundo]')).toHaveCount(0);
});
test('board undo: a tapped start beside a typed one takes back only the tapped one; the typed time stays on the Board', async ({ page }) => {
  const w = shiftWorld();
  w.clockRows = [clockRow(1, 'C01', 'Alex Test', NIGHT, 'start', { at: tAt('02:00:00') }),
    clockRow(2, 'C03', 'Jordan Demo', NIGHT, 'typed', { time_in: '2026-10-02T23:40', by_name: 'Matthew' })];
  const calls = await openShift(page, w, { token: 'tok-matt' });
  await goBoard(page);
  await page.locator('[data-clockundo="R1"]').click();
  await expect(page.locator('[data-routeclock="R1"]')).toContainText('Start taken back for 1 person');
  expect(clockCalls(calls, 'clockUndo')).toHaveLength(1);
  await expect(clockLine(page, 'C01')).toHaveText('Not started');
  await expect(clockLine(page, 'C03')).toHaveText('On the clock since 11:40 PM (typed by Matthew)');
  expect(w.clockRows.map((r) => r.kind)).toEqual(['start', 'typed', 'start_undone']);
  await expect(page.locator('[data-clockundo="R1"]')).toHaveCount(0);   // only the typed time is left: nothing more to take back
});

test('board undo: a double tap sends one request, and the button is disabled while it is out', async ({ page }) => {
  const w = undoWorld();
  const calls = await openShift(page, w, { token: 'tok-matt', delay: { clockUndo: 700 } });
  await goBoard(page);
  await page.locator('[data-clockundo="R1"]').dblclick();
  await expect(page.locator('[data-routeclock="R1"]')).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('[data-clockundo="R1"]')).toBeDisabled();
  await expect(clockLine(page, 'C01')).toHaveText('Not started');
  expect(clockCalls(calls, 'clockUndo')).toHaveLength(1);
  expect(w.clockRows.filter((r) => r.kind === 'start_undone')).toHaveLength(2);
});
test('board undo: a refused Undo shows the failure line, writes nothing, and the Board catches up with the server', async ({ page }) => {
  const w = undoWorld();
  const calls = await openShift(page, w, { token: 'tok-matt' });
  await goBoard(page);
  w.clockRows = [];   // the server no longer holds the starts (a teammate took them back): the phone still shows the button
  await page.locator('[data-clockundo="R1"]').click();
  await expect(page.locator('[data-routeclock="R1"] .err')).toContainText('Not saved: Nothing to take back');
  expect(clockCalls(calls, 'clockUndo')).toHaveLength(1);
  expect(w.clockRows).toHaveLength(0);
  // the refusal carries the server's rows: the phone now agrees with it, so the stale button is gone and the failure line stays
  await expect(clockLine(page, 'C01')).toHaveText('Not started');
  await expect(page.locator('[data-clockundo="R1"]')).toHaveCount(0);
  await expect(page.locator('[data-routeclock="R1"] .err')).toContainText('Nothing to take back');
});
test('board undo: a crew member has no Board and so no route Undo, and the Undo on their own card is unchanged', async ({ page }) => {
  const w = undoWorld();
  await openShift(page, w);
  await expect(page.locator('nav [data-tab="board"]')).toHaveCount(0);
  await expect(page.locator('[data-clockundo]')).toHaveCount(0);
  await expect(page.locator('#shiftUndo')).toHaveText('Undo start');
});

for (const lang of ['en', 'es']) {
  test('board undo: at 320 px wide (' + lang + ') the route card with Start, End, Undo and a long name stays on screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    if (lang === 'es') await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
    const w = shiftWorld();
    w.crew.find((c) => c.id === 'C04').name = 'Bartholomew Featherstonehaugh-Smythe';
    w.clockRows = [clockRow(1, 'C01', 'Alex Test', NIGHT, 'start', { at: tAt('02:00:00') }),
      clockRow(2, 'C03', 'Jordan Demo', NIGHT, 'start', { at: tAt('02:30:00') })];
    await openShift(page, w, { token: 'tok-matt' });
    await page.click('nav [data-tab="board"]');
    await expect(page.locator('[data-clockstart="R1"]')).toBeVisible();
    await expect(page.locator('[data-clockend="R1"]')).toBeVisible();
    await expect(page.locator('[data-clockundo="R1"]')).toBeVisible();
    await expect(page.locator('[data-clockundo="R1"]')).toHaveText(lang === 'es' ? 'Deshacer inicio' : 'Undo start');
    const r = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll('.board-route[data-route="R1"] button, .board-route[data-route="R1"] .clockrow, .board-route[data-route="R1"] [data-clock]'));
      return { scroll: document.documentElement.scrollWidth, boxes: els.map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)]; }) };
    });
    expect(r.scroll).toBeLessThanOrEqual(320);
    for (const [l, rt] of r.boxes) { expect(l).toBeGreaterThanOrEqual(0); expect(rt).toBeLessThanOrEqual(320); }
  });
}

// ---------------- New concrete on the Storm tab (Matt, 11/12/26) ----------------
// A walk marked new concrete shows "Sand only, no salt" and its Treated button reads "Sanded"; the tap is still saved as
// `treated` (the server and the DONE list know no other word). Nothing on a striped walk may say "Treated".
// Fixture, by hand: stormWorld() plus Z4 "Side path" (a plain sidewalk). Walks by name: Heated walk (Z2), Main entry (Z1),
// Side path (Z4). Z1 is striped, Z4 plain; the heated Z2 is striped in the red test.
//   Z1 striped sidewalk -> Cleared / Sanded / Problem + the line.  Z4 plain -> Cleared / Treated / Problem, no line.
//   Z2 striped heated   -> Checked / Problem + the line (heated walks are never treated, so never Sanded).
const ncWorld = (o = {}) => {
  const w = stormWorld();
  w.zones[0].new_concrete = true;
  w.zones.push({ id: 'Z4', site_id: 'S1', type: 'sidewalk', name: 'Side path', rev: 1 });
  if (o.heated) w.zones[1].new_concrete = true;
  return w;
};
const noSalt = (page, key) => walkRow(page, key).locator('.walk-nosalt');

test('new concrete: a striped walk shows the line and a Sanded button, a plain walk shows Treated and no line', async ({ page }) => {
  await openStorm(page, ncWorld());
  await expect(noSalt(page, 'S1|Z1')).toHaveText('Sand only, no salt');
  expect(await walkRow(page, 'S1|Z1').locator('.walkbtn').allTextContents()).toEqual(['Cleared', 'Sanded', 'Problem']);
  expect(await walkRow(page, 'S1|Z1').locator('.walkbtn').evaluateAll((els) => els.map((e) => e.dataset.state))).toEqual(['cleared', 'treated', 'problem']); // the state stays treated
  await expect(walkRow(page, 'S1|Z1')).not.toContainText('Treated');
  expect(await walkRow(page, 'S1|Z4').locator('.walkbtn').allTextContents()).toEqual(['Cleared', 'Treated', 'Problem']);
  await expect(noSalt(page, 'S1|Z4')).toHaveCount(0);
  await expect(noSalt(page, 'S1|Z2')).toHaveCount(0);
});

test('new concrete: tapping Sanded sends state treated, the row reads Sanded, and Undo goes back to the right word (never Treated)', async ({ page }) => {
  const w = ncWorld();
  const calls = await openStorm(page, w);
  await walkBtn(page, 'S1|Z1', 'cleared').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared · Jordan Demo · 7:50 AM');
  await walkBtn(page, 'S1|Z1', 'treated').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Sanded · Jordan Demo · 7:50 AM');
  const taps = tapCalls(calls);
  expect(taps).toHaveLength(2);
  expect(taps[1].body).toMatchObject({ action: 'tapZone', site_id: 'S1', zone_id: 'Z1', state: 'treated' });
  expect(JSON.stringify(taps[1].body)).not.toMatch(/sanded/i); // a displayed word only
  expect(w.log[1].state).toBe('treated');
  await expect(walkBtn(page, 'S1|Z1', 'treated')).toHaveAttribute('aria-pressed', 'true');
  await expect(walkRow(page, 'S1|Z1')).not.toContainText('Treated');
  // Undo restores Cleared, and the button is no longer pressed.
  await walkRow(page, 'S1|Z1').locator('[data-undo]').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Cleared · Jordan Demo');
  await expect(walkRow(page, 'S1|Z1')).not.toContainText(/Treated|Sanded ·/);
  await expect(walkBtn(page, 'S1|Z1', 'treated')).toHaveAttribute('aria-pressed', 'false');
  // The other way round: a Problem over an earlier Sanded; Undo of the Problem restores the Treated row, which reads Sanded.
  await walkBtn(page, 'S1|Z1', 'treated').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Sanded · Jordan Demo');
  await walkBtn(page, 'S1|Z1', 'problem').click(); // a Problem asks for a note first
  await page.fill('[data-note="S1|Z1"]', 'ice under it');
  await page.click('[data-send="S1|Z1"]');
  await expect(walkRow(page, 'S1|Z1')).toContainText('Problem · Jordan Demo');
  await walkRow(page, 'S1|Z1').locator('[data-undo]').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Sanded · Jordan Demo');
  await expect(walkRow(page, 'S1|Z1')).not.toContainText('Treated');
});

test('new concrete: a plain walk is untouched by all this: Treated sent, Treated read back', async ({ page }) => {
  const calls = await openStorm(page, ncWorld());
  await walkBtn(page, 'S1|Z4', 'treated').click();
  await expect(walkRow(page, 'S1|Z4')).toContainText('Treated · Jordan Demo · 7:50 AM');
  await expect(walkRow(page, 'S1|Z4')).not.toContainText('Sanded');
  expect(tapCalls(calls)[0].body).toMatchObject({ zone_id: 'Z4', state: 'treated' });
});

test('new concrete: a striped heated walk offers Checked / Problem and the line, never Sanded', async ({ page }) => {
  await openStorm(page, ncWorld({ heated: true }));
  await expect(noSalt(page, 'S1|Z2')).toHaveText('Sand only, no salt');
  expect(await walkRow(page, 'S1|Z2').locator('.walkbtn').allTextContents()).toEqual(['Checked', 'Problem']);
  await expect(walkRow(page, 'S1|Z2')).not.toContainText(/Sanded|Treated/);
  await walkBtn(page, 'S1|Z2', 'checked').click();
  await expect(walkRow(page, 'S1|Z2')).toContainText('Checked · Jordan Demo');
});

test('new concrete: sanding while it snows warns "sanded anyway" on a striped walk and "treated anyway" on a plain one', async ({ page }) => {
  const w = ncWorld();
  w.storms.push({ id: 'ST-2', seq: 2, kind: 'snowing', storm_id: 'ST-1', at: at('06:10'), by_name: 'Matthew' });
  await openStorm(page, w, { delay: { tapZone: 500 } });
  await walkBtn(page, 'S1|Z1', 'treated').click();
  const warn = page.locator('[data-warn="S1|Z1"]');
  await expect(warn).toBeVisible(); // at once, while the tap is on its way
  await expect(warn).toHaveText("It's still snowing: sanded anyway");
  await expect(walkRow(page, 'S1|Z1')).toContainText('Sanded · Jordan Demo');
  await pollNow(page);
  await expect(warn).toHaveText("It's still snowing: sanded anyway"); // from the saved row, same word
  await walkBtn(page, 'S1|Z4', 'treated').click();
  await expect(page.locator('[data-warn="S1|Z4"]')).toHaveText("It's still snowing: treated anyway");
  await expect(page.getByText('treated anyway')).toHaveCount(1); // not on the striped walk
});

test("new concrete: the map card for a striped zone is the list's walk: the line, Sanded, and the tap sends treated", async ({ page }) => {
  const w = tapWorld(); w.zones[0].new_concrete = true;
  const calls = await stormMap(page, w);
  await tapAt(page, MID);
  await expect(inSheet(page, 'h2')).toContainText('Main entry');
  await expect(inSheet(page, '.walk-nosalt')).toHaveText('Sand only, no salt');
  await expect(inSheet(page, '.walk-nosalt')).toHaveCount(1); // the card's own line is left out when the walk slot carries it: once, never twice
  expect(await inSheet(page, '[data-walk="S1|Z1"]').allTextContents()).toEqual(['Cleared', 'Sanded', 'Problem']);
  await inSheet(page, '[data-walk="S1|Z1"][data-state="treated"]').click();
  await expect(inSheet(page, '[data-walkrow="S1|Z1"]')).toContainText('Sanded · Jordan Demo · 7:50 AM');
  expect(tapCalls(calls)[0].body).toMatchObject({ zone_id: 'Z1', state: 'treated' });
  // and the same walk on the list
  await page.click('#mapback');
  await expect(walkRow(page, 'S1|Z1')).toContainText('Sanded · Jordan Demo');
});

test('new concrete: Spanish reads Solo arena, sin sal / Con arena / the sanded warning, and keeps the zone name as typed', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  const w = ncWorld();
  w.storms.push({ id: 'ST-2', seq: 2, kind: 'snowing', storm_id: 'ST-1', at: at('06:10'), by_name: 'Matthew' });
  w.zones[0].name = 'Sanded walk'; // a name that is a dictionary word: it must stay as typed
  await openStorm(page, w);
  await expect(noSalt(page, 'S1|Z1')).toHaveText('Solo arena, sin sal');
  expect(await walkRow(page, 'S1|Z1').locator('.walkbtn').allTextContents()).toEqual(['Despejado', 'Con arena', 'Problema']);
  await expect(walkRow(page, 'S1|Z1').locator('.walk-name span[data-no-es]')).toHaveText('Sanded walk');
  expect(await walkRow(page, 'S1|Z4').locator('.walkbtn').allTextContents()).toEqual(['Despejado', 'Tratado', 'Problema']);
  await walkBtn(page, 'S1|Z1', 'treated').click();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Con arena · Jordan Demo');
  await expect(page.locator('[data-warn="S1|Z1"]')).toHaveText('Sigue nevando: con arena de todos modos');
  await expect(page.getByText('Sand only, no salt', { exact: true })).toHaveCount(0);
});

test('new concrete: the Spanish map legend row reads Concreto nuevo: solo arena, sin sal', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  const w = tapWorld(); w.zones[0].new_concrete = true;
  await stormMap(page, w);
  await expect(page.locator('#maplegend span').last()).toHaveText('Concreto nuevo: solo arena, sin sal');
  await expect(page.getByText('New concrete: sand only, no salt')).toHaveCount(0);
});

test('new concrete: at 320 px the striped card does not scroll sideways', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const w = ncWorld();
  w.storms.push({ id: 'ST-2', seq: 2, kind: 'snowing', storm_id: 'ST-1', at: at('06:10'), by_name: 'Matthew' });
  await openStorm(page, w);
  await walkBtn(page, 'S1|Z1', 'treated').click();
  await expect(page.locator('[data-warn="S1|Z1"]')).toBeVisible();
  await expect(walkRow(page, 'S1|Z1')).toContainText('Sanded · Jordan Demo');
  const r = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, right: Math.max(...[...document.querySelectorAll('[data-walkrow="S1|Z1"], [data-walkrow="S1|Z1"] *')].map((e) => e.getBoundingClientRect().right)) }));
  expect(r.scroll).toBeLessThanOrEqual(320);
  expect(r.right).toBeLessThanOrEqual(320);
});

test('new concrete: Print route lists tags a striped walk (sand only, no salt) and only that walk', async ({ page }) => {
  const w = rlWorld(); w.zones[0].new_concrete = true; // Main entry
  await stubPrint(page);
  await openStorm(page, w, { token: 'tok-matt' });
  await page.click('#printRouteLists');
  const n2 = page.locator('#printsheets .rl-page').nth(0);
  // One line per site (11/14/26): the striped walk is named on its site's "Sand only, no salt:" line, and only it.
  await expect(n2.locator('.rl-nosalt')).toHaveText('Sand only, no salt: Main entry');
  expect(await page.locator('#printsheets .rl-nosalt').count()).toBe(1);
});

// ---------------- Curbs for the crew (Matt, 11/13/26): a site shows its curb lines to the crew only when its box is ticked ----------------
// ccWorld, by hand. PAC (S1) is a No site (no `crew_curbs`), its curbs are CURBS (Z6 300 ft + Z7 200 ft). EXTRA (S3, on PAC's route N1) is a Yes site
// (`crew_curbs: true`) with a sidewalk "Front walk" (Z9) and one curb line Z8 (1,200 sq ft / 4 = 300 ft).
//   Walks at PAC for the crew: Heated walk, Main entry (by name), no Curbs item.
//   Walks at EXTRA: Front walk, then "Curbs: clear 4 ft back (about 300 ft)" (curbs-1).
const ccWorld = () => {
  const w = liveWorld();
  w.sites = w.sites.map((s) => (s.id === 'S3' ? { ...s, crew_curbs: true } : s));
  w.zones.push(...CURBS, { id: 'Z9', site_id: 'S3', type: 'sidewalk', name: 'Front walk', rev: 1 },
    { id: 'Z8', site_id: 'S3', type: 'hand', name: 'Curb - dock', area_sqft: 1200, from: 'bootprint:J2:8', rev: 1 });
  // The crew's phone lists the sites of the posted route it is on: put EXTRA on N1's post beside PAC.
  w.posts = w.posts.map((p) => ({ ...p, routes: p.routes.map((r) => (r.id === 'R1' ? { ...r, sites: [...r.sites, { id: 'S3', name: 'EXTRA' }] } : r)) }));
  return w;
};
test('crew curbs: the crew\'s Storm tab has no Curbs walk at a No site, and the Yes site is as it was', async ({ page }) => {
  await openStorm(page, ccWorld());
  expect(await page.locator('[data-walkrow^="S1|"]').evaluateAll((els) => els.map((e) => e.dataset.walkrow))).toEqual(['S1|Z2', 'S1|Z1']);
  expect(await page.locator('[data-walkrow^="S3|"]').evaluateAll((els) => els.map((e) => e.dataset.walkrow))).toEqual(['S3|Z9', 'S3|curbs-1']);
  await expect(walkRow(page, 'S3|curbs-1')).toContainText('Curbs: clear 4 ft back (about 300 ft)');
});
test('crew curbs: a No site whose other walks are done reads Done, and the Yes site still waits for its curbs (live view)', async ({ page }) => {
  // PAC: Main entry cleared, Heated walk checked -> Done with no curb tap (the curbs are not its walks). EXTRA: Front walk cleared,
  // its Curbs item untapped -> Touched, as it is today. Route N1 = PAC + EXTRA: 1 of 2 sites done, 1 touched.
  const w = ccWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: at('06:30') }), logRow(2, 'S1', 'Z2', 'checked', 'Jordan Demo', { by_key: 'C03', at: at('06:40') }),
    logRow(3, 'S3', 'Z9', 'cleared', 'Alex Test', { at: at('06:45') })];
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('[data-livesite="S1"] .live-status')).toHaveText('Done');
  await expect(page.locator('[data-livesite="S3"] .live-status')).toHaveText('Touched');
  await expect(page.locator('[data-liveroute="R1"] .live-count')).toHaveText('1 of 2 sites done, 1 touched');
});
test('crew curbs: For BT at a No site carries no curb line and no "Not done" for them', async ({ page }) => {
  const w = ccWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: '2026-10-03T06:30:00.000-08:00' }), logRow(2, 'S1', 'Z2', 'checked', 'Alex Test', { at: '2026-10-03T06:45:00.000-08:00' })];
  await openStorm(page, w, { token: 'tok-alex' });
  await page.locator('[data-bt="S1"]').click();
  await expect(page.locator('[data-btrow="notes"] .bt-val')).toHaveText('Cleared: Main entry. Checked: Heated walk.');
});
test('crew curbs: Print route lists has no curb box at a No site and keeps it at a Yes site', async ({ page }) => {
  // One line per site (11/14/26): rlWorld's N2 is PAC, one row. At No the crew has no curb item: Done + Treated (Main entry) = two
  // boxes and no Curbs done column, so no "Curbs" anywhere. At Yes: Done, Treated, Curbs done = three boxes, and the curb item's line.
  const w = rlWorld(); w.zones.push(...CURBS);
  await stubPrint(page);
  await openStorm(page, w, { token: 'tok-matt' });
  await page.click('#printRouteLists');
  const n2 = page.locator('#printsheets .rl-page').nth(0);
  await expect(n2.locator('.rl-box')).toHaveCount(2);
  await expect(n2).not.toContainText('Curbs');
  const yes = rlWorld(); yes.zones.push(...CURBS); yes.sites = yes.sites.map((s) => (s.id === 'S1' ? { ...s, crew_curbs: true } : s));
  const page2 = await page.context().newPage();
  await stubPrint(page2);
  await openStorm(page2, yes, { token: 'tok-matt' });
  await page2.click('#printRouteLists');
  const y2 = page2.locator('#printsheets .rl-page').nth(0);
  await expect(y2.locator('.rl-box')).toHaveCount(3);
  await expect(y2).toContainText('Curbs: clear 4 ft back (about 500 ft)');
});

test('crew curbs: ticking the box on the Sites tab brings the curbs back to the live view at once (the memo follows S.sites)', async ({ page }) => {
  // PAC (No): Main entry cleared, Heated walk checked -> Done. Tick Curbs for the crew and Save: its CURBS become walks, none tapped -> Touched.
  const w = liveWorld(); w.zones.push(...CURBS);
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: at('06:30') }), logRow(2, 'S1', 'Z2', 'checked', 'Jordan Demo', { by_key: 'C03', at: at('06:40') })];
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('[data-livesite="S1"] .live-status')).toHaveText('Done');
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-edit="site:S1"]');
  await page.check('#s_crew_curbs');
  await page.click('#s_save');
  await expect(page.locator('#dlg')).toBeHidden();
  await page.click('nav [data-tab="storm"]');
  await expect(page.locator('[data-livesite="S1"] .live-status')).toHaveText('Touched');
});

// ---------- push wiring (crew notifications, Task 7): what app.js does with push_key / push_ids ----------
// lib/push.js is node-tested on its own; these pin the app's side: both bootstrap sites hand the server's key and ids to
// SnowPush.refresh, the state already known carries over, and a refresh that finds a DIFFERENT state renders once more.
// SnowPush.refresh is replaced by a spy AFTER the scripts load and BEFORE sign-in. No card is drawn here (Task 8).
const PUSH_INV = (p) => p.action === 'getProfiles' ? { profiles: PROFILES }
  : p.action === 'verifyPin' && p.id === '1' && p.pin === '1111' ? { valid: true, success: true, id: 1, name: 'Matthew', status: 'approved', token: 'tok-matt' }
  : { valid: false, attemptsLeft: 4 };

async function pushSpy(page) {
  await page.evaluate(() => {
    window.__seen = []; window.__pending = [];
    // renders = batches that rewrote the tab bar (render() sets #tabs.innerHTML every time)
    window.__renders = 0;
    new MutationObserver((ms) => { window.__renders += ms.filter((m) => m.addedNodes.length).length; }).observe(document.getElementById('tabs'), { childList: true });
    window.SnowPush.refresh = (S) => {
      const mine = S.push;
      window.__seen.push({ key: mine.key, ids: mine.ids.slice(), state: mine.state });
      return new Promise((res) => window.__pending.push((state) => { if (state) mine.state = state; res(mine.state); }));
    };
  });
}
const seen = (page) => page.evaluate(() => window.__seen);
const renders = (page) => page.evaluate(() => window.__renders);
async function signInMatt(page) {
  await page.selectOption('#si_who', '1');
  await page.fill('#si_pin', '1111');
  await page.click('#si_go');
  await expect(page.locator('nav [data-tab="storm"]')).toBeVisible();
}
// The server's reply carries a key and a (changeable) list of ids; the first saveSite conflicts so the app re-bootstraps.
function pushWorld(box) {
  const state = world(), base = fakeSnow(state);
  let first = true;
  return (b) => {
    if (b.action === 'saveSite' && first) {
      first = false;
      state.sites = state.sites.map((s) => (s.id === 'S1' ? { ...s, rev: 2, notes: 'theirs' } : s));
      return { ok: false, code: 'conflict', reason: 'Someone changed this since you opened it. Reload and try again.', version: 'btpanel-1', action: b.action };
    }
    const r = base(b);
    if (b.action === 'bootstrap' && r.ok && box.withPush) Object.assign(r, { push_key: box.key, push_ids: box.ids });
    return r;
  };
}
async function reBootstrap(page) {
  await page.click('nav [data-tab="sites"]');
  await page.click('[data-edit="site:S1"]');
  await page.click('#s_save');
  await expect(page.locator('#s_err')).toContainText('Someone changed this');
}

test('push wiring: both bootstrap sites hand the reply push_key and push_ids to SnowPush.refresh', async ({ page }) => {
  const box = { withPush: true, key: 'BKey-fake_pushKey123', ids: ['1111aaaa2222bbbb', '3333cccc4444dddd'] };
  const calls = await open(page, { snow: pushWorld(box), inv: PUSH_INV });
  await pushSpy(page);
  await signInMatt(page);
  await expect.poll(async () => (await seen(page)).length).toBe(1);
  expect((await seen(page))[0]).toEqual({ key: 'BKey-fake_pushKey123', ids: ['1111aaaa2222bbbb', '3333cccc4444dddd'], state: 'unsupported' });
  box.ids = ['5555eeee6666ffff'];
  await reBootstrap(page);
  await expect.poll(() => boots(calls).length).toBe(2);
  await expect.poll(async () => (await seen(page)).length).toBe(2);
  expect((await seen(page))[1].ids).toEqual(['5555eeee6666ffff']);
  expect((await seen(page))[1].key).toBe('BKey-fake_pushKey123');
});

test('push wiring: an old backend (no push fields at all) gives key null, ids [], and no error', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await open(page, { snow: pushWorld({ withPush: false }), inv: PUSH_INV });
  await pushSpy(page);
  await signInMatt(page);
  await expect.poll(async () => (await seen(page)).length).toBe(1);
  expect((await seen(page))[0]).toEqual({ key: null, ids: [], state: 'unsupported' });
  expect(errors).toEqual([]);
});

test('push wiring: a refresh that finds the same state renders nothing extra', async ({ page }) => {
  const box = { withPush: true, key: 'BKey-fake_pushKey123', ids: ['1111aaaa2222bbbb'] };
  await open(page, { snow: pushWorld(box), inv: PUSH_INV });
  await pushSpy(page);
  await signInMatt(page);
  await expect.poll(async () => (await seen(page)).length).toBe(1);
  const r0 = await renders(page);
  await page.evaluate(() => window.__pending[0]());                 // answers 'unsupported' again: the same
  await page.waitForTimeout(250);
  expect(await renders(page)).toBe(r0);
});

test('push wiring: a different state renders once; the next bootstrap starts from it and the same answer is quiet', async ({ page }) => {
  const box = { withPush: true, key: 'BKey-fake_pushKey123', ids: ['1111aaaa2222bbbb'] };
  await open(page, { snow: pushWorld(box), inv: PUSH_INV });
  await pushSpy(page);
  await signInMatt(page);
  await expect.poll(async () => (await seen(page)).length).toBe(1);
  let r0 = await renders(page);
  await page.evaluate(() => window.__pending[0]('off'));
  await expect.poll(() => renders(page)).toBe(r0 + 1);
  await page.waitForTimeout(250);
  expect(await renders(page)).toBe(r0 + 1);                          // once, not twice
  await reBootstrap(page);
  await expect.poll(async () => (await seen(page)).length).toBe(2);
  expect((await seen(page))[1].state).toBe('off');                   // carried over, not reset to unsupported
  r0 = await renders(page);
  await page.evaluate(() => window.__pending[1]('off'));            // the same as before this bootstrap
  await page.waitForTimeout(250);
  expect(await renders(page)).toBe(r0);
});

test('push wiring: an older refresh that lands after a newer bootstrap is ignored', async ({ page }) => {
  const box = { withPush: true, key: 'BKey-fake_pushKey123', ids: ['1111aaaa2222bbbb'] };
  await open(page, { snow: pushWorld(box), inv: PUSH_INV });
  await pushSpy(page);
  await signInMatt(page);
  await expect.poll(async () => (await seen(page)).length).toBe(1);
  await reBootstrap(page);                                           // refresh 1 is still unanswered
  await expect.poll(async () => (await seen(page)).length).toBe(2);
  const r0 = await renders(page);
  await page.evaluate(() => window.__pending[0]('on'));             // the stale one lands: draws nothing
  await page.waitForTimeout(250);
  expect(await renders(page)).toBe(r0);
  await page.evaluate(() => window.__pending[1]('off'));            // the current one lands: draws
  await expect.poll(() => renders(page)).toBe(r0 + 1);
});

// Directions, the Next site bar (Matt, 11/20/26): the one-site drill-in from the handoff card draws no bar. On paper: LEFT-RANK-1 (S4, 1 walk,
// address given) has a day-shift Arrived at 9:20 and a Left at 9:25, so its card is working with the latest mark a Left, which is when the
// bar WOULD show on a route (S5 on the same card list is a different route; the drill-in passes no next site). The drill-in: the site's own
// bar is "working" (so the card is otherwise eligible), no [data-nextsite], and the Directions link on the card is there once.
test('next bar: the one-site drill-in has no bar, but keeps its Directions link', async ({ page }) => {
  const w = handoffWorld();
  w.sites[3].address = '400 Test Way';
  w.log.push(dayTap(6, 'S4', '*', 'arrived', 'Alex Test', 'C01', '09:20'), dayTap(7, 'S4', '*', 'left', 'Alex Test', 'C01', '09:25'));
  await openStorm(page, w, { clockAt: HO_DAY });
  await page.click('[data-leftover="S4"]');
  await expect(page.locator('#siteBack')).toBeVisible();
  await expect(page.locator('[data-shiftsite="S4"] .site-bar')).toHaveAttribute('data-status', 'working');
  await expect(page.locator('[data-nextsite]')).toHaveCount(0);
  await expect(page.locator('a[data-directions]')).toHaveCount(1);
});

// ---------- Check night (design 11/24/26) ----------
test.describe('check night:', () => {
  test('the live summary says 2 of 3 sites checked', async ({ page }) => {
    // The paper fixture: a check night (the start row says check:true); one route of three sites. S1 (PAC) and S2 (TUDOR-TRANSIT) each
    // have an Arrived and a Left; S3 has no row. Visited = 2 of 3 sites, so the line leads with "2 of 3 sites checked" and not with
    // the done count. Arrived / Left are not walk taps: no tap yet, and the one route has had none, so "0 of 1 routes started".
    const w = stormWorld();
    w.sites = [...w.sites, { id: 'S3', name: 'MC Properties', rev: 1 }];
    w.routes = [{ id: 'R6', name: 'N6', rev: 1, site_ids: ['S1', 'S2', 'S3'] }];
    w.storms = [{ ...START_ROW, check: true }];
    w.log = [logRow(1, 'S1', '*', 'arrived', 'Alex Test'), logRow(2, 'S1', '*', 'left', 'Alex Test'),
      logRow(3, 'S2', '*', 'arrived', 'Alex Test'), logRow(4, 'S2', '*', 'left', 'Alex Test')];
    await openStorm(page, w, { token: 'tok-matt' });
    await expect(page.locator('#livesum')).toContainText('2 of 3 sites checked');
    await expect(page.locator('#livesum')).not.toContainText('sites done');
  });

  // ---- Task 7: the Storm tab's controls, the header, the confirms (Matt 11/24/26) ----
  const kinds = (page) => page.locator('[data-storm]').evaluateAll((els) => els.map((e) => e.dataset.storm));
  const checkWorld = () => { const w = stormWorld(); w.storms = [{ ...START_ROW, check: true }]; return w; };

  test('the two Start buttons, and Start check night asks first and sends check:true', async ({ page }) => {
    // On paper: no storm yet, so no Reopen. The set is exactly Start storm + Start check night, in that order, both visible.
    // Cancel sends nothing; Yes sends { kind:'start', check:true }; the server (fake) writes a start row with check:true,
    // so the header reads "Check night open" with no weather words.
    const w = stormWorld(); w.storms = [];
    const calls = await openStorm(page, w, { token: 'tok-matt' });
    await expect(page.locator('#stormhead')).toHaveText('No storm open');
    expect(await kinds(page)).toEqual(['start', 'startcheck']);
    await expect(ctl(page, 'start')).toBeVisible();
    await expect(ctl(page, 'start')).toHaveText('Start storm');
    await expect(ctl(page, 'startcheck')).toBeVisible();
    await expect(ctl(page, 'startcheck')).toHaveText('Start check night');
    await ctl(page, 'startcheck').click();
    await expect(page.locator('#dlg')).toBeVisible();
    await expect(page.locator('#dlgIn h2')).toHaveText('Start a check night?');
    await expect(page.locator('#dlgIn')).toContainText('Are you sure?');
    await expect(page.locator('#dlgIn')).toContainText('Crews mark Arrived and Left at each site. Nothing already logged is deleted.');
    await expect(page.locator('#sc_yes')).toHaveText('Yes, start check night');
    expect(stormCalls(calls)).toHaveLength(0);
    await page.click('#dlgClose');
    await expect(page.locator('#dlg')).toBeHidden();
    expect(stormCalls(calls)).toHaveLength(0);
    await ctl(page, 'startcheck').click();
    await page.click('#sc_yes');
    await expect(page.locator('#stormhead')).toHaveText('Check night open');
    expect(stormCalls(calls)).toHaveLength(1);
    expect(stormCalls(calls)[0].body).toMatchObject({ action: 'stormAction', kind: 'start', check: true });
    expect(w.storms.map((r) => [r.kind, r.check === true])).toEqual([['start', true]]);
  });

  test('plain Start storm still sends no check', async ({ page }) => {
    // On paper: Start storm's body is { kind:'start' } with no check key at all (the server reads a missing check as a storm).
    const w = stormWorld(); w.storms = [];
    const calls = await openStorm(page, w, { token: 'tok-matt' });
    await ctl(page, 'start').click();
    await expect(page.locator('#dlgIn h2')).toHaveText('Start a new storm?');
    await page.click('#sc_yes');
    await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
    expect(stormCalls(calls)[0].body.kind).toBe('start');
    expect(stormCalls(calls)[0].body).not.toHaveProperty('check');
  });

  test('an open check night shows Close check night, Make it a storm, Night shift on, and no Snowing switch', async ({ page }) => {
    // On paper: an open check night offers exactly end, tostorm, night_on (no start, startcheck, reopen, snowing, stopped);
    // the header is "Check night open" and carries no "Snowing" / "Snow stopped".
    await openStorm(page, checkWorld(), { token: 'tok-matt' });
    await expect(page.locator('#stormhead')).toHaveText('Check night open');
    expect(await kinds(page)).toEqual(['end', 'tostorm', 'night_on']);
    await expect(ctl(page, 'end')).toBeVisible();
    await expect(ctl(page, 'end')).toHaveText('Close check night');
    await expect(ctl(page, 'tostorm')).toBeVisible();
    await expect(ctl(page, 'tostorm')).toHaveText('Make it a storm');
    await expect(ctl(page, 'night_on')).toBeVisible();
    await expect(ctl(page, 'snowing')).not.toBeVisible();
    await expect(ctl(page, 'stopped')).not.toBeVisible();
    await expect(page.locator('#stormctl')).not.toContainText('Snowing');
    await expect(page.locator('#stormhead')).not.toContainText('Snow');
    // Close check night asks first, in its own words, with today's close words.
    await ctl(page, 'end').click();
    await expect(page.locator('#dlgIn h2')).toHaveText('Close the check night?');
    await expect(page.locator('#dlgIn')).toContainText('The crew can no longer mark walks until it is reopened.');
    await expect(page.locator('#sc_yes')).toBeVisible();
  });

  test('Make it a storm asks first, then the header reads Storm open and the Snowing switch is back', async ({ page }) => {
    // On paper: Cancel sends nothing. Yes sends exactly { kind:'to_storm' } (no check key). After it the storm is a storm:
    // header "Storm open · Snow stopped" (no snowing row), set = end, snowing, stopped, night_on; no tostorm any more.
    const w = checkWorld();
    const calls = await openStorm(page, w, { token: 'tok-matt' });
    await ctl(page, 'tostorm').click();
    await expect(page.locator('#dlg')).toBeVisible();
    await expect(page.locator('#dlgIn h2')).toHaveText('Make this check night a storm?');
    await expect(page.locator('#dlgIn')).toContainText('Are you sure?');
    await expect(page.locator('#dlgIn')).toContainText("Every walk goes back to not done for the storm. It can't go back to a check night.");
    await expect(page.locator('#sc_yes')).toHaveText('Yes, make it a storm');
    await page.click('#dlgClose');
    expect(stormCalls(calls)).toHaveLength(0);
    await ctl(page, 'tostorm').click();
    await page.click('#sc_yes');
    await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
    expect(stormCalls(calls)).toHaveLength(1);
    expect(stormCalls(calls)[0].body.kind).toBe('to_storm');
    expect(stormCalls(calls)[0].body).not.toHaveProperty('check');
    expect(await kinds(page)).toEqual(['end', 'snowing', 'stopped', 'night_on']);
    await expect(ctl(page, 'snowing')).toBeVisible();
    await expect(ctl(page, 'stopped')).toBeVisible();
    await expect(ctl(page, 'tostorm')).toHaveCount(0);
    await expect(ctl(page, 'end')).toHaveText('Close storm (cleanup done)');
  });

  test('the crew header says Check night open, and in Spanish Noche de revisión abierta, with no controls', async ({ page }) => {
    // On paper: a crew phone at 320 px reads the header whole and sees no storm control at all (none in the page, not a hidden one).
    await page.setViewportSize({ width: 320, height: 700 });
    await openStorm(page, checkWorld());
    await expect(page.locator('#stormhead')).toBeVisible();
    await expect(page.locator('#stormhead')).toHaveText('Check night open');
    await expect(page.locator('[data-storm]')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.evaluate(() => localStorage.setItem('snow-lang', 'es'));
    await page.reload();
    await page.click('nav [data-tab="storm"]');
    await expect(page.locator('#stormhead')).toHaveText('Noche de revisión abierta');
    await expect(page.locator('#stormhead')).toBeVisible();
  });

  test('Arrived and Left work on a check night', async ({ page }) => {
    // On paper: a crew member on S1's route taps Arrived (one siteMark, kind arrived) then Left (kind left); two rows reach the
    // fake's log, states arrived then left, and the header stays "Check night open" (Arrived / Left are not walk taps).
    const w = timesWorld(); w.storms = [{ ...START_ROW, check: true }]; w.clock = tAt('03:02:11');
    const calls = await openStorm(page, w);
    await expect(page.locator('[data-arrived="S1"]')).toBeVisible();
    await page.locator('[data-arrived="S1"]').click();
    await expect(page.locator('[data-left="S1"]')).toBeVisible();
    await page.locator('[data-left="S1"]').click();
    await expect(page.locator('[data-left="S1"]')).not.toBeVisible();
    const marks = calls.filter((c) => c.body.action === 'siteMark').map((c) => [c.body.kind, c.body.site_id]);
    expect(marks).toEqual([['arrived', 'S1'], ['left', 'S1']]);
    expect(w.log.map((r) => [r.site_id, r.state])).toEqual([['S1', 'arrived'], ['S1', 'left']]);
    await expect(page.locator('#stormhead')).toHaveText('Check night open');
  });

  test('after Make it a storm a site nobody touched says "Storm · became a storm", with no Undo; a later Clean again is pass 3 (final review I3)', async ({ page }) => {
    // On paper: the night became a storm at 6:30 AM (the 'stormed' Log row, site '*', by Matthew); S1 (Jordan's route) was not touched.
    // passInfo at S1: one standing break (the stormed row) -> n = 2, again = that row. A stormed row is no Clean again: the line reads
    // like the PDF heading, "Storm · became a storm 6:30 AM by Matthew", and carries no Undo (it cannot be undone).
    const w = checkWorld();
    w.storms = [{ ...START_ROW, check: true }, { id: 'ST-2', seq: 2, kind: 'to_storm', storm_id: 'ST-1', at: '2026-10-03T06:30:00.000-08:00', by_name: 'Matthew', log_seq: 1, visit_seq: 0 }];
    w.log = [logRow(1, '*', '*', 'stormed', 'Matthew')];
    await openStorm(page, w);
    const line = page.locator('[data-passline="S1"]');
    await expect(line).toBeVisible();
    await expect(line).toContainText('Storm · became a storm 6:30 AM by Matthew');
    await expect(line).not.toContainText('Clean again');
    await expect(line).not.toContainText('Pass 2');
    await expect(line.locator('[data-undo]')).toHaveCount(0);
    // A real Clean again at 6:40 AM after the switch is the site's third pass: pass 1 the check part, 2 the storm, 3 the again.
    w.log.push(logRow(2, 'S1', '*', 'again', 'Alex Test', { at: '2026-10-03T06:40:00.000-08:00' }));
    await pollNow(page);
    await expect(line).toContainText('Pass 3 · Clean again 6:40 AM by Alex Test');
    // In Spanish the stormed line reads whole (draft words, crew read owed), name and time kept.
    w.log.pop();
    await page.evaluate(() => localStorage.setItem('snow-lang', 'es'));
    await page.reload();
    await page.click('nav [data-tab="storm"]');
    await expect(page.locator('[data-passline="S1"]')).toContainText('Tormenta · se volvió tormenta 6:30 AM por Matthew');
  });

  test('Make it a storm reads the Log at once: the walk states reset without waiting for the 20 s poll (final review M4)', async ({ page }) => {
    // On paper: check night, S1 Main entry cleared and Heated walk checked (two real taps, seq 1-2). Matt taps Make it a storm; the
    // server writes the 'stormed' row (seq 3) and the Storms row. The reply carries only the Storms row, so the Log row must be
    // fetched by the phone's own poll right after: within 3 s (the regular poll is 20 s) the phone holds the stormed row.
    const w = checkWorld();
    w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test'), logRow(2, 'S1', 'Z2', 'checked', 'Alex Test')];
    const calls = await openStorm(page, w, { token: 'tok-matt' });
    expect((await phoneState(page)).log.some((r) => r.state === 'stormed')).toBe(false);
    await ctl(page, 'tostorm').click();
    await page.click('#sc_yes');
    await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
    await expect.poll(async () => (await phoneState(page)).log.some((r) => r.state === 'stormed'), { timeout: 3000 }).toBe(true);
    // Two getShiftLog reads: the tab's first, and the one right after the switch.
    expect(shiftCalls(calls).length).toBeGreaterThanOrEqual(2);
  });
});

// ---------- Print language (Spanish everywhere, Matt 11/25/26) ----------
// "He asked me to print out the route sheets, and it had no option to print it in Spanish." The print screen gets its own
// English | Español buttons: they redraw the PAGES only; the bar and the app around them stay in the phone's language.
// rlWorld (above) by hand: N2 (Alex Test lead; PAC with "Main entry" + "Heated walk"), N10 (no crew; "Lead Yard", a site
// name holding the row word "Lead", so a name that slipped out of data-no-es would read "Líder Yard").
test('print language: an EN phone prints the route lists in Spanish with one tap; the bar stays English; the data stays as typed', async ({ page }) => {
  await stubPrint(page);
  await page.addInitScript(() => { const real = window.print; window.print = () => { window.__textAtPrint = document.getElementById('printsheets').innerText; real(); }; });
  // Route list polish (final review M3, 11/26/26): after the Español tap the names and typed lines are asked for; a refused
  // line would turn the button into Print anyway. The fake answers each line unchanged, so nothing prints English and the bar
  // reads Print: this test is about the labels.
  const w = rlWorld();
  w.translate = (b) => ({ done: Object.fromEntries(b.texts.map((t) => [t, t])), later: [], refused: [] });
  await openStorm(page, w, { token: 'tok-matt' });
  await page.click('#printRouteLists');
  await expect(page.locator('#printbar [data-printlang="en"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#printbar [data-printlang="es"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#printsheets')).toContainText('Date:');
  await page.click('#printbar [data-printlang="es"]');
  await expect(page.locator('#printbar [data-printlang="es"]')).toHaveAttribute('aria-pressed', 'true');
  const view = page.locator('#printsheets');
  await expect(view).toContainText('Fecha:');
  await expect(view).toContainText('Cuadrilla:');
  await expect(view).toContainText('Líder: Alex Test');
  await expect(view).not.toContainText('Date:');
  await expect(view).toContainText('Lead Yard');            // a name: as typed
  await expect(view).toContainText('Heated walk');
  // The bar and the app stay English: this phone is English.
  await expect(page.locator('#printbar')).toContainText('Back');
  await expect(page.locator('#printbar')).toContainText('2 route lists');
  await expect(page.locator('#printNow')).toHaveText('Print');
  // Print prints what is shown.
  await page.click('#printNow');
  expect(await page.evaluate(() => window.__textAtPrint)).toContain('Fecha:');
  // And back to English.
  await page.click('#printbar [data-printlang="en"]');
  await expect(view).toContainText('Date:');
  await expect(view).not.toContainText('Fecha:');
  await expect(view).toContainText('Lead Yard');
});

test('print language: on an ES phone the route lists open in Spanish; English puts them back and STAYS English after a later change', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await stubPrint(page);
  await openStorm(page, rlWorld(), { token: 'tok-matt' });
  await page.click('#printRouteLists');
  await expect(page.locator('#printbar [data-printlang="es"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#printsheets')).toContainText('Fecha:');
  await expect(page.locator('#printbar')).toContainText('Atrás');           // the bar follows the phone
  await page.click('#printbar [data-printlang="en"]');
  await expect(page.locator('#printsheets')).toContainText('Date:');
  await expect(page.locator('#printbar')).toContainText('Atrás');           // still the phone's language
  // A later change inside the English pages: a new node and an edited text node. The phone's observer is on (ES) and must
  // leave them English (Review Focus 1).
  await page.evaluate(() => {
    const p = document.createElement('p'); p.id = 'latePrint'; p.textContent = 'Sign in';
    const pg = document.querySelector('#printsheets .rl-page'); pg.appendChild(p);
    const b = document.querySelector('#printsheets .rl-date b') || document.querySelector('#printsheets .rl-date');
    const t = document.createTreeWalker(b, NodeFilter.SHOW_TEXT).nextNode(); t.nodeValue = 'Date: ';
  });
  await page.waitForTimeout(150);
  await expect(page.locator('#latePrint')).toHaveText('Sign in');
  await expect(page.locator('#printsheets')).toContainText('Date:');
  await expect(page.locator('#printsheets')).not.toContainText('Fecha:');
});

// Print sheets are the night's English record (the Drive PDFs' twin). Before, a phone set to ES translated the pages a moment
// after printing, names included: a zone named "Sidewalk 2" became "Banqueta 2". stormWorld by hand: PAC's Z2 renamed
// "Sidewalk 2" and given a Problem "ice", so the billing page names it: "Sidewalk 2: Problem".
test('print language: Print sheets on an ES phone stays English, names and all; no language buttons; the bar reads Spanish', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  const w = stormWorld();
  w.zones = w.zones.map((z) => (z.id === 'Z2' ? { ...z, name: 'Sidewalk 2' } : z));
  w.log = [logRow(1, 'S1', 'Z1', 'cleared', 'Alex Test', { at: at('06:30') }), logRow(2, 'S1', 'Z2', 'problem', 'Alex Test', { note: 'ice', at: at('06:35') })];
  await stubPrint(page);
  await openStorm(page, w, { token: 'tok-matt' });
  await page.click('#printSheets');
  await expect(page.locator('#printview')).toBeVisible();
  await page.waitForTimeout(150);
  const view = page.locator('#printsheets');
  await expect(view).toContainText('Sidewalk 2: Problem');
  await expect(view).toContainText('Route N1');
  await expect(view).not.toContainText('Banqueta');
  await expect(view).not.toContainText('Problema');
  await expect(page.locator('#printbar [data-printlang]')).toHaveCount(0);
  await expect(page.locator('#printbar')).toContainText('Atrás');
});

// Ship 2 (11/25/26) gave Print crew times its English / Espanol buttons: every name in the table is data-no-es (routesheet.js
// clockSheetBody). cnWorld's night of 12/4 by hand: Alex, Bea and Cy worked it; Cy is renamed "Start" here, a made-up name equal to
// a column word, so a name that slipped out of data-no-es would read "Inicio". Spanish: the heading "Horas del equipo" + "Noche
// del 12/4", the columns Nombre / Inicio / Fin / Horas.
const cnStartWorld = () => {
  const w = cnWorld();
  w.crew = w.crew.map((c) => (c.id === 'C3' ? { ...c, name: 'Start' } : c));
  w.clockRows = w.clockRows.map((r) => (r.crew_id === 'C3' ? { ...r, name: 'Start' } : r));
  return w;
};
test('print language: Print crew times on an ES phone opens in Spanish, the names as typed; English puts it back (Ship 2)', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await cnOpen(page, cnStartWorld());
  await page.click('#printCrewTimes');
  await page.click('[data-clocknight="night-2026-12-04"]');
  await expect(page.locator('#printview')).toBeVisible();
  await expect(page.locator('#printbar [data-printlang]')).toHaveCount(2);
  await expect(page.locator('#printbar [data-printlang="es"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#printsheets h1')).toHaveText('Horas del equipoNoche del 12/4');
  await expect(page.locator('#printsheets table.times thead')).toHaveText('NombreInicioFinHoras');
  expect(await page.locator('#printsheets table.times tbody td[data-no-es]').allTextContents()).toEqual(['Alex', 'Bea', 'Start']);
  await page.click('#printbar [data-printlang="en"]');
  await expect(page.locator('#printsheets h1')).toHaveText('Crew timesNight of 12/4');
  await expect(page.locator('#printsheets table.times thead')).toHaveText('NameStartEndHours');
  expect(await page.locator('#printsheets table.times tbody td[data-no-es]').allTextContents()).toEqual(['Alex', 'Bea', 'Start']);
});

test('print language: Print crew times on an EN phone: Espanol translates the headings, every name unchanged (Ship 2)', async ({ page }) => {
  await cnOpen(page, cnStartWorld());
  await page.click('#printCrewTimes');
  await page.click('[data-clocknight="night-2026-12-04"]');
  await expect(page.locator('#printsheets h1')).toHaveText('Crew timesNight of 12/4');
  await page.click('#printbar [data-printlang="es"]');
  await expect(page.locator('#printsheets h1')).toHaveText('Horas del equipoNoche del 12/4');
  await expect(page.locator('#printsheets table.times thead')).toHaveText('NombreInicioFinHoras');
  expect(await page.locator('#printsheets table.times tbody td[data-no-es]').allTextContents()).toEqual(['Alex', 'Bea', 'Start']);
  // the bar stays English: this phone is English
  await expect(page.locator('#printNow')).toHaveText('Print');
});

// ---------- Spanish everywhere, Task 5: Matt's Board on a Spanish phone (11/25/26) ----------
// stormWorld by hand, with names that hold row words, so a name that slipped out of data-no-es shows: route R1 "Done Route"
// ("Done" is a row: Listo), site S1 "Map Site" ("Map" is a row: Mapa). The Board lists both; the people's chips are as typed.
test('Spanish: the Board reads Spanish; route, site and people names stay as typed', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  const w = stormWorld();
  w.routes = w.routes.map((r) => (r.id === 'R1' ? { ...r, name: 'Done Route' } : r));
  w.sites = w.sites.map((s) => (s.id === 'S1' ? { ...s, name: 'Map Site' } : s));
  await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: STORM_CLOCK });
  // (bottom tabs, live 11/25/26: the admins' bar ends with Crew, which opens the Board; the switch on top names Tablero / Personal / Registro)
  await expect(page.locator('#tabs [data-tab="board"]')).toContainText('Cuadrilla');
  await toScreen(page, 'board');
  await expect(page.locator('#crewsw [data-tab="board"]')).toHaveText('Tablero');
  await expect(page.locator('#post')).toHaveText('Publicar');
  await expect(page.locator('#callout')).toHaveText('Llamado');
  await expect(page.locator('#truckchange')).toHaveText('Cambiar');
  const r1 = page.locator('.board-route[data-route="R1"]');
  await expect(r1.locator('.route-badge')).toHaveText('Done Route');
  await expect(r1.locator('.sites')).toHaveText('Map Site');
  await expect(r1.locator('[data-addpeople]')).toHaveText('Agregar personas…');
  await expect(page.locator('main')).toContainText('Sin asignar');
  // every chip's name is the person's, as typed
  const names = await page.locator('.chip').allInnerTexts();
  for (const n of names) expect(n).not.toMatch(/Líder Test|Listo|Mapa/);
  await expect(page.locator('main')).not.toContainText('Listo Route');
  await expect(page.locator('main')).not.toContainText('Mapa Site');
});

// ---------- Spanish everywhere, Task 6: Matt's Roster and a worker's card on a Spanish phone (11/25/26) ----------
// stormWorld by hand: C01 renamed "Map Done" ("Map", "Done" are rows) with typed traits "Done fast", and C03 (Jordan Demo)
// renamed "Hi Back" ("Hi", "Back" are rows), C01 riding with C03. The card's labels read Spanish; every name and typed word as typed.
test('Spanish: the Roster and a worker card read Spanish; names, traits and clearances stay as typed', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  const w = stormWorld();
  w.crew = w.crew.map((c) => (c.id === 'C01' ? { ...c, name: 'Map Done', traits: 'Done fast', rides_with: 'C03' } : c.id === 'C03' ? { ...c, name: 'Hi Back' } : c));
  await open(page, { token: 'tok-matt', snow: fakeSnow(w), clockAt: STORM_CLOCK });
  await toScreen(page, 'roster');
  await expect(page.locator('#crewsw [data-tab="roster"]')).toContainText('Personal');
  await expect(page.locator('#addWorker')).toHaveText('Agregar trabajador');
  await expect(page.locator('#roster_q')).toHaveAttribute('placeholder', 'Buscar en la cuadrilla');
  await expect(page.locator('main')).toContainText('Map Done');
  await expect(page.locator('main')).toContainText('Hi Back');
  await page.click('[data-open="C01"]');
  const card = page.locator('#dlgIn');
  await expect(card.locator('h2')).toHaveText('Map Done');
  await expect(card).toContainText('Viaja con');
  await expect(card).toContainText('Hi Back');
  await expect(card).toContainText('Done fast');
  await expect(card).toContainText('Cualidades');
  await expect(card.locator('#w_edit')).toHaveText('Editar');
  await expect(card).not.toContainText('Hola');
  await expect(card).not.toContainText('Listo');
});

// ---------- Spanish everywhere, Task 7: Matt's route editor on a Spanish phone (11/25/26) ----------
// stormWorld by hand: R1 renamed "Done Route" and its site S1 renamed "Map Site" (row words: Listo, Mapa). The editor's words read
// Spanish; the route's name in the heading and the site's name in its list are as typed.
test('Spanish: the route editor reads Spanish; the route and site names stay as typed', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  const w = stormWorld();
  w.routes = w.routes.map((r) => (r.id === 'R1' ? { ...r, name: 'Done Route' } : r));
  w.sites = w.sites.map((s) => (s.id === 'S1' ? { ...s, name: 'Map Site' } : s));
  await routeEditorOf(page, w, { pick: false });
  const dlg = page.locator('#dlgIn');
  await expect(dlg.locator('h2')).toHaveText('Editar Done Route');
  await expect(dlg.locator('#r_pick')).toHaveText('Agregar sitios…');
  await expect(dlg.locator('ol.sitelist')).toContainText('Map Site');
  await expect(dlg.locator('ol.sitelist')).not.toContainText('Mapa');
  await expect(dlg.locator('[data-up="0"]')).toHaveAttribute('aria-label', 'Subir');
});

// ---------- Spanish everywhere, Task 8: Matt's map editor on a Spanish phone (11/25/26) ----------
test('Spanish: the map editor reads Spanish (its bar, the floating buttons, the zone form)', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
  await adminMap(page, mapWorld());
  await expect(page.locator('#mapedit')).toHaveText('Editar mapa');
  await page.click('#mapedit');
  await expect(page.locator('#ed_new')).toHaveText('Zona nueva');
  await expect(page.locator('#ed_view')).toHaveText('Guardar vista');
  await expect(page.locator('#ed_rotl')).toHaveAttribute('aria-label', 'Girar el mapa a la izquierda');
  await page.click('#ed_new');
  await expect(page.locator('#zoneform h2')).toHaveText('Zona nueva');
  await expect(page.locator('#zoneform [data-ztype="hand"]')).toHaveText('A mano');
  await expect(page.locator('#zoneform [data-ztype="heated"]')).toHaveText('Con calefacción');
  await expect(page.locator('#z_save')).toHaveText('Guardar zona');
  await expect(page.locator('#z_name')).toHaveAttribute('placeholder', 'Entrada principal');
});

// ---------- Spanish screens (Spanish everywhere, Task 9, 11/25/26): what the code actually put on the page ----------
// The coverage test (test/es-coverage.test.js) reads the code; this reads the screen. Each screen opens on a phone set to ES
// and every visible text node and translated attribute OUTSIDE data-no-es is read: a word of 3+ letters that is not Spanish
// fails. "Spanish" = a word of a row's Spanish or of a rule's replacement text, minus any word an English row key also uses
// (so a rule that mentions 'Night' to match it does not make 'Night' Spanish). Proper nouns and the app's kept words are
// ALLOW_EN. A name or a person's words that slipped out of data-no-es shows up here as English (the fixture's people are
// "Alex Test", "Sam Sample", "Jordan Demo"), and so does any line the scanner could not see.
const ALLOW_EN = ['Shovel', 'Command', 'Titan', 'Inventory', 'Bobcat', 'Snowrator', 'Sweepster', 'BuilderTrend', 'ANTHC', 'MOA', 'JBER',
  'PIN', 'Esri', 'Google', 'Maxar', 'Earthstar', 'Geographics', 'HERE', 'Garmin', 'Matt', 'MapLibre', 'OpenStreetMap', 'English', 'Español',
  'Daily', 'Log', 'Time', 'Out', 'Bootprint', 'IceMelt', 'Blower', 'Anchorage', 'Municipality', 'bobcat', 'snowrator', 'sweepster',
  // "min" reads the same in Spanish (Equipo (min)); the end-of-night sheet's 'Equipment (min)' row made it an English key word too
  'min'];
// The fixture's people (test/fixture.js): inside an ATTRIBUTE a name cannot be marked (a chip's "Call <name>"), so there only.
const PEOPLE_WORDS = ['Alex', 'Test', 'Sam', 'Sample', 'Jordan', 'Demo', 'Matthew', 'Pending', 'Pat'];
async function englishLeft(page, sel = 'body') {
  return page.evaluate(({ sel, allow, people }) => {
    const W = /[A-Za-zÁÉÍÓÚÑÜáéíóúñü]{3,}/g;
    const words = (s) => String(s).match(W) || [];
    const english = new Set(), spanish = new Set();
    Object.keys(SnowEs.ES).forEach((k) => words(k).forEach((w) => english.add(w)));
    Object.values(SnowEs.ES).forEach((v) => words(v).forEach((w) => spanish.add(w)));
    SnowEs.ES_RULES.forEach((r) => {
      const src = String(r[1]);
      (typeof r[1] === 'function' ? (src.match(/'[^']*'/g) || []) : [src]).forEach((lit) => words(lit).forEach((w) => spanish.add(w)));
    });
    english.forEach((w) => spanish.delete(w));
    const keep = new Set(allow), out = new Set();
    // a text box holds what a person typed (the engine never touches a textarea either)
    const held = (el) => !el || !!el.closest('[data-no-es], script, style, textarea, [hidden]');
    const shown = (el) => { const st = getComputedStyle(el); return st.display !== 'none' && st.visibility !== 'hidden' && el.getClientRects().length > 0; };
    // English two-letter words no Spanish line holds (a heading's "· by" once slipped past the 3-letter rule: final review I1)
    const EN2 = new Set(['by', 'of', 'on', 'at', 'to', 'in', 'is', 'or', 'if', 'it', 'an', 'as', 'up', 'be', 'do', 'go', 'so', 'us', 'we']);
    const check = (text, where) => {
      words(text).forEach((w) => { if (!spanish.has(w) && !keep.has(w)) out.add(w + ' @ ' + where); });
      // whole words with accents (\b is ASCII only: it found "as" inside "así")
      (String(text).match(/[A-Za-zÁÉÍÓÚÑÜáéíóúñü]+/g) || []).forEach((w) => { if (w.length === 2 && EN2.has(w)) out.add(w + ' @ ' + where); });
    };
    const root = document.querySelector(sel);
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = tw.nextNode())) {
      const p = n.parentElement;
      if (held(p) || !shown(p)) continue;
      check(n.nodeValue, p.id || p.className || p.tagName);
    }
    root.querySelectorAll('[placeholder],[aria-label],[title],[alt]').forEach((el) => {
      if (held(el)) return;
      ['placeholder', 'aria-label', 'title', 'alt'].forEach((a) => { const v = el.getAttribute(a); if (v) check(v.split(/\s+/).filter((w) => people.indexOf(w) === -1).join(' '), el.id || el.tagName + '[' + a + ']'); });
    });
    return [...out].sort();
  }, { sel, allow: ALLOW_EN, people: PEOPLE_WORDS });
}
const esOn = (page) => page.addInitScript(() => localStorage.setItem('snow-lang', 'es'));
// stormWorld with names that hold row words (Review Focus 2): route R1 "Done Route", site S1 "Map Site", zone Z1 "Sidewalk 2".
// Ship 2 (11/26/26, final review): zone names are typed words now. On a Spanish phone lib/estyped.js asks the server for their
// Spanish, and a real server would answer "Banqueta 2" for "Sidewalk 2". This file's fake refuses every translate line, so these
// screens still show the name as typed: what they hold is that the app's OWN Spanish pass (es.js rows) never touches a name.
const esWorld = () => {
  const w = stormWorld();
  w.routes = w.routes.map((r) => (r.id === 'R1' ? { ...r, name: 'Done Route' } : r));
  w.sites = w.sites.map((s) => (s.id === 'S1' ? { ...s, name: 'Map Site' } : s));
  w.zones = w.zones.map((z) => (z.id === 'Z1' ? { ...z, name: 'Sidewalk 2' } : z));
  return w;
};

test('Spanish screens: the sign-in screen has no English left', async ({ page }) => {
  await esOn(page);
  await open(page, { snow: fakeSnow(world()) });
  await expect(page.locator('main')).toContainText('Iniciar sesión');
  expect(await englishLeft(page)).toEqual([]);
});

test('Spanish screens: a crew member\'s Tonight and Storm tab have no English left; the names are as typed', async ({ page }) => {
  await esOn(page);
  // (a crew phone's route and site names come from the Post, the fixture's own: N1, PAC; Matt's tests below carry the renamed ones)
  await openStorm(page, esWorld());
  await expect(page.locator('main')).toContainText('Sidewalk 2');
  expect(await englishLeft(page)).toEqual([]);
  await page.click('nav [data-tab="tonight"]');
  expect(await englishLeft(page)).toEqual([]);
});

test('Spanish screens: a lead\'s Storm tab and site card have no English left', async ({ page }) => {
  await esOn(page);
  await openStorm(page, esWorld(), { token: 'tok-alex' });
  expect(await englishLeft(page)).toEqual([]);
  await openCard(page, 'S1');
  expect(await englishLeft(page, '#dlg')).toEqual([]);
});

test('Spanish screens: Matt\'s live view, an opened route and the storm controls have no English left', async ({ page }) => {
  await esOn(page);
  await openStorm(page, esWorld(), { token: 'tok-matt' });
  await expect(page.locator('main')).toContainText('Done Route');
  expect(await englishLeft(page)).toEqual([]);
  await openRoute(page, 'R1');
  expect(await englishLeft(page)).toEqual([]);
});

test('Spanish screens: the Board, Add people… and the Clear confirm have no English left', async ({ page }) => {
  await esOn(page);
  await open(page, { token: 'tok-matt', snow: fakeSnow(esWorld()), clockAt: STORM_CLOCK });
  await page.click('nav [data-tab="board"]');
  await expect(page.locator('main')).toContainText('Done Route');
  expect(await englishLeft(page)).toEqual([]);
  await page.click('[data-addpeople="R1"]');
  expect(await englishLeft(page, '#dlg')).toEqual([]);
});

test('Spanish screens: the Roster, a worker card and the worker editor have no English left', async ({ page }) => {
  await esOn(page);
  await open(page, { token: 'tok-matt', snow: fakeSnow(esWorld()), clockAt: STORM_CLOCK });
  await toScreen(page, 'roster');
  expect(await englishLeft(page)).toEqual([]);
  await page.click('[data-open="C01"]');
  expect(await englishLeft(page, '#dlg')).toEqual([]);
  await page.click('#w_edit');
  expect(await englishLeft(page, '#dlg')).toEqual([]);
});

test('Spanish screens: Sites, the site editor, Routes, the route editor and Add sites… have no English left', async ({ page }) => {
  await esOn(page);
  await open(page, { token: 'tok-matt', snow: fakeSnow(esWorld()), clockAt: STORM_CLOCK });
  await page.click('nav [data-tab="sites"]');
  await expect(page.locator('main')).toContainText('Map Site');
  expect(await englishLeft(page)).toEqual([]);
  await page.click('[data-edit="site:S1"]');
  expect(await englishLeft(page, '#dlg')).toEqual([]);
  await page.click('#dlgClose');
  await backSettled(page);
  await page.click('nav [data-tab="routes"]');
  expect(await englishLeft(page)).toEqual([]);
  await page.click('[data-edit="route:R1"]');
  expect(await englishLeft(page, '#dlg')).toEqual([]);
  await page.click('#r_pick');
  expect(await englishLeft(page, '#dlg')).toEqual([]);
});

test('Spanish screens: a site map and Matt\'s map editor have no English left', async ({ page }) => {
  await esOn(page);
  await adminMap(page, mapWorld());
  expect(await englishLeft(page)).toEqual([]);
  await page.click('#mapedit');
  await page.click('#ed_new');
  expect(await englishLeft(page)).toEqual([]);
});

test('Spanish screens: Print route lists in Spanish has no English left on its pages', async ({ page }) => {
  await esOn(page);
  await stubPrint(page);
  await openStorm(page, rlWorld(), { token: 'tok-matt' });
  await page.click('#printRouteLists');
  expect(await englishLeft(page, '#printview')).toEqual([]);
});

// Final review I1 / I2 (11/25/26): the screens the first set did not open, each with a site renamed "Map Site" ("Map" is a row) and
// typed words that hold row words, on a phone set to ES. Every name and typed word as typed; every other word Spanish.
test('Spanish screens: the handoff card has no English left; site and people names as typed', async ({ page }) => {
  await esOn(page);
  const w = handoffWorld();
  w.sites = w.sites.map((s) => (s.id === 'S1' ? { ...s, name: 'Map Site' } : s));
  w.storms = [START_ROW, { ...HANDOFF_ROW, at: at('07:10'), by_name: 'Alex Test' }];
  await openStorm(page, w, { token: 'tok-matt', clockAt: HO_DAY });
  await expect(card(page)).toBeVisible();
  expect(await englishLeft(page, '#handoff')).toEqual([]);
  await expect(card(page)).not.toContainText('Mapa Site');
});

test('Spanish screens: the Callouts box and the Clean again confirm have no English left', async ({ page }) => {
  await esOn(page);
  await nws(page, { grid: GRID_30MM });
  const w = calloutWorld(1);
  w.sites = w.sites.map((s) => (s.id === 'S1' ? { ...s, name: 'Map Site' } : s));
  await openStorm(page, w, { token: 'tok-matt' });
  const box = page.locator('#callouts');
  await expect(box.locator('[data-callout="S1"]')).toContainText('Map Site');
  expect(await englishLeft(page, '#callouts')).toEqual([]);
  await box.locator('[data-again="S1"]').click();
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#dlg h2')).toHaveText('¿Limpiar Map Site de nuevo?');
  expect(await englishLeft(page, '#dlg')).toEqual([]);
});

test('Spanish screens: the live view\'s site totals have no English left; names and typed materials as typed', async ({ page }) => {
  await esOn(page);
  const w = esWorld();
  await openStorm(page, w, { token: 'tok-matt' });
  w.visits = [visitRow(1, 'S1', 'C03', 'Jordan Demo', { depth_in: 3.5, materials_used: 'Done salt', equipment: { blower: 30, snowrator: '', bobcat: '', sweepster: '' } }),
    visitRow(2, 'S1', 'C01', 'Alex Test', { depth_in: 2, materials_used: 'sand', equipment: { blower: 15, snowrator: '', bobcat: 45, sweepster: '' } })];
  await pollNow(page);
  const totals = page.locator('[data-livesite="S1"] .live-totals');
  await expect(totals).toContainText('Done salt');
  await expect(totals).toContainText('Jordan Demo 3.5 pulg');
  expect(await englishLeft(page, '[data-livesite="S1"]')).toEqual([]);
});

// ---------- Spanish everywhere, Ship 2, Task 15: the words people type, marked on the real screens (11/26/26) ----------
// lib/estyped.js shows the Spanish of every data-typed element (also data-no-es). The fake's translate refuses every line unless
// a test answers it (fakeSnow: state.translate), so a screen shows its typed lines as typed.

test('typed words: the Storm tab marks the zone names and the crew Problem note; never a site or route name', async ({ page }) => {
  // stormWorld by hand: R1 "N1" = S1 "PAC": Z1 "Main entry" (sidewalk), Z2 "Heated walk" (heated), Z3 "Ski trail" (no_touch: never
  // a walk). The Log holds a Problem on Z1 with the note "Ice by the door". Matt opens R1. A site's walks are drawn by name
  // (CrewShiftLog.walksFor sorts byName: "Heated walk" < "Main entry"), so in page order: Heated walk's name, Main entry's name,
  // then Main entry's last line's note (a crew note: data-typed="crew"). Every mark is data-no-es.
  const w = stormWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'problem', 'Jordan Demo', { note: 'Ice by the door' })];
  await openStorm(page, w, { token: 'tok-matt' });
  await openRoute(page, 'R1');
  const card = page.locator('[data-shiftsite="S1"]');
  await expect(card).toContainText('Ice by the door');
  const marks = await card.locator('[data-typed]').evaluateAll((els) => els.map((e) => [e.textContent, e.getAttribute('data-typed'), e.hasAttribute('data-no-es')]));
  expect(marks).toEqual([['Heated walk', '', true], ['Main entry', '', true], ['Ice by the door', 'crew', true]]);
  const all = await page.locator('main [data-typed]').allTextContents();
  for (const name of ['PAC', 'N1', 'Jordan Demo']) expect(all).not.toContain(name);
});

test('typed words: "Whole site" is the app\'s own words: never marked, and Spanish on a Spanish phone', async ({ page }) => {
  // stormWorld's S2 (on R2) has no zones drawn: its one walk is the Storm tab's "Whole site" (es.js: Todo el sitio).
  await esOn(page);
  await openStorm(page, stormWorld(), { token: 'tok-matt' });
  await openRoute(page, 'R2');
  const card = page.locator('[data-shiftsite="S2"]');
  await expect(card.locator('.walk-name')).toHaveText('Todo el sitio');
  await expect(card.locator('[data-typed]')).toHaveCount(0);
});

test('typed words: a Spanish phone shows the Spanish it holds for a zone name on the Storm tab, and asks for the rest', async ({ page }) => {
  // This phone holds "Main entry" -> "Entrada principal"; "Heated walk" is not held: it is asked for (and the fake refuses it, so
  // it stays as typed). "Main entry" is asked too, once this session (final review C1: the tab's word reaches a phone that holds
  // the line); the fake refuses it, and a refused held line keeps its Spanish (the fix pass's ruling). Nothing else typed is on
  // the card. Walks are drawn by their typed name (walksFor byName): Heated walk, then Main entry, whatever either shows.
  await esOn(page);
  await page.addInitScript(() => localStorage.setItem('snow-es-typed', JSON.stringify({ es: { 'Main entry': 'Entrada principal' }, en: {} })));
  const w = stormWorld();
  await openStorm(page, w, { token: 'tok-matt' });
  await openRoute(page, 'R1');
  const names = page.locator('[data-shiftsite="S1"] .walk-name [data-typed]');
  await expect(names).toHaveText(['Heated walk', 'Entrada principal']);
  await page.clock.runFor(600);
  await expect.poll(() => [].concat(...(w.translateAsks || []).map((b) => b.texts))).toEqual(expect.arrayContaining(['Heated walk', 'Main entry']));
  await expect.poll(() => page.evaluate(() => window.SnowEsTyped.pending())).toEqual({ queued: 0, inflight: 0 });
  const asked = [].concat(...w.translateAsks.map((b) => b.texts));
  expect(asked.filter((t) => t === 'Main entry')).toHaveLength(1);
  expect(w.translateAsks.every((b) => b.lang === 'es')).toBe(true);
  await expect(names).toHaveText(['Heated walk', 'Entrada principal']);
});

test('typed words: a zone name holding " / " (Matt\'s two languages) is never asked for', async ({ page }) => {
  await esOn(page);
  const w = stormWorld();
  w.zones = w.zones.map((z) => (z.id === 'Z1' ? { ...z, name: 'Door / Puerta 5' } : z));
  await openStorm(page, w, { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await expect(page.locator('[data-shiftsite="S1"]')).toContainText('Door / Puerta 5');
  await page.clock.runFor(600);
  await expect.poll(() => (w.translateAsks || []).length).toBeGreaterThan(0);   // Heated walk is asked for
  const asked = [].concat(...w.translateAsks.map((b) => b.texts));
  expect(asked).toContain('Heated walk');
  expect(asked).not.toContain('Door / Puerta 5');
});

test('typed words: an English phone asks for a crew Problem note in English, never for a zone name', async ({ page }) => {
  const w = stormWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'problem', 'Jordan Demo', { note: 'Hielo en la puerta' })];
  w.translate = (b) => ({ done: Object.fromEntries(b.texts.map((t) => [t, b.lang === 'en' && t === 'Hielo en la puerta' ? 'Ice at the door' : t])), later: [], refused: [] });
  await openStorm(page, w, { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await page.clock.runFor(600);
  await expect(page.locator('[data-shiftsite="S1"] [data-typed="crew"]')).toHaveText('Ice at the door');
  const asked = w.translateAsks.map((b) => [b.lang, b.texts]);
  expect(asked).toEqual([['en', ['Hielo en la puerta']]]);
  await expect(page.locator('[data-shiftsite="S1"] .walk-name [data-typed]')).toHaveText(['Heated walk', 'Main entry']);
});

test('typed words: an EN phone prints the route lists in Espanol: the held Spanish for typed lines, English where none is held, never blank', async ({ page }) => {
  await stubPrint(page);
  // rlWorld by hand: route N2 = PAC (S1): materials "NO SALT: fresh concrete"; walks Main entry (plain: not listed) and Heated walk
  // (heated: listed). Notes "Gate code 4512" added. This phone holds Spanish for the materials and Heated walk, none for the notes.
  const w = rlWorld();
  w.sites = w.sites.map((s) => (s.id === 'S1' ? { ...s, notes: 'Gate code 4512' } : s));
  await page.addInitScript(() => localStorage.setItem('snow-es-typed', JSON.stringify({ es: { 'NO SALT: fresh concrete': 'SIN SAL: concreto nuevo', 'Heated walk': 'Banqueta con calefacción' }, en: {} })));
  await openStorm(page, w, { token: 'tok-matt' });
  await page.click('#printRouteLists');
  const view = page.locator('#printsheets');
  await expect(view).toContainText('NO SALT: fresh concrete');
  await page.click('#printbar [data-printlang="es"]');
  await expect(view).toContainText('SIN SAL: concreto nuevo');
  await expect(view).toContainText('Banqueta con calefacción');
  await expect(view).toContainText('Gate code 4512');
  await expect(view).not.toContainText('NO SALT: fresh concrete');
  await expect(view).toContainText('Lead Yard');                    // a site name: as typed
  await page.click('#printbar [data-printlang="en"]');
  await expect(view).toContainText('NO SALT: fresh concrete');
  await expect(view).toContainText('Heated walk');
  await expect(view).not.toContainText('SIN SAL');
});

// Final review M8 (11/26/26): data-typed on each remaining place, one count per screen; never a name, an address or a unit.
test('typed words: the Sites tab marks a site\'s notes, never its name', async ({ page }) => {
  // world() by hand: PAC (S1) gets the notes "Gate code 4512"; TUDOR-TRANSIT has none -> exactly one mark on the Sites tab
  const w = world();
  w.sites = w.sites.map((s) => (s.id === 'S1' ? { ...s, notes: 'Gate code 4512' } : s));
  await open(page, { token: 'tok-matt', snow: fakeSnow(w) });
  await page.click('nav [data-tab="sites"]');
  await expect(page.locator('main')).toContainText('Gate code 4512');
  const marks = await page.locator('main [data-typed]').evaluateAll((els) => els.map((e) => [e.textContent, e.hasAttribute('data-no-es')]));
  expect(marks).toEqual([['Gate code 4512', true]]);
});

test('typed words: the map page marks the materials and the notes, never the address', async ({ page }) => {
  // mapWorld by hand: PAC has materials "4-5 bags IceMelt"; notes "Gate code 4512" and an address added
  const w = mapWorld();
  w.sites = w.sites.map((s) => (s.id === 'S1' ? { ...s, notes: 'Gate code 4512', address: '3 Test Way' } : s));
  await adminMap(page, w);
  await expect(page.locator('#mapsite')).toContainText('Gate code 4512');
  const marks = await page.locator('#mapsite [data-typed]').evaluateAll((els) => els.map((e) => [e.textContent, e.hasAttribute('data-no-es')]));
  expect(marks).toEqual([['4-5 bags IceMelt', true], ['Gate code 4512', true]]);
});

test('typed words: the site card marks the Needed line\'s materials', async ({ page }) => {
  const w = stormWorld();
  w.sites = w.sites.map((s) => (s.id === 'S1' ? { ...s, materials_needed: '2-4 bags IceMelt' } : s));
  await openStorm(page, w, { token: 'tok-matt' });
  await openRoute(page, 'R1');
  await openCard(page, 'S1');
  await expect(page.locator('#vc_needed [data-typed]')).toHaveText('2-4 bags IceMelt');
  await expect(page.locator('#dlg [data-typed]')).toHaveCount(1);
});

test('typed words: the live view\'s Problems list marks the zone name and the crew note', async ({ page }) => {
  // stormWorld + a Problem on Main entry, "Ice by the door": the live view's Problems card lists it: PAC (a site name: not
  // marked) · Main entry (typed) and the note (a crew note)
  const w = stormWorld();
  w.log = [logRow(1, 'S1', 'Z1', 'problem', 'Jordan Demo', { note: 'Ice by the door' })];
  await openStorm(page, w, { token: 'tok-matt' });
  await expect(page.locator('#problems')).toContainText('Ice by the door');
  const marks = await page.locator('#problems [data-typed]').evaluateAll((els) => els.map((e) => [e.textContent, e.getAttribute('data-typed')]));
  expect(marks).toEqual([['Main entry', ''], ['Ice by the door', 'crew']]);
});

test('typed words: the handoff card marks the Problem note as a crew note, and nothing else', async ({ page }) => {
  // final review M7. handoffWorld: LEFT-RANK-2 (S3) has a Problem on Walk D, "ice at door"; at 9:30 its handoff line reads
  // "LEFT-RANK-2 · 2 of 5 walks · Problem: ice at door". Site names are data-no-es, never typed; the one typed line on the card
  // is the crew's note.
  const w = handoffWorld();
  await openStorm(page, w, { token: 'tok-matt', clockAt: HO_DAY });
  await expect(page.locator('[data-leftover="S3"]')).toContainText('Problem: ice at door');
  const marks = await page.locator('#handoff [data-typed]').evaluateAll((els) => els.map((e) => [e.textContent, e.getAttribute('data-typed'), e.hasAttribute('data-no-es')]));
  expect(marks).toEqual([['ice at door', 'crew', true]]);
});

// ---------------- dispatcher only (Matt 11/25/26, design approved 11/27/26) ----------------
// "only the dispatchers can see the start storm, start check night, reopen storm, print sheets, that whole tab", scope
// "All of it". Q1 (11/27): a lead's Storm tab is the crew's (own route first, Other routes behind a button). Q2 (11/27):
// a lead keeps Set truck (own route), Clean again (+ Undo), New snow and Copy for BT, on any site they open, as today.
// The storm panel, the live view, Problems, Callouts and Hand off now are Matt's and a Dispatcher card's (role admin).
const DISPATCH_ONLY = 'Only the dispatcher or Matt can do that.';
const WHO_LINE = 'The dispatcher starts the storm or check night.';
const WHO_LINE_ES = 'El despachador empieza la tormenta o la noche de revisión.';

test('dispatcher only: a posted lead gets the crew view: own route at once, no panel, no live view, the four site buttons', async ({ page }) => {
  // On paper: Alex leads N1 (PAC, with Jordan) and Jordan leads N2, so Alex's own route is N1 and N2 sits behind Other routes.
  const w = stormWorld();
  w.posts = [postOf({ R2: { lead: 'C03', members: [] } })];
  await openStorm(page, w, { token: 'tok-alex' });
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await expect(walkBtn(page, 'S1|Z1', 'cleared')).toBeVisible();      // no route tap first
  await expect(page.locator('[data-again="S1"]')).toBeVisible();
  await expect(page.locator('[data-bt="S1"]')).toBeVisible();
  await expect(page.locator('#otherRoutes')).toBeVisible();
  for (const sel of ['#stormctl', '[data-liveroute]', '[data-openroute]', '#problems', '#callouts', '#handOffNow', '#stormwho'])
    await expect(page.locator(sel), sel).toHaveCount(0);
  await expect(page.locator('#shiftnow')).toHaveText('Night shift');   // Matt's safety net: the line is on every phone
});

test('dispatcher only: a lead keeps Clean again, Copy for BT and New snow on an Other route\'s site; its truck is read-only', async ({ page }) => {
  // Q2 "as today": none has a route check (phone or server); Set truck stays the lead's own route only (canSetTruck).
  const w = stormWorld();
  w.posts = [postOf({ R2: { lead: 'C03', members: [] } })];
  w.sites = w.sites.map((x) => (x.id === 'S2' ? { ...x, callout_in: 1 } : x));   // TUDOR-TRANSIT gets a callout: New snow shows
  await openStorm(page, w, { token: 'tok-alex' });
  await expect(page.locator('[data-shiftsite="S2"]')).toHaveCount(0);
  await page.click('#otherRoutes');
  await expect(page.locator('[data-again="S2"]')).toBeVisible();
  await expect(page.locator('[data-bt="S2"]')).toBeVisible();
  await expect(page.locator('[data-depth="S2"]')).toBeVisible();
  await expect(page.locator('[data-truckrow="R2"]')).toHaveText('Truck: —');
  await expect(page.locator('[data-truckinput="R2"]')).toHaveCount(0);
});

const noStorm = () => { const w = stormWorld(); w.storms = []; return w; };
for (const [who, token] of [['a lead', 'tok-alex'], ['a member', 'tok-jordan']]) {
  test('dispatcher only: with no storm open, ' + who + ' reads the dispatcher line and gets no Start', async ({ page }) => {
    await openStorm(page, noStorm(), { token });
    await expect(page.locator('#stormhead')).toHaveText('No storm open');
    await expect(page.locator('#stormwho')).toHaveText(WHO_LINE);
    await expect(page.locator('[data-storm]')).toHaveCount(0);
  });
}

test('dispatcher only: with no storm open, Matt gets Start and no dispatcher line', async ({ page }) => {
  await openStorm(page, noStorm(), { token: 'tok-matt' });
  await expect(ctl(page, 'start')).toBeVisible();
  await expect(page.locator('#stormwho')).toHaveCount(0);
});

test('dispatcher only: the dispatcher line waits for the real state', async ({ page }) => {
  // Before the first answer the phone's own state reads "no storm" (S.storms is []): a line keyed on that alone would
  // say "starts the storm" under "Checking for a storm…" in the middle of a live one. It waits for the answer.
  const net = { hang: true };
  const w = stormWorld(); w.storms = [];
  await openStorm(page, w, { token: 'tok-alex', hangIf: (b) => net.hang && b.action === 'getShiftLog' });
  await expect(page.locator('#stormhead')).toHaveText('Checking for a storm…');
  await expect(page.locator('#stormwho')).toHaveCount(0);
  net.hang = false;
  // The hung reads end at the phone's 45 s timeout; the next one is answered: no storm, so the line comes.
  await expect.poll(async () => { await page.clock.runFor(20000); return page.locator('#stormhead').textContent(); }, { timeout: 90000 }).toBe('No storm open');
  await expect(page.locator('#stormwho')).toHaveText(WHO_LINE);
});

test('dispatcher only: a card marked Dispatcher gets the panel and the live view, even as a posted lead', async ({ page }) => {
  const w = stormWorld(); w.storms = [];
  w.crew = w.crew.map((c) => (c.id === 'C01' ? { ...c, dispatch: true } : c)); // Alex: posted lead of N1 and N2, and the dispatcher
  await openStorm(page, w, { token: 'tok-alex' });
  await expect(page.locator('#stormctl')).toBeVisible();
  await expect(ctl(page, 'start')).toBeVisible();
  await expect(page.locator('[data-liveroute]')).toHaveCount(2);
  await expect(page.locator('#stormwho')).toHaveCount(0);
});

test('dispatcher only: on a check night the lead reads "Check night open", with no Close, no Make it a storm and no line', async ({ page }) => {
  const w = stormWorld(); w.storms = [{ ...START_ROW, check: true }];
  await openStorm(page, w, { token: 'tok-alex' });
  await expect(page.locator('#stormhead')).toHaveText('Check night open');
  await expect(walkBtn(page, 'S1|Z1', 'cleared')).toBeVisible();
  await expect(page.locator('[data-storm]')).toHaveCount(0);
  await expect(page.locator('#stormwho')).toHaveCount(0);
});

test('dispatcher only: a lead keeps New snow on the crew view, and the phone asks the NWS for no snowfall', async ({ page }) => {
  // calloutsOn (New snow) stays the lead's; the Callouts box and its per-site snowfall fetch are the dispatcher's now.
  // calloutWorld: both sites have callout 1 and a point; Alex leads N1 and N2 on the post, so both are his own routes.
  const seen = await nws(page, { grid: GRID_30MM });
  await openStorm(page, calloutWorld(1), { token: 'tok-alex' });
  await expect(page.locator('[data-depth="S1"]')).toBeVisible();
  await expect(page.locator('[data-depth="S2"]')).toBeVisible();
  await pollNow(page);
  await page.waitForTimeout(500);
  await expect(page.locator('#callouts')).toHaveCount(0);
  expect(gridHits(seen)).toBe(0);
});

test('dispatcher only: a refused storm control re-reads the sign-in, and the panel goes', async ({ page }) => {
  // Jordan signs in marked Dispatcher; Matt takes the mark back while his phone still draws the panel.
  const w = stormWorld(); w.storms = [];
  w.crew = w.crew.map((c) => (c.id === 'C03' ? { ...c, dispatch: true } : c));
  const calls = await openStorm(page, w);
  await expect(ctl(page, 'start')).toBeVisible();
  const boots = () => calls.filter((c) => c.body.action === 'bootstrap').length;
  const before = boots();
  w.crew = w.crew.map((c) => (c.id === 'C03' ? { ...c, dispatch: false } : c));
  await ctl(page, 'start').click();
  await page.click('#sc_yes');
  await expect(page.locator('#toast')).toHaveText('Not saved: ' + DISPATCH_ONLY);
  await expect.poll(boots).toBe(before + 1);
  await expect(page.locator('#stormctl')).toHaveCount(0);
  await expect(page.locator('#stormwho')).toHaveText(WHO_LINE);
  expect(w.storms).toEqual([]); // nothing written
});

for (const [who, token] of [['a crew member', 'tok-jordan'], ['a lead', 'tok-alex']]) {
  test('dispatcher only: Spanish: the Storm tab of ' + who + ' with no storm reads the dispatcher line in Spanish, no English left', async ({ page }) => {
    await esOn(page);
    const w = esWorld(); w.storms = [];
    await openStorm(page, w, { token });
    await expect(page.locator('#stormwho')).toHaveText(WHO_LINE_ES);
    expect(await englishLeft(page)).toEqual([]);
  });
}

// ---------------- the Night shift safety net (Matt 11/27/26, "Both") ----------------
// "Everyone's Storm tab shows a read-only "Night shift" / "Day shift" line, so a lead can spot a miss and call the dispatcher,
// AND an evening Start storm offers Night shift on as the next tap." Worked on paper with the shared shiftFor: before 9 AM it
// is the night that began the evening before; after 9 AM it is the day unless a same-date night_on (at or after 9 AM, not in
// the future) was logged. Alaska is -08:00 on 10/3. The fake stamps a written row with w.clock.
const EVE = (hhmm, day = '03') => '2026-10-' + day + 'T' + hhmm + ':00-08:00';           // a page clock
const EVE_AT = (hhmm, day = '03') => '2026-10-' + day + 'T' + hhmm + ':00.000-08:00';    // a row's at
const eveWorld = (storms) => {
  const w = stormWorld();
  w.posts = [{ ...POST, shift: 'night-2026-10-03' }];   // tonight's post (10/3 evening): not stale after 9 AM
  w.storms = storms;
  return w;
};
const startAt = (hhmm, extra = {}) => ({ ...START_ROW, at: EVE_AT(hhmm), ...extra });
const NIGHT_NEXT = "Started in the evening: tap Night shift on next, so tonight's taps file under the night shift.";

for (const [who, token] of [['a crew member', 'tok-jordan'], ['a lead', 'tok-alex']]) {
  test('night shift line: ' + who + ' reads Night shift at 7:30 AM (still last night by the 9 AM rule)', async ({ page }) => {
    await openStorm(page, stormWorld(), { token });
    await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
    await expect(page.locator('#shiftnow')).toHaveText('Night shift');
    await expect(page.locator('#stormctl')).toHaveCount(0);
  });
}

test('night shift line: Matt has exactly one line, in his storm panel', async ({ page }) => {
  await openStorm(page, stormWorld(), { token: 'tok-matt' });
  await expect(page.locator('#stormctl #shiftnow')).toHaveText('Night shift');
  await expect(page.locator('#shiftnow')).toHaveCount(1);
});

test('night shift line: at 2 PM with no Night shift on, a crew phone reads Day shift', async ({ page }) => {
  await openStorm(page, eveWorld([startAt('06:00')]), { clockAt: EVE('14:00') });
  await expect(page.locator('#shiftnow')).toHaveText('Day shift');
});

test('night shift line: at 8 PM after a Night shift on at 6:30 PM, a crew phone reads Night shift', async ({ page }) => {
  const w = eveWorld([startAt('06:00'), { id: 'ST-2', seq: 2, kind: 'night_on', storm_id: 'ST-1', at: EVE_AT('18:30'), by_name: 'Matthew' }]);
  await openStorm(page, w, { clockAt: EVE('20:00') });
  await expect(page.locator('#shiftnow')).toHaveText('Night shift');
});

test('night shift line: none with no storm open', async ({ page }) => {
  const w = stormWorld(); w.storms = [];
  await openStorm(page, w);
  await expect(page.locator('#stormwho')).toBeVisible();
  await expect(page.locator('#shiftnow')).toHaveCount(0);
});

test('night shift line: a check night shows it too', async ({ page }) => {
  const w = stormWorld(); w.storms = [{ ...START_ROW, check: true }];
  await openStorm(page, w);
  await expect(page.locator('#stormhead')).toHaveText('Check night open');
  await expect(page.locator('#shiftnow')).toHaveText('Night shift');
});

test('night shift line: none before the first answer', async ({ page }) => {
  // Before the first answer the phone holds no storm rows (S.storms is []), so no line can show; the `loaded` guard in draw
  // stands behind that, as the panel's does. What this pins: nothing before the answer, the right line after it.
  const net = { hang: true };
  await openStorm(page, stormWorld(), { hangIf: (b) => net.hang && b.action === 'getShiftLog' });
  await expect(page.locator('#stormhead')).toHaveText('Checking for a storm…');
  await expect(page.locator('#shiftnow')).toHaveCount(0);
  net.hang = false;
  await expect.poll(async () => { await page.clock.runFor(20000); return page.locator('#stormhead').textContent(); }, { timeout: 90000 }).toBe('Storm open · Snow stopped');
  await expect(page.locator('#shiftnow')).toHaveText('Night shift');
});

test('evening start: Matt starts a storm at 6:30 PM and Night shift on is offered next; one tap sends it and the prompt goes', async ({ page }) => {
  const w = eveWorld([]); w.clock = EVE_AT('18:30');   // the fake stamps both rows 6:30 PM (the page clock starts there)
  const calls = await openStorm(page, w, { token: 'tok-matt', clockAt: EVE('18:30') });
  await expect(page.locator('#nightnext')).toHaveCount(0);   // no storm yet: nothing to offer
  await ctl(page, 'start').click();
  await page.click('#sc_yes');
  await expect(page.locator('#stormhead')).toHaveText('Storm open · Snow stopped');
  await expect(page.locator('#nightnext')).toHaveText(NIGHT_NEXT);
  await expect(ctl(page, 'night_on')).toHaveClass(/\bprimary\b/);
  await expect(page.locator('#shiftnow')).toHaveText('Day shift');   // what the prompt is about
  await ctl(page, 'night_on').click();
  await expect(page.locator('#shiftnow')).toHaveText('Night shift');
  await expect(page.locator('#nightnext')).toHaveCount(0);
  await expect(ctl(page, 'night_on')).not.toHaveClass(/\bprimary\b/);
  expect(stormCalls(calls).map((c) => c.body.kind)).toEqual(['start', 'night_on']);   // the dispatcher's tap: nothing automatic
  expect(w.storms.map((r) => [r.kind, r.at])).toEqual([['start', EVE_AT('18:30')], ['night_on', EVE_AT('18:30')]]);
});

test('evening start: Start check night at 7 PM offers it too', async ({ page }) => {
  const w = eveWorld([]); w.clock = EVE_AT('19:00');
  await openStorm(page, w, { token: 'tok-matt', clockAt: EVE('19:00') });
  await ctl(page, 'startcheck').click();
  await page.click('#sc_yes');
  await expect(page.locator('#stormhead')).toHaveText('Check night open');
  await expect(page.locator('#nightnext')).toHaveText(NIGHT_NEXT);
  await expect(ctl(page, 'night_on')).toHaveClass(/\bprimary\b/);
});

// No prompt: a day Start (2 PM, and 5:30 PM, before the 6 PM evening), a Start already followed by tonight's Night shift on,
// a Start the evening before seen after midnight (already the night by the 9 AM rule), and a Reopen at 7 PM of a morning storm.
for (const [why, storms, clock] of [
  ['a Start at 2 PM', [startAt('14:00')], EVE('14:05')],
  ['a storm started at 7 PM yesterday, seen at 2 PM today', [{ ...START_ROW, at: EVE_AT('19:00', '02') }], EVE('14:00')],
  ['a Start at 5:30 PM, before the evening', [startAt('17:30')], EVE('17:35')],
  ['tonight\'s Night shift on already written', [startAt('18:10'), { id: 'ST-2', seq: 2, kind: 'night_on', storm_id: 'ST-1', at: EVE_AT('18:20'), by_name: 'Matthew' }], EVE('18:30')],
  ['after midnight (a Start at 11 PM, seen at 12:30 AM)', [startAt('23:00')], EVE('00:30', '04')],
  ['a Reopen at 7 PM of a storm started at 6 AM', [startAt('06:00'), { id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: EVE_AT('08:00'), by_name: 'Matthew' },
    { id: 'ST-3', seq: 3, kind: 'reopen', storm_id: 'ST-1', at: EVE_AT('19:00'), by_name: 'Matthew' }], EVE('19:05')],
]) {
  test('evening start: no prompt for ' + why, async ({ page }) => {
    await openStorm(page, eveWorld(storms), { token: 'tok-matt', clockAt: clock });
    await expect(page.locator('#stormctl')).toBeVisible();
    await expect(page.locator('#shiftnow')).toBeVisible();   // the panel drew with a storm open
    await expect(page.locator('#nightnext')).toHaveCount(0);
    await expect(ctl(page, 'night_on')).not.toHaveClass(/\bprimary\b/);
  });
}

test('night shift line and evening prompt: Spanish', async ({ page }) => {
  await esOn(page);
  await openStorm(page, eveWorld([startAt('18:10')]), { token: 'tok-matt', clockAt: EVE('18:30') });
  await expect(page.locator('#nightnext')).toHaveText('Empezó en la tarde: toca Turno de noche activado ahora, para que lo de esta noche quede en el turno de noche.');
  await expect(page.locator('#shiftnow')).toHaveText('Turno de día');
  expect(await englishLeft(page, '#stormctl')).toEqual([]);
});

test('night shift line: Spanish on a crew phone', async ({ page }) => {
  await esOn(page);
  await openStorm(page, esWorld());
  await expect(page.locator('#shiftnow')).toHaveText('Turno de noche');
  expect(await englishLeft(page)).toEqual([]);
});

// ---- the whole-branch review's gaps (11/27/26) ----
test('evening start: a storm started at 7 PM, closed and reopened, keeps the prompt (its night is still not on)', async ({ page }) => {
  const storms = [startAt('19:00'), { id: 'ST-2', seq: 2, kind: 'end', storm_id: 'ST-1', at: EVE_AT('19:10'), by_name: 'Matthew' },
    { id: 'ST-3', seq: 3, kind: 'reopen', storm_id: 'ST-1', at: EVE_AT('19:20'), by_name: 'Matthew' }];
  await openStorm(page, eveWorld(storms), { token: 'tok-matt', clockAt: EVE('19:25') });
  await expect(page.locator('#nightnext')).toHaveText(NIGHT_NEXT);
});

test('evening start: the prompt goes once Night shift on is written, even with the phone\'s clock behind the server\'s', async ({ page }) => {
  // The server stamps the Night shift on 6:32 PM while this phone reads 6:30: shiftFor still calls that row the future ("Day
  // shift"), but the row is there, so the prompt goes and the dispatcher is not asked to tap it a second time.
  const w = eveWorld([startAt('18:10')]); w.clock = EVE_AT('18:32');
  const calls = await openStorm(page, w, { token: 'tok-matt', clockAt: EVE('18:30') });
  await expect(page.locator('#nightnext')).toHaveText(NIGHT_NEXT);
  await ctl(page, 'night_on').click();
  await expect.poll(() => stormCalls(calls).length).toBe(1);
  await expect(page.locator('#nightnext')).toHaveCount(0);
});

test('dispatcher only: the posted lead undoes their own Clean again on the pass line', async ({ page }) => {
  await openStorm(page, cleanedWorld(), { token: 'tok-alex' });   // Alex leads N1 on the post: PAC is on his own route
  await page.click('[data-again="S1"]');
  await page.click('#ag_yes');
  await expect(page.locator('[data-passline="S1"]')).toContainText('Pass 2 · Clean again');
  await page.click('[data-passline="S1"] [data-undo]');
  await expect(page.locator('[data-passline="S1"]')).toHaveCount(0);
  await expect(pressed(page, 'S1|Z1')).toHaveCount(1);
});

test('dispatcher only: a lead keeps Clean again and Copy for BT on a site opened from the hand-off card', async ({ page }) => {
  // 9:30 AM, the day Post: Alex leads D1 and N2. LEFT-RANK-2 (S3) is on N1, nobody's route by day, left by night.
  await openStorm(page, handoffWorld(), { token: 'tok-alex', clockAt: HO_DAY });
  await page.click('[data-leftover="S3"]');
  await expect(page.locator('[data-shiftsite="S3"]')).toBeVisible();
  await expect(page.locator('[data-again="S3"]')).toBeVisible();
  await expect(page.locator('[data-bt="S3"]')).toBeVisible();
  await expect(page.locator('#stormctl')).toHaveCount(0);
});

test('dispatcher only: a refused Hand off now re-reads the sign-in, and the panel goes', async ({ page }) => {
  // Alex runs the night as the dispatcher; Matt takes the mark back before the 6:30 AM tap.
  const w = nightWorld();
  w.crew = w.crew.map((c) => (c.id === 'C01' ? { ...c, dispatch: true } : c));
  const calls = await openStorm(page, w, { token: 'tok-alex', clockAt: HO_NIGHT });
  await expect(page.locator('#handOffNow')).toBeVisible();
  const boots = () => calls.filter((c) => c.body.action === 'bootstrap').length;
  const before = boots();
  w.crew = w.crew.map((c) => (c.id === 'C01' ? { ...c, dispatch: false } : c));
  await page.click('#handOffNow');
  await page.click('#ho_yes');
  await expect(page.locator('#toast')).toHaveText('Not saved: ' + DISPATCH_ONLY);
  await expect.poll(boots).toBe(before + 1);
  await expect(page.locator('#stormctl')).toHaveCount(0);
  await expect(page.locator('#handOffNow')).toHaveCount(0);
  expect(w.storms.filter((r) => r.kind === 'handoff')).toHaveLength(0);   // nothing written
});
