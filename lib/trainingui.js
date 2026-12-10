(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./training'));
  else root.SnowTrainingUI = factory(root.SnowTraining);
})(this, function (T) {
  'use strict';

  // Training (Matt, 12/9/26): the screen under Crew. Spec: docs/superpowers/specs/2026-12-09-training-design.md
  // The quiz text is chosen by language (data-no-es); the screen's own words are English and go through es.js like every screen.
  // Saved rows: the server's (getTraining) and this phone's own. A result the server did not take waits in OUT, tagged with who
  // took it, and is sent only while that same person is signed in.
  var KEY = 'snow-training';       // the last getTraining reply. Named once, never renamed; wiped at sign-out.
  var OUT = 'snow-training-out';   // results not yet saved on the server. Named once, never renamed; never wiped at sign-out.

  var ctx = null;
  var view = { at: 'list', quiz: null, answers: [], done: null, saved: null };
  var asks = 0, sending = false, wired = false;

  function lang() { return window.SnowEs && window.SnowEs.lang ? window.SnowEs.lang() : 'en'; }
  function me() { var m = ctx && ctx.S.me; return m ? String(m.crew_id || m.name || '') : ''; }
  function isAdmin() { return !!(ctx && ctx.S.me && ctx.S.me.role === 'admin'); }

  function readJson(k, dflt) { try { var j = JSON.parse(localStorage.getItem(k)); return j == null ? dflt : j; } catch (e) { return dflt; } }
  function writeJson(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* refused: kept in memory only */ } }
  function forget() { try { localStorage.removeItem(KEY); } catch (e) { /* nothing to do */ } view = { at: 'list', quiz: null, answers: [], done: null, saved: null }; }

  function copy() { var c = readJson(KEY, null); return c && c.v === 1 && c.who === me() && Array.isArray(c.rows) ? c : null; }
  function outbox() { var o = readJson(OUT, []); return Array.isArray(o) ? o : []; }
  function myWaiting() { var w = me(); return outbox().filter(function (x) { return x && x.who === w && T.validResult(x.result); }); }

  // This person's rows: the server's, plus what waits on this phone.
  function myRows() {
    var c = copy(), w = me(), name = ctx.S.me && ctx.S.me.name;
    var server = c ? c.rows.filter(function (r) { return isAdmin() ? (r.who === w || r.name === name) : true; }) : [];
    return server.concat(myWaiting().map(function (x) { return x.result; }));
  }

  function esc(s) { return ctx.esc(String(s == null ? '' : s)); }
  function qt(t) { return '<span data-no-es>' + esc(T.text(t, lang())) + '</span>'; }
  // A picture: the quiz's own drawing (lib/training.js PICS), never anything typed.
  function picHtml(name, cls) { var p = T.pic(name); return p ? '<div class="' + cls + '" aria-hidden="true">' + p + '</div>' : ''; }
  function ansHtml(a) { return a.pic ? picHtml(a.pic, 'trn-apic') + '<b data-no-es class="trn-alabel">' + esc(a.en) + '</b>' : qt(a); }

  function badge(r, quiz) {
    if (!r) return '<span class="trn-badge trn-none">Not taken</span>';
    var old = Number(r.v) !== quiz.v ? ' <span class="muted">older version</span>' : '';
    return '<span class="trn-badge ' + (r.passed ? 'trn-pass">✓ Passed' : 'trn-fail">Not passed') + '</span> <span data-no-es>' + r.score + '/' + r.total + ' · ' + T.pct(r) + '%</span>' + old;
  }

  function drawList() {
    var rows = myRows(), waiting = myWaiting().length;
    var h = '<h2>Training</h2><p class="muted">Pass mark: 80%. Take each quiz as many times as you want. Your best result counts.</p>';
    if (waiting) h += '<p class="trn-wait">Saved on this phone, sends later</p>';
    h += T.list().map(function (z) {
      var b = T.best(rows, z.id);
      return '<div class="card trn-quiz"><div class="trn-qhead"><b>' + qt(z.title) + '</b><span class="muted"><span data-no-es>' + z.questions.length + '</span> questions</span></div>' +
        '<div class="trn-qfoot"><div>' + badge(b, z) + '</div><button class="primary" data-trn-open="' + z.id + '">' + (b ? 'Take it again' : 'Start quiz') + '</button></div></div>';
    }).join('');
    if (isAdmin()) h += '<div class="card" id="trn_who"><h3>Who passed</h3>' + whoTable() + '</div>';
    ctx.$('main').innerHTML = h;
  }

  // Matt and the dispatcher: everyone on the crew against every quiz, from the last getTraining reply.
  function whoTable() {
    var c = copy();
    if (!c) return '<p class="muted">Loading…</p>';
    var people = {}, order = [];
    function add(key, name) { if (!key || people[key]) return; people[key] = { name: name || key, rows: [] }; order.push(key); }
    (ctx.S.crew || []).filter(function (w) { return !w.archived; }).forEach(function (w) { add(String(w.id), w.name); });
    c.rows.forEach(function (r) { var k = String(r.who || r.name || ''); add(k, r.name); if (people[k]) people[k].rows.push(r); });
    if (!order.length) return '<p class="muted">No crew yet.</p>';
    order.sort(function (a, b) { return String(people[a].name).localeCompare(String(people[b].name)); });
    var quizzes = T.list();
    var head = '<tr><th>Name</th>' + quizzes.map(function (z) { return '<th>' + qt(z.title) + '</th>'; }).join('') + '</tr>';
    var body = order.map(function (k) {
      var p = people[k];
      return '<tr><td data-no-es>' + esc(p.name) + '</td>' + quizzes.map(function (z) {
        var b = T.best(p.rows, z.id);
        if (!b) return '<td class="trn-cell trn-none">—</td>';
        return '<td class="trn-cell ' + (b.passed ? 'trn-pass' : 'trn-fail') + '" data-no-es>' + (b.passed ? '✓ ' : '✗ ') + T.pct(b) + '%</td>';
      }).join('') + '</tr>';
    }).join('');
    return '<div class="trn-scroll"><table class="trn-table">' + head + body + '</table></div>';
  }

  function drawQuiz() {
    var z = T.get(view.quiz);
    var h = '<p><button data-trn-back>‹ Back</button></p><h2>' + qt(z.title) + '</h2>';
    h += z.questions.map(function (q, i) {
      var pics = q.a.some(function (a) { return a.pic; });
      return '<div class="card trn-q" id="trnq' + i + '">' + picHtml(q.pic, 'trn-qpic') + '<p class="trn-qtext"><b data-no-es>' + (i + 1) + '.</b> ' + qt(q.q) + '</p>' +
        (pics ? '<div class="trn-picrow">' : '') +
        q.a.map(function (a, j) {
          var on = view.answers[i] === j;
          return '<button class="trn-ans' + (a.pic ? ' trn-picans' : '') + (on ? ' trn-on' : '') + '" aria-pressed="' + on + '" data-trn-ans="' + i + ':' + j + '">' + ansHtml(a) + '</button>';
        }).join('') + (pics ? '</div>' : '') + '</div>';
    }).join('');
    h += '<p class="trn-error" id="trn_err" hidden>Answer every question first</p><p><button class="primary trn-submit" data-trn-submit>Submit answers</button></p>';
    ctx.$('main').innerHTML = h;
  }

  function drawDone() {
    var z = T.get(view.quiz), d = view.done, g = T.grade(z, d.answers);
    var h = '<p><button data-trn-back>‹ Back</button></p><h2>' + qt(z.title) + '</h2>';
    h += '<div class="card trn-score ' + (g.passed ? 'trn-pass' : 'trn-fail') + '"><div class="trn-big">' + (g.passed ? '✓ Passed' : 'Not passed') + '</div>' +
      '<div data-no-es class="trn-big">' + g.score + '/' + g.total + ' · ' + T.pct(g) + '%</div>' +
      '<p class="muted" id="trn_saved">' + (view.saved === 'server' ? 'Saved' : view.saved === 'phone' ? 'Saved on this phone, sends later' : 'Saving…') + '</p>' +
      '<p><button class="primary" data-trn-open="' + z.id + '">Try again</button></p></div>';
    h += z.questions.map(function (q, i) {
      var right = g.marks[i], mine = d.answers[i];
      return '<div class="card trn-q ' + (right ? 'trn-right' : 'trn-wrong') + '">' + picHtml(q.pic, 'trn-qpic') + '<p class="trn-qtext"><b data-no-es>' + (i + 1) + '.</b> ' + qt(q.q) + '</p>' +
        (right ? '<div class="trn-mark">✓ ' + ansHtml(q.a[mine]) + '</div>'
          : '<div class="trn-mark trn-x">✗ ' + ansHtml(q.a[mine]) + '</div><div class="trn-mark"><b>Right answer:</b> ' + ansHtml(q.a[q.ok]) + '</div>') +
        '<p class="muted">' + qt(q.why) + '</p></div>';
    }).join('');
    ctx.$('main').innerHTML = h;
  }

  function draw() {
    if (!ctx || ctx.S.tab !== 'train') return;
    if (view.at === 'quiz' && T.get(view.quiz)) drawQuiz();
    else if (view.at === 'done' && view.done && T.get(view.quiz)) drawDone();
    else { view.at = 'list'; drawList(); }
  }

  // One read per opening: getTraining. A reply counts only if the person is still on Training in the same session.
  async function ask() {
    var mine = ++asks, seq = ctx.sessionSeq(), who = me();
    var r = await ctx.call('getTraining', {});
    if (mine !== asks || seq !== ctx.sessionSeq() || ctx.S.tab !== 'train' || who !== me()) return;
    if (r && r.code === 'signin') { ctx.signedOut('Session expired. Sign in again.'); return; }
    if (!r || !r.ok || !Array.isArray(r.rows)) return; // an older server or no signal: the phone's own rows still show
    writeJson(KEY, { v: 1, who: who, rows: r.rows.filter(T.validResult) });
    if (view.at === 'list') draw();
  }

  // Send what waits for this person, oldest first; stop at the first refusal.
  async function sendWaiting() {
    if (sending) return;
    sending = true;
    try {
      var w = me();
      for (;;) {
        var box = outbox(), i = -1;
        for (var k = 0; k < box.length; k++) { if (box[k] && box[k].who === w) { i = k; break; } }
        if (i < 0) break;
        var sent = box[i].result;
        var r = await ctx.call('saveTraining', { result: sent });
        if (!r || !r.ok || me() !== w) break;
        // Take out the one just sent (the box may have changed while the call was out).
        box = outbox().filter(function (x) { return !(x && x.who === w && x.result && x.result.quiz === sent.quiz && x.result.done_at === sent.done_at); });
        writeJson(OUT, box);
      }
    } finally { sending = false; }
  }

  async function submit() {
    var z = T.get(view.quiz);
    var res = T.result(z, view.answers, lang(), new Date().toISOString());
    if (!res) {
      var first = 0;
      for (var i = 0; i < z.questions.length; i++) { if (typeof view.answers[i] !== 'number') { first = i; break; } }
      var err = ctx.$('trn_err'); if (err) err.hidden = false;
      var el = document.getElementById('trnq' + first); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' });
      return;
    }
    var who = me();
    view = { at: 'done', quiz: z.id, answers: [], done: res, saved: null };
    draw(); window.scrollTo(0, 0);
    var r = await ctx.call('saveTraining', { result: res });
    if (r && r.ok) {
      view.saved = 'server';
      var c = copy();
      if (c && r.row && T.validResult(r.row)) { c.rows.push(r.row); writeJson(KEY, c); }
      else if (c) { c.rows.push(Object.assign({ who: who, name: ctx.S.me && ctx.S.me.name }, res)); writeJson(KEY, c); }
      else writeJson(KEY, { v: 1, who: who, rows: [Object.assign({ who: who, name: ctx.S.me && ctx.S.me.name }, res)] });
    } else {
      if (r && r.code === 'signin') { ctx.signedOut('Session expired. Sign in again.'); }
      var box = outbox(); box.push({ who: who, name: ctx.S.me && ctx.S.me.name, result: res }); writeJson(OUT, box);
      view.saved = 'phone';
    }
    if (view.at === 'done' && ctx.S.tab === 'train') { var s = ctx.$('trn_saved'); if (s) s.textContent = view.saved === 'server' ? 'Saved' : 'Saved on this phone, sends later'; }
  }

  function onClick(e) {
    if (!ctx || ctx.S.tab !== 'train') return;
    var t = e.target, el;
    if (!t || !t.closest) return;
    if ((el = t.closest('[data-trn-open]'))) { view = { at: 'quiz', quiz: el.dataset.trnOpen, answers: [], done: null, saved: null }; draw(); window.scrollTo(0, 0); return; }
    if (t.closest('[data-trn-back]')) { view = { at: 'list', quiz: null, answers: [], done: null, saved: null }; draw(); window.scrollTo(0, 0); ask(); return; }
    if ((el = t.closest('[data-trn-ans]'))) {
      var p = el.dataset.trnAns.split(':'), qi = Number(p[0]), ai = Number(p[1]);
      view.answers[qi] = ai;
      var card = el.parentNode;
      Array.prototype.forEach.call(card.querySelectorAll('[data-trn-ans]'), function (b) {
        var on = b === el; b.classList.toggle('trn-on', on); b.setAttribute('aria-pressed', String(on));
      });
      return;
    }
    if (t.closest('[data-trn-submit]')) { submit(); return; }
  }

  // The app calls this to draw the screen (render) and again when the language changes (relang).
  function render(c) {
    ctx = c;
    if (!wired) { document.addEventListener('click', onClick); wired = true; }
    draw();
    if (view.at === 'list') { sendWaiting().then(ask); }
  }
  function relang() { if (ctx && ctx.S.tab === 'train') draw(); }

  return { render: render, relang: relang, forget: forget, KEY: KEY, OUT: OUT };
});
