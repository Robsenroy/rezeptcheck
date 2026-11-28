// Datumsrechnen mit reinen Kalendertagen (ohne Uhrzeit).
// Ein Datum ist hier immer ein Objekt { j, m, t } (Jahr, Monat 1–12, Tag).
// Gerechnet wird über eine fortlaufende Tagesnummer, dadurch kann die
// Zeitumstellung (Sommer-/Winterzeit) keinen Tag "verschlucken".

const WOCHENTAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const MS_PRO_TAG = 24 * 60 * 60 * 1000;

// Liest "2026-11-20" (Datumsfeld), "20.11.2026" oder "20.11.26".
// Ergebnis: { ok: true, datum } oder { ok: false, grund: 'leer' | 'format' | 'ungueltig' }
export function parseDatum(text) {
  const s = String(text ?? '').trim();
  if (s === '') return { ok: false, grund: 'leer' };

  let j, m, t;
  let treffer = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (treffer) {
    [j, m, t] = [Number(treffer[1]), Number(treffer[2]), Number(treffer[3])];
  } else {
    treffer = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/);
    if (!treffer) return { ok: false, grund: 'format' };
    [t, m, j] = [Number(treffer[1]), Number(treffer[2]), Number(treffer[3])];
    if (treffer[3].length === 2) j += 2000; // "26" -> 2026
  }

  // Gibt es den Tag wirklich? (31.02. wird von Date still zum 03.03.)
  const probe = new Date(Date.UTC(j, m - 1, t));
  if (probe.getUTCFullYear() !== j || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== t) {
    return { ok: false, grund: 'ungueltig' };
  }
  return { ok: true, datum: { j, m, t } };
}

// Fortlaufende Nummer des Tages (Tage seit 01.01.1970).
export function tagNr(d) {
  return Math.round(Date.UTC(d.j, d.m - 1, d.t) / MS_PRO_TAG);
}

function ausTagNr(n) {
  const x = new Date(n * MS_PRO_TAG);
  return { j: x.getUTCFullYear(), m: x.getUTCMonth() + 1, t: x.getUTCDate() };
}

export function plusTage(d, anzahl) {
  return ausTagNr(tagNr(d) + anzahl);
}

// Wie viele Tage liegt b nach a? (negativ, wenn b vor a liegt)
export function tageZwischen(a, b) {
  return tagNr(b) - tagNr(a);
}

export function gleich(a, b) {
  return tagNr(a) === tagNr(b);
}

const zweistellig = (n) => String(n).padStart(2, '0');

// "18.12.2026"
export function formatDatum(d) {
  return `${zweistellig(d.t)}.${zweistellig(d.m)}.${d.j}`;
}

// "Fr, 18.12.2026"
export function formatDatumLang(d) {
  const wochentag = WOCHENTAGE[new Date(Date.UTC(d.j, d.m - 1, d.t)).getUTCDay()];
  return `${wochentag}, ${formatDatum(d)}`;
}

// "2026-12-18" (für <input type="date">)
export function isoDatum(d) {
  return `${d.j}-${zweistellig(d.m)}-${zweistellig(d.t)}`;
}

// Heutiges Datum nach der Uhr des Geräts. Nur die Oberfläche ruft das auf,
// die Prüffunktionen bekommen "heute" immer übergeben (wichtig für Tests).
export function heuteLokal() {
  const x = new Date();
  return { j: x.getFullYear(), m: x.getMonth() + 1, t: x.getDate() };
}
