// Service Worker: Hält die App-Dateien auf dem Handy bereit, damit sie auch
// ohne Internet startet.
//
// Er speichert AUSSCHLIESSLICH die Programmdateien aus der Liste DATEIEN.
// Alles andere (z. B. Fotos, Testseiten, beispielrezepte/) wird nie zwischen-
// gespeichert. Eingaben und Fotos werden ohnehin nie an einen Server geschickt.
//
// Strategie "zuerst Netz, dann Zwischenspeicher":
//   - Mit Internet wird immer die neueste Version geladen (z. B. neue Regeln).
//   - Ohne Internet (oder wenn das Netz hängt) kommt die gespeicherte Version.

const CACHE = 'rezeptcheck-v10';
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
  'js/scan/ablauf.js',
  'js/scan/bild.js',
  'js/scan/ausschnitt-editor.js',
  'js/scan/felder.js',
  'js/scan/ocr.js',
  'js/scan/oberflaeche.js',
  'js/scan/scannereingang.js',
  'js/scan/pdf-bild.js',
  'vendor/pdfjs/build/pdf.min.mjs',
  'vendor/pdfjs/build/pdf.worker.min.mjs',
  'vendor/pdfjs/wasm/jbig2_nowasm_fallback.js',
  'vendor/pdfjs/wasm/openjpeg_nowasm_fallback.js',
  'vendor/tesseract/tesseract.esm.min.js',
  'vendor/tesseract/worker.min.js',
  // Tesseract nimmt je nach Gerät eine der drei Varianten; alle drei werden
  // vorab gespeichert, damit der Scan auch beim ersten Mal offline geht.
  'vendor/tesseract/core/tesseract-core-lstm.wasm.js',
  'vendor/tesseract/core/tesseract-core-simd-lstm.wasm.js',
  'vendor/tesseract/core/tesseract-core-relaxedsimd-lstm.wasm.js',
  'vendor/tesseract/lang/deu.traineddata',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

// Erlaubte Pfade (ohne ?…), bezogen auf den Ort der App
const ERLAUBT = new Set(DATEIEN.map((d) => new URL(d, self.registration.scope).pathname));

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
  const url = new URL(anfrage.url);
  if (anfrage.method !== 'GET' || url.origin !== self.location.origin) return;
  if (!ERLAUBT.has(url.pathname)) return; // nicht in der Liste: Browser lädt normal, nichts wird gespeichert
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
