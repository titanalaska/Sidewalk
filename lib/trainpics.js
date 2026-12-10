(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SnowTrainPics = factory();
})(this, function () {
  'use strict';

  // Pictures for training statements (a statement's optional `pic` names one). Drawn here: no words inside, so they read the
  // same in both languages and work offline. Phone only (the server never draws). The colour is the map's own: lib/mapview.js
  // TYPES.hand (orange, "Clear 4 ft back"); test/trainpics.test.js holds the two together.
  var HAND = '#d98c00';

  // A walk (an L-shaped strip) beside a parking lot, drawn in the zone's colour: fill at 35 %, a 4 px edge.
  function zonePic(colour) {
    var walk = 'M30 22 H212 V48 H58 V104 H30 Z';
    return '<svg viewBox="0 0 240 120" role="img" xmlns="http://www.w3.org/2000/svg">' +
      '<rect width="240" height="120" fill="#cfcbc2"/><rect x="88" y="62" width="140" height="50" fill="#b9b5ab"/>' +
      '<path d="M110 62 V112 M140 62 V112 M170 62 V112 M200 62 V112" stroke="#f4f2ec" stroke-width="2"/>' +
      '<path d="' + walk + '" fill="' + colour + '" fill-opacity=".35" stroke="' + colour + '" stroke-width="4"/></svg>';
  }

  return { zone_hand: zonePic(HAND) };
});
