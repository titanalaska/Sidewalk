(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CrewTraining = factory();
})(this, function () {
  'use strict';

  // Crew training rules (design 12/9/26): tries, levels, the pass mark, check-offs, training days, the day sheet, the everyone view.
  // PURE: no Apps Script calls, no globals read; the bank and the rows come in as arguments. Names no one: this file is copied
  // byte for byte into the public phone repo. A row's `at` is the Anchorage wall clock with its offset, so the DAY is its first
  // ten characters, never a parsed Date.

  function dayOf(at) { return String(at).slice(0, 10); }

  function bySeq(a, b) { return a.seq - b.seq; }
  function ofKind(rows, kind) { return (rows || []).filter(function (r) { return r && r.kind === kind; }); }
  function azName(a, b) { return String(a.name).localeCompare(String(b.name)); }
  function has(list, id) { return (list || []).indexOf(id) !== -1; }

  // One pass: the rows grouped by a key, each group in the order given (I4, final review 12/10/26). A model only ever reads a person's own
  // rows, and inside a person a quiz level's own, so a model call groups once and hands each piece its slice: the cost grows with the
  // record, not with its square. The functions fed a slice still check crew_id, quiz and level themselves, so a slice may hold too much,
  // never too little. Keys carry a '#' so no row can name an object's own property.
  function groupBy(rows, keyOf) {
    var out = {};
    (rows || []).forEach(function (r) {
      if (!r) return;
      var k = '#' + keyOf(r);
      (out[k] || (out[k] = [])).push(r);
    });
    return out;
  }
  function slice(groups, key) { return groups['#' + key] || []; }
  function personKey(r) { return String(r.crew_id); }
  function levelKey(r) { return r.quiz + '|' + Number(r.level); }

  // A level's statements as they are ASKED, counted, scored and printed: the retired ones (answered before, kept in the bank
  // for the record and the frozen guard) are left out. Bank order.
  function statements(bank, quiz, level) {
    var qs = (bank && bank.QUIZZES) || [];
    for (var i = 0; i < qs.length; i++) {
      if (qs[i].id !== quiz) continue;
      return ((qs[i].levels && qs[i].levels[level]) || []).filter(function (s) { return s.retired !== true; });
    }
    return [];
  }
  function stmtsOf(bank, quiz, level) { return statements(bank, quiz, level); }

  function levels(bank, quiz) {
    var qs = (bank && bank.QUIZZES) || [], out = [];
    for (var i = 0; i < qs.length; i++) {
      if (qs[i].id !== quiz) continue;
      Object.keys(qs[i].levels || {}).forEach(function (k) { if (statements(bank, quiz, k).length) out.push(Number(k)); });
    }
    return out.sort(function (a, b) { return a - b; });
  }

  function mine(r, crewId, quiz, level) { return r.crew_id === crewId && r.quiz === quiz && Number(r.level) === Number(level); }

  function currentTry(rows, crewId, quiz, level) {
    return 1 + ofKind(rows, 'fresh').filter(function (r) { return mine(r, crewId, quiz, level); }).length;
  }

  function tries(rows, crewId, quiz, level, bank) {
    var stmts = stmtsOf(bank, quiz, level), cur = currentTry(rows, crewId, quiz, level), out = [], n;
    var yes = {};
    stmts.forEach(function (s) { yes[s.n] = s.yes; });
    var mineRows = ofKind(rows, 'answer').filter(function (r) { return mine(r, crewId, quiz, level); }).sort(bySeq);
    for (n = 1; n <= cur; n++) out.push({ n: n, answers: {}, finished: false, finished_at: null, right: 0, total: stmts.length, missed: [] });
    mineRows.forEach(function (r) {
      var t = Number(r.try);
      if (!(t >= 1 && t <= cur) || t !== Math.floor(t)) return;
      if (!Object.prototype.hasOwnProperty.call(yes, r.num)) return;
      var a = out[t - 1].answers;
      if (a[r.num]) return;                       // the first answer to a statement wins
      a[r.num] = { said: r.said, at: r.at, seq: r.seq };
    });
    out.forEach(function (t) {
      var answered = 0, last = null;
      stmts.forEach(function (s) {
        var a = t.answers[s.n];
        if (!a) return;
        answered++;
        if (last === null || a.seq > last.seq) last = a;
        if (a.said === s.yes) t.right++; else t.missed.push(s.n);
      });
      t.missed.sort(function (x, y) { return x - y; });
      t.finished = stmts.length > 0 && answered === stmts.length;
      t.finished_at = t.finished ? last.at : null;
    });
    return out;
  }

  // Integer math: the ceiling of mark x total / 100 without a float in the way.
  function passNeeds(mark, total) {
    if (mark === null || mark === undefined || mark === '') return 0;
    return Math.floor((Number(mark) * Number(total) + 99) / 100);
  }

  function levelOpen(rows, crewId, quiz, level, mark, bank) {
    if (Number(level) <= 1) return true;
    var prev = Number(level) - 1;
    var done = tries(rows, crewId, quiz, prev, bank).filter(function (t) { return t.finished; });
    if (!done.length) return false;
    var best = done[done.length - 1];             // tries come in order, so the last finished one is the highest number
    return best.right >= passNeeds(mark, best.total);
  }

  function passMark(rows) {
    var ps = ofKind(rows, 'pass').sort(bySeq);
    if (!ps.length) return null;
    var m = ps[ps.length - 1].mark;
    return m === undefined ? null : m;
  }

  function checks(rows, crewId, upToDay) {
    var out = {};
    ofKind(rows, 'check').filter(function (r) { return r.crew_id === crewId && (!upToDay || dayOf(r.at) <= upToDay); })
      .sort(bySeq).forEach(function (r) { out[r.item] = { on: r.on === true, by_name: r.by_name, at: r.at, seq: r.seq }; });
    return out;
  }

  // Here is judged per day (12/11/26): the newest Here row (by seq) of this person whose own `at` falls on `day` (YYYY-MM-DD), or null.
  // Whether the person is Here that day = !!(r && r.on === true).
  function hereOn(rows, crewId, day) {
    var best = null;
    ofKind(rows, 'check').forEach(function (r) {
      if (r.item !== 'here' || r.crew_id !== crewId || dayOf(r.at) !== day) return;
      if (!best || r.seq > best.seq) best = r;
    });
    return best;
  }

  function listed(crew, staffIds) {
    return (crew || []).filter(function (c) { return c.archived !== true && c.pending !== true && !has(staffIds, c.id); }).sort(azName);
  }

  function counts(crewId, staffIds) { return !has(staffIds, crewId); }

  // A row that may put its person on a day's sheet: an answer or a check-off (on or off) by someone who counts.
  function candidate(r, staffIds) { return (r.kind === 'answer' || r.kind === 'check') && counts(r.crew_id, staffIds); }

  // A training day is a day whose sheet would list at least one person (dayModel), so no empty PDF is ever owed. A check taken
  // back the same day, a duplicate answer and an answer to an unknown statement make no training day by themselves. Each day asks
  // dayModel's own per-person rule (personDay) of that day's candidates, each on their own rows: never a whole dayModel per day (I4).
  function trainingDays(rows, staffIds, bank) {
    var seen = {}, cand = {}, byPerson = groupBy(rows, personKey);
    (rows || []).forEach(function (r) {
      if (!r) return;
      var d = dayOf(r.at);
      if (candidate(r, staffIds)) (cand[d] || (cand[d] = {}))[r.crew_id] = true;
      if (!(r.kind === 'answer' || (r.kind === 'check' && r.on === true))) return;
      if (!counts(r.crew_id, staffIds)) return;
      seen[d] = true;
    });
    return Object.keys(seen).sort().filter(function (d) {
      return Object.keys(cand[d] || {}).some(function (id) { return personDay(slice(byPerson, id), id, d, bank) !== null; });
    });
  }

  // R45: a tap time the server believes. `tapped` is epoch ms from the phone; the answer is filed under it only when it is a finite
  // number no more than 5 minutes ahead of the server's clock and no more than 14 days behind it. Anything else is filed at `nowMs`
  // (the answer is never refused for its tap time). Returns the ms to file the answer at.
  var TAP_AHEAD_MS = 5 * 60 * 1000;
  var TAP_BACK_MS = 14 * 24 * 60 * 60 * 1000;
  function filedAt(tapped, nowMs) {
    if (typeof tapped !== 'number' || !isFinite(tapped)) return nowMs;
    if (tapped > nowMs + TAP_AHEAD_MS || tapped < nowMs - TAP_BACK_MS) return nowMs;
    return tapped;
  }

  // A seq counts only when it is a finite number (a hand-edited "57" counts nowhere), the same way for every reader below (M4).
  function numSeq(r) { return r && typeof r.seq === 'number' && isFinite(r.seq) ? r.seq : null; }

  // R46: a sheet row's mark = the highest Training seq its PDF was built from (`upto`); a saved row without one counts its own seq.
  function sheetMark(r) {
    if (typeof r.upto === 'number' && isFinite(r.upto)) return r.upto;
    var s = numSeq(r);
    return s === null ? 0 : s;
  }

  // ONE pass over the sheet rows: the newest saved row's mark per day, keyed '#day' (I1: never a filter of the tab per answer).
  function savedMarks(rows) {
    var newest = {}, out = {};
    (rows || []).forEach(function (r) {
      if (!r || r.kind !== 'sheet' || r.status !== 'saved') return;
      var k = '#' + r.day, s = numSeq(r);
      if (!(k in newest) || (s !== null && (newest[k] === null || s > newest[k]))) { newest[k] = s; out[k] = sheetMark(r); }
    });
    return out;
  }

  // The newest saved sheet row's mark for a day, or null when the day has none saved.
  function savedMark(rows, day) {
    var m = savedMarks(rows)['#' + day];
    return m === undefined ? null : m;
  }

  // The highest seq among the rows (0 for none): what a PDF built from these rows records as its `upto`.
  function rowsMark(rows) {
    var m = 0;
    (rows || []).forEach(function (r) { var s = numSeq(r); if (s !== null && s > m) m = s; });
    return m;
  }

  // Training days before `today` whose PDF is owed, oldest first: no saved sheet row, OR an answer filed to the day (by someone who
  // counts) that came in after the newest saved row's mark. A check-off never makes a saved day owed again. One pass for the marks,
  // one for the answers, one for the days: the cost grows with the record, not with its square.
  function sheetsOwed(rows, staffIds, today, bank) {
    var marks = savedMarks(rows), late = {};
    ofKind(rows, 'answer').forEach(function (r) {
      if (!counts(r.crew_id, staffIds)) return;
      var d = dayOf(r.at), m = marks['#' + d], s = numSeq(r);
      if (m !== undefined && s !== null && s > m) late[d] = true;
    });
    return trainingDays(rows, staffIds, bank).filter(function (d) { return d < today && (marks['#' + d] === undefined || late[d] === true); });
  }

  function nameOf(crew, id) {
    for (var i = 0; i < (crew || []).length; i++) if (crew[i].id === id) return crew[i].name;
    return id;
  }

  function keyFor(bank, pairs) {
    return pairs.map(function (p) { return { quiz: p.quiz, level: p.level, stmts: stmtsOf(bank, p.quiz, p.level) }; });
  }

  // Every {quiz, level} of the bank, in bank order then level, that passes `want`.
  function bankPairs(bank, want) {
    var out = [];
    ((bank && bank.QUIZZES) || []).forEach(function (q) {
      levels(bank, q.id).forEach(function (l) { if (want(q.id, l)) out.push({ quiz: q.id, level: l }); });
    });
    return out;
  }

  // One person's lines on a day's sheet, from their own rows (`mine`: any of them; only those of that day or before are read): the
  // check-offs standing on at the day's end that were ticked that day, and every try finished that day or answered that day and still
  // open. null = nothing that counts that day: not on the sheet.
  function personDay(mine, id, day, bank) {
    var upto = (mine || []).filter(function (r) { return r && dayOf(r.at) <= day; });
    var standing = checks(upto, id, day), cks = [], qs = [], byLevel = groupBy(upto, levelKey);
    ((bank && bank.CHECKOFFS) || []).forEach(function (c) {
      var s = standing[c.id];
      if (s && s.on && dayOf(s.at) === day) cks.push({ item: c.id, by_name: s.by_name, at: s.at });
    });
    ((bank && bank.QUIZZES) || []).forEach(function (q) {
      levels(bank, q.id).forEach(function (l) {
        tries(slice(byLevel, q.id + '|' + l), id, q.id, l, bank).forEach(function (t) {
          var finishedToday = t.finished && dayOf(t.finished_at) === day;
          var answeredIt = Object.keys(t.answers).filter(function (k) { return dayOf(t.answers[k].at) === day; }).length > 0;
          if (!finishedToday && !(answeredIt && !t.finished)) return;
          qs.push({ quiz: q.id, level: l, try: t.n, finished: t.finished, right: t.right, total: t.total, missed: t.missed.slice(), answered: Object.keys(t.answers).length });
        });
      });
    });
    if (!cks.length && !qs.length) return null;       // nothing that counts that day: not on the sheet
    return { checks: cks, quizzes: qs };
  }

  function dayModel(rows, crew, staffIds, day, bank) {
    // Only what was on record by the end of that day (personDay reads no later row), so a reprint equals the newest PDF saved for the day (a remade day's "(updated)" one).
    var cand = {};
    (rows || []).forEach(function (r) {
      if (r && dayOf(r.at) === day && candidate(r, staffIds)) cand[r.crew_id] = true;
    });
    var byPerson = groupBy(rows, personKey);
    var trainerSet = {}, checkSeen = {}, quizSeen = {};
    var people = [];
    Object.keys(cand).forEach(function (id) {
      var on = personDay(slice(byPerson, id), id, day, bank);
      if (!on) return;
      var cks = on.checks, qs = on.quizzes;
      cks.forEach(function (c) { checkSeen[c.item] = true; if (c.by_name) trainerSet[c.by_name] = true; });
      qs.forEach(function (q) { quizSeen[q.quiz + '|' + q.level] = true; });
      people.push({ id: id, name: nameOf(crew, id), checks: cks, quizzes: qs });
    });
    people.sort(azName);
    var pairs = bankPairs(bank, function (q, l) { return !!quizSeen[q + '|' + l]; });
    var checkItems = ((bank && bank.CHECKOFFS) || []).map(function (c) { return c.id; }).filter(function (id) { return !!checkSeen[id]; });
    return {
      day: day,
      topics: { checks: checkItems, quizzes: pairs },
      trainers: Object.keys(trainerSet).sort(function (a, b) { return a.localeCompare(b); }),
      people: people,
      key: keyFor(bank, pairs)
    };
  }

  function everyoneModel(rows, crew, staffIds, bank, mark) {
    var cards = listed(crew, staffIds), answered = {};
    var byPerson = groupBy(rows, personKey);
    var people = cards.map(function (c) {
      var mine = slice(byPerson, c.id), byLevel = groupBy(mine, levelKey), qs = [];
      ((bank && bank.QUIZZES) || []).forEach(function (q) {
        levels(bank, q.id).forEach(function (l) {
          var ts = tries(slice(byLevel, q.id + '|' + l), c.id, q.id, l, bank).filter(function (t) { return Object.keys(t.answers).length > 0; });
          if (ts.length) answered[q.id + '|' + l] = true;
          qs.push({
            // levelOpen reads the level BEFORE this one, so it is handed that level's slice
            quiz: q.id, level: l, open: levelOpen(slice(byLevel, q.id + '|' + (l - 1)), c.id, q.id, l, mark, bank),
            tries: ts.map(function (t) { return { n: t.n, finished: t.finished, right: t.right, total: t.total, missed: t.missed.slice(), finished_at: t.finished_at }; })
          });
        });
      });
      return { id: c.id, name: c.name, checks: checks(mine, c.id), quizzes: qs };
    });
    return { people: people, key: keyFor(bank, bankPairs(bank, function (q, l) { return !!answered[q + '|' + l]; })) };
  }

  function copyRows(rows) {
    return ofKind(rows, 'sheet').filter(function (r) { return r.status === 'saved'; }).map(function (r) {
      return { status: 'saved', file_id: r.file_id, seq: r.seq, storm_id: '', name: r.name, made_at: r.made_at, folder: 'Training' };
    });
  }

  return {
    dayOf: dayOf, statements: statements, levels: levels, tries: tries, currentTry: currentTry, passNeeds: passNeeds, levelOpen: levelOpen, passMark: passMark,
    checks: checks, hereOn: hereOn, listed: listed, counts: counts, trainingDays: trainingDays, sheetsOwed: sheetsOwed,
    filedAt: filedAt, savedMarks: savedMarks, TAP_AHEAD_MS: TAP_AHEAD_MS, TAP_BACK_MS: TAP_BACK_MS, savedMark: savedMark, rowsMark: rowsMark,
    dayModel: dayModel, everyoneModel: everyoneModel, copyRows: copyRows
  };
});
