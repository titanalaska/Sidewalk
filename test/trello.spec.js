// Route sheets to Trello (design 12/1/26, approved by Matt): the Storm tab's Trello block and the Send window, on the real page
// over file:// with a small fake backend (made-up names only). Matt's phone (admin); a crew phone for the "no block" case.
//
// The world, worked on paper (Alaska time, -09:00):
//   Storm ST-9: start 11/28 7:00 PM (seq 1), Night shift on 7:05 PM (seq 2); `ended` adds End 11/29 3:00 PM (seq 6).
//   Route R1 "N3" = S1 PAC (zone Z1), S3..S5 (one walk each, nothing tapped), S2 Tudor Transit (zone Z2) last, so a line about
//   Tudor Transit has to scroll the page to show its card.
//   Log seq 3: Z1 cleared, night-2026-11-28, 11/28 11:00 PM.  Log seq 5: Z1 treated, day-2026-11-29, 11/29 10:30 AM.
//   The phone's clock: 11/29 4:00 PM.
//   Ended: both shifts are over, so the block has two rows, newest first: "Day of 11/29", "Night of 11/28".
//   Open (no End row): at 4:00 PM a tap files under day-2026-11-29 (past the 9 AM cutover, no Night shift on dated 11/29), so
//   only "Night of 11/28" is offered.
//   A sent row's marks: log_seq 5, visit_seq 0, truck_seq 0, post_at '' = nothing of night 11/28 is newer (its only row is seq 3):
//   "Sent". The same row with log_seq 2: Log seq 3 of night 11/28 is newer: "Changed since sent".
const { test, expect } = require('./no-real-weather.js');
const path = require('path');
const url = require('url');

const PAGE = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const isSnow = (u) => u.href.includes('AKfycbwc7dcfmJFa1TAspzBZVprJRwBNvCP6q2bqOH5uoS_hU6ScZOnr9Kn');
const isInv = (u) => u.href.includes('AKfycbyudFaJ0dsSYMo');
const CLOCK = '2026-11-29T16:00:00-09:00';
const STAMP = '2026-11-29T16:00:30.000-09:00';   // the fake server's time for a send it makes: "4:00 PM"
const N28 = 'night-2026-11-28', D29 = 'day-2026-11-29';
const at = (d, hms) => '2026-11-' + d + 'T' + hms + '.000-09:00';
const RING = [[-149.9, 61.2], [-149.8999, 61.2], [-149.8999, 61.2001], [-149.9, 61.2001]];
const zone = (id, site) => ({ id, site_id: site, name: 'Walk ' + id, type: 'sidewalk', ring: RING, priority: false, note: '', rev: 1 });
const logRow = (seq, zoneId, siteId, shift, atStr, state) => ({ id: 'L-' + seq, seq, storm_id: 'ST-9', shift_id: shift, site_id: siteId, zone_id: zoneId,
  state, note: '', by_key: 'C01', by_name: 'Alex Test', at: atStr, off_route: false, snowing_warned: false, undoes: null, batch: null });
const sentRow = (seq, shift, over) => Object.assign({ id: 'T-' + seq, seq, storm_id: 'ST-9', shift_id: shift, send_id: 'old-send-' + seq, status: 'sent',
  at: at('29', '07:02:00'), by_name: 'Ben Aumavae', card_name: '11.28.2026 Saturday Night Operations', file_name: 'x.pdf', why: '', reason: '',
  updated: false, log_seq: 5, visit_seq: 0, truck_seq: 0, post_at: '' }, over || {});

// The preview the fake server hands back for any shift: one page, two lines (codes; the phone words them).
const PREVIEW_HTML = '<!doctype html><html><head><style>body{font:14px sans-serif}</style></head><body><h1 id="pg">N3 route sheet</h1></body></html>';
const LINES = [{ kind: 'shoveled', route: 'N3', route_id: 'R1', site_id: 'S2', site: 'Tudor Transit', machine: '' },
  { kind: 'machine_minutes', route: 'N3', route_id: 'R1', site_id: 'S1', site: 'PAC', machine: 'Bobcat BC5' }];

function world(o = {}) {
  const storms = [{ id: 'SR-1', seq: 1, kind: 'start', storm_id: 'ST-9', at: at('28', '19:00:00'), by_name: 'Matthew' },
    { id: 'SR-2', seq: 2, kind: 'night_on', storm_id: 'ST-9', at: at('28', '19:05:00'), by_name: 'Matthew' }];
  if (o.ended !== false) storms.push({ id: 'SR-6', seq: 6, kind: 'end', storm_id: 'ST-9', at: at('29', '15:00:00'), by_name: 'Matthew' });
  return {
    me: o.me || { name: 'Matthew', role: 'admin', crew_id: null },
    crew: [], routes: [{ id: 'R1', name: 'N3', rev: 1, site_ids: ['S1', 'S3', 'S4', 'S5', 'S2'] }],
    sites: [{ id: 'S1', name: 'PAC', address: '100 Test Way', rev: 1 }, { id: 'S2', name: 'Tudor Transit', address: '200 Test Way', rev: 1 },
      { id: 'S3', name: 'Shop Three', address: '300 Test Way', rev: 1 }, { id: 'S4', name: 'Shop Four', address: '400 Test Way', rev: 1 },
      { id: 'S5', name: 'Shop Five', address: '500 Test Way', rev: 1 }],
    zones: [zone('Z1', 'S1'), zone('Z2', 'S2'), zone('Z3', 'S3'), zone('Z4', 'S4'), zone('Z5', 'S5')], storms, posts: o.posts || [],
    log: [logRow(3, 'Z1', 'S1', N28, at('28', '23:00:00'), 'cleared'), logRow(5, 'Z1', 'S1', D29, at('29', '10:30:00'), 'treated')],
    trello: o.trello || [],
    calls: [],        // every trelloPreview / sendTrello body the fake was sent
    sendReply: null,  // (body, state) -> a reply; null = the send goes up
    hold: null,       // a promise the fake waits on before answering a sendTrello
  };
}

function fakeSnow(state) {
  return async (body) => {
    const v = { version: 'trello-1', action: body.action };
    if (body.token !== 'tok-matt' && body.token !== 'tok-crew') return { ok: false, code: 'signin', reason: 'Session expired. Sign in again.', ...v };
    if (body.action === 'bootstrap') return { ok: true, me: state.me, sites: state.sites, routes: state.routes, zones: state.zones, crew: state.crew, post: null, moves: [], callouts: [], gear: [], ...v };
    if (body.action === 'getZones') return { ok: true, zones: state.zones, ...v };
    if (body.action === 'getPost') return { ok: true, post: state.posts[state.posts.length - 1] || null, ...v };
    if (body.action === 'getShiftLog') {
      const out = { ok: true, cursor: {}, reset: {}, ...v };
      const admin = state.me.role === 'admin';
      [['log', state.log], ['storms', state.storms], ['visits', []], ['trucks', []], ['sheets', []], ['posts', state.posts], ['trello', admin ? state.trello : []]].forEach(([t, rows]) => {
        const cur = Math.max(0, Math.floor(Number((body.cursor || {})[t]) || 0));
        out[t] = rows.slice(cur).map((r) => (t === 'log' ? { ...r, by_profile: 'P1' } : r));
        out.cursor[t] = rows.length; out.reset[t] = false;
      });
      return out;
    }
    if (body.action === 'trelloPreview') {
      state.calls.push(body);
      const label = body.shift_id === N28 ? 'Night of 11/28' : 'Day of 11/29';
      return { ok: true, shift_id: body.shift_id, shift_label: label, file_name: 'sheets.pdf', html: PREVIEW_HTML, lines: state.lines || LINES, routes: ['N3'], ...v };
    }
    if (body.action === 'sendTrello') {
      state.calls.push(body);
      if (state.hold) await state.hold;
      if (state.sendReply) { const r = state.sendReply(body, state); if (r) return { ...r, ...v }; }
      const row = sentRow(state.trello.length + 10, body.shift_id, { send_id: body.send_id, at: STAMP, by_name: 'Matthew', log_seq: 5 });
      state.trello.push(row);
      return { ok: true, sent: row, ...v };
    }
    return { ok: false, code: 'error', reason: 'not in the fake: ' + body.action, ...v };
  };
}

async function open(page, w, o = {}) {
  await page.setViewportSize({ width: o.width || 320, height: 700 });
  // Init scripts run in every frame, the sandboxed preview too, where storage is refused (it has no origin): top window only.
  if (o.es) await page.addInitScript(() => { if (window.top === window) localStorage.setItem('snow-lang', 'es'); });
  await page.clock.install({ time: new Date(CLOCK) });
  const fake = fakeSnow(w);
  await page.route(isSnow, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    if (w.abortNext && body.action === 'sendTrello') { w.abortNext = false; w.calls.push(body); return route.abort('failed'); }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(await fake(body)) });
  });
  await page.route(isInv, (route) => route.fulfill({ contentType: 'application/json', body: '{}' }));
  const tok = o.token || 'tok-matt';
  await page.addInitScript((t) => { if (window.top === window) localStorage.setItem('titan-snow-token', t); }, tok);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(PAGE);
  await page.click('nav [data-tab="storm"]');
  await expect(page.locator('#stormhead')).toBeVisible();
  return errors;
}
const block = (page) => page.locator('#trelloblock');
const row = (page, shift) => page.locator('#trelloblock .tr-row[data-shift="' + shift + '"]');
const dlg = (page) => page.locator('#dlg');
async function openWindow(page, shift) {
  await row(page, shift).locator('[data-trelloopen]').click();
  await expect(page.locator('#tr_send')).toBeVisible();
}
function deferred() { let release; const p = new Promise((r) => { release = r; }); return { p, release }; }

test('block: admin sees Trello rows for the newest storm only; a crew phone and a lead see no block', async ({ page, browser }) => {
  // A sent row of an OLDER storm (ST-8) for the same night is not this storm's: night 11/28 still reads Not sent (Review Focus 5).
  const w = world({ trello: [sentRow(1, N28, { storm_id: 'ST-8' })] });
  const errors = await open(page, w);
  await expect(block(page).locator('h3')).toHaveText('Trello');
  await expect(block(page).locator('.tr-row')).toHaveCount(2);
  await expect(block(page).locator('.tr-row').nth(0)).toHaveAttribute('data-shift', D29);
  await expect(row(page, D29).locator('.tr-label')).toHaveText('Day of 11/29');
  await expect(row(page, N28).locator('.tr-label')).toHaveText('Night of 11/28');
  await expect(row(page, N28).locator('.tr-state')).toHaveText('Not sent');
  await expect(row(page, N28).locator('[data-trelloopen]')).toHaveText('View and send');
  // Nothing is asked of the server before a tap.
  expect(w.calls).toEqual([]);
  expect(errors).toEqual([]);

  // A crew phone, and a lead (crew on the posted Board as R1's lead): no block, no Trello rows in the poll.
  for (const lead of [false, true]) {
    const post = { id: 'P1', rev: 1, shift: D29, posted_at: at('29', '06:00:00'), routes: [{ id: 'R1', name: 'N3', sites: [{ id: 'S1', name: 'PAC' }], lead: lead ? 'C01' : 'C02', members: lead ? [] : ['C01'] }],
      people: { C01: { name: 'Alex Test', phone: '555-0101', shifts: { night: 1, day: 1 } }, C02: { name: 'Jordan Demo', phone: '555-0102', shifts: { night: 1, day: 1 } } } };
    const cw = world({ me: { name: 'Alex Test', role: 'crew', crew_id: 'C01' }, posts: [post], trello: [sentRow(1, N28)] });
    const p2 = await browser.newPage();
    await open(p2, cw, { token: 'tok-crew' });
    await expect(p2.locator('#stormhead')).toBeVisible();
    await expect(p2.locator('#trelloblock')).toHaveCount(0);
    expect(cw.calls).toEqual([]);
    await p2.close();
  }
});

test('block: an open storm offers only the shifts that are over', async ({ page }) => {
  await open(page, world({ ended: false }));
  await expect(block(page).locator('.tr-row')).toHaveCount(1);
  await expect(row(page, N28)).toHaveCount(1);
});

test('block: Sent 7:02 AM by Ben Aumavae has no View button; Changed since sent has one', async ({ page }) => {
  // Night 11/28 sent with log_seq 5 (nothing newer: Sent); day 11/29 sent with log_seq 2... its own Log row seq 5 is newer: Changed.
  const w = world({ trello: [sentRow(1, N28), sentRow(2, D29, { log_seq: 2, at: at('29', '15:10:00'), by_name: 'Jeremi Anderson' })] });
  await open(page, w);
  await expect(row(page, N28).locator('.tr-state')).toHaveText('Sent 7:02 AM by');
  await expect(row(page, N28).locator('.tr-name')).toHaveText('Ben Aumavae');
  await expect(row(page, N28).locator('.tr-name')).toHaveAttribute('data-no-es', '');
  await expect(row(page, N28).locator('[data-trelloopen]')).toHaveCount(0);
  await expect(row(page, D29).locator('.tr-state')).toHaveText('Changed since sent');
  await expect(row(page, D29).locator('[data-trelloopen]')).toHaveText('View and send');
});

test('block: a failed send shows the server\'s words', async ({ page }) => {
  const failed = sentRow(1, N28, { status: 'failed', why: 'no_card', reason: 'No Trello card for Night of 11/28. Make the card (11.28.2026 Saturday Night Operations), then Send again.' });
  await open(page, world({ trello: [failed] }));
  await expect(row(page, N28).locator('.tr-state')).toHaveText('Not sent:');
  await expect(row(page, N28).locator('.tr-why')).toHaveText(failed.reason);
  await expect(row(page, N28).locator('[data-trelloopen]')).toHaveCount(1);
});

test('window: lines worded from codes, the pages in a sandboxed frame, Send to Trello', async ({ page }) => {
  const w = world();
  await open(page, w);
  await openWindow(page, N28);
  expect(w.calls).toEqual([expect.objectContaining({ action: 'trelloPreview', storm_id: 'ST-9', shift_id: N28 })]);
  await expect(page.locator('#dlgIn h2')).toHaveText('Night of 11/28 · Walks route sheets');
  await expect(page.locator('#tr_lines h3')).toHaveText('Look at these (2)');
  await expect(page.locator('#tr_lines [data-trelloline]')).toHaveText(['Tudor Transit: Shoveled not answered', 'PAC: Bobcat BC5, no minutes']);
  await expect(page.locator('#tr_lines [data-trelloline]').nth(1).locator('[data-no-es]')).toHaveText(['PAC', 'Bobcat BC5']);
  const frame = page.locator('#tr_pages iframe');
  await expect(frame).toHaveAttribute('sandbox', '');
  // No allow-same-origin: the frame is another origin, so this page cannot reach its document (nor it this page's storage).
  expect(await frame.evaluate((f) => f.contentDocument === null)).toBe(true);
  expect(await frame.getAttribute('srcdoc')).toBe(PREVIEW_HTML);
  await expect(page.frameLocator('#tr_pages iframe').locator('#pg')).toHaveText('N3 route sheet');
  await expect(page.locator('#tr_send')).toHaveText('Send to Trello');
  await expect(page.locator('#dlgClose')).toHaveText('Back');
  // No lines: the heading says so.
  const w2 = world(); w2.lines = [];
  const p2 = await page.context().newPage();
  await open(p2, w2);
  await openWindow(p2, N28);
  await expect(p2.locator('#tr_lines h3')).toHaveText('Nothing to look at');
  await expect(p2.locator('#tr_lines [data-trelloline]')).toHaveCount(0);
  await p2.close();
});

test('window: an ended storm shows the To fix line; an open one does not; a changed shift sends updated sheets', async ({ page }) => {
  await open(page, world({ trello: [sentRow(2, D29, { log_seq: 2 })] }));
  await openWindow(page, D29);
  await expect(page.locator('#tr_fix')).toHaveText('To fix: Reopen the storm, fix, Close it, then Send updated sheets.');   // Matt 12/1/26: "Close it", the button's word
  await expect(page.locator('#tr_send')).toHaveText('Send updated sheets');
  const p2 = await page.context().newPage();
  await open(p2, world({ ended: false }));
  await openWindow(p2, N28);
  await expect(p2.locator('#tr_fix')).toHaveCount(0);
  await p2.close();
});

test('window: a line tap opens the route and shows that site', async ({ page }) => {
  await open(page, world());
  await openWindow(page, N28);
  await page.locator('#tr_lines [data-trelloline]').first().click();   // Tudor Transit, last on R1
  await expect(dlg(page)).not.toHaveAttribute('open', '');
  await expect(page.locator('#liveBack')).toBeVisible();
  await expect(page.locator('[data-shiftsite="S2"]')).toBeInViewport();
  // Back returns to the live view, where the block is.
  await page.locator('#liveBack').click();
  await expect(block(page)).toBeVisible();
});

test('send: one call, the button busy while it is out, the Sent row drawn', async ({ page }) => {
  const w = world();
  const d = deferred(); w.hold = d.p;
  await open(page, w);
  await openWindow(page, N28);
  await page.locator('#tr_send').click();
  await expect(page.locator('#tr_send')).toBeDisabled();
  await expect(page.locator('#tr_send')).toHaveAttribute('aria-busy', 'true');
  d.release();
  await expect(dlg(page)).not.toHaveAttribute('open', '');
  const sends = w.calls.filter((c) => c.action === 'sendTrello');
  expect(sends).toHaveLength(1);
  expect(sends[0]).toMatchObject({ storm_id: 'ST-9', shift_id: N28 });
  expect(sends[0].send_id).toMatch(/^[A-Za-z0-9-]{8,64}$/);
  expect(sends[0].card_id).toBeUndefined();
  // The fake made the row at 4:00 PM by Matthew.
  await expect(row(page, N28).locator('.tr-state')).toHaveText('Sent 4:00 PM by');
  await expect(row(page, N28).locator('.tr-name')).toHaveText('Matthew');
  await expect(row(page, N28).locator('[data-trelloopen]')).toHaveCount(0);
});

test('send: two taps send once', async ({ page }) => {
  const w = world();
  await open(page, w);
  await openWindow(page, N28);
  // The second tap finds the button as the first left it (busy), as a real double tap would.
  await page.evaluate(() => { document.getElementById('tr_send').click(); document.getElementById('tr_send').click(); });
  await expect(row(page, N28).locator('.tr-state')).toHaveText('Sent 4:00 PM by');
  expect(w.calls.filter((c) => c.action === 'sendTrello')).toHaveLength(1);
});

test('send: no answer says "No answer yet. Checking…" and Retry sends the same send_id', async ({ page }) => {
  const w = world(); w.abortNext = true;
  await open(page, w);
  await openWindow(page, N28);
  await page.locator('#tr_send').click();
  await expect(page.locator('#tr_msg')).toHaveText('No answer yet. Checking…');
  await expect(page.locator('#tr_send')).toHaveText('Retry');
  await expect(page.locator('#tr_send')).toBeEnabled();
  await page.locator('#tr_send').click();
  await expect(row(page, N28).locator('.tr-state')).toHaveText('Sent 4:00 PM by');
  const sends = w.calls.filter((c) => c.action === 'sendTrello');
  expect(sends).toHaveLength(2);
  expect(sends[1].send_id).toBe(sends[0].send_id);
});

test('send: the poll settles a send whose answer was lost', async ({ page }) => {
  // The send went up but the phone heard nothing: the next poll brings its sent row (same send_id) and the window says so.
  const w = world(); w.abortNext = true;
  await open(page, w);
  await openWindow(page, N28);
  await page.locator('#tr_send').click();
  await expect(page.locator('#tr_msg')).toHaveText('No answer yet. Checking…');
  const id = w.calls.filter((c) => c.action === 'sendTrello')[0].send_id;
  w.trello.push(sentRow(20, N28, { send_id: id, at: STAMP, by_name: 'Matthew' }));
  await page.clock.runFor(60000);
  await expect(page.locator('#tr_msg')).toHaveText('Sent to Trello.');
  await expect(page.locator('#tr_send')).toHaveCount(0);
});

// 12/1/26, seen in the pictures for Matt: at phone width the preview squeezed the Letter page, and its table's columns ran
// together (In/Out, Snow, Shoveled, Ice melt). The page is laid out at its own width, 816 px (8.5 in at 96 px per inch, the
// PDF's), then shrunk to the box: drawn width = the box's inner width, drawn height = the box's height. Turning the phone refits.
test('window: the preview is the Letter page at its own width, shrunk to fit the box; a new width refits it', async ({ page }) => {
  const measure = () => page.evaluate(() => {
    const box = document.getElementById('tr_pages'), f = box.querySelector('iframe');
    const r = f.getBoundingClientRect();
    return { layout: f.offsetWidth, shownW: r.width, shownH: r.height, boxW: box.clientWidth, boxH: box.clientHeight };
  });
  await open(page, world(), { width: 390 });
  await openWindow(page, N28);
  let m = await measure();
  expect(m.layout).toBe(816);
  expect(m.boxW).toBeLessThan(816);
  expect(Math.abs(m.shownW - m.boxW)).toBeLessThan(1);
  expect(Math.abs(m.shownH - m.boxH)).toBeLessThan(1);
  await page.setViewportSize({ width: 320, height: 700 });
  await expect.poll(async () => { const n = await measure(); return Math.abs(n.shownW - n.boxW) < 1 && n.boxW < m.boxW; }).toBe(true);
  m = await measure();
  expect(m.layout).toBe(816);
  expect(Math.abs(m.shownH - m.boxH)).toBeLessThan(1);
});

test('send: two cards shows both names; tapping one sends its card_id with the same send_id', async ({ page }) => {
  const w = world();
  w.sendReply = (body) => (body.card_id ? null : { ok: false, code: 'trello', why: 'two_cards', reason: 'Two Trello cards could be Night of 11/28. Tap the right one:',
    cards: [{ id: 'KA', name: '11.28.2026 Night Operations' }, { id: 'KB', name: '11/28/26 Night Operations Report' }] });
  await open(page, w);
  await openWindow(page, N28);
  await page.locator('#tr_send').click();
  await expect(page.locator('#tr_msg')).toHaveText('Two Trello cards could be Night of 11/28. Tap the right one:');
  await expect(page.locator('#tr_cards [data-trellocard]')).toHaveText(['11.28.2026 Night Operations', '11/28/26 Night Operations Report']);
  // Matt 12/1/26, "Hide it": while a card choice shows, the cards and Back are the only buttons (Send to Trello would only ask again).
  await expect(page.locator('#tr_send')).toHaveCount(0);
  await expect(page.locator('#dlgClose')).toBeVisible();
  await expect(page.locator('#tr_cards [data-trellocard]').first()).toHaveAttribute('data-no-es', '');
  await page.locator('[data-trellocard="KB"]').click();
  await expect(row(page, N28).locator('.tr-state')).toHaveText('Sent 4:00 PM by');
  const sends = w.calls.filter((c) => c.action === 'sendTrello');
  expect(sends).toHaveLength(2);
  expect(sends[1]).toMatchObject({ card_id: 'KB', send_id: sends[0].send_id });
});

// Matt 12/1/26, "Ask which card": the only card that matches is a sanding card without "Operations". The server lists it
// (one_card); the window shows it as the one pick, and tapping it sends its card_id with the same send_id.
test('send: one card without Operations is listed as a pick; tapping it sends its card_id', async ({ page }) => {
  const ONE = "One Trello card could be Night of 11/28, but it doesn't say Operations. Tap it if it's the right one:";
  const w = world();
  w.sendReply = (body) => (body.card_id ? null : { ok: false, code: 'trello', why: 'one_card', reason: ONE,
    cards: [{ id: 'KS', name: '11/28/26 night sanding Byron' }] });
  await open(page, w);
  await openWindow(page, N28);
  await page.locator('#tr_send').click();
  await expect(page.locator('#tr_msg')).toHaveText(ONE);
  await expect(page.locator('#tr_cards [data-trellocard]')).toHaveText(['11/28/26 night sanding Byron']);
  await expect(page.locator('#tr_send')).toHaveCount(0);   // Matt 12/1/26, "Hide it": the card and Back only
  await expect(page.locator('#dlgClose')).toBeVisible();
  await page.locator('[data-trellocard="KS"]').click();
  await expect(row(page, N28).locator('.tr-state')).toHaveText('Sent 4:00 PM by');
  const sends = w.calls.filter((c) => c.action === 'sendTrello');
  expect(sends).toHaveLength(2);
  expect(sends[0].card_id).toBeUndefined();
  expect(sends[1]).toMatchObject({ card_id: 'KS', send_id: sends[0].send_id });
});

// Each refusal shows the server's own words, exactly (the design's table; the phone holds no copy of it).
const WHYS = [
  ['not_set_up', "Trello isn't set up yet (Matt's step)."],
  ['bad_token', 'Trello refused the key or token. Matt: make a new token.'],
  ['not_on_board', "The fieldops account isn't on the Snow Operations board. Ask Todd to add it."],
  ['no_list', 'No "2026 - 2027 Daily Snow Ops Report" list on the Snow Operations board.'],
  ['no_card', 'No Trello card for Night of 11/28. Make the card (11.28.2026 Saturday Night Operations), then Send again.'],
  ['trello_down', "Trello didn't answer. Try again in a minute."],
  ['trello_error', 'Trello said no (error 400). Try again; if it keeps happening, tell Matt.'],
  ['comment_failed', "Sheets are on the card; the billing comment didn't post. Send again to post it."],
  ['sending', 'Ben Aumavae is sending these now.'],
  ['unchanged', 'Already sent, nothing changed.'],
];
for (const [why, words] of WHYS) {
  test('send: ' + why + ' shows "' + words + '"', async ({ page }) => {
    const w = world();
    w.sendReply = () => ({ ok: false, code: 'trello', why, reason: words });
    await open(page, w);
    await openWindow(page, N28);
    await page.locator('#tr_send').click();
    await expect(page.locator('#tr_msg')).toHaveText(words);
    await expect(page.locator('#tr_send')).toBeEnabled();
    await expect(page.locator('#tr_cards [data-trellocard]')).toHaveCount(0);
  });
}

test('send: the reply after the window closed draws nothing', async ({ page }) => {
  const w = world();
  const d = deferred(); w.hold = d.p;
  const errors = await open(page, w);
  await openWindow(page, N28);
  await page.locator('#tr_send').click();
  await page.locator('#dlgClose').click();
  await expect(dlg(page)).not.toHaveAttribute('open', '');
  d.release();
  await expect.poll(() => w.calls.filter((c) => c.action === 'sendTrello').length).toBe(1);
  await page.waitForTimeout(300);
  // A reply that drew would close the (closed) window and say "Sent to Trello." in the toast. The dialog's old content stays in
  // the page, unseen, so the toast is the witness.
  await expect(dlg(page)).not.toHaveAttribute('open', '');
  await expect(page.locator('#toast')).toBeHidden();
  expect(errors).toEqual([]);
});

test('320 px: the block\'s rows and the window\'s buttons fit, no sideways scroll', async ({ page }) => {
  const w = world({ trello: [sentRow(1, N28, { by_name: 'Benjamin Aumavae-Longername' })] });
  w.sendReply = () => ({ ok: false, code: 'trello', why: 'two_cards', reason: 'Two Trello cards could be Night of 11/28. Tap the right one:',
    cards: [{ id: 'KA', name: '11.28.2026 Saturday Night Operations and Sanding Report' }, { id: 'KB', name: '11/28/26 Night Operations Report' }] });
  await open(page, w);
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth);
  expect(await wide()).toBeLessThanOrEqual(320);
  for (const el of await block(page).locator('.tr-row').all()) {
    const b = await el.boundingBox();
    expect(b.x + b.width).toBeLessThanOrEqual(320);
  }
  await openWindow(page, D29);
  const sb = await page.locator('#tr_send').boundingBox();
  expect(sb.x + sb.width, '#tr_send').toBeLessThanOrEqual(320);
  await page.locator('#tr_send').click();
  await expect(page.locator('#tr_cards [data-trellocard]')).toHaveCount(2);
  // Send to Trello is hidden while the cards show (Matt 12/1/26, "Hide it"); its fit at 320 px is the window's first draw's.
  for (const sel of ['#dlgClose', '[data-trellocard="KA"]', '[data-trellocard="KB"]', '#tr_lines [data-trelloline] >> nth=0']) {
    const b = await page.locator(sel).boundingBox();
    expect(b.x + b.width, sel).toBeLessThanOrEqual(320);
  }
  expect(await wide()).toBeLessThanOrEqual(320);
});

// The Start storm reminder (design 12/1/26): a new storm or check night ends the last one's sending, so a shift of the last storm
// not on Trello as it stands is named first. In this world both shifts of ST-9 have sheets; the newest is named: Day of 11/29.
test('reminder: Start storm names the newest shift not on Trello first; Start anyway goes on to the usual question', async ({ page }) => {
  const w = world();
  const errors = await open(page, w);
  await page.click('[data-storm="start"]');
  await expect(page.locator('#tr_remind')).toHaveText("Day of 11/29 sheets aren't on Trello yet. Send them first?");
  await expect(page.locator('#tr_remsend')).toHaveText('Send them');
  await expect(page.locator('#tr_remgo')).toHaveText('Start anyway');
  await expect(page.locator('#sc_yes')).toHaveCount(0);
  await page.click('#tr_remgo');
  await expect(page.locator('#tr_remind')).toHaveCount(0);
  await expect(page.locator('#dlgIn h2')).toHaveText('Start a new storm?');
  await expect(page.locator('#sc_yes')).toHaveText('Yes, start storm');
  expect(w.calls).toEqual([]);
  expect(errors).toEqual([]);
});

test('reminder: Send them opens that shift\'s Send window', async ({ page }) => {
  const w = world();
  await open(page, w);
  await page.click('[data-storm="start"]');
  await page.click('#tr_remsend');
  await expect(page.locator('#tr_send')).toHaveText('Send to Trello');
  await expect(page.locator('#tr_panel h2 .tr-label')).toHaveText('Day of 11/29');
  expect(w.calls.map((c) => [c.action, c.shift_id])).toEqual([['trelloPreview', D29]]);
});

test('reminder: Start check night asks too, and a changed shift says so', async ({ page }) => {
  // Night 11/28 sent with log_seq 5 (nothing newer); day 11/29 sent with log_seq 4, its own Log row seq 5 is newer: changed.
  await open(page, world({ trello: [sentRow(1, N28), sentRow(2, D29, { log_seq: 4 })] }));
  await page.click('[data-storm="startcheck"]');
  await expect(page.locator('#tr_remind')).toHaveText('Day of 11/29 sheets changed since they were sent. Send the update first?');
  await page.click('#tr_remgo');
  await expect(page.locator('#dlgIn h2')).toHaveText('Start a check night?');
  await expect(page.locator('#sc_yes')).toHaveText('Yes, start check night');
});

test('reminder: every shift on Trello as it stands = no reminder, the usual question at once', async ({ page }) => {
  await open(page, world({ trello: [sentRow(1, N28), sentRow(2, D29)] }));
  await page.click('[data-storm="start"]');
  await expect(page.locator('#dlgIn h2')).toHaveText('Start a new storm?');
  await expect(page.locator('#tr_remind')).toHaveCount(0);
  await expect(page.locator('#sc_yes')).toHaveText('Yes, start storm');
});

test('Spanish: the block and the reminder read in Spanish; a person\'s name and a card name stay as written', async ({ page }) => {
  const failed = sentRow(2, D29, { status: 'failed', why: 'no_card',
    reason: 'No Trello card for Day of 11/29. Make the card (11.29.2026 Sunday Day Operations), then Send again.' });
  const errors = await open(page, world({ trello: [sentRow(1, N28), failed] }), { es: true });
  await expect(row(page, N28).locator('.tr-state')).toHaveText('Enviadas a las 7:02 AM por');
  await expect(row(page, N28).locator('.tr-name')).toHaveText('Ben Aumavae');
  await expect(row(page, D29).locator('.tr-state')).toHaveText('Sin enviar:');
  await expect(row(page, D29).locator('.tr-why')).toHaveText(
    'No hay tarjeta de Trello para Día del 11/29. Haz la tarjeta (11.29.2026 Sunday Day Operations) y luego envía de nuevo.');
  await expect(row(page, D29).locator('[data-trelloopen]')).toHaveText('Ver y enviar');
  await page.click('[data-storm="start"]');
  await expect(page.locator('#tr_remind')).toHaveText('Las hojas de Día del 11/29 todavía no están en Trello. ¿Enviarlas primero?');
  await expect(page.locator('#tr_remsend')).toHaveText('Enviarlas');
  await expect(page.locator('#tr_remgo')).toHaveText('Empezar de todos modos');
  expect(errors).toEqual([]);
});

test('send: a lost answer after a failed try never shows the old failure; only the try\'s own row settles it', async ({ page }) => {
  // On paper (whole-branch review 12/1/26, finding 4): the first tap answers two cards, and its failed row (seq 20, this send
  // id) comes in on the poll. A card tap loses its answer: "No answer yet. Checking…". Another admin's Day send (seq 21) comes in
  // and redraws the tab: seq 20 is the earlier try's row, so the window still says Checking. The try's own sent row (seq 22)
  // settles it.
  const w = world();
  const TWO = 'Two Trello cards could be Night of 11/28. Tap the right one:';
  w.sendReply = (body, st) => {
    if (body.card_id) return null;
    st.trello.push(sentRow(20, N28, { send_id: body.send_id, status: 'failed', why: 'two_cards', reason: TWO, at: STAMP, by_name: 'Matthew' }));
    return { ok: false, code: 'trello', why: 'two_cards', reason: TWO, cards: [{ id: 'KA', name: 'Card A' }, { id: 'KB', name: 'Card B' }] };
  };
  await open(page, w);
  await openWindow(page, N28);
  await page.locator('#tr_send').click();
  await expect(page.locator('#tr_msg')).toHaveText(TWO);
  await page.clock.runFor(60000);
  w.abortNext = true;
  await page.locator('[data-trellocard="KA"]').click();
  await expect(page.locator('#tr_msg')).toHaveText('No answer yet. Checking…');
  w.trello.push(sentRow(21, D29, { send_id: 'other-send-21', at: STAMP, by_name: 'Ben Aumavae' }));
  await page.clock.runFor(60000);
  await expect(row(page, D29).locator('.tr-state')).toHaveText('Sent 4:00 PM by');
  await expect(page.locator('#tr_msg')).toHaveText('No answer yet. Checking…');
  const id = w.calls.filter((c) => c.action === 'sendTrello')[0].send_id;
  w.trello.push(sentRow(22, N28, { send_id: id, at: STAMP, by_name: 'Matthew' }));
  await page.clock.runFor(60000);
  await expect(page.locator('#tr_msg')).toHaveText('Sent to Trello.');
});
