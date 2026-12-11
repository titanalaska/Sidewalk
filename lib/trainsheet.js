(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CrewTrainSheet = factory();
})(this, function () {
  'use strict';

  // The crew training record's page (design 12/9/26): turns a model from CrewTraining.dayModel / everyoneModel into HTML. The server
  // saves it as a PDF after midnight; the phone prints it with an English | Español switch. PURE: no Apps Script calls, no Date of
  // the local clock, no names. Dates and times are read from strings ('YYYY-MM-DD', the row's `at`). Copied byte for byte into the
  // public phone repo.
  // Language: every statement is two spans, .tr-en and .tr-es. The css hides .tr-es by default; a print area that carries
  // data-es-scope="es" shows the Spanish and hides the English. Names and statements sit under data-no-es so the phone's translator
  // leaves them alone; the labels are plain English for the phone's dictionary. The server's PDF asks for { only: 'en' } (I3, final
  // review 12/10/26): Google's HTML-to-PDF converter has never been seen to honour display:none, so its page carries no Spanish span at all.

  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  var css = [
    '@page { size: letter; margin: 0.5in }',
    '.trpage { font-family: Arial, Helvetica, sans-serif; font-size: 11pt; color: #000 }',
    '.trpage h1 { font-size: 18pt; margin: 0 0 4pt }',
    '.trpage h2 { font-size: 13pt; margin: 12pt 0 4pt }',
    '.trpage p { margin: 2pt 0 }',
    '.trperson { margin: 8pt 0; padding: 6pt 0; border-top: 1px solid #999; break-inside: avoid; page-break-inside: avoid }',
    '.trperson h3 { font-size: 12pt; margin: 0 0 3pt }',
    '.trkey { break-inside: avoid; page-break-inside: avoid }',
    '.tr-es { display: none }',
    '[data-es-scope="es"] .tr-es { display: inline }',
    '[data-es-scope="es"] .tr-en { display: none }'
  ].join('\n');

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function noEs(s) { return '<span data-no-es>' + esc(s) + '</span>'; }

  // 'YYYY-MM-DD' -> 'Saturday, December 12, 2026'. The weekday comes from UTC arithmetic on the three numbers, never the local clock.
  function writtenDate(day) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day));
    if (!m) return esc(day);
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    return WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()] + ', ' + MONTHS[mo - 1] + ' ' + d + ', ' + y;
  }

  // '2026-12-12T09:55:00.000-09:00' -> '9:55 AM' (the wall clock the row was written with).
  function clock(at) {
    var h = Number(String(at).slice(11, 13)), mm = String(at).slice(14, 16);
    if (!(h >= 0 && h <= 23)) return '';
    return ((h % 12) || 12) + ':' + mm + ' ' + (h < 12 ? 'AM' : 'PM');
  }

  function shortDay(at) { return Number(String(at).slice(5, 7)) + '/' + Number(String(at).slice(8, 10)); }

  function quizOf(bank, id) {
    var qs = (bank && bank.QUIZZES) || [];
    for (var i = 0; i < qs.length; i++) if (qs[i].id === id) return qs[i];
    return null;
  }
  // A quiz or check-off name is a pair like a statement (R39): English in .tr-en, Spanish in .tr-es, both under data-no-es (names never go
  // through the phone's dictionary). An item with no Spanish says its English in both; an unknown id says the id in both.
  function pairHtml(en, es) { return '<span class="tr-en" data-no-es>' + esc(en) + '</span><span class="tr-es" data-no-es>' + esc(es) + '</span>'; }
  function quizName(bank, id) { var q = quizOf(bank, id); return q && q.en ? pairHtml(q.en, q.es || q.en) : pairHtml(id, id); }
  function checkName(bank, id) {
    var cs = (bank && bank.CHECKOFFS) || [];
    for (var i = 0; i < cs.length; i++) if (cs[i].id === id) return pairHtml(cs[i].en || id, cs[i].es || cs[i].en || id);
    return pairHtml(id, id);
  }

  // R25: every phrase the phone's Spanish print translates is its own element, apart from names (data-no-es) and punctuation, so each
  // text node is a whole phrase a rule can anchor on. The plain text of the page reads exactly as before.
  function ph(s) { return '<span>' + esc(s) + '</span>'; }
  // 'General quiz' + ' ' + 'L1' (+ ' try 2'): the name alone under data-no-es, the tag and the try number each a phrase.
  function levelHtml(bank, quiz, level, tryN) { return quizName(bank, quiz) + ' ' + ph('L' + level) + (tryN > 1 ? ' ' + ph('try ' + tryN) : ''); }
  // The key's heading has no try.
  function topicHtml(bank, quiz, level) { return levelHtml(bank, quiz, level, 0); }

  function head(titleText, dayText) {
    return '<h1>' + esc(titleText) + '</h1>' + (dayText ? '<p>' + dayText + '</p>' : '') + '<p>Prepared by Matt Walsh</p>';
  }

  function checkLine(bank, c) {
    return '<p>\u2713 ' + checkName(bank, c.item) + (c.by_name ? ' \u00b7 ' + noEs(c.by_name) : '') + (c.at ? ' ' + esc(clock(c.at)) : '') + '</p>';
  }

  function dayQuizLine(bank, q) {
    var tail;
    if (q.finished) {
      tail = ph(q.right + ' of ' + q.total) + (q.missed && q.missed.length ? ' \u00b7 ' + ph('missed ' + q.missed.join(', ')) : '');
    } else {
      tail = ph(q.answered + ' of ' + q.total + ' answered (not finished)');
    }
    return '<p>' + levelHtml(bank, q.quiz, q.level, q.try) + ': ' + tail + '</p>';
  }

  function keyHtml(model, bank) {
    var out = '<h2>Key</h2>';
    (model.key || []).forEach(function (k) {
      out += '<div class="trkey"><h3>' + topicHtml(bank, k.quiz, k.level) + '</h3>';
      (k.stmts || []).forEach(function (s) {
        out += '<p>' + esc(s.n) + '. <span class="tr-en" data-no-es>' + esc(s.en) + '</span><span class="tr-es" data-no-es>' + esc(s.es) + '</span> \u2014 ' + ph(s.yes ? 'Yes' : 'No') + '</p>';
      });
      out += '</div>';
    });
    return out;
  }

  function shell(body) { return '<style>' + css + '</style><section class="trpage">' + body + '</section>'; }

  // { only: 'en' }: every Spanish span out. Each is pairHtml's or a key statement's, and esc() leaves no '<' inside one.
  var ES_SPAN = /<span class="tr-es" data-no-es>[^<]*<\/span>/g;
  function finish(html, opts) { return opts && opts.only === 'en' ? html.replace(ES_SPAN, '') : html; }

  function dayHtml(model, bank, opts) {
    if (!model || !model.people || !model.people.length) return '';
    var topics = [];
    ((model.topics && model.topics.checks) || []).forEach(function (id) { topics.push(checkName(bank, id)); });
    ((model.topics && model.topics.quizzes) || []).forEach(function (p) { topics.push(topicHtml(bank, p.quiz, p.level)); });
    var out = head('Crew training', writtenDate(model.day));
    out += '<h2>Topics</h2><p>' + (topics.join(', ') || '\u2014') + '</p>';
    out += '<h2>Trainers</h2><p>' + ((model.trainers || []).map(noEs).join(', ') || '\u2014') + '</p>';
    model.people.forEach(function (p) {
      out += '<div class="trperson"><h3>' + noEs(p.name) + '</h3>';

      (p.checks || []).forEach(function (c) { out += checkLine(bank, c); });
      (p.quizzes || []).forEach(function (q) { out += dayQuizLine(bank, q); });
      out += '</div>';
    });
    out += keyHtml(model, bank);
    return finish(shell(out), opts);
  }

  function everyoneHtml(model, bank, opts) {
    var out = head('Crew training: the whole season', '');
    if (!model || !model.people || !model.people.length) return finish(shell(out + '<p>Nobody on the training list yet.</p>'), opts);
    model.people.forEach(function (p) {
      out += '<div class="trperson"><h3>' + noEs(p.name) + '</h3>';
      Object.keys(p.checks || {}).forEach(function (item) {
        var c = p.checks[item];
        if (!c || !c.on) return;
        out += '<p>\u2713 ' + checkName(bank, item) + (c.by_name ? ' \u00b7 ' + noEs(c.by_name) : '') + ' ' + esc(shortDay(c.at) + ' ' + clock(c.at)) + '</p>';
      });
      (p.quizzes || []).forEach(function (q) {
        var parts = (q.tries || []).map(function (t) { return ph(t.finished ? t.right + ' of ' + t.total : 'not finished'); });
        var tail = parts.length ? parts.join(', ' + ph('then') + ' ') : ph(q.open ? 'not started' : 'not open yet');
        out += '<p>' + levelHtml(bank, q.quiz, q.level, 0) + ': ' + tail + '</p>';
      });
      out += '</div>';
    });
    out += keyHtml(model, bank);
    return finish(shell(out), opts);
  }

  // A day already saved is remade as "(updated)"; the first file is never touched.
  function fileName(day, updated) { return day + (updated ? ' Crew training (updated).pdf' : ' Crew training.pdf'); }

  return { css: css, dayHtml: dayHtml, everyoneHtml: everyoneHtml, fileName: fileName };
});
