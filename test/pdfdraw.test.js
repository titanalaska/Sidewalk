// iPhone print (12/16/26): the parts of lib/pdfdraw.js that need no browser. Which css rules the PDF's pages are drawn
// with, and that the paper the PDF is cut for is the paper app.css prints on.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const D = require('../lib/pdfdraw');

test('keepSelector keeps what is written for the print area, and only that', () => {
  assert.equal(D.keepSelector('#printsheets .x'), '#printsheets .x');
  // the print-only prefix comes off: inside the PDF's frame nothing is body.printing
  assert.equal(D.keepSelector('body.printing #printsheets'), '#printsheets');
  assert.equal(D.keepSelector('body.printing #printbar'), null);
  assert.equal(D.keepSelector('body>*:not(#printsheets)'), null);
  // a look-alike id is not the print area
  assert.equal(D.keepSelector('#printsheetsX'), null);
  assert.equal(D.keepSelector('#printsheets-x td'), null);
  // a list keeps its print-area parts
  assert.equal(D.keepSelector('#printsheets td, .other'), '#printsheets td');
  assert.equal(D.keepSelector('#printsheets th,#printsheets[data-es-scope="es"] .tr-es'), '#printsheets th, #printsheets[data-es-scope="es"] .tr-es');
});

// A stand-in for a CSSStyleSheet: the shape the browser gives (type 1 = a style rule, 4 = a media block).
const rule = (sel, text) => ({ type: 1, selectorText: sel, style: { cssText: text } });
const media = (m, rules) => ({ type: 4, media: { mediaText: m }, cssRules: rules });

test('printCss: the paper first, then the view\'s own rules (print blocks opened, screen blocks left out), then the box last', () => {
  const sheet = { cssRules: [
    rule('#printsheets .sheet', 'page-break-after: always;'),
    rule('body.printing #printbar', 'display: none;'),
    media('print', [rule('body.printing #printsheets .only', 'color: red;'), rule('#printbar', 'display: none;')]),
    media('screen', [rule('#printsheets .wide', 'width: 2000px;')]),
    media('not print', [rule('#printsheets .never', 'color: blue;')]),
    { type: 6, cssText: '@page { margin: 0.5in; }' },
  ] };
  const out = D.printCss(sheet);
  const lines = out.split('\n');
  // worked on paper: PAPER_CSS's lines, then the two kept rules in their order, then the box rule
  assert.equal(out.indexOf(D.PAPER_CSS), 0);
  const tail = lines.slice(-3);
  assert.deepEqual(tail, [
    '#printsheets .sheet { page-break-after: always; }',
    '#printsheets .only { color: red; }',
    '#printsheets { display: flow-root; width: 720px; max-width: none; margin: 0; padding: 0; box-shadow: none; }',
  ]);
  assert.ok(!/printbar|\.wide|\.never|@page/.test(out), out);
});

test('printCss with no sheet: the paper and the box only', () => {
  assert.equal(D.printCss(null), D.PAPER_CSS + '\n' + '#printsheets { display: flow-root; width: 720px; max-width: none; margin: 0; padding: 0; box-shadow: none; }');
});

test('the PDF\'s paper is the paper app.css prints: white, black, 11pt Arial, and no page labels', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'app.css'), 'utf8');
  const flat = (s) => s.replace(/\s+/g, '');
  // app.css's top-level #printsheets rule carries the three paper facts the printed page inherits
  const top = /(?:^|\})\s*#printsheets\{([^}]*)\}/.exec(css);
  assert.ok(top, 'app.css still has its #printsheets rule');
  const facts = ['background:#fff', 'color:#000', 'font:11pt/1.35Arial,Helvetica,sans-serif'];
  facts.forEach((f) => assert.ok(flat(top[1]).includes(f), 'app.css #printsheets holds ' + f));
  // and its print block hides each page's label
  assert.ok(flat(css).includes('body.printing#printsheets.printname{display:none}'), 'app.css hides .printname in print');
  // PAPER_CSS says the same; a change to app.css's paper fails here, not quietly on the phone
  const paper = flat(D.PAPER_CSS);
  facts.forEach((f) => assert.ok(paper.includes(f), 'PAPER_CSS holds ' + f));
  assert.ok(paper.includes('#printsheets.printname{display:none'), 'PAPER_CSS hides .printname');
});
