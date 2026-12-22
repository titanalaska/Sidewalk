(function (root, factory) {
  root.SnowCrewAskUI = factory(root.CrewShiftLog, root.SnowCrewAsk, root.SnowBtNote);
})(this, function (L, A, BT) {
  'use strict';

  // Crew reminder (12/21/26), the two windows: "When did you leave <site>?" after an Arrived, and "How much did you put down here?"
  // after a Left, and the "Still needed" line on a site's card that opens either. The windows live in the app's dialog (#dlgIn).
  // Who is asked and about which site is lib/crewask.js and the shared shiftlog.js; shiftlogui.js hands in `h`, the phone's rows and the two "may a window open" answers:
  //   { shift(), storm(), rows(), visits(), walks(siteId), onRoute(siteId), mayLeave(siteId), sending(siteId), merge(tab, record), draw(), poll(),
  //     mayAsk(), canAsk() }
  // Nothing is saved unless the person tapped it: a time is worked out at the tap and kept with the request, so a Retry resends it.

  var gen = 0;      // bumped at sign-out: a reply that lands after it does nothing
  var made = 0;     // one number per window, so a late answer never closes or writes into a later one
  var win = null;   // the newest window: { token, ctx, h, siteId, row, shiftId, leftId, busy, again }
  var leaving = {}; // sites with a Left out from one of these windows
  // A window's buttons wake this long after it is drawn: it can open under a thumb already moving, and Just now or None used saves on one tap.
  var ARM_MS = 500;

  function keeper() {
    var s = null;
    try { s = window.localStorage; } catch (e) { /* blocked: nothing is remembered */ }
    return A.keep(s);
  }
  function panel(w) {
    var d = document.getElementById('dlg'), p = document.getElementById('ca_panel');
    return d && d.open && p && p.getAttribute('data-catoken') === String(w.token) ? p : null;
  }
  function siteName(ctx, siteId) {
    var s = (ctx.S.sites || []).filter(function (x) { return x.id === siteId; })[0];
    return s ? String(s.name) : null;
  }

  // A window that is already open is drawn over (the amounts question follows the time in the same dialog, one Back step).
  function show(ctx, w, html) {
    win = w;
    ctx.$('dlgIn').innerHTML = '<div id="ca_panel" data-catoken="' + w.token + '">' + html + '</div>';
    ctx.showDialog();
    lock(w, true);
    setTimeout(function () { if (!w.busy) lock(w, false); }, ARM_MS); // lock() finds only this window, open
    var head = document.getElementById('ca_head');
    if (head) head.focus(); // not a box or a button: no keyboard pops up over Skip, and a stray Enter taps nothing
  }
  function messageHtml() {
    return '<div id="ca_fail"><p id="ca_msg" class="err" role="alert"></p>' +
      '<button data-caretry class="primary" hidden>Retry</button></div>';
  }
  function say(w, text, retry) {
    var p = panel(w);
    if (!p) return;
    p.querySelector('#ca_msg').textContent = text;
    p.querySelector('[data-caretry]').hidden = !retry;
  }
  function lock(w, on) {
    var p = panel(w);
    if (!p) return;
    Array.prototype.forEach.call(p.querySelectorAll('button'), function (b) { b.disabled = on; });
  }

  // row: the Arrived still open. A person's tap may open this too, so a kept answer is not looked at here (afterMark does).
  function openLeft(ctx, h, row) {
    var name = siteName(ctx, row.site_id);
    if (name === null) return;
    var w = { token: ++made, ctx: ctx, h: h, siteId: row.site_id, row: row, busy: false, again: null };
    var quick = A.quickTimes(row.at, new Date()).map(function (min) {
      return '<button data-caago="' + min + '">' + (min === 0 ? 'Just now' : min + ' min ago') + '</button>';
    }).join('');
    show(ctx, w, '<h2 id="ca_head" tabindex="-1">When did you leave <span data-no-es>' + ctx.esc(name) + '</span>?</h2>' +
      (quick ? '<div class="ca-quick">' + quick + '</div>' : '') +
      '<button data-capick>Pick a time</button>' +
      '<div id="ca_pick" hidden><input id="ca_time" type="time"><button data-catime class="primary">Save</button></div>' +
      messageHtml() + '<div class="ca-out"><button data-castill>Still there</button></div>');
  }

  // already: the line about a Left somebody else had saved first, or null. It belongs to this window: a toast would sit under it.
  function openAmounts(ctx, h, siteId, already) {
    var name = siteName(ctx, siteId);
    if (name === null) return;
    var shiftId = h.shift(), st = h.storm();
    var last = L.latestMark(h.rows(), st.storm_id, siteId, shiftId);
    var w = { token: ++made, ctx: ctx, h: h, siteId: siteId, shiftId: shiftId, leftId: last && last.state === 'left' ? last.id : null, busy: false, again: null };
    var box = function (id, word) {
      return '<label for="' + id + '"><span>' + word + '</span><input id="' + id + '" type="number" inputmode="decimal" min="0" step="0.25"></label>';
    };
    show(ctx, w, (already ? '<p class="ca-already">' + whoHtml(ctx, already) + '</p>' : '') +
      '<h2 id="ca_head" tabindex="-1">How much did you put down here?</h2>' +
      '<p class="ca-site" data-no-es>' + ctx.esc(name) + '</p>' +
      '<div class="ca-boxes">' + box('ca_bags', 'Bags') + box('ca_buckets', 'Buckets') + '</div>' +
      messageHtml() + '<div class="ca-out"><button data-casave class="primary">Save</button><button data-canone>None used</button><button data-caskip>Skip</button></div>');
  }

  // "Already saved by <name>: <what>": the name is a person's and stays as typed.
  function whoHtml(ctx, a) { return '<span>Already saved by</span> <span data-no-es>' + ctx.esc(a.name) + '</span><span>: ' + ctx.esc(a.what) + '</span>'; }
  function toastWho(ctx, a) { if (ctx.toast) ctx.toast('Already saved by ' + a.name + ': ' + a.what, [a.name]); }

  function amountWords(rec) {
    function one(v, unit) {
      if (v === '' || v === null || v === undefined) return null;
      return v + ' ' + unit + (Number(v) === 1 ? '' : 's');
    }
    return [one(rec.ice_melt_bags, 'bag'), one(rec.sand_buckets, 'bucket')].filter(Boolean).join(', ');
  }
  function sameAmount(a, b) {
    var blank = function (v) { return v === '' || v === null || v === undefined; };
    return blank(a) || blank(b) ? blank(a) && blank(b) : Number(a) === Number(b);
  }

  // The tap saved first: only now is anything asked. record = the row the tap was answered with (a partner's, when they were first).
  function afterMark(ctx, h, req, record) {
    if (!record) return;
    var me = ctx.S.me && ctx.S.me.crew_id, st = h.storm(), kept = keeper(), siteId = req.payload.site_id;
    if (req.payload.kind === 'arrived') {
      if (me && record.by_key !== me) kept.add('arr:' + record.id); // the tap counts, whoever wrote the row
      if (!h.canAsk()) return;
      var row = A.lastOpen({ rows: h.rows(), stormId: st.storm_id, me: me, kept: kept, siteId: siteId, onRoute: h.mayLeave, shift: h.shift(), now: new Date() });
      // A Left still on its way is not forgotten: nothing is asked about it (a failed one is, on a later Arrived).
      if (row && !h.sending(row.site_id)) openLeft(ctx, h, row);
    } else if (h.canAsk() && !kept.has('amounts:' + record.id) && missing(h, siteId, record)) {
      openAmounts(ctx, h, siteId);
    }
  }
  // Only for the current shift: a crew phone cannot fill in an earlier shift's card.
  function missing(h, siteId, left) {
    return left.shift_id === h.shift() && needsAmounts(h, siteId);
  }
  // Asked again at the line's tap: the card may have been drawn a shift ago.
  function needsAmounts(h, siteId) { return L.needsAmounts(h.rows(), h.visits(), h.storm().storm_id, siteId, h.shift(), h.walks(siteId)); }

  function sendLeft(w, leftAt) {
    send(w, { action: 'siteMark', payload: { site_id: w.siteId, kind: 'left', left_at: leftAt, arrived: w.row.id } });
  }
  function sendAmounts(w, bags, buckets) {
    send(w, { action: 'saveAmounts', payload: { site_id: w.siteId, shift_id: w.shiftId, ice_melt_bags: bags, sand_buckets: buckets } });
  }

  async function send(w, req) {
    if (w.busy) return;
    w.busy = true;
    w.again = null;
    say(w, '', false);
    lock(w, true);
    var ctx = w.ctx, g = gen, left = req.action === 'siteMark', r;
    if (left) { leaving[w.siteId] = true; w.h.draw(); } // the line under the window drops Left time
    try { r = await ctx.call(req.action, req.payload); }
    catch (e) { r = { ok: false, code: 'network' }; }
    if (g !== gen) return; // signed out meanwhile
    if (left) delete leaving[w.siteId];
    w.busy = false;
    lock(w, false);
    var open = !!panel(w);
    if (!r.ok) {
      if (r.code === 'signin') { if (open) ctx.closeDialog(); return ctx.signedOut(r.reason); }
      var why = 'Not saved: ' + (r.code === 'network' ? 'no signal' : (r.reason || 'try again'));
      if (r.code === 'network') w.again = req;
      if (open) say(w, why, !!w.again);
      else if (ctx.toast) ctx.toast(why); // this window is gone: closed, or another dialog is up (which would cover the toast)
      if (left) w.h.draw();
      if (r.code === 'conflict') w.h.poll();
      return;
    }
    if (req.action === 'siteMark') return leftSaved(w, req, r.record, open);
    amountsSaved(w, req, r, open);
  }

  function leftSaved(w, req, record, open) {
    var ctx = w.ctx, h = w.h, me = ctx.S.me && ctx.S.me.crew_id;
    h.merge('log', record);
    h.draw();
    if (!record) return;
    // My own row at (about) the time I sent is mine saved, a Retry's included; the server may move it by the minute or two it allows.
    var mine = record.by_key === me && Math.abs(Date.parse(record.at) - Date.parse(req.payload.left_at)) < 3 * 60000;
    var already = mine ? null : { name: String(record.by_name || ''), what: BT.clock(record.at) };
    if (open && h.mayAsk() && missing(h, w.siteId, record)) return openAmounts(ctx, h, w.siteId, already);
    if (open) ctx.closeDialog();
    if (already) toastWho(ctx, already);
    else if (ctx.toast) ctx.toast('Left time saved');
  }

  function amountsSaved(w, req, r, open) {
    var ctx = w.ctx, rec = r.record, me = ctx.S.me && ctx.S.me.crew_id;
    w.h.merge('visits', rec);
    w.h.draw();
    if (open) ctx.closeDialog();
    // already: a card there holds a number. Mine with the numbers I sent is my own save (a Retry after a lost reply).
    var theirs = r.already === true && rec && !(rec.by_key === me && sameAmount(rec.ice_melt_bags, req.payload.ice_melt_bags) &&
      sameAmount(rec.sand_buckets, req.payload.sand_buckets));
    if (theirs) toastWho(ctx, { name: String(rec.by_name || ''), what: amountWords(rec) });
    else if (ctx.toast) ctx.toast('Bags and buckets saved');
  }

  // '' for an empty box, the number for a quarter of zero or more, null for anything else (the server's rule, checked before sending).
  function typed(el) {
    if (el.validity && el.validity.badInput) return null;
    var raw = String(el.value).trim();
    if (raw === '') return '';
    var n = Number(raw);
    return isFinite(n) && n >= 0 && Math.floor(n * 4) === n * 4 ? n : null;
  }
  function saveBoxes(w) {
    var bags = typed(document.getElementById('ca_bags')), buckets = typed(document.getElementById('ca_buckets'));
    if (bags === null) return say(w, 'Bags must be in quarters (0.25, 0.5, 0.75 \u2026)', false);
    if (buckets === null) return say(w, 'Buckets must be in quarters (0.25, 0.5, 0.75 \u2026)', false);
    if (bags === '' && buckets === '') return say(w, 'Type bags or buckets, or tap None used', false);
    sendAmounts(w, bags, buckets);
  }

  // The quiet line on a site's card: what was skipped, and the last site of the night. Only on the person's posted route (no fresh
  // Post, no line), once the site looks finished. h.mayAsk, not canAsk, and what this phone was already asked is not looked at:
  // neither an open window, a note being typed nor a kept answer hides it. walks, states, mark: the card's own (siteHtml).
  function lineHtml(ctx, h, site, walks, states, mark) {
    if (!h.mayAsk() || !finished(h, site.id, walks, states, mark) || !h.onRoute(site.id)) return ''; // onRoute reads the whole log: last
    var id = ctx.esc(site.id), parts = [];
    if (openArrived(h, site.id) && !h.sending(site.id)) parts.push('<button data-askleft="' + id + '">Left time</button>');
    if (needsAmounts(h, site.id)) parts.push('<button data-askamounts="' + id + '">Bags and buckets</button>');
    if (!parts.length) return '';
    // The dot belongs to the second button: app.css hangs it in the gap before it, and it is not seen when that button wraps.
    return '<div class="still-needed"><span>Still needed:</span> ' + parts[0] +
      (parts[1] ? ' <span class="still-and"><span aria-hidden="true">\u00b7</span> ' + parts[1] + '</span>' : '') + '</div>';
  }
  // A Left of the current shift is the shown visit's latest mark (the card can still show last night's), or every walk has been marked. Curb items are left out: Not done there is normal, so a
  // curbs-only site is finished by its Left alone.
  function finished(h, siteId, walks, states, mark) {
    if (mark && mark.state === 'left' && mark.shift_id === h.shift()) return true;
    var main = walks.filter(function (w) { return !L.isCurbItem(w); });
    return main.length > 0 && main.every(function (w) {
      var r = states[L.walkKey(siteId, w.zone_id)];
      return !!r && r.state !== 'none'; // 'none' is a tap undone
    });
  }
  function openArrived(h, siteId) { return A.openAt({ rows: h.rows(), stormId: h.storm().storm_id, siteId: siteId, shift: h.shift(), now: new Date() }); }

  // The line's taps and the dialog's, handed on by shiftlogui's click handler. True when handled.
  function onClick(ev, ctx, h) {
    var w = win, t = ev.target, el;
    if ((el = t.closest('[data-askleft], [data-askamounts]'))) {
      if (!h.mayAsk()) return true;
      var siteId = el.getAttribute('data-askamounts');
      if (siteId !== null) {
        if (needsAmounts(h, siteId)) openAmounts(ctx, h, siteId);
        else h.draw(); // the shift changed, or somebody saved them, since the line was drawn
        return true;
      }
      var row = openArrived(h, el.getAttribute('data-askleft'));
      if (row) openLeft(ctx, h, row);
      else h.draw(); // the 18 hours ran out since the line was drawn
      return true;
    }
    if (!w || !t.closest('#ca_panel') || !panel(w)) return false;
    if (!(el = t.closest('button'))) return false;
    if (w.busy) return true;
    if (el.hasAttribute('data-caago')) sendLeft(w, A.agoIso(Number(el.getAttribute('data-caago')), new Date()));
    else if (el.hasAttribute('data-capick')) { document.getElementById('ca_pick').hidden = false; el.hidden = true; }
    else if (el.hasAttribute('data-catime')) {
      var iso = A.pickedIso(document.getElementById('ca_time').value, w.row.at, new Date());
      if (iso === null) say(w, 'Pick a time after you arrived and before now', false);
      else sendLeft(w, iso);
    }
    else if (el.hasAttribute('data-castill')) { keeper().add('left:' + w.row.id); w.ctx.closeDialog(); }
    else if (el.hasAttribute('data-casave')) saveBoxes(w);
    else if (el.hasAttribute('data-canone')) sendAmounts(w, 0, 0);
    else if (el.hasAttribute('data-caskip')) { if (w.leftId) keeper().add('amounts:' + w.leftId); w.ctx.closeDialog(); }
    else if (el.hasAttribute('data-caretry')) { if (w.again) send(w, w.again); }
    return true;
  }

  // Signed out: the window, its late answer and everything this phone kept about who was asked.
  function reset() {
    gen++;
    if (win && panel(win)) document.getElementById('dlg').close();
    win = null;
    leaving = {};
    keeper().forget();
  }

  function sending(siteId) { return !!leaving[siteId]; }

  return { afterMark: afterMark, openLeft: openLeft, openAmounts: openAmounts, lineHtml: lineHtml, onClick: onClick, reset: reset,
    sending: sending, amountWords: amountWords };
});
