// The heat switch (Matt, 12/23/26): Matt and the dispatcher turn the heated walks' heat off at many sites in one tap, and back on
// in the same box. The Sites tab's Heated walks button and the Storm tab's "Heat is off at N sites" card open it. What goes in
// which list is SnowHeat.lists (lib/heat.js); the server does the work (setHeat) and refuses anyone but those two.
// ctx is app.js boardCtx: S, $, esc, call, sessionSeq, toast, showDialog, signedOut, closeDialog, heatChanged.
var SnowHeatUI = (function () {
  'use strict';

  // ticks: by the way the button flips ('off' = sites to turn off, 'on' = to turn back on), { 'i:' + site id: true }. A site
  // that leaves its list takes its tick with it (someone else switched it). err: the last refusal, shown under its button.
  // drawn: what the box holds, so a poll that changes nothing leaves the buttons under the finger alone.
  var ticks = { off: {}, on: {} }, busy = false, err = null, gen = 0, drawn = '';

  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  function commas(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function isAdmin(ctx) { return !!ctx.S.me && ctx.S.me.role === 'admin'; }
  function offCount(S) { return (S.sites || []).filter(function (s) { return s.archived !== true && s.heat_off === true; }).length; }

  // The Sites tab's button, admins only: none when no live site has a heated walk (and none is switched off).
  function buttonHtml(ctx) {
    if (!isAdmin(ctx)) return '';
    var l = SnowHeat.lists(ctx.S.sites, ctx.S.zones), n = l.off.length;
    if (!n && !l.on.length) return '';
    return '<button id="heatOpen">Heated walks' + (n ? ' <b class="heatn">' + n + ' off</b>' : '') + '</button>';
  }
  // The Storm tab's reminder, so the switch is not forgotten and nobody salts heated concrete afterwards.
  function cardHtml(ctx) {
    var n = isAdmin(ctx) ? offCount(ctx.S) : 0;
    if (!n) return '';
    return '<section id="heatcard" class="card heatcard"><h2>Heat is off at ' + plural(n, 'site') + '</h2><button id="heatChange">Change</button></section>';
  }

  function sitesOf(l, way) {
    return way === 'on' ? l.off : [].concat.apply([], l.on.map(function (g) { return g.rows; }));
  }
  // Only what is still on its list stays ticked.
  function prune(l) {
    ['off', 'on'].forEach(function (way) {
      var keep = {};
      sitesOf(l, way).forEach(function (s) { if (ticks[way]['i:' + s.id]) keep['i:' + s.id] = true; });
      ticks[way] = keep;
    });
  }
  function ticked(l, way) { return sitesOf(l, way).filter(function (s) { return ticks[way]['i:' + s.id]; }).map(function (s) { return s.id; }); }

  function rowHtml(ctx, s, way, sub, n) {
    return '<label class="grp-row' + (n % 2 ? ' grp-alt' : '') + '" data-heatrow="' + ctx.esc(s.id) + '"><input type="checkbox" data-heattick="' + way + '" value="' + ctx.esc(s.id) + '"' +
      (ticks[way]['i:' + s.id] ? ' checked' : '') + (busy ? ' disabled' : '') + '><span class="grp-text"><span class="grp-name" data-no-es><span class="grp-site">' + ctx.esc(s.name) +
      '</span></span><span class="muted">' + ctx.esc(sub) + '</span></span></label>';
  }
  function buttonLine(l, way) {
    var n = ticked(l, way).length;
    return '<button id="' + (way === 'off' ? 'heat_go' : 'heat_on') + '" class="heatsend' + (way === 'off' ? ' primary' : '') + '" data-heatsend="' + way + '"' +
      (busy || !n ? ' disabled' : '') + '>Turn heat ' + way + ' at ' + plural(n, 'site') + '</button>';
  }
  function errHtml(ctx) { return '<div class="err" role="alert">' + ctx.esc(err.text) + '</div>'; }
  function boxHtml(ctx) {
    var l = SnowHeat.lists(ctx.S.sites, ctx.S.zones);
    prune(l);
    var h = '<div id="heatbox"><h2>Heated walks</h2>';
    // A refusal whose list has gone (a poll moved its sites) still shows, at the top.
    if (err && !(err.way === 'on' ? l.off.length : l.on.length)) h += errHtml(ctx);
    if (l.off.length) {
      h += '<section id="heat_off_sec"><h3>Heat is off</h3>' + l.off.map(function (s, i) {
        return rowHtml(ctx, s, 'on', 'Off since ' + CrewRouteSheet.stamp(s.at), i);
      }).join('') + buttonLine(l, 'on') + (err && err.way === 'on' ? errHtml(ctx) : '') + '</section>';
    }
    if (l.on.length) {
      h += '<section id="heat_on_sec"><h3>Heat is on</h3>' + l.on.map(function (g) {
        var all = g.rows.every(function (s) { return ticks.off['i:' + s.id]; });
        return '<div class="grp-bar"><h2 class="site-group"' + (g.customer ? ' data-no-es' : '') + '>' + ctx.esc(g.customer || SnowGroupList.NO_CUSTOMER) + '</h2>' +
          '<button data-heatall="' + ctx.esc(g.customer) + '"' + (busy ? ' disabled' : '') + '>' + (all ? 'Untick all' : 'Tick all') + '</button></div>' +
          g.rows.map(function (s, i) { return rowHtml(ctx, s, 'off', plural(s.walks, 'heated walk') + ' · ' + commas(s.sqft) + ' sq ft', i); }).join('');
      }).join('') +
        (CrewShiftLog.stormState(ctx.S.storms).open ? '<p class="heatstorm">A storm is open: walks marked Checked go back to Not done.</p>' : '') +
        buttonLine(l, 'off') + (err && err.way === 'off' ? errHtml(ctx) : '') + '</section>';
    }
    return h + '<div class="row"><button id="dlgClose">Close</button></div></div>';
  }

  function isOpen() { return !!document.getElementById('heatbox') && document.getElementById('dlg').open; }
  // The whole box again: the scroll and the focused box or button stay where they were.
  function draw(ctx) {
    var box = ctx.$('dlgIn'), top = box.scrollTop, a = document.activeElement, key = null;
    if (a && box.contains(a)) {
      key = a.dataset.heattick ? '[data-heattick="' + a.dataset.heattick + '"][value="' + CSS.escape(a.value) + '"]'
        : a.dataset.heatall !== undefined ? '[data-heatall="' + CSS.escape(a.dataset.heatall) + '"]' : a.id ? '#' + a.id : null;
    }
    drawn = boxHtml(ctx);
    box.innerHTML = drawn;
    box.scrollTop = top;
    var again = key && box.querySelector(key);
    if (again) again.focus({ preventScroll: true });
  }
  // New rows are in (lib/shiftlogui.js pull): an open box follows, ticks kept.
  function redraw(ctx) {
    // A lost reply's words go once the rows show every site the way it was sent.
    if (err && err.lost && asSent(ctx, err.lost, err.way)) err = null;
    if (isOpen() && boxHtml(ctx) !== drawn) draw(ctx);
  }
  function asSent(ctx, ids, way) {
    return ids.every(function (id) { return (ctx.S.sites || []).some(function (s) { return s.id === id && (s.heat_off === true) === (way === 'off'); }); });
  }

  // Nothing ticked to start. The newest rows are asked for once, for the storm line and the lists when Matt is on the Sites tab;
  // the box never waits for them, and with no signal it works from what the phone holds.
  function open(ctx) {
    // With a save out, its ticks stay as sent.
    if (!busy) { ticks = { off: {}, on: {} }; err = null; }
    draw(ctx);
    ctx.showDialog();
    ctx.$('dlgIn').scrollTop = 0;
    SnowShiftUI.catchUp(ctx);
  }

  // One request at a time. A refusal or no signal stays in the box with the ticks kept, so tapping again is the retry (the
  // server answers `already` for what it had done).
  async function send(ctx, way) {
    var ids = ticked(SnowHeat.lists(ctx.S.sites, ctx.S.zones), way);
    if (busy || !ids.length) return;
    var mine = gen, epoch = ctx.sessionSeq(), r;
    busy = true;
    err = null;
    draw(ctx);
    try { r = await ctx.call('setHeat', { off: way === 'off', site_ids: ids }); }
    catch (e) { r = { ok: false, reason: 'Not saved.' }; }
    if (mine !== gen || epoch !== ctx.sessionSeq()) return; // signed out meanwhile: nothing
    busy = false;
    if (!r.ok) {
      if (r.code === 'signin') { ctx.closeDialog(); ctx.signedOut(r.reason); return; }
      var lost = !r.code || r.code === 'network'; // no answer, not a refusal: the server may have done it
      if (lost && asSent(ctx, ids, way)) { ticks = { off: {}, on: {} }; if (isOpen()) draw(ctx); return; } // a poll has shown it done
      if (isOpen()) { err = { way: way, text: r.reason || 'Not saved.', lost: lost ? ids : null }; draw(ctx); }
      else ctx.toast(r.reason || 'Not saved.');
      return;
    }
    // A poll that left before this reply still has the old list: heatSeq tells it to leave the sites alone.
    ctx.S.heatSeq++;
    ctx.S.sites = SnowHeat.apply(ctx.S.sites, r.heat.off);
    ticks = { off: {}, on: {} };
    ctx.heatChanged();
    if (ctx.S.tab === 'storm') SnowShiftUI.render(ctx);
    if (isOpen()) draw(ctx);
    ctx.toast('Saved');
    SnowShiftUI.catchUp(ctx); // the walks the switch put back to Not done
  }

  // The box's own clicks. Returns true when handled.
  function onClick(ev, ctx) {
    var t = ev.target, el;
    if (!t.closest('#heatbox')) return false;
    if (t.dataset.heattick) {
      if (t.checked) ticks[t.dataset.heattick]['i:' + t.value] = true; else delete ticks[t.dataset.heattick]['i:' + t.value];
      draw(ctx);
      return true;
    }
    if ((el = t.closest('[data-heatall]'))) {
      var g = SnowHeat.lists(ctx.S.sites, ctx.S.zones).on.filter(function (x) { return x.customer === el.dataset.heatall; })[0];
      if (g) {
        var all = g.rows.every(function (s) { return ticks.off['i:' + s.id]; });
        g.rows.forEach(function (s) { if (all) delete ticks.off['i:' + s.id]; else ticks.off['i:' + s.id] = true; });
      }
      draw(ctx);
      return true;
    }
    if ((el = t.closest('[data-heatsend]'))) { send(ctx, el.dataset.heatsend); return true; }
    return false;
  }

  // Sign-out: the box goes, and a reply still on its way writes nothing.
  function reset() {
    gen++;
    ticks = { off: {}, on: {} };
    busy = false; err = null; drawn = '';
    if (document.getElementById('heatbox')) {
      var d = document.getElementById('dlg');
      if (d.open) d.close();
      document.getElementById('dlgIn').innerHTML = '';
    }
  }

  return { open: open, reset: reset, redraw: redraw, onClick: onClick, buttonHtml: buttonHtml, cardHtml: cardHtml };
})();
if (typeof window !== 'undefined') window.SnowHeatUI = SnowHeatUI;
