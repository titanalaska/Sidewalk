// Training (Matt, 12/9/26): the quizzes under Crew. Crew and leads: Crew, then Cards | Training. Matt: Crew, then the fifth switch
// button. The rules are lib/training.js (node tests there); this file is the PAGE: the real page over file://, a small fake backend
// answering titancopy-1, made-up names only. Spec: docs/superpowers/specs/2026-12-09-training-design.md
//
// Worked on paper, quiz 'app' (19 questions, pass at 80% = 15.2, so 16 right): all right but #1-#3 = 16/19 = 84% -> Passed.
// All right but #1-#4 = 15/19 = 79% -> Not passed. (N below is the live count, so the test says which numbers it expects.)
const { test, expect } = require('./no-real-weather.js');
const { toScreen } = require('./crewtab.js');
const T = require('../lib/training.js');
const path = require('path');
const url = require('url');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const { isSnow } = require('./snow-url.js');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');
const CLOCK = '2026-12-09T15:00:00-09:00';
// The numbers below are worked for these counts; a quiz that grows must update them (and this line says so first).
test('the worked numbers match the quizzes', () => { expect(T.get('app').questions.length).toBe(19); expect(T.get('night').questions.length).toBe(20); expect(T.get('trailer').questions.length).toBe(20); });

test.use({ timezoneId: 'America/Anchorage' });

const WHO = { 'tok-matt': { name: 'Matthew', role: 'admin', crew_id: null }, 'tok-abel': { name: 'Abel Stone', role: 'crew', crew_id: 'C01' },
  'tok-ana': { name: 'Ana Brook', role: 'crew', crew_id: 'C02' } };
const person = (id, name) => ({ id, name, rev: 1, phone: '', is_lead: false, photo_thumb: null });

// server: 'new' answers saveTraining / getTraining; 'old' is the live server before training-1 (it knows neither action).
function fakeSnow(state) {
  return async (body) => {
    const v = { version: 'titancopy-1', action: body.action };
    const me = WHO[body.token];
    if (!me) return { ok: false, code: 'signin', reason: 'Session expired. Sign in again.', ...v };
    const admin = me.role === 'admin';
    if (body.action === 'bootstrap') {
      const out = { ok: true, me, sites: [], routes: [], zones: [], crew: state.crew, post: null, ...v };
      if (admin) Object.assign(out, { moves: [], callouts: [], gear: [] }); else out.card = { id: me.crew_id, name: me.name, pending: false, photo_thumb: 'x' };
      return out;
    }
    if (body.action === 'getCrew') return { ok: true, crew: state.crew, ...v };
    if (body.action === 'getPost') return { ok: true, post: null, ...v };
    if (body.action === 'getCrewCards') return { ok: true, season: '2026-27', counted_at: CLOCK, cards: [], ...v };
    if (state.server === 'new' && body.action === 'saveTraining') {
      state.saved.push({ who: me.crew_id || me.name, name: me.name, ...body.result });
      return { ok: true, row: state.saved[state.saved.length - 1], ...v };
    }
    if (state.server === 'new' && body.action === 'getTraining') {
      const rows = admin ? state.saved : state.saved.filter((r) => r.who === me.crew_id);
      return { ok: true, rows, ...v };
    }
    return { ok: false, code: 'error', reason: 'Unknown action: ' + body.action, ...v };
  };
}
function world(server) { return { server, saved: [], crew: [person('C01', 'Abel Stone'), person('C02', 'Ana Brook')] }; }

async function open(page, w, token) {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.clock.install({ time: new Date(CLOCK) });
  const fake = fakeSnow(w);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(isSnow, async (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(await fake(JSON.parse(route.request().postData() || '{}'))) }));
  await page.route(isInv, (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ profiles: [] }) }));
  await page.addInitScript((t) => { localStorage.setItem('titan-snow-token', t); }, token);
  await page.goto(PAGE);
  await page.locator('#tabs button').first().waitFor();
  return errors;
}
async function toTraining(page) {
  if (await page.locator('#tabs [data-tab="crew"]').count()) { await page.click('#tabs [data-tab="crew"]'); await page.click('#crewsw [data-tab="train"]'); }
  else await toScreen(page, 'train');
  await expect(page.locator('main h2')).toHaveText(/Training|Entrenamiento/);
}
// Answer quiz z: the right one everywhere, except the question numbers in `miss` (1-based), which get the next answer along.
async function answer(page, z, miss = []) {
  for (let i = 0; i < z.questions.length; i++) {
    const q = z.questions[i], pick = miss.includes(i + 1) ? (q.ok + 1) % q.a.length : q.ok;
    await page.click('[data-trn-ans="' + i + ':' + pick + '"]');
  }
}

test('crew: Crew holds Cards | Quiz; the list shows every quiz, not taken', async ({ page }) => {
  const errors = await open(page, world('new'), 'tok-abel');
  await page.click('#tabs [data-tab="crew"]');
  await expect(page.locator('#crewsw button')).toHaveText(['Cards', 'Quiz']);
  await expect(page.locator('#tabs [data-tab="crew"]')).toHaveAttribute('aria-current', 'page');
  await page.click('#crewsw [data-tab="train"]');
  await expect(page.locator('#tabs [data-tab="crew"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.trn-quiz')).toHaveCount(T.list().length);
  await expect(page.locator('.trn-quiz').first()).toContainText('Storm night basics');
  await expect(page.locator('.trn-badge.trn-none')).toHaveCount(T.list().length);
  await expect(page.locator('#trn_who')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a quiz: Submit refuses until every question is answered; 16/19 passes and is saved on the server', async ({ page }) => {
  const w = world('new');
  const errors = await open(page, w, 'tok-abel');
  await toTraining(page);
  const z = T.get('app');
  await page.click('[data-trn-open="app"]');
  await expect(page.locator('.trn-q')).toHaveCount(19);
  await page.click('[data-trn-ans="0:1"]');
  await page.click('[data-trn-submit]');
  await expect(page.locator('#trn_err')).toBeVisible();
  expect(w.saved).toEqual([]);
  await answer(page, z, [1, 2, 3]);
  await page.click('[data-trn-submit]');
  await expect(page.locator('.trn-score')).toContainText('✓ Passed');
  await expect(page.locator('.trn-score')).toContainText('16/19 · 84%');
  await expect(page.locator('#trn_saved')).toHaveText('Saved');
  await expect(page.locator('.trn-q.trn-wrong')).toHaveCount(3);
  await expect(page.locator('.trn-q.trn-wrong').first()).toContainText('Right answer:');
  expect(w.saved).toHaveLength(1);
  expect(w.saved[0]).toMatchObject({ quiz: 'app', v: z.v, score: 16, total: 19, passed: true, lang: 'en', who: 'C01' });
  await page.click('[data-trn-back]');
  await expect(page.locator('.trn-quiz').nth(1).locator('.trn-badge')).toHaveText('✓ Passed');
  await expect(page.locator('.trn-quiz').nth(1)).toContainText('16/19 · 84%');
  expect(errors).toEqual([]);
});

test('15/19 is not passed; Try again keeps the best result', async ({ page }) => {
  const w = world('new');
  await open(page, w, 'tok-abel');
  await toTraining(page);
  const z = T.get('app');
  await page.click('[data-trn-open="app"]');
  await answer(page, z, [1, 2, 3, 4]);
  await page.click('[data-trn-submit]');
  await expect(page.locator('.trn-score')).toContainText('Not passed');
  await expect(page.locator('.trn-score')).toContainText('15/19 · 79%');
  await page.click('.trn-score [data-trn-open="app"]');
  await answer(page, z);
  await page.click('[data-trn-submit]');
  await expect(page.locator('.trn-score')).toContainText('19/19 · 100%');
  await page.click('[data-trn-back]');
  await expect(page.locator('.trn-quiz').nth(1)).toContainText('19/19 · 100%');
  expect(w.saved.map((r) => r.score)).toEqual([15, 19]);
});

test('Spanish: the quiz text and the screen words follow ES; the result is saved as es', async ({ page }) => {
  const w = world('new');
  await open(page, w, 'tok-abel');
  await toTraining(page);
  await page.click('.lang-btn[data-lang="es"]');
  await expect(page.locator('main h2')).toHaveText('Entrenamiento');
  await expect(page.locator('.trn-quiz').first()).toContainText('Lo básico de una noche de tormenta');
  await expect(page.locator('.trn-quiz').first()).toContainText('preguntas');
  await page.click('[data-trn-open="night"]');
  await expect(page.locator('.trn-q').first()).toContainText('¿Cómo empieza cada turno?');
  // Switching mid-quiz keeps the answers.
  await page.click('[data-trn-ans="0:0"]');
  await page.click('.lang-btn[data-lang="en"]');
  await expect(page.locator('.trn-q').first()).toContainText('How does every shift start?');
  await expect(page.locator('[data-trn-ans="0:0"]')).toHaveClass(/trn-on/);
  await page.click('.lang-btn[data-lang="es"]');
  await answer(page, T.get('night'));
  await page.click('[data-trn-submit]');
  await expect(page.locator('.trn-score')).toContainText('✓ Aprobado');
  expect(w.saved[0]).toMatchObject({ quiz: 'night', lang: 'es', score: 20 });
});

test('an older server: the result waits on this phone, and goes once the server takes it, under the same person only', async ({ page }) => {
  const w = world('old');
  await open(page, w, 'tok-abel');
  await toTraining(page);
  await page.click('[data-trn-open="trailer"]');
  await answer(page, T.get('trailer'));
  await page.click('[data-trn-submit]');
  await expect(page.locator('#trn_saved')).toHaveText('Saved on this phone, sends later');
  await page.click('[data-trn-back]');
  await expect(page.locator('.trn-wait')).toBeVisible();
  await expect(page.locator('.trn-quiz').last().locator('.trn-badge')).toHaveText('✓ Passed');
  const out = await page.evaluate(() => JSON.parse(localStorage.getItem('snow-training-out')));
  expect(out).toHaveLength(1);
  expect(out[0]).toMatchObject({ who: 'C01', result: { quiz: 'trailer', score: 20 } });
  // The server is updated: the next opening of Training sends it.
  w.server = 'new';
  await page.click('#crewsw [data-tab="crew"]');
  await page.click('#crewsw [data-tab="train"]');
  await expect.poll(() => w.saved.length).toBe(1);
  expect(w.saved[0]).toMatchObject({ who: 'C01', quiz: 'trailer' });
  await expect(page.locator('.trn-wait')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('snow-training-out')))).toEqual([]);
});

test("a result waiting for Abel is never sent while Ana is signed in on the same phone", async ({ page }) => {
  const w = world('new');
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('snow-training-out', JSON.stringify([{ who: 'C01', name: 'Abel Stone', result: { quiz: 'app', v: 1, score: 9, total: 10, passed: true, lang: 'en', answers: [], done_at: '2026-12-09T10:00:00Z' } }]));
      sessionStorage.setItem('seeded', '1');
    }
  });
  await open(page, w, 'tok-ana');
  await toTraining(page);
  await page.waitForTimeout(300);
  expect(w.saved).toEqual([]);
  await expect(page.locator('.trn-wait')).toHaveCount(0);
  await expect(page.locator('.trn-badge.trn-none')).toHaveCount(T.list().length);
});

test("Matt: Crew's switch has Quiz fifth, and Who passed shows each person's best", async ({ page }) => {
  const w = world('new');
  w.saved.push({ who: 'C01', name: 'Abel Stone', quiz: 'app', v: 1, score: 8, total: 10, passed: true, lang: 'en', done_at: '2026-12-09T10:00:00Z' });
  w.saved.push({ who: 'C02', name: 'Ana Brook', quiz: 'app', v: 1, score: 6, total: 10, passed: false, lang: 'es', done_at: '2026-12-09T11:00:00Z' });
  const errors = await open(page, w, 'tok-matt');
  await page.click('#tabs [data-tab="board"]');
  await expect(page.locator('#crewsw button')).toHaveText(['Board', 'Roster', 'Cards', 'Log', 'Quiz']);
  await page.click('#crewsw [data-tab="train"]');
  const rows = page.locator('#trn_who .trn-table tr');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toContainText('Abel Stone');
  await expect(rows.nth(1).locator('td').nth(2)).toHaveText('✓ 80%');
  await expect(rows.nth(2).locator('td').nth(2)).toHaveText('✗ 60%');
  await expect(rows.nth(2).locator('td').nth(1)).toHaveText('—');
  expect(errors).toEqual([]);
});
