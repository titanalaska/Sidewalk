(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./shiftlog'));
  else root.SnowMaterialsUI = factory(root.CrewShiftLog);
})(this, function (SL) {
  'use strict';

  // The Storm tab's Materials box (season material counter, 12/17/26): ice melt bags and sand buckets from the Site cards, the
  // season's total and by site under each customer. Admins only (Matt and the dispatcher); the server refuses everyone else.
  // Nothing is asked until the box is opened. The numbers are the server's (CrewStats.materials, Code.js getMaterials); this
  // file only draws them. lb = count x SL.BAG_LB / SL.BUCKET_LB, a whole pound, thousands commas.

  var MAX_AGE_MS = 10 * 60 * 1000; // an open box shows what it has for 10 minutes, then counts again

  function num(n) { return String(Math.round(Number(n) * 100) / 100); }
  function lb(n, per) { return Math.round(Number(n) * per).toLocaleString('en-US'); }
  function bagsText(n) { return num(n) + (Number(n) === 1 ? ' bag' : ' bags'); }
  function bucketsText(n) { return num(n) + (Number(n) === 1 ? ' bucket' : ' buckets'); }
  function has(n) { return n !== null && n !== undefined && isFinite(Number(n)); }
  function clock(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return (d.getHours() % 12 || 12) + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes() + (d.getHours() < 12 ? ' AM' : ' PM');
  }

  function html(reply, esc) {
    var total = reply.total || {}, sites = reply.sites || [], at = clock(reply.counted_at);
    var out = '<h3 class="mat-head">Materials, season ' + esc(reply.season) + '</h3>' + (at ? '<p class="muted mat-at"><span>(counted ' + esc(at) + ')</span></p>' : '');
    if (!sites.length && !(Number(total.bags) > 0) && !(Number(total.buckets) > 0)) return out + '<p class="muted mat-empty">No ice melt or sand on any Site card this season.</p>';
    out += '<p class="mat-tot">';
    if (Number(total.bags) > 0) out += '<span class="mat-bags">Ice melt ' + esc(bagsText(total.bags)) + ' (' + esc(lb(total.bags, SL.BAG_LB)) + ' lb)</span><br>';
    if (Number(total.buckets) > 0) out += '<span class="mat-buckets">Sand ' + esc(bucketsText(total.buckets)) + ' (' + esc(lb(total.buckets, SL.BUCKET_LB)) + ' lb)</span>';
    out += '</p>';
    // The server sorts by customer (blank last), then name: consecutive sites of one customer are one group.
    var groups = [];
    sites.forEach(function (s) {
      var g = groups[groups.length - 1], c = s.customer || '';
      if (!g || g.customer !== c) { g = { customer: c, bags: 0, buckets: 0, sites: [] }; groups.push(g); }
      g.bags += has(s.bags) ? Number(s.bags) : 0;
      g.buckets += has(s.buckets) ? Number(s.buckets) : 0;
      g.sites.push(s);
    });
    groups.forEach(function (g) {
      var bar = [];
      if (g.bags > 0) bar.push('<span>' + esc(bagsText(g.bags)) + '</span>');
      if (g.buckets > 0) bar.push('<span>' + esc(bucketsText(g.buckets)) + '</span>');
      out += '<section class="mat-cust"><div class="mat-bar"><b' + (g.customer ? ' data-no-es' : '') + '>' + esc(g.customer || 'No customer') + '</b>' +
        (bar.length ? ' · ' + bar.join(' · ') : '') + '</div><ul class="mat-sites">' + g.sites.map(function (s) {
          var parts = [];
          if (has(s.bags)) parts.push('<span>' + esc(bagsText(s.bags)) + '</span>');
          if (has(s.buckets)) parts.push('<span>' + esc(bucketsText(s.buckets)) + '</span>');
          return '<li><span class="mat-name" data-no-es>' + esc(s.name) + '</span>' + (s.archived ? ' <span class="muted">(archived)</span>' : '') +
            (parts.length ? ' <span class="mat-what">' + parts.join(' · ') + '</span>' : '') + '</li>';
        }).join('') + '</ul></section>';
    });
    return out;
  }

  var LOADING = '<p class="muted mat-loading">Counting…</p>';
  var FAILED = '<p class="err" role="alert">Could not count the materials.</p><button id="matRetry" class="small">Retry</button>';

  // One read. done(ok, boxHtml, reply) tells the caller what to keep; a reply the caller no longer wants (box closed, signed out)
  // is the caller's to ignore. A read: a failure never says "Not saved".
  async function load(ctx, done) {
    var r;
    try { r = await (ctx.read || ctx.call)('getMaterials', {}); } catch (e) { r = { ok: false, code: 'network' }; }
    if (r && r.code === 'signin') return ctx.signedOut(r.reason);
    if (r && r.ok) {
      var box;
      try { box = html(r, ctx.esc); } catch (e) { return done(false, FAILED, null); }
      return done(true, box, r);
    }
    return done(false, FAILED, null);
  }

  return { html: html, load: load, loadingHtml: function () { return LOADING; }, failedHtml: function () { return FAILED; }, MAX_AGE_MS: MAX_AGE_MS };
});
