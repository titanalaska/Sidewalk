(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CrewTrainClass = factory();
})(this, function () {
  'use strict';

  // Training class mode (design 12/16/26): one class at a time, run by the trainer (Matt or a Dispatcher card). The class lives as
  // `kind: 'class'` rows in the Training tab: { class_id, act: 'open' | 'move' | 'show' | 'end', quiz, level, num, at, seq }.
  // PURE: no Apps Script calls, no globals read; copied byte for byte into the public phone repo, so it names no one. A row's `at`
  // is the Anchorage wall clock with its offset: the DAY is its first ten characters, the elapsed time a parse of the whole string.

  // A class ends by itself 3 hours after its last class action, and at midnight Anchorage time (judged on read; no trigger).
  var MAX_IDLE_MS = 3 * 60 * 60 * 1000;

  function dayOf(at) { return String(at).slice(0, 10); }
  function msOf(at) { return new Date(String(at)).getTime(); }
  function seqOf(r) { return typeof r.seq === 'number' && isFinite(r.seq) ? r.seq : -1; }

  // A class state as it stands at `nowIso`: itself, or null once it is 3 h idle or the day has turned since it opened.
  function live(state, nowIso) {
    if (!state) return null;
    if (msOf(nowIso) - msOf(state.last_at) >= MAX_IDLE_MS) return null;
    if (dayOf(state.opened_at) !== dayOf(nowIso)) return null;
    return state;
  }

  // The open class from the rows: the newest class row (by seq) names it; its own rows are folded in seq order. null when there is
  // none, its newest row is an end, or live() says it is over. num null = the results screen after the last question.
  function state(rows, nowIso) {
    var cls = (rows || []).filter(function (r) { return r && r.kind === 'class' && r.class_id; })
      .sort(function (a, b) { return seqOf(a) - seqOf(b); });
    if (!cls.length) return null;
    var id = cls[cls.length - 1].class_id;
    var mine = cls.filter(function (r) { return r.class_id === id; });
    var newest = mine[mine.length - 1];
    if (newest.act === 'end') return null;
    var open = null, num = null;
    mine.forEach(function (r) {
      if (r.act === 'open' && !open) open = r;
      if (r.act === 'open' || r.act === 'move') num = r.num === undefined ? null : r.num;
    });
    if (!open) return null;                           // a class with no open row was never opened
    var s = { class_id: id, quiz: open.quiz, level: open.level, num: num, shown: newest.act === 'show' && newest.num === num,
      opened_at: open.at, last_at: newest.at };
    return live(s, nowIso);
  }

  // For a person the class holds: 'Wait for Matt' for an answer to another quiz or level, or to a question the class has not reached
  // yet. An answer to the current or an earlier question is let through (a send retried after Show answer still records what it said).
  function answerProblem(st, item) {
    if (!st || !item) return null;
    if (item.quiz !== st.quiz || Number(item.level) !== Number(st.level)) return 'Wait for Matt';
    if (st.num !== null && st.num !== undefined && Number(item.num) > Number(st.num)) return 'Wait for Matt';
    return null;
  }

  return { MAX_IDLE_MS: MAX_IDLE_MS, dayOf: dayOf, live: live, state: state, answerProblem: answerProblem };
});
