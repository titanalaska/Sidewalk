// Crew training, Print (Task 11, 12/9/26): the trainers' Print button opens the shared print view (the one the route lists use) with the
// picked day's record, or the whole season for Everyone, in English or Spanish. The real page over file://, the fake backend of
// test/training-fake.js, made-up people only.
//
// The fixture, worked on paper (the phone's clock is 12/12/2026 10:00 Anchorage; 12/12/2026 is a Saturday):
//   the roster: C01 Abel Stone, C02 Bea Marsh, C03 Lena Cole (a lead), C04 Dana Park (the dispatcher card, STAFF), C23 Mira Holt (Matt's
//   own card, STAFF), C30 Cass Reed (waiting, never listed). The bank (re-cut 12/10/26): btposts L1 has 7 statements (answers 1:Y 2:N 3:N
//   4:Y 5:Y 6:N 7:Y), sc L1 has 6.
//   Abel: btposts L1, all 7 on 12/12, saying the OPPOSITE on 2 and 3 -> 5 right of 7, missed 2, 3 (finished, try 1).
//   Bea:  sc L1, statements 1-3 right on 12/12 -> "3 of 6 answered (not finished)".
//   Dana (C04) and Mira (C23): btposts L1 all 7 right on 12/12 (STAFF: neither name may be printed, as a person or anywhere).
//   Lena: nothing on 12/12; on 12/11 sc L1 statements 1-2 (her only rows, so 12/11 is a day with one person, and Today has Abel + Bea).
//   So the day sheet for Today: Abel, Bea (A-Z); topics: Posting to BT L1, Shovel Command L1; the key has those two topics.
//   The season sheet (Everyone): the three listed people A-Z, Abel, Bea, Lena.
const { test, expect } = require('./no-real-weather.js');
const { toScreen } = require('./crewtab.js');
const path = require('path');
const url = require('url');
const fs = require('fs');
const bank = require('../lib/trainbank.js');
const { world, snowFake } = require('./training-fake.js');
const { pdfPages } = require('./pdf-text.js');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const { isSnow } = require('./snow-url.js');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');
const CLOCK = '2026-12-12T10:00:00-09:00';
const SHOTS = process.env.TRAIN_SHOTS || '';   // a folder: the look screenshots and the 20-person PDF are saved only when it is set

test.use({ timezoneId: 'America/Anchorage' });

const quizOf = (id) => bank.QUIZZES.find((q) => q.id === id);
let seq = 0;
function row(crew, quiz, level, s, said, day, tryN = 1) {
  seq++;
  return { id: 'TR-P' + seq, seq, kind: 'answer', crew_id: crew, quiz, level, num: s.n, said, try: tryN, at: day + 'T09:00:00-09:00' };
}
function fixtureRows() {
  seq = 0;
  const rows = [];
  quizOf('btposts').levels[1].forEach((s) => rows.push(row('C01', 'btposts', 1, s, s.n === 2 || s.n === 3 ? !s.yes : s.yes, '2026-12-12')));
  quizOf('sc').levels[1].filter((s) => s.n <= 3).forEach((s) => rows.push(row('C02', 'sc', 1, s, s.yes, '2026-12-12')));
  [['C04'], ['C23']].forEach(([id]) => quizOf('btposts').levels[1].forEach((s) => rows.push(row(id, 'btposts', 1, s, s.yes, '2026-12-12'))));
  quizOf('sc').levels[1].filter((s) => s.n <= 2).forEach((s) => rows.push(row('C03', 'sc', 1, s, s.yes, '2026-12-11')));
  return rows;
}
const flat = (s) => s.replace(/\s+/g, ' ').trim();

async function open(page, w, token, o = {}) {
  await page.setViewportSize({ width: o.width || 375, height: o.height || 800 });
  await page.clock.install({ time: new Date(CLOCK) });
  const fake = snowFake(w);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  await page.route(isSnow, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    const out = await fake(body);
    if (out === 'abort') return route.abort('failed');
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(out) });
  });
  await page.route(isInv, (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ profiles: [] }) }));
  await page.addInitScript(([t, es]) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('titan-snow-token', t);
      if (es) localStorage.setItem('snow-lang', 'es');
      sessionStorage.setItem('seeded', '1');
    }
  }, [token, !!o.es]);
  await page.goto(PAGE);
  await page.locator('#tabs button').first().waitFor();
  if (await page.locator('#tabs [data-tab="crew"]').count()) { await page.click('#tabs [data-tab="crew"]'); await page.click('#crewsw [data-tab="training"]'); }
  else await toScreen(page, 'training');
  await page.locator('.ta-person').first().waitFor();
  return errors;
}
const sheets = (page) => page.locator('#printsheets');
const text = async (page) => flat(await sheets(page).innerText());
const names = (page) => page.locator('#printsheets .trperson h3').allInnerTexts().then((a) => a.map(flat));
const toEs = async (page) => { await page.click('#printbar [data-printlang="es"]'); await expect(page.locator('#printsheets')).toHaveAttribute('data-es-scope', 'es'); };
const BTP = quizOf('btposts').levels[1], SC = quizOf('sc').levels[1];

test('Print on Today opens the shared print view with the day: prepared by Matt Walsh, the date, people A-Z, the key', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  const errors = await open(page, w, 'tok-matt');
  await page.click('#ta_print');
  await expect(page.locator('#printview')).toHaveAttribute('aria-label', 'Print training');
  await expect(page.locator('#printsheets h1')).toHaveText('Crew training');
  const t = await text(page);
  expect(t).toContain('Prepared by Matt Walsh');
  expect(t).toContain('Saturday, December 12, 2026');
  expect(await names(page)).toEqual(['Abel Stone', 'Bea Marsh']);          // A-Z, the two listed people with a line today, nobody else
  const abel = flat(await page.locator('#printsheets .trperson').nth(0).innerText());
  expect(abel).toBe('Abel Stone Posting to BT L1: 5 of 7 · missed 2, 3');   // 7 answers, the opposite on 2 and 3
  const bea = flat(await page.locator('#printsheets .trperson').nth(1).innerText());
  expect(bea).toBe('Bea Marsh Shovel Command L1: 3 of 6 answered (not finished)');
  // the key: one block per topic (Posting to BT L1, Shovel Command L1), every statement numbered, with its Yes or No
  await expect(page.locator('#printsheets .trkey')).toHaveCount(2);
  await expect(page.locator('#printsheets h2', { hasText: 'Key' })).toHaveCount(1);
  // the key follows the bank's order (sc comes before btposts): block 0 = Shovel Command L1 (answers Y Y), block 1 = Posting to BT L1 (Y N)
  const key0 = flat(await page.locator('#printsheets .trkey').nth(0).innerText());
  expect(key0).toContain('Shovel Command L1');
  expect(key0).toContain('1. ' + SC[0].en + ' — Yes');
  expect(key0).toContain('2. ' + SC[1].en + ' — Yes');
  const key1 = flat(await page.locator('#printsheets .trkey').nth(1).innerText());
  expect(key1).toContain('Posting to BT L1');
  expect(key1).toContain('1. ' + BTP[0].en + ' — Yes');
  expect(key1).toContain('2. ' + BTP[1].en + ' — No');
  expect(await page.locator('#printbar .muted').innerText()).toBe('1 page');
  expect(errors).toEqual([]);
});

test('Español shows the Spanish statements and hides the English ones, English the reverse; the labels and the date turn Spanish', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  await page.click('#ta_print');
  const en0 = page.locator('#printsheets .trkey p .tr-en').first(), es0 = page.locator('#printsheets .trkey p .tr-es').first();
  // an English phone opens English (R12: the scope attribute sits on #printsheets and the rule that shows it must match THAT element)
  await expect(page.locator('#printsheets')).toHaveAttribute('data-es-scope', 'en');
  await expect(en0).toBeVisible(); await expect(es0).toBeHidden();
  await expect(en0).toHaveText(SC[0].en); await expect(es0).toHaveText(SC[0].es);   // the first key block is sc
  await toEs(page);
  await expect(es0).toBeVisible(); await expect(en0).toBeHidden();
  expect(await page.locator('#printsheets .trkey p .tr-es:visible').count()).toBe(BTP.length + SC.length);   // 7 + 6, and no English beside them
  expect(await page.locator('#printsheets .trkey p .tr-en:visible').count()).toBe(0);
  const t = await text(page);
  expect(t).toContain('Preparado por Matt Walsh');
  expect(t).toContain('Capacitación de la cuadrilla');
  expect(t).toContain('sábado, 12 de diciembre de 2026');     // R15: the written date in its own text node
  // R39: the quiz names turn Spanish too (the bank's own es): 'Publicar en BT', and the English name is nowhere in the visible text.
  expect(t).toContain('Abel Stone ' + quizOf('btposts').es + ' N1: 5 de 7 · incorrectas: 2, 3');
  expect(t).toContain('Bea Marsh ' + quizOf('sc').es + ' N1: 3 de 6');
  expect(t).not.toContain(quizOf('btposts').en);
  expect(t).toContain('3 de 6 respondidas (sin terminar)');
  expect(t).toContain('Respuestas');                          // the Key heading
  expect(t).toContain(BTP[0].es);
  expect(t).not.toContain(BTP[0].en);
  await page.click('#printbar [data-printlang="en"]');
  await expect(en0).toBeVisible(); await expect(es0).toBeHidden();
  expect(await text(page)).toContain('Prepared by Matt Walsh');
});

test('a Spanish phone opens the print in Spanish with Spanish bar words', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt', { es: true });
  await page.click('#ta_print');
  await expect(page.locator('#printsheets')).toHaveAttribute('data-es-scope', 'es');
  await expect(page.locator('#printsheets .trkey p .tr-es').first()).toBeVisible();
  await expect(page.locator('#printsheets .trkey p .tr-en').first()).toBeHidden();
  expect(await page.locator('#printbar .muted').innerText()).toBe('1 página');
  await expect(page.locator('#printview')).toHaveAttribute('aria-label', 'Imprimir capacitación');
});

test('the picked day decides the page: a day from the box prints that day, Everyone prints the season, never the wrong one', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  await page.selectOption('#ta_day', '2026-12-11');
  await page.click('#ta_print');
  expect(await text(page)).toContain('Friday, December 11, 2026');
  expect(await names(page)).toEqual(['Lena Cole']);
  await expect(page.locator('#printsheets .trkey')).toHaveCount(1);            // sc L1 only
  await page.click('#printBack');
  await expect(page.locator('#printview')).toHaveCount(0);
  await page.click('[data-tad="all"]');
  await page.click('#ta_print');
  await expect(page.locator('#printsheets h1')).toHaveText('Crew training: the whole season');
  expect(await names(page)).toEqual(['Abel Stone', 'Bea Marsh', 'Lena Cole']);   // everyone listed, A-Z
  expect(await text(page)).not.toContain('Saturday, December 12, 2026');
  expect(await text(page)).toContain('Prepared by Matt Walsh');
  await toEs(page);
  expect(await text(page)).toContain('Capacitación de la cuadrilla: toda la temporada');
});

test('a day with nothing says "No training on this day." and prints no page', async ({ page }) => {
  const rows = fixtureRows().filter((r) => r.at.startsWith('2026-12-11'));   // only Lena's, 12/11: Today (12/12) has nobody
  const w = world({ rows });
  await open(page, w, 'tok-matt');
  await page.click('#ta_print');
  await expect(page.locator('#printsheets')).toHaveText('No training on this day.');
  expect(await page.locator('#printbar .muted').innerText()).toBe('0 pages');
  await expect(page.locator('#printsheets .trperson')).toHaveCount(0);
  await toEs(page);
  await expect(page.locator('#printsheets')).toHaveText('No hubo capacitación este día.');
});

test('the printed text holds no staff name: not the dispatcher card, not Matt\'s own card, on the day or the season, in either language', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  for (const staff of ['Dana Park', 'Mira Holt']) expect(w.rows.some((r) => r.crew_id === (staff === 'Dana Park' ? 'C04' : 'C23'))).toBe(true);   // they DID answer
  const bad = (t) => { expect(t).not.toContain('Dana'); expect(t).not.toContain('Park'); expect(t).not.toContain('Mira'); expect(t).not.toContain('Holt'); expect(t).not.toContain('Cass'); };
  await page.click('#ta_print');
  bad(await text(page));
  await toEs(page); bad(await text(page));
  await page.click('#printBack');
  await page.click('[data-tad="all"]');
  await page.click('#ta_print');
  bad(await text(page));
  await toEs(page); bad(await text(page));
});

test('Back closes the print view and the phone\'s own Back does too, both land on the Training screen', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  await page.click('#ta_print');
  await expect(page.locator('#printview')).toHaveCount(1);
  await page.goBack();
  await expect(page.locator('#printview')).toHaveCount(0);
  await expect(page.locator('.tr-head h2')).toHaveText('Training');
  await page.click('#ta_print');
  await expect(page.locator('#printview')).toHaveCount(1);
  await page.click('#printBack');
  await expect(page.locator('#printview')).toHaveCount(0);
  await expect(page.locator('body')).not.toHaveClass(/printing/);
  // So far the view has opened twice and printed once each time by itself (an English print never waits); Back and the phone's Back print nothing.
  expect(await page.evaluate(() => window.__printed)).toBe(2);
  await page.click('#ta_print');                       // the button works again: opening prints exactly once more, and the app's own Print button once more
  await expect.poll(() => page.evaluate(() => window.__printed)).toBe(3);
  await page.click('#printNow');
  expect(await page.evaluate(() => window.__printed)).toBe(4);
});

test('R39: a check-off and a quiz are named in Spanish in the Spanish print, English in the English one', async ({ page }) => {
  // Abel has a check-off Trailer (Tráiler) by the trainer on 12/12 plus the Posting to BT line; both names carry both languages.
  const rows = fixtureRows().concat([{ id: 'TR-C1', seq: 900, kind: 'check', crew_id: 'C01', item: 'trailer', on: true, at: '2026-12-12T09:40:00-09:00', by_name: 'Dana Park' }]);
  const w = world({ rows });
  await open(page, w, 'tok-matt');
  await page.click('#ta_print');
  let t = await text(page);
  expect(t).toContain('\u2713 Trailer \u00b7 Dana Park');
  expect(t).toContain('Posting to BT L1: 5 of 7');
  expect(t).not.toContain('Publicar en BT');
  await toEs(page);
  t = await text(page);
  expect(t).toContain('\u2713 Tr\u00e1iler \u00b7 Dana Park');         // the check-off in Spanish, the trainer's name as typed
  expect(t).toContain('Publicar en BT N1: 5 de 7');
  expect(t).not.toContain('Posting to BT');
  expect(t).not.toContain('\u2713 Trailer');
  expect(t).toMatch(/Temas:? .*Tr\u00e1iler.*Publicar en BT N1/);
});

test('a person\'s detail separates the try number from the score: "try 1: 5 of 7", in Spanish "intento 1: 5 de 7"', async ({ page }) => {
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  await page.click('[data-taopen="C01"]');
  const first = page.locator('[data-talv="btposts-1"] .ta-try').first();
  expect(flat(await first.innerText())).toBe('try 1: 5 of 7');
  const p2 = await (await page.context().browser().newContext({ timezoneId: 'America/Anchorage' })).newPage();
  await open(p2, w, 'tok-matt', { es: true });
  await p2.click('[data-taopen="C01"]');
  expect(flat(await p2.locator('[data-talv="btposts-1"] .ta-try').first().innerText())).toBe('intento 1: 5 de 7');
});

// ---- a 20-person day through the real print view to a PDF ----
// The names are made up. Each person has Posting to BT L1 (7 answers, one missed, rotating through the 7 so neighbours differ); the first ten also
// have Shovel Command L1 (3 of 6 answered, not finished), so ten blocks have two lines and ten have one.
const FIRST = ['Orla', 'Pell', 'Quint', 'Rue', 'Sable', 'Tamsin', 'Ulla', 'Vesper', 'Wren', 'Xanthe'], LAST = ['Ashby', 'Brook'];
function bigWorld() {
  const w = world({ rows: [] });
  seq = 0;
  const crew = [];
  for (let i = 0; i < 20; i++) {
    const id = 'C1' + String(i).padStart(2, '0');
    crew.push({ id, name: FIRST[i % 10] + ' ' + LAST[Math.floor(i / 10)], rev: 1, phone: '', is_lead: false, photo_thumb: null });
    BTP.forEach((s) => w.rows.push(row(id, 'btposts', 1, s, s.n === 1 + (i % 7) ? !s.yes : s.yes, '2026-12-12')));
    if (i < 10) SC.filter((s) => s.n <= 3).forEach((s) => w.rows.push(row(id, 'sc', 1, s, s.yes, '2026-12-12')));
  }
  w.seq = seq;
  w.crew = w.crew.concat(crew);    // Dana and Mira stay on the roster as staff, with no answers here
  return w;
}
// On paper (Letter portrait, half-inch margins, 96 CSS px = 1 in on paper, 1 pt = 4/3 px):
//   the page body is 11 in - 1 in = 10 in = 960 px = 720 pt tall; the PDF's page is 612 x 792 pt, the text box runs from y = 36 pt to 756 pt.
//   The header (h1 18pt, the date, "Prepared by", Topics, Trainers) is about 140 pt. A person's block: border + 6 pt padding + the name
//   (12pt, ~16 pt line + 3) + one line (~15 pt) + the 6 pt padding + the 8 pt margin = ~55 pt with one line, ~70 pt with two.
//   20 people: 10 x 55 + 10 x 70 = 1250 pt. The key: two topic blocks (h3 + 7 and 6 lines of ~15 pt, a statement may wrap to two) =
//   ~ 18 + 7 x 18 + 18 + 6 x 18 + heading 30 = ~300 pt. Total ~ 140 + 1250 + 300 = 1690 pt over 720 pt per page = 2.35 -> THREE pages
//   (a block never splits, so a page carries a little less than 720 pt: still three, 4 would need more than 2880 pt).
test('a 20-person day prints through the real view: three Letter pages, and no person\'s block is split across two', async ({ page }) => {
  const w = bigWorld();
  await open(page, w, 'tok-matt', { width: 800, height: 1000 });
  await page.click('#ta_print');
  expect((await names(page)).length).toBe(20);
  // the person block must carry break-inside: avoid in the css the page prints with
  const css = await page.evaluate(() => document.getElementById('printstyle').textContent);
  expect(css).toMatch(/#printsheets \.trperson \{[^}]*break-inside: avoid/);
  const pdf = await page.pdf({ preferCSSPageSize: true });
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); fs.writeFileSync(path.join(SHOTS, 'day-20-people.pdf'), pdf); }
  const pages = pdfPages(pdf);
  expect(pages.length).toBe(3);
  for (const p of pages) { expect(p.width).toBe(612); expect(p.height).toBe(792); }
  // Where each person's block starts (the name) and ends (its last line), by page and y (points from the TOP of the page). Each block's
  // quiz lines (2 for the first ten people made, 1 for the rest) must ALL be on the name's page, under the name, before the next name.
  const people = (await names(page));
  const twoLines = new Set(Array.from({ length: 10 }, (_, i) => FIRST[i] + ' ' + LAST[0]));
  const found = people.map((n) => {
    const pi = pages.findIndex((p) => p.lines.some((l) => l.text === n));
    expect(pi, n + ' is on some page').toBeGreaterThanOrEqual(0);
    const nameLine = pages[pi].lines.find((l) => l.text === n);
    const next = pages[pi].lines.filter((l) => l.y > nameLine.y && people.includes(l.text)).map((l) => l.y).sort((x, y) => x - y)[0] || 757;
    const own = pages[pi].lines.filter((l) => l.y > nameLine.y && l.y < next && /\b(of|de)\b/.test(l.text) && !/^\d+\. /.test(l.text));
    expect(own.length, n + ' has all of its quiz lines on its own page, under its name').toBe(twoLines.has(n) ? 2 : 1);
    return { n, page: pi, top: nameLine.y, bottom: Math.max(...own.map((l) => l.y)) };
  });
  for (const f of found) { expect(f.top).toBeGreaterThanOrEqual(36); expect(f.bottom).toBeLessThanOrEqual(756); }   // inside the page's text box
  // the count of quiz lines over the whole PDF: 20 Posting to BT lines + 10 Shovel Command lines, none lost and none doubled by a split
  const allLines = pages.flatMap((p) => p.lines.map((l) => l.text));
  expect(allLines.filter((l) => /^Posting to BT L1: \d+ of 7/.test(l)).length).toBe(20);
  expect(allLines.filter((l) => /^Shovel Command L1: 3 of 6 answered/.test(l)).length).toBe(10);
  // people are in A-Z order down the pages: page then y never goes backwards
  const order = found.map((f) => f.page * 1000 + f.top);
  expect(order).toEqual(order.slice().sort((a, b) => a - b));
  expect(allLines.join('\n')).not.toContain('Dana');
  expect(allLines.join('\n')).not.toContain('Mira');
});

test('the looks (only with TRAIN_SHOTS set): the day and Everyone, English and Spanish, at 375', async ({ page }) => {
  test.skip(!SHOTS, 'screenshots are taken on request');
  fs.mkdirSync(SHOTS, { recursive: true });
  const w = world({ rows: fixtureRows() });
  await open(page, w, 'tok-matt');
  await page.click('#ta_print');
  await page.screenshot({ path: path.join(SHOTS, 'day-en-375.png'), fullPage: true });
  await toEs(page);
  await page.screenshot({ path: path.join(SHOTS, 'day-es-375.png'), fullPage: true });
  await page.click('#printBack');
  await page.click('[data-tad="all"]');
  await page.click('#ta_print');
  await page.click('#printbar [data-printlang="en"]');
  await page.screenshot({ path: path.join(SHOTS, 'everyone-en-375.png'), fullPage: true });
  await toEs(page);
  await page.screenshot({ path: path.join(SHOTS, 'everyone-es-375.png'), fullPage: true });
});
