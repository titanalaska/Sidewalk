// Print route lists (Matt, 11/10/26): one page per live route, the plan and never the log.
// lib/routelist.js turns routes, sites, zones, crew and moves into pages (data) and a page into HTML.
//
// Expected values are worked out on paper in the comments from the brief's rules, never copied
// from what the code returned.
//
// The fixture (deliberately untidy):
//   Routes, given in this order: R3 "N10", R1 "N2", RA "N1" (archived).
//     The Routes tab lists live routes by name, numeric-aware (lib/app.js renderRoutes): N2 before N10.
//     A plain string sort would put N10 first, the given order has N10 first too, so only the real rule
//     gives [N2, N10]. The archived N1 is never printed.
//   R1 "N2" site_ids: S3, SX (no record), S1, SA (archived). Printed in THAT order, skipping SX and SA:
//     S3 "Zeta Lot", then S1 "Alpha Court" (by name it would be Alpha first).
//   R3 "N10" site_ids: S2 "Beta Yard", which has no zones.
//   S1 Alpha Court: address, materials "NO SALT: fresh concrete. Sand only.", notes on two lines with & and <.
//     Zones: Z1 sidewalk "Front walk" (priority), Z2 heated "Entry pad", Z3 + Z4 hand zones named Curb north
//     (1,200 sq ft) and Curb south (800 sq ft), Z5 archived sidewalk "Old path", Z6 storage "Snow pile".
//     Curb zones are 4 ft wide: 1,200 / 4 = 300 ft and 800 / 4 = 200 ft, 500 ft in all, one item
//     "Curbs: clear 4 ft back (about 500 ft)" (wording changed on Matt's word 11/12/26). Walks by name, then the curb item (lib/shiftlog.js walksFor):
//       Entry pad (heated), Front walk (priority), Curbs: clear 4 ft back (about 500 ft).
//   S3 Zeta Lot: no address, blank materials, whitespace-only notes, one sidewalk "Lot walk".
//   S2 Beta Yard: no zones at all -> no walks -> "No walks drawn yet."
//   Crew: C1 Alex Lead, C2 Bea Member, C3 Cy Member, C4 Dee Gone (archived), C5 Eve Waiting (pending).
//   Moves (the board replays them by time): C4 -> R1 07:00, C5 -> R1 07:30, C2 -> R1 08:00, C3 -> R1 09:00,
//     C1 -> R1 as lead 10:00. Archived and pending cards are not crew. R1 board: lead Alex Lead, members
//     in the order they were placed: Bea Member, Cy Member. R3: nobody.
const test = require('node:test');
const assert = require('node:assert/strict');
const RouteList = require('../lib/routelist.js');

const mk = () => ({
  routes: [
    { id: 'R3', name: 'N10', site_ids: ['S2'] },
    { id: 'R1', name: 'N2', site_ids: ['S3', 'SX', 'S1', 'SA'] },
    { id: 'RA', name: 'N1', site_ids: ['S1'], archived: true },
  ],
  sites: [
    { id: 'S1', name: 'Alpha Court', address: '1 Main St', materials_needed: 'NO SALT: fresh concrete. Sand only.', notes: 'Gate code on <post>\nBack & forth',
      units: { bobcat: ' BC5 ', snowrator: '' } }, // the Sites editor's unit numbers (route sheet columns, 11/19/26)
    { id: 'S2', name: 'Beta Yard' },
    { id: 'S3', name: 'Zeta Lot', address: '', materials_needed: '', notes: '   ' },
    { id: 'SA', name: 'Hidden Lot', archived: true },
  ],
  zones: [
    { id: 'Z1', site_id: 'S1', type: 'sidewalk', name: 'Front walk', priority: true },
    { id: 'Z2', site_id: 'S1', type: 'heated', name: 'Entry pad' },
    { id: 'Z3', site_id: 'S1', type: 'hand', name: 'Curb north', area_sqft: 1200 },
    { id: 'Z4', site_id: 'S1', type: 'hand', name: 'Curb south', area_sqft: 800 },
    { id: 'Z5', site_id: 'S1', type: 'sidewalk', name: 'Old path', archived: true },
    { id: 'Z6', site_id: 'S1', type: 'storage', name: 'Snow pile' },
    { id: 'Z7', site_id: 'S3', type: 'sidewalk', name: 'Lot walk' },
  ],
  crew: [
    { id: 'C1', name: 'Alex Lead' }, { id: 'C2', name: 'Bea Member' }, { id: 'C3', name: 'Cy Member' },
    { id: 'C4', name: 'Dee Gone', archived: true }, { id: 'C5', name: 'Eve Waiting', pending: true },
  ],
  moves: [
    { id: 'M1', at: '2026-11-09T07:00:00Z', worker: 'C4', to_route: 'R1', role: 'member' },
    { id: 'M2', at: '2026-11-09T07:30:00Z', worker: 'C5', to_route: 'R1', role: 'member' },
    { id: 'M3', at: '2026-11-09T08:00:00Z', worker: 'C2', to_route: 'R1', role: 'member' },
    { id: 'M4', at: '2026-11-09T09:00:00Z', worker: 'C3', to_route: 'R1', role: 'member' },
    { id: 'M5', at: '2026-11-09T10:00:00Z', worker: 'C1', to_route: 'R1', role: 'lead' },
  ],
});

test('one page per live route, in the Routes tab order (numeric by name), never the archived one', () => {
  const pages = RouteList.pages(mk());
  assert.deepEqual(pages.map((p) => p.name), ['N2', 'N10']);
  assert.deepEqual(pages.map((p) => p.route_id), ['R1', 'R3']);
});

test('sites print in the route own site_ids order; an archived site and an id with no record are skipped', () => {
  const p = RouteList.pages(mk())[0];
  assert.deepEqual(p.sites.map((s) => s.id), ['S3', 'S1']); // not Alpha first, not SX, not SA
  assert.deepEqual(p.sites.map((s) => s.name), ['Zeta Lot', 'Alpha Court']);
});

test('site fields: address, materials and notes carried; blank ones come back blank', () => {
  const [zeta, alpha] = RouteList.pages(mk())[0].sites;
  assert.equal(alpha.address, '1 Main St');
  assert.equal(alpha.materials, 'NO SALT: fresh concrete. Sand only.');
  assert.equal(alpha.notes, 'Gate code on <post>\nBack & forth');
  assert.equal(zeta.address, '');
  assert.equal(zeta.materials, '');
  assert.equal(String(zeta.notes).trim(), '');
});

test('walks come from walksFor: heated flagged, priority flagged, curbs rolled up, archived and storage left out', () => {
  const alpha = RouteList.pages(mk())[0].sites[1];
  // curbs: true only on the curb item (its walk id is curbs-1, it has no zone of its own) (one line per site, 11/14/26).
  assert.deepEqual(alpha.walks, [
    { name: 'Entry pad', heated: true, priority: false, new_concrete: false, curbs: false },
    { name: 'Front walk', heated: false, priority: true, new_concrete: false, curbs: false },
    { name: 'Curbs: clear 4 ft back (about 500 ft)', heated: false, priority: false, new_concrete: false, curbs: true },
  ]);
  assert.deepEqual(RouteList.pages(mk())[0].sites[0].walks, [{ name: 'Lot walk', heated: false, priority: false, new_concrete: false, curbs: false }]);
});

test('a site with no zones has no walks (not the Storm tab "Whole site" stand-in)', () => {
  assert.deepEqual(RouteList.pages(mk())[1].sites[0].walks, []);
});

test('crew from the Board as it stands: lead and members placed; archived and pending cards left out; empty route has nobody', () => {
  const [n2, n10] = RouteList.pages(mk());
  assert.equal(n2.lead, 'Alex Lead');
  assert.deepEqual(n2.members, ['Bea Member', 'Cy Member']);
  assert.equal(n10.lead, null);
  assert.deepEqual(n10.members, []);
});

test('no routes at all: no pages', () => {
  const o = mk(); o.routes = [];
  assert.deepEqual(RouteList.pages(o), []);
  assert.deepEqual(RouteList.pages({ routes: [{ id: 'RA', name: 'N1', archived: true }], sites: [], zones: [], crew: [], moves: [] }), []);
});

const html = (i, t) => RouteList.pageHtml(RouteList.pages(mk())[i], t || ((s) => s));
const count = (s, needle) => s.split(needle).length - 1;
const NL = String.fromCharCode(10); // a line break, written without an escape

test('page: the heading, a blank date (never a real one), the crew lines', () => {
  const h = html(0);
  // Route list polish (Matt 11/26/26): the route name both ways. An empty "Spanish beside" span the typed-words layer fills
  // (lib/estyped.js; nothing on an English print or when Google leaves the name alone), then the name as typed.
  assert.ok(h.includes('<h1><span class="rl-es" data-no-es data-typed-beside="N2"></span><span class="rl-en" data-no-es>N2</span></h1>'), h.slice(0, 400));
  assert.ok(h.includes('Date:'));
  assert.ok(h.includes('____________________'));
  assert.ok(!/\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2}/.test(h), 'no date printed');
  assert.ok(h.includes('Lead'));
  assert.ok(h.includes('Alex Lead'));
  assert.ok(h.includes('Crew:'));
  assert.ok(h.includes('Bea Member, Cy Member'));
});

// Portrait (Matt 12/1/26): a route of more than six sites runs onto a second page, and a loose page 2 must still say whose it is
// (final review, 11/19/26). A browser repeats a table's <thead> on every printed page, so the route name, the Date blank and the Lead /
// Crew lines are the thead's ONE row, ONE cell. There is no column headings row any more: each site's block carries its own labels.
// By hand, page N2 and the same page with the curbs taken away (the heated-only case): one <tr> in the thead, one <th>, no colspan; the
// body is one row of one cell per site, 2 sites -> 2 <td>.
test('page: the route name, date and crew head the table, so every printed page carries them; no column headings row', () => {
  for (const o of [mk(), (() => { const x = mk(); x.zones = x.zones.filter((z) => !['Z1', 'Z3', 'Z4'].includes(z.id)); return x; })()]) {
    const h = RouteList.pageHtml(RouteList.pages(o)[0], (s) => s);
    const head = h.slice(h.indexOf('<thead>'), h.indexOf('</thead>'));
    const rows = head.split('<tr').slice(1);
    assert.equal(rows.length, 1);
    assert.match(rows[0], /<th class="rl-pagehead">/);
    assert.equal(count(h, '</th>'), 1);
    assert.ok(!h.includes('colspan'));
    assert.match(rows[0], /<h1>.*<span class="rl-en" data-no-es>N2<\/span><\/h1>/);
    for (const w of ['Date:', 'Lead', 'Alex Lead', 'Crew:', 'Bea Member, Cy Member']) assert.ok(rows[0].includes(w), w);
    assert.ok(!h.slice(0, h.indexOf('<thead>')).includes('Date:'), 'the heading is not printed twice');
    assert.equal(count(h, '<td'), 2);
  }
});

test('page: nobody placed prints the blanks to write on', () => {
  const h = html(1);
  // Lead: ____________________   Crew: ____________________ ____________________
  assert.equal(count(h, '____________________'), 1 + 1 + 2); // date, lead, two crew blanks
});

test('page: a lead alone omits the Crew line; members alone omit the Lead line', () => {
  const o = mk(); o.moves = [{ id: 'M5', at: '2026-11-09T10:00:00Z', worker: 'C1', to_route: 'R1', role: 'lead' }];
  let h = RouteList.pageHtml(RouteList.pages(o)[0], (s) => s);
  assert.ok(h.includes('Alex Lead'));
  assert.ok(!h.includes('Crew:'));
  o.moves = [{ id: 'M3', at: '2026-11-09T08:00:00Z', worker: 'C2', to_route: 'R1', role: 'member' }];
  h = RouteList.pageHtml(RouteList.pages(o)[0], (s) => s);
  assert.ok(h.includes('Crew:') && h.includes('Bea Member'));
  assert.ok(!h.includes('Lead'));
});

test('page: the NO SALT line is bold; a blank materials site prints no Materials line; one Materials: in all', () => {
  const h = html(0);
  // typed words (Spanish everywhere, Ship 2): the materials are a typed line, data-typed as well as data-no-es
  assert.ok(h.includes('<b data-no-es data-typed>NO SALT: fresh concrete. Sand only.</b>'));
  assert.equal(count(h, 'Materials:'), 1); // Zeta Lot has none
});

test('page: notes are escaped and keep their line break; names and address are escaped', () => {
  const h = html(0);
  // The break stays a line break in the text itself (white-space: pre-line), not a <br>: the typed-words layer sets the
  // element's text, and a <br> join would lose the line (Spanish everywhere, Ship 2).
  assert.ok(h.includes('<span data-no-es data-typed>Gate code on &lt;post&gt;' + NL + 'Back &amp; forth</span>'));
  assert.ok(!h.includes('<br>'));
  assert.ok(RouteList.css.includes('.rl-notes [data-typed] { white-space: pre-line; }'));
  assert.ok(!h.includes('<post>'));
  assert.ok(h.includes('1 Main St'));
  assert.equal(count(h, 'Notes:'), 1); // Zeta Lot has whitespace-only notes: none
});

// A BLOCK per site (Matt 12/1/26: the crews wrote In and Out diagonally in the half-inch landscape columns; "pull the notes down
// underneath for each site and not try to squeeze it into the bar"). By hand on page N2, in route order:
//   1 Zeta Lot (Lot walk, plain): the name bar "1 Zeta Lot" (no address); Done box, Shoveled box, NO Curbs done (no curb item);
//     In:, Out:; Snow (in), Ice melt (bags), Sand (buckets); Bobcat, Snowrator; nothing under it (no materials, blank notes, no walk
//     that needs a word), so no rl-info at all.
//   2 Alpha Court (Entry pad heated, Front walk priority, the curb item): the name bar "2 Alpha Court 1 Main St"; Done, Shoveled and
//     Curbs done boxes; the same write-ins and machines; under it Materials, ★ Priority: Front walk, Heated, check only: Entry pad, the
//     curb item, Notes.
//   Boxes 2 + 3 = 5. No "—" anywhere: a site with no curb item has no Curbs done, where the landscape sheet printed a dash.
//   Every label once per block. "Lot walk" (plain) is never printed; Treated and Materials used are long gone (11/19/26).
test('page: a block per site: the number and name, the boxes, the write-ins, the machines, then the words under it', () => {
  const h = html(0);
  assert.equal(count(h, 'class="rl-site"'), 2);
  const [zeta, alpha] = h.split('class="rl-site"').slice(1);
  assert.equal(count(h, 'class="rl-box"'), 5);
  assert.equal(count(zeta, 'class="rl-box"'), 2);
  assert.equal(count(alpha, 'class="rl-box"'), 3);
  assert.ok(!h.includes('—') && !h.includes('rl-na'), 'no dash for a site with no curbs');
  assert.ok(!zeta.includes('Curbs done'));
  assert.ok(!zeta.includes('rl-info'), 'nothing to say under Zeta Lot');
  const inOrder = (block, words) => {
    const at = words.map((w) => block.indexOf(w));
    assert.ok(at.every((i) => i >= 0), 'every word is there: ' + words.filter((w, k) => at[k] < 0));
    assert.deepEqual(at, at.slice().sort((a, b) => a - b), 'in order: ' + words);
  };
  const WRITES = ['>In:<', '>Out:<', '>Snow (in)<', '>Ice melt (bags)<', '>Sand (buckets)<', '>Bobcat<', '>Snowrator<'];
  inOrder(zeta, ['rl-num">1<', '>Zeta Lot<', '>Done<', '>Shoveled<'].concat(WRITES));
  inOrder(alpha, ['rl-num">2<', '>Alpha Court<', '1 Main St', '>Done<', '>Shoveled<', '>Curbs done<'].concat(WRITES,
    ['Materials:', 'Priority:', 'Heated, check only:', 'Curbs: clear 4 ft back', 'Notes:']));
  // the words go UNDER the block: name bar, then the write-in lines, then the machines, then the words
  inOrder(alpha, ['class="rl-sitehead"', 'class="rl-writes"', 'class="rl-machines"', 'class="rl-info"']);
  for (const b of [zeta, alpha]) for (const w of ['>Done<', '>Shoveled<'].concat(WRITES)) assert.equal(count(b, w), 1, w);
  assert.ok(!h.includes('Treated') && !h.includes('Materials used'));
  assert.ok(!h.includes('Lot walk'), 'a plain walk is not listed');
  // each zone name is its own typed span (Spanish everywhere, Ship 2); the curb item is the app's own words: a plain span,
  // which the Spanish rule translates (under data-no-es it printed English on a Spanish route list)
  assert.ok(alpha.includes('<span class="rl-chip rl-chip-priority">★</span> <span>Priority:</span> <span data-no-es data-typed>Front walk</span>'));
  assert.ok(alpha.includes('<span>Heated, check only:</span> <span data-no-es data-typed>Entry pad</span>'));
  assert.ok(alpha.includes('<span class="rl-warn rl-curbs"><span>Curbs: clear 4 ft back (about 500 ft)</span></span>')); // wording changed on Matt's word 11/12/26
  assert.equal(count(h, 'Priority:'), 1);
  assert.equal(count(h, 'Heated, check only:'), 1);
  assert.ok(!h.includes('Old path') && !h.includes('Snow pile'));
  assert.ok(!h.includes('Hidden Lot'));
});

// By hand: take Alpha Court's Front walk and both curb zones away, so its only walk is Entry pad (heated). No curb item anywhere: no
// Curbs done on the page. Shoveled is a box at every site, a heated-only one too (snow can still be shoveled off it; Matt approved
// 11/19/26): Zeta Lot Done + Shoveled = 2, Alpha Court Done + Shoveled = 2. 4 boxes.
test('page: a heated-only site still gets a Shoveled box; with no curb item there is no Curbs done', () => {
  const o = mk();
  o.zones = o.zones.filter((z) => !['Z1', 'Z3', 'Z4'].includes(z.id));
  const h = RouteList.pageHtml(RouteList.pages(o)[0], (s) => s);
  assert.ok(!h.includes('Curbs done'));
  assert.equal(count(h, 'class="rl-box"'), 4);
  const alpha = h.split('class="rl-site"')[2];
  assert.equal(count(alpha, 'class="rl-box"'), 2);
  assert.ok(alpha.includes('>Shoveled<'));
});

// What the crew ticks and writes, label by label (Matt 12/1/26: an inch for each time, so it is written straight). Each field is its
// label then its place: a box (Done, Shoveled, Curbs done) or an EMPTY blank: In: and Out: a one-inch blank (rl-time), Snow (in),
// Ice melt (bags) and Sand (buckets) a half-inch one (rl-num-blank): numbers the crew writes in (whole bags and buckets, Matt 11/19/26,
// "if you crack one open, you use it"). Nothing is ever printed in a blank. By hand, in this order, block by block:
//   page N2: Zeta Lot (no curb item) and Alpha Court (the curb item: Curbs done after Shoveled); page N10: Beta Yard (no walks).
test('page: In and Out get a one-inch blank, Snow, Ice melt and Sand a half-inch one, every blank empty, in that order', () => {
  const fields = (b) => [...b.matchAll(/<span class="rl-field[^"]*"><span>([^<]*)<\/span>(?:<span class="rl-box"><\/span>|<span class="rl-blank ([^"]*)">([^<]*)<\/span>)<\/span>/g)]
    .map((m) => [m[1], m[2] || 'box', m[3] || '']);
  const tail = [['In:', 'rl-time', ''], ['Out:', 'rl-time', ''], ['Snow (in)', 'rl-num-blank', ''], ['Ice melt (bags)', 'rl-num-blank', ''], ['Sand (buckets)', 'rl-num-blank', '']];
  const plain = [['Done', 'box', ''], ['Shoveled', 'box', '']].concat(tail);
  const curbs = [['Done', 'box', ''], ['Shoveled', 'box', ''], ['Curbs done', 'box', '']].concat(tail);
  const [zeta, alpha] = html(0).split('class="rl-site"').slice(1);
  assert.deepEqual(fields(zeta), plain);
  assert.deepEqual(fields(alpha), curbs);
  const [beta] = html(1).split('class="rl-site"').slice(1);
  assert.deepEqual(fields(beta), plain);
});

// The machine lines (Matt 11/28/26 + 12/1/26). Under the write-ins, side by side: the Bobcat (one line per unit: the name, the unit, Min:
// and its short blank, Operator: and a blank that fills the rest) then the Snowrator (its name, its unit(s) and the walk-behind blower to
// circle, then Operator: and a ruled blank). The Bobcat's attachment words are gone (Matt 11/28/26, Ben's notes: same rates). Every
// blank is a bordered span, never a run of underscores (those wrap). By hand, page N2:
//   Zeta Lot, no units:              Bobcat 'Bobcat #___ Min: Operator:'
//                                    Snowrator 'Snowrator #___ Walk-behind blower' | 'Operator:'
//   Alpha Court bobcat ' BC5 ' (trimmed), snowrator '':   Bobcat 'Bobcat BC5 Min: Operator:'; the Snowrator as Zeta's.
const machineCells = (block) => {
  const B = '<div class="rl-equip rl-bobcat">', S = '<div class="rl-equip rl-snowrator">';
  const b0 = block.indexOf(B), s0 = block.indexOf(S);
  assert.ok(b0 >= 0 && s0 >= 0, 'the two machine parts');
  const info = block.indexOf('<div class="rl-info">');
  return { bobcat: block.slice(b0 + B.length, s0), snowrator: block.slice(s0 + S.length, info >= 0 ? info : block.indexOf('</td>')), both: b0 < s0 };
};
const cellLines = (c) => [...c.matchAll(/<div class="([^"]*)">(.*?)<\/div>/g)].map((m) => [m[1], m[2].replace(/<\/span>/g, ' ').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()]);
test('page: the Bobcat and Snowrator lines, units from the site, V blade never', () => {
  const p = RouteList.pages(mk());
  const n2 = p.find((x) => x.name === 'N2');
  assert.deepEqual(n2.sites.map((s) => s.units), [{ bobcat: '', snowrator: '' }, { bobcat: 'BC5', snowrator: '' }]);
  const h = RouteList.pageHtml(n2, (s) => s);
  const [zeta, alpha] = h.split('class="rl-site"').slice(1).map(machineCells);
  const snowrator = [['rl-eqline', 'Snowrator #___ Walk-behind blower'], ['rl-eqline rl-oplabel', 'Operator:']];
  assert.deepEqual(cellLines(zeta.bobcat), [['rl-eqline rl-skid', 'Bobcat #___ Min: Operator:']]);
  assert.deepEqual(cellLines(zeta.snowrator), snowrator);
  assert.deepEqual(cellLines(alpha.bobcat), [['rl-eqline rl-skid', 'Bobcat BC5 Min: Operator:']]);
  assert.deepEqual(cellLines(alpha.snowrator), snowrator);
  for (const c of [zeta, alpha]) {
    assert.ok(c.both, 'Bobcat before Snowrator');
    assert.equal(count(c.bobcat, '>Operator:<'), 1);
    assert.equal(count(c.snowrator, '>Operator:<'), 1);
    assert.ok(!c.bobcat.includes('Walk-behind') && !/Snowblower|Bucket/.test(c.bobcat + c.snowrator));
    assert.ok(!/_{4}/.test(c.bobcat) && !/_{4}/.test(c.snowrator));
    // the machine's name once on its line, a brand name: printed as typed
    assert.equal(count(c.bobcat, '<span class="rl-brand" data-no-es>Bobcat</span>'), 1);
    assert.equal(count(c.snowrator, '<span class="rl-brand" data-no-es>Snowrator</span>'), 1);
  }
  assert.ok(!h.includes('V blade') && !h.includes('V-blade'));
  assert.equal(count(h, 'class="rl-box"'), 5, 'the circle words are not boxes');
});

// The machine's name is never printed twice (the Storm tab's rule, CrewShiftLog.machineName: a unit that already starts with the name
// prints alone). A Bobcat line is one unit, so each line decides for itself; the Snowrator's units share one line, so its name is left off
// only when EVERY unit says it. Case is ignored in the match, the unit prints as typed. By hand on Alpha Court:
//   bobcat 'BC5, Bobcat 7'               -> 'Bobcat BC5 Min: Operator:', 'Bobcat 7 Min: Operator:'
//   snowrator 'Snowrator 2'              -> 'Snowrator 2 Walk-behind blower'
//   snowrator 'snowrator 2, Snowrator 3' -> 'snowrator 2 · Snowrator 3 Walk-behind blower'
//   snowrator '1, Snowrator 3'           -> 'Snowrator 1 · Snowrator 3 Walk-behind blower' (1 does not say it, so the name prints)
test('route list: a unit named with its machine prints once, never "Snowrator Snowrator 2"', () => {
  const linesOf = (units) => {
    const o = mk(); o.sites[0].units = units;
    const c = machineCells(RouteList.pageHtml(RouteList.pages(o)[0], (x) => x).split('class="rl-site"')[2]);
    return { bobcat: cellLines(c.bobcat).map((l) => l[1]), snowrator: cellLines(c.snowrator)[0][1] };
  };
  assert.deepEqual(linesOf({ bobcat: 'BC5, Bobcat 7', snowrator: 'Snowrator 2' }), { bobcat: ['Bobcat BC5 Min: Operator:', 'Bobcat 7 Min: Operator:'], snowrator: 'Snowrator 2 Walk-behind blower' });
  assert.equal(linesOf({ bobcat: '', snowrator: 'snowrator 2, Snowrator 3' }).snowrator, 'snowrator 2 · Snowrator 3 Walk-behind blower');
  assert.equal(linesOf({ bobcat: '', snowrator: '1, Snowrator 3' }).snowrator, 'Snowrator 1 · Snowrator 3 Walk-behind blower');
});

// Skid steers (Matt 11/28/26, Ben's notes; asked what each Bobcat's line holds he chose "Unit + operator + minutes"): each unit at the site
// gets its own line (the name, the unit, a short Min: blank, Operator: with a long blank); no unit -> one #___ line; no attachment words
// anywhere. By hand: ' BC5, BC3 ' splits to BC5, BC3 -> 2 lines in that order; '' -> 1 line; ' BC5, bc5 ' -> the repeat is dropped -> 1.
test('route list: a skid steer line per Bobcat unit: unit, Min: and Operator:; none typed gives one #___ line', () => {
  const bobcatOf = (units) => { const o = mk(); o.sites[0].units = { bobcat: units, snowrator: '' }; const p = RouteList.pages(o).find((x) => x.name === 'N2'); return machineCells(RouteList.pageHtml(p, (x) => x).split('class="rl-site"')[2]).bobcat; };
  assert.deepEqual(cellLines(bobcatOf(' BC5, BC3 ')), [['rl-eqline rl-skid', 'Bobcat BC5 Min: Operator:'], ['rl-eqline rl-skid', 'Bobcat BC3 Min: Operator:']]);
  assert.deepEqual(cellLines(bobcatOf('')), [['rl-eqline rl-skid', 'Bobcat #___ Min: Operator:']]);
  assert.deepEqual(cellLines(bobcatOf(' BC5, bc5 ')), [['rl-eqline rl-skid', 'Bobcat BC5 Min: Operator:']]);
  for (const [u, n] of [['', 1], ['BC5', 1], ['BC5, BC3', 2], ['BC5, BT13, BC7', 3]]) {
    const cellHtml = bobcatOf(u);
    assert.equal(count(cellHtml, 'class="rl-short"'), n, 'a Min: blank per unit: ' + u);
    assert.equal(count(cellHtml, 'class="rl-fill"'), n, 'an Operator blank per unit: ' + u);
  }
});

// The paper (by hand): portrait Letter prints 8.5 in - 1 in of margins = 7.5 in = 720 CSS px. A block's inside is 720 - 2 (its borders)
// - 12 (6 px padding each side) = 706 px; less the 12 px gap between the machines, 694; the Bobcat takes three fifths = 416 px. A Min:
// blank is a fixed 40 px (0.42 in); the Operator: blank takes what the name, the unit, Min: and the labels leave (measured on the
// printed page by the Playwright test, at least 1.4 in), never under 60 px.
test('css: the Min: blank is 0.4 in, the Operator: blank fills and keeps a floor', () => {
  const css = RouteList.css;
  const rule = (sel) => { const at = css.indexOf(sel + ' {'); assert.ok(at >= 0, 'a rule for ' + sel); return css.slice(at, css.indexOf('}', at)); };
  assert.ok(Number(/width: (\d+)px/.exec(rule('.rl-short'))[1]) >= 38);
  assert.match(rule('.rl-short'), /border-bottom: 1px solid #000/);
  assert.match(rule('.rl-fill'), /flex: 1/);
  assert.match(rule('.rl-fill'), /border-bottom: 1px solid #000/);
  assert.ok(Number(/min-width: (\d+)px/.exec(rule('.rl-fill'))[1]) >= 60);
});

// The colours. Since 12/1/26 (route colours, below) the band behind the route name and the name bars take the ROUTE's colour; the
// solid Titan gold band of 11/26/26 is gone. A small square in the map's colour on each warning line (heated red #d62828 as on the
// map, sand-only lime #b5e61d as the new-concrete stripe) and the Priority star in gold stay. Every coloured rule asks the browser to
// print its colour (print-color-adjust: exact, and the -webkit- one Chrome reads), or a print drops the backgrounds. The type the crew
// reads at night (Matt saw these sizes on the page 12/1/26): the page heading 20 px, the name bar 13.5 px, the machine lines 11.5 px,
// the words under the block 11 px; none smaller than the landscape sheet's 12.5 / 10.5 / 10.5.
test('css: the band and the name bar print in colour, no solid gold band; the warning squares in colour; the type sizes', () => {
  const css = RouteList.css;
  const rule = (sel) => { const at = css.indexOf(sel + ' {'); assert.ok(at >= 0, 'a rule for ' + sel); return css.slice(at, css.indexOf('}', at)); };
  assert.doesNotMatch(rule('.rl-table th.rl-pagehead'), /#f2b705/);
  assert.match(rule('.rl-table th.rl-pagehead'), /border-left: 10px solid/);
  assert.match(rule('.rl-chip-heated'), /background: #d62828/);
  assert.match(rule('.rl-chip-nosalt'), /background: #b5e61d/);
  assert.match(rule('.rl-chip-priority'), /color: #f2b705/);
  for (const sel of ['.rl-table th.rl-pagehead', '.rl-sitehead', '.rl-chip', '.rl-chip-priority']) {
    assert.match(rule(sel), /(^|[^-])print-color-adjust: exact/, sel);
    assert.match(rule(sel), /-webkit-print-color-adjust: exact/, sel);
  }
  // a square keeps a black edge, so black-and-white print still shows a square beside its words
  assert.match(rule('.rl-chip'), /border: 1px solid #000/);
  for (const [sel, px] of [['.rl-sitehead', 13.5], ['.rl-equip', 11.5], ['.rl-info', 11]]) assert.equal(Number(/font-size: ([\d.]+)px/.exec(rule(sel))[1]), px, sel);
  assert.match(css, /\.rl-page h1 \{[^}]*font-size: 20px/);
  assert.equal(count(html(0), 'rl-cols'), 0, 'no column headings row');
});

// Route colours (Matt 12/1/26: "can we get each route to have a slightly different color? Or a different color, but not bold and eating
// printer ink." He saw page 1 of three routes and a strip of all eight colours, and said "Yes, build it"). Each route's band is a PALE
// tint with a strong 10 px edge down its left; its site name bars a paler tint of the same colour. A route takes the colour of its
// PLACE among the live routes in the Routes tab order (the order this print uses), so routes side by side never share one; eight
// colours, then they repeat. The palette below is the one in the picture, written out by hand.
const PALETTE = [
  // name      edge       band       bar
  ['gold', '#d9a400', '#fbe7a8', '#fdf3d3'],
  ['blue', '#2f6fdb', '#d2e2fb', '#e9f1fd'],
  ['green', '#2f9a46', '#d3eed6', '#eaf7eb'],
  ['rose', '#d0435b', '#f8d3d9', '#fcebee'],
  ['purple', '#7a4fc6', '#e4d9f6', '#f2ecfb'],
  ['orange', '#e2720f', '#fcdcc2', '#feeee1'],
  ['teal', '#138f8a', '#cdecea', '#e7f6f5'],
  ['slate', '#5b6878', '#dfe3e8', '#f0f2f5'],
];

// By hand on the fixture: the routes come N10, N2, N1 (archived). The Routes tab order of the LIVE ones is N2, N10, so N2 takes place 1
// (colour 0, gold) and N10 place 2 (colour 1, blue). Two wrong rules give other answers: the given order would make N10 gold; counting
// the archived N1, which by name comes first, would give N2 colour 1 and N10 colour 2.
test('route colours: each live route takes the colour of its place in the Routes tab order; an archived route takes no place', () => {
  const ps = RouteList.pages(mk());
  assert.deepEqual(ps.map((p) => [p.name, p.tint]), [['N2', 0], ['N10', 1]]);
  assert.ok(html(0).startsWith('<section class="rl-page rl-tint-0">'), html(0).slice(0, 60));
  assert.ok(html(1).startsWith('<section class="rl-page rl-tint-1">'), html(1).slice(0, 60));
});

// only: three live routes given as N4 (R4), N1 (R1), N2 (R2); the Routes tab order is N1, N2, N4, so the colours by place are
// N1 0, N2 1, N4 2. Filtering AFTER colouring keeps those; filtering the routes first would give a lone N2 colour 0 and a lone N4 colour 0.
const threeLive = () => ({ routes: [{ id: 'R4', name: 'N4', site_ids: [] }, { id: 'R1', name: 'N1', site_ids: [] }, { id: 'R2', name: 'N2', site_ids: [] }],
  sites: [], zones: [], crew: [], moves: [] });
test('only: one id prints one page, in the colour it has without only (N2 stays index 1, not 0)', () => {
  const all = RouteList.pages(threeLive());
  assert.deepEqual(all.map((p) => p.name + ':' + p.tint), ['N1:0', 'N2:1', 'N4:2']);
  const one = RouteList.pages(Object.assign(threeLive(), { only: ['R2'] }));
  assert.deepEqual(one.map((p) => p.name + ':' + p.tint), ['N2:1']);
});
test('only: the third route keeps colour 2, never 0', () => {
  assert.deepEqual(RouteList.pages(Object.assign(threeLive(), { only: ['R4'] })).map((p) => p.name + ':' + p.tint), ['N4:2']);
});
test('only: an empty list prints no pages; absent or null prints every live route', () => {
  assert.deepEqual(RouteList.pages(Object.assign(threeLive(), { only: [] })), []);
  assert.deepEqual(RouteList.pages(threeLive()).map((p) => p.name), ['N1', 'N2', 'N4']);
  assert.deepEqual(RouteList.pages(Object.assign(threeLive(), { only: null })).map((p) => p.name), ['N1', 'N2', 'N4']);
});

// Ten live routes "Route 1" .. "Route 10", given backwards, and an archived "Route 0". By hand: by name, numbers compared as numbers,
// Route 1 .. Route 10; colours 0 1 2 3 4 5 6 7, then they repeat: Route 9 takes 0 (gold, as Route 1), Route 10 takes 1 (blue).
test('route colours: eight colours, then they repeat: the ninth route takes the first one\'s, the tenth the second one\'s', () => {
  const routes = [];
  for (let n = 10; n >= 1; n--) routes.push({ id: 'Q' + n, name: 'Route ' + n, site_ids: [] });
  routes.push({ id: 'Q0', name: 'Route 0', site_ids: [], archived: true });
  const ps = RouteList.pages({ routes, sites: [], zones: [], crew: [], moves: [] });
  assert.deepEqual(ps.map((p) => p.name + ':' + p.tint),
    ['Route 1:0', 'Route 2:1', 'Route 3:2', 'Route 4:3', 'Route 5:4', 'Route 6:5', 'Route 7:6', 'Route 8:7', 'Route 9:0', 'Route 10:1']);
});

// A page made without a colour (an older caller) or with one out of range prints gold, colour 0: never a class with no rule behind it.
test('route colours: a page with no colour, or one out of range, prints the first colour', () => {
  const base = RouteList.pages(mk())[0];
  const cls = (tint) => /^<section class="([^"]*)">/.exec(RouteList.pageHtml(Object.assign({}, base, { tint }), (s) => s))[1];
  assert.equal(cls(7), 'rl-page rl-tint-7');
  assert.equal(cls(3), 'rl-page rl-tint-3');
  for (const bad of [undefined, null, 8, -1, 'x']) assert.equal(cls(bad), 'rl-page rl-tint-0', String(bad));
});

// Each colour's two rules: the band (its pale tint) with its edge, and the name bars (the paler tint). They come AFTER the plain band
// and name bar rules: the same weight, so the later one wins; before them, every band and bar would print plain white. No ninth one.
test('route colours: each colour has its band, edge and name bar rules, after the plain ones', () => {
  const css = RouteList.css;
  const rule = (sel) => { const at = css.indexOf(sel + ' {'); assert.ok(at >= 0, 'a rule for ' + sel); return css.slice(at, css.indexOf('}', at)); };
  PALETTE.forEach(([name, edge, band, bar], i) => {
    assert.match(rule('.rl-tint-' + i + ' th.rl-pagehead'), new RegExp('background: ' + band + ';'), name);
    assert.match(rule('.rl-tint-' + i + ' th.rl-pagehead'), new RegExp('border-left-color: ' + edge + ';'), name);
    assert.match(rule('.rl-tint-' + i + ' .rl-sitehead'), new RegExp('background: ' + bar + ';'), name);
  });
  assert.ok(css.indexOf('.rl-tint-0 th.rl-pagehead {') > css.indexOf('.rl-table th.rl-pagehead {'), 'the band colours come after the plain band');
  assert.ok(css.indexOf('.rl-tint-0 .rl-sitehead {') > css.indexOf('\n.rl-sitehead {'), 'the name bar colours come after the plain name bar');
  assert.ok(!css.includes('.rl-tint-8'), 'eight colours, no more');
  assert.deepEqual(RouteList.TINTS.map((c) => [c.name, c.edge, c.band, c.bar]), PALETTE);
});

// "Not bold and eating printer ink". By hand, a plain conversion to grey (0.299 R + 0.587 G + 0.114 B) and to ink (how much cyan,
// magenta and yellow: 300% for black, 0 for white). The old solid gold band #f2b705: grey 0.299 x 242 + 0.587 x 183 + 0.114 x 5 =
// 72.4 + 107.4 + 0.6 = 180; ink (13 + 72 + 250) / 255 = 131%. The pale bands: gold #fbe7a8 grey 75.0 + 135.6 + 19.2 = 230, ink (4 + 24 +
// 87) / 255 = 45%; blue #d2e2fb 62.8 + 132.7 + 28.6 = 224, ink (45 + 29 + 4) / 255 = 31%; green 227 / 40%; rose 223 / 35%; purple
// 224 / 29%; orange 227 / 39%; teal 227 / 35%; slate 226 / 33%. Every band at least 220 grey and at most 45% ink (a third of the old
// band's); every name bar paler than its band (240-242); every edge far darker (102-161), so the stripe is what still differs in black
// and white. Eight different bands.
test('route colours: every band pale, a third of the old gold band\'s ink at most; every name bar paler; every edge strong', () => {
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const grey = (h) => { const [r, g, b] = rgb(h); return 0.299 * r + 0.587 * g + 0.114 * b; };
  const ink = (h) => rgb(h).reduce((a, v) => a + (255 - v), 0) / 255 * 100;
  assert.equal(Math.round(grey('#f2b705')), 180);
  assert.equal(Math.round(ink('#f2b705')), 131);
  for (const c of RouteList.TINTS) {
    assert.ok(grey(c.band) >= 220, c.name + ' band grey ' + grey(c.band));
    assert.ok(ink(c.band) <= 45.5, c.name + ' band ink ' + ink(c.band));
    assert.ok(grey(c.bar) > grey(c.band), c.name + ' bar paler than its band');
    assert.ok(grey(c.edge) <= 170, c.name + ' edge grey ' + grey(c.edge));
  }
  assert.equal(new Set(RouteList.TINTS.map((c) => c.band)).size, 8);
});

// Each warning line keeps its words and gains its mark, before the label. By hand on page N2: Alpha Court has a Priority walk
// (Front walk) and a heated one (Entry pad): one priority star, one heated square; no sand-only walk. Zeta Lot: no warning line,
// no mark. With Front walk striped (as the new-concrete test does): one sand-only square on its line.
test('page: each warning line keeps its words and gains its square', () => {
  const h = html(0);
  const [zeta, alpha] = h.split('class="rl-site"').slice(1);
  assert.ok(alpha.includes('<span class="rl-warn rl-heated"><span class="rl-chip rl-chip-heated"></span><span>Heated, check only:</span>'));
  assert.ok(alpha.includes('<span class="rl-warn rl-priority"><span class="rl-chip rl-chip-priority">★</span> <span>Priority:</span>'));
  assert.equal(count(alpha, 'class="rl-chip '), 2);
  assert.equal(count(zeta, 'rl-chip'), 0);
  const o = mk();
  o.zones.find((z) => z.id === 'Z1').new_concrete = true;
  const s = RouteList.pageHtml(RouteList.pages(o)[0], (x) => x);
  assert.ok(s.includes('<span class="rl-warn rl-nosalt"><span class="rl-chip rl-chip-nosalt"></span><span>Sand only, no salt:</span>'));
});

// New concrete (11/12/26): a striped walk carries the flag onto the list and prints "(sand only, no salt)" after its name;
// a plain walk never does. By hand on the Alpha Court fixture: stripe Front walk (Z1) and ONE of the two curb zones (Z3),
// so the walks are Entry pad (plain), Front walk (striped), Curbs item (striped: any zone in the item is enough). Two tags
// in all on that site; Zeta Lot's Lot walk is plain -> its page has none. The tag is a label, so it goes through the translator.
test('new concrete: a striped walk (and a curb item with one striped zone) prints (sand only, no salt); a plain walk does not', () => {
  const o = mk();
  o.zones.find((z) => z.id === 'Z1').new_concrete = true;
  o.zones.find((z) => z.id === 'Z3').new_concrete = true;
  const alpha = RouteList.pages(o)[0].sites[1];
  assert.deepEqual(alpha.walks.map((w) => [w.name, w.new_concrete]), [['Entry pad', false], ['Front walk', true], ['Curbs: clear 4 ft back (about 500 ft)', true]]);
  // One line per site (11/14/26): the striped walks are one "Sand only, no salt:" line at their site, in walk order.
  const h = RouteList.pageHtml(RouteList.pages(o)[0], (s) => s);
  assert.equal(count(h, 'Sand only, no salt:'), 1);
  // a zone name typed and marked; the curb item plain (a rule translates it); ", " between them
  assert.ok(h.includes('<span>Sand only, no salt:</span> <span data-no-es data-typed>Front walk</span>, <span>Curbs: clear 4 ft back (about 500 ft)</span>'));
  assert.ok(!h.split('class="rl-site"')[1].includes('Sand only'), 'Zeta Lot has no striped walk');
  assert.ok(RouteList.pageHtml(RouteList.pages(o)[0], (s) => String(s).toUpperCase()).includes('SAND ONLY, NO SALT:'));
  assert.equal(count(html(0), 'Sand only, no salt:'), 0); // the untouched fixture prints none (its materials text says 'Sand only.': data)
});

// Beta Yard has no zones: "No walks drawn yet." and still Done + Shoveled to tick (the crew clears the Whole site) = 2 boxes; no curb
// item -> no Curbs done. Each block carries its own labels (portrait, 12/1/26): every write-in label once PER SITE, so page N10 (one
// site) has each once and page N2 (two sites) twice.
test('page: a site with no walks says so and keeps Done and Shoveled; every block carries its own labels', () => {
  const h = html(1);
  assert.ok(h.includes('No walks drawn yet.'));
  assert.equal(count(h, 'class="rl-box"'), 2);
  assert.ok(h.includes('Beta Yard'));
  for (const [hh, n] of [[html(0), 2], [h, 1]]) {
    assert.equal(count(hh, 'Materials used'), 0);
    for (const w of ['Snow (in)', 'Ice melt (bags)', 'Sand (buckets)', 'In:', 'Out:', '>Bobcat<', '>Snowrator<']) assert.equal(count(hh, w), n, w);
  }
});

test('page: sites come in the page order (Zeta Lot before Alpha Court)', () => {
  const h = html(0);
  assert.ok(h.indexOf('Zeta Lot') < h.indexOf('Alpha Court'));
});

test('every label goes through the translator and no data does', () => {
  const up = (s) => String(s).toUpperCase();
  const h = html(0, up);
  for (const label of ['DATE:', 'LEAD', 'CREW:', 'MATERIALS:', 'NOTES:', 'IN:', 'OUT:', 'DONE', 'SHOVELED', 'CURBS DONE', 'PRIORITY:', 'HEATED, CHECK ONLY:',
    'SNOW (IN)', 'ICE MELT (BAGS)', 'SAND (BUCKETS)', 'MIN:', 'OPERATOR:', 'WALK-BEHIND BLOWER']) assert.ok(h.includes(label), label);
  // Bobcat, Snowrator and Sweepster are brand names: printed as typed, never through the translator.
  for (const brand of ['>Bobcat<', '>Snowrator<']) assert.ok(h.includes(brand), brand);
  assert.ok(html(1, up).includes('NO WALKS DRAWN YET.'));
  // data untouched
  for (const d of ['Alpha Court', 'Zeta Lot', '1 Main St', 'NO SALT: fresh concrete. Sand only.', 'Alex Lead', 'Bea Member, Cy Member', 'Entry pad', 'Front walk', 'Curbs: clear 4 ft back (about 500 ft)', 'Back &amp; forth']) assert.ok(h.includes(d), d);
  assert.ok(!h.includes('ALPHA COURT') && !h.includes('ALEX LEAD') && !h.includes('ENTRY PAD'));
  // and no English label is left outside the data: take the data out, nothing English remains
  const plain = html(1, up).replace(/<[^>]*>/g, ' ').replace('Beta Yard', ' ').replace(/N10/, ' ').replace(/Bobcat|Snowrator|Sweepster/g, ' ');
  assert.ok(!/Date|Lead|Crew|Materials|Notes|In:|Out:|walks|heated|Done|Treated|Curbs|Priority|Sand|Shoveled|Ice|Snow|Equipment|bags|buckets|Bucket|Snowblower|Plow|Box|Operator|Min:|Walk/.test(plain), plain);
});

// Ben's notes via Matt 11/28/26: the attachment words are gone, on every page, in English and through a translator.
test('route list: no attachment words anywhere (Snowblower, Bucket, Sweepster, Plow, Box)', () => {
  for (const h of [html(0), html(1), html(0, (x) => String(x).toUpperCase())]) for (const w of ['Snowblower', 'SNOWBLOWER', '>Bucket<', '>BUCKET<', 'Sweepster', 'Plow', '>Box<']) assert.equal(count(h, w), 0, w);
  assert.ok(html(0).includes('Walk-behind blower'), 'the Snowrator keeps its word');
});

// By hand: a site whose Bobcat unit text is " BC5, BT13 , bc5, BC7 " splits to BC5, BT13, BC7 (the repeat bc5 dropped): three skid steer
// lines (above). Its Snowrator text "1" is ONE unit: the name, the 1, the walk-behind blower; nothing is "#___".
test('route list: a site with three Bobcat units prints three skid steer lines', () => {
  const o = mk();
  o.sites[0].units = { bobcat: ' BC5, BT13 , bc5, BC7 ', snowrator: '1' };
  const p = RouteList.pages(o).find((x) => x.name === 'N2');
  const alpha = RouteList.pageHtml(p, (s) => s).split('class="rl-site"')[2];
  const { bobcat, snowrator } = machineCells(alpha);
  assert.deepEqual(cellLines(bobcat).filter((l) => l[0].includes('rl-skid')).map((l) => l[1]), ['Bobcat BC5 Min: Operator:', 'Bobcat BT13 Min: Operator:', 'Bobcat BC7 Min: Operator:']);
  assert.equal(count(bobcat, '>Operator:<'), 3);
  assert.ok(snowrator.startsWith('<div class="rl-eqline"><span class="rl-brand" data-no-es>Snowrator</span><span data-no-es>1</span> <span class="rl-pick">Walk-behind blower</span></div>'), snowrator);
  assert.equal(count(alpha, '#___'), 0);
});

// Everything from data is escaped, wherever it lands: route, site, address, materials, walk and crew names.
// Each value carries a < and an & that would read as markup if it went through raw.
test('page: every piece of data is escaped (route, site, address, materials, walk, crew)', () => {
  const o = {
    routes: [{ id: 'R1', name: 'N<2>&', site_ids: ['S1'] }],
    sites: [{ id: 'S1', name: 'Site <b>', address: '5 A&B St', materials_needed: 'NO <SALT> & sand', notes: 'n<1>', units: { bobcat: 'B<5>&', snowrator: 'S&<1>' } }],
    zones: [{ id: 'Z1', site_id: 'S1', type: 'sidewalk', name: 'Walk <1>', priority: true }], // priority: a plain walk is not listed (11/14/26)
    crew: [{ id: 'C1', name: 'Lee <x>' }, { id: 'C2', name: 'Kai & Co' }],
    moves: [{ id: 'M1', at: '2026-11-09T07:00:00Z', worker: 'C1', to_route: 'R1', role: 'lead' }, { id: 'M2', at: '2026-11-09T08:00:00Z', worker: 'C2', to_route: 'R1', role: 'member' }],
  };
  const h = RouteList.pageHtml(RouteList.pages(o)[0], (s) => s);
  for (const d of ['N&lt;2&gt;&amp;', 'Site &lt;b&gt;', '5 A&amp;B St', 'NO &lt;SALT&gt; &amp; sand', 'n&lt;1&gt;', 'Walk &lt;1&gt;', 'Lee &lt;x&gt;', 'Kai &amp; Co', 'B&lt;5&gt;&amp;', 'S&amp;&lt;1&gt;']) assert.ok(h.includes(d), d);
  assert.ok(!/<(2|SALT|1|x|5)>/.test(h) && !h.includes('Site <b>'), 'a data < became a tag');
});

test('css is a string of rules the view can scope', () => {
  assert.equal(typeof RouteList.css, 'string');
  assert.match(RouteList.css, /\.rl-page/);
  assert.match(RouteList.css, /break-after:\s*page/);
  assert.match(RouteList.css, /\.rl-site \{[^}]*break-inside:\s*avoid/); // a site's block is never split across two pages
});

// Portrait (Matt 12/1/26: "maybe we should go back to portrait mode instead of landscape"). The @page rule is the very FIRST thing in
// the css: the view's scopeCss (lib/shiftlogui.js) leaves an @-rule alone only at the start, anywhere later it is mangled into
// '#printsheets @page' and the size is lost without a word. Nothing says landscape any more.
test('css: portrait Letter, the @page rule first', () => {
  assert.match(RouteList.css, /^@page \{ size: letter portrait; margin: 0\.5in; \}/);
  assert.ok(!/landscape/.test(RouteList.css));
});

// Spanish everywhere, Ship 2: the typed-words layer (lib/estyped.js) shows the Spanish of exactly the typed lines. Page N2 worked by
// hand: Zeta Lot has no materials, blank notes and only a plain walk -> nothing marked. Alpha Court: its materials, its notes,
// "Front walk" (Priority) and "Entry pad" (Heated) -> 4 marks; the curb item is the app's own words -> not marked. Never marked:
// a site name (Alpha Court, Zeta Lot), the address (1 Main St), a unit (BC5).
// Route list polish (Matt 11/26/26, "Route + site names both ways"): the route and site names are NOT typed lines (a typed line
// replaces its text); each gets a "Spanish beside" span instead (data-typed-beside = the name as typed, empty in the HTML), and
// the name itself prints as typed after it. Page N2 by hand: the route N2 first (the heading), then the sites in route order,
// Zeta Lot then Alpha Court -> beside sources ['N2', 'Zeta Lot', 'Alpha Court']. The 4 typed lines are unchanged.
test('typed words: a route list marks exactly the typed lines, never an address, a unit or the curb item', () => {
  const h = html(0);
  // a typed line's mark is the bare attribute data-typed (never data-typed-beside)
  const marked = [...h.matchAll(/<(?:b|span)[^>]*\bdata-typed(?![-\w])[^>]*>([^<]*)</g)].map((m) => m[1]);
  assert.deepEqual(marked, ['NO SALT: fresh concrete. Sand only.', 'Front walk', 'Entry pad', 'Gate code on &lt;post&gt;' + NL + 'Back &amp; forth']);
  assert.equal(count(h, ' data-typed>'), 4);
  // every mark is also data-no-es (the app's own Spanish pass never touches a person's words)
  assert.equal(count(h, 'data-no-es data-typed>'), 4);
  for (const never of ['Alpha Court', 'Zeta Lot', '1 Main St', 'BC5', 'Curbs: clear']) assert.ok(!marked.some((t) => t.includes(never)), never);
  // the names: one beside span each, in page order, data-no-es and empty, the name as typed right after it
  const beside = [...h.matchAll(/<(b|span) class="rl-es" data-no-es data-typed-beside="([^"]*)"><\/\1><\1 class="rl-en" data-no-es>([^<]*)<\/\1>/g)];
  assert.deepEqual(beside.map((m) => m[2]), ['N2', 'Zeta Lot', 'Alpha Court']);
  assert.deepEqual(beside.map((m) => m[3]), ['N2', 'Zeta Lot', 'Alpha Court']);
  assert.equal(count(h, 'data-typed-beside='), 3);
  // never beside an address, a unit, a person or a walk
  for (const never of ['1 Main St', 'BC5', 'Alex Lead', 'Front walk']) assert.ok(!h.includes('data-typed-beside="' + never), never);
  // the site name keeps its bold look when nothing is beside it, and goes small and grey when the Spanish is there
  assert.match(RouteList.css, /\.rl-es:not\(:empty\) \+ \.rl-en \{[^}]*font-size: 10\.5px[^}]*color: #333[^}]*font-weight: normal/);
});

// The paper (portrait, Matt 12/1/26). In: and Out: get an inch each to write a time straight (96 CSS px = 1 in on paper), Snow, Ice
// melt and Sand half an inch (48 px); a label never parts from its blank (a line that runs out of room wraps between fields). A rule
// runs between the Bobcat and the Snowrator, the Bobcat three fifths of the line (its one line holds a unit, Min: and Operator:), the
// Snowrator two; the blank after Operator: is a real line (a bordered, fixed-height span); a word to circle never splits.
test('css: an inch for each time, a rule between the machines, real blanks to write on', () => {
  const css = RouteList.css;
  const rule = (sel) => { const at = css.indexOf(sel + ' {'); assert.ok(at >= 0, 'a rule for ' + sel); return css.slice(at, css.indexOf('}', at)); };
  assert.ok(Number(/width: (\d+)px/.exec(rule('.rl-time'))[1]) >= 96, 'an inch for a time');
  assert.ok(Number(/width: (\d+)px/.exec(rule('.rl-num-blank'))[1]) >= 48, 'half an inch for a number');
  assert.match(rule('.rl-blank'), /border-bottom: 1px solid #000/);
  assert.match(rule('.rl-field'), /white-space: nowrap/);
  assert.match(rule('.rl-bobcat'), /flex: 3 1 0/);
  assert.match(rule('.rl-snowrator'), /flex: 2 1 0/);
  assert.match(rule('.rl-snowrator'), /border-left: 1px solid #000/);
  assert.match(rule('.rl-line'), /border-bottom: 1px solid #000/);
  assert.match(rule('.rl-line'), /height: \d+px/);
  assert.match(rule('.rl-pick'), /white-space: nowrap/);
});

// Heat off (12/23/26). By hand: Alpha Court's heat is off. The phone hands the route list the crew's zones (CrewShiftLog.crewZones),
// where Entry pad comes back as a sidewalk marked heat_off, so it leaves "Heated, check only:" (no other heated walk: the line is gone)
// and is named on "Heat is off, clear and treat:", with a square in the map's sidewalk colour #1c6fb0 and the black edge. Priority and
// Sand only lines are as before: Front walk is priority; Entry pad is new concrete here, so it is on Sand only too.
test('page: a heat-off walk is on "Heat is off, clear and treat:", not on "Heated, check only:"', () => {
  const Log = require('../lib/shiftlog.js');
  const w = mk();
  w.zones[1].new_concrete = true;
  w.sites[0].heat_off = true;
  w.sites[0].heat_off_at = '2026-11-09T01:30:00-09:00';
  w.zones = Log.crewZones(w.zones, w.sites);
  const alpha = RouteList.pages(w)[0].sites[1];
  assert.deepEqual(alpha.walks[0], { name: 'Entry pad', heated: false, priority: false, new_concrete: true, curbs: false, heat_off: true });
  const h = RouteList.pageHtml(RouteList.pages(w)[0]);
  assert.ok(h.includes('<span class="rl-warn rl-heatoff"><span class="rl-chip rl-chip-heatoff"></span><span>Heat is off, clear and treat:</span> <span data-no-es data-typed>Entry pad</span></span>'));
  assert.ok(!h.includes('Heated, check only:'));
  assert.ok(h.includes('<span>Priority:</span> <span data-no-es data-typed>Front walk</span>'));
  assert.ok(h.includes('<span>Sand only, no salt:</span> <span data-no-es data-typed>Entry pad</span>'));
  const css = RouteList.css, at = css.indexOf('.rl-chip-heatoff {');
  assert.ok(at >= 0, 'a rule for .rl-chip-heatoff');
  assert.match(css.slice(at, css.indexOf('}', at)), /background: #1c6fb0/);
});
