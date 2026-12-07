// Messung je Leser (nur für die Auswertung, ändert nichts an der Erkennung).
// Rechnet aus den Lesungen, die scanneRezept ohnehin liefert (feldtexte), mit denselben
// Funktionen wie die App nach: Wer lag richtig, wer falsch, wo hat ein Widerspruch Grün
// verhindert, und was wäre ohne einen der Leser herausgekommen.
// Ausgabe enthält nur Zähler und Lesernamen – keine Codes, kein Datum, keinen Text.

import {
  deuteIcd, deuteDatum, deuteGruppe, icdSchluessel, waehleGruppe, waehleIcdKonsens, waehleKonsens,
} from '../js/scan/felder.js';

// Reihenfolge wie in ablauf.js: Ausschnitt-Variante 1, Variante 2, Durchgang 1
export const LESER = {
  icd: ['32 px', '48 px', 'Durchgang 1'],
  datum: ['64 px', '48 px', 'Durchgang 1'],
};

// Drei automatische Scan-Felder pro Foto. Lesefehler und abgelehnte Fotos
// bleiben im Nenner. Eine unsichere Lesung fordert grundsätzlich einen Abgleich.
export function scanBilanz(ergebnisse) {
  const bilanz = { gesamt: ergebnisse.length, richtig: 0, nachsehen: 0, falschSicher: 0, falschesEinzelfeld: 0 };
  for (const e of ergebnisse) {
    const felder = ['datum', 'icd', 'gruppe'].map((name) => e.felder?.[name]);
    const fehlt = felder.some((f) => !f?.sicher);
    const falsch = felder.some((f) => f?.sicher && f.urteil !== 'richtig');
    if (falsch) bilanz.falschesEinzelfeld++;
    if (fehlt) bilanz.nachsehen++;
    else if (falsch) bilanz.falschSicher++;
    else bilanz.richtig++;
  }
  return bilanz;
}

// Gründe einer unsauberen ICD-Lesung in feste Kategorien übersetzen (ohne Werte)
function icdKategorien(k) {
  const g = k.grund ?? '';
  const kat = [];
  if (g.includes('erstes Zeichen')) kat.push('erstes Zeichen korrigiert');
  if (g.includes('Punkt in')) kat.push('Punkt ergänzt');
  if (g.includes('kein gültiger Code')) kat.push('ungültiger Code dabei');
  if (g.includes('nicht erkannt')) kat.push('Rest nicht erkannt');
  if (!kat.length && g) kat.push('sonstiger Grund');
  return kat;
}

function datumKategorien(k) {
  const g = k.grund ?? '';
  if (!g) return [];
  if (g.includes('Punkte')) return ['Punkte nicht erkannt'];
  if (g.includes('Zukunft')) return ['Datum in der Zukunft'];
  if (g.includes('zwei Jahre')) return ['älter als zwei Jahre'];
  if (g.includes('ungültig')) return ['ungültiges Datum'];
  if (g.includes('kein Datum')) return [];
  return ['sonstiger Grund'];
}

// Eine Lesung je Leser: { name, kandidat, wert (Vergleichsschlüssel oder null), sauber, verworfen, kategorien }
// erstesZeichenSauber (nur Obergrenze B2): Eine Lesung, deren einziger Mangel ein
// korrigiertes erstes Zeichen ist, zählt als sauber.
export function icdLesungen(feldtexte, { erstesZeichenSauber = false } = {}) {
  return feldtexte.map((v, i) => {
    let k = deuteIcd(v.text);
    const hat = Boolean(k.codes?.length);
    if (erstesZeichenSauber && hat && !k.sicher && icdKategorien(k).every((c) => c === 'erstes Zeichen korrigiert')) {
      k = { ...k, sicher: true, grund: '' };
    }
    return {
      name: LESER.icd[i] ?? `Leser ${i + 1}`, kandidat: k, verworfen: false,
      wert: hat ? icdSchluessel(k.wert) : null, sauber: hat && Boolean(k.sicher),
      kategorien: hat && !k.sicher ? icdKategorien(k) : [],
    };
  });
}

// Wie ablauf.js: Ausschnitt-Lesungen unter 20 % Konfidenz zählen nicht mit
// ohneSchwelle (nur Obergrenze): Ausschnitt-Lesungen unter 20 % zählen mit
export function datumLesungen(feldtexte, heute, { ohneSchwelle = false } = {}) {
  return feldtexte.map((v, i) => {
    const verworfen = !ohneSchwelle && !v.art && (v.konfidenz ?? 0) < 20;
    const k = verworfen ? { wert: '', sicher: false, grund: '' } : deuteDatum(v.text, heute);
    return {
      name: LESER.datum[i] ?? `Leser ${i + 1}`, kandidat: k, verworfen,
      wert: k.wert || null, sauber: Boolean(k.wert && k.sicher),
      kategorien: k.wert && !k.sicher ? datumKategorien(k) : [],
    };
  });
}

// Konsens genau wie in ablauf.js
function konsens(feld, lesungen) {
  if (feld === 'icd') {
    const k = waehleIcdKonsens(lesungen.map((l) => l.kandidat));
    return { wert: k.codes?.length ? icdSchluessel(k.wert) : null, sicher: Boolean(k.sicher) };
  }
  const k = waehleKonsens(lesungen.filter((l) => !l.verworfen).map((l) => l.kandidat));
  return { wert: k.wert || null, sicher: Boolean(k.sicher) };
}

const namen = (liste) => liste.map((l) => l.name).join(' + ') || '–';
const namenMitSauber = (liste) => liste.map((l) => `${l.name}${l.sauber ? '' : ' (unsauber)'}`).join(' + ') || '–';

// Eine zusätzliche Lesung (Schattenleser) wie die übrigen deuten
export function einzelLesung(feld, name, text, konfidenz, heute) {
  const [l] = feld === 'icd'
    ? icdLesungen([{ text }])
    : datumLesungen([{ text, konfidenz }], heute);
  return { ...l, name };
}

// Ergebnis einer Leser-Zusammenstellung: sicher? richtig? Beinahe-Unfall?
export function bewerteSzenario(feld, lesungen, soll, lageSicher) {
  const k = konsens(feld, lesungen);
  let beinahe = false;
  if (!k.sicher) {
    for (const w of new Set(lesungen.filter((l) => l.wert != null).map((l) => l.wert))) {
      if (w !== soll && konsens(feld, lesungen.filter((l) => l.wert === w)).sicher) beinahe = true;
    }
  }
  return { sicher: k.sicher && lageSicher, richtig: k.wert != null && k.wert === soll, beinahe };
}

// --- Nachlesung (bis 07.12.2026 in der App, seitdem nur Schattenleser) -----------------
// Ein weiterer Leser (Sauvola, 40 px, ohne Zeichenliste), der nur dazukam, wenn das Feld
// ohne ihn unsicher war und sich die übrigen Lesungen nicht widersprachen – genau wie die
// frühere Regel in ablauf.js. Rückgabe: die Leserliste, mit der die App entschieden hätte.
export function mitNachlesung(feld, lesungen, nach, lageSicher) {
  if (!lageSicher || !nach) return { lesungen, ausgeloest: false };
  let ausgeloest;
  if (feld === 'icd') {
    const k = waehleIcdKonsens(lesungen.map((l) => l.kandidat));
    ausgeloest = !k.sicher && !k.widerspruch;
  } else {
    const gezaehlt = lesungen.filter((l) => !l.verworfen);
    const k = waehleKonsens(gezaehlt.map((l) => l.kandidat));
    ausgeloest = !k.sicher && new Set(gezaehlt.map((l) => l.kandidat.wert).filter(Boolean)).size <= 1;
  }
  return { lesungen: ausgeloest ? [...lesungen, nach] : lesungen, ausgeloest };
}

// Gruppe wie in ablauf.js: Wort und Einzelzeichen aus demselben Kasten sind eine Bildquelle.
export function gruppenKandidaten(feldtexte) {
  return feldtexte.map((l) => ({
    ...deuteGruppe(l.text), quelle: l.art === 'durchgang1' ? 'blatt' : l.farbeAus ? '32px' : '48px',
  }));
}

export function gruppeMitNachlesung(kandidaten, nachText, lageSicher) {
  if (!lageSicher || nachText == null) return { kandidaten, ausgeloest: false };
  const ausgeloest = !waehleGruppe(kandidaten).sicher
    && new Set(kandidaten.map((c) => c.buchstabe).filter(Boolean)).size <= 1;
  const n = deuteGruppe(nachText);
  return { kandidaten: ausgeloest && n.buchstabe ? [...kandidaten, { ...n, quelle: 'nachlesen' }] : kandidaten, ausgeloest };
}

// Wie bewerteSzenario, für die Gruppe
export function bewerteGruppe(kandidaten, soll, lageSicher) {
  const k = waehleGruppe(kandidaten);
  let beinahe = false;
  if (!k.sicher) {
    for (const b of new Set(kandidaten.map((c) => c.buchstabe).filter(Boolean))) {
      const nur = waehleGruppe(kandidaten.filter((c) => c.buchstabe === b));
      if (nur.sicher && nur.wert !== soll) beinahe = true;
    }
  }
  return { sicher: Boolean(k.sicher) && lageSicher, richtig: Boolean(k.wert) && k.wert === soll, beinahe };
}

// Paare von Lesern, die denselben FALSCHEN Wert gelesen haben
export function gleicheFehler(lesungen, soll) {
  const paare = [];
  for (let i = 0; i < lesungen.length; i++) {
    for (let j = i + 1; j < lesungen.length; j++) {
      const a = lesungen[i], b = lesungen[j];
      if (a.wert != null && a.wert !== soll && a.wert === b.wert) paare.push(`${a.name} = ${b.name}`);
    }
  }
  return paare;
}

// Urteil einer Lesung gegen den Sollwert (ohne Wert)
export function urteilVon(l, soll) {
  if (l.verworfen) return 'verworfen';
  if (l.wert == null) return 'leer';
  return `${l.wert === soll ? 'richtig' : 'falsch'} ${l.sauber ? 'sauber' : 'unsauber'}`;
}

// Szenarien vieler Fotos zusammenzählen. eintraege: [{ heute, a, b, ... } | null]
export function zaehleSzenarien(eintraege, namenListe) {
  const z = {};
  for (const n of namenListe) z[n] = { sicherRichtig: 0, sicherFalsch: 0, beinahe: 0, neuGruen: 0, verlorenGruen: 0 };
  for (const e of eintraege) {
    if (!e) continue;
    const gruenHeute = e.heute.sicher && e.heute.richtig;
    for (const n of namenListe) {
      const s = e[n];
      if (s.sicher && s.richtig) z[n].sicherRichtig++;
      if (s.sicher && !s.richtig) z[n].sicherFalsch++;
      if (s.beinahe) z[n].beinahe++;
      if (s.sicher && s.richtig && !gruenHeute) z[n].neuGruen++;
      if (gruenHeute && !(s.sicher && s.richtig)) z[n].verlorenGruen++;
    }
  }
  return z;
}

// Ein Feld eines Fotos vermessen.
//   soll: Vergleichsschlüssel des Sollwerts; ist: r.felder[feld] aus der App
export function messeFeld(feld, lesungen, soll, ist, lageSicher) {
  const istWert = feld === 'icd' ? (ist.codes?.length ? icdSchluessel(ist.wert) : null) : (ist.wert || null);
  const k = konsens(feld, lesungen);
  const ergebnis = {
    // Nachrechnung muss mit der App übereinstimmen, sonst ist die Messung wertlos
    nachrechnungOk: k.wert === istWert && (k.sicher === Boolean(ist.sicher) || (!lageSicher && !ist.sicher)),
    sicher: Boolean(ist.sicher), richtig: istWert != null && istWert === soll,
    leser: lesungen.map((l) => ({ name: l.name, urteil: urteilVon(l, soll) })),
    beinahe: [], verschenkt: [],
  };

  const mit = lesungen.filter((l) => l.wert != null);
  const werte = [...new Set(mit.map((l) => l.wert))];
  const ohneWert = lesungen.filter((l) => l.wert == null);

  if (ist.sicher) ergebnis.fall = ergebnis.richtig ? 'sicher richtig' : 'sicher falsch';
  else if (k.sicher && !lageSicher) ergebnis.fall = 'nur wegen unsicherer Formularlage gelb';
  else if (!mit.length) ergebnis.fall = 'kein Leser hat etwas gelesen';
  else if (mit.length === 1) {
    ergebnis.fall = 'nur eine Lesung';
    ergebnis.einzeln = { name: mit[0].name, richtig: mit[0].wert === soll, sauber: mit[0].sauber };
  } else if (werte.length > 1) {
    ergebnis.fall = 'Widerspruch';
    const r = mit.filter((l) => l.wert === soll), f = mit.filter((l) => l.wert !== soll);
    ergebnis.muster = `richtig: ${namenMitSauber(r)} | falsch: ${namenMitSauber(f)}${ohneWert.length ? ` | leer: ${namen(ohneWert)}` : ''}`;
  } else {
    ergebnis.fall = 'einig, aber zu wenig sauber';
    ergebnis.einigRichtig = werte[0] === soll;
    ergebnis.kategorien = mit.filter((l) => !l.sauber).flatMap((l) => l.kategorien.map((c) => `${l.name}: ${c}`));
  }

  // Beinahe-Unfall: Leser sind sich über einen FALSCHEN Wert so einig, dass es für sich
  // allein Grün gäbe – nur ein anderer Leser hat widersprochen.
  // Verschenkt: dasselbe mit dem RICHTIGEN Wert.
  if (!k.sicher) {
    for (const w of werte) {
      const gleich = lesungen.filter((l) => l.wert === w);
      if (!konsens(feld, gleich).sicher) continue;
      const gegen = lesungen.filter((l) => l.wert !== w && !l.verworfen);
      const eintrag = `einig: ${namen(gleich)}; dagegen: ${gegen.map((l) => `${l.name}${l.wert == null ? ' (leer)' : ''}`).join(' + ') || '–'}`;
      (w === soll ? ergebnis.verschenkt : ergebnis.beinahe).push(eintrag);
    }
  }

  // Was wäre ohne einen der Leser herausgekommen? (Formularlage gilt weiter)
  ergebnis.ohne = Object.fromEntries(lesungen.map((weg) => {
    const rest = lesungen.filter((l) => l !== weg);
    const kk = konsens(feld, rest);
    const sicher = kk.sicher && lageSicher;
    return [weg.name, { sicher, richtig: kk.wert != null && kk.wert === soll }];
  }));
  return ergebnis;
}

// Viele Fotos zu Zählern zusammenfassen
export function fasseZusammen(messungen, leserNamen) {
  const z = {
    fotos: messungen.length, nachrechnungFalsch: 0,
    sicherRichtig: 0, sicherFalsch: 0, richtig: 0,
    faelle: {}, nurEine: {}, widerspruch: {}, einig: { richtig: 0, falsch: 0, kategorien: {} },
    beinahe: { fotos: 0, muster: {} }, verschenkt: { fotos: 0, muster: {} },
    leser: Object.fromEntries(leserNamen.map((n) => [n, {}])),
    ohne: Object.fromEntries(leserNamen.map((n) => [n, { sicherRichtig: 0, sicherFalsch: 0 }])),
  };
  const plus = (obj, key) => { obj[key] = (obj[key] ?? 0) + 1; };
  for (const m of messungen) {
    if (!m) { plus(z.faelle, 'nicht gelesen (Foto zu klein/Fehler)'); continue; }
    if (!m.nachrechnungOk) z.nachrechnungFalsch++;
    if (m.richtig) z.richtig++;
    if (m.sicher && m.richtig) z.sicherRichtig++;
    if (m.sicher && !m.richtig) z.sicherFalsch++;
    plus(z.faelle, m.fall);
    if (m.einzeln) plus(z.nurEine, `${m.einzeln.name}, ${m.einzeln.richtig ? 'richtig' : 'falsch'}, ${m.einzeln.sauber ? 'sauber' : 'unsauber'}`);
    if (m.muster) plus(z.widerspruch, m.muster);
    if (m.fall === 'einig, aber zu wenig sauber') {
      z.einig[m.einigRichtig ? 'richtig' : 'falsch']++;
      for (const c of m.kategorien) plus(z.einig.kategorien, c);
    }
    if (m.beinahe.length) { z.beinahe.fotos++; m.beinahe.forEach((b) => plus(z.beinahe.muster, b)); }
    if (m.verschenkt.length) { z.verschenkt.fotos++; m.verschenkt.forEach((b) => plus(z.verschenkt.muster, b)); }
    for (const l of m.leser) plus(z.leser[l.name] ??= {}, l.urteil);
    for (const [n, o] of Object.entries(m.ohne)) {
      if (o.sicher && o.richtig) z.ohne[n].sicherRichtig++;
      if (o.sicher && !o.richtig) z.ohne[n].sicherFalsch++;
    }
  }
  return z;
}

// Lesbare Textfassung der Zähler
export function alsText(titel, z) {
  const block = (name, obj) => {
    const e = Object.entries(obj).sort((a, b) => b[1] - a[1]);
    return [`  ${name}:${e.length ? '' : ' –'}`, ...e.map(([k, v]) => `    ${v}× ${k}`)].join('\n');
  };
  return [
    `${titel} – ${z.fotos} Fotos (Nachrechnung weicht ab: ${z.nachrechnungFalsch})`,
    `  richtig ${z.richtig}, sicher+richtig ${z.sicherRichtig}, falsch-aber-sicher ${z.sicherFalsch}`,
    block('Fälle', z.faelle),
    block('Widerspruch – wer lag richtig/falsch', z.widerspruch),
    block('Nur eine Lesung – welche, richtig?', z.nurEine),
    `  Einig, aber zu wenig sauber: richtig ${z.einig.richtig}, falsch ${z.einig.falsch}`,
    block('  Gründe der unsauberen Lesungen', z.einig.kategorien),
    `  Beinahe-Unfälle (falscher Wert, nur Widerspruch verhinderte Grün): ${z.beinahe.fotos} Fotos`,
    block('  Muster', z.beinahe.muster),
    `  Verschenktes Grün (richtiger Wert, Widerspruch verhinderte Grün): ${z.verschenkt.fotos} Fotos`,
    block('  Muster', z.verschenkt.muster),
    ...Object.entries(z.leser).map(([n, o]) => block(`Leser ${n}`, o)),
    `  Ohne einen Leser (sicher+richtig / falsch-aber-sicher):`,
    ...Object.entries(z.ohne).map(([n, o]) => `    ohne ${n}: ${o.sicherRichtig} / ${o.sicherFalsch}`),
  ].join('\n');
}
