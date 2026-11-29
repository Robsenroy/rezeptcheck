// Foto für die Texterkennung vorbereiten. Alles passiert im Arbeitsspeicher
// (Canvas). Nichts wird gespeichert; verwerfe() gibt den Speicher wieder frei.

export const LANGE_SEITE = 2000; // Pixel für den ersten Durchgang (ganzes Blatt)

// Foto in voller Auflösung als Farb-Canvas laden. Die Ausrichtung aus den
// Kameradaten (EXIF) wird übernommen, sonst stehen Handyfotos oft quer.
export async function ladeFoto(datei) {
  const bitmap = await createImageBitmap(datei, { imageOrientation: 'from-image' });
  const canvas = neuesCanvas(bitmap.width, bitmap.height);
  canvas.getContext('2d').drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

// Verkleinerte Graustufen-Kopie für den ersten Durchgang.
// Vergrößert wird höchstens auf das Doppelte.
export function verkleinereGrau(quelle, langeSeite = LANGE_SEITE, { kontrast = true } = {}) {
  const faktor = Math.min(2, langeSeite / Math.max(quelle.width, quelle.height));
  const breite = Math.round(quelle.width * faktor);
  const hoehe = Math.round(quelle.height * faktor);
  const canvas = neuesCanvas(breite, hoehe);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(quelle, 0, 0, breite, hoehe);
  const bild = ctx.getImageData(0, 0, breite, hoehe);
  graustufenMitKontrast(bild.data, kontrast);
  ctx.putImageData(bild, 0, 0);
  return { canvas, faktor };
}

// Stufe 1 / einfacher Weg: Datei -> verkleinerte Graustufen-Kopie
// Ergebnis: { canvas, breite, hoehe, dauerMs }
export async function bereiteFotoVor(datei, langeSeite = LANGE_SEITE, { kontrast = true } = {}) {
  const start = performance.now();
  const voll = await ladeFoto(datei);
  const { canvas } = verkleinereGrau(voll, langeSeite, { kontrast });
  verwerfe(voll);
  return { canvas, breite: canvas.width, hoehe: canvas.height, dauerMs: performance.now() - start };
}

// Bild um die Mitte drehen (Bogenmaß), gleiche Größe, Ecken weiß auffüllen.
// So wie Tesseract mit rotateRadians: dadurch passen die Wortpositionen aus
// dem ersten Durchgang (umgerechnet auf die volle Auflösung) auf dieses Bild.
export function drehe(quelle, winkel) {
  if (!winkel) return quelle;
  const canvas = neuesCanvas(quelle.width, quelle.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(DREHRICHTUNG * winkel);
  ctx.drawImage(quelle, -quelle.width / 2, -quelle.height / 2);
  return canvas;
}
// Vorzeichen, damit drehe(bild, winkel) dasselbe ergibt wie Tesseract mit
// rotateRadians = winkel. Gemessen am 28.11.2026 mit einem um 2° gedrehten
// Testbild: Mit +1 stimmen die Wortpositionen pixelgenau überein, mit -1 nicht.
const DREHRICHTUNG = 1;

// Ausschnitt für ein einzelnes Feld.
// rechteck: { x0, y0, x1, y1 } in Pixeln von quelle
// optionen: farbeAus (Formularfarbe ausblenden), linien (Kästchenlinien entfernen),
//           vergroessern (Faktor), rand (weißer Rand in Pixeln)
// innenKasten: nur den Bereich zwischen den zwei waagerechten Kastenlinien mit dem
//   größten Abstand lesen (Diagnosegruppe, Datum). So stört keine Beschriftung der
//   Nachbarzeile, und die senkrechten Trennstriche gehen dann über die volle Höhe.
//
// schrifthoehe (Pixel): Statt mit festem Faktor wird so skaliert, dass Ziffern und
//   Großbuchstaben etwa diese Höhe haben – unabhängig von der Fotoauflösung. Dazu wird
//   der Ausschnitt erst in Originalgröße vorbereitet und die Zeichenhöhe gemessen.
//   Ist nichts messbar, gilt ersatzFaktor (sonst vergroessern).
// Das Ergebnis-Canvas trägt den verwendeten Faktor in canvas.dataset.faktor.
export const SCHRIFTHOEHE = 32; // Tesseract liest am besten bei etwa 30–40 Pixeln
export function ausschnitt(quelle, rechteck, {
  farbeAus = true, linien = true, innenKasten = false, vergroessern = 1.5, rand = 16,
  schrifthoehe = null, ersatzFaktor = null,
} = {}) {
  const x0 = Math.max(0, Math.floor(rechteck.x0));
  const y0 = Math.max(0, Math.floor(rechteck.y0));
  const x1 = Math.min(quelle.width, Math.ceil(rechteck.x1));
  const y1 = Math.min(quelle.height, Math.ceil(rechteck.y1));
  const b = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);

  // Ausschnitt mit Faktor zeichnen, Graustufen, Kontrast, ggf. Kasteninneres, Linien weg
  const bereite = (faktor) => {
    const bz = Math.max(1, Math.round(b * faktor)), hz = Math.max(1, Math.round(h * faktor));
    const arbeit = neuesCanvas(bz, hz);
    const actx = arbeit.getContext('2d', { willReadFrequently: true });
    actx.imageSmoothingQuality = 'high';
    actx.drawImage(quelle, x0, y0, b, h, 0, 0, bz, hz);
    let grau = farbeAus ? ohneFormularfarbe(actx.getImageData(0, 0, bz, hz).data) : alsGrau(actx.getImageData(0, 0, bz, hz).data);
    verwerfe(arbeit);
    strecke(grau);
    let hoehe = hz;
    if (innenKasten) {
      const innen = kastenInneres(grau, bz, hz);
      if (innen) {
        grau = grau.slice(innen.y0 * bz, innen.y1 * bz);
        hoehe = innen.y1 - innen.y0;
      }
    }
    if (linien) entferneLinien(grau, bz, hoehe);
    return { grau, breite: bz, hoehe };
  };

  let faktor = vergroessern;
  if (schrifthoehe) {
    const probe = bereite(1);
    const zh = zeichenHoehe(probe.grau, probe.breite, probe.hoehe);
    faktor = zh ? Math.min(4, Math.max(0.3, schrifthoehe / zh)) : (ersatzFaktor ?? vergroessern);
  }
  const { grau, breite, hoehe } = bereite(faktor);

  const canvas = neuesCanvas(breite + 2 * rand, hoehe + 2 * rand);
  canvas.dataset.faktor = faktor.toFixed(2);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const bild = ctx.createImageData(breite, hoehe);
  for (let i = 0, p = 0; i < grau.length; i++, p += 4) {
    bild.data[p] = bild.data[p + 1] = bild.data[p + 2] = grau[i];
    bild.data[p + 3] = 255;
  }
  ctx.putImageData(bild, rand, rand);
  return canvas;
}

// Einzelne Zeichen (z. B. aus Kästchen, eins pro Kästchen) finden und eng
// nebeneinander setzen, damit Tesseract sie als ein Wort liest.
// Rückgabe: { wort: Canvas mit allen Zeichen, zeichen: [Canvas je Zeichen] } oder null
export function zeichenZusammenschieben(quelle) {
  const B = quelle.width, H = quelle.height;
  const daten = quelle.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, B, H).data;
  const grau = new Uint8ClampedArray(B * H);
  for (let i = 0; i < grau.length; i++) grau[i] = daten[i * 4];
  const schwelle = otsu(grau);

  // Zusammenhängende dunkle Flächen
  const marke = new Int32Array(B * H);
  const flecken = [];
  for (let s = 0; s < B * H; s++) {
    if (marke[s] || grau[s] >= schwelle) continue;
    const id = flecken.length + 1;
    const stapel = [s];
    marke[s] = id;
    let x0 = B, x1 = 0, y0 = H, y1 = 0, n = 0;
    while (stapel.length) {
      const p = stapel.pop();
      const x = p % B, y = (p / B) | 0;
      n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && !marke[p - 1] && grau[p - 1] < schwelle) { marke[p - 1] = id; stapel.push(p - 1); }
      if (x < B - 1 && !marke[p + 1] && grau[p + 1] < schwelle) { marke[p + 1] = id; stapel.push(p + 1); }
      if (y > 0 && !marke[p - B] && grau[p - B] < schwelle) { marke[p - B] = id; stapel.push(p - B); }
      if (y < H - 1 && !marke[p + B] && grau[p + B] < schwelle) { marke[p + B] = id; stapel.push(p + B); }
    }
    flecken.push({ x0, x1, y0, y1, n });
  }
  const hoechste = Math.max(0, ...flecken.map((f) => f.y1 - f.y0 + 1));
  // Zeichen = mindestens 45 % so hoch wie das höchste, nicht nur ein Strich-Rest
  const zeichen = flecken
    .filter((f) => f.y1 - f.y0 + 1 >= 0.45 * hoechste && f.n > 40)
    .sort((a, b) => a.x0 - b.x0);
  if (!zeichen.length) return null;

  const zh = hoechste;
  const luecke = Math.round(zh * 0.18), rand = Math.round(zh * 0.5);
  const gesamtB = zeichen.reduce((s, f) => s + (f.x1 - f.x0 + 1), 0) + luecke * (zeichen.length - 1) + 2 * rand;
  const wort = neuesCanvas(gesamtB, zh + 2 * rand);
  const wctx = wort.getContext('2d');
  wctx.fillStyle = '#fff';
  wctx.fillRect(0, 0, wort.width, wort.height);
  const einzeln = [];
  let x = rand;
  for (const f of zeichen) {
    const b = f.x1 - f.x0 + 1, h = f.y1 - f.y0 + 1;
    // gemeinsame Grundlinie: unten bündig
    wctx.drawImage(quelle, f.x0, f.y0, b, h, x, rand + (zh - h), b, h);
    const c = neuesCanvas(b + 2 * rand, zh + 2 * rand);
    const cctx = c.getContext('2d');
    cctx.fillStyle = '#fff';
    cctx.fillRect(0, 0, c.width, c.height);
    cctx.drawImage(quelle, f.x0, f.y0, b, h, rand, rand + (zh - h), b, h);
    einzeln.push(c);
    x += b + luecke;
  }
  return { wort, zeichen: einzeln };
}

// Typische Zeichenhöhe in einem Graustufen-Ausschnitt (Pixel) oder null.
// Zusammenhängende dunkle Flächen; Striche, Linienreste und Punkte zählen nicht.
// Genommen wird der Median der Flächen, die mindestens halb so hoch sind wie die
// höchsten (90. Perzentil) – das ist die Höhe von Ziffern und Großbuchstaben.
export function zeichenHoehe(grau, breite, hoehe) {
  const schwelle = otsu(grau);
  const marke = new Uint8Array(breite * hoehe);
  const hoehen = [];
  for (let s = 0; s < breite * hoehe; s++) {
    if (marke[s] || grau[s] >= schwelle) continue;
    const stapel = [s];
    marke[s] = 1;
    let xa = breite, xb = 0, ya = hoehe, yb = 0, n = 0;
    while (stapel.length) {
      const p = stapel.pop();
      const x = p % breite, y = (p / breite) | 0;
      n++;
      if (x < xa) xa = x; if (x > xb) xb = x; if (y < ya) ya = y; if (y > yb) yb = y;
      for (const q of [x > 0 ? p - 1 : -1, x < breite - 1 ? p + 1 : -1, y > 0 ? p - breite : -1, y < hoehe - 1 ? p + breite : -1]) {
        if (q >= 0 && !marke[q] && grau[q] < schwelle) { marke[q] = 1; stapel.push(q); }
      }
    }
    const fb = xb - xa + 1, fh = yb - ya + 1;
    if (fh >= 4 && n >= 8 && fh <= 0.95 * hoehe && fb <= 3 * fh) hoehen.push(fh);
  }
  if (hoehen.length < 2) return null;
  hoehen.sort((a, b) => a - b);
  const p90 = hoehen[Math.floor(0.9 * (hoehen.length - 1))];
  const gross = hoehen.filter((x) => x >= 0.5 * p90);
  return gross[Math.floor(gross.length / 2)];
}

// Reicht die Auflösung des Fotos? Lange Seite mindestens 2000 Pixel.
export const MIN_LANGE_SEITE = 2000;
export function aufloesungReicht(breite, hoehe) {
  return Math.max(breite, hoehe) >= MIN_LANGE_SEITE;
}

// Zeilen mit langen waagerechten Linien suchen, zu Gruppen zusammenfassen und das
// Paar benachbarter Linien mit dem größten Abstand liefern (= Inneres des Kastens).
function kastenInneres(grau, breite, hoehe) {
  const schwelle = otsu(grau);
  const linienZeilen = [];
  for (let y = 0; y < hoehe; y++) {
    let lauf = 0, laengster = 0;
    for (let x = 0; x < breite; x++) {
      lauf = grau[y * breite + x] < schwelle ? lauf + 1 : 0;
      if (lauf > laengster) laengster = lauf;
    }
    if (laengster >= 0.35 * breite) linienZeilen.push(y);
  }
  const gruppen = [];
  for (const y of linienZeilen) {
    const letzte = gruppen[gruppen.length - 1];
    if (letzte && y - letzte.bis <= 2) letzte.bis = y;
    else gruppen.push({ von: y, bis: y });
  }
  let beste = null;
  for (let i = 1; i < gruppen.length; i++) {
    const oben = gruppen[i - 1].bis + 3, unten = gruppen[i].von - 3;
    if (unten - oben >= 0.2 * hoehe && (!beste || unten - oben > beste.y1 - beste.y0)) beste = { y0: oben, y1: unten };
  }
  return beste;
}

// Formulardruck (rot/farbig) ausblenden: Pro Pixel zählt der hellste Farbkanal.
// Schwarzer Druck bleibt dunkel, farbiger Vordruck wird hell.
function ohneFormularfarbe(pixel) {
  const grau = new Uint8ClampedArray(pixel.length / 4);
  for (let i = 0, p = 0; i < grau.length; i++, p += 4) {
    grau[i] = Math.max(pixel[p], pixel[p + 1], pixel[p + 2]);
  }
  return grau;
}

function alsGrau(pixel) {
  const grau = new Uint8ClampedArray(pixel.length / 4);
  for (let i = 0, p = 0; i < grau.length; i++, p += 4) {
    grau[i] = 0.299 * pixel[p] + 0.587 * pixel[p + 1] + 0.114 * pixel[p + 2];
  }
  return grau;
}

// Kontrast strecken: dunkelste 1 % schwarz, hellste 1 % weiß
function strecke(grau) {
  const hist = new Uint32Array(256);
  for (const g of grau) hist[g]++;
  const unten = perzentil(hist, grau.length, 0.01);
  const oben = perzentil(hist, grau.length, 0.99);
  const spanne = Math.max(1, oben - unten);
  for (let i = 0; i < grau.length; i++) grau[i] = ((grau[i] - unten) * 255) / spanne;
}

// Lange, gerade dunkle Linien (Kästchen, Rahmen) weiß übermalen.
// Senkrecht: ununterbrochen über mindestens 45 % der Höhe.
// Waagerecht: ununterbrochen über mindestens 35 % der Breite.
export function entferneLinien(grau, breite, hoehe) {
  const schwelle = otsu(grau);
  const dunkel = (x, y) => grau[y * breite + x] < schwelle;

  const spalten = [];
  for (let x = 0; x < breite; x++) {
    let lauf = 0, laengster = 0;
    for (let y = 0; y < hoehe; y++) {
      lauf = dunkel(x, y) ? lauf + 1 : 0;
      if (lauf > laengster) laengster = lauf;
    }
    if (laengster >= 0.45 * hoehe) spalten.push(x);
  }
  const zeilen = [];
  for (let y = 0; y < hoehe; y++) {
    let lauf = 0, laengster = 0;
    for (let x = 0; x < breite; x++) {
      lauf = dunkel(x, y) ? lauf + 1 : 0;
      if (lauf > laengster) laengster = lauf;
    }
    if (laengster >= 0.35 * breite) zeilen.push(y);
  }
  for (const x of spalten) {
    for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx;
      if (xx < 0 || xx >= breite) continue;
      for (let y = 0; y < hoehe; y++) grau[y * breite + xx] = 255;
    }
  }
  for (const y of zeilen) {
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= hoehe) continue;
      grau.fill(255, yy * breite, yy * breite + breite);
    }
  }
  return { spalten: spalten.length, zeilen: zeilen.length };
}

function otsu(grau) {
  const hist = new Uint32Array(256);
  for (const g of grau) hist[g]++;
  const n = grau.length;
  let summe = 0;
  for (let i = 0; i < 256; i++) summe += i * hist[i];
  let sB = 0, wB = 0, beste = 0, schwelle = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = n - wB;
    if (!wF) break;
    sB += t * hist[t];
    const mB = sB / wB, mF = (summe - sB) / wF;
    const zwischen = wB * wF * (mB - mF) ** 2;
    if (zwischen > beste) { beste = zwischen; schwelle = t; }
  }
  return schwelle;
}

// Wandelt RGBA-Pixel in Graustufen um und streckt den Kontrast:
// Die dunkelsten 1 % werden schwarz, die hellsten 1 % weiß, dazwischen linear.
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
    pixel[p] = pixel[p + 1] = pixel[p + 2] = g;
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

function neuesCanvas(breite, hoehe) {
  const c = document.createElement('canvas');
  c.width = breite;
  c.height = hoehe;
  return c;
}

// Canvas leeren und Speicher freigeben, wenn das Foto nicht mehr gebraucht wird.
export function verwerfe(canvas) {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}
