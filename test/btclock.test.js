// Buildertrend time clock import (lib/btclock.js). Fake names and times only.
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const B = require('../lib/btclock.js');

// A tiny .xlsx writer for the tests: deflated entries, a workbook pointing at its one sheet, shared strings and number cells.
function zip(files) {
  const parts = [], central = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, 'utf8'), data = zlib.deflateRawSync(raw), nm = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nm.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(8, 10);
    cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(raw.length, 24); cen.writeUInt16LE(nm.length, 28); cen.writeUInt32LE(at, 42);
    parts.push(local, nm, data); central.push(cen, nm);
    at += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, end]));
}
function xlsx(rows) {
  const strings = [], idx = {};
  const col = i => String.fromCharCode(65 + i);
  const sheetRows = rows.map((r, ri) => '<row r="' + (ri + 1) + '">' + r.map((v, ci) => {
    const ref = col(ci) + (ri + 1);
    if (typeof v === 'number') return '<c r="' + ref + '" s="1"><v>' + v + '</v></c>';
    if (!(v in idx)) { idx[v] = strings.length; strings.push(v); }
    return '<c r="' + ref + '" t="s"><v>' + idx[v] + '</v></c>';
  }).join('') + '</row>').join('');
  return zip({
    '[Content_Types].xml': '<Types/>',
    'xl/workbook.xml': '<workbook xmlns:r="x"><sheets><sheet name="Time Clock" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Type="ws" Target="worksheets/data.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst>' + strings.map(s => '<si><t>' + s.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</t></si>').join('') + '</sst>',
    'xl/worksheets/data.xml': '<worksheet><sheetData>' + sheetRows + '</sheetData></worksheet>'
  });
}
// Excel's date number for a wall-clock time.
function serial(ymd, h, m) { const p = ymd.split('-').map(Number); return (Date.UTC(p[0], p[1] - 1, p[2]) - Date.UTC(1899, 11, 30)) / 86400000 + (h * 60 + m) / 1440; }

const CREW = [{ id: 'c1', name: 'Pat Example' }, { id: 'c2', name: 'Sam Rivera Lopez' }, { id: 'c3', name: 'Jo Test' }];

test('times: text and Excel numbers read as wall clock', () => {
  assert.strictEqual(B.stampOf('12/5/2026 5:11:25 AM'), '2026-12-05T05:11:25');
  assert.strictEqual(B.stampOf('Sat, Dec 5, 2026 7:02 PM'), '2026-12-05T19:02:00');
  assert.strictEqual(B.stampOf('2026-12-05 12:30'), '2026-12-05T12:30:00');
  assert.strictEqual(B.stampOf('12/5/26 12:15 AM'), '2026-12-05T00:15:00');
  assert.strictEqual(B.stampOf(serial('2026-12-05', 19, 30)), '2026-12-05T19:30:00');
  assert.strictEqual(B.stampOf('7:30 PM', '12/5/2026'), '2026-12-05T19:30:00');
  assert.strictEqual(B.stampOf('12/5/2026'), null);
  assert.strictEqual(B.stampOf(''), null);
});

test('names: BT prefixes and stars come off', () => {
  assert.strictEqual(B.bareName('H2B - Luis (David) Rosiles Bucio'), 'Luis (David) Rosiles Bucio');
  assert.strictEqual(B.bareName('EO - Pat Example'), 'Pat Example');
  assert.strictEqual(B.bareName('*Ben Example'), 'Ben Example');
  assert.strictEqual(B.bareName('D - Jo Test'), 'Jo Test');
});

test('columns are found by header, wherever they sit', () => {
  const c = B.findColumns([['Time Clock Report'], [], ['Job', 'Cost Code', 'User', 'Clock In', 'Clock Out', 'Total Time']]);
  assert.deepStrictEqual([c.at, c.name, c.start, c.end, c.job], [2, 2, 3, 4, 0]);
  assert.strictEqual(B.findColumns([['Job', 'Hours'], ['x', 1]]), null);
});

test('an .xlsx export reads into entries', async () => {
  const buf = xlsx([
    ['Employee', 'Job', 'Clock In', 'Clock Out'],
    ['EO - Pat Example', 'S - Some Site', serial('2026-12-05', 19, 0), serial('2026-12-05', 23, 30)],
    ['H2B - Sam (Sammy) Rivera Lopez', 'T - Pre and Post Trip', '12/6/2026 6:00:00 PM', '12/6/2026 8:15:00 PM'],
    ['', '', '', '']
  ]);
  const rows = await B.readXlsx(buf);
  const r = B.entriesOf(rows);
  assert.deepStrictEqual(r.entries.map(e => [e.name, e.start, e.end]), [
    ['Pat Example', '2026-12-05T19:00:00', '2026-12-05T23:30:00'],
    ['Sam (Sammy) Rivera Lopez', '2026-12-06T18:00:00', '2026-12-06T20:15:00']
  ]);
  const viaFile = await B.readFile({ name: 'TimeClock (87).xlsx', arrayBuffer: async () => buf.buffer });
  assert.strictEqual(viaFile.entries.length, 2);
});

test('a .csv export reads too, with a separate date column and a time-only clock out past midnight', async () => {
  const csv = 'Date,User,Job,Time In,Time Out\r\n"12/5/2026","D - Jo Test","S - A, B",10:00 PM,1:30 AM\r\n';
  const r = await B.readFile({ name: 'TimeClock.csv', arrayBuffer: async () => new TextEncoder().encode(csv).buffer });
  assert.deepStrictEqual(r.entries.map(e => [e.name, e.job, e.start, e.end]), [['Jo Test', 'S - A, B', '2026-12-05T22:00:00', '2026-12-06T01:30:00']]);
  const bad = await B.readFile({ name: 'x.csv', arrayBuffer: async () => new TextEncoder().encode('a,b\n1,2\n').buffer });
  assert.strictEqual(bad.error, 'nocolumns');
});

test('only the crew is kept; a crew name two BT people fit is left out', () => {
  const e = (name) => ({ name, start: '2026-12-07T19:00:00', end: '2026-12-07T20:00:00' });
  const crew = CREW.concat([{ id: 'c4', name: 'Dee' }]);
  const r = B.keep([e('Pat Example'), e('Sam (Sammy) Rivera Lopez'), e('Office Person'), e('Dee One'), e('Dee Two')], crew);
  assert.deepStrictEqual(r.names, { 'Pat Example': 'c1', 'Sam (Sammy) Rivera Lopez': 'c2' });
  assert.deepStrictEqual(r.others, ['Dee One', 'Dee Two', 'Office Person']);
  assert.strictEqual(r.kept.length, 2);
});

test('the week: by work day, Saturday night split at midnight, open entries marked', () => {
  const kept = [
    { crew_id: 'c1', start: '2026-12-07T19:00:00', end: '2026-12-07T23:00:00' },   // Mon 4 h
    { crew_id: 'c1', start: '2026-12-08T01:00:00', end: '2026-12-08T03:30:00' },   // still Monday's night: 2.5 h on Mon
    { crew_id: 'c1', start: '2026-12-12T22:00:00', end: '2026-12-13T02:00:00' },   // Sat night: 2 h this week, 2 h next
    { crew_id: 'c2', start: '2026-12-05T23:00:00', end: '2026-12-06T03:00:00' },   // last Sat night: 3 h on this Sunday
    { crew_id: 'c3', start: '2026-12-09T19:00:00', end: null }
  ];
  const w = B.week(kept, '2026-12-06');
  assert.deepStrictEqual(w.c1.days, [null, 390, null, null, null, null, 120]);
  assert.strictEqual(w.c1.total, 510);
  assert.deepStrictEqual(w.c2.days, [180, null, null, null, null, null, null]);
  assert.strictEqual(w.c3.open, true);
  assert.strictEqual(w.c3.total, 0);
  const next = B.week(kept, '2026-12-13');
  assert.deepStrictEqual(next.c1.days, [120, null, null, null, null, null, null]);
  assert.deepStrictEqual(B.weeksIn(kept), ['2026-11-29', '2026-12-06']);
});

test('differs past 15 minutes', () => {
  assert.strictEqual(B.differs(480, 490), false);
  assert.strictEqual(B.differs(480, 500), true);
  assert.strictEqual(B.differs(null, 30), true);
  assert.strictEqual(B.differs(null, null), false);
});
