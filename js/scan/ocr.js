// Texterkennung mit Tesseract.js – alles aus dem eigenen Ordner vendor/tesseract,
// kein CDN. Pro Scan wird ein Worker gestartet und danach beendet, damit kein
// Bild im Speicher des Workers zurückbleibt.

import Tesseract from '../../vendor/tesseract/tesseract.esm.min.js';

const VENDOR = new URL('../../vendor/tesseract/', import.meta.url);
const PFADE = {
  workerPath: new URL('worker.min.js', VENDOR).href,
  corePath: new URL('core/', VENDOR).href,   // Tesseract wählt darin lstm / simd-lstm / relaxedsimd-lstm
  langPath: new URL('lang/', VENDOR).href,   // lädt lang/deu.traineddata
};

// Erkennt den Text in einem vorbereiteten Bild (Canvas).
// fortschritt(text, anteil) wird während des Ladens und Erkennens aufgerufen.
// Ergebnis: { text, bloecke, konfidenz, dauer: { workerLadenMs, erkennungMs } }
// einstellungen.psm: Seitenaufteilung von Tesseract ('6' = ein Textblock,
// '3' = automatisch, '11' = verstreuter Text). Ohne Angabe gilt PSM_STANDARD.
// Stufe 1 (28.11.2026): '6' bei 2000 px liest das Datum am zuverlässigsten (8/8).
export const PSM_STANDARD = '6';

export async function erkenneText(bild, fortschritt = () => {}, einstellungen = {}) {
  const t0 = performance.now();
  const worker = await Tesseract.createWorker('deu', Tesseract.OEM.LSTM_ONLY, {
    ...PFADE,
    gzip: false,            // deu.traineddata liegt unkomprimiert vor
    workerBlobURL: false,   // Worker direkt aus der Datei starten (Sicherheitsregel: worker-src 'self')
    cacheMethod: 'none',    // nichts in IndexedDB ablegen; Offline-Speicher macht sw.js
    logger: (m) => fortschritt(STATUS[m.status] ?? m.status, m.progress ?? 0),
  });
  const t1 = performance.now();

  try {
    await worker.setParameters({ tessedit_pageseg_mode: einstellungen.psm ?? PSM_STANDARD });
    const { data } = await worker.recognize(
      bild,
      { rotateAuto: true },                // leicht schräge Fotos gerade rechnen
      { text: true, blocks: true },        // Text und Wortpositionen (für Stufe 2)
    );
    const t2 = performance.now();
    return {
      text: data.text ?? '',
      bloecke: data.blocks ?? [],
      konfidenz: data.confidence ?? null,
      dauer: { workerLadenMs: t1 - t0, erkennungMs: t2 - t1 },
    };
  } finally {
    await worker.terminate();
  }
}

const STATUS = {
  'loading tesseract core': 'Texterkennung wird geladen',
  'initializing tesseract': 'Texterkennung startet',
  'loading language traineddata': 'Sprachdaten werden geladen',
  'initializing api': 'Texterkennung startet',
  'recognizing text': 'Text wird gelesen',
};
