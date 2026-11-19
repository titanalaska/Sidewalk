// SnowBtNote.jobHint(site): the Job Name row's text (spec's Job Name row). Red from 11/18 (R2) until the body was written 11/28/26.
const test = require('node:test');
const assert = require('node:assert/strict');
const N = require('../lib/btnote.js');

test('jobHint: bt_job set -> pick: <bt_job>', () => {
  assert.equal(N.jobHint({ name: 'PAC', address: '100 Example St', bt_job: '26 - TEST - 100 Example St' }), 'pick: 26 - TEST - 100 Example St');
  assert.equal(N.jobHint({ name: 'PAC', bt_job: '  26 - TEST - 100 Example St ' }), 'pick: 26 - TEST - 100 Example St');
});
test('jobHint: bt_job blank, spaces only or missing -> pick the job for: <name>, <address>', () => {
  assert.equal(N.jobHint({ name: 'PAC', address: '100 Example St', bt_job: '' }), 'pick the job for: PAC, 100 Example St');
  assert.equal(N.jobHint({ name: 'PAC', address: ' 100 Example St ', bt_job: '   ' }), 'pick the job for: PAC, 100 Example St');
  assert.equal(N.jobHint({ name: 'PAC', address: '100 Example St' }), 'pick the job for: PAC, 100 Example St');
});
test('jobHint: no address (or a blank one) -> just the name', () => {
  assert.equal(N.jobHint({ name: 'PAC' }), 'pick the job for: PAC');
  assert.equal(N.jobHint({ name: 'PAC', address: '  ' }), 'pick the job for: PAC');
});
