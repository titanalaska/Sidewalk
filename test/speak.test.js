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
