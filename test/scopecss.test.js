// The print view's scopeCss (lib/shiftlogui.js), Task 11 (ruling R12). It puts every rule of a sheet's stylesheet under #printsheets. The
// training record's language rules start with [data-es-scope="es"], an attribute SnowEs.scope sets on #printsheets ITSELF, so that selector
// must attach to #printsheets with no space; every other selector keeps its descendant space exactly as before.
// The function is read out of the browser file (it is not a module) and run on its own.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'shiftlogui.js'), 'utf8').replace(/\r\n/g, '\n');
const a = src.indexOf('  function scopeCss(css) {');
const b = src.indexOf('\n  }\n', a) + 5;
assert.ok(a > 0 && b > a, 'scopeCss found in lib/shiftlogui.js');
const scopeCss = new Function(src.slice(a, b) + '\nreturn scopeCss;')();
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// (1) The two stylesheets the view scoped before this change. The hashes were taken from the output of the base commit ab65e58 (before the rule
// existed): the scoped text is byte for byte the same.
test('the route sheet\'s and the route list\'s css scope byte for byte as before', () => {
  const RS = require('../lib/routesheet.js'), RL = require('../lib/routelist.js');
  assert.equal(sha(scopeCss(RS.css)), 'af3766b53d30f5b83655ea35d39c547e356e714693ff613d63d1d1ab2b0e0e0b');
  assert.equal(sha(scopeCss(RL.css)), 'ffb33b997c4ea377bb74e81f9eebd1b5be6052c8d7e0d9110a3be68ae8e63dee');
});

// (2) The new rule, worked on paper.
test('a selector that starts with [data-es-scope joins #printsheets without a space; the rest keep theirs', () => {
  const out = scopeCss('@page { size: letter }\n.tr-es { display: none }\n[data-es-scope="es"] .tr-es { display: inline }\n[data-es-scope="es"] .tr-en, .trpage h1 { display: none }\nbody { margin: 0 }');
  assert.ok(out.includes('#printsheets[data-es-scope="es"] .tr-es {'), out);
  assert.ok(out.includes('#printsheets[data-es-scope="es"] .tr-en, #printsheets .trpage h1 {'), out);   // a list: each selector on its own
  assert.ok(out.includes('#printsheets .tr-es {'));                                                   // a plain class keeps the space
  assert.ok(out.includes('#printsheets {'));                                                           // body is #printsheets
  assert.ok(!out.includes('#printsheets [data-es-scope'));                                             // never the descendant form
  assert.ok(out.startsWith('@page { size: letter }'));                                                 // an @-rule at the start is left alone
});

test('the training record\'s own css scopes its language rules onto #printsheets', () => {
  const out = scopeCss(require('../lib/trainsheet.js').css);
  assert.ok(out.includes('#printsheets[data-es-scope="es"] .tr-es { display: inline }'));
  assert.ok(out.includes('#printsheets[data-es-scope="es"] .tr-en { display: none }'));
  assert.ok(out.includes('#printsheets .trperson {'));
});
