// Ablauf eines Scans:
//   1. Foto in voller Auflösung laden (nur Arbeitsspeicher); zu kleine Fotos ablehnen
//   2. Durchgang 1: verkleinerte Graustufen-Kopie lesen -> Wörter, Positionen, Drehwinkel
//   3. Formularbeschriftungen finden, Feldbereiche bestimmen
//   4. Jedes Feld einzeln aus dem Farbfoto in voller Auflösung ausschneiden, auf eine
//      feste Schrifthöhe bringen (Formularfarbe aus, Kästchenlinien weg) und mit eigener
//      Zeichenliste mehrfach lesen; sicher nur bei übereinstimmenden Lesungen
//   5. Alle Bilder verwerfen, Worker beenden
// Ergebnis: { felder: { datum, icd, gruppe, klartext }, bild, zeiten, lage, rohtext, feldtexte }
//   oder bei zu kleinem Foto: { zuKlein: true, bild: { breite, hoehe }, felder: null }

import {
  ladeFoto, verkleinereGrau, drehe, ausschnitt, zeichenZusammenschieben, verwerfe,
  LANGE_SEITE, SCHRIFTHOEHE, aufloesungReicht,
} from './bild.js';
import { oeffneErkennung } from './ocr.js';
import {
  worteAus, bestimmeLage, textImBereich, deuteDatum, deuteIcd, deuteGruppe, deuteKlartext,
  waehleKonsens, waehleGruppe, waehleIcdKonsens,
} from './felder.js';

const ZEICHEN = {
  icd: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.*†+!',
  gruppe: 'DFNQ',   // nur DF, NF, QF; UI1/UI2 werden nicht gescannt
};

// Lese-Varianten je Feld: zwei deutlich verschiedene Ausschnitte, damit die zwei
// Lesungen nicht denselben Fehler machen (Kopien ohne farbigen Vordruck sehen mit
// „Farbe aus“ und „Farbe an“ fast gleich aus). Schrifthöhe in Pixeln für Ziffern und
// Großbuchstaben. Gewählt am 29.11.2026 über alle Entwicklungsfotos (Runde 1, R2G),
// je Feld ein fester Wert – nicht pro Foto:
//   ICD: 32 px las am besten (24 von 30 richtig, keine saubere Falschlesung), 48 px knapp dahinter
//   Datum: 48–64 px; bei 32 px las der Datumsausschnitt nichts mehr
const SCHRIFT = {
  datum: [{ farbeAus: true, schrifthoehe: 64, linien: true }, { farbeAus: false, schrifthoehe: 48, linien: false }],
  icd: [{ farbeAus: true, schrifthoehe: SCHRIFTHOEHE }, { farbeAus: false, schrifthoehe: 48 }],
  gruppe: [{ farbeAus: true, schrifthoehe: SCHRIFTHOEHE }, { farbeAus: false, schrifthoehe: 48 }],
};

// Bereich in Prozent -> Pixel im vollen Bild, mit etwas Zugabe ringsum
function inPixel(b, breite, hoehe, zugabe = 0.6) {
  return {
    x0: ((b.x0 - zugabe) / 100) * breite, y0: ((b.y0 - zugabe) / 100) * hoehe,
    x1: ((b.x1 + zugabe) / 100) * breite, y1: ((b.y1 + zugabe) / 100) * hoehe,
  };
}

// ICD-Bereich: oben erst unterhalb der gedruckten Beschriftung „ICD-10 - Code“ beginnen,
// wenn sie im ersten Durchgang gefunden wurde (Unterkante + 0,3 % Abstand).
function icdBereich(lage) {
  const b = { ...lage.bereiche.icd };
  const unten = ['icd', 'code'].map((n) => lage.anker[n]?.unten).filter((v) => v != null);
  const grenze = Math.max(...unten) + 0.3;
  // nur wenn darunter noch genug Platz für zwei Codezeilen bleibt (sonst ist der Fund fraglich)
  if (unten.length && grenze < b.y1 - 2) b.y0 = Math.max(b.y0 - 0.6, grenze) + 0.6; // + Zugabe, die inPixel wieder abzieht
  return b;
}

// Typische Wortgröße aus Durchgang 1 -> Ersatz-Faktor für die Schrifthöhe, falls
// im Ausschnitt keine Zeichen messbar sind. Wortkästen sind etwa 1,3-mal so hoch
// wie Ziffern/Großbuchstaben (Unterlängen).
function ersatzFaktor(worte, kleinFaktor) {
  const h = worte.filter((w) => w.konfidenz >= 60).map((w) => w.y1 - w.y0).sort((a, b) => a - b);
  if (!h.length) return null;
  const zeichenVoll = h[Math.floor(h.length / 2)] / 1.3 / kleinFaktor;
  return zeichenVoll > 0 ? Math.min(4, Math.max(0.3, SCHRIFTHOEHE / zeichenVoll)) : null;
}

// Eine bewusst aufgenommene Nahaufnahme gehört zum bereits geöffneten Rezept.
export async function liesIcdNahaufnahme(datei) {
  const voll = await ladeFoto(datei);
  try {
    return await liesIcdBild(voll);
  } finally {
    verwerfe(voll);
  }
}

export async function liesIcdBild(voll) {
  let erkennung;
  try {
    erkennung = await oeffneErkennung();
    const lesungen = [];
    for (const variante of [{ seite: 1100, kontrast: true, zeichen: ZEICHEN.icd }, { seite: 1600, kontrast: false, zeichen: '' }]) {
      const { canvas } = verkleinereGrau(voll, variante.seite, { kontrast: variante.kontrast });
      try {
        const r = await erkennung.lies(canvas, { psm: '6', zeichen: variante.zeichen, woerter: false });
        lesungen.push(deuteIcd(r.text));
      } finally {
        verwerfe(canvas);
      }
    }
    return waehleIcdKonsens(lesungen);
  } finally {
    if (erkennung) await erkennung.beende();
  }
}

export async function scanneRezept(datei, { heute, fortschritt = () => {}, einstellungen = {} } = {}) {
  const zeiten = {};
  const t0 = performance.now();
  const bilder = [];
  let erkennung = null;
  let liestNach = false;

  try {
    fortschritt('Foto wird vorbereitet', 0);
    const voll = await ladeFoto(datei);
    bilder.push(voll);
    const bild = { breite: voll.width, hoehe: voll.height };
    if (!aufloesungReicht(voll.width, voll.height)) {
      zeiten.gesamtMs = performance.now() - t0;
      return { zuKlein: true, bild, felder: null, zeiten };
    }
    const { canvas: klein, faktor: kleinFaktor } = verkleinereGrau(voll, einstellungen.seite ?? LANGE_SEITE);
    bilder.push(klein);
    zeiten.vorbereitenMs = performance.now() - t0;

    erkennung = await oeffneErkennung((text, anteil) =>
      fortschritt(liestNach ? 'Unklare Felder werden im selben Foto nachgelesen' : text, anteil));
    zeiten.ladenMs = erkennung.ladeMs;

    fortschritt('Rezept wird gelesen', 0.3);
    const d1 = await erkennung.lies(klein, { drehenAuto: true, psm: einstellungen.psm ?? '6' });
    zeiten.durchgang1Ms = d1.dauerMs;
    const worte = worteAus(d1.bloecke);
    const lage = bestimmeLage(worte, klein.width, klein.height);
    const ersatz = ersatzFaktor(worte, kleinFaktor);
    const imBereich = (b) => textImBereich(worte, b, klein.width, klein.height);

    // Volles Bild genauso drehen wie Tesseract im ersten Durchgang
    const gerade = drehe(voll, d1.winkel);
    if (gerade !== voll) bilder.push(gerade);

    fortschritt('Felder werden gelesen', 0.6);
    const tf = performance.now();
    const W = gerade.width, H = gerade.height;
    const feldtexte = {};

    // Feld in mehreren Varianten ausschneiden und lesen. Varianten unterscheiden sich in
    // Formularfarbe (aus/an) und Schrifthöhe – auf Kopien ohne farbigen Vordruck sind
    // „Farbe aus“ und „Farbe an“ fast dasselbe Bild; mit anderer Schrifthöhe sind die
    // Lesungen unabhängiger und machen seltener denselben Fehler.
    async function liesFeld(name, bereich, opt) {
      const versuche = [];
      for (const v of opt.varianten) {
        const bild = ausschnitt(gerade, inPixel(bereich, W, H, opt.zugabe), {
          farbeAus: v.farbeAus, linien: v.linien ?? opt.linien ?? true, innenKasten: opt.innenKasten ?? false,
          schrifthoehe: v.schrifthoehe ?? null, ersatzFaktor: ersatz,
        });
        const r = await erkennung.lies(bild, { psm: opt.psm, zeichen: opt.zeichen ?? '', woerter: false });
        versuche.push({ farbeAus: v.farbeAus, faktor: bild.dataset.faktor, text: r.text.trim(), konfidenz: r.konfidenz });
        verwerfe(bild);
      }
      feldtexte[name] = versuche;
      return versuche;
    }

    // Datum: dreimal lesen (zwei Ausschnitt-Varianten, Durchgang 1); sicher nur bei
    // Übereinstimmung von mindestens zwei Lesungen ohne Widerspruch.
    // PSM 6 (Textblock) ohne Zeichenliste: PSM 8 („ein Wort“) scheiterte, sobald noch
    // etwas anderes im Ausschnitt stand (29.11.2026: 22 statt 5–7 von 30 richtig).
    // Lesungen unter 20 % Konfidenz zählen nicht mit.
    const vDatum = await liesFeld('datum', lage.bereiche.datum, { psm: '6', zeichen: '', varianten: SCHRIFT.datum });
    const d1Datum = imBereich(lage.bereiche.datum);
    vDatum.push({ art: 'durchgang1', text: d1Datum });
    const datumsLesungen = [
      ...vDatum.filter((v) => !v.art && (v.konfidenz ?? 0) >= 20).map((v) => deuteDatum(v.text, heute)),
      deuteDatum(d1Datum, heute),
    ];
    const datum = waehleKonsens(datumsLesungen);

    // ICD: dreimal lesen (Ausschnitt mit/ohne Formularfarbe, Durchgang 1); sicher nur,
    // wenn mindestens zwei saubere Lesungen dieselben Codes ergeben und keine andere.
    const bIcd = icdBereich(lage);
    const vIcd = await liesFeld('icd', bIcd, { psm: '6', zeichen: ZEICHEN.icd, varianten: SCHRIFT.icd });
    const d1Icd = imBereich(bIcd);
    const icdLesungen = [
      ...vIcd.map((v) => deuteIcd(v.text)),
      deuteIcd(d1Icd),
    ];
    const icd = waehleIcdKonsens(icdLesungen);
    vIcd.push({ art: 'durchgang1', text: d1Icd });

    // Gruppe: Kasteninneres auf feste Schrifthöhe; Zeichen zusammenschieben (ein Zeichen
    // pro Kästchen), als Wort lesen und das erste Zeichen einzeln. Sicher nur, wenn
    // mindestens zwei Lesungen denselben ersten Buchstaben ergeben und keine einen anderen.
    const gruppenLesungen = [];
    for (const { farbeAus, schrifthoehe } of SCHRIFT.gruppe) {
      const kasten = ausschnitt(gerade, inPixel(lage.bereiche.gruppe, W, H), {
        farbeAus, linien: true, innenKasten: true, schrifthoehe, ersatzFaktor: ersatz,
      });
      const z = zeichenZusammenschieben(kasten);
      verwerfe(kasten);
      if (!z) { gruppenLesungen.push({ art: 'kasten', farbeAus, text: '' }); continue; }
      const alsWort = await erkennung.lies(z.wort, { psm: '8', zeichen: ZEICHEN.gruppe, woerter: false });
      gruppenLesungen.push({ art: 'wort', farbeAus, text: alsWort.text.trim(), konfidenz: alsWort.konfidenz });
      const erstes = await erkennung.lies(z.zeichen[0], { psm: '10', zeichen: ZEICHEN.gruppe, woerter: false });
      gruppenLesungen.push({ art: 'erstes', farbeAus, text: erstes.text.trim().slice(0, 1), konfidenz: erstes.konfidenz });
      verwerfe(z.wort);
      z.zeichen.forEach(verwerfe);
    }
    gruppenLesungen.push({ art: 'durchgang1', text: imBereich(lage.bereiche.gruppe) });
    feldtexte.gruppe = gruppenLesungen;
    const gruppenKandidaten = gruppenLesungen.map((l) => ({
      ...deuteGruppe(l.text), quelle: l.art === 'durchgang1' ? 'blatt' : l.farbeAus ? '32px' : '48px',
    }));
    const gruppe = waehleGruppe(gruppenKandidaten);

    const vKlar = await liesFeld('klartext', lage.bereiche.klartext, { psm: '6', linien: true, varianten: [{ farbeAus: true }] });
    const klartext = deuteKlartext(vKlar[0].text, vKlar[0].konfidenz);

    const felder = { datum, icd, gruppe, klartext };
    const vorNachlesen = { datum, icd, gruppe };
    const tn = performance.now();

    // Die zweite Bildaufbereitung arbeitet auf den ursprünglichen Pixeln.
    // Frühere Lesungen bleiben als Gegenstimmen erhalten.
    let nachlesenFehler = false;
    async function liesErneut(name, bereich, optionen) {
      if (nachlesenFehler) return null;
      liestNach = true;
      let bild;
      try {
        bild = ausschnitt(gerade, inPixel(bereich, W, H), optionen);
        const r = await erkennung.lies(bild, { psm: '6', zeichen: '', woerter: false, sauvola: true });
        const lesung = { nachgelesen: true, text: r.text.trim(), konfidenz: r.konfidenz };
        feldtexte[name].push(lesung);
        return lesung;
      } catch {
        // Bereits erkannte Felder bleiben auch bei einem Fehler im Zusatzlauf nutzbar.
        nachlesenFehler = true;
        return null;
      } finally {
        if (bild) verwerfe(bild);
      }
    }
    if (lage.lageSicher) {
      if (!icd.sicher && !icd.widerspruch) {
        const r = await liesErneut('icd', bIcd, { farbeAus: true, linien: false, schrifthoehe: 40, ersatzFaktor: ersatz });
        if (r) felder.icd = waehleIcdKonsens([...icdLesungen, deuteIcd(r.text)]);
      }
      if (!datum.sicher && new Set(datumsLesungen.map((l) => l.wert).filter(Boolean)).size <= 1) {
        const r = await liesErneut('datum', lage.bereiche.datum, { farbeAus: true, linien: false, schrifthoehe: 40, ersatzFaktor: ersatz });
        if (r && r.konfidenz >= 20) felder.datum = waehleKonsens([...datumsLesungen, deuteDatum(r.text, heute)]);
      }
      if (!gruppe.sicher && new Set(gruppenKandidaten.map((l) => l.buchstabe).filter(Boolean)).size <= 1) {
        const r = await liesErneut('gruppe', lage.bereiche.gruppe, { farbeAus: true, linien: true, innenKasten: true, schrifthoehe: 40, ersatzFaktor: ersatz });
        const kandidat = deuteGruppe(r?.text);
        if (kandidat.buchstabe) felder.gruppe = waehleGruppe([...gruppenKandidaten, { ...kandidat, quelle: 'nachlesen' }]);
      }
    } else {
      for (const f of Object.values(felder)) {
        if (f.sicher) { f.sicher = false; f.grund = lage.hinweis; }
      }
    }
    zeiten.nachlesenMs = liestNach ? performance.now() - tn : 0;
    zeiten.felderMs = performance.now() - tf;
    zeiten.gesamtMs = performance.now() - t0;
    return { felder, vorNachlesen, nachlesenFehler, bild, zeiten, lage, winkel: d1.winkel,
      icdRahmen: inPixel(bIcd, W, H), rohtext: d1.text, feldtexte };
  } finally {
    if (erkennung) await erkennung.beende();
    for (const b of bilder) verwerfe(b);
  }
}
