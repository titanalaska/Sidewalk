// lib/printpdf.js: where the pages are cut, and the PDF's bytes (Ben's iPhone, 12/8/26). Every expected value is worked on paper in
// the comment above it. Page box: 960 px of content a page (10 in at 96 px an inch, Letter less the half-inch margins).
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../lib/printpdf.js');

const cut = (o) => P.slices(Object.assign({ pageH: 960 }, o)).map((s) => [s.from, s.to, s.head ? [s.head.top, s.head.bottom] : null]);
const rows = (from, size, n) => Array.from({ length: n }, (_, i) => [from + i * size, from + (i + 1) * size]);

test('the page box is Letter at 96 px an inch with half-inch margins: 816 x 1056, 720 x 960 inside, 612 x 792 pt', () => {
  assert.deepEqual(P.PAGE, { w: 816, h: 1056, margin: 48, contentW: 720, contentH: 960, ptW: 612, ptH: 792 });
});

test('slices: a flow shorter than a page is one page', () => {
  assert.deepEqual(cut({ height: 500, blocks: rows(0, 100, 5) }), [[0, 500, null]]);
});

test('slices: a sheet break starts a new page even with room left', () => {
  // two sheets, 700 and 800 px: the break at 700 comes first (700 <= 960), the rest fits the next page
  assert.deepEqual(cut({ height: 1500, breaks: [700] }), [[0, 700, null], [700, 1500, null]]);
});

test('slices: sheet breaks given out of order are taken in order', () => {
  // three sheets of 700: breaks at 700 and 1400, handed over as [1400, 700]. Page 1: the first break after 0 is 700 (<= 960);
  // page 2 from 700: 1400 (<= 1660); page 3 from 1400: the end 2100 (<= 2360).
  assert.deepEqual(cut({ height: 2100, breaks: [1400, 700] }), [[0, 700, null], [700, 1400, null], [1400, 2100, null]]);
});

test('slices: an edge inside a bigger block is no place to cut', () => {
  // a site block 500..1200 holds a line 600..700. Page 1 may run to 960: 700 and 600 are edges but sit inside 500..1200, so the
  // cut is 500. Page 2 from 500 may run to 1460: the last edge outside every block is 1200. Page 3: 1200..1500.
  assert.deepEqual(cut({ height: 1500, blocks: [[0, 500], [500, 1200], [600, 700], [1200, 1500]] }),
    [[0, 500, null], [500, 1200, null], [1200, 1500, null]]);
});

test('slices: a page ends at the last row that fits whole, never inside a row', () => {
  // rows of 300 at 0, 300, 600, 900, 1200 (to 1500). Page 1 may run to 960: the last row edge at or under it is 900 (the row
  // 900..1200 would be cut). Page 2 from 900 may run to 1860, past the end: 900..1500.
  assert.deepEqual(cut({ height: 1500, blocks: rows(0, 300, 5) }), [[0, 900, null], [900, 1500, null]]);
});

test("slices: a table's header row repeats on each page the table runs onto, and takes its room", () => {
  // header 0..200 (the route band), then 10 rows of 200 from 200 to 2200; the table ends at 2200.
  // Page 1 (no repeat: it holds the header itself): to 960, the last row edge is 800.
  // Page 2 from 800 under the 200 px header: room 760, to 1560; last edge 1400 (without the header's room it would be 1600).
  // Page 3 from 1400: to 2160, last edge 2000. Page 4 from 2000: the end, 2200.
  const heads = [{ top: 0, bottom: 200, end: 2200 }];
  assert.deepEqual(cut({ height: 2200, blocks: [[0, 200]].concat(rows(200, 200, 10)), heads }),
    [[0, 800, null], [800, 1400, [0, 200]], [1400, 2000, [0, 200]], [2000, 2200, [0, 200]]]);
});

test('slices: a header repeats only inside its own table', () => {
  // table A: header 0..50, rows 50..1050 (5 of 200), ends 1050; then a sheet break at 1050; table B 1050..1500 (no header row given).
  // Page 1: to 960, last edge 850. Page 2 from 850 (inside A: header repeats, room 910, limit 1760): the break at 1050 comes first.
  // Page 3 from 1050: past A's end, no header: to the end 1500.
  const heads = [{ top: 0, bottom: 50, end: 1050 }];
  assert.deepEqual(cut({ height: 1500, blocks: [[0, 50]].concat(rows(50, 200, 5), rows(1050, 150, 3)), breaks: [1050], heads }),
    [[0, 850, null], [850, 1050, [0, 50]], [1050, 1500, null]]);
});

test('slices: a block taller than a page is cut at the page foot, the rest follows', () => {
  // one 2000 px block: nothing fits whole, so 0..960, 960..1920, 1920..2000
  assert.deepEqual(cut({ height: 2000, blocks: [[0, 2000]] }), [[0, 960, null], [960, 1920, null], [1920, 2000, null]]);
});

test('slices: a break exactly at the page foot is taken there', () => {
  // sheet 1's last block ends at 900, sheet 1 ends at 960 (the break), sheet 2's first block starts at 980. Page 1 may run to
  // 960: the break at 960 is taken. (No block edge sits at 960, so a cut at the last edge would give 900 and a third page.)
  // Page 2 from 960: the end 1500.
  assert.deepEqual(cut({ height: 1500, breaks: [960], blocks: [[0, 900], [980, 1500]] }), [[0, 960, null], [960, 1500, null]]);
});

test('slices: nothing to print is no page', () => {
  assert.deepEqual(cut({ height: 0 }), []);
});

// ---- the PDF ----
const ascii = (b) => Buffer.from(b).toString('latin1');
// two made-up "JPEGs": the writer copies their bytes as they are, it never opens them
const J1 = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
const J2 = Uint8Array.from([0xff, 0xd8, 9, 9, 0xff, 0xd9]);

test('pdf: one Letter page per picture, each picture covering its page', () => {
  const s = ascii(P.pdf([{ jpeg: J1, w: 1632, h: 2112 }, { jpeg: J2, w: 1632, h: 2112 }]));
  assert.ok(s.startsWith('%PDF-1.4\n'));
  assert.ok(s.endsWith('%%EOF\n'));
  assert.match(s, /\/Type \/Pages \/Kids \[3 0 R 6 0 R\] \/Count 2/);
  assert.equal(s.match(/\/Type \/Page /g).length, 2);
  assert.equal(s.match(/\/MediaBox \[0 0 612 792\]/g).length, 2);
  assert.equal(s.match(/\/Width 1632 \/Height 2112 \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/DCTDecode/g).length, 2);
  // each picture's Length is its own byte count (9 and 6) and its bytes follow as they are
  assert.match(s, /\/Length 9 >>\nstream\n\xff\xd8\xff\xe0\x01\x02\x03\xff\xd9\nendstream/);
  assert.match(s, /\/Length 6 >>\nstream\n\xff\xd8\t\t\xff\xd9\nendstream/);
  // the drawing scales the picture to the whole page: 612 x 792 pt from the corner; its Length is its own 29 bytes
  // ("q 612 0 0 792 0 0 cm /P0 Do Q": q + 612 + 0 + 0 + 792 + 0 + 0 + cm + /P0 + Do + Q = 1+3+1+1+3+1+1+2+3+2+1 = 19, plus 10 spaces)
  assert.equal(s.match(/\/Length 29 >>\nstream\nq 612 0 0 792 0 0 cm \/P0 Do Q\nendstream/g).length, 2);
});

test("pdf: the cross-reference table gives every object's true byte offset, and startxref points at it", () => {
  const b = P.pdf([{ jpeg: J1, w: 10, h: 20 }, { jpeg: J2, w: 10, h: 20 }]);
  const s = ascii(b);
  // 2 pages: objects 1..8 (catalog, pages, then page / picture / drawing twice) + the free object 0 = 9 entries
  const xrefAt = Number(s.match(/startxref\n(\d+)\n%%EOF\n$/)[1]);
  assert.equal(s.slice(xrefAt, xrefAt + 9), 'xref\n0 9\n');
  const lines = s.slice(xrefAt).split('\n').slice(2, 11);
  assert.equal(lines[0], '0000000000 65535 f ');
  for (let k = 1; k <= 8; k++) {
    assert.match(lines[k], /^\d{10} 00000 n $/);
    const at = Number(lines[k].slice(0, 10));
    assert.equal(s.slice(at, at + String(k).length + 6), k + ' 0 obj', 'object ' + k);
  }
  assert.match(s, /trailer\n<< \/Size 9 \/Root 1 0 R >>/);
});

test('pdf: no pages is still a well-formed file with Count 0', () => {
  const s = ascii(P.pdf([]));
  assert.match(s, /\/Count 0/);
  assert.match(s, /startxref\n\d+\n%%EOF\n$/);
});
