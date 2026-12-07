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

// Seitenaufteilung von Tesseract: '6' = ein Textblock, '7' = eine Zeile,
// '3' = automatisch, '11' = verstreuter Text.
// Stufe 1 (28.11.2026): '6' bei 2000 px liest das Datum am zuverlässigsten (8/8).
export const PSM_STANDARD = '6';

const STATUS = {
  'loading tesseract core': 'Texterkennung wird geladen',
  'initializing tesseract': 'Texterkennung startet',
  'loading language traineddata': 'Sprachdaten werden geladen',
  'initializing api': 'Texterkennung startet',
  'recognizing text': 'Text wird gelesen',
};

// Startet einen Worker für mehrere Lesevorgänge. Immer mit beende() schließen.
// Rückgabe: { lies(bild, einstellungen), beende(), ladeMs }
export async function oeffneErkennung(fortschritt = () => {}) {
  const t0 = performance.now();
  const worker = await Tesseract.createWorker('deu', Tesseract.OEM.LSTM_ONLY, {
    ...PFADE,
    gzip: false,            // deu.traineddata liegt unkomprimiert vor
    workerBlobURL: false,   // Worker direkt aus der Datei starten (Sicherheitsregel: worker-src 'self')
    cacheMethod: 'none',    // nichts in IndexedDB ablegen; Offline-Speicher macht sw.js
    logger: (m) => fortschritt(STATUS[m.status] ?? m.status, m.progress ?? 0),
  });
  const ladeMs = performance.now() - t0;

  // einstellungen: { psm, zeichen (erlaubte Zeichen, '' = alle), drehenAuto, winkel, woerter, sauvola }
  async function lies(bild, einstellungen = {}) {
    const t = performance.now();
    await worker.setParameters({
      tessedit_pageseg_mode: einstellungen.psm ?? PSM_STANDARD,
      tessedit_char_whitelist: einstellungen.zeichen ?? '',
      // 2 = lokaler Sauvola-Schwellwert, 0 = globaler Otsu-Schwellwert (Tesseract-Standard).
      // Die App liest immer mit 0; Sauvola nutzt nur der Schattenleser (tests/schattenleser.js).
      // Jedes Mal setzen, weil der Wert sonst für spätere Lesungen stehen bliebe.
      thresholding_method: einstellungen.sauvola ? '2' : '0',
    });
    const optionen = einstellungen.drehenAuto
      ? { rotateAuto: true }
      : { rotateRadians: einstellungen.winkel ?? 0 };
    const { data } = await worker.recognize(bild, optionen, { text: true, blocks: einstellungen.woerter !== false });
    return {
      text: data.text ?? '',
      bloecke: data.blocks ?? [],
      konfidenz: data.confidence ?? null,
      winkel: data.rotateRadians ?? 0,
      dauerMs: performance.now() - t,
    };
  }

  return { lies, beende: () => worker.terminate(), ladeMs };
}

// Einfacher Gesamtdurchgang (Stufe 1): ganzes Bild lesen.
// Ergebnis: { text, bloecke, konfidenz, winkel, dauer: { workerLadenMs, erkennungMs } }
export async function erkenneText(bild, fortschritt = () => {}, einstellungen = {}) {
  const erkennung = await oeffneErkennung(fortschritt);
  try {
    const r = await erkennung.lies(bild, { drehenAuto: true, psm: einstellungen.psm });
    return { ...r, dauer: { workerLadenMs: erkennung.ladeMs, erkennungMs: r.dauerMs } };
  } finally {
    await erkennung.beende();
  }
}
