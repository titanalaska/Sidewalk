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

  // I2 (final review 12/10/26): Chrome answers getVoices() with [] until its voices have loaded. An EMPTY list is not "no voice": the
  // utterance goes out naming only the language and the phone picks the voice. 'no-voice' only when the list is known and lacks it.
  var LANG_TAG = { es: 'es-MX', en: 'en-US' };
  function say(text, lang, synth) {
    if (!synth && typeof speechSynthesis !== 'undefined') synth = speechSynthesis;
    var Utter = typeof SpeechSynthesisUtterance !== 'undefined' ? SpeechSynthesisUtterance : null;
    if (!synth || !Utter) return 'no-speech';
    synth.cancel();   // first, always: a second tap restarts, and two statements never talk over each other
    var voices = synth.getVoices() || [];
    var voice = pickVoice(voices, lang);
    if (!voice && voices.length) return 'no-voice';
    var u = new Utter(text);
    if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = LANG_TAG[lang] || lang;
    u.rate = RATE;
    synth.speak(u);
    return 'ok';
  }

  // Ask for the voices early (the Training screen calls this when it draws): Chrome starts loading them on the first ask. One
  // voiceschanged listener per speech object, which reads them again when they arrive.
  var listening = null;
  function warm(synth) {
    if (synth === undefined && typeof speechSynthesis !== 'undefined') synth = speechSynthesis;
    if (!synth || typeof synth.getVoices !== 'function') return;
    try {
      synth.getVoices();
      if (listening !== synth && typeof synth.addEventListener === 'function') {
        synth.addEventListener('voiceschanged', function () { synth.getVoices(); });
        listening = synth;
      }
    } catch (e) { /* a phone that refuses: say() answers for itself */ }
  }

  return { pickVoice: pickVoice, say: say, warm: warm, RATE: RATE };
});
