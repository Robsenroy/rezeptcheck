// Foto für die Texterkennung vorbereiten: verkleinern, Graustufen, Kontrast.
// Alles passiert im Arbeitsspeicher (Canvas). Nichts wird gespeichert.

export const LANGE_SEITE = 2000; // Pixel; Muster 13 ist A5, das ergibt rund 240 dpi

// Liest eine Bilddatei (File/Blob) und liefert ein vorbereitetes Canvas.
// Ergebnis: { canvas, breite, hoehe, dauerMs }
export async function bereiteFotoVor(datei, langeSeite = LANGE_SEITE, { kontrast = true } = {}) {
  const start = performance.now();

  // Ausrichtung aus den Kameradaten (EXIF) übernehmen: Handyfotos stehen sonst oft quer.
  const bitmap = await createImageBitmap(datei, { imageOrientation: 'from-image' });
  // Verkleinern ja, vergrößern höchstens auf das Doppelte (kleine Schrift liest Tesseract dann besser)
  const faktor = Math.min(2, langeSeite / Math.max(bitmap.width, bitmap.height));
  const breite = Math.round(bitmap.width * faktor);
  const hoehe = Math.round(bitmap.height * faktor);

  const canvas = document.createElement('canvas');
  canvas.width = breite;
  canvas.height = hoehe;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, breite, hoehe);
  bitmap.close(); // Originalfoto sofort freigeben

  const bild = ctx.getImageData(0, 0, breite, hoehe);
  graustufenMitKontrast(bild.data, kontrast);
  ctx.putImageData(bild, 0, 0);

  return { canvas, breite, hoehe, dauerMs: performance.now() - start };
}

// Wandelt RGBA-Pixel in Graustufen um und streckt den Kontrast:
// Die dunkelsten 1 % werden schwarz, die hellsten 1 % weiß, dazwischen linear.
// So wird grauer Druck auf grauem Papier (schlechtes Licht) wieder deutlich.
export function graustufenMitKontrast(pixel, kontrast = true) {
  const anzahl = pixel.length / 4;
  const grau = new Uint8ClampedArray(anzahl);
  const histogramm = new Uint32Array(256);

  for (let i = 0, p = 0; i < anzahl; i++, p += 4) {
    const g = Math.round(0.299 * pixel[p] + 0.587 * pixel[p + 1] + 0.114 * pixel[p + 2]);
    grau[i] = g;
    histogramm[g]++;
  }

  const unten = kontrast ? perzentil(histogramm, anzahl, 0.01) : 0;
  const oben = kontrast ? perzentil(histogramm, anzahl, 0.99) : 255;
  const spanne = Math.max(1, oben - unten);

  for (let i = 0, p = 0; i < anzahl; i++, p += 4) {
    const g = ((grau[i] - unten) * 255) / spanne;
    pixel[p] = pixel[p + 1] = pixel[p + 2] = g; // Uint8ClampedArray begrenzt auf 0–255
    pixel[p + 3] = 255;
  }
}

function perzentil(histogramm, anzahl, anteil) {
  const grenze = anzahl * anteil;
  let summe = 0;
  for (let wert = 0; wert < 256; wert++) {
    summe += histogramm[wert];
    if (summe >= grenze) return wert;
  }
  return 255;
}

// Canvas leeren und Speicher freigeben, wenn das Foto nicht mehr gebraucht wird.
export function verwerfe(canvas) {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}
