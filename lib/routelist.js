// Print route lists (Matt, 11/10/26): one page per live route, the PLAN on paper, never the log.
// The dispatcher needs something to hand a 3 AM crew that is not in the app yet. Pure: data in, data and
// HTML out; no DOM, no clock, no network. The phone's Print view (lib/shiftlogui.js openRouteLists) puts
// the pages in the same overlay Print sheets uses.
//
// pages(o) -> [{ route_id, name, lead, members, sites: [{ id, name, address, materials, notes, units: { bobcat, snowrator },
//                walks: [{ name, heated, priority }] }] }]      o = { routes, sites, zones, crew, moves }
// pageHtml(page, t) -> string. t translates a LABEL (identity in English); everything that came from
// data is escaped and sits under data-no-es, so the app's Spanish pass never touches it.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./shiftlog'), require('./board'), require('./machinepick'));
  // index.html loads lib/machinepick.js BEFORE this file, so the page has SnowMachinePick when this factory runs.
  else root.SnowRouteList = factory(root.CrewShiftLog, root.CrewBoard, root.SnowMachinePick);
})(this, function (Log, Board, MachinePick) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function text(v) { return String(v == null ? '' : v).trim(); }

  // The same order the Routes tab and the Board list live routes in (lib/app.js renderRoutes,
  // lib/boardui.js liveRoutes): by name, digits compared as numbers, so N2 comes before N10.
  function liveRoutes(routes) {
    return (routes || []).filter(function (r) { return r && !r.archived; })
      .sort(function (a, b) { return String(a.name).localeCompare(String(b.name), undefined, { numeric: true }); });
  }

  // Route colours (Matt 12/1/26: "can we get each route to have a slightly different color? Or a different color, but not bold and
  // eating printer ink."). Each route gets a PALE band behind its name with a strong edge down its left, and a paler tint of the
  // same colour on every site's name bar; the solid gold band (three to four times the ink of a pale one) is gone. A route takes its colour from its
  // place among the live routes, the order the Routes tab, the Board and this print use, so routes side by side in a stack never
  // share one, and it stays the same night to night until a route is added, archived or renamed ahead of it (route ids are random:
  // keyed to the id, eight colours over a dozen routes would put two neighbours on one colour by chance). Eight colours, picked
  // so neighbours differ in hue, then they repeat: the ninth route takes the first's. The route name always prints in words, so a
  // black-and-white print, where all eight bands are the same very light grey, loses nothing.
  var TINTS = [
    { name: 'gold', edge: '#d9a400', band: '#fbe7a8', bar: '#fdf3d3' },
    { name: 'blue', edge: '#2f6fdb', band: '#d2e2fb', bar: '#e9f1fd' },
    { name: 'green', edge: '#2f9a46', band: '#d3eed6', bar: '#eaf7eb' },
    { name: 'rose', edge: '#d0435b', band: '#f8d3d9', bar: '#fcebee' },
    { name: 'purple', edge: '#7a4fc6', band: '#e4d9f6', bar: '#f2ecfb' },
    { name: 'orange', edge: '#e2720f', band: '#fcdcc2', bar: '#feeee1' },
    { name: 'teal', edge: '#138f8a', band: '#cdecea', bar: '#e7f6f5' },
    { name: 'slate', edge: '#5b6878', band: '#dfe3e8', bar: '#f0f2f5' }
  ];
  function tintOf(p) { var k = Number(p && p.tint); return k >= 0 && k < TINTS.length ? Math.floor(k) : 0; }

  // o: { routes, sites, zones, crew, moves, only }. o.only = the route ids to print: [] prints nothing; null or left out prints every live
  // route; a list prints those live routes in liveRoutes' order (its own order and any id that is not a live route are ignored). It is
  // applied AFTER the colours are given out, so a route keeps the colour of its place among ALL live routes (Matt 12/8/26).
  function pages(o) {
    o = o || {};
    var routes = liveRoutes(o.routes), sitesById = {}, zonesById = {}, pool = {};
    (o.sites || []).forEach(function (s) { sitesById[s.id] = s; });
    (o.zones || []).forEach(function (z) { zonesById[z.id] = z; });
    // The Board's pool: a card still waiting for Matt's Add to crew is not crew (lib/boardui.js pool).
    (o.crew || []).forEach(function (c) { if (c.pending !== true) pool[c.id] = c; });
    var board = Board.boardFrom(o.moves, routes, pool);
    function nameOf(id) { return pool[id] ? pool[id].name : null; }

    // Colours come from the place among ALL live routes; o.only (the routes the posted Board crews) is applied after, so a page keeps its colour.
    var built = routes.map(function (r, i) {
      var slot = board.routes[r.id] || { lead: null, members: [] };
      var sites = [];
      (r.site_ids || []).forEach(function (id) {
        var s = sitesById[id];
        if (!s || s.archived) return;
        var walks = Log.walksFor(s.id, o.zones);
        // Whole site is the Storm tab's stand-in for a site with nothing drawn: on paper that is "no walks".
        if (walks.length === 1 && walks[0].zone_id === 'whole') walks = [];
        sites.push({
          id: s.id, name: s.name, address: text(s.address), materials: text(s.materials_needed),
          notes: String(s.notes == null ? '' : s.notes),
          // The Sites editor's unit numbers, for the Equipment column (route sheet columns, Matt 11/19/26).
          units: { bobcat: text((s.units || {}).bobcat), snowrator: text((s.units || {}).snowrator) },
          walks: walks.map(function (w) {
            var z = zonesById[w.zone_id]; // a curb item has no zone of its own: no star
            var out = { name: w.name, heated: w.type === 'heated', priority: !!(z && z.priority), new_concrete: w.new_concrete === true,
              curbs: /^curbs-\d+$/.test(String(w.zone_id)) };
            if (w.heat_off === true) out.heat_off = true; // a heated walk worked as a sidewalk (12/23/26)
            return out;
          })
        });
      });
      return { route_id: r.id, name: r.name, lead: slot.lead ? nameOf(slot.lead) : null,
        members: slot.members.map(nameOf).filter(function (n) { return n; }), sites: sites, tint: i % TINTS.length };
    });
    if (!Array.isArray(o.only)) return built;
    return built.filter(function (p) { return o.only.indexOf(p.route_id) >= 0; });
  }

  var BLANK = '____________________';

  function dataSpan(s) { return '<span data-no-es>' + esc(s) + '</span>'; }

  function crewHtml(p, t) {
    if (!p.lead && !p.members.length) {
      return '<div class="rl-crew"><b>' + esc(t('Lead')) + '</b>: <span>' + BLANK + '</span></div>' +
        '<div class="rl-crew"><b>' + esc(t('Crew:')) + '</b> <span>' + BLANK + ' ' + BLANK + '</span></div>';
    }
    return (p.lead ? '<div class="rl-crew"><b>' + esc(t('Lead')) + '</b>: ' + dataSpan(p.lead) + '</div>' : '') +
      (p.members.length ? '<div class="rl-crew"><b>' + esc(t('Crew:')) + '</b> ' + dataSpan(p.members.join(', ')) + '</div>' : '');
  }

  // What a site prints (the history): one line per site on one page per route (Matt 11/14/26: 32 pages was far too much); Shoveled,
  // Ice melt (bags), Sand (buckets) and the machines (route sheet columns, 11/19/26: Treated and Materials used went then); Snow (in)
  // and Bobcat / Snowrator apart (11/28/26); since 12/1/26 a BLOCK per site on portrait paper (siteHtml, below). Plain walks are not
  // listed; a walk is named only when it needs a word.
  function walkName(w) { return w.curbs ? '<span>' + esc(w.name) + '</span>' : '<span data-no-es data-typed>' + esc(w.name) + '</span>'; }
  // Route list polish (Matt 11/26/26): each warning line keeps its words and gains its mark before them: a square in the map's
  // colour (heated red, sand-only lime, each with a black edge) or the Priority star in gold. The words stay, so a
  // black-and-white print loses nothing.
  var MARK = { 'rl-priority': '<span class="rl-chip rl-chip-priority">★</span> ', 'rl-heated': '<span class="rl-chip rl-chip-heated"></span>', 'rl-heatoff': '<span class="rl-chip rl-chip-heatoff"></span>',
    'rl-nosalt': '<span class="rl-chip rl-chip-nosalt"></span>' };
  function walkLine(cls, label, walks, t) {
    if (!walks.length) return '';
    return '<span class="rl-warn ' + cls + '">' + (MARK[cls] || '') + '<span>' + esc(t(label)) + '</span> ' + walks.map(walkName).join(', ') + '</span>';
  }
  // Route list polish (Matt 11/26/26, "Route + site names both ways"): a route or site name prints in Spanish with the name as
  // typed small beside it. The first element is the typed-words layer's "Spanish beside" (lib/estyped.js, data-typed-beside =
  // the name as typed): it holds the Spanish, or nothing (an English print, no Spanish yet, or Google left the name alone, so
  // the name prints once). The second is the name as typed, always printed; the css shrinks it only when the Spanish is there.
  function bothWays(tag, name) {
    return '<' + tag + ' class="rl-es" data-no-es data-typed-beside="' + esc(name) + '"></' + tag + '>' +
      '<' + tag + ' class="rl-en" data-no-es>' + esc(name) + '</' + tag + '>';
  }
  function names(walks, keep) { return walks.filter(keep); }
  function hasCurbs(s) { return s.walks.some(function (w) { return w.curbs; }); }
  var BOX = '<span class="rl-box"></span>';

  // The Equipment cell (Matt, 11/19/26): words the crew CIRCLES, not a blank, so billing gets the same words every night.
  // The Bobcat's attachment words are GONE (Matt 11/28/26, Ben's notes: Snowblower, Bucket and Sweepster bill at the same rate), an operator for the Bobcat and the
  // Snowrator, and the walk-behind blower (it travels with the crew: no operator). Bobcat, Snowrator and Sweepster are
  // brand names: printed as typed under data-no-es. A unit comes from the site (the Sites editor); a blank one is #___.
  var BRANDS = { Bobcat: 1, Snowrator: 1, Sweepster: 1 };
  function word(w, t) {
    return BRANDS[w] ? '<span class="rl-pick" data-no-es>' + esc(w) + '</span>' : '<span class="rl-pick">' + esc(t(w)) + '</span>';
  }
  // One unit prints as before; blank prints #___. Several ("BC5, BT13, BC7", split by SnowMachinePick.splitUnits) print each as a
  // word to circle, joined by " · ".
  function unit(u) {
    var us = MachinePick.splitUnits(u);
    if (us.length > 1) return us.map(function (x) { return '<span class="rl-pick" data-no-es>' + esc(x) + '</span>'; }).join(' · ');
    return us.length ? '<span data-no-es>' + esc(us[0]) + '</span>' : '<span>#___</span>';
  }
  // The machine lines (Matt 11/28/26, Ben's notes: "separating all the equipment for the skid steers"; asked what each Bobcat's line holds he
  // chose "Unit + operator + minutes"): EACH Bobcat unit at the site gets its own line, the unit, a short Min: blank, then Operator: with a
  // blank that takes the rest. No unit typed -> one #___ line. The Snowrator keeps two lines: its unit and the walk-behind blower to circle,
  // then Operator: over a ruled blank. Portrait (Matt 12/1/26): the two sit side by side under the site, the Bobcat three fifths of the
  // block (its one line holds a unit, Min: and Operator:), the Snowrator two.
  // A blank is a span or div with a bottom border, never a run of underscores (those wrap).
  function operatorLine(t) { return '<div class="rl-eqline rl-oplabel"><span>' + esc(t('Operator:')) + '</span><span class="rl-line"></span></div>'; }
  // The machine's name before its unit, as the Storm tab writes it (CrewShiftLog.machineName): a unit typed as "Snowrator 2" already
  // says it, so the line reads "Snowrator 2", never "Snowrator Snowrator 2". A brand name: printed as typed under data-no-es.
  function brand(b, units) {
    var us = MachinePick.splitUnits(units);
    if (us.length && us.every(function (u) { return u.toLowerCase().indexOf(b.toLowerCase()) === 0; })) return '';
    return '<span class="rl-brand" data-no-es>' + b + '</span>';
  }
  function skidUnit(x) { return x ? '<span data-no-es>' + esc(x) + '</span>' : '<span>#___</span>'; }
  function skidHtml(x, t) {
    return '<div class="rl-eqline rl-skid">' + brand('Bobcat', x) + skidUnit(x) +
      '<span class="rl-min"><span>' + esc(t('Min:')) + '</span><span class="rl-short"></span></span>' +
      '<span class="rl-operline"><span>' + esc(t('Operator:')) + '</span><span class="rl-fill"></span></span></div>';
  }
  function bobcatHtml(s, t) {
    var us = MachinePick.splitUnits((s.units || {}).bobcat);
    return (us.length ? us : ['']).map(function (x) { return skidHtml(x, t); }).join('');
  }
  function snowratorHtml(s, t) {
    return '<div class="rl-eqline">' + brand('Snowrator', (s.units || {}).snowrator) + unit((s.units || {}).snowrator) + ' ' +
      word('Walk-behind blower', t) + '</div>' + operatorLine(t);
  }

  // A label and the place to write or tick beside it. The label is the old column heading word for word, so its Spanish row is the
  // same one ("In:", "Snow (in)", "Ice melt (bags)"); nothing new to translate.
  function field(label, inner, t, cls) {
    return '<span class="rl-field' + (cls ? ' ' + cls : '') + '"><span>' + esc(t(label)) + '</span>' + inner + '</span>';
  }
  function blank(cls) { return '<span class="rl-blank ' + cls + '"></span>'; }

  // Portrait (Matt 12/1/26, after the crews wrote the In and Out times diagonally in a half-inch column: "maybe we should go back to
  // portrait mode", and "pull the notes down underneath for each site and not try to squeeze it into the bar"). A site is a BLOCK:
  //   the name bar: its number on the route, the name (both ways in Spanish), the address;
  //   Done, Shoveled, Curbs done (only where the site has a curb item), In and Out with an inch each to write a time straight;
  //   Snow (in), Ice melt (bags), Sand (buckets);
  //   the Bobcat lines and the Snowrator, side by side;
  //   then the words: materials, the walks that need a word (Priority, Heated check only, Sand only no salt), the curb item, the notes.
  // Plain walks are not listed; a walk is named only when it needs a word.
  // Each walk its own span (Spanish everywhere, Ship 2): a zone name is typed (data-no-es + data-typed: lib/estyped.js shows its
  // Spanish); the curb item is the app's own words (a plain span: a rule translates it).
  function siteHtml(s, n, t) {
    var w = s.walks;
    var h = '<div class="rl-sitehead"><span class="rl-num">' + n + '</span> ' + bothWays('b', s.name) +
      (s.address ? ' <span class="rl-addr" data-no-es>' + esc(s.address) + '</span>' : '') + '</div>';
    // Done, then Shoveled at every site (a heated-only site can still have snow shoveled off it).
    h += '<div class="rl-writes">' + field('Done', BOX, t, 'rl-mark') + field('Shoveled', BOX, t, 'rl-mark') +
      (hasCurbs(s) ? field('Curbs done', BOX, t, 'rl-mark') : '') +
      field('In:', blank('rl-time'), t, 'rl-write') + field('Out:', blank('rl-time'), t, 'rl-write') + '</div>' +
      '<div class="rl-writes">' + field('Snow (in)', blank('rl-num-blank'), t, 'rl-write rl-snow') +
      field('Ice melt (bags)', blank('rl-num-blank'), t, 'rl-write rl-amount') +
      field('Sand (buckets)', blank('rl-num-blank'), t, 'rl-write rl-amount') + '</div>' +
      '<div class="rl-machines"><div class="rl-equip rl-bobcat">' + bobcatHtml(s, t) + '</div>' +
      '<div class="rl-equip rl-snowrator">' + snowratorHtml(s, t) + '</div></div>';
    var info = '';
    if (s.materials) info += '<span class="rl-materials"><b>' + esc(t('Materials:')) + '</b> <b data-no-es data-typed>' + esc(s.materials) + '</b></span>';
    if (w.length) {
      info += walkLine('rl-priority', 'Priority:', names(w, function (x) { return x.priority; }), t) +
        walkLine('rl-heated', 'Heated, check only:', names(w, function (x) { return x.heated; }), t) +
        walkLine('rl-heatoff', 'Heat is off, clear and treat:', names(w, function (x) { return x.heat_off; }), t) +
        walkLine('rl-nosalt', 'Sand only, no salt:', names(w, function (x) { return x.new_concrete; }), t);
      var curbs = names(w, function (x) { return x.curbs; });
      if (curbs.length) info += '<span class="rl-warn rl-curbs">' + curbs.map(walkName).join(' · ') + '</span>';
    } else {
      info += '<span class="rl-nowalks">' + esc(t('No walks drawn yet.')) + '</span>';
    }
    // The note's line breaks stay in its text (white-space: pre-line below), never <br> joins: the typed-words layer sets the
    // element's text, and would lose them.
    if (s.notes.trim()) info += '<span class="rl-notes"><b>' + esc(t('Notes:')) + '</b> <span data-no-es data-typed>' + esc(s.notes.trim()) + '</span></span>';
    if (info) h += '<div class="rl-info">' + info + '</div>';
    return '<tr class="rl-site"><td class="rl-block">' + h + '</td></tr>';
  }

  function pageHtml(p, t) {
    t = t || function (s) { return s; };
    // The route name, the Date blank and the crew are the table's thead: a browser repeats a thead on every printed page, so page 2
    // of a big route still says whose it is (final review, 11/19/26). Each site is one row of one cell, so a block never splits.
    return '<section class="rl-page rl-tint-' + tintOf(p) + '"><table class="rl-table"><thead><tr><th class="rl-pagehead">' +
      '<h1>' + bothWays('span', p.name) + '</h1>' +
      '<div class="rl-date"><b>' + esc(t('Date:')) + '</b> <span>' + BLANK + '</span></div>' + crewHtml(p, t) + '</th></tr>' +
      '</thead><tbody>' + p.sites.map(function (s, i) { return siteHtml(s, i + 1, t); }).join('') + '</tbody></table></section>';
  }

  // Under #printsheets by the view (scopeCss in lib/shiftlogui.js), so nothing restyles the app.
  // A page break after every route but the last; the box is a square to tick.
  // PORTRAIT Letter (Matt 12/1/26): on paper the page is 8.5 in - 1 in of margins = 7.5 in = 720 CSS px wide and 10 in = 960 px tall.
  // A typical 12-site route takes about two pages (Matt accepted that when he chose portrait). The @page rule comes FIRST: the view's
  // scopeCss (lib/shiftlogui.js) leaves an @-rule alone only at the very start; anywhere later it would be mangled into
  // '#printsheets @page' and the page size would be lost without a word.
  var css = '@page { size: letter portrait; margin: 0.5in; }\n' +
    '.rl-page { font-family: Arial, Helvetica, sans-serif; color: #000; background: #fff; padding: 4px 2px; break-after: page; page-break-after: always; }\n' +
    '.rl-page:last-child { break-after: auto; page-break-after: auto; }\n' +
    // One line where it fits: the route name beside the Date and crew (it repeats on every page).
    '.rl-page h1 { display: inline-block; font-size: 20px; margin: 0 18px 0 0; vertical-align: baseline; }\n' +
    '.rl-date, .rl-crew { display: inline-block; font-size: 13px; margin: 2px 18px 2px 0; }\n' +
    // Blocks a little apart (separate borders, 6 px between), each its own box.
    '.rl-table { width: 100%; border-collapse: separate; border-spacing: 0 6px; margin-top: 2px; font-size: 12px; line-height: 1.25; }\n' +
    '.rl-table th, .rl-table td { padding: 0; vertical-align: top; text-align: left; }\n' +
    // The heading cell is the route's pale band with its strong edge on the left (route colours, Matt 12/1/26; it was a solid Titan
    // gold band from 11/26/26), black lettering. Every colour here asks the browser to print it (print-color-adjust; Chrome reads the
    // -webkit- one): a print drops backgrounds otherwise. A printer that still drops them loses only the colour: every warning keeps
    // its words, and the route its name.
    '.rl-table th.rl-pagehead { width: auto; border: 0; border-left: 10px solid #000; padding: 3px 6px 4px 8px; font-weight: normal; color: #000; background: #fff; print-color-adjust: exact; -webkit-print-color-adjust: exact; }\n' +
    '.rl-es:not(:empty) + .rl-en { font-size: 10.5px; color: #333; font-weight: normal; margin-left: 5px; }\n' +
    '.rl-page h1 .rl-es:not(:empty) + .rl-en { font-size: 13px; }\n' +
    '.rl-site { break-inside: avoid; page-break-inside: avoid; }\n' +
    '.rl-block { border: 1px solid #000; }\n' +
    // The name bar: the paler tint of the route's colour (below; near-white in black and white), the site's number on the route first.
    '.rl-sitehead { font-size: 13.5px; padding: 2px 6px; background: #fff; border-bottom: 1px solid #000; print-color-adjust: exact; -webkit-print-color-adjust: exact; }\n' +
    '.rl-num { display: inline-block; min-width: 18px; font-weight: bold; }\n' +
    '.rl-addr { font-size: 11px; color: #333; margin-left: 4px; }\n' +
    // The lines to tick and write on: each label and its place stay together; a line that runs out of room wraps between fields.
    '.rl-writes { display: flex; flex-wrap: wrap; align-items: flex-end; column-gap: 18px; row-gap: 4px; padding: 5px 6px 0; }\n' +
    '.rl-field { display: inline-flex; align-items: flex-end; white-space: nowrap; }\n' +
    '.rl-field > span:first-child { margin-right: 4px; }\n' +
    '.rl-mark { align-items: center; }\n' +
    '.rl-blank { display: inline-block; height: 14px; border-bottom: 1px solid #000; }\n' +
    '.rl-time { width: 96px; }\n' +       // 1 in: a time written straight, never diagonal
    '.rl-num-blank { width: 48px; }\n' +  // 0.5 in: a number of inches, bags or buckets
    // Bobcat lines on the left half, the Snowrator on the right; a thin rule between them.
    '.rl-machines { display: flex; padding: 4px 6px 0; column-gap: 12px; }\n' +
    '.rl-equip { min-width: 0; font-size: 11.5px; }\n' +
    '.rl-bobcat { flex: 3 1 0; }\n' +
    '.rl-snowrator { flex: 2 1 0; border-left: 1px solid #000; padding-left: 10px; }\n' +
    '.rl-eqline { margin-top: 3px; }\n' +
    '.rl-brand { font-weight: bold; margin-right: 4px; }\n' +
    '.rl-skid, .rl-oplabel { display: flex; align-items: flex-end; white-space: nowrap; }\n' +
    '.rl-min { display: inline-flex; align-items: flex-end; margin-left: 8px; }\n' +
    '.rl-short { display: inline-block; width: 40px; height: 12px; margin-left: 3px; border-bottom: 1px solid #000; }\n' +
    '.rl-operline { display: inline-flex; align-items: flex-end; flex: 1; margin-left: 8px; }\n' +
    '.rl-fill { flex: 1; min-width: 60px; height: 12px; margin-left: 3px; border-bottom: 1px solid #000; }\n' +
    '.rl-line { flex: 1; min-width: 60px; height: 12px; margin-left: 3px; border-bottom: 1px solid #000; }\n' +
    '.rl-pick { white-space: nowrap; }\n' + // a word to circle never splits across two lines
    '.rl-box { display: inline-block; width: 14px; height: 14px; border: 2px solid #000; vertical-align: middle; }\n' +
    // The words under the block (Matt 12/1/26: "pull the notes down underneath"): run on, the notes on their own line.
    '.rl-info { font-size: 11px; padding: 4px 6px 4px; }\n' +
    '.rl-info > span { margin-right: 10px; }\n' +
    '.rl-materials { font-weight: bold; }\n' +
    '.rl-notes { display: block; margin-top: 2px; }\n' +
    '.rl-notes [data-typed] { white-space: pre-line; }\n' +
    '.rl-nowalks { font-style: italic; }\n' +
    // A warning's mark: a 9 px square with a black edge (still a square in black and white) in the map's colour; Priority's is
    // the star itself, gold with a thin black edge.
    '.rl-chip { display: inline-block; width: 9px; height: 9px; border: 1px solid #000; margin-right: 3px; vertical-align: -1px; print-color-adjust: exact; -webkit-print-color-adjust: exact; }\n' +
    '.rl-chip-heated { background: #d62828; }\n' +
    '.rl-chip-heatoff { background: #1c6fb0; }\n' +
    '.rl-chip-nosalt { background: #b5e61d; }\n' +
    '.rl-chip-priority { width: auto; height: auto; border: 0; margin-right: 0; vertical-align: baseline; color: #f2b705; -webkit-text-stroke: 0.6px #000; print-color-adjust: exact; -webkit-print-color-adjust: exact; }\n' +
    // Each route's colours, after the plain rules so they win: the band and its edge, the name bars.
    TINTS.map(function (c, i) {
      return '.rl-tint-' + i + ' th.rl-pagehead { background: ' + c.band + '; border-left-color: ' + c.edge + '; }\n' +
        '.rl-tint-' + i + ' .rl-sitehead { background: ' + c.bar + '; }\n';
    }).join('');

  return { pages: pages, pageHtml: pageHtml, css: css, TINTS: TINTS };
});
