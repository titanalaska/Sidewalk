(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./time'), require('./routesheet'));
  else root.SnowTrelloUI = factory(root.CrewTime, root.CrewRouteSheet);
})(this, function (T, RS) {
  'use strict';

  // Route sheets to Trello (design 12/1/26, approved by Matt). The Storm tab's Trello block, the Send window and the Start storm
  // reminder, for admins (Matt and the Dispatcher cards). This phone never holds a Trello id, the key or token, or the error
  // table: the server sends a failed send's words (`reason`, on the reply and on its TrelloSends row) and es.js gives them
  // Spanish. Which shifts can be sent and "changed since sent" are the shared rules in routesheet.js, the same ones the server's
  // send gate reads.

  // The server's hold on a shift while a send runs (trello.js SENDING_MS, builder's ruling T1: Apps Script stops a run at 6 min).
  // The phone reads "Sending…" for exactly as long as the server would refuse a second send.
  var SENDING_MS = 6 * 60 * 1000;

  function bySeq(a, b) { return Number(a.seq) - Number(b.seq); }

  // One row per shift of o's storm that can be sent (RS.sendableShifts, newest first). o = the Storm tab's sheetOpts for the
  // newest storm; trello = the poll's TrelloSends rows. state:
  //   sending   the shift's newest row is a send still inside the hold
  //   sent      a sent row, nothing in the shift newer than its marks      (at / by_name of that sent row)
  //   changed   a sent row, something newer since (RS.shiftChanged)       (at / by_name of that sent row)
  //   failed    no sent row, and the newest row is a failed send          (reason = the server's words)
  //   not_sent  anything else (no rows, or a hold that ran out with nothing sent)
  function rows(o, trello, nowIso) {
    var nowMs = Date.parse(nowIso);
    return RS.sendableShifts(o, nowIso).map(function (sh) {
      var mine = (trello || []).filter(function (r) { return r.storm_id === o.storm_id && r.shift_id === sh; }).sort(bySeq);
      var newest = mine.length ? mine[mine.length - 1] : null;
      var sent = mine.filter(function (r) { return r.status === 'sent'; }).pop() || null;
      var out = { shift_id: sh, label: T.shiftLabel(sh), state: 'not_sent', at: '', by_name: '', reason: '' };
      function from(r) { out.at = String(r.at || ''); out.by_name = String(r.by_name || ''); }
      if (newest && newest.status === 'sending' && nowMs - Date.parse(newest.at) < SENDING_MS) { out.state = 'sending'; from(newest); }
      else if (sent) { out.state = RS.shiftChanged(o, sh, sent) ? 'changed' : 'sent'; from(sent); }
      else if (newest && newest.status === 'failed') { out.state = 'failed'; from(newest); out.reason = String(newest.reason || ''); }
      return out;
    });
  }

  // Start storm / Start check night: the newest shift that is not on Trello as it stands now, or null.
  function reminderShift(o, trello, nowIso) {
    var r = rows(o, trello, nowIso).filter(function (x) { return x.state === 'not_sent' || x.state === 'failed' || x.state === 'changed'; })[0];
    return r ? { shift_id: r.shift_id, label: r.label, state: r.state } : null;
  }
  function reminderText(r) {
    return r.state === 'changed' ? r.label + ' sheets changed since they were sent. Send the update first?'
      : r.label + " sheets aren't on Trello yet. Send them first?";
  }

  // A block row's words. `text` is fixed English (es.js rows and rules); `name` is a person's name and `reason` is the server's
  // sentence, each drawn in its own element so Spanish never touches the name and a rule can match the whole sentence.
  function stateWords(row) {
    var w = { text: '', name: '', reason: '' };
    if (row.state === 'sending') w.text = 'Sending…';
    else if (row.state === 'sent') { w.text = 'Sent ' + RS.clock(row.at) + ' by'; w.name = String(row.by_name || ''); }
    else if (row.state === 'changed') w.text = 'Changed since sent';
    else if (row.state === 'failed') { w.text = 'Not sent:'; w.reason = String(row.reason || ''); }
    else w.text = 'Not sent';
    return w;
  }

  // "Look at these": the server sends codes ({ kind, route, site_id, site, machine }, sheetcheck.js); the phone words them.
  var LINE_WORDS = {
    no_crew: 'no crew on the Post', no_out: 'Done, no Out time', no_in: 'no In time', shoveled: 'Shoveled not answered',
    materials: 'ice melt and sand left blank (type 0 if none)', depth: 'snow depth not entered',
    machine_minutes: 'no minutes', machine_operator: 'no operator',
  };
  function lineParts(l) {
    if (!l || !Object.prototype.hasOwnProperty.call(LINE_WORDS, l.kind)) return null;
    var machine = l.kind === 'machine_minutes' || l.kind === 'machine_operator' ? String(l.machine || '') : '';
    return { name: String((l.kind === 'no_crew' ? l.route : l.site) || ''), machine: machine, words: LINE_WORDS[l.kind] };
  }
  function lineText(l) {
    var p = lineParts(l);
    return p ? p.name + ': ' + (p.machine ? p.machine + ', ' : '') + p.words : '';
  }

  // One id per Send window open, kept for its retries, so the server posts a retried send once (its gate's `already`).
  var made = 0;
  function newSendId() {
    return Date.now().toString(36) + '-' + (++made).toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
  function sendLabel(state) { return state === 'changed' ? 'Send updated sheets' : 'Send to Trello'; }


  // ---------- The Storm tab block and the Send window (DOM; the browser only) ----------
  // shiftlogui.js draws the block in Matt's storm panel (controlsHtml, after the Drive sheets line) and hands this module the
  // clicks on [data-trelloopen], #tr_send and [data-trellocard]. A line tap ([data-trelloline]) is shiftlogui's own: it owns the
  // open route. The window lives in the app's dialog (#dlgIn); nothing here outlives a sign-out (reset).
  var gen = 0;       // bumped at sign-out: a reply that lands after it draws nothing
  var win = null;    // the open Send window: { storm_id, shift_id, label, state, ended, send_id, busy, pending, done, retry, msg, cards, preview, loadErr }
  var last = { o: null, st: null };   // the newest storm's sheet input and state, as of the last block drawn
  var redraw = null;

  function nowIso() { return T.localIso(new Date()); }
  function admin(S) { return !!S.me && S.me.role === 'admin'; }
  // The window is still the one on screen: the dialog is open and holds the Trello panel.
  function here() {
    var d = document.getElementById('dlg');
    return !!(d && d.open && document.getElementById('tr_panel'));
  }
  // A row the server just sent back, kept until the poll brings the same row (same id: replaced, never doubled).
  function merge(S, row) {
    if (!row || !row.id) return;
    S.trello = (S.trello || []).filter(function (r) { return r.id !== row.id; }).concat([row]).sort(bySeq);
  }

  function rowHtml(ctx, r) {
    var w = stateWords(r), esc = ctx.esc;
    return '<div class="tr-row" data-shift="' + esc(r.shift_id) + '"><span class="tr-label">' + esc(r.label) + '</span> ' +
      '<span class="tr-state">' + esc(w.text) + '</span>' +
      (w.name ? ' <span class="tr-name" data-no-es>' + esc(w.name) + '</span>' : '') +
      (w.reason ? ' <span class="tr-why">' + esc(w.reason) + '</span>' : '') +
      (r.state === 'sent' || r.state === 'sending' ? '' : ' <button class="small" data-trelloopen="' + esc(r.shift_id) + '">View and send</button>') +
      '</div>';
  }

  // The block: one row per shift of the newest storm that can be sent; nothing for a crew or lead phone, or when no shift is over.
  // o = shiftlogui's sheetOpts for that storm (st.storm_id). Drawing it also settles a window waiting on a lost answer.
  function blockHtml(ctx, st, o) {
    if (!admin(ctx.S) || !st || !st.storm_id || !o) return '';
    last = { o: o, st: st };
    var list = rows(o, ctx.S.trello, nowIso());
    settle(ctx);
    if (!list.length) return '';
    return '<div id="trelloblock" class="trelloblock"><h3>Trello</h3>' + list.map(function (r) { return rowHtml(ctx, r); }).join('') + '</div>';
  }

  // A send whose answer never came (no signal): the poll brings its row, found by its send id and newer than every row the
  // phone had when the try went out (an earlier try's failed row under the same id is not this try's answer).
  function settle(ctx) {
    var w = win;
    if (!w || !w.pending) return;
    var mine = (ctx.S.trello || []).filter(function (r) {
      return r.send_id === w.send_id && r.status !== 'sending' && Number(r.seq) > (w.after || 0);
    }).sort(bySeq).pop();
    if (!mine) return;
    w.pending = false; w.retry = false;
    if (mine.status === 'sent') { w.done = true; w.msg = 'Sent to Trello.'; }
    else w.msg = String(mine.reason || '');
    if (here()) drawWindow(ctx, w);
  }

  function lineHtml(ctx, l) {
    var p = lineParts(l), esc = ctx.esc;
    return '<button class="tr-line" data-trelloline data-route="' + esc(l.route_id || '') + '" data-site="' + esc(l.site_id || '') + '">' +
      '<span data-no-es>' + esc(p.name) + '</span>: ' + (p.machine ? '<span data-no-es>' + esc(p.machine) + '</span>, ' : '') +
      '<span>' + esc(p.words) + '</span></button>';
  }

  // The preview is the PDF's own page: laid out 816 px wide (Letter, 8.5 in at 96 px per inch) and shrunk to the box, never
  // squeezed to the phone's width, where the table's columns ran together (seen in the pictures for Matt, 12/1/26). The frame's
  // height is the box's over the same scale, so the shrunk page fills the box; a finger scrolls it inside, a pinch zooms it.
  var PAGE_PX = 816;
  function fitPages() {
    var box = document.getElementById('tr_pages'), f = box && box.querySelector('iframe');
    if (!f || !box.clientWidth) return;
    var s = Math.min(1, box.clientWidth / PAGE_PX);
    f.style.transform = 'scale(' + s + ')';
    f.style.height = (box.clientHeight / s) + 'px';
  }
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', fitPages);
  function drawWindow(ctx, w) { ctx.$('dlgIn').innerHTML = windowHtml(ctx, w); fitPages(); }

  function windowHtml(ctx, w) {
    var esc = ctx.esc, p = w.preview;
    var h = '<div id="tr_panel"><h2><span class="tr-label">' + esc(w.label) + '</span> · Walks route sheets</h2>';
    if (!p) {
      return h + '<p id="tr_msg" class="muted" role="status">' + esc(w.loadErr || 'Loading the sheets…') + '</p>' +
        '<div class="row"><button id="dlgClose">Back</button></div></div>';
    }
    var lines = (p.lines || []).filter(function (l) { return lineParts(l) !== null; });
    h += '<div id="tr_lines">' + (lines.length ? '<h3>Look at these (' + lines.length + ')</h3>' + lines.map(function (l) { return lineHtml(ctx, l); }).join('')
      : '<h3>Nothing to look at</h3>') + '</div>';
    if (w.ended) h += '<p id="tr_fix" class="muted">To fix: Reopen the storm, fix, Close it, then Send updated sheets.</p>';
    // The server's pages, in a frame that runs no script of its own (no allow-scripts) and is not this page's origin.
    h += '<div id="tr_pages"><iframe sandbox="" title="Route sheets" srcdoc="' + esc(p.html || '') + '"></iframe></div>';
    h += '<p id="tr_msg" role="status">' + esc(w.msg) + '</p>';
    if (w.cards.length) {
      h += '<div id="tr_cards">' + w.cards.map(function (c) { return '<button data-trellocard="' + esc(c.id) + '" data-no-es>' + esc(c.name) + '</button>'; }).join('') + '</div>';
    }
    // While a card choice shows, the cards and Back are the only buttons: Send would only ask again (Matt 12/1/26, "Hide it").
    h += '<div class="row">' + (w.done || w.cards.length ? '' : '<button id="tr_send" class="primary"' + (w.busy ? ' disabled aria-busy="true"' : '') + '>' +
      esc(w.retry ? 'Retry' : sendLabel(w.state)) + '</button>') + '<button id="dlgClose">Back</button></div></div>';
    return h;
  }

  // View and send: the window opens at once ("Loading the sheets…"), then the server's pages and lines fill it.
  async function open(ctx, shiftId) {
    var o = last.o, st = last.st;
    if (!o || !admin(ctx.S)) return;
    var r0 = rows(o, ctx.S.trello, nowIso()).filter(function (x) { return x.shift_id === shiftId; })[0];
    if (!r0) return;
    var w = win = { storm_id: o.storm_id, shift_id: shiftId, label: r0.label, state: r0.state, ended: !st.open, send_id: newSendId(),
      busy: false, pending: false, done: false, retry: false, msg: '', cards: [], preview: null, loadErr: '' };
    drawWindow(ctx, w);
    ctx.showDialog();
    var g = gen, r;
    try { r = await ctx.call('trelloPreview', { storm_id: w.storm_id, shift_id: w.shift_id }); }
    catch (e) { r = { ok: false, code: 'network' }; }
    if (g !== gen || win !== w || !here()) return;
    if (r.ok) w.preview = r;
    else if (r.code === 'signin') { win = null; ctx.closeDialog(); ctx.signedOut(r.reason); return; }
    else w.loadErr = r.reason || 'No signal. Try again.';
    drawWindow(ctx, w);
  }

  // Send (or a card picked after "Two Trello cards could be…"). One send id per window open, kept for Retry and the pick.
  async function send(ctx, cardId) {
    var w = win;
    if (!w || !w.preview || w.busy || w.done || !here()) return;
    w.busy = true;
    w.after = (ctx.S.trello || []).reduce(function (m, r) { return Math.max(m, Number(r.seq) || 0); }, 0);
    drawWindow(ctx, w);
    var req = { storm_id: w.storm_id, shift_id: w.shift_id, send_id: w.send_id };
    if (cardId) req.card_id = cardId;
    var g = gen, r;
    try { r = await ctx.call('sendTrello', req); }
    catch (e) { r = { ok: false, code: 'network' }; }
    // A reply after the window closed, another window opened, or a sign-out draws nothing (the poll brings the row anyway).
    if (g !== gen || win !== w || !here()) return;
    w.busy = false;
    if (r.ok) {
      merge(ctx.S, r.sent);
      win = null;
      ctx.closeDialog();
      ctx.toast('Sent to Trello.');
      if (redraw) redraw();
      return;
    }
    if (r.code === 'signin') { win = null; ctx.closeDialog(); ctx.signedOut(r.reason); return; }
    if (r.code === 'network') { w.pending = true; w.retry = true; w.cards = []; w.msg = 'No answer yet. Checking…'; }
    else {
      w.pending = false; w.retry = false;
      w.msg = String(r.reason || 'Not sent. Try again.');
      // two_cards, or one_card: a lone match without "operations" is listed, never sent on its own (Matt 12/1/26, "Ask which card").
      w.cards = (r.why === 'two_cards' || r.why === 'one_card') && Array.isArray(r.cards) ? r.cards.filter(function (c) { return c && c.id; }) : [];
    }
    drawWindow(ctx, w);
  }

  // Storm-tab clicks this module answers; true when handled. `draw` redraws the Storm tab.
  function onClick(ev, ctx, draw) {
    var t = ev.target, el;
    if (draw) redraw = draw;
    if ((el = t.closest('[data-trelloopen]'))) { open(ctx, el.dataset.trelloopen); return true; }
    if (t.closest('#tr_send')) { send(ctx, ''); return true; }
    if ((el = t.closest('[data-trellocard]'))) { send(ctx, el.dataset.trellocard); return true; }
    return false;
  }

  // A line tap leaves the window (shiftlogui opens the route); a sign-out forgets everything.
  function closed() { win = null; }
  function reset() { gen++; win = null; last = { o: null, st: null }; redraw = null; }

  return { SENDING_MS: SENDING_MS, rows: rows, reminderShift: reminderShift, reminderText: reminderText, stateWords: stateWords,
    lineParts: lineParts, lineText: lineText, newSendId: newSendId, sendLabel: sendLabel,
    blockHtml: blockHtml, open: open, send: send, onClick: onClick, closed: closed, reset: reset };
});
