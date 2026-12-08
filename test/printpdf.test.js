const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');

// PDF to the share sheet (Ben's iPhone, 12/8/26). An iPhone home-screen app ignores window.print(); the print bar's PDF button
// asks the server (printPdf) for the pages as one PDF, then Share PDF hands it to the phone's share sheet, where Print is.
// lib/shiftlogui.js is a browser script: run in a vm with just enough of a page; timers and the server are this test's.
const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'shiftlogui.js'), 'utf8');

function el(id) {
  return { id, type: '', className: '', textContent: '', innerHTML: '', disabled: false, children: [], attrs: {}, parent: null,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    appendChild(c) { c.parent = this; this.children.push(c); return c; },
    insertBefore(c, ref) { c.parent = this; const i = this.children.indexOf(ref); if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; },
    remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; } };
}
const B64 = Buffer.from('%PDF-1.4 fake').toString('base64');
function load({ share = true, standalone = false } = {}) {
  const timers = [], shared = [], toasts = [], calls = [];
  let now = 0, answer = null, shareErr = null;
  const body = el('body');
  body.classList = { add() {}, remove() {} };
  const find = (root, id) => { if (root.id === id) return root; for (const c of root.children) { const f = find(c, id); if (f) return f; } return null; };
  const document = { body, addEventListener() {}, getElementById: (id) => find(body, id), createElement: () => el('') };
  const navigator = { standalone };
  if (share) {
    navigator.canShare = (d) => !!(d.files && d.files.every((f) => f.type === 'application/pdf'));
    navigator.share = (d) => { shared.push(d); return shareErr ? Promise.reject(shareErr) : Promise.resolve(); };
  }
  const window = { navigator, addEventListener() {}, print() {}, matchMedia: () => ({ matches: false }) };
  const ctx = { window, document, File, atob, Uint8Array, Promise,
    setTimeout(fn, ms) { const t = { fn, at: now + ms, done: false }; timers.push(t); return t; },
    clearTimeout(t) { if (t) t.done = true; } };
  vm.createContext(ctx);
  vm.runInContext(src + ';this.UI = SnowShiftUI;', ctx);
  const view = el('printview'), bar = el('printbar'), now_ = el('printNow'), sheets = el('printsheets');
  sheets.innerHTML = '<div class="sheet">Sidewalk 2</div>';
  bar.appendChild(now_); view.appendChild(bar); view.appendChild(sheets); body.appendChild(view);
  let release;
  const app = { toast: (t) => toasts.push(t), signedOut() {},
    call(action, b) { calls.push({ action, b }); return new Promise((go) => { release = () => go(answer); }); } };
  return { UI: ctx.UI, view, bar, sheets, shared, toasts, calls, app,
    answer(a) { answer = a; release(); return new Promise((go) => setImmediate(go)); },
    shareFails(e) { shareErr = e; },
    advance(ms) { now += ms; timers.filter((t) => !t.done && t.at <= now).forEach((t) => { t.done = true; t.fn(); }); },
    btn: () => document.getElementById('printPdf'), line: () => document.getElementById('printnone') };
}

test('a phone that cannot share a PDF: no PDF button, the line keeps its Safari words', () => {
  const p = load({ share: false });
  assert.equal(p.UI.pdfButton(), false);
  p.UI.askPrint(); p.advance(3000);
  assert.equal(p.btn(), null);
  assert.match(p.line().textContent, /home-screen icon/);
});

test('an ignored print on a phone that can share: the PDF button joins the bar, before Print, and the line names it', () => {
  const p = load();
  p.UI.askPrint(); p.advance(3000);
  const b = p.btn();
  assert.ok(b);
  assert.equal(b.textContent, 'PDF');
  assert.ok(p.bar.children.indexOf(b) < p.bar.children.findIndex((c) => c.id === 'printNow'));
  assert.match(p.line().textContent, /Tap PDF, then Share PDF/);
  assert.equal(p.UI.pdfButton(), false, 'never a second button');
});

test('PDF asks the server with the pages as they show, then Share PDF opens the share sheet with the PDF', async () => {
  const p = load();
  p.UI.pdfReset('.sheet{color:#000}', 'Route sheets');
  p.UI.pdfButton();
  p.UI.pdfTap(p.app);
  assert.equal(p.btn().textContent, 'Making the PDF…');
  assert.equal(p.btn().disabled, true);
  assert.equal(p.calls.length, 1);
  assert.equal(p.calls[0].action, 'printPdf');
  assert.equal(p.calls[0].b.name, 'Route sheets');
  assert.match(p.calls[0].b.html, /<style>\.sheet\{color:#000\}/);
  assert.match(p.calls[0].b.html, /<body><div class="sheet">Sidewalk 2<\/div><\/body>/);
  p.UI.pdfTap(p.app);                       // a second tap while it is being made asks nothing more
  assert.equal(p.calls.length, 1);
  await p.answer({ ok: true, name: 'Route sheets.pdf', pdf: B64 });
  assert.equal(p.btn().textContent, 'Share PDF');
  assert.equal(p.btn().disabled, false);
  p.UI.pdfTap(p.app);
  assert.equal(p.shared.length, 1);
  const f = p.shared[0].files[0];
  assert.equal(f.name, 'Route sheets.pdf');
  assert.equal(f.type, 'application/pdf');
  assert.equal(Buffer.from(await f.arrayBuffer()).toString(), '%PDF-1.4 fake');
  assert.equal(p.calls.length, 1, 'sharing again needs no new PDF');
});

test('a server from before printPdf (forbidden): the button goes back to PDF and the toast says the server needs the update', async () => {
  const p = load();
  p.UI.pdfReset('', 'Route lists'); p.UI.pdfButton();
  p.UI.pdfTap(p.app);
  await p.answer({ ok: false, code: 'forbidden', reason: 'Only Matt can do that.' });
  assert.equal(p.btn().textContent, 'PDF');
  assert.deepEqual(p.toasts, ['PDF needs the server update first. Open Shovel Command in Safari and print from there.']);
});

test('no signal and a server refusal: each says so, and PDF can be tapped again', async () => {
  const p = load();
  p.UI.pdfReset('', 'Crew times'); p.UI.pdfButton();
  p.UI.pdfTap(p.app);
  await p.answer({ ok: false, code: 'network', reason: "Couldn't reach the server. Not saved, try again." });
  p.UI.pdfTap(p.app);
  await p.answer({ ok: false, code: 'invalid', reason: 'Too many sheets for one PDF.' });
  assert.deepEqual(p.toasts, ["Couldn't reach the server. Try again.", 'Too many sheets for one PDF.']);
  assert.equal(p.calls.length, 2);
  assert.equal(p.btn().textContent, 'PDF');
});

test('the pages change (English | Español) or the view closes while the PDF is made: the late PDF is dropped', async () => {
  const p = load();
  p.UI.pdfReset('', 'Route lists'); p.UI.pdfButton();
  p.UI.pdfTap(p.app);
  p.UI.pdfReset('', 'Route lists');         // what setPrintLang does
  await p.answer({ ok: true, name: 'Route lists.pdf', pdf: B64 });
  assert.equal(p.btn().textContent, 'PDF');
  p.UI.pdfTap(p.app);
  p.view.remove();                          // Back
  await p.answer({ ok: true, name: 'Route lists.pdf', pdf: B64 });
  assert.equal(p.shared.length, 0);
});

test('the share sheet closed without a pick (AbortError): no toast; any other failure: a toast', async () => {
  const p = load();
  p.UI.pdfReset('', 'Route sheets'); p.UI.pdfButton();
  p.UI.pdfTap(p.app);
  await p.answer({ ok: true, name: 'Route sheets.pdf', pdf: B64 });
  const abort = new Error('cancelled'); abort.name = 'AbortError';
  p.shareFails(abort);
  p.UI.pdfTap(p.app); await new Promise((go) => setImmediate(go));
  assert.deepEqual(p.toasts, []);
  p.shareFails(new Error('nope'));
  p.UI.pdfTap(p.app); await new Promise((go) => setImmediate(go));
  assert.deepEqual(p.toasts, ["The share sheet didn't open. Tap Share PDF again."]);
});
