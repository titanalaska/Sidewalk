(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SnowSpeak = factory();
})(this, function () {
  'use strict';

  // Read a statement aloud with the phone's own voices (many crew read Spanish better than English, some neither well).
  // No words of its own. Phone browsers only speak from a tap, so say() must be called inside one.
  var RATE = 0.8;   // slower than normal: a statement is heard once, in a truck or a yard

  // Spanish: es-MX first (the crew's Spanish), then es-US, then any es. English: en-US, then any en.
  function pickVoice(voices, lang) {
    var list = voices ? Array.prototype.slice.call(voices) : [];
    function tag(v) { return String((v && v.lang) || '').replace('_', '-').toLowerCase(); }
    function first(test) { for (var i = 0; i < list.length; i++) if (test(tag(list[i]))) return list[i]; return null; }
    function starts(p) { return function (t) { return t === p || t.indexOf(p + '-') === 0; }; }
    if (lang === 'es') return first(function (t) { return t === 'es-mx'; }) || first(function (t) { return t === 'es-us'; }) || first(starts('es'));
    if (lang === 'en') return first(function (t) { return t === 'en-us'; }) || first(starts('en'));
    return null;
  }

  function say(text, lang, synth) {
    if (!synth && typeof speechSynthesis !== 'undefined') synth = speechSynthesis;
    var Utter = typeof SpeechSynthesisUtterance !== 'undefined' ? SpeechSynthesisUtterance : null;
    if (!synth || !Utter) return 'no-speech';
    synth.cancel();   // first, always: a second tap restarts, and two statements never talk over each other
    var voice = pickVoice(synth.getVoices(), lang);
    if (!voice) return 'no-voice';
    var u = new Utter(text);
    u.voice = voice; u.lang = voice.lang; u.rate = RATE;
    synth.speak(u);
    return 'ok';
  }

  return { pickVoice: pickVoice, say: say, RATE: RATE };
});
