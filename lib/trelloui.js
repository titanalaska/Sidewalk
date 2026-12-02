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

  return { SENDING_MS: SENDING_MS, rows: rows, reminderShift: reminderShift, reminderText: reminderText, stateWords: stateWords,
    lineParts: lineParts, lineText: lineText, newSendId: newSendId, sendLabel: sendLabel };
});
