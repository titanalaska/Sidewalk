(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./training'), require('./trainbank'), require('./trainpics'), require('./speak'), require('./trainoutbox'));
  else root.SnowTrainingUI = factory(root.CrewTraining, root.CrewTrainBank, root.SnowTrainPics, root.SnowSpeak, root.SnowTrainOutbox);
})(this, function (CT, BANK, PICS, SPEAK, OUTBOX) {
  'use strict';

  // The crew's Training screen and the quiz (Task 9, design 12/9/26). Crew and leads see only their own check-offs and scores.
  // One read per opening (getTraining: their own rows and the pass mark); the last reply is kept on this phone under 'snow-training'
  // (wiped at sign-out) and drawn first. An answer is drawn at once and queued in the outbox (lib/trainoutbox.js, per person, it
  // survives a sign-out on purpose: a shared truck phone sends each person's own answers when THEY next open Training). What is
  // answered on screen = the server's rows + this session's answers + this person's outbox, the first answer to a statement winning.
  // The statements, quiz names and check-off names carry their own Spanish (lib/trainbank.js) and sit under data-no-es.
  var KEY = 'snow-training';
  var FLUSH_MS = 300;   // quick taps go out together

  function fresh() { return { crewId: null, rows: [], mark: null, loaded: false, local: [], note: '' }; }
  var T = fresh();
  var view = null;      // null = the list; else { kind: 'quiz' | 'end' | 'answers', quiz, level, n, shown, voice }
  var asks = 0;         // the newest read wins
  var flushT = null, retryT = null, attempt = 0, outcome = '', cardWait = false;
  var ctxRef = null;

  // ---------- small things ----------
  function lang() { return typeof SnowEs !== 'undefined' && SnowEs.lang && SnowEs.lang() === 'es' ? 'es' : 'en'; }
  function otherOf(l) { return l === 'es' ? 'en' : 'es'; }
  // An app sentence in the phone's language, for speaking (the screen's own words are translated by the page; speech is not on the page).
  function said(s) { return lang() === 'es' && typeof SnowEs !== 'undefined' ? SnowEs.translateString(s) : s; }
  function quizOf(id) { var qs = BANK.QUIZZES; for (var i = 0; i < qs.length; i++) if (qs[i].id === id) return qs[i]; return null; }
  function listOf(q, level) { return (q && q.levels && q.levels[level]) || []; }
  function stmtOf(q, level, n) { return listOf(q, level).filter(function (s) { return s.n === n; })[0]; }
  function pick(o, base, l) { return o[base + '_' + l] !== undefined ? o[base + '_' + l] : o[l]; }

  function readCopy(crewId) {
    try {
      var j = JSON.parse(localStorage.getItem(KEY));
      if (j && j.v === 1 && j.crew_id === crewId && Array.isArray(j.rows)) return j;
    } catch (e) { /* unreadable or blocked: no copy */ }
    return null;
  }
  function writeCopy() {
    try { localStorage.setItem(KEY, JSON.stringify({ v: 1, crew_id: T.crewId, mark: T.mark, rows: T.rows })); } catch (e) { /* refused: no copy */ }
  }
  function clearTimers() { clearTimeout(flushT); clearTimeout(retryT); flushT = null; retryT = null; }
  function stop() { clearTimers(); view = null; attempt = 0; outcome = ''; cardWait = false; asks++; }
  // Sign-out: this person's read copy goes. The outbox is NEVER touched here (R29): the next person on the phone must not send, see
  // or lose these answers; they go when this same person next opens Training.
  function forget() { stop(); T = fresh(); try { localStorage.removeItem(KEY); } catch (e) { /* nothing to clear */ } }
  // Leaving the screen (another tab, the sign-in screen): the quiz view and the timers stop; the person's answers wait in the outbox.
  function leave() { if (view) view = null; clearTimers(); }

  // What is answered on screen: the server's rows, then this session's answers, then the outbox (a later seq never beats an earlier one).
  function allRows() {
    var out = T.rows.slice();
    function asRow(e, i, base) { return { kind: 'answer', crew_id: T.crewId, quiz: e.quiz, level: e.level, num: e.num, said: e.said, try: e.try, at: '', seq: base + i }; }
    T.local.forEach(function (e, i) { out.push(asRow(e, i, 1e12)); });
    OUTBOX.pending(T.crewId).forEach(function (e, i) { out.push(asRow(e, i, 2e12)); });
    return out;
  }
  function sameAnswer(a, b) { return a.quiz === b.quiz && a.level === b.level && a.num === b.num && a.try === b.try; }
  function triesOf(quiz, level) { return CT.tries(allRows(), T.crewId, quiz, level, BANK); }
  function levelInfo(q, level) {
    var rows = allRows(), ts = CT.tries(rows, T.crewId, q.id, level, BANK), cur = ts[ts.length - 1];
    var done = ts.filter(function (t) { return t.finished; });
    return { open: CT.levelOpen(rows, T.crewId, q.id, level, T.mark, BANK), cur: cur, last: done.length ? done[done.length - 1] : null, answered: Object.keys(cur.answers).length };
  }
  function firstUnanswered(q, level) {
    var ts = triesOf(q.id, level), cur = ts[ts.length - 1], list = listOf(q, level);
    for (var i = 0; i < list.length; i++) if (!cur.answers[list[i].n]) return list[i].n;
    return null;
  }

  // "12/12 9:40 AM" from the row's own Anchorage clock text, never a parsed Date.
  function whenWord(at) {
    var s = String(at || '');
    var m = Number(s.slice(5, 7)), d = Number(s.slice(8, 10)), h = Number(s.slice(11, 13)), mi = s.slice(14, 16);
    if (!m || !d || isNaN(h)) return '';
    return m + '/' + d + ' ' + (h % 12 === 0 ? 12 : h % 12) + ':' + mi + ' ' + (h >= 12 ? 'PM' : 'AM');
  }

  // The status line under the heading. Drawn from what the outbox HOLDS, never from the last flush's result (a flush that joins one
  // in flight answers for the old batch, R32).
  function statusText() {
    var n = T.crewId ? OUTBOX.pending(T.crewId).length : 0;
    if (!n) return '';
    if (cardWait) return 'Your answers will be saved when Matt adds your card.';
    if (outcome === 'retry') return "No signal: they will be saved when it's back.";
    return 'Saving ' + n + (n === 1 ? ' answer…' : ' answers…');
  }
  function drawStatus() { var el = document.getElementById('tr_status'); if (el) el.textContent = statusText(); }

  // ---------- sending ----------
  function scheduleFlush(ms) { clearTimeout(flushT); flushT = setTimeout(function () { flushT = null; flushNow(ctxRef); }, ms); }
  async function flushNow(ctx) {
    var crewId = T.crewId;
    if (!ctx || !crewId || !OUTBOX.pending(crewId).length) return;
    var epoch = ctx.sessionSeq(), last = null, before = OUTBOX.pending(crewId);
    // The outbox hides the code; the screen needs it. And a half sent after the person changed (signed out, another signed in during
    // the first half's round trip) is refused here, never sent under the new token: those entries stay in the outbox for their own person.
    var spy = function (a, b) {
      if (epoch !== ctx.sessionSeq() || crewId !== T.crewId || !ctx.S.me || ctx.S.me.crew_id !== crewId) return Promise.resolve({ ok: false, code: 'signin' });
      return ctx.call(a, b).then(function (r) { last = r; return r; });
    };
    var out;
    try { out = await OUTBOX.flush(spy, crewId); } catch (e) { out = 'retry'; }
    if (epoch !== ctx.sessionSeq() || crewId !== T.crewId) return;   // signed out or another person since: the outbox keeps theirs
    // What left the outbox stays answered on screen (a person's answers from an earlier session go out now, and the record read at
    // open may not hold them yet).
    var held = OUTBOX.pending(crewId);
    before.forEach(function (e) { if (!held.some(function (h) { return sameAnswer(h, e); }) && !T.local.some(function (l) { return sameAnswer(l, e); })) T.local.push(e); });
    outcome = out;
    cardWait = false;
    if (out === 'signin') {
      if (last && last.code === 'signin') return ctx.signedOut(last.reason);   // the session ended
      cardWait = true;                                                         // pending_card: the card is not added yet; the answers wait
    }
    var here = ctx.S.tab === 'training' && ctx.S.me && ctx.S.me.crew_id === crewId;   // left the tab meanwhile: no timer; coming back flushes
    if (here && OUTBOX.pending(crewId).length) {
      if (out === 'retry' || out === 'signin') { clearTimeout(retryT); retryT = setTimeout(function () { retryT = null; flushNow(ctxRef); }, OUTBOX.nextDelay(attempt++)); }
      else scheduleFlush(FLUSH_MS);                                            // taken, and more came in (or past 30): the rest
    } else attempt = 0;
    drawStatus();
  }

  // ---------- reading ----------
  async function readTraining(ctx) {
    var mine = ++asks, epoch = ctx.sessionSeq(), crewId = T.crewId, r;
    try { r = await ctx.read('getTraining', {}); } catch (e) { r = { ok: false, code: 'network' }; }
    if (mine !== asks || epoch !== ctx.sessionSeq() || !ctx.S.me || crewId !== T.crewId || ctx.S.tab !== 'training') return;
    if (r && r.code === 'signin') return ctx.signedOut(r.reason);
    if (r && r.ok && Array.isArray(r.rows)) {
      T.rows = r.rows; T.mark = r.mark === undefined ? null : r.mark; T.loaded = true; T.note = '';
      writeCopy();
      if (!view) draw(ctx);
      return;
    }
    T.note = r && r.code !== 'network' && r.reason ? String(r.reason) : (T.loaded ? 'No signal. Showing the last copy.' : 'No signal. Your training comes back when you do.');
    if (!view) draw(ctx);
  }

  // ---------- the list ----------
  function levelButton(ctx, q, level) {
    var info = levelInfo(q, level), esc = ctx.esc, bits = '<span class="tr-ln">L' + level + '</span>';
    if (info.last) bits += ' <span class="tr-ok" aria-hidden="true">✓</span> <span class="tr-sc">' + info.last.right + ' of ' + info.last.total + '</span>';
    if (!info.cur.finished) bits += ' <span class="tr-go">' + (info.answered > 0 ? 'Continue' : 'Begin') + '</span>';
    return '<button class="tr-lv" data-trq="' + esc(q.id) + '" data-trl="' + level + '">' + bits + '</button>';
  }
  function listHtml(ctx) {
    var esc = ctx.esc, L = lang(), rows = allRows(), checks = CT.checks(rows, T.crewId);
    var h = '<section class="tr-head"><h2>My training</h2><div class="row"><button class="small" id="tr_refresh">Refresh</button></div></section>' +
      '<p class="muted" id="tr_status">' + esc(statusText()) + '</p>' + (T.note ? '<p class="muted" id="tr_note">' + esc(T.note) + '</p>' : '');
    if (!T.loaded) return h;
    h += '<h3 class="tr-h">Checked off</h3><ul class="tr-checks">' + BANK.CHECKOFFS.map(function (c) {
      var s = checks[c.id], on = !!(s && s.on);
      return '<li class="' + (on ? 'on' : 'off') + '" data-trc="' + esc(c.id) + '"><span class="tr-mark" aria-hidden="true">' + (on ? '✓' : '○') + '</span> <b data-no-es>' + esc(c[L]) + '</b> ' +
        (on ? '<span class="muted" data-no-es>' + esc((s.by_name ? s.by_name + ' · ' : '') + whenWord(s.at)) + '</span>' : '<span class="muted">not yet</span>') + '</li>';
    }).join('') + '</ul>';
    h += '<h3 class="tr-h">Quizzes</h3>' + BANK.QUIZZES.map(function (q) {
      var open = CT.levels(BANK, q.id).filter(function (l) { return levelInfo(q, l).open; });
      return '<section class="card tr-quiz" data-trquiz="' + esc(q.id) + '"><b class="tr-qname" data-no-es>' + esc(q[L]) + '</b><div class="tr-levels">' +
        open.map(function (l) { return levelButton(ctx, q, l); }).join('') + '</div></section>';
    }).join('');
    return h;
  }
  function wire(ctx) {
    var $ = ctx.$, main = $('main');
    main.onclick = function (ev) {
      var t = ev.target, el;
      if ((el = t.closest('[data-trl]'))) { openLevel(ctx, el.dataset.trq, Number(el.dataset.trl)); return; }
      if (t.closest('#tr_refresh')) { readTraining(ctx); flushNow(ctx); return; }
      if (t.closest('#tq_back')) { closeQuiz(ctx); ctx.syncHistory(); return; }
      if (t.closest('#tq_next')) { next(ctx); return; }
      if (t.closest('#tq_yes')) { answer(ctx, true); return; }
      if (t.closest('#tq_no')) { answer(ctx, false); return; }
      if (t.closest('#tq_say')) { speakStatement(ctx); return; }
      if (t.closest('#tq_answers')) { view.kind = 'answers'; draw(ctx); window.scrollTo(0, 0); return; }
      if (t.closest('#tq_endback')) { view.kind = 'end'; draw(ctx); window.scrollTo(0, 0); return; }
      if ((el = t.closest('[data-trsay]'))) { speakRow(ctx, Number(el.dataset.trsay)); return; }
    };
  }

  // ---------- the quiz ----------
  function topBar(ctx, q, withPos) {
    var L = lang(), list = listOf(q, view.level), idx = list.map(function (s) { return s.n; }).indexOf(view.n);
    return '<div class="tq-top"><button class="small" id="tq_back">Back</button>' +
      (withPos ? '<span class="tq-pos"><span>' + (idx + 1) + ' of ' + list.length + '</span></span>' : '<span class="tq-pos"></span>') +
      (withPos ? '<button class="tq-say" id="tq_say" aria-label="Read aloud">🔊</button>' : '') + '</div>' +
      '<p class="muted tq-qn"><span data-no-es>' + ctx.esc(q[L]) + '</span> <span>L' + view.level + '</span></p><p class="muted" id="tr_status">' + ctx.esc(statusText()) + '</p>';
  }
  function bigSmall(ctx, s) {
    var L = lang(), O = otherOf(L);
    return (s.pic && PICS[s.pic] ? '<div class="tq-pic" aria-hidden="true">' + PICS[s.pic] + '</div>' : '') +
      '<p class="tq-big" data-no-es>' + ctx.esc(s[L]) + '</p><p class="tq-small muted" data-no-es>' + ctx.esc(s[O]) + '</p>';
  }
  function answerLine(yes) { return yes ? 'The answer is Yes' : 'The answer is No'; }
  function quizHtml(ctx) {
    var q = quizOf(view.quiz), s = stmtOf(q, view.level, view.n), L = lang(), O = otherOf(L), h;
    h = '<section class="tq">' + topBar(ctx, q, true) + bigSmall(ctx, s) + '<p class="err tq-voice" id="tq_voice" role="status">' + ctx.esc(view.voice || '') + '</p>';
    if (!view.shown) {
      h += '<div class="tq-btns"><button class="tq-yes" id="tq_yes"><span aria-hidden="true">✓</span> <span>Yes</span></button>' +
        '<button class="tq-no" id="tq_no"><span aria-hidden="true">✗</span> <span>No</span></button></div>';
    } else {
      h += '<div class="tq-fb ' + (view.shown.right ? 'right' : 'wrong') + '" role="status">' +
        (view.shown.right ? '<b>Right</b>' : '<b>' + answerLine(s.yes) + '</b>' +
          (pick(s, 'fix', L) ? '<p class="tq-fix" data-no-es>' + ctx.esc(pick(s, 'fix', L)) + '</p>' : '') +
          (pick(s, 'fix', O) ? '<p class="tq-fix muted" data-no-es>' + ctx.esc(pick(s, 'fix', O)) + '</p>' : '')) +
        '</div><button class="primary tq-next" id="tq_next">Next one</button>';
    }
    return h + '</section>';
  }
  function endHtml(ctx) {
    var q = quizOf(view.quiz), ts = triesOf(view.quiz, view.level), t = ts[ts.length - 1];
    return '<section class="tq">' + topBar(ctx, q, false) +
      '<h2 class="tq-score"><span aria-hidden="true">✓</span> <span>' + t.right + ' of ' + t.total + '</span></h2>' +
      '<div class="tq-btns"><button class="primary" id="tq_answers">See answers</button><button id="tq_back2">Done</button></div></section>';
  }
  function answersHtml(ctx) {
    var q = quizOf(view.quiz), list = listOf(q, view.level), ts = triesOf(view.quiz, view.level), t = ts[ts.length - 1], L = lang(), O = otherOf(L);
    var missed = list.filter(function (s) { return t.missed.indexOf(s.n) !== -1; });
    var rest = list.filter(function (s) { return t.missed.indexOf(s.n) === -1; });
    var h = '<section class="tq">' + topBar(ctx, q, false) + '<h2 class="tq-score"><span aria-hidden="true">✓</span> <span>' + t.right + ' of ' + t.total + '</span></h2>';
    h += missed.concat(rest).map(function (s) {
      var a = t.answers[s.n], miss = t.missed.indexOf(s.n) !== -1;
      return '<article class="card tq-a ' + (miss ? 'missed' : 'ok') + '" data-trs="' + s.n + '">' + bigSmall(ctx, s) +
        '<p class="tq-youl"><span>You said</span> <b>' + (a && a.said ? 'Yes' : 'No') + '</b></p>' +
        '<p class="tq-youl"><span>Right answer</span> <b>' + (s.yes ? 'Yes' : 'No') + '</b></p>' +
        (miss && pick(s, 'fix', L) ? '<p class="tq-fix" data-no-es>' + ctx.esc(pick(s, 'fix', L)) + '</p>' : '') +
        (miss && pick(s, 'fix', O) ? '<p class="tq-fix muted" data-no-es>' + ctx.esc(pick(s, 'fix', O)) + '</p>' : '') +
        '<button class="small tq-say" data-trsay="' + s.n + '" aria-label="Read aloud">🔊</button></article>';
    }).join('');
    return h + '<div class="row"><button id="tq_endback">Back</button></div></section>';
  }

  function hideSwitch(ctx) { var sw = ctx.$('crewsw'); if (sw) sw.hidden = true; }
  function draw(ctx) {
    var $ = ctx.$;
    if (!view) $('main').innerHTML = listHtml(ctx);
    else {
      hideSwitch(ctx);   // the quiz has the whole screen: the buttons must show without a scroll on the smallest phone
      $('main').innerHTML = view.kind === 'quiz' ? quizHtml(ctx) : view.kind === 'end' ? endHtml(ctx) : answersHtml(ctx);
      var b2 = $('tq_back2'); if (b2) b2.onclick = function () { closeQuiz(ctx); ctx.syncHistory(); };
    }
    wire(ctx);
  }

  function openLevel(ctx, quizId, level) {
    var q = quizOf(quizId);
    if (!q || !T.loaded || !levelInfo(q, level).open) return;
    var info = levelInfo(q, level), n = firstUnanswered(q, level);
    view = { quiz: quizId, level: level, n: n, shown: null, voice: '', kind: info.cur.finished || n === null ? 'end' : 'quiz' };
    draw(ctx); window.scrollTo(0, 0);
    flushNow(ctx);
    ctx.syncHistory();
  }
  function closeQuiz(ctx) {
    view = null;
    if (ctx) ctx.render();
  }

  function answer(ctx, yes) {
    if (!view || view.kind !== 'quiz' || view.shown) return;
    var q = quizOf(view.quiz), s = stmtOf(q, view.level, view.n), L = lang();
    var cur = CT.currentTry(allRows(), T.crewId, view.quiz, view.level);
    var e = { quiz: view.quiz, level: view.level, num: s.n, said: yes, try: cur, crew_id: T.crewId };
    OUTBOX.add(e);
    T.local.push(e);
    view.shown = { said: yes, right: yes === s.yes };
    view.voice = '';
    draw(ctx);
    // Spoken right after the tap (a phone speaks only from a tap): "Right", or the answer and the fix.
    var text = view.shown.right ? said('Right') : said(answerLine(s.yes)) + '. ' + (pick(s, 'fix', L) || '');
    view.voice = voiceLine(SPEAK.say(text, L), L);
    var v = document.getElementById('tq_voice'); if (v) v.textContent = view.voice;
    scheduleFlush(FLUSH_MS);
  }
  function next(ctx) {
    if (!view || view.kind !== 'quiz') return;
    var q = quizOf(view.quiz), n = firstUnanswered(q, view.level);
    view.shown = null; view.voice = '';
    if (n === null) { view.kind = 'end'; readTraining(ctx); } else view.n = n;   // a level ends: the server's rows are read again
    draw(ctx); window.scrollTo(0, 0);
  }

  function voiceLine(res, l) {
    if (res === 'ok') return '';
    if (res === 'no-voice') return l === 'es' ? 'This phone has no Spanish voice.' : 'This phone has no English voice.';
    return "This phone can't read aloud.";
  }
  // A statement ends its own sentence or not: one full stop, never two.
  function stop1(t) { return /[.!?]$/.test(t) ? t : t + '.'; }
  function speakStatement(ctx) {
    var q = quizOf(view.quiz), s = stmtOf(q, view.level, view.n), L = lang();
    view.voice = voiceLine(SPEAK.say(s[L], L), L);
    var v = document.getElementById('tq_voice'); if (v) v.textContent = view.voice;
  }
  // A row of "See answers": the statement, then what is right (and the fix for a missed one).
  function speakRow(ctx, n) {
    var q = quizOf(view.quiz), s = stmtOf(q, view.level, n), L = lang();
    var ts = triesOf(view.quiz, view.level), t = ts[ts.length - 1], miss = t.missed.indexOf(n) !== -1;
    var res = SPEAK.say(stop1(s[L]) + ' ' + said(answerLine(s.yes)) + '.' + (miss && pick(s, 'fix', L) ? ' ' + pick(s, 'fix', L) : ''), L);
    var row = document.querySelector('[data-trs="' + n + '"]'), old = row && row.querySelector('.tq-rowvoice');
    if (old) old.remove();
    if (row && res !== 'ok') row.insertAdjacentHTML('beforeend', '<p class="err tq-rowvoice">' + voiceLine(res, L) + '</p>');
  }

  // ---------- the screen ----------
  function drawAdmin(ctx) {
    ctx.$('main').innerHTML = '<section class="tr-head"><h2>Training</h2></section><p class="muted">The trainers\' Training screen comes next.</p>';
  }
  function render(ctx) {
    ctxRef = ctx;
    var me = ctx.S.me;
    if (!me) return;
    if (me.role === 'admin' || !me.crew_id) { drawAdmin(ctx); return; }
    if (T.crewId !== me.crew_id) { stop(); T = fresh(); T.crewId = me.crew_id; }
    if (!T.loaded) { var c = readCopy(me.crew_id); if (c) { T.rows = c.rows; T.mark = c.mark === undefined ? null : c.mark; T.loaded = true; } }
    draw(ctx);
    readTraining(ctx);
    flushNow(ctx);
  }
  // The app is back on screen: send what waits and read again.
  function wake(ctx) {
    ctxRef = ctx;
    if (!ctx.S.me || ctx.S.tab !== 'training' || ctx.S.me.role === 'admin' || !T.crewId) return;
    flushNow(ctx);
    if (!view) readTraining(ctx);
  }

  return { render: render, forget: forget, leave: leave, wake: wake, quizOpen: function () { return !!view; }, closeQuiz: closeQuiz,
    // for the page's tests: what the screen thinks
    state: function () { return { crewId: T.crewId, view: view, loaded: T.loaded, rows: T.rows, pending: T.crewId ? OUTBOX.pending(T.crewId).length : 0 }; } };
});
