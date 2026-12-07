// Schattenleser (nur für die Auswertung, die App nutzt sie nicht).
// Baut die ersten Schritte von scanneRezept nach (Durchgang 1, Formularlage, Drehung)
// und liest dann zusätzliche Varianten, deren Ergebnis nur gemessen wird:
//   B1:    ICD-Ausschnitt wie der 48-px-Leser (Farbe an, 48 px), aber in Zeilen
//          zerlegt und jede Zeile einzeln mit PSM 7 gelesen
//   Datum: Datumsausschnitt wie der 64-px-Leser (Farbe aus, 64 px), ebenso zeilenweise
//   Nachlesung: ICD, Datum und Gruppe mit 40 px, ohne Zeichenliste und mit Sauvola-
//          Schwellwert – bis 07.12.2026 in der App, jetzt nur noch hier gemessen
// Zur Kontrolle wird der 48-px-ICD-Ausschnitt auch genau wie in der App gelesen:
// Stimmt dieser Text mit dem der App überein, ist der Nachbau gleich.
// Rückgabe nur an die Auswertungsseite; dort werden nur Zähler angezeigt.

import { ladeFoto, verkleinereGrau, drehe, ausschnitt, verwerfe, LANGE_SEITE, SCHRIFTHOEHE, aufloesungReicht } from '../js/scan/bild.js';
import { oeffneErkennung } from '../js/scan/ocr.js';
import { worteAus, bestimmeLage } from '../js/scan/felder.js';

const ZEICHEN_ICD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.*†+!'; // wie ablauf.js

// --- Kopien aus ablauf.js (dort nicht exportiert) ------------------------------------
function inPixel(b, breite, hoehe, zugabe = 0.6) {
  return {
    x0: ((b.x0 - zugabe) / 100) * breite, y0: ((b.y0 - zugabe) / 100) * hoehe,
    x1: ((b.x1 + zugabe) / 100) * breite, y1: ((b.y1 + zugabe) / 100) * hoehe,
  };
}
function icdBereich(lage) {
  const b = { ...lage.bereiche.icd };
  const unten = ['icd', 'code'].map((n) => lage.anker[n]?.unten).filter((v) => v != null);
  const grenze = Math.max(...unten) + 0.3;
  if (unten.length && grenze < b.y1 - 2) b.y0 = Math.max(b.y0 - 0.6, grenze) + 0.6;
  return b;
}
function ersatzFaktor(worte, kleinFaktor) {
  const h = worte.filter((w) => w.konfidenz >= 60).map((w) => w.y1 - w.y0).sort((a, b) => a - b);
  if (!h.length) return null;
  const zeichenVoll = h[Math.floor(h.length / 2)] / 1.3 / kleinFaktor;
  return zeichenVoll > 0 ? Math.min(4, Math.max(0.3, SCHRIFTHOEHE / zeichenVoll)) : null;
}
// --------------------------------------------------------------------------------------

// Textzeilen im vorbereiteten Ausschnitt (weißer Grund, dunkle Schrift) finden:
// Zeilenprofil der dunklen Pixel; Bänder unter 40 % der Höhe des höchsten Bandes
// (Linienreste, Punkte) fallen weg. Rückgabe: ein Canvas je Zeile.
export function zeilenAus(quelle) {
  const B = quelle.width, H = quelle.height;
  const d = quelle.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, B, H).data;
  const minDunkel = Math.max(2, Math.round(B * 0.003));
  const belegt = [];
  for (let y = 0; y < H; y++) {
    let n = 0;
    for (let x = 0; x < B; x++) if (d[(y * B + x) * 4] < 128) n++;
    belegt.push(n >= minDunkel);
  }
  let baender = [];
  for (let y = 0; y < H; y++) {
    if (!belegt[y]) continue;
    const letztes = baender[baender.length - 1];
    if (letztes && y - letztes.y1 <= 4) letztes.y1 = y;
    else baender.push({ y0: y, y1: y });
  }
  const hoechstes = Math.max(0, ...baender.map((b) => b.y1 - b.y0 + 1));
  baender = baender.filter((b) => b.y1 - b.y0 + 1 >= Math.max(8, 0.4 * hoechstes));
  return baender.map((b) => {
    const y0 = Math.max(0, b.y0 - 8), y1 = Math.min(H, b.y1 + 9), rand = 16;
    const c = document.createElement('canvas');
    c.width = B + 2 * rand;
    c.height = y1 - y0 + 2 * rand;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(quelle, 0, y0, B, y1 - y0, rand, rand, B, y1 - y0);
    return c;
  });
}

async function liesZeilenweise(erkennung, bild, zeichen) {
  const zeilen = zeilenAus(bild);
  const texte = [], konf = [];
  for (const z of zeilen) {
    const r = await erkennung.lies(z, { psm: '7', zeichen, woerter: false });
    texte.push(r.text.trim());
    konf.push(r.konfidenz ?? 0);
    verwerfe(z);
  }
  return {
    text: texte.join('\n'),
    konfidenz: konf.length ? konf.reduce((a, b) => a + b, 0) / konf.length : 0,
    zeilen: zeilen.length,
  };
}

export async function liesSchatten(datei) {
  const bilder = [];
  let erkennung = null;
  try {
    const voll = await ladeFoto(datei);
    bilder.push(voll);
    if (!aufloesungReicht(voll.width, voll.height)) return null;
    const { canvas: klein, faktor: kleinFaktor } = verkleinereGrau(voll, LANGE_SEITE);
    bilder.push(klein);
    erkennung = await oeffneErkennung();
    const d1 = await erkennung.lies(klein, { drehenAuto: true, psm: '6' });
    const worte = worteAus(d1.bloecke);
    const lage = bestimmeLage(worte, klein.width, klein.height);
    const ersatz = ersatzFaktor(worte, kleinFaktor);
    const gerade = drehe(voll, d1.winkel);
    if (gerade !== voll) bilder.push(gerade);
    const W = gerade.width, H = gerade.height;

    // ICD: Ausschnitt genau wie der 48-px-Leser der App
    const icdBild = ausschnitt(gerade, inPixel(icdBereich(lage), W, H), {
      farbeAus: false, linien: true, innenKasten: false, schrifthoehe: 48, ersatzFaktor: ersatz,
    });
    bilder.push(icdBild);
    const kontrolle = await erkennung.lies(icdBild, { psm: '6', zeichen: ZEICHEN_ICD, woerter: false });
    const b1 = await liesZeilenweise(erkennung, icdBild, ZEICHEN_ICD);

    // Alternative für den zweiten ICD-Leser: Formularlinien erhalten und
    // Zwischenräume sowie Zusatzzeichen ohne Zeichenfilter erkennen lassen.
    const icdMitLinien = ausschnitt(gerade, inPixel(icdBereich(lage), W, H), {
      farbeAus: true, linien: false, schrifthoehe: 40, ersatzFaktor: ersatz,
    });
    bilder.push(icdMitLinien);
    const mitLinien = await erkennung.lies(icdMitLinien, { psm: '6', woerter: false });

    // Nachlesung wie früher in der App: derselbe 40-px-Ausschnitt, aber Sauvola statt Otsu.
    // Datum und Gruppe ebenso. Ob sie gezählt wird, entscheidet die Auswertung (nur bei
    // unsicherem Feld ohne Widerspruch, wie damals in ablauf.js).
    const sauvola = async (bild) => {
      const r = await erkennung.lies(bild, { psm: '6', zeichen: '', woerter: false, sauvola: true });
      return { text: r.text.trim(), konfidenz: r.konfidenz };
    };
    const nachDatumBild = ausschnitt(gerade, inPixel(lage.bereiche.datum, W, H), {
      farbeAus: true, linien: false, schrifthoehe: 40, ersatzFaktor: ersatz,
    });
    bilder.push(nachDatumBild);
    const nachGruppeBild = ausschnitt(gerade, inPixel(lage.bereiche.gruppe, W, H), {
      farbeAus: true, linien: true, innenKasten: true, schrifthoehe: 40, ersatzFaktor: ersatz,
    });
    bilder.push(nachGruppeBild);
    const nachlesung = {
      icd: await sauvola(icdMitLinien),
      datum: await sauvola(nachDatumBild),
      gruppe: await sauvola(nachGruppeBild),
    };

    // Datum: Ausschnitt genau wie der 64-px-Leser der App, zeilenweise ohne Zeichenliste
    const datumBild = ausschnitt(gerade, inPixel(lage.bereiche.datum, W, H), {
      farbeAus: true, linien: true, innenKasten: false, schrifthoehe: 64, ersatzFaktor: ersatz,
    });
    bilder.push(datumBild);
    const datum = await liesZeilenweise(erkennung, datumBild, '');

    return { kontrolleIcd48: kontrolle.text.trim(), b1, mitLinien, nachlesung, datum, lageSicher: lage.lageSicher };
  } finally {
    if (erkennung) await erkennung.beende();
    for (const b of bilder) verwerfe(b);
  }
}
