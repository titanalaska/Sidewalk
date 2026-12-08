(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./time'), require('./clock'), require('./hours'));
  else root.CrewBtClock = factory(root.CrewTime, root.CrewClock, root.CrewHours);
})(this, function (T, K, H) {
  'use strict';

  // Buildertrend's time clock beside Shovel Command's taps on the Hours screen (Matt, 12/8/26, asked "both": BT is what payroll pays).
  // Nothing here talks to Buildertrend. Matt exports the time clock from BT (an .xlsx or .csv, "TimeClock (87).xlsx" and the like) and
  // picks the file on the Hours screen; it is read on the phone, and only the crew's own entries are kept, on that phone.
  //
  // The file: one row per clock entry. Each row has the person ("H2B - Luis (David) Rosiles Bucio", "EO - Matt Walsh", "*Ben
  // Aumavae": BT puts a group prefix or a * in front), the job, and the clock in and clock out. Its columns are found by their
  // headers, not their places, so a column moved or added in BT does not break it. Times come as text ("12/5/2026 5:11:25 AM",
  // "Dec 5, 2026 5:11 AM", "2026-12-05 05:11") or as Excel date numbers, with the date in the clock in cell or in a Date column.
  //
  // An entry counts the same way a Shovel Command shift does (lib/hours.js): on the work day it started in (before 9 AM is still the
  // night before), and the week's edges are midnight Saturday night, so a Saturday night entry is split there.
  // A person's day differs when Buildertrend and Shovel Command are more than 15 minutes apart (my default line).

  var DIFF_LINE = 15;

  // ---------------------------------------------------------------- files
  function bytesOf(buf) { return buf instanceof Uint8Array ? buf : new Uint8Array(buf); }
  function u16(b, i) { return b[i] | (b[i + 1] << 8); }
  function u32(b, i) { return (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)) + b[i + 3] * 16777216; }
  function utf8(b) { return new TextDecoder('utf-8').decode(b); }

  // The files inside a zip (an .xlsx is one): name -> async () => bytes. Stored and deflated entries only, which is what Excel writes.
  function unzip(buf) {
    var b = bytesOf(buf), end = -1;
    for (var i = b.length - 22; i >= Math.max(0, b.length - 65558); i--) { if (u32(b, i) === 0x06054b50) { end = i; break; } }
    if (end < 0) return null;
    var count = u16(b, end + 10), at = u32(b, end + 16), out = {};
    for (var k = 0; k < count; k++) {
      if (u32(b, at) !== 0x02014b50) return null;
      var method = u16(b, at + 10), size = u32(b, at + 20), nameLen = u16(b, at + 28), extra = u16(b, at + 30), note = u16(b, at + 32);
      var local = u32(b, at + 42), name = utf8(b.subarray(at + 46, at + 46 + nameLen));
      var dataAt = local + 30 + u16(b, local + 26) + u16(b, local + 28);
      out[name] = entryReader(b.subarray(dataAt, dataAt + size), method);
      at += 46 + nameLen + extra + note;
    }
    return out;
  }
  function entryReader(data, method) {
    return async function () {
      if (method === 0) return data;
      if (method !== 8 || typeof DecompressionStream === 'undefined') throw new Error('unzip');
      var s = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(s).arrayBuffer());
    };
  }

  function unxml(s) {
    return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(Number(n)); })
      .replace(/&#x([0-9a-f]+);/gi, function (m, n) { return String.fromCharCode(parseInt(n, 16)); })
      .replace(/&amp;/g, '&');
  }
  function textOf(xml) {   // every <t> inside one string item or inline string, run together
    var out = '', re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, m;
    while ((m = re.exec(xml))) out += unxml(m[1]);
    return out;
  }
  function colIndex(ref) {
    var m = /^([A-Z]+)/.exec(ref || ''), n = 0;
    if (!m) return -1;
    for (var i = 0; i < m[1].length; i++) n = n * 26 + (m[1].charCodeAt(i) - 64);
    return n - 1;
  }

  // The first sheet of an .xlsx as rows of cells (strings, or numbers for number cells).
  async function readXlsx(buf) {
    var z = unzip(buf);
    if (!z) return null;
    async function text(name) { return z[name] ? utf8(await z[name]()) : ''; }
    var sheet = 'xl/worksheets/sheet1.xml';
    var wb = await text('xl/workbook.xml'), rels = await text('xl/_rels/workbook.xml.rels');
    var first = /<sheet\b[^>]*\br:id="([^"]+)"/.exec(wb) || /<sheet\b[^>]*\bid="([^"]+)"/.exec(wb);
    if (first) {
      var rel = new RegExp('<Relationship\\b[^>]*\\bId="' + first[1] + '"[^>]*>').exec(rels);
      var target = rel && /\bTarget="([^"]+)"/.exec(rel[0]);
      if (target) sheet = target[1].charAt(0) === '/' ? target[1].slice(1) : 'xl/' + target[1].replace(/^\.\//, '');
    }
    if (!z[sheet]) return null;
    var shared = [], ss = await text('xl/sharedStrings.xml'), si = /<si>([\s\S]*?)<\/si>/g, m;
    while ((m = si.exec(ss))) shared.push(textOf(m[1]));
    var xml = await text(sheet), rows = [], rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g, r;
    while ((r = rowRe.exec(xml))) {
      var row = [], cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, c;
      while ((c = cellRe.exec(r[1]))) {
        var attrs = c[1], inner = c[2] || '';
        var ref = /\br="([A-Z]+\d+)"/.exec(attrs), type = /\bt="([^"]+)"/.exec(attrs);
        var idx = ref ? colIndex(ref[1]) : row.length, v = /<v>([\s\S]*?)<\/v>/.exec(inner), val = '';
        type = type ? type[1] : 'n';
        if (type === 's') val = v ? (shared[Number(v[1])] || '') : '';
        else if (type === 'inlineStr') val = textOf(inner);
        else if (type === 'str' || type === 'e') val = v ? unxml(v[1]) : '';
        else if (type === 'b') val = v ? String(v[1] === '1') : '';
        else val = v && v[1] !== '' && isFinite(Number(v[1])) ? Number(v[1]) : '';
        while (row.length < idx) row.push('');
        row[idx] = val;
      }
      rows.push(row);
    }
    return rows;
  }

  // A .csv as rows (quotes, doubled quotes, commas and line breaks inside quotes).
  function readCsv(text) {
    text = String(text).replace(/^﻿/, '');
    var rows = [], row = [], cell = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  // ---------------------------------------------------------------- columns and times
  function norm(s) { return String(s === undefined || s === null ? '' : s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  var COLS = {
    name: function (h) { return !/\bjob\b|\bproject\b|\bcost\b|\bcode\b/.test(h) && /^(employee|user|name|worker|person|full name|employee name|user name|team member|crew member)$/.test(h); },
    nameLoose: function (h) { return !/\bjob\b|\bproject\b|\bcost\b|\bcode\b|\bapprov/.test(h) && /\b(employee|user|worker)\b/.test(h); },
    start: function (h) { return /^(clock ?in|clocked in|time ?in|punch ?in|start|start time|in|clock in time|clock in date)$/.test(h) || /\bclock ?in\b|\btime in\b|\bpunch in\b/.test(h); },
    end: function (h) { return /^(clock ?out|clocked out|time ?out|punch ?out|end|end time|out|clock out time|clock out date)$/.test(h) || /\bclock ?out\b|\btime out\b|\bpunch out\b/.test(h); },
    date: function (h) { return /^(date|shift date|work date|day)$/.test(h); },
    job: function (h) { return /^(job|job name|project|jobsite|job site)$/.test(h); }
  };
  // The header row (in the first 20 rows) and where its columns are: { at, name, start, end, date, job } (-1 where missing).
  function findColumns(rows) {
    for (var r = 0; r < Math.min(rows.length, 20); r++) {
      var hs = (rows[r] || []).map(norm), got = { at: r, name: -1, start: -1, end: -1, date: -1, job: -1 };
      hs.forEach(function (h, i) {
        if (got.name < 0 && COLS.name(h)) got.name = i;
        if (got.start < 0 && COLS.start(h)) got.start = i;
        if (got.end < 0 && COLS.end(h)) got.end = i;
        if (got.date < 0 && COLS.date(h)) got.date = i;
        if (got.job < 0 && COLS.job(h)) got.job = i;
      });
      if (got.name < 0) hs.forEach(function (h, i) { if (got.name < 0 && COLS.nameLoose(h)) got.name = i; });
      if (got.name >= 0 && got.start >= 0 && got.end >= 0) return got;
    }
    return null;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  var MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  // { ymd, hm } from one cell: an Excel date number, or text. Either part can be missing (a time-only cell, a date-only cell).
  function partsOf(v) {
    var out = { ymd: null, hm: null };
    if (typeof v === 'number' && isFinite(v)) {
      var whole = Math.floor(v), frac = v - whole;
      if (whole > 20000) out.ymd = new Date(Date.UTC(1899, 11, 30 + whole)).toISOString().slice(0, 10);
      var secs = Math.round(frac * 86400);
      if (frac > 0 || whole > 20000) out.hm = pad(Math.floor(secs / 3600) % 24) + ':' + pad(Math.floor(secs / 60) % 60) + ':' + pad(secs % 60);
      if (whole <= 20000 && frac === 0 && v !== 0) out.hm = null;
      return out;
    }
    var s = String(v === undefined || v === null ? '' : v).trim(), m;
    if (!s) return out;
    if ((m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) out.ymd = m[1] + '-' + pad(+m[2]) + '-' + pad(+m[3]);
    else if ((m = /\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/.exec(s))) out.ymd = (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + pad(+m[1]) + '-' + pad(+m[2]);
    else if ((m = /\b([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})\b/.exec(s)) && MON[m[1].toLowerCase()]) out.ymd = m[3] + '-' + pad(MON[m[1].toLowerCase()]) + '-' + pad(+m[2]);
    var rest = out.ymd ? s.replace(m[0], ' ') : s;
    if ((m = /\b(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp])?\.?\s*[Mm]?\b/.exec(rest))) {
      var h = +m[1];
      if (m[4]) { var pm = m[4].toLowerCase() === 'p'; if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
      if (h < 24 && +m[2] < 60) out.hm = pad(h) + ':' + m[2] + ':' + (m[3] || '00');
    }
    return out;
  }
  // A local wall-clock stamp 'YYYY-MM-DDTHH:MM:SS' (no offset: BT's file has none, and K.minutes counts wall-clock minutes then).
  function stampOf(v, dateCell) {
    var p = partsOf(v);
    if (!p.hm) return null;
    var ymd = p.ymd || (dateCell !== undefined ? partsOf(dateCell).ymd : null);
    return ymd && H.isYmd(ymd) ? ymd + 'T' + p.hm : null;
  }

  // "H2B - Luis (David) Rosiles Bucio" -> "Luis (David) Rosiles Bucio"; "*Ben Aumavae" -> "Ben Aumavae".
  function bareName(s) { return String(s || '').replace(/^\s*\*+\s*/, '').replace(/^[A-Za-z0-9]{1,4}\s+-\s+/, '').replace(/\s+/g, ' ').trim(); }
  function words(s) { return norm(String(s || '').normalize ? String(s).normalize('NFD').replace(/[̀-ͯ]/g, '') : s).split(' ').filter(Boolean); }

  // The file's rows -> { entries: [{ name, start, end, job }], skipped } or { error }.
  function entriesOf(rows) {
    var c = findColumns(rows || []);
    if (!c) return { error: 'nocolumns' };
    var out = [], skipped = 0;
    for (var r = c.at + 1; r < rows.length; r++) {
      var row = rows[r] || [], who = bareName(row[c.name]);
      if (!who) continue;
      var dateCell = c.date >= 0 ? row[c.date] : undefined;
      var start = stampOf(row[c.start], dateCell), end = stampOf(row[c.end], dateCell);
      if (!start) { skipped++; continue; }
      if (end && !partsOf(row[c.end]).ymd && end < start) end = H.addDays(end.slice(0, 10), 1) + end.slice(10);   // a time-only out past midnight
      out.push({ name: who, start: start, end: end, job: c.job >= 0 ? String(row[c.job] || '') : '' });
    }
    return { entries: out, skipped: skipped };
  }

  // ---------------------------------------------------------------- names
  // Which crew member a BT name is. Every word of the crew name must be in the BT name (its words in brackets count:
  // "Luis (David) Rosiles Bucio" is "David Rosiles" too). When more than one crew member fits, the one whose name is the whole BT
  // name wins; otherwise the BT name stays unmatched rather than guessed.
  function matcher(crew) {
    var list = (crew || []).filter(function (w) { return w && w.name; }).map(function (w) { return { id: w.id, words: words(bareName(w.name)), full: words(bareName(w.name)).join(' ') }; })
      .filter(function (w) { return w.words.length; });
    var memo = {};
    return function (btName) {
      if (Object.prototype.hasOwnProperty.call(memo, btName)) return memo[btName];
      var ws = words(btName), full = ws.join(' ');
      var fits = list.filter(function (w) { return w.words.every(function (x) { return ws.indexOf(x) !== -1; }); });
      if (fits.length > 1) fits = fits.filter(function (w) { return w.full === full; });
      return (memo[btName] = fits.length === 1 ? fits[0].id : null);
    };
  }

  // What is kept on the phone: the crew's own entries, each with its crew id. { kept: [{ crew_id, name, start, end }], names, others }
  // names: BT name -> crew id; others: the BT names not on the crew list (the rest of the company, or a name too unlike).
  // A crew member that two different BT names fit (a crew card that says only "David") gets neither, unless one is the whole name.
  function keep(entries, crew) {
    var who = matcher(crew), byId = {}, names = {}, others = {};
    (entries || []).forEach(function (e) {
      var id = who(e.name);
      if (id === null || id === undefined) { others[e.name] = true; return; }
      var k = String(id);
      (byId[k] = byId[k] || {})[e.name] = id;
    });
    var full = {};
    (crew || []).forEach(function (w) { if (w && w.name) full[String(w.id)] = words(bareName(w.name)).join(' '); });
    Object.keys(byId).forEach(function (k) {
      var bt = Object.keys(byId[k]);
      if (bt.length > 1) {
        var exact = bt.filter(function (n) { return words(n).join(' ') === full[k]; });
        bt.forEach(function (n) { if (exact.length !== 1 || n !== exact[0]) others[n] = true; });
        bt = exact.length === 1 ? exact : [];
      }
      bt.forEach(function (n) { names[n] = byId[k][n]; });
    });
    var kept = (entries || []).filter(function (e) { return Object.prototype.hasOwnProperty.call(names, e.name); })
      .map(function (e) { return { crew_id: names[e.name], name: e.name, start: e.start, end: e.end }; });
    return { kept: kept, names: names, others: Object.keys(others).sort() };
  }

  // ---------------------------------------------------------------- the week
  function midnight(ymd) { return [ymd, '00:00'].join('T'); }
  // The kept entries for one week: crew id -> { days: [7 minutes or null], total, open, entries, list: [{ start, end, minutes, day }] }
  function week(kept, weekStart) {
    var ds = H.days(weekStart), lo = midnight(weekStart), hi = midnight(H.addDays(weekStart, 7)), out = {};
    (kept || []).forEach(function (e) {
      if (!e.start) return;
      var key = String(e.crew_id), p = out[key];
      function get() {
        if (!p) p = out[key] = { crew_id: e.crew_id, days: [null, null, null, null, null, null, null], total: 0, open: false, entries: 0, list: [] };
        return p;
      }
      if (!e.end) {   // still clocked in at export (or never clocked out): counts nothing, marked
        if (K.minutes(lo, e.start) !== null && K.minutes(e.start, hi) !== null) { get().open = true; p.list.push({ start: e.start, end: null, minutes: 0, day: Math.max(0, ds.indexOf(T.shiftDate(e.start))) }); }
        return;
      }
      var full = K.minutes(e.start, e.end);
      if (full === null) return;
      var front = K.minutes(e.start, lo), tail = K.minutes(hi, e.end);
      var n = full - (front !== null ? front : 0) - (tail !== null ? tail : 0);
      if (n <= 0) return;
      n = Math.min(n, full);
      var from = front !== null ? lo : e.start;   // the part inside the week starts at its later of start and Sunday midnight
      var di = Math.max(0, ds.indexOf(T.shiftDate(from)));
      get();
      p.days[di] = (p.days[di] || 0) + n;
      p.total += n;
      p.entries++;
      p.list.push({ start: e.start, end: e.end, minutes: n, day: di });
    });
    Object.keys(out).forEach(function (k) { out[k].list.sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; }); });
    return out;
  }
  // True when the two sides are more than DIFF_LINE minutes apart (a side with nothing counts as 0; both empty is no difference).
  function differs(sc, bt) {
    if ((sc === null || sc === undefined) && (bt === null || bt === undefined)) return false;
    return Math.abs((sc || 0) - (bt || 0)) > DIFF_LINE;
  }
  // The weeks a file covers (Sundays), for the note under the button.
  function weeksIn(kept) {
    var seen = {};
    (kept || []).forEach(function (e) { if (e.start) seen[H.weekOf(T.shiftDate(e.start))] = true; });
    return Object.keys(seen).sort();
  }

  // A picked file -> { entries } or { error: 'nocolumns' | 'notafile' }. file: { name, arrayBuffer() } (a browser File).
  async function readFile(file) {
    var name = String(file && file.name || '').toLowerCase(), buf = await file.arrayBuffer(), b = bytesOf(buf), rows = null;
    if (b[0] === 0x50 && b[1] === 0x4b) { try { rows = await readXlsx(b); } catch (e) { rows = null; } }
    else if (!/\.xls$/.test(name)) rows = readCsv(utf8(b));
    if (!rows) return { error: 'notafile' };
    return entriesOf(rows);
  }

  return { DIFF_LINE: DIFF_LINE, unzip: unzip, readXlsx: readXlsx, readCsv: readCsv, findColumns: findColumns, partsOf: partsOf, stampOf: stampOf,
    bareName: bareName, entriesOf: entriesOf, matcher: matcher, keep: keep, week: week, differs: differs, weeksIn: weeksIn, readFile: readFile };
});
