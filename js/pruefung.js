// Prüft ein Rezept. Diese Datei kennt keine Oberfläche: Sie bekommt Text
// und liefert ein Ergebnis-Objekt. Version 2 (Scan) nutzt sie unverändert.
//
// Aufruf:
//   pruefeRezept(
//     { ausstellungsdatum: '20.11.2026', behandlungsbeginn: '2026-11-27', dringlich: false,
//       diagnosegruppe: 'DF', icdText: 'E11.40† G63.2*', klartext: '' },
//     regeln,                      // Inhalt von regeln.json
//     { j: 2026, m: 11, t: 27 }    // heute
//   )
//
// Ergebnis:
//   status:      'gruen' | 'gelb' | 'rot'  = die schlechteste Einzelprüfung
//   regelfehler: [Text]  (nur wenn regeln.json kaputt ist, dann immer Rot)
//   frist:    { status, meldungen: [{ feld, regel, text }], letzterBehandlungstag,
//               tageBisFristende, fristTage }
//   diagnose: { status, gruende: [Text], hinweise: [Text], codes }   (aus icdPruefung.js)

import { parseDatum, plusTage, tageZwischen, formatDatum, formatDatumLang } from './datum.js';
import { pruefeDiagnose } from './icdPruefung.js';
import { validiereRegeln } from './regeln.js';

const RANG = { gruen: 0, gelb: 1, rot: 2 };
export const schlechtester = (...stati) => stati.reduce((a, b) => (RANG[b] > RANG[a] ? b : a), 'gruen');

export function pruefeRezept(eingabe, regeln, heute) {
  // Ohne einwandfreie Regeln wird nichts als gültig gemeldet.
  const regelPruefung = validiereRegeln(regeln);
  if (!regelPruefung.ok) {
    return {
      status: 'rot',
      regelfehler: [
        'Die Prüfregeln (regeln.json) sind fehlerhaft. Bitte nicht behandeln, bevor das behoben ist.',
        ...regelPruefung.fehler,
      ],
      frist: null,
      diagnose: null,
    };
  }

  const frist = pruefeFrist(eingabe, regeln, heute);
  const diagnose = pruefeDiagnoseTeil(eingabe, regeln);
  return {
    status: schlechtester(frist.status, diagnose.status),
    regelfehler: [],
    frist,
    diagnose,
  };
}

// --- Datum und Frist --------------------------------------------------------

function pruefeFrist(eingabe, regeln, heute) {
  const meldungen = [];
  const fehler = (feld, regel, text) => meldungen.push({ feld, regel, text });
  const ergebnis = { status: 'gruen', meldungen, letzterBehandlungstag: null, tageBisFristende: null, fristTage: null };

  const dringlich = Boolean(eingabe.dringlich);
  const frist = dringlich ? regeln.fristTageDringlich : regeln.fristTage;
  ergebnis.fristTage = frist;

  const ausstellung = parseDatum(eingabe.ausstellungsdatum);
  if (!ausstellung.ok) {
    if (ausstellung.grund === 'leer') {
      fehler('ausstellungsdatum', 'datum-leer', 'Bitte das Ausstellungsdatum vom Rezept eingeben.');
    } else {
      fehler('ausstellungsdatum', 'datum-ungueltig',
        `„${String(eingabe.ausstellungsdatum).trim()}“ ist kein gültiges Ausstellungsdatum. Bitte auf dem Rezept nachsehen.`);
    }
  }

  const beginn = parseDatum(eingabe.behandlungsbeginn);
  if (!beginn.ok) {
    if (beginn.grund === 'leer') {
      fehler('behandlungsbeginn', 'beginn-leer', 'Bitte den Behandlungsbeginn eingeben.');
    } else {
      fehler('behandlungsbeginn', 'beginn-ungueltig',
        `„${String(eingabe.behandlungsbeginn).trim()}“ ist kein gültiger Behandlungsbeginn.`);
    }
  }

  if (ausstellung.ok) {
    const a = ausstellung.datum;
    // Ausstellungstag = Tag 0, letzter erlaubter Tag = Tag "frist"
    const letzterTag = plusTage(a, frist);
    ergebnis.letzterBehandlungstag = letzterTag;
    ergebnis.tageBisFristende = tageZwischen(heute, letzterTag);

    if (tageZwischen(heute, a) > 0) {
      fehler('ausstellungsdatum', 'datum-zukunft',
        `Das Ausstellungsdatum ${formatDatum(a)} liegt in der Zukunft. Bitte das Datum auf dem Rezept prüfen.`);
    }

    if (beginn.ok) {
      const b = beginn.datum;
      const abstand = tageZwischen(a, b);
      if (abstand < 0) {
        fehler('behandlungsbeginn', 'beginn-vor-ausstellung',
          `Der Behandlungsbeginn (${formatDatum(b)}) liegt vor dem Ausstellungsdatum (${formatDatum(a)}). `
          + 'Vor der Ausstellung darf nicht behandelt werden.');
      } else if (abstand > frist) {
        const grund = dringlich
          ? `Bei dringlichem Behandlungsbedarf muss die Behandlung spätestens ${frist} Tage nach der Ausstellung beginnen.`
          : `Die Behandlung muss spätestens ${frist} Tage nach der Ausstellung beginnen.`;
        fehler('behandlungsbeginn', 'frist',
          `Die Frist ist überschritten. ${grund} Der Behandlungsbeginn ${formatDatum(b)} wäre Tag ${abstand}. `
          + `Letzter möglicher Behandlungsbeginn: ${formatDatumLang(letzterTag)}.`);
      }
    }
  }

  ergebnis.status = meldungen.length > 0 ? 'rot' : 'gruen';
  return ergebnis;
}

// --- Diagnose ---------------------------------------------------------------

function pruefeDiagnoseTeil(eingabe, regeln) {
  const gruppe = String(eingabe.diagnosegruppe ?? '').trim().toUpperCase();
  const bekannt = regeln.diagnosegruppen.map((g) => g.kuerzel);
  if (gruppe && !bekannt.includes(gruppe)) {
    return {
      status: 'rot',
      gruende: [`Die Diagnosegruppe „${gruppe}“ gibt es in den Prüfregeln nicht (${bekannt.join(', ')}).`],
      hinweise: [],
      codes: [],
    };
  }

  // Gruppen mit "geprueft": false (derzeit UI1/UI2) prüft die App nicht: immer Gelb.
  // Die Frist wird trotzdem geprüft (eigene Teilprüfung).
  const eintrag = regeln.diagnosegruppen.find((g) => g.kuerzel === gruppe);
  if (eintrag && eintrag.geprueft === false) {
    return {
      status: 'gelb',
      gruende: [`${gruppe} (${eintrag.bezeichnung}) wird von der App nicht geprüft – Diagnose bitte von Hand prüfen.`],
      hinweise: [],
      codes: [],
    };
  }

  // Das Jahr der Ausstellung wählt den Block der ICD-Tabelle.
  const a = parseDatum(eingabe.ausstellungsdatum);
  const datum = a.ok ? new Date(a.datum.j, a.datum.m - 1, a.datum.t) : undefined;

  return pruefeDiagnose({
    ausstellungsdatum: datum,
    diagnosegruppe: gruppe,
    icdText: eingabe.icdText ?? '',
    klartext: eingabe.klartext ?? '',
  }, regeln.icdTabelle);
}
