(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./shiftlog'), require('./sitetimes'), require('./time'));
  else root.SnowCrewAsk = factory(root.CrewShiftLog, root.SnowSiteTimes, root.CrewTime);
})(this, function (L, T, C) {
  'use strict';

  // Crew reminder (12/21/26), the rules with no screen: who is asked for a forgotten Left, about which site, which quick times
  // fit, and what this phone remembers. `now` is always a Date. Phone only.

  var QUICK_MINUTES = [0, 5, 10, 15, 30];
  var ASKED_KEY = 'snow-asked', ASKED_MAX = 100;

  // Times are chosen by the minute, so the Arrived's own minute counts whatever its seconds (the server judges the same way).
  function minuteOf(ms) { return Math.floor(ms / 60000); }
  function beforeArrived(ms, arrivedAt) { return !(minuteOf(ms) >= minuteOf(Date.parse(arrivedAt))); }

  function quickTimes(arrivedAt, now) {
    return QUICK_MINUTES.filter(function (min) { return !beforeArrived(now.getTime() - min * 60000, arrivedAt); });
  }

  function agoIso(min, now) { return C.localIso(new Date(now.getTime() - min * 60000)); }

  // Pick a time gives a clock time only: the newest moment with that time that is not after now, or null before the Arrived.
  function pickedIso(hhmm, arrivedAt, now) {
    var m = /^(\d{2}):(\d{2})$/.exec(String(hhmm == null ? '' : hhmm));
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
    var day = function (back) { return new Date(now.getFullYear(), now.getMonth(), now.getDate() - back, Number(m[1]), Number(m[2])); };
    var d = day(0);
    if (d.getTime() > now.getTime()) d = day(1);
    return beforeArrived(d.getTime(), arrivedAt) ? null : C.localIso(d);
  }

  // The Arrived still open at a site, or null: in the shift the card shows, and within the 18 hour limit.
  function openAt(o) {
    var nowIso = C.localIso(o.now);
    var rows = (o.rows || []).filter(function (r) { return r.storm_id === o.stormId; });
    var open = L.openVisit(rows, o.stormId, o.siteId, T.visitShift(rows, o.siteId, o.shift, nowIso).shift);
    return open && T.arrivedWithin(open.at, nowIso) ? open : null;
  }

  // "The last site": of the OTHER sites with an open Arrived that is this person's (their own row, or one their own tap was
  // answered with), the newest. Only that one is ever asked about: when it was answered Still there, or the server would
  // refuse them there (not their route, and not a helper's visit), the answer is nothing, never an older site.
  function lastOpen(o) {
    var best = null, seen = {};
    (o.rows || []).forEach(function (r) {
      if (r.storm_id !== o.stormId || r.state !== 'arrived' || r.site_id === o.siteId || seen[r.site_id]) return;
      seen[r.site_id] = true;
      var open = openAt({ rows: o.rows, stormId: o.stormId, siteId: r.site_id, shift: o.shift, now: o.now });
      if (!open) return;
      if (!((o.me && open.by_key === o.me) || o.kept.has('arr:' + open.id))) return;
      if (!best || Number(open.seq) > Number(best.seq)) best = open;
    });
    if (!best || o.kept.has('left:' + best.id)) return null;
    return best.off_route === true || o.onRoute(best.site_id) ? best : null;
  }

  // What this phone has already asked or been answered with: the newest 100 keys. A storage that throws remembers nothing.
  function keep(storage) {
    function list() {
      try {
        var a = JSON.parse(storage.getItem(ASKED_KEY));
        return Array.isArray(a) ? a : [];
      } catch (e) { return []; }
    }
    return {
      has: function (key) { return list().indexOf(key) !== -1; },
      add: function (key) {
        var a = list().filter(function (x) { return x !== key; });
        a.push(key);
        try { storage.setItem(ASKED_KEY, JSON.stringify(a.slice(-ASKED_MAX))); } catch (e) { /* storage full or blocked */ }
      },
      forget: function () { try { storage.removeItem(ASKED_KEY); } catch (e) { /* blocked */ } }
    };
  }

  return { quickTimes: quickTimes, agoIso: agoIso, pickedIso: pickedIso, openAt: openAt, lastOpen: lastOpen, keep: keep };
});
