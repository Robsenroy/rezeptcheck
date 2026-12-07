// Tests für js/scan/felder.js – nur mit erfundenen Werten, keine Rezeptfotos.
// Laufen in tests.html und mit node tests/run-node.js.

import {
  deuteDatum, deuteGruppe, deuteIcd, deuteKlartext, waehleKonsens, waehleGruppe, waehleIcdKonsens, bestimmeLage, MODELL, passtZu,
} from '../js/scan/felder.js';
import { bewerteGruppe, einzelLesung, gruppeMitNachlesung, icdLesungen, mitNachlesung, scanBilanz } from './scan-messung.js';
import { aufloesungReicht } from '../js/scan/bild.js';

// Mehrere Lesungen des ICD-Feldes deuten und zusammenführen
const icdAus = (...texte) => {
  const r = waehleIcdKonsens(texte.map((t) => deuteIcd(t)));
  return { codes: r.codes, sicher: r.sicher };
};
const gruppeAus = (...texte) => {
  const r = waehleGruppe(texte.map((t) => deuteGruppe(t)));
  return { wert: r.wert, sicher: r.sicher };
};

const HEUTE = { j: 2026, m: 11, t: 28 };
const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Erfundene Wortliste: Beschriftungen an den Modellstellen, verschoben und skaliert
function synthetischeWorte(namen, { sx = 0.9, sy = 0.92, dx = 3, dy = -2 } = {}, W = 1500, H = 2000) {
  const texte = {
    titel: 'Heilmittelverordnung', geb: 'geb.', datum: 'Datum', behandlungsrelevante: 'Behandlungsrelevante',
    diagnosen: 'Diagnose(n)', icd: 'ICD-10', code: 'Code', diagnoseStrich: 'Diagnose-', leit1: 'Leitsymptomatik',
    leit2: 'Leitsymptomatik', patInd: 'patientenindividuelle', heilmittel: 'Heilmittel', behandlungsbedarf: 'Behandlungsbedarf',
  };
  return namen.map((n, i) => {
    const a = MODELL.anker[n];
    const x = ((sx * a.x + dx) / 100) * W, y = ((sy * a.y + dy) / 100) * H;
    return { text: texte[n], konfidenz: 90, x0: x, y0: y, x1: x + 60, y1: y + 18, zeile: i };
  });
}

const FAELLE = [
  ['E5', 'Weitere gleiche ICD-Lesung löst Widerspruch bei Kennzeichen nicht auf', () =>
    icdAus('E11.74 G','E11.74 A','E11.74 G','E11.74 G').sicher, false],
  ['S1', 'Datum 24.11.26 wird 24.11.2026, sicher', () => deuteDatum('24.11.26', HEUTE), { wert: '24.11.2026', sicher: true }],
  ['S2', 'Datum ohne Punkte (241126): Wert, aber unsicher', () => deuteDatum('241126', HEUTE), { wert: '24.11.2026', sicher: false }],
  ['S3', 'Datum 31.02.26 ungültig: kein Wert', () => deuteDatum('31.02.26', HEUTE), { wert: '', sicher: false }],
  ['S4', 'Datum in der Zukunft: unsicher', () => deuteDatum('30.11.2026', HEUTE), { wert: '30.11.2026', sicher: false }],
  ['S5', 'Sehr altes Datum (z. B. Geburtsdatum): unsicher', () => deuteDatum('12.03.1950', HEUTE), { wert: '12.03.1950', sicher: false }],
  ['S6', 'Gruppe DF exakt: sicher', () => deuteGruppe('DF'), { wert: 'DF', sicher: true }],
  ['S7', 'Gruppe N F mit Leerzeichen: sicher', () => deuteGruppe(' N F '), { wert: 'NF', sicher: true }],
  ['S8', 'Gruppe UI1 wird vom Scan nicht übernommen: unsicher, leer', () => deuteGruppe('UI1'), { wert: '', sicher: false }],
  ['S8b', 'Gruppe QF exakt: sicher', () => deuteGruppe('QF'), { wert: 'QF', sicher: true }],
  ['S9', 'Gruppe „DFI“: unsicher, leer', () => deuteGruppe('DFI'), { wert: '', sicher: false }],
  ['S10', 'Zwei ICD-Codes in zwei Zeilen: sicher', () => { const r = deuteIcd('E14.74\nE11.40'); return { codes: r.codes, sicher: r.sicher }; }, { codes: ['E14.74', 'E11.40'], sicher: true }],
  ['S11', 'ICD ohne Punkt (E1474): Punkt ergänzt, unsicher', () => { const r = deuteIcd('E1474'); return { codes: r.codes, sicher: r.sicher }; }, { codes: ['E14.74'], sicher: false }],
  ['S12', 'ICD mit gedruckter Beschriftung davor: Beschriftung entfernt, Lesung sauber', () => { const r = deuteIcd('ICD10C L60.0 G'); return { codes: r.codes, sicher: r.sicher }; }, { codes: ['L60.0'], sicher: true }],
  ['S13', 'ICD-Kennzeichen bleiben erhalten (L60.0 G B)', () => deuteIcd('L60.0 G B').wert, 'L60.0 G B'],
  ['S14', 'Klartext unter 75 % Erkennung: unsicher', () => deuteKlartext('Erfundene Testdiagnose', 60).sicher, false],
  ['S15', 'Konsens: zwei gleiche Lesungen sind sicher', () => waehleKonsens([{ wert: '07.05.2026', sicher: true }, { wert: '07.05.2026', sicher: true }, { wert: '', sicher: false }]), { wert: '07.05.2026', sicher: true, grund: '' }],
  ['S16', 'Konsens: widersprüchliche Lesungen sind unsicher', () => waehleKonsens([{ wert: '23.02.2026', sicher: true }, { wert: '28.02.2026', sicher: true }]).sicher, false],
  ['S17', 'Konsens: nur eine Lesung ist unsicher', () => waehleKonsens([{ wert: '23.02.2026', sicher: true }]).sicher, false],
  ['S18', 'Gruppe: widersprüchliche exakte Treffer (DF / QF) sind unsicher, leer', () => gruppeAus('DF', 'QF'), { wert: '', sicher: false }],
  ['S19', 'Beschriftung mit Lesefehler wird erkannt („Beilmittelverordnung“)', () => passtZu('Beilmittelverordnung', ['heilmittelverordnung']), true],
  ['S20', 'Lage: verschobenes, verkleinertes Blatt wird ausgeglichen', () => {
    const W = 1500, H = 2000;
    const lage = bestimmeLage(synthetischeWorte(['titel', 'datum', 'behandlungsrelevante', 'icd', 'code', 'diagnoseStrich', 'leit1', 'behandlungsbedarf'], {}, W, H), W, H);
    const f = MODELL.felder.datum;
    const erwartet = { x0: 0.9 * f.x0 + 3, y0: 0.92 * f.y0 - 2 };
    return Math.abs(lage.bereiche.datum.x0 - erwartet.x0) < 0.3 && Math.abs(lage.bereiche.datum.y0 - erwartet.y0) < 0.3 && lage.lageSicher;
  }, true],
  ['S21', 'Lage: nur zwei Beschriftungen gefunden ist unsicher', () => {
    const lage = bestimmeLage(synthetischeWorte(['titel', 'datum']), 1500, 2000);
    return lage.lageSicher;
  }, false],

  // --- Schritt B: ICD-Beschriftung, erstes Zeichen, Übereinstimmung --------------------
  ['S22', 'ICD: Beschriftungszeile verstümmelt („IUU1UGO“) wird entfernt', () => { const r = deuteIcd('IUU1UGO\nE11.74 G'); return { codes: r.codes, sicher: r.sicher }; }, { codes: ['E11.74'], sicher: true }],
  ['S23', 'ICD: „IC D10“ aus „ICD-10“ ergibt keinen Schein-Code D10', () => { const r = deuteIcd('IC D10 E14.74\nG63.2'); return { codes: r.codes, sicher: r.sicher }; }, { codes: ['E14.74', 'G63.2'], sicher: true }],
  ['S24', 'ICD: echter Code mit I am Anfang bleibt stehen (I70.24)', () => deuteIcd('I70.24 G').codes, ['I70.24']],
  ['S25', 'ICD: Code ohne Punkt mit I am Anfang wird nicht als Beschriftung entfernt', () => { const r = deuteIcd('I7024'); return { codes: r.codes, sicher: r.sicher }; }, { codes: ['I70.24'], sicher: false }],
  ['S26', 'ICD: Beschriftung nur in der ersten Zeile – „IUU1UGO“ in Zeile 2 bleibt ein Rest (unsicher)', () => deuteIcd('E11.74\nIUU1UGO').sicher, false],
  ['S27', 'ICD: erstes Zeichen 6 -> G (663.2 = G63.2), unsicher', () => { const r = deuteIcd('E14.74\n663.2'); return { codes: r.codes, sicher: r.sicher, grund: r.grund }; }, { codes: ['E14.74', 'G63.2'], sicher: false, grund: 'erstes Zeichen „6“ als „G“ gelesen' }],
  ['S28', 'ICD: erstes Zeichen 1/5/8 -> I/S/B, unsicher', () => ['185.9', '590.0', '835.1'].map((t) => { const r = deuteIcd(t); return `${r.codes.join()}:${r.sicher}`; }), ['I85.9:false', 'S90.0:false', 'B35.1:false']],
  // O-Codes liest icdPruefung.js grundsätzlich als 0 (O neben Ziffern = 0); in der Podologie kommen sie nicht vor
  ['S28b', 'ICD: erstes Zeichen 0 bleibt ohne Code und unsicher', () => { const r = deuteIcd('085.1'); return { codes: r.codes, sicher: r.sicher }; }, { codes: [], sicher: false }],
  ['S29', 'ICD: Datum oder Zahl mit zwei Stellen vor dem Punkt wird nicht umgedeutet', () => deuteIcd('11.74').codes, []],
  ['S30', 'ICD: zwei saubere gleiche Lesungen sind sicher', () => icdAus('E14.74\nG63.2', 'ICD10C E14.74 G63.2'), { codes: ['E14.74', 'G63.2'], sicher: true }],
  ['S31', 'ICD: Ziffernfehler E14.74 / E12.74 (beide in der DF-Tabelle) ist unsicher', () => icdAus('E14.74', 'E12.74', 'E14.74').sicher, false],
  ['S32', 'ICD: eine einzige Lesung E12.74 ist unsicher', () => icdAus('E12.74', '', '').sicher, false],
  ['S33', 'ICD: zweiter Code fehlt in einer Lesung (Teilmenge) ist unsicher', () => icdAus('E11.74 G63.2', 'E11.74 G63.2', 'E11.74').sicher, false],
  ['S34', 'ICD: zwei gleiche Lesungen mit unerkanntem Rest (verdeckter Code) sind unsicher', () => icdAus('E11.74 66.2', 'E11.74 66.2').sicher, false],
  ['S35', 'ICD: korrigierte Codes zählen nicht als saubere Lesung', () => icdAus('E14.74 663.2', 'E14.74 663.2').sicher, false],

  ['S35a', 'Widerspruch G/A bleibt in beiden Reihenfolgen leer und unsicher', () =>
    [['G', 'A'], ['A', 'G']].every((zeichen) => {
      const r = waehleIcdKonsens(zeichen.map((z) => deuteIcd('E11.74 ' + z)));
      return r.widerspruch && !r.sicher && !r.wert;
    }), true],
  ['S35b', 'Fehlender oder anderer Zusatz widerspricht auch zwei übereinstimmenden Lesungen', () =>
    ['G', 'A', 'V', 'Z', 'R', 'L', 'B', '†', '*', '!'].every((z) =>
      !icdAus('E11.74', 'E11.74', 'E11.74 ' + z).sicher), true],
  ['S35c', 'Gleiche vollständige Codes in anderer Reihenfolge, + entspricht †', () =>
    icdAus('E11.40+ G L / G63.2*', 'G63.2* / E11.40† GL').sicher, true],
  ['S35d', 'Kennzeichen bleiben an ihren jeweiligen Codes', () =>
    icdAus('E11.74 G / G63.2 A', 'G63.2 G / E11.74 A').sicher, false],
  ['S35e', 'Ausrufezeichen bleibt auch im übernommenen Text', () => deuteIcd('G63.2!').wert, 'G63.2!'],
  ['S35f', 'Jedes Foto zählt genau einmal, auch bei Lesefehler oder falschem Einzelfeld', () => {
    const gut = { sicher: true, urteil: 'richtig' }, falsch = { sicher: true, urteil: 'falsch' };
    const pruefen = { sicher: false, urteil: 'richtig' };
    const rezept = (icd, gruppe) => ({ felder: { datum: gut, icd, gruppe } });
    return scanBilanz([rezept(gut, gut), rezept(falsch, gut), rezept(falsch, pruefen), {}]);
  }, { gesamt: 4, richtig: 1, nachsehen: 2, falschSicher: 1, falschesEinzelfeld: 2 }],
  ['S35g', 'Zwei Gruppenlesungen aus demselben Ausschnitt zählen als eine Stimme', () =>
    waehleGruppe(['DF', 'D'].map((t) => ({ ...deuteGruppe(t), quelle: '32px' }))).sicher, false],
  ['S35h', 'Ein fehlendes Ausrufezeichen ist ein Widerspruch (Helfer liegen jetzt in felder.js)', () =>
    icdAus('G63.2! / E11.74', 'E11.74 / G63.2').sicher, false],

  // --- Messwerkzeug: Nachlesung nur noch als Schattenleser ------------------------------
  ['M1', 'Gruppe: Nachlesung zählt als eigene Bildquelle und nur bei unsicherem Feld', () => {
    const k = ['DF', 'D'].map((t) => ({ ...deuteGruppe(t), quelle: '32px' }));
    const n = gruppeMitNachlesung(k, 'DF', true);
    return [n.ausgeloest, bewerteGruppe(n.kandidaten, 'DF', true)];
  }, [true, { sicher: true, richtig: true, beinahe: false }]],
  ['M2', 'Gruppe: bei Widerspruch keine Nachlesung, Beinahe-Unfall erkannt', () => {
    const k = [['DF', '32px'], ['DF', '48px'], ['NF', 'blatt']].map(([t, quelle]) => ({ ...deuteGruppe(t), quelle }));
    return [gruppeMitNachlesung(k, 'DF', true).ausgeloest, bewerteGruppe(k, 'NF', true).beinahe];
  }, [false, true]],
  ['M3', 'ICD: Nachlesung nicht bei Widerspruch, wohl bei nur einer sauberen Lesung', () => {
    const n = einzelLesung('icd', 'Nachlesung', 'E11.74', null, HEUTE);
    return [
      mitNachlesung('icd', icdLesungen([{ text: 'E11.74' }, { text: 'E11.75' }]), n, true).ausgeloest,
      mitNachlesung('icd', icdLesungen([{ text: 'E11.74' }, { text: '' }]), n, true).lesungen.length,
      mitNachlesung('icd', icdLesungen([{ text: 'E11.74' }, { text: '' }]), n, false).ausgeloest,
    ];
  }, [false, 3, false]],

  // --- Schritt B: Gruppe nach erstem Buchstaben ------------------------------------------
  ['S36', 'Gruppe: „D“ allein wird DF, aber eine Lesung ist unsicher', () => gruppeAus('D'), { wert: 'DF', sicher: false }],
  ['S37', 'Gruppe: zwei Lesungen D und DF ergeben DF, sicher', () => gruppeAus('D', 'DF', ''), { wert: 'DF', sicher: true }],
  ['S38', 'Gruppe: D und Q widersprechen sich – unsicher, leer', () => gruppeAus('D', 'D', 'Q'), { wert: '', sicher: false }],
  ['S39', 'Gruppe: exakt „QF“ nur einmal gelesen ist unsicher', () => gruppeAus('QF', ''), { wert: 'QF', sicher: false }],
  ['S40', 'Gruppe: „DD“ ist keine Lesung des ersten Buchstabens', () => gruppeAus('DD', 'D'), { wert: 'DF', sicher: false }],

  // --- Schritt B: Mindestauflösung und robuste Lage ---------------------------------------
  ['S41', 'Auflösung: 1200 × 1600 zu klein, 1536 × 2048 und 3024 × 4032 reichen', () => [aufloesungReicht(1200, 1600), aufloesungReicht(1536, 2048), aufloesungReicht(4032, 3024)], [false, true, true]],
  ['S42', 'Lage: nur mehrfach vorkommende Beschriftungen, Blatt stark verkleinert (0,8) – Lage sicher und richtig', () => {
    const W = 1500, H = 2000;
    const worte = synthetischeWorte(['leit1', 'leit2', 'patInd', 'heilmittel', 'behandlungsbedarf'], { sx: 0.8, sy: 0.8, dx: 6, dy: 4 }, W, H);
    const lage = bestimmeLage(worte, W, H);
    const f = MODELL.felder.datum;
    return lage.lageSicher && Math.abs(lage.bereiche.datum.x0 - (0.8 * f.x0 + 6)) < 0.3 && Math.abs(lage.bereiche.datum.y0 - (0.8 * f.y0 + 4)) < 0.3;
  }, true],
  ['S43', 'Lage: ein falsch platziertes Wort „Heilmittel“ wird nicht verwendet', () => {
    const W = 1500, H = 2000;
    const worte = synthetischeWorte(['titel', 'datum', 'leit1', 'patInd', 'heilmittel'], {}, W, H);
    worte.push({ text: 'Heilmittel', konfidenz: 95, x0: 0.7 * W, y0: 0.1 * H, x1: 0.7 * W + 60, y1: 0.1 * H + 18, zeile: 99 });
    const lage = bestimmeLage(worte, W, H);
    return lage.lageSicher && Math.abs(lage.anker.heilmittel.y - (0.92 * MODELL.anker.heilmittel.y - 2)) < 0.3;
  }, true],
];

export function fuehreFelderTestsAus(regeln) {
  return FAELLE.map(([nr, name, f, soll]) => {
    let ist;
    try { ist = f(regeln); } catch (e) { ist = `Fehler: ${e.message}`; }
    const istVergleich = typeof soll === 'object' && soll !== null && !Array.isArray(soll) && typeof ist === 'object' && ist !== null
      ? Object.fromEntries(Object.keys(soll).map((k) => [k, ist[k]]))
      : ist;
    const bestanden = gleich(istVergleich, soll);
    return {
      nr, name, bestanden,
      ist: { status: bestanden ? 'ok' : 'abweichend', frist: [], diagnose: '–', letzterTag: '–' },
      erwartet: { status: 'ok' },
      abweichungen: bestanden ? [] : [`ist ${JSON.stringify(istVergleich)}, soll ${JSON.stringify(soll)}`],
      texte: [],
    };
  });
}
