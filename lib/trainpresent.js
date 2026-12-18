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
    var stmts = quiz ? G.CrewTraining.statements(bank, quizId, level) : [];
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

  // ---------- the view (Task 7) ----------
  // The TV: one statement at a time, English and Spanish together, big. A fixed #present on <body> (never inside <main>, which a render()
  // wipes). It records nothing and sends nothing: it reads the bank and the rows it was handed. Keys are bound to the document only while
  // it is open. Words here are rows in lib/es.js; statement and fix text come from the bank and sit under data-no-es.
  var G = typeof window !== 'undefined' ? window : globalThis;
  var cur = null, keyFn = null;   // cur = { mode: 'pick' | 'show', opts, quiz, level, list, i, shown, voice }
  var LONG_CHARS = 200;           // EN + ES together: past this the statement uses the smaller clamp so the longest still fits a 1080 p TV

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function lang() { return G.SnowEs && G.SnowEs.lang && G.SnowEs.lang() === 'es' ? 'es' : 'en'; }
  function quizzes() { return (G.CrewTrainBank && G.CrewTrainBank.QUIZZES) || []; }
  function levelsOf(q) { return Object.keys(q.levels || {}).map(Number).sort(function (a, b) { return a - b; }); }
  function levelName(q, level) { return q[lang()] + (level > 1 ? ' L' + level : ''); }
  function sync() { if (cur && cur.opts && typeof cur.opts.sync === 'function') cur.opts.sync(); }

  // pickerHtml({ signedIn }) -> every quiz level with "In quiz order", and "Most missed today" for the trainer only.
  function pickerHtml(opts) {
    // R9 (final fix wave): the TV's own picker (Next quiz on its results screen) is still the TV: no Close, no tick, Open for class only.
    var tvPick = !!(cur && cur.tv && cur.mode === 'pick');
    var h = '<div class="pr-wrap"><div class="pr-top"><h2>Training on the TV</h2>' + (tvPick ? '' : '<button id="pr_close" data-pr="close">Close</button>') + '</div>';
    // Class mode (Task 5, 12/17/26): a signed-in trainer opens a class here. The tick says this screen is the TV (it shows only the class and
    // signs itself out at End class); "Here today" is roll call's reminder, since only the people ticked Here are held by the class.
    if (opts && opts.signedIn && typeof opts.call === 'function') {
      var tvOn = cur && cur.tvTick !== undefined ? cur.tvTick : tvDefault(), oc = opts.openCls, ask = cur && cur.ask;
      // Fix round 1 (R7, 12/17/26): a class already open is named here with "Rejoin the class" (no classOpen: this screen takes up its
      // controls), and Open for class asks first, since a new class replaces it, signs its TV out and sets its answers aside.
      if (oc && oc.class_id) {
        var oq = null; quizzes().forEach(function (x) { if (x.id === oc.quiz) oq = x; });
        h += '<div class="pr-open" id="pr_open"><p><span>Class open:</span> <b data-no-es>' + esc(oq ? levelName(oq, Number(oc.level)) : String(oc.quiz)) + '</b></p>' +
          '<button id="pr_rejoin" class="primary" data-pr="rejoin"' + (cur && cur.busy ? ' disabled' : '') + '>Rejoin the class</button></div>';
      }
      if (ask) h += '<div class="pr-ask" id="pr_ask" role="alertdialog"><p>A class is open. Start a new one? Its answers so far are set aside.</p>' +
        '<div class="row"><button id="pr_askyes" data-pr="askyes">Yes</button><button id="pr_askback" class="primary" data-pr="askback">Back</button></div></div>';
      h += '<div class="pr-classopts">' + (opts.hereLine ? '<p class="pr-here" id="pr_here">' + esc(opts.hereLine) + '</p>' : '') +
        (tvPick ? '' : '<span class="pr-tvtick"><input type="checkbox" id="pr_tv"' + (tvOn ? ' checked' : '') + '><label for="pr_tv">This is the TV</label></span>') + '</div>' +
        (cur && cur.err ? '<p class="err" id="pr_err" role="status">' + esc(cur.err) + '</p>' : '');
    }
    quizzes().forEach(function (q) {
      h += '<section class="card pr-q" data-prq="' + esc(q.id) + '">';
      levelsOf(q).forEach(function (l) {
        h += '<div class="pr-lv" data-prlv="' + esc(q.id) + '-' + l + '"><b data-no-es>' + esc(levelName(q, l)) + '</b><span class="pr-go">' +
          (tvPick ? '' : '<button data-pr="go" data-quiz="' + esc(q.id) + '" data-level="' + l + '" data-order="quiz">In quiz order</button>') +
          (opts && opts.signedIn && !tvPick ? '<button data-pr="go" data-quiz="' + esc(q.id) + '" data-level="' + l + '" data-order="missed">Most missed today</button>' : '') +
          (opts && opts.signedIn && typeof opts.call === 'function' ? '<button data-pr="class" data-quiz="' + esc(q.id) + '" data-level="' + l + '"' + (cur && cur.busy ? ' disabled' : '') + '>Open for class</button>' : '') +
          '</span></div>';
      });
      h += '</section>';
    });
    return h + '</div>';
  }

  function voiceLine(res, l) {
    if (res === 'ok') return '';
    if (res === 'no-voice') return l === 'es' ? 'This phone has no Spanish voice.' : 'This phone has no English voice.';
    return "This phone can't read aloud.";
  }
  function say(text, l) {
    var res = G.SnowSpeak ? G.SnowSpeak.say(text, l) : 'no-speech';
    cur.voice = voiceLine(res, l);
    var v = document.getElementById('pr_voice'); if (v) v.textContent = cur.voice;
  }
  function stop1(t) { return /[.!?]$/.test(t) ? t : t + '.'; }
  function answerLine(yes) { return yes ? 'The answer is Yes' : 'The answer is No'; }

  function showHtml() {
    var st = cur.list[cur.i], s = st.s, q = cur.q, total = cur.list.length, h;
    var pic = s.pic && G.SnowTrainPics && G.SnowTrainPics[s.pic] ? '<div class="pr-pic" aria-hidden="true">' + G.SnowTrainPics[s.pic] + '</div>' : '';
    var long = (s.en || '').length + (s.es || '').length > LONG_CHARS;
    var miss = '';
    if (cur.order === 'missed') miss = st.answered ? '<p class="pr-miss"><span>missed by</span> <span>' + st.missed + ' of ' + st.answered + '</span></p>' : '<p class="pr-miss muted">nobody answered yet</p>';
    h = '<div class="pr-wrap"><div class="pr-top"><button id="pr_close" data-pr="close">Close</button>' +
      '<span class="pr-pos"><span>' + (cur.i + 1) + ' of ' + total + '</span></span>' +
      '<span class="pr-name"><span data-no-es>' + esc(levelName(q, cur.level)) + '</span></span>' +
      '<button id="pr_en" class="pr-say" data-pr="en" aria-label="Read aloud"><span aria-hidden="true">🔊</span> <span data-no-es>EN</span></button>' +
      '<button id="pr_es" class="pr-say" data-pr="es" aria-label="Read aloud"><span aria-hidden="true">🔊</span> <span data-no-es>ES</span></button></div>' +
      miss + '<div class="pr-body">' + pic + '<div class="pr-sts' + (long ? ' pr-long' : '') + '">' +
      '<p class="pr-st" lang="en" data-l="en" data-no-es>' + esc(s.en) + '</p><p class="pr-st" lang="es" data-l="es" data-no-es>' + esc(s.es) + '</p></div></div>';
    if (cur.shown) {
      h += '<div class="pr-ans" id="pr_ans" role="status"><b class="pr-yn">' + answerLine(s.yes) + '</b>' +
        (s.fix_en ? '<p class="pr-fix" lang="en" data-no-es>' + esc(s.fix_en) + '</p>' : '') + (s.fix_es ? '<p class="pr-fix" lang="es" data-no-es>' + esc(s.fix_es) + '</p>' : '') +
        (cur.i === total - 1 ? '<p class="muted pr-last">That was the last one.</p>' : '') + '</div>';
    }
    h += '<p class="err pr-voice" id="pr_voice" role="status">' + esc(cur.voice || '') + '</p><div class="pr-nav"><button id="pr_back" data-pr="back"' + (cur.i === 0 && !cur.shown ? ' disabled' : '') + '>Back</button>' +
      (cur.shown ? '<button id="pr_next" class="primary" data-pr="next"' + (cur.i === total - 1 ? ' disabled' : '') + '>Next one</button>'
        : '<button id="pr_show" class="primary" data-pr="show">Show answer</button>') + '</div></div>';
    return h;
  }

  function draw() {
    var el = document.getElementById('present');
    if (!el) return;
    el.innerHTML = cur.mode === 'pick' ? pickerHtml(cur.opts) : cur.mode === 'class' ? classViewHtml() : showHtml();
    el.classList.toggle('pr-picking', cur.mode === 'pick');
  }

  function answer() {   // reveal, and read it in the language of the last 🔊 tapped (the app's language before any)
    cur.shown = true; draw();
    var s = cur.list[cur.i].s, l = cur.voice_l || lang();
    var line = answerLine(s.yes);
    if (l === 'es' && G.SnowEs && G.SnowEs.translateString) line = G.SnowEs.translateString(line);
    say(line + '.' + (s['fix_' + l] ? ' ' + s['fix_' + l] : ''), l);
  }
  function go(d) {
    var j = cur.i + d;
    if (j < 0 || j >= cur.list.length) return;
    cur.i = j; cur.shown = false; cur.voice = ''; draw();
  }
  function forward() { if (!cur || cur.mode !== 'show') return; if (!cur.shown) answer(); else go(1); }
  function backward() { if (!cur || cur.mode !== 'show') return; if (cur.i === 0) { if (cur.shown) { cur.shown = false; draw(); } } else go(-1); }

  function onClick(ev) {
    var b = ev.target.closest && ev.target.closest('[data-pr]');
    if (!b || !cur) return;
    var a = b.dataset.pr;
    if (a === 'close') close();
    else if (a === 'go') open(Object.assign({}, cur.opts, { quiz: b.dataset.quiz, level: Number(b.dataset.level), order: b.dataset.order }));
    else if (a === 'class') askClass(b.dataset.quiz, Number(b.dataset.level));
    else if (a === 'askyes') { var k = cur.ask; cur.ask = null; if (k) openClass(k.quiz, k.level); }
    else if (a === 'askback') { cur.ask = null; draw(); }
    else if (a === 'rejoin') rejoinClass();
    else if (cur.mode === 'class') {
      if (a === 'cshow') classAct('classShow', {});
      else if (a === 'cnext') classForward();
      else if (a === 'cback') classBackward();
      else if (a === 'cend') classAct('classEnd', {});
      else if (a === 'nextquiz') tvPicker();
      else if (a === 'en' || a === 'es') { var cs = classStmt(); if (cs) { cur.voice_l = a; say(cs[a], a); } }
    }
    else if (a === 'show') answer();
    else if (a === 'next') go(1);
    else if (a === 'back') backward();
    else if ((a === 'en' || a === 'es') && cur.mode === 'show') {
      var s = cur.list[cur.i].s; cur.voice_l = a; say(s[a], a);
    }
  }
  function onChange(ev) { if (cur && ev.target && ev.target.id === 'pr_tv') cur.tvTick = !!ev.target.checked; }
  function onKey(ev) {
    if (!cur || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    var k = String(ev.key).toLowerCase(), onBtn = ev.target && ev.target.closest && ev.target.closest('#present button');
    if (k === 'escape') { ev.preventDefault(); close(); return; }
    var tg = ev.target;   // keys typed into a text field never move Present (the trainer's search box sits under the overlay)
    if (tg && (tg.isContentEditable || (tg.tagName && /^(input|textarea|select)$/i.test(tg.tagName)))) return;
    if (cur.mode !== 'show' && cur.mode !== 'class') return;
    if ((k === 'enter' || k === ' ') && onBtn) return;   // a focused button takes its own Enter / Space
    if (k === 'arrowright' || k === 'pagedown' || k === ' ' || k === 'enter') { ev.preventDefault(); if (cur.mode === 'class') classForward(); else forward(); }
    else if (k === 'arrowleft' || k === 'pageup') { ev.preventDefault(); if (cur.mode === 'class') classBackward(); else backward(); }
  }

  // ---------- class mode (Task 5, 12/17/26) ----------
  // The trainer's side of a class: Open for class (from the picker), then this screen drives the SERVER's class (classShow, classMove,
  // classEnd; the class actions are admin only) and reads getClass every 3 s while it is open and the page is visible. What it shows comes
  // from the reply: the question the class is on, whether its answer is shown, "N of M answered", and after the last question the
  // results as counts only ("N of M passed", the most-missed statement), never a name or a score (Matt 12/16/26).
  // The TV (the "This is the TV" tick): this device's localStorage TV_KEY holds the class id, the page shows nothing but this screen
  // (body.class-tv hides the header, the tabs and every other screen), Escape and Back do nothing, and when its class ends, here or on
  // another screen or by the server's own clock, opts.tvEnded() signs the device out (lib/app.js). A screen opened without the tick (Matt's
  // phone) closes when the class ends and keeps its sign-in.
  var TV_KEY = 'snow-class-tv', CLASS_POLL_MS = 3000, pollT = null, pollN = 0;
  function tvKey() { try { return localStorage.getItem(TV_KEY) || null; } catch (e) { return null; } }
  function tvMark(id) { try { localStorage.setItem(TV_KEY, id); } catch (e) { /* refused: this screen still runs as the TV until it closes */ } }
  function tvClear() { try { localStorage.removeItem(TV_KEY); } catch (e) { /* nothing to clear */ } }
  // R10 (final fix wave): "This is the TV" starts ticked only on a screen without a touch-first pointer (a laptop or the TV itself);
  // on a phone it starts unticked, so Matt's phone stays his phone unless he ticks it.
  function tvDefault() { try { return !(G.matchMedia && G.matchMedia('(pointer: coarse)').matches); } catch (e) { return true; } }

  // classStep(nums, num, d) -> the n to move to, null (the results screen, after the last), or undefined (nowhere to go). Pure.
  // nums = the level's live statement numbers in quiz order; num = where the class is (null = the results screen).
  function classStep(nums, num, d) {
    if (num === null || num === undefined) return d < 0 && nums.length ? nums[nums.length - 1] : undefined;
    var i = nums.indexOf(num);
    if (i === -1) return undefined;
    if (d > 0) return i + 1 < nums.length ? nums[i + 1] : null;
    return i > 0 ? nums[i - 1] : undefined;
  }
  function classNums(c) { return G.CrewTraining.statements(G.CrewTrainBank, c.quiz, c.level).map(function (s) { return s.n; }); }
  function classStmt() {
    var c = cur && cur.cls;
    if (!c || c.num === null || c.num === undefined) return null;
    return G.CrewTraining.statements(G.CrewTrainBank, c.quiz, c.level).filter(function (s) { return s.n === c.num; })[0] || null;
  }
  function stmtOfN(c, n) { return G.CrewTraining.statements(G.CrewTrainBank, c.quiz, c.level).filter(function (s) { return s.n === n; })[0] || null; }

  function classViewHtml() {
    var c = cur.cls, busy = cur.busy ? ' disabled' : '';
    var h = '<div class="pr-wrap pr-class"><div class="pr-top">' + (cur.tv ? '' : '<button id="pr_close" data-pr="close">Close</button>');
    if (!c) return h + '</div><p class="muted pr-loading">Loading…</p></div>';
    var q = null; quizzes().forEach(function (x) { if (x.id === c.quiz) q = x; });
    var nums = classNums(c), idx = nums.indexOf(c.num), s = classStmt();
    h += (s ? '<span class="pr-pos"><span>' + (idx + 1) + ' of ' + nums.length + '</span></span>' : '<span class="pr-pos"></span>') +
      '<span class="pr-name"><span>Class:</span> <span data-no-es>' + esc(q ? levelName(q, c.level) : c.quiz) + '</span></span>' +
      (s ? '<button id="pr_en" class="pr-say" data-pr="en" aria-label="Read aloud"><span aria-hidden="true">🔊</span> <span data-no-es>EN</span></button>' +
        '<button id="pr_es" class="pr-say" data-pr="es" aria-label="Read aloud"><span aria-hidden="true">🔊</span> <span data-no-es>ES</span></button>' : '') + '</div>';
    if (s) {
      var pic = s.pic && G.SnowTrainPics && G.SnowTrainPics[s.pic] ? '<div class="pr-pic" aria-hidden="true">' + G.SnowTrainPics[s.pic] + '</div>' : '';
      var long = (s.en || '').length + (s.es || '').length > LONG_CHARS;
      h += '<p class="pr-miss pr-count" id="pr_count"><span>' + Number(c.answered || 0) + ' of ' + Number(c.here_count || 0) + ' answered</span></p>' +
        '<div class="pr-body">' + pic + '<div class="pr-sts' + (long ? ' pr-long' : '') + '">' +
        '<p class="pr-st" lang="en" data-l="en" data-no-es>' + esc(s.en) + '</p><p class="pr-st" lang="es" data-l="es" data-no-es>' + esc(s.es) + '</p></div></div>';
      if (c.shown) {
        h += '<div class="pr-ans" id="pr_ans" role="status"><b class="pr-yn">' + answerLine(s.yes) + '</b>' +
          (s.fix_en ? '<p class="pr-fix" lang="en" data-no-es>' + esc(s.fix_en) + '</p>' : '') + (s.fix_es ? '<p class="pr-fix" lang="es" data-no-es>' + esc(s.fix_es) + '</p>' : '') + '</div>';
      }
    } else {   // the results screen: counts only
      var r = c.results || {}, mm = r.most_missed && stmtOfN(c, r.most_missed.n);
      h += '<div class="pr-body pr-res"><p class="pr-st" id="pr_passed"><span>' + Number(r.passed || 0) + ' of ' + Number(r.here_count === undefined ? c.here_count || 0 : r.here_count) + ' passed</span></p>' +
        (mm ? '<div class="pr-mm" id="pr_missed"><p class="pr-miss"><span>Most missed:</span></p><div class="pr-sts pr-long"><p class="pr-st" lang="en" data-no-es>' + esc(mm.en) +
          '</p><p class="pr-st" lang="es" data-no-es>' + esc(mm.es) + '</p></div></div>' : '') + '</div>';
    }
    h += '<p class="err pr-voice" id="pr_err" role="status">' + esc(cur.err || '') + '</p><p class="err pr-voice" id="pr_voice" role="status">' + esc(cur.voice || '') + '</p>' +
      '<div class="pr-nav"><button id="pr_back" data-pr="cback"' + (classStep(nums, c.num, -1) === undefined || cur.busy ? ' disabled' : '') + '>Back</button>' +
      (s ? (c.shown ? '<button id="pr_next" class="primary" data-pr="cnext"' + busy + '>Next one</button>' : '<button id="pr_show" class="primary" data-pr="cshow"' + busy + '>Show answer</button>') : '') +
      (!s && cur.tv ? '<button id="pr_nextquiz" class="primary" data-pr="nextquiz"' + busy + '>Next quiz</button>' : '') +
      '<button id="pr_end" data-pr="cend"' + busy + '>End class</button></div></div>';
    return h;
  }

  // The class is over for this screen (ended here or elsewhere, or gone by the server's clock). The TV signs out; any other screen closes.
  function classGone() {
    var o = cur.opts || {}, tv = cur.tv;
    if (tv) { tvClear(); close(true); if (typeof o.tvEnded === 'function') o.tvEnded(); }
    else close();
  }
  async function classAct(action, body) {
    var me = cur;
    if (!me || me.mode !== 'class' || me.busy || !me.cls) return;
    me.busy = true; me.err = ''; pollN++; draw();   // a poll already out is answered for the class as it was: dropped
    var r;
    try { r = await me.opts.call(action, Object.assign({ class_id: me.cls.class_id }, body)); } catch (e) { r = { ok: false, code: 'network' }; }
    if (cur !== me) return;
    me.busy = false;
    if (r && r.code === 'signin') { close(true); if (typeof me.opts.signedOut === 'function') me.opts.signedOut(r.reason); return; }
    if (r && r.ok) {
      if (action === 'classEnd' || !r.class) return classGone();
      me.cls = r.class; me.classId = r.class.class_id; me.voice = ''; draw();
      if (action === 'classShow') speakShown();
      return;
    }
    if (r && r.code === 'conflict') return me.tv ? classRead() : classGone();   // "That class has ended": the TV reads whether another class replaced it (R9)
    me.err = 'Not saved: ' + (r && r.reason ? r.reason : 'no signal'); draw();
  }
  function speakShown() {   // after Show answer (a tap on this screen): the answer and the fix, as Present reads them
    var s = classStmt(); if (!s) return;
    var l = cur.voice_l || lang(), line = answerLine(s.yes);
    if (l === 'es' && G.SnowEs && G.SnowEs.translateString) line = G.SnowEs.translateString(line);
    say(line + '.' + (s['fix_' + l] ? ' ' + s['fix_' + l] : ''), l);
  }
  function classForward() {
    var c = cur && cur.cls;
    if (!c || c.num === null || c.num === undefined) return;
    if (!c.shown) classAct('classShow', {});
    else classAct('classMove', { num: classStep(classNums(c), c.num, 1) });
  }
  function classBackward() {
    var c = cur && cur.cls; if (!c) return;
    var n = classStep(classNums(c), c.num, -1);
    if (n !== undefined) classAct('classMove', { num: n });
  }
  async function classRead() {
    var me = cur, mine = ++pollN, r;
    if (!me || me.mode !== 'class' || me.busy) return;
    try { r = await me.opts.read('getClass', {}); } catch (e) { r = null; }
    if (cur !== me || mine !== pollN || me.busy) return;
    if (r && r.code === 'signin') { close(true); if (typeof me.opts.signedOut === 'function') me.opts.signedOut(r.reason); return; }
    if (!(r && r.ok === true && Object.prototype.hasOwnProperty.call(r, 'class'))) return;   // no signal: the screen stays as it was
    var c = r.class || null;
    if (!c) return classGone();   // ended (End class, 3 h, midnight): the TV signs out, any other screen closes
    if (me.classId && c.class_id !== me.classId) {   // another class opened over it
      if (!me.tv) return classGone();
      tvMark(c.class_id);   // R9: the TV follows the class that replaced its own and stays the TV
    }
    var was = JSON.stringify(me.cls);
    me.cls = c; me.classId = c.class_id;
    if (was !== JSON.stringify(c)) draw();
  }
  function stopPoll() { clearTimeout(pollT); pollT = null; pollN++; }
  // Every 3 s while this screen shows a class, reading only while the page is visible; the next tick is set even when a draw throws.
  function schedulePoll() {
    clearTimeout(pollT);
    pollT = setTimeout(async function () {
      pollT = null;
      if (!cur || cur.mode !== 'class') return;
      try { if (document.visibilityState === 'visible') await classRead(); }
      finally { if (cur && cur.mode === 'class' && !pollT) schedulePoll(); }
    }, CLASS_POLL_MS);
  }
  function enterClass(opts, cls, tv, classId) {
    cur = { mode: 'class', opts: opts, tv: !!tv, cls: cls, classId: classId || (cls && cls.class_id) || null, busy: false, err: '', voice: '', voice_l: null };
    if (tv) document.body.classList.add('class-tv');
    if (typeof opts.classChanged === 'function') opts.classChanged();   // the trainers' screen reads its class bar when this closes
    draw(); schedulePoll();
  }
  // From the picker: open the class on the server, then this screen becomes its controls (the TV, when ticked).
  async function openClass(quiz, level) {
    var me = cur;
    if (!me || me.mode !== 'pick' || me.busy || typeof me.opts.call !== 'function') return;
    var box = document.getElementById('pr_tv'), tv = me.tv ? true : box ? !!box.checked : tvDefault();
    me.busy = true; me.err = ''; draw();
    var r;
    try { r = await me.opts.call('classOpen', { quiz: quiz, level: level }); } catch (e) { r = { ok: false, code: 'network' }; }
    if (cur !== me) return;
    me.busy = false;
    if (r && r.code === 'signin') { close(true); if (typeof me.opts.signedOut === 'function') me.opts.signedOut(r.reason); return; }
    if (!(r && r.ok && r.class)) { me.err = 'Not saved: ' + (r && r.reason ? r.reason : 'no signal'); draw(); return; }
    if (tv) tvMark(r.class.class_id);
    enterClass(me.opts, r.class, tv);
  }
  // Open for class with a class already open (R7): ask first; with none, open at once.
  function askClass(quiz, level) {
    var me = cur;
    if (!me || me.mode !== 'pick' || me.busy) return;
    if (!me.tv && me.opts.openCls && me.opts.openCls.class_id) { me.ask = { quiz: quiz, level: level }; me.err = ''; draw(); return; }
    openClass(quiz, level);
  }
  // Rejoin the class (R7): this screen becomes the open class's controls (never the TV: no mark, no classOpen) and reads it at once,
  // so a class ended since the picker opened closes it again on that read.
  function rejoinClass() {
    var me = cur, oc = me && me.opts.openCls;
    if (!me || me.mode !== 'pick' || me.busy || !oc || !oc.class_id) return;
    if (me.tv) tvMark(oc.class_id);
    enterClass(me.opts, oc, !!me.tv);
    classRead();
  }
  // R9: Next quiz on the TV's results screen: back to the picker, still the TV (no sign-out, header and tabs stay hidden). Open for class
  // there opens the next quiz and marks this device with its class id; Rejoin the class goes back to the class just finished.
  function tvPicker() {
    var me = cur;
    if (!me || !me.tv || me.mode !== 'class' || me.busy) return;
    stopPoll();
    cur = { mode: 'pick', opts: Object.assign({}, me.opts, { openCls: me.cls }), tv: true, voice: '' };
    draw();
  }
  // The TV, reopened (lib/app.js at sign-in, the key set): the class screen at once, its first read now, then every 3 s.
  function openTv(opts, classId) {
    var wasOpen = isOpen();
    if (wasOpen) close(true);
    mount(opts);
    enterClass(opts, null, true, classId);
    classRead();
    sync();
  }

  function mount(opts, mode) {
    var el = document.getElementById('present');
    if (!el) {
      el = document.createElement('div'); el.id = 'present'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Training on the TV');
      el.addEventListener('click', onClick);
      el.addEventListener('change', onChange);
      document.body.appendChild(el);
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();   // the button that opened this must not take Enter / Space
      keyFn = onKey; document.addEventListener('keydown', keyFn);
      if (G.SnowSpeak && G.SnowSpeak.warm) G.SnowSpeak.warm();
    }
    return el;
  }
  // The picker: every quiz level. Signed out (opts.signedIn false) it offers quiz order only.
  function openPicker(opts) {
    var wasOpen = isOpen();
    cur = { mode: 'pick', opts: opts || {}, voice: '' };
    mount(opts); draw();
    if (!wasOpen) sync();
  }
  // open({ quiz, level, order: 'quiz' | 'missed', rows, day, hereIds, signedIn, sync })
  function open(opts) {
    var wasOpen = isOpen();
    var q = null; quizzes().forEach(function (x) { if (x.id === opts.quiz) q = x; });
    if (!q) return;
    var level = Number(opts.level), stmts = G.CrewTraining.statements(G.CrewTrainBank, q.id, level), list;
    if (opts.order === 'missed' && opts.signedIn !== false) {
      var ord = order(G.CrewTrainBank, q.id, level, opts.rows || [], opts.day, opts.hereIds === undefined ? null : opts.hereIds);
      list = ord.map(function (o) { return { s: stmts.filter(function (s) { return s.n === o.n; })[0], missed: o.missed, answered: o.answered }; });
    } else list = stmts.map(function (s) { return { s: s, missed: 0, answered: 0 }; });
    if (!list.length) return;
    cur = { mode: 'show', opts: opts, q: q, quiz: q.id, level: level, order: opts.order === 'missed' && opts.signedIn !== false ? 'missed' : 'quiz', list: list, i: 0, shown: false, voice: '', voice_l: null };
    mount(opts, 'show'); draw();
    if (!wasOpen) sync();
  }
  function isOpen() { return !!cur; }
  function close(force) {
    if (!cur) return;
    if (cur.tv && force !== true) return;   // the TV's class screen closes only at End class or a sign-out (Escape and Back do nothing)
    var fn = cur.opts && cur.opts.sync;
    cur = null;
    stopPoll();
    if (document.body && document.body.classList) document.body.classList.remove('class-tv');
    if (keyFn) { document.removeEventListener('keydown', keyFn); keyFn = null; }
    var el = document.getElementById('present'); if (el) el.remove();
    if (typeof fn === 'function') fn();
  }

  // I4 (final review): a sign-out closes a Present opened by a signed-in trainer; the signed-out TV picker (opened from the sign-in screen) stays.
  function closeSignedIn() { if (cur && !(cur.opts && cur.opts.signedIn === false)) close(true); }

  return { order: order, isOpen: isOpen, open: open, openPicker: openPicker, pickerHtml: pickerHtml, close: close, closeSignedIn: closeSignedIn,
    classStep: classStep, openTv: openTv, isTv: function () { return !!(cur && cur.tv); }, tvKey: tvKey, tvClear: tvClear, TV_KEY: TV_KEY, POLL_MS: CLASS_POLL_MS };
});
