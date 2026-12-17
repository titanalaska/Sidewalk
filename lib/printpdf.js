// Print on an iPhone's Home Screen app (Ben, 12/8/26). An iPhone ignores window.print() in a web app opened from its Home Screen
// icon: no print screen, no error. Matt: "I want it to work right regardless. I don't want to have somebody to do special stuff to
// get what they want." So there, the print view makes a PDF of its own pages on the phone and the bar's Print hands it to the
// iPhone's Share screen, where Print is one tap (that is how an iPhone prints anything).
//
// This file is the pure part, no DOM: where the pages are cut (slices) and the PDF's bytes (pdf). lib/pdfdraw.js measures the view
// and draws the pages; lib/pdfview.js keeps the PDF current while the view is open and hands it to the Share screen.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SnowPrintPdf = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Letter at the view's own size: 8.5 x 11 in at 96 CSS px an inch, the half-inch margins every print css asks for (@page margin
  // 0.5in), so the paper's printable box is 7.5 x 10 in = 720 x 960 px. A PDF point is 1/72 in: the page is 612 x 792 pt.
  var PAGE = { w: 816, h: 1056, margin: 48, contentW: 720, contentH: 960, ptW: 612, ptH: 792 };

  // Where the pages are cut, as the phone's own print would cut them (lib/routelist.js, lib/routesheet.js and lib/mapprint.js ask
  // for: a page break after each sheet, a site block or a table row never split, a table's header row repeated on every page the
  // table runs onto). o = { height, pageH, blocks: [[top, bottom]], breaks: [y], heads: [{ top, bottom, end }] }, every number in CSS
  // px from the top of the flow:
  //   blocks: what must not be split (a cut strictly inside one is never taken while another cut fits).
  //   breaks: a new page must start at y (a sheet's end).
  //   heads: a table's header row (top..bottom) that repeats on a page starting inside its table (bottom <= from < end).
  // Returns [{ from, to, head }]: each page shows the flow from..to under its repeated header, if any (head = that { top, bottom }).
  // A block taller than a page is cut at the page's foot (nothing else fits). Pure: no DOM.
  function slices(o) {
    var height = Math.max(0, Number(o.height) || 0), pageH = Number(o.pageH) || PAGE.contentH;
    var blocks = (o.blocks || []).filter(function (b) { return b[1] > b[0]; });
    var breaks = (o.breaks || []).filter(function (y) { return y > 0 && y < height; }).sort(function (a, b) { return a - b; });
    var heads = o.heads || [];
    var cands = [height];
    blocks.forEach(function (b) { cands.push(b[0], b[1]); });
    cands = cands.filter(function (y) { return y > 0 && y <= height; }).sort(function (a, b) { return a - b; });
    function inside(y) { return blocks.some(function (b) { return b[0] < y && y < b[1]; }); }
    var out = [], from = 0, guard = 0;
    while (from < height && guard++ < 10000) {
      var head = null;
      heads.forEach(function (h) { if (!head && h.bottom <= from && from < h.end && h.bottom > h.top) head = { top: h.top, bottom: h.bottom }; });
      var room = pageH - (head ? head.bottom - head.top : 0);
      if (room < 1) { head = null; room = pageH; }   // a header as tall as a page is never repeated
      var limit = from + room, to = null;
      var nextBreak = breaks.filter(function (y) { return y > from; })[0];
      if (nextBreak !== undefined && nextBreak <= limit) to = nextBreak;
      else if (height <= limit) to = height;
      else {
        for (var i = cands.length - 1; i >= 0; i--) {
          var y = cands[i];
          if (y > limit || y <= from) continue;
          if (!inside(y)) { to = y; break; }
        }
        if (to === null) to = limit;
      }
      out.push({ from: from, to: to, head: head });
      from = to;
    }
    return out;
  }

  // The PDF's bytes: one Letter page (612 x 792 pt) per JPEG, each picture covering its whole page (the picture is the whole page,
  // margins included, drawn by lib/pdfview.js). pages = [{ jpeg: Uint8Array, w, h }] (w, h: the JPEG's pixels). PDF 1.4, no
  // compression but the JPEGs' own (DCTDecode), a cross-reference table with every object's byte offset. Pure: no DOM.
  function pdf(pages) {
    var parts = [], len = 0, offsets = [];
    function ascii(s) { var b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff; return b; }
    function put(x) { var b = typeof x === 'string' ? ascii(x) : x; parts.push(b); len += b.length; }
    function obj(n, body) { offsets[n] = len; put(n + ' 0 obj\n' + body + '\nendobj\n'); }
    var n = pages.length, kids = [];
    // objects: 1 catalog, 2 pages, then per page: page (3 + 3i), picture (4 + 3i), drawing (5 + 3i)
    for (var i = 0; i < n; i++) kids.push((3 + 3 * i) + ' 0 R');
    put('%PDF-1.4\n%âãÏÓ\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + n + ' >>');
    pages.forEach(function (p, i) {
      var pg = 3 + 3 * i, im = pg + 1, cs = pg + 2;
      obj(pg, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PAGE.ptW + ' ' + PAGE.ptH + '] /Resources << /XObject << /P0 ' + im + ' 0 R >> >> /Contents ' + cs + ' 0 R >>');
      offsets[im] = len;
      put(im + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + p.w + ' /Height ' + p.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.jpeg.length + ' >>\nstream\n');
      put(p.jpeg);
      put('\nendstream\nendobj\n');
      var draw = 'q ' + PAGE.ptW + ' 0 0 ' + PAGE.ptH + ' 0 0 cm /P0 Do Q';
      obj(cs, '<< /Length ' + draw.length + ' >>\nstream\n' + draw + '\nendstream');
    });
    var total = 3 + 3 * n, xref = len;
    var x = 'xref\n0 ' + total + '\n0000000000 65535 f \n';
    for (var k = 1; k < total; k++) x += ('0000000000' + offsets[k]).slice(-10) + ' 00000 n \n';
    put(x + 'trailer\n<< /Size ' + total + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    var out = new Uint8Array(len), at = 0;
    parts.forEach(function (b) { out.set(b, at); at += b.length; });
    return out;
  }

  return { PAGE: PAGE, slices: slices, pdf: pdf };
}));
