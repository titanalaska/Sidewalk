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
    var h = '<div class="pr-wrap"><div class="pr-top"><h2>Training on the TV</h2><button id="pr_close" data-pr="close">Close</button></div>';
    quizzes().forEach(function (q) {
      h += '<section class="card pr-q" data-prq="' + esc(q.id) + '">';
      levelsOf(q).forEach(function (l) {
        h += '<div class="pr-lv" data-prlv="' + esc(q.id) + '-' + l + '"><b data-no-es>' + esc(levelName(q, l)) + '</b><span class="pr-go">' +
          '<button data-pr="go" data-quiz="' + esc(q.id) + '" data-level="' + l + '" data-order="quiz">In quiz order</button>' +
          (opts && opts.signedIn ? '<button data-pr="go" data-quiz="' + esc(q.id) + '" data-level="' + l + '" data-order="missed">Most missed today</button>' : '') +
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
    el.innerHTML = cur.mode === 'pick' ? pickerHtml(cur.opts) : showHtml();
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
    else if (a === 'show') answer();
    else if (a === 'next') go(1);
    else if (a === 'back') backward();
    else if ((a === 'en' || a === 'es') && cur.mode === 'show') {
      var s = cur.list[cur.i].s; cur.voice_l = a; say(s[a], a);
    }
  }
  function onKey(ev) {
    if (!cur || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    var k = String(ev.key).toLowerCase(), onBtn = ev.target && ev.target.closest && ev.target.closest('#present button');
    if (k === 'escape') { ev.preventDefault(); close(); return; }
    var tg = ev.target;   // keys typed into a text field never move Present (the trainer's search box sits under the overlay)
    if (tg && (tg.isContentEditable || (tg.tagName && /^(input|textarea|select)$/i.test(tg.tagName)))) return;
    if (cur.mode !== 'show') return;
    if ((k === 'enter' || k === ' ') && onBtn) return;   // a focused button takes its own Enter / Space
    if (k === 'arrowright' || k === 'pagedown' || k === ' ' || k === 'enter') { ev.preventDefault(); forward(); }
    else if (k === 'arrowleft' || k === 'pageup') { ev.preventDefault(); backward(); }
  }

  function mount(opts, mode) {
    var el = document.getElementById('present');
    if (!el) {
      el = document.createElement('div'); el.id = 'present'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Training on the TV');
      el.addEventListener('click', onClick);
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
  function close() {
    if (!cur) return;
    var fn = cur.opts && cur.opts.sync;
    cur = null;
    if (keyFn) { document.removeEventListener('keydown', keyFn); keyFn = null; }
    var el = document.getElementById('present'); if (el) el.remove();
    if (typeof fn === 'function') fn();
  }

  // I4 (final review): a sign-out closes a Present opened by a signed-in trainer; the signed-out TV picker (opened from the sign-in screen) stays.
  function closeSignedIn() { if (cur && !(cur.opts && cur.opts.signedIn === false)) close(); }

  return { order: order, isOpen: isOpen, open: open, openPicker: openPicker, pickerHtml: pickerHtml, close: close, closeSignedIn: closeSignedIn };
});
