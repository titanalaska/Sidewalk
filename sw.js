// Snow app shell cache: NETWORK FIRST, cache as the fallback. Signal is rarely
// lost, so a fresh app wins; the cache only keeps the app opening when it is.
// (Cache-first would keep config.js -- the backend URL -- stale on every phone
// until someone remembered to bump a version.)
//
// titanalaska.github.io carries every Titan app on one origin, so the Cache API
// is shared: this worker only ever deletes its OWN old versions
// (titan-snow-shell-*), never wolf-*, groundwork-* or anyone else's.
var CACHE_VERSION = 'titan-snow-shell-122';
// Map code is in the shell so a map still opens with no signal (zones on a
// plain background). The aerial TILES are never cached: other origins pass by.
var SHELL = ['./', 'index.html', 'app.css', 'lib/config.js', 'lib/forms.js', 'lib/api.js', 'lib/geo.js',
  'lib/points.js', 'lib/outlines.js', 'lib/mapview.js', 'lib/mapprint.js', 'lib/bpimport.js', 'lib/mapedit.js', 'lib/time.js', 'lib/board.js', 'lib/boardbatch.js', 'lib/history.js', 'lib/crewstats.js', 'lib/crewstatsui.js', 'lib/materialsui.js', 'lib/crewcards.js', 'lib/crewcardsui.js', 'lib/gear.js',
  'lib/warnings.js', 'lib/pairing.js', 'lib/clock.js', 'lib/push.js', 'lib/boardui.js', 'lib/rosterui.js', 'lib/shiftlog.js', 'lib/heat.js', 'lib/heatui.js', 'lib/totals.js', 'lib/livesum.js', 'lib/routesheet.js', 'lib/handoff.js', 'lib/btnote.js', 'lib/sitetimes.js', 'lib/crewask.js', 'lib/sitestatus.js', 'lib/directions.js', 'lib/machinepick.js', 'lib/printpdf.js', 'lib/pdfdraw.js', 'lib/pdfview.js', 'lib/crewaskui.js', 'lib/shiftlogui.js', 'lib/trelloui.js', 'lib/titanline.js', 'lib/weather.js', 'lib/callout.js', 'lib/routelist.js', 'lib/grouplist.js', 'lib/hubkeysui.js', 'lib/hoursui.js', 'lib/btcarry.js', 'lib/snowmap.js', 'lib/share.js', 'lib/trainbank.js', 'lib/training.js', 'lib/trainclass.js', 'lib/trainsheet.js', 'lib/trainpics.js', 'lib/speak.js', 'lib/trainpresent.js', 'lib/trainoutbox.js', 'lib/trainingui.js', 'lib/es.js', 'lib/typedwords.js', 'lib/estyped.js', 'lib/app.js', 'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css',
  'manifest.json', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE_VERSION).then(function (c) { return c.addAll(SHELL); }));
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('titan-snow-shell-') === 0 && k !== CACHE_VERSION; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// Crew alerts. The push carries no words (the server sends an empty body), so every word
// is here. The page keeps the crew's language in this cache; anything but 'es' is English.
var PREFS_CACHE = 'titan-snow-prefs';
var NOTICE = {
  en: { title: 'Shovel Command', body: 'Snow tonight. Open Shovel Command for your route.' },
  es: { title: 'Shovel Command', body: 'Nieve esta noche. Abre Shovel Command para ver tu ruta.' }
};

function noticeLang() {
  return caches.open(PREFS_CACHE).then(function (c) { return c.match('./prefs/lang'); })
    .then(function (hit) { return hit ? hit.text() : 'en'; })
    .then(function (t) { return String(t).trim() === 'es' ? 'es' : 'en'; })
    .catch(function () { return 'en'; });
}

self.addEventListener('push', function (e) {
  e.waitUntil(noticeLang().then(function (lang) {
    var n = NOTICE[lang];
    return self.registration.showNotification(n.title, { body: n.body, tag: 'snow-notice', renotify: true, icon: './icon-192.png' });
  }));
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).catch(function () { return []; }).then(function (list) {
    // The origin carries every Titan app: matchAll hands back Inventory's and Groundwork's windows too. Only a window under
    // this app's own scope is brought forward; with none of ours open, the app opens.
    var scope = (self.registration && self.registration.scope) || '', win = null;
    for (var i = 0; i < list.length; i++) {
      if (typeof list[i].focus === 'function' && scope && String(list[i].url || '').indexOf(scope) === 0) { win = list[i]; break; }
    }
    // A window that cannot be focused, or one whose focus fails, must not leave the tap doing nothing.
    return new Promise(function (resolve) { resolve(win ? win.focus() : Promise.reject(new Error('no window'))); })
      .catch(function () { return clients.openWindow('./'); });
  }));
});

self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  // Apps Script and every other origin: straight to the network, never cached.
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(fetch(e.request).then(function (res) {
    if (res.ok) { var copy = res.clone(); caches.open(CACHE_VERSION).then(function (c) { c.put(e.request, copy); }); }
    return res;
  }).catch(function () {
    return caches.match(e.request, { ignoreSearch: true }).then(function (hit) {
      return hit || (e.request.mode === 'navigate' ? caches.match('index.html') : undefined);
    });
  }));
});
