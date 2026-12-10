(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SnowBtCarry = factory();
})(this, function () {
  'use strict';

  // The carry route (crew hours Task 10, rulings R41-R45): the Hours page opens BuilderTrend, the reader running in that BT tab posts
  // its result back with postMessage, and this page sends ONE saveBtHours. Pure but for send(): accept() judges one message event.
  //   message = { kind: 'bthours', text, check }, from the BT origin, from the window the Read BT click opened, text 1..60,000
  //   characters, check = 8 lowercase hex digits (the reader's own check of its text). Anything else is ignored.

  var BT_ORIGIN = 'https://buildertrend.net';
  var REPORTS_URL = BT_ORIGIN + '/app/TimeClock/Reports';
  var MAX_TEXT = 60000;
  var CHECK = /^[0-9a-f]{8}$/;
  // Built from pieces so the Spanish coverage scan does not read a media query as a sentence a screen shows.
  var FINE_POINTER = ['(pointer:', 'fine)'].join(' ');
  var BATCH = 'BT';

  // 'BT-' + check names the save, so the same read sent twice (a second click, a reload) is the server's "already".
  var mine = {};   // check -> the first send's promise, kept while it is out and after it landed; forgotten when it failed

  function accept(event, opened) {
    if (!event || !opened) return null;
    if (event.origin !== BT_ORIGIN) return null;
    if (event.source !== opened) return null;
    var d = event.data;
    if (!d || typeof d !== 'object' || d.kind !== 'bthours') return null;
    if (typeof d.text !== 'string' || !d.text.length || d.text.length > MAX_TEXT) return null;
    if (typeof d.check !== 'string' || !CHECK.test(d.check)) return null;
    return { text: d.text, check: d.check };
  }

  // One saveBtHours per check. A second message with the same check, while the first is out or after it landed, sends nothing (null).
  function send(text, check, api) {
    if (mine[check]) return null;
    var A = api || (typeof window !== 'undefined' ? window.SnowApi : null);
    var p = Promise.resolve(A.call('saveBtHours', { batch: BATCH + '-' + check, text: text, check: check }));
    mine[check] = p;
    p.then(function (r) { if (!r || !r.ok) delete mine[check]; }, function () { delete mine[check]; });
    return p;
  }

  function forget() { mine = {}; }

  // Read BT is for a laptop or desktop: a mouse, not a finger (the opened BT tab needs the real keyboard and mouse).
  function hasFinePointer(win) { return !!(win && win.matchMedia && win.matchMedia(FINE_POINTER).matches); }

  return { accept: accept, send: send, forget: forget, hasFinePointer: hasFinePointer, REPORTS_URL: REPORTS_URL, BT_ORIGIN: BT_ORIGIN, MAX_TEXT: MAX_TEXT };
});
