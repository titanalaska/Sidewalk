// Heat off (Matt, 12/23/26): while a site's heat is off its heated walks are worked like sidewalks (CrewShiftLog.crewZones).
// The poll carries the server's list of those sites; this puts it on the phone's own site records, so every phone follows
// within one poll and no one reloads. PURE: node tests it directly.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SnowHeat = factory();
})(this, function () {
  'use strict';

  // sites: the phone's records; off: [{ id, at }]. -> the SAME array when nothing changed (the walk caches are keyed on the
  // array itself), else a new one with new records only for the sites that changed. A site back on loses both fields.
  function apply(sites, off) {
    var at = {}, changed = false;
    (off || []).forEach(function (o) { at[o.id] = o.at; });
    var out = (sites || []).map(function (s) {
      var isOff = Object.prototype.hasOwnProperty.call(at, s.id);
      if (isOff ? (s.heat_off === true && s.heat_off_at === at[s.id]) : s.heat_off !== true) return s;
      var next = Object.assign({}, s);
      if (isOff) { next.heat_off = true; next.heat_off_at = at[s.id]; } else { delete next.heat_off; delete next.heat_off_at; }
      changed = true;
      return next;
    });
    return changed ? out : sites;
  }

  return { apply: apply };
});
