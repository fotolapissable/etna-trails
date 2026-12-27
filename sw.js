const APP_VERSION = 'v45';
const CACHE_NAME  = `etna-trails-${APP_VERSION}`;
const TOPO_TILE_CACHE = 'etna-topo-tiles-v1';
const STATIC = ['./index.html','./data.json','./manifest.json','./guida.html'];
// Tracce dei sentieri: salvate subito, cosi' si aprono senza segnale anche se mai viste prima
const TRACKS = ["./gpx/b4.gpx", "./gpx/r10.gpx", "./gpx/r23.gpx", "./gpx/r3.gpx", "./gpx/r5.gpx", "./gpx/r6.gpx", "./gpx/r9.gpx", "./gpx/s01.gpx", "./gpx/s02.gpx", "./gpx/s03.gpx", "./gpx/s04.gpx", "./gpx/s05.gpx", "./gpx/s06.gpx", "./gpx/s07.gpx", "./gpx/s08.gpx", "./gpx/s09.gpx", "./gpx/s10.gpx"];
// Senza Leaflet l'app non parte: va salvato insieme all'app, non lasciato alla memoria del browser
const LIBS = [
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js'
];
const LIB_HOSTS = ['cdnjs.cloudflare.com','fonts.googleapis.com','fonts.gstatic.com'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(c => c.addAll(STATIC.concat(LIBS))
        // una traccia mancante non deve bloccare l'installazione
        .then(() => Promise.allSettled(TRACKS.map(t => c.add(t)))))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          // Pulisce solo le vecchie cache della shell app, MAI la cache dei tile
          // offline (etna-topo-tiles-v1): l'utente non deve doverla riscaricare
          // ogni volta che l'app si aggiorna.
          .filter(k => k.startsWith('etna-trails-') && k !== CACHE_NAME)
          .map(k => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if(!url.protocol.startsWith('http')) return;

  // ── Tile OpenTopoMap (mappa di default): chiave di cache canonica che
  // ignora il sottodominio (a/b/c), cosi funziona sia il pre-download
  // manuale ("Scarica mappe offline") sia il caching opportunistico durante
  // la navigazione online, e la mappa resta leggibile senza segnale.
  const topoMatch = url.hostname.endsWith('tile.opentopomap.org') &&
    url.pathname.match(/\/(\d+)\/(\d+)\/(\d+)\.png$/);
  if(topoMatch){
    const tileKey = `https://tile-cache.etna/topo/${topoMatch[1]}/${topoMatch[2]}/${topoMatch[3]}.png`;
    event.respondWith(
      fetch(event.request).then(response => {
        if(response && response.status === 200){
          const clone = response.clone();
          caches.open(TOPO_TILE_CACHE).then(c => c.put(tileKey, clone));
        }
        return response;
      }).catch(() => caches.match(tileKey))
    );
    return;
  }

  // ── Librerie e caratteri: versioni fisse, prima la copia salvata ──
  if(LIB_HOSTS.includes(url.hostname)){
    event.respondWith(
      caches.match(event.request.url).then(hit => hit || fetch(event.request.url).then(response => {
        if(response.ok){
          const clone = response.clone();
          event.waitUntil(caches.open(CACHE_NAME).then(c => c.put(event.request.url, clone)));
        }
        return response;
      }).catch(() => new Response('', { status: 408 })))
    );
    return;
  }

  // ── Bypass totale: altre risorse esterne — nessuna cache ────────
  const bypassHosts = [
    'tile.', 'tile-', 'arcgis.com', 'carto.com',  // altre mappe (satellite/dark)
    'api.open-meteo.com',       // meteo
    'windy.com',                // windy embed
    'allorigins.win',           // proxy gpx
    'corsproxy.io',             // proxy ingv
    'codetabs.com',             // proxy ingv fallback
    'skylinewebcams.com',       // webcam
    'images-webcams.',          // webcam cdn
    'etnamonitor.it',           // tremore
  ];

  if(bypassHosts.some(h => url.hostname.includes(h) || url.href.includes(h))) {
    event.respondWith(
      fetch(event.request).catch(() => new Response('', { status: 408 }))
    );
    return;
  }

  // ── Network-first: index.html e data.json ─────────────────
  if(
    url.pathname.endsWith('index.html') ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('data.json')
  ){
    // Chiave senza "?v=...": l'app chiede data.json con un numero diverso a ogni
    // apertura, e con l'indirizzo completo la copia salvata non si ritroverebbe mai.
    const isData = url.pathname.endsWith('data.json');
    const key = isData ? './data.json' : './index.html';
    event.respondWith(
      fetch(event.request, { cache: 'no-store' })
        .then(response => {
          if(response.ok){
            // Clona PRIMA di usare — evita "body already used"
            const clone = response.clone();
            event.waitUntil(caches.open(CACHE_NAME).then(c => c.put(key, clone)));
          }
          return response;
        })
        .catch(() => caches.match(key))
    );
    return;
  }

  // ── Cache-first: manifest, icone, sw stesso ───────────────
  event.respondWith(
    caches.match(event.request).then(cached => {
      if(cached) return cached;
      return fetch(event.request).then(response => {
        // Salva in cache solo risposte valide della stessa origine
        if(
          response &&
          response.status === 200 &&
          response.type === 'basic'
        ){
          const clone = response.clone();
          caches.open(CACHE_NAME).then(c => c.put(event.request, clone));
        }
        return response;
      });
    })
  );
});

self.addEventListener('message', e => {
  if(e.data && e.data.action === 'skipWaiting') self.skipWaiting();
});
