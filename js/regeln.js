// regeln.json laden und auf Fehler prüfen.
// Grundsatz: Sind die Regeln nicht einwandfrei, zeigt die App niemals Grün.

import { parseDatum } from './datum.js';

// So muss ein Code in der Tabelle geschrieben sein (G64 ohne Punkt ist gültig).
const ICD_MUSTER = /^[A-Z]\d{2}(\.\d{1,2})?$/;
const TYPEN = ['primaer', 'stern', 'zusatz'];

// Prüft den Inhalt der Regeldatei. Ergebnis: { ok, fehler: [Text, ...] }
export function validiereRegeln(regeln) {
  const fehler = [];
  if (!regeln || typeof regeln !== 'object' || Array.isArray(regeln)) {
    return { ok: false, fehler: ['Die Regeldatei enthält kein gültiges Objekt.'] };
  }

  for (const feld of ['fristTage', 'fristTageDringlich']) {
    const wert = regeln[feld];
    if (!Number.isInteger(wert) || wert < 1) {
      fehler.push(`„${feld}“ muss eine ganze Zahl größer 0 sein (gefunden: ${JSON.stringify(wert)}).`);
    }
  }

  if (typeof regeln.stand !== 'string' || !parseDatum(regeln.stand).ok) {
    fehler.push('„stand“ fehlt oder ist kein Datum (Form: "2026-11-28").');
  }

  // Diagnosegruppen: Liste mit Kürzel und Bezeichnung
  const gruppen = regeln.diagnosegruppen;
  const kuerzel = new Set();
  if (!Array.isArray(gruppen) || gruppen.length === 0) {
    fehler.push('„diagnosegruppen“ fehlt oder ist leer.');
  } else {
    for (const g of gruppen) {
      if (!g || typeof g.kuerzel !== 'string' || !/^[A-Z0-9]+$/.test(g.kuerzel) || typeof g.bezeichnung !== 'string') {
        fehler.push(`Diagnosegruppe ${JSON.stringify(g)} braucht "kuerzel" (Großbuchstaben) und "bezeichnung".`);
      } else if ('geprueft' in g && typeof g.geprueft !== 'boolean') {
        fehler.push(`Diagnosegruppe ${g.kuerzel}: „geprueft“ muss true oder false sein.`);
      } else if (kuerzel.has(g.kuerzel)) {
        fehler.push(`Diagnosegruppe ${g.kuerzel} steht doppelt.`);
      } else {
        kuerzel.add(g.kuerzel);
      }
    }
  }

  // ICD-Tabelle: ein Block pro Jahr
  const tabelle = regeln.icdTabelle;
  if (!tabelle || typeof tabelle !== 'object' || Array.isArray(tabelle) || Object.keys(tabelle).length === 0) {
    fehler.push('„icdTabelle“ fehlt oder ist leer.');
    return { ok: false, fehler };
  }

  for (const [jahr, block] of Object.entries(tabelle)) {
    if (!/^\d{4}$/.test(jahr)) { fehler.push(`icdTabelle: „${jahr}“ ist keine Jahreszahl.`); continue; }
    const codes = block?.codes;
    if (!codes || typeof codes !== 'object' || Array.isArray(codes) || Object.keys(codes).length === 0) {
      fehler.push(`icdTabelle ${jahr}: „codes“ fehlt oder ist leer.`);
      continue;
    }
    for (const [code, e] of Object.entries(codes)) {
      const wo = `icdTabelle ${jahr}, ${code}`;
      if (!ICD_MUSTER.test(code)) fehler.push(`${wo}: kein gültig geschriebener ICD-Code.`);
      if (!e || typeof e !== 'object') { fehler.push(`${wo}: Eintrag fehlt.`); continue; }
      if (!TYPEN.includes(e.typ)) fehler.push(`${wo}: „typ“ muss primaer, stern oder zusatz sein.`);
      if (!Array.isArray(e.gruppen)) {
        fehler.push(`${wo}: „gruppen“ muss eine Liste sein.`);
      } else {
        for (const g of e.gruppen) {
          if (!kuerzel.has(g)) fehler.push(`${wo}: Diagnosegruppe „${g}“ gibt es nicht.`);
        }
      }
      if ('endstellig' in e && typeof e.endstellig !== 'boolean') fehler.push(`${wo}: „endstellig“ muss true oder false sein.`);
      if (e.endstellig === false) {
        if (!Array.isArray(e.unterteilung) || e.unterteilung.length === 0) {
          fehler.push(`${wo}: nicht endstellig, aber „unterteilung“ fehlt.`);
        } else {
          for (const u of e.unterteilung) {
            if (!codes[u]) fehler.push(`${wo}: Untercode ${u} steht nicht in der Tabelle.`);
          }
        }
      }
      for (const feld of ['bedingt', 'pruefen']) {
        if (feld in e && (typeof e[feld] !== 'string' || e[feld].trim() === '')) {
          fehler.push(`${wo}: „${feld}“ muss ein Text sein.`);
        }
      }
    }
  }

  return { ok: fehler.length === 0, fehler };
}

// Lädt regeln.json vom selben Ort wie die App.
// Ergebnis: { ok: true, regeln } oder { ok: false, fehler: [Text, ...] }
export async function ladeRegeln(adresse = 'regeln.json') {
  let regeln;
  try {
    const antwort = await fetch(adresse, { cache: 'no-cache' });
    if (!antwort.ok) throw new Error(`HTTP ${antwort.status}`);
    regeln = await antwort.json();
  } catch (e) {
    return { ok: false, fehler: [`Die Datei regeln.json konnte nicht gelesen werden (${e.message}).`] };
  }
  const pruefung = validiereRegeln(regeln);
  return pruefung.ok ? { ok: true, regeln } : { ok: false, fehler: pruefung.fehler };
}
