// Scan-Auswertung: alle Fotos aus beispielrezepte/ lesen und gegen sollwerte.txt prüfen.
// Läuft nur lokal. Nichts wird gespeichert; Fotos und Text leben nur in dieser Seite.

import { bereiteFotoVor, verwerfe } from '../js/scan/bild.js';
import { erkenneText } from '../js/scan/ocr.js';
import { codesAusText } from '../js/icdPruefung.js';

const ORDNER = '../beispielrezepte/';
const $ = (id) => document.getElementById(id);

// Einstellungen zum Ausprobieren über die Adresse, z. B. ?seite=3000&psm=11&kontrast=0
const PARAM = new URLSearchParams(location.search);
const EINSTELLUNG = {
  seite: Number(PARAM.get('seite')) || undefined,
  psm: PARAM.get('psm') || undefined,
  kontrast: PARAM.get('kontrast') !== '0',
};

// --- sollwerte.txt lesen ---------------------------------------------------
// Zeile: "test1.jpg: Datum=24.11.26 | ICD=L60.0 G | Gruppe=UI1 | Klartext=... | dringlich=nein"
export function leseSollwerte(text) {
  const liste = [];
  for (const zeile of text.split(/\r?\n/)) {
    const z = zeile.trim();
    if (!z || z.startsWith('#')) continue;
    const doppelpunkt = z.indexOf(':');
    if (doppelpunkt < 0) continue;
    const datei = z.slice(0, doppelpunkt).trim();
    const felder = {};
    for (const teil of z.slice(doppelpunkt + 1).split('|')) {
      const gleich = teil.indexOf('=');
      if (gleich < 0) continue;
      felder[teil.slice(0, gleich).trim().toLowerCase()] = teil.slice(gleich + 1).trim();
    }
    liste.push({
      datei,
      datum: felder.datum ?? '',
      icd: felder.icd ?? '',
      gruppe: (felder.gruppe ?? '').toUpperCase(),
      klartext: felder.klartext ?? '',
      dringlich: felder.dringlich ?? '',
    });
  }
  return liste;
}

// --- Stufe 1: Ist der Sollwert irgendwo im Rohtext lesbar? --------------------

// Text vereinheitlichen wie beim Code-Lesen: Großbuchstaben, ohne Leerzeichen,
// Komma zwischen Ziffern = Punkt, O neben Ziffern = 0
function vereinheitliche(text) {
  let t = text.toUpperCase().replace(/\s+/g, '').replace(/(\d),(\d)/g, '$1.$2');
  let vorher;
  do {
    vorher = t;
    t = t.replace(/(\d\.?)O/g, (_, a) => a + '0').replace(/O(\.?\d)/g, (_, b) => '0' + b);
  } while (t !== vorher);
  return t;
}

function datumLesbar(soll, roh) {
  const m = soll.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/);
  if (!m) return { stufe: 'unbekannt', text: `Sollwert „${soll}“ unklar` };
  const t = m[1].padStart(2, '0'), mo = m[2].padStart(2, '0');
  const jj = m[3].slice(-2), jjjj = m[3].length === 4 ? m[3] : `20${m[3]}`;
  const v = vereinheitliche(roh);
  if (v.includes(`${t}.${mo}.${jjjj}`) || v.includes(`${t}.${mo}.${jj}`)) return { stufe: 'ja', text: 'ja' };
  const ziffern = roh.replace(/\D/g, '');
  if (ziffern.includes(`${t}${mo}${jjjj}`) || ziffern.includes(`${t}${mo}${jj}`)) {
    return { stufe: 'teilweise', text: 'nur die Ziffern (Punkte fehlen/anders)' };
  }
  return { stufe: 'nein', text: 'nein' };
}

function icdLesbar(soll, roh) {
  const codes = [...new Set(codesAusText(soll).map((c) => c.code))];
  if (codes.length === 0) return { stufe: 'unbekannt', text: 'kein Sollwert' };
  const v = vereinheitliche(roh);
  const gefunden = codes.filter((c) => v.includes(c));
  const fehlt = codes.filter((c) => !v.includes(c));
  const stufe = fehlt.length === 0 ? 'ja' : gefunden.length > 0 ? 'teilweise' : 'nein';
  return { stufe, text: `${gefunden.length}/${codes.length}${fehlt.length ? ` (fehlt: ${fehlt.join(', ')})` : ''}` };
}

// Typische Verwechslungen: I/l/1/|, O/0, D/0
const VERWECHSLUNG = { I: '[Il1|!]', 1: '[1Il|]', O: '[O0]', D: '[D0O]', F: '[FE]' };
function gruppeLesbar(soll, roh) {
  if (!soll) return { stufe: 'unbekannt', text: 'kein Sollwert' };
  const t = roh.toUpperCase();
  if (new RegExp(`(^|[^A-Z0-9])${soll}($|[^A-Z0-9])`).test(t)) return { stufe: 'ja', text: 'ja' };
  const muster = [...soll].map((z) => VERWECHSLUNG[z] ?? z).join(' ?');
  const treffer = roh.match(new RegExp(`(^|[^A-Za-z0-9])(${muster})($|[^A-Za-z0-9])`, 'i'));
  if (treffer) return { stufe: 'teilweise', text: `ähnlich gelesen: „${treffer[2]}“` };
  return { stufe: 'nein', text: 'nein' };
}

// --- Ablauf --------------------------------------------------------------------

const sek = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;

function zelle(tr, text, klasse) {
  const td = document.createElement('td');
  td.textContent = text;
  if (klasse) td.className = klasse;
  tr.append(td);
  return td;
}

async function starte() {
  $('start').disabled = true;
  $('stufe1').replaceChildren();
  $('rohtexte').replaceChildren();

  let soll;
  try {
    const antwort = await fetch(`${ORDNER}sollwerte.txt`, { cache: 'no-store' });
    if (!antwort.ok) throw new Error(`HTTP ${antwort.status}`);
    soll = leseSollwerte(await antwort.text());
  } catch (e) {
    $('zusammenfassung').textContent = `beispielrezepte/sollwerte.txt nicht gefunden (${e.message}). Diese Seite läuft nur lokal.`;
    return;
  }

  const zeiten = [];
  const zaehler = { datum: 0, icd: 0, gruppe: 0 };

  for (const [i, s] of soll.entries()) {
    $('zusammenfassung').textContent = `Foto ${i + 1} von ${soll.length}: ${s.datei} …`;
    const tr = document.createElement('tr');
    tr.dataset.foto = s.datei;
    zelle(tr, s.datei, 'nr');
    $('stufe1').append(tr);

    let vorbereitet = null;
    try {
      const blob = await (await fetch(ORDNER + encodeURIComponent(s.datei), { cache: 'no-store' })).blob();
      vorbereitet = await bereiteFotoVor(blob, EINSTELLUNG.seite, { kontrast: EINSTELLUNG.kontrast });
      const r = await erkenneText(vorbereitet.canvas, undefined, { psm: EINSTELLUNG.psm });

      const d = datumLesbar(s.datum, r.text);
      const c = icdLesbar(s.icd, r.text);
      const g = gruppeLesbar(s.gruppe, r.text);
      for (const [feld, e] of [['datum', d], ['icd', c], ['gruppe', g]]) {
        zelle(tr, e.text, `lesbar-${e.stufe}`).dataset.feld = feld;
        if (e.stufe === 'ja') zaehler[feld]++;
      }
      const gesamt = vorbereitet.dauerMs + r.dauer.workerLadenMs + r.dauer.erkennungMs;
      zelle(tr, sek(vorbereitet.dauerMs));
      zelle(tr, sek(r.dauer.workerLadenMs));
      zelle(tr, sek(r.dauer.erkennungMs));
      zelle(tr, sek(gesamt));
      zelle(tr, r.konfidenz == null ? '–' : `${Math.round(r.konfidenz)} %`);
      zeiten.push({ vorbereiten: vorbereitet.dauerMs, laden: r.dauer.workerLadenMs, erkennen: r.dauer.erkennungMs, gesamt });

      const det = document.createElement('details');
      const sum = document.createElement('summary');
      sum.textContent = s.datei;
      const pre = document.createElement('pre');
      pre.textContent = r.text;
      det.append(sum, pre);
      $('rohtexte').append(det);
    } catch (e) {
      zelle(tr, `Fehler: ${e.message ?? e}`, 'abweichung');
    } finally {
      verwerfe(vorbereitet?.canvas);
    }
  }

  const mittel = (k) => zeiten.reduce((a, z) => a + z[k], 0) / Math.max(1, zeiten.length);
  const n = soll.length;
  $('zusammenfassung').textContent =
    `Fertig: ${n} Fotos (Einstellung: lange Seite ${EINSTELLUNG.seite ?? 'Standard'}, PSM ${EINSTELLUNG.psm ?? 'Standard'}, `
    + `Kontrast ${EINSTELLUNG.kontrast ? 'an' : 'aus'}). Lesbar – Datum ${zaehler.datum}/${n}, ICD ${zaehler.icd}/${n}, Gruppe ${zaehler.gruppe}/${n}. `
    + `Mittlere Dauer: Vorbereiten ${sek(mittel('vorbereiten'))}, Laden ${sek(mittel('laden'))}, `
    + `Erkennen ${sek(mittel('erkennen'))}, gesamt ${sek(mittel('gesamt'))}.`;
  $('zusammenfassung').dataset.fertig = 'ja';
  $('start').disabled = false;
}

$('start').addEventListener('click', starte);
