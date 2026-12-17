// Print on an iPhone's Home Screen app (Ben, 12/8/26; proven on Ben's iPhone 12/16/26). Makes a PDF of a print view's pages on
// the phone itself: the pages are laid out in a hidden frame 720 px wide with the view's print css (its print-only rules
// switched on), measured, cut into pages (SnowPrintPdf.slices), each page drawn by the phone's own renderer (an SVG
// foreignObject picture) onto a canvas, the pictures drawn straight on top (Safari can leave a picture inside a foreignObject
// unpainted), then JPEG, then SnowPrintPdf.pdf. No network, no library. lib/pdfview.js decides when, and shares the file.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./printpdf'));
  else root.SnowPdfDraw = factory(root.SnowPrintPdf);
}(typeof self !== 'undefined' ? self : this, function (P) {
  'use strict';
  var PAGE = P.PAGE;
  var CLEAR = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

  // The paper every print view lands on, from app.css (test/pdfdraw.test.js holds the two to the same words): white, black,
  // 11pt Arial, and no page labels (app.css hides .printname in print). Read from here, not from app.css's own rules: a page
  // opened over file:// (every test) is refused app.css's cssRules, and the PDF must not be drawn differently in a test.
  var PAPER_CSS = '#printsheets { background: #fff; color: #000; font: 11pt/1.35 Arial, Helvetica, sans-serif; }\n' +
    '#printsheets .printname { display: none; }';
  // The paper's box: 720 px of content, its margins held inside (flow-root), nothing of the screen's card around it.
  var BOX_CSS = '#printsheets { display: flow-root; width: ' + PAGE.contentW + 'px; max-width: none; margin: 0; padding: 0; box-shadow: none; }';

  // Which rules come into the PDF's frame: every one written for the print area. The print-only prefix comes off (nothing in
  // the frame is body.printing); a rule for the app around the print area stays out.
  function keepSelector(sel) {
    var out = String(sel).split(',').map(function (s) { return s.trim().replace(/^body\.printing\s+/, ''); })
      .filter(function (s) { return /^#printsheets(?![\w-])/.test(s); });
    return out.length ? out.join(', ') : null;
  }
  function rulesText(rules, out) {
    Array.prototype.forEach.call(rules || [], function (r) {
      if (r.type === 1) { var sel = keepSelector(r.selectorText); if (sel) out.push(sel + ' { ' + r.style.cssText + ' }'); }
      else if (r.type === 4 && /\bprint\b/.test(r.media.mediaText) && !/\bnot\b/.test(r.media.mediaText)) rulesText(r.cssRules, out);
    });
    return out;
  }
  // The frame's css: the paper, then the view's own sheet (#printstyle, which every print view fills), then the box last.
  function printCss(sheet) {
    var out = [PAPER_CSS], rules = null;
    try { rules = sheet ? sheet.cssRules : null; } catch (e) { rules = null; }
    rulesText(rules, out);
    out.push(BOX_CSS);
    return out.join('\n');
  }

  var LEAF = /^(block|list-item|flex|grid|flow-root)$/;
  var INNER = /^(block|list-item|flex|grid|flow-root|table|table-row|table-row-group|table-header-group|table-footer-group|table-caption)$/;
  var BREAK = /^(page|always|left|right|recto|verso)$/;
  // Where the flow may be cut, in CSS px from its top: what must stay whole (break-inside: avoid, a table row, a block holding
  // no other block), the forced page breaks, the table headers that repeat, and the pictures.
  function measure(flow) {
    var win = flow.ownerDocument.defaultView, fr = flow.getBoundingClientRect();
    function box(el) { var r = el.getBoundingClientRect(); return { top: r.top - fr.top, bottom: r.bottom - fr.top, left: r.left - fr.left, width: r.width, height: r.height }; }
    var o = { height: fr.height, blocks: [], breaks: [], heads: [], pics: [] };
    Array.prototype.forEach.call(flow.querySelectorAll('*'), function (el, i) {
      var cs = win.getComputedStyle(el);
      if (cs.display === 'none') return;
      var b = box(el);
      var avoid = /^avoid/.test(cs.breakInside) || cs.pageBreakInside === 'avoid';
      var leaf = LEAF.test(cs.display) && !Array.prototype.some.call(el.children, function (c) { return INNER.test(win.getComputedStyle(c).display); });
      if (avoid || el.tagName === 'TR' || leaf) o.blocks.push([b.top, b.bottom]);
      if (BREAK.test(cs.breakAfter) || cs.pageBreakAfter === 'always') o.breaks.push(b.bottom);
      if (BREAK.test(cs.breakBefore) || cs.pageBreakBefore === 'always') o.breaks.push(b.top);
      if (cs.display === 'table-header-group') { var t = el.closest('table'); o.heads.push({ top: b.top, bottom: b.bottom, end: t ? box(t).bottom : b.bottom }); }
      if (el.tagName === 'IMG') o.pics.push({ el: el, i: i, box: b, cs: cs });
    });
    return o;
  }

  // Where a picture's pixels land inside its box (its content box, object-fit contain or fill), in flow px.
  function fitBox(p) {
    var cs = p.cs, b = p.box, n = function (v) { return parseFloat(v) || 0; };
    var x = b.left + n(cs.borderLeftWidth) + n(cs.paddingLeft), y = b.top + n(cs.borderTopWidth) + n(cs.paddingTop);
    var w = b.width - n(cs.borderLeftWidth) - n(cs.paddingLeft) - n(cs.borderRightWidth) - n(cs.paddingRight);
    var h = b.height - n(cs.borderTopWidth) - n(cs.paddingTop) - n(cs.borderBottomWidth) - n(cs.paddingBottom);
    var nw = p.el.naturalWidth, nh = p.el.naturalHeight;
    if (cs.objectFit === 'contain' && nw && nh) {
      var k = Math.min(w / nw, h / nh), dw = nw * k, dh = nh * k;
      return { x: x + (w - dw) / 2, y: y + (h - dh) / 2, w: dw, h: dh };
    }
    return { x: x, y: y, w: w, h: h };
  }

  function xmlText(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  // One page as an SVG picture: the repeated header's window (if any), then the page's own window on the flow. A window is
  // cut at its top and foot only: what runs past the 720 px into the margin (a full-width picture's border) prints, as on paper.
  function svgFor(flowXml, css, s) {
    var M = PAGE.margin, hh = s.head ? s.head.bottom - s.head.top : 0;
    function win(top, from, h) {
      return '<div style="position:absolute;left:0;top:' + top + 'px;width:' + PAGE.w + 'px;height:' + h + 'px;overflow:hidden">' +
        '<div style="position:absolute;left:' + M + 'px;top:' + (-from) + 'px;width:' + PAGE.contentW + 'px">' + flowXml + '</div></div>';
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + PAGE.w + '" height="' + PAGE.h + '">' +
      '<foreignObject x="0" y="0" width="' + PAGE.w + '" height="' + PAGE.h + '">' +
      '<div xmlns="http://www.w3.org/1999/xhtml" style="position:relative;width:' + PAGE.w + 'px;height:' + PAGE.h + 'px;background:#fff;overflow:hidden">' +
      '<style>' + xmlText(css) + '</style>' + (s.head ? win(M, s.head.top, hh) : '') + win(M + hh, s.from, s.to - s.from) +
      '</div></foreignObject></svg>';
  }
  function loadPicture(src) {
    return new Promise(function (ok, bad) {
      var im = new Image();
      im.onload = function () { ok(im); };
      im.onerror = function () { bad(new Error('The page picture could not be drawn.')); };
      im.src = src;
    });
  }
  function drawPics(g, pics, top, from, h) {
    g.save(); g.beginPath(); g.rect(0, top, PAGE.w, h); g.clip();
    pics.forEach(function (p) { var f = p.fit; if (f.y + f.h > from && f.y < from + h) g.drawImage(p.el, PAGE.margin + f.x, top + f.y - from, f.w, f.h); });
    g.restore();
  }
  // A page that came out white (Safari sometimes paints a foreignObject picture late): looked at 8 times smaller.
  function blank(c) {
    var t = c.ownerDocument.createElement('canvas'); t.width = Math.round(c.width / 8); t.height = Math.round(c.height / 8);
    var g = t.getContext('2d'); g.drawImage(c, 0, 0, t.width, t.height);
    var d = g.getImageData(0, 0, t.width, t.height).data;
    for (var i = 0; i < d.length; i += 4) if (d[i] < 240 || d[i + 1] < 240 || d[i + 2] < 240) return false;
    return true;
  }
  function wait(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }

  // src: the live #printsheets. opts: { name, scale (2 = 192 px an inch), quality (JPEG), onPage(i, n), stopped() }.
  // Resolves { file (application/pdf), pages, bytes, jpegs (the page pictures) }, or null when stopped() turned true on the
  // way (the view was closed); rejects when a page cannot be drawn. The hidden frame is gone either way.
  async function make(src, opts) {
    opts = opts || {};
    var stopped = opts.stopped || function () { return false; };
    var doc0 = src.ownerDocument, style = doc0.getElementById('printstyle');
    var css = printCss(style && style.sheet);
    var ifr = doc0.createElement('iframe');
    ifr.setAttribute('aria-hidden', 'true'); ifr.tabIndex = -1;
    ifr.style.cssText = 'position:fixed;left:-10000px;top:0;width:' + PAGE.contentW + 'px;height:2000px;border:0;visibility:hidden';
    doc0.body.appendChild(ifr);
    try {
      var doc = ifr.contentDocument;
      doc.open();
      doc.write('<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#fff}</style><style>' + css + '</style></head><body>' + src.outerHTML + '</body></html>');
      doc.close();
      var flow = doc.getElementById('printsheets');
      await Promise.all(Array.prototype.map.call(flow.querySelectorAll('img'), function (im) { return im.decode ? im.decode().catch(function () {}) : null; }));
      if (doc.fonts && doc.fonts.ready) await doc.fonts.ready;
      if (stopped()) return null;
      var m = measure(flow);
      var cuts = P.slices({ height: m.height, pageH: PAGE.contentH, blocks: m.blocks, breaks: m.breaks, heads: m.heads });
      var pics = m.pics.map(function (p) { return { el: p.el, fit: fitBox(p) }; });
      // the page picture keeps each picture's box (its size fixed, a clear pixel inside); the pixels are drawn on top
      var clone = flow.cloneNode(true), all = clone.querySelectorAll('*');
      m.pics.forEach(function (p) {
        var c = all[p.i];
        c.style.boxSizing = 'border-box'; c.style.width = p.box.width + 'px'; c.style.height = p.box.height + 'px';
        c.setAttribute('src', CLEAR); c.removeAttribute('srcset');
      });
      var flowXml = new XMLSerializer().serializeToString(clone);
      // one canvas for every page: a whole storm of sheets never holds more than one page's pixels at a time
      var k = opts.scale || 2, c = doc0.createElement('canvas');
      c.width = PAGE.w * k; c.height = PAGE.h * k;
      var g = c.getContext('2d'), out = [];
      for (var i = 0; i < cuts.length; i++) {
        if (stopped()) return null;
        var s = cuts[i], url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgFor(flowXml, css, s));
        for (var tries = 0; ; tries++) {
          var pic = await loadPicture(url);
          g.setTransform(k, 0, 0, k, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, PAGE.w, PAGE.h);
          g.drawImage(pic, 0, 0, PAGE.w, PAGE.h);
          if (!blank(c)) break;
          if (tries >= 2) throw new Error('Page ' + (i + 1) + ' came out blank.');
          await wait(80);
        }
        var hh = s.head ? s.head.bottom - s.head.top : 0;
        if (s.head) drawPics(g, pics, PAGE.margin, s.head.top, hh);
        drawPics(g, pics, PAGE.margin + hh, s.from, s.to - s.from);
        var jpeg = await new Promise(function (ok, bad) { c.toBlob(function (b) { if (b) ok(b); else bad(new Error('The page could not be made a JPEG.')); }, 'image/jpeg', opts.quality || 0.85); });
        out.push({ jpeg: new Uint8Array(await jpeg.arrayBuffer()), w: c.width, h: c.height, blob: jpeg });
        if (opts.onPage) opts.onPage(i + 1, cuts.length);
      }
      if (stopped()) return null;
      var bytes = P.pdf(out);
      return { file: new File([bytes], opts.name || 'print.pdf', { type: 'application/pdf' }), pages: out.length, bytes: bytes.length, jpegs: out.map(function (p) { return p.blob; }) };
    } finally { ifr.remove(); }
  }

  return { PAPER_CSS: PAPER_CSS, keepSelector: keepSelector, printCss: printCss, measure: measure, fitBox: fitBox, svgFor: svgFor, make: make };
}));
