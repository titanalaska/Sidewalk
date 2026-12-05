(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SnowTitanLine = factory();
})(this, function () {
  'use strict';

  // The Titan copy line (design 12/3/26): every saved route-sheet PDF is copied to the office's SharePoint by the server, and the
  // poll tells an admin's phone how that is going: `titan` = { state, since, waiting, skipped, at }. This draws it, and says
  // nothing when all is well. Pure: the page hands in its own short time formatter and esc.
  //
  // What draws no line: a missing field, null (the server could not read its settings: unknown is never "ok"), `ok` with no
  // skipped names, and a state this phone does not know. A crew phone is sent null, so it never gets here with a state.
  // The skipped file names are the server's, kept as written: data-no-es, so the Spanish pass never translates a file name.

  function count(n) { return n + (n === 1 ? ' PDF' : ' PDFs'); }

  function stateLine(t, fmtTime) {
    var when = fmtTime(t.since || t.at);
    if (t.state === 'waiting') {
      var n = Number(t.waiting) || 0;
      return 'Titan copy: ' + count(n) + ' waiting' + (when ? ' since ' + when : '') + '. Trying again every 15 min.';
    }
    if (t.state === 'signin') return 'Titan copy stopped' + (when ? ' at ' + when : '') + ': Matt signs in to Microsoft again.';
    if (t.state === 'denied') return 'Titan copy refused' + (when ? ' at ' + when : '') + ': Fieldops cannot write to the Snow folder.';
    if (t.state === 'not_set_up') return 'Titan copy is not set up.';
    return '';
  }

  function html(titan, fmtTime, esc) {
    if (!titan || typeof titan !== 'object') return '';
    var out = '', line = stateLine(titan, fmtTime || function () { return ''; });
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
