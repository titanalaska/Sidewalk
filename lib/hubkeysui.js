(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SnowHubKeys = factory();
})(this, function () {
  'use strict';

  // The Hub keys box on Matt's Roster (hub keys, 12/4/26): a manager's dashboard reads Shovel Command with a key of its own.
  // Pure: strings in, strings out. The server's getHubKeys reply is
  //   { ok, keys: [{ id, name, made_at, made_by, last_used, calls_today, cancelled_at }] }, newest first, never a key or its hash.
  // A key itself is shown ONCE, by the dialog that makeHubKey's reply opens (lib/app.js); nothing here ever holds one.

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // Matt's own sign-in only: an admin whose name is the admin name. A dispatcher is an admin with another name. This mirrors the
  // server's test, which checks the name against ADMIN_NAMES and never the crew id (a dispatcher card carries one too).
  function isOwner(me, adminName) {
    return !!(me && me.role === 'admin' && adminName && me.name === adminName);
  }

  function mdOf(d) { return (d.getMonth() + 1) + '/' + d.getDate(); }
  function clockOf(d) {
    var h = d.getHours(), m = d.getMinutes();
    return (h % 12 || 12) + ':' + (m < 10 ? '0' : '') + m + (h < 12 ? ' AM' : ' PM');
  }

  // "never", "N min ago" (under an hour), else "at h:mm AM/PM M/D".
  function lastUsed(iso, now) {
    var d = iso ? new Date(iso) : null;
    if (!d || isNaN(d.getTime())) return 'never';
    var min = Math.floor((now.getTime() - d.getTime()) / 60000);
    if (min >= 0 && min < 60) return min + ' min ago';
    return 'at ' + clockOf(d) + ' ' + mdOf(d);
  }

  // The words after the name: "made 12/2 · last used never · 0 calls today".
  function restText(key, now) {
    var made = key.made_at ? new Date(key.made_at) : null, n = Number(key.calls_today) || 0;
    return 'made ' + (made && !isNaN(made.getTime()) ? mdOf(made) : '?') + ' · last used ' + lastUsed(key.last_used, now) +
      ' · ' + n + (n === 1 ? ' call today' : ' calls today');
  }
  function rowText(key, now) { return key.name + ' · ' + restText(key, now); }

  // One line: the name in a span of its own (a name is never translated), the rest in one text node the Spanish rules read whole.
  function lineHtml(key, now) {
    return '<span data-no-es>' + esc(key.name) + '</span><span class="muted"> · ' + esc(restText(key, now)) + '</span>';
  }

  // The whole box's inside. keys null = not read yet (the heading and the button only). Live keys first, a Cancel key on each;
  // the cancelled ones in a closed list under them. opts.cancelledOpen keeps that list open across a redraw.
  function boxHtml(keys, now, opts) {
    var head = '<h2 class="site-group">Hub keys</h2><div class="row"><button id="hk_make" class="primary">Make key</button></div>';
    if (!keys) return head;
    var live = keys.filter(function (k) { return !k.cancelled_at; }), gone = keys.filter(function (k) { return !!k.cancelled_at; });
    return head + (live.length ? '<ul class="archlist hklist">' + live.map(function (k) {
      return '<li><span>' + lineHtml(k, now) + '</span><button class="small" data-hkcancel="' + esc(k.id) + '">Cancel key</button></li>';
    }).join('') + '</ul>' : '') +
      (gone.length ? '<details class="archived" id="hk_cancelled"' + (opts && opts.cancelledOpen ? ' open' : '') + '><summary>Cancelled (' + gone.length + ')</summary><ul class="archlist hklist">' +
        gone.map(function (k) { return '<li><span>' + lineHtml(k, now) + '</span></li>'; }).join('') + '</ul></details>' : '');
  }

  return { isOwner: isOwner, rowText: rowText, restText: restText, lineHtml: lineHtml, boxHtml: boxHtml, lastUsed: lastUsed };
});
