// Matt's rule (10/1/26): warn only when NO photo loads at all.
const test = require('node:test');
const assert = require('node:assert');
const { photoUnavailable } = require('../lib/mapview.js');

test('both photos load: no banner', () => assert.strictEqual(photoUnavailable(true, true, true), false));
test('Esri down, MOA fine: MOA is a photo, no banner', () => assert.strictEqual(photoUnavailable(false, true, true), false));
test('Esri fine, MOA down: blurrier, still a photo, no banner', () => assert.strictEqual(photoUnavailable(true, false, true), false));
test('outside MOA, Esri fine: no banner', () => assert.strictEqual(photoUnavailable(true, false, false), false));
test('both down: banner', () => assert.strictEqual(photoUnavailable(false, false, true), true));
test('outside MOA, Esri down: banner', () => assert.strictEqual(photoUnavailable(false, false, false), true));
// A stray MOA "ok" outside its area can't count as a photo: MOA was never asked.
test('outside MOA, Esri down, moaOk somehow true: still banner', () => assert.strictEqual(photoUnavailable(false, true, false), true));

// Walk marks on the map: a tick for done, a bang for a problem, nothing else.
// 'none' is a walk undone back to not done; a missing row is not started.
const { markOf } = require('../lib/mapview.js');
test('marks: cleared, treated and checked are a tick; problem is a bang', () => {
  for (const s of ['cleared', 'treated', 'checked']) assert.strictEqual(markOf({ state: s }), '✓', s);
  assert.strictEqual(markOf({ state: 'problem' }), '!');
});
test('marks: not started, undone and unknown states get no mark', () => {
  for (const r of [undefined, null, {}, { state: 'none' }, { state: 'whatever' }]) assert.strictEqual(markOf(r), '', JSON.stringify(r));
});

// Curb roll-up (Matt, 10/8/26): a curb line is tapped as its "Curbs" item, so its mark comes from the item's row.
const { markFor } = require('../lib/mapview.js');
test('marks: a curb zone takes its Curbs item\'s mark; a sidewalk its own', () => {
  const Log = require('../lib/shiftlog.js');
  const zones = [{ id: 'Z1', site_id: 'S1', type: 'sidewalk', name: 'Walk' },
    { id: 'Z9', site_id: 'S1', type: 'hand', name: 'Curb - lot', area_sqft: 1200 },
    { id: 'Z8', site_id: 'S1', type: 'hand', name: 'Curb - island', area_sqft: 400 }];
  const states = { 'S1|curbs-1': { state: 'cleared' }, 'S1|Z1': { state: 'problem' } };
  assert.strictEqual(markFor(zones[1], zones, states, Log), '✓');
  assert.strictEqual(markFor(zones[2], zones, states, Log), '✓');
  assert.strictEqual(markFor(zones[0], zones, states, Log), '!');
  // An old row on the curb zone's own id (from before the roll-up) no longer marks it.
  assert.strictEqual(markFor(zones[1], zones, { 'S1|Z9': { state: 'cleared' } }, Log), '');
  // No shift log loaded (a cut-off load): a zone is looked up by its own id, never an error.
  assert.strictEqual(markFor(zones[0], zones, states, null), '!');
});

// Map taps (Matt, 10/19/26): a done zone fades on the Storm tab's map, so what is left stands out. Done is the
// tick's rule (markOf): cleared, treated and checked fade; a problem stays bright with its "!", and so does a
// walk not started. A curb line fades with its Curbs item, as it takes the item's tick. Storage and no-touch
// zones are never walked, so they never fade.
const { doneIds, featureCollection } = require('../lib/mapview.js');
test('fades: cleared, treated and checked walks fade; a problem, an untapped walk and an unwalked zone do not', () => {
  const Log = require('../lib/shiftlog.js');
  const zones = [{ id: 'Z1', site_id: 'S1', type: 'sidewalk', name: 'Main entry' },
    { id: 'Z2', site_id: 'S1', type: 'heated', name: 'Heated walk' },
    { id: 'Z4', site_id: 'S1', type: 'hand', name: 'Lot row' },
    { id: 'Z5', site_id: 'S1', type: 'sidewalk', name: 'Back walk' },
    { id: 'Z6', site_id: 'S1', type: 'hand', name: 'Curb - entry', area_sqft: 394 },
    { id: 'Z3', site_id: 'S1', type: 'no_touch', name: 'Ski trail' }];
  const states = { 'S1|Z1': { state: 'cleared' }, 'S1|Z2': { state: 'checked' }, 'S1|Z4': { state: 'problem' },
    'S1|curbs-1': { state: 'treated' }, 'S1|Z3': { state: 'cleared' } }; // a stray row on Ski trail: it is not a walk
  assert.deepStrictEqual(doneIds(zones, states, Log), { Z1: true, Z2: true, Z6: true });
  // An undone walk ('none') is not done.
  assert.deepStrictEqual(doneIds(zones, { 'S1|Z1': { state: 'none' } }, Log), {});
  // No states at all (a map opened from the Sites tab): nothing fades.
  assert.deepStrictEqual(doneIds(zones, {}, Log), {});
});
test('zones GeoJSON: done is true only for the zones named, false for the rest and when none are named', () => {
  const zones = [{ id: 'Z1', type: 'sidewalk', ring: [[0, 0], [1, 0], [1, 1]] }, { id: 'Z2', type: 'hand', ring: [[2, 2], [3, 2], [3, 3]] }];
  const fc = featureCollection(zones, { Z2: true });
  // CHANGED 11/12/26 by the paint order (Matt: orange over blue): the hand zone Z2 now comes first (painted under the walk).
  assert.deepStrictEqual(fc.features.map((f) => f.properties), [{ id: 'Z2', type: 'hand', done: true, new_concrete: false }, { id: 'Z1', type: 'sidewalk', done: false, new_concrete: false }]);
  assert.deepStrictEqual(fc.features[1].geometry.coordinates, [[[0, 0], [1, 0], [1, 1], [0, 0]]]); // Z1's ring closed, as before
  assert.deepStrictEqual(featureCollection(zones).features.map((f) => f.properties.done), [false, false]);
});

// Paint order (Matt, 11/12/26: the orange overlapped the blue). MapLibre paints a source's features in array order, the
// last on top, and a tap's queryRenderedFeatures returns the topmost first. So the collection is sorted by type,
// bottom to top: storage, hand, sidewalk, heated, no_touch; a type it does not know goes at the very bottom. Within a
// type the zones keep the order they came in (a stable sort), so two walks never swap.
// Paper: in  [walk A, hand B, storage C, heated D, walk E, hand F, no_touch G, odd H]
//        out [odd H, storage C, hand B, hand F, walk A, walk E, heated D, no_touch G]
test('paint order: storage under orange under blue under heated under do-not-touch, stable within a colour', () => {
  const ring = [[0, 0], [1, 0], [1, 1]];
  const zones = [['A', 'sidewalk'], ['B', 'hand'], ['C', 'storage'], ['D', 'heated'], ['E', 'sidewalk'], ['F', 'hand'], ['G', 'no_touch'], ['H', 'odd']]
    .map(([id, type]) => ({ id, type, ring }));
  assert.deepStrictEqual(featureCollection(zones).features.map((f) => f.properties.id), ['H', 'C', 'B', 'F', 'A', 'E', 'D', 'G']);
  // done still follows each zone by id after the sort, and the input array is untouched.
  assert.deepStrictEqual(featureCollection(zones, { E: true }).features.filter((f) => f.properties.done).map((f) => f.properties.id), ['E']);
  assert.deepStrictEqual(zones.map((z) => z.id), ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
});

// The "Which zone?" list (Matt, 10/19/26: "Under the finger"): the zones right under the fingertip first, then the
// rest; within each, smallest first (a curb strip before the walk it runs along), then by name. A zone with no
// area_sqft goes after those with one. Worked by hand:
//   under = [Z1]; areas Z1 3,229, Z6 394, Z7 394, Z9 (none), Z8 50,000  ->  Z1 | Z6, Z7 (394 each, by name:
//   "Curb - entry" before "Curb - lot"), Z8, Z9  ->  ['Z1', 'Z6', 'Z7', 'Z8', 'Z9']
//   under = [Z8, Z6] (a pile drawn over a curb): Z6 (394) before Z8 (50,000) | then Z7, Z1, Z9
const { pickOrder } = require('../lib/mapview.js');
test('Which zone?: the zones under the finger first, then the rest, each smallest first', () => {
  const Z = (id, name, area) => ({ id, name, area_sqft: area });
  const near = [Z('Z8', 'Snow pile 1', 50000), Z('Z9', 'Back walk'), Z('Z1', 'Main entry', 3229), Z('Z7', 'Curb - lot', 394), Z('Z6', 'Curb - entry', 394)];
  const ids = (list) => list.map((z) => z.id);
  assert.deepStrictEqual(ids(pickOrder(near, ['Z1'])), ['Z1', 'Z6', 'Z7', 'Z8', 'Z9']);
  assert.deepStrictEqual(ids(pickOrder(near, ['Z8', 'Z6'])), ['Z6', 'Z8', 'Z7', 'Z1', 'Z9']);
  assert.deepStrictEqual(ids(pickOrder(near, [])), ['Z6', 'Z7', 'Z1', 'Z8', 'Z9']); // nothing under it: smallest first
  assert.deepStrictEqual(ids(near), ['Z8', 'Z9', 'Z1', 'Z7', 'Z6']); // the list it was given is not reordered in place
});

// Outlines on demand, ruling R5 (Matt 10/9/26): SnowMap.centroid (the priority star, the walk marks) is
// lib/points.js's centroid, the one the server uses for a site's point, so the two can never disagree.
// The arithmetic that was here took the corners as raw lng/lat. At -149.9 / 61.2 each cross product
// p[0]*q[1] - q[0]*p[1] is about 9,000 and a thin ring's whole sum is about 1e-8, so the rounding in the
// products swamps the answer: a thin curb strip came out hundreds of metres from where it is. The pins
// elsewhere (weather.test.js, snowmap.test.js) agree to 2 dp, where the old and new arithmetic agree too,
// so only a ring this thin tells them apart.
//
// Worked on paper (a degree of latitude is 111,195 m on a 6,371 km sphere; a degree of longitude at 61.2 N
// is 111,195 x cos 61.2 deg = 111,195 x 0.4817 = 53,568 m):
//   Strip, 30 m x 1.2 m (a 4 ft curb line) at the PAC lot's latitude. 30 m = 0.00056 deg of longitude,
//   1.2 m = 0.000011 deg of latitude. Corners (lng, lat): west -149.9, east -149.9 + 0.00056 = -149.89944;
//   south 61.2, north 61.2 + 0.000011 = 61.200011. The centroid of a rectangle is its centre:
//     lng = -149.9 + 0.00056 / 2 = -149.9 + 0.00028 = -149.89972
//     lat = 61.2 + 0.000011 / 2 = 61.2 + 0.0000055 = 61.2000055
//   Rectangle, 30 m x 10 m at PAC (-149.8885, 61.2177). 30 m = 0.00056 deg of longitude, 10 m = 0.00009 deg of
//   latitude (10 / 111,195). Centre: lng = -149.8885 + 0.00028 = -149.88822; lat = 61.2177 + 0.000045 = 61.217745.
// 1e-9 deg is 0.1 mm of latitude: far inside any rounding of a correct centroid, far outside the old one's error.
const SnowMap = require('../lib/mapview.js');
const SnowPoints = require('../lib/points.js');

// The arithmetic SnowMap.centroid had before R5: the area-weighted centroid on the raw lng/lat.
function rawCentroid(ring) {
  let a = 0, x = 0, y = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length], c = p[0] * q[1] - q[0] * p[1];
    a += c; x += (p[0] + q[0]) * c; y += (p[1] + q[1]) * c;
  }
  return [x / (3 * a), y / (3 * a)];
}
const STRIP = [[-149.9, 61.2], [-149.89944, 61.2], [-149.89944, 61.200011], [-149.9, 61.200011]];
const STRIP_CENTRE = [-149.89972, 61.2000055];
const RECT = [[-149.8885, 61.2177], [-149.88794, 61.2177], [-149.88794, 61.21779], [-149.8885, 61.21779]];
const RECT_CENTRE = [-149.88822, 61.217745];
const near = (got, want, tol) => Math.abs(got[0] - want[0]) <= tol && Math.abs(got[1] - want[1]) <= tol;

for (const [name, ring, centre] of [['a 30 m x 1.2 m curb strip', STRIP, STRIP_CENTRE], ['a 30 m x 10 m rectangle', RECT, RECT_CENTRE]]) {
  test('SnowMap.centroid: ' + name + ' at 61.2 N comes out at its true centre, the same point the server uses', () => {
    // The fixture tells the two arithmetics apart: the old one is more than 1e-4 deg (about 5 m) away.
    assert.ok(!near(rawCentroid(ring), centre, 1e-4), 'the raw arithmetic should be off on this ring: ' + JSON.stringify(rawCentroid(ring)));
    const got = SnowMap.centroid(ring);
    assert.ok(near(got, centre, 1e-9), name + ': got ' + JSON.stringify(got) + ', want ' + JSON.stringify(centre));
    // And it is lib/points.js's, exactly, not a second copy that merely agrees.
    assert.deepStrictEqual(got, SnowPoints.centroid(ring));
  });
}

// ---- new concrete (lime stripes, Matt 11/12/26): one stripe image over any zone's own colour ----
// The tile is 12 x 12 RGBA. A stripe is every pixel where (x - y) mod 12 is 0, 1 or 2 (three diagonals wrapping), so 3 pixels
// on each of 12 rows = 36 opaque pixels of 144; the other 108 are fully clear, so the zone's own colour shows between stripes.
// Each opaque pixel is lime #b5e61d (b5 = 11 x 16 + 5 = 181, e6 = 14 x 16 + 6 = 230, 1d = 1 x 16 + 13 = 29) at alpha 230 (90%, "mostly opaque").
const SnowMapNC = require('../lib/mapview.js');
test('concreteStripes: a 12 x 12 RGBA tile, 3 px diagonal stripes of lime #b5e61d at 90%, 36 opaque pixels, clear between', () => {
  const t = SnowMapNC.concreteStripes();
  assert.deepStrictEqual([t.width, t.height, t.data.length], [12, 12, 12 * 12 * 4]);
  const px = (x, y) => Array.from(t.data.slice((y * 12 + x) * 4, (y * 12 + x) * 4 + 4));
  let opaque = 0;
  for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) {
    const p = px(x, y), on = ((x - y) % 12 + 12) % 12 <= 2;
    if (on) { opaque++; assert.deepStrictEqual(p, [181, 230, 29, 230], 'stripe pixel ' + x + ',' + y); }
    else assert.strictEqual(p[3], 0, 'clear pixel ' + x + ',' + y);
  }
  assert.strictEqual(opaque, 36);
  assert.deepStrictEqual(px(0, 0), [181, 230, 29, 230]);
  assert.strictEqual(px(6, 0)[3], 0);                       // x - y = 6: between stripes
  assert.deepStrictEqual(px(0, 11), [181, 230, 29, 230]);   // x - y = -11, wraps to 1
  const hex = '#' + px(0, 0).slice(0, 3).map((n) => n.toString(16).padStart(2, '0')).join('');
  assert.strictEqual(hex, '#b5e61d');
  assert.strictEqual(SnowMapNC.NEW_CONCRETE_COLOUR, '#b5e61d'); // the legend chip's colour is the pixel's
});
test('featureCollection: each feature carries new_concrete, true only for exactly true', () => {
  const r = [[0, 0], [1, 0], [1, 1]];
  const zones = [{ id: 'A', type: 'sidewalk', ring: r, new_concrete: true }, { id: 'B', type: 'sidewalk', ring: r, new_concrete: false },
    { id: 'C', type: 'sidewalk', ring: r }, { id: 'D', type: 'sidewalk', ring: r, new_concrete: 'yes' }];
  const by = Object.fromEntries(SnowMapNC.featureCollection(zones).features.map((f) => [f.properties.id, f.properties.new_concrete]));
  assert.deepStrictEqual(by, { A: true, B: false, C: false, D: false });
});

// Spanish everywhere, Ship 2: the zone card (a map tap) marks the zone's typed name and note data-typed, so lib/estyped.js shows
// their Spanish; the priority star stays outside the name's span (a translation replaces the span's text, never the star).
// Worked by hand: a priority sidewalk "Main entry" with the note "Ice by the door" ->
//   <h2>★ <span data-no-es data-typed>Main entry</span></h2> ... <div data-no-es data-typed>Ice by the door</div>
test('typed words: the zone card marks the name (the star outside it) and the note', () => {
  const { sheetHtml } = require('../lib/mapview.js');
  const h = sheetHtml({ id: 'Z1', type: 'sidewalk', name: 'Main entry', priority: true, note: 'Ice by the door', area_sqft: 1200 }, false);
  assert.ok(h.startsWith('<h2>★ <span data-no-es data-typed>Main entry</span></h2>'), h);
  assert.ok(h.includes('<div data-no-es data-typed>Ice by the door</div>'), h);
  assert.strictEqual(h.split('data-typed').length - 1, 2);
  // no priority, no note: one mark, no star
  const p = sheetHtml({ id: 'Z2', type: 'hand', name: 'Back steps', note: '' }, false);
  assert.ok(p.startsWith('<h2><span data-no-es data-typed>Back steps</span></h2>'), p);
  assert.strictEqual(p.split('data-typed').length - 1, 1);
});

// Walk on the map (Matt, 11/27/26): a walk row's Map opens the map on that walk. focusBounds is the box the view is fitted to,
// around the corners of the walk's zones (a curb item: every curb line it covers); focusFilter names them for the outline layers.
// Paper: A runs 0..2 east, 0..1 north; B 5..6 east, -1..3 north; C has no ring (a slim zone) and is never in a box.
//   A alone: [[0, 0], [2, 1]].  A and B: west 0, south -1, east 6, north 3.  B and an id not on the map: B's own [[5, -1], [6, 3]].
const { focusBounds, focusFilter, FOCUS_PAD, FOCUS_MAX_ZOOM } = require('../lib/mapview.js');
const FZ = [
  { id: 'A', ring: [[0, 0], [2, 0], [2, 1], [0, 1]] },
  { id: 'B', ring: [[5, -1], [6, -1], [6, 3], [5, 3]] },
  { id: 'C' },
];
test('walk on map: focusBounds is the box around the named zones\' corners', () => {
  assert.deepStrictEqual(focusBounds(FZ, ['A']), [[0, 0], [2, 1]]);
  assert.deepStrictEqual(focusBounds(FZ, ['A', 'B']), [[0, -1], [6, 3]]);
  assert.deepStrictEqual(focusBounds(FZ, ['B', 'Z9']), [[5, -1], [6, 3]]);
  assert.deepStrictEqual(focusBounds(FZ, ['B', 'A']), [[0, -1], [6, 3]]); // the order of the ids does not matter
});
test('walk on map: focusBounds is null when none of the zones is on the map, and a zone with no ring adds nothing', () => {
  assert.strictEqual(focusBounds(FZ, ['Z9']), null);
  assert.strictEqual(focusBounds(FZ, []), null);
  assert.strictEqual(focusBounds(FZ, undefined), null);
  assert.strictEqual(focusBounds(FZ, ['C']), null);
  assert.deepStrictEqual(focusBounds(FZ, ['C', 'A']), [[0, 0], [2, 1]]);
  assert.strictEqual(focusBounds([], ['A']), null);
});
test('walk on map: focusBounds leaves the zones as they were', () => {
  const before = JSON.stringify(FZ);
  const box = focusBounds(FZ, ['A', 'B']);
  box[0][0] = 99; // the box is its own arrays, never a ring's corner
  assert.strictEqual(JSON.stringify(FZ), before);
});
test('walk on map: focusFilter names exactly the ids, in a fresh array; none matches nothing', () => {
  const ids = ['Z6', 'Z7'];
  const f = focusFilter(ids);
  assert.deepStrictEqual(f, ['in', ['get', 'id'], ['literal', ['Z6', 'Z7']]]);
  ids.push('Z8');
  assert.deepStrictEqual(f[2][1], ['Z6', 'Z7']); // a later change to the list is not in a filter already handed over
  assert.deepStrictEqual(focusFilter([]), ['in', ['get', 'id'], ['literal', []]]);
  assert.deepStrictEqual(focusFilter(undefined), ['in', ['get', 'id'], ['literal', []]]);
});
test('walk on map: the view frames the walk 48 px clear, never closer than zoom 19', () => {
  assert.strictEqual(FOCUS_PAD, 48);
  assert.strictEqual(FOCUS_MAX_ZOOM, 19);
});

// Matt's Q2 (11/27/26): "Outline + dim the others". zonePaint(ids) is the zones' paint: no walk up = the map's own (a done zone
// fades: fill 0.35 -> 0.12, stripes 1 -> 0.3, line 1 -> 0.4); a walk up = that walk full, a done walk its done fade, every other
// walk GREY (fill #808080 at 0.2, line #a0a0a0 at 0.8), so a dimmed walk never reads as a done one.
const { zonePaint, typeColour } = require('../lib/mapview.js');
const DONE = ['==', ['get', 'done'], true];
test('walk on map: zonePaint with no walk up is the map\'s own paint, the expressions a map opens with', () => {
  const own = { fillColor: typeColour('#888888'), fillOpacity: ['case', DONE, 0.12, 0.35], stripeOpacity: ['case', DONE, 0.3, 1], lineColor: typeColour('#888888'), lineOpacity: ['case', DONE, 0.4, 1] };
  assert.deepStrictEqual(zonePaint([]), own);
  assert.deepStrictEqual(zonePaint(undefined), own);
});
test('walk on map: zonePaint with a walk up: it full, done walks their fade, the rest grey', () => {
  const on = ['in', ['get', 'id'], ['literal', ['Z6', 'Z7']]];
  assert.deepStrictEqual(zonePaint(['Z6', 'Z7']), {
    fillColor: ['case', on, typeColour('#888888'), DONE, typeColour('#888888'), '#808080'],
    fillOpacity: ['case', on, 0.35, DONE, 0.12, 0.2],
    stripeOpacity: ['case', on, 1, 0.3],
    lineColor: ['case', on, typeColour('#888888'), DONE, typeColour('#888888'), '#a0a0a0'],
    lineOpacity: ['case', on, 1, DONE, 0.4, 0.8],
  });
});
test('walk on map: zonePaint hands out fresh arrays: a later change to the ids, or to one answer, is in no other', () => {
  const ids = ['Z1'];
  const a = zonePaint(ids), b = zonePaint(ids);
  ids.push('Z2');
  assert.deepStrictEqual(a.fillOpacity[1], ['in', ['get', 'id'], ['literal', ['Z1']]]);
  a.fillOpacity[1][2][1].push('Z9');
  assert.deepStrictEqual(b.fillOpacity[1][2][1], ['Z1']);
  assert.deepStrictEqual(a.lineOpacity[1][2][1], ['Z1']); // each property its own copy too
});
