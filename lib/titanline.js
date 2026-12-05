(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SnowTitanLine = factory();
})(this, function () {
  'use strict';

  // The Titan copy line (design 12/3/26): every saved route-sheet PDF is copied to the office's SharePoint by the server, and the
  // poll tells an admin's phone how that is going: `titan` = { state, since, waiting, skipped, at }. This draws it, and says
  // nothing when all is well. Pure: the page hands in its own short time formatter and esc (and, for another day's time, its
  // date stamp and the phone's today).
  //
  // What draws no line: a missing field, null (the server could not read its settings: unknown is never "ok"), `ok` with no
  // skipped names, and a state this phone does not know. A crew phone is sent null, so it never gets here with a state.
  // The skipped file names are the server's, kept as written: data-no-es, so the Spanish pass never translates a file name.

  function count(n) { return n + (n === 1 ? ' PDF' : ' PDFs'); }

  // The line's time (12/5/26, R35): today's prints alone ("9:05 PM"); one from another day carries its date, the route sheet's
  // stamp ("12/3 9:05 PM"), so a line left over from an earlier night never reads as tonight's. `today` is the phone's local
  // YYYY-MM-DD, and the whole of it decides (a year back is another day). The time printed is since's, else at's, so its date decides.
  function whenOf(iso, fmtTime, fmtStamp, today) {
    var t = fmtTime(iso);
    if (t && fmtStamp && today && String(iso).slice(0, 10) !== today) return fmtStamp(iso) || t;
    return t;
  }

  function stateLine(t, fmtTime, fmtStamp, today) {
    var when = whenOf(t.since || t.at, fmtTime, fmtStamp, today);
    if (t.state === 'waiting') {
      // R34: a count of 1 or more is said; below 1 or not a number (a throw that kept no count) drops it, never "0 PDFs waiting".
      var n = typeof t.waiting === 'number' && t.waiting >= 1 ? t.waiting : 0;
      return 'Titan copy: ' + (n ? count(n) + ' waiting' : 'waiting') + (when ? ' since ' + when : '') + '. Trying again every 15 min.';
    }
    if (t.state === 'signin') return 'Titan copy stopped' + (when ? ' at ' + when : '') + ': Matt signs in to Microsoft again.';
    if (t.state === 'denied') return 'Titan copy refused' + (when ? ' at ' + when : '') + ': Fieldops cannot write to the Snow folder.';
    if (t.state === 'not_set_up') return 'Titan copy is not set up.';
    return '';
  }

  // fmtStamp and today are optional: without them every time prints alone, as before.
  function html(titan, fmtTime, esc, fmtStamp, today) {
    if (!titan || typeof titan !== 'object') return '';
    var out = '', line = stateLine(titan, fmtTime || function () { return ''; }, fmtStamp, today);
    var names = Array.isArray(titan.skipped) ? titan.skipped.filter(function (x) { return String(x || '') !== ''; }) : [];
    if (line) out += '<div class="titanline muted">' + esc(line) + '</div>';
    if (names.length) {
      out += '<div class="titanline muted">' + count(names.length) + ' could not be copied: <span data-no-es>' +
        names.map(function (x) { return esc(x); }).join(', ') + '</span></div>';
    }
    return out ? '<div id="titanline">' + out + '</div>' : '';
  }

  return { html: html };
});
