(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SnowTrainPresent = factory();
})(this, function () {
  'use strict';

  // The trainer's TV "Present" view: which statements the room missed most TODAY. Pure ordering only, no words, no DOM.
  function dayOf(at) { return String(at).slice(0, 10); }   // the same cut as lib/training.js

  function seqOf(r) { var s = Number(r.seq); return isFinite(s) ? s : 0; }

  // order(bank, quizId, level, rows, day, hereIds) -> [{ n, missed, answered }]
  // answered = people (only hereIds when it is non-null) with an answer row for the statement on `day`.
  // missed   = those whose FIRST such row (lowest seq, any try) said something other than the statement's key.
  // Sorted by missed / answered descending, then missed descending, then quiz order; nobody answered goes last in quiz order.
  function order(bank, quizId, level, rows, day, hereIds) {
    var quiz = null, list = (bank && bank.QUIZZES) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === quizId) quiz = list[i];
    var stmts = (quiz && quiz.levels && quiz.levels[level]) || [];
    var here = null;
    if (hereIds) { here = {}; hereIds.forEach(function (id) { here[id] = true; }); }

    var first = {};   // statement n -> crew_id -> that person's first row that day
    (rows || []).forEach(function (r) {
      if (!r || r.kind !== 'answer' || r.quiz !== quizId || Number(r.level) !== Number(level)) return;
      if (dayOf(r.at) !== day) return;
      if (here && !here[r.crew_id]) return;
      var by = first[r.num] || (first[r.num] = {});
      if (!by[r.crew_id] || seqOf(r) < seqOf(by[r.crew_id])) by[r.crew_id] = r;
    });

    var out = stmts.map(function (s, idx) {
      var by = first[s.n] || {}, answered = 0, missed = 0;
      Object.keys(by).forEach(function (id) { answered++; if (by[id].said !== s.yes) missed++; });
      return { n: s.n, missed: missed, answered: answered, _idx: idx };
    });
    out.sort(function (a, b) {
      if ((a.answered === 0) !== (b.answered === 0)) return a.answered === 0 ? 1 : -1;
      if (a.answered && b.answered) {
        var d = b.missed * a.answered - a.missed * b.answered;   // compares the ratios exactly, no division
        if (d !== 0) return d;
        if (b.missed !== a.missed) return b.missed - a.missed;
      }
      return a._idx - b._idx;
    });
    return out.map(function (o) { return { n: o.n, missed: o.missed, answered: o.answered }; });
  }

  // Task 7 builds the view and replaces this; Task 6's poll asks it.
  function isOpen() { return false; }

  return { order: order, isOpen: isOpen };
});
