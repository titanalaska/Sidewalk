// Pictures for training statements (lib/trainpics.js). Every `pic` a statement names must exist, every picture must be used,
// and a picture holds no words (it has to read the same in Spanish and English, and es-coverage never sees SVG text).
const test = require('node:test');
const assert = require('node:assert/strict');
const Bank = require('../lib/trainbank.js');
const Pics = require('../lib/trainpics.js');
const Map = require('../lib/mapview.js');

const used = [];
Bank.QUIZZES.forEach((q) => Object.keys(q.levels).forEach((lv) => q.levels[lv].forEach((s) => {
  if ('pic' in s) used.push({ where: q.id + '.' + lv + '.' + s.n, pic: s.pic });
})));

test('trainpics: every pic id on a statement is a picture that exists', () => {
  assert.ok(used.length > 0, 'the bank names at least one picture');
  used.forEach((u) => assert.ok(Object.prototype.hasOwnProperty.call(Pics, u.pic), u.where + ' names a missing picture: ' + u.pic));
});

test('trainpics: no picture sits unused', () => {
  const names = used.map((u) => u.pic);
  Object.keys(Pics).forEach((id) => assert.ok(names.includes(id), 'unused picture: ' + id));
});

test('trainpics: each picture is an svg with role="img" and no text in it', () => {
  Object.keys(Pics).forEach((id) => {
    const svg = Pics[id];
    assert.equal(typeof svg, 'string', id);
    assert.ok(svg.startsWith('<svg'), id + ' is not an svg');
    assert.ok(svg.endsWith('</svg>'), id + ' is not closed');
    assert.match(svg, /<svg[^>]*\brole="img"/, id + ' lacks role="img"');
    assert.ok(!/<text[\s>]/i.test(svg), id + ' has a <text> element');
    assert.ok(!/<(title|desc|tspan)[\s>]/i.test(svg), id + ' has a words element');
  });
});

test('trainpics: zone_hand is drawn in the map\'s own hand colour (orange, "Clear 4 ft back")', () => {
  const hand = Map.TYPES ? Map.TYPES.hand.color : null;
  assert.ok(hand, 'mapview.js exposes TYPES');
  assert.ok(Pics.zone_hand.includes('stroke="' + hand + '"'), 'edge colour');
  assert.ok(Pics.zone_hand.includes('fill="' + hand + '"'), 'fill colour');
});

test('trainpics: the statement that carries zone_hand is sc level 3 number 1', () => {
  assert.deepEqual(used, [{ where: 'sc.3.1', pic: 'zone_hand' }]);
});
