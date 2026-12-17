// Print on an iPhone's Home Screen app (Ben, 12/8/26; proven on Ben's iPhone 12/16/26: iOS 18.7, Share a PDF file yes, the Share
// screen's Print opened Print Options with the PDF). An iPhone ignores window.print() in a web app opened from its Home Screen icon.
// There, and only there (navigator.standalone === true), a print view makes a PDF of its own pages while it is open
// (lib/pdfdraw.js), and the bar's Print hands the finished file to the iPhone's Share screen, in the tap itself (an iPhone refuses a
// share that comes after a wait). Android, computers and Safari tabs never get here: the callers print as they always have.
//
// One print view at a time (#printview). attach() watches its #printsheets: any change (the Spanish landing, English | Español)
// makes the file stale, Print waits ("Making the PDF…"), and a new one is made once the pages are quiet and ready() says so.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SnowPdfView = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MAKING = 'Making the PDF…';
  var FAILED = "The PDF couldn't be made on this phone. Tap Back and try again.";
  var AGAIN = 'Tap Print again.';
  var SAVED = 'The PDF was saved. Open it from Files to print.';
  var QUIET_MS = 150;   // the pages are left alone this long before a PDF is made (a burst of changes makes one PDF, not ten)

  function wanted(nav) {
    nav = nav || (typeof navigator !== 'undefined' ? navigator : null);
    return !!nav && nav.standalone === true;
  }
  // the drawer (lib/pdfdraw.js), read when needed: a test may stand in for it
  function drawer() { return typeof SnowPdfDraw !== 'undefined' ? SnowPdfDraw : null; }
  function stateOf(box) { return box && box.__snowPdf ? box.__snowPdf : null; }
  function current(st) { return !!st.file && st.madeVer === st.ver; }
  function ready(st) { try { return !!st.ready(); } catch (e) { return false; } }

  // The line beside Print, written only when it changes (on a Spanish phone the app's own pass translates what is written here).
  function lineText(st) {
    if (st.failed) return FAILED;
    if (current(st)) return st.after;
    if (!ready(st)) return '';               // the view's own line says why (Translating N lines…)
    return st.progress || MAKING;
  }
  function notify(st) {
    if (st.gone) return;
    var t = lineText(st);
    if (st.shown !== t) { st.line.textContent = t; st.shown = t; }
    if (st.onState) st.onState(); else st.btn.disabled = !current(st);
  }

  // Start a make once the pages have been quiet a moment, unless one is running, done, failed or already timed.
  function kick(st) {
    if (st.gone || st.making || st.timer || st.failed || current(st)) return;
    st.timer = setTimeout(function () { st.timer = null; run(st); }, QUIET_MS);
  }
  function run(st) {
    if (st.gone || st.making || current(st)) return;
    if (!ready(st)) { notify(st); return; }  // refresh() starts it again when the view says it is ready
    var v = st.ver;
    st.making = true; st.progress = ''; notify(st);
    drawer().make(st.sheets, {
      name: st.name,
      onPage: function (i, n) { if (st.ver === v && !st.gone) { st.progress = 'Making the PDF: page ' + i + ' of ' + n + '…'; notify(st); } },
      // a closed view, or pages that changed under it: stop, and the newer pages get their own PDF
      stopped: function () { return st.gone || st.ver !== v; },
    }).then(function (r) {
      st.making = false; st.progress = '';
      if (st.gone) return;
      if (r && st.ver === v) { st.file = r.file; st.madeVer = v; }
      notify(st);
      kick(st);
    }, function () {
      st.making = false; st.progress = '';
      if (st.gone) return;
      if (st.ver !== v) { notify(st); kick(st); return; }   // the pages changed: the new ones may draw fine
      st.failed = true;
      notify(st);
    });
  }

  // Did the pages end up different? A write of the value already there is not a change: the typed-words layer (lib/estyped.js
  // stateIn -> apply) sets data-typed-shown="" on every line each time the print wait asks it, and the print wait runs after each
  // change, so counting those writes made the PDF stale forever and hung the page (found 12/16/26, the Spanish route list). Each
  // attribute or text is compared once, its value before the batch against its value now: a remove and a re-add in one batch is no change.
  function changed(records) {
    var seen = [];
    for (var i = 0; i < records.length; i++) {
      var m = records[i];
      if (m.type === 'childList') { if (m.addedNodes.length || m.removedNodes.length) return true; continue; }
      var k = m.type === 'attributes' ? m.attributeName : '#text', done = false;
      for (var j = 0; j < seen.length; j++) if (seen[j].node === m.target && seen[j].key === k) { done = true; break; }
      if (!done) seen.push({ node: m.target, key: k, old: m.oldValue });
    }
    for (var n = 0; n < seen.length; n++) {
      var s = seen[n], now = s.key === '#text' ? s.node.data : s.node.getAttribute(s.key);
      if (now !== s.old) return true;
    }
    return false;
  }

  // o = { name: 'Route lists.pdf', ready: () => boolean, onState: () => void }. Nothing at all off a Home Screen app.
  function attach(box, o) {
    if (!box || !wanted() || stateOf(box)) return;
    var btn = box.querySelector('#printNow, #mapPrintNow'), sheets = box.querySelector('#printsheets');
    if (!btn || !sheets || typeof MutationObserver === 'undefined' || !drawer()) return;
    var line = document.createElement('span');
    line.id = 'printpdf'; line.className = 'printwait'; line.setAttribute('role', 'status');
    btn.parentNode.insertBefore(line, btn);
    var st = box.__snowPdf = { box: box, btn: btn, sheets: sheets, line: line, name: (o && o.name) || 'print.pdf',
      ready: (o && o.ready) || function () { return true; }, onState: (o && o.onState) || null,
      ver: 0, madeVer: -1, file: null, making: false, failed: false, sharing: false, timer: null, gone: false,
      progress: '', after: '', shown: null };
    st.obs = new MutationObserver(function (records) {
      if (st.gone || !changed(records)) return;
      st.ver++; st.file = null; st.after = ''; st.failed = false;
      if (st.timer) { clearTimeout(st.timer); st.timer = null; }
      notify(st);
      kick(st);
    });
    st.obs.observe(sheets, { childList: true, subtree: true, characterData: true, attributes: true, attributeOldValue: true, characterDataOldValue: true });
    notify(st);
    kick(st);
  }
  // The view says something changed (a translation landed, the wait ended): the line catches up and a make starts if one is owed.
  // Cheap when none is. Never calls the view back (the view calls this from its own onState: no loop).
  function refresh(box) {
    var st = stateOf(box);
    if (!st || st.gone) return;
    var t = lineText(st);
    if (st.shown !== t) { st.line.textContent = t; st.shown = t; }
    kick(st);
  }
  // Print must wait: no PDF of the pages as they are now.
  function busy(box) { var st = stateOf(box); return !!st && !current(st); }
  function detach(box) {
    var st = stateOf(box);
    if (!st) return;
    st.gone = true;
    if (st.timer) clearTimeout(st.timer);
    st.obs.disconnect();
    st.line.remove();
    delete box.__snowPdf;
  }

  function say(st, t) { st.after = t; notify(st); }
  function download(st) {
    var u = URL.createObjectURL(st.file), a = document.createElement('a');
    a.href = u; a.download = st.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(u); }, 10000);
    say(st, SAVED);
  }
  // Print's tap. false: not a Home Screen app, the caller prints as always. true: handled here (shared, saved, or nothing yet).
  function tap(box, nav) {
    var st = stateOf(box);
    if (!st) return false;
    nav = nav || navigator;
    if (!current(st) || st.sharing) return true;   // still making, or a Share screen is already up
    var file = st.file;
    if (!st.noShare && nav.share && nav.canShare && nav.canShare({ files: [file] })) {
      st.sharing = true;
      // in the tap: nothing is awaited before this call
      var shared = nav.share({ files: [file], title: st.name.replace(/\.pdf$/, '') });
      if (st.after === AGAIN) say(st, '');   // this is the tap the line asked for
      shared.then(function () {
        st.sharing = false;
      }, function (e) {
        st.sharing = false;
        if (st.gone || st.file !== file) return;
        // The Share screen handed nothing on (Matt 12/16/26: "You write it"). Never save the file here: this is after the tap, where
        // an iPhone may block a save. Backing out is the person's own choice: nothing is said, Print stays ready. The iPhone refusing
        // (the tap's permission ran out) needs only a fresh tap; the PDF is already made. Any other refusal means Share cannot take
        // this file, so the next tap saves it to Files inside the tap.
        var why = e && e.name;
        if (why === 'AbortError') return;
        if (why !== 'NotAllowedError') st.noShare = true;
        say(st, AGAIN);
      });
      return true;
    }
    download(st);
    return true;
  }

  return { wanted: wanted, attach: attach, refresh: refresh, busy: busy, tap: tap, detach: detach,
    words: { MAKING: MAKING, FAILED: FAILED, AGAIN: AGAIN, SAVED: SAVED } };
}));
