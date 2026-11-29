// Scan-Auswertung: alle Fotos aus beispielrezepte/ lesen und gegen sollwerte.txt prüfen.
// Läuft nur lokal. Nichts wird gespeichert; Fotos und Text leben nur in dieser Seite.

import { bereiteFotoVor, verwerfe } from '../js/scan/bild.js';
import { erkenneText } from '../js/scan/ocr.js';
import { codesAusText } from '../js/icdPruefung.js';

const $ = (id) => document.getElementById(id);

// Einstellungen über die Adresse, z. B. ?ordner=runde2 oder ?seite=3000&psm=11&kontrast=0
const PARAM = new URLSearchParams(location.search);
// Unterordner von beispielrezepte/ (nur Buchstaben, Ziffern, - und _)
const UNTERORDNER = (PARAM.get('ordner') ?? '').replace(/[^A-Za-z0-9_-]/g, '');
const ORDNER = `../beispielrezepte/${UNTERORDNER ? `${UNTERORDNER}/` : ''}`;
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

$('start').addEventListener('click', () => {
  if (PARAM.get('diagnose') === '1') return diagnose();
  if (PARAM.get('stufe') === '1') return starte();
  return stufe2();
});

// --- Stufe 2: Felder herausziehen und vergleichen ---------------------------------------

const nurZeichen = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9äöüß]/g, '');
function aehnlichkeit(a, b) {
  const x = nurZeichen(a), y = nurZeichen(b);
  if (!x && !y) return 1;
  const d = Array.from({ length: x.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= y.length; j++) d[0][j] = j;
  for (let i = 1; i <= x.length; i++) {
    for (let j = 1; j <= y.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
  }
  return 1 - d[x.length][y.length] / Math.max(x.length, y.length);
}

function sollDatum(s) {
  const m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/);
  if (!m) return '';
  return `${m[1].padStart(2, '0')}.${m[2].padStart(2, '0')}.${m[3].length === 2 ? `20${m[3]}` : m[3]}`;
}

// Ergebnis je Feld: { urteil: 'richtig'|'falsch'|'nicht gefunden', text }
function vergleiche(s, f) {
  const sicher = (x) => (x.sicher ? 'sicher' : `unsicher${x.grund ? ` (${x.grund})` : ''}`);
  const e = {};

  // Datum: erkannten Wert nur zeigen, wenn er stimmt (sonst könnte es ein Geburtsdatum sein)
  const sd = sollDatum(s.datum);
  if (!f.datum.wert) e.datum = { urteil: 'nicht gefunden', text: f.datum.grund };
  else if (f.datum.wert === sd) e.datum = { urteil: 'richtig', text: `${f.datum.wert} – ${sicher(f.datum)}` };
  else {
    const [t1, m1, j1] = f.datum.wert.split('.'), [t2, m2, j2] = sd.split('.');
    const teile = [t1 !== t2 && 'Tag', m1 !== m2 && 'Monat', j1 !== j2 && 'Jahr'].filter(Boolean).join(', ');
    e.datum = { urteil: 'falsch', text: `${teile} weicht ab – ${sicher(f.datum)}` };
  }

  const sollCodes = [...new Set(codesAusText(s.icd).map((c) => c.code))].sort();
  const istCodes = [...new Set(f.icd.codes ?? [])].sort();
  if (!istCodes.length) e.icd = { urteil: 'nicht gefunden', text: f.icd.grund };
  else e.icd = {
    urteil: JSON.stringify(sollCodes) === JSON.stringify(istCodes) ? 'richtig' : 'falsch',
    text: `${f.icd.wert} (soll: ${sollCodes.join(' ')}) – ${sicher(f.icd)}`,
  };

  if (!f.gruppe.wert) e.gruppe = { urteil: 'nicht gefunden', text: f.gruppe.grund };
  else e.gruppe = { urteil: f.gruppe.wert === s.gruppe ? 'richtig' : 'falsch', text: `${f.gruppe.wert} (soll: ${s.gruppe}) – ${sicher(f.gruppe)}` };

  if (!f.klartext.wert) e.klartext = { urteil: 'nicht gefunden', text: f.klartext.grund };
  else {
    const q = aehnlichkeit(f.klartext.wert, s.klartext);
    e.klartext = { urteil: q >= 0.9 ? 'richtig' : 'falsch', text: `${Math.round(q * 100)} % gleich – ${sicher(f.klartext)}` };
  }
  return e;
}

async function stufe2() {
  const { scanneRezept } = await import('../js/scan/ablauf.js');
  const { heuteLokal } = await import('../js/datum.js');
  $('start').disabled = true;
  $('stufe2').replaceChildren();
  $('rohtexte').replaceChildren();
  delete $('zusammenfassung').dataset.fertig;

  const soll = leseSollwerte(await (await fetch(`${ORDNER}sollwerte.txt`, { cache: 'no-store' })).text());
  const felder = ['datum', 'icd', 'gruppe', 'klartext'];
  const zaehler = Object.fromEntries(felder.map((f) => [f, { richtig: 0, falschSicher: 0, richtigSicher: 0 }]));
  const dauern = [];
  // Nur Urteile (richtig/falsch/nicht gefunden, sicher ja/nein) – keine Werte
  const ergebnisse = [];
  window.__ergebnis = ergebnisse;

  for (const [i, s] of soll.entries()) {
    $('zusammenfassung').textContent = `Foto ${i + 1} von ${soll.length}: ${s.datei} …`;
    const tr = document.createElement('tr');
    tr.dataset.foto = s.datei;
    zelle(tr, s.datei, 'nr');
    $('stufe2').append(tr);
    try {
      const blob = await (await fetch(ORDNER + encodeURIComponent(s.datei), { cache: 'no-store' })).blob();
      const r = await scanneRezept(blob, { heute: heuteLokal(), einstellungen: { seite: EINSTELLUNG.seite, psm: EINSTELLUNG.psm } });
      const aufloesung = `${r.bild.breite} × ${r.bild.hoehe}`;
      if (r.zuKlein) {
        for (const f of felder) zelle(tr, 'nicht gefunden: Foto zu klein', 'urteil-nicht-gefunden').dataset.feld = f;
        zelle(tr, '–');
        zelle(tr, `${aufloesung} – zu klein`);
        zelle(tr, '–');
        ergebnisse.push({ datei: s.datei, gruppeSoll: s.gruppe, zuKlein: true, lageSicher: false, felder: Object.fromEntries(felder.map((f) => [f, { urteil: 'nicht gefunden', sicher: false }])) });
        continue;
      }
      const v = vergleiche(s, r.felder);
      for (const f of felder) {
        const td = zelle(tr, `${v[f].urteil}: ${v[f].text}`, `urteil-${v[f].urteil.replace(' ', '-')}`);
        td.dataset.feld = f;
        if (v[f].urteil === 'richtig') zaehler[f].richtig++;
        if (v[f].urteil === 'richtig' && r.felder[f].sicher) zaehler[f].richtigSicher++;
        if (v[f].urteil === 'falsch' && r.felder[f].sicher) zaehler[f].falschSicher++;
      }
      zelle(tr, `${Object.keys(r.lage.anker).length} (${Object.keys(r.lage.anker).join(', ')})${r.lage.lageSicher ? '' : ' – Lage unsicher'}`);
      zelle(tr, aufloesung);
      zelle(tr, `${sek(r.zeiten.gesamtMs)} (Laden ${sek(r.zeiten.ladenMs)}, Durchgang 1 ${sek(r.zeiten.durchgang1Ms)}, Felder ${sek(r.zeiten.felderMs)})`);
      dauern.push(r.zeiten);
      ergebnisse.push({
        datei: s.datei, gruppeSoll: s.gruppe, zuKlein: false, lageSicher: r.lage.lageSicher, anker: Object.keys(r.lage.anker).length,
        felder: Object.fromEntries(felder.map((f) => [f, { urteil: v[f].urteil, sicher: Boolean(r.felder[f].sicher) }])),
      });
      // Für die Fehlersuche: nur Lagedaten und die Gruppen-Lesungen (Zeichenliste D F N Q U I 1 2)
      (window.__lage ??= {})[s.datei] = {
        winkel: Math.round(r.winkel * 1000) / 1000,
        bereiche: Object.fromEntries(Object.entries(r.lage.bereiche).map(([k, b]) => [k, [b.x0, b.y0, b.x1, b.y1].map((v) => Math.round(v * 10) / 10)])),
        anker: Object.fromEntries(Object.entries(r.lage.anker).map(([k, a]) => [k, [Math.round(a.x * 10) / 10, Math.round(a.y * 10) / 10, Math.round(a.rest * 10) / 10]])),
        gruppeGelesen: r.feldtexte.gruppe.map((v) => `${v.art ?? ''}${v.farbeAus ? '' : '/farbeAn'}: ${v.text}`),
      };

      const det = document.createElement('details');
      const sum = document.createElement('summary');
      sum.textContent = `${s.datei}: gelesene Feldausschnitte`;
      const pre = document.createElement('pre');
      pre.textContent = Object.entries(r.feldtexte).map(([k, vs]) => `${k}:\n${vs.map((x) => `  [${x.art ? `${x.art}, ` : ''}Farbe ${x.farbeAus ? 'aus' : 'an'}, ${Math.round(x.konfidenz ?? 0)} %] ${x.text}`).join('\n')}`).join('\n');
      det.append(sum, pre);
      $('rohtexte').append(det);
    } catch (e) {
      zelle(tr, `Fehler: ${e.message ?? e}`, 'abweichung');
    }
  }

  const n = soll.length;
  const mittel = (k) => dauern.reduce((a, z) => a + z[k], 0) / Math.max(1, dauern.length);
  // Kennzahlen: Quote je Diagnosegruppe, Formular gefunden, komplett sicher + richtig
  const proGruppe = ['DF', 'NF', 'QF'].map((g) => {
    const e = ergebnisse.filter((x) => x.gruppeSoll === g);
    if (!e.length) return `${g}: –`;
    return `${g} (${e.length}): ${['datum', 'icd', 'gruppe'].map((f) => `${f} ${e.filter((x) => x.felder[f].urteil === 'richtig').length}/${e.length}`).join(', ')}`;
  }).join(' · ');
  const komplett = ergebnisse.filter((x) => ['datum', 'icd', 'gruppe'].every((f) => x.felder[f].urteil === 'richtig' && x.felder[f].sicher)).length;
  const lage = ergebnisse.filter((x) => x.lageSicher).length;
  const zuKlein = ergebnisse.filter((x) => x.zuKlein).length;
  $('zusammenfassung').textContent =
    `Fertig: ${n} Fotos aus ${ORDNER.replace('../', '')}. Trefferquote – ${felder.map((f) => `${f} ${zaehler[f].richtig}/${n} (davon sicher ${zaehler[f].richtigSicher}, falsch aber sicher ${zaehler[f].falschSicher})`).join(' · ')}. `
    + `Je Gruppe – ${proGruppe}. Formular gefunden ${lage}/${n}${zuKlein ? `, Foto zu klein ${zuKlein}` : ''}. `
    + `Datum, ICD und Gruppe alle sicher und richtig: ${komplett}/${n} (${Math.round((komplett / Math.max(1, n)) * 100)} %). `
    + `Mittlere Dauer ${sek(mittel('gesamtMs'))} (Durchgang 1 ${sek(mittel('durchgang1Ms'))}, Felder ${sek(mittel('felderMs'))}).`;
  $('zusammenfassung').dataset.fertig = 'ja';
  $('start').disabled = false;
}

// --- Diagnose: Wo liegen die Formularbeschriftungen? -------------------------------
// Gibt NUR aus: Lage der Beschriftungen (Formulardruck), Lage von Werten, die
// wie ICD-Code oder Diagnosegruppe aussehen, und bei Datumsangaben nur die Lage
// plus "ist Sollwert ja/nein" – nie den Wert selbst (könnte ein Geburtsdatum sein).
async function diagnose() {
  const { worteAus, findeBeschriftungen } = await import('../js/scan/felder.js');
  $('start').disabled = true;
  const soll = leseSollwerte(await (await fetch(`${ORDNER}sollwerte.txt`, { cache: 'no-store' })).text());
  const ausgabe = [];
  const pct = (v, max) => Math.round((v / max) * 1000) / 10;

  for (const [i, s] of soll.entries()) {
    $('zusammenfassung').textContent = `Diagnose ${i + 1} von ${soll.length} …`;
    let vb = null;
    try {
      const blob = await (await fetch(ORDNER + encodeURIComponent(s.datei), { cache: 'no-store' })).blob();
      vb = await bereiteFotoVor(blob, EINSTELLUNG.seite, { kontrast: EINSTELLUNG.kontrast });
      const r = await erkenneText(vb.canvas, undefined, { psm: EINSTELLUNG.psm });
      const W = vb.breite, H = vb.hoehe;
      const worte = worteAus(r.bloecke);
      const lage = (w) => `x ${pct(w.x0, W)}–${pct(w.x1, W)} %, y ${pct(w.y0, H)}–${pct(w.y1, H)} %, Zeile ${w.zeile}`;

      const beschriftungen = {};
      for (const [name, liste] of Object.entries(findeBeschriftungen(worte))) {
        if (liste.length) beschriftungen[name] = liste.map((w) => `„${w.text}“ ${lage(w)}`);
      }
      const sollDatum = s.datum.replace(/^(\d)\./, '0$1.');
      const datumsangaben = worte
        .filter((w) => /\d{1,2}[.,]\d{1,2}[.,]\d{2,4}/.test(w.text))
        .map((w) => `${lage(w)} – ${w.text.includes(sollDatum) || w.text.includes(sollDatum.replace(/\.20(\d\d)$/, '.$1')) ? 'Sollwert' : 'anderes Datum'}`);
      const icdArtig = worte
        .filter((w) => /[A-Z]\s?\d{2}[.,]?\d{0,2}/.test(w.text) && /^[(\[]?[A-Z]\d{2}([.,]\d{1,2})?[†*+!GVZALRB)\];,]*$/.test(w.text))
        .map((w) => `„${w.text}“ ${lage(w)}`);
      const gruppenArtig = worte
        .filter((w) => /^(U[IL1|!]{1,2}[12IL]?|[DNQO0][FE])$/i.test(w.text.replace(/[^A-Za-z0-9|!]/g, '')))
        .map((w) => `„${w.text}“ ${lage(w)}`);

      ausgabe.push({ foto: s.datei, bild: `${W}×${H}`, worte: worte.length, beschriftungen, datumsangaben, icdArtig, gruppenArtig });
    } catch (e) {
      ausgabe.push({ foto: s.datei, fehler: String(e.message ?? e) });
    } finally {
      verwerfe(vb?.canvas);
    }
  }
  let pre = document.getElementById('diagnose');
  if (!pre) { pre = document.createElement('pre'); pre.id = 'diagnose'; document.body.append(pre); }
  pre.textContent = JSON.stringify(ausgabe, null, 1);
  $('zusammenfassung').textContent = 'Diagnose fertig.';
  $('zusammenfassung').dataset.fertig = 'ja';
  $('start').disabled = false;
}
