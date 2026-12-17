// iPhone print (Ben 12/8/26; proven on his iPhone 12/16/26): Chromium plays an iPhone's Home Screen app. An iPhone ignores
// window.print() there (navigator.standalone === true), so every print view makes a PDF and Print hands it to the Share screen
// (lib/pdfview.js). The Share screen here is the test's own: it records each call and reads the file it was handed.

// standalone: true = the Home Screen app, false = Android or a Safari tab. A computer has no such flag: leave homeScreen out.
const homeScreen = (page, v = true) => page.addInitScript((on) => {
  Object.defineProperty(Navigator.prototype, 'standalone', { configurable: true, get: () => on });
}, v);

// mode: 'ok' | 'hold' (the Share screen stays up until window.__releaseShare()) | 'abort' | 'notallowed' | 'fail' (any other refusal:
// a DataError) | 'noshare' (canShare false). window.__shareMode can be changed between taps.
// Each call: { name, type, size, title, active (the tap's activation when share was called), inTap, head (first 8 bytes), count (/Count) }.
// window.__sharedFile is the last file handed over; window.__pdfLines every text the line beside Print showed, in order.
const testShare = (page, mode = 'ok') => page.addInitScript((m) => {
  window.__shares = [];
  window.__shareMode = m;
  navigator.canShare = (d) => window.__shareMode !== 'noshare' && !!(d && d.files && d.files.length);
  navigator.share = (d) => {
    const f = d.files[0];
    window.__sharedFile = f;
    // inTap: called while the tap's own click is being handled. Chromium keeps a tap's permission about 5 s, so 'active' alone would
    // pass a share made after a real wait (making the PDF in the tap, a server read); an iPhone is stricter, so the tests ask for both.
    // A wait ends in a later task, where window.event is gone. (A bare Promise.resolve() does not: microtasks run inside the click's
    // own dispatch, window.event still set. Found by a planted bug 12/16/26.)
    const rec = { name: f.name, type: f.type, size: f.size, title: d.title, active: navigator.userActivation ? navigator.userActivation.isActive : null,
      inTap: !!(window.event && window.event.type === 'click') };
    window.__shares.push(rec);
    const held = window.__shareMode === 'hold' ? new Promise((r) => { window.__releaseShare = r; }) : null;
    return f.arrayBuffer().then((b) => {
      const t = Array.from(new Uint8Array(b), (x) => String.fromCharCode(x)).join('');
      rec.head = t.slice(0, 8);
      rec.count = Number((/\/Count (\d+)/.exec(t) || [])[1]);
      return held;
    }).then(() => {
      if (window.__shareMode === 'abort') throw new DOMException('Share canceled', 'AbortError');
      if (window.__shareMode === 'notallowed') throw new DOMException('The request is not allowed', 'NotAllowedError');
      if (window.__shareMode === 'fail') throw new DOMException('The file could not be shared', 'DataError');
    });
  };
  window.__pdfLines = [];
  new MutationObserver(() => {
    const l = document.getElementById('printpdf');
    if (l && window.__pdfLines[window.__pdfLines.length - 1] !== l.textContent) window.__pdfLines.push(l.textContent);
  }).observe(document, { subtree: true, childList: true, characterData: true });
}, mode);

const shares = (page) => page.evaluate(() => window.__shares);
const pdfLines = (page) => page.evaluate(() => window.__pdfLines);

// The pictures of the last shared PDF: each page is one JPEG (lib/printpdf.js), found by its start (FF D8) and end (FF D9) marks,
// decoded in the page. For each page: its size and how many of its pixels are strongly blue (b - r > 60), a site map's walks.
const sharedPages = (page) => page.evaluate(async () => {
  const b = new Uint8Array(await window.__sharedFile.arrayBuffer()), out = [];
  for (let i = 0; i < b.length - 1; i++) {
    if (b[i] !== 0xff || b[i + 1] !== 0xd8) continue;
    let j = i + 2;
    while (j < b.length - 1 && !(b[j] === 0xff && b[j + 1] === 0xd9)) j++;
    const bmp = await createImageBitmap(new Blob([b.slice(i, j + 2)], { type: 'image/jpeg' }));
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let blue = 0;
    for (let k = 0; k < d.length; k += 4) if (d[k + 2] - d[k] > 60) blue++;
    out.push({ w: c.width, h: c.height, blue });
    i = j + 1;
  }
  return out;
});

module.exports = { homeScreen, testShare, shares, pdfLines, sharedPages };
