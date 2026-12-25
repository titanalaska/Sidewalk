// Sidewalk snow app -- site maps, crew view. One site's zones over live aerial
// imagery. MapLibre is loaded on first use, not on every page load: it is
// ~900 KB and most opens of the app never look at a map.
//
// Zones never depend on the imagery. They are a GeoJSON source over a plain
// background; the photo tiles are underneath and may fail on their own.
//
// Points is lib/points.js (SnowPoints), the file the server shares byte for byte: in node
// it is required, in the page it is the global, loaded before this file (index.html).
var SnowMap = (function (Points) {
  'use strict';
  var ESRI = 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
  var MOA = 'https://www.ancgis.com/arcgis/rest/services/imagery_public/Photo_2024/MapServer/tile/{z}/{y}/{x}';
  var ANCHORAGE = [-149.9003, 61.2181]; // first open of an undrawn site: Matt pans from here, then Save view
  var MOA_BOUNDS = [-150.09, 60.85, -149.04, 61.47]; // Bootprint's, so MOA is never asked for tiles it can't have
  // Bootprint's colours (Matt, 10/4/26): what he traces there looks the same here.
  // Hand work is the sidewalk crew's lot rows, curbs and pullouts; storage only
  // shows the Bobcat operator where snow goes. Parking lots are the plow crew's
  // and are not a type here. Key order is the legend's order.
  var TYPES = {
    sidewalk: { color: '#1c6fb0', label: 'Sidewalk' },
    hand: { color: '#d98c00', label: 'Clear 4 ft back' }, // Matt, 11/12/26: said what to do, not a category (was 'Hand work'); 4 = CURB_ROLLUP.widthFt
    heated: { color: '#d62828', label: 'Heated: check only, no melt' },
    storage: { color: '#7d5ba6', label: 'Snow storage' },
    no_touch: { color: '#e0218a', label: 'Do not touch' },
  };

  // MapLibre 5 fires NO error for a 404 raster tile (sparse sources 404 by
  // design), so the map can't tell us the photo is missing. Ask the servers:
  // fetch the one tile under the site's centre from each source.
  function tileUrl(tpl, lng, lat, z) {
    var n = Math.pow(2, z), r = lat * Math.PI / 180;
    var x = Math.floor((lng + 180) / 360 * n);
    var y = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n);
    return tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  }
  function fetchOk(u) {
    return fetch(u, { cache: 'force-cache' }).then(function (r) { return r.ok; }, function () { return false; });
  }
  function probePhotos(c, zoom) {
    var moaCovers = c.lng >= MOA_BOUNDS[0] && c.lng <= MOA_BOUNDS[2] && c.lat >= MOA_BOUNDS[1] && c.lat <= MOA_BOUNDS[3];
    return Promise.all([
      fetchOk(tileUrl(ESRI, c.lng, c.lat, Math.min(19, Math.round(zoom)))),
      moaCovers ? fetchOk(tileUrl(MOA, c.lng, c.lat, Math.max(13, Math.min(21, Math.round(zoom))))) : Promise.resolve(false),
    ]).then(function (r) { return { esriOk: r[0], moaOk: r[1], moaCovers: moaCovers }; });
  }

  // Should the crew see "Aerial photo unavailable"?
  //   esriOk    -- Esri answered with a photo (Esri is the base layer, everywhere)
  //   moaOk     -- MOA answered with a photo (it sits on top where it has one)
  //   moaCovers -- the site is inside MOA's area at all
  // Matt, 10/1/26: warn only when NO photo loads at all. A blurrier Esri photo
  // is still a photo, and a banner that cries wolf gets ignored.
  function photoUnavailable(esriOk, moaOk, moaCovers) {
    return !esriOk && !(moaCovers && moaOk);
  }

  // The map file gets 45 s (12/10/26: the snow map sat as an empty box on the dispatcher's iPhone, and nothing ever ended
  // the wait). A failed ask, a file that "loads" with no library in it (a wifi sign-in page in its place) and the 45 s all
  // end the same way: the tag goes, its handlers are cut (a late answer changes nothing), and the next open asks afresh.
  // err.code says which, for the words on screen: 'download' (failed, or not the library) or 'slow' (the 45 s).
  // A second ask carries ?try=N: the browser hands a new tag for the SAME address the stuck ask it already has (seen in
  // Chromium, 12/10/26: Try again after the 45 s asked nothing at all). sw.js falls back to the shell's copy with
  // ignoreSearch, so with no signal the query does not matter.
  var LIB_WAIT = 45000, libTries = 0;
  var loading = null;
  function loadLib() {
    if (window.maplibregl) return Promise.resolve();
    if (loading) return loading;
    var css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = 'vendor/maplibre-gl.css';
    document.head.appendChild(css);
    loading = new Promise(function (res, rej) {
      var s = document.createElement('script');
      var timer = setTimeout(function () { fail(new Error('map library took too long'), 'slow'); }, LIB_WAIT);
      function fail(e, code) {   // the Error is made at each call: its words are for the console, never the screen
        clearTimeout(timer);
        s.onload = s.onerror = null;
        if (s.parentNode) s.parentNode.removeChild(s);
        loading = null;
        e.code = code;
        rej(e);
      }
      libTries++;
      s.src = 'vendor/maplibre-gl.js' + (libTries > 1 ? '?try=' + libTries : '');
      s.onload = function () {
        if (!window.maplibregl) return fail(new Error('map library did not load'), 'download');
        clearTimeout(timer);
        res();
      };
      s.onerror = function () { fail(new Error('map library did not load'), 'download'); };
      document.head.appendChild(s);
    });
    return loading;
  }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // Area-weighted centroid in the lng/lat plane (the priority star, the walk marks, the
  // forecast point when a ring is all there is). Since 10/9/26 it is lib/points.js's, the one
  // the server uses for a site's point, so the two never disagree; that one takes the corners
  // relative to the first (the old arithmetic here lost up to tens of metres on a small zone).
  function centroid(ring) { return Points.centroid(ring); }

  // done: { zoneId: true } for the zones that fade (doneIds); none named, none fade.
  // Paint order (Matt, 11/12/26: the orange overlapped the blue): MapLibre paints a source's features in array order, the last
  // on top, and a tap finds the topmost first. So storage at the bottom, then hand (orange), sidewalk (blue), heated, no_touch on top;
  // a type not in the list at the very bottom. Within a type the zones keep their order (the index breaks ties). The input is not sorted.
  var PAINT = ['storage', 'hand', 'sidewalk', 'heated', 'no_touch'];
  function paintRank(type) { return PAINT.indexOf(type); }
  function featureCollection(zones, done) {
    var ordered = zones.map(function (z, i) { return { z: z, i: i }; }).sort(function (a, b) {
      return paintRank(a.z.type) - paintRank(b.z.type) || a.i - b.i;
    }).map(function (x) { return x.z; });
    return { type: 'FeatureCollection', features: ordered.map(function (z) {
      return { type: 'Feature', properties: { id: z.id, type: z.type, done: !!(done && done[z.id]), new_concrete: z.new_concrete === true },
        geometry: { type: 'Polygon', coordinates: [z.ring.concat([z.ring[0]])] } };
    }) };
  }
  // Map taps (Matt, 10/19/26): a done zone fades -- its fill and outline go pale over the photo -- so what is left
  // stands out from across the lot. A problem keeps its full strength, with its "!". A fresh array per layer.
  function faded(dim, full) { return ['case', ['==', ['get', 'done'], true], dim, full]; }

  // The table as a paint expression: a feature's colour from its `type`, every type in
  // legend order, `fallback` for a feature with none. The zones' layers and the editor's
  // import preview both colour from this, so a type can never be missing from one of them.
  function typeColour(fallback) {
    var colour = ['match', ['get', 'type']];
    Object.keys(TYPES).forEach(function (k) { colour.push(k, TYPES[k].color); });
    colour.push(fallback);
    return colour;
  }

  // New concrete (Matt, 11/12/26): a zone marked new concrete takes lime stripes over its OWN colour, as a flag on any walk
  // and never a type. One 12 x 12 tile serves every type: a diagonal stripe 3 px wide, lime at 90%, clear between, so the
  // zone's colour shows through. Built from numbers (not a canvas) so node can check every pixel; handed to MapLibre when
  // the stripe layer asks for the image (styleimagemissing, as the plow map's hatch does).
  var NEW_CONCRETE_COLOUR = '#b5e61d';
  var NEW_CONCRETE_LABEL = 'New concrete: sand only, no salt';
  var NEW_CONCRETE_NOSALT = 'Sand only, no salt';
  var CONCRETE_TILE = 12, CONCRETE_RGBA = [181, 230, 29, 230]; // #b5e61d = (b5 181, e6 230, 1d 29), alpha 230 of 255
  function concreteStripes() {
    var n = CONCRETE_TILE, data = new Uint8ClampedArray(n * n * 4);
    for (var y = 0; y < n; y++) {
      for (var x = 0; x < n; x++) {
        if (((x - y) % n + n) % n <= 2) data.set(CONCRETE_RGBA, (y * n + x) * 4);
      }
    }
    return { width: n, height: n, data: data };
  }

  function legendHtml() {
    return Object.keys(TYPES).map(function (k) {
      return '<span><i style="background:' + TYPES[k].color + '"></i>' + esc(TYPES[k].label) + '</span>';
    }).join('') + '<span><i class="stripes"></i>' + esc(NEW_CONCRETE_LABEL) + '</span>';
  }

  // hasWalk: the Storm-tab card carries the walk slot, whose walkHtml already prints the new-concrete line: not twice.
  function sheetHtml(z, hasWalk) {
    var t = TYPES[z.type] || { label: z.type };
    // The zone's name and note are typed (Spanish everywhere, Ship 2): data-typed, so lib/estyped.js shows their Spanish; the
    // star stays outside the name's span.
    return '<h2>' + (z.priority ? '★ ' : '') + '<span data-no-es data-typed>' + esc(z.name) + '</span></h2>' +
      '<div><span class="swatch" style="background:' + (t.color || '#888') + '"></span>' + esc(t.label) + '</div>' +
      (z.priority ? '<div><b>Priority: do first</b></div>' : '') +
      (z.heat_off === true && !hasWalk ? '<div class="walk-heat">Heat is off: work it like a sidewalk</div>' : '') +
      (z.new_concrete === true && !hasWalk ? '<div class="walk-nosalt"><i class="stripes"></i>' + esc(NEW_CONCRETE_NOSALT) + '</div>' : '') +
      (z.note ? '<div data-no-es data-typed>' + esc(z.note) + '</div>' : '') +
      (z.area_sqft != null ? '<div class="muted">≈ ' + Math.round(z.area_sqft).toLocaleString('en-US') + ' sq ft</div>' : '');
  }

  // ---- map taps (Matt, 10/19/26): a crew member taps a zone on the map and marks it there ----
  // How far a tap reaches, in screen pixels each way: about a fingertip, so a 4-ft curb strip (8 px at zoom 18)
  // can be hit at all. More than one zone in reach: the card asks which.
  var REACH_PX = 20;
  // The "Which zone?" list: the zones right under the fingertip first (Matt: "Under the finger"), then the rest;
  // within each, smallest first, so a curb strip comes before the walk it runs along; then by name. A zone with
  // no area goes after those with one. `under` is the ids under the fingertip. A new list; `near` is untouched.
  function pickOrder(near, under) {
    var on = {};
    (under || []).forEach(function (id) { on[id] = true; });
    function area(z) { return typeof z.area_sqft === 'number' && isFinite(z.area_sqft) ? z.area_sqft : Infinity; }
    return near.slice().sort(function (a, b) {
      return (on[a.id] ? 0 : 1) - (on[b.id] ? 0 : 1) || (area(a) - area(b) || 0) || String(a.name).localeCompare(String(b.name));
    });
  }
  // The zones that fade: those whose mark is a tick (a curb line takes its Curbs item's), and only zones that are
  // walked at all -- a stray row on a zone retyped to storage or no touch never fades it. Log is CrewShiftLog.
  function doneIds(zones, states, Log) {
    var out = {};
    zones.forEach(function (z) {
      if (Log && Log.statesFor && !Log.statesFor(z.type).length) return;
      if (markFor(z, zones, states, Log) === '✓') out[z.id] = true;
    });
    return out;
  }
  // The zone card: the zone's own details and, when the page has asked for them (setCard: the Storm tab), a slot
  // under them for its walk's buttons, which the page fills. The slot is filled again whenever the walks change
  // (setStates), so the card always shows the newest tap.
  function showZone(map, z) {
    var sheet = map._snow.sheetEl;
    map._snow.sheetZone = z.id;
    sheet.innerHTML = sheetHtml(z, !!map._snow.card) + (map._snow.card ? '<div class="zonewalk" data-zonewalk="' + esc(z.id) + '"></div>' : '');
    sheet.hidden = false;
    refreshCard(map);
  }
  // A card left open while its zone changes kind (the site's heat switched, 12/23/26) takes the new heading. Everything above
  // the walk slot is written again; the slot itself stays, so a Problem note being typed survives.
  function cardHead(map, z) {
    var sheet = map._snow.sheetEl, slot = sheet.querySelector('[data-zonewalk]');
    if (!slot) { sheet.innerHTML = sheetHtml(z, false); return; }
    while (sheet.firstChild && sheet.firstChild !== slot) sheet.removeChild(sheet.firstChild);
    slot.insertAdjacentHTML('beforebegin', sheetHtml(z, true));
    refreshCard(map);
  }
  function refreshCard(map) {
    var s = map._snow, z = s.sheetZone && s.byId[s.sheetZone];
    if (!z || !s.card || s.sheetEl.hidden) return;
    var slot = s.sheetEl.querySelector('[data-zonewalk]');
    if (slot) s.card(z, slot);
  }
  // ---- walk on the map (Matt, 11/27/26: "there's no way to learn them to which one's which") ----
  // A walk row's Map button opens this map ON that walk: the view fitted to its corners, the walk outlined over every zone's own
  // line (white on a dark edge, the zones-focus layers), and its card open. A curb item is several curb lines: all of them.
  // The layers' filter: the features whose id is one of `ids` ([] = none). A fresh array every time.
  function focusFilter(ids) { return ['in', ['get', 'id'], ['literal', (ids || []).slice()]]; }
  // The box around the corners of the zones named in `ids`: [[west, south], [east, north]], or null when none of them is in `zones`.
  function focusBounds(zones, ids) {
    var want = {}, box = null;
    (ids || []).forEach(function (id) { want[id] = true; });
    (zones || []).forEach(function (z) {
      if (!want[z.id] || !Array.isArray(z.ring)) return;
      z.ring.forEach(function (p) {
        if (!box) box = [[p[0], p[1]], [p[0], p[1]]];
        box[0][0] = Math.min(box[0][0], p[0]); box[0][1] = Math.min(box[0][1], p[1]);
        box[1][0] = Math.max(box[1][0], p[0]); box[1][1] = Math.max(box[1][1], p[1]);
      });
    });
    return box;
  }
  // How the view frames the walk: 48 px clear on every side, and never closer than zoom 19 (at 61 N, 0.07 m a pixel), so a short
  // curb strip still shows the building beside it.
  var FOCUS_PAD = 48, FOCUS_MAX_ZOOM = 19;
  // The other walks while one is up (Matt's Q2, 11/27/26: "Outline + dim the others"). On this map a faded walk means DONE, so the
  // dim is not a fade: a walk still to do turns GREY, and a done walk keeps its done fade exactly, so the two never read alike.
  // The walk asked about is full strength, done or not (its tick says done).
  var DIM_FILL = '#808080', DIM_LINE = '#a0a0a0';
  // The zones' paint: with no walk up (ids empty) the map's own (a done zone fades), the very expressions open() starts with;
  // with one up, the same plus the walk full and the rest still to do grey. Fresh arrays every call.
  function zonePaint(ids) {
    if (!ids || !ids.length) {
      return { fillColor: typeColour('#888888'), fillOpacity: faded(0.12, 0.35), stripeOpacity: faded(0.3, 1), lineColor: typeColour('#888888'), lineOpacity: faded(0.4, 1) };
    }
    function on() { return ['in', ['get', 'id'], ['literal', ids.slice()]]; }
    function done() { return ['==', ['get', 'done'], true]; }
    return {
      fillColor: ['case', on(), typeColour('#888888'), done(), typeColour('#888888'), DIM_FILL],
      fillOpacity: ['case', on(), 0.35, done(), 0.12, 0.2],
      stripeOpacity: ['case', on(), 1, 0.3],
      lineColor: ['case', on(), typeColour('#888888'), done(), typeColour('#888888'), DIM_LINE],
      lineOpacity: ['case', on(), 1, done(), 0.4, 0.8],
    };
  }
  // The outline on these zones, and the others dimmed (none = no outline, the map's own paint), now or once the style is parsed.
  function outline(map, ids) {
    map._snow.focus = (ids || []).slice();
    whenStyled(map, 'focus', function () {
      var f = focusFilter(map._snow.focus), p = zonePaint(map._snow.focus);
      map.setFilter('zones-focus-edge', f);
      map.setFilter('zones-focus', f.slice());
      map.setPaintProperty('zones-fill', 'fill-color', p.fillColor);
      map.setPaintProperty('zones-fill', 'fill-opacity', p.fillOpacity);
      map.setPaintProperty('zones-new-concrete', 'fill-opacity', p.stripeOpacity);
      map.setPaintProperty('zones-line', 'line-color', p.lineColor);
      map.setPaintProperty('zones-line', 'line-opacity', p.lineOpacity);
    });
  }
  function lift(map) { if (map._snow.focus && map._snow.focus.length) outline(map, []); }
  // Open the map on a walk: `ids` are its zones. True when at least one is on this map (the view moved, the outline is on, its card
  // is open); false when none is (a kept copy without that zone yet: the page asks again once the server's outlines are in).
  // The view keeps the site's turn: MapLibre's fit turns the map back to north unless it is given the bearing.
  function focus(map, ids) {
    var want = {}, on;
    (ids || []).forEach(function (id) { want[id] = true; });
    on = map._snow.zones.filter(function (z) { return want[z.id]; });
    if (!on.length) return false;
    outline(map, on.map(function (z) { return z.id; }));
    var cam = map.cameraForBounds(focusBounds(on, map._snow.focus), { padding: FOCUS_PAD, maxZoom: FOCUS_MAX_ZOOM, bearing: map.getBearing() });
    if (cam) map.jumpTo(cam);
    showZone(map, on[0]);
    return true;
  }
  // A tap that opens another zone's card answers the list's question: the outline and the dim come off (a tap on an outlined zone
  // keeps them). So does a tap on the map away from every zone (onTap): the card stays, its buttons still to hand.
  function tapped(map, z) {
    if ((map._snow.focus || []).indexOf(z.id) === -1) lift(map);
    showZone(map, z);
  }

  // More than one zone in reach (a walk and the curb along it): one big button each, and the crew pick.
  function showPick(map, zones) {
    var sheet = map._snow.sheetEl;
    map._snow.sheetZone = null;
    sheet.innerHTML = '<h2>Which zone?</h2><div class="zonepick">' + zones.map(function (z) {
      var t = TYPES[z.type] || { label: z.type };
      return '<button type="button" data-pickzone="' + esc(z.id) + '"><span class="swatch" style="background:' + (t.color || '#888') + '"></span><span data-no-es data-typed>' + esc(z.name) + '</span></button>';
    }).join('') + '</div>';
    sheet.hidden = false;
  }
  // The page's walk buttons for the zone card: fn(zone, el) fills el. app.js sets it on maps opened from the Storm
  // tab only; every other map's card is the zone's details alone.
  function setCard(map, fn) { map._snow.card = fn; refreshCard(map); }
  function onTap(map, e) {
    var p = e.point, seen = {}, near = [];
    // Before the style is parsed there is no zones layer to ask (and asking for one logs an error): nothing to hit.
    if (!map.getLayer('zones-fill')) return;
    map.queryRenderedFeatures([[p.x - REACH_PX, p.y - REACH_PX], [p.x + REACH_PX, p.y + REACH_PX]], { layers: ['zones-fill'] }).forEach(function (f) {
      var z = map._snow.byId[f.properties.id];
      if (z && !seen[z.id]) { seen[z.id] = true; near.push(z); }
    });
    if (!near.length) { lift(map); return; }
    var under = map.queryRenderedFeatures(p, { layers: ['zones-fill'] }).map(function (f) { return f.properties.id; });
    var list = pickOrder(near, under);
    if (list.length === 1) tapped(map, list[0]); else showPick(map, list);
  }

  function drawStars(map, zones) {
    map._snow.byId = {};
    zones.forEach(function (z) { map._snow.byId[z.id] = z; });
    map._snow.stars.forEach(function (m) { m.remove(); });
    map._snow.stars = zones.filter(function (z) { return z.priority; }).map(function (z) {
      var el = document.createElement('div');
      el.className = 'zone-star'; el.textContent = '★'; el.title = 'Priority: ' + z.name;
      return new window.maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(centroid(z.ring)).addTo(map);
    });
  }
  // Walk marks (the Storm tab): a tick on a walk that is done, a bang on a problem.
  // The colours of the zones themselves (Matt's types) are not touched.
  var DONE = ['cleared', 'treated', 'checked'];
  function markOf(row) {
    var s = row && row.state;
    return DONE.indexOf(s) !== -1 ? '✓' : s === 'problem' ? '!' : '';
  }
  // A zone's mark: the row of the walk it is tapped under. A curb line is tapped as its site's
  // "Curbs" item (curb roll-up, Matt 10/8/26), so it takes that item's row; Log is CrewShiftLog
  // (null on a cut-off load: then every zone is looked up by its own id).
  function markFor(z, zones, states, Log) {
    var walkId = Log && Log.zoneWalkId ? Log.zoneWalkId(z.site_id, z.id, zones) : z.id;
    return markOf(states && states[z.site_id + '|' + walkId]);
  }
  // statesByZone: CrewShiftLog.walkStates, keyed 'siteId|zoneId'. A zone with no
  // row, or an undone one, gets no mark; a 'whole' walk has no zone, so none.
  function drawMarks(map, zones, states) {
    var Log = typeof CrewShiftLog !== 'undefined' ? CrewShiftLog : null;
    map._snow.marks.forEach(function (m) { m.remove(); });
    map._snow.marks = [];
    map._snow.done = doneIds(zones, states, Log);
    zones.forEach(function (z) {
      var t = markFor(z, zones, states, Log);
      if (!t) return;
      var el = document.createElement('div');
      el.className = 'zone-mark ' + (t === '!' ? 'bad' : 'done'); el.textContent = t; el.setAttribute('data-zone', z.id);
      el.title = (t === '!' ? 'Problem: ' : 'Done: ') + z.name;
      // Below the priority star, which sits on the same centroid.
      map._snow.marks.push(new window.maplibregl.Marker({ element: el, anchor: 'center', offset: [0, 30] }).setLngLat(centroid(z.ring)).addTo(map));
    });
  }
  // A new set of walk states (app.js markMap: the map opened from the Storm tab, and every redraw of the tab
  // after): the marks, which zones fade, and the open zone card.
  function setStates(map, zones, states) {
    map._snow.states = states || {};
    drawMarks(map, zones, map._snow.states);
    paintZones(map, false);
    refreshCard(map);
  }
  // MapLibre parses an inline style on the NEXT ANIMATION FRAME, and a page off screen
  // gets none (10/9/26, Fire Station #10: the phone's screen off, the app behind another,
  // the desktop pane's window hidden). open() still hands the map over after its 8 s
  // fallback, so a style write can meet a style that is not parsed yet: addSource,
  // setLayoutProperty and the like throw "Style is not done loading", and getSource is
  // undefined. fn runs now if the style is parsed, else once at the first styledata, which
  // the parse fires. The probe is the site's own zones source, which the parse puts there --
  // NOT isStyleLoaded(): that also waits for the photo tiles, and the photo may never come.
  // One pending fn per key (the newest wins: it reads the map's own state when it runs),
  // one listener for all of them. A map removed before the parse never fires it.
  function whenStyled(map, key, fn) {
    if (map.getSource('zones')) { fn(); return; }
    var p = map._snow.pending;
    if (!p) {
      p = map._snow.pending = {};
      map.once('styledata', function () {
        map._snow.pending = null;
        Object.keys(p).forEach(function (k) { whenStyled(map, k, p[k]); });
      });
    }
    p[key] = fn;
  }

  // After a save or archive: the same map, redrawn from the new zone list. The stars and
  // marks are page markers and go on now; the zones source takes the list when the style
  // is parsed (the parse builds that source from the list the map OPENED with, so a zone
  // saved before it would never show without this).
  function setZones(map, zones) {
    var s = map._snow, open = s.sheetZone, before = open && s.byId[open];
    s.zones = zones;
    drawStars(map, zones);
    var after = open && s.byId[open];
    if (before && after && !s.editing && !s.sheetEl.hidden && (before.type !== after.type || before.heat_off !== after.heat_off)) cardHead(map, after);
    drawMarks(map, zones, map._snow.states);
    paintZones(map, true);
  }
  // The zones source, from the zones the map draws and which of them are done. New states that fade nothing new
  // (most polls) leave it alone; new zones always go.
  function paintZones(map, force) {
    var key = Object.keys(map._snow.done || {}).sort().join(',');
    if (!force && key === map._snow.doneKey) return;
    map._snow.doneKey = key;
    whenStyled(map, 'zones', function () { map.getSource('zones').setData(featureCollection(map._snow.zones, map._snow.done)); });
  }

  // els: {map, legend, warn, sheet}. Resolves to the map as soon as it exists.
  async function open(els, site, zones) {
    await loadLib();
    var gl = window.maplibregl;
    var view = site.map || {};
    var paint = zonePaint([]); // the zones' own paint; a walk row's Map changes it while its walk is up (outline)
    // The zones are part of the starting style, not added on 'load': 'load'
    // waits for the photo tiles, and with no signal it may never come.
    var map = new gl.Map({
      container: els.map,
      center: view.center || (zones.length ? zones[0].ring[0] : ANCHORAGE),
      zoom: view.zoom || (zones.length ? 18 : 15),
      bearing: view.bearing || 0, // Matt may turn a site so its main entrance faces him; the crew open it the same way
      maxZoom: 22,
      attributionControl: false,
      style: {
        version: 8,
        sources: {
          esri: { type: 'raster', tiles: [ESRI], tileSize: 256, maxzoom: 19, attribution: 'Esri, Maxar, Earthstar Geographics' },
          moa: { type: 'raster', tiles: [MOA], tileSize: 256, minzoom: 13, maxzoom: 21, bounds: MOA_BOUNDS, attribution: 'Municipality of Anchorage' },
          zones: { type: 'geojson', data: featureCollection(zones) },
        },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': '#20241f' } },
          { id: 'esri', type: 'raster', source: 'esri' },
          // Esri first (Matt, 11/27/26, on the ER map: the City 2024 photo is out of date, "I think it should just stay on the
          // ESRI"). The city photo starts hidden; one tap on the switch shows it.
          { id: 'moa', type: 'raster', source: 'moa', layout: { visibility: 'none' } },
          { id: 'zones-fill', type: 'fill', source: 'zones', paint: { 'fill-color': paint.fillColor, 'fill-opacity': paint.fillOpacity } },
          // The stripes sit above every zone fill and below the lines; a done zone's stripes fade with its fill.
          { id: 'zones-new-concrete', type: 'fill', source: 'zones', filter: ['==', ['get', 'new_concrete'], true],
            paint: { 'fill-pattern': 'new-concrete-stripes', 'fill-opacity': paint.stripeOpacity } },
          { id: 'zones-line', type: 'line', source: 'zones', paint: { 'line-color': paint.lineColor, 'line-width': 3, 'line-opacity': paint.lineOpacity } },
          // Walk on the map (11/27/26): the walk a list row asked about, over every zone's own line. Nothing until focus() names it.
          { id: 'zones-focus-edge', type: 'line', source: 'zones', filter: focusFilter([]), layout: { 'line-join': 'round' }, paint: { 'line-color': '#111111', 'line-width': 9 } },
          { id: 'zones-focus', type: 'line', source: 'zones', filter: focusFilter([]), layout: { 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 5 } },
        ],
      },
    });
    // The stripe image: MapLibre asks for an image a layer names and does not have; this answers with the tile.
    map.on('styleimagemissing', function (e) { if (e.id === 'new-concrete-stripes' && !map.hasImage('new-concrete-stripes')) map.addImage('new-concrete-stripes', concreteStripes()); });
    // The compass turns a rotated map back to north in one tap.
    map.addControl(new gl.NavigationControl({ showCompass: true }), 'bottom-right');
    // No saved view yet: frame the zones rather than open on an empty corner.
    if (!view.center && zones.length) {
      var b = new gl.LngLatBounds();
      zones.forEach(function (z) { z.ring.forEach(function (p) { b.extend(p); }); });
      map.fitBounds(b, { padding: 40, duration: 0, maxZoom: 20 });
    }

    els.legend.innerHTML = legendHtml();

    // One tap flips the photo. Tall buildings lean over the walks in one flight
    // and not the same way in the other (Matt, tracing PAC, 10/1/26). Esri is
    // always underneath, so hiding the city layer is the whole switch.
    var sw = document.createElement('button');
    sw.id = 'photoswitch'; sw.className = 'photoswitch'; sw.type = 'button';
    // Never ask the map: right after new Map() it has not built the layer yet,
    // and MapLibre logs "non-existing layer moa" on every open (10/4/26). It
    // starts hidden (Esri first, 11/27/26). The label says what was chosen; the layer takes it now,
    // or when the style is parsed (a tap before that used to throw, and the
    // switch's flag flipped with nothing to show for it: three taps for one change).
    var moaOn = false, chosen = false;
    function showSwitch() { sw.textContent = moaOn ? 'Photo: City 2024' : 'Photo: Esri'; }
    function setMoa(on) {
      moaOn = on;
      showSwitch();
      whenStyled(map, 'photo', function () { map.setLayoutProperty('moa', 'visibility', moaOn ? 'visible' : 'none'); });
    }
    sw.onclick = function () { chosen = true; setMoa(!moaOn); };
    showSwitch();
    els.map.appendChild(sw);

    // The banner rule is unchanged: warn only when no photo loads at all. Esri down with the city's photo there would otherwise
    // be no photo on screen AND no banner, so the map shows the city photo by itself, unless the person has used the switch already.
    var gone = false;
    map.once('remove', function () { gone = true; });
    probePhotos(map.getCenter(), map.getZoom()).then(function (p) {
      els.warn.hidden = !photoUnavailable(p.esriOk, p.moaOk, p.moaCovers);
      // A check that answers after the map was left (Back) touches nothing: a removed map throws on any style call.
      if (gone) return;
      if (!p.esriOk && p.moaCovers && p.moaOk && !chosen && !moaOn) setMoa(true);
    });

    // editing: set by the zone editor, so a tap edits instead of showing the sheet. done/doneKey: the zones that
    // fade (drawMarks, paintZones). card: the page's walk buttons (setCard); sheetZone: the zone the card shows.
    // focus: the zones outlined for a walk row's Map (walk on the map), none at first.
    map._snow = { byId: {}, stars: [], marks: [], states: {}, editing: false, zones: zones, pending: null,
      done: {}, doneKey: '', card: null, sheetZone: null, sheetEl: els.sheet, focus: [] };
    drawStars(map, zones);
    // Any tap, not only one on a zone: a tap beside a thin strip still reaches it (onTap).
    map.on('click', function (e) {
      if (map._snow.editing) return;
      onTap(map, e);
    });
    els.sheet.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest && ev.target.closest('[data-pickzone]');
      if (!b || map._snow.editing) return;
      var z = map._snow.byId[b.dataset.pickzone];
      if (z) tapped(map, z);
    });
    map.on('mouseenter', 'zones-fill', function () { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'zones-fill', function () { map.getCanvas().style.cursor = ''; });
    // Hand the map over once the zones are painted (not when the photo is:
    // that may never happen). A tap before this would find nothing to hit.
    await new Promise(function (res) {
      var done = false;
      function finish() { if (!done) { done = true; map.off('render', check); res(); } }
      function check() {
        var ok = false;
        try { ok = map.isSourceLoaded('zones'); } catch (e) { /* style not parsed yet */ }
        if (ok) map.once('render', finish);
      }
      map.on('render', check);
      map.triggerRepaint();
      setTimeout(finish, 8000); // never leave the screen half-open
    });
    return map;
  }

  return { open: open, setZones: setZones, setStates: setStates, markOf: markOf, markFor: markFor, sheetHtml: sheetHtml, TYPES: TYPES, typeColour: typeColour, concreteStripes: concreteStripes, NEW_CONCRETE_COLOUR: NEW_CONCRETE_COLOUR, NEW_CONCRETE_LABEL: NEW_CONCRETE_LABEL, centroid: centroid, photoUnavailable: photoUnavailable,
    setCard: setCard, pickOrder: pickOrder, doneIds: doneIds, featureCollection: featureCollection,
    focus: focus, unfocus: lift, focusBounds: focusBounds, focusFilter: focusFilter, zonePaint: zonePaint, FOCUS_PAD: FOCUS_PAD, FOCUS_MAX_ZOOM: FOCUS_MAX_ZOOM,
    loadLib: loadLib }; // the snow map (lib/snowmap.js, 10/6/26) loads MapLibre the same way
})(typeof module === 'object' && module.exports ? require('./points') : this.SnowPoints);
if (typeof window !== 'undefined') window.SnowMap = SnowMap;
if (typeof module !== 'undefined') module.exports = SnowMap;
