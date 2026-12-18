(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./training'), require('./trainbank'), require('./trainpics'), require('./speak'), require('./trainoutbox'), require('./trainsheet'));
  else root.SnowTrainingUI = factory(root.CrewTraining, root.CrewTrainBank, root.SnowTrainPics, root.SnowSpeak, root.SnowTrainOutbox, root.CrewTrainSheet);
})(this, function (CT, BANK, PICS, SPEAK, OUTBOX, SHEET) {
  'use strict';

  // The crew's Training screen and the quiz (Task 9, design 12/9/26). Crew and leads see only their own check-offs and scores.
  // One read per opening (getTraining: their own rows and the pass mark); the last reply is kept on this phone under 'snow-training'
  // (wiped at sign-out) and drawn first. An answer is drawn at once and queued in the outbox (lib/trainoutbox.js, per person, it
  // survives a sign-out on purpose: a shared truck phone sends each person's own answers when THEY next open Training). What is
  // answered on screen = the server's rows + this session's answers + this person's outbox, the first answer to a statement winning.
  // The statements, quiz names and check-off names carry their own Spanish (lib/trainbank.js) and sit under data-no-es.
  var KEY = 'snow-training';
  var FLUSH_MS = 300;   // quick taps go out together
  var POLL_MS = 30000;  // the trainers' screen re-reads the record this often (getTraining timed ~5 s median, 3.5-11.8 s, on a live tab 12/11/26)
  var CLASS_MS = 5000, CLASS_IDLE_MS = 15000;   // getClass: every 5 s while a class is open, every 15 s when not (design 12/16/26)
  var pollT = null, reading = 0;   // the one poll timer; reads in flight (a tick never starts a read while one is out)

  function fresh() { return { crewId: null, rows: [], mark: null, loaded: false, local: [], note: '' }; }
  var T = fresh();
  // The class (Task 4, 12/17/26): what getClass last said. A phone ticked Here (held) while a class is open shows only the trainer's question.
  // said = this session's tap per class question, so the screen answers at once; the server's my_said wins once it knows.
  var C = { cls: null, said: {}, loaded: false, drawnAt: 0, voice: '' };
  var classT = null, classReading = 0;
  var view = null;      // null = the list; else { kind: 'quiz' | 'end' | 'answers', quiz, level, n, shown, voice }
  var asks = 0;         // the newest read wins
  var flushT = null, retryT = null, attempt = 0, outcome = '', cardWait = false;
  var ctxRef = null;
  var TAP_GUARD_MS = 400;   // F2: a tap-safety timing (a double tap), not a business value

  // ---------- small things ----------
  function lang() { return typeof SnowEs !== 'undefined' && SnowEs.lang && SnowEs.lang() === 'es' ? 'es' : 'en'; }
  function otherOf(l) { return l === 'es' ? 'en' : 'es'; }
  // An app sentence in the phone's language, for speaking (the screen's own words are translated by the page; speech is not on the page).
  function said(s) { return lang() === 'es' && typeof SnowEs !== 'undefined' ? SnowEs.translateString(s) : s; }
  function quizOf(id) { var qs = BANK.QUIZZES; for (var i = 0; i < qs.length; i++) if (qs[i].id === id) return qs[i]; return null; }
  function listOf(q, level) { return q ? CT.statements(BANK, q.id, level) : []; }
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
  function forget() { stop(); clearTimeout(pollT); pollT = null; stopClass(); stopBar(); AC = { cls: null, busy: false, err: '' }; C = { cls: null, said: {}, loaded: false, drawnAt: 0, voice: '' }; A = adminFresh(); T = fresh(); try { localStorage.removeItem(KEY); } catch (e) { /* nothing to clear */ } }
  // Leaving the screen (another tab, the sign-in screen): the quiz view and the timers stop; the person's answers wait in the outbox.
  function leave() { if (view) view = null; A.detail = null; A.roll = false; clearTimers(); clearTimeout(pollT); pollT = null; stopClass(); stopBar(); }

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
    // I1: an answer only this page holds (the storage refused it) is lost if Training closes, so this line comes first.
    if (OUTBOX.unsaved(T.crewId)) return "This phone's storage is full: keep Training open until your answers are saved.";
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
    if (out === 'dropped' && (C.cls || Object.keys(C.said).length)) { C.said = {}; readClass(ctx); }   // refused for good (the class moved on): what the server holds is the truth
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
      if (!view || classHeld()) draw(ctx);
      return;
    }
    T.note = r && r.code !== 'network' && r.reason ? String(r.reason) : (T.loaded ? 'No signal. Showing the last copy.' : 'No signal. Your training comes back when you do.');
    if (!view) draw(ctx);
  }

  // ---------- the class (crew side) ----------
  function classHeld() { return !!(C.cls && C.cls.held); }
  // What this phone knows it said to the class's current question: the server's word, else this session's tap in the same try.
  function classSaid() {
    var c = C.cls;
    if (!c || c.num === null || c.num === undefined) return null;
    if (c.my_said === true || c.my_said === false) return c.my_said;
    var e = C.said[c.class_id + '|' + c.num];
    return e && e.try === c.my_try ? e.said : null;
  }
  // The person's own class try (rows read + this session's taps + the outbox), or null.
  function classTry(c) {
    if (!c || !c.my_try) return null;
    var ts = CT.tries(allRows(), T.crewId, c.quiz, c.level, BANK);
    return ts[c.my_try - 1] || null;
  }
  function classScreenHtml(ctx) {
    var c = C.cls, q = quizOf(c.quiz), L = lang(), O = otherOf(L), esc = ctx.esc;
    var h = '<section class="tq tq-class"><div class="tq-top"><span class="tq-pos"></span>' + (c.num !== null && c.num !== undefined ? '<button class="tq-say" id="tq_say" aria-label="Read aloud">🔊</button>' : '') + '</div>' +
      '<p class="muted tq-qn"><span>Class:</span> <span data-no-es>' + esc(q ? q[L] : c.quiz) + '</span> <span>L' + c.level + '</span></p>' +
      '<p class="muted" id="tr_status">' + esc(statusText()) + '</p>';
    var s = c.num === null || c.num === undefined || !q ? null : stmtOf(q, c.level, c.num);
    if (!s) {   // the results screen (num null): this person's own score for the class level, then Wait for Matt
      var t = classTry(c);
      if (t) h += '<h2 class="tq-score"><span aria-hidden="true">✓</span> <span>' + t.right + ' of ' + t.total + '</span></h2>';
      return h + '<p class="tq-wait" id="tq_wait" role="status">Wait for Matt</p></section>';
    }
    var mine = classSaid();
    h += bigSmall(ctx, s) + '<p class="err tq-voice" id="tq_voice" role="status">' + esc(C.voice || '') + '</p>';
    if (mine === null) {
      h += c.shown ? answerFixHtml(ctx, s) :
        '<div class="tq-btns"><button class="tq-yes" id="tq_yes"><span aria-hidden="true">✓</span> <span>Yes</span></button>' +
        '<button class="tq-no" id="tq_no"><span aria-hidden="true">✗</span> <span>No</span></button></div>';
    } else if (!c.shown) {
      h += '<p class="tq-wait" id="tq_wait" role="status">Answer saved. Wait for Matt.</p>';
    } else {
      var right = mine === s.yes;
      h += '<div class="tq-fb ' + (right ? 'right' : 'wrong') + '" role="status">' +
        (right ? '<b>Right</b>' : '<b>' + answerLine(s.yes) + '</b>' +
          (pick(s, 'fix', L) ? '<p class="tq-fix" data-no-es>' + esc(pick(s, 'fix', L)) + '</p>' : '') +
          (pick(s, 'fix', O) ? '<p class="tq-fix muted" data-no-es>' + esc(pick(s, 'fix', O)) + '</p>' : '')) + '</div>';
    }
    return h + '</section>';
  }
  // After Show answer, for a phone that did not answer: the answer and its fix, with no Right / wrong of its own and no buttons.
  function answerFixHtml(ctx, s) {
    var L = lang(), O = otherOf(L), esc = ctx.esc;
    return '<div class="tq-fb" role="status"><b>' + answerLine(s.yes) + '</b>' +
      (pick(s, 'fix', L) ? '<p class="tq-fix" data-no-es>' + esc(pick(s, 'fix', L)) + '</p>' : '') +
      (pick(s, 'fix', O) ? '<p class="tq-fix muted" data-no-es>' + esc(pick(s, 'fix', O)) + '</p>' : '') + '</div>';
  }
  // The statement, or after Show answer the right answer and its fix. Only from a tap: a phone speaks only from one.
  function classSpeak(ctx) {
    var c = C.cls, q = quizOf(c.quiz), s = q && c.num !== null ? stmtOf(q, c.level, c.num) : null, L = lang();
    if (!s) return;
    var mine = classSaid(), text = s[L];
    if (c.shown && mine !== null) text = mine === s.yes ? said('Right') : said(answerLine(s.yes)) + '. ' + (pick(s, 'fix', L) || '');
    C.voice = voiceLine(SPEAK.say(text, L), L);
    var v = document.getElementById('tq_voice'); if (v) v.textContent = C.voice;
  }
  function classAnswer(ctx, yes) {
    var c = C.cls;
    if (!c || !c.held || c.shown || c.num === null || !c.my_try || classSaid() !== null) return;
    var gd = Date.now() - (C.drawnAt || 0); if (0 <= gd && gd < TAP_GUARD_MS) return;   // a double tap never answers a question nobody has read
    // The server judges the try: an answer sent with any other number is written but never counted in the class.
    var e = { quiz: c.quiz, level: c.level, num: c.num, said: yes, try: c.my_try, crew_id: T.crewId, tapped_at: Date.now() };
    OUTBOX.add(e);
    C.said[c.class_id + '|' + c.num] = { said: yes, try: c.my_try };
    C.voice = '';
    draw(ctx);
    flushNow(ctx);   // at once: the trainer is waiting on the count
  }
  function stopClass() { clearTimeout(classT); classT = null; classReading++; }
  // R11 (final fix wave): the crew's class screen never shows how many answered or how many are Here, so a change in those alone does not
  // redraw it (no Yes / No replaced under a finger every poll while the room answers).
  function crewSig(c) { if (!c) return JSON.stringify(c); var o = Object.assign({}, c); delete o.answered; delete o.here_count; return JSON.stringify(o); }
  async function readClass(ctx) {
    var mine = ++classReading, epoch = ctx.sessionSeq(), crewId = T.crewId, r;
    try { r = await ctx.read('getClass', {}); } catch (e) { r = { ok: false, code: 'network' }; }
    if (mine !== classReading || epoch !== ctx.sessionSeq() || !ctx.S.me || crewId !== T.crewId || ctx.S.tab !== 'training') return;
    if (r && r.code === 'signin') return ctx.signedOut(r.reason);
    if (!(r && r.ok === true && r.hasOwnProperty('class'))) return;   // no signal or an old server: the screen stays as it was
    var prev = C.cls, was = crewSig(prev), wasHeld = classHeld(), c = r.class || null;
    C.cls = c; C.loaded = true;
    if (c && (!prev || c.num !== prev.num || prev.class_id !== c.class_id)) { C.drawnAt = Date.now(); C.voice = ''; }   // a new question: the tap guard starts again
    if (!c) C.said = {};
    if (c && c.held) view = null;   // a quiz open when the class began is left behind: when the class ends the person gets the list, not that quiz
    if (classT && !!prev !== !!c) scheduleClass(ctx);   // a class began or ended while the timer waited: its pace changes now (5 s with a class, 15 s without)
    if (was === crewSig(c) && wasHeld === classHeld()) return;
    if (classHeld() || wasHeld) {
      var moved = !wasHeld || !prev || !c || prev.num !== c.num || prev.class_id !== c.class_id;
      draw(ctx);
      if (c && c.held && c.num === null && moved) readTraining(ctx);   // the score is worked from the person's rows: read them again
      if (moved) window.scrollTo(0, 0);
    }
  }
  // The class poll: only while the Training screen is on screen and the page visible. The next tick is set even when a draw throws.
  function scheduleClass(ctx) {
    clearTimeout(classT);
    classT = setTimeout(async function () {
      classT = null;
      if (!ctx.S.me || ctx.S.tab !== 'training' || ctx.S.me.role === 'admin' || !ctx.S.me.crew_id) return;   // off the screen: render / wake start it again
      try { if (document.visibilityState === 'visible') await readClass(ctx); }
      finally { if (ctx.S.me && ctx.S.tab === 'training' && T.crewId) scheduleClass(ctx); }
    }, C.cls ? CLASS_MS : CLASS_IDLE_MS);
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
      if (t.closest('#tq_yes')) { if (classHeld()) classAnswer(ctx, true); else answer(ctx, true); return; }
      if (t.closest('#tq_no')) { if (classHeld()) classAnswer(ctx, false); else answer(ctx, false); return; }
      if (t.closest('#tq_say')) { if (classHeld()) classSpeak(ctx); else speakStatement(ctx); return; }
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
    if (classHeld()) { $('main').innerHTML = classScreenHtml(ctx); wire(ctx); return; }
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
    view = { quiz: quizId, level: level, n: n, shown: null, voice: '', drawnAt: Date.now(), answeredAt: 0, kind: info.cur.finished || n === null ? 'end' : 'quiz' };
    draw(ctx); window.scrollTo(0, 0);
    flushNow(ctx);
    ctx.syncHistory();
  }
  function closeQuiz(ctx) {
    view = null; A.detail = null; A.roll = false;
    if (ctx) ctx.render();
  }

  function answer(ctx, yes) {
    if (!view || view.kind !== 'quiz' || view.shown) return;
    var gd = Date.now() - (view.drawnAt || 0); if (0 <= gd && gd < TAP_GUARD_MS) return;   // F2: a quick second tap never answers a statement nobody has read
    var q = quizOf(view.quiz), s = stmtOf(q, view.level, view.n), L = lang();
    var cur = CT.currentTry(allRows(), T.crewId, view.quiz, view.level);
    var e = { quiz: view.quiz, level: view.level, num: s.n, said: yes, try: cur, crew_id: T.crewId, tapped_at: Date.now() };   // F1p: the server files it under the tap time
    OUTBOX.add(e);   // false: the storage refused it, and the outbox keeps it in memory (I1); statusText says so
    T.local.push(e);
    view.shown = { said: yes, right: yes === s.yes };
    view.answeredAt = Date.now();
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
    var gn = Date.now() - (view.answeredAt || 0); if (view.shown && 0 <= gn && gn < TAP_GUARD_MS) return;   // F2: a double tap on Next does not skip the result
    var q = quizOf(view.quiz), n = firstUnanswered(q, view.level);
    view.shown = null; view.voice = ''; view.drawnAt = Date.now();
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

  // ---------- the trainers' screen (Task 10) ----------
  // Matt and the dispatcher: Crew -> Training. One read per opening (getTraining answers EVERY row, the pass mark and `staff`, the card ids
  // that are not on the list: the server's staffIds_, never worked out here). Nothing of it is kept on the phone (it holds everyone's
  // answers) and sign-out drops it. A chip tap, Fresh try and the pass mark each send one call; the reply's row is added to these rows.
  // rev counts every change of rows (a read, a row added: I4's caches key on it); mine = ids of rows this phone added (M1); failed = the
  // server's sheets_failed (M3); daysDrawn = the day box's options as last drawn (M2).
  function adminFresh() {
    return { epoch: -1, rows: [], mark: null, staff: [], loaded: false, day: 'today', q: '', detail: null, busy: {}, note: '',
      rev: 0, mine: {}, memo: {}, failed: [], trelloFailed: [], daysDrawn: '',
      roll: false, showAll: false, rollQ: '', post: undefined, ticking: null, tickNote: '' };
  }
  var A = adminFresh();

  function todayStr() {
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function dayWord(day) { return Number(day.slice(5, 7)) + '/' + Number(day.slice(8, 10)); }
  function pickDay() { return A.day === 'today' ? todayStr() : A.day; }
  function listedPeople(ctx) { return CT.listed(ctx.S.crew || [], A.staff); }
  function onScreen(ctx) { return !!ctx.S.me && ctx.S.tab === 'training' && (ctx.S.me.role === 'admin' || !ctx.S.me.crew_id) && !!ctx.$('main').querySelector('[data-tascreen]'); }
  function addRow(r) {
    if (!r || typeof r !== 'object') return;
    if (r.id && A.rows.some(function (x) { return x.id === r.id; })) return;
    A.rows.push(r); A.rev++;
    if (r.id) A.mine[r.id] = true;
  }
  // M1 (final review 12/10/26): a read that left before a row was added here (a chip, Fresh try) does not hold it. Keep such a row until a
  // read does (rows are only ever added, never taken away, so a row the read lacks is one it has not seen yet).
  function mergeRead(rows) {
    var ids = {};
    rows.forEach(function (x) { if (x && x.id) ids[x.id] = true; });
    var kept = A.rows.filter(function (x) { return x && x.id && A.mine[x.id] && !ids[x.id]; });
    Object.keys(A.mine).forEach(function (id) { if (ids[id]) delete A.mine[id]; });
    return rows.concat(kept);
  }

  // I4 (final review 12/10/26): what is built from the rows is built once per change (A.rev), the pass mark, the staff list, the roster or
  // the day, never per keystroke or redraw. Search crew filters the people of the model already built.
  function memo(name, key, make) {
    var c = A.memo[name];
    if (c && c.key.length === key.length && c.key.every(function (k, i) { return k === key[i]; })) return c.val;
    var val = make();
    A.memo[name] = { key: key, val: val };
    return val;
  }
  function daysList() { return memo('days', [A.rev, A.staff], function () { return CT.trainingDays(A.rows, A.staff, BANK); }); }
  function modelNow(ctx) {
    var crew = ctx.S.crew || [], day = A.day === 'all' ? 'all' : pickDay();
    return memo('model', [A.rev, A.mark, A.staff, crew, day], function () {
      return day === 'all' ? CT.everyoneModel(A.rows, crew, A.staff, BANK, A.mark) : CT.dayModel(A.rows, crew, A.staff, day, BANK);
    });
  }
  function checksOf(id) {
    var map = memo('checks', [A.rev], function () { return {}; });
    return map['#' + id] || (map['#' + id] = CT.checks(A.rows, id));
  }
  // Here is a per-day mark (12/11/26): the newest Here row whose own `at` falls on that day. The other six items stay once done.
  function hereOnDay(id, day) {
    var map = memo('here', [A.rev], function () { return {}; }), k = id + '|' + day;
    if (!Object.prototype.hasOwnProperty.call(map, k)) { var r = CT.hereOn(A.rows, id, day); map[k] = !!(r && r.on === true); }
    return map[k];
  }
  function hereToday(id) { return hereOnDay(id, todayStr()); }
  // The day the Here chip shows: Everyone shows today's; a picked day shows that day (display only unless it is today).
  function hereShownOn(id) { return hereOnDay(id, A.day === 'all' ? todayStr() : pickDay()); }
  function herePast() { return A.day !== 'all' && pickDay() !== todayStr(); }
  // Roll call (12/11/26): the day the Here boxes show (Everyone shows today's) and who is Here on it. hereIds(day) is also for the pieces that
  // follow (the day's sheet, the Board shortcut): the ids on the training list with a standing Here mark that day.
  function hereDay() { return A.day === 'all' ? todayStr() : pickDay(); }
  function hereIds(day) {
    var ctx = ctxRef; if (!ctx || !ctx.S) return [];
    return listedPeople(ctx).filter(function (c) { return hereOnDay(c.id, day); }).map(function (c) { return c.id; });
  }
  function hereCount(ctx) {
    var day = hereDay();
    return (day === todayStr() ? 'Here today: ' : 'Here ' + dayWord(day) + ': ') + hereIds(day).length + ' of ' + listedPeople(ctx).length;
  }
  // The list shows only the people Here when the day is today and anyone is Here; Show everyone turns that off.
  function todayView() { return A.day !== 'all' && pickDay() === todayStr(); }
  function failText(r) { return 'Not saved: ' + (r && r.reason ? r.reason : 'try again'); }

  function span(ctx, noEs, text) { return '<span' + (noEs ? ' data-no-es' : '') + '>' + ctx.esc(text) + '</span>'; }
  var DOT = '<span aria-hidden="true"> · </span>';

  // The summary line of a person: that day's quiz lines, or the season ("General quiz L1 10/12 · Shovel Command —").
  function summaryHtml(ctx, id, model) {
    var L = lang();
    if (A.day === 'all') {
      var p = model.people.filter(function (x) { return x.id === id; })[0], bits = [];
      BANK.QUIZZES.forEach(function (q) {
        var best = null;
        ((p && p.quizzes) || []).filter(function (e) { return e.quiz === q.id; }).forEach(function (e) {
          var done = e.tries.filter(function (t) { return t.finished; });
          if (done.length) best = { level: e.level, t: done[done.length - 1] };   // levels come in order: the last one with a finished try is the highest
        });
        bits.push(best ? span(ctx, true, q[L]) + ' <span>L' + best.level + '</span> <span>' + best.t.right + '/' + best.t.total + '</span>'
          : span(ctx, true, q[L]) + ' <span>—</span>');
      });
      return bits.join(DOT);
    }
    var d = model.people.filter(function (x) { return x.id === id; })[0];
    if (!d || !d.quizzes.length) return '<span>Nothing this day</span>';
    return d.quizzes.map(function (e) {
      var q = quizOf(e.quiz);
      return span(ctx, true, q[L]) + ' <span>L' + e.level + '</span>' + (e.try > 1 ? ' <span>try ' + e.try + '</span>' : '') + ' ' +
        (e.finished ? '<span>' + e.right + ' of ' + e.total + '</span>' : '<span>' + e.answered + ' of ' + e.total + ' answered (not finished)</span>');
    }).join(DOT);
  }
  function chipHtml(ctx, id, c, checks) {
    var s = checks[c.id], on = !!(s && s.on), busy = !!A.busy[id + '|' + c.id], past = false;
    if (c.id === 'here') { on = hereShownOn(id); past = herePast(); }
    return '<button class="ta-chip' + (on ? ' on' : '') + '" data-tac="' + ctx.esc(c.id) + '" data-crew="' + ctx.esc(id) + '" aria-pressed="' + on + '"' +
      (past ? ' disabled title="Here can be ticked only for today"' : '') +
      (busy ? ' disabled aria-busy="true"' : '') + '><span aria-hidden="true">' + (on ? '✓' : '○') + '</span> ' + span(ctx, true, c[lang()]) + '</button>';
  }
  function peopleHtml(ctx) {
    var people = listedPeople(ctx), q = A.q.trim().toLowerCase();
    if (!people.length) return '<p class="muted">Nobody on the training list yet.</p>';
    var hereN = todayView() ? hereIds(todayStr()).length : 0, only = hereN > 0 && !A.showAll, line = '';
    if (hereN > 0) line = '<p class="ta-hereline"><button class="small" id="ta_showall">' + (only ? 'Show everyone' : 'Show only Here') + '</button></p>';
    if (only) people = people.filter(function (c) { return hereToday(c.id); });
    if (q) people = people.filter(function (c) { return String(c.name).toLowerCase().indexOf(q) !== -1; });
    if (!people.length) return line + '<p class="muted">Nobody found.</p>';
    var model = modelNow(ctx);
    return line + people.map(function (c) {
      var checks = checksOf(c.id);
      return '<article class="card ta-person" data-taperson="' + ctx.esc(c.id) + '"><button class="ta-name" data-taopen="' + ctx.esc(c.id) + '"><span data-no-es>' + ctx.esc(c.name) + '</span></button>' +
        '<div class="ta-chips">' + BANK.CHECKOFFS.map(function (k) { return chipHtml(ctx, c.id, k, checks); }).join('') + '</div>' +
        '<p class="ta-sum">' + summaryHtml(ctx, c.id, model) + '</p></article>';
    }).join('');
  }
  function drawList(ctx) { var el = document.getElementById('ta_list'); if (el) el.innerHTML = peopleHtml(ctx); }
  function drawBar(ctx) { var el = document.getElementById('ta_roll'); if (el) el.textContent = 'Roll call · ' + hereCount(ctx); }
  // A change to the rows redraws whichever of the two screens is open.
  function redraw(ctx) { if (A.roll) { drawRollList(ctx); drawBoardSlot(ctx); } else { drawList(ctx); drawBar(ctx); drawClass(ctx); } }

  // ---------- the class line (12/11/26) ----------
  // One entry per quiz LEVEL that anyone among the Here people started on `day`. done = the person's newest try of the level is finished and
  // its last answer falls on that day; answering = that newest try has an answer on that day but is not finished; notStarted = the rest of
  // the Here people. "That day" = the first ten characters of a row's `at`. Pure: rows, ids and bank in, numbers out.
  function classLines(rows, ids, day, bank) {
    var out = [];
    bank.QUIZZES.forEach(function (q) {
      CT.levels(bank, q.id).forEach(function (level) {
        var done = 0, answering = 0;
        ids.forEach(function (id) {
          var ts = CT.tries(rows, id, q.id, level, bank), cur = ts[ts.length - 1];
          if (!cur) return;
          if (cur.finished) { if (String(cur.finished_at).slice(0, 10) === day) done++; return; }
          var any = Object.keys(cur.answers).some(function (k) { return String(cur.answers[k].at).slice(0, 10) === day; });
          if (any) answering++;
        });
        if (done + answering > 0) out.push({ quiz: q.id, level: level, done: done, answering: answering, notStarted: ids.length - done - answering });
      });
    });
    return out;
  }
  function classHtml(ctx) {
    if (A.day === 'all') return '';
    var day = pickDay(), ids = hereIds(day);
    if (!ids.length) return '';
    var L = lang();
    // M1 (final review): classLines scans the rows per level per Here person, so it is worked out once per change (a new read or a tick moves A.rev).
    var lines = memo('class', [A.rev, day, ids.join(',')], function () { return classLines(A.rows, ids, day, BANK); });
    return lines.map(function (l) {
      var name = quizOf(l.quiz)[L] + (l.level > 1 ? ' L' + l.level : '');
      return '<p class="ta-classline">' + span(ctx, true, name + ':') + ' <span>' + l.done + ' done · ' + l.answering + ' answering · ' + l.notStarted + ' not started</span></p>';
    }).join('');
  }
  function drawClass(ctx) { var el = document.getElementById('ta_class'); if (el) el.innerHTML = classHtml(ctx); }

  // The record updates itself while the Training list is up. ONE timer chain, set again when a tick ends (never two reads at once); a tick
  // reads only while the list is on screen, the page is visible, the day is not Everyone, roll call is not open and Present is not open.
  function pollOk(ctx) {
    return onScreen(ctx) && document.visibilityState === 'visible' && A.day !== 'all' && !A.roll &&
      !(typeof SnowTrainPresent !== 'undefined' && SnowTrainPresent.isOpen());
  }
  function schedulePoll(ctx) {
    clearTimeout(pollT);
    pollT = setTimeout(async function () {
      pollT = null;
      if (!ctx.S.me || ctx.S.tab !== 'training' || !(ctx.S.me.role === 'admin' || !ctx.S.me.crew_id)) return;   // off the screen: render / wake start it again
      // I3 (final review): the next tick is set even when a draw inside the read throws, so the poll never dies silently.
      try { if (!reading && pollOk(ctx)) await readAdmin(ctx); }
      finally { if (ctx.S.me && ctx.S.tab === 'training') schedulePoll(ctx); }
    }, POLL_MS);
  }

  // ---------- roll call (12/11/26) ----------
  // Names only, A to Z, a Here box each (the same trainCheck call as the chip, through tapChip). On a picked past day it shows only.
  // The Board shortcut ticks the people on tonight's posted Board who are on the training list, one call at a time.
  function rollListHtml(ctx) {
    var people = listedPeople(ctx), past = herePast(), day = hereDay(), items;
    if (typeof SnowGroupList !== 'undefined') items = SnowGroupList.people(people, { query: A.rollQ }).items;
    else { var q = A.rollQ.trim().toLowerCase(); items = people.filter(function (c) { return String(c.name).toLowerCase().indexOf(q) !== -1; }).map(function (c) { return { person: c }; }); }
    if (!items.length) return '<p class="muted">Nobody found.</p>';
    return items.map(function (it) {
      if (it.letter) return '<div class="grp-letter" data-no-es>' + ctx.esc(it.letter) + '</div>';
      var id = it.person.id, on = hereOnDay(id, day), busy = !!A.busy[id + '|here'];
      return '<button class="ta-chip ta-roll' + (on ? ' on' : '') + '" data-tar="' + ctx.esc(id) + '" aria-pressed="' + on + '"' +
        (past ? ' disabled title="Here can be ticked only for today"' : '') + (busy ? ' disabled aria-busy="true"' : '') +
        '><span aria-hidden="true">' + (on ? '✓' : '○') + '</span> ' + span(ctx, true, it.person.name) + '</button>';
    }).join('');
  }
  function drawRollList(ctx) {
    var el = document.getElementById('tr_list'); if (el) el.innerHTML = rollListHtml(ctx);
    var c = document.getElementById('tr_count'); if (c) c.textContent = hereCount(ctx);
  }
  // The people on tonight's Board who are on the training list: the lead and members of each route, once each. A stale post gives nobody.
  function boardIds(ctx) {
    var post = A.post;
    if (!post || !Array.isArray(post.routes) || typeof CrewTime === 'undefined') return [];
    if (CrewTime.isStale(post.shift, CrewTime.localIso(new Date()))) return [];
    var listed = {}, seen = {}, out = [];
    listedPeople(ctx).forEach(function (c) { listed[c.id] = true; });
    post.routes.forEach(function (r) {
      [r && r.lead].concat((r && r.members) || []).forEach(function (id) { if (id && listed[id] && !seen[id]) { seen[id] = true; out.push(id); } });
    });
    return out;
  }
  function boardSlotHtml(ctx) {
    var h = '', n = boardIds(ctx).length;
    if (!herePast() && n) h += '<button class="small" id="tr_board"' + (A.ticking ? ' disabled' : '') + '>Tick tonight\'s Board (' + n + ')</button>';
    if (A.ticking) h += '<p class="muted" id="tr_tick">Ticking ' + A.ticking.i + ' of ' + A.ticking.n + '…</p>';
    else if (A.tickNote) h += '<p class="muted" id="tr_tick">' + ctx.esc(A.tickNote) + '</p>';
    return h;
  }
  function drawBoardSlot(ctx) { var el = document.getElementById('tr_boardslot'); if (el) el.innerHTML = boardSlotHtml(ctx); }
  function rollHtml(ctx) {
    return '<section class="tr-head ta-rollscreen" data-tascreen><div class="tq-top"><button class="small" id="tr_done">Done</button></div><h2>Roll call</h2>' +
      '<p class="ta-sum" id="tr_count">' + ctx.esc(hereCount(ctx)) + '</p><div id="tr_boardslot">' + boardSlotHtml(ctx) + '</div>' +
      '<input id="tr_search" type="search" autocomplete="off" placeholder="Search crew" aria-label="Search crew" value="' + ctx.esc(A.rollQ) + '">' +
      '<div id="tr_list">' + rollListHtml(ctx) + '</div>' +
      waitingHtml(ctx) + '</section>';   // the waiting block sits OUTSIDE #tr_list: a search redraws only the list, so it never hides them; shown on a past day too (read-only information)
  }
  async function openRoll(ctx) {
    if (!A.loaded || A.roll) return;
    var a = A, epoch = ctx.sessionSeq(), r;
    A.roll = true; A.rollQ = ''; A.tickNote = ''; A.post = undefined;
    drawAdmin(ctx); window.scrollTo(0, 0); ctx.syncHistory();
    if (herePast()) return;
    try { r = await ctx.read('getPost', {}); } catch (e) { r = null; }   // one read per opening: a fresh Board
    if (A !== a || epoch !== ctx.sessionSeq() || !A.roll) return;
    if (r && r.code === 'signin') return ctx.signedOut(r.reason);
    A.post = r && r.ok && r.post ? r.post : null;
    drawBoardSlot(ctx);
  }
  // One call at a time, in order, skipping anyone already Here. A sign-out or a new session stops it.
  async function tickBoard(ctx) {
    if (A.ticking || herePast()) return;
    var a = A, epoch = ctx.sessionSeq(), todo = boardIds(ctx).filter(function (id) { return !hereToday(id); }), ok = 0, fail = 0;
    a.ticking = { i: 0, n: todo.length }; a.tickNote = '';
    for (var k = 0; k < todo.length; k++) {
      if (A !== a || epoch !== ctx.sessionSeq()) return;
      a.ticking.i = k + 1; drawBoardSlot(ctx);
      // I1 (final review): the run only ever sets Here ON, never toggles. Someone ticked by hand (or by another trainer's read) since the list was
      // made is skipped, and so is someone whose own tap is still out (it will land): neither counts as ticked or as "didn't go through".
      if (hereToday(todo[k]) || A.busy[todo[k] + '|here']) continue;
      var good = await tapChip(ctx, todo[k], 'here', true, true);
      if (A !== a || epoch !== ctx.sessionSeq()) return;
      if (good) ok++; else fail++;
    }
    a.ticking = null;
    a.tickNote = 'Ticked ' + ok + '.' + (fail ? ' ' + fail + " didn't go through: tap them by hand." : '');
    if (onScreen(ctx)) drawBoardSlot(ctx);
  }
  // Cards still waiting for Add to crew: never on the training list; a tap opens the card on the Roster (where Add to crew lives).
  function waitingHtml(ctx) {
    var w = (ctx.S.crew || []).filter(function (c) { return c.pending === true && c.archived !== true; })
      .sort(function (x, y) { return String(x.name).toLowerCase() < String(y.name).toLowerCase() ? -1 : 1; });
    if (!w.length) return '';
    return '<section class="ta-waiting" id="ta_waiting"><h3>Waiting to be added (' + w.length + ')</h3>' + w.map(function (c) {
      return '<button class="ta-waitrow" data-tawait="' + ctx.esc(c.id) + '">' + span(ctx, true, c.name) + '</button>';
    }).join('') + '</section>';
  }

  // The day box's options: the training days newest first, and the day picked (kept even when it is not a training day).
  function dayBox(days, sel) {
    // Task 7b: with no training day and no day picked the box says so and is off; otherwise the "Day" placeholder, the days newest first, the picked day kept.
    var list = days.slice().reverse();
    if (!list.length && !sel) return { html: '<option value="">No class days yet</option>', disabled: true };
    return { disabled: false, html: (sel ? '' : '<option value="">Day</option>') +
      list.map(function (d) { return '<option value="' + d + '"' + (d === sel ? ' selected' : '') + '>' + dayWord(d) + '</option>'; }).join('') +
      (sel && list.indexOf(sel) === -1 ? '<option value="' + sel + '" selected>' + dayWord(sel) + '</option>' : '') };
  }
  function dayBoxNow() { return dayBox(daysList(), A.day !== 'today' && A.day !== 'all' ? A.day : ''); }
  function dayOptionsHtml() { return dayBoxNow().html; }
  // M2: a read that brings a new training day puts it in the box, without redrawing the screen (the search box keeps its focus).
  // Task 7b: the box is turned on or off with its options (the empty html differs from any day html, so the cache never hides a change).
  function drawDays() {
    var s = document.getElementById('ta_day'), box = dayBoxNow();
    if (!s || box.html === A.daysDrawn) return;
    s.innerHTML = box.html; s.disabled = box.disabled; A.daysDrawn = box.html; if (s.parentNode) s.parentNode.classList.toggle('ta-days-off', box.disabled);
  }
  // M3 (final review 12/10/26): a line for each day whose PDF the server still owes after a failed attempt; nothing when none failed.
  function failedHtml(ctx) {
    var h = (A.failed || []).filter(function (f) { return f && /^\d{4}-\d{2}-\d{2}$/.test(f.day); }).map(function (f) {
      return '<p class="muted ta-failed">' + ctx.esc('Training PDF for ' + dayWord(f.day) + ' not saved yet: tries again tonight.') + '</p>';
    }).join('');
    // Task 6: the server's trello_failed = what a Trello send still owes after a failed try (a day's card, the season card).
    return h + (A.trelloFailed || []).map(function (f) {
      if (f && f.what === 'day' && /^\d{4}-\d{2}-\d{2}$/.test(f.day)) return '<p class="muted ta-failed">' + ctx.esc('Trello card for ' + dayWord(f.day) + ' not made yet: tries again tonight.') + '</p>';
      if (f && f.what === 'season') return '<p class="muted ta-failed">' + ctx.esc('Where everyone stands not updated in Trello yet: tries again tonight.') + '</p>';
      return '';
    }).join('');
  }
  function drawFailed(ctx) { var el = document.getElementById('ta_failed'); if (el) el.innerHTML = failedHtml(ctx); }
  // M2: a failed read says so in its own line and touches nothing else.
  function drawNote(ctx) {
    var n = document.getElementById('ta_note');
    if (n) { n.textContent = A.note; return; }
    var at = document.getElementById('ta_failed');
    if (at) at.insertAdjacentHTML('afterend', '<p class="muted" id="ta_note">' + ctx.esc(A.note) + '</p>');
  }

  function adminHtml(ctx) {
    var esc = ctx.esc;
    var h = '<section class="tr-head" data-tascreen><h2>Training</h2><div class="ta-bar"><label class="ta-mark"><span>Pass mark</span> <input id="ta_mark" inputmode="numeric" maxlength="3" autocomplete="off" value="' +
      (A.mark === null || A.mark === undefined ? '' : esc(String(A.mark))) + '"> <span aria-hidden="true">%</span></label>' +
      '<span id="ta_printslot" class="ta-printslot">' + (A.loaded ? '<button class="small" id="ta_print">Print</button>' : '') + '</span>' +
      (A.loaded ? '<button class="small" id="ta_present">Present</button>' : '') + '<button class="small" id="ta_refresh">Refresh</button></div></section>' +
      '<div id="ta_classslot">' + classBarHtml(ctx) + '</div>' +
      '<div id="ta_failed">' + failedHtml(ctx) + '</div>' + (A.note ? '<p class="muted" id="ta_note">' + esc(A.note) + '</p>' : '');
    if (!A.loaded) return h;
    var dayBx = dayBoxNow(); A.daysDrawn = dayBx.html;
    h += '<input id="ta_search" type="search" autocomplete="off" placeholder="Search crew" aria-label="Search crew" value="' + esc(A.q) + '">' +
      '<div class="ta-days' + (dayBx.disabled ? ' ta-days-off' : '') + '"><button data-tad="today" aria-pressed="' + (A.day === 'today') + '">Today</button>' +
      '<select id="ta_day" aria-label="Pick a day"' + (dayBx.disabled ? ' disabled' : '') + '>' + A.daysDrawn + '</select>' +
      '<button data-tad="all" aria-pressed="' + (A.day === 'all') + '">Everyone</button></div>' +
      '<button class="ta-rollbtn" id="ta_roll">' + esc('Roll call · ' + hereCount(ctx)) + '</button>' +
      '<div id="ta_class">' + classHtml(ctx) + '</div>' +
      '<div id="ta_list">' + peopleHtml(ctx) + '</div>' + waitingHtml(ctx);
    return h;
  }

  // A person's detail: every quiz and level, each try's score and the statements missed (number and text in the phone's language).
  function detailHtml(ctx) {
    var L = lang(), p = listedPeople(ctx).filter(function (c) { return c.id === A.detail; })[0];
    if (!p) return '<section class="tq" data-tascreen><div class="tq-top"><button class="small" id="ta_back">Back</button></div></section>';
    var h = '<section class="ta-detail" data-tascreen><div class="tq-top"><button class="small" id="ta_back">Back</button></div><h2 data-no-es>' + ctx.esc(p.name) + '</h2>';
    h += BANK.QUIZZES.map(function (q) {
      var body = CT.levels(BANK, q.id).map(function (l) {
        var ts = CT.tries(A.rows, p.id, q.id, l, BANK), cur = ts[ts.length - 1], open = CT.levelOpen(A.rows, p.id, q.id, l, A.mark, BANK);
        var x = '<div class="ta-lv" data-talv="' + ctx.esc(q.id) + '-' + l + '"><b>L' + l + '</b>';
        ts.forEach(function (t) {
          var n = Object.keys(t.answers).length;
          if (!n) return;
          x += '<p class="ta-try"><span>try ' + t.n + '</span>: ' + (t.finished ? '<span>' + t.right + ' of ' + t.total + '</span>' : '<span>' + n + ' of ' + t.total + ' answered (not finished)</span>') + '</p>';
          if (t.finished && t.missed.length) {
            x += '<p class="ta-try muted"><span>Missed:</span></p><ul>' + t.missed.map(function (num) {
              var s = stmtOf(q, l, num);
              return '<li><b>' + num + '</b> ' + (s ? '<span data-no-es>' + ctx.esc(s[L]) + '</span>' : '') + '</li>';
            }).join('') + '</ul>';
          }
        });
        if (!Object.keys(cur.answers).length) x += ' <span>' + (open ? 'not started' : 'not open yet') + '</span>';
        if (cur.finished) {
          var busy = !!A.busy['f|' + p.id + '|' + q.id + '|' + l];
          x += '<div><button class="small" data-taf="' + ctx.esc(q.id) + '" data-tal="' + l + '"' + (busy ? ' disabled aria-busy="true"' : '') + '>Fresh try</button></div>';
        }
        return x + '</div>';
      }).join('');
      return '<section class="card ta-q" data-taq="' + ctx.esc(q.id) + '"><b data-no-es>' + ctx.esc(q[L]) + '</b>' + body + '</section>';
    }).join('');
    return h + '</section>';
  }

  function drawAdmin(ctx) {
    var $ = ctx.$;
    $('main').innerHTML = A.detail ? detailHtml(ctx) : A.roll ? rollHtml(ctx) : adminHtml(ctx);
    wireAdmin(ctx);
  }

  // Each read carries the day it was asked for (Everyone = 'all'); a reply that comes back after the trainer picked another day is dropped.
  function dayKey() { return A.day === 'all' ? 'all' : pickDay(); }
  async function readAdmin(ctx) {
    var mine = ++asks, epoch = ctx.sessionSeq(), asked = dayKey(), a = A, r;
    reading++;
    try { r = await ctx.read('getTraining', {}); } catch (e) { r = { ok: false, code: 'network' }; }
    reading--;
    if (mine !== asks || epoch !== ctx.sessionSeq() || !ctx.S.me || ctx.S.tab !== 'training') return;
    if (a !== A || asked !== dayKey()) return;
    if (r && r.code === 'signin') return ctx.signedOut(r.reason);
    if (r && r.ok && Array.isArray(r.rows)) {
      var first = !A.loaded;
      A.rows = mergeRead(r.rows); A.rev++; A.mark = r.mark === undefined ? null : r.mark; A.staff = Array.isArray(r.staff) ? r.staff : []; A.loaded = true; A.note = '';
      A.failed = Array.isArray(r.sheets_failed) ? r.sheets_failed : [];
      A.trelloFailed = Array.isArray(r.trello_failed) ? r.trello_failed : [];
      var y = window.scrollY || 0;
      if (first) drawAdmin(ctx);
      else if (A.detail) {   // an open person is redrawn only when that person's rows changed, and the scroll stays where it was
        var sig = detailSig(A.detail);
        if (sig !== A.detailSig) { A.detailSig = sig; drawAdmin(ctx); window.scrollTo(0, y); }
        drawFailed(ctx);
      } else {
        redraw(ctx); drawDays(); drawFailed(ctx);
        var m = document.getElementById('ta_mark'); if (m && document.activeElement !== m) m.value = A.mark === null ? '' : String(A.mark);
        var n = document.getElementById('ta_note'); if (n) n.remove();
        if (window.scrollY !== y) window.scrollTo(0, y);
      }
      return;
    }
    A.note = r && r.code !== 'network' && r.reason ? String(r.reason) : (A.loaded ? 'No signal. Showing the last copy.' : 'No signal. The training record comes back when you do.');
    if (!A.loaded) drawAdmin(ctx);
    else if (!A.detail) drawNote(ctx);   // M2: the list, the search box and the day box stay as they are
  }

  // Returns true when the call was answered ok (the Board shortcut counts it); quiet = no toast for a refusal (that run says its own line).
  // want (true / false) = the value to set; left out, the tap toggles (the chips and the roll call boxes).
  async function tapChip(ctx, id, item, quiet, want) {
    var key = id + '|' + item;
    if (A.busy[key]) return false;                             // a tap while the call is out sends nothing more
    if (item === 'here' && herePast()) return false;            // a past day shows only: no request
    var s = checksOf(id)[item], on = typeof want === 'boolean' ? want : item === 'here' ? !hereToday(id) : !(s && s.on), epoch = ctx.sessionSeq(), r;
    A.busy[key] = true; redraw(ctx);
    try { r = await ctx.call('trainCheck', { crew_id: id, item: item, on: on }); } catch (e) { r = { ok: false, code: 'network', reason: 'no signal' }; }
    delete A.busy[key];
    if (epoch !== ctx.sessionSeq()) return false;
    if (r && r.code === 'signin') { ctx.signedOut(r.reason); return false; }
    if (r && r.ok) addRow(r.record); else if (!quiet) ctx.toast(failText(r));
    if (onScreen(ctx)) redraw(ctx);
    return !!(r && r.ok);
  }
  async function freshTry(ctx, id, quiz, level) {
    var key = 'f|' + id + '|' + quiz + '|' + level;
    if (A.busy[key]) return;
    var epoch = ctx.sessionSeq(), r;
    A.busy[key] = true; drawAdmin(ctx);
    try { r = await ctx.call('trainFresh', { crew_id: id, quiz: quiz, level: level }); } catch (e) { r = { ok: false, code: 'network', reason: 'no signal' }; }
    delete A.busy[key];
    if (epoch !== ctx.sessionSeq()) return;
    if (r && r.code === 'signin') return ctx.signedOut(r.reason);
    if (r && r.ok) addRow(r.record); else ctx.toast(failText(r));
    if (onScreen(ctx)) drawAdmin(ctx);
  }
  // The pass mark is judgment, so it ships empty and is kept once set. Blank clears it; a whole number 1-100 is sent as a NUMBER.
  async function saveMark(ctx, input) {
    var raw = input.value.trim(), keep = A.mark === null || A.mark === undefined ? '' : String(A.mark), mark;
    if (raw === keep) return;
    if (raw === '') mark = null;
    else if (/^\d{1,3}$/.test(raw) && Number(raw) >= 1 && Number(raw) <= 100) mark = Number(raw);
    else { input.value = keep; ctx.toast('The pass mark is a whole number from 1 to 100, or blank'); return; }
    var epoch = ctx.sessionSeq(), r;
    input.disabled = true;
    try { r = await ctx.call('trainPassMark', { mark: mark }); } catch (e) { r = { ok: false, code: 'network', reason: 'no signal' }; }
    if (epoch !== ctx.sessionSeq()) return;
    if (r && r.code === 'signin') return ctx.signedOut(r.reason);
    var el = document.getElementById('ta_mark') || input;
    el.disabled = false;
    if (r && r.ok) { A.mark = r.mark === undefined ? mark : r.mark; el.value = A.mark === null ? '' : String(A.mark); }
    else { el.value = keep; ctx.toast(failText(r)); }
    if (onScreen(ctx)) drawList(ctx);   // an open level may now be open or closed
  }

  // Print (Task 11): the picked day's record, or the whole season for Everyone, through the shared print view (the same one the route lists
  // use, so the iPhone print fix reaches this too). CrewTrainSheet is the file that makes the PDF in Drive; staff are cut by the model
  // (A.staff, the server's own list), so no trainer's name is printed. A day with nobody on it opens with "No training on this day."
  function openPrint(ctx) {
    if (!A.loaded || document.getElementById('printview')) return;
    var crew = ctx.S.crew || [], html, empty = '<p>No training on this day.</p>';
    try {
      if (A.day === 'all') html = SHEET.everyoneHtml(CT.everyoneModel(A.rows, crew, A.staff, BANK, A.mark), BANK);
      else html = SHEET.dayHtml(CT.dayModel(A.rows, crew, A.staff, pickDay(), BANK), BANK);
    } catch (e) { ctx.toast("The training sheet couldn't be built on this phone. Try again."); return; }
    ctx.showPrintView(ctx, { label: 'Print training', css: SHEET.css, pages: html ? [html] : [], one: ' page', many: ' pages', empty: empty, langSwitch: true });
  }
  // Present (Task 7): the TV view's level picker. Most missed counts only today's Here people when roll call is in use, else everyone.
  // Class mode (Task 5): Open for class there (call / read go to the server), "Here today" beside it (roll call's count), the TV's sign-out
  // (ctx.tvEnded). When a Present that opened a class closes, the class bar is read at once (that class shows here without waiting).
  function todayHereLine(ctx) { return 'Here today: ' + hereIds(todayStr()).length + ' of ' + listedPeople(ctx).length; }   // the class is today's, whatever day the screen shows
  function openPresent(ctx) {
    var ids = hereIds(todayStr());
    SnowTrainPresent.openPicker({ signedIn: true, rows: A.rows, day: todayStr(), hereIds: ids.length ? ids : null,
      call: ctx.call, read: ctx.read, signedOut: ctx.signedOut, tvEnded: ctx.tvEnded,
      hereLine: todayHereLine(ctx),
      openCls: AC.cls,   // the class the bar knows is open (R7): the picker names it with Rejoin, and asks before a new one replaces it
      classChanged: function () { barStale = true; },
      sync: function () { ctx.syncHistory(); if (barStale && !SnowTrainPresent.isOpen() && onScreen(ctx)) { barStale = false; readBar(ctx); scheduleBar(ctx); } } });
  }
  function detailSig(id) {
    return A.rows.filter(function (r) { return r && r.crew_id === id; }).map(function (r) { return r.id || r.seq; }).join(',') + '|' + A.mark;
  }
  function openDetail(ctx, id) { A.detail = id; A.detailSig = detailSig(id); drawAdmin(ctx); window.scrollTo(0, 0); ctx.syncHistory(); }
  function wireAdmin(ctx) {
    var main = ctx.$('main');
    main.onclick = function (ev) {
      var t = ev.target, el;
      if ((el = t.closest('[data-tar]'))) { tapChip(ctx, el.dataset.tar, 'here'); return; }
      if ((el = t.closest('[data-tawait]'))) { ctx.openWorker(el.dataset.tawait); return; }
      if (t.closest('#ta_roll')) { openRoll(ctx); return; }
      if (t.closest('#tr_done')) { closeQuiz(ctx); ctx.syncHistory(); return; }
      if (t.closest('#tr_board')) { tickBoard(ctx); return; }
      if (t.closest('#ta_showall')) { A.showAll = !A.showAll; drawList(ctx); return; }
      if ((el = t.closest('[data-tac]'))) { tapChip(ctx, el.dataset.crew, el.dataset.tac); return; }
      if ((el = t.closest('[data-taopen]'))) { openDetail(ctx, el.dataset.taopen); return; }
      if ((el = t.closest('[data-taf]'))) { freshTry(ctx, A.detail, el.dataset.taf, Number(el.dataset.tal)); return; }
      if ((el = t.closest('[data-tad]'))) { A.day = el.dataset.tad; drawAdmin(ctx); return; }
      if (t.closest('#ta_back')) { closeQuiz(ctx); ctx.syncHistory(); return; }
      if (t.closest('#ta_refresh')) { readAdmin(ctx); return; }
      if (t.closest('#ta_print')) { openPrint(ctx); return; }
      if (t.closest('#ta_present')) { openPresent(ctx); return; }
      if (t.closest('#tc_show')) { barAct(ctx, 'classShow', {}); return; }
      if (t.closest('#tc_next')) { var c = AC.cls; if (c) barAct(ctx, 'classMove', { num: SnowTrainPresent.classStep(listOf(quizOf(c.quiz), c.level).map(function (x) { return x.n; }), c.num, 1) }); return; }
      if (t.closest('#tc_end')) { if (AC.cls && !AC.busy) { AC.ask = AC.cls.class_id; drawClassBar(ctx); } return; }   // R11: asks first
      if (t.closest('#tc_endyes')) { AC.ask = null; barAct(ctx, 'classEnd', {}); return; }
      if (t.closest('#tc_endback')) { AC.ask = null; drawClassBar(ctx); return; }
    };
    main.onchange = function (ev) {
      var t = ev.target;
      if (t.id === 'ta_day') { A.day = t.value || 'today'; drawAdmin(ctx); }
      else if (t.id === 'ta_mark') saveMark(ctx, t);
    };
    main.oninput = function (ev) {
      if (ev.target.id === 'ta_search') { A.q = ev.target.value; drawList(ctx); }
      else if (ev.target.id === 'tr_search') { A.rollQ = ev.target.value; drawRollList(ctx); }
    };
  }

  // ---------- the trainer's class bar (Task 5, 12/17/26) ----------
  // While a class is open (opened here, on the TV or on another trainer's screen) the trainers' Training screen carries a bar: the quiz,
  // the question number, "N of M answered" (or after the last question "N of M passed"), Show answer / Next one and End class, which drive
  // the same server class as the TV. getClass is read every 3 s while a class is open, at the trainers' 30 s pace while none is, and only
  // while this screen is up, the page visible and Present closed (Present reads for itself). Ending the class here never signs out.
  var AC = { cls: null, busy: false, err: '' }, barT = null, barN = 0, barStale = false;   // barStale: Present opened a class; read when it closes
  var BAR_MS = 3000;
  function classBarHtml(ctx) {
    var c = AC.cls;
    if (!c) return '';
    var q = quizOf(c.quiz), L = lang(), esc = ctx.esc, nums = listOf(q, c.level).map(function (x) { return x.n; }), idx = nums.indexOf(c.num);
    var s = c.num === null || c.num === undefined || !q ? null : stmtOf(q, c.level, c.num), busy = AC.busy ? ' disabled' : '';
    var r = c.results || {}, asking = AC.ask === c.class_id;   // the End class ask belongs to the class it was asked about
    return '<section class="card ta-classbar" id="ta_classbar"><p class="ta-classname"><span>Class:</span> <span data-no-es>' + esc(q ? q[L] : c.quiz) + '</span> <span>L' + c.level + '</span>' +
      (s ? ' <span class="muted">(<span>' + (idx + 1) + ' of ' + nums.length + '</span>)</span>' : '') + '</p>' +
      (s ? '<p class="ta-classcount"><span id="tc_count">' + Number(c.answered || 0) + ' of ' + Number(c.here_count || 0) + ' answered</span></p>'
        : '<p class="ta-classcount"><span id="tc_passed">' + Number(r.passed || 0) + ' of ' + Number(r.here_count === undefined ? c.here_count || 0 : r.here_count) + ' passed</span></p>') +
      (AC.err ? '<p class="err" id="tc_err" role="status">' + esc(AC.err) + '</p>' : '') +
      '<div class="row">' + (s ? (c.shown ? '<button class="primary" id="tc_next"' + busy + '>Next one</button>' : '<button class="primary" id="tc_show"' + busy + '>Show answer</button>') : '') +
      (asking ? '<div class="ta-endask" id="tc_endask" role="alertdialog"><p>End the class for everyone?</p><div class="row"><button id="tc_endyes"' + busy + '>Yes</button><button class="primary" id="tc_endback">Back</button></div></div>'
        : '<button id="tc_end"' + busy + '>End class</button>') + '</div></section>';
  }
  function drawClassBar(ctx) { var el = document.getElementById('ta_classslot'); if (el) el.innerHTML = classBarHtml(ctx); }
  function barOk(ctx) {
    return onScreen(ctx) && document.visibilityState === 'visible' && !(typeof SnowTrainPresent !== 'undefined' && SnowTrainPresent.isOpen());
  }
  async function readBar(ctx) {
    var mine = ++barN, epoch = ctx.sessionSeq(), r;
    if (!barOk(ctx) || AC.busy) return;
    try { r = await ctx.read('getClass', {}); } catch (e) { r = null; }
    if (mine !== barN || epoch !== ctx.sessionSeq() || AC.busy || !onScreen(ctx)) return;
    if (r && r.code === 'signin') return ctx.signedOut(r.reason);
    if (!(r && r.ok === true && Object.prototype.hasOwnProperty.call(r, 'class'))) return;   // no signal or an old server: the bar stays as it was
    var was = JSON.stringify(AC.cls), had = !!AC.cls;
    AC.cls = r.class || null;
    if (!AC.cls) AC.err = '';
    if (was !== JSON.stringify(AC.cls)) drawClassBar(ctx);
    if (barT && had !== !!AC.cls) scheduleBar(ctx);   // a class began or ended: its pace changes now
  }
  function stopBar() { clearTimeout(barT); barT = null; barN++; }
  function scheduleBar(ctx) {
    clearTimeout(barT);
    barT = setTimeout(async function () {
      barT = null;
      if (!ctx.S.me || ctx.S.tab !== 'training' || !(ctx.S.me.role === 'admin' || !ctx.S.me.crew_id)) return;   // off the screen: render / wake start it again
      try { await readBar(ctx); }
      finally { if (ctx.S.me && ctx.S.tab === 'training' && !barT) scheduleBar(ctx); }
    }, AC.cls ? BAR_MS : POLL_MS);
  }
  async function barAct(ctx, action, body) {
    var c = AC.cls, epoch = ctx.sessionSeq(), r;
    if (!c || AC.busy) return;
    AC.busy = true; AC.err = ''; barN++; drawClassBar(ctx);
    try { r = await ctx.call(action, Object.assign({ class_id: c.class_id }, body)); } catch (e) { r = { ok: false, code: 'network' }; }
    AC.busy = false;
    if (epoch !== ctx.sessionSeq()) return;
    if (r && r.code === 'signin') return ctx.signedOut(r.reason);
    if (r && r.ok) AC.cls = action === 'classEnd' ? null : r.class || null;
    else if (r && r.code === 'conflict') AC.cls = null;   // "That class has ended" elsewhere
    else AC.err = failText(r && r.code === 'network' ? { reason: 'no signal' } : r);
    if (onScreen(ctx)) drawClassBar(ctx);
    scheduleBar(ctx);
  }

  // ---------- the screen ----------
  function render(ctx) {
    ctxRef = ctx; wireLang();
    var me = ctx.S.me;
    if (!me) return;
    if (me.role === 'admin' || !me.crew_id) {   // Matt and the dispatcher (an admin WITH a crew id); a lead has role 'lead' and gets the crew screen
      if (A.epoch !== ctx.sessionSeq()) { A = adminFresh(); A.epoch = ctx.sessionSeq(); }
      drawAdmin(ctx); readAdmin(ctx); schedulePoll(ctx); readBar(ctx); scheduleBar(ctx);
      return;
    }
    if (T.crewId !== me.crew_id) { stop(); T = fresh(); T.crewId = me.crew_id; }
    SPEAK.warm();   // I2: Chrome loads its voices only once asked; ask now, so the first sound tap has them
    if (!T.loaded) { var c = readCopy(me.crew_id); if (c) { T.rows = c.rows; T.mark = c.mark === undefined ? null : c.mark; T.loaded = true; } }
    draw(ctx);
    readTraining(ctx);
    flushNow(ctx);
    readClass(ctx); scheduleClass(ctx);
  }
  // The app is back on screen: send what waits and read again.
  function wake(ctx) {
    ctxRef = ctx; wireLang();
    if (ctx.S.me && ctx.S.tab === 'training' && (ctx.S.me.role === 'admin' || !ctx.S.me.crew_id)) { readAdmin(ctx); schedulePoll(ctx); readBar(ctx); scheduleBar(ctx); return; }
    if (!ctx.S.me || ctx.S.tab !== 'training' || ctx.S.me.role === 'admin' || !T.crewId) return;
    flushNow(ctx);
    if (!view || classHeld()) readTraining(ctx);
    readClass(ctx); scheduleClass(ctx);
  }

  // F3: the header's EN / ES switch redraws the Training screen at once (names and the shown statement are drawn once, under data-no-es).
  // ONE listener on SnowEs.onChange (a list); never SnowEs.onLang, which keeps a single hook that push's rememberLang already holds.
  // A redraw never speaks. Registered when the screen first draws, because es.js loads after this file.
  var langWired = false;
  function wireLang() {
    if (langWired || typeof SnowEs === 'undefined' || typeof SnowEs.onChange !== 'function') return;
    langWired = true;
    SnowEs.onChange(function () {
      var ctx = ctxRef;
      if (!ctx || !ctx.S || !ctx.S.me || ctx.S.tab !== 'training') return;
      if (ctx.S.me.role === 'admin' || !ctx.S.me.crew_id) drawAdmin(ctx);
      else if (T.crewId) draw(ctx);
    });
  }

  return { render: render, forget: forget, leave: leave, wake: wake, quizOpen: function () { return !!view || !!A.detail || !!A.roll; }, closeQuiz: closeQuiz, hereIds: hereIds, classLines: classLines, dayBox: dayBox, POLL_MS: POLL_MS,
    // for the page's tests: what the screen thinks
    state: function () { return { crewId: T.crewId, view: view, cls: C.cls, loaded: T.loaded, rows: T.rows, pending: T.crewId ? OUTBOX.pending(T.crewId).length : 0 }; } };
});
