(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.SnowTrainOutbox = factory(root);
})(this, function (root) {
  'use strict';

  // Quiz answers wait here until the server takes them (weak signal, and a truck phone may be shared). Each entry is tagged with
  // its person's crew_id, locally only: the server takes the person from the sign-in token, so crew_id is never sent.
  // Sign-out does NOT clear it (R29): the next person on the phone must not lose or send someone else's answers.
  var KEY = 'snow-train-outbox';
  var BATCH = 30;      // the server takes 1 to 30 answers per call
  var MAX = 500;       // a safety bound, not a business value: past it the OLDEST go, whoever's they are
  var DELAYS = [3000, 10000, 30000, 60000];

  function defaultStorage() { try { return root && root.localStorage; } catch (e) { return null; } }

  function make(storage) {
    function store() { return storage === undefined ? defaultStorage() : storage; }
    function read() {
      try {
        var raw = store().getItem(KEY);
        var arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr.filter(function (e) { return e && typeof e === 'object' && e.crew_id; }) : [];
      } catch (e) { return []; }
    }
    function write(list) {
      try { store().setItem(KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
    }
    // Identical entries are duplicates: the server keeps the first answer to a statement, so removing one removes its twin harmlessly.
    function same(a, b) { return a.crew_id === b.crew_id && a.quiz === b.quiz && a.level === b.level && a.num === b.num && a.try === b.try; }

    // I1 (final review 12/10/26): an answer the storage refused (full, or blocked) waits here, in this page's memory, and goes out with
    // the same flush as the stored ones: same person, same batches, same halving. Gone if the page closes: the screen says so (unsaved).
    var mem = [];
    function add(answer) {
      if (!answer || typeof answer !== 'object' || !answer.crew_id) return false;
      var e = { quiz: answer.quiz, level: answer.level, num: answer.num, said: answer.said, try: answer.try, crew_id: answer.crew_id };
      // F1p: when the person tapped (epoch ms). Only a number is kept; the server files the answer under it when it is believable.
      if (typeof answer.tapped_at === 'number' && isFinite(answer.tapped_at)) e.tapped_at = answer.tapped_at;
      var list = read();
      list.push(e);
      if (list.length > MAX) list = list.slice(list.length - MAX);
      if (write(list)) return true;
      if (!mem.some(function (m) { return same(m, e); })) mem.push(e);
      return false;
    }
    // The stored entries first, then the memory ones (a twin of a stored entry is not counted twice). Only this person's, ever.
    function pending(crewId) {
      var stored = read().filter(function (e) { return e.crew_id === crewId; });
      return stored.concat(mem.filter(function (m) { return m.crew_id === crewId && !stored.some(function (s) { return same(s, m); }); }));
    }
    // How many of this person's answers wait in memory only.
    function unsaved(crewId) { return mem.filter(function (m) { return m.crew_id === crewId; }).length; }

    // 'idle' nothing to send; 'sent' taken (removed); 'retry' no signal / busy / unclear (kept); 'signin' signed out or the card is not
    // added yet (kept); 'dropped' the server refused them for good (removed, or it would be refused again for ever).
    var running = {};   // crewId -> the flush in progress: a tap and a timer together must not send the same entries twice
    function flush(call, crewId) {
      if (running[crewId]) return running[crewId];
      var batch = pending(crewId).slice(0, BATCH);
      if (!batch.length) return Promise.resolve('idle');
      var p = send(call, batch).then(function (r) { delete running[crewId]; return r; }, function (e) { delete running[crewId]; throw e; });
      running[crewId] = p;
      return p;
    }
    async function send(call, batch) {
      var r;
      try {
        r = await call('trainAnswers', { answers: batch.map(function (e) {
          var item = { quiz: e.quiz, level: e.level, num: e.num, said: e.said, try: e.try };
          if (typeof e.tapped_at === 'number') item.tapped_at = e.tapped_at;
          return item;
        }) });
      } catch (e) { return 'retry'; }
      if (r && r.ok === true) { drop(batch); return 'sent'; }
      var code = r && r.code;
      // Only these two are for good. Everything else can heal (a card Matt adds later, a server back up) and stays; the 500 cap bounds it.
      if (code === 'signin' || code === 'pending_card' || code === 'not_on_roster') return 'signin';
      // 'class' (12/17/26): a class holds this phone and the answer is for a question it has not reached (or another quiz): refused again until the trainer moves.
      if (code !== 'invalid' && code !== 'conflict' && code !== 'class') return 'retry';   // network, busy, error, forbidden, moved, no code, anything new
      // The server checks every answer and refuses the whole call for one bad one, so find the bad one(s) by halving: the good
      // ones go in and are removed, and only an answer refused when sent alone is dropped.
      if ((code === 'invalid' || code === 'class') && batch.length > 1) {
        var mid = Math.floor(batch.length / 2);
        var first = await send(call, batch.slice(0, mid));
        if (first === 'retry' || first === 'signin') return first;
        var second = await send(call, batch.slice(mid));
        if (second === 'retry' || second === 'signin') return second;
        return first === 'sent' || second === 'sent' ? 'sent' : 'dropped';
      }
      drop(batch);
      return 'dropped';
    }
    function drop(batch) {
      // Only the entries that were sent: answers added while the call was out stay.
      var left = read().filter(function (e) { return !batch.some(function (b) { return same(e, b); }); });
      write(left);
      mem = mem.filter(function (m) { return !batch.some(function (b) { return same(m, b); }); });
    }
    function forget() { mem = []; try { store().removeItem(KEY); } catch (e) { /* nothing to clear */ } }
    function nextDelay(attempt) { return DELAYS[Math.max(0, Math.min(attempt | 0, DELAYS.length - 1))]; }

    return { add: add, pending: pending, unsaved: unsaved, flush: flush, forget: forget, nextDelay: nextDelay };
  }

  var api = make();
  api.make = make; api.KEY = KEY; api.BATCH = BATCH; api.MAX = MAX;
  return api;
});
