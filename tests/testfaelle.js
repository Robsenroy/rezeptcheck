// Alle Testfälle an einem Ort. Wird von tests.html (Browser) und
// run-node.js (Kommandozeile) benutzt.
//
// Ein Fall:
//   heute:    festes Datum, damit Tests nicht vom Kalender abhängen
//   eingabe:  genau das, was die Oberfläche (oder später der Scan) liefert
//   erwartet:
//     status    Gesamtampel (schlechteste Einzelprüfung)
//     frist     Liste der Frist-Regeln, die anschlagen müssen ([] = Frist grün)
//     diagnose  Ampel der Diagnoseprüfung
//     text      (optional) Textstück, das in einer Meldung oder einem Hinweis vorkommen muss
//     letzterTag (optional)

import { pruefeRezept } from '../js/pruefung.js';
import { validiereRegeln } from '../js/regeln.js';
import { parseDatum, formatDatum } from '../js/datum.js';
import { fuehreFelderTestsAus } from './felder-testfaelle.js';

const HEUTE = '27.11.2026'; // Freitag

const rezept = (ueberschreiben = {}) => ({
  ausstellungsdatum: '20.11.2026',
  behandlungsbeginn: '27.11.2026',
  dringlich: false,
  diagnosegruppe: 'DF',
  icdText: 'E11.74',
  klartext: '',
  ...ueberschreiben,
});

const ok = { status: 'gruen', frist: [], diagnose: 'gruen' };

// Absichtlich kaputte Regeldatei: Frist als Text, kein Stand, keine Tabelle
const KAPUTTE_REGELN = { fristTage: '28', diagnosegruppen: [{ kuerzel: 'DF', bezeichnung: 'x' }] };

export const testfaelle = [
  // --- Abnahme ---------------------------------------------------------------
  { nr: 'A1', name: 'Abnahme: E11.40† G63.2* ergibt Gelb mit Begründung',
    eingabe: rezept({ icdText: 'E11.40† G63.2*' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'E11.40: nicht in der Tabelle' } },
  { nr: 'A2', name: 'Abnahme: Rezept ohne Diagnose ergibt Rot',
    eingabe: rezept({ icdText: '', klartext: '' }),
    erwartet: { status: 'rot', frist: [], diagnose: 'rot', text: 'Weder ICD-Code noch Diagnose im Klartext' } },
  { nr: 'A3', name: 'L60.0 bei DF: konkrete Gruppe nennen',
    eingabe: rezept({ icdText: 'L60.0' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'L60.0 gehört zu UI1, UI2, nicht zu DF' } },
  { nr: 'A4', name: 'E13.74 A als einzige Diagnose ergibt Rot',
    eingabe: rezept({ icdText: 'E13.74 A' }),
    erwartet: { status: 'rot', frist: [], diagnose: 'rot', text: 'als ausgeschlossen (A)' } },

  // --- Datum und Frist ---------------------------------------------------------
  { nr: '1', name: 'Gültiges Rezept E11.74 / DF',
    eingabe: rezept(),
    erwartet: { ...ok, letzterTag: '18.12.2026' } },
  { nr: '5', name: 'Grenzfall Tag 28 (letzter Tag)',
    eingabe: rezept({ ausstellungsdatum: '30.10.2026' }),
    erwartet: { ...ok, letzterTag: '27.11.2026' } },
  { nr: '6', name: 'Grenzfall Tag 29 (abgelaufen)',
    eingabe: rezept({ ausstellungsdatum: '29.10.2026' }),
    erwartet: { status: 'rot', frist: ['frist'], diagnose: 'gruen', letzterTag: '26.11.2026', text: 'Do, 26.11.2026' } },
  { nr: '7', name: 'Beginn am Ausstellungstag (Tag 0)',
    eingabe: rezept({ behandlungsbeginn: '20.11.2026' }),
    erwartet: ok },
  { nr: '8', name: 'Termin in der Zukunft, innerhalb der Frist',
    eingabe: rezept({ behandlungsbeginn: '15.12.2026' }),
    erwartet: { ...ok, letzterTag: '18.12.2026' } },
  { nr: '9', name: 'Ausstellungsdatum in der Zukunft',
    eingabe: rezept({ ausstellungsdatum: '30.11.2026', behandlungsbeginn: '30.11.2026' }),
    erwartet: { status: 'rot', frist: ['datum-zukunft'], diagnose: 'gruen' } },
  { nr: '10', name: 'Datum gibt es nicht (31.02.)',
    eingabe: rezept({ ausstellungsdatum: '31.02.2026' }),
    erwartet: { status: 'rot', frist: ['datum-ungueltig'], diagnose: 'gruen', text: 'Ausstellungsjahr unbekannt' } },
  { nr: '11', name: 'Ausstellungsdatum fehlt',
    eingabe: rezept({ ausstellungsdatum: '' }),
    erwartet: { status: 'rot', frist: ['datum-leer'], diagnose: 'gruen' } },
  { nr: '12', name: 'Beginn vor Ausstellung',
    eingabe: rezept({ behandlungsbeginn: '19.11.2026' }),
    erwartet: { status: 'rot', frist: ['beginn-vor-ausstellung'], diagnose: 'gruen' } },
  { nr: '17', name: 'Frist rot + Diagnose gelb = Rot',
    eingabe: rezept({ ausstellungsdatum: '29.10.2026', diagnosegruppe: 'NF' }),
    erwartet: { status: 'rot', frist: ['frist'], diagnose: 'gelb', text: 'E11.74 gehört zu DF, nicht zu NF' } },
  { nr: '18', name: 'Zeitumstellung (25.10.) liegt in der Frist',
    eingabe: rezept({ ausstellungsdatum: '20.10.2026', behandlungsbeginn: '17.11.2026' }),
    erwartet: { ...ok, letzterTag: '17.11.2026' } },
  { nr: '19', name: 'Schaltjahr 2028 (heute = 01.03.2028), Tabelle 2026 als Ersatz', heute: '01.03.2028',
    eingabe: rezept({ ausstellungsdatum: '10.02.2028', behandlungsbeginn: '09.03.2028' }),
    erwartet: { ...ok, letzterTag: '09.03.2028', text: 'Tabelle 2026 verwendet, 2028 noch nicht geprüft' } },
  { nr: '20', name: 'Kaputte Regeldatei: niemals Grün',
    regeln: KAPUTTE_REGELN,
    eingabe: rezept(),
    erwartet: { status: 'rot', regelfehler: true } },
  { nr: '21', name: 'Dringlich: Tag 14 (letzter Tag)',
    eingabe: rezept({ ausstellungsdatum: '13.11.2026', dringlich: true }),
    erwartet: { ...ok, letzterTag: '27.11.2026' } },
  { nr: '22', name: 'Dringlich: Tag 15 (abgelaufen)',
    eingabe: rezept({ ausstellungsdatum: '12.11.2026', dringlich: true }),
    erwartet: { status: 'rot', frist: ['frist'], diagnose: 'gruen', letzterTag: '26.11.2026', text: 'dringlichem' } },
  { nr: '22a', name: 'UI1 Tag 28: Frist grün, Diagnose gelb (nicht geprüft)',
    eingabe: rezept({ ausstellungsdatum: '30.10.2026', icdText: 'L60.0', diagnosegruppe: 'UI1' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', letzterTag: '27.11.2026', text: 'wird von der App nicht geprüft' } },
  { nr: '22b', name: 'UI1 dringlich Tag 15: Frist bleibt Rot',
    eingabe: rezept({ ausstellungsdatum: '12.11.2026', icdText: 'L60.0', diagnosegruppe: 'UI1', dringlich: true }),
    erwartet: { status: 'rot', frist: ['frist'], diagnose: 'gelb', letzterTag: '26.11.2026' } },
  { nr: '23', name: 'Nicht dringlich: Tag 15 ist in Ordnung',
    eingabe: rezept({ ausstellungsdatum: '12.11.2026' }),
    erwartet: { ...ok, letzterTag: '10.12.2026' } },
  { nr: '32', name: 'Behandlungsbeginn fehlt',
    eingabe: rezept({ behandlungsbeginn: '' }),
    erwartet: { status: 'rot', frist: ['beginn-leer'], diagnose: 'gruen' } },
  { nr: '33', name: 'Jahr zweistellig (20.11.26) und Datumsfeld-Form (2026-11-27)',
    eingabe: rezept({ ausstellungsdatum: '20.11.26', behandlungsbeginn: '2026-11-27' }),
    erwartet: { ...ok, letzterTag: '18.12.2026' } },

  // --- Jahresblock der ICD-Tabelle ------------------------------------------------
  { nr: 'J1', name: '2027: Tabelle 2026 wird verwendet, bleibt Grün', heute: '10.01.2027',
    eingabe: rezept({ ausstellungsdatum: '05.01.2027', behandlungsbeginn: '10.01.2027', icdText: 'E13.74' }),
    erwartet: { ...ok, text: 'Tabelle 2026 verwendet, 2027 noch nicht geprüft' } },
  { nr: 'J2', name: '2027 ohne Diagnose: Rot (vor der Jahresprüfung)', heute: '10.01.2027',
    eingabe: rezept({ ausstellungsdatum: '05.01.2027', behandlungsbeginn: '10.01.2027', icdText: '' }),
    erwartet: { status: 'rot', frist: [], diagnose: 'rot' } },

  // --- Codes und Sonderfälle -----------------------------------------------------
  { nr: 'C1', name: 'G64 ohne Punkt / NF',
    eingabe: rezept({ icdText: 'G64', diagnosegruppe: 'NF' }),
    erwartet: ok },
  { nr: 'C2', name: 'Leerzeichen, Kleinbuchstaben, Kennzeichen G',
    eingabe: rezept({ icdText: ' e11.74 g ' }),
    erwartet: ok },
  { nr: 'C3', name: 'E13.74 bei DF (neu in der Tabelle)',
    eingabe: rezept({ icdText: 'E13.74' }),
    erwartet: ok },
  { nr: 'C4', name: 'G62.8 nicht endstellig',
    eingabe: rezept({ icdText: 'G62.8', diagnosegruppe: 'NF' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'nicht endstellig (gültig: G62.80, G62.88)' } },
  { nr: 'C5', name: 'G62.80 einzeln',
    eingabe: rezept({ icdText: 'G62.80', diagnosegruppe: 'NF' }),
    erwartet: ok },
  { nr: 'C5b', name: 'G62.88 einzeln',
    eingabe: rezept({ icdText: 'G62.88', diagnosegruppe: 'NF' }),
    erwartet: ok },
  { nr: 'C5c', name: 'G62.83 (aus der Tabelle entfernt): Gelb, nicht in der Tabelle',
    eingabe: rezept({ icdText: 'G62.83', diagnosegruppe: 'NF' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'G62.83: nicht in der Tabelle' } },
  { nr: 'C5d', name: 'G62.81 und G62.87 ebenfalls Gelb, nicht in der Tabelle',
    eingabe: rezept({ icdText: 'G62.81 G62.87', diagnosegruppe: 'NF' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'G62.87: nicht in der Tabelle' } },
  { nr: 'C5e', name: 'Feld „pruefen“ funktioniert weiter (Testtabelle)',
    regeln: {
      stand: '2026-11-28', fristTage: 28, fristTageDringlich: 14,
      diagnosegruppen: [{ kuerzel: 'NF', bezeichnung: 'Neuropathie' }],
      icdTabelle: { 2026: { codes: { 'G62.83': { gruppen: ['NF'], typ: 'primaer', pruefen: 'Eintrag noch nicht bestätigt' } } } },
    },
    eingabe: rezept({ icdText: 'G62.83', diagnosegruppe: 'NF' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'G62.83: Eintrag noch nicht bestätigt.' } },
  { nr: 'C6', name: 'G61.0 nur bedingt',
    eingabe: rezept({ icdText: 'G61.0', diagnosegruppe: 'NF' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'nur bei entsprechender Fußschädigung' } },
  { nr: 'C7', name: 'Sterncode G63.2* allein',
    eingabe: rezept({ icdText: 'G63.2*' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'Sterncode ohne zugehörigen Primärcode' } },
  { nr: 'C8', name: 'E11.74† G63.2* (Kreuz + Stern, beide bekannt)',
    eingabe: rezept({ icdText: 'E11.74† G63.2*' }),
    erwartet: ok },
  { nr: 'C9', name: 'Kreuz als + gelesen: E11.74+G63.2*',
    eingabe: rezept({ icdText: 'E11.74+G63.2*' }),
    erwartet: ok },
  { nr: 'C10', name: 'Zusatzcode G82.64 allein bei QF',
    eingabe: rezept({ icdText: 'G82.64', diagnosegruppe: 'QF' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'Kein Code gefunden, der sicher zu QF passt' } },
  { nr: 'C11', name: 'G82.12 mit Zusatzcode G82.64 bei QF',
    eingabe: rezept({ icdText: 'G82.12 G82.64', diagnosegruppe: 'QF' }),
    erwartet: ok },
  { nr: 'C12', name: 'L60.0 R bei UI1: Gelb, wird von der App nicht geprüft',
    eingabe: rezept({ icdText: 'L60.0 R', diagnosegruppe: 'UI1' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'UI1 (Eingewachsener Nagel (Nagelspange)) wird von der App nicht geprüft' } },
  { nr: 'C13', name: 'UI2 ohne Diagnose: ebenfalls nur Gelb (nicht geprüft)',
    eingabe: rezept({ icdText: '', diagnosegruppe: 'UI2' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'UI2 (Eingewachsener Nagel (Nagelspange)) wird von der App nicht geprüft' } },
  { nr: 'C14', name: 'Unbekannter Code M79.6',
    eingabe: rezept({ icdText: 'M79.6' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'M79.6: nicht in der Tabelle' } },
  { nr: 'C15', name: 'E11.74 bei NF: konkrete Gruppe',
    eingabe: rezept({ diagnosegruppe: 'NF' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'E11.74 gehört zu DF, nicht zu NF' } },
  { nr: 'C16', name: 'Komma statt Punkt, Kennzeichen G und Seite R',
    eingabe: rezept({ icdText: 'e11,74 gr' }),
    erwartet: ok },
  { nr: 'C17', name: 'Mehrere Codes mit Komma/Semikolon getrennt',
    eingabe: rezept({ icdText: 'E11.74, G63.2*; E10.75' }),
    erwartet: ok },

  // --- Kennzeichen A, V, Z ---------------------------------------------------------
  { nr: 'K1', name: 'A neben gültiger Diagnose: zählt nicht, bleibt Grün',
    eingabe: rezept({ icdText: 'E11.74 A E13.74' }),
    erwartet: { ...ok, text: 'zählt nicht als Diagnose' } },
  { nr: 'K2', name: 'A + Klartext bei DF: Klartext zählt, Gelb',
    eingabe: rezept({ icdText: 'E13.74 A', klartext: 'Diabetisches Fußsyndrom Wagner 1' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'Klartextdiagnose vorhanden' } },
  { nr: 'K3', name: 'V (Verdacht) ergibt Gelb',
    eingabe: rezept({ icdText: 'E11.74 V' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'Verdachtsdiagnose (V)' } },
  { nr: 'K4', name: 'Z (Zustand nach) ergibt Gelb',
    eingabe: rezept({ icdText: 'G64 Z', diagnosegruppe: 'NF' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: '„Zustand nach“ (Z)' } },
  { nr: 'K5', name: 'V + falsche Gruppe: beide Gründe',
    eingabe: rezept({ icdText: 'E11.74V', diagnosegruppe: 'NF' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'E11.74 gehört zu DF, nicht zu NF' } },
  { nr: 'K6', name: 'Kreuz † und Seite L werden ignoriert',
    eingabe: rezept({ icdText: 'E10.75†L' }),
    erwartet: ok },

  // --- Eingabefehler ------------------------------------------------------------------
  { nr: 'F1', name: 'E11.745 allein: falsches Format, Gelb',
    eingabe: rezept({ icdText: 'E11.745' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'nicht erkannt: „E11.745“ – Code prüfen.' } },
  { nr: 'F2', name: 'E117.4 allein: Gelb',
    eingabe: rezept({ icdText: 'E117.4' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'nicht erkannt: „E117.4“ – Code prüfen.' } },
  { nr: 'F3', name: '11.74 (Buchstabe fehlt) allein: Gelb',
    eingabe: rezept({ icdText: '11.74' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'nicht erkannt: „11.74“ – Code prüfen.' } },
  { nr: 'F4', name: 'E11.74 neben E11.745: Gelb, Tippfehler wird genannt',
    eingabe: rezept({ icdText: 'E11.74 E11.745' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'nicht erkannt: „E11.745“ – Code prüfen.' } },
  { nr: 'F5', name: 'Unlesbarer Rest neben gültigem Code: Gelb',
    eingabe: rezept({ icdText: 'E11.74 laut Arzt' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'nicht erkannt: „LAUT ARZT“ – Code prüfen.' } },
  { nr: 'F8', name: 'Falsches Format im Jahr 2027 allein: Gelb, nicht Rot', heute: '10.01.2027',
    eingabe: rezept({ ausstellungsdatum: '05.01.2027', behandlungsbeginn: '10.01.2027', icdText: 'E11.745' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'nicht erkannt: „E11.745“' } },
  { nr: 'F9', name: 'A-Code + falsches Format: Gelb (nicht eindeutig leer)',
    eingabe: rezept({ icdText: 'E13.74 A E11.745' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'zählt nicht als Diagnose' } },
  { nr: 'F6', name: 'Diagnosegruppe nicht gewählt: Rot',
    eingabe: rezept({ diagnosegruppe: '' }),
    erwartet: { status: 'rot', frist: [], diagnose: 'rot', text: 'Keine Diagnosegruppe angegeben' } },
  { nr: 'F7', name: 'Unbekannte Diagnosegruppe XY: Rot',
    eingabe: rezept({ diagnosegruppe: 'XY' }),
    erwartet: { status: 'rot', frist: [], diagnose: 'rot' } },

  // --- Klartext -------------------------------------------------------------------------
  { nr: 'T1', name: 'QF nur Klartext: Gelb',
    eingabe: rezept({ icdText: '', klartext: 'Querschnittlähmung Th10', diagnosegruppe: 'QF' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'auf Therapierelevanz prüfen' } },
  { nr: 'T2', name: 'NF nur Klartext: Gelb mit Klartext-Hinweis',
    eingabe: rezept({ icdText: '', klartext: 'Beispieldiagnose', diagnosegruppe: 'NF' }),
    erwartet: { status: 'gelb', frist: [], diagnose: 'gelb', text: 'Klartextdiagnose vorhanden' } },
  { nr: 'R-UI', name: 'Regeldatei: „geprueft“ muss true/false sein',
    regeln: { stand: '2026-11-28', fristTage: 28, fristTageDringlich: 14,
      diagnosegruppen: [{ kuerzel: 'UI1', bezeichnung: 'x', geprueft: 'nein' }],
      icdTabelle: { 2026: { codes: { 'L60.0': { gruppen: ['UI1'], typ: 'primaer' } } } } },
    eingabe: rezept({ diagnosegruppe: 'UI1' }),
    erwartet: { status: 'rot', regelfehler: true } },
  { nr: 'T3', name: 'Passender Code + Klartext: Grün',
    eingabe: rezept({ klartext: 'Diabetisches Fußsyndrom' }),
    erwartet: ok },
];

// Tests für die Regeldatei selbst
const gueltigeBasis = () => ({
  stand: '2026-11-28', fristTage: 28, fristTageDringlich: 14,
  diagnosegruppen: [{ kuerzel: 'DF', bezeichnung: 'Diabetisches Fußsyndrom' }],
  icdTabelle: { 2026: { codes: { 'E11.74': { gruppen: ['DF'], typ: 'primaer' } } } },
});

export const regeldateiTests = [
  { nr: 'R1', name: 'regeln.json ist einwandfrei', regeln: null /* = echte Datei */, erwartetOk: true },
  { nr: 'R2', name: 'Kleinste gültige Regeldatei wird angenommen', regeln: gueltigeBasis(), erwartetOk: true },
  { nr: 'R3', name: 'Fehlende Dringlich-Frist wird erkannt', erwartetOk: false,
    regeln: { ...gueltigeBasis(), fristTageDringlich: undefined } },
  { nr: 'R4', name: 'Falsch geschriebener Code wird erkannt', erwartetOk: false,
    regeln: { ...gueltigeBasis(), icdTabelle: { 2026: { codes: { 'E11 74': { gruppen: ['DF'], typ: 'primaer' } } } } } },
  { nr: 'R5', name: 'Unbekannte Gruppe in der Tabelle wird erkannt', erwartetOk: false,
    regeln: { ...gueltigeBasis(), icdTabelle: { 2026: { codes: { 'E11.74': { gruppen: ['XX'], typ: 'primaer' } } } } } },
  { nr: 'R6', name: 'Nicht endstellig ohne vorhandene Untercodes wird erkannt', erwartetOk: false,
    regeln: { ...gueltigeBasis(), icdTabelle: { 2026: { codes: {
      'G62.8': { gruppen: ['DF'], typ: 'primaer', endstellig: false, unterteilung: ['G62.80'] } } } } } },
  { nr: 'R7', name: 'Unbekannter Typ wird erkannt', erwartetOk: false,
    regeln: { ...gueltigeBasis(), icdTabelle: { 2026: { codes: { 'E11.74': { gruppen: ['DF'], typ: 'haupt' } } } } } },
  { nr: 'R8', name: 'Leerer Prüfhinweis wird erkannt', erwartetOk: false,
    regeln: { ...gueltigeBasis(), icdTabelle: { 2026: { codes: { 'E11.74': { gruppen: ['DF'], typ: 'primaer', pruefen: '' } } } } } },
];

const gleicheListen = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

// Führt alle Tests aus. echteRegeln = Inhalt von regeln.json.
// Ergebnis: Liste von { nr, name, bestanden, erwartet, ist, abweichungen, texte }
export function fuehreAlleTestsAus(echteRegeln) {
  const ergebnisse = [];

  for (const fall of testfaelle) {
    const heute = parseDatum(fall.heute ?? HEUTE).datum;
    const r = pruefeRezept(fall.eingabe, fall.regeln ?? echteRegeln, heute);
    const e = fall.erwartet;

    const fristRegeln = r.frist ? r.frist.meldungen.map((m) => m.regel) : [];
    const texte = [
      ...r.regelfehler,
      ...(r.frist ? r.frist.meldungen.map((m) => m.text) : []),
      ...(r.diagnose ? r.diagnose.gruende : []),
      ...(r.diagnose ? r.diagnose.hinweise.map((h) => `Hinweis: ${h}`) : []),
    ];
    const letzterTag = r.frist?.letzterBehandlungstag ? formatDatum(r.frist.letzterBehandlungstag) : '–';

    const abweichungen = [];
    if (r.status !== e.status) abweichungen.push(`Gesamt ${r.status} statt ${e.status}`);
    if (e.regelfehler && r.regelfehler.length === 0) abweichungen.push('Regelfehler wurde nicht erkannt');
    if (e.frist && !gleicheListen(fristRegeln, e.frist)) {
      abweichungen.push(`Frist [${fristRegeln.join(', ')}] statt [${e.frist.join(', ')}]`);
    }
    if (e.diagnose && r.diagnose?.status !== e.diagnose) {
      abweichungen.push(`Diagnose ${r.diagnose?.status} statt ${e.diagnose}`);
    }
    if (e.letzterTag && letzterTag !== e.letzterTag) {
      abweichungen.push(`letzter Tag ${letzterTag} statt ${e.letzterTag}`);
    }
    if (e.text && !texte.some((t) => t.includes(e.text))) {
      abweichungen.push(`Text „${e.text}“ kommt nicht vor`);
    }

    ergebnisse.push({
      nr: fall.nr,
      name: fall.name,
      eingabe: fall.eingabe,
      heute: fall.heute ?? HEUTE,
      bestanden: abweichungen.length === 0,
      ist: { status: r.status, frist: fristRegeln, diagnose: r.diagnose?.status ?? '–', letzterTag },
      erwartet: e,
      abweichungen,
      texte,
    });
  }

  for (const fall of regeldateiTests) {
    const v = validiereRegeln(fall.regeln ?? echteRegeln);
    const bestanden = v.ok === fall.erwartetOk;
    ergebnisse.push({
      nr: fall.nr,
      name: fall.name,
      bestanden,
      ist: { status: v.ok ? 'gültig' : 'fehlerhaft', frist: [], diagnose: '–', letzterTag: '–' },
      erwartet: { status: fall.erwartetOk ? 'gültig' : 'fehlerhaft' },
      abweichungen: bestanden ? [] : [`Regeldatei ${v.ok ? 'gültig' : 'fehlerhaft'} statt ${fall.erwartetOk ? 'gültig' : 'fehlerhaft'}`],
      texte: v.fehler,
    });
  }

  // Scan: Felder deuten (erfundene Werte, keine Fotos)
  ergebnisse.push(...fuehreFelderTestsAus(echteRegeln));

  return ergebnisse;
}
