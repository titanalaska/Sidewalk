// iPhone print (12/16/26): lib/pdfdraw.js in a real browser. Each test sets a bare page holding a #printsheets of
// fixed-size blocks and a #printstyle with their css, so every number below is worked on paper, not read back.
// The paper (lib/printpdf.js PAGE): 816 x 1056 CSS px, a 48 px margin, so 720 x 960 of content; drawn at scale 2.
const { test, expect } = require('./no-real-weather.js');
const path = require('path');

const LIB = (f) => path.resolve(__dirname, '..', 'lib', f);

async function load(page, css, body) {
  await page.setContent('<!DOCTYPE html><html><head><meta charset="utf-8"><style id="printstyle">' + css + '</style></head>' +
    '<body><div id="printsheets">' + body + '</div></body></html>');
  await page.addScriptTag({ path: LIB('printpdf.js') });
  await page.addScriptTag({ path: LIB('pdfdraw.js') });
}
const measured = (page) => page.evaluate(() => {
  const m = SnowPdfDraw.measure(document.getElementById('printsheets'));
  return { height: m.height, blocks: m.blocks, breaks: m.breaks, heads: m.heads };
});

// A table: a 40 px head row, then 30 rows of 40 px = 40 + 1200 = 1240 px tall.
const TABLE_CSS = '#printsheets table { border-collapse: collapse; width: 100%; } ' +
  '#printsheets th, #printsheets td { padding: 0; border: 0; height: 40px; font-size: 10px; } ' +
  '#printsheets th { background: rgb(255, 0, 0); }';
const TABLE = '<table><thead><tr><th>Head</th></tr></thead><tbody>' +
  Array.from({ length: 30 }, (_, i) => '<tr><td>Row ' + (i + 1) + '</td></tr>').join('') + '</tbody></table>';

// What a made PDF says: its page count, the first bytes, and a pixel of a page's JPEG (decoded in the page).
const madeTable = (page) => page.evaluate(async () => {
  const r = await SnowPdfDraw.make(document.getElementById('printsheets'), { name: 'Test.pdf' });
  const bytes = new Uint8Array(await r.file.arrayBuffer());
  const text = Array.from(bytes, (b) => String.fromCharCode(b)).join('');
  const px = async (n, x, y) => {
    const bm = await createImageBitmap(r.jpegs[n]);
    const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height;
    const g = c.getContext('2d'); g.drawImage(bm, 0, 0);
    return Array.from(g.getImageData(x, y, 1, 1).data.slice(0, 3));
  };
  return {
    pages: r.pages, name: r.file.name, type: r.file.type, head: text.slice(0, 8), count: (/\/Count (\d+)/.exec(text) || [])[1],
    size: [ (await createImageBitmap(r.jpegs[0])).width, (await createImageBitmap(r.jpegs[0])).height ],
    // page 2, 20 px into the repeated head: y = 2 * (48 + 20) = 136; 20 px into the first body row under it: 2 * (48 + 40 + 20) = 216
    headOn2: await px(1, 100, 136), rowOn2: await px(1, 100, 216),
  };
});
const near = (got, want, by) => got.every((v, i) => Math.abs(v - want[i]) <= by);

test('measure: blocks that must stay whole, in px from the top of the print area', async ({ page }) => {
  // four 300 px blocks that avoid a break inside: 0-300, 300-600, 600-900, 900-1200
  await load(page, '#printsheets .b { height: 300px; break-inside: avoid; }', '<div class="b"></div>'.repeat(4));
  expect(await measured(page)).toEqual({ height: 1200, blocks: [[0, 300], [300, 600], [600, 900], [900, 1200]], breaks: [], heads: [] });
});

test('measure: a sheet that breaks after itself gives a forced break at its foot', async ({ page }) => {
  // a 500 px sheet then a 200 px line: the break at 500; both are blocks with nothing inside (0-500, 500-700)
  await load(page, '#printsheets .sheet { height: 500px; break-after: page; } #printsheets .line { height: 200px; }',
    '<div class="sheet"></div><div class="line"></div>');
  expect(await measured(page)).toEqual({ height: 700, blocks: [[0, 500], [500, 700]], breaks: [500], heads: [] });
});

test('measure: a table head repeats down to the foot of its table; every row stays whole', async ({ page }) => {
  await load(page, TABLE_CSS, TABLE);
  const m = await measured(page);
  expect(m.height).toBe(1240);
  expect(m.heads).toEqual([{ top: 0, bottom: 40, end: 1240 }]);
  // 31 rows of 40 px: the head row 0-40, then 40-80 ... 1200-1240
  expect(m.blocks).toEqual(Array.from({ length: 31 }, (_, i) => [i * 40, i * 40 + 40]));
});

test('make: the table becomes a 2-page PDF with its head drawn once on top of page 2', async ({ page }) => {
  await load(page, TABLE_CSS, TABLE);
  const r = await madeTable(page);
  // On paper: page 1 = 0-960 (960 = 40 + 23 rows, a row edge). Page 2 starts at 960 under the repeated head (40 px):
  // room 960 - 40 = 920, and 960 + 920 = 1880 is past the foot (1240), so page 2 = 960-1240. Two pages.
  expect(r.pages).toBe(2);
  expect(r.count).toBe('2');
  expect(r.name).toBe('Test.pdf');
  expect(r.type).toBe('application/pdf');
  expect(r.head).toBe('%PDF-1.4');
  // scale 2: 816 x 1056 px pages drawn at 1632 x 2112
  expect(r.size).toEqual([1632, 2112]);
  expect(near(r.headOn2, [255, 0, 0], 30)).toBe(true);
  // under the head on page 2 is row 24 (960-1000), white: the head is drawn once, not twice down the page
  expect(near(r.rowOn2, [255, 255, 255], 30)).toBe(true);
});

test('make: a full-width picture keeps its right border, and its pixels are drawn', async ({ page }) => {
  // width 100% of 720 plus a 1 px border each side = 722 px: the box runs from page x 48 to 770, its right border at 769-770.
  // On paper the border prints in the margin; the page's window must clip at top and foot only, never at the sides.
  await load(page, '#printsheets .pic { display: block; width: 100%; height: 200px; border: 1px solid #000; }', '<img class="pic" alt="">');
  const r = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 300; c.height = 100;
    const g = c.getContext('2d'); g.fillStyle = 'rgb(0, 160, 0)'; g.fillRect(0, 0, 300, 100);
    const im = document.querySelector('.pic'); im.src = c.toDataURL('image/png'); await im.decode();
    const out = await SnowPdfDraw.make(document.getElementById('printsheets'), { name: 'Pic.pdf' });
    const bm = await createImageBitmap(out.jpegs[0]);
    const k = document.createElement('canvas'); k.width = bm.width; k.height = bm.height;
    const kg = k.getContext('2d'); kg.drawImage(bm, 0, 0);
    const at = (x, y) => Array.from(kg.getImageData(x, y, 1, 1).data.slice(0, 3));
    // the picture's middle row: page y 48 + 1 + 100 = 149, at scale 2 = 298
    return { border: [at(1538, 298), at(1539, 298)], past: at(1546, 298), inside: at(2 * (48 + 360), 298) };
  });
  // the right border (page x 769, canvas 1538-1539): dark
  expect(Math.min(...r.border.map((p) => Math.max(...p)))).toBeLessThan(80);
  // past it (page x 773): white paper
  expect(near(r.past, [255, 255, 255], 30)).toBe(true);
  // inside the box: the picture's green, drawn straight onto the page
  expect(near(r.inside, [0, 160, 0], 40)).toBe(true);
});

test('make: stopped after the first page resolves null and leaves no frame behind', async ({ page }) => {
  // six 400 px blocks = 2400 px. On paper: page 1 cuts at 800 (1200 would split the third block), page 2 at 1600, page 3 to 2400.
  await load(page, '#printsheets .b { height: 400px; break-inside: avoid; box-sizing: border-box; border-top: 4px solid #000; }', '<div class="b">Block</div>'.repeat(6));
  const r = await page.evaluate(async () => {
    const src = document.getElementById('printsheets');
    const whole = await SnowPdfDraw.make(src, { name: 'All.pdf' });
    let drawn = 0;
    const cut = await SnowPdfDraw.make(src, { name: 'Cut.pdf', onPage: () => { drawn++; }, stopped: () => drawn >= 1 });
    return { whole: whole.pages, cut: cut, drawn: drawn, frames: document.querySelectorAll('iframe').length };
  });
  expect(r.whole).toBe(3);
  expect(r.cut).toBe(null);
  expect(r.drawn).toBe(1);
  expect(r.frames).toBe(0);
});
