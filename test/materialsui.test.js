// The Storm tab's Materials box (season material counter, 12/17/26): the words and numbers SnowMaterialsUI.html draws from the
// server's getMaterials reply. Made-up sites only. Worked on paper.
//
// The fixture (the server's reply shape, sites already by customer A-Z with blank last, then name):
//   total 412 bags, 96 buckets  ->  412 x 50 = 20,600 lb;  96 x 75 = 7,200 lb
//   ANTHC:  Annex North 60 bags + 12 buckets | Annex South 120 bags, no buckets   -> bar 180 bags . 12 buckets
//   Harbor: Pier Lot  buckets only 84 (one site)                                   -> bar 84 buckets
//   (blank customer): Old Lot, archived, 1 bag + 1 bucket                          -> "No customer", 1 bag . 1 bucket
const test = require('node:test');
const assert = require('node:assert');
const UI = require('../lib/materialsui.js');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const reply = (o) => Object.assign({
  ok: true, season: '2026-27', counted_at: '2026-12-17T19:42:00', total: { bags: 412, buckets: 96 },
  sites: [
    { id: 'S1', name: 'Annex North', customer: 'ANTHC', archived: false, bags: 60, buckets: 12 },
    { id: 'S2', name: 'Annex South', customer: 'ANTHC', archived: false, bags: 120, buckets: null },
    { id: 'S3', name: 'Pier Lot', customer: 'Harbor', archived: false, bags: null, buckets: 84 },
    { id: 'S4', name: 'Old Lot', customer: '', archived: true, bags: 1, buckets: 1 },
  ],
}, o || {});
// The text of every element a phone would show, as plain lines.
const text = (h) => h.replace(/<br>/g, '\n').replace(/<\/(p|div|li|h3|section)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').split('\n').map((s) => s.trim()).filter(Boolean);

test('materials box: the header, the total lines with pounds, a bar per customer, a row per site', () => {
  const lines = text(UI.html(reply(), esc));
  assert.deepStrictEqual(lines, [
    'Materials, season 2026-27', '(counted 7:42 PM)',
    'Ice melt 412 bags (20,600 lb)', 'Sand 96 buckets (7,200 lb)',
    'ANTHC · 180 bags · 12 buckets', 'Annex North 60 bags · 12 buckets', 'Annex South 120 bags',
    'Harbor · 84 buckets', 'Pier Lot 84 buckets',
    'No customer · 1 bag · 1 bucket', 'Old Lot (archived) 1 bag · 1 bucket',
  ]);
});

test('materials box: 2.75 bags is 2.75 bags (138 lb): 2.75 x 50 = 137.5 rounds to 138', () => {
  const h = UI.html(reply({ total: { bags: 2.75, buckets: 0 }, sites: [{ id: 'S1', name: 'A', customer: 'X', archived: false, bags: 2.75, buckets: null }] }), esc);
  assert.ok(text(h).includes('Ice melt 2.75 bags (138 lb)'), text(h).join('|'));
  assert.ok(text(h).includes('X · 2.75 bags'));
  assert.ok(!/Sand/.test(h), 'no sand anywhere: a zero total is not a line');
});

test('materials box: a site with only buckets shows only buckets (a null part is left out, never 0)', () => {
  const lines = text(UI.html(reply({ total: { bags: 0, buckets: 84 }, sites: [{ id: 'S3', name: 'Pier Lot', customer: 'Harbor', archived: false, bags: null, buckets: 84 }] }), esc));
  assert.ok(lines.includes('Pier Lot 84 buckets'));
  assert.ok(!lines.some((l) => /bag/.test(l)));
});

test('materials box: an empty season says so', () => {
  const lines = text(UI.html(reply({ total: { bags: 0, buckets: 0 }, sites: [] }), esc));
  assert.deepStrictEqual(lines.slice(-1), ['No ice melt or sand on any Site card this season.']);
  assert.ok(!lines.some((l) => /^Ice melt|^Sand/.test(l)));
});

test('materials box: thousands commas in pounds, whole pound', () => {
  const lines = text(UI.html(reply({ total: { bags: 25000, buckets: 14 }, sites: [] }), esc));
  assert.ok(lines.includes('Ice melt 25000 bags (1,250,000 lb)'), lines.join('|'));
  assert.ok(lines.includes('Sand 14 buckets (1,050 lb)'));
});

test('materials box: site and customer names are escaped, and marked data-no-es', () => {
  const h = UI.html(reply({ sites: [{ id: 'S1', name: '<b>Evil</b> & Co', customer: '<i>Cust</i>', archived: false, bags: 1, buckets: null }] }), esc);
  assert.ok(h.includes('&lt;b&gt;Evil&lt;/b&gt; &amp; Co'));
  assert.ok(h.includes('&lt;i&gt;Cust&lt;/i&gt;'));
  assert.ok(!h.includes('<b>Evil'));
  assert.ok(/<span class="mat-name" data-no-es>/.test(h));
  assert.ok(/<b data-no-es>/.test(h));
});

test('materials box: the archived mark is on the archived site only', () => {
  const h = UI.html(reply(), esc);
  assert.strictEqual((h.match(/\(archived\)/g) || []).length, 1);
});

test('load: a reply that makes html() throw takes the failure path and never leaves the box on Counting', async () => {
  // A season whose text conversion throws makes html() throw (an odd reply from the server).
  const bad = reply({ season: { toString() { throw new Error('odd'); } } });
  assert.throws(() => UI.html(bad, (s) => String(s)), /odd/);
  const seen = [];
  let busy = true;
  const ctx = { esc: (s) => String(s), read: async () => bad, signedOut() { throw new Error('no'); } };
  await UI.load(ctx, (ok, box, r) => { seen.push([ok, box, r]); busy = false; });
  assert.equal(seen.length, 1);
  assert.equal(seen[0][0], false);
  assert.equal(seen[0][1], UI.failedHtml());
  assert.equal(seen[0][2], null);
  assert.equal(busy, false);
});
