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

  function stmtsOf(bank, quiz, level) {
    var qs = (bank && bank.QUIZZES) || [];
    for (var i = 0; i < qs.length; i++) if (qs[i].id === quiz) return (qs[i].levels && qs[i].levels[level]) || [];
    return [];
  }

  function levels(bank, quiz) {
    var qs = (bank && bank.QUIZZES) || [], out = [];
    for (var i = 0; i < qs.length; i++) {
      if (qs[i].id !== quiz) continue;
      Object.keys(qs[i].levels || {}).forEach(function (k) { if ((qs[i].levels[k] || []).length) out.push(Number(k)); });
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

  function listed(crew, staffIds) {
    return (crew || []).filter(function (c) { return c.archived !== true && c.pending !== true && !has(staffIds, c.id); }).sort(azName);
  }

  function counts(crewId, staffIds) { return !has(staffIds, crewId); }

  // A training day is a day whose sheet would list at least one person (dayModel), so no empty PDF is ever owed. A check taken
  // back the same day, a duplicate answer and an answer to an unknown statement make no training day by themselves.
  function trainingDays(rows, staffIds, bank) {
    var seen = {};
    (rows || []).forEach(function (r) {
      if (!r || !(r.kind === 'answer' || (r.kind === 'check' && r.on === true))) return;
      if (!counts(r.crew_id, staffIds)) return;
      seen[dayOf(r.at)] = true;
    });
    return Object.keys(seen).sort().filter(function (d) { return dayModel(rows, [], staffIds, d, bank).people.length > 0; });
  }

  function sheetsOwed(rows, staffIds, today, bank) {
    var saved = {};
    ofKind(rows, 'sheet').forEach(function (r) { if (r.status === 'saved') saved[r.day] = true; });
    return trainingDays(rows, staffIds, bank).filter(function (d) { return d < today && !saved[d]; });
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

  function dayModel(rows, crew, staffIds, day, bank) {
    // Only what was on record by the end of that day, so a reprint equals the PDF saved that night.
    var upto = (rows || []).filter(function (r) { return r && dayOf(r.at) <= day; });
    var todays = upto.filter(function (r) { return dayOf(r.at) === day; });
    var cand = {};
    todays.forEach(function (r) {
      if ((r.kind === 'answer' || r.kind === 'check') && counts(r.crew_id, staffIds)) cand[r.crew_id] = true;
    });
    var trainerSet = {}, checkSeen = {}, quizSeen = {};
    var people = [];
    Object.keys(cand).forEach(function (id) {
      var standing = checks(upto, id, day), cks = [], qs = [];
      ((bank && bank.CHECKOFFS) || []).forEach(function (c) {
        var s = standing[c.id];
        if (s && s.on && dayOf(s.at) === day) cks.push({ item: c.id, by_name: s.by_name, at: s.at });
      });
      ((bank && bank.QUIZZES) || []).forEach(function (q) {
        levels(bank, q.id).forEach(function (l) {
          tries(upto, id, q.id, l, bank).forEach(function (t) {
            var finishedToday = t.finished && dayOf(t.finished_at) === day;
            var answeredIt = Object.keys(t.answers).filter(function (k) { return dayOf(t.answers[k].at) === day; }).length > 0;
            if (!finishedToday && !(answeredIt && !t.finished)) return;
            qs.push({ quiz: q.id, level: l, try: t.n, finished: t.finished, right: t.right, total: t.total, missed: t.missed.slice(), answered: Object.keys(t.answers).length });
          });
        });
      });
      if (!cks.length && !qs.length) return;       // nothing that counts that day: not on the sheet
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
    var people = cards.map(function (c) {
      var qs = [];
      ((bank && bank.QUIZZES) || []).forEach(function (q) {
        levels(bank, q.id).forEach(function (l) {
          var ts = tries(rows, c.id, q.id, l, bank).filter(function (t) { return Object.keys(t.answers).length > 0; });
          if (ts.length) answered[q.id + '|' + l] = true;
          qs.push({
            quiz: q.id, level: l, open: levelOpen(rows, c.id, q.id, l, mark, bank),
            tries: ts.map(function (t) { return { n: t.n, finished: t.finished, right: t.right, total: t.total, missed: t.missed.slice(), finished_at: t.finished_at }; })
          });
        });
      });
      return { id: c.id, name: c.name, checks: checks(rows, c.id), quizzes: qs };
    });
    return { people: people, key: keyFor(bank, bankPairs(bank, function (q, l) { return !!answered[q + '|' + l]; })) };
  }

  function copyRows(rows) {
    return ofKind(rows, 'sheet').filter(function (r) { return r.status === 'saved'; }).map(function (r) {
      return { status: 'saved', file_id: r.file_id, seq: r.seq, storm_id: '', name: r.name, made_at: r.made_at, folder: 'Training' };
    });
  }

  return {
    dayOf: dayOf, levels: levels, tries: tries, currentTry: currentTry, passNeeds: passNeeds, levelOpen: levelOpen, passMark: passMark,
    checks: checks, listed: listed, counts: counts, trainingDays: trainingDays, sheetsOwed: sheetsOwed,
    dayModel: dayModel, everyoneModel: everyoneModel, copyRows: copyRows
  };
});
