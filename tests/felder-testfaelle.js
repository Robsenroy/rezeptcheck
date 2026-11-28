// Tests für js/scan/felder.js – nur mit erfundenen Werten, keine Rezeptfotos.
// Laufen in tests.html und mit node tests/run-node.js.

import {
  deuteDatum, deuteGruppe, deuteIcd, deuteKlartext, waehleKonsens, waehleEindeutig, bestimmeLage, MODELL, passtZu,
} from '../js/scan/felder.js';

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
  ['S12', 'ICD mit Beschriftungsrest: Code gefunden, unsicher', () => { const r = deuteIcd('ICD10C L60.0 G'); return { codes: r.codes, sicher: r.sicher }; }, { codes: ['L60.0'], sicher: false }],
  ['S13', 'ICD-Kennzeichen bleiben erhalten (L60.0 G B)', () => deuteIcd('L60.0 G B').wert, 'L60.0 G B'],
  ['S14', 'Klartext unter 75 % Erkennung: unsicher', () => deuteKlartext('Erfundene Testdiagnose', 60).sicher, false],
  ['S15', 'Konsens: zwei gleiche Lesungen sind sicher', () => waehleKonsens([{ wert: '07.05.2026', sicher: true }, { wert: '07.05.2026', sicher: true }, { wert: '', sicher: false }]), { wert: '07.05.2026', sicher: true, grund: '' }],
  ['S16', 'Konsens: widersprüchliche Lesungen sind unsicher', () => waehleKonsens([{ wert: '23.02.2026', sicher: true }, { wert: '28.02.2026', sicher: true }]).sicher, false],
  ['S17', 'Konsens: nur eine Lesung ist unsicher', () => waehleKonsens([{ wert: '23.02.2026', sicher: true }]).sicher, false],
  ['S18', 'Gruppe: widersprüchliche exakte Treffer sind unsicher', () => waehleEindeutig([{ wert: 'UI1', sicher: true }, { wert: 'UI2', sicher: true }]).wert, ''],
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
];

export function fuehreFelderTestsAus() {
  return FAELLE.map(([nr, name, f, soll]) => {
    let ist;
    try { ist = f(); } catch (e) { ist = `Fehler: ${e.message}`; }
    const istVergleich = typeof soll === 'object' && soll !== null && typeof ist === 'object' && ist !== null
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
