const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');

// Slower polling from crew phones (Matt, 12/4/26, "Make both fixes"; rebuilt on shell 98, 12/5/26): headroom for 20+ crew
// phones at once, since every phone's Storm-tab poll counts against Apps Script's limit on calls running at once.
// Matt's and a dispatcher's phones (role admin) keep 20 s and the post every 3rd tick (~60 s). A crew or lead phone, or a
// phone whose role is not known yet, asks every 45 s and reads the post every 2nd tick (~90 s).
// lib/shiftlogui.js is a browser script: run in a vm with a document that only takes listeners.
const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'shiftlogui.js'), 'utf8');
function load() {
  const ctx = { document: { addEventListener() {} } };
  vm.createContext(ctx);
  vm.runInContext(src + ';this.UI = SnowShiftUI;', ctx);
  return ctx.UI;
}

test('admin (Matt, dispatcher): 20 s, post every 3rd tick', () => {
  assert.deepEqual({ ...load().pollTiming('admin') }, { interval: 20000, postEvery: 3 });
});

test('crew and lead: 45 s, post every 2nd tick', () => {
  const UI = load();
  for (const role of ['crew', 'lead']) assert.deepEqual({ ...UI.pollTiming(role) }, { interval: 45000, postEvery: 2 }, role);
});

test('no role yet is treated as crew, never the fast poll', () => {
  const UI = load();
  for (const role of [undefined, null, '', 'Admin']) assert.equal(UI.pollTiming(role).interval, 45000, String(role));
});
