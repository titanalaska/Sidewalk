// Read-aloud (lib/speak.js): the voice order, the missing-speech answers, cancel before speak, and the slow rate.
const test = require('node:test');
const assert = require('node:assert/strict');
const Speak = require('../lib/speak.js');

const v = (lang) => ({ lang, name: lang });
function fake(voices) {
  const calls = [];
  return { calls, getVoices: () => voices, cancel: () => calls.push('cancel'), speak: (u) => calls.push(['speak', u]) };
}
globalThis.SpeechSynthesisUtterance = function (text) { this.text = text; };

test('speak: Spanish prefers es-MX, then es-US, then any es', () => {
  assert.equal(Speak.pickVoice([v('es-ES'), v('es-US'), v('es-MX')], 'es').lang, 'es-MX');
  assert.equal(Speak.pickVoice([v('es-ES'), v('es-US')], 'es').lang, 'es-US');
  assert.equal(Speak.pickVoice([v('en-US'), v('es-ES')], 'es').lang, 'es-ES');
  assert.equal(Speak.pickVoice([v('en-US')], 'es'), null);
  assert.equal(Speak.pickVoice([], 'es'), null);
});
test('speak: English prefers en-US, then any en; Android underscores read the same', () => {
  assert.equal(Speak.pickVoice([v('en-GB'), v('en-US')], 'en').lang, 'en-US');
  assert.equal(Speak.pickVoice([v('en-GB'), v('es-MX')], 'en').lang, 'en-GB');
  assert.equal(Speak.pickVoice([v('es_MX'), v('es-ES')], 'es').lang, 'es_MX');
  assert.equal(Speak.pickVoice([v('es-MX')], 'en'), null);
});
test('speak: say answers no-speech without speechSynthesis, no-voice without a voice', () => {
  const saved = globalThis.SpeechSynthesisUtterance;
  assert.equal(Speak.say('hi', 'es', null), 'no-speech');
  assert.equal(Speak.say('hi', 'es', fake([v('en-US')])), 'no-voice');
  delete globalThis.SpeechSynthesisUtterance;
  assert.equal(Speak.say('hi', 'en', fake([v('en-US')])), 'no-speech');
  globalThis.SpeechSynthesisUtterance = saved;
});
test('speak: say cancels first, then speaks once at rate 0.8 with the chosen voice', () => {
  const s = fake([v('es-US'), v('es-MX')]);
  assert.equal(Speak.say('Hola', 'es', s), 'ok');
  assert.equal(s.calls.length, 2);
  assert.equal(s.calls[0], 'cancel');
  const u = s.calls[1][1];
  assert.equal(s.calls[1][0], 'speak');
  assert.equal(u.text, 'Hola');
  assert.equal(u.rate, 0.8);
  assert.equal(u.voice.lang, 'es-MX');
  assert.equal(u.lang, 'es-MX');
});

test('speak: cancel runs first even when there is no voice to speak with', () => {
  const s = fake([v('en-US')]);
  assert.equal(Speak.say('hi', 'es', s), 'no-voice');
  assert.deepEqual(s.calls, ['cancel']);
});

// I2 (final review 12/10/26): Chrome answers getVoices() with [] until its voices have loaded. An EMPTY list is not "no voice": say()
// speaks anyway, naming only the language (es-MX / en-US) and letting the phone choose; 'no-voice' only when the list is known and
// lacks the language. warm() asks for the voices early (when Training draws) and listens once for voiceschanged.
test('speak I2: an empty voice list still speaks, with the language and no voice set, and says nothing is wrong', () => {
  const s = fake([]);
  assert.equal(Speak.say('Hola', 'es', s), 'ok');
  assert.equal(s.calls[0], 'cancel');
  assert.equal(s.calls.length, 2);
  const u = s.calls[1][1];
  assert.equal(u.text, 'Hola');
  assert.equal(u.lang, 'es-MX');
  assert.equal(u.voice, undefined, 'no voice set: the phone picks one for es-MX');
  assert.equal(u.rate, 0.8);
  const e = fake([]);
  assert.equal(Speak.say('Hi', 'en', e), 'ok');
  assert.equal(e.calls[1][1].lang, 'en-US');
  // a list that is not empty and has no Spanish voice still says so
  const n = fake([v('en-US')]);
  assert.equal(Speak.say('Hola', 'es', n), 'no-voice');
  assert.deepEqual(n.calls, ['cancel']);
});
test('speak I2: warm() asks for the voices and listens for voiceschanged once, however often Training draws', () => {
  let asked = 0; const heard = [];
  const s = { getVoices: () => { asked++; return []; }, addEventListener: (type, f) => heard.push({ type, f }) };
  Speak.warm(s);
  assert.equal(asked, 1);
  assert.deepEqual(heard.map((h) => h.type), ['voiceschanged']);
  Speak.warm(s);
  assert.equal(asked, 2, 'each draw asks again (cheap; Chrome starts loading on the ask)');
  assert.equal(heard.length, 1, 'one listener, never one per draw');
  heard[0].f();
  assert.equal(asked, 3, 'the voices are read when they arrive');
  // a phone without speech, or a synth with no addEventListener (some WebViews), is left alone
  assert.doesNotThrow(() => Speak.warm(null));
  let a2 = 0;
  assert.doesNotThrow(() => Speak.warm({ getVoices: () => { a2++; return []; } }));
  assert.equal(a2, 1);
});
