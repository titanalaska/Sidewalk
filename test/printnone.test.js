const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');

// A print that never opens (Ben's dispatchers, 12/8/26: "Print button is there, but it does nothing when he clicks on it").
// Every Print ends in window.print(). Where that is ignored (the browser built into Outlook, Teams, Gmail and the like),
// the print bar must say so 2.5 s later; where a real print screen starts (beforeprint), it never does.
// lib/shiftlogui.js is a browser script: run in a vm with just enough of a page, and timers this test moves by hand.
const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'shiftlogui.js'), 'utf8');

function el(id) {
  const e = { id, className: '', textContent: '', children: [], attrs: {}, parent: null,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    appendChild(c) { c.parent = this; this.children.push(c); return c; },
    remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; } };
  return e;
}
function load({ print }) {
  const listeners = {}, timers = [];
  let now = 0;
  const body = el('body');
  body.classList = { add() {}, remove() {} };
  const find = (root, id) => { if (root.id === id) return root; for (const c of root.children) { const f = find(c, id); if (f) return f; } return null; };
  const document = { body, addEventListener() {}, getElementById: (id) => find(body, id), createElement: () => el('') };
  const window = {
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    print() { print(window); },
    fire(type) { (listeners[type] || []).forEach((fn) => fn({ type })); },
  };
  const ctx = {
    window, document,
    setTimeout(fn, ms) { const t = { fn, at: now + ms, done: false }; timers.push(t); return t; },
    clearTimeout(t) { if (t) t.done = true; },
  };
  vm.createContext(ctx);
  vm.runInContext(src + ';this.UI = SnowShiftUI;', ctx);
  const bar = el('printbar');
  const view = el('printview');
  view.appendChild(bar);
  body.appendChild(view);
  return {
    UI: ctx.UI, window, bar, view,
    advance(ms) { now += ms; timers.filter((t) => !t.done && t.at <= now).forEach((t) => { t.done = true; t.fn(); }); },
    line: () => document.getElementById('printnone'),
  };
}

test('a browser that ignores print: the bar says so after 2.5 s, not before', () => {
  const p = load({ print() {} });
  p.UI.askPrint();
  p.advance(2400);
  assert.equal(p.line(), null);
  p.advance(200);
  const line = p.line();
  assert.ok(line, 'the line is shown');
  assert.equal(line.attrs.role, 'alert');
  assert.match(line.textContent, /didn't open printing/);
  assert.match(line.textContent, /Chrome or Safari/);
  assert.equal(p.bar.children.filter((c) => c.id === 'printnone').length, 1);
});

test('a real print screen (beforeprint as print starts): no line', () => {
  const p = load({ print(w) { w.fire('beforeprint'); w.fire('afterprint'); } });
  p.UI.askPrint();
  p.advance(5000);
  assert.equal(p.line(), null);
});

test('a print screen that starts a moment later (beforeprint after print returns): no line', () => {
  const p = load({ print() {} });
  p.UI.askPrint();
  p.advance(800);
  p.window.fire('beforeprint');
  p.advance(5000);
  assert.equal(p.line(), null);
});

test('print() that throws: the line at once', () => {
  const p = load({ print() { throw new Error('not allowed'); } });
  p.UI.askPrint();
  assert.ok(p.line());
});

test('Back before the 2.5 s: no line is left behind, and a second tap shows one line only', () => {
  const p = load({ print() {} });
  p.UI.askPrint();
  p.advance(1000);
  p.UI.noPrintClear();          // what closePrint and closeMapPrint do
  p.advance(5000);
  assert.equal(p.line(), null);
  p.UI.askPrint();
  p.advance(3000);
  p.UI.askPrint();              // tapped Print again: the old line goes, the new wait starts
  assert.equal(p.line(), null);
  p.advance(3000);
  assert.equal(p.bar.children.filter((c) => c.id === 'printnone').length, 1);
});

test('the print view closed before the 2.5 s (no print bar): nothing is drawn', () => {
  const p = load({ print() {} });
  p.UI.askPrint();
  p.view.remove();
  p.advance(3000);
  assert.equal(p.line(), null);
});

test('a print after a good one still checks: an ignored print is caught the second time', () => {
  let real = true;
  const p = load({ print(w) { if (real) w.fire('beforeprint'); } });
  p.UI.askPrint();
  p.advance(3000);
  assert.equal(p.line(), null);
  real = false;
  p.UI.askPrint();
  p.advance(3000);
  assert.ok(p.line());
});
