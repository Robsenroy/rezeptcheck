// Service Worker: Hält die App-Dateien auf dem Handy bereit, damit sie auch
// ohne Internet startet. Er speichert nur Programmdateien und regeln.json,
// niemals Eingaben (die werden nie an einen Server geschickt).
//
// Strategie "zuerst Netz, dann Zwischenspeicher":
//   - Mit Internet wird immer die neueste Version geladen (z. B. neue Regeln).
//   - Ohne Internet (oder wenn das Netz hängt) kommt die gespeicherte Version.

const CACHE = 'rezeptcheck-v2';
const WARTEZEIT_MS = 4000;

const DATEIEN = [
  './',
  'index.html',
  'style.css',
  'manifest.webmanifest',
  'regeln.json',
  'js/app.js',
  'js/datum.js',
  'js/icdPruefung.js',
  'js/pruefung.js',
  'js/regeln.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (ereignis) => {
  ereignis.waitUntil(caches.open(CACHE).then((c) => c.addAll(DATEIEN)));
  self.skipWaiting();
});

self.addEventListener('activate', (ereignis) => {
  ereignis.waitUntil(
    caches.keys()
      .then((namen) => Promise.all(namen.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (ereignis) => {
  const anfrage = ereignis.request;
  if (anfrage.method !== 'GET' || new URL(anfrage.url).origin !== self.location.origin) return;
  ereignis.respondWith(netzZuerst(anfrage));
});

async function netzZuerst(anfrage) {
  const cache = await caches.open(CACHE);

  const vomNetz = fetch(anfrage).then((antwort) => {
    if (antwort.ok) cache.put(anfrage, antwort.clone());
    return antwort;
  });
  vomNetz.catch(() => {}); // Netzfehler werden unten behandelt, nicht als Warnung melden

  // Hängt das Netz, nach kurzer Wartezeit die gespeicherte Version nehmen.
  const nachWartezeit = new Promise((fertig) => setTimeout(fertig, WARTEZEIT_MS))
    .then(() => cache.match(anfrage, { ignoreSearch: true }));

  try {
    const erste = await Promise.race([vomNetz, nachWartezeit]);
    if (erste) return erste;
    return await vomNetz; // nichts gespeichert: weiter auf das Netz warten
  } catch {
    const gespeichert = await cache.match(anfrage, { ignoreSearch: true });
    if (gespeichert) return gespeichert;
    throw new Error('offline und nicht gespeichert');
  }
}
