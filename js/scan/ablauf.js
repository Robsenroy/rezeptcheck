// Ablauf eines Scans (Stufe 2):
//   1. Foto in voller Auflösung laden (nur Arbeitsspeicher)
//   2. Durchgang 1: verkleinerte Graustufen-Kopie lesen -> Wörter, Positionen, Drehwinkel
//   3. Formularbeschriftungen finden, Feldbereiche bestimmen
//   4. Jedes Feld einzeln aus dem Farbfoto in voller Auflösung ausschneiden
//      (Formularfarbe aus, Kästchenlinien weg) und mit eigener Zeichenliste lesen
//   5. Alle Bilder verwerfen, Worker beenden
// Ergebnis: { felder: { datum, icd, gruppe, klartext }, zeiten, lage, rohtext, feldtexte }

import { ladeFoto, verkleinereGrau, drehe, ausschnitt, zeichenZusammenschieben, verwerfe, LANGE_SEITE } from './bild.js';
import { oeffneErkennung } from './ocr.js';
import {
  worteAus, bestimmeLage, textImBereich, deuteDatum, deuteIcd, deuteGruppe, deuteKlartext,
  waehleKonsens, waehleEindeutig,
} from './felder.js';

const ZEICHEN = {
  datum: '0123456789.',
  icd: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.*†+',
  gruppe: 'DFNQ',   // nur DF, NF, QF; UI1/UI2 werden nicht gescannt
};

// Bereich in Prozent -> Pixel im vollen Bild, mit etwas Zugabe ringsum
function inPixel(b, breite, hoehe, zugabe = 0.6) {
  return {
    x0: ((b.x0 - zugabe) / 100) * breite, y0: ((b.y0 - zugabe) / 100) * hoehe,
    x1: ((b.x1 + zugabe) / 100) * breite, y1: ((b.y1 + zugabe) / 100) * hoehe,
  };
}

export async function scanneRezept(datei, { heute, fortschritt = () => {}, einstellungen = {} } = {}) {
  const zeiten = {};
  const t0 = performance.now();
  const bilder = [];
  let erkennung = null;

  try {
    fortschritt('Foto wird vorbereitet', 0);
    const voll = await ladeFoto(datei);
    bilder.push(voll);
    const { canvas: klein } = verkleinereGrau(voll, einstellungen.seite ?? LANGE_SEITE);
    bilder.push(klein);
    zeiten.vorbereitenMs = performance.now() - t0;

    erkennung = await oeffneErkennung(fortschritt);
    zeiten.ladenMs = erkennung.ladeMs;

    fortschritt('Rezept wird gelesen', 0.3);
    const d1 = await erkennung.lies(klein, { drehenAuto: true, psm: einstellungen.psm ?? '6' });
    zeiten.durchgang1Ms = d1.dauerMs;
    const worte = worteAus(d1.bloecke);
    const lage = bestimmeLage(worte, klein.width, klein.height);

    // Volles Bild genauso drehen wie Tesseract im ersten Durchgang
    const gerade = drehe(voll, d1.winkel);
    if (gerade !== voll) bilder.push(gerade);

    fortschritt('Felder werden gelesen', 0.6);
    const tf = performance.now();
    const W = gerade.width, H = gerade.height;
    const feldtexte = {};

    async function liesFeld(name, opt) {
      const versuche = [];
      for (const farbeAus of opt.farbeVarianten ?? [true, false]) {
        const bild = ausschnitt(gerade, inPixel(lage.bereiche[name], W, H, opt.zugabe), {
          farbeAus, linien: opt.linien ?? true, innenKasten: opt.innenKasten ?? false,
        });
        const r = await erkennung.lies(bild, { psm: opt.psm, zeichen: opt.zeichen ?? '', woerter: false });
        verwerfe(bild);
        versuche.push({ farbeAus, text: r.text.trim(), konfidenz: r.konfidenz });
        if (opt.genugWenn?.(r.text)) break;
      }
      feldtexte[name] = versuche;
      return versuche;
    }

    // Datum: Ausschnitt; zusätzlich was Durchgang 1 im selben Bereich gelesen hat
    // Datum: immer dreimal lesen (Ausschnitt mit/ohne Formularfarbe, Durchgang 1);
    // sicher nur bei Übereinstimmung von mindestens zwei Lesungen ohne Widerspruch
    // PSM 8 (ein Wort): PSM 7 hat bei test8 den Tag mit 0 % Konfidenz falsch gelesen.
    // Lesungen unter 20 % Konfidenz zählen nicht mit.
    const vDatum = await liesFeld('datum', { psm: '8', zeichen: ZEICHEN.datum });
    const datum = waehleKonsens([
      ...vDatum.filter((v) => (v.konfidenz ?? 0) >= 20).map((v) => deuteDatum(v.text, heute)),
      deuteDatum(textImBereich(worte, lage.bereiche.datum, klein.width, klein.height), heute),
    ]);

    const vIcd = await liesFeld('icd', { psm: '6', zeichen: ZEICHEN.icd, genugWenn: (t) => deuteIcd(t).sicher });
    const icd = waehle(vIcd.map((v) => deuteIcd(v.text)), (a, b) => b.codes.length - a.codes.length);

    // Gruppe: Kasteninneres; Zeichen zusammenschieben (ein Zeichen pro Kästchen),
    // als Wort lesen, sonst Zeichen einzeln. Sicher nur bei übereinstimmenden exakten Treffern.
    const gruppenLesungen = [];
    for (const farbeAus of [true, false]) {
      const kasten = ausschnitt(gerade, inPixel(lage.bereiche.gruppe, W, H), { farbeAus, linien: true, innenKasten: true });
      const z = zeichenZusammenschieben(kasten);
      verwerfe(kasten);
      if (!z) { gruppenLesungen.push({ art: 'kasten', farbeAus, text: '' }); continue; }
      const alsWort = await erkennung.lies(z.wort, { psm: '8', zeichen: ZEICHEN.gruppe, woerter: false });
      gruppenLesungen.push({ art: 'wort', farbeAus, text: alsWort.text.trim(), konfidenz: alsWort.konfidenz });
      if (!deuteGruppe(alsWort.text).sicher) {
        let einzeln = '';
        for (const c of z.zeichen) {
          const r = await erkennung.lies(c, { psm: '10', zeichen: ZEICHEN.gruppe, woerter: false });
          einzeln += r.text.trim();
        }
        gruppenLesungen.push({ art: 'einzeln', farbeAus, text: einzeln });
      }
      verwerfe(z.wort);
      z.zeichen.forEach(verwerfe);
      if (gruppenLesungen.some((l) => deuteGruppe(l.text).sicher)) break;
    }
    feldtexte.gruppe = gruppenLesungen;
    const gruppe = waehleEindeutig([
      ...gruppenLesungen.map((l) => deuteGruppe(l.text)),
      deuteGruppe(textImBereich(worte, lage.bereiche.gruppe, klein.width, klein.height)),
    ]);

    const vKlar = await liesFeld('klartext', { psm: '6', linien: true, farbeVarianten: [true] });
    const klartext = deuteKlartext(vKlar[0].text, vKlar[0].konfidenz);

    zeiten.felderMs = performance.now() - tf;
    zeiten.gesamtMs = performance.now() - t0;

    // Ist die Lage der Felder unsicher, ist jedes Feld unsicher
    const felder = { datum, icd, gruppe, klartext };
    if (!lage.lageSicher) {
      for (const f of Object.values(felder)) {
        if (f.sicher) { f.sicher = false; f.grund = lage.hinweis; }
      }
    }
    return { felder, zeiten, lage, winkel: d1.winkel, rohtext: d1.text, feldtexte };
  } finally {
    if (erkennung) await erkennung.beende();
    for (const b of bilder) verwerfe(b);
  }
}

// Erster sicherer Kandidat, sonst der erste mit Wert, sonst der erste
function waehle(kandidaten, sortierung) {
  const liste = sortierung ? [...kandidaten].sort(sortierung) : kandidaten;
  return liste.find((k) => k.sicher) ?? liste.find((k) => k.wert) ?? liste[0];
}

