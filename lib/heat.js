// Heat off (Matt, 12/23/26): while a site's heat is off its heated walks are worked like sidewalks (CrewShiftLog.crewZones).
// The poll carries the server's list of those sites; this puts it on the phone's own site records, so every phone follows
// within one poll and no one reloads. PURE: node tests it directly.
(function (root, factory) {
  // grouplist.js loads after this file in the page, so it is looked up when lists() is called.
  if (typeof module === 'object' && module.exports) module.exports = factory(function () { return require('./grouplist.js'); });
  else root.SnowHeat = factory(function () { return root.SnowGroupList; });
})(this, function (groupList) {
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

  // The switch box's two lists. -> { off: [row], on: [{ customer, rows: [row] }] }, row { id, name, walks, sqft, at }: the live
  // sites with a live heated zone, plus any live site whose heat is off (so it can be turned on again even with its zones gone),
  // customers and names in the Sites tab's order (lib/grouplist.js). walks and sqft count the stored zones; at is heat_off_at.
  function lists(sites, zones) {
    var heated = {};
    (zones || []).forEach(function (z) {
      if (z.type !== 'heated' || z.archived === true) return;
      var h = heated['i:' + z.site_id] || (heated['i:' + z.site_id] = { walks: 0, sqft: 0 });
      h.walks++;
      h.sqft += Number(z.area_sqft) || 0;
    });
    var out = { off: [], on: [] };
    var wanted = (sites || []).filter(function (s) { return s.heat_off === true || !!heated['i:' + s.id]; });
    groupList().group(wanted, { letterMin: Infinity }).groups.forEach(function (g) {
      var on = [];
      g.items.forEach(function (it) {
        var s = it.site, h = heated['i:' + s.id] || { walks: 0, sqft: 0 }, isOff = s.heat_off === true;
        (isOff ? out.off : on).push({ id: s.id, name: s.name, walks: h.walks, sqft: h.sqft, at: isOff ? s.heat_off_at : null });
      });
      if (on.length) out.on.push({ customer: g.key, rows: on });
    });
    return out;
  }

  return { apply: apply, lists: lists };
});
